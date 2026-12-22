# NF-e parte 5: validação cruzada da nota inteira, `vItem` e `vNFTot` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Emitir `vItem` (por item) e `vNFTot` (no total) nas notas com `gIBSCBS` e `dhEmi` anterior a 01/01/2027, conferir os totais que hoje valem "por construção" (564, 537, 601, 610, 1105, 1094) e aplicar as regras cruzadas com fonte oficial (255, 321, 864, 794, 316), tudo com mensagem em português que cita a rejeição.

**Architecture:** `vItem(l)` e a vigência por `dhEmi` entram em `js/nfe-calculo-core.js`, ao lado de `totais`. Um núcleo UMD novo, `js/nfe-validacao-core.js` (`NfeValidacaoCore.validarCruzadas`), guarda as regras sobre o estado da nota e é chamado em `montar`. As conferências de totais ficam em `js/nfe-xml-core.js`, ao lado de `conferirTotais`, e releem o XML gerado. Nota sem `gIBSCBS` gera o XML byte a byte igual ao de hoje.

**Tech Stack:** JS puro (UMD), `node --test`, Playwright (harness fora do repo, SEFAZ falsa), validação XSD offline com `xmllint-wasm` (`tests/nfe-xsd-ajuda.js`, `noXsd`).

**Spec:** `docs/superpowers/specs/2026-12-22-nfe-p5-validacao-cruzada-design.md` (autoridade). Recon com pontos de chamada em `C:/Users/Asus/AppData/Local/Temp/claude/aae5fd42919245dc/3f736a73-4dea-447f-9044-ec9c5adcbbe0/scratchpad/recon-p5.md` (números de linha são de hoje; confira no arquivo, eles andam). Branch `feat/nfe-p5-validacao-cruzada`, empilhada no PR #82. `<BASE>` abaixo = `8fd2c9f` (commit do spec). Linha de base antes de começar: `npm test` verde (anotar o total).

## Global Constraints

- **Protected tests.** The four regression tests in tests/nfe-xml-core.test.js ("regressão: sem exterior ..." ×3 and "regressão 3c1: sem grupos novos o XML é igual ao de antes") are never edited. A nota without gIBSCBS must produce byte-identical XML. Check with `for r in <BASE> HEAD; do git show $r:tests/nfe-xml-core.test.js | awk '/^test\(.regress/{p=1} p{print} p&&/^}\);/{p=0}' | md5sum; done`, which must give bb0f062bf70e62658fa706ccbe1e86a9 nas duas saídas. Testes novos vão **depois** dos quatro protegidos.
- **XSD and network.** Every NF-e test XML passes `noXsd` (tests/nfe-xsd-ajuda.js). Tests never touch the network or the SEFAZ.
- **Fiscal directive.** The contador configures, and NÃO CONFIRMADO items only warn or stay out. Nenhuma regra sem fonte oficial vira bloqueio.
- **Files and commits.** utf8 + CRLF; never `sed -i` (confira o fim de linha de cada arquivo antes de editar). Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. `git add` only the task's files: never `-A`, never `.superpowers`. `tests/servidor-nfe.test.js` has a line-ending-only working-tree diff: leave it unstaged and nunca o reverta.
- **Cache-bust.** The current value is `?v=20261263a`. The final task bumps it to `20261264a` everywhere, including js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js and tests/cnpj-paginas.test.js. Use a node script. A new js/nfe-validacao-core.js tag starts at `?v=20261263a` on every page that loads nfe-xml-core.js (5 pages: empresa.html, financeiro.html, index.html, pcp.html, pedidos.html; check with `grep -l "nfe-xml-core.js" *.html`), logo antes da tag de `nfe-xml-core.js`. O teste-guarda de páginas existente (`tests/cnpj-paginas.test.js`, o teste de `nota-transporte-core.js`) é estendido para cobrir a tag nova.
- **Lição da 4b (ordem das tags).** Se um núcleo vira dependência de `nfe-xml-core.js`, a tag dele entra na página **na mesma task** em que `nfe-xml-core.js` passa a chamá-lo; senão o navegador quebra a emissão entre tasks. Aqui: Task 4.
- **e2e.** Server: `cd /c/Users/Asus/Desktop/SCTech/Projeto && RAIZ=c:/Users/Asus/Desktop/SCTech/Projeto PORTA=4771 node tests/e2e/servidor.js`. Run: `cd /c/Users/Asus/AppData/Local/Temp/sctech-e2e && BASE=http://localhost:4771 NODE_PATH=$PWD/node_modules TESTDIR=c:/Users/Asus/Desktop/SCTech/Projeto/tests/e2e npx playwright test -c repo.config.js --workers=4 --reporter=line <spec>`. Stop only the server you started. Known flaky specs: discrepancias-backup:151, financeiro-pendencias-r3-fase0:288, persianas-pedido:121, rotas-mapas 202/215/230, importar-boleto:154, fin-novo-lancamentos, financeiro-pendencias-r2-sobras:154, nfse-config:142. Fora a Task 8, só as specs citadas.
- **Valores (spec).** Centavos inteiros, sem arredondar a soma; `vItem` e `vNFTot` em TDec_1302 (2 casas, ponto, aceita `0.00`); vigência comparando o **texto** `AAAA-MM-DD` do `dhEmi` com `2027-01-01`, sem converter para UTC; nota com qualquer item de CFOP iniciado em `3` não emite `vItem` nem `vNFTot`; sem `vIBS`, `vCBS`, `vIS`, `vTotIBSMonoItem`, `vTotCBSMonoItem` na fórmula; mensagens com `R$` e vírgula decimal, exatamente como no spec.
- **Fora desta parte:** fórmula de 2027, 1137/1004 como bloqueio, troco 869 com `vNFTot`, limites por UF, 269/678, 805, CFOP × finalidade, CEST × NCM, cBenef por UF, cClassTrib × regime, `tpOp`/`veicProd`, ISSQN, mudar `vNF`, bases ou alíquotas, editar `.xsd` vendorizado.

