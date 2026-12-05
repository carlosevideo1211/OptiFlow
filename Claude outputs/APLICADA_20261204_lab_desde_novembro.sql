-- 04/12/2026, Carlos: "Pode fazer desde 01/11". A conta do laboratório da Castanho passa a contar de 01/11/2026 (era 01/12).
-- Entram os movimentos do extrato Nubank de novembro (Josué e Ótica Solar = Solar; João e Ótica = Passei; fatura = compra)
-- e um acerto com o saldo que já estava no Nubank em 01/11 (R$ 272,40), para o saldo do sistema ser igual ao do banco.
begin;
update lab_ajustes set caixa_inicio = '2026-11-01' where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4';
insert into lab_caixa_mov (tenant_id, data, tipo, valor, descricao, extrato_id) values
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-01', 'ajuste', 272.40, 'Saldo que já estava no Nubank em 01/11', 'nubank:2026-11-01|saldo'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-09', 'compra', 266.07, 'Pagamento de fatura', 'nubank:2026-11-09|266.07|1'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-13', 'passei', 70, 'pelo extrato (Nubank, João)', 'nubank:2026-11-13|70|1'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-16', 'passei', 390, 'pelo extrato (Nubank, João)', 'nubank:2026-11-16|390|1'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-18', 'passei', 1120, 'pelo extrato (Nubank, Ótica)', 'nubank:2026-11-18|1120|1'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-26', 'passei', 700, 'pelo extrato (Nubank, João)', 'nubank:2026-11-26|700|1'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-26', 'passei', 290, 'pelo extrato (Nubank, Ótica)', 'nubank:2026-11-26|290|1'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-26', 'solar', 740, 'pelo extrato (Nubank, Ótica Solar Autazes)', 'nubank:2026-11-26|740|1'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-28', 'solar', 710, 'pelo extrato (Nubank, Josué)', 'nubank:2026-11-28|710|1'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-11-30', 'passei', 600, 'pelo extrato (Nubank, Ótica)', 'nubank:2026-11-30|600|1')
on conflict (tenant_id, extrato_id) do nothing;
-- o nome "Ótica Solar Autazes" no Nubank também é Solar
insert into extrato_regras (tenant_id, conta, chave, acao, categoria) values ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'lab', 'transferencia recebida pelo pix otica solar autazes', 'solar', null)
on conflict (tenant_id, conta, chave) do nothing;
commit;
