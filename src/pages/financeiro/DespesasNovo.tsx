// Despesa rápida, contas fixas e avisos do Contas a Pagar (Etapa 3 do cronograma estoque e financeiro no OptiFlow,
// 03/12/2026, ficha aprovada pelo Carlos). Só para o dono e só nas lojas com store_settings.despesas_novo. Regras em ./despesas.ts.
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { toLocalDateStr } from '../crediario/crediarioTypes';
import { avisosPagar, CATEGORIAS_RAPIDAS, contasFixasQueFaltam, lerValor, montarDespesa, RETIRADA, type Fixa, type Lanc } from './despesas';

const R$ = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (iso: string) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
const ICONE: Record<string, string> = { Fornecedor: '📦', Aluguel: '🏠', 'Salário': '👥', 'Água/Luz': '💡', Internet: '🌐',
  Impostos: '🧾', 'Empréstimo': '🏦', [RETIRADA]: '👤', Outros: '•' };

/** A parte nova do Financeiro está ligada? (loja com despesas_novo e quem está usando é o dono) */
export function useDespesasNovo() {
  const { tenantId, user } = useAuth() as any;
  const dono = ['master', 'system_admin'].includes(user?.role);
  const [ligado, setLigado] = useState(false);
  useEffect(() => { if (!tenantId || !dono) return; (async () => {
    const { data } = await supabase.from('store_settings').select('despesas_novo').eq('tenant_id', tenantId).maybeSingle();
    setLigado(!!(data as any)?.despesas_novo);
  })(); }, [tenantId, dono]);
  return { dono, ligado: dono && ligado };
}

/** Cria as contas a pagar do mês das contas fixas que ainda não existem. Devolve quantas criou. */
export async function gerarContasFixas(tenantId: string) {
  const { data, error } = await supabase.from('contas_fixas').select('*').eq('tenant_id', tenantId);
  if (error || !data?.length) return 0;
  const { data: ja } = await supabase.from('financial_transactions').select('conta_fixa_id, conta_fixa_mes')
    .eq('tenant_id', tenantId).not('conta_fixa_id', 'is', null).gte('conta_fixa_mes', toLocalDateStr().slice(0, 7));
  const faltam = contasFixasQueFaltam(data.map((f: any) => ({ ...f, valor: Number(f.valor) })) as Fixa[], (ja || []) as Lanc[], toLocalDateStr());
  if (!faltam.length) return 0;
  const { error: e2 } = await supabase.from('financial_transactions').upsert(faltam.map(x => ({ ...x, tenant_id: tenantId, type: 'despesa',
    status: 'pendente', payment_method: 'pix', origin: 'conta fixa', notes: '' })), { onConflict: 'conta_fixa_id,conta_fixa_mes', ignoreDuplicates: true });
  return e2 ? 0 : faltam.length;
}

