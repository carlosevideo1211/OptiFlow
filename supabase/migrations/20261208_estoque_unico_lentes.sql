-- ESTOQUE ÚNICO DE LENTES (08/12/2026, combinado com o Carlos: "terá um único laboratório que será o estoque atual").
-- Fica PRONTO e DESLIGADO. Só liga quando o dono aperta "Juntar os estoques" (função lentes_juntar_no_laboratorio),
-- depois das duas contagens (loja na Castanho e laboratório).
-- Ligado:
--  - a OS da Castanho dá baixa direto no estoque do laboratório (lab_grade) nas lentes que o laboratório tem;
--    o movimento continua em lentes_grade_mov (motivo 'os', com no_lab = true): "mais vendidas" e reposição não mudam;
--  - envio para a Castanho deixa de existir (ela vende direto do estoque único);
--  - products.stock dessas lentes passa a ser o estoque único;
--  - quem não é dono pode VER o estoque do laboratório (não pode mexer).
-- Desligado: tudo funciona exatamente como antes.

create table if not exists lentes_estoque_unico (
  tenant_id uuid primary key, ligado_em timestamptz not null default now(), lentes_juntadas integer not null default 0);
alter table lentes_estoque_unico enable row level security;
drop policy if exists lentes_estoque_unico_sel on lentes_estoque_unico;
create policy lentes_estoque_unico_sel on lentes_estoque_unico for select using (tenant_id = get_tenant_id());

-- cópia de segurança dos dois estoques no momento de juntar
create table if not exists lentes_unico_copia (
  tenant_id uuid not null, origem text not null, product_id uuid not null, esf numeric(5,2) not null, cil numeric(5,2) not null,
  adicao numeric(4,2) not null, olho text not null, quantidade integer not null, copiado_em timestamptz not null default now());
alter table lentes_unico_copia enable row level security;   -- sem policy: só o banco lê

alter table lentes_grade_mov add column if not exists no_lab boolean not null default false;

create or replace function lentes_unico(t uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from lentes_estoque_unico where tenant_id = t)
$$;

-- lentes que o laboratório tem (para a tela da loja saber de onde ler, sem ver os preços do laboratório)
create or replace function lentes_ids_lab() returns setof uuid language sql stable security definer set search_path = public as $$
  select product_id from lab_produto where tenant_id = get_tenant_id()
$$;

-- Ligado: qualquer usuário da conta vê o estoque único (mexer continua só para o dono, policy lab_grade_all).
drop policy if exists lab_grade_sel_unico on lab_grade;
create policy lab_grade_sel_unico on lab_grade for select using (tenant_id = get_tenant_id() and lentes_unico(tenant_id));

-- products.stock = pares do estoque da loja + (ligado) do laboratório
create or replace function lentes_soma_produto(p uuid) returns integer language sql stable security definer set search_path = public as $$
  select ((coalesce((select sum(greatest(quantidade, 0)) from lentes_grade where product_id = p), 0)
         + coalesce((select sum(greatest(l.quantidade, 0)) from lab_grade l
                      where l.product_id = p and lentes_unico(l.tenant_id)), 0)) / 2)::int
$$;
create or replace function trg_lab_grade_produto_stock() returns trigger language plpgsql security definer set search_path = public as $$
declare t uuid := coalesce(new.tenant_id, old.tenant_id); p uuid := coalesce(new.product_id, old.product_id);
begin
  if lentes_unico(t) and exists (select 1 from lentes_grade_produto g where g.product_id = p and g.tenant_id = t) then
    update products set stock = lentes_soma_produto(p) where id = p;
  end if;
  return null;
end $$;
drop trigger if exists lab_grade_stock on lab_grade;
create trigger lab_grade_stock after insert or update of quantidade or delete on lab_grade
  for each row execute function trg_lab_grade_produto_stock();

-- Baixa da OS (igual à de antes; só muda o lugar quando o estoque único está ligado)
create or replace function sync_lentes_os(p_os uuid) returns void language plpgsql security definer set search_path = public as $$
declare
  m record; o record; it record; ol record; ini timestamptz;
  e numeric; c numeric; a numeric; q integer; fora boolean; nolab boolean; lado text;
