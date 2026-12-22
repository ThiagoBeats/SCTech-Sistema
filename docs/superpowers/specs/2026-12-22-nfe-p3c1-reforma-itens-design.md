# NF-e completa — Parte 3c1: grupos da reforma por item (estorno, transferência, ajuste e crédito presumido da ZFM)

Data: 22/12/2026. A parte 3c (reforma tributária) foi dividida em quatro PRs: **3c1 grupos do item** (este), 3c2 operação e emitente,
3c3 finalidades 5 e 6, 3c4 o resto (ver "Não-objetivos"). Este PR parte da branch da 3b (empilhado em cima do PR #74, que por sua vez
está em cima do #73). Continua valendo a diretriz do dono: o leiaute oficial inteiro; o contador configura; o desenvolvedor nunca presume
código, alíquota, base nem fórmula; o sistema valida e diz exatamente o que corrigir; nenhum teste fala com a SEFAZ nem com a rede.

Referências: `2026-12-21-nfe-p3b-exterior-design.md`, `2026-12-21-nfe-p3a-operacao-design.md`, `2026-12-20-nfe-completa-p2-produto-fiscal-design.md`
(a parte 2b, IBS/CBS, está no plano `docs/superpowers/plans/2026-12-21-nfe-p2b-ibs-cbs.md`; decisões 17, 18, 28, 29 e 30 dela são as que esta parte
mexe). Em caso de dúvida vale o XSD em `servidor/schemas/nfe/DFeTiposBasicos_v1.00.xsd` (conferido para este desenho: `TTribNFe` l.310-344,
`TTransfCred` l.1319, `TEstornoCred_NFe` l.1420 (usado em l.349), `TAjusteCompet` l.1442, `TCredPresIBSZFM` l.1503, `TCompetApur` l.150, `TTpCredPresIBSZFM`
l.130, `TDec1302RTC` l.86, `TDataRTC` l.2026, total `gEstornoCred` l.706) e `leiauteNFe_v4.00.xsd` (`imposto/IBSCBS` l.5365, `total/IBSCBSTot`
l.5846). O XSD só diz formato, ordem e enumerações; as regras de uso ficam na NT/IT (não estão no repo): por isso nada é inferido além das
tabelas oficiais já importadas.

## Por que

Quatro grupos do IBS/CBS por item existem no leiaute e hoje bloqueiam a nota com "ainda não é gerado no XML da NF-e":

| Grupo (XSD) | Quando a tabela oficial o liga | Hoje |
|---|---|---|
| `gEstornoCred` (+ `IBSCBSTot/gEstornoCred`) | `cClassTrib` com `ind_gEstornoCred` = 1: 200054, 410026, 410030 | bloqueia (`produtos-fiscais-core.js` `gruposIbs`, linha do `ind_gEstornoCred`) |
| `gTransfCred` | CST com `ind_gTransfCred` = 1: só o 800 (800001, 800002) | bloqueia por CST |
| `gAjusteCompet` | CST com `ind_gAjusteCompet` = 1: só o 811 (811001, 811002, 811003) | bloqueia por CST |
| `gCredPresIBSZFM` | CST com `ind_gCredPresIBSZFM` = 1: só o 810 (810001) | bloqueia por CST |

Os quatro estão em `EXCLUIR_RTC` do gerador do mapa (`tools/tabelas-fiscais/gerar-grupos.js`), então `js/nfe-grupos-xsd.js` nem os conhece.
Um cortineiro que precise de qualquer um deles (ex.: estorno de crédito por perecimento, ajuste de competência) não consegue emitir.

## Objetivos

1. **Mapa do XSD** com os quatro grupos e o total `IBSCBSTot/gEstornoCred`, gerado (nunca à mão) por `tools/tabelas-fiscais/gerar-grupos.js`.
2. **Grupo exigido pela tabela oficial**: `ProdutosFiscaisCore.gruposIbs` passa a dizer, só pelas flags das tabelas, quais dos quatro grupos o
   CST/`cClassTrib` pedem. Esses produtos deixam de ser "não gerados". O que continua "não gerado": monofasia (CST 620) e biodiesel.
3. **Valores por item na nota**: o que depende da operação (competência, valores, data da perda) é digitado por item, em reais, validado
   pelos tipos do XSD, guardado em centavos. Nada é calculado pelo sistema.
4. **Configuração no produto**: a classificação do crédito presumido da ZFM (`tpCredPresIBSZFM`, código 0 a 4) é um código que o contador define
   uma vez, no bloco `ibscbs` do produto fiscal.
5. **XML** com os grupos na ordem do XSD e o total `IBSCBSTot/gEstornoCred` somando os itens; a conferência det × total continua exata.
6. **Tela**: área "Reforma (IBS/CBS)" na linha do item, só quando o item pede o grupo (ou tem valores digitados).
7. **Tentativa** grava os valores digitados (`ibs_item`), como a 3b grava `det_export`.

## Não-objetivos (outras partes ou decisão do dono)

- **3c2** (operação e emitente): `emit/tpRegimeIBSCBS`, `ide/cMunFGIBS`, `ide/cIndOp`, `ide/gCompraGov` e `gTribCompraGov`, `gALCZFMCBS`, `gDevTrib`
  (e `vDevTrib` do total, hoje 0 fixo), `gRedBC` com `indBemMovelUsado`, `indTransicao408`, e a decisão de IBS/CBS no Simples/MEI (hoje só CRT 3).
- **3c3**: finalidades 5 e 6 (nota de crédito e de débito), `tpNFCredito`, `tpNFDebito`, `DFeReferenciado`, `gPagAntecipado`.
- **3c4**: Imposto Seletivo (`IS`, `ISTot`), `gTribSN`, `vNFTot`, `ISUFEmit`, `gIdentificacaoAdicional`, `gContranotaPR`, `vItem`, DANFE com IBS/CBS.
- **Monofasia (CST 620, `gIBSCBSMono`, `gMono` do total)**: todos os `cClassTrib` 620 são de combustíveis e exigem o grupo `comb`, que o projeto não gera.
  Continuam "ainda não é gerado", inclusive 620003 e 620007 (CST 620 sem flag no `cClassTrib`). Pergunta ao dono nas pendências.
- Calcular qualquer valor desses grupos (estorno proporcional, crédito presumido da ZFM pelo art. 450 §1º da LC 214/25, transferência, ajuste).
- Totais do `IBSCBSTot` para transferência, ajuste e crédito da ZFM: o XSD não tem campo (só `gEstornoCred`, `gMono`, `gTribSN`).
- Notas de crédito/débito (3c3) e DANFE (decisão 28 da 2b: aguarda o modelo oficial).
- NF-e em produção: continua bloqueada (só homologação).

## Anti-objetivos (seria falha mesmo funcionando)

- O sistema calcular, sugerir ou "completar" valor de estorno, transferência, ajuste ou crédito presumido (nem 0 como padrão: vazio é vazio e
  bloqueia).
- Escolher o grupo por outra coisa que não a flag da tabela oficial (nada de olhar descrição, CST "parecido" ou CFOP).
- Gerar o grupo de um item que a tabela não manda gerar, ou deixar valor digitado "sumir em silêncio" quando o item não o pede.
- A nota sem esses grupos mudar um byte do XML de hoje.
- O total do `IBSCBSTot` divergir da soma dos itens, ou a guarda `conferirTotais` acusar erro falso porque `vIBS`/`vCBS` de `gTransfCred` e
  `gAjusteCompet` foram somados com os do `gIBSCBS`.
- Editar `js/nfe-grupos-xsd.js` à mão.

## O que o código e o XSD mostraram (verificado para este desenho)

- O gerador de mapa **já suporta** esses grupos: as duas `xs:choice` de `TTribNFe` (l.326 e l.354) têm só ramos `xs:element` e são `minOccurs="0"`.
  Tirando os quatro nomes de `EXCLUIR_RTC` (dry-run feito) a árvore `IBSCBS` ganha `gTransfCred` (escolha `e1` ramo 3), `gAjusteCompet` (`e1` ramo 4),
  `gEstornoCred` (fora de escolha, entre `gIBSCBS`/`gTribSN` e `gCredPresOper`) e `gCredPresIBSZFM` (`e2` ramo 2); `IBSCBSTot` ganha `gEstornoCred`.
  O ramo `gIBSCBSMono` (`e1` ramo 2) continua excluído e some em silêncio, o que é correto aqui porque a escolha é opcional.
  O que o gerador **não** entende é a documentação do enum `tpCredPresIBSZFM` (a lista "0 - ...; 4 - ..." está no segundo `xs:documentation`;
  `descricaoDe` só lê o primeiro). Isso é necessário para o rótulo oficial na tela do produto (ver "Tela").
- A tabela liga o `gCredPresIBSZFM` pelo **CST** (810, coluna `ind_gCredPresIBSZFM` da aba CST), não por coluna do `cClassTrib`, embora o XSD
  diga "conforme indicador no cClassTrib". Vale a tabela do repo (só existe 810001).
- Em `conferirTotais` (`js/nfe-xml-core.js`) a soma de `vIBS` e `vCBS` do det varre todo o `<IBSCBS>`: `gTransfCred` e `gAjusteCompet` também têm
  `<vIBS>` e `<vCBS>`; sem escopo a nota falharia com "Erro interno: total da nota não confere" (decisão 5 abaixo).
- `arvoreXml` emite só o primeiro ramo de cada escolha; por isso o cálculo só entrega um dos de `e1` (`gIBSCBS`, `gTransfCred`, `gAjusteCompet`); a tabela
  nunca liga dois ao mesmo CST.
- IBS/CBS só sai com CRT 3 (`nfe-xml-core.js`, `crt === 3`); no Simples/MEI nada disso é gerado nem exigido (3c2 decide).

## Modelo de dados

### Produto fiscal (`ibscbs`)
Ganha **um** campo, `zfm_tp` (texto; vazio ou `0` a `4`), no `normalizarIbs`. Os valores aceitos vêm da enumeração do nó `tpCredPresIBSZFM` da árvore
do XSD (`NfeGruposCore.arvore('IBSCBS')`), nunca de lista escrita à mão. `gruposIbs(cst, cclasstrib)` devolve quatro campos novos (booleanos; `null` sem tabela,
como os outros): `estornoCred` (flag `ind_gEstornoCred` do `cClassTrib`), `transfCred`, `ajusteCompet`, `credPresZfm` (flags do CST), e `naoGerado` passa a ser só
monofasia/biodiesel (CST 620 por `ind_gIBSCBSMono`; `cClassTrib` com `ind_gMonoPadrao`, `ind_gMonoReten`, `ind_gMonoRet`, `ind_gpBioDiferenca`).
A assinatura de conferência (`linhasNovas`) acrescenta `ibscbs.zfm_tp` só quando preenchido: produto conferido antes continua conferido.

### Dados do item na nota (`ibsItem`)
Mapa por chave de linha, como `est.cfops`/`est.detExport`: `est.ibsItem[chave]` na tela (texto cru); `NotaPedidoCore.montar({ ibsItem })` normaliza com
`NotaIbsItemCore.normalizar` (novo arquivo `js/nota-ibs-item-core.js`):

```
{ estorno: { vIBS, vCBS, dPerda }, transf: { competApur, vIBS, vCBS }, ajuste: { competApur, vIBS, vCBS }, zfm: { competApur, vCredPres } }
```
Tudo texto aparado; lixo (número, array, objeto fora do lugar) vira vazio. Reais com vírgula ou ponto (`1234,56`, `1234.5`, `0`), sem separador de milhar, até 13
inteiros e 2 casas, sem sinal (padrão `TDec1302RTC`, `0|0.dd|[1-9]\d{0,12}(.dd)?`). A conversão para centavos inteiros é por texto (sem ponto flutuante).
`competApur` é `AAAA-MM`, de `2025-01` em diante (`TCompetApur`); `dPerda` é `AAAA-MM-DD` real, de 2000 a 2099 (`TDataRTC`), não posterior à data da nota (o XSD diz "atual ou
retroativa").

### Linha da nota
`linhas[i].ibsItem` = o objeto normalizado, **só quando algum campo está preenchido** (a linha de hoje não ganha chave). `linhas[i].calculo.ibscbs` ganha, só quando o item
tem a flag: `pede` (lista, na ordem `['estorno','transf','ajuste','zfm']`), e os grupos já em centavos: `estorno {vIBS, vCBS, dPerda}`, `transf {competApur, vIBS, vCBS}`,
`ajuste {competApur, vIBS, vCBS}`, `zfm {competApur, tp, vCredPres}` (`tp` do produto). `somas` ganha `vIBSEstCred` e `vCBSEstCred`.

### Tentativa (`ped.nfe_tentativas[]`)
Novo `ibs_item` (cópia profunda de `{ [chaveDaLinha]: normalizado }`, só as chaves com algum campo), como `det_export`. Sem valores = sem o campo.

## Regras e validação

Mensagens em português simples; `<n>` é o número do item (da original, em devolução). Todas em funções puras de `NotaIbsItemCore.validar`, chamadas pelo cálculo do item
(`NfeCalculoCore.calcularIbsCbs`) com `item` e `data` da nota; o código da pendência é `ibs_item` e a mensagem entra na nota **sem** o prefixo `Produto fiscal "<nome>": `
(já traz o número do item). `<grupo>`: `estorno de crédito (gEstornoCred)`, `transferência de crédito (gTransfCred)`, `ajuste de competência (gAjusteCompet)`,
`crédito presumido do IBS na ZFM (gCredPresIBSZFM)`. `<fonte>`: `cClassTrib <cc>` (estorno) ou `CST <cst>` (os outros três).

### Produto fiscal (`ibscbs`)
- CST com `credPresZfm`: `IBS/CBS: informe a classificação do crédito presumido da ZFM (tpCredPresIBSZFM: 0, 1, 2, 3 ou 4).` (vazio) e
  `IBS/CBS: a classificação do crédito presumido da ZFM (tpCredPresIBSZFM) deve ser 0, 1, 2, 3 ou 4.` (fora da enumeração). Sem a flag e com `zfm_tp`:
  `IBS/CBS: o CST <cst> não tem crédito presumido da ZFM; apague a classificação (tpCredPresIBSZFM).`
- Os produtos 800/810/811 e os três de estorno **deixam** de receber `IBS/CBS: o CST <cst> do IBS/CBS ainda não é gerado no XML da NF-e; fale com o contador.` e
  `... o cClassTrib <cc> do IBS/CBS exige um grupo que ainda não é gerado ...`. As duas mensagens continuam para 620 e biodiesel.

### Dados do item (por grupo que o item pede)
- Falta (uma mensagem por campo vazio): `Item <n>: <grupo>, exigido pelo <fonte>: informe <campo>.` Campos: estorno `o valor do IBS estornado (vIBSEstCred)`,
  `o valor da CBS estornada (vCBSEstCred)`; transferência `a competência da apuração (competApur)`, `o valor do IBS a transferir (vIBS)`, `o valor da CBS a transferir (vCBS)`;
  ajuste `a competência da apuração (competApur)`, `o valor do IBS do ajuste (vIBS)`, `o valor da CBS do ajuste (vCBS)`; ZFM `a competência da apuração (competApur)`,
  `o valor do crédito presumido (vCredPresIBSZFM)`. `dPerda` é opcional.
- Valor: `Item <n>: <grupo>: <campo> deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.`
- Competência: `Item <n>: <grupo>: a competência da apuração (competApur) deve ser AAAA-MM, de 2025-01 em diante.`
- `dPerda`: `Item <n>: estorno de crédito (gEstornoCred): a data da perda (dPerda) deve ser uma data AAAA-MM-DD válida, de 2000 a 2099.` e
  `Item <n>: estorno de crédito (gEstornoCred): a data da perda (dPerda) não pode ser posterior à data da nota (<dd/mm/aaaa>).`
- Sobra: `Item <n>: <grupo>: este item não pede este grupo (<fonte>); apague os valores.` (qualquer campo do grupo preenchido num item que a tabela não manda gerar).
  Com a fonte escrita como `CST <cst>, cClassTrib <cc>`.
- Zero é valor válido (`0`, `0,00` saem `0.00`); vazio nunca vira zero.

## Tela (esboço)

**Produtos fiscais** (`js/produtos-fiscais.js`): com o CST pedindo `credPresZfm`, `<details id="pf-det-ibs-zfm">` "Crédito presumido do IBS na ZFM" com a seleção
`pf-ibs-zfm-tp` (opções 0 a 4 com o rótulo oficial do XSD, lido de `NfeGruposXsd.descricoes.tpCredPresIBSZFM`; primeira opção "Escolha…"). A caixa `pf-ibs-nao-gerado`
passa a aparecer só para 620/biodiesel.

**Itens da nota** (`js/nota-pedido.js`): na célula de cada linha, `<details id="np-ibs-<i>"><summary>Reforma (IBS/CBS)</summary>` quando `l.calculo.ibscbs.pede` não é vazio
**ou** a linha tem valores digitados (assim sobra visível e pode ser apagada). Campos por grupo: `np-ibs-<i>-est-vibs|vcbs|dperda`, `np-ibs-<i>-tr-comp|vibs|vcbs`,
`np-ibs-<i>-aj-comp|vibs|vcbs`, `np-ibs-<i>-zfm-comp|v`. A tela só guarda o texto em `est.ibsItem[chave]`; quem normaliza e valida é o núcleo. Os erros seguem em
`#np-erros`; "Enviar NF-e" segue desabilitado enquanto houver erro.

## Emissão

- `det/imposto/IBSCBS`, na ordem do XSD: `CST`, `cClassTrib`, `indDoacao`?, **um de** `gIBSCBS` | `gTransfCred` | `gAjusteCompet`, `gEstornoCred`?, **um de**
  `gCredPresOper` | `gCredPresIBSZFM`. `gEstornoCred`: `vIBSEstCred`, `vCBSEstCred`, `dPerda`?. `gTransfCred` e `gAjusteCompet`: `competApur`, `vIBS`, `vCBS`.
  `gCredPresIBSZFM`: `competApur`, `tpCredPresIBSZFM` (do produto), `vCredPresIBSZFM`.
- `total/IBSCBSTot`: depois de `gCBS`, `gEstornoCred { vIBSEstCred, vCBSEstCred }` com a soma dos itens, **só quando algum item tem estorno** (0,00 também sai
  se o item informou 0).
- `conferirTotais`: `vIBS`/`vCBS` do det passam a somar só dentro de `gIBSCBS` (os blocos `gTransfCred` e `gAjusteCompet` são tirados antes da soma);
  entra a conferência de `vIBSEstCred`/`vCBSEstCred` (det `gEstornoCred` × total).
- Sem esses grupos o XML é **idêntico byte a byte** ao de hoje (teste de regressão).
- Em contingência e em devolução vale o mesmo caminho (os valores vêm da linha, não do tipo da nota).

## Testes

- Núcleo (node:test): `NotaIbsItemCore` (todas as mensagens acima, centavos por texto, limites 13 inteiros / 2 casas, competência, `dPerda`), `ProdutosFiscaisCore`
  (`gruposIbs` com os quatro campos, `naoGerado` só 620/biodiesel, `zfm_tp`, assinatura), `NfeCalculoCore.calcularIbsCbs`/`totais`, `NfeXmlImpostosCore.ibsCbsXml`/`ibsCbsTotXml`,
  `NfeXmlCore.conferirTotais`, `NotaPedidoCore.montar`, `NfeEnvioCore.iniciar`, `tests/tabelas-fiscais-geradores.test.js` (mapa em dia, sem os quatro em `EXCLUIR_RTC`).
- XML validado no XSD oficial (`tests/nfe-xsd-ajuda.js`): um caso para cada `cClassTrib`/CST da tabela que liga um grupo (200054, 410026, 410030, 800001, 800002, 810001, 811001,
  811002, 811003), por varredura da tabela inteira; estorno com e sem `dPerda`; estorno junto com `gIBSCBS` (200054) e com `indDoacao` (410026); dois itens com estorno e o total;
  regressão byte a byte.
- e2e (harness fora do repo, sem rede, SEFAZ falsa): produto fiscal com CST 810 (`zfm_tp`), nota com cada grupo (mensagens exatas, envio e XML capturado), valor sobrando bloqueia.

## Decisões do desenvolvedor (para o contador conferir)

1. Escopo da 3c1: `gEstornoCred` (com o total `IBSCBSTot/gEstornoCred`), `gTransfCred`, `gAjusteCompet` e `gCredPresIBSZFM`. Monofasia e biodiesel (620) ficam "ainda não é gerado" por
   exigirem `comb`; 3c2, 3c3 e 3c4 seguem como pendência. *Conferir com o contador.*
2. Qual grupo vale para o item vem **só das flags oficiais das tabelas do repo**: `ind_gEstornoCred` (do `cClassTrib`), `ind_gTransfCred` (CST 800), `ind_gAjusteCompet`
   (CST 811), `ind_gCredPresIBSZFM` (CST 810). Todos os quatro grupos têm flag; nenhum precisou de escolha do contador. A flag do crédito da ZFM está no CST (o XSD diz `cClassTrib`):
   vale a tabela. *Conferir com o contador* se um `cClassTrib` novo da NT passar a ligar grupo por outra coluna (reimportar a tabela, nada muda no código).
3. Valores são sempre digitados por item, em reais, validados pelos tipos do XSD e guardados em centavos; nenhum é calculado. Exceção de natureza: `tpCredPresIBSZFM` é um código de
   classificação (art. 450 §1º da LC 214/25), definido **uma vez no produto fiscal** (`ibscbs.zfm_tp`). `competApur`, os valores e `dPerda` são da nota. *Conferir com o contador*
   se a classificação da ZFM pode variar por venda do mesmo produto (hoje seria preciso outro produto fiscal).
4. Armazenamento: `est.ibsItem[chave]` → `NotaPedidoCore.montar({ ibsItem })` → `linhas[i].ibsItem` → `ibs_item` na tentativa (como `det_export`).
5. `conferirTotais` soma `vIBS`/`vCBS` só do `gIBSCBS`; os valores de `gTransfCred`/`gAjusteCompet` não entram em nenhum total (o XSD não tem campo). *Conferir com o contador*
   se `IBSCBSTot` deve refletir transferência/ajuste.
6. `dPerda` é opcional e, se digitado, não pode ser posterior à data da nota (documentação do XSD: "atual ou retroativa"). *Conferir com o contador* se é obrigatório no 410030 (perecimento).
7. `tpCredPresIBSZFM` 0 ("sem crédito presumido") aceita valor diferente de zero, e o valor do crédito não é conferido contra a classificação (o percentual é só texto do XSD). *Conferir com o contador.*
8. Item que não pede o grupo mas tem valor digitado dá erro (não é ignorado) e a área fica visível para apagar.
9. Produtos com CST 800/810/811 e os `cClassTrib` de estorno deixam de ser bloqueados na validação do produto e na nota; no Simples/MEI continuam sem IBS/CBS (3c2).
10. Sem esses grupos o XML é idêntico ao de hoje (teste de regressão); o `tomador` e o resto da montagem não mudam.
