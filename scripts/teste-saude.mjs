// Teste do cartão "❤️ Saúde da empresa" (Etapa 7, 05/12/2026). Rodar: node --no-warnings scripts/teste-saude.mjs
// Números inventados, parecidos com os de uma ótica pequena.
import assert from "node:assert/strict";
import { calcularSaude } from "../src/pages/financeiro/saude.ts";

const res = (mes, vendeu, sobrouVendas, despesas, parcelas, retirada) =>
  ({ mes, vendeu, sobrouVendas, despesas, parcelas, retirada, lucro: sobrouVendas - despesas });
const fixa = (id, nome, valor, dia, categoria, fim = null) => ({ id, nome, valor, dia, categoria, inicio: "2026-12", fim, ativo: true });
const fixas = [fixa("alu", "Aluguel", 3000, 10, "Aluguel"), fixa("sal", "Funcionários", 5000, 10, "Salário"),
  fixa("emp", "Empréstimo banco", 1000, 10, "Empréstimo", "2027-02")];
// 6 despesas pagas em novembro (mês "completo") somando 2.000
const pagosNov = Array.from({ length: 6 }, (_, i) => ({ type: "despesa", category: "Outros", amount: i < 5 ? 300 : 500,
  paid_at: `2026-11-1${i}T16:00:00Z` }));
const recNov = [{ type: "receita", category: "Pix", amount: 12000, paid_at: "2026-11-20T16:00:00Z" },
  { type: "receita", category: "Crediário", amount: 9999, paid_at: "2026-11-21T16:00:00Z" }];   // crediário não conta nas vendas normais
const pend = (type, category, amount, due_date, extra = {}) => ({ type, category, amount, due_date, ...extra });

function base(over = {}) {
  return {
    hoje: "2026-12-05",
    meses: [res("2026-10", 15000, 13500, 0, 0, 0), res("2026-11", 20000, 18000, 2000, 1000, 9000), res("2026-12", 4000, 3600, 0, 0, 0)],
    pendentes: [
      pend("despesa", "Aluguel", 3000, "2026-12-10", { conta_fixa_id: "alu", description: "Aluguel" }),
      pend("despesa", "Salário", 5000, "2026-12-10", { conta_fixa_id: "sal", description: "Funcionários" }),
      pend("despesa", "Empréstimo", 1000, "2026-12-10", { conta_fixa_id: "emp", description: "Empréstimo banco" }),
      pend("despesa", "Retirada do dono", 700, "2026-12-08"),                 // retirada: fora das contas
      pend("despesa", "Internet", 100, "2026-12-30"),                         // depois de 15 dias: fora
      pend("receita", "Crediário", 3000, "2026-12-12"), pend("receita", "Crediário", 1000, "2026-11-20"),   // atrasada
      pend("receita", "Crediário", 6000, "2027-03-10"),
    ],
    pagos: [...pagosNov, ...recNov],
    fixas,
    saldoLoja: { valor: 7000, data: "2026-12-04", origem: "extrato" },
    ...over,
  };
}

// ── 1. pagar: tem 7.000 + entra 3.000 − sai 9.000 = sobra 1.000 → verde
let s = calcularSaude(base());
assert.equal(s.pagar.sai, 9000);
assert.equal(s.pagar.entraCred, 3000);
assert.equal(s.pagar.sobra, 1000);
assert.equal(s.pagar.sinal, "verde");
assert.equal(s.pagar.vendasNormais, 6000);           // 12.000 em 30 dias -> 6.000 em 15 (sem o crediário)
// saldo menor: faltam 2.000, as vendas normais (6.000) cobrem → amarelo; faltam 8.000 → vermelho
assert.equal(calcularSaude(base({ saldoLoja: { valor: 4000, data: "2026-12-04" } })).pagar.sinal, "amarelo");
s = calcularSaude(base({ saldoLoja: { valor: 0, data: "2026-12-04" }, pagos: pagosNov }));
assert.equal(s.pagar.sinal, "vermelho");
assert.match(s.pagar.frase, /^Faltam R\$\s6\.000 para as contas até 10\/12/);
// sem saldo: amarelo e pede o saldo; saldo antigo: avisa
s = calcularSaude(base({ saldoLoja: null }));
assert.equal(s.pagar.sinal, "amarelo"); assert.ok(s.pagar.semSaldo); assert.match(s.pagar.frase, /Informe o saldo/);
assert.ok(calcularSaude(base({ saldoLoja: { valor: 7000, data: "2026-11-20" } })).pagar.saldoVelho);
// conta fixa que ainda não virou conta a pagar entra na soma
s = calcularSaude(base({ pendentes: base().pendentes.filter(l => l.conta_fixa_id !== "sal") }));
assert.equal(s.pagar.sai, 9000);
assert.ok(s.pagar.contas.some(c => c.nome === "Funcionários"));
// ...mas não se já foi paga
s = calcularSaude(base({ pendentes: base().pendentes.filter(l => l.conta_fixa_id !== "sal"),
  pagos: [...pagosNov, ...recNov, { type: "despesa", category: "Salário", amount: 5000, paid_at: "2026-12-03T16:00:00Z", conta_fixa_id: "sal", conta_fixa_mes: "2026-12" }] }));
