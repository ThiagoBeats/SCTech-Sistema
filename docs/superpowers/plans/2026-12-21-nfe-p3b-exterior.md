# NF-e parte 3b — exterior (destinatário estrangeiro e exportação) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Emitir NF-e de exportação para destinatário estrangeiro: cadastro do cliente com país e documento no exterior, modo "Exterior" no destinatário da nota, `idDest` 3 derivado, bloco de ICMS do exterior no produto fiscal, grupo `exporta`, `detExport` por item, DANFE e devolução de nota de exportação.

**Architecture:** O `NotaOperacaoCore` (3a) ganha o modelo (`op.exterior`, `op.exporta`), as validações do destinatário no exterior, do `exporta`, do `detExport` e do CFOP com `idDest` 3. `NfeCalculoCore.operacao` é o único lugar que deriva `idDest` 3 (UF "EX"); `escolherBloco` ganha o bloco `icms_exterior` do produto fiscal. `NotaPedidoCore.montar` e `NfeXmlCore.montar` chamam as mesmas funções puras; o XML emite `idEstrangeiro`, `cPais`/`xPais`, `detExport` e `exporta` na ordem do XSD (sem dados de exterior, o XML é o de hoje). A tela (clientes, nota, produtos fiscais) só lê e escreve campos; nada é calculado nela.

**Tech Stack:** JS puro (UMD), `node --test`, Playwright (harness fora do repo), validação XSD com `xmllint-wasm` vendorizado (`tests/nfe-xsd-ajuda.js`).

**Spec:** `docs/superpowers/specs/2026-12-21-nfe-p3b-exterior-design.md` (mensagens exatas e "Decisões do desenvolvedor" 1–12; se este plano divergir, vale o spec). Branch `feat/nfe-p3b-exterior`, empilhada no PR #73 (3a): os arquivos da 3a (`js/nota-operacao-core.js`, `js/nota-pedido.js`, ...) já existem aqui.

## Global Constraints

- O contador configura; nada é presumido. Nenhum CFOP, CST, país, UF de saída, `nRE` ou alíquota escolhido pelo sistema. `idDest` 3 só nasce em `NfeCalculoCore.operacao` (via `NotaOperacaoCore.paraCalculo`), da UF "EX" do destinatário; nunca na tela.
- Importação (DI/adi, `II`, `nFCI`, CFOP 3xxx com `tpNF` 0 e `finNFe` 1) está **fora**. Única exceção: devolução (`tpNF` 0, `finNFe` 4) de nota de exportação com CFOP 3xxx.
- Tudo que existe hoje continua igual: sem dados de exterior, `NfeXmlCore.montar` produz exatamente o XML de hoje e o `tomador` de `FiscalCore.dadosNotaDoPedido` não muda (os testes atuais não mudam, salvo onde o plano disser). Tentativa sem `det_export` e produto sem `icms_exterior` = como hoje.
- IPI, PIS e COFINS ficam como no modelo atual (um só bloco por produto); só o ICMS ganha bloco por operação. IBS/CBS em `idDest` 3 usa o `ibscbs` do produto.
- Testes nunca acessam a rede nem a SEFAZ (e2e usa a SEFAZ falsa já usada por `nfe-envio.spec.js`). Todo XML de teste passa no XSD oficial (`tests/nfe-xsd-ajuda.js`). Países nos testes vêm da tabela `paises` real (um vigente diferente de 1058; um com `fim` para o vencido); nenhum código é escrito à mão no teste a não ser o `1058` do Brasil.
- Nenhuma tabela gerada é editada à mão; nenhuma tabela nova nesta parte.
- Mensagens em português simples, exatamente as do spec.
- Edição de arquivos em utf8 preservando CRLF (conferir o fim de linha de cada arquivo antes); nunca `sed -i`. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Cache-bust atual `?v=20261254a` → próximo `20261255a` (só na Task 7). Scripts novos entram nos `.html` com o valor atual.
- e2e: não rodar a suíte inteira a cada task; só as specs citadas. Subir servidor próprio em porta livre e parar só o que você subiu.

## Review Focus

- XML sem exterior idêntico byte a byte nos três casos: venda interna, interestadual e contingência (a 3a só pinou o interno), e `tomador` igual sem os campos novos.
- `idEstrangeiro` de 11 ou 14 caracteres no DANFE não pode ganhar máscara de CPF/CNPJ.
- Desligar o modo "Exterior" (ou trocar o destinatário para o Brasil) não pode deixar país, `idEstrangeiro` ou `exporta` vazarem para o XML; `exporta` preenchido com destinatário no Brasil dá erro, não some em silêncio.
- Produto sem `icms_exterior`: uma mensagem por produto (não por item); persiana com `usa_produto` usa o bloco do produto-alvo; produto que só tem o bloco interno nunca cai nele em `idDest` 3.
- CFOP 7xxx com destinatário no Brasil e CFOP 5xxx com destinatário no exterior dão erro; devolução de exportação aceita 3xxx e recusa 7xxx; `detExport` 500 vale e 501 não, `qExport` com 5 casas ou 12 inteiros dá erro, e a chave de modelo 65 dá erro.

---

### Task 1: `NotaOperacaoCore` e `idDest` 3

**Files:**
- Modify: `js/nota-operacao-core.js` (`normalizar`, `padraoDeOrigem`, `validar`, `validarCfop`, constantes, novas funções), `js/nfe-calculo-core.js` (`operacao`)
- Test: `tests/nota-operacao-core.test.js`, `tests/nfe-calculo-core.test.js`

