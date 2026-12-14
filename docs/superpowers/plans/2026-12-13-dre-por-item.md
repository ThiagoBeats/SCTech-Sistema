# Painel de Acompanhamento + DRE por Item — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a aba "DRE" do Financeiro vira "Painel de Acompanhamento", com as subabas DRE (a atual, intacta) e DRE por Item (nova: vendas e compras por produto, em reais, por mês, por competência).

**Architecture:** um núcleo puro novo, `js/dre-item-core.js`, monta uma tabela no mesmo formato de `DreCore.tabela` (`{ periodos, linhas }`). Uma tela nova, `js/fin-dre-item.js`, desenha essa tabela com as classes CSS da DRE, com estado, ids e funções próprios. Ela chama, sem alterar, alguns auxiliares de `js/fin-dre.js` que recebem a tabela pronta. `js/fin-dre.js` e `js/dre-core.js` **não são editados**.

**Tech Stack:** JS puro (UMD) + `node --test`; e2e Playwright (harness fora do repo, `tests/e2e/*.spec.js`).

**Spec:** `docs/superpowers/specs/2026-12-13-dre-por-item-design.md`. Leia inteiro, inclusive a seção "Decisões depois da revisão do construtor".

## Global Constraints

- `js/fin-dre.js` e `js/dre-core.js`: zero linhas alteradas (`git diff main -- js/fin-dre.js js/dre-core.js` vazio).
- Abas Resumo, Lançamentos e Fluxo de caixa: sem mudança.
- Texto do botão principal: `Painel de Acompanhamento` (o `data-tab` continua `dre`). Subabas: `DRE` e `DRE por Item`; a padrão é `DRE`.
- Título da tela nova: `DRE por Item — Vendas e compras por produto`. Grupos: `RECEITAS OPERACIONAIS` (chave `receitas`, sinal `entrada`) e `CUSTOS OPERACIONAIS` (chave `custos`, sinal `saida`, valores positivos mostrados entre parênteses como na DRE).
- Linhas especiais: `Mão de obra / Confecção`, `(−) Descontos` (valor negativo em receitas), `Ajuste de pedidos antigos`; item sem cadastro: `<nome> (sem cadastro)`.
- Pedidos de clientes: entram se `normalizarStatus(status) !== 'Orçamento'`. Data: `data_aprovacao` → menor `timeline[].data` com status ≠ Orçamento → `data_producao` → `data_criacao` (ms ou string; sem data, fica de fora).
- Pedidos de fornecedor: `status === 'Enviado' || status === 'Recebido'`. Data: `data_envio` → `data_criacao` (ms → dia local).
- Somas com `FinanceiroCore.arredondar`. Sem quantidades, margem ou lucro.
- Permissão: `financeiro.dre` (a mesma da DRE).
- Primeira coluna/cabeçalho da tabela, impressão e Excel: `ITEM`.
- `?v=` bump `20261231a` → `20261232a` em todas as html da raiz + `js/nfse-emissao.js` + `tests/e2e/nfse-diagnostico.spec.js`. Novos `<script>` em `financeiro.html`: `js/dre-item-core.js` depois de `js/dre-core.js`; `js/fin-dre-item.js` depois de `js/fin-dre.js`. Os dois com o mesmo `?v=`.
- Arquivos com CRLF: edite preservando os finais de linha. Nada de `sed -i`.

## Review Focus

- Mesmo produto com descrições diferentes em dois pedidos (por exemplo "Ponteira wave" e "PONTEIRA WAVE 19mm", mesmo `materialId`): uma linha só, com o nome do cadastro. → teste unitário em Task 1.
- Tecido e material com o mesmo id numérico: linhas separadas. → teste unitário em Task 1.
- Pedido de dezembro aprovado em janeiro: conta em janeiro (data de aprovação, não de criação); ano sem nada → tabela com os grupos zerados, sem erro. → teste unitário em Task 1.
- Clicar num valor de produto abre só os pedidos daquele produto naquele mês, e a soma da lista bate com a célula. → e2e em Task 2.
- A DRE atual continua idêntica: as specs `fin-dre.spec.js`, `fin-dre-relatorios.spec.js` e `financeiro-fase0-dre.spec.js` passam sem edição, exceto onde conferem o texto do botão da aba. → Task 2, passo de regressão.

