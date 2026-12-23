# CNPJ alfanumérico em todo o sistema — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aceitar CNPJ alfanumérico (12 letras/números + 2 dígitos) em todo o sistema (empresa, destinatário, fornecedor, cartão, eventos, NFS-e, boleto, certificado, servidor e DANFE com a chave com letras), sem mudar nada para o CNPJ só de números.

**Architecture:** Um núcleo UMD novo, `js/cnpj-core.js` (`CnpjCore`), com a regra oficial da Receita (valor = ASCII − 48, pesos 2..9, mód. 11) e as máscaras. Todo validador/`\D` de CNPJ passa a chamá-lo (no navegador por `<script>` estático antes do primeiro núcleo que o usa; no Node por `require`). O DANFE ganha o CODE-128 híbrido A/C só para chave com letras. CPF, CEP, IE, IBGE e telefone ficam como estão.

**Tech Stack:** JS puro (UMD), `node --test`, Playwright (harness fora do repo, SEFAZ falsa de `tests/e2e/nota-devolucao.spec.js`), validação XSD com `xmllint-wasm` vendorizado (`tests/nfe-xsd-ajuda.js`, `noXsd`), `forge` (`js/vendor/forge.min.js`) para gerar certificado de teste.

**Spec:** `docs/superpowers/specs/2026-12-22-cnpj-alfanumerico-design.md` (autoridade). Fontes oficiais baixadas: RFB/Serpro "Cálculo dos DV do CNPJ alfanumérico" (PDF + código de referência), NT Conjunta DFe 2025.001 (item 6, código de barras), NT 2026.004 v1.01; resumo dos pontos de chamada com arquivo:linha em `C:/Users/Asus/AppData/Local/Temp/claude/aae5fd42919245dc/3f736a73-4dea-447f-9044-ec9c5adcbbe0/scratchpad/recon-cnpj.md` (números de linha são de hoje; confira no arquivo, eles andam). Branch `feat/cnpj-alfanumerico`, empilhada no #80. Linha de base antes de começar: `npm test` = 1844 testes, 0 falhas.

## Global Constraints

- CNPJ só de números se comporta e serializa **exatamente** como hoje: o XML da NF-e fica byte a byte igual e os quatro testes de regressão de `tests/nfe-xml-core.test.js` (`regressão: sem exterior ... (venda interna)`, `... (interestadual SP→RJ com DIFAL)`, `... (contingência tpEmis 6)` e `regressão 3c1: sem grupos novos o XML é igual ao de antes`) **nunca são editados** e rodam verdes antes e depois de cada task que mexe em núcleo fiscal. O DANFE de chave só numérica é igual byte a byte (hashes abaixo).
- CPF, CEP, IE, IBGE e telefone continuam só números (`soDig`/`\D` deles não mudam; `cpfValido`, `mascaraCPF`, `clientes.html` e a duplicidade por CPF ficam intactos).
- Dados já guardados (só números, com ou sem máscara) continuam valendo sem migração: toda comparação passa por `CnpjCore.normalizar`/`igual`/`confere`.
- Minúscula vira maiúscula **antes** de validar, guardar, comparar ou gerar XML (a referência oficial da RFB recusa minúscula; o sistema converte). Nada é apagado em silêncio: só `.`, `/`, `-` e espaço são tirados na normalização; qualquer outro caractere permanece e faz o CNPJ ser inválido.
- Todo XML de teste de NF-e passa no XSD oficial (`noXsd`). Testes nunca acessam a rede nem a SEFAZ (e2e usa a SEFAZ falsa).
- Arquivos em utf8 preservando CRLF (conferir o fim de linha de cada arquivo antes de editar; os `.js`, `.html`, `.md` e `.txt` do repo são CRLF); nunca `sed -i`. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. `git add` só dos arquivos da task: nunca `-A`, nunca nada de `.superpowers`.
- Mensagens em português simples, no padrão de hoje (onde, o quê, como corrigir). Onde a mensagem de hoje diz "dígitos" para CNPJ, passa a dizer "caracteres" (letras e números); testes que afirmam o texto velho são atualizados (nunca os quatro de regressão).
- **Páginas e `cnpj-core.js`:** toda página que carrega algum núcleo que usa `CnpjCore` carrega `js/cnpj-core.js?v=20261261a` **antes**, por `<script>` estático, na mesma task que cria o uso. Como `fiscal-core.js`, `financeiro-core.js`, `fin-cat-core.js`, `boleto-core.js` e `app.js` estão em **todas** as 20 páginas, a tag entra nas 20 na Task 2: `catalogo, clientes, configuracoes, dashboards, empresa, estoque, expedicao, financeiro, fornecedores, galeria, index, login, os, pcp, pedido-compra, pedido, pedidos, proposta, relatorios, vendedores` (`.html`, na raiz), logo antes da primeira tag de núcleo que usa `CnpjCore` na página. `landing.html` e `sobre.html` não carregam núcleos e ficam de fora. O teste-guarda `tests/cnpj-paginas.test.js` (Task 2) confere isso sozinho para qualquer arquivo `js/*.js` que cite `CnpjCore`.
- Núcleos UMD resolvem o `CnpjCore` assim: `const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;` (mesmo molde de `nfe-evento-core.js`).
- e2e: não rodar a suíte inteira a cada task; só as specs citadas. Servidor próprio em porta livre (4771 em diante), parar só o que você subiu. Comandos: servidor `cd /c/Users/Asus/Desktop/SCTech/Projeto && RAIZ=c:/Users/Asus/Desktop/SCTech/Projeto PORTA=4771 node tests/e2e/servidor.js`; rodar `cd /c/Users/Asus/AppData/Local/Temp/sctech-e2e && BASE=http://localhost:4771 NODE_PATH=$PWD/node_modules TESTDIR=c:/Users/Asus/Desktop/SCTech/Projeto/tests/e2e npx playwright test -c repo.config.js --workers=4 --reporter=line <spec>`.
- Fora desta parte: consultar CNPJ em serviço novo; cadastro de CNPJ em clientes (não há); migração de dados; mudar o leiaute de qualquer XSD vendorizado (os `.xsd` de `servidor/schemas` nunca são editados).

## Review Focus

