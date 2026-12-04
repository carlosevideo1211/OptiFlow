-- 04/12/2026, Carlos: "Sim, pode apagar". "Pagamento de fatura" (R$ 340,78) lido do extrato como "Passei" por engano.
begin;
delete from lab_caixa_mov where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4' and tipo = 'passei' and valor = 340.78
  and data = '2026-12-04' and extrato_id like 'loja:2026-12-04|34078|s|%';
delete from extrato_regras where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4' and conta = 'loja' and chave = 'pagamento de fatura';
commit;
