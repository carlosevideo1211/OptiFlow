// Imprimir / Excel de uma visão da tabela de lentes por grau (10/12/2026, pedido do Carlos): "Estoque atual",
// "Em falta" e "Minha contagem", no mesmo modelo da tela (linhas ESF; colunas CIL ou ADIÇÃO com R e L).
import { abrirDocumentoImprimivel } from '../../utils/printDoc';

const CILS = [0, -0.25, -0.5, -0.75, -1, -1.25, -1.5, -1.75, -2];
const ADDS = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];
const faixa = (de: number, ate: number) => { const r: number[] = []; const p = de <= ate ? 0.25 : -0.25; for (let v = de; p > 0 ? v <= ate + 1e-9 : v >= ate - 1e-9; v += p) r.push(Math.round(v * 100) / 100); return r; };
const g = (v: number, sinal = true) => (sinal && v > 0 ? '+' : '') + v.toFixed(2).replace('.', ',');

// valor(e, c, a, o): o número da casa (null = casa em branco)
export function imprimirGrade(nome: string, tipo: 'vs' | 'mf', visao: string, valor: (e: number, c: number, a: number, o: string) => number | null) {
  const titulo = `${nome.toUpperCase()} — ${visao.toUpperCase()} — ${new Date().toLocaleDateString('pt-BR')}`;
  const cel = (e: number, c: number, a: number, o: string) => { const v = valor(e, c, a, o); return `<td>${v === null || v === 0 && visao !== 'Estoque atual' ? '' : v}</td>`; };
  let total = 0;
  const soma = (e: number, c: number, a: number, o: string) => { const v = valor(e, c, a, o); if (v && v > 0) total += v; };
  let html = '';
  if (tipo === 'vs') {
    faixa(-6, 6).forEach(e => CILS.forEach(c => soma(e, c, 0, '')));
    const tab = (sub: string, esfs: number[]) => `<table><thead><tr><th colspan="10">${titulo}</th></tr><tr><th colspan="10">${sub}</th></tr>
      <tr><th>ESF \\ CIL</th>${CILS.map(c => `<th>${g(c)}</th>`).join('')}</tr></thead>
      <tbody>${esfs.map(e => `<tr><th>${g(e)}</th>${CILS.map(c => cel(e, c, 0, '')).join('')}</tr>`).join('')}</tbody></table>`;
    html = `<div class="print-page">${tab('Esférico positivo (0,00 a +6,00)', faixa(0, 6))}</div><div class="print-page">${tab('Esférico negativo (−0,25 a −6,00)', faixa(-0.25, -6))}</div>`;
  } else {
    faixa(0, 3).forEach(e => ADDS.forEach(a => { soma(e, 0, a, 'R'); soma(e, 0, a, 'L'); }));
    html = `<div class="print-page"><table><thead><tr><th colspan="19">${titulo}</th></tr>
      <tr><th rowspan="2">ESF</th>${ADDS.map(a => `<th colspan="2">Adição ${g(a, false)}</th>`).join('')}</tr>
      <tr>${ADDS.map(() => '<th>R</th><th>L</th>').join('')}</tr></thead>
      <tbody>${faixa(0, 3).map(e => `<tr><th>${g(e)}</th>${ADDS.map(a => cel(e, 0, a, 'R') + cel(e, 0, a, 'L')).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  html += `<div style="margin-top:8px;font-weight:bold">Total: ${total} lentes (${(total / 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} pares)</div>`;
  const arq = `${nome}_${visao}`.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_');
  abrirDocumentoImprimivel({ title: titulo, filename: `${arq}.pdf`, excel: { filename: `${arq}.xlsx` },
    css: `body{font-family:Arial,sans-serif;color:#000} table{border-collapse:collapse;width:100%;margin:0 auto}
      th,td{border:1px solid #000;text-align:center;font-size:${tipo === 'vs' ? 12 : 11}px;height:${tipo === 'vs' ? 24 : 28}px;padding:1px 3px}
      thead th{background:#eee;font-weight:bold} tbody th{background:#f6f6f6;width:60px}`,
    body: html });
}
