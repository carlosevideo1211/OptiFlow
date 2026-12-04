# Ficha da Etapa 6: a virada (a Ótica passa a usar só o OptiFlow)

04/12/2026. **Para o Carlos aprovar antes de começar.** Nada foi programado nem mudado.

## Onde fica
Não tem tela nova. É uma **mudança de costume**: depois do dia que você escolher, as despesas e as contas fixas da Ótica
passam a ser lançadas **só no OptiFlow** (Financeiro → "➖ Despesa", "🏦 Ler extrato" e o Resultado da Etapa 4).

## Como está hoje (conferido agora, só leitura)
- **Vendas e crediário:** já batem nos dois sistemas.
  - Novembro: R$ 64.578,39 recebidos nos dois.
  - Dezembro até hoje: R$ 15.513,47 nos dois.
  - O OptiFlow manda tudo sozinho para o Centofin pela ligação que já existe.
- **Despesas: é aqui que os dois estão diferentes.**
  - Novembro: o Centofin tem R$ 32.904 em despesas (aluguel, funcionários, DAS, empréstimos, saídas de caixa...). O
    OptiFlow tem só R$ 171, porque as outras você lançou direto no Centofin.
  - Dezembro: o Centofin tem 3 despesas lançadas lá (dia 01/12):
    - R$ 1.100 compra de armações;
    - R$ 59,90 NF;
    - R$ 100 retirada.

    Elas não estão no OptiFlow. As outras duas (R$ 110 e R$ 341 de luz) estão nos dois.
- **Contas fixas:**
  - No OptiFlow só existe o DAS (R$ 2.264,41, dia 20).
  - No Centofin você cadastrou em 30/11: Aluguel 3.400, Luz 500, Internet 100, Contador 300, Sistema 300,
    Funcionários 7.800, Martinato 2.800 (até mar/2027) e Lesômetro 350 (até fev/2027). Hoje estão todas **desligadas**
    lá.
- **Custo e taxa de cartão** são diferentes de propósito (você aprovou na Etapa 4):
  - o OptiFlow usa o preço de compra (dezembro: custo R$ 1.070 contra R$ 1.855 no Centofin);
  - a taxa de cartão vem por tipo de pagamento (R$ 88,40 contra R$ 96).

## O que eu faço (depois do seu "pode fazer")
1. **Trazer as despesas do Centofin para o OptiFlow, de 01/11/2026 em diante**, para o Resultado de novembro e de
   dezembro ficar completo no OptiFlow. Cada uma vem com a marca "veio do Centofin", para **não voltar para o
   Centofin pela ligação** (senão ficaria em dobro lá). Os meses antes de novembro ficam no Centofin, como histórico.
2. **Criar as contas fixas no OptiFlow** com os valores que você confirmar (pergunta 2). Elas passam a aparecer no cartão
   "Para hoje" do Início e no Resultado.
3. **Conferir os números:** novembro e dezembro, lado a lado (vendas, despesas e lucro), num PDF para você ver.
4. **No dia da virada:** o PDF do mês para a Ana passa a sair do OptiFlow (Resultado → PDF).

## O que NÃO muda
- **Nada é apagado no Centofin.** A conta continua aberta, com todo o histórico, e a ligação continua mandando as
  vendas para lá. Se um dia precisar voltar, está tudo lá.
- As vendas, o crediário, o laboratório e o estoque: já estão no OptiFlow e continuam iguais.
- O Gerente e as outras lojas não veem nada de diferente.

## Dados
- Cópia do banco do OptiFlow e do Centofin antes de trazer qualquer coisa.
- Trazer duas vezes não repete nada: cada despesa leva o número que tem no Centofin.

## Como vou testar e mostrar
- Primeiro faço uma prévia com os números de verdade, sem gravar nada: a lista do que vai entrar e o Resultado de
  novembro como ficaria.
- Fotos no computador e no celular.
- Só gravo com o seu "pode publicar".

## Três perguntas
1. **De quando trazer as despesas?** Recomendo **de 01/11/2026 em diante** (novembro e dezembro). Ou prefere trazer
   tudo desde setembro?
2. **As contas fixas: os valores estão certos?** Aluguel 3.400, Luz 500, Internet 100, Contador 300, Sistema 300,
   Funcionários 7.800, Martinato 2.800 (até mar/2027), Lesômetro 350 (até fev/2027). Pode me dizer só o que muda.
3. **Qual dia a Ótica para de lançar no Centofin?** Recomendo **01/01/2027**, para dezembro fechar inteiro num lugar
   só. Até lá, o que você lançar no Centofin eu trago junto.

## Andamento
- 04/12/2026: Carlos "Sim, pode fazer". Valem as recomendações: despesas de 01/11/2026 em diante, contas fixas com os
  valores da ficha e virada em 01/01/2027.
- Feito (NÃO publicado):
  - `PREPARADA_virada_despesas_contas_fixas.sql`:
    - 26 despesas do Centofin (nov R$ 32.733,20 + dez R$ 1.259,90), com origin='centofin' e extrato_id='centofin:<id>'
      (rodar de novo não repete);
    - 8 contas fixas a partir de dez/2026, dia 10.
  - Ponte `centofin-sync`: não manda de volta o que tem origin='centofin' (deno check OK).
- Prévia com os números reais (fotos em `etapa6_telas/`):
  - novembro: lucro da loja R$ 28.125,70, sobrou de verdade R$ 14.634,20;
  - Contas a Pagar com as 9 contas fixas (R$ 17.814,41).
- Conferência `etapa6_telas/conferencia_nov_dez.pdf`:
  - novembro: entradas e saídas iguais nos dois;
  - dezembro: vendeu R$ 16.450 (15) igual, despesas e retirada iguais;
  - custo e taxa diferentes de propósito (Etapa 4).
- Na publicação, nesta ordem:
  1. publicar a ponte (`supabase functions deploy centofin-sync`), ANTES do SQL, senão a próxima sincronização mandaria
     as despesas de volta em dobro;
  2. cópia de financial_transactions e contas_fixas da Castanho;
  3. SQL;
  4. commit.
- Depois de publicado: as contas fixas e as despesas novas são lançadas no OptiFlow, que manda sozinho para o Centofin.
  Não lançar mais nada no Centofin. Em 01/01/2027 o PDF da Ana passa a sair do OptiFlow.
- 04/12/2026: Carlos "Pode publicar".
  - Ponte centofin-sync publicada primeiro; cópia em `backup_etapa6_20261204/antes.json`.
  - SQL aplicado (`APLICADA_20261204_virada_despesas_contas_fixas.sql`): 26 despesas (R$ 33.993,10) e 8 contas fixas.
  - Commit 3a1adc9.
  - A sincronização das 22:52 UTC rodou: o Centofin continuou com as mesmas saídas, sem nada em dobro.
