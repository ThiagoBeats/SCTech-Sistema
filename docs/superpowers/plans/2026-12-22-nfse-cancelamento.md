# NFS-e — cancelamento e substituição pelo SCTech Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An authorized NFS-e can be cancelled (event `e101101`) or substituted (DPS with `infDPS/subst`) from the order's "Notas fiscais" window, by the Administrador, with no way to send the same event twice and with the order lock released when the note is cancelled.

**Architecture:** A new pure core `js/nfse-cancel-core.js` builds the signed-to-be `pedRegEvento`, holds the motive tables, the rejection guidance and the state machine of `tentativa.cancelamento` (same persist-before-send / consult-before-retry philosophy as the emission core). The local server gets two routes (`cancelar`, `consultar-eventos`) that validate the event in the official XSD, sign it with the existing XMLDSig and call `POST|GET /nfse/{chave}/eventos`. The substitution is only a DPS group written by `nfse-dps-core.js`; the Sefin cancels the old note by itself and the client marks it SUBSTITUÍDA when the new one is authorized. The fake SEFIN gains the events routes and `subst`.

**Tech Stack:** vanilla JS (UMD cores, `node:test`), localStorage, local Node server (`servidor/`), `xmllint-wasm` already vendored, XSD 1.02 already vendored in `servidor/schemas/nfse/1.02/`, Playwright e2e with the fake SEFIN (`tests/sefin-falsa.js`).

**Spec:** `docs/superpowers/specs/2026-12-22-nfse-cancelamento-design.md` (binding). Research: scratchpad `recon-nfse-cancel.md` (Anexo II v1.02 de 08/12/2026, XSD 1.02).

## Global Constraints

- Project `c:\Users\Asus\Desktop\SCTech\Projeto`, branch `feat/nfse-cancelamento` (stacked on `feat/nfse-ibscbs`). Git tracks the folder as `docs/` (lowercase).
- Never contact the real Receita or any external service from tests; tests use the fake SEFIN. Install nothing (`xmllint-wasm` stays as vendored). Never edit a `.xsd`.
- Never log, return or store the certificate or its password (the new routes only receive the `sha256` of the already loaded certificate; the diagnostic log gets the signed event XML, which has no secret).
- Fiscal directive: the user/contador chooses the motive (select with NO preselected option, nothing presumed); NÃO CONFIRMADO items only warn or are tolerated on read, never block.
- Files `utf8` + CRLF; never `sed -i` (Edit tool or a node script); stage only changed files (`git add <paths>`, never `-A`); commit trailer exactly `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- The four protected `test('regress...` blocks in `tests/nfe-xml-core.test.js` are never edited. Check (must print `bb0f062bf70e62658fa706ccbe1e86a9` twice): `for r in 7d5d5c1 HEAD; do git show $r:tests/nfe-xml-core.test.js | awk '/^test\(.regress/{p=1} p{print} p&&/^}\);/{p=0}' | md5sum; done`. No new test title may start with "regress" (`git diff 7d5d5c1 -- tests | grep -E "^\+\s*test\('regress"` prints nothing).
- Script-tag lesson: a new core's `<script>` tag lands in the same task in which another core/page script starts depending on it (`nfse-cancel-core.js` -> Task 5, in index/pedidos/financeiro/pcp, after `nfse-retorno-core.js` and before `nfse-emissao.js`).
- Spec values: event Id `"PRE"+chNFSe(50)+"101101"` (59 chars, no `nPedRegEvento`); `xDesc` `Cancelamento de NFS-e`; `cMotivo` 1 Erro na Emissão / 2 Serviço não Prestado / 9 Outros; `xMotivo` 15 a 255 chars, always required; substitution `cMotivo` 01 Desenquadramento de NFS-e do Simples Nacional / 02 Enquadramento de NFS-e no Simples Nacional / 03 Inclusão Retroativa de Imunidade/Isenção para NFS-e / 04 Exclusão Retroativa de Imunidade/Isenção para NFS-e / 05 Rejeição de NFS-e pelo tomador ou pelo intermediário se responsável pelo recolhimento do tributo / 99 Outros, `xMotivo` required with 99 (E0078); JSON field `pedidoRegistroEventoXmlGZipB64` (gzip+base64, NÃO CONFIRMADO).
- Unit tests: `node --test tests/<file>`; `npm test` = `node --test`. e2e harness (static server in background, then Playwright):
  - `cd /c/Users/Asus/Desktop/SCTech/Projeto && RAIZ=c:/Users/Asus/Desktop/SCTech/Projeto PORTA=<p> node tests/e2e/servidor.js` (background; stop only that task when done)
  - `cd /c/Users/Asus/AppData/Local/Temp/sctech-e2e && BASE=http://localhost:<p> NODE_PATH=$PWD/node_modules TESTDIR=c:/Users/Asus/Desktop/SCTech/Projeto/tests/e2e npx playwright test -c repo.config.js --workers=4 --reporter=line <specs>`
- Last task bumps cache-bust `20261266a` -> `20261267a`.

## Decisions taken by the plan (spec silent or ambiguous)

- The authorized `tentativa` keeps `status:'autorizada'` and gains `cancelamento` (`status`: `enviando|desconhecido|rejeitada|cancelada|substituida`). Unlike the NF-e (`t.status='cancelada'`), this keeps `aplicarConsulta` ("nunca rebaixa autorizada") and every `status==='autorizada'` check working; `NfseEnvioCore.inativa(t)` is the single predicate for "cancelled or substituted".
- In `sc_nf` both cancelled and substituted notes get `status:'cancelada'` (the pedido lock already tests `n.status !== 'cancelada'`); a substituted one also gets `substituida_por` (chave of the new note) so the lock is released correctly if the new note is later cancelled. The UI label comes from `cancelamento.status` / `substituida_por`.
- Cancel and Substituir buttons: Administrador AND `_nfPode()` (spec: same rule as "Resolver manualmente").
- No Financeiro synchronization on NFS-e cancel (spec silent; the NF-e does it). Recorded in `pendencias-gerais.md` in Task 7.
- `dhEvento` uses `NfseDpsCore.dataHora` (Brasília, 2 min earlier than the PC clock: E1843).
- Substitution only against a note of the same ambiente as the current configuration (otherwise blocked with a message; the Sefin would answer E0065).

## Review Focus

1. **Answer lost** (timeout / connection dropped after the event may have been registered, or `E0840`): the event is never resent; the next click consults `GET /eventos` first. Pinned in Tasks 2, 3 (server) and 5 (e2e `queda-gerou`, `E0840`).
2. **Double click / two tabs on "Cancelar"**: only one `POST .../eventos` reaches the Receita (client writes `enviando` before sending; server in-memory guard). Pinned in Tasks 3 and 5.
3. **Password prompt cancelled / certificate not loaded**: nothing is written to the pedido and nothing is sent (certificate is obtained BEFORE `iniciarCancelamento`). Pinned in Task 5.
4. **Substitute note authorized but the page closed before the old one was marked**: marking is idempotent and runs on every history open (`conciliar`) and after recovery by consult. Pinned in Task 6.
5. **Justificativa with `&`, `<`, accents, line breaks, 14/256 chars, spaces around**: escaped, trimmed, newlines become spaces, length counted after trim, XSD accepts the built XML. Pinned in Task 1.

---

### Task 1: XSD key `pedRegEvento102` and the pure builder of the cancellation request

**Files:**
- Modify: `servidor/nfe-xsd.js:19-31` (`ESQUEMAS`: add `pedRegEvento102: { pasta: 'nfse/1.02', arquivo: 'pedRegEvento_v1.02.xsd' }`; add it to the header comment list)
- Create: `js/nfse-cancel-core.js` (UMD, global `NfseCancelCore`; this task writes only the "pedido" half)
- Create: `tests/nfse-cancel-core.test.js`
- Modify (tests): `tests/nfse-xsd.test.js` (new tests at the end)

**Interfaces:**
- Consumes: `NfseDpsCore.dataHora(agora:Date) -> { dh, dia }` and `NfseDpsCore.VER_APLIC` (`js/nfse-dps-core.js`); `CnpjCore.normalizar`.
- Produces (all on `NfseCancelCore`):
  - `MOTIVOS_CANCELAMENTO: [{ cod:'1', texto:'Erro na Emissão' }, { cod:'2', texto:'Serviço não Prestado' }, { cod:'9', texto:'Outros' }]`, `JUST_MIN = 15`, `JUST_MAX = 255`, `MSG_IRREVERSIVEL = 'A nota será cancelada na Receita; não dá para desfazer.'`
  - `idPedido(chave:string) -> 'PRE' + chave + '101101'`
  - `justificativa(texto:string) -> string` (trim, `\s*[\r\n]+\s*` -> single space)
  - `montarPedidoCancelamento({ chave, cnpj, ambiente:'testes'|'producao', cMotivo, xMotivo, agora:Date }) -> { ok:true, id, xml } | { ok:false, erros:[string] }`; 11-digit `cnpj` writes `CPFAutor` instead of `CNPJAutor`; XML order `tpAmb, verAplic, dhEvento, CNPJAutor|CPFAutor, chNFSe, e101101{xDesc,cMotivo,xMotivo}`, root `<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">`.
  - `orientacao(erros:[{codigo,descricao,complemento}], contexto:'cancelamento'|'substituicao') -> [string]` (Task 2 uses it in the UI too).

