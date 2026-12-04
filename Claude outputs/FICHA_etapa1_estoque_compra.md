# Ficha da Etapa 1: estoque e compra grande no OptiFlow

03/12/2026. **Para o Carlos aprovar antes de começar.** Nada foi programado.

## Onde fica
OptiFlow → **Lentes → Laboratório**. Hoje lá já existem as abas: 📦 Estoque e envio · 🧳 Viagem · 📊 Relatório do mês ·
🛒 Lista de compra · 🧾 Envios feitos. **Nenhuma aba nova:** melhoro as duas que já existem, mais um botão de ajustes.

## O que muda

### 1. 🛒 Lista de compra (melhorada)
Hoje ela olha só o estoque da casa, compra para 1, 2 ou 3 meses e só entra o grau que saiu 2 vezes ou mais.
Passa a ser a lista da **compra grande**, como fizemos no Centofin:
- **Estoque geral:** casa + loja da Castanho (hoje só a casa).
- **Procura:** o que saiu pelas OS da Castanho, o que foi para a Solar e o que foi **comprado no Altos** (hoje o Altos não conta).
- **Quanto comprar:** o que sai em **3 meses + 15 dias de entrega + 15 de reserva**, menos o que tem. VS em **par**, MF por
  lado. **Lente que nunca saiu fica fora.**
- **Custo estimado** pelo seu preço de compra (Mf Foto Blu 70, Mf Foto Ar 40, Vs Foto Blu 35, Vs Foto Ar 20, Mf Br 45,
  Vs Cr Ar 10 o par).
- **Data do pedido** (11/01/2027) no alto, com "faltam X dias".
- **Antes de 90 dias de histórico (até 25/01/2027):** a lista aparece com o aviso "prévia: ainda tem pouco histórico".
- Continua o **🖨️ Imprimir / Excel**.

### 2. 📊 Relatório do mês (ganha uma parte nova)
Continua tudo o que já tem: o que o laboratório mandou para a Castanho e para a Solar no mês. Ganha a parte
**"Quanto saiu"**: por lente e por grau, no **mês, trimestre, semestre e ano**, com o estoque ao lado. Também mostra os
avisos: **🔴 grau sem lente com procura** e **🟡 grau acabando** antes da compra chegar.

### 3. ⚙️ Ajustes (botão no alto do Laboratório, só o dono)
Uma tela pequena, usada uma vez: preço de compra de cada lente, fornecedor local (Altos), dias de entrega e de reserva, data
do próximo pedido e mínimo da prateleira (hoje 1 par). Fica guardado por loja, e assim as outras lojas não são afetadas.

## O que NÃO muda
- Telas de venda, OS, Crediário e Financeiro.
- As abas Estoque e envio, Viagem e Envios feitos.
- O Centofin continua funcionando igual (a ponte segue mandando os dados).
- Funcionário: vê o Laboratório como hoje. Só quem já pode mexer no laboratório vê os Ajustes.

## Dados
Só uma tabela nova, para os Ajustes da loja (preços, datas, mínimo). Não mexe em estoque nem em venda. Seus preços e a data
11/01/2027 são gravados nela com cópia antes.

## Como vou testar e mostrar
Testes com números inventados, depois uma prévia com os números reais da Castanho (só leitura). Fotos da tela no
computador e no celular para você ver antes de publicar. Publico só com o seu "pode publicar".

## Uma pergunta
Antes dos 90 dias (até 25/01/2027), a lista de compra **aparece com o aviso de "prévia"** (como a lista de hoje, que já
aparece) ou **fica escondida** até lá, como no Centofin?

**Resposta do Carlos (03/12/2026):** antes dos 90 dias a lista **aparece como prévia**.

## Andamento (03/12/2026) — pronto, esperando o "pode publicar"
- Código: `src/pages/lab/compraGrande.ts` (regras), `src/pages/lab/CompraGrandeTelas.tsx` (telas) e `LaboratorioLentes.tsx`
  (botão ⚙️ Ajustes; a Lista de compra antiga saiu e entrou a nova; "Quanto saiu" no fim do Relatório do mês).
- Conferido: `tsc` ok, `npm run build` ok, `scripts/teste-compra-grande.mjs` ok.
- Prévia com os números reais da Castanho (só leitura, nada gravado): fotos em `Claude outputs/etapa1_telas/`.
  Compra para 3 meses: 264 lentes (132 pares) ≈ R$ 5.965 — PRÉVIA (37 dias de histórico; completa em 25/01/2027).
- Na publicação: aplicar `PREPARADA_lab_ajustes.sql` ANTES de subir o site, commit só destes arquivos, push.
