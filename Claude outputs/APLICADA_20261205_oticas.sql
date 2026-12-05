-- APLICADA em 05/12/2026 (ok do Carlos: "Pode publicar") (Etapa 8 "Nota das óticas"; ficha aprovada pelo Carlos: "Pode fazer"). Aplicar só na
-- publicação, com o "pode publicar" dele. Cria 1 tabela e 1 coluna e troca a função lab_enviar (aceita as óticas
-- cadastradas e a data da venda). Não apaga nem muda nenhum dado que já existe.
--   lab_oticas: as óticas que compram do laboratório (a Solar e as que o Carlos cadastrar). `chave` = o que vai em
--     lab_envios.loja / lab_mov.loja ('solar' para a Solar, como já era). inicio = desde quando a conta da ótica conta;
--     saldo_inicial = quanto ela devia nesse dia.
--   lab_caixa_mov.otica: de qual ótica é o pagamento (tipo 'solar' = "a ótica pagou"; vazio = Solar, como já era).

create table if not exists lab_oticas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  chave text not null,
  nome text not null,
  whatsapp text,
  inicio date not null default current_date,
  saldo_inicial numeric(14, 2) not null default 0,
  ativo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, chave));
alter table lab_oticas enable row level security;
drop policy if exists lab_oticas_all on lab_oticas;
create policy lab_oticas_all on lab_oticas for all using (tenant_id = get_tenant_id() and lab_pode())
  with check (tenant_id = get_tenant_id() and lab_pode());

alter table lab_caixa_mov add column if not exists otica text;

-- Castanho: a Solar, contando de 01/12/2026 (o Carlos: "comece pelo mês de dezembro")
insert into lab_oticas (tenant_id, chave, nome, inicio)
values ('2ca58112-4498-4dfa-b6d1-550630d5c4a4', 'solar', 'Ótica Solar', '2026-12-01')
on conflict (tenant_id, chave) do nothing;

-- Envio do laboratório para uma loja ou ótica. p_itens: [{product_id, esf, cil, adicao, olho, qtd}] (qtd em PEÇAS).
-- Valor = peças x preço do par / 2. p_data (opcional): o dia da venda (para lançar vendas de dias passados).
drop function if exists lab_enviar(text, text, jsonb, text);
create or replace function lab_enviar(p_loja text, p_loja_nome text, p_itens jsonb, p_obs text default '', p_data date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t uuid := get_tenant_id(); env uuid; num integer; it jsonb; q integer; pr record; tot_p integer := 0; tot_v numeric := 0;
  e numeric; c numeric; a numeric; o text;
  quando timestamptz := case when p_data is null or p_data = (now() at time zone 'America/Manaus')::date then now()
                             else (p_data::timestamp + interval '12 hours') at time zone 'America/Manaus' end;
begin
  if t is null or not lab_pode() then raise exception 'Só o dono da conta pode registrar envios do laboratório.'; end if;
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
grant execute on function lab_enviar(text, text, jsonb, text, date) to authenticated;