**Interfaces:**
- Constantes exportadas: `UF_EXTERIOR = 'EX'`, `MUN_EXTERIOR = '9999999'`, `PAIS_BRASIL = '1058'`, `MAX_DET_EXPORT = 500`.
- `normalizar(op)` devolve também `exterior: { cPais, idEstrangeiro }` e `exporta: { UFSaidaPais, xLocExporta, xLocDespacho }` (strings aparadas; `idEstrangeiro` só aparado). `padraoDeOrigem(empresa, finNFe, original)` copia `original.dest.cPais`/`original.dest.idEstrangeiro` para `op.exterior`.
- `validar(op, ctx)`: `ctx.exterior` (boolean) troca as regras do `indIEDest` por `Destinatário no exterior: o indicador da IE é "9 — Não contribuinte".` (quando ≠ 9) e `Destinatário no exterior: não tem inscrição estadual; deixe a IE em branco.` (IE preenchida). Sem `ctx.exterior`, igual a hoje.
- `validarExterior(op, { ufDest, data (AAAA-MM-DD), tabelas? }) -> [mensagem]`: com `ufDest === 'EX'` as mensagens do spec ("Destinatário no exterior"); com outra UF e `op.exterior` preenchido, `Destinatário: país e documento no exterior só valem com o destinatário no exterior.`; sem nada, `[]`. Ordem: país (escolha, existe, vigência, Brasil), `idEstrangeiro`.
- `validarExporta(op, { idDest, ufs? }) -> [mensagem]` (o `tpNF` vem do `op`).
- `normalizarDetExport(lista) -> [{ nDraw, nRE, chNFe, qExport }]` (texto aparado, `nRE`/`chNFe` só dígitos/maiúsculas), `qExportXml(texto) -> '' | 'N.NNNN'` (aceita vírgula; vazio se inválido, sem usar ponto flutuante), `validarDetExport(lista, { item (nItem) }) -> [mensagem]`.
- `validarCfop({ ..., idDest })`: regras de `idDest` 3 do spec; a mensagem "ainda não é gerado pelo sistema" some.
- `NfeCalculoCore.operacao({ ufEmit, ufDest, ie, ... })`: `ufDest === 'EX'` → `idDest '3'` e `indIEDest '9'` (a IE é ignorada aqui; quem acusa IE preenchida é `validar`); `exigeDifal` continua só com `idDest` '2'.

- [ ] **Step 1: Testes que falham** em `tests/nota-operacao-core.test.js` (tabelas `paises`, `cfop`, `uf` lidas dos arquivos gerados; país vigente = primeiro de `paises` sem `fim` e diferente de `1058`; vencido = primeiro com `fim`):
  - `normalizar: exterior e exporta sempre objetos` — `normalizar({})` → `exterior {cPais:'',idEstrangeiro:''}`, `exporta {UFSaidaPais:'',xLocExporta:'',xLocDespacho:''}`; lixo (número, array) vira vazio.
  - `padraoDeOrigem: copia país e idEstrangeiro` — original com `dest:{cPais:<vigente>, idEstrangeiro:'AB12345'}` → `op.exterior` igual.
  - `exterior: casos` (`validarExterior` com `ufDest 'EX'`, data `2026-12-21`): `cPais ''` → `Destinatário no exterior: escolha o país.`; `'9999'` (conferir que não existe) → `Destinatário no exterior: o país 9999 não existe na tabela oficial.`; vencido → `Destinatário no exterior: o país <c> — <descrição> deixou de valer em <dd/mm/aaaa>.`; tabela montada na memória com `inicio '2027-01-01'` → `... só vale a partir de 01/01/2027.`; `'1058'` → `Destinatário no exterior: o país não pode ser o Brasil; para destinatário no Brasil desligue "Destinatário no exterior".`; `idEstrangeiro 'AB 123'` e `'1234'` e 21 caracteres → `Destinatário no exterior: o documento no exterior (idEstrangeiro) deve ter de 5 a 20 caracteres, sem espaços.`; `'AB12345'` e `''` valem; país vigente + `idEstrangeiro` válido → `[]`.
  - `exterior: UF do Brasil com dados do exterior` — `ufDest 'SP'` com `cPais` preenchido → `Destinatário: país e documento no exterior só valem com o destinatário no exterior.`; `ufDest 'SP'` sem nada → `[]`.
  - `validar: exterior força indIEDest 9` — `ctx {ie:'', exterior:true}` com `indIEDest '2'` → `Destinatário no exterior: o indicador da IE é "9 — Não contribuinte".`; com `'9'` sem erro de IE; `ie '123'` → `Destinatário no exterior: não tem inscrição estadual; deixe a IE em branco.`; sem `exterior` a regra da 3a de `indIEDest` 2/9 com IE vazia segue valendo.
  - `exporta: casos` — tudo vazio com `idDest '3'` → `[]`; só `xLocDespacho` → `Exportação: informe a UF de saída do País.` e `Exportação: informe o local de exportação (1 a 60 caracteres).`; `UFSaidaPais 'EX'` → `Exportação: a UF de saída do País deve ser uma das 27 UFs (não vale EX).`; `xLocDespacho` de 61 letras → `Exportação: o local de despacho pode ter até 60 caracteres.`; preenchido com `idDest '1'` ou com `tpNF '0'` → `Exportação: o local de exportação só se informa em nota de saída para o exterior.`; `UFSaidaPais 'SP'` + local `Santos` com `idDest '3'`, `tpNF '1'` → `[]`.
  - `detExport: casos` (`item 2`): lista vazia → `[]`; só `nDraw` de 20 → `[]`, de 21 → `Item 2, exportação 1: o ato concessório de drawback (nDraw) pode ter de 1 a 20 caracteres.`; `exportInd` completo (`nRE '123456789012'`, `chNFe` = a chave de apoio da 3a `35261211222333000181550010000001231123456780`, `qExport '1,5'`) → `[]` e `qExportXml('1,5')` = `'1.5000'`; só `nRE` → `Item 2, exportação 1: informe o registro de exportação (nRE), a chave de acesso e a quantidade exportada juntos, ou deixe os três em branco.`; `nRE '1234567890123'` → `... o registro de exportação (nRE) deve ter de 1 a 12 dígitos.`; chave com DV errado → `... o dígito verificador da chave está errado.`; chave de modelo 65 → `... o modelo da chave é 65; aqui vale 55.`; `qExport '0'`, `'1,23456'` e `'123456789012'` → `... a quantidade exportada (qExport) deve ser maior que zero, com até 11 inteiros e 4 casas decimais.`; 500 registros válidos → `[]`, 501 → `Item 2: no máximo 500 registros de exportação.`
  - `cfop: idDest 3` (um 7xxx, um 3xxx, um 5xxx e um 6xxx lidos da tabela): saída 7xxx → `''`; saída 5xxx → `Item 1: operação com o exterior (saída) pede CFOP começando com 7; o CFOP <c> não é de exportação.`; devolução (`tpNF '0'`) 3xxx → `''`; devolução 7xxx → `Item 1: devolução de operação com o exterior pede CFOP começando com 3; o CFOP <c> não é de importação.`; `idDest '1'` e `'2'` com 7xxx → `Item 1: o CFOP <c> é de operação com o exterior, mas o destinatário está no Brasil.` (e com 3xxx); `idDest ''` com saída 7xxx → `''`; a mensagem antiga "ainda não é gerado" não aparece mais (atualizar os testes da 3a que a esperavam).
  - `tests/nfe-calculo-core.test.js`: `operacao: UF EX é idDest 3` — `operacao({ufEmit:'SP', ufDest:'EX', ie:''})` → `{idDest:'3', indFinal:'1', indIEDest:'9', tpNF:'1'}`; com `ie:'123'` e `indIEDest:'1'` ainda `indIEDest '9'`; `exigeDifal` false; `operacao` com UFs do Brasil igual a hoje (as asserções existentes continuam).
