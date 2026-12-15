import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { useVisualNovo } from '../lib/visualNovo';
import CaixaDoDia from '../components/CaixaDoDia';
import { supabase } from '../lib/supabase';
import {
  TrendingUp, TrendingDown, DollarSign, Plus,
  Search, X, Save, Eye, Download, AlertTriangle,
  CheckCircle, Clock, BarChart3, Wallet, Calendar, Filter
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBRL } from '../types/index';
import { norm } from '../utils/normalize';
import { toLocalDateStr } from './crediario/crediarioTypes';
import { fetchAllRows } from '../lib/fetchAll';
import { ContasFixas, DespesaRapida, gerarContasFixas, useDespesasNovo } from './financeiro/DespesasNovo';
import { lerValor, RETIRADA } from './financeiro/despesas';
import { diaManaus } from './financeiro/resultado';
import { LerExtrato } from './financeiro/ExtratoTela';

const CATEGORIAS_RECEITA = ['Venda','Crediário','Serviço','Outros'];
const CATEGORIAS_DESPESA = ['Fornecedor','Aluguel','Salário','Água/Luz','Internet','Laboratório','Manutenção','Impostos','Outros'];
const PAGAMENTOS = ['dinheiro','pix','credito','debito','transferencia','boleto'];

interface Transaction {
  id: string; tenant_id: string; type: string; description: string;
  category: string; amount: number; due_date: string;
  paid_at?: string; status: string; payment_method?: string; notes?: string;
  created_at: string; sale_id?: string; sale_number?: number; origin?: string;
  crediario_parcela_id?: string | null;
  conta_fixa_id?: string | null; conta_fixa_mes?: string | null;
}

// Lancamento ligado a uma parcela do crediario: quem manda e a tela Crediario
// (baixa, desmarcar, excluir). Mexer so aqui deixava as duas telas diferentes.
const AVISO_PARCELA = 'Este lançamento é de uma parcela do Crediário. Dê baixa, desmarque ou exclua pela tela Crediário, para as duas telas ficarem iguais.';

function emptyForm(type: string) {
  return {
    type, description: '', category: type==='receita'?'Outros':'Outros',
    amount: 0, due_date: toLocalDateStr(),
    status: 'pendente', payment_method: 'pix', notes: ''
  };
}

