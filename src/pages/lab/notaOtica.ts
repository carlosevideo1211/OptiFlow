// Nota das óticas que compram do laboratório (Etapa 8 do cronograma estoque e financeiro no OptiFlow, 05/12/2026; ficha
// aprovada pelo Carlos: "Pode fazer"). Conta pura, testada em scripts/teste-nota-otica.mjs.
//   - A venda para a ótica é um envio do laboratório (lab_envios / lab_mov, loja = chave da ótica): sai do estoque do
//     laboratório pelo preço da tabela (peças x preço do par / 2).
//   - O pagamento é um movimento da conta do laboratório (lab_caixa_mov tipo 'solar' = "a ótica pagou", coluna otica;
//     vazio = Solar, como já era).
//   - Nota de um período (uma compra, a semana ou o mês): o que comprou, por lente, com o total; o que pagou no período;
//     e a conta inteira desde o início dela: quanto devia no início + comprou − pagou = o que falta.

export interface Otica { chave: string; nome: string; whatsapp?: string | null; inicio: string; saldo_inicial?: number | string | null; ativo?: boolean }
export interface MovEnvio { envio_id: string; product_id: string; delta: number | string; valor_par: number | string }
export interface Envio { id: string; numero: number; loja: string; created_at: string; desfeito?: boolean; obs?: string | null }
export interface Pagamento { data: string; tipo: string; valor: number | string; otica?: string | null; descricao?: string | null }

const r2 = (v: number) => Math.round((v || 0) * 100) / 100;
const n = (v: any) => Number(v || 0);
export const diaManaus = (ts: string) => /^\d{4}-\d{2}-\d{2}$/.test(ts) ? ts : new Date(Date.parse(ts) - 4 * 3600e3).toISOString().slice(0, 10);
const somaDias = (iso: string, d: number) => new Date(Date.parse(iso + 'T12:00:00Z') + d * 864e5).toISOString().slice(0, 10);

/** O pagamento é desta ótica? (tipo 'solar' sem ótica = Solar, como era antes das óticas) */
export const pagamentoDe = (p: Pagamento, chave: string) => p.tipo === 'solar' && (p.otica || 'solar') === chave;

/** Períodos da nota: 'semana' = de segunda até hoje; 'mes' = do dia 1 até hoje; 'mes_passado' = o mês anterior inteiro. */
export function periodo(tipo: 'semana' | 'mes' | 'mes_passado', hoje: string) {
  if (tipo === 'semana') { const dow = new Date(hoje + 'T12:00:00Z').getUTCDay(); return { de: somaDias(hoje, -((dow + 6) % 7)), ate: hoje }; }
  if (tipo === 'mes') return { de: hoje.slice(0, 8) + '01', ate: hoje };
  const ini = new Date(Date.UTC(+hoje.slice(0, 4), +hoje.slice(5, 7) - 2, 1)).toISOString().slice(0, 10);
  return { de: ini, ate: somaDias(hoje.slice(0, 8) + '01', -1) };
}

/** A conta da ótica desde o início: comprou, pagou e o que falta. */
export function contaOtica(e: { otica: Otica; envios: Envio[]; movs: MovEnvio[]; pagamentos: Pagamento[] }) {
  const ini = e.otica.inicio;
  const ids = new Set(e.envios.filter(x => x.loja === e.otica.chave && !x.desfeito && diaManaus(x.created_at) >= ini).map(x => x.id));
  const comprou = r2(e.movs.filter(m => ids.has(m.envio_id)).reduce((a, m) => a + -n(m.delta) * n(m.valor_par) / 2, 0));
  const pagou = r2(e.pagamentos.filter(p => pagamentoDe(p, e.otica.chave) && p.data >= ini).reduce((a, p) => a + n(p.valor), 0));
  const devia = r2(n(e.otica.saldo_inicial));
  return { devia, comprou, pagou, falta: r2(devia + comprou - pagou), compras: ids.size };
}

