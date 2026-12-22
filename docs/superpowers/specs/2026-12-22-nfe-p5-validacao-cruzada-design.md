# NF-e completa — Parte 5: validação cruzada da nota inteira, `vItem` e `vNFTot`

Data: 22/12/2026. Branch `feat/nfe-p5-validacao-cruzada`, empilhada no PR #82 (parte 4b, ainda não mesclado). Continua valendo a diretriz do dono: o leiaute
oficial inteiro (modelo 55); o contador configura; o desenvolvedor nunca presume código, alíquota, base nem fórmula; o sistema valida e diz exatamente o que
corrigir; nenhum teste fala com a SEFAZ nem com a rede; o que não está confirmado vai para a lista NÃO CONFIRMADO e nunca vira bloqueio por palpite.

Fontes: XSD `servidor/schemas/nfe/leiauteNFe_v4.00.xsd` (PL_010i v1.02, vale em caso de dúvida), MOC 7.0 Anexo I, NT 2025.002 v1.61 e NT 2026.008 v1.02
(fórmula vigente do `vItem`). Texto das regras com linha em `recon-p5.md` (rascunho de pesquisa, fora do repositório).

## Por que

| Ponto | Hoje |
|---|---|
| `vItem` (XSD:5468) e `vNFTot` (XSD:5851) | nunca emitidos; deixados para a parte 5 desde a 3c1 porque a fórmula está na NT, não no XSD |
| Totais 564, 537, 601, 610 | valem só "por construção" (o total e o `vNF` saem da mesma função que os itens); nada os confere de fato |
| `conferirTotais` (`nfe-xml-core.js:96-143`) | já confere 531-534, 538, 602/603, 795, 798-800, 859-863, 1073-1177 contra o XML lido |
| Regras cruzadas 254, 255, 321, 864, 794, 316 | 254/255 e 321 só exigem "pelo menos uma" referência (`nota-operacao-core.js:177`), sem o limite de uma e sem a exceção de CFOP; 864, 794 e a chave própria não existem |

## Objetivos

1. Emitir `vItem` por item e `vNFTot` no total **quando o contador ligou a opção `trib.informar_vitem` da empresa, a nota tem `gIBSCBS` e `dhEmi` é anterior a 01/01/2027**, com a fórmula da NT 2026.008 v1.02
   sem os termos de IBS/CBS/IS/monofásico.
2. Conferir os próprios `vItem` e `vNFTot` antes de emitir (1105, 1094); falha é bug do sistema e bloqueia.
3. Conferir explicitamente os totais que hoje valem por construção (564, 537, 601, 610).
4. Aplicar as regras cruzadas com fonte oficial: 255, 864, 794, 316 (chave própria) e 321 com a exceção de CFOP.
5. Mensagem em português que cita a rejeição oficial e diz o que corrigir.
6. Nota **sem `gIBSCBS`**: XML byte a byte igual ao de hoje.

## Não-objetivos

- `vItem`/`vNFTot` com a fórmula de 2027 (ver decisão 1: depende do contador).
- Rejeições 1137 e 1004 (ausência de `vItem`/`vNFTot`): valem na produção só em 26/04/2027 e a nota que emitimos já cumpre por construção (ver decisão 2).
- Troco com `vNFTot` (869), limites por UF (417, 418, 628, 935), 805, 269/678, CFOP × finalidade, CEST × NCM, cBenef por UF, cClassTrib × regime.
- Faturamento direto de veículos novos (`tpOp`=2, VB01-20): o SCTech não gera `veicProd`/`tpOp`.
- ISSQN (`vServ`): o SCTech não o gera.

## Anti-objetivos

- Emitir `vItem`/`vNFTot` de 2027 ou qualquer fórmula com dupla contagem possível.
- Bloquear por regra sem fonte oficial (lista NÃO CONFIRMADO).
- Alterar os quatro testes de regressão protegidos de `tests/nfe-xml-core.test.js` ou qualquer XML de nota sem `gIBSCBS`.
- Mudar `vNF`, as bases ou qualquer alíquota: o `vNF` continua o mesmo de hoje.

## Fórmula e vigência (decisão 1)

Por item (centavos inteiros, sem arredondar a soma):

```
vItem = vProd − vDesc − vICMSDeson (só se indDeduzDeson=1) + vICMSST + vICMSMonoReten + vFCPST
        + vFrete + vSeg + vOutro + vII + vIPI + vIPIDevol
        + vPIS (só PISST com indSomaPISST=1) + vCOFINS (só COFINSST com indSomaCOFINSST=1)
```

