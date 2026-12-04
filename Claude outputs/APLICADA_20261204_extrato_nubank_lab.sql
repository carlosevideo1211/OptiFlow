-- 04/12/2026, Carlos: "Pode corrigir". Extrato Nubank (conta do laboratório) 28/11 a 04/12, só o que é certo:
--   04/12 +R$ 370 Pix da OTICA EVANGELISTA (Bradesco da loja) = Passei;  03/12 -R$ 340,78 "Pagamento de fatura" = ignorar.
--   03/12 +R$ 760 (J. MOREIRA VIDEO NETO LTDA) e +R$ 1.600 (JOAO VITOR DINIZ VIDEO BATISTA): esperando o Carlos dizer o que são.
--   28/11 e 30/11: antes do início da conta (01/12), ficam de fora.
begin;
insert into lab_caixa_mov (tenant_id, data, tipo, valor, descricao, extrato_id)
values ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-12-04', 'passei', 370, 'pelo extrato (Nubank)', 'lab:2026-12-04|37000|e|otica evangelista|1')
on conflict (tenant_id, extrato_id) do nothing;
insert into extrato_regras (tenant_id, conta, chave, acao, categoria)
values ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'lab', 'pagamento de fatura', 'ignorar', null)
on conflict (tenant_id, conta, chave) do update set acao = 'ignorar', categoria = null, updated_at = now();
commit;
-- 23:40: o Carlos já tinha lançado (23:38) "Pagamento de fatura" como "Compra do laboratório" na tela. Vale a escolha
-- dele: a regra volta para 'compra'.
update extrato_regras set acao = 'compra', categoria = null, updated_at = now()
where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4' and conta = 'lab' and chave = 'pagamento de fatura';
