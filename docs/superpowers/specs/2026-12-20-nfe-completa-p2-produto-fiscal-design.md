# NF-e completa — Parte 2: produto fiscal completo

Data: 20/12/2026. Segunda de cinco partes do projeto "NF-e completa" (ver
`2026-12-19-nfe-completa-p1-tabelas-design.md`). O dono autorizou seguir as partes sem pedir confirmação; as decisões
tomadas pelo desenvolvedor estão na seção "Decisões do desenvolvedor" e vão listadas no PR para conferência.

Referência técnica (gerada do XSD oficial PL_010i): `docs/superpowers/referencias/nfe-xsd-imposto-prod-total.md`.
Em caso de dúvida, vale o XSD em `servidor/schemas/nfe`.

## Por que

Diretriz do dono: a NF-e deve cobrir o leiaute oficial completo. O contador de cada cliente configura a tributação de
cada produto; o sistema oferece todos os campos do leiaute, valida, aponta exatamente o que corrigir, calcula os valores
e gera o XML. O desenvolvedor nunca escolhe código, enquadramento, alíquota, fórmula ou base.

Hoje o produto fiscal só tem um conjunto pequeno de campos e o XML só gera ICMS00/20/40/60/90, CSOSN 101/102/500/900,
IPI por alíquota, PIS/COFINS 01–09 e IBS/CBS 000/010/011/400/410. Vários valores saem fixos (modBC = 3, PISOutr com
zeros, totais com zeros constantes), o que fere a diretriz ("nunca presumir").

## Divisão em dois PRs

- **2a — ICMS, IPI, PIS/COFINS, campos do produto e totais.** Tudo que o leiaute pede no `det/prod` e no `det/imposto`
  para ICMS (todos os grupos), IPI, PIS, PISST, COFINS, COFINSST, ICMSUFDest (DIFAL), mais o `ICMSTot` completo e a
  fórmula oficial do `vNF`.
- **2b — IBS/CBS completo.** Grupos escolhidos pelas tabelas oficiais (`cst_ibscbs` e `cclasstrib`), alíquotas
  próprias do produto quando o contador quiser, redução, diferimento, redutor de base, tributação regular, crédito
  presumido, doação, monofásico, e o `IBSCBSTot` completo.

Cada PR tem plano próprio, entra testado e não quebra o que já emite hoje.

## Objetivos

1. **Um só lugar descreve os grupos.** Um núcleo declarativo (`js/nfe-grupos-core.js`) diz, para cada código
   (CST/CSOSN do ICMS, CST do IPI, CST do PIS/COFINS, CST do IBS/CBS), qual grupo do XML ele gera e quais campos o
   grupo pede (obrigatório, opcional, "tudo ou nada"), na ordem do XSD. O formulário, a validação e o XML leem esse
   mesmo mapa. Somem as listas repetidas (`ICMS_ALIQ`, `ICMS_RED`, `IPI_ALIQ`, `ST_CST`… hoje em 3 arquivos).
2. **Um só lugar calcula.** Um núcleo de cálculo (`js/nfe-calculo-core.js`) calcula, uma vez por item, todos os
   valores (bases, ICMS, FCP, ST, diferimento, desoneração, DIFAL, IPI, PIS/COFINS e ST deles, e na 2b IBS/CBS).
   O XML do item, os totais, a tela da nota e o DANFE usam esse resultado. Some o cálculo duplicado de hoje
   (`NotaPedidoCore.tributos` + IBS/CBS recalculado dentro do XML).
3. **Produto completo.** O produto fiscal guarda tudo que o contador precisa informar; nada vem preenchido.
4. **Nada presumido.** Os campos opcionais do XSD só saem no XML se o contador preencheu. Os obrigatórios do grupo
   escolhido são exigidos pela validação com mensagem exata. Some o `modBC` fixo, os zeros do PISOutr e os zeros
   constantes do `ICMSTot` (passam a ser a soma real dos itens).
5. **Operações interestaduais.** O contador pode dar ao produto uma tributação de ICMS diferente para operações
   interestaduais e, se quiser, uma por UF de destino (ST por protocolo, DIFAL, FCP de cada UF).

## Não-objetivos (ficam para outras partes)