- [ ] **Step 1: Write the failing tests** in `tests/nfse-cancel-core.test.js` (`const C = require('../js/nfse-cancel-core.js')`; `CH = '410690221' + '12345678000195' + '0000000000000000042612' + '00001'`; `AGORA = new Date('2026-12-01T13:00:00Z')`; `base = o => Object.assign({ chave: CH, cnpj: '12345678000195', ambiente: 'testes', cMotivo: '1', xMotivo: 'Valor do serviço digitado errado', agora: AGORA }, o)`):
```js
test('montarPedidoCancelamento: Id PRE + chave + 101101 (59 caracteres) e a ordem do XSD', () => {
    const r = C.montarPedidoCancelamento(base());
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.id, 'PRE' + CH + '101101');
    assert.strictEqual(r.id.length, 59);
    assert.ok(r.xml.includes('<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infPedReg Id="' + r.id + '">'));
    assert.ok(r.xml.includes('<tpAmb>2</tpAmb><verAplic>SCTech-1.0</verAplic><dhEvento>2026-12-01T09:58:00-03:00</dhEvento><CNPJAutor>12345678000195</CNPJAutor><chNFSe>' + CH + '</chNFSe><e101101><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>1</cMotivo><xMotivo>Valor do serviço digitado errado</xMotivo></e101101></infPedReg></pedRegEvento>'));
});
test('montarPedidoCancelamento: produção grava tpAmb 1; CPF de 11 dígitos vira CPFAutor', () => {
    assert.ok(C.montarPedidoCancelamento(base({ ambiente: 'producao' })).xml.includes('<tpAmb>1</tpAmb>'));
    assert.ok(C.montarPedidoCancelamento(base({ cnpj: '12345678909' })).xml.includes('<CPFAutor>12345678909</CPFAutor>'));
});
test('montarPedidoCancelamento: motivo vazio ou fora da tabela não é presumido (erro, nada montado)', () => {
    for (const m of ['', '3', undefined]) assert.deepStrictEqual(C.montarPedidoCancelamento(base({ cMotivo: m })), { ok: false, erros: ['Cancelamento: escolha o motivo.'] });
});
test('montarPedidoCancelamento: justificativa de 15 a 255 caracteres depois do trim; quebras viram espaço; &<> escapados', () => {
    const msg = 'Cancelamento: a justificativa deve ter de 15 a 255 caracteres.';
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: '  curta demais  ' })).erros, [msg]);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(14) })).erros, [msg]);
    assert.strictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(15) })).ok, true);
    assert.strictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(255) })).ok, true);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(256) })).erros, [msg]);
    const r = C.montarPedidoCancelamento(base({ xMotivo: '  Preço & prazo <errados>\r\nno pedido  ' }));
    assert.ok(r.xml.includes('<xMotivo>Preço &amp; prazo &lt;errados&gt; no pedido</xMotivo>'));
});
test('montarPedidoCancelamento: chave, autor e ambiente inválidos', () => {
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ chave: '123' })).erros, ['Cancelamento: a chave de acesso da NFS-e é inválida.']);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ cnpj: '123' })).erros, ['Cancelamento: o CNPJ da empresa é inválido.']);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ ambiente: 'x' })).erros, ['Cancelamento: ambiente inválido.']);
});
test('orientacao (cancelamento): E0822/E0823 mandam para o Emissor Nacional; E0827/E0820/E0844 mandam ao contador; código desconhecido não inventa nada', () => {
    const o = (c, ctx) => C.orientacao([{ codigo: c, descricao: 'x', complemento: '' }], ctx || 'cancelamento');
    const ANALISE = 'O município exige análise fiscal para este cancelamento. Peça o cancelamento no Emissor Nacional (nfse.gov.br).';
    const CONTADOR = 'A Receita não permite o cancelamento agora (veja a mensagem dela acima). Fale com o contador.';
    assert.deepStrictEqual([o('E0822'), o('E0823')], [[ANALISE], [ANALISE]]);
    assert.deepStrictEqual([o('E0827'), o('E0820'), o('E0844')], [[CONTADOR], [CONTADOR], [CONTADOR]]);
    assert.deepStrictEqual(o('E9999'), []);
    assert.deepStrictEqual(o('E0822', 'substituicao'), []);   // o contexto importa
});
test('orientacao (substituição): E0046, E0050, E0068 e E0059 a E0064', () => {
    const o = c => C.orientacao([{ codigo: c, descricao: 'x', complemento: '' }], 'substituicao');
    assert.deepStrictEqual(o('E0046'), ['Esta NFS-e já está cancelada: não pode ser substituída.']);
    assert.deepStrictEqual(o('E0050'), ['O prazo do município para substituir esta NFS-e acabou. Fale com o contador.']);
    assert.deepStrictEqual(o('E0068'), ['Há uma análise fiscal pendente para esta NFS-e. Fale com o contador.']);
    const SN = ['Com o Simples Nacional/MEI, alguns campos da nota (competência, serviço, local, tomador, valor) não podem mudar na substituição. Confira com o contador.'];
    for (const c of ['E0059', 'E0060', 'E0061', 'E0062', 'E0063', 'E0064']) assert.deepStrictEqual(o(c), SN);
});
```
  And at the end of `tests/nfse-xsd.test.js` (uses its own `validar` import; `C = require('../js/nfse-cancel-core.js')`):
```js
test('pedRegEvento102: o pedido montado pelo núcleo passa no XSD oficial (sem assinatura: Signature é opcional)', async () => {
    const r = await validar(C.montarPedidoCancelamento({ chave: CH, cnpj: '12345678000195', ambiente: 'testes', cMotivo: '9', xMotivo: 'Preço & prazo <errados> ação', agora: new Date('2026-12-01T13:00:00Z') }).xml, 'pedRegEvento102');
    assert.deepStrictEqual(r.erros, []); assert.strictEqual(r.ok, true);
});
test('pedRegEvento102: Id com sufixo 001 (62 caracteres), cMotivo 3 e xMotivo curto são recusados', async () => {
    const xml = C.montarPedidoCancelamento({ chave: CH, cnpj: '12345678000195', ambiente: 'testes', cMotivo: '1', xMotivo: 'Valor do serviço digitado errado', agora: new Date('2026-12-01T13:00:00Z') }).xml;
    for (const ruim of [xml.replace('101101">', '101101001">'), xml.replace('<cMotivo>1<', '<cMotivo>3<'), xml.replace('Valor do serviço digitado errado', 'curto')]) assert.strictEqual((await validar(ruim, 'pedRegEvento102')).ok, false);
});
```
- [ ] **Step 2: Run** `node --test tests/nfse-cancel-core.test.js tests/nfse-xsd.test.js`. Expected: FAIL (`Cannot find module '../js/nfse-cancel-core.js'`; `Esquema desconhecido: pedRegEvento102`).
- [ ] **Step 3: Add the XSD key** in `servidor/nfe-xsd.js` (one line in `ESQUEMAS` + header comment).
- [ ] **Step 4: Implement** the "pedido" half of `js/nfse-cancel-core.js` with the signatures above (UMD header like `nfse-envio-core.js`; `esc` for `& < > "`; `orientacao` is a `{ contexto: { codigo: texto } }` table with the exact strings of the tests, de-duplicating repeated texts).
- [ ] **Step 5: Run** the same command. Expected: PASS, 0 fail.
- [ ] **Step 6: Commit**
```bash
git add servidor/nfe-xsd.js js/nfse-cancel-core.js tests/nfse-cancel-core.test.js tests/nfse-xsd.test.js
git commit -m "feat(nfse-cancel): chave de XSD do pedido de evento e montagem do pedido de cancelamento"
```

---

### Task 2: Cancellation state machine, `inativa` in the emission core, DANFSe mark, reading `subst`

**Files:**
- Modify: `js/nfse-cancel-core.js` (state half), `js/nfse-envio-core.js:41-64` (`decidir`), `js/nfse-retorno-core.js` (`danfseHtml`, `registroDaTentativa`), `js/fiscal-core.js:113-161` (`lerNfseNacional`)
- Test: `tests/nfse-cancel-core.test.js`, `tests/nfse-envio-core.test.js`, `tests/nfse-retorno-core.test.js`

