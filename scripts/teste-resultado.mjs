// Teste do resultado do mês (Etapa 4, 03/12/2026). Rodar: node --no-warnings scripts/teste-resultado.mjs
import assert from "node:assert/strict";
import { calcularResultado, custoItem, taxaVenda, nomeMes, somarMes, diaManaus, precoCompraLentes } from "../src/pages/financeiro/resultado.ts";

const T = { debito: 2, credito: 4, parcelado: 13 };
// taxa: débito, crédito à vista, crédito parcelado, crediário e pix sem taxa; entrada + restante
assert.equal(taxaVenda({ created_at: "", payment_method: "debito", total: 0, entrada: 500 }, T), 10);
assert.equal(taxaVenda({ created_at: "", payment_method: "credito", installments: 1, total: 1000 }, T), 40);
assert.equal(taxaVenda({ created_at: "", payment_method: "credito", installments: 3, total: 1000 }, T), 130);
assert.equal(taxaVenda({ created_at: "", payment_method: "crediario", installments: 5, total: 1000, entrada: 300 }, T), 0);
assert.equal(taxaVenda({ created_at: "", payment_method: "pix", total: 100 }, T), 0);

// custo pela regra A: lente e armação = o que vai para o laboratório; outros = cadastro
assert.equal(custoItem({ categoria: "Lentes", custo: 86.6, laboratorio: 70 }), 70);
assert.equal(custoItem({ categoria: "Lentes", custo: 86.6, laboratorio: 0 }), 0);      // fornecedor local: custo vem da despesa
assert.equal(custoItem({ categoria: "Armação", custo: 206, laboratorio: 50 }), 50);
assert.equal(custoItem({ categoria: "Óculos de sol", custo: 80 }), 80);

// datas em Manaus (meia-noite UTC ainda é o dia anterior)
assert.equal(diaManaus("2026-12-01T02:00:00Z"), "2026-11-30");
assert.equal(diaManaus("2026-12-01"), "2026-12-01");

