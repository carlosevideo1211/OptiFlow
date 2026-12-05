// 💰 Conta do laboratório (Etapa 2 do cronograma estoque e financeiro no OptiFlow, 03/12/2026, ficha aprovada pelo Carlos).
// Regras em ./contaLab.ts. As vendas são montadas com montarItensPuro, o mesmo cálculo que a ponte manda ao Centofin.
import { nomeLoja } from './oticasLista';
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import { toLocalDateStr } from '../crediario/crediarioTypes';
import { montarItensPuro } from '../../../supabase/functions/centofin-sync/itens.ts';
import { lerValor, NOME_TIPO, resumoConta, type MovConta } from './contaLab';
import { listaCompra, type Prod } from './compraGrande';
import { useBaseLab } from './CompraGrandeTelas';

const R$ = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (iso: string) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';

async function emLotes(tabela: string, campos: string, campo: string, ids: string[]) {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 120) {
    const parte = ids.slice(i, i + 120);
    out.push(...await fetchAllRows<any>((rf, rt) => supabase.from(tabela).select(campos).in(campo, parte).range(rf, rt)));
  }
  return out;
}

/** O que cada venda / OS entregue mandou para o laboratório desde `inicio` (igual a montarItens da ponte).
 *  `precoLente` (Etapa 4, resultado do mês): troca o preço da tabela do laboratório pelo custo de compra de cada lente. */
export async function carregarItens(tenantId: string, inicio: string, brinde: number,
  precoLente?: (lab: { product_id: string; preco_par: number }[], prods: any[]) => Map<string, number>) {
  const desdeUTC = `${inicio}T04:00:00Z`;
  const [prods, vendas0, ligadas, oss0, lab, forn] = await Promise.all([
    fetchAllRows<any>((rf, rt) => supabase.from('products').select('id, name, category, cost_price').eq('tenant_id', tenantId).range(rf, rt)),
    fetchAllRows<any>((rf, rt) => supabase.from('sales').select('id, sale_number, created_at, status, payment_method, total, entrada, os_id')
      .eq('tenant_id', tenantId).gte('created_at', desdeUTC).range(rf, rt)),
    fetchAllRows<any>((rf, rt) => supabase.from('sales').select('os_id').eq('tenant_id', tenantId).not('os_id', 'is', null).neq('status', 'cancelada').range(rf, rt)),
    fetchAllRows<any>((rf, rt) => supabase.from('service_orders').select('id, os_number, created_at, status, total, entrada, lab_name')
      .eq('tenant_id', tenantId).gte('created_at', desdeUTC).range(rf, rt)),
    supabase.from('lab_produto').select('product_id, preco_par').eq('tenant_id', tenantId),
    supabase.from('lentes_fornecedor_fora').select('padrao').eq('tenant_id', tenantId).maybeSingle(),
  ]);
  const vendas = vendas0.filter(v => v.status !== 'cancelada');
  const lig = new Set(ligadas.map(v => v.os_id));
  const oss = oss0.filter(o => o.status === 'entregue' && !lig.has(o.id));
  const [itensVenda, itensOs] = await Promise.all([
    emLotes('sale_items', 'id, sale_id, product_id, description, quantity, total', 'sale_id', vendas.map(v => v.id)),
    emLotes('os_itens', 'id, os_id, product_id, descricao, quantidade, valor_total', 'os_id', oss.map(o => o.id)),
  ]);
  const re = new RegExp(forn.data?.padrao || 'alt|elt', 'i');
  const labDaOs = new Map<string, string>(oss.map(o => [o.id, o.lab_name || '']));
  const faltam = [...new Set(vendas.map(v => v.os_id).filter((id: any) => id && !labDaOs.has(id)))] as string[];
  for (const o of await emLotes('service_orders', 'id, lab_name', 'id', faltam)) labDaOs.set(o.id, o.lab_name || '');
  for (const v of vendas) v.fora = !!v.os_id && re.test(labDaOs.get(v.os_id) || '');
  for (const o of oss) o.fora = re.test(o.lab_name || '');
  return montarItensPuro({ produtos: new Map(prods.map(p => [p.id, p])), vendas, itensVenda, oss, itensOs, brinde,
    labPreco: precoLente ? precoLente((lab.data || []) as any[], prods)
      : new Map((lab.data || []).map((r: any) => [r.product_id, Number(r.preco_par || 0)])) });
}

