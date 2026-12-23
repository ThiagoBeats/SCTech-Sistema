# NFS-e — IBS/CBS na DPS 1.02 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The NFS-e DPS becomes `versao="1.02"` (with `finNFSe`, `indDest` and the `IBSCBS` group driven by the accountant's configuration), is validated against the official XSD 1.02 in the tests and in the local server before signing, and the DANFSe shows the IBS/CBS computed by the Sefin.

**Architecture:** A new pure core `js/nfse-ibscbs-core.js` decides if the group goes, validates CST/cClassTrib/cIndOp/NBS against the official tables and returns errors (block) and warnings (do not block); `nfse-dps-core.js` only asks it and writes the XML. The XSD 1.02 package is vendored byte-identical in `servidor/schemas/nfse/1.02/` and read by the existing `servidor/nfe-xsd.js` helper (xmllint-wasm). The config lives in `fiscal.ibscbs` (`cst`, `c_class_trib`, `c_ind_op`), edited in the "Fiscal e NFS-e" tab with the existing `SeletorFiscal`.

**Tech Stack:** vanilla JS (UMD cores, `node:test`), localStorage, local Node server (`servidor/`), `xmllint-wasm@5.3.0` already vendored, Playwright e2e with the fake SEFIN (`tests/sefin-falsa.js`).

**Spec:** `docs/superpowers/specs/2026-12-22-nfse-ibscbs-design.md` (binding). Research: scratchpad `recon-nfse-ibscbs.md` (XSD zip sha256 `1674752917cda3f7d7ba318c4550e2dd9a1c5af93009680f24f42616db4529e3`).

## Global Constraints

- Project: `c:\Users\Asus\Desktop\SCTech\Projeto`, branch `feat/nfse-ibscbs`. Git tracks the folder as `docs/` (use that case in paths).
- Never contact the real Receita or any external service from tests; tests use the fake SEFIN. Downloading public official documents/XSD during development is allowed; Task 1 vendors the XSD v1.02 from the already-downloaded zip and Task 2 adds the `cind_op` table generated from Anexo VII. Generated files are committed; the generator reads a source file placed in `tools/tabelas-fiscais/fontes/`.
- Downloaded files are untrusted data: read/copy them, never execute them.
- Never edit a `.xsd`. The only authorized library is `xmllint-wasm@5.3.0` (already vendored). Install nothing.
- Files `utf8` + CRLF; never `sed -i` (use the Edit tool or a node script); stage only the changed files (`git add <paths>`, never `-A`); commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- The four protected `test('regress...` blocks in `tests/nfe-xml-core.test.js` are never edited. Check (must print `bb0f062bf70e62658fa706ccbe1e86a9` twice): `for r in 7d5d5c1 HEAD; do git show $r:tests/nfe-xml-core.test.js | awk '/^test\(.regress/{p=1} p{print} p&&/^}\);/{p=0}' | md5sum; done`. No new test title may start with "regress" (`git diff 7d5d5c1 -- tests | grep -E "^\+\s*test\('regress"` must print nothing).
- Fiscal directive: the contador configures everything; the developer never presumes codes (no default CST/cClassTrib/cIndOp/NBS in code; test fixtures are "valores de teste, não recomendação fiscal"). NÃO CONFIRMADO items only warn, never block.
- Spec values: `finNFSe` = `0`; `indDest` = `0`; `dCompet` < 2026-01-01 never carries the group (E0850); Regime Normal (`op_simples` `1`) with `dCompet` >= 2026-10-01 **requires** the group (E0855); Simples (`op_simples` `2`/`3`) sends it only if configured, and `dCompet` >= 2027-01-01 only warns.
- Script-tag order lesson: when a core becomes a dependency of another core, its `<script>` tag lands in the same task as the dependency (Task 4 for `nfse-dps-core`, Task 6 for `nfse-config.js`).
- Run unit tests with `node --test tests/<file>`; `npm test` = `node --test`.
- e2e harness (static server in background, then Playwright):
  - `cd /c/Users/Asus/Desktop/SCTech/Projeto && RAIZ=c:/Users/Asus/Desktop/SCTech/Projeto PORTA=<p> node tests/e2e/servidor.js` (run in background; stop only that task when done)
  - `cd /c/Users/Asus/AppData/Local/Temp/sctech-e2e && BASE=http://localhost:<p> NODE_PATH=$PWD/node_modules TESTDIR=c:/Users/Asus/Desktop/SCTech/Projeto/tests/e2e npx playwright test -c repo.config.js --workers=4 --reporter=line <specs>`
- Last task bumps cache-bust `20261265a` → `20261266a`.

## Review Focus

1. **Midnight boundary** (`dCompet` is the Brasília day from `dataHora`): a DPS made at 23:30 on 2026-09-30 is not mandatory, at 2026-10-01 it is; same for Simples at 2026-12-31 vs 2027-01-01. Pinned in Task 3 (core) and Task 4 (builder).
2. **Stale cClassTrib after the CST changes** in the config screen: the user must never save a cClassTrib that no longer starts with the CST. The UI clears it; the core reports E0959 anyway. Pinned in Tasks 3 and 6.
3. **Table missing/not loaded** (script failed, old page cache): never validates as correct; reports "Não foi possível carregar a tabela ..." and blocks only when the group is required or configured. Pinned in Task 3.
4. **Old saved `fiscal` without `ibscbs`** (every existing customer): `normalizar` gives empty defaults, nothing crashes, Simples keeps emitting as today. Pinned in Task 3.
5. **XSD rejects what the builder allowed** (e.g. tomador name > 300, control chars, bad `Id`): the server answers `400 xml_invalido` with the XSD message, the number is not locked and nothing goes to the Receita. Pinned in Task 5.

---

### Task 1: Vendor the XSD v1.02 and teach the validator about it

**Files:**
- Create: `servidor/schemas/nfse/1.02/{CNC_v1.00,DPS_v1.02,NFSe_v1.02,evento_v1.02,pedRegEvento_v1.02,tiposCnc_v1.02,tiposComplexos_v1.02,tiposEventos_v1.02,tiposSimples_v1.02}.xsd`, `servidor/schemas/nfse/1.02/xmldsig-core-schema.xsd`, `servidor/schemas/nfse/1.02/LEIA-ME.txt`
- Modify: `servidor/nfe-xsd.js:21-31` (`ESQUEMAS`), header comment of the same file
- Test: `tests/nfse-xsd.test.js` (new)

**Interfaces:**
- Consumes: `validar(xml, esquema)` and `ESQUEMAS` from `servidor/nfe-xsd.js` (unchanged contract `{ ok, erros:[{linha,mensagem}] }`).
- Produces: `validar(xml, 'dps102')` against `DPS_v1.02.xsd` and `validar(xml, 'nfse102')` against `NFSe_v1.02.xsd` (used by Tasks 4, 5, 7).

