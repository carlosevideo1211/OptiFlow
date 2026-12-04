# Ficha da Etapa 5: avisos no início do OptiFlow

04/12/2026. **Para o Carlos aprovar antes de começar.** Nada foi programado.

## Onde fica
OptiFlow → **Dashboard** (a primeira tela). Um cartão novo, **"🔔 Para hoje"**, no alto, **só para você** (dono). Os
funcionários continuam vendo o Dashboard de hoje, sem mudança. Nenhum menu novo.

## Como está hoje
- O Dashboard mostra vendas, clientes, OS, parcelas vencidas, estoque baixo e consultas. Nada sobre contas a pagar, o
  laboratório ou a viagem.
- Os avisos existem, mas cada um numa tela:
  - conta vencendo: Financeiro → Contas a Pagar;
  - falta passar: Laboratório → Conta do laboratório;
  - compra grande: Laboratório → Lista de compra;
  - viagem: Laboratório → Viagem.
- Na Castanho hoje:
  - a conta do laboratório tem R$ 1.545 para passar e nada foi passado ainda;
  - o DAS vence em 20/12;
  - a compra grande é em 11/01/2027;
  - 4 OS esperam lente;
  - a lista da viagem só liga depois da contagem de 21/12.

## O que você vai ver no cartão "🔔 Para hoje"
Só aparece o que precisa de você. Cada linha tem um botão que leva direto à tela certa.
1. **💸 Contas:** "2 contas atrasadas (R$ ...)" em vermelho. "DAS vence em 3 dias (R$ 2.264,41)" aparece de 3 dias antes
   até o dia.
2. **🏦 Conta do laboratório:** "Falta passar R$ 1.545 para o laboratório". Aparece quando passa de R$ 300 ou de 7 dias
   sem passar.
3. **🧳 Viagem (quarta e sexta):** "Hoje tem viagem: levar 12 lentes, 3 OS esperando". Só liga depois da contagem de 21/12.
4. **👓 Grau acabando na loja:** "5 graus zeraram na prateleira". Conta só os que você costuma vender. Também liga
   depois da contagem, porque hoje há 301 casas zeradas que ainda não foram contadas.
5. **🛒 Compra grande:** de 15 dias antes do pedido até o dia: "Pedido em 11/01 (faltam 10 dias). A conta do laboratório
   cobre / faltam R$ ...".

Sem nada para fazer: "🟢 Tudo em dia".

## O que NÃO muda
- O Dashboard dos funcionários e os números que já estão lá.
- As outras lojas: liga só na Castanho (a mesma chave da Etapa 3).
- Nenhum aviso no WhatsApp (você pediu: aviso só no sistema).
- Venda, OS, Crediário, Laboratório e Financeiro.

## Dados
Nada novo no banco. O cartão só lê o que as Etapas 1 a 4 já guardam.

## Como vou testar e mostrar
Testes com datas inventadas, como quarta, sexta, véspera do pedido e conta atrasada. Prévia com os dados reais da Castanho
(só leitura), no computador e no celular. Só publico com o seu "pode publicar".

## Uma pergunta
**Quando avisar "falta passar para o laboratório"?** Recomendo **quando passa de R$ 300 ou de 7 dias sem passar**, para
não aparecer a cada venda. Ou prefere ver sempre que tiver qualquer valor para passar?

## Andamento
- 04/12/2026: Carlos "Sim, pode fazer" (falta passar: acima de R$ 300 ou 7 dias sem passar).
- Feito (NÃO publicado):
  - `src/pages/financeiro/avisosInicio.ts`: a regra dos avisos;
  - `CartaoParaHoje.tsx`: o cartão, ligado no `DashboardPage`;
  - teste `scripts/teste-avisos-inicio.mjs` com datas inventadas (quarta e sexta, véspera do pedido, conta atrasada) OK;
  - tsc, build e os testes das Etapas 1 a 4 OK.
- Prévia com os dados reais de hoje: só aparece "Falta passar R$ 1.545,00 para o laboratório". Numa foto de exemplo
  acrescentei duas contas inventadas (marcadas "exemplo"). No celular o cartão cabe na largura.
  Fotos em `etapa5_telas/`.
- Banco: nada novo. Publicar = commit e push.
- 04/12/2026: Carlos "Pode publicar". Commit no OptiFlow e site no ar (sem mudança no banco).