- Campos da operação: tpNF, finalidade 2–6, devolução e NFref, indFinal, indIEDest escolhidos na nota, destinatário
  estrangeiro, importação (grupo `II` e `DI`), exportação (`detExport`, CFOP 7xxx), compras governamentais
  (`gTribCompraGov`), devolução de tributo (`gDevTrib`), transferência e ajuste de crédito (`gTransfCred`,
  `gAjusteCompet`, CST 800/811), estorno de crédito (`gEstornoCred`), ZFM/ALC na venda (`gALCZFMCBS`,
  `gCredPresIBSZFM`, CST 810) → **parte 3**. Enquanto isso, escolher no produto um código que só faz sentido com esses
  grupos dá o aviso claro "… ainda não é gerado pelo sistema." (mesmo estilo de hoje).
- Frete, seguro e outras despesas por item, `pag`/`card`, `cobr`, `transp` completo → **parte 4**. O cálculo já recebe
  frete/seguro/outros por item (hoje sempre 0), para a parte 4 só preencher.
- Regras de rejeição cruzadas (CEST × NCM, cBenef obrigatório por UF, CFOP × CST, cClassTrib × CST × regime além do
  que o próprio grupo exige) → **parte 5**.
- Imposto Seletivo (`IS`, começa em 2027; tabelas de CST/cClassTrib do IS ainda não estão no sistema), ISSQN dentro da
  NF-e, combustíveis (`comb`), veículos, medicamentos, armas, rastreabilidade, `gPagAntecipado`, `DFeReferenciado`,
  `impostoDevol` → fora do projeto por enquanto; anotados em pendências.
- IBS/CBS para Simples/MEI (`gTribSN`) → fica como hoje (não gerado), mas a tela passa a avisar em vez de calar.
  Anotado em pendências.

## Anti-objetivos (seria falha mesmo funcionando)

- Qualquer valor, percentual, base, fórmula ou código preenchido pelo sistema sem o contador ter informado.
- Produto já conferido mudar de tributação sozinho.
- XML que passa no XSD mas com valor inventado (ex.: zero onde o contador não informou nada).
- Calcular o mesmo imposto em dois lugares.

## Modelo de dados do produto

Continua em `sc_empresa.produtos_fiscais.itens`. Todos os valores continuam texto (vírgula aceita), booleanos só
onde indicado.

### Campos do produto (`det/prod`)
Existentes: `descricao, unidade, unidade_trib, ncm, cest, origem, cfop_interno, cfop_externo, cativ_sn, usa_produto,
material_id`. Novos (todos opcionais):
- `gtin` (cEAN/cEANTrib; vazio = "SEM GTIN"), `cbarra` (código de barras próprio, 3–30).
- `fator_trib`: quantos `unidade_trib` há em 1 `unidade` (qTrib = qCom × fator). Obrigatório quando `unidade_trib`
  for diferente de `unidade` (hoje o sistema manda qTrib = qCom mesmo com unidades diferentes — erro).
- `nve` (lista de até 8, `[A-Z]{2}\d{4}`), `extipi` (`\d{2,3}`), `ind_escala` (S/N) e `cnpj_fab` (só com CEST),
  `inf_ad_prod` (até 500, texto fixo do produto que vai no `infAdProd`).
- `cbenef` e `gcred` ficam no bloco de ICMS (variam por UF), ver abaixo.

### Bloco de ICMS
O ICMS passa a ser um **bloco** com a mesma forma em três lugares:
- `icms` — operação interna (obrigatório; é o de hoje, migrado).
- `icms_inter` — operação interestadual (opcional; vazio = usa o bloco interno, como hoje, e a tela diz isso).
- `icms_uf` — `{ 'SP': bloco, … }`, regras por UF de destino (opcional; vale só em operação interestadual para aquela
  UF e substitui `icms_inter`).

Campos do bloco (nomes finais na implementação; todos opcionais exceto o código e o que o grupo exigir):
- `cod` (CST ou CSOSN conforme o regime), `mod_bc`, `p_mva` (modBC 0), `v_pauta` (valor unitário de pauta/preço
  tabelado, modBC 1 e 2), `p_icms`, `p_red_bc`, `cbenef_rbc`, `p_cred_sn`.