- [ ] **Step 1: Vendor the files.** In PowerShell expand the zip (path in the recon, `nfse-ibscbs/xsd-v102/esquemas-xsd-v1.02-20261208.zip`) into a new empty scratchpad folder; confirm `sha256sum` of the zip equals the value in the header; copy the 10 `.xsd` of `x/1.02/` into `servidor/schemas/nfse/1.02/` and confirm each with `cmp` against the extracted file. `LEIA-ME.txt` (same style as `servidor/schemas/nfe/LEIA-ME.txt`): origin URL `https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual/esquemas-xsd-v1.02-20261208.zip/@@download/file`, download date 22/12/2026, zip sha256, "nenhum arquivo foi alterado", "para atualizar: baixe o pacote novo e copie por cima; reconferir depois da Release 4 (24/12/2026) que deve trazer os campos do Simples; nunca editar".

- [ ] **Step 2: Write the failing test** `tests/nfse-xsd.test.js`. A local `dps(trocas)` returns a minimal valid DPS 1.02 string (MEI: `opSimpNac` 2, `totTrib/indTotTrib` 0, tomador CPF with `end/endNac`, `serv` with `cTribNac` `140101`, `vServ` `100.00`, ordem do XSD: `tpAmb dhEmi verAplic serie nDPS dCompet tpEmit finNFSe cLocEmi prest toma indDest serv valores`). Tests:
```js
test('XSD NFS-e 1.02: os 10 arquivos vendorizados são os oficiais (sha256 fixo, nunca editar)', () => {
    // SHA = { 'DPS_v1.02.xsd': '<sha256 impresso no Step 1>', ... } para os 10 arquivos
    for (const [nome, sha] of Object.entries(SHA)) assert.strictEqual(sha256(fs.readFileSync(path.join(DIR, nome))), sha, nome);
    assert.strictEqual(fs.readdirSync(DIR).filter(f => f.endsWith('.xsd')).length, 10);
});
test('dps102: DPS 1.02 mínima válida passa', async () => { const r = await validar(dps(), 'dps102'); assert.deepStrictEqual(r.erros, []); assert.strictEqual(r.ok, true); });
test('dps102: IBSCBS com CST e cClassTrib passa', async () => { /* dps({ ibs: '<IBSCBS><cIndOp>020201</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS>' }) -> ok true */ });
test('dps102: versao 1.01 é recusada', async () => { const r = await validar(dps({ versao: '1.01' }), 'dps102'); assert.strictEqual(r.ok, false, 'versao 1.01 deveria falhar'); });
test('dps102: sem finNFSe é recusada', async () => { const r = await validar(dps({ semFin: true }), 'dps102'); assert.strictEqual(r.ok, false, 'sem finNFSe deveria falhar'); assert.ok(r.erros.length > 0); });
test('dps102: CNPJ do prestador com letras passa (TSCNPJ aceita [0-9A-Z]{14})', async () => { /* prest CNPJ 12ABC34501DE35 -> ok true */ });
test('nfse102: esquema carrega (NFS-e sem conteúdo é recusada, não erro de esquema)', async () => { const r = await validar('<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"/>', 'nfse102'); assert.strictEqual(r.ok, false); });
```
- [ ] **Step 3: Run** `node --test tests/nfse-xsd.test.js`. Expected: FAIL (`Esquema desconhecido: dps102`) on the validator tests; the sha256 test passes.
- [ ] **Step 4: Implement** two entries in `ESQUEMAS`: `dps102: { pasta: 'nfse/1.02', arquivo: 'DPS_v1.02.xsd' }`, `nfse102: { pasta: 'nfse/1.02', arquivo: 'NFSe_v1.02.xsd' }`; update the header comment (list the new keys; "NFS-e 1.02: DPS e NFS-e"). `carregar(pasta)` already joins the path, nothing else changes.
- [ ] **Step 5: Run** `node --test tests/nfse-xsd.test.js tests/nfe-xsd.test.js`. Expected: all PASS.
- [ ] **Step 6: Commit**
```bash
git add servidor/schemas/nfse servidor/nfe-xsd.js tests/nfse-xsd.test.js
git commit -m "feat(nfse-ibscbs): XSD 1.02 da NFS-e vendorizado e validador dps102/nfse102" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Table `cind_op` (Anexo VII v1.03.00)

**Files:**
- Create: `tools/tabelas-fiscais/fontes/cindop-anexo-vii-v1.03.00.xlsx` (copy of `nfse-ibscbs/anexo-vii/anexovii-indop-v1-03-00-nt009.xlsx`), `tools/tabelas-fiscais/gerar-cindop.js`, `js/tabelas-fiscais/cind_op.js` (generated), `tests/tabelas-fiscais-cindop.test.js`
- Modify: `js/tabelas-fiscais-core.js:15-22` (`TITULOS.cind_op: 'Indicador da operação (cIndOp)'`), `js/tabelas-fiscais/_metas.js` (regenerated by `escreverTabela`), `docs/tabelas-fiscais-atualizar.md` (row in the manual-sources table), `tests/nota-operacao-core.test.js` (the `['', '123456', '000000']` list near `:458`), `tests/nfe-xml-core.test.js:1497-1507` (only the non-protected cIndOp literals `123456`/`000000` → `010101`)
- Pattern: `tools/tabelas-fiscais/gerar-tband.js` (same `montar`/`maisRecente`/`gerar` shape, `comum.escreverTabela`).

**Interfaces:**
- Consumes: `lerXlsx` (`tools/xlsx-min.js`), `comum.escreverTabela/exigirColunas/textoPuro`.
- Produces: `gerar-cindop.js` exports `{ montar(linhas), gerar(opcoes), REGRA, URL_LISTA }`, `REGRA = { formato: /^\d{6}$/, minimo: 30 }`. Table `TabelasFiscais.cind_op.itens[]` item = `{ codigo, descricao, tipo, caracteristica, local_fornecimento, dispositivo, observacao, ind_nfe, ind_nfse, ind_nfse_via, local_incid_ibs }`; the `ind_*` keep the published value (`'S'` or `''`). `descricao` = `tipo + ' — ' + caracteristica`. **All 40 rows are kept** (see Decision 2); consumers of the NFS-e filter `ind_nfse === 'S'`.

- [ ] **Step 1: Failing test** `tests/tabelas-fiscais-cindop.test.js`:
```js
test('montar: indNFSe S vira ind_nfse S; sem marca fica vazio; descricao junta tipo e característica', ...)   // linhas sintéticas com o cabeçalho oficial
test('montar: cabeçalho sem a coluna indNFSe falha nomeando a coluna', () => assert.throws(() => g.montar(...), /indNFSe/));
test('montar: código com menos de 6 dígitos falha na validação da tabela', ...);
test('gerar: lê a fonte oficial e escreve cind_op igual ao arquivo versionado (40 itens, 28 com indNFSe)', ...); // mesmo molde do teste do tband em tests/tabelas-fiscais-cest-cfop-tpag.test.js:120-145
test('cind_op oficial: 020201 é de NFS-e e a localidade de incidência é a do imóvel', () => {
    const i = require('../js/tabelas-fiscais/cind_op.js').itens.find(x => x.codigo === '020201');
    assert.strictEqual(i.ind_nfse, 'S'); assert.strictEqual(i.local_incid_ibs, 'Localidade do Imóvel');
});
test('TITULOS e _metas incluem cind_op', ...);
```
Confirm the counts 40/28 with `node -e` on the xlsx (header row + 40 data rows + 1 empty row) before pinning.
- [ ] **Step 2: Run** `node --test tests/tabelas-fiscais-cindop.test.js`. Expected: FAIL (`Cannot find module ... gerar-cindop`).
- [ ] **Step 3: Implement** `gerar-cindop.js`: source = most recent `cindop-anexo-vii-vX.XX.XX.xlsx` in `fontes/`; first sheet; header row required columns `Código indOp`, `Tipo de operação`, `Característica do fornecimento`, `Local do fornecimento a ser identificado no DFe`, `Dispositivo Legal: LC 214/2025`, `Observação`, `indNFe`, `indNFSe`, `indNFSe Via`, `NFSeLocIncidIBS`; skip empty rows; meta `{ titulo: TITULOS.cind_op, fonte: 'Comitê Gestor da NFS-e Nacional - Anexo VII (indicador da operação, cIndOp), v1.03.00 (fontes/<arquivo>)', url: 'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc', ato_ou_versao: 'NT 009 - Anexo VII v1.03.00', gerador: 'gerar-cindop' }`. It must run offline (read-only, ignores `--local`). Add `TITULOS.cind_op`. Run `node tools/tabelas-fiscais/gerar-cindop.js`.
- [ ] **Step 4: NF-e side effect.** `js/nota-operacao-core.js:414-425` already validates `cIndOp` when the table exists, so the new table starts rejecting unknown cIndOp on the NF-e (this closes the pendência at `docs/superpowers/pendencias-gerais.md:234`). Run `node --test tests/nota-operacao-core.test.js tests/nfe-xml-core.test.js tests/nota-pedido-core.test.js`; for each failure caused only by the literal `123456` as a "valid" cIndOp, replace it by `010101` (exists in the table). Never touch the four protected blocks (run the md5 check from Global Constraints).
- [ ] **Step 5: Run** `node --test tests/tabelas-fiscais-cindop.test.js tests/tabelas-fiscais-geradores.test.js tests/tabelas-fiscais-core.test.js tests/nota-operacao-core.test.js tests/nfe-xml-core.test.js`. Expected: PASS; md5 check prints `bb0f062bf70e62658fa706ccbe1e86a9` twice.
- [ ] **Step 6: Commit** (stage the xlsx, generator, generated table, `_metas.js`, `tabelas-fiscais-core.js`, doc, the three test files) — `feat(nfse-ibscbs): tabela cind_op gerada do Anexo VII v1.03.00`.

---

### Task 3: `fiscal.ibscbs` and the decision core `nfse-ibscbs-core.js`

**Files:**
- Modify: `js/nfse-config-core.js:40-56` (`padrao`) and `:67-123` (`normalizar`)
- Create: `js/nfse-ibscbs-core.js`
- Test: `tests/nfse-ibscbs-core.test.js` (new), `tests/nfse-config-core.test.js` (add; fix any assertion that pins the whole normalized shape)

**Interfaces:**
- Consumes: tables `cst_ibscbs` (`ind_gIBSCBS`, `ind_gDif`), `cclasstrib` (`cst`, `ind_nfse`, `ind_gTribRegular`, `ind_gCredPresOper`, `inicio`, `fim`), `cind_op` (`ind_nfse`). In Node by `require('./tabelas-fiscais/<nome>.js')`, in the browser by `raiz.TabelasFiscais[nome]` (same lookup as `itensDe` in `js/nota-operacao-core.js:209`).
- Produces:
  - `NfseConfigCore.padrao().ibscbs` / `normalizar(f).ibscbs` = `{ cst: '', c_class_trib: '', c_ind_op: '' }` (digits only, cut at 3/6/6).
  - `NfseIbscbsCore.avaliar({ fiscal, dCompet, tabelas? }) -> { vai: boolean, obrigatorio: boolean, grupo: { cst, cClassTrib, cIndOp } | null, erros: string[], avisos: string[] }`; `fiscal` is normalized inside (`NfseConfigCore.normalizar`); `dCompet` is `'AAAA-MM-DD'`; `tabelas` (optional, tests) overrides `{ cst_ibscbs, cclasstrib, cind_op }`.
  - `NfseIbscbsCore.exigeCIndOp(cst, tabelas?) -> true | false | null` (null = CST not in the table), `NfseIbscbsCore.classesDoCst(cst) -> item[]` (cClassTrib of that CST with `ind_nfse === '1'`), `NfseIbscbsCore.cindOpsDaNfse() -> item[]` (`ind_nfse === 'S'`), `NfseIbscbsCore.DATAS = { inicio: '2026-01-01', obrigatorio_normal: '2026-10-01', simples: '2027-01-01' }`.

Rules of `avaliar` (the tests below pin them): `vai`/group only when `dCompet >= DATAS.inicio` and (configured, i.e. any of the three fields filled, or `obrigatorio`); `obrigatorio = op_simples === '1' && dCompet >= obrigatorio_normal`; required + not configured → the E0855 error and `vai:false`; any error → `vai:false`, `grupo:null`. Errors (block): CST not 3 digits / not in table; cClassTrib not 6 digits / not in table / not starting with the CST (E0959); cIndOp missing when `ind_gIBSCBS === '1'` (E0860), present when `'0'` (E0859), not in `cind_op` with `ind_nfse 'S'`; `servico.c_nbs` empty (E0322); a table that cannot be read. Warnings (do not block): cClassTrib with `ind_nfse !== '1'` (E0958, NÃO CONFIRMADO), cClassTrib/CST that requires a subgroup the system does not build (`ind_gTribRegular` E0965, `ind_gCredPresOper` cCredPres, CST `ind_gDif` E0972), cClassTrib outside its validity at `dCompet`, Simples with `dCompet >= DATAS.simples`, `dCompet < DATAS.inicio` with a configured group.

- [ ] **Step 1: Write the failing tests.** Fixture: `F(op, ib, nbs)` = `NfseConfigCore.normalizar({ op_simples: op, servico: { c_trib_nac: '140101', c_nbs: nbs === undefined ? '101065000' : nbs }, ibscbs: ib })`; `OK_IB = { cst: '000', c_class_trib: '000001', c_ind_op: '020201' }`. In `tests/nfse-ibscbs-core.test.js` (exact messages):
```js
const MSG_E0855 = 'Configuração fiscal: informe o CST, a classificação tributária (cClassTrib) e, se pedido, o indicador da operação (cIndOp) do IBS/CBS — obrigatório desde 01/10/2026 (rejeição E0855). Confirme com o contador.';
test('avaliar: Regime Normal em 2026-10-01 sem configuração é obrigatório e bloqueia', () => {
    const r = I.avaliar({ fiscal: F('1', {}), dCompet: '2026-10-01' });
    assert.deepStrictEqual([r.obrigatorio, r.vai, r.grupo], [true, false, null]); assert.deepStrictEqual(r.erros, [MSG_E0855]);
});
test('avaliar: Regime Normal em 2026-09-30 sem configuração não vai e não bloqueia', ...) // obrigatorio false, erros [], avisos []
test('avaliar: Regime Normal configurado em 2026-12-01 monta o grupo', ...) // vai true, grupo { cst:'000', cClassTrib:'000001', cIndOp:'020201' }, erros []
test('avaliar: Simples e MEI sem configuração em 2026-12-01 não vão e não bloqueiam', ...) // op '3' e '2'
test('avaliar: Simples configurado em 2026-12-01 vai', ...)
test('avaliar: Simples em 2027-01-01 avisa os campos do Simples (NT 009 2.4) e não bloqueia', ...)
  // avisos inclui 'Os campos do Simples para o IBS/CBS (NT 009, item 2.4) ainda não estão no leiaute publicado; a nota pode ser recusada. Confirme com o contador.'; erros []; em 2026-12-31 não há esse aviso
