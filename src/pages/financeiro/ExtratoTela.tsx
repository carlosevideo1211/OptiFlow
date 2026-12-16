// 🏦 Ler extrato (Etapa 3B, 04/12/2026). Só o dono. O arquivo vai para a função ler-extrato (leitor do Centofin); a
// comparação e o que gravar ficam em ./extrato.ts.
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import { CATEGORIAS_RAPIDAS, RETIRADA } from './despesas';
import { ACOES, NOME_ACAO, montarGravacoes, pronta, separar, type Conta, type Linha, type Mov } from './extrato';

const R$ = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
const MAX = 10 * 1024 * 1024;
const CATS = CATEGORIAS_RAPIDAS.filter(c => c !== RETIRADA);

function lerArquivo(f: File) {
  return new Promise<string>((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => erro(r.error); r.readAsDataURL(f); });
}

export function LerExtrato({ aoFechar, aoLancar }: { aoFechar: () => void; aoLancar: () => void }) {
  const { tenantId } = useAuth();
  const [conta, setConta] = useState<Conta>('loja');
  const [lendo, setLendo] = useState(false);
  const [res, setRes] = useState<{ faltam: Linha[]; jaLancados: number; foraDaConta: number; ignoradas: number } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [, setVersao] = useState(0);
  // 16/12/2026: a conta do laboratório (e o "Passei para o laboratório") só aparece com o botão
  // "Conta separada do laboratório" ligado em Configurações (store_settings.conta_lab_ativa)
  const [temLab, setTemLab] = useState(false);
  useEffect(() => {
    if (!tenantId) return;
    supabase.from('store_settings').select('conta_lab_ativa').eq('tenant_id', tenantId).maybeSingle()
      .then(({ data }) => setTemLab(!!(data as any)?.conta_lab_ativa));
  }, [tenantId]);
  const mexe = (l: Linha, m: Partial<Linha>) => { Object.assign(l, m); setVersao(v => v + 1); };

  const ler = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > MAX) { toast.error('Arquivo grande demais (máximo 10 MB).'); return; }
    setLendo(true); setRes(null);
    try {
      const arquivo = await lerArquivo(f);
      const { data, error } = await supabase.functions.invoke('ler-extrato', { body: { arquivo, nome: f.name } });
      if (error || data?.error) {
        let msg = data?.error || error?.message;
        try { const b = await (error as any)?.context?.json?.(); if (b?.error) msg = b.error; } catch { /* sem corpo */ }
        throw new Error(msg);
      }
      const movs: Mov[] = (data?.movimentos || []).map((m: any) => ({ data: m.data, valor: Number(m.valor), descricao: m.descricao || '', id: m.id || '' }));
      if (!movs.length) throw new Error('Não achei movimentos nesse arquivo.');
      // Etapa 7: o último saldo do extrato vai para a "Saúde da empresa" (só se for mais novo que o guardado)
      if (data?.saldo?.data && isFinite(Number(data.saldo.valor))) {
        const { data: atual } = await supabase.from('saldo_banco').select('data').eq('tenant_id', tenantId).eq('conta', conta).maybeSingle();
        if (!atual || String((atual as any).data) <= data.saldo.data)
          await supabase.from('saldo_banco').upsert({ tenant_id: tenantId, conta, valor: Number(data.saldo.valor), data: data.saldo.data,
            origem: 'extrato', updated_at: new Date().toISOString() }, { onConflict: 'tenant_id,conta' });
      }
      const desde = movs.map(m => m.data).sort()[0];
      const inicio = new Date(Date.parse(desde + 'T12:00:00Z') - 6 * 864e5).toISOString().slice(0, 10);
      const [lancs, labMovs, regras, aj] = await Promise.all([
        fetchAllRows<any>((rf, rt) => supabase.from('financial_transactions').select('type, status, amount, paid_at, due_date, extrato_id')
          .eq('tenant_id', tenantId).eq('type', 'despesa').eq('status', 'pago').gte('paid_at', `${inicio}T00:00:00Z`).range(rf, rt)),
        fetchAllRows<any>((rf, rt) => supabase.from('lab_caixa_mov').select('data, tipo, valor, extrato_id').eq('tenant_id', tenantId).range(rf, rt)),
        fetchAllRows<any>((rf, rt) => supabase.from('extrato_regras').select('conta, chave, acao, categoria').eq('tenant_id', tenantId).range(rf, rt)),
        supabase.from('lab_ajustes').select('caixa_inicio').eq('tenant_id', tenantId).maybeSingle(),
      ]);
      if (conta === 'lab' && !(aj.data as any)?.caixa_inicio) throw new Error('A conta do laboratório ainda não tem data de início. Fale com o suporte do OptiFlow.');
      setRes(separar({ conta, movs, lancs: lancs.map(l => ({ ...l, amount: Number(l.amount) })),
        labMovs: labMovs.map(m => ({ ...m, valor: Number(m.valor) })), regras, desde: conta === 'lab' ? (aj.data as any).caixa_inicio : null }));
    } catch (e: any) { toast.error(String(e?.message || e)); }
    setLendo(false);
  };

  const lancar = async () => {
    if (!res) return;
    const g = montarGravacoes(conta, res.faltam, tenantId!);
    if (!g.fts.length && !g.labMovs.length && !g.regras.length) { toast.error('Escolha o que é cada saída.'); return; }
    setSalvando(true);
    const erros: string[] = [];
    if (g.fts.length) { const { error } = await supabase.from('financial_transactions').upsert(g.fts, { onConflict: 'tenant_id,extrato_id', ignoreDuplicates: true }); if (error) erros.push(error.message); }
    if (g.labMovs.length) { const { error } = await supabase.from('lab_caixa_mov').upsert(g.labMovs, { onConflict: 'tenant_id,extrato_id', ignoreDuplicates: true }); if (error) erros.push(error.message); }
    if (g.regras.length) { const { error } = await supabase.from('extrato_regras').upsert(g.regras, { onConflict: 'tenant_id,conta,chave' }); if (error) erros.push(error.message); }
    setSalvando(false);
    if (erros.length) { toast.error('Não salvou tudo: ' + erros[0]); return; }
    toast.success(`${g.fts.length + g.labMovs.length} lançado(s) ✓`);
    aoLancar(); aoFechar();
  };

  const prontas = res ? res.faltam.filter(pronta).length : 0;
  const chip = (ativo: boolean, cor = '#6366f1') => ({ padding: '3px 9px', fontSize: 12, borderRadius: 14, cursor: 'pointer',
    border: `1px solid ${ativo ? cor : 'var(--border)'}`, background: ativo ? cor : 'transparent', color: ativo ? '#fff' : 'inherit' });

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 720, width: '96%' }} onClick={e => e.stopPropagation()}>
        <div className="modal-header"><h2 className="modal-title">🏦 Ler extrato</h2>
          <button onClick={aoFechar}><X size={18} /></button></div>
        <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
          {temLab && <>
          <div style={{ fontSize: 13, marginBottom: 6 }}>De qual conta é o extrato?</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <button style={chip(conta === 'loja')} onClick={() => { setConta('loja'); setRes(null); }}>🏪 Conta da loja</button>
            <button style={chip(conta === 'lab')} onClick={() => { setConta('lab'); setRes(null); }}>🔬 Conta do laboratório</button>
          </div></>}
          <label className="btn btn-primary" style={{ display: 'inline-block', cursor: lendo ? 'wait' : 'pointer' }}>
            {lendo ? 'Lendo o extrato…' : '📄 Escolher o arquivo'}
            <input type="file" accept=".pdf,.ofx,.csv,.txt,image/*" style={{ display: 'none' }} disabled={lendo}
              onChange={e => { ler(e.target.files?.[0]); e.target.value = ''; }} /></label>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>Baixe o extrato no app do banco (PDF, print, OFX ou CSV) e escolha o arquivo aqui.
            O sistema não entra no banco. {conta === 'loja' ? 'Aparecem só as saídas que ainda não estão lançadas.'
              : 'Entradas: Passei ou Solar pagou. Saídas: compras do laboratório.'}</div>
          {res && <>
            <div style={{ fontSize: 13, margin: '12px 0 6px' }}>
              <b>{res.faltam.length ? `${res.faltam.length} para lançar` : '🟢 Nada novo: tudo já está lançado.'}</b>
              <span style={{ color: 'var(--text-muted)' }}> · {res.jaLancados} já lançado(s){res.ignoradas ? ` · ${res.ignoradas} ignorado(s) pelo que você ensinou` : ''}
                {res.foraDaConta ? ` · ${res.foraDaConta} ${conta === 'loja' ? 'entrada(s) não aparecem' : 'de antes do início da conta'}` : ''}</span></div>
            {res.faltam.map((l, i) => {
              const saida = l.mov.valor < 0;
              return <div key={l.extratoId} style={{ padding: '8px 0', borderTop: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5 }}>
                  <span>{dataBR(l.mov.data)} · {l.mov.descricao || '(sem descrição)'}{l.aprendida && <span title="Você já ensinou" style={{ marginLeft: 6 }}>🧠</span>}</span>
                  <b style={{ color: saida ? '#f87171' : '#22c55e', whiteSpace: 'nowrap' }}>{saida ? '−' : '+'}{R$(Math.abs(l.mov.valor))}</b></div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                  {ACOES[conta][saida ? 'saida' : 'entrada'].filter(a => temLab || a !== 'passei').map(a => <button key={a} style={chip(l.acao === a, a === 'ignorar' ? '#64748b' : '#6366f1')}
                    onClick={() => mexe(l, { acao: a, categoria: a === 'despesa' ? l.categoria : null })}>{NOME_ACAO[a]}</button>)}
                </div>
                {l.acao === 'despesa' && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                  {CATS.map(c => <button key={c} style={chip(l.categoria === c, '#dc2626')} onClick={() => mexe(l, { categoria: c })}>{c}</button>)}</div>}
                {i === 0 && !l.acao && <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>Toque no que é. O sistema lembra o nome para a próxima vez.</div>}
              </div>;
            })}
          </>}
        </div>
        <div className="modal-footer" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn btn-secondary" onClick={aoFechar}>Fechar</button>
          {res && res.faltam.length > 0 && <button className="btn btn-primary" disabled={salvando} onClick={lancar}>
            {salvando ? 'Lançando…' : `Lançar ${prontas}`}</button>}
        </div>
      </div>
    </div>
  );
}