- Digitação: `12abc34501de35` em minúsculas e com máscara aparece como `12.ABC.345/01DE-35`; 11 caracteres com uma letra é CNPJ (nunca máscara de CPF); 12 ou 13 dígitos são CNPJ incompleto; o cursor não pula. (Tasks 1 e 6)
- Parecidos e inválidos: `O` e `0`, `I` e `1` são caracteres diferentes e válidos; DV com letra (`90.024.420/0001A2`), 13 e 15 caracteres, `Ç`, espaço de não-quebra, todos zeros, todos o mesmo caractere (`AAAAAAAAAAAA..`) → inválido com mensagem, nunca apagado. (Task 1)
- DANFE: chave com letras isoladas entre dígitos (runs de 1, 3, 4 e 5 dígitos) decodifica de volta para a chave; letras no começo e no fim do CNPJ; a chave numérica gera exatamente o mesmo SVG de hoje. (Task 3)
- Fornecedor legado × novo: fornecedor guardado como `12.345.678/0001-95` casa com `12345678000195` e com a busca em minúsculas; duplicidade e filtro por CNPJ alfanumérico; boleto/DANFE em PDF com texto parecido com CNPJ (`ABCDEFGHIJKLMN`) não vira CNPJ sem DV certo. (Task 4)
- Certificado × XML: CNPJ do XML com letras contra certificado só numérico bloqueia (`cnpj_diferente`); mesmo CNPJ em máscara/minúscula não bloqueia; certificado sem CNPJ não compara. (Tasks 4 e 5)

**Resoluções do plano sobre o spec e as fontes** (vão para `pendencias-gerais.md` na Task 7):
1. *Troca de conjunto no CODE-128:* o texto da NT 2025.001 diz "código 100", mas 100 é Code B; o exemplo da própria NT usa 101 (C→A) e 99 (A→C), que é o padrão CODE-128. Vale 101 e 99.
2. *XSD de eventos e inutilização:* os `.xsd` oficiais vendorizados de cancelamento, CC-e e inutilização ainda têm `ID[0-9]{...}`, `TChNFe [0-9]{44}` e `TCnpj [0-9]{14}`; só os de NF-e (`tiposBasico_v4.00`) já são alfanuméricos. Não se edita schema oficial; a Task 5 mede e registra.
3. *`normalizar`:* o spec manda tirar só `.`, `/`, `-` e espaço; o resumo do recon sugeria `[^0-9A-Z]`. Vale o spec (nada é apagado em silêncio). O filtro de digitação (`mascaraParcial`) é outra função e descarta o que não é `[0-9A-Z]`.
4. *Todos o mesmo caractere:* o spec recusa; a referência da RFB só recusa zeros. Vale o spec.
5. *Páginas:* o `cnpj-core.js` entra nas 20 páginas (não só nas da nota), porque `fiscal-core`, `financeiro-core`, `fin-cat-core`, `boleto-core` e `app.js` carregam em todas.
6. *Texto de mensagens:* "14 dígitos" de CNPJ vira "14 caracteres".

---

### Task 1: `js/cnpj-core.js` — núcleo com a regra oficial

**Files:**
- Create: `js/cnpj-core.js`
- Test: `tests/cnpj-core.test.js` (novo)

**Interfaces:**
- Produces `CnpjCore` (UMD: `module.exports` no Node, global `CnpjCore` no navegador; só funções puras, sem DOM):
  - `normalizar(v: any) -> string`: `String(v == null ? '' : v).toUpperCase().replace(/[.\/\-\s]/g, '')` (só `.`, `/`, `-` e espaço saem; letras e dígitos ficam).
  - `dv(base12: string) -> string | null`: os 2 dígitos (`'35'`); `null` se `base12` não casar `/^[0-9A-Z]{12}$/` (já maiúscula, sem normalizar). Valor do caractere = `charCodeAt − 48`; pesos 2..9 da direita para a esquerda recomeçando em 2 (os 12: 5,4,3,2,9,8,7,6,5,4,3,2; o 2º DV sobre os 13 com os pesos 6,5,4,3,2,9,8,7,6,5,4,3,2); `resto = soma % 11`; DV = `resto < 2 ? 0 : 11 − resto`.
  - `valido(v) -> boolean`: normaliza (inclui maiúscula); casa `/^[0-9A-Z]{12}\d{2}$/`; recusa todos o mesmo caractere (`/^(.)\1{13}$/`, cobre zeros); confere o DV.
  - `mascara(v) -> string`: com 14 caracteres normalizados `AA.AAA.AAA/AAAA-DD`; senão devolve `mascaraParcial(v)`.
  - `mascaraParcial(v) -> string`: filtro de digitação. Maiúscula, tira tudo que não é `[0-9A-Z]`, posições 13 e 14 só dígitos (letra ali é descartada), corta em 14, aplica a máscara progressiva (`12`, `12.ABC`, `12.ABC.345`, `12.ABC.345/01DE`, `12.ABC.345/01DE-35`).
  - `tipoDoc(v) -> 'cpf' | 'cnpj' | ''`: `'cpf'` se normalizado é `/^\d{11}$/`; `'cnpj'` se tem 14 caracteres **ou qualquer letra**; senão `''`.
  - `mascaraDoc(v) -> string`: sem letra e até 11 dígitos, máscara progressiva de CPF (`000.000.000-00`); senão `mascaraParcial(v)`.
  - `igual(a, b) -> boolean` (normalizados, não vazios e iguais); `mesmaRaiz(a, b) -> boolean` (os dois com 8 ou mais caracteres e os 8 primeiros iguais); `confere(a, b) -> true | false | null` (`null` se algum lado normalizado é vazio).
  - `RE_CHAVE = /^\d{6}[0-9A-Z]{12}\d{26}$/`; `normalizarChave(v) -> string`: maiúscula, tira o prefixo `NFE` e tudo que não é `[0-9A-Z]` (aceita `Id="NFe..."`).

- [ ] **Step 1: Testes que falham** (`tests/cnpj-core.test.js`, vetores oficiais):
  - `dv: vetores oficiais`: `dv('12ABC34501DE') === '35'`, `dv('1345C3A50001') === '06'`, `dv('R55231B30007') === '57'`, `dv('000000000001') === '91'`, `dv('12ABC3450')` e `dv('12abc34501de')` → `null`.
  - `valido: oficiais válidos`: `12ABC34501DE35`, `12.ABC.345/01DE-35`, `12abc34501de35`, `1345C3A5000106`, `R55231B3000757`, `ABCDEFGHIJKL80`, `00000000000191`, e os numéricos `90.021.382/0001-22`, `90.024.778/0001-23`, `90.025.108/0001-21`, `90.025.255/0001-00`, `90.024.420/0001-09`, `90.024.781/0001-47`, `04.740.714/0001-97`, `44.108.058/0001-29`, `90.024.780/0001-00`, `90.024.779/0001-78`.
  - `valido: inválidos`: `R55231B3000700`, `90.024.420/0001A2`, `90.025.108/0001-01`, `12ABC34501DE36`, `00000000000000`, `11111111111111`, `AAAAAAAAAAAAAA`, 13 e 15 caracteres, `12ABC34501DE3Ç`, `12ABC34501DE35\u00A0` normaliza para o mesmo (espaço de não-quebra é espaço → **válido**; trocar por `_` → inválido), `''`, `null`, `undefined`, `123`.
  - `dv: igual ao algoritmo de hoje para números`: 2000 bases numéricas pseudoaleatórias (gerador com semente fixa) comparadas com uma cópia do algoritmo antigo escrita no teste (pesos `5,4,3,2,9,8,7,6,5,4,3,2` / `6,...`).
  - `mascara/mascaraParcial/mascaraDoc/tipoDoc`: `mascara('12abc34501de35') === '12.ABC.345/01DE-35'`; digitação passo a passo (`'1'`, `'12'`, `'12A'` → `'12.A'`, `'12ABC345'` → `'12.ABC.345'`, `'12ABC34501DE3X5'` → `'12.ABC.345/01DE-35'` sem o `X`); `tipoDoc('12345678901') === 'cpf'`, `tipoDoc('1234567890A') === 'cnpj'`, `tipoDoc('12ABC34501DE35') === 'cnpj'`, `tipoDoc('123456789012') === ''`; `mascaraDoc('12345678901') === '123.456.789-01'`, `mascaraDoc('1234567890A') === '12.345.678/90A'`.
  - `igual/mesmaRaiz/confere/normalizarChave/RE_CHAVE`: `confere('12.ABC.345/01DE-35','12abc34501de35') === true`, `confere('', 'x') === null`, `confere('12345678000195','12ABC34501DE35') === false`; `normalizarChave('NFe' + chave)` (chave montada com `NfeXmlCore.chave` e CNPJ `12ABC34501DE35`) devolve a chave com as letras; `RE_CHAVE` aceita a chave com letras e recusa minúscula e 43 caracteres.
