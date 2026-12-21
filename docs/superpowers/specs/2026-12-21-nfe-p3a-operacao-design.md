# NF-e completa — Parte 3a: operação da nota

Data: 21/12/2026. A parte 3 foi dividida em três PRs: **3a operação da nota** (este), 3b exterior (estrangeiro,
importação, exportação) e 3c reforma tributária (grupos de operação do IBS/CBS, `tpRegimeIBSCBS`). Continua valendo a
diretriz do dono: o leiaute oficial inteiro; o contador configura; o desenvolvedor nunca presume código nem valor; o
sistema valida e diz exatamente o que corrigir; nenhum teste fala com a SEFAZ.

Referências: `2026-12-19-nfe-completa-p1-tabelas-design.md`, `2026-12-20-nfe-completa-p2-produto-fiscal-design.md`.
Em caso de dúvida vale o XSD em `servidor/schemas/nfe/leiauteNFe_v4.00.xsd` (conferido para este desenho).

## Por que

Hoje toda nota do pedido sai como "venda": `tpNF` 1, `finNFe` 1 e `indFinal` 1 estão escritos fixos no código
(`js/nfe-xml-core.js:250-251`, `js/nfe-calculo-core.js:509`, `js/nota-pedido-core.js:179`); `natOp` e `indPres` valem para a empresa
inteira; o CFOP só pode começar com 5 ou 6; não existe `NFref`. Resultado: não dá para emitir devolução de venda, nota
complementar nem de ajuste, e o DIFAL fica sempre calculado como consumidor final. O leiaute pede esses dados por nota.

## Objetivos

1. **Bloco "Operação" por nota** na janela "Emitir nota fiscal" (`js/nota-pedido.js`): natureza da operação, finalidade
   (`finNFe`), tipo (`tpNF`), consumidor final (`indFinal`), presença (`indPres`), indicador da IE (`indIEDest`), data de
   saída/entrada (`dhSaiEnt`), intermediador (`indIntermed` + `infIntermed`) e a lista de notas referenciadas (`NFref`).
   A configuração da empresa (`sc_empresa.nfe`) passa a ser só o **padrão** que preenche o bloco.
2. **CFOP por linha**, com o do produto como sugestão e editável, validado contra a tabela oficial e contra a operação.
3. **`NFref` completo** (0..999; as seis opções do XSD) com validação exata.
4. **Devolução de venda** (e também nota complementar e de ajuste) a partir de uma NF-e autorizada do pedido, com
   escolha de itens/quantidades e `impostoDevol`.
5. O `indFinal`, o `indIEDest` e o `tpNF` escolhidos passam a alimentar o cálculo (DIFAL), em vez do `'1'` fixo.
6. Tabelas oficiais pequenas que faltam (`tpNF`, `idDest`, `indFinal`, `indIEDest`, `indIntermed`) geradas do XSD pelo
   gerador da parte 1.

## Não-objetivos (outras partes ou decisão do dono)

- **Nota sem pedido** (entrada de terceiros, devolução de compra, remessas): fica fora. Decisão do dono: não precisa por enquanto
  (ver "Pergunta ao dono"). Nada aqui impede fazê-la depois; o bloco "Operação" e o `NotaOperacaoCore` não dependem do pedido.
- Estrangeiro, importação, exportação, CFOP 3xxx e 7xxx, `idDest` 3, `indIEDest` com ISUF/IM → **3b**.
- Finalidades 5 e 6 (nota de crédito/débito da reforma, `tpNFCredito`/`tpNFDebito`), `gCompraGov`, `tpRegimeIBSCBS`,
  `cMunFGIBS`, `cIndOp`, grupos de operação do IBS/CBS → **3c**. A mensagem atual "ainda não é gerada pelo sistema" continua.
- Frete, seguro, outras despesas, pagamento completo, cobrança, transporte → **parte 4**.
- Regras de rejeição cruzadas (CFOP × CST × finalidade, tabela de CFOP por finalidade, `cBenef`) → **parte 5**. Aqui só entram
  as regras que o próprio campo exige para o XML ser coerente.
- `dPrevEntrega`, `DFeReferenciado`, `gPagAntecipado`, `comb`, veículos → continuam fora do projeto.
- NF-e em produção: continua bloqueada (só homologação).

## Anti-objetivos (seria falha mesmo funcionando)