**Interfaces:**
- Consumes: Task 1 core; `NfseEnvioCore` (`DESCONHECIDO_MIN_MS`, `ENVIANDO_RECENTE_MS`, `MSG_AINDA_NAO`).
- Produces:
  - `NfseEnvioCore.inativa(t) -> boolean` (`t.cancelamento.status` is `cancelada` or `substituida`); `decidir(ped, ctx)` rule 5 ignores inactive tentativas and, with `ctx.substituindo = chave`, also ignores the authorized one with that chave (so a substitution does not ask "emitir outra mesmo assim?").
  - On `NfseCancelCore`: `podeCancelar(t) -> { ok:true } | { ok:false, erro }`; `iniciarCancelamento(t, { cMotivo, xMotivo, por, por_id }, agora:ms) -> cancelamento | null`; `aplicarCancelamento(t, r, agora) -> { cancelada:boolean }` with `r = { resultado:'cancelada'|'rejeitada'|'desconhecido'|'nao_enviada', xmlEvento?, dh?, erros?, mensagem?, codigo? }`; `decidirCancelamento(t, agora) -> { acao:'enviar'|'consultar'|'aguardar'|'cancelada'|'substituida'|'bloqueada', erro? }`; `aplicarConsultaEventos(t, c, agora) -> { mudou:boolean, existe:true|false|null, cedo?:true }` with `c = { existe:true, tipo:'101101'|'105102'|..., xmlEvento?, dh? } | { existe:false } | { existe:null, mensagem }`; `marcarSubstituida(antiga, nova, agora) -> boolean`.
  - `NfseRetornoCore.danfseHtml(xml, empresa, { situacao:{ tipo:'cancelada'|'substituida', dh?, numero_nova? } })` adds `<div class="danfse-situacao">`; `registroDaTentativa` writes `status:'cancelada'` (+ `cancelada_em`, `cancelamento_justificativa`, `cancelamento_motivo`, `substituida_por`) when the tentativa is inactive.
  - `FiscalCore.lerNfseNacional(xml).subst = { chave, c_motivo, x_motivo }` (all `''` without the group).

- [ ] **Step 1: Write the failing tests.** In `tests/nfse-cancel-core.test.js` (`aut = () => ({ id:'DPS…', status:'autorizada', ambiente:'testes', chave:CH, numero_nfse:'1', historico:[] })`, `T0 = Date.parse('2026-12-02T10:00:00Z')`, `D = { cMotivo:'1', xMotivo:'Valor errado no serviço', por:'Ana', por_id:3 }`):
```js
test('podeCancelar: só autorizada com chave; já cancelada/substituída/pendente não', () => {
    assert.deepStrictEqual(C.podeCancelar(aut()), { ok: true });
    assert.strictEqual(C.podeCancelar(Object.assign(aut(), { status: 'rejeitada' })).ok, false);
    assert.strictEqual(C.podeCancelar(Object.assign(aut(), { chave: '' })).ok, false);
    assert.strictEqual(C.podeCancelar(Object.assign(aut(), { cancelamento: { status: 'cancelada' } })).erro, 'Esta NFS-e já está cancelada.');
    assert.strictEqual(C.podeCancelar(Object.assign(aut(), { cancelamento: { status: 'substituida' } })).erro, 'Esta NFS-e já foi substituída.');
});
test('iniciarCancelamento grava "enviando" ANTES de enviar e conta os envios; segunda chamada com envio recente devolve null', () => {
    const t = aut(); const c = C.iniciarCancelamento(t, D, T0);
    assert.deepStrictEqual([c.status, c.cMotivo, c.xMotivo, c.por, c.envios], ['enviando', '1', 'Valor errado no serviço', 'Ana', 1]);
    assert.strictEqual(t.cancelamento, c);
    assert.strictEqual(C.iniciarCancelamento(t, D, T0 + 1000), null);
    assert.strictEqual(C.decidirCancelamento(t, T0 + 1000).acao, 'aguardar');
});
test('decidirCancelamento: enviando antigo e desconhecido consultam antes; rejeitada reenvia; rejeitada de envio incerto consulta', () => {
    const t = aut(); C.iniciarCancelamento(t, D, T0);
    assert.strictEqual(C.decidirCancelamento(t, T0 + 3 * 60000).acao, 'consultar');
    C.aplicarCancelamento(t, { resultado: 'desconhecido', mensagem: 'queda' }, T0 + 4 * 60000);
    assert.deepStrictEqual([t.cancelamento.status, t.cancelamento.incerta, C.decidirCancelamento(t, T0 + 5 * 60000).acao], ['desconhecido', true, 'consultar']);
    const u = aut(); C.iniciarCancelamento(u, D, T0);
    C.aplicarCancelamento(u, { resultado: 'rejeitada', erros: [{ codigo: 'E0822', descricao: 'prazo', complemento: '' }] }, T0 + 1000);
    assert.deepStrictEqual([u.cancelamento.status, C.decidirCancelamento(u, T0 + 2000).acao], ['rejeitada', 'enviar']);
});
test('aplicarCancelamento: cancelada guarda dh e XML do evento; E0840 vira consulta (não rejeição); nao_enviada libera', () => {
    const t = aut(); C.iniciarCancelamento(t, D, T0);
    assert.deepStrictEqual(C.aplicarCancelamento(t, { resultado: 'cancelada', dh: '2026-12-02T07:00:03-03:00', xmlEvento: '<evento/>' }, T0 + 5), { cancelada: true });
    assert.deepStrictEqual([t.status, t.cancelamento.status, t.cancelamento.dh, t.cancelamento.xml_evento, NfseEnvioCore.inativa(t)], ['autorizada', 'cancelada', '2026-12-02T07:00:03-03:00', '<evento/>', true]);
    const u = aut(); C.iniciarCancelamento(u, D, T0);
    C.aplicarCancelamento(u, { resultado: 'rejeitada', erros: [{ codigo: 'E0840', descricao: 'já existe evento', complemento: '' }] }, T0 + 5);
    assert.deepStrictEqual([u.cancelamento.status, C.decidirCancelamento(u, T0 + 6).acao], ['desconhecido', 'consultar']);
    const v = aut(); C.iniciarCancelamento(v, D, T0);
    C.aplicarCancelamento(v, { resultado: 'nao_enviada', mensagem: 'sem internet' }, T0 + 5);
    assert.deepStrictEqual([v.cancelamento.status, v.cancelamento.mensagem, C.decidirCancelamento(v, T0 + 6).acao], ['rejeitada', 'sem internet', 'enviar']);
});
test('aplicarConsultaEventos: achou 101101 cancela; não achou só vale com 5 min; evento de outro tipo não cancela; null não muda nada', () => {
    const t = aut(); C.iniciarCancelamento(t, D, T0);
    C.aplicarCancelamento(t, { resultado: 'desconhecido', mensagem: 'queda' }, T0);
    assert.deepStrictEqual(C.aplicarConsultaEventos(t, { existe: false }, T0 + 60000), { mudou: false, existe: null, cedo: true });
    assert.strictEqual(t.cancelamento.mensagem, NfseEnvioCore.MSG_AINDA_NAO);
    assert.deepStrictEqual(C.aplicarConsultaEventos(t, { existe: null, mensagem: 'x' }, T0 + 6 * 60000), { mudou: false, existe: null });
    assert.deepStrictEqual(C.aplicarConsultaEventos(t, { existe: true, tipo: '105102' }, T0 + 6 * 60000), { mudou: false, existe: null });
    assert.match(t.cancelamento.mensagem, /outro evento/);
    assert.deepStrictEqual(C.aplicarConsultaEventos(t, { existe: false }, T0 + 6 * 60000), { mudou: true, existe: false });
    assert.deepStrictEqual([t.cancelamento.status, C.decidirCancelamento(t, T0 + 7 * 60000).acao], ['rejeitada', 'enviar']);
    const u = aut(); C.iniciarCancelamento(u, D, T0); C.aplicarCancelamento(u, { resultado: 'desconhecido' }, T0);
    assert.deepStrictEqual(C.aplicarConsultaEventos(u, { existe: true, tipo: '101101', xmlEvento: '<e/>', dh: '2026-12-02T07:00:00-03:00' }, T0 + 1000), { mudou: true, existe: true });
    assert.deepStrictEqual([u.cancelamento.status, u.cancelamento.confirmada_por_consulta], ['cancelada', true]);
});
test('marcarSubstituida: só nota ativa; guarda a chave da nova e é idempotente', () => {
    const a = aut(), n = Object.assign(aut(), { chave: '9'.repeat(50), numero_nfse: '2', substitui: { chave: CH, cMotivo: '05', xMotivo: '' } });
    assert.strictEqual(C.marcarSubstituida(a, n, T0), true);
    assert.deepStrictEqual([a.cancelamento.status, a.cancelamento.substituida_por, a.cancelamento.numero_nova, a.cancelamento.cMotivo], ['substituida', '9'.repeat(50), '2', '05']);
    assert.strictEqual(C.marcarSubstituida(a, n, T0 + 1), false);
    const cancelada = Object.assign(aut(), { cancelamento: { status: 'cancelada' } });
    assert.strictEqual(C.marcarSubstituida(cancelada, n, T0), false);
});
```
  In `tests/nfse-envio-core.test.js`:
