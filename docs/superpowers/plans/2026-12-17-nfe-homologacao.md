# Emissão da NF-e em homologação Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enviar a NF-e do pedido à SEFAZ do estado da empresa, em homologação, pelo servidor local: XML oficial validado no XSD, assinado, autorizado, guardado — sem duplicar número.

**Architecture:** Navegador: `js/nfe-xml-core.js` (monta o XML a partir de `NotaPedidoCore.montar`) e `js/nfe-envio-core.js` (tentativas/decisão, puro). Servidor: `servidor/nfe-xsd.js` (xmllint-wasm vendorizado + XSD oficiais), `servidor/nfe-ws.js` (tabela UF → URLs), `servidor/nfe.js` (rotas `/api/nfe/*`: status, autorizar, consultar; assina com `xmldsig.js`; SOAP 1.2 + TLS mútuo como `sefin.js`). Tela: Configurar NF-e e conferência (`js/nota-pedido.js`).

**Tech Stack:** HTML/JS puro, Node (só módulos nativos + `xmllint-wasm` copiado), node --test, Playwright.

**Spec:** docs/superpowers/specs/2026-12-17-nfe-homologacao-design.md · **Fatos/URLs:** docs/superpowers/referencias/2026-12-17-nfe-sefaz-pesquisa.md

## Global Constraints

- Nunca falar com a SEFAZ real em testes (SEFAZ falsa HTTPS local, como `tests/sefin-falsa.js`). Senha do certificado nunca gravada, logada ou devolvida; o certificado carregado para a NFS-e serve à NF-e (uma senha só).
- Nada a instalar na loja: `xmllint-wasm@5.3.0` (MIT) copiado em `servidor/vendor/xmllint-wasm/` com LICENSE; XSD oficiais em `servidor/schemas/nfe/` (PL_010i v1.02 oficial + XSD de serviço do PL_009_V4 oficial) com `LEIA-ME.txt` dizendo origem, versão e data. `npm test` e o servidor não podem depender de `node_modules`.
- XML: NF-e 4.00, namespace `http://www.portalfiscal.inf.br/nfe`, sem prefixos, UTF-8, sem espaços/quebras entre tags; `mod=55`, `tpAmb=2`, `tpEmis=1`, `indSinc=1`, lote com 1 NF-e, `procEmi=0`, `verProc` = "SCTech " + versão do package.json. Assinatura RSA-SHA1/SHA1, C14N 1.0, enveloped, Reference `#NFe<chave>`, `<Signature>` irmã de `<infNFe>`.
- Chave: cUF(2) AAMM(4) CNPJ(14) mod(2) série(3) nNF(9) tpEmis(1) cNF(8 aleatório, ≠ nNF) cDV — módulo 11, pesos 2..9 da direita; resto 0 ou 1 → 0; caractere alfanumérico vale código ASCII − 48.
- Homologação: `dest/xNome` = "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL".
- Tabelas de códigos (tPag, modFrete, indPres, indIEDest, cAtivSN etc.) = enumerações do XSD oficial vendorizado; rótulos curtos em português. Nenhum valor tributário sugerido; `modFrete` padrão '9'.
- Produção bloqueada nesta etapa: na tela ("A emissão em produção é liberada depois do teste em homologação.") e no servidor (rota responde erro `producao_bloqueada`).
- cStat: 100 autorizada; 110/301/302 denegada (número consumido); 204/539 duplicidade → consultar chave; 103/104/105 lote (sincronismo inesperado) → consultar chave; demais → rejeitada (reenvio com o mesmo número). Sem resposta / queda → 'desconhecido' → consultar antes de reenviar.
- Textos: "Testar conexão com a SEFAZ"; "Configuração tributária"; "Forma de pagamento"; "Frete"; "Enviar NF-e à SEFAZ"; "Baixar XML".
- CRLF preservado; não usar `sed -i`. Cache-bust final `?v=20261242a` (todos os html da raiz, js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js com asserções).

## Review Focus

- Clique duplo / duas abas: só uma tentativa sai; o número não é reservado duas vezes.
- Queda de conexão depois do envio: a próxima tentativa consulta a chave e, se autorizada, registra sem reenviar.
- XML com caractere especial no nome do cliente/produto (`&`, `<`, acento) continua válido no XSD e na assinatura.
- Empresa em SP (autorizador próprio), SC (SVRS) e MA (SVAN): cada uma chama a URL certa de homologação.
- Pedido com IBS/CBS (CRT 3) e Simples (CRT 1): XML passa no XSD oficial nos dois.

---

### Task 1: Validador XSD vendorizado

