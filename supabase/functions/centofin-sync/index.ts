// Integracao OptiFlow -> Centofin (MEI / Empresas), mao unica.
// Chamada pelo pg_cron a cada 15 min (header x-cron-secret). Para cada loja com
// store_settings.centofin_ativo e centofin_chave, manda ao Centofin tudo desde
// centofin_desde (padrao: dia 1 do MES ANTERIOR, para correcoes depois da virada do mes chegarem):
//   - lancamentos: financial_transactions PAGAS sem parcela (vendas, entradas, despesas)
//     + cada parcela de carne PAGA no periodo (entrada "Parcela n/N - Cliente");
//   - parcelas: os carnes criados no periodo, com vencimento e baixa;
//   - itens: o que foi vendido (itens das vendas e das OS que nao viraram venda), com categoria e
//     custo do produto, para o relatorio "o que mais vende" do Centofin. Janela de 40 dias a cada envio
//     e de 12 meses uma vez por dia (8h UTC) ou no primeiro envio com itens; ?itens_desde=AAAA-MM-DD forca.
//   - crediario_resumo: quanto devem por tempo de atraso e quanto a cobranca recuperou no mes (etapa 2 do escritorio);
//   - os: as OS do periodo com o laboratorio (para conferir a fatura do laboratorio).
// O Centofin grava pelo id (reenviar nao duplica) e apaga o que sumiu daqui.
// Teste sem enviar: ?simular=1&tenant=<id>  |  so uma loja: ?tenant=<id>
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { diaManaus, montarItensPuro } from "./itens.ts";
import { montarEstoquePuro } from "./estoque.ts";
import { carregarViagem, clienteRest } from "./viagem.ts";

const SUPABASE_URL = "https://fkwamdnstrbvgheosalz.supabase.co";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const H = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };

// Datas no horario de Manaus (UTC-4, sem horario de verao): diaManaus vem de itens.ts.
function inicioDoMesManaus(): string {
  return diaManaus(new Date().toISOString()).slice(0, 8) + "01";
}
// Padrão do período: dia 1 do MÊS ANTERIOR (13/11/2026). Com só o mês atual, o que se corrigia no OptiFlow depois da
// virada do mês (carnê refeito, estorno) ficava errado para sempre no Centofin (ex.: parcela contada 2x em out/26).
function inicioDoMesAnteriorManaus(): string {
  const [a, m] = inicioDoMesManaus().split("-").map(Number);
  return m === 1 ? `${a - 1}-12-01` : `${a}-${String(m - 1).padStart(2, "0")}-01`;
}
function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(ate + "T12:00:00Z") - Date.parse(de + "T12:00:00Z")) / 864e5);
}

