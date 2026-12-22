# NF-e parte 4b: transporte (`transp`) e rateio de frete, seguro e outras despesas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Emitir o grupo `transp` inteiro do XSD (transportadora, retenção de ICMS, veículo/reboques ou vagão ou balsa, volumes e lacres), ratear frete, seguro e outras despesas do cabeçalho da nota nos itens com `ICMSTot` e `vNF` batendo ao centavo, validar tudo antes de emitir e completar o bloco do transportador no DANFE.

**Architecture:** Um núcleo UMD novo, `js/nota-transporte-core.js` (`NotaTransporteCore`: `normalizar`, `validar`, `avisos`, `paraXml`, `centavos`), no molde de `nota-pagamento-core` e `nota-cobranca-core`. O rateio é uma função nova de `js/nota-pedido-core.js` (`ratearCabecalho`), que reaproveita `repartir` e roda antes de `calcularItem` e de `agrupar`. `nfe-xml-core.js` troca o `modFrete` fixo por `NotaTransporteCore.paraXml`; a tela da nota ganha a seção "Transporte e despesas"; o DANFE lê todos os `vol`. Sem dados novos, o XML é byte a byte o de hoje.

**Tech Stack:** JS puro (UMD), `node --test`, Playwright (harness fora do repo, SEFAZ falsa), validação XSD offline com `xmllint-wasm` (`tests/nfe-xsd-ajuda.js`, `noXsd`).

**Spec:** `docs/superpowers/specs/2026-12-22-nfe-p4b-transporte-design.md` (autoridade). Recon com pontos de chamada em `C:/Users/Asus/AppData/Local/Temp/claude/aae5fd42919245dc/3f736a73-4dea-447f-9044-ec9c5adcbbe0/scratchpad/recon-p4b.md` (números de linha são de hoje; confira no arquivo, eles andam). Branch `feat/nfe-p4b-transporte`, empilhada no PR #81. `<BASE>` abaixo = `bd7d888` (commit do spec). Linha de base antes de começar: `npm test` verde (anotar o total).

## Global Constraints

- **Protected regression tests.** The four protected regression tests in tests/nfe-xml-core.test.js ("regressão: sem exterior ..." ×3 and "regressão 3c1: sem grupos novos o XML é igual ao de antes") are never edited. A nota without frete, seguro, outros or transport data must produce a byte-identical XML. The check command is `for r in <BASE> HEAD; do git show $r:tests/nfe-xml-core.test.js | awk '/^test\(.regress/{p=1} p{print} p&&/^}\);/{p=0}' | md5sum; done`, and the result must be bb0f062bf70e62658fa706ccbe1e86a9.
- **XSD validation.** Every NF-e test XML passes the official XSD through `noXsd` (tests/nfe-xsd-ajuda.js).
- **No network.** Tests never touch the network or the SEFAZ.
- **Fiscal directive.** The contador configures; the developer never presumes codes, rates or bases. Items marked NÃO CONFIRMADO only warn and never block.
- **CNPJ.** CNPJ handling goes through CnpjCore (js/cnpj-core.js: normalizar, valido, tipoDoc, mascaraDoc, MSG_INVALIDO). Uppercasing is ASCII-only. js/cnpj-core.js is already loaded on all 20 pages, and the guard tests are tests/cnpj-paginas.test.js and tests/cnpj-campos.test.js. The transportadora CNPJ input must not use `inputmode="numeric"`.
- **File handling.** utf8, preserving CRLF; never `sed -i`; commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; `git add` only the task's files: never `-A`, never `.superpowers`. Confira o fim de linha de cada arquivo antes de editar (`.js`, `.html`, `.md`, `.txt` do repo são CRLF).
- **Cache-bust.** The current value is `?v=20261262a`. The final task bumps it to `20261263a` everywhere, including js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js and tests/cnpj-paginas.test.js. Use a node script. A tag nova de `js/nota-transporte-core.js` (Task 6) já nasce com `?v=20261262a`.
- **e2e commands.** Server: `cd /c/Users/Asus/Desktop/SCTech/Projeto && RAIZ=c:/Users/Asus/Desktop/SCTech/Projeto PORTA=4771 node tests/e2e/servidor.js`. Run: `cd /c/Users/Asus/AppData/Local/Temp/sctech-e2e && BASE=http://localhost:4771 NODE_PATH=$PWD/node_modules TESTDIR=c:/Users/Asus/Desktop/SCTech/Projeto/tests/e2e npx playwright test -c repo.config.js --workers=4 --reporter=line <spec>`. Stop only the server you started. Known flaky specs: discrepancias-backup:151, financeiro-pendencias-r3-fase0:288, persianas-pedido:121, rotas-mapas 202/215/230, importar-boleto:154, fin-novo-lancamentos, financeiro-pendencias-r2-sobras:154, nfse-config:142. Fora a Task 8, só as specs citadas.
- **Árvore de trabalho.** Há arquivos modificados que não são desta parte (`tests/cnpj-campos.test.js`, `tests/nfe-xml-core.test.js`, `tests/servidor-nfe.test.js` no início): conferir `git diff` antes de cada commit e só adicionar o que a task mexeu; nunca reverter o trabalho alheio.
- **Valores e formato (spec, XSD).** Reais com ponto e 2 casas; pesos com ponto e exatamente 3 casas (TDec_1203), vírgula aceita na tela, sem passar por `float`; vazios omitidos; `din` omite zero (TDec_1302Opc não aceita 0). Máximos: 5 reboques, 5000 volumes, 5000 lacres por volume. Todas as mensagens começam com `Transporte: ` (exceto as duas de despesas, textos no spec) e citam a rejeição oficial quando há.
- **Fora desta parte:** frete no pedido, cadastro de transportadoras, mudar as bases de ICMS/IPI/ST/PIS/COFINS/DIFAL/IBS/CBS, restaurar transporte ao reabrir/corrigir nota, ratear frete em serviço, editar `.xsd` vendorizado.

## Review Focus

Entradas que o spec implica e nenhuma task testaria por si só (cada linha tem seu teste na task indicada):