É a conta do `vNF` (`nfe-calculo-core.js:829`) por item, nova função `vItem(l)` no núcleo de cálculo. Sem `vIBS`, `vCBS`, `vIS`, `vTotIBSMonoItem`,
`vTotCBSMonoItem`: a NT manda não somá-los "em 2025 e 2026". `vNFTot` = soma exata dos `vItem` (no corte de 2026, portanto, `vNFTot` = `vNF`).

Vigência pelo `dhEmi` como escrito no XML (fuso local −03:00): compara-se o texto da data (`AAAA-MM-DD`) com `2027-01-01`, **sem converter para UTC**.
`2026-12-31T23:59:00-03:00` emite; `2027-01-01T00:00:00-03:00` não emite.

Importação: a NT afasta a regra para item com CFOP iniciado em `3`. Como a fórmula não é definida para esse item, **a nota com qualquer item de importação
não emite `vItem` nem `vNFTot`** (emitir só parte quebraria a soma da 1094).

## Onde vive cada verificação

- **Totais (564, 537, 601, 610, 1105, 1094): dentro de `conferirTotais`** (`nfe-xml-core.js`). Motivo: ele já relê o XML gerado e compara com os itens; as
  novas conferências são do mesmo tipo e reaproveitam o leitor e o formato das mensagens. Custo se errado: `nfe-xml-core.js` cresce; extrair é mecânico.
- **Regras cruzadas da operação (255, 321, 864, 794, 316): novo `js/nfe-validacao-core.js`** (UMD, puro, como `nota-operacao-core`), função
  `validarCruzadas({ finNFe, indPres, refs, cfops, chave })` que devolve a lista de mensagens, chamada em `montar` e acumulada em `erros`. Motivo: são regras
  sobre o estado da nota, não sobre o XML, e o local único evita espalhá-las pelos núcleos de operação. A 316 roda depois de gerada a chave.
- **`vItem(l)`**: `nfe-calculo-core.js`, ao lado de `totais`. Emissão: `nfe-xml-core.js` (item e total).

## Emissão no XML (conferido no XSD)

- `vItem` é filho direto de `det`, **depois de `obsItem`** (e de `infAdProd`, que vem antes) e **antes de `DFeReferenciado`** e `gPagAntecipado`
  (XSD:5468-5469). Formato TDec_1302 (2 casas, aceita `0.00`), ponto decimal.
- `vNFTot` é o **último** filho de `total`, depois de `IBSCBSTot` (XSD:5844-5851). Mesmo formato.
- A ordem exata é confirmada pelo teste de XSD, não de memória.

## Regras e mensagens (texto fixo)

`<i>` é o número do item; `R$ x` e `R$ y` com vírgula.

Totais (conferidos contra o XML lido; em caso de falha a mensagem acrescenta: "Erro interno do sistema; avise o suporte."):
- `Total da nota: o total dos produtos (vProd, R$ x) difere da soma dos itens (R$ y) (rejeição 564).`
- `Total da nota: o total de descontos (vDesc, R$ x) difere da soma dos itens (R$ y) (rejeição 537).`
- `Total da nota: o total do imposto de importação (vII, R$ x) difere da soma dos itens (R$ y) (rejeição 601).`
- `Total da nota: o valor da nota (vNF, R$ x) difere da fórmula oficial (R$ y) (rejeição 610).`
- `Item <i>: o valor total do item (vItem, R$ x) difere da soma dos valores que o compõem (R$ y) (rejeição 1105).`
- `Total da nota: vNFTot (R$ x) difere da soma dos vItem (R$ y) (rejeição 1094).`