async function todas(caminho: string): Promise<any[]> {
  const out: any[] = [];
  for (let de = 0; ; de += 1000) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
      headers: { ...H, Range: `${de}-${de + 999}`, "Range-Unit": "items" },
    });
    if (!r.ok) throw new Error(`${caminho.split("?")[0]}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    const lote = await r.json();
    out.push(...lote);
    if (lote.length < 1000) break;
  }
  return out;
}

// Itens (o que mais vende) so das oticas do Carlos: por decisao dele (21/10/2026), so a Castanho.
const LOJAS_COM_ITENS = new Set(["2ca58112-4498-4dfa-b6d1-550630d5c4a4"]);
// Custo da armação que sai de brinde em cada óculos (promoção da loja). Castanho: R$ 50 (Carlos, 13/11/2026).
const ARMACAO_BRINDE: Record<string, number> = { "2ca58112-4498-4dfa-b6d1-550630d5c4a4": 50 };

async function emLotes(base: string, campo: string, ids: string[]): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 120) {
    out.push(...await todas(`${base}&${campo}=in.(${ids.slice(i, i + 120).join(",")})`));
  }
  return out;
}

async function montarItens(tenant: string, itensDesde: string) {
  const desdeUTC = `${itensDesde}T04:00:00Z`;
  const prods = await todas(`products?select=id,name,category,cost_price&tenant_id=eq.${tenant}`);
  const P = new Map(prods.map((p: any) => [p.id, p]));
  // total e entrada: o que o cliente pagou de verdade (preço cheio − desconto = total + entrada), dividido entre os itens
  const vendas = (await todas(
    `sales?select=id,sale_number,created_at,status,payment_method,total,entrada,os_id&tenant_id=eq.${tenant}&created_at=gte.${desdeUTC}`,
  )).filter((v: any) => v.status !== "cancelada");
  const itensVenda = await emLotes(`sale_items?select=id,sale_id,product_id,description,quantity,total`, "sale_id",
    vendas.map((v: any) => v.id));
  // OS que viraram venda: os itens ja contam pela venda (nao contar duas vezes)
  const ligadas = new Set((await todas(
    `sales?select=os_id&tenant_id=eq.${tenant}&os_id=not.is.null&status=neq.cancelada`,
  )).map((v: any) => v.os_id));
  // OS sem venda: só as ENTREGUES contam como venda (filtro em montarItensPuro)
  const oss = (await todas(
    `service_orders?select=id,os_number,created_at,status,total,entrada,lab_name&tenant_id=eq.${tenant}&created_at=gte.${desdeUTC}`,
  )).filter((o: any) => o.status === "entregue" && !ligadas.has(o.id));
  const itensOs = await emLotes(`os_itens?select=id,os_id,product_id,descricao,quantidade,valor_total`, "os_id",
    oss.map((o: any) => o.id));
  // Armação brinde (promoção da loja: a armação sai grátis e só a lente é cobrada; custo informado pelo Carlos em
  // 13/11/2026 e confirmado como valor pago em 02/12/2026): uma por PAR de lente cobrado, menos as armações cobradas.
  // Caixa do laboratório (Etapa 6): só para quem tem laboratório (lab_produto). Lente do fornecedor local ("Altos": OS com
  // o laboratório que bate com lentes_fornecedor_fora, padrão "alt|elt") não passa para o laboratório.
  const lab = await todas(`lab_produto?select=product_id,preco_par&tenant_id=eq.${tenant}`);
  let labPreco: Map<string, number> | undefined;
  if (lab.length) {
    labPreco = new Map(lab.map((r: any) => [r.product_id, Number(r.preco_par || 0)]));
    let padrao = "alt|elt";
    try { padrao = (await todas(`lentes_fornecedor_fora?select=padrao&tenant_id=eq.${tenant}`))[0]?.padrao || padrao; } catch (_) { /* tabela ainda não existe */ }
    const re = new RegExp(padrao, "i");
    const labDaOs = new Map<string, string>(oss.map((o: any) => [o.id, o.lab_name || ""]));
    const faltam = [...new Set(vendas.map((v: any) => v.os_id).filter((id: any) => id && !labDaOs.has(id)))];
    for (const o of await emLotes(`service_orders?select=id,lab_name`, "id", faltam as string[])) labDaOs.set(o.id, o.lab_name || "");
    for (const v of vendas) v.fora = !!v.os_id && re.test(labDaOs.get(v.os_id) || "");
    for (const o of oss) o.fora = re.test(o.lab_name || "");
  }
  return montarItensPuro({ produtos: P, vendas, itensVenda, oss, itensOs, brinde: ARMACAO_BRINDE[tenant] || 0, labPreco });
}

async function montar(tenant: string, desde: string) {
  const desdeUTC = `${desde}T04:00:00Z`;
  const ft = await todas(
    `financial_transactions?select=id,type,description,category,amount,paid_at,due_date,payment_method,origin` +
      `&tenant_id=eq.${tenant}&status=eq.pago&crediario_parcela_id=is.null` +
      `&or=(paid_at.gte.${desdeUTC},and(paid_at.is.null,due_date.gte.${desde}))`,
  );
  // Em quantas vezes foi a venda no crédito (o lançamento só traz "Venda #N"): o Centofin usa para a taxa da maquininha.
  // Só vale quando o valor é o da venda (a entrada paga no cartão não é parcelada).
  const credito = new Map((await todas(
    `sales?select=sale_number,total,installments&tenant_id=eq.${tenant}&payment_method=eq.credito` +
      `&status=neq.cancelada&created_at=gte.${desdeUTC}`,
  )).map((v: any) => [String(v.sale_number), v]));
  const parcelasCartao = (f: any): number => {
    const v: any = f.payment_method === "credito" ? credito.get(/^Venda #(\d+)/.exec(f.description || "")?.[1] || "") : null;
    return v && Math.abs(Number(v.total || 0) - Number(f.amount || 0)) < 0.01 ? Number(v.installments || 1) : 0;
  };
  const CARNE = `crediario(id,customer_id,customer_name,installments,status,created_at,notes,customers(phone,whatsapp))`;
  const pagas = await todas(
    `crediario_parcelas?select=id,installment_number,amount,paid_amount,paid_at,due_date,payment_method,status,` +
      `${CARNE}&tenant_id=eq.${tenant}&paid_at=gte.${desdeUTC}`,
  );
  const carnes = await todas(
    `crediario?select=id,customer_id,customer_name,installments,status,created_at,notes,customers(phone,whatsapp),` +
      `crediario_parcelas(id,installment_number,amount,due_date,paid_at,status)` +
      `&tenant_id=eq.${tenant}&created_at=gte.${desdeUTC}`,
  );
  // Parcelas em aberto de carnês antigos: as que vencem daqui pra frente e as atrasadas de até 1 ano
  // (dívida real dos clientes; as mais antigas que isso ficam de fora).
  const umAnoAtras = new Date(Date.now() - 365 * 864e5 - 4 * 3600e3).toISOString().slice(0, 10);
  const abertas = await todas(
    `crediario_parcelas?select=id,installment_number,amount,due_date,paid_at,status,${CARNE}` +
      `&tenant_id=eq.${tenant}&status=eq.pendente&due_date=gte.${umAnoAtras}`,
  );

  const lancamentos: any[] = [];
  for (const f of ft) {
    // Etapa 6 (virada, 04/12/2026): o que foi trazido DO Centofin já está lá; mandar de volta ficaria em dobro.
    if (f.origin === "centofin") continue;
    const valor = Number(f.amount || 0);
    if (valor <= 0) continue;
    const saida = String(f.type || "").toLowerCase().startsWith("desp");
    lancamentos.push({
      ext_id: `ft:${f.id}`, tipo: saida ? "saida" : "entrada", valor,
      data: diaManaus(f.paid_at) || f.due_date, descricao: f.description || "",
      categoria: saida ? (f.category || "Outros") : "Vendas", forma: f.payment_method || "",
      parcelas: saida ? 0 : parcelasCartao(f),
    });
  }
  // Envios do laboratório para a Castanho NÃO viram gasto (02/12/2026): o laboratório é o estoque na casa do Carlos, da
  // MESMA empresa. Levar lente de um lugar para o outro não tira dinheiro do caixa. O custo entra pela venda (itens) e o
  // dinheiro sai quando a compra é paga. Antes (20/11) cada envio ia como despesa "Reposição de lentes" (Fornecedores).
  for (const p of pagas) {
    if (p.status === "cancelado" || !p.paid_at) continue;
    const valor = Number(p.paid_amount ?? p.amount ?? 0);
    if (valor <= 0) continue;
    const c = p.crediario || {};
    lancamentos.push({
      ext_id: `parcpg:${p.id}`, tipo: "entrada", valor, data: diaManaus(p.paid_at),
      descricao: `Parcela ${p.installment_number}/${c.installments || "?"} · ${c.customer_name || "Cliente"}`,
      categoria: "Pagamento de carnê", forma: p.payment_method || "",
    });
  }
  const parcelas: any[] = [];
  const vistas = new Set<string>();
  const addParcela = (p: any, c: any) => {
    if (!c || c.status === "cancelado" || p.status === "cancelado" || vistas.has(p.id) || !p.due_date) return;
    vistas.add(p.id);
    // Renegociação (02/12/2026, pedido do Carlos): o carnê novo troca a dívida de uma venda que já contou no mês dela.
    // Não é venda nova: vai sem data de venda, e o Simples (competência) não soma de novo. A cobrança continua igual.
    const reneg = /^renegocia/i.test(String(c.notes || "").trim());
    parcelas.push({
      ext_id: p.id, grupo: c.id, cliente_ext: c.customer_id || c.customer_name, cliente_nome: c.customer_name || "Cliente",
      telefone: (c.customers && (c.customers.whatsapp || c.customers.phone)) || "",
      numero: p.installment_number, total_parcelas: c.installments || (c.crediario_parcelas || []).length || 1,
      valor: Number(p.amount || 0), vencimento: p.due_date, pago_em: diaManaus(p.paid_at),
      venda_data: reneg ? "" : diaManaus(c.created_at),  // data da venda: base do regime de competência no Simples
      descricao: reneg ? "Carnê renegociado (OptiFlow)" : "Carnê (OptiFlow)",
    });
  };
  for (const c of carnes) for (const p of c.crediario_parcelas || []) addParcela(p, c);
  for (const p of abertas) addParcela(p, p.crediario);
  for (const p of pagas) addParcela(p, p.crediario);  // pagas no período, mesmo de carnê antigo
  return { desde, lancamentos, parcelas };
}

// Resumo do crediário para o escritório (Centofin): quanto os clientes devem por tempo de atraso (inclusive mais de
// 1 ano, que não vai como parcela) e quanto a cobrança recuperou no mês. Mesmas regras do painel "Resultado da
// cobrança" do OptiFlow (cobranca_painel): carnê/parcela cancelados fora; recuperado = pago no mês com +30 dias de atraso.
async function montarResumoCrediario(tenant: string) {
  const hoje = diaManaus(new Date().toISOString());
  const iniMes = hoje.slice(0, 8) + "01", iniAnt = inicioDoMesAnteriorManaus();
  const linhas = await todas(
    `crediario_parcelas?select=amount,paid_amount,due_date,paid_at,status,crediario(status)` +
      `&tenant_id=eq.${tenant}&status=neq.cancelado&or=(status.neq.pago,paid_at.gte.${iniAnt}T04:00:00Z)`,
  );
  const faixa = (d: number) => d <= 30 ? "1-30" : d <= 90 ? "31-90" : d <= 365 ? "91-365" : "+1 ano";
  const soma = () => ({ qtd: 0, valor: 0 });
  const r: any = {
    hoje, a_vencer: soma(), atrasado: soma(),
    faixas: { "1-30": soma(), "31-90": soma(), "91-365": soma(), "+1 ano": soma() } as Record<string, any>,
    recebido_mes: soma(), recuperado_mes: soma(), recuperado_mes_anterior: soma(),
  };
  const add = (o: any, v: number) => { o.qtd++; o.valor = Math.round((o.valor + v) * 100) / 100; };
  for (const p of linhas) {
    if ((p.crediario && p.crediario.status === "cancelado") || !p.due_date) continue;
    if (p.status !== "pago") {
      const v = Number(p.amount || 0);
      if (p.due_date >= hoje) add(r.a_vencer, v);
      else { add(r.atrasado, v); add(r.faixas[faixa(diasEntre(p.due_date, hoje))], v); }
      continue;
    }
    if (!p.paid_at) continue;
    const pago = diaManaus(p.paid_at), v = Number(p.paid_amount ?? p.amount ?? 0);
    const atraso = diasEntre(p.due_date, pago);
    if (pago >= iniMes) { add(r.recebido_mes, v); if (atraso > 30) add(r.recuperado_mes, v); }
    else if (pago >= iniAnt && atraso > 30) add(r.recuperado_mes_anterior, v);
  }
  return r;
}

// Lentes de grau com o custo do PAR, para a reposição pela foto no Centofin (o Centofin acha o produto de cada envelope).
async function montarLentesProdutos(tenant: string) {
  const prods = await todas(`products?select=id,name,category,cost_price&tenant_id=eq.${tenant}&active=eq.true`);
  const grade = new Map((await todas(`lentes_grade_produto?select=product_id,tipo&tenant_id=eq.${tenant}`))
    .map((g: any) => [g.product_id, g.tipo]));
  return prods.filter((p: any) => p.category === "Lente de Grau" || grade.has(p.id))
    .map((p: any) => ({ id: p.id, nome: p.name, tipo: grade.get(p.id) || "", custo: Number(p.cost_price || 0) }));
}

// Reposição confirmada no Centofin: entra no estoque por grau (como a "Entrada" da tela Lentes por grau).
// Idempotente pelo texto do movimento ("Reposição do laboratório #id"): reaplicar não soma duas vezes.
async function aplicarEntradas(tenant: string, entradas: any[]): Promise<number[]> {
  const ok = new Set<number>();
  const falhou = new Set<number>();
  for (const e of entradas) {
    const obs = `Reposição do laboratório #${e.reposicao} (foto no Centofin)`;
    const filtro = `tenant_id=eq.${tenant}&product_id=eq.${e.produto_id}&esf=eq.${e.esf}&cil=eq.${e.cil}` +
      `&adicao=eq.${e.adicao}&olho=eq.${encodeURIComponent(e.olho || "")}`;
    try {
      const ja = await todas(`lentes_grade_mov?select=id&${filtro}&obs=eq.${encodeURIComponent(obs)}`);
      if (!ja.length) {
        const atual = await todas(`lentes_grade?select=quantidade&${filtro}`);
        const nova = Number(atual[0]?.quantidade || 0) + Number(e.qtd || 0);
        const cel = { tenant_id: tenant, product_id: e.produto_id, esf: e.esf, cil: e.cil, adicao: e.adicao,
          olho: e.olho || "", quantidade: nova, updated_at: new Date().toISOString() };
        const r1 = await fetch(`${SUPABASE_URL}/rest/v1/lentes_grade?on_conflict=tenant_id,product_id,esf,cil,adicao,olho`, {
          method: "POST", body: JSON.stringify(cel),
          headers: { ...H, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
        });
        if (!r1.ok) throw new Error(`lentes_grade ${r1.status}`);
        const r2 = await fetch(`${SUPABASE_URL}/rest/v1/lentes_grade_mov`, {
          method: "POST", headers: { ...H, "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ tenant_id: tenant, product_id: e.produto_id, esf: e.esf, cil: e.cil, adicao: e.adicao,
            olho: e.olho || "", delta: Number(e.qtd || 0), motivo: "entrada", obs }),
        });
        if (!r2.ok) throw new Error(`lentes_grade_mov ${r2.status}`);
      }
      ok.add(e.reposicao);
    } catch (_) {
      falhou.add(e.reposicao);
    }
  }
  return [...ok].filter((i) => !falhou.has(i));
}

