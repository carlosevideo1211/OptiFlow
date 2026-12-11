// Estoque do LABORATÓRIO por grau (20/11/2026, pedido do Carlos), dentro da conta da loja: botão "Loja | Laboratório"
// da tela Lentes por grau, só para o dono. Separado do estoque da loja (tabelas lab_*; migração 20261120_laboratorio_estoque).
//  - Enviar para loja: clica nas casas (1 peça por clique) e confirma; o valor é peças x preço do par / 2.
//    Castanho: as lentes entram no estoque da loja na hora. Solar: só registra a saída do laboratório.
//  - Relatório do mês: o que o laboratório vendeu para as lojas (pares e R$, por lente e por loja, graus que mais saíram).
//  - Lista de compra: só os graus que giram (saíram 2+ nos últimos 90 dias), para cobrir N meses; parados ficam de fora.
//  - Viagem (03/12/2026): o que levar de casa para a Castanho (quantidade certa da prateleira + OS que esperam lente da
//    casa); "Levei" registra o envio.
//  - Óticas (Etapa 8, 05/12/2026): as óticas que compram do laboratório (lab_oticas), a nota e o "a ótica pagou". Liga depois da contagem de 21/12 (tabelas lentes_viagem / lentes_quantidade_certa).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { fetchAllRows } from '../lib/fetchAll';
import toast from 'react-hot-toast';
import { toLocalDateStr } from './crediario/crediarioTypes';
import { abrirDocumentoImprimivel } from '../utils/printDoc';
import { carregarViagem, type Viagem as DadosViagem } from '../../supabase/functions/centofin-sync/viagem.ts';
import { AjustesLab, ListaCompraGrande, QuantoSaiu } from './lab/CompraGrandeTelas';
import { ContaLab } from './lab/ContaLabTela';
import { LOJAS, definirOticas, nomeLoja } from './lab/oticasLista';
import { OticasTela } from './lab/OticasTela';
import { FAMILIAS, lerCodigo, type Lido } from './lab/codigoBarras';
import { ContagemPistola, useContagem, chaveContagem } from './lab/ContagemPistola';
import { imprimirGrade } from './lab/gradeImprimir';
import { MovimentosUnico } from './lab/MovimentosUnico';
import { vendasCastanhoComoEnvio } from './lab/estoqueUnico';

interface LabProd { product_id: string; tipo: 'vs' | 'mf'; preco_par: number; nome: string; }
interface Cel { esf: number; cil: number; adicao: number; olho: string; quantidade: number; }
interface ItemEnvio { product_id: string; esf: number; cil: number; adicao: number; olho: string; qtd: number; }
type Modo = 'enviar' | 'entrada' | 'saida' | 'contagem';

// as lojas e óticas para onde o laboratório manda lentes (Etapa 8: as óticas vêm de lab_oticas)
export { LOJAS };
const CILS = [0, -0.25, -0.5, -0.75, -1, -1.25, -1.5, -1.75, -2];
const ADDS = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];
const faixa = (de: number, ate: number) => { const r: number[] = []; const p = de <= ate ? 0.25 : -0.25; for (let v = de; p > 0 ? v <= ate + 1e-9 : v >= ate - 1e-9; v += p) r.push(Math.round(v * 100) / 100); return r; };
const g = (v: number, sinal = true) => (sinal && v > 0 ? '+' : '') + v.toFixed(2).replace('.', ',');
const chave = (e: number, c: number, a: number, o: string) => `${e.toFixed(2)}|${c.toFixed(2)}|${a.toFixed(2)}|${o}`;
const R$ = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pares = (pecas: number) => (pecas / 2).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const descGrau = (tipo: string, e: number, c: number, a: number, o: string) =>
  tipo === 'mf' ? `esf ${g(e)} · adição ${g(a, false)} · ${o}` : `esf ${g(e)} · cil ${g(c)}`;
const NOMES_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const nomeMes = (m: string) => NOMES_MES[+m.slice(5, 7) - 1] + ' de ' + m.slice(0, 4);
const mesAnterior = (m: string) => { const d = new Date(m + '-01T12:00:00'); d.setMonth(d.getMonth() - 1); return toLocalDateStr(d).slice(0, 7); };
// início e fim do mês em UTC (Manaus = UTC-4)
const limitesMes = (m: string) => { const d = new Date(m + '-01T12:00:00'); d.setMonth(d.getMonth() + 1); return { de: `${m}-01T04:00:00Z`, ate: `${toLocalDateStr(d).slice(0, 7)}-01T04:00:00Z` }; };
const CSS_DOC = `body{font-family:Arial,sans-serif;color:#000;font-size:13px} h2{margin:4px 0 2px} h3{margin:14px 0 4px}
  table{border-collapse:collapse;width:100%;margin-bottom:8px} th,td{border:1px solid #000;padding:3px 6px;text-align:left}
  th{background:#eee} td.n,th.n{text-align:right} .muted{color:#555}`;

