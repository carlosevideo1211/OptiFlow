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

const SUPABASE_URL = "https://fkwamdnstrbvgheosalz.supabase.co";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const H = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };

// Datas no horario de Manaus (UTC-4, sem horario de verao).
function diaManaus(ts: string | null): string {
  if (!ts) return "";
  return new Date(new Date(ts).getTime() - 4 * 3600e3).toISOString().slice(0, 10);
}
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

const CATEGORIAS: Record<string, string> = {
  armacao: "Armação", armacoes: "Armação", lente: "Lentes", lentes: "Lentes", lente_de_grau: "Lentes", lentes_de_grau: "Lentes", oculos_sol: "Óculos de sol",
  oculos_de_sol: "Óculos de sol", solar: "Óculos de sol", lente_contato: "Lente de contato", lentes_contato: "Lente de contato",
  acessorio: "Acessórios", acessorios: "Acessórios", servico: "Serviços", servicos: "Serviços", estojo: "Acessórios",
};
function categoria(cat: string, descricao: string): string {
  const k = String(cat || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z]+/g, "_").replace(/^_|_$/g, "");
  const d = String(descricao || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // lente cadastrada na categoria "Arma\u00e7\u00e3o" por engano (ex.: "vs poly", "VS poly foto blue" na Castanho)
  if ((k === "armacao" || k === "armacoes") && /^(vs|mf|bf)\b|lente|poly|foto|blu/.test(d)) return "Lentes";
  if (k) return CATEGORIAS[k] || (cat.charAt(0).toUpperCase() + cat.slice(1));
  if (/contato/.test(d)) return "Lente de contato";
  if (/lente|mult|bifoc|antirref|visao simples|policarb|poly|foto|blue|blu\b|transition|cr ?39|\bvs\b|\bmf\b|\bar\b/.test(d)) return "Lentes";
  if (/arma[cç]|aro /.test(d)) return "Armação";
  if (/sol/.test(d)) return "Óculos de sol";
  if (/conserto|ajuste|solda|consulta|exame/.test(d)) return "Serviços";
  return "Outros";
}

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
  const vendas = (await todas(
    `sales?select=id,sale_number,created_at,status,payment_method&tenant_id=eq.${tenant}&created_at=gte.${desdeUTC}`,
  )).filter((v: any) => v.status !== "cancelada");
  const V = new Map(vendas.map((v: any) => [v.id, v]));
  const itensV = await emLotes(`sale_items?select=id,sale_id,product_id,description,quantity,total`, "sale_id", [...V.keys()] as string[]);
  // OS que viraram venda: os itens ja contam pela venda (nao contar duas vezes)
  const ligadas = new Set((await todas(
    `sales?select=os_id&tenant_id=eq.${tenant}&os_id=not.is.null&status=neq.cancelada`,
  )).map((v: any) => v.os_id));
  const oss = (await todas(
    `service_orders?select=id,os_number,created_at,status&tenant_id=eq.${tenant}&created_at=gte.${desdeUTC}`,
  )).filter((o: any) => o.status !== "cancelada" && !ligadas.has(o.id));
  const O = new Map(oss.map((o: any) => [o.id, o]));
  const itensO = await emLotes(`os_itens?select=id,os_id,product_id,descricao,quantidade,valor_total`, "os_id", [...O.keys()] as string[]);
  const itens: any[] = [];
  const add = (ext: string, origem: string, numero: any, criado: string, desc: string, pid: string, qtd: number, valor: number, forma: string) => {
    const p: any = pid ? P.get(pid) : null;
    const q = Number(qtd || 1);
    itens.push({
      ext_id: ext, origem, numero: String(numero ?? ""), data: diaManaus(criado), descricao: desc || "",
      produto: p?.name || desc || "", categoria: categoria(p?.category || "", desc || p?.name || ""),
      quantidade: q, valor: Number(valor || 0), custo: p ? Number(p.cost_price || 0) * q : 0, forma: forma || "",
    });
  };
  for (const i of itensV) {
    const v: any = V.get(i.sale_id);
    if (v) add(`si:${i.id}`, "venda", v.sale_number, v.created_at, i.description, i.product_id, i.quantity, i.total, v.payment_method);
  }
  for (const i of itensO) {
    const o: any = O.get(i.os_id);
    if (o) add(`os:${i.id}`, "os", o.os_number, o.created_at, i.descricao, i.product_id, i.quantidade, i.valor_total, "");
  }
  // Armação brinde (promoção da loja: a armação sai grátis e só a lente é cobrada; custo fixo informado pelo Carlos
  // em 13/11/2026). A armação não aparece na venda, então cada venda/OS com lente cobrada e sem armação cobrada
  // ganha uma "Armação (brinde)" com valor 0 e o custo da armação — o lucro do Centofin passa a contar esse custo.
  const brinde = ARMACAO_BRINDE[tenant];
  if (brinde) {
    const grupos = new Map<string, any[]>();
    for (const it of itens) grupos.set(`${it.origem}:${it.numero}`, [...(grupos.get(`${it.origem}:${it.numero}`) || []), it]);
    for (const [k, g] of grupos) {
      const temLente = g.some((x) => x.categoria === "Lentes" && x.valor > 0);
      const temArmacao = g.some((x) => x.categoria === "Armação" && x.valor > 0);
      if (temLente && !temArmacao) {
        itens.push({ ext_id: `arm:${k}`, origem: g[0].origem, numero: g[0].numero, data: g[0].data,
          descricao: "Armação (brinde da promoção)", produto: "Armação (brinde)", categoria: "Armação",
          quantidade: 1, valor: 0, custo: brinde, forma: g[0].forma });
      }
    }
  }
  return itens;
}

