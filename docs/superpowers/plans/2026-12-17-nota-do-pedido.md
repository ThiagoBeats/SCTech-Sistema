# Nota a partir do pedido Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Com "A empresa emite NF-e" ligado, o pedido ganha "Emitir nota fiscal": conferência que divide o pedido em NF-e (peças + acessórios embutidos) e NFS-e (mão de obra), desconto proporcional, linhas agrupadas, tributos calculados e bloqueios; a NFS-e passa a sair só com o serviço. Sem envio da NF-e.

**Architecture:** Núcleo puro novo `js/nota-pedido-core.js` (UMD, node --test) com a divisão, as linhas, os tributos e os bloqueios. `js/nfse-dps-core.js`/`js/nfse-emissao.js` usam esse núcleo quando a caixa está ligada. Tela nova `js/nota-pedido.js` (janela de conferência) chamada pela janela "Notas fiscais" do pedido.

**Tech Stack:** HTML/JS puro, localStorage, node --test, Playwright (harness fora do repo).

**Spec:** docs/superpowers/specs/2026-12-17-nota-do-pedido-design.md

## Global Constraints

- Caixa: rótulo "A empresa emite NF-e"; campo `sc_empresa.nfe.emite` booleano, padrão `false` (`FiscalEmpresaCore.normalizarNfe`).
- Caixa desligada (ou ausente): comportamento de hoje, byte a byte (NFS-e com `ped.valor`, discriminação atual, botão "Emitir NFS-e").
- Textos: botão "Emitir nota fiscal"; janela "Emitir nota fiscal — Pedido #N"; "Enviar NF-e à SEFAZ" (sempre `disabled`) com "O envio da NF-e à SEFAZ entra na próxima etapa."; "Abrir emissão da NFS-e"; "Este pedido não tem mão de obra/instalação: não há NFS-e."; "Este pedido não tem produtos: não há NF-e."; linha de serviço "Mão de obra / instalação — R$ X"; ST/diferimento: "<produto>: substituição tributária/diferimento ainda não suportado; fale com o contador."; acessórios sem peça: "Há acessórios no pedido, mas nenhuma peça para recebê-los: cadastre-os como produto fiscal avulso."; valores: "Os valores do pedido não fecham: abra o pedido e salve de novo."
- Valores em centavos; regras exatas de divisão, repartição (maior resto, empate → linha anterior), agrupamento e tributos: seção "Regras dos valores" do spec.
- Descrição da linha: `<descricao do produto fiscal> — <ambiente> — <L> × <A> m` (medidas com 2 casas e vírgula; partes vazias omitidas); avulso: `<descricao do produto fiscal>`. Quantidade: cortina 1; persiana `persiana.quantidade || 1`; avulso `item.quantidade || 1`. Unidade = `unidade` do produto fiscal.
- CFOP: UF do destinatário == UF da empresa → `cfop_interno`, senão `cfop_externo`.
- Produto fiscal de cada ambiente/item: `ProdutosFiscaisCore.produtoDoAmbiente` / `produtoDoMaterial`; a classificação usada é a do alvo de `usa_produto`; situação exigida 'conferido'.
- Nenhum valor fiscal inventado; a NF-e não é transmitida, nada é numerado/gravado no pedido.
- CRLF preservado; não usar `sed -i`. Cache-bust final `?v=20261241a` (todos os html da raiz, js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js, inclusive asserções).

## Review Focus

- Soma NF-e + NFS-e = valor do pedido em todos os casos (desconto 0, só serviço, só produto, desconto que não divide exato, pedido antigo sem `total_acessorios`).
- Caixa desligada: emissão da NFS-e idêntica a hoje (testes existentes de NFS-e continuam passando sem mudança).
- A tela da NFS-e aberta pela conferência e o número gravado em `v_serv` usam o valor do serviço, não o total.
- Persiana de modelo que usa a classificação de outro produto: linha sai com o nome da persiana e os códigos do alvo.
- Texto do cliente (nome, rua) com `<` `&` aparece escapado na conferência.

---

### Task 1: Núcleo `nota-pedido-core` + caixa no núcleo da NF-e

