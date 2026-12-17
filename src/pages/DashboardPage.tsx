import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { formatBRL } from '../types/index';
import { fetchAllRows } from '../lib/fetchAll';
import { Users, ClipboardList, ShoppingCart, CreditCard, TrendingUp, AlertTriangle, Package, QrCode } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import GerarPixMensalidade from '../components/GerarPixMensalidade';
import { PLATFORM_PIX_VALOR } from '../config/platformPix';
import { PLANO_CONSULTORIO } from '../constants/planos';
// Mesmo criterio ja usado em AdminPanelPage.tsx (alertasVencimento) para
// decidir quando avisar sobre o vencimento do pagamento manual via Pix —
// centralizado em utils/adminDates.ts (01/09/2026) pra parar de ter uma
// copia dessa funcao em cada arquivo.
import { diasRestantes } from '../utils/adminDates';
// Achado 1 da auditoria: "hoje" precisa ser calculado em horario LOCAL, nao
// via toISOString() (que converte pra UTC e adianta o dia a partir de ~20h
// em Manaus). toLocalDateStr() ja existe em crediarioTypes.ts.
import { toLocalDateStr } from './crediario/crediarioTypes';

interface MonthPoint { label: string; total: number; key: string; }

export default function DashboardPage() {
  const { user, tenantId } = useAuth();
  const isAdminViewing = localStorage.getItem('admin_viewing_tenant') !== null;
  const navigate = useNavigate();
  const [storeName, setStoreName] = useState(localStorage.getItem('new_store_name') || (user as any)?.store_name || '');
  const [stats, setStats] = useState({
    clientes: 0, os_abertas: 0, vendas_hoje: 0, crediario_vencido: 0,
    consultas_hoje: 0, produtos_baixo: 0, receita_mes: 0
  });
  const [osRecentes, setOsRecentes] = useState<any[]>([]);
  const [trialInfo, setTrialInfo] = useState<{dias: number, status: string} | null>(null);
  const [billingInfo, setBillingInfo] = useState<{ dias: number; valor: number } | null>(null);
  const [showGerarPix, setShowGerarPix] = useState(false);
  const [monthPoints, setMonthPoints] = useState<MonthPoint[]>([]);
  const [loading, setLoading] = useState(true);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';

  useEffect(() => {
    if (!tenantId) return;
    loadStats();
  }, [tenantId]);

  const loadStats = async () => {
    setLoading(true);
    const today = toLocalDateStr();
    // Meia-noite LOCAL convertida para UTC (antes, '2026-10-23' era lido como
    // meia-noite UTC = 20h da vespera em Manaus).
    const today0 = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

    // Últimos 12 meses
    const months: MonthPoint[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - i);
      const key = d.toISOString().slice(0, 7);
      const label = d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
      months.push({ label, key, total: 0 });
    }

    const [clients, os, sales, crediario, consultas, produtos, receita, osRec, storeData, salesHistory] = await Promise.all([
      supabase.from('customers').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('active', true),
      supabase.from('service_orders').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).not('status', 'in', '(entregue,cancelada)'),
      // subtotal - desconto = valor da venda. "total" e so o saldo devedor
      // (sem a entrada) e deixava o painel ~25% abaixo (corrigido 23/10/2026).
      supabase.from('sales').select('subtotal, discount').eq('tenant_id', tenantId).eq('status', 'concluida').gte('created_at', today0),
      supabase.from('crediario_parcelas').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'pendente').lt('due_date', today)
        .gte('due_date', new Date(Date.now() - 1825 * 86400000).toISOString().slice(0, 10)), // 5+ anos: Arquivo (17/12/2026)
      supabase.from('consultations').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('date', today),
      supabase.from('products').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('active', true).lt('stock', 5),
      supabase.from('sales').select('subtotal, discount').eq('tenant_id', tenantId).eq('status', 'concluida').gte('created_at', monthStart),
      supabase.from('service_orders').select('id, os_number, customer_name, status, delivery_date').eq('tenant_id', tenantId).not('status', 'in', '(entregue,cancelada)').order('created_at', { ascending: false }).limit(5),
      // Corrigido 06/09/2026 (Achado 7 da auditoria, encontrado numa
      // varredura final — nao estava na lista original): .single() lanca
      // erro (inofensivo, mas desnecessario) pra tenant novo sem
      // store_settings salvo ainda; .maybeSingle() so retorna null.
      supabase.from('store_settings').select('name').eq('tenant_id', tenantId).maybeSingle(),
      // fetchAllRows: a Castanho ja passa de 1.000 vendas em 12 meses.
      fetchAllRows<any>((from, to) => supabase.from('sales').select('subtotal, discount, created_at').eq('tenant_id', tenantId).eq('status', 'concluida').gte('created_at', months[0].key + '-01').order('created_at', { ascending: true }).range(from, to)).then(data => ({ data })),
    ]);

    const valorVenda = (v: any) => Math.max(0, (v.subtotal || 0) - (v.discount || 0));
    const vendasHoje = (sales.data ?? []).reduce((s: number, v: any) => s + valorVenda(v), 0);
    const receitaMes = (receita.data ?? []).reduce((s: number, v: any) => s + valorVenda(v), 0);

    if (storeData.data?.name) {
      setStoreName(storeData.data.name);
      localStorage.removeItem('new_store_name');
    } else if (localStorage.getItem('new_store_name')) {
      setStoreName(localStorage.getItem('new_store_name')!);
    }

    // Montar gráfico
    const salesByMonth: Record<string, number> = {};
    (salesHistory.data ?? []).forEach((s: any) => {
      const key = s.created_at.slice(0, 7);
      salesByMonth[key] = (salesByMonth[key] || 0) + valorVenda(s);
    });
    const points = months.map(m => ({ ...m, total: salesByMonth[m.key] || 0 }));
    setMonthPoints(points);

    setStats({
      clientes: clients.count || 0,
      os_abertas: os.count || 0,
      vendas_hoje: vendasHoje,
      crediario_vencido: crediario.count || 0,
      consultas_hoje: consultas.count || 0,
      produtos_baixo: produtos.count || 0,
      receita_mes: receitaMes,
    });
    setOsRecentes(osRec.data || []);
    setLoading(false);
  };

  const OS_STATUS: Record<string, { label: string; color: string }> = {
    orcamento:  { label: 'Orçamento',        color: '#94a3b8' },
    confirmada: { label: 'Confirmada',       color: '#6366f1' },
    lab:        { label: 'No Laboratório',   color: '#f59e0b' },
    montagem:   { label: 'Em Montagem',      color: '#06b6d4' },
    pronta:     { label: 'Pronta p/ Entrega',color: '#22c55e' },
    entregue:   { label: 'Entregue',         color: '#a855f7' },
    cancelada:  { label: 'Cancelada',        color: '#f87171' },
  };

  // Gráfico SVG
  const maxVal = Math.max(...monthPoints.map(m => m.total), 1);
  const chartH = 120;
  const chartW = 680;
  const barW = Math.floor(chartW / monthPoints.length) - 6;


  // Buscar info do trial e (para quem já é cliente pagante, pagando via Pix
  // manual — sem Asaas) do vencimento da mensalidade, pra mostrar o aviso de
  // 5 dias antes, do mesmo jeito que já era feito no antigo sistema SSótica.
  useEffect(() => {
    if (!tenantId) return;
    supabase.from('tenants').select('status, trial_end_date, next_billing, modulo_otica_ativo').eq('id', tenantId).single()
      .then(({ data }) => {
        if (!data) return;
        const hoje = new Date();
        const fim = new Date(data.trial_end_date);
        const dias = Math.ceil((fim.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));
        setTrialInfo({ dias, status: data.status });

        if (data.status === 'ativo' || data.status === 'inadimplente') {
          const diasCobranca = diasRestantes(data.next_billing);
          // Pedido pelo Carlos (01/09/2026): mesma logica do trial -- a
          // contagem fica visivel o tempo todo desde que o pagamento e
          // confirmado (nao so nos ultimos 5 dias como era antes), verde
          // enquanto nao vence e vermelho depois que vence.
          if (diasCobranca !== null) {
            // Valor fixo pedido pelo Carlos (01/09/2026): R$ 99,99 para todos
            // os inquilinos, independente do mrr_value de cada um.
            // 28/11/2026: quem tem so o Consultorio paga o plano dele (R$ 49,99).
            setBillingInfo({ dias: diasCobranca, valor: data.modulo_otica_ativo === false ? PLANO_CONSULTORIO.valor : PLATFORM_PIX_VALOR });
          } else {
            setBillingInfo(null);
          }
        } else {
          setBillingInfo(null);
        }
      });
  }, [tenantId]);

  return (
    <div className="inicio-zoom">
      {/* 07/12/2026 (Carlos): no computador o Início aparece como no zoom de 67% do navegador; no celular não muda */}
      <style>{`@media (min-width: 1100px) { .inicio-zoom { zoom: 0.67; } }`}</style>
      {/* Banner Admin Visualizando */}
      {isAdminViewing && (
        <div style={{ position:'fixed', bottom:24, left:24, zIndex:9999, background:'linear-gradient(135deg,#6366f1,#06b6d4)', borderRadius:12, padding:'12px 20px', display:'flex', alignItems:'center', gap:12, boxShadow:'0 4px 20px rgba(99,102,241,0.5)' }}>
          <div style={{ fontSize:13, fontWeight:700, color:'white' }}>
            👁️ Visualizando como inquilino
          </div>
          <button
            onClick={() => {
              localStorage.removeItem('admin_viewing_tenant');
              window.location.href = '/admin';
            }}
            style={{ background:'rgba(255,255,255,0.2)', border:'1px solid rgba(255,255,255,0.3)', borderRadius:8, padding:'6px 14px', cursor:'pointer', color:'white', fontSize:12, fontWeight:700 }}
          >
            Sair da Visualização
          </button>
        </div>
      )}
      {/* Header boas-vindas */}
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
          {greeting}, {storeName || 'usuário'}! 👋
        </h1>
        <p style={{ fontSize: 14, color: 'var(--text-muted)', marginTop: 4 }}>
          Visão geral do negócio em tempo real
        </p>
      </div>

      {/* 07/12/2026: o cartão "Para hoje" saiu do Início (pedido do Carlos) e foi para o Financeiro */}



      {/* Banner de Trial */}
      {trialInfo && trialInfo.status === 'trial' && trialInfo.dias >= 0 && (() => {
        const urgente = trialInfo.dias <= 3;
        return (
          <div style={{
            background: urgente ? 'linear-gradient(135deg, #dc2626, #b91c1c)' : 'linear-gradient(135deg, #6366f1, #4f46e5)',
            borderRadius: 12,
            padding: '16px 24px',
            marginBottom: 24,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            boxShadow: urgente ? '0 4px 20px rgba(220,38,38,0.3)' : '0 4px 20px rgba(99,102,241,0.3)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 28 }}>{urgente ? '🚨' : '⏰'}</span>
              <div>
                <div style={{ color: 'white', fontWeight: 700, fontSize: 16 }}>
                  {urgente ? `Seu trial expira em ${trialInfo.dias} dia(s)!` : `Você tem ${trialInfo.dias} dias de trial restantes`}
                </div>
                <div style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, marginTop: 2 }}>
                  {urgente ? 'Assine agora para não perder o acesso ao sistema' : 'Assine um plano para continuar usando após o trial'}
                </div>
              </div>
            </div>
            <button
              onClick={() => window.location.href = '/planos'}
              style={{
                background: 'white',
                color: urgente ? '#dc2626' : '#6366f1',
                border: 'none',
                borderRadius: 8,
                padding: '10px 20px',
                fontWeight: 700,
                fontSize: 14,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Ver planos e assinar →
            </button>
          </div>
        );
      })()}

      {/* Contagem da mensalidade (pagamento manual via Pix, fora do Asaas) —
          mesma logica do banner de trial acima, mas fica visivel desde o dia
          em que o pagamento e confirmado (nao so perto do vencimento):
          verde enquanto esta em dia, vermelho depois que vence. Pedido pelo
          Carlos (01/09/2026). */}
      {/* Loja sem cobranca (ex.: Castanho, next_billing 2099) nao mostra o aviso. */}
      {billingInfo && billingInfo.dias < 3650 && (() => {
        const vencido = billingInfo.dias <= 0;
        return (
          <div style={{
            background: vencido ? 'linear-gradient(135deg, #dc2626, #b91c1c)' : 'linear-gradient(135deg, #16a34a, #15803d)',
            borderRadius: 12,
            padding: '16px 24px',
            marginBottom: 24,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            boxShadow: vencido ? '0 4px 20px rgba(220,38,38,0.3)' : '0 4px 20px rgba(22,163,74,0.3)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 28 }}>{vencido ? '🚨' : '⏰'}</span>
              <div>
                <div style={{ color: 'white', fontWeight: 700, fontSize: 16 }}>
                  {vencido ? 'Sua mensalidade venceu' : `Sua mensalidade vence em ${billingInfo.dias} dia(s)`}
                </div>
                <div style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, marginTop: 2 }}>
                  {vencido
                    ? 'Gere o Pix e pague quando quiser — o acesso é liberado após a confirmação do pagamento'
                    : 'Pagamento em dia. Se quiser adiantar, gere o Pix quando quiser.'}
                </div>
              </div>
            </div>
            <button
              onClick={() => setShowGerarPix(true)}
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                background: 'white',
                color: vencido ? '#dc2626' : '#16a34a',
                border: 'none',
                borderRadius: 8,
                padding: '10px 20px',
                fontWeight: 700,
                fontSize: 14,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <QrCode size={16} /> Gerar Pix
            </button>
          </div>
        );
      })()}

      <GerarPixMensalidade open={showGerarPix} onClose={() => setShowGerarPix(false)} valor={billingInfo?.valor || 0} />

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 14, marginBottom: 24 }}>
        {[
          { icon: <ShoppingCart size={20}/>, label: 'Vendas Hoje',   val: formatBRL(stats.vendas_hoje),  color: '#22c55e' },
          { icon: <TrendingUp size={20}/>,   label: 'Vendas do Mês', val: formatBRL(stats.receita_mes),  color: '#6366f1' },
          { icon: <Users size={20}/>,        label: 'Clientes',        val: stats.clientes,                color: '#06b6d4' },
          { icon: <ClipboardList size={20}/>,label: 'OS Ativas',       val: stats.os_abertas,              color: '#f59e0b' },
        ].map((k, i) => (
          <div key={i} className="card" style={{ padding: 18, borderTop: '3px solid ' + k.color }}>
            <div style={{ color: k.color, marginBottom: 6 }}>{k.icon}</div>
            <div style={{ fontSize: typeof k.val === 'number' ? 28 : 18, fontWeight: 700, color: k.color }}>{k.val}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{k.label}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: 20, marginBottom: 20 }}>

        {/* Gráfico de vendas */}
        <div className="card" style={{ padding: 24 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
            <TrendingUp size={16} style={{ color: '#6366f1' }}/> Faturamento — Últimos 12 Meses
          </h3>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 16 }}>Receita acumulada por mês</p>

          {loading ? (
            <div style={{ height: chartH + 40, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
              Carregando...
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <svg width="100%" viewBox={`0 0 ${chartW} ${chartH + 50}`} style={{ minWidth: 400 }}>
                {/* Grid lines */}
                {[0, 0.25, 0.5, 0.75, 1].map((pct, i) => (
                  <line key={i}
                    x1={0} y1={chartH - pct * chartH}
                    x2={chartW} y2={chartH - pct * chartH}
                    stroke="rgba(255,255,255,.06)" strokeWidth={1}/>
                ))}
                {/* Bars */}
                {monthPoints.map((m, i) => {
                  const x = i * (chartW / monthPoints.length) + 3;
                  const barH = maxVal > 0 ? (m.total / maxVal) * chartH : 0;
                  const y = chartH - barH;
                  const isCurrentMonth = m.key === toLocalDateStr().slice(0, 7);
                  return (
                    <g key={m.key}>
                      <rect x={x} y={y} width={barW} height={barH}
                        rx={4}
                        fill={isCurrentMonth ? 'url(#barGradCurrent)' : 'url(#barGrad)'}
                        opacity={0.9}/>
                      {m.total > 0 && barH > 20 && (
                        <text x={x + barW / 2} y={y + 14} textAnchor="middle"
                          fontSize={9} fill="rgba(255,255,255,.7)" fontWeight={600}>
                          {m.total >= 1000 ? (m.total / 1000).toFixed(1) + 'k' : m.total.toFixed(0)}
                        </text>
                      )}
                      <text x={x + barW / 2} y={chartH + 16} textAnchor="middle"
                        fontSize={10} fill={isCurrentMonth ? '#6366f1' : 'rgba(255,255,255,.4)'}
                        fontWeight={isCurrentMonth ? 700 : 400}>
                        {m.label}
                      </text>
                    </g>
                  );
                })}
                {/* Total do mês atual */}
                {monthPoints.length > 0 && (
                  <text x={chartW - 4} y={14} textAnchor="end" fontSize={11}
                    fill="#22c55e" fontWeight={700}>
                    {formatBRL(monthPoints[monthPoints.length - 1]?.total || 0)} este mês
                  </text>
                )}
                <defs>
                  <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6366f1" stopOpacity={0.9}/>
                    <stop offset="100%" stopColor="#06b6d4" stopOpacity={0.7}/>
                  </linearGradient>
                  <linearGradient id="barGradCurrent" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22c55e" stopOpacity={0.95}/>
                    <stop offset="100%" stopColor="#06b6d4" stopOpacity={0.8}/>
                  </linearGradient>
                </defs>
              </svg>
            </div>
          )}
        </div>

        {/* OS Recentes */}
        <div className="card" style={{ padding: 24 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <ClipboardList size={16} style={{ color: '#f59e0b' }}/> Pipeline de OS
          </h3>
          {loading ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Carregando...</p>
          ) : osRecentes.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Nenhuma OS ativa.</p>
          ) : osRecentes.map(os => {
            const st = OS_STATUS[os.status] || OS_STATUS.orcamento;
            return (
              <div key={os.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}
                onClick={() => navigate('/os')}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>#{os.os_number} — {os.customer_name}</div>
                    {os.delivery_date && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                        Entrega: {new Date(os.delivery_date + 'T00:00:00').toLocaleDateString('pt-BR')}
                      </div>
                    )}
                  </div>
                  <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 12,
                    background: st.color + '22', color: st.color }}>
                    {st.label}
                  </span>
                </div>
              </div>
            );
          })}
          <button className="btn btn-primary" onClick={() => navigate('/os')}
            style={{ marginTop: 16, width: '100%', fontSize: 13 }}>
            Ver todas as OS
          </button>
        </div>
      </div>

      {/* Cards adicionais */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 14 }}>
        {[
          { icon: <CreditCard size={20}/>,    label: 'Parcelas Vencidas', val: stats.crediario_vencido, color: '#f87171', path: '/crediario'  },
          { icon: <Package size={20}/>,       label: 'Estoque Baixo',     val: stats.produtos_baixo,   color: '#f59e0b', path: '/estoque'    },
          { icon: <AlertTriangle size={20}/>, label: 'Consultas Hoje',    val: stats.consultas_hoje,   color: '#06b6d4', path: '/consulta'   },
        ].map((k, i) => (
          <div key={i} className="card" style={{ padding: 18, borderTop: '3px solid ' + k.color, cursor: 'pointer' }}
            onClick={() => navigate(k.path)}>
            <div style={{ color: k.color, marginBottom: 6 }}>{k.icon}</div>
            <div style={{ fontSize: 28, fontWeight: 700, color: k.color }}>{k.val}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{k.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