/** A nota de um período (de/ate inclusive) ou de uma compra só (envioId). */
export function montarNota(e: { otica: Otica; envios: Envio[]; movs: MovEnvio[]; pagamentos: Pagamento[];
  nomes: Map<string, string>; de?: string; ate?: string; envioId?: string }) {
  const conta = contaOtica(e);
  const doPeriodo = (d: string) => (!e.de || d >= e.de) && (!e.ate || d <= e.ate);
  const envios = e.envios.filter(x => x.loja === e.otica.chave && !x.desfeito && diaManaus(x.created_at) >= e.otica.inicio
    && (e.envioId ? x.id === e.envioId : doPeriodo(diaManaus(x.created_at))))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.numero - b.numero);
  const ids = new Set(envios.map(x => x.id));
  // por lente e preço (a mesma lente com preço diferente fica em linhas separadas)
  const agrupar = (movs: MovEnvio[]) => {
    const g = new Map<string, { lente: string; precoPar: number; pecas: number }>();
    for (const m of movs) {
      const lente = e.nomes.get(m.product_id) || 'Lente';
      const k = lente + '|' + n(m.valor_par);
      const it = g.get(k) || { lente, precoPar: n(m.valor_par), pecas: 0 };
      it.pecas += -n(m.delta); g.set(k, it);
    }
    return [...g.values()].filter(i => i.pecas > 0)
      .map(i => ({ ...i, pares: i.pecas / 2, total: r2(i.pecas * i.precoPar / 2) }))
      .sort((a, b) => b.total - a.total || a.lente.localeCompare(b.lente));
  };
  const itens = agrupar(e.movs.filter(m => ids.has(m.envio_id)));
  const total = r2(itens.reduce((a, i) => a + i.total, 0));
  const pecas = itens.reduce((a, i) => a + i.pecas, 0);
  // cada pedido (compra) com as lentes dele e o subtotal: a nota sai por data de pedido e o total no fim
  const compras = envios.map(x => {
    const its = agrupar(e.movs.filter(m => m.envio_id === x.id));
    const pc = its.reduce((a, i) => a + i.pecas, 0);
    return { numero: x.numero, data: diaManaus(x.created_at), valor: r2(its.reduce((a, i) => a + i.total, 0)), obs: x.obs || '',
      itens: its, pares: pc / 2 };
  });
  const de = e.envioId ? (compras[0]?.data || '') : (e.de || ''), ate = e.envioId ? (compras[0]?.data || '') : (e.ate || '');
  const pagamentos = e.pagamentos.filter(p => pagamentoDe(p, e.otica.chave) && p.data >= e.otica.inicio && (e.envioId ? false : doPeriodo(p.data)))
    .sort((a, b) => a.data.localeCompare(b.data)).map(p => ({ data: p.data, valor: r2(n(p.valor)) }));
  const pagouPeriodo = r2(pagamentos.reduce((a, p) => a + p.valor, 0));
  return { otica: e.otica, de, ate, itens, total, pecas, pares: pecas / 2, compras, pagamentos, pagouPeriodo, conta };
}
export type Nota = ReturnType<typeof montarNota>;

/** Texto curto para mandar junto com o PDF pelo WhatsApp. */
export function textoWhatsApp(nt: Nota, br: (v: number) => string) {
  const dt = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
  const per = nt.de === nt.ate ? `de ${dt(nt.de)}` : `de ${dt(nt.de)} a ${dt(nt.ate)}`;
  return `Olá, ${nt.otica.nome}! Segue a nota das lentes ${per}: ${nt.itens.length ? `${String(nt.pares).replace('.', ',')} par(es), total ${br(nt.total)}` : 'sem compras no período'}.`
    + `\nJá pagou: ${br(nt.conta.pagou)}. Falta pagar: ${br(Math.max(0, nt.conta.falta))}.`;
}

/** Número para o link do WhatsApp: só dígitos, com 55 na frente. Null se não parecer um celular. */
export function numeroWhats(txt: string | null | undefined) {
  let d = String(txt || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return d.length === 12 || d.length === 13 ? d : null;
}

/** Chave nova para uma ótica cadastrada pelo dono (minúsculas, sem acento; não repete). */
export function novaChave(nome: string, existentes: string[]) {
  const base = String(nome || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/^otica\s+/, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'otica';
  let k = base, i = 2;
  while (k === 'castanho' || existentes.includes(k)) k = `${base}-${i++}`;
  return k;
}