- Reboque sem veículo e `vol` só com lacre: nunca bloqueiam (aviso no primeiro; no segundo o volume é emitido só com `lacres`). (Tasks 1 e 2)
- `vol` totalmente vazio no meio da lista (volume 2 de 3): descartado sem erro e sem deslocar a numeração das mensagens dos demais. (Task 1)
- Cabeçalho editado depois de editar um item: redistribui e descarta as edições por item daquele campo; item editado depois: o cabeçalho vira a soma. (Tasks 3 e 6)
- Frete rateado sobre linhas com `vProd` zero e pedido sem nenhuma linha de produto (só serviço): nada de divisão por zero nem de frete perdido sem aviso. (Task 3)
- Nota antiga (tentativa guardada sem `frete.transporta`) reenviada: `iniciar`/reenvio não quebra e o XML sai com só `modFrete`. (Task 4)
- DANFE de XML de terceiros com `vol` sem `qVol`, com `pesoB` sem `pesoL`, ou `transp` sem `transporta`: não quebra e não mostra `NaN`. (Task 5)

**Resoluções do plano sobre o spec** (vão para `pendencias-gerais.md` na Task 8):
1. *Regra 544 (IE × UF):* o repositório não tem validador de IE por UF e a diretriz proíbe presumir algoritmo. O núcleo valida só o formato (`ISENTO` ou 2 a 14 dígitos) com a mensagem da 544; o dígito verificador por UF fica NÃO CONFIRMADO.
2. *Zeros à esquerda em pesos e valores:* `normalizar` tira os zeros à esquerda da parte inteira (`012,500` vira `12.500`), em vez de rejeitar; `0,0005` (mais de 3 casas) é erro. Sem vírgula, o ponto é decimal (`12.5` = 12,5); com vírgula, os pontos são milhar (`1.234,567` = 1234.567).
3. *Edição por item:* o rateio roda antes de `agrupar`, então as edições por item são indexadas pela posição em `divisao.linhas` (as linhas de produto da nota antes do agrupamento); a tabela "Ver por item" lista essas linhas.
4. *Textos dos dois avisos* (o spec não os fixa): `Transporte: há frete, seguro ou outras despesas com a modalidade 9 (sem ocorrência de transporte); confira a modalidade.` e `Transporte: há reboque sem veículo; confira.`
5. *Existência do município do `retTransp`* (288) é conferida em `nfe-xml-core.js` contra a tabela `municipios` (como `nota-operacao-core.js:410`); o núcleo só valida o formato (7 dígitos).

---

### Task 1: `js/nota-transporte-core.js` — normalizar, validar (formato) e `paraXml`

**Files:**
- Create: `js/nota-transporte-core.js`
- Test: `tests/nota-transporte-core.test.js` (novo)

**Interfaces:**
- Consumes: `CnpjCore` (`const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;`); CPF por `FiscalEmpresaCore.cpfValido` (já exportado em `js/fiscal-empresa-core.js`, sem terceira cópia; mesmo padrão `const FE = () => ...`).
- Produces `NotaTransporteCore` (UMD; global `NotaTransporteCore`):
  - `normalizar(frete: any) -> Frete`: sempre devolve o objeto completo do spec (`modFrete` default `'9'`; `transporta{doc,xNome,IE,xEnder,xMun,UF}`; `retTransp{vServ,vBCRet,pICMSRet,vICMSRet,CFOP,cMunFG}`; `veiculo{placa,UF,RNTC}`; `reboques[]`; `vagao`; `balsa`; `volumes[{qVol,esp,marca,nVol,pesoL,pesoB,lacres[]}]`; `vFrete,vSeg,vOutro`). Texto com `trim`; `doc` por `CC.normalizar` (CNPJ, maiúscula ASCII) ou só dígitos (CPF, 11 dígitos sem letra); `IE`, `UF`, `CFOP` e placa em maiúscula ASCII (placa sem hífen nem espaço); reais e percentual em forma canônica (`'1234.50'`; vazio fica `''`; texto que não é número fica como digitado para o `validar` acusar); pesos em `'12.500'`; `volumes` totalmente vazios (nenhum campo e nenhum lacre) descartados; lacres vazios descartados; aceita entrada não-objeto (devolve o padrão).
  - `centavos(texto: string) -> number | null`: reais em centavos inteiros (`''` → 0; inválido, negativo ou com mais de 13 inteiros/2 casas → `null`); mesma gramática de vírgula/ponto da Resolução 2.
  - `validar(frete: any, ctx?: object) -> string[]`: mensagens do spec, sobre o `frete` já normalizado por dentro. Nesta task, só as regras que não dependem da operação (a `ctx` é usada na Task 2).
  - `avisos(frete: any, despesas?: {vFrete:number,vSeg:number,vOutro:number}) -> string[]` (Task 2).
  - `paraXml(frete: Frete, el: (nome, valor) => string, tag: (nome, conteudo) => string) -> string`: o grupo `transp` completo na ordem do XSD (usa os ajudantes `el`/`tag` de `nfe-xml-core.js`; vazios omitidos). Só `modFrete` quando nada mais foi informado.

