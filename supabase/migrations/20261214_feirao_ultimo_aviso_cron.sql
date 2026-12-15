-- Ultimo aviso do Feirao Limpa Nome (ok do Carlos em 14/12/2026). Primeiro foi agendado para 24/12; no mesmo dia o
-- Carlos pediu para adiantar: 15, 16 e 17/12 as 9h10 de Manaus, ate 50 clientes por dia (mais tempo para pagar antes
-- de 31/12 e antes do 13o acabar; as respostas chegam aos poucos). Reenvia a oferta a quem leu a 1a e nao respondeu
-- (cobranca-acordo?acao=lembrete). Depois de 31/12/2026 a funcao nao manda nada (trava VALIDADE).
-- O segredo do cron e copiado do job "feirao-limpa-nome" na hora de aplicar (nao fica neste arquivo).
do $$
declare
  segredo text := (select substring(command from 'x-cron-secret'',\s*''([^'']+)''') from cron.job where jobname = 'feirao-limpa-nome');
  dia int;
  j text;
begin
  if segredo is null then raise exception 'segredo do cron nao encontrado'; end if;
  for j in select jobname from cron.job where jobname like 'feirao-ultimo-aviso-%' loop
    perform cron.unschedule(j);
  end loop;
  foreach dia in array array[15, 16, 17] loop
    perform cron.schedule('feirao-ultimo-aviso-' || dia, '10 13 ' || dia || ' 12 *', format($c$
      select net.http_post(
        url := 'https://fkwamdnstrbvgheosalz.supabase.co/functions/v1/cobranca-acordo?acao=lembrete&tenant=2ca58112-4498-4dfa-b6d1-550630d5c4a4&limite=50',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', %L),
        body := '{}'::jsonb, timeout_milliseconds := 120000);
    $c$, segredo));
  end loop;
end $$;
