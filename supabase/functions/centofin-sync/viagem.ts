// Lista da viagem (Etapa 4 do escritório da Castanho, 03/12/2026). Função pura: usada na aba "🧳 Viagem" do Laboratório
// (src/pages/LaboratorioLentes.tsx) e na ponte centofin-sync (resumo para o aviso de quarta e sexta no escritório).
//  - Prateleira: quantidade certa de cada grau (contada em 21/12, nunca menos que o mínimo: 1 par) - o que tem na loja.
//    Grau que ficou negativo na loja (vendeu sem ter) e não está na quantidade certa: leva o que falta para voltar a 0.
//  - OS que esperam lente que só fica em casa (Mf Br, Vs Cr...): uma lente por olho, desde a última viagem.
//  - Leva o que tem em casa; o resto sai em "não tem em casa" (comprar no fornecedor local ou esperar a compra grande).
export type Tipo = "vs" | "mf";
export interface Grau { product_id: string; esf: number | string; cil: number | string; adicao: number | string; olho: string | null; quantidade: number }
export interface OsCasa { os_number: number | string; product_id: string; tipo: Tipo; qtd?: number;
  od_esf: unknown; od_cil: unknown; od_adicao: unknown; oe_esf: unknown; oe_cil: unknown; oe_adicao: unknown }
export interface LinhaViagem { product_id: string; esf: number; cil: number; adicao: number; olho: string;
  motivo: "prateleira" | "os"; certa: number; loja: number; casa: number; falta: number; leve: number; semCasa: number; os: string[] }
export interface Viagem { linhas: LinhaViagem[]; leve: number; semCasa: number; graus: number; osEsperando: number }

const n2 = (v: unknown) => Math.round(Number(v || 0) * 100) / 100;
export const chaveGrau = (pid: string, e: unknown, c: unknown, a: unknown, o: unknown) =>
  `${pid}|${n2(e).toFixed(2)}|${n2(c).toFixed(2)}|${n2(a).toFixed(2)}|${o || ""}`;

// Mesmo jeito do grau_num do banco: aceita "−1,25", "-1.25"; arredonda para 0,25. Vazio/inválido = null.
export function grauNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const t = String(v).trim().replace(",", ".").replace("−", "-");
  if (!t) return null;
  const x = Number(t);
  return Number.isFinite(x) ? Math.round(x * 4) / 4 : null;
}

// Os dois olhos de uma OS como graus do estoque (igual ao sync_lentes_os: VS com cilindro negativo, MF por lado).
export function olhosDaOs(o: OsCasa): { esf: number; cil: number; adicao: number; olho: string }[] {
  const out: { esf: number; cil: number; adicao: number; olho: string }[] = [];
  for (const [lado, e0, c0, a0] of [["R", o.od_esf, o.od_cil, o.od_adicao], ["L", o.oe_esf, o.oe_cil, o.oe_adicao]] as const) {
    let e = grauNum(e0);
    if (e === null) continue;
    let c = grauNum(c0) ?? 0, a = 0;
    if (o.tipo === "vs") { if (c > 0) { e = e + c; c = -c; } }
    else { c = 0; a = grauNum(a0) ?? 0; }
    out.push({ esf: e, cil: c, adicao: a, olho: o.tipo === "mf" ? lado : "" });
  }
  return out;
}