- [ ] **Step 1: Testes que falham** (`tests/nota-transporte-core.test.js`):
  - `normalizar: padrão`: `normalizar(undefined)` e `normalizar({})` têm `modFrete === '9'`, `reboques` e `volumes` `[]`.
  - `normalizar: CNPJ alfanumérico em minúsculas`: `transporta.doc` de `'12.abc.345/01de-35'` → `'12ABC34501DE35'`; CPF `'529.982.247-25'` → `'52998224725'`; placa `'abc-1d23'` → `'ABC1D23'`; UF `' sp '` → `'SP'`.
  - `normalizar: pesos` (tabela entrada → saída): `'12,5'→'12.500'`, `'0,5'→'0.500'`, `'1.234,567'→'1234.567'`, `'0'→'0.000'`, `'012,500'→'12.500'`, `'12.5'→'12.500'`; `'0,0005'`, `'-1'`, `'abc'` ficam como digitados e `validar` acusa.
  - `centavos`: `'100,00'→10000`, `'1.234,56'→123456`, `'0,01'→1`, `''→0`, `'-1'→null`, `'1,234'→null`, 14 inteiros → `null`.
  - `validar: modFrete`: `'5'` → `Transporte: escolha a modalidade do frete.`; `'0','1','2','3','4','9'` passam.
  - `validar: 845`: `modFrete '9'` com `transporta.xNome` preenchido → `Transporte: com a modalidade 9 (sem ocorrência de transporte) não informe a transportadora (rejeição 845).`; com `'0'` não erra.
  - `validar: transportadora`: CNPJ `'00000000000000'` e `'12ABC34501DE36'` → `Transporte: transportadora: ` + `CnpjCore.MSG_INVALIDO` (rejeição 542); `'12ABC34501DE35'` e `'1345C3A5000106'` passam; CPF `'11111111111'` e `'52998224725'`+1 dígito errado → `Transporte: transportadora: o CPF não é válido (rejeição 543).`; CPF `'52998224725'` passa; sem documento não erra; `xNome` de 1 e de 61 caracteres → `Transporte: transportadora: o nome deve ter de 2 a 60 caracteres.` (2 e 60 passam); `xEnder`/`xMun` de 61 → erro; IE sem UF → `Transporte: transportadora: informe a UF junto com a inscrição estadual (rejeição 559).`; IE `'ABC'` com UF → mensagem 544 do spec (Resolução 1); `'ISENTO'` e `'123456789'` passam; UF `'EX'` passa, `'XX'` erra.
  - `validar: retTransp`: só `vServ` preenchido → `Transporte: retenção de ICMS: informe os seis campos ou nenhum.`; os seis válidos passam; `CFOP '4101'` e `'51011'` erram (padrão `[1,2,3,5,6,7]` + 3 dígitos, mensagem citando a rejeição 722); `cMunFG '123'` erra (formato, 7 dígitos; mensagem citando a rejeição 288); `pICMSRet '12'` passa, `'1000'` e `'0,12345'` erram; valor com 3 casas erra.
  - `validar: veículo, vagão, balsa, reboques`: placa `'ABC1D23'`, `'ABC1234'`, `'ABCD123'`, `'AB1234C'` (7 `[A-Z0-9]`) passam e `'abc1234'`/`'ABC-1234'` normalizam e passam; `'ABC12'` erra com `Transporte: veículo: a placa deve ter 7 caracteres (ex.: ABC1D23 ou ABC1234), em maiúsculas e sem hífen.`; reboque 2 com placa ruim → `Transporte: reboque 2: ...`; UF `'XX'` do veículo → `Transporte: veículo: a UF não existe.`; RNTC de 21 caracteres erra; **5 reboques passam, 6** → `Transporte: no máximo 5 reboques.`; veículo + vagão, vagão + balsa, veículo + balsa → `Transporte: informe só veículo (com reboques), ou vagão, ou balsa; não dois deles.`; vagão sozinho (1 a 20 caracteres, 21 erra) passa; reboque sem veículo passa (sem erro).
  - `validar: volumes`: `qVol '12a'` → `Transporte: volume 1: a quantidade deve ter só algarismos (até 15).`; `qVol` de 16 dígitos erra; `esp` de 61 caracteres erra; peso líquido `'1,2345'` → `Transporte: volume 1: o peso líquido deve ser em kg, sem sinal, com até 12 inteiros e 3 casas (ex.: 12,500).` e idem `bruto` no `pesoB`; 13 inteiros erra; `'0'`, `'0,5'`, `'12,5'`, `'1.234,567'` passam; lacre de 61 caracteres → `Transporte: volume 1: o lacre 1 deve ter de 1 a 60 caracteres.`; volume só com lacre passa; lista de 3 volumes com o 2º totalmente vazio e o 3º com `qVol '12a'`: `normalizar` descarta o vazio, ficam 2 volumes e o erro cita `volume 2` (a numeração das mensagens é a da lista já normalizada; fixar isso no teste); **5000 volumes passam, 5001** → `Transporte: no máximo 5000 volumes.`; 5001 lacres em um volume erra.
  - `validar: despesas`: `vFrete 'abc'`, `'-1'`, `'1,234'` → `Frete, seguro ou outras despesas: o valor deve ser em reais, sem sinal, com até 13 inteiros e 2 casas.`
  - `paraXml: ordem do XSD` com um frete completo (CNPJ alfanumérico, veículo com 2 reboques, 2 volumes, 3 lacres): a sequência de tags, em ordem, é `modFrete, transporta(CNPJ,xNome,IE,xEnder,xMun,UF), retTransp(vServ,vBCRet,pICMSRet,vICMSRet,CFOP,cMunFG), veicTransp(placa,UF,RNTC), reboque, reboque, vol(qVol,esp,marca,nVol,pesoL,pesoB,lacres(nLacre)...), vol`; `<CNPJ>` com letras maiúsculas; CPF sai como `<CPF>`; `pesoL` `0.500`, `pesoB` `12.500`, `0.000`.
  - `paraXml: omite vazios`: só `modFrete` → exatamente `<transp><modFrete>9</modFrete></transp>`; vagão → `<vagao>` sem veículo; balsa idem; volume só com lacre → `<vol><lacres><nLacre>L1</nLacre></lacres></vol>`.
  - `paraXml: XSD` (envolve o resultado em uma nota montada pelo ajudante de `tests/nfe-xsd-ajuda.js` usado nos testes vizinhos e passa por `noXsd`): nota completa; nota com vagão; nota com balsa; nota com 5 reboques e 5 volumes.