- [ ] **Step 2: Rodar** `node --test tests/nota-operacao-core.test.js tests/nfe-calculo-core.test.js` → FAIL.
- [ ] **Step 3: Implementar.** Nome/vigência de país por `codigos`-style helper reaproveitando `itensDe('paises', ctx)` e `dataBR` já existentes; `idEstrangeiro` válido = `/^[!-\u00ff]{5,20}$/`; `qExportXml` por manipulação de texto (`^\d{1,11}([.,]\d{1,4})?$`, maior que zero, completa as 4 casas); chave via `chaveValida(chave, { modelos:['55'] })` com os textos do spec por `motivo`.
- [ ] **Step 4: Rodar** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-3b): núcleo da operação com exterior (destinatário, exporta, detExport, CFOP) e idDest 3`.

### Task 2: Produto fiscal — bloco "ICMS para o exterior"

**Files:**
- Modify: `js/produtos-fiscais-core.js` (`normalizarItem` l.~168, `blocosDoItem` l.~226, `linhasNovas` l.~671), `js/nfe-calculo-core.js` (`escolherBloco`, `calcularItem`), `js/produtos-fiscais.js` (`blocoDe` l.163, detalhe l.~363, leitura l.~556 e limpeza do DIFAL l.~447)
- Test: `tests/produtos-fiscais-core.test.js`, `tests/nfe-calculo-core.test.js`, `tests/e2e/produtos-fiscais-exterior.spec.js` (novo)

**Interfaces:**
- Produto normalizado ganha `icms_exterior` (`normalizarBloco`; os campos de DIFAL `p_icms_uf_dest`, `p_fcp_uf_dest`, `p_icms_inter`, `difal_base` são sempre limpos). `blocosDoItem(i)` acrescenta `{ secao: 'ICMS para o exterior', campo: 'icms_exterior', b, interno: false }` quando `blocoUsado`. A assinatura (`linhasNovas`) acrescenta `bloco('icms_exterior', ...)` depois do interestadual: **só entra quando preenchido** (produto conferido sem o bloco não perde a conferência).
- `NfeCalculoCore.escolherBloco(produto, op, ufDest)`: `op.idDest === '3'` → `{ bloco: p.icms_exterior, origem: 'exterior' }` se `tem(bloco)`, senão `{ bloco: null, origem: 'exterior_ausente' }`. Constante exportada `MSG_SEM_BLOCO_EXTERIOR` = `ICMS: esta é uma operação com o exterior e o produto não tem o bloco "ICMS para o exterior"; configure em Produtos fiscais.`
- `calcularItem`: com `origem 'exterior_ausente'`, devolve o resultado com o erro `{ codigo: 'bloco_exterior', campo: 'icms_exterior', mensagem: MSG_SEM_BLOCO_EXTERIOR }` logo depois do IPI, sem calcular ICMS/PIS/COFINS/DIFAL.
- Sem mensagem de DIFAL: a normalização limpa esses campos, então o bloco do exterior nunca os carrega.

- [ ] **Step 1: Testes que falham:**
  - core: `icms_exterior: item novo tem bloco vazio e não usado`; `icms_exterior: DIFAL é limpo na normalização` (bloco com `p_icms_inter '12'` → `''`); `blocosDoItem: exterior só quando preenchido` (item sem o bloco → 1 bloco; com `cod` → 2, o segundo `secao 'ICMS para o exterior'`, `interno false`); `assinatura: sem icms_exterior é igual a antes` (a assinatura de um item conferido existente não muda; com o bloco preenchido muda); `situacao: bloco do exterior inválido bloqueia` (CST inexistente no bloco exterior → pendência com `campo` `icms_exterior.cod`); `tabelasDoItem: bloco do exterior com CST pede a tabela do regime`.
  - calculo: `escolherBloco: idDest 3 usa icms_exterior` (produto com `icms` e `icms_exterior` diferentes → o do exterior, `origem 'exterior'`); `escolherBloco: idDest 3 sem bloco não cai no interno` (`bloco null`, `origem 'exterior_ausente'`); `calcularItem: idDest 3 sem bloco dá a mensagem` (erros = `[MSG_SEM_BLOCO_EXTERIOR]` exatamente uma vez; `icms` null); `calcularItem: idDest 3 calcula pelo bloco do exterior` (CST/CSOSN de um grupo sem base, ex. o de não tributado que a tabela do regime tiver; valores só do bloco, nunca do `icms`; sem `ufdest`); `calcularItem: idDest 1 e 2 ignoram icms_exterior` (resultado igual ao de hoje).
  - e2e `produtos-fiscais-exterior.spec.js`: `produto fiscal: bloco do exterior abre vazio e sem DIFAL` (`#pf-det-exterior` presente, `#pf-exterior-cod` vazio, sem `#pf-exterior-p_icms_inter`); `produto fiscal: grava e relê o bloco do exterior` (escolher CST no `pf-exterior-cod`, salvar, reabrir: valor igual, `#pf-det-exterior` aberto); `produto fiscal: conferido antes continua conferido` (produto conferido sem o bloco segue "✔ Conferido").
