# NF-e eventos (cancelamento, CC-e, inutilização) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cancelar NF-e, enviar carta de correção e inutilizar numeração na SEFAZ (homologação), pelo servidor local.

**Architecture:** Núcleo puro `js/nfe-evento-core.js` monta os XMLs sem assinatura e aplica os retornos; o servidor (`servidor/nfe.js`) ganha `/api/nfe/evento` e `/api/nfe/inutilizar` (confere, assina, valida no XSD, envia, interpreta). Telas: `js/nota-pedido.js` / `js/fin-notas.js` (cancelar, CC-e) e `js/fiscal-empresa.js` (inutilizar).

**Tech Stack:** HTML/JS puro, Node (servidor local), xmllint-wasm já vendorizado, node --test, Playwright.

**Spec:** docs/superpowers/specs/2026-12-17-nfe-eventos-design.md

## Global Constraints

- Só homologação: `tpAmb` 2; servidor recusa `producao` (erro `producao_bloqueada`) como nas rotas atuais.
- Namespace `http://www.portalfiscal.inf.br/nfe`; sem prefixos; assinatura XMLDSig SHA-1/C14N 1.0 igual à NF-e (`xmldsig.assinar` com `raizNome`/`infNome`).
- Cancelamento: `tpEvento` 110111, `descEvento` "Cancelamento", `nSeqEvento` 1, `verEvento`/`versao` "1.00", `detEvento` com `descEvento`, `nProt`, `xJust` (15–255). Id `"ID" + tpEvento + chave + nSeqEvento(2 dígitos)`.
- CC-e: `tpEvento` 110110, `descEvento` "Carta de Correcao", `nSeqEvento` 1–20, `xCorrecao` 15–1000, `xCondUso` exatamente o 2º texto (sem acentos) do enum de `servidor/schemas/nfe-evento-cce/e110110_v1.00.xsd`.
- `cOrgao` = cUF do emitente; `dhEvento` com fuso `-03:00` formato `AAAA-MM-DDThh:mm:ss-03:00`; `envEvento versao="1.00"` com `idLote` numérico até 15 dígitos.
- Inutilização: `inutNFe versao="4.00"`, `infInut Id="ID" + cUF + AA + CNPJ + "55" + serie(3) + nNFIni(9) + nNFFin(9)`, `xServ` "INUTILIZAR", `mod` 55, `xJust` 15–255; faixa máx. 10.000 números.
- Sem inutilização em AC, BA, SP — texto exato: "Este estado não tem mais o serviço de inutilização (desde 11/11/2026)."
- cStat: evento registrado 135, 136 (CC-e), 155 (cancelamento fora do prazo homologado); 573 duplicidade de evento; inutilização homologada 102.
- Textos exatos: "Cancelar na SEFAZ"; "Carta de correção"; "Ver carta"; "Verificar na SEFAZ"; "NF-e CANCELADA" (tarja do DANFE); "O cancelamento normal vale até 24 horas depois da autorização."; "Confira o financeiro deste pedido."; "Inutilizar números da NF-e".
- Permissão: a mesma de emitir nota (`_nfPode()` / a usada pelo botão de emitir em `js/nota-pedido.js`).
- Nada de SEFAZ real nos testes; justificativas/correções passam pelo mesmo sanitizador Latin-1 da NF-e (`NfeXmlCore`).
- CRLF; não usar `sed -i`. Cache-bust final `?v=20261244a` (todos os html da raiz, js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js com asserções).

## Review Focus

- Cancelar uma nota e depois tentar CC-e: recusado ("nota cancelada"); cancelar duas vezes: recusado sem enviar.
- 21ª carta de correção: recusada antes de enviar; sequência continua certa depois de uma carta rejeitada (rejeitada não consome número).
- Resposta 573 / falha de rede no cancelamento: nada fica marcado cancelado sem confirmação; "Verificar na SEFAZ" resolve.
- Inutilizar faixa que contém número já emitido ou já inutilizado: recusado; a reserva do próximo número pula a faixa inutilizada.
- Justificativa com acento, `&`, `<`: sai escapada e passa no XSD.

---

### Task 1: Núcleo `nfe-evento-core`

