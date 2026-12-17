// 🔄 Repor — 4º comando do Estoque (08/12/2026, pedido do Carlos: as telas de hoje ficam como estão; "trabalhar só com
// reposição e não com estoque fixo"). Uma lista só do que saiu e precisa voltar, com o pedido pronto para imprimir.
//  - Loja, produtos sem grade: abaixo do mínimo cadastrado → comprar até o mínimo.
//  - Lentes do laboratório (11/12/2026): mínimo da lente + o que vendeu − o que tem, por casa, na grade (reposicao.planoUnico).
//  - Lentes da loja: reposição inteligente (./lab/reposicao.ts, 08/12/2026): cada grau "gira", "vende às
//    vezes" ou está "parado" pelo que vendeu mês a mês; quem gira tem mínimo e máximo; chegou no mínimo, pede até o máximo.
//  - Parado: lentes da loja com estoque e nenhuma venda em 6 meses (não comprar mais).
//  - Estoque único ligado (08/12/2026): uma lista só — as lentes pelo estoque único (laboratório) e os outros produtos.
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { fetchAllRows } from '../lib/fetchAll';
import { abrirDocumentoImprimivel } from '../utils/printDoc';
import { toLocalDateStr } from './crediario/crediarioTypes';
import { GradeCompra, useBaseLab } from './lab/CompraGrandeTelas';
import { type Grau, type Prod, casasDaGrade, chaveGrau } from './lab/compraGrande';
import { LOJA_PRAZO_DIAS, planoGiro, planoLoja } from './lab/reposicao';
import { useEstoqueUnico } from './lab/estoqueUnico';
import { cssGrade, htmlGrade } from './lab/gradeImprimir';

const MESES = 6;
const R0 = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0, minimumFractionDigits: 0 });
const g2 = (v: number, sinal = true) => (sinal && v > 0 ? '+' : '') + v.toFixed(2).replace('.', ',');
const descGrau = (tipo: string, x: { esf: number; cil: number; adicao: number; olho: string }) =>
  tipo === 'mf' ? `esf ${g2(x.esf)} · ad ${g2(x.adicao, false)}${x.olho ? ' · ' + x.olho : ''}` : `esf ${g2(x.esf)} · cil ${g2(x.cil)}`;
const chave = (e: number, c: number, a: number, o: string) => `${(+e).toFixed(2)}|${(+c).toFixed(2)}|${(+a).toFixed(2)}|${o || ''}`;
const VERMELHO = '#ef4444';

type Linha = { grau: string; info: string; comprar: number };
type Grupo = { id: string; nome: string; comprar: number; info?: string; linhas: Linha[]; naoComprar?: boolean; grade?: { tipo: string; itens: (Grau & { comprar: number })[]; estoque: Map<string, number> } };