test('avaliar: competência de 2025-12-31 nunca leva o grupo (E0850)', ...) // configurado: vai false, grupo null, erros [], avisos ['IBS/CBS não vai na nota: competência anterior a 01/01/2026 (rejeição E0850).']
test('avaliar: CST ou cClassTrib com dígitos errados', ...) // 'IBS/CBS: o CST precisa ter 3 dígitos.' / 'IBS/CBS: o cClassTrib precisa ter 6 dígitos.'
test('avaliar: CST fora da tabela', ...) // cst '999' -> 'IBS/CBS: o CST 999 não existe na tabela oficial (CST IBS/CBS).'
test('avaliar: cClassTrib que não começa pelo CST (E0959)', ...) // cst '000' + '200045' -> 'IBS/CBS: o cClassTrib 200045 não pertence ao CST 000 (rejeição E0959): os 3 primeiros dígitos precisam ser o CST.'
test('avaliar: CST com ind_gIBSCBS 1 exige cIndOp (E0860)', ...) // 'IBS/CBS: o CST 000 exige o indicador da operação (cIndOp) — rejeição E0860.'
test('avaliar: CST 400 não admite cIndOp (E0859) e sem cIndOp vai', ...) // cClassTrib = primeiro da tabela com cst '400'; 'IBS/CBS: o CST 400 não admite o indicador da operação (cIndOp) — rejeição E0859.'; sem cIndOp: vai true, grupo.cIndOp ''
test('avaliar: cIndOp fora da tabela da NFS-e', ...) // '999999' e um código com ind_nfse '' -> 'IBS/CBS: o cIndOp 999999 não existe na tabela de indicadores da NFS-e (Anexo VII).'
test('avaliar: sem NBS bloqueia (E0322)', ...) // F('1', OK_IB, '') -> 'IBS/CBS: informe o código NBS do serviço (9 dígitos) em Serviço padrão — obrigatório quando a nota leva IBS/CBS (rejeição E0322).'
test('avaliar: cClassTrib que exige gTribRegular só avisa e a nota vai', ...) // item achado por ind_gTribRegular === '1'; aviso 'IBS/CBS: a classificação <cod> exige informar a tributação regular (gTribRegular), que o SCTech ainda não monta; a Receita pode recusar a nota (rejeição E0965).'
test('avaliar: CST 510 (gDif) e cClassTrib com crédito presumido só avisam', ...) // textos '(gDif) ... (rejeição E0972)' e '(cCredPres) ...'
test('avaliar: cClassTrib com ind_nfse 0 só avisa (E0958 NÃO CONFIRMADO)', ...) // 000002
test('avaliar: sem as tabelas nunca valida como certo', () => { const r = I.avaliar({ fiscal: F('1', OK_IB), dCompet: '2026-12-01', tabelas: {} }); assert.strictEqual(r.vai, false); assert.ok(r.erros.includes('Não foi possível carregar a tabela CST IBS/CBS. Recarregue a página.')); });
test('classesDoCst e cindOpsDaNfse só devolvem itens de NFS-e', ...)
```
In `tests/nfse-config-core.test.js`: `padrao().ibscbs` deepEqual `{ cst: '', c_class_trib: '', c_ind_op: '' }`; `normalizar({ ibscbs: { cst: ' 0 0 0x0', c_class_trib: '000001999', c_ind_op: '02-02-01' } }).ibscbs` deepEqual `{ cst: '000', c_class_trib: '000001', c_ind_op: '020201' }`; `normalizar({}).ibscbs` and `normalizar(undefined).ibscbs` are the empty default; with `op_simples: '3'` the saved `ibscbs` is kept (not cleared); `validar(RN completo sem ibscbs, { certificado }).faltando` has no item matching `/IBS/` (the charge depends on the note date, so it is not here).
- [ ] **Step 2: Run** `node --test tests/nfse-ibscbs-core.test.js tests/nfse-config-core.test.js`. Expected: FAIL (module missing / `ibscbs` undefined).
- [ ] **Step 3: Implement** `normalizar`/`padrao` in `nfse-config-core.js` (key right after `servico`; `soDig` + `slice`; `limparProibidos` untouched) and `nfse-ibscbs-core.js` (UMD like `nfse-config-core.js`, global `NfseIbscbsCore`, requires `./nfse-config-core.js`). Table titles for the "could not load" message come from the table `meta.titulo` fallback `'CST IBS/CBS'`, `'cClassTrib'`, `'Indicador da operação (cIndOp)'`.
- [ ] **Step 4: Run** the same command. Expected: PASS. Then `node --test tests/nfse-*.test.js` still PASS.
- [ ] **Step 5: Commit** — `feat(nfse-ibscbs): configuração fiscal.ibscbs e núcleo de decisão do IBS/CBS`.

---

### Task 4: DPS 1.02 in `montarDps` (+ page tags + XSD in tests)

**Files:**
- Modify: `js/nfse-dps-core.js` — requires (`:8-10`, add `const ibs = ... NfseIbscbsCore`), `dataHora`/`avisos` moved before the early return (`:195-207`), XML head (`:213-216`), after `</toma>` (`:224-227`), after `</valores>` (`:241-242`), result object (`:243`)
- Modify: `index.html`, `pcp.html`, `financeiro.html`, `pedidos.html` — before `js/nfse-dps-core.js` add `js/tabelas-fiscais/cst_ibscbs.js`, `js/tabelas-fiscais/cclasstrib.js`, `js/tabelas-fiscais/cind_op.js`, `js/nfse-ibscbs-core.js` (keep the existing `?v=20261265a`; bumped in Task 8)
- Create: `tests/nfse-xsd-ajuda.js`, `tests/nfse-ibscbs-paginas.test.js`
- Modify: `tests/nfse-dps-core.test.js` (`:75`, `:80`, `:105`, `:117`, `:124`, `:243` + new tests)

**Interfaces:**
- Consumes: `NfseIbscbsCore.avaliar` (Task 3), `validar(xml,'dps102')` (Task 1).
- Produces: `montarDps` now returns `{ ok, id, xml, avisos, numero, serie, ibgeAjuste, ambiente, ibscbs: { vai, obrigatorio, grupo } }` (`avisos` carries the core's warnings; errors from the core are in `erros` when not ok). `tests/nfse-xsd-ajuda.js` exports `noXsdDps(xml)` (async; asserts `validar(xml,'dps102')` is `{ ok:true, erros:[] }`) and `dpsDe(n, { tpAmb, cnpj, ibscbs })` -> XSD-valid DPS string built by `montarDps` with the `nfse-dps-core.test.js` fixtures (EMPRESA `12345678000195`, PEDIDO3, ME/EPP, município `4106902`, série 1, `Id` = `'DPS4106902' + '2' + cnpj + '00001' + n padded 15`); `tpAmb '1'` uses `ambiente: 'producao'`; another `cnpj` is substituted by string replace in `<prest>` and the `Id` (the XSD does not check the check digit).

XML contract: `<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>…`; `</toma><indDest>0</indDest><serv>`; after `</valores>`: `<IBSCBS>` + (`<cIndOp>x</cIndOp>` if any) + `<valores><trib><CST>x</CST><cClassTrib>x</cClassTrib></trib></valores></IBSCBS>` only when `grupo` exists; `versao="1.02"`. The core's `erros` join the existing `erros` (so they block), its `avisos` go to `avisos`.

- [ ] **Step 1: Failing tests.** Update the existing assertions: `:75` becomes `versao="1.02"`; `:80` order list gets `'<finNFSe>'` after `'<tpEmit>'` and `'<indDest>'` after `'<toma>'`; the four Regime Normal tests (`:105,:117,:124,:243`) get `ibscbs: OK_IB` and `servico.c_nbs: '101065000'` in their `base({...})` (otherwise they now correctly fail with E0855). New tests:
```js
test('montarDps 1.02: finNFSe 0 depois do tpEmit e indDest 0 depois do toma', () => {
    const x = montar().xml;
    assert.ok(x.includes('<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>4106902</cLocEmi>'));
    assert.ok(x.includes('</toma><indDest>0</indDest><serv>'));
});
test('montarDps Simples sem configuração: sem IBSCBS', () => assert.ok(!montar().xml.includes('<IBSCBS>')));
test('montarDps Regime Normal configurado: IBSCBS logo depois de valores', () => {
    assert.ok(montar({}, RN(OK_IB)).xml.includes('</valores><IBSCBS><cIndOp>020201</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS></infDPS></DPS>'));
});
test('montarDps CST 400 sem cIndOp: IBSCBS sem cIndOp', ...)   // '</valores><IBSCBS><valores><trib><CST>400</CST><cClassTrib>' + cc + '</cClassTrib></trib></valores></IBSCBS>'
test('montarDps Regime Normal sem configuração em 2026-12-01 bloqueia (E0855)', () => { const r = montar({}, RN({})); assert.strictEqual(r.ok, false); assert.ok(r.erros.includes(MSG_E0855)); });
test('montarDps Regime Normal em 2026-09-30 (23:30 em Brasília) sem configuração segue sem grupo', () => { /* agora: new Date('2026-10-01T02:30:00Z') => dCompet 2026-09-30 */ assert.strictEqual(r.ok, true); });
test('montarDps Regime Normal à 00:10 de 2026-10-01 em Brasília passa a exigir', () => { /* agora: new Date('2026-10-01T03:12:00Z') */ assert.strictEqual(r.ok, false); });
test('montarDps Simples em 2027-01-01: vai, com aviso dos campos do Simples', () => { assert.strictEqual(r.ok, true); assert.ok(r.avisos.some(a => /NT 009, item 2\.4/.test(a))); });
test('montarDps sem NBS e com grupo: E0322 bloqueia', ...)
test('DPS 1.02 gerada passa no XSD oficial (MEI, ME/EPP, Normal sem grupo em 2026-09, Normal com grupo)', async () => { for (const x of [...]) await noXsdDps(x); });
```
`tests/nfse-ibscbs-paginas.test.js`: for each of `index pcp financeiro pedidos`, read the `.html`; assert `i('js/nfse-ibscbs-core.js') < i('js/nfse-dps-core.js')`, and the three table scripts exist, with message `nome + '.html: nfse-ibscbs-core antes do nfse-dps-core'`.
- [ ] **Step 2: Run** `node --test tests/nfse-dps-core.test.js tests/nfse-ibscbs-paginas.test.js`. Expected: FAIL (still 1.01, tags missing).
- [ ] **Step 3: Implement** in `montarDps` + the four pages + the helper file. The result's `ibscbs` is `{ vai, obrigatorio, grupo }` straight from `avaliar`.
- [ ] **Step 4: Run** `node --test tests/nfse-dps-core.test.js tests/nfse-ibscbs-paginas.test.js tests/nfse-xsd.test.js tests/nfse-config-core.test.js tests/nfse-envio-core.test.js`. Expected: PASS (if the XSD test finds a builder field that violates 1.02, fix the builder, never the XSD).
- [ ] **Step 5: Commit** — `feat(nfse-ibscbs): DPS 1.02 com finNFSe, indDest e grupo IBSCBS conforme a configuração` (stage the 4 html, the 2 js, the 3 test files).

---

### Task 5: The local server validates the DPS against the XSD before signing

**Files:**
- Modify: `servidor/nfse.js` — `require('./nfe-xsd.js')` (`:8-14`), `erroUso` gets an optional 4th arg merged into `json` (`:20`), validation in `emitirInterno` right after `conferirDps` (`:142-143`, before `donos.set` at `:155`), `rotaEmitir` diag record adds `errosXsd: j.erros_xsd` (`:205`); `servidor/LEIA-ME.txt` (one paragraph in "TESTANDO A NFS-e")
- Modify: `tests/servidor-nfse.test.js` — `dpsXml` (`:23-30`) delegates to `dpsDe` from `tests/nfse-xsd-ajuda.js`; new tests

**Interfaces:**
- Consumes: `validar(xml, 'dps102')` (Task 1), `dpsDe` (Task 4).
- Produces: `POST /api/nfse/emitir` answers `400 { ok:false, erro:'xml_invalido', mensagem, erros_xsd:[{ linha, mensagem }] }` for a DPS outside the XSD (message: `'O XML da DPS não está de acordo com o esquema oficial da NFS-e 1.02: ' + primeiroErro + ' Nada foi enviado à Receita.'`); the client already turns a 400 with `erro` into `nao_enviada` showing `mensagem` (`js/nfse-emissao.js:418`).

- [ ] **Step 1: Failing tests** (add after the existing `so400` block, same `subir/emitir/certificado` helpers):
```js
test('emitir: DPS 1.01 (sem finNFSe e indDest) é recusada com 400 xml_invalido e nada chega à Receita', async () => {
    const A = await subir(); try {
        const sha = await A.certificado();
        const r = await emitir(A, sha, 5, { xml: dpsDe(5).replace('versao="1.02"', 'versao="1.01"').replace('<finNFSe>0</finNFSe>', '') });
        assert.strictEqual(r.status, 400); assert.strictEqual(r.json.erro, 'xml_invalido');
        assert.ok(r.json.erros_xsd.length > 0); assert.match(r.json.mensagem, /esquema oficial da NFS-e 1\.02/);
        assert.strictEqual(A.S.postsNfse(), 0, 'nada deveria ir à Receita');
    } finally { await A.fechar(); }
});
test('emitir: nome do tomador com 301 caracteres quebra o XSD: 400 e o número não fica preso', async () => { /* xml inválido -> 400 xml_invalido; mesmo idDps com xml válido logo depois -> resultado 'autorizada' */ });
test('emitir: DPS 1.02 válida com IBSCBS é assinada e enviada', async () => { /* dpsDe(5, { ibscbs: true }) -> resultado 'autorizada'; A.S.postsNfse() === 1 */ });
```
Existing tests that expect `dps_invalida` (`:229`, `:231`) keep passing because `conferirDps` runs first; the rest of the file keeps its helpers through the new `dpsXml`.
- [ ] **Step 2: Run** `node --test tests/servidor-nfse.test.js`. Expected: FAIL (new tests: DPS 1.01 reaches the fake SEFIN).
- [ ] **Step 3: Implement** the validation (`await nfeXsd.validar(c.xml, 'dps102')`, `ok` → continue; else `erroUso(400, 'xml_invalido', mensagem, { erros_xsd })`, each `mensagem` prefixed `'Esquema oficial da NFS-e (linha N): '`).
- [ ] **Step 4: Run** `node --test tests/servidor-nfse.test.js tests/servidor-nfe.test.js tests/xmldsig.test.js tests/diag-core.test.js`. Expected: PASS.
- [ ] **Step 5: e2e of the existing NFS-e flows** (they now run through the real builder + XSD): start the static server (Global Constraints) and run `nfse-emissao nfse-envio nfse-historico nfse-servico-nfe nfse-diagnostico nfse-config`. Expected: all pass. Stop the server.
- [ ] **Step 6: Commit** — `feat(nfse-ibscbs): servidor valida a DPS no XSD 1.02 antes de assinar` (stage `servidor/nfse.js`, `servidor/LEIA-ME.txt`, `tests/servidor-nfse.test.js`).

---

### Task 6: Config UI (accountant) and emission screen (IBS/CBS line and warnings)

**Files:**
- Modify: `empresa.html` — new card after the "Serviço padrão" card (`:262-285`); before `js/nfse-config.js` (`:722`) add the three table scripts + `js/nfse-ibscbs-core.js` (same task as the core dependency)
- Modify: `js/nfse-config.js` — `lerForm` (`:46-67`), `preencher` (`:99-118`), `atualizar` (`:149-166`), new `montarIbs()`
- Modify: `js/nfse-emissao.js` — `situacao` (`:68-84`), `resumoValores` (`:87-107`), template of `abrir` (`:195-198`: `<div id="ne-avisos">` under `#ne-pendencias`), `atualizar` (`:119-145`)
- Test: `tests/e2e/nfse-ibscbs.spec.js` (new, autosufficient like `nfse-envio.spec.js`: fake SEFIN + real server; browser clock fixed at 01/12/2026), `tests/nfse-ibscbs-paginas.test.js` (add `empresa.html`: `nfse-ibscbs-core.js` before `nfse-config.js`)