- [ ] **Step 2: Rodar** `node --test tests/cnpj-core.test.js` → FAIL (módulo não existe).
- [ ] **Step 3: Implementar** `js/cnpj-core.js` com a interface acima (CRLF, comentário de cabeçalho no molde dos outros núcleos, com a fonte oficial).
- [ ] **Step 4: Rodar** `node --test tests/cnpj-core.test.js` → PASS; `npm test` → PASS (1844 + novos).
- [ ] **Step 5: Commit** `feat(cnpj-alfa): nucleo CnpjCore com a regra oficial da Receita e vetores oficiais`, `git add js/cnpj-core.js tests/cnpj-core.test.js`.

### Task 2: Núcleos fiscais e da NF-e usam o `CnpjCore`

**Files:**
- Modify (pontos de chamada, números de linha de hoje):
  - `js/fiscal-empresa-core.js`: `:7` `soDig` (mantém para o resto), `:59` `normalizarDados` `cnpj` → `CC.normalizar`, `:67-76` `cnpjValido` → `CC.valido`, `:81` mensagem "deve ter 14 dígitos" → "caracteres", `:189` `id_adicional` → `CC.normalizar`, `:201-205` `erroIdAdicional` (CPF × CNPJ por `CC.tipoDoc`), export `:254` `cnpjValido` continua e passa a aceitar alfa (consumido por `nota-operacao-core` `FE.cnpjValido` e `nota-pagamento-core` `FE().cnpjValido`).
  - `js/nota-pedido-core.js`: `:18`, `:46-55` `cnpjValido` (a cópia some; chama `CC.valido`), `:321-326` `dest.doc` (normaliza; 11 dígitos CPF, `tipoDoc === 'cnpj'` valida como CNPJ).
  - `js/nota-operacao-core.js`: `:72` `intermed.cnpj`, `:80` `dest.idAdicional`, `:160-161` validação do intermediador, `:202` `erroIdAdicional`, `:264-272` `refNFP`/`refNF` (`soDig(r.cnpj)` + `FE.cnpjValido`).
  - `js/nota-pagamento-core.js`: `:8`, `:35` `CNPJPag`, `:39` `card.CNPJ`/`CNPJReceb`, `:108`, `:121`, `:122` (`cnpjValido` das rejeições 961/437/796).
  - `js/nfe-xml-core.js`: `:148` `refNF` CNPJ, `:149` `refNFP` CNPJ/CPF, `:304` `dest.doc` e `:351` (`CNPJ` se `tipoDoc === 'cnpj'`, senão `CPF`; igual a hoje para só dígitos), `:342` `CPFAdicional`/`CNPJAdicional`, `:360-365` `CNPJPag`/`card.CNPJ`/`CNPJReceb` e `:373` `infIntermed` (já recebem o valor normalizado; só ficam como estão se o teste novo passar). `:222-223` (emitente, já aceita `[0-9A-Z]`, sem checar DV) e `:54-73` (`dv()` e `chave()`, já alfa) **não mudam**.
  - `js/nfe-evento-core.js`: `:33` `soDig`, `:64` regex da chave → `CC.RE_CHAVE` (com `normalizarChave`), `:65` e `:111` `soDig(a.cnpj).length !== 14` → `CC.valido`, `:80` `:93` `:123-126` (`cnpj` do `Id` da inutilização `'ID'+cUF+ano+cnpj+...` e da tag `<CNPJ>`) → `CC.normalizar`.
  - `js/produtos-fiscais-core.js`: `:575` `cnpj_fab` e `:603` `ipi.cnpj_prod` (`/^\d{14}$/` → `CC.valido`); os `dig` de `:519` e `:567` ficam (não são CNPJ).
  - `js/fiscal-core.js`: `:8` `soDigitos` (fica para CPF), `:17-22` `mascaraDoc` (11 dígitos → CPF; 14 caracteres → `CC.mascara`; senão o normalizado), `:132`, `:178`, `:180`, `:194`, `:195`, `:215`, `:216` (`emitente_doc`/`tomador_doc` lidos do XML → `CC.normalizar`), `:232` `docDoCliente`, `:304-309` e `:327-328` (comparações → `CC.igual`/`CC.mesmaRaiz`). `js/pc-nfe.js:154` só repassa `forn.cnpj` (sem mudança; coberto pelo teste de `fiscal-core`).
  - `js/nota-pedido.js`: `:1297` `/^\d{44}$/` e `:1308` `/^([23456]):(\d{44})$/` → aceitam a chave do XSD (`CC.RE_CHAVE`, `CC.normalizarChave`); `:1582` e `:1687` (`chave.slice(6,20)`) só conferir que a letra chega intacta ao `NfeEventoCore`. Os `inputmode` e `oninput` dessa tela ficam para a Task 6.
  - As 20 páginas `*.html` listadas em Global Constraints: tag `<script src="js/cnpj-core.js?v=20261261a"></script>`.
- Create: `tests/cnpj-paginas.test.js` (guarda: para cada `*.html` da raiz, lê as tags `<script src>`; para cada `js/*.js` (fora `vendor` e `tabelas-fiscais`) cujo texto cita `CnpjCore` e que a página carrega, exige `js/cnpj-core.js` carregado antes dele; falha listando página e arquivo).
- Test: `tests/fiscal-empresa-core.test.js`, `tests/nota-pedido-core.test.js`, `tests/nota-operacao-core.test.js`, `tests/nota-pagamento-core.test.js`, `tests/nfe-xml-core.test.js` (testes novos só **depois** dos protegidos), `tests/nfe-evento-core.test.js`, `tests/produtos-fiscais-core.test.js`, `tests/fiscal-core.test.js`, `tests/cnpj-paginas.test.js`.