- [ ] **Step 2: Rodar** `node --test tests/nota-transporte-core.test.js` → FAIL (módulo não existe).
- [ ] **Step 3: Implementar** `js/nota-transporte-core.js` com a interface acima (CRLF, cabeçalho de comentário no molde de `nota-cobranca-core.js`, fontes: XSD `leiauteNFe_v4.00.xsd` `transp` e TDec_1203). Pesos e reais por manipulação de texto (nunca `parseFloat`). UF e `ctx` da Task 2: nesta task `validar` ignora `ctx`.
- [ ] **Step 4: Rodar** `node --test tests/nota-transporte-core.test.js` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-p4b): nucleo NotaTransporteCore (normalizar, validar e paraXml do grupo transp)`, `git add js/nota-transporte-core.js tests/nota-transporte-core.test.js`.

### Task 2: `NotaTransporteCore` — regras cruzadas com a operação e avisos

**Files:**
- Modify: `js/nota-transporte-core.js` (`validar` passa a usar `ctx`; novo `avisos`)
- Test: `tests/nota-transporte-core.test.js`

**Interfaces:**
- Consumes: Task 1 (`normalizar`, `validar`); `CnpjCore.normalizar/tipoDoc/mesmaRaiz`.
- Produces: `validar(frete, ctx?)` com `ctx = { idDest: '1'|'2'|'3', tpNF: '0'|'1', emitenteDoc: string, destinatarioDoc: string }` (docs crus; o núcleo normaliza); sem `ctx` as regras cruzadas não rodam. `avisos(frete, despesas?) -> string[]` (nunca bloqueia).

- [ ] **Step 1: Testes que falham**:
  - `868`: `idDest '2'` com `veiculo.placa` ou com 1 reboque → `Transporte: em operação interestadual não informe veículo nem reboque (rejeição 868); use o campo de observações se precisar da placa.`; `idDest '1'` com os mesmos dados passa; `idDest '2'` com `vagao`/`balsa` **não** bloqueia (NÃO CONFIRMADO).
  - `846`: `modFrete '3'`, saída (`tpNF '1'`), `emitenteDoc '12.ABC.345/01DE-35'` e transportadora `'12abc34501de99'`-mesmo-CNPJ-base (8 primeiros iguais, filial) → passa; transportadora de outro CNPJ base → `Transporte: com a modalidade 3 (transporte próprio do remetente) a transportadora deve ser o próprio remetente (rejeição 846).`; transportadora igual ao **destinatário** → passa; CPF igual ao do destinatário CPF → passa; **entrada** (`tpNF '0'`): o remetente é o destinatário da nota (`destinatarioDoc`) e a transportadora igual ao emitente passa pela regra de "ou ao do destinatário"; sem documento da transportadora nada se aplica.
  - `848`: `modFrete '4'`, mesma tabela com a mensagem `... modalidade 4 (transporte próprio do destinatário) a transportadora deve ser o próprio destinatário (rejeição 848).`; `modFrete '0'`, `'1'`, `'2'` com transportadora qualquer passam (847/849 não implementadas).
  - `avisos`: `modFrete '9'` com `despesas.vFrete 100` (ou seguro ou outros > 0) → `Transporte: há frete, seguro ou outras despesas com a modalidade 9 (sem ocorrência de transporte); confira a modalidade.`; com `'0'` nenhum aviso; reboque sem veículo → `Transporte: há reboque sem veículo; confira.`; frete limpo → `[]`.
- [ ] **Step 2: Rodar** `node --test tests/nota-transporte-core.test.js` → FAIL (só os novos).
- [ ] **Step 3: Implementar** `ctx` em `validar` e `avisos`. Comparação por `CC.mesmaRaiz` para CNPJ e `===` para CPF (11 dígitos); a regra 846/848 só roda com documento da transportadora válido (documento inválido já recebeu 542/543).
- [ ] **Step 4: Rodar** `node --test tests/nota-transporte-core.test.js` → PASS; `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-p4b): regras 868, 846 e 848 e avisos do transporte`, `git add js/nota-transporte-core.js tests/nota-transporte-core.test.js`.

### Task 3: Rateio de frete, seguro e outras despesas no núcleo da nota

**Files:**
- Modify: `js/nota-pedido-core.js` (`repartir` ao lado de `:57`; `dividir` `:101`; `agrupar` `:166`; `montar` `:211` e o retorno), `js/nota-pedido-core.js` exporta `ratearCabecalho` e `somarDespesas`
- Test: `tests/nota-pedido-core.test.js`

**Interfaces:**
- Consumes: `repartir(total: number, pesos: number[]) -> number[]` (já existe: maior resto, centavos inteiros, empate para a linha anterior, pesos todos 0 = partes iguais).
- Produces:
  - `ratearCabecalho(linhas: Linha[], d: { vFrete: number, vSeg: number, vOutro: number }) -> Linha[]` (centavos inteiros; cópia das linhas com `frete`, `seguro`, `outros` preenchidos; peso = `valor` bruto de cada linha de produto, isto é `l.valor`; soma dos itens = cabeçalho sempre; sem linhas devolve `[]`).
  - `somarDespesas(linhas: Linha[]) -> { vFrete: number, vSeg: number, vOutro: number }`.
  - `agrupar(linhas)` passa a comparar e somar `frete`, `seguro`, `outros` (ausente = 0).
  - `montar(arg)` aceita `arg.despesas = { vFrete: number, vSeg: number, vOutro: number, itens?: { [posicao: number]: { frete?: number, seguro?: number, outros?: number } } }` (centavos; `posicao` = índice em `divisao.linhas`). Ordem: `dividir` → `ratearCabecalho` → aplica `itens` (campo informado vence o rateio daquela linha) → `agrupar` → `calcularItem`. O retorno ganha `despesas: { vFrete, vSeg, vOutro }` (= soma real dos itens) e `divisao.linhas` já com os valores rateados (a tela usa).

- [ ] **Step 1: Testes que falham** (`tests/nota-pedido-core.test.js`, no fim do arquivo):
  - `ratearCabecalho: R$ 100,00 em 3 itens iguais`: `[3334, 3333, 3333]`, soma `10000`.
  - `ratearCabecalho: R$ 0,01 em 3 itens iguais`: `[1, 0, 0]` (item com 0 não emite a tag: conferido no teste de XML da Task 4).
  - `ratearCabecalho: pesos 100,00 e 300,00 com R$ 10,01`: `vProd` 10000 e 30000 (centavos), frete `1001` → `[250, 751]` (quotas 250,25 e 750,75; a sobra de 1 centavo vai ao maior resto, a linha 2).
  - `ratearCabecalho: pesos 1,00, 2,00, 3,00 com R$ 10,00`: `vProd` 100, 200, 300 e frete `1000` → `[167, 333, 500]` (quotas 166,67, 333,33 e 500; a sobra vai ao maior resto, a linha 1; soma 1000).
  - `ratearCabecalho: pesos todos zero`: 3 linhas com `valor 0` e frete `1000` → `[334, 333, 333]`.
  - `ratearCabecalho: seguro e outros independentes do frete`; `ratearCabecalho: zero em tudo` não cria `frete` (ou `0`) e não muda nada; sem linhas → `[]` (pedido só de serviço, Review Focus).
  - `agrupar: não funde linhas com frete diferente`: duas linhas iguais com `frete` 100 e 200 ficam 2; com frete igual e `valor`/`desconto` iguais fundem e somam `frete`; sem os três campos o resultado é igual ao de hoje (deepEqual com o que o teste existente de `agrupar` já afirma).
  - `montar: despesas`: pedido com 3 produtos e `arg.despesas = { vFrete: 10000, vSeg: 0, vOutro: 0 }` → `totais.vFrete === 10000`, `totais.vNF === vNF sem despesas + 10000`, soma de `linhas[i].frete` = 10000; `despesas.itens` `{0: {frete: 5000}}` → a linha 0 recebe 5000 (o campo editado vence o rateio) e `retorno.despesas.vFrete` é a soma real dos itens, não o cabeçalho; **serviço fora**: pedido com `maoObra` e `arg.despesas` → nenhum `frete` na linha de serviço; sem `arg.despesas` o retorno é deepEqual ao de hoje (acrescentar a asserção de `despesas` zerada).
  - `montar: vNF e pagamento seguem`: com `arg.despesas.vFrete = 5000` e pagamento automático (4a) o `vPag` iguala o novo `vNF` (usa `NotaPagamentoCore` como os vizinhos).
- [ ] **Step 2: Rodar** `node --test tests/nota-pedido-core.test.js` → FAIL (só os novos).
- [ ] **Step 3: Implementar** `ratearCabecalho` e `somarDespesas` (usam `repartir`), o ajuste de `agrupar` e a integração em `montar` como em Interfaces. Linhas de devolução (`arg.devolucao`) não recebem rateio.
- [ ] **Step 4: Rodar** `node --test tests/nota-pedido-core.test.js tests/nfe-xml-core.test.js` → PASS (os quatro protegidos verdes); `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-p4b): rateio de frete, seguro e outras despesas nos itens (repartir, agrupar e montar)`, `git add js/nota-pedido-core.js tests/nota-pedido-core.test.js`.

### Task 4: XML e envio — `transp` completo, validações cruzadas e totais

**Files:**
- Modify: `js/nfe-xml-core.js` (`:159` contrato, `:217-218` default e validação de `modFrete`, `:383` `transp`; novo `const NT = () => ...` ao lado de `PG`/`CB` em `:20-21`), `js/nfe-envio-core.js` (`iniciar`/reenvio ao lado de `:134-145`)
- Test: `tests/nfe-xml-core.test.js` (testes novos só **depois** dos quatro protegidos), `tests/nfe-xsd.test.js`, `tests/nfe-envio-core.test.js`, `tests/servidor-nfe.test.js` (só se o servidor repetir regra de transporte; senão não tocar)

**Interfaces:**
- Consumes: Task 1/2 `NotaTransporteCore.normalizar/validar/paraXml`; Task 3 linhas com `frete/seguro/outros` (`nfe-xml-core.js:296`, `nfe-xml-impostos-core.js:177` já as leem).
- Produces: `NfeXmlCore.montar({ ..., frete: Frete })` aceita o objeto completo do spec (o `{ modFrete }` antigo continua valendo); erros de `validar(frete, ctx)` entram em `erros` com `ctx = { idDest, tpNF, emitenteDoc, destinatarioDoc }` tirados da operação e dos dados já montados; `cMunFG` do `retTransp` conferido contra a tabela `municipios` (mensagem citando a rejeição 288); `modFrete` segue validado por `codigoValeEm('mod_frete', modFrete, dataEmi)` com a mensagem de hoje. `NfeEnvioCore.iniciar(..., dados)` guarda `t.frete = NotaTransporteCore.normalizar(dados.frete)` só se `dados.frete` for objeto (como `temPagamento`), e o reenvio apaga/mantém como o pagamento faz.

- [ ] **Step 1: Pino de regressão ANTES de mexer.** Rodar o comando do md5 dos protegidos (Global Constraints): `HEAD` já deve dar `bb0f062bf70e62658fa706ccbe1e86a9`. Capturar agora o `sha256` do XML de uma nota sem transporte novo (mesmo input dos protegidos) e fixá-lo no teste novo `transp só modFrete: XML idêntico ao de antes`.
- [ ] **Step 2: Testes que falham** (cada XML de nota inteira passa por `noXsd`):
  - `transp: nota completa no XSD` (CNPJ alfanumérico `12ABC34501DE35` minúsculo na entrada, veículo + 2 reboques, `retTransp`, 2 volumes com lacres, frete rateado em 3 itens): o XML contém `<vFrete>` por item só nos itens com valor > 0 (o item que recebeu 0 não tem a tag), `ICMSTot/vFrete`, `vSeg`, `vOutro` iguais à soma dos itens (535/536/604) e `vNF` igual à fórmula oficial (610), conferidos por soma no próprio teste.
  - `transp: vagão` e `transp: balsa` completos no XSD; **vagão com veículo** → `erros` contém `Transporte: informe só veículo (com reboques), ou vagão, ou balsa; não dois deles.`.
  - `transp: 868`: `idDest 2` com placa → erro com `(rejeição 868)`; interna passa. `845`: `modFrete 9` com transportadora → erro. `846/848` cruzados com a operação: modalidade 3 com transportadora igual ao emitente passa e com outra → erro; modalidade 4 idem com o destinatário; modalidade 3 sem documento passa.
  - `transp: retTransp com município inexistente` → mensagem com `(rejeição 288)`.
  - `transp: frete e modFrete antigo`: `frete: { modFrete: '0' }` e `frete` ausente (`'9'`) continuam emitindo só `modFrete`.
  - `nfe-xsd.test.js` (sonda do XSD): XML completo de transporte (mesmo da primeira linha) validado de ponta a ponta com assinatura fictícia.
  - `nfe-envio-core.test.js`: `iniciar` com `dados.frete` completo guarda `tentativa.frete` normalizado (CNPJ maiúsculo); sem `dados.frete` a tentativa não ganha a chave; reenvio de tentativa antiga sem `frete.transporta` monta XML só com `modFrete`.
- [ ] **Step 3: Rodar** `node --test tests/nfe-xml-core.test.js tests/nfe-xsd.test.js tests/nfe-envio-core.test.js` → FAIL (só os novos; os protegidos seguem verdes).
- [ ] **Step 4: Implementar** a troca do `modFrete` fixo por `NT().paraXml(frete, el, tag)` e a coleta de erros; `nfe-envio-core.js` como em Interfaces.
- [ ] **Step 5: Rodar** `npm test` → PASS; rodar o comando do md5 com `<BASE>` = `bd7d888` e `HEAD`: as duas saídas são `bb0f062bf70e62658fa706ccbe1e86a9`; `git diff` não toca os quatro protegidos.
- [ ] **Step 6: Commit** `feat(nfe-p4b): XML com transp completo, validacao cruzada com a operacao e frete na tentativa`, `git add js/nfe-xml-core.js js/nfe-envio-core.js tests/nfe-xml-core.test.js tests/nfe-xsd.test.js tests/nfe-envio-core.test.js` (mais `tests/servidor-nfe.test.js` só se esta task o alterou).

### Task 5: DANFE — transportadora completa e vários volumes

**Files:**
- Modify: `js/danfe-core.js` (`:137-139` `lerNfeProc`, `:158-161` objeto `transp`, `:390` `volTxt`, `:412-415` seção "Transportador / Volumes transportados"; `:12-19` `ROT_FRETE` fica)
- Test: `tests/danfe-core.test.js` (testes novos no fim; os hashes de `danfeHtml` existentes e os de `code128c` ficam intocados), `tests/e2e/nfe-danfe.spec.js`

**Interfaces:**
- Consumes: XML `nfeProc` produzido pela Task 4 (ou fixture de terceiros).
- Produces: `lerNfeProc(...).transp` ganha `veic: { placa, UF, RNTC } | null` e `vols: Vol[]` (todos os `vol`); `transp.vol` continua existindo e vira o resumo; `DanfeCore.resumoVolumes(vols: Vol[]) -> { qVol, esp, marca, nVol, pesoL, pesoB }` (soma `qVol`, `pesoL` e `pesoB` em inteiros de milésimos, sem `float`; `esp`, `marca`, `nVol`: valor comum se todos os volumes têm o mesmo, senão `''`); com um único volume devolve os valores dele e `volTxt` imprime exatamente a linha de hoje.

- [ ] **Step 1: Testes que falham**:
  - `DANFE: um volume igual ao de hoje`: XML com um `vol` → `danfeHtml` com o mesmo hash que o fixture de hoje produz (capturar o hash **antes** de mexer e fixá-lo).
  - `resumoVolumes: vários volumes`: `[{qVol:'2',esp:'CAIXA',pesoL:'10.500',pesoB:'12.000'},{qVol:'3',esp:'CAIXA',pesoL:'4.250',pesoB:'5.000'}]` → `qVol '5'`, `esp 'CAIXA'`, `pesoL '14.750'`, `pesoB '17.000'`; espécies diferentes → `esp ''`; marca e `nVol` iguais mantêm o valor, diferentes ficam `''`.
  - `lerNfeProc: todos os vol`: XML com 3 `vol` → `transp.vols.length === 3`; antes só o primeiro.
  - `DANFE: placa e ANTT`: `veicTransp` com placa `ABC1D23`, UF `SP` e RNTC `12345678` aparece no bloco do transportador; reboque, vagão, balsa e lacres **não** aparecem.
  - Entradas ruins (Review Focus): `vol` sem `qVol`, `pesoB` sem `pesoL`, `transp` só com `modFrete`: sem `NaN`, sem `undefined` no HTML; `danfeHtml` de XML sem `transporta` e sem `vol` idêntico ao de hoje (hash).
  - e2e `nfe-danfe.spec.js`, `DANFE mostra transportadora, placa e volumes somados`: nfeProc com transportadora CNPJ alfanumérico, veículo e 2 volumes; "Ver DANFE" mostra o CNPJ mascarado (`12.ABC.345/01DE-35`), a placa, o código ANTT e a quantidade/peso somados.
- [ ] **Step 2: Rodar** `node --test tests/danfe-core.test.js` → FAIL (só os novos).
- [ ] **Step 3: Implementar** a leitura de todos os `vol` e do `veicTransp`, `resumoVolumes` (exportado em `api`) e os campos novos do bloco, no mesmo estilo dos campos de hoje.
- [ ] **Step 4: Rodar** `npm test` → PASS; subir o servidor e rodar o e2e `nfe-danfe` (comandos em Global Constraints) → PASS; parar o servidor.
- [ ] **Step 5: Commit** `feat(nfe-p4b): DANFE com placa, ANTT e varios volumes somados`, `git add js/danfe-core.js tests/danfe-core.test.js tests/e2e/nfe-danfe.spec.js`.

### Task 6: Tela da nota — seção "Transporte e despesas"

**Files:**
- Modify: `js/nota-pedido.js` (`:55-62` `pagamentoDaTela`/`cobrancaDaTela`/`freteDaTela`; `:132` prévia; `:165` `totaisHtml`; `:436` `dados`; `:765` estado `est`; `:801-805` bloco de pagamento e frete; `:1037` envio), `pedidos.html`, `index.html`, `financeiro.html`, `pcp.html` (tag `<script src="js/nota-transporte-core.js?v=20261262a"></script>` logo depois da de `nota-cobranca-core.js`), `tests/cnpj-campos.test.js` (acrescentar o id do campo do CNPJ da transportadora à lista `IDS`), `tests/e2e/configuracao-fiscal.spec.js:237` (texto "A forma de pagamento e o frete são escolhidos na hora de emitir" ajustado junto com a tela de configuração, se o texto mudar)
- Test: `tests/e2e/nota-do-pedido.spec.js` (regressão da tela) e os e2e da Task 7

**Interfaces:**
- Consumes: Task 1/2 `NotaTransporteCore.normalizar/validar/avisos/centavos`; Task 3 `montar({ despesas })` e o retorno `despesas`; Task 4 `montar({ frete })`.
- Produces: estado `est.transp` (campos crus: `modFrete`, `vFrete`, `vSeg`, `vOutro`, `porItem`, `transporta`, `retTransp`, `tipoVeic` (`'veiculo'|'vagao'|'balsa'`), `veiculo`, `reboques[]`, `vagao`, `balsa`, `volumes[]`); `freteDaTela()` devolve o `frete` do spec (todos os campos) e `despesasDaTela()` devolve `{ vFrete, vSeg, vOutro, itens }` em centavos para `montar`. Seção com os ids `np-modfrete` (mantido), `np-vfrete`, `np-vseg`, `np-voutro`, `np-ver-itens`, `np-tr-doc` (CPF/CNPJ), `np-tr-nome`, `np-tr-ie`, `np-tr-ender`, `np-tr-mun`, `np-tr-uf`, blocos recolhidos "Transportadora (opcional)", "Retenção de ICMS do transporte (opcional)", "Veículo (opcional)", "Volumes (opcional)" e o título "Transporte e despesas" (o bloco de pagamento deixa de se chamar "e frete").

- [ ] **Step 1: Testes que falham** (guardas estáticas e e2e curto; o fluxo completo é a Task 7):
  - `tests/cnpj-campos.test.js`: `np-tr-doc` na lista `IDS`, existe na fonte e **não** tem `inputmode="numeric"`; `tests/cnpj-paginas.test.js` (já existente) passa a exigir `cnpj-core.js` antes de `nota-transporte-core.js` nas quatro páginas.
  - e2e em `nota-do-pedido.spec.js` (teste novo, `a seção Transporte e despesas aparece com os campos`): `#np-modfrete`, `#np-vfrete`, `#np-vseg`, `#np-voutro`, o título "Transporte e despesas" e os quatro recolhidos existem; o título do bloco de pagamento não contém "frete".
