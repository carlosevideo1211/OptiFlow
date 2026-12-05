# Cronograma: estoque e financeiro completos no OptiFlow

Montado em 03/12/2026 a pedido do Carlos ("Pode montar o cronograma"). **Nada foi programado nem alterado.**

## Por que
O Carlos sempre quis estes controles no OptiFlow. Eles foram feitos primeiro no Centofin MEI (escritório da Castanho,
Etapas 1 a 8, 01 a 03/12/2026) para mostrar, funcionando, o que ele queria. Agora vêm para o OptiFlow. Os dados já nascem
aqui. Quando o OptiFlow fizer tudo, a Ótica usa um sistema só, e o Centofin continua sendo o produto para outros MEIs.

## Regras (combinadas com o Carlos em 03/12/2026)
1. **Ficha antes de cada etapa.** Ela diz o que vai ser feito, ONDE fica (tela do OptiFlow), o que o Carlos vai ver e o
   que não muda. Só começa com o "pode fazer" dele.
2. Uma etapa de cada vez: testada com os dados reais da Castanho (só leitura ou cópia), mostrada a ele e publicada só com o ok
   dele ("pode publicar"). Mudar dado só com cópia antes e com o ok dele.
3. **Para a ótica, não só para a Castanho.** As regras da loja ficam em "Ajustes da loja" (preço do laboratório,
   fornecedor local, mínimo da prateleira, dias de viagem, data da compra, preço de compra das lentes). As funções novas
   ligam primeiro **só na Castanho**; as outras lojas não veem nada até alguém ligar.
4. **O OptiFlow continua simples.** O novo fica em poucos lugares do menu (Laboratório e Financeiro). Nenhum campo novo nas
   telas de venda e OS. Funcionário não vê nada do financeiro (só o dono). Tudo testado no celular.
5. **Nada sai do Centofin** enquanto a parte do OptiFlow não estiver pronta e aprovada. Em cada parte combina-se a **data
   de virada**: dali em diante lança-se só no OptiFlow, e o Centofin para de mostrar aquela parte para a Ótica.
6. **Impostos:** o OptiFlow não calcula o Simples. O DAS entra como conta a pagar, e a contadora recebe o relatório do mês.

## O que já existe no OptiFlow (03/12/2026)
- Laboratório: estoque em casa (lab_grade), estoque da loja por grau (lentes_grade), baixa pela OS, regra do Altos
  (comprada fora não baixa; ligada em 03/12), aba "🧳 Viagem" com "Levei" e quantidade certa (ligada em 03/12, mínimo de 1 par).
- Financeiro (FinanceiroPage): Caixa do dia, Lançamentos, Contas a Receber, Contas a Pagar, Fluxo, Resumo
  (financial_transactions; categorias de despesa já existem). **Quase sem uso de despesas na Castanho (3 lançamentos).**
- Relatórios, Crediário, Dashboard.