**Interfaces:**
- Consumes: Task 1 `CnpjCore.normalizar/valido/tipoDoc/mascara/igual/mesmaRaiz/RE_CHAVE/normalizarChave`.
- Produces: todos os núcleos fiscais aceitam e preservam CNPJ alfanumérico em maiúscula, sem máscara, nos dados que guardam e no XML. `FiscalEmpresaCore.cnpjValido(v) -> boolean` aceita alfa. `NfeXmlCore.montar` não ganha chave nova no retorno. O guarda `tests/cnpj-paginas.test.js` serve às Tasks 3, 4 e 6.

- [ ] **Step 1: Pino de regressão ANTES de mexer.** `node --test tests/nfe-xml-core.test.js` verde (os quatro protegidos); `grep -rn "14 d[ií]gitos" tests js` anota os testes que afirmam a mensagem velha.
- [ ] **Step 2: Testes que falham** (um teste com CNPJ alfanumérico passando onde antes era barrado ou apagado, por ponto de chamada acima; vetor `12ABC34501DE35`, e `1345C3A5000106` como segundo):
  - `fiscal-empresa-core`: `normalizarDados({cnpj:'12.abc.345/01de-35'}).cnpj === '12ABC34501DE35'`; `cnpjValido` aceita alfa e recusa `...36`; `erroIdAdicional`: 11 dígitos (CPF) ok, 14 caracteres alfa ok, 12 caracteres → erro, `id_adicional` com letras minúsculas → maiúsculas.
  - `nota-pedido-core`: destinatário com `doc` alfa válido, com DV errado → erro de CNPJ, 11 dígitos continua CPF, `doc` minúsculo com máscara vira maiúsculo sem máscara.
  - `nota-operacao-core`: intermediador alfa ok / DV errado erra; `refNF` e `refNFP` com CNPJ alfa ok (a letra não some); `idAdicional` alfa.
  - `nota-pagamento-core`: `CNPJPag`, `card.CNPJ` (437), `CNPJReceb` (796) alfa válidos passam e com DV errado dão 961/437/796; `normalizar` mantém as letras e tira a máscara.
  - `nfe-xml-core` (cada XML em `noXsd`, empresa Simples como nos vizinhos): `CNPJ alfanumérico: destinatário CNPJ`, `... refNF`, `... infIntermed`, `... CNPJAdicional`, `... CNPJPag e card (CNPJ, CNPJReceb)`, `... emitente e chave com letras` (usa `NfeXmlCore.chave` e o XML do emitente `12ABC34501DE35`; o `Id` e o `<chNFe>`/`<CNPJ>` saem iguais ao CNPJ de entrada); `CNPJ só números: XML idêntico` (mesmo input, hash `sha256` do XML capturado **agora**, antes de mexer, fixado no teste).
  - `nfe-evento-core`: inutilização com `cnpj:'12.abc.345/01de-35'` → `<CNPJ>12ABC34501DE35</CNPJ>` e `Id` `ID<cUF><ano>12ABC34501DE35<55>...` (sem validar contra o XSD de inutilização: ver "Resoluções", item 2, e Task 5); cancelamento e CC-e aceitam chave com letras; chave minúscula é maiúscula; chave de 43 caracteres erra.
  - `produtos-fiscais-core`: `cnpj_fab` e `ipi.cnpj_prod` alfa válidos; DV errado erra com a mensagem de hoje (sem "dígitos").
  - `fiscal-core`: XML de terceiro com `<emit><CNPJ>12ABC34501DE35</CNPJ>` e `<dest>` alfa → `emitente_doc`/`tomador_doc` mantêm as letras; mesmo CNPJ com máscara e minúsculas casa; `mascaraDoc('12ABC34501DE35') === '12.ABC.345/01DE-35'`; CNPJ numérico igual ao de hoje.
  - `cnpj-paginas`: roda e **falha** (nenhuma página carrega `cnpj-core.js`).
- [ ] **Step 3: Rodar** `node --test tests/cnpj-core.test.js tests/fiscal-empresa-core.test.js tests/nota-pedido-core.test.js tests/nota-operacao-core.test.js tests/nota-pagamento-core.test.js tests/nfe-xml-core.test.js tests/nfe-evento-core.test.js tests/produtos-fiscais-core.test.js tests/fiscal-core.test.js tests/cnpj-paginas.test.js` → FAIL (só os novos; o pino segue verde).
- [ ] **Step 4: Implementar** os pontos acima (edições cirúrgicas; cada `soDig` de CNPJ vira `CC.normalizar`, cada cópia de `cnpjValido` some em favor de `CC.valido`). Tags nas 20 páginas (script node que lê e grava utf8 preservando CRLF; a tag entra logo antes da primeira tag de núcleo que usa `CnpjCore` naquela página, na prática antes de `js/financeiro-core.js` ou da primeira tag `js/*-core.js` fiscal, o que vier antes; o guarda confere).
- [ ] **Step 5: Rodar** `npm test` → PASS (os quatro protegidos intactos; `git diff` não toca neles). Smoke e2e: `nota-do-pedido nota-pagamento-cobranca` (comando em Global Constraints) → PASS.
- [ ] **Step 6: Commit** `feat(cnpj-alfa): nucleos fiscais e da NF-e usam o CnpjCore (empresa, destinatario, cartao, eventos, produtos, fiscal-core)`, `git add` dos arquivos acima (inclusive as 20 páginas).

### Task 3: DANFE — chave com letras e CODE-128 híbrido A/C

**Files:**
- Modify: `js/danfe-core.js`: `:27` `dig` (fica para o resto), `:116-117` (`chave = dig(valor(prot,'chNFe')) || dig(atributo(limpo,'infNFe','Id'))` e `chave.length !== 44` → `CC.normalizarChave(...)` e `!CC.RE_CHAVE.test(chave)`), `:179-181` `code128c` (**fica como está**, assinatura e saída iguais), `:196-198` `barrasSvg` (passa a chamar `code128`), `:287` `chaveGrupos` (usa `normalizarChave`, grupos de 4 com letras), `:288-293` `docMasc` (já aceita `[0-9A-Z]`; só conferir), `:435` `api` (+ `code128`). Nada mais em `danfe-core.js` muda.
- Test: `tests/danfe-core.test.js` (testes novos no fim; os de `code128c` l.77-100 e os hashes l.482/524/641 **intocados**), `tests/e2e/nfe-danfe.spec.js` (teste novo no fim).