/** A planilha do estoque de hoje de uma lente (igual à tela Lentes por grau): vermelho = acabou. */
function GradeEstoque({ tipo, estoque }: { tipo: string; estoque: Map<string, number> }) {
  const th = { border: '1px solid var(--border)', padding: '4px 6px', fontSize: 11.5, background: 'var(--bg-input)', whiteSpace: 'nowrap' } as const;
  const cel = (e: number, c: number, a: number, o: string) => { const v = estoque.get(chave(e, c, a, o)) ?? 0;
    return <td key={o + a + c} style={{ border: '1px solid var(--border)', textAlign: 'center', padding: '4px 2px', minWidth: 34, fontWeight: 700,
      background: v <= 0 ? 'rgba(239,68,68,.25)' : 'transparent' }}>{v}</td>; };
  const ADDS = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3], CILS = [0, -0.25, -0.5, -0.75, -1, -1.25, -1.5, -1.75, -2];
  const fx = (de: number, ate: number) => { const r: number[] = []; const p = de <= ate ? 0.25 : -0.25; for (let v = de; p > 0 ? v <= ate + 1e-9 : v >= ate - 1e-9; v += p) r.push(Math.round(v * 100) / 100); return r; };
  const legenda = <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}><span style={{ background: 'rgba(239,68,68,.25)', padding: '0 6px' }}>vermelho</span> = acabou</div>;
  if (tipo === 'mf') return <div style={{ overflowX: 'auto' }}><table style={{ borderCollapse: 'collapse', fontSize: 12.5 }}>
    <thead><tr><th style={th} rowSpan={2}>ESF</th>{ADDS.map(a => <th key={a} style={th} colSpan={2}>Adição {g2(a, false)}</th>)}</tr>
      <tr>{ADDS.map(a => ['R', 'L'].map(o => <th key={a + o} style={th}>{o}</th>))}</tr></thead>
    <tbody>{fx(0, 3).map(e => <tr key={e}><th style={th}>{g2(e)}</th>{ADDS.map(a => ['R', 'L'].map(o => cel(e, 0, a, o)))}</tr>)}</tbody></table>{legenda}</div>;
  const tab = (t: string, esfs: number[]) => <div style={{ marginBottom: 12 }}><div style={{ fontWeight: 700, margin: '6px 0' }}>{t}</div>
    <table style={{ borderCollapse: 'collapse', fontSize: 12.5 }}><thead><tr><th style={th}>ESF \ CIL</th>{CILS.map(c => <th key={c} style={th}>{g2(c)}</th>)}</tr></thead>
    <tbody>{esfs.map(e => <tr key={e}><th style={th}>{g2(e)}</th>{CILS.map(c => cel(e, c, 0, ''))}</tr>)}</tbody></table></div>;
  return <div style={{ overflowX: 'auto' }}>{tab('Esférico positivo (0,00 a +6,00)', fx(0, 6))}{tab('Esférico negativo (−0,25 a −6,00)', fx(-0.25, -6))}{legenda}</div>;
}

function periodo6() {
  const hoje = toLocalDateStr();
  const d = new Date(hoje.slice(0, 8) + '01T12:00:00'); d.setMonth(d.getMonth() - (MESES - 1));
  return { de: toLocalDateStr(d), ate: hoje };
}

