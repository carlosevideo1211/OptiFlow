# Ficha da Etapa 3B: ler o extrato do banco no OptiFlow

04/12/2026. **Para o Carlos aprovar antes de começar.** Nada foi programado.

## Onde fica
OptiFlow → **Financeiro**, botão **"🏦 Ler extrato"** ao lado do "➖ Despesa". **Só você vê.** Nenhum menu novo.

## Como está hoje
- O Centofin já lê extrato: o arquivo do banco (OFX ou CSV) de graça, e PDF ou print pela leitura inteligente que você
  já autorizou em 25/10/2026.
- Na Castanho, de julho a outubro, entraram 142 saídas pelo extrato (R$ 42.900). Quase todas ficaram como "Outros",
  porque o banco escreve só "PIX ENVIADO" ou "COMPRA ELO DEBITO".
- O OptiFlow não lê extrato. Mas ele já usa o leitor do Centofin para a foto dos envelopes do laboratório. **Vou fazer
  igual: o OptiFlow manda o extrato e o Centofin só lê e devolve a lista.** Nada é gravado lá, e **não precisa de chave
  nova**: usa a mesma ligação dos envelopes.

## O que você vai ver
1. **"🏦 Ler extrato"** → escolhe o arquivo: PDF baixado do app do banco, print da tela, OFX ou CSV.
2. O sistema mostra **só as saídas que ainda não estão lançadas**. Uma saída já está lançada quando há uma despesa de
   mesmo valor, com até 3 dias de diferença. As entradas não aparecem, porque as vendas e o crediário já entram sozinhos.
3. Em cada saída, você toca em uma opção:
   - **É despesa** (com os botões de categoria da Etapa 3: Fornecedor, Aluguel, Salário...);
   - **É retirada** (sua);
   - **Passei para o laboratório** (vira um "Passei" na conta do laboratório);
   - **Ignorar** (transferência entre contas, por exemplo).
4. **Aprende os nomes:** se você disse que "PIX ENVIADO MARIA" é Salário, da próxima vez ele já vem marcado como Salário.
   "Ignorar" também é lembrado.
5. **"Lançar"** grava tudo de uma vez como despesas pagas na data do extrato. Ler o mesmo extrato de novo não repete
   nada.

## O que NÃO muda
- As despesas, as contas fixas e o Resultado da Etapa 4. O que for lançado pelo extrato entra normalmente no lucro.
- O Gerente e as outras lojas não veem nada.
- Centofin:
  - ganha só uma porta nova de leitura (igual à dos envelopes) e não grava nada;
  - a leitura dele, que você usa hoje, continua igual até a virada (Etapa 6).
- O banco e a sua senha: o sistema **nunca entra no banco**. Você baixa o extrato e manda o arquivo.

## Dados
- Uma tabela pequena para os nomes aprendidos.
- Uma marca em cada despesa vinda do extrato, para não repetir.
- Cópia antes de qualquer mudança.

## Custo
- OFX e CSV: grátis.
- PDF e print: usam a mesma leitura inteligente do Centofin, que custa centavos por extrato e já está autorizada.

## Como vou testar e mostrar
Testes com extratos inventados: saída já lançada, valor repetido, nome aprendido, "Passei". Prévia com um extrato de
verdade, se você mandar um, mostrando o que apareceria, sem lançar nada. Fotos no computador e no celular. Só publico com
o seu "pode publicar".

## Duas perguntas
1. **Qual banco e qual arquivo você costuma baixar?** O PDF do app (recomendo, é o mais fácil) ou o OFX/CSV do site?
   Pode me dizer só o nome do banco. **Não mande senha nem print com dados de acesso.**
2. **O "Passei para o laboratório"** pelo extrato vira um "Passei" na conta do laboratório automaticamente
   **(recomendo)**? Ou você prefere continuar apertando o "Passei" lá no Laboratório?

## Andamento
- 04/12/2026: Carlos respondeu:
  - "O banco que controla os valores do laboratorio é o Nubank";
  - "Passei" automático: sim;
  - "Pode fazer".
- Como ele disse que o Nubank é a conta do laboratório, a tela pergunta **de qual conta é o extrato**:
  - **Loja:** só as saídas. Opções: despesa, retirada, Passei para o laboratório ou ignorar.
  - **Laboratório (Nubank):** entradas são Passei ou Solar pagou; saídas são compra do laboratório. Só conta a partir de
    01/12/2026.
- Nada vem marcado sozinho: só o que já foi ensinado (🧠). Isso evita lançar errado com um clique.
- Feito (NÃO publicado):
  - OptiFlow:
    - `src/pages/financeiro/extrato.ts` (comparar, aprender e montar o que gravar);
    - `ExtratoTela.tsx` (botão "🏦 Ler extrato");
    - função `supabase/functions/ler-extrato` (cópia de ler-envelopes);
    - teste `scripts/teste-extrato.mjs` OK.
  - Centofin:
    - porta `/api/integracao/optiflow/ler-extrato` em `integracao.py`: só lê, máximo de 10 MB;
    - teste no fim de `testes/test_reposicao.py` OK.
- Prévia com um extrato INVENTADO (não tenho um de verdade):
  - "Lançar 4" gravou na memória da prévia;
  - lendo de novo, só sobrou a saída não escolhida;
  - fotos em `etapa3B_telas/`.
- Banco: `PREPARADA_extrato.sql` (tabela `extrato_regras` + `extrato_id` em financial_transactions e lab_caixa_mov).
- Na publicação, nesta ordem:
  1. Centofin publicado com backup;
  2. SQL;
  3. `supabase functions deploy ler-extrato`;
  4. commit e push.
- 04/12/2026: Carlos "Pode publicar". Centofin publicado (backup `mei-banco-20261204-0039.db` / `mei-codigo-20261204-0039.tgz`), SQL aplicado, função ler-extrato publicada, commit no OptiFlow.