begin
  -- 1) desfaz o que esta OS já tinha tirado (e a procura de comprada fora), do estoque de onde saiu
  for m in select * from lentes_grade_mov where os_id = p_os and motivo in ('os', 'fora') loop
    if m.no_lab then
      update lab_grade set quantidade = quantidade - m.delta, updated_at = now()
       where tenant_id = m.tenant_id and product_id = m.product_id and esf = m.esf and cil = m.cil and adicao = m.adicao and olho = m.olho;
    else
      update lentes_grade set quantidade = quantidade - m.delta, updated_at = now()
       where tenant_id = m.tenant_id and product_id = m.product_id and esf = m.esf and cil = m.cil and adicao = m.adicao and olho = m.olho;
    end if;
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
    nolab := lentes_unico(o.tenant_id) and exists (select 1 from lab_produto lp where lp.tenant_id = o.tenant_id and lp.product_id = it.product_id);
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
      lado := case when it.tipo = 'mf' then ol.lado else '' end;
      if fora then
        -- comprada fora: não mexe no estoque, só registra a procura
        insert into lentes_grade_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, os_id, os_number, obs)
          values (o.tenant_id, it.product_id, e, c, a, lado, 0, 'fora', p_os, o.os_number, q::text);
        continue;
      end if;
      if nolab then
        insert into lab_grade (tenant_id, product_id, esf, cil, adicao, olho, quantidade)
          values (o.tenant_id, it.product_id, e, c, a, lado, -q)
          on conflict (tenant_id, product_id, esf, cil, adicao, olho) do update set quantidade = lab_grade.quantidade - q, updated_at = now();
      else
        insert into lentes_grade (tenant_id, product_id, esf, cil, adicao, olho, quantidade)
          values (o.tenant_id, it.product_id, e, c, a, lado, -q)
          on conflict (tenant_id, product_id, esf, cil, adicao, olho) do update set quantidade = lentes_grade.quantidade - q, updated_at = now();
      end if;
      insert into lentes_grade_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, os_id, os_number, no_lab)
        values (o.tenant_id, it.product_id, e, c, a, lado, -q, 'os', p_os, o.os_number, nolab);
    end loop;
  end loop;
end $$;

-- Envio: com o estoque único ligado, não há mais envio para a Castanho (ela vende direto do estoque).
create or replace function lab_enviar(p_loja text, p_loja_nome text, p_itens jsonb, p_obs text default '', p_data date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t uuid := get_tenant_id(); env uuid; num integer; it jsonb; q integer; pr record; tot_p integer := 0; tot_v numeric := 0;
  e numeric; c numeric; a numeric; o text;
  quando timestamptz := case when p_data is null or p_data = (now() at time zone 'America/Manaus')::date then now()
                             else (p_data::timestamp + interval '12 hours') at time zone 'America/Manaus' end;
begin
  if t is null or not lab_pode() then raise exception 'Só o dono da conta pode registrar envios do laboratório.'; end if;
  if p_loja = 'castanho' and lentes_unico(t) then
    raise exception 'O estoque é um só: a Castanho já vende direto dele pela OS. Não precisa de envio.'; end if;
  if p_loja not in ('castanho', 'solar') and not exists (select 1 from lab_oticas where tenant_id = t and chave = p_loja and ativo) then
    raise exception 'Loja desconhecida: %', p_loja; end if;
  if p_data is not null and p_data > (now() at time zone 'America/Manaus')::date then raise exception 'A data da venda não pode ser no futuro.'; end if;
  if jsonb_array_length(coalesce(p_itens, '[]'::jsonb)) = 0 then raise exception 'Nenhuma lente no envio.'; end if;
  perform pg_advisory_xact_lock(hashtext('lab_envio' || t::text));
  select coalesce(max(numero), 0) + 1 into num from lab_envios where tenant_id = t;
  insert into lab_envios (tenant_id, numero, loja, loja_nome, obs, created_at) values (t, num, p_loja, p_loja_nome, coalesce(p_obs, ''), quando)
    returning id into env;
  for it in select * from jsonb_array_elements(p_itens) loop
    q := (it->>'qtd')::int;
    if q is null or q <= 0 then continue; end if;
    select * into pr from lab_produto where tenant_id = t and product_id = (it->>'product_id')::uuid;
    if not found then raise exception 'Lente fora do estoque do laboratório.'; end if;
    e := (it->>'esf')::numeric; c := coalesce((it->>'cil')::numeric, 0); a := coalesce((it->>'adicao')::numeric, 0);
    o := coalesce(it->>'olho', '');
    insert into lab_grade (tenant_id, product_id, esf, cil, adicao, olho, quantidade) values (t, pr.product_id, e, c, a, o, -q)
      on conflict (tenant_id, product_id, esf, cil, adicao, olho) do update set quantidade = lab_grade.quantidade - q, updated_at = now();
    insert into lab_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, envio_id, loja, valor_par, created_at)
      values (t, pr.product_id, e, c, a, o, -q, 'envio', env, p_loja, pr.preco_par, quando);
    if p_loja = 'castanho' and exists (select 1 from lentes_grade_produto g where g.tenant_id = t and g.product_id = pr.product_id) then
      insert into lentes_grade (tenant_id, product_id, esf, cil, adicao, olho, quantidade) values (t, pr.product_id, e, c, a, o, q)
        on conflict (tenant_id, product_id, esf, cil, adicao, olho) do update set quantidade = lentes_grade.quantidade + q, updated_at = now();
      insert into lentes_grade_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, obs)
        values (t, pr.product_id, e, c, a, o, q, 'entrada', 'Envio do laboratório #' || num);
    end if;
    tot_p := tot_p + q; tot_v := tot_v + q * pr.preco_par / 2;
  end loop;
  if tot_p = 0 then raise exception 'Nenhuma lente no envio.'; end if;
  update lab_envios set pecas = tot_p, valor = round(tot_v, 2) where id = env;
  return jsonb_build_object('id', env, 'numero', num, 'pecas', tot_p, 'valor', round(tot_v, 2));
