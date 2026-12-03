// Teste da lista da viagem (Etapa 4, 03/12/2026). Rodar: node --no-warnings scripts/teste-viagem-lentes.mjs
import assert from "node:assert/strict";
import { montarViagem, olhosDaOs, grauNum } from "../supabase/functions/centofin-sync/viagem.ts";

assert.equal(grauNum("−1,30"), -1.25);
assert.equal(grauNum(""), null);
assert.deepEqual(olhosDaOs({ tipo: "vs", od_esf: "-1", od_cil: "0.5", oe_esf: null, oe_cil: null, od_adicao: null, oe_adicao: null }),
  [{ esf: -0.5, cil: -0.5, adicao: 0, olho: "" }]);   // transposição: -1 +0,50 = -0,50 -0,50

const tipos = new Map([["vs", "vs"], ["mf", "mf"], ["br", "mf"]]);
const G = (product_id, esf, quantidade, extra = {}) => ({ product_id, esf, cil: 0, adicao: 0, olho: "", quantidade, ...extra });
const v = montarViagem({
  tipos, minimo: { vs: 2, mf: 1 },
  certa: [G("vs", -1, 1),            // contou 1 -> mínimo 2
          G("vs", -2, 2),            // tem 2: nada
          G("vs", -3, 3),            // contou 3, tem 0: falta 3, casa só 1
          G("mf", 1, 0, { adicao: 2, olho: "R" })],   // contou 0 -> mínimo 1
  loja: [G("vs", -1, 1), G("vs", -2, 2), G("vs", -3, 0), G("vs", 4, -1)],   // +4 ficou -1 (vendeu sem ter)
  casa: [G("vs", -1, 5), G("vs", -3, 1), G("vs", 4, 3), G("mf", 1, 2, { adicao: 2, olho: "R" }),
         G("br", 1.5, 1, { adicao: 2, olho: "R" })],
  osCasa: [{ os_number: 9200, product_id: "br", tipo: "mf", od_esf: "1,5", od_cil: null, od_adicao: "2", oe_esf: "1.5", oe_cil: null, oe_adicao: "2" }],
});
const L = (pid, esf, olho = "") => v.linhas.find((l) => l.product_id === pid && l.esf === esf && l.olho === olho);
assert.equal(v.linhas[0].motivo, "os");                                       // OS primeiro
assert.deepEqual([L("br", 1.5, "R").leve, L("br", 1.5, "R").semCasa], [1, 0]);
assert.deepEqual([L("br", 1.5, "L").leve, L("br", 1.5, "L").semCasa], [0, 1]); // não tem o L em casa
assert.deepEqual(L("br", 1.5, "R").os, ["9200"]);
assert.deepEqual([L("vs", -1).certa, L("vs", -1).falta, L("vs", -1).leve], [2, 1, 1]);
assert.equal(L("vs", -2), undefined);
assert.deepEqual([L("vs", -3).falta, L("vs", -3).leve, L("vs", -3).semCasa], [3, 1, 2]);
assert.deepEqual([L("vs", 4).certa, L("vs", 4).falta, L("vs", 4).leve], [0, 1, 1]);
assert.deepEqual([L("mf", 1, "R").certa, L("mf", 1, "R").leve], [1, 1]);
assert.deepEqual([v.leve, v.semCasa, v.graus, v.osEsperando], [5, 3, 6, 1]);

// casa dividida: a OS tem prioridade sobre a prateleira no mesmo grau
const w = montarViagem({ tipos, minimo: { vs: 2, mf: 1 }, certa: [G("vs", 0.5, 2)], loja: [G("vs", 0.5, 0)], casa: [G("vs", 0.5, 1)],
  osCasa: [{ os_number: 1, product_id: "vs", tipo: "vs", od_esf: "0.5", oe_esf: null }] });
assert.deepEqual(w.linhas.map((l) => [l.motivo, l.leve, l.semCasa]), [["os", 1, 0], ["prateleira", 0, 2]]);
console.log("teste-viagem-lentes: OK");

