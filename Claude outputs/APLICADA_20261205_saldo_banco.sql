-- APLICADA em 05/12/2026 (ok do Carlos: "Pode publicar") (Etapa 7 "Saúde da empresa"; ficha aprovada pelo Carlos: "Sim, pode fazer"). Aplicar só na
-- publicação, com o "pode publicar" dele. Cria 1 tabela; não apaga nem muda nada que já existe.
--   saldo_banco: o último saldo de cada conta (loja / lab), vindo do extrato lido ou digitado pelo dono.
--   Só o dono (dono_pode, da Etapa 3) vê e mexe.

create table if not exists saldo_banco (
  tenant_id uuid not null,
  conta text not null check (conta in ('loja', 'lab')),
  valor numeric(14, 2) not null,
  data date not null,
  origem text not null default 'digitado' check (origem in ('extrato', 'digitado')),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, conta));
alter table saldo_banco enable row level security;
drop policy if exists saldo_banco_dono on saldo_banco;
create policy saldo_banco_dono on saldo_banco for all using (tenant_id = get_tenant_id() and dono_pode())
  with check (tenant_id = get_tenant_id() and dono_pode());

-- Castanho: os saldos dos extratos que o Carlos já mandou (Bradesco de novembro e Nubank de 28/11 a 04/12)
insert into saldo_banco (tenant_id, conta, valor, data, origem) values
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'loja', 2194.18, '2026-11-30', 'extrato'),
  ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'lab', 7015.55, '2026-12-04', 'extrato')
on conflict (tenant_id, conta) do nothing;
