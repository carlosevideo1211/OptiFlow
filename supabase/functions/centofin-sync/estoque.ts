// Estoque GERAL de lentes por grau (Etapa 3 do escritório da Castanho, 02/12/2026): loja (lentes_grade) + casa do Carlos
// (lab_grade, o "laboratório"), com o que saiu de cada grau. Lógica pura, separada para poder testar
// (scripts/teste-centofin-estoque.mjs).
//   saiu30 / saiu90: peças tiradas do estoque pelas OS (motivo 'os') nos últimos 30 / 90 dias;
//   fora90: peças do grau compradas fora (fornecedor local, motivo 'fora') em 90 dias: é procura que o estoque não
//           atendeu, e entra na conta do que comprar.
// VS conta por peça (olho ''), MF por lado (R / L), igual às grades do OptiFlow.

export type Grau = { product_id: string; esf: number; cil: number; adicao: number; olho: string };
export type LinhaEstoque = Grau & {
  produto: string; tipo: string; loja: number; casa: number; geral: number; saiu30: number; saiu90: number; fora90: number;
};

export type EntradaEstoque = {
  produtos: Map<string, { name?: string }>;
  tipos: Map<string, string>;                     // product_id -> 'vs' | 'mf'
  loja: any[];                                    // lentes_grade
  casa: any[];                                    // lab_grade
  movs: any[];                                    // lentes_grade_mov (motivo 'os' | 'fora') dos últimos 90 dias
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
      };
      linhas.set(k, l);
    }
    return l;
  };
  for (const g of e.loja) pegar(g).loja += Number(g.quantidade || 0);
  for (const g of e.casa) pegar(g).casa += Number(g.quantidade || 0);
  const lim30 = e.agora - 30 * 864e5, lim90 = e.agora - 90 * 864e5;
  for (const m of e.movs) {
    const t = Date.parse(m.created_at);
    if (!(t >= lim90)) continue;
    const l = pegar(m);
    if (m.motivo === "os") {
      const q = -Number(m.delta || 0);
      if (q <= 0) continue;
      l.saiu90 += q;
      if (t >= lim30) l.saiu30 += q;
    } else if (m.motivo === "fora") {
      l.fora90 += Math.max(1, parseInt(String(m.obs || "1"), 10) || 1);
    }
  }
  const out: LinhaEstoque[] = [];
  for (const l of linhas.values()) {
    l.geral = l.loja + l.casa;
    if (l.loja || l.casa || l.saiu90 || l.fora90) out.push(l);
  }
  return out.sort((a, b) => a.produto.localeCompare(b.produto) || a.esf - b.esf || a.cil - b.cil ||
    a.adicao - b.adicao || a.olho.localeCompare(b.olho));
}
