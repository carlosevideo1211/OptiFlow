import { createClient } from '@supabase/supabase-js';
const url = import.meta.env.VITE_SUPABASE_URL || '';
const key = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// 07/12/2026: quando o Admin abre uma loja pelo "Acessar Loja" (localStorage admin_viewing_tenant), toda chamada de
// Edge Function leva o codigo dessa loja (admin_tenant_id), e a funcao age por ela. As funcoes so aceitam esse campo
// de quem e system_admin; para qualquer outro usuario o AuthContext ja apaga admin_viewing_tenant e o servidor ignora.
// Fica no fetch do cliente porque supabase.functions cria um objeto novo a cada uso (trocar o invoke nao pegava).
// Caso real: atestado da The Opto saiu pelo WhatsApp da Otica Solar (loja do perfil do Admin) em 06/12/2026.
const fetchComLoja: typeof fetch = (entrada, init) => {
  try {
    const endereco = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    const loja = localStorage.getItem('admin_viewing_tenant');
    if (loja && endereco.includes('/functions/v1/') && typeof init?.body === 'string') {
      const corpo = JSON.parse(init.body);
      if (corpo && typeof corpo === 'object' && !Array.isArray(corpo) && !('admin_tenant_id' in corpo)) {
        init = { ...init, body: JSON.stringify({ ...corpo, admin_tenant_id: loja }) };
      }
    }
  } catch { /* corpo que nao e JSON (arquivo, formulario): vai como veio */ }
  return fetch(entrada, init);
};

export const supabase = createClient(url, key, { global: { fetch: fetchComLoja } });
