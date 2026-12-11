// Teste da compra grande e do "quanto saiu" do laboratório (03/12/2026). Rodar: node --no-warnings scripts/teste-compra-grande.mjs
import assert from "node:assert/strict";
import { montarGraus, estatistica, avisos, listaCompra, diasDeHistorico, AJUSTES_PADRAO } from "../src/pages/lab/compraGrande.ts";

const agora = Date.parse("2027-02-01T15:00:00Z");
const dias = (n) => new Date(agora - n * 864e5).toISOString();
const prods = [{ product_id: "vs", nome: "Vs Foto Blu", tipo: "vs" }, { product_id: "mf", nome: "Mf Foto Ar", tipo: "mf" },
               { product_id: "br", nome: "Mf Br", tipo: "mf" }];
const G = (product_id, esf, quantidade, extra = {}) => ({ product_id, esf, cil: 0, adicao: 0, olho: "", quantidade, ...extra });
const M = (product_id, esf, delta, motivo, idade, extra = {}) => ({ product_id, esf, cil: 0, adicao: 0, olho: "", delta, motivo,
  created_at: dias(idade), ...extra });

const graus = montarGraus({
  prods, agora,
  casa: [G("vs", -1, 2), G("vs", -2, 10), G("br", 1, 8, { adicao: 2, olho: "R" }), G("x", 0, 5)],   // "x" não é do laboratório
  loja: [G("vs", -1, -1), G("vs", -2, 1)],                                                         // negativo conta 0
  movsLoja: [M("vs", -1, -2, "os", 10), M("vs", -1, -1, "os", 60), M("vs", -1, 0, "fora", 5, { obs: "2" }),
             M("vs", -1, -1, "os", 200), M("vs", -1, -1, "os", 400),                               // semestre não / ano sim / fora do ano
             M("mf", 1, -1, "os", 20, { adicao: 2, olho: "L" }), M("vs", -2, 1, "os", 3)],         // delta positivo (desfeito) ignora
  enviosLab: [M("vs", -2, -2, "envio", 15, { loja: "solar" }), M("vs", -2, -5, "envio", 15, { loja: "castanho" })],
});
const vs1 = graus.find((g) => g.product_id === "vs" && g.esf === -1);
assert.deepEqual([vs1.loja, vs1.casa, vs1.geral, vs1.p30, vs1.p90, vs1.p180, vs1.p365], [-1, 2, 2, 4, 5, 5, 6]);
const vs2 = graus.find((g) => g.product_id === "vs" && g.esf === -2);
assert.deepEqual([vs2.geral, vs2.p30, vs2.p365], [11, 2, 2]);                                      // só a Solar conta
assert.equal(graus.some((g) => g.product_id === "x"), false);

const est = estatistica(graus, prods);
assert.deepEqual(est.produtos.map((p) => [p.nome, p.mes, p.trimestre, p.semestre, p.ano, p.estoque, p.graus]),
  [["Vs Foto Blu", 6, 7, 7, 8, 13, 2], ["Mf Foto Ar", 1, 1, 1, 1, 0, 1]]);
assert.deepEqual(est.nuncaSaiu, ["Mf Br"]);

assert.equal(diasDeHistorico("2026-10-28T12:00:00Z", agora), 97);
const av = avisos(graus, AJUSTES_PADRAO, 97);
assert.deepEqual(av.zerados.map((g) => g.product_id), ["mf"]);
assert.deepEqual(av.acabando, []);                                       // VS -1: tem 2, 5 em 90 dias -> 36 dias > 30
const av2 = avisos(graus, { ...AJUSTES_PADRAO, entrega_dias: 30, reserva_dias: 10 }, 97);
assert.deepEqual(av2.acabando.map((g) => [g.product_id, g.esf, g.dias]), [["vs", -1, 36]]);

const aj = { ...AJUSTES_PADRAO, precos: { "vs foto blu": 35 } };
const c = listaCompra(graus, prods, aj, 97);
// VS -1: 5 em 90 dias -> 120 dias = ceil(6,67) = 7 - tem 2 = 5 -> par = 6; VS -2: 2 -> ceil(2,67) = 3 - 11 = 0;
// MF L: 1 -> 2 - 0 = 2 (MF por lado, sem arredondar); Mf Br nunca saiu: fora
assert.equal(c.previa, false); assert.equal(c.cobrir, 120);
assert.deepEqual(c.itens.map((i) => [i.product_id, i.esf, i.comprar, i.custo]), [["vs", -1, 6, 105], ["mf", 1, 2, 0]]);
assert.deepEqual([c.pecas, c.custo, c.semPreco], [8, 105, ["Mf Foto Ar"]]);
assert.equal(c.porProduto.find((p) => p.product_id === "br").vendeu, false);

// prévia: com 40 dias de histórico o ritmo é pelos 40 dias
const p = listaCompra(graus, prods, aj, 40);
assert.equal(p.previa, true); assert.equal(p.janela, 40);
assert.equal(p.itens.find((i) => i.product_id === "vs").comprar, 14);   // ceil(5*120/40)=15 - 2 = 13 -> par 14
// 1 mês para cobrir
assert.equal(listaCompra(graus, prods, aj, 97, 1).cobrir, 60);
// com o mínimo da prateleira (10/12/2026): todo grau da grade fica com pelo menos o mínimo, mesmo sem venda e sem linha no banco
const mn = listaCompra(graus, prods, aj, 97, undefined, { vs: 2, mf: 1 });
const de = (id, esf, ad = 0, olho = "") => mn.itens.find((i) => i.product_id === id && i.esf === esf && i.cil === 0 && i.adicao === ad && i.olho === olho);
assert.equal(de("br", 1, 2, "R"), undefined);                 // tem 8: não compra
assert.equal(de("br", 1, 2, "L").comprar, 1);                  // MF sem linha: 1 (o mínimo)
assert.equal(de("vs", -1).comprar, 6);                         // a venda pede mais que o mínimo: igual a antes
assert.equal(de("vs", 3).comprar, 2);                          // VS sem linha: 2 (o mínimo)
assert.equal(de("vs", -2), undefined);                         // tem 11
assert.equal(mn.porProduto.find((p) => p.product_id === "br").pecas, 233);   // 234 casas MF menos a que tem 8
assert.equal(mn.itens.some((i) => i.product_id === "vs" && i.esf === 7), false);  // fora da grade não entra pelo mínimo
console.log("teste-compra-grande: OK");