**Files:** Create `js/nota-pedido-core.js`, `tests/nota-pedido-core.test.js`; Modify `js/fiscal-empresa-core.js` (`normalizarNfe` ganha `emite`), `tests/fiscal-empresa-core.test.js`.

**Interfaces (Produces)** — `window.NotaPedidoCore` / `module.exports` (no Node, recebe `ProdutosFiscaisCore` via `require('./produtos-fiscais-core.js')` quando não houver global):
- `emiteNfe(emp) -> boolean` (`!!(emp && emp.nfe && emp.nfe.emite === true)`).
- `dividir(ped, estadoProdutos) -> { valor, servico: { bruto, desconto, valor }, produtos: { bruto, desconto, valor }, linhas: [...], erros: [] }` (tudo em centavos; `linhas` antes do agrupamento, cada uma `{ origem:'ambiente'|'item', ambienteIdx|itemIdx, produto_id, descricao, quantidade, valor, desconto }`).
- `agrupar(linhas) -> linhas` (com `quantidade`, `valor`, `desconto` somados).
- `tributos(linha, produto, regime) -> { base, icms, icms_red_bc, cred_sn, ipi, pis, cofins }` (centavos; ausentes = 0).
- `montar({ pedido, empresa, destinatario }) -> { divisao, linhas (agrupadas, cada uma com produto resolvido, cfop, tributos), totais: { valor, desconto, icms, ipi, pis, cofins }, bloqueios: [texto] }`. `destinatario` = `{ nome, doc, ie, cep, rua, numero, complemento, bairro, cidade, uf, ibge }`.
- `discriminacaoServico(ped, fiscal, servico) -> texto` (cabeçalho = descrição padrão da NFS-e, "Mão de obra / instalação — R$ X", "Desconto — R$ -Y" se Y>0, "Pedido #N").
- `fiscal-empresa-core`: `normalizarNfe(x).emite` = `x.emite === true`.

- [ ] **Step 1: Testes** (`node:test`, valores à mão): pedido 2 cortinas (P 1000,00 e 3000,00) + acessório sem produto 400,00 + mão de obra 600,00 + desconto 500,00 → NFS-e desconto 60,00 (round(500×600/5000)), NFS-e 540,00, valor do pedido 4500,00, NF-e 3960,00 (= 4500 − 540), desconto NF-e 440,00 (= 4400 − 3960); acessório repartido 100,00/300,00; desconto das linhas 110,00/330,00 (proporcional a 1100/3300); soma das linhas − descontos = NF-e. Maior resto: 3 linhas iguais com 1,00 de acessório → 0,34/0,33/0,33. Só serviço (sem ambientes, sem itens) → produtos 0, sem linhas. Mão de obra 0 → NFS-e 0. Acessório com produto avulso → linha própria com `descricao` do produto e quantidade do item. Itens sem produto e sem ambientes → erro de acessórios. dP < 0 → erro "Os valores do pedido não fecham…". Agrupar 2 ambientes iguais (mesmo nome, medidas, valor) → 1 linha qtd 2; valores diferentes → 2 linhas. Tributos: CST 00 18% sobre 100,00 → 18,00; CST 20 red 50% 18% → 9,00; CSOSN 101 cred 2,5% → 2,50; CSOSN 102 → 0; IPI 10% → 10,00; PIS 01 1,65% → 1,65; PIS 03 R$ 0,50 × qtd 3 → 1,50. CFOP interno/externo pela UF. Bloqueios: produto não conferido; persiana sem modelo; ST (CSOSN 201) e CST 51; destinatário sem IBGE e com CPF inválido; regime ausente. Persiana com `usa_produto` → descrição da persiana, códigos do alvo. `discriminacaoServico` com e sem desconto. `normalizarNfe({}).emite === false`, `({emite:true}).emite === true`.
- [ ] **Step 2:** `npm test` → falha. **Step 3:** implementar. **Step 4:** `npm test` → tudo passa.
- [ ] **Step 5: Commit** `feat(fiscal): divisão do pedido em NF-e e NFS-e`.

### Task 2: NFS-e só com o serviço quando a empresa emite NF-e

