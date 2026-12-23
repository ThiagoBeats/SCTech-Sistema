# NF-e completa — Parte 3c4: Imposto Seletivo, composição do Simples (gTribSN), campos novos do emitente e do destinatário, contranota e DANFE com IBS/CBS/IS

Data: 22/12/2026. Continua a 3c (3c1 itens, 3c2a emitente/operação, 3c2b grupos opcionais do item, 3c3 crédito/débito). Branch `feat/nfe-p3c4-reforma-resto`,
empilhada no #78 (3c3), que está em cima do #77, #76 e #75. Continua valendo a diretriz do dono: o leiaute oficial inteiro; o contador configura; o desenvolvedor
nunca presume código, alíquota, base nem fórmula; o sistema valida e diz exatamente o que corrigir; nenhum teste fala com a SEFAZ nem com a rede.

Referências: `2026-12-22-nfe-p3c2a-reforma-nota-design.md` (emitente, `geraIbsCbs`), `2026-12-22-nfe-p3c2b-reforma-grupos-design.md` (grupos opcionais do item,
percentual canônico, totais por escopo), `2026-12-22-nfe-p3c3-credito-debito-design.md`. Em caso de dúvida vale o XSD em `servidor/schemas/nfe/`
(`leiauteNFe_v4.00.xsd` e `DFeTiposBasicos_v1.00.xsd`, PL_010i v1.02).

## Por que

| Ponto (XSD) | Onde | Hoje |
|---|---|---|
| `IS` (TIS): `CSTIS` (3 díg.), `cClassTribIS` (6 díg.), e opcional { `vBCIS`, `pIS`, `adRemIS`?, (`uTrib`, `qTrib`)?, `vIS` } | `det/imposto`, antes de `IBSCBS` | nunca gerado |
| `ISTot/vIS` | `total`, depois de `retTrib`, antes de `IBSCBSTot` | nunca gerado |
| `gTribSN` do item: `gIBSSN`? { `pIBSSN`, `vIBSSN` }, `gCBSSN` { `pCBSSN`, `vCBSSN` } | `IBSCBS`, depois da escolha (`gIBSCBS`/…), antes de `gEstornoCred` | excluído do gerador (`EXCLUIR_RTC`) |
| `gTribSN` do total: `vIBSSN`, `vCBSSN` | último filho de `IBSCBSTot` | excluído |
| `ISUFEmit` (8 ou 9 díg.) | `emit`, depois de `tpRegimeIBSCBS` | nunca gerado |
| `gIdentificacaoAdicional` (escolha `CPFAdicional` \| `CNPJAdicional`) | `emit` (depois de `ISUFEmit`) e `dest` (último) | nunca gerado |
| `gContranotaPR/cIndOpCN` (1 a 5) | último filho do `emit` | nunca gerado |
| `cCIBObra` (12 caracteres) | `dest`, antes de `gIdentificacaoAdicional` | nunca gerado |
| DANFE | `js/danfe-core.js` | lê só `ICMSTot`; não mostra IBS, CBS nem IS |

## Objetivos

1. **Imposto Seletivo por produto e por item.** No cadastro fiscal do produto, dois campos opcionais: CST do IS e cClassTrib do IS (texto só com dígitos; não há
   tabela oficial no repo, o contador informa). Produto com os dois preenchidos gera o grupo `IS` em todo item dele. Na nota, cada item desse produto ganha um
   bloco recolhido **"Imposto Seletivo (opcional)"** com os valores digitados: base, alíquota (percentual), alíquota por valor (opcional), unidade e quantidade
   tributável (opcionais, juntas) e valor do IS. Nada é calculado.
2. **`ISTot/vIS`** = soma dos `vIS` dos itens, gerado quando algum item tem o grupo `IS` (`0.00` se nenhum item informou valores). O `vNF` **não muda**.
3. **Composição do Simples (`gTribSN`) por item**, digitada, no bloco "Outros grupos da reforma (opcional)" da 3c2b: IBS (percentual e valor, opcionais juntos) e
   CBS (percentual e valor, obrigatórios se o grupo for usado). Só vale em item que gera o grupo `IBSCBS`. O total `IBSCBSTot/gTribSN` soma os itens e só
   aparece se algum item usou o grupo.
