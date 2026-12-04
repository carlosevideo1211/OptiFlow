-- 04/12/2026, Carlos: "760,00 da solar todo pagamento do Josue é da otica solar e 1600,00 da evangelista e todo pagamento
-- do João é da Evangelista". Extrato Nubank do laboratório, 03/12. extrato_id no mesmo formato da tela (ler de novo não repete).
begin;
insert into lab_caixa_mov (tenant_id, data, tipo, valor, descricao, extrato_id) values
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-12-03', 'solar', 760, 'pelo extrato (Nubank, Josué)', 'lab:2026-12-03|76000|e|transferencia recebida j moreira video neto|1'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', '2026-12-03', 'passei', 1600, 'pelo extrato (Nubank, João)', 'lab:2026-12-03|160000|e|transferencia recebida pelo pix joao vitor diniz video batista|1')
on conflict (tenant_id, extrato_id) do nothing;
-- aprende os nomes: Josué = Solar pagou; João e a conta da loja = Passei
insert into extrato_regras (tenant_id, conta, chave, acao, categoria) values
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'lab', 'transferencia recebida j moreira video neto', 'solar', null),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'lab', 'transferencia recebida pelo pix joao vitor diniz video batista', 'passei', null),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'lab', 'transferencia recebida pelo pix otica evangelista', 'passei', null)
on conflict (tenant_id, conta, chave) do update set acao = excluded.acao, categoria = null, updated_at = now();
commit;