Cruzadas (bloqueiam):
- 254 (complementar sem NF referenciada): `Nota complementar (finalidade 2): informe a NF-e referenciada (rejeição 254).`
- 255 (complementar com mais de uma): `Nota complementar (finalidade 2): informe exatamente uma NF-e referenciada (rejeição 255).` Conta `refNFe` e `refNF` (Anexo I: NF-e e NF modelo 1/1A); uma só `refNF` é válida; `refNFe` + `refNF` bloqueia. NÃO CONFIRMADO: `refNF` com modelo 02 (o Anexo I fala de NF modelo 1/1A) dispensa a 254 e a 864, mas não entra na contagem da 255. `refNFeSig` só dispensa a 254 e não entra na contagem da 255 (não consta no Anexo I; NÃO CONFIRMADO, nunca bloqueia).
- 864: conta `refNFe` e `refNF`; `refNFeSig` só dispensa a regra (NÃO CONFIRMADO). 316: só `refNFe`. 321: `refCTe` dispensa a regra, embora fora da lista oficial (NÃO CONFIRMADO).
- 321: `Devolução (finalidade 4): informe a NF-e referenciada; sem ela só são aceitos os CFOP 1.201, 1.202, 1.410, 1.411, 5.921 e 6.921 (rejeição 321).`
- 864: `Presencial fora do estabelecimento (indicador de presença 5): informe a NF-e ou a NF referenciada (rejeição 864).`
- 794: `Nota modelo 55 não aceita o indicador de presença 4 (NFC-e com entrega em domicílio) (rejeição 794).`
- 316: `Documento referenciado: a chave informada é a chave desta própria nota (rejeição 316).`

## NÃO CONFIRMADO (nunca viram bloqueio; vão para as pendências)

- Fórmula do `vItem` de 2027: a NT 2026.008 lista `vProd` "(contém vIBS, vCBS e vIS)" e depois soma `vIBS`, `vCBS`, `vIS` (possível dupla contagem), e o próprio
  texto da NT diz ora que o `vProd` os inclui, ora que os desconsidera.
- Que o corte "2025 e 2026" da NT seja o ano do `dhEmi` (e não o do fato gerador ou da autorização).
- Valor de `vItem`/`vNFTot` em nota com item de importação (hoje: omitidos) e em notas finNFe 5/6 (só IBS/CBS, sem ICMS).
- Troco (869/YA09-10) com `vNFTot`: a redação subtrai `vNFTot` **e** `vNF`. Mantém-se a 869 sobre o `vNF`.
- 321: se a exceção de CFOP vale com **algum** ou com **todos** os itens na lista. Adota-se a leitura permissiva: **algum** item na lista dispensa a
  referência (nunca bloqueia indevidamente).
- 794: a condição vem do Anexo I (4781); a tabela `ind_pres` oferece o 4 porque a NFC-e o usa; a NF-e o bloqueia pela 794 e pelo aviso na Configuração Fiscal (a empresa com `ind_pres` 4 recebe a pendência).
- 269/678 (CNPJ e UF da NF complementar iguais aos da referenciada), 805 e os limites por UF 417/418/628/935 (valor definido pela UF).
- CFOP × finalidade, CEST × NCM, cBenef por UF, cClassTrib × regime: não há fonte oficial legível nos documentos baixados.
- 1137/1004/865/866 com `vNFTot`: vigência futura (29/03/2027 homologação, 26/04/2027 produção).

## Testes

- Núcleo de cálculo (`tests/nfe-calculo-core.test.js`): `vItem(l)` por parcela (desconto, `indDeduzDeson` 0 e 1, ST, FCP ST, frete/seguro/outros, II, IPI,
  IPI devolvido, PISST/COFINSST com e sem `indSoma`); soma dos `vItem` = `vNF` em 2026.
- Validação cruzada (`tests/nfe-validacao-core.test.js`): cada regra e mensagem, com e sem erro, incluindo a exceção de CFOP da 321.
- XML (`tests/nfe-xml-core.test.js`, `tests/nfe-xsd.test.js`): nota com `gIBSCBS` e `dhEmi` de 2026 valida no XSD com `vItem` e `vNFTot` nos lugares
  certos; `dhEmi` 2027 não emite nenhum; mutação do `vNF`/`vProd`/`vDesc`/`vII`/`vItem`/`vNFTot` no XML gerado acusa a mensagem certa (testes de regra
  usam `noXsd`). Regressão byte a byte da nota **sem `gIBSCBS`** por `sha256` fixado (calculado no código atual antes de qualquer alteração); os quatro
  testes protegidos intocados.
- e2e (`tests/e2e/`): já cobertos pelos specs atuais de emissão e de operação; só se ajusta o que a mensagem nova mude. Nada de rede nem SEFAZ.

## Foco da revisão (entradas)

