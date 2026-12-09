// Teste da reposição inteligente (src/pages/lab/reposicao.ts). Rodar: node scripts/teste-reposicao.mjs
import { planoLoja, planoLab, mediaPesada } from '../src/pages/lab/reposicao.ts';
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
console.log('teste-reposicao: tudo certo ✓');