---

### Task 1: núcleo `dre-item-core.js`

**Files:** Create `js/dre-item-core.js`; Test `tests/dre-item-core.test.js`

**Interfaces:**
- Produces (`window.DreItemCore` / `module.exports`):
  - `tabelaItens(p) => { periodos, linhas }`, com `p = { pedidos, pedidosCompra, cadastros: { catalogo, materiais, kits, persianas }, de, ate, intervalo, statusDe?: fn, ehPersiana?: fn }`.
    - `pedidos` já vêm com `ambientes` normalizados.
    - `statusDe(ped)` devolve o status normalizado; o padrão é `ped.status`.
    - `ehPersiana(amb)`: o padrão é `amb.tipo_produto === 'persiana'`. Confira em `app.js` a função `ehPersiana` e use a mesma regra.
  - Cada linha: `{ chave, tipo, nivel, id, rotulo, pai, sinal, valores, total }`.
    - Grupos: `tipo:'grupo'`, `nivel:0`, chaves `receitas`/`custos`.
    - Produtos e linhas especiais: `tipo:'categoria'`, `nivel:1`, `pai` = chave do grupo.
    - Chaves dos produtos: `rec:tecido:<id>`, `rec:persiana:<id>`, `rec:material:<id>`, `rec:kit:<id>`, `rec:nome:<nome normalizado>`, `rec:mao`, `rec:desconto`, `rec:ajuste`, e o mesmo padrão com `cus:` para compras.
    - Ordem dentro de receitas: produtos pelo `total` (decrescente; empate pelo rótulo), depois `rec:mao`, `rec:desconto`, `rec:ajuste`. Custos: produtos pelo `total`.
    - Linha com `total === 0` e todos os valores zero não aparece.
  - `detalheItens(p, chave, indicePeriodo) => [{ id, quem, data, valor }]`.
    - Lista os pedidos ou compras que formam a célula (`indicePeriodo = -1` → período todo).
    - `quem` é `clienteNome` ou `fornecedor_nome`.
    - Ordenação: data, depois id.
  - `analiseVerticalItens(tab) => { [chave]: (number|null)[] }`: cada linha como % do valor do seu grupo no mesmo período, com 1 casa. O grupo dá 100. Divisor 0 dá `null`.
  - `dataVenda(ped) => 'AAAA-MM-DD' | ''`, `dataCompra(pc) => 'AAAA-MM-DD' | ''`.
- Periodos: `DreCore.periodos(de, ate, intervalo)` (via `require('./dre-core.js')` no node / `raiz.DreCore` no browser, como o `dre-core.js` faz com as suas dependências).

