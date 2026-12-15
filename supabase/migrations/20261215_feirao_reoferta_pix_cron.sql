-- 15/12/2026 (ok do Carlos): reenvio da oferta do Feirao a quem ACEITOU o acordo e deixou o Pix vencer.
-- Uma vez, em 18/12 as 9h20 de Manaus (13h20 UTC), depois do ultimo aviso (15-17/12). Ver cobranca-acordo?acao=reoferta.
-- APLICADA em 15/12/2026 copiando o comando (com o segredo) do job feirao-ultimo-aviso-16.
select cron.schedule('feirao-reoferta-pix-18', '20 13 18 12 *',
  replace((select command from cron.job where jobname = 'feirao-ultimo-aviso-16'), 'acao=lembrete', 'acao=reoferta'));
