// Cobranca nova - acordo automatico do Feirao Limpa Nome (11/11/2026): manda a OFERTA (modelo oferta_acordo_feirao
// da Meta) e abre o acordo em cobranca_acordos. As respostas (botoes) sao tratadas no whatsapp-webhook.
// So com o x-cron-secret. Uso:
//   POST ?acao=simular&tenant=<id>&customer=<id>  -> oferta calculada de 1 cliente, sem mandar
//   POST ?acao=ofertar&tenant=<id>&customer=<id>  -> manda a oferta para 1 cliente
//   POST ?acao=lote[&tenant=<id>][&simular=1]     -> envio do dia (pg_cron): para cada loja com tenants.feirao_envio
//        'enviar' manda ate tenants.feirao_por_dia ofertas na ordem aprovada (cobranca_feirao_candidatos);
//        'espelho' (ou simular=1) so devolve a lista, sem mandar. So de segunda a sabado, 8h-20h de Manaus.
//   POST ?acao=lembrete&tenant=<id>[&simular=1][&limite=50] -> ULTIMO AVISO do Feirao (14/12/2026, ok do Carlos para
//        preparar): reenvia a mesma oferta, com os valores de hoje, a quem LEU a 1a oferta (whatsapp_mensagens.status
//        'read') e nao respondeu (acordo ainda 'ofertado'). Uma vez por cliente (marca obs='lembrete_feirao').
//        Usa o acordo que ja existe (o webhook recalcula os valores quando o cliente escolhe).
//   POST ?acao=reoferta&tenant=<id>[&simular=1][&limite=50] -> quem ACEITOU e deixou o Pix vencer recebe a oferta de
//        novo (1 vez; acordo volta a 'ofertado', obs='reoferta_pix'). 15/12/2026, ok do Carlos.
//   POST ?acao=parados&tenant=<id>[&simular=1][&limite=25] -> quem tocou "Parcelar" e nao escolheu a forma recebe, no dia
//        seguinte e UMA vez so, o modelo escolha_acordo_feirao com os valores e os botoes (23/12/2026, ok do Carlos).
//        O lote do dia (seg a sab) tambem manda esses lembretes sozinho.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const SUPABASE_URL = "https://fkwamdnstrbvgheosalz.supabase.co";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const META_TOKEN = Deno.env.get("META_WHATSAPP_TOKEN") || "";
const META_V = Deno.env.get("META_GRAPH_VERSION") || "v21.0";
const VALIDADE = "2026-12-31"; // fim do Feirao de dezembro (de janeiro a junho/2027: uma campanha por mes, tabela cobranca_campanhas)
const FEIRAO = "Feirão Limpa Nome";
const H = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" };

async function db(path: string, init?: RequestInit) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init?.headers || {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${path}: ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
const fmt = (v: number) => Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// 17/12/2026: nome e fim vem da campanha do dia (cobranca_oferta devolve campanha/fim/ativo).
const ddmm = (d: string) => `${String(d).slice(8, 10)}/${String(d).slice(5, 7)}`;
const hojeManausISO = () => new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
async function campanhaHoje(): Promise<{ nome: string; fim: string; mensal: boolean } | null> {
  return await db("rpc/cobranca_campanha_atual", { method: "POST", body: "{}" });
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o, null, 1), { status, headers: { "Content-Type": "application/json" } });

