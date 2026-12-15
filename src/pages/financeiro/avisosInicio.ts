// Cartão "🔔 Para hoje" do Dashboard (Etapa 5 do cronograma estoque e financeiro no OptiFlow, 04/12/2026, ficha aprovada:
// "Sim, pode fazer"). Conta pura, testada em scripts/teste-avisos-inicio.mjs. Só o que precisa do dono:
//   contas atrasadas / vencendo em até 3 dias; falta passar para o laboratório (acima de R$ 300 ou 7 dias sem passar);
//   viagem na quarta e sexta; graus para repor na prateleira; compra grande de 15 dias antes do pedido até o dia.
import { avisosPagar, type Lanc } from './despesas.ts';

export interface Aviso { tipo: 'contas' | 'lab' | 'viagem' | 'graus' | 'compra'; nivel: 'vermelho' | 'amarelo' | 'azul';
  icone: string; texto: string; link: string; botao: string }

export const PASSAR_MINIMO = 300;   // R$
export const PASSAR_DIAS = 7;
export const COMPRA_DIAS_ANTES = 15;
const DIAS_VIAGEM = [3, 5];          // quarta e sexta

const R$ = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
export function diasEntre(de: string, ate: string) {
  return Math.round((Date.parse(ate + 'T12:00:00Z') - Date.parse(de + 'T12:00:00Z')) / 864e5);
}
export function diaDaSemana(iso: string) { return new Date(iso + 'T12:00:00Z').getUTCDay(); }

export function montarAvisos(e: {
  hoje: string;
  lancs: (Lanc & { description?: string })[];
  lab?: { falta: number; inicio: string; ultimoPassei: string | null } | null;
  viagem?: { leve: number; osEsperando: number; grausPrateleira: number } | null;
  compra?: { dataPedido: string; custo: number | null; saldo: number } | null;
}): Aviso[] {
  const out: Aviso[] = [];
  const p = avisosPagar(e.lancs, e.hoje);
  if (p.atrasadas.length) out.push({ tipo: 'contas', nivel: 'vermelho', icone: '💸', link: '/financeiro?aba=pagar', botao: 'Ver contas',
    texto: `${p.atrasadas.length} conta${p.atrasadas.length > 1 ? 's' : ''} atrasada${p.atrasadas.length > 1 ? 's' : ''} (${R$(p.valorAtrasadas)})` });
  for (const l of [...p.logo].sort((a, b) => a.due_date.localeCompare(b.due_date))) {
    const d = diasEntre(e.hoje, l.due_date);
    out.push({ tipo: 'contas', nivel: 'amarelo', icone: '💸', link: '/financeiro?aba=pagar', botao: 'Ver contas',
      texto: `${l.description || l.category} vence ${d === 0 ? 'hoje' : d === 1 ? 'amanhã' : `em ${d} dias`} (${R$(Number(l.amount))})` });
  }

  if (e.lab && e.lab.falta > 0.009) {
    const desde = e.lab.ultimoPassei || e.lab.inicio;
    const dias = diasEntre(desde, e.hoje);
    if (e.lab.falta >= PASSAR_MINIMO || dias >= PASSAR_DIAS)
      out.push({ tipo: 'lab', nivel: 'amarelo', icone: '🏦', link: '/lentes', botao: 'Conta do laboratório',
        texto: `Falta passar ${R$(e.lab.falta)} para o laboratório${e.lab.ultimoPassei ? ` (último em ${dataBR(e.lab.ultimoPassei)})` : ''}` });
  }

  if (e.viagem) {
    const v = e.viagem;
    if (DIAS_VIAGEM.includes(diaDaSemana(e.hoje)) && (v.leve > 0 || v.osEsperando > 0))
      out.push({ tipo: 'viagem', nivel: 'azul', icone: '🧳', link: '/lentes', botao: 'Ver a viagem',
        texto: `Hoje tem viagem: levar ${v.leve} lente${v.leve === 1 ? '' : 's'}` + (v.osEsperando ? `, ${v.osEsperando} OS esperando` : '') });
    else if (v.grausPrateleira > 0)
      out.push({ tipo: 'graus', nivel: 'azul', icone: '👓', link: '/lentes', botao: 'Ver a viagem',
        texto: `${v.grausPrateleira} grau${v.grausPrateleira > 1 ? 's' : ''} para repor na prateleira (vai na próxima viagem)` });
  }

  if (e.compra?.dataPedido) {
    const d = diasEntre(e.hoje, e.compra.dataPedido);
    if (d >= 0 && d <= COMPRA_DIAS_ANTES) {
      const quando = d === 0 ? 'hoje' : d === 1 ? 'amanhã' : `faltam ${d} dias`;
      const c = e.compra;
      const conta = c.custo === null ? `tem ${R$(c.saldo)} na conta do laboratório`
        : c.saldo >= c.custo ? `a conta do laboratório cobre (${R$(c.custo)})` : `faltam ${R$(c.custo - c.saldo)} na conta do laboratório`;
      out.push({ tipo: 'compra', nivel: c.custo !== null && c.saldo < c.custo ? 'amarelo' : 'azul', icone: '🛒', link: '/lentes',
        botao: 'Lista de compra', texto: `Compra grande em ${dataBR(c.dataPedido)} (${quando}): ${conta}` });
    }
  }
  return out;
}
