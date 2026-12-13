# Persianas — ajustes que sobraram (compras, estoque futuro, dashboards, código único)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Pedido do dono (2026-12-12):** "pode seguir com a 5" — os ajustes que ficaram fora das 4 entregas de Persianas: persiana no carrinho e no pedido de compra; persianas no Estoque Futuro e nos dashboards; tecido/material não podem receber o código de uma persiana.
**Base:** main com as 4 entregas (PRs #44, #46, #47, #48). Pedido original e decisões: `docs/superpowers/specs/2026-12-12-persianas-pedido.md`, plano `docs/superpowers/plans/2026-12-12-persianas.md`.

## Global Constraints
- Não mudar comportamento, telas ou cálculos de Tecidos/Materiais/Kits além do item 4 (código único, pedido explícito do dono).
- Vanilla JS sem build; textos em português; nenhuma biblioteca nova; persianas sempre em m².
- `?v=20261228a` em todas as páginas da raiz (e `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`).
- Manter fim de linha (git `core.autocrlf=true`; sem Python na máquina — Node/Edit); specs e2e novos em CRLF; relógio fixo; sem rede real.
- Atualizar `FUNCIONALIDADES_SCTECH.txt`. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

### Task 1: persiana no carrinho e no pedido de compra
**Onde (js/app.js, aprox.):** `abrirAdicionarAoCarrinho` (≈11947), `_cadastroDoCarrinho` (≈11935), `_unidadeNoCarrinho` (≈11938), `adicionarSelecaoAoCarrinho`, `js/carrinho-core.js`; pedido de compra: `_PC_ROTULO_TIPO` (≈11061), `_pcKitsCompraveis` (≈11106) e a busca de itens do PC, `salvarPedidoCompra` (≈11168), `_linhasEntradaPC` (≈11414) e o recebimento "Recebido" que chama `_aplicarEntradaTecido/Material/Kit`; `_aplicarEntradaPersiana` (≈15553, da entrega 3); `itensCompraDoPedidoVenda` (≈12120, hoje ignora persianas).
**Fazer:** "Adicionar ao carrinho" no ⋮ da linha de persiana (Catálogo e Estoque) e na seleção em lote, unidade **m²**, quantidade em m², fornecedor do cadastro, agrupando por fornecedor como os outros; pedido de compra aceita linhas de persiana (rótulo "Persiana", unidade m², custo/m²); ao marcar o PC como **Recebido**, a persiana entra no estoque por `_aplicarEntradaPersiana` (mesma regra da entrada manual: soma saldo se controlada, registra movimento, **não muda o preço de venda**); "Pedido de compra a partir da venda" passa a incluir as persianas do pedido (m² = **área real × qtd** de cada ambiente persiana, produto controlado ou infinito conforme a regra que tecido/material já seguem nessa tela).
**Testes:** unitário em `tests/carrinho-core.test.js` se o núcleo mudar; e2e `persianas-compras.spec.js`: adicionar ao carrinho (unidade m²), gerar PC, receber → saldo e histórico, preço de venda igual; PC a partir de uma venda com cortina + persiana; regressão: carrinho-adicionar, carrinho-fornecedor, pendencias-gerais-carrinho, pedido-compra-de-venda, pedido-de-compra, compras-obs-e-especificacoes, pc-nfe.

### Task 2: Estoque Futuro, dashboards e código único
**Onde:** `renderEstoqueFuturo` (js/app.js ≈7495); `js/dashboards.js` (PCP: "Tecidos mais usados" ≈402-405; Estoque: filtro Tipo ≈409-420 e a lista de itens); `salvarCatalogo` (≈3271), `salvarMaterial` (≈6521), `donoDoCodigo` (≈7097).
**Fazer:**
1. **Estoque Futuro:** seção/linhas de Persianas — m² comprometidos pelos pedidos em aberto (área real × qtd dos ambientes persiana de pedidos que ainda não deram baixa), saldo atual e saldo futuro; infinito mostra ∞; tecidos sem mudança.
2. **Dashboards:** PCP ganha o gráfico "Persianas mais usadas" (contagem por produto, mesmo estilo do de tecidos, só quando houver persianas); dashboard de Estoque ganha "Persianas" no filtro Tipo e inclui persianas na lista/contagens com unidade m² e crítico pelo estoque mínimo.
3. **Código único:** `salvarCatalogo` (tecido) e `salvarMaterial` recusam um código que já é de uma persiana, com a mensagem no mesmo estilo da de código repetido ("Este código já é usado pela persiana X."). Só essa verificação a mais; o resto da validação igual.
**Testes:** e2e `persianas-extras.spec.js`: estoque futuro com um pedido de persiana em aberto e depois da baixa; dashboard PCP mostra o gráfico de persianas; dashboard de Estoque filtra Persianas; tecido e material recusam código de persiana; regressão: estoque-futuro (se existir), dashboards*, codigo-antes-do-nome, acoes-catalogo, editar-modo-de-estoque.
