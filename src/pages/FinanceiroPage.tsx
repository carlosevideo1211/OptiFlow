import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { useVisualNovo } from '../lib/visualNovo';
import CaixaDoDia from '../components/CaixaDoDia';
import { supabase } from '../lib/supabase';
import {
  TrendingUp, TrendingDown, DollarSign, Plus,
  Search, X, Save, Eye, Download, AlertTriangle,
  CheckCircle, Clock, BarChart3, ArrowDownCircle,
  ArrowUpCircle, Wallet, Calendar, Filter
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBRL } from '../types/index';
import { norm } from '../utils/normalize';
import { toLocalDateStr } from './crediario/crediarioTypes';
import { fetchAllRows } from '../lib/fetchAll';
import { AvisosPagar, ContasFixas, DespesaRapida, gerarContasFixas, useDespesasNovo } from './financeiro/DespesasNovo';
import { avisosPagar, lerValor, RETIRADA } from './financeiro/despesas';
import { ResultadoMes } from './financeiro/ResultadoTela';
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
  const [tab, setTab]             = useState<'caixa'|'lancamentos'|'receber'|'pagar'|'fluxo'|'resumo'|'resultado'>('lancamentos');
  // Visual novo: o Financeiro abre no Caixa do dia (Fase 5, 26/10/2026).
  useEffect(() => { if (visualNovo) setTab(t => t === 'lancamentos' ? 'caixa' : t); }, [visualNovo]);
  // vindo do Início ("❤️ Saúde da empresa"): abre direto no Resultado
  useEffect(() => { if (new URLSearchParams(window.location.search).get('aba') === 'resultado') setTab('resultado'); }, []);
  const [typeFilter, setTypeFilter]   = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch]       = useState('');
  const [dateFrom, setDateFrom]   = useState(toLocalDateStr().slice(0,8)+'01');
  const [dateTo, setDateTo]       = useState(toLocalDateStr());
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
  const receitasMes  = transactions.filter(t => t.type==='receita' && t.status==='pago' && t.paid_at?.startsWith(mesAtual)).reduce((s,t)=>s+t.amount,0);
  // Retirada do dono não é despesa da loja (fica à parte)
  const despesasMes  = transactions.filter(t => t.type==='despesa' && t.status==='pago' && t.paid_at?.startsWith(mesAtual) && t.category!==RETIRADA).reduce((s,t)=>s+t.amount,0);
  const retiradasMes = transactions.filter(t => t.type==='despesa' && t.status==='pago' && t.paid_at?.startsWith(mesAtual) && t.category===RETIRADA).reduce((s,t)=>s+t.amount,0);
  const avisos = avisosPagar(transactions, hoje);
  const saldoMes     = receitasMes - despesasMes - retiradasMes;   // o dinheiro que sobrou (a retirada também saiu do caixa)
  const totalReceber = transactions.filter(t => t.type==='receita' && t.status==='pendente').reduce((s,t)=>s+t.amount,0);
  const totalPagar   = transactions.filter(t => t.type==='despesa' && t.status==='pendente').reduce((s,t)=>s+t.amount,0);
  const vencidas     = transactions.filter(t => t.status==='pendente' && t.due_date < hoje).length;

  const filtered = useMemo(() => {
    let list = transactions;
    if (typeFilter)   list = list.filter(t => t.type === typeFilter);
    if (statusFilter) list = list.filter(t => t.status === statusFilter);
    if (search.trim()) {
      const s = norm(search);
      list = list.filter(t => norm(t.description).includes(s) || norm(t.category).includes(s));
    }
    if (dateFrom) list = list.filter(t => t.due_date >= dateFrom);
    if (dateTo)   list = list.filter(t => t.due_date <= dateTo);
    return list;
  }, [transactions, typeFilter, statusFilter, search, dateFrom, dateTo]);

  // Contas a receber
  const contasReceber = useMemo(() =>
    transactions.filter(t => t.type==='receita' && t.status==='pendente')
      .sort((a,b) => a.due_date.localeCompare(b.due_date)),
    [transactions]);

  // Contas a pagar
  const contasPagar = useMemo(() =>
    transactions.filter(t => t.type==='despesa' && t.status==='pendente')
      .sort((a,b) => a.due_date.localeCompare(b.due_date)),
    [transactions]);

  // Fluxo de caixa — agrupa por dia
  const fluxoCaixa = useMemo(() => {
    const dias: Record<string, { receitas: number; despesas: number; saldo: number; items: Transaction[] }> = {};
    transactions.filter(t => t.status==='pago' && t.paid_at).forEach(t => {
      const dia = t.paid_at!.slice(0,10);
      if (!dias[dia]) dias[dia] = { receitas:0, despesas:0, saldo:0, items:[] };
      if (t.type==='receita') dias[dia].receitas += t.amount;
      else dias[dia].despesas += t.amount;
      dias[dia].items.push(t);
    });
    Object.values(dias).forEach(d => d.saldo = d.receitas - d.despesas);
    return Object.entries(dias).sort((a,b) => b[0].localeCompare(a[0]));
  }, [transactions]);

  // Resumo por categoria
  const resumoCats = useMemo(() => {
    const cats: Record<string, { receita: number; despesa: number }> = {};
    transactions.filter(t=>t.status==='pago'&&t.paid_at?.startsWith(mesAtual)).forEach(t => {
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
    if (!confirm('Excluir lançamento "'+t.description+'"?' + (t.conta_fixa_id ? '\n\nÉ de uma conta fixa: ela volta a aparecer. Se não vai mais pagar, pause a conta em Contas a Pagar → Contas fixas.' : ''))) return;
    const { error } = await supabase.from('financial_transactions').delete().eq('id', t.id).eq('tenant_id', tenantId);
    if (error) { toast.error('Erro ao excluir: ' + error.message); return; }
    toast.success('Excluído'); load();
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
          background: isPago?'rgba(34,197,94,.15)':isVencida?'rgba(248,113,113,.15)':'rgba(245,158,11,.15)',
          color: isPago?'#22c55e':isVencida?'#f87171':'#f59e0b' }}>
        {isPago ? <CheckCircle size={12}/> : isVencida ? <AlertTriangle size={12}/> : <Clock size={12}/>}
        {isPago ? 'Pago' : isVencida ? 'Vencida' : 'Pendente'}
      </button>
    );
  };

  const TRow = ({ t }: { t: Transaction }) => {
    const isReceita = t.type==='receita';
    const isVencida = t.status!=='pago' && t.due_date < hoje;
    return (
      <tr key={t.id}>
        <td>
          <span style={{ display:'inline-flex', alignItems:'center', gap:5, fontSize:12,
            fontWeight:600, padding:'3px 10px', borderRadius:20,
            background: isReceita?'rgba(34,197,94,.12)':'rgba(248,113,113,.12)',
            color: isReceita?'#22c55e':'#f87171' }}>
            {isReceita ? <TrendingUp size={12}/> : <TrendingDown size={12}/>}
            {isReceita ? 'Receita' : 'Despesa'}
          </span>
        </td>
        <td style={{ fontWeight:500 }}>
          {t.description}
          {t.origin && t.origin !== 'manual' && (
            <span style={{ fontSize:10, marginLeft:6, padding:'2px 6px', borderRadius:8,
              background:'rgba(99,102,241,.15)', color:'#6366f1' }}>
              {t.origin}
            </span>
          )}
        </td>
        <td><span style={{ fontSize:12, padding:'2px 8px', borderRadius:12,
          background:'rgba(99,102,241,.12)', color:'#6366f1' }}>{t.category}</span></td>
        <td style={{ fontWeight:700, color: isReceita?'#22c55e':'#f87171' }}>
          {isReceita?'+':'-'}{formatBRL(t.amount)}
        </td>
        <td style={{ fontSize:13, color: isVencida?'#f87171':'var(--text)' }}>
          {isVencida && '⚠️ '}
          {new Date(t.due_date+'T00:00:00').toLocaleDateString('pt-BR')}
        </td>
        <td><StatusBadge t={t} /></td>
        <td>
          <div style={{ display:'flex', gap:5 }}>
            <IconBtn onClick={()=>openEdit(t)} title="Editar" color="#6366f1"><Eye size={14}/></IconBtn>
            <IconBtn onClick={()=>deleteTransaction(t)} title="Excluir" color="#f87171"><X size={14}/></IconBtn>
          </div>
        </td>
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

      {/* Quadros: só os que ajudam a decidir; cor só quando é problema */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(170px,1fr))', gap:12, marginBottom:20 }}>
        {[
          { val:formatBRL(saldoMes), label:'Saldo do mês', sub:`entrou ${formatBRL(receitasMes)} · saiu ${formatBRL(despesasMes)}`, ruim:saldoMes<0 },
          { val:formatBRL(totalReceber), label:'A receber', sub:'', ruim:false },
          { val:formatBRL(totalPagar), label:'A pagar', ruim:ligado && avisos.atrasadas.length>0,
            sub: ligado ? `esta semana ${formatBRL(avisos.valorSemana)}${avisos.atrasadas.length?` · ${avisos.atrasadas.length} atrasada${avisos.atrasadas.length>1?'s':''}`:''}` : '' },
          ...(ligado ? [{ val:formatBRL(retiradasMes), label:'Retiradas do mês (você)', sub:'', ruim:false }] : []),
        ].map((c,i) => (
          <div key={i} className="card" style={{ padding:'14px 16px', borderTop: c.ruim ? '3px solid #ef4444' : undefined }}>
            <div style={{ fontSize:12.5, color:'var(--text-muted)' }}>{c.label}</div>
            <div style={{ fontSize:18, fontWeight:700, color: c.ruim ? '#ef4444' : undefined }}>{c.val}</div>
            {c.sub && <div style={{ fontSize:11.5, color: c.ruim ? '#ef4444' : 'var(--text-muted)', marginTop:2 }}>{c.sub}</div>}
          </div>
        ))}
      </div>

      {/* 4 abas; dentro de cada uma, as partes em botõezinhos */}
      {(() => {
        const grupos = [
          { k:'dia', l:'🧾 Dia a dia', partes:[...(visualNovo ? [{k:'caixa', l:'Caixa do dia'}] : []), {k:'lancamentos', l:'Lançamentos'}] },
          { k:'rp', l:'📤 Receber e pagar', partes:[{k:'receber', l:'A receber'}, {k:'pagar', l:'A pagar'}] },
          { k:'fluxo', l:'💰 Fluxo de caixa', partes:[{k:'fluxo', l:'Fluxo de caixa'}] },
          { k:'res', l:'📊 Resultado', partes:[...(dono && ligado ? [{k:'resultado', l:'Resultado do mês'}] : []), {k:'resumo', l:'Resumo'}] },
        ];
        const atual = grupos.find(g => g.partes.some(p => p.k === tab)) || grupos[0];
        return <>
          <div style={{ display:'flex', gap:4, marginBottom:12, borderBottom:'1px solid var(--border)', flexWrap:'wrap' }}>
            {grupos.map(g => (
              <button key={g.k} onClick={() => setTab(g.partes[0].k as any)}
                style={{ padding:'10px 18px', background:'none', border:'none', cursor:'pointer', fontSize:13, fontWeight:600,
                  color: atual.k===g.k ? '#6366f1' : 'var(--text-muted)',
                  borderBottom: atual.k===g.k ? '2px solid #6366f1' : '2px solid transparent', whiteSpace:'nowrap' }}>
                {g.l}
              </button>
            ))}
          </div>
          {atual.partes.length > 1 && <div style={{ display:'flex', gap:6, marginBottom:16, flexWrap:'wrap' }}>
            {atual.partes.map(p => <button key={p.k} className={tab===p.k ? 'btn btn-primary' : 'btn btn-secondary'}
              style={{ padding:'4px 12px', fontSize:12.5 }} onClick={() => setTab(p.k as any)}>{p.l}</button>)}
          </div>}
        </>;
      })()}

      {tab === 'caixa' && <CaixaDoDia onMudou={load} />}

      {/* ── LANÇAMENTOS ── */}
      {tab === 'lancamentos' && (<>
        <div style={{ display:'flex', gap:10, marginBottom:20, flexWrap:'wrap' }}>
          <div className="search-bar" style={{ flex:1, minWidth:200 }}>
            <Search size={15}/>
            <input className="form-input" placeholder="Buscar descrição ou categoria..." value={search} onChange={e=>setSearch(e.target.value)}/>
          </div>
          <select className="form-input" style={{ width:150 }} value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}>
            <option value="">Todos os Tipos</option>
            <option value="receita">✅ Receitas</option>
            <option value="despesa">❌ Despesas</option>
          </select>
          <select className="form-input" style={{ width:150 }} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
            <option value="">Todos Status</option>
            <option value="pendente">⏳ Pendente</option>
            <option value="pago">✅ Pago</option>
          </select>
          <input className="form-input" type="date" style={{ width:145 }} value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/>
          <input className="form-input" type="date" style={{ width:145 }} value={dateTo} onChange={e=>setDateTo(e.target.value)}/>
        </div>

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
                  <tr><th>Tipo</th><th>Descrição</th><th>Categoria</th><th>Valor</th><th>Vencimento</th><th>Status</th><th>Ações</th></tr>
                </thead>
                <tbody>{filtered.map(t => <TRow key={t.id} t={t}/>)}</tbody>
              </table>
            </div>
            <div style={{ padding:'10px 16px', fontSize:13, color:'var(--text-muted)', borderTop:'1px solid var(--border)',
              display:'flex', justifyContent:'space-between' }}>
              <span>{filtered.length} lançamento(s) · {vencidas > 0 && <span style={{color:'#f87171'}}>⚠️ {vencidas} vencido(s)</span>}</span>
              <span>
                Receitas: <strong style={{ color:'#22c55e' }}>{formatBRL(filtered.filter(t=>t.type==='receita').reduce((s,t)=>s+t.amount,0))}</strong>
                {' · '}
                Despesas: <strong style={{ color:'#f87171' }}>{formatBRL(filtered.filter(t=>t.type==='despesa').reduce((s,t)=>s+t.amount,0))}</strong>
              </span>
            </div>
          </div>
         )}
      </>)}

      {/* ── CONTAS A RECEBER ── */}
      {tab === 'receber' && (
        <div>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
            <div style={{ fontSize:14, color:'var(--text-muted)' }}>
              {contasReceber.length} conta(s) pendente(s) · Total: <strong style={{color:'#22c55e'}}>{formatBRL(totalReceber)}</strong>
            </div>
            <button className="btn btn-primary" onClick={()=>openNew('receita')}><Plus size={15}/> Nova Receita</button>
          </div>
          {contasReceber.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon"><ArrowDownCircle size={40}/></div>
              <h3>Nenhuma conta a receber.</h3>
            </div>
          ) : (
            <div className="card">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Descrição</th><th>Categoria</th><th>Valor</th><th>Vencimento</th><th>Origem</th><th>Ações</th></tr>
                  </thead>
                  <tbody>
                    {contasReceber.map(t => {
                      const isVencida = t.due_date < hoje;
                      return (
                        <tr key={t.id}>
                          <td style={{ fontWeight:500 }}>{t.description}</td>
                          <td><span style={{ fontSize:12, padding:'2px 8px', borderRadius:12, background:'rgba(34,197,94,.12)', color:'#22c55e' }}>{t.category}</span></td>
                          <td style={{ fontWeight:700, color:'#22c55e' }}>+{formatBRL(t.amount)}</td>
                          <td style={{ fontSize:13, color:isVencida?'#f87171':'var(--text)' }}>
                            {isVencida && '⚠️ '}{new Date(t.due_date+'T00:00:00').toLocaleDateString('pt-BR')}
                          </td>
                          <td>
                            {t.origin && t.origin !== 'manual' ? (
                              <span style={{ fontSize:11, padding:'2px 8px', borderRadius:8, background:'rgba(99,102,241,.15)', color:'#6366f1' }}>{t.origin}</span>
                            ) : <span style={{ fontSize:11, color:'var(--text-muted)' }}>Manual</span>}
                          </td>
                          <td>
                            <div style={{ display:'flex', gap:5 }}>
                              <button onClick={()=>toggleStatus(t)}
                                style={{ fontSize:12, padding:'4px 12px', borderRadius:20, border:'none', cursor:'pointer',
                                  background:'rgba(34,197,94,.15)', color:'#22c55e', fontWeight:600, display:'flex', alignItems:'center', gap:4 }}>
                                <CheckCircle size={12}/> Recebido
                              </button>
                              <IconBtn onClick={()=>deleteTransaction(t)} title="Excluir" color="#f87171"><X size={14}/></IconBtn>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── CONTAS A PAGAR ── */}
      {tab === 'pagar' && (
        <div>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
            <div style={{ fontSize:14, color:'var(--text-muted)' }}>
              {contasPagar.length} conta(s) pendente(s) · Total: <strong style={{color:'#f87171'}}>{formatBRL(totalPagar)}</strong>
            </div>
            <button className="btn btn-secondary" style={{ color:'#f87171', borderColor:'rgba(248,113,113,.3)' }}
              onClick={()=>ligado ? setRapida(true) : openNew('despesa')}><Plus size={15}/> Nova Despesa</button>
          </div>
          {ligado && <AvisosPagar lancs={transactions} />}
          {contasPagar.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon"><ArrowUpCircle size={40}/></div>
              <h3>Nenhuma conta a pagar.</h3>
            </div>
          ) : (
            <div className="card">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Descrição</th><th>Categoria</th><th>Valor</th><th>Vencimento</th><th>Origem</th><th>Ações</th></tr>
                  </thead>
                  <tbody>
                    {contasPagar.map(t => {
                      const isVencida = t.due_date < hoje;
                      return (
                        <tr key={t.id}>
                          <td style={{ fontWeight:500 }}>{t.description}</td>
                          <td><span style={{ fontSize:12, padding:'2px 8px', borderRadius:12, background:'rgba(248,113,113,.12)', color:'#f87171' }}>{t.category}</span></td>
                          <td style={{ fontWeight:700, color:'#f87171' }}>-{formatBRL(t.amount)}</td>
                          <td style={{ fontSize:13, color:isVencida?'#f87171':'var(--text)' }}>
                            {isVencida && '⚠️ '}{new Date(t.due_date+'T00:00:00').toLocaleDateString('pt-BR')}
                          </td>
                          <td>
                            {t.origin && t.origin !== 'manual' ? (
                              <span style={{ fontSize:11, padding:'2px 8px', borderRadius:8, background:'rgba(99,102,241,.15)', color:'#6366f1' }}>{t.origin}</span>
                            ) : <span style={{ fontSize:11, color:'var(--text-muted)' }}>Manual</span>}
                          </td>
                          <td>
                            <div style={{ display:'flex', gap:5 }}>
                              <button onClick={()=>toggleStatus(t)}
                                style={{ fontSize:12, padding:'4px 12px', borderRadius:20, border:'none', cursor:'pointer',
                                  background:'rgba(34,197,94,.15)', color:'#22c55e', fontWeight:600, display:'flex', alignItems:'center', gap:4 }}>
                                <CheckCircle size={12}/> Pago
                              </button>
                              <IconBtn onClick={()=>openEdit(t)} title="Editar" color="#6366f1"><Eye size={14}/></IconBtn>
                              <IconBtn onClick={()=>deleteTransaction(t)} title="Excluir" color="#f87171"><X size={14}/></IconBtn>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {ligado && <ContasFixas aoMudar={() => { if (tenantId) gerarContasFixas(tenantId).then(() => load()); }} />}
        </div>
      )}
      {extrato && <LerExtrato aoFechar={() => setExtrato(false)} aoLancar={load} />}
      {rapida && <DespesaRapida aoFechar={() => setRapida(false)} aoSalvar={() => { setRapida(false); load(); }} />}

      {/* ── FLUXO DE CAIXA ── */}
      {tab === 'fluxo' && (
        <div>
          {fluxoCaixa.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon"><Wallet size={40}/></div>
              <h3>Nenhum lançamento pago ainda.</h3>
              <p style={{ color:'var(--text-muted)', fontSize:14 }}>Os lançamentos marcados como pagos aparecerão aqui.</p>
            </div>
          ) : (
            <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
              {/* Saldo acumulado */}
              {(() => {
                const totalR = fluxoCaixa.reduce((s,[,d])=>s+d.receitas,0);
                const totalD = fluxoCaixa.reduce((s,[,d])=>s+d.despesas,0);
                const saldoTotal = totalR - totalD;
                return (
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:14, marginBottom:8 }}>
                    {[
                      { label:'Total Entradas', val:totalR, color:'#22c55e' },
                      { label:'Total Saídas', val:totalD, color:'#f87171' },
                      { label:'Saldo Acumulado', val:saldoTotal, color:saldoTotal>=0?'#6366f1':'#f87171' },
                    ].map(s => (
                      <div key={s.label} className="card" style={{ padding:16, borderTop:'3px solid '+s.color }}>
                        <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:4 }}>{s.label}</div>
                        <div style={{ fontSize:18, fontWeight:700, color:s.color }}>{formatBRL(s.val)}</div>
                      </div>
                    ))}
                  </div>
                );
              })()}

              {fluxoCaixa.map(([dia, dados]) => (
                <div key={dia} className="card" style={{ overflow:'hidden' }}>
                  <div style={{ padding:'12px 16px', display:'flex', justifyContent:'space-between', alignItems:'center',
                    borderBottom:'1px solid var(--border)', background:'rgba(255,255,255,.03)' }}>
                    <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                      <Calendar size={16} style={{ color:'#6366f1' }}/>
                      <strong style={{ fontSize:14 }}>
                        {new Date(dia+'T00:00:00').toLocaleDateString('pt-BR', { weekday:'long', day:'2-digit', month:'long' })}
                      </strong>
                    </div>
                    <div style={{ display:'flex', gap:16, fontSize:13 }}>
                      {dados.receitas > 0 && <span style={{ color:'#22c55e', fontWeight:600 }}>+{formatBRL(dados.receitas)}</span>}
                      {dados.despesas > 0 && <span style={{ color:'#f87171', fontWeight:600 }}>-{formatBRL(dados.despesas)}</span>}
                      <span style={{ color:dados.saldo>=0?'#6366f1':'#f87171', fontWeight:700 }}>
                        Saldo: {dados.saldo>=0?'+':''}{formatBRL(dados.saldo)}
                      </span>
                    </div>
                  </div>
                  <div style={{ padding:'8px 0' }}>
                    {dados.items.map(t => (
                      <div key={t.id} style={{ padding:'8px 16px', display:'flex', justifyContent:'space-between',
                        alignItems:'center', borderBottom:'1px solid rgba(255,255,255,.04)', fontSize:13 }}>
                        <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                          {t.type==='receita'
                            ? <TrendingUp size={14} style={{ color:'#22c55e' }}/>
                            : <TrendingDown size={14} style={{ color:'#f87171' }}/>}
                          <span>{t.description}</span>
                          <span style={{ fontSize:11, padding:'1px 7px', borderRadius:8,
                            background:'rgba(99,102,241,.12)', color:'#6366f1' }}>{t.category}</span>
                        </div>
                        <span style={{ fontWeight:700, color:t.type==='receita'?'#22c55e':'#f87171' }}>
                          {t.type==='receita'?'+':'-'}{formatBRL(t.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'resultado' && dono && ligado && <ResultadoMes />}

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
