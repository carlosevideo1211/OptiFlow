import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import QRCode from "npm:qrcode@1.5.4";

const SUPABASE_URL = "https://fkwamdnstrbvgheosalz.supabase.co";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

// ---------- EVOLUTION / BAILEYS (canal nao-oficial, mais barato) ----------
const EVOLUTION_BASE_URL = Deno.env.get("EVOLUTION_BASE_URL") || "https://evolution.visionproerp.com.br";
const EVOLUTION_API_KEY = Deno.env.get("EVOLUTION_API_KEY") || "";

// ---------- META CLOUD API (canal oficial, premium) ----------
// Versao da Graph API da Meta. Pode ser trocada via env sem redeploy caso a
// Meta aposente essa versao no futuro.
const META_GRAPH_VERSION = Deno.env.get("META_GRAPH_VERSION") || "v21.0";
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;

// Token de acesso da Meta Cloud API (usuario de sistema "OptiFlow
// Integração"). MORA SÓ AQUI, como secret do backend — nunca em
// store_settings nem em nenhuma tela de tenant. Motivo: esse token da acesso
// a mandar mensagem por QUALQUER numero de WhatsApp atribuido ao mesmo
// usuario de sistema (nao so o de um tenant), entao guarda-lo numa tabela
// visivel/editavel por um Master de tenant seria um vazamento entre
// inquilinos. E o MESMO token pra todos os tenants no canal Meta; o que muda
// por tenant e so o Phone ID (esse sim continua em store_settings, pois
// sozinho ele nao da acesso a nada).
const META_WHATSAPP_TOKEN = Deno.env.get("META_WHATSAPP_TOKEN") || "";

// Nomes dos modelos (templates) cadastrados no WhatsApp Manager da Meta.
// IMPORTANTE: trocar pelos nomes EXATOS que ficaram registrados depois da
// aprovacao, se forem diferentes dos sugeridos em modelos_whatsapp_meta.md.
const TEMPLATE_COBRANCA_ATRASO = "cobranca_atraso";
const TEMPLATE_AVISO_NEGATIVACAO = "aviso_negativacao";
const TEMPLATE_NEGOCIACAO_DEBITO_ANTIGO = "negociacao_debito_antigo";

// ---------- Dois canais, um tipo comum ----------
// Qual canal cada otica usa fica em tenants.whatsapp_canal ('evolution' ou
// 'meta'), controlado so pelo Carlos (master do sistema) — nao existe tela
// para o dono da otica escolher. Ver migration whatsapp_canal.sql.
type CanalInfo =
  | { canal: "evolution"; instance: string }
  | { canal: "meta"; phoneId: string; token: string };

async function evolutionFetch(path: string, method: string, body?: unknown) {
  const res = await fetch(`${EVOLUTION_BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      apikey: EVOLUTION_API_KEY,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function sendWhatsAppMessageEvolution(instanceName: string, phone: string, text: string): Promise<{ ok: boolean; error?: string }> {
  const cleanPhone = phone.replace(/\D/g, "");
  const number = cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`;
  const r = await evolutionFetch(`/message/sendText/${instanceName}`, "POST", { number, text });
  if (!r.ok) return { ok: false, error: `HTTP ${r.status}: ${JSON.stringify(r.data)}` };
  return { ok: true };
}

// Manda uma mensagem de MODELO (template) pela Meta Cloud API. Diferente do
// Evolution/Baileys, a Meta NAO deixa mandar texto livre quando e a loja que
// inicia a conversa — so mensagens de template pre-aprovadas (ver
// modelos_whatsapp_meta.md). "params" preenche {{1}}, {{2}}, {{3}}... do
// corpo do modelo, NA ORDEM em que aparecem no texto aprovado.
async function sendWhatsAppTemplateMeta(
  phoneId: string,
  token: string,
  phone: string,
  templateName: string,
  params: string[]
): Promise<{ ok: boolean; error?: string }> {
  try {
    const cleanPhone = phone.replace(/\D/g, "");
    const to = cleanPhone.startsWith("55") ? cleanPhone : `55${cleanPhone}`;

    const res = await fetch(`${META_GRAPH_BASE}/${phoneId}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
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
// modelo para Meta) e manda pelo canal certo. Mantido num so lugar para nao
// espalhar "if (canal === 'meta')" por cada acao.
async function enviarMensagem(
  canalInfo: CanalInfo,
  telefone: string,
  opts: { texto: string; templateName: string; templateParams: string[]; pix?: PixCobranca }
): Promise<{ ok: boolean; error?: string }> {
  if (canalInfo.canal === "meta") {
    return sendWhatsAppTemplateMeta(canalInfo.phoneId, canalInfo.token, telefone, opts.templateName, opts.templateParams);
  }
  if (opts.pix && opts.pix.chave && opts.pix.valor > 0) {
    return sendCobrancaComPixEvolution(canalInfo.instance, telefone, opts.texto, opts.pix);
  }
  return sendWhatsAppMessageEvolution(canalInfo.instance, telefone, opts.texto);
}

// ---------- PIX NA COBRANCA (mesmo QR Code do carne) ----------
// Igual ao que o robo faz em send-whatsapp-triggers/index.ts: manter os dois
// em sincronia. pixEMV e copia fiel de src/utils/pix.ts.
type PixCobranca = { chave: string; nome: string; valor: number };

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
    const dataUrl: string = await QRCode.toDataURL(codigo, { errorCorrectionLevel: "M", margin: 2, width: 480 });
    const media = dataUrl.replace(/^data:image\/png;base64,/, "");
    const caption = `${texto}\n\n💠 Para pagar por Pix: aponte a câmera para o QR Code acima ou copie o código da próxima mensagem.`;
    // Limite de 25s (ver send-whatsapp-triggers): se a imagem nao subir, vai so o texto.
    const resM = await fetch(`${EVOLUTION_BASE_URL}/message/sendMedia/${instanceName}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: EVOLUTION_API_KEY },
      body: JSON.stringify({ number, mediatype: "image", mimetype: "image/png", fileName: "pix.png", caption, media }),
      signal: AbortSignal.timeout(25000),
    });
    const r = { ok: resM.ok, status: resM.status, data: await resM.json().catch(() => ({})) };
    if (!r.ok) {
      console.error("sendMedia (Pix) falhou, enviando so o texto:", r.status, JSON.stringify(r.data).slice(0, 300));
      return sendWhatsAppMessageEvolution(instanceName, phone, texto);
    }
    await new Promise((res) => setTimeout(res, 1500));
    const r2 = await sendWhatsAppMessageEvolution(instanceName, phone, codigo);
    if (!r2.ok) console.error("codigo Pix copia e cola nao enviado:", r2.error);
    return { ok: true };
  } catch (err) {
    console.error("cobranca com Pix falhou, enviando so o texto:", String(err));
    return sendWhatsAppMessageEvolution(instanceName, phone, texto);
  }
}

