# Materiais de Instalação v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mover suportes (teto/parede) e espaçamento entre suportes de Modelos de Cortinas para cada opção de Materiais de Instalação, junto com trilho/varão e ponteira, e puxar tudo no pedido por ambiente.

**Architecture:** Regras puras em `js/modelos-cortina-core.js` (UMD, node --test). Tela em `js/modelos-cortina.js`. Pedido em `js/app.js` (`recalcularItensModelo` ~8494).

**Tech Stack:** HTML/JS puro, localStorage, node --test, Playwright (harness fora do repo).

**Spec:** docs/superpowers/specs/2026-12-15-materiais-instalacao-v2-design.md

## Global Constraints

- Rótulos: "Trilho ou Varão", "Suporte (Teto)", "Suporte (Parede)", "Ponteira", "Espaçamento entre suportes" (cm).
- Suportes = ceil(largura × 100 ÷ espaçamento − 1e-9) + 1, uma vez por ambiente, do local do ambiente (Teto/Parede). Ponteira = 2 por ambiente. Trilho/varão = largura (m), 2 casas.
- Gravado em `sc_modelos_cortina.instalacao[kitId] = { produto_id, suporte_teto_id, suporte_parede_id, ponteira_id, esp_suporte_cm }`; `{ produto_id }` antigo continua válido; salvar não apaga `persianas` nem os modelos.
- Modelos de Cortinas: sem suporte nem espaçamento entre suportes; campos antigos gravados são ignorados (sem migração).
- Linhas no pedido com origem 'instalacao' e ajustes em `modelo_ajustes['i:<materialId>']`, como hoje.
- Sem mudança de layout geral, sem módulo novo. Persianas não entram.
- CRLF preservado; não usar `sed -i`. Cache-bust `?v=20261234a` → `?v=20261235a` (html da raiz, js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js, inclusive asserções com o valor).

## Review Focus

- Cortina dupla (2 tecidos) no mesmo ambiente → suportes e ponteiras contados uma vez só.
- Configuração antiga só com `produto_id` → pedido continua puxando o trilho, sem erro.
- Espaçamento vazio/zero/"abc" → tela recusa salvar com mensagem; no core, sem suportes.
- Local trocado de Parede para Teto num ambiente já calculado → linha do suporte troca (onLocalAmbienteChange já recalcula).
- Modelo de cortina com `suporte_teto_id`/`esp_suporte_cm` antigos gravados → não gera suporte pelo modelo.

---

### Task 1: Regras (core) e a janela Configurar Modelos

**Files:**
- Modify: `js/modelos-cortina-core.js` (`normalizarConfig`, `validarConfig`, `acessoriosDaCamada`, `normalizarInstalacao`, `linhasInstalacao`, nova `validarInstalacao`)
- Modify: `js/modelos-cortina.js` (`CAMPOS_ACESSORIO`, regras de cálculo, `desenharInstalacao`, `salvar`)
- Test: `tests/modelos-cortina-core.test.js`; e2e `tests/e2e/modelos-cortina-config.spec.js`, `tests/e2e/materiais-instalacao.spec.js` (ajustar ao novo comportamento)

**Interfaces (Produces):**
- `normalizarConfig(c)` → `{ rodizio_id, terminal_id, corda_id, esp_rodizio_cm, usa_corda }` (sem campos de suporte).
- `validarConfig(c)` valida só `esp_rodizio_cm`.
- `acessoriosDaCamada({largura, cfg, materiais})` → rodízio, terminal, corda (sem suporte; `local` não é mais usado).
- `normalizarInstalacao(x)` → `{ [kitId]: { produto_id, suporte_teto_id, suporte_parede_id, ponteira_id, esp_suporte_cm } }` com ids `idOuNulo`, espaçamento via a função `espacamento` existente; kit com tudo nulo é descartado.
- `validarInstalacao({ esp_suporte_cm })` → `string[]` (preenchido e não > 0 → `'Espaçamento entre suportes: informe um número maior que zero (ex.: 8 ou 7,5).'`).
- `linhasInstalacao({ ambientes, cfg, kits, materiais })` → `[{ materialId, quantidade, aviso? }]`, onde cada ambiente usa `a.local_instalacao` ('Teto'|'Parede', padrão Parede). Trilho: soma das larguras (2 casas, aviso de unidade como hoje). Suporte: regra da Global Constraints. Ponteira: 2. Tudo somado por material.