- [ ] **Step 2: Rodar** `node --test tests/cnpj-campos.test.js tests/cnpj-paginas.test.js` → FAIL (campo e script ainda não existem).
- [ ] **Step 3: Implementar** a seção. Comportamentos exigidos (a tela só conecta; a regra mora nos núcleos): (a) digitar no cabeçalho `Frete/Seguro/Outras` redistribui e **descarta** `porItem` daquele campo; (b) editar um item em "Ver por item" grava em `porItem` e atualiza o campo do cabeçalho com a soma (`Soma dos itens: R$ x`); (c) CPF/CNPJ da transportadora: máscara por `CnpjCore.mascaraDoc`, maiúscula ASCII ao digitar, sem `inputmode="numeric"`; placa em maiúscula e sem hífen/espaço ao digitar; peso aceita vírgula; (d) "+ reboque" até 5, "+ volume", "+ lacre", "Remover" por linha; (e) mensagens de `NotaTransporteCore.validar` e `avisos` na lista de erros/avisos que a tela já mostra; (f) `totaisHtml` mostra Frete, Seguro e Outras despesas quando > 0; (g) o aviso de duplicatas digitadas que não acompanham o novo `vNF` já vem da regra 851 (sem lógica nova). Reabrir/corrigir nota continua sem restaurar o transporte.
- [ ] **Step 4: Rodar** `npm test` → PASS; subir o servidor e rodar os e2e `nota-do-pedido nota-pagamento-cobranca configuracao-fiscal` → PASS (flaky conhecidos à parte); parar o servidor.
- [ ] **Step 5: Commit** `feat(nfe-p4b): tela da nota com transporte e despesas (rateio visivel e editavel por item)`, `git add js/nota-pedido.js pedidos.html index.html financeiro.html pcp.html tests/cnpj-campos.test.js tests/e2e/configuracao-fiscal.spec.js` (mais os specs de e2e que esta task tiver alterado).