// Cliente mínimo no jeito do supabase-js (só o que carregarViagem usa), pela API REST com a chave da ponte.
// deno-lint-ignore no-explicit-any
export function clienteRest(SUPABASE_URL: string, H: Record<string, string>, buscar: typeof fetch = fetch): any {
  const q = (tabela: string) => {
    const f: string[] = []; let sel = "*", ord = "", lim = "", rng: [number, number] | null = null;
    // deno-lint-ignore no-explicit-any
    const b: any = {
      select(s: string) { sel = s.replace(/\s+/g, ""); return b; },
      eq(c: string, v: unknown) { f.push(`${c}=eq.${encodeURIComponent(String(v))}`); return b; },
      gte(c: string, v: unknown) { f.push(`${c}=gte.${encodeURIComponent(String(v))}`); return b; },
      in(c: string, vs: unknown[]) { f.push(`${c}=in.(${vs.map((v) => encodeURIComponent(String(v))).join(",")})`); return b; },
      order(c: string, o?: { ascending?: boolean }) { ord = `&order=${c}.${o?.ascending === false ? "desc" : "asc"}`; return b; },
      limit(n: number) { lim = `&limit=${n}`; return b; },
      range(de: number, ate: number) { rng = [de, ate]; return b; },
      async maybeSingle() { const r = await b.run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      // deno-lint-ignore no-explicit-any
      then(ok: any, erro: any) { return b.run().then(ok, erro); },
      async run() {
        const r = await buscar(`${SUPABASE_URL}/rest/v1/${tabela}?select=${sel}${f.length ? "&" + f.join("&") : ""}${ord}${lim}`,
          { headers: { ...H, ...(rng ? { Range: `${rng[0]}-${rng[1]}`, "Range-Unit": "items" } : {}) } });
        if (!r.ok) return { data: null, error: { message: `${tabela}: ${r.status} ${(await r.text()).slice(0, 200)}` } };
        return { data: await r.json(), error: null };
      },
    };
    return b;
  };
  return { from: q };
}
// Lê tudo do banco e monta a lista (mesmo código na tela e na ponte). `sb` = cliente do Supabase (do usuário ou da ponte).
// Sem a migração da viagem aplicada ou sem a quantidade certa fixada: { ligada: false }.
// deno-lint-ignore no-explicit-any
export async function carregarViagem(sb: any, tenant: string): Promise<{ ligada: false } | { ligada: true; minimo: { vs: number; mf: number };
  fixado_em: string; desde: string; viagem: Viagem }> {
  const { data: cfg, error } = await sb.from("lentes_viagem").select("minimo_vs, minimo_mf, fixado_em").eq("tenant_id", tenant).maybeSingle();
  if (error || !cfg?.fixado_em) return { ligada: false };
  // deno-lint-ignore no-explicit-any
  const todas = async (q: () => any) => { const out: any[] = []; for (let de = 0; ; de += 1000) {
    const { data, error: e } = await q().range(de, de + 999); if (e) throw new Error(e.message); out.push(...(data || []));
    if (!data || data.length < 1000) return out; } };
  const [lojaProd, labProd, certa, loja, casa, ult, fora] = await Promise.all([
    sb.from("lentes_grade_produto").select("product_id, tipo").eq("tenant_id", tenant),
    sb.from("lab_produto").select("product_id, tipo").eq("tenant_id", tenant),
    todas(() => sb.from("lentes_quantidade_certa").select("product_id, esf, cil, adicao, olho, quantidade").eq("tenant_id", tenant)),
    todas(() => sb.from("lentes_grade").select("product_id, esf, cil, adicao, olho, quantidade").eq("tenant_id", tenant)),
    todas(() => sb.from("lab_grade").select("product_id, esf, cil, adicao, olho, quantidade").eq("tenant_id", tenant)),
    sb.from("lab_envios").select("created_at").eq("tenant_id", tenant).eq("loja", "castanho").eq("desfeito", false)
      .order("created_at", { ascending: false }).limit(1),
    sb.from("lentes_fornecedor_fora").select("padrao").eq("tenant_id", tenant).maybeSingle(),
  ]);
  const tipos = new Map<string, Tipo>();
  for (const r of (labProd.data || [])) tipos.set(r.product_id, r.tipo);
  for (const r of (lojaProd.data || [])) tipos.set(r.product_id, r.tipo);
  const naLoja = new Set((lojaProd.data || []).map((r: { product_id: string }) => r.product_id));
  const soCasa = [...tipos.keys()].filter((id) => !naLoja.has(id));
  const desde = [ult.data?.[0]?.created_at, cfg.fixado_em].filter(Boolean).sort().pop() as string;
  let osCasa: OsCasa[] = [];
  if (soCasa.length) {
    const its = await todas(() => sb.from("os_itens").select("os_id, product_id, quantidade").eq("tenant_id", tenant).in("product_id", soCasa)
      .gte("created_at", desde));
    const ids = [...new Set(its.map((i) => i.os_id))];
    const oss = ids.length ? await todas(() => sb.from("service_orders").select("id, os_number, status, lab_name, created_at, od_esf, od_cil, od_adicao, oe_esf, oe_cil, oe_adicao")
      .eq("tenant_id", tenant).in("id", ids)) : [];
    const padrao = new RegExp(fora.data?.padrao || "alt|elt", "i");   // fornecedor local ("Altos"): não sai de casa
    const porId = new Map(oss.filter((o) => !["orcamento", "cancelada", "cancelado"].includes(String(o.status || ""))
      && !padrao.test(String(o.lab_name || "")) && String(o.created_at) >= desde).map((o) => [o.id, o]));
    osCasa = its.filter((i) => porId.has(i.os_id)).map((i) => ({ ...porId.get(i.os_id), product_id: i.product_id,
      tipo: tipos.get(i.product_id)!, qtd: Number(i.quantidade || 1) }));
  }
  const minimo = { vs: Number(cfg.minimo_vs ?? 2), mf: Number(cfg.minimo_mf ?? 1) };
  return { ligada: true, minimo, fixado_em: cfg.fixado_em, desde,
    viagem: montarViagem({ tipos, certa, minimo, loja, casa, osCasa }) };
}

export function montarViagem(p: { tipos: Map<string, Tipo>; certa: Grau[]; minimo: { vs: number; mf: number };
  loja: Grau[]; casa: Grau[]; osCasa: OsCasa[] }): Viagem {
  const mapa = (gs: Grau[]) => { const m = new Map<string, number>(); for (const g of gs) { const k = chaveGrau(g.product_id, g.esf, g.cil, g.adicao, g.olho); m.set(k, (m.get(k) || 0) + Number(g.quantidade || 0)); } return m; };
  const loja = mapa(p.loja), casaTem = mapa(p.casa), certa = mapa(p.certa);
  const sobra = new Map<string, number>();   // o que ainda tem em casa depois do que já foi separado
  const tirarDeCasa = (k: string, q: number) => { const t = Math.max(0, sobra.has(k) ? sobra.get(k)! : (casaTem.get(k) || 0)); const l = Math.min(q, t); sobra.set(k, t - l); return l; };
  const linhas: LinhaViagem[] = [];
  const montar = (k: string, motivo: "prateleira" | "os", falta: number, extra: Partial<LinhaViagem>) => {
    const [pid, e, c, a, o] = k.split("|");
    const leve = tirarDeCasa(k, falta);
    linhas.push({ product_id: pid, esf: +e, cil: +c, adicao: +a, olho: o, motivo, certa: 0, loja: loja.get(k) || 0,
      casa: casaTem.get(k) || 0, falta, leve, semCasa: falta - leve, os: [], ...extra });
  };
  // 1) OS que esperam lente da casa (primeiro: tem cliente esperando)
  const porOs = new Map<string, { q: number; os: string[] }>();
  for (const o of p.osCasa) {
    for (const g of olhosDaOs(o)) {
      const k = chaveGrau(o.product_id, g.esf, g.cil, g.adicao, g.olho);
      const x = porOs.get(k) || { q: 0, os: [] };
      x.q += Math.max(1, Number(o.qtd || 1));
      const nome = String(o.os_number); if (!x.os.includes(nome)) x.os.push(nome);
      porOs.set(k, x);
    }
  }
  for (const [k, x] of porOs) montar(k, "os", x.q, { os: x.os });
  // 2) prateleira da loja
  const chaves = new Set<string>([...certa.keys(), ...[...loja.entries()].filter(([, q]) => q < 0).map(([k]) => k)]);
  for (const k of chaves) {
    const tipo = p.tipos.get(k.split("|")[0]);
    if (!tipo) continue;
    const alvo = certa.has(k) ? Math.max(certa.get(k) || 0, tipo === "mf" ? p.minimo.mf : p.minimo.vs) : 0;
    const falta = alvo - (loja.get(k) || 0);
    if (falta > 0) montar(k, "prateleira", falta, { certa: alvo });
  }
  linhas.sort((x, y) => (x.motivo === y.motivo ? 0 : x.motivo === "os" ? -1 : 1) || x.product_id.localeCompare(y.product_id)
    || x.esf - y.esf || x.adicao - y.adicao || x.cil - y.cil || x.olho.localeCompare(y.olho));
  return {
    linhas,
    leve: linhas.reduce((s, l) => s + l.leve, 0),
    semCasa: linhas.reduce((s, l) => s + l.semCasa, 0),
    graus: linhas.length,
    osEsperando: new Set(linhas.flatMap((l) => l.os)).size,
  };
}