## Review Focus

Entradas que o spec implica e nenhuma task testaria por si só (cada linha tem seu teste na task indicada):

- (opt-in: `trib.informar_vitem = '1'` em toda nota que espera `vItem`/`vNFTot`.)
- Nota com `gIBSCBS` de finalidade 5 ou 6 (sem ICMS, só IBS/CBS) em 2026: `vItem` = `vProd` menos desconto mais frete etc., sem erro de conferência. (Task 5)
- Nota com `gIBSCBS` e `dhEmi` de 2027: nenhum `vItem`/`vNFTot` e as conferências 1105/1094 não reclamam de ausência. (Tasks 5 e 7)
- Nota complementar com uma `refNFe` e uma `refNF`: bloqueia na 255 (Anexo I conta NF-e e NF); uma só `refNF` passa; `refNFe` + `refNFeSig` passa (a Sig só dispensa a 254); sem referência: 254. (Task 3)
- 864 com só `refNFP`, `refECF` ou `refCTe`: bloqueia (só NF-e e NF valem). CFOP digitado com ponto (`5.921`) vale na exceção da 321. (Task 3)
- Item com desconto igual ao `vProd` e nenhuma outra parcela: `vItem` `0.00` emitido e aceito no XSD; chave própria em `refCTe` não aciona a 316. (Tasks 2/5 e 3)

**Resoluções do plano sobre o spec** (vão para `pendencias-gerais.md` na Task 8):
1. *Onde a decisão de emitir é tomada:* depende da nota inteira (algum `gIBSCBS`, algum CFOP `3`), então o `det` é montado depois do laço dos itens; `vItem` entra em **todos** os `det` ou em nenhum (senão a soma da 1094 quebra). "Tem `gIBSCBS`" = algum `det` contém `<gIBSCBS>`.
2. *`vII` e `vICMSMonoReten`:* o sistema não gera nenhum dos dois (`totais` mantém `T.vII = 0`; mono não é gerado), então os termos valem 0 hoje. `vItem(l)` lê `l.vII` (ausente = 0) e `totais` passa a somar `l.vII` da mesma forma (efeito nulo sem o campo), para `vNFTot` = `vNF` continuar valendo se um dia houver II. `vICMSMonoReten` entra no `vItem` por `l.calculo.icms.valores.vICMSMonoReten` e na conferência 610 pelo `ICMSTot`.
3. *Contrato de `conferirTotais`:* devolve o nome da tag (string) e tem testes; não muda. As conferências novas são duas funções ao lado dele, no mesmo arquivo, exportadas: `conferirNota` (564, 537, 601, 610) e `conferirVItem` (1105, 1094). Devolvem `string[]` com o texto completo do spec mais ` Erro interno do sistema; avise o suporte.`.
4. *254/255 (corrigida na rodada 1 da Task 3, pelo Anexo I):* conta `refNFe` e `refNF`; zero (e nenhuma `refNFeSig`) = 254; mais de uma = 255; `refNFeSig` só dispensa a 254 e não conta na 255 (NÃO CONFIRMADO). 254, 255 e 321 passam a falar sozinhas: as finalidades `2` e `4` saem da frase genérica de `nota-operacao-core.js:177` (que continua para 3, 5 e 6), senão a exceção de CFOP da 321 nunca vale e o caso zero sairia com duas mensagens.
5. *321:* "documento referenciado" = qualquer `nfref` (de qualquer tipo); sem nenhum, só passa se **algum** item tem CFOP da lista (leitura permissiva do spec). CFOP comparado sem pontos.
6. *864:* `refNFe` e `refNF` contam ("NF-e ou NF referenciada"); `refNFeSig` só dispensa (NÃO CONFIRMADO). *316:* só `refNFe`. *321:* `refCTe` dispensa, fora da lista oficial (NÃO CONFIRMADO).
7. *Onde roda:* `validarCruzadas` roda também na venda sem `operacao` (finalidade `1`, `indPres` da tabela `trib.ind_pres`, sem referências); nesse caso só 864 e 794 podem aparecer.

---

### Task 1: Pino de regressão da nota sem `gIBSCBS` (só teste)

**Files:**
- Test: `tests/nfe-xml-core.test.js` (teste novo **depois** dos quatro protegidos)

**Interfaces:**
- Consumes: `NfeXmlCore.montar` e as fixtures dos protegidos (`gerar`, `notaComIcms` de `tests/nfe-xsd-ajuda.js`).
- Produces: pinos `sha256` do XML de notas sem `gIBSCBS`, calculados no código **de antes** de qualquer alteração, que as Tasks 2 a 7 não podem quebrar.

