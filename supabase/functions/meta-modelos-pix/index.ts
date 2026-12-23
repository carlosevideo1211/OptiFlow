// Funcao administrativa (so roda com o x-cron-secret): cria/consulta na Meta os
// modelos de cobranca COM PIX (imagem do QR Code no cabecalho + botao "Copiar
// codigo Pix") para o canal oficial. Uso:
//   POST ?acao=status   -> lista os modelos *_pix e a situacao de cada um
//   POST ?acao=criar    -> cria os que ainda nao existem
// O token da Meta fica so no servidor (META_WHATSAPP_TOKEN).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import QRCode from "npm:qrcode@1.5.4";

const CRON_SECRET = Deno.env.get("CRON_SECRET") || "";
const TOKEN = Deno.env.get("META_WHATSAPP_TOKEN") || "";
const V = Deno.env.get("META_GRAPH_VERSION") || "v21.0";
const G = `https://graph.facebook.com/${V}`;
// WABA "Otica Evangelista Castanho" (ver CLAUDE.md, sessao 23/09/2026).
const WABA_ID = Deno.env.get("META_WABA_ID") || "2124840844909179";

const EX = ["Maria", "R$ 150,00", "Ótica Evangelista Castanho", "15/10/2026"];
const MODELOS: { name: string; text: string; example: string[] }[] = [
  {
    name: "vencimento_proximo_pix",
    text: "Olá, {{1}}! Passando para lembrar: sua parcela de {{2}} do crediário na {{3}} vence em {{4}}. Para pagar por Pix, use o QR Code acima ou o botão abaixo. Qualquer dúvida, é só chamar por aqui!",
    example: EX,
  },
  {
    name: "vencimento_hoje_pix",
    text: "Olá, {{1}}! Sua parcela de {{2}} do crediário na {{3}} vence hoje ({{4}}). Para pagar por Pix, use o QR Code acima ou o botão abaixo. Qualquer dúvida, é só chamar por aqui!",
    example: EX,
  },
  {
    name: "vencimento_atraso5_pix",
    text: "Olá, {{1}}. Notamos que sua parcela de {{2}} do crediário na {{3}}, com vencimento em {{4}}, ainda está em aberto. Para pagar por Pix, use o QR Code acima ou o botão abaixo. Se já pagou, desconsidere esta mensagem. Qualquer dúvida ou para negociar, estamos à disposição!",
    example: EX,
  },
  {
    name: "cobranca_atraso_pix",
    text: "Olá, {{1}}. Este é um lembrete importante da {{2}}: identificamos uma parcela em atraso no valor de {{3}}, com vencimento em {{4}}. Para pagar por Pix, use o QR Code acima ou o botão abaixo. Se você já efetuou o pagamento, por favor desconsidere esta mensagem ou nos avise por aqui. Qualquer dúvida ou para negociar, estamos à disposição.",
    example: ["Maria", "Ótica Evangelista Castanho", "R$ 150,00", "15/09/2026"],
  },
];

async function gj(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const d = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, d };
}

// Imagem de exemplo do cabecalho (um QR Code qualquer), enviada pela API de
// upload da Meta; devolve o "handle" exigido na criacao do modelo.
async function handleImagemExemplo(): Promise<{ handle?: string; erro?: unknown }> {
  const app = await gj(`${G}/app?access_token=${TOKEN}`);
  if (!app.ok || !app.d?.id) return { erro: { etapa: "app", ...app } };
  const dataUrl: string = await QRCode.toDataURL("00020126EXEMPLO-DE-QR-CODE-PIX", { margin: 2, width: 480 });
  const bytes = Uint8Array.from(atob(dataUrl.split(",")[1]), (c) => c.charCodeAt(0));
  const ses = await gj(`${G}/${app.d.id}/uploads?file_name=pix.png&file_length=${bytes.length}&file_type=image/png&access_token=${TOKEN}`, { method: "POST" });
  if (!ses.ok || !ses.d?.id) return { erro: { etapa: "sessao", ...ses } };
  const up = await gj(`${G}/${ses.d.id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${TOKEN}`, file_offset: "0" },
    body: bytes,
  });
  if (!up.ok || !up.d?.h) return { erro: { etapa: "upload", ...up } };
  return { handle: up.d.h };
}