**Files:** Create `servidor/vendor/xmllint-wasm/*` (pacote 5.3.0 copiado, LICENSE), `servidor/schemas/nfe/*.xsd` + `LEIA-ME.txt`, `servidor/nfe-xsd.js`, `tests/nfe-xsd.test.js`.

**Interfaces (Produces):** `NfeXsd.validar(xml, esquema) -> Promise<{ ok, erros: [{ linha, mensagem }] }>`; `esquema` ∈ 'nfe' (nfe_v4.00.xsd), 'enviNFe' (enviNFe_v4.00.xsd), 'consSitNFe', 'consStatServ'. Schemas lidos uma vez e reaproveitados.

- [ ] **Step 1:** Baixar `xmllint-wasm@5.3.0` (`npm pack` numa pasta temporária fora do repo) e copiar os arquivos necessários para Node; baixar os pacotes oficiais do Portal NF-e (URLs na pesquisa, seção 3.1) e montar a pasta de schemas (PL_010i sobrescreve PL_009_V4). Conferir que `require('./vendor/xmllint-wasm/...')` funciona sem rede.
- [ ] **Step 2: Testes:** NF-e mínima válida (montada à mão no teste, assinatura fictícia que respeita o XSD) → ok; sem `<emit>` → erro com mensagem; consStatServ válido → ok; tempo < 5 s por validação.
- [ ] **Step 3:** implementar `servidor/nfe-xsd.js`. **Step 4:** `npm test` passa.
- [ ] **Step 5: Commit** `feat(nfe): validação do XML no XSD oficial (xmllint-wasm copiado)`.

### Task 2: Núcleo do XML da NF-e + configuração tributária (núcleos)

**Files:** Create `js/nfe-xml-core.js`, `tests/nfe-xml-core.test.js`; Modify `js/fiscal-empresa-core.js` (`normalizarNfe`/`validarNfe` ganham `trib`), `js/produtos-fiscais-core.js` (campos de item do Simples, se o XSD os põe no item), testes deles.

**Interfaces:** Consumes `NotaPedidoCore.montar`, `FiscalEmpresaCore`, `ProdutosFiscaisCore`. Produces `NfeXmlCore`: `chave(partes) -> string`, `dv(chave43) -> digito`, `novoCnf(nNF, aleatorio) -> '8 dígitos'`, `montar({ montagem, empresa, numero, serie, cnf, dhEmi, ambiente, pagamento: { tPag, indPag }, frete: { modFrete }, versao }) -> { ok:true, xml, chave } | { ok:false, erros }`, `TPAG`, `MOD_FRETE`, `IND_PRES` (do XSD). `sc_empresa.nfe.trib = { ind_pres, p_cbs, p_ibs_uf, p_ibs_mun, ...campos do Simples }`.

- [ ] **Step 1: Testes:** DV conhecido (chave de exemplo do MOC); chave com CNPJ alfanumérico; XML de um pedido Simples (CSOSN 102) e de um Regime Normal (CST 00 + IBSCBS) **passam em `NfeXsd.validar(xml,'nfe')`** com assinatura fictícia anexada (o teste importa `servidor/nfe-xsd.js`); `&`/`<` escapados; `dest/xNome` de homologação; totais (`vProd`, `vDesc`, `vNF`, `vICMS`...) batem com `montar`; `pag/detPag/vPag` = `vNF`; `idDest` 1/2 pela UF; `indIEDest` 9 sem IE, 1 com IE; `validarNfe` exige `ind_pres` e as alíquotas IBS/CBS no CRT 3.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** `npm test` passa.
- [ ] **Step 5: Commit** `feat(nfe): XML da NF-e a partir do pedido`.

### Task 3: Servidor — tabela da SEFAZ, assinatura, envio e consulta

**Files:** Create `servidor/nfe-ws.js`, `servidor/nfe.js`, `tests/sefaz-falsa.js`, `tests/servidor-nfe.test.js`; Modify `servidor/xmldsig.js` (assinar `<NFe>`/`infNFe` reaproveitando o código da DPS), `servidor/servidor.js` (`/api/nfe/`), `servidor/nfse.js` só se preciso para compartilhar o certificado em memória, `servidor/LEIA-ME.txt`.

**Interfaces:** Produces rotas POST JSON: `/api/nfe/status { uf, ambiente }` → `{ ok, cStat, xMotivo }`; `/api/nfe/autorizar { uf, ambiente, xml }` → `{ ok, resultado: 'autorizada'|'denegada'|'rejeitada'|'duplicidade'|'desconhecido', cStat, xMotivo, protocolo, dhRecbto, xml_proc, erros_xsd }`; `/api/nfe/consultar { uf, ambiente, chave }` → `{ ok, situacao: 'autorizada'|'denegada'|'inexistente'|'cancelada'|'desconhecido', cStat, xMotivo, protocolo, xml_proc }`. Erros de uso: `certificado_nao_carregado`, `producao_bloqueada`, `uf_invalida`, `xml_invalido` (XSD). `NfeWs.url(uf, servico, ambiente)`.

