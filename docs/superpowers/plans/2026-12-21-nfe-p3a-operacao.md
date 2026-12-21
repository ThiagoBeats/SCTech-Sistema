# NF-e parte 3a — operação da nota — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada nota do pedido carrega a sua operação (natureza, finalidade, tipo, consumidor final, presença, IE, saída, intermediador, notas referenciadas), o CFOP é escolhido por item e validado, e a devolução/complementar/ajuste nascem de uma NF-e autorizada do pedido, com `impostoDevol`.

**Architecture:** Um núcleo novo e puro, `js/nota-operacao-core.js` (`NotaOperacaoCore`), guarda o modelo e todas as validações da operação, das notas referenciadas e do CFOP. `NfeCalculoCore.operacao` passa a receber `indFinal`/`indIEDest` escolhidos. `NfeXmlCore.montar` emite os campos novos na ordem do XSD (sem `operacao`, o XML é o de hoje). `NotaPedidoCore.montar` monta linhas/destinatário da devolução. `NfeEnvioCore.decidir` passa a decidir por **escopo** (venda ou devolução de uma chave). A tela (`js/nota-pedido.js`) ganha o bloco "Operação".

**Tech Stack:** JS puro (UMD), `node --test`, Playwright (harness fora do repo), validação XSD com `xmllint-wasm` vendorizado (`tests/nfe-xsd-ajuda.js`).

**Spec:** `docs/superpowers/specs/2026-12-21-nfe-p3a-operacao-design.md` (mensagens exatas e "Decisões do desenvolvedor" 1–23; se este plano divergir, vale o spec).

## Global Constraints

- O contador configura; nada é presumido. Em finalidade 2, 3 e 4: `natOp`, `indPres` e CFOP começam vazios. Nenhum `vIPIDevol`, CFOP ou código escolhido pelo sistema.
- Tudo que existe hoje continua igual: tentativa ou nota sem operação gravada = venda (`finNFe` 1, `tpNF` 1, `indFinal` 1, `natOp` e `indPres` da empresa). `NfeXmlCore.montar` sem `operacao` produz exatamente o XML de hoje (os testes atuais não mudam, salvo onde o plano disser).
- **Nota já autorizada nunca é alterada.** Devolução/complementar/ajuste geram outra tentativa; a original só é lida.
- Testes nunca acessam a rede nem a SEFAZ (e2e usa a SEFAZ falsa já usada por `nfe-envio.spec.js`). Todo XML de teste passa no XSD oficial (`tests/nfe-xsd-ajuda.js`).
- Nenhuma tabela gerada é editada à mão; as novas saem de `node tools/tabelas-fiscais/gerar-xsd.js`.
- Mensagens em português simples, exatamente as do spec.
- Edição de arquivos em utf8 preservando CRLF (conferir o fim de linha de cada arquivo antes); nunca `sed -i`. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Cache-bust atual `?v=20261253a` → próximo `20261254a` (só na Task 7). Scripts novos entram nos `.html` com o valor atual.
- e2e: não rodar a suíte inteira a cada task; só as specs citadas. Subir servidor próprio em porta livre e parar só o que você subiu.

## Review Focus

- XML da venda de hoje idêntico byte a byte (mesmos testes de `tests/nfe-xml-core.test.js`, `tests/nota-pedido-core.test.js`, e2e `notas-pedido`, `nfe-envio`).
- Ordem dos elementos no `ide` conforme o XSD: `... dhEmi, dhSaiEnt, tpNF, idDest ... finNFe, indFinal, indPres, indIntermed, procEmi, verProc, dhCont, xJust, NFref`; `infIntermed` entre `pag` e `infAdic`; `impostoDevol` entre `imposto` e `infAdProd`.
- `decidir` por escopo: a devolução não pode ser tratada como "venda já autorizada", nem a venda como "devolução já autorizada"; numeração e reserva de número iguais.
- Consumidores de `db.notas_fiscais` por `pedido_id` (`js/app.js:4064-4069, 4891-4926`, `js/fin-notas.js:155`, `js/nota-pedido.js`) que significam "a NF-e do pedido": devolução não pode contar como ela.
- DIFAL: sai só com `idDest` 2, `indFinal` 1, `indIEDest` 9 **e** `tpNF` 1; `indFinal` escolhido 0 muda o cálculo.
- Devolução: soma devolvida ≤ original considerando só devoluções autorizadas e não canceladas.

---

### Task 1: Tabelas oficiais `tp_nf`, `id_dest`, `ind_final`, `ind_iedest`, `ind_intermed`

**Files:**
- Modify: `tools/tabelas-fiscais/gerar-xsd.js` (`extrair`, `REGRAS`), `js/tabelas-fiscais-core.js` (`TITULOS`), todos os `*.html` da raiz que já carregam `js/tabelas-fiscais/ind_pres.js` (acrescentar as 5 linhas `<script>` logo depois)
- Regenerate: `js/tabelas-fiscais/tp_nf.js`, `id_dest.js`, `ind_final.js`, `ind_iedest.js`, `ind_intermed.js`, `js/tabelas-fiscais/_metas.js`
- Test: `tests/tabelas-fiscais-geradores.test.js`

**Interfaces:**
- Produces: as 5 tabelas no formato das outras (`{ meta, itens:[{codigo, descricao, inicio?}] }`), códigos: `tp_nf` `['0','1']`, `id_dest` `['1','2','3']`, `ind_final` `['0','1']`, `ind_iedest` `['1','2','9']`, `ind_intermed` `['0','1']`. Mesma técnica de `ind_pres` (enumeração do elemento nomeado no XSD + documentação do elemento).
- `REGRAS`: `tp_nf: { formato: /^\d$/, minimo: 2 }`, `id_dest: minimo 3`, `ind_final: 2`, `ind_iedest: 3`, `ind_intermed: 2`. Os nomes dos elementos no XSD: `tpNF`, `idDest`, `indFinal`, `indIEDest`, `indIntermed` (cada um aparece uma vez como elemento com enumeração; o gerador lança se achar zero).