// Estoque geral de lentes (loja + casa) por grau, com o que saiu em 30/90 dias e o comprado fora (Etapa 3, 02/12/2026).
// Só vai para as lojas de LOJAS_COM_ESTOQUE_GERAL: a Castanho entra depois da contagem de 21/12 (ok do Carlos).
// Antes disso dá para ver o que iria com ?simular=1&tenant=...&estoque=1.
// Castanho ligada em 03/12/2026 com o estoque do sistema (sem contagem), ok do Carlos ("Pode concluir").
const LOJAS_COM_ESTOQUE_GERAL = new Set<string>(["2ca58112-4498-4dfa-b6d1-550630d5c4a4"]);
async function montarEstoque(tenant: string) {
  const prods = await todas(`products?select=id,name&tenant_id=eq.${tenant}`);
  const tipos = new Map<string, string>();
  for (const g of await todas(`lentes_grade_produto?select=product_id,tipo&tenant_id=eq.${tenant}`)) tipos.set(g.product_id, g.tipo);
  for (const g of await todas(`lab_produto?select=product_id,tipo&tenant_id=eq.${tenant}`)) if (!tipos.has(g.product_id)) tipos.set(g.product_id, g.tipo);
  const desde = new Date(Date.now() - 365 * 864e5).toISOString();
  return montarEstoquePuro({
    produtos: new Map(prods.map((p: any) => [p.id, p])), tipos,
    loja: await todas(`lentes_grade?select=product_id,esf,cil,adicao,olho,quantidade&tenant_id=eq.${tenant}`),
    casa: await todas(`lab_grade?select=product_id,esf,cil,adicao,olho,quantidade&tenant_id=eq.${tenant}`),
    movs: await todas(`lentes_grade_mov?select=product_id,esf,cil,adicao,olho,delta,motivo,obs,created_at` +
      `&tenant_id=eq.${tenant}&motivo=in.(os,fora)&created_at=gte.${desde}`),
    agora: Date.now(),
  });
}

