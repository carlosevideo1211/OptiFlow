// Estoque único de lentes (08/12/2026): a chave fica na tabela lentes_estoque_unico (uma linha = ligado).
// Ligada pela função lentes_juntar_no_laboratorio depois das duas contagens. Desligada, as telas ficam como antes.
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';

export type EstoqueUnico = { ligado: boolean; idsLab: Set<string>; pronto: boolean };

export async function lerEstoqueUnico(tenantId: string): Promise<EstoqueUnico> {
  const { data, error } = await supabase.from('lentes_estoque_unico').select('tenant_id').eq('tenant_id', tenantId).maybeSingle();
  if (error || !data) return { ligado: false, idsLab: new Set(), pronto: true };
  const { data: ids } = await supabase.rpc('lentes_ids_lab');
  return { ligado: true, idsLab: new Set(((ids || []) as any[]).map(r => String(typeof r === 'string' ? r : r.lentes_ids_lab))), pronto: true };
}

export function useEstoqueUnico(): EstoqueUnico {
  const { tenantId } = useAuth();
  const [e, setE] = useState<EstoqueUnico>({ ligado: false, idsLab: new Set(), pronto: false });
  useEffect(() => { if (!tenantId) return; let ok = true;
    lerEstoqueUnico(tenantId).then(r => { if (ok) setE(r); });
    return () => { ok = false; };
  }, [tenantId]);
  return e;
}

/** Estoque único ligado: as vendas da Castanho pelas OS no formato do envio (para o Relatório do mês do laboratório),
 *  no preço do par do laboratório (metade por lente). Desligado: lista vazia (a Castanho aparece pelos envios). */
export async function vendasCastanhoComoEnvio(tenantId: string, de: string, ate: string): Promise<any[]> {
  const uni = await supabase.from('lentes_estoque_unico').select('tenant_id').eq('tenant_id', tenantId).maybeSingle();
  if (uni.error || !uni.data) return [];
  const [rows, precos] = await Promise.all([
    fetchAllRows<any>((rf, rt) => supabase.from('lentes_grade_mov').select('product_id, esf, cil, adicao, olho, delta, created_at')
      .eq('tenant_id', tenantId).eq('motivo', 'os').eq('no_lab', true).gte('created_at', de).lt('created_at', ate).range(rf, rt)),
    supabase.from('lab_produto').select('product_id, preco_par').eq('tenant_id', tenantId),
  ]);
  const preco = new Map((precos.data || []).map((p: any) => [p.product_id, Number(p.preco_par || 0)]));
  return rows.filter(r => Number(r.delta) < 0).map(r => ({ ...r, loja: 'castanho', motivo: 'envio', valor_par: preco.get(r.product_id) || 0 }));
}