- [ ] **Step 1: Capturar os hashes no código atual.** Rodar o comando do md5 dos protegidos (`HEAD` já dá `bb0f062bf70e62658fa706ccbe1e86a9`). Gerar com o código atual, via script descartável no scratchpad, o `sha256` do XML (`createHash('sha256')`) de três notas sem `gIBSCBS`: (a) a de "regressão 3c1" com `dhEmi` `2026-12-31T23:59:00-03:00`; (b) a mesma com `dhEmi` `2027-01-01T00:00:00-03:00`; (c) uma venda com frete, desconto, IPI e ST ao mesmo tempo (fixture de ST/IPI existente) em 2026. Os três valores vão fixos no teste.
- [ ] **Step 2: Escrever os testes** `regressão 5: nota sem gIBSCBS, XML idêntico (2026-12-31)`, `(2027-01-01)` e `(frete, desconto, IPI e ST)`: cada um compara o `sha256` do XML gerado com o valor fixado e afirma `!/<vItem>|<vNFTot>/.test(xml)`.
- [ ] **Step 3: Rodar** `node --test tests/nfe-xml-core.test.js` → PASS já no código atual (o pino é a linha de base; um FAIL aqui é erro do teste, não do código).
- [ ] **Step 4: Commit** `test(nfe-p5): pino sha256 do XML sem gIBSCBS antes da parte 5`, `git add tests/nfe-xml-core.test.js`.

### Task 2: `vItem(l)`, `vigenciaVItem(dhEmi)` e `l.vII` no núcleo de cálculo

**Files:**
- Modify: `js/nfe-calculo-core.js` (ao lado de `totais`, `:804`; exportar em `:838`; `totais` soma `l.vII`)
- Test: `tests/nfe-calculo-core.test.js`

**Interfaces:**
- Consumes: linha de `linhasTot` (`{ valor, desconto, frete, seguro, outros, vII?, vIPIDevol?, calculo }`, centavos) como `totais` já recebe.
- Produces: `NfeCalculoCore.vItem(l: Linha) -> number` (centavos inteiros) e `NfeCalculoCore.vigenciaVItem(dhEmi: string) -> boolean` (`true` se `dhEmi.slice(0, 10) < '2027-01-01'`; texto fora do formato → `false`).

- [ ] **Step 1: Testes que falham** (`tests/nfe-calculo-core.test.js`, cada parcela isolada sobre `vProd` 10000, esperado em centavos):
  - `vItem: só vProd` → `10000`; `vItem: desconto 1500` → `8500`; desconto igual ao `vProd` → `0` (Review Focus).
  - `vItem: indDeduzDeson 1 subtrai e 0 não`: `vICMSDeson` 700 com `extras.deduzDeson` verdadeiro → `9300`; falso → `10000`.
  - `vItem: ST e FCP ST somam`: `somas.vST` 800 e `somas.vFCPST` 100 → `10900`.
  - `vItem: frete 200, seguro 30, outros 40` → `10270`; `vII` 500 → `10500`; `somas.vIPI` 900 → `10900`; `vIPIDevol` 250 → `10250`.
  - `vItem: PISST/COFINSST` só somam com `indSoma` 1: `somas.vPISSTsoma` 60 e `somas.vCOFINSSTsoma` 280 → `10340`; com `indSoma` 0 (somas zeradas) → `10000`; `vPIS`/`vCOFINS` comuns (não ST) nunca entram.
  - `vItem: vICMSMonoReten` 120 em `calculo.icms.valores` soma → `10120`; sem `calculo` → só os termos da linha.
  - `vItem: nunca soma IBS, CBS nem IS`: `calculo.ibscbs.somas.vIBS` 500, `vCBS` 100 e `somas.vIS` 40 não mudam o resultado.
  - `vItem: tudo junto` (desconto, ST, FCP ST, frete, seguro, outros, IPI, `vIPIDevol`, `indDeduzDeson` 1) igual à soma feita à mão no teste.
  - `invariante: soma dos vItem = vNF em 2026`: 50 linhas com centavos de resto (valor `1001 + i`, desconto `i % 7`, frete `i % 3`, IPI e ST nas pares) → `soma(vItem) === totais(linhas).vNF` e igual `somas` item a item (nunca arredondar a soma); com `vII` nas linhas, `totais(...).vII` é a soma e a invariante segue valendo.
  - `totais: sem l.vII o resultado é igual ao de hoje` (deepEqual com `totais` de linhas sem o campo, que o teste existente já afirma).
  - `vigenciaVItem` (valores exatos): `'2026-12-31T23:59:00-03:00'` → `true` (equivale a 2027-01-01T02:59Z em UTC: prova que não há conversão); `'2027-01-01T00:00:00-03:00'` → `false`; `'2026-01-01T00:00:00-03:00'` → `true`; `'2028-06-01T10:00:00-03:00'` → `false`; `''`, `undefined`, `'31/12/2026'` → `false`.
- [ ] **Step 2: Rodar** `node --test tests/nfe-calculo-core.test.js` → FAIL (funções não existem).
- [ ] **Step 3: Implementar** `vItem(l)` com a fórmula do spec (a conta de `totais`, por linha, mesma leitura defensiva `finito(Number(x))`), `vigenciaVItem` e a soma de `l.vII` em `totais`; constante `VITEM_ATE = '2027-01-01'` com comentário citando a NT 2026.008 v1.02 e a pendência datada. Exportar as duas em `api`.
- [ ] **Step 4: Rodar** `node --test tests/nfe-calculo-core.test.js tests/nfe-xml-core.test.js` → PASS (pinos da Task 1 e quatro protegidos verdes); `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-p5): vItem por item e vigencia pelo dhEmi no nucleo de calculo`, `git add js/nfe-calculo-core.js tests/nfe-calculo-core.test.js`.

### Task 3: `js/nfe-validacao-core.js` — regras cruzadas 255, 321, 864, 794 e 316 (núcleo puro)