/** Loja: produtos abaixo do mínimo + graus de lente que venderam e acabaram (ou vão acabar). */
function useLoja(fora: Set<string> | null) {
  const { tenantId } = useAuth();
  const [dados, setDados] = useState<{ grupos: Grupo[]; custo: number; parados: number; valorParado: number } | null>(null);
  useEffect(() => { if (!tenantId || !fora) return; (async () => {
    const p6 = periodo6();
    const [prods, gp, grade, vend] = await Promise.all([
      fetchAllRows<any>((rf, rt) => supabase.from('products').select('id, name, stock, min_stock, cost_price').eq('tenant_id', tenantId).eq('active', true).range(rf, rt)),
      supabase.from('lentes_grade_produto').select('product_id, tipo').eq('tenant_id', tenantId),
      fetchAllRows<any>((rf, rt) => supabase.from('lentes_grade').select('product_id, esf, cil, adicao, olho, quantidade').eq('tenant_id', tenantId).range(rf, rt)),
      supabase.rpc('lentes_mais_vendidas', { p_de: p6.de, p_ate: p6.ate }),
    ]);
    if (vend.error) toast.error(vend.error.message);
    const tipo = new Map((gp.data || []).map((r: any) => [r.product_id, r.tipo as string]));
    const nome = new Map(prods.map(p => [p.id, String(p.name).trim()]));
    const custo = prods.reduce((a, p) => a + Number(p.cost_price || 0) * Math.max(0, Number(p.stock || 0)), 0);
    const grupos: Grupo[] = [];
    // produtos sem grade, abaixo do mínimo
    for (const p of prods) {
      if (tipo.has(p.id)) continue;
      const tem = Math.max(0, Number(p.stock || 0)), min = Number(p.min_stock || 0);
      if (min > 0 && tem < min) grupos.push({ id: p.id, nome: String(p.name).trim(), comprar: min - tem, info: `tem ${tem} · mínimo ${min}`, linhas: [] });
    }
    // lentes por grau
    const porNome = new Map([...tipo.keys()].map(id => [nome.get(id) || '?', id]));
    let parados = 0, valorParado = 0;
    const meses = Array.from({ length: MESES }, (_, i) => { const d = new Date(p6.de + 'T12:00:00'); d.setMonth(d.getMonth() + i); return toLocalDateStr(d).slice(0, 7); });
    const custo1 = new Map(prods.map(p => [p.id, Number(p.cost_price || 0)]));
    for (const [id, tp] of tipo) {
      if (fora.has(id)) continue;   // lente do estoque único: entra pela lista do laboratório
      const m = new Map<string, { esf: number; cil: number; adicao: number; olho: string; tem: number; porMes: number[] }>();
      const pegar = (r: any) => { const k = chave(r.esf, r.cil, r.adicao, r.olho); let x = m.get(k);
        if (!x) { x = { esf: +r.esf, cil: +r.cil, adicao: +r.adicao, olho: r.olho || '', tem: 0, porMes: meses.map(() => 0) }; m.set(k, x); } return x; };
      for (const r of grade) if (r.product_id === id) pegar(r).tem += Number(r.quantidade || 0);
      for (const v of (vend.data || []) as any[]) {
        if (porNome.get(String(v.produto).trim()) !== id) continue;
        const i = meses.indexOf(v.mes); if (i >= 0) pegar(v).porMes[i] += Number(v.lentes || 0);
      }
      const linhas: Linha[] = [];
      for (const x of m.values()) {
        // multifocal vendido sem a adição ou sem o olho anotado não tem casa na grade: não entra no pedido
        if (tp === 'mf' && (!x.adicao || !['R', 'L'].includes(x.olho)) && x.tem <= 0) continue;
        const pl = planoLoja({ tipo: tp, tem: x.tem, porMes: x.porMes });
        if (pl.classe === 'parado') { parados += Math.max(0, x.tem); valorParado += Math.max(0, x.tem) * (custo1.get(id) || 0); continue; }
        if (pl.comprar > 0) linhas.push({ grau: descGrau(tp, x),
          info: `tem ${Math.max(0, x.tem)} · ${pl.classe === 'gira' ? `vende ${String(pl.media).replace('.', ',')}/mês · mín ${pl.minimo} · máx ${pl.maximo}` : 'vende às vezes'}`,
          comprar: pl.comprar });
      }
      linhas.sort((a, b) => a.grau.localeCompare(b.grau, 'pt-BR', { numeric: true }));
      if (linhas.length) grupos.push({ id, nome: nome.get(id) || '?', comprar: linhas.reduce((a, l) => a + l.comprar, 0), linhas });
    }
    grupos.sort((a, b) => a.nome.localeCompare(b.nome));
    setDados({ grupos, custo, parados, valorParado });
  })(); }, [tenantId, fora]);
  return dados;
}

/** Laboratório: a lista de compra para 1 mês (reposição), pela mesma conta da compra grande. */
// 14/12/2026 (Carlos): todas as lentes entram na compra (pelo giro, só os graus que vendem). Para tirar uma da compra,
// troque esta função (ex.: /foto/i.test(nome) deixava só a família Foto).
export const compraLente = (_nome: string) => true;

