# Modelos de Persianas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Configurar, por modelo de persiana, os adicionais Guia Niveladora e Bandô e somá-los no valor da persiana no pedido.

**Architecture:** Regras puras em `js/modelos-cortina-core.js` (UMD, testadas com node --test). Tela na janela existente `js/modelos-cortina.js` (3ª aba). Pedido em `js/app.js` (caixas por persiana, cálculo com retrato, proposta/OS).

**Tech Stack:** HTML/JS puro, localStorage, node --test, Playwright (harness fora do repo).

**Spec:** docs/superpowers/specs/2026-12-15-modelos-persianas-design.md

## Global Constraints

- Textos da tela em português, com acentos: aba "Modelos de Persianas", blocos "Guia Niveladora" e "Bandô", formas "Por metro", "Por m²", "Por unidade", caixas "Com guia niveladora" e "Com bandô".
- Por metro = valor × largura × quantidade; Por m² = valor × largura × altura × quantidade (área real); Por unidade = valor × quantidade; arredondar a 2 casas.
- Gravar em `sc_modelos_cortina` na chave `persianas`; salvar não apaga as chaves dos modelos de cortina nem `instalacao`.
- Retrato no pedido: config copiada no "Calcular Valor"; mudar config depois não altera pedido gravado.
- Sem baixa de estoque, sem compras, sem linha em Materiais e Acessórios.
- Arquivos com CRLF; editar preservando final de linha. Não usar `sed -i`.
- Cache-bust: trocar todo `?v=20261233a` por `?v=20261234a` (html da raiz, js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js).

## Review Focus

- Modelo com acento/caixa diferente no cadastro ("Rolô" vs "ROLO") → mesma chave, mesma configuração.
- Valor digitado com vírgula ("12,50") → aceito como 12.5; vazio ou negativo com ativo ligado → erro na tela, não salva.
- Pedido antigo sem campos novos → abre e calcula igual a antes (adicionais 0).
- Trocar o produto para outro modelo sem o adicional ativo → caixa some e o adicional deixa de somar no recálculo.
- Salvar a janela pela aba de persianas preserva `instalacao` e os modelos de cortina já gravados.

---

### Task 1: Regras e aba "Modelos de Persianas"

**Files:**
- Modify: `js/modelos-cortina-core.js` (novas funções + exportar)
- Modify: `js/modelos-cortina.js` (3ª aba, rascunho, salvar)
- Test: `tests/modelos-cortina-core.test.js`, `tests/e2e/modelos-persianas.spec.js` (novo)

**Interfaces:**
- Produces (em `ModelosCortinaCore`):
  - `ADICIONAIS_PERSIANA = [{ chave: 'guia', rotulo: 'Guia Niveladora', texto: 'Com guia niveladora' }, { chave: 'bando', rotulo: 'Bandô', texto: 'Com bandô' }]`
  - `FORMAS_COBRANCA = [{ v: 'metro', l: 'Por metro' }, { v: 'm2', l: 'Por m²' }, { v: 'unidade', l: 'Por unidade' }]`
  - `chaveModeloPersiana(modelo) -> string` (semAcento, trim, maiúsculas; '' para vazio)
  - `normalizarPersianas(x) -> { [chave]: { guia: {ativo:boolean, forma:'metro'|'m2'|'unidade', valor:number>=0}, bando: {...} } }` (forma inválida → 'metro'; valor inválido/negativo → 0; chaves vazias descartadas)
  - `lerPersianas(texto|obj) -> mesmo formato` (lê `obj.persianas`; texto inválido → {})
  - `configPersiana(cfgPersianas, modelo) -> { guia, bando }` sempre completo (desligado quando não houver)
  - `validarAdicional({ ativo, valor }) -> string[]` (ativo com valor vazio, não numérico ou < 0 → 1 erro; aceita vírgula)
  - `valorAdicional({ forma, valor, largura, altura, quantidade }) -> number` (2 casas; entrada ausente/ inválida → 0)

