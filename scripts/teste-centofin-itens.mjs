// Teste da regra dos itens mandados ao Centofin (supabase/functions/centofin-sync/itens.ts), com vendas inventadas.
// Rodar: node scripts/teste-centofin-itens.mjs   (Node 23.6 ou mais novo lê o .ts direto)
import assert from "node:assert/strict";
import { montarItensPuro, ratear } from "../supabase/functions/centofin-sync/itens.ts";

const soma = (l, c) => Math.round(l.reduce((a, x) => a + x[c], 0) * 100) / 100;
const produtos = new Map([
  ["mfblu", { name: "Mf Foto Blu", category: "Lente de Grau", cost_price: 70 }],
  ["vsblu", { name: "Vs Foto Blu", category: "Lente de Grau", cost_price: 35 }],
  ["arm", { name: "Armação Metal Fechado", category: "Armação", cost_price: 50 }],
  ["poly", { name: "vs poly", category: "Armação", cost_price: 310 }],
]);
const d = "2026-11-18T15:00:00Z";
const base = { produtos, brinde: 50, oss: [], itensOs: [] };

// 1) desconto: preço cheio 980, desconto 80, entrada 250, total 650 -> vale 900
let r = montarItensPuro({ ...base,
  vendas: [{ id: "v1", sale_number: 1, created_at: d, payment_method: "crediario", total: 650, entrada: 250 }],
  itensVenda: [{ id: "i1", sale_id: "v1", product_id: "mfblu", description: "Mf Foto Blu", quantity: 1, total: 980 }] });
assert.equal(soma(r, "valor"), 900, "valor com desconto");
assert.equal(r.length, 2, "lente + armação de brinde");
assert.equal(soma(r, "custo"), 120, "70 da lente + 50 da armação");

// 2) dois pares na mesma venda: 2 armações de brinde
r = montarItensPuro({ ...base,
  vendas: [{ id: "v2", sale_number: 2, created_at: d, payment_method: "crediario", total: 1000, entrada: 600 }],
  itensVenda: [{ id: "a", sale_id: "v2", product_id: "mfblu", description: "Mf Foto Blu", quantity: 1, total: 1380 },
               { id: "b", sale_id: "v2", product_id: "vsblu", description: "Vs Foto Blu", quantity: 1, total: 980 }] });
const brinde = r.find((x) => x.produto === "Armação (brinde)");
assert.equal(brinde.quantidade, 2, "uma armação por par");
assert.equal(brinde.custo, 100);
assert.equal(brinde.ext_id, "arm:venda:2", "mesmo id de antes (o Centofin atualiza, não duplica)");
assert.equal(soma(r, "valor"), 1600);

// 3) armação cobrada: sem brinde
r = montarItensPuro({ ...base,
  vendas: [{ id: "v3", sale_number: 3, created_at: d, payment_method: "pix", total: 1000, entrada: 0 }],
  itensVenda: [{ id: "c", sale_id: "v3", product_id: "mfblu", description: "Mf Foto Blu", quantity: 1, total: 1380 },
               { id: "e", sale_id: "v3", product_id: "arm", description: "Armação Metal Fechado", quantity: 1, total: 290 }] });
assert.ok(!r.some((x) => x.produto === "Armação (brinde)"), "armação cobrada não ganha brinde");
assert.equal(soma(r, "valor"), 1000);
assert.equal(soma(r, "custo"), 120);

// 4) lente cadastrada como Armação (poly) conta como lente e ganha armação de brinde
r = montarItensPuro({ ...base,
  vendas: [{ id: "v4", sale_number: 4, created_at: d, payment_method: "credito", total: 1980, entrada: 0 }],
  itensVenda: [{ id: "f", sale_id: "v4", product_id: "poly", description: "vs poly", quantity: 1, total: 1980 }] });
assert.equal(r[0].categoria, "Lentes");
assert.equal(soma(r, "custo"), 360);

// 5) OS sem venda: só a entregue conta (orçamento, confirmada e pronta não)
r = montarItensPuro({ ...base, vendas: [], itensVenda: [],
  oss: ["orcamento", "confirmada", "pronta", "entregue"].map((s, k) => ({ id: `o${k}`, os_number: 10 + k, created_at: d, status: s, total: 600, entrada: 380 })),
  itensOs: [0, 1, 2, 3].map((k) => ({ id: `x${k}`, os_id: `o${k}`, product_id: "vsblu", descricao: "Vs Foto Blu", quantidade: 1, valor_total: 980 })) });
assert.deepEqual([...new Set(r.map((x) => x.numero))], ["13"], "só a OS entregue");
assert.equal(soma(r, "valor"), 980);

// 6) venda de graça (dinheiro todo de entrada, total 0) e arredondamento que fecha no centavo
r = montarItensPuro({ ...base,
  vendas: [{ id: "v6", sale_number: 6, created_at: d, payment_method: "dinheiro", total: 0, entrada: 680 }],
  itensVenda: [{ id: "g", sale_id: "v6", product_id: "vsblu", description: "Vs Foto Blu", quantity: 1, total: 980 }] });
assert.equal(soma(r, "valor"), 680);
assert.deepEqual(ratear([100, 100, 100], 100), [33.33, 33.33, 33.34]);
assert.deepEqual(ratear([0, 50], 40), [0, 40]);
assert.deepEqual(ratear([0, 0], 40), [0, 0], "sem preço: não inventa valor");
assert.equal(r[0].data, "2026-11-18", "data de Manaus");

console.log("teste-centofin-itens: OK");