// Calcula e (se enviar=true) manda a oferta para 1 cliente. Devolve o resumo ou { erro }.
async function ofertar(tenant: string, customer: string, enviar: boolean, grupo: string | null = null): Promise<Record<string, unknown>> {
  const [t] = await db(`tenants?id=eq.${tenant}&select=company_name,cobranca_nova&limit=1`);
  if (!t?.cobranca_nova) return { erro: "cobranca nova desligada nesta loja" };
  const [ss] = await db(`store_settings?tenant_id=eq.${tenant}&select=wa_phone_id,name&limit=1`);
  const [c] = await db(`customers?id=eq.${customer}&tenant_id=eq.${tenant}&select=id,name,phone,whatsapp,whatsapp_opt_out&limit=1`);
  if (!c) return { erro: "cliente nao encontrado nesta loja" };
  const o = await db("rpc/cobranca_oferta", { method: "POST", body: JSON.stringify({ p_tenant: tenant, p_customer: customer }) });
  const original = Number(o.original), atualizado = Math.round((original + Number(o.juros)) * 100) / 100;
  const nE = Math.max(1, Math.min(4, Math.floor(original / 100)));
  const nome = String(c.name || "").trim().split(/\s+/)[0] || "cliente";
  const loja = ss?.name || t.company_name || "loja";
  // Nome do feirao vai junto do nome da loja: o texto do modelo aprovado e fixo.
  const params = [nome, `${loja}, no ${o.campanha || FEIRAO}`, ddmm(o.fim || VALIDADE), fmt(atualizado), fmt(Number(o.vista)), String(nE)];
  const resumo = { cliente: c.name, parcelas_vencidas: o.qtd, original, juros: o.juros, atualizado, vista: o.vista, ate_parcelas: nE };
  if (!enviar) return { simular: true, ...resumo, params };
  if (!o.ativo) return { erro: "não tem Feirão hoje" };
  if (!o.qtd) return { erro: "cliente sem parcelas vencidas", ...resumo };
  if (c.whatsapp_opt_out) return { erro: "cliente pediu PARAR" };
  const fone = String(c.whatsapp || c.phone || "").replace(/\D/g, "");
  if (fone.length < 10 || !ss?.wa_phone_id) return { erro: "cliente sem telefone ou loja sem WhatsApp oficial" };
  const para = fone.startsWith("55") ? fone : `55${fone}`;
  const aberto = await db(`cobranca_acordos?tenant_id=eq.${tenant}&customer_id=eq.${customer}&or=(status.eq.aguardando_pagamento,and(status.in.(ofertado,escolhendo),validade.gte.${hojeManausISO()}))&select=id&limit=1`);
  if (aberto?.length) return { erro: "cliente ja tem acordo em aberto" };

  const r = await fetch(`https://graph.facebook.com/${META_V}/${ss.wa_phone_id}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${META_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "template", template: {
      name: "oferta_acordo_feirao", language: { code: "pt_BR" },
      components: [{ type: "body", parameters: params.map((x) => ({ type: "text", text: x })) }] } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { erro: `Meta: ${d?.error?.message || r.status}`, ...resumo };
  const [ac] = await db("cobranca_acordos", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({
    tenant_id: tenant, customer_id: customer, phone: para, status: "ofertado", validade: String(o.fim || VALIDADE),
    parcelas_originais: o.ids, valor_original: original, valor_juros: o.juros, valor_vista: o.vista, grupo }) });
  const texto = `[oferta do ${FEIRAO}] Olá ${params[0]}, aqui é da ${params[1]}. Até ${params[2]} você pode quitar seu débito de R$ ${params[3]} por R$ ${params[4]} à vista no Pix, ou parcelar em até ${params[5]}x.`;
  await db("whatsapp_mensagens", { method: "POST", body: JSON.stringify({ tenant_id: tenant, phone: para, direcao: "out", tipo: "template",
    texto, enviado_por: "robo", meta_message_id: d?.messages?.[0]?.id || null, status: "sent" }) });
  // Conta como a mensagem do dia desse cliente (o robo de cobranca nao manda outra no mesmo dia).
  await db("whatsapp_triggers_log?on_conflict=tenant_id,trigger_type,reference_id", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ tenant_id: tenant, trigger_type: "oferta_feirao", reference_id: ac?.id, customer_id: customer,
      phone: para, success: true, sent_at: new Date().toISOString() }) });
  return { ok: true, acordo: ac?.id, ...resumo };
}

// Ultimo aviso do Feirao para 1 acordo 'ofertado'. Reaproveita a conta de ofertar(), sem criar acordo novo.
async function lembrar(tenant: string, ac: { id: string; customer_id: string }, enviar: boolean): Promise<Record<string, unknown>> {
  const [ss] = await db(`store_settings?tenant_id=eq.${tenant}&select=wa_phone_id,name&limit=1`);
  const [t] = await db(`tenants?id=eq.${tenant}&select=company_name&limit=1`);
  const [c] = await db(`customers?id=eq.${ac.customer_id}&tenant_id=eq.${tenant}&select=id,name,phone,whatsapp,whatsapp_opt_out&limit=1`);
  if (!c) return { erro: "cliente nao encontrado" };
  if (c.whatsapp_opt_out) return { erro: "cliente pediu PARAR" };
  const o = await db("rpc/cobranca_oferta", { method: "POST", body: JSON.stringify({ p_tenant: tenant, p_customer: ac.customer_id }) });
  if (!o.qtd) return { erro: "nao deve mais nada vencido" };
  const original = Number(o.original), atualizado = Math.round((original + Number(o.juros)) * 100) / 100;
  const nE = Math.max(1, Math.min(4, Math.floor(original / 100)));
  const nome = String(c.name || "").trim().split(/\s+/)[0] || "cliente";
  const params = [nome, `${ss?.name || t?.company_name || "loja"}, no ${o.campanha || FEIRAO}`, ddmm(o.fim || VALIDADE), fmt(atualizado), fmt(Number(o.vista)), String(nE)];
  const resumo = { cliente: c.name, atualizado, vista: Number(o.vista) };
  if (!enviar) return { simular: true, ...resumo };
  const fone = String(c.whatsapp || c.phone || "").replace(/\D/g, "");
  if (fone.length < 10 || !ss?.wa_phone_id) return { erro: "sem telefone ou loja sem WhatsApp oficial" };
  const para = fone.startsWith("55") ? fone : `55${fone}`;
  // marca ANTES de mandar: se cair no meio, o mesmo cliente nao recebe duas vezes
  await db(`cobranca_acordos?id=eq.${ac.id}&status=eq.ofertado`, { method: "PATCH", body: JSON.stringify({ obs: "lembrete_feirao" }) });
  const r = await fetch(`https://graph.facebook.com/${META_V}/${ss.wa_phone_id}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${META_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "template", template: {
      name: "oferta_acordo_feirao", language: { code: "pt_BR" },
      components: [{ type: "body", parameters: params.map((x) => ({ type: "text", text: x })) }] } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { erro: `Meta: ${d?.error?.message || r.status}`, ...resumo };
  await db(`cobranca_acordos?id=eq.${ac.id}`, { method: "PATCH", body: JSON.stringify({
    parcelas_originais: o.ids, valor_original: original, valor_juros: o.juros, valor_vista: o.vista }) });
  const texto = `[ultimo aviso do ${FEIRAO}] Olá ${params[0]}, aqui é da ${params[1]}. Até ${params[2]} você pode quitar seu débito de R$ ${params[3]} por R$ ${params[4]} à vista no Pix, ou parcelar em até ${params[5]}x.`;
  await db("whatsapp_mensagens", { method: "POST", body: JSON.stringify({ tenant_id: tenant, phone: para, direcao: "out", tipo: "template",
    texto, enviado_por: "robo", meta_message_id: d?.messages?.[0]?.id || null, status: "sent" }) });
  return { ok: true, ...resumo };
}

