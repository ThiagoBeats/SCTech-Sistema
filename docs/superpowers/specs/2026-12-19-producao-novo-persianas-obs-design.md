# Produção "novo" + detalhes de persiana (pedido de compra, proposta, consulta de estoque)

Pedido do dono (19/12/2026). Mudança pequena, quatro partes independentes. Abordagem única sensata em cada uma (sem alternativas reais): reaproveitar padrões que já existem no app.

## 1. Aviso de card novo na Produção
- Hoje: aprovar orçamento (`aprovarPedido`, js/app.js) põe o pedido em 'Medição' e grava `ped.data_producao`; o card do kanban (`renderKanban`) é o próprio pedido.
- Novo: o item "Produção" do menu lateral (`renderSidebar`, `SIDEBAR_MODULOS`) mostra um número vermelho (mesmo visual `.nav-selo` dos carrinhos novos em Fornecedores) = quantidade de pedidos novos para o usuário logado. O card (kanban e modo lista) mostra o selo "novo" (mesmo visual de `.carrinho-selo-novo`).
- "Novo" = pedido num status da produção (qualquer coluna do kanban), com `data_producao` posterior à linha de base do usuário e que esse usuário ainda não abriu.
- Por usuário, no navegador: linha de base gravada na primeira vez que o recurso roda para o usuário (pedidos já na produção nessa hora não ficam novos) e lista de pedidos vistos. Usar o padrão `_pcChave/_pcLer/_pcGravar` (chave por usuário).
- O selo sai (e o número do menu diminui) quando o usuário abre aquele card (a ação de abrir o pedido a partir do card, no kanban ou na lista). Não sai sozinho por tempo nem por mudança de etapa. (Decisão do dono.)
- Sem acesso ao módulo produção: sem número (o item do menu nem aparece).

## 2. Importar pedido de compra de persiana — observações
- Hoje `_pcObsDaOrigem` preenche só "Compra para o pedido #X — cliente".
- Novo: depois dessa linha, uma linha por ambiente de persiana do pedido de venda importado:
  `<Ambiente> — Persiana <MODELO> <Nome> (<Cor>): <L> × <A> m · <qtd> un`
  e abaixo `  Com/Sem bandô · Com/Sem guia niveladora · Comando <altura> m (só se tiver acionamento com altura) · <rótulo da abertura>`; e `  Obs.: <observações da persiana>` se houver.
- Medidas no formato brasileiro (vírgula, 2 casas). Com/sem bandô e guia vêm de `com_bando`/`com_guia` (verdade mesmo quando o adicional não é cobrado).
- Só para pedidos que têm persiana; cortinas ficam como hoje.

## 3. PDF da proposta comercial — persiana
- Cada persiana ganha uma linha de observação: `Comando: <altura> m · Com/Sem guia niveladora · Com/Sem bandô` (Comando só quando há acionamento com altura).
- Os textos de guia/bandô saem da primeira linha (hoje vêm de `p.adicionais`), para não repetir. O valor cobrado dos adicionais não muda.

## 4. Gestão > Consulta de estoque
- Persiana exibida como `<MODELO> — <Nome>` (sem modelo: só o nome) na lista e nas sugestões da busca. Só exibição: `nome` guardado e a lógica de movimentação não mudam.

## Fora do escopo
Notificação por e-mail/push; sincronizar "vistos" entre computadores.