### Task 7: e2e do fluxo de transporte (SEFAZ falsa, sem rede)

**Files:**
- Create: `tests/e2e/nota-transporte.spec.js` (molde: `tests/e2e/nota-pagamento-cobranca.spec.js` e a SEFAZ falsa de `tests/e2e/nota-devolucao.spec.js`)
- Test: o próprio spec

**Interfaces:**
- Consumes: Tasks 3 a 6 (tela, `montar`, XML, DANFE). Produces: nada que outra task consuma.

- [ ] **Step 1: Escrever o spec** com os testes (cada um monta o pedido e a empresa como o spec vizinho):
  - `frete rateado e editado por item`: frete R$ 100,00 em 3 itens iguais mostra `33,34 / 33,33 / 33,33` em "Ver por item" e "Soma dos itens: R$ 100,00"; editar o item 1 para `40,00` muda o campo de frete do cabeçalho para a soma (`106,66`) e `vNF` da prévia sobe junto; digitar `50,00` no cabeçalho depois redistribui e descarta a edição por item; o XML enviado (capturado na SEFAZ falsa) tem `ICMSTot/vFrete` = soma dos `vFrete` dos itens.
  - `transportadora com CNPJ alfanumérico`: digitar `12.abc.345/01de-35` aparece `12.ABC.345/01DE-35`; o XML enviado tem `<CNPJ>12ABC34501DE35</CNPJ>` em `transporta`; CNPJ com DV errado bloqueia com `Transporte: transportadora: ` + mensagem de CNPJ.
  - `veículo com reboques`: veículo `abc-1d23` vira `ABC1D23`; 5 reboques passam e o botão "+ reboque" some/bloqueia no sexto; o XML tem `veicTransp` e 5 `reboque`.
  - `vagão com veículo`: escolher veículo e preencher vagão mostra `Transporte: informe só veículo (com reboques), ou vagão, ou balsa; não dois deles.` e o envio não sai.
  - `modalidade 9 com frete`: mostra o aviso de modalidade 9 e **não** bloqueia a emissão.
  - `DANFE do que foi emitido` mostra transportadora, placa e volumes somados.
