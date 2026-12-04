// Ler o extrato do banco (Etapa 3B do cronograma estoque e financeiro no OptiFlow, 04/12/2026, ficha aprovada: "Sim. Pode
// fazer"). Conta pura, testada em scripts/teste-extrato.mjs. Quem LÊ o arquivo é o Centofin (função ler-extrato); aqui:
//   1. separar o que JÁ está lançado (mesmo valor, até 3 dias de diferença, cada lançamento casa com um só movimento; ou o
//      mesmo extrato_id) do que FALTA;
//   2. sugerir pelo nome que a pessoa já ensinou (extrato_regras);
//   3. montar o que gravar: despesa / retirada (financial_transactions) ou Passei / Solar / Compra (lab_caixa_mov).
// Duas contas: a da LOJA (só as saídas: despesa, retirada, passei para o laboratório) e a do LABORATÓRIO (Nubank, na
// Castanho): entradas = Passei ou Solar pagou; saídas = compra do laboratório.
import { RETIRADA } from './despesas.ts';

export type Conta = 'loja' | 'lab';
export type Acao = 'despesa' | 'retirada' | 'passei' | 'solar' | 'compra' | 'ignorar';
export interface Mov { data: string; valor: number; descricao: string; id?: string }
export interface Regra { conta: Conta; chave: string; acao: Acao; categoria?: string | null }
export interface LancFt { type: string; status: string; amount: number; paid_at?: string | null; due_date?: string; extrato_id?: string | null }
export interface MovLab { data: string; tipo: string; valor: number; extrato_id?: string | null }
export interface Linha { mov: Mov; extratoId: string; chave: string; acao: Acao | null; categoria: string | null; aprendida: boolean }

export const TOLERANCIA_DIAS = 3;
export const ACOES: Record<Conta, { entrada: Acao[]; saida: Acao[] }> = {
  loja: { entrada: [], saida: ['despesa', 'retirada', 'passei', 'ignorar'] },
  lab: { entrada: ['passei', 'solar', 'ignorar'], saida: ['compra', 'ignorar'] },
};
export const NOME_ACAO: Record<Acao, string> = { despesa: 'É despesa', retirada: 'É retirada', passei: 'Passei para o laboratório',
  solar: 'A Solar pagou', compra: 'Compra do laboratório', ignorar: 'Ignorar' };

const cent = (v: number) => Math.round(Math.abs(Number(v || 0)) * 100);
const r2 = (v: number) => Math.round(v * 100) / 100;
function diaManaus(ts: string | null | undefined) {
  if (!ts) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;
  return new Date(new Date(ts).getTime() - 4 * 3600e3).toISOString().slice(0, 10);
}
const dias = (a: string, b: string) => Math.abs(Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5));

