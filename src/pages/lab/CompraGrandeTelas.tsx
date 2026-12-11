// Telas da compra grande, do "quanto saiu" e dos Ajustes do laboratório (Etapa 1 do cronograma estoque e financeiro no
// OptiFlow, 03/12/2026, ficha aprovada pelo Carlos). Regras em ./compraGrande.ts.
import { Fragment, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import { abrirDocumentoImprimivel } from '../../utils/printDoc';
import { toLocalDateStr } from '../crediario/crediarioTypes';
import { AJUSTES_PADRAO, avisos, diasDeHistorico, estatistica, listaCompra, montarGraus, type Ajustes, type Grau, type Prod } from './compraGrande';

const R$ = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pares = (pecas: number) => (pecas / 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const g2 = (v: number, sinal = true) => (sinal && v > 0 ? '+' : '') + v.toFixed(2).replace('.', ',');
const descGrau = (tipo: string, x: { esf: number; cil: number; adicao: number; olho: string }) =>
  tipo === 'mf' ? `esf ${g2(x.esf)} · ad ${g2(x.adicao, false)} · ${x.olho}` : `esf ${g2(x.esf)} · cil ${g2(x.cil)}`;
const dataBR = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
const CSS_DOC = `body{font-family:Arial,sans-serif;color:#000;font-size:13px} h2{margin:4px 0 2px} h3{margin:14px 0 4px}
  table{border-collapse:collapse;width:100%;margin-bottom:8px} th,td{border:1px solid #000;padding:3px 6px;text-align:left}
  th{background:#eee} td.n,th.n{text-align:right} .muted{color:#555}`;
const thS = { textAlign: 'left' as const, padding: 6, color: 'var(--text-muted)', fontSize: 12 };
const tdN = { textAlign: 'right' as const, padding: '6px 4px' };
// grade da lista de compra (06/12/2026, pedido do Carlos: a lista no mesmo modelo da grade do estoque)
const CILS = [0, -0.25, -0.5, -0.75, -1, -1.25, -1.5, -1.75, -2];
const ADDS = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];
const faixa = (de: number, ate: number) => { const r: number[] = []; const p = de <= ate ? 0.25 : -0.25; for (let v = de; p > 0 ? v <= ate + 1e-9 : v >= ate - 1e-9; v += p) r.push(Math.round(v * 100) / 100); return r; };
const thG = { border: '1px solid var(--border)', padding: '4px 6px', fontSize: 11.5, background: 'var(--bg-input)', whiteSpace: 'nowrap' } as const;

type LinhaCompra = Grau & { comprar: number };
/** A lista de compra de uma lente na grade: em cada casa, quanto comprar (vazia = não precisa). */
export function GradeCompra({ tipo, itens }: { tipo: string; itens: LinhaCompra[] }) {
  const k = (e: number, c: number, a: number, o: string) => `${e.toFixed(2)}|${c.toFixed(2)}|${a.toFixed(2)}|${o}`;
  const m = new Map(itens.map(i => [k(+i.esf, +i.cil, +i.adicao, i.olho || ''), i]));
  const cel = (e: number, c: number, a: number, o: string) => { const i = m.get(k(e, c, a, o));
    return <td key={o + a + c} title={i ? `${descGrau(tipo, i)}
Comprar ${i.comprar} · tem ${i.geral} · saiu ${i.p90}` : ''}
      style={{ border: '1px solid var(--border)', textAlign: 'center', padding: '4px 2px', minWidth: 34, fontWeight: 800 }}>{i ? i.comprar : ''}</td>; };
  // 10/12/2026 (Carlos): a grade é sempre a mesma do estoque (MF 0,00 a +3,00 x adição 1,00 a 3,00; VS positivo e negativo
  // até cil -2,00). O que sai fora dela (sem olho/adição ou grau maior) vai numa linha embaixo, para não sumir da compra.
  const linhaFora = (t: string, ls: LinhaCompra[]) => ls.length > 0 && <div style={{ fontSize: 12.5, marginTop: 6 }}>{t}: comprar <b>{ls.reduce((a, i) => a + i.comprar, 0)}</b> lentes
    ({ls.map(i => `${descGrau(tipo, i).replace(/ · $/, '')}: ${i.comprar}`).join('; ')})</div>;
  if (tipo === 'mf') {
    const esfs = faixa(0, 3);
    const semGrau = itens.filter(i => !['R', 'L'].includes(i.olho || '') || !+i.adicao);
    const fora = itens.filter(i => !semGrau.includes(i) && (+i.cil !== 0 || !esfs.includes(+i.esf) || !ADDS.includes(+i.adicao)));
    return <div style={{ overflowX: 'auto' }}>
      <table style={{ borderCollapse: 'collapse', fontSize: 12.5 }}>
      <thead><tr><th style={thG} rowSpan={2}>ESF</th>{ADDS.map(a => <th key={a} style={thG} colSpan={2}>Adição {g2(a, false)}</th>)}</tr>
        <tr>{ADDS.map(a => ['R', 'L'].map(o => <th key={a + o} style={thG}>{o}</th>))}</tr></thead>
      <tbody>{esfs.map(e => <tr key={e}><th style={thG}>{g2(e)}</th>{ADDS.map(a => ['R', 'L'].map(o => cel(e, 0, a, o)))}</tr>)}</tbody></table>
      {linhaFora('Vendas sem o grau anotado', semGrau)}{linhaFora('Fora da grade', fora)}</div>;
  }
  const pos = faixa(0, 6), neg = faixa(-0.25, -6);
  const fora = itens.filter(i => !CILS.includes(+i.cil) || ![...pos, ...neg].includes(+i.esf));
  const tab = (t: string, esfs: number[]) => <div style={{ marginBottom: 12 }}><div style={{ fontWeight: 700, margin: '6px 0' }}>{t}</div>
    <table style={{ borderCollapse: 'collapse', fontSize: 12.5 }}>
    <thead><tr><th style={thG}>ESF \ CIL</th>{CILS.map(c => <th key={c} style={thG}>{g2(c)}</th>)}</tr></thead>
    <tbody>{esfs.map(e => <tr key={e}><th style={thG}>{g2(e)}</th>{CILS.map(c => cel(e, c, 0, ''))}</tr>)}</tbody></table></div>;
  return <div style={{ overflowX: 'auto' }}>{tab('Esférico positivo (0,00 a +6,00)', pos)}{tab('Esférico negativo (−0,25 a −6,00)', neg)}
    {linhaFora('Fora da grade', fora)}</div>;
}

type Base = { graus: Grau[]; ajustes: Ajustes; desde: string | null; diasHist: number; minimo: { vs: number; mf: number } | null;
  fornecedor: string };

/** Carrega estoque (casa + loja), saídas de 1 ano, ajustes e início do histórico. */
export function useBaseLab(prods: Prod[]) {
  const { tenantId } = useAuth();
  const [base, setBase] = useState<Base | null>(null);
  const [versao, setVersao] = useState(0);
  useEffect(() => { if (!tenantId || !prods.length) return; (async () => {
    const ids = prods.map(p => p.product_id);
    const desde365 = new Date(Date.now() - 365 * 864e5).toISOString();
    const [casa, loja, movsLoja, enviosLab, aj, prim, ini, viag, forn] = await Promise.all([
      fetchAllRows<any>((rf, rt) => supabase.from('lab_grade').select('product_id, esf, cil, adicao, olho, quantidade').eq('tenant_id', tenantId).range(rf, rt)),
      fetchAllRows<any>((rf, rt) => supabase.from('lentes_grade').select('product_id, esf, cil, adicao, olho, quantidade').eq('tenant_id', tenantId).in('product_id', ids).range(rf, rt)),
      fetchAllRows<any>((rf, rt) => supabase.from('lentes_grade_mov').select('product_id, esf, cil, adicao, olho, delta, motivo, obs, created_at')
        .eq('tenant_id', tenantId).in('motivo', ['os', 'fora']).in('product_id', ids).gte('created_at', desde365).range(rf, rt)),
      fetchAllRows<any>((rf, rt) => supabase.from('lab_mov').select('product_id, esf, cil, adicao, olho, delta, motivo, created_at, loja')
        .eq('tenant_id', tenantId).eq('motivo', 'envio').gte('created_at', desde365).range(rf, rt)),
      supabase.from('lab_ajustes').select('*').eq('tenant_id', tenantId).maybeSingle(),
      supabase.from('lentes_grade_mov').select('created_at').eq('tenant_id', tenantId).in('motivo', ['os', 'fora']).order('created_at').limit(1),
      supabase.from('lentes_grade_inicio').select('inicio').eq('tenant_id', tenantId).maybeSingle(),
      supabase.from('lentes_viagem').select('minimo_vs, minimo_mf').eq('tenant_id', tenantId).maybeSingle(),
      supabase.from('lentes_fornecedor_fora').select('padrao').eq('tenant_id', tenantId).maybeSingle(),
    ]);
    const a: any = aj.data || {};
    const ajustes: Ajustes = { precos: a.precos || {}, entrega_dias: a.entrega_dias ?? AJUSTES_PADRAO.entrega_dias,
      reserva_dias: a.reserva_dias ?? AJUSTES_PADRAO.reserva_dias, cobrir_meses: a.cobrir_meses ?? AJUSTES_PADRAO.cobrir_meses,
      data_pedido: a.data_pedido || null };
    const desde = prim.data?.[0]?.created_at || ini.data?.inicio || null;
    const agora = Date.now();
    setBase({ graus: montarGraus({ prods, casa, loja, movsLoja, enviosLab, agora }), ajustes, desde, diasHist: diasDeHistorico(desde, agora),
      minimo: viag.data ? { vs: viag.data.minimo_vs, mf: viag.data.minimo_mf } : null,
      fornecedor: (forn.data?.padrao || '').split('|').map((s: string) => s.replace(/\\/g, '')).filter(Boolean).join(', ') });
  })(); }, [tenantId, prods, versao]);
  return { base, recarregar: () => setVersao(v => v + 1) };
}

// ------- 🛒 Lista de compra (compra grande) -------
export function ListaCompraGrande({ prods }: { prods: Prod[] }) {
  const { base } = useBaseLab(prods);
  const [meses, setMeses] = useState<number | null>(null);
  const [verParadas, setVerParadas] = useState(false);
  const [lente, setLente] = useState<string | null>(null);
  const nome = (id: string) => prods.find(p => p.product_id === id)?.nome || '?';
  const tipo = (id: string) => prods.find(p => p.product_id === id)?.tipo || 'vs';
  const c = useMemo(() => base && listaCompra(base.graus, prods, base.ajustes, base.diasHist, meses ?? base.ajustes.cobrir_meses, base.minimo), [base, meses, prods]);
  if (!base || !c) return <div style={{ padding: 20 }}>Carregando…</div>;
  const m = meses ?? base.ajustes.cobrir_meses;
  const ordenar = <T extends Grau>(ls: T[]) => [...ls].sort((x, y) => nome(x.product_id).localeCompare(nome(y.product_id)) || x.esf - y.esf || x.adicao - y.adicao || x.cil - y.cil || x.olho.localeCompare(y.olho));
  const paradas = base.graus.filter(gr => gr.geral > 0 && !gr.p90);
  const hoje = toLocalDateStr();
  const ped = base.ajustes.data_pedido;
  const faltam = ped ? Math.round((Date.parse(ped + 'T12:00:00') - Date.parse(hoje + 'T12:00:00')) / 864e5) : null;
  const completa = base.desde ? toLocalDateStr(new Date(Date.parse(base.desde) + 89 * 864e5)) : '';
  const comprando = c.porProduto.filter(p => p.pecas);
  const explica = `O que sai em ${c.cobrir} dias (${m} ${m > 1 ? 'meses' : 'mês'} + ${base.ajustes.entrega_dias} de entrega + ${base.ajustes.reserva_dias} de reserva), pelo que saiu nos últimos ${c.janela} dias (vendas da Castanho, Solar e comprado fora), menos o que tem em casa e na loja. VS em par. Todo grau da grade fica com pelo menos o mínimo da prateleira${base.minimo ? ` (VS ${base.minimo.vs}, MF ${base.minimo.mf} por lado)` : ''}.`;

  const imprimir = () => {
    const html = `<h2>Compra grande — lista de compra</h2><div class="muted">${dataBR(hoje)}${ped ? ` · pedido em ${dataBR(ped)}` : ''}${c.previa ? ` · PRÉVIA (só ${base.diasHist} dias de histórico)` : ''}</div>
      <div class="muted">${explica}</div><h3>Total: ${c.pecas} lentes (${pares(c.pecas)} pares)${c.custo ? ` = ${R$(c.custo)}` : ''}</h3>
      ${comprando.map(p => { const ls = ordenar(c.itens.filter(i => i.product_id === p.product_id));
        return `<h3>${p.nome} — ${p.pecas} lentes${p.custo ? ` (${R$(p.custo)})` : ''}</h3><table><thead><tr><th>Grau</th><th class="n">Tem</th><th class="n">Saiu (${c.janela} dias)</th><th class="n">Comprar</th></tr></thead><tbody>
        ${ls.map(l => `<tr><td>${descGrau(p.tipo, l)}</td><td class="n">${l.geral}</td><td class="n">${l.p90}</td><td class="n"><b>${l.comprar}</b></td></tr>`).join('')}</tbody></table>`; }).join('')}`;
    abrirDocumentoImprimivel({ title: 'Compra grande', filename: `compra_grande_${hoje}.pdf`, css: CSS_DOC, body: html, excel: { filename: `compra_grande_${hoje}.xlsx` } });
  };

  return (
    <div>
      <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 10 }}>
        {ped ? <>📅 Pedido em <b>{dataBR(ped)}</b> ({faltam! > 0 ? `faltam ${faltam} dias` : faltam === 0 ? 'é hoje' : 'já passou: marque a próxima nos Ajustes'})</> : null}
        {c.previa ? ` · prévia: só ${base.diasHist} dias de vendas${completa ? ` (completa em ${dataBR(completa)})` : ''}` : ''}</div>
      <div className="card" style={{ padding: 14, marginBottom: 12, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div><div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Comprar</div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{c.pecas} lentes <span style={{ fontSize: 13, fontWeight: 400 }}>({pares(c.pecas)} pares){c.custo ? ` · cerca de ${R$(c.custo)}` : ''}</span></div></div>
        <div style={{ flex: 1 }} />
        <label style={{ fontSize: 13 }}>para <select className="form-input" style={{ width: 110, display: 'inline-block' }} value={m} onChange={e => setMeses(+e.target.value)}>
          <option value={1}>1 mês</option><option value={2}>2 meses</option><option value={3}>3 meses</option></select></label>
        <button className="btn btn-secondary" onClick={imprimir} disabled={!c.itens.length} title="Lista para o fornecedor (lente e grau)">🖨️ Imprimir / Excel</button>
      </div>
      {!c.porProduto.length ? null : (() => {
        // 10/12/2026 (Carlos): todas as lentes aparecem, mesmo as que não precisam de compra
        const sel = c.porProduto.find(p => p.product_id === lente) || comprando[0] || c.porProduto[0];
        return <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            {c.porProduto.map(p => <button key={p.product_id} className={p.product_id === sel.product_id ? 'btn btn-primary' : 'btn btn-secondary'} onClick={() => setLente(p.product_id)}>
              {p.nome} <span style={{ opacity: .75, fontWeight: 400 }}>· {p.pecas}</span></button>)}
          </div>
          <div className="card" style={{ padding: 14, marginBottom: 12 }}>
            <div style={{ fontSize: 13, marginBottom: 8 }}><b>{sel.nome}</b>: comprar {sel.pecas} lentes{sel.temPreco && sel.custo ? ` · ${R$(sel.custo)}` : ''}
              <span style={{ color: 'var(--text-muted)' }}> · {sel.pecas ? 'em cada casa, quanto comprar' : 'nada para comprar: o estoque cobre o que está saindo'}</span></div>
            <GradeCompra tipo={sel.tipo} itens={c.itens.filter(i => i.product_id === sel.product_id) as LinhaCompra[]} />
          </div>
        </>; })()}
      <div className="card" style={{ padding: 14 }}>
        <b>🧊 Paradas: têm estoque e não saíram nos últimos 90 dias ({paradas.length} graus, {paradas.reduce((t, x) => t + x.geral, 0)} lentes)</b>{' '}
        <button className="btn btn-secondary" style={{ padding: '2px 8px', marginLeft: 8 }} onClick={() => setVerParadas(!verParadas)}>{verParadas ? 'esconder' : 'ver'}</button>
        {verParadas && <div style={{ maxHeight: 400, overflowY: 'auto', marginTop: 6 }}>{ordenar(paradas).map((l, i) =>
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderTop: '1px solid var(--border)', fontSize: 13 }}>
            <span>{nome(l.product_id)} — <span style={{ fontFamily: 'monospace' }}>{descGrau(tipo(l.product_id), l)}</span></span><span>tem {l.geral}</span></div>)}</div>}
      </div>
    </div>
  );
}

