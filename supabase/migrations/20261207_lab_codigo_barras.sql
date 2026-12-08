-- Código de barras dos envelopes de lente (07/12/2026, pedido do Carlos). A pistola lê o código (ex. 81146.N125.N100);
-- o grau vem no próprio código e a FAMÍLIA (1º bloco) diz qual lente do laboratório é. O sistema pergunta uma vez e
-- guarda aqui. Só tabela nova: nada do que existe muda.
create table if not exists lab_codigo_familia (
  tenant_id uuid not null references tenants(id) on delete cascade,
  familia text not null,
  product_id uuid not null references products(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, familia)
);
alter table lab_codigo_familia enable row level security;
drop policy if exists lab_codigo_familia_all on lab_codigo_familia;
create policy lab_codigo_familia_all on lab_codigo_familia for all
  using (tenant_id = get_tenant_id() and lab_pode()) with check (tenant_id = get_tenant_id() and lab_pode());
