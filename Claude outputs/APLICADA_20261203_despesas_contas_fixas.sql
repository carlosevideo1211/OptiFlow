-- APLICADA em 03/12/2026 (ok do Carlos: "Pode publicar") (Etapa 3 do cronograma estoque e financeiro no OptiFlow: despesas e contas a pagar). Aplicar só
-- na publicação, com o ok do Carlos. Cria 1 tabela e colunas novas; não apaga nem muda nada que já existe.
--   contas_fixas: conta que se repete todo mês (aluguel, DAS...). Cada mês vira 1 conta a pagar em financial_transactions
--                 (conta_fixa_id + conta_fixa_mes, sem repetir). `fim` (AAAA-MM) para conta com prazo (ex.: 5 parcelas).
--   store_settings.despesas_novo: liga a parte nova do Financeiro na loja (só a Castanho por enquanto).
--   Só o dono (master / system_admin) vê e mexe nas contas fixas.

create or replace function dono_pode() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_profiles where id = auth.uid() and role in ('master', 'system_admin'))
$$;

create table if not exists contas_fixas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  nome text not null,
  valor numeric(12,2) not null check (valor > 0),
  dia integer not null check (dia between 1 and 31),
  categoria text not null default 'Outros',
  inicio text not null,                 -- AAAA-MM: primeiro mês que a conta aparece
  fim text,                             -- AAAA-MM: último mês (vazio = sem fim)
  ativo boolean not null default true,
  created_at timestamptz not null default now());
create index if not exists contas_fixas_tenant on contas_fixas (tenant_id);
alter table contas_fixas enable row level security;
drop policy if exists contas_fixas_dono on contas_fixas;
create policy contas_fixas_dono on contas_fixas for all using (tenant_id = get_tenant_id() and dono_pode())
  with check (tenant_id = get_tenant_id() and dono_pode());

alter table financial_transactions add column if not exists conta_fixa_id uuid;
alter table financial_transactions add column if not exists conta_fixa_mes text;
-- índice inteiro (não parcial) para o "on conflict" do PostgREST; linhas sem conta fixa têm NULL e não se chocam
create unique index if not exists financial_transactions_conta_fixa_mes
  on financial_transactions (conta_fixa_id, conta_fixa_mes);

alter table store_settings add column if not exists despesas_novo boolean not null default false;
update store_settings set despesas_novo = true where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4';

-- Castanho: o DAS que estava como conta fixa no Centofin (R$ 2.264,41, dia 20), a partir de dezembro/2026
insert into contas_fixas (tenant_id, nome, valor, dia, categoria, inicio)
  select '2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'DAS (Simples Nacional)', 2264.41, 20, 'Impostos', '2026-12'
  where not exists (select 1 from contas_fixas where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4' and nome = 'DAS (Simples Nacional)');