// Reoferta (15/12/2026, ok do Carlos): quem ACEITOU o acordo e deixou o Pix vencer recebe de novo o modelo da oferta,
// com os valores de hoje. O acordo volta para 'ofertado' (os botoes do webhook so valem nesse estado) e fica marcado
// obs='reoferta_pix' (1 vez por cliente). Se tocar de novo em "Pagar a vista"/"Parcelar", sai um Pix novo.
async function candidatosReoferta(tenant: string, limite: number) {
  const agora = new Date().toISOString();
  const hojeM = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
  const acs = await db(`cobranca_acordos?tenant_id=eq.${tenant}&status=eq.aguardando_pagamento&expira_em=lt.${agora}&validade=gte.${hojeM}&or=(obs.is.null,obs.neq.reoferta_pix)&select=id,customer_id,phone,obs&order=valor_original.desc&limit=500`);
  // So fica de fora quem tem resposta que a loja precisa ver antes (disse que pagou, nao consegue, quer falar).
  // "Pagar a vista"/"Parcelar" pendentes sao a propria escolha do acordo e nao impedem.
  const resp = await db(`cobranca_respostas?tenant_id=eq.${tenant}&status=eq.pendente&intencao=in.(paguei,nao_consigo,falar_loja)&select=customer_id&limit=2000`);
  const esperando = new Set((resp || []).map((r: { customer_id: string }) => r.customer_id));
  const inicio = new Date(hojeM + "T04:00:00Z").toISOString();
  const hoje = await db(`whatsapp_triggers_log?tenant_id=eq.${tenant}&sent_at=gte.${inicio}&select=customer_id&limit=5000`);
  const jaHoje = new Set((hoje || []).map((r: { customer_id: string }) => r.customer_id));
  return (acs || []).filter((a: { customer_id: string }) => !esperando.has(a.customer_id) && !jaHoje.has(a.customer_id)).slice(0, limite);
}