**Interfaces:**
- Consumes: Task 1 `CnpjCore.RE_CHAVE`, `normalizarChave`.
- Produces: `DanfeCore.checksum128(simbolos: number[]) -> number` (`(simbolos[0] + Σ simbolos[i] × i) % 103`, `simbolos[0]` é o start, os demais vêm sem checksum e sem stop); `DanfeCore.code128(texto: string) -> { valores: number[], modulos: string }` (mesmo formato de `code128c`: `valores = [start, ..., checksum, 106]`). Pré-condição: `texto` casa `/^\d{4,}[0-9A-Z]*$/` (começa com 4 ou mais dígitos, só `[0-9A-Z]`), senão lança `Error('CODE-128 híbrido: texto inválido.')`. Texto só de dígitos e de tamanho par devolve **exatamente** `code128c(texto)`. `chaveGrupos(c)` aceita letras.
- Regra (NT Conjunta DFe 2025.001, item 6, "Orientações para o uso dos caracteres START, CODE e SHIFT"): começa em `START C` (105); em C cada par de dígitos é um símbolo (`valor = par`); **troca C→A é o código 101 e A→C é o 99** (a NT escreve "100" no texto, mas o próprio exemplo dela usa 101 e 99; 100 é Code B). Em A o símbolo de `0-9A-Z` é `ASCII − 32` (`'0'`=16, `'5'`=21, `'A'`=33). (2) run de dígitos de tamanho ímpar em C antes de um caractere não numérico: pares em C, `101` antes do último dígito (que vai em A); (3) em A, run de **4 ou mais** dígitos: par → `99` antes do grupo; ímpar → o primeiro dígito em A, `99` logo depois dele; runs de 1 a 3 dígitos ficam em A; (4) em C, caractere não numérico: `101` antes dele. Checksum `(105 + Σ valor_i × i) % 103` sobre os símbolos incluindo as trocas (posição 1 = primeiro símbolo depois do start), stop 106.

- [ ] **Step 1: Pino ANTES de mexer.** Rodar no repo atual, com uma chave só numérica de 44 dígitos do fixture de `danfe-core.test.js`: `sha256(barrasSvg(chave, {altura: 38}))` e `sha256(chaveGrupos(chave))`; fixar os dois valores literais no teste novo. (Os hashes de `danfeHtml` das l.482/641 já existem e valem.)
- [ ] **Step 2: Testes que falham** (`danfe-core.test.js`), usando um decodificador de CODE-128 escrito no teste (percorre `valores`, conhece as trocas 99/101 e os conjuntos A e C, valida checksum e stop, devolve o texto):
  - `code128: só dígitos pares = code128c`: `code128('12345678')` deepEqual `code128c('12345678')`; chave numérica de 44 = `code128c`.
  - `code128: símbolos pela regra da NT` (valores exatos, sem checksum/stop, comparados com `valores.slice(0, -2)`): `'12345678'` → `[105,12,34,56,78]`; `'1234A'` → `[105,12,34,101,33]`; `'123A'` não vale (menos de 4 dígitos no começo: lança); `'12345A'` → `[105,12,34,101,21,33]`; `'1234AB56789C'` → `[105,12,34,101,33,34,21,99,67,89,101,35]`; `'1234A5678B'` → `[105,12,34,101,33,99,56,78,101,34]`; `'1234A567B'` → `[105,12,34,101,33,21,22,23,34]`; `'1234A56789'` → `[105,12,34,101,33,21,99,67,89]`.
  - `checksum128: exemplo da NT`: `checksum128([105,52,25,101,33,34,99,83]) === 30` (soma 1987, mod 103; é a lista do exemplo `5225AB83` da NT, que troca para C só por causa do "83"; a regra de 4 ou mais dígitos não gera essa lista, por isso o teste cobre só o cálculo) e, em todo caso gerado acima, o penúltimo valor de `code128(t).valores` é `checksum128(valores.slice(0, -2))`.
  - `code128: chaves com letras decodificam de volta`: chaves de 44 montadas com `NfeXmlCore.chave` (aceita qualquer CNPJ com 12 caracteres `[0-9A-Z]` e 2 dígitos) para `12ABC34501DE35`, `A2B3C4D5E6F735`, `12345A678B9035`, `123456A7890135`... (letras isoladas, runs de 1, 3, 4 e 5 dígitos, letras no início e no fim do CNPJ) e `ABCDEFGHIJKL80`; o decodificador devolve a chave e o checksum bate; todo símbolo está entre 0 e 106 e `modulos` só tem `0`/`1`, terminando no stop.
  - `DANFE: chave numérica igual byte a byte` (os dois hashes do Step 1 e `danfeHtml` do fixture com o hash já fixado).
  - `lerNfeProc: chave com letras` (nfeProc montado com `NfeXmlCore.montar` + protocolo, emitente alfa): `lerNfeProc(...)` não devolve `null`, `chave` com 44 e letras, `Id="NFe..."` sem protocolo `chNFe` também; `danfeHtml` mostra `chaveGrupos` em grupos de 4 com letras, `barrasSvg` com mais módulos que o numérico, e o CNPJ do emitente no `docMasc` `12.ABC.345/01DE-35`.
  - e2e `nfe-danfe.spec.js`, `DANFE com chave com letras mostra a chave em grupos e as barras`: dois `nfeProc` (um alfa, um numérico) como nos testes vizinhos; "Ver DANFE" do alfa mostra a chave em grupos de 4 com letras e um `svg` de barras; o numérico igual ao de antes.
- [ ] **Step 3: Rodar** `node --test tests/danfe-core.test.js` → FAIL (só os novos).
- [ ] **Step 4: Implementar** `code128` (varredura por runs; reaproveita `PADROES` e a tabela de `code128c`), `barrasSvg` e `chaveGrupos`/`lerNfeProc` como acima.
- [ ] **Step 5: Rodar** `npm test` → PASS e e2e `nfe-danfe` → PASS.
- [ ] **Step 6: Commit** `feat(cnpj-alfa): DANFE com chave com letras e CODE-128 hibrido A/C (chave numerica identica)`, `git add js/danfe-core.js tests/danfe-core.test.js tests/e2e/nfe-danfe.spec.js`.

### Task 4: Módulos não fiscais — fornecedor, contas a pagar, financeiro, boleto, certificado, NFS-e

