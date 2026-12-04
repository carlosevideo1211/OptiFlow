// Teste do cartão "🔔 Para hoje" (Etapa 5, 04/12/2026). Rodar: node --no-warnings scripts/teste-avisos-inicio.mjs
import assert from "node:assert/strict";
import { montarAvisos, diasEntre, diaDaSemana } from "../src/pages/financeiro/avisosInicio.ts";

assert.equal(diaDaSemana("2026-12-09"), 3);   // quarta
assert.equal(diaDaSemana("2026-12-11"), 5);   // sexta
assert.equal(diasEntre("2026-12-28", "2027-01-11"), 14);

const textos = (a) => a.map((x) => x.tipo + ": " + x.texto);

// nada para fazer
assert.deepEqual(montarAvisos({ hoje: "2026-12-04", lancs: [] }), []);

// contas: atrasada, vence em 2 dias, longe (fora), retirada (fora), paga (fora)
const lancs = [
  { type: "despesa", status: "pendente", category: "Aluguel", description: "Aluguel", amount: 3400, due_date: "2026-12-01" },
  { type: "despesa", status: "pendente", category: "Impostos", description: "DAS (Simples Nacional)", amount: 2264.41, due_date: "2026-12-20" },
  { type: "despesa", status: "pendente", category: "Internet", description: "Internet", amount: 100, due_date: "2026-12-30" },
  { type: "despesa", status: "pendente", category: "Retirada do dono", description: "Retirada", amount: 500, due_date: "2026-12-01" },
  { type: "despesa", status: "pago", category: "Luz", description: "Luz", amount: 500, due_date: "2026-12-02" },
];
let a = montarAvisos({ hoje: "2026-12-18", lancs });
assert.equal(a.length, 2);
assert.match(a[0].texto, /^1 conta atrasada \(R\$\s3\.400,00\)$/);
assert.equal(a[0].nivel, "vermelho");
assert.match(a[1].texto, /^DAS \(Simples Nacional\) vence em 2 dias/);
assert.match(montarAvisos({ hoje: "2026-12-20", lancs })[1].texto, /vence hoje/);
assert.match(montarAvisos({ hoje: "2026-12-19", lancs })[1].texto, /vence amanhã/);
assert.equal(montarAvisos({ hoje: "2026-12-16", lancs }).filter((x) => /DAS/.test(x.texto)).length, 0);   // 4 dias: ainda não

// laboratório: acima de R$ 300 avisa; abaixo, só com 7 dias sem passar
const lab = (falta, ultimo, hoje = "2026-12-04") => montarAvisos({ hoje, lancs: [], lab: { falta, inicio: "2026-12-01", ultimoPassei: ultimo } });
assert.match(lab(1545, null)[0].texto, /^Falta passar R\$\s1\.545,00 para o laboratório$/);
assert.equal(lab(250, null).length, 0);                                   // 3 dias desde o início
assert.equal(lab(250, null, "2026-12-08").length, 1);                     // 7 dias
assert.equal(lab(250, "2026-12-05", "2026-12-08").length, 0);
assert.match(lab(400, "2026-12-05", "2026-12-08")[0].texto, /último em 05\/12/);
assert.equal(lab(0, null, "2026-12-30").length, 0);

// viagem: quarta e sexta; nos outros dias, graus para repor
const vg = { leve: 12, osEsperando: 3, grausPrateleira: 5 };
assert.deepEqual(textos(montarAvisos({ hoje: "2026-12-23", lancs: [], viagem: vg })), ["viagem: Hoje tem viagem: levar 12 lentes, 3 OS esperando"]);
assert.deepEqual(textos(montarAvisos({ hoje: "2026-12-22", lancs: [], viagem: vg })), ["graus: 5 graus para repor na prateleira (vai na próxima viagem)"]);
assert.equal(montarAvisos({ hoje: "2026-12-22", lancs: [], viagem: { leve: 0, osEsperando: 0, grausPrateleira: 0 } }).length, 0);
assert.equal(montarAvisos({ hoje: "2026-12-04", lancs: [], viagem: null }).length, 0);   // viagem ainda não ligada

// compra grande: 15 dias antes até o dia
const cp = (hoje, custo, saldo) => montarAvisos({ hoje, lancs: [], compra: { dataPedido: "2027-01-11", custo, saldo } });
assert.equal(cp("2026-12-26", 5000, 6000).length, 0);                    // 16 dias antes
assert.match(cp("2026-12-27", 5000, 6000)[0].texto, /^Compra grande em 11\/01 \(faltam 15 dias\): a conta do laboratório cobre/);
assert.match(cp("2027-01-10", 5000, 3000)[0].texto, /\(amanhã\): faltam R\$\s2\.000,00 na conta/);
assert.equal(cp("2027-01-10", 5000, 3000)[0].nivel, "amarelo");
assert.match(cp("2027-01-11", null, 3000)[0].texto, /\(hoje\): tem R\$\s3\.000,00 na conta/);
assert.equal(cp("2027-01-12", 5000, 3000).length, 0);

console.log("teste-avisos-inicio: OK");
