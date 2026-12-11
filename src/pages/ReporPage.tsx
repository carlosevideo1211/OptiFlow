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
import { LOJA_PRAZO_DIAS, planoLoja, planoUnico } from './lab/reposicao';
import { useEstoqueUnico } from './lab/estoqueUnico';

const MESES = 6;
const R0 = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0, minimumFractionDigits: 0 });
const g2 = (v: number, sinal = true) => (sinal && v > 0 ? '+' : '') + v.toFixed(2).replace('.', ',');
const descGrau = (tipo: string, x: { esf: number; cil: number; adicao: number; olho: string }) =>
  tipo === 'mf' ? `esf ${g2(x.esf)} · ad ${g2(x.adicao, false)}${x.olho ? ' · ' + x.olho : ''}` : `esf ${g2(x.esf)} · cil ${g2(x.cil)}`;
const chave = (e: number, c: number, a: number, o: string) => `${(+e).toFixed(2)}|${(+c).toFixed(2)}|${(+a).toFixed(2)}|${o || ''}`;
const VERMELHO = '#ef4444';

type Linha = { grau: string; info: string; comprar: number };
type Grupo = { id: string; nome: string; comprar: number; info?: string; linhas: Linha[]; grade?: { tipo: string; itens: (Grau & { comprar: number })[] } };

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
function useLab(ligado: boolean) {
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
    const cobrirDias = 30 + base.ajustes.entrega_dias;
    const minimo = base.minimo || { vs: 2, mf: 1 };
    let parados = 0, valorParado = 0;
    const grupos: Grupo[] = prods.map(p => {
      const naGrade = new Set(casasDaGrade(p.tipo).map(c => chaveGrau({ product_id: p.product_id, ...c })));
      const graus = base.graus.filter(x => x.product_id === p.product_id);
      const tem = new Set(graus.map(chaveGrau));
      for (const c of casasDaGrade(p.tipo)) { const g = { product_id: p.product_id, ...c, loja: 0, casa: 0, geral: 0, p30: 0, p90: 0, p180: 0, p365: 0 };
        if (!tem.has(chaveGrau(g))) graus.push(g); }
      const linhas: Linha[] = [], itens: (Grau & { comprar: number })[] = [];
      for (const g of graus) {
        if (p.tipo === 'mf' && (!+g.adicao || !['R', 'L'].includes(g.olho))) continue;   // sem olho/adição não dá para comprar
        if (g.geral > 0 && !g.p180) { parados += g.geral; valorParado += g.geral * (custo.get(p.product_id) || 0); }
        const pl = planoUnico({ tipo: p.tipo, tem: g.geral, p30: g.p30, p90: g.p90, diasHist: base.diasHist, cobrirDias,
          minimo: naGrade.has(chaveGrau(g)) ? (p.tipo === 'mf' ? Number(minimo.mf || 0) : Number(minimo.vs || 0)) : 0 });
        if (pl.comprar > 0) {
          itens.push({ ...g, comprar: pl.comprar });
          linhas.push({ grau: descGrau(p.tipo, g), info: `tem ${Math.max(0, g.geral)} · mínimo ${pl.minimo}${pl.vende ? ` · vendeu ${pl.vende}` : ''}`, comprar: pl.comprar });
        }
      }
      linhas.sort((a, b) => a.grau.localeCompare(b.grau, 'pt-BR', { numeric: true }));
      return { id: p.product_id, nome: p.nome, comprar: linhas.reduce((a, l) => a + l.comprar, 0), linhas, grade: { tipo: p.tipo, itens } };
    }).filter(g => g.linhas.length).sort((a, b) => a.nome.localeCompare(b.nome));
    return { grupos, previa: base.diasHist < 90, pedido: base.ajustes.data_pedido, parados, valorParado };
  }, [base, prods, custo]);
}

