# NF-e completa — Parte 4a: pagamento completo (várias formas, cartão, troco) e cobrança (fatura e duplicatas)

Data: 22/12/2026. Branch `feat/nfe-p4-pagamento-transporte`, empilhada no #79 (3c4). A parte 4 foi dividida: **4a** pagamento e cobrança; **4b**
transporte, frete, seguro e outras despesas. Continua valendo a diretriz do dono: o leiaute oficial inteiro; o contador configura; o desenvolvedor nunca
presume código, alíquota, base nem fórmula; o sistema valida e diz exatamente o que corrigir; nenhum teste fala com a SEFAZ nem com a rede.

Fontes oficiais (Portal NF-e, baixadas durante o desenvolvimento): MOC 7.0 Anexo I (regras de validação), NT 2020.006, NT 2023.004 v1.20, NT 2025.002,
IT 2024.002 v1.11 (tPag 20 a 24 e 91), tabela de bandeiras (XLSX de 16/03/2021) e tabela de tPag (XLSX de 06/03/2026). Em caso de dúvida vale o XSD em
`servidor/schemas/nfe/leiauteNFe_v4.00.xsd`.

## Por que

| Ponto | Hoje |
|---|---|
| `pag/detPag` (1 a 100) | sempre um só, com `vPag` = `vNF` |
| `tPag` 20, 21, 22, 23, 24 e 91 | bloqueados ("ainda não é gerada pelo sistema") |
| `dPag`, `CNPJPag`/`UFPag`, `card` (`tpIntegra`, `CNPJ`, `tBand`, `cAut`, `CNPJReceb`, `idTermPag`), `vTroco` | nunca gerados; não há tabela de bandeiras |
| `cobr` (`fat`: `nFat`, `vOrig`, `vDesc`, `vLiq`; `dup` 0 a 120: `nDup`, `dVenc`, `vDup`) | não existe |
| DANFE, bloco "Fatura/Duplicatas" | não existe |

O Financeiro já guarda as parcelas do pedido (`contas_receber`: valor, vencimento, situação). A cobrança pode ser trazida de lá **a pedido do usuário**.

## Objetivos

1. **Várias formas de pagamento** na nota (até 100 linhas). Cada linha: indicador à vista/a prazo (opcional), forma (`tPag`, tabela oficial), descrição
   (só na 99), valor, data do pagamento (opcional), CNPJ e UF de quem pagou (opcional, juntos) e, só nas formas que aceitam cartão, o grupo do cartão
   (opcional): tipo de integração (XSD), CNPJ da credenciadora, bandeira (tabela oficial nova `tband`), autorização, CNPJ do recebedor, terminal.
2. **Troco** (`vTroco`) opcional, digitado.
3. **Libera** as formas 20 a 24 e 91, pela vigência da tabela oficial (como as outras).
4. **Cobrança** opcional: fatura (número, valor original, desconto, valor líquido) e duplicatas (até 120: número, vencimento, valor). Botão
   **"Trazer as parcelas do Financeiro"**: preenche as duplicatas com as parcelas **em aberto** do pedido (valor e vencimento reais), números `001`, `002`...
   na ordem de vencimento, e a fatura com valor original = valor líquido = soma das duplicatas (desconto vazio). Tudo fica editável. Nada é trazido sem o clique.
5. **DANFE**: bloco "Fatura/Duplicatas" com cada duplicata (número, vencimento, valor) quando o XML tem `cobr`. Sem `cobr`, DANFE idêntico.
6. Sem mexer em nada disso, o XML é **byte a byte igual** ao de hoje: uma linha, `vPag` vazio = total da nota (regra de hoje), sem `cobr`, sem troco.

## Não-objetivos

- Transporte, frete, seguro, outras despesas (4b).
- Ligar automaticamente o meio do Financeiro (pix, boleto, cartão...) a um `tPag`: o mapa depende do contador (PIX dinâmico 17 × estático 20 etc.); o
  usuário escolhe a forma na nota.
- Calcular troco, juros, descontos ou parcelas.

## Anti-objetivos

- Pré-escolher bandeira, forma de pagamento ou tipo de integração.
- Trazer parcelas do Financeiro sem o usuário pedir.
- Mudar o XML ou o DANFE de quem não usa nada disto.

## Modelo de dados

- `pagamento` passa a ser `{ linhas: [ { indPag, tPag, xPag, vPag, dPag, CNPJPag, UFPag, card: { tpIntegra, CNPJ, tBand, cAut, CNPJReceb, idTermPag } } ],
  vTroco }`. O formato antigo `{ tPag, indPag, xPag }` continua aceito e vira uma linha (compatibilidade com tentativas e telas antigas).
