# NF-e parte 2b — IBS/CBS completo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O produto fiscal guarda o IBS/CBS completo (grupos escolhidos pelas tabelas oficiais), o cálculo sai do `nfe-calculo-core`, o XML sai pelo mapa do XSD e o `IBSCBSTot` é a soma real dos itens.

**Architecture:** Mesmo padrão da 2a: o gerador do mapa do XSD passa a ler `DFeTiposBasicos_v1.00.xsd` e grava o grupo `IBSCBS` e o `IBSCBSTot` como **árvore** (subgrupos aninhados); `produtos-fiscais-core` ganha o bloco `ibscbs` (migração, assinatura compatível, validação pelas tabelas); `nfe-calculo-core` calcula; `nfe-xml-impostos-core` emite andando na árvore; `nfe-xml-core` deixa de calcular IBS/CBS.

**Tech Stack:** JS puro (UMD), `node --test`, Playwright (harness fora do repo), validação XSD com `xmllint-wasm` vendorizado (`tests/nfe-xsd-ajuda.js`).

**Spec:** `docs/superpowers/specs/2026-12-20-nfe-completa-p2-produto-fiscal-design.md` — seção "IBS/CBS (2b)" e decisões 17–29 (elas ganham da seção quando divergem: sem monofásico, sem gRedBC).

## Global Constraints

- O contador configura; nada é presumido. Campo opcional do XSD só sai se o contador preencheu (exceto os que a tabela oficial manda: `indDoacao` quando `ind_doacao` = 1, `pRedAliq` do cClassTrib).
- Produto já conferido continua conferido: assinatura de item sem campo novo é **idêntica** (`SIG_CST20`/`SIG_CSOSN101` em `tests/produtos-fiscais-core.test.js` não mudam). Chaves legadas `ibscbs_cst` e `cclasstrib` continuam em `CAMPOS_ASSINATURA`, lidas de `i.ibscbs.cst` / `i.ibscbs.cclasstrib`; linhas novas `ibscbs.<campo>` (e `ibscbs.cred_pres.<campo>`) só quando preenchidas, no fim de `linhasNovas`.
- Arredondamento: valores em centavos meio-para-cima (o `arred` atual); percentuais efetivos com 4 casas meio-para-cima. Percentuais RTC saem com 4 casas (`TDec_0302_04RTC` aceita 2–4), valores com 2 (`TDec1302RTC`).
- Testes nunca acessam a rede. Todo XML de teste passa no XSD oficial (`tests/nfe-xsd-ajuda.js`).
- Ids da tela que os e2e já usam ficam: `pf-ibs-cst`, `pf-cclasstrib`, `pf-cclasstrib-busca`, `pf-cclasstrib-lista`, `pf-pendencias`.
- Mensagens em português simples, no estilo atual (`Produto fiscal "<nome>": ...`, `IBS/CBS: informe ...`).
- Fora da 2b, com aviso "o CST <c> do IBS/CBS ainda não é gerado no XML da NF-e; fale com o contador.": CST 620, 800, 810, 811 (e qualquer CST cujo único grupo seja gTransfCred/gCredPresIBSZFM/gAjusteCompet/gIBSCBSMono).
- Edição em utf8 preservando CRLF; nunca `sed -i`. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Cache-bust atual `?v=20261251a` → próximo `20261252a` (só na Task 7).

## Review Focus

- Empresa no Regime Normal com produto antigo só com `ibscbs_cst`/`cclasstrib` (000/000001): continua conferido e o XML sai igual ao de hoje (mesmos valores do teste `pedido Regime Normal (CST 00 + IBS/CBS)`).
- Alíquota do produto preenchida com `0` vale (não cai para a da empresa); vazia usa a da empresa.
- Trocar o CST do IBS/CBS na tela limpa os campos que o novo grupo não tem (como `lerBloco` faz na 2a) e não deixa lixo na assinatura.
- Crédito presumido com código fora de vigência na data da nota (tabela começa em 2027): mensagem clara, não XML inválido.
- Simples/MEI com IBS/CBS preenchido: nada sai no XML, a tela avisa, nenhuma pendência nova por causa do regime.

---

### Task 1: Mapa do XSD com IBSCBS e IBSCBSTot (árvore)