// unico (08/12/2026): estoque único ligado — a Castanho vende direto deste estoque pela OS (sem envio para ela),
// abas Estoque · Vendas e envios · Movimentos · Dinheiro; a Compra virou o Repor.
export default function LaboratorioLentes({ unico = false }: { unico?: boolean } = {}) {
  const { tenantId } = useAuth();
  // 4 abas (06/12/2026, pedido do Carlos: "as telas não podem ficar poluídas"). Antes eram 7 abas soltas.
  const [aba, setAba] = useState<'vendas' | 'estoque' | 'dinheiro' | 'compra' | 'movimentos'>(unico ? 'estoque' : 'vendas');
  const [sub, setSub] = useState<{ vendas: 'oticas' | 'envios'; dinheiro: 'conta' | 'relatorio'; compra: 'lista' | 'viagem' }>(
    { vendas: 'oticas', dinheiro: 'conta', compra: 'lista' });
  const [mexer, setMexer] = useState(false);
  const [prods, setProds] = useState<LabProd[]>([]);
  const [prodId, setProdId] = useState('');
  const [cels, setCels] = useState<Record<string, Cel>>({});
  const [carregando, setCarregando] = useState(true);
  const [modo, setModo] = useState<Modo>('enviar');
  const [cesta, setCesta] = useState<ItemEnvio[]>([]);
  const [loja, setLoja] = useState(unico ? '' : 'castanho');
  const lojasEnvio = () => unico ? LOJAS.filter(l => l.id !== 'castanho') : LOJAS;
  useEffect(() => { if (unico && (!loja || loja === 'castanho')) setLoja(lojasEnvio()[0]?.id || ''); });  // eslint-disable-line react-hooks/exhaustive-deps
  const [obs, setObs] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [dataEnvio, setDataEnvio] = useState(toLocalDateStr());   // dia da venda (para lançar vendas de dias passados)
  const [, setVersaoLojas] = useState(0);
  const carregarOticas = async () => {
    const { data, error } = await supabase.from('lab_oticas').select('chave, nome, whatsapp, inicio, ativo').eq('tenant_id', tenantId);
    if (!error) { definirOticas((data || []) as any); setVersaoLojas(v => v + 1); }
  };
  const [verAjustes, setVerAjustes] = useState(false);
  const [versaoAj, setVersaoAj] = useState(0);   // muda ao salvar os Ajustes: recarrega lista e relatório
  const prod =prods.find(p => p.product_id === prodId);
  // 10/12/2026 (pedido do Carlos): a tabela mostra "Minha contagem" (o que foi bipado, começa zerada), "Estoque atual"
  // ou "Em falta" (quantas faltam para o mínimo da prateleira dos Ajustes).
  const cont = useContagem('lab');
  const [vista, setVista] = useState<'minha' | 'estoque' | 'falta'>('estoque');
  const [minimo, setMinimo] = useState({ vs: 2, mf: 1 });
  const contando = mexer && modo === 'contagem';
  useEffect(() => { setVista(v => contando ? 'minha' : v === 'minha' ? 'estoque' : v); }, [contando]);
  useEffect(() => { if (!tenantId) return;
    supabase.from('lentes_viagem').select('minimo_vs, minimo_mf').eq('tenant_id', tenantId).maybeSingle().then(({ data }: any) => {
      if (data) setMinimo({ vs: Number(data.minimo_vs ?? 2), mf: Number(data.minimo_mf ?? 1) }); });
  }, [tenantId, versaoAj]);
  // 10/12/2026 (Carlos): casa vazia na grade = grau que nunca teve lente = acabou (conta como 0 e como falta)
  const faltaDe = (q: number | null) => !prod ? 0 : Math.max(0, (prod.tipo === 'mf' ? minimo.mf : minimo.vs) - Math.max(0, q ?? 0));
  const valorVista = (e: number, c: number, a: number, o: string): number | null => {
    if (!prod) return null;
    if (vista === 'minha') return cont.dados.contas[chaveContagem(prod.product_id, e, c, a, o)] || null;
    const q = cels[chave(e, c, a, o)]?.quantidade ?? 0;
    return vista === 'falta' ? (faltaDe(q) || null) : q;
  };
  const prodDe = (id: string) => prods.find(p => p.product_id === id);

  useEffect(() => {
    if (!tenantId) return;
    carregarOticas();
    (async () => {
      const { data, error } = await supabase.from('lab_produto').select('product_id, tipo, preco_par').eq('tenant_id', tenantId);
      if (error) { toast.error(error.message); setCarregando(false); return; }
      const ids = (data || []).map((r: any) => r.product_id);
      const { data: ps } = ids.length ? await supabase.from('products').select('id, name').in('id', ids) : { data: [] as any[] };
      const nomes: Record<string, string> = {}; (ps || []).forEach((p: any) => { nomes[p.id] = p.name.trim(); });
      const lista = (data || []).map((r: any) => ({ product_id: r.product_id, tipo: r.tipo, preco_par: +r.preco_par, nome: nomes[r.product_id] || '?' }))
        .sort((a: LabProd, b: LabProd) => a.nome.localeCompare(b.nome));
      setProds(lista);
      if (lista.length) setProdId(lista[0].product_id); else setCarregando(false);
    })();
  }, [tenantId]);

  const carregar = async () => {
    if (!tenantId || !prodId) return;
    setCarregando(true);
    const rows = await fetchAllRows<any>((rf, rt) => supabase.from('lab_grade').select('esf, cil, adicao, olho, quantidade')
      .eq('tenant_id', tenantId).eq('product_id', prodId).range(rf, rt));
    const m: Record<string, Cel> = {};
    rows.forEach(r => { const c = { ...r, esf: +r.esf, cil: +r.cil, adicao: +r.adicao }; m[chave(c.esf, c.cil, c.adicao, c.olho)] = c; });
    setCels(m); setCarregando(false);
  };
  useEffect(() => { carregar(); }, [prodId]);  // eslint-disable-line react-hooks/exhaustive-deps

  const naCesta = (pid: string, e: number, c: number, a: number, o: string) =>
    cesta.find(i => i.product_id === pid && chave(i.esf, i.cil, i.adicao, i.olho) === chave(e, c, a, o))?.qtd || 0;
  const porNaCesta = (it: Omit<ItemEnvio, 'qtd'>, d: number) => setCesta(cs => {
    const k = chave(it.esf, it.cil, it.adicao, it.olho);
    const i = cs.findIndex(x => x.product_id === it.product_id && chave(x.esf, x.cil, x.adicao, x.olho) === k);
    if (i < 0) return d > 0 ? [...cs, { ...it, qtd: d }] : cs;
    const q = cs[i].qtd + d;
    return q > 0 ? cs.map((x, j) => j === i ? { ...x, qtd: q } : x) : cs.filter((_, j) => j !== i);
  });

  const clicar = async (esf: number, cil: number, adicao: number, olho: string) => {
    if (!prod) return;
    if (modo === 'enviar') { porNaCesta({ product_id: prod.product_id, esf, cil, adicao, olho }, 1); return; }
    const atual = cels[chave(esf, cil, adicao, olho)];
    const q0 = atual?.quantidade ?? 0;
    const desc = `${prod.nome} — ${descGrau(prod.tipo, esf, cil, adicao, olho === 'R' ? 'direito (R)' : 'esquerdo (L)')}\nTem agora no laboratório: ${q0}`;
    const pergunta = modo === 'entrada' ? 'Quantas lentes ENTRARAM (compra do fornecedor)?' : modo === 'saida' ? 'Quantas lentes SAÍRAM (quebra, defeito, devolução)?' : 'Quantidade CONTADA na prateleira do laboratório agora:';
    const txt = window.prompt(`${desc}\n\n${pergunta}`, modo === 'contagem' ? String(q0) : '1');
    if (txt === null) return;
    const n = parseInt(txt, 10);
    if (Number.isNaN(n) || n < 0) { toast.error('Digite um número inteiro (0 ou mais).'); return; }
    let motivoObs = '';
    if (modo === 'saida') { const m = window.prompt('Motivo (opcional): quebra, defeito, devolução…', 'quebra'); if (m === null) return; motivoObs = m.trim().slice(0, 80); }
    const nova = modo === 'entrada' ? q0 + n : modo === 'saida' ? q0 - n : n;
    const delta = nova - q0;
    if (!delta) return;
    const { error } = await supabase.from('lab_grade').upsert({ tenant_id: tenantId, product_id: prod.product_id, esf, cil, adicao, olho, quantidade: nova,
      updated_at: new Date().toISOString() }, { onConflict: 'tenant_id,product_id,esf,cil,adicao,olho' });
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    await supabase.from('lab_mov').insert({ tenant_id: tenantId, product_id: prod.product_id, esf, cil, adicao, olho, delta,
      motivo: modo === 'contagem' ? 'ajuste' : modo, obs: modo === 'contagem' ? 'Contagem na prateleira' : motivoObs });
    toast.success(modo === 'entrada' ? `+${n} entrada ✓` : modo === 'saida' ? `−${n} saída ✓` : 'Contagem salva ✓');
    carregar();
  };

  // Preenche a cesta com o que a Castanho vendeu nas OS desde o último envio do laboratório para ela.
  const reporCastanho = async () => {
    const { data: ult } = await supabase.from('lab_envios').select('created_at').eq('tenant_id', tenantId).eq('loja', 'castanho')
      .eq('desfeito', false).order('created_at', { ascending: false }).limit(1);
    let desde = ult?.[0]?.created_at as string | undefined;
    if (!desde) {
      const d = window.prompt('Ainda não há envio para a Castanho no sistema.\nRepor o que ela vendeu desde qual data? (dd/mm/aaaa)',
        new Date(Date.now() - 7 * 864e5).toLocaleDateString('pt-BR'));
      if (!d) return;
      const [dd, mm, aa] = d.split('/');
      if (!aa) { toast.error('Data inválida.'); return; }
      desde = `${aa}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}T04:00:00Z`;
    }
    const ids = prods.map(p => p.product_id);
    const rows = await fetchAllRows<any>((rf, rt) => supabase.from('lentes_grade_mov').select('product_id, esf, cil, adicao, olho, delta')
      .eq('tenant_id', tenantId).eq('motivo', 'os').in('product_id', ids).gte('created_at', desde!).range(rf, rt));
    if (!rows.length) { toast('A Castanho não vendeu estas lentes desde ' + new Date(desde).toLocaleDateString('pt-BR') + '.'); return; }
    const novos: ItemEnvio[] = [];
    rows.forEach(r => {
      const it = { product_id: r.product_id, esf: +r.esf, cil: +r.cil, adicao: +r.adicao, olho: r.olho };
      const k = chave(it.esf, it.cil, it.adicao, it.olho);
      const ex = novos.find(x => x.product_id === it.product_id && chave(x.esf, x.cil, x.adicao, x.olho) === k);
      if (ex) ex.qtd += -r.delta; else novos.push({ ...it, qtd: -r.delta });
    });
    setLoja('castanho');
    setCesta(novos.filter(x => x.qtd > 0));
    toast.success(`Lista preenchida com o que a Castanho vendeu desde ${new Date(desde).toLocaleDateString('pt-BR')}. Confira e confirme.`);
  };

  // ---- Foto dos envelopes (substitui a "reposição" pelo WhatsApp do MEI, 20/11/2026) ----
  const [lendo, setLendo] = useState('');
  const [naoAchei, setNaoAchei] = useState<string[]>([]);
  const reduzir = (f: File) => new Promise<string>((ok, erro) => {
    const img = new Image(); const url = URL.createObjectURL(f);
    img.onload = () => {
      const max = 1800, k = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
      cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
      ok(cv.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.onerror = () => erro(new Error('Não abri a foto ' + f.name)); img.src = url;
  });
  // Lente lida -> lente do laboratório: mesmo tipo (vs/mf), foto e filtro azul; sem foto, decide pelo antirreflexo.
  const acharProduto = (l: any): LabProd | undefined => {
    const cand = prods.filter(p => {
      const t = new Set(p.nome.toLowerCase().split(/[^a-z0-9]+/));
      return p.tipo === l.tipo && t.has('foto') === !!l.foto && (t.has('blu') || t.has('blue')) === !!l.azul;
    });
    if (cand.length <= 1) return cand[0];
    const comAr = cand.filter(p => /\bar\b/i.test(p.nome) === !!l.ar);
    return (comAr.length ? comAr : cand).sort((a, b) => a.nome.length - b.nome.length)[0];
  };
  const lerFotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const lista = Array.from(files); const novos: ItemEnvio[] = []; const sem: string[] = []; let total = 0;
    for (let i = 0; i < lista.length; i++) {
      const f = lista[i];
      const n = window.prompt(`Foto ${i + 1} de ${lista.length}: quantos envelopes tem nela?\n(Deixe em branco se não souber: o sistema conta.)`, '');
      if (n === null) continue;
      setLendo(`Lendo a foto ${i + 1} de ${lista.length}…`);
      try {
        const imagem = await reduzir(f);
        const { data, error } = await supabase.functions.invoke('ler-envelopes', { body: { imagem, mime: 'image/jpeg', envelopes: parseInt(n, 10) || 0 } });
        if (error || data?.error) throw new Error(data?.error || error?.message);
        for (const l of (data?.lentes || []) as any[]) {
          total++;
          const p = acharProduto(l);
          const grau = descGrau(l.tipo, +l.esf, +l.cil, +l.adicao, l.olho || '?');
          const nomeL = `${l.tipo === 'mf' ? 'Progressiva' : 'Visão simples'}${l.foto ? ' foto' : ''}${l.azul ? ' blue' : ''}${!l.foto && l.ar ? ' AR' : ''}`;
          if (!p) { sem.push(`${nomeL} — ${grau}: não tem essa lente no estoque do laboratório`); continue; }
          if (p.tipo === 'mf' && !['R', 'L'].includes(l.olho)) { sem.push(`${p.nome} — ${grau}: não li se é R ou L`); continue; }
          const it = { product_id: p.product_id, esf: +l.esf, cil: p.tipo === 'mf' ? 0 : +l.cil, adicao: p.tipo === 'mf' ? +l.adicao : 0, olho: p.tipo === 'mf' ? l.olho : '' };
          const k = chave(it.esf, it.cil, it.adicao, it.olho);
          const ex = novos.find(x => x.product_id === it.product_id && chave(x.esf, x.cil, x.adicao, x.olho) === k);
          if (ex) ex.qtd++; else novos.push({ ...it, qtd: 1 });
        }
      } catch (e: any) { toast.error(`Foto ${i + 1}: ${e.message || e}`); }
    }
    setLendo('');
    novos.forEach(it => porNaCesta(it, it.qtd));
    setNaoAchei(sem); setModo('enviar');
    if (total) toast.success(`Li ${total} envelope(s). Confira a lista, escolha a loja e confirme.`, { duration: 6000 });
    else toast.error('Não achei envelope de lente. Tire a foto de perto, com o grau aparecendo.');
  };
  // ---- Código de barras pela pistola (07/12/2026): cada bipe põe 1 lente no envio ----
  const [codigo, setCodigo] = useState('');
  const [familias, setFamilias] = useState<Record<string, string>>({});   // família do código -> lente do laboratório
  const [codNovo, setCodNovo] = useState<{ lido: Lido; texto: string; pid: string } | null>(null);
  const campoCodigo = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!codNovo) campoCodigo.current?.focus(); }, [codNovo]);   // volta o cursor para a pistola
  useEffect(() => { if (!tenantId) return;
    supabase.from('lab_codigo_familia').select('familia, product_id').eq('tenant_id', tenantId).then(({ data }) => {
      const m: Record<string, string> = {}; (data || []).forEach((r: any) => { m[r.familia] = r.product_id; }); setFamilias(m); });
  }, [tenantId]);
  const porLido = (l: Lido, pid: string) => {
    const p = prodDe(pid); if (!p) return;
    const it = p.tipo === 'mf' ? { product_id: pid, esf: l.esf, cil: 0, adicao: l.adicao, olho: l.olho }
      : { product_id: pid, esf: l.esf, cil: l.cil, adicao: 0, olho: '' };
    if (p.tipo === 'mf' && !['R', 'L'].includes(it.olho)) { toast.error('Esse código não diz se é R ou L. Clique na casa certa da tabela.'); return; }
    porNaCesta(it, 1); setModo('enviar');
    toast.success(`+1 ${p.nome} — ${descGrau(p.tipo, it.esf, it.cil, it.adicao, it.olho)}`, { id: 'bipe' });
  };
  const bipar = (texto: string) => {
    const t = texto.trim(); if (!t) return;
    const l = lerCodigo(t);
    if (!l) { toast.error(`Não entendi o código "${t}". Use a foto ou clique na casa da tabela.`); return; }
    const pid = familias[l.familia];
    if (pid && prodDe(pid)) { porLido(l, pid); return; }
    // família nova: pergunta uma vez qual lente é (já deixa escolhida a mais provável)
    const f = FAMILIAS[l.familia];
    const sugerida = f ? acharProduto(f) : undefined;
    setCodNovo({ lido: l, texto: t, pid: sugerida?.product_id || prods.find(p => p.tipo === l.tipo)?.product_id || '' });
  };
  const salvarFamilia = async () => {
    if (!codNovo?.pid) return;
    const { error } = await supabase.from('lab_codigo_familia').upsert({ tenant_id: tenantId, familia: codNovo.lido.familia,
      product_id: codNovo.pid, updated_at: new Date().toISOString() }, { onConflict: 'tenant_id,familia' });
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    setFamilias(m => ({ ...m, [codNovo.lido.familia]: codNovo.pid }));
    porLido(codNovo.lido, codNovo.pid); setCodNovo(null);
  };

  const trocarProduto = (n: number, pid: string) => setCesta(cs => {
    const it = { ...cs[n], product_id: pid }; const resto = cs.filter((_, j) => j !== n);
    const k = chave(it.esf, it.cil, it.adicao, it.olho);
    const i = resto.findIndex(x => x.product_id === pid && chave(x.esf, x.cil, x.adicao, x.olho) === k);
    return i < 0 ? [...resto, it] : resto.map((x, j) => j === i ? { ...x, qtd: x.qtd + it.qtd } : x);
  });

  const totCesta = cesta.reduce((s, i) => ({ pecas: s.pecas + i.qtd, valor: s.valor + i.qtd * (prodDe(i.product_id)?.preco_par || 0) / 2 }), { pecas: 0, valor: 0 });

  const confirmarEnvio = async () => {
    if (!cesta.length) return;
    const lj = LOJAS.find(l => l.id === loja)!;
    const extra = loja === 'castanho' ? '\nAs lentes já entram no estoque da loja Castanho.' : `\nA ${lj.curto} compra pelo preço da tabela: entra na conta dela (Vendas → Óticas e notas).`;
    const dia = dataEnvio && dataEnvio !== toLocalDateStr() ? `\nDia da venda: ${dataEnvio.split('-').reverse().join('/')}` : '';
    if (!window.confirm(`Enviar para ${lj.nome}:\n${totCesta.pecas} lentes (${pares(totCesta.pecas)} pares) = ${R$(totCesta.valor)}${extra}${dia}\n\nConfirmar?`)) return;
    if (await registrarEnvio(loja, cesta, obs.trim(), dataEnvio)) { setCesta([]); setObs(''); setDataEnvio(toLocalDateStr()); }
  };
  // Registra o envio (tira de casa; na Castanho põe na loja) e imprime a folha. Usado pela cesta e pelo "Levei" da viagem.
  const registrarEnvio = async (lojaId: string, itens: ItemEnvio[], texto: string, dia?: string): Promise<boolean> => {
    const lj = LOJAS.find(l => l.id === lojaId)!;
    setEnviando(true);
    const passado = !!dia && dia < toLocalDateStr();
    const { data, error } = await supabase.rpc('lab_enviar', { p_loja: lj.id, p_loja_nome: lj.nome, p_itens: itens, p_obs: texto,
      ...(passado ? { p_data: dia } : {}) });
    setEnviando(false);
    if (error) { toast.error('Não registrou: ' + error.message); return false; }
    toast.success(`Envio nº ${data.numero} registrado ✓`);
    imprimirGuia({ numero: data.numero, loja_nome: lj.nome, created_at: passado ? `${dia}T16:00:00Z` : new Date().toISOString(), obs: texto, valor: data.valor, pecas: data.pecas },
      itens.map(i => ({ ...i, valor_par: prodDe(i.product_id)?.preco_par || 0 })));
    carregar();
    return true;
  };

  // Folha que vai junto com as lentes
  const imprimirGuia = (en: any, itens: (ItemEnvio & { valor_par: number })[]) => {
    const linhas = [...itens].sort((a, b) => (prodDe(a.product_id)?.nome || '').localeCompare(prodDe(b.product_id)?.nome || '') || a.esf - b.esf || a.adicao - b.adicao || a.cil - b.cil);
    const html = `<h2>Laboratório Evangelista — Envio nº ${en.numero}</h2>
      <div>Para: <b>${en.loja_nome}</b> · ${new Date(en.created_at).toLocaleString('pt-BR')}${en.obs ? ' · ' + en.obs : ''}</div>
      <table style="margin-top:8px"><thead><tr><th>Lente</th><th>Grau</th><th class="n">Peças</th><th class="n">Pares</th><th class="n">Preço do par</th><th class="n">Valor</th><th>Conferido</th></tr></thead>
      <tbody>${linhas.map(i => { const p = prodDe(i.product_id); return `<tr><td>${p?.nome || '?'}</td><td>${descGrau(p?.tipo || 'vs', i.esf, i.cil, i.adicao, i.olho)}</td>
        <td class="n">${i.qtd}</td><td class="n">${pares(i.qtd)}</td><td class="n">${R$(i.valor_par)}</td><td class="n">${R$(i.qtd * i.valor_par / 2)}</td><td></td></tr>`; }).join('')}</tbody>
      <tfoot><tr><th colspan="2">TOTAL</th><th class="n">${en.pecas}</th><th class="n">${pares(en.pecas)}</th><th></th><th class="n">${R$(+en.valor)}</th><th></th></tr></tfoot></table>
      <div style="margin-top:30px">Recebido por: ______________________________ Data: ___/___/______</div>`;
    abrirDocumentoImprimivel({ title: `Envio ${en.numero} do laboratório`, filename: `envio_laboratorio_${en.numero}.pdf`, css: CSS_DOC, body: html,
      excel: { filename: `envio_laboratorio_${en.numero}.xlsx` } });
  };

  const total = Object.values(cels).reduce((s, c) => s + Math.max(0, c.quantidade), 0);
  const casasGrade: [number, number, number, string][] = !prod ? [] : prod.tipo === 'mf'
    ? faixa(0, 3).flatMap(e => ADDS.flatMap(a => ['R', 'L'].map(o => [e, 0, a, o] as [number, number, number, string])))
    : [...faixa(0, 6), ...faixa(-0.25, -6)].flatMap(e => CILS.map(c => [e, c, 0, ''] as [number, number, number, string]));
  const zerados = casasGrade.filter(([e, c, a, o]) => (cels[chave(e, c, a, o)]?.quantidade ?? 0) <= 0).length;
  const th = { border: '1px solid var(--border)', padding: '4px 6px', fontSize: 11.5, background: 'var(--bg-input)', whiteSpace: 'nowrap' } as const;
  const celula = (e: number, c: number, a: number, o: string) => {
    const v = cels[chave(e, c, a, o)], q = v?.quantidade ?? null, nc = prod ? naCesta(prod.product_id, e, c, a, o) : 0;
    const base = { border: '1px solid var(--border)', textAlign: 'center', cursor: 'pointer', padding: '4px 2px', minWidth: 34, fontWeight: 700 } as const;
    if (vista === 'minha' && prod) {
      const kk = chaveContagem(prod.product_id, e, c, a, o), n = cont.dados.contas[kk] || 0, ult = cont.dados.ultimos[0] === kk;
      return <td key={o + a + c} onClick={() => cont.mudar(kk, 1)} onContextMenu={ev => { ev.preventDefault(); cont.mudar(kk, -1); }}
        title={`${descGrau(prod.tipo, e, c, a, o)}
Bipadas: ${n} (clique soma 1, botão direito tira 1)
No sistema: ${q ?? 0}`}
        style={{ ...base, background: ult ? '#fde68a' : 'transparent', color: ult ? '#713f12' : undefined, outline: ult ? '2px solid #d97706' : undefined, outlineOffset: -2 }}>{n || ''}</td>;
    }
    if (vista === 'falta') {
      const f = faltaDe(q);
      return <td key={o + a + c} onClick={() => mexer && clicar(e, c, a, o)} title={`${descGrau(prod?.tipo || 'vs', e, c, a, o)}
Tem: ${q ?? 0}${f ? ` · faltam ${f} para o mínimo` : ''}`}
        style={{ ...base, cursor: mexer ? 'pointer' : 'default', background: !f ? 'transparent' : (q ?? 0) <= 0 ? 'rgba(239,68,68,.25)' : 'rgba(245,158,11,.22)' }}>{f || ''}</td>;
    }
    const cor = (q ?? 0) <= 0 ? 'rgba(239,68,68,.25)' : 'transparent';   // cor só para problema (acabou)
    return <td key={o + a + c} onClick={() => clicar(e, c, a, o)}
      onContextMenu={ev => { if (nc && prod) { ev.preventDefault(); porNaCesta({ product_id: prod.product_id, esf: e, cil: c, adicao: a, olho: o }, -1); } }}
      title={`${descGrau(prod?.tipo || 'vs', e, c, a, o)}\nNo laboratório: ${q ?? 0}${nc ? `\nNo envio: ${nc} (botão direito tira 1)` : ''}`}
      style={{ border: '1px solid var(--border)', textAlign: 'center', cursor: 'pointer', padding: '4px 2px', minWidth: 34, background: cor, fontWeight: 700,
        outline: nc ? '2px solid #6366f1' : undefined, outlineOffset: -2 }}>
      {q ?? 0}{nc ? <sup style={{ color: '#6366f1' }}>−{nc}</sup> : null}</td>;
  };
  const tabelaVS = (titulo: string, esfs: number[]) => (
    <div style={{ overflowX: 'auto', marginBottom: 16 }}>
      <div style={{ fontWeight: 700, margin: '6px 0' }}>{titulo}</div>
      <table style={{ borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead><tr><th style={th}>ESF \ CIL</th>{CILS.map(c => <th key={c} style={th}>{g(c)}</th>)}</tr></thead>
        <tbody>{esfs.map(e => <tr key={e}><th style={th}>{g(e)}</th>{CILS.map(c => celula(e, c, 0, ''))}</tr>)}</tbody>
      </table></div>);
  const tabelaMF = () => (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead><tr><th style={th} rowSpan={2}>ESF</th>{ADDS.map(a => <th key={a} style={th} colSpan={2}>Adição {g(a, false)}</th>)}</tr>
          <tr>{ADDS.map(a => ['R', 'L'].map(o => <th key={a + o} style={th}>{o}</th>))}</tr></thead>
        <tbody>{faixa(0, 3).map(e => <tr key={e}><th style={th}>{g(e)}</th>{ADDS.map(a => ['R', 'L'].map(o => celula(e, 0, a, o)))}</tr>)}</tbody>
      </table></div>);
  const seg = <T extends string>(atual: T, set: (v: T) => void, ops: [T, string][]) => (
    <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden', flexWrap: 'wrap' }}>
      {ops.map(([k, t]) => <button key={k} onClick={() => set(k)} style={{ padding: '6px 10px', border: 'none', cursor: 'pointer', fontSize: 12.5, fontWeight: 600,
        background: atual === k ? '#6366f1' : 'transparent', color: atual === k ? '#fff' : 'var(--text-muted)' }}>{t}</button>)}
    </div>);
  const btnAba = (k: typeof aba, t: string) => <button onClick={() => setAba(k)} style={{ padding: '9px 16px', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13, background: aba === k ? '#0e7490' : 'transparent', color: aba === k ? 'white' : 'var(--text-muted)', borderRadius: '6px 6px 0 0' }}>{t}</button>;

  const btnSub = <K extends keyof typeof sub>(k: K, ops: [typeof sub[K], string][]) => (
    <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>{ops.map(([v, t]) => <button key={String(v)} onClick={() => setSub(s => ({ ...s, [k]: v }))}
      style={{ padding: '5px 12px', borderRadius: 14, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', border: '1px solid var(--border)',
        background: sub[k] === v ? 'var(--bg-input)' : 'transparent', color: sub[k] === v ? 'var(--text)' : 'var(--text-muted)' }}>{t}</button>)}</div>);
  const foto = (
        <div className="card" style={{ padding: 18, marginBottom: 12, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', borderLeft: '4px solid #0e7490' }}>
          <label className="btn btn-primary" style={{ cursor: lendo ? 'wait' : 'pointer', margin: 0, fontSize: 15, padding: '10px 18px' }}>
            📷 Lançar venda pela foto
            <input type="file" accept="image/*" multiple hidden disabled={!!lendo} onChange={e => { lerFotos(e.target.files); e.target.value = ''; }} />
          </label>
          <input ref={campoCodigo} className="form-input" autoFocus value={codigo} placeholder="🔫 Bipe o código do envelope" disabled={!!codNovo}
            onChange={e => setCodigo(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' || (e.ctrlKey && ['j', 'm'].includes(e.key.toLowerCase()))) { e.preventDefault(); bipar(codigo); setCodigo(''); } }}
            style={{ flex: '0 1 240px' }} title="Com a pistola: cada bipe põe 1 lente no envio" />
          <span style={{ fontSize: 13, color: 'var(--text-muted)', flex: 1 }}>{lendo || 'Bipe ou tire a foto dos envelopes. Você confere, escolhe para quem e confirma.'}</span>
          {!unico && <button className="btn btn-secondary" onClick={reporCastanho} title="Coloca no envio as lentes que a Castanho vendeu nas OS desde o último envio">🔁 Repor a Castanho</button>}
          {codNovo && <div style={{ flexBasis: '100%', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13.5, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
            <span>Código novo <b style={{ fontFamily: 'monospace' }}>{codNovo.texto}</b>. Qual lente é? (só desta vez)</span>
            <select className="form-input" value={codNovo.pid} onChange={e => setCodNovo(c => c && { ...c, pid: e.target.value })} style={{ width: 'auto' }}>
              {prods.filter(p => p.tipo === codNovo.lido.tipo).map(p => <option key={p.product_id} value={p.product_id}>{p.nome}</option>)}
            </select>
            <button className="btn btn-primary" disabled={!codNovo.pid} onClick={salvarFamilia}>Salvar</button>
            <button className="btn btn-secondary" onClick={() => setCodNovo(null)}>Cancelar</button>
          </div>}
        </div>
  );

  if (!carregando && !prods.length) return <div className="card" style={{ padding: 30, textAlign: 'center', color: 'var(--text-muted)' }}>O estoque do laboratório ainda não foi carregado.</div>;

  return (
    <div>
      <div style={{ display: 'flex', gap: 0, marginBottom: 14, borderBottom: '2px solid var(--border)', flexWrap: 'wrap' }}>
        {unico ? <>{btnAba('estoque', '📦 Estoque')}{btnAba('vendas', '🛒 Vendas e envios')}{btnAba('movimentos', '📋 Movimentos')}{btnAba('dinheiro', '💰 Dinheiro')}</>
          : <>{btnAba('vendas', '🛒 Vendas')}{btnAba('estoque', '📦 Estoque')}{btnAba('dinheiro', '💰 Dinheiro')}{btnAba('compra', '🧳 Compra')}</>}
        <div style={{ flex: 1 }} />
        <button onClick={() => setVerAjustes(v => !v)} title="Preços de compra, data do pedido, fornecedor local e mínimo da prateleira"
          style={{ padding: '9px 12px', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13, background: verAjustes ? '#0e7490' : 'transparent', color: verAjustes ? 'white' : 'var(--text-muted)', borderRadius: '6px 6px 0 0' }}>⚙️ Ajustes</button>
      </div>
      {verAjustes && <AjustesLab key={versaoAj} prods={prods} aoFechar={() => { setVerAjustes(false); setVersaoAj(v => v + 1); }} />}
      {aba === 'vendas' && foto}
        {naoAchei.length > 0 && <div className="card" style={{ padding: 12, marginBottom: 12, borderLeft: '4px solid #f59e0b', fontSize: 13 }}>
          <b>⚠️ Ficaram fora do envio ({naoAchei.length}):</b> confira e, se for o caso, clique na casa certa da tabela.
          <button className="btn btn-secondary" style={{ float: 'right', padding: '0 8px' }} onClick={() => setNaoAchei([])}>ok</button>
          {naoAchei.map((t, i) => <div key={i}>• {t}</div>)}
        </div>}
        {cesta.length > 0 && (aba === 'vendas' || aba === 'estoque') && <div className="card" style={{ padding: 14, marginBottom: 12, borderTop: '3px solid #6366f1' }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
            <b>Envio para</b>
            {seg<string>(loja, setLoja, lojasEnvio().map(l => [l.id, l.curto] as [string, string]))}
            <span><b>{totCesta.pecas}</b> lentes · <b>{pares(totCesta.pecas)}</b> pares · <b style={{ color: '#22c55e' }}>{R$(totCesta.valor)}</b></span>
            <div style={{ flex: 1 }} />
            <button className="btn btn-secondary" onClick={() => setCesta([])}>Limpar</button>
            <button className="btn btn-primary" disabled={enviando} onClick={confirmarEnvio}>{enviando ? 'Registrando…' : '✅ Confirmar envio e imprimir'}</button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <input className="form-input" placeholder="Observação (opcional): ex. OS 1234, entregue por João" value={obs} onChange={e => setObs(e.target.value)} style={{ flex: '1 1 240px' }} />
            <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>Dia <input className="form-input" type="date" value={dataEnvio} max={toLocalDateStr()}
              onChange={e => setDataEnvio(e.target.value)} style={{ width: 150 }} /></label></div>
          <div style={{ maxHeight: 220, overflowY: 'auto', fontSize: 13 }}>
            {cesta.map((i, n) => { const p = prodDe(i.product_id); const tem = p?.product_id === prodId ? cels[chave(i.esf, i.cil, i.adicao, i.olho)]?.quantidade : undefined;
              return <div key={n} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0', borderTop: '1px solid var(--border)' }}>
                <span style={{ flex: 1 }}>
                  <select value={i.product_id} onChange={e => trocarProduto(n, e.target.value)} className="form-input" title="Lente errada? Troque aqui"
                    style={{ width: 'auto', display: 'inline-block', padding: '2px 6px', fontSize: 13 }}>
                    {prods.filter(x => x.tipo === p?.tipo).map(x => <option key={x.product_id} value={x.product_id}>{x.nome}</option>)}
                  </select> <span style={{ fontFamily: 'monospace' }}>{descGrau(p?.tipo || 'vs', i.esf, i.cil, i.adicao, i.olho)}</span>
                  {tem !== undefined && tem < i.qtd && <span style={{ color: '#ef4444' }}> · só tem {Math.max(0, tem)} no laboratório</span>}</span>
                <button className="btn btn-secondary" style={{ padding: '0 8px' }} onClick={() => porNaCesta(i, -1)}>−</button>
                <b style={{ minWidth: 22, textAlign: 'center' }}>{i.qtd}</b>
                <button className="btn btn-secondary" style={{ padding: '0 8px' }} onClick={() => porNaCesta(i, 1)}>+</button>
                <span style={{ minWidth: 80, textAlign: 'right' }}>{R$(i.qtd * (p?.preco_par || 0) / 2)}</span></div>; })}
          </div>
        </div>}
      {aba === 'vendas' && <>
        {btnSub('vendas', [['oticas', '🏪 Óticas e notas'], ['envios', '🧾 Envios feitos']])}
        {sub.vendas === 'oticas' ? <OticasTela prods={prods} aoMudar={carregarOticas} /> : <Envios prods={prods} imprimirGuia={imprimirGuia} aoDesfazer={carregar} />}
      </>}
      {aba === 'estoque' && <>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          {prods.map(p => <button key={p.product_id} className={p.product_id === prodId ? 'btn btn-primary' : 'btn btn-secondary'} onClick={() => setProdId(p.product_id)}>{p.nome}</button>)}
        </div>
        {prod && <div className="card" style={{ padding: 14 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
            <span><b>{total}</b> lentes ({pares(total)} pares){zerados > 0 && <span style={{ color: '#ef4444' }}> · <b>{zerados}</b> graus zerados</span>}</span>
            <div style={{ flex: 1 }} />
            {mexer ? seg<Modo>(modo, setModo, [['enviar', '📦 Pôr no envio'], ['entrada', '➕ Entrada'], ['saida', '➖ Quebra'], ['contagem', '🔢 Contagem']])
              : <button className="btn btn-secondary" onClick={() => setMexer(true)}>✏️ Mexer no estoque</button>}
          </div>
          {contando && <ContagemPistola onde="lab" prods={prods} aoGravar={() => { carregar(); }} lenteDaVez={prodId} cont={cont} />}
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
            {seg<typeof vista>(vista, setVista, [...(contando ? [['minha', 'Minha contagem'] as [typeof vista, string]] : []), ['estoque', 'Estoque atual'], ['falta', 'Em falta']])}
            <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{vista === 'minha' ? 'O que foi bipado. Clique soma 1 · botão direito tira 1.'
              : vista === 'falta' ? <>Quantas faltam para o mínimo da prateleira (VS {minimo.vs}, MF {minimo.mf} por lado).{!unico && <> <button className="btn btn-secondary" style={{ padding: '0 8px', fontSize: 12 }} onClick={() => setAba('compra')}>ver quanto comprar →</button></>}</>
              : mexer ? (modo === 'enviar' ? 'Cada clique põe 1 lente no envio (botão direito tira).' : 'Cada clique muda 1 lente neste grau.') : ''}</span>
            <div style={{ flex: 1 }} />
            <button className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: 12.5 }} onClick={() => imprimirGrade(prod.nome, prod.tipo, vista === 'minha' ? 'Minha contagem' : vista === 'falta' ? 'Em falta' : 'Estoque atual', valorVista)}>🖨 Imprimir / Excel</button>
          </div>
          {carregando ? <div style={{ padding: 20 }}>Carregando…</div> : prod.tipo === 'vs'
            ? <>{tabelaVS('Esférico positivo (0,00 a +6,00)', faixa(0, 6))}{tabelaVS('Esférico negativo (−0,25 a −6,00)', faixa(-0.25, -6))}</>
            : tabelaMF()}
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}><span style={{ background: 'rgba(239,68,68,.25)', padding: '0 6px' }}>vermelho</span> = acabou</div>
        </div>}
      </>}
      {aba === 'movimentos' && <MovimentosUnico prods={prods} />}
      {aba === 'dinheiro' && <>
        {btnSub('dinheiro', [['conta', '💰 Conta do laboratório'], ['relatorio', '📊 Relatório do mês']])}
        {sub.dinheiro === 'conta' ? <ContaLab key={versaoAj} prods={prods} /> : <><Relatorio prods={prods} /><QuantoSaiu key={versaoAj} prods={prods} /></>}
      </>}
      {aba === 'compra' && <>
        {btnSub('compra', [['lista', '🛒 Lista de compra'], ['viagem', '🧳 Viagem']])}
        {sub.compra === 'lista' ? <ListaCompraGrande key={versaoAj} prods={prods} /> : <ListaViagem prods={prods} enviando={enviando} registrarEnvio={registrarEnvio} />}
      </>}
    </div>
  );
}

// ------- Viagem: o que levar de casa para a Castanho (Etapa 4, 03/12/2026) -------
function ListaViagem({ prods, enviando, registrarEnvio }: { prods: LabProd[]; enviando: boolean;
  registrarEnvio: (loja: string, itens: ItemEnvio[], obs: string) => Promise<boolean> }) {
  const { tenantId } = useAuth();
  const [dados, setDados] = useState<Awaited<ReturnType<typeof carregarViagem>> | null>(null);
  const [tirar, setTirar] = useState<Set<string>>(new Set());
  const carregar = () => { if (!tenantId) return; setDados(null); setTirar(new Set());
    carregarViagem(supabase, tenantId).then(setDados).catch(e => { toast.error('Não carregou a viagem: ' + (e.message || e)); setDados({ ligada: false }); }); };
  useEffect(carregar, [tenantId]);  // eslint-disable-line react-hooks/exhaustive-deps
  const nome = (id: string) => prods.find(p => p.product_id === id)?.nome || '?';
  const tipo = (id: string) => prods.find(p => p.product_id === id)?.tipo || 'vs';
  if (!dados) return <div style={{ padding: 20 }}>Carregando…</div>;
  if (!dados.ligada) return <div className="card" style={{ padding: 20, borderLeft: '4px solid #0e7490' }}>
    <b>🧳 A lista da viagem liga depois da contagem de 21/12.</b>
    <div style={{ color: 'var(--text-muted)', marginTop: 6, fontSize: 13.5 }}>Depois da contagem, o que estiver na prateleira da Castanho vira a quantidade
      certa de cada grau (nunca menos de 1 par). Aí, toda quarta e sexta, esta tela mostra o que levar de casa, as OS que esperam lente e o que não tem em casa.</div></div>;
  const v: DadosViagem = dados.viagem;
  const k = (l: DadosViagem['linhas'][number]) => `${l.motivo}|${l.product_id}|${l.esf}|${l.cil}|${l.adicao}|${l.olho}`;
  const grau = (l: DadosViagem['linhas'][number]) => descGrau(tipo(l.product_id), l.esf, l.cil, l.adicao, l.olho);
  const levar = v.linhas.filter(l => l.leve > 0 && !tirar.has(k(l)));
  const pecas = levar.reduce((s, l) => s + l.leve, 0);
  const os = v.linhas.filter(l => l.motivo === 'os' && l.leve > 0), prat = v.linhas.filter(l => l.motivo === 'prateleira' && l.leve > 0);
  const sem = v.linhas.filter(l => l.semCasa > 0);
  const numsOs = [...new Set(os.flatMap(l => l.os))];
  const hoje = new Date().toLocaleDateString('pt-BR');
  const levei = async () => {
    if (!levar.length) return;
    if (!window.confirm(`Registrar que você levou ${pecas} lentes (${pares(pecas)} pares) para a Castanho?\nElas saem de casa e entram no estoque da loja. A folha sai para imprimir.`)) return;
    const itens: ItemEnvio[] = [];
    levar.forEach(l => { const ex = itens.find(i => i.product_id === l.product_id && chave(i.esf, i.cil, i.adicao, i.olho) === chave(l.esf, l.cil, l.adicao, l.olho));
      if (ex) ex.qtd += l.leve; else itens.push({ product_id: l.product_id, esf: l.esf, cil: l.cil, adicao: l.adicao, olho: l.olho, qtd: l.leve }); });
    if (await registrarEnvio('castanho', itens, `Viagem ${hoje}${numsOs.length ? ' · OS ' + numsOs.join(', ') : ''}`)) carregar();
  };
  const imprimir = () => {
    const tab = (ls: typeof v.linhas, col: (l: DadosViagem['linhas'][number]) => string, titulo: string) => !ls.length ? '' :
      `<h3>${titulo}</h3><table><thead><tr><th>Lente</th><th>Grau</th><th class="n">Peças</th><th>Separado</th></tr></thead><tbody>
      ${ls.map(l => `<tr><td>${nome(l.product_id)}</td><td>${grau(l)}${l.os.length ? ' · OS ' + l.os.join(', ') : ''}</td><td class="n">${col(l)}</td><td></td></tr>`).join('')}</tbody></table>`;
    abrirDocumentoImprimivel({ title: `Viagem ${hoje}`, filename: `viagem_${toLocalDateStr()}.pdf`, css: CSS_DOC, body:
      `<h2>Viagem para a Castanho — ${hoje}</h2><div class="muted">Levar ${pecas} lentes (${pares(pecas)} pares).</div>
      ${tab(os, l => String(l.leve), '👓 Para as OS que esperam lente')}${tab(prat, l => String(l.leve), '🧳 Repor a prateleira')}
      ${tab(sem, l => String(l.semCasa), '❌ Não tem em casa (comprar no fornecedor local ou esperar a compra grande)')}`,
      excel: { filename: `viagem_${toLocalDateStr()}.xlsx` } });
  };
  const bloco = (titulo: string, cor: string, ls: typeof v.linhas, qtd: (l: DadosViagem['linhas'][number]) => number, marcar: boolean, vazio: string) => (
    <div className="card" style={{ padding: 14, marginBottom: 12, borderLeft: `4px solid ${cor}` }}>
      <b>{titulo} ({ls.reduce((s, l) => s + qtd(l), 0)} lentes)</b>
      {!ls.length && <div style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 6 }}>{vazio}</div>}
      <div style={{ maxHeight: 380, overflowY: 'auto', marginTop: 6 }}>{ls.map(l => <label key={k(l)} style={{ display: 'flex', gap: 8, alignItems: 'center',
        padding: '4px 0', borderTop: '1px solid var(--border)', fontSize: 13, opacity: marcar && tirar.has(k(l)) ? .45 : 1, cursor: marcar ? 'pointer' : 'default' }}>
        {marcar && <input type="checkbox" checked={!tirar.has(k(l))} onChange={() => setTirar(t => { const n = new Set(t); if (n.has(k(l))) n.delete(k(l)); else n.add(k(l)); return n; })} />}
        <span style={{ flex: 1 }}>{nome(l.product_id)} — <span style={{ fontFamily: 'monospace' }}>{grau(l)}</span>
          {l.os.length > 0 && <span style={{ color: 'var(--text-muted)' }}> · OS {l.os.join(', ')}</span>}
          {l.motivo === 'prateleira' && <span style={{ color: 'var(--text-muted)' }}> · loja tem {l.loja}, o certo é {l.certa}</span>}</span>
        <b>{qtd(l)}</b></label>)}</div>
    </div>);
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 12, marginBottom: 12 }}>
        <div className="card" style={{ padding: 14 }}><div style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>Levar para a Castanho</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#0e7490' }}>{pecas} lentes</div><div>{pares(pecas)} pares</div></div>
        <div className="card" style={{ padding: 14 }}><div style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>OS esperando lente de casa</div>
          <div style={{ fontSize: 24, fontWeight: 800 }}>{v.osEsperando}</div></div>
        <div className="card" style={{ padding: 14 }}><div style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>Não tem em casa</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: v.semCasa ? '#ef4444' : 'var(--text-muted)' }}>{v.semCasa} lentes</div></div>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>OS desde {new Date(dados.desde).toLocaleString('pt-BR')} (última viagem). Desmarque o que não for levar.</span>
        <div style={{ flex: 1 }} />
        <button className="btn btn-secondary" onClick={imprimir}>🖨️ Imprimir a lista</button>
        <button className="btn btn-primary" disabled={enviando || !levar.length} onClick={levei}>{enviando ? 'Registrando…' : `✅ Levei (${pecas})`}</button>
      </div>
      {bloco('👓 Para as OS que esperam lente', '#6366f1', os, l => l.leve, true, 'Nenhuma OS esperando lente que só fica em casa.')}
      {bloco('🧳 Repor a prateleira', '#0e7490', prat, l => l.leve, true, 'A prateleira da Castanho está completa.')}
      {bloco('❌ Não tem em casa', '#ef4444', sem, l => l.semCasa, false, 'Tudo o que falta tem em casa.')}
    </div>
  );
}

