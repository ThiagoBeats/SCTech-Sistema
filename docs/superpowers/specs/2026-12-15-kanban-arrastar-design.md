# Kanban: arrastar, setas e valor no card — design

Data: 15/12/2026 · Entrega 4 de 4 do pedido de 15/12 · Aprovado pelo dono ("pode seguir").

## Por quê
Hoje, para mover um pedido no Painel de Produção (pcp.html, visão Kanban), é preciso abrir o menu "⋯" e escolher
Avançar/Voltar etapa. O dono quer mover mais rápido (segurar e arrastar, setas à vista) e ver o valor do pedido no card.

## O que muda
1. **Arrastar:** apertar e segurar o card ~500 ms; o card "levanta" (fica destacado e segue o ponteiro) e é solto
   numa coluna. Funciona com mouse e toque (Pointer Events — o arrastar nativo do HTML não funciona no toque).
   Toque rápido, clique nos botões/links do card e rolagem da coluna continuam normais; se o ponteiro se mexer
   mais de ~8 px antes de completar o tempo, não vira arrasto. Esc ou soltar fora de uma coluna cancela.
   A coluna sob o ponteiro fica destacada enquanto arrasta.
2. **Uma etapa por vez:** soltar numa coluna não vizinha não move e mostra o aviso "Mova uma etapa por vez."
3. **Mesmas regras do Avançar/Voltar de hoje** (arrastar e setas chamam o mesmo caminho):
   - mover = `moverStatus(id, ±1)` (baixas de estoque, confirmações e bloqueios iguais aos de hoje);
   - Pronto p/ Instalação sem agendamento → avançar abre a agenda (`irParaAgendaInstalacao`), como o botão "Agendar";
   - Aguardando Financeiro → avançar só para quem pode confirmar pagamento (`podeConfirmarPagamento()`); sem permissão,
     aviso "Aguardando confirmação do financeiro." e não move;
   - voltar só a partir de Aguardando Tecido (de Medição não volta para Orçamento, como hoje).
4. **Setas visíveis:** botões ‹ (voltar) e › (avançar) no rodapé de cada card, só quando o movimento é possível
   pelas regras acima. O menu "⋯" continua com as mesmas opções.
5. **Valor no card:** total do pedido (`p.valor`) em destaque, formato "R$ 4.350,00", em todas as colunas
   (inclusive Instalado). Sem valor (0/vazio): não mostra. A visão Lista não muda.

## Abordagens
- **Escolhida:** Pointer Events com segurar-para-arrastar + regras num núcleo puro testável.
- Descartada: arrastar nativo do HTML (draggable) — não funciona no celular/tablet.
- Descartada: pular etapas executando todas as intermediárias — empilharia confirmações e baixas.

## Fora do escopo
Reordenar cards dentro da coluna; mudar a visão Lista; mudar layout/cores das colunas.
