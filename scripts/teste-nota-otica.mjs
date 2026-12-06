// Teste da nota das óticas (Etapa 8, 05/12/2026). Rodar: node --no-warnings scripts/teste-nota-otica.mjs
import assert from "node:assert/strict";
import { contaOtica, montarNota, numeroWhats, novaChave, pagamentoDe, periodo, textoWhatsApp } from "../src/pages/lab/notaOtica.ts";

const solar = { chave: "solar", nome: "Ótica Solar", inicio: "2026-12-01", saldo_inicial: 500 };
const envios = [
  { id: "e0", numero: 1, loja: "solar", created_at: "2026-11-28T16:00:00Z" },                 // antes do início: fora
  { id: "e1", numero: 2, loja: "solar", created_at: "2026-12-02T16:00:00Z", obs: "Josué" },
  { id: "e2", numero: 3, loja: "solar", created_at: "2026-12-09T03:00:00Z" },                 // 08/12 em Manaus
  { id: "e3", numero: 4, loja: "castanho", created_at: "2026-12-03T16:00:00Z" },              // outra loja
  { id: "e4", numero: 5, loja: "solar", created_at: "2026-12-04T16:00:00Z", desfeito: true }, // desfeito
];
const P = { mfa: "p1", vsb: "p2" };
const movs = [
  { envio_id: "e0", product_id: P.mfa, delta: -2, valor_par: 140 },
  { envio_id: "e1", product_id: P.mfa, delta: -4, valor_par: 140 },   // 2 pares = 280
  { envio_id: "e1", product_id: P.vsb, delta: -2, valor_par: 70 },    // 1 par = 70
  { envio_id: "e2", product_id: P.mfa, delta: -2, valor_par: 140 },   // 1 par = 140
  { envio_id: "e2", product_id: P.mfa, delta: -2, valor_par: 120 },   // mesmo produto, preço velho: linha à parte
  { envio_id: "e3", product_id: P.mfa, delta: -2, valor_par: 140 },
  { envio_id: "e4", product_id: P.mfa, delta: -2, valor_par: 140 },
];
const pagamentos = [
  { data: "2026-11-30", tipo: "solar", valor: 999 },                  // antes do início
  { data: "2026-12-03", tipo: "solar", valor: 300 },                  // sem ótica = Solar
  { data: "2026-12-08", tipo: "solar", valor: 100, otica: "solar" },
  { data: "2026-12-05", tipo: "solar", valor: 50, otica: "visao" },   // outra ótica
  { data: "2026-12-05", tipo: "passei", valor: 1000 },
];
const nomes = new Map([[P.mfa, "Mf Foto Ar"], [P.vsb, "Vs Foto Blu"]]);

assert.ok(pagamentoDe(pagamentos[1], "solar"));
assert.ok(!pagamentoDe(pagamentos[3], "solar"));
assert.ok(pagamentoDe(pagamentos[3], "visao"));

// conta: devia 500 + comprou (280 + 70 + 140 + 120 = 610) − pagou 400 = falta 710
const c = contaOtica({ otica: solar, envios, movs, pagamentos });
assert.deepEqual(c, { devia: 500, comprou: 610, pagou: 400, falta: 710, compras: 2 });

// nota do mês
let nt = montarNota({ otica: solar, envios, movs, pagamentos, nomes, de: "2026-12-01", ate: "2026-12-31" });
assert.equal(nt.total, 610);
assert.equal(nt.pecas, 10); assert.equal(nt.pares, 5);
assert.deepEqual(nt.itens.map(i => [i.lente, i.precoPar, i.pares, i.total]),
  [["Mf Foto Ar", 140, 3, 420], ["Mf Foto Ar", 120, 1, 120], ["Vs Foto Blu", 70, 1, 70]]);
assert.deepEqual(nt.compras.map(x => [x.numero, x.data, x.valor]), [[2, "2026-12-02", 350], [3, "2026-12-08", 260]]);
assert.equal(nt.pagouPeriodo, 400);
assert.equal(nt.conta.falta, 710);
// por pedido: cada compra com as lentes dela e o subtotal
assert.deepEqual(nt.compras.map(c => [c.numero, c.pares, c.valor, c.itens.length]), [[2, 3, 350, 2], [3, 2, 260, 2]]);
assert.deepEqual(nt.compras[1].itens.map(i => [i.lente, i.precoPar, i.total]), [["Mf Foto Ar", 140, 140], ["Mf Foto Ar", 120, 120]]);

// semana de 07 a 13/12: só a compra de 08/12 e o pagamento de 08/12
nt = montarNota({ otica: solar, envios, movs, pagamentos, nomes, de: "2026-12-07", ate: "2026-12-13" });
assert.equal(nt.total, 260); assert.equal(nt.pagouPeriodo, 100);

// uma compra só
nt = montarNota({ otica: solar, envios, movs, pagamentos, nomes, envioId: "e1" });
assert.equal(nt.total, 350); assert.equal(nt.de, "2026-12-02"); assert.equal(nt.ate, "2026-12-02");
assert.equal(nt.pagamentos.length, 0);
assert.match(textoWhatsApp(nt, v => "R$ " + v), /nota das lentes de 02\/12: 3 par\(es\), total R\$ 350/);
assert.match(textoWhatsApp(nt, v => "R$ " + v), /Já pagou: R\$ 400\. Falta pagar: R\$ 710\./);

// períodos (05/12/2026 é sábado)
assert.deepEqual(periodo("semana", "2026-12-05"), { de: "2026-11-30", ate: "2026-12-05" });
assert.deepEqual(periodo("semana", "2026-12-07"), { de: "2026-12-07", ate: "2026-12-07" });
assert.deepEqual(periodo("mes", "2026-12-05"), { de: "2026-12-01", ate: "2026-12-05" });
assert.deepEqual(periodo("mes_passado", "2026-12-05"), { de: "2026-11-01", ate: "2026-11-30" });
assert.deepEqual(periodo("mes_passado", "2027-01-10"), { de: "2026-12-01", ate: "2026-12-31" });

// WhatsApp e chave
assert.equal(numeroWhats("(92) 98599-5452"), "5592985995452");
assert.equal(numeroWhats("55 92 98599-5452"), "5592985995452");
assert.equal(numeroWhats("123"), null);
assert.equal(novaChave("Ótica Visão Clara", ["solar"]), "visao-clara");
assert.equal(novaChave("Solar", ["solar"]), "solar-2");
assert.equal(novaChave("Castanho", []), "castanho-2");

console.log("teste-nota-otica: tudo certo ✓");