4. **Emitente** (Configurar NF-e > dados da empresa): inscrição Suframa do emitente (`ISUFEmit`) e identificação adicional (CPF **ou** CNPJ, com dígito
   conferido). Vazios = nada no XML.
5. **Destinatário, por nota** (seção da operação): código do CIB-Obras ou número do CNO (`cCIBObra`, exatamente 12 caracteres) e identificação adicional (CPF
   ou CNPJ). Não mexe no cadastro de clientes.
6. **Contranota de produtor rural** (`gContranotaPR/cIndOpCN`): seletor opcional na operação, com o texto oficial dos 5 valores, tirado do XSD por tabela gerada
   (`ind_op_cn`). Só aceito em nota de entrada (`tpNF` = 0).
7. **DANFE**: quando o XML autorizado tem `IBSCBSTot` e/ou `ISTot`, o bloco de totais ganha "Valor do IBS", "Valor da CBS" e "Valor do IS" (lidos do XML).
   Sem esses grupos, o DANFE é **idêntico** ao de hoje.
8. Sem nada disso preenchido, o XML de todas as finalidades é **byte a byte igual** ao de hoje (os testes de regressão não são editados; só ganham vizinhos).

## Não-objetivos

- `vItem` e `vNFTot`: o XSD diz só "a soma dos itens deverá corresponder ao total da nota" e "total considerando os impostos por fora", sem a fórmula. A regra
  está na NT, que não está no repo. Ficam para a parte 5 (validação cruzada), que traz o texto da NT. Não presumir.
- Calcular IS, IBS/CBS do Simples, ou qualquer valor.
- Monofasia (`gIBSCBSMono`, `gMono`, CST 620) e compra governamental (`gCompraGov`, `gTribCompraGov`, 3c2c): continuam fora do gerador.
- Mudar a regra `geraIbsCbs` da 3c2a (quem gera `IBSCBS`).
- Guardar CIB-Obras/identificação adicional no cadastro do cliente.

## Anti-objetivos

- Inventar tabela de CST/cClassTrib do IS ou pré-preencher código.
- Somar IS ou IBS/CBS ao `vNF` sem regra oficial.
- Mudar o XML ou o DANFE de quem não usa nada disto.

## Modelo de dados

- Produto fiscal: `cst_is`, `cclasstrib_is` (texto; `''` = sem IS). Os dois juntos ou nenhum.
- Por item da nota (mesmo mapa de chave de linha de `ibsItem`): `isItem[chave] = { vBCIS, pIS, adRemIS, uTrib, qTrib, vIS }` (texto, só os não vazios) e,
  dentro de `ibsItem[chave]`, o grupo novo `tribSN = { pIBSSN, vIBSSN, pCBSSN, vCBSSN }`.
- Empresa (trib/emitente): `isuf_emit`, `id_adicional` (só dígitos; 11 = CPF, 14 = CNPJ).
- Operação: `op.dest = { cCIBObra, idAdicional }`, `op.cIndOpCN` (`''` = sem contranota).
- Tabela gerada do XSD por `tools/tabelas-fiscais/gerar-xsd.js`: `ind_op_cn` (TcIndOpCN), com o texto de cada valor. O gerador de grupos (`gerar-grupos.js`)
  deixa de excluir `gTribSN` (`EXCLUIR_RTC` passa a `['gIBSCBSMono','gTribCompraGov','gMono']`; os testes que fixam a lista são atualizados).
- Tentativa (`NfeEnvioCore.iniciar`): guarda os campos novos normalizados (só os não vazios).

## Regras e validação (mensagens no padrão de hoje: onde, o quê, como corrigir)

