// Conta do laboratório (Etapa 2 do cronograma estoque e financeiro no OptiFlow, 03/12/2026; ficha aprovada pelo Carlos).
// Mesma regra do Centofin (lab_caixa.py, escritório da Castanho, Etapa 6):
//  - cada venda / OS entregue manda na hora para a conta do laboratório o preço da tabela de cada lente do estoque próprio
//    + o custo da armação (R$ 50 na Castanho). Lente do fornecedor local (Altos) não manda nada. O valor de cada item vem
//    de montarItensPuro (o mesmo cálculo que a ponte manda ao Centofin), no campo `laboratorio`;
//  - falta passar = o que as vendas mandaram - o que o dono anotou como "Passei";
//  - saldo = passei + o que a Solar pagou - compras pagas pelo laboratório + acertos;
//  - a Solar deve = lentes que o laboratório mandou para ela (envios, pelo preço da tabela) - o que ela pagou;
//  - controle interno: não é entrada, gasto nem lucro.
// Lógica pura (sem React nem Supabase) para testar: scripts/teste-conta-lab.mjs.

export type ItemLab = { origem: string; numero: string; data: string; categoria: string; laboratorio?: number };
export type MovConta = { id?: string; data: string; tipo: 'passei' | 'solar' | 'compra' | 'ajuste' | string; valor: number;
  descricao?: string; otica?: string | null };   // otica: de qual ótica é o pagamento (tipo 'solar'; vazio = Solar)
export type EnvioLab = { delta: any; valor_par: any; loja?: string | null; created_at: string };

export const NOME_TIPO: Record<string, string> = { passei: '✅ Passei para o laboratório', solar: '🏪 A ótica pagou',
  compra: '🛒 Compra paga pelo laboratório', ajuste: '✏️ Acerto do saldo' };

const r2 = (v: number) => Math.round((v || 0) * 100) / 100;

// dia em Manaus (UTC-4), igual a diaManaus da ponte
export const diaManaus = (ts: string) => new Date(Date.parse(ts) - 4 * 3600e3).toISOString().slice(0, 10);

export function resumoConta(e: { inicio: string; hoje: string; itens: ItemLab[]; movs: MovConta[]; envios: EnvioLab[];
  custoCompra?: number | null }) {
  const itens = e.itens.filter((i) => i.data >= e.inicio && Number(i.laboratorio || 0) > 0);
  const devido = r2(itens.reduce((t, i) => t + Number(i.laboratorio || 0), 0));
  const mes = e.hoje.slice(0, 8) + '01';
  const devidoMes = r2(itens.filter((i) => i.data >= mes).reduce((t, i) => t + Number(i.laboratorio || 0), 0));
  const movs = e.movs.filter((m) => m.data >= e.inicio);
  const soma = (t: string) => r2(movs.filter((m) => m.tipo === t).reduce((s, m) => s + Number(m.valor || 0), 0));
  // 'solar' = "a ótica pagou": todas as óticas entram no saldo; o "Solar deve" usa só os da Solar (Etapa 8, 05/12/2026)
  const passado = soma('passei'), oticasPagaram = soma('solar'), compras = soma('compra'), ajustes = soma('ajuste');
  const solarPagou = r2(movs.filter((m) => m.tipo === 'solar' && (m.otica || 'solar') === 'solar').reduce((s, m) => s + Number(m.valor || 0), 0));
  const saldo = r2(passado + oticasPagaram - compras + ajustes);
  const solarRecebeu = r2(e.envios.filter((x) => x.loja === 'solar' && diaManaus(x.created_at) >= e.inicio)
    .reduce((t, x) => t + -Number(x.delta || 0) * Number(x.valor_par || 0) / 2, 0));
  // por venda (mais recentes primeiro)
  const g = new Map<string, { origem: string; numero: string; data: string; lentes: number; armacoes: number; total: number }>();
  for (const i of itens) {
    const k = i.origem + ':' + i.numero;
    const v = g.get(k) || { origem: i.origem, numero: i.numero, data: i.data, lentes: 0, armacoes: 0, total: 0 };
    const val = Number(i.laboratorio || 0);
    if (i.categoria === 'Armação') v.armacoes = r2(v.armacoes + val); else v.lentes = r2(v.lentes + val);
    v.total = r2(v.total + val);
    if (i.data > v.data) v.data = i.data;
    g.set(k, v);
  }
  const vendas = [...g.values()].sort((a, b) => b.data.localeCompare(a.data) || Number(b.numero) - Number(a.numero));
  const custo = e.custoCompra ? r2(e.custoCompra) : 0;
  return {
    inicio: e.inicio, devido, devidoMes, passado, falta: r2(devido - passado), solarRecebeu, solarPagou,
    solarDeve: r2(solarRecebeu - solarPagou), oticasPagaram, compras, ajustes, saldo, vendas,
    movimentos: [...movs].sort((a, b) => b.data.localeCompare(a.data)),
    compra: { custo, faltaNaConta: r2(Math.max(0, custo - saldo)) },
  };
}

/** Confere o valor digitado ("1.545,50", "1545.5", "1545"). Devolve null se não for um valor válido. */
export function lerValor(txt: string, podeNegativo = false): number | null {
  let s = String(txt || '').trim().replace(/^R\$\s*/i, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const v = Math.round(Number(s) * 100) / 100;
  if (!isFinite(v) || v === 0 || Math.abs(v) > 10_000_000 || (!podeNegativo && v < 0)) return null;
  return v;
}
