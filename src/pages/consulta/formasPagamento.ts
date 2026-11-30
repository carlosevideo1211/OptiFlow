// Formas de pagamento da consulta (30/11/2026, pedido do Marcos Nain / The Opto): conta nova nao tem nenhuma
// cadastrada em Ajustes > Financeiro > Tipos de Pagamento e a lista aparecia vazia. Sem nenhuma forma ATIVA,
// usa as formas padrao (nada e gravado no banco). Com pelo menos uma ativa, vale so o cadastro da clinica.
import { supabase } from '../../lib/supabase';

export interface FormaPagamento { id: string; nome: string; }

const FORMAS_PADRAO: FormaPagamento[] = ['Dinheiro', 'Pix', 'Débito', 'Crédito'].map(nome => ({ id: 'padrao-' + nome, nome }));

export async function carregarFormasPagamento(tenantId: string): Promise<FormaPagamento[]> {
  const { data } = await supabase.from('clinic_payment_methods').select('id,nome')
    .eq('tenant_id', tenantId).eq('ativo', true).order('nome');
  return data?.length ? (data as FormaPagamento[]) : FORMAS_PADRAO;
}

// Mantem na lista a forma ja gravada na consulta, mesmo que tenha sido desativada ou renomeada depois.
export function comFormaAtual(formas: FormaPagamento[], atual: string): FormaPagamento[] {
  return atual && !formas.some(f => f.nome === atual) ? [...formas, { id: 'atual', nome: atual }] : formas;
}