**Files:**
- Create: `js/nfe-validacao-core.js`
- Test: `tests/nfe-validacao-core.test.js` (novo)

**Interfaces:**
- Consumes: nada (puro, sem dependência de outro núcleo).
- Produces `NfeValidacaoCore` (UMD; global `NfeValidacaoCore`): `validarCruzadas({ finNFe: string, indPres: string, refs: Ref[], cfops: string[], chave?: string }) -> string[]`; `Ref = { tipo: 'refNFe'|'refNFeSig'|'refCTe'|'refNF'|'refNFP'|'refECF', chave?: string, ... }` (como `op.nfref` de `NotaOperacaoCore`); `cfops` = CFOP de cada item, com ou sem ponto; ordem da lista: 255, 321, 864, 794, 316; entrada não-objeto ou campos ausentes → `[]`. Constante exportada `CFOP_DEV_SEM_REF = ['1201','1202','1410','1411','5921','6921']`.

- [ ] **Step 1: Testes que falham** (textos exatos do spec):
  - `254/255`: `finNFe '2'` com `refs` vazio → `Nota complementar (finalidade 2): informe a NF-e referenciada (rejeição 254).`; com 2 `refNFe` e com `refNFe` + `refNF` → `Nota complementar (finalidade 2): informe exatamente uma NF-e referenciada (rejeição 255).`; com 1 `refNFe`, 1 `refNF`, 1 `refNFeSig` ou `refNFe` + `refNFeSig` passa; `finNFe '1'` com 2 `refNFe` não erra.
  - `321`: `finNFe '4'`, `refs` vazio e `cfops ['5102']` → `Devolução (finalidade 4): informe a NF-e referenciada; sem ela só são aceitos os CFOP 1.201, 1.202, 1.410, 1.411, 5.921 e 6.921 (rejeição 321).`; cada CFOP da lista sozinho passa (`'1201'`, `'1.202'`, `'1410'`, `'1411'`, `'5.921'`, `'6921'`); `['5102', '5921']` passa (algum item na lista: leitura permissiva); com 1 ref de qualquer tipo (inclusive `refCTe`) e CFOP fora da lista passa; `finNFe '3'` sem ref não dispara a 321.
  - `864`: `indPres '5'` sem `refs` → `Presencial fora do estabelecimento (indicador de presença 5): informe a NF-e ou a NF referenciada (rejeição 864).`; `refNFe`, `refNFeSig` e `refNF` passam (a Sig é NÃO CONFIRMADO); só `refNFP`, só `refECF` e só `refCTe` erram; `indPres '1'` sem refs não erra.
  - `794`: `indPres '4'` → `Nota modelo 55 não aceita o indicador de presença 4 (NFC-e com entrega em domicílio) (rejeição 794).`; `'0','1','2','3','5','9'` e `''` não disparam (a `'5'` sem refs só dispara a 864).
  - `316`: `chave` igual à de uma `refNFe` → `Documento referenciado: a chave informada é a chave desta própria nota (rejeição 316).`; `refCTe` e `refNFeSig` com a mesma chave não disparam; `chave` ausente ou `''` não dispara; chave diferente não dispara.
  - `ordem e acúmulo`: `finNFe '4'`, `indPres '4'`, sem refs e CFOP fora da lista → duas mensagens, 321 antes de 794; entrada `undefined` e `{}` → `[]`.
