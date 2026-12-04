# Ficha da Etapa 4: resultado do mês e relatório no OptiFlow

03/12/2026. **Para o Carlos aprovar antes de começar.** Nada foi programado.

## Onde fica
OptiFlow → **Financeiro** → aba nova **"📈 Resultado"** (ao lado do "📊 Resumo"). **Só o dono vê.** Nenhum menu novo.
O PDF e a planilha saem de um botão nessa mesma aba.

## Como está hoje
- O "📊 Resumo" só soma o que entrou e o que saiu no mês. Ele **não diz quanto a loja lucrou**.
- Relatórios já mostra as vendas: total, quantidade, ticket médio e por vendedor. Isso continua igual.
- A conta do lucro existe hoje só no Centofin ("Lucro do mês").
- Novembro na Castanho, pelo OptiFlow (só leitura):
  - 48 vendas, R$ 36.750: crediário R$ 28.880, crédito R$ 5.420, pix R$ 2.050, dinheiro R$ 400;
  - custo cadastrado dos produtos: R$ 5.100;
  - despesas lançadas no OptiFlow: só R$ 263, porque as despesas ficavam no Centofin.
  - Por isso **dezembro é o primeiro mês com lucro certo** no OptiFlow.

## O que você vai ver na aba "📈 Resultado"
Escolhe o mês (começa no mês atual) e vê, de cima para baixo:
1. **Vendeu**: as vendas do mês, pela data da venda. O crediário conta inteiro no dia da venda.
2. **− Custo do que vendeu** (lente e armação; veja a pergunta 1).
3. **− Taxa do cartão**: crédito, débito e parcelado, com as mesmas taxas do Centofin (débito 2%, crédito 4%,
   parcelado 13%). Você pode mudar as taxas em "Ajustes da loja".
4. **= Sobrou das vendas**, e quanto isso é em %.
5. **− Despesas**: as da Etapa 3 (aluguel, salário, DAS...), com as 5 maiores mostradas.
6. **= Lucro da loja.**
7. À parte: **Você tirou** (retirada do dono) e **Empréstimos e parcelas** → **Sobrou de verdade**.
8. Embaixo, um resumo:
   - **Vendas:** quantas, ticket médio, por forma de pagamento e as lentes que mais saíram.
   - **Dinheiro que entrou no mês:** inclui parcelas de crediário de vendas antigas.
   - **Conta do laboratório:** o que as vendas mandaram e o que foi passado.
9. Botões **"PDF do mês"** (para você ou para a contadora) e **"Planilha para a contadora"** (Excel com vendas, entradas e
   despesas do mês).

Mês em andamento aparece com o aviso "o mês ainda não fechou".

## O que NÃO muda
- Venda, OS, Crediário, Laboratório, Caixa do dia, Contas a pagar e a aba Resumo.
- A tela Relatórios continua igual.
- O Gerente e os vendedores não veem a aba nova.
- As outras lojas: liga só na Castanho.
- Centofin: continua com o "Lucro do mês" dele. Na Etapa 6 conferimos se os dois batem.
- O OptiFlow **não calcula imposto**: o DAS entra como despesa (Etapa 3).

## Dados
Nada de tabela nova. Só as taxas do cartão entram em "Ajustes da loja", com cópia antes. A conta é feita com o que já está
no OptiFlow (vendas, itens, cadastro de produtos, despesas, conta do laboratório).

## Como vou testar e mostrar
Testes com números inventados e prévia com os números reais da Castanho (só leitura), no computador e no celular. Vou
conferir dezembro no OptiFlow e no Centofin lado a lado. Só publico com o seu "pode publicar".

## Duas perguntas
1. **Custo da lente e da armação.** No cadastro dos produtos, o custo de novembro deu R$ 5.100 (14% das vendas). Mas só
   5 armações estão com item na venda, e o custo da lente no cadastro (média de R$ 86,60) não é o preço da tabela do
   laboratório. Qual custo uso?
   - **(A, recomendo)** O mesmo da conta do laboratório: a lente própria pelo preço da tabela (Mf Foto Blu 70, Mf Foto
     Ar 40...) + R$ 50 por armação. A lente do Altos entra pelo que foi pago a ele, como despesa de fornecedor.
     Assim o lucro e a conta do laboratório usam a mesma regra que você já aprovou.
   - **(B)** O custo do cadastro de cada produto.
2. **PDF para a contadora:** a Ana recebe do jeito de hoje, pelo Centofin, até a virada (Etapa 6), **(recomendo)**? Ou
   ela já passa a receber pelo OptiFlow a partir de dezembro?

## Andamento
- 03/12/2026: Carlos respondeu "A, e pode fazer". Pergunta 2 sem resposta: fica o recomendado (a Ana recebe pelo Centofin
  até a virada).
- **Correções desta ficha:**
  - Novembro vendeu **R$ 52.570** e não R$ 36.750. A conta de antes esqueceu a entrada que o cliente paga na hora.
  - Na opção A misturei duas tabelas:
    - os números da ficha (Mf Foto Blu 70, Mf Foto Ar 40...) são o **preço de compra** do par;
    - a conta do laboratório usa a **tabela do laboratório** (Mf Foto Blu 140, Mf Foto Ar 80...), que é dinheiro guardado.
  - Fiz o custo pelo **preço de compra**, que são os números que o Carlos viu, + R$ 50 por armação. A tela mostra à parte
    quanto as vendas mandaram para o laboratório. A confirmar com o Carlos.
- Feito (NÃO publicado):
  - `src/pages/financeiro/resultado.ts` (conta) e `ResultadoTela.tsx` (aba "📈 Resultado", PDF e Excel pelo
    `abrirDocumentoImprimivel`);
  - `carregarItens` exportado em `lab/ContaLabTela.tsx`, com opção de preço;
  - teste `scripts/teste-resultado.mjs` OK; tsc, build e os testes das Etapas 1 a 3 OK.
- Prévia (dados reais, nada gravado), fotos em `etapa4_telas/`:
  - **Novembro:** vendeu R$ 52.570 em 48 vendas, custo R$ 4.580, taxa R$ 451,60.
  - **Dezembro até 03/12:** vendeu R$ 13.260 em 11 vendas, **igual ao Centofin**; conta do laboratório R$ 1.545, igual à
    Etapa 2.
  - **Diferenças com o Centofin:**
    - custo: Centofin R$ 1.855 (custo do cadastro) × OptiFlow R$ 1.070 (preço de compra);
    - taxa: Centofin R$ 96 × OptiFlow R$ 88,40;
    - a retirada de R$ 100 está só no Centofin.
- Banco: `PREPARADA_resultado_taxas_cartao.sql` (3 colunas em lab_ajustes + taxas 2/4/13 da Castanho). Não aplicado.
- 04/12/2026: Carlos "Sim, pode publicar" (custo pelo preço de compra confirmado). Taxas aplicadas
  (`APLICADA_20261204_resultado_taxas_cartao.sql`, cópia em `backup_etapa4_20261204/`), commit no OptiFlow, site no ar.