export default function FinanceiroPage() {
  const { tenantId } = useAuth();
  const visualNovo = useVisualNovo(tenantId);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading]     = useState(true);
  const [mais, setMais] = useState(false);
  const [lancar, setLancar] = useState(false);
  const [tab, setTab]             = useState<'caixa'|'lancamentos'|'receber'|'pagar'|'resumo'>('lancamentos');
  // Visual novo: o Financeiro abre no Caixa do dia (Fase 5, 26/10/2026).
  useEffect(() => { if (visualNovo) setTab(t => t === 'lancamentos' ? 'caixa' : t); }, [visualNovo]);
  // ?aba=pagar / ?aba=receber abre direto na lista (aviso "Ver contas" do Início); ?aba=resultado (link antigo) vai
  // para a Saúde da loja, onde o Resultado do mês está agora
  useEffect(() => {
    const aba = new URLSearchParams(window.location.search).get('aba');
    if (aba === 'pagar' || aba === 'receber') setTab(aba);
    if (aba === 'resultado') window.location.replace('/saude');
  }, []);
  const [typeFilter, setTypeFilter]   = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch]       = useState('');
  // Lançamentos: um mês por vez, com as setas ‹ › (14/12/2026)
  const [mesLanc, setMesLanc]     = useState(toLocalDateStr().slice(0,7));
  const dateFrom = mesLanc + '-01', dateTo = mesLanc + '-31';
  const mudarMes = (n: number) => setMesLanc(m => { const d = new Date(+m.slice(0,4), +m.slice(5,7) - 1 + n, 1); return toLocalDateStr(d).slice(0,7); });
  const nomeMesLanc = (m => m.charAt(0).toUpperCase() + m.slice(1))(new Date(mesLanc + '-15T12:00:00').toLocaleDateString('pt-BR', { month:'long', year:'numeric' }));
  const [verFiltros, setVerFiltros] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editType, setEditType]   = useState<'receita'|'despesa'>('receita');
  const [editing, setEditing]     = useState<Transaction | null>(null);
  const [form, setForm]           = useState(emptyForm('receita'));
  const [saving, setSaving]       = useState(false);
  // Etapa 3 (03/12/2026): despesa rápida, contas fixas, retirada do dono e avisos — só o dono, só onde está ligado.
  const { dono, ligado } = useDespesasNovo();
  const [rapida, setRapida] = useState(false);
  const [extrato, setExtrato] = useState(false);

  const load = async () => {
    setLoading(true);
    // fetchAllRows: sem ele so vinham 1.000 lancamentos e o Contas a Receber
    // e os totais ficavam incompletos (corrigido 23/10/2026).
    const data = await fetchAllRows<Transaction>((from, to) =>
      supabase.from('financial_transactions')
        .select('*').eq('tenant_id', tenantId)
        .order('due_date', { ascending: false }).order('id').range(from, to));
    // Retirada do dono: só o dono vê (o Gerente continua vendo o que via antes)
    setTransactions((data || []).filter(t => dono || t.category !== RETIRADA));
    setLoading(false);
  };

  useEffect(() => { if (tenantId) load(); }, [tenantId, dono]);
  // Contas fixas: cria a conta a pagar do mês que ainda não existe (o banco não deixa repetir) e recarrega
  useEffect(() => { if (ligado && tenantId) gerarContasFixas(tenantId).then(n => { if (n) load(); }); }, [ligado, tenantId]);

  // Data/mes "de hoje" em horario LOCAL (Achado 1 da auditoria — nao usar
  // toISOString() aqui, que converte pra UTC e adianta o dia a partir de
  // ~20h em Manaus). toLocalDateStr() ja existe em crediarioTypes.ts.
  const hoje = toLocalDateStr();
  const mesAtual = hoje.slice(0,7);

  // Stats
  const receitasMes  = transactions.filter(t => t.type==='receita' && t.status==='pago' && diaManaus(t.paid_at).startsWith(mesAtual)).reduce((s,t)=>s+t.amount,0);
  // Retirada do dono não é despesa da loja (fica à parte)
  const despesasMes  = transactions.filter(t => t.type==='despesa' && t.status==='pago' && diaManaus(t.paid_at).startsWith(mesAtual) && t.category!==RETIRADA).reduce((s,t)=>s+t.amount,0);
  const retiradasMes = transactions.filter(t => t.type==='despesa' && t.status==='pago' && diaManaus(t.paid_at).startsWith(mesAtual) && t.category===RETIRADA).reduce((s,t)=>s+t.amount,0);
  const saldoMes     = receitasMes - despesasMes - retiradasMes;   // o dinheiro que sobrou (a retirada também saiu do caixa)

  const filtered = useMemo(() => {
    let list = transactions;
    if (typeFilter)   list = list.filter(t => t.type === typeFilter);
    if (statusFilter) list = list.filter(t => t.status === statusFilter);
    if (search.trim()) {
      const s = norm(search);
      list = list.filter(t => norm(t.description).includes(s) || norm(t.category).includes(s));
    }
    // com busca, procura em todos os meses; sem busca, só o mês escolhido nas setas
    else list = list.filter(t => t.due_date >= dateFrom && t.due_date <= dateTo);
    return list;
  }, [transactions, typeFilter, statusFilter, search, dateFrom, dateTo]);
  const vencidas = filtered.filter(t => t.status==='pendente' && t.due_date < hoje).length;

  // A receber / a pagar (14/12/2026): separados em atrasadas · deste mês · próximos meses · já pagas no mês.
  // Os quadros de cima mostram "atrasadas + deste mês" (o que a pessoa precisa resolver agora).
  const nomeMesAtual = new Date(hoje+'T12:00:00').toLocaleDateString('pt-BR', { month:'long' });
  const fimMes = mesAtual + '-31';
  const soma = (ls: Transaction[]) => Math.round(ls.reduce((s,t) => s + Number(t.amount||0), 0) * 100) / 100;
  const separar = (tipo: 'receita'|'despesa') => {
    const abertas = transactions.filter(t => t.type===tipo && t.status==='pendente')
      .sort((a,b) => a.due_date.localeCompare(b.due_date));
    return {
      atrasadas: abertas.filter(t => t.due_date < hoje),
      mes: abertas.filter(t => t.due_date >= hoje && t.due_date <= fimMes),
      depois: abertas.filter(t => t.due_date > fimMes),
      pagas: transactions.filter(t => t.type===tipo && t.status==='pago' && diaManaus(t.paid_at).startsWith(mesAtual))
        .sort((a,b) => (b.paid_at||'').localeCompare(a.paid_at||'')),
    };
  };
  const gReceber = useMemo(() => separar('receita'), [transactions, hoje]);
  const gPagar   = useMemo(() => separar('despesa'), [transactions, hoje]);
  // Qual quadro está aceso (null = uma parte aberta pelo "Mais opções")
  const parte: 'dia'|'receber'|'pagar'|null = tab==='caixa' || tab==='lancamentos' ? 'dia' : tab==='receber' ? 'receber' : tab==='pagar' ? 'pagar' : null;
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});

  // Resumo por categoria
  const resumoCats = useMemo(() => {
    const cats: Record<string, { receita: number; despesa: number }> = {};
    transactions.filter(t=>t.status==='pago'&&diaManaus(t.paid_at).startsWith(mesAtual)).forEach(t => {
      if (!cats[t.category]) cats[t.category] = { receita:0, despesa:0 };
      cats[t.category][t.type==='receita'?'receita':'despesa'] += t.amount;
    });
    return Object.entries(cats).sort((a,b)=>(b[1].receita+b[1].despesa)-(a[1].receita+a[1].despesa));
  }, [transactions, mesAtual]);

  const openNew = (type: 'receita'|'despesa') => {
    setEditing(null); setEditType(type); setForm(emptyForm(type)); setShowModal(true);
  };
  const openEdit = (t: Transaction) => {
    setEditing(t); setEditType(t.type as any);
    setForm({ type:t.type, description:t.description, category:t.category,
      amount:t.amount, due_date:t.due_date, status:t.status,
      payment_method:t.payment_method||'pix', notes:t.notes||'' });
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!form.description || form.amount <= 0) { toast.error('Preencha descrição e valor'); return; }
    setSaving(true);
    try {
      if (editing?.crediario_parcela_id && (form.status !== editing.status || Number(form.amount) !== Number(editing.amount))) {
        toast.error(AVISO_PARCELA, { duration: 7000 }); return;
      }
      // Ao editar um lancamento ja pago, mantem a data do pagamento (antes
      // virava "hoje" e o dinheiro mudava de dia/mes no caixa).
      const payload = {
        ...form, tenant_id: tenantId,
        paid_at: form.status==='pago' ? (editing?.status==='pago' && editing.paid_at ? editing.paid_at : new Date().toISOString()) : null,
      };
      if (editing) {
        const { error } = await supabase.from('financial_transactions').update(payload).eq('id', editing.id);
        if (error) throw error; toast.success('Lançamento atualizado!');
      } else {
        const { error } = await supabase.from('financial_transactions').insert([payload]);
        if (error) throw error; toast.success('Lançamento criado!');
      }
      setShowModal(false); load();
    } catch (err: any) { toast.error(err.message||'Erro ao salvar'); }
    finally { setSaving(false); }
  };

  const toggleStatus = async (t: Transaction) => {
    if (t.crediario_parcela_id) { toast.error(AVISO_PARCELA, { duration: 7000 }); return; }
    const newStatus = t.status==='pago' ? 'pendente' : 'pago';
    // Conta fixa: "Paguei" confirma o valor (o DAS, por exemplo, muda todo mês)
    let amount = t.amount;
    if (ligado && t.conta_fixa_id && newStatus==='pago') {
      const v = window.prompt(`Quanto você pagou de "${t.description}"? (R$)`, String(t.amount.toFixed(2)).replace('.', ','));
      if (v === null) return;
      const lido = lerValor(v);
      if (!lido) { toast.error('Valor inválido'); return; }
      amount = lido;
    }
    const { error } = await supabase.from('financial_transactions').update({
      status: newStatus, amount,
      paid_at: newStatus==='pago' ? new Date().toISOString() : null,
    }).eq('id', t.id);
    if (error) { toast.error('Erro'); return; }
    toast.success(newStatus==='pago' ? '✅ Marcado como pago!' : 'Reaberto');
    load();
  };

  const deleteTransaction = async (t: Transaction) => {
    if (t.crediario_parcela_id) { toast.error(AVISO_PARCELA, { duration: 7000 }); return; }
    if (!confirm('Excluir lançamento "'+t.description+'"?' + (t.conta_fixa_id ? '\n\nÉ de uma conta fixa: ela volta a aparecer. Se não vai mais pagar, exclua ou pause a conta em A pagar → Contas fixas.' : ''))) return;
    const { error } = await supabase.from('financial_transactions').delete().eq('id', t.id).eq('tenant_id', tenantId);
    if (error) { toast.error('Erro ao excluir: ' + error.message); return; }
    toast.success('Excluído'); setShowModal(false); load();
  };

  const exportCSV = () => {
    const header = 'Tipo,Descrição,Categoria,Valor,Vencimento,Status,Pagamento,Origem';
    const rows = filtered.map(t =>
      [t.type,t.description,t.category,t.amount,t.due_date,t.status,t.payment_method,t.origin??'manual']
        .map(v=>'"'+(v??'')+'"').join(','));
    const blob = new Blob([header+'\n'+rows.join('\n')],{type:'text/csv'});
    const a = document.createElement('a'); a.href=URL.createObjectURL(blob);
    a.download='financeiro.csv'; a.click(); toast.success('Exportado!');
  };

  const set = (k: string, v: any) => setForm(p => ({...p,[k]:v}));

  const IconBtn = ({ onClick, title, color, children }: any) => (
    <button onClick={onClick} title={title}
      style={{ background:'rgba(255,255,255,.06)', border:'1px solid rgba(255,255,255,.1)',
        borderRadius:7, padding:'5px 8px', cursor:'pointer', color:color||'var(--text-muted)',
        display:'flex', alignItems:'center' }}>
      {children}
    </button>
  );

  const StatusBadge = ({ t }: { t: Transaction }) => {
    const isPago    = t.status==='pago';
    const isVencida = !isPago && t.due_date < hoje;
    return (
      <button onClick={()=>toggleStatus(t)}
        style={{ display:'inline-flex', alignItems:'center', gap:5, fontSize:12,
          fontWeight:600, padding:'4px 12px', borderRadius:20, border:'none', cursor:'pointer',
          // cor só para problema (vencida); pago e em aberto ficam neutros
          background: isVencida?'rgba(248,113,113,.15)':'rgba(255,255,255,.06)',
          color: isVencida?'#f87171':'var(--text-muted)' }}>
        {isPago ? <CheckCircle size={12}/> : isVencida ? <AlertTriangle size={12}/> : <Clock size={12}/>}
        {isPago ? 'Pago' : isVencida ? 'Vencida' : 'Pendente'}
      </button>
    );
  };

  // 14/12/2026: 4 colunas; tocar na linha abre o lançamento (lá dentro tem Salvar e Excluir)
  const TRow = ({ t }: { t: Transaction }) => {
    const isReceita = t.type==='receita';
    const isVencida = t.status!=='pago' && t.due_date < hoje;
    return (
      <tr key={t.id} onClick={()=>openEdit(t)} style={{ cursor:'pointer' }} title="Ver ou mudar">
        <td>
          <div style={{ fontWeight:500 }}>{t.description}</div>
          <div style={{ fontSize:11.5, color:'var(--text-muted)' }}>{t.category}</div>
        </td>
        <td style={{ fontWeight:700, whiteSpace:'nowrap' }}>
          {isReceita?'+ ':'− '}{formatBRL(t.amount)}
        </td>
        <td style={{ fontSize:13, color: isVencida?'#ef4444':'var(--text)', whiteSpace:'nowrap' }}>
          {new Date(t.due_date+'T00:00:00').toLocaleDateString('pt-BR')}
        </td>
        <td onClick={e => e.stopPropagation()}><StatusBadge t={t} /></td>
      </tr>
    );
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title" style={{ display:'flex', alignItems:'center', gap:8 }}>
            <TrendingUp size={22}/> Financeiro
          </h1>
        </div>
        {/* telas limpas (06/12/2026): uma ação principal ("+ Lançar"); o resto em "Mais opções" */}
        <div style={{ display:'flex', gap:8, flexWrap:'wrap', position:'relative' }}>
          <div style={{ position:'relative' }}>
            <button className="btn btn-secondary" onClick={() => { setMais(!mais); setLancar(false); }}>Mais opções ▾</button>
            {mais && <div className="card" style={{ position:'absolute', left:0, top:'110%', zIndex:30, padding:6, minWidth:190, display:'flex', flexDirection:'column', gap:4 }}>
              {/* 14/12/2026: o Fluxo de caixa saiu (o Caixa do dia e os Lançamentos por mês mostram o mesmo) e o
                  Resultado do mês foi para a aba "Saúde da loja". O resumo por categoria fica guardado aqui. */}
              <button className="btn btn-secondary" onClick={() => { setMais(false); setTab('resumo'); }}>📂 Resumo por categoria</button>
              {ligado && <button className="btn btn-secondary" onClick={() => { setMais(false); setExtrato(true); }}>🏦 Ler extrato</button>}
              <button className="btn btn-secondary" onClick={() => { setMais(false); exportCSV(); }}><Download size={15}/> Exportar</button>
              {ligado && <button className="btn btn-secondary" onClick={() => { setMais(false); openNew('despesa'); }}>📝 Despesa detalhada</button>}
            </div>}
          </div>
          <div style={{ position:'relative' }}>
            <button className="btn btn-primary" onClick={() => { setLancar(!lancar); setMais(false); }}><Plus size={16}/> Lançar</button>
            {lancar && <div className="card" style={{ position:'absolute', right:0, top:'110%', zIndex:30, padding:6, minWidth:170, display:'flex', flexDirection:'column', gap:4 }}>
              <button className="btn btn-secondary" onClick={() => { setLancar(false); openNew('receita'); }}>➕ Entrada</button>
              <button className="btn btn-secondary" onClick={() => { setLancar(false); ligado ? setRapida(true) : openNew('despesa'); }}>➖ Despesa</button>
            </div>}
          </div>
        </div>
      </div>

      {/* 14/12/2026 (pedido do Carlos: "organizar da forma que eu entenda"): os 3 quadros SÃO o menu.
          Tocou no quadro, abre a parte dele embaixo. Sem abas nem botõezinhos. Cor só quando é problema. */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))', gap:12, marginBottom:20 }}>
        {[
          { k:'dia', ir:(visualNovo ? 'caixa' : 'lancamentos'), val:formatBRL(saldoMes), label:'Saldo do mês',
            sub:`entrou ${formatBRL(receitasMes)} · saiu ${formatBRL(despesasMes + retiradasMes)}`, ruim:saldoMes<0 },
          { k:'receber', ir:'receber', val:formatBRL(soma(gReceber.atrasadas) + soma(gReceber.mes)), label:`A receber em ${nomeMesAtual}`,
            sub: gReceber.atrasadas.length ? `${formatBRL(soma(gReceber.atrasadas))} atrasado` : '', ruim:gReceber.atrasadas.length>0 },
          { k:'pagar', ir:'pagar', val:formatBRL(soma(gPagar.atrasadas) + soma(gPagar.mes)), label:`A pagar em ${nomeMesAtual}`,
            sub: gPagar.atrasadas.length ? `${gPagar.atrasadas.length} conta${gPagar.atrasadas.length>1?'s':''} atrasada${gPagar.atrasadas.length>1?'s':''}` : '',
            ruim:gPagar.atrasadas.length>0 },
        ].map(c => {
          const sel = parte === c.k;
          return (
            <button key={c.k} className="card" onClick={() => setTab(c.ir as any)}
              style={{ padding:'14px 16px', textAlign:'left', cursor:'pointer', color:'inherit', font:'inherit',
                border: sel ? '2px solid #6366f1' : undefined, opacity: sel || !parte ? 1 : .75 }}>
              <div style={{ fontSize:12.5, color:'var(--text-muted)' }}>{c.label}</div>
              <div style={{ fontSize:20, fontWeight:700, color: c.ruim && c.k==='dia' ? '#ef4444' : undefined }}>{c.val}</div>
              {c.sub && <div style={{ fontSize:11.5, color: c.ruim ? '#ef4444' : 'var(--text-muted)', marginTop:2 }}>{c.sub}</div>}
            </button>
          );
        })}
      </div>

      {/* Dia a dia: só quando há o Caixa do dia é que aparecem os dois botõezinhos */}
      {parte === 'dia' && visualNovo && <div style={{ display:'flex', gap:6, marginBottom:16, flexWrap:'wrap' }}>
        {[{k:'caixa', l:'Caixa do dia'}, {k:'lancamentos', l:'Todos os lançamentos'}].map(p =>
          <button key={p.k} className={tab===p.k ? 'btn btn-primary' : 'btn btn-secondary'}
            style={{ padding:'4px 12px', fontSize:12.5 }} onClick={() => setTab(p.k as any)}>{p.l}</button>)}
      </div>}
      {/* Partes guardadas em "Mais opções": um título e o jeito de voltar */}
      {!parte && <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:14 }}>
        <h3 style={{ fontSize:16, fontWeight:700, margin:0 }}>
          📂 Resumo por categoria</h3>
        <button className="btn btn-secondary" style={{ padding:'4px 12px', fontSize:12.5 }}
          onClick={() => setTab(visualNovo ? 'caixa' : 'lancamentos')}>✕ Fechar</button>
      </div>}

      {tab === 'caixa' && <CaixaDoDia onMudou={load} />}

      {/* ── LANÇAMENTOS ── */}
      {tab === 'lancamentos' && (<>
        {/* 14/12/2026: só a busca e as setas do mês à vista; tipo e situação ficam em "Filtros" */}
        <div style={{ display:'flex', gap:10, marginBottom:verFiltros ? 10 : 20, flexWrap:'wrap', alignItems:'center' }}>
          <div className="search-bar" style={{ flex:1, minWidth:200 }}>
            <Search size={15}/>
            <input className="form-input" placeholder="Buscar em todos os meses..." value={search} onChange={e=>setSearch(e.target.value)}/>
          </div>
          {!search.trim() && <div style={{ display:'flex', gap:6, alignItems:'center' }}>
            <button className="btn btn-secondary" style={{ padding:'6px 12px' }} onClick={() => mudarMes(-1)}>‹</button>
            <b style={{ minWidth:130, textAlign:'center', fontSize:14 }}>{nomeMesLanc}</b>
            <button className="btn btn-secondary" style={{ padding:'6px 12px' }} onClick={() => mudarMes(1)}>›</button>
          </div>}
          <button className="btn btn-secondary" onClick={() => setVerFiltros(!verFiltros)}>
            Filtros{typeFilter || statusFilter ? ' •' : ''} ▾</button>
        </div>
        {verFiltros && <div style={{ display:'flex', gap:10, marginBottom:20, flexWrap:'wrap' }}>
          <select className="form-input" style={{ width:170 }} value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}>
            <option value="">Entradas e saídas</option>
            <option value="receita">Só entradas</option>
            <option value="despesa">Só saídas</option>
          </select>
          <select className="form-input" style={{ width:170 }} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
            <option value="">Pagas e em aberto</option>
            <option value="pendente">Só em aberto</option>
            <option value="pago">Só pagas</option>
          </select>
        </div>}

        {loading ? <div className="empty-state"><p>Carregando...</p></div> :
         filtered.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><DollarSign size={40}/></div>
            <h3>Nenhum lançamento encontrado.</h3>
            <div style={{ display:'flex', gap:10, marginTop:8 }}>
              <button className="btn btn-primary" onClick={()=>openNew('receita')}><Plus size={15}/> Nova Receita</button>
              <button className="btn btn-secondary" onClick={()=>openNew('despesa')}><Plus size={15}/> Nova Despesa</button>
            </div>
          </div>
         ) : (
          <div className="card">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Descrição</th><th>Valor</th><th>Vencimento</th><th>Situação</th></tr>
                </thead>
                <tbody>{filtered.map(t => <TRow key={t.id} t={t}/>)}</tbody>
              </table>
            </div>
            <div style={{ padding:'10px 16px', fontSize:13, color:'var(--text-muted)', borderTop:'1px solid var(--border)',
              display:'flex', justifyContent:'space-between' }}>
              <span>{filtered.length} lançamento(s){vencidas > 0 && <span style={{color:'#f87171'}}> · ⚠️ {vencidas} vencido(s)</span>}</span>
              <span>
                Receitas: <strong style={{ color:'#22c55e' }}>{formatBRL(filtered.filter(t=>t.type==='receita').reduce((s,t)=>s+t.amount,0))}</strong>
                {' · '}
                Despesas: <strong style={{ color:'#f87171' }}>{formatBRL(filtered.filter(t=>t.type==='despesa').reduce((s,t)=>s+t.amount,0))}</strong>
              </span>
            </div>
          </div>
         )}
      </>)}

      {/* ── A RECEBER e A PAGAR (14/12/2026): uma lista só, sem tabela; o que falta resolver em cima,
           o resto em linhas fechadas que abrem ao tocar ── */}
      {(tab === 'receber' || tab === 'pagar') && (() => {
        const receber = tab === 'receber';
        const g = receber ? gReceber : gPagar;
        const LIMITE = 100;
        const dataBR = (iso: string) => iso.slice(8,10) + '/' + iso.slice(5,7);
        const dias = (iso: string) => Math.round((Date.parse(iso+'T12:00:00') - Date.parse(hoje+'T12:00:00')) / 864e5);
        const quando = (t: Transaction) => {
          if (t.status === 'pago') return (receber ? 'recebido em ' : 'pago em ') + dataBR(diaManaus(t.paid_at));
          const d = dias(t.due_date);
          if (d < 0) return `venceu ${dataBR(t.due_date)} · há ${-d} dia${d<-1?'s':''}`;
          if (d === 0) return 'vence hoje';
          if (d === 1) return 'vence amanhã';
          return `vence ${dataBR(t.due_date)}` + (d <= 7 ? ` · daqui a ${d} dias` : '');
        };
        const linha = (t: Transaction) => {
          const atrasada = t.status !== 'pago' && t.due_date < hoje;
          return (
            <div key={t.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:10,
              padding:'10px 0', borderTop:'1px solid var(--border)' }}>
              <div style={{ minWidth:0, cursor:'pointer' }} onClick={() => openEdit(t)} title="Ver ou mudar">
                <div style={{ fontWeight:600, fontSize:14 }}>{t.description}</div>
                <div style={{ fontSize:12.5, color: atrasada ? '#ef4444' : 'var(--text-muted)' }}>{quando(t)}</div>
              </div>
              <div style={{ display:'flex', gap:10, alignItems:'center', whiteSpace:'nowrap' }}>
                <b style={{ fontSize:14 }}>{formatBRL(t.amount)}</b>
                {t.status !== 'pago' && (t.crediario_parcela_id
                  ? <span style={{ fontSize:12, color:'var(--text-muted)' }}>baixa no Crediário</span>
                  : <button className="btn btn-secondary" style={{ padding:'4px 12px', fontSize:13 }} onClick={() => toggleStatus(t)}>
                      ✓ {receber ? 'Recebi' : 'Paguei'}</button>)}
              </div>
            </div>
          );
        };
        const secao = (chave: string, titulo: string, lista: Transaction[], abertoPadrao: boolean, vermelho = false) => {
          if (!lista.length) return null;
          const k = tab + ':' + chave;
          const aberto = abertos[k] ?? abertoPadrao;
          return (
            <div key={k}>
              <button onClick={() => setAbertos(a => ({ ...a, [k]: !aberto }))}
                style={{ width:'100%', display:'flex', justifyContent:'space-between', gap:8, background:'none', border:'none',
                  borderTop:'1px solid var(--border)', padding:'12px 0', cursor:'pointer', fontSize:13.5, fontWeight:600,
                  color: vermelho ? '#ef4444' : 'var(--text-muted)' }}>
                <span>{aberto ? '▾' : '▸'} {titulo} · {lista.length}</span><span>{formatBRL(soma(lista))}</span>
              </button>
              {aberto && lista.slice(0, LIMITE).map(linha)}
              {aberto && lista.length > LIMITE && <div style={{ fontSize:12.5, color:'var(--text-muted)', padding:'8px 0' }}>
                Mostrando {LIMITE} de {lista.length}. Os outros estão em Dia a dia → Todos os lançamentos.</div>}
            </div>
          );
        };
        return (
          <div>
            <div className="card" style={{ padding:'4px 18px 6px' }}>
              {loading ? <div style={{ padding:'14px 0', color:'var(--text-muted)' }}>Carregando...</div> : <>
                {secao('atrasadas', 'Atrasadas', g.atrasadas, g.atrasadas.length <= 10, true)}
                {secao('mes', receber ? `Para receber em ${nomeMesAtual}` : `Vencem em ${nomeMesAtual}`, g.mes, true)}
                {!g.atrasadas.length && !g.mes.length && <div style={{ padding:'14px 0', fontSize:14, color:'var(--text-muted)' }}>
                  {receber ? `Nada para receber até o fim de ${nomeMesAtual}.` : `Nenhuma conta para pagar até o fim de ${nomeMesAtual}. ✓`}</div>}
                {secao('depois', 'Próximos meses', g.depois, false)}
                {secao('pagas', receber ? `Já recebido em ${nomeMesAtual}` : `Já pagas em ${nomeMesAtual}`, g.pagas, false)}
              </>}
            </div>
            {!receber && ligado && <ContasFixas aoMudar={() => { if (tenantId) gerarContasFixas(tenantId).then(() => load()); }} />}
          </div>
        );
      })()}
      {extrato && <LerExtrato aoFechar={() => setExtrato(false)} aoLancar={load} />}
      {rapida && <DespesaRapida aoFechar={() => setRapida(false)} aoSalvar={() => { setRapida(false); load(); }} />}

      {/* ── RESUMO ── */}
      {tab === 'resumo' && (
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:20 }}>
          <div className="card" style={{ padding:24 }}>
            <h3 style={{ fontSize:15, fontWeight:700, marginBottom:20 }}>📊 Fluxo do Mês</h3>
            {[
              { label:'Total Receitas', val:receitasMes, color:'#22c55e', pct:100 },
              { label:'Total Despesas', val:despesasMes, color:'#f87171', pct:receitasMes>0?(despesasMes/receitasMes*100):0 },
            ].map(item => (
              <div key={item.label} style={{ marginBottom:16 }}>
                <div style={{ display:'flex', justifyContent:'space-between', marginBottom:6, fontSize:14 }}>
                  <span style={{ color:'var(--text-muted)' }}>{item.label}</span>
                  <strong style={{ color:item.color }}>{formatBRL(item.val)}</strong>
                </div>
                <div style={{ height:8, borderRadius:4, background:'rgba(255,255,255,.08)' }}>
                  <div style={{ height:'100%', borderRadius:4, width:Math.min(100,item.pct)+'%',
                    background:item.color, transition:'width .5s' }}/>
                </div>
              </div>
            ))}
            <div style={{ marginTop:20, padding:'14px 16px', borderRadius:10,
              background:saldoMes>=0?'rgba(34,197,94,.1)':'rgba(248,113,113,.1)',
              display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <span style={{ fontSize:14, fontWeight:600 }}>Saldo do Mês</span>
              <span style={{ fontSize:22, fontWeight:800, color:saldoMes>=0?'#22c55e':'#f87171' }}>
                {saldoMes>=0?'+':''}{formatBRL(saldoMes)}
              </span>
            </div>
          </div>

          <div className="card" style={{ padding:24 }}>
            <h3 style={{ fontSize:15, fontWeight:700, marginBottom:20 }}>📂 Por Categoria</h3>
            {resumoCats.length === 0 ? (
              <div style={{ textAlign:'center', padding:'32px 0', color:'var(--text-muted)', fontSize:14 }}>
                Nenhum lançamento pago no mês
              </div>
            ) : resumoCats.slice(0,10).map(([cat, vals]) => (
              <div key={cat} style={{ display:'flex', justifyContent:'space-between', alignItems:'center',
                padding:'8px 0', borderBottom:'1px solid var(--border)' }}>
                <span style={{ fontSize:13, fontWeight:500 }}>{cat}</span>
                <div style={{ display:'flex', gap:12 }}>
                  {vals.receita > 0 && <span style={{ fontSize:13, color:'#22c55e', fontWeight:600 }}>+{formatBRL(vals.receita)}</span>}
                  {vals.despesa > 0 && <span style={{ fontSize:13, color:'#f87171', fontWeight:600 }}>-{formatBRL(vals.despesa)}</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="modal-overlay">
          <div className="modal" style={{ maxWidth:500, width:'95%' }} onClick={e=>e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ color:editType==='receita'?'#22c55e':'#f87171' }}>
                {editType==='receita'?'📈':'📉'} {editing?'Editar':'Novo'} {editType==='receita'?'Receita':'Despesa'}
              </h2>
              <button onClick={()=>setShowModal(false)}><X size={18}/></button>
            </div>
            <form onSubmit={handleSave}>
              <div className="modal-body">
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14 }}>
                  <div style={{ gridColumn:'1/-1' }}>
                    <label className="form-label">Descrição *</label>
                    <input className="form-input" value={form.description} onChange={e=>set('description',e.target.value)} required/>
                  </div>
                  <div>
                    <label className="form-label">Categoria</label>
                    <select className="form-input" value={form.category} onChange={e=>set('category',e.target.value)}>
                      {(editType==='receita'?CATEGORIAS_RECEITA:[...CATEGORIAS_DESPESA, ...(ligado ? ['Empréstimo', RETIRADA] : []),
                        ...(form.category && !CATEGORIAS_DESPESA.includes(form.category) && !(ligado && ['Empréstimo', RETIRADA].includes(form.category)) ? [form.category] : [])]).map(c=><option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Valor (R$) *</label>
                    <input className="form-input" type="number" step="0.01" min="0"
                      value={form.amount||''} onChange={e=>set('amount',parseFloat(e.target.value)||0)} required/>
                  </div>
                  <div>
                    <label className="form-label">Data de Vencimento</label>
                    <input className="form-input" type="date" value={form.due_date} onChange={e=>set('due_date',e.target.value)}/>
                  </div>
                  <div>
                    <label className="form-label">Forma de Pagamento</label>
                    <select className="form-input" value={form.payment_method} onChange={e=>set('payment_method',e.target.value)}>
                      {PAGAMENTOS.map(p=><option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="form-label">Status</label>
                    <select className="form-input" value={form.status} onChange={e=>set('status',e.target.value)}>
                      <option value="pendente">Pendente</option>
                      <option value="pago">Pago</option>
                    </select>
                  </div>
                  <div style={{ gridColumn:'1/-1' }}>
                    <label className="form-label">Observações</label>
                    <textarea className="form-input" rows={2} value={form.notes} onChange={e=>set('notes',e.target.value)}/>
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                {/* 14/12/2026: o excluir saiu da lista e fica aqui dentro */}
                {editing && <button type="button" className="btn btn-secondary" style={{ marginRight:'auto', color:'#f87171' }}
                  onClick={async () => { const t = editing; await deleteTransaction(t); }}>🗑 Excluir</button>}
                <button type="button" className="btn btn-secondary" onClick={()=>setShowModal(false)}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={saving}
                  style={{ background:editType==='receita'?'linear-gradient(135deg,#22c55e,#16a34a)':'linear-gradient(135deg,#f87171,#dc2626)' }}>
                  <Save size={15}/> {saving?'Salvando...':'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
