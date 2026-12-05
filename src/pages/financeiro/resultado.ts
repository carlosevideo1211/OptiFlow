// Resultado do mês (Etapa 4 do cronograma estoque e financeiro no OptiFlow, 03/12/2026, ficha aprovada: "A, e pode fazer").
// Conta pura (sem banco), testada em scripts/teste-resultado.mjs.
//
//   Vendeu ............ o que os clientes pagaram nas vendas do mês (entrada + restante; crediário inteiro no dia da venda),
//                       e as OS entregues sem venda. Valor de cada item = montarItensPuro (o mesmo da ponte e da conta do lab).
//   − Custo ........... REGRA A do Carlos: lente do estoque próprio = preço de COMPRA do par ("Ajustes da loja":
//                       Mf Foto Blu 70, Mf Foto Ar 40...; sem preço lá, o custo do cadastro); armação = R$ 50 (a mesma da
//                       conta do laboratório). A tabela da conta do laboratório (Mf Foto Blu 140...) é dinheiro guardado,
//                       não custo. Lente do fornecedor local: o custo vem nas despesas (Fornecedor).
//                       Outros produtos (óculos de sol, acessórios...): custo do cadastro.
//   − Taxa do cartão .. débito / crédito / crédito parcelado (installments > 1), com as taxas da loja.
//   = Sobrou das vendas
//   − Despesas ........ pagas no mês (menos retirada do dono e empréstimo)
//   = Lucro da loja
//   − Você tirou e − Empréstimos e parcelas = Sobrou de verdade
import { RETIRADA } from './despesas.ts';

export const EMPRESTIMO = 'Empréstimo';
export interface Taxas { debito: number; credito: number; parcelado: number }
export interface Venda { id?: string; sale_number?: any; created_at: string; payment_method?: string | null; installments?: number | null;
  total?: number | string | null; entrada?: number | string | null }
export interface Item { origem: string; numero: string; data: string; produto: string; categoria: string; quantidade: number;
  valor: number; custo: number; laboratorio?: number }
export interface Lanc { type: string; status: string; category: string; amount: number; paid_at?: string | null }
export interface MovLab { data: string; tipo: string; valor: number }

const r2 = (v: number) => Math.round(v * 100) / 100;
const n = (v: any) => Number(v || 0);
export function diaManaus(ts: string | null | undefined): string {
  if (!ts) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;
  return new Date(new Date(ts).getTime() - 4 * 3600e3).toISOString().slice(0, 10);
}
const sem = (s: string) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const NOME_FORMA: Record<string, string> = { crediario: 'Crediário', credito: 'Cartão de crédito', debito: 'Cartão de débito',
  dinheiro: 'Dinheiro', pix: 'Pix', 'a vista': 'À vista', transferencia: 'Transferência', boleto: 'Boleto' };
export function nomeForma(f: string | null | undefined) { const k = sem(f || '').trim(); return NOME_FORMA[k] || (f || 'Sem forma'); }

/** Preço de compra do par de cada lente do estoque próprio (product_id -> R$), para montarItensPuro.
 *  O nome vem do cadastro de produtos (lab_produto NÃO tem coluna nome: em 05/12/2026 isso zerava o custo das lentes). */
export function precoCompraLentes(lab: { product_id: string }[], prods: { id: string; name?: string; cost_price?: any }[],
  precos: Record<string, number> | null | undefined) {
  const porNome = new Map(Object.entries(precos || {}).map(([k, v]) => [k.trim().toLowerCase(), n(v)]));
  const prod = new Map(prods.map(p => [p.id, p]));
  return new Map(lab.map(l => {
    const p = prod.get(l.product_id);
    const nome = String(p?.name || '').trim().toLowerCase();
    return [l.product_id, porNome.has(nome) ? porNome.get(nome)! : n(p?.cost_price)];
  }));
}

/** Custo de um item pela regra A (o campo `laboratorio` vem com o preço de compra, ver precoCompraLentes). */
export function custoItem(i: Item) {
  if (i.categoria === 'Lentes' || i.categoria === 'Armação') return n(i.laboratorio);
  return n(i.custo);
}

/** Taxa da maquininha de uma venda (0 se não foi no cartão). */
export function taxaVenda(v: Venda, t: Taxas) {
  const f = sem(v.payment_method || '');
  const pago = n(v.total) + n(v.entrada);
  let pct = 0;
  if (f.includes('debito')) pct = t.debito;
  else if (f.includes('credito') || f === 'cartao') pct = n(v.installments) > 1 && t.parcelado ? t.parcelado : t.credito;
  return r2(pago * n(pct) / 100);
}

