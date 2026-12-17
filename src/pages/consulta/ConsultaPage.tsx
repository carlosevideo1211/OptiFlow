import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import {
  Plus, Search, Eye, ClipboardList, CheckCircle,
  Clock, XCircle, Download, Edit2, Trash2, ShoppingBag
} from 'lucide-react';
import { formatDate } from '../../types/index';
import { useNavigate, useLocation } from 'react-router-dom';
import { useVisualNovo } from '../../lib/visualNovo';
import NovaConsultaModal from './NovaConsultaModal';
import AgendaPage from '../AgendaPage';
import ConfiguracoesConsultas from './ConfiguracoesConsultas';
import InicioConsultas from './InicioConsultas';
import PacientesTab from './PacientesTab';
import RelatoriosConsultas from './RelatoriosConsultas';
import FinanceiroConsultas from './FinanceiroConsultas';
import FilaEsperaConsultas from './FilaEsperaConsultas';
import RelatoriosOperacionais from './RelatoriosOperacionais';
import toast from 'react-hot-toast';
import { norm } from '../../utils/normalize';
import AuditoriaConsultas from './AuditoriaConsultas';
// Achado 1 da auditoria: "hoje" precisa ser calculado em horario LOCAL, nao
// via toISOString() (que converte pra UTC e adianta o dia a partir de ~20h
// em Manaus). toLocalDateStr() ja existe em crediarioTypes.ts.
import { toLocalDateStr } from '../crediario/crediarioTypes';

