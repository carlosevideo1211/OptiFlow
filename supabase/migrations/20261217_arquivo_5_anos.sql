-- 17/12/2026 (Carlos): dividas com mais de 5 anos ficam no Arquivo (Crediario > Dividas antigas > Mais de 5 anos):
-- saem da oferta do Feirao (cobranca_oferta, usada tambem pelo aviso no balcao) e da lista "Ligar hoje".
-- Antes o Ligar hoje deixava de fora o cliente inteiro se tivesse alguma parcela de 5+ anos; agora ele aparece pela
-- divida recente. O aviso de debito pelo CPF (AvisoDebito.tsx) continua mostrando tudo.

CREATE OR REPLACE FUNCTION public.cobranca_oferta(p_tenant uuid, p_customer uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  hoje date := (now() at time zone 'America/Manaus')::date;
  r jsonb;
begin
  if not cobranca_pode(p_tenant) then raise exception 'sem acesso'; end if;
  with p as (
    select p.id, p.amount, p.due_date, hoje - p.due_date as dias,
           case when hoje - p.due_date > 365 then 0.5 when hoje - p.due_date > 90 then 0.3 else 0 end as descp
    from crediario_parcelas p join crediario cr on cr.id = p.crediario_id
    where cr.tenant_id = p_tenant and cr.customer_id = p_customer and cr.status = 'ativo'
      and p.status not in ('pago', 'cancelado') and p.due_date < hoje and p.due_date >= '2000-01-01'
      and p.due_date >= hoje - 1825 -- 17/12/2026: mais de 5 anos fica no Arquivo, fora do Feirao
  )
  select jsonb_build_object(
    'qtd', count(*),
    'ids', coalesce(jsonb_agg(id order by due_date), '[]'::jsonb),
    'original', coalesce(sum(amount), 0),
    'juros', coalesce(round(sum(dias * 0.07), 2), 0),
    'vista', coalesce(round(sum(amount * (1 - descp)), 2), 0),
    'mais_antiga', min(due_date)
  ) into r from p;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.cobranca_ligar_hoje(p_tenant uuid, p_limite integer DEFAULT 15)
 RETURNS TABLE(customer_id uuid, nome text, telefone text, prioridade integer, motivo text, divida numeric, dias_max integer, ultima_ligacao text, ultima_ligacao_em date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with hoje as (select (now() at time zone 'America/Manaus')::date d),
  ab as (
    select cr.customer_id, sum(p.amount) divida, max((select d from hoje) - p.due_date) dias_max
    from crediario_parcelas p join crediario cr on cr.id = p.crediario_id
    where cr.tenant_id = p_tenant and cr.status = 'ativo' and p.status not in ('pago', 'cancelado')
      and p.due_date < (select d from hoje) and p.due_date >= '2000-01-01'
      and p.due_date >= (select d from hoje) - 1825 -- 17/12/2026: mais de 5 anos fica no Arquivo
    group by 1),
  ult as (select distinct on (l.customer_id) l.customer_id, l.resultado, l.promessa_data, l.created_at
          from cobranca_ligacoes l where l.tenant_id = p_tenant order by l.customer_id, l.created_at desc),
  base as (
    select c.id, c.name, coalesce(nullif(c.whatsapp, ''), c.phone, '') fone, ab.divida, ab.dias_max, u.resultado, u.promessa_data, u.created_at ult_em,
      exists (select 1 from cobranca_acordos a where a.customer_id = c.id and a.tenant_id = p_tenant
              and a.status = 'aguardando_pagamento' and a.expira_em < now()) pix_vencido,
      exists (select 1 from crediario_parcelas pp join crediario cr2 on cr2.id = pp.crediario_id
              where cr2.customer_id = c.id and pp.status = 'pago') pagou_parte,
      case
        when exists (select 1 from cobranca_respostas r where r.customer_id = c.id and r.status = 'pendente' and r.intencao in ('nao_consigo', 'falar_loja')) then 1
        when exists (select 1 from cobranca_acordos a where a.customer_id = c.id and a.tenant_id = p_tenant
                     and a.status = 'aguardando_pagamento' and a.expira_em < now()) then 2
        when u.resultado = 'promessa' and u.promessa_data < (select d from hoje) then 2
        when exists (select 1 from cobranca_acordos a where a.customer_id = c.id and a.status = 'ofertado' and a.ofertado_em < now() - interval '3 days') then 3
        when ab.divida >= 1500 then 4
        else 5 end prioridade
    from ab join customers c on c.id = ab.customer_id
    left join ult u on u.customer_id = c.id
    where ab.dias_max between 31 and 1825
      and (telefone_valido(c.whatsapp) or telefone_valido(c.phone))
      and (u.created_at is null or u.created_at < now() - interval '7 days')
      and not exists (select 1 from cobranca_respostas r where r.customer_id = c.id and r.status = 'pendente' and r.intencao = 'paguei')
      -- acordo em andamento fica fora, MENOS o Pix que ja venceu (esse a loja liga)
      and not exists (select 1 from cobranca_acordos a where a.customer_id = c.id
                      and (a.status = 'escolhendo' or (a.status = 'aguardando_pagamento' and coalesce(a.expira_em, now() + interval '1 day') >= now()))))
  select id, name, fone, prioridade,
    case when prioridade = 1 then 'Pediu contato pelo WhatsApp'
      when prioridade = 2 and pix_vencido then 'Aceitou o acordo e não pagou o Pix'
      when prioridade = 2 then 'Prometeu pagar e não pagou'
      when prioridade = 3 then 'Não respondeu a oferta do Feirão'
      when prioridade = 4 then 'Valor alto' else 'Atraso de mais de 30 dias' end,
    divida, dias_max,
    case resultado when 'vai_pagar' then 'Disse que vai pagar' when 'promessa' then 'Prometeu para ' || to_char(promessa_data, 'DD/MM')
      when 'nao_atendeu' then 'Não atendeu' when 'numero_errado' then 'Número errado' when 'recusou' then 'Recusou' when 'outro' then 'Outro' end,
    ult_em::date
  from base
  where cobranca_pode(p_tenant)
  order by prioridade, pagou_parte desc, divida desc
  limit p_limite;
$function$;