export function ContaLab({ prods }: { prods: Prod[] }) {
  const { tenantId } = useAuth();
  const { base } = useBaseLab(prods);
  const [dados, setDados] = useState<{ inicio: string | null; itens: any[]; movs: MovConta[]; envios: any[] } | null>(null);
  const [erro, setErro] = useState('');
  const [versao, setVersao] = useState(0);
  const [form, setForm] = useState<{ tipo: string; valor: string; data: string; descricao: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [verVendas, setVerVendas] = useState(false);

  useEffect(() => { if (!tenantId) return; (async () => {
    try {
      const { data: aj } = await supabase.from('lab_ajustes').select('caixa_inicio, armacao_lab').eq('tenant_id', tenantId).maybeSingle();
      const inicio: string | null = (aj as any)?.caixa_inicio || null;
      if (!inicio) { setDados({ inicio: null, itens: [], movs: [], envios: [] }); return; }
      const [itens, movs, envios] = await Promise.all([
        carregarItens(tenantId, inicio, Number((aj as any)?.armacao_lab || 0)),
        fetchAllRows<any>((rf, rt) => supabase.from('lab_caixa_mov').select('id, data, tipo, valor, descricao, otica').eq('tenant_id', tenantId).range(rf, rt)),
        fetchAllRows<any>((rf, rt) => supabase.from('lab_mov').select('delta, valor_par, loja, created_at').eq('tenant_id', tenantId)
          .eq('motivo', 'envio').gte('created_at', `${inicio}T04:00:00Z`).range(rf, rt)),
      ]);
      setDados({ inicio, itens, movs: movs.map(m => ({ ...m, valor: Number(m.valor) })), envios });
    } catch (e: any) { setErro(String(e?.message || e)); }
  })(); }, [tenantId, versao]);

  const custoCompra = useMemo(() => base ? listaCompra(base.graus, prods, base.ajustes, base.diasHist).custo : null, [base, prods]);
  const r = useMemo(() => dados?.inicio ? resumoConta({ inicio: dados.inicio, hoje: toLocalDateStr(), itens: dados.itens,
    movs: dados.movs, envios: dados.envios, custoCompra }) : null, [dados, custoCompra]);

  if (erro) return <div className="card" style={{ padding: 20, color: '#ef4444' }}>Não consegui abrir a conta: {erro}</div>;
  if (!dados) return <div style={{ padding: 20 }}>Carregando…</div>;
  if (!dados.inicio || !r) return <div className="card" style={{ padding: 20, color: 'var(--text-muted)' }}>A conta do laboratório ainda não está ligada nesta loja.</div>;

  const abrir = (tipo: string) => setForm({ tipo, data: toLocalDateStr(), descricao: tipo === 'compra' ? 'compra grande de lentes' : '',
    valor: tipo === 'passei' && r.falta > 0 ? r.falta.toFixed(2).replace('.', ',') : tipo === 'solar' && r.solarDeve > 0 ? r.solarDeve.toFixed(2).replace('.', ',') : '' });
  const salvar = async () => {
    if (!form) return;
    const valor = lerValor(form.valor, form.tipo === 'ajuste');
    if (valor === null) { toast.error('Valor inválido'); return; }
    if (!form.data || form.data < dados.inicio! || form.data > toLocalDateStr()) { toast.error('Data inválida'); return; }
    setSalvando(true);
    const { error } = await supabase.from('lab_caixa_mov').insert({ tenant_id: tenantId, tipo: form.tipo, valor, data: form.data,
      descricao: (form.descricao || '').trim().slice(0, 120) });
    setSalvando(false);
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    toast.success('Anotado ✓'); setForm(null); setVersao(v => v + 1);
  };
  const desfazer = async (m: MovConta) => {
    if (!window.confirm(`Desfazer "${NOME_TIPO[m.tipo] || m.tipo}" de ${R$(m.valor)} (${dataBR(m.data)})?`)) return;
    const { error } = await supabase.from('lab_caixa_mov').delete().eq('id', m.id!).eq('tenant_id', tenantId);
    if (error) { toast.error(error.message); return; }
    toast.success('Desfeito'); setVersao(v => v + 1);
  };

  const linha = (t: ReactNode, v: ReactNode, cor?: string) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10,
    padding: '6px 0', borderTop: '1px solid var(--border)', fontSize: 13.5 }}><span>{t}</span><b style={{ color: cor, whiteSpace: 'nowrap' }}>{v}</b></div>;
  const cartao = (t: string, v: number, sub: string, cor?: string) => <div className="card" style={{ padding: 12 }}>
    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{t}</div>
    <div style={{ fontSize: 20, fontWeight: 800, color: cor }}>{R$(v)}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{sub}</div></div>;
  const ped = base?.ajustes.data_pedido;

  return (
    <div>
      <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 10 }}>🔒 Controle interno: o dinheiro continua sendo da empresa.
        Não conta como entrada, gasto nem lucro. Cada venda manda o preço da tabela das lentes do laboratório + a armação; lente do
        fornecedor local não manda nada. Desde {dataBR(r.inicio)}.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10, marginBottom: 12 }}>
        {cartao('As vendas mandaram', r.devido, `${r.vendas.length} vendas`)}
        {cartao('Já passei', r.passado, 'da conta da loja')}
        {cartao('Falta passar', r.falta, r.falta > 0 ? 'passe para a conta do laboratório' : 'tudo em dia', r.falta > 0 ? '#d97706' : '#22c55e')}
        {cartao('Saldo da conta', r.saldo, 'passei + óticas − compras')}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="btn btn-primary" onClick={() => abrir('passei')}>✅ Passei</button>
        <button className="btn btn-secondary" onClick={() => abrir('solar')}>🏪 A Solar pagou</button>
        <button className="btn btn-secondary" onClick={() => abrir('compra')}>🛒 Compra paga</button>
        <button className="btn btn-secondary" onClick={() => abrir('ajuste')}>✏️ Acerto</button>
      </div>
      {form && <div className="card" style={{ padding: 14, marginBottom: 12, borderTop: '3px solid #0e7490', maxWidth: 520 }}>
        <b>{NOME_TIPO[form.tipo]}</b>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
          <label style={{ fontSize: 13 }}>Valor R$ <input className="form-input" inputMode="decimal" autoFocus value={form.valor} style={{ width: 120, display: 'inline-block' }}
            onChange={e => setForm({ ...form, valor: e.target.value })} placeholder={form.tipo === 'ajuste' ? 'ex.: -10,00' : '0,00'} /></label>
          <label style={{ fontSize: 13 }}>Dia <input className="form-input" type="date" value={form.data} style={{ width: 150, display: 'inline-block' }}
            onChange={e => setForm({ ...form, data: e.target.value })} /></label>
        </div>
        {(form.tipo === 'compra' || form.tipo === 'ajuste') && <input className="form-input" style={{ marginTop: 8 }} value={form.descricao}
          placeholder={form.tipo === 'compra' ? 'O que foi comprado (ex.: compra grande de lentes, armações)' : 'Motivo do acerto'}
          onChange={e => setForm({ ...form, descricao: e.target.value })} />}
        {form.tipo === 'ajuste' && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Use valor negativo para tirar do saldo.</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button className="btn btn-primary" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Anotar'}</button>
          <button className="btn btn-secondary" onClick={() => setForm(null)}>Cancelar</button></div>
      </div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 12, marginBottom: 12 }}>
        <div className="card" style={{ padding: 14 }}><b>🛒 Compra grande{ped ? ` (pedido em ${dataBR(ped)})` : ''}</b>
          {linha('A lista de compra dá cerca de', custoCompra === null ? '…' : R$(r.compra.custo))}
          {linha('Tem na conta do laboratório', R$(r.saldo))}
          <div style={{ fontSize: 13, marginTop: 8 }}>{custoCompra === null ? '' : r.compra.faltaNaConta > 0
            ? <span>⚠️ Faltam <b>{R$(r.compra.faltaNaConta)}</b> na conta para a compra.{base && base.diasHist < 90 ? ' (A lista ainda é prévia.)' : ''}</span>
            : <span>🟢 O saldo cobre a compra.</span>}</div></div>
        <div className="card" style={{ padding: 14 }}><b>🏪 Solar</b>
          {linha('Recebeu do laboratório (envios)', R$(r.solarRecebeu))}
          {linha('Já pagou', R$(r.solarPagou))}
          {linha(<b>Ainda deve</b>, R$(r.solarDeve), r.solarDeve > 0 ? '#d97706' : undefined)}</div>
      </div>
      <div className="card" style={{ padding: 14, marginBottom: 12 }}><b>📒 Anotado ({r.movimentos.length})</b>
        {r.movimentos.length ? r.movimentos.map(m => <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0',
          borderTop: '1px solid var(--border)', fontSize: 13.5, alignItems: 'center' }}>
          <span>{dataBR(m.data)} · {m.tipo === 'solar' ? `🏪 ${m.otica && m.otica !== 'solar' ? nomeLoja(m.otica) : 'A Solar'} pagou` : NOME_TIPO[m.tipo] || m.tipo}{m.descricao ? <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}> · {m.descricao}</span> : null}</span>
          <span style={{ whiteSpace: 'nowrap' }}><b>{R$(m.tipo === 'compra' ? -m.valor : m.valor)}</b>
            <button className="btn btn-secondary" style={{ padding: '0 8px', marginLeft: 8 }} title="Desfazer" onClick={() => desfazer(m)}>✖</button></span></div>)
          : <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6 }}>Nada anotado ainda.</div>}
      </div>
      <div className="card" style={{ padding: 14 }}><b>🧾 O que cada venda mandou ({r.vendas.length})</b>{' '}
        <button className="btn btn-secondary" style={{ padding: '2px 8px', marginLeft: 8 }} onClick={() => setVerVendas(!verVendas)}>{verVendas ? 'esconder' : 'ver'}</button>
        {verVendas && <div style={{ maxHeight: 420, overflowY: 'auto', marginTop: 6 }}>{r.vendas.map(v => <Fragment key={v.origem + v.numero}>{
          linha(<span>{dataBR(v.data)} · {v.origem === 'os' ? 'OS' : 'Venda'} {v.numero} <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>lentes {R$(v.lentes)} · armações {R$(v.armacoes)}</span></span>, R$(v.total))}</Fragment>)}</div>}
      </div>
    </div>
  );
}