- [ ] **Step 2: Rodar** `node --test tests/produtos-fiscais-core.test.js tests/nfe-calculo-core.test.js` → FAIL.
- [ ] **Step 3: Implementar** o núcleo e o cálculo (espelhando `icms_inter`: onde ele aparece em `produtos-fiscais-core.js`, o exterior também aparece, menos o DIFAL). Na tela, `htmlBloco('exterior', i.icms_exterior, tab, { rotulo: rotCod + ' para o exterior', vazio: 'Vazio: operações com o exterior ficam bloqueadas até este bloco ser configurado.' })` (sem `difal: true`), `lerBloco('exterior', base.icms_exterior, tab)`, e a limpeza do DIFAL (`!grupo || pref === 'icms'`) passa a valer também para `exterior`.
- [ ] **Step 4: Rodar** `npm test` → PASS; e2e (comandos na Task 5): `produtos-fiscais-exterior produtos-fiscais produtos-fiscais-icms` verdes.
- [ ] **Step 5: Commit** `feat(nfe-3b): bloco de ICMS para o exterior no produto fiscal`.

### Task 3: Nota do pedido — destinatário no exterior, `detExport` por linha e devolução

**Files:**
- Modify: `js/nota-pedido-core.js` (`montar`, `destinoDe`, `devolucao`), `js/fiscal-core.js` (`dadosNotaDoPedido`), `js/endereco-core.js` (`validarExterior`), `js/nfe-envio-core.js` (`iniciar`)
- Test: `tests/nota-pedido-core.test.js`, `tests/fiscal-core.test.js`, `tests/endereco-core.test.js`, `tests/nfe-envio-core.test.js`

**Interfaces:**
- Consumes: Task 1 (`NotaOperacaoCore.validarExterior/validarExporta/validarDetExport/normalizarDetExport`, constantes, `idDest` 3 de `paraCalculo`), Task 2 (`escolherBloco` e o erro do bloco ausente).
- `NotaPedidoCore.montar({ ..., detExport?: { [chaveDaLinha]: [...] } })`: com `destinatario.uf === 'EX'` não pede CPF/CNPJ, CEP, UF de 27 nem IBGE (pede nome, rua, número, bairro, cidade, com as mensagens de hoje); chama `validarExterior`, `validarExporta` (com o `idDest` do cálculo) e `validarDetExport` por linha (`nItem`); `opCalc` aceita `EX` (não força `idDest` 1). `linhas[i].detExport` = `normalizarDetExport(detExport[chave])`, **só existe quando a lista não é vazia** (o retorno de hoje não ganha chave nova). Erros do núcleo entram em `erros`; produto sem bloco do exterior entra como `Produto fiscal "<nome>": <MSG_SEM_BLOCO_EXTERIOR>` **uma vez por produto**. `indIEDest` da operação em exterior é o 9 do cálculo.
- `FiscalCore.dadosNotaDoPedido`: `tomador.pais` e `tomador.id_estrangeiro` só quando o cliente tem (`c.pais`, `c.id_estrangeiro` não vazios).
- `EnderecoCore.validarExterior({ pais, id_estrangeiro }, { tabelas? }) -> [mensagem]` (mensagens "Cadastro do cliente" do spec).
- `NotaPedidoCore.destinoDe(xml)` devolve também `cPais`, `xPais`, `idEstrangeiro` (vazios sem exterior) e, em `dest` de estrangeiro, `doc ''`, `uf 'EX'`, `ibge '9999999'`. `devolucao()` repassa isso em `destinatario`.
- `NfeEnvioCore.iniciar(ped, dados)`: `dados.detExport` (objeto não vazio) vira `t.det_export` (cópia profunda); também no reenvio da mesma chave (como `operacao`).

