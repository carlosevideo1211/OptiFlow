-- APLICADA em 03/12/2026 (ok do Carlos: "Pode publicar") (Etapa 2 do cronograma estoque e financeiro no OptiFlow: conta do laboratório). Aplicar só na
-- publicação, com o ok do Carlos. Só cria uma tabela nova e uma coluna nova nos Ajustes; não mexe em venda, OS nem estoque.
--   lab_caixa_mov: o que o dono anota na conta do laboratório (passei | solar | compra | ajuste). Controle interno: não é
--                  entrada, gasto nem lucro, e por isso não vai para financial_transactions.
--   lab_ajustes.caixa_inicio: desde quando a conta conta (vazio = a conta não aparece). Castanho: 01/12/2026.

create table if not exists lab_caixa_mov (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  data date not null,
  tipo text not null check (tipo in ('passei', 'solar', 'compra', 'ajuste')),
  valor numeric(12,2) not null check (valor <> 0),          -- só o acerto pode ser negativo (conferido na tela)
  descricao text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid());
create index if not exists lab_caixa_mov_tenant_data on lab_caixa_mov (tenant_id, data);
alter table lab_caixa_mov enable row level security;
drop policy if exists lab_caixa_mov_all on lab_caixa_mov;
create policy lab_caixa_mov_all on lab_caixa_mov for all using (tenant_id = get_tenant_id() and lab_pode())
  with check (tenant_id = get_tenant_id() and lab_pode());

alter table lab_ajustes add column if not exists caixa_inicio date;
-- custo da armação que cada óculos manda para o laboratório (a mesma regra da ponte: ARMACAO_BRINDE, R$ 50 na Castanho)
alter table lab_ajustes add column if not exists armacao_lab numeric(10,2) not null default 0;
update lab_ajustes set caixa_inicio = '2026-12-01', armacao_lab = 50
  where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4' and caixa_inicio is null;
