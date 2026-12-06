-- 06/12/2026. Carlos: "Não esqueça de lançar em cada par de lentes uma armação dos oculos da Evangelista" e "Pode lançar nas 13".
-- Uma "Armação Metal Fechado" (R$ 290 na lista, custo R$ 50) em cada OS de 02 e 04/12 sem armação, na OS e na venda,
-- como já estava nas OS 9437 e 9450. NÃO muda o total da OS nem da venda (o que o cliente pagou).
-- Backup: Claude outputs/backups/20261206_antes_armacoes/
do $$
declare
  t uuid := '2ca58112-4498-4dfa-b6d1-550630d5c4a4'; arm uuid; o record; n int := 0;
begin
  select id into arm from products where tenant_id = t and trim(name) = 'Armação Metal Fechado' and category = 'Armação' limit 1;
  if arm is null then raise exception 'Armação não achada'; end if;
  for o in select so.id os_id, s.id sale_id from service_orders so join sales s on s.os_id = so.id and s.status <> 'cancelada'
            where so.tenant_id = t and so.os_number in (9438,9440,9441,9442,9443,9444,9445,9448,9449,9453,9454,9455,9456)
              and not exists (select 1 from os_itens i join products p on p.id = i.product_id where i.os_id = so.id and p.category = 'Armação') loop
    insert into os_itens (os_id, tenant_id, product_id, descricao, quantidade, valor_unitario, valor_total)
      values (o.os_id, t, arm, 'Armação Metal Fechado', 1, 290, 290);
    if not exists (select 1 from sale_items si join products p on p.id = si.product_id where si.sale_id = o.sale_id and p.category = 'Armação') then
      insert into sale_items (sale_id, tenant_id, product_id, description, quantity, unit_price, total)
        values (o.sale_id, t, arm, 'Armação Metal Fechado', 1, 290, 290);
    end if;
    n := n + 1;
  end loop;
  if n <> 13 then raise exception 'Esperava 13 OS, achei %', n; end if;
end $$;
