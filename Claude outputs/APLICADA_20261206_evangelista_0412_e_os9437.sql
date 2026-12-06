-- 06/12/2026. Carlos: "Essas lentes foram vendas do dia 02/12 e do dia 04/12 e pode corrigir".
-- 1) Separa o envio nº 3 (Castanho): o que bate com as OS de 02/12 fica em 02/12; o resto (sem OS de 02/12) vai para um
--    envio novo em 04/12. 2) Corrige a OS 9437 (Maria Leuzir): esf +0,75 -> +0,50 nos dois olhos (o envelope é o certo);
--    o gatilho lentes_os refaz a baixa da loja sozinho.
do $$
declare
  t uuid := '2ca58112-4498-4dfa-b6d1-550630d5c4a4';
  e3 uuid; e4 uuid; num integer;
  quando timestamptz := ('2026-12-04'::timestamp + interval '12 hours') at time zone 'America/Manaus';
begin
  select id into e3 from lab_envios where tenant_id = t and numero = 3 and loja = 'castanho';
  if e3 is null then raise exception 'Envio 3 não achado'; end if;
  if exists (select 1 from lab_envios where tenant_id = t and loja = 'castanho' and (created_at at time zone 'America/Manaus')::date = '2026-12-04') then
    raise exception 'Já existe envio da Castanho em 04/12'; end if;
  select coalesce(max(numero), 0) + 1 into num from lab_envios where tenant_id = t;
  insert into lab_envios (tenant_id, numero, loja, loja_nome, obs, created_at)
    values (t, num, 'castanho', 'Ótica Evangelista (Castanho)', 'Lançado pelas fotos dos envelopes', quando) returning id into e4;
  update lab_mov m set envio_id = e4, created_at = quando
    from products p
   where m.envio_id = e3 and p.id = m.product_id and (trim(p.name), m.esf, m.cil, m.adicao, m.olho) in (
     ('Vs Foto Ar', -2.25, -0.50, 0.00, ''), ('Vs Foto Ar', -1.75, -1.00, 0.00, ''), ('Vs Foto Ar', -1.75, 0.00, 0.00, ''),
     ('Vs Foto Ar', -1.25, 0.00, 0.00, ''), ('Vs Foto Blu', -2.00, -0.50, 0.00, ''),
     ('Vs Cr Ar', 0.75, -1.00, 0.00, ''), ('Vs Cr Ar', 0.25, -0.50, 0.00, ''), ('Vs Cr Ar', 2.00, 0.00, 0.00, ''), ('Vs Cr Ar', 2.25, -0.25, 0.00, ''),
     ('Mf Foto Blu', 0.00, 0.00, 2.25, 'R'), ('Mf Foto Blu', 0.00, 0.00, 2.25, 'L'), ('Mf Foto Blu', 0.25, 0.00, 1.00, 'R'),
     ('Mf Foto Ar', 1.00, 0.00, 2.25, 'R'), ('Mf Foto Ar', 1.00, 0.00, 2.25, 'L'),
     ('Mf Br', 2.00, 0.00, 2.00, 'R'), ('Mf Br', 2.00, 0.00, 2.00, 'L'));
  update lab_envios e set pecas = s.p, valor = s.v from (
    select envio_id, sum(-delta)::int p, round(sum(-delta * valor_par / 2), 2) v from lab_mov where envio_id in (e3, e4) group by 1) s
   where e.id = s.envio_id;
  update service_orders set od_esf = 0.5, oe_esf = 0.5 where tenant_id = t and os_number = 9437 and od_esf = 0.75 and oe_esf = 0.75;
end $$;