// ------- 📊 Quanto saiu (no Relatório do mês) -------
export function QuantoSaiu({ prods }: { prods: Prod[] }) {
  const { base } = useBaseLab(prods);
  const [aberto, setAberto] = useState<string | null>(null);
  const est = useMemo(() => base && estatistica(base.graus, prods), [base, prods]);
  const av = useMemo(() => base && avisos(base.graus, base.ajustes, base.diasHist), [base]);
  if (!base || !est || !av) return <div style={{ padding: 20 }}>Carregando…</div>;
  const nome = (id: string) => prods.find(p => p.product_id === id)?.nome || '?';
  const tipo = (id: string) => prods.find(p => p.product_id === id)?.tipo || 'vs';
  const hoje = toLocalDateStr();
  const inc = (d: number) => base.desde && toLocalDateStr(new Date(Date.parse(base.desde) + (d - 1) * 864e5)) > hoje ? '*' : '';
  const cols: ('p30' | 'p90' | 'p180' | 'p365')[] = ['p30', 'p90', 'p180', 'p365'];
  const colsP: ['mes' | 'trimestre' | 'semestre' | 'ano', string, number][] = [['mes', 'Mês', 30], ['trimestre', 'Trim.', 90], ['semestre', 'Sem.', 180], ['ano', 'Ano', 365]];
  const lista = (t: string, cor: string, ls: (Grau & { dias?: number })[], fim: (x: any) => string) => ls.length ? <div className="card" style={{ padding: 14, marginBottom: 12 }}>
    <b>{t}</b><div style={{ maxHeight: 320, overflowY: 'auto', marginTop: 6 }}>{ls.slice(0, 60).map((x, i) =>
      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0', borderTop: '1px solid var(--border)', fontSize: 13 }}>
        <span>{nome(x.product_id)} — <span style={{ fontFamily: 'monospace' }}>{descGrau(tipo(x.product_id), x)}</span></span><b style={{ color: cor, whiteSpace: 'nowrap' }}>{fim(x)}</b></div>)}</div></div> : null;
  return (
    <div>
      <h3 style={{ margin: '18px 0 8px' }}>📊 Quanto saiu (casa + loja)</h3>
      <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 8 }}>Vendas da Castanho + Solar + comprado fora. Mês = 30 dias, trimestre = 90, semestre = 180, ano = 365.
        {base.desde ? ` O registro por grau começou em ${dataBR(toLocalDateStr(new Date(base.desde)))}: * = período ainda incompleto.` : ''}</div>
      <div className="card" style={{ padding: 14, marginBottom: 12, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr><th style={thS}>Lente</th>{colsP.map(([k, t, d]) => <th key={k} style={{ ...thS, textAlign: 'right' }}>{t}{inc(d)}</th>)}<th style={{ ...thS, textAlign: 'right' }}>Estoque</th></tr></thead>
          <tbody>{est.produtos.map(p => <Fragment key={p.product_id}>
            <tr style={{ borderTop: '1px solid var(--border)', cursor: 'pointer' }} onClick={() => setAberto(aberto === p.product_id ? null : p.product_id)}>
              <td style={{ padding: 6 }}>{aberto === p.product_id ? '▾' : '▸'} {p.nome} <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>({p.graus} graus)</span></td>
              {colsP.map(([k]) => <td key={k} style={tdN}>{p[k]}</td>)}<td style={{ ...tdN, fontWeight: 700 }}>{p.estoque}</td></tr>
            {aberto === p.product_id && base.graus.filter(x => x.product_id === p.product_id && x.p365).sort((a, b) => b.p365 - a.p365 || b.p90 - a.p90).map((x, i) =>
              <tr key={p.product_id + i} style={{ fontSize: 12.5, background: 'var(--bg-secondary, rgba(0,0,0,.02))' }}>
                <td style={{ padding: '4px 6px 4px 22px', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{descGrau(p.tipo, x)}</td>
                {cols.map(k => <td key={k} style={tdN}>{x[k]}</td>)}<td style={tdN}>{x.geral}</td></tr>)}
          </Fragment>)}</tbody>
        </table>
        {!est.produtos.length && <div style={{ padding: 12, color: 'var(--text-muted)' }}>Nenhuma saída registrada ainda.</div>}
        {est.nuncaSaiu.length > 0 && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 8 }}>Nunca saiu: {est.nuncaSaiu.join(', ')}.</div>}
      </div>
      {lista('🔴 Sem lente e com procura', '#ef4444', av.zerados, x => `saíram ${x.p90}`)}
      {lista(`🟡 Acabando (antes de uma compra chegar: ${av.prazo} dias)`, '#d97706', av.acabando, x => `tem ${x.geral} · ~${x.dias} dias`)}
    </div>
  );
}

