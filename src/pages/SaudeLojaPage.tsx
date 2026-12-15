// ❤️ Saúde da loja — 4º comando do Financeiro (08/12/2026, pedido do Carlos: "Financeiro e Estoque as telas que tem no
// sistema hoje estão muito boas e não quero que mude... neste quarto comando vc poderia colocar essas informações").
// Três respostas no alto (deu lucro? quanto a loja vale? dá para pagar?) e, embaixo, a mesma "Saúde da empresa" do
// Resultado com os detalhes. Só o dono. Contas em ./financeiro/saude.ts.
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { fetchAllRows } from '../lib/fetchAll';
import { toLocalDateStr } from './crediario/crediarioTypes';
import { carregarSaude, SaudeEmpresa } from './financeiro/SaudeEmpresa';
import { nomeMes } from './financeiro/resultado';
import type { Saude } from './financeiro/saude';
import { ResultadoMes } from './financeiro/ResultadoTela';
import { useDespesasNovo } from './financeiro/DespesasNovo';

const R0 = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0, minimumFractionDigits: 0 });
const VERMELHO = '#ef4444';
const mesNome = (m: string) => nomeMes(m).split(' ')[0];

/** Estoque pelo custo: produtos da loja (custo × quantidade) e lentes do laboratório (metade do preço do par). */
async function valorEstoque(tenantId: string) {
  const [prods, labP, uni] = await Promise.all([
    fetchAllRows<any>((rf, rt) => supabase.from('products').select('id, cost_price, stock').eq('tenant_id', tenantId).eq('active', true).range(rf, rt)),
    supabase.from('lab_produto').select('product_id, preco_par').eq('tenant_id', tenantId),
    supabase.from('lentes_estoque_unico').select('tenant_id').eq('tenant_id', tenantId).maybeSingle(),
  ]);
  // estoque único ligado: as lentes do laboratório já entram pelo lab_grade (o products.stock delas é o mesmo estoque)
  const doLab = new Set(uni.data ? (labP.data || []).map((r: any) => r.product_id) : []);
  const loja = prods.filter(p => !doLab.has(p.id)).reduce((a, p) => a + Number(p.cost_price || 0) * Math.max(0, Number(p.stock || 0)), 0);
  let lab = 0;
  if ((labP.data || []).length) {
    const preco = new Map((labP.data || []).map((r: any) => [r.product_id, Number(r.preco_par || 0) / 2]));
    const grade = await fetchAllRows<any>((rf, rt) => supabase.from('lab_grade').select('product_id, quantidade').eq('tenant_id', tenantId).range(rf, rt));
    lab = grade.reduce((a, g) => a + Math.max(0, Number(g.quantidade || 0)) * (preco.get(g.product_id) || 0), 0);
  }
  return { loja: Math.round(loja * 100) / 100, lab: Math.round(lab * 100) / 100 };
}

