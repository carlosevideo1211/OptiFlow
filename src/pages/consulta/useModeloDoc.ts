// Modelo proprio de impressao da clinica (ver modeloFaixa.ts) para as telas fora do atendimento: Prontuario e Historico.
// Devolve null quando a conta usa os documentos de sempre.
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import type { ClinicaDoc, ModeloImpressao } from './modeloFaixa';

export function useModeloDoc(tenantId?: string | null): { modelo: ModeloImpressao; clinica: ClinicaDoc } | null {
  const [doc, setDoc] = useState<{ modelo: ModeloImpressao; clinica: ClinicaDoc } | null>(null);
  useEffect(() => {
    if (!tenantId) return;
    supabase.from('clinic_settings')
      .select('clinic_name,clinic_document,clinic_phone,clinic_email,clinic_address,clinic_city,clinic_state,ficha_layout')
      .eq('tenant_id', tenantId).maybeSingle()
      .then(({ data }) => {
        const m = (data as any)?.ficha_layout?.modelo_impressao;
        setDoc(data && m?.nome === 'faixa' ? { modelo: m, clinica: { name: data.clinic_name, cnpj: data.clinic_document, phone: data.clinic_phone,
          email: data.clinic_email, address: data.clinic_address, city: data.clinic_city, state: data.clinic_state } } : null);
      });
  }, [tenantId]);
  return doc;
}
