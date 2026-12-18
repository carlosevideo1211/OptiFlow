-- 17/12/2026 (Carlos): Feirão Limpa Nome todo mês, de janeiro a junho de 2027, só para dívidas com MAIS DE 1 ANO
-- (até 5 anos; mais de 5 anos fica no Arquivo). Desconto à vista por idade da parcela: 1 a 2 anos 50%, 2 a 3 anos 60%,
-- 3 a 5 anos 70%. Parcelado continua como no Feirão de dezembro (com entrada: valor original sem juros; sem entrada:
-- com juros). Cada mês é uma campanha nova: quem não fechou no mês recebe a oferta de novo no mês seguinte.
-- O Feirão de dezembro de 2026 (regras antigas, até 31/12) não muda.

create table if not exists cobranca_campanhas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  inicio date not null,
  fim date not null,
  desc_1a2 numeric(4,3) not null default 0.5,
  desc_2a3 numeric(4,3) not null default 0.6,
  desc_3a5 numeric(4,3) not null default 0.7,
  created_at timestamptz not null default now()
);
alter table cobranca_campanhas enable row level security;
drop policy if exists campanhas_leitura on cobranca_campanhas;
create policy campanhas_leitura on cobranca_campanhas for select to authenticated using (true);

insert into cobranca_campanhas (nome, inicio, fim)
select x.nome, x.inicio::date, x.fim::date from (values
  ('Feirão Limpa Nome de Janeiro',   '2027-01-01', '2027-01-31'),
  ('Feirão Limpa Nome de Fevereiro', '2027-02-01', '2027-02-28'),
  ('Feirão Limpa Nome de Março',     '2027-03-01', '2027-03-31'),
  ('Feirão Limpa Nome de Abril',     '2027-04-01', '2027-04-30'),
  ('Feirão Limpa Nome de Maio',      '2027-05-01', '2027-05-31'),
  ('Feirão Limpa Nome de Junho',     '2027-06-01', '2027-06-30')
) x(nome, inicio, fim)
where not exists (select 1 from cobranca_campanhas c where c.inicio = x.inicio::date);

-- Campanha de hoje (horário de Manaus). Em dezembro de 2026 devolve o Feirão antigo; fora de campanha, null.
create or replace function cobranca_campanha_atual()
returns jsonb language sql stable security definer set search_path = public as $$
  with h as (select (now() at time zone 'America/Manaus')::date d)
  select coalesce(
    (select jsonb_build_object('nome', c.nome, 'inicio', c.inicio, 'fim', c.fim, 'mensal', true)
       from cobranca_campanhas c where (select d from h) between c.inicio and c.fim order by c.inicio desc limit 1),
    case when (select d from h) <= '2026-12-31' then jsonb_build_object('nome', 'Feirão Limpa Nome', 'fim', '2026-12-31', 'mensal', false) end);
$$;
grant execute on function cobranca_campanha_atual() to authenticated, service_role;

