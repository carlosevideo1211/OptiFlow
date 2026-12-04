// Teste das despesas e contas fixas (03/12/2026). Rodar: node --no-warnings scripts/teste-despesas.mjs
import assert from "node:assert/strict";
import { montarDespesa, contasFixasQueFaltam, avisosPagar, despesasDoMes, lerValor, diaNoMes, RETIRADA } from "../src/pages/financeiro/despesas.ts";

// despesa simples paga hoje
let d = montarDespesa({ valor: 150, vezes: 1, categoria: "Fornecedor", pagoHoje: true, hoje: "2026-12-03" });
assert.deepEqual(d.map((x) => [x.description, x.amount, x.due_date, x.status]), [["Fornecedor", 150, "2026-12-03", "pago"]]);
// 3 vezes: total dividido, centavos na última, meses seguintes no mesmo dia (31 -> fim do mês)
d = montarDespesa({ valor: 1000, vezes: 3, categoria: "Fornecedor", descricao: "Armações", pagoHoje: false, vence: "2027-01-31", hoje: "2026-12-03" });
assert.deepEqual(d.map((x) => [x.description, x.amount, x.due_date, x.status]),
  [["Armações (1/3)", 333.33, "2027-01-31", "pendente"], ["Armações (2/3)", 333.33, "2027-02-28", "pendente"], ["Armações (3/3)", 333.34, "2027-03-31", "pendente"]]);
// paguei hoje em 2 vezes: a 1ª paga hoje, a 2ª no mês que vem
d = montarDespesa({ valor: 100, vezes: 2, categoria: "Outros", pagoHoje: true, hoje: "2026-12-03" });
assert.deepEqual(d.map((x) => [x.due_date, x.status]), [["2026-12-03", "pago"], ["2027-01-03", "pendente"]]);
assert.equal(diaNoMes("2027-02", 30), "2027-02-28");

// contas fixas
const fixas = [
  { id: "das", nome: "DAS", valor: 2264.41, dia: 20, categoria: "Impostos", inicio: "2026-12", ativo: true },
  { id: "alug", nome: "Aluguel", valor: 3400, dia: 5, categoria: "Aluguel", inicio: "2026-11", ativo: true },
  { id: "parc", nome: "Martinato", valor: 2800, dia: 10, categoria: "Fornecedor", inicio: "2026-11", fim: "2026-11", ativo: true },
  { id: "off", nome: "Pausada", valor: 10, dia: 1, categoria: "Outros", inicio: "2026-01", ativo: false },
];
let f = contasFixasQueFaltam(fixas, [], "2026-12-03");
assert.deepEqual(f.map((x) => [x.conta_fixa_id, x.conta_fixa_mes, x.due_date, x.amount]),
  [["das", "2026-12", "2026-12-20", 2264.41], ["alug", "2026-12", "2026-12-05", 3400]]);
// já criada não repete; perto da virada do mês, cria a do mês seguinte (vence em até 7 dias)
f = contasFixasQueFaltam(fixas, [{ type: "despesa", category: "Impostos", amount: 1, due_date: "2026-12-20", status: "pago",
  conta_fixa_id: "das", conta_fixa_mes: "2026-12" }], "2026-12-29");
assert.deepEqual(f.map((x) => [x.conta_fixa_id, x.conta_fixa_mes]), [["alug", "2026-12"], ["alug", "2027-01"]]);

// avisos e retirada
const lancs = [
  { type: "despesa", category: "Aluguel", amount: 3400, due_date: "2026-12-01", status: "pendente" },     // atrasada
  { type: "despesa", category: "Internet", amount: 100, due_date: "2026-12-05", status: "pendente" },    // em 2 dias
  { type: "despesa", category: "Impostos", amount: 2264.41, due_date: "2026-12-09", status: "pendente" },// semana
  { type: "despesa", category: RETIRADA, amount: 900, due_date: "2026-12-04", status: "pendente" },      // não conta
  { type: "despesa", category: "Fornecedor", amount: 200, due_date: "2026-12-02", status: "pago", paid_at: "2026-12-02T15:00:00Z" },
  { type: "despesa", category: RETIRADA, amount: 1500, due_date: "2026-12-02", status: "pago", paid_at: "2026-12-02T15:00:00Z" },
  { type: "receita", category: "Venda", amount: 999, due_date: "2026-12-02", status: "pago", paid_at: "2026-12-02T15:00:00Z" },
];
const a = avisosPagar(lancs, "2026-12-03");
assert.deepEqual([a.atrasadas.length, a.logo.length, a.semana.length, a.valorAtrasadas, a.valorSemana], [1, 1, 2, 3400, 2364.41]);
assert.deepEqual(despesasDoMes(lancs, "2026-12"), { despesas: 200, retiradas: 1500 });

assert.equal(lerValor("1.545,50"), 1545.5); assert.equal(lerValor("80"), 80); assert.equal(lerValor("0"), null); assert.equal(lerValor("-3"), null);
console.log("teste-despesas: OK");
