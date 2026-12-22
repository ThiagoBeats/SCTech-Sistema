# NF-e completa — Parte 3c3: nota de crédito e nota de débito (finNFe 5 e 6), tipo da nota, item referenciado e pagamento antecipado

Data: 22/12/2026. Continua a 3c (3c1 itens, 3c2a emitente/operação, 3c2b grupos opcionais do item). Este PR parte da branch da 3c2b
(`feat/nfe-p3c3-finalidades`, empilhada no #77, que está em cima do #76 e do #75). Continua valendo a diretriz do dono: o leiaute oficial inteiro; o contador
configura; o desenvolvedor nunca presume código, alíquota, base nem fórmula; o sistema valida e diz exatamente o que corrigir; nenhum teste fala com a SEFAZ nem
com a rede. O dono disse que **não precisa de nota sem pedido por enquanto**: tudo aqui fica pendurado numa NF-e de venda autorizada, como a devolução, a
complementar e o ajuste.

Referências: `2026-12-21-nfe-p3a-operacao-design.md` (finalidades 2, 3, 4, NFref, ações na nota autorizada), `2026-12-22-nfe-p3c2b-reforma-grupos-design.md`.
Em caso de dúvida vale o XSD em `servidor/schemas/nfe/leiauteNFe_v4.00.xsd`.

## Por que

| Ponto (XSD) | Onde | Hoje |
|---|---|---|
| `finNFe` 5 (nota de crédito) e 6 (nota de débito) | `ide` | a tabela `fin_nfe` já tem os dois, mas `FINALIDADES_GERADAS = ['1','2','3','4']` e `pendenciaFinalidade` bloqueia |
| `tpNFDebito` (01 a 09) e `tpNFCredito` (01 a 06), opcionais | `ide`, logo depois de `finNFe` | nunca gerados; sem tabela |
| `DFeReferenciado` (0 a 99): `chaveAcesso`, `nItem`?, `indRefPerda`? (1, 2, 3) | `det`, depois de `vItem` | nunca gerado |
| `gPagAntecipado` do `ide`: `refNFe` (1 a 99) | último filho do `ide` | nunca gerado |
| `gPagAntecipado` do item: `gRefNFe/refNFe` (1 a 99) | último filho do `det` | nunca gerado |

O XSD não diz quando `tpNFCredito`/`tpNFDebito` são obrigatórios nem se `DFeReferenciado` é exigido em 5/6; isso é regra da NT (não está no repo). O texto de cada
valor dos tipos está na documentação do XSD (verbatim no recon) e vira tabela gerada.

## Objetivos

1. Na NF-e de venda autorizada, duas ações novas: **"Emitir nota de crédito"** e **"Emitir nota de débito"**, no mesmo caminho da complementar e do ajuste
   (valor por item, `NFref` com a chave da original, destinatário e itens lidos do XML original, escopo `'<fin>:<chave>'`).
2. Nessas notas, o **tipo** (`tpNFCredito` na 5, `tpNFDebito` na 6) é obrigatório e escolhido pelo usuário (seletor com o texto oficial; nada pré-escolhido).
3. Uma opção da nota, desmarcada: **"Referenciar cada item ao item da nota original (DFeReferenciado)"**. Marcada, cada item sai com a chave da original e o
   `nItem` do item original; o `indRefPerda` é opcional por item (seletor com o texto oficial).
4. **Pagamento antecipado**: em qualquer nota, uma lista opcional de chaves de NF-e de antecipação de pagamento (`gPagAntecipado` do `ide`) e, por item, outra lista
   opcional (`gPagAntecipado/gRefNFe` do `det`). Chaves validadas como as do `NFref` (tamanho, UF, mês, DV, modelo 55).
5. Mensagens claras; tudo no XML na ordem do XSD, validado no XSD.
6. Sem nada disso, o XML de venda, devolução, complementar e ajuste é **idêntico** ao de hoje.

## Não-objetivos

- Nota de crédito/débito sem pedido ou sem NF-e de venda autorizada (o dono não precisa agora); tipos emitidos **pelo destinatário** (débito 09) continuam
  selecionáveis porque o XSD os lista, mas o sistema não tem fluxo de nota de entrada própria: a decisão de usar é do contador.
- Calcular qualquer valor: os impostos da nota de crédito/débito seguem o cálculo de hoje sobre o valor digitado por item (como na complementar/ajuste).
- Decidir CFOP, CST, `cClassTrib` ou `tpNF` para crédito/débito: a operação é a de hoje (o usuário/contador escolhe).
- 3c4 (IS, `gTribSN`, `vNFTot`, DANFE com IBS/CBS), monofasia, 3c2c (compra governamental).

## Anti-objetivos

- Pré-escolher o tipo da nota, ligar `DFeReferenciado` sozinho, ou inferir `indRefPerda`.
- Mudar o XML de quem não usa nada disto.
- Contar nota de crédito ou de débito no "Total das autorizadas" do pedido como se fosse venda.

## Modelo de dados

- `op.tpNFCredito`, `op.tpNFDebito`: texto (`''` = vazio), códigos de 2 dígitos da tabela gerada.
- `op.refItens`: `'1'` (opção marcada) ou `''`.
- `op.pagAntecipado`: lista de chaves (texto aparado; lista vazia = nada). Máximo 99.
- Por item (linhas da nota de crédito/débito, mesmo mapa de chave de linha já usado em `ibsItem`/`detExport`): `refItem[chave] = { indRefPerda }` e
  `pagAntecipadoItem[chave] = [chaves]` (máx. 99).
- Tabelas geradas do XSD por `tools/tabelas-fiscais/gerar-xsd.js` (como `fin_nfe`): `tp_nf_credito` (TTpNFCredito) e `tp_nf_debito` (TTpNFDebito), com o
  texto de cada valor tirado da documentação do XSD; `ind_ref_perda` (enum de `indRefPerda`, com o texto). Só mudam pelo gerador.
- Tentativa (`NfeEnvioCore.iniciar`): guarda os campos novos normalizados (só os não vazios, como `det_export`/`ibs_item`).

## Regras e validação

**Operação (`NotaOperacaoCore`)**
1. `FINALIDADES_GERADAS` passa a `['1','2','3','4','5','6']`; `pendenciaFinalidade` deixa de bloquear 5 e 6.
2. Finalidade 5 ou 6 exige `NFref` (como 2, 3 e 4) e só nasce de uma NF-e de venda autorizada (as ações novas).
3. Finalidade 5: `tpNFCredito` obrigatório, da tabela; `tpNFDebito` proibido. Finalidade 6: o inverso. Outras finalidades: os dois proibidos.
   Mensagens: `Operação: informe o tipo da nota de crédito (tpNFCredito).` / `Operação: informe o tipo da nota de débito (tpNFDebito).` /
   `Operação: o tipo <código> não existe na tabela oficial de <crédito|débito>.` / `Operação: o tipo da nota de crédito (tpNFCredito) só vale na finalidade 5.` /
   `Operação: o tipo da nota de débito (tpNFDebito) só vale na finalidade 6.`
4. `refItens` só vale nas finalidades 5 e 6 (`Operação: referenciar os itens da nota original (DFeReferenciado) só vale na nota de crédito ou de débito.`).
5. `pagAntecipado`: cada chave válida (mesmos motivos e textos do `NFref`, com o prefixo `Pagamento antecipado:`), sem repetidas, no máximo 99.
6. `contaNoTotal` é falso para finalidade 5 e 6 (não somam no total das autorizadas); `ehVenda` não muda.

**Mensagens (texto fixo)**
- `Operação: para referenciar os itens é preciso a NF-e original; use "Emitir nota de crédito" ou "Emitir nota de débito" na NF-e de venda autorizada.` (`refItens` sem `op.origem.chave`)
- `Pagamento antecipado: chave <i>: <motivo>` (o motivo é o do `NFref`), `Pagamento antecipado: a chave <i> já foi informada acima.` e `Pagamento antecipado: no máximo 99 chaves.` (mais de 99: só esta)
- `Item <n>: o indicador do tributo a estornar (indRefPerda) deve ser 1, 2 ou 3.` (valor fora da tabela `ind_ref_perda`; a lista vem da tabela)
- `Item <n>: pagamento antecipado: chave <i>: <motivo>`, `Item <n>: pagamento antecipado: a chave <i> já foi informada acima.` e `Item <n>: pagamento antecipado: no máximo 99 chaves.` (mesmos textos do pagamento antecipado da nota, com este prefixo)
- `Configuração da NF-e: a finalidade padrão da empresa só pode ser 1 – NF-e normal. Nota de crédito e nota de débito são escolhidas em cada nota.` (finalidade padrão da empresa 5 ou 6)

**Itens**
7. `indRefPerda` só com `refItens` marcado e só valores da tabela (`Item <n>: o indicador do tributo a estornar (indRefPerda) só vale com os itens referenciados.`).
8. `pagAntecipadoItem`: mesmas regras de chave do item 5, prefixo `Item <n>: pagamento antecipado:`.

## Emissão

- `ide`: `finNFe`, `tpNFDebito`?, `tpNFCredito`?, `indFinal`, ...; `gPagAntecipado` (`refNFe` repetido) depois do `NFref` (e do futuro `gCompraGov`), último do `ide`.
- `det`: `prod`, `imposto`, `impostoDevol`?, `infAdProd`?, `DFeReferenciado`? (com `refItens`: `chaveAcesso` = chave da original, `nItem` = número do item na
  original, `indRefPerda`? se digitado), `gPagAntecipado`? (`gRefNFe/refNFe` por chave). `obsItem`/`vItem` não são gerados hoje e não mudam.
- O `nItem` da original vem do mapeamento linha → item original que a devolução/complementar já usam (`itens_ref`).
- `nota-pedido-core.devolucao`: nome `Nota de crédito`/`Nota de débito` para 5/6 (hoje cairia em "Ajuste"); ramo de valor por item como 2/3.

## Tela (esboço)

```
NF-e de venda autorizada  →  [Emitir devolução] [Emitir complementar] [Emitir ajuste] [Emitir nota de crédito] [Emitir nota de débito]

Operação (nota de crédito)
  Finalidade: 5 — Nota de crédito (travada)
  Tipo da nota de crédito (tpNFCredito) [Escolha… ▾ 01=Multa e juros | 02=… | … ]
  [ ] Referenciar cada item ao item da nota original (DFeReferenciado)
  ▸ Pagamento antecipado (opcional): chaves das NF-e de antecipação  [+ chave]
Itens: valor por item (como complementar/ajuste); com a opção marcada, por item: "Tributo a estornar (indRefPerda)" [Não informar ▾ 1 | 2 | 3]
       ▸ Pagamento antecipado do item (opcional) [+ chave]
```

O bloco "Pagamento antecipado" (do `ide`) aparece recolhido em toda nota (venda inclusive); o do item também, aberto só com dado.

## Testes

- `node --test`: gerador (tabelas novas em dia, textos do XSD); normalização e validação (cada mensagem); XML de crédito e débito (com e sem `DFeReferenciado`,
  com `indRefPerda`, com `gPagAntecipado` no `ide` e no item), cada um no XSD; regressão (os testes `regressão ...` existentes não são editados) e venda com
  `gPagAntecipado`; `contaNoTotal`.
- e2e: emitir nota de crédito e de débito a partir de uma venda autorizada na SEFAZ falsa (XML capturado, XSD, tentativa); tipo obrigatório; chave inválida no
  pagamento antecipado.

## Decisões do desenvolvedor (para o contador conferir)

1. **Crédito/débito ficam pendurados numa NF-e de venda autorizada** (como complementar/ajuste), com valor por item e impostos pelo cálculo de hoje. *Conferir* se a nota
   de crédito/débito deve levar ICMS/IPI/PIS/COFINS ou só IBS/CBS, e com que CFOP/CST/`cClassTrib`.
2. **O tipo (`tpNFCredito`/`tpNFDebito`) é obrigatório** na finalidade 5/6 e proibido fora dela (o XSD só diz que é opcional; a obrigatoriedade é a leitura óbvia do nome). *Conferir.*
3. **`DFeReferenciado` é opcional e desmarcado**; marcado, usa a chave e o `nItem` reais da nota original. *Conferir* se a NT o exige em 5/6.
4. **`tpNF` segue a regra de hoje** (`1` por padrão, editável como no ajuste). *Conferir* se crédito/débito pedem `tpNF` específico.
5. **Crédito e débito não entram no "Total das autorizadas"** do pedido.
6. **Pagamento antecipado** é lista de chaves digitadas, em qualquer finalidade, validadas como as do `NFref`; o sistema não procura nem liga notas de antecipação sozinho.
7. Os tipos e o `indRefPerda` vêm do XSD por tabela gerada; nada escrito à mão.

## Perguntas abertas

1. (contador) Quais tipos de crédito/débito um cortineiro usa de fato (ex.: crédito 04 "Redução de valores ou quantidades", débito 04 "Multa e juros")?
2. (contador) A nota de crédito/débito leva ICMS/IPI/PIS/COFINS, só IBS/CBS, ou depende do tipo? Qual CFOP/CST/`cClassTrib`? Qual `tpNF`?
3. (contador) `DFeReferenciado` é obrigatório nessas notas? Quando usar `indRefPerda`?
4. (contador) Pagamento antecipado: o cortineiro recebe sinal (entrada) e precisa emitir NF-e de antecipação? Se sim, essa nota (débito 06?) entra numa parte futura.
5. (dono) Os clientes dão desconto ou abatimento depois da venda (o caso típico da nota de crédito 04)?
