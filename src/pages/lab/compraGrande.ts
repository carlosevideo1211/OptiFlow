// Compra grande e "quanto saiu" do laboratório (Etapa 1 do cronograma estoque e financeiro no OptiFlow, 03/12/2026).
// Mesma regra que o Carlos aprovou no Centofin (escritório da Castanho, Etapa 8):
//  - estoque GERAL de cada grau = casa (lab_grade) + loja da Castanho (lentes_grade); negativo conta como 0;
//  - procura = o que saiu pelas OS da Castanho (lentes_grade_mov 'os') + comprado no fornecedor local (motivo 'fora')
//    + o que o laboratório mandou para as óticas (lab_mov 'envio', loja diferente de 'castanho'). Envio para a Castanho não conta (é só
//    mudança de lugar: a venda da Castanho é que conta);
//  - comprar = o que sai em (meses x 30 + entrega + reserva) dias pelo ritmo dos últimos 90 dias - o que tem;
//    VS por par (peça avulsa custa metade), MF por lado; lente que nunca saiu fica fora da compra, MAS (10/12/2026) todo grau da
//    grade fica com pelo menos o mínimo da prateleira (lentes_viagem.minimo_vs / minimo_mf);
//  - com menos de 90 dias de histórico a lista é PRÉVIA (Carlos, 03/12/2026: "Aparece como prévia");
//  - custo = peças x metade do preço de compra do par (Ajustes da loja: o "custo real" do Carlos).
// Lógica pura (sem React nem Supabase) para testar: scripts/teste-compra-grande.mjs.

export type Prod = { product_id: string; nome: string; tipo: 'vs' | 'mf' | string };
export type GradeRow = { product_id: string; esf: any; cil: any; adicao: any; olho?: string | null; quantidade: any };
export type Mov = { product_id: string; esf: any; cil: any; adicao: any; olho?: string | null; delta: any; motivo: string;
  obs?: string | null; created_at: string; loja?: string | null };
export type Ajustes = { precos: Record<string, number>; entrega_dias: number; reserva_dias: number; cobrir_meses: number;
  data_pedido: string | null };
export const AJUSTES_PADRAO: Ajustes = { precos: {}, entrega_dias: 15, reserva_dias: 15, cobrir_meses: 3, data_pedido: null };

export type Grau = { product_id: string; esf: number; cil: number; adicao: number; olho: string; loja: number; casa: number;
  geral: number; p30: number; p90: number; p180: number; p365: number };

const n2 = (v: any) => Math.round(Number(v || 0) * 100) / 100;
export const chaveGrau = (g: { product_id: string; esf: any; cil: any; adicao: any; olho?: string | null }) =>
  `${g.product_id}|${n2(g.esf).toFixed(2)}|${n2(g.cil).toFixed(2)}|${n2(g.adicao).toFixed(2)}|${g.olho || ''}`;
const DIA = 864e5;

/** Junta estoque (casa + loja) e procura de cada grau das lentes do laboratório. */
export function montarGraus(e: { prods: Prod[]; casa: GradeRow[]; loja: GradeRow[]; movsLoja: Mov[]; enviosLab: Mov[];
  agora: number }): Grau[] {
  const ids = new Set(e.prods.map((p) => p.product_id));
  const m = new Map<string, Grau>();
  const pegar = (r: any): Grau | null => {
    if (!ids.has(r.product_id)) return null;
    const k = chaveGrau(r);
    let g = m.get(k);
    if (!g) {
      g = { product_id: r.product_id, esf: n2(r.esf), cil: n2(r.cil), adicao: n2(r.adicao), olho: r.olho || '', loja: 0, casa: 0,
        geral: 0, p30: 0, p90: 0, p180: 0, p365: 0 };
      m.set(k, g);
    }
    return g;
  };
  for (const r of e.casa) { const g = pegar(r); if (g) g.casa += Number(r.quantidade || 0); }
  for (const r of e.loja) { const g = pegar(r); if (g) g.loja += Number(r.quantidade || 0); }
  const somar = (r: Mov, q: number) => {
    if (q <= 0) return;
    const t = Date.parse(r.created_at), idade = (e.agora - t) / DIA;
    if (!(idade <= 365)) return;
    const g = pegar(r);
    if (!g) return;
    g.p365 += q;
    if (idade <= 180) g.p180 += q;
    if (idade <= 90) g.p90 += q;
    if (idade <= 30) g.p30 += q;
  };
  for (const r of e.movsLoja) {
    if (r.motivo === 'os') somar(r, -Number(r.delta || 0));
    else if (r.motivo === 'fora') somar(r, Math.max(1, parseInt(String(r.obs || '1'), 10) || 1));
  }
  // envio para a Castanho é transferência (a venda já conta pela OS); para as outras óticas é venda
  for (const r of e.enviosLab) if (r.motivo === 'envio' && r.loja && r.loja !== 'castanho') somar(r, -Number(r.delta || 0));
  for (const g of m.values()) g.geral = Math.max(g.loja, 0) + Math.max(g.casa, 0);
  return [...m.values()];
}

