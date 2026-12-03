// Itens vendidos para o Centofin (relatório "o que mais vende" e lucro do escritório), sem acesso ao banco: recebe as
// linhas já lidas e devolve a lista pronta. Fica separado do index.ts para ser testado com vendas inventadas.
//
// Regras (02/12/2026, Etapa 1 do escritório da Castanho, combinadas com o Carlos):
//  - Valor de cada item = a parte dele no que o cliente pagou de verdade (preço cheio − desconto = restante + entrada).
//    Antes ia o preço cheio: novembro aparecia com R$ 59.630 vendidos em vez de R$ 52.570.
//  - OS sem venda só conta quando foi ENTREGUE (orçamento, confirmada e pronta ainda não são venda).
//  - Armação de brinde: uma por PAR de lente cobrado (antes era uma por venda), menos as armações cobradas.

export function diaManaus(ts: string | null): string {
  if (!ts) return "";
  return new Date(new Date(ts).getTime() - 4 * 3600e3).toISOString().slice(0, 10);
}

const CATEGORIAS: Record<string, string> = {
  armacao: "Armação", armacoes: "Armação", lente: "Lentes", lentes: "Lentes", lente_de_grau: "Lentes", lentes_de_grau: "Lentes", oculos_sol: "Óculos de sol",
  oculos_de_sol: "Óculos de sol", solar: "Óculos de sol", lente_contato: "Lente de contato", lentes_contato: "Lente de contato",
  acessorio: "Acessórios", acessorios: "Acessórios", servico: "Serviços", servicos: "Serviços", estojo: "Acessórios",
};
export function categoria(cat: string, descricao: string): string {
  const k = String(cat || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
  const d = String(descricao || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  // lente cadastrada na categoria "Armação" por engano (ex.: "vs poly", "VS poly foto blue" na Castanho)
  if ((k === "armacao" || k === "armacoes") && /^(vs|mf|bf)\b|lente|poly|foto|blu/.test(d)) return "Lentes";
  if (k) return CATEGORIAS[k] || (cat.charAt(0).toUpperCase() + cat.slice(1));
  if (/contato/.test(d)) return "Lente de contato";
  if (/lente|mult|bifoc|antirref|visao simples|policarb|poly|foto|blue|blu\b|transition|cr ?39|\bvs\b|\bmf\b|\bar\b/.test(d)) return "Lentes";
  if (/arma[cç]|aro /.test(d)) return "Armação";
  if (/sol/.test(d)) return "Óculos de sol";
  if (/conserto|ajuste|solda|consulta|exame/.test(d)) return "Serviços";
  return "Outros";
}

const r2 = (v: number) => Math.round(v * 100) / 100;

// Divide o que o cliente pagou entre os itens, na proporção do preço de cada um; a sobra do arredondamento fica no último.
export function ratear(valores: number[], pago: number): number[] {
  const soma = valores.reduce((a, v) => a + v, 0);
  if (!(soma > 0) || !(pago >= 0)) return valores.map(r2);
  const out = valores.map((v) => r2(v * pago / soma));
  const resto = r2(pago - out.reduce((a, v) => a + v, 0));
  if (resto) {
    const i = out.map((v, k) => [v, k]).filter(([v]) => v > 0).pop()?.[1] ?? out.length - 1;
    out[i] = r2(out[i] + resto);
  }
  return out;
}

export interface Entrada {
  produtos: Map<string, any>;            // id -> {name, category, cost_price}
  vendas: any[];                         // sales não canceladas: id, sale_number, created_at, payment_method, total, entrada
  itensVenda: any[];                     // sale_items: id, sale_id, product_id, description, quantity, total
  oss: any[];                            // OS sem venda: id, os_number, created_at, status, total, entrada
  itensOs: any[];                        // os_itens: id, os_id, product_id, descricao, quantidade, valor_total
  brinde?: number;                       // custo da armação de brinde (0 = a loja não tem a promoção)
  // Caixa do laboratório (Etapa 6, 03/12/2026): preço do par de cada lente do estoque próprio (lab_produto). Com isso cada
  // item ganha `laboratorio` = o que a venda passa para a conta do laboratório: lente própria = preço do par x qtd (nada
  // se a lente veio do fornecedor local: venda/OS com `fora`), armação = `brinde` (R$ 50) x qtd.
  labPreco?: Map<string, number>;
}

export function montarItensPuro(e: Entrada): any[] {
  const itens: any[] = [];
  const grupo = (origem: string, numero: any, criado: string, forma: string, pago: number, linhas: any[], fora = false) => {
    const precos = linhas.map((l) => Number(l.total || 0));
    const valores = ratear(precos, pago);
    const g: any[] = [];
    linhas.forEach((l, k) => {
      const p: any = l.product_id ? e.produtos.get(l.product_id) : null;
      const q = Number(l.qtd || 1);
      const it = {
        ext_id: l.ext, origem, numero: String(numero ?? ""), data: diaManaus(criado), descricao: l.desc || "",
        produto: p?.name || l.desc || "", categoria: categoria(p?.category || "", l.desc || p?.name || ""),
        quantidade: q, valor: valores[k], custo: p ? r2(Number(p.cost_price || 0) * q) : 0, forma: forma || "",
        cobrado: precos[k] > 0,
      } as any;
      if (e.labPreco) {
        const preco = l.product_id ? e.labPreco.get(l.product_id) : undefined;
        it.laboratorio = it.categoria === "Lentes" && preco !== undefined && !fora ? r2(preco * q)
          : it.categoria === "Armação" ? r2((e.brinde || 0) * q) : 0;
      }
      g.push(it);
    });
    if (e.brinde) {
      const pares = g.filter((x) => x.categoria === "Lentes" && x.cobrado).reduce((a, x) => a + x.quantidade, 0);
      const cobradas = g.filter((x) => x.categoria === "Armação" && x.cobrado).reduce((a, x) => a + x.quantidade, 0);
      const falta = pares - cobradas;
      if (falta > 0) {
        g.push({ ext_id: `arm:${origem}:${numero}`, origem, numero: String(numero ?? ""), data: diaManaus(criado),
          descricao: "Armação (brinde da promoção)", produto: "Armação (brinde)", categoria: "Armação",
          quantidade: falta, valor: 0, custo: r2(e.brinde * falta), forma: forma || "", cobrado: false,
          ...(e.labPreco ? { laboratorio: r2(e.brinde * falta) } : {}) });
      }
    }
    for (const x of g) { delete x.cobrado; itens.push(x); }
  };
  const porVenda = new Map<string, any[]>();
  for (const i of e.itensVenda) porVenda.set(i.sale_id, [...(porVenda.get(i.sale_id) || []), i]);
  for (const v of e.vendas) {
    const linhas = (porVenda.get(v.id) || []).map((i: any) => ({ ext: `si:${i.id}`, product_id: i.product_id,
      desc: i.description, qtd: i.quantity, total: i.total }));
    if (linhas.length) grupo("venda", v.sale_number, v.created_at, v.payment_method,
      Number(v.total || 0) + Number(v.entrada || 0), linhas, !!v.fora);
  }
  const porOs = new Map<string, any[]>();
  for (const i of e.itensOs) porOs.set(i.os_id, [...(porOs.get(i.os_id) || []), i]);
  for (const o of e.oss) {
    if (o.status !== "entregue") continue;   // orçamento, confirmada e pronta ainda não são venda
    const linhas = (porOs.get(o.id) || []).map((i: any) => ({ ext: `os:${i.id}`, product_id: i.product_id,
      desc: i.descricao, qtd: i.quantidade, total: i.valor_total }));
    if (linhas.length) grupo("os", o.os_number, o.created_at, "", Number(o.total || 0) + Number(o.entrada || 0), linhas, !!o.fora);
  }
  return itens;
}
