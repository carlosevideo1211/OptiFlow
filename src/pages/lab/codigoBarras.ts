// Código de barras dos envelopes de lente (07/12/2026, pedido do Carlos: "ler o código de barras e não ter que só enviar
// as fotos"). A pistola digita o código e dá Enter. O código já tem o grau dentro (mesma regra do MEI, reposicao.py):
//   81146.N125.N100  = família 81146, visão simples, esf −1,25 cil −1,00
//   83144.P000.125L  = família 83144, progressiva, esf 0,00 adição 1,25 olho L
// A família (1º bloco) diz qual é a lente; o sistema pergunta uma vez e guarda em lab_codigo_familia.

export interface Lido { familia: string; tipo: 'vs' | 'mf'; esf: number; cil: number; adicao: number; olho: string }

// Famílias já vistas nas fotos da Castanho (13/11/2026): só servem para já deixar a lente certa escolhida na 1ª vez.
export const FAMILIAS: Record<string, { tipo: 'vs' | 'mf'; foto: boolean; azul: boolean; ar: boolean }> = {
  '81146': { tipo: 'vs', foto: true, azul: true, ar: true },    // Innoblue Photo AR visão simples
  '83144': { tipo: 'mf', foto: true, azul: true, ar: true },    // Innovision 15 Innoblue Photo AR progressiva
  '8312': { tipo: 'mf', foto: true, azul: false, ar: true },    // Innovision Photo AR progressiva
  '8114': { tipo: 'vs', foto: false, azul: false, ar: true },   // visão simples antirreflexo (envelope verde)
};

export function lerCodigo(texto: string): Lido | null {
  const c = String(texto || '').toUpperCase().replace(/[^0-9A-Z.]/g, '');
  const m = c.match(/^(\d{4,5})\.?([PN])(\d{3})\.?([PN]?)(\d{3})([RL]?)$/);
  if (!m) return null;
  const [, familia, s1, v1, s2, v2, olho] = m;
  let esf = (s1 === 'N' ? -1 : 1) * +v1 / 100;
  const seg = +v2 / 100;
  if (olho || !s2) return { familia, tipo: 'mf', esf, cil: 0, adicao: seg, olho };
  let cil = (s2 === 'N' ? -1 : 1) * seg || 0;
  if (cil > 0) { esf = Math.round((esf + cil) * 100) / 100; cil = -cil; }   // transpõe: o estoque por grau usa cilindro negativo
  return { familia, tipo: 'vs', esf, cil, adicao: 0, olho: '' };
}