- O sistema escolher sozinho natureza da operação, CFOP, `indPres` ou CST de uma devolução/complementar/ajuste.
  Nesses casos o campo começa **vazio** e a validação diz o que falta.
- Alterar nota já autorizada. Devolução/complementar sempre gera **outra** NF-e; a original nunca é tocada.
- Nota antiga ou tentativa antiga no armazenamento passar a se comportar diferente (migração: sem operação gravada =
  comportamento de hoje).
- Calcular DIFAL ou outro imposto em dois lugares (continua só no `NfeCalculoCore`).
- Valor de `vIPIDevol` ou de CFOP inventado pelo sistema.

## Pergunta ao dono (respondida)

Notas **sem pedido** são necessárias? Casos possíveis: (a) devolução de compra ao fornecedor (tpNF 1, finNFe 4, CFOP 5.20x/6.20x);
(b) entrada de mercadoria de terceiros / nota de entrada própria (tpNF 0); (c) devolução de venda feita antes do sistema
(a NF-e original não está nele); (d) remessa/conserto/demonstração. Proposta que ficou guardada para o futuro: um cadastro
"Notas avulsas" com tentativas próprias (`sc_nfe_avulsas`), reaproveitando a numeração e o `NfeEnvioCore`.

**Resposta do dono (21/12/2026):** "não precisa de nota sem pedido por enquanto". O sistema só emite pelo pedido; a nota avulsa
fica como pendência (`pendencias-gerais.md`, "NF-e completa, parte 3a").

## Modelo de dados

### Operação da nota (`op`) — `NotaOperacaoCore.normalizar`
Tudo texto, como o resto do sistema.

```
op = {
  finNFe: '1'|'2'|'3'|'4',          // 5/6 só na 3c
  tpNF: '0'|'1',
  natOp: string (1..60),
  indFinal: '0'|'1',
  indPres: '0'|'1'|'2'|'3'|'4'|'5'|'9',
  indIEDest: '1'|'2'|'9',
  dhSaiEnt: '' | 'AAAA-MM-DDTHH:MM',   // da tela; o XML sai com -03:00 como o dhEmi
  indIntermed: '' | '0' | '1',
  intermed: { cnpj, id },              // só quando indIntermed = '1'
  nfref: [ { tipo: 'refNFe'|'refNFeSig'|'refNF'|'refNFP'|'refCTe'|'refECF', ...campos } ],
  origem: null | { chave, tentativa_id }  // nota autorizada de onde a operação nasceu (devolução/complementar/ajuste)
}
```
Campos do `nfref` por tipo: `refNFe`/`refNFeSig`/`refCTe` → `chave`; `refNF` → `cUF, aamm, cnpj, mod, serie, nNF`;
`refNFP` → `cUF, aamm, cnpj|cpf, ie, mod, serie, nNF`; `refECF` → `mod, nECF, nCOO`.

`idDest` não é escolhido: continua derivado das UFs (1 ou 2; 3 é da 3b).

### Linha da nota
A linha do `NotaPedidoCore.montar` ganha `cfop` (da tela; hoje já existe, só que sempre calculado pela UF) e, em devolução,
`devolucao: { qtd_original, p_devol, v_ipi_devol }` (`v_ipi_devol` vazio = o grupo `impostoDevol` não sai naquele item).

### Tentativa (`ped.nfe_tentativas[]`)
Ganha: `escopo` (texto; vazio/ausente = `'venda'`; devolução/complementar/ajuste = `<finNFe>:<chave da original>`),
`operacao` (cópia do `op` usado) e `ref_chave`. Tentativa sem esses campos = venda (migração: nada a gravar).

### Registro `db.notas_fiscais[]`
`registrarAutorizada` grava também `finalidade` ('1'..'4'), `tp_nf` e `ref_chave`. Registro sem os campos = venda
(`finalidade` '1'). Quem hoje procura "a nota do pedido" por `pedido_id` (`js/app.js:4064-4069, 4891-4926`, `js/fin-notas.js:155`) passa a
considerar só `finalidade` '1' (ver Review Focus do plano).

## Regras e validação

Todas em `NotaOperacaoCore.validar(op, contexto)` (função pura). Mensagens em português simples; `<n>` é o número do item
ou da nota referenciada, 1 em diante.

