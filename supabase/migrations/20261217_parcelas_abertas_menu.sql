-- 17/12/2026 (Carlos): o numero ao lado de "Crediario" no menu passa a ser o total de parcelas em aberto,
-- sem os carnes do Arquivo (ultima parcela com mais de 5 anos) - mesma regra da tela do Crediario.
-- security invoker: as regras de acesso (RLS) de crediario/crediario_parcelas continuam valendo.
create or replace function crediario_parcelas_abertas(p_tenant uuid)
returns integer language sql stable security invoker set search_path = public as $$
  with hoje as (select (now() at time zone 'America/Manaus')::date d),
  c as (
    select p.crediario_id, max(p.due_date) filter (where p.due_date >= '2000-01-01') ult
    from crediario_parcelas p join crediario cr on cr.id = p.crediario_id
    where p.tenant_id = p_tenant and cr.status <> 'cancelado' and p.status <> 'cancelado'
    group by 1)
  select count(*)::int from crediario_parcelas p join c on c.crediario_id = p.crediario_id
  where p.tenant_id = p_tenant and p.status not in ('pago', 'cancelado')
    and (c.ult is null or c.ult >= (select d from hoje) - 1825);
$$;
revoke all on function crediario_parcelas_abertas(uuid) from public, anon;
grant execute on function crediario_parcelas_abertas(uuid) to authenticated;
