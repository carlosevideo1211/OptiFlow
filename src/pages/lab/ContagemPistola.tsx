// 🔫 Contagem com o leitor de código de barras (08/12/2026, pedido do Carlos: "Essa contagem eu quero fazer com o leitor
// de código de barras"; "Faça tudo o que acordamos"). Aparece em Mexer no estoque → Contagem, na loja e no laboratório.
//  - Cada bipe soma 1 no grau do envelope (o código já diz a lente e o grau: ./codigoBarras.ts). Pode bipar misturado.
//  - Família de código nova: pergunta uma vez qual lente é (lab_codigo_familia, a mesma do envio).
//  - Fica guardada no aparelho (localStorage) até gravar: fechar a tela ou cair a internet não perde nada.
//  - "Gravar contagem": nas lentes marcadas, cada grau fica com o que foi bipado e o grau que tinha lente e NÃO foi
//    bipado vai para 0 (bipa-se tudo o que tem na prateleira). Mostra o resumo antes. Cada mudança vira movimento
//    "ajuste" (não conta como venda: a reposição continua certa).
import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import { FAMILIAS, lerCodigo, type Lido } from './codigoBarras';

type P = { product_id: string; nome: string; tipo: string };
type Guardado = { contas: Record<string, number>; ultimos: string[] };
const g = (v: number, sinal = true) => (sinal && v > 0 ? '+' : '') + v.toFixed(2).replace('.', ',');
const k2 = (pid: string, e: number, c: number, a: number, o: string) => `${pid}|${(+e).toFixed(2)}|${(+c).toFixed(2)}|${(+a).toFixed(2)}|${o || ''}`;
const partes = (k: string) => { const [pid, e, c, a, o] = k.split('|'); return { pid, esf: +e, cil: +c, adicao: +a, olho: o || '' }; };
const desc = (tipo: string, x: { esf: number; cil: number; adicao: number; olho: string }) =>
  tipo === 'mf' ? `esf ${g(x.esf)} · ad ${g(x.adicao, false)} · ${x.olho}` : `esf ${g(x.esf)} · cil ${g(x.cil)}`;

// chave de uma casa na contagem (a tabela da tela usa a mesma para mostrar o que foi bipado)
export const chaveContagem = k2;
const lerGuardado = (chave: string): Guardado => {
  try { const d = JSON.parse(localStorage.getItem(chave) || ''); if (d && d.contas) return d as Guardado; } catch { /* vazio */ }
  return { contas: {}, ultimos: [] };
};
// 10/12/2026 (pedido do Carlos: "quando for bipando ela vá sendo lançada na hora"): o que foi bipado fica aqui em cima,
// para a tabela da tela mostrar a contagem casa por casa (clique soma 1, botão direito tira 1).
export function useContagem(onde: 'loja' | 'lab') {
  const { tenantId } = useAuth();
  const chaveLocal = `contagem_pistola_${onde}_${tenantId}`;
  const [dados, setDados] = useState<Guardado>(() => lerGuardado(chaveLocal));
  const lida = useRef(chaveLocal);
  useEffect(() => { if (lida.current !== chaveLocal) { lida.current = chaveLocal; setDados(lerGuardado(chaveLocal)); } }, [chaveLocal]);
  useEffect(() => { if (lida.current === chaveLocal) try { localStorage.setItem(chaveLocal, JSON.stringify(dados)); } catch { /* sem espaço */ } }, [dados, chaveLocal]);
  const mudar = (k: string, d: number) => setDados(x => {
    const n = (x.contas[k] || 0) + d; if (n < 0) return x;
    const contas = { ...x.contas }; if (n > 0) contas[k] = n; else delete contas[k];
    let ultimos = x.ultimos;
    if (d > 0) ultimos = [k, ...x.ultimos].slice(0, 30);
    else { const i = x.ultimos.indexOf(k); if (i >= 0) ultimos = [...x.ultimos.slice(0, i), ...x.ultimos.slice(i + 1)]; }
    return { contas, ultimos };
  });
  return { dados, setDados, mudar };
}
export type Contagem = ReturnType<typeof useContagem>;