- Produto: CST do IS com 3 dígitos; cClassTrib do IS com 6 dígitos; um sem o outro é erro ("Imposto Seletivo: informe o CST e o cClassTrib do IS juntos").
- Item com IS: se qualquer valor foi digitado, base, alíquota e valor do IS são obrigatórios; unidade e quantidade vão juntas; formatos do XSD
  (`TDec1302RTC`, `TDec_0302_04RTC`, `TDec_1104OpRTC`, unidade de 1 a 6 caracteres). Percentual pelo mesmo canônico da 3c2b (vírgula ou ponto; XML com 4 casas).
  Valores digitados em item de produto sem IS: erro com o número do item.
- `gTribSN`: só em item que gera `IBSCBS`; se usado, percentual e valor da CBS obrigatórios; percentual e valor do IBS juntos.
- `ISUFEmit`: 8 ou 9 dígitos. Identificação adicional: CPF (11) ou CNPJ (14) com DV válido. `cCIBObra`: exatamente 12 caracteres.
- `cIndOpCN`: valor da tabela; com `tpNF` = 1, erro "Operação: contranota de produtor rural só vale em nota de entrada (tipo 0)".
- Totais: `ISTot/vIS` e `IBSCBSTot/gTribSN` conferidos na `conferirTotais` (soma exata em centavos, como os outros).

**Mensagens (texto fixo)**
- `Imposto Seletivo: informe o CST e o cClassTrib do IS juntos` (produto fiscal, um dos dois sem o outro; o campo apontado é o que falta)
- `Imposto Seletivo: o CST do IS deve ter 3 dígitos.` e `Imposto Seletivo: o cClassTrib do IS deve ter 6 dígitos.` (produto fiscal)
- `Item <n>: este produto não tem Imposto Seletivo (CST e cClassTrib do IS no produto fiscal); apague os valores do Imposto Seletivo do item.` (valores digitados em item de produto sem IS)
- `Item <n>: Imposto Seletivo: informe <rótulo>.` com os rótulos `a base de cálculo (vBCIS)`, `a alíquota em percentual (pIS)` e `o valor do Imposto Seletivo (vIS)` (algum valor digitado e falta um deles; nessa ordem)
- `Item <n>: Imposto Seletivo: informe a unidade (uTrib) e a quantidade (qTrib) juntas, ou deixe as duas em branco.`
- `Item <n>: Imposto Seletivo: <rótulo> deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.` (`vBCIS`, `vIS`)
- `Item <n>: Imposto Seletivo: <rótulo> deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).` (`pIS` e `a alíquota por valor (adRemIS)`)
- `Item <n>: Imposto Seletivo: a unidade (uTrib) deve ter de 1 a 6 caracteres, sem tab e sem símbolos como € (só letras, números e símbolos do Latin-1); espaços no começo e no fim são ignorados.` (o texto é aparado antes; vale o padrão `TStringRTC` do XSD)
- `Item <n>: Imposto Seletivo: a quantidade (qTrib) deve ser maior que zero, com até 11 inteiros e 4 casas decimais.`
- `Item <n>: este item não gera o grupo IBSCBS do IBS/CBS; apague a composição do Simples Nacional (gTribSN).` (composição do Simples em item que não emite o `IBSCBS`)
- `Item <n>: a composição do Simples Nacional (gTribSN): informe o percentual da CBS (pCBSSN).` e `... informe o valor da CBS (vCBSSN).`
- `Item <n>: a composição do Simples Nacional (gTribSN): informe o percentual (pIBSSN) e o valor (vIBSSN) do IBS juntos, ou deixe os dois em branco.`
- `Item <n>: a composição do Simples Nacional (gTribSN): <rótulo> deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.` (`o valor do IBS (vIBSSN)`, `o valor da CBS (vCBSSN)`) e `... <rótulo> deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).` (`o percentual do IBS (pIBSSN)`, `o percentual da CBS (pCBSSN)`)
- `Configuração tributária: a inscrição do emitente na Suframa (ISUFEmit) deve ter 8 ou 9 dígitos.`
- `Configuração tributária: identificação adicional do emitente: <erro>` e `Destinatário: identificação adicional: <erro>`, com `<erro>` = `informe um CPF (11 dígitos) ou um CNPJ (14 dígitos).`, `o CPF não é válido.` ou `o CNPJ não é válido.`
- `Operação: o tipo de contranota de produtor rural <v> não existe na tabela oficial.` e `Operação: contranota de produtor rural só vale em nota de entrada (tipo 0)`
- `Destinatário: o código do CIB-Obras ou número do CNO (cCIBObra) deve ter exatamente 12 caracteres.`

