-- Ultimo aviso do Feirao Limpa Nome (preparado em 14/12/2026; so aplicar com o ok do Carlos para ENVIAR).
-- 24/12 (quinta) as 9h10, 9h20 e 9h30 de Manaus, ate 50 clientes por rodada: reenvia a oferta a quem leu a 1a e nao
-- respondeu (cobranca-acordo?acao=lembrete). Depois de 31/12/2026 a funcao nao manda nada (trava VALIDADE).
-- O segredo do cron e copiado do job "feirao-limpa-nome" na hora de aplicar (nao fica neste arquivo).
-- Simulacao de 14/12: 131 clientes, divida R$ 86.801 (com juros), R$ 40.779 a vista.
do $$
declare
  segredo text := (select substring(command from 'x-cron-secret'',\s*''([^'']+)''') from cron.job where jobname = 'feirao-limpa-nome');
  minuto int;
begin
  if segredo is null then raise exception 'segredo do cron nao encontrado'; end if;
  foreach minuto in array array[10, 20, 30] loop
    perform cron.schedule('feirao-ultimo-aviso-' || minuto, minuto || ' 13 24 12 *', format($c$
      select net.http_post(
        url := 'https://fkwamdnstrbvgheosalz.supabase.co/functions/v1/cobranca-acordo?acao=lembrete&tenant=2ca58112-4498-4dfa-b6d1-550630d5c4a4&limite=50',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', %L),
        body := '{}'::jsonb);
    $c$, segredo));
  end loop;
end $$;