export function ContagemPistola({ onde, prods, aoGravar, lenteDaVez, cont }: { onde: 'loja' | 'lab'; prods: P[]; aoGravar: () => void; lenteDaVez?: string; cont: Contagem }) {
  const { tenantId } = useAuth();
  const tabela = onde === 'loja' ? 'lentes_grade' : 'lab_grade';
  const tabMov = onde === 'loja' ? 'lentes_grade_mov' : 'lab_mov';
  const { dados, setDados } = cont;
  const [maisOpcoes, setMaisOpcoes] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [familias, setFamilias] = useState<Record<string, string>>({});
  const [codNovo, setCodNovo] = useState<{ lido: Lido; texto: string; pid: string } | null>(null);
  const [marcadas, setMarcadas] = useState<Record<string, boolean>>({});
  const [gravando, setGravando] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const prod = (id: string) => prods.find(p => p.product_id === id);

  useEffect(() => { if (!codNovo) campo.current?.focus(); }, [codNovo]);
  useEffect(() => { if (!tenantId) return;
    supabase.from('lab_codigo_familia').select('familia, product_id').eq('tenant_id', tenantId).then(({ data }: any) => {
      const m: Record<string, string> = {}; (data || []).forEach((r: any) => { m[r.familia] = r.product_id; }); setFamilias(m); });
  }, [tenantId]);

  const somar = (l: Lido, pid: string) => {
    const p = prod(pid);
    if (!p) { toast.error(`Essa lente não é do estoque ${onde === 'loja' ? 'da loja' : 'do laboratório'}.`); return; }
    if (p.tipo === 'mf' && !['R', 'L'].includes(l.olho)) { toast.error('Esse código não diz se é R ou L. Conte essa lente clicando na casa da tabela.'); return; }
    const k = p.tipo === 'mf' ? k2(pid, l.esf, 0, l.adicao, l.olho) : k2(pid, l.esf, l.cil, 0, '');
    cont.mudar(k, 1);
    setMarcadas(m => ({ ...m, [pid]: m[pid] ?? true }));
    toast.success(`+1 ${p.nome} — ${desc(p.tipo, partes(k))}`, { id: 'bipe-contagem', duration: 1500 });
  };
  const bipar = (texto: string) => {
    const t = texto.trim(); if (!t) return;
    const l = lerCodigo(t);
    if (!l) { toast.error(`Não entendi o código "${t}". Bipe de novo ou conte essa lente clicando na casa da tabela.`); return; }
    // 10/12/2026: a lente escolhida na tela SEMPRE vale (o código da família não diz a lente com certeza: o 8818 tinha
    // ficado guardado como Mf Foto Blu e os envelopes da Mf Foto Ar foram parar lá). Conta-se uma lente por vez.
    const daVez = lenteDaVez ? prod(lenteDaVez) : undefined;
    if (daVez && daVez.tipo === l.tipo) {
      if (!familias[l.familia]) {
        setFamilias(m => ({ ...m, [l.familia]: daVez.product_id }));
        supabase.from('lab_codigo_familia').upsert({ tenant_id: tenantId, familia: l.familia, product_id: daVez.product_id,
          updated_at: new Date().toISOString() }, { onConflict: 'tenant_id,familia' }).then(({ error }: any) => {
          if (error) toast.error('Não guardei a lente deste código para a próxima vez: ' + error.message); });
      }
      somar(l, daVez.product_id); return;
    }
    const pid = familias[l.familia];
    if (pid) { somar(l, pid); return; }
    const f = FAMILIAS[l.familia];
    const cand = prods.filter(p => p.tipo === l.tipo);
    const sug = f ? cand.find(p => { const s = new Set(p.nome.toLowerCase().split(/[^a-z0-9]+/));
      return s.has('foto') === f.foto && (s.has('blu') || s.has('blue')) === f.azul; }) : undefined;
    setCodNovo({ lido: l, texto: t, pid: sug?.product_id || cand[0]?.product_id || '' });
  };
  const salvarFamilia = async () => {
    if (!codNovo?.pid) return;
    const { error } = await supabase.from('lab_codigo_familia').upsert({ tenant_id: tenantId, familia: codNovo.lido.familia,
      product_id: codNovo.pid, updated_at: new Date().toISOString() }, { onConflict: 'tenant_id,familia' });
    if (error) toast.error('Não guardei a lente deste código para a próxima vez: ' + error.message);
    setFamilias(m => ({ ...m, [codNovo.lido.familia]: codNovo.pid }));
    somar(codNovo.lido, codNovo.pid); setCodNovo(null);
  };
  // 09/12/2026 ("ao bipar a tela muda"): a pistola digita o código e aperta Enter (algumas também Tab). Se o cursor não
  // estava no campo (clicou na lente, na tabela...), o Enter apertava o botão que estava selecionado e a tela mudava.
  // Agora, enquanto a contagem está aberta, todo bipe vem para cá, esteja o cursor onde estiver.
  const biparRef = useRef(bipar); biparRef.current = bipar;
  const codNovoRef = useRef(codNovo); codNovoRef.current = codNovo;
  useEffect(() => {
    let buf = '';
    const tecla = (e: KeyboardEvent) => {
      if (codNovoRef.current) return;
      // 10/12/2026: a pistola do laboratório termina o código com Ctrl+J (no Chrome abria "Transferências"). Ctrl+J e
      // Ctrl+M valem como Enter.
      const ctrlFim = e.ctrlKey && ['j', 'm'].includes(e.key.toLowerCase());
      if (!ctrlFim && (e.ctrlKey || e.altKey || e.metaKey)) return;
      const fim = ctrlFim || e.key === 'Enter' || e.key === 'Tab';
      const alvo = e.target as HTMLElement | null;
      const noCampo = alvo === campo.current;
      const emOutroCampo = !noCampo && !!alvo && (['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName) && (alvo as HTMLInputElement).type !== 'checkbox' || alvo.isContentEditable);
      if (emOutroCampo) { if (ctrlFim) e.preventDefault(); return; }
      if (noCampo) {
        if (fim && e.key !== 'Enter') { e.preventDefault(); e.stopPropagation(); const v = campo.current?.value || ''; biparRef.current(v); setCodigo(''); }
        return;
      }
      if (fim) {
        e.preventDefault(); e.stopPropagation();
        if (buf) { biparRef.current(buf); buf = ''; }
        campo.current?.focus();
      } else if (e.key.length === 1) {
        e.preventDefault(); e.stopPropagation(); buf += e.key;
      }
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, []);

  const desfazer = () => setDados(d => {
    const [k, ...resto] = d.ultimos; if (!k) return d;
    const n = (d.contas[k] || 0) - 1; const contas = { ...d.contas };
    if (n > 0) contas[k] = n; else delete contas[k];
    return { contas, ultimos: resto };
  });

  const porLente = useMemo(() => {
    const m = new Map<string, { lentes: number; graus: number }>();
    for (const [k, n] of Object.entries(dados.contas)) { const { pid } = partes(k); const x = m.get(pid) || { lentes: 0, graus: 0 }; x.lentes += n; x.graus++; m.set(pid, x); }
    return [...m].map(([pid, x]) => ({ pid, ...x, nome: prod(pid)?.nome || '?' })).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [dados, prods]);  // eslint-disable-line react-hooks/exhaustive-deps
  const total = porLente.reduce((a, l) => a + l.lentes, 0);

  // soBipados (10/12/2026, para corrigir): troca só os graus bipados e não zera os outros.
  const gravar = async (soBipados = false) => {
    const lentes = porLente.filter(l => marcadas[l.pid] !== false);
    if (!lentes.length) { toast.error('Marque a lente que terminou de contar.'); return; }
    setGravando(true);
    try {
      const mudancas: { pid: string; esf: number; cil: number; adicao: number; olho: string; antes: number; depois: number }[] = [];
      for (const l of lentes) {
        const rows = await fetchAllRows<any>((rf, rt) => supabase.from(tabela).select('esf, cil, adicao, olho, quantidade')
          .eq('tenant_id', tenantId).eq('product_id', l.pid).range(rf, rt));
        const vistos = new Set<string>();
        for (const r of rows) {
          const k = k2(l.pid, r.esf, r.cil, r.adicao, r.olho); vistos.add(k);
          if (soBipados && !(k in dados.contas)) continue;
          const antes = Number(r.quantidade || 0), depois = dados.contas[k] || 0;
          if (antes !== depois) mudancas.push({ pid: l.pid, esf: +r.esf, cil: +r.cil, adicao: +r.adicao, olho: r.olho || '', antes, depois });
        }
        for (const [k, n] of Object.entries(dados.contas)) {
          const x = partes(k); if (x.pid !== l.pid || vistos.has(k)) continue;
          mudancas.push({ pid: l.pid, esf: x.esf, cil: x.cil, adicao: x.adicao, olho: x.olho, antes: 0, depois: n });
        }
      }
      const zeram = mudancas.filter(m => m.depois === 0 && m.antes > 0).length;
      const pl = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
      const resumo = lentes.map(l => `• ${l.nome}: ${pl(l.lentes, 'lente', 'lentes')} em ${pl(l.graus, 'grau', 'graus')}`).join('\n');
      if (!window.confirm(`${soBipados ? 'Gravar SÓ OS GRAUS BIPADOS' : 'Gravar a contagem'} ${onde === 'loja' ? 'da LOJA' : 'do LABORATÓRIO'}?\n\n${resumo}\n\n${mudancas.length} graus mudam de número`
        + (soBipados ? '. Os outros graus ficam como estão.' : (zeram ? `, e ${zeram} graus que tinham lente e não foram bipados vão para 0` : '') + '.'))) { setGravando(false); return; }
      const agora = new Date().toISOString();
      const linhas = mudancas.map(m => ({ tenant_id: tenantId, product_id: m.pid, esf: m.esf, cil: m.cil, adicao: m.adicao, olho: m.olho,
        quantidade: m.depois, updated_at: agora, ...(onde === 'loja' ? { conferir: false } : {}) }));
      for (let i = 0; i < linhas.length; i += 400) {
        const { error } = await supabase.from(tabela).upsert(linhas.slice(i, i + 400), { onConflict: 'tenant_id,product_id,esf,cil,adicao,olho' });
        if (error) throw new Error(error.message);
      }
      const movs = mudancas.map(m => ({ tenant_id: tenantId, product_id: m.pid, esf: m.esf, cil: m.cil, adicao: m.adicao, olho: m.olho,
        delta: m.depois - m.antes, motivo: 'ajuste', obs: 'Contagem com o leitor' }));
      for (let i = 0; i < movs.length; i += 400) {
        const { error } = await supabase.from(tabMov).insert(movs.slice(i, i + 400));
        if (error) throw new Error(error.message);
      }
      const feitas = new Set(lentes.map(l => l.pid));
      setDados(d => ({ contas: Object.fromEntries(Object.entries(d.contas).filter(([k]) => !feitas.has(partes(k).pid))),
        ultimos: d.ultimos.filter(k => !feitas.has(partes(k).pid)) }));
      toast.success(`Contagem gravada ✓ (${mudancas.length} graus atualizados)`, { duration: 5000 });
      aoGravar();
    } catch (e: any) { toast.error('Não gravou: ' + (e?.message || e)); }
    setGravando(false);
  };
  const recomecar = () => { if (window.confirm('Apagar tudo o que foi bipado e começar de novo?')) setDados({ contas: {}, ultimos: [] }); };

  return (
    <div className="card" style={{ padding: 14, marginBottom: 12, borderLeft: '4px solid #6366f1' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <input ref={campo} className="form-input" autoFocus value={codigo} placeholder={`🔫 Bipe os envelopes${lenteDaVez && prod(lenteDaVez) ? ' da ' + prod(lenteDaVez)!.nome : ''}`} disabled={!!codNovo}
          onChange={e => setCodigo(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); bipar(codigo); setCodigo(''); } }}
          style={{ flex: '0 1 240px' }} title="Cada bipe soma 1 lente no grau do envelope" />
        <span style={{ fontSize: 14 }}><b>{total}</b> lentes bipadas</span>
        <div style={{ flex: 1 }} />
        {dados.ultimos.length > 0 && <button className="btn btn-secondary" onClick={desfazer} title="Tira o último bipe">↩ Desfazer o último</button>}
        <button className="btn btn-primary" disabled={!total || gravando} onClick={() => gravar()}>{gravando ? 'Gravando…' : '✅ Gravar contagem'}</button>
      </div>
      {codNovo && <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13.5, marginTop: 10 }}>
        <span>Código novo <b style={{ fontFamily: 'monospace' }}>{codNovo.texto}</b>. Qual lente é? (só desta vez)</span>
        <select className="form-input" value={codNovo.pid} onChange={e => setCodNovo(c => c && { ...c, pid: e.target.value })} style={{ width: 'auto' }}>
          {prods.filter(p => p.tipo === codNovo.lido.tipo).map(p => <option key={p.product_id} value={p.product_id}>{p.nome}</option>)}
        </select>
        <button className="btn btn-primary" disabled={!codNovo.pid} onClick={salvarFamilia}>Salvar</button>
        <button className="btn btn-secondary" onClick={() => setCodNovo(null)}>Cancelar</button>
      </div>}
      {porLente.length > 1 && <div style={{ fontSize: 13, marginTop: 6 }}>{porLente.map(l => `${l.nome}: ${l.lentes}`).join(' · ')}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
        {dados.ultimos.length > 0 && <span>Último: {(() => {
          const x = partes(dados.ultimos[0]); const p = prod(x.pid); return p ? `${p.nome} — ${desc(p.tipo, x)} (agora ${dados.contas[dados.ultimos[0]] || 0})` : ''; })()}</span>}
        <div style={{ flex: 1 }} />
        <button className="btn btn-secondary" style={{ padding: '0 8px', fontSize: 12 }} onClick={() => setMaisOpcoes(v => !v)}>{maisOpcoes ? 'Menos opções ▴' : 'Mais opções ▾'}</button>
      </div>
      {maisOpcoes && <div style={{ marginTop: 8, fontSize: 13.5, borderTop: '1px solid var(--border)', paddingTop: 6 }}>
        {porLente.map(l => <label key={l.pid} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0' }}>
          <input type="checkbox" checked={marcadas[l.pid] !== false} onChange={e => setMarcadas(m => ({ ...m, [l.pid]: e.target.checked }))} />
          <span style={{ flex: 1 }}><b>{l.nome}</b>: {l.lentes} {l.lentes === 1 ? 'lente' : 'lentes'} em {l.graus} {l.graus === 1 ? 'grau' : 'graus'}</span>
        </label>)}
        <div style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 8px' }}>Ao gravar a contagem, nas lentes marcadas o grau que não foi bipado fica zerado.
          Para só corrigir alguns graus, bipe só eles e use "Gravar só os graus bipados".</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" disabled={!total || gravando} onClick={() => gravar(true)}>✏️ Gravar só os graus bipados</button>
          <button className="btn btn-secondary" disabled={!total} onClick={recomecar}>Começar de novo</button>
        </div>
      </div>}
    </div>
  );
}
