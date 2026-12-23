import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import QRCode from "npm:qrcode@1.5.4";

const SUPABASE_URL = "https://fkwamdnstrbvgheosalz.supabase.co";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";

// ---------- EVOLUTION / BAILEYS (canal nao-oficial, mais barato) ----------
const EVOLUTION_BASE_URL = Deno.env.get("EVOLUTION_BASE_URL") || "https://evolution.visionproerp.com.br";
const EVOLUTION_API_KEY = Deno.env.get("EVOLUTION_API_KEY") || "";

// ---------- META CLOUD API (canal oficial, premium) ----------
const META_GRAPH_VERSION = Deno.env.get("META_GRAPH_VERSION") || "v21.0";
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

// Token de acesso da Meta Cloud API. MORA SÓ AQUI, como secret do backend —
// nunca em store_settings nem em nenhuma tela de tenant (mesmo motivo
// explicado em whatsapp-manage/index.ts: e o MESMO token pra todos os
// tenants no canal Meta, entao deixa-lo numa tabela visivel por tenant seria
// um vazamento entre inquilinos).
const META_WHATSAPP_TOKEN = Deno.env.get("META_WHATSAPP_TOKEN") || "";

// Nomes dos modelos (templates) cadastrados no WhatsApp Manager da Meta.
// IMPORTANTE: trocar pelos nomes EXATOS que ficaram registrados depois da
// aprovacao, se forem diferentes dos sugeridos em modelos_whatsapp_meta.md.
const TEMPLATE_ANIVERSARIO = "aniversario";
const TEMPLATE_VENCIMENTO_PROXIMO = "vencimento_proximo";
const TEMPLATE_VENCIMENTO_HOJE = "vencimento_hoje";
const TEMPLATE_VENCIMENTO_ATRASO5 = "vencimento_atraso5";
const TEMPLATE_POS_VENDA = "pos_venda";
const TEMPLATE_ADAPTACAO_LENTE = "adaptacao_lente";
const TEMPLATE_COBRANCA_ATRASO = "cobranca_atraso";
const TEMPLATE_AVISO_NEGATIVACAO = "aviso_negativacao";
const TEMPLATE_NEGOCIACAO_DEBITO_ANTIGO = "negociacao_debito_antigo";
// Lembrete anual de exame de vista (Consultas C5, 26/10/2026). Modelo MARKETING criado via meta-modelos-pix?acao=criar_retorno.
const TEMPLATE_RETORNO_EXAME = "retorno_exame";
// 16/12/2026: aviso de oculos prontos (modelo UTILITY, criado por meta-modelos-pix ?acao=criar_pronto).
const TEMPLATE_PEDIDO_PRONTO = "pedido_pronto";
const META_WABA_ID = Deno.env.get("META_WABA_ID") || "2124840844909179";

// O lembrete de retorno so roda no canal Meta depois que a Meta APROVAR o modelo - antes disso cada tentativa falharia
// e gastaria a cota diaria da loja (atrasando as cobrancas). Consulta uma vez por execucao.
let statusModeloRetorno: string | null = null;
// Situacao de outros modelos na Meta (consultada uma vez por execucao).
const statusModelos: Record<string, string> = {};
async function modeloAprovado(nome: string, token: string): Promise<boolean> {
  if (!(nome in statusModelos)) {
    try {
      const r = await fetch(`${META_GRAPH_BASE}/${META_WABA_ID}/message_templates?name=${nome}&fields=name,status&access_token=${token}`);
      const d = await r.json().catch(() => ({}));
      statusModelos[nome] = String((d?.data || []).find((t: any) => t.name === nome)?.status || "AUSENTE");
    } catch { statusModelos[nome] = "ERRO"; }
  }
  return statusModelos[nome] === "APPROVED";
}
async function modeloRetornoAprovado(token: string): Promise<boolean> {
  if (statusModeloRetorno === null) {
    try {
      const r = await fetch(`${META_GRAPH_BASE}/${META_WABA_ID}/message_templates?name=${TEMPLATE_RETORNO_EXAME}&fields=name,status&access_token=${token}`);
      const d = await r.json().catch(() => ({}));
      statusModeloRetorno = String((d?.data || []).find((t: any) => t.name === TEMPLATE_RETORNO_EXAME)?.status || "AUSENTE");
    } catch { statusModeloRetorno = "ERRO"; }
  }
  return statusModeloRetorno === "APPROVED";
}

// ---------- Dois canais, um tipo comum ----------
// Qual canal cada otica usa fica em tenants.whatsapp_canal ('evolution' ou
// 'meta'), controlado so pelo Carlos (master do sistema). Ver migration
// whatsapp_canal.sql.
type CanalInfo =
  | { canal: "evolution"; instance: string }
  | { canal: "meta"; phoneId: string; token: string };

// Limite total por execucao, somando TODOS os tenants (dos dois canais)
// juntos - protege contra o timeout de 150s do Supabase.
const LIMITE_GLOBAL_POR_EXECUCAO = 8;

// Limite por tenant, DENTRO de cada execucao - impede que um tenant com fila
// grande consuma sozinho toda a cota global.
const LIMITE_POR_TENANT_POR_EXECUCAO = 3;

// Limite total por DIA, por tenant, somando todas as execucoes do cron (a
// cada 15 min, ate 96x por dia). No canal Evolution isso tambem protege
// contra bloqueio (WhatsApp identificando o numero como automatizado); no
// canal Meta o risco de bloqueio nao existe, mas o limite continua valendo
// para controlar custo e nao incomodar cliente com volume alto num so dia.
const LIMITE_DIARIO_POR_TENANT = 30;