- [ ] **Step 1: testes (`tests/dre-item-core.test.js`)**, com cadastros `catalogo [{id:1,nome:'Tecido Rústico Flame'}]`, `materiais [{id:1,nome:'Ponteira Wave'},{id:2,nome:'Trilho Suíço'}]`, `kits [{id:5,nome:'Kit Varão'}]`, `persianas [{id:3,nome:'Rolô Blackout'}]`, ano 2026 mensal:
  - `agrupa pelo cadastro`: dois pedidos aprovados em `2026-03-10` com itens `{materialId:1,nome:'Ponteira wave',subtotal:100}` e `{materialId:1,nome:'PONTEIRA WAVE 19mm',subtotal:50}` → uma linha `rec:material:1`, rótulo `Ponteira Wave`, `valores[2] === 150`.
  - `tecido e material com o mesmo id ficam separados`: tecido `tecidoId:1, total_material:300` + item `materialId:1` → linhas `rec:tecido:1` (Tecido Rústico Flame, 300) e `rec:material:1`.
  - `persiana, kit, mão de obra e desconto`: ambiente de persiana (`persianaId:3, total_material:800`), item `{kitId:5, subtotal:200}`, `maoObra:500`, `desconto_valor:150`, `valor:1350` → `rec:persiana:3` 800, `rec:kit:5` 200, `rec:mao` 500, `rec:desconto` −150, sem `rec:ajuste`, grupo `receitas` = 1350.
  - `sem cadastro agrupa pelo nome`: item sem `materialId` com nomes `'Cordão '` e `'cordão'` → uma linha `rec:nome:cordao`, rótulo `Cordão (sem cadastro)`. `materialId:99` inexistente com `nome:'Gancho'` → `Gancho (sem cadastro)`.
  - `ajuste de pedidos antigos`: pedido `valor:1000` com linhas somando 900 → `rec:ajuste` 100.
  - `status`: Orçamento fora; Medição, Na Costura e Instalado dentro; `statusDe` injetado é respeitado (por exemplo um status legado mapeado para 'Orçamento' fica fora).
  - `data da venda`: `data_aprovacao:'2026-01-05'` com `data_criacao` em dezembro de 2025 → mês 0 de 2026; sem `data_aprovacao` usa a timeline; sem data nenhuma fica fora; `dataVenda` aceita ms e string.
  - `compras`: PCs Rascunho fora, Enviado e Recebido dentro; data `data_envio`, senão `data_criacao`; itens `tipo tecido|material|kit|persiana` por `item_id`; sem cadastro pelo `item_nome`; grupo `custos` com `sinal:'saida'` e valores positivos.
  - `ano vazio`: sem pedidos → linhas só `receitas` e `custos` com zeros e 12 períodos.
  - `ordem`: produto de maior total primeiro; `rec:mao`, `rec:desconto` e `rec:ajuste` no fim, nessa ordem.
  - `detalheItens`: a chave `rec:material:1` no índice 2 lista os 2 pedidos, com `valor` 100 e 50, e a soma bate com a célula; o índice −1 lista o período todo.
  - `analiseVerticalItens`: `receitas` = 100; um produto de 150 num grupo de 300 = 50; período com grupo 0 → `null`.
- [ ] **Step 2:** `npm test` → falha (módulo não existe).
- [ ] **Step 3:** implementar `js/dre-item-core.js` (UMD, sem DOM, sem db), conforme as interfaces acima. Normalizar nome: sem acento, minúsculas, espaços colapsados e aparados.
- [ ] **Step 4:** `npm test` → tudo verde (base: 874 + os novos).
- [ ] **Step 5:** commit `feat: nucleo da DRE por Item (vendas e compras por produto)`.

### Task 2: navegação + tela da DRE por Item + detalhe

**Files:** Create `js/fin-dre-item.js`; Modify `financeiro.html` (botão da aba, subabas, contêiner, scripts), `js/app.js` (`mostrarTabFinanceiro`, só a linha `else if (tab === 'dre')`), CSS só se faltar regra para a subaba (reaproveitar `.tab-nav`/`.tab-btn` e as classes `dre-*`); Test `tests/e2e/dre-por-item.spec.js`

**Interfaces:**
- Consumes: `DreItemCore.tabelaItens`, `detalheItens`, `dataVenda`, `dataCompra` (Task 1); `normalizarStatus`, `normalizarAmbientes`, `ehPersiana`, `escapeHtml`, `formatPedidoId`, `hojeLocal`, `temAcesso` (app.js); `finDreFormatarValor` (fin-dre.js, sem editar).
- Produces:
  - estado `finDreItem = { ano: null, abertos: new Set(), sub: 'dre' }`;
  - `mostrarSubDre(sub: 'dre'|'item')`;
  - `renderFinDreItem()`;
  - `finDreItemTabelaAtual() => tab` (ano escolhido, mensal);
  - `_dreItemParams(de, ate, intervalo)`, que monta o `p` do núcleo a partir de `db` (pedidos com `ambientes: normalizarAmbientes(p)`, `statusDe: p => normalizarStatus(p.status)`, `ehPersiana`).
  Task 3 usa todos esses nomes.
