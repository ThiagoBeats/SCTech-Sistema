# Pedido de fornecedor "Recebido" automático — design curto

## Por quê
Quando o pedido do cliente chega em Na Costura (ou depois), o material já voltou do fornecedor. O dono quer que o pedido de fornecedor gerado a partir dele passe sozinho para "Recebido", sem precisar lembrar de mudar à mão.

## O que faz
- Gatilho: o pedido do cliente entra em **Na Costura**, **Pronto p/ Instalação**, **Aguardando Financeiro** ou **Instalado / Entregue**.
- Efeito: todo pedido de fornecedor com `pedido_venda_id` igual ao do pedido do cliente e status **diferente de Recebido** (Rascunho ou Enviado) passa para **Recebido**.
- Pedido de fornecedor sem vínculo (`pedido_venda_id` vazio): nada muda; continua manual.

## Decisão do dono (opção A)
- Só muda o status. **Não abre** a janela da conta a pagar nem a de entrada no estoque.
- A conta a pagar fica pendente: a lista de pedidos de fornecedor já mostra "sem conta a pagar" e o botão **Gerar conta**.
- A entrada no estoque não é lançada (o tecido já precisa estar no estoque para o pedido chegar em Na Costura).

## Escolhas minhas (podem ser corrigidas)
- Só nas mudanças daqui em diante. Pedidos já em Na Costura ou depois não mudam ao abrir o sistema.
- Se o pedido do cliente voltar de etapa, o pedido de fornecedor continua Recebido.
- Pedido de fornecedor em Rascunho também vai para Recebido. Se nunca passou por Enviado, a data de envio continua vazia.
- O pedido de fornecedor ganha uma marca interna `recebido_auto` (número do pedido do cliente e data), sem nada novo na tela.
- Sem mudança de layout. Um aviso curto ("Pedido de fornecedor #N marcado como Recebido") aparece junto do "Status atualizado!".

## Onde mexe
`js/app.js`, uma função nova `receberComprasDoPedido(ped)`, chamada nos três pontos onde o pedido do cliente entra nessas etapas:
1. avanço do Kanban (`ped.status = STATUS_PIPELINE[novoIdx]`);
2. `aplicarConfirmacaoEntrega` (Kanban e Agenda → Aguardando Financeiro);
3. `confirmarPagamentoPedido` (→ Instalado).

A regra (quais etapas disparam e quais pedidos de fornecedor mudam) fica numa função pura com teste unitário. Também entra um teste e2e: o vinculado muda, o manual não, e nenhuma janela abre.

## Abordagens consideradas
- **A (escolhida):** status silencioso, conta a pagar e estoque continuam pelos caminhos que já existem.
- B: repetir o fluxo manual (abre conta a pagar + entrada no estoque). Risco de estoque em dobro e de travar quem não tem acesso ao financeiro.
- C: só a conta a pagar. Mesmo problema de permissão.
