// ❤️ Saúde da empresa (Etapa 7 do cronograma estoque e financeiro no OptiFlow, 05/12/2026; ficha aprovada pelo Carlos:
// "Sim, pode fazer"; lugar = Resultado + sinal no Início; saldo do banco pelo extrato OU digitado; retirada: "Quero que o
// sistema informe quanto aguenta de retirada de acordo com o que vende"). Conta pura, testada em scripts/teste-saude.mjs.
//
//   1. 💵 Dá para pagar o que vence (15 dias): saldo do banco da loja + parcelas do crediário que vencem − contas que vencem
//      (as atrasadas também). Faltou: 🟡 se as vendas normais de 15 dias (dinheiro que entrou sem crediário) cobrem; 🔴 se não.
//   2. 📊 Quanto vender para empatar: gastos do mês (contas fixas + outras despesas) ÷ o que sobra das vendas (margem).
//   3. 👤 Quanto aguenta de retirada: o que vende no ritmo do mês × margem − gastos do mês (= lucro − empréstimos).
//   4. 📒 Crediário atrasado: atrasado ÷ a receber (🟢 até 10%, 🟡 até 25%, 🔴 acima).
//   5. 🏦 Dívidas: parcelas de empréstimo que faltam (contas fixas "Empréstimo" até o fim + parceladas em aberto).
//   6. 📈 Mês a mês: vendeu, lucro, aguentava e tirou (lucro só nos meses com as despesas lançadas).
//   Sinal geral = o pior dos 5 primeiros; a frase vem do pior (na ordem acima).
import { RETIRADA, diaNoMes, type Fixa } from './despesas.ts';
import { EMPRESTIMO, diaManaus, nomeMes, somarMes, type Resultado } from './resultado.ts';

export type Sinal = 'verde' | 'amarelo' | 'vermelho';
export const ICONE: Record<Sinal, string> = { verde: '🟢', amarelo: '🟡', vermelho: '🔴' };
const PESO: Record<Sinal, number> = { verde: 0, amarelo: 1, vermelho: 2 };

export const DIAS_PAGAR = 15;
export const SALDO_VELHO_DIAS = 7;
export const CRED_VERDE = 10, CRED_AMARELO = 25;            // % do crediário atrasado
export const RETIRADA_AMARELO = 70;                          // % do que aguenta
export const DIVIDA_VERDE = 10, DIVIDA_AMARELO = 20;         // parcelas do mês em % do que vende
export const EMPATE_AMARELO = 85;                            // % do ponto de empate
export const DESPESAS_MINIMO = 5;                            // mês com menos despesas pagas = despesas não lançadas

export interface Saldo { valor: number; data: string; origem?: string }
export interface Pendente { type: string; category: string; amount: number; due_date: string; description?: string; conta_fixa_id?: string | null }
export interface Pago { type: string; category: string; amount: number; paid_at: string; conta_fixa_id?: string | null; conta_fixa_mes?: string | null }

const r2 = (v: number) => Math.round(v * 100) / 100;
const n = (v: any) => Number(v || 0);
const R$ = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0, minimumFractionDigits: 0 });
const somaDias = (iso: string, d: number) => new Date(Date.parse(iso + 'T12:00:00Z') + d * 864e5).toISOString().slice(0, 10);
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate + 'T12:00:00Z') - Date.parse(de + 'T12:00:00Z')) / 864e5);
const dataBR = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
const diasDoMes = (mes: string) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).getUTCDate();
const pior = (...s: Sinal[]) => s.reduce((a, b) => PESO[b] > PESO[a] ? b : a, 'verde' as Sinal);
const ativaNoMes = (f: Fixa, mes: string) => f.ativo && mes >= f.inicio && (!f.fim || mes <= f.fim);

/** Margem (o que sobra das vendas ÷ vendeu) do último mês fechado com vendas; sem ele, a do mês atual. */
function margemDe(meses: Resultado[]) {
  for (const r of [...meses.slice(0, -1)].reverse()) if (r.vendeu > 0) return r.sobrouVendas / r.vendeu;
  const a = meses[meses.length - 1];
  return a && a.vendeu > 0 ? a.sobrouVendas / a.vendeu : 0;
}