- [ ] **Step 1: Testes que falham** em `tests/tabelas-fiscais-geradores.test.js` (ao lado do teste de `ind_pres`, linha ~62): `tp_nf: 0 e 1`, `id_dest: 1, 2 e 3`, `ind_final: 0 e 1`, `ind_iedest: 1, 2 e 9`, `ind_intermed: 0 e 1` — cada um com `deepStrictEqual(cods('<tabela>'), [...])` e todas as descrições não vazias; `tp_nf: 1 é Saída` (descrição do código `1` casa `/sa[ií]da/i`); `ind_iedest: 9 é não contribuinte` (casa `/n[ãa]o contribuinte/i`). Os testes existentes de "arquivo gerado está em dia" continuam passando depois do Step 3.
- [ ] **Step 2: Rodar** `node --test tests/tabelas-fiscais-geradores.test.js` → FAIL.
- [ ] **Step 3: Implementar** em `extrair` (mesmo bloco de `ind_pres`, via função auxiliar `porElemento(nome)`), `REGRAS`, `TITULOS` (`tp_nf: 'Tipo do documento (entrada/saída)'`, `id_dest: 'Local de destino da operação'`, `ind_final: 'Consumidor final'`, `ind_iedest: 'Indicador da IE do destinatário'`, `ind_intermed: 'Intermediador da transação'`). Rodar `node tools/tabelas-fiscais/gerar-xsd.js`. Se uma descrição sair ruim (texto do XSD lista os códigos juntos, como `0 - entrada; 1 - saída`), ajustar `descricaoDe` **no gerador**, não o arquivo gerado. Conferir à mão as 5 tabelas.
- [ ] **Step 4: Rodar** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-3a): tabelas tpNF, idDest, indFinal, indIEDest e indIntermed pelo XSD`.

### Task 2: `NotaOperacaoCore` — operação, intermediador e finalidade

**Files:**
- Create: `js/nota-operacao-core.js`, `tests/nota-operacao-core.test.js`
- Modify: `js/fiscal-empresa-core.js` (`pendenciaFinalidade` mantém a assinatura e passa a dizer só `Finalidade <c> — <desc> ainda não é gerada pelo sistema.` para 5 e 6; 2, 3 e 4 viram válidas), `tests/fiscal-empresa-core.test.js`
- Modify: todos os `*.html` que carregam `js/nota-pedido-core.js` (script novo antes dele)

**Interfaces:**
- Global `NotaOperacaoCore` (UMD como os outros), sem DOM e sem `db`.
- `padrao(empresa) -> op` — venda: `{ finNFe:'1', tpNF:'1', natOp: nfe.natureza_operacao, indFinal:'1', indPres: nfe.trib.ind_pres, indIEDest:'' (derivado depois), dhSaiEnt:'', indIntermed:'', intermed:{cnpj:'',id:''}, nfref:[], origem:null }`.
- `padraoDeOrigem(empresa, finNFe, original) -> op` — `original = { chave, tentativa_id, ide:{ indFinal, tpNF }, dest:{...indIEDest} }` lido do XML; `finNFe` '2'|'3'|'4': `tpNF` '0' (4) ou '1' (2 e 3), `natOp:''`, `indPres:''`, `indFinal` e `indIEDest` copiados, `nfref:[{tipo:'refNFe', chave}]`, `origem`.
- `normalizar(op) -> op` (todos os campos texto aparados, `nfref` sempre array, `intermed` sempre objeto; lixo vira vazio).
- `indIEDestPermitidos(ie) -> ['1'] | ['2'] | ['2','9']` e `indIEDestPadrao(ie)`: dígitos → `['1']`; `isento` (sem diferenciar caixa) → `['2']`; vazio → `['2','9']`, padrão `'9'`; outro texto → `[]`.
- `validar(op, ctx) -> [mensagem]` com `ctx = { ie, dhEmi (texto ISO), tabelas? }` — operação, intermediador, `dhSaiEnt`, `indFinal`/`indIEDest`, exigência de `nfref` nas finalidades 2/3/4 (só a contagem; a validação de cada referência é da Task 3). Texto exato das mensagens: spec, seção "Operação". Ordem das mensagens: natOp, finalidade, tpNF, indFinal, indIEDest, indPres, intermediador, dhSaiEnt, nfref.
- Constantes: `FINALIDADES_GERADAS = ['1','2','3','4']`, `PRES_COM_INTERMED = ['2','3','4','9']`.

- [ ] **Step 1: Testes que falham** em `tests/nota-operacao-core.test.js` (tabelas lidas dos arquivos gerados, como os outros testes):
  - `padrao: venda usa natOp e indPres da empresa` — empresa com `nfe.natureza_operacao 'Venda de mercadoria'`, `trib.ind_pres '0'` → `finNFe '1'`, `tpNF '1'`, `indFinal '1'`, `natOp 'Venda de mercadoria'`, `indPres '0'`, `nfref []`.
  - `padrao: empresa sem nfe cai no padrão de hoje` — `natOp ''`, `indPres '0'` (o que `normalizarNfe` devolve hoje; conferir o valor lendo `FiscalEmpresaCore.normalizarNfe({})`).
  - `padraoDeOrigem: devolução` — `tpNF '0'`, `natOp ''`, `indPres ''`, `indFinal` copiado `'0'`, `nfref` = `[{tipo:'refNFe', chave:'35261211222333000181550010000001231123456780'}]`, `origem.chave` igual.
  - `padraoDeOrigem: complementar é saída` — `finNFe '2'` → `tpNF '1'`; ajuste `'3'` → `tpNF '1'` (a tela deixa mudar).
  - `indIEDest: derivação` — `'123456'`→`['1']`; `'ISENTO'`→`['2']`; `''`→`['2','9']` padrão `'9'`; `'abc'`→`[]`.
  - `validar: natureza obrigatória e 60` — vazia → `Operação: informe a natureza da operação.`; 61 letras → `Operação: a natureza da operação pode ter até 60 caracteres.`
  - `validar: finalidade 5 e 6` — `Finalidade 5 — Nota de crédito ainda não é gerada pelo sistema.`; `'7'` → `Operação: finalidade inválida.`
  - `validar: tpNF 0 só em devolução` — finalidade 1 com `tpNF '0'` → `Operação: nota de entrada (tpNF 0) só vale para devolução.`; finalidade 4 com `tpNF '0'` sem erro desse tipo; finalidade 2 com `'0'` → mesma mensagem.
  - `validar: indFinal` — vazio → `Operação: escolha se o destinatário é consumidor final.`; `indFinal '0'` + `indIEDest '9'` → `Operação: destinatário não contribuinte do ICMS precisa ser consumidor final.`
  - `validar: indIEDest` — IE `'123456'` com `'9'` → `Destinatário: com inscrição estadual informada, o indicador da IE é "1 — Contribuinte".`; `'1'` com IE vazia → `Destinatário: contribuinte do ICMS precisa da inscrição estadual.`; IE `'ISENTO'` com `'9'` → mensagem do "isento só vale 2": `Destinatário: com inscrição estadual "isento", o indicador da IE é "2 — Contribuinte isento".`
  - `validar: indPres` — vazio → `Operação: escolha o indicador de presença.`; `'7'` → mesma mensagem (fora da tabela).
  - `validar: intermediador` — `indPres '2'` sem `indIntermed` → `Operação: informe se houve intermediador (obrigatório para presença 2, 3, 4 ou 9).`; `indPres '0'` com `indIntermed '0'` → `Operação: o intermediador só se informa nas presenças 2, 3, 4 ou 9.`; `indPres '2'`, `indIntermed '1'` sem CNPJ → `Intermediador: informe o CNPJ.`; CNPJ `'11222333000180'` → `Intermediador: CNPJ inválido.`; id `'a'` → `Intermediador: informe o identificador cadastrado (2 a 60 caracteres).`; `indPres '2'`, `indIntermed '1'`, CNPJ `'11222333000181'`, id `'LOJA-01'` → nenhum erro de intermediador.
  - `validar: dhSaiEnt` — `'2026-12-21T25:00'` → `Operação: data/hora de saída inválida.`; com `dhEmi '2026-12-21T10:00:00-03:00'` e `dhSaiEnt '2026-12-21T09:00'` → `Operação: a data/hora de saída não pode ser anterior à emissão.`; `'2026-12-21T11:00'` vale.
  - `validar: finalidade 2, 3 e 4 sem referência` — `Operação: a finalidade 4 exige pelo menos uma nota referenciada.`; com a referência da origem passa essa regra.
  - `validar: venda completa sem erros` — `padrao` + `indIEDest '9'` + `indFinal '1'` + `indPres '0'` → `[]`.
- [ ] **Step 2: Rodar** `node --test tests/nota-operacao-core.test.js tests/fiscal-empresa-core.test.js` → FAIL (módulo não existe).
- [ ] **Step 3: Implementar** o núcleo e a mudança em `pendenciaFinalidade` (atualizar os testes antigos dela: finalidade 2, 3 e 4 deixam de ter pendência; 5 e 6 mudam de texto). Reaproveitar `NfeXmlCore.cnpjValido`/validador de CNPJ já usado em `nota-pedido-core.js` (conferir o nome; o CNPJ do intermediador é numérico de 14 dígitos).
- [ ] **Step 4: Rodar** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-3a): núcleo da operação da nota (finalidade, tipo, presença, intermediador)`.

