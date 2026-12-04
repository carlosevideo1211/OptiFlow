-- APLICADA em 03/12/2026 (ok do Carlos: "Pode publicar") (Etapa 1 do cronograma estoque e financeiro no OptiFlow). Aplicar só na publicação, com o ok
-- do Carlos. Só cria uma tabela nova e libera o dono a ver/mudar o nome do fornecedor local; não mexe em estoque nem venda.
--   lab_ajustes: 1 linha por loja; preço de compra do par por lente (o "custo real"), dias de entrega e reserva, meses que
--                a compra grande cobre e a data do próximo pedido.

create table if not exists lab_ajustes (
  tenant_id uuid primary key,
  precos jsonb not null default '{}'::jsonb,       -- {"Mf Foto Blu": 70, ...} (nome da lente: preço do par)
  entrega_dias integer not null default 15,
  reserva_dias integer not null default 15,
  cobrir_meses integer not null default 3,
  data_pedido date,
  updated_at timestamptz default now());
alter table lab_ajustes enable row level security;
drop policy if exists lab_ajustes_all on lab_ajustes;
create policy lab_ajustes_all on lab_ajustes for all using (tenant_id = get_tenant_id() and lab_pode())
  with check (tenant_id = get_tenant_id() and lab_pode());

-- fornecedor local (Altos): o dono passa a ver e mudar pelos Ajustes (antes só as funções liam)
drop policy if exists lentes_fornecedor_fora_dono on lentes_fornecedor_fora;
create policy lentes_fornecedor_fora_dono on lentes_fornecedor_fora for all using (tenant_id = get_tenant_id() and lab_pode())
  with check (tenant_id = get_tenant_id() and lab_pode());

-- Castanho: preços de compra e data do pedido que o Carlos deu (03/12/2026)
insert into lab_ajustes (tenant_id, precos, data_pedido) values ('2ca58112-4498-4dfa-b6d1-550630d5c4a4',
  '{"Mf Foto Blu": 70, "Mf Foto Ar": 40, "Vs Foto Blu": 35, "Vs Foto Ar": 20, "Mf Br": 45, "Vs Cr Ar": 10}', '2027-01-11')
  on conflict (tenant_id) do nothing;