assert.equal(s.pagar.sai, 4000);

// ── 2. empatar: margem do mês passado 90%; gastos = fixas 9.000 (maior que os 3.000 de novembro) → empate 10.000
// ritmo: costuma vender 17.500 (média out/nov, menor que nov) e já vendeu 4.000 em 5 dias (24.800 no mês):
//        5/31 × 24.800 + 26/31 × 17.500 = 18.677,42
s = calcularSaude(base());
assert.equal(s.empatar.gastos, 9000);
assert.equal(s.empatar.empate, 10000);
assert.equal(s.empatar.ritmo, 18677.42);
assert.equal(s.empatar.sinal, "verde");
// gastos do mês passado maiores que as fixas: vale o mês passado
assert.equal(calcularSaude(base({ meses: [base().meses[0], res("2026-11", 20000, 18000, 12000, 1000, 0), base().meses[2]] })).empatar.gastos, 13000);
s = calcularSaude(base({ meses: [res("2026-10", 10000, 9000, 0, 0, 0), res("2026-11", 9000, 8100, 2000, 1000, 0), res("2026-12", 1500, 1350, 0, 0, 0)] }));
assert.equal(s.empatar.ritmo, 9048.39);               // 90% do empate
assert.equal(s.empatar.sinal, "amarelo");
s = calcularSaude(base({ meses: [res("2026-10", 5000, 4500, 0, 0, 0), res("2026-11", 6000, 5400, 2000, 1000, 0), res("2026-12", 1000, 900, 0, 0, 0)] }));
assert.equal(s.empatar.sinal, "vermelho");
assert.match(s.empatar.frase, /faltam R\$\s9\.000 de vendas/);

// ── 3. retirada: aguenta = 18.677,42 × 0,9 − 9.000 = 7.809,68
s = calcularSaude(base());
assert.equal(s.retirada.aguenta, 7809.68);
assert.equal(s.retirada.sinal, "verde");
assert.deepEqual(s.retirada.passado, { mes: "2026-11", aguentava: 15000, tirou: 9000 });   // lucro 16.000 − empréstimo 1.000
assert.match(s.retirada.frase, /dá para tirar cerca de R\$\s7\.810 em dezembro/);
const comTirou = (v) => calcularSaude(base({ meses: [...base().meses.slice(0, 2), res("2026-12", 4000, 3600, 0, 0, v)] })).retirada;
assert.equal(comTirou(6000).sinal, "amarelo");         // 77%
assert.equal(comTirou(8000).sinal, "vermelho");
assert.match(comTirou(8000).frase, /tirou R\$\s190 a mais/);

// ── 4. crediário: 1.000 atrasado de 10.000 = 10% → verde; 3.000 de 12.000 = 25% → amarelo; mais → vermelho
s = calcularSaude(base());
assert.equal(s.crediario.aReceber, 10000); assert.equal(s.crediario.atrasado, 1000); assert.equal(s.crediario.pct, 10);
assert.equal(s.crediario.sinal, "verde");
s = calcularSaude(base({ pendentes: [...base().pendentes, pend("receita", "Crediário", 2000, "2025-10-01")] }));
assert.equal(s.crediario.sinal, "amarelo"); assert.equal(s.crediario.antigo, 2000);
s = calcularSaude(base({ pendentes: [...base().pendentes, pend("receita", "Crediário", 3000, "2026-10-01")] }));
assert.equal(s.crediario.sinal, "vermelho");

// ── 5. dívidas: empréstimo de 1.000 de 12/2026 a 02/2027 = 3.000
s = calcularSaude(base());
assert.equal(s.dividas.total, 3000);
assert.equal(s.dividas.fimTudo, "2027-02");
assert.equal(s.dividas.sinal, "verde");
assert.match(s.dividas.frase, /tudo acaba em fevereiro de 2027/);
// 1.000 por mês = 5% de 18.677 → verde (acima)
// parcela de dezembro já paga: faltam 2.000
s = calcularSaude(base({ pagos: [...pagosNov, { type: "despesa", category: "Empréstimo", amount: 1000, paid_at: "2026-12-02T16:00:00Z", conta_fixa_id: "emp", conta_fixa_mes: "2026-12" }] }));
assert.equal(s.dividas.total, 2000);

// ── 6. mês a mês: outubro sem despesas lançadas → sem lucro
s = calcularSaude(base());
assert.equal(s.mesAMes.length, 3);
assert.equal(s.mesAMes[0].lucro, null);
assert.equal(s.mesAMes[1].lucro, 16000);
assert.equal(s.mesAMes[1].aguentava, 15000);
assert.equal(s.mesAMes[2].lucro, 3600);               // mês em andamento: mostra porque novembro está completo

// ── geral: o pior; frase do pior
s = calcularSaude(base());
assert.equal(s.geral, "verde"); assert.match(s.frase, /saudável/);
s = calcularSaude(base({ saldoLoja: { valor: 0, data: "2026-12-04" }, pagos: pagosNov }));
assert.equal(s.geral, "vermelho"); assert.equal(s.frase, s.pagar.frase);

console.log("teste-saude: tudo certo ✓");