async function montar(tenant: string, desde: string) {
  const desdeUTC = `${desde}T04:00:00Z`;
  const ft = await todas(
    `financial_transactions?select=id,type,description,category,amount,paid_at,due_date,payment_method` +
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
  const CARNE = `crediario(id,customer_id,customer_name,installments,status,created_at,customers(phone,whatsapp))`;
  const pagas = await todas(
    `crediario_parcelas?select=id,installment_number,amount,paid_amount,paid_at,due_date,payment_method,status,` +
      `${CARNE}&tenant_id=eq.${tenant}&paid_at=gte.${desdeUTC}`,
  );
  const carnes = await todas(
    `crediario?select=id,customer_id,customer_name,installments,status,created_at,customers(phone,whatsapp),` +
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
  // Envios do estoque do LABORATÓRIO para a própria loja (20/11/2026): cada envio vira a despesa "Reposição de lentes"
  // (Fornecedores), como fazia a antiga reposição pela foto no WhatsApp. Envio desfeito some daqui e o Centofin apaga.
  // Só a loja Castanho (a loja da mesma conta do laboratório); os envios para a Solar não entram aqui.
  try {
    const envios = await todas(`lab_envios?select=id,numero,pecas,valor,created_at&tenant_id=eq.${tenant}` +
      `&loja=eq.castanho&desfeito=eq.false&created_at=gte.${desdeUTC}`);
    for (const e of envios) {
      const valor = Number(e.valor || 0);
      if (valor <= 0) continue;
      lancamentos.push({
        ext_id: `labenv:${e.id}`, tipo: "saida", valor, data: diaManaus(e.created_at),
        descricao: `Reposição de lentes do laboratório (envio nº ${e.numero}, ${e.pecas} lentes)`,
        categoria: "Fornecedores", forma: "",
      });
    }
  } catch (_) { /* tabela do laboratório ainda não existe nesta base */ }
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
    parcelas.push({
      ext_id: p.id, grupo: c.id, cliente_ext: c.customer_id || c.customer_name, cliente_nome: c.customer_name || "Cliente",
      telefone: (c.customers && (c.customers.whatsapp || c.customers.phone)) || "",
      numero: p.installment_number, total_parcelas: c.installments || (c.crediario_parcelas || []).length || 1,
      valor: Number(p.amount || 0), vencimento: p.due_date, pago_em: diaManaus(p.paid_at),
      venda_data: diaManaus(c.created_at),  // data da venda: base do regime de competência no Simples
      descricao: "Carnê (OptiFlow)",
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
      }
      if (simular) {
        resultado.push({ tenant: loja.tenant_id, desde, lancamentos: dados.lancamentos.length,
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
