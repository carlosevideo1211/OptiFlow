-- 23/12/2026 (pedido da Larissa): mensagens automaticas a partir das 10:30 de Manaus (trava em send-whatsapp-triggers).
-- As ofertas do Feirao saiam as 9:10; passam para 11:40, mantendo a ordem de antes (cobrancas primeiro, ofertas depois).
select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'feirao-limpa-nome'), schedule := '40 15 * * 1-6');
