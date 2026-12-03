// Teste do valor do laboratório por item (Etapa 6, 03/12/2026). Rodar: node --no-warnings scripts/teste-centofin-laboratorio.mjs
import assert from "node:assert/strict";
import { montarItensPuro } from "../supabase/functions/centofin-sync/itens.ts";

const produtos = new Map([["vsar", { name: "Vs Foto Ar", category: "Lente de Grau", cost_price: 20 }],
  ["poly", { name: "VS poly foto blue", category: "Lente de Grau", cost_price: 310 }],
  ["arm", { name: "Armação Metal", category: "Armação", cost_price: 50 }]]);
const labPreco = new Map([["vsar", 40]]);
const base = { produtos, brinde: 50, labPreco, itensOs: [], oss: [] };
const it = montarItensPuro({ ...base,
  vendas: [{ id: "v1", sale_number: 1, created_at: "2026-12-02T15:00:00Z", payment_method: "pix", total: 300, entrada: 0 },
           { id: "v2", sale_number: 2, created_at: "2026-12-02T15:00:00Z", payment_method: "pix", total: 300, entrada: 0, fora: true },
           { id: "v3", sale_number: 3, created_at: "2026-12-02T15:00:00Z", payment_method: "pix", total: 800, entrada: 0 }],
  itensVenda: [{ id: "a", sale_id: "v1", product_id: "vsar", description: "Vs Foto Ar", quantity: 1, total: 300 },
               { id: "b", sale_id: "v2", product_id: "vsar", description: "Vs Foto Ar", quantity: 1, total: 300 },
               { id: "c", sale_id: "v3", product_id: "poly", description: "VS poly", quantity: 1, total: 600 },
               { id: "d", sale_id: "v3", product_id: "arm", description: "Armação Metal", quantity: 1, total: 200 }] });
const lab = (n) => it.filter((x) => x.numero === String(n)).map((x) => [x.categoria, x.laboratorio]);
assert.deepEqual(lab(1), [["Lentes", 40], ["Armação", 50]]);   // lente própria + armação de brinde
assert.deepEqual(lab(2), [["Lentes", 0], ["Armação", 50]]);    // lente do Altos: só a armação
assert.deepEqual(lab(3), [["Lentes", 0], ["Armação", 50]]);    // poly não é do laboratório; armação cobrada vai
// loja sem laboratório: o campo nem aparece
const sem = montarItensPuro({ ...base, labPreco: undefined, vendas: [{ id: "v1", sale_number: 1, created_at: "2026-12-02T15:00:00Z", total: 300 }],
  itensVenda: [{ id: "a", sale_id: "v1", product_id: "vsar", description: "Vs Foto Ar", quantity: 1, total: 300 }] });
assert.ok(sem.every((x) => !("laboratorio" in x)));
console.log("teste-centofin-laboratorio: OK");