// palavras do banco que não ajudam a reconhecer quem recebeu (Nubank: "Transferência enviada pelo Pix - NOME - •••.123.456-•• - BANCO")
const RUIDO = /\b(nu pagamentos|pagamentos s ?a|instituicao de pagamento|ip|s ?a|ltda|me|agencia|conta|ag|cc|banco|bco|cpf|cnpj)\b/g;
/** O "nome" do movimento, para aprender: sem números, acentos, sinais e palavras do banco. */
export function chaveNome(descricao: string) {
  return String(descricao || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[0-9]/g, ' ').replace(/[^a-z ]+/g, ' ').replace(RUIDO, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function separar(e: { conta: Conta; movs: Mov[]; lancs: LancFt[]; labMovs: MovLab[]; regras: Regra[]; desde?: string | null }) {
  const ids = new Set([...e.lancs.map(l => l.extrato_id), ...e.labMovs.map(m => m.extrato_id)].filter(Boolean) as string[]);
  // candidatos a "já lançado", cada um usado uma vez só
  const desp = e.lancs.filter(l => l.type === 'despesa' && l.status === 'pago')
    .map(l => ({ c: cent(l.amount), d: diaManaus(l.paid_at || l.due_date), usado: false }));
  const lab = e.labMovs.map(m => ({ c: cent(m.valor), d: m.data, tipo: m.tipo, usado: false }));
  const regra = new Map(e.regras.filter(r => r.conta === e.conta).map(r => [r.chave, r]));
  const vistos = new Map<string, number>();
  const faltam: Linha[] = [];
  let jaLancados = 0, foraDaConta = 0, ignoradas = 0;
  const ordem = [...e.movs].sort((a, b) => a.data.localeCompare(b.data));
  for (const m of ordem) {
    const saida = m.valor < 0;
    // a loja só olha as saídas; a conta do laboratório só conta a partir do início dela (Castanho: 01/12/2026)
    if (!m.valor || (e.conta === 'loja' && !saida) || (e.desde && m.data < e.desde)) { foraDaConta++; continue; }
    const chave = chaveNome(m.descricao);
    const base = `${e.conta}:${m.data}|${cent(m.valor)}|${saida ? 's' : 'e'}|${chave}`;
    const n = (vistos.get(base) || 0) + 1; vistos.set(base, n);
    const extratoId = m.id ? `${e.conta}:id:${m.id}` : `${base}|${n}`;
    if (ids.has(extratoId)) { jaLancados++; continue; }
    const c = cent(m.valor);
    const pode = (x: { c: number; d: string; usado: boolean }) => !x.usado && x.c === c && !!x.d && dias(x.d, m.data) <= TOLERANCIA_DIAS;
    let achou: { usado: boolean } | undefined;
    if (e.conta === 'loja') achou = desp.find(pode) || lab.find(x => x.tipo === 'passei' && pode(x));
    else achou = lab.find(x => (saida ? x.tipo === 'compra' : x.tipo === 'passei' || x.tipo === 'solar') && pode(x));
    if (achou) { achou.usado = true; jaLancados++; continue; }
    const r = regra.get(chave);
    const permitidas = ACOES[e.conta][saida ? 'saida' : 'entrada'];
    if (r?.acao === 'ignorar') { ignoradas++; continue; }
    // sem nome aprendido, a pessoa escolhe (nada vem marcado sozinho: evita lançar errado com um clique)
    const acao = r && permitidas.includes(r.acao) ? r.acao : null;
    faltam.push({ mov: m, extratoId, chave, acao, categoria: acao === 'despesa' ? (r?.categoria || null) : null, aprendida: !!r });
  }
  return { faltam, jaLancados, foraDaConta, ignoradas };
}

/** Pronta para lançar: tem ação; despesa precisa de categoria. */
export const pronta = (l: Linha) => !!l.acao && l.acao !== 'ignorar' && (l.acao !== 'despesa' || !!l.categoria);

export function montarGravacoes(conta: Conta, linhas: Linha[], tenantId: string) {
  const fts: any[] = [], labMovs: any[] = [], regras: any[] = [];
  for (const l of linhas) {
    if (!l.acao) continue;
    if (l.chave) regras.push({ tenant_id: tenantId, conta, chave: l.chave, acao: l.acao,
      categoria: l.acao === 'despesa' ? l.categoria : null, updated_at: new Date().toISOString() });
    if (!pronta(l)) continue;
    const valor = r2(Math.abs(l.mov.valor));
    const desc = (l.mov.descricao || '').trim().slice(0, 120) || 'Pelo extrato';
    if (l.acao === 'despesa' || l.acao === 'retirada') {
      fts.push({ tenant_id: tenantId, type: 'despesa', description: desc, category: l.acao === 'retirada' ? RETIRADA : l.categoria,
        amount: valor, due_date: l.mov.data, paid_at: `${l.mov.data}T16:00:00Z`, status: 'pago', payment_method: 'transferencia',
        origin: 'extrato', notes: '', extrato_id: l.extratoId });
    } else {
      labMovs.push({ tenant_id: tenantId, tipo: l.acao, valor, data: l.mov.data,
        descricao: (l.acao === 'compra' ? desc : 'pelo extrato').slice(0, 120), extrato_id: l.extratoId });
    }
  }
  // a mesma pessoa várias vezes no extrato: vale a última escolha
  const porChave = new Map(regras.map(r => [r.chave, r]));
  return { fts, labMovs, regras: [...porChave.values()] };
}