**Files:** Create `js/nfe-evento-core.js`, `tests/nfe-evento-core.test.js`; Modify `servidor/nfe-xsd.js` (esquemas `eventoCancNFe`, `CCe`, `envEventoCancNFe`, `envCCe`, `inutNFe`, cada um lendo só a sua pasta — os pacotes têm `tiposBasico_v1.03.xsd` diferentes) + LEIA-ME nas pastas novas.

**Interfaces (Produces)** — UMD `NfeEventoCore`:
- `montarCancelamento({ chave, cnpj, nProt, justificativa, nSeq=1, dhEvento:Date }) -> { xml, id } | { erros:[...] }`
- `montarCce({ chave, cnpj, correcao, nSeq, dhEvento }) -> { xml, id } | { erros }`
- `montarInutilizacao({ uf, cnpj, ano(2 díg), serie, inicio, fim, justificativa }) -> { xml, id } | { erros }`
- `prazoCancelamento(dhRecbto, agora) -> { dentro: bool, horas }` (24 h)
- `proximaSeqCce(tentativa) -> 1..20 | null` (null = limite)
- `ufSemInutilizacao(uf) -> bool`; `MSG_SEM_INUT`
- `conflitoFaixa({ serie, inicio, fim }, usados:Set<number>, inutilizacoes:[]) -> mensagem | null`
- `aplicarCancelamento(tentativa, retorno, agora)` / `aplicarCce(tentativa, retorno, texto, agora)` — gravam em `tentativa.cancelamento = { status, protocolo, dh, justificativa, xml_proc, cStat, xMotivo }` e `tentativa.cces = [{ seq, texto, protocolo, dh, xml_proc }]`; só gravam com retorno `registrado`; cancelamento muda `tentativa.status` para `'cancelada'` (permitido por `NfeEnvioCore`: autorizada→cancelada).
- `cceHtml({ tentativa, cce, empresa }) -> html` (documento "Carta de Correção Eletrônica").
- `COND_USO` (texto do enum sem acentos).

- [ ] **Step 1: Testes:** XML de cancelamento/CC-e/inutilização montado bate com os Ids das Global Constraints e **passa no XSD** via `servidor/nfe-xsd.js` depois de assinado com o certificado de teste usado em `tests/servidor-nfe.test.js` (esquemas `eventoCancNFe`, `CCe`, `inutNFe` adicionados neste task; `envEventoCancNFe`/`envCCe` também ficam prontos para o Task 2); justificativa 14 chars → erro, 256 → erro; correção 1001 → erro; `&`/acento escapados; `proximaSeqCce` com 20 cartas → null e com uma rejeitada não conta; `prazoCancelamento` 23h59 dentro, 24h01 fora; `ufSemInutilizacao('ba')` true, `'SC'` false; `conflitoFaixa` com número usado, sobreposição com inutilização existente, invertida, > 10.000.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** `npm test` passa.
- [ ] **Step 5: Commit** `feat(nfe): núcleo dos eventos da NF-e`.

### Task 2: Servidor — rotas de evento e inutilização

**Files:** Modify `servidor/nfe.js`, `tests/sefaz-falsa.js`, `tests/servidor-nfe.test.js` (ou novo `tests/servidor-nfe-eventos.test.js`). Schemas já copiados em `servidor/schemas/nfe-evento-canc/` e `servidor/schemas/nfe-evento-cce/` (oficiais, não editar).

**Interfaces:**
- `POST /api/nfe/evento { uf, ambiente, xml }` (xml = `<evento>` sem assinatura) → `{ ok, resultado:'registrado'|'rejeitado'|'duplicidade'|'desconhecido'|'nao_enviado', tpEvento, chave, nSeq, cStat, xMotivo, protocolo, dhRegEvento, xml_proc }` (`xml_proc` = `procEventoNFe versao="1.00"` com o evento assinado + `retEvento`).
- `POST /api/nfe/inutilizar { uf, ambiente, xml }` (`<inutNFe>` sem assinatura) → `{ ok, resultado:'homologada'|'rejeitada'|'indisponivel'|'desconhecido'|'nao_enviada', cStat, xMotivo, protocolo, dhRecbto, xml_proc }` (`procInutNFe versao="4.00"`); AC/BA/SP recusados antes de enviar (`indisponivel`, mensagem das Global Constraints); HTTP 404 ou cStat 998 → `indisponivel`.
- Conferências como `conferirNfe`: raiz certa, namespace, `tpAmb` 2, `cOrgao`/`cUF` da UF, CNPJ do certificado = CNPJ do XML (`cnpj_diferente`). Diagnóstico registra como as rotas atuais (sem senha).