- [ ] **Step 1: Testes unitários** em `tests/modelos-cortina-core.test.js`:
  - `chaveModeloPersiana(' Rolô ') === 'ROLO'`; `chaveModeloPersiana(null) === ''`.
  - `valorAdicional({forma:'metro', valor:10, largura:1.5, altura:2, quantidade:2}) === 30`
  - `valorAdicional({forma:'m2', valor:10, largura:1.5, altura:2, quantidade:2}) === 60`
  - `valorAdicional({forma:'unidade', valor:12.5, largura:1.5, altura:2, quantidade:3}) === 37.5`
  - `valorAdicional({forma:'metro', valor:3.333, largura:1, altura:1, quantidade:1}) === 3.33`
  - `normalizarPersianas({ X: { guia: { ativo: true, forma: 'xx', valor: -1 } } }).X` → guia `{ativo:true, forma:'metro', valor:0}`, bando `{ativo:false, forma:'metro', valor:0}`.
  - `lerPersianas('{"persianas":{"ROLO":{"bando":{"ativo":true,"forma":"unidade","valor":"25"}}}}').ROLO.bando` → `{ativo:true, forma:'unidade', valor:25}`; `lerPersianas('lixo')` → `{}`.
  - `configPersiana({ROLO:{...}}, 'rolô')` devolve a config de ROLO; modelo desconhecido → ambos desligados.
  - `validarAdicional({ativo:true, valor:''}).length === 1`; `({ativo:true, valor:'12,50'})` → `[]`; `({ativo:false, valor:''})` → `[]`; `({ativo:true, valor:'-2'}).length === 1`.
- [ ] **Step 2:** `npm test` → falha (funções não existem).
- [ ] **Step 3:** Implementar no core reutilizando `semAcento`/`numero` existentes; exportar no `api`.
- [ ] **Step 4:** `npm test` → passa.
- [ ] **Step 5: Aba na janela** (`js/modelos-cortina.js`):
  - Botão `data-aba="persianas"` "Modelos de Persianas" depois de "Materiais de Instalação"; painel `#mc-persianas`; `mostrarAba` trata os três.
  - Rascunho `rascunhoPers = Core.lerPersianas(lerStorage())` ao abrir.
  - Modelos = valores distintos de `db.persianas[].modelo` (não vazios), agrupados por `chaveModeloPersiana`, rótulo = primeiro nome encontrado, ordem alfabética pt-BR. Nenhum → texto "Nenhum modelo de persiana cadastrado. Cadastre persianas em Catálogo > Persianas.".
  - Cartões `.mc-modelo` (mesma classe/estilo dos cartões de cortina, `data-pers-modelo=<chave>`), com um ícone SVG de persiana (`ICONE_PERSIANA`: moldura + lâminas horizontais, `stroke="currentColor"`) igual para todos.
  - Para o modelo selecionado, dois blocos (Guia Niveladora, Bandô) com: checkbox ativo `#mp-<adic>-ativo`, select forma `#mp-<adic>-forma` (FORMAS_COBRANCA), input valor `#mp-<adic>-valor` (texto, aceita vírgula). Alterações vão para o rascunho na hora (valor bruto guardado como texto até salvar).
  - `salvar()`: antes de gravar, para cada modelo e adicional, `validarAdicional`; com erro mostra a aba de persianas, seleciona o modelo e exibe a mensagem "Modelo <rótulo> — <Guia Niveladora|Bandô>: informe um valor maior ou igual a zero." no mesmo lugar/estilo de erro da janela; não grava. Sem erro: `saida.persianas = Core.normalizarPersianas(rascunhoPers)` junto com o resto.
- [ ] **Step 6: e2e** `tests/e2e/modelos-persianas.spec.js` (seed com `entrar(page, BASE, {...})` incluindo `sc_persianas` com modelos "ROLÔ" e "DOUBLE VISION", e `sc_modelos_cortina` já com `instalacao: {...}`):
  - aba lista os 2 modelos; configurar ROLÔ guia ativo/Por metro/"12,50", salvar → `JSON.parse(localStorage.sc_modelos_cortina).persianas.ROLO.guia` = `{ativo:true, forma:'metro', valor:12.5}` e `instalacao` preservada;
  - reabrir mostra os valores salvos;
  - ativo com valor vazio → mensagem de erro e nada gravado;
  - sem persianas cadastradas → mensagem de vazio.
