// Entende o que o cliente ESCREVE quando esta escolhendo a forma do acordo do Feirao (23/12/2026, ok do Carlos: caso
// Sideneide, que escreveu "Esse de 3 vezes" e "117,00" em vez de tocar no botao). So regras, sem IA. Funcao pura.
export type Escolha = "vista" | "entrada" | "sem" | "opcoes" | "sim" | "nao" | "loja" | "ignorar" | null;
export interface Numeros { vista: number; nE: number; pE: number; nS: number; pS: number; original: number; atualizado: number }

export const limpar = (t: string) => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9,. ]+/g, " ").replace(/\s+/g, " ").trim();

const EXTENSO: Record<string, number> = { uma: 1, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, dez: 10, doze: 12 };

// "117", "117,00", "1.234,50" -> numero. null = nao e um valor.
function valores(t: string): number[] {
  return (t.match(/\d[\d.]*(?:,\d{1,2})?/g) || []).map((x) => {
    const y = x.replace(/\.$/, "");
    return Number(/^\d+\.\d{1,2}$/.test(y) ? y : y.replace(/\./g, "").replace(",", "."));
  }).filter((n) => n > 0);
}

export function entenderEscolha(texto: string, o: Numeros, proposta: string | null): Escolha {
  const t = limpar(texto);
  if (!t) return "ignorar"; // so emoji
  if (/\b(telefone|ligar|liga|ligue|ligacao|me chama|atendente|pessoalmente|ir ai|ir na loja|vou na loja|passo ai|passar ai|falar com (a|o|alguem|voces))\b/.test(t)) return "loja";

  const curta = t.split(" ").length <= 5;
  const nega = /\b(nao|nem)\b/.test(t);
  if (proposta && proposta !== "opcoes" && curta) {
    if (!nega && !/\b(mas|so que|se)\b/.test(t) && /^(sim|s|confirmo|confirmado|confirma|isso|exato|pode ser|pode|ok|okay|fechado|fechar|quero|certo|aceito|ta bom|ta certo|combinado|beleza|blz)\b/.test(t) &&
        !/\d/.test(t)) return "sim";
    if (/^(nao|n)\b/.test(t)) return "nao";
  }
  // Frase com "nao" pode querer dizer o contrario da palavra-chave ("nao tenho a entrada"): nao adivinha.
  if (nega) return /\bsem entrada\b|\bnao (tenho|quero|consigo)( dar| pagar)?( a| uma)? entrada\b/.test(t) ? "sem" : null;

  if (/\bsem (a )?entrada\b/.test(t)) return "sem";
  if (/\bcom (a )?entrada\b|\b(dar|dou|pago|pagar) (a |uma )?entrada\b|^entrada$/.test(t)) return "entrada";
  if (/\ba ?vista\b|\bavista\b|\btudo de uma vez\b|\bpagar tudo\b|\bquitar\b/.test(t) && !/\?/.test(texto)) return "vista";

  // "esse de 3 vezes", "3x", "em tres vezes"
  const mv = t.match(/\b(\d{1,2}|uma|duas|tres|quatro|cinco|seis|dez|doze) ?(x|vez|vezes|parcelas?)\b/);
  if (mv) {
    const n = EXTENSO[mv[1]] ?? Number(mv[1]);
    if (n === 1) return "vista";
    if (n === o.nE - 1) return "entrada"; // na mensagem aparece "entrada + 3x"
    if (n === o.nS) return "sem";         // na mensagem aparece "4x de ..."
    return "opcoes";                      // numero de vezes que nao existe na oferta: mostra o que existe
  }
  const igual = (a: number, b: number) => a === b || a === Math.floor(b);
  if (curta) {
    const achou = new Set<Escolha>();
    for (const v of valores(t)) {
      if (igual(v, o.vista)) achou.add("vista");
      if (igual(v, o.pE) || igual(v, o.original)) achou.add("entrada");
      if (igual(v, o.pS) || igual(v, o.atualizado)) achou.add("sem");
    }
    if (achou.size === 1) return [...achou][0];
    if (achou.size > 1) return "opcoes";
  }
  if (/\b(diminu\w*|desconto|abaix\w*|baixar|menor|menos|mais barato|como (eu )?(posso |faco (pra|para) |faz (pra|para) )?pag\w*|como funciona|qual (o )?valor|quanto (fica|e|da|custa|vou pagar)|opco\w*|formas?|chave pix|manda o pix|qual o pix|pagar menos|parcel\w*)\b/.test(t)) return "opcoes";
  if (/^(oi|ola|bom dia|boa tarde|boa noite|obrigad[oa]|obg|valeu|ok|okay|certo|ta bom|amem|vou ver|vou pensar|depois (eu )?vejo|ta|blz|beleza)( .{0,15})?$/.test(t)) return "ignorar";
  return null;
}
