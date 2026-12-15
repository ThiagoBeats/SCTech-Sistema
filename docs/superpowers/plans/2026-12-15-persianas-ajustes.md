# Persianas — ajustes (entrega 1 de 4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** cadastro de persianas sem o campo cor, com nome + cor, em MAIÚSCULAS (com migração), aviso fixo na importação, e no pedido: acionamento, campo Ref. Persiana e "+" para várias persianas no mesmo ambiente.

**Architecture:** regras puras novas em `js/persianas-core.js` (migração, busca por referência, agrupamento de ambientes irmãos). Tela em `js/app.js` / `catalogo.html` / `pedido.html`. O "+" usa ambientes irmãos (`grupo_persiana`), sem mudar o formato do ambiente de persiana.

**Tech Stack:** JS puro (UMD) + `node --test`; e2e Playwright (harness fora do repo, specs em `tests/e2e`).

**Spec:** `docs/superpowers/specs/2026-12-15-persianas-ajustes-design.md`

## Global Constraints

- Rótulo novo: `Nome do Produto + Cor`. O campo `#pers-cor` e o seu rótulo `Cor ou Código da Cor` saem de `catalogo.html`.
- MAIÚSCULAS com `toLocaleUpperCase('pt-BR')` em nome, referência e modelo: ao salvar, ao importar e na migração. Na tela, os 3 inputs mostram maiúsculas enquanto se digita (`style="text-transform:uppercase"` + `data-sem-maiuscula` para o capitalizador automático não brigar com eles).
- Marca da migração única: `localStorage` `sc_pers_migr_cor_v1 = '1'`.
- Aviso da importação, texto exato: `Atenção: escolha o Modelo de cada persiana (Rolô, Double Vision, Horizontal…) para ela aparecer no pedido, e informe a Área mínima.`
- Campo novo no pedido: rótulo `Ref. Persiana`, entre `Modelo de persiana` e `Persianas (produto)`. Aviso de não encontrado: `toast('Código não encontrado', 'warning')`.
- Acionamento da persiana: mesmos campos, ids no padrão dos da cortina, mesma gravação `acionamento`/`altura_acionamento` no ambiente, mesmo `textoAcionamento` nos documentos.
- Grupo: campo `grupo_persiana` (id do primeiro ambiente do grupo) nas irmãs; o primeiro não precisa do campo. Ambiente sem o campo = grupo de um.
- Pedidos já gravados não mudam (retrato). Não alterar baixa de estoque, compras, nota fiscal, etiquetas, DRE por Item.
- `?v=` `20261232a` → `20261233a` em todas as html da raiz + `js/nfse-emissao.js` + `tests/e2e/nfse-diagnostico.spec.js`. `FUNCIONALIDADES_SCTECH.txt`: bloco novo antes de `SERVIDOR LOCAL (Node.js)` (uma linha em branco antes do título).
- Arquivos com CRLF e acentos UTF-8: editar preservando os dois (Edit ou script Node em 'utf8'); nunca `sed -i`.

## Review Focus

- Cadastro com cor que já está dentro do nome ("ROLÔ BLACKOUT CINZA" + cor "Cinza"): não duplicar a cor. → unit Task 1.
- Remover a primeira persiana de um grupo de 3, ou renomear o ambiente: as irmãs continuam juntas e com o nome novo. → e2e Task 3.
- Ref. digitada em minúsculas, com espaços, ou referência repetida em dois cadastros: acha (sem diferença de maiúsculas/espaços); repetida → o primeiro ativo, sem travar. → unit Task 1.
- Pedido antigo de persiana aberto para edição e salvo de novo: igual ao que era (sem `grupo_persiana`, acionamento vazio aceito). → e2e Task 2.
- Proposta/OS de pedido com 2 persianas no mesmo ambiente: um título de ambiente, duas linhas; pedido com ambientes de nomes iguais mas sem grupo não se fundem. → e2e Task 3.

---

### Task 1: cadastro, migração e importação

**Files:** Modify `js/persianas-core.js`, `catalogo.html`, `js/app.js` (formulário/salvar/duplicado/opções da persiana, carga do db para a migração, importação de persianas); Test `tests/persianas-core.test.js`, `tests/e2e/persianas-ajustes.spec.js`

**Interfaces — Produces (`PersianasCore`):**
- `migrarCorParaNome(lista) => { lista, mudou: boolean }`: devolve uma cópia com `nome` = `NOME COR` (cor só se o nome sem acento/maiúsculas ainda não a contém), `cor: ''`, e nome/referencia/modelo em maiúsculas.
- `maiusculo(texto) => string` (aparado, `toLocaleUpperCase('pt-BR')`).
- `acharPorReferencia(lista, ref) => persiana|null` (compara sem espaços e sem diferença de maiúsculas; prefere `ativo !== false`; primeiro da lista).
- `textoOpcao` (a função existente da linha ~146) deixa de usar a cor.

- [ ] Step 1: testes unitários:
  - `migrarCorParaNome`: `{nome:'Rolô Blackout', cor:'Cinza', modelo:'rolô', referencia:'rol-1'}` → `{nome:'ROLÔ BLACKOUT CINZA', cor:'', modelo:'ROLÔ', referencia:'ROL-1'}`; nome que já contém a cor (`'Rolô Blackout Cinza'` + `'cinza'`) → `'ROLÔ BLACKOUT CINZA'`; sem cor → só maiúsculas; lista já migrada → `mudou:false`.
  - `acharPorReferencia`: `' rol-1 '` acha `ROL-1`; inexistente → null; dois com a mesma ref, o primeiro inativo → o ativo.
  - `textoOpcao` sem cor.