### Operação
- Natureza: `Operação: informe a natureza da operação.` / `Operação: a natureza da operação pode ter até 60 caracteres.`
- Finalidade 5 ou 6: a mensagem existente (`FiscalEmpresaCore.pendenciaFinalidade`, adaptada): `Finalidade 5 — Nota de crédito ainda não é gerada pelo sistema.`
- Tipo: `Operação: nota de entrada (tpNF 0) só vale para devolução.` (finalidades 1 e 2 são sempre saída; 3 e 4 aceitam 0 ou 1).
- `indFinal`: `Operação: escolha se o destinatário é consumidor final.`; com `indIEDest` 9 e `indFinal` 0:
  `Operação: destinatário não contribuinte do ICMS precisa ser consumidor final.`
- `indIEDest`: com IE de dígitos só vale 1 (`Destinatário: com inscrição estadual informada, o indicador da IE é "1 — Contribuinte".`);
  IE "isento" só vale 2; IE vazia vale 2 ou 9 (padrão 9); 1 sem dígitos: `Destinatário: contribuinte do ICMS precisa da inscrição estadual.`
- `indPres`: `Operação: escolha o indicador de presença.` (tabela `ind_pres`).
- Intermediador: `indIntermed` só nas presenças 2, 3, 4 e 9 e obrigatório nelas:
  `Operação: informe se houve intermediador (obrigatório para presença 2, 3, 4 ou 9).` /
  `Operação: o intermediador só se informa nas presenças 2, 3, 4 ou 9.` Com `indIntermed` 1:
  `Intermediador: informe o CNPJ.` / `Intermediador: CNPJ inválido.` / `Intermediador: informe o identificador cadastrado (2 a 60 caracteres).`
- `dhSaiEnt`: `Operação: data/hora de saída inválida.` / `Operação: a data/hora de saída não pode ser anterior à emissão.`
- Campos fora das tabelas (mensagens adicionais): tipo fora de `tp_nf`: `Operação: escolha o tipo da nota (entrada ou saída).`; IE com texto que não é dígitos nem "isento": `Destinatário: inscrição estadual inválida.`; `indIEDest` vazio ou fora da tabela: `Destinatário: escolha o indicador da inscrição estadual.`
- Finalidade 2, 3 ou 4 sem referência: `Operação: a finalidade <n> exige pelo menos uma nota referenciada.`

### Notas referenciadas (`NFref`)
- Tipo desconhecido: `Nota referenciada <n>: escolha o tipo da nota referenciada.` Máximo: `Operação: no máximo 999 notas referenciadas.`; repetida: `Nota referenciada <n>: já foi informada acima.`
- `refNFe` / `refNFeSig` / `refCTe` (chave de 44 caracteres: 6 dígitos, 12 alfanuméricos, 26 dígitos — o CNPJ pode ser alfanumérico):
  `Nota referenciada <n>: a chave de acesso deve ter 44 caracteres.`,
  `... o dígito verificador da chave está errado.` (módulo 11 da `NfeXmlCore.dv`), `... a UF da chave não existe.`,
  `... o mês da chave é inválido.`, `... o modelo da chave é <m>; aqui vale <55 ou 65 | 57 ou 67 | 55>.`,
  `refNFeSig`: `... a chave sem sigilo deve ter o código numérico 00000000.`
- `refNF`: `... informe a UF do emitente.`, `... informe o mês e o ano (AAMM) com mês de 01 a 12.`, `... CNPJ do emitente inválido.`,
  `... modelo: escolha 01 (NF 1/1A) ou 02.`, `... série de 0 a 999.`, `... número de 1 a 999999999.`
- `refNFP`: os de `refNF` (CNPJ com `... CNPJ do produtor inválido.`; CPF com `... CPF do produtor inválido.`) + `... informe CNPJ ou CPF do produtor (um só).`, `... inscrição estadual: "ISENTO" ou de 2 a 14 dígitos.`,
  `... modelo: escolha 01 (NF avulsa) ou 04 (NF de produtor).`
- `refECF`: `... modelo: escolha 2B, 2C ou 2D.`, `... número do ECF de 1 a 3 dígitos.`, `... COO de 1 a 6 dígitos.`

