// 🏪 Óticas que compram do laboratório (Etapa 8, 05/12/2026; ficha aprovada pelo Carlos: "Pode fazer"). Aba do
// Laboratório, só o dono. Cadastro das óticas, "A ótica pagou" e a NOTA (uma compra, a semana ou o mês) com o que
// comprou, o que pagou e o que falta. A venda em si é o envio da aba "📦 Estoque e envio" (sai do estoque do laboratório).
// Conta em ./notaOtica.ts.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import { toLocalDateStr } from '../crediario/crediarioTypes';
import { abrirDocumentoImprimivel } from '../../utils/printDoc';
import { contaOtica, diaManaus, montarNota, novaChave, numeroWhats, periodo, textoWhatsApp, type Nota, type Otica } from './notaOtica';
import { lerValor } from './contaLab';

const R$ = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (iso: string) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
const qtd = (pares: number) => pares.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

type Form = { id?: string; chave?: string; nome: string; whatsapp: string; inicio: string; devia: string };

export function OticasTela({ prods, aoMudar }: { prods: { product_id: string; nome: string }[]; aoMudar: () => void }) {
  const { tenantId } = useAuth();
  const hoje = toLocalDateStr();
  const [dados, setDados] = useState<{ oticas: (Otica & { id: string })[]; envios: any[]; movs: any[]; pagamentos: any[] } | null>(null);
  const [erro, setErro] = useState('');
  const [versao, setVersao] = useState(0);
  const [form, setForm] = useState<Form | null>(null);
  const [pagar, setPagar] = useState<{ chave: string; nome: string; valor: string; data: string } | null>(null);
  const [nota, setNota] = useState<{ chave: string; tipo: string; de: string; ate: string; envioId: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const nomes = useMemo(() => new Map(prods.map(p => [p.product_id, p.nome])), [prods]);

  useEffect(() => { if (!tenantId) return; (async () => {
    try {
      const [o, envios, movs, pagamentos] = await Promise.all([
        supabase.from('lab_oticas').select('*').eq('tenant_id', tenantId),
        fetchAllRows<any>((rf, rt) => supabase.from('lab_envios').select('id, numero, loja, created_at, desfeito, obs').eq('tenant_id', tenantId).range(rf, rt)),
        fetchAllRows<any>((rf, rt) => supabase.from('lab_mov').select('envio_id, product_id, delta, valor_par, loja').eq('tenant_id', tenantId)
          .eq('motivo', 'envio').neq('loja', 'castanho').range(rf, rt)),
        fetchAllRows<any>((rf, rt) => supabase.from('lab_caixa_mov').select('data, tipo, valor, otica, descricao').eq('tenant_id', tenantId)
          .eq('tipo', 'solar').range(rf, rt)),
      ]);
      if (o.error) throw new Error(o.error.message);
      setDados({ oticas: ((o.data || []) as any[]).filter(x => x.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome)),
        envios: envios.filter(e => e.loja !== 'castanho'), movs, pagamentos });
    } catch (e: any) { setErro(String(e?.message || e)); }
  })(); }, [tenantId, versao]);

  const recarregar = () => { setVersao(v => v + 1); aoMudar(); };

  const salvarOtica = async () => {
    if (!form || !dados) return;
    const nome = form.nome.trim();
    if (nome.length < 2) { toast.error('Escreva o nome da ótica.'); return; }
    const devia = form.devia.trim() ? lerValor(form.devia) : 0;
    if (devia === null) { toast.error('Valor inválido em "quanto ela devia".'); return; }
    if (!form.inicio || form.inicio > hoje) { toast.error('Data de início inválida.'); return; }
    const reg = { nome: nome.slice(0, 80), whatsapp: form.whatsapp.trim().slice(0, 30) || null, inicio: form.inicio, saldo_inicial: devia };
    setSalvando(true);
    const { error } = form.id
      ? await supabase.from('lab_oticas').update(reg).eq('id', form.id).eq('tenant_id', tenantId)
      : await supabase.from('lab_oticas').insert({ ...reg, tenant_id: tenantId, chave: novaChave(nome, dados.oticas.map(o => o.chave)) });
    setSalvando(false);
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    toast.success('Ótica salva ✓'); setForm(null); recarregar();
  };

  const salvarPagamento = async () => {
    if (!pagar) return;
    const valor = lerValor(pagar.valor);
    if (valor === null) { toast.error('Valor inválido'); return; }
    if (!pagar.data || pagar.data > hoje) { toast.error('Data inválida'); return; }
    setSalvando(true);
    const { error } = await supabase.from('lab_caixa_mov').insert({ tenant_id: tenantId, tipo: 'solar', otica: pagar.chave, valor, data: pagar.data,
      descricao: pagar.nome.slice(0, 120) });
    setSalvando(false);
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    toast.success('Pagamento anotado ✓ (entra na conta do laboratório)'); setPagar(null); recarregar();
  };

  const notaAtual: Nota | null = useMemo(() => {
    if (!nota || !dados) return null;
    const otica = dados.oticas.find(o => o.chave === nota.chave);
    if (!otica) return null;
    return montarNota({ otica, envios: dados.envios, movs: dados.movs, pagamentos: dados.pagamentos, nomes,
      ...(nota.tipo === 'compra' ? { envioId: nota.envioId } : { de: nota.de, ate: nota.ate }) });
  }, [nota, dados, nomes]);

  const escolherPeriodo = (chave: string, tipo: string) => {
    if (tipo === 'compra') {
      const ult = dados!.envios.filter(e => e.loja === chave && !e.desfeito).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      setNota({ chave, tipo, de: '', ate: '', envioId: ult?.id || '' }); return;
    }
    const p = tipo === 'datas' ? { de: nota?.de || hoje.slice(0, 8) + '01', ate: nota?.ate || hoje } : periodo(tipo as any, hoje);
    setNota({ chave, tipo, envioId: '', ...p });
  };

  const imprimir = (nt: Nota) => {
    const per = nt.de === nt.ate ? dataBR(nt.de) : `${dataBR(nt.de)} a ${dataBR(nt.ate)}`;
    const css = `body{font-family:Arial,sans-serif;color:#111;font-size:14px;margin:0}
      .topo{background:#1b2337;color:#fff;padding:22px 28px}.topo h1{margin:0;font-size:28px;letter-spacing:.5px}.topo div{color:#c9d1e3;margin-top:4px}
      .corpo{padding:18px 28px}table{width:100%;border-collapse:collapse}th{text-align:left;color:#555;font-size:12px;border-bottom:2px solid #bbb;padding:6px 0}
      td{padding:9px 0;border-bottom:1px solid #eee}.n{text-align:right;white-space:nowrap}h3{font-size:13px;color:#555;margin:18px 0 6px}
      .det{font-size:12.5px;color:#444;margin:2px 0 2px 8px}.total{border:1.5px solid #1b2337;background:#f4f4f5;padding:12px;margin-top:18px}
      .total b{font-size:15px}.total .v{font-size:24px;font-weight:800;color:#047857;margin-top:4px}
      .conta{display:flex;gap:12px;margin-top:12px}.conta>div{flex:1;border:1px solid #ddd;padding:10px}.conta .v{font-size:17px;font-weight:800}
      .rodape{color:#777;font-size:11.5px;margin-top:22px}
      tr.ped td{background:#e8ebf2;font-weight:800;color:#1b2337;padding:8px 6px;border-bottom:1px solid #c9d1e3}
      tr.ped:not(:first-child) td{border-top:14px solid #fff}tr.sub td{font-weight:700;border-bottom:2px solid #bbb}`;
    const body = `<div class="topo"><h1>NOTA / PEDIDO</h1><div>Laboratório Evangelista → ${esc(nt.otica.nome)} · ${per}</div></div><div class="corpo">
      <table><thead><tr><th>ITEM</th><th class="n">VALOR</th></tr></thead><tbody>
      ${nt.compras.map(c => `<tr class="ped"><td colspan="2">Pedido nº ${c.numero} · ${dataBR(c.data)}</td></tr>`
        + c.itens.map(i => `<tr><td>${qtd(i.pares)}x&nbsp; ${esc(i.lente)} - ${R$(i.precoPar)}</td><td class="n">${R$(i.total)}</td></tr>`).join('')
        + `<tr class="sub"><td>Total do pedido de ${dataBR(c.data)} (${qtd(c.pares)} ${c.pares === 1 ? 'par' : 'pares'})</td><td class="n">${R$(c.valor)}</td></tr>`).join('')
        || '<tr><td colspan="2">Nenhuma compra no período.</td></tr>'}</tbody></table>
      <div class="total"><b>TOTAL GERAL (${qtd(nt.pares)} ${nt.pares === 1 ? 'par' : 'pares'})</b><div class="v">${R$(nt.total)}</div></div>
      ${nt.pagamentos.length ? `<h3>PAGAMENTOS NO PERÍODO:</h3>${nt.pagamentos.map(p => `<div class="det">${dataBR(p.data)} · ${R$(p.valor)}</div>`).join('')}` : ''}
      <div class="conta"><div>Já pagou<div class="v">${R$(nt.conta.pagou)}</div></div>
        <div>Falta pagar<div class="v" style="color:${nt.conta.falta > 0 ? '#b45309' : '#047857'}">${R$(Math.max(0, nt.conta.falta))}</div></div></div>
      <div class="rodape">Conta desde ${dataBR(nt.otica.inicio)}${nt.conta.devia ? ` (já devia ${R$(nt.conta.devia)})` : ''}: comprou ${R$(nt.conta.comprou)}, pagou ${R$(nt.conta.pagou)}.
        ${nt.conta.falta < 0 ? `Pagou ${R$(-nt.conta.falta)} a mais (fica de crédito).` : ''} Emitida em ${dataBR(hoje)} pelo OptiFlow.</div></div>`;
    const arq = `nota_${nt.otica.chave}_${nt.de || hoje}${nt.ate && nt.ate !== nt.de ? '_a_' + nt.ate : ''}`;
    abrirDocumentoImprimivel({ title: `Nota ${nt.otica.nome} ${per}`, filename: arq + '.pdf', css, body,
      excel: { filename: arq + '.xlsx', planilhas: [{ nome: 'Nota', larguras: [34, 10, 14, 14], linhas: [['Lente', 'Pares', 'Preço do par', 'Valor'],
        ...nt.compras.flatMap(c => [[`Pedido nº ${c.numero} · ${dataBR(c.data)}`, '', '', ''],
          ...c.itens.map(i => [i.lente, i.pares, i.precoPar, i.total]), [`Total do pedido de ${dataBR(c.data)}`, c.pares, '', c.valor], []]),
        ['TOTAL GERAL', nt.pares, '', nt.total], [], ['Já pagou', '', '', nt.conta.pagou],
        ['Falta pagar', '', '', Math.max(0, nt.conta.falta)]] }] } });
  };

  if (erro) return <div className="card" style={{ padding: 20, color: '#ef4444' }}>Não consegui abrir as óticas: {erro}</div>;
  if (!dados) return <div style={{ padding: 20 }}>Carregando…</div>;

  const chip = (ativo: boolean) => ({ padding: '4px 10px', fontSize: 12.5, borderRadius: 14, cursor: 'pointer',
    border: `1px solid ${ativo ? '#0e7490' : 'var(--border)'}`, background: ativo ? '#0e7490' : 'transparent', color: ativo ? '#fff' : 'inherit' });
  const campo = (rotulo: string, el: ReactNode) => <label style={{ fontSize: 13, display: 'grid', gap: 3 }}>{rotulo}{el}</label>;

  return (
    <div>
      <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 10 }}>
        As óticas que compram lentes do laboratório. <b>Para vender:</b> aba "📦 Estoque e envio" → marque as lentes (ou leia a foto dos
        envelopes) → escolha a ótica → confirme. As lentes saem do estoque do laboratório pelo preço da tabela.
      </div>
      <button className="btn btn-primary" style={{ marginBottom: 12 }} onClick={() => setForm({ nome: '', whatsapp: '', inicio: hoje, devia: '' })}>➕ Cadastrar ótica</button>

      {form && <div className="card" style={{ padding: 14, marginBottom: 12, borderTop: '3px solid #0e7490', maxWidth: 560 }}>
        <b>{form.id ? 'Mudar ótica' : 'Nova ótica'}</b>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10, marginTop: 8 }}>
          {campo('Nome', <input className="form-input" autoFocus value={form.nome} placeholder="Ex.: Ótica Visão" onChange={e => setForm({ ...form, nome: e.target.value })} />)}
          {campo('WhatsApp', <input className="form-input" inputMode="tel" value={form.whatsapp} placeholder="(92) 99999-9999" onChange={e => setForm({ ...form, whatsapp: e.target.value })} />)}
          {campo('A conta começa em', <input className="form-input" type="date" value={form.inicio} onChange={e => setForm({ ...form, inicio: e.target.value })} />)}
          {campo('Quanto ela devia nesse dia (R$)', <input className="form-input" inputMode="decimal" value={form.devia} placeholder="0,00" onChange={e => setForm({ ...form, devia: e.target.value })} />)}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button className="btn btn-primary" disabled={salvando} onClick={salvarOtica}>{salvando ? 'Salvando…' : 'Salvar'}</button>
          <button className="btn btn-secondary" onClick={() => setForm(null)}>Cancelar</button></div>
      </div>}

      {!dados.oticas.length && <div className="card" style={{ padding: 16, color: 'var(--text-muted)' }}>Nenhuma ótica cadastrada ainda.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', gap: 12 }}>
        {dados.oticas.map(o => {
          const c = contaOtica({ otica: o, envios: dados.envios, movs: dados.movs, pagamentos: dados.pagamentos });
          const aberta = nota?.chave === o.chave;
          const compras = dados.envios.filter(e => e.loja === o.chave && !e.desfeito && diaManaus(e.created_at) >= o.inicio)
            .sort((a, b) => b.created_at.localeCompare(a.created_at));
          return <div key={o.id} className="card" style={{ padding: 14, borderTop: `3px solid ${c.falta > 0 ? '#d97706' : '#22c55e'}`, gridColumn: aberta ? '1 / -1' : undefined }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <b style={{ fontSize: 15 }}>🏪 {o.nome}</b>
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{o.whatsapp || 'sem WhatsApp'} · desde {dataBR(o.inicio)}</span></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6, margin: '10px 0', fontSize: 12.5 }}>
              <div>Comprou<div style={{ fontSize: 16, fontWeight: 800 }}>{R$(c.comprou + c.devia)}</div>{c.devia ? <span style={{ color: 'var(--text-muted)' }}>já devia {R$(c.devia)}</span> : `${c.compras} compra(s)`}</div>
              <div>Pagou<div style={{ fontSize: 16, fontWeight: 800 }}>{R$(c.pagou)}</div></div>
              <div>Falta<div style={{ fontSize: 16, fontWeight: 800, color: c.falta > 0 ? '#d97706' : '#22c55e' }}>{R$(Math.max(0, c.falta))}</div>
                {c.falta < 0 && <span style={{ color: 'var(--text-muted)' }}>crédito {R$(-c.falta)}</span>}</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" onClick={() => aberta ? setNota(null) : escolherPeriodo(o.chave, 'mes')}>🧾 Nota</button>
              <button className="btn btn-secondary" onClick={() => setPagar({ chave: o.chave, nome: o.nome, data: hoje, valor: c.falta > 0 ? c.falta.toFixed(2).replace('.', ',') : '' })}>💵 A ótica pagou</button>
              <button className="btn btn-secondary" onClick={() => setForm({ id: o.id, chave: o.chave, nome: o.nome, whatsapp: o.whatsapp || '', inicio: o.inicio,
                devia: Number(o.saldo_inicial || 0) ? String(o.saldo_inicial).replace('.', ',') : '' })}>✏️</button>
            </div>
            {pagar?.chave === o.chave && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              <label style={{ fontSize: 13 }}>Pagou R$ <input className="form-input" inputMode="decimal" autoFocus value={pagar.valor} style={{ width: 110, display: 'inline-block' }}
                onChange={e => setPagar({ ...pagar, valor: e.target.value })} /></label>
              <label style={{ fontSize: 13 }}>Dia <input className="form-input" type="date" value={pagar.data} style={{ width: 150, display: 'inline-block' }}
                onChange={e => setPagar({ ...pagar, data: e.target.value })} /></label>
              <button className="btn btn-primary" disabled={salvando} onClick={salvarPagamento}>Anotar</button>
              <button className="btn btn-secondary" onClick={() => setPagar(null)}>Cancelar</button></div>}
            {aberta && notaAtual && <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {[['compra', 'Uma compra'], ['semana', 'Esta semana'], ['mes', 'Este mês'], ['mes_passado', 'Mês passado'], ['datas', 'Escolher datas']].map(([k, t]) =>
                  <button key={k} style={chip(nota!.tipo === k)} onClick={() => escolherPeriodo(o.chave, k)}>{t}</button>)}
              </div>
              {nota!.tipo === 'compra' && <select className="form-input" style={{ marginTop: 8, maxWidth: 360 }} value={nota!.envioId}
                onChange={e => setNota({ ...nota!, envioId: e.target.value })}>
                {compras.length ? compras.map(e => <option key={e.id} value={e.id}>{dataBR(diaManaus(e.created_at))} · nº {e.numero}</option>)
                  : <option value="">Nenhuma compra ainda</option>}</select>}
              {nota!.tipo === 'datas' && <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <input className="form-input" type="date" value={nota!.de} style={{ width: 160 }} onChange={e => setNota({ ...nota!, de: e.target.value })} />
                <input className="form-input" type="date" value={nota!.ate} style={{ width: 160 }} onChange={e => setNota({ ...nota!, ate: e.target.value })} /></div>}
              <div style={{ fontSize: 13, marginTop: 10 }}>
                {notaAtual.compras.length ? notaAtual.compras.map(c => <div key={c.numero} style={{ marginBottom: 6 }}>
                  <div style={{ fontWeight: 700, padding: '4px 0' }}>Pedido nº {c.numero} · {dataBR(c.data)}</div>
                  {c.itens.map(i => <div key={i.lente + i.precoPar} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 10px', borderTop: '1px solid var(--border)' }}>
                    <span>{qtd(i.pares)}x {i.lente} - {R$(i.precoPar)}</span><span>{R$(i.total)}</span></div>)}
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0 3px 10px', borderTop: '1px solid var(--border)', fontWeight: 700 }}>
                    <span>Total do pedido ({qtd(c.pares)} pares)</span><span>{R$(c.valor)}</span></div></div>)
                  : <div style={{ color: 'var(--text-muted)' }}>Nenhuma compra no período.</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderTop: '2px solid var(--border)', fontWeight: 800 }}>
                  <span>Total ({qtd(notaAtual.pares)} pares)</span><span>{R$(notaAtual.total)}</span></div>
                <div style={{ color: 'var(--text-muted)' }}>Pagou no período {R$(notaAtual.pagouPeriodo)} · Já pagou {R$(notaAtual.conta.pagou)} · <b style={{ color: notaAtual.conta.falta > 0 ? '#d97706' : undefined }}>
                  Falta {R$(Math.max(0, notaAtual.conta.falta))}</b></div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                <button className="btn btn-primary" onClick={() => imprimir(notaAtual)}>📄 Gerar a nota (PDF)</button>
                {numeroWhats(o.whatsapp) && <a className="btn btn-secondary" target="_blank" rel="noreferrer"
                  href={`https://wa.me/${numeroWhats(o.whatsapp)}?text=${encodeURIComponent(textoWhatsApp(notaAtual, R$))}`}>📲 Abrir o WhatsApp da ótica</a>}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>Salve o PDF e mande junto com a mensagem. O sistema não manda nada sozinho.</div>
            </div>}
          </div>;
        })}
      </div>
    </div>
  );
}
