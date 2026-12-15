// Reposição inteligente (08/12/2026, Carlos: "um sistema inteligente que pegue as lentes que foram vendidas mês a mês e
// monte uma estratégia de reposição para que o estoque sempre fique positivo"; "Pode fazer"). Conta pura, sem React.
// Cada grau cai num de 3 grupos:
//  - GIRA (vende quase todo mês): mínimo = o que vende enquanto a lente demora a chegar + folga; máximo = mínimo + 1 mês.
//    Chegou no mínimo → pede o que falta para o máximo.
//  - ÀS VEZES: fica só 1 (VS: 1 par = 2 lentes).
//  - PARADO: não compra; vende o que tem.
// A média dá mais peso aos 3 meses mais recentes. Grau que vendeu sem ter (estoque negativo) ganha +1 no mínimo.
// Refeita a cada vez que a tela abre: a conta aprende sozinha com as vendas novas.

export type Classe = 'gira' | 'as_vezes' | 'parado';
export type Plano = { classe: Classe; media: number; minimo: number; maximo: number; comprar: number };

export const LOJA_PRAZO_DIAS = 7;   // o laboratório manda para a loja toda semana
export const LOJA_FOLGA_DIAS = 7;
export const MESES_OLHAR = 6;
export const GIRA_MESES = 3;        // vendeu em 3 ou mais dos 6 meses = gira

const par = (tipo: string, q: number) => (tipo !== 'mf' && q % 2 ? q + 1 : q);

/** Média mensal com mais peso nos 3 meses mais recentes (porMes do mais antigo ao mais novo). */
export function mediaPesada(porMes: number[]) {
  let s = 0, w = 0;
  porMes.forEach((v, i) => { const p = i >= porMes.length - 3 ? 2 : 1; s += v * p; w += p; });
  return w ? s / w : 0;
}

function montar(classe: Classe, tipo: string, tem: number, media: number, prazoDias: number, vendeuSemTer: boolean, arredondarPar: boolean): Plano {
  if (classe === 'parado') return { classe, media, minimo: 0, maximo: 0, comprar: 0 };
  let minimo: number, maximo: number;
  if (classe === 'as_vezes') { minimo = maximo = tipo === 'mf' ? 1 : 2; }
  else {
    minimo = Math.max(1, Math.ceil(media * prazoDias / 30 - 1e-9)) + (vendeuSemTer ? 1 : 0);
    maximo = minimo + Math.max(1, Math.ceil(media - 1e-9));
  }
  if (arredondarPar) { minimo = par(tipo, minimo); maximo = par(tipo, maximo); }
  const t = Math.max(0, tem);
  const comprar = t <= minimo && (classe === 'gira' || t < minimo) ? maximo - t : 0;
  return { classe, media: Math.round(media * 10) / 10, minimo, maximo, comprar: arredondarPar ? par(tipo, comprar) : comprar };
}

/** Loja: vendas por mês do grau (6 meses, do mais antigo ao mais novo) e o que tem na prateleira. */
export function planoLoja(e: { tipo: string; tem: number; porMes: number[] }): Plano {
  const meses = e.porMes.filter(v => v > 0).length;
  const classe: Classe = meses >= GIRA_MESES ? 'gira' : meses > 0 ? 'as_vezes' : 'parado';
  return montar(classe, e.tipo, e.tem, mediaPesada(e.porMes), LOJA_PRAZO_DIAS + LOJA_FOLGA_DIAS, e.tem < 0, false);
}

/** Laboratório: saídas em 30/90/180 dias (montarGraus), estoque geral (casa + loja) e prazo do fornecedor (entrega + reserva). */
export function planoLab(e: { tipo: string; geral: number; p30: number; p90: number; p180: number; diasHist: number; prazoDias: number }): Plano {
  const janela = Math.max(14, Math.min(90, e.diasHist || 90));
  const mesRecente = e.p30 * 30 / Math.min(30, janela);
  const mesTrimestre = e.p90 * 30 / janela;
  const media = (2 * mesRecente + mesTrimestre) / 3;
  const classe: Classe = e.p90 >= 3 ? 'gira' : e.p180 > 0 ? 'as_vezes' : 'parado';
  return montar(classe, e.tipo, e.geral, media, e.prazoDias, e.geral < 0, true);
}

// ---- Regra nova da compra do laboratório (11/12/2026, Carlos: "Pode fazer a nova regra") ----
// Em cada casa da grade: PRECISA TER = mínimo da lente + o que vende até a próxima compra chegar; COMPRAR = precisa − tem.
//  - o mínimo é o piso (casa zerada ou abaixo do mínimo sempre entra na compra; grau fora da grade não tem mínimo);
//  - acima dele manda a venda: com menos de 90 dias de histórico, o que vendeu no último mês (sem esticar);
//    depois, a média do mês (o mês recente pesa 2, o trimestre 1) vezes os dias até a compra chegar (mês + entrega);
//  - casa com lente e sem venda não compra; VS em par.
export type PlanoUnico = { minimo: number; vende: number; precisa: number; comprar: number };
export function planoUnico(e: { tipo: string; tem: number; p30: number; p90: number; diasHist: number; minimo: number;
  cobrirDias: number }): PlanoUnico {
  let vende: number;
  if ((e.diasHist || 0) < 90) vende = e.p30;
  else {
    const media = (2 * e.p30 + e.p90 / 3) / 3;
    vende = e.p90 > 0 || e.p30 > 0 ? Math.ceil(media * e.cobrirDias / 30 - 1e-9) : 0;
  }
  const precisa = e.minimo + vende;
  let comprar = Math.max(0, precisa - Math.max(0, e.tem));
  comprar = par(e.tipo, comprar);
  return { minimo: e.minimo, vende, precisa, comprar };
}

// ---- Compra pelo giro (14/12/2026, Carlos: "Pode fazer") ----
// Só os graus que VENDERAM entram: PRECISA TER = 1 par mínimo + o que o grau sai em N dias (30, 60 ou 90);
// COMPRAR = precisa − tem. "Sai por mês" = o que saiu nos últimos 90 dias (ou desde o início, se menor) dividido pelos meses.
// Grau que não vendeu não compra (nem para encher o mínimo).
export type PlanoGiro = { porMes: number; vende: number; precisa: number; comprar: number };
export function planoGiro(e: { tem: number; p90: number; diasHist: number; minimo: number; dias: number }): PlanoGiro {
  if (!(e.p90 > 0)) return { porMes: 0, vende: 0, precisa: 0, comprar: 0 };
  const meses = Math.min(Math.max(e.diasHist || 0, 30), 90) / 30;
  const porMes = e.p90 / meses;
  const vende = Math.ceil(porMes * e.dias / 30 - 1e-9);
  const precisa = e.minimo + vende;
  return { porMes, vende, precisa, comprar: Math.max(0, precisa - Math.max(0, e.tem)) };
}