**Files:** Modify `js/nfse-dps-core.js`, `js/nfse-emissao.js`, todos os html que carregam `js/nfse-emissao.js` (index, pedidos, pcp, financeiro: incluir `js/produtos-fiscais-core.js` e `js/nota-pedido-core.js` antes dele, se ainda não carregados), `tests/nfse-dps-core.test.js` (ou o arquivo de teste existente do DPS).

**Interfaces:** Consumes Task 1. `montarDps(o)` aceita `o.valor` (centavos, opcional; ausente = `ped.valor` como hoje). `NfseEmissao` calcula `servico = NotaPedidoCore.dividir(ped, emp.produtos_fiscais).servico` quando `NotaPedidoCore.emiteNfe(emp)`; usa `servico.valor` no DPS, no resumo (rótulo "Serviço do pedido (valor da nota)") e no `v_serv` gravado; discriminação inicial = `discriminacaoServico`. `servico.valor === 0` → a tela mostra "Este pedido não tem mão de obra/instalação: não há NFS-e." e o botão Emitir fica desligado.

- [ ] **Step 1: Testes** unitários: `montarDps` com `valor` usa esse total em `vServPrest`; sem `valor` igual a hoje. e2e: caixa ligada + pedido com mão de obra 600 e desconto → tela da NFS-e mostra o valor do serviço e o XML tem esse `vServ`; caixa desligada → total do pedido (teste existente continua valendo).
- [ ] **Step 2:** rodar → falha. **Step 3:** implementar. **Step 4:** `npm test` e os specs `nfse-*.spec.js` passam.
- [ ] **Step 5: Commit** `feat(nfse): com NF-e ligada, a NFS-e sai só com a mão de obra`.

### Task 3: Conferência "Emitir nota fiscal" + caixa em Configurar NF-e

**Files:** Create `js/nota-pedido.js`, `tests/e2e/nota-do-pedido.spec.js`; Modify `empresa.html` (caixa `#nfe-emite` em Dados da emissão), `js/fiscal-empresa.js` (preencher/salvar `emite`), `js/nfse-emissao.js` (NfseHistorico: botão `#nh-emitir-nota` "Emitir nota fiscal" quando `emiteNfe`, senão o `#nh-emitir` de hoje), html que carregam `nfse-emissao.js` (+ `js/nota-pedido.js` depois dele), `FUNCIONALIDADES_SCTECH.txt`, cache-bust.

**Interfaces:** Consumes Tasks 1–2. Produces global `NotaPedido = { abrir(pedidoId), atualizar(), abrirNfse() }`. Destinatário inicial = `FiscalCore.dadosNotaDoPedido({ pedido, cliente, empresa, tipo:'nfe' }).tomador` + IBGE por `NfseEmissao.ibgeDoCep(cep)` (mesma busca da NFS-e); campos editáveis recalculam `montar` a cada mudança. Usa `_nfJanela`/`_nfFechar` como a NFS-e. "Abrir emissão da NFS-e" fecha a conferência e chama `NfseEmissao.abrir(id)`.

- [ ] **Step 1: e2e** (sem rede real; ViaCEP/BrasilAPI interceptados): caixa aparece e grava `sc_empresa.nfe.emite`; caixa desligada → janela Notas fiscais tem "Emitir NFS-e" (como hoje); ligada → "Emitir nota fiscal" abre a conferência com as linhas (descrição com ambiente e medidas), CFOP 5xxx para cliente da mesma UF e 6xxx para outra, totais e desconto da divisão; produto não conferido aparece nos bloqueios; "Enviar NF-e à SEFAZ" desligado com o aviso; "Abrir emissão da NFS-e" abre a tela da NFS-e com o valor do serviço; pedido sem mão de obra mostra "não há NFS-e"; nome do cliente com `<b>` aparece como texto.
- [ ] **Step 2:** rodar → falha. **Step 3:** implementar. **Step 4:** spec novo + `configuracao-fiscal`, `produtos-fiscais`, `nfse-*` passam; `npm test` passa. Documentar em `FUNCIONALIDADES_SCTECH.txt`. Cache-bust `20261241a`.
- [ ] **Step 5: Commit** `feat(fiscal): conferência "Emitir nota fiscal" no pedido`.