async function reofertar(tenant: string, ac: { id: string; customer_id: string }, enviar: boolean): Promise<Record<string, unknown>> {
  const [ss] = await db(`store_settings?tenant_id=eq.${tenant}&select=wa_phone_id,name&limit=1`);
  const [t] = await db(`tenants?id=eq.${tenant}&select=company_name&limit=1`);
  const [c] = await db(`customers?id=eq.${ac.customer_id}&tenant_id=eq.${tenant}&select=id,name,phone,whatsapp,whatsapp_opt_out&limit=1`);
  if (!c) return { erro: "cliente nao encontrado" };
  if (c.whatsapp_opt_out) return { cliente: c.name, erro: "cliente pediu PARAR" };
  const o = await db("rpc/cobranca_oferta", { method: "POST", body: JSON.stringify({ p_tenant: tenant, p_customer: ac.customer_id }) });
  if (!o.qtd) return { cliente: c.name, erro: "nao deve mais nada vencido" };
  const original = Number(o.original), atualizado = Math.round((original + Number(o.juros)) * 100) / 100;
  const nE = Math.max(1, Math.min(4, Math.floor(original / 100)));
  const nome = String(c.name || "").trim().split(/\s+/)[0] || "cliente";
  const params = [nome, `${ss?.name || t?.company_name || "loja"}, no ${o.campanha || FEIRAO}`, ddmm(o.fim || VALIDADE), fmt(atualizado), fmt(Number(o.vista)), String(nE)];
  const resumo = { cliente: c.name, divida: atualizado, vista: Number(o.vista), ate_parcelas: nE };
  if (!enviar) return { simular: true, ...resumo };
  const fone = String(c.whatsapp || c.phone || "").replace(/\D/g, "");
  if (fone.length < 10 || !ss?.wa_phone_id) return { cliente: c.name, erro: "sem telefone ou loja sem WhatsApp oficial" };
  const para = fone.startsWith("55") ? fone : `55${fone}`;
  // marca ANTES de mandar (nao manda duas vezes) e volta o acordo para 'ofertado' com os valores de hoje
  await db(`cobranca_acordos?id=eq.${ac.id}&status=eq.aguardando_pagamento`, { method: "PATCH", body: JSON.stringify({
    obs: "reoferta_pix", status: "ofertado", expira_em: null,
    parcelas_originais: o.ids, valor_original: original, valor_juros: o.juros, valor_vista: o.vista }) });
  const r = await fetch(`https://graph.facebook.com/${META_V}/${ss.wa_phone_id}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${META_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "template", template: {
      name: "oferta_acordo_feirao", language: { code: "pt_BR" },
      components: [{ type: "body", parameters: params.map((x) => ({ type: "text", text: x })) }] } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { erro: `Meta: ${d?.error?.message || r.status}`, ...resumo };
  const texto = `[nova oferta - Pix venceu - ${FEIRAO}] Olá ${params[0]}, aqui é da ${params[1]}. Até ${params[2]} você pode quitar seu débito de R$ ${params[3]} por R$ ${params[4]} à vista no Pix, ou parcelar em até ${params[5]}x.`;
  await db("whatsapp_mensagens", { method: "POST", body: JSON.stringify({ tenant_id: tenant, phone: para, direcao: "out", tipo: "template",
    texto, enviado_por: "robo", meta_message_id: d?.messages?.[0]?.id || null, status: "sent" }) });
  await db("whatsapp_triggers_log?on_conflict=tenant_id,trigger_type,reference_id", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ tenant_id: tenant, trigger_type: "oferta_feirao", reference_id: `${ac.id}:reoferta`, customer_id: ac.customer_id,
      phone: para, success: true, sent_at: new Date().toISOString() }) });
  return { ok: true, ...resumo };
}

// Quem recebe o ultimo aviso: acordo ainda 'ofertado', sem aviso antes, cuja 1a oferta foi LIDA.
async function candidatosLembrete(tenant: string, limite: number) {
  const acs = await db(`cobranca_acordos?tenant_id=eq.${tenant}&status=eq.ofertado&obs=is.null&validade=gte.${hojeManausISO()}&select=id,customer_id,phone&order=valor_original.desc&limit=2000`);
  const lidas = await db(`whatsapp_mensagens?tenant_id=eq.${tenant}&direcao=eq.out&status=eq.read&texto=like.${encodeURIComponent("[oferta do " + FEIRAO + "]*")}&select=phone&limit=5000`);
  const leu = new Set((lidas || []).map((m: { phone: string }) => m.phone));
  // nao manda para quem tem resposta esperando a loja
  const resp = await db(`cobranca_respostas?tenant_id=eq.${tenant}&status=eq.pendente&select=customer_id&limit=2000`);
  const esperando = new Set((resp || []).map((r: { customer_id: string }) => r.customer_id));
  // regra da cobranca nova: no maximo 1 mensagem automatica por cliente por dia
  const inicio = new Date(new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10) + "T04:00:00Z").toISOString();
  const hoje = await db(`whatsapp_triggers_log?tenant_id=eq.${tenant}&sent_at=gte.${inicio}&select=customer_id&limit=5000`);
  const jaHoje = new Set((hoje || []).map((r: { customer_id: string }) => r.customer_id));
  return (acs || []).filter((a: { phone: string; customer_id: string }) => leu.has(a.phone) && !esperando.has(a.customer_id) && !jaHoje.has(a.customer_id)).slice(0, limite);
}

const WABA_ID = Deno.env.get("META_WABA_ID") || "2124840844909179";
async function modeloAprovado(nome: string): Promise<boolean> {
  try {
    const r = await fetch(`https://graph.facebook.com/${META_V}/${WABA_ID}/message_templates?name=${nome}&fields=name,status&access_token=${META_TOKEN}`);
    const d = await r.json();
    return !!d?.data?.some((t: { name: string; status: string }) => t.name === nome && t.status === "APPROVED");
  } catch { return false; }
}

