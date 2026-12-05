// Cartão "🔔 Para hoje" no Dashboard (Etapa 5, 04/12/2026). Só o dono e só onde store_settings.despesas_novo está ligado.
// Regras em ./avisosInicio.ts; lê o que as Etapas 1 a 4 já guardam (nada novo no banco).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabase';
import { fetchAllRows } from '../../lib/fetchAll';
import { toLocalDateStr } from '../crediario/crediarioTypes';
import { carregarItens } from '../lab/ContaLabTela';
import { resumoConta } from '../lab/contaLab';
import { listaCompra, type Prod } from '../lab/compraGrande';
import { useBaseLab } from '../lab/CompraGrandeTelas';
import { carregarViagem } from '../../../supabase/functions/centofin-sync/viagem.ts';
import { useDespesasNovo } from './DespesasNovo';
import { COMPRA_DIAS_ANTES, diasEntre, montarAvisos, type Aviso } from './avisosInicio';
import { carregarSaude } from './SaudeEmpresa';
import { ICONE, type Saude } from './saude';

const COR = { vermelho: '#ef4444', amarelo: '#d97706', azul: '#0e7490' };

export function AvisosInicio() {
  const { dono, ligado } = useDespesasNovo();
  return dono && ligado ? <Cartao /> : null;
}

function Cartao() {
  const { tenantId } = useAuth();
  const navigate = useNavigate();
  const hoje = toLocalDateStr();
  const [dados, setDados] = useState<any>(null);
  const [saude, setSaude] = useState<Saude | null>(null);   // Etapa 7: o sinal geral (a conta completa fica no Resultado)
  const [prods, setProds] = useState<Prod[]>([]);   // só carrega perto da compra grande (a conta é pesada)
  const { base } = useBaseLab(prods);

  useEffect(() => { if (!tenantId) return; carregarSaude(tenantId, hoje, 2).then(setSaude).catch(() => setSaude(null)); }, [tenantId, hoje]);

  useEffect(() => { if (!tenantId) return; (async () => {
    const tenta = async <T,>(f: () => Promise<T>, se: T): Promise<T> => { try { return await f(); } catch { return se; } };
    const [lancs, aj] = await Promise.all([
      fetchAllRows<any>((rf, rt) => supabase.from('financial_transactions').select('type, status, category, description, amount, due_date')
        .eq('tenant_id', tenantId).eq('type', 'despesa').eq('status', 'pendente').range(rf, rt)),
      supabase.from('lab_ajustes').select('*').eq('tenant_id', tenantId).maybeSingle(),
    ]);
    const a: any = aj.data || {};
    const [lab, viagem] = await Promise.all([
      a.caixa_inicio ? tenta(async () => {
        const [itens, movs, envios] = await Promise.all([
          carregarItens(tenantId, a.caixa_inicio, Number(a.armacao_lab || 0)),
          fetchAllRows<any>((rf, rt) => supabase.from('lab_caixa_mov').select('data, tipo, valor').eq('tenant_id', tenantId).range(rf, rt)),
          fetchAllRows<any>((rf, rt) => supabase.from('lab_mov').select('delta, valor_par, loja, created_at').eq('tenant_id', tenantId)
            .eq('motivo', 'envio').gte('created_at', `${a.caixa_inicio}T04:00:00Z`).range(rf, rt)),
        ]);
        const ms = movs.map(m => ({ ...m, valor: Number(m.valor) }));
        const r = resumoConta({ inicio: a.caixa_inicio, hoje, itens, movs: ms, envios });
        const passei = ms.filter(m => m.tipo === 'passei').map(m => m.data).sort();
        return { falta: r.falta, saldo: r.saldo, inicio: a.caixa_inicio, ultimoPassei: passei.length ? passei[passei.length - 1] : null };
      }, null) : Promise.resolve(null),
      tenta(async () => {
        const v: any = await carregarViagem(supabase, tenantId);
        if (!v.ligada) return null;
        return { leve: Number(v.viagem.leve || 0), osEsperando: Number(v.viagem.osEsperando || 0),
          grausPrateleira: v.viagem.linhas.filter((l: any) => l.motivo === 'prateleira' && l.leve > 0).length };
      }, null),
    ]);
    const pedido: string | null = a.data_pedido || null;
    const pertoDaCompra = !!pedido && diasEntre(hoje, pedido) >= 0 && diasEntre(hoje, pedido) <= COMPRA_DIAS_ANTES;
    if (pertoDaCompra) {
      const { data } = await supabase.from('lab_produto').select('product_id, tipo, preco_par').eq('tenant_id', tenantId);
      const ids = (data || []).map((r: any) => r.product_id);
      const { data: ps } = ids.length ? await supabase.from('products').select('id, name').in('id', ids) : { data: [] as any[] };
      const nomes = new Map((ps || []).map((p: any) => [p.id, String(p.name).trim()]));
      setProds((data || []).map((r: any) => ({ product_id: r.product_id, tipo: r.tipo, preco_par: +r.preco_par, nome: nomes.get(r.product_id) || '?' })) as any);
    }
    setDados({ lancs: lancs.map(l => ({ ...l, amount: Number(l.amount) })), lab, viagem, pedido: pertoDaCompra ? pedido : null });
  })(); }, [tenantId, hoje]);

  const custoCompra = useMemo(() => base && prods.length ? listaCompra(base.graus, prods, base.ajustes, base.diasHist).custo : null, [base, prods]);
  const avisos: Aviso[] = useMemo(() => dados ? montarAvisos({ hoje, lancs: dados.lancs, lab: dados.lab, viagem: dados.viagem,
    compra: dados.pedido ? { dataPedido: dados.pedido, custo: custoCompra, saldo: dados.lab?.saldo || 0 } : null }) : [], [dados, custoCompra, hoje]);

  if (!dados) return null;
  return (
    <div className="card" style={{ padding: 16, marginBottom: 20, borderTop: `3px solid ${avisos.some(a => a.nivel === 'vermelho') ? COR.vermelho : avisos.length ? COR.amarelo : '#22c55e'}` }}>
      <b style={{ fontSize: 15 }}>🔔 Para hoje</b>
      {saude && <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', marginTop: 6, flexWrap: 'wrap',
        borderBottom: '1px solid var(--border)' }}>
        <span style={{ fontSize: 13.5, flex: '1 1 220px', fontWeight: saude.geral === 'vermelho' ? 700 : 400, color: saude.geral === 'vermelho' ? COR.vermelho : undefined }}>
          ❤️ Saúde da empresa {ICONE[saude.geral]} {saude.frase}</span>
        <button className="btn btn-secondary" style={{ padding: '3px 10px', fontSize: 12.5 }}
          onClick={() => navigate('/financeiro?aba=resultado')}>Ver a saúde →</button>
      </div>}
      {avisos.length === 0
        ? <div style={{ fontSize: 13.5, marginTop: 8 }}>🟢 Tudo em dia.</div>
        : avisos.map((a, i) => <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0',
          borderTop: i ? '1px solid var(--border)' : undefined, marginTop: i ? 0 : 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13.5, flex: '1 1 220px', color: a.nivel === 'vermelho' ? COR.vermelho : undefined, fontWeight: a.nivel === 'vermelho' ? 700 : 400 }}>
            {a.icone} {a.texto}</span>
          <button className="btn btn-secondary" style={{ padding: '3px 10px', fontSize: 12.5, borderColor: COR[a.nivel] }}
            onClick={() => navigate(a.link)}>{a.botao} →</button>
        </div>)}
    </div>
  );
}