**Interfaces:**
- Consumes: `NfseIbscbsCore.avaliar/exigeCIndOp/classesDoCst/cindOpsDaNfse`, `SeletorFiscal.montar(el, { id, tabela, rotulo, valor, filtro, vazio })` (`js/seletor-fiscal.js`), e2e helper `escolherFiscal(page, id, codigo)` (`tests/e2e/ajuda.js:63`).
- Produces: DOM ids `nf-ibs-card`, containers `nf-ibs-cst-box`, `nf-ibs-cclass-box`, `nf-ibs-cind-box` (SeletorFiscal ids `nf-ibs-cst`, `nf-ibs-cclass`, `nf-ibs-cind`; hidden inputs hold the codes), `nf-ibs-situacao`, `nf-ibs-dica`; emission screen ids `ne-avisos` and a `.ne-linha` with key `IBS/CBS`. Saved shape `sc_empresa.fiscal.ibscbs = { cst, c_class_trib, c_ind_op }`.

Behaviour (the accountant chooses; nothing preselected):
- cClassTrib selector `filtro: c => c.cst === cstAtual && c.ind_nfse === '1'`, disabled with `vazio: 'Escolha antes o CST'` while the CST is empty; changing the CST clears `nf-ibs-cclass` and re-mounts it; the cIndOp box is hidden when `exigeCIndOp(cst) === false` (and its value cleared), `filtro: i => i.ind_nfse === 'S'`.
- `nf-ibs-dica` fixed text (no codes, never a default): `'Referência, não é recomendação: o Anexo VIII do Comitê Gestor da NFS-e (correlação item da LC 116 × NBS × cIndOp × cClassTrib) lista os códigos usados em cada serviço, inclusive o item 07.06 (instalação de cortinas). Escolha com o contador; o sistema não preenche nada sozinho.'`
- `atualizar()` calls `avaliar({ fiscal: n, dCompet: <hoje local AAAA-MM-DD> })`: its `erros` join the "⚠️ Falta configurar" list and make `_pronto` false; its `avisos` and the rule text ("Regime Normal: obrigatório desde 01/10/2026" / "Simples: opcional em 2026; obrigatório a partir de 01/01/2027") go to `nf-ibs-situacao`. The config screen date is the browser date; the real gate is `montarDps` (Brasília day).
- Emission screen: `resumoValores` adds `['IBS/CBS', texto]` with texto = `'CST ' + cst + ' · cClassTrib ' + cc + (cIndOp ? ' · cIndOp ' + cIndOp : '') + ' (configurado pelo contador; a Receita calcula os valores)'` when `vai`, `'não informado (opcional neste caso)'` when not required, `'obrigatório e ainda não configurado'` otherwise; `#ne-avisos` lists `dps.avisos` (amber, never disables the button).

