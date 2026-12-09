// Movimentos do estoque único de lentes (08/12/2026): baixas das OS da Castanho (lentes_grade_mov com no_lab) e tudo o
// que mexeu no laboratório (lab_mov: envios, entradas, quebras, contagens), do mais novo para o mais velho.
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { nomeLoja } from './oticasLista';

const g = (v: number, sinal = true) => (sinal && v > 0 ? '+' : '') + v.toFixed(2).replace('.', ',');
const MOT: Record<string, string> = { os: 'Venda na Castanho (OS)', envio: 'Envio', entrada: 'Entrada', saida: 'Quebra/saída', ajuste: 'Contagem/ajuste' };

export function MovimentosUnico({ prods }: { prods: { product_id: string; nome: string }[] }) {
  const { tenantId } = useAuth();
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { if (!tenantId) return; (async () => {
    const [os, lab] = await Promise.all([
      supabase.from('lentes_grade_mov').select('id, product_id, esf, cil, adicao, olho, delta, motivo, os_number, obs, created_at')
        .eq('tenant_id', tenantId).eq('motivo', 'os').eq('no_lab', true).order('created_at', { ascending: false }).limit(300),
      supabase.from('lab_mov').select('id, product_id, esf, cil, adicao, olho, delta, motivo, loja, obs, created_at')
        .eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(300),
    ]);
    setRows([...(os.data || []), ...(lab.data || [])].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 300));
  })(); }, [tenantId]);
  const nome = (id: string) => prods.find(p => p.product_id === id)?.nome || '?';
  if (!rows) return <div className="card" style={{ padding: 14 }}>Carregando…</div>;
  return (
    <div className="card" style={{ padding: 14, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={{ color: 'var(--text-muted)', textAlign: 'left' }}><th style={{ padding: 6 }}>Quando</th><th>Lente</th><th>Grau</th><th>Movimento</th><th style={{ textAlign: 'right' }}>Qtd.</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.id} style={{ borderTop: '1px solid var(--border)' }}>
          <td style={{ padding: 6, whiteSpace: 'nowrap' }}>{new Date(r.created_at).toLocaleString('pt-BR')}</td><td>{nome(r.product_id)}</td>
          <td style={{ fontFamily: 'monospace' }}>esf {g(+r.esf)}{+r.adicao ? ` ad ${g(+r.adicao, false)} ${r.olho}` : ` cil ${g(+r.cil)}`}</td>
          <td>{MOT[r.motivo] || r.motivo}{r.os_number ? ` #${r.os_number}` : ''}{r.motivo === 'envio' && r.loja ? ` para ${nomeLoja(r.loja)}` : ''}{r.obs ? ` · ${r.obs}` : ''}</td>
          <td style={{ textAlign: 'right', fontWeight: 700, color: r.delta < 0 ? '#ef4444' : undefined }}>{r.delta > 0 ? '+' : ''}{r.delta}</td></tr>)}</tbody>
      </table>
      {!rows.length && <div style={{ padding: 12, color: 'var(--text-muted)' }}>Ainda não há movimentos.</div>}
    </div>
  );
}