### Task 3: `NotaOperacaoCore` — notas referenciadas e CFOP

**Files:**
- Modify: `js/nota-operacao-core.js`
- Test: `tests/nota-operacao-core.test.js`

**Interfaces:**
- `validarNfref(lista, ctx) -> [mensagem]` — `ctx = { ufs (itens da tabela uf, com ibge) }`; valida cada item e duplicidades e o máximo de 999; mensagens do spec, seção "Notas referenciadas". Usa `NfeXmlCore.dv` para o DV da chave.
- `validarCfop({ cfop, item (1..n), tpNF, idDest, data (AAAA-MM-DD), tabela (cfop) }) -> mensagem | ''` — mensagens do spec, seção "CFOP por item", nesta ordem: vazio, não existe, vigência, 3xxx/7xxx, entrada/saída, interno/interestadual.
- `chaveValida(chave, { modelos }) -> { ok, motivo }` com `motivo` em `'tamanho'|'dv'|'uf'|'mes'|'modelo'`.

Chaves de apoio (já calculadas com `NfeXmlCore.chave`): `35261211222333000181550010000001231123456780` (modelo 55, série 1, nNF 123, DV 0) e `35261211222333000181550010000001231000000002` (mesma nota, cNF `00000000`, DV 2).

- [ ] **Step 1: Testes que falham:**
  - `chave: válida` — a primeira chave de apoio → `ok true`; trocar o último dígito → `{ok:false, motivo:'dv'}`; 43 dígitos → `'tamanho'`; começando com `00` → `'uf'`; `...2613...` (mês 13) com DV recalculado → `'mes'`; modelo `'57'` com `modelos:['55','65']` → `'modelo'`.
  - `nfref: refNFe` — chave válida → `[]`; chave curta → `Nota referenciada 1: a chave de acesso deve ter 44 caracteres.`; DV errado → `Nota referenciada 1: o dígito verificador da chave está errado.`; modelo 57 → `Nota referenciada 1: o modelo da chave é 57; aqui vale 55 ou 65.`
  - `nfref: refNFeSig` — a chave com cNF `12345678` → `Nota referenciada 1: a chave sem sigilo deve ter o código numérico 00000000.`; a de cNF zerado → `[]`.
  - `nfref: refCTe` — chave com modelo 55 → `Nota referenciada 1: o modelo da chave é 55; aqui vale 57 ou 67.`
  - `nfref: refNF` — `{cUF:'35', aamm:'2612', cnpj:'11222333000181', mod:'01', serie:'1', nNF:'123'}` → `[]`; `aamm '2613'` → `Nota referenciada 1: informe o mês e o ano (AAMM) com mês de 01 a 12.`; `mod '03'` → `Nota referenciada 1: modelo: escolha 01 (NF 1/1A) ou 02.`; `serie '1000'` → `Nota referenciada 1: série de 0 a 999.`; `nNF '0'` → `Nota referenciada 1: número de 1 a 999999999.`; `cUF '99'` → `Nota referenciada 1: informe a UF do emitente.`; CNPJ ruim → `Nota referenciada 1: CNPJ do emitente inválido.`
  - `nfref: refNFP` — válido com `cnpj` e `ie 'ISENTO'` → `[]`; com `cnpj` e `cpf` juntos → `Nota referenciada 1: informe CNPJ ou CPF do produtor (um só).`; `ie '1'` → `Nota referenciada 1: inscrição estadual: "ISENTO" ou de 2 a 14 dígitos.`; `mod '02'` → `Nota referenciada 1: modelo: escolha 01 (NF avulsa) ou 04 (NF de produtor).`
  - `nfref: refECF` — `{mod:'2D', nECF:'1', nCOO:'123456'}` → `[]`; `mod '2A'` → `Nota referenciada 1: modelo: escolha 2B, 2C ou 2D.`; `nECF '1234'` → `Nota referenciada 1: número do ECF de 1 a 3 dígitos.`; `nCOO '1234567'` → `Nota referenciada 1: COO de 1 a 6 dígitos.`
  - `nfref: duplicada e limite` — duas iguais → `Nota referenciada 2: já foi informada acima.`; 1000 itens distintos → `Operação: no máximo 999 notas referenciadas.`
  - `cfop: casos` (tabela `cfop` real; códigos existentes escolhidos lendo a tabela no teste: um 5xxx, um 6xxx, um 1xxx, um 2xxx, um 7xxx, um 3xxx): vazio → `Item 1: informe o CFOP.`; `'5999'` inexistente (conferir na tabela antes; se existir, usar `'5000'`) → `Item 1: o CFOP 5000 não existe na tabela oficial.`; saída com 1xxx → `Item 1: nota de saída pede CFOP começando com 5 ou 6.`; entrada com 5xxx → `Item 1: nota de entrada pede CFOP começando com 1 ou 2.`; 7xxx → `Item 1: CFOP <c> (operação com o exterior) ainda não é gerado pelo sistema.` (também 3xxx); `idDest '1'` com 6xxx → `Item 1: operação dentro do estado pede CFOP interno (1xxx ou 5xxx); o CFOP <c> é interestadual.`; `idDest '2'` com 5xxx → `Item 1: operação interestadual pede CFOP interestadual (2xxx ou 6xxx); o CFOP <c> é interno.`; um 5xxx da tabela com `inicio` posterior à data → `Item 1: o CFOP <c> só vale a partir de <dd/mm/aaaa>.` (se nenhum CFOP real tiver início futuro, o teste monta a tabela na memória); venda 5xxx interna → `''`.
