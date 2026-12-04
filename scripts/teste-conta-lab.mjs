// Teste da conta do laboratório (03/12/2026). Rodar: node --no-warnings scripts/teste-conta-lab.mjs
import assert from "node:assert/strict";
import { resumoConta, lerValor, diaManaus } from "../src/pages/lab/contaLab.ts";
import { montarItensPuro } from "../supabase/functions/centofin-sync/itens.ts";

// Itens como a ponte monta: VS própria (70 o par) + armação brinde (50); OS do Altos não manda lente.
const produtos = new Map([["vs", { name: "Vs Foto Blu", category: "lentes", cost_price: 35 }],
                          ["arm", { name: "Armação X", category: "armacao", cost_price: 50 }]]);
const itens = montarItensPuro({
  produtos, brinde: 50, labPreco: new Map([["vs", 70]]),
  vendas: [{ id: "v1", sale_number: 10, created_at: "2026-12-02T15:00:00Z", payment_method: "pix", total: 200, entrada: 0 },
           { id: "v2", sale_number: 11, created_at: "2026-12-03T15:00:00Z", payment_method: "pix", total: 200, entrada: 0, fora: true },
           { id: "v0", sale_number: 9, created_at: "2026-11-30T15:00:00Z", payment_method: "pix", total: 200, entrada: 0 }],
  itensVenda: [{ id: 1, sale_id: "v1", product_id: "vs", description: "vs", quantity: 1, total: 200 },
               { id: 2, sale_id: "v2", product_id: "vs", description: "vs", quantity: 1, total: 200 },
               { id: 3, sale_id: "v0", product_id: "vs", description: "vs", quantity: 1, total: 200 }],
  oss: [], itensOs: [],
});
const r = resumoConta({
  inicio: "2026-12-01", hoje: "2026-12-03", itens, custoCompra: 500,
  movs: [{ data: "2026-12-02", tipo: "passei", valor: 100 }, { data: "2026-12-03", tipo: "solar", valor: 30 },
         { data: "2026-12-03", tipo: "compra", valor: 20 }, { data: "2026-12-03", tipo: "ajuste", valor: -5 },
         { data: "2026-11-20", tipo: "passei", valor: 999 }],                       // antes do início: fora
  envios: [{ loja: "solar", delta: -2, valor_par: 70, created_at: "2026-12-02T20:00:00Z" },
           { loja: "castanho", delta: -4, valor_par: 70, created_at: "2026-12-02T20:00:00Z" },   // Castanho não deve
           { loja: "solar", delta: -2, valor_par: 70, created_at: "2026-12-01T03:00:00Z" }],     // 30/11 em Manaus
});
// v1: lente 70 + armação 50 = 120; v2 (Altos): só a armação 50; v0 é de novembro
assert.equal(r.devido, 170);
assert.deepEqual(r.vendas.map((v) => [v.numero, v.lentes, v.armacoes, v.total]), [["11", 0, 50, 50], ["10", 70, 50, 120]]);
assert.deepEqual([r.passado, r.falta, r.solarPagou, r.compras, r.ajustes, r.saldo], [100, 70, 30, 20, -5, 105]);
assert.deepEqual([r.solarRecebeu, r.solarDeve], [70, 40]);
assert.deepEqual(r.compra, { custo: 500, faltaNaConta: 395 });
assert.equal(r.devidoMes, 170);
assert.equal(diaManaus("2026-12-01T03:00:00Z"), "2026-11-30");

assert.equal(lerValor("1.545,50"), 1545.5); assert.equal(lerValor("1545.5"), 1545.5); assert.equal(lerValor("R$ 80"), 80);
assert.equal(lerValor("-10"), null); assert.equal(lerValor("-10", true), -10); assert.equal(lerValor("abc"), null);
assert.equal(lerValor("0"), null);
console.log("teste-conta-lab: OK");