// PDF minimo (1 pagina em branco) usado como exemplo no cabecalho DOCUMENT do modelo de comprovante.
function pdfExemplo(): Uint8Array {
  const N = String.fromCharCode(10);
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>"];
  let pdf = "%PDF-1.4" + N;
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(pdf.length); pdf += (i + 1) + " 0 obj" + N + o + N + "endobj" + N; });
  const xref = pdf.length;
  pdf += "xref" + N + "0 " + (objs.length + 1) + N + "0000000000 65535 f " + N;
  pdf += offs.map((o) => String(o).padStart(10, "0") + " 00000 n " + N).join("");
  pdf += "trailer" + N + "<< /Size " + (objs.length + 1) + " /Root 1 0 R >>" + N + "startxref" + N + xref + N + "%%EOF";
  return new TextEncoder().encode(pdf);
}

async function handleArquivo(bytes: Uint8Array, nome: string, tipo: string): Promise<{ handle?: string; erro?: unknown }> {
  const app = await gj(`${G}/app?access_token=${TOKEN}`);
  if (!app.ok || !app.d?.id) return { erro: { etapa: "app", ...app } };
  const ses = await gj(`${G}/${app.d.id}/uploads?file_name=${nome}&file_length=${bytes.length}&file_type=${tipo}&access_token=${TOKEN}`, { method: "POST" });
  if (!ses.ok || !ses.d?.id) return { erro: { etapa: "sessao", ...ses } };
  const up = await gj(`${G}/${ses.d.id}`, { method: "POST", headers: { Authorization: `OAuth ${TOKEN}`, file_offset: "0" }, body: bytes });
  if (!up.ok || !up.d?.h) return { erro: { etapa: "upload", ...up } };
  return { handle: up.d.h };
}

