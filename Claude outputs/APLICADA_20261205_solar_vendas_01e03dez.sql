-- Vendas do laboratório para a Ótica Solar em 01/12 e 03/12/2026, lidas das fotos dos envelopes que o Carlos mandou
-- (05/12/2026). Ok do Carlos: "Essas lentes saíram do nosso estoque. Eles pagaram 760,00 + 580".
-- Faz o mesmo que a função lab_enviar com p_data (que não roda pelo terminal porque depende do login).
-- Backup antes: Claude outputs/backups/20261205_antes_solar_dez/
-- Também registra o pagamento de R$ 580 em 03/12 (os R$ 760 do dia já entraram pelo extrato).
do $$
declare
  t uuid := '2ca58112-4498-4dfa-b6d1-550630d5c4a4';
  venda record; it record; env uuid; num integer; pr record; tot_p integer; tot_v numeric; quando timestamptz;
begin
  if exists (select 1 from lab_envios where tenant_id = t and loja = 'solar'
             and (created_at at time zone 'America/Manaus')::date in ('2026-12-01', '2026-12-03')) then
    raise exception 'Já existem vendas da Solar em 01/12 ou 03/12: nada foi lançado.';
  end if;
  for venda in select * from (values ('2026-12-01'::date), ('2026-12-03'::date)) v(dia) order by 1 loop
    quando := (venda.dia::timestamp + interval '12 hours') at time zone 'America/Manaus';
    select coalesce(max(numero), 0) + 1 into num from lab_envios where tenant_id = t;
    insert into lab_envios (tenant_id, numero, loja, loja_nome, obs, created_at)
      values (t, num, 'solar', 'Ótica Solar', 'Lançado pelas fotos dos envelopes', quando) returning id into env;
    tot_p := 0; tot_v := 0;
    for it in select * from (values
      -- 01/12
      ('2026-12-01'::date, 'Vs Foto Ar', 0.00, 0.00, 0.00, '', 2),
      ('2026-12-01', 'Vs Foto Blu', -0.75, 0.00, 0.00, '', 2),
      ('2026-12-01', 'Vs Foto Blu', 0.00, -0.75, 0.00, '', 3),
      ('2026-12-01', 'Vs Foto Blu', 0.00, -1.50, 0.00, '', 1),
      ('2026-12-01', 'Vs Foto Blu', -1.75, 0.00, 0.00, '', 1),
      ('2026-12-01', 'Vs Foto Blu', -2.00, 0.00, 0.00, '', 1),
      ('2026-12-01', 'Vs Foto Blu', 0.00, -0.25, 0.00, '', 1),
      ('2026-12-01', 'Vs Foto Blu', 0.00, -1.25, 0.00, '', 1),
      ('2026-12-01', 'Mf Foto Blu', 0.25, 0.00, 1.75, 'R', 1),
      ('2026-12-01', 'Mf Foto Blu', 0.25, 0.00, 1.75, 'L', 1),
      ('2026-12-01', 'Mf Foto Ar', 0.00, 0.00, 1.00, 'R', 1),
      ('2026-12-01', 'Mf Foto Ar', 0.00, 0.00, 1.00, 'L', 1),
      ('2026-12-01', 'Mf Foto Ar', 0.25, 0.00, 1.75, 'R', 1),
      ('2026-12-01', 'Mf Foto Ar', 0.25, 0.00, 1.75, 'L', 1),
      ('2026-12-01', 'Mf Foto Ar', 0.00, 0.00, 1.50, 'R', 1),
      ('2026-12-01', 'Mf Foto Ar', 0.00, 0.00, 1.50, 'L', 1),
      ('2026-12-01', 'Mf Foto Ar', 1.75, 0.00, 2.75, 'R', 1),
      ('2026-12-01', 'Mf Foto Ar', 2.25, 0.00, 2.75, 'L', 1),
      -- 03/12
      ('2026-12-03', 'Mf Foto Ar', 0.00, 0.00, 1.50, 'R', 2),
      ('2026-12-03', 'Mf Foto Ar', 0.00, 0.00, 1.50, 'L', 1),
      ('2026-12-03', 'Mf Foto Ar', 1.50, 0.00, 3.00, 'R', 1),
      ('2026-12-03', 'Mf Foto Ar', 1.75, 0.00, 3.00, 'L', 1),
      ('2026-12-03', 'Mf Foto Ar', 0.00, 0.00, 1.25, 'R', 1),
      ('2026-12-03', 'Mf Foto Ar', 0.00, 0.00, 1.25, 'L', 1),
      ('2026-12-03', 'Mf Foto Ar', 0.50, 0.00, 1.75, 'R', 1),
      ('2026-12-03', 'Mf Foto Ar', 0.50, 0.00, 1.75, 'L', 1),
      ('2026-12-03', 'Vs Foto Blu', -0.50, 0.00, 0.00, '', 2),
      ('2026-12-03', 'Vs Foto Blu', -1.75, 0.00, 0.00, '', 2),
      ('2026-12-03', 'Vs Foto Ar', -0.25, -1.50, 0.00, '', 1),
      ('2026-12-03', 'Vs Foto Ar', -0.25, -0.75, 0.00, '', 1),
      ('2026-12-03', 'Vs Foto Ar', 0.00, -1.00, 0.00, '', 1),
      ('2026-12-03', 'Vs Foto Ar', 0.00, -0.75, 0.00, '', 1)
    ) x(dia, nome, esf, cil, adicao, olho, qtd) where x.dia = venda.dia loop
      select lp.product_id, lp.preco_par into pr from lab_produto lp join products p on p.id = lp.product_id
        where lp.tenant_id = t and trim(p.name) = it.nome;
      if not found then raise exception 'Lente não achada: %', it.nome; end if;
      insert into lab_grade (tenant_id, product_id, esf, cil, adicao, olho, quantidade)
        values (t, pr.product_id, it.esf, it.cil, it.adicao, it.olho, -it.qtd)
        on conflict (tenant_id, product_id, esf, cil, adicao, olho) do update set quantidade = lab_grade.quantidade - it.qtd, updated_at = now();
      insert into lab_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, envio_id, loja, valor_par, created_at)
        values (t, pr.product_id, it.esf, it.cil, it.adicao, it.olho, -it.qtd, 'envio', env, 'solar', pr.preco_par, quando);
      tot_p := tot_p + it.qtd; tot_v := tot_v + it.qtd * pr.preco_par / 2;
    end loop;
    update lab_envios set pecas = tot_p, valor = round(tot_v, 2) where id = env;
    raise notice 'Venda % de %: % peças, R$ %', num, venda.dia, tot_p, round(tot_v, 2);
  end loop;
  insert into lab_caixa_mov (tenant_id, data, tipo, valor, descricao, otica)
    values (t, '2026-12-03', 'solar', 580, 'Pagamento das lentes de 03/12 (Carlos informou)', 'solar');
end $$;