export function calcularResultado(e: { mes: string; hoje: string; vendas: Venda[]; itens: Item[]; lancs: Lanc[];
  taxas: Taxas | null; movsLab?: MovLab[]; itensLab?: Item[] | null }) {
  const doMes = (d: string) => d.slice(0, 7) === e.mes;
  const vendas = e.vendas.filter(v => doMes(diaManaus(v.created_at)));
  const itens = e.itens.filter(i => doMes(i.data));
  const comItens = new Set(itens.filter(i => i.origem === 'venda').map(i => String(i.numero)));
  const semItens = vendas.filter(v => !comItens.has(String(v.sale_number ?? '')));
  const vendeu = r2(itens.reduce((a, i) => a + n(i.valor), 0) + semItens.reduce((a, v) => a + n(v.total) + n(v.entrada), 0));
  const oss = new Set(itens.filter(i => i.origem === 'os').map(i => i.numero));
  const qtdVendas = vendas.length + oss.size;

  const custoLentes = r2(itens.filter(i => i.categoria === 'Lentes').reduce((a, i) => a + custoItem(i), 0));
  const custoArmacoes = r2(itens.filter(i => i.categoria === 'Armação').reduce((a, i) => a + custoItem(i), 0));
  const custoOutros = r2(itens.filter(i => i.categoria !== 'Lentes' && i.categoria !== 'Armação').reduce((a, i) => a + custoItem(i), 0));
  const custo = r2(custoLentes + custoArmacoes + custoOutros);
  const lentesSemCusto = itens.filter(i => i.categoria === 'Lentes' && !n(i.laboratorio)).reduce((a, i) => a + n(i.quantidade), 0);

  const taxas = r2(e.taxas ? vendas.reduce((a, v) => a + taxaVenda(v, e.taxas!), 0) : 0);
  const sobrouVendas = r2(vendeu - custo - taxas);

  const pagos = e.lancs.filter(l => l.status === 'pago' && doMes(diaManaus(l.paid_at)));
  const saidas = pagos.filter(l => l.type === 'despesa');
  const retirada = r2(saidas.filter(l => l.category === RETIRADA).reduce((a, l) => a + n(l.amount), 0));
  const parcelas = r2(saidas.filter(l => l.category === EMPRESTIMO).reduce((a, l) => a + n(l.amount), 0));
  const desp = saidas.filter(l => l.category !== RETIRADA && l.category !== EMPRESTIMO);
  const despesas = r2(desp.reduce((a, l) => a + n(l.amount), 0));
  const porCat = new Map<string, number>();
  for (const l of desp) porCat.set(l.category || 'Outros', (porCat.get(l.category || 'Outros') || 0) + n(l.amount));
  const despesasPorCategoria = [...porCat].map(([categoria, valor]) => ({ categoria, valor: r2(valor) })).sort((a, b) => b.valor - a.valor);
  const lucro = r2(sobrouVendas - despesas);
  const sobrou = r2(lucro - retirada - parcelas);
  const entrou = r2(pagos.filter(l => l.type === 'receita').reduce((a, l) => a + n(l.amount), 0));

  const formas = new Map<string, { qtd: number; valor: number }>();
  for (const v of vendas) {
    const k = nomeForma(v.payment_method);
    const f = formas.get(k) || { qtd: 0, valor: 0 };
    f.qtd++; f.valor = r2(f.valor + n(v.total) + n(v.entrada)); formas.set(k, f);
  }
  const prod = new Map<string, number>();
  for (const i of itens.filter(i => i.categoria === 'Lentes')) prod.set(i.produto, (prod.get(i.produto) || 0) + n(i.quantidade));
  const maisVendidas = [...prod].map(([produto, qtd]) => ({ produto, qtd })).sort((a, b) => b.qtd - a.qtd || a.produto.localeCompare(b.produto)).slice(0, 5);

  // o que as vendas mandaram para a conta do laboratório (tabela do laboratório, não o custo); null = conta ainda não ligada
  const labMandou = e.itensLab ? r2(e.itensLab.filter(i => doMes(i.data)).reduce((a, i) => a + n(i.laboratorio), 0)) : null;
  const labPassei = r2((e.movsLab || []).filter(m => m.tipo === 'passei' && doMes(m.data)).reduce((a, m) => a + n(m.valor), 0));

  return {
    mes: e.mes, emAndamento: e.hoje.slice(0, 7) === e.mes,
    vendeu, qtdVendas, ticket: qtdVendas ? r2(vendeu / qtdVendas) : 0,
    custo, custoLentes, custoArmacoes, custoOutros, lentesSemCusto,
    taxas, semTaxas: !e.taxas, sobrouVendas, margemPct: vendeu ? Math.round(sobrouVendas / vendeu * 1000) / 10 : 0,
    despesas, despesasPorCategoria, lucro, retirada, parcelas, sobrou, entrou,
    formas: [...formas].map(([forma, f]) => ({ forma, ...f })).sort((a, b) => b.valor - a.valor),
    maisVendidas, labMandou, labPassei,
  };
}
export type Resultado = ReturnType<typeof calcularResultado>;

/** "2026-12" -> "dezembro de 2026" */
export function nomeMes(mes: string) {
  const M = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  return `${M[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
}
export function somarMes(mes: string, d: number) {
  const t = Number(mes.slice(0, 4)) * 12 + Number(mes.slice(5, 7)) - 1 + d;
  return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`;
}
