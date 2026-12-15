# Kanban: arrastar, setas e valor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No Kanban do Painel de Produção, mover cards segurando e arrastando, com setas ‹ › visíveis e o valor do pedido no card.

**Architecture:** Regras de movimento num núcleo puro novo `js/kanban-core.js` (UMD, node --test). Setas e valor em `renderKanban` (`js/app.js` ~9207). Arrastar num arquivo novo `js/kanban-arrastar.js` (Pointer Events), carregado só no pcp.html.

**Tech Stack:** HTML/JS puro, localStorage, node --test, Playwright (harness fora do repo).

**Spec:** docs/superpowers/specs/2026-12-15-kanban-arrastar-design.md

## Global Constraints

- Arrastar e setas usam as MESMAS regras e o MESMO caminho do menu: `moverStatus(id, ±1)`; Pronto sem agendamento → `irParaAgendaInstalacao(id)`; Aguardando Financeiro avança só com `podeConfirmarPagamento()`.
- Textos: "Mova uma etapa por vez." · "Aguardando confirmação do financeiro." · títulos das setas "Voltar etapa" / "Avançar etapa".
- Segurar ~500 ms para levantar; mexer > 8 px antes disso cancela o arrasto (deixa rolar/clicar).
- Valor: `p.valor` em "R$ 4.350,00" (pt-BR, 2 casas), todas as colunas; 0/vazio não mostra. Visão Lista não muda.
- Sem mudar layout/cores das colunas, sem módulo novo. Menu "⋯" continua igual.
- CRLF preservado; não usar `sed -i`. Cache-bust `?v=20261235a` → `?v=20261236a` (html da raiz, js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js, inclusive asserções).

## Review Focus

- Toque rápido no número do pedido / no menu "⋯" / nos botões do card → continua abrindo, sem arrastar.
- Rolagem da coluna com o dedo → rola, não arrasta.
- Soltar na mesma coluna ou fora do quadro → nada acontece, card volta.
- Arrastar com o quadro re-renderizado no meio (ex.: storage de outra aba) → não quebra (cancela o arrasto).
- Card de Pronto sem agendamento arrastado para Aguardando Financeiro → abre agenda, não move.

---

### Task 1: Regras, setas e valor no card

**Files:**
- Create: `js/kanban-core.js`; Test: `tests/kanban-core.test.js`
- Modify: `js/app.js` (`renderKanban`), `css/style.css` (setas e valor), `pcp.html` (script do core, antes de app.js)
- Test: `tests/e2e/kanban-arrastar.spec.js` (novo)

**Interfaces (Produces):** `window.KanbanCore` / `module.exports`:
- `acaoMover({ pipeline, statusAtual, statusDestino, agendado, podeConfirmarPagamento })` → `{ acao: 'mover'|'agenda'|'nada', direcao?: 1|-1, aviso?: string }`
  - mesmo status → `{acao:'nada'}` (sem aviso); distância > 1 → `{acao:'nada', aviso:'Mova uma etapa por vez.'}`;
  - voltar quando índice atual ≤ 1 → `{acao:'nada'}`; avançar no último → `{acao:'nada'}`;
  - avançar de 'Pronto p/ Instalação' sem `agendado` → `{acao:'agenda'}`;
  - avançar de 'Aguardando Financeiro' sem `podeConfirmarPagamento` → `{acao:'nada', aviso:'Aguardando confirmação do financeiro.'}`;
  - senão `{acao:'mover', direcao}`.
- `formatarValor(n)` → `'R$ 4.350,00'`; `''` para 0, vazio ou não numérico.
- Em app.js: `kanbanMover(id, statusDestino)` (global) — acha o pedido, chama `acaoMover` com `STATUS_PIPELINE`, `_instAgendada(p)`, `podeConfirmarPagamento()`; executa `moverStatus` / `irParaAgendaInstalacao`; aviso via `toast(aviso, 'warning')`. As setas e o arrasto (Task 2) chamam só isto.