- HTML:
  - dentro de `#fin-dre`, antes de `#fin-dre-conteudo`: `<div class="tab-nav dre-subabas">` com `<button class="tab-btn dre-sub-btn active" data-sub="dre">DRE</button>` e `<button class="tab-btn dre-sub-btn" data-sub="item">DRE por Item</button>`;
  - `#fin-dre-conteudo` continua igual;
  - novo `<div class="card" id="fin-dre-item-conteudo" style="display:none"></div>`.
  A subaba ativa fica em `sessionStorage` `sc_fin_dre_sub`.
- `mostrarTabFinanceiro`: `else if (tab === 'dre') mostrarSubDre(finDreItem.sub)`. `mostrarSubDre('dre')` chama o `renderFinDre()` de hoje e esconde o contêiner novo; `'item'` chama `renderFinDreItem()` e esconde `#fin-dre-conteudo`.
- Tela, ids com o prefixo `dreitem-`:
  - topo `dre-topo` com o título da constante global e os botões `#dreitem-btn-relatorios`, `#dreitem-btn-pdf`, `#dreitem-btn-excel`, `#dreitem-btn-imprimir`. Na Task 2 esses botões chamam funções que a Task 3 cria; até lá ficam definidos como stubs que não fazem nada;
  - barra `lanc-barra dre-barra`: Regime com um único botão `dre-seg-btn active` "Competência" (`#dreitem-regime-competencia`); Ano `#dreitem-ano` com os anos de `dataVenda`/`dataCompra` + ano atual;
  - tabela `#dreitem-tabela` (classe `dre-tabela`), com cabeçalho `ITEM`, os meses e `Total <ano>`. Usa os mesmos marcadores do `_dreTabelaHtml`: `dre-tg` com `data-tg`, `td[data-chave][data-i]` clicável (`dre-clicavel`, `tabindex=0`, `role=button`), `aria-expanded`. Os grupos começam fechados;
  - nota "Clique em + para abrir o grupo e no valor de um item para ver os pedidos.";
  - listener próprio de `storage`, que re-renderiza se `#fin-dre-item-conteudo` estiver visível e a aba ativa.
- Detalhe:
  - janela `abrirDetalheDreItem(chave, indice)` no mesmo padrão visual do detalhe da DRE (veja `abrirDetalheDre` em fin-dre.js para as classes; não reaproveite a função);
  - título `<rótulo> — <período>`, com as colunas Pedido (`#` + `formatPedidoId`), Cliente/Fornecedor, Data (dd/mm/aaaa), Valor e uma linha de total;
  - fecha com Esc, com o botão Fechar e clicando fora.

- [ ] **Step 1: e2e `tests/e2e/dre-por-item.spec.js`** (semente via `entrar` de `./ajuda.js` como os specs `fin-dre*.spec.js`; relógio/ano: use o padrão de `fin-dre.spec.js`):
  - `aba chama Painel de Acompanhamento e abre na subaba DRE`: o texto do botão `.fin-tab-btn[data-tab="dre"]` é `Painel de Acompanhamento`; `#fin-dre-conteudo` visível; `#fin-dre-item-conteudo` oculto; `.dre-sub-btn[data-sub="dre"]` ativo.
  - `DRE por Item mostra receitas e custos por produto`: pedido Medição (aprovado no mês 3) com Ponteira Wave 100 e Tecido Rústico Flame 300 (+ um pedido Orçamento com 999 que não aparece); PC Enviado (mês 3) com Trilho Suíço 80 e PC Rascunho 777 que não aparece. Ao abrir "+" de receitas aparecem as duas linhas com os valores no mês de março e no Total; em custos, Trilho Suíço `(80)`; 999 e 777 não aparecem em lugar nenhum.
  - `clique no valor abre os pedidos`: clicar em março de Ponteira Wave abre a janela com o pedido `#<id>`, o cliente e `100`; Esc fecha.
  - `subaba lembrada`: escolher DRE por Item, recarregar → continua em DRE por Item.
  - `troca de ano`: o select tem o ano do pedido; mudar para um ano vazio → grupos com 0.
