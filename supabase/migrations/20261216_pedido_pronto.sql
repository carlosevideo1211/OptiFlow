-- 16/12/2026: aviso automatico "seus oculos estao prontos" pelo WhatsApp.
-- 1) service_orders.pronta_em: quando a OS passou para "pronta" (gravado pelo gatilho abaixo). As OS que ja
--    estavam prontas antes ficam com pronta_em vazio e NAO recebem o aviso.
-- 2) 'pedido_pronto' entra na lista de tipos permitidos do registro de envios.
alter table service_orders add column if not exists pronta_em timestamptz;

create or replace function service_orders_marca_pronta_em() returns trigger
language plpgsql as $$
begin
  if new.status = 'pronta' and (tg_op = 'INSERT' or old.status is distinct from 'pronta') then
    new.pronta_em := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_service_orders_pronta_em on service_orders;
create trigger trg_service_orders_pronta_em before insert or update of status on service_orders
  for each row execute function service_orders_marca_pronta_em();

alter table whatsapp_triggers_log drop constraint if exists whatsapp_triggers_log_trigger_type_check;
alter table whatsapp_triggers_log add constraint whatsapp_triggers_log_trigger_type_check check (trigger_type = any (array[
  'aniversario', 'vencimento', 'pos_venda', 'adaptacao', 'vencimento_dia', 'vencimento_atraso5',
  'cobranca_atraso', 'cobranca_manual', 'cobranca_manual_local',
  'retorno_exame', 'aviso_negativacao', 'negociacao_debito_antigo', 'oferta_feirao',
  'pedido_pronto'
]::text[]));