- [ ] **Step 1: Testes unitários** `tests/kanban-core.test.js` (pipeline = os 7 status de app.js): Na Costura→Pronto = mover +1; Pronto→Na Costura = mover −1; Medição→Aguardando Tecido = mover +1; Medição→Orçamento = nada; Aguardando Tecido→Pronto = aviso "Mova uma etapa por vez."; Pronto→Ag. Financeiro sem agendado = agenda, com agendado = mover; Ag. Financeiro→Instalado sem permissão = aviso financeiro, com = mover; Instalado→Ag. Financeiro = mover −1; mesmo status = nada sem aviso. `formatarValor(4350)` = `'R$ 4.350,00'`, `formatarValor(0)` = `''`, `formatarValor('x')` = `''`, `formatarValor(1234.5)` = `'R$ 1.234,50'`.
- [ ] **Step 2:** `npm test` → falha. **Step 3:** implementar o core. **Step 4:** `npm test` → passa.
- [ ] **Step 5: Card** (`renderKanban`): cada card ganha `data-pedido-id="<id>"`, a coluna (`.kanban-col`) ganha `data-status="<status>"`. Valor em `<div class="kanban-card-valor">R$ …</div>` logo abaixo do cliente. Rodapé `<div class="kanban-card-setas">` com `<button class="kanban-seta kanban-seta-voltar" title="Voltar etapa" aria-label="Voltar etapa" onclick="kanbanMover(id,'<status anterior>')">‹</button>` e `… kanban-seta-avancar … title="Avançar etapa" … >›</button>`, cada um só se `acaoMover` para o vizinho não der `nada` (a seta de avançar em Pronto sem agendamento aparece e abre a agenda). Instalado: só ‹.
- [ ] **Step 6: e2e** `tests/e2e/kanban-arrastar.spec.js` (seed com pedidos em várias colunas, `valor` 4350): card mostra "R$ 4.350,00"; card sem valor não mostra; › em Medição move para Aguardando Tecido (pedido sem tecidos); ‹ em Aguardando Tecido volta; Medição não tem ‹; › em Pronto sem agendamento abre a agenda (mesmo efeito do botão "Agendar instalação"); Ag. Financeiro com usuário sem permissão não mostra ›.
- [ ] **Step 7:** rodar o spec novo + specs existentes de kanban/pcp (grep `kanban` em tests/e2e) → passam.
- [ ] **Step 8: Commit** `feat(kanban): setas visíveis e valor no card`.

### Task 2: Segurar e arrastar

**Files:**
- Create: `js/kanban-arrastar.js` (IIFE; carregado no pcp.html depois de app.js)
- Modify: `css/style.css` (card levantado, fantasma, coluna destacada), `pcp.html`
- Modify: cache-bust `?v=20261236a`; `FUNCIONALIDADES_SCTECH.txt` (seção do Painel de Produção)
- Test: `tests/e2e/kanban-arrastar.spec.js` (acrescentar)

**Interfaces:** Consumes `kanbanMover(id, statusDestino)` (Task 1) e os atributos `data-pedido-id` / `data-status`.

- [ ] **Step 1: e2e falhando** (com `page.mouse` e, para toque, `hasTouch` + dispatch de pointer events do tipo touch):
  - segurar 600 ms um card de Medição e soltar em Aguardando Tecido → pedido muda de status;
  - segurar e soltar numa coluna a 2 de distância → toast "Mova uma etapa por vez." e status igual;
  - clique rápido no número do pedido → abre o pedido (não arrasta);
  - mexer 30 px logo ao apertar (antes de 500 ms) → nada é levantado;
  - Esc durante o arrasto → cancela; soltar fora do quadro → nada.
- [ ] **Step 2:** rodar → falha.
- [ ] **Step 3: Implementar** com delegação no `#kanban-board`: `pointerdown` em `.kanban-card` (ignorar se o alvo for `button, a, input, select, .menu-acoes` ou botão ≠ principal) inicia um timer de 500 ms; `pointermove` > 8 px antes do timer cancela; ao completar: classe `kanban-card-levantado` no card, um fantasma (clone) com `position:fixed` segue o ponteiro, `setPointerCapture`, `touch-action:none` enquanto arrasta, coluna sob o ponteiro (`document.elementFromPoint` → `.kanban-col[data-status]`) recebe `kanban-col-alvo`; `pointerup` → se coluna ≠ origem, `kanbanMover(id, status)`; limpa tudo em up/cancel/Esc/re-render. Evitar o clique fantasma após soltar (suprimir o próximo `click` no card).
- [ ] **Step 4:** spec novo + specs de kanban/pcp + nfse-diagnostico → passam; `npm test` passa.
- [ ] **Step 5:** cache-bust e FUNCIONALIDADES.
- [ ] **Step 6: Commit** `feat(kanban): segurar e arrastar o card entre etapas`.