/** Dias de histórico (desde a primeira saída registrada por grau), contando o dia de hoje. */
export function diasDeHistorico(desdeISO: string | null, agora: number) {
  if (!desdeISO) return 0;
  return Math.floor((agora - Date.parse(desdeISO)) / DIA) + 1;
}

export type LinhaProduto = { product_id: string; nome: string; tipo: string; estoque: number; graus: number;
  mes: number; trimestre: number; semestre: number; ano: number };

/** Quanto saiu por lente no mês (30 dias), trimestre (90), semestre (180) e ano (365), com o estoque. */
export function estatistica(graus: Grau[], prods: Prod[]) {
  const por: LinhaProduto[] = prods.map((p) => {
    const gs = graus.filter((g) => g.product_id === p.product_id);
    const s = (k: keyof Grau) => gs.reduce((t, g) => t + (g[k] as number), 0);
    return { product_id: p.product_id, nome: p.nome, tipo: p.tipo, estoque: s('geral'), graus: gs.filter((g) => g.p365 > 0).length,
      mes: s('p30'), trimestre: s('p90'), semestre: s('p180'), ano: s('p365') };
  });
  return { produtos: por.filter((p) => p.ano > 0).sort((a, b) => b.ano - a.ano || a.nome.localeCompare(b.nome)),
    nuncaSaiu: por.filter((p) => p.ano === 0).map((p) => p.nome).sort((a, b) => a.localeCompare(b)) };
}

/** Grau sem lente com procura e grau que acaba antes de a compra chegar (entrega + reserva). */
export function avisos(graus: Grau[], aj: Ajustes, diasHist: number) {
  const janela = Math.max(14, Math.min(90, diasHist || 90));
  const prazo = aj.entrega_dias + aj.reserva_dias;
  const zerados: Grau[] = [], acabando: (Grau & { dias: number })[] = [];
  for (const g of graus) {
    if (!g.p90) continue;
    if (g.geral <= 0) { zerados.push(g); continue; }
    const dias = Math.round(g.geral / (g.p90 / janela));
    if (dias <= prazo) acabando.push({ ...g, dias });
  }
  zerados.sort((a, b) => b.p90 - a.p90);
  acabando.sort((a, b) => a.dias - b.dias);
  return { zerados, acabando, prazo };
}

export type ItemCompra = Grau & { comprar: number; custo: number };

/** Lista da compra grande. */
// 10/12/2026 (Carlos): "a sugestão de compras tem que seguir a menor quantidade": com o mínimo da prateleira, todo grau da grade
// (mesmo sem linha no banco e mesmo sem venda) fica com pelo menos o mínimo (VS por grau, MF por lado).
const CILS_G = [0, -0.25, -0.5, -0.75, -1, -1.25, -1.5, -1.75, -2];
const ADDS_G = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];
const faixaG = (de: number, ate: number) => { const r: number[] = []; const p = de <= ate ? 0.25 : -0.25;
  for (let v = de; p > 0 ? v <= ate + 1e-9 : v >= ate - 1e-9; v += p) r.push(Math.round(v * 100) / 100); return r; };