// Resumo da viagem para o aviso de quarta e sexta no escritório (Etapa 4, 03/12/2026). Só junto com o estoque geral.
async function montarViagemResumo(tenant: string) {
  const r = await carregarViagem(clienteRest(SUPABASE_URL, H), tenant);
  if (!r.ligada) return null;
  const v = r.viagem;
  return { leve: v.leve, sem_casa: v.semCasa, os_esperando: v.osEsperando, desde: r.desde,
    linhas: v.linhas.filter((l) => l.leve > 0 || l.semCasa > 0).slice(0, 300).map((l) => ({ product_id: l.product_id, esf: l.esf,
      cil: l.cil, adicao: l.adicao, olho: l.olho, motivo: l.motivo, leve: l.leve, sem_casa: l.semCasa, os: l.os })) };
}

// Conta do laboratório (Etapa 2 do cronograma no OptiFlow, 03/12/2026, Carlos: opção "A"): o dono anota "Passei", "A Solar
// pagou", compras e acertos SÓ no OptiFlow (Laboratório → 💰 Conta do laboratório); a ponte leva os lançamentos para o
// Centofin, que passa a só mostrar (sem botões) até a virada. Só vai quando a loja ligou a conta (lab_ajustes.caixa_inicio).
async function montarLabCaixa(tenant: string) {
  const aj = (await todas(`lab_ajustes?select=caixa_inicio&tenant_id=eq.${tenant}`))[0];
  if (!aj?.caixa_inicio) return null;
  const movs = await todas(`lab_caixa_mov?select=id,data,tipo,valor,descricao&tenant_id=eq.${tenant}&order=data.asc`);
  return { inicio: aj.caixa_inicio, movs: movs.map((m: any) => ({ ext_id: m.id, data: m.data, tipo: m.tipo,
    valor: Number(m.valor || 0), descricao: String(m.descricao || "").slice(0, 120) })) };
}