- [ ] **Step 2: Rodar** o spec (servidor e comando de Global Constraints) → FAIL só onde a tela ainda não cobre (ajustar a tela da Task 6 é permitido aqui apenas para correções, listadas no commit); depois PASS (`--workers=4`; rodar de novo antes de culpar flaky).
- [ ] **Step 3: Commit** `test(nfe-p4b): e2e do transporte e do rateio de frete`, `git add tests/e2e/nota-transporte.spec.js` (e os arquivos de correção da tela, se houve).

### Task 8: Documentação, cache-bust e verificação final

**Files:**
- Modify: `FUNCIONALIDADES_SCTECH.txt` (nova entrada logo depois da entrada de CNPJ alfanumérico), `docs/superpowers/pendencias-gerais.md`, cache-bust em todas as ocorrências de `?v=20261262a` (as 20 páginas `.html`, `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`, `tests/cnpj-paginas.test.js`)
- Test: `npm test` e a suíte e2e completa

**Interfaces:**
- Consumes: tudo acima. Produces: nada.

- [ ] **Step 1: Documentação.** `FUNCIONALIDADES_SCTECH.txt`: entrada "Transporte e despesas da NF-e" (modalidade, transportadora com CPF/CNPJ alfanumérico, retenção de ICMS, veículo/reboques/vagão/balsa, volumes e lacres, rateio de frete/seguro/outras visível e editável por item, DANFE com placa, ANTT e volumes somados). `docs/superpowers/pendencias-gerais.md`: retirar as linhas resolvidas (`:326` transporte e `:61` vários `vol`) e abrir as pendências do spec: pergunta ao contador sobre frete/seguro/outras em cada base e reconciliar a linha `:44` (IBS/CBS "sem frete" × `nfe-calculo-core.js:583`); NÃO CONFIRMADO (aviso com modalidade 9, UF da placa, 868 obs. 1 e vagão/balsa, 722/288, 1157, 847/849, modalidade 0/1/2 sem transportadora, 846/848 com UF `EX`, `pesoL` > `pesoB`); as cinco Resoluções deste plano (dígito verificador da IE por UF, zeros à esquerda, índice das edições por item, textos dos avisos, município do `retTransp`); cadastro de transportadoras e frete no pedido (futuros); restaurar transporte e rateio ao reabrir/corrigir nota (junto de `:327`).
- [ ] **Step 2: Cache-bust** por script node (lê e grava utf8 preservando CRLF; troca `20261262a` por `20261263a` em todos os arquivos que o contêm, inclusive os três de Global Constraints): `grep -rl "20261262a" . --include=*.html --include=*.js` antes lista os arquivos e **depois deve dar vazio** (fora `node_modules`); `20261263a` aparece nas 20 páginas.
- [ ] **Step 3: Verificação.** `npm test` → PASS (total = linha de base + novos, 0 falhas); `node --test tests/cnpj-paginas.test.js tests/cnpj-campos.test.js` → PASS; o comando do md5 dos protegidos com `<BASE>` = `bd7d888` e `HEAD` → `bb0f062bf70e62658fa706ccbe1e86a9` nas duas saídas; subir o servidor (porta 4771) e rodar a suíte e2e **completa** (`<spec>` vazio; `--workers=4`; reexecutar os falhos antes de aceitar como flaky conhecido) → sem falhas fora dos flaky listados; parar o servidor.
- [ ] **Step 4: Commit** `docs(nfe-p4b): funcionalidades, pendencias e cache-bust do transporte`, `git add FUNCIONALIDADES_SCTECH.txt docs/superpowers/pendencias-gerais.md` e os arquivos do cache-bust (um `git add` por caminho listado pelo `grep` do Step 2).

