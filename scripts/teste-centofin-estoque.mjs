// Teste do estoque geral de lentes da ponte (Etapa 3, 02/12/2026). Rodar: node --no-warnings scripts/teste-centofin-estoque.mjs
import assert from "node:assert/strict";
import { montarEstoquePuro } from "../supabase/functions/centofin-sync/estoque.ts";

const agora = Date.parse("2026-12-02T12:00:00Z");
const dias = (n) => new Date(agora - n * 864e5).toISOString();
const produtos = new Map([["vs", { name: "Vs Foto Blu " }], ["mf", { name: "Mf Foto Ar" }]]);
const tipos = new Map([["vs", "vs"], ["mf", "mf"]]);

const r = montarEstoquePuro({
  produtos, tipos, agora,
  loja: [{ product_id: "vs", esf: -1, cil: -0.5, adicao: 0, olho: "", quantidade: 2 },
         { product_id: "mf", esf: 1, cil: 0, adicao: 2, olho: "R", quantidade: -1 }],      // negativo: vendeu sem ter na loja
  casa: [{ product_id: "vs", esf: "-1.00", cil: "-0.50", adicao: "0.00", olho: "", quantidade: 10 },   // texto do banco
         { product_id: "mf", esf: 1, cil: 0, adicao: 2, olho: "L", quantidade: 4 },
         { product_id: "vs", esf: 3, cil: 0, adicao: 0, olho: "", quantidade: 0 }],         // zerado e sem saída: some
  movs: [{ product_id: "vs", esf: -1, cil: -0.5, adicao: 0, olho: "", delta: -2, motivo: "os", created_at: dias(5) },
         { product_id: "vs", esf: -1, cil: -0.5, adicao: 0, olho: "", delta: -1, motivo: "os", created_at: dias(40) },
         { product_id: "vs", esf: -1, cil: -0.5, adicao: 0, olho: "", delta: -1, motivo: "os", created_at: dias(100) },  // fora dos 90
         { product_id: "mf", esf: 1, cil: 0, adicao: 2, olho: "R", delta: 0, motivo: "fora", obs: "1", created_at: dias(3) },
         { product_id: "mf", esf: 2, cil: 0, adicao: 2, olho: "L", delta: 0, motivo: "fora", obs: "", created_at: dias(3) }],  // só procura
});

assert.equal(r.length, 4, JSON.stringify(r));
// Etapa 8: mês, trimestre, semestre e ano (a saída de 100 dias atrás conta no semestre e no ano)
const vs = r.find((l) => l.product_id === "vs");
assert.deepEqual([vs.produto, vs.tipo, vs.loja, vs.casa, vs.geral, vs.saiu30, vs.saiu90, vs.fora90], ["Vs Foto Blu", "vs", 2, 10, 12, 2, 3, 0]);
assert.deepEqual([vs.saiu180, vs.saiu365, vs.fora30], [4, 4, 0]);
const mfR = r.find((l) => l.product_id === "mf" && l.olho === "R" && l.esf === 1);
assert.deepEqual([mfR.loja, mfR.casa, mfR.geral, mfR.fora90], [-1, 0, -1, 1]);
const mfL = r.find((l) => l.product_id === "mf" && l.olho === "L" && l.esf === 1);
assert.deepEqual([mfL.casa, mfL.geral, mfL.saiu90], [4, 4, 0]);
const so = r.find((l) => l.esf === 2);
assert.deepEqual([so.geral, so.fora90], [0, 1]);
assert.deepEqual([so.fora30, so.fora180, so.fora365], [1, 1, 1]);
// saída de mais de 1 ano não entra
const velho = montarEstoquePuro({ produtos, tipos, agora, loja: [], casa: [],
  movs: [{ product_id: "vs", esf: 5, cil: 0, adicao: 0, olho: "", delta: -1, motivo: "os", created_at: dias(400) }] });
assert.equal(velho.length, 0);
console.log("teste-centofin-estoque: OK");