-- Oferta de 1 cliente. Na campanha mensal: só parcelas de 1 a 5 anos, desconto por idade. Devolve também
-- 'ativo' (tem feirão hoje), 'campanha' e 'fim', para o aviso do balcão e o robô.
create or replace function cobranca_oferta(p_tenant uuid, p_customer uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  hoje date := (now() at time zone 'America/Manaus')::date;
  camp cobranca_campanhas;
  r jsonb;
begin
  if not cobranca_pode(p_tenant) then raise exception 'sem acesso'; end if;
  select * into camp from cobranca_campanhas where hoje between inicio and fim order by inicio desc limit 1;
  with p as (
    select p.id, p.amount, p.due_date, hoje - p.due_date as dias,
           case when camp.id is not null then
                  case when hoje - p.due_date > 1095 then camp.desc_3a5
                       when hoje - p.due_date > 730 then camp.desc_2a3 else camp.desc_1a2 end
                when hoje - p.due_date > 365 then 0.5 when hoje - p.due_date > 90 then 0.3 else 0 end as descp
    from crediario_parcelas p join crediario cr on cr.id = p.crediario_id
    where cr.tenant_id = p_tenant and cr.customer_id = p_customer and cr.status = 'ativo'
      and p.status not in ('pago', 'cancelado') and p.due_date < hoje and p.due_date >= '2000-01-01'
      and p.due_date >= hoje - 1825                                   -- mais de 5 anos fica no Arquivo
      and (camp.id is null or p.due_date < hoje - 365)                -- campanha mensal: só mais de 1 ano
  )
  select jsonb_build_object(
    'qtd', count(*),
    'ids', coalesce(jsonb_agg(id order by due_date), '[]'::jsonb),
    'original', coalesce(sum(amount), 0),
    'juros', coalesce(round(sum(dias * 0.07), 2), 0),
    'vista', coalesce(round(sum(amount * (1 - descp)), 2), 0),
    'mais_antiga', min(due_date),
    'ativo', camp.id is not null or hoje <= '2026-12-31',
    'campanha', coalesce(camp.nome, 'Feirão Limpa Nome'),
    'fim', coalesce(camp.fim, '2026-12-31'::date)
  ) into r from p;
  return r;
end $$;

-- Quem recebe a oferta no envio do dia. Na campanha mensal: dívida de 1 a 5 anos, e a oferta vale uma vez POR
-- CAMPANHA (antes: uma vez na vida). Fica de fora quem está com acordo em andamento ou esperando o Pix.
create or replace function cobranca_feirao_candidatos(p_tenant uuid, p_limite integer default 20)
returns table(customer_id uuid, nome text, grupo text, original numeric, vista numeric, dias_max integer)
language sql stable security definer set search_path = public as $$
  with hoje as (select (now() at time zone 'America/Manaus')::date d),
  camp as (select * from cobranca_campanhas where (select d from hoje) between inicio and fim order by inicio desc limit 1),
  ab as (
    select cr.customer_id, p.amount, (select d from hoje) - p.due_date dias, coalesce(cr.notes, '') notes
    from crediario_parcelas p join crediario cr on cr.id = p.crediario_id
    where cr.tenant_id = p_tenant and cr.status = 'ativo' and p.status not in ('pago', 'cancelado')
      and p.due_date < (select d from hoje) and p.due_date >= '2000-01-01'
      and p.due_date >= (select d from hoje) - 1825
      and (not exists (select 1 from camp) or p.due_date < (select d from hoje) - 365)),
  cli as (
    select ab.customer_id, sum(amount) original, max(dias) dias_max, min((select d from hoje) - dias) mais_antiga,
      round(sum(amount * (1 - case
        when exists (select 1 from camp) then
          case when dias > 1095 then (select desc_3a5 from camp) when dias > 730 then (select desc_2a3 from camp) else (select desc_1a2 from camp) end
        when dias > 365 then 0.5 when dias > 90 then 0.3 else 0 end)), 2) vista,
      bool_or(notes ilike 'Importado%') importado
    from ab group by 1),
  base as (
    select c.id, c.name, cli.original, cli.vista, cli.dias_max, cli.mais_antiga, cli.importado, coalesce(c.city, '') cidade,
      regexp_replace(coalesce(nullif(c.whatsapp, ''), c.phone, ''), '\D', '', 'g') fone,
      (select count(*) from crediario_parcelas p join crediario cr on cr.id = p.crediario_id
        where cr.customer_id = c.id and p.status = 'pago') pagas,
      (select max(s.created_at)::date from sales s where s.customer_id = c.id) ultima_compra
    from cli join customers c on c.id = cli.customer_id
    where coalesce(c.whatsapp_opt_out, false) = false)
  select b.id, b.name,
    case when b.pagas > 0 then '1. Pagou parte e parou'
         when b.ultima_compra > b.mais_antiga then '2. Voltou a comprar' else '3. Demais' end,
    b.original, b.vista, b.dias_max
  from base b
  where length(b.fone) >= 10
    and b.dias_max between 31 and 1825          -- ate 30 dias fica na regua normal; mais de 5 anos fica de fora
    and b.original < 1500                        -- valor alto: o Carlos liga
    and not exists (select 1 from customers x where x.id = b.id and x.telefone_sem_whatsapp_em is not null) -- numero sem WhatsApp
    and not (b.cidade = '' and b.importado)      -- importado sem cidade: conferir antes
    and b.cidade !~* 'auta[sz]|altaz'            -- cliente de Autazes e da outra loja
    and (case when exists (select 1 from camp) then
           not exists (select 1 from cobranca_acordos a where a.customer_id = b.id
                       and (a.validade = (select fim from camp)                       -- ja recebeu nesta campanha
                            or a.status = 'aguardando_pagamento'                      -- esperando o Pix: a loja resolve
                            or (a.status in ('ofertado', 'escolhendo') and a.validade >= (select d from hoje))))
         else not exists (select 1 from cobranca_acordos a where a.customer_id = b.id) end)  -- dezembro: oferta so uma vez
    and not exists (select 1 from cobranca_respostas r where r.customer_id = b.id and r.status = 'pendente')
    and not exists (select 1 from whatsapp_triggers_log l where l.customer_id = b.id
                     and (l.sent_at at time zone 'America/Manaus')::date = (select d from hoje))
    and not exists (                             -- mesmo cliente em outra loja: conferir antes
      select 1 from customers o join crediario cr2 on cr2.customer_id = o.id
      where o.tenant_id <> p_tenant and o.tenant_id <> 'de0e0000-0000-4000-8000-0000000000d1'
        and (lower(o.name) = lower(b.name)
             or right(regexp_replace(coalesce(o.whatsapp, o.phone, ''), '\D', '', 'g'), 8) = right(b.fone, 8)))
  order by case when b.pagas > 0 then 1 when b.ultima_compra > b.mais_antiga then 2 else 3 end,
           case when b.pagas > 0 or b.ultima_compra > b.mais_antiga then -b.original else b.dias_max end
  limit p_limite;
$$;
