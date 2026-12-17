import { useState, useEffect } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Users, Eye, ClipboardList, ShoppingCart, Calendar,
  Package, Boxes, CreditCard, TrendingUp, BarChart3, FileText,
  BookUser, Settings, LogOut, Menu, X, Bell, Upload, ChevronRight, Receipt, MessageCircle
, Glasses, RefreshCw, HeartPulse, PlayCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';
import InstalarApp from './InstalarApp';

// Cargos com acesso restrito (nao veem financeiro/relatorios/config)
const CARGOS_RESTRITOS = ['Vendedor(a)', 'Atendente', 'Caixa', 'Recepcionista', 'Estoquista', 'Profissional de Saúde'];

type NavItem = {
  to: string;
  label: string;
  icon: React.ComponentType<any>;
  sub: boolean;
  roles: string[];
  requiresModule?: string;
  // Visual novo: so o dono (role master) ve, mesmo que o cargo nao esteja na lista de restritos.
  soMaster?: boolean;
};

type NavSection = {
  label: string;
  items: NavItem[];
};

const ALL_NAV_SECTIONS: NavSection[] = [
  {
    label: 'Principal',
    items: [
      { to: '/dashboard',  label: 'Dashboard',       icon: LayoutDashboard, sub: false, roles: [] },
      { to: '/clientes',   label: 'Clientes',         icon: Users,           sub: false, roles: [], requiresModule: 'otica' },
      { to: '/consulta',   label: 'Consulta / Rx',    icon: Eye,             sub: false, roles: [], requiresModule: 'consultas' },
      { to: '/agenda',     label: 'Agenda',           icon: Calendar,        sub: false, roles: [], requiresModule: 'consultas' },
      { to: '/os',         label: 'Ordem de Serviço', icon: ClipboardList,   sub: false, roles: [], requiresModule: 'otica' },
      { to: '/vendas',     label: 'Vendas / PDV',     icon: ShoppingCart,    sub: false, roles: [], requiresModule: 'otica' },
      // So aparece para lojas no WhatsApp oficial (Meta): respostas dos clientes.
      { to: '/mensagens',  label: 'Mensagens',        icon: MessageCircle,   sub: false, roles: [], requiresModule: 'whatsapp_meta' },
    ]
  },
  {
    label: 'Estoque',
    items: [
      { to: '/produtos', label: 'Produtos', icon: Package, sub: false, roles: [], requiresModule: 'otica' },
      { to: '/estoque',  label: 'Estoque',  icon: Boxes,   sub: false, roles: [], requiresModule: 'otica' },
      { to: '/lentes',   label: 'Lentes por grau', icon: Glasses, sub: false, roles: [], requiresModule: 'otica' },
    ]
  },
  {
    label: 'Financeiro',
    items: [
      { to: '/crediario',  label: 'Crediário',  icon: CreditCard, sub: false, roles: [], requiresModule: 'otica' },
      { to: '/financeiro', label: 'Financeiro', icon: TrendingUp, sub: false, roles: ['master','Gerente'], requiresModule: 'otica' },
      { to: '/relatorios', label: 'Relatórios', icon: BarChart3,  sub: false, roles: ['master','Gerente'], requiresModule: 'otica' },
      { to: '/nfe',        label: 'NF-e',       icon: FileText,   sub: false, roles: ['master','Gerente'], requiresModule: 'otica' },
    ]
  },
  {
    label: 'Sistema',
    items: [
      { to: '/cadastros',    label: 'Cadastros',    icon: BookUser, sub: false, roles: ['master','Gerente'] },
      { to: '/importacao',   label: 'Importar Dados', icon: Upload, sub: false, roles: ['master','Gerente'] },
      { to: '/planos',       label: 'Assinatura',   icon: Receipt,  sub: false, roles: ['master','Gerente'] },
      { to: '/configuracao', label: 'Configuração', icon: Settings, sub: false, roles: ['master','Gerente'], requiresModule: 'otica' },
    ]
  }
];

