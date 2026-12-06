-- Envio do laboratório para a Ótica Evangelista (Castanho) em 02/12/2026, lido das fotos dos envelopes (06/12/2026).
-- Carlos: "o resto é toda da Evangelista"; "O certo é o que esta no envelope e o que não tem no estoque é comprado no
-- fornecedor". Por isso ficam FORA (compradas no fornecedor): Mf Foto Blu +0,50 ad 2,50 D/E, Vs Foto Ar -2,00/-3,50 e
-- Vs Foto Blu -2,25/-0,50. Vs Foto Blu -2,50/-1,00 entra uma vez só (aparecia em duas fotos; a OS tem uma).
-- Faz o mesmo que lab_enviar(p_loja 'castanho', p_data 02/12): tira do laboratório e, para os produtos da grade da loja,
-- dá entrada no estoque da loja. Backup antes: Claude outputs/backups/20261206_antes_evangelista_0212/
do $$
declare
  t uuid := '2ca58112-4498-4dfa-b6d1-550630d5c4a4';
  it record; env uuid; num integer; pr record; tot_p integer := 0; tot_v numeric := 0;
  quando timestamptz := ('2026-12-02'::timestamp + interval '12 hours') at time zone 'America/Manaus';
begin
  if exists (select 1 from lab_envios where tenant_id = t and loja = 'castanho' and not desfeito
             and (created_at at time zone 'America/Manaus')::date = '2026-12-02') then
    raise exception 'Já existe envio para a Castanho em 02/12: nada foi lançado.';
  end if;
  select coalesce(max(numero), 0) + 1 into num from lab_envios where tenant_id = t;
  insert into lab_envios (tenant_id, numero, loja, loja_nome, obs, created_at)
    values (t, num, 'castanho', 'Ótica Evangelista (Castanho)', 'Lançado pelas fotos dos envelopes', quando) returning id into env;
  for it in select * from (values
    ('Vs Foto Ar', -2.25, -0.50, 0.00, '', 1), ('Vs Foto Ar', -1.75, -1.00, 0.00, '', 1), ('Vs Foto Ar', -1.75, 0.00, 0.00, '', 1),
    ('Vs Foto Ar', -1.25, 0.00, 0.00, '', 1), ('Vs Foto Ar', 0.00, -1.25, 0.00, '', 2), ('Vs Foto Ar', -0.25, -0.50, 0.00, '', 1),
    ('Vs Foto Ar', -0.50, -0.75, 0.00, '', 1), ('Vs Foto Ar', 0.00, -1.75, 0.00, '', 1), ('Vs Foto Ar', 0.00, -0.75, 0.00, '', 1),
    ('Vs Foto Blu', -2.00, -0.50, 0.00, '', 1), ('Vs Foto Blu', -2.50, -1.00, 0.00, '', 1), ('Vs Foto Blu', -0.50, -1.50, 0.00, '', 1),
    ('Vs Foto Blu', 1.75, -0.75, 0.00, '', 1), ('Vs Foto Blu', 0.25, -1.25, 0.00, '', 1),
    ('Vs Cr Ar', 0.75, -1.00, 0.00, '', 1), ('Vs Cr Ar', 0.25, -0.50, 0.00, '', 1), ('Vs Cr Ar', 2.00, 0.00, 0.00, '', 1),
    ('Vs Cr Ar', 2.25, -0.25, 0.00, '', 1),
    ('Mf Foto Blu', 0.00, 0.00, 2.25, 'R', 1), ('Mf Foto Blu', 0.00, 0.00, 2.25, 'L', 1),
    ('Mf Foto Blu', 0.00, 0.00, 1.25, 'R', 1), ('Mf Foto Blu', 0.00, 0.00, 1.25, 'L', 1),
    ('Mf Foto Blu', 0.00, 0.00, 1.00, 'R', 2), ('Mf Foto Blu', 0.00, 0.00, 1.00, 'L', 2),
    ('Mf Foto Blu', 0.25, 0.00, 1.00, 'R', 1),
    ('Mf Foto Ar', 1.00, 0.00, 2.25, 'R', 1), ('Mf Foto Ar', 1.00, 0.00, 2.25, 'L', 1),
    ('Mf Br', 2.00, 0.00, 2.00, 'R', 1), ('Mf Br', 2.00, 0.00, 2.00, 'L', 1)
  ) x(nome, esf, cil, adicao, olho, qtd) loop
    select lp.product_id, lp.preco_par into pr from lab_produto lp join products p on p.id = lp.product_id
      where lp.tenant_id = t and trim(p.name) = it.nome;
    if not found then raise exception 'Lente não achada: %', it.nome; end if;
    insert into lab_grade (tenant_id, product_id, esf, cil, adicao, olho, quantidade)
      values (t, pr.product_id, it.esf, it.cil, it.adicao, it.olho, -it.qtd)
      on conflict (tenant_id, product_id, esf, cil, adicao, olho) do update set quantidade = lab_grade.quantidade - it.qtd, updated_at = now();
    insert into lab_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, envio_id, loja, valor_par, created_at)
      values (t, pr.product_id, it.esf, it.cil, it.adicao, it.olho, -it.qtd, 'envio', env, 'castanho', pr.preco_par, quando);
    if exists (select 1 from lentes_grade_produto g where g.tenant_id = t and g.product_id = pr.product_id) then
      insert into lentes_grade (tenant_id, product_id, esf, cil, adicao, olho, quantidade)
        values (t, pr.product_id, it.esf, it.cil, it.adicao, it.olho, it.qtd)
        on conflict (tenant_id, product_id, esf, cil, adicao, olho) do update set quantidade = lentes_grade.quantidade + it.qtd, updated_at = now();
      insert into lentes_grade_mov (tenant_id, product_id, esf, cil, adicao, olho, delta, motivo, obs)
        values (t, pr.product_id, it.esf, it.cil, it.adicao, it.olho, it.qtd, 'entrada', 'Envio do laboratório #' || num);
    end if;
    tot_p := tot_p + it.qtd; tot_v := tot_v + it.qtd * pr.preco_par / 2;
  end loop;
  update lab_envios set pecas = tot_p, valor = round(tot_v, 2) where id = env;
end $$;
