begin;
create table lentes_grade_bkp_20261203 as select * from lentes_grade where tenant_id='2ca58112-4498-4dfa-b6d1-550630d5c4a4';
create table lab_grade_bkp_20261203 as select * from lab_grade where tenant_id='2ca58112-4498-4dfa-b6d1-550630d5c4a4';
create table lentes_grade_mov_bkp_20261203 as select * from lentes_grade_mov where tenant_id='2ca58112-4498-4dfa-b6d1-550630d5c4a4';
alter table lentes_grade_bkp_20261203 enable row level security; alter table lab_grade_bkp_20261203 enable row level security; alter table lentes_grade_mov_bkp_20261203 enable row level security;

create table if not exists lentes_fornecedor_fora (
  tenant_id uuid primary key, padrao text not null);       -- expressão regular sobre lower(lab_name)
alter table lentes_fornecedor_fora enable row level security;   -- só as funções (security definer) leem
insert into lentes_fornecedor_fora (tenant_id, padrao) values ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'alt|elt')
  on conflict (tenant_id) do update set padrao = excluded.padrao;

create or replace function lente_comprada_fora(p_tenant uuid, p_lab text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select lower(coalesce(p_lab, '')) ~ f.padrao from lentes_fornecedor_fora f where f.tenant_id = p_tenant), false)
$$;

create or replace function sync_lentes_os(p_os uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  m record; o record; it record; ol record; ini timestamptz;
  e numeric; c numeric; a numeric; q integer; fora boolean;
begin
  -- 1) desfaz o que esta OS já tinha tirado (e a procura de comprada fora)
  for m in select * from lentes_grade_mov where os_id = p_os and motivo in ('os', 'fora') loop
    update lentes_grade set quantidade = quantidade - m.delta, updated_at = now()
     where tenant_id = m.tenant_id and product_id = m.product_id and esf = m.esf and cil = m.cil and adicao = m.adicao and olho = m.olho;
  end loop;
  delete from lentes_grade_mov where os_id = p_os and motivo in ('os', 'fora');
  -- 2) refaz, se a OS existe, vale (não é orçamento/cancelada) e é de depois do início
  select * into o from service_orders where id = p_os;
  if not found or coalesce(o.status, '') in ('orcamento', 'cancelada', 'cancelado') then return; end if;
  select inicio into ini from lentes_grade_inicio where tenant_id = o.tenant_id;
  if ini is null then return; end if;
  if o.created_at < ini and not exists (select 1 from sales s where s.os_id = p_os and s.created_at >= ini) then return; end if;
  fora := lente_comprada_fora(o.tenant_id, o.lab_name);
  for it in select i.product_id, greatest(1, coalesce(i.quantidade, 1))::int as qtd, p.tipo
              from os_itens i join lentes_grade_produto p on p.product_id = i.product_id and p.tenant_id = o.tenant_id
             where i.os_id = p_os loop
    for ol in select * from (values ('R', o.od_esf, o.od_cil, o.od_adicao), ('L', o.oe_esf, o.oe_cil, o.oe_adicao)) v(lado, esf, cil, adicao) loop
      e := grau_num(ol.esf::text);
      if e is null then continue; end if;
      c := coalesce(grau_num(ol.cil::text), 0);
      if it.tipo = 'vs' then
        if c > 0 then e := e + c; c := -c; end if;   -- transposição para cilindro negativo
        a := 0;
      else
        c := 0; a := coalesce(grau_num(ol.adicao::text), 0);
      end if;
      q := it.qtd;
      if fora then
        -- comprada fora: não mexe no estoque, só registra a procura
        insert into lentes_grade_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, os_id, os_number, obs)
          values (o.tenant_id, it.product_id, e, c, a, case when it.tipo = 'mf' then ol.lado else '' end, 0, 'fora', p_os,
                  o.os_number, q::text);
        continue;
      end if;
      insert into lentes_grade (tenant_id, product_id, esf, cil, adicao, olho, quantidade)
        values (o.tenant_id, it.product_id, e, c, a, case when it.tipo = 'mf' then ol.lado else '' end, -q)
        on conflict (tenant_id, product_id, esf, cil, adicao, olho) do update set quantidade = lentes_grade.quantidade - q, updated_at = now();
      insert into lentes_grade_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, os_id, os_number)
        values (o.tenant_id, it.product_id, e, c, a, case when it.tipo = 'mf' then ol.lado else '' end, -q, 'os', p_os, o.os_number);
    end loop;
  end loop;