export default function ReporPage() {
  const { tenantId, user } = useAuth();
  const dono = ['master', 'system_admin'].includes((user as any)?.role);
  const [podeLab, setPodeLab] = useState(false);
  const [onde, setOnde] = useState<'loja' | 'lab'>('loja');
  const [aberto, setAberto] = useState<string | null>(null);
  useEffect(() => {
    setPodeLab(false);
    if (!tenantId || !dono) return;
    supabase.from('lab_produto').select('*', { count: 'exact', head: true }).eq('tenant_id', tenantId).then(({ count }) => setPodeLab(!!count));
  }, [tenantId, dono]);
  const unico = useEstoqueUnico();
  const fora = useMemo(() => !unico.pronto ? null : unico.ligado ? unico.idsLab : new Set<string>(), [unico]);
  const loja = useLoja(fora);
  const lab = useLab(podeLab || unico.ligado);
  const junto = unico.ligado && podeLab;   // estoque único: uma lista só (lentes do estoque único + outros produtos)
  const atual = junto ? (lab && loja ? { grupos: [...lab.grupos, ...loja.grupos].sort((a, b) => a.nome.localeCompare(b.nome)) } : null)
    : onde === 'lab' ? lab : loja;
  const parado = junto ? (lab && loja ? { n: lab.parados + loja.parados, v: lab.valorParado + loja.valorParado } : null)
    : loja ? { n: loja.parados, v: loja.valorParado } : null;
  const grupos = atual?.grupos || [];
  const itens = grupos.reduce((a, g) => a + (g.linhas.length || 1), 0);
  const pecas = grupos.reduce((a, g) => a + g.comprar, 0);

  const imprimir = () => {
    const hoje = toLocalDateStr();
    const titulo = junto ? 'Pedido de reposição' : `Pedido de reposição — ${onde === 'lab' ? 'Laboratório' : 'Loja'}`;
    const body = `<h2>${titulo}</h2><div class="muted">${hoje.split('-').reverse().join('/')} · ${pecas} peças</div>
      <table><thead><tr><th>Produto</th><th>Grau</th><th class="n">Comprar</th></tr></thead><tbody>
      ${grupos.flatMap(g => g.linhas.length ? g.linhas.map(l => `<tr><td>${g.nome}</td><td>${l.grau}</td><td class="n"><b>${l.comprar}</b></td></tr>`)
        : [`<tr><td>${g.nome}</td><td></td><td class="n"><b>${g.comprar}</b></td></tr>`]).join('')}</tbody></table>`;
    abrirDocumentoImprimivel({ title: titulo, filename: `reposicao_${junto ? 'geral' : onde}_${hoje}.pdf`, body, excel: { filename: `reposicao_${junto ? 'geral' : onde}_${hoje}.xlsx` },
      css: `body{font-family:Arial,sans-serif;color:#000;font-size:13px} table{border-collapse:collapse;width:100%} th,td{border:1px solid #000;padding:3px 6px;text-align:left}
        th{background:#eee} td.n,th.n{text-align:right} .muted{color:#555;margin-bottom:8px}` });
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
        <button className="btn btn-primary" onClick={imprimir} disabled={!grupos.length}>🖨️ Imprimir pedido</button>
      </div>
      <div className="card" style={{ padding: '4px 14px' }}>
        {!atual && <div style={{ padding: 14 }}>Carregando…</div>}
        {atual && !grupos.length && <div style={{ padding: 14, color: 'var(--text-muted)' }}>Nada para repor agora.</div>}
        {grupos.map(gr => <div key={gr.id} style={{ borderTop: '1px solid var(--border)' }}>
          <div onClick={() => gr.linhas.length && setAberto(aberto === gr.id ? null : gr.id)}
            style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 0', fontSize: 14, cursor: gr.linhas.length ? 'pointer' : undefined }}>
            <span><b>{gr.nome}</b>{gr.linhas.length > 0 && <span style={{ color: 'var(--text-muted)' }}> · {gr.linhas.length} {gr.linhas.length === 1 ? 'grau' : 'graus'}</span>}</span>
            <span style={{ whiteSpace: 'nowrap' }}>{gr.info && <span style={{ color: 'var(--text-muted)' }}>{gr.info} · </span>}<b>comprar {gr.comprar}</b>
              {gr.linhas.length > 0 && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}> {aberto === gr.id ? '▲' : 'ver ▼'}</span>}</span>
          </div>
          {aberto === gr.id && gr.grade && <div style={{ padding: '0 0 12px' }}>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 6 }}>Em cada casa, quanto comprar (mínimo da lente + o que vendeu − o que tem)</div>
            <GradeCompra tipo={gr.grade.tipo} itens={gr.grade.itens as any} /></div>}
          {aberto === gr.id && !gr.grade && <div style={{ padding: '0 0 8px 14px', maxHeight: 420, overflowY: 'auto' }}>
            {gr.linhas.map((l, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '5px 0', borderTop: '1px solid var(--border)', fontSize: 13 }}>
              <span style={{ fontFamily: 'monospace' }}>{l.grau}</span>
              <span style={{ whiteSpace: 'nowrap' }}><span style={{ color: 'var(--text-muted)' }}>{l.info} · </span><b>comprar {l.comprar}</b></span></div>)}
          </div>}
        </div>)}
      </div>
    </div>
  );
}