const vendas = [
  { sale_number: 1, created_at: "2026-12-02T15:00:00Z", payment_method: "crediario", installments: 4, total: 900, entrada: 480 },
  { sale_number: 2, created_at: "2026-12-02T16:00:00Z", payment_method: "credito", installments: 1, total: 500, entrada: 0 },
  { sale_number: 3, created_at: "2026-12-03T16:00:00Z", payment_method: "dinheiro", installments: 1, total: 0, entrada: 340 },   // sem itens
  { sale_number: 9, created_at: "2026-12-01T02:00:00Z", payment_method: "pix", total: 0, entrada: 999 },                         // é novembro em Manaus
];
const itens = [
  { origem: "venda", numero: "1", data: "2026-12-02", produto: "Mf Foto Blu", categoria: "Lentes", quantidade: 1, valor: 1100, custo: 90, laboratorio: 70 },
  { origem: "venda", numero: "1", data: "2026-12-02", produto: "Armação (brinde)", categoria: "Armação", quantidade: 1, valor: 0, custo: 50, laboratorio: 50 },
  { origem: "venda", numero: "1", data: "2026-12-02", produto: "Estojo", categoria: "Acessórios", quantidade: 1, valor: 280, custo: 10 },
  { origem: "venda", numero: "2", data: "2026-12-02", produto: "Vs Foto Ar", categoria: "Lentes", quantidade: 1, valor: 500, custo: 30, laboratorio: 0 },
  { origem: "os", numero: "77", data: "2026-12-03", produto: "Mf Foto Blu", categoria: "Lentes", quantidade: 1, valor: 600, custo: 90, laboratorio: 70 },
  { origem: "venda", numero: "9", data: "2026-11-30", produto: "Mf Br", categoria: "Lentes", quantidade: 1, valor: 999, custo: 45, laboratorio: 45 },
];
const lancs = [
  { type: "despesa", status: "pago", category: "Aluguel", amount: 3400, paid_at: "2026-12-05T14:00:00Z" },
  { type: "despesa", status: "pago", category: "Fornecedor", amount: 120, paid_at: "2026-12-02T14:00:00Z" },
  { type: "despesa", status: "pago", category: "Retirada do dono", amount: 1000, paid_at: "2026-12-03T14:00:00Z" },
  { type: "despesa", status: "pago", category: "Empréstimo", amount: 500, paid_at: "2026-12-03T14:00:00Z" },
  { type: "despesa", status: "pendente", category: "Impostos", amount: 2264.41, paid_at: null },                 // não pago: fora
  { type: "despesa", status: "pago", category: "Impostos", amount: 2921.7, paid_at: "2026-11-20T14:00:00Z" },    // novembro: fora
  { type: "receita", status: "pago", category: "Crediário", amount: 750, paid_at: "2026-12-02T14:00:00Z" },
];
const movsLab = [{ data: "2026-12-03", tipo: "passei", valor: 100 }, { data: "2026-12-03", tipo: "solar", valor: 40 }];
const itensLab = itens.map((i) => ({ ...i, laboratorio: i.categoria === "Lentes" ? Number(i.laboratorio || 0) * 2 : i.laboratorio }));
const r = calcularResultado({ mes: "2026-12", hoje: "2026-12-03", vendas, itens, lancs, taxas: T, movsLab, itensLab });
assert.equal(r.vendeu, 1100 + 0 + 280 + 500 + 600 + 340);  // itens do mês + venda 3 sem itens
assert.equal(r.qtdVendas, 4);                               // vendas 1, 2, 3 + OS 77
assert.equal(r.ticket, 705);
assert.equal(r.custoLentes, 140);
assert.equal(r.custoArmacoes, 50);
assert.equal(r.custoOutros, 10);
assert.equal(r.custo, 200);
assert.equal(r.lentesSemCusto, 1);
assert.equal(r.taxas, 20);                                  // crédito 500 x 4%
assert.equal(r.sobrouVendas, 2820 - 200 - 20);
assert.equal(r.despesas, 3520);
assert.deepEqual(r.despesasPorCategoria.map((d) => d.categoria), ["Aluguel", "Fornecedor"]);
assert.equal(r.lucro, 2600 - 3520);
assert.equal(r.retirada, 1000);
assert.equal(r.parcelas, 500);
assert.equal(r.sobrou, -920 - 1500);
assert.equal(r.entrou, 750);
assert.equal(r.labMandou, 330);                            // tabela do lab (2x o preço de compra) + armação
assert.equal(calcularResultado({ mes: "2026-12", hoje: "2026-12-03", vendas, itens, lancs, taxas: T }).labMandou, null);
assert.equal(r.labPassei, 100);
assert.equal(r.emAndamento, true);
assert.deepEqual(r.formas.map((f) => f.forma), ["Crediário", "Cartão de crédito", "Dinheiro"]);
assert.deepEqual(r.maisVendidas, [{ produto: "Mf Foto Blu", qtd: 2 }, { produto: "Vs Foto Ar", qtd: 1 }]);

// sem taxas cadastradas: taxa zero e aviso
const s = calcularResultado({ mes: "2026-12", hoje: "2027-01-10", vendas, itens, lancs, taxas: null });
assert.equal(s.taxas, 0); assert.equal(s.semTaxas, true); assert.equal(s.emAndamento, false);
// mês vazio não quebra
const z = calcularResultado({ mes: "2027-05", hoje: "2027-05-01", vendas: [], itens: [], lancs: [], taxas: T });
assert.equal(z.ticket, 0); assert.equal(z.margemPct, 0);

// preço de compra: dos Ajustes (pelo nome do CADASTRO de produtos, sem ligar para espaço e maiúscula); sem preço lá, o do cadastro.
// lab_produto não tem nome (05/12/2026: pedir "nome" ao banco zerava o custo das lentes).
const pc = precoCompraLentes([{ product_id: "a" }, { product_id: "b" }, { product_id: "c" }],
  [{ id: "a", name: "Mf Foto Blu", cost_price: 86.6 }, { id: "b", name: "Mf Br Ar", cost_price: "55" }, { id: "c", name: "Mf Br ", cost_price: 9 }],
  { "Mf Foto Blu": 70, "Mf Br": 45 });
assert.equal(pc.get("a"), 70); assert.equal(pc.get("b"), 55); assert.equal(pc.get("c"), 45);
assert.equal(precoCompraLentes([{ product_id: "a" }], [], null).get("a"), 0);

assert.equal(nomeMes("2026-12"), "dezembro de 2026");
assert.equal(somarMes("2026-12", 1), "2027-01");
assert.equal(somarMes("2027-01", -1), "2026-12");
console.log("teste-resultado: OK");
