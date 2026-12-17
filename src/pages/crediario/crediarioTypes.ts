// Tipos, constantes e helpers compartilhados da tela de Crediário
// (CrediarioPage.tsx e o gerador de documentos em crediarioDocumentos.ts).
// Extraído do CrediarioPage.tsx original só para organização — nenhum
// comportamento foi alterado.

import type { Tier } from '../../utils/clienteRanking';

export const CINCO_ANOS_MS = 5 * 365.25 * 24 * 60 * 60 * 1000;

export async function hashPassword(password: string): Promise<string> {
  if (!password) return "";
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
}

export interface Parcela {
  id: string; crediario_id: string; tenant_id: string;
  installment_number: number; due_date: string; amount: number;
  paid_at?: string; paid_amount?: number; status: string;
  customer_name?: string; customer_id?: string; whatsapp?: string;
  total_installments?: number; sale_id?: string; payment_method?: string;
  arquivado?: boolean; cpf?: string;
  // Nome gravado no carne na hora da venda, quando difere do nome atual do
  // cadastro do cliente (cadastro renomeado depois). A busca aceita os dois.
  nome_no_carne?: string;
  // Parcela de um carne criado por renegociacao de divida (crediario.notes = 'Renegociacao:<id do original>').
  renegociacao?: boolean;
}

// Vencimento valido: AAAA-MM-DD entre 2020 e 2100. Barra ano digitado errado
// no campo de data (ex.: "0026" ou "2202"), que fazia a parcela sumir da
// relacao (caia no Arquivo 5+ anos) ou nunca vencer.
export function dataVencimentoValida(d?: string | null): boolean {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const ano = parseInt(d.slice(0, 4), 10);
  return ano >= 2020 && ano <= 2100 && !isNaN(new Date(d + 'T00:00:00').getTime());
}

export interface CrediarioResumo {
  id: string; customer_id: string; customer_name: string; total_amount: number;
  negativado: boolean; negativado_em?: string | null;
  valorEmAtraso: number; qtdEmAtraso: number; ultimaParcelaVencimento: string | null;
  tier: Tier; created_at?: string;
  // Status do carne (ativo/quitado/cancelado) — usado pra saber quando todas
  // as parcelas ja foram pagas e liberar o icone de "Emitir Termo de
  // Quitacao" (pedido pelo Carlos, 01/09/2026).
  status?: string;
}

export interface CobrancaLog {
  trigger_type: string; sent_at: string; success: boolean; error_message?: string;
}

export const JANELA_LABELS: Record<string, string> = {
  vencimento: 'Automatica (antes do vencimento)',
  vencimento_dia: 'Automatica (dia do vencimento)',
  vencimento_atraso5: 'Automatica (+5 dias)',
  cobranca_atraso: 'Automatica (atraso 30+ dias)',
  cobranca_manual: 'Manual (via sistema)',
  cobranca_manual_local: 'Manual (WhatsApp pessoal)',
  aviso_negativacao: 'Aviso de negativação (débito > 1 ano)',
  negociacao_debito_antigo: 'Convite p/ negociar (débito > 1 ano)',
};

// Mesmo prazo usado em WhatsAppAutomatico.tsx e em
// supabase/functions/send-whatsapp-triggers/index.ts (PRAZO_NEGATIVACAO_DIAS)
// — se um dia for alterado num lugar, mudar nos outros dois tambem.
export const PRAZO_NEGATIVACAO_DIAS = 10;

// Retorna a data local (fuso do navegador) no formato YYYY-MM-DD.
// IMPORTANTE: nunca usar `new Date().toISOString().split('T')[0]` para
// "qual e o dia de hoje" — toISOString() sempre converte para UTC, o que
// no horario de Manaus (UTC-4) faz "hoje" virar "amanha" a partir de
// aproximadamente 20h. Como due_date e armazenado como data local (sem
// horario), comparar com uma string "hoje" em UTC faz uma parcela que
// vence hoje sumir das listas de "vence hoje"/"vencidas" durante a noite.
// Corrigido 31/08/2026 apos relato da Otica Solar (Larissa): parcela do
// dia sumindo da relacao de crediario e aparecendo com data errada.
export function toLocalDateStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Mesma data N meses depois (parcelas do carne). Quando o mes nao tem esse dia
// (30/02, 31/04...), usa o ultimo dia do mes. Antes usava setMonth direto e o
// JavaScript pulava para o comeco do mes seguinte: carne com vencimento dia 30
// ficava sem parcela em fevereiro e com duas em marco (02/03 e 30/03).
// Corrigido 03/11/2026.
export function somarMeses(base: Date, meses: number): Date {
  const d = new Date(base);
  const dia = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + meses);
  const ultimoDia = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(dia, ultimoDia));
  return d;
}

export const JUROS_DIA = 0.07;

export function calcJuros(p: Parcela): number {
  if (p.status === 'pago' || !p.due_date) return 0;
  const hoje = new Date(); hoje.setHours(0,0,0,0);
  const venc = new Date(p.due_date + 'T00:00:00');
  if (venc >= hoje) return 0;
  const dias = Math.floor((hoje.getTime() - venc.getTime()) / (1000*60*60*24));
  return Math.round(dias * JUROS_DIA * 100) / 100;
}