// ------- ⚙️ Ajustes do laboratório (só quem pode mexer no laboratório) -------
export function AjustesLab({ prods, aoFechar }: { prods: Prod[]; aoFechar: () => void }) {
  const { tenantId } = useAuth();
  const { base } = useBaseLab(prods);
  const [f, setF] = useState<any>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { if (base && !f) setF({ ...base.ajustes, precos: { ...base.ajustes.precos }, minimo_vs: base.minimo?.vs ?? 2,
    minimo_mf: base.minimo?.mf ?? 1, fornecedor: base.fornecedor }); }, [base]);  // eslint-disable-line react-hooks/exhaustive-deps
  if (!base || !f) return <div className="card" style={{ padding: 20 }}>Carregando…</div>;
  const preco = (nome: string) => Object.entries(f.precos).find(([k]) => k.toLowerCase() === nome.toLowerCase())?.[1] ?? '';
  const setPreco = (nome: string, v: string) => setF((x: any) => { const p = { ...x.precos };
    Object.keys(p).forEach(k => { if (k.toLowerCase() === nome.toLowerCase()) delete p[k]; }); if (v !== '' && +v > 0) p[nome] = +v; return { ...x, precos: p }; });
  const num = (k: string, v: string) => setF((x: any) => ({ ...x, [k]: Math.max(0, parseInt(v || '0', 10) || 0) }));
  const salvar = async () => {
    setSalvando(true);
    const { error } = await supabase.from('lab_ajustes').upsert({ tenant_id: tenantId, precos: f.precos, entrega_dias: f.entrega_dias,
      reserva_dias: f.reserva_dias, cobrir_meses: Math.min(3, Math.max(1, f.cobrir_meses)), data_pedido: f.data_pedido || null,
      updated_at: new Date().toISOString() }, { onConflict: 'tenant_id' });
    if (error) { setSalvando(false); toast.error('Não salvou: ' + error.message); return; }
    if (base.minimo) await supabase.from('lentes_viagem').update({ minimo_vs: f.minimo_vs, minimo_mf: f.minimo_mf }).eq('tenant_id', tenantId);
    const nomes = String(f.fornecedor || '').split(',').map((s: string) => s.trim().toLowerCase()).filter(Boolean);
    if (nomes.length) await supabase.from('lentes_fornecedor_fora').upsert({ tenant_id: tenantId,
      padrao: nomes.map((s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') }, { onConflict: 'tenant_id' });
    setSalvando(false); toast.success('Ajustes salvos ✓'); aoFechar();
  };
  const campo = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '6px 0', borderTop: '1px solid var(--border)', fontSize: 13.5 };
  const inp = (v: any, on: (s: string) => void, w = 90, type = 'number') => <input className="form-input" type={type} value={v} onChange={e => on(e.target.value)} style={{ width: w, display: 'inline-block' }} />;
  return (
    <div className="card" style={{ padding: 16, marginBottom: 14, maxWidth: 560 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><b>⚙️ Ajustes do laboratório</b>
        <button className="btn btn-secondary" style={{ padding: '2px 10px' }} onClick={aoFechar}>Fechar</button></div>
      <div style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: '4px 0 8px' }}>Usados na lista de compra, nos avisos e na viagem. Valem só para esta loja.</div>
      <div style={{ fontWeight: 600, margin: '8px 0 2px' }}>Preço de compra do par (o que você paga ao fornecedor)</div>
      {prods.map(p => <div key={p.product_id} style={campo}><span>{p.nome}</span><span>R$ {inp(preco(p.nome), v => setPreco(p.nome, v))}</span></div>)}
      <div style={{ fontWeight: 600, margin: '12px 0 2px' }}>Compra grande</div>
      <div style={campo}><span>Data do próximo pedido</span>{inp(f.data_pedido || '', v => setF((x: any) => ({ ...x, data_pedido: v })), 160, 'date')}</div>
      <div style={campo}><span>Comprar para quantos meses</span>{inp(f.cobrir_meses, v => num('cobrir_meses', v), 70)}</div>
      <div style={campo}><span>Dias para a compra chegar</span>{inp(f.entrega_dias, v => num('entrega_dias', v), 70)}</div>
      <div style={campo}><span>Dias de reserva (folga)</span>{inp(f.reserva_dias, v => num('reserva_dias', v), 70)}</div>
      <div style={campo}><span>Fornecedor local (como escrevem na OS; separe por vírgula)</span>{inp(f.fornecedor, v => setF((x: any) => ({ ...x, fornecedor: v })), 150, 'text')}</div>
      {base.minimo && <>
        <div style={{ fontWeight: 600, margin: '12px 0 2px' }}>Mínimo na prateleira da loja (por grau)</div>
        <div style={campo}><span>VS (peças do mesmo grau)</span>{inp(f.minimo_vs, v => num('minimo_vs', v), 70)}</div>
        <div style={campo}><span>MF (peças de cada lado)</span>{inp(f.minimo_mf, v => num('minimo_mf', v), 70)}</div></>}
      <button className="btn btn-primary" style={{ marginTop: 12 }} disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar'}</button>
    </div>
  );
}