1. `dhEmi` `2026-12-31T23:59:00-03:00` (emite) contra `2027-01-01T00:00:00-03:00` (não emite).
2. Item de importação (CFOP 3xxx) na nota: nada de `vItem`/`vNFTot`, nota válida no XSD.
3. `indDeduzDeson=1` (subtrai) e `=0` (não subtrai) no `vItem`.
4. PISST/COFINSST com `indSomaPISST`/`indSomaCOFINSST` 0 e 1.
5. Nota com frete, desconto, IPI e ST ao mesmo tempo: `vItem` por item e soma = `vNFTot` = `vNF`.
6. Arredondamento com muitos itens (ex.: 50 itens com centavos de resto): soma exata dos `vItem`, nunca arredondar a soma.
7. Nota sem `gIBSCBS`: XML idêntico (sha fixado).
8. 321 com CFOP da lista e sem referência; 254 sem referência e 255 com duas referências; 316 com a chave própria.

## Decisões do desenvolvedor (para o dono e o contador conferirem)

0. **`vItem`/`vNFTot` são opt-in (campo `trib.informar_vitem` da empresa, checkbox `nfe-informar-vitem`; '1' informa, vazio é o padrão e não emite).** Motivo: os campos são opcionais até 2027 e o XML padrão deve continuar byte a byte o de hoje; quem decide é o contador. As conferências de `vItem`/`vNFTot` (Task 7) só valem quando eles foram emitidos.
1. **`vItem`/`vNFTot` emitidos (com a opção ligada), versionados pelo `dhEmi`: antes de 2027 com a fórmula de 2026; de 2027 em diante, não emitidos.** Motivo: o XSD aceita e
   a fórmula de 2026 é explícita na NT; a de 2027 é contraditória (dupla contagem possível) e os campos são opcionais até 26/04/2027. Custo se errado: se o
   contador pedir a fórmula de 2027 antes, a emissão a partir de 01/01/2027 fica sem os campos até a conta ser decidida; se a corte for outro, ajusta-se a
   constante. **Pendência datada: decidir até 29/03/2027 (homologação) / 26/04/2027 (produção).**
2. **O sistema confere o próprio `vItem` e `vNFTot` (1105 e 1094) e trata diferença como bug.** Motivo: protege mudanças futuras. 1137 e 1004 valem por
   construção (tem `gIBSCBS`, tem `vItem`; tem `IBSCBSTot`, tem `vNFTot`). Custo se errado: bloqueia nota válida por erro de conferência; a mensagem manda
   avisar o suporte.
3. **Conferência explícita de 564, 537, 601, 610**, na mesma linguagem e citando o código. Motivo: hoje só valem por construção e uma mudança futura
   quebraria em silêncio. Custo se errado: nenhum efeito em notas corretas.
4. **Cruzadas com fonte oficial enforçadas: 254, 255, 864, 794, 316 e a exceção de CFOP da 321.** Motivo: texto e condição no Anexo I. Custo se errado: bloqueia
   nota que a SEFAZ aceitaria (a 321 usa a leitura permissiva por isso).
5. **CFOP × finalidade, CEST × NCM, cBenef por UF, cClassTrib × regime, limites por UF (417/418/628/935) e 805 não são enforçados.** Motivo: sem fonte
   oficial ou dependem de tabela da UF. Custo se errado: a rejeição só aparece na SEFAZ, não antes.
6. **Troco 869 continua sobre o `vNF`.** Motivo: a redação com `vNFTot` subtrai os dois e é ambígua. Custo se errado: troco divergente só quando houver
   `vNFTot` diferente do `vNF` (a partir de 2027, e hoje não emitimos nesse período).

## Pendências a registrar

- Contador, **até 29/03/2027 (homologação) / 26/04/2027 (produção)**: fórmula do `vItem`/`vNFTot` de 2027 (possível dupla contagem de `vIBS`/`vCBS`/`vIS`); corte
  pelo `dhEmi`; nota com importação; finNFe 5/6. Enquanto isso, nada é emitido a partir de 01/01/2027.
- Itens da lista NÃO CONFIRMADO acima (869 com `vNFTot`, 321 algum/todos, 269/678, 805, limites por UF).
- CFOP × finalidade, CEST × NCM, cBenef por UF, cClassTrib × regime: aguardam fonte oficial ou configuração do contador.
- Retirar de `pendencias-gerais.md` as linhas de `vItem`/`vNFTot` (`:214`, `:233`, `:300`, `:311`, `:318`) ao final; atualizar `FUNCIONALIDADES_SCTECH.txt` e o cache-bust.