- [ ] **Step 1: Testes unitários** (ajustar os existentes que esperavam suporte no modelo) e novos:
  - `acessoriosDaCamada` com cfg antigo contendo `suporte_parede_id` e `esp_suporte_cm: 60` → nenhuma linha de suporte.
  - `linhasInstalacao`: kit K com `{produto_id:T, suporte_teto_id:ST, suporte_parede_id:SP, ponteira_id:P, esp_suporte_cm:60}`; ambiente calculado largura 3, local 'Parede', 2 tecidos → T 3, SP 6, P 2 (sem ST).
  - mesmo kit, dois ambientes (2,5 Teto e 1,2 Parede) → T 3.7, ST 6, SP 3, P 4.
  - cfg antigo `{ [K]: { produto_id: T } }` → só T.
  - kit sem espaçamento → sem suporte, com ponteira.
  - `normalizarInstalacao({K:{}, J:{ponteira_id:'5'}})` → só J, `{produto_id:null, suporte_teto_id:null, suporte_parede_id:null, ponteira_id:5, esp_suporte_cm:null}`.
  - `validarInstalacao({esp_suporte_cm:'0'}).length === 1`; `'7,5'` e `''` → `[]`.
- [ ] **Step 2:** `npm test` → falha.
- [ ] **Step 3:** Implementar no core.
- [ ] **Step 4:** `npm test` → passa.
- [ ] **Step 5: Janela.**
  - Modelos de Cortinas: remover as duas linhas de suporte de `CAMPOS_ACESSORIO` e o campo `#mc-esp-suporte`; `salvar` valida só o rodízio.
  - Materiais de Instalação: cada kit vira um bloco com o nome do kit como título e cinco linhas: os quatro seletores pesquisáveis (`data-campo` = `inst-<kitId>` para o trilho — mantém o atual —, `inst-<kitId>-suporte_teto`, `inst-<kitId>-suporte_parede`, `inst-<kitId>-ponteira`) e o input `#mc-esp-sup-<kitId>` (texto decimal, "cm", como o de rodízio). Atualizar a dica: "Produtos padrão do estoque para cada Material de Instalação. No pedido: trilho/varão = largura da cortina (m); suporte do local escolhido (teto ou parede) pelo espaçamento; ponteira = 2 por ambiente."
  - `salvar`: valida o espaçamento de cada kit com `validarInstalacao`; com erro, mostra a aba Materiais de Instalação e a mensagem "<nome do kit> — <erro>" num `.mc-erro` da aba; não grava. Grava `saida.instalacao = Core.normalizarInstalacao(rascunhoInst)` preservando `persianas`.
- [ ] **Step 6: e2e:** ajustar `modelos-cortina-config.spec.js` (sem suportes) e `materiais-instalacao.spec.js` (bloco por kit; escolher suporte de teto, ponteira e espaçamento 60; salvar → gravado; reabrir mostra; espaçamento "0" → erro e nada gravado; `persianas` preservado).
- [ ] **Step 7:** rodar esses specs → passam.
- [ ] **Step 8: Commit** `feat(instalacao): suportes, ponteira e espaçamento por Material de Instalação`.

### Task 2: Pedido

**Files:**
- Modify: `js/app.js` (`recalcularItensModelo`: chamar `acessoriosDaCamada` sem local; passar a `linhasInstalacao` os ambientes com `local_instalacao` = valor do `#a-local-<id>` na tela, senão `a.local_instalacao`, senão 'Parede')
- Modify: cache-bust `?v=20261235a`; `FUNCIONALIDADES_SCTECH.txt` (linha curta na seção de Configurar Modelos)
- Test: `tests/e2e/modelos-cortina-pedido.spec.js`, `tests/e2e/materiais-instalacao.spec.js` (ajustar/acrescentar)

**Interfaces:** Consumes as funções da Task 1 como descritas acima.

- [ ] **Step 1: e2e falhando:**
  - pedido com cortina dupla (2 tecidos), largura 3 m, Parede, kit configurado (trilho, suporte parede, ponteira, espaçamento 60) → Materiais e Acessórios tem trilho 3, suporte de parede 6, ponteira 2, com preços do estoque.
  - trocar o local para Teto → suporte de parede sai, suporte de teto 6 entra.
  - modelo de cortina com suporte antigo gravado → não aparece suporte vindo do modelo.
  - editar a quantidade da ponteira no pedido para 4 e recalcular → continua 4.
- [ ] **Step 2:** rodar → falha.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** specs de modelos-cortina-*, materiais-instalacao, persianas-pedido, nfse-diagnostico → passam; `npm test` passa.
- [ ] **Step 5:** cache-bust e FUNCIONALIDADES.
- [ ] **Step 6: Commit** `feat(instalacao): pedido puxa trilho, suporte do local e ponteira por ambiente`.