- [ ] **Step 1: Testes que falham:**
  - `nota-pedido-core.test.js` (usar `gerar`-style de fixtures dos testes existentes; país vigente da tabela): `montar: destinatário no exterior não pede CPF, CEP nem IBGE` (`uf 'EX'`, sem `doc`/`cep`/`ibge`, `operacao.exterior.cPais` vigente → sem erros de destinatário; `operacao` do retorno com `idDest '3'`, `indIEDest '9'`); `montar: exterior sem país` → `Destinatário no exterior: escolha o país.` (e nenhuma mensagem de CPF/CEP/IBGE); `montar: país Brasil` → mensagem do Brasil; `montar: exterior continua exigindo rua, número, bairro e cidade` (4 mensagens `Destinatário: informe ...`); `montar: UF EX sem produto com bloco` → `Produto fiscal "<nome>": ICMS: esta é uma operação com o exterior e o produto não tem o bloco "ICMS para o exterior"; configure em Produtos fiscais.` exatamente uma vez com dois itens do mesmo produto; `montar: persiana com usa_produto usa o bloco do alvo` (alvo com `icms_exterior` → sem erro); `montar: exterior com bloco calcula pelo bloco do exterior` (`linhas[0].calculo.origemBloco 'exterior'`); `montar: CFOP 7xxx com exterior` → sem erro de CFOP; CFOP 5xxx → `Item 1: operação com o exterior (saída) pede CFOP começando com 7; o CFOP <c> não é de exportação.`; `montar: detExport por chave vai para a linha` (`linhas[0].detExport` normalizado) e erro de `detExport` com `nItem`; `montar: exporta com destinatário no Brasil` → `Exportação: o local de exportação só se informa em nota de saída para o exterior.`; `montar: sem exterior é igual a hoje` (o `deepStrictEqual` de um caso existente continua valendo, sem chave nova em `linhas[i]`).
  - `destinoDe: nota de exportação` — XML de dest com `idEstrangeiro`, `enderDest` com `cPais`/`xPais` → `{ doc:'', idEstrangeiro:'AB12345', cPais, xPais, uf:'EX', ibge:'9999999' }`; nota brasileira → campos de exterior `''`; `devolucao: dest da exportação aparece em destinatario`.
  - `fiscal-core.test.js`: `tomador: cliente com país e documento no exterior` (`pais`, `id_estrangeiro` no tomador); `tomador: cliente sem os campos novos fica igual` (`deepStrictEqual` do tomador de hoje, sem chaves novas).
  - `endereco-core.test.js`: `validarExterior: país Brasil, inexistente, documento curto/longo/com espaço, documento sem país, tudo vazio` (cada uma das 4 mensagens do spec; `[]` para vazio e para país vigente + `AB12345`).
  - `nfe-envio-core.test.js`: `iniciar grava det_export` (e no reenvio da mesma chave grava o novo); `iniciar sem detExport não cria o campo`.