- [ ] Step 2: `npm test` → falha.
- [ ] Step 3: implementar o núcleo. Na tela:
  - rótulo novo e remoção do campo cor;
  - inputs em maiúsculas (Global Constraints);
  - salvar em maiúsculas;
  - `_persDuplicada` sem cor;
  - migração na carga (uma vez, com a marca; grava `sc_pers`);
  - importação de persianas: aviso fixo (texto exato) no topo da etapa de mapeamento/revisão de persianas, no estilo de aviso de destaque já usado (ex.: `.info-tag`/caixa amarela da importação), visível sem rolar. Valores importados em maiúsculas.
- [ ] Step 4: e2e (`persianas-ajustes.spec.js`):
  - o formulário não tem `#pers-cor`, e o rótulo é `Nome do Produto + Cor`;
  - salvar `rolô blackout` grava `ROLÔ BLACKOUT`;
  - com `sc_pers` semeado com cor, ao abrir o catálogo o cadastro vira `NOME COR` e a marca é gravada;
  - na importação de uma planilha de persianas aparece o aviso exato.
  - Depois, rodar a regressão `persianas*`, `importar*`/`config-importacao`, `cadastro*`.
- [ ] Step 5: commit `feat: cadastro de persianas com nome + cor em maiusculas e aviso na importacao`.

### Task 2: pedido — acionamento e Ref. Persiana

**Files:** Modify `js/app.js` (`htmlAmbientePersiana` ~8024, leitura da persiana do DOM, troca de tipo cortina/persiana ~7930), `pedido.html` só se precisar; Test `tests/e2e/persianas-ajustes.spec.js`

**Interfaces:** Consumes `PersianasCore.acharPorReferencia`. Produces `buscarPersianaPorRef(ambId)` (handler do campo).

- [ ] Step 1: e2e:
  - ambiente de persiana mostra `Com acionamento`/`Sem acionamento`; escolher "com" + altura `1,20` e salvar → `acionamento:'com', altura_acionamento:1.2` no ambiente; a OS mostra `Com acionamento — altura 1,2 m`;
  - trocar o tipo cortina→persiana→cortina não perde o acionamento de cada um;
  - a Ref. digitada `rol-1` + Enter preenche o modelo e o produto do cadastro `ROL-1`; código inexistente mostra `Código não encontrado` e não muda nada; escolher o produto na lista preenche a Ref.;
  - pedido antigo de persiana (sem acionamento) abre e salva sem erro.
- [ ] Step 2: rodar → falha.
- [ ] Step 3: implementar. O acionamento da persiana fica no ambiente, como na cortina; ajustar a troca de tipo para guardar/restaurar o acionamento de cada tipo em vez de apagá-lo.
- [ ] Step 4: e2e verde + regressão `persianas*`, `pedido*`, `modelos-cortina`, `materiais-instalacao`.
- [ ] Step 5: commit `feat: persiana no pedido com acionamento e busca por Ref.`.

### Task 3: "+" para mais de uma persiana no ambiente + documentos

**Files:** Modify `js/app.js` (render dos ambientes ~8100, adicionar/remover ambiente, renomear, `_htmlOS` ~9588 e o HTML da proposta ~9600/9810, e qualquer outro documento que liste ambientes um a um), `js/persianas-core.js` (agrupamento); Test `tests/persianas-core.test.js`, `tests/e2e/persianas-ajustes.spec.js`; versão e docs.

**Interfaces — Produces:**
- `PersianasCore.agruparAmbientes(ambientes) => [{ titulo, ambientes: [...] }]`, mantendo a ordem: as irmãs (`grupo_persiana` = id de um ambiente anterior) entram no grupo desse ambiente; ambientes de mesmo nome sem vínculo ficam separados.
- `adicionarPersianaAoAmbiente(ambId)`, `removerPersianaDoGrupo(ambId)` em app.js.

- [ ] Step 1: unit `agruparAmbientes`: `[A(id1,'Quarto'), B(id2,'Quarto',grupo 1), C(id3,'Sala'), D(id4,'Quarto')]` → títulos `Quarto`(A,B), `Sala`(C), `Quarto`(D).
- [ ] Step 2: e2e:
  - "+" no ambiente de persiana cria uma 2ª persiana no mesmo bloco, com medidas próprias; cada uma é calculada com as próprias medidas; salvar grava 2 ambientes, o 2º com `grupo_persiana` = id do 1º, e o mesmo `amb`;
  - renomear o ambiente muda o nome dos dois;
  - "×" remove a irmã; remover o ambiente (com confirmação) remove o grupo;
  - remover a 1ª de 3 mantém as outras 2 juntas, com o vínculo passado para a nova primeira;
  - a OS e a proposta mostram um título `Quarto` com as 2 persianas.
- [ ] Step 3: rodar → falha.
- [ ] Step 4: implementar.
- [ ] Step 5: e2e verde, `npm test`, regressão `persianas*`, `pedido*`, `galeria*`, `etiquetas*`, `dre-por-item`, `pedido-compra-de-venda`, `persianas-compras`.
- [ ] Step 6: bump `?v=`, FUNCIONALIDADES; commit `feat: varias persianas no mesmo ambiente (+) e documentos agrupados`.