- [ ] **Step 1: Testes** (SEFAZ falsa com CA de teste, certificado de `tests/fixtures/certificado`): tabela devolve a URL de homologação certa para SP, SC (SVRS), MA (SVAN) e todas as 27 UF têm autorizador; status 107 → ok; autorizar: XML inválido não sai (xml_invalido), assinatura confere (`verificar`), SOAP com namespace/action certos, 100 → `xml_proc` com `<nfeProc>` contendo NFe + protNFe, 539 → 'duplicidade', 302 → 'denegada', queda → 'desconhecido'; consultar 100/217; produção → `producao_bloqueada`; senha nunca aparece em log/resposta.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** `npm test` passa.
- [ ] **Step 5: Commit** `feat(nfe): servidor assina e envia a NF-e à SEFAZ (homologação)`.

### Task 4: Núcleo das tentativas de envio

**Files:** Create `js/nfe-envio-core.js`, `tests/nfe-envio-core.test.js`.

**Interfaces:** `NfeEnvioCore.tentativas(ped)` (lê `ped.nfe_tentativas`); `decidir(ped, { serie, ambiente, agora }) -> { acao: 'aguardar'|'consultar'|'reusar'|'novo'|'ja_autorizada', tentativa? }`; `iniciar(ped, dados, agora) -> tentativa` (`{ id: chave, numero, serie, cnf, ambiente, status:'enviando', criada_em, envios, historico }`); `aplicarRetorno(t, retorno, agora)`; `aplicarConsulta(t, consulta, agora)`. Regras espelham `js/nfse-envio-core.js` (ler o cabeçalho dele) com os cStat da Global Constraints; 'denegada' consome o número; 'rejeitada' → reusa número e cNF.

- [ ] **Step 1: Testes** para cada regra (enviando recente → aguardar; antiga/desconhecido → consultar; rejeitada → reusar mesmo número; autorizada → ja_autorizada; denegada → novo; consulta inexistente depois de 5 min → reusar).
- [ ] **Step 2–4:** falha → implementar → `npm test` passa. **Step 5: Commit** `feat(nfe): tentativas de envio sem duplicidade`.

### Task 5: Telas — configuração tributária, teste de conexão, envio e histórico

**Files:** Modify `empresa.html`, `js/fiscal-empresa.js` (seção Configuração tributária + "Testar conexão com a SEFAZ" via `/api/nfe/status`), `js/produtos-fiscais.js` (campos de item do Simples, se houver), `js/nota-pedido.js` (Forma de pagamento, Frete, envio com `NfeEnvioCore` + `NfeXmlCore` + `NfseServidor`-like chamada a `/api/nfe/*`, pedido de senha reaproveitando o da NFS-e), `js/nfse-emissao.js` (histórico lista NF-e com Baixar XML), html que carregam `nota-pedido.js` (+ `nfe-xml-core.js`, `nfe-envio-core.js` antes dele), `FUNCIONALIDADES_SCTECH.txt`, `servidor/LEIA-ME.txt` (seção "EMISSÃO DE NF-e"), cache-bust; Create `tests/e2e/nfe-envio.spec.js`.

**Interfaces:** Consumes Tasks 2–4. Registro da nota em `db.notas_fiscais` (chave `sc_nf`, via `_nfNotas`/`_nfGravar` como a NFS-e): `{ id, tipo:'nfe', pedido_id, numero, serie, chave, protocolo, ambiente, valor, emitida_em, xml (nfeProc), eventos }`; o número só avança em `sc_empresa.nfe.proximo_numero` ao reservar (read-modify-write).

- [ ] **Step 1: e2e** (rotas `/api/nfe/*` e `/api/nfse/certificado` interceptadas; nada real): configuração tributária grava e valida (CRT 3 exige alíquotas); "Testar conexão" mostra o retorno; conferência sem forma de pagamento bloqueia; ambiente produção → botão desligado com o aviso; envio autorizado → nota na janela Notas fiscais com número/chave/protocolo e Baixar XML baixa o `nfeProc`; `proximo_numero` avança 1; rejeição mostra o motivo e reenviar usa o mesmo número; resposta 'desconhecido' → próximo clique consulta antes de reenviar; clique duplo não reserva dois números.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** spec novo + `nota-do-pedido`, `configuracao-fiscal`, `produtos-fiscais`, `nfse-*` passam; `npm test` passa. Docs e cache-bust.
- [ ] **Step 5: Commit** `feat(nfe): enviar a NF-e do pedido em homologação`.