- `p_icms_proprio_st`: alíquota do ICMS próprio usada só para deduzir do ST nos grupos que não têm pICMS no XML
  (CST 30, CSOSN 201/202/203); obrigatória quando há ST nesses grupos.
- FCP: `p_fcp`.
- Diferimento (51/90): `p_dif`, `p_fcp_dif`.
- Desoneração: `mot_des`, `ind_deduz_des` (0/1; vazio = 0, nunca presumido 1), `p_des` (alíquota usada no
  cálculo), `base_des` (`operacao` = valor da operação; `reduzida` = parte da base que foi reduzida, op − vBC) e
  `formula_des` (`fora` = base × alíquota; `dentro` = base ÷ (1 − alíquota) × alíquota). O contador escolhe base e
  fórmula.
- ST: `mod_bc_st`, `p_mva_st`, `p_red_bc_st`, `v_pauta_st` (valor unitário de pauta/preço, usado quando modBCST não é
  MVA nem valor da operação), `p_icms_st`, `p_fcp_st`; desoneração do ST: `mot_des_st`.
- ST já retida (60, SN500, ICMSST): valores **por unidade** informados pelo contador/usuário a partir da compra:
  `v_bc_st_ret_un`, `p_st`, `v_icms_substituto_un`, `v_icms_st_ret_un`, `p_fcp_st_ret`; efetivo: `p_red_bc_efet`,
  `p_icms_efet`. O sistema multiplica pela quantidade.
- Monofásico (02/15/53/61): `ad_rem`, `ad_rem_reten`, `ad_rem_ret`, `p_red_ad_rem`, `mot_red_ad_rem`, `p_dif_mono`.
  A quantidade base é o `qTrib`.
- Grupo especial: `grupo_especial` = '' | `part` (ICMSPart, CST 10/20/90 com `p_bc_op` e `uf_st`) | `st_repasse`
  (ICMSST, CST 41/60, com `v_bc_st_dest_un` e `v_icms_st_dest_un`). O contador escolhe; o sistema nunca escolhe.
- DIFAL (`ICMSUFDest`): `p_icms_uf_dest`, `p_fcp_uf_dest`, `p_icms_inter` (4.00/7.00/12.00, escolhido pelo
  contador), `difal_base` (`unica` | `dupla`, escolhido pelo contador).
- `ipi_na_base` (booleano: o IPI integra a base do ICMS próprio — o contador marca).
- `cbenef` (`[!-ÿ]{8}|[!-ÿ]{10}|SEM CBENEF`, formato só; tabela por UF fica para depois) e `gcred` (até 4 linhas
  `{ codigo, p }`, o valor é calculado).

### IPI
`ipi = { usa, cst, enq, tipo ('aliq'|'unid'), aliq, v_unid, c_selo, q_selo, cnpj_prod }`. `enq` validado pela tabela
oficial de enquadramento se ela puder ser gerada a partir de fonte oficial legível (ver decisões); senão, só formato.

### PIS/COFINS
`pis = { cst, tipo ('aliq'|'qtde'), aliq, v_aliq_prod, excluir_icms (booleano: o ICMS próprio sai da base — o
contador marca), st: { usa, tipo, aliq, v_aliq_prod, ind_soma } }` e o mesmo
para `cofins`. CST 01/02 → alíquota; 03 → valor por unidade; 04–09 → nada; 49–99 (PISOutr) → o contador escolhe alíquota
ou valor por unidade e informa. Some o PISOutr com zeros fixos.

### IBS/CBS (2b)
`ibscbs = { cst, cclasstrib, p_ibs_uf, p_ibs_mun, p_cbs, p_dif_ibs_uf, p_dif_ibs_mun, p_dif_cbs, p_red_bc,
reg_cst, reg_cclasstrib, cred_pres: { cod, p_ibs, p_cbs, x_dec_pag }, ind_doacao, mono: {…} }`.
- O grupo sai pelas indicações das tabelas oficiais: `cst_ibscbs.ind_gIBSCBS / ind_gIBSCBSMono / ind_gRed / ind_gDif
  / ind_RedutorBC` e `cclasstrib.ind_gTribRegular / ind_gCredPresOper / ind_gMono* / ind_doacao`. Os campos de cada
  subgrupo só aparecem e só são exigidos quando a tabela indica.