- [ ] **Step 2: Rodar** `node --test tests/nota-operacao-core.test.js` → FAIL.
- [ ] **Step 3: Implementar.** Padrão do modelo da chave: posições 20–21 (0-based 20..21). `cNF` = posições 35–42. DV por `NfeXmlCore.dv(chave.slice(0,43))`. Mês da chave = posições 4–5.
- [ ] **Step 4: Rodar** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(nfe-3a): validação das notas referenciadas e do CFOP por item`.

### Task 4: Cálculo, XML e DANFE com a operação

**Files:**
- Modify: `js/nfe-calculo-core.js` (`operacao`, `exigeDifal`, `totais`), `js/nfe-xml-core.js` (`montar`), `js/nfe-xml-impostos-core.js` (`impostoDevolXml`), `js/danfe-core.js`
- Test: `tests/nfe-calculo-core.test.js`, `tests/nfe-xml-core.test.js`, `tests/danfe-core.test.js`

**Interfaces:**
- `NfeCalculoCore.operacao({ ufEmit, ufDest, ie, indFinal?, indIEDest?, tpNF? })` — sem os novos campos devolve o que devolve hoje (`indFinal '1'`, `indIEDest` derivado). Com eles: `indFinal`/`indIEDest` escolhidos, e devolve também `tpNF` (padrão `'1'`). `exigeDifal(op)` exige `op.tpNF` ≠ `'0'` (ausente conta como saída).
- `NfeCalculoCore.totais(linhas)`: soma `linha.vIPIDevol` (centavos) em `T.vIPIDevol` (hoje fixo 0); `vNF` já soma `vIPIDevol`.
- `NfeXmlImpostosCore.impostoDevolXml({ pDevol, vIPIDevol }) -> { xml, erros }` — `pDevol` com 2 casas (`TDec_0302Max100`), `vIPIDevol` com 2 casas; `<impostoDevol><pDevol>..</pDevol><IPI><vIPIDevol>..</vIPIDevol></IPI></impostoDevol>`.
- `NfeXmlCore.montar(arg)`: `arg.operacao` (o `op` normalizado) e `arg.linhas[i].devolucao = { pDevol, vIPIDevol }` (centavos/percentual já validados). Com `operacao`: `natOp`, `finNFe`, `tpNF`, `indFinal`, `indPres`, `dhSaiEnt` (`AAAA-MM-DDTHH:MM` → `AAAA-MM-DDTHH:MM:00-03:00`), `indIntermed`, `NFref` e `infIntermed` saem como no spec; `idDest` segue derivado; o CFOP aceita `^[1,2,5,6]\d{3}$` (3xxx/7xxx continuam bloqueados com a mensagem do núcleo). Sem `operacao`, comportamento atual. Erros de `NotaOperacaoCore.validar`/`validarNfref`/`validarCfop` entram em `erros`. `impostoDevol` só sai com `finNFe` 4 (em outra finalidade → erro `Item <n>: o IPI devolvido só vale em nota de devolução.`).
- DANFE: `lerNota` ganha `finNFe` e `refs: [texto]`; as linhas saem em "Informações complementares": `NF-e referenciada: <chave>`, `NF referenciada: modelo <mod>, série <serie>, número <nNF> (<AAMM>)`, `NF de produtor referenciada: ...`, `CT-e referenciado: <chave>`, `Cupom fiscal referenciado: ECF <nECF>, COO <nCOO>`. Não muda o XML.

Valores conferidos à mão (venda interna a consumidor SP→SP e interestadual SP→RJ, item de 1000,00; usar o produto/empresa das fixtures dos testes de DIFAL já existentes em `tests/nfe-calculo-core.test.js`, que dão o DIFAL de referência `D`):
| Caso | Esperado |
|---|---|
| `operacao({ufEmit:'SP', ufDest:'RJ', ie:''})` | `{idDest:'2', indFinal:'1', indIEDest:'9', tpNF:'1'}` (igual a hoje) |
| mesma com `indFinal:'0'` | `exigeDifal` false; `ufdest` ausente no cálculo do item; `vICMSUFDest` 0 |
| mesma com `tpNF:'0'` | `exigeDifal` false |
| devolução 4 un. de 10 (vUn 50,00), `vIPIDevol` 1000 centavos | `pDevol` 40.00, `<vIPIDevol>10.00</vIPIDevol>`; total `vIPIDevol` 10.00; `vNF` = `vProd` 200.00 + `vIPIDevol` 10.00 = 210.00 (item sem IPI) |

- [ ] **Step 1: Testes que falham:**
  - calculo: `operacao: sem campos novos é igual a hoje`; `operacao: indFinal 0 desliga o DIFAL`; `operacao: tpNF 0 desliga o DIFAL`; `totais: soma vIPIDevol dos itens` (2 linhas, 1000 e 250 centavos → `vIPIDevol` 1250, `vNF` soma 12.50).
  - xml-core (cada um valida no XSD com `tests/nfe-xsd-ajuda.js` e confere as tags): `ide: sem operacao sai igual a hoje` (reaproveitar um XML esperado dos testes atuais); `ide: operação de venda com natOp e indPres da nota` (`natOp 'Venda a consumidor'`, `indPres '1'`); `ide: dhSaiEnt vem depois do dhEmi e com -03:00`; `ide: indIntermed e infIntermed` (`indPres '2'`, `indIntermed '1'`, CNPJ `11222333000181`, id `LOJA-01` → `<indIntermed>1</indIntermed>` logo após `indPres` e `<infIntermed><CNPJ>11222333000181</CNPJ><idCadIntTran>LOJA-01</idCadIntTran></infIntermed>` entre `</pag>` e `<infAdic>`); `ide: indIntermed 0 não gera infIntermed`; `NFref: refNFe` (`<NFref><refNFe>3526...6780</refNFe></NFref>` depois de `verProc`; com contingência, depois de `xJust`); `NFref: as seis opções numa nota` (ordem preservada, uma `NFref` por referência, `refNFeSig` com `...000000002`); `devolução: finNFe 4, tpNF 0, CFOP 1202 interno` (tags `finNFe 4`, `tpNF 0`, `NFref` da chave, `impostoDevol` entre `</imposto>` e `<infAdProd>`/`</det>`, total `vIPIDevol 10.00`, `vNF 210.00`); `devolução sem IPI devolvido não gera impostoDevol` (total `vIPIDevol 0.00`); `impostoDevol em venda dá erro`; `CFOP 1xxx/2xxx passam e 7xxx dá a mensagem do núcleo`; `operação inválida devolve os erros do núcleo` (ex.: devolução sem NFref).
  - danfe: `refs: NF-e referenciada aparece nas informações complementares` (nota com `NFref/refNFe`) e `sem NFref nada muda`.
- [ ] **Step 2: Rodar** `node --test tests/nfe-calculo-core.test.js tests/nfe-xml-core.test.js tests/danfe-core.test.js` → FAIL.
- [ ] **Step 3: Implementar.** `montar` chama `NotaOperacaoCore` (global/`require` como os outros núcleos: ver o padrão `NC()`/`II()` no topo do arquivo) e emite o `ide` na ordem do XSD listada no Review Focus.
- [ ] **Step 4: Rodar** `npm test` → PASS (venda de hoje idêntica).
- [ ] **Step 5: Commit** `feat(nfe-3a): XML, cálculo e DANFE com a operação da nota`.

### Task 5: Nota do pedido, devolução e escopo da tentativa

**Files:**
- Modify: `js/nota-pedido-core.js` (`montar`, novo `devolucao`), `js/nfe-envio-core.js` (`decidir`, `iniciar`, `escopoDe`), `js/nota-pedido.js` (`reservar`, `registrarAutorizada` — só a parte de dados; a tela é a Task 6), `js/fin-notas.js` e `js/app.js` (consumidores por `pedido_id`)
- Test: `tests/nota-pedido-core.test.js`, `tests/nfe-envio-core.test.js`

**Interfaces:**
- `NotaPedidoCore.montar({... operacao?, cfops?: { [chaveDaLinha]: '5102' }, devolucao?: {...}})`:
  - `operacao` (o `op`): usa `NfeCalculoCore.operacao({..., indFinal, indIEDest, tpNF})`; o `indIEDest` da operação vem da escolha, validado por `NotaOperacaoCore.indIEDestPermitidos(dest.ie)`; os erros do núcleo entram em `erros` da nota (não em `bloqueios`). Sem `operacao`, igual a hoje.
  - CFOP da linha: `cfops[chave]` se existir, senão a sugestão de hoje (`cfop_interno`/`cfop_externo`) quando a finalidade é 1; em 2/3/4 sem `cfops[chave]` fica `''` (nada é sugerido). Cada linha ganha `chave` estável (ordem do agrupamento + produto).
  - Retorno ganha `operacao` (normalizada) e `linhas[i].cfop`.
- `NotaPedidoCore.devolucao({ pedido, original: { xml_nfe, tentativa }, tentativas, selecao: { [chave]: { quantidade, valor?, v_ipi_devol? } }, finNFe })` → `{ ok, erros, linhas, destinatario, ide, jaDevolvido }`:
  - Lê do XML da original `det` (ordem, `qCom`, `vUnCom`, `vProd`, `vDesc`), `dest` (documento, nome, endereço, `indIEDest`, IE, e-mail) e `ide` (`indFinal`, `tpNF`).
  - Casa por posição com as linhas atuais do pedido; se não bater → `Devolução: o pedido mudou depois da NF-e nº <N>; não dá para conferir os itens. Peça ao contador para emitir pela nota avulsa.`
  - `jaDevolvido[chave]` = soma das `qCom` das tentativas autorizadas (não canceladas) com `escopo` `4:<chaveDaOriginal>` do mesmo pedido (lida do `xml_nfe` delas).
  - Validação do spec (seção "Devolução, complementar e ajuste") com `p_devol` sugerido = `quantidade ÷ qCom original × 100` (2 casas, meio-para-cima) e desconto proporcional em centavos.
- `NfeEnvioCore.escopoDe(t) -> 'venda' | '<finNFe>:<chave>'` (ausente = `'venda'`); `decidir(ped, ctx)` filtra `lista` pelos `t` com `escopoDe(t) === (ctx.escopo || 'venda')` (todas as regras 1–7 passam a valer dentro do escopo); `iniciar(ped, dados)` grava `escopo`, `operacao` (cópia) e `ref_chave` na tentativa nova.
- `registrarAutorizada` grava `finalidade`, `tp_nf`, `ref_chave` (vindos da tentativa; sem eles `'1'`, `'1'`, `''`). Nova função `FinNotas.ehVenda(n)` (`!n.finalidade || n.finalidade === '1'`); os consumidores listados no Review Focus passam a filtrá-la onde significam "a NF-e do pedido".

Valores conferidos à mão (original: 1 item, 10 un × 50,00 = 500,00, desconto 0; chave `35261211222333000181550010000001231123456780`):
| Caso | Esperado |
|---|---|
| devolver 4 | linha `quantidade 4`, `valor 20000` (centavos), `p_devol` `'40.00'` |
| devolver 10 | `p_devol` `'100.00'` |
| devolver 11 | `Item 1: a quantidade devolvida (11) passa do que ainda pode ser devolvido (10).` |
| depois de uma devolução autorizada de 4, devolver 7 | `... (7) passa do que ainda pode ser devolvido (6).`; se aquela devolução está `cancelada`: vale 10 |
| devolver 0 / nenhum item | `Item 1: informe a quantidade a devolver (maior que zero).` / `Devolução: escolha pelo menos um item.` |
| item com desconto 10,00 na original, devolver 4 de 10 | desconto da linha 4,00 (`400`) |

- [ ] **Step 1: Testes que falham:**
  - `tests/nota-pedido-core.test.js`: `montar: sem operação é igual a hoje`; `montar: indFinal 0 tira o DIFAL do item interestadual`; `montar: CFOP escolhido vale mais que o do produto`; `montar: finalidade 4 não sugere CFOP` (linha com `cfop ''` e a mensagem `Item 1: informe o CFOP.` na validação); `montar: indIEDest 9 com IE de dígitos dá a mensagem do núcleo`; `devolucao: itens e dest lidos do XML` (dest do XML aparece em `destinatario`); `devolucao: uma linha por linha da tabela acima` (3 primeiras linhas da tabela); `devolucao: soma das já devolvidas e cancelada não conta`; `devolucao: desconto proporcional`; `devolucao: pedido mudou`; `devolucao: IPI devolvido preenche p_devol e v_ipi_devol; sem IPI não gera`; `devolucao: p_devol fora de 0,01–100 dá a mensagem`; `devolucao: DIFAL com tpNF 0` → `Devolução interestadual a consumidor final: o DIFAL da devolução ainda não é gerado pelo sistema; fale com o contador.`
  - `tests/nfe-envio-core.test.js`: `escopo: tentativa sem escopo é venda`; `decidir: devolução autorizada não bloqueia a venda` (pedido com venda `rejeitada` e devolução `autorizada`; `decidir(ped,{escopo:'venda',...})` → `reusar` da venda); `decidir: venda autorizada não bloqueia a primeira devolução` (`escopo '4:<chave>'` → `novo`); `decidir: segunda devolução da mesma original → ja_autorizada`; `iniciar grava escopo, operacao e ref_chave`; `decidir sem ctx.escopo se comporta como hoje` (todos os testes antigos passam sem mudança).
  - Registro: teste de `registrarAutorizada` e `ehVenda` no mesmo arquivo de testes de núcleo possível (se o registro só existir no navegador, cobrir `ehVenda` num teste novo de `fin-notas` por e2e na Task 6 e aqui só a regra pura em `NotaOperacaoCore.ehVenda`; mover a função para o núcleo se o `fin-notas.js` não for testável em node).
- [ ] **Step 2: Rodar** `node --test tests/nota-pedido-core.test.js tests/nfe-envio-core.test.js` → FAIL.
- [ ] **Step 3: Implementar.** Reserva de número (`reservar` em `js/nota-pedido.js`, sob `navigator.locks 'sctech-nfe-numero'`) recebe `escopo`, `operacao`, `ref_chave` e passa `ctx.escopo` ao `decidir`; nada mais muda na reserva.
- [ ] **Step 4: Rodar** `npm test` → PASS; e2e dos fluxos que tocam `decidir`/registro, no harness: `nfe-envio nota-do-pedido notas-pedido notas-financeiro` verdes (comandos na Task 6).
- [ ] **Step 5: Commit** `feat(nfe-3a): nota do pedido com operação, devolução e escopo da tentativa`.

### Task 6: Tela — bloco "Operação", CFOP por item, notas referenciadas e ações de devolução

**Files:**
- Modify: `js/nota-pedido.js` (modal, `previa`, `montar`, `enviar`, lista de situações), `js/seletor-fiscal.js` só se faltar suporte a tabela pequena (preferir `<select>` simples montado das tabelas novas), `css/style.css` se precisar
- Test: novos `tests/e2e/nota-operacao.spec.js` e `tests/e2e/nota-devolucao.spec.js`; ajustar `tests/e2e/nota-do-pedido.spec.js` e `nota-st-difal.spec.js` se algum seletor mudar

**Interfaces:**
- Consumes: `NotaOperacaoCore.padrao/padraoDeOrigem/normalizar/validar/validarNfref/validarCfop/indIEDestPermitidos`, `NotaPedidoCore.montar/devolucao`, tabelas `fin_nfe, ind_pres, tp_nf, ind_final, ind_iedest, ind_intermed, cfop, uf` (carregadas por `TabelasFiscaisCore.carregar` antes de abrir o bloco).
- Ids do spec ("Tela (esboço)"). O bloco "Operação" é um `<details open>`; os campos da operação são lidos em `lerOperacao()` e viram o `operacao` de `montar()`, `previa()` e `montarXml()` (um só lugar lê a tela).
- `abrir(pedidoId, { acao, tentativaId })`: `acao` `'devolucao'|'complementar'|'ajuste'` abre a mesma janela com `padraoDeOrigem`, destinatário travado (`readonly`) e itens da `NotaPedidoCore.devolucao`; sem `acao`, a emissão de hoje.
- Botões "Emitir devolução", "Emitir complementar", "Emitir ajuste" na tentativa `autorizada` de venda da lista de situações (`#nd-...` existente). Rótulo por tentativa: "Venda", "Devolução da NF-e nº N", etc.
- "Enviar NF-e" segue desabilitado com erro e em produção. Enviar usa o `escopo` (`venda` ou `<finNFe>:<chave da original>`).

