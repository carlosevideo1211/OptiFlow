# Ficha da Etapa 8: nota das lentes para as óticas que compram do laboratório

05/12/2026. **Para o Carlos aprovar antes de começar.** Nada foi programado.

## O que o Carlos pediu
"As lentes que forem vendidas possa emitir um deste [Nota / Pedido] para enviar para as óticas que compram com a gente
mostrando o que elas compraram." Ele vai mandar as fotos das lentes vendidas em cada atendimento e de cada compra, a
começar por dezembro.

Respostas dele (05/12/2026):
1. Óticas: a Solar e outras que ele ainda vai cadastrar.
2. A nota de exemplo é só o modelo. O preço é o da tabela do laboratório.
3. A nota sai por compra, por semana ou por mês. Mostra o que a ótica comprou, o que ela já pagou e o que ainda falta.

## O que já existe no OptiFlow
- **Laboratório → "Enviar para loja":** você marca as lentes por grau. O sistema dá baixa no estoque do laboratório e
  imprime uma guia. Hoje as lojas estão escritas no código (Castanho e Solar), e ninguém usou esse botão até agora.
- **Conta do laboratório:** o botão "A Solar pagou" já registra os pagamentos, e o extrato do Nubank já reconhece o Josué
  como Solar.

## Onde fica
**Laboratório → aba nova "🧾 Óticas"**. Só você vê.

## O que você vai ver
1. **Cadastro das óticas:** nome, WhatsApp e o preço de cada lente. Por padrão vale o preço da tabela do laboratório,
   mas você pode mudar o preço de uma ótica.
2. **Nova venda para uma ótica:** você escolhe a ótica e as lentes, com a quantidade e o grau, se quiser. As lentes saem
   do estoque do laboratório.
3. **A nota**, no mesmo modelo da sua imagem:
   - cada lente com a quantidade, o preço e o total;
   - o total geral e o número de peças;
   - **o que a ótica já pagou e o que ainda falta**.

   Ela sai em PDF, pronta para mandar pelo WhatsApp. Você escolhe o período: **uma compra, a semana ou o mês**.
4. **Pagamentos:** o botão "A ótica pagou" vale para cada ótica. Quando o pagamento chega pelo extrato do Nubank, ele
   entra sozinho, pelo nome que você já ensinou.

## Dezembro pelas fotos
- Você me manda as fotos de cada venda e de cada compra.
- Eu leio, mostro a lista para você conferir e só lanço depois do seu ok.
- Depois disso, o lançamento passa a ser feito no próprio sistema, sem precisar de foto.

## O que NÃO muda
- A Castanho, a conta do laboratório, o Resultado e o estoque da loja continuam como estão.
- Não manda nada sozinho pelo WhatsApp: quem envia a nota é você.

## Duas perguntas
1. **"As fotos de cada compra"** são as compras que o **laboratório faz** (no fornecedor) ou as que **a ótica faz** com
   vocês?
2. A venda para a ótica **dá baixa no estoque do laboratório** (recomendo), ou é só para a nota?

## Andamento
- 05/12/2026: "Pode fazer" (as 2 perguntas ficaram sem resposta; segui a recomendação: a venda tira do estoque do laboratório).
  Feito em prévia, NÃO publicado:
  - aba "🏪 Óticas" (`src/pages/lab/OticasTela.tsx`);
  - conta pura em `src/pages/lab/notaOtica.ts`, testada em `scripts/teste-nota-otica.mjs`;
  - lojas dinâmicas em `src/pages/lab/oticasLista.ts`;
  - "Dia" da venda no envio;
  - a conta do laboratório separa o pagamento de cada ótica.
- Banco: `PREPARADA_20261205_oticas.sql` cria `lab_oticas` (Solar desde 01/12/2026, devendo 0) e `lab_caixa_mov.otica`, e
  troca `lab_enviar` (aceita as óticas e `p_data`). Só aplicar com o "pode publicar".
- Prévia: duas vendas de EXEMPLO para a Solar e o pagamento real de 03/12 (R$ 760). Fotos em `nota_oticas/`.
- A confirmar com o Carlos: quanto a Solar devia em 30/11. O pagamento de 03/12 pode ser de compras de novembro.

- 05/12/2026: vendas da Solar de 01/12 (envio 1, R$ 850) e 03/12 (envio 2, R$ 580) lançadas pelas fotos, com o pagamento de
  R$ 580 em 03/12. Conta: comprou 1.430, pagou 1.340, falta 90. 6 graus negativos a acertar na contagem de 21/12.
