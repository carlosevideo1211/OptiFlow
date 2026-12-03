// Estoque GERAL de lentes por grau (Etapa 3 do escritório da Castanho, 02/12/2026): loja (lentes_grade) + casa do Carlos
// (lab_grade, o "laboratório"), com o que saiu de cada grau. Lógica pura, separada para poder testar
// (scripts/teste-centofin-estoque.mjs).
//   saiu30 / saiu90: peças tiradas do estoque pelas OS (motivo 'os') nos últimos 30 / 90 dias;
//   fora90: peças do grau compradas fora (fornecedor local, motivo 'fora') em 90 dias: é procura que o estoque não
//           atendeu, e entra na conta do que comprar.
//   saiu180 / saiu365 e fora30 / fora180 / fora365 (Etapa 8, 03/12/2026): a estatística do mês, trimestre, semestre e
//           ano que o Carlos pediu para decidir a compra grande (a sugestão de quantidade só depois de 90 dias de histórico).
// VS conta por peça (olho ''), MF por lado (R / L), igual às grades do OptiFlow.

export type Grau = { product_id: string; esf: number; cil: number; adicao: number; olho: string };
export type LinhaEstoque = Grau & {
  produto: string; tipo: string; loja: number; casa: number; geral: number; saiu30: number; saiu90: number; fora90: number;
  saiu180: number; saiu365: number; fora30: number; fora180: number; fora365: number;
};

export type EntradaEstoque = {
  produtos: Map<string, { name?: string }>;
  tipos: Map<string, string>;                     // product_id -> 'vs' | 'mf'
  loja: any[];                                    // lentes_grade
  casa: any[];                                    // lab_grade
  movs: any[];                                    // lentes_grade_mov (motivo 'os' | 'fora') dos últimos 365 dias
  agora: number;                                  // Date.now()
};

const n2 = (v: any) => Math.round(Number(v || 0) * 100) / 100;
const chave = (g: any) => `${g.product_id}|${n2(g.esf)}|${n2(g.cil)}|${n2(g.adicao)}|${g.olho || ""}`;

export function montarEstoquePuro(e: EntradaEstoque): LinhaEstoque[] {
  const linhas = new Map<string, LinhaEstoque>();
  const pegar = (g: any): LinhaEstoque => {
    const k = chave(g);
    let l = linhas.get(k);
    if (!l) {
      l = {
        product_id: g.product_id, esf: n2(g.esf), cil: n2(g.cil), adicao: n2(g.adicao), olho: g.olho || "",
        produto: String(e.produtos.get(g.product_id)?.name || "").trim(), tipo: e.tipos.get(g.product_id) || "",
        loja: 0, casa: 0, geral: 0, saiu30: 0, saiu90: 0, fora90: 0,
        saiu180: 0, saiu365: 0, fora30: 0, fora180: 0, fora365: 0,
      };
      linhas.set(k, l);
    }
    return l;
  };
  for (const g of e.loja) pegar(g).loja += Number(g.quantidade || 0);
  for (const g of e.casa) pegar(g).casa += Number(g.quantidade || 0);
  const lim = (d: number) => e.agora - d * 864e5;
  const l30 = lim(30), l90 = lim(90), l180 = lim(180), l365 = lim(365);
  for (const m of e.movs) {
    const t = Date.parse(m.created_at);
    if (!(t >= l365)) continue;
    let q = 0;
    if (m.motivo === "os") q = -Number(m.delta || 0);
    else if (m.motivo === "fora") q = Math.max(1, parseInt(String(m.obs || "1"), 10) || 1);
    if (q <= 0) continue;
    const l = pegar(m);
    const k = m.motivo === "os" ? "saiu" : "fora";
    (l as any)[k + "365"] += q;
    if (t >= l180) (l as any)[k + "180"] += q;
    if (t >= l90) (l as any)[k + "90"] += q;
    if (t >= l30) (l as any)[k + "30"] += q;
  }
  const out: LinhaEstoque[] = [];
  for (const l of linhas.values()) {
    l.geral = l.loja + l.casa;
    if (l.loja || l.casa || l.saiu365 || l.fora365) out.push(l);
  }
  return out.sort((a, b) => a.produto.localeCompare(b.produto) || a.esf - b.esf || a.cil - b.cil ||
    a.adicao - b.adicao || a.olho.localeCompare(b.olho));
}