serve(async (req) => {
  if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }
  const url = new URL(req.url);
  const acao = url.searchParams.get("acao") || "status";
  const comBotao = url.searchParams.get("botao") !== "0";

  // ?acao=assinaturas -> mostra o webhook cadastrado no app (URL, ativo, campos assinados).
  if (acao === "assinaturas") {
    const seg = Deno.env.get("META_APP_SECRET") || "";
    const app = await gj(`${G}/app?access_token=${TOKEN}`);
    const sub = await gj(`${G}/${app.d?.id}/subscriptions?access_token=${app.d?.id}|${encodeURIComponent(seg)}`);
    const lista = (sub.d?.data || []).map((x: any) => ({ objeto: x.object, url: x.callback_url, ativo: x.active, campos: (x.fields || []).map((f: any) => f.name) }));
    return new Response(JSON.stringify({ ok: sub.ok, erro: sub.ok ? undefined : sub.d?.error?.message, webhooks: lista }), { headers: { "Content-Type": "application/json" } });
  }

  // ?acao=assinar_messages -> assina o campo "messages" do webhook do app (mantem a URL ja cadastrada).
  if (acao === "assinar_messages") {
    const seg = Deno.env.get("META_APP_SECRET") || "";
    const vt = Deno.env.get("META_WEBHOOK_VERIFY_TOKEN") || "";
    const app = await gj(`${G}/app?access_token=${TOKEN}`);
    const corpo = new URLSearchParams({
      object: "whatsapp_business_account",
      callback_url: "https://fkwamdnstrbvgheosalz.supabase.co/functions/v1/whatsapp-webhook",
      verify_token: vt, fields: "messages", access_token: `${app.d?.id}|${seg}`,
    });
    const r = await gj(`${G}/${app.d?.id}/subscriptions`, { method: "POST", body: corpo });
    return new Response(JSON.stringify({ ok: r.ok, resposta: r.d }), { headers: { "Content-Type": "application/json" } });
  }

  // ?acao=segredo -> confere (sem mostrar) se o META_APP_SECRET guardado vale na Meta
  // e se o token de verificacao do webhook ja foi configurado.
  if (acao === "segredo") {
    const seg = Deno.env.get("META_APP_SECRET") || "";
    const app = await gj(`${G}/app?access_token=${TOKEN}`);
    const chk = seg && app.d?.id ? await gj(`${G}/${app.d.id}?fields=name&access_token=${app.d.id}|${encodeURIComponent(seg)}`) : null;
    return new Response(JSON.stringify({
      app_secret_tamanho: seg.length, app_secret_valido: !!chk?.ok, erro: chk && !chk.ok ? chk.d?.error?.message : undefined,
      verify_token_configurado: !!(Deno.env.get("META_WEBHOOK_VERIFY_TOKEN") || ""),
    }), { headers: { "Content-Type": "application/json" } });
  }

  // ?acao=webhook -> inscreve o app nos eventos desta conta (necessario para as
  // respostas dos clientes chegarem no whatsapp-webhook) e mostra a inscricao.
  if (acao === "webhook") {
    const ins = await gj(`${G}/${WABA_ID}/subscribed_apps`, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` } });
    const ver = await gj(`${G}/${WABA_ID}/subscribed_apps?access_token=${TOKEN}`);
    return new Response(JSON.stringify({ inscricao: ins.d, inscritos: ver.d }), { headers: { "Content-Type": "application/json" } });
  }

  const lista = await gj(`${G}/${WABA_ID}/message_templates?fields=name,status,category,language,rejected_reason,components&limit=100&access_token=${TOKEN}`);
  const existentes: any[] = lista.d?.data || [];
  const resumo = (t: any) => ({
    name: t.name, status: t.status, category: t.category, motivo: t.rejected_reason,
    componentes: (t.components || []).map((c: any) => c.type + (c.format ? ":" + c.format : "") + (c.buttons ? ":" + c.buttons.map((b: any) => b.type).join("+") : "")),
  });
  if (acao === "status") {
    return new Response(JSON.stringify({ ok: lista.ok, erro: lista.ok ? undefined : lista.d, modelos: existentes.map(resumo) }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  // ?acao=criar_comprovante -> modelo com o PDF do comprovante/quitacao no cabecalho (envio fora da janela de 24h).
  if (acao === "criar_comprovante") {
    if (existentes.some((t) => t.name === "comprovante_pagamento")) {
      return new Response(JSON.stringify({ ja_existia: true }), { headers: { "Content-Type": "application/json" } });
    }
    const doc = await handleArquivo(pdfExemplo(), "comprovante.pdf", "application/pdf");
    if (!doc.handle) return new Response(JSON.stringify({ ok: false, erro_doc: doc.erro }), { status: 500 });
    const r = await gj(`${G}/${WABA_ID}/message_templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        name: "comprovante_pagamento", language: "pt_BR", category: "UTILITY",
        components: [
          { type: "HEADER", format: "DOCUMENT", example: { header_handle: [doc.handle] } },
          { type: "BODY", text: "Olá, {{1}}! Aqui é da {{2}}. Segue o seu {{3}}, em PDF. Obrigado pela confiança!",
            example: { body_text: [["Maria", "Ótica Evangelista Castanho", "comprovante de pagamento da parcela 2/5 (R$ 150,00)"]] } },
        ],
      }),
    });
    return new Response(JSON.stringify({ ok: r.ok, status: r.status, resposta: r.d }), { headers: { "Content-Type": "application/json" } });
  }

  // ?acao=criar_retorno -> lembrete anual de exame de vista (Consultas C5, 26/10/2026). So texto; MARKETING porque a
  // Meta trata lembrete de retorno como promocional (como UTILITY seria reclassificado ou recusado).
  if (acao === "criar_retorno") {
    if (existentes.some((t) => t.name === "retorno_exame")) {
      return new Response(JSON.stringify({ ja_existia: true, modelo: resumo(existentes.find((t) => t.name === "retorno_exame")) }), { headers: { "Content-Type": "application/json" } });
    }
    const r = await gj(`${G}/${WABA_ID}/message_templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        name: "retorno_exame", language: "pt_BR", category: "MARKETING",
        components: [
          { type: "BODY", text: "Olá, {{1}}! Aqui é da {{2}}. Seu último exame de vista conosco foi em {{3}} e já faz 1 ano. Para cuidar bem da sua visão, o ideal é refazer o exame todo ano. Quer agendar? É só responder esta mensagem.",
            example: { body_text: [["Maria", "Ótica Evangelista Castanho", "26/10/2025"]] } },
        ],
      }),
    });
    return new Response(JSON.stringify({ ok: r.ok, status: r.status, resposta: r.d }), { headers: { "Content-Type": "application/json" } });
  }

  // ?acao=criar_pronto -> aviso de oculos prontos (16/12/2026). So texto, UTILITY (aviso de pedido do proprio cliente).
  if (acao === "criar_pronto") {
    const nome = "pedido_pronto";
    if (existentes.some((t) => t.name === nome)) {
      return new Response(JSON.stringify({ ja_existia: true, modelo: resumo(existentes.find((t) => t.name === nome)) }), { headers: { "Content-Type": "application/json" } });
    }
    const r = await gj(`${G}/${WABA_ID}/message_templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        name: nome, language: "pt_BR", category: "UTILITY",
        components: [
          { type: "BODY", text: "Olá, {{1}}! Aqui é da {{2}}. Seus óculos (pedido nº {{3}}) estão prontos! Pode vir buscar quando quiser. Qualquer dúvida, é só responder esta mensagem.",
            example: { body_text: [["Maria", "Ótica Evangelista Castanho", "000123"]] } },
        ],
      }),
    });
    return new Response(JSON.stringify({ ok: r.ok, status: r.status, resposta: r.d }), { headers: { "Content-Type": "application/json" } });
  }

  // ?acao=criar_acordo -> oferta de acordo do Feirao (cobranca nova, Castanho, 11/11/2026). Texto + rodape PARAR +
  // 3 botoes de resposta rapida. Pedido como UTILITY com allow_category_change (a Meta deve passar para MARKETING).
  if (acao === "criar_acordo") {
    const nome = "oferta_acordo_feirao";
    if (existentes.some((t) => t.name === nome)) {
      return new Response(JSON.stringify({ ja_existia: true, modelo: resumo(existentes.find((t) => t.name === nome)) }), { headers: { "Content-Type": "application/json" } });
    }
    const r = await gj(`${G}/${WABA_ID}/message_templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        name: nome, language: "pt_BR", category: "UTILITY", allow_category_change: true,
        components: [
          { type: "BODY", text: "Olá {{1}}, aqui é da {{2}}.\nAté {{3}} você pode quitar seu débito de R$ {{4}} por R$ {{5}} à vista no Pix, ou parcelar em até {{6}}x.\nEscolha uma opção abaixo.",
            example: { body_text: [["Maria", "Ótica Evangelista", "31/12", "840,00", "420,00", "4"]] } },
          { type: "FOOTER", text: "Responda PARAR para não receber mais mensagens." },
          { type: "BUTTONS", buttons: [
            { type: "QUICK_REPLY", text: "Pagar à vista" },
            { type: "QUICK_REPLY", text: "Parcelar" },
            { type: "QUICK_REPLY", text: "Falar com a loja" },
          ] },
        ],
      }),
    });
    return new Response(JSON.stringify({ ok: r.ok, status: r.status, resposta: r.d }), { headers: { "Content-Type": "application/json" } });
  }

  // ?acao=criar_escolha -> quem tocou "Parcelar" no Feirao e nao escolheu a forma (23/12/2026, ok do Carlos).
  // Os botoes "Com entrada" e "A vista" levam o id do acordo no payload (ver cobranca-acordo, acao=parados).
  if (acao === "criar_escolha") {
    const nome = "escolha_acordo_feirao";
    if (existentes.some((t) => t.name === nome)) {
      return new Response(JSON.stringify({ ja_existia: true, modelo: resumo(existentes.find((t) => t.name === nome)) }), { headers: { "Content-Type": "application/json" } });
    }
    const r = await gj(`${G}/${WABA_ID}/message_templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        name: nome, language: "pt_BR", category: "UTILITY", allow_category_change: true,
        components: [
          { type: "BODY", text: "Olá {{1}}, aqui é da {{2}}. Você começou a negociar seu débito e faltou só escolher a forma:\n\nCom entrada: R$ {{3}} no Pix + {{4}}, sem juros.\nÀ vista no Pix: R$ {{5}}.\n\nVale até {{6}}. Toque numa opção abaixo.",
            example: { body_text: [["Maria", "Ótica Evangelista", "117,00", "3x de R$ 117,00", "234,00", "31/12"]] } },
          { type: "FOOTER", text: "Responda PARAR para não receber mais mensagens." },
          { type: "BUTTONS", buttons: [
            { type: "QUICK_REPLY", text: "Com entrada" },
            { type: "QUICK_REPLY", text: "À vista" },
            { type: "QUICK_REPLY", text: "Falar com a loja" },
          ] },
        ],
      }),
    });
    return new Response(JSON.stringify({ ok: r.ok, status: r.status, resposta: r.d }), { headers: { "Content-Type": "application/json" } });
  }

  // ?acao=criar_aviso -> aviso interno para o dono (vigia da cobranca, 11/11/2026). UTILITY, so texto.
  if (acao === "criar_aviso") {
    const nome = "aviso_sistema";
    if (existentes.some((t) => t.name === nome)) {
      return new Response(JSON.stringify({ ja_existia: true, modelo: resumo(existentes.find((t) => t.name === nome)) }), { headers: { "Content-Type": "application/json" } });
    }
    const r = await gj(`${G}/${WABA_ID}/message_templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        name: nome, language: "pt_BR", category: "UTILITY",
        components: [
          { type: "BODY", text: "Aviso do sistema OptiFlow para {{1}}: {{2}}. Confira o sistema assim que possível.",
            example: { body_text: [["Carlos", "o WhatsApp da loja Ótica Solar desconectou às 10h"]] } },
        ],
      }),
    });
    return new Response(JSON.stringify({ ok: r.ok, status: r.status, resposta: r.d }), { headers: { "Content-Type": "application/json" } });
  }

  const img = await handleImagemExemplo();
  if (!img.handle) return new Response(JSON.stringify({ ok: false, erro_imagem: img.erro }), { status: 500 });

  const resultados: unknown[] = [];
  for (const m of MODELOS) {
    if (existentes.some((t) => t.name === m.name)) { resultados.push({ name: m.name, ja_existia: true }); continue; }
    const components: unknown[] = [
      { type: "HEADER", format: "IMAGE", example: { header_handle: [img.handle] } },
      { type: "BODY", text: m.text, example: { body_text: [m.example] } },
    ];
    if (comBotao) components.push({ type: "BUTTONS", buttons: [{ type: "ORDER_DETAILS", text: "Copy Pix code" }] });
    const r = await gj(`${G}/${WABA_ID}/message_templates`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ name: m.name, language: "pt_BR", category: "UTILITY", components }),
    });
    resultados.push({ name: m.name, ok: r.ok, status: r.status, resposta: r.d });
    if (!r.ok) break; // para no primeiro erro para ajustar antes de criar os demais
  }
  return new Response(JSON.stringify({ ok: true, com_botao: comBotao, resultados }), { headers: { "Content-Type": "application/json" } });
});