- [ ] **Step 1: e2e que falham** (`nota-operacao.spec.js`, harness com tabelas e SEFAZ falsa como nos specs atuais; clonar o `beforeEach`/fixtures de `nota-do-pedido.spec.js` e `nfe-envio.spec.js`):
  - `operação: bloco vem preenchido com os padrões da empresa` — `np-op-natop` com a natureza da empresa, `np-op-fin` '1', `np-op-tpnf` '1', `np-op-indfinal` '1', `np-op-indpres` o da empresa.
  - `operação: natureza vazia bloqueia o envio com a mensagem` — apagar `np-op-natop` → `#np-erros` mostra `Operação: informe a natureza da operação.` e "Enviar NF-e" desabilitado.
  - `operação: consumidor final não muda o ICMS mas muda o DIFAL` — pedido interestadual a não contribuinte: com `np-op-indfinal` '1' o resumo mostra DIFAL; com '0' mostra erro `Operação: destinatário não contribuinte do ICMS precisa ser consumidor final.` e, com IE preenchida (contribuinte, `np-op-iedest` '1'), sem DIFAL.
  - `operação: IE do destinatário só oferece o permitido` — IE com dígitos → `np-op-iedest` só com opção 1; IE vazia → opções 2 e 9.
  - `operação: intermediador aparece com presença 2` — escolher presença 2 mostra `np-op-intermed`; escolher "sim" mostra os campos de CNPJ/identificador e a prévia do XML contém `infIntermed`.
  - `cfop: coluna vem do produto e é editável` — `np-cfop-0` com o CFOP do produto; trocar por um 6xxx num pedido interno → erro `Item 1: operação dentro do estado pede CFOP interno (1xxx ou 5xxx); o CFOP <c> é interestadual.`
  - `nfref: adicionar e remover referências` — adicionar uma NF-e com chave de DV errado → `Nota referenciada 1: o dígito verificador da chave está errado.`; corrigir → sem erro; trocar o tipo para NF 1/1A mostra os campos AAMM/CNPJ/modelo/série/número; remover limpa o erro.
  - `nota-devolucao.spec.js`:
  - `devolução: botão só aparece na venda autorizada` — pedido com venda autorizada (SEFAZ falsa) mostra "Emitir devolução"; sem autorização, não.
  - `devolução: janela abre com o que o spec manda` — finalidade 4, `tpNF` 0, `NFref` com a chave da original travada, destinatário somente leitura, `natOp`/`indPres`/CFOP vazios; "Enviar NF-e" desabilitado com as mensagens de campo obrigatório.
  - `devolução: preenchida e enviada` — natureza `Devolução de venda`, presença `0`, CFOP `1202` (ou o 1xxx de devolução que existir na tabela; conferir), quantidade 4 de 10; XML enviado (capturado na SEFAZ falsa) contém `<finNFe>4</finNFe>`, `<tpNF>0</tpNF>`, `<NFref><refNFe>` da original, `<qCom>4.0000</qCom>`, e valida no XSD; a original continua `autorizada` e inalterada.
  - `devolução: IPI devolvido gera impostoDevol` — preencher "IPI devolvido" 10,00 → `<pDevol>40.00</pDevol>` e `<vIPIDevol>10.00</vIPIDevol>` no XML; total `vIPIDevol 10.00`.
  - `devolução: segunda devolução limitada` — depois da primeira autorizada (4 de 10), pedir 7 → `Item 1: a quantidade devolvida (7) passa do que ainda pode ser devolvido (6).`; a lista de situações mostra "Devolução da NF-e nº <N>" e a venda continua "Venda".
  - `devolução: o pedido não conta devolução como a nota do pedido` — pedido com só uma devolução autorizada e a venda cancelada continua podendo emitir nova venda (e a tela de pedidos não mostra "faturado" por causa da devolução).