/** Os graus da grade padrão de uma lente (os mesmos da tela do estoque). */
export function casasDaGrade(tipo: string): { esf: number; cil: number; adicao: number; olho: string }[] {
  if (tipo === 'mf') return faixaG(0, 3).flatMap((esf) => ADDS_G.flatMap((adicao) => ['R', 'L'].map((olho) => ({ esf, cil: 0, adicao, olho }))));
  return [...faixaG(0, 6), ...faixaG(-0.25, -6)].flatMap((esf) => CILS_G.map((cil) => ({ esf, cil, adicao: 0, olho: '' })));
}

export function listaCompra(graus: Grau[], prods: Prod[], aj: Ajustes, diasHist: number, meses = aj.cobrir_meses,
  minimo?: { vs: number; mf: number } | null) {
  const janela = Math.max(14, Math.min(90, diasHist || 90));
  const cobrir = meses * 30 + aj.entrega_dias + aj.reserva_dias;
  const vendidos = new Set(graus.filter((g) => g.p365 > 0).map((g) => g.product_id));
  const prod = (id: string) => prods.find((p) => p.product_id === id);
  const preco = (id: string) => {
    const nome = (prod(id)?.nome || '').trim().toLowerCase();
    const v = Object.entries(aj.precos || {}).find(([k]) => k.trim().toLowerCase() === nome)?.[1];
    return v ? Number(v) : 0;
  };
  const itens: ItemCompra[] = [];
  const todos = [...graus];
  if (minimo) {
    const tem = new Set(graus.map(chaveGrau));
    for (const p of prods) for (const c of casasDaGrade(p.tipo)) {
      const g = { product_id: p.product_id, ...c, loja: 0, casa: 0, geral: 0, p30: 0, p90: 0, p180: 0, p365: 0 };
      if (!tem.has(chaveGrau(g))) todos.push(g);
    }
  }
  const naGrade = new Set(prods.flatMap((p) => casasDaGrade(p.tipo).map((c) => chaveGrau({ product_id: p.product_id, ...c }))));
  const minDe = (g: Grau) => !minimo || !naGrade.has(chaveGrau(g)) ? 0 : prod(g.product_id)?.tipo === 'mf' ? Number(minimo.mf || 0) : Number(minimo.vs || 0);
  for (const g of todos) {
    const vendeu = vendidos.has(g.product_id) && g.p90 > 0;
    const min = minDe(g);
    if (!vendeu && Math.max(g.geral, 0) >= min) continue;     // nunca saiu e tem o mínimo: fora da compra (Carlos)
    const precisa = Math.max(vendeu ? Math.ceil(g.p90 * cobrir / janela - 1e-9) : 0, min);
    let comprar = Math.max(0, precisa - g.geral);
    if (prod(g.product_id)?.tipo !== 'mf' && comprar % 2) comprar += 1;   // VS por par
    if (comprar) itens.push({ ...g, comprar, custo: Math.round(comprar * preco(g.product_id) / 2 * 100) / 100 });
  }
  const porProduto = prods.map((p) => {
    const is = itens.filter((i) => i.product_id === p.product_id);
    return { product_id: p.product_id, nome: p.nome, tipo: p.tipo, graus: is.length, pecas: is.reduce((t, i) => t + i.comprar, 0),
      custo: Math.round(is.reduce((t, i) => t + i.custo, 0) * 100) / 100, temPreco: preco(p.product_id) > 0,
      vendeu: vendidos.has(p.product_id) };
  });
  return { previa: diasHist < 90, janela, cobrir, itens, porProduto,
    pecas: itens.reduce((t, i) => t + i.comprar, 0), custo: Math.round(itens.reduce((t, i) => t + i.custo, 0) * 100) / 100,
    semPreco: porProduto.filter((p) => p.pecas && !p.temPreco).map((p) => p.nome) };
}
