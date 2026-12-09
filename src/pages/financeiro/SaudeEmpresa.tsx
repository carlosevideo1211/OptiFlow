// ❤️ Saúde da empresa (Etapa 7, 05/12/2026). Cartão no alto do Financeiro → Resultado e sinal no "Para hoje" do Início.
// Só o dono (quem chama já confere). Conta em ./saude.ts; os números do mês pelo mesmo cálculo do Resultado.
// Única coisa nova guardada: o saldo do banco (saldo_banco), que vem do extrato lido ou é digitado aqui.
import { useEffect, useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import { toLocalDateStr } from '../crediario/crediarioTypes';
import { carregarItens } from '../lab/ContaLabTela';
import { calcularResultado, nomeMes, precoCompraLentes, somarMes } from './resultado';
import { calcularSaude, ICONE, type Saude, type Sinal } from './saude';

const R$ = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const R0 = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0, minimumFractionDigits: 0 });
const dataBR = (iso: string) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '';
const COR: Record<Sinal, string> = { verde: '#22c55e', amarelo: '#d97706', vermelho: '#ef4444' };
const mesCurto = (m: string) => nomeMes(m).slice(0, 3) + '/' + m.slice(2, 4);

/** Saldo digitado: aceita "2.194,18", "-350", "0". */
export function lerSaldo(txt: string): number | null {
  let s = String(txt ?? '').trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const v = Math.round(Number(s) * 100) / 100;
  return Math.abs(v) <= 100_000_000 ? v : null;
}

/** Lê tudo e faz a conta. `meses`: quantos meses para trás (Início usa 2, o Resultado 6). */
export async function carregarSaude(tenantId: string, hoje: string, meses: number): Promise<Saude> {
  const mes = hoje.slice(0, 7), primeiro = somarMes(mes, -(meses - 1));
  const ini = `${primeiro}-01T04:00:00Z`;
  const { data: aj } = await supabase.from('lab_ajustes').select('*').eq('tenant_id', tenantId).maybeSingle();
  const a: any = aj || {};
  const taxas = a.taxa_credito != null || a.taxa_debito != null
    ? { debito: Number(a.taxa_debito || 0), credito: Number(a.taxa_credito || 0), parcelado: Number(a.taxa_parcelado || 0) } : null;
  const [itens, vendas0, pagos, pendentes, fixas, saldos] = await Promise.all([
    carregarItens(tenantId, `${primeiro}-01`, Number(a.armacao_lab || 0), (lab, prods) => precoCompraLentes(lab, prods, a.precos)),
    fetchAllRows<any>((rf, rt) => supabase.from('sales').select('id, sale_number, created_at, status, payment_method, installments, total, entrada')
      .eq('tenant_id', tenantId).gte('created_at', ini).range(rf, rt)),
    fetchAllRows<any>((rf, rt) => supabase.from('financial_transactions').select('type, status, category, amount, paid_at, conta_fixa_id, conta_fixa_mes')
      .eq('tenant_id', tenantId).eq('status', 'pago').gte('paid_at', ini).range(rf, rt)),
    fetchAllRows<any>((rf, rt) => supabase.from('financial_transactions').select('type, status, category, amount, due_date, description, conta_fixa_id')
      .eq('tenant_id', tenantId).eq('status', 'pendente').range(rf, rt)),
    supabase.from('contas_fixas').select('*').eq('tenant_id', tenantId),
    supabase.from('saldo_banco').select('conta, valor, data, origem').eq('tenant_id', tenantId),
  ]);
  const vendas = vendas0.filter(v => v.status !== 'cancelada');
  const lancs = pagos.map(l => ({ ...l, amount: Number(l.amount) }));
  const lista = Array.from({ length: meses }, (_, i) => somarMes(primeiro, i));
  const res = lista.map(m => calcularResultado({ mes: m, hoje, vendas, itens, lancs, taxas }));
  const sal = (c: string) => { const s: any = (saldos.data || []).find((x: any) => x.conta === c); return s ? { valor: Number(s.valor), data: s.data, origem: s.origem } : null; };
  return calcularSaude({ hoje, meses: res, pagos: lancs,
    pendentes: pendentes.filter(l => l.due_date).map(l => ({ ...l, amount: Number(l.amount) })),
    fixas: ((fixas.data || []) as any[]).map(f => ({ ...f, valor: Number(f.valor) })),
    saldoLoja: sal('loja'), saldoLab: a.caixa_inicio ? sal('lab') : null });
}