- [ ] **Step 1: Failing e2e** `tests/e2e/nfse-ibscbs.spec.js` (copy the boilerplate of `nfse-historico.spec.js:1-110`: `FISCAL_OK` with `op_simples: '1'`, `reg_ap_trib_sn: ''`, `tot_trib: { fed: 1, est: 1, mun: 1 }`, `c_nbs: '101065000'`):
```js
test('Regime Normal sem IBS/CBS: a emissão bloqueia com a mensagem da E0855', ...)
  // #ne-pendencias contém 'obrigatório desde 01/10/2026 (rejeição E0855)'; #ne-emitir disabled; A.S.postsNfse() === 0
test('Regime Normal configurado: o XML da DPS mostra o grupo e a nota é autorizada', ...)
  // fiscal.ibscbs = { cst:'000', c_class_trib:'000001', c_ind_op:'020201' }; #ne-valores contém 'CST 000 · cClassTrib 000001 · cIndOp 020201';
  // #ne-ver-xml -> #ne-xml-pre contém '<finNFSe>0</finNFSe>' e '<CST>000</CST>'; emitir -> #ne-resultado contém 'NFS-e autorizada'; postsNfse() === 1
test('Simples sem configuração: emite sem grupo e sem aviso em dezembro de 2026', ...) // XML sem '<IBSCBS>'; #ne-avisos vazio
test('aba Fiscal: CST filtra os cClassTrib, CST 400 esconde o cIndOp e salvar grava fiscal.ibscbs', ...)
  // empresa.html#fiscal: escolherFiscal(page,'nf-ibs-cst','000'); depois cClassTrib '000001' e cIndOp '020201'; trocar o CST para '400' limpa #nf-ibs-cclass e esconde #nf-ibs-cind-box; salvar -> fiscal.ibscbs.cst === '400'
test('aba Fiscal: Regime Normal sem IBS/CBS lista a pendência e vira Pronta ao configurar', ...) // #nf-situacao-falta contém 'rejeição E0855'; depois de configurar #nf-situacao-ok visível (certificado de teste como em nfse-config.spec.js:168)
```
- [ ] **Step 2: Run** (static server up) `... npx playwright test -c repo.config.js --workers=4 --reporter=line nfse-ibscbs`. Expected: FAIL (elements missing).
- [ ] **Step 3: Implement** the card/HTML, `nfse-config.js` and `nfse-emissao.js` changes. Reuse `.card`, `.nf-titulo`, `.nf-dica`, `.form-group`, `.ne-linha` (no new CSS).
- [ ] **Step 4: Run** `nfse-ibscbs nfse-config nfse-emissao nfse-envio nfse-historico` and `node --test tests/nfse-ibscbs-paginas.test.js`. Expected: PASS (flaky retries aside).
- [ ] **Step 5: Commit** — `feat(nfse-ibscbs): configuração do IBS/CBS na aba Fiscal e aviso na tela de emissão`.