// ------- Relatório do mês: o que o laboratório vendeu para as lojas -------
function Relatorio({ prods }: { prods: LabProd[] }) {
  const { tenantId } = useAuth();
  const [mes, setMes] = useState(toLocalDateStr().slice(0, 7));
  const [movs, setMovs] = useState<any[]>([]);
  const [movsAnt, setMovsAnt] = useState<any[]>([]);
  const [carregando, setCarregando] = useState(true);
  // estoque único ligado: a Castanho não tem mais envio; as vendas dela pelas OS entram aqui com o preço do par
  const buscar = async (m: string) => { const l = limitesMes(m);
    const [env, cast] = await Promise.all([
      fetchAllRows<any>((rf, rt) => supabase.from('lab_mov').select('product_id, esf, cil, adicao, olho, delta, loja, valor_par')
        .eq('tenant_id', tenantId).eq('motivo', 'envio').gte('created_at', l.de).lt('created_at', l.ate).range(rf, rt)),
      vendasCastanhoComoEnvio(tenantId!, l.de, l.ate)]);
    return [...env, ...cast]; };
  useEffect(() => { if (!tenantId) return; (async () => {
    setCarregando(true); const [a, b] = await Promise.all([buscar(mes), buscar(mesAnterior(mes))]); setMovs(a); setMovsAnt(b); setCarregando(false);
  })(); }, [mes, tenantId]);  // eslint-disable-line react-hooks/exhaustive-deps
  const nome = (id: string) => prods.find(p => p.product_id === id)?.nome || '?';
  const soma = (ms: any[]) => ms.reduce((s, m) => ({ pecas: s.pecas - m.delta, valor: s.valor + (-m.delta) * (+m.valor_par || 0) / 2 }), { pecas: 0, valor: 0 });
  const tot = soma(movs), totAnt = soma(movsAnt);
  const porProd = useMemo(() => {
    const m: Record<string, any[]> = {}; movs.forEach(x => { (m[x.product_id] = m[x.product_id] || []).push(x); });
    return Object.entries(m).map(([id, ms]) => ({ id, nome: nome(id), ...soma(ms), lojas: Object.fromEntries(LOJAS.map(l => [l.id, soma(ms.filter(x => x.loja === l.id))])) }))
      .sort((a, b) => b.pecas - a.pecas);
  }, [movs, prods]);  // eslint-disable-line react-hooks/exhaustive-deps
  const porLoja = LOJAS.map(l => ({ ...l, ...soma(movs.filter(x => x.loja === l.id)), ant: soma(movsAnt.filter(x => x.loja === l.id)) }));
  const topGraus = useMemo(() => {
    const m: Record<string, { id: string; esf: number; cil: number; adicao: number; olho: string; pecas: number }> = {};
    movs.forEach(x => { const k = x.product_id + chave(+x.esf, +x.cil, +x.adicao, x.olho);
      m[k] = m[k] || { id: x.product_id, esf: +x.esf, cil: +x.cil, adicao: +x.adicao, olho: x.olho, pecas: 0 }; m[k].pecas -= x.delta; });
    return Object.values(m).sort((a, b) => b.pecas - a.pecas).slice(0, 20);
  }, [movs]);
  const dif = (a: number, b: number) => !b ? '' : ` (${a >= b ? '+' : ''}${Math.round((a - b) / b * 100)}% vs mês anterior)`;
  const tipo = (id: string) => prods.find(p => p.product_id === id)?.tipo || 'vs';

  const imprimir = () => {
    const html = `<h2>Laboratório Evangelista — vendas para as lojas</h2><div class="muted">${nomeMes(mes)}</div>
      <h3>Total: ${pares(tot.pecas)} pares (${tot.pecas} lentes) = ${R$(tot.valor)}</h3><div class="muted">Mês anterior: ${pares(totAnt.pecas)} pares = ${R$(totAnt.valor)}</div>
      <h3>Por loja</h3><table><thead><tr><th>Loja</th><th class="n">Pares</th><th class="n">Valor</th><th class="n">Mês anterior</th></tr></thead><tbody>
      ${porLoja.map(l => `<tr><td>${l.nome}</td><td class="n">${pares(l.pecas)}</td><td class="n">${R$(l.valor)}</td><td class="n">${R$(l.ant.valor)}</td></tr>`).join('')}</tbody></table>
      <h3>Por lente (da que mais saiu para a que menos saiu)</h3><table><thead><tr><th>Lente</th>${LOJAS.map(l => `<th class="n">${l.curto} (pares)</th>`).join('')}<th class="n">Total pares</th><th class="n">Valor</th></tr></thead><tbody>
      ${porProd.map(p => `<tr><td>${p.nome}</td>${LOJAS.map(l => `<td class="n">${pares(p.lojas[l.id].pecas)}</td>`).join('')}<td class="n">${pares(p.pecas)}</td><td class="n">${R$(p.valor)}</td></tr>`).join('')}</tbody></table>
      <h3>Graus que mais saíram</h3><table><thead><tr><th>#</th><th>Lente</th><th>Grau</th><th class="n">Lentes</th></tr></thead><tbody>
      ${topGraus.map((x, i) => `<tr><td>${i + 1}</td><td>${nome(x.id)}</td><td>${descGrau(tipo(x.id), x.esf, x.cil, x.adicao, x.olho)}</td><td class="n">${x.pecas}</td></tr>`).join('')}</tbody></table>`;
    abrirDocumentoImprimivel({ title: `Laboratório — ${nomeMes(mes)}`, filename: `laboratorio_vendas_${mes}.pdf`, css: CSS_DOC, body: html, excel: { filename: `laboratorio_vendas_${mes}.xlsx` } });
  };
  const thS = { textAlign: 'left' as const, padding: 6, color: 'var(--text-muted)', fontSize: 12 };
  return (
    <div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
        <label>Mês <input type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} className="form-input" style={{ width: 170, display: 'inline-block' }} /></label>
        <div style={{ flex: 1 }} /><button className="btn btn-secondary" onClick={imprimir}>🖨️ Imprimir / Excel</button>
      </div>
      {carregando ? <div style={{ padding: 20 }}>Carregando…</div> : <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12, marginBottom: 12 }}>
          <div className="card" style={{ padding: 14 }}><div style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>O laboratório vendeu em {nomeMes(mes)}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: '#22c55e' }}>{R$(tot.valor)}</div><div>{pares(tot.pecas)} pares{dif(tot.valor, totAnt.valor)}</div></div>
          {porLoja.map(l => <div key={l.id} className="card" style={{ padding: 14 }}><div style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>{l.nome}</div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{R$(l.valor)}</div><div>{pares(l.pecas)} pares{dif(l.valor, l.ant.valor)}</div></div>)}
        </div>
        <div className="card" style={{ padding: 14, marginBottom: 12, overflowX: 'auto' }}>
          <b>Lentes que mais saíram</b>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 6 }}>
            <thead><tr><th style={thS}>Lente</th>{LOJAS.map(l => <th key={l.id} style={{ ...thS, textAlign: 'right' }}>{l.curto} (pares)</th>)}<th style={{ ...thS, textAlign: 'right' }}>Total pares</th><th style={{ ...thS, textAlign: 'right' }}>Valor</th></tr></thead>
            <tbody>{porProd.map(p => <tr key={p.id} style={{ borderTop: '1px solid var(--border)' }}><td style={{ padding: 6 }}>{p.nome}</td>
              {LOJAS.map(l => <td key={l.id} style={{ textAlign: 'right', padding: 6 }}>{pares(p.lojas[l.id].pecas)}</td>)}
              <td style={{ textAlign: 'right', padding: 6, fontWeight: 700 }}>{pares(p.pecas)}</td><td style={{ textAlign: 'right', padding: 6, fontWeight: 700 }}>{R$(p.valor)}</td></tr>)}</tbody>
          </table>
          {!porProd.length && <div style={{ padding: 12, color: 'var(--text-muted)' }}>Nenhum envio registrado neste mês.</div>}
        </div>
        {topGraus.length > 0 && <div className="card" style={{ padding: 14, overflowX: 'auto' }}>
          <b>Graus que mais saíram em {nomeMes(mes)}</b>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 6 }}>
            <thead><tr><th style={thS}>#</th><th style={thS}>Lente</th><th style={thS}>Grau</th><th style={{ ...thS, textAlign: 'right' }}>Lentes</th></tr></thead>
            <tbody>{topGraus.map((x, i) => <tr key={i} style={{ borderTop: '1px solid var(--border)' }}><td style={{ padding: 6 }}>{i + 1}</td><td>{nome(x.id)}</td>
              <td style={{ fontFamily: 'monospace' }}>{descGrau(tipo(x.id), x.esf, x.cil, x.adicao, x.olho)}</td><td style={{ textAlign: 'right', fontWeight: 700 }}>{x.pecas}</td></tr>)}</tbody>
          </table></div>}
      </>}
    </div>
  );
}