- [ ] **Step 1: Testes** com a SEFAZ falsa estendida (NFeRecepcaoEvento4 e NFeInutilizacao4, conferindo action SOAP e assinatura): cancelamento 135 → registrado + `xml_proc` válido; 573 → duplicidade; CC-e 135; rejeição 2xx → rejeitado; queda antes de enviar → nao_enviado; inutilização 102 → homologada; UF SP → indisponivel sem chamada; 998 → indisponivel; produção → 400; XML fora do XSD → 400 sem chamada.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** `npm test` passa.
- [ ] **Step 5: Commit** `feat(nfe): servidor envia cancelamento, carta de correção e inutilização`.

### Task 3: Telas de cancelamento e carta de correção

**Files:** Modify `js/nota-pedido.js`, `js/fin-notas.js`, `js/danfe-core.js` (opção `{ cancelada:true }` → tarja "NF-e CANCELADA" em todas as folhas), html da raiz (incluir `js/nfe-evento-core.js` antes de nota-pedido/fin-notas), `tests/danfe-core.test.js`; Create `tests/e2e/nfe-eventos.spec.js`.

**Interfaces:** Consumes Task 1 e as rotas do Task 2 via `NfseServidor.apiNfe('evento', …)`.
- Cancelar: janela com justificativa, aviso de prazo (texto exato), contador de caracteres; registrado → tentativa + registro `sc_nf` (`status:'cancelada'`, evento no histórico, `xml_cancelamento` = `xml_proc`) e aviso "Confira o financeiro deste pedido."; duplicidade/desconhecido → botão "Verificar na SEFAZ" (rota `consultar` existente; situação `cancelada` grava). NF-e emitida pelo SCTech não mostra o "Cancelar nota" manual antigo.
- CC-e: janela com o texto das condições de uso, contador 15–1000, sequência mostrada; registrada → histórico com "Ver carta" (`cceHtml` em `abrirDocModal` com Imprimir/📤 Enviar) e download do XML.
- "Ver DANFE" de nota cancelada passa `{ cancelada:true }`.

- [ ] **Step 1: e2e** (rotas `/api/nfe/*` simuladas com `page.route`, como `tests/e2e/nfe-envio.spec.js`): cancelar com justificativa curta bloqueia; cancelar → "Cancelada" no pedido e no Financeiro, DANFE com tarja; 573 → "Verificar na SEFAZ" → consulta cancelada → "Cancelada"; CC-e → aparece "Ver carta" com o texto; nota cancelada não oferece CC-e nem cancelar; sem permissão de emitir: botões ausentes.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** spec novo + `nfe-*`, `notas-*`, `nfse-*` e `npm test` passam.
- [ ] **Step 5: Commit** `feat(nfe): cancelar e carta de correção pela tela`.

### Task 4: Inutilização em Configuração Fiscal + fechamento

**Files:** Modify `js/fiscal-empresa.js` (bloco "Inutilizar números da NF-e" + lista), `js/fiscal-empresa-core.js` (`normalizarNfe` preserva `inutilizacoes`), `js/nota-pedido.js` (`numerosUsados` inclui faixas inutilizadas), html da raiz se preciso, `FUNCIONALIDADES_SCTECH.txt`, cache-bust; Create `tests/e2e/nfe-inutilizacao.spec.js`.

- [ ] **Step 1: e2e:** UF SP mostra o aviso e não chama a rota; UF SC: faixa com número já emitido recusada; faixa válida → rota simulada 102 → aparece na lista com protocolo; nova emissão reserva número depois da faixa; salvar a Configuração Fiscal não apaga `inutilizacoes`.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** spec novo + `fiscal-*`, `nfe-*` e `npm test` passam; docs; cache-bust `20261244a`.
- [ ] **Step 5: Commit** `feat(nfe): inutilizar numeração na Configuração Fiscal`.