- `cobranca = { fat: { nFat, vOrig, vDesc, vLiq }, dup: [ { nDup, dVenc, vDup } ] }` (texto; vazio = não sai).
- Tabela `tband` gerada de uma cópia da planilha oficial guardada em `tools/tabelas-fiscais/fontes/` (como a de `tPag`), por um gerador próprio; só muda
  pelo gerador. Tabela `tp_integra` do enum do XSD (`gerar-xsd.js`). Cartão "Tabelas fiscais" passa a 32.
- Tentativa (`NfeEnvioCore.iniciar`): guarda `pagamento` e `cobranca` normalizados.

## Regras e validação (cada uma com a rejeição oficial que evita)

Pagamento:
- Forma da tabela, vigente na data de emissão. 99 exige descrição (2 a 60); outra forma com descrição é erro (441/442).
- Grupo do cartão só nas formas 03, 04, 10, 11, 12, 13, 15, 17, 18 (963). Tipo de integração 1 exige CNPJ da credenciadora e autorização (392).
  CNPJs com dígito válido (credenciadora 437, quem pagou 961, recebedor 796). Bandeira da tabela (443). Autorização de 1 a 128 caracteres; terminal até 40.
- CNPJ e UF de quem pagou: os dois ou nenhum; data do pagamento não depois da emissão (657).
- Formas 90 e 91: valor 0,00 (904). Finalidade 3 ou 4: forma 90 (871) — hoje o sistema **não** confere; passa a conferir por linha.
- Com mais de uma linha, todo valor é obrigatório. Linha única com valor vazio = total da nota (como hoje).
- Soma dos valores menor que o total da nota: erro (865), exceto finalidade 3/4 e formas 90/91. Soma maior sem troco: erro (866). Troco diferente de
  soma − total: erro (869). Troco acima de R$ 300.000,00: erro (965).

Cobrança:
- Se houver fatura: número, valor original e valor líquido obrigatórios (905); desconto não maior que o original (901); líquido = original − desconto (902).
- Duplicatas: números `001`, `002`... em sequência (852); vencimento em ordem crescente (850), não antes da emissão (900), até 10 anos (797); uma única
  duplicata com vencimento no dia da emissão é erro (853); soma das duplicatas = valor líquido da fatura (851); valor maior que zero (XSD).

## Emissão (ordem do XSD)

`transp`, `cobr`? (`fat`?, `dup`*), `pag` (`detPag`+ com `indPag`?, `tPag`, `xPag`?, `vPag`, `dPag`?, (`CNPJPag`, `UFPag`)?, `card`?; `vTroco`?),
`infIntermed`?, `infAdic`?... Todo XML de teste validado no XSD oficial.

## Tela (esboço)

- "Forma de pagamento e frete" vira lista: cada linha com forma, valor, à vista/a prazo, e "Mais detalhes (opcional)" recolhido (data, quem pagou, cartão).
  Botões "+ forma de pagamento" e "Remover". Campo "Troco (opcional)".
- Bloco recolhido "Cobrança (fatura e duplicatas) (opcional)" com a fatura, a lista de duplicatas, "+ duplicata" e "Trazer as parcelas do Financeiro".

## Testes

- Núcleos: cada regra acima (com e sem erro), XML no XSD, regressão "sem nada" byte a byte, compatibilidade com o formato antigo.
- e2e: duas formas (PIX + cartão com bandeira), troco, forma 91, cobrança trazida do Financeiro e editada, DANFE com e sem duplicatas.

## Decisões do desenvolvedor (para o contador conferir)

1. **A regra 865 (soma menor que o total) bloqueia**, embora a SEFAZ ainda a marque como "implementação futura" no modelo 55: evita nota que vai ser
   rejeitada quando ela entrar. *Conferir.*
2. **Linha única com valor vazio vale o total da nota** (regra de hoje), para não mudar quem já usa.
3. **O cartão não é obrigatório** nas formas 03/04/17 (a regra 391 é só do modelo 65 / futura no 55); fica opcional.
4. **"Trazer as parcelas do Financeiro"** só traz as parcelas em aberto (a entrada já paga não é duplicata) e só quando o usuário clica.
5. **Bandeiras**: a planilha oficial de 16/03/2021 (28 códigos) vira a tabela; o Anexo I cita só 01 a 09 e 99. *Conferir* qual documento estendeu a lista.

## Perguntas abertas

1. (contador) Qual forma usar para cada meio do Financeiro (PIX dinâmico × estático, boleto, crediário)?
2. (contador) A nota a prazo deve sempre levar a cobrança (duplicatas)?
3. (dono) Os clientes recebem em cartão com maquininha integrada ao sistema (TEF) ou separada (POS)?
   **Resposta do dono (22/12/2026): maquininha separada (POS).** Ou seja, tipo de integração 2 (não integrado): CNPJ da credenciadora e autorização
   ficam opcionais. O sistema continua sem pré-escolher o tipo (o usuário marca na linha do cartão); nada de TEF nesta parte.
