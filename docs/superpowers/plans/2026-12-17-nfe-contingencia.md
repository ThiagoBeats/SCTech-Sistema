# NF-e contingência SVC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Emitir NF-e pelo SVC (SVC-AN/SVC-RS) enquanto a SEFAZ do estado estiver fora, com modo ligado na Configuração Fiscal.

**Architecture:** `NfeXmlCore.montar` aceita `contingencia`; `servidor/nfe-ws.js` mapeia UF → SVC; `servidor/nfe.js` roteia por `tpEmis` e ganha status do SVC; Configuração Fiscal liga/desliga o modo (`sc_empresa.nfe.contingencia`); a emissão (`js/nota-pedido.js`) usa o modo.

**Tech Stack:** HTML/JS puro, Node (servidor local), node --test, Playwright.

**Spec:** docs/superpowers/specs/2026-12-17-nfe-contingencia-design.md

## Global Constraints

- Só homologação (`tpAmb` 2; produção recusada como hoje).
- `tpEmis`: 1 normal, 6 SVC-AN, 7 SVC-RS. SVC por UF: SVC-RS para AM, BA, GO, MA, MS, MT, PE, PR; SVC-AN para as outras 19. SVC-AN usa os endereços do SVAN; SVC-RS os do SVRS.
- Em contingência: `ide/dhCont` (AAAA-MM-DDThh:mm:ss-03:00, data/hora de entrada no modo) e `ide/xJust` (15–256, sanitizado Latin-1), nessa ordem no fim de `ide` (depois de `verProc`, conforme o XSD); chave com o `tpEmis`.
- Estado: `sc_empresa.nfe.contingencia = { ativa, tipo:'SVC-AN'|'SVC-RS', dh_entrada (ISO), justificativa, usuario, historico:[{ acao:'entrada'|'saida', dh, usuario, justificativa? }] }`; salvar a Configuração Fiscal preserva.
- Textos exatos: "Contingência da NF-e"; "Entrar em contingência (SVC)"; "Sair da contingência"; "Emitindo em contingência (SVC-AN)" / "(SVC-RS)"; "A SEFAZ normal está funcionando; não é preciso contingência."; "A contingência SVC não está ligada para este estado agora."; "Esta NF-e ficou sem resposta da SEFAZ normal. Verifique antes de emitir em contingência."; "Se a SEFAZ do estado estiver fora do ar, você pode entrar em contingência na Configuração Fiscal.".
- Permissão: a mesma de emitir nota. Nada de SEFAZ real nos testes. CRLF; sem `sed -i`. Cache-bust final `?v=20261245a` (todos os html da raiz, js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js com asserções).

## Review Focus

- Tentativa normal `desconhecido` + modo ligado: emitir em contingência é bloqueado (nada enviado); `nao_enviada`/`rejeitada` reaproveita o número com nova chave.
- XML com `tpEmis` 6 numa UF de SVC-RS: servidor recusa sem enviar.
- Consulta de nota SVC com o modo desligado vai à SEFAZ normal; com o modo ligado, ao SVC.
- Sair e entrar de novo: `dhCont` novo; notas antigas não mudam.
- Salvar a Configuração Fiscal com o modo ligado não o desliga.

---

### Task 1: XML e servidor

**Files:** Modify `js/nfe-xml-core.js`, `servidor/nfe-ws.js`, `servidor/nfe.js`, `tests/sefaz-falsa.js`, `tests/nfe-xml-core.test.js`, `tests/servidor-nfe.test.js` (ou novo `tests/servidor-nfe-contingencia.test.js`).