function useLab(ligado: boolean, dias: number) {
  const { tenantId } = useAuth();
  const [prods, setProds] = useState<Prod[]>([]);
  const [custo, setCusto] = useState<Map<string, number>>(new Map());
  useEffect(() => { if (!tenantId || !ligado) return; (async () => {
    const { data } = await supabase.from('lab_produto').select('product_id, tipo').eq('tenant_id', tenantId);
    const ids = (data || []).map((r: any) => r.product_id);
    const { data: ps } = ids.length ? await supabase.from('products').select('id, name, cost_price').in('id', ids) : { data: [] as any[] };
    const nomes = new Map((ps || []).map((p: any) => [p.id, String(p.name).trim()]));
    setCusto(new Map((ps || []).map((p: any) => [p.id, Number(p.cost_price || 0)])));
    setProds((data || []).map((r: any) => ({ product_id: r.product_id, tipo: r.tipo, nome: nomes.get(r.product_id) || '?' })));
  })(); }, [tenantId, ligado]);
  const { base } = useBaseLab(prods);
  return useMemo(() => {
    if (!base) return null;
    // regra nova (11/12/2026): em cada casa, precisa ter = mínimo da lente + o que vende até a compra chegar (mês + entrega)
    const minimo = base.minimo || { vs: 2, mf: 1 };
    let parados = 0, valorParado = 0;
    const grupos: Grupo[] = prods.map(p => {
      const naGrade = new Set(casasDaGrade(p.tipo).map(c => chaveGrau({ product_id: p.product_id, ...c })));
      const graus = base.graus.filter(x => x.product_id === p.product_id);
      const tem = new Set(graus.map(chaveGrau));
      for (const c of casasDaGrade(p.tipo)) { const g = { product_id: p.product_id, ...c, loja: 0, casa: 0, geral: 0, p30: 0, p90: 0, p180: 0, p365: 0 };
        if (!tem.has(chaveGrau(g))) graus.push(g); }
      const compra = compraLente(p.nome);
      const linhas: Linha[] = [], itens: (Grau & { comprar: number })[] = [];
      const estoque = new Map<string, number>();
      for (const g of graus) {
        estoque.set(chave(g.esf, g.cil, g.adicao, g.olho), (estoque.get(chave(g.esf, g.cil, g.adicao, g.olho)) || 0) + g.geral);
        if (p.tipo === 'mf' && (!+g.adicao || !['R', 'L'].includes(g.olho))) continue;   // sem olho/adição não dá para comprar
        if (g.geral > 0 && !g.p180) { parados += g.geral; valorParado += g.geral * (custo.get(p.product_id) || 0); }
        // compra pelo giro (14/12/2026): só grau da grade que vendeu; 1 par mínimo + o que sai em `dias` − o que tem
        if (!compra || !naGrade.has(chaveGrau(g))) continue;
        const mn = p.tipo === 'mf' ? Number(minimo.mf || 0) : Number(minimo.vs || 0);
        const pl = planoGiro({ tem: g.geral, p90: g.p90, diasHist: base.diasHist, minimo: mn, dias });
        if (pl.comprar > 0) {
          itens.push({ ...g, comprar: pl.comprar });
          linhas.push({ grau: descGrau(p.tipo, g), info: `tem ${Math.max(0, g.geral)} · saiu ${g.p90} · mínimo ${mn}`, comprar: pl.comprar });
        }
      }
      linhas.sort((a, b) => a.grau.localeCompare(b.grau, 'pt-BR', { numeric: true }));
      return { id: p.product_id, nome: p.nome, comprar: linhas.reduce((a, l) => a + l.comprar, 0), linhas, naoComprar: !compra, grade: { tipo: p.tipo, itens, estoque } };
    }).sort((a, b) => a.nome.localeCompare(b.nome));   // 14/12: as 8 lentes sempre aparecem (botões), mesmo sem nada a comprar
    return { grupos, previa: base.diasHist < 90, pedido: base.ajustes.data_pedido, parados, valorParado };
  }, [base, prods, custo, dias]);
}