---

### Task 7: DANFSe and history show the IBS/CBS computed by the Sefin

**Files:**
- Modify: `js/fiscal-core.js:113-153` (`lerNfseNacional` adds `ibscbs`), `js/nfse-retorno-core.js:63-118` (`danfseHtml` block), `tests/sefin-falsa.js:56-62` (`gerarNota` inserts a calculated `<IBSCBS>` when the DPS has one)
- Test: `tests/fiscal-core.test.js` (add), `tests/nfse-retorno-core.test.js` (add), `tests/e2e/nfse-ibscbs.spec.js` (add)

**Interfaces:**
- Consumes: official element names of `infNFSe/IBSCBS` (`tiposComplexos_v1.02.xsd`: `totCIBS/vTotNF`, `totCIBS/gIBS/vIBSTot`, `totCIBS/gCBS/vCBS`; position of `IBSCBS` inside `infNFSe` per the same file near line 156) and of the DPS group (`infDPS/IBSCBS/valores/trib/{CST,cClassTrib}`, `IBSCBS/cIndOp`).
- Produces: `FiscalCore.lerNfseNacional(xml).ibscbs = { cst, c_class_trib, c_ind_op, v_ibs, v_cbs, v_tot_nf }` (all `''` when absent; `v_*` come from the direct child `IBSCBS` of `infNFSe`, the CST/classification from the `IBSCBS` inside `infDPS`; use the direct-child helper `filho`, not the deep `achar`, because both are named `IBSCBS`). `NfseRetornoCore.danfseHtml` prints, only when any of them is not empty, a section titled `IBS / CBS` with lines `CST do IBS/CBS`, `Classificação tributária (cClassTrib)`, `Indicador da operação (cIndOp)`, `Valor do IBS`, `Valor da CBS`, `Valor total da NFS-e` (money through the existing `brl`). Nothing is calculated by the system.