**Files:**
- Modify (pontos de chamada):
  - `js/app.js`: máscaras `:10957-10966` `mascaraCnpjCpf` (→ `CnpjCore.mascaraDoc`) e `:10967-10974` `mascaraCNPJ` (→ `mascaraParcial`; ambas gravam `el.value` em maiúscula); `:10979` `consultarCNPJ` e `:10992-10998` `buscarCNPJ` (normalizam; consulta só quando `valido`; falha do serviço segue o caminho de hoje, sem mensagem nova); `:11042-11051` `empresaCnpjMudou`; `:11090-11097` `salvarFornecedor` (duplicidade por `CnpjCore.igual`); `:11466` filtro `filtrarFornecedorPorCNPJ` (`normalizar` nos dois lados, em minúsculas e com máscara); `:17835-17848` `validarCNPJ` (vira `CnpjCore.valido`, nome e usos mantidos: `:18209`, `:18297-18298`, `:18760`); `:18199-18222` `onCnpjContaPagarInput` (11 → CPF, 14 caracteres ou letra → CNPJ), `:18256-18257`, `:18277-18299` (`docForn`), `:18530` `_mascaraDocFornecedor`, `:18548-18552`, `:18691-18696` `_docEhDaEmpresa` (`mesmaRaiz`), `:18703-18710` `_completarCredorImportado` (`igual`), `:18759-18760` (CNPJ lido do texto do DANFE em PDF: regex com letras só na forma pontuada `[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}/[0-9A-Z]{4}-\d{2}` mais os 14 dígitos corridos de hoje, e só vale se `valido`). Armazenados (`db.fornecedores[].cnpj`, `contas_pagar[].cnpj_fornecedor`, `pedidos_compra.cnpj_fornecedor` `:12160`, `sc_empresa.cnpj`) seguem como são (com ou sem máscara); só as comparações mudam.
  - `js/financeiro-core.js`: `:205-209` `acharContaDuplicadaNota` (`dig(cnpj)` → `CnpjCore.normalizar`). `js/fin-cat-core.js`: `:64` `digitos`, `:119-124`, `:169-171` (casa fornecedor por CNPJ → `igual`).
  - `js/boleto-core.js`: `:8`, `:22-34` `validarCNPJ` (→ `valido`), `:35` `docValido`, `:237-238` `reCnpjG`, `:241-249` `docsEm`, `:463` e `:539` `empresaDoc`. `:323-326` (CNPJs fixos da RFB/Caixa) ficam.
  - `js/certificado-core.js`: `:8` `soDigitos`, `:14-30` `cnpjDoSan` (OID `2.16.76.1.3.3`: `normalizar` do texto e exige `valido` **ou** 14 caracteres como hoje exige 14 dígitos), `:69` fallback do CN, `:96-100` `cnpjConfere` (→ `CnpjCore.confere`). `js/certificado.js`: `:59-60` `fmtCnpj`, `:126` `avisoCnpj`.
  - `js/nfse-dps-core.js`: `:14`, `:36` `cnpjValido` (a cópia some), `:134` `tomadorDoPedido`, `:156-160` `docEmp`/`tipoInsc`, `:174-176`, `:214` (`Id` da DPS: `'DPS' + ... + docEmp.padStart(14,'0')`, o `docEmp` normalizado mantém as letras), `:227` `:230` (`CNPJ` × `CPF` por `tipoDoc`). `js/nfse-retorno-core.js`: `:16`, `:69`. `js/nfse-envio-core.js`: `:142` e `js/nfse-emissao.js`: `:393` (`/<toma>\s*<(?:CPF|CNPJ)>(\d+)</` → `([0-9A-Za-z]+)` com `normalizar`). Conferir `js/nfse-emissao.js:176` e `js/fin-notas.js:249` (campo livre "CPF/CNPJ" do tomador): normalizar o que vai para o núcleo.
  - Cada arquivo acima que ainda não carrega `CnpjCore` ganha o `const CC` (molde em Global Constraints). `js/app.js`, `js/certificado.js`, `js/nfse-emissao.js` e `js/fin-notas.js` usam o global `CnpjCore` (a tag da Task 2 já cobre as 20 páginas; o guarda da Task 2 confere).