```js
test('decidir: nota cancelada ou substituída não pede confirmação de "já autorizada"; com ctx.substituindo a nota substituída também não', () => {
    const ped = {}; const t = E.iniciar(ped, dados(3), T0);
    E.aplicar(t, { resultado: 'autorizada', chave: '2'.repeat(50), numero: '12', xmlNfse: '<NFSe>x</NFSe>' }, T0 + 5);
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'ja_autorizada');
    assert.strictEqual(E.decidir(ped, ctx({ substituindo: '2'.repeat(50) })).acao, 'novo');
    assert.strictEqual(E.decidir(ped, ctx({ substituindo: '3'.repeat(50) })).acao, 'ja_autorizada');
    t.cancelamento = { status: 'cancelada' };
    assert.deepStrictEqual([E.inativa(t), E.decidir(ped, ctx()).acao], [true, 'novo']);
    t.cancelamento = { status: 'rejeitada' };
    assert.deepStrictEqual([E.inativa(t), E.decidir(ped, ctx()).acao], [false, 'ja_autorizada']);
});
test('iniciar guarda t.substitui quando a emissão é uma substituição', () => {
    const t = E.iniciar({}, Object.assign(dados(4), { substitui: { chave: '2'.repeat(50), cMotivo: '05', xMotivo: '' } }), T0);
    assert.deepStrictEqual(t.substitui, { chave: '2'.repeat(50), cMotivo: '05', xMotivo: '' });
});
```
  (`ctx`/`dados` are the helpers already at the top of that file; `ctx` must pass the extra key through — check `const ctx = o => Object.assign({...}, o)`.) In `tests/nfse-retorno-core.test.js`:
```js
test('danfseHtml: situação cancelada/substituída aparece em destaque; sem situação não aparece nada', () => {
    const base = R.danfseHtml(nfse(), {}, {});
    assert.ok(!base.includes('danfse-situacao'));
    const c = R.danfseHtml(nfse(), {}, { situacao: { tipo: 'cancelada', dh: '2026-12-02T10:00:00-03:00' } });
    assert.ok(c.includes('class="danfse-situacao"') && c.includes('NFS-e CANCELADA') && c.includes('Cancelada em 02/12/2026 10:00:00'));
    const s = R.danfseHtml(nfse(), {}, { situacao: { tipo: 'substituida', numero_nova: '7' } });
    assert.ok(s.includes('NFS-e SUBSTITUÍDA') && s.includes('Substituída pela NFS-e nº 7'));
});
test('lerNfseNacional lê infDPS/subst; DANFSe da nota substituta mostra "Substitui a NFS-e"; registroDaTentativa de nota cancelada nasce cancelada', () => {
    const xml = nfse().replace('<prest>', '<subst><chSubstda>' + CH + '</chSubstda><cMotivo>05</cMotivo><xMotivo>Rejeitada pelo tomador</xMotivo></subst><prest>');
    assert.deepStrictEqual(F.lerNfseNacional(xml).subst, { chave: CH, c_motivo: '05', x_motivo: 'Rejeitada pelo tomador' });
    assert.deepStrictEqual(F.lerNfseNacional(nfse()).subst, { chave: '', c_motivo: '', x_motivo: '' });
    const h = R.danfseHtml(xml, {}, {});
    assert.ok(h.includes('Substitui a NFS-e') && h.includes(CH));
    const t = { id: ID_DPS, numero: 42, serie: '1', ambiente: 'testes', status: 'autorizada', xml_nfse: nfse(), numero_nfse: '123', chave: CH, historico: [],
        cancelamento: { status: 'cancelada', dh: '2026-12-02T10:00:00-03:00', xMotivo: 'Valor errado', cMotivo: '1' } };
    const reg = R.registroDaTentativa({ id: 26401 }, t, Date.now());
    assert.deepStrictEqual([reg.status, reg.cancelada_em, reg.cancelamento_justificativa, reg.cancelamento_motivo], ['cancelada', '2026-12-02T10:00:00-03:00', 'Valor errado', '1']);
    const sub = R.registroDaTentativa({ id: 26401 }, Object.assign({}, t, { cancelamento: { status: 'substituida', substituida_por: '9'.repeat(50) } }), Date.now());
    assert.deepStrictEqual([sub.status, sub.substituida_por], ['cancelada', '9'.repeat(50)]);
});
```
  (`nfse`, `CH`, `ID_DPS`, `R`, `F` are the helpers of that file; the `nfse()` fixture has `<prest>` inside `infDPS`.)
- [ ] **Step 2: Run** `node --test tests/nfse-cancel-core.test.js tests/nfse-envio-core.test.js tests/nfse-retorno-core.test.js`. Expected: FAIL (`C.podeCancelar is not a function`, `E.inativa is not a function`, `d.subst` undefined).
- [ ] **Step 3: Implement** in `nfse-envio-core.js` (`inativa`, rule 5 filter, `ctx.substituindo`, `iniciar` copies `dados.substitui`); the state half of `nfse-cancel-core.js` (statuses `enviando|desconhecido|rejeitada|cancelada|substituida`; `iniciarCancelamento` returns `null` unless `podeCancelar` and no recent `enviando`; reuse `NfseEnvioCore.ENVIANDO_RECENTE_MS` / `DESCONHECIDO_MIN_MS`; `E0840` in `r.erros` forces `desconhecido` + `incerta`; `desconhecido`/old `enviando` always `incerta = true`; "não achou" only counts after 5 min when `incerta`, then status `rejeitada` with message "A Receita não tem o cancelamento desta nota: pode tentar de novo."; `historico` capped at 20 like `aplicar`); `danfseHtml` banner (red border like `danfse-tarja`) and the `Substitui a NFS-e` line; `registroDaTentativa`; `lerNfseNacional.subst`.
- [ ] **Step 4: Run** the same command plus `node --test tests/fiscal-core.test.js tests/nfse-ibscbs-core.test.js`. Expected: PASS, 0 fail.
- [ ] **Step 5: Commit**
```bash
git add js/nfse-cancel-core.js js/nfse-envio-core.js js/nfse-retorno-core.js js/fiscal-core.js tests/nfse-cancel-core.test.js tests/nfse-envio-core.test.js tests/nfse-retorno-core.test.js
git commit -m "feat(nfse-cancel): estados do cancelamento, nota inativa na decisao, marca no DANFSe e leitura do grupo subst"
```

---

### Task 3: Server — sign and send the event, consult events, fake SEFIN events route

**Files:**
- Modify: `servidor/xmldsig.js:200-201` (add `assinarPedRegEvento`), `servidor/sefin.js` (`interpretarEvento`, `interpretarConsultaEventos`, exports), `servidor/nfse.js` (two routes + guards + diagnostic events), `tests/sefin-falsa.js`
- Test: `tests/servidor-nfse.test.js`, `tests/xmldsig.test.js` if it exists (else the same server test file)