// OS do período com o laboratório (para conferir a fatura do laboratório no Centofin). Sem nome de cliente.
async function montarOS(tenant: string, desde: string) {
  const oss = await todas(
    `service_orders?select=id,os_number,created_at,status,lab_name,total,delivery_date` +
      `&tenant_id=eq.${tenant}&created_at=gte.${desde}T04:00:00Z`,
  );
  return oss.filter((o: any) => o.status !== "cancelada" && o.status !== "orcamento").map((o: any) => ({
    ext_id: o.id, numero: String(o.os_number ?? ""), data: diaManaus(o.created_at),
    laboratorio: String(o.lab_name || "").trim(), valor: Number(o.total || 0), status: o.status || "",
    entrega: o.delivery_date || "",
  }));
}

serve(async (req) => {
  const segredo = req.headers.get("x-cron-secret") || "";
  if (!CRON_SECRET || segredo !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: "Nao autorizado" }), { status: 401 });
  }
  const url = new URL(req.url);
  const soTenant = url.searchParams.get("tenant");
  const simular = url.searchParams.get("simular") === "1";
  let lojas = await todas(
    `store_settings?select=tenant_id,centofin_chave,centofin_desde,centofin_url,centofin_ultimo_status&centofin_ativo=eq.true&centofin_chave=not.is.null`,
  );
  const diasAtras = (n: number) => diaManaus(new Date(Date.now() - n * 864e5).toISOString());
  const agora = new Date();
  if (soTenant) lojas = lojas.filter((l) => l.tenant_id === soTenant);
  if (simular && soTenant && !lojas.length) lojas = [{ tenant_id: soTenant }];  // ver o que iria, antes de ligar
  const resultado: any[] = [];
  for (const loja of lojas) {
    const desde = loja.centofin_desde || inicioDoMesAnteriorManaus();
    let status = "";
    try {
      const dados = {
        ...(await montar(loja.tenant_id, desde)), itens_desde: "", itens: [] as any[],
        crediario_resumo: await montarResumoCrediario(loja.tenant_id),
        os_desde: desde, os: await montarOS(loja.tenant_id, desde),
      };
      const completo = agora.getUTCHours() === 8 && agora.getUTCMinutes() < 15 ||
        !String(loja.centofin_ultimo_status || "").includes('"itens"');
      if (LOJAS_COM_ITENS.has(loja.tenant_id)) {
        dados.itens_desde = url.searchParams.get("itens_desde") || (completo ? diasAtras(365) : diasAtras(40));
        dados.itens = await montarItens(loja.tenant_id, dados.itens_desde);
        (dados as any).lentes_produtos = await montarLentesProdutos(loja.tenant_id);
        try { const lc = await montarLabCaixa(loja.tenant_id); if (lc) (dados as any).lab_caixa = lc; }
        catch (e) { console.error("lab_caixa", loja.tenant_id, e); }   // tabela ainda não existe / erro: não derruba o resto
      }
      if (LOJAS_COM_ESTOQUE_GERAL.has(loja.tenant_id) || (simular && url.searchParams.get("estoque") === "1")) {
        (dados as any).estoque_lentes = await montarEstoque(loja.tenant_id);
        // Etapa 8: desde quando há histórico de saída por grau (a estatística e a sugestão de compra dependem disso)
        const pm = await (await fetch(`${SUPABASE_URL}/rest/v1/lentes_grade_mov?select=created_at&tenant_id=eq.${loja.tenant_id}` +
          `&motivo=in.(os,fora)&order=created_at.asc&limit=1`, { headers: H })).json().catch(() => []);
        (dados as any).estoque_desde = Array.isArray(pm) && pm[0] ? diaManaus(pm[0].created_at) : "";
        try { (dados as any).viagem = await montarViagemResumo(loja.tenant_id); }
        catch (e) { console.error("viagem", loja.tenant_id, e); }   // a viagem nunca derruba o envio do resto
      }
      if (simular) {
        const est = (dados as any).estoque_lentes;
        if (est) {
          resultado.push({ tenant: loja.tenant_id, estoque_graus: est.length,
            estoque: est.reduce((a: any, l: any) => ({ loja: a.loja + l.loja, casa: a.casa + l.casa, saiu90: a.saiu90 + l.saiu90,
              fora90: a.fora90 + l.fora90 }), { loja: 0, casa: 0, saiu90: 0, fora90: 0 }), amostra: est.slice(0, 3),
            viagem: (dados as any).viagem ? { ...(dados as any).viagem, linhas: (dados as any).viagem.linhas.length } : null });
          continue;
        }
        resultado.push({ tenant: loja.tenant_id, desde, lab_caixa: (dados as any).lab_caixa || null, lancamentos: dados.lancamentos.length,
          parcelas: dados.parcelas.length, itens: dados.itens.length, itens_desde: dados.itens_desde,
          itens_valor: dados.itens.reduce((a: number, i: any) => a + i.valor, 0), os: dados.os.length,
          crediario_resumo: dados.crediario_resumo, total_entradas: dados.lancamentos.filter((l) => l.tipo === "entrada")
            .reduce((a, l) => a + l.valor, 0) });
        continue;
      }
      const r = await fetch(`${(loja.centofin_url || "https://mei.centofin.com.br").replace(/\/$/, "")}/api/integracao/optiflow/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${loja.centofin_chave}` },
        body: JSON.stringify(dados),
        signal: AbortSignal.timeout(25000),
      });
      const txt = await r.text();
      status = r.ok ? `ok: ${txt.slice(0, 300)}` : `erro ${r.status}: ${txt.slice(0, 300)}`;
      // Reposições confirmadas no Centofin (foto dos envelopes): põe no estoque por grau e avisa
      let resp: any = null;
      try { resp = r.ok ? JSON.parse(txt) : null; } catch (_) { resp = null; }
      const entradas = Array.isArray(resp?.estoque_entradas) ? resp.estoque_entradas : [];
      if (entradas.length && LOJAS_COM_ITENS.has(loja.tenant_id)) {
        const feitas = await aplicarEntradas(loja.tenant_id, entradas);
        if (feitas.length) {
          await fetch(`${(loja.centofin_url || "https://mei.centofin.com.br").replace(/\/$/, "")}/api/integracao/optiflow/estoque-ok`, {
            method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${loja.centofin_chave}` },
            body: JSON.stringify({ ids: feitas }), signal: AbortSignal.timeout(15000),
          });
        }
        status = `${status.slice(0, 260)} | reposicao: ${feitas.length}/${new Set(entradas.map((e: any) => e.reposicao)).size}`;
      }
    } catch (e) {
      status = `erro: ${String(e).slice(0, 300)}`;
    }
    if (!simular) {
      await fetch(`${SUPABASE_URL}/rest/v1/store_settings?tenant_id=eq.${loja.tenant_id}`, {
        method: "PATCH",
        headers: { ...H, "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ centofin_ultimo_envio: new Date().toISOString(), centofin_ultimo_status: status }),
      });
      resultado.push({ tenant: loja.tenant_id, status });
    }
  }
  return new Response(JSON.stringify({ lojas: resultado }), { headers: { "Content-Type": "application/json" } });
});