export default function ConsultaPage() {
  const { tenantId, user } = useAuth();
  const navigate = useNavigate();
  const [consultations, setConsultations] = useState<any[]>([]);
  const [pagina, setPagina] = useState(1);
  const POR_PAGINA = 50;
  const [loading, setLoading]   = useState(true);
  const [search, setSearch]     = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [tab, setTab] = useState<'inicio'|'pacientes'|'consultas'|'agenda'|'fila'|'financeiro'|'relatorios'|'acoes'|'ajustes'|'auditoria'>('inicio');
  // C2 (visual novo, 26/10/2026): na otica o modulo vira 3 abas - Hoje (fila do dia), Agenda e Historico (+ Financeiro do consultorio, 16/12/2026). O modo
  // consultorio completo (10 abas) continua guardado: o dono pode abrir em "Mostrar todas as abas".
  const visualNovo = useVisualNovo(tenantId);
  const [modoCompleto, setModoCompleto] = useState(() => { try { return localStorage.getItem('consultas_modo_completo') === '1'; } catch { return false; } });
  const simples = visualNovo && !modoCompleto;
  const [buscaHist, setBuscaHist] = useState('');
  useEffect(() => { const t = setTimeout(() => setBuscaHist(search.trim()), 400); return () => clearTimeout(t); }, [search]);
  const [contHist, setContHist] = useState<{ realizadas: number; hoje: number; comOs: number } | null>(null);
  useEffect(() => { if (simples) setTab(t => ['fila', 'agenda', 'consultas', 'financeiro'].includes(t) ? t : 'fila'); }, [simples]);
  // "Nova consulta" da ficha do cliente: abre ja com o cliente escolhido.
  const location = useLocation();
  const [clienteInicial, setClienteInicial] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    const c = (location.state as any)?.novaConsultaCliente;
    if (!c?.id) return;
    setClienteInicial(c); setShowModal(true);
    navigate(location.pathname, { replace: true, state: {} });
  }, [location.state]);  // eslint-disable-line react-hooks/exhaustive-deps

  // Auditoria e a unica aba com regra de visibilidade diferente das demais:
  // nas outras, modulos_permitidos nulo/indefinido = sem restricao (ve tudo).
  // Aqui e o oposto por decisao consciente (04/08/2026) - como o proposito da
  // tela e fiscalizar o que os funcionarios fizeram, ela fica OCULTA por
  // padrao e so aparece para Master/Admin, ou se o perfil do funcionario
  // liberar o modulo 'auditoria' explicitamente.
  const podeVerAuditoria = user?.role === 'master' || user?.role === 'system_admin'
    || (user?.modulos_permitidos != null && user.modulos_permitidos.includes('auditoria'));

  // Visual novo: o historico (13 mil+ consultas na Castanho) so carrega quando a aba Historico e aberta; o total do
  // topo vem de uma contagem. A fila de Hoje recarrega quando uma consulta nova e criada (filaKey).
  const [totalRegistros, setTotalRegistros] = useState<number | null>(null);
  const [filaKey, setFilaKey] = useState(0);
  const [historicoCarregado, setHistoricoCarregado] = useState(false);
  useEffect(() => {
    if (!tenantId) return;
    supabase.from('consultations').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId)
      .then(({ count }) => setTotalRegistros(count ?? null));
  }, [tenantId, filaKey]);
  useEffect(() => {
    if (!tenantId) return;
    if (simples && tab !== 'consultas') { setLoading(false); return; }
    load(); setHistoricoCarregado(true);
  }, [tenantId, simples, tab, buscaHist, statusFilter]);  // eslint-disable-line react-hooks/exhaustive-deps

  // Visual novo: historico com as 300 mais recentes; busca e filtro de status vao ao banco (13 mil+ na Castanho).
  const load = async () => {
    setLoading(true);
    if (simples) {
      let q = supabase.from('consultations').select('*').eq('tenant_id', tenantId);
      if (statusFilter) q = q.eq('status', statusFilter);
      if (buscaHist) {
        const padrao = '%' + buscaHist.replace(/[,()%_\\]/g, ' ').trim().replace(/[aáàâãeéêiíoóôõuúücç]/gi, '_') + '%';
        q = q.or('customer_name.ilike.' + padrao + ',professional_name.ilike.' + padrao);
      }
      const { data } = await q.order('created_at', { ascending: false }).limit(buscaHist || statusFilter ? 1000 : 300);
      setConsultations(data ?? []);
      const conta = (f: (q: any) => any) => f(supabase.from('consultations').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId)).then((r: any) => r.count || 0);
      const [realizadas, hoje, comOs] = await Promise.all([
        conta(q => q.eq('status', 'realizada')), conta(q => q.eq('date', toLocalDateStr())), conta(q => q.eq('generated_os', true)),
      ]);
      setContHist({ realizadas, hoje, comOs });
      setLoading(false);
      return;
    }
    const data = await fetchAllRows<any>((from, to) => supabase
      .from('consultations')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .range(from, to));
    setConsultations(data ?? []);
    setLoading(false);
  };

  const filtered = useMemo(() => {
    let list = consultations;
    if (statusFilter) list = list.filter(c => c.status === statusFilter);
    if (search.trim()) {
      const s = norm(search);
      list = list.filter(c => norm(c.customer_name).includes(s) || norm(c.professional_name).includes(s));
    }
    return list;
  }, [consultations, search, statusFilter]);

  const total      = simples && totalRegistros != null ? totalRegistros : consultations.length;
  const realizadas = simples && contHist ? contHist.realizadas : consultations.filter(c => c.status === 'realizada').length;
  const hoje_count = simples && contHist ? contHist.hoje : consultations.filter(c => c.date === toLocalDateStr()).length;
  const com_os     = simples && contHist ? contHist.comOs : consultations.filter(c => c.generated_os).length;

  const STATUS_MAP: Record<string, { label: string; color: string; bg: string; icon: string }> = {
    agendada:  { label:'Agendada',  color:'#6366f1', bg:'rgba(99,102,241,.15)',  icon:'📅' },
    realizada: { label:'Realizada', color:'#22c55e', bg:'rgba(34,197,94,.15)',   icon:'✅' },
    cancelada: { label:'Cancelada', color:'#f87171', bg:'rgba(248,113,113,.15)', icon:'❌' },
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Excluir esta consulta?')) return;
    setDeletingId(id);
    await supabase.from('consultations').delete().eq('id', id);
    toast.success('Consulta excluída!');
    setDeletingId(null);
    load();
  };

  const exportCSV = () => {
    const header = 'Data,Cliente,Profissional,Status,OS Gerada';
    const rows = filtered.map(c =>
      [c.date, c.customer_name, c.professional_name, c.status, c.generated_os?'Sim':'Não']
        .map(v => '"'+(v||'')+'"').join(','));
    const blob = new Blob([header+'\n'+rows.join('\n')], { type:'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = 'consultas.csv'; a.click();
  };

  const openEdit = (c: any) => navigate('/consulta/atendimento/' + c.id);

  const IconBtn = ({ onClick, title, color, children }: any) => (
    <button onClick={e => { e.stopPropagation(); onClick(); }} title={title}
      style={{ background:'rgba(255,255,255,.06)', border:'1px solid rgba(255,255,255,.1)',
        borderRadius:7, padding:'5px 8px', cursor:'pointer', color:color||'var(--text-muted)',
        display:'flex', alignItems:'center' }}>
      {children}
    </button>
  );

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display:'flex', alignItems:'center', gap:8 }}>
            <Eye size={22}/> Consulta / Receituário
          </h1>
          <p className="page-sub">{(totalRegistros ?? total).toLocaleString('pt-BR')} registros</p>
        </div>
        <div style={{ display:'flex', gap:8 }}>
          <button className="btn btn-secondary" onClick={exportCSV}><Download size={15}/> Exportar</button>
          <button className="btn btn-primary" onClick={() => setShowModal(true)}><Plus size={16}/> Nova Consulta</button>
        </div>
      </div>

      {/* Tabs — filtradas pelo perfil de permissões do funcionário (Fase B do
          item 6). modulos_permitidos nulo/indefinido = sem restrição, vê tudo
          (Master e funcionário sem perfil configurado, comportamento de sempre). */}
      {/* Tabs */}
      <div style={{ display:'flex', gap:4, marginBottom:20, borderBottom:'1px solid var(--border)', flexWrap:'wrap' }}>
        {[
          {k:'inicio',l:'🏠 Início',modulo:'inicio_widgets'},
          {k:'pacientes',l:'🧑 Pacientes',modulo:'pacientes'},
          {k:'consultas',l:'👁 Consultas / Rx',modulo:'consultas'},
          {k:'agenda',l:'📅 Agenda',modulo:'agenda'},
          {k:'fila',l:'⏳ Fila de Espera',modulo:'agenda'},
          {k:'financeiro',l:'💰 Financeiro',modulo:'financeiro'},
          {k:'relatorios',l:'📊 Relatórios',modulo:'relatorios'},
          {k:'acoes',l:'🎯 Ações',modulo:'pacientes'},
          {k:'ajustes',l:'⚙️ Configurações',modulo:'configuracoes'},
          {k:'auditoria',l:'🛡️ Auditoria',modulo:'auditoria'},
        ].filter(t => !simples || ['fila', 'agenda', 'consultas', 'financeiro'].includes(t.k))
         .map(t => simples ? { ...t, l: t.k === 'fila' ? '⏳ Hoje' : t.k === 'consultas' ? '🗂 Histórico' : t.l } : t)
         .sort((x, y) => simples ? ['fila', 'agenda', 'consultas', 'financeiro'].indexOf(x.k) - ['fila', 'agenda', 'consultas', 'financeiro'].indexOf(y.k) : 0)
         .filter(t => t.modulo === 'auditoria' ? podeVerAuditoria : (!user?.modulos_permitidos || user.modulos_permitidos.includes(t.modulo))).map(t => (
          <button key={t.k} onClick={() => setTab(t.k as any)}
            style={{ padding:'10px 20px', background:'none', border:'none', cursor:'pointer',
              fontSize:14, fontWeight:600,
              color: tab===t.k ? '#6366f1' : 'var(--text-muted)',
              borderBottom: tab===t.k ? '2px solid #6366f1' : '2px solid transparent' }}>
            {t.l}
          </button>
        ))}
        {visualNovo && user?.role === 'master' && (
          <button onClick={() => { const v = !modoCompleto; setModoCompleto(v); try { localStorage.setItem('consultas_modo_completo', v ? '1' : '0'); } catch { /* sem localStorage */ } }}
            style={{ marginLeft:'auto', background:'none', border:'none', cursor:'pointer', fontSize:12, color:'var(--text-muted)', textDecoration:'underline' }}>
            {modoCompleto ? 'Mostrar só o essencial' : 'Mostrar todas as abas'}
          </button>
        )}
      </div>

      {/* Início (Dashboard do módulo, Fase 2) */}
      {tab === 'inicio' && <InicioConsultas onVerTodasConsultas={() => setTab('consultas')} />}

      {/* Pacientes (Fase 3) */}
      {tab === 'pacientes' && <PacientesTab/>}

      {/* Agenda */}
      {tab === 'agenda' && <AgendaPage/>}

      {/* Fila de Espera (visão do dia, separada da grade semanal da Agenda) */}
      {tab === 'fila' && <FilaEsperaConsultas key={filaKey}/>}

      {/* Financeiro (Contas a Receber/Pagar do módulo) */}
      {tab === 'financeiro' && <FinanceiroConsultas/>}

      {/* Relatórios (Fase 7) */}
      {tab === 'relatorios' && <RelatoriosConsultas/>}

      {/* Ações (relatórios operacionais com atalho de WhatsApp: Aniversariantes, Consultas Vencidas, Inadimplentes) */}
      {tab === 'acoes' && <RelatoriosOperacionais/>}

      {/* Configurações (menu das 8 sub-áreas da Fase 1) */}
      {tab === 'ajustes' && <ConfiguracoesConsultas/>}

      {/* Auditoria (Fase 8) — trilha de quem alterou o que nas tabelas do modulo clinico */}
      {tab === 'auditoria' && podeVerAuditoria && <AuditoriaConsultas/>}

      {/* Consultas */}
      {tab === 'consultas' && (<>
        {/* Stats */}
        <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:16, marginBottom:24 }}>
          {[
            { icon:<ClipboardList size={22}/>, val:total,       label:'Total de Consultas', color:'#6366f1' },
            { icon:<CheckCircle size={22}/>,   val:realizadas,  label:'Realizadas',          color:'#22c55e' },
            { icon:<Clock size={22}/>,         val:hoje_count,  label:'Hoje',                color:'#f59e0b' },
            { icon:<Eye size={22}/>,           val:com_os,      label:'Com Receituário',       color:'#06b6d4' },
          ].map((s,i) => (
            <div key={i} className="card" style={{ padding:18, borderTop:'3px solid '+s.color }}>
              <div style={{ color:s.color, marginBottom:6 }}>{s.icon}</div>
              <div style={{ fontSize:24, fontWeight:700, color:s.color }}>{s.val}</div>
              <div style={{ fontSize:12, color:'var(--text-muted)', marginTop:2 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Filtros */}
        <div style={{ display:'flex', gap:10, marginBottom:20, flexWrap:'wrap' }}>
          <div className="search-bar" style={{ flex:1, minWidth:220 }}>
            <Search size={15}/>
            <input className="form-input" placeholder="Buscar por cliente ou profissional..." value={search} onChange={e=>setSearch(e.target.value)}/>
          </div>
          <select className="form-input" style={{ width:160 }} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
            <option value="">Todos os status</option>
            <option value="agendada">Agendada</option>
            <option value="realizada">Realizada</option>
            <option value="cancelada">Cancelada</option>
          </select>
        </div>

        {/* Tabela */}
        {loading ? <div className="empty-state"><p>Carregando...</p></div> :
         filtered.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><Eye size={40}/></div>
            <h3>Nenhuma consulta encontrada.</h3>
            <button className="btn btn-primary" onClick={() => setShowModal(true)}><Plus size={15}/> Nova Consulta</button>
          </div>
         ) : (
          <div className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Data</th><th>Cliente</th><th>Profissional</th><th>Receituário</th><th>Status</th><th>Ações</th></tr>
                </thead>
                <tbody>
                  {filtered.slice((pagina-1)*POR_PAGINA, pagina*POR_PAGINA).map(c => {
                    const st = STATUS_MAP[c.status] || STATUS_MAP.agendada;
                    const fmtN = (v: any) => {
                      if (v == null || v === '') return null;
                      const n = parseFloat(v);
                      if (isNaN(n)) return null;
                      return (n >= 0 ? '+' : '') + n.toFixed(2).replace('.', ',');
                    };
                    const fmtRx = (esf: any, cil: any, eixo: any) => {
                      const e = fmtN(esf);
                      if (!e) return '—';
                      const c2 = fmtN(cil);
                      const ax = eixo ? `x${parseInt(eixo)}` : '';
                      return c2 ? `${e} ${c2} ${ax}`.trim() : e;
                    };
                    const rxOD = fmtRx(c.rx_re_esf, c.rx_re_cil, c.rx_re_eixo);
                    const rxOE = fmtRx(c.rx_le_esf, c.rx_le_cil, c.rx_le_eixo);
                    const rxAd = c.rx_adicao ? ` | Ad +${parseFloat(c.rx_adicao).toFixed(2).replace('.',',')}` : '';
                    return (
                      <tr key={c.id} onClick={() => openEdit(c)} style={{ cursor:'pointer' }}>
                        <td style={{ fontSize:13 }}>{formatDate ? formatDate(c.date) : c.date}</td>
                        <td>
                          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                            <div style={{ width:32, height:32, borderRadius:'50%', flexShrink:0,
                              background:'linear-gradient(135deg,#6366f1,#06b6d4)',
                              display:'flex', alignItems:'center', justifyContent:'center',
                              fontSize:12, fontWeight:700, color:'white' }}>
                              {(c.customer_name||'?').slice(0,2).toUpperCase()}
                            </div>
                            <span style={{ fontWeight:500 }}>{c.customer_name}</span>
                          </div>
                        </td>
                        <td style={{ fontSize:13, color:'var(--text-muted)' }}>{c.professional_name||'—'}</td>
                        <td style={{ fontSize:13 }}>
                          <span style={{ fontFamily:'monospace', fontSize:12 }}>OD: {rxOD} / OE: {rxOE}{rxAd}</span>
                        </td>
                        <td>
                          <span style={{ display:'inline-flex', alignItems:'center', gap:5, fontSize:12,
                            fontWeight:600, padding:'4px 10px', borderRadius:20,
                            background:st.bg, color:st.color }}>
                            {st.icon} {st.label}
                          </span>
                        </td>
                        {/* coluna OS removida */}
                        <td style={{display:'none'}}>
                          {c.generated_os ? (
                            <span style={{ fontSize:12, fontWeight:600, color:'#22c55e', display:'flex', alignItems:'center', gap:4 }}>
                              <CheckCircle size={13}/> Sim
                            </span>
                          ) : (
                            <span style={{ fontSize:12, color:'var(--text-muted)' }}>Não</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display:'flex', gap:5 }}>
                            {visualNovo && c.status === 'realizada' && (
                              <IconBtn onClick={() => navigate('/os', { state: { prefillConsultationId: c.id } })} title="Fazer pedido com este grau" color="#22c55e">
                                <ShoppingBag size={14}/>
                              </IconBtn>
                            )}
                            <IconBtn onClick={() => openEdit(c)} title="Editar" color="#6366f1">
                              <Edit2 size={14}/>
                            </IconBtn>
                            <IconBtn onClick={() => handleDelete(c.id)} title="Excluir" color="#f87171">
                              {deletingId === c.id ? '...' : <Trash2 size={14}/>}
                            </IconBtn>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ padding:'10px 16px', fontSize:13, color:'var(--text-muted)', borderTop:'1px solid var(--border)' }}>
              {simples && !buscaHist && !statusFilter ? 'Mostrando as 300 mais recentes (use a busca para achar as antigas)' : filtered.length + ' consulta(s) no total'} — Pag. {pagina}/{Math.ceil(filtered.length/POR_PAGINA)}
              <div style={{ display:'flex', gap:6, marginTop:6, flexWrap:'wrap' }}>
                <button onClick={() => setPagina(p => Math.max(1,p-1))} disabled={pagina===1}
                  style={{ padding:'3px 10px', borderRadius:6, border:'1px solid var(--border)', background:pagina===1?'transparent':'var(--primary)', color:pagina===1?'var(--text-muted)':'#fff', cursor:pagina===1?'not-allowed':'pointer', fontSize:12 }}>← Ant</button>
                {Array.from({length:Math.ceil(filtered.length/POR_PAGINA)},(_,i)=>i+1).filter(n=>Math.abs(n-pagina)<=2).map(n=>(
                  <button key={n} onClick={()=>setPagina(n)}
                    style={{ padding:'3px 8px', borderRadius:6, border:'1px solid var(--border)', background:n===pagina?'var(--primary)':'transparent', color:n===pagina?'#fff':'var(--text-muted)', cursor:'pointer', fontWeight:n===pagina?700:400, fontSize:12 }}>{n}</button>
                ))}
                <button onClick={() => setPagina(p => Math.min(Math.ceil(filtered.length/POR_PAGINA),p+1))} disabled={pagina===Math.ceil(filtered.length/POR_PAGINA)}
                  style={{ padding:'3px 10px', borderRadius:6, border:'1px solid var(--border)', background:pagina===Math.ceil(filtered.length/POR_PAGINA)?'transparent':'var(--primary)', color:pagina===Math.ceil(filtered.length/POR_PAGINA)?'var(--text-muted)':'#fff', cursor:pagina===Math.ceil(filtered.length/POR_PAGINA)?'not-allowed':'pointer', fontSize:12 }}>Prox →</button>
              </div>
            </div>
          </div>
         )}
      </>)}

      {showModal && (
        <NovaConsultaModal
          onClose={() => { setShowModal(false); setClienteInicial(null); }}
          onSaved={() => { setFilaKey(k => k + 1); if (historicoCarregado || !simples) load(); }}
          clienteInicial={clienteInicial}
        />
      )}
    </div>
  );
}