// ---- carregarViagem + clienteRest, com um banco de mentira atrás da API REST ----
import { carregarViagem, clienteRest } from "../supabase/functions/centofin-sync/viagem.ts";
const T = "t1";
const banco = {
  lentes_viagem: [{ tenant_id: T, minimo_vs: 2, minimo_mf: 1, fixado_em: "2026-12-21T20:00:00Z" }],
  lentes_grade_produto: [{ tenant_id: T, product_id: "vs", tipo: "vs" }],
  lab_produto: [{ tenant_id: T, product_id: "vs", tipo: "vs" }, { tenant_id: T, product_id: "br", tipo: "mf" }],
  lentes_quantidade_certa: [G("vs", -1, 1), G("vs", -2, 2)].map((x) => ({ ...x, tenant_id: T })),
  lentes_grade: [G("vs", -1, 0), G("vs", -2, 2)].map((x) => ({ ...x, tenant_id: T })),
  lab_grade: [G("vs", -1, 4), G("br", 1, 1, { adicao: 2, olho: "R" })].map((x) => ({ ...x, tenant_id: T })),
  lab_envios: [{ tenant_id: T, loja: "castanho", desfeito: false, created_at: "2026-12-23T12:00:00Z" }],
  lentes_fornecedor_fora: [],
  os_itens: [{ tenant_id: T, os_id: "a", product_id: "br", quantidade: 1, created_at: "2026-12-24T12:00:00Z" },
             { tenant_id: T, os_id: "b", product_id: "br", quantidade: 1, created_at: "2026-12-24T12:00:00Z" },
             { tenant_id: T, os_id: "c", product_id: "br", quantidade: 1, created_at: "2026-12-20T12:00:00Z" }],   // antes da última viagem
  service_orders: [
    { tenant_id: T, id: "a", os_number: 9300, status: "entregue", lab_name: "evangelista", created_at: "2026-12-24T12:00:00Z", od_esf: "1", od_adicao: "2", oe_esf: null },
    { tenant_id: T, id: "b", os_number: 9301, status: "entregue", lab_name: "ALTOS", created_at: "2026-12-24T12:00:00Z", od_esf: "1", od_adicao: "2" },
    { tenant_id: T, id: "c", os_number: 9299, status: "entregue", lab_name: "", created_at: "2026-12-20T12:00:00Z", od_esf: "1", od_adicao: "2" }],
};
const urls = [];
const falso = async (url, init) => {
  urls.push(url);
  const u = new URL(url); const tab = u.pathname.split("/").pop();
  let rows = [...(banco[tab] || [])];
  for (const [c, v] of u.searchParams) {
    if (["select", "order", "limit"].includes(c)) continue;
    const [op, ...r] = v.split("."); const val = r.join(".");
    if (op === "eq") rows = rows.filter((x) => String(x[c]) === val);
    if (op === "gte") rows = rows.filter((x) => String(x[c]) >= val);
    if (op === "in") { const vs = val.slice(1, -1).split(","); rows = rows.filter((x) => vs.includes(String(x[c]))); }
  }
  const o = u.searchParams.get("order"); if (o) { const [c, d] = o.split("."); rows.sort((x, y) => (x[c] < y[c] ? -1 : 1) * (d === "desc" ? -1 : 1)); }
  const lim = u.searchParams.get("limit"); if (lim) rows = rows.slice(0, +lim);
  const rg = init?.headers?.Range; if (rg) { const [a, b] = rg.split("-").map(Number); rows = rows.slice(a, b + 1); }
  return new Response(JSON.stringify(rows), { status: 200 });
};
const sb = clienteRest("https://x.supabase.co", { apikey: "k" }, falso);
const r = await carregarViagem(sb, T);
assert.equal(r.ligada, true);
assert.equal(r.desde, "2026-12-23T12:00:00Z");                                  // desde a última viagem
assert.deepEqual(r.viagem.linhas.map((l) => [l.motivo, l.product_id, l.esf, l.olho, l.leve, l.semCasa, l.os.join()]),
  [["os", "br", 1, "R", 1, 0, "9300"], ["prateleira", "vs", -1, "", 2, 0, ""]]);   // Altos e OS antiga ficam fora
assert.ok(urls.every((x) => x.includes("tenant_id=eq.t1")));
banco.lentes_viagem[0].fixado_em = null;
assert.deepEqual(await carregarViagem(sb, T), { ligada: false });
console.log("teste-viagem-lentes (banco): OK");
