// Aba "Hoje" do Crediario (14/12/2026, Carlos: telas limpas). Junta o trabalho do dia da cobranca nova, que antes
// ficava em 3 abas: respostas dos clientes e acordos do Feirao, quem ligar hoje e (guardado numa linha que abre) os
// telefones para corrigir. So aparece nas lojas com tenants.cobranca_nova.
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import RespostasCobranca from './RespostasCobranca';
import LigarHoje from './LigarHoje';
import CorrigirTelefones from './CorrigirTelefones';

export default function CobrancaHoje({ tenantId, onVerCliente }: { tenantId: string; onVerCliente: (nome: string) => void }) {
  const [verTelefones, setVerTelefones] = useState(false);
  const [telefones, setTelefones] = useState<{ n: number; total: number } | null>(null);
  useEffect(() => {
    supabase.rpc('cobranca_telefones_corrigir', { p_tenant: tenantId }).then(({ data }) => {
      const l = (data as { divida: number }[]) || [];
      setTelefones({ n: l.length, total: l.reduce((s, x) => s + Number(x.divida || 0), 0) });
    });
  }, [tenantId]);
  const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const titulo = (t: string) => <div style={{ fontWeight: 700, fontSize: 15, margin: '24px 0 10px' }}>{t}</div>;

  return (
    <div>
      <RespostasCobranca tenantId={tenantId} onVerCliente={onVerCliente} />

      {titulo('📞 Ligar hoje')}
      <LigarHoje tenantId={tenantId} />

      {telefones && telefones.n > 0 && (
        <div style={{ marginTop: 24 }}>
          <div className="card" onClick={() => setVerTelefones(!verTelefones)}
            style={{ padding: '14px 18px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600 }}>📵 Telefones para corrigir</span>
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>· {telefones.n} clientes devendo {brl(telefones.total)} não recebem cobrança</span>
            <span style={{ marginLeft: 'auto', fontSize: 13, color: '#a5b4fc' }}>{verTelefones ? 'Fechar ▴' : 'Ver ›'}</span>
          </div>
          {verTelefones && <div style={{ marginTop: 12 }}><CorrigirTelefones tenantId={tenantId} /></div>}
        </div>
      )}
    </div>
  );
}