export function SaudeEmpresa({ aoMudar }: { aoMudar?: () => void } = {}) {
  const { tenantId } = useAuth();
  const hoje = toLocalDateStr();
  const [s, setS] = useState<Saude | null>(null);
  const [erro, setErro] = useState('');
  const [aberto, setAberto] = useState(true);
  const [abrir, setAbrir] = useState<string | null>(null);
  const [verBons, setVerBons] = useState(false);
  const [verMeses, setVerMeses] = useState(false);
  const [editSaldo, setEditSaldo] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);

  useEffect(() => { if (!tenantId) return; (async () => {
    try { setS(await carregarSaude(tenantId, hoje, 6)); } catch (e: any) { setErro(String(e?.message || e)); }
  })(); }, [tenantId, hoje, versao]);

  const salvarSaldo = async () => {
    const v = lerSaldo(editSaldo || '');
    if (v === null) { toast.error('Valor inválido (ex.: 2.194,18)'); return; }
    const { error } = await supabase.from('saldo_banco').upsert({ tenant_id: tenantId, conta: 'loja', valor: v, data: hoje, origem: 'digitado',
      updated_at: new Date().toISOString() }, { onConflict: 'tenant_id,conta' });
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    toast.success('Saldo salvo ✓'); setEditSaldo(null); setVersao(x => x + 1); aoMudar?.();
  };

  if (erro) return <div className="card" style={{ padding: 14, marginBottom: 12, color: '#ef4444' }}>❤️ Saúde da empresa: não consegui fazer a conta ({erro}).</div>;
  if (!s) return <div className="card" style={{ padding: 14, marginBottom: 12, fontSize: 13.5 }}>❤️ Saúde da empresa: fazendo a conta…</div>;

  const p = s.pagar, em = s.empatar, rt = s.retirada, cr = s.crediario, dv = s.dividas;
  const lin = (t: string, v: string, forte = false) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13,
    padding: '3px 0', fontWeight: forte ? 700 : 400 }}><span>{t}</span><span style={{ whiteSpace: 'nowrap' }}>{v}</span></div>;
  // cada item numa linha (bolinha + frase); os detalhes abrem ao tocar. Os que estão bem ficam juntos numa linha só.
  const bloco = (k: string, icone: string, titulo: string, sinal: Sinal, frase: string, corpo: ReactNode) =>
    <div key={k} style={{ borderTop: '1px solid var(--border)', padding: '8px 0' }}>
      <div style={{ display: 'flex', gap: 8, cursor: 'pointer', alignItems: 'baseline' }} onClick={() => setAbrir(abrir === k ? null : k)}>
        <span>{ICONE[sinal]}</span>
        <span style={{ fontSize: 13.5, flex: 1 }}><b>{icone} {titulo}:</b>{' '}
          <span style={{ color: sinal === 'vermelho' ? COR.vermelho : undefined }}>{frase}</span></span>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{abrir === k ? '▲' : 'ver ▼'}</span>
      </div>
      {abrir === k && <div style={{ maxWidth: 520, margin: '6px 0 2px 26px' }}>{corpo}</div>}
    </div>;
  const barra = (pct: number, cor: string) => <div style={{ height: 8, background: 'var(--border)', borderRadius: 4, margin: '6px 0' }}>
    <div style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: 8, background: cor, borderRadius: 4 }} /></div>;

  return (
    <div className="card" style={{ padding: 16, marginBottom: 14, borderTop: s.geral === 'vermelho' ? `3px solid ${COR.vermelho}` : undefined }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', cursor: 'pointer' }} onClick={() => setAberto(!aberto)}>
        <b style={{ fontSize: 16 }}>❤️ Saúde da empresa</b>
        <span style={{ fontSize: 20 }}>{ICONE[s.geral]}</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{aberto ? '▲ fechar' : '▼ abrir'}</span>
      </div>
      {!aberto && <div style={{ fontSize: 14, marginTop: 6, fontWeight: 600, color: s.geral === 'vermelho' ? COR.vermelho : undefined }}>{s.frase}</div>}
      {aberto && <>
        {(() => { const itens = [
          { s: p.sinal, el: bloco('pagar', '💵', 'Dá para pagar o que vence?', p.sinal, p.frase, <>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '3px 0', alignItems: 'center', flexWrap: 'wrap' }}>
              <span>Tem no banco{p.saldoData ? ` (${p.saldoOrigem === 'digitado' ? 'digitado' : 'extrato'} de ${dataBR(p.saldoData).slice(0, 5)})` : ''}</span>
              {editSaldo === null
                ? <span style={{ whiteSpace: 'nowrap' }}>{p.semSaldo ? '—' : R$(p.tem)} <button className="btn btn-secondary" style={{ padding: '1px 8px', fontSize: 12 }}
                  onClick={() => setEditSaldo(p.semSaldo ? '' : String(p.tem).replace('.', ','))}>✏️</button></span>
                : <span style={{ display: 'flex', gap: 4 }}><input className="form-input" inputMode="decimal" autoFocus value={editSaldo} placeholder="0,00"
                  style={{ width: 100, padding: '2px 6px' }} onChange={e => setEditSaldo(e.target.value)} onKeyDown={e => e.key === 'Enter' && salvarSaldo()} />
                  <button className="btn btn-primary" style={{ padding: '1px 8px', fontSize: 12 }} onClick={salvarSaldo}>Salvar</button>
                  <button className="btn btn-secondary" style={{ padding: '1px 8px', fontSize: 12 }} onClick={() => setEditSaldo(null)}>✕</button></span>}
            </div>
            {p.saldoVelho && <div style={{ fontSize: 12, color: COR.amarelo }}>⚠️ Saldo antigo: leia o extrato de novo ou digite o saldo de hoje.</div>}
            {lin(`+ Parcelas do crediário até ${dataBR(p.ate).slice(0, 5)}`, R$(p.entraCred))}
            {lin(`− Contas até ${dataBR(p.ate).slice(0, 5)} (${p.contas.length})`, R$(p.sai))}
            {lin(p.sobra >= 0 ? '= Sobra' : '= Falta', R$(Math.abs(p.sobra)), true)}
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Não conta as vendas novas nem o dinheiro da gaveta.
              {p.saldoLab ? ` Conta do laboratório: ${R$(p.saldoLab.valor)} (guardado para o laboratório, fora desta conta).` : ''}</div>
          </>) },
          { s: rt.sinal, el: bloco('retirada', '👤', 'Quanto aguenta de retirada', rt.sinal, rt.frase, <>
            {lin(`Pode tirar em ${nomeMes(s.mesAMes[s.mesAMes.length - 1].mes).split(' ')[0]}`, R0(rt.aguenta), true)}
            {lin('Já tirou', R$(rt.tirou))}
            {barra(rt.aguenta > 0 ? rt.tirou / rt.aguenta * 100 : rt.tirou > 0 ? 100 : 0, COR[rt.sinal])}
            {rt.passado && lin(`${nomeMes(rt.passado.mes).split(' ')[0][0].toUpperCase() + nomeMes(rt.passado.mes).split(' ')[0].slice(1)}: aguentava ${R0(rt.passado.aguentava)}`,
              `tirou ${R0(rt.passado.tirou)}`)}
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Conta: o que a loja vende no ritmo do mês × o que sobra das vendas
              ({String(s.margemPct).replace('.', ',')}%) − contas fixas, despesas e empréstimos. Muda conforme as vendas.</div>
          </>) },
          { s: em.sinal, el: bloco('empatar', '📊', 'Quanto vender para empatar', em.sinal, em.frase, <>
            {lin('Precisa vender no mês', R0(em.empate), true)}
            {lin('Vendeu até hoje', R$(em.vendeu))}
            {barra(em.empate ? em.vendeu / em.empate * 100 : 100, COR[em.sinal])}
            {lin('Gastos do mês', R0(em.gastos))}
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Contas fixas {R0(em.fixasMes)} + outras despesas {R0(em.outras)}, divididos
              pelo que sobra das vendas ({String(em.margemPct).replace('.', ',')}%).</div>
          </>) },
          { s: cr.sinal, el: bloco('cred', '📒', 'Crediário atrasado', cr.sinal, cr.frase, <>
            {lin('A receber', R$(cr.aReceber))}
            {lin(`Atrasado (${String(cr.pct).replace('.', ',')}%)`, R$(cr.atrasado), true)}
            {barra(cr.pct, COR[cr.sinal])}
            {cr.antigo > 0 && lin('Carnês de mais de 1 ano', R$(cr.antigo))}
          </>) },
          { s: dv.sinal, el: bloco('dividas', '🏦', 'Dívidas', dv.sinal, dv.frase, <>
            {dv.linhas.map(l => <div key={l.nome}>{lin(`${l.nome}${l.ate ? ` (até ${mesCurto(l.ate)})` : ' (sem data para acabar)'}`, R$(l.falta))}</div>)}
            {dv.linhas.length > 0 && lin('Total', R$(dv.total), true)}
          </>) },
          ];
          const ruins = itens.filter(i => i.s !== 'verde'), bons = itens.filter(i => i.s === 'verde');
          return <div style={{ marginTop: 10 }}>
            {ruins.map(i => i.el)}
            {bons.length > 0 && <div style={{ borderTop: '1px solid var(--border)', padding: '8px 0', fontSize: 13.5, cursor: 'pointer' }}
              onClick={() => setVerBons(!verBons)}>🟢 {bons.length} em dia <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{verBons ? '▲' : 'ver ▼'}</span></div>}
            {verBons && bons.map(i => i.el)}
          </div>; })()}
        <div style={{ marginTop: 12, overflowX: 'auto' }}>
          <span style={{ fontSize: 13.5, cursor: 'pointer', fontWeight: 600 }} onClick={() => setVerMeses(!verMeses)}>📈 Mês a mês <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 }}>{verMeses ? '▲' : 'ver ▼'}</span></span>
          {verMeses && <><table style={{ width: '100%', fontSize: 12.5, borderCollapse: 'collapse', marginTop: 6, minWidth: 330 }}>
            <thead><tr style={{ color: 'var(--text-muted)', textAlign: 'right' }}>
              <th style={{ textAlign: 'left', padding: 4 }}>Mês</th><th style={{ padding: 4, textAlign: 'right' }}>Vendeu</th><th style={{ padding: 4, textAlign: 'right' }}>Lucro</th>
              <th style={{ padding: 4, textAlign: 'right' }}>Aguentava</th><th style={{ padding: 4, textAlign: 'right' }}>Tirou</th></tr></thead>
            <tbody>{s.mesAMes.map(m => <tr key={m.mes} style={{ borderTop: '1px solid var(--border)', textAlign: 'right' }}>
              <td style={{ textAlign: 'left', padding: 4 }}>{mesCurto(m.mes)}{m.emAndamento ? ' ⏳' : ''}</td>
              <td style={{ padding: 4 }}>{R0(m.vendeu)}</td>
              <td style={{ padding: 4, color: m.lucro !== null && m.lucro < 0 ? COR.vermelho : undefined }}>{m.lucro === null ? '—' : R0(m.lucro)}</td>
              <td style={{ padding: 4 }}>{m.aguentava === null ? '—' : R0(m.aguentava)}</td>
              <td style={{ padding: 4, color: m.tirou !== null && m.aguentava !== null && m.tirou > m.aguentava ? COR.vermelho : undefined }}>{m.tirou === null ? '—' : R0(m.tirou)}</td>
            </tr>)}</tbody>
          </table>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>"—": mês sem as despesas lançadas no sistema. ⏳ mês em andamento.</div></>}
        </div>
      </>}
    </div>
  );
}