- [ ] **Step 2: Rodar** `node --test tests/nota-pedido-core.test.js tests/fiscal-core.test.js tests/endereco-core.test.js tests/nfe-envio-core.test.js` → FAIL.
- [ ] **Step 3: Implementar.** A validação do destinatário no exterior fica só em `NotaOperacaoCore`; o `montar` chama e não duplica regras. `destinoDe` lê `idEstrangeiro` antes de `CNPJ`/`CPF` só quando os dois faltam.
- [ ] **Step 4: Rodar** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-3b): nota do pedido com destinatário no exterior, detExport por linha e devolução de exportação`.

### Task 4: XML e DANFE

**Files:**
- Modify: `js/nfe-xml-core.js` (`montar`: `endereco`, `destXml`, `ide`, fim de `infNFe`), `js/nfe-xml-impostos-core.js` (`prodXml`), `js/danfe-core.js` (`lerNfeProc`, `blocoDestTotal`, `adicionalDe`), `tests/nfe-xsd-ajuda.js` (`gerar` repassa `extra.operacao` e `extra.detExport` ao `N.montar`)
- Test: `tests/nfe-xml-core.test.js`, `tests/nfe-xml-impostos-core.test.js`, `tests/danfe-core.test.js`

**Interfaces:**
- Consumes: Task 1 e 3 (`op.exterior`, `op.exporta`, `linhas[i].detExport`, `validarExterior`, `validarExporta`, `validarDetExport`, `qExportXml`).
- `NfeXmlCore.montar`: com UF do destinatário `EX`, `dest` = `idEstrangeiro` (sempre emitido, mesmo vazio), `xNome`, `enderDest` com `cMun` 9999999, `UF` EX, **sem** `CEP`, `cPais` (de `op.exterior.cPais`), `xPais` (descrição da tabela `paises`), `indIEDest` 9, sem `IE`. Erros de `validarExterior`/`validarExporta`/`validarDetExport` entram em `erros` (a mesma lista do núcleo). `exporta` (só com algum campo) depois de `infAdic`, ordem `UFSaidaPais`, `xLocExporta`, `xLocDespacho`.
- `prodXml(l, p, calculo, crt)`: `l.detExport` (lista normalizada) → `<detExport>` repetido depois de `cAtivSN`: `nDraw`? e, se `exportInd` completo, `<exportInd><nRE/><chNFe/><qExport/></exportInd>` (`qExport` por `qExportXml`).
- DANFE: `lerNfeProc().dest` ganha `idEstrangeiro` e `xPais`; `doc` cai para `idEstrangeiro` quando não há `CNPJ`/`CPF` e `docEstrangeiro: true` (sem máscara); `endTxt` acrescenta ` — <xPais>`; `exporta` vira `d.exporta` (texto `Exportação: UF de saída do País <UF>; local de exportação: <x>; local de despacho: <y>.`, sem o despacho se vazio) e entra em `adicionalDe`.

Valores conferidos à mão (nota de exportação: CFOP 7xxx da tabela, 1 item, destinatário "Foreign Buyer Ltd", `idEstrangeiro 'AB12345'`, cidade `Lisboa`, país vigente da tabela, `exporta {UFSaidaPais:'SP', xLocExporta:'Santos', xLocDespacho:'Porto de Santos'}`):
| Trecho do XML | Esperado |
|---|---|
| `dest` | `<dest><idEstrangeiro>AB12345</idEstrangeiro><xNome>..</xNome><enderDest>..<cMun>9999999</cMun><xMun>Lisboa</xMun><UF>EX</UF><cPais>..</cPais><xPais>..</xPais></enderDest><indIEDest>9</indIEDest></dest>` (sem `<CEP>`, sem `<IE>`) |
| `ide` | `<idDest>3</idDest>`; `<cMunFG>` do emitente |
| fim | `...</infAdic><exporta><UFSaidaPais>SP</UFSaidaPais><xLocExporta>Santos</xLocExporta><xLocDespacho>Porto de Santos</xLocDespacho></exporta></infNFe>` |

- [ ] **Step 1: Testes que falham:**
  - xml-core (cada um valida no XSD com `noXsd`): `exterior: dest de estrangeiro com idEstrangeiro` (a tabela acima; ordem dos elementos conferida por `indexOf`); `exterior: idEstrangeiro vazio sai como elemento vazio e passa no XSD`; `exterior: sem exporta não gera o grupo`; `exterior: exporta só com os obrigatórios` (sem `xLocDespacho`); `exterior: exporta depois de infAdic e antes de </infNFe>`; `exterior: idDest 3 sem DIFAL e vNF = vProd`; `exterior: ICMS vem do bloco do exterior` (CST do bloco, não o do interno, no `<ICMS>`); `detExport: só nDraw`, `detExport: só exportInd` (`qExport 1.5000`), `detExport: nDraw e exportInd`, `detExport: 500 registros valida no XSD` (e posição: depois de `cAtivSN`, antes de `</prod>`), `detExport: 501 dá o erro do núcleo`; `exterior: UF EX sem país devolve o erro e não gera XML`; `exterior: exporta com destinatário no Brasil devolve o erro`; `devolução de exportação: tpNF 0, finNFe 4, CFOP 3xxx, dest do exterior, NFref` (valida no XSD; sem `exporta`); `regressão: sem exterior o XML é igual ao de antes` em três casos — venda interna, interestadual (SP→RJ com DIFAL) e contingência (`tpEmis 6`): compara com o XML gerado pelo código do commit anterior (HEAD da 3a) com parâmetros fixos (`cnf`, `dhEmi`, `numero`), colado no teste como texto fixo.
  - impostos-core: `prodXml: detExport depois de cAtivSN` (Simples com `cAtivSN`; `indexOf('<cAtivSN>') < indexOf('<detExport>')`); `prodXml: sem detExport igual a hoje`.
  - danfe: `dest: idEstrangeiro vai para CNPJ / CPF sem máscara` (valores `'12345678901'` e `'12345678901234'` impressos como estão); `dest: país no endereço` (`— <xPais>` no texto do endereço); `exporta: aparece em Informações complementares` (e com `refs`: separados por ` | `); `sem exterior nada muda` (HTML do DANFE de uma nota brasileira idêntico ao de hoje).
- [ ] **Step 2: Rodar** `node --test tests/nfe-xml-core.test.js tests/nfe-xml-impostos-core.test.js tests/danfe-core.test.js` → FAIL.
- [ ] **Step 3: Implementar.** `endereco(...)` ganha ramo de exterior (sem `CEP`, com `cPais`/`xPais` depois de `UF`); `destXml` troca o documento por `idEstrangeiro` só com `EX`; `exporta` e `detExport` só saem com dado. O XML de hoje não passa por nenhum desses ramos.
- [ ] **Step 4: Rodar** `npm test` → PASS (XSD verde; regressão idêntica).
- [ ] **Step 5: Commit** `feat(nfe-3b): XML (idEstrangeiro, cPais, exporta, detExport) e DANFE da exportação`.

### Task 5: Telas do cliente e do destinatário no exterior

**Files:**
- Modify: `clientes.html` (campos `cli-pais`, `cli-id-estrangeiro`; `<script>` de `js/tabelas-fiscais/paises.js` e de `endereco-core.js` já presente), `js/app.js` (`salvarCliente` l.~3097, `editarCliente`, `cancelarEdicaoCliente`), `js/nota-pedido.js` (`CAMPOS`, `TABELAS_OP` ganha `'paises'`, `destinatarioDaTela`, `lerOperacao`, formulário do destinatário l.~412, `est`), `css/style.css` se precisar
- Test: `tests/e2e/cliente-exterior.spec.js`, `tests/e2e/nota-exterior.spec.js` (novos); ajustar `cep-cliente.spec.js` e `nota-do-pedido.spec.js` só se algum seletor mudar

**Interfaces:**
- Consumes: `EnderecoCore.validarExterior`, `NotaOperacaoCore.validarExterior/UF_EXTERIOR/MUN_EXTERIOR`, `NotaPedidoCore.montar` (Task 3), tabela `paises`.
- Cliente: `salvarCliente` grava `pais` e `id_estrangeiro` (vazios quando em branco); `editarCliente` preenche; mensagens de `validarExterior` aparecem em `showAlert` e impedem salvar. `ClienteSync` não muda (não propaga país).
- Nota: ids do spec ("Tela (esboço)"): `np-d-exterior`, `np-d-pais`, `np-d-idestrangeiro`. `lerOperacao()` lê `op.exterior` de `np-d-pais`/`np-d-idestrangeiro` **só com a caixa ligada** (desligada = vazio). Com a caixa ligada `destinatarioDaTela()` entrega `uf 'EX'` e `ibge '9999999'`, `cep ''`, `doc ''`, `ie ''`; desligar limpa país e documento do exterior e devolve os campos do Brasil (sem apagar o que o usuário digitou neles). A caixa abre ligada quando `tomador.pais` existe e é diferente de `1058`. Em devolução/complementar/ajuste o bloco todo é somente leitura, ligado quando a original era de exterior.

- [ ] **Step 1: e2e que falham** (harness e SEFAZ falsa como nos specs atuais; clonar o `beforeEach` de `nota-operacao.spec.js`):
  - `cliente-exterior.spec.js`: `cliente: país e documento no exterior são salvos e relidos` (selecionar país da lista, digitar `AB12345`, salvar, editar: mesmos valores); `cliente: país Brasil é recusado` → alerta `Cliente: o país não pode ser o Brasil; deixe em branco para cliente no Brasil.`; `cliente: documento curto é recusado` → `Cliente: o documento no exterior deve ter de 5 a 20 caracteres, sem espaços.`; `cliente: documento sem país é recusado` → `Cliente: informe o país para usar o documento no exterior.`; `cliente: sem país salva como hoje` (registro sem `pais`/`id_estrangeiro` vazios).
  - `nota-exterior.spec.js`: `exterior: abre ligado e preenchido do cliente` (cliente com país e `idEstrangeiro`: `np-d-exterior` marcado, `np-d-pais` e `np-d-idestrangeiro` iguais, `np-d-uf` `EX` travado, `np-d-ibge` `9999999`, documento/IE/CEP ocultos); `exterior: cliente do Brasil abre desligado`; `exterior: ligar à mão e escolher país` (a mensagem `Destinatário no exterior: escolha o país.` some ao escolher); `exterior: país Brasil bloqueia` (opção 1058 → `Destinatário no exterior: o país não pode ser o Brasil; para destinatário no Brasil desligue "Destinatário no exterior".`); `exterior: documento curto bloqueia`; `exterior: desligar limpa país e documento` (religar volta vazio; prévia do XML sem `idEstrangeiro`/`cPais`); `exterior: Enviar NF-e segue desabilitado enquanto houver erro`.
- [ ] **Step 2: Rodar o e2e → FAIL.** Comandos (servidor próprio em porta livre, p.ex. 4731; parar só o que você subiu):
  - Servidor: `cd /c/Users/Asus/Desktop/SCTech/Projeto && RAIZ=c:/Users/Asus/Desktop/SCTech/Projeto PORTA=4731 node tests/e2e/servidor.js`
  - Rodar: `cd /c/Users/Asus/AppData/Local/Temp/sctech-e2e && BASE=http://localhost:4731 NODE_PATH=$PWD/node_modules TESTDIR=c:/Users/Asus/Desktop/SCTech/Projeto/tests/e2e npx playwright test -c repo.config.js --workers=4 --reporter=line cliente-exterior nota-exterior`
