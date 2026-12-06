-- 06/12/2026. Carlos: "Quero que comesse a fazer essa contagem a partir do dia 01/12 o que ficou pra traz não é pra contar
-- ... quero começar esse controle a partir do mês de Dezembro".
-- A conta do laboratório passa a começar em 01/12/2026 (vendas, "passei", óticas e compras só de dezembro em diante).
-- O dinheiro que já estava no Nubank do laboratório em 01/12 (R$ 4.626,33 = o saldo que sobrou de novembro) entra como
-- saldo inicial, para o "Saldo da conta" continuar igual ao do banco. Os lançamentos de novembro NÃO foram apagados.
-- Backup: Claude outputs/backups/20261206_antes_conta_lab_dez/
do $$
declare t uuid := '2ca58112-4498-4dfa-b6d1-550630d5c4a4'; s numeric;
begin
  select round(sum(case when tipo = 'compra' then -valor else valor end), 2) into s
    from lab_caixa_mov where tenant_id = t and data < '2026-12-01';
  if s <> 4626.33 then raise exception 'Saldo de novembro diferente do esperado: %', s; end if;
  update lab_ajustes set caixa_inicio = '2026-12-01' where tenant_id = t;
  insert into lab_caixa_mov (tenant_id, data, tipo, valor, descricao)
    values (t, '2026-12-01', 'ajuste', s, 'Saldo que já estava no Nubank em 01/12 (sobra de novembro)');
end $$;