// Quem parou na escolha: acordo 'escolhendo' ha mais de 20h, sem este lembrete ainda, sem resposta esperando a loja, sem
// conversa com alguem da loja depois da escolha e sem outra mensagem automatica hoje.
async function candidatosParados(tenant: string, limite: number) {
  const hojeM = hojeManausISO();
  const corte = new Date(Date.now() - 20 * 3600e3).toISOString();
  const acs = await db(`cobranca_acordos?tenant_id=eq.${tenant}&status=eq.escolhendo&lembrete_escolha_em=is.null&validade=gte.${hojeM}&aceito_em=lt.${corte}&select=id,customer_id,phone,aceito_em&order=aceito_em.desc&limit=500`);
  const resp = await db(`cobranca_respostas?tenant_id=eq.${tenant}&status=eq.pendente&intencao=in.(paguei,nao_consigo,falar_loja)&select=customer_id&limit=2000`);
  const esperando = new Set((resp || []).map((r: { customer_id: string }) => r.customer_id));
  const inicio = new Date(hojeM + "T04:00:00Z").toISOString();
  const hoje = await db(`whatsapp_triggers_log?tenant_id=eq.${tenant}&sent_at=gte.${inicio}&select=customer_id&limit=5000`);
  const jaHoje = new Set((hoje || []).map((r: { customer_id: string }) => r.customer_id));
  const saida: { id: string; customer_id: string }[] = [];
  for (const a of acs || []) {
    if (saida.length >= limite) break;
    if (esperando.has(a.customer_id) || jaHoje.has(a.customer_id)) continue;
    const hum = await db(`whatsapp_mensagens?tenant_id=eq.${tenant}&phone=ilike.*${String(a.phone || "").slice(-8)}&direcao=eq.out&enviado_por=neq.robo&created_at=gte.${a.aceito_em.replace("+", "%2B")}&select=id&limit=1`);
    if (!hum?.length) saida.push(a);
  }
  return saida;
}