// Visual novo (tenants.visual_novo, ligado por loja no Painel Admin - 26/10/2026, testes na Castanho):
// menu com poucos itens; as telas parecidas viram abas no topo da pagina (as rotas continuam as mesmas).
// A Agenda (sem uso em nenhuma loja) sai do menu.
type NavGrupo = { label: string; icon: React.ComponentType<any>; tabs: NavItem[] };
const GRUPOS_NOVOS: NavGrupo[] = [
  { label: 'Início', icon: LayoutDashboard, tabs: [
    { to: '/dashboard', label: 'Início', icon: LayoutDashboard, sub: false, roles: [] },
  ]},
  { label: 'Clientes', icon: Users, tabs: [
    { to: '/clientes', label: 'Clientes', icon: Users, sub: false, roles: [], requiresModule: 'otica' },
  ]},
  { label: 'Consultas', icon: Eye, tabs: [
    { to: '/consulta', label: 'Consultas', icon: Eye, sub: false, roles: [], requiresModule: 'consultas' },
  ]},
  { label: 'Vendas', icon: ShoppingCart, tabs: [
    { to: '/vendas', label: 'Vendas e caixa', icon: ShoppingCart,  sub: false, roles: [], requiresModule: 'otica' },
    { to: '/os',     label: 'Pedidos (OS)',   icon: ClipboardList, sub: false, roles: [], requiresModule: 'otica' },
  ]},
  { label: 'Crediário', icon: CreditCard, tabs: [
    { to: '/crediario', label: 'Crediário', icon: CreditCard, sub: false, roles: [], requiresModule: 'otica' },
  ]},
  { label: 'Estoque', icon: Boxes, tabs: [
    { to: '/estoque',  label: 'Estoque',         icon: Boxes,   sub: false, roles: [], requiresModule: 'otica' },
    { to: '/lentes',   label: 'Lentes por grau', icon: Glasses, sub: false, roles: [], requiresModule: 'otica' },
    { to: '/produtos', label: 'Cadastro de produtos', icon: Package, sub: false, roles: [], requiresModule: 'otica' },
    // 4º comando (08/12/2026, pedido do Carlos): o que saiu e precisa repor
    { to: '/repor',    label: 'Repor',           icon: RefreshCw, sub: false, roles: [], requiresModule: 'otica' },
  ]},
  { label: 'Financeiro', icon: TrendingUp, tabs: [
    { to: '/financeiro', label: 'Financeiro', icon: TrendingUp, sub: false, roles: ['master','Gerente'], requiresModule: 'otica' },
    { to: '/relatorios', label: 'Relatórios', icon: BarChart3,  sub: false, roles: ['master','Gerente'], requiresModule: 'otica' },
    { to: '/nfe',        label: 'NF-e',       icon: FileText,   sub: false, roles: ['master','Gerente'], requiresModule: 'otica' },
    // 4º comando (08/12/2026, pedido do Carlos): deu lucro? quanto a loja vale? dá para pagar? (só o dono)
    { to: '/saude',      label: 'Saúde da loja', icon: HeartPulse, sub: false, roles: ['master'], requiresModule: 'otica', soMaster: true },
  ]},
  { label: 'Mensagens', icon: MessageCircle, tabs: [
    { to: '/mensagens', label: 'Mensagens', icon: MessageCircle, sub: false, roles: [], requiresModule: 'whatsapp_meta' },
  ]},
  { label: 'Configurações', icon: Settings, tabs: [
    { to: '/configuracao', label: 'Loja e integrações', icon: Settings, sub: false, roles: ['master','Gerente'], requiresModule: 'otica' },
    { to: '/cadastros',    label: 'Cadastros',          icon: BookUser, sub: false, roles: ['master','Gerente'] },
    { to: '/importacao',   label: 'Importar dados',     icon: Upload,   sub: false, roles: ['master'], soMaster: true },
    { to: '/planos',       label: 'Assinatura',         icon: Receipt,  sub: false, roles: ['master','Gerente'], requiresModule: 'cobranca' },
  ]},
];