- [ ] **Step 2: Rodar o e2e → FAIL.** Comandos (servidor próprio em porta livre, p.ex. 4731; parar só o que você subiu):
  - Servidor: `cd /c/Users/Asus/Desktop/SCTech/Projeto && RAIZ=c:/Users/Asus/Desktop/SCTech/Projeto PORTA=4731 node tests/e2e/servidor.js`
  - Rodar: `cd /c/Users/Asus/AppData/Local/Temp/sctech-e2e && BASE=http://localhost:4731 NODE_PATH=$PWD/node_modules TESTDIR=c:/Users/Asus/Desktop/SCTech/Projeto/tests/e2e npx playwright test -c repo.config.js --workers=4 --reporter=line nota-operacao nota-devolucao`
- [ ] **Step 3: Implementar** a tela. Regras de tela: trocar a finalidade não existe na emissão normal (só 1); trocar `np-op-indpres` mostra/esconde intermediador; trocar a IE do destinatário recalcula as opções de `np-op-iedest`; `np-op-tpnf` só habilitado nas finalidades 3 e 4; devolução pede e mostra a quantidade já devolvida ("ainda pode devolver: N") por item.
- [ ] **Step 4: Rodar** os e2e novos e os afetados: `nota-operacao nota-devolucao nota-do-pedido nota-st-difal notas-pedido nfe-envio nfe-eventos nfe-danfe notas-financeiro configuracao-fiscal` (mesmo comando, `--workers=4`; os flaky conhecidos re-rodados sozinhos) + `npm test` PASS.
- [ ] **Step 5: Commit** `feat(nfe-3a): tela da operação, CFOP por item e devolução a partir da NF-e autorizada`.