async function lembrarParado(tenant: string, ac: { id: string; customer_id: string }, enviar: boolean): Promise<Record<string, unknown>> {
  const [ss] = await db(`store_settings?tenant_id=eq.${tenant}&select=wa_phone_id,name&limit=1`);
  const [t] = await db(`tenants?id=eq.${tenant}&select=company_name&limit=1`);
  const [c] = await db(`customers?id=eq.${ac.customer_id}&tenant_id=eq.${tenant}&select=id,name,phone,whatsapp,whatsapp_opt_out,telefone_sem_whatsapp_em&limit=1`);
  if (!c) return { erro: "cliente nao encontrado" };
  if (c.whatsapp_opt_out) return { cliente: c.name, erro: "cliente pediu PARAR" };
  if (c.telefone_sem_whatsapp_em) return { cliente: c.name, erro: "numero sem WhatsApp" };
  const o = await db("rpc/cobranca_oferta", { method: "POST", body: JSON.stringify({ p_tenant: tenant, p_customer: ac.customer_id }) });
  if (!o.qtd) return { cliente: c.name, erro: "nao deve mais nada vencido" };
  // Mesma conta do whatsapp-webhook (oferta): entrada = 1 parcela, ate 4, minimo R$ 100.
  const original = Number(o.original), nE = Math.max(1, Math.min(4, Math.floor(original / 100)));
  if (nE < 2) return { cliente: c.name, erro: "divida pequena: so a vista" };
  const pE = Math.floor((original / nE) * 100) / 100;
  const params = [String(c.name || "").trim().split(/\s+/)[0] || "cliente", `${ss?.name || t?.company_name || "loja"}, no ${o.campanha || FEIRAO}`,
    fmt(pE), `${nE - 1}x de R$ ${fmt(pE)}`, fmt(Number(o.vista)), ddmm(o.fim || VALIDADE)];
  const texto = `[lembrete da escolha - ${FEIRAO}] Olá ${params[0]}, aqui é da ${params[1]}. Você começou a negociar seu débito e faltou só escolher a forma:\n\nCom entrada: R$ ${params[2]} no Pix + ${params[3]}, sem juros.\nÀ vista no Pix: R$ ${params[4]}.\n\nVale até ${params[5]}. Toque numa opção abaixo.`;
  if (!enviar) return { simular: true, cliente: c.name, texto };
  const fone = String(c.whatsapp || c.phone || "").replace(/\D/g, "");
  if (fone.length < 10 || !ss?.wa_phone_id) return { cliente: c.name, erro: "sem telefone ou loja sem WhatsApp oficial" };
  const para = fone.startsWith("55") ? fone : `55${fone}`;
  // marca ANTES de mandar: o mesmo cliente nunca recebe duas vezes (nem se o lote rodar junto)
  const marcado = await db(`cobranca_acordos?id=eq.${ac.id}&status=eq.escolhendo&lembrete_escolha_em=is.null`, { method: "PATCH",
    headers: { Prefer: "return=representation" }, body: JSON.stringify({ lembrete_escolha_em: new Date().toISOString() }) });
  if (!marcado?.length) return { cliente: c.name, erro: "ja lembrado ou ja escolheu" };
  const botao = (i: number, op: string) => ({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: `acordo:${ac.id}:${op}` }] });
  const r = await fetch(`https://graph.facebook.com/${META_V}/${ss.wa_phone_id}/messages`, {
    method: "POST", headers: { Authorization: `Bearer ${META_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "template", template: {
      name: "escolha_acordo_feirao", language: { code: "pt_BR" },
      components: [{ type: "body", parameters: params.map((x) => ({ type: "text", text: x })) }, botao(0, "entrada"), botao(1, "vista")] } }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { cliente: c.name, erro: `Meta: ${d?.error?.message || r.status}` };
  await db("whatsapp_mensagens", { method: "POST", body: JSON.stringify({ tenant_id: tenant, phone: para, direcao: "out", tipo: "template",
    texto, enviado_por: "robo", meta_message_id: d?.messages?.[0]?.id || null, status: "sent" }) });
  await db("whatsapp_triggers_log?on_conflict=tenant_id,trigger_type,reference_id", {
    method: "POST", headers: { Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify({ tenant_id: tenant, trigger_type: "oferta_feirao", reference_id: `${ac.id}:escolha`, customer_id: ac.customer_id,
      phone: para, success: true, sent_at: new Date().toISOString() }) });
  return { ok: true, cliente: c.name };
}

async function mandarParados(tenant: string, limite: number, enviar: boolean) {
  if (enviar && !(await modeloAprovado("escolha_acordo_feirao"))) return { modelo_ainda_nao_aprovado: true, resultados: [] as unknown[] };
  const resultados: unknown[] = [];
  for (const ac of await candidatosParados(tenant, limite)) {
    resultados.push(await lembrarParado(tenant, ac, enviar));
    if (enviar) await new Promise((ok) => setTimeout(ok, 500 + Math.random() * 700));
  }
  return { resultados };
}

serve(async (req) => {
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) return json({ error: "Nao autorizado" }, 401);
  const u = new URL(req.url);
  const acao = u.searchParams.get("acao") || "simular";
  const tenant = u.searchParams.get("tenant") || "";
  try {
    if (acao === "lote") {
      const agora = new Date(Date.now() - 4 * 3600e3); // Manaus
      const hora = agora.getUTCHours(), domingo = agora.getUTCDay() === 0;
      const simular = u.searchParams.get("simular") === "1";
      if (!simular && (domingo || hora < 8 || hora >= 20)) return json({ ok: true, fora_do_horario: true, hora_manaus: hora });
      // 14/12/2026 (Carlos): depois do fim do feirao nao manda mais oferta. 17/12: de jan a jun/2027 ha um feirao por mes.
      const camp = await campanhaHoje();
      if (!simular && !camp) return json({ ok: true, feirao_acabou: true });
      if (!simular && agora.toISOString().slice(0, 10) === "2027-01-01") return json({ ok: true, feriado: true }); // 1o de janeiro
      // Virada do mes: oferta do feirao anterior sem resposta expira (o cliente pode receber a do mes novo).
      if (!simular) await db(`cobranca_acordos?status=in.(ofertado,escolhendo)&validade=lt.${agora.toISOString().slice(0, 10)}`, {
        method: "PATCH", body: JSON.stringify({ status: "expirado" }) });
      const lojas = await db(`tenants?select=id,company_name,feirao_envio,feirao_por_dia&cobranca_nova=eq.true${tenant ? `&id=eq.${tenant}` : "&feirao_envio=neq.off"}`);
      const saida: unknown[] = [];
      for (const l of lojas || []) {
        const modo = simular ? "espelho" : l.feirao_envio;
        if (modo === "off") continue;
        // Ja mandou hoje? (o lote pode rodar mais de uma vez no dia)
        const inicio = new Date(agora.toISOString().slice(0, 10) + "T04:00:00Z").toISOString();
        const hoje = await db(`cobranca_acordos?tenant_id=eq.${l.id}&ofertado_em=gte.${inicio}&select=id`);
        const faltam = Math.max(0, Number(l.feirao_por_dia || 20) - (modo === "enviar" ? (hoje?.length || 0) : 0));
        // Quem parou na escolha vem primeiro: esta mais perto de pagar.
        const parados = modo === "enviar" ? await mandarParados(l.id, 25, true).catch((e) => ({ erro: String(e) })) : null;
        const cand = faltam ? await db("rpc/cobranca_feirao_candidatos", { method: "POST", body: JSON.stringify({ p_tenant: l.id, p_limite: faltam }) }) : [];
        const resultados: unknown[] = [];
        for (const c of cand || []) {
          if (modo === "enviar") {
            const r = await ofertar(l.id, c.customer_id, true, c.grupo);
            resultados.push({ cliente: c.nome, grupo: c.grupo, ...r });
            await new Promise((ok) => setTimeout(ok, 500 + Math.random() * 1000)); // espaco entre envios
          } else {
            resultados.push({ cliente: c.nome, grupo: c.grupo, divida: c.original, vista: c.vista, dias: c.dias_max });
          }
        }
        // 17/12/2026 (Carlos): ULTIMO AVISO automatico na ultima semana de cada feirao mensal (jan-jun/2027): quem LEU a
        // oferta e nao respondeu recebe a mesma oferta de novo, uma vez (obs='lembrete_feirao'). Ate 25 por dia por loja (o envio do dia cabe no tempo da funcao).
        const avisos: unknown[] = [];
        if (modo === "enviar" && camp?.mensal) {
          const faltamDias = Math.round((new Date(camp.fim + "T00:00:00Z").getTime() - new Date(agora.toISOString().slice(0, 10) + "T00:00:00Z").getTime()) / 86400e3);
          if (faltamDias >= 0 && faltamDias <= 6) {
            for (const ac of await candidatosLembrete(l.id, 25)) {
              avisos.push(await lembrar(l.id, ac, true));
              await new Promise((ok) => setTimeout(ok, 500 + Math.random() * 700));
            }
          }
        }
        saida.push({ loja: l.company_name, modo, ja_enviadas_hoje: hoje?.length || 0, nesta_rodada: resultados.length, resultados,
          ultimo_aviso: avisos.length, avisos, parados });
      }
      return json({ ok: true, lojas: saida });
    }

    if (acao === "parados") {
      if (!tenant) return json({ error: "informe tenant" }, 400);
      const simular = u.searchParams.get("simular") === "1";
      if (!simular && !(await campanhaHoje())) return json({ ok: true, feirao_acabou: true });
      return json({ ok: true, simular, ...(await mandarParados(tenant, Math.min(50, Number(u.searchParams.get("limite") || 25)), !simular)) });
    }

    if (acao === "lembrete") {
      if (!tenant) return json({ error: "informe tenant" }, 400);
      const simular = u.searchParams.get("simular") === "1";
      const limite = Math.min(200, Number(u.searchParams.get("limite") || 50));
      const hojeManaus = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
      if (!simular && !(await campanhaHoje())) return json({ ok: true, feirao_acabou: true });
      const cand = await candidatosLembrete(tenant, simular ? 2000 : limite);
      const resultados: unknown[] = [];
      for (const ac of cand) {
        resultados.push(await lembrar(tenant, ac, !simular));
        if (!simular) await new Promise((ok) => setTimeout(ok, 500 + Math.random() * 700));
      }
      const enviados = resultados.filter((x: any) => x.ok).length;
      return json({ ok: true, simular, candidatos: cand.length, enviados, resultados });
    }

    if (acao === "reoferta") {
      if (!tenant) return json({ error: "informe tenant" }, 400);
      const simular = u.searchParams.get("simular") === "1";
      const limite = Math.min(200, Number(u.searchParams.get("limite") || 50));
      const hojeManaus = new Date(Date.now() - 4 * 3600e3).toISOString().slice(0, 10);
      if (!simular && !(await campanhaHoje())) return json({ ok: true, feirao_acabou: true });
      const cand = await candidatosReoferta(tenant, limite);
      const resultados: unknown[] = [];
      for (const ac of cand) {
        resultados.push(await reofertar(tenant, ac, !simular));
        if (!simular) await new Promise((ok) => setTimeout(ok, 500 + Math.random() * 700));
      }
      return json({ ok: true, simular, candidatos: cand.length, enviados: resultados.filter((x: any) => x.ok).length, resultados });
    }

    const customer = u.searchParams.get("customer") || "";
    if (!tenant || !customer) return json({ error: "informe tenant e customer" }, 400);
    if (acao === "simular") return json(await ofertar(tenant, customer, false));
    if (acao === "ofertar") { const r = await ofertar(tenant, customer, true); return json(r, r.erro ? 400 : 200); }
    return json({ error: "acao invalida" }, 400);
  } catch (e) {
    return json({ ok: false, erro: String(e) }, 500);
  }
});