// ------- ➖ Despesa rápida -------
export function DespesaRapida({ aoFechar, aoSalvar }: { aoFechar: () => void; aoSalvar: () => void }) {
  const { tenantId } = useAuth();
  const hoje = toLocalDateStr();
  const [valor, setValor] = useState('');
  const [categoria, setCategoria] = useState('');
  const [descricao, setDescricao] = useState('');
  const [pagoHoje, setPagoHoje] = useState(true);
  const [vence, setVence] = useState(hoje);
  const [vezes, setVezes] = useState(1);
  const [salvando, setSalvando] = useState(false);
  const v = lerValor(valor);
  const contas = v && categoria ? montarDespesa({ valor: v, vezes, categoria, descricao, pagoHoje, vence, hoje }) : [];
  const salvar = async () => {
    if (!v) { toast.error('Digite o valor'); return; }
    if (!categoria) { toast.error('Escolha o que é'); return; }
    setSalvando(true);
    const agora = new Date().toISOString();
    const { error } = await supabase.from('financial_transactions').insert(contas.map(c => ({ tenant_id: tenantId, type: 'despesa',
      category: c.category, description: c.description, amount: c.amount, due_date: c.due_date, status: c.status,
      paid_at: c.pago ? agora : null, payment_method: 'pix', origin: 'manual', notes: '' })));
    setSalvando(false);
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    toast.success(contas.length > 1 ? `${contas.length} contas criadas ✓` : pagoHoje ? 'Despesa anotada ✓' : 'Conta a pagar criada ✓');
    aoSalvar();
  };
  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 460, width: '95%' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header"><h2 className="modal-title" style={{ color: '#f87171' }}>➖ Despesa</h2>
          <button onClick={aoFechar}>✕</button></div>
        <div className="modal-body">
          <label className="form-label">Quanto foi? (R$)</label>
          <input className="form-input" inputMode="decimal" autoFocus value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00"
            style={{ fontSize: 20, fontWeight: 700 }} />
          <label className="form-label" style={{ marginTop: 12 }}>O que é?</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {CATEGORIAS_RAPIDAS.map(c => <button key={c} type="button" onClick={() => setCategoria(c)}
              className={categoria === c ? 'btn btn-primary' : 'btn btn-secondary'} style={{ padding: '6px 10px', fontSize: 13 }}>{ICONE[c]} {c}</button>)}
          </div>
          {categoria === RETIRADA && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
            Dinheiro que você tira para você. Não conta como despesa da loja.</div>}
          <input className="form-input" style={{ marginTop: 10 }} value={descricao} onChange={e => setDescricao(e.target.value)}
            placeholder="Detalhe (opcional): ex. Fornecedor de armações" />
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className={pagoHoje ? 'btn btn-primary' : 'btn btn-secondary'} onClick={() => setPagoHoje(true)}>✅ Paguei hoje</button>
            <button type="button" className={!pagoHoje ? 'btn btn-primary' : 'btn btn-secondary'} onClick={() => setPagoHoje(false)}>📅 Vai vencer</button>
            {!pagoHoje && <input className="form-input" type="date" value={vence} onChange={e => setVence(e.target.value)} style={{ width: 160 }} />}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center', fontSize: 13.5 }}>
            Em quantas vezes? <select className="form-input" style={{ width: 90 }} value={vezes} onChange={e => setVezes(+e.target.value)}>
              {Array.from({ length: 24 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n === 1 ? 'à vista' : n + 'x'}</option>)}</select>
          </div>
          {contas.length > 1 && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 8 }}>
            {contas.length}x de {R$(contas[0].amount)}: {contas.map(c => `${dataBR(c.due_date)}${c.pago ? ' (paga)' : ''}`).join(' · ')}</div>}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={aoFechar}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={salvando} onClick={salvar}
            style={{ background: 'linear-gradient(135deg,#f87171,#dc2626)' }}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </div>
    </div>
  );
}

// ------- Avisos no alto do Contas a Pagar -------
export function AvisosPagar({ lancs }: { lancs: Lanc[] }) {
  const a = avisosPagar(lancs, toLocalDateStr());
  if (!a.atrasadas.length && !a.semana.length) return <div className="card" style={{ padding: 12, marginBottom: 12, fontSize: 13.5 }}>
    🟢 Nenhuma conta atrasada nem vencendo nesta semana.</div>;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 10, marginBottom: 12 }}>
      {a.atrasadas.length > 0 && <div className="card" style={{ padding: 12, borderLeft: '4px solid #ef4444' }}>
        <b style={{ color: '#ef4444' }}>⚠️ {a.atrasadas.length} conta{a.atrasadas.length > 1 ? 's' : ''} atrasada{a.atrasadas.length > 1 ? 's' : ''}: {R$(a.valorAtrasadas)}</b>
        <div style={{ fontSize: 12.5, marginTop: 4 }}>{a.atrasadas.slice(0, 5).map(l => `${l.description} (${dataBR(l.due_date)})`).join(' · ')}</div></div>}
      {a.semana.length > 0 && <div className="card" style={{ padding: 12, borderLeft: '4px solid #f59e0b' }}>
        <b style={{ color: '#d97706' }}>📅 Vence esta semana: {R$(a.valorSemana)}</b>
        <div style={{ fontSize: 12.5, marginTop: 4 }}>{a.semana.slice(0, 6).map(l => `${a.logo.includes(l) ? '🔔 ' : ''}${l.description} (${dataBR(l.due_date)})`).join(' · ')}</div></div>}
    </div>
  );
}