**Interfaces:**
- Consumes: `nfeXsd.validar(xml,'pedRegEvento102')` (Task 1), `xmldsig.assinar`, `sefin.xmlDaResposta`, `sefin.lerListaErros`.
- Produces:
  - `xmldsig.assinarPedRegEvento(xml, { chavePem, certDerB64, algoritmo }) -> string` (`raizNome:'pedRegEvento'`, `infNome:'infPedReg'`, Reference `#PRE…`); `xmldsig.verificar` already verifies it.
  - `sefin.interpretarEvento(status, corpoBuf, chave) -> { resultado:'cancelada', xmlEvento, dh } | { resultado:'rejeitada', erros } | { resultado:'desconhecido', mensagem }` — success only when 200/201 AND the body (any `*XmlGZipB64` field or raw XML) holds an event whose `chNFSe` is the chave with `e101101`; 400/422 with an error list = rejeitada; 403 = rejeitada `motivo:'certificado'`; everything else = desconhecido.
  - `sefin.interpretarConsultaEventos(res, chave) -> { existe:true, tipo, xmlEvento, dh } | { existe:false } | { existe:null, mensagem }` — 404 or a 2xx without a 101101/105102 for this chave = `existe:false`; a 2xx JSON list entry with `tipoEvento` `101101` and no readable XML is `existe:true` with `xmlEvento:null` (NÃO CONFIRMADO format, tolerant); any other status = `null`.
  - Routes `POST /api/nfse/cancelar` body `{ sha256, ambiente, caminhoTestes, chave, pedido_id, xml, assinatura }` -> `{ ok:true, resultado:'cancelada'|'rejeitada'|'desconhecido'|'nao_enviada', xmlEvento?, dh?, erros?, mensagem?, jaCancelada? }` or `{ ok:false, erro }` (400 `chave`, `pedido_id`, `xml`, `pedido_invalido`, `xml_invalido`; 409 `certificado_nao_carregado`, `em_andamento`, `consulta_pendente`); `POST /api/nfse/consultar-eventos` body `{ sha256, ambiente, caminhoTestes, chave, pedido_id }` -> `{ ok:true, existe, tipo?, xmlEvento?, dh?, mensagem? }`.
  - Fake SEFIN: `S.modoEvento` / `S.filaEvento` (`aceita` default, `E0822`, `E0823`, `E0827`, `E0840`, `queda-gerou`, `queda-nao-gerou`, `sem-xml`, `erro500`), `S.eventos: Map<chave, [{ tipo, xml, dh }]>`, `S.postsEvento: { [chave]: n }`, `S.ultimoPedReg: { xmlAssinado, verificacao, certConfere, chave }`; `POST /nfse/{chave}/eventos` (JSON field `pedidoRegistroEventoXmlGZipB64`, unknown chave -> 404 `E1831`, existing event -> 400 `E0840`, bad signature -> 400 `E0714`); `GET /nfse/{chave}/eventos` -> 200 `{ eventos:[{ tipoEvento, nSeqEvento:1, eventoXmlGZipB64 }] }` or 404 `E2404` when none.

- [ ] **Step 1: Write the failing tests** in `tests/servidor-nfse.test.js` (reuse `subir`, `A.certificado()`, `A.api`, a helper `emitir(A, n)` that posts a DPS and returns `{ chave }`, and `pedReg = (chave, o) => NfseCancelCore.montarPedidoCancelamento(Object.assign({ chave, cnpj: CNPJ, ambiente: 'testes', cMotivo: '1', xMotivo: 'Valor do serviço digitado errado', agora: new Date() }, o)).xml`; corpo = `{ sha256, ambiente:'testes', chave, pedido_id:'26401', xml, assinatura:'sha1' }`):
```js
test('cancelar: assina o pedido com o A1 (Reference #PRE…), envia à Sefin falsa e devolve a NFS-e cancelada com o XML do evento', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitir(A, 1);
        const r = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([r.status, r.json.ok, r.json.resultado], [200, true, 'cancelada']);
        assert.ok(r.json.xmlEvento.includes('<chNFSe>' + chave + '</chNFSe>') && r.json.dh);
        assert.deepStrictEqual([A.S.ultimoPedReg.verificacao.ok, A.S.ultimoPedReg.certConfere, A.S.postsEvento[chave]], [true, true, 1]);
        assert.ok(A.S.ultimoPedReg.xmlAssinado.includes('<Reference URI="#PRE' + chave + '101101">'));
        assert.deepStrictEqual(A.S.registros.filter(x => /\/eventos$/.test(x.caminho)).map(x => x.clienteCN).length, 1);
    } finally { await fechar(A); }
});
test('cancelar: reenviar depois de cancelada não vai à Receita (jaCancelada) — clique duplo/duas abas', async () => {
    // 2 chamadas em paralelo: uma cancela, a outra 409 em_andamento; depois uma 3a: ok jaCancelada true; postsEvento continua 1
});
test('cancelar: recusas locais não enviam nada (pedido de outro CNPJ, Id sem 101101, tpAmb diferente do ambiente, versão antiga, XSD)', async () => {
    // CNPJAutor 99999999000199 -> 400 pedido_invalido, mensagem contém 'CNPJ do certificado'; xml com Id '…101101001' -> 400 xml_invalido (XSD, mensagem contém 'Esquema oficial');
    // ambiente producao com tpAmb 2 -> 400 pedido_invalido 'ambiente'; versao="1.01" -> 400 xml_invalido contendo 'desatualizada'; postsEvento vazio nos 4 casos
});
test('cancelar: rejeições da Receita voltam como rejeitada com código e descrição (E0822, E0827)', async () => {
    // S.modoEvento='E0822' -> resultado 'rejeitada', erros[0].codigo 'E0822'; depois S.modoEvento='aceita' e o mesmo pedido ainda pode ser enviado (rejeição libera)
});
test('cancelar: queda depois de a Receita registrar = desconhecido; reenviar dá 409 consulta_pendente; consultar-eventos acha o 101101 e libera', async () => {
    // S.modoEvento='queda-gerou' -> resultado 'desconhecido'; novo cancelar -> 409 erro 'consulta_pendente' e postsEvento ainda 1;
    // consultar-eventos -> existe true, tipo '101101', xmlEvento contém chNFSe; novo cancelar -> ok jaCancelada true
});
test('cancelar: queda sem a Receita registrar = desconhecido; consultar-eventos devolve existe:false e o reenvio fica liberado', async () => {});
test('cancelar: E0840 (já existe evento) é rejeitada com E0840 e consultar-eventos mostra o evento existente', async () => {});
test('cancelar e consultar-eventos: sem a senha do certificado = 409 certificado_nao_carregado; chave inválida = 400 chave; nada vai à Receita', async () => {});
test('cancelar: o diagnóstico registra o pedido assinado e o resultado, sem senha nem arquivo do certificado', async () => {
    // diagnostico/ultimos: eventos tipos 'pedido_evento_assinado' e 'cancelamento_resultado'; JSON.stringify(eventos) não contém SENHA nem o início do base64 do .pfx
});
```
  Fill the bodies in the same style as the existing emission tests in that file (each `await`-ed assertion exact; the bodies above are the scenario and the exact values to assert). In `tests/xmldsig.test.js` (or the same file if no such test file exists): `assinarPedRegEvento` output passes `xmldsig.verificar(xml)` with `{ ok:true, algoritmo:'sha1' }`, has `Signature` as last child of `pedRegEvento` and `<Reference URI="#PRE…">`.
- [ ] **Step 2: Run** `node --test tests/servidor-nfse.test.js`. Expected: FAIL (404 `rota` for `cancelar`; `S.ultimoPedReg` undefined).
- [ ] **Step 3: Implement** the fake SEFIN route first (events live in `S.eventos`, event XML `<evento xmlns=NS versao="1.02"><infEvento Id="EVT…"><nSeqEvento>1</nSeqEvento><dhProc>…</dhProc>` + the signed pedido + `</infEvento></evento>`, `dh` = `dhProc`), then `assinarPedRegEvento`, then `sefin.interpretarEvento/interpretarConsultaEventos`, then the routes in `servidor/nfse.js` (`rotas['cancelar']`, `rotas['consultar-eventos']`): order of checks = ambiente, chave `/^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/`, pedido_id, xml, algoritmo, credencial, `conferirPedReg` (root `pedRegEvento`, `infPedReg` Id `PRE`+chave+`101101`, `chNFSe`, `tpAmb` vs ambiente, `CNPJAutor`/`CPFAutor` vs `cred.cnpj` with `CnpjCore.confere`, has `e101101`), version `1.02` message like the DPS one, XSD `pedRegEvento102`, then guards (`cancelados` Map and `incertosEv`/`emAndamentoEv` Sets keyed `ambiente|chave`, same semantics as `autorizadas`/`incertos`/`emAndamento`), sign, `POST` `/nfse/{chave}/eventos` with `{ pedidoRegistroEventoXmlGZipB64 }`; network error before connecting = `nao_enviada`, after = `desconhecido` + `incertosEv`; `rejeitada`/`nao_enviada` frees the guard. `consultar-eventos` clears `incertosEv` on `existe:false`/`true` and caches `cancelados` only with `xmlEvento` of type 101101 (without XML it answers `existe:true` but keeps `incertosEv`, so nothing is resent). Log `pedido_evento_assinado` (with `xml`) and `cancelamento_resultado` / `consulta_eventos_resultado` through `diag.registrar` like `dps_assinada`/`emissao_resultado`.
- [ ] **Step 4: Run** `node --test tests/servidor-nfse.test.js tests/servidor.test.js tests/nfse-xsd.test.js`. Expected: PASS, 0 fail.
- [ ] **Step 5: Commit**
```bash
git add servidor/xmldsig.js servidor/sefin.js servidor/nfse.js tests/sefin-falsa.js tests/servidor-nfse.test.js
git commit -m "feat(nfse-cancel): rotas cancelar e consultar-eventos no servidor local e eventos na SEFIN falsa"
```

---

### Task 4: DPS `subst` in the builder and the fake SEFIN substituting the old note