### CFOP por item (`NotaOperacaoCore.validarCfop`)
Existência e vigência na tabela `cfop` (campo `inicio`) e coerência com a operação:
- `Item <n>: informe o CFOP.`
- `Item <n>: o CFOP <c> não existe na tabela oficial.` / `Item <n>: o CFOP <c> só vale a partir de <data>.` / `Item <n>: o CFOP <c> deixou de valer em <data>.`
- Saída (tpNF 1) pede 5xxx ou 6xxx: `Item <n>: nota de saída pede CFOP começando com 5 ou 6.`
  Entrada (tpNF 0) pede 1xxx ou 2xxx: `Item <n>: nota de entrada pede CFOP começando com 1 ou 2.`
- 3xxx e 7xxx: `Item <n>: CFOP <c> (operação com o exterior) ainda não é gerado pelo sistema.`
- Dentro do estado (`idDest` 1) pede 1xxx/5xxx; interestadual (`idDest` 2) pede 2xxx/6xxx:
  `Item <n>: operação dentro do estado pede CFOP interno (1xxx ou 5xxx); o CFOP <c> é interestadual.` e o espelho.

### Devolução, complementar e ajuste (a partir de NF-e autorizada)
- Ação "Emitir devolução" (e "Emitir complementar", "Emitir ajuste") na lista de situações do pedido, só em tentativa
  `autorizada` de finalidade 1 no ambiente atual.
- A janela abre com: `finNFe` da ação; `tpNF` 0 na devolução e 1 na complementar (ajuste: o usuário escolhe); `NFref` com um
  `refNFe` = chave da original (travado, não se remove); destinatário = o da original, lido do XML guardado, **somente leitura**;
  `indFinal` e `indIEDest` copiados da original; `natOp`, `indPres` e CFOP **vazios**.
- Itens: lidos do XML da original (`det` na ordem, `qCom`, `vUnCom`, `vProd`, `vDesc`) e casados, por posição, com as linhas
  atuais do pedido (`NotaPedidoCore.montar`) para achar o produto fiscal. Se a quantidade ou o valor de um item não bater:
  `Devolução: o pedido mudou depois da NF-e nº <N>; não dá para conferir os itens. Peça ao contador para emitir pela nota avulsa.`
- Na **devolução** o usuário marca os itens e digita a quantidade: `Devolução: escolha pelo menos um item.`,
  `Item <n>: informe a quantidade a devolver (maior que zero).`, `Item <n>: a quantidade devolvida (<q>) passa do que ainda pode ser devolvido (<r>).`
  `<r>` = quantidade original − soma das quantidades de devoluções **autorizadas e não canceladas** da mesma original.
  Valor unitário = o da original; desconto = proporcional à quantidade (centavos, meio-para-cima).
- Na **complementar** e no **ajuste** o usuário digita quantidade e valor de cada item escolhido (sem limite superior); quantidade > 0.
- `impostoDevol` (só `finNFe` 4): por item, o usuário pode preencher "IPI devolvido (R$)". Só então o grupo sai:
  `pDevol` = quantidade devolvida ÷ original × 100 (2 casas, sugerido e editável, 0,01 a 100) e `vIPIDevol` = o digitado
  (0,00 vale). Mensagens: `Item <n>: o percentual devolvido deve ficar entre 0,01 e 100.` /
  `Item <n>: o IPI devolvido só vale em nota de devolução.` O total `ICMSTot/vIPIDevol` é a soma dos itens (o cálculo de `vNF` já soma esse campo).
- Tributação dos itens (ICMS, IPI, PIS, COFINS, IBS/CBS): a do produto fiscal, como na venda (decisão 18).
- DIFAL: não é gerado com `tpNF` 0. Se a operação exigiria DIFAL (`idDest` 2, `indFinal` 1, `indIEDest` 9):
  `Devolução interestadual a consumidor final: o DIFAL da devolução ainda não é gerado pelo sistema; fale com o contador.`

## Tela (esboço)

Dentro de `#nota-pedido` (modal existente), antes da tabela de itens, o bloco **Operação** (`<details open>` na emissão
normal, aberto e com destaque nas ações de devolução/complementar/ajuste):

