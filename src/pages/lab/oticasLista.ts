// Para onde o laboratório manda lentes: a Castanho (a loja da conta) e as óticas que compram dele (Etapa 8, 05/12/2026).
// Antes era fixo (Castanho e Solar); agora as óticas vêm da tabela lab_oticas. Sem nenhuma cadastrada, fica a Solar
// (como era). LOJAS é trocada por definirOticas quando o Laboratório abre.
import type { Otica } from './notaOtica.ts';

export type Loja = { id: string; nome: string; curto: string; whatsapp?: string | null };
const CASTANHO: Loja = { id: 'castanho', nome: 'Ótica Evangelista (Castanho)', curto: 'Castanho' };
const SOLAR: Loja = { id: 'solar', nome: 'Ótica Solar', curto: 'Solar' };

export let LOJAS: Loja[] = [CASTANHO, SOLAR];

const curto = (nome: string) => nome.replace(/^ótica\s+/i, '').trim() || nome;
export function definirOticas(os: Otica[]) {
  const ativas = os.filter(o => o.ativo !== false).sort((a, b) => a.nome.localeCompare(b.nome));
  LOJAS = [CASTANHO, ...(ativas.length ? ativas.map(o => ({ id: o.chave, nome: o.nome, curto: curto(o.nome), whatsapp: o.whatsapp })) : [SOLAR])];
}
export const nomeLoja = (id: string) => LOJAS.find(l => l.id === id)?.curto || id;
