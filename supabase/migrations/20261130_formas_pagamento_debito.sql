-- Ajustes > Financeiro > Tipos de Pagamento: aceita tambem 'debito' (antes so dinheiro, pix e credito).
begin;
alter table public.clinic_payment_methods drop constraint if exists clinic_payment_methods_tipo_check;
alter table public.clinic_payment_methods add constraint clinic_payment_methods_tipo_check
  check (tipo = any (array['dinheiro'::text, 'pix'::text, 'debito'::text, 'credito'::text]));
commit;