// Confere se quem esta chamando e um usuario realmente autenticado no Supabase
// (valida a assinatura do token de verdade, perguntando pro proprio Supabase
// quem e o dono dele) e devolve o id.
async function usuarioAutenticado(token: string): Promise<string | null> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return data?.id || null;
}

async function supabaseFetch(path: string, init?: RequestInit) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  return res.json();
}

// Busca o Phone ID desta otica (tela Configuração > Integrações,
// store_settings.wa_phone_id). O Token NAO vem mais daqui — ver
// META_WHATSAPP_TOKEN acima.
async function credenciaisMeta(tenantId: string): Promise<{ phoneId: string; token: string } | null> {
  if (!META_WHATSAPP_TOKEN) return null;
  const rows = await supabaseFetch(`store_settings?tenant_id=eq.${tenantId}&select=wa_phone_id`);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row?.wa_phone_id) return null;
  return { phoneId: row.wa_phone_id, token: META_WHATSAPP_TOKEN };
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace("Bearer ", "").trim();
    if (!token) return json({ error: "unauthorized" }, 401);

    const userId = await usuarioAutenticado(token);
    if (!userId) return json({ error: "token inválido" }, 401);

    const profiles = await supabaseFetch(`user_profiles?id=eq.${userId}&select=id,tenant_id,role,full_name`);
    const profile = Array.isArray(profiles) ? profiles[0] : null;
    if (!profile || !profile.tenant_id) return json({ error: "perfil não encontrado" }, 403);

    const body = await req.json().catch(() => ({ action: "status" }));
    const { action } = body;
    // 07/12/2026: o Admin (system_admin) usando "Acessar Loja" age pela loja ABERTA na tela (admin_tenant_id, enviado
    // por src/lib/supabase.ts), nunca pela loja do proprio perfil (que e a Otica Solar). Sem loja aberta: recusa.
    // Caso real: atestado da The Opto saiu pelo WhatsApp da Solar em 06/12.
    if (profile.role === "system_admin") {
      const lojaAberta = String((body as any)?.admin_tenant_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(lojaAberta)) return json({ ok: false, error: "Abra a loja pelo Painel Admin (Acessar Loja) antes de usar esta função." }, 403);
      profile.tenant_id = lojaAberta;
    }

    const tenants = await supabaseFetch(
      `tenants?id=eq.${profile.tenant_id}&select=id,company_name,whatsapp_instance_name,spc_serasa_ativo,whatsapp_canal`
    );
    const tenant = Array.isArray(tenants) ? tenants[0] : null;
    if (!tenant) return json({ error: "ótica não encontrada" }, 404);

    const usaMeta = tenant.whatsapp_canal === "meta";

    // ---------- STATUS ----------
    if (action === "status") {
      if (usaMeta) {
        const cred = await credenciaisMeta(tenant.id);
        if (!cred) return json({ connected: false, instance: null, canal: "meta" });
        const r = await fetch(`${META_GRAPH_BASE}/${cred.phoneId}?fields=display_phone_number,verified_name`, {
          headers: { Authorization: `Bearer ${cred.token}` },
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          return json({ connected: false, instance: cred.phoneId, canal: "meta", error: data?.error?.message || "credenciais inválidas" });
        }
        return json({ connected: true, instance: cred.phoneId, canal: "meta", numero: data?.display_phone_number, nome_verificado: data?.verified_name });
      }
      if (!tenant.whatsapp_instance_name) {
        return json({ connected: false, instance: null, canal: "evolution" });
      }
      const r = await evolutionFetch(`/instance/connectionState/${tenant.whatsapp_instance_name}`, "GET");
      const state = r.data?.instance?.state || r.data?.state;
      return json({ connected: state === "open", instance: tenant.whatsapp_instance_name, canal: "evolution", state: state || "desconhecido" });
    }

    // ---------- CHECK_NUMBER ----------
    if (action === "check_number") {
      const numero = String(body.phone || "").replace(/\D/g, "");
      if (!numero || numero.length < 10) {
        return json({ checked: false, reason: "numero_invalido" });
      }
      if (usaMeta) {
        // A Meta Cloud API oficial NAO tem um endpoint pra "perguntar antes"
        // se um numero tem WhatsApp — isso so existia no Evolution/Baileys.
        return json({ checked: true, exists: true, aviso: "Meta Cloud API não permite checar previamente; validade só é confirmada no envio." });
      }
      if (!tenant.whatsapp_instance_name) {
        return json({ checked: false, reason: "sem_instancia" });
      }
      const numeroCompleto = numero.startsWith("55") ? numero : `55${numero}`;
      const r = await evolutionFetch(`/chat/whatsappNumbers/${tenant.whatsapp_instance_name}`, "POST", { numbers: [numeroCompleto] });
      const item = Array.isArray(r.data) ? r.data[0] : (Array.isArray(r.data?.[0]) ? r.data[0][0] : r.data);
      const exists = item?.exists === true;
      return json({ checked: true, exists, jid: item?.jid || null });
    }

    // ---------- SEND_COLLECTION (cobranca manual — parcela vencida ha 30+
    // dias. Qualquer usuario logado do tenant pode disparar; nao exige ser
    // master, pois e uma acao operacional do dia a dia). ----------
    if (action === "send_collection") {
      const numero = String(body.phone || "").replace(/\D/g, "");
      if (!numero) return json({ ok: false, error: "cliente sem WhatsApp cadastrado" }, 400);

      let canalInfo: CanalInfo;
      if (usaMeta) {
        const cred = await credenciaisMeta(tenant.id);
        if (!cred) return json({ ok: false, error: "WhatsApp Business API não configurado nesta ótica" }, 400);
        canalInfo = { canal: "meta", phoneId: cred.phoneId, token: cred.token };
      } else {
        if (!tenant.whatsapp_instance_name) return json({ ok: false, error: "WhatsApp nao conectado nesta ótica" }, 400);
        canalInfo = { canal: "evolution", instance: tenant.whatsapp_instance_name };
      }

      const nome = String(body.customer_name || "cliente");
      const valor = Number(body.amount || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      const venc = body.due_date ? new Date(body.due_date + "T00:00:00").toLocaleDateString("pt-BR") : "";
      const loja = tenant.company_name || "nossa loja";

      // dividaAntiga: o botao manual detectou (no frontend) que essa parcela
      // faz parte de um debito com mais de 1 ano do MESMO cliente. Nesse caso
      // o valor/venc recebidos ja vem consolidados (soma de todas as parcelas
      // antigas do cliente, vencimento mais antigo entre elas) e a
      // mensagem/registro usam o mesmo padrao da Secao 6 de
      // send-whatsapp-triggers/index.ts (aviso_negativacao /
      // negociacao_debito_antigo), em vez do texto/modelo generico de
      // cobranca de uma parcela so.
      const dividaAntiga = body.divida_antiga === true;
      const PRAZO_NEGATIVACAO_DIAS = 10;
      let texto: string;
      let templateName: string;
      let templateParams: string[];
      let triggerType = "cobranca_manual";
      let referenceId = String(body.parcela_id);

      if (dividaAntiga) {
        const qtd = Number(body.qtd_parcelas || 1);
        const parcelasTxt = qtd === 1 ? "1 parcela" : `${qtd} parcelas`;
        triggerType = tenant.spc_serasa_ativo ? "aviso_negativacao" : "negociacao_debito_antigo";
        referenceId = String(body.customer_id || body.parcela_id);
        if (tenant.spc_serasa_ativo) {
          texto = `Prezado(a) ${nome}, a ${loja} informa que consta em nosso sistema um débito em aberto de ${parcelasTxt} (a mais antiga vencida em ${venc}), totalizando ${valor}. Solicitamos a regularização no prazo de ${PRAZO_NEGATIVACAO_DIAS} dias corridos a partir desta mensagem. Caso o pagamento não seja identificado até essa data, seu nome será incluído nos órgãos de proteção ao crédito (SPC/Serasa), conforme previsto em contrato e na legislação vigente. Para negociar ou tirar dúvidas, entre em contato conosco.`;
          templateName = TEMPLATE_AVISO_NEGATIVACAO;
          templateParams = [nome, loja, parcelasTxt, venc, valor, String(PRAZO_NEGATIVACAO_DIAS)];
        } else {
          texto = `Olá, ${nome}! Aqui é da ${loja}. Identificamos que seu débito conosco está em aberto há mais de um ano (${parcelasTxt}, a mais antiga vencida em ${venc}), totalizando ${valor}. Gostaríamos muito de resolver isso da melhor forma pra você — temos condições especiais de parcelamento pra regularizar. Pode nos chamar aqui mesmo ou ligar na loja pra conversarmos?`;
          templateName = TEMPLATE_NEGOCIACAO_DEBITO_ANTIGO;
          templateParams = [nome, loja, parcelasTxt, venc, valor];
        }
      } else {
        texto = `Olá, ${nome}. Este é um lembrete importante da ${loja}: identificamos uma parcela em atraso no valor de ${valor}, com vencimento em ${venc}. Pedimos que regularize o quanto antes para evitar transtornos. Qualquer dúvida ou para negociar, estamos à disposição por aqui.`;
        templateName = TEMPLATE_COBRANCA_ATRASO;
        templateParams = [nome, loja, valor, venc];
      }

      const numeroCompleto = numero.startsWith("55") ? numero : `55${numero}`;
      // Pix da parcela (QR Code + copia e cola), igual ao carne: so para a
      // cobranca de UMA parcela (debito antigo consolidado e negociado a parte)
      // e quando a loja tem chave Pix em Configuracao > Dados da Loja.
      let pix: PixCobranca | undefined;
      if (!dividaAntiga && canalInfo.canal === "evolution" && Number(body.amount || 0) > 0) {
        const ss = await supabaseFetch(`store_settings?tenant_id=eq.${tenant.id}&select=pix_key,name`);
        const st = Array.isArray(ss) ? ss[0] : null;
        if (st?.pix_key && String(st.pix_key).trim()) {
          pix = { chave: String(st.pix_key).trim(), nome: st.name || loja, valor: Number(body.amount) };
        }
      }
      const r = await enviarMensagem(canalInfo, numeroCompleto, { texto, templateName, templateParams, pix });

      // Registra no mesmo log das cobrancas automaticas, marcado como manual,
      // para a tela de controle mostrar um historico unico por parcela. Usa
      // upsert (on_conflict) em vez de insert simples: se essa mesma parcela
      // ja foi cobrada manualmente antes, atualiza a data e o resultado em
      // vez de tentar criar um segundo registro, que erraria contra a regra
      // de unicidade (tenant_id, trigger_type, reference_id).
      if (body.parcela_id || referenceId) {
        await supabaseFetch("whatsapp_triggers_log?on_conflict=tenant_id,trigger_type,reference_id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates" },
          body: JSON.stringify({
            tenant_id: tenant.id,
            trigger_type: triggerType,
            reference_id: referenceId,
            customer_id: body.customer_id || null,
            phone: numeroCompleto,
            success: r.ok,
            error_message: r.ok ? null : r.error,
            sent_at: new Date().toISOString(),
          }),
        });
      }

      if (!r.ok) return json({ ok: false, error: `Falha ao enviar: ${r.error}` }, 500);
      return json({ ok: true });
    }

    // ---------- MIDIA (tela Mensagens): baixa audio/imagem recebida ----------
    // A Meta so entrega a midia para quem tem o token; a tela pede por aqui e
    // recebe o arquivo em base64 (so de mensagens da propria loja).
    if (action === "get_media") {
      const linhas = await supabaseFetch(`whatsapp_mensagens?id=eq.${encodeURIComponent(String(body.id || ""))}&tenant_id=eq.${tenant.id}&select=media_id,media_mime`);
      const linha = Array.isArray(linhas) ? linhas[0] : null;
      if (!linha?.media_id) return json({ ok: false, error: "mensagem sem mídia" }, 404);
      const cred = await credenciaisMeta(tenant.id);
      if (!cred) return json({ ok: false, error: "WhatsApp Business API não configurado nesta ótica" }, 400);
      const info = await fetch(`${META_GRAPH_BASE}/${linha.media_id}`, { headers: { Authorization: `Bearer ${cred.token}` } });
      const infoData = await info.json().catch(() => ({}));
      if (!info.ok || !infoData?.url) return json({ ok: false, error: "A mídia não está mais disponível na Meta (ela guarda por cerca de 30 dias)." }, 404);
      if (Number(infoData.file_size || 0) > 12 * 1024 * 1024) return json({ ok: false, error: "Arquivo grande demais para abrir aqui." }, 400);
      const arq = await fetch(infoData.url, { headers: { Authorization: `Bearer ${cred.token}`, "User-Agent": "Mozilla/5.0 (OptiFlow)" } });
      if (!arq.ok) return json({ ok: false, error: `Falha ao baixar a mídia (HTTP ${arq.status})` }, 502);
      const bytes = new Uint8Array(await arq.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return json({ ok: true, mime: (infoData.mime_type || linha.media_mime || "application/octet-stream").split(";")[0], base64: btoa(bin) });
    }

    // ---------- RESPONDER (tela Mensagens) ----------
    // Texto livre para o cliente. No canal oficial (Meta) so e aceito ate 24h
    // depois da ultima mensagem que o CLIENTE mandou; fora disso a Meta recusa.
    if (action === "send_reply") {
      const numero = String(body.phone || "").replace(/\D/g, "");
      const textoResp = String(body.text || "").trim();
      if (!numero || !textoResp) return json({ ok: false, error: "informe o número e a mensagem" }, 400);
      const para = numero.startsWith("55") ? numero : `55${numero}`;
      let metaId: string | null = null;
      let erroEnvio: string | null = null;

      if (usaMeta) {
        const cred = await credenciaisMeta(tenant.id);
        if (!cred) return json({ ok: false, error: "WhatsApp Business API não configurado nesta ótica" }, 400);
        const res = await fetch(`${META_GRAPH_BASE}/${cred.phoneId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${cred.token}` },
          body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "text", text: { preview_url: false, body: textoResp.slice(0, 4000) } }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) metaId = data?.messages?.[0]?.id || null;
        else {
          const cod = data?.error?.code;
          erroEnvio = cod === 131047 || cod === 131026
            ? "A Meta só permite resposta livre até 24h depois da última mensagem do cliente. Depois disso, só as mensagens automáticas (modelos)."
            : (data?.error?.message || `HTTP ${res.status}`);
        }
      } else {
        if (!tenant.whatsapp_instance_name) return json({ ok: false, error: "WhatsApp nao conectado nesta ótica" }, 400);
        const r = await sendWhatsAppMessageEvolution(tenant.whatsapp_instance_name, para, textoResp);
        if (!r.ok) erroEnvio = r.error || "falha ao enviar";
      }

      // return=representation: sem isso o banco responde sem corpo e o
      // supabaseFetch (que le JSON) quebrava DEPOIS de a mensagem ja ter sido enviada.
      await supabaseFetch("whatsapp_mensagens", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          tenant_id: tenant.id, phone: para, direcao: "out", tipo: "text", texto: textoResp.slice(0, 4000),
          meta_message_id: metaId, status: erroEnvio ? "failed" : "sent", erro: erroEnvio,
          enviado_por: profile.full_name || null, lida: true,
        }),
      });
      if (erroEnvio) return json({ ok: false, error: erroEnvio }, 400);
      return json({ ok: true });
    }

    // ---------- PEDIR A META OS MODELOS DO "CHAMAR DE VOLTA" (23/11/2026) ----------
    // So o dono da loja. Pode repetir: modelo que ja existe nao e pedido de novo.
    if (action === "criar_modelos_retomada") {
      if (profile.role !== "master") return json({ ok: false, error: "Só o dono da conta." }, 403);
      if (!usaMeta) return json({ ok: false, error: "Disponível só no WhatsApp oficial." }, 400);
      const [tn] = await supabaseFetch(`tenants?id=eq.${tenant.id}&select=cobranca_nova`);
      if (!tn?.cobranca_nova) return json({ ok: false, error: "Cobrança nova não está ligada nesta loja." }, 400);
      const waba = Deno.env.get("META_WABA_ID") || "2124840844909179";
      const auth = { Authorization: `Bearer ${META_WHATSAPP_TOKEN}` };
      const lista = await fetch(`${META_GRAPH_BASE}/${waba}/message_templates?fields=name,status,category&limit=200`, { headers: auth });
      const ld = await lista.json().catch(() => ({}));
      if (!lista.ok) return json({ ok: false, error: ld?.error?.message || `HTTP ${lista.status}` }, 502);
      const existentes: any[] = ld?.data || [];
      const rodape = { type: "FOOTER", text: "Responda PARAR para não receber mais mensagens." };
      const modelos = [
        { name: "retomar_atendimento_loja", components: [
          { type: "BODY", text: "Olá {{1}}, aqui é da {{2}}.\nVocê pediu atendimento sobre a sua conta e queremos continuar. Toque no botão abaixo para a loja falar com você por aqui.",
            example: { body_text: [["Maria", "Ótica Evangelista"]] } },
          rodape, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Falar com a loja" }] },
        ] },
        { name: "lembrete_pix_acordo", components: [
          { type: "BODY", text: "Olá {{1}}, aqui é da {{2}}.\nSeu acordo com pagamento de R$ {{3}} ainda aparece como não pago. Se já pagou, envie o comprovante por aqui. Se precisar de ajuda, toque em Falar com a loja.",
            example: { body_text: [["Maria", "Ótica Evangelista", "150,00"]] } },
          rodape, { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Já paguei" }, { type: "QUICK_REPLY", text: "Falar com a loja" }] },
        ] },
      ];
      const resultados: unknown[] = [];
      for (const m of modelos) {
        const ja = existentes.find((t) => t.name === m.name);
        if (ja) { resultados.push({ name: m.name, ja_existia: true, status: ja.status, category: ja.category }); continue; }
        const r = await fetch(`${META_GRAPH_BASE}/${waba}/message_templates`, {
          method: "POST", headers: { ...auth, "Content-Type": "application/json" },
          body: JSON.stringify({ name: m.name, language: "pt_BR", category: "UTILITY", allow_category_change: true, components: m.components }),
        });
        const d = await r.json().catch(() => ({}));
        resultados.push({ name: m.name, ok: r.ok, status: d?.status || null, category: d?.category || null, erro: r.ok ? null : (d?.error?.error_user_msg || d?.error?.message || `HTTP ${r.status}`) });
      }
      return json({ ok: true, resultados });
    }

    // ---------- CHAMAR DE VOLTA (Respostas da cobranca, 23/11/2026) ----------
    // Depois de 24h a Meta so aceita modelo aprovado. A loja clica para UM cliente por vez, a partir de uma resposta ou
    // acordo pendente desta loja (o numero vem do banco, nunca da tela). Nao envia para quem pediu PARAR e nao repete
    // para o mesmo numero em menos de 3 dias.
    if (action === "send_retomada") {
      if (!usaMeta) return json({ ok: false, error: "Disponível só no WhatsApp oficial." }, 400);
      const cred = await credenciaisMeta(tenant.id);
      if (!cred) return json({ ok: false, error: "WhatsApp Business API não configurado nesta ótica" }, 400);
      const idValido = (v: unknown) => /^[0-9a-f-]{36}$/i.test(String(v || ""));
      let fone = "", clienteId: string | null = null, nomeCli = "", modelo = "", params: string[] = [], textoTela = "";
      const primeiro = (n: string) => (n || "").trim().split(/\s+/)[0] || "cliente";
      if (idValido(body.acordo_id)) {
        const [a] = await supabaseFetch(`cobranca_acordos?id=eq.${body.acordo_id}&tenant_id=eq.${tenant.id}&status=eq.aguardando_pagamento&select=phone,customer_id,pix_valor,customers(name)`);
        if (!a?.phone) return json({ ok: false, error: "Acordo não está mais esperando pagamento." }, 400);
        fone = a.phone; clienteId = a.customer_id; nomeCli = a.customers?.name || "";
        const valor = Number(a.pix_valor || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        modelo = "lembrete_pix_acordo";
        params = [primeiro(nomeCli), tenant.company_name || "nossa loja", valor];
        textoTela = `[retomada] Lembrete do acordo de R$ ${valor}, aguardando o pagamento.`;
      } else if (idValido(body.resposta_id)) {
        const [r] = await supabaseFetch(`cobranca_respostas?id=eq.${body.resposta_id}&tenant_id=eq.${tenant.id}&status=eq.pendente&intencao=neq.parar&select=phone,customer_id,nome`);
        if (!r?.phone) return json({ ok: false, error: "Essa resposta já foi resolvida." }, 400);
        fone = r.phone; clienteId = r.customer_id; nomeCli = r.nome || "";
        modelo = "retomar_atendimento_loja";
        params = [primeiro(nomeCli), tenant.company_name || "nossa loja"];
        textoTela = "[retomada] Convite para continuar o atendimento com a loja.";
      } else return json({ ok: false, error: "Cliente não informado." }, 400);

      const digitos = String(fone).replace(/\D/g, "");
      const para = digitos.startsWith("55") ? digitos : `55${digitos}`;
      const f8 = para.slice(-8);
      const clientes = await supabaseFetch(clienteId
        ? `customers?id=eq.${clienteId}&tenant_id=eq.${tenant.id}&select=phone,whatsapp,whatsapp_opt_out`
        : `customers?tenant_id=eq.${tenant.id}&or=(phone.ilike.*${f8.slice(-4)},whatsapp.ilike.*${f8.slice(-4)})&select=phone,whatsapp,whatsapp_opt_out&limit=50`);
      const mesmos = (Array.isArray(clientes) ? clientes : []).filter((c: any) => clienteId || [c.phone, c.whatsapp].some((t) => String(t || "").replace(/\D/g, "").slice(-8) === f8));
      if (mesmos.some((c: any) => c.whatsapp_opt_out)) return json({ ok: false, error: "Este cliente pediu para não receber mensagens. Fale por ligação ou no balcão." }, 400);
      const tresDias = new Date(Date.now() - 3 * 864e5).toISOString();
      const ja = await supabaseFetch(`whatsapp_mensagens?tenant_id=eq.${tenant.id}&phone=eq.${para}&direcao=eq.out&texto=like.${encodeURIComponent("[retomada]*")}&status=neq.failed&created_at=gte.${tresDias}&select=id&limit=1`);
      if (Array.isArray(ja) && ja.length) return json({ ok: false, error: "Este cliente já foi chamado nos últimos 3 dias. Aguarde a resposta ou ligue." }, 400);

      const res = await fetch(`${META_GRAPH_BASE}/${cred.phoneId}/messages`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${cred.token}` },
        body: JSON.stringify({ messaging_product: "whatsapp", to: para, type: "template", template: {
          name: modelo, language: { code: "pt_BR" },
          components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }],
        } }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok && d?.error?.code === 132001) return json({ ok: false, error: "A mensagem ainda está em análise na Meta. Por enquanto, ligue para o cliente." }, 400);
      const erro = res.ok ? null : String(d?.error?.message || `HTTP ${res.status}`).slice(0, 200);
      await supabaseFetch("whatsapp_mensagens", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({
        tenant_id: tenant.id, phone: para, direcao: "out", tipo: "template", texto: textoTela, meta_message_id: d?.messages?.[0]?.id || null,
        status: res.ok ? "sent" : "failed", erro, enviado_por: profile.full_name || null, lida: true,
      }) });
      if (erro) return json({ ok: false, error: erro }, 400);
      return json({ ok: true });
    }

    // ---------- FECHAR ACORDO PELA CONVERSA (23/12/2026, pedido do Carlos) ----------
    // A loja conversou e o cliente decidiu: registra o acordo do Feirao e manda o Pix. So as condicoes do Feirao, com os
    // valores calculados AQUI (a tela manda so a opcao). Mesmas contas do whatsapp-webhook (oferta/tratarAcordo).
    // Fora das 24h da Meta o acordo e registrado e a mensagem com o Pix volta para a loja copiar e mandar.
    if (action === "fechar_acordo") {
      const cid = String(body.customer_id || ""), opcao = String(body.opcao || "");
      if (!/^[0-9a-f-]{36}$/i.test(cid) || !["vista", "entrada", "sem"].includes(opcao)) return json({ ok: false, error: "Escolha a forma do acordo." }, 400);
      const [tn] = await supabaseFetch(`tenants?id=eq.${tenant.id}&select=cobranca_nova`);
      if (!tn?.cobranca_nova) return json({ ok: false, error: "Acordo do Feirão não está ligado nesta loja." }, 400);
      const [cli] = await supabaseFetch(`customers?id=eq.${cid}&tenant_id=eq.${tenant.id}&select=id,name,phone,whatsapp`);
      if (!cli) return json({ ok: false, error: "Cliente não encontrado nesta loja." }, 400);
      const o = await supabaseFetch("rpc/cobranca_oferta", { method: "POST", body: JSON.stringify({ p_tenant: tenant.id, p_customer: cid }) });
      if (!o?.ativo) return json({ ok: false, error: "Não tem Feirão hoje." }, 400);
      if (!o.qtd) return json({ ok: false, error: "Este cliente não tem parcela vencida que entre no Feirão." }, 400);
      const r2 = (v: number) => Math.round(v * 100) / 100, brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      const original = Number(o.original), juros = Number(o.juros || 0), atualizado = r2(original + juros), vista = Number(o.vista);
      const nE = Math.max(1, Math.min(4, Math.floor(original / 100))), nS = Math.max(1, Math.min(4, Math.floor(atualizado / 100)));
      const pE = Math.floor((original / nE) * 100) / 100, pS = Math.floor((atualizado / nS) * 100) / 100;
      if (opcao === "entrada" && nE <= 1) return json({ ok: false, error: "Para esse valor o acordo é só à vista ou sem entrada." }, 400);

      const digitos = String(cli.whatsapp || cli.phone || "").replace(/\D/g, "");
      const para = digitos.length < 10 ? "" : digitos.startsWith("55") && digitos.length >= 12 ? digitos : `55${digitos}`;
      const amanha = new Date(Date.now() + 864e5), dataBR = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Manaus" });
      const campos = { parcelas_originais: o.ids, valor_original: original, valor_juros: juros, valor_vista: vista, aceito_em: new Date().toISOString(),
        validade: o.fim, status: "aguardando_pagamento", obs: `fechado na conversa por ${profile.full_name || "loja"}`,
        ...(opcao === "vista" ? { tipo: "vista", n_parcelas: 1, valor_parcela: vista, valor_acordo: vista, pix_valor: vista, expira_em: amanha.toISOString() }
          : opcao === "entrada" ? { tipo: "entrada", n_parcelas: nE, valor_parcela: pE, valor_acordo: original, pix_valor: pE, expira_em: amanha.toISOString() }
          : { tipo: "sem_entrada", n_parcelas: nS, valor_parcela: pS, valor_acordo: atualizado, pix_valor: pS, expira_em: null }) };
      // Aproveita o acordo aberto do cliente (oferta, escolhendo ou Pix que nao pagou); sem nenhum, cria.
      const abertos = await supabaseFetch(`cobranca_acordos?tenant_id=eq.${tenant.id}&customer_id=eq.${cid}&status=in.(ofertado,escolhendo,aguardando_pagamento)&select=id&order=created_at.desc&limit=1`);
      const aberto = Array.isArray(abertos) ? abertos[0] : null;
      const salvo = await supabaseFetch(aberto ? `cobranca_acordos?id=eq.${aberto.id}&status=in.(ofertado,escolhendo,aguardando_pagamento)` : "cobranca_acordos", {
        method: aberto ? "PATCH" : "POST", headers: { Prefer: "return=representation" },
        body: JSON.stringify(aberto ? campos : { ...campos, tenant_id: tenant.id, customer_id: cid, phone: para || null }) });
      const acordo = Array.isArray(salvo) ? salvo[0] : null;
      if (!acordo?.id) return json({ ok: false, error: "Não foi possível registrar o acordo. Atualize a tela e tente de novo." }, 400);
      if (opcao === "sem") {
        const f = await supabaseFetch("rpc/cobranca_fechar_acordo", { method: "POST", body: JSON.stringify({ p_acordo: acordo.id, p_por: profile.full_name || "loja" }) });
        if (!f?.ok) return json({ ok: false, error: "O acordo foi registrado, mas o carnê não foi criado: " + (f?.message || "erro") }, 400);
      }
      await supabaseFetch(`cobranca_respostas?tenant_id=eq.${tenant.id}&customer_id=eq.${cid}&status=eq.pendente&intencao=in.(falar_loja,nao_consigo,pagar_vista,parcelar)`, {
        method: "PATCH", headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "resolvido", resolvido_em: new Date().toISOString(), resolvido_por: profile.full_name || "loja" }) });

      const nome = String(cli.name || "").trim().split(/\s+/)[0];
      const texto = opcao === "vista"
        ? `Combinado${nome ? ", " + nome : ""}! Acordo do Feirão Limpa Nome: ${brl(vista)} à vista no Pix, até ${dataBR(amanha)}. Quando pagar, responda PAGUEI.\n\n🎁 Quitando o acordo, você ganha 10% de desconto num óculos novo aqui na loja.`
        : opcao === "entrada"
        ? `Combinado${nome ? ", " + nome : ""}! Acordo do Feirão Limpa Nome: entrada de ${brl(pE)} no Pix, até ${dataBR(amanha)}. Depois, ${nE - 1}x de ${brl(pE)} por mês, sem juros. Quando pagar a entrada, responda PAGUEI.`
        : `Combinado${nome ? ", " + nome : ""}! Seu acordo do Feirão Limpa Nome ficou em ${nS}x de ${brl(pS)}. A 1ª vence em ${dataBR(new Date(Date.now() + 7 * 864e5))} e as outras todo mês no mesmo dia. Se quiser já pagar a 1ª, use o Pix.`;
      const [ss] = await supabaseFetch(`store_settings?tenant_id=eq.${tenant.id}&select=pix_key,name`);
      const chave = String(ss?.pix_key || "").trim(), valorPix = Number(campos.pix_valor);
      const nomePix = String(ss?.name || tenant.company_name || "Loja").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const codigo = chave ? pixEMV(chave, valorPix, nomePix) : "";
      const copiar = codigo ? `${texto}\n\nPix copia e cola:\n${codigo}` : texto;

      // Envio: a Meta so aceita mensagem livre ate 24h depois da ultima mensagem do cliente.
      let enviado = false, motivo = "";
      try {
        if (!para) motivo = "cliente sem WhatsApp no cadastro";
        else if (!usaMeta) {
          if (!tenant.whatsapp_instance_name) motivo = "WhatsApp não conectado";
          else { const r = await enviarMensagem({ canal: "evolution", instance: tenant.whatsapp_instance_name }, para, { texto, ...(chave ? { pix: { chave, nome: nomePix, valor: valorPix } } : {}) } as any); enviado = r.ok; motivo = r.error || ""; }
        } else {
          const cred = await credenciaisMeta(tenant.id);
          const ult = await supabaseFetch(`whatsapp_mensagens?tenant_id=eq.${tenant.id}&direcao=eq.in&phone=like.*${para.slice(-8)}&created_at=gte.${new Date(Date.now() - 23.9 * 3600e3).toISOString()}&select=id,phone&order=created_at.desc&limit=1`);
          if (!cred) motivo = "WhatsApp oficial não configurado";
          else if (!Array.isArray(ult) || !ult.length) motivo = "passou de 24h da última mensagem do cliente";
          else {
            const dest = ult[0].phone;
            const mandar = async (corpo: any, tela: string) => {
              const res = await fetch(`${META_GRAPH_BASE}/${cred.phoneId}/messages`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${cred.token}` },
                body: JSON.stringify({ messaging_product: "whatsapp", to: dest, ...corpo }), signal: AbortSignal.timeout(20000) });
              const d = await res.json().catch(() => ({}));
              await supabaseFetch("whatsapp_mensagens", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({
                tenant_id: tenant.id, phone: dest, direcao: "out", tipo: corpo.type, texto: tela, meta_message_id: d?.messages?.[0]?.id || null,
                status: res.ok ? "sent" : "failed", erro: res.ok ? null : String(d?.error?.message || res.status).slice(0, 200), enviado_por: profile.full_name || "loja", lida: true }) });
              if (!res.ok) motivo = String(d?.error?.message || `HTTP ${res.status}`);
              return res.ok;
            };
            let midia = "";
            if (codigo) {
              try {
                const url: string = await QRCode.toDataURL(codigo, { errorCorrectionLevel: "M", margin: 2, width: 480 });
                const form = new FormData();
                form.append("messaging_product", "whatsapp"); form.append("type", "image/png");
                form.append("file", new Blob([Uint8Array.from(atob(url.split(",")[1]), (c) => c.charCodeAt(0))], { type: "image/png" }), "pix.png");
                const up = await fetch(`${META_GRAPH_BASE}/${cred.phoneId}/media`, { method: "POST", headers: { Authorization: `Bearer ${cred.token}` }, body: form, signal: AbortSignal.timeout(20000) });
                midia = (await up.json().catch(() => ({})))?.id || "";
              } catch { /* sem a imagem vai o texto com o codigo */ }
            }
            enviado = midia ? await mandar({ type: "image", image: { id: midia, caption: texto } }, "[imagem Pix] " + texto) : await mandar({ type: "text", text: { body: texto } }, texto);
            if (enviado && codigo) enviado = await mandar({ type: "text", text: { body: codigo } }, codigo);
          }
        }
      } catch (e) { enviado = false; motivo = motivo || String(e).slice(0, 120); }
      return json({ ok: true, acordo: acordo.id, enviado, motivo: enviado ? undefined : motivo, copiar, telefone: para });
    }

    // ---------- COMPROVANTE EM PDF (recibo de parcela / termo de quitacao) ----------
    // O PDF e gerado na janela do documento (mesmo do "Baixar PDF") e chega aqui em base64.
    // Evolution: vai como documento com legenda. Meta: tenta o documento direto (vale ate 24h
    // depois da ultima mensagem do cliente); fora da janela, usa o modelo comprovante_pagamento.
    if (action === "send_document") {
      const numero = String(body.phone || "").replace(/\D/g, "");
      const b64 = String(body.base64 || "");
      const arquivo = String(body.filename || "comprovante.pdf").replace(/[^\w.\-]/g, "_").slice(0, 80);
      const nome = String(body.customer_name || "cliente").split(" ")[0];
      const descricao = String(body.descricao || "comprovante de pagamento").slice(0, 200);
      const loja = tenant.company_name || "nossa loja";
      if (!numero || numero.length < 10) return json({ ok: false, error: "cliente sem WhatsApp cadastrado" }, 400);
      if (!b64 || b64.length > 9_000_000) return json({ ok: false, error: "PDF inválido ou grande demais" }, 400);
      const para = numero.startsWith("55") ? numero : `55${numero}`;
      const legenda = `Olá, ${nome}! Aqui é da ${loja}. Segue o seu ${descricao}, em PDF. Obrigado pela confiança!`;
      let metaId: string | null = null;
      let erroEnvio: string | null = null;

      if (usaMeta) {
        const cred = await credenciaisMeta(tenant.id);
        if (!cred) return json({ ok: false, error: "WhatsApp Business API não configurado nesta ótica" }, 400);
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const form = new FormData();
        form.append("messaging_product", "whatsapp");
        form.append("type", "application/pdf");
        form.append("file", new Blob([bytes], { type: "application/pdf" }), arquivo);
        const up = await fetch(`${META_GRAPH_BASE}/${cred.phoneId}/media`, { method: "POST", headers: { Authorization: `Bearer ${cred.token}` }, body: form });
        const upd = await up.json().catch(() => ({}));
        if (!up.ok || !upd?.id) return json({ ok: false, error: upd?.error?.message || `falha ao subir o PDF (HTTP ${up.status})` }, 502);
        const enviar = (payload: unknown) => fetch(`${META_GRAPH_BASE}/${cred.phoneId}/messages`, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${cred.token}` },
          body: JSON.stringify(payload),
        }).then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }));
        // 26/10/2026: fora da janela de 24h a Meta ACEITA o documento livre e so depois avisa a falha (131047, pelo
        // webhook) - o envio direto nunca chegava. Agora: se o cliente nao mandou mensagem nas ultimas 24h, vai
        // direto pelo modelo aprovado. Compara os 8 ultimos digitos (o wa_id pode vir sem o 9 do celular).
        const desde = new Date(Date.now() - 23.5 * 3600e3).toISOString();
        const recebidas = await supabaseFetch(`whatsapp_mensagens?tenant_id=eq.${tenant.id}&direcao=eq.in&phone=like.*${para.slice(-8)}&created_at=gte.${desde}&select=id&limit=1`);
        const janelaAberta = Array.isArray(recebidas) && recebidas.length > 0;
        const viaModelo = () => enviar({ messaging_product: "whatsapp", to: para, type: "template", template: {
            name: "comprovante_pagamento", language: { code: "pt_BR" },
            components: [
              { type: "header", parameters: [{ type: "document", document: { id: upd.id, filename: arquivo } }] },
              { type: "body", parameters: [nome, loja, descricao].map((t) => ({ type: "text", text: t })) },
            ] } });
        let r = janelaAberta
          ? await enviar({ messaging_product: "whatsapp", to: para, type: "document", document: { id: upd.id, filename: arquivo, caption: legenda } })
          : await viaModelo();
        if (!janelaAberta && !r.ok && /template|132001/i.test(JSON.stringify(r.d))) {
          erroEnvio = "O cliente não mandou mensagem nas últimas 24h e o modelo de comprovante ainda está em aprovação na Meta. Tente de novo em breve.";
        }
        const cod = r.d?.error?.code;
        if (janelaAberta && !r.ok && (cod === 131047 || cod === 131026)) {
          r = await enviar({ messaging_product: "whatsapp", to: para, type: "template", template: {
            name: "comprovante_pagamento", language: { code: "pt_BR" },
            components: [
              { type: "header", parameters: [{ type: "document", document: { id: upd.id, filename: arquivo } }] },
              { type: "body", parameters: [nome, loja, descricao].map((t) => ({ type: "text", text: t })) },
            ] } });
          if (!r.ok && /template|132001/i.test(JSON.stringify(r.d))) {
            erroEnvio = "O cliente não mandou mensagem nas últimas 24h e o modelo de comprovante ainda está em aprovação na Meta. Tente de novo em breve.";
          }
        }
        if (r.ok) metaId = r.d?.messages?.[0]?.id || null;
        else if (!erroEnvio) erroEnvio = r.d?.error?.message || "falha ao enviar";
      } else {
        if (!tenant.whatsapp_instance_name) return json({ ok: false, error: "WhatsApp nao conectado nesta ótica" }, 400);
        const r = await evolutionFetch(`/message/sendMedia/${tenant.whatsapp_instance_name}`, "POST", {
          number: para, mediatype: "document", mimetype: "application/pdf", media: b64, fileName: arquivo, caption: legenda,
        });
        if (!r.ok) erroEnvio = `HTTP ${r.status}: ${JSON.stringify(r.data).slice(0, 200)}`;
      }

      await supabaseFetch("whatsapp_mensagens", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          tenant_id: tenant.id, phone: para, direcao: "out", tipo: "document", texto: `[documento] ${arquivo} — ${legenda}`.slice(0, 4000),
          meta_message_id: metaId, status: erroEnvio ? "failed" : "sent", erro: erroEnvio,
          enviado_por: profile.full_name || null, lida: true,
        }),
      });
      if (erroEnvio) return json({ ok: false, error: erroEnvio }, 400);
      return json({ ok: true });
    }

    if (action === "log_manual_local") {
      // Registra que o usuario clicou no botao de abrir o WhatsApp Web/app
      // manualmente (nao via robo). Identico nos dois canais — nao depende
      // de Evolution nem de Meta.
      if (!body.parcela_id) return json({ ok: false, error: "parcela_id obrigatorio" }, 400);
      const numero = String(body.phone || "").replace(/\D/g, "");
      const logResult = await supabaseFetch("whatsapp_triggers_log?on_conflict=tenant_id,trigger_type,reference_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({
          tenant_id: tenant.id,
          trigger_type: body.trigger_type || "cobranca_manual_local",
          reference_id: String(body.reference_id || body.parcela_id),
          customer_id: body.customer_id || null,
          phone: numero ? (numero.startsWith("55") ? numero : `55${numero}`) : null,
          success: true,
          error_message: null,
          sent_at: new Date().toISOString(),
        }),
      });
      if (!Array.isArray(logResult) || logResult.length === 0) {
        return json({ ok: false, error: "falha ao salvar no historico", detalhe: logResult }, 500);
      }
      return json({ ok: true });
    }

    // A partir daqui, só o Dono (master) pode alterar a conexão
    if (profile.role !== "master") {
      return json({ error: "apenas o dono da ótica pode gerenciar o WhatsApp" }, 403);
    }

    // ---------- CONNECT ----------
    if (action === "connect") {
      if (usaMeta) {
        // Nao existe QR Code no canal Meta — a "conexao" e o Phone ID +
        // Token (secret global) estarem validos. So confirmamos que
        // funcionam de verdade, chamando a Graph API.
        const cred = await credenciaisMeta(tenant.id);
        if (!cred) {
          return json({ error: "Cadastre o Phone ID em Configuração > Integrações antes de conectar", qrcode: null }, 400);
        }
        const r = await fetch(`${META_GRAPH_BASE}/${cred.phoneId}?fields=display_phone_number,verified_name`, {
          headers: { Authorization: `Bearer ${cred.token}` },
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          return json({ error: data?.error?.message || "credenciais inválidas", qrcode: null }, 400);
        }
        return json({ instance: cred.phoneId, qrcode: null, numero: data?.display_phone_number, ja_conectado: true });
      }

      let instanceName = tenant.whatsapp_instance_name;

      if (!instanceName) {
        instanceName = `optiflow-${tenant.id}`;
        const created = await evolutionFetch("/instance/create", "POST", {
          instanceName,
          integration: "WHATSAPP-BAILEYS",
          qrcode: true,
        });
        if (!created.ok) {
          return json({ error: "falha ao criar instância no WhatsApp", detalhe: created.data }, 500);
        }
        await supabaseFetch(`tenants?id=eq.${tenant.id}`, {
          method: "PATCH",
          headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ whatsapp_instance_name: instanceName }),
        });
        const qrcode = created.data?.qrcode;
        if (qrcode?.base64) {
          return json({ instance: instanceName, qrcode: qrcode.base64 });
        }
      }

      const r = await evolutionFetch(`/instance/connect/${instanceName}`, "GET");
      const qrcode = r.data?.base64 || r.data?.qrcode?.base64;
      if (!qrcode) {
        return json({ error: "QR Code ainda não disponível, tente novamente em alguns segundos", detalhe: r.data }, 202);
      }
      return json({ instance: instanceName, qrcode });
    }

    // ---------- DISCONNECT ----------
    if (action === "disconnect") {
      if (usaMeta) {
        return json({ error: "Não há sessão para desconectar. Para desativar, remova o Phone ID em Configuração > Integrações." }, 400);
      }
      if (!tenant.whatsapp_instance_name) return json({ error: "nenhuma instância conectada" }, 400);
      await evolutionFetch(`/instance/logout/${tenant.whatsapp_instance_name}`, "DELETE");
      return json({ ok: true });
    }

    return json({ error: "ação desconhecida" }, 400);
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}