// O delay entre mensagens e a principal protecao anti-bloqueio do canal
// Evolution/Baileys — no canal Meta oficial esse risco nao existe, entao o
// delay pode ser bem mais curto (so para nao disparar tudo de uma vez).
function delayAleatorio(canal: "evolution" | "meta"): Promise<void> {
  const [minMs, maxMs] = canal === "meta" ? [2000, 4000] : [5000, 10000];
  const ms = minMs + Math.random() * (maxMs - minMs);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendWhatsAppMessageEvolution(instanceName: string, phone: string, text: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const cleanPhone = phone.replace(/\D/g, "");
    const number = cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`;

    const res = await fetch(`${EVOLUTION_BASE_URL}/message/sendText/${instanceName}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: EVOLUTION_API_KEY },
      body: JSON.stringify({ number, text }),
    });

    if (!res.ok) {
      const body = await res.text();
      return { ok: false, error: `HTTP ${res.status}: ${body}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

// Confere se o WhatsApp da loja esta conectado no Evolution (QR Code lido e
// celular online). Loja desconectada e pulada nesta rodada, em vez de gerar
// erro em cada mensagem da fila.
async function evolutionConectado(instanceName: string): Promise<boolean> {
  try {
    const res = await fetch(`${EVOLUTION_BASE_URL}/instance/connectionState/${instanceName}`, {
      headers: { apikey: EVOLUTION_API_KEY },
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => ({}));
    return (data?.instance?.state || data?.state) === "open";
  } catch {
    return false;
  }
}

// Manda uma mensagem de MODELO (template) pela Meta Cloud API. Diferente do
// Evolution/Baileys, a Meta NAO deixa mandar texto livre quando e a loja que
// inicia a conversa — so mensagens de template pre-aprovadas. "params"
// preenche {{1}}, {{2}}, {{3}}... do corpo do modelo, NA ORDEM em que
// aparecem no texto aprovado.
async function sendWhatsAppTemplateMeta(
  phoneId: string,
  metaToken: string,
  phone: string,
  templateName: string,
  params: string[]
): Promise<{ ok: boolean; error?: string }> {
  try {
    const cleanPhone = phone.replace(/\D/g, "");
    const to = cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`;

    const res = await fetch(`${META_GRAPH_BASE}/${phoneId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${metaToken}` },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: templateName,
          language: { code: "pt_BR" },
          components: [{ type: "body", parameters: params.map((p) => ({ type: "text", text: p })) }],
        },
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error?.message || `HTTP ${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

// Ponto unico de envio: recebe o canal ja resolvido para este tenant e as
// duas versoes da mensagem (texto livre para Evolution, nome+parametros do
// modelo para Meta) e manda pelo canal certo.
async function enviarMensagem(
  canalInfo: CanalInfo,
  telefone: string,
  opts: { texto: string; templateName: string; templateParams: string[]; pix?: PixCobranca }
): Promise<{ ok: boolean; error?: string }> {
  if (canalInfo.canal === "meta") {
    // Canal oficial: se a cobranca tem Pix, tenta o modelo "<nome>_pix" (imagem
    // do QR Code + botao de copiar o codigo). Se esse modelo ainda nao foi
    // aprovado pela Meta, ou der qualquer erro, cai no modelo de texto de sempre.
    if (opts.pix && opts.pix.chave && opts.pix.valor > 0) {
      const rPix = await sendWhatsAppTemplatePixMeta(
        canalInfo.phoneId, canalInfo.token, telefone, opts.templateName + "_pix", opts.templateParams, opts.pix
      );
      if (rPix.ok) return rPix;
      console.error(`modelo ${opts.templateName}_pix falhou, usando o modelo sem Pix:`, rPix.error);
    }
    return sendWhatsAppTemplateMeta(canalInfo.phoneId, canalInfo.token, telefone, opts.templateName, opts.templateParams);
  }
  if (opts.pix && opts.pix.chave && opts.pix.valor > 0) {
    return sendCobrancaComPixEvolution(canalInfo.instance, telefone, opts.texto, opts.pix);
  }
  return sendWhatsAppMessageEvolution(canalInfo.instance, telefone, opts.texto);
}

// ---------- PIX NA COBRANCA (mesmo QR Code do carne) ----------
// Dados para montar o Pix "copia e cola" da parcela: chave e nome da loja
// (store_settings.pix_key / name) + valor da parcela.
type PixCobranca = { chave: string; nome: string; valor: number };

// Mesmo payload Pix estatico (BR Code/EMV) do carne - copia fiel de pixEMV em
// src/utils/pix.ts, para o QR da mensagem ser identico ao impresso.
function pixEMV(chave: string, valor: number, nome: string): string {
  const f = (id: string, vv: string) => id + String(vv.length).padStart(2, "0") + vv;
  const mai = f("00", "BR.GOV.BCB.PIX") + f("01", chave);
  const amt = valor > 0 ? valor.toFixed(2) : "";
  const p =
    f("00", "01") +
    f("26", mai) +
    f("52", "0000") +
    f("53", "986") +
    (amt ? f("54", amt) : "") +
    f("58", "BR") +
    f("59", nome.substring(0, 25).replace(/[^A-Za-z0-9 ]/g, "")) +
    f("60", "SAO PAULO") +
    f("62", f("05", "***")) +
    "6304";
  let crc = 0xffff;
  for (let i = 0; i < p.length; i++) {
    crc ^= p.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
  }
  return p + (crc & 0xffff).toString(16).toUpperCase().padStart(4, "0");
}

// QR Code do Pix em PNG (base64, sem o prefixo data:), gerado aqui mesmo -
// o codigo do Pix do cliente nao passa por nenhum servico de terceiros.
async function qrCodePngBase64(texto: string): Promise<string> {
  const dataUrl: string = await QRCode.toDataURL(texto, { errorCorrectionLevel: "M", margin: 2, width: 480 });
  return dataUrl.replace(/^data:image\/png;base64,/, "");
}

// Tipo da chave Pix, exigido pela Meta no botao "Copy Pix code".
function tipoChavePix(chave: string): string {
  const c = chave.trim();
  if (c.includes("@")) return "EMAIL";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c)) return "EVP";
  if (c.startsWith("+")) return "PHONE";
  const d = c.replace(/\D/g, "");
  if (d.length === 14) return "CNPJ";
  if (d.length === 11) {
    // CPF valido (digitos verificadores) -> CPF; senao, celular com DDD.
    const dv = (n: number) => {
      let soma = 0;
      for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
      const r = (soma * 10) % 11;
      return r === 10 ? 0 : r;
    };
    return dv(9) === Number(d[9]) && dv(10) === Number(d[10]) ? "CPF" : "PHONE";
  }
  return "EVP";
}

// Cobranca pelo canal oficial (Meta) com Pix: sobe a imagem do QR Code para a
// Meta e manda o modelo "<nome>_pix" com a imagem no cabecalho e o botao
// "Copy Pix code" (order_details / pix_dynamic_code) com o codigo copia e cola.
async function sendWhatsAppTemplatePixMeta(
  phoneId: string,
  metaToken: string,
  phone: string,
  templateName: string,
  params: string[],
  pix: PixCobranca
): Promise<{ ok: boolean; error?: string }> {
  try {
    const cleanPhone = phone.replace(/\D/g, "");
    const to = cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`;
    const codigo = pixEMV(pix.chave, pix.valor, pix.nome);
    const centavos = Math.round(pix.valor * 100);

    const png = Uint8Array.from(atob(await qrCodePngBase64(codigo)), (c) => c.charCodeAt(0));
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", "image/png");
    form.append("file", new Blob([png], { type: "image/png" }), "pix.png");
    const up = await fetch(`${META_GRAPH_BASE}/${phoneId}/media`, {
      method: "POST",
      headers: { Authorization: `Bearer ${metaToken}` },
      body: form,
    });
    const upData = await up.json().catch(() => ({}));
    if (!up.ok || !upData?.id) return { ok: false, error: "upload da imagem: " + (upData?.error?.message || `HTTP ${up.status}`) };

    const tipo = tipoChavePix(pix.chave);
    const chave = tipo === "PHONE" && !pix.chave.trim().startsWith("+")
      ? "+55" + pix.chave.replace(/\D/g, "")
      : (tipo === "CPF" || tipo === "CNPJ" ? pix.chave.replace(/\D/g, "") : pix.chave.trim());
    const valorObj = { value: centavos, offset: 100 };
    const res = await fetch(`${META_GRAPH_BASE}/${phoneId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${metaToken}` },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: templateName,
          language: { code: "pt_BR" },
          components: [
            { type: "header", parameters: [{ type: "image", image: { id: upData.id } }] },
            { type: "body", parameters: params.map((x) => ({ type: "text", text: x })) },
            {
              type: "button",
              sub_type: "order_details",
              index: 0,
              parameters: [{
                type: "action",
                action: {
                  order_details: {
                    reference_id: `parc-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
                    type: "digital-goods",
                    payment_type: "br",
                    payment_settings: [{
                      type: "pix_dynamic_code",
                      pix_dynamic_code: { code: codigo, merchant_name: pix.nome.substring(0, 25) || "Loja", key: chave, key_type: tipo },
                    }],
                    currency: "BRL",
                    total_amount: valorObj,
                    order: {
                      status: "pending",
                      tax: { value: 0, offset: 100, description: "Sem acrescimos" },
                      items: [{ retailer_id: "parcela", name: "Parcela do crediario", amount: valorObj, quantity: 1 }],
                      subtotal: valorObj,
                    },
                  },
                },
              }],
            },
          ],
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error?.message + (data?.error?.error_data?.details ? " - " + data.error.error_data.details : "") || `HTTP ${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

// Cobranca pelo Evolution com Pix: 1) imagem do QR Code com o texto da
// cobranca na legenda; 2) o codigo "copia e cola" sozinho numa segunda
// mensagem (assim o cliente copia so o codigo). Se a imagem falhar por
// qualquer motivo, a cobranca segue como texto simples, como era antes.
async function sendCobrancaComPixEvolution(
  instanceName: string,
  phone: string,
  texto: string,
  pix: PixCobranca
): Promise<{ ok: boolean; error?: string }> {
  try {
    const cleanPhone = phone.replace(/\D/g, "");
    const number = cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`;
    const codigo = pixEMV(pix.chave, pix.valor, pix.nome);
    const media = await qrCodePngBase64(codigo);
    const caption = `${texto}\n\n💠 Para pagar por Pix: aponte a câmera para o QR Code acima ou copie o código da próxima mensagem.`;

    // Limite de 25s: quando o WhatsApp falha ao receber a imagem, o Evolution
    // fica ~60s tentando; nao deixamos o robo preso nisso (cai no texto simples).
    const res = await fetch(`${EVOLUTION_BASE_URL}/message/sendMedia/${instanceName}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: EVOLUTION_API_KEY },
      body: JSON.stringify({ number, mediatype: "image", mimetype: "image/png", fileName: "pix.png", caption, media }),
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) {
      console.error("sendMedia (Pix) falhou, enviando so o texto:", res.status, (await res.text()).slice(0, 300));
      return sendWhatsAppMessageEvolution(instanceName, phone, texto);
    }
    await new Promise((r) => setTimeout(r, 1500));
    const r2 = await sendWhatsAppMessageEvolution(instanceName, phone, codigo);
    if (!r2.ok) console.error("codigo Pix copia e cola nao enviado:", r2.error);
    return { ok: true };
  } catch (err) {
    console.error("cobranca com Pix falhou, enviando so o texto:", String(err));
    return sendWhatsAppMessageEvolution(instanceName, phone, texto);
  }
}

async function supabaseFetch(path: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_KEY}` },
  });
  return res.json();
}

// Busca linhas por lista de ids em lotes de 100 (uma lista grande no "in.(...)" estoura o tamanho do endereco).
async function buscarPorIds(tabela: string, ids: string[], campos: string): Promise<any[]> {
  const todos: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await supabaseFetch(`${tabela}?id=in.(${ids.slice(i, i + 100).join(",")})&select=${campos}`);
    if (Array.isArray(rows)) todos.push(...rows);
  }
  return todos;
}

async function supabaseRpc(fnName: string, args: Record<string, unknown>) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fnName}`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  return res.json();
}

// Registro do envio. E ele que impede o robo de mandar de novo a mesma mensagem (jaEnviado/podeReenviar).
// 03/11/2026: antes o registro podia falhar calado (tipo fora da lista permitida na tabela, ou a mesma
// parcela/cliente ja registrado) e o cliente recebia a mesma mensagem a cada 15 min - um cliente da Otica
// Solar recebeu 131 cobrancas. Agora: atualiza a linha que ja existe (a cobranca de atraso a cada 7 dias passa
// a contar do ultimo envio) e, se o registro falhar, PARA a execucao em vez de seguir mandando.
async function logTrigger(tenantId: string, triggerType: string, referenceId: string, customerId: string | null, phone: string, success: boolean, errorMessage?: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/whatsapp_triggers_log?on_conflict=tenant_id,trigger_type,reference_id`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      tenant_id: tenantId,
      trigger_type: triggerType,
      reference_id: referenceId,
      customer_id: customerId,
      phone,
      success,
      error_message: errorMessage || null,
      sent_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) {
    throw new Error(`registro do envio falhou (${triggerType} ${referenceId}): HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
}

async function jaEnviado(tenantId: string, triggerType: string, referenceId: string): Promise<boolean> {
  const rows = await supabaseFetch(
    `whatsapp_triggers_log?tenant_id=eq.${tenantId}&trigger_type=eq.${triggerType}&reference_id=eq.${encodeURIComponent(referenceId)}&success=eq.true&select=id&limit=1`
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function podeReenviar(tenantId: string, triggerType: string, referenceId: string, intervaloDias: number): Promise<boolean> {
  const rows = await supabaseFetch(
    `whatsapp_triggers_log?tenant_id=eq.${tenantId}&trigger_type=eq.${triggerType}&reference_id=eq.${encodeURIComponent(referenceId)}&success=eq.true&select=sent_at&order=sent_at.desc&limit=1`
  );
  if (!Array.isArray(rows) || rows.length === 0) return true;
  const ultimoEnvio = new Date(rows[0].sent_at).getTime();
  const diasPassados = (Date.now() - ultimoEnvio) / 86400000;
  return diasPassados >= intervaloDias;
}

// Envios de hoje da loja: o total (limite diario) e os clientes que ja receberam alguma mensagem hoje
// (03/11/2026: no maximo UMA mensagem automatica por cliente por dia, somando todos os tipos).
async function enviosHojeDoTenant(tenantId: string, inicioHojeIso: string): Promise<{ total: number; clientes: Set<string> }> {
  const rows = await supabaseFetch(
    `whatsapp_triggers_log?tenant_id=eq.${tenantId}&sent_at=gte.${inicioHojeIso}&select=customer_id,success`
  );
  const lista = Array.isArray(rows) ? rows : [];
  return {
    total: lista.filter((r: any) => r.success).length,
    clientes: new Set(lista.map((r: any) => r.customer_id).filter(Boolean)),
  };
}

// Ultimo envio com sucesso de um tipo para um CLIENTE (qualquer parcela dele). Usado na cobranca de atraso, que
// passou a ser uma mensagem por cliente (antes era uma por parcela e o registro era por parcela).
async function diasDesdeUltimoEnvioCliente(tenantId: string, triggerType: string, customerId: string): Promise<number> {
  const rows = await supabaseFetch(
    `whatsapp_triggers_log?tenant_id=eq.${tenantId}&trigger_type=eq.${triggerType}&customer_id=eq.${customerId}&success=eq.true&select=sent_at&order=sent_at.desc&limit=1`
  );
  if (!Array.isArray(rows) || rows.length === 0) return Infinity;
  return (Date.now() - new Date(rows[0].sent_at).getTime()) / 86400000;
}

function fmtData(d: string) {
  return new Date(d + "T00:00:00").toLocaleDateString("pt-BR");
}

serve(async (req) => {
  const secret = req.headers.get("x-cron-secret");
  if (secret !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }

  // Teste do canal oficial: ?teste_meta_pix=<numero>&tenant=<id> manda UMA cobranca
  // de exemplo (R$ 1,00) com o modelo vencimento_hoje_pix para o numero dado.
  const numTeste = new URL(req.url).searchParams.get("teste_meta_pix");
  if (numTeste) {
    const tid = new URL(req.url).searchParams.get("tenant") || "";
    const ss = await supabaseFetch(`store_settings?tenant_id=eq.${tid}&select=wa_phone_id,pix_key,name`);
    const st = Array.isArray(ss) ? ss[0] : null;
    if (!st?.wa_phone_id || !st?.pix_key) return new Response(JSON.stringify({ ok: false, error: "loja sem phone id ou sem chave Pix" }), { status: 400 });
    const r = await sendWhatsAppTemplatePixMeta(st.wa_phone_id, META_WHATSAPP_TOKEN, numTeste, TEMPLATE_VENCIMENTO_HOJE + "_pix",
      ["Carlos (teste)", "R$ 1,00", st.name || "Loja", new Date().toLocaleDateString("pt-BR")],
      { chave: String(st.pix_key).trim(), nome: st.name || "Loja", valor: 1 });
    return new Response(JSON.stringify(r), { headers: { "Content-Type": "application/json" } });
  }

  // Teste do canal Evolution: ?teste_evo_pix=<numero>&tenant=<id> manda UMA cobranca
  // de exemplo (R$ 1,00) com QR Code + copia e cola pelo WhatsApp conectado da loja.
  const numEvo = new URL(req.url).searchParams.get("teste_evo_pix");
  if (numEvo) {
    const tid = new URL(req.url).searchParams.get("tenant") || "";
    const tn = await supabaseFetch(`tenants?id=eq.${tid}&select=whatsapp_instance_name,company_name`);
    const ss = await supabaseFetch(`store_settings?tenant_id=eq.${tid}&select=pix_key,name`);
    const t0 = Array.isArray(tn) ? tn[0] : null;
    const st = Array.isArray(ss) ? ss[0] : null;
    if (!t0?.whatsapp_instance_name || !st?.pix_key) return new Response(JSON.stringify({ ok: false, error: "loja sem instancia ou sem chave Pix" }), { status: 400 });
    const conectado = await evolutionConectado(t0.whatsapp_instance_name);
    const r = conectado
      ? await sendCobrancaComPixEvolution(t0.whatsapp_instance_name, numEvo,
          `Olá, Carlos (teste)! Sua parcela de R$ 1,00 do crediário na ${st.name || t0.company_name} vence hoje. Esta é uma mensagem de TESTE do sistema.`,
          { chave: String(st.pix_key).trim(), nome: st.name || t0.company_name || "Loja", valor: 1 })
      : { ok: false, error: "WhatsApp da loja desconectado no Evolution" };
    return new Response(JSON.stringify({ conectado, ...r }), { headers: { "Content-Type": "application/json" } });
  }

  // Teste do lembrete de retorno: ?teste_retorno=<customer_id>&tenant=<id> manda UMA mensagem para esse cliente,
  // com a data do ultimo exame dele (sem olhar a janela de 1 ano).
  const cliTeste = new URL(req.url).searchParams.get("teste_retorno");
  if (cliTeste) {
    const tid = new URL(req.url).searchParams.get("tenant") || "";
    const tn = await supabaseFetch(`tenants?id=eq.${tid}&select=company_name,whatsapp_canal,whatsapp_instance_name`);
    const ss = await supabaseFetch(`store_settings?tenant_id=eq.${tid}&select=wa_phone_id`);
    const cl = await supabaseFetch(`customers?id=eq.${cliTeste}&tenant_id=eq.${tid}&select=name,whatsapp,phone`);
    const ex = await supabaseFetch(`consultations?customer_id=eq.${cliTeste}&tenant_id=eq.${tid}&status=neq.cancelada&select=date&order=date.desc&limit=1`);
    const t0 = tn?.[0], c0 = cl?.[0];
    if (!t0 || !c0) return new Response(JSON.stringify({ ok: false, error: "loja ou cliente nao encontrado" }), { status: 400 });
    const canal: CanalInfo | null = t0.whatsapp_canal === "meta"
      ? (ss?.[0]?.wa_phone_id ? { canal: "meta", phoneId: ss[0].wa_phone_id, token: META_WHATSAPP_TOKEN } : null)
      : (t0.whatsapp_instance_name ? { canal: "evolution", instance: t0.whatsapp_instance_name } : null);
    if (!canal) return new Response(JSON.stringify({ ok: false, error: "loja sem canal" }), { status: 400 });
    const aprovado = canal.canal === "meta" ? await modeloRetornoAprovado(canal.token) : true;
    if (!aprovado) return new Response(JSON.stringify({ ok: false, error: "modelo retorno_exame ainda nao aprovado", status_modelo: statusModeloRetorno }), { status: 400 });
    const nome = String(c0.name || "").split(" ")[0] || "cliente";
    const dataFmt = ex?.[0]?.date ? fmtData(ex[0].date) : "-";
    const loja0 = t0.company_name || "sua ótica";
    const r = await enviarMensagem(canal, c0.whatsapp || c0.phone, {
      texto: `Olá, ${nome}! Aqui é da ${loja0}. Seu último exame de vista conosco foi em ${dataFmt} e já faz 1 ano. Para cuidar bem da sua visão, o ideal é refazer o exame todo ano. Quer agendar? É só responder esta mensagem.`,
      templateName: TEMPLATE_RETORNO_EXAME, templateParams: [nome, loja0, dataFmt],
    });
    return new Response(JSON.stringify({ ...r, status_modelo: statusModeloRetorno }), { headers: { "Content-Type": "application/json" } });
  }

  // Teste rapido (nao envia nada): gera o Pix e o QR Code de exemplo.
  if (new URL(req.url).searchParams.get("teste_qr") === "1") {
    const codigo = pixEMV("00000000000", 1.23, "Loja Teste");
    const png = await qrCodePngBase64(codigo);
    return new Response(JSON.stringify({ ok: true, codigo, png_base64_tamanho: png.length, png_inicio: png.slice(0, 12) }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // Achado 1 da auditoria: este servidor roda em UTC, entao "new Date()"
  // direto adianta a data (e, perto da virada do ano, ate o ano) a partir de
  // ~20h no horario de Manaus (UTC-4, sem horario de verao desde 2019) — o
  // que fazia esta function selecionar a parcela ERRADA pra avisar "vence
  // hoje"/"5 dias antes"/"atrasada" nesse intervalo da noite. Ajustamos pelo
  // offset ANTES de formatar qualquer data, e usamos os getters UTC (que
  // passam a refletir o relogio de Manaus) daqui pra baixo.
  const MANAUS_OFFSET_MS = 4 * 60 * 60 * 1000;
  const hoje = new Date(Date.now() - MANAUS_OFFSET_MS);
  const hojeStr = hoje.toISOString().split("T")[0];

  // 23/12/2026 (pedido da Larissa): as mensagens automaticas so comecam as 10:30 de Manaus, para a loja ter tempo
  // de dar baixa nos pagamentos da manha. O agendamento continua a cada 15 min desde as 8h (o vigia-cobranca confere
  // se a rotina roda); antes desse horario ela so responde "cedo" e nao envia nada.
  const INICIO_ENVIOS_MIN = 10 * 60 + 30;
  if (hoje.getUTCHours() * 60 + hoje.getUTCMinutes() < INICIO_ENVIOS_MIN) {
    return new Response(JSON.stringify({ ok: true, cedo: true, inicio: "10:30", enviados_total: 0 }), {
      headers: { "Content-Type": "application/json" },
    });
  }
  // Lembrete ANTES do vencimento: 1 dia antes (era 5; mudado em 01/10/2026 a
  // pedido das lojas - 5 dias antes soava insistente). Vale para os dois canais.
  const DIAS_ANTES_LEMBRETE = 1;
  const diaLembrete = new Date(Date.now() + DIAS_ANTES_LEMBRETE * 86400000 - MANAUS_OFFSET_MS).toISOString().split("T")[0];
  const menos5dias = new Date(Date.now() - 5 * 86400000 - MANAUS_OFFSET_MS).toISOString().split("T")[0];
  const menos7dias = new Date(Date.now() - 7 * 86400000 - MANAUS_OFFSET_MS).toISOString().split("T")[0];
  const menos15dias = new Date(Date.now() - 15 * 86400000 - MANAUS_OFFSET_MS).toISOString().split("T")[0];
  const menos30dias = new Date(Date.now() - 30 * 86400000 - MANAUS_OFFSET_MS).toISOString().split("T")[0];
  const menos365dias = new Date(Date.now() - 365 * 86400000 - MANAUS_OFFSET_MS).toISOString().split("T")[0];
  // 17/12/2026: parcela com mais de 5 anos fica no Arquivo do Crediario e nao recebe mais cobranca automatica.
  const menos5anos = new Date(Date.now() - 1825 * 86400000 - MANAUS_OFFSET_MS).toISOString().split("T")[0];
  // Janela do lembrete de retorno: exame entre 365 e 372 dias atras (pega dias em que o limite diario segurou o envio).
  const menos372dias = new Date(Date.now() - 372 * 86400000 - MANAUS_OFFSET_MS).toISOString().split("T")[0];
  const LIMITE_COBRANCA_POR_EXECUCAO = 50;
  const INTERVALO_COBRANCA_ATRASO_DIAS = 15;

  // Para debitos com mais de 1 ano, consolida tudo num unico aviso por
  // CLIENTE (nao por parcela), com o valor total (parcelas + juros). O tom
  // do aviso depende de o tenant ter cadastro ativo no SPC/Serasa (campo
  // tenants.spc_serasa_ativo): quem tem cadastro recebe uma notificacao
  // formal com prazo (exigencia legal — CDC / Sumula 359 STJ — de avisar
  // previamente antes de negativar); quem nao tem, recebe um convite a
  // negociar, sem ameacar uma negativacao que a loja nao teria como
  // executar de fato.
  const JUROS_DIA_ATRASO = 0.07; // deve ficar igual a JUROS_DIA em src/pages/crediario/crediarioTypes.ts
  const PRAZO_NEGATIVACAO_DIAS = 10;
  const resultado = {
    aniversario: 0,
    vencimento: 0,
    vencimento_dia: 0,
    vencimento_atraso5: 0,
    pos_venda: 0,
    adaptacao: 0,
    cobranca_atraso: 0,
    aviso_negativacao: 0,
    negociacao_debito_antigo: 0,
    retorno_exame: 0,
    pedido_pronto: 0,
    retorno_exame_modelo: null as string | null,
    erros: [] as string[],
    enviados_total: 0,
    limite_global_atingido: false,
    tenants_limitados: [] as string[],
    tenants_sem_credencial: [] as string[],
  };

  // Mesma formula usada no frontend (crediarioTypes.ts calcJuros): R$0,07 por
  // dia de atraso, a partir do vencimento. Mantida aqui separada (nao e
  // possivel importar do frontend dentro da Edge Function).
  function calcJurosServer(dueDateStr: string, hojeRef: Date): number {
    const venc = new Date(dueDateStr + "T00:00:00Z");
    const dias = Math.floor((hojeRef.getTime() - venc.getTime()) / 86400000);
    if (dias <= 0) return 0;
    return Math.round(dias * JUROS_DIA_ATRASO * 100) / 100;
  }

  let enviosNestaExecucao = 0;

  try {
    // Busca todos os tenants com o canal escolhido, mais o mapa de Phone IDs
    // (store_settings, usado so pelos tenants no canal 'meta' — o Token e
    // sempre o secret global META_WHATSAPP_TOKEN).
    const tenants = await supabaseFetch(`tenants?select=id,company_name,whatsapp_instance_name,spc_serasa_ativo,whatsapp_canal,whatsapp_auto_ativo,visual_novo`);
    const settingsRows = await supabaseFetch(`store_settings?select=tenant_id,wa_phone_id,pix_key,name`);
    const phoneIdPorTenant: Record<string, string> = {};
    // Chave Pix da loja (Configuracao > Dados da Loja), para mandar o QR Code
    // junto com as cobrancas de parcela - o mesmo do carne.
    const pixPorTenant: Record<string, { chave: string; nome: string }> = {};
    if (Array.isArray(settingsRows)) {
      for (const s of settingsRows) {
        if (s.wa_phone_id) phoneIdPorTenant[s.tenant_id] = s.wa_phone_id;
        if (s.pix_key && String(s.pix_key).trim()) {
          pixPorTenant[s.tenant_id] = { chave: String(s.pix_key).trim(), nome: s.name || "" };
        }
      }
    }

    for (const tenant of tenants) {
      if (enviosNestaExecucao >= LIMITE_GLOBAL_POR_EXECUCAO) {
        resultado.limite_global_atingido = true;
        break;
      }

      // So envia para lojas com o WhatsApp automatico LIGADO no Painel Admin
      // (tenants.whatsapp_auto_ativo, conforme o plano contratado: Meta ou
      // Evolution). Ter uma instancia Evolution configurada nao basta.
      if (!tenant.whatsapp_auto_ativo) continue;

      // Resolve o canal deste tenant. 'evolution' e o padrao (compatibilidade
      // com tenants existentes, coluna adicionada com DEFAULT 'evolution').
      let canalInfo: CanalInfo | null = null;
      if (tenant.whatsapp_canal === "meta") {
        const phoneId = phoneIdPorTenant[tenant.id];
        if (META_WHATSAPP_TOKEN && phoneId) {
          canalInfo = { canal: "meta", phoneId, token: META_WHATSAPP_TOKEN };
        }
      } else if (tenant.whatsapp_instance_name) {
        canalInfo = { canal: "evolution", instance: tenant.whatsapp_instance_name };
      }
      if (!canalInfo) {
        resultado.tenants_sem_credencial.push(tenant.id);
        continue;
      }
      if (canalInfo.canal === "evolution" && !(await evolutionConectado(canalInfo.instance))) {
        resultado.tenants_sem_credencial.push(tenant.id + ":evolution_desconectado");
        continue;
      }

      const loja = tenant.company_name || "sua ótica";
      const pixLoja = pixPorTenant[tenant.id]
        ? { chave: pixPorTenant[tenant.id].chave, nome: pixPorTenant[tenant.id].nome || loja }
        : null;

      // Checa o limite diario deste tenant ANTES de comecar a processar seus
      // gatilhos — protege mesmo quando o cron ja rodou varias vezes hoje.
      const inicioHoje = new Date(hojeStr + "T00:00:00-04:00");
      const enviosHoje = await enviosHojeDoTenant(tenant.id, inicioHoje.toISOString());
      const jaEnviouHoje = enviosHoje.total;
      const clientesComMensagemHoje = enviosHoje.clientes;
      // Cobranca nova (11/11/2026): cliente que respondeu "PAGUEI" fica sem mensagem automatica ate a loja
      // conferir (cobranca_respostas pendente). Entra no mesmo conjunto do "ja recebeu hoje", que todos os envios checam.
      const pausados = await supabaseFetch(`cobranca_respostas?tenant_id=eq.${tenant.id}&intencao=eq.paguei&status=eq.pendente&customer_id=not.is.null&select=customer_id`);
      if (Array.isArray(pausados)) pausados.forEach((p: any) => clientesComMensagemHoje.add(p.customer_id));
      // Acordo aceito esperando o Pix (vale 1 dia): tambem nao cobra.
      const emAcordo = await supabaseFetch(`cobranca_acordos?tenant_id=eq.${tenant.id}&status=eq.aguardando_pagamento&expira_em=gt.${new Date().toISOString()}&select=customer_id`);
      if (Array.isArray(emAcordo)) emAcordo.forEach((p: any) => clientesComMensagemHoje.add(p.customer_id));
      // 12/11/2026: numero sem WhatsApp (marcado no cadastro) - nao adianta tentar; volta sozinho quando o telefone e corrigido.
      const semWhats = await supabaseFetch(`customers?tenant_id=eq.${tenant.id}&telefone_sem_whatsapp_em=not.is.null&select=id`);
      if (Array.isArray(semWhats)) semWhats.forEach((c: any) => clientesComMensagemHoje.add(c.id));
      const recebeuHoje = (customerId: string | null | undefined) => !!customerId && clientesComMensagemHoje.has(customerId);
      if (jaEnviouHoje >= LIMITE_DIARIO_POR_TENANT) {
        if (!resultado.tenants_limitados.includes(tenant.id)) resultado.tenants_limitados.push(tenant.id + ":limite_diario");
        continue;
      }

      // Contador PRÓPRIO deste tenant, dentro desta execução.
      let enviosTenantAtual = 0;
      function podeEnviarMais(): boolean {
        if (enviosNestaExecucao >= LIMITE_GLOBAL_POR_EXECUCAO) {
          resultado.limite_global_atingido = true;
          return false;
        }
        if (enviosTenantAtual >= LIMITE_POR_TENANT_POR_EXECUCAO) {
          if (!resultado.tenants_limitados.includes(tenant.id)) resultado.tenants_limitados.push(tenant.id);
          return false;
        }
        if (jaEnviouHoje + enviosTenantAtual >= LIMITE_DIARIO_POR_TENANT) {
          if (!resultado.tenants_limitados.includes(tenant.id + ":limite_diario")) resultado.tenants_limitados.push(tenant.id + ":limite_diario");
          return false;
        }
        return true;
      }
      function registrarEnvio(customerId?: string | null) {
        if (customerId) clientesComMensagemHoje.add(customerId);
        enviosNestaExecucao++;
        enviosTenantAtual++;
        resultado.enviados_total++;
      }

      // ---------- 8) PEDIDO PRONTO (16/12/2026) ----------
      // Avisa o cliente quando a OS passa para "pronta" (service_orders.pronta_em, gravado por gatilho no banco).
      // So OS que ficaram prontas nos ultimos 3 dias (as antigas, de antes deste aviso existir, nao recebem).
      // Uma vez por OS. Vem antes das cobrancas e do retorno: e o aviso que o cliente mais quer receber.
      if (podeEnviarMais() && (canalInfo.canal !== "meta" || await modeloAprovado(TEMPLATE_PEDIDO_PRONTO, canalInfo.token))) {
        const desde = new Date(Date.now() - 3 * 86400000).toISOString();
        const prontas = await supabaseFetch(
          `service_orders?tenant_id=eq.${tenant.id}&status=eq.pronta&pronta_em=gte.${desde}&customer_id=not.is.null&select=id,os_number,customer_id,customer_name`
        );
        for (const os of (Array.isArray(prontas) ? prontas : [])) {
          if (!podeEnviarMais()) break;
          const cliente = await supabaseFetch(`customers?id=eq.${os.customer_id}&select=name,whatsapp,phone,whatsapp_opt_out`);
          if (cliente?.[0]?.whatsapp_opt_out) continue;
          const telefone = cliente?.[0]?.whatsapp || cliente?.[0]?.phone;
          if (!telefone) continue;
          const refId = String(os.id);
          if (recebeuHoje(os.customer_id)) continue;
          if (await jaEnviado(tenant.id, "pedido_pronto", refId)) continue;
          const nome = String(cliente?.[0]?.name || os.customer_name || "").split(" ")[0] || "cliente";
          const numero = String(os.os_number || "").padStart(6, "0");
          const texto = `Olá, ${nome}! Aqui é da ${loja}. Seus óculos (pedido nº ${numero}) estão prontos! Pode vir buscar quando quiser. Qualquer dúvida, é só responder esta mensagem.`;
          const r = await enviarMensagem(canalInfo, telefone, { texto, templateName: TEMPLATE_PEDIDO_PRONTO, templateParams: [nome, loja, numero] });
          await logTrigger(tenant.id, "pedido_pronto", refId, os.customer_id, telefone, r.ok, r.error);
          registrarEnvio(os.customer_id);
          if (r.ok) resultado.pedido_pronto++; else resultado.erros.push(`pedido_pronto ${os.id}: ${r.error}`);
          await delayAleatorio(canalInfo.canal);
        }
      }

      // ---------- 1) ANIVERSÁRIO ----------
      const aniversariantes = await supabaseRpc("customers_aniversariantes_hoje", { p_tenant_id: tenant.id });
      const optOutAniv = new Set<string>();
      if (Array.isArray(aniversariantes) && aniversariantes.length > 0) {
        const idsAniv = [...new Set(aniversariantes.map((c: any) => c.id))].join(",");
        const optOutRows = await supabaseFetch(`customers?id=in.(${idsAniv})&whatsapp_opt_out=eq.true&select=id`);
        if (Array.isArray(optOutRows)) optOutRows.forEach((r: any) => optOutAniv.add(r.id));
      }
      for (const c of aniversariantes) {
        if (!podeEnviarMais()) break;
        if (optOutAniv.has(c.id)) continue;
        const telefone = c.whatsapp || c.phone;
        if (!telefone) continue;
        const refId = `${c.id}:${hoje.getUTCFullYear()}`;
        if (recebeuHoje(c.id)) continue;
        if (await jaEnviado(tenant.id, "aniversario", refId)) continue;

        const texto = `Olá, ${c.name}! 🎉 A equipe da ${loja} deseja um feliz aniversário! Que seu dia seja repleto de alegria. Um abraço da nossa equipe!`;
        const r = await enviarMensagem(canalInfo, telefone, { texto, templateName: TEMPLATE_ANIVERSARIO, templateParams: [c.name, loja] });
        await logTrigger(tenant.id, "aniversario", refId, c.id, telefone, r.ok, r.error);
        registrarEnvio(c.id);
        if (r.ok) resultado.aniversario++; else resultado.erros.push(`aniversario ${c.id}: ${r.error}`);
        await delayAleatorio(canalInfo.canal);
      }

      // ---------- 2) VENCIMENTO DE PARCELA (1 dia antes) ----------
      if (podeEnviarMais()) {
        const parcelas = await supabaseFetch(
          `crediario_parcelas?tenant_id=eq.${tenant.id}&due_date=eq.${diaLembrete}&status=eq.pendente&select=id,crediario_id,due_date,amount`
        );
        if (Array.isArray(parcelas) && parcelas.length > 0) {
          const credIds = [...new Set(parcelas.map((p: any) => p.crediario_id))].join(",");
          const creditos = await supabaseFetch(`crediario?id=in.(${credIds})&select=id,customer_id,customer_name`);
          const credMap: Record<string, any> = {};
          for (const c of creditos) credMap[c.id] = c;

          const custIds = [...new Set(creditos.map((c: any) => c.customer_id).filter(Boolean))].join(",");
          const clientesMap: Record<string, any> = {};
          if (custIds) {
            const clientesCred = await supabaseFetch(`customers?id=in.(${custIds})&select=id,whatsapp,phone,whatsapp_opt_out`);
            for (const c of clientesCred) clientesMap[c.id] = c;
          }

          for (const p of parcelas) {
            if (!podeEnviarMais()) break;
            const cred = credMap[p.crediario_id];
            if (!cred) continue;
            const clienteInfo = clientesMap[cred.customer_id];
            if (clienteInfo?.whatsapp_opt_out) continue;
            const telefone = clienteInfo?.whatsapp || clienteInfo?.phone;
            if (!telefone) continue;
            const refId = String(p.id);
            if (recebeuHoje(cred.customer_id)) continue;
            if (await jaEnviado(tenant.id, "vencimento", refId)) continue;

            const valor = Number(p.amount || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
            const data = fmtData(p.due_date);
            const texto = `Olá, ${cred.customer_name}! Passando para lembrar: sua parcela de ${valor} do crediário na ${loja} vence em ${data}. Qualquer dúvida, é só chamar por aqui!`;
            const r = await enviarMensagem(canalInfo, telefone, {
              texto,
              templateName: TEMPLATE_VENCIMENTO_PROXIMO,
              templateParams: [cred.customer_name, valor, loja, data],
              pix: pixLoja ? { ...pixLoja, valor: Number(p.amount || 0) } : undefined,
            });
            await logTrigger(tenant.id, "vencimento", refId, cred.customer_id, telefone, r.ok, r.error);
            registrarEnvio(cred.customer_id);
            if (r.ok) resultado.vencimento++; else resultado.erros.push(`vencimento ${p.id}: ${r.error}`);
            await delayAleatorio(canalInfo.canal);
          }
        }
      }

      // ---------- 2b) VENCIMENTO NO DIA (dia do vencimento) ----------
      if (podeEnviarMais()) {
        const parcelasHoje = await supabaseFetch(
          `crediario_parcelas?tenant_id=eq.${tenant.id}&due_date=eq.${hojeStr}&status=eq.pendente&select=id,crediario_id,due_date,amount`
        );
        if (Array.isArray(parcelasHoje) && parcelasHoje.length > 0) {
          const credIdsH = [...new Set(parcelasHoje.map((p: any) => p.crediario_id))].join(",");
          const creditosH = await supabaseFetch(`crediario?id=in.(${credIdsH})&select=id,customer_id,customer_name`);
          const credMapH: Record<string, any> = {};
          for (const c of creditosH) credMapH[c.id] = c;

          const custIdsH = [...new Set(creditosH.map((c: any) => c.customer_id).filter(Boolean))].join(",");
          const clientesMapH: Record<string, any> = {};
          if (custIdsH) {
            const clientesCredH = await supabaseFetch(`customers?id=in.(${custIdsH})&select=id,whatsapp,phone,whatsapp_opt_out`);
            for (const c of clientesCredH) clientesMapH[c.id] = c;
          }

          for (const p of parcelasHoje) {
            if (!podeEnviarMais()) break;
            const cred = credMapH[p.crediario_id];
            if (!cred) continue;
            const clienteInfo = clientesMapH[cred.customer_id];
            if (clienteInfo?.whatsapp_opt_out) continue;
            const telefone = clienteInfo?.whatsapp || clienteInfo?.phone;
            if (!telefone) continue;
            const refId = String(p.id);
            if (recebeuHoje(cred.customer_id)) continue;
            if (await jaEnviado(tenant.id, "vencimento_dia", refId)) continue;

            const valor = Number(p.amount || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
            const data = fmtData(p.due_date);
            const texto = `Olá, ${cred.customer_name}! Sua parcela de ${valor} do crediário na ${loja} vence hoje (${data}). Qualquer dúvida, é só chamar por aqui!`;
            const r = await enviarMensagem(canalInfo, telefone, {
              texto,
              templateName: TEMPLATE_VENCIMENTO_HOJE,
              templateParams: [cred.customer_name, valor, loja, data],
              pix: pixLoja ? { ...pixLoja, valor: Number(p.amount || 0) } : undefined,
            });
            await logTrigger(tenant.id, "vencimento_dia", refId, cred.customer_id, telefone, r.ok, r.error);
            registrarEnvio(cred.customer_id);
            if (r.ok) resultado.vencimento_dia++; else resultado.erros.push(`vencimento_dia ${p.id}: ${r.error}`);
            await delayAleatorio(canalInfo.canal);
          }
        }
      }

      // ---------- 2c) VENCIMENTO + 5 DIAS (parcela venceu há 5 dias) ----------
      if (podeEnviarMais()) {
        const parcelas5d = await supabaseFetch(
          `crediario_parcelas?tenant_id=eq.${tenant.id}&due_date=eq.${menos5dias}&status=eq.pendente&select=id,crediario_id,due_date,amount`
        );
        if (Array.isArray(parcelas5d) && parcelas5d.length > 0) {
          const credIds5 = [...new Set(parcelas5d.map((p: any) => p.crediario_id))].join(",");
          const creditos5 = await supabaseFetch(`crediario?id=in.(${credIds5})&select=id,customer_id,customer_name`);
          const credMap5: Record<string, any> = {};
          for (const c of creditos5) credMap5[c.id] = c;

          const custIds5 = [...new Set(creditos5.map((c: any) => c.customer_id).filter(Boolean))].join(",");
          const clientesMap5: Record<string, any> = {};
          if (custIds5) {
            const clientesCred5 = await supabaseFetch(`customers?id=in.(${custIds5})&select=id,whatsapp,phone,whatsapp_opt_out`);
            for (const c of clientesCred5) clientesMap5[c.id] = c;
          }

          for (const p of parcelas5d) {
            if (!podeEnviarMais()) break;
            const cred = credMap5[p.crediario_id];
            if (!cred) continue;
            const clienteInfo = clientesMap5[cred.customer_id];
            if (clienteInfo?.whatsapp_opt_out) continue;
            const telefone = clienteInfo?.whatsapp || clienteInfo?.phone;
            if (!telefone) continue;
            const refId = String(p.id);
            if (recebeuHoje(cred.customer_id)) continue;
            if (await jaEnviado(tenant.id, "vencimento_atraso5", refId)) continue;

            const valor = Number(p.amount || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
            const data = fmtData(p.due_date);
            const texto = `Olá, ${cred.customer_name}. Notamos que sua parcela de ${valor} do crediário na ${loja}, com vencimento em ${data}, ainda está em aberto. Se já pagou, desconsidere esta mensagem. Qualquer dúvida ou para negociar, estamos à disposição!`;
            const r = await enviarMensagem(canalInfo, telefone, {
              texto,
              templateName: TEMPLATE_VENCIMENTO_ATRASO5,
              templateParams: [cred.customer_name, valor, loja, data],
              pix: pixLoja ? { ...pixLoja, valor: Number(p.amount || 0) } : undefined,
            });
            await logTrigger(tenant.id, "vencimento_atraso5", refId, cred.customer_id, telefone, r.ok, r.error);
            registrarEnvio(cred.customer_id);
            if (r.ok) resultado.vencimento_atraso5++; else resultado.erros.push(`vencimento_atraso5 ${p.id}: ${r.error}`);
            await delayAleatorio(canalInfo.canal);
          }
        }
      }

      // ---------- 3) PÓS-VENDA (7 dias após entrega) ----------
      if (podeEnviarMais()) {
        const posVenda = await supabaseFetch(
          `service_orders?tenant_id=eq.${tenant.id}&status=eq.entregue&delivery_date=eq.${menos7dias}&select=id,customer_id,customer_name,delivery_date&customer_id=not.is.null`
        );
        for (const os of posVenda) {
          if (!podeEnviarMais()) break;
          const cliente = await supabaseFetch(`customers?id=eq.${os.customer_id}&select=whatsapp,phone,whatsapp_opt_out`);
          if (cliente?.[0]?.whatsapp_opt_out) continue;
          const telefone = cliente?.[0]?.whatsapp || cliente?.[0]?.phone;
          if (!telefone) continue;
          const refId = String(os.id);
          if (recebeuHoje(os.customer_id)) continue;
          if (await jaEnviado(tenant.id, "pos_venda", refId)) continue;

          const texto = `Olá, ${os.customer_name}! Aqui é da ${loja}. Já faz uma semana que você retirou seus óculos — está tudo certinho? Se tiver qualquer ajuste a fazer, é só nos chamar!`;
          const r = await enviarMensagem(canalInfo, telefone, { texto, templateName: TEMPLATE_POS_VENDA, templateParams: [os.customer_name, loja] });
          await logTrigger(tenant.id, "pos_venda", refId, os.customer_id, telefone, r.ok, r.error);
          registrarEnvio(os.customer_id);
          if (r.ok) resultado.pos_venda++; else resultado.erros.push(`pos_venda ${os.id}: ${r.error}`);
          await delayAleatorio(canalInfo.canal);
        }
      }

      // ---------- 4) ADAPTAÇÃO (15 dias após entrega, multifocal/bifocal) ----------
      if (podeEnviarMais()) {
        const adaptacao = await supabaseFetch(
          `service_orders?tenant_id=eq.${tenant.id}&status=eq.entregue&delivery_date=eq.${menos15dias}&tipo_lente=in.(Multifocal,Bifocal)&select=id,customer_id,customer_name,tipo_lente&customer_id=not.is.null`
        );
        for (const os of adaptacao) {
          if (!podeEnviarMais()) break;
          const cliente = await supabaseFetch(`customers?id=eq.${os.customer_id}&select=whatsapp,phone,whatsapp_opt_out`);
          if (cliente?.[0]?.whatsapp_opt_out) continue;
          const telefone = cliente?.[0]?.whatsapp || cliente?.[0]?.phone;
          if (!telefone) continue;
          const refId = String(os.id);
          if (recebeuHoje(os.customer_id)) continue;
          if (await jaEnviado(tenant.id, "adaptacao", refId)) continue;

          const tipoLower = String(os.tipo_lente).toLowerCase();
          const texto = `Olá, ${os.customer_name}! Aqui é da ${loja}. Já se passaram 15 dias desde que você retirou sua lente ${tipoLower} — como está a adaptação? Se estiver sentindo alguma dificuldade, passa aqui na loja que ajudamos com o ajuste!`;
          const r = await enviarMensagem(canalInfo, telefone, {
            texto,
            templateName: TEMPLATE_ADAPTACAO_LENTE,
            templateParams: [os.customer_name, loja, tipoLower],
          });
          await logTrigger(tenant.id, "adaptacao", refId, os.customer_id, telefone, r.ok, r.error);
          registrarEnvio(os.customer_id);
          if (r.ok) resultado.adaptacao++; else resultado.erros.push(`adaptacao ${os.id}: ${r.error}`);
          await delayAleatorio(canalInfo.canal);
        }
      }

      // ---------- 5) COBRANÇA DE ATRASO ----------
      if (podeEnviarMais()) {
        const atrasadas = await supabaseFetch(
          `crediario_parcelas?tenant_id=eq.${tenant.id}&due_date=lt.${menos30dias}&due_date=gte.${menos365dias}&status=eq.pendente&select=id,crediario_id,due_date,amount&order=due_date.asc&limit=1000`
        );
        if (Array.isArray(atrasadas) && atrasadas.length > 0) {
          const creditos2 = await buscarPorIds("crediario", [...new Set(atrasadas.map((p: any) => p.crediario_id))], "id,customer_id,customer_name");
          const credMap2: Record<string, any> = {};
          for (const c of creditos2) credMap2[c.id] = c;

          const clientesMap2: Record<string, any> = {};
          const clientesCred2 = await buscarPorIds("customers", [...new Set(creditos2.map((c: any) => c.customer_id).filter(Boolean))], "id,whatsapp,phone,whatsapp_opt_out");
          for (const c of clientesCred2) clientesMap2[c.id] = c;

          // 03/11/2026 (pedido do Carlos, clientes reclamando de muitas cobrancas): UMA mensagem por CLIENTE com
          // todas as parcelas atrasadas juntas, no maximo a cada 15 dias. Antes era uma por parcela a cada 7 dias.
          // O registro fica na parcela mais antiga (aparece no historico de cobranca dela no Crediario).
          const porCliente2: Record<string, { nome: string; total: number; qtd: number; maisAntiga: any }> = {};
          for (const p of atrasadas) {
            const cred = credMap2[p.crediario_id];
            if (!cred?.customer_id) continue;
            const atual = porCliente2[cred.customer_id];
            if (!atual) porCliente2[cred.customer_id] = { nome: cred.customer_name, total: Number(p.amount || 0), qtd: 1, maisAntiga: p };
            else { atual.total += Number(p.amount || 0); atual.qtd++; if (p.due_date < atual.maisAntiga.due_date) atual.maisAntiga = p; }
          }

          for (const customerId of Object.keys(porCliente2)) {
            if (!podeEnviarMais()) break;
            const clienteInfo = clientesMap2[customerId];
            if (clienteInfo?.whatsapp_opt_out) continue;
            const telefone = clienteInfo?.whatsapp || clienteInfo?.phone;
            if (!telefone) continue;
            if (recebeuHoje(customerId)) continue;
            if ((await diasDesdeUltimoEnvioCliente(tenant.id, "cobranca_atraso", customerId)) < INTERVALO_COBRANCA_ATRASO_DIAS) continue;

            const info = porCliente2[customerId];
            const refId = String(info.maisAntiga.id);
            const valor = info.total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
            const data = fmtData(info.maisAntiga.due_date);
            const parcelasTxt = info.qtd === 1
              ? `uma parcela em atraso no valor de ${valor}, com vencimento em ${data}`
              : `${info.qtd} parcelas em atraso, totalizando ${valor} (a mais antiga vencida em ${data})`;
            const texto = `Olá, ${info.nome}. Este é um lembrete importante da ${loja}: identificamos ${parcelasTxt}. Pedimos que regularize o quanto antes para evitar transtornos. Se você já efetuou o pagamento, por favor desconsidere esta mensagem ou nos avise por aqui para regularizarmos seu cadastro. Qualquer dúvida ou para negociar, estamos à disposição.`;
            // Ordem dos parametros do modelo Meta e nome, loja, valor, data —
            // diferente da ordem usada em vencimento_proximo (nome, valor,
            // loja, data). Ver nota em modelos_whatsapp_meta.md. Com varias
            // parcelas vai o total e a data da mais antiga.
            const r = await enviarMensagem(canalInfo, telefone, {
              texto,
              templateName: TEMPLATE_COBRANCA_ATRASO,
              templateParams: [info.nome, loja, valor, data],
              pix: pixLoja ? { ...pixLoja, valor: info.total } : undefined,
            });
            await logTrigger(tenant.id, "cobranca_atraso", refId, customerId, telefone, r.ok, r.error);
            registrarEnvio(customerId);
            if (r.ok) resultado.cobranca_atraso++; else resultado.erros.push(`cobranca_atraso ${customerId}: ${r.error}`);
            await delayAleatorio(canalInfo.canal);
          }
        }
      }

      // ---------- 6) DÍVIDA COM MAIS DE 1 ANO (aviso único e consolidado por CLIENTE) ----------
      if (podeEnviarMais()) {
        const antigas = await supabaseFetch(
          `crediario_parcelas?tenant_id=eq.${tenant.id}&due_date=lt.${menos365dias}&due_date=gte.${menos5anos}&status=eq.pendente&select=id,crediario_id,due_date,amount&order=due_date.asc&limit=${LIMITE_COBRANCA_POR_EXECUCAO}`
        );
        if (Array.isArray(antigas) && antigas.length > 0) {
          const credIds3 = [...new Set(antigas.map((p: any) => p.crediario_id))].join(",");
          const creditos3 = await supabaseFetch(`crediario?id=in.(${credIds3})&select=id,customer_id,customer_name`);
          const credMap3: Record<string, any> = {};
          for (const c of creditos3) credMap3[c.id] = c;

          const custIds3 = [...new Set(creditos3.map((c: any) => c.customer_id).filter(Boolean))].join(",");
          const clientesMap3: Record<string, any> = {};
          if (custIds3) {
            const clientesCred3 = await supabaseFetch(`customers?id=in.(${custIds3})&select=id,whatsapp,phone,whatsapp_opt_out`);
            for (const c of clientesCred3) clientesMap3[c.id] = c;
          }

          // Agrupa as parcelas antigas por CLIENTE (nao por parcela) — um
          // cliente com 10 parcelas atrasadas ha mais de um ano recebe UMA
          // mensagem com o total, nao dez.
          const porCliente: Record<string, { customer_name: string; total: number; qtdParcelas: number; maisAntiga: string }> = {};
          for (const p of antigas) {
            const cred = credMap3[p.crediario_id];
            if (!cred || !cred.customer_id) continue;
            const juros = calcJurosServer(p.due_date, hoje);
            const valorComJuros = Number(p.amount || 0) + juros;
            const atual = porCliente[cred.customer_id];
            if (!atual) {
              porCliente[cred.customer_id] = { customer_name: cred.customer_name, total: valorComJuros, qtdParcelas: 1, maisAntiga: p.due_date };
            } else {
              atual.total += valorComJuros;
              atual.qtdParcelas += 1;
              if (p.due_date < atual.maisAntiga) atual.maisAntiga = p.due_date;
            }
          }

          for (const customerId of Object.keys(porCliente)) {
            if (!podeEnviarMais()) break;
            const clienteInfo = clientesMap3[customerId];
            if (clienteInfo?.whatsapp_opt_out) continue;
            const telefone = clienteInfo?.whatsapp || clienteInfo?.phone;
            if (!telefone) continue;

            const info = porCliente[customerId];
            // Um unico aviso por cliente (nao por parcela, nem periodico) — o
            // refId e o proprio customerId.
            const triggerType = tenant.spc_serasa_ativo ? "aviso_negativacao" : "negociacao_debito_antigo";
            if (recebeuHoje(customerId)) continue;
            if (await jaEnviado(tenant.id, triggerType, customerId)) continue;

            const valorFmt = info.total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
            const dataFmt = fmtData(info.maisAntiga);
            const parcelasTxt = info.qtdParcelas === 1 ? "1 parcela" : `${info.qtdParcelas} parcelas`;

            const texto = tenant.spc_serasa_ativo
              ? `Prezado(a) ${info.customer_name}, a ${loja} informa que consta em nosso sistema um débito em aberto de ${parcelasTxt} (a mais antiga vencida em ${dataFmt}), totalizando ${valorFmt}. Solicitamos a regularização no prazo de ${PRAZO_NEGATIVACAO_DIAS} dias corridos a partir desta mensagem. Caso o pagamento não seja identificado até essa data, seu nome será incluído nos órgãos de proteção ao crédito (SPC/Serasa), conforme previsto em contrato e na legislação vigente. Para negociar ou tirar dúvidas, entre em contato conosco.`
              : `Olá, ${info.customer_name}! Aqui é da ${loja}. Identificamos que seu débito conosco está em aberto há mais de um ano (${parcelasTxt}, a mais antiga vencida em ${dataFmt}), totalizando ${valorFmt}. Gostaríamos muito de resolver isso da melhor forma pra você — temos condições especiais de parcelamento pra regularizar. Pode nos chamar aqui mesmo ou ligar na loja pra conversarmos?`;

            const templateName = tenant.spc_serasa_ativo ? TEMPLATE_AVISO_NEGATIVACAO : TEMPLATE_NEGOCIACAO_DEBITO_ANTIGO;
            const templateParams = tenant.spc_serasa_ativo
              ? [info.customer_name, loja, parcelasTxt, dataFmt, valorFmt, String(PRAZO_NEGATIVACAO_DIAS)]
              : [info.customer_name, loja, parcelasTxt, dataFmt, valorFmt];

            const r = await enviarMensagem(canalInfo, telefone, { texto, templateName, templateParams });
            await logTrigger(tenant.id, triggerType, customerId, customerId, telefone, r.ok, r.error);
            registrarEnvio(customerId);
            if (r.ok) {
              if (triggerType === "aviso_negativacao") resultado.aviso_negativacao++; else resultado.negociacao_debito_antigo++;
            } else {
              resultado.erros.push(`${triggerType} ${customerId}: ${r.error}`);
            }
            await delayAleatorio(canalInfo.canal);
          }
        }
      }

      // ---------- 7) RETORNO ANUAL DO EXAME DE VISTA (Consultas C5, 26/10/2026) ----------
      // Cliente cujo ultimo exame (consulta realizada/importada) fez 1 ano e que nao voltou desde entao. Por enquanto
      // so nas lojas com o visual novo (teste na Castanho) e, no canal Meta, so depois do modelo aprovado.
      // Vaga propria: as cobrancas de atraso costumam usar as 3 vagas da execucao e o lembrete nunca chegava a vez dele
      // (teste de 26/10). Ele manda no maximo 1 por execucao, fora do limite por execucao, mas dentro do limite global
      // e do limite diario da loja.
      let retornoNestaExecucao = 0;
      const podeEnviarRetorno = () => retornoNestaExecucao < 1 && enviosNestaExecucao < LIMITE_GLOBAL_POR_EXECUCAO &&
        jaEnviouHoje + enviosTenantAtual < LIMITE_DIARIO_POR_TENANT;
      if (tenant.visual_novo && podeEnviarRetorno() &&
          (canalInfo.canal !== "meta" || await modeloRetornoAprovado(canalInfo.token))) {
        const exames = await supabaseFetch(
          `consultations?tenant_id=eq.${tenant.id}&status=in.(realizada,concluida)&date=gte.${menos372dias}&date=lte.${menos365dias}&customer_id=not.is.null&select=customer_id,customer_name,date&order=date.asc&limit=200`
        );
        const porCliente: Record<string, { nome: string; data: string }> = {};
        if (Array.isArray(exames)) for (const e of exames) porCliente[e.customer_id] = { nome: e.customer_name, data: e.date };
        const ids = Object.keys(porCliente);
        if (ids.length > 0) {
          // quem fez exame depois (voltou) nao recebe
          const recentes = await supabaseFetch(`consultations?tenant_id=eq.${tenant.id}&customer_id=in.(${ids.join(",")})&date=gt.${menos365dias}&status=neq.cancelada&select=customer_id`);
          const voltou = new Set((Array.isArray(recentes) ? recentes : []).map((r: any) => r.customer_id));
          const clientes = await supabaseFetch(`customers?id=in.(${ids.join(",")})&select=id,name,whatsapp,phone,whatsapp_opt_out`);
          for (const c of (Array.isArray(clientes) ? clientes : [])) {
            if (!podeEnviarRetorno()) break;
            if (voltou.has(c.id) || c.whatsapp_opt_out) continue;
            const telefone = c.whatsapp || c.phone;
            if (!telefone) continue;
            const refId = `${c.id}:${hoje.getUTCFullYear()}`;
            if (recebeuHoje(c.id)) continue;
            if (await jaEnviado(tenant.id, "retorno_exame", refId)) continue;
            const nome = String(c.name || porCliente[c.id].nome || "").split(" ")[0] || "cliente";
            const dataFmt = fmtData(porCliente[c.id].data);
            const texto = `Olá, ${nome}! Aqui é da ${loja}. Seu último exame de vista conosco foi em ${dataFmt} e já faz 1 ano. Para cuidar bem da sua visão, o ideal é refazer o exame todo ano. Quer agendar? É só responder esta mensagem.`;
            const r = await enviarMensagem(canalInfo, telefone, { texto, templateName: TEMPLATE_RETORNO_EXAME, templateParams: [nome, loja, dataFmt] });
            await logTrigger(tenant.id, "retorno_exame", refId, c.id, telefone, r.ok, r.error);
            registrarEnvio(c.id);
            retornoNestaExecucao++;
            if (r.ok) resultado.retorno_exame++; else resultado.erros.push(`retorno_exame ${c.id}: ${r.error}`);
            await delayAleatorio(canalInfo.canal);
          }
        }
      }
      if (statusModeloRetorno) resultado.retorno_exame_modelo = statusModeloRetorno;
    }

    return new Response(JSON.stringify({ ok: true, ...resultado, tenants_processados: tenants.length }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: String(err) }), { status: 500 });
  }
});