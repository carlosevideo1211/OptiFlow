// Despesas e contas a pagar (Etapa 3 do cronograma estoque e financeiro no OptiFlow, 03/12/2026; ficha aprovada pelo
// Carlos: "Sim, pode fazer" = as novidades só para o dono e o extrato do banco numa parte separada, 3B).
//  - Despesa rápida: valor, o que é, "paguei hoje" ou "vence dia"; "em quantas vezes" divide o TOTAL em contas mensais.
//  - Conta fixa: cadastrada uma vez; cada mês vira 1 conta a pagar (conta_fixa_id + conta_fixa_mes, sem repetir).
//  - Retirada do dono: categoria à parte; não entra em "Despesas do mês" (o Centofin já a trata como pró-labore).
// Lógica pura (sem React nem Supabase) para testar: scripts/teste-despesas.mjs.

export const RETIRADA = 'Retirada do dono';
export const CATEGORIAS_RAPIDAS = ['Fornecedor', 'Aluguel', 'Salário', 'Água/Luz', 'Internet', 'Impostos', 'Empréstimo', RETIRADA, 'Outros'];

export type Fixa = { id: string; nome: string; valor: number; dia: number; categoria: string; inicio: string; fim?: string | null;
  ativo: boolean };
export type Lanc = { id?: string; type: string; category: string; amount: number; due_date: string; status: string;
  paid_at?: string | null; conta_fixa_id?: string | null; conta_fixa_mes?: string | null; description?: string };

const r2 = (v: number) => Math.round(v * 100) / 100;
// dia do pagamento no horário de Manaus (paid_at vem em UTC: depois das 20h já é o dia seguinte)
const diaLocal = (ts?: string | null) => !ts ? '' : /^\d{4}-\d{2}-\d{2}$/.test(ts) ? ts
  : new Date(Date.parse(ts) - 4 * 3600e3).toISOString().slice(0, 10);
const fimDoMes = (mes: string) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).getUTCDate();
export const somaMes = (mes: string, n: number) => {
  const d = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
/** Dia `dia` do mês (dia 31 em fevereiro vira o último dia). */
export const diaNoMes = (mes: string, dia: number) => `${mes}-${String(Math.min(dia, fimDoMes(mes))).padStart(2, '0')}`;
const somaDias = (iso: string, n: number) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** As contas (1 por mês) de uma despesa rápida. O valor é o TOTAL; a sobra dos centavos fica na última. */
export function montarDespesa(e: { valor: number; vezes: number; categoria: string; descricao?: string; pagoHoje: boolean;
  vence?: string; hoje: string }) {
  const vezes = Math.max(1, Math.min(60, Math.floor(e.vezes || 1)));
  const primeiro = e.pagoHoje ? e.hoje : (e.vence || e.hoje);
  const parte = Math.floor(e.valor * 100 / vezes) / 100;
  const nome = (e.descricao || '').trim() || e.categoria;
  const dia = +primeiro.slice(8, 10);
  return Array.from({ length: vezes }, (_, i) => {
    const valor = i === vezes - 1 ? r2(e.valor - parte * (vezes - 1)) : parte;
    const venc = i === 0 ? primeiro : diaNoMes(somaMes(primeiro.slice(0, 7), i), dia);
    const pago = e.pagoHoje && i === 0;
    return { type: 'despesa', category: e.categoria, description: vezes > 1 ? `${nome} (${i + 1}/${vezes})` : nome,
      amount: valor, due_date: venc, status: pago ? 'pago' : 'pendente', pago };
  });
}

/** Contas a pagar que faltam criar para as contas fixas: o mês de hoje e, se vence em até 7 dias, o do mês seguinte. */
export function contasFixasQueFaltam(fixas: Fixa[], existentes: Lanc[], hoje: string) {
  const ja = new Set(existentes.filter((l) => l.conta_fixa_id).map((l) => `${l.conta_fixa_id}|${l.conta_fixa_mes}`));
  const mes = hoje.slice(0, 7), prox = somaMes(mes, 1), limite = somaDias(hoje, 7);
  const out: { conta_fixa_id: string; conta_fixa_mes: string; description: string; category: string; amount: number; due_date: string }[] = [];
  for (const f of fixas) {
    if (!f.ativo) continue;
    for (const m of [mes, prox]) {
      if (m < f.inicio || (f.fim && m > f.fim) || ja.has(`${f.id}|${m}`)) continue;
      const venc = diaNoMes(m, f.dia);
      if (m === prox && venc > limite) continue;
      out.push({ conta_fixa_id: f.id, conta_fixa_mes: m, description: f.nome, category: f.categoria, amount: r2(f.valor), due_date: venc });
    }
  }
  return out;
}

/** Contas a pagar atrasadas, que vencem em até 3 dias e nesta semana (7 dias). Retirada do dono fica de fora. */
export function avisosPagar(lancs: Lanc[], hoje: string) {
  const abertas = lancs.filter((l) => l.type === 'despesa' && l.status === 'pendente' && l.category !== RETIRADA);
  const em3 = somaDias(hoje, 3), em7 = somaDias(hoje, 7);
  const soma = (ls: Lanc[]) => r2(ls.reduce((t, l) => t + Number(l.amount || 0), 0));
  const atrasadas = abertas.filter((l) => l.due_date < hoje);
  const logo = abertas.filter((l) => l.due_date >= hoje && l.due_date <= em3);
  const semana = abertas.filter((l) => l.due_date >= hoje && l.due_date <= em7);
  return { atrasadas, logo, semana, valorAtrasadas: soma(atrasadas), valorSemana: soma(semana) };
}

/** Despesas pagas no mês sem as retiradas, e as retiradas à parte. */
export function despesasDoMes(lancs: Lanc[], mes: string) {
  const pagas = lancs.filter((l) => l.type === 'despesa' && l.status === 'pago' && diaLocal(l.paid_at).slice(0, 7) === mes);
  const soma = (ls: Lanc[]) => r2(ls.reduce((t, l) => t + Number(l.amount || 0), 0));
  return { despesas: soma(pagas.filter((l) => l.category !== RETIRADA)), retiradas: soma(pagas.filter((l) => l.category === RETIRADA)) };
}

/** Lê "1.545,50", "1545.5", "R$ 80". Null se não for um valor maior que zero. */
export function lerValor(txt: string): number | null {
  let s = String(txt ?? '').trim().replace(/^R\$\s*/i, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const v = Math.round(Number(s) * 100) / 100;
  return isFinite(v) && v > 0 && v <= 10_000_000 ? v : null;
}