export function calcularSaude(e: {
  hoje: string;
  meses: Resultado[];              // em ordem; o último é o mês de hoje
  pendentes: Pendente[];           // financial_transactions pendentes (despesas e receitas)
  pagos: Pago[];                   // financial_transactions pagas desde o 1º mês (com conta_fixa_id / conta_fixa_mes)
  fixas: Fixa[];
  saldoLoja?: Saldo | null;
  saldoLab?: Saldo | null;
}) {
  const mes = e.hoje.slice(0, 7), mesPassado = somarMes(mes, -1);
  const atual = e.meses[e.meses.length - 1];
  const limite = somaDias(e.hoje, DIAS_PAGAR);
  const margem = margemDe(e.meses);

  // ── 1. Dá para pagar o que vence ──
  const despPend = e.pendentes.filter(l => l.type === 'despesa' && l.category !== RETIRADA);
  const geradas = new Set(e.pendentes.filter(l => l.conta_fixa_id).map(l => l.conta_fixa_id + '|' + l.due_date.slice(0, 7)));
  const pagasFixa = new Set(e.pagos.filter(l => l.conta_fixa_id).map(l => l.conta_fixa_id + '|' + l.conta_fixa_mes));
  // contas fixas que ainda não viraram conta a pagar, mas vencem no prazo
  const fixasFaltam: { nome: string; valor: number; venc: string }[] = [];
  for (const f of e.fixas) for (const m of [mes, somarMes(mes, 1)]) {
    const venc = diaNoMes(m, f.dia);
    if (!ativaNoMes(f, m) || venc > limite || venc < e.hoje && m !== mes) continue;
    if (geradas.has(f.id + '|' + m) || pagasFixa.has(f.id + '|' + m)) continue;
    fixasFaltam.push({ nome: f.nome, valor: n(f.valor), venc });
  }
  const contas = [...despPend.filter(l => l.due_date <= limite).map(l => ({ nome: l.description || l.category, valor: n(l.amount), venc: l.due_date })),
    ...fixasFaltam].sort((a, b) => a.venc.localeCompare(b.venc));
  const sai = r2(contas.reduce((a, c) => a + c.valor, 0));
  const credPend = e.pendentes.filter(l => l.type === 'receita' && l.category === 'Crediário');
  const entraCred = r2(credPend.filter(l => l.due_date >= e.hoje && l.due_date <= limite).reduce((a, l) => a + n(l.amount), 0));
  const tem = r2(n(e.saldoLoja?.valor));
  const sobra = r2(tem + entraCred - sai);
  const de30 = somaDias(e.hoje, -30);
  const entrou30 = e.pagos.filter(l => l.type === 'receita' && l.category !== 'Crediário' && diaManaus(l.paid_at) >= de30 && diaManaus(l.paid_at) < e.hoje)
    .reduce((a, l) => a + n(l.amount), 0);
  const vendasNormais = r2(entrou30 / 30 * DIAS_PAGAR);
  const saldoVelho = !!e.saldoLoja && diasEntre(e.saldoLoja.data, e.hoje) > SALDO_VELHO_DIAS;
  const semSaldo = !e.saldoLoja;
  const sinalPagar: Sinal = semSaldo ? 'amarelo' : sobra >= 0 ? 'verde' : sobra + vendasNormais >= 0 ? 'amarelo' : 'vermelho';
  const ultimaConta = contas.length ? contas[contas.length - 1].venc : limite;
  const pagar = { sinal: sinalPagar, tem, saldoData: e.saldoLoja?.data || null, saldoOrigem: e.saldoLoja?.origem || null, saldoVelho, semSaldo,
    entraCred, sai, sobra, vendasNormais, contas, ate: limite, saldoLab: e.saldoLab || null,
    frase: semSaldo ? 'Informe o saldo do banco (ou leia o extrato) para o sistema saber se dá para pagar as contas.'
      : sobra >= 0 ? `Dá para pagar as contas até ${dataBR(limite)} e ainda sobram ${R$(sobra)}.`
      : sinalPagar === 'amarelo' ? `Faltam ${R$(-sobra)} para as contas até ${dataBR(ultimaConta)}: dá se as vendas seguirem normais (cerca de ${R$(vendasNormais)} em ${DIAS_PAGAR} dias) e a retirada esperar as contas.`
      : `Faltam ${R$(-sobra)} para as contas até ${dataBR(ultimaConta)}, mesmo com as vendas normais. Separe esse dinheiro ou cobre os atrasados.` };

  // ── gastos do mês: contas fixas do mês + outras despesas já pagas; se o mês passado (completo) gastou mais, vale ele ──
  const despOk = (m: string) => e.pagos.filter(l => l.type === 'despesa' && l.category !== RETIRADA && diaManaus(l.paid_at).slice(0, 7) === m).length >= DESPESAS_MINIMO;
  const passado = e.meses.find(r => r.mes === mesPassado);
  const fixasMes = r2(e.fixas.filter(f => ativaNoMes(f, mes)).reduce((a, f) => a + n(f.valor), 0));
  const avulsas = r2(e.pagos.filter(l => l.type === 'despesa' && !l.conta_fixa_id && l.category !== RETIRADA
    && diaManaus(l.paid_at).slice(0, 7) === mes).reduce((a, l) => a + n(l.amount), 0));
  const gastosPassado = passado && despOk(mesPassado) ? r2(passado.despesas + passado.parcelas) : 0;
  const gastos = r2(Math.max(fixasMes + avulsas, gastosPassado));
  const outras = r2(gastos - fixasMes);

  // ── 2. Quanto vender para empatar ──
  const dia = Math.max(1, +e.hoje.slice(8, 10)), total = diasDoMes(mes);
  const vendeu = atual?.vendeu || 0;
  // ritmo do mês: no começo vale mais o que a loja costuma vender (o menor entre o mês passado e a média dos 3 últimos
  // fechados, para não prometer retirada demais); a cada dia vale mais o que já vendeu
  const fechados = e.meses.slice(0, -1).filter(r => r.vendeu > 0).slice(-3);
  const media = fechados.length ? fechados.reduce((a, r) => a + r.vendeu, 0) / fechados.length : 0;
  const costuma = fechados.length ? Math.min(media, fechados[fechados.length - 1].vendeu) : 0;
  const peso = dia / total;
  const ritmo = r2(costuma ? peso * (vendeu / dia * total) + (1 - peso) * costuma : vendeu / dia * total);
  const empate = margem > 0 ? r2(gastos / margem) : 0;
  const pctEmpate = empate > 0 ? ritmo / empate * 100 : 100;
  const sinalEmpate: Sinal = !empate || pctEmpate >= 100 ? 'verde' : pctEmpate >= EMPATE_AMARELO ? 'amarelo' : 'vermelho';
  const empatar = { sinal: sinalEmpate, empate, vendeu, ritmo, gastos, fixasMes, outras, margemPct: Math.round(margem * 1000) / 10,
    falta: r2(Math.max(0, empate - vendeu)),
    frase: !empate ? 'Ainda não dá para calcular (faltam vendas ou despesas).'
      : sinalEmpate === 'verde' ? `No ritmo de hoje a loja deve vender cerca de ${R$(ritmo)} no mês, acima dos ${R$(empate)} que empatam.`
      : `No ritmo de hoje a loja deve vender cerca de ${R$(ritmo)} no mês e precisa de ${R$(empate)} para empatar: faltam ${R$(Math.max(0, empate - vendeu))} de vendas.` };

  // ── 3. Quanto aguenta de retirada (pelo que vende) ──
  const aguenta = r2(Math.max(0, ritmo * margem - gastos));
  const tirou = atual?.retirada || 0;
  const pctTirou = aguenta > 0 ? tirou / aguenta * 100 : (tirou > 0 ? 999 : 0);
  const sinalRet: Sinal = tirou > aguenta + 0.009 ? 'vermelho' : pctTirou > RETIRADA_AMARELO ? 'amarelo' : 'verde';
  const retirada = { sinal: sinalRet, aguenta, tirou, ainda: r2(Math.max(0, aguenta - tirou)),
    passado: passado && despOk(mesPassado) ? { mes: mesPassado, aguentava: r2(passado.lucro - passado.parcelas), tirou: passado.retirada } : null,
    frase: aguenta <= 0 ? `Pelo que a loja vende agora, não sobra para retirada em ${nomeMes(mes).split(' ')[0]}.`
      : tirou > aguenta ? `Você já tirou ${R$(tirou - aguenta)} a mais do que a loja aguenta neste mês.`
      : `Pelo que a loja vende, dá para tirar cerca de ${R$(aguenta)} em ${nomeMes(mes).split(' ')[0]}. Ainda dá ${R$(aguenta - tirou)}.` };

  // ── 4. Crediário atrasado ──
  const aReceber = r2(credPend.reduce((a, l) => a + n(l.amount), 0));
  const atrasado = r2(credPend.filter(l => l.due_date < e.hoje).reduce((a, l) => a + n(l.amount), 0));
  const umAno = somaDias(e.hoje, -365);
  const antigo = r2(credPend.filter(l => l.due_date < umAno).reduce((a, l) => a + n(l.amount), 0));
  const pctCred = aReceber > 0 ? Math.round(atrasado / aReceber * 1000) / 10 : 0;
  const sinalCred: Sinal = pctCred <= CRED_VERDE ? 'verde' : pctCred <= CRED_AMARELO ? 'amarelo' : 'vermelho';
  const crediario = { sinal: sinalCred, aReceber, atrasado, antigo, pct: pctCred,
    frase: atrasado ? `${String(pctCred).replace('.', ',')}% do crediário está atrasado (${R$(atrasado)}). Cobrar os atrasados ajuda a pagar as contas.`
      : 'Nenhuma parcela atrasada.' };

  // ── 5. Dívidas ──
  const linhas: { nome: string; falta: number; porMes: number; ate: string | null }[] = [];
  for (const f of e.fixas.filter(f => f.ativo && f.categoria === EMPRESTIMO)) {
    if (f.fim && f.fim < mes) continue;
    let falta = 0;
    if (f.fim) for (let m = mes > f.inicio ? mes : f.inicio; m <= f.fim; m = somarMes(m, 1)) if (!pagasFixa.has(f.id + '|' + m)) falta += n(f.valor);
    linhas.push({ nome: f.nome, falta: r2(falta), porMes: n(f.valor), ate: f.fim || null });
  }
  const parceladas = despPend.filter(l => l.category === EMPRESTIMO && !l.conta_fixa_id);
  if (parceladas.length) linhas.push({ nome: 'Outros parcelados', falta: r2(parceladas.reduce((a, l) => a + n(l.amount), 0)),
    porMes: 0, ate: parceladas.map(l => l.due_date.slice(0, 7)).sort().pop() || null });
  const totalDivida = r2(linhas.reduce((a, l) => a + l.falta, 0));
  const porMesDivida = r2(e.fixas.filter(f => f.categoria === EMPRESTIMO && ativaNoMes(f, mes)).reduce((a, f) => a + n(f.valor), 0)
    + parceladas.filter(l => l.due_date.slice(0, 7) === mes).reduce((a, l) => a + n(l.amount), 0));
  const base = ritmo || passado?.vendeu || 0;
  const pctDiv = base > 0 ? porMesDivida / base * 100 : 0;
  const sinalDiv: Sinal = !porMesDivida || pctDiv <= DIVIDA_VERDE ? 'verde' : pctDiv <= DIVIDA_AMARELO ? 'amarelo' : 'vermelho';
  const fimTudo = linhas.some(l => !l.ate) ? null : linhas.map(l => l.ate!).sort().pop() || null;
  const dividas = { sinal: sinalDiv, linhas, total: totalDivida, porMes: porMesDivida, pct: Math.round(pctDiv * 10) / 10, fimTudo,
    frase: !linhas.length ? 'Nenhum empréstimo lançado.'
      : `Faltam ${R$(totalDivida)} de empréstimos (${R$(porMesDivida)} por mês)` + (fimTudo ? `; tudo acaba em ${nomeMes(fimTudo)}.` : '.') };

  // ── 6. Mês a mês ──
  const mesAMes = e.meses.map(r => {
    const ok = despOk(r.mes) || (r.mes === mes && despOk(mesPassado));
    return { mes: r.mes, vendeu: r.vendeu, lucro: ok ? r.lucro : null, aguentava: ok ? r2(r.lucro - r.parcelas) : null,
      tirou: ok ? r.retirada : null, emAndamento: r.mes === mes };
  });

  // ── 7. Para a aba "Saúde da loja" (08/12/2026, pedido do Carlos) ──
  // lucro do mês já descontando as contas fixas do mês que ainda não foram pagas (aluguel, funcionários...),
  // para não parecer maior do que é; empréstimo e retirada não entram (igual ao lucro do Resultado)
  const fixasFaltamMes = r2(e.fixas.filter(f => ativaNoMes(f, mes) && f.categoria !== EMPRESTIMO && f.categoria !== RETIRADA
    && !pagasFixa.has(f.id + '|' + mes)).reduce((a, f) => a + n(f.valor), 0));
  const lucroMes = { mes, lucroPago: r2(atual?.lucro || 0), fixasFaltam: fixasFaltamMes, lucro: r2((atual?.lucro || 0) - fixasFaltamMes) };
  // contas a pagar em aberto (sem retirada) e parcelas de empréstimo que ainda nem viraram conta a pagar
  const aPagar = r2(despPend.reduce((a, l) => a + n(l.amount), 0));
  let emprestimosFuturos = 0;
  for (const f of e.fixas.filter(f => f.ativo && f.categoria === EMPRESTIMO && f.fim && f.fim >= mes))
    for (let m = mes > f.inicio ? mes : f.inicio; m <= f.fim!; m = somarMes(m, 1))
      if (!pagasFixa.has(f.id + '|' + m) && !geradas.has(f.id + '|' + m)) emprestimosFuturos += n(f.valor);
  const valor = { aPagar, emprestimosFuturos: r2(emprestimosFuturos), credBom: r2(aReceber - atrasado) };

  const pontos = [
    { chave: 'pagar', ...pagar }, { chave: 'retirada', ...retirada }, { chave: 'empatar', ...empatar },
    { chave: 'crediario', ...crediario }, { chave: 'dividas', ...dividas },
  ];
  const geral = pior(...pontos.map(p => p.sinal));
  const quem = pontos.find(p => p.sinal === geral)!;
  return { geral, frase: geral === 'verde' ? 'A loja está saudável: contas cobertas, retirada dentro do que ela aguenta.' : quem.frase,
    pagar, empatar, retirada, crediario, dividas, mesAMes, lucroMes, valor, margemPct: Math.round(margem * 1000) / 10 };
}
export type Saude = ReturnType<typeof calcularSaude>;
