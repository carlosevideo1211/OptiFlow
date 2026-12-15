// Aviso do Feirao no balcao (14/12/2026, pedido do Carlos): quando um cliente com divida atrasada aparece na loja
// (ficha do cliente, venda, OS), mostra numa linha o acordo que ele pode fechar ali mesmo. Usa a mesma conta da oferta
// do WhatsApp (funcao cobranca_oferta: desconto a vista por parcela, +1 ano 50%, 3 meses a 1 ano 30%). Os clientes que
// "voltaram a comprar" nao fecharam nenhum acordo pelo WhatsApp: no balcao a atendente oferece pessoalmente.
// So nas lojas com cobranca nova e ate o fim do feirao.
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useCobrancaNova } from './PainelCobranca';

export const FIM_FEIRAO = '2026-12-31';

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function AvisoFeirao({ customerId }: { customerId?: string | null }) {
  const { tenantId } = useAuth();
  const ativo = useCobrancaNova(tenantId);
  const [oferta, setOferta] = useState<{ divida: number; vista: number } | null>(null);
  useEffect(() => {
    setOferta(null);
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Manaus' });
    if (!ativo || !tenantId || !customerId || hoje > FIM_FEIRAO) return;
    let vivo = true;
    supabase.rpc('cobranca_oferta', { p_tenant: tenantId, p_customer: customerId }).then(({ data }) => {
      const o = data as { qtd: number; original: number; juros: number; vista: number } | null;
      if (!vivo || !o || !o.qtd) return;
      const divida = Number(o.original) + Number(o.juros);
      // So vale avisar quando ha desconto de verdade (parcelas com mais de 3 meses).
      if (Number(o.vista) < Number(o.original)) setOferta({ divida, vista: Number(o.vista) });
    });
    return () => { vivo = false; };
  }, [ativo, tenantId, customerId]);
  if (!oferta) return null;
  return (
    <div style={{ margin: '8px 0', padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(16,185,129,.4)', background: 'rgba(16,185,129,.08)', fontSize: 13 }}>
      🤝 <b>Feirão Limpa Nome:</b> este cliente deve {brl(oferta.divida)} e pode quitar por <b>{brl(oferta.vista)}</b> à vista no Pix, até 31/12. Ofereça!
    </div>
  );
}