**Files:**
- Modify: `js/nfse-dps-core.js:140-254` (`montarDps`), `tests/sefin-falsa.js` (`responderModo` / `gerarNota`), `tests/nfse-xsd-ajuda.js` (`dpsDe` passes `substituicao`)
- Test: `tests/nfse-dps-core.test.js`, `tests/nfse-xsd.test.js`, `tests/servidor-nfse.test.js`

**Interfaces:**
- Consumes: `montarDps(o)` (unchanged contract).
- Produces: `montarDps({ ..., substituicao:{ chave, cMotivo, xMotivo } })` writes `<subst><chSubstda>…</chSubstda><cMotivo>…</cMotivo>[<xMotivo>…</xMotivo>]</subst>` between `cLocEmi` and `prest` and returns `substitui:{ chave, cMotivo, xMotivo }` (absent without it; without `substituicao` the XML is byte-identical to today). `NfseDpsCore.MOTIVOS_SUBSTITUICAO: [{ cod:'01', texto }, … { cod:'99', texto:'Outros' }]` (texts of the Global Constraints). Fake SEFIN: `S.rejeitarSubst: null|'E0050'|'E0068'|'E0060'`; a DPS with `subst` for an unknown chave -> 400 `E0044`, for a note with an event -> 400 `E0046`; success generates the new note and records `{ tipo:'105102', chSubstituta: nova.chave }` on the old one in `S.eventos`.

- [ ] **Step 1: Write the failing tests.** `tests/nfse-dps-core.test.js` (helper in that file builds a valid base input `ent()`):
```js
test('montarDps com substituição: grupo subst entre cLocEmi e prest, na ordem chSubstda, cMotivo, xMotivo', () => {
    const r = D.montarDps(Object.assign(ent(), { substituicao: { chave: CH, cMotivo: '05', xMotivo: 'Rejeitada pelo tomador, valor corrigido' } }));
    assert.strictEqual(r.ok, true);
    assert.ok(r.xml.includes('<cLocEmi>4106902</cLocEmi><subst><chSubstda>' + CH + '</chSubstda><cMotivo>05</cMotivo><xMotivo>Rejeitada pelo tomador, valor corrigido</xMotivo></subst><prest>'));
    assert.deepStrictEqual(r.substitui, { chave: CH, cMotivo: '05', xMotivo: 'Rejeitada pelo tomador, valor corrigido' });
});
test('montarDps sem substituição: XML idêntico ao de antes e sem r.substitui', () => {
    const r = D.montarDps(ent()); assert.ok(!r.xml.includes('<subst>')); assert.strictEqual(r.substitui, undefined);
});
test('montarDps com substituição: motivo não é presumido; 99 exige xMotivo (E0078); xMotivo de 15 a 255; chave inválida', () => {
    const e = s => D.montarDps(Object.assign(ent(), { substituicao: s })).erros;
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '', xMotivo: '' }), ['Substituição: escolha o motivo.']);
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '07', xMotivo: '' }), ['Substituição: escolha o motivo.']);
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '99', xMotivo: '' }), ['Substituição: com o motivo "Outros" a justificativa é obrigatória (15 a 255 caracteres).']);
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '01', xMotivo: 'curto' }), ['Substituição: a justificativa deve ter de 15 a 255 caracteres.']);
    assert.deepStrictEqual(e({ chave: '1', cMotivo: '01', xMotivo: '' }), ['Substituição: a chave da NFS-e a substituir é inválida.']);
    assert.strictEqual(D.montarDps(Object.assign(ent(), { substituicao: { chave: CH, cMotivo: '01', xMotivo: '' } })).ok, true);   // 01 a 05 sem xMotivo
});
test('MOTIVOS_SUBSTITUICAO: os 6 códigos oficiais com o texto da tabela', () => {
    assert.deepStrictEqual(D.MOTIVOS_SUBSTITUICAO.map(m => m.cod), ['01', '02', '03', '04', '05', '99']);
    assert.strictEqual(D.MOTIVOS_SUBSTITUICAO[0].texto, 'Desenquadramento de NFS-e do Simples Nacional');
    assert.strictEqual(D.MOTIVOS_SUBSTITUICAO[4].texto, 'Rejeição de NFS-e pelo tomador ou pelo intermediário se responsável pelo recolhimento do tributo');
});
```
  `tests/nfse-xsd.test.js`: `dpsDe(7, { substituicao: { chave: CH, cMotivo: '99', xMotivo: 'Valor & prazo corrigidos' } })` passes `noXsdDps`; the same DPS with `<subst>` moved after `<prest>` fails XSD. `tests/servidor-nfse.test.js`:
```js
test('emitir com substituição: a Sefin falsa gera a nova NFS-e e marca a antiga (evento 105102); a DPS assinada leva o grupo subst', async () => {
    // emitir nota 1 (chave A); emitir DPS 2 com substituicao {chave:A,cMotivo:'05'} -> resultado 'autorizada';
    // S.ultimaDps.xmlAssinado contém '<subst><chSubstda>'+A; A.S.eventos.get(A)[0].tipo === '105102' e chSubstituta === nova.chave;
    // a NFS-e nova (xmlNfse) contém '<chSubstda>'+A+'</chSubstda>'
});
test('emitir com substituição: antiga inexistente = rejeitada E0044; antiga já cancelada = E0046; S.rejeitarSubst E0050 = rejeitada E0050 e nada é gerado', async () => {});
test('cancelar uma NFS-e já substituída: a Sefin falsa recusa com E0840 (matriz de eventos)', async () => {});
```
- [ ] **Step 2: Run** `node --test tests/nfse-dps-core.test.js tests/nfse-xsd.test.js tests/servidor-nfse.test.js`. Expected: FAIL (`D.MOTIVOS_SUBSTITUICAO` undefined; DPS without `<subst>`).
- [ ] **Step 3: Implement** `MOTIVOS_SUBSTITUICAO` and the group in `nfse-dps-core.js` (validation inside the existing `erros` pass, before the early `return`; same `justificativa`-style normalization: trim, newlines -> space, escaped with `esc`; this core must not depend on `nfse-cancel-core`), `dpsDe` passthrough in `tests/nfse-xsd-ajuda.js`, and the fake SEFIN subst handling in `postNfse` (before `responderModo`) and in `gerarNota`.
- [ ] **Step 4: Run** `node --test tests/nfse-dps-core.test.js tests/nfse-xsd.test.js tests/servidor-nfse.test.js tests/nfse-ibscbs-core.test.js tests/nfse-envio-core.test.js`. Expected: PASS, 0 fail.
- [ ] **Step 5: Commit**
```bash
git add js/nfse-dps-core.js tests/sefin-falsa.js tests/nfse-xsd-ajuda.js tests/nfse-dps-core.test.js tests/nfse-xsd.test.js tests/servidor-nfse.test.js
git commit -m "feat(nfse-cancel): grupo subst na DPS e substituicao na SEFIN falsa"
```

---

### Task 5: "Cancelar NFS-e" in the order history (UI, order lock, `sc_nf`) + e2e

**Files:**
- Modify: `js/nfse-emissao.js` (new `NfseEmissao.cancelarNfse`, `consultarEventos`, `sincronizarNotaCancelada`; `NfseHistorico` rows/detail/window), `js/app.js:4070-4072,4906-4915,4900-4904,4924-4929` (lock texts, `_msgNotaAtivaOrcamento`, `_pedidoNfseEmAberto`, `_seloNfsePedido`), `js/fin-notas.js:164-165` (comment), `js/nfse-diagnostico.js:61-65` (`resumoTentativa` adds `cancelamento` status), script tag `<script src="js/nfse-cancel-core.js?v=20261266a">` in `index.html`, `pedidos.html`, `financeiro.html`, `pcp.html` (after `nfse-retorno-core.js`, before `nfse-emissao.js`)
- Create: `tests/e2e/nfse-cancelamento.spec.js`
- Modify (tests): `tests/e2e/nfse-historico.spec.js` (the 3 assertions that quote "o cancelamento pelo SCTech ainda não existe": test at line 336, M3 at 560, R3 at 664)