end $$;

-- Desfazer envio: um envio antigo para a Castanho não se desfaz depois de juntar (as lentes já estão no estoque único).
create or replace function lab_desfazer_envio(p_envio uuid) returns void language plpgsql security definer set search_path = public as $$
declare t uuid := get_tenant_id(); en record; m record;
begin
  if t is null or not lab_pode() then raise exception 'Só o dono da conta pode desfazer envios.'; end if;
  select * into en from lab_envios where id = p_envio and tenant_id = t;
  if not found or en.desfeito then raise exception 'Envio não encontrado ou já desfeito.'; end if;
  if en.loja = 'castanho' and lentes_unico(t) then
    raise exception 'Este envio é de antes de juntar os estoques: as lentes já estão no estoque único. Se precisar, acerte pela contagem.'; end if;
  for m in select * from lab_mov where envio_id = p_envio loop
    update lab_grade set quantidade = quantidade - m.delta, updated_at = now()
     where tenant_id = t and product_id = m.product_id and esf = m.esf and cil = m.cil and adicao = m.adicao and olho = m.olho;
  end loop;
  if en.loja = 'castanho' then
    for m in select * from lentes_grade_mov where tenant_id = t and motivo = 'entrada' and obs = 'Envio do laboratório #' || en.numero loop
      update lentes_grade set quantidade = quantidade - m.delta, updated_at = now()
       where tenant_id = t and product_id = m.product_id and esf = m.esf and cil = m.cil and adicao = m.adicao and olho = m.olho;
    end loop;
    delete from lentes_grade_mov where tenant_id = t and motivo = 'entrada' and obs = 'Envio do laboratório #' || en.numero;
  end if;
  delete from lab_mov where envio_id = p_envio;
  update lab_envios set desfeito = true where id = p_envio;
end $$;

-- LIGAR: junta o estoque da loja no do laboratório, grau a grau (só o dono; uma vez).
--  1) cópia dos dois estoques em lentes_unico_copia;
--  2) cada grau da loja com lente (das lentes que o laboratório tem) soma no laboratório e a loja fica com 0;
--  3) as baixas de OS antigas passam a "voltar" para o laboratório se a OS for mexida depois;
--  4) liga a chave e recalcula o estoque dos produtos.
create or replace function lentes_juntar_no_laboratorio() returns jsonb language plpgsql security definer set search_path = public as $$
declare t uuid := get_tenant_id(); r record; total integer := 0; graus integer := 0;
begin
  if t is null or not lab_pode() then raise exception 'Só o dono da conta pode juntar os estoques.'; end if;
  if lentes_unico(t) then raise exception 'Os estoques já estão juntos.'; end if;
  perform pg_advisory_xact_lock(hashtext('lentes_unico' || t::text));
  insert into lentes_unico_copia (tenant_id, origem, product_id, esf, cil, adicao, olho, quantidade)
    select t, 'loja', product_id, esf, cil, adicao, olho, quantidade from lentes_grade where tenant_id = t;
  insert into lentes_unico_copia (tenant_id, origem, product_id, esf, cil, adicao, olho, quantidade)
    select t, 'laboratorio', product_id, esf, cil, adicao, olho, quantidade from lab_grade where tenant_id = t;
  for r in select g.* from lentes_grade g join lab_produto p on p.tenant_id = t and p.product_id = g.product_id
            where g.tenant_id = t and g.quantidade <> 0 loop
    if r.quantidade > 0 then
      insert into lab_grade (tenant_id, product_id, esf, cil, adicao, olho, quantidade)
        values (t, r.product_id, r.esf, r.cil, r.adicao, r.olho, r.quantidade)
        on conflict (tenant_id, product_id, esf, cil, adicao, olho) do update set quantidade = lab_grade.quantidade + r.quantidade, updated_at = now();
      insert into lab_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, obs)
        values (t, r.product_id, r.esf, r.cil, r.adicao, r.olho, r.quantidade, 'ajuste', 'Estoque da loja juntado ao laboratório');
      total := total + r.quantidade; graus := graus + 1;
    end if;
    update lentes_grade set quantidade = 0, conferir = false, updated_at = now() where id = r.id;
    insert into lentes_grade_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, obs)
      values (t, r.product_id, r.esf, r.cil, r.adicao, r.olho, -r.quantidade, 'ajuste', 'Juntado ao estoque do laboratório');
  end loop;
  update lentes_grade_mov m set no_lab = true
   where m.tenant_id = t and m.motivo = 'os' and not m.no_lab
     and exists (select 1 from lab_produto p where p.tenant_id = t and p.product_id = m.product_id);
  insert into lentes_estoque_unico (tenant_id, lentes_juntadas) values (t, total);
  update products p set stock = lentes_soma_produto(p.id)
   where p.tenant_id = t and exists (select 1 from lentes_grade_produto g where g.tenant_id = t and g.product_id = p.id);
  return jsonb_build_object('lentes', total, 'graus', graus);
end $$;
