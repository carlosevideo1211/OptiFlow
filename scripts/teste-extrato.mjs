// Teste da leitura do extrato (Etapa 3B, 04/12/2026). Rodar: node --no-warnings scripts/teste-extrato.mjs
import assert from "node:assert/strict";
import { chaveNome, separar, montarGravacoes, pronta } from "../src/pages/financeiro/extrato.ts";

// o nome sem números, CPF mascarado e o nome do banco
assert.equal(chaveNome("Transferência enviada pelo Pix - MARIA SILVA - •••.123.456-•• - NU PAGAMENTOS - IP (0260) Agência: 1 Conta: 123-4"),
  "transferencia enviada pelo pix maria silva");
assert.equal(chaveNome("COMPRA ELO DEBITO VISTA 03/12 POSTO 2000"), "compra elo debito vista posto");

const T = "t1";
// ── conta da loja: só saídas ──
const movs = [
  { data: "2026-12-01", valor: 3400, descricao: "Transferência recebida - CLIENTE" },                 // entrada: fora
  { data: "2026-12-02", valor: -3400, descricao: "Transferência enviada pelo Pix - JOSE ALUGUEIS" },  // já lançada (aluguel pago dia 04)
  { data: "2026-12-03", valor: -150, descricao: "Transferência enviada pelo Pix - MARIA SILVA" },     // nome aprendido: Salário
  { data: "2026-12-03", valor: -150, descricao: "Transferência enviada pelo Pix - MARIA SILVA" },     // a mesma, de novo no dia
  { data: "2026-12-03", valor: -1545, descricao: "Transferência enviada pelo Pix - OTICA LAB" },      // já é um Passei
  { data: "2026-12-04", valor: -20, descricao: "Tarifa" },                                           // aprendido: ignorar
  { data: "2026-12-04", valor: -80, descricao: "Pix QRS POSTO", id: "F1" },                            // novo
];
const lancs = [
  { type: "despesa", status: "pago", amount: 3400, paid_at: "2026-12-04T15:00:00Z" },
  { type: "despesa", status: "pendente", amount: 150, due_date: "2026-12-03" },   // pendente não conta como lançado
];
const labMovs = [{ data: "2026-12-04", tipo: "passei", valor: 1545 }];
const regras = [
  { conta: "loja", chave: "transferencia enviada pelo pix maria silva", acao: "despesa", categoria: "Salário" },
  { conta: "loja", chave: "tarifa", acao: "ignorar" },
  { conta: "lab", chave: "pix qrs posto", acao: "compra" },   // regra da outra conta: não vale aqui
];
let s = separar({ conta: "loja", movs, lancs, labMovs, regras });
assert.equal(s.foraDaConta, 1); assert.equal(s.jaLancados, 2); assert.equal(s.ignoradas, 1);
assert.deepEqual(s.faltam.map((l) => [l.mov.valor, l.acao, l.categoria, l.aprendida]),
  [[-150, "despesa", "Salário", true], [-150, "despesa", "Salário", true], [-80, null, null, false]]);
assert.notEqual(s.faltam[0].extratoId, s.faltam[1].extratoId);           // duas iguais no mesmo dia: ids diferentes
assert.equal(s.faltam[2].extratoId, "loja:id:F1");
assert.equal(pronta(s.faltam[2]), false);

// escolhe e monta: a do posto vira Fornecedor; uma Maria vira retirada; aprende a última escolha por nome
s.faltam[2].acao = "despesa"; s.faltam[2].categoria = "Fornecedor";
s.faltam[1].acao = "retirada";
let g = montarGravacoes("loja", s.faltam, T);
assert.deepEqual(g.fts.map((f) => [f.category, f.amount, f.paid_at, f.status, f.origin, f.extrato_id.slice(0, 5)]),
  [["Salário", 150, "2026-12-03T16:00:00Z", "pago", "extrato", "loja:"], ["Retirada do dono", 150, "2026-12-03T16:00:00Z", "pago", "extrato", "loja:"],
   ["Fornecedor", 80, "2026-12-04T16:00:00Z", "pago", "extrato", "loja:"]]);
assert.equal(g.labMovs.length, 0);
assert.deepEqual(g.regras.map((r) => [r.chave, r.acao, r.categoria]),
  [["transferencia enviada pelo pix maria silva", "retirada", null], ["pix qrs posto", "despesa", "Fornecedor"]]);

// ler o mesmo extrato de novo: o que foi lançado não aparece mais
const lancs2 = [...lancs, ...g.fts];
s = separar({ conta: "loja", movs, lancs: lancs2, labMovs, regras });
assert.equal(s.faltam.length, 0); assert.equal(s.jaLancados, 5);

// passei pelo extrato da loja vira movimento da conta do laboratório
const p = separar({ conta: "loja", movs: [{ data: "2026-12-05", valor: -500, descricao: "Pix enviado OTICA LAB" }], lancs: [], labMovs: [], regras: [] });
p.faltam[0].acao = "passei";
g = montarGravacoes("loja", p.faltam, T);
assert.deepEqual(g.labMovs.map((m) => [m.tipo, m.valor, m.data]), [["passei", 500, "2026-12-05"]]);
assert.equal(g.fts.length, 0);

// ── conta do laboratório (Nubank): entradas = Passei/Solar, saídas = compra; só desde o início da conta ──
const nu = [
  { data: "2026-11-28", valor: 900, descricao: "Transferência recebida - OTICA" },          // antes do início: fora
  { data: "2026-12-02", valor: 1545, descricao: "Transferência recebida - OTICA EVANGELISTA" }, // já é o Passei de 04/12
  { data: "2026-12-06", valor: 300, descricao: "Transferência recebida - SOLAR" },           // aprendido: Solar
  { data: "2026-12-07", valor: -2000, descricao: "Pix enviado - FORNECEDOR LENTES" },        // compra
  { data: "2026-12-08", valor: 50, descricao: "Rendimento" },                                // ignorar
];
s = separar({ conta: "lab", movs: nu, lancs: [], labMovs, regras: [{ conta: "lab", chave: "transferencia recebida solar", acao: "solar" }], desde: "2026-12-01" });
assert.equal(s.foraDaConta, 1); assert.equal(s.jaLancados, 1);
assert.deepEqual(s.faltam.map((l) => [l.mov.valor, l.acao]), [[300, "solar"], [-2000, null], [50, null]]);   // sem nome aprendido: a pessoa escolhe
s.faltam[1].acao = "compra"; s.faltam[2].acao = "ignorar";
g = montarGravacoes("lab", s.faltam, T);
assert.deepEqual(g.labMovs.map((m) => [m.tipo, m.valor, m.descricao]),
  [["solar", 300, "pelo extrato"], ["compra", 2000, "Pix enviado - FORNECEDOR LENTES"]]);
assert.deepEqual(g.regras.map((r) => [r.conta, r.acao]), [["lab", "solar"], ["lab", "compra"], ["lab", "ignorar"]]);

console.log("teste-extrato: OK");
