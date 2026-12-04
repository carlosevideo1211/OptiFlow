# Ficha da Etapa 2: conta do laboratório no OptiFlow

03/12/2026. **Para o Carlos aprovar antes de começar.** Nada foi programado.

## Onde fica
OptiFlow → **Lentes → Laboratório**, numa aba nova: **💰 Conta do laboratório** (ao lado da Lista de compra).
O Laboratório já só aparece para o dono, então funcionário não vê nada disso. **Não vai para o Financeiro**: a conta do
laboratório é controle interno (não é entrada, gasto nem lucro), como você decidiu.

## O que você vai ver
1. **Quatro números no alto** (contando desde 01/12/2026):
   - **As vendas mandaram:** o que cada venda/OS entregue passa para o laboratório. Hoje: **R$ 1.545 em 11 vendas**.
   - **Já passei:** o que você transferiu da conta da loja para a do laboratório.
   - **Falta passar:** a diferença, com o botão **✅ Passei** (já vem com o valor que falta; é só confirmar).
   - **Saldo da conta:** o que passou + o que a Solar pagou − as compras pagas pelo laboratório.
2. **Compra grande:** "Pedido em 11/01/2027: a lista dá cerca de R$ X; na conta tem R$ Y; **faltam R$ Z**" (usa o custo da
   Lista de compra da Etapa 1).
3. **Solar:** quanto a Solar recebeu em lentes (pelos envios que você já registra), quanto pagou e quanto ainda deve, com o
   botão **A Solar pagou**.
4. **Botões:** ✅ Passei · A Solar pagou · Compra paga pelo laboratório (compra grande, armações) · Acerto do saldo.
5. **Listas:** as últimas vendas (número, dia, lentes, armações, total) e os lançamentos feitos (com "desfazer").

## A regra (a mesma do Centofin, que você já aprovou)
- Cada venda ou OS entregue manda na hora: **preço da tabela** de cada lente do estoque próprio + **R$ 50 por armação**.
- Lente comprada no **Altos** (fornecedor local) não manda nada.
- A conta começou vazia e conta desde **01/12/2026**.

## O que NÃO muda
- Telas de venda, OS, Crediário e Financeiro (nenhum campo novo).
- As outras abas do Laboratório.
- As outras lojas: a conta liga só na Castanho.

## Dados
Uma tabela nova só para os lançamentos da conta (Passei, Solar, compra e acerto). A data de início fica nos Ajustes da
loja. Não mexe em venda, OS nem estoque.

## Como vou testar e mostrar
Testes com números inventados e uma prévia com os números reais da Castanho, só de leitura. A prévia tem que dar os mesmos
R$ 1.545 do Centofin. Fotos no computador e no celular. Publico só com o seu "pode publicar".

## Uma pergunta: até a virada, onde você aperta "Passei"?
- **A (recomendo):** só no OptiFlow, e a ponte leva os lançamentos para o Centofin. Os dois mostram o mesmo número e você
  lança uma vez só. O Centofin precisa de um pequeno ajuste, publicado junto.
- **B:** só no OptiFlow, e o Centofin fica parado nessa parte (para ele, continua "falta passar R$ ...") até a virada.

**Resposta do Carlos (03/12/2026):** "A, e pode fazer".

## Andamento (03/12/2026): pronto, esperando o "pode publicar"
- OptiFlow: `src/pages/lab/contaLab.ts` (regras), `src/pages/lab/ContaLabTela.tsx` (tela), aba nova em `LaboratorioLentes.tsx`;
  migração `PREPARADA_lab_caixa.sql` (tabela `lab_caixa_mov`, `lab_ajustes.caixa_inicio` e `armacao_lab`; Castanho 01/12 e R$ 50).
- Ponte (`centofin-sync/index.ts`): manda `lab_caixa` {inicio, movs} quando a conta está ligada.
- Centofin: `lab_caixa.py` (guardar_do_optiflow, trava os botões), `integracao.py` (campo lab_caixa), `index.html` (só mostra).
- Conferido: tsc, build, deno check, 6 testes do OptiFlow, 70 testes do Centofin (só test_chamar, que já falhava), node --check,
  robo_palavras. Prévia real: R$ 1.545 em 11 vendas, igual ao Centofin. Fotos em `etapa2_telas/`.
- Publicar nesta ordem: 1) SQL; 2) Centofin (backup + publicar); 3) ponte (deploy); 4) site (push); 5) conferir o próximo envio.