- Alíquotas: as da empresa (como hoje) valem para todos os produtos; o produto pode ter alíquotas próprias (ex.: CST
  220/221, alíquota fixa) — se preenchidas, valem para ele.
- Redução (`gRed`): `pRedAliq` vem da tabela oficial (`cclasstrib.p_red_ibs / p_red_cbs`, publicada pela RFB), e
  `pAliqEfet = p × (1 − pRedAliq)`. Não é presunção: é o valor oficial do código escolhido pelo contador; a tela mostra.
- Diferimento (`gDif`): percentuais do contador. Redutor de base (`gRedBC`, CST 222): percentual do contador.
- Tributação regular (`gTribRegular`): CST e cClassTrib regulares do contador; alíquotas efetivas calculadas com as
  alíquotas e reduções do código regular.
- Crédito presumido (`gCredPresOper`): código da tabela `ccredpres`, percentuais do contador, declaração `xDecPag`
  quando a tabela indicar (`ind_dec_pag`).
- Monofásico (`gIBSCBSMono`, CST 620): valores ad rem/ad valorem do contador, conforme os subgrupos que o cClassTrib
  indicar.
- `IBSCBSTot` com as somas reais (vDif, vCredPres, gMono…).
- Antes de implementar a 2b, conferir se as colunas de alíquota/percentual da planilha oficial do cClassTrib que a
  parte 1 não importou são necessárias (pendência da parte 1) e, se forem, gerar pela ferramenta da parte 1.

### Migração
`normalizarItem` lê os campos planos de hoje (`icms_cod, icms_aliq, icms_red_bc, cred_sn, pis_cst, pis_aliq,
cofins_cst, cofins_aliq, ipi.*`) e monta os blocos novos. Gravação já no formato novo.

### Assinatura do contador
A assinatura continua sendo a lista de `campo=valor`. Para item migrado **sem nenhum campo novo preenchido**, a
assinatura nova é **idêntica** à antiga (campos novos só entram quando preenchidos; os migrados usam os mesmos nomes
de antes na assinatura). Assim, produto conferido continua conferido, a não ser que o grupo dele passe a exigir algo
que antes era presumido (ex.: CST 00 agora exige `modBC`, que antes saía fixo 3). Nesse caso o item vira
"⚠ Pendente" com a mensagem do campo (ex.: "ICMS: informe a modalidade da base de cálculo (modBC)."), e o código
gravado não muda.

## Validação

- Por grupo: para o código escolhido, cada campo obrigatório do grupo precisa estar preenchido; nos conjuntos "tudo ou
  nada" do XSD (ex.: FCP, desoneração = valor+motivo), preencher parte exige o resto, com mensagem que diz o que falta.
  Quais tags cada conjunto tem vem do mapa de grupos gerado do XSD (ex.: no ICMS00 o FCP é só pFCP+vFCP), nunca de uma
  regra genérica. Com `grupo_especial = part`, os campos de ST viram obrigatórios.