- [ ] **Step 7:** Rodar o spec novo + `modelos-cortina-config.spec.js` → passam.
- [ ] **Step 8: Commit** `feat(persianas): aba Modelos de Persianas com guia niveladora e bandô`.

### Task 2: Adicionais no pedido, proposta e OS

**Files:**
- Modify: `js/app.js` (`_persianaVazia` ~7904, `_lerPersianaDOM` ~7918, `htmlCorpoPersiana` ~8091, `calcularAmbientePersiana` ~8198, `renderBreakdownPersiana` ~8058, OS `blocoPersianaOS`/`metaPersianaOS` ~9723, proposta ~9946)
- Modify: todos os `?v=20261233a` → `?v=20261234a`; `FUNCIONALIDADES.md` (linha curta da novidade, se o arquivo tiver seção de persianas)
- Test: `tests/e2e/modelos-persianas.spec.js` (acrescentar)

**Interfaces:**
- Consumes: `ModelosCortinaCore.lerPersianas`, `configPersiana`, `valorAdicional`, `ADICIONAIS_PERSIANA` (Task 1); config lida de `localStorage.getItem(ModelosCortinaCore.CHAVE_STORAGE)`.
- Produces (no objeto `a.persiana`): `com_guia: boolean`, `com_bando: boolean`, `adicionais: [{ chave:'guia'|'bando', texto, forma, valor_cfg, valor }]` (só os marcados e ativos no cálculo), `valor_adicionais: number`. `total` passa a incluir `valor_adicionais`; `valor_unit` continua só a área × preço.

- [ ] **Step 1: e2e falhando** (acrescentar ao spec), seed com persiana modelo "ROLÔ" preço 100/m², área mínima 1, e config `persianas.ROLO = { guia:{ativo:true, forma:'metro', valor:10}, bando:{ativo:true, forma:'unidade', valor:25} }`:
  - pedido, persiana ROLÔ 2,00 × 1,50 × 1 un, marca as duas caixas, Calcular → total do ambiente R$ 345,00 (300 + 20 + 25);
  - Por m² usa área real: config guia forma 'm2' valor 10, persiana 0,50 × 0,50 com área mínima 1 → guia = 2,50 (não 10);
  - modelo sem adicional ativo → caixas `#a-pers-guia-<id>` / `#a-pers-bando-<id>` não existem;
  - retrato: salvar pedido, mudar config guia para 99, reabrir pedido → total continua o mesmo;
  - proposta e OS do pedido contêm "Com guia niveladora" e "Com bandô";
  - pedido antigo sem os campos calcula como antes (300).
- [ ] **Step 2:** rodar → falha.
- [ ] **Step 3: Implementar.**
  - `_persianaVazia`: `com_guia:false, com_bando:false, adicionais:[], valor_adicionais:0`.
  - `htmlCorpoPersiana`: depois de Observações, para cada adicional de `ADICIONAIS_PERSIANA`, mostrar `<label><input type="checkbox" id="a-pers-<chave>-<id>" onchange="onPersianaCampoChange(<id>)"> <texto></label>` quando ativo em `configPersiana(cfg, modelo do produto selecionado || p.modelo)` OU já marcado em `p`.
  - `_lerPersianaDOM`: lê as caixas (se existirem) para `com_guia`/`com_bando`; caixa ausente → false.
  - `calcularAmbientePersiana` (só no caminho ok): monta `adicionais` com `valorAdicional({forma, valor, largura:p.largura, altura:p.altura, quantidade:p.quantidade})` para cada marcado e ativo com valor > 0; `valor_adicionais` = soma (2 casas); `total = r.total + valor_adicionais`; `a.total_material = total`.
  - `renderBreakdownPersiana`: uma linha por adicional ("Com guia niveladora: R$ x").
  - Proposta e OS: após o produto, `| Com guia niveladora` / `| Com bandô` para cada item de `p.adicionais`.
- [ ] **Step 4:** spec novo + `persianas-pedido.spec.js` + `persianas-ajustes.spec.js` → passam; `npm test` passa.
- [ ] **Step 5:** cache-bust e FUNCIONALIDADES.
- [ ] **Step 6: Commit** `feat(persianas): guia niveladora e bandô no pedido`.
