// Ligar e desligar as avaliações do exame direto na tela da consulta (28/11/2026, pedido do Carlos).
// É o mesmo ajuste de Consultas > Configurações > Ficha Clínica (clinic_settings.ficha_layout): vale para todas as
// consultas da clínica. Aqui só liga/desliga; a ordem e o rodapé continuam lá e não são perdidos.
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { SlidersHorizontal, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';

export const SECOES_PADRAO = [
  'Anamnese', 'Prescrição do Último Exame', 'Acuidade Visual', 'Biomicroscopia',
  'Ceratometria', 'Tonometria', 'Forometria', 'Oftalmoscopia',
  'Retinoscopia Dinâmica', 'Retinoscopia Estática', 'Avaliação Motora', 'RX Final',
  'Amplitude de Acomodação', 'Afinamento', 'DX (Diagnóstico)',
  'Flexibilidade e Facilidade de Acomodação', 'Adição', 'PPC',
  'Reflexos Pupilares', 'Reservas Fusionais', 'Subjetivo', 'Teste Ambulatorial',
].map((nome, i) => ({ key: `secao_${i + 1}`, nome, ativo: true }));

// Chave salva na ficha -> parte da tela de atendimento.
export const SECAO_KEY_MAP: Record<string, string> = {
  secao_1: 'anamnese', secao_2: 'ult_prescricao', secao_3: 'acuidade', secao_4: 'biomicroscopia',
  secao_5: 'ceratometria', secao_6: 'tonometria', secao_7: 'forometria', secao_8: 'oftalmoscopia',
  secao_9: 'retin_din', secao_10: 'retin_est', secao_11: 'aval_motora', secao_12: 'rx_final',
  secao_13: 'amplitude', secao_14: 'afinamento', secao_15: 'dx', secao_16: 'flexibilidade', secao_17: 'adicao',
  secao_18: 'ppc', secao_19: 'reflexos', secao_20: 'reservas', secao_21: 'subjetivo', secao_22: 'ambulatorial',
};

interface Secao { key: string; nome: string; ativo: boolean; }

export default function EscolherAvaliacoes({ tenantId, aoSalvar }: { tenantId: string; aoSalvar: (secoesAtivasEmOrdem: string[]) => void }) {
  const [aberto, setAberto] = useState(false);
  const [secoes, setSecoes] = useState<Secao[] | null>(null);
  const [registro, setRegistro] = useState<{ id: string | null; layout: any }>({ id: null, layout: null });
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    setSecoes(null);
    supabase.from('clinic_settings').select('id, ficha_layout').eq('tenant_id', tenantId).maybeSingle().then(({ data, error }) => {
      if (error) { toast.error('Não abriu: ' + error.message); setAberto(false); return; }
      const fl = (data as any)?.ficha_layout;
      const salvas: Secao[] = fl && Array.isArray(fl.secoes) && fl.secoes.length ? fl.secoes : [];
      // Mantém a ordem salva e acrescenta no fim alguma avaliação que ainda não estava na lista. Se a clínica já tinha
      // escolhido, a que faltava vem DESLIGADA (hoje ela não aparece na consulta; salvar não pode fazê-la aparecer).
      const lista = [...salvas, ...SECOES_PADRAO.filter(p => !salvas.some(s => s.key === p.key)).map(p => ({ ...p, ativo: !salvas.length }))];
      setRegistro({ id: (data as any)?.id || null, layout: fl || null });
      setSecoes(lista);
    });
  }, [aberto, tenantId]);

  const salvar = async () => {
    if (!secoes) return;
    setSalvando(true);
    const layout = { rodape_ativo: false, rodape_html: '', ...(registro.layout || {}), secoes };
    const { error } = registro.id
      ? await supabase.from('clinic_settings').update({ ficha_layout: layout }).eq('id', registro.id)
      : await supabase.from('clinic_settings').insert([{ tenant_id: tenantId, ficha_layout: layout }]);
    setSalvando(false);
    if (error) { toast.error('Não salvou: ' + error.message); return; }
    aoSalvar(secoes.filter(s => s.ativo).map(s => SECAO_KEY_MAP[s.key]).filter(Boolean));
    toast.success('Avaliações salvas. Vale para todas as consultas.');
    setAberto(false);
  };

  const todas = (ativo: boolean) => setSecoes(l => l && l.map(s => ({ ...s, ativo })));
  const bt: React.CSSProperties = { padding: '5px 10px', borderRadius: 6, border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 12, fontWeight: 600 };

  return (
    <>
      <button className="btn btn-secondary" onClick={() => setAberto(true)} title="Ligar ou desligar avaliações do exame"
        style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}><SlidersHorizontal size={13} /> Avaliações</button>
      {aberto && (
        <div role="dialog" aria-modal="true" aria-label="Escolher avaliações" onClick={() => setAberto(false)}
          style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="card" onClick={e => e.stopPropagation()} style={{ width: 'min(560px, 100%)', maxHeight: '90vh', display: 'flex', flexDirection: 'column', padding: 20, gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 16 }}>Avaliações do exame</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Marque as que você usa. Vale para todas as consultas. Nada do que já foi preenchido é apagado.</div>
              </div>
              <button style={bt} onClick={() => setAberto(false)} aria-label="Fechar"><X size={14} /></button>
            </div>
            {!secoes ? <div style={{ padding: 20, color: 'var(--text-muted)' }}>Carregando...</div> : <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', flex: 1 }}>{secoes.filter(s => s.ativo).length} de {secoes.length} ligadas</span>
                <button style={bt} onClick={() => todas(true)}>Ligar todas</button>
                <button style={bt} onClick={() => todas(false)}>Desligar todas</button>
              </div>
              <div style={{ overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 6 }}>
                {secoes.map(s => (
                  <label key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 13,
                    border: '1px solid ' + (s.ativo ? '#6366f1' : 'var(--border)'), background: s.ativo ? 'rgba(99,102,241,.1)' : 'transparent', opacity: s.ativo ? 1 : 0.65 }}>
                    <input type="checkbox" checked={s.ativo} onChange={() => setSecoes(l => l && l.map(x => x.key === s.key ? { ...x, ativo: !x.ativo } : x))} />
                    {s.nome}
                  </label>
                ))}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn btn-secondary" onClick={() => setAberto(false)}>Cancelar</button>
                <button className="btn btn-primary" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar'}</button>
              </div>
            </>}
          </div>
        </div>
      )}
    </>
  );
}
