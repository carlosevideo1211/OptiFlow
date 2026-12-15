// Baixas do Crediário: quem deu baixa em cada parcela (baixas_log). Diferente da aba Recebimentos (todo dinheiro que
// entrou, por financial_transactions). 14/12/2026 (pedido do Carlos): busca por período (setas do mês ou De/Até),
// total do período e um botão "Imprimir / Baixar" (Imprimir, Baixar PDF e Baixar Excel). Antes a tela mostrava só as
// últimas 200 baixas, por isso parecia que a história começava em 09/11.
import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { fetchAllRows } from '../lib/fetchAll';
import { norm } from '../utils/normalize';
import { toLocalDateStr } from './crediario/crediarioTypes';
import { abrirDocumentoImprimivel, getCabecalhoLoja, printBaseStyle, type DadosLoja, type CelulaExcel } from '../utils/printDoc';

const fimDoMes = (mes: string) => toLocalDateStr(new Date(+mes.slice(0, 4), +mes.slice(5, 7), 0));
const somarDias = (s: string, n: number) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return toLocalDateStr(d); };
const br = (s: string) => s.split('-').reverse().join('/');
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default function BaixasTab({ loja = null }: { loja?: DadosLoja | null } = {}) {
  const { tenantId } = useAuth();
  const hoje = toLocalDateStr();
  const [de, setDe] = useState(hoje.slice(0, 8) + '01');
  const [ate, setAte] = useState(fimDoMes(hoje.slice(0, 7)));
  const [verPeriodo, setVerPeriodo] = useState(false);
  const [baixasLog, setBaixasLog] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');

  const load = async () => {
    if (!tenantId || !de || !ate || de > ate) return;
    setLoading(true);
    try {
      // created_at é gravado em UTC: busca com 1 dia de folga e filtra pelo dia local
      const rows = await fetchAllRows<any>((rf, rt) => supabase.from('baixas_log').select('*').eq('tenant_id', tenantId)
        .gte('created_at', somarDias(de, -1)).lte('created_at', somarDias(ate, 1) + 'T23:59:59')
        .order('created_at', { ascending: false }).order('id').range(rf, rt));
      setBaixasLog(rows.filter(b => { const d = toLocalDateStr(new Date(b.created_at)); return d >= de && d <= ate; }));
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [tenantId, de, ate]);  // eslint-disable-line react-hooks/exhaustive-deps

  const mesInteiro = de.slice(8) === '01' && ate === fimDoMes(de.slice(0, 7));
  const nomePeriodo = mesInteiro
    ? (m => m.charAt(0).toUpperCase() + m.slice(1))(new Date(de.slice(0, 7) + '-15T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }))
    : `${br(de)} a ${br(ate)}`;
  const mudarMes = (n: number) => {
    const d = new Date(+de.slice(0, 4), +de.slice(5, 7) - 1 + n, 1);
    const mes = toLocalDateStr(d).slice(0, 7);
    setDe(mes + '-01'); setAte(fimDoMes(mes));
  };

  const fmt = (n: number) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const fmtDT = (d: string) => d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '--';
  const filtered = baixasLog.filter(b => !search || norm(b.customer_name).includes(norm(search)) || norm(b.operator_name).includes(norm(search)));
  const total = filtered.reduce((s, b) => s + (Number(b.paid_amount) || 0), 0);
  const titulo = 'Baixas do crediário — ' + nomePeriodo + (search.trim() ? ` (busca: ${search.trim()})` : '');

  const imprimir = () => {
    const linhas = filtered.map(b => '<tr><td>' + esc(fmtDT(b.created_at)) + '</td><td>' + esc(b.operator_name || '--') + '</td><td>'
      + esc(b.customer_name || '--') + (b.renegociacao ? ' (renegociação)' : '') + '</td><td style="text-align:center">' + esc(b.installment_number) + '</td>'
      + '<td style="text-align:right">' + fmt(b.amount) + '</td><td style="text-align:right">' + fmt(b.paid_amount)
      + (b.is_partial ? '<br/><small>parcial · falta ' + fmt(b.balance) + '</small>' : '') + '</td></tr>').join('');
    const body = getCabecalhoLoja(loja, titulo)
      + `<p><b>${filtered.length} baixa(s) · ${fmt(total)} recebido</b></p>`
      + '<table><tr><th>Data/hora</th><th>Operador</th><th>Cliente</th><th>Parcela</th><th>Valor</th><th>Pago</th></tr>' + linhas
      + `<tr><td colspan="5"><b>Total</b></td><td style="text-align:right"><b>${fmt(total)}</b></td></tr></table>`;
    const planilha: CelulaExcel[][] = [
      [titulo], [],
      ['Data/hora', 'Operador', 'Cliente', 'Parcela', 'Valor', 'Pago', 'Falta (parcial)'],
      ...filtered.map(b => [fmtDT(b.created_at), b.operator_name || '', (b.customer_name || '') + (b.renegociacao ? ' (renegociação)' : ''),
        Number(b.installment_number) || null, { v: Number(b.amount) || 0, z: '#,##0.00' }, { v: Number(b.paid_amount) || 0, z: '#,##0.00' },
        b.is_partial ? { v: Number(b.balance) || 0, z: '#,##0.00' } : null] as CelulaExcel[]),
      ['Total', '', '', '', '', { f: `SUM(F4:F${3 + filtered.length})`, v: total, z: '#,##0.00' }],
    ];
    const nomeArq = 'baixas-crediario_' + de + '_a_' + ate;
    abrirDocumentoImprimivel({
      title: 'Baixas do crediário', filename: nomeArq + '.pdf',
      css: printBaseStyle + 'table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #ccc;padding:4px 6px;text-align:left}small{color:#666}',
      body, windowFeatures: 'width=900,height=900',
      excel: { filename: nomeArq + '.xlsx', planilhas: [{ nome: 'Baixas', linhas: planilha, larguras: [18, 16, 36, 8, 12, 12, 14] }] },
    });
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: 10, marginBottom: verPeriodo ? 10 : 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="form-input" placeholder="Buscar por cliente ou operador..." value={search} onChange={e => setSearch(e.target.value)} style={{ maxWidth: 320, flex: 1, minWidth: 200 }} />
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button className="btn btn-secondary" style={{ padding: '6px 12px' }} onClick={() => mudarMes(-1)} title="Mês anterior">‹</button>
          <b style={{ minWidth: 150, textAlign: 'center', fontSize: 14 }}>{nomePeriodo}</b>
          <button className="btn btn-secondary" style={{ padding: '6px 12px' }} onClick={() => mudarMes(1)} title="Próximo mês">›</button>
        </div>
        <button className="btn btn-secondary" onClick={() => setVerPeriodo(!verPeriodo)}>Período ▾</button>
        <div style={{ flex: 1 }} />
        <button className="btn btn-primary" onClick={imprimir} disabled={!filtered.length}>🖨️ Imprimir / Baixar</button>
      </div>
      {verPeriodo && <div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
        De <input type="date" className="form-input" style={{ width: 160 }} value={de} max={ate} onChange={e => e.target.value && setDe(e.target.value)} />
        até <input type="date" className="form-input" style={{ width: 160 }} value={ate} min={de} onChange={e => e.target.value && setAte(e.target.value)} />
      </div>}
      {!loading && filtered.length > 0 && <div style={{ fontSize: 14, marginBottom: 12 }}>
        <b>{filtered.length} baixa{filtered.length > 1 ? 's' : ''} · {fmt(total)} recebido</b></div>}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Carregando...</div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)', fontSize: 14 }}>Nenhuma baixa em {nomePeriodo.toLowerCase()}.</div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: 'var(--bg)' }}>
                {['Data/Hora', 'Operador', 'Cliente', 'Parcela', 'Valor', 'Pago'].map(h => (
                  <th key={h} style={{ padding: '10px 12px', fontSize: 12, fontWeight: 600, textAlign: 'left', color: 'var(--text-muted)', borderBottom: '1px solid var(--border)' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map(b => (
                <tr key={b.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '10px 12px', fontSize: 12 }}>{fmtDT(b.created_at)}</td>
                  <td style={{ padding: '10px 12px', fontSize: 12, fontWeight: 600 }}>{b.operator_name || '--'}</td>
                  <td style={{ padding: '10px 12px', fontSize: 12 }}>{b.customer_name || '--'}{b.renegociacao && <span title="Parcela de um carnê de renegociação de dívida" style={{display:'inline-block',marginLeft:6,padding:'1px 8px',borderRadius:20,fontSize:10,fontWeight:700,background:'rgba(99,102,241,.15)',color:'#818cf8',border:'1px solid rgba(99,102,241,.4)',verticalAlign:'middle'}}>🔁 RENEGOCIAÇÃO</span>}</td>
                  <td style={{ padding: '10px 12px', fontSize: 12 }}>#{b.installment_number}</td>
                  <td style={{ padding: '10px 12px', fontSize: 12 }}>{fmt(b.amount)}</td>
                  <td style={{ padding: '10px 12px', fontSize: 12, fontWeight: 600 }}>
                    {fmt(b.paid_amount)}
                    {b.is_partial && <div style={{ fontSize: 11, fontWeight: 500, color: '#eab308' }}>parcial · falta {fmt(b.balance)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