export default function Shell({ children }: { children: React.ReactNode }) {
  const { user, tenantId, signOut } = useAuth();
  const location = useLocation();
  const userRole = (user as any)?.role || (user as any)?.cargo || 'master';
  const isMaster = userRole === 'master' || !CARGOS_RESTRITOS.includes(userRole);
  const navigate = useNavigate();
  const [collapsed, setCollapsed]   = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Breakpoint de celular. Começa já certo no primeiro render (evita um
  // "flash" de layout desktop) e se mantém correto se a janela for redimensionada.
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );
  const [badges, setBadges]         = useState({ os: 0, parcelas: 0, mensagens: 0 });
  const [whatsappMeta, setWhatsappMeta] = useState<boolean>(false);
  const [trialDays, setTrialDays]   = useState<number | null>(null);
  const [tooltip, setTooltip]       = useState<{ label: string; y: number } | null>(null);
  const [moduloConsultasAtivo, setModuloConsultasAtivo] = useState<boolean>(false);
  // Módulo Ótica: liga por padrão (true) pra não esconder nada de quem já usa o
  // sistema hoje — só fica desligado pra tenants "consultório-only" (ex: Samara),
  // migrados explicitamente via SQL. Mesmo padrão de moduloConsultasAtivo acima.
  const [moduloOticaAtivo, setModuloOticaAtivo] = useState<boolean>(true);
  // Lembra o ultimo valor para o menu nao "piscar" do antigo para o novo a cada carregamento.
  // Loja sem cobranca da mensalidade (ex.: Castanho, next_billing 2099): a aba Assinatura nao aparece no visual novo.
  const [temCobranca, setTemCobranca] = useState(true);
  const [visualNovo, setVisualNovo] = useState<boolean>(() => {
    try { return localStorage.getItem('optiflow_visual_novo') === '1'; } catch { return false; }
  });
  // Logo da loja/clinica no topo do menu (21/11/2026). Sem logo, continua a marca OptiFlow.
  // A logo fica guardada como imagem inteira no banco: por isso carrega uma vez so, fora do loadData de 60 s.
  const [marca, setMarca] = useState<{ nome: string; logo: string } | null>(null);
  useEffect(() => {
    if (!tenantId) { setMarca(null); return; }
    const chave = 'optiflow_marca_' + tenantId;
    try { const salva = localStorage.getItem(chave); setMarca(salva ? JSON.parse(salva) : null); } catch { setMarca(null); }
    let ativo = true;
    const carregar = async () => {
      const [t, c, l] = await Promise.all([
        supabase.from('tenants').select('modulo_otica_ativo').eq('id', tenantId).maybeSingle(),
        supabase.from('clinic_settings').select('clinic_name,logo_url').eq('tenant_id', tenantId).maybeSingle(),
        supabase.from('store_settings').select('name,logo_url').eq('tenant_id', tenantId).maybeSingle(),
      ]);
      if (!ativo || t.error || c.error || l.error) return;
      const daLoja = l.data?.logo_url ? { nome: l.data.name || '', logo: l.data.logo_url as string } : null;
      const daClinica = c.data?.logo_url ? { nome: c.data.clinic_name || '', logo: c.data.logo_url as string } : null;
      // Otica usa os dados da loja; consultorio usa os da clinica (e os da loja se a clinica nao tiver logo).
      const nova = t.data?.modulo_otica_ativo === false ? (daClinica || daLoja) : daLoja;
      setMarca(nova);
      try { if (nova) localStorage.setItem(chave, JSON.stringify(nova)); else localStorage.removeItem(chave); } catch { /* logo grande demais para guardar */ }
    };
    carregar();
    window.addEventListener('optiflow:marca-alterada', carregar);
    return () => { ativo = false; window.removeEventListener('optiflow:marca-alterada', carregar); };
  }, [tenantId]);
  const podeVer = (item: NavItem) =>
    (!item.soMaster || userRole === 'master') &&
    (item.requiresModule !== 'cobranca' || temCobranca) &&
    (item.roles.length === 0 || isMaster || item.roles.includes(userRole)) &&
    (!item.requiresModule ||
      (item.requiresModule === 'consultas' && moduloConsultasAtivo) ||
      (item.requiresModule === 'otica' && moduloOticaAtivo) ||
      (item.requiresModule === 'whatsapp_meta' && whatsappMeta) ||
      item.requiresModule === 'cobranca');
  const navSections = visualNovo
    ? [{ label: '', items: GRUPOS_NOVOS
        .map(g => ({ g, tabs: g.tabs.filter(podeVer) }))
        .filter(x => x.tabs.length > 0)
        .map(({ g, tabs }) => ({ to: tabs[0].to, label: g.label, icon: g.icon, sub: false, roles: [], grupo: tabs })) }]
    : ALL_NAV_SECTIONS.map(section => ({
        ...section,
        items: section.items.filter(podeVer).map(item => ({ ...item, grupo: [item] })),
      })).filter(section => section.items.length > 0);
  const naRota = (to: string) => location.pathname === to || location.pathname.startsWith(to + '/');
  // Abas no topo da pagina: as telas do mesmo grupo do menu (so no visual novo e quando o grupo tem mais de uma).
  const abasDaPagina = visualNovo
    ? (navSections[0]?.items.find(i => i.grupo.some(t => naRota(t.to)))?.grupo || [])
    : [];

  useEffect(() => {
    if (!tenantId || !user) return;
    const loadData = async () => {
      const { count: osCount } = await supabase
        .from('service_orders')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('status', 'pronta');
      // 14/12/2026 (Carlos, telas limpas): o numero do Crediario contava TODAS as parcelas em aberto (2.962 na
      // Castanho), ficava sempre la e ninguem olhava. Agora conta o que ha para fazer HOJE: parcelas que vencem hoje
      // e, na loja com cobranca nova, as respostas dos clientes e os acordos do Feirao esperando o Pix.
      const hojeLocal = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Manaus' });
      const { count: vencemHoje } = await supabase
        .from('crediario_parcelas')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('due_date', hojeLocal)
        .neq('status', 'pago')
        .neq('status', 'cancelado');
      const [{ count: respCount }, { count: acordoCount }] = await Promise.all([
        supabase.from('cobranca_respostas').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'pendente'),
        supabase.from('cobranca_acordos').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'aguardando_pagamento'),
      ]);
      const parcCount = (vencemHoje || 0) + (respCount || 0) + (acordoCount || 0);
      const { data: tenant } = await supabase
        .from('tenants')
        .select('trial_end_date, status, plan, modulo_consultas_ativo, modulo_otica_ativo, whatsapp_canal, visual_novo, next_billing')
        .eq('id', tenantId)
        .single();
      if (tenant?.trial_end_date && tenant.status === 'trial') {
        const end  = new Date(tenant.trial_end_date);
        const now  = new Date();
        const diff = Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        setTrialDays(Math.max(0, diff));
      }
      setModuloConsultasAtivo(tenant?.modulo_consultas_ativo === true);
      // modulo_otica_ativo é NOT NULL DEFAULT true no banco, mas se por algum
      // motivo vier null/undefined (tenant muito antigo antes da coluna existir),
      // mantém ligado — não pode esconder Ótica de quem sempre usou.
      setModuloOticaAtivo(tenant?.modulo_otica_ativo !== false);
      const nb = (tenant as any)?.next_billing as string | null;
      setTemCobranca(!nb || Number(String(nb).slice(0, 4)) < 2090);
      const novo = (tenant as any)?.visual_novo === true;
      setVisualNovo(novo);
      try { localStorage.setItem('optiflow_visual_novo', novo ? '1' : '0'); } catch { /* sem localStorage */ }
      const usaMeta = (tenant as any)?.whatsapp_canal === 'meta';
      setWhatsappMeta(usaMeta);
      let msgCount = 0;
      if (usaMeta) {
        const { count } = await supabase
          .from('whatsapp_mensagens')
          .select('*', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .eq('direcao', 'in')
          .eq('lida', false);
        msgCount = count || 0;
      }
      setBadges({ os: osCount || 0, parcelas: parcCount || 0, mensagens: msgCount });
    };
    loadData();
    const interval = setInterval(loadData, 60000);
    // A tela Mensagens avisa quando o usuario le uma conversa, para o contador do menu atualizar na hora.
    window.addEventListener('optiflow:mensagens-lidas', loadData);
    return () => { clearInterval(interval); window.removeEventListener('optiflow:mensagens-lidas', loadData); };
  }, [tenantId]);

  // Mantém isMobile em dia se a tela girar/redimensionar, e fecha a gaveta
  // do menu automaticamente se o usuário sair do modo celular.
  useEffect(() => {
    const onResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      if (!mobile) setMobileOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleSignOut = async () => {
    await signOut();
    toast.success('Até logo!');
    navigate('/login');
  };

  const initials = user?.full_name?.split(' ').map((n: string) => n[0]).slice(0,2).join('').toUpperCase() ?? 'OP';

  const badgeFor = (to: string) => {
    if (to === '/os')        return badges.os;
    if (to === '/crediario') return badges.parcelas;
    if (to === '/mensagens') return badges.mensagens;
    return 0;
  };
  const badgeGrupo = (grupo: NavItem[]) => grupo.reduce((s, t) => s + badgeFor(t.to), 0);

  // No celular o menu é uma gaveta (drawer) de largura fixa, nunca o modo
  // "só ícones" — esse modo é só pra quem tem espaço de sobra no desktop.
  const effCollapsed = isMobile ? false : collapsed;
  const sidebarW = isMobile ? 260 : (effCollapsed ? 64 : 220);

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <div onClick={() => setMobileOpen(false)}
          style={{ position:'fixed', inset:0, background:'rgba(0,0,0,.5)', zIndex:998 }}/>
      )}

      {/* Sidebar */}
      <aside style={{
        position:'fixed', top:0, left:0,
        bottom:0, width: sidebarW,
        // No celular o menu abre por cima da tela: precisa de fundo solido (segue a cor do tema).
        background: isMobile ? 'var(--bg2)' : 'var(--bg-sidebar)',
        borderRight:'1px solid var(--border)',
        display:'flex', flexDirection:'column',
        zIndex:999, transition: isMobile ? 'transform .25s ease' : 'width .2s',
        transform: isMobile && !mobileOpen ? 'translateX(-100%)' : 'none',
      }}>
        {/* Logo */}
        <div style={{ display:'flex', flexDirection: effCollapsed && marca ? 'column' : 'row', alignItems:'center', justifyContent: effCollapsed ? 'center' : 'space-between',
          padding: effCollapsed ? '16px 0' : '16px 14px', borderBottom:'1px solid var(--border)', flexShrink:0 }}>
          {!effCollapsed && marca && (
            <div style={{ display:'flex', alignItems:'center', gap:8, flex:1, minWidth:0, marginRight:8 }}>
              <img src={marca.logo} alt={marca.nome || 'Logo'} style={{ width:38, height:38, objectFit:'contain', borderRadius:7, flexShrink:0 }}/>
              <div style={{ minWidth:0 }}>
                <div title={marca.nome} style={{ fontWeight:700, fontSize:13, lineHeight:1.2, overflow:'hidden', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflowWrap:'anywhere' }}>
                  {marca.nome}
                </div>
                <div style={{ fontSize:10, color:'var(--text-muted)', marginTop:2, whiteSpace:'nowrap' }}>
                  por Opti<span style={{ color:'#06b6d4' }}>Flow</span>
                </div>
              </div>
            </div>
          )}
          {effCollapsed && marca && (
            <img src={marca.logo} alt={marca.nome || 'Logo'} style={{ width:32, height:32, objectFit:'contain', borderRadius:6, marginBottom:6 }}/>
          )}
          {!effCollapsed && !marca && (
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <svg width="28" height="28" viewBox="0 0 32 32" fill="none">
                <rect width="32" height="32" rx="10" fill="url(#lg1)"/>
                <ellipse cx="16" cy="16" rx="10" ry="6" stroke="white" strokeWidth="1.8" fill="none"/>
                <circle cx="16" cy="16" r="3.5" fill="white"/>
                <defs><linearGradient id="lg1" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#6366f1"/><stop offset="1" stopColor="#06b6d4"/>
                </linearGradient></defs>
              </svg>
              <span style={{ fontWeight:700, fontSize:15, letterSpacing:'.02em' }}>
                Opti<span style={{ color:'#06b6d4' }}>Flow</span>
              </span>
            </div>
          )}
          {effCollapsed && !marca && (
            <svg width="28" height="28" viewBox="0 0 32 32" fill="none">
              <rect width="32" height="32" rx="10" fill="url(#lg2)"/>
              <ellipse cx="16" cy="16" rx="10" ry="6" stroke="white" strokeWidth="1.8" fill="none"/>
              <circle cx="16" cy="16" r="3.5" fill="white"/>
              <defs>
                <linearGradient id="lg2" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#6366f1"/><stop offset="1" stopColor="#06b6d4"/>
                </linearGradient>
              </defs>
            </svg>
          )}
          <button onClick={() => { if (isMobile) setMobileOpen(false); else setCollapsed(v => !v); }}
            style={{ background:'rgba(255,255,255,.07)', border:'none', borderRadius:8,
              padding:'6px', cursor:'pointer', color:'rgba(255,255,255,.5)',
              display:'flex', alignItems:'center', flexShrink:0 }}>
            {isMobile ? <X size={15}/> : (collapsed ? <ChevronRight size={15}/> : <Menu size={15}/>)}
          </button>
        </div>

        {/* Trial banner */}
        {trialDays !== null && !effCollapsed && (
          <div style={{ margin:'12px 12px 0', padding:'8px 12px', borderRadius:8,
            background: trialDays <= 3 ? 'rgba(248,113,113,.15)' : 'rgba(99,102,241,.12)',
            border: '1px solid '+(trialDays<=3?'rgba(248,113,113,.3)':'rgba(99,102,241,.25)') }}>
            <div style={{ fontSize:11, fontWeight:600,
              color: trialDays<=3?'#f87171':'#a5b4fc', marginBottom:4 }}>
              {trialDays<=3 ? '⚠️ Trial expirando!' : '🕐 Período de teste'}
            </div>
            <div style={{ fontSize:12, color:'rgba(255,255,255,.6)' }}>
              {trialDays > 0 ? trialDays+' dia'+(trialDays!==1?'s':'')+' restante'+(trialDays!==1?'s':'') : 'Expirado hoje'}
            </div>
            <div style={{ marginTop:6, height:3, borderRadius:2, background:'rgba(255,255,255,.1)' }}>
              <div style={{ height:'100%', borderRadius:2, width: Math.min(100,(14-trialDays)/14*100)+'%',
                background: trialDays<=3?'#f87171':'#6366f1', transition:'width .3s' }}/>
            </div>
            <button onClick={() => navigate('/planos')}
              style={{ marginTop:8, width:'100%', padding:'6px 0', borderRadius:6, border:'none',
                background: trialDays<=3?'#f87171':'#6366f1', color:'#fff', fontSize:11, fontWeight:700,
                cursor:'pointer' }}>
              Assinar agora
            </button>
          </div>
        )}

        {/* Nav */}
        <div style={{ flex:1, overflowY:'auto', padding:'8px 0', marginTop:8 }}>
          {navSections.map(section => (
            <div key={section.label} style={{ marginBottom:4 }}>
              {!effCollapsed && section.label && (
                <div style={{ fontSize:10, fontWeight:700, letterSpacing:'0.08em',
                  color:'rgba(255,255,255,.3)', padding:'8px 16px 4px', textTransform:'uppercase' }}>
                  {section.label}
                </div>
              )}
              {effCollapsed && section.label && <div style={{ height:12 }}/>}
              {section.items.map(({ to, label, icon: Icon, sub, grupo }) => {
                const badge = badgeGrupo(grupo);
                const grupoAtivo = grupo.some(t => naRota(t.to));
                return (
                  <div key={to} style={{ position:'relative', margin:'1px 8px', marginLeft: sub && !effCollapsed ? '24px' : '8px' }}
                    onMouseEnter={e => effCollapsed && setTooltip({ label, y: (e.currentTarget as HTMLElement).getBoundingClientRect().top })}
                    onMouseLeave={() => setTooltip(null)}>
                    {sub && !effCollapsed && (
                      <div style={{ position:'absolute', left:-12, top:'50%', transform:'translateY(-50%)',
                        width:8, height:1, background:'rgba(255,255,255,.2)' }}/>
                    )}
                    <NavLink to={to}
                      onClick={() => { if (isMobile) setMobileOpen(false); }}
                      className={({ isActive }) => 'nav-item '+((isActive || grupoAtivo)?'active':'')}
                      style={{ justifyContent: effCollapsed?'center':'flex-start',
                        padding: effCollapsed?'10px': sub ? '7px 12px' : '10px 12px',
                        borderRadius:8, position:'relative', gap: effCollapsed?0:10 }}>
                      <Icon size={sub ? 14 : 16} style={{ flexShrink:0, opacity: sub ? 0.75 : 1 }}/>
                      {!effCollapsed && (
                        <span style={{ flex:1, fontSize: sub ? 12 : 13, fontWeight: sub ? 400 : 500,
                          color: sub ? 'rgba(255,255,255,.65)' : 'inherit' }}>
                          {label}
                        </span>
                      )}
                      {badge > 0 && (
                        <span style={{ background:'#f87171', color:'white', fontSize:10,
                          fontWeight:700, borderRadius:10, padding:'1px 6px',
                          minWidth:18, textAlign:'center',
                          position: effCollapsed?'absolute':'static',
                          top: effCollapsed?6:'auto', right: effCollapsed?6:'auto' }}>
                          {badge}
                        </span>
                      )}
                    </NavLink>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {/* User */}
        <div style={{ borderTop:'1px solid var(--border)', padding:'12px', flexShrink:0 }}>
          {!effCollapsed && (
            <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:8 }}>
              <div style={{ width:32, height:32, borderRadius:'50%',
                background:'linear-gradient(135deg,#6366f1,#06b6d4)',
                display:'flex', alignItems:'center', justifyContent:'center',
                fontSize:12, fontWeight:700, color:'#fff', flexShrink:0 }}>
                {initials}
              </div>
              <div style={{ overflow:'hidden' }}>
                <div style={{ fontSize:13, fontWeight:600, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                  {user?.full_name ?? 'Usuário'}
                </div>
                <div style={{ fontSize:11, color:'var(--text-muted)' }}>
                  {user?.role === 'master' ? 'Master' : 'Operador'}
                </div>
              </div>
            </div>
          )}
          <InstalarApp compacto={effCollapsed} />
          {/* Vídeos de ajuda (16/12/2026): abre /ajuda já sabendo de qual tela a pessoa veio. */}
          <button onClick={() => navigate('/ajuda', { state: { de: location.pathname } })} title="Vídeos de ajuda"
            style={{ width:'100%', display:'flex', alignItems:'center', justifyContent: effCollapsed?'center':'flex-start',
              gap:8, padding:'8px', borderRadius:8, border:'none', background:'transparent',
              color:'var(--text-muted)', cursor:'pointer', fontSize:13, fontWeight:500, marginBottom:8 }}>
            <PlayCircle size={15} />{!effCollapsed && 'Vídeos de ajuda'}
          </button>
          <button onClick={handleSignOut}
            style={{ width:'100%', display:'flex', alignItems:'center', justifyContent: effCollapsed?'center':'flex-start',
              gap:8, padding:'8px', borderRadius:8, border:'none', background:'rgba(248,113,113,.1)',
              color:'#f87171', cursor:'pointer', fontSize:13, fontWeight:500 }}>
            <LogOut size={15}/>
            {!effCollapsed && 'Sair'}
          </button>
        </div>
      </aside>

      {/* Tooltip collapsed */}
      {tooltip && effCollapsed && (
        <div style={{ position:'fixed', left:72, top: tooltip.y, zIndex:1000,
          background:'#1e293b', border:'1px solid rgba(255,255,255,.1)',
          borderRadius:6, padding:'6px 10px', fontSize:12, fontWeight:500,
          color:'#e2e8f0', pointerEvents:'none', whiteSpace:'nowrap' }}>
          {tooltip.label}
        </div>
      )}

      {/* Main */}
      <main className={visualNovo ? 'vn' : undefined} style={{ marginLeft: isMobile ? 0 : sidebarW, minHeight:'100vh', transition:'margin-left .2s',
        background:'var(--bg-main)', padding: isMobile ? '0 16px 16px' : '24px' }}>
        {/* Barra do celular: só aparece abaixo de 768px, com o botão que abre a gaveta do menu */}
        <div style={{
          display: isMobile ? 'flex' : 'none', alignItems:'center', gap:10,
          position:'sticky', top:0, zIndex:100,
          margin:'0 -16px 16px', padding:'12px 16px',
          background:'var(--bg-main)', borderBottom:'1px solid var(--border)',
        }}>
          <button onClick={() => setMobileOpen(true)}
            style={{ background:'rgba(255,255,255,.07)', border:'none', borderRadius:8,
              padding:8, cursor:'pointer', color:'var(--text)', display:'flex', flexShrink:0 }}>
            <Menu size={20}/>
          </button>
          <span style={{ fontWeight:700, fontSize:15, letterSpacing:'.02em' }}>
            Opti<span style={{ color:'#06b6d4' }}>Flow</span>
          </span>
        </div>
        {abasDaPagina.length > 1 && (
          <div style={{ display:'flex', gap:4, overflowX:'auto', marginBottom:16,
            borderBottom:'1px solid var(--border)', paddingBottom:0 }}>
            {abasDaPagina.map(t => {
              const ativa = naRota(t.to);
              const b = badgeFor(t.to);
              return (
                <NavLink key={t.to} to={t.to}
                  style={{ display:'flex', alignItems:'center', gap:6, padding:'10px 14px', whiteSpace:'nowrap',
                    fontSize:13, fontWeight: ativa ? 700 : 500, textDecoration:'none',
                    color: ativa ? '#a5b4fc' : 'var(--text-muted)',
                    borderBottom: '2px solid ' + (ativa ? '#6366f1' : 'transparent'), marginBottom:-1 }}>
                  <t.icon size={14}/> {t.label}
                  {b > 0 && (
                    <span style={{ background:'#f87171', color:'white', fontSize:10, fontWeight:700,
                      borderRadius:10, padding:'1px 6px' }}>{b}</span>
                  )}
                </NavLink>
              );
            })}
          </div>
        )}
        {children}
      </main>
    </>
  );
}