---

## Self-review

- **Cobertura do spec:** objetivo 1 (Tasks 1, 2, 4), objetivo 2 (Tasks 3, 4, 6), objetivo 3 (Tasks 1, 2, 4, 6), objetivo 4 (Task 5), objetivo 5 (Task 4 pino + md5 em 4 e 8). Modelo de dados e `iniciar` (Task 4), regras 845/868/542/543/559/544/846/848/535/536/604/610/722/288 (Tasks 1, 2, 4), formato do XSD (Task 1), mensagens (Tasks 1 e 2), NÃO CONFIRMADO só vira aviso ou nada (Task 2 e Task 8), tela (Task 6), DANFE (Task 5), testes do spec (todas), foco da revisão 1 a 8 (CPF/sem documento, CNPJ minúsculo, volumes 0/vazio/lacre/5001, reboques 5/6 e sem veículo, vagão, rateio 100/3 e 0,01/3, pesos, 3/4 cruzados e 868: Tasks 1 a 4 e 7), pendências (Task 8).
- **Step scan:** nenhum corpo de função escrito; valores do spec (códigos de rejeição, mensagens, ordem do XSD, 3 casas, 5 reboques, 5000 volumes, exemplos de rateio) estão nos testes. Dois exemplos de rateio foram recalculados por maior resto: 10,01 em pesos 100/300 dá `[250, 751]`; 10,00 em pesos 1/2/3 dá `[167, 333, 500]`.
- **Consistência de tipos:** `NotaTransporteCore.{normalizar, centavos, validar, avisos, paraXml}`, `ratearCabecalho`, `somarDespesas`, `montar({ despesas })` e `montar({ frete })`, `DanfeCore.resumoVolumes`, ids `np-*` usados com os mesmos nomes entre as Tasks 1 a 7.
- **Proporção:** plano um pouco maior que o spec, aceitável porque o spec não traz testes; sem código de implementação.
- **Review Focus:** cada linha tem teste na task citada (Task 1: vol vazio no meio e só lacre; Task 2: reboque sem veículo; Task 3: pedido só de serviço e `vProd` zero; Task 4: tentativa antiga; Task 5: DANFE de terceiros; Task 6/7: edição de cabeçalho depois do item).