- Campos `…Opc` do XSD (não aceitam zero): zero informado vira pendência ("… não pode ser 0; deixe em branco se não se
  aplica").
- Enumerações vêm das tabelas (mod_bc, mod_bc_st, mot_des_icms filtrado pelo que o grupo aceita, origem, UF…). Os
  subconjuntos de motivo de desoneração por grupo vêm do XSD (gerados, não digitados).
- Na emissão: se a operação é interestadual e o bloco usado não tem o que a operação exige (ex.: DIFAL obrigatório),
  bloqueia com "Produto X: informe o DIFAL para a UF de destino SP." O DIFAL é exigido quando a operação é
  interestadual (idDest 2), com consumidor final (indFinal 1) e destinatário não contribuinte (indIEDest 9) — regra da
  SEFAZ; hoje o sistema já emite esse caso sem o grupo.
- Erros passam a ter código estruturado além do texto (some o filtro por regex de mensagem em `nota-pedido-core`).

## Cálculo (fórmulas implementadas; todas recebem valores informados pelo contador)

- Valor da operação do item: `vProd − vDesc + vFrete + vSeg + vOutro` (frete/seguro/outros por item = 0 até a parte 4).
- ICMS próprio, base conforme `modBC`: 0 (MVA) `(op [+ vIPI se ipi_na_base]) × (1 + pMVA)`; 1 e 2 (pauta/preço)
  `v_pauta × qTrib`; 3 (valor da operação) `op [+ vIPI se ipi_na_base]`; depois `× (1 − pRedBC)`. `vICMS = vBC × pICMS`.
  FCP: `vFCP = vBC × pFCP`; `vBCFCP = vBC` só nos grupos que têm a tag (ICMS00 não tem).
- Diferimento: `vICMSOp = vBC × pICMS`; `vICMSDif = vICMSOp × pDif`; `vICMS = vICMSOp − vICMSDif`;
  FCP diferido análogo (`vFCPDif`, `vFCPEfet`).
- ST: base conforme `modBCST` — 4 (MVA): `(valor da operação + vIPI) × (1 + pMVAST) × (1 − pRedBCST)`;
  6 (valor da operação): `(valor da operação + vIPI) × (1 − pRedBCST)`; 0, 1, 2, 3, 5 (preço/lista/pauta):
  `v_pauta_st × qTrib × (1 − pRedBCST)`. `vICMSST = vBCST × pICMSST − ICMS próprio`, não negativo. ICMS próprio da dedução = `vBC × pICMS` do grupo
  (cheio, antes de diferimento/desoneração); nos grupos sem pICMS (30, SN201/202/203) = base própria × `p_icms_proprio_st`. FCP-ST:
  `vBCFCPST = vBCST`, `vFCPST = vBCFCPST × pFCPST`.
- Desoneração: `fora`: base × p_des; `dentro`: base ÷ (1 − p_des) × p_des; base = `operacao` (op) ou `reduzida` (op − vBC),
  conforme o contador.
- DIFAL: `unica`: `vBCUFDest = valor da operação + vIPI`, `vICMSUFDest = vBCUFDest × (pICMSUFDest − pICMSInter)`;
  `dupla`: `vBCUFDest = (op − op × pICMSInter) ÷ (1 − pICMSUFDest)`, `vICMSUFDest = vBCUFDest × pICMSUFDest −
  op × pICMSInter`; `pICMSInterPart = 100`, `vICMSUFRemet = 0`; FCP no destino `vFCPUFDest = vBCUFDest × pFCPUFDest`.
- IPI: alíquota: `vBC = valor da operação`, `vIPI = vBC × pIPI`; unidade: `qUnid = qTrib`, `vIPI = qUnid × vUnid`.
- PIS/COFINS: alíquota: `vBC = op − (vICMS próprio se excluir_icms)`, valor = vBC × p; quantidade: `qBCProd = qTrib`,
  valor = qBCProd × vAliqProd. PISST/COFINSST com a mesma regra, respeitando os tipos do XSD deles (vBC não aceita zero;
  qBCProd/vAliqProd com 4 casas fixas).
- Totais: cada campo do `ICMSTot` é a soma do campo de mesmo nome nos itens (regra do MOC): vBC/vICMS dos grupos que
  têm essas tags, vBCST/vST de vBCST/vICMSST, vFCP, vFCPST, vFCPSTRet, vICMSDeson (o vICMSSTDeson não entra),
  vFCPUFDest/vICMSUFDest/vICMSUFRemet, monofásicos (qBCMono, vICMSMono…). Os valores de repasse (vBCSTDest,
  vICMSSTDest) não entram nos totais.
- Arredondamento: cada valor em centavos com o arredondamento de hoje (`arred`), por item; totais = soma dos itens.
- `vNF = vProd − vDesc − vICMSDeson (só itens com indDeduzDeson = 1) + vST + vFCPST + vFrete + vSeg + vOutro + vII +
  vIPI + vIPIDevol + vPISST (indSomaPISST = 1) + vCOFINSST (indSomaCOFINSST = 1)`.

As fórmulas acima seguem o MOC/NTs; cada uma tem teste com números conferidos à mão e a lista vai no PR para o dono
conferir com o contador.

## Tela do produto

- O formulário é montado a partir do mapa de grupos: ao escolher o código, aparecem só os campos daquele grupo,
  com rótulo em português e a tag do XML entre parênteses (ex.: "Margem de valor agregado do ST (pMVAST)").
- Seções: Identificação · ICMS (operação interna) · ICMS interestadual (opcional) · Regras por UF de destino
  (lista com "+ Adicionar UF") · IPI · PIS · COFINS · IBS/CBS (2b). As seções opcionais começam fechadas.
- Campos escondidos continuam sendo limpos ao salvar (regra de hoje), para não entrar valor velho na assinatura/XML.
- A dica "Os valores da substituição tributária são informados na emissão." sai (o ST passa a ser do produto).
- Funciona em 390 px e no tema escuro (padrão do sistema).

## Emissão e DANFE

- `NotaPedidoCore.montar` escolhe o bloco de ICMS (interno, interestadual ou UF), chama o cálculo, junta bloqueios.
  Some o bloqueio de "substituição tributária ainda não suportada" e "diferimento (CST 51) ainda não suportado".
- `NfeXmlCore` monta cada grupo a partir do mapa + valores calculados, na ordem do XSD; o `ICMSTot` sai com as somas
  reais; `vNF` pela fórmula acima.
- A tela da nota mostra ST, FCP e DIFAL nos totais quando houver.
- DANFE: imprime nos totais vBCST, vST, vFCP, vFCPST, vICMSDeson e DIFAL (vICMSUFDest/vFCPUFDest) quando > 0, e no
  item as colunas já existentes com os valores certos.

## Testes

- Para cada grupo de ICMS (todos), IPI (alíquota e unidade, IPINT), PIS/COFINS (Aliq, Qtde, NT, Outr nas duas formas,
  ST) e ICMSUFDest: um teste que monta o XML e passa no XSD oficial (`servidor/nfe-xsd.js`, offline), e um teste de
  valores com números conferidos à mão.
- Migração: item antigo conferido continua conferido (assinatura igual) quando nada novo é exigido; CST 00 antigo vira
  pendente por `modBC`.
- E2E: formulário mostra os campos do grupo, regras por UF, emissão com ST e com DIFAL até o XML.
- Nenhum teste acessa a internet nem a SEFAZ.

## Decisões do desenvolvedor (para o dono conferir com o contador)

1. Parte 2 dividida em 2a (ICMS/IPI/PIS/COFINS/totais) e 2b (IBS/CBS) para reduzir risco.
2. Operação interestadual usa o bloco interno quando o contador não configurou um bloco interestadual (é o
   comportamento de hoje, que o contador já conferiu); a tela diz isso claramente.
3. Valores de ST já retida e de repasse são informados **por unidade** no produto e multiplicados pela quantidade
   (alternativa — digitar na emissão de cada nota — fica para a parte 3 se o contador pedir).
4. Fórmula da desoneração e base do DIFAL (única/dupla) são escolhas do contador por bloco, não do sistema.
5. `pICMSInter` (4/7/12) é escolhido pelo contador por bloco, não calculado pela origem/UF.
6. `ipi_na_base` é marcado pelo contador; o sistema não decide se o IPI entra na base.
7. Códigos que dependem da operação (parte 3) ou de grupos fora do projeto dão aviso claro "ainda não é gerado".
8. IBS/CBS no Simples/MEI continua sem gerar; a tela avisa.
9. Tabela de enquadramento do IPI (cEnq): gerar a partir de fonte oficial se houver uma legível sem biblioteca nova;
   senão só formato (3 dígitos) e anotar pendência.
10. Frete/seguro/outros por item ficam 0 até a parte 4, mas já entram nas fórmulas.
11. modBC 0/1/2 do ICMS próprio têm campos próprios (`p_mva`, `v_pauta`), para a escolha do contador ser real.
12. Base de PIS/COFINS: o contador marca se o ICMS próprio sai da base (`excluir_icms`); o sistema não decide.
13. Dedução do ICMS próprio no ST = vBC × pICMS cheio; nos grupos sem pICMS, alíquota informada pelo contador.
14. Base da desoneração (`operacao`/`reduzida`) e fórmula (`fora`/`dentro`) escolhidas pelo contador.
15. Base do ST com redução: `× (1 + MVA) × (1 − pRedBCST)` (leitura comum do MOC) — conferir com o contador.
16. Totais pela regra "soma do campo de mesmo nome"; vICMSSTDeson fora do vICMSDeson total — conferir com o contador.

### Decisões da parte 2b (IBS/CBS), tomadas ao planejar com as tabelas oficiais

17. Monofásico (CST 620, `gIBSCBSMono`) **não** entra na 2b: todos os cClassTrib 620 são de combustíveis, e NF-e de
    combustível exige o grupo `comb`, que está fora do projeto. Escolher 620 dá o aviso "ainda não é gerado". Pendência.
18. Redutor de base (`gRedBC`, CST 222) não é oferecido: nenhum cClassTrib do CST 222 (nem 010, 011, 220, 221) vale
    na NF-e (`ind_nfe`), então o contador não consegue escolhê-lo. O modelo perde `p_red_bc`.
19. Base do IBS/CBS (`vBC`) continua o valor da operação (vProd − vDesc + frete + seguro + outros), como hoje.
    Se o contador disser que ICMS/PIS/COFINS saem da base, vira um campo do contador. Conferir com o contador.
20. Alíquotas: as da empresa valem para todos; o produto pode ter `p_ibs_uf`, `p_ibs_mun`, `p_cbs` próprios
    (preenchido vale para ele, inclusive 0).
21. Redução (`gRed`): `pRedAliq` = `p_red_ibs` (IBS UF e Mun) / `p_red_cbs` (CBS) do cClassTrib;
    `pAliqEfet = p × (1 − pRedAliq/100)` com 4 casas; valor = vBC × pAliqEfet / 100.
22. Diferimento (`gDif`): `p_dif_ibs_uf`, `p_dif_ibs_mun`, `p_dif_cbs` do contador (obrigatórios quando o CST tem gDif);
    `vDif = valor × pDif/100` e o `vIBSUF`/`vIBSMun`/`vCBS` informado é o valor **menos** o vDif. Conferir com o contador.
23. Tributação regular (`gTribRegular`): `reg_cst` e `reg_cclasstrib` do contador (cClassTrib do CST regular, válido
    na NF-e, CST com gIBSCBS); alíquota efetiva regular = alíquota da empresa × (1 − pRed do código regular).
24. Crédito presumido (`gCredPresOper`): código da tabela `ccredpres` (válido na NF-e e vigente na data da nota);
    `vBCCredPres` = vBC do item; percentuais IBS/CBS do contador conforme `ind_gIBSCredPres`/`ind_gCBSCredPres`;
    o contador marca "condição suspensiva" (sai `vCredPresCondSus` em vez de `vCredPres`); quando `ind_dec_pag` = 1,
    o contador marca a declaração e sai o texto fixo do leiaute em `xDecPag`. Conferir com o contador.
25. Doação (`indDoacao`): cClassTrib com `ind_doacao` 1 → sai sempre; 2 → o contador marca; 0 → não pode marcar.
26. Regime Normal: CST e cClassTrib do IBS/CBS passam a ser exigidos no produto (antes só na emissão) — produto sem
    eles fica Pendente. Simples/MEI: a tela avisa que o IBS/CBS ainda não sai na nota; campos preenchidos são conferidos.
27. `IBSCBSTot` pelas somas reais dos itens (vDif, vCredPres, vCredPresCondSus); `vDevTrib` é a soma real, hoje
    sempre 0 porque devolução é parte 3; `gMono` não sai. O vNF não muda (o IBS/CBS não soma no vNF em 2026).
28. DANFE não muda na 2b (o leiaute do DANFE para IBS/CBS fica para quando houver modelo oficial); a tela da nota
    mostra IBS e CBS nos totais quando maiores que zero. Pendência.
29. `tpRegimeIBSCBS` (grupo emit, logo depois do CRT) não é gerado — é da operação (parte 3).
30. cClassTrib cujas colunas oficiais pedem um grupo fora da 2b (`ind_gEstornoCred`, `ind_gMonoPadrao`, `ind_gMonoReten`,
    `ind_gMonoRet`, `ind_gpBioDiferenca` = 1) é "ainda não é gerado", como o CST 620 (decisão 17): o produto fica Pendente e a
    nota não sai, com a mensagem do cClassTrib. Hoje: 200054, 410026 e 410030 (estorno de crédito) e os 620001–620006.