- [ ] **Step 2: Rodar** `node --test tests/nfe-validacao-core.test.js` → FAIL (módulo não existe).
- [ ] **Step 3: Implementar** `js/nfe-validacao-core.js` (CRLF, cabeçalho no molde de `nota-operacao-core.js`, fontes no comentário: Anexo I MOC 7.0, regras 255, 321, 864, 794, 316; resoluções 4 a 6 do plano). CFOP normalizado por remoção de `.` e espaços.
- [ ] **Step 4: Rodar** `node --test tests/nfe-validacao-core.test.js` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-p5): nucleo NfeValidacaoCore com as regras 255, 321, 864, 794 e 316`, `git add js/nfe-validacao-core.js tests/nfe-validacao-core.test.js`.

### Task 4: Ligar as regras cruzadas em `montar` (e a tag nas cinco páginas)

**Files:**
- Modify: `js/nfe-xml-core.js` (novo `const NV = () => ...` ao lado de `NT`, `:22`; chamada depois do laço dos itens e antes de `if (erros.length) return` em `:319`; segunda chamada com `chave` logo depois de `const ch = chave(...)` em `:337`), `js/nota-operacao-core.js:177` (tira `'2'` e `'4'` da lista da frase genérica), `empresa.html`, `financeiro.html`, `index.html`, `pcp.html`, `pedidos.html` (tag `<script src="js/nfe-validacao-core.js?v=20261263a"></script>` imediatamente antes da de `nfe-xml-core.js`)
- Test: `tests/nfe-xml-core.test.js` (novos depois dos protegidos; `:905` passa a esperar a mensagem da 321), `tests/nota-operacao-core.test.js` (`:121` deixa de esperar a frase genérica para a finalidade 4 e passa a afirmar que ela **não** aparece), `tests/cnpj-paginas.test.js` (guarda de páginas)

**Interfaces:**
- Consumes: Task 3 `NfeValidacaoCore.validarCruzadas`; `opNota.nfref`, `opNota.finNFe`/`finNota`, `opNota.indPres` (sem operação: `trib.ind_pres`), `l.cfop` de cada item.
- Produces: `montar` devolve as mensagens da Task 3 em `erros` (deduplicadas por `add`); a 316 só depois de gerada a chave (a segunda chamada só pode acrescentar a 316).

- [ ] **Step 1: Testes que falham**:
  - `montar: 255` (finalidade 2 com duas `refNFe` de chaves válidas) → `erros` contém `Nota complementar (finalidade 2): informe exatamente uma NF-e referenciada (rejeição 255).`; finalidade 2 sem referência contém a 254 (não a 255) e **não** contém `Operação: a finalidade 2 exige pelo menos uma nota referenciada.`.
  - `montar: 321`: devolução (finalidade 4, `tpNF 0`) sem referência e CFOP `1202` (na lista) → nenhum erro de 321 nem da frase genérica; com CFOP `1102` → a mensagem da 321; ajustar o teste de `:905` para essa mensagem.
  - `montar: 864 e 794`: `indPres '5'` sem referência → 864; com uma `refNFe` válida passa; `indPres '4'` → 794 (os dois valores só são aceitos pela tabela se a data os permitir: se a tabela `ind_pres` rejeitar o `4` antes, o teste afirma que a 794 aparece **junto**, nunca que ela substitui o erro da tabela).
  - `montar: 316`: complementar cuja `refNFe` é igual à chave que a nota vai ter (calcular a chave com `X.chave` e os mesmos parâmetros e `cnf` fixo) → `erros` contém a 316 e `ok === false`; `refCTe` com a mesma chave não bloqueia.
  - `montar: venda sem operacao` com `trib.ind_pres` `'5'` → 864; com o padrão atual (`'1'`) o XML é o de hoje (pinos da Task 1 verdes).
  - `tests/nota-operacao-core.test.js`: finalidades `3`, `5` e `6` sem referência continuam com a frase genérica (`:527-528` intocados); `2` e `4` não a emitem mais.
  - `tests/cnpj-paginas.test.js`: no teste que já exige `nota-transporte-core.js` antes de `nfe-xml-core.js`, acrescentar a mesma exigência para `nfe-validacao-core.js` (existe e vem antes de `nfe-xml-core.js`), em todas as páginas que carregam `nfe-xml-core.js`.
- [ ] **Step 2: Rodar** `node --test tests/nfe-xml-core.test.js tests/nota-operacao-core.test.js tests/cnpj-paginas.test.js` → FAIL (só os novos e o `:905`).
- [ ] **Step 3: Implementar** a chamada (`finNFe`, `indPres`, `refs`, `cfops`) e a tag nas cinco páginas **neste mesmo commit**; `grep -rn "exige pelo menos uma" tests/e2e` não deve achar nada (se achar, ajustar o spec citado).
- [ ] **Step 4: Rodar** `npm test` → PASS; comando do md5 dos protegidos → `bb0f062bf70e62658fa706ccbe1e86a9` nas duas saídas; subir o servidor e rodar os e2e `nota-operacao nota-devolucao nota-credito-debito nota-do-pedido` → PASS (flaky à parte); parar o servidor.
- [ ] **Step 5: Commit** `feat(nfe-p5): regras cruzadas 255, 321, 864, 794 e 316 na montagem da nota`, `git add js/nfe-xml-core.js js/nota-operacao-core.js empresa.html financeiro.html index.html pcp.html pedidos.html tests/nfe-xml-core.test.js tests/nota-operacao-core.test.js tests/cnpj-paginas.test.js` (mais os e2e que esta task tiver ajustado).

### Task 5: Emitir `vItem` e `vNFTot` no XML

**Files:**
- Modify: `js/nfe-xml-core.js` (laço dos itens `:300-311`: o `det` passa a ser montado depois do laço, guardando as partes de cada item; `total` em `:372`)
- Test: `tests/nfe-xml-core.test.js` (depois dos protegidos), `tests/nfe-xsd.test.js`

**Interfaces:**
- Consumes: Task 2 `NfeCalculoCore.vItem(l)` e `vigenciaVItem(dhEmi)` (`NC()`); `linhasTot` (`:305`); `itens` (strings `<det>`).
- Produces: `<vItem>` em cada `det` e `<vNFTot>` em `total` quando **todas** valem: a empresa tem `trib.informar_vitem === '1'` (opt-in do contador, checkbox `nfe-informar-vitem` em `empresa.html`; sem ela o XML é o de hoje), algum `det` contém `<gIBSCBS>`, `vigenciaVItem(dhEmi)` é verdadeira e nenhum item tem CFOP iniciado em `3`; caso contrário o XML é byte a byte o de hoje. Posição (XSD:5468 e 5851): `vItem` depois de `infAdProd` e antes de `DFeReferenciado` e `gPagAntecipado`; `vNFTot` é o último filho de `total`, depois de `IBSCBSTot`. Valor `dec2(centavos)`; `vNFTot` = soma exata dos `vItem` em centavos.

- [ ] **Step 1: Testes que falham** (cada XML passa por `noXsd`):
  - `vItem: nota com gIBSCBS em 2026-12-31T23:59:00-03:00 emite` (XSD válido): cada `det` tem um `<vItem>` com o valor da Task 2 (calculado no teste por `NfeCalculoCore.vItem`) e `<vNFTot>` no `total`.
  - `vItem: 2027-01-01T00:00:00-03:00 não emite nenhum` (mesma nota, XSD válido, sem `<vItem>` nem `<vNFTot>`); `2026-12-31T23:59:00-03:00` emite (fronteira em −03:00, sem UTC).
  - `vItem: posição no XSD`: nota de crédito (finalidade 5) com `refItens` (`DFeReferenciado`), `infAdProd` e `pagAntecipado` no item: a ordem dos filhos do `det` é `prod, imposto, infAdProd, vItem, DFeReferenciado, gPagAntecipado`; sem `refItens` e sem `infAdProd`, `vItem` vem logo depois de `imposto` (e de `impostoDevol`, se houver); `vNFTot` é o **último** filho de `total` e vem depois de `IBSCBSTot` (e de `ISTot`).
  - `vItem: importação`: uma nota com `gIBSCBS`, 2026 e um item de CFOP `3102` (fixture de exterior, `tests/e2e/nota-exterior.spec.js` mostra o molde) **e** os outros nacionais → nenhum `vItem` em nenhum `det` e nenhum `vNFTot`; XSD válido.
  - `vItem: sem gIBSCBS` em 2026 → nada emitido (os pinos da Task 1 seguem verdes).
  - `vItem: frete, desconto, IPI e ST ao mesmo tempo` com `gIBSCBS`: `vItem` de cada item igual ao calculado à mão no teste; soma dos `vItem` = `vNFTot` = `ICMSTot/vNF`.
  - `vItem: 50 itens com resto de centavos`: `vNFTot` igual à soma exata dos `vItem` em centavos e a `vNF` (nunca arredondar a soma).
  - `vItem: PISST/COFINSST com indSoma 0 e 1` e `indDeduzDeson 0 e 1`: `vItem` e `vNFTot` acompanham o `vNF`.
  - `vItem: finalidade 5 (só IBS/CBS) em 2026`: emite, `vItem` = `vProd` − desconto + frete + seguro + outros, XSD válido (Review Focus).
  - `vItem: item com desconto igual ao vProd` → `<vItem>0.00</vItem>` aceito no XSD.
  - `nfe-xsd.test.js` (sonda): XML completo com `gIBSCBS` em 2026 validado de ponta a ponta com assinatura fictícia.
- [ ] **Step 2: Rodar** `node --test tests/nfe-xml-core.test.js tests/nfe-xsd.test.js` → FAIL (só os novos).
- [ ] **Step 3: Implementar** a emissão: as partes do `det` ficam em uma lista e a junção acontece depois do laço, quando já se sabe se a nota emite; `vNFTot` soma os `vItem` em centavos e entra em `total` depois de `ibsTot`.
- [ ] **Step 4: Rodar** `npm test` → PASS; comando do md5 dos protegidos → `bb0f062bf70e62658fa706ccbe1e86a9` nas duas saídas.
- [ ] **Step 5: Commit** `feat(nfe-p5): emite vItem e vNFTot nas notas com gIBSCBS antes de 2027`, `git add js/nfe-xml-core.js tests/nfe-xml-core.test.js tests/nfe-xsd.test.js`.

### Task 6: Conferir 564, 537, 601 e 610 contra o XML lido

**Files:**
- Modify: `js/nfe-xml-core.js` (nova `conferirNota` ao lado de `conferirTotais`, `:110`; exportar em `api` `:402`; chamada logo depois da de `conferirTotais`, `:334`)
- Test: `tests/nfe-xml-core.test.js` (depois dos protegidos)

**Interfaces:**
- Consumes: os `det` e o `ICMSTot` já gerados (`itens`, `icmsTot.xml`); leitor `cents` de `conferirTotais`.
- Produces: `NfeXmlCore.conferirNota(dets: string[], icmsTotXml: string) -> string[]`. Lê de cada `det`: `<prod><vProd>`, `<prod><vDesc>`, `<II><vII>` (ausente = 0), `<vICMSDeson>` só quando o mesmo grupo traz `<indDeduzDeson>1</indDeduzDeson>`, `<vICMSST>`, `<vICMSMonoReten>`, `<vFCPST>`, `<vFrete>`, `<vSeg>`, `<vOutro>`, `<vIPI>`, `<vIPIDevol>`, `<vPIS>` dentro de `PISST` só com `<indSomaPISST>1</indSomaPISST>` e `<vCOFINS>` dentro de `COFINSST` só com `<indSomaCOFINSST>1</indSomaCOFINSST>`. Compara `ICMSTot/vProd` com a soma dos `vProd` (564), `vDesc` (537), `vII` (601) e `vNF` com `vProd − vDesc − vICMSDeson(deduz) + vST + vFCPST + vICMSMonoReten + vFrete + vSeg + vOutro + vII + vIPI + vIPIDevol + vPISST(soma) + vCOFINSST(soma)` (610), usando os valores **do `ICMSTot`** para os termos que ele traz e os dos `det` para os condicionais.

- [ ] **Step 1: Testes que falham** (mensagens exatas; fixtures: as mesmas dos testes de `conferirTotais`, e uma nota gerada por `montar` com os termos; `x` = valor lido, `y` = valor esperado, ambos com `R$` e vírgula):
  - `conferirNota: nota íntegra` → `[]` para: venda simples; com IPI, ST, FCP ST, frete, seguro e outros; com `indDeduzDeson 0` e `1` (desoneração); com PISST/COFINSST `indSoma` 0 e 1; com devolução (`vIPIDevol`).
  - `564`: `ICMSTot/vProd` mudado de `100.00` para `100.01` → `Total da nota: o total dos produtos (vProd, R$ 100,01) difere da soma dos itens (R$ 100,00) (rejeição 564). Erro interno do sistema; avise o suporte.`
  - `537`: `vDesc` do total mudado → `Total da nota: o total de descontos (vDesc, R$ x) difere da soma dos itens (R$ y) (rejeição 537). Erro interno do sistema; avise o suporte.` (valores do teste).
  - `601`: `ICMSTot/vII` `1.00` com nenhum `vII` nos itens → `Total da nota: o total do imposto de importação (vII, R$ 1,00) difere da soma dos itens (R$ 0,00) (rejeição 601). Erro interno do sistema; avise o suporte.`
  - `610`: `vNF` do total +0,01 → `Total da nota: o valor da nota (vNF, R$ x) difere da fórmula oficial (R$ y) (rejeição 610). Erro interno do sistema; avise o suporte.`; mutação que só vale com a condição: trocar `indDeduzDeson` de 1 para 0 no `det` sem mexer no total aciona a 610; trocar `indSomaPISST` de 1 para 0 idem.
  - `montar` com nota íntegra não devolve nenhuma dessas mensagens (as suítes existentes seguem verdes).
- [ ] **Step 2: Rodar** `node --test tests/nfe-xml-core.test.js` → FAIL (só os novos).
- [ ] **Step 3: Implementar** `conferirNota` e a chamada (`add` de cada mensagem). `conferirTotais` não muda de contrato.
- [ ] **Step 4: Rodar** `npm test` → PASS; comando do md5 → `bb0f062bf70e62658fa706ccbe1e86a9` nas duas saídas.
- [ ] **Step 5: Commit** `feat(nfe-p5): confere 564, 537, 601 e 610 contra o XML gerado`, `git add js/nfe-xml-core.js tests/nfe-xml-core.test.js`.

### Task 7: Conferir `vItem` e `vNFTot` (1105 e 1094)

**Files:**
- Modify: `js/nfe-xml-core.js` (nova `conferirVItem` ao lado de `conferirNota`; exportar; chamada em `montar` após a da Task 6)
- Test: `tests/nfe-xml-core.test.js` (depois dos protegidos)

**Interfaces:**
- Consumes: Task 5 (`<vItem>` nos `det`, `<vNFTot>` no total); Task 6 (mesmo leitor das parcelas por `det`).
- Produces: `NfeXmlCore.conferirVItem(dets: string[], totalXml: string) -> string[]`: por `det` com `<vItem>`, compara com a soma das mesmas parcelas da Task 6 **lidas do próprio `det`** (1105, com `<i>` = atributo `nItem`); com `<vNFTot>` no `total` compara com a soma exata dos `vItem` lidos (1094). Sem `vItem` e sem `vNFTot` (nota sem emissão) → `[]`: ausência nunca é erro aqui (1137 e 1004 valem por construção).

- [ ] **Step 1: Testes que falham**:
  - `conferirVItem: nota íntegra` (empresa com `informar_vitem` ligado) com `gIBSCBS` em 2026 (as notas da Task 5, inclusive 50 itens, ST/IPI/frete/desconto, PISST/COFINSST `indSoma` 0 e 1, `indDeduzDeson` 0 e 1, finalidade 5) → `[]`.
  - `1105`: `<vItem>` do item 2 mudado → `Item 2: o valor total do item (vItem, R$ x) difere da soma dos valores que o compõem (R$ y) (rejeição 1105). Erro interno do sistema; avise o suporte.`; item 1 intacto não gera mensagem; dois itens adulterados geram duas mensagens, em ordem.
  - `1094`: `<vNFTot>` do total +0,01 → `Total da nota: vNFTot (R$ x) difere da soma dos vItem (R$ y) (rejeição 1094). Erro interno do sistema; avise o suporte.`
  - `conferirVItem: sem vItem nem vNFTot` (nota sem `gIBSCBS`, nota de 2027 com `gIBSCBS`, nota com importação) → `[]` (Review Focus).
  - `montar` em 2027 com `gIBSCBS` devolve `ok: true` e XML sem `vItem`/`vNFTot` (confirma que a conferência não reclama de ausência).
- [ ] **Step 2: Rodar** `node --test tests/nfe-xml-core.test.js` → FAIL (só os novos).
- [ ] **Step 3: Implementar** `conferirVItem` reaproveitando o leitor de parcelas da Task 6 (extrair a função comum em vez de copiar); chamada em `montar`.
- [ ] **Step 4: Rodar** `npm test` → PASS; comando do md5 → `bb0f062bf70e62658fa706ccbe1e86a9`; subir o servidor e rodar os e2e `nfe-envio nfe-danfe nota-do-pedido nota-reforma nota-exterior` → PASS (flaky à parte); parar o servidor.
- [ ] **Step 5: Commit** `feat(nfe-p5): confere vItem e vNFTot do proprio sistema (1105 e 1094)`, `git add js/nfe-xml-core.js tests/nfe-xml-core.test.js`.

### Task 8: Documentação, pendências, cache-bust e verificação final

**Files:**
- Modify: `FUNCIONALIDADES_SCTECH.txt` (nova entrada logo depois da entrada "Transporte e despesas da NF-e (parte 4b)"), `docs/superpowers/pendencias-gerais.md`, cache-bust em todas as ocorrências de `?v=20261263a` (as 20 páginas `.html`, `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`, `tests/cnpj-paginas.test.js`)
- Test: `npm test` e a suíte e2e completa

**Interfaces:**
- Consumes: tudo acima. Produces: nada.

- [ ] **Step 1: Documentação.** `FUNCIONALIDADES_SCTECH.txt`: entrada "Validação cruzada, vItem e vNFTot da NF-e (parte 5)" (vItem/vNFTot emitidos em nota com IBS/CBS emitida antes de 01/01/2027, a partir daí não; nota com item de importação não emite; conferência dos totais 564/537/601/610/1105/1094 como erro interno; regras 255, 321 com exceção de CFOP, 864, 794 e 316; nota sem IBS/CBS idêntica à de antes; NÃO existe: fórmula de 2027, 1137/1004 como bloqueio, 869 com `vNFTot`, limites por UF, 269/678, 805, CFOP × finalidade, CEST × NCM, cBenef por UF, cClassTrib × regime). `docs/superpowers/pendencias-gerais.md`: retirar as linhas de `vItem`/`vNFTot` da parte 5 (as que citam "parte 5" nas seções da 3c4, 3c3 e das decisões/perguntas, hoje `:214`, `:233`, `:300`, `:311`, `:318`; localizar com `grep -n "vItem" docs/superpowers/pendencias-gerais.md`) e abrir a seção "Parte 5" com: **decisão datada** (emitir `vItem`/`vNFTot` pelo `dhEmi` antes de 2027 com a fórmula de 2026 e não emitir de 2027 em diante; **decidir até 29/03/2027 (homologação) / 26/04/2027 (produção)** com o contador); contador: fórmula de 2027 (possível dupla contagem de `vIBS`/`vCBS`/`vIS`), corte pelo `dhEmi`, nota com importação, finalidades 5/6, 869 com `vNFTot`; NÃO CONFIRMADO: 321 com algum ou todos os itens na lista, 794 redundante com a tabela `ind_pres`, 269/678, 805, limites por UF (417/418/628/935), 1137/1004/865/866 com `vNFTot` (vigência 2027), CFOP × finalidade, CEST × NCM, cBenef por UF, cClassTrib × regime; as sete Resoluções deste plano.
- [ ] **Step 2: Cache-bust** por script node (lê e grava utf8 preservando CRLF; troca `20261263a` por `20261264a` em todos os arquivos que o contêm, inclusive os três de Global Constraints): `grep -rl "20261263a" . --include=*.html --include=*.js` antes lista os arquivos e **depois deve dar vazio** (fora `node_modules`); `20261264a` aparece nas 20 páginas e a tag de `nfe-validacao-core.js` nas cinco páginas.
- [ ] **Step 3: Verificação.** `npm test` → PASS (total = linha de base + novos, 0 falhas); `node --test tests/cnpj-paginas.test.js tests/cnpj-campos.test.js` → PASS; o comando do md5 dos protegidos com `<BASE>` = `8fd2c9f` e `HEAD` → `bb0f062bf70e62658fa706ccbe1e86a9` nas duas saídas; subir o servidor (porta 4771) e rodar a suíte e2e **completa** (`<spec>` vazio; `--workers=4`; reexecutar os falhos antes de aceitar como flaky conhecido) → sem falhas fora dos flaky listados; parar o servidor.
- [ ] **Step 4: Commit** `docs(nfe-p5): funcionalidades, pendencias e cache-bust da validacao cruzada`, `git add FUNCIONALIDADES_SCTECH.txt docs/superpowers/pendencias-gerais.md` e os arquivos do cache-bust (um `git add` por caminho listado pelo `grep` do Step 2).

---

## Self-review

- **Cobertura do spec:** objetivo 1 (Tasks 2 e 5), objetivo 2 (Task 7), objetivo 3 (Task 6), objetivo 4 (Tasks 3 e 4), objetivo 5 (mensagens exatas nas Tasks 3, 6 e 7), objetivo 6 (Task 1 pino, md5 nas Tasks 2 a 8). Fórmula e vigência com fronteira −03:00 (Task 2), importação sem emissão (Task 5), posição no XSD (Task 5), onde vive cada verificação (Tasks 2, 3, 6, 7), NÃO CONFIRMADO só vira pendência (Task 8), testes do spec (tabela por parcela, cada regra com e sem erro, mutações, sha256, e2e só ajustado) e foco da revisão 1 a 8 (1: Tasks 2 e 5; 2: Task 5; 3 e 4: Tasks 2, 5 e 6; 5 e 6: Tasks 2 e 5; 7: Task 1; 8: Task 3). Pendências e decisões do desenvolvedor: Task 8.
- **Step scan:** nenhum corpo de função escrito; valores do spec (códigos, textos, fronteira `2026-12-31T23:59:00-03:00` × `2027-01-01T00:00:00-03:00`, termos da fórmula, posição no XSD) estão nos testes. Os pinos `sha256` dependem do código atual e são capturados na Task 1, não inventados.
- **Consistência de tipos:** `NfeCalculoCore.vItem(l) -> number`, `vigenciaVItem(dhEmi) -> boolean`, `NfeValidacaoCore.validarCruzadas({...}) -> string[]`, `NfeXmlCore.conferirNota(dets, icmsTotXml)` e `conferirVItem(dets, totalXml)` com os mesmos nomes nas Tasks 2 a 7; `NV` é o apelido interno de `NfeValidacaoCore` em `nfe-xml-core.js`.
- **Ordem das tags:** a tag de `nfe-validacao-core.js` entra na Task 4, a mesma em que `nfe-xml-core.js` passa a chamá-la; `nfe-calculo-core.js` já está em todas as páginas.
- **Proporção:** plano maior que o spec porque o spec não traz os testes; sem código de implementação.
- **Review Focus:** cada linha tem teste na task citada (Task 3: 254/255 mista, 864 só com refNFP/refECF/refCTe, CFOP com ponto; Task 5: finalidade 5/6, desconto total; Task 5 e 7: 2027 sem reclamação; Task 3: 316 com `refCTe`).