end $$;

drop trigger if exists lentes_os on service_orders;
create trigger lentes_os after insert or delete or update of status, od_esf, od_cil, od_adicao, oe_esf, oe_cil, oe_adicao, lab_name
  on service_orders for each row execute function trg_lentes_os();

select sync_lentes_os(id) from service_orders
 where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4' and lente_comprada_fora(tenant_id, lab_name);
-- negativos da loja viram zero (início sem contagem, ok do Carlos em 03/12/2026: "Pode concluir")
insert into lentes_grade_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, obs)
  select tenant_id, product_id, esf, cil, adicao, olho, -quantidade, 'ajuste', 'Início sem contagem 03/12/2026: negativo vira zero'
    from lentes_grade where tenant_id='2ca58112-4498-4dfa-b6d1-550630d5c4a4' and quantidade<0;
update lentes_grade set quantidade=0, updated_at=now() where tenant_id='2ca58112-4498-4dfa-b6d1-550630d5c4a4' and quantidade<0;

create table if not exists lentes_viagem (
  tenant_id uuid primary key,
  minimo_vs integer not null default 2,
  minimo_mf integer not null default 1,
  fixado_em timestamptz);
create table if not exists lentes_quantidade_certa (
  tenant_id uuid not null, product_id uuid not null,
  esf numeric(5,2) not null, cil numeric(5,2) not null default 0, adicao numeric(4,2) not null default 0,
  olho text not null default '', quantidade integer not null default 0, updated_at timestamptz default now(),
  primary key (tenant_id, product_id, esf, cil, adicao, olho));

alter table lentes_viagem enable row level security;
alter table lentes_quantidade_certa enable row level security;
drop policy if exists lentes_viagem_all on lentes_viagem;
create policy lentes_viagem_all on lentes_viagem for all using (tenant_id = get_tenant_id() and lab_pode()) with check (tenant_id = get_tenant_id() and lab_pode());
drop policy if exists lentes_quantidade_certa_all on lentes_quantidade_certa;
create policy lentes_quantidade_certa_all on lentes_quantidade_certa for all using (tenant_id = get_tenant_id() and lab_pode()) with check (tenant_id = get_tenant_id() and lab_pode());

create or replace function viagem_fixar_quantidade_loja(p_tenant uuid) returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from lentes_quantidade_certa where tenant_id = p_tenant;
  insert into lentes_quantidade_certa (tenant_id, product_id, esf, cil, adicao, olho, quantidade)
    select tenant_id, product_id, esf, cil, adicao, olho, greatest(quantidade, 0) from lentes_grade where tenant_id = p_tenant;
  get diagnostics n = row_count;
  insert into lentes_viagem (tenant_id, fixado_em) values (p_tenant, now())
    on conflict (tenant_id) do update set fixado_em = now();
  return n;
end $$;
revoke all on function viagem_fixar_quantidade_loja(uuid) from public, anon, authenticated;

create or replace function viagem_fixar_quantidade() returns integer language plpgsql security definer set search_path = public as $$
begin
  if get_tenant_id() is null or not lab_pode() then raise exception 'Só o dono da conta pode fixar a quantidade certa.'; end if;
  return viagem_fixar_quantidade_loja(get_tenant_id());
end $$;
select viagem_fixar_quantidade_loja('2ca58112-4498-4dfa-b6d1-550630d5c4a4');
commit;