**Files:**
- Modify: `tools/tabelas-fiscais/gerar-grupos.js`, `js/nfe-grupos-core.js`
- Regenerate: `js/nfe-grupos-xsd.js`
- Test: `tests/nfe-grupos-core.test.js`

**Interfaces:**
- Produces: no mapa, `ARVORES = { IBSCBS: no, IBSCBSTot: no }` (ao lado dos grupos planos de hoje, que não mudam), onde `no = { tag, tipo?, min (0|1), enum?, filhos?: [no], escolha?: { id, ramo } }` (`tipo` só em folhas; `escolha` marca ramos de `xs:choice`).
- Produces: `NfeGruposCore.arvore(nome) -> no` (lança `Error` com o nome se não existir); `NfeGruposCore.formatar(tipo, valor)` (mesma ordem da 2a) passa a conhecer `TDec1302RTC` (centavos, como `TDec_1302`) e `TDec_0302_04RTC` (4 casas).
- Raiz `IBSCBS` = tipo `TTribNFe` do `DFeTiposBasicos_v1.00.xsd`; raiz `IBSCBSTot` = tipo do elemento `total/IBSCBSTot` do leiaute.
- Subárvores **excluídas** pelo gerador (lista `EXCLUIR_RTC` no gerador): `gIBSCBSMono`, `gTransfCred`, `gAjusteCompet`, `gTribSN`, `gEstornoCred`, `gCredPresIBSZFM`, `gRedBC`, `gDevTrib`, `indTransicao408`, `gALCZFMCBS`, `gTribCompraGov`, `gMono`. O gerador **lança** se um excluído tiver `minOccurs` ≠ 0 (assim nunca some uma tag obrigatória).

- [ ] **Step 1: Testes que falham** em `tests/nfe-grupos-core.test.js`:
  - `arvore IBSCBS: CST, cClassTrib, indDoacao e a escolha com gIBSCBS` — `arvore('IBSCBS').filhos.map(n=>n.tag)` começa com `['CST','cClassTrib','indDoacao']`; existe nó `gIBSCBS` com `escolha` e `min` 0; existe `gCredPresOper` com `escolha`; não existe nenhum tag de `EXCLUIR_RTC` em toda a árvore.
  - `arvore IBSCBS: gIBSCBS completo` — filhos de `gIBSCBS`: `['vBC','gIBSUF','gIBSMun','vIBS','gCBS','gTribRegular']`; `gIBSUF.filhos` = `['pIBSUF','gDif','gRed','vIBSUF']`; `gDif.filhos` = `['pDif','vDif']`; `gRed.filhos` = `['pRedAliq','pAliqEfet']`; `pIBSUF.tipo` casa `/^TDec_0302_04RTC/`, `vIBSUF.tipo` casa `/^TDec1302RTC/`.
  - `arvore IBSCBSTot: vBCIBSCBS, gIBS, gCBS` — filhos `['vBCIBSCBS','gIBS','gCBS']`; `gIBS.filhos` = `['gIBSUF','gIBSMun','vIBS','vCredPres','vCredPresCondSus']`.
  - `formatar RTC` — `formatar('TDec_0302_04RTC',0.9) === '0.9000'`; `formatar('TDec1302RTC',1250) === '12.50'`.
  - `arvore de nome desconhecido lança` — `assert.throws(()=>arvore('XYZ'), /XYZ/)`.
  - Ajustar o teste `arquivo gerado está em dia com o XSD do repositório` só se ele precisar ler o novo XSD (ele regenera e compara — deve continuar passando depois do Step 3).
- [ ] **Step 2: Rodar** `node --test tests/nfe-grupos-core.test.js` → FAIL (`arvore is not a function`).
- [ ] **Step 3: Implementar** no gerador: `textos()` também lê `servidor/schemas/nfe/DFeTiposBasicos_v1.00.xsd`; nova função `arvoreDo(tipo|elemento)` recursiva (sequence, choice com minOccurs 0/1 — cada ramo marcado com `escolha`, elementos com tipo complexo nomeado ou anônimo viram nó com `filhos`); exclusões com a verificação de minOccurs; `maxOccurs` > 1 continua lançando. Saída determinística (mesma ordem do XSD). Regenerar com `node tools/tabelas-fiscais/gerar-grupos.js`.
- [ ] **Step 4: Rodar** `npm test` → tudo PASS.
- [ ] **Step 5: Commit** `feat(nfe-2b): mapa do XSD com a árvore do IBSCBS e do IBSCBSTot`.