// ------- Envios feitos -------
function Envios({ prods, imprimirGuia, aoDesfazer }: { prods: LabProd[]; imprimirGuia: (en: any, itens: any[]) => void; aoDesfazer: () => void }) {
  const { tenantId } = useAuth();
  const [rows, setRows] = useState<any[]>([]);
  const carregar = () => supabase.from('lab_envios').select('*').eq('tenant_id', tenantId).order('numero', { ascending: false }).limit(200)
    .then(({ data }) => setRows(data || []));
  useEffect(() => { if (tenantId) carregar(); }, [tenantId]);  // eslint-disable-line react-hooks/exhaustive-deps
  const reimprimir = async (en: any) => {
    const { data } = await supabase.from('lab_mov').select('product_id, esf, cil, adicao, olho, delta, valor_par').eq('envio_id', en.id);
    imprimirGuia(en, (data || []).map((m: any) => ({ product_id: m.product_id, esf: +m.esf, cil: +m.cil, adicao: +m.adicao, olho: m.olho, qtd: -m.delta, valor_par: +m.valor_par })));
  };
  const desfazer = async (en: any) => {
    if (!window.confirm(`Desfazer o envio nº ${en.numero} para ${en.loja_nome}?\nAs lentes voltam para o laboratório${en.loja === 'castanho' ? ' e saem do estoque da Castanho' : ''}.`)) return;
    const { error } = await supabase.rpc('lab_desfazer_envio', { p_envio: en.id });
    if (error) { toast.error(error.message); return; }
    toast.success('Envio desfeito ✓'); carregar(); aoDesfazer();
  };
  return (
    <div className="card" style={{ padding: 14, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={{ color: 'var(--text-muted)', textAlign: 'left' }}><th style={{ padding: 6 }}>Nº</th><th>Quando</th><th>Loja</th><th style={{ textAlign: 'right' }}>Pares</th><th style={{ textAlign: 'right' }}>Valor</th><th>Obs.</th><th></th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.id} style={{ borderTop: '1px solid var(--border)', opacity: r.desfeito ? .5 : 1 }}>
          <td style={{ padding: 6, fontWeight: 700 }}>{r.numero}</td><td style={{ whiteSpace: 'nowrap' }}>{new Date(r.created_at).toLocaleString('pt-BR')}</td>
          <td>{nomeLoja(r.loja)}</td><td style={{ textAlign: 'right' }}>{pares(r.pecas)}</td><td style={{ textAlign: 'right', fontWeight: 700 }}>{R$(+r.valor)}</td>
          <td>{r.desfeito ? <i>desfeito</i> : r.obs}</td>
          <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>{!r.desfeito && <>
            <button className="btn btn-secondary" style={{ padding: '2px 8px' }} onClick={() => reimprimir(r)}>🖨️ Folha</button>{' '}
            <button className="btn btn-secondary" style={{ padding: '2px 8px', color: '#ef4444' }} onClick={() => desfazer(r)}>Desfazer</button></>}</td></tr>)}</tbody>
      </table>
      {!rows.length && <div style={{ padding: 12, color: 'var(--text-muted)' }}>Nenhum envio ainda.</div>}
      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>{prods.length} lentes no estoque do laboratório.</div>
    </div>
  );
}