```
Operação
 Natureza da operação [ Venda de mercadoria          ]   Finalidade [ 1 — NF-e normal v ]
 Tipo [ 1 — Saída v ]  Consumidor final [ 1 — Sim v ]  Presença [ 0 — Não se aplica v ]  IE do destinatário [ 9 — Não contribuinte v ]
 Data/hora de saída (opcional) [ ____ ]
 Intermediador [ — nenhum v ]  (CNPJ [ ____ ]  Identificador [ ____ ] quando houver)
 Notas referenciadas (opcional na venda; obrigatória em complementar, ajuste e devolução)
   [ NF-e (chave) v ] [ 4426...  ] [x]      [ + Adicionar nota referenciada ]
```
Ids novos (prefixo `np-op-`): `np-op-natop`, `np-op-fin`, `np-op-tpnf`, `np-op-indfinal`, `np-op-indpres`, `np-op-iedest`, `np-op-dhsai`,
`np-op-intermed`, `np-op-intermed-cnpj`, `np-op-intermed-id`, `np-op-nfref-add`, `np-op-nfref-<i>-tipo|chave|...`, `np-op-aviso`.
Na tabela de itens, nova coluna "CFOP" (`np-cfop-<i>`, campo de texto com 4 dígitos e sugestão do produto) e, em devolução,
colunas "Devolver" (`np-dev-qtd-<i>`), "IPI devolvido" (`np-dev-ipi-<i>`) e "% devolvido" (`np-dev-p-<i>`).
Os erros continuam na lista abaixo da tabela (`#np-erros`) e o botão "Enviar NF-e" segue desabilitado enquanto houver erro.
A lista "Situação da NF-e do pedido" mostra um rótulo por tentativa: "Venda", "Devolução da NF-e nº N", "Complementar da NF-e nº N",
"Ajuste da NF-e nº N", e o botão da ação só aparece na venda autorizada.

## Emissão e DANFE

- `NfeXmlCore.montar` recebe `operacao` (o `op`) e emite no `ide`, **na ordem do XSD**: `natOp`, `dhSaiEnt` (depois de `dhEmi`),
  `tpNF`, `finNFe`, `indFinal`, `indPres`, `indIntermed` (depois de `indPres`), e `NFref` (depois de `dhCont/xJust`); `infIntermed`
  fica no nível de `infNFe` entre `pag` e `infAdic`; `impostoDevol` no `det`, entre `imposto` e `infAdProd`.
- Sem `operacao`, sai exatamente o XML de hoje (os testes atuais continuam).
- `idDest`, `cMunFG`, `tpImp`, `tpEmis`, `procEmi`, `verProc` não mudam.
- **DANFE**: já imprime `tpNF` (`js/danfe-core.js:106, 279`). Passa a ler `ide/finNFe` e `ide/NFref` e imprime, em "Informações
  complementares", uma linha por referência (`NF-e referenciada: <chave>`; `NF referenciada: modelo/série/número`; etc.). É só impressão: o XML não ganha
  texto em `infCpl`.
- Cancelamento, carta de correção e inutilização funcionam na tentativa de devolução como em qualquer tentativa; a numeração
  (`sc_empresa.nfe.proximo_numero`) e a reserva antes do envio não mudam.

## Testes

- Núcleo: `NotaOperacaoCore` (todas as mensagens acima), `NfeCalculoCore.operacao`/DIFAL, `NfeXmlCore.montar` com XML validado no XSD
  oficial (`tests/nfe-xsd-ajuda.js`) para cada tipo de `NFref`, `infIntermed`, `impostoDevol`, `dhSaiEnt`, CFOP 1xxx/2xxx.
- Migração: nota e tentativa antigas (sem operação) geram o mesmo XML de hoje.
- Tabelas geradas: `tp_nf`, `id_dest`, `ind_final`, `ind_iedest`, `ind_intermed` com códigos e descrições do XSD.
- e2e (harness fora do repo, sem rede, SEFAZ falsa): bloco "Operação", troca de `indFinal` mudando o DIFAL, CFOP por item, `NFref`,
  devolução completa (XML conferido) e segunda devolução limitada pela quantidade restante.

## Decisões do desenvolvedor (para o contador conferir)

1. A configuração da empresa vira **padrão** do bloco: `natureza_operacao` e `trib.ind_pres` preenchem a venda; `finalidade` só vale como
   padrão quando for '1'. O bloqueio global `pendenciaFinalidade` sai do `montar` e passa a valer sobre a finalidade da nota (5 e 6 continuam "não gerada").
2. Em finalidade 2, 3 e 4 a natureza da operação, o `indPres` e o CFOP começam **vazios** e são obrigatórios (nada é presumido). *Conferir com o contador*
   se ele quer um padrão por finalidade na configuração (fica como pendência).