- [ ] **Step 1: Failing tests.** In `tests/nfse-retorno-core.test.js` build the NFS-e fixture from the existing helper (`:15-21`, change its DPS to `versao="1.02"` with `<finNFSe>0</finNFSe>`/`<indDest>0</indDest>` and an `IBSCBS` group) plus `<IBSCBS><totCIBS><vTotNF>3450.00</vTotNF><gIBS><vIBSTot>3.45</vIBSTot></gIBS><gCBS><vCBS>31.05</vCBS></gCBS></totCIBS></IBSCBS>` in `infNFSe`:
```js
test('lerNfseNacional: lê CST/cClassTrib/cIndOp da DPS e os totais do IBS/CBS calculados pela Sefin', () => {
    assert.deepStrictEqual(Fiscal.lerNfseNacional(xmlComIbs).ibscbs, { cst: '000', c_class_trib: '000001', c_ind_op: '020201', v_ibs: '3.45', v_cbs: '31.05', v_tot_nf: '3450.00' });
});
test('lerNfseNacional: nota sem IBS/CBS devolve tudo vazio', ...)
test('danfseHtml: com IBS/CBS mostra a seção e os valores', () => {
    const h = R.danfseHtml(xmlComIbs, {}, {});
    assert.ok(h.includes('IBS / CBS')); assert.ok(h.includes('CST do IBS/CBS:</span> <strong>000</strong>'));
    assert.ok(h.includes('Valor do IBS:</span> <strong>R$ 3,45</strong>')); assert.ok(h.includes('Valor da CBS:</span> <strong>R$ 31,05</strong>'));
});
test('danfseHtml: sem IBS/CBS não mostra a seção', () => assert.ok(!R.danfseHtml(xmlSem, {}, {}).includes('IBS / CBS')));
```
e2e (`nfse-ibscbs.spec.js`): `'DANFSe de nota do Regime Normal mostra o IBS/CBS vindo da Receita falsa'` — after emitting with the configured group, `Ver` → `#doc-modal-paper` contains `IBS / CBS`, `CST do IBS/CBS` and the fake's `Valor da CBS`.
- [ ] **Step 2: Run** `node --test tests/fiscal-core.test.js tests/nfse-retorno-core.test.js`. Expected: FAIL (`ibscbs` undefined).
- [ ] **Step 3: Implement** the reader, the DANFSe section (after "Valores e tributação", before "Consulte a autenticidade") and the fake SEFIN: when `dpsXml.includes('<IBSCBS>')`, `gerarNota` adds the calculated group in the XSD position with fixed fake values (`vTotNF` = the DPS `vServ`, `vIBSTot` `3.45`, `vCBS` `31.05`).
- [ ] **Step 4: Run** the unit files above, `node --test tests/servidor-nfse.test.js`, then e2e `nfse-ibscbs nfse-historico`. Expected: PASS.
- [ ] **Step 5: Commit** — `feat(nfse-ibscbs): DANFSe e histórico mostram o IBS/CBS calculado pela Sefin`.

