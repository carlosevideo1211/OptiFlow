// Estoque único de lentes (08/12/2026): a chave fica na tabela lentes_estoque_unico (uma linha = ligado).
// Ligada pela função lentes_juntar_no_laboratorio depois das duas contagens. Desligada, as telas ficam como antes.
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';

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
