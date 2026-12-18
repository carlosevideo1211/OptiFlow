// Aviso do Feirao no balcao (14/12/2026, pedido do Carlos): quando um cliente com divida atrasada aparece na loja
// (ficha do cliente, venda, OS), mostra numa linha o acordo que ele pode fechar ali mesmo. Usa a mesma conta da oferta
// do WhatsApp (funcao cobranca_oferta: desconto a vista por parcela, +1 ano 50%, 3 meses a 1 ano 30%). Os clientes que
// "voltaram a comprar" nao fecharam nenhum acordo pelo WhatsApp: no balcao a atendente oferece pessoalmente.
// So nas lojas com cobranca nova e enquanto tiver feirao (dezembro/2026 e um por mes de jan a jun/2027 - 17/12/2026).
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useCobrancaNova } from './PainelCobranca';


const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function AvisoFeirao({ customerId }: { customerId?: string | null }) {
  const { tenantId } = useAuth();
  const ativo = useCobrancaNova(tenantId);
  // 17/12/2026 (Carlos): brinde de quem QUITOU o acordo (a vista ou a ultima parcela): 10% num oculos novo por 60 dias.
  const [brinde, setBrinde] = useState<{ quitou: string; ate: string } | null>(null);
  const [oferta, setOferta] = useState<{ divida: number; vista: number; nome: string; fim: string } | null>(null);
  useEffect(() => {
    setOferta(null); setBrinde(null);
    if (ativo && tenantId && customerId) {
      (async () => {
        const { data: acs } = await supabase.from('cobranca_acordos').select('crediario_novo_id').eq('tenant_id', tenantId)
          .eq('customer_id', customerId).eq('status', 'fechado').not('crediario_novo_id', 'is', null);
        const ids = ((acs as any[]) || []).map(a => a.crediario_novo_id);
        if (!ids.length) return;
        const { data: ps } = await supabase.from('crediario_parcelas').select('crediario_id,status,paid_at').in('crediario_id', ids).neq('status', 'cancelado');
        let quitou = '';
        for (const id of ids) {
          const d = ((ps as any[]) || []).filter(p => p.crediario_id === id);
          if (!d.length || d.some(p => p.status !== 'pago')) continue;
          const ult = d.map(p => String(p.paid_at || '').slice(0, 10)).sort().pop() || '';
          if (ult > quitou) quitou = ult;
        }
        // So vale para quem quitou a partir de 17/12/2026 (quando o brinde passou a ser oferecido).
        if (!quitou || quitou < '2026-12-17') return;
        const ate = new Date(new Date(quitou + 'T12:00:00').getTime() + 60 * 864e5).toISOString().slice(0, 10);
        const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Manaus' });
        if (ate >= hoje) setBrinde({ quitou, ate });
      })();
    }
    if (!ativo || !tenantId || !customerId) return;
    let vivo = true;
    supabase.rpc('cobranca_oferta', { p_tenant: tenantId, p_customer: customerId }).then(({ data }) => {
      const o = data as { qtd: number; original: number; juros: number; vista: number; ativo: boolean; campanha: string; fim: string } | null;
      if (!vivo || !o || !o.qtd || !o.ativo) return;
      const divida = Number(o.original) + Number(o.juros);
      // So vale avisar quando ha desconto de verdade (parcelas com mais de 3 meses).
      if (Number(o.vista) < Number(o.original)) setOferta({ divida, vista: Number(o.vista), nome: o.campanha || 'Feirão Limpa Nome', fim: String(o.fim || '') });
    });
    return () => { vivo = false; };
  }, [ativo, tenantId, customerId]);
  const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const linhaBrinde = brinde && (
    <div style={{ margin: '8px 0', padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(16,185,129,.4)', background: 'rgba(16,185,129,.08)', fontSize: 13 }}>
      🎁 <b>Quitou o Feirão em {dm(brinde.quitou)}:</b> tem 10% de desconto num óculos novo até {dm(brinde.ate)}.
    </div>
  );
  if (!oferta) return linhaBrinde || null;
  return (<>
    {linhaBrinde}
    <div style={{ margin: '8px 0', padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(16,185,129,.4)', background: 'rgba(16,185,129,.08)', fontSize: 13 }}>
      🤝 <b>{oferta.nome}:</b> este cliente deve {brl(oferta.divida)} e pode quitar por <b>{brl(oferta.vista)}</b> à vista no Pix, até {oferta.fim.slice(8, 10)}/{oferta.fim.slice(5, 7)}. Ofereça!
    </div>
  </>);
}
