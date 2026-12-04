-- APLICADA em 04/12/2026 (ok do Carlos: "Pode publicar") (Etapa 3B do cronograma estoque e financeiro no OptiFlow: ler o extrato do banco). Aplicar só na
-- publicação, com o ok do Carlos. Cria 1 tabela e 2 colunas; não apaga nem muda nada que já existe.
--   extrato_regras: o que o dono ensinou ("PIX ENVIADO MARIA" = Salário; "Tarifa" = ignorar), por conta (loja / lab).
--   financial_transactions.extrato_id e lab_caixa_mov.extrato_id: de qual linha do extrato veio (ler de novo não repete).
--   Só o dono (dono_pode, da Etapa 3) vê e mexe nas regras.

create table if not exists extrato_regras (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  conta text not null check (conta in ('loja', 'lab')),
  chave text not null,
  acao text not null check (acao in ('despesa', 'retirada', 'passei', 'solar', 'compra', 'ignorar')),
  categoria text,
  updated_at timestamptz not null default now(),
  unique (tenant_id, conta, chave));
alter table extrato_regras enable row level security;
drop policy if exists extrato_regras_dono on extrato_regras;
create policy extrato_regras_dono on extrato_regras for all using (tenant_id = get_tenant_id() and dono_pode())
  with check (tenant_id = get_tenant_id() and dono_pode());

alter table financial_transactions add column if not exists extrato_id text;
create unique index if not exists financial_transactions_extrato_id on financial_transactions (tenant_id, extrato_id);
alter table lab_caixa_mov add column if not exists extrato_id text;
create unique index if not exists lab_caixa_mov_extrato_id on lab_caixa_mov (tenant_id, extrato_id);