// ------- 📌 Contas fixas -------
// 14/12/2026 (pedido do Carlos): fica guardada numa linha que abre ao tocar; cada conta tem Alterar e Excluir.
// "Pausar" foi para dentro do Alterar (marcar "Pausada").
type FormFixa = { id?: string; nome: string; valor: string; dia: string; categoria: string; temFim: boolean; fim: string; pausada: boolean };
export function ContasFixas({ aoMudar }: { aoMudar: () => void }) {
  const { tenantId } = useAuth();
  const [fixas, setFixas] = useState<Fixa[] | null>(null);
  const [form, setForm] = useState<FormFixa | null>(null);
  const [versao, setVersao] = useState(0);
  const [aberto, setAberto] = useState(false);
  useEffect(() => { if (!tenantId) return; (async () => {
    const { data } = await supabase.from('contas_fixas').select('*').eq('tenant_id', tenantId).order('dia');
    setFixas((data || []).map((f: any) => ({ ...f, valor: Number(f.valor) })));
  })(); }, [tenantId, versao]);
  const mes = toLocalDateStr().slice(0, 7);
  const novo = () => setForm({ nome: '', valor: '', dia: '10', categoria: 'Aluguel', temFim: false, fim: '', pausada: false });
  const editar = (f: Fixa) => setForm({ id: f.id, nome: f.nome, valor: String(f.valor).replace('.', ','), dia: String(f.dia),
    categoria: f.categoria, temFim: !!f.fim, fim: f.fim || '', pausada: !f.ativo });
  const salvar = async () => {
    if (!form) return;
    const valor = lerValor(form.valor), dia = parseInt(form.dia, 10);
    if (!form.nome.trim()) { toast.error('Dê um nome à conta'); return; }
    if (!valor) { toast.error('Digite o valor'); return; }
    if (!(dia >= 1 && dia <= 31)) { toast.error('Dia de 1 a 31'); return; }
    if (form.temFim && !/^\d{4}-\d{2}$/.test(form.fim)) { toast.error('Escolha o último mês'); return; }
    const dados = { nome: form.nome.trim().slice(0, 80), valor, dia, categoria: form.categoria, fim: form.temFim ? form.fim : null,
      ativo: !form.pausada };
    const { error } = form.id
      ? await supabase.from('contas_fixas').update(dados).eq('id', form.id).eq('tenant_id', tenantId)
      : await supabase.from('contas_fixas').insert({ ...dados, tenant_id: tenantId, inicio: mes });
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    toast.success(form.id ? 'Conta fixa atualizada ✓' : 'Conta fixa cadastrada ✓'); setForm(null); setVersao(v => v + 1); aoMudar();
  };
  // Excluir: some a conta fixa e a conta deste mês que ainda está em aberto; o que já foi pago continua anotado
  // (financial_transactions.conta_fixa_id não tem chave estrangeira, então nada mais é apagado junto).
  const excluir = async (f: Fixa) => {
    if (!window.confirm(`Excluir a conta fixa "${f.nome}"?\n\nEla não aparece mais nos próximos meses e a conta dela que ainda está em aberto também sai. O que você já pagou continua anotado.`)) return;
    const { error: e1 } = await supabase.from('financial_transactions').delete()
      .eq('tenant_id', tenantId).eq('conta_fixa_id', f.id).eq('status', 'pendente');
    if (e1) { toast.error('Não excluiu: ' + e1.message); return; }
    const { error } = await supabase.from('contas_fixas').delete().eq('id', f.id).eq('tenant_id', tenantId);
    if (error) { toast.error('Não excluiu: ' + error.message); return; }
    toast.success('Conta fixa excluída'); if (form?.id === f.id) setForm(null); setVersao(v => v + 1); aoMudar();
  };
  if (!fixas) return null;
  const total = fixas.filter(f => f.ativo && (!f.fim || f.fim >= mes)).reduce((t, f) => t + f.valor, 0);
  const ativas = fixas.filter(f => f.ativo).length;
  if (!aberto) return (
    <button className="card" onClick={() => setAberto(true)} style={{ width: '100%', padding: '12px 18px', marginTop: 12, display: 'flex',
      justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', color: 'inherit', font: 'inherit', textAlign: 'left' }}>
      <span style={{ fontSize: 14 }}>📌 <b>Contas fixas</b> <span style={{ color: 'var(--text-muted)' }}>· {ativas} · {R$(total)} por mês</span></span>
      <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Ver e mudar ›</span>
    </button>
  );
  return (
    <div className="card" style={{ padding: 14, marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ cursor: 'pointer' }} onClick={() => { setAberto(false); setForm(null); }}>
          ▾ <b>📌 Contas fixas</b> <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>· {R$(total)} por mês</span></div>
        <button className="btn btn-secondary" onClick={novo}>+ Conta fixa</button>
      </div>
      {form && <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12, marginTop: 10 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 8 }}>
          <label className="form-label" style={{ gridColumn: '1/-1' }}>Nome<input className="form-input" value={form.nome} autoFocus
            onChange={e => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Aluguel da loja" /></label>
          <label className="form-label">Valor (R$)<input className="form-input" inputMode="decimal" value={form.valor} onChange={e => setForm({ ...form, valor: e.target.value })} /></label>
          <label className="form-label">Vence todo dia<input className="form-input" inputMode="numeric" value={form.dia} onChange={e => setForm({ ...form, dia: e.target.value })} /></label>
          <label className="form-label">O que é<select className="form-input" value={form.categoria} onChange={e => setForm({ ...form, categoria: e.target.value })}>
            {CATEGORIAS_RAPIDAS.filter(c => c !== RETIRADA).map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13.5, marginTop: 8 }}>
          <input type="checkbox" checked={form.temFim} onChange={e => setForm({ ...form, temFim: e.target.checked })} /> Tem fim (parcelado)
          {form.temFim && <>: último mês <input className="form-input" type="month" value={form.fim} onChange={e => setForm({ ...form, fim: e.target.value })} style={{ width: 160 }} /></>}
        </label>
        {form.id && <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13.5, marginTop: 6 }}>
          <input type="checkbox" checked={form.pausada} onChange={e => setForm({ ...form, pausada: e.target.checked })} /> Pausada (não aparece nos próximos meses)
        </label>}
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}><button className="btn btn-primary" onClick={salvar}>Salvar</button>
          <button className="btn btn-secondary" onClick={() => setForm(null)}>Cancelar</button></div>
      </div>}
      {fixas.length ? fixas.map(f => <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '8px 0',
        borderTop: '1px solid var(--border)', fontSize: 13.5, alignItems: 'center', opacity: f.ativo ? 1 : .55 }}>
        <span>{ICONE[f.categoria] || '•'} <b>{f.nome}</b> <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>
          · dia {f.dia}{f.fim ? ` · até ${f.fim.slice(5, 7)}/${f.fim.slice(0, 4)}` : ''}{f.ativo ? '' : ' · pausada'}</span></span>
        <span style={{ whiteSpace: 'nowrap', display: 'flex', gap: 6, alignItems: 'center' }}><b>{R$(f.valor)}</b>
          <button className="btn btn-secondary" style={{ padding: '2px 10px', fontSize: 12.5 }} onClick={() => editar(f)}>Alterar</button>
          <button className="btn btn-secondary" style={{ padding: '2px 10px', fontSize: 12.5, color: '#f87171' }} onClick={() => excluir(f)}>Excluir</button></span></div>)
        : <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 8 }}>Nenhuma ainda. Cadastre aluguel, luz, internet, contadora…</div>}
    </div>
  );
}