- [ ] **Step 3: Implementar** as telas. Nada de regra na tela: ela chama `EnderecoCore.validarExterior` (cliente) e deixa `NotaPedidoCore.montar` dizer os erros da nota (como na 3a). Seleção de país com `selTab('np-d-pais', 'paises', atual, { vazio: 'Escolha o país…' })` (todos os 261, vencidos inclusive: a vigência é mensagem do núcleo).
- [ ] **Step 4: Rodar** `cliente-exterior nota-exterior nota-do-pedido nota-operacao cep-cliente` (mesmo comando, `--workers=4`; os flaky conhecidos re-rodados sozinhos) + `npm test` PASS.
- [ ] **Step 5: Commit** `feat(nfe-3b): país e documento no exterior no cliente e destinatário no exterior na nota`.

### Task 6: Tela — `exporta`, `detExport` por item, envio e devolução de exportação

**Files:**
- Modify: `js/nota-pedido.js` (`lerOperacao` → `exporta`; `est.detExport`; blocoOperacao; linhas da tabela; `montar`, `previa`, `enviar`, `montarXml`; devolução)
- Test: `tests/e2e/nota-exterior.spec.js` (mais casos), `tests/e2e/nota-devolucao.spec.js` (um caso novo), `tests/e2e/nfe-danfe.spec.js` (um caso novo)

**Interfaces:**
- Consumes: Tasks 1–5. `est.detExport = { [chaveDaLinha]: [ { nDraw, nRE, chNFe, qExport } ] }` (como `est.cfops`); `dados.detExport` passa a `NotaPedidoCore.montar`, `NfeXmlCore.montar` (via a linha) e `NfeEnvioCore.iniciar`. `lerOperacao()` lê `op.exporta` de `np-op-exp-uf|loc|desp` (vazio quando o bloco está oculto).
- Ids do spec: `np-op-exporta` (visível só com `operacao.idDest === '3'` do `montar` e `tpNF` 1), `np-exp-<i>` (details), `np-exp-<i>-add`, `np-exp-<i>-<k>-ndraw|nre|chnfe|qexport|rem`.

