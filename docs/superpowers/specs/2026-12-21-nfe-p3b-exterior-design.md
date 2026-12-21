# NF-e completa — Parte 3b: exterior (destinatário estrangeiro e exportação)

Data: 21/12/2026. A parte 3 foi dividida em três PRs: 3a operação da nota (PR #73), **3b exterior** (este) e 3c reforma
tributária. Este PR parte da branch da 3a (empilhado em cima do PR #73). Continua valendo a diretriz do dono: o leiaute
oficial inteiro; o contador configura; o desenvolvedor nunca presume código, alíquota, base nem fórmula; o sistema valida e
diz exatamente o que corrigir; nenhum teste fala com a SEFAZ nem com a rede.

Referências: `2026-12-21-nfe-p3a-operacao-design.md`, `2026-12-20-nfe-completa-p2-produto-fiscal-design.md`.
Em caso de dúvida vale o XSD em `servidor/schemas/nfe/leiauteNFe_v4.00.xsd` (conferido para este desenho: `idDest` l.93,
`dest` l.771-880, `TEndereco` l.7203, `detExport` l.1431, `exporta` l.6524; `TUfEmi` não tem `EX`, `TUf` tem).

## Por que

Hoje o destinatário é sempre brasileiro: o `NotaPedidoCore` exige CPF/CNPJ com dígito verificador, CEP, UF de 27 e IBGE de
7 dígitos; o `dest` do XML sai sempre com `CNPJ` ou `CPF`; `idDest` só vale 1 ou 2; o CFOP 3xxx/7xxx é bloqueado com "ainda não
é gerado pelo sistema" (`js/nota-operacao-core.js`, `validarCfop`); o `exporta` e o `detExport` não existem; o DANFE não
imprime documento nem país de estrangeiro (pendência `pendencias-gerais.md`, "Destinatário estrangeiro (idEstrangeiro) sai
sem documento"). Uma venda a cliente no exterior não pode ser emitida.

## Objetivos

1. **Cliente no exterior** no cadastro de clientes: "País" (tabela oficial `paises`, código Bacen) e "Documento no exterior"
   (`idEstrangeiro`), ambos opcionais.
2. **Destinatário no exterior** na janela "Emitir nota fiscal": modo "Exterior" com os mesmos dados, preenchido do cliente e
   editável na nota. `dest` sai com `idEstrangeiro`, `UF` EX, `cMun` 9999999, `cPais` e `xPais`.
3. **`idDest` 3** derivado só de `NfeCalculoCore.operacao` (via `NotaOperacaoCore.paraCalculo`), a partir da UF "EX" do
   destinatário; CFOP 7xxx na saída e 3xxx na devolução; sem DIFAL.
4. **Tributação da operação com o exterior**: novo bloco opcional de ICMS no produto fiscal ("ICMS para o exterior"), no mesmo
   molde do bloco interestadual; produto sem ele bloqueia a nota de exterior com mensagem exata.
5. **Grupo `exporta`** (UF de saída do País, local de exportação, local de despacho) no bloco "Operação".
6. **`detExport` por item** (até 500, `nDraw` e `exportInd`) numa área expansível da linha do item.
7. **DANFE** imprime `idEstrangeiro`, o país e o `exporta`.
8. Devolução de uma nota de exportação (CFOP 3xxx, `tpNF` 0, `finNFe` 4) lê de volta `idEstrangeiro`, `cPais`, `xPais` e UF EX.

## Não-objetivos (outras partes ou decisão do dono)

- **Importação**: DI/adi, `II`, `nFCI`, CFOP 3xxx com `tpNF` 0 e `finNFe` 1 (nota de entrada emitida pelo importador). Ela não
  tem pedido de venda, e o dono respondeu "não precisa de nota sem pedido por enquanto" (ver "Pergunta ao dono"). A única
  exceção é a devolução da 3a de uma nota de exportação: `tpNF` 0 com CFOP 3xxx, `finNFe` 4.
- Reforma tributária no exterior (grupos de operação do IBS/CBS, imunidade, `cClassTrib` de exportação) → **3c**. Em `idDest` 3 o
  IBS/CBS usa a configuração `ibscbs` do produto, como hoje.
- `ISUF` e `IM` do destinatário: não têm relação com o exterior (SUFRAMA e inscrição municipal); a 3a os prometeu para a 3b, mas
  o escopo da 3b é só exportação e estrangeiro. Ficam como pendência.
- PIS/COFINS/IPI com CST próprio para o exterior: seguem o modelo atual (um só bloco por produto, ver "Tributação").
- `fone` do destinatário (no exterior pode levar código do país), `nFCI`, frete/seguro/pagamento (parte 4), regras cruzadas
  CFOP × CST × finalidade (parte 5).
- NF-e em produção: continua bloqueada (só homologação).

## Anti-objetivos (seria falha mesmo funcionando)

- O sistema escolher sozinho CFOP, CST, país, UF de saída, `nRE` ou qualquer código de exportação. Tudo digitado ou configurado.
- `idDest` escolhido na tela, ou derivado em mais de um lugar.
- Calcular imposto de exportação fora do `NfeCalculoCore` (isenção/imunidade só pelo bloco que o contador configurou).
- A nota sem dados de exterior mudar um byte do XML de hoje.
- Estrangeiro sem país, ou "BRASIL" passando como exterior, ou UF "EX" com endereço de município brasileiro.

## Pergunta ao dono

Importação própria (entrada, CFOP 3xxx, DI e adições, II) é necessária? Ela é uma nota de **entrada** emitida pelo importador,
sem pedido de venda. Como o dono respondeu na 3a "não precisa de nota sem pedido por enquanto", a importação fica **fora da
3b**, registrada como pendência (`pendencias-gerais.md`, "NF-e completa, parte 3b") e como pergunta aberta: se o dono vier a
importar mercadoria, ela depende da nota avulsa (sem pedido) e do módulo DI/II, e precisa das fórmulas do contador (base do
ICMS "por dentro", PIS/COFINS-importação, despesas aduaneiras).

## Modelo de dados

### Cliente (`db.clientes[]`)
Ganha `pais` (código Bacen da tabela `paises`, texto; vazio = Brasil/não informado) e `id_estrangeiro` (texto, vazio ou 5 a 20
caracteres de `!` a `ÿ`, sem espaço). O endereço continua nas partes de hoje (`rua`, `numero`, `complemento`, `bairro`,
`cidade`, `uf`, `cep`); com país preenchido a `cidade` é a cidade estrangeira, e `uf`/`cep` do cadastro não vão para a nota.
Cadastro sem os campos = como hoje. `FiscalCore.dadosNotaDoPedido` põe `pais` e `id_estrangeiro` no `tomador` **só quando o
cliente os tem** (o `tomador` de hoje não muda).

### Operação da nota (`op`) — `NotaOperacaoCore.normalizar`
Ganha dois grupos (sempre objetos de texto; lixo vira vazio):

```
op.exterior = { cPais: '', idEstrangeiro: '' }          // só vale com destinatário UF 'EX'
op.exporta  = { UFSaidaPais: '', xLocExporta: '', xLocDespacho: '' }
```
O modo "exterior" não é guardado: é a UF `EX` do destinatário (`NotaOperacaoCore.UF_EXTERIOR`). O destinatário no exterior tem
`uf: 'EX'`; o `cMun` 9999999 (`MUN_EXTERIOR`) e o CEP vazio são impostos pelo núcleo, nunca lidos da tela. `xPais` é a
descrição da tabela `paises` (nunca digitada).

### Linha da nota
`linhas[i].detExport = [ { nDraw, nRE, chNFe, qExport } ]` (texto; até 500), vindo de `est.detExport[chaveDaLinha]` na tela
(como `est.cfops`). Lista vazia/ausente = nada no XML.

### Produto fiscal
Novo bloco `icms_exterior` (mesma forma de `icms_inter`: `normalizarBloco`), opcional, "usado" quando algum campo está preenchido.
Sem campos de DIFAL (limpos na normalização).

### Tentativa (`ped.nfe_tentativas[]`)
`operacao` (cópia do `op`, que agora inclui `exterior` e `exporta`) como na 3a; novo `det_export` (cópia de `{ [chaveDaLinha]: [...] }`).
Tentativa sem eles = como hoje.

## Regras e validação

Mensagens em português simples; `<n>` é o número do item (da original, em devolução), `<k>` o número do registro de
exportação, 1 em diante. Todas em funções puras de `NotaOperacaoCore` (chamadas pelo `NotaPedidoCore.montar` e pelo
`NfeXmlCore.montar`, como na 3a).

### Destinatário no exterior (`validarExterior`, só quando a UF do destinatário é `EX`)
- `Destinatário no exterior: escolha o país.`
- `Destinatário no exterior: o país <c> não existe na tabela oficial.` /
  `Destinatário no exterior: o país <c> — <descrição> só vale a partir de <dd/mm/aaaa>.` /
  `Destinatário no exterior: o país <c> — <descrição> deixou de valer em <dd/mm/aaaa>.` (vigência na data da nota)
- `Destinatário no exterior: o país não pode ser o Brasil; para destinatário no Brasil desligue "Destinatário no exterior".` (1058)
- `Destinatário no exterior: o documento no exterior (idEstrangeiro) deve ter de 5 a 20 caracteres, sem espaços.` (vazio vale)
- `Destinatário no exterior: não tem inscrição estadual; deixe a IE em branco.`
- `Destinatário no exterior: o indicador da IE é "9 — Não contribuinte".` (substitui as regras do `indIEDest` da 3a)
- Nome, rua, número, bairro e cidade continuam obrigatórios (XSD) com as mesmas mensagens `Destinatário: informe ...`. CPF/CNPJ,
  CEP, UF e IBGE não são pedidos.
- Com UF diferente de `EX` e país ou `idEstrangeiro` preenchidos: `Destinatário: país e documento no exterior só valem com o destinatário no exterior.`

### CFOP com `idDest` 3 (`validarCfop`)
Mesma ordem da 3a (vazio, não existe, vigência), e depois:
- Saída (`tpNF` 1): `Item <n>: operação com o exterior (saída) pede CFOP começando com 7; o CFOP <c> não é de exportação.`
- Entrada (`tpNF` 0, só devolução): `Item <n>: devolução de operação com o exterior pede CFOP começando com 3; o CFOP <c> não é de importação.`
- Com `idDest` 1 ou 2 e CFOP 3xxx ou 7xxx: `Item <n>: o CFOP <c> é de operação com o exterior, mas o destinatário está no Brasil.`
- A mensagem "ainda não é gerado pelo sistema" para 3xxx/7xxx deixa de existir. Sem UF válida (`idDest` vazio) vale só o primeiro
  dígito pelo `tpNF` (saída 5, 6 ou 7; entrada 1, 2 ou 3) e a UF tem a sua mensagem. Com `idDest` vazio a mensagem de dígito errado é
  `Item <n>: nota de saída pede CFOP começando com 5, 6 ou 7.` (saída) ou `Item <n>: nota de entrada pede CFOP começando com 1, 2 ou 3.`
  (entrada); com `idDest` 1 ou 2 continua "5 ou 6" e "1 ou 2" (`NotaOperacaoCore.validarCfop`).

### Operação com `idDest` 3
- `indIEDest` é sempre 9 (`NfeCalculoCore.operacao` devolve 9, sem IE). `indFinal` segue a regra da 3a (0 com `indIEDest` 9 é
  bloqueado); *Conferir com o contador* (pendência).
- Sem DIFAL (`exigeDifal` só com `idDest` 2).
- `tpNF` 0 só em devolução (regra da 3a, inalterada).

### Tributação
- Item de nota com `idDest` 3 sem `icms_exterior` no produto:
  `ICMS: esta é uma operação com o exterior e o produto não tem o bloco "ICMS para o exterior"; configure em Produtos fiscais.`
  (entra como `Produto fiscal "<nome>": ...`, bloqueio da nota).
- O bloco `icms_exterior` é validado como os outros blocos de ICMS (grupo pelo CST/CSOSN, campos obrigatórios do grupo,
  tabelas), sem DIFAL (a normalização limpa os campos de DIFAL do bloco, que nunca os carrega).
- IPI, PIS e COFINS **não têm bloco por operação** no modelo atual (um só `ipi`/`pis`/`cofins` por produto): seguem iguais na
  nota de exterior. O `ipi_na_base` e o `cbenef` vivem dentro do bloco de ICMS, então o do exterior tem os seus.

### `exporta` (`validarExporta`)
- Só em nota de saída com `idDest` 3: `Exportação: o local de exportação só se informa em nota de saída para o exterior.`
- Grupo opcional; se algum campo estiver preenchido: `Exportação: informe a UF de saída do País.` /
  `Exportação: a UF de saída do País deve ser uma das 27 UFs (não vale EX).` / `Exportação: informe o local de exportação (1 a 60 caracteres).`
- `Exportação: o local de despacho pode ter até 60 caracteres.`

### `detExport` (`validarDetExport`)
- `Item <n>: no máximo 500 registros de exportação.`
- `Item <n>, exportação <k>: o ato concessório de drawback (nDraw) pode ter de 1 a 20 caracteres.` (opcional)
- `exportInd` tudo ou nada: `Item <n>, exportação <k>: informe o registro de exportação (nRE), a chave de acesso e a quantidade exportada juntos, ou deixe os três em branco.`
- `Item <n>, exportação <k>: o registro de exportação (nRE) deve ter de 1 a 12 dígitos.`
- `Item <n>, exportação <k>: a chave de acesso deve ter 44 caracteres.` / `... o dígito verificador da chave está errado.` / `... a UF da chave não existe.` /
  `... o mês da chave é inválido.` / `... o modelo da chave é <m>; aqui vale 55.` (`NotaOperacaoCore.chaveValida`)
- `Item <n>, exportação <k>: a quantidade exportada (qExport) deve ser maior que zero, com até 11 inteiros e 4 casas decimais.`

### Cadastro do cliente
`Cliente: o país não pode ser o Brasil; deixe em branco para cliente no Brasil.` / `Cliente: o país <c> não existe na tabela oficial.` /
`Cliente: informe o país para usar o documento no exterior.` /
`Cliente: o documento no exterior deve ter de 5 a 20 caracteres, sem espaços.` (validação pura em `EnderecoCore.validarExterior`).

## Tela (esboço)

**Clientes** (`clientes.html`, `js/app.js` `salvarCliente`/`editarCliente`/`cancelarEdicaoCliente`): depois do CPF, `cli-pais`
(seleção da tabela `paises`, primeira opção "Brasil / não informado") e `cli-id-estrangeiro` ("Documento no exterior").

**Destinatário da nota** (`js/nota-pedido.js`): caixa `np-d-exterior` ("Destinatário no exterior"); ligada, mostra `np-d-pais`
(seleção) e `np-d-idestrangeiro`, esconde documento, IE e CEP, e trava `np-d-uf` em "EX" e `np-d-ibge` em "9999999". Abre ligada
(e preenchida) quando o `tomador` traz `pais` diferente de 1058. Em devolução fica somente leitura como o resto do destinatário.

**Operação**: dentro do bloco, `np-op-exporta` (`np-op-exp-uf`, `np-op-exp-loc`, `np-op-exp-desp`), visível só com `idDest` 3
(lido do `montar`, nunca recalculado na tela) e `tpNF` 1.

**Itens**: em cada linha, `<details id="np-exp-<i>"><summary>Exportação</summary>` com linhas `np-exp-<i>-<k>-ndraw|nre|chnfe|qexport`,
botões `np-exp-<i>-add` ("+ Adicionar exportação") e `np-exp-<i>-<k>-rem`.

**Produtos fiscais** (`js/produtos-fiscais.js`): `<details id="pf-det-exterior">` "ICMS para o exterior (opcional)" depois do
interestadual, com `htmlBloco('exterior', ...)` sem os campos do DIFAL.

Os erros continuam em `#np-erros`; "Enviar NF-e" segue desabilitado enquanto houver erro.

## Emissão e DANFE

- `dest`, na ordem do XSD: `idEstrangeiro` (no lugar de `CNPJ`/`CPF`; sai mesmo vazio, `<idEstrangeiro></idEstrangeiro>`, que o
  XSD aceita), `xNome` (em homologação o texto de hoje), `enderDest` (`xLgr`, `nro`, `xCpl`?, `xBairro`, `cMun` 9999999, `xMun`,
  `UF` EX, **sem** `CEP`, `cPais`, `xPais`), `indIEDest` 9, sem `IE`, `email`.
- `ide/idDest` = 3 (derivado). `exporta` depois de `infAdic` e antes do fechamento de `infNFe`; `detExport` em `prod`, depois de
  `cAtivSN` e antes de `xPed` (que o sistema não emite).
- Sem dados de exterior, o XML é **idêntico byte a byte** ao de hoje (teste de regressão).
- **DANFE**: o documento de estrangeiro sai no campo "CNPJ / CPF" sem máscara; o país no endereço (`... — <xPais>`); o `exporta`
  em "Informações complementares" (`Exportação: UF de saída do País <UF>; local de exportação: <x>; local de despacho: <y>.`). Só
  impressão: o `infCpl` do XML não muda.
- Devolução: `NotaPedidoCore.destinoDe` lê `idEstrangeiro`, `cPais`, `xPais`, UF EX e `cMun` do XML autorizado; `padraoDeOrigem`
  copia `cPais`/`idEstrangeiro` para `op.exterior`.

## Testes

- Núcleo (node:test): `NotaOperacaoCore` (todas as mensagens acima), `NfeCalculoCore.operacao` (idDest 3), `escolherBloco`,
  `ProdutosFiscaisCore` (`icms_exterior`, assinatura só quando preenchido), `NotaPedidoCore.montar`/`destinoDe`, `FiscalCore.dadosNotaDoPedido`,
  `EnderecoCore.validarExterior`, `NfeEnvioCore.iniciar`, `DanfeCore`.
- XML validado no XSD oficial (`tests/nfe-xsd-ajuda.js`): estrangeiro com e sem `idEstrangeiro`, `exporta` completo e só obrigatórios,
  `detExport` só `nDraw`, só `exportInd`, os dois, 500 registros, devolução de exportação; regressão byte a byte sem exterior.
- e2e (harness fora do repo, sem rede, SEFAZ falsa): cadastro do cliente, modo exterior preenchido do cliente, bloqueio sem bloco do
  produto, `exporta`, `detExport`, XML enviado e DANFE, devolução de nota de exportação.

## Decisões do desenvolvedor (para o contador conferir)

1. Escopo da 3b: **exportação e destinatário estrangeiro**. Importação (DI/adi, `II`, CFOP 3xxx com `tpNF` 0 e `finNFe` 1) fica fora: a nota de
   entrada do importador não tem pedido e o dono disse "não precisa de nota sem pedido por enquanto". Exceção: devolução (3a) de nota de
   exportação, `tpNF` 0 com 3xxx e `finNFe` 4. Pendência e pergunta ao dono registradas.
2. Cliente ganha "País" (tabela `paises`) e "Documento no exterior" (`idEstrangeiro`), opcionais. A nota ganha o modo "Exterior" com os mesmos
   campos, preenchido do cliente e editável. No modo: UF "EX", `cMun` "9999999", `xMun` = cidade digitada, CEP vazio, `cPais`/`xPais` da tabela
   (`xPais` = descrição da tabela, nunca digitada). País válido na data da nota e diferente de 1058. `idEstrangeiro` opcional; se preenchido,
   de 5 a 20 caracteres de `!` a `ÿ` (XSD). `xLgr`, `nro`, `xBairro` e `xMun` seguem obrigatórios. `indIEDest` só 9, sem IE.
   *Conferir com o contador*: UF EX, `cMun` 9999999 e `indIEDest` 9.
3. `idDest` 3 só nasce em `NfeCalculoCore.operacao` (via `paraCalculo`), da UF "EX" do destinatário; nunca é escolhido na tela. Com `idDest` 3: CFOP 7
   na saída e 3 na devolução; sem DIFAL. Destinatário no Brasil com CFOP 7xxx (ou 3xxx) dá erro de CFOP, com mensagem nova para o exterior.
4. Tributação: bloco opcional `icms_exterior` no produto fiscal, mesma forma e regras de `icms_inter` (sem DIFAL). Produto sem ele em nota de
   `idDest` 3 bloqueia a nota com mensagem exata. IPI, PIS e COFINS seguem o modelo atual: um só por produto, iguais em qualquer operação (não há
   bloco por operação; se o contador precisar de CST de PIS/COFINS/IPI próprio para exportação, vira trabalho à parte). IBS/CBS em `idDest` 3 usa o
   `ibscbs` do produto, como hoje (a 3c cuida dos grupos próprios do exterior). *Conferir com o contador.*
5. `exporta`: `UFSaidaPais` (27 UFs, `TUfEmi`, sem EX), `xLocExporta`, `xLocDespacho` (opcional); no bloco "Operação", só com `idDest` 3 e `tpNF` 1.
   Opcional; com qualquer campo preenchido, `UFSaidaPais` e `xLocExporta` são obrigatórios. Sai depois de `infAdic`. *Conferir com o contador*
   se é obrigatório para CFOP 7xxx (pendência).
6. `detExport`: até 500 por item, opcional, em qualquer item (exportação indireta ocorre também em 5501/6501), digitado numa área "Exportação" da linha.
   `nDraw` opcional; `exportInd` tudo ou nada: `nRE`, `chNFe` válida (`chaveValida`, modelo 55) e `qExport` maior que zero com 4 casas. O XSD aceita
   `nRE` vazio (`[0-9]{0,12}`); o sistema exige 1 a 12 dígitos quando há `exportInd`, para não emitir elemento vazio. Sai em `prod` depois de
   `cAtivSN` e antes de `xPed`.
7. Armazenamento: `exterior` e `exporta` dentro da operação (`normalizar`); `detExport` por chave de linha como `est.cfops`; tudo gravado na tentativa
   como a 3a grava `operacao` (`operacao` e `det_export`). `destinoDe` lê de volta `idEstrangeiro`, `cPais`, `xPais` e UF EX.
8. DANFE imprime `idEstrangeiro` no campo "CNPJ / CPF", o país no endereço e o `exporta` em "Informações complementares". *Conferir com o contador.*
9. Tabela `paises` carregada na tela da nota (`TabelasFiscaisCore.carregar`) e em clientes (`<script>`). Nenhuma tabela nova.
10. Sem dados de exterior o XML é idêntico ao de hoje (teste de regressão).
11. `indFinal` em `idDest` 3 segue a regra da 3a (0 com `indIEDest` 9 bloqueado); *Conferir com o contador* se exportação a não contribuinte aceita 0.
12. `ISUF`/`IM`, `fone` do exterior e `nFCI` ficam fora (pendências). CFOP × finalidade continua na parte 5.
