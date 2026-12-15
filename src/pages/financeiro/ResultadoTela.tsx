// 📈 Resultado do mês (Etapa 4 do cronograma estoque e financeiro no OptiFlow, 03/12/2026). Só o dono, só onde despesas_novo
// está ligado. Conta em ./resultado.ts; itens pelo mesmo cálculo da conta do laboratório (carregarItens), com o preço de
// compra das lentes no lugar da tabela do laboratório.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import { toLocalDateStr } from '../crediario/crediarioTypes';
import { carregarItens } from '../lab/ContaLabTela';
import { abrirDocumentoImprimivel, getCabecalhoLoja, printBaseStyle } from '../../utils/printDoc';
import { calcularResultado, diaManaus, nomeForma, nomeMes, precoCompraLentes, somarMes, type Taxas } from './resultado';
import { RETIRADA, lerValor } from './despesas';
import { SaudeEmpresa } from './SaudeEmpresa';

const R$ = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (iso: string) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function ResultadoMes({ semSaude = false }: { semSaude?: boolean } = {}) {
  const { tenantId } = useAuth();
  const hoje = toLocalDateStr();
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [dados, setDados] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [taxas, setTaxas] = useState<Taxas | null>(null);
  const [editTaxas, setEditTaxas] = useState<{ debito: string; credito: string; parcelado: string } | null>(null);

  useEffect(() => { if (!tenantId) return; setDados(null); setErro(''); (async () => {
    try {
      const ini = `${mes}-01T04:00:00Z`, fim = `${somarMes(mes, 1)}-01T04:00:00Z`;
      const { data: aj } = await supabase.from('lab_ajustes').select('*').eq('tenant_id', tenantId).maybeSingle();
      const a: any = aj || {};
      const tx = a.taxa_credito != null || a.taxa_debito != null
        ? { debito: Number(a.taxa_debito || 0), credito: Number(a.taxa_credito || 0), parcelado: Number(a.taxa_parcelado || 0) } : null;
      setTaxas(tx);
      // a conta do laboratório só existe a partir de caixa_inicio (Castanho: 01/12/2026)
      const comLab = !!a.caixa_inicio && somarMes(mes, 1) > String(a.caixa_inicio).slice(0, 7);
      const iniLab = comLab && a.caixa_inicio > `${mes}-01` ? a.caixa_inicio : `${mes}-01`;
      const [itens, itensLab, vendas0, lancs, movsLab] = await Promise.all([
        carregarItens(tenantId, `${mes}-01`, Number(a.armacao_lab || 0),
          (lab, prods) => precoCompraLentes(lab, prods, a.precos)),
        comLab ? carregarItens(tenantId, iniLab, Number(a.armacao_lab || 0)) : Promise.resolve(null),
        fetchAllRows<any>((rf, rt) => supabase.from('sales').select('id, sale_number, created_at, status, payment_method, installments, total, entrada, customer_name')
          .eq('tenant_id', tenantId).gte('created_at', ini).lt('created_at', fim).range(rf, rt)),
        fetchAllRows<any>((rf, rt) => supabase.from('financial_transactions').select('type, status, category, amount, paid_at, description')
          .eq('tenant_id', tenantId).eq('status', 'pago').gte('paid_at', ini).lt('paid_at', fim).range(rf, rt)),
        fetchAllRows<any>((rf, rt) => supabase.from('lab_caixa_mov').select('data, tipo, valor').eq('tenant_id', tenantId).range(rf, rt)),
      ]);
      setDados({ itens, itensLab, labInicio: a.caixa_inicio || null, vendas: vendas0.filter(v => v.status !== 'cancelada'),
        lancs: lancs.map(l => ({ ...l, amount: Number(l.amount) })), movsLab: movsLab.map(m => ({ ...m, valor: Number(m.valor) })) });
    } catch (e: any) { setErro(String(e?.message || e)); }
  })(); }, [tenantId, mes]);

  const r = useMemo(() => dados ? calcularResultado({ mes, hoje, ...dados, taxas }) : null, [dados, taxas, mes, hoje]);

  const salvarTaxas = async () => {
    if (!editTaxas) return;
    const v = { debito: lerValor(editTaxas.debito), credito: lerValor(editTaxas.credito), parcelado: lerValor(editTaxas.parcelado) };
    if (Object.values(v).some(x => x === null || x! > 30)) { toast.error('Taxa inválida (use números como 2 ou 4,5)'); return; }
    const { error } = await supabase.from('lab_ajustes').update({ taxa_debito: v.debito, taxa_credito: v.credito, taxa_parcelado: v.parcelado })
      .eq('tenant_id', tenantId);
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    setTaxas(v as Taxas); setEditTaxas(null); toast.success('Taxas salvas ✓');
  };

  const relatorio = async () => {
    if (!r || !dados) return;
    const { data: loja } = await supabase.from('store_settings').select('name, cnpj, phone, email, address, city, state, logo_url')
      .eq('tenant_id', tenantId).maybeSingle();
    const lin = (t: string, v: number, b = false) => `<tr${b ? ' style="font-weight:bold;background:#f5f5f5"' : ''}><td>${t}</td><td style="text-align:right">${R$(v)}</td></tr>`;
    const vendasMes = dados.vendas.filter((v: any) => diaManaus(v.created_at).slice(0, 7) === mes)
      .sort((a: any, b: any) => a.created_at.localeCompare(b.created_at));
    const desp = dados.lancs.filter((l: any) => l.type === 'despesa' && diaManaus(l.paid_at).slice(0, 7) === mes)
      .sort((a: any, b: any) => (a.paid_at || '').localeCompare(b.paid_at || ''));
    const entradas = dados.lancs.filter((l: any) => l.type === 'receita' && diaManaus(l.paid_at).slice(0, 7) === mes)
      .sort((a: any, b: any) => (a.paid_at || '').localeCompare(b.paid_at || ''));
    const body = `<div class="print-page">${getCabecalhoLoja(loja as any, 'RESULTADO DO MÊS — ' + nomeMes(mes).toUpperCase())}
      ${r.emAndamento ? '<p><b>O mês ainda não fechou</b> (até ' + dataBR(hoje) + ').</p>' : ''}
      <table>${lin('Vendeu (' + r.qtdVendas + ' vendas)', r.vendeu)}${lin('− Custo do que vendeu (total)', r.custo)}${lin('&nbsp;&nbsp;&nbsp;· Lentes', r.custoLentes)}${lin('&nbsp;&nbsp;&nbsp;· Armações', r.custoArmacoes)}${r.custoOutros ? lin('&nbsp;&nbsp;&nbsp;· Outros produtos', r.custoOutros) : ''}
      ${lin('− Taxa do cartão', r.taxas)}${lin('= Sobrou das vendas (' + String(r.margemPct).replace('.', ',') + '%)', r.sobrouVendas, true)}
      ${lin('− Despesas', r.despesas)}${lin('= Lucro da loja', r.lucro, true)}${lin('− Você tirou', r.retirada)}
      ${lin('− Empréstimos e parcelas', r.parcelas)}${lin('= Sobrou de verdade', r.sobrou, true)}</table>
      <h3>Despesas por tipo</h3><table>${r.despesasPorCategoria.map(d => lin(esc(d.categoria), d.valor)).join('') || '<tr><td>Nenhuma</td></tr>'}</table>
      <h3>Vendas</h3><table><tr><th>Forma</th><th>Vendas</th><th>Valor</th></tr>${r.formas.map(f =>
        `<tr><td>${esc(f.forma)}</td><td style="text-align:center">${f.qtd}</td><td style="text-align:right">${R$(f.valor)}</td></tr>`).join('')}</table>
      <p>Ticket médio: <b>${R$(r.ticket)}</b> · Dinheiro que entrou no mês: <b>${R$(r.entrou)}</b>
      ${r.labMandou === null ? '' : `· Conta do laboratório: as vendas mandaram <b>${R$(r.labMandou)}</b>, passado <b>${R$(r.labPassei)}</b>.`}</p>
      <p style="font-size:11px;color:#777">Custo: lente do estoque próprio pelo preço de compra do par e armação por R$ 50; lente do
      fornecedor local entra nas despesas. Crediário conta inteiro no dia da venda. Emitido em ${dataBR(hoje)} pelo OptiFlow.</p></div>`;
    abrirDocumentoImprimivel({ title: 'Resultado ' + nomeMes(mes), filename: `resultado-${mes}.pdf`, css: printBaseStyle, body,
      excel: { filename: `contadora-${mes}.xlsx`, planilhas: [
        { nome: 'Resultado', larguras: [42, 16], linhas: [['Resultado de ' + nomeMes(mes), ''], ['Vendeu', r.vendeu], ['Custo do que vendeu (total)', r.custo], ['  Lentes', r.custoLentes], ['  Armações', r.custoArmacoes], ['  Outros produtos', r.custoOutros],
          ['Taxa do cartão', r.taxas], ['Sobrou das vendas', r.sobrouVendas], ['Despesas', r.despesas], ['Lucro da loja', r.lucro],
          ['Você tirou', r.retirada], ['Empréstimos e parcelas', r.parcelas], ['Sobrou de verdade', r.sobrou], ['Dinheiro que entrou', r.entrou]] },
        { nome: 'Vendas', larguras: [12, 10, 30, 18, 8, 14], linhas: [['Data', 'Venda', 'Cliente', 'Forma', 'Vezes', 'Valor'],
          ...vendasMes.map((v: any) => [dataBR(diaManaus(v.created_at)), v.sale_number, v.customer_name || '', nomeForma(v.payment_method),
            Number(v.installments || 1), Number(v.total || 0) + Number(v.entrada || 0)])] },
        { nome: 'Entradas', larguras: [12, 40, 18, 14], linhas: [['Data', 'Descrição', 'Tipo', 'Valor'],
          ...entradas.map((l: any) => [dataBR(diaManaus(l.paid_at)), l.description || '', l.category || '', l.amount])] },
        { nome: 'Despesas', larguras: [12, 40, 18, 14], linhas: [['Data', 'Descrição', 'Tipo', 'Valor'],
          ...desp.filter((l: any) => l.category !== RETIRADA).map((l: any) => [dataBR(diaManaus(l.paid_at)), l.description || '', l.category || '', l.amount])] },
      ] } });
  };

  const linha = (t: ReactNode, v: number, o: { forte?: boolean; cor?: string; sub?: ReactNode } = {}) =>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderTop: '1px solid var(--border)',
      fontSize: o.forte ? 15 : 13.5, fontWeight: o.forte ? 800 : 400 }}>
      <span>{t}{o.sub ? <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 }}>{o.sub}</div> : null}</span>
      <b style={{ color: o.cor, whiteSpace: 'nowrap' }}>{R$(v)}</b></div>;
  // parte de uma linha (ex.: custo das lentes e das armações), um pouco para dentro
  const parte = (t: string, v: number) =>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '3px 0 3px 16px', fontSize: 12.5, color: 'var(--text-muted)' }}>
      <span>· {t}</span><span style={{ whiteSpace: 'nowrap' }}>{R$(v)}</span></div>;
  const cor = (v: number) => v >= 0 ? '#22c55e' : '#ef4444';

  return (
    <div>
      {!semSaude && <SaudeEmpresa />}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <button className="btn btn-secondary" onClick={() => setMes(somarMes(mes, -1))}>◀</button>
        <b style={{ fontSize: 16, minWidth: 150, textAlign: 'center' }}>{nomeMes(mes)}</b>
        <button className="btn btn-secondary" disabled={mes >= hoje.slice(0, 7)} onClick={() => setMes(somarMes(mes, 1))}>▶</button>
        <span style={{ flex: 1 }} />
        <button className="btn btn-primary" disabled={!r} onClick={relatorio}>📄 PDF e planilha da contadora</button>
      </div>
      {erro && <div className="card" style={{ padding: 16, color: '#ef4444' }}>Não consegui fazer a conta: {erro}</div>}
      {!erro && !r && <div style={{ padding: 20 }}>Fazendo a conta…</div>}
      {r && <>
        {r.emAndamento && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 8 }}>⏳ O mês ainda não fechou: conta até hoje.</div>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(290px,1fr))', gap: 12 }}>
          <div className="card" style={{ padding: 16 }}>
            <b style={{ fontSize: 15 }}>📈 Quanto a loja ganhou</b>
            {linha(`Vendeu (${r.qtdVendas} vendas)`, r.vendeu, { sub: 'crediário conta inteiro no dia da venda' })}
            {linha('− Custo do que vendeu (total)', r.custo)}
            {parte('Lentes', r.custoLentes)}
            {parte('Armações', r.custoArmacoes)}
            {r.custoOutros > 0 && parte('Outros produtos', r.custoOutros)}
            {linha('− Taxa do cartão', r.taxas, { sub: r.semTaxas ? '⚠️ informe as taxas da maquininha abaixo' : undefined })}
            {linha(`= Sobrou das vendas (${String(r.margemPct).replace('.', ',')}%)`, r.sobrouVendas, { forte: true })}
            {linha('− Despesas', r.despesas, { sub: r.despesasPorCategoria.slice(0, 5).map(d => `${d.categoria} ${R$(d.valor)}`).join(' · ') || 'nenhuma paga no mês' })}
            {linha('= Lucro da loja', r.lucro, { forte: true, cor: cor(r.lucro) })}
            {linha('− Você tirou', r.retirada)}
            {linha('− Empréstimos e parcelas', r.parcelas)}
            {linha('= Sobrou de verdade', r.sobrou, { forte: true, cor: cor(r.sobrou) })}
          </div>
          <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
            <div className="card" style={{ padding: 16 }}>
              <b style={{ fontSize: 15 }}>🛍️ Vendas</b>
              {linha('Ticket médio', r.ticket)}
              {r.formas.map(f => <div key={f.forma}>{linha(`${f.forma} (${f.qtd})`, f.valor)}</div>)}
              {r.maisVendidas.length > 0 && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 8 }}>
                Lentes que mais saíram: {r.maisVendidas.map(m => `${m.produto} (${m.qtd})`).join(' · ')}</div>}
            </div>
            <div className="card" style={{ padding: 16 }}>
              <b style={{ fontSize: 15 }}>💵 Dinheiro e laboratório</b>
              {linha('Dinheiro que entrou no mês', r.entrou, { sub: 'inclui parcelas de crediário de vendas antigas' })}
              {r.labMandou === null
                ? <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6 }}>Conta do laboratório: {dados.labInicio
                  ? `começou em ${dataBR(dados.labInicio)}.` : 'não está ligada nesta loja.'}</div>
                : <>{linha('As vendas mandaram para o laboratório', r.labMandou, { sub: 'dinheiro guardado, não é custo' })}
                  {linha('Já passei no mês', r.labPassei)}</>}
            </div>
            <div className="card" style={{ padding: 16 }}>
              <b style={{ fontSize: 15 }}>💳 Taxas da maquininha</b>
              {!editTaxas ? <div style={{ fontSize: 13.5, marginTop: 6 }}>
                {taxas ? `Débito ${taxas.debito}% · Crédito ${taxas.credito}% · Parcelado ${taxas.parcelado}%` : 'Ainda não informadas.'}
                <button className="btn btn-secondary" style={{ padding: '2px 10px', marginLeft: 8 }} onClick={() => setEditTaxas({
                  debito: String(taxas?.debito ?? '').replace('.', ','), credito: String(taxas?.credito ?? '').replace('.', ','),
                  parcelado: String(taxas?.parcelado ?? '').replace('.', ',') })}>✏️ mudar</button></div>
                : <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
                  {(['debito', 'credito', 'parcelado'] as const).map(k => <label key={k} style={{ fontSize: 13 }}>
                    {k === 'debito' ? 'Débito' : k === 'credito' ? 'Crédito' : 'Parcelado'} %{' '}
                    <input className="form-input" inputMode="decimal" value={editTaxas[k]} style={{ width: 70, display: 'inline-block' }}
                      onChange={e => setEditTaxas({ ...editTaxas, [k]: e.target.value })} /></label>)}
                  <button className="btn btn-primary" onClick={salvarTaxas}>Salvar</button>
                  <button className="btn btn-secondary" onClick={() => setEditTaxas(null)}>Cancelar</button></div>}
            </div>
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }}>
          Custo: lente do estoque próprio pelo preço de compra do par e armação por R$ 50.
          {r.lentesSemCusto > 0 ? ` ${r.lentesSemCusto} lente(s) do fornecedor local ou sem preço: o custo delas entra pelas despesas (Fornecedor).` : ''}
          {' '}A compra grande do laboratório não entra aqui: ela sai da conta do laboratório.
        </div>
      </>}
    </div>
  );
}
