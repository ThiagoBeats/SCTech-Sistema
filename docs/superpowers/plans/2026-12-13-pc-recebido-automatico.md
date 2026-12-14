# Pedido de fornecedor "Recebido" automático — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** quando o pedido do cliente entra em Na Costura / Pronto p/ Instalação / Aguardando Financeiro / Instalado, os pedidos de fornecedor vinculados a ele (`pedido_venda_id`) passam sozinhos para "Recebido", sem abrir conta a pagar nem entrada no estoque.

**Architecture:** regra pura em `js/carrinho-core.js` (núcleo dos pedidos de compra, já carregado em toda página com `app.js`); um wrapper em `js/app.js` aplica a regra e é chamado nos três pontos onde o pedido do cliente entra nessas etapas.

**Tech Stack:** JS puro (UMD) + `node --test`; e2e Playwright (harness fora do repo).

**Spec:** `docs/superpowers/specs/2026-12-13-pc-recebido-automatico-design.md`

## Global Constraints

- Etapas que disparam (texto exato do sistema): `'Na Costura'`, `'Pronto p/ Instalação'`, `'Aguardando Financeiro'`, `'Instalado'`.
- Só pedidos de compra com `pedido_venda_id` igual ao id do pedido do cliente (comparar como string) e `status !== 'Recebido'`.
- Não chama `abrirModalContaPagarPC` nem `abrirEntradaEstoquePC`. Não muda `conta_pagar_gerada`, `entrada_estoque_*`, `data_envio`.
- Marca interna: `pc.recebido_auto = { pedido_venda_id, em: <Date.now()> }`.
- Aviso: `toast('Pedido de fornecedor #N marcado como Recebido', 'info')` (vários: `'Pedidos de fornecedor #A, #B marcados como Recebido'`), N via `formatPedidoId`.
- Sem mudança de layout; sem varredura dos pedidos antigos ao carregar; voltar de etapa não desfaz.
- Bump do `?v=` (todas as html da raiz + `js/nfse-emissao.js` + `tests/e2e/nfse-diagnostico.spec.js`): `20261230a` → `20261231a`. Atualizar `FUNCIONALIDADES_SCTECH.txt`.

## Review Focus

- Pedido do cliente com id numérico e `pedido_venda_id` gravado como string (ou vice-versa): deve casar. → teste unitário com ids mistos.
- Pedido de compra já Recebido (com conta a pagar gerada): não pode ser tocado de novo. → teste unitário.
- Pedido avançando para etapa fora da lista (Medição, Aguardando Tecido): nada muda. → teste unitário.
- Fluxos que recarregam a página logo após o syncDB (Kanban): a mudança tem de ser gravada antes do `syncDB()`. → e2e confere após reload.
- Pedido de compra manual (sem `pedido_venda_id`) do mesmo fornecedor: continua igual. → e2e.

---

### Task 1: regra pura

**Files:** Modify `js/carrinho-core.js`; Test `tests/carrinho-core.test.js`

**Interfaces:** Produces `CarrinhoCore.ETAPAS_RECEBIMENTO_AUTO: string[]` and `CarrinhoCore.comprasARecebir(pedidosCompra: object[], pedidoVendaId, novoStatus: string) => object[]` (devolve os pedidos de compra a marcar; não altera nada).

- [ ] Step 1: testes `comprasARecebir`:
  - `novoStatus 'Na Costura'`, compras `[{id:1,pedido_venda_id:'7',status:'Enviado'},{id:2,pedido_venda_id:7,status:'Rascunho'},{id:3,pedido_venda_id:7,status:'Recebido'},{id:4,status:'Enviado'},{id:5,pedido_venda_id:8,status:'Enviado'}]`, venda `7` → ids `[1,2]`.
  - cada uma das 4 etapas devolve `[1,2]`; `'Medição'`, `'Aguardando Tecido'`, `'Orçamento'` → `[]`.
  - `pedidosCompra` null/undefined → `[]`; `pedidoVendaId` null → `[]`.
- [ ] Step 2: `npm test` → falha (função não existe).
- [ ] Step 3: implementar e exportar (usa `mesmoId`).
- [ ] Step 4: `npm test` → tudo verde.
- [ ] Step 5: commit `feat: regra pura do Recebido automatico do pedido de fornecedor`.

### Task 2: ligar nos três pontos + e2e

**Files:** Modify `js/app.js` (avanço do Kanban ~4514, `aplicarConfirmacaoEntrega` ~4317, `confirmarPagamentoPedido` ~4370), html `?v=`, `FUNCIONALIDADES_SCTECH.txt`; Create `tests/e2e/pc-recebido-automatico.spec.js`

**Interfaces:** Consumes Task 1. Produces `receberComprasDoPedido(ped) => number[]` em `app.js` (marca Recebido + `recebido_auto`, devolve ids, mostra o toast; não chama `syncDB` — quem chama já grava).

- [ ] Step 1: e2e (semente no localStorage como os specs vizinhos de pedido de compra):
  - pedido do cliente em Aguardando Tecido com PC vinculado `Enviado` + PC manual `Enviado` do mesmo fornecedor; avança para Na Costura pelo Kanban (tecido com estoque infinito, para não travar na baixa) → após o reload o vinculado está `Recebido` com `recebido_auto.pedido_venda_id`; o manual continua `Enviado`; `conta_pagar_gerada` falsy; nenhum `#pcent-modal` nem modal de conta a pagar aberto; a lista de pedidos de compra mostra "sem conta a pagar" no vinculado.
  - `aplicarConfirmacaoEntrega` (via `page.evaluate` sobre um pedido em Pronto p/ Instalação) marca o vinculado.
  - `confirmarPagamentoPedido` (Aguardando Financeiro → Instalado, usuário admin) marca o vinculado `Rascunho`.
- [ ] Step 2: rodar o spec → falha.
- [ ] Step 3: implementar `receberComprasDoPedido` e chamar nos três pontos, antes do `syncDB()` de cada um (no avanço do Kanban, depois de `ped.status = STATUS_PIPELINE[novoIdx]`).
- [ ] Step 4: spec verde + `npm test` verde + regressão `pedido-compra*`/`pc-*`/kanban.
- [ ] Step 5: bump `?v=`, FUNCIONALIDADES, commit `feat: pedido de fornecedor vinculado vira Recebido quando o pedido do cliente chega na costura`.