**Interfaces:**
- Consumes: Tasks 1–3 (`NfseCancelCore`, routes `cancelar`/`consultar-eventos`, `NfseEnvioCore.inativa`), `NfseServidor.api/garantirCertificado`, `_nfGravar`, `_nfEvento`, `_nfPode`, `ehAdministrador`.
- Produces:
  - `NfseEmissao.cancelarNfse(pedidoId, tid, { cMotivo, xMotivo }) -> Promise<{ ok:boolean, resultado:'cancelada'|'rejeitada'|'desconhecido'|'nao_enviada'|'aguardar'|'abortado', texto?:string }>` (order: re-read pedido; `podeCancelar`; `decidirCancelamento` — `consultar` runs `consultarEventos` first and never resends in the same click unless it ends `rejeitada`; certificate via `garantirCertificado` BEFORE `iniciarCancelamento`; `gravarPedido()` BEFORE the POST; after the answer re-read the pedido and apply on the fresh tentativa like `consultarTentativa`; on `cancelada` call `sincronizarNotaCancelada`).
  - `NfseEmissao.consultarEventos(pedidoId, tid) -> Promise<{ tipo:'ok'|'aviso'|'erro', texto }>` ("Verificar cancelamento" button).
  - `NfseEmissao.sincronizarNotaCancelada(ped, t) -> nota | null` (idempotent; sets `nota.status='cancelada'`, `xml_cancelamento`, `cancelada_em`, `cancelamento_justificativa`, `cancelamento_motivo`, `substituida_por` when substituted, appends `_nfEvento('cancelada', …)`; `_nfGravar` rollback; creates the note via `registrarAutorizada` if missing); `NfseHistorico.conciliar` calls it for every inactive tentativa.
  - History DOM: row `data-status` `cancelada` / `substituida`, badges `Cancelada` (`fin-badge-red`) / `Substituída` (`fin-badge-gray`), pending badge `Cancelamento pendente`; buttons `.nh-cancelar` ("Cancelar NFS-e", Administrador + `_nfPode()`, only on `autorizada`), `.nh-verificar-canc` ("Verificar cancelamento"); window `#nfse-cancelar` with `#nc-motivo` (first option `value=""` "Escolha o motivo", then the three motives; NO default), `#nc-just` + counter `#nc-cont`, `#nc-msg`, `#nc-ok` (disabled until motive chosen and 15 to 255 chars), confirmation `showConfirm` with `NfseCancelCore.MSG_IRREVERSIVEL`, Testes notice "Ambiente de Testes: a nota não tem validade jurídica."; rejection lines from `NfseCancelCore.orientacao(erros,'cancelamento')` shown below the Receita's code/description in `.nh-erros` and in the window.
  - Lock: `excluirPedido` / `_msgNotaAtivaOrcamento` text for an active NFS-e becomes `'… autorizada. Para excluir, cancele a nota em Ações › Notas fiscais › Cancelar NFS-e (ou no Emissor Nacional, gov.br/nfse).'` and `'… Para voltar para Orçamento, cancele a nota em Ações › Notas fiscais › Cancelar NFS-e (ou no Emissor Nacional, gov.br/nfse).'`; inactive tentativas are skipped in `_msgNotaAtivaOrcamento` and `_pedidoNfseEmAberto`; `_seloNfsePedido` shows `NFS-e nº X cancelada` (`fin-badge-red`) when all notes of the order are cancelled.

- [ ] **Step 1: Write the failing e2e** `tests/e2e/nfse-cancelamento.spec.js` (self-sufficient like `nfse-historico.spec.js`: copy its `beforeEach/afterEach`, `abrir`, `abrirHist`, `emitirNota`, `senha`, `lerLS`, `linha` helpers; do not import from that spec; non-admin case uses the same technique as the "Só o Administrador" check already in `nfse-historico.spec.js`; clock fixed at 01/12/2026). Tests:
  1. `Cancelar NFS-e: janela sem motivo pré-selecionado; o botão só habilita com motivo e justificativa de 15 a 255; o texto diz que não dá para desfazer` — `#nc-motivo` value `''`, 4 options; `#nc-ok` disabled; choose `2` + 14 chars still disabled; 15 chars enabled; the `showConfirm` message equals `A nota será cancelada na Receita; não dá para desfazer.` + Testes notice.
  2. `Cancelamento aceito: linha Cancelada, sem Cancelar/Substituir, sc_nf cancelada com XML do evento, DANFSe com "NFS-e CANCELADA", pedido volta a poder excluir e voltar a Orçamento` — assert `S.postsEvento[chave] === 1`, `S.ultimoPedReg.verificacao.ok === true`, `linha(page,'cancelada').locator('.nh-selo')` text `Cancelada`, `.nh-cancelar` count 0, `sc_nf[0].status === 'cancelada'`, `sc_nf[0].xml_cancelamento` contains `e101101`, `pedido.nfse_tentativas[0].status === 'autorizada'` and `.cancelamento.status === 'cancelada'`, DANFSe contains `NFS-e CANCELADA`, then `excluirPedido(26401)` shows the generic confirm (no NFS-e lock alert) and `voltarPedidoParaOrcamento(26401)` no longer shows the NFS-e alert.
  3. `Só Administrador vê Cancelar NFS-e` — non-admin: `.nh-cancelar` count 0.
  4. `Rejeitada E0822: a linha continua Autorizada, mostra o código e a orientação do Emissor Nacional, e dá para tentar de novo` — `S.modoEvento='E0822'`; text `O município exige análise fiscal para este cancelamento. Peça o cancelamento no Emissor Nacional (nfse.gov.br).`; then `aceita` and cancel works (second POST).
  5. `Queda depois de registrar: fica "Cancelamento pendente"; clicar Cancelar de novo CONSULTA (nenhum POST novo) e a nota vira Cancelada` — `S.modoEvento='queda-gerou'`; `S.postsEvento[chave]` stays 1.
  6. `E0840: consulta e fica Cancelada sem novo envio`.
  7. `Queda sem registrar: pendente; antes de 5 min "Verificar cancelamento" diz para aguardar; depois de 6 min diz que a Receita não tem o cancelamento e libera tentar de novo` — `page.clock.setFixedTime(MAIS6MIN)`.
  8. `Duas janelas/duplo clique: um único POST à Receita` — click `#nc-ok` twice quickly and, in a second page of the same context, the same; `S.postsEvento[chave] === 1`.
  9. `Senha do certificado cancelada: nada é gravado no pedido nem enviado` — restart server memory not needed: use a fresh `abrir` without `semearCertificado` password step: click `#nfse-senha-cancelar`; `pedido.nfse_tentativas[0].cancelamento` undefined; `S.postsEvento` empty.
  Also update the three old assertions in `nfse-historico.spec.js` to the new texts above.
- [ ] **Step 2: Run** (static server + Playwright as in Global Constraints) `nfse-cancelamento nfse-historico`. Expected: FAIL (no `.nh-cancelar`; old texts differ).
- [ ] **Step 3: Implement** in the files above following the Interfaces (reuse the NF-e cancel pattern in `js/nota-pedido.js:1728-1830`: `emVoo` guard, `concluir`, rollback on `_nfGravar` failure; messages via `caixa`-style box in the history `ultimoAviso`). Add the script tag to the four pages. Add to `resumoTentativa` the `cancelamento` status (never the XML).
- [ ] **Step 4: Run** `node --test tests/nfse-diagnostico.test.js` if present, then the e2e: `nfse-cancelamento nfse-historico nfse-emissao nfse-envio nfse-diagnostico`. Expected: all PASS.
- [ ] **Step 5: Commit**
```bash
git add js/nfse-emissao.js js/app.js js/fin-notas.js js/nfse-diagnostico.js index.html pedidos.html financeiro.html pcp.html tests/e2e/nfse-cancelamento.spec.js tests/e2e/nfse-historico.spec.js
git commit -m "feat(nfse-cancel): Cancelar NFS-e no historico do pedido, liberacao do bloqueio do pedido e testes e2e"
```

---

### Task 6: "Substituir NFS-e" (emission screen linked to the old note) + e2e

**Files:**
- Modify: `js/nfse-emissao.js` (`NfseEmissao.abrir(pedidoId, opcoes)`, `situacao`, `reservar`, `enviar`, `registrarAutorizada`, `mostrarTentativa`; `NfseHistorico`: button, row text, detail, `conciliar`)
- Create: `tests/e2e/nfse-substituicao.spec.js`

**Interfaces:**
- Consumes: Task 4 (`montarDps({ substituicao })`, `r.substitui`, `NfseDpsCore.MOTIVOS_SUBSTITUICAO`), Task 2 (`decidir` `ctx.substituindo`, `iniciar` `dados.substitui`, `marcarSubstituida`), Task 5 (`sincronizarNotaCancelada`).
- Produces:
  - `NfseEmissao.abrir(pedidoId, { substituir: chaveAntiga })`: title `Substituir NFS-e — Pedido #<id>`; block `#ne-subst` ("Substitui a NFS-e nº X (chave …)"), `#ne-subst-motivo` (placeholder option `value=""` "Escolha o motivo", then the six `MOTIVOS_SUBSTITUICAO`; NO default), `#ne-subst-xmotivo` (+ counter); the pendency list shows the `montarDps` errors of "Substituição: …"; the button label stays `Emitir NFS-e` but gets id `ne-emitir` as always. Refuses to open (alert) if the old tentativa is no longer active, has no chave, or its `ambiente` differs from the configured one (`A NFS-e a substituir é de <Testes|Produção> e a empresa está em <…>. Nada foi enviado.`). `decidir`/`reservar` use `ctx.substituindo`; `iniciar` receives `substitui` so it is persisted before sending.
  - `NfseEmissao.conciliarSubstituicoes(ped) -> number` (for each `autorizada` tentativa with `substitui` whose old tentativa (by chave) is active: `marcarSubstituida`, `gravarPedido`, `sincronizarNotaCancelada` on the old one); called at the end of `registrarAutorizada` and by `NfseHistorico.conciliar`; idempotent.
  - History: `.nh-substituir` ("Substituir NFS-e", same visibility as Cancelar), new row shows `Substitui a NFS-e nº X`, old row badge `Substituída` with `Substituída pela NFS-e nº Y`; rejected substitution shows `NfseCancelCore.orientacao(erros,'substituicao')` under the Receita's errors (also in `mostrarTentativa`).