---

### Task 8: Cache-bust, docs, pendências, full runs

**Files:**
- Modify: every `*.html` that contains `20261265a`, `js/nfse-emissao.js`, `tests/cnpj-paginas.test.js:51`, `tests/e2e/nfse-diagnostico.spec.js:117` (node script `replaceAll('20261265a','20261266a')` on exactly the files `grep -rl 20261265a . --include=*.html --include=*.js` returns; no `sed -i`; keep CRLF)
- Modify: `FUNCIONALIDADES_SCTECH.txt` (new block "NFS-e: IBS/CBS na DPS (leiaute 1.02)" right after the "Emitir NFS-e no pedido" section: what the accountant configures, when the group goes, errors vs warnings, server XSD check, DANFSe lines, `cind_op` table and its effect on the NF-e screen), `docs/superpowers/pendencias-gerais.md` (new section below), `docs/superpowers/nfse-em-espera.md` (replace the "Grupo IBS/CBS na DPS" idea by "feito na branch `feat/nfse-ibscbs`" and add to the real-test list: DPS now goes as 1.02; confirm that the Testes/Produção endpoint used accepts 1.02 — the Receita runs two parallel endpoints, 1.01 and 1.02, and the path/URL for 1.02 is NÃO CONFIRMADO), `docs/tabelas-fiscais-atualizar.md` (already done in Task 2)
- Test: none new

**Interfaces:** none.

Section for `pendencias-gerais.md` — `## NFS-e — IBS/CBS na DPS 1.02 — menores deixados para depois` with: (1) Simples fields of 2027 (`opSimpNac` 4, `regApIBSCBSSN`, `cAtvSN`, NT 009 2.4) not in the XSD 1.02 published on 08/12/2026; **reconferir depois da Release 4 (24/12/2026)** (republished XSD? then vendor the new package, regenerate nothing by hand, update `servidor/schemas/nfse/1.02/LEIA-ME.txt`); (2) `gIBSCBS` subgroups (`cCredPres`, `gTribRegular`, `gDif`), compras governamentais, imóveis/bens móveis/condomínio, `finNFSe` 1/2, `indDest` 1/`dest`, `gRefNFSe` fora; (3) one IBS/CBS configuration per company (none per município/serviço); (4) NÃO CONFIRMADO: E0855 applied to Simples in 2026, `ind_nfse` of the cClassTrib table = valid for NFS-e (E0958 is decided by the Calculadora), prazo de aceitação da 1.01 (E1260), texto dos Atos Conjuntos 7 e 12/2026, endpoint/URL da 1.02 no teste real; (5) Anexo VIII is only a fixed text hint (no parsed table, no codes in the UI); (6) `cind_op` keeps all 40 Anexo VII rows (NF-e rows included) and now validates the NF-e `cIndOp` — avisar o dono; (7) the XSD 1.02 `TSCNPJ` accepts `[0-9A-Z]{14}` (leiaute part of the CNPJ alfanumérico pendência is resolved; the Receita's behavior stays NÃO CONFIRMADO); (8) `docs/superpowers/pendencias-gerais.md:234` (tabela do cIndOp) resolved by Task 2.

- [ ] **Step 1: Bump the cache-bust** with the node script; verify `grep -rn "20261265a" . --include=*.html --include=*.js --exclude-dir=node_modules --exclude-dir=.git` prints nothing and `grep -rln 20261266a` lists the same files.
- [ ] **Step 2: Write the docs** above (CRLF; edit with node/Edit tool, never `sed -i`).
- [ ] **Step 3: Run** `npm test`. Expected: all tests pass (0 fail). Run the protected md5 check (both lines `bb0f062bf70e62658fa706ccbe1e86a9`) and the no-"regress" check.
- [ ] **Step 4: Full e2e.** Start the static server in the background (record its task id), run the harness without a spec filter (`... --workers=4 --reporter=line`). Expected: all pass (rerun any flaky spec once, alone). Stop only the server you started.
- [ ] **Step 5: Commit** (stage the changed html/js/test files by name plus the three docs) — `chore(nfse-ibscbs): cache-bust 20261266a, funcionalidades e pendências do IBS/CBS`.

---

## Decisions and spec conflicts (for the reviewer)

1. **Spec says the `ind_gIBSCBS` flag is on the cClassTrib table; it is not.** In `js/tabelas-fiscais/cclasstrib.js` there is no such key; `ind_gIBSCBS` is in `cst_ibscbs.js` (per CST: `1` for 000/010/011/200/220/221/222/510/515/550/830, `0` for 400/410/620/800/810/811/820). The plan reads it from `cst_ibscbs`, which is what the official table does and what makes CST 400/410/820 forbid `cIndOp`. The subgroup flags come from `cclasstrib` (`ind_gTribRegular`, `ind_gCredPresOper`) and `cst_ibscbs` (`ind_gDif`).
2. **Spec says `cind_op` "só itens com `indNFSe`"; the table keeps all 40 rows with `ind_nfe`/`ind_nfse` flags** (28 are NFS-e). Reason: `js/nota-operacao-core.js:414` already validates the NF-e `cIndOp` against `cind_op` when it exists, so a NFS-e-only table would reject valid NF-e codes. The NFS-e filters `ind_nfse === 'S'` at use. Side effect: the NF-e screen now rejects an unknown `cIndOp` (was free text); two non-protected test literals change.
3. **Anexo VIII appears as a fixed text hint with no codes** (the sheet is a merged-cell layout; quoting `200046`/`020201` in the UI would read as a recommendation, against the directive). If the owner wants codes in the hint, it needs its own generator and table.
4. **When the table demands a subgroup the system does not build** (`gTribRegular`, `cCredPres`, `gDif`) the plan only warns and still sends the group (spec: "avisa e não monta"); the Receita may reject (E0965/E0972) and the message says so.
5. **The server accepts only DPS that pass `DPS_v1.02.xsd`** (a 1.01 DPS gets `400 xml_invalido`); no 1.01 schema is vendored. Whether the Receita's Testes/Produção URL for 1.02 differs from the 1.01 one is NÃO CONFIRMADO and goes to the pendências and `nfse-em-espera.md`.
6. **Config screen vs. emission date:** the config tab evaluates "today" with the browser date; only `montarDps` (Brasília day of `dhEmi`) decides.
