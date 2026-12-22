# NF-e completa — Parte 3c2b: grupos opcionais da reforma no item (devolução de tributo, redução de base, bem móvel usado, transição 408, ZFM/ALC da CBS)

Data: 22/12/2026. Continua a 3c2 (a 3c2a, PR #76, ficou com emitente e operação). Este PR parte da branch da 3c2a (`feat/nfe-p3c2b-reforma-grupos`, empilhada no
#76, que está em cima do #75). Continua valendo a diretriz do dono: o leiaute oficial inteiro; o contador configura; o desenvolvedor nunca presume código, alíquota,
base nem fórmula; o sistema valida e diz exatamente o que corrigir; nenhum teste fala com a SEFAZ nem com a rede.

Referências: `2026-12-22-nfe-p3c2a-reforma-nota-design.md`, `2026-12-22-nfe-p3c1-reforma-itens-design.md` (valores da reforma por item, `NotaIbsItemCore`).
Em caso de dúvida vale o XSD em `servidor/schemas/nfe/` (`leiauteNFe_v4.00.xsd` e `DFeTiposBasicos_v1.00.xsd`).

## Por que

Cinco pontos opcionais do grupo `IBSCBS` do item ainda não existem; o gerador do mapa os exclui (`EXCLUIR_RTC`) e o total `vDevTrib` sai sempre 0:

| Ponto (XSD) | Onde | Conteúdo |
|---|---|---|
| `gDevTrib` | `gIBSCBS/gIBSUF`, `gIBSMun` e `gCBS`, logo depois de `gDif` | `pDevTrib` (opcional, % até 4 casas) e `vDevTrib` (obrigatório no grupo, R$). "Valor do tributo devolvido (cashback)", LC 214 art. 118 |
| `vDevTrib` do total | `IBSCBSTot/gIBS/gIBSUF`, `gIBSMun` e `gCBS` | obrigatório; hoje `0` fixo |
| `gRedBC` | `gIBSCBS`, logo depois de `vBC` | `vRedBCIBS` e `vRedBCCBS`, ambos opcionais (R$). Doc: só com `indBemMovelUsado` 2 ou 3 (arts. 406 e 407) |
| `indBemMovelUsado` | `det/prod`, entre `indTot` e `cAtivSN` | enum 1, 2, 3 (texto oficial de cada valor no XSD) |
| `indTransicao408` | `gCBS`, logo depois de `pCBS` | só o valor `1` (art. 408, fornecimento tributado pelo PIS e COFINS) |
| `gALCZFMCBS` | `gCBS`, depois de `gRed` e antes de `vCBS` | `tpALCZFMCBS` (1 ou 2, sem texto por valor no XSD), `nProcSuframa` (opcional, 8 a 12 caracteres), `pAliqEfetRegCBS` (%), `vTribRegCBS` (R$) |

Nenhuma tabela oficial importada (cClassTrib, CST) tem marcador que diga quando esses grupos valem (`ind_RedutorBC` do CST 222 existe, mas nenhuma fonte o liga ao `gRedBC`).
Por isso, como nos valores por item da 3c1, **quem decide é quem preenche** (o contador orienta) e o sistema só confere o que o XSD diz.

## Objetivos

1. Na área "Reforma (IBS/CBS)" de cada item, um bloco recolhido "Outros grupos da reforma (opcional)" com os campos acima. Nada aparece preenchido.
2. O que for digitado sai no XML na ordem do XSD, validado no XSD; o `vDevTrib` do total passa a ser a soma dos itens, por escopo (UF, município, CBS).
3. `conferirTotais` confere o `vDevTrib` item × total por escopo.
4. Mensagens claras com o número do item, como na 3c1.
5. Sem nada digitado, o XML é **idêntico** ao de hoje.

## Não-objetivos

- **Compra governamental (`gCompraGov` no `ide` e `gTribCompraGov` no item)**: vai para uma parte própria, **3c2c**, depois da resposta do dono (pergunta 7 da 3c2a) e do
  contador. O `pRedutor` é um "percentual de redução de alíquota" e o `gTribCompraGov` traz "o valor que seria devido sem o art. 473": gerar isso sem saber como a redução
  entra nos valores do `gIBSUF`/`gIBSMun`/`gCBS` seria presumir fórmula. `gTribCompraGov` continua em `EXCLUIR_RTC`.
- Calcular qualquer um destes valores (nem `vDevTrib` a partir de `pDevTrib`, nem `vBC` reduzido a partir de `gRedBC`, nem `vTribRegCBS` a partir de `pAliqEfetRegCBS`).
  Os valores do `gIBSUF`/`gIBSMun`/`gCBS` (alíquota, valor) continuam vindo do cálculo de hoje, sem mudança.
- 3c3 (finalidades 5/6, `gPagAntecipado`), 3c4 (IS, `gTribSN`, `vNFTot`, DANFE com IBS/CBS), monofasia.

## Anti-objetivos

- Preencher, sugerir ou inferir qualquer um dos campos (nem por CST, cClassTrib, UF, CFOP, município da empresa ou do destinatário).
- Mudar o XML de quem não digitou nada.
- Confundir "devolução de tributo" (cashback, `gDevTrib`) com a nota de devolução de mercadoria (finalidade 4): o rótulo da tela diz isso.

## Modelo de dados

`ibsItem[chave]` (o mesmo objeto da 3c1, texto cru, normalizado por `NotaIbsItemCore.normalizar`) ganha grupos novos. Cada valor é texto aparado; vazio é `''`; nada vira 0.

| Grupo (chave) | Campos | Formato aceito |
|---|---|---|
| `devUF`, `devMun`, `devCBS` | `pDevTrib`, `vDevTrib` | `pDevTrib`: percentual (abaixo); `vDevTrib`: dinheiro como na 3c1 (centavos por texto) |
| `redBC` | `vRedBCIBS`, `vRedBCCBS` | dinheiro |
| `zfmCBS` | `tpALCZFMCBS`, `nProcSuframa`, `pAliqEfetRegCBS`, `vTribRegCBS` | enum do XSD; 8 a 12 caracteres (`TStringRTC`); percentual; dinheiro |
| `bemUsado` | `indBemMovelUsado` | enum do XSD (1, 2, 3) |
| `transicao` | `indTransicao408` | `'1'` ou `''` (caixa de marcar) |

**Percentual** (`TDec_0302_04RTC`): até 3 dígitos inteiros e até 4 decimais, vírgula ou ponto. Fora disso é erro (`1000`, `1,23456`, letras). A forma canônica
(validação e comparação, sem conta em ponto flutuante) é: inteiro sem zero à esquerda; com decimais, ponto, no mínimo 2 casas e sem zeros finais além delas
(`7,5` → `7.50`; `007` → `7`; `1,2300` → `1.23`; `0,1234` → `0.1234`). No XML o percentual sai pelo `formatar` do mapa, como os outros percentuais do IBS/CBS (4 casas, válido no XSD).

Os enums (`tpALCZFMCBS`, `indBemMovelUsado`, `indTransicao408`) vêm do mapa gerado do XSD (`js/nfe-grupos-xsd.js`, como o `tpRegimeIBSCBS` na 3c2a); o texto
de cada opção do `indBemMovelUsado` é o da documentação do XSD (o gerador passa a extraí-lo). Para `tpALCZFMCBS` o XSD não traz texto por valor: a tela mostra só
`1` e `2` e o texto do elemento ("Tipo de aplicação da alíquota zero da CBS").

## Regras e validação (`NotaIbsItemCore.validar`, mesmas mensagens com `Item <n>: `)

1. **Onde vale**: os grupos novos só valem em item que gera o ramo `gIBSCBS` (empresa com `geraIbsCbs`, item não monofásico/não gerado, sem `gTransfCred`/`gAjusteCompet`,
   que no XSD substituem o `gIBSCBS`). Fora disso, grupo preenchido é erro: `Item <n>: este item não gera o grupo gIBSCBS do IBS/CBS; apague <nome do grupo>.`
   `indBemMovelUsado` é do `prod` e vale em qualquer item.
2. **`gDevTrib`** (cada escopo): `pDevTrib` sem `vDevTrib` é erro (`vDevTrib` é obrigatório no grupo). Nenhuma conta entre os dois.
3. **`gRedBC`**: pelo menos um dos dois valores; só com `indBemMovelUsado` 2 ou 3 (texto do XSD); senão: `Item <n>: a redução da base (gRedBC) só vale com o indicador de bem móvel usado 2 ou 3.`
4. **`gALCZFMCBS`**: `tpALCZFMCBS`, `pAliqEfetRegCBS` e `vTribRegCBS` obrigatórios no grupo; `nProcSuframa` opcional (8 a 12 caracteres, sem espaço nas pontas).
5. **`indTransicao408`**: só `1`.
6. Formatos: dinheiro como a 3c1; percentual como acima; enum fora da lista é erro com a lista oficial.

Mensagens (texto fixo; todas com o prefixo `Item <n>: `):

- Item sem `gIBSCBS` com grupo preenchido: `este item não gera o grupo gIBSCBS do IBS/CBS; apague <nome do grupo>.` com `a devolução de tributo do IBS estadual (gDevTrib)`, `... do IBS municipal (gDevTrib)`, `... da CBS (gDevTrib)`, `a redução da base (gRedBC)`, `o art. 408 (indTransicao408)` ou `a ZFM/ALC da CBS (gALCZFMCBS)`.
- `a redução da base (gRedBC) só vale com o indicador de bem móvel usado 2 ou 3.`
- `<devolução de tributo do IBS estadual | do IBS municipal | da CBS> (gDevTrib): informe o valor devolvido (vDevTrib).`
- `a ZFM/ALC da CBS (gALCZFMCBS): informe <o tipo (tpALCZFMCBS) | a alíquota efetiva sem a redução (pAliqEfetRegCBS) | o valor sem a redução (vTribRegCBS)>.`
- `a ZFM/ALC da CBS (gALCZFMCBS): o tipo (tpALCZFMCBS) deve ser 1 ou 2.` e `... o número do processo na Suframa (nProcSuframa) deve ter de 8 a 12 caracteres, sem espaço no começo nem no fim.`
- `o art. 408 (indTransicao408) só aceita o valor 1.`
- `o indicador de bem móvel usado (indBemMovelUsado) deve ser 1, 2 ou 3.` (as listas vêm do enum do XSD).
- Formatos: `<nome do grupo>: <rótulo> deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.` e `<nome do grupo>: <rótulo> deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).` Rótulos: `o percentual devolvido (pDevTrib)`, `o valor devolvido (vDevTrib)`, `o valor da redução da base do IBS (vRedBCIBS)`, `o valor da redução da base da CBS (vRedBCCBS)`, `a alíquota efetiva sem a redução (pAliqEfetRegCBS)`, `o valor sem a redução (vTribRegCBS)`.

## Emissão

- `NfeXmlImpostosCore.ibsCbsXml`: o helper `trib` (UF/Mun/CBS) ganha `gDevTrib`; o `gCBS` ganha `indTransicao408` e `gALCZFMCBS`; o `gIBSCBS` ganha `gRedBC`. A ordem vem da árvore
  gerada (`arvoreXml`), não do código.
- `prodXml`: `indBemMovelUsado` entre `indTot` e `cAtivSN`.
- `ibsCbsTotXml`: `vDevTrib` de cada escopo = soma dos `vDevTrib` digitados (centavos), `0` quando não há nenhum (a saída de hoje não muda).
- `conferirTotais`: confere `vDevTrib` por escopo (o `<gIBSUF>`, `<gIBSMun>` e `<gCBS>` do item contra os do total), sem misturar os três.
- `tools/tabelas-fiscais/gerar-grupos.js`: sai de `EXCLUIR_RTC` `gRedBC`, `gDevTrib`, `indTransicao408` e `gALCZFMCBS` (fica `gTribCompraGov`); o gerador passa a exportar
  os enums `tpALCZFMCBS`, `indBemMovelUsado` (com as descrições) e `indTransicao408`. `js/nfe-grupos-xsd.js` só muda pelo gerador.
- Envio/tentativa: `ibs_item` já guarda o objeto normalizado; os grupos novos entram sem mudança de formato.

## Tela (esboço)

```
Reforma (IBS/CBS)                       [área da 3c1, por item]
  ...grupos da 3c1 pedidos pelo item...
  ▸ Outros grupos da reforma (opcional)   [recolhido; aberto se houver dado]
      Devolução de tributo (cashback, LC 214 art. 118) — não é a nota de devolução
        IBS estadual: % (pDevTrib) [   ]  valor (vDevTrib) [   ]
        IBS municipal: ...               CBS: ...
      Bem móvel usado (indBemMovelUsado) [Não informar ▾ | 1 — ... | 2 — ... | 3 — ...]
      Redução da base (gRedBC): IBS (vRedBCIBS) [   ]  CBS (vRedBCCBS) [   ]
      CBS: fornecimento do art. 408 (indTransicao408) [ ]
      ZFM/ALC — CBS alíquota zero (gALCZFMCBS): tipo [ ▾ 1 | 2 ]  processo Suframa [   ]
        alíquota efetiva sem a redução (pAliqEfetRegCBS) [   ]  valor (vTribRegCBS) [   ]
```

O bloco aparece em todo item com produto (o núcleo diz se o item gera `gIBSCBS`; fora disso os campos ficam e o erro aparece se tiver valor). Ids com prefixo
`np-ibs-<i>-` como na 3c1; a tela só guarda texto.

## Testes

- `node --test`: normalização e validação de cada grupo (vazios, formatos, percentual canônico, enum, dependências); XML de cada grupo na posição certa,
  validado no XSD (`tests/nfe-xsd-ajuda.js`); totais por escopo; conferirTotais acusando diferença de um escopo; regressão (os testes `regressão: ...` e
  `regressão 3c1: ...` não são editados); gerador (arquivo em dia, enums).
- e2e: digitar os grupos num item, enviar à SEFAZ falsa e conferir o XML capturado (validado no XSD) e a tentativa; erro com item que não gera `gIBSCBS`.

## Decisões do desenvolvedor (para o contador conferir)

1. **Compra governamental fica para a 3c2c** (ver Não-objetivos), à espera da resposta do dono e da regra do `pRedutor` pelo contador.
2. **Nenhum destes grupos é escolhido pelo sistema**: não há marcador oficial nas tabelas; é o usuário quem preenche, orientado pelo contador. *Conferir* se o `ind_RedutorBC`
   do CST 222 deve obrigar o `gRedBC`.
3. **Nada é calculado**: `vDevTrib`, `vRedBC*` e `vTribRegCBS` são digitados; os valores do `gIBSUF`/`gIBSMun`/`gCBS` e o `vBC` continuam os do cálculo de hoje. *Conferir* se a
   devolução de tributo ou a redução de base devem mudar `vBC`/`vIBS`/`vCBS` (hoje não mudam).
4. **`gRedBC` só com `indBemMovelUsado` 2 ou 3**, como diz a documentação do XSD.
5. **Os grupos novos só valem no ramo `gIBSCBS`** (o XSD os põe dentro dele).
6. O `vDevTrib` do total é a soma dos itens por escopo; sem nenhum, continua `0`.

## Perguntas abertas (só o contador ou o dono respondem)

1. (contador) Quando a devolução de tributo (cashback) se aplica a um cortineiro, e ela muda o valor do IBS/CBS do item ou só informa?
2. (contador) Redução da base de bem móvel usado: o `vBC` do item já deve vir reduzido? Quem calcula `vRedBCIBS`/`vRedBCCBS`?
3. (contador) Art. 408: em que caso o fornecimento do cortineiro se enquadra?
4. (contador/dono) ZFM/ALC: algum cliente vende com fornecedor e destinatário nessas áreas? Qual `tpALCZFMCBS` vale para qual situação (o XSD não diz o que é 1 e 2)?
5. (dono, já feita na 3c2a) Compra governamental entra? (decide a 3c2c)
