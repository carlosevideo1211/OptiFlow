// Aviso de debito (17/12/2026, pedido do Carlos): quando um cliente com parcela ATRASADA aparece na loja (ficha do
// cliente, cadastro pelo CPF, venda, OS), mostra numa linha quanto ele deve. Conta tambem os carnes do "Arquivo"
// (mais de 5 anos desde a ultima parcela): eles saem das listas e da cobranca automatica, mas a loja continua sabendo
// do debito quando o cliente volta. A loja decide se vende; o sistema so avisa.
// Regra do arquivo igual a CrediarioPage (ultima parcela do carne, sem as canceladas, ha mais de 5 anos).
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';

const CINCO_ANOS_MS = 5 * 365 * 24 * 60 * 60 * 1000;
const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const soDigitos = (s?: string | null) => String(s || '').replace(/\D/g, '');

interface Debito { nome: string; cpf: string; qtd: number; valor: number; desde: string; qtdArquivo: number; soArquivo: boolean }

export default function AvisoDebito({ customerId, cpf, ignorarId }: { customerId?: string | null; cpf?: string | null; ignorarId?: string | null }) {
  const { tenantId } = useAuth();
  const navigate = useNavigate();
  const [deb, setDeb] = useState<Debito | null>(null);
  const cpfNum = soDigitos(cpf);

  useEffect(() => {
    setDeb(null);
    if (!tenantId || (!customerId && cpfNum.length !== 11)) return;
    let vivo = true;
    (async () => {
      // Cliente: pelo id ou, no cadastro, pelo CPF digitado (todos os cadastros com esse CPF).
      let clientes: { id: string; name: string; cpf: string | null }[] = [];
      if (customerId) {
        const { data } = await supabase.from('customers').select('id,name,cpf').eq('tenant_id', tenantId).eq('id', customerId).limit(1);
        clientes = (data as any) || [];
      } else {
        const fmt = `${cpfNum.slice(0, 3)}.${cpfNum.slice(3, 6)}.${cpfNum.slice(6, 9)}-${cpfNum.slice(9)}`;
        const { data } = await supabase.from('customers').select('id,name,cpf').eq('tenant_id', tenantId).in('cpf', [cpfNum, fmt]).limit(10);
        clientes = ((data as any) || []).filter((c: any) => c.id !== ignorarId);
      }
      if (!vivo || !clientes.length) return;
      const ids = clientes.map(c => c.id);
      const { data: crs } = await supabase.from('crediario').select('id').eq('tenant_id', tenantId).in('customer_id', ids).neq('status', 'cancelado');
      const crIds = ((crs as any) || []).map((c: any) => c.id);
      if (!vivo || !crIds.length) return;
      const { data: ps } = await supabase.from('crediario_parcelas').select('crediario_id,due_date,amount,status')
        .in('crediario_id', crIds).neq('status', 'cancelado');
      if (!vivo) return;
      const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Manaus' });
      const agora = new Date(hoje + 'T00:00:00').getTime();
      const ultima: Record<string, string> = {};
      for (const p of (ps as any[]) || []) {
        if (p.due_date && p.due_date >= '2000-01-01' && (!ultima[p.crediario_id] || p.due_date > ultima[p.crediario_id])) ultima[p.crediario_id] = p.due_date;
      }
      const atrasadas = ((ps as any[]) || []).filter(p => p.status !== 'pago' && p.due_date && p.due_date >= '2000-01-01' && p.due_date < hoje);
      if (!atrasadas.length) return;
      const noArquivo = (p: any) => !!ultima[p.crediario_id] && agora - new Date(ultima[p.crediario_id] + 'T00:00:00').getTime() > CINCO_ANOS_MS;
      const qtdArquivo = atrasadas.filter(noArquivo).length;
      const desde = atrasadas.map(p => p.due_date).sort()[0];
      setDeb({
        nome: clientes[0].name, cpf: clientes[0].cpf || '', qtd: atrasadas.length,
        valor: atrasadas.reduce((s, p) => s + Number(p.amount || 0), 0), desde, qtdArquivo, soArquivo: qtdArquivo === atrasadas.length,
      });
    })();
    return () => { vivo = false; };
  }, [tenantId, customerId, cpfNum, ignorarId]);

  if (!deb) return null;
  const [a, m] = deb.desde.split('-');
  const ver = () => navigate('/crediario', { state: deb.soArquivo ? { buscarArquivo: deb.cpf || deb.nome } : { buscar: deb.nome } });
  return (
    <div style={{ margin: '8px 0', padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(248,113,113,.45)', background: 'rgba(248,113,113,.08)', fontSize: 13 }}>
      ⚠️ <b>{customerId ? 'Cliente com débito' : `CPF de ${deb.nome}, com débito`}:</b> {deb.qtd} parcela{deb.qtd > 1 ? 's' : ''} atrasada{deb.qtd > 1 ? 's' : ''}, {brl(deb.valor)}, desde {m}/{a}
      {deb.qtdArquivo > 0 ? (deb.soArquivo ? ' (mais de 5 anos)' : ` (${deb.qtdArquivo} de mais de 5 anos)`) : ''}.{' '}
      <a style={{ color: '#f87171', cursor: 'pointer', textDecoration: 'underline' }} onClick={ver}>Ver débito</a>
    </div>
  );
}