## Emissão (ordem do XSD)

- `emit`: … `CRT`, `tpRegimeIBSCBS`?, `ISUFEmit`?, `gIdentificacaoAdicional`?, `gContranotaPR`?.
- `dest`: … (campos de hoje), `cCIBObra`?, `gIdentificacaoAdicional`?.
- `det/imposto`: … `ICMSUFDest`?, `IS`?, `IBSCBS`? ; dentro de `IBSCBS`: escolha, `gTribSN`?, `gEstornoCred`? …
- `total`: `ICMSTot`, `ISSQNtot`?, `retTrib`?, `ISTot`?, `IBSCBSTot`? (com `gTribSN`? por último).
- Todo XML de teste validado no XSD oficial (xmllint-wasm, como hoje).

## Tela (esboço)

- Produto > fiscal: "Imposto Seletivo (opcional): CST do IS [___] cClassTrib do IS [______]" com ajuda "Informe só se o contador mandar".
- Nota, item de produto com IS: bloco recolhido "Imposto Seletivo (opcional)" (aberto quando tem dado, como o da 3c2b).
- Nota, bloco "Outros grupos da reforma (opcional)": grupo novo "Simples Nacional (gTribSN)".
- Empresa: "Inscrição Suframa do emitente" e "Identificação adicional (CPF ou CNPJ)".
- Operação: "Destinatário: CIB-Obras/CNO" e "Destinatário: identificação adicional"; "Contranota de produtor rural" (seletor; só aparece com tipo 0).

## Testes

- Núcleos (`node --test`): validação, montagem e totais de cada grupo; XML no XSD; regressão "sem nada" byte a byte.
- e2e (Playwright, servidor local de teste): produto com IS → nota com bloco → XML; `gTribSN`; empresa e operação com os campos novos; DANFE com e sem IBS/CBS/IS.
- Nada acessa a rede.

## Decisões do desenvolvedor (para o contador conferir)

1. **CST e cClassTrib do IS ficam no produto** (como os do IBS/CBS da 3c1) e são texto com dígitos, sem tabela, porque não há tabela oficial do IS no repo.
2. **O IS não depende de `geraIbsCbs`**: é outro imposto; sai sempre que o produto tem os códigos. *Conferir.*
3. **`vNF` não muda** com IS nem com IBS/CBS; `vItem`/`vNFTot` ficam para a parte 5.
4. **`gTribSN` é digitado e só vale em item que gera `IBSCBS`**; o sistema não verifica o CRT. *Conferir* quando usar e se a empresa do Simples sem opção pelo
   regime regular deve gerar `IBSCBS` com `gTribSN` (hoje a regra da 3c2a não gera).
5. **Contranota só em nota de entrada** (`tpNF` = 0), pela própria definição dos 5 valores. *Conferir.*
6. **CIB-Obras e identificação adicional do destinatário são por nota**, não do cadastro do cliente.
7. **DANFE**: os valores de IBS, CBS e IS entram no bloco de totais, só quando existem no XML; o leiaute oficial do DANFE para a reforma não está no repo.

## Perguntas abertas

1. (contador) Algum produto de cortineiro tem Imposto Seletivo? Quais CST/cClassTrib do IS?
2. (contador) Empresa do Simples: quando usar `gTribSN`? Deve gerar `IBSCBS` sem a opção pelo regime regular?
3. (contador) `vItem`/`vNFTot`: a nota precisa deles já? (A parte 5 traz a regra da NT.)
4. (dono) Algum cliente tem inscrição na Suframa, faz obra com CNO/CIB, ou compra de produtor rural?
