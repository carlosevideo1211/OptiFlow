-- 16/12/2026 (pedido do Carlos): botão "Conta separada do laboratório" em Configurações.
-- Ligado: o "Ler extrato" mostra "Conta do laboratório" e "Passei para o laboratório".
-- Castanho começa ligada (usa a conta do laboratório); as outras lojas começam desligadas.
alter table store_settings add column if not exists conta_lab_ativa boolean not null default false;
update store_settings set conta_lab_ativa = true where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4';
-- Para desfazer: alter table store_settings drop column conta_lab_ativa;
