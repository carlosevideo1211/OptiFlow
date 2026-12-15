// Teste da reposição inteligente (src/pages/lab/reposicao.ts). Rodar: node scripts/teste-reposicao.mjs
import { planoLoja, planoLab, mediaPesada, planoUnico, planoGiro } from '../src/pages/lab/reposicao.ts';
const ok = (c, m) => { if (!c) { console.error('FALHOU:', m); process.exit(1); } };
ok(Math.abs(mediaPesada([0, 0, 0, 3, 3, 3]) - 2) < 1e-9, 'media pesada');
let p = planoLoja({ tipo: 'mf', tem: 0, porMes: [1, 1, 0, 2, 1, 2] });
ok(p.classe === 'gira' && p.minimo === 1 && p.maximo === 3 && p.comprar === 3, 'gira zerado: ' + JSON.stringify(p));
p = planoLoja({ tipo: 'mf', tem: 4, porMes: [1, 1, 0, 2, 1, 2] });
ok(p.comprar === 0, 'gira com estoque não compra');
p = planoLoja({ tipo: 'vs', tem: 0, porMes: [0, 0, 2, 0, 0, 0] });
ok(p.classe === 'as_vezes' && p.comprar === 2, 'às vezes VS = 1 par');
p = planoLoja({ tipo: 'mf', tem: 1, porMes: [0, 0, 0, 0, 1, 0] });
ok(p.comprar === 0, 'às vezes com 1 não compra');
p = planoLoja({ tipo: 'mf', tem: 5, porMes: [0, 0, 0, 0, 0, 0] });
ok(p.classe === 'parado' && p.comprar === 0, 'parado');
p = planoLoja({ tipo: 'mf', tem: -1, porMes: [1, 1, 1, 1, 1, 1] });
ok(p.minimo === 2, 'vendeu sem ter: mínimo +1');
p = planoLab({ tipo: 'vs', geral: 1, p30: 6, p90: 12, p180: 12, diasHist: 90, prazoDias: 30 });
ok(p.classe === 'gira' && p.comprar % 2 === 0 && p.comprar > 0, 'lab VS em par: ' + JSON.stringify(p));
// regra nova (11/12/2026): precisa ter = mínimo + o que vende; comprar = precisa − tem
const U = (x) => planoUnico({ tipo: 'mf', tem: 0, p30: 0, p90: 0, diasHist: 44, minimo: 1, cobrirDias: 45, ...x });
ok(U({}).comprar === 1, 'zerado sem venda: compra o mínimo');
ok(U({ tem: 5 }).comprar === 0, 'tem e não vendeu: não compra');
ok(U({ tem: 1, p30: 2, p90: 2 }).comprar === 2, 'mín 1 + vendeu 2 − tem 1 = 2');
ok(U({ tem: 0, p30: 2, p90: 2 }).comprar === 3, 'mín 1 + vendeu 2 − tem 0 = 3');
ok(U({ tem: -1, p30: 1, p90: 1 }).comprar === 2, 'negativo conta como 0');
ok(U({ tipo: 'vs', minimo: 2, tem: 1 }).comprar === 2, 'VS em par: falta 1 -> 2');
ok(U({ minimo: 0, tem: 0 }).comprar === 0, 'fora da grade sem venda não compra');
// com 90+ dias: média (mês recente pesa 2) vezes 45 dias
let u = U({ diasHist: 120, p30: 3, p90: 6, tem: 0 });   // média (6+2)/3 = 2,67/mês -> 45 dias = 4 -> precisa 5
ok(u.vende === 4 && u.comprar === 5, 'com histórico: ' + JSON.stringify(u));
ok(U({ diasHist: 120, tem: 0 }).comprar === 1, 'com histórico e sem venda: só o mínimo');
// compra pelo giro (14/12/2026)
const G = (x) => planoGiro({ tem: 0, p90: 0, diasHist: 48, minimo: 1, dias: 30, ...x });
ok(G({}).comprar === 0, 'giro: não vendeu, não compra (nem o mínimo)');
ok(G({ p90: 1, tem: 3 }).comprar === 0, 'giro: tem o bastante');
ok(G({ p90: 8 }).comprar === 1 + 5, 'giro 30d: 8 em 1,6 mês = 5/mês + mínimo 1: ' + JSON.stringify(G({ p90: 8 })));
ok(G({ p90: 8, dias: 60 }).comprar === 11 && G({ p90: 8, dias: 90 }).comprar === 16, 'giro 60/90 dias');
ok(G({ p90: 8, diasHist: 120 }).comprar === 1 + 3, 'giro: com 90+ dias divide por 3 meses');
console.log('teste-reposicao: tudo certo ✓');