3. Finalidades 2, 3 e 4 só nascem das ações sobre uma NF-e autorizada do pedido; a emissão normal só oferece a finalidade 1. `tpNF` fixo em 1 nas
   finalidades 1 e 2; 0 ou 1 em 3 e 4 (devolução começa em 0). *Conferir com o contador.* Na configuração da empresa (`nfe.finalidade`) só vale 1: qualquer outra gera a pendência `Configuração da NF-e: a finalidade padrão da empresa só pode ser 1 – NF-e normal. Complementar, ajuste e devolução são escolhidas em cada nota.` (5 e 6 mantêm "ainda não é gerada pelo sistema").
4. `NFref` obrigatório (pelo menos um) nas finalidades 2, 3 e 4. É leitura das regras do MOC (o XSD deixa o grupo opcional). *Conferir com o contador.*
5. Chave de `refNFe` aceita modelo 55 ou 65; `refCTe` aceita 57 ou 67; `refNFeSig` só 55 e com o código numérico 00000000 (texto do XSD). *Conferir com o contador.*
6. `indFinal` é escolhido na nota. Padrão 1 na venda (igual a hoje); na devolução/complementar/ajuste copia o da nota original. Bloqueio de
   `indFinal` 0 com `indIEDest` 9. *Conferir com o contador.*
7. `indIEDest`: IE com dígitos → só 1; "isento" → só 2; vazia → 2 ou 9 (padrão 9). O 2 com IE vazia depende da UF. *Conferir com o contador.* ISUF e IM ficam para a 3b.
8. `idDest` continua derivado das UFs (1/2); o 3 só existe na 3b.
9. `indPres` por nota; o 5 é aceito, mas `cMunFGIBS` não é gerado (o endereço do destinatário sempre sai, que é a condição do XSD). *Conferir com o contador.*
10. `indIntermed` sai só com `indPres` 2, 3, 4 ou 9 e é obrigatório nelas; `infIntermed` (CNPJ + identificador) só com `indIntermed` 1 (o XSD deixa tudo opcional;
    a regra é do MOC). *Conferir com o contador.*
11. `dhSaiEnt` opcional, não anterior à `dhEmi`, com fuso -03:00 como o `dhEmi`. `dPrevEntrega` não entra.
12. CFOP: sugestão do produto (`cfop_interno`/`cfop_externo`), editável; vale a tabela oficial (existência e vigência) e o primeiro dígito conforme
    `tpNF` e `idDest`. 3xxx/7xxx → "ainda não é gerado" (3b). Regra CFOP × finalidade fica na parte 5. *Conferir com o contador.*
13. `impostoDevol` só sai quando o usuário informa o IPI devolvido; `pDevol` é sugerido por proporção e editável; `vIPIDevol` nunca é calculado pelo sistema;
    o total soma os itens e entra no `vNF` pela fórmula que já existe. *Conferir com o contador.*
14. A devolução lê os itens do XML da original e casa com o pedido por posição; se não bater, bloqueia. Limite por item = original − devoluções autorizadas
    não canceladas da mesma nota. Desconto proporcional à quantidade.
15. Complementar e ajuste: itens e valores digitados pelo usuário, `qCom` > 0. Complementar só de valor (quantidade 0) fica para quando o contador pedir. *Conferir com o contador.*
16. Destinatário da devolução/complementar/ajuste = o da nota original, somente leitura.
17. Com `tpNF` 0 o DIFAL não é gerado; se a operação o exigiria, o sistema bloqueia com mensagem. *Conferir com o contador.*
18. A tributação dos itens da devolução é a do produto fiscal (a mesma da venda). *Conferir com o contador* se quer CST próprio de devolução (pendência).
19. Escopo da decisão de envio: `venda` ou `<finNFe>:<chave da original>`. Segunda devolução da mesma original pede a confirmação que o sistema já pede para "já autorizada".
20. O registro em `notas_fiscais` ganha `finalidade`, `tp_nf`, `ref_chave`; consumidores por `pedido_id` só consideram finalidade 1 como "a nota do pedido".
21. DANFE imprime as notas referenciadas em "Informações complementares" lendo o XML; o `infCpl` do XML não muda. *Conferir com o contador.*
22. Tabelas novas pelo gerador da parte 1: `tp_nf`, `id_dest`, `ind_final`, `ind_iedest`, `ind_intermed`.
23. Fora da 3a: nota sem pedido (o dono respondeu que não precisa por enquanto), exterior, reforma, frete/pagamento, regras cruzadas.