## Etapas
| Etapa | O que fica pronto | Onde | Previsão | Situação |
|---|---|---|---|---|
| 1. Estoque e compra grande | Quanto saiu no mês/trimestre/semestre/ano (por lente e por grau), lente que nunca saiu, lista de compra (liga com 90 dias = 25/01/2027), custo estimado, avisos de grau zerado/acabando, imprimir. "Ajustes da loja" (preços, fornecedor local, mínimo, dias de viagem, data da compra) | Laboratório: aba nova ao lado da Viagem | 07 a 18/12/2026 (antes do pedido de 11/01/2027) | Publicada 03/12/2026 |
| 2. Caixa do laboratório | Quanto cada venda manda (lente própria pela tabela + R$ 50 por armação; Altos fora), "Passei", Solar, compras, saldo desde 01/12/2026, aviso se não dá para a compra grande | Laboratório (ou Financeiro: a ficha decide) | 04 a 08/01/2027 | Publicada 03/12/2026 |
| 3. Despesas e contas a pagar | Melhorar o Financeiro que já existe: botão "+ Despesa" em 3 campos, contas fixas (cadastra uma vez, "Paguei" todo mês, aviso antes de vencer), parcelados, retirada do dono separada, importar o extrato do banco (só as saídas não lançadas: "É despesa / É retirada / Ignorar", aprende os nomes) | Financeiro | 11 a 22/01/2027 | Publicada 03/12/2026; extrato (3B) publicado 04/12/2026 |
| 4. Resultado do mês e relatório | Lucro do mês (vendeu - custo - taxa do cartão - despesas; retirada e parcelas à parte), vendas (quantas, ticket, formas, o que mais vendeu), caixa do laboratório e estoque; PDF do mês e planilha para a contadora | Financeiro: aba "Resultado" + Relatórios | 25/01 a 05/02/2027 | Publicada 04/12/2026 |
| 5. Avisos no início | Cartão do dono no Dashboard: contas vencendo, grau acabando, viagem de quarta/sexta, falta passar para o laboratório, compra grande chegando | Dashboard (só o dono) | 08 a 12/02/2027 | Publicada 04/12/2026 |
| 6. Virada | Trazer do Centofin o histórico que faltar (despesas, contas fixas), conferir que os números batem (dezembro e janeiro nos dois sistemas) e o Carlos escolhe o dia de parar de usar o Centofin na Ótica | OptiFlow e Centofin | fevereiro/2027 | Publicada 04/12/2026 (despesas e contas fixas no OptiFlow; Ótica para de lançar no Centofin; PDF da Ana pelo OptiFlow a partir de 01/01/2027) |
| 7. Saúde da empresa | Cartão com 6 sinais: dá para pagar o que vence, quanto vender para empatar, retirada x lucro, crediário atrasado, dívidas, mês a mês | Financeiro → Resultado + sinal no Início (só o dono) | dezembro/2026 | Publicada 05/12/2026 (saldo pelo extrato ou digitado; retirada calculada pelo que vende) |
| 8. Nota das óticas | Cadastro das óticas, venda de lentes para a ótica, nota (compra/semana/mês) com o que pagou e o que falta, dezembro pelas fotos | Laboratório: aba "🧾 Óticas" | dezembro/2026 | Publicada 05/12/2026 (baixa no estoque do laboratório; preço da tabela). Falta: quanto a Solar devia em 30/11 e as fotos de dezembro |

As datas são previsões. Etapa 1 primeiro porque o pedido da compra grande é em 11/01/2027.

## Decisões do Carlos que valem aqui (vindas do Centofin)
- Altos = fornecedor local, pago na hora; lente comprada fora não sai do estoque, conta como procura.
- Mínimo da prateleira: 1 par por grau por enquanto ("depois vamos ajustar").
- Viagem: quarta e sexta. Mf Br e Vs Cr Ar só com OS. Aviso só no sistema (não no WhatsApp).
- Compra grande: a cada 3 meses, chega em 15 dias, + 15 de reserva; pedido na 2ª semana do mês (próximo: 11/01/2027).
- Sugestão de quanto comprar só com 90 dias de histórico (desde 28/10/2026 = 25/01/2027). Lente que nunca vendeu: fora.
  VS por par (peça avulsa = metade do par).
- Preço de compra (custo real) do par: Mf Foto Blu 70, Mf Foto Ar 40, Vs Foto Blu 35, Vs Foto Ar 20, Mf Br 45, Vs Cr Ar 10.
- Conta do laboratório: mesma empresa, conta no CNPJ; é controle interno (não é entrada, gasto nem lucro). Toda venda manda
  na hora o preço da tabela da lente própria + R$ 50 por armação. Solar paga na conta do laboratório; a compra grande e as
  armações saem dela. Começou vazia, conta desde 01/12/2026.
- O escritório abre pronto, sem perguntas; o Carlos não quer ficar lançando o que o sistema já sabe.

## Pendências que seguem valendo
- OS 9319 "EVANGELISTA /ALTOS": confirmado pelo Carlos em 04/12/2026 ("Foi comprada no Altos"). Já era tratada assim.
- Contagem precisa (quando ele quiser): centofin-mei/docs/contagem_21_12 (serve para qualquer dia).