- [ ] **Step 1: Write the failing e2e** `tests/e2e/nfse-substituicao.spec.js` (same self-contained harness):
  1. `Substituir NFS-e abre a emissão ligada à nota antiga: título, bloco da nota substituída, motivo sem pré-seleção; Emitir fica bloqueado até escolher o motivo` — pendency text `Substituição: escolha o motivo.`
  2. `Motivo 99 exige justificativa (E0078); 01 a 05 não` — `Substituição: com o motivo "Outros" a justificativa é obrigatória (15 a 255 caracteres).`
  3. `Substituição autorizada: DPS leva subst, número novo (43), sem o aviso de "já tem a NFS-e", antiga vira Substituída, nova mostra "Substitui a NFS-e nº 1", sc_nf: antiga cancelada com substituida_por, DANFSe antigo "NFS-e SUBSTITUÍDA", DANFSe novo "Substitui a NFS-e"` — assert `S.ultimaDps.xmlAssinado` contains `<subst><chSubstda>` + chave antiga + `</chSubstda><cMotivo>05</cMotivo>`; `S.eventos.get(chaveAntiga)[0].tipo === '105102'`; `S.postsEvento` has no POST to `/eventos` (the client sends no event); order is still locked (new note active).
  4. `Rejeição E0046 (antiga já cancelada em outro lugar) mostra a mensagem da Receita e a orientação; E0050 idem; nada fica marcado` — set `S.rejeitarSubst='E0050'` for the second case; old note stays `Autorizada`.
  5. `Queda depois de a Receita gerar a nota substituta: pendente; "Verificar agora" anexa a nota nova e a antiga vira Substituída (reconciliação)` — `S.modo='queda-gerou'`; then history `Verificar agora`.
  6. `Recarregar a página entre a emissão autorizada e a marcação da antiga: ao abrir o histórico a antiga é marcada (idempotente)` — remove `cancelamento` from the old tentativa in `sc_ped` via `page.evaluate` after authorization, reopen history, expect `Substituída`; reopening again changes nothing (`sc_ped` string equal).
  7. `Substituir nota de Testes com a empresa em Produção é bloqueado` — alert text above, nada enviado.
  8. `Cancelar a nota substituta libera o pedido (a antiga substituída não o trava)` — cancel the new note; `excluirPedido(26401)` shows no NFS-e lock alert.
- [ ] **Step 2: Run** `nfse-substituicao`. Expected: FAIL (no `.nh-substituir`).
- [ ] **Step 3: Implement** per the Interfaces. In `situacao()` pass `substituicao` read from `est.substituir` + the two fields; `enviar()` passes `{ substituindo: est.substituir }` to its local `decidir()` and `reservar()` recomputes `fresca` with the same ctx; `registrarAutorizada` ends with `conciliarSubstituicoes(ped)`.
- [ ] **Step 4: Run** the e2e `nfse-substituicao nfse-cancelamento nfse-historico nfse-emissao nfse-envio` and `node --test tests/nfse-envio-core.test.js tests/nfse-cancel-core.test.js`. Expected: all PASS.
- [ ] **Step 5: Commit**
```bash
git add js/nfse-emissao.js tests/e2e/nfse-substituicao.spec.js
git commit -m "feat(nfse-cancel): Substituir NFS-e pela tela de emissao ligada a nota antiga e marca de substituida"
```

---

### Task 7: Docs, cache-bust 20261267a, full verification

**Files:**
- Modify: every `*.html` and `js/*.js` containing `20261266a` (list: `grep -rl 20261266a --include=*.html --include=*.js .` excluding `node_modules`; replace with a node script, never `sed -i`), `FUNCIONALIDADES_SCTECH.txt`, `docs/superpowers/pendencias-gerais.md`, `docs/superpowers/nfse-em-espera.md`, `servidor/LEIA-ME.txt` (section "TESTANDO A NFS-e": add the cancel/substitute steps)
- Test: `tests/*` + e2e (verification only)

**Interfaces:** none (no new code). Check that `nfse-historico.spec.js` / other specs that hard-code `v=20261266a` (e.g. QR script URL in `js/nfse-emissao.js:687`) are bumped too.

- [ ] **Step 1: Bump** the cache-bust with a node script that rewrites `20261266a` -> `20261267a` preserving CRLF; confirm `grep -rl 20261266a . --include=*.html --include=*.js --include=*.md | grep -v node_modules` prints nothing and `grep -c 20261267a nfse-cancel-core` line exists in the four pages.
- [ ] **Step 2: Docs.** `FUNCIONALIDADES_SCTECH.txt`: NFS-e section gains "Cancelar NFS-e (Administrador): motivo e justificativa, consulta antes de reenviar, libera o pedido" and "Substituir NFS-e". `pendencias-gerais.md`: new section "NFS-e — cancelamento e substituição" with the NÃO CONFIRMADO items for the real test (JSON field `pedidoRegistroEventoXmlGZipB64` and gzip+base64; format of the `POST` and `GET /eventos` answers and where the event XML comes; `Reference URI="#PRE…"`; prazo do município (E0822) — the system does not block by deadline; whether `E0840` is the answer to a second cancel; behavior of `dhEvento` -2 min; `Id` of 59 chars accepted by the real XSD/Sefin), plus the decisions of this plan (no Financeiro sync on NFS-e cancel; both cancelled and substituted notes are `status:'cancelada'` in `sc_nf`; substitution only same ambiente) and out of scope (análise fiscal `e101103`, manifestação, cancel of notes issued elsewhere, batch). `nfse-em-espera.md`: "Próximos passos" gains steps "cancelar uma nota de Testes (anotar o campo JSON/resposta se falhar; E0822 = prazo)" and "substituir uma nota de Testes (conferir no Consulta Pública que a antiga ficou cancelada por substituição)"; the "Ideias para depois" line about cancel/substitute is struck through as done on `feat/nfse-cancelamento`.
- [ ] **Step 3: Run** `npm test`. Expected: all pass, 0 fail. Run the protected check (both lines `bb0f062bf70e62658fa706ccbe1e86a9`) and the no-"regress" check from Global Constraints.
- [ ] **Step 4: Run the full e2e** (static server on a free port in background; all specs): `... npx playwright test -c repo.config.js --workers=4 --reporter=line` (no spec filter). Expected: 0 failed (compare any failure with `git stash`-free baseline by running the single failing spec on `feat/nfse-ibscbs`'s tip only if it fails; fix regressions in the owning task's files).
- [ ] **Step 5: Commit**
```bash
git add -u
git add FUNCIONALIDADES_SCTECH.txt docs/superpowers/pendencias-gerais.md docs/superpowers/nfse-em-espera.md servidor/LEIA-ME.txt
git commit -m "chore(nfse-cancel): cache-bust 20261267a, funcionalidades e pendencias do cancelamento e da substituicao"
```
  (Before `git add -u`, `git status --short` must list only the cache-bust files and the four docs.)

---

## Self-review (done)

- **Spec coverage:** cancel button/permission (T5), motives table + 15–255 justification + confirmation text (T1,T5), event XML/XSD/signature/route (T1,T3), result stored in `cancelamento` + CANCELADA in history/DANFSe + order released + attached note marked (T2,T5), uncertain answer -> consult / `E0840` (T2,T3,T5), rejection guidance (T1,T5,T6), substitution `subst` + six motives + E0078 (T4,T6), old note marked SUBSTITUÍDA + new "substitui" + same protections (T2,T6), fake SEFIN events + subst (T3,T4), NÃO CONFIRMADO tolerance (T3) and list (T7), restrictions (Global Constraints, T7).
- **Types:** `cancelamento.status` values, `NfseEnvioCore.inativa`, `ctx.substituindo`, `t.substitui`, route payloads and fake-SEFIN fields are named identically in Tasks 2–6.
- **Proportion:** logic tasks list signatures and test assertions only; test bodies marked as scenario+values reuse the helpers named in the same step.