### Task 2: Bloco `ibscbs` no produto (modelo, migração, assinatura, validação)

**Files:**
- Modify: `js/produtos-fiscais-core.js`
- Test: `tests/produtos-fiscais-core.test.js`

**Interfaces:**
- Consumes: tabelas `cst_ibscbs`, `cclasstrib`, `ccredpres` (colunas do recon: `ind_gIBSCBS`, `ind_gRed`, `ind_gDif`, `ind_gIBSCBSMono`, `p_red_ibs`, `p_red_cbs`, `ind_nfe`, `ind_gTribRegular`, `ind_gCredPresOper`, `ind_doacao`, `ind_gIBSCredPres`, `ind_gCBSCredPres`, `ind_dec_pag`; indicador vazio = 0).
- Produces: `item.ibscbs = { cst, cclasstrib, p_ibs_uf, p_ibs_mun, p_cbs, p_dif_ibs_uf, p_dif_ibs_mun, p_dif_cbs, reg_cst, reg_cclasstrib, ind_doacao (bool), cred_pres: { cod, p_ibs, p_cbs, cond_sus (bool), dec_pag (bool) } }` (strings aparadas, booleanos só `=== true`).
- Produces: `ProdutosFiscaisCore.gruposIbs(cst, cclasstrib) -> { gIBSCBS, gRed, gDif, tribRegular, credPres, doacao ('0'|'1'|'2'), naoGerado (bool) }` a partir das tabelas carregadas — usada pela validação, pelo cálculo e pela tela (uma fonte só).
- Migração em `normalizarItem`: sem `ibscbs` objeto, monta de `ibscbs_cst`/`cclasstrib` planos; grava só o bloco.
- `tabelasDoItem` inclui `ccredpres` quando `cred_pres.cod` preenchido.

- [ ] **Step 1: Testes que falham:**
  - `ibscbs: migra campos planos e a assinatura antiga não muda` — item `{ibscbs_cst:'000', cclasstrib:'000001', ...}` normaliza para `ibscbs.cst==='000'`; `SIG_CST20`/`SIG_CSOSN101` continuam iguais.
  - `ibscbs: linha nova na assinatura só quando preenchida` — com `ibscbs.p_cbs='0'` a assinatura ganha `ibscbs.p_cbs=0`; com `''` não ganha.
  - `ibscbs: Regime Normal exige CST e cClassTrib` — regime `normal`, bloco vazio → código `campo_obrigatorio`, mensagem `IBS/CBS: informe o CST e o cClassTrib (obrigatórios no Regime Normal).`; regime `simples` vazio → nenhuma pendência de IBS/CBS.
  - `ibscbs: gDif exige os três percentuais` — CST 510/510001 sem `p_dif_cbs` → `campo_obrigatorio` com `IBS/CBS: informe o percentual do diferimento da CBS (pDif).`; o mesmo para IBS UF e Mun.
  - `ibscbs: campos de diferimento num CST sem gDif` — 000/000001 com `p_dif_cbs='10'` → `formato`, `IBS/CBS: o CST 000 não tem diferimento; apague o percentual do diferimento.`
  - `ibscbs: tributação regular` — 550/550001 sem `reg_cst` → `campo_obrigatorio`; `reg_cst='000', reg_cclasstrib='200030'` → `cst_cclasstrib_incompativel`; `reg_cst='620'` → `formato` (`IBS/CBS: o CST regular precisa ter o grupo gIBSCBS.`); 000/000001 com `reg_cst` preenchido → `formato` (código não tem tributação regular).
  - `ibscbs: crédito presumido` — 000/000003 sem `cred_pres.cod` → `campo_obrigatorio`; `cod='99'` → `codigo_inexistente`; `cod='05'` (só CBS) com `p_ibs` preenchido → `formato`; sem `p_cbs` → `campo_obrigatorio`; `cod='01'` (dec_pag 1) sem `dec_pag` → `campo_obrigatorio` com `IBS/CBS: marque a declaração do crédito presumido (xDecPag).`; data 2026-06-01 → `codigo_fora_de_vigencia`.
  - `ibscbs: doação` — 410/410003 (`ind_doacao` 1) passa sem marcar; 000/000003 (`ind_doacao` 0) com `ind_doacao:true` → `formato`.
  - `ibscbs: CST não gerado` — 620/620001 → `formato` com `o CST 620 do IBS/CBS ainda não é gerado no XML da NF-e; fale com o contador.`
  - `ibscbs: percentuais` — `p_cbs='101'` e `p_cbs='1,23456'` → `formato` (0 a 100, até 4 casas; vírgula aceita).
  - Atualizar os testes antigos de IBS/CBS (`IBS/CBS: ambos ou nenhum` passa a valer só fora do Regime Normal; mensagens de tabela ficam).