**Interfaces (Produces):**
- `NfeXmlCore.montar({ …, contingencia: { tpEmis:6|7, dhCont:Date|string, xJust } })` → XML com `tpEmis`/`dhCont`/`xJust` e chave correspondente; sem `contingencia` nada muda.
- `NfeXmlCore.tipoSvc(uf) -> 'SVC-AN'|'SVC-RS'`, `TPEMIS_SVC = { 'SVC-AN':6, 'SVC-RS':7 }` (o servidor usa a tabela própria em nfe-ws).
- `nfeWs.contingencia(uf) -> 'SVC-AN'|'SVC-RS'`; `nfeWs.url(uf, servico, ambiente, { tpEmis })` → endereço do SVC quando `tpEmis` 6/7 (lança erro para `inutilizacao` no SVC ou `tpEmis` que não é o da UF).
- `/api/nfe/status { uf, ambiente, svc?:true }` → status do SVC da UF (`{ ok, cStat, xMotivo, tipo }`).
- `/api/nfe/autorizar`: lê `tpEmis` do XML; 6/7 → exige `dhCont`/`xJust`, confere que é o SVC da UF (senão 400 `xml_invalido` "Este estado usa a contingência SVC-RS/SVC-AN."), envia ao SVC.
- `/api/nfe/consultar { …, svc?:true }`: com `svc` e chave de `tpEmis` 6/7 → SVC; senão autorizador normal.

- [ ] **Step 1: Testes:** XML em contingência passa no XSD e tem a chave com o tpEmis (dígito 35); `tipoSvc` para BA/PR/SC/SP; servidor: SC + tpEmis 6 vai ao host SVAN da SEFAZ falsa, PR + tpEmis 7 ao SVRS, SC + tpEmis 7 → 400 sem chamada, tpEmis 6 sem dhCont → 400; status svc; consulta com/sem `svc`.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** `npm test` passa.
- [ ] **Step 5: Commit** `feat(nfe): XML e servidor da contingência SVC`.

### Task 2: Modo contingência na Configuração Fiscal

**Files:** Modify `js/fiscal-empresa-core.js` (normalizar/preservar `contingencia`; `entrarContingencia(nfe, { uf, justificativa, usuario, agora })`, `sairContingencia(nfe, { usuario, agora })` puros com validação), `js/fiscal-empresa.js`, `empresa.html`, `tests/fiscal-empresa-core.test.js`; Create `tests/e2e/nfe-contingencia-config.spec.js`.

- [ ] **Step 1: Testes:** unit — entrar exige justificativa 15–256, define tipo pela UF, grava `dh_entrada` e histórico; sair grava histórico e desliga; normalizar preserva. e2e (rotas simuladas) — status normal ok → recusa com o texto exato; normal fora + SVC fora → recusa; normal fora + SVC ok → liga e mostra tipo/desde/justificativa; salvar o formulário mantém ligado; "Sair da contingência" desliga.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** spec novo + `fiscal-*`, `configuracao-fiscal`, `nfe-inutilizacao` e `npm test` passam.
- [ ] **Step 5: Commit** `feat(nfe): modo contingência na Configuração Fiscal`.

### Task 3: Emissão em contingência + fechamento

**Files:** Modify `js/nota-pedido.js` (faixa, `contingencia` no montar, regra de número, bloqueio de incerto, sugestão no `nao_enviada`, consulta com `svc` quando ligado), `js/nfe-envio-core.js` se a decisão precisar (`decidir` com `ctx.tpEmis`), `FUNCIONALIDADES_SCTECH.txt`, cache-bust; Create `tests/e2e/nfe-contingencia-emissao.spec.js`.

- [ ] **Step 1: Testes:** unit (`nfe-envio-core`) — tentativa `desconhecido` + contingência → bloqueio; `nao_enviada` → reaproveita número com nova tentativa/chave. e2e — modo ligado: faixa aparece, XML enviado tem tpEmis 6 e dhCont/xJust, nota autorizada vira "Autorizada" e DANFE abre; tentativa incerta bloqueia com o texto exato; envio normal `nao_enviada` mostra a sugestão; consulta de nota SVC com modo ligado manda `svc:true`.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** spec novo + `nfe-*`, `notas-*`, `nfse-*`, `fiscal-*` e `npm test` passam; docs; cache-bust `20261245a`.
- [ ] **Step 5: Commit** `feat(nfe): emitir em contingência SVC`.