- Create: `tests/pfx-alfa-ajuda.js` (`gerarPfxAlfa({ cnpj, senha }) -> Buffer`: gera com `forge` um certificado autoassinado com SAN `otherName` OID `2.16.76.1.3.3` contendo o `cnpj` e o exporta em PKCS#12; usado aqui e na Task 5).
- Test: `tests/financeiro-core.test.js`, `tests/fin-cat-core.test.js`, `tests/boleto-core.test.js`, `tests/certificado-core.test.js`, `tests/nfse-dps-core.test.js`, `tests/nfse-retorno-core.test.js`, `tests/nfse-envio-core.test.js`. `js/app.js` não é testável em Node: a cobertura dele é o e2e da Task 6 e o `grep` de aceite do Step 5.

**Interfaces:**
- Consumes: Task 1 (`normalizar/valido/tipoDoc/mascaraDoc/mascaraParcial/igual/mesmaRaiz/confere`).
- Produces: `CertificadoCore.cnpjConfere(a, b) -> true | false | null` (agora via `CnpjCore.confere`, mesmo contrato); `CertificadoCore.lerPfx(...)` devolve `cnpj` normalizado (maiúsculas, sem máscara, só dígitos para certificado numérico); `window.validarCNPJ(v) -> boolean`; `window.mascaraCNPJ(el)`, `window.mascaraCnpjCpf(el)` aceitam letras e gravam maiúsculas.

- [ ] **Step 1: Testes que falham:**
  - `financeiro-core`: conta duplicada de nota com CNPJ do fornecedor em máscara/minúscula contra o normalizado, e CNPJ alfa.
  - `fin-cat-core`: fornecedor casa por CNPJ alfa, com máscara, minúsculas e legado `12.345.678/0001-95` × `12345678000195`.
  - `boleto-core`: `validarCNPJ` alfa e numérico; texto de boleto/DANFE com `12.ABC.345/01DE-35` achado por `docsEm`; texto com `ABCDEFGHIJKLMN` e `12.ABC.345/01DE-36` **não** vira CNPJ; empresa `12ABC34501DE35` reconhecida como `empresaDoc`.
  - `certificado-core`: certificado gerado por `gerarPfxAlfa` com `12ABC34501DE35` → `lerPfx` devolve `cnpj: '12ABC34501DE35'`; com o CNPJ numérico (fixtures de hoje) igual a hoje; SAN com valor minúsculo/máscara → normalizado; `cnpjConfere('12ABC34501DE35','12.abc.345/01de-35') === true`, numérico × alfa `false`, vazio `null`.
  - `nfse-dps-core`: prestador e tomador alfa → `<CNPJ>12ABC34501DE35</CNPJ>` em `<prest>`/`<toma>` e o `Id` da DPS com as letras; `tipoInsc` 2 para alfa; CPF e CNPJ numérico idênticos a hoje (`sha256` do XML de um caso numérico, fixado antes de mexer). `nfse-retorno-core`: `emit.doc` alfa preservado; `nfse-envio-core`: `<toma><CNPJ>` alfa lido.
- [ ] **Step 2: Rodar** `node --test tests/financeiro-core.test.js tests/fin-cat-core.test.js tests/boleto-core.test.js tests/certificado-core.test.js tests/nfse-dps-core.test.js tests/nfse-retorno-core.test.js tests/nfse-envio-core.test.js` → FAIL (só os novos).
- [ ] **Step 3: Implementar** os pontos acima. Em `certificado-core.js` documentar no cabeçalho: "se a ICP-Brasil gravar letras funciona; não confirmado" (pendência na Task 7).
- [ ] **Step 4: Rodar** `npm test` → PASS.
- [ ] **Step 5: Aceite por `grep`:** `grep -n "replace(/\\\\D/g" js/app.js` não pode mais listar nenhuma linha que trate CNPJ (CPF, CEP, telefone e outros ficam); registrar no commit as linhas que sobraram e por quê. `grep -rn "\\\\d{14}" js/*.js` idem (fora `servidor`).
- [ ] **Step 6: Commit** `feat(cnpj-alfa): fornecedor, contas a pagar, financeiro, boleto, certificado e NFS-e aceitam CNPJ alfanumerico`, `git add` dos arquivos acima.

### Task 5: Servidor — XML × certificado com o `CnpjCore`

**Files:**
- Modify: `servidor/nfe.js`: `:25` (novo `const CnpjCore = require('../js/cnpj-core.js');` junto do `NfeEventoCore`), `conferirNfe` `:165-169` (CNPJ do emitente), `conferirEvento` `:340-344`, `conferirInut` `:361-363` (e o `esperado` do `Id` `:365`, que compara `ID`+cUF+ano+`cnpj`: usar o `cnpj` normalizado); `servidor/nfse.js`: `:9-13` (novo `require`), `conferirDps` `:124-125` (CNPJ do `<prest>`). Cada comparação vira `CnpjCore.confere(cnpjDoXml, cred.cnpj) === false` (mantém `cnpj && cred.cnpj` implícito: `null` não bloqueia) e as mensagens e o `codigo: 'cnpj_diferente'` ficam iguais. `servidor/certificado.js:47,82` só repassa `r.cnpj` (sem mudança). `servidor/diagnostico.js:31` só exibe.
- Test: `tests/servidor-nfe.test.js`, `tests/servidor-nfe-eventos.test.js`, `tests/servidor-nfse.test.js`; reutiliza `tests/pfx-alfa-ajuda.js` (Task 4).

**Interfaces:**
- Consumes: Task 1 `CnpjCore.confere`; Task 4 `gerarPfxAlfa`.
- Produces: nenhuma função nova; o comportamento HTTP de `cnpj_diferente` não muda para CNPJs numéricos.

- [ ] **Step 1: Sonda das XSD vendorizadas (Resoluções, item 2), antes de mexer.** Rodar `nfe-xsd.js` do servidor sobre uma inutilização e um cancelamento com chave/CNPJ alfa e anotar quais o XSD oficial de hoje recusa (`leiauteInutNFe` `ID[0-9]{41}`, `leiauteEventoCancNFe`/`leiauteCCe` `ID[0-9]{52}` e `TChNFe [0-9]{44}`, `tiposBasico_v1.03` `TCnpj [0-9]{14}`). **Não editar nenhum `.xsd`** (`servidor/schemas/nfe/LEIA-ME.txt` diz "nenhum arquivo foi alterado"). Resultado vai para a Task 7 (pendências); os testes desta task de inutilização/evento alfa afirmam o comportamento medido (recusado pelo XSD vendorizado com a mensagem de hoje) e **não** o contrário.
- [ ] **Step 2: Testes que falham:**
  - `servidor-nfe`: autorizar NF-e com emitente `12abc34501de35`/máscara no XML contra certificado alfa (`gerarPfxAlfa`, cnpj `12ABC34501DE35`) → passa a conferência; contra o certificado numérico de hoje → `cnpj_diferente` com a mensagem de hoje; certificado e XML numéricos iguais → como hoje (teste existente intacto); certificado sem CNPJ → não bloqueia.
  - `servidor-nfe-eventos`: `conferirEvento` e `conferirInut` com CNPJ alfa igual ao do certificado alfa → passa a conferência de CNPJ e o `Id` da inutilização com letras confere (o restante segue o resultado da sonda); com CNPJ diferente → `cnpj_diferente`.
  - `servidor-nfse`: DPS com `<prest><CNPJ>12ABC34501DE35` contra certificado alfa ok; contra numérico → mensagem de hoje.
- [ ] **Step 3: Rodar** `node --test tests/servidor-nfe.test.js tests/servidor-nfe-eventos.test.js tests/servidor-nfse.test.js` → FAIL (só os novos).
- [ ] **Step 4: Implementar** os três pontos de `nfe.js` e o de `nfse.js`.
- [ ] **Step 5: Rodar** `npm test` → PASS.
- [ ] **Step 6: Commit** `feat(cnpj-alfa): servidor compara o CNPJ do XML com o do certificado pelo CnpjCore`, `git add servidor/nfe.js servidor/nfse.js tests/servidor-nfe.test.js tests/servidor-nfe-eventos.test.js tests/servidor-nfse.test.js`.

### Task 6: Telas — campos de CNPJ sem teclado numérico, maiúscula ao digitar, e2e

**Files:**
- Modify:
  - `empresa.html`: `:72` `#emp-cnpj` (`maxlength 18`, `oninput="empresaCnpjMudou"`), `:142` `#fis-cnpj` (`maxlength 18`, `FiscalEmpresa.cnpjMudou`), `:457` `#nfe-id-adicional` (`inputmode="numeric"` sai; `autocapitalize="characters"`; `oninput="mascaraMaiuscula(this)"`).
  - `fornecedores.html`: `:36` `#forn-cnpj` (`mascaraCNPJ`), `:172-173` `#pc-busca-cnpj` (`mascaraCNPJ` + `filtrarFornecedorPorCNPJ`); `js/app.js:18085` `#cpm-cnpj` (`mascaraCnpjCpf`): só `autocapitalize="characters"` e conferir que não há `inputmode="numeric"`.
  - `js/fiscal-empresa.js`: `:18-21` `mascaraCnpj` (→ `CnpjCore.mascara`), `:420` `emp.cnpj` guardado com máscara (continua com máscara, agora em maiúsculas e com letras; `normalizarDados` o reduz), `:448-457` `cnpjMudou` (`mascaraCNPJ`, consulta); `:273` só repassa `dados.cnpj`.
  - `js/nota-pedido.js`: inputs `:478` `#np-op-intermed-cnpj`, `:490` `#np-op-idadic`, `:597` `CNPJPag`, `:601` CNPJ da credenciadora, `:603` `CNPJReceb` (`inputmode="numeric"` sai, `autocapitalize="characters"`, `oninput="mascaraMaiuscula(this)"`); `:26-27` campos `cnpj` de `refNF`/`refNFP`; `:796` `#np-d-doc` (destinatário, campo livre CPF/CNPJ: `oninput="mascaraMaiuscula(this)"`).
  - `js/nfse-emissao.js`: `#ne-tom-doc` (≈`:176`); `js/fin-notas.js`: `#nf-tom-doc` (≈`:249`); `js/produtos-fiscais.js`: `#pf-cnpj-fab` (≈`:232`) e `#pf-ipi-cnpj_prod` (≈`:362`): mesmo tratamento (sem `inputmode="numeric"`, maiúscula ao digitar).
  - `js/mascaras-core.js`: se algum id acima não for excluído da capitalização automática de nomes por `ehExcluidoPorNome`, acrescentar o trecho que falta em `SUBSTR`/`TOKENS` (os que têm `cnpj` e `doc` já estão); `tests/mascaras-core.test.js` ganha um teste que percorre a lista de ids acima e exige `ehExcluidoPorNome(id) === true`; `tests/mascaras-lint.test.js` continua verde.
  - Os scripts: **nenhuma tag nova** (a Task 2 já pôs `cnpj-core.js` nas 20 páginas; `empresa.html` e `fornecedores.html` carregam `app.js`/`mascaraMaiuscula`).
- Create: `tests/e2e/cnpj-alfanumerico.spec.js`.
- Test: `tests/mascaras-core.test.js`, `tests/e2e/cnpj-alfanumerico.spec.js`, specs vizinhas `empresa-abas`, `nota-pagamento-cobranca`, `nota-do-pedido`.

**Interfaces:**
- Consumes: Tasks 1, 2 e 4 (`mascaraMaiuscula` e `mascaraCNPJ` do `app.js`, `CnpjCore`).
- Produces: nada novo para outras tasks.

- [ ] **Step 1: e2e que falham** (`cnpj-alfanumerico.spec.js`; relógio fixo 22/12/2026, sem rede; empresa Regime Normal e SEFAZ falsa como em `nota-pagamento-cobranca.spec.js`; XML capturado como lá):
  - `empresa: CNPJ alfanumérico digitado em minúsculas vira máscara maiúscula e é guardado` (`#emp-cnpj` ← `12abc34501de35` → `12.ABC.345/01DE-35`; salvar; `sc_empresa.cnpj` mantém letras; na aba Dados fiscais `#fis-cnpj` idem; CNPJ com DV errado mostra a mensagem do núcleo).
  - `destinatário: CNPJ alfanumérico na nota` (`#np-d-doc` ← `12abc34501de35` fica maiúsculo; enviar; o XML capturado tem `<dest><CNPJ>12ABC34501DE35</CNPJ>`, `noXsd`).
  - `fornecedor: CNPJ alfanumérico` (cadastrar com `12abc34501de35`; reabrir mostra a máscara; cadastrar o mesmo em outra grafia dá duplicidade; filtro por `#pc-busca-cnpj` achando por `12abc345`; legado numérico com máscara segue achado).
  - `cartão: credenciadora e recebedor alfanuméricos` (forma `03`, `tpIntegra 1`, `CNPJ` da credenciadora `12abc34501de35`, autorização; `<card>` do XML com o CNPJ em maiúsculas; credenciadora com DV errado → o bloqueio de hoje no `#np-bloqueios`).
  - `campos de CNPJ não pedem teclado numérico` (nenhum dos ids acima tem `inputmode="numeric"`).
- [ ] **Step 2: Rodar o e2e → FAIL** (comando em Global Constraints, spec `cnpj-alfanumerico`).
- [ ] **Step 3: Implementar** as telas nos pontos acima (a tela não decide nada: quem diz o que está errado é o núcleo).
- [ ] **Step 4: Rodar** `cnpj-alfanumerico empresa-abas nota-pagamento-cobranca nota-do-pedido nfe-danfe fornecedores-cnpj` se existir spec de fornecedores (`ls tests/e2e | grep -i fornec`; rodar as que existirem) e `node --test` completo → PASS (flaky conhecidos re-rodados sozinhos).
- [ ] **Step 5: Commit** `feat(cnpj-alfa): telas com CNPJ alfanumerico (sem teclado numerico, maiuscula ao digitar) e e2e`, `git add` dos arquivos acima.

### Task 7: Documentação, pendências, cache-bust e verificação final

**Files:**
- Modify: `FUNCIONALIDADES_SCTECH.txt`, `docs/superpowers/pendencias-gerais.md`, todos os `*.html` da raiz, `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`.

**Interfaces:** nenhuma (só texto e `?v=`).

- [ ] **Step 1:** `FUNCIONALIDADES_SCTECH.txt` (depois da entrada "Pagamento completo e cobrança (parte 4a)"): entrada "CNPJ alfanumérico em todo o sistema" com o que existe de fato (regra oficial, núcleo único, maiúscula ao digitar, empresa/destinatário/intermediador/cartão/eventos/inutilização/produtos fiscais/fornecedor/contas a pagar/boleto/certificado/NFS-e/servidor, DANFE com chave com letras e CODE-128 híbrido A/C, nada migrado) e o que **não** existe (consulta externa de CNPJ com letras, cadastro de CNPJ em clientes). Ajustar linhas que digam "14 dígitos" ou "só números" para CNPJ.
- [ ] **Step 2:** `docs/superpowers/pendencias-gerais.md`, seção "CNPJ alfanumérico — menores deixados para depois": **NÃO CONFIRMADO** (testar em homologação): NFS-e Nacional aceitar CNPJ alfanumérico no leiaute e na `Id` da DPS (`DPS` + 42 caracteres); `2.16.76.1.3.3` do e-CNPJ ICP-Brasil gravar letras; `publica.cnpj.ws` aceitar CNPJ com letras (busca de dados do fornecedor/empresa); XSD de inutilização/cancelamento/CC-e do pacote oficial vendorizado ainda numérico (resultado da sonda da Task 5; baixar o pacote atualizado quando publicado, sem editar os atuais); a NT 2025.001 escreve "código 100" no texto mas usa 101/99 no exemplo (implementado 101 e 99). Pergunta aberta do spec (dono/contador): algum cliente já tem CNPJ alfanumérico (empresa aberta depois de julho de 2026)? Subseção "Decisões do plano": normalização só tira `. / - espaço`; todos o mesmo caractere é inválido (mais rígido que a referência da RFB, que só recusa zeros).
- [ ] **Step 3:** cache-bust `20261261a` → `20261262a` em todos os lugares (todas as `*.html` da raiz, inclusive a tag `cnpj-core.js` da Task 2, `js/nfse-emissao.js` e as asserções de `tests/e2e/nfse-diagnostico.spec.js`); `grep -rn 20261261a .` sem resultado fora de `docs/`, `Docs/` e `.superpowers/` (script node que lê e grava utf8 preservando CRLF; nunca `sed -i`).
- [ ] **Step 4:** `npm test` PASS (1844 de hoje mais os novos, 0 falhas) e e2e completo verde (exceto os flaky conhecidos, re-rodados sozinhos): `discrepancias-backup:151`, `financeiro-pendencias-r3-fase0:288`, `persianas-pedido:121`, `rotas-mapas` 202/215/230, `importar-boleto:154`, `fin-novo-lancamentos`, `financeiro-pendencias-r2-sobras:154`, `nfse-config:142`.
- [ ] **Step 5: Commit** `docs: CNPJ alfanumerico (funcionalidades, pendencias e cache-bust)`.