- [ ] **Step 2: Rodar** `node --test tests/produtos-fiscais-core.test.js` → FAIL.
- [ ] **Step 3: Implementar** `normalizarIbs`, `gruposIbs`, a validação dentro de `detalheProprio` (com o `regime`), `valorLegado` para as chaves legadas e `linhasNovas` para as novas. Códigos de tabela continuam em `CODIGOS_TABELA`.
- [ ] **Step 4: Rodar** `npm test` → PASS (ajustar só fixtures que usam os campos planos se algum quebrar — o modelo novo continua aceitando os planos via migração).
- [ ] **Step 5: Commit** `feat(nfe-2b): bloco ibscbs no produto fiscal`.

### Task 3: Cálculo do IBS/CBS no `nfe-calculo-core`

**Files:**
- Modify: `js/nfe-calculo-core.js`
- Test: `tests/nfe-calculo-core.test.js`

**Interfaces:**
- Consumes: `ProdutosFiscaisCore.gruposIbs`, tabelas `cclasstrib`/`ccredpres`, `valorOperacao(linha)`.
- Produces: `NfeCalculoCore.calcularIbsCbs({ linha, produto, aliq: {p_ibs_uf, p_ibs_mun, p_cbs}, data }) -> { cst, cclasstrib, indDoacao?, grupo: null | { vBC, uf: {p, dif?:{p,v}, red?:{pRed,pEfet}, v}, mun: {...}, vIBS, cbs: {...}, regular?: {cst, cclasstrib, pUF, vUF, pMun, vMun, pCBS, vCBS} }, credPres?: { cod, vBC, xDecPag?, ibs?: {p, v, condSus}, cbs?: {...} }, somas: { vBCIBSCBS, vIBSUF, vIBSMun, vIBS, vCBS, vDifUF, vDifMun, vDifCBS, vCredPresIBS, vCredPresCondSusIBS, vCredPresCBS, vCredPresCondSusCBS }, erros: [{codigo,campo,mensagem}] }` (valores em **centavos** inteiros, como na 2a; percentuais com 4 casas. A tabela abaixo está em reais para leitura; os testes conferem em centavos).
- `calcularItem` recebe `aliqIbs` e `data` e devolve `ibscbs` (o resultado acima); `totais(linhas)` devolve também `ibscbs` com as somas.
- Alíquota: do produto se o campo estiver preenchido (inclusive 0), senão da empresa.

Números conferidos à mão (operação 1000,00; empresa pIBSUF 0,1, pIBSMun 0, pCBS 0,9):

| Caso | Esperado |
|---|---|
| 000/000001 | vBC 1000.00; UF p 0.1000 v 1.00; Mun 0.0000/0.00; vIBS 1.00; CBS 0.9000/9.00 |
| 200/200030 (pRed 60/60) | UF pRed 60.0000, pEfet 0.0400, v 0.40; Mun pEfet 0.0000 v 0.00; CBS pEfet 0.3600 v 3.60; vIBS 0.40 |
| 510/510001, pDif 50 nos três | UF v 0.50 com dif {p 50.0000, v 0.50}; CBS v 4.50 dif v 4.50; vIBS 0.50; somas vDifUF 0.50, vDifCBS 4.50 |
| 515/515001 (pRed 60), pDif 50 | UF pEfet 0.0400, dif v 0.20, v 0.20; CBS pEfet 0.3600, dif v 1.80, v 1.80 |
| 550/550001 com produto p 0/0/0, regular 000/000001 | grupo UF/Mun/CBS 0.00; regular pUF 0.1000 vUF 1.00, pMun 0.0000 vMun 0.00, pCBS 0.9000 vCBS 9.00 |
| 000/000003 + crédito `01`, p_ibs 1, p_cbs 2, data 2027-01-02 | credPres vBC 1000.00, ibs v 10.00, cbs v 20.00, xDecPag preenchido; com `cond_sus` → somas vCredPresCondSusIBS 10.00 e vCredPresIBS 0.00 |
| 410/410001 | grupo null; somas zeradas; sem erro |
| Totais 000/000001 + 200/200030 | vBCIBSCBS 2000.00, vIBSUF 1.40, vIBS 1.40, vCBS 12.60 |

