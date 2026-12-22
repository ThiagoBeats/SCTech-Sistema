# NF-e completa — Parte 3c2a: reforma na empresa e na operação (tpRegimeIBSCBS, IBS/CBS no Simples, cMunFGIBS, cIndOp)

Data: 22/12/2026. A parte 3c2 (campos da reforma que valem para a nota inteira, para a operação e para o emitente) é grande demais para um PR e foi dividida:
**3c2a** (este: emitente e operação) e **3c2b** (grupos de compra governamental, ZFM/ALC, devolução de tributo, redução de base e transição; ver "Não-objetivos").
A 3c continua em quatro partes (3c1 grupos do item, 3c2 operação e emitente, 3c3 finalidades 5 e 6, 3c4 o resto). Este PR parte da branch da 3c1
(`feat/nfe-p3c2-reforma-nota`, empilhada no PR #75, que está em cima do #74 e do #73). Continua valendo a diretriz do dono: o leiaute oficial inteiro; o contador
configura; o desenvolvedor nunca presume código, alíquota, base nem fórmula; o sistema valida e diz exatamente o que corrigir; nenhum teste fala com a SEFAZ nem com a rede.

Referências: `2026-12-22-nfe-p3c1-reforma-itens-design.md`, `2026-12-21-nfe-p3b-exterior-design.md`, `2026-12-21-nfe-p3a-operacao-design.md`,
`2026-12-20-nfe-completa-p2-produto-fiscal-design.md` (2b: plano `docs/superpowers/plans/2026-12-21-nfe-p2b-ibs-cbs.md`). Em caso de dúvida vale o XSD em
`servidor/schemas/nfe/leiauteNFe_v4.00.xsd` (conferido para este desenho: `emit/CRT` l.601, `emit/tpRegimeIBSCBS` l.620, `ide/cMunFGIBS` l.111, `ide/indPres` l.218,
`ide/cIndOp` l.256, `dest/enderDest` l.811 `minOccurs="0"`). O XSD só diz formato, ordem e enumerações; as regras de uso ficam na NT/IT (não estão no repo): por isso
nada é inferido além do que o XSD e as tabelas oficiais já importadas dizem.

## Por que

Quatro pontos do leiaute da reforma que valem para o emitente ou para a operação ainda não existem no sistema:

| Ponto (XSD) | Onde | Hoje |
|---|---|---|
| `tpRegimeIBSCBS` (enum 1 a 4, opcional) | `emit`, logo depois de `CRT` | nunca é gerado |
| IBS/CBS por item e `IBSCBSTot` | `det/imposto/IBSCBS`, `total/IBSCBSTot` | só com `crt === 3` (`js/nfe-xml-core.js`); no Simples/MEI nada sai |
| `cMunFGIBS` (7 dígitos, opcional) | `ide`, depois de `cMunFG` | nunca é gerado |
| `cIndOp` (6 dígitos, opcional) | `ide`, depois de `indIntermed` | nunca é gerado |

Um cortineiro do Simples Nacional que optou pelo regime regular do IBS/CBS não consegue emitir a nota com os grupos, e nenhuma empresa consegue dizer ao
leiaute em que regime de apuração está. Uma venda presencial fora do estabelecimento (indPres 5) sem endereço do cliente também não sai.

## Objetivos

1. **Configuração Fiscal da empresa** ganha o tipo de regime de apuração do IBS/CBS (`tpRegimeIBSCBS`), sem valor padrão, validado contra o regime da empresa
   conforme a documentação do próprio XSD, e a regra única "esta empresa gera IBS/CBS nos itens?" (`FiscalEmpresaCore.geraIbsCbs`).
2. **IBS/CBS no Simples Nacional**: com a opção pelo regime regular (`tpRegimeIBSCBS` 1, única que o XSD liga ao CRT 1 ou 2), os itens e o total saem como no Regime Normal
   (alíquotas da empresa, CST/`cClassTrib` do produto). Sem a opção, tudo como hoje (nada sai).
3. **XML do emitente**: `<tpRegimeIBSCBS>` logo depois de `<CRT>`, só quando preenchido.
4. **Operação da nota**: `cMunFGIBS` e `cIndOp` digitados por nota, no bloco "Operação" (lidos por `lerOperacao`, normalizados e validados por `NotaOperacaoCore`),
   com as mensagens exatas abaixo. `cMunFGIBS` só vale com presença 5; informado, o endereço do destinatário não sai no XML (o XSD diz que são excludentes).
5. **Tentativa** já guarda a operação inteira (`operacao`); os campos novos entram nela sem mudança em `NfeEnvioCore`.
6. **Tabela do `cIndOp`**: usada quando existir no repo (gerador oficial); sem ela, texto de 6 dígitos validado pelo padrão do XSD (ver "Fonte do cIndOp").
7. Resolve a pendência da 3c1 "valor da reforma digitado em item que não gera IBS/CBS fica em silêncio": passa a dar erro.

## Não-objetivos (outras partes ou decisão do dono)

- **3c2b**, nesta ordem: (a) `ide/gCompraGov` e `gIBSCBS/gTribCompraGov` **juntos** (o XSD diz que o segundo acompanha o primeiro; gerar só um pode ser rejeitado; o
  `gTribCompraGov` pede seis valores por item, e as chaves `refDFeAnt`); (b) `gALCZFMCBS` por item (o significado de `tpALCZFMCBS` 1 e 2 e a origem de
  `pAliqEfetRegCBS`/`vTribRegCBS` só a NT/contador dizem); (c) `gDevTrib` por item e `vDevTrib` do `IBSCBSTot` (hoje 0 fixo; passa a somar os itens); (d) `gRedBC` com
  `indBemMovelUsado` (só com `indBemMovelUsado` 2 ou 3; hoje o CST 222 está bloqueado, decisão 18 da 2b); (e) `indTransicao408`. Nenhum tem flag nas tabelas oficiais do
  repo: o contador escolhe, o sistema valida (mesmo molde da 3c1: valores digitados por item).
- **3c3**: finalidades 5 e 6, `tpNFCredito`, `tpNFDebito`, `DFeReferenciado`, `gPagAntecipado`. **3c4**: IS/ISTot, `gTribSN` (IBS/CBS do Simples **sem** a opção pelo regime regular),
  `vNFTot`, `ISUFEmit`, `gIdentificacaoAdicional`, `gContranotaPR`, `vItem`, DANFE com IBS/CBS. **Monofasia (CST 620)**: continua "ainda não é gerado" (exige `comb`).
- Calcular, sugerir ou completar qualquer valor ou código desses campos.
- `tpRegimeIBSCBS` obrigatório: o XSD o deixa opcional (`minOccurs="0"`), então o sistema não o exige; a pergunta de se a NT o exige é do contador (ver "Perguntas abertas").
- NF-e em produção: continua bloqueada (só homologação).

## Anti-objetivos (seria falha mesmo funcionando)

- Escolher o regime de apuração, o município do fato gerador ou o `cIndOp` por inferência (UF, CRT, CFOP, cidade da empresa, "padrão"). Vazio é vazio: a tag não sai.
- Gerar IBS/CBS no Simples sem a opção explícita do contador (`tpRegimeIBSCBS` 1), ou deixar valor digitado "sumir em silêncio" onde nada é gerado.
- A nota sem os campos novos mudar um byte do XML de hoje (venda interna, interestadual com DIFAL, contingência, Simples, MEI).
- Código escrito à mão no lugar da tabela oficial; editar `js/nfe-grupos-xsd.js` ou uma tabela gerada à mão.
- Tirar `enderDest` do XML por qualquer motivo que não seja o `cMunFGIBS` informado e válido.

## O que o código e o XSD mostraram (verificado para este desenho)

- **`tpRegimeIBSCBS` é opcional no XSD** (`minOccurs="0"`, enum 1, 2, 3, 4; elemento único, sem duplicata). A documentação liga o 1 ao CRT 1 ou 2 e os 2, 3 e 4 ao CRT 3; o MEI (CRT 4)
  não é citado. O mapa gerado `js/nfe-grupos-xsd.js` ainda não tem esse enum: o gerador (`valoresUnicos`, `descricoes`) o aprende; nada fica escrito à mão.
- **`cMunFGIBS` é excludente com `enderDest`** (documentação do XSD: só com `indPres = 5`, sem endereço do destinatário e sem local de entrega). `enderDest` é `minOccurs="0"`.
  Hoje o sistema **sempre** exige e emite o endereço do destinatário (`NotaPedidoCore.montar`, linhas "Destinatário: informe a rua/número/bairro/cidade/CEP/IBGE";
  `NfeXmlCore.montar`, `endereco('enderDest', ...)`) e nunca gera local de entrega (G01). Por isso o `cMunFGIBS` precisa de um "modo sem endereço do destinatário".
- **`cIndOp`**: `[0-9]{6}` no XSD ("código indicador do local da operação de fornecimento"); a tabela de códigos é da NT/anexo e **não está no repo**. Ver "Fonte do cIndOp".
- `ide`, ordem do XSD: `... idDest, cMunFG, cMunFGIBS?, tpImp, tpEmis, cDV, tpAmb, finNFe, ..., indPres, indIntermed?, cIndOp?, procEmi, verProc, (dhCont, xJust)?, NFref*, gCompraGov?`.
- `emit`, ordem: `... IE?, IEST?, (IM, CNAE)?, CRT, tpRegimeIBSCBS?, ISUFEmit?, ...`.
- `calcularIbsCbs` (`js/nfe-calculo-core.js`) chama `PF().pendenciasDetalhe(produto, null, 'normal', ...)` com o regime fixo: a mensagem de CST/`cClassTrib` vazio diria "obrigatórios no Regime Normal",
  errada para o Simples (decisão 5 abaixo). `nota-pedido-core.js` só monta `aliqIbs` com `regime === 'normal'`; `fiscal-empresa-core.js` só exige as alíquotas no Regime Normal; a tela da empresa
  só mostra as alíquotas no Regime Normal; a tela do produto avisa "No Simples Nacional e no MEI o IBS/CBS ainda não sai na nota" (`REGIMES_SEM_IBS`). Os cinco precisam da mesma regra.
- A tentativa (`ped.nfe_tentativas[]`) já guarda `operacao` por cópia profunda: campos novos em `op.reforma` são guardados sem tocar em `NfeEnvioCore`.
- `NotaOperacaoCore.normalizar` mantém texto aparado (não descarta lixo em silêncio): vale para os campos novos (letras em `cIndOp` dão erro, não somem).
- `danfe-core.js` lê `enderDest` com `bloco(...)` que devolve vazio quando falta: a nota sem endereço imprime sem quebrar (um teste confirma).
- Tabela `municipios` (5571 itens `{codigo, descricao, uf}`) e `ind_pres` (5 = "Operação presencial, fora do estabelecimento") já estão no repo.

## Modelo de dados

### Empresa (`nfe.trib`)
Ganha **um** campo, `tp_regime_ibscbs` (texto; vazio ou `1` a `4`), sempre presente no `normalizarNfe` (como os outros de `trib`). Os valores aceitos vêm de
`NfeGruposXsd.enums.tpRegimeIBSCBS`, os rótulos de `NfeGruposXsd.descricoes.tpRegimeIBSCBS` (ambos gerados do XSD). `FiscalEmpresaCore` ganha:

- `TP_REGIME_IBSCBS() -> [{ v, l }]` (código e `código — descrição oficial`; função, porque o mapa pode carregar depois).
- `CRT_DO_TP_REGIME = { '1': [1, 2], '2': [3], '3': [3], '4': [3] }` (a documentação do XSD; um teste confere a tabela com o texto do XSD).
- `geraIbsCbs(regime, nfe) -> boolean`: `regime === 'normal'` **ou** (`regime` `simples` ou `simples_excesso` **e** `nfe.trib.tp_regime_ibscbs === '1'`). Nunca verdadeiro no MEI. É a **única** regra
  usada por `validarNfe` (alíquotas), `NotaPedidoCore.montar` (`aliqIbs`), `NfeXmlCore.montar` (IBS/CBS por item e total) e as duas telas.

| Regime da empresa | `tpRegimeIBSCBS` | IBS/CBS nos itens e no total | `<tpRegimeIBSCBS>` no `emit` |
|---|---|---|---|
| Regime Normal | vazio | sim (como hoje) | não sai |
| Regime Normal | 2, 3 ou 4 | sim (como hoje) | sai |
| Regime Normal | 1 | **erro** (incompatível) | não sai |
| Simples / excesso de sublimite | vazio | não (como hoje) | não sai |
| Simples / excesso de sublimite | 1 | **sim**, igual ao Regime Normal | sai |
| Simples / excesso de sublimite | 2, 3 ou 4 | **erro** (incompatível) | não sai |
| MEI | vazio | não (como hoje) | não sai |
| MEI | qualquer | **erro** | não sai |

### Operação (`op.reforma`)
`NotaOperacaoCore.vazia()` e `normalizar()` ganham `reforma: { cMunFGIBS: '', cIndOp: '' }` (texto aparado; só texto ou número, o resto vira vazio), como `exterior` e `exporta`.
A 3c2b acrescenta aqui os demais. Funções novas: `validarReforma(op, ctx) -> [mensagem]` e `semEnderecoDest(op) -> boolean`
(`reforma.cMunFGIBS !== '' && indPres === '5'`).

## Regras e validação

Mensagens em português simples. `<n>`, `<cod>` etc. são preenchidos pelo código.

### Empresa (`FiscalEmpresaCore.validarNfe(n, regime)`, só quando `regime` é informado, como as demais da configuração tributária)
- Valor fora da enumeração: `Configuração tributária: o tipo de regime do IBS/CBS (tpRegimeIBSCBS) deve ser 1, 2, 3 ou 4, ou ficar em branco.` (a lista sai do enum do XSD).
- Valor que não vale para o regime (Simples com 2/3/4, Normal com 1): `Configuração tributária: o tpRegimeIBSCBS <v> é de contribuinte do <quem>, mas a empresa é <rótulo> (CRT <n>); corrija em Configuração Fiscal.`
  com `<quem>` = `Simples Nacional (CRT 1 ou 2)` ou `Regime Normal (CRT 3)` e `<rótulo>` o de `REGIMES` (`FiscalEmpresaCore.REGIMES`).
- MEI com qualquer valor: `Configuração tributária: o tpRegimeIBSCBS não vale para o MEI (CRT 4); deixe em branco em Configuração Fiscal.`
- Alíquotas do IBS/CBS (as mensagens de hoje) passam a ser exigidas quando `geraIbsCbs` (Regime Normal **ou** Simples com a opção), não só no Regime Normal.

### Itens (Simples com a opção)
- CST ou `cClassTrib` do produto vazio (um deles ou os dois): `IBS/CBS: informe o CST e o cClassTrib do IBS/CBS no produto (a empresa optou pelo regime regular do IBS/CBS no Simples Nacional, tpRegimeIBSCBS 1).`
  (código `campo_obrigatorio`, campo `ibscbs.cst`; a nota a mostra como `Produto fiscal "<nome>": <mensagem>`). No Regime Normal a mensagem de hoje não muda. Com os dois preenchidos valem as validações de hoje do bloco IBS/CBS do produto.
- Valores da reforma por item (3c1) digitados e a empresa não gera IBS/CBS (`!geraIbsCbs`): `Item <n>: esta empresa não gera IBS/CBS na NF-e com este regime e este tpRegimeIBSCBS; apague os valores da reforma deste item.`
  (uma vez por item; não aparece se a causa é alíquota inválida, que já tem a sua mensagem).

### Operação (`NotaOperacaoCore.validarReforma(op, { idDest, exterior, tabelas? })`)
`idDest` é o da operação de cálculo (vazio sem UF válida); `tabelas` só para teste (como nas outras funções do núcleo). Cada regra que falha dá uma mensagem, nesta ordem:

- `cMunFGIBS` preenchido e `indPres` diferente de 5: `Operação: o município do fato gerador do IBS/CBS (cMunFGIBS) só se informa com a presença "5 — Operação presencial, fora do estabelecimento"; apague o município ou mude a presença.`
  (a descrição do 5 sai da tabela `ind_pres`).
- Não são 7 dígitos: `Operação: o município do fato gerador do IBS/CBS (cMunFGIBS) deve ter 7 dígitos.`; 7 dígitos que não existem em `municipios`: `Operação: o município <cod> do fato gerador do IBS/CBS (cMunFGIBS) não existe na tabela oficial do IBGE.`
- Destinatário no exterior: `Operação: o município do fato gerador do IBS/CBS (cMunFGIBS) não vale para destinatário no exterior.`
- `idDest` 2 (interestadual): `Operação: com o município do fato gerador do IBS/CBS (cMunFGIBS) o endereço do destinatário não sai no XML e a UF dele se perde; por isso só vale em operação dentro do estado.`
- `cIndOp` que não tem 6 dígitos: `Operação: o código indicador do local da operação (cIndOp) deve ter 6 dígitos.`
- Com a tabela `cind_op` no repo: código fora dela `Operação: o cIndOp <cod> não existe na tabela oficial.`; fora da vigência (data da nota) `Operação: o cIndOp <cod> — <descrição> só vale a partir de <dd/mm/aaaa>.` ou `... deixou de valer em <dd/mm/aaaa>.`
- Vazios nunca dão erro (os dois campos são opcionais). Nada vira 0 nem é "completado".

### Destinatário sem endereço (`semEnderecoDest`)
Com `cMunFGIBS` informado e presença 5, `NotaPedidoCore.montar` deixa de exigir rua, número, bairro, cidade, CEP e IBGE do destinatário (continuam: nome, CPF/CNPJ, UF e a IE) e `NfeXmlCore.montar` **não** gera `enderDest`.
Com presença diferente de 5 a nota segue exigindo e gerando o endereço (a mensagem do `cMunFGIBS` explica o que corrigir).

## Fonte do cIndOp

- **Verificado**: o XSD só traz o padrão `[0-9]{6}`; o repo não tem tabela do `cIndOp` (`grep cIndOp` só acha o XSD, documentos em `docs/` e as notas de pesquisa da NFS-e; nenhuma tabela em `js/tabelas-fiscais/`). Não foi possível confirmar a fonte oficial sem rede.
- **Candidatas (a confirmar na hora)**: Portal Nacional da NF-e > Documentos > Diversos (a mesma página das planilhas RTC que `tools/tabelas-fiscais/gerar-rtc.js` lê; o portal exige cookie de sessão,
  então o download é **manual**) ou o anexo da NT 2025.002; as notas de pesquisa da NFS-e (`.superpowers/sdd/nfse-pesquisa.md`) citam um "Anexo VII" de indicadores de operação do Comitê Gestor
  (`cIndOp`, v1.03.00), **sem confirmar que seja a mesma tabela da NF-e**.
- **Decisão**: o código de validação funciona com e sem tabela (usa a `cind_op` quando o repo a tiver, senão só o padrão de 6 dígitos). A Task 3 do plano tem um passo-portão: se existir
  `tools/tabelas-fiscais/fontes/cindop-*.xlsx` (ou .ods), cria `gerar-cindop.js` no molde de `gerar-tpag.js` e a tabela `cind_op`; se não existir, entrega o campo livre e registra a pendência
  com a fonte a baixar. Nenhum teste lê a rede; nenhum código `cIndOp` é escrito à mão.

## Tela (esboço)

**Configuração Fiscal da empresa** (`empresa.html`, `js/fiscal-empresa.js`): em "Configuração tributária", depois de `nfe-ind-pres`, o grupo `#nfe-tp-regime-grupo` com `<select id="nfe-tp-regime-ibscbs">`
(primeira opção vazia "Não informar"; as outras `<código> — <descrição oficial>`), dica "Quem define é o contador; vazio = a tag não sai. No Simples Nacional só o valor 1 liga o IBS/CBS nos itens."
O grupo fica escondido para o MEI, **exceto** se o campo tiver valor (para o erro ter saída). O bloco `#nfe-trib-aliq` passa a aparecer quando `geraIbsCbs` (muda ao trocar o regime e ao trocar o tipo).
**Produtos fiscais** (`js/produtos-fiscais.js`): a dica `#pf-ibs-aviso-sn` aparece só quando a empresa não gera IBS/CBS, com o texto
`Com o regime e o tpRegimeIBSCBS atuais da empresa o IBS/CBS não sai na nota (Simples Nacional sem a opção pelo regime regular, ou MEI). Os campos podem ficar preenchidos para quando sair.`
**Nota** (`js/nota-pedido.js`, bloco "Operação"): `<details id="np-op-reforma"><summary>Reforma (IBS/CBS)</summary>` (aberto só com dados), com `np-op-cind` (texto, 6 dígitos, `inputmode="numeric"`; opcional) e o
grupo `#np-op-cmunfgibs-grupo` com `np-op-cmunfgibs` (7 dígitos), **visível só com presença 5 ou com valor** (com valor e presença errada fica visível, com o erro). Sob o `cMunFGIBS`, a dica
"Com o município informado, o endereço do destinatário não sai no XML." Os erros seguem em `#np-erros`; "Enviar NF-e" segue desabilitado enquanto houver erro.

## Emissão

- `emit`: `... <CRT>`, **`<tpRegimeIBSCBS>`** (só se `tp_regime_ibscbs !== ''` e a empresa válida), `...`.
- `ide`: `<cMunFG>`, **`<cMunFGIBS>`** (só preenchido e válido), `<tpImp>`...; `<indIntermed>`?, **`<cIndOp>`** (só preenchido e válido), `<procEmi>`...
- `dest`: sem `<enderDest>` quando `semEnderecoDest` (o resto igual).
- `det/imposto/IBSCBS` e `total/IBSCBSTot`: gerados quando `geraIbsCbs` (antes: `crt === 3`); no Simples com a opção, os valores vêm do mesmo cálculo (`calcularIbsCbs`) com as alíquotas da empresa.
- Sem os campos novos (e Simples/MEI sem a opção) o XML é **idêntico byte a byte** ao de hoje; vale em contingência e em devolução. `conferirTotais` não muda.

## Testes

- Núcleo (node:test): `NfeGruposXsd` (enum e descrições de `tpRegimeIBSCBS`, lista de `EXCLUIR_RTC` igual à da 3c1 — a 3c2b a reduz), `FiscalEmpresaCore` (`normalizarNfe`, `validarNfe` com as três mensagens, `geraIbsCbs` nas nove linhas
  da tabela, `CRT_DO_TP_REGIME` contra o texto do XSD), `NotaOperacaoCore` (`normalizar`, `validarReforma` com todas as mensagens, com e sem tabela injetada, `semEnderecoDest`), `NfeCalculoCore.calcularIbsCbs`
  (Simples sem CST), `NotaPedidoCore.montar` (alíquotas, valor sobrando, destinatário sem endereço), `NfeXmlCore.montar`/`conferirTotais`, `DanfeCore` com a nota sem `enderDest`.
- XML validado no XSD oficial (`tests/nfe-xsd-ajuda.js`): `tpRegimeIBSCBS` 1 (Simples), 2, 3 e 4 (Normal); Simples com a opção (itens, total, `conferirTotais` vazio, DIFAL, contingência);
  `cMunFGIBS` com e sem `cIndOp`, nota sem `enderDest`; regressão byte a byte (textos fixos já existentes em `tests/nfe-xml-core.test.js`, linhas dos testes "regressão: sem exterior" e "regressão 3c1": venda interna,
  interestadual com DIFAL, contingência, Simples) que **não** podem ser editados e rodam verdes antes e depois de cada task.
- e2e (harness fora do repo, sem rede, SEFAZ falsa): empresa (escolher, salvar, mensagens, esconder no MEI, alíquotas no Simples com a opção), produto (aviso), nota (campos, visibilidade, erros exatos, envio e XML capturado
  do Simples com a opção e da venda com `cMunFGIBS`).

## Decisões do desenvolvedor (para o contador conferir)

1. **Divisão**: 3c2a (emitente + operação: `tpRegimeIBSCBS`, IBS/CBS no Simples, `cMunFGIBS`, `cIndOp`) e 3c2b (compra governamental, ZFM/ALC, devolução de tributo, redução de base, transição). `gCompraGov` e `gTribCompraGov`
   ficam **juntos** na 3c2b. *Conferir com o contador* se faz sentido gerar um sem o outro.
2. **`tpRegimeIBSCBS` é da empresa** (Configuração Fiscal, `nfe.trib.tp_regime_ibscbs`), sem padrão, opcional como no XSD; vazio não sai; é validado contra o regime só pelo que a documentação do XSD diz (1: CRT 1 ou 2; 2, 3, 4: CRT 3). *Conferir
   com o contador*: se a NT o torna obrigatório quando há IBS/CBS na nota (hoje Regime Normal sem ele continua saindo como antes) e se o MEI (CRT 4) pode ter algum valor (o XSD não o cita; hoje dá erro).
3. **IBS/CBS no Simples** só com `tpRegimeIBSCBS` 1 (a única opção que o XSD liga ao Simples) e CRT 1 ou 2; sem a opção nada sai (o `gTribSN` do Simples sem a opção é da 3c4); no MEI nada sai. *Conferir com o contador.*
4. **Regime Normal com `tpRegimeIBSCBS` 2 ou 3** ("sem regime regular do IBS e da CBS", segundo o XSD) continua gerando IBS/CBS nos itens como hoje; o sistema não decide sozinho suprimir o grupo. *Conferir com o contador.*
5. No Simples com a opção, o produto sem CST/`cClassTrib` bloqueia **a nota** (mensagem própria, sem o "Regime Normal" que a validação do produto traria); a conferência do produto fiscal não muda (continua sem exigir o IBS/CBS fora do Regime Normal).
6. **`cMunFGIBS` é por nota** (bloco "Operação"), só com presença 5, e informado **omite `enderDest`** (o XSD os trata como excludentes; `local de entrega` o sistema nunca gera). O destinatário sem endereço mantém nome, documento, UF e IE.
   Restrições do desenvolvedor, para não emitir XML incoerente: não vale com destinatário no exterior e só vale dentro do estado (sem endereço a UF do destinatário não sai no XML e o DIFAL ficaria sem referência). *Conferir com o contador* se uma
   operação interestadual pode omitir o endereço.
7. **`cIndOp` é por nota**, opcional, sem inferência: o campo fica sempre disponível (recolhido) porque não há flag oficial que diga quando se aplica; o contador o preenche. Tabela só se a fonte oficial existir (ver "Fonte do cIndOp").
8. Valor digitado da reforma por item (3c1) numa nota em que a empresa não gera IBS/CBS agora é erro com número do item (antes ficava guardado em silêncio).
9. Nada é calculado nem preenchido com 0; o que o usuário não informa não sai no XML.
10. Sem os campos novos o XML é idêntico ao de hoje (testes de regressão que já existem seguem verdes).
11. O mapa do XSD (`js/nfe-grupos-xsd.js`) só muda pelo gerador; o enum de `tpRegimeIBSCBS` vem dele.

## Perguntas abertas (só o contador ou o dono respondem)

1. (contador) A NT torna `tpRegimeIBSCBS` obrigatório sempre que a nota leva `IBSCBS`? Se sim, passa a ser obrigatório na Configuração Fiscal (mudança de uma linha em `validarNfe`).
2. (contador) Regime Normal com `tpRegimeIBSCBS` 2 ou 3: o `IBSCBS` por item continua saindo ou deve sair vazio? O MEI pode ter `tpRegimeIBSCBS`?
3. (contador) Simples com a opção: a alíquota do IBS/CBS é a da empresa (campos de hoje) ou há alíquota própria do Simples? Há mais exigências na NT (por exemplo `cClassTrib` específicos) além do que as tabelas do repo ligam?
4. (contador) `cMunFGIBS`: quando se aplica na prática; é o município de onde a venda aconteceu (digitado a cada nota)? Uma nota interestadual pode omitir o endereço?
5. (contador) `cIndOp`: quando informar e qual código; a tabela oficial é a do Portal da NF-e ou a do Comitê Gestor? (ou o dono baixa o arquivo para `tools/tabelas-fiscais/fontes/`).
6. (dono) O cliente vende fora do estabelecimento (presença 5) sem endereço do comprador? Se não, o `cMunFGIBS` pode ficar de fora na prática.
7. (dono) Compra governamental e ZFM/ALC entram na 3c2b ou ficam de fora? (Se o SCTech não vende para órgão público nem para a ZFM/ALC, esses grupos nunca serão usados.)