### Task 7: Documentação, pendências e cache-bust

**Files:**
- Modify: `FUNCIONALIDADES_SCTECH.txt`, `docs/superpowers/pendencias-gerais.md`, todos os `*.html` da raiz, `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`

- [ ] **Step 1:** FUNCIONALIDADES: entrada "Operação da nota da NF-e (parte 3a)" com o que existe de fato (bloco Operação, CFOP por item, NFref, devolução/complementar/ajuste com `impostoDevol`, escopo da tentativa).
- [ ] **Step 2:** pendencias-gerais.md, seção "NF-e completa, parte 3a": nota avulsa sem pedido (resposta do dono), padrão de natureza/`indPres`/CFOP por finalidade na configuração, CST próprio de devolução, DIFAL da devolução (tpNF 0), complementar só de valor (qCom 0), `dPrevEntrega`, `cMunFGIBS`/indPres 5, e "Conferir com o contador": decisões 2–7, 9, 10, 12, 13, 15, 17, 18, 21 do spec. Corrigir a linha de `tpRegimeIBSCBS` (fica no grupo `emit`, não no `ide`) se ainda estiver errada.
- [ ] **Step 3:** cache-bust `20261253a` → `20261254a` em todos os lugares (inclusive asserções); `grep -rn 20261253a` sem resultado fora de `docs/` e `.superpowers/`.
- [ ] **Step 4:** `npm test` PASS; e2e completo verde (exceto os flaky conhecidos, re-rodados sozinhos).
- [ ] **Step 5: Commit** `docs: NF-e parte 3a (funcionalidades, pendências e cache-bust)`.