- [ ] **Step 2:** rodar o spec → falha.
- [ ] **Step 3:** implementar (html, app.js 1 linha, fin-dre-item.js).
- [ ] **Step 4:** spec verde; regressão: `fin-dre fin-dre-relatorios financeiro-fase0-dre financeiro-bloqueio-menu fin-novo` verdes. Se algum confere o texto "DRE" do botão principal, ajuste só essa expectativa e anote no relatório. Confira `git diff main -- js/fin-dre.js js/dre-core.js` vazio.
- [ ] **Step 5:** commit `feat: Painel de Acompanhamento com as subabas DRE e DRE por Item`.

### Task 3: Relatórios, PDF, Excel, Imprimir + versão e docs

**Files:** Modify `js/fin-dre-item.js`, html `?v=`, `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`, `FUNCIONALIDADES_SCTECH.txt`; Test `tests/e2e/dre-por-item.spec.js` (mais casos)

**Interfaces:**
- Consumes: Task 2 (`finDreItem`, `finDreItemTabelaAtual`, `_dreItemParams`), `DreItemCore.tabelaItens/analiseVerticalItens`, `DreCore.periodos/analiseHorizontal`, e de fin-dre.js sem editar: `finDreFormatarValor`, `_dreFmt`, `_dreR1`, `_dreR2`, `_dreDataBr`, `_dreAbrirImpressao`, `_dreBaixarExcel`, `_dreComCabecalhoExcel`.
- Produces:
  - `_dreItemCelulas(modo, tab, rotuloTotal)`: mesma saída de `_dreCelulas`, mas a AV vem de `DreItemCore.analiseVerticalItens`;
  - `_dreItemMatrizExcel(...)` e `_dreItemImprimir(...)`: cópias de `_dreMatrizExcel`/`_dreImprimir` com `ITEM` no lugar de `RESULTADO`, usando `_dreItemCelulas`;
  - `exportarDreItemPdf()`, `imprimirDreItem()`, `exportarDreItemExcel()` (arquivo `DRE_por_item_<ano>.xlsx`, aba `DRE por Item`, regime `Competência`, período `01/01/<ano> a 31/12/<ano>`);
  - janela `abrirRelatoriosDreItem()` com estado `finRelItem = { tipo:'vertical', intervalo:'mensal', de, ate, abertos:new Set() }` e ids `dreitem-rel-*`. Ela segue a janela `abrirRelatoriosDre` de fin-dre.js (mesmos controles, classes e textos), exceto pelo Regime, que é fixo em Competência. Tem os próprios botões PDF, Excel e Imprimir do relatório (`Analise_vertical_por_item_*.xlsx` / `Analise_horizontal_por_item_*.xlsx`).

- [ ] **Step 1: e2e (mesmo arquivo):**
  - `Excel da DRE por Item`: `page.waitForEvent('download')` ao clicar `#dreitem-btn-excel` → o nome é `DRE_por_item_<ano>.xlsx`.
  - `Imprimir`: `#dreitem-btn-imprimir` abre `#doc-modal-overlay` com `DRE por Item` no título e `ITEM` no cabeçalho; o valor da Ponteira Wave aparece.
  - `Relatório vertical`: abrir Relatórios → tipo Vertical → a Ponteira Wave (100 de 400 em receitas) mostra `25,0%`; Trilho Suíço (único custo) mostra `100,0%`.
  - `Relatório horizontal`: intervalo trimestral, com dados em mar e abr do mesmo produto → a coluna AH% do 2º trimestre existe e não dá erro.
- [ ] **Step 2:** rodar → falha.
- [ ] **Step 3:** implementar; bump `?v=`; FUNCIONALIDADES (bloco "PAINEL DE ACOMPANHAMENTO / DRE POR ITEM" antes de `SERVIDOR LOCAL (Node.js)`, com uma linha em branco antes).
- [ ] **Step 4:** spec inteiro verde, `npm test` verde, a regressão da Task 2 verde, e `git diff main -- js/fin-dre.js js/dre-core.js` vazio.
- [ ] **Step 5:** commit `feat: relatorios, PDF, Excel e impressao da DRE por Item`.
