# Ficha da Etapa 3: despesas e contas a pagar no OptiFlow

03/12/2026. **Para o Carlos aprovar antes de começar.** Nada foi programado.

## Onde fica
OptiFlow → **Financeiro**, a tela que já existe (abas Caixa do dia, Lançamentos, Contas a Receber, Contas a Pagar, Fluxo,
Resumo). **Nenhum menu novo.** Melhoro a aba **📤 Contas a Pagar** e ponho um botão rápido no alto.

## Como está hoje
- Na Castanho há só 3 despesas lançadas no OptiFlow (R$ 263). As despesas de verdade estão no Centofin (novembro: cerca de
  R$ 32.700, entre fixas, folha, impostos, empréstimos e fornecedores).
- Para lançar uma despesa no OptiFlow é preciso abrir um formulário de 7 campos, uma por uma. Não existe conta fixa nem
  parcelado.
- **Toda despesa paga no OptiFlow já vai sozinha para o Centofin** pela ponte. Então, depois desta etapa, você lança só no
  OptiFlow e o Centofin recebe.

## O que muda
1. **Botão "➖ Despesa" no alto do Financeiro, com 3 campos:** valor, o que é (botões: Fornecedor, Aluguel, Salário,
   Água/Luz, Internet, Impostos/DAS, Empréstimo, Retirada do dono, Outros) e "paguei hoje" ou "vence dia ___". Mais um
   campo opcional: **"em quantas vezes?"**. Com 3 vezes, por exemplo, ficam 3 contas a pagar, uma por mês.
2. **📌 Contas fixas** (dentro de Contas a Pagar): você cadastra uma vez (nome, valor, dia do mês: aluguel, internet, DAS,
   contadora...). **Todo mês a conta aparece sozinha** em Contas a Pagar.
   - Botão **"Paguei"** (se o valor mudou, você corrige na hora).
   - Aviso **3 dias antes de vencer** e de conta atrasada, no próprio Financeiro. No Início entra na Etapa 5.
   - O DAS do Centofin (R$ 2.264,41) vem pronto como a primeira conta fixa.
3. **Retirada do dono separada:** dinheiro que você tira para você não conta como despesa da loja. Ele aparece à parte
   ("Retiradas do mês"), para o lucro da Etapa 4 sair certo.
4. Os cartões do alto ganham **"Vence esta semana"** e as **contas atrasadas** ficam em destaque no Contas a Pagar.

## O que NÃO muda
- Venda, OS, Crediário, Laboratório e o Caixa do dia.
- Os lançamentos que já existem e o formulário completo (continua no "Nova Despesa" de sempre).
- As outras lojas: liga só na Castanho.
- Centofin: continua recebendo tudo pela ponte. O DAS de lá eu só **pauso** (com o seu ok, na publicação) para não cobrar
  duas vezes; nada é apagado.

## Dados
Uma tabela nova para as contas fixas. As despesas continuam na mesma tabela de hoje (financial_transactions), e a retirada
vira uma categoria marcada. Cópia antes de qualquer mudança.

## Como vou testar e mostrar
Testes com números inventados, prévia com os dados reais da Castanho (só leitura), fotos no computador e no celular.
Publico só com o seu "pode publicar".

## Duas perguntas
1. **Gerente:** hoje o Gerente da Castanho também vê o Financeiro. O que é novo (contas fixas, retiradas) aparece **só
   para você** e o Gerente continua vendo só o que vê hoje (recomendo)? Ou o Gerente vê tudo?
2. **Extrato do banco:** ler o extrato (PDF ou foto) e mostrar só as saídas que faltam lançar ("É despesa / É retirada /
   Ignorar") precisa de uma leitura por inteligência artificial no OptiFlow, com chave própria, que você colaria no
   servidor. É a parte maior. **Recomendo fazer numa parte separada (Etapa 3B)**, depois desta funcionar. Ou faço tudo junto?

## Andamento
- 03/12/2026: Carlos respondeu "Sim, pode fazer": o novo só para o dono; extrato fica para a Etapa 3B.
- Feito (ainda NÃO publicado): `src/pages/financeiro/despesas.ts` (contas), `DespesasNovo.tsx` (botão ➖ Despesa,
  avisos, 📌 Contas fixas), mudanças em `FinanceiroPage.tsx`; teste `scripts/teste-despesas.mjs` OK; tsc e build OK;
  testes das Etapas 1 e 2 continuam OK.
- Prévia com os dados reais da Castanho (nada gravado): fotos em `etapa3_telas/` (PC e celular, sem passar da largura).
  Testado: despesa de R$ 1.200 em 3x virou 3 contas de R$ 400 (dez, jan, fev); o DAS de 20/12 apareceu sozinho.
- Banco: `PREPARADA_despesas_contas_fixas.sql` (não aplicado). Na publicação: cópia, aplicar, pausar o DAS do Centofin
  (só com o ok), commit só dos meus arquivos, conferir, LEIA-ME.