export default function ReporPage() {
  const { tenantId, user } = useAuth();
  const dono = ['master', 'system_admin'].includes((user as any)?.role);
  const [podeLab, setPodeLab] = useState(false);
  const [onde, setOnde] = useState<'loja' | 'lab'>('loja');
  const [aberto, setAberto] = useState<string | null>(null);
  const [lenteId, setLenteId] = useState<string | null>(null);
  const [verGrade, setVerGrade] = useState<'comprar' | 'estoque'>('comprar');
  useEffect(() => {
    setPodeLab(false);
    if (!tenantId || !dono) return;
    supabase.from('lab_produto').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId).then(({ count }) => setPodeLab(!!count));
  }, [tenantId, dono]);
  const unico = useEstoqueUnico();
  const fora = useMemo(() => !unico.pronto ? null : unico.ligado ? unico.idsLab : new Set<string>(), [unico]);
  const loja = useLoja(fora);
  const [dias, setDias] = useState<number>(() => Number(localStorage.getItem('repor_dias')) || 30);
  useEffect(() => { localStorage.setItem('repor_dias', String(dias)); }, [dias]);
  const lab = useLab(podeLab || unico.ligado, dias);
  const junto = unico.ligado && podeLab;   // estoque único: uma lista só (lentes do estoque único + outros produtos)
  const atual = junto ? (lab && loja ? { grupos: [...lab.grupos, ...loja.grupos].sort((a, b) => a.nome.localeCompare(b.nome)) } : null)
    : onde === 'lab' ? lab : loja;
  const parado = junto ? (lab && loja ? { n: lab.parados + loja.parados, v: lab.valorParado + loja.valorParado } : null)
    : loja ? { n: loja.parados, v: loja.valorParado } : null;
  const grupos = atual?.grupos || [];
  const itens = grupos.filter(g => g.comprar > 0).reduce((a, g) => a + (g.linhas.length || 1), 0);
  const lentes = grupos.filter(g => g.grade), outrosProd = grupos.filter(g => !g.grade && g.comprar > 0);
  const lenteSel = lentes.find(g => g.id === lenteId) || lentes[0];
  const pecas = grupos.reduce((a, g) => a + g.comprar, 0);

  // 14/12/2026 (Carlos): o pedido em PDF no mesmo modelo da tela: cada lente com a planilha "Comprar" e a planilha
  // "Estoque atual" (vermelho = acabou); os outros produtos numa lista no fim.
  const imprimir = (so?: Grupo) => {
    const hoje = toLocalDateStr();
    const titulo = so ? `Reposição — ${so.nome}` : junto ? `Pedido de reposição — para ${dias} dias` : `Pedido de reposição — ${onde === 'lab' ? 'Laboratório' : 'Loja'}`;
    const lista = so ? [so] : grupos.filter(g => g.comprar > 0 || (g.grade && !g.naoComprar));
    const comGrade = lista.filter(g => g.grade), semGrade = lista.filter(g => !g.grade);
    const pecasDoc = lista.reduce((a, g) => a + g.comprar, 0);
    const arq = so ? `reposicao_${so.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_')}_${hoje}` : `reposicao_${junto ? 'geral' : onde}_${hoje}`;
    const k = (e: number, c: number, a: number, o: string) => chave(e, c, a, o);
    const planilhas = comGrade.map(g => {
      const comp = new Map(g.grade!.itens.map(i => [k(i.esf, i.cil, i.adicao, i.olho), i.comprar]));
      const fora = g.grade!.itens.filter(i => !casasDaGrade(g.grade!.tipo).some(c => k(c.esf, c.cil, c.adicao, c.olho) === k(i.esf, i.cil, i.adicao, i.olho)));
      return htmlGrade(g.nome, g.grade!.tipo, g.naoComprar ? 'Não comprar agora' : `Comprar ${g.comprar} — para ${dias} dias`, (e, c, a, o) => comp.get(k(e, c, a, o)) ?? null, { mostrarZero: false })
        + (fora.length ? `<div class="muted">Fora da grade: ${fora.map(i => `${descGrau(g.grade!.tipo, i)}: ${i.comprar}`).join('; ')}</div>` : '')
        + htmlGrade(g.nome, g.grade!.tipo, 'Estoque atual', (e, c, a, o) => g.grade!.estoque.get(k(e, c, a, o)) ?? 0, { zeroVermelho: true, mostrarZero: true });
    }).join('');
    const outros = semGrade.length ? `<div class="print-page"><h3>Armações, acessórios e outros itens</h3><table><thead><tr><th>Produto</th><th>Situação</th><th>Comprar</th></tr></thead><tbody>
      ${semGrade.map(g => `<tr><td style="text-align:left">${g.nome}</td><td>${g.info || ''}</td><td><b>${g.comprar}</b></td></tr>`).join('')}</tbody></table></div>` : '';
    const body = `<h2>${titulo}</h2><div class="muted">${hoje.split('-').reverse().join('/')} · ${pecasDoc} peças</div>${planilhas}${outros}`;
    abrirDocumentoImprimivel({ title: titulo, filename: `${arq}.pdf`, body, excel: { filename: `${arq}.xlsx` },
      css: cssGrade('mf') + ` h2{margin:4px 0} h3{margin:10px 0 4px} .muted{color:#555;margin:4px 0 8px;font-size:12px}` });
  };

  const quadro = (titulo: string, valor: string, sub: string, cor?: string) =>
    <div className="card" style={{ padding: 16 }}>
      <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 800, margin: '4px 0', color: cor }}>{valor}</div>
      <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{sub}</div>
    </div>;
  const pilula = (k: 'loja' | 'lab', t: string) => <button key={k} onClick={() => { setOnde(k); setAberto(null); }}
    style={{ padding: '6px 14px', border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700,
      background: onde === k ? '#6366f1' : 'transparent', color: onde === k ? '#fff' : 'var(--text-muted)' }}>{t}</button>;

  return (
    <div style={{ padding: 20 }}>
      <h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 14px' }}>🔄 Repor</h1>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12, marginBottom: 14 }}>
        {quadro('Para repor', atual ? `${itens} ${itens === 1 ? 'item' : 'itens'}` : '…', atual ? `${pecas} peças · o que saiu e falta` : '', itens ? VERMELHO : undefined)}
        {quadro('Dinheiro no estoque', loja ? R0(loja.custo) : '…', 'pelo custo')}
        {quadro(`Parado (sem venda ${MESES} meses)`, parado ? `${parado.n} lentes` : '…', parado ? `${R0(parado.v)} pelo custo · não comprar mais` : '')}
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        {podeLab && !junto && <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
          {pilula('loja', '🏪 Loja')}{pilula('lab', '🔬 Laboratório')}</div>}
        <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{junto || onde === 'lab'
          ? `Pedido ao fornecedor: uma vez por mês${lab?.pedido ? ` · próximo em ${lab.pedido.split('-').reverse().join('/')}` : ''}${lab?.previa ? ' · prévia: menos de 90 dias de vendas' : ''}`
          : `Pedido ao laboratório: toda semana (chega em ${LOJA_PRAZO_DIAS} dias)`}</span>
        <div style={{ flex: 1 }} />
        <button className="btn btn-primary" onClick={() => imprimir()} disabled={!grupos.length}>🖨️ Imprimir pedido</button>
      </div>
      {!atual && <div className="card" style={{ padding: 14 }}>Carregando…</div>}
      {atual && !grupos.length && <div className="card" style={{ padding: 14, color: 'var(--text-muted)' }}>Nada para repor agora.</div>}
      {/* 14/12/2026 (Carlos): as lentes em botões; a planilha da escolhida, com imprimir/baixar só ela */}
      {lenteSel && <div className="card" style={{ padding: 14, marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {lentes.map(g => <button key={g.id} onClick={() => setLenteId(g.id)}
            style={{ padding: '7px 14px', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 700, border: '1px solid var(--border)',
              background: lenteSel.id === g.id ? '#6366f1' : 'var(--bg-input)', color: lenteSel.id === g.id ? '#fff' : 'var(--text)' }}>{g.nome}</button>)}
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
          <b style={{ fontSize: 15 }}>{lenteSel.nome}</b>
          <span style={{ fontSize: 13 }}>{lenteSel.naoComprar ? <span style={{ color: 'var(--text-muted)' }}>não comprar agora (só a família Foto)</span> : lenteSel.comprar ? <>comprar <b>{lenteSel.comprar}</b> · {lenteSel.linhas.length} {lenteSel.linhas.length === 1 ? 'grau' : 'graus'}</> : <span style={{ color: 'var(--text-muted)' }}>nada para comprar</span>}</span>
          <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
            {([['comprar', 'Comprar'], ['estoque', 'Estoque atual']] as const).map(([v, t]) => <button key={v} onClick={() => setVerGrade(v)}
              style={{ padding: '5px 12px', border: 'none', cursor: 'pointer', fontSize: 12.5, fontWeight: 600,
                background: verGrade === v ? '#6366f1' : 'transparent', color: verGrade === v ? '#fff' : 'var(--text-muted)' }}>{t}</button>)}</div>
          {!lenteSel.naoComprar && verGrade === 'comprar' && <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
            {[30, 60, 90].map(d => <button key={d} onClick={() => setDias(d)} title={`Comprar para durar ${d} dias`}
              style={{ padding: '5px 10px', border: 'none', cursor: 'pointer', fontSize: 12.5, fontWeight: 600,
                background: dias === d ? '#6366f1' : 'transparent', color: dias === d ? '#fff' : 'var(--text-muted)' }}>{d} dias</button>)}</div>}
          <div style={{ flex: 1 }} />
          <button className="btn btn-secondary" onClick={() => imprimir(lenteSel)}>🖨️ Imprimir / baixar esta lente</button>
        </div>
        {verGrade === 'comprar' && !lenteSel.naoComprar && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 6 }}>Só os graus que vendem: 1 par + o que sai em {dias} dias − o que tem</div>}
        {verGrade === 'comprar' ? <GradeCompra tipo={lenteSel.grade!.tipo} itens={lenteSel.grade!.itens as any} /> : <GradeEstoque tipo={lenteSel.grade!.tipo} estoque={lenteSel.grade!.estoque} />}
      </div>}
      {outrosProd.length > 0 && <div className="card" style={{ padding: '4px 14px' }}>
        <div style={{ padding: '10px 0 6px', fontWeight: 700, fontSize: 14 }}>Armações, acessórios e outros itens</div>
        {outrosProd.map(gr => <div key={gr.id} style={{ borderTop: '1px solid var(--border)' }}>
          <div onClick={() => gr.linhas.length && setAberto(aberto === gr.id ? null : gr.id)}
            style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 0', fontSize: 14, cursor: gr.linhas.length ? 'pointer' : undefined }}>
            <span><b>{gr.nome}</b>{gr.linhas.length > 0 && <span style={{ color: 'var(--text-muted)' }}> · {gr.linhas.length} {gr.linhas.length === 1 ? 'grau' : 'graus'}</span>}</span>
            <span style={{ whiteSpace: 'nowrap' }}>{gr.info && <span style={{ color: 'var(--text-muted)' }}>{gr.info} · </span>}<b>comprar {gr.comprar}</b>
              {gr.linhas.length > 0 && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}> {aberto === gr.id ? '▲' : 'ver ▼'}</span>}</span>
          </div>
          {aberto === gr.id && <div style={{ padding: '0 0 8px 14px', maxHeight: 420, overflowY: 'auto' }}>
            {gr.linhas.map((l, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '5px 0', borderTop: '1px solid var(--border)', fontSize: 13 }}>
              <span style={{ fontFamily: 'monospace' }}>{l.grau}</span>
              <span style={{ whiteSpace: 'nowrap' }}><span style={{ color: 'var(--text-muted)' }}>{l.info} · </span><b>comprar {l.comprar}</b></span></div>)}
          </div>}
        </div>)}
      </div>}
    </div>
  );
}
