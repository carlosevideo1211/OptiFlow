-- APLICADA em 04/12/2026 (ok do Carlos: "Sim, pode publicar"); preparada em 03/12/2026 (Etapa 4 do cronograma estoque e financeiro no OptiFlow: resultado do mês). Aplicar só na
-- publicação, com o ok do Carlos. Só acrescenta 3 colunas; não apaga nem muda nada que já existe.
--   lab_ajustes.taxa_debito / taxa_credito / taxa_parcelado: taxa da maquininha (%), para o resultado do mês.
--   Sem valor = a tela pede para informar (taxa zero na conta). RLS de lab_ajustes já é só do dono (lab_pode).
alter table lab_ajustes add column if not exists taxa_debito numeric(5,2);
alter table lab_ajustes add column if not exists taxa_credito numeric(5,2);
alter table lab_ajustes add column if not exists taxa_parcelado numeric(5,2);

-- Castanho: as mesmas taxas que estavam no Centofin (débito 2%, crédito 4%, parcelado 13%)
update lab_ajustes set taxa_debito = 2, taxa_credito = 4, taxa_parcelado = 13
  where tenant_id = '2ca58112-4498-4dfa-b6d1-550630d5c4a4' and taxa_credito is null;