- [ ] **Step 1: e2e que falham** (`nota-exterior.spec.js`, com cliente no exterior, produto com `icms_exterior` configurado e CFOP 7xxx da tabela digitado em `np-cfop-0`):
  - `exporta: bloco só aparece com idDest 3 e saída` — Brasil: `np-op-exporta` oculto; ligar exterior: visível; devolução: oculto.
  - `exporta: obrigatórios` — preencher só `np-op-exp-desp` → `#np-erros` mostra `Exportação: informe a UF de saída do País.` e `Exportação: informe o local de exportação (1 a 60 caracteres).`; preencher UF e local → somem.
  - `exporta: dados não vazam ao voltar para o Brasil` — preencher o grupo, desligar o exterior: `#np-erros` mostra `Exportação: o local de exportação só se informa em nota de saída para o exterior.` e a prévia do XML não tem `<exporta>` nem `idEstrangeiro` (erro, nada some em silêncio) — confirmar que o envio fica desabilitado.
  - `produto sem bloco do exterior bloqueia` — produto sem `icms_exterior` → `Produto fiscal "<nome>": ICMS: esta é uma operação com o exterior e o produto não tem o bloco "ICMS para o exterior"; configure em Produtos fiscais.` uma vez.
  - `cfop: 5xxx na exportação e 7xxx no Brasil` — CFOP `5102` com exterior → `Item 1: operação com o exterior (saída) pede CFOP começando com 7; o CFOP 5102 não é de exportação.`; destinatário do Brasil com um 7xxx → `Item 1: o CFOP <c> é de operação com o exterior, mas o destinatário está no Brasil.`
  - `detExport: área expansível por item` — `np-exp-0` fechado; adicionar dois registros; chave com DV errado → `Item 1, exportação 1: o dígito verificador da chave está errado.`; só `nRE` → mensagem do "tudo ou nada"; corrigir → sem erro; remover o segundo; `detExport` também em item de venda interna (5501).
  - `exportação: envio e XML` — preenchida e enviada: XML capturado na SEFAZ falsa contém `<idDest>3</idDest>`, `<idEstrangeiro>AB12345</idEstrangeiro>`, `<UF>EX</UF>`, `<cMun>9999999</cMun>`, `<cPais>`, `<xPais>`, `<exporta>` depois de `</infAdic>`, `<detExport>` com `<qExport>1.5000</qExport>`, sem `<CEP>` no `enderDest`, e valida no XSD; a tentativa gravada tem `operacao.exterior`, `operacao.exporta` e `det_export`.
  - `nfe-danfe.spec.js`: `danfe: exportação imprime documento, país e exporta` — DANFE da nota autorizada acima mostra `AB12345` em "CNPJ / CPF", `— <xPais>` no endereço e `Exportação: UF de saída do País SP` em "Informações complementares".
  - `nota-devolucao.spec.js`: `devolução: de nota de exportação` — com a exportação autorizada, "Emitir devolução" abre com destinatário somente leitura em modo exterior (país e `idEstrangeiro` da original), `np-op-exporta` oculto, CFOP vazio; `7xxx` → `Item 1: devolução de operação com o exterior pede CFOP começando com 3; o CFOP <c> não é de importação.`; um 3xxx da tabela passa; XML enviado tem `<finNFe>4</finNFe>`, `<tpNF>0</tpNF>`, `<idDest>3</idDest>`, `<UF>EX</UF>` e valida no XSD.
- [ ] **Step 2: Rodar o e2e → FAIL** (mesmos comandos da Task 5, specs `nota-exterior nota-devolucao nfe-danfe`).
- [ ] **Step 3: Implementar.** Mostrar/ocultar `np-op-exporta` e a área por item a partir do resultado do `montar` (`operacao.idDest`, `operacao.tpNF`), nunca por comparação de UF na tela. `est.detExport` guarda texto cru; quem normaliza e valida é o núcleo.
- [ ] **Step 4: Rodar** `nota-exterior nota-devolucao nota-operacao nota-do-pedido nota-st-difal notas-pedido nfe-envio nfe-eventos nfe-danfe notas-financeiro configuracao-fiscal cliente-exterior produtos-fiscais-exterior` (mesmo comando, `--workers=4`; os flaky conhecidos re-rodados sozinhos) + `npm test` PASS.
- [ ] **Step 5: Commit** `feat(nfe-3b): tela do exporta e do detExport, envio e devolução de nota de exportação`.

### Task 7: Documentação, pendências e cache-bust

**Files:**
- Modify: `FUNCIONALIDADES_SCTECH.txt`, `docs/superpowers/pendencias-gerais.md`, todos os `*.html` da raiz, `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`

- [ ] **Step 1:** FUNCIONALIDADES: entrada "Exterior na NF-e (parte 3b)" com o que existe de fato (país e documento no cliente, modo "Exterior" no destinatário, `idDest` 3, "ICMS para o exterior" no produto fiscal, `exporta`, `detExport`, DANFE, devolução de exportação) e o que **não** existe (importação, DI/II).
- [ ] **Step 2:** pendencias-gerais.md, seção "NF-e completa, parte 3b": importação (DI/adi, `II`, `nFCI`, CFOP 3xxx de entrada com `tpNF` 0 e `finNFe` 1) e a **pergunta ao dono** (precisa importar? depende da nota avulsa e das fórmulas do contador); `ISUF`/`IM` do destinatário (prometidos pela 3a); `fone` do exterior; CST de PIS/COFINS/IPI próprio para exportação (hoje um só por produto); `indFinal` 0 em exportação a não contribuinte; `exporta` obrigatório para 7xxx; IBS/CBS no exterior (3c); `nRE` vazio aceito pelo XSD mas exigido aqui; e "Conferir com o contador (parte 3b)": decisões 2 (UF EX, `cMun` 9999999, `indIEDest` 9), 4 (tributação e IBS/CBS), 5 (`exporta`), 6 (`detExport`), 8 (DANFE), 11 (`indFinal`). Remover da seção da 3a/antigas a linha "Destinatário estrangeiro (idEstrangeiro) sai sem documento" (resolvida) e ajustar "exportação (7xxx) e entrada ficam para a parte 3" para só importação.
- [ ] **Step 3:** cache-bust `20261254a` → `20261255a` em todos os lugares (inclusive asserções); `grep -rn 20261254a` sem resultado fora de `docs/` e `.superpowers/`. Scripts novos (`paises.js` em `clientes.html`) entram com o valor novo.
- [ ] **Step 4:** `npm test` PASS; e2e completo verde (exceto os flaky conhecidos, re-rodados sozinhos).
- [ ] **Step 5: Commit** `docs: NF-e parte 3b (funcionalidades, pendências e cache-bust)`.