- [ ] **Step 1: Testes que falham** — um teste por linha da tabela (nomes `ibscbs: <caso>`), mais `ibscbs: alíquota 0 do produto vale` (produto `p_cbs:'0'` → vCBS 0.00) e `ibscbs: erro do produto vira erro do cálculo` (510 sem pDif → `erros` com a mesma mensagem da Task 2).
- [ ] **Step 2: Rodar** `node --test tests/nfe-calculo-core.test.js` → FAIL.
- [ ] **Step 3: Implementar.** `xDecPag` = o único valor do enum do nó `xDecPag` na árvore (Task 1). `vIBS = vIBSUF + vIBSMun` depois do diferimento.
- [ ] **Step 4: Rodar** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-2b): cálculo do IBS/CBS por item e somas`.

### Task 4: XML do IBSCBS e do IBSCBSTot pela árvore

**Files:**
- Modify: `js/nfe-xml-impostos-core.js`, `js/nfe-xml-core.js`
- Test: `tests/nfe-xml-impostos-core.test.js`, `tests/nfe-xml-core.test.js`

**Interfaces:**
- Consumes: `NfeGruposCore.arvore`, `formatar`; resultado de `calcularIbsCbs`/`totais`.
- Produces: `NfeXmlImpostosCore.arvoreXml(no, valores) -> string` (genérico: emite folha se o valor existe; emite nó com filhos se algum descendente saiu; obrigatórios dentro de nó emitido faltando → `Error` com o caminho), `ibsCbsXml(calc) -> {xml, erros}`, `ibsCbsTotXml(tot) -> {xml}`.
- `nfe-xml-core`: remove `ibsCbsItem`, `IBS_COM_GRUPO`, `IBS_SEM_GRUPO` e os zeros fixos; só CRT 3 emite (como hoje); `conferirTotais` ganha a conferência `IBSCBSTot` × soma dos `det` (vBCIBSCBS, vIBSUF, vIBSMun, vIBS, vCBS, vDif, vCredPres, vCredPresCondSus).

- [ ] **Step 1: Testes que falham** — cada caso da tabela da Task 3 numa nota de 1 item que **passa no XSD oficial**, com as tags conferidas (`pRedAliq`, `pAliqEfet`, `gDif`, `gTribRegular`, `gCredPresOper` com `xDecPag`, `vCredPresCondSus`, `indDoacao` para 410/410003); `IBSCBSTot` da nota de 2 itens com os totais da Task 3; o teste antigo `pedido Regime Normal (CST 00 + IBS/CBS)` continua com os mesmos valores; o teste do CST 200 (`Regime Normal exige ...`) passa a esperar XML válido com gRed; CST 620 → erro "ainda não é gerado"; guarda: totais adulterados → erro de conferência.
- [ ] **Step 2: Rodar** `node --test tests/nfe-xml-impostos-core.test.js tests/nfe-xml-core.test.js` → FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-2b): XML do IBSCBS e IBSCBSTot pelo mapa do XSD`.

### Task 5: Nota do pedido usa o cálculo novo

**Files:**
- Modify: `js/nota-pedido-core.js`, `js/nota-pedido.js`
- Test: `tests/nota-pedido-core.test.js`, e2e afetados (`tests/e2e/nfe-envio.spec.js`, `nota-do-pedido.spec.js`, `nota-st-difal.spec.js`, `tests/tabelas-fiscais-teste.js` se fixtures precisarem)

**Interfaces:**
- `montar` passa `aliqIbs` (de `empresa.nfe.trib`) e a data da nota ao `calcularItem`; erros do IBS/CBS entram como os do ICMS (`Produto fiscal "<nome>": ...`), só no Regime Normal.
- `resumoDe` ganha `ibs` e `cbs` (vIBS, vCBS); `#np-totais` mostra "IBS" e "CBS" quando > 0.

