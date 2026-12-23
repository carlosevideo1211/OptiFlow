-- 23/12/2026 (Carlos): o robo entende a escolha ESCRITA do acordo, lembra quem parou na escolha e poe no topo do "Ligar hoje".
alter table cobranca_acordos add column if not exists proposta text;                 -- vista | entrada | sem | opcoes (esperando o SIM)
alter table cobranca_acordos add column if not exists proposta_em timestamptz;
alter table cobranca_acordos add column if not exists lembrete_escolha_em timestamptz; -- lembrete do dia seguinte (1 vez)

-- Antes, quem estava 'escolhendo' ficava fora da lista para sempre: a loja nunca via quem parou no meio.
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
      exists (select 1 from cobranca_acordos a where a.customer_id = c.id and a.tenant_id = p_tenant
              and a.status = 'escolhendo' and a.aceito_em < now() - interval '1 day' and a.validade >= (select d from hoje)) parou_escolha,
      exists (select 1 from cobranca_respostas r where r.customer_id = c.id and r.status = 'pendente' and r.intencao in ('nao_consigo', 'falar_loja')) pediu_loja,
      exists (select 1 from crediario_parcelas pp join crediario cr2 on cr2.id = pp.crediario_id
              where cr2.customer_id = c.id and pp.status = 'pago') pagou_parte,
      case
        when exists (select 1 from cobranca_respostas r where r.customer_id = c.id and r.status = 'pendente' and r.intencao in ('nao_consigo', 'falar_loja')
                     and not exists (select 1 from whatsapp_mensagens m where m.tenant_id = p_tenant and m.direcao = 'out' and m.enviado_por <> 'robo'
                                 and right(m.phone, 8) = right(r.phone, 8) and m.created_at > r.created_at)) then 1
        when exists (select 1 from cobranca_acordos a where a.customer_id = c.id and a.tenant_id = p_tenant
              and a.status = 'escolhendo' and a.aceito_em < now() - interval '1 day' and a.validade >= (select d from hoje)) then 1
        when exists (select 1 from cobranca_respostas r where r.customer_id = c.id and r.status = 'pendente' and r.intencao in ('nao_consigo', 'falar_loja')) then 2
        when exists (select 1 from cobranca_acordos a where a.customer_id = c.id and a.tenant_id = p_tenant
                     and a.status = 'aguardando_pagamento' and a.expira_em < now()) then 2
        when u.resultado = 'promessa' and u.promessa_data < (select d from hoje) then 2
        when exists (select 1 from cobranca_acordos a where a.customer_id = c.id and a.status = 'ofertado' and a.ofertado_em < now() - interval '3 days') then 3
        when ab.divida >= 1500 then 4
        else 5 end prioridade
    from ab join customers c on c.id = ab.customer_id
    left join ult u on u.customer_id = c.id
    where ab.dias_max between 31 and 1825
      and u.resultado is distinct from 'nao_reconhece' -- diz que nao deve: a loja confere, fora da cobranca
      and (telefone_valido(c.whatsapp) or telefone_valido(c.phone))
      and (u.created_at is null or u.created_at < now() - interval '7 days')
      and not exists (select 1 from cobranca_respostas r where r.customer_id = c.id and r.status = 'pendente' and r.intencao = 'paguei')
      -- acordo em andamento fica fora, MENOS o Pix que ja venceu (esse a loja liga)
      and not exists (select 1 from cobranca_acordos a where a.customer_id = c.id
                      and ((a.status = 'escolhendo' and a.aceito_em >= now() - interval '1 day' and not exists (select 1 from cobranca_respostas r
                        where r.customer_id = c.id and r.status = 'pendente' and r.intencao in ('nao_consigo', 'falar_loja'))) or (a.status = 'aguardando_pagamento' and coalesce(a.expira_em, now() + interval '1 day') >= now()))))
  select id, name, fone, prioridade,
    case when prioridade = 1 and parou_escolha then 'Quis parcelar no Feirão e parou na escolha'
      when prioridade = 1 then 'Pediu contato pelo WhatsApp'
      when prioridade = 2 and pediu_loja then 'A loja já respondeu: falta anotar o resultado'
      when prioridade = 2 and pix_vencido then 'Aceitou o acordo e não pagou o Pix'
      when prioridade = 2 then 'Prometeu pagar e não pagou'
      when prioridade = 3 then 'Não respondeu a oferta do Feirão'
      when prioridade = 4 then 'Valor alto' else 'Atraso de mais de 30 dias' end,
    divida, dias_max,
    case resultado when 'vai_pagar' then 'Disse que vai pagar' when 'promessa' then 'Prometeu para ' || to_char(promessa_data, 'DD/MM')
      when 'nao_atendeu' then 'Não atendeu' when 'numero_errado' then 'Número errado' when 'recusou' then 'Recusou' when 'outro' then 'Outro' when 'nao_reconhece' then 'Diz que não deve' end,
    ult_em::date
  from base
  where cobranca_pode(p_tenant)
  order by prioridade, parou_escolha desc, pagou_parte desc, divida desc
  limit p_limite;
$function$;

-- Resultado novo da ligacao: o cliente diz que nao deve (a tela para as mensagens automaticas dele).
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'cobranca_ligacoes'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%nao_atendeu%' loop
    execute format('alter table cobranca_ligacoes drop constraint %I', c);
  end loop;
end $$;
alter table cobranca_ligacoes add constraint cobranca_ligacoes_resultado_check
  check (resultado in ('vai_pagar', 'promessa', 'nao_atendeu', 'numero_errado', 'recusou', 'outro', 'nao_reconhece'));