export default function SaudeLojaPage() {
  const { tenantId, user } = useAuth();
  const dono = ['master', 'system_admin'].includes((user as any)?.role);
  const hoje = toLocalDateStr();
  const [s, setS] = useState<Saude | null>(null);
  const [est, setEst] = useState<{ loja: number; lab: number } | null>(null);
  const [erro, setErro] = useState('');
  const [verValor, setVerValor] = useState(false);
  const [versao, setVersao] = useState(0);
  // 14/12/2026: o Resultado do mês (com o PDF da contadora) saiu do Financeiro e fica aqui, guardado numa linha
  const { ligado } = useDespesasNovo();
  const [verResultado, setVerResultado] = useState(false);

  useEffect(() => { if (!tenantId || !dono) return; (async () => {
    try { const [a, b] = await Promise.all([carregarSaude(tenantId, hoje, 6), valorEstoque(tenantId)]); setS(a); setEst(b); }
    catch (e: any) { setErro(String(e?.message || e)); }
  })(); }, [tenantId, hoje, dono, versao]);

  if (!dono) return <div style={{ padding: 20 }}>Só o dono da conta vê a saúde da loja.</div>;
  if (erro) return <div style={{ padding: 20, color: VERMELHO }}>Não consegui fazer a conta ({erro}).</div>;
  if (!s || !est) return <div style={{ padding: 20 }}>Fazendo a conta…</div>;

  // Deu lucro? = último mês fechado; embaixo, o mês de agora já com as contas fixas que faltam pagar
  const fechado = s.mesAMes.length > 1 ? s.mesAMes[s.mesAMes.length - 2] : null;
  const lm = s.lucroMes;
  // Quanto a loja vale = estoque + crediário que deve entrar (sem o atrasado) + banco − contas a pagar − empréstimos que faltam
  const v = s.valor, banco = s.pagar.semSaldo ? 0 : s.pagar.tem;
  const vale = Math.round((est.loja + est.lab + v.credBom + banco - v.aPagar - v.emprestimosFuturos) * 100) / 100;
  const p = s.pagar;

  const quadro = (titulo: string, valor: string, sub: string, cor?: string, onClick?: () => void) =>
    <div className="card" style={{ padding: 16, cursor: onClick ? 'pointer' : undefined }} onClick={onClick}>
      <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 800, margin: '4px 0', color: cor }}>{valor}</div>
      <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{sub}</div>
    </div>;
  const lin = (t: string, val: string, forte = false) => <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13.5,
    padding: '4px 0', borderTop: '1px solid var(--border)', fontWeight: forte ? 700 : 400 }}><span>{t}</span><span style={{ whiteSpace: 'nowrap' }}>{val}</span></div>;

  return (
    <div style={{ padding: 20 }}>
      <h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 14px' }}>❤️ Saúde da loja</h1>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 12, marginBottom: 14 }}>
        {fechado && fechado.lucro !== null
          ? quadro(`Deu lucro? (${mesNome(fechado.mes)})`, fechado.lucro >= 0 ? `Sim · ${R0(fechado.lucro)}` : `Não · faltou ${R0(-fechado.lucro)}`,
            `${mesNome(lm.mes)} até hoje: ${R0(lm.lucro)}${lm.fixasFaltam ? ' (já tirando as contas fixas do mês)' : ''}`, fechado.lucro < 0 ? VERMELHO : undefined)
          : quadro(`Deu lucro? (${mesNome(lm.mes)} até hoje)`, R0(lm.lucro), lm.fixasFaltam ? 'já tirando as contas fixas do mês' : 'lance as despesas para saber', lm.lucro < 0 ? VERMELHO : undefined)}
        {quadro('Quanto a loja vale hoje', R0(vale), s.pagar.semSaldo ? '+ o saldo do banco (ver a conta)' : 'ver a conta', vale < 0 ? VERMELHO : undefined, () => setVerValor(!verValor))}
        {quadro('Dá para pagar o que vence?', p.semSaldo ? 'Informe o banco' : p.sobra >= 0 ? `Sim · sobram ${R0(p.sobra)}` : `Faltam ${R0(-p.sobra)}`,
          `contas até ${p.ate.slice(8, 10)}/${p.ate.slice(5, 7)}`, !p.semSaldo && p.sobra < 0 ? VERMELHO : undefined)}
      </div>
      {verValor && <div className="card" style={{ padding: 14, marginBottom: 14, maxWidth: 560 }}>
        <b style={{ fontSize: 14 }}>Como chegamos no valor da loja</b>
        <div style={{ marginTop: 8 }}>
          {lin('+ Estoque da loja (pelo custo)', R0(est.loja))}
          {est.lab > 0 && lin('+ Estoque do laboratório (pelo custo)', R0(est.lab))}
          {lin('+ Crediário que deve entrar (sem o atrasado)', R0(v.credBom))}
          {lin('+ Saldo do banco', s.pagar.semSaldo ? 'não informado' : R0(banco))}
          {lin('− Contas a pagar em aberto', R0(v.aPagar))}
          {v.emprestimosFuturos > 0 && lin('− Empréstimos que ainda faltam', R0(v.emprestimosFuturos))}
          {lin('= A loja vale', R0(vale), true)}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>O crediário atrasado ({R0(s.crediario.atrasado)}) fica fora: só conta quando for pago.</div>
      </div>}
      <SaudeEmpresa aoMudar={() => setVersao(x => x + 1)} />
      {ligado && (verResultado
        ? <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0 }}>📊 Resultado do mês</h3>
              <button className="btn btn-secondary" style={{ padding: '4px 12px', fontSize: 12.5 }} onClick={() => setVerResultado(false)}>✕ Fechar</button>
            </div>
            <ResultadoMes semSaude />
          </div>
        : <button className="card" onClick={() => setVerResultado(true)} style={{ width: '100%', marginTop: 16, padding: '12px 18px', display: 'flex',
            justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', color: 'inherit', font: 'inherit', textAlign: 'left' }}>
            <span style={{ fontSize: 14 }}>📊 <b>Resultado do mês</b> <span style={{ color: 'var(--text-muted)' }}>· PDF e planilha da contadora</span></span>
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Abrir ›</span>
          </button>)}
    </div>
  );
}