- [ ] **Step 1: Testes que falham** — `montar` com 000/000001 dá `tributos.ibs 1.00`, `cbs 9.00`; Simples com IBS preenchido: nada de IBS e nenhum erro; 510 sem pDif no Normal → erro na emissão com o nome do produto.
- [ ] **Step 2–4:** rodar FAIL → implementar → `npm test` PASS; e2e: servidor próprio (porta livre), specs `nfe nota produtos-fiscais seletor-fiscal danfe` verdes; parar só o próprio servidor.
- [ ] **Step 5: Commit** `feat(nfe-2b): nota do pedido com IBS/CBS calculado`.

### Task 6: Tela do produto — seção IBS/CBS completa

**Files:**
- Modify: `js/produtos-fiscais.js` (e `css/style.css` só se precisar)
- Test: novo `tests/e2e/produtos-fiscais-ibs.spec.js`; ajustar `tests/e2e/produtos-fiscais.spec.js:328` se o texto mudar

**Interfaces:**
- Consumes: `gruposIbs`, tabelas. Seção "IBS/CBS (Reforma Tributária)" com `pf-ibs-cst` e `pf-cclasstrib` (ids mantidos) e, conforme `gruposIbs`, blocos `<details class="pf-det">` (começam fechados): "Alíquotas próprias do produto" (`pf-ibs-p-uf`, `pf-ibs-p-mun`, `pf-ibs-p-cbs`, dica "vazio usa a alíquota da empresa"), "Redução (tabela oficial)" (só leitura: mostra pRedIBS/pRedCBS do cClassTrib), "Diferimento" (`pf-ibs-dif-uf`, `pf-ibs-dif-mun`, `pf-ibs-dif-cbs`), "Tributação regular" (`pf-ibs-reg-cst`, `pf-ibs-reg-cclasstrib` — seletores das tabelas oficiais), "Crédito presumido" (`pf-ibs-cp-cod` seletor de `ccredpres` com `ind_nfe` 1, `pf-ibs-cp-ibs`, `pf-ibs-cp-cbs`, `pf-ibs-cp-sus`, `pf-ibs-cp-dec` com o texto do xDecPag), "Doação" (`pf-ibs-doacao`, só quando `ind_doacao` 2; quando 1 mostra "sai sempre").
- No Simples/MEI, aviso fixo `pf-ibs-aviso-sn`: "No Simples Nacional e no MEI o IBS/CBS ainda não sai na nota. Os campos podem ficar preenchidos para quando sair."
- Trocar CST/cClassTrib remonta a seção (mesmo gatilho de hoje) e `lerForm` limpa o que o novo grupo não tem.

- [ ] **Step 1: e2e que falha** — `ibs: 510 mostra diferimento e pede os três percentuais`; `ibs: 200030 mostra a redução 60% da tabela`; `ibs: 550001 pede a tributação regular`; `ibs: trocar CST de 510 para 000 apaga o diferimento da assinatura`; `ibs: Simples mostra o aviso`; `ibs: alíquota própria 0 fica gravada`.
- [ ] **Step 2–4:** FAIL → implementar → e2e verde (servidor próprio) + `npm test` PASS.
- [ ] **Step 5: Commit** `feat(nfe-2b): tela do IBS/CBS no produto fiscal`.

### Task 7: Documentação, pendências e cache-bust

**Files:**
- Modify: `FUNCIONALIDADES_SCTECH.txt`, `docs/superpowers/pendencias-gerais.md`, todos os `*.html` da raiz, `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`

- [ ] **Step 1:** FUNCIONALIDADES: entrada "Produto fiscal da parte 2b da NF-e (IBS/CBS)" com o que existe de fato.
- [ ] **Step 2:** pendencias-gerais.md, seção "NF-e completa, parte 2b": monofásico (620), gRedBC (222), DANFE sem IBS/CBS, tpRegimeIBSCBS, gTribSN, colunas não importadas do cCredPres (alíquotas de texto, pRedTransicaoIBS, nota referenciada) e "Conferir com o contador": decisões 19, 21, 22, 23, 24.
- [ ] **Step 3:** cache-bust `20261251a` → `20261252a` em todos os lugares (inclusive asserções); `grep` sem `20261251a` fora de `docs/` e `.superpowers/`.
- [ ] **Step 4:** `npm test` PASS; e2e completo verde (exceto os flaky conhecidos, re-rodados sozinhos).
- [ ] **Step 5: Commit** `docs: NF-e parte 2b (funcionalidades, pendências e cache-bust)`.
