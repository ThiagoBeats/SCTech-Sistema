# NF-e completa, parte 2a — ICMS, IPI, PIS/COFINS, campos do produto e totais: plano de execução

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O produto fiscal guarda tudo que o leiaute pede para ICMS (todos os grupos), IPI, PIS/COFINS (com ST), DIFAL e `det/prod`; um único núcleo calcula; o XML, o `ICMSTot`, o `vNF`, a tela da nota e o DANFE usam esse resultado.

**Architecture:** Um gerador lê o XSD oficial e escreve o mapa de grupos (tags na ordem, obrigatoriedade, conjuntos "tudo ou nada", enumerações); `js/nfe-grupos-core.js` embrulha o mapa e descreve os campos do produto. `js/nfe-calculo-core.js` calcula cada item uma vez e devolve valores **indexados pelo nome da tag do XML**; `js/nfe-xml-impostos-core.js` percorre o mapa e emite as tags na ordem do XSD (genérico, sem um `if` por grupo). O formulário do produto também é montado a partir do mapa.

**Tech Stack:** HTML/JS sem build, localStorage, módulos UMD puros testados com `node --test`, XSD offline via `servidor/nfe-xsd.js` (`validar`), Playwright fora do repo (`tests/e2e/README.md`).

**Spec:** `docs/superpowers/specs/2026-12-20-nfe-completa-p2-produto-fiscal-design.md` (autoridade). Esboço do XSD: `docs/superpowers/referencias/nfe-xsd-imposto-prod-total.md`; em dúvida vale o XSD em `servidor/schemas/nfe`. **Fora deste plano (parte 2b):** IBS/CBS completo. Em 2a o IBS/CBS continua exatamente como hoje (`ibsCbsItem`), só passa a usar `calculo.op` como base.

## Global Constraints

- **Nunca presumir.** Campo opcional do XSD só sai no XML se o contador preencheu; nenhum zero constante (some `modBC` fixo `3`, os zeros do `PISOutr`, os zeros de `ICMSTot`). Tipos `…Opc` do XSD não aceitam zero: zero informado vira pendência `"… não pode ser 0; deixe em branco se não se aplica."`. Nenhum código, alíquota, base ou fórmula é escolhido pelo sistema.
- Mensagens pt-BR exatas. Pendência de campo: `"<Seção>: informe <rótulo> (<tag>)."` (ex.: `"ICMS: informe a modalidade da base de cálculo (modBC)."`). Conjunto incompleto: `"<Seção>: <rótulo> (<tag>) exige <rótulo> (<tag>); preencha os dois ou deixe os dois em branco."`. Grupo não gerado: `"<Seção> <código> — <descrição oficial> ainda não é gerado pelo sistema."` (mesmo estilo de hoje). DIFAL ausente: `"Produto fiscal \"<nome>\": informe o DIFAL para a UF de destino <UF>."`
- Testes nunca acessam internet nem SEFAZ. Todo grupo de XML novo tem teste offline validado com `validar(comAssinatura(xml, chave), 'nfe')` de `servidor/nfe-xsd.js` (helpers `comAssinatura`/`noXsd` já existem em `tests/nfe-xml-core.test.js`; mover para `tests/nfe-xsd-ajuda.js` na Task 6 e reutilizar).
- **Assinatura do contador**: o item migrado sem nenhum campo novo preenchido tem assinatura **idêntica** à de hoje (mesmos nomes legados `icms_cod`, `icms_aliq`, `icms_red_bc`, `cred_sn`, `pis_cst`, `pis_aliq`, `cofins_cst`, `cofins_aliq`, na mesma ordem). Campo novo só entra na assinatura quando preenchido. Produto conferido nunca troca de código sozinho: se o grupo passa a exigir algo antes presumido, vira "Pendente" com a mensagem do campo e o código gravado não muda.
- Valores do produto continuam **texto** (vírgula aceita); booleanos só `ipi.usa`, `ipi_na_base`, `excluir_icms`. Dinheiro em **centavos inteiros**; `arred = x => Math.round(x + 1e-9)`, arredonda por item; total = soma dos itens.
- Erros com **código estruturado** `{ codigo, campo, mensagem }`; some o filtro por regex de mensagem em `nota-pedido-core.js`.
- Editar arquivos em utf8 preservando CRLF (scripts Node com `'utf8'`, ou Edit/Write e depois conferir `file`); **nunca `sed -i`**. Arquivos novos em CRLF. Nenhuma dependência nova.
- Cache-bust final `?v=20261249a` → `?v=20261250a` em todos os html raiz, `js/nfse-emissao.js` e `tests/e2e/nfse-diagnostico.spec.js` (inclusive asserções) — só na Task 12.
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Não fazer push.
- Rodar a suíte inteira (`npm test`) ao fim de cada task; tudo que a task quebrar em outros testes é corrigido na própria task.

## Review Focus

1. Produto antigo já conferido: CSOSN 102, CST 40/60 e CST 00 com `modBC` ausente (antes fixo 3) — os dois primeiros continuam conferidos (assinatura igual); o CST 00/20/90/PISOutr 49/99 viram "Pendente" com a mensagem do campo, sem trocar o código gravado — Tasks 2 e 3.
2. Zero em campo `…Opc` (`pFCP`, `pMVAST`, `pRedBCST`, `pST`…): pendência com a frase exata, e o XML nunca sai com `0.0000` onde o contador não informou — Tasks 3 e 6.
3. Venda interestadual a consumidor final sem IE (idDest 2, indFinal 1, indIEDest 9) com produto sem DIFAL: bloqueia com a mensagem; a mesma venda a contribuinte com IE usa o bloco interno sem DIFAL (comportamento de hoje) — Tasks 5, 7 e 9.
4. Trocar o CST/CSOSN no formulário: o que o novo grupo não pede é limpo ao salvar (valor velho não entra na assinatura nem no XML), em 390 px e no tema escuro — Task 10.
5. `unidade_trib` diferente de `unidade` sem `fator_trib`: pendência no produto e bloqueio na emissão (antes mandava `qTrib = qCom`, errado); com fator, `qTrib = qCom × fator` e `vUnTrib = vProd ÷ qTrib` — Tasks 3, 5 e 7.

---

## Mapa de arquivos

- Criar `tools/tabelas-fiscais/gerar-grupos.js` → gera `js/nfe-grupos-xsd.js` (GERADO, não editar). `gerar-xsd.js` passa a exportar `analisarXml`, `percorrer`, `montarContexto`, `enumeracoes`, `descricaoDe`.
- Criar `js/nfe-grupos-core.js` (mapa + campos do bloco + enumerações), `js/nfe-calculo-core.js` (cálculo único), `js/nfe-xml-impostos-core.js` (XML genérico de ICMS/IPI/PIS/COFINS/ST/UFDest/ICMSTot).
- Modificar `js/produtos-fiscais-core.js` (modelo, migração, assinatura, pendências), `js/nfe-xml-core.js`, `js/nota-pedido-core.js`, `js/nota-pedido.js`, `js/produtos-fiscais.js`, `js/danfe-core.js`, os html que carregam esses scripts.
- Testes novos: `tests/nfe-grupos-core.test.js`, `tests/nfe-calculo-core.test.js`, `tests/nfe-xml-impostos-core.test.js`, `tests/e2e/produtos-fiscais-icms.spec.js`, `tests/e2e/nota-st-difal.spec.js`; ajustes em `tests/produtos-fiscais-core.test.js`, `tests/nfe-xml-core.test.js`, `tests/nota-pedido-core.test.js`, `tests/danfe-core.test.js`, `tests/tabelas-fiscais-teste.js` (carregar também `mod_bc`, `mod_bc_st`, `mot_des_icms`, `uf`) e e2e que gravam `icms_cod` (`grep -l icms_cod tests/e2e`).

## Modelo de dados e convenções (usado por todas as tasks)

Item novo (todos texto): `gtin, gtin_trib, cbarra, fator_trib, nve (array de ≤8), extipi, ind_escala, cnpj_fab, inf_ad_prod` além dos atuais. `gtin_trib` (decisão do plano) só é oferecido quando `unidade_trib` ≠ `unidade`; `cEANTrib` = `gtin` se as unidades forem iguais, senão `gtin_trib`, senão `SEM GTIN`.

`icms` (interno, obrigatório), `icms_inter` (opcional), `icms_uf` (`{ 'SP': bloco }`) têm o mesmo **bloco**: `cod, mod_bc, p_mva, v_pauta, p_icms, p_red_bc, cbenef_rbc, p_cred_sn, p_icms_proprio_st, p_fcp, p_dif, p_fcp_dif, mot_des, ind_deduz_des, p_des, base_des ('operacao'|'reduzida'), formula_des ('fora'|'dentro'), mod_bc_st, p_mva_st, p_red_bc_st, v_pauta_st, p_icms_st, p_fcp_st, mot_des_st, p_des_st, v_bc_st_ret_un, p_st, v_icms_substituto_un, v_icms_st_ret_un, p_fcp_st_ret, p_red_bc_efet, p_icms_efet, ad_rem, ad_rem_reten, ad_rem_ret, p_red_ad_rem, mot_red_ad_rem, p_dif_mono, grupo_especial ('', 'part', 'st_repasse'), p_bc_op, uf_st, v_bc_st_dest_un, v_icms_st_dest_un, p_icms_uf_dest, p_fcp_uf_dest, p_icms_inter, difal_base ('unica'|'dupla'), ipi_na_base (bool), cbenef, gcred (≤4 `{ codigo, p }`)`. `ipi = { usa, cst, enq, tipo ('aliq'|'unid'), aliq, v_unid, c_selo, q_selo, cnpj_prod }`. `pis`/`cofins = { cst, tipo ('aliq'|'qtde'), aliq, v_aliq_prod, excluir_icms (bool), st: { usa, tipo, aliq, v_aliq_prod, ind_soma } }`.

Chave do valor calculado = **nome da tag do XSD** (`vBC`, `vICMSST`, `pFCPST`…). Dinheiro = centavos (inteiro); taxa = `Number` em %; quantidade = `Number`; enum = string. O formatador do XML decide casas pelo `tipo` do XSD que o mapa traz (`TDec_1302` → 2 casas; `TDec_0302a04*` → 4; `TDec_1104*`/`TDec_1204*` → 4; `pICMSInter` → `'12.00'`).

---

### Task 1: Mapa de grupos gerado do XSD + enumerações pequenas

**Files:**
- Create: `tools/tabelas-fiscais/gerar-grupos.js`, `js/nfe-grupos-xsd.js` (gerado), `js/nfe-grupos-core.js`
- Modify: `tools/tabelas-fiscais/gerar-xsd.js` (só `module.exports`)
- Test: `tests/nfe-grupos-core.test.js`

**Interfaces:**
- Produces `NfeGruposXsd` (UMD, gerado): `{ meta:{gerado_em, fonte}, grupos: { <NomeDoGrupo>: { nos: No[] } }, enums: { motDesICMS: { <Grupo>: string[] }, motDesICMSST: string[], indDeduzDeson: string[], pICMSInter: string[], indSomaPISST: string[], indEscala: string[], motRedAdRem: string[] } }`. Grupos: `ICMS00 ICMS02 ICMS10 ICMS15 ICMS20 ICMS30 ICMS40 ICMS51 ICMS53 ICMS60 ICMS61 ICMS70 ICMS90 ICMSPart ICMSST ICMSSN101 ICMSSN102 ICMSSN201 ICMSSN202 ICMSSN500 ICMSSN900 IPITrib IPINT PISAliq PISQtde PISNT PISOutr PISST COFINSAliq COFINSQtde COFINSNT COFINSOutr COFINSST ICMSUFDest ICMSTot`. `No = { tag, tipo (nome do tipo XSD), min (0|1), opc (tipo termina em "Opc"), enum?: string[], conj: string[] (ids "c1","c1.2" do mais externo ao mais interno; [] = fora de conjunto), escolha?: { id, ramo } }`.
- Produces `NfeGruposCore` (UMD, escrito à mão):
  - `grupoDoCodigo(cod: string, tabela: 'cst'|'csosn', especial: ''|'part'|'st_repasse') -> string|null` (nome do grupo; lê `grupos` de `cst_icms`/`csosn`; `part` só vale para CST 10/20/90 → `ICMSPart`; `st_repasse` só para 41/60 → `ICMSST`; combinação inválida → `null`).
  - `nos(grupo: string) -> No[]`, `tagsDoGrupo(grupo) -> string[]`, `conjuntos(grupo) -> { [id]: string[] }` (tags de cada conjunto, incluindo as dos conjuntos internos).
  - `opcoes(enumNome: 'mod_bc'|'mod_bc_st'|'mot_des_icms'|'mot_des_icms_st'|'ind_deduz_des'|'p_icms_inter'|'uf'|'origem', grupo?: string) -> {v, l}[]` (`mot_des_icms` filtrado pelo subconjunto do grupo; descrições vêm da tabela `mot_des_icms` pelo código; `ind_deduz_des`: `0`/`1` com descrição do XSD; `p_icms_inter`: `4.00|7.00|12.00`).
  - `CAMPOS_BLOCO: CampoBloco[]` com `{ campo, rotulo, tag, tipo ('pct'|'money'|'texto'|'enum'|'bool'|'uf'), enum?, tags[], soGrupos?, exceto?, dependeDe?: { campo, valores[] }, secao }` e `camposDoBloco(grupo: string, bloco?: object) -> (CampoBloco & { obrigatorio: boolean, conj: string|null })[]` (campos que o grupo escolhido mostra, já com `dependeDe` resolvido contra `bloco`).
  - `formatar(tipo: string, valor) -> string` (formatador único usado pelo XML).

- [ ] **Step 1: Escrever os testes de `tests/nfe-grupos-core.test.js`**

```js
test('ICMS10: ordem das tags e conjuntos tudo-ou-nada vêm do XSD', () => {
    assert.deepStrictEqual(G.tagsDoGrupo('ICMS10'), ['orig','CST','modBC','vBC','pICMS','vICMS','vBCFCP','pFCP','vFCP','modBCST','pMVAST','pRedBCST','vBCST','pICMSST','vICMSST','vBCFCPST','pFCPST','vFCPST','vICMSSTDeson','motDesICMSST']);
    const c = G.conjuntos('ICMS10');
    assert.deepStrictEqual(Object.values(c).map(x => x.join()).sort(), ['vBCFCP,pFCP,vFCP','vBCFCPST,pFCPST,vFCPST','vICMSSTDeson,motDesICMSST'].sort());
});
test('ICMS00: FCP é só pFCP+vFCP (sem vBCFCP); pFCP é Opc', () => { /* conj = ['pFCP','vFCP']; nos(...).find(pFCP).opc === true */ });
test('ICMS90: conjuntos aninhados', () => { /* vICMSOp,pDif,vICMSDif dentro do conjunto externo que começa em modBC; conj de vICMSOp tem 2 ids */ });
test('grupoDoCodigo', () => {
    assert.strictEqual(G.grupoDoCodigo('00','cst',''), 'ICMS00');
    assert.strictEqual(G.grupoDoCodigo('41','cst',''), 'ICMS40');
    assert.strictEqual(G.grupoDoCodigo('41','cst','st_repasse'), 'ICMSST');
    assert.strictEqual(G.grupoDoCodigo('10','cst','part'), 'ICMSPart');
    assert.strictEqual(G.grupoDoCodigo('00','cst','part'), null);
    assert.strictEqual(G.grupoDoCodigo('203','csosn',''), 'ICMSSN202');
});
test('subconjuntos de motDesICMS por grupo (do XSD, não digitados)', () => {
    assert.deepStrictEqual(G.opcoes('mot_des_icms','ICMS30').map(o => o.v), ['6','7','9']);
    assert.deepStrictEqual(G.opcoes('mot_des_icms','ICMS20').map(o => o.v), ['3','9','10','11','12']);
    assert.deepStrictEqual(G.opcoes('mot_des_icms','ICMS40').map(o => o.v), ['1','3','4','5','6','7','8','9','10','11','16','90']);
    assert.deepStrictEqual(G.opcoes('mot_des_icms_st').map(o => o.v), ['3','9','12']);
    assert.deepStrictEqual(G.opcoes('p_icms_inter').map(o => o.v), ['4.00','7.00','12.00']);
});
test('camposDoBloco: ICMS10 pede modBCST; p_mva_st só com mod_bc_st=4; v_pauta só com mod_bc 1 ou 2', () => { /* ... */ });
test('PISOutr: dois ramos de escolha (vBC+pPIS | qBCProd+vAliqProd); IPITrib idem (vBC+pIPI | qUnid+vUnid)', () => { /* escolha.ramo */ });
test('arquivo gerado está em dia com o XSD do repositório', () => { /* extrair() atual deepEqual js/nfe-grupos-xsd.js */ });
test('formatar', () => { /* ('TDec_1302',1800)->'18.00'; ('TDec_0302a04Opc',2)->'2.0000'; ('TDec_1104',3)->'3.0000'; ('TDec_1302',0)->'0.00' */ });
```

- [ ] **Step 2: Rodar `node --test tests/nfe-grupos-core.test.js` — FAIL (módulos não existem).**
- [ ] **Step 3: Gerador.** `gerar-grupos.js` reutiliza o parser exportado por `gerar-xsd.js`, percorre `det/imposto` (ICMS, IPI, PIS…COFINSST, ICMSUFDest) e `total/ICMSTot` e achata `xs:sequence/xs:choice` em `nos` (cada `xs:sequence minOccurs=0` vira um id de conjunto; cada `xs:choice` com ramos em sequência vira `escolha`). Falha sem escrever arquivo se faltar grupo da lista acima. Segue o cabeçalho `// GERADO por tools/tabelas-fiscais/gerar-grupos.js — nao editar a mao`, UMD, saída determinística, e o padrão de `gerar-xsd.js` (`--local` ignorado: só lê `servidor/schemas/nfe`). Rodar `node tools/tabelas-fiscais/gerar-grupos.js`.
- [ ] **Step 4: `nfe-grupos-core.js`.** `CAMPOS_BLOCO` com os campos do bloco (lista em "Modelo de dados"), rótulo em português e tag entre parênteses no texto exibido (`rotulo + ' (' + tag + ')'`). Regras que o plano fixa: `p_mva` aparece com `modBC` ∈ {0}; `v_pauta` com `modBC` ∈ {1,2}; `p_mva_st` com `modBCST` = 4; `v_pauta_st` com `modBCST` ∈ {0,1,2,3,5}; `p_icms_proprio_st` quando o grupo tem `vICMSST` e **não** tem `pICMS` (30, SN201/202); `p_des`, `base_des`, `formula_des` quando o grupo tem `vICMSDeson`; `p_des_st` quando tem `vICMSSTDeson`; `p_dif_mono` (tag `pDif`) só em `ICMS53` e `p_dif` exceto `ICMS53`; campos de ST retida pelas tags `vBCSTRet…vICMSEfet`; `ad_rem*` pelas tags `adRemICMS*`; `grupo_especial`, `p_bc_op`, `uf_st`, `v_bc_st_dest_un`, `v_icms_st_dest_un` só em `ICMSPart`/`ICMSST`; DIFAL e `ipi_na_base` ficam fora de `camposDoBloco` (são pedidos pela seção, Task 10). `obrigatorio` = tag `min 1` fora de conjunto e **entrada do contador** (tags calculadas — `vBC`, `vICMS`, `vBCST`… — nunca são campos); campo dentro de conjunto é obrigatório quando outro campo do mesmo conjunto está preenchido (regra aplicada na Task 3).
- [ ] **Step 5: Rodar os testes novos — PASS; `npm test` — PASS.**
- [ ] **Step 6: Commit** `feat(nfe): mapa de grupos gerado do XSD oficial`.

---

### Task 2: Modelo do produto, migração e assinatura compatível

**Files:**
- Modify: `js/produtos-fiscais-core.js` (`normalizarItem`, `CAMPOS_ASSINATURA`, `assinatura`, remover `ICMS_ALIQ/ICMS_RED/ICMS_CRED/ST_*/IPI_ALIQ`, `temST`)
- Test: `tests/produtos-fiscais-core.test.js`

**Interfaces:**
- Consumes: Task 1 (`NfeGruposCore.CAMPOS_BLOCO` para a lista de campos do bloco).
- Produces: `normalizarItem(x)` devolve o modelo novo (blocos `icms`, `icms_inter`, `icms_uf`, `ipi`, `pis`, `cofins` completos, strings vazias nos campos ausentes) e **continua lendo** os campos planos legados (`icms_cod`, `icms_aliq`→`icms.p_icms`, `icms_red_bc`→`icms.p_red_bc`, `cred_sn`→`icms.p_cred_sn`, `pis_cst/pis_aliq`, `cofins_cst/cofins_aliq`: CST `03` → `v_aliq_prod`, demais → `aliq`) quando o bloco novo não existe; a saída **não** tem mais as chaves planas. `blocoVazio() -> Bloco`. `assinatura(item) -> string`. `produtoSemPlanos` não existe: consumidores leem `item.icms.cod`, `item.pis.cst` etc.

- [ ] **Step 1: Testes** (todos em `tests/produtos-fiscais-core.test.js`):
  - `migração: item plano antigo vira blocos` — `normalizarItem({ id:'a', icms_cod:'00', icms_aliq:'18', pis_cst:'03', pis_aliq:'0,5', ... })` → `icms.cod==='00'`, `icms.p_icms==='18'`, `pis.v_aliq_prod==='0,5'`, `pis.aliq===''`, e sem `icms_cod` na saída.
  - `assinatura idêntica à de hoje sem campo novo` — fixture CST 20 (`icms_cod '20', icms_aliq '18', icms_red_bc '50'`, `ipi {usa:true,cst:'50',enq:'999',aliq:'10'}`, PIS 01 `1,65`, COFINS 03 `0,5`, `ibscbs_cst '000'`, `cclasstrib '000001'`, `cativ_sn '01'`) com a string **literal** esperada, copiada da assinatura que o código atual gera para esse item (gerar com `git stash` do código novo ou colar o literal produzido por `main`); o teste compara `assinatura()` novo com o literal. Idem CSOSN 101 (`cred_sn '2,5'`).
  - `assinatura: campo novo entra só quando preenchido` — mesmo item + `icms.p_fcp='2'` → assinatura = literal + `'|icms.p_fcp=2'`; `gtin`, `icms_uf.SP.cod`, `ipi.tipo` idem (ordem fixa: campos novos na ordem de `CAMPOS_ASSINATURA_NOVOS`, UFs em ordem alfabética).
  - `normalizarItem descarta chave desconhecida e limita nve a 8 e gcred a 4`.
  - `sincronizar / novoAvulso / salvarItem seguem funcionando` (testes existentes).
- [ ] **Step 2: Rodar — FAIL.**
- [ ] **Step 3: Implementar.** `assinatura` = as linhas legadas (mesmos nomes e ordem de `CAMPOS_ASSINATURA` de hoje, valores lidos dos blocos: `icms_cod ← icms.cod`, `pis_aliq ← pis.cst==='03' ? pis.v_aliq_prod : pis.aliq`, …) + linhas novas só para valor não vazio (booleano só quando `true`). Remover `temST` e as constantes duplicadas (quem usa será ajustado nas Tasks 3 e 9; até lá manter a suíte verde adaptando as asserções que liam campos planos).
- [ ] **Step 4: Rodar `npm test` — PASS.** Ajustar fixtures dos outros testes só no que quebrar por causa da forma da saída (não por regra nova — regras novas entram na Task 3).
- [ ] **Step 5: Commit** `feat(produtos-fiscais): modelo em blocos, migração e assinatura compatível`.

---

### Task 3: Validação por grupo, erros estruturados e tabelas do item

**Files:**
- Modify: `js/produtos-fiscais-core.js` (`pendenciasProprias`, `tabelasDoRegime`, `tabelasDoItem`, novo `pendenciasDetalhe`)
- Test: `tests/produtos-fiscais-core.test.js`, `tests/tabelas-fiscais-teste.js`

**Interfaces:**
- Consumes: Tasks 1 e 2.
- Produces: `pendenciasDetalhe(item, estado, regime, op) -> { codigo: string, campo: string, mensagem: string }[]`; `pendencias(...)` = `pendenciasDetalhe(...).map(x => x.mensagem)` (mesma assinatura de hoje). Códigos: `tabela_ausente`, `codigo_inexistente`, `codigo_fora_de_vigencia`, `cst_fora_do_regime`, `cst_cclasstrib_incompativel`, `cclasstrib_fora_da_nfe`, `campo_obrigatorio`, `conjunto_incompleto`, `zero_nao_permitido`, `formato`, `fator_trib`, `ainda_nao_gerado`, `vinculo`, `material`, `regime`. Para código de tabela, `codigo_inexistente` quando `TC.obter(nome, cod)` é nulo, senão `codigo_fora_de_vigencia`. Constante exportada `CODIGOS_TABELA = ['codigo_inexistente','codigo_fora_de_vigencia','cst_cclasstrib_incompativel','cclasstrib_fora_da_nfe']`. `tabelasDoRegime` passa a incluir `mod_bc`, `mod_bc_st`, `mot_des_icms` e **as duas** tabelas `cst_icms` e `csosn` (pendência da parte 1); `tabelasDoItem` inclui `mod_bc`/`mod_bc_st`/`mot_des_icms` só quando algum bloco do item usa o campo.

- [ ] **Step 1: Testes** (cada um com a mensagem exata):
  - `CST 00 sem modBC` → `'ICMS: informe a modalidade da base de cálculo (modBC).'`, código `campo_obrigatorio`; com `mod_bc:'3'` e `p_icms:'18'` → sem pendência.
  - `CST 00: p_fcp preenchido sem outro campo do conjunto` — o conjunto do ICMS00 é só `pFCP+vFCP` (vFCP é calculado), logo `p_fcp:'2'` sozinho **vale**; `p_fcp:'0'` → `'ICMS: o percentual do FCP (pFCP) não pode ser 0; deixe em branco se não se aplica.'` (`zero_nao_permitido`).
  - `CST 10 exige ST` — sem `mod_bc_st`: `'ICMS: informe a modalidade da base de cálculo do ST (modBCST).'`; `mod_bc_st:'4'` sem `p_mva_st`: `'ICMS: informe a margem de valor agregado do ST (pMVAST).'`; `p_red_bc_st:'0'` → pendência de zero.
  - `CST 30 / CSOSN 201 sem p_icms_proprio_st` → `'ICMS: informe o ICMS próprio usado para deduzir do ST (alíquota).'`.
  - `desoneração: conjunto` — CST 40 com `p_des:'12'` e sem `mot_des`: `'ICMS: o percentual da desoneração exige o motivo da desoneração (motDesICMS); preencha os dois ou deixe os dois em branco.'`; `mot_des:'2'` (fora do subconjunto do grupo) → `codigo_inexistente`-like `'ICMS: motivo da desoneração 2 não é aceito no CST 40.'` (`formato`).
  - `ICMS90 conjunto externo` — só `p_icms:'18'` → falta `modBC`; vazio total → válido.
  - `grupo_especial: part` com CST 10 exige `p_bc_op` e `uf_st` e os campos de ST; `part` com CST 00 → `'ICMS: a partilha (ICMSPart) só existe nos CST 10, 20 e 90.'`.
  - `bloco por UF` — `icms_uf.SP` com `p_icms` e sem `cod` → `'ICMS para SP: escolha o CST do ICMS.'`; `icms_inter` vazio (sem nenhum campo) não gera pendência.
  - `IPI`: `usa` + CST 50 sem `tipo` → `'IPI: escolha se o IPI é por alíquota ou por unidade (tipo).'`; `tipo:'unid'` exige `v_unid`; IPINT (CST 01) sem nada além de `enq` é válido; `enq` fora de `^\d{3}$` → `formato`; `c_selo`/`q_selo`/`cnpj_prod` só formato.
  - `PIS/COFINS`: CST 01 sem `aliq` → `'PIS: informe o percentual de PIS (pPIS).'`; 03 sem `v_aliq_prod`; **99 sem `tipo`** → `'PIS: escolha alíquota ou valor por unidade (tipo).'` (antes saía com zeros); 04–09 sem campos válido; `st.usa` sem `tipo` pendente; `st.v_aliq_prod:'0'` e `st.aliq:'0'` são aceitos (tipos sem `Opc`).
  - `det/prod`: `unidade_trib:'M2'`, `unidade:'UN'` sem `fator_trib` → `'Informe o fator de conversão da unidade tributável (quantas M2 há em 1 UN).'` (`fator_trib`); `gtin` fora de 8/12/13/14 dígitos → `formato`; `nve:['AB12']` → `formato`; `extipi:'1'` → `formato`; `ind_escala`/`cnpj_fab` sem CEST → `'CEST: informe o CEST para usar indicador de escala e CNPJ do fabricante.'`; `cbenef` fora do padrão `[!-ÿ]{8}|[!-ÿ]{10}|SEM CBENEF` → `formato`; `gcred` com `codigo` de tamanho ≠ 8/10 → `formato`.
  - `cod existe na outra tabela` (regime pede CSOSN) segue com a dica de hoje.
  - `tabelasDoRegime('simples')` contém `csosn`, `cst_icms`, `mod_bc`, `mot_des_icms`.
- [ ] **Step 2: Rodar — FAIL.**
- [ ] **Step 3: Implementar** `pendenciasDetalhe` percorrendo `NfeGruposCore.camposDoBloco(grupo, bloco)` para `icms`, depois `icms_inter` e cada `icms_uf[UF]` que tenham qualquer campo preenchido (prefixo da seção: `'ICMS'`, `'ICMS interestadual'`, `'ICMS para <UF>'`). Regra de conjunto: se algum campo de entrada do conjunto está preenchido, todos os outros de entrada do mesmo conjunto passam a obrigatórios (mensagem de conjunto incompleto, citando o preenchido e o faltante). `…Opc` = `No.opc` do mapa. Atualizar `tabelasDoItem`/`tabelasDoRegime` e `tests/tabelas-fiscais-teste.js` (`carregar` com as tabelas novas). Remover `temST`.
- [ ] **Step 4: Rodar `npm test` — PASS** (ajustar fixtures de outros testes que usam CST 00/20/90/PIS 49/99 conferidos: acrescentar `mod_bc:'3'`, `pis.tipo/aliq`… — é a regra nova funcionando).
- [ ] **Step 5: Commit** `feat(produtos-fiscais): validação por grupo com erros estruturados`.

---

### Task 4: Núcleo de cálculo — ICMS (todos os grupos)

**Files:**
- Create: `js/nfe-calculo-core.js`
- Test: `tests/nfe-calculo-core.test.js`

**Interfaces:**
- Consumes: Tasks 1 e 2.
- Produces (UMD `NfeCalculoCore`): `valorOperacao(linha: { valor, desconto, frete?, seguro?, outros? }) -> number` (`valor − desconto + frete + seguro + outros`, centavos); `calcularIcms(bloco: Bloco, ctx: { grupo: string, origem: string, op: number, qTrib: number, qCom: number, vIPI: number }) -> { grupo, valores: { [tag]: number|string }, extras: { deduzDeson: boolean }, erros: Erro[] }`. `Erro = { codigo, campo, mensagem }`. Só as tags que o contador preencheu (ou que o cálculo deriva de campo preenchido) entram em `valores`; todas as tags de conjunto saem completas ou nenhuma.

Números conferidos à mão (op = `valor` = 10000 centavos, `qTrib = qCom = 1`, salvo indicação). Rodar na ordem; **não ajustar o valor esperado**:

- [ ] **Step 1: Testes** — `calcularIcms` por caso:

| Caso | Bloco (resumo) | Esperado em `valores` |
|---|---|---|
| ICMS00 mod 3 | `mod_bc:3 p_icms:18` | `vBC 10000, pICMS 18, vICMS 1800`; com `p_fcp:2` → `pFCP 2, vFCP 200` e **sem** `vBCFCP` |
| ICMS00 MVA | `mod_bc:0 p_mva:20 p_icms:18` | `vBC 12000, vICMS 2160` |
| ICMS00 pauta | `mod_bc:1 v_pauta:'50,00' p_icms:12`, `qTrib 3` | `vBC 15000, vICMS 1800` |
| ICMS20 | `mod_bc:3 p_red_bc:50 p_icms:18` | `vBC 5000, vICMS 900` |
| Deson ICMS20 (`p_des:12`, `mot_des:9`) | `fora`+`operacao` | `vICMSDeson 1200`; `fora`+`reduzida` → `600`; `dentro`+`operacao` → `1364`; `dentro`+`reduzida` → `682`; `vICMS` continua `900` |
| ICMS40 deson | `p_des:12 base_des:operacao formula_des:fora mot_des:7 ind_deduz_des:1` | `vICMSDeson 1200, motDesICMS 7, indDeduzDeson 1`, `extras.deduzDeson true`; sem `ind_deduz_des` → **sem** tag `indDeduzDeson` e `deduzDeson false` |
| ICMS10 MVA | `mod_bc:3 p_icms:18 mod_bc_st:4 p_mva_st:40 p_icms_st:18` | `vBCST 14000, vICMSST 720`; com `p_fcp_st:2` → `vBCFCPST 14000, vFCPST 280`; com `p_fcp:1` → `vBCFCP 10000, vFCP 100` |
| ICMS10 com IPI | idem, `vIPI 1000` | `vBCST 15400, vICMSST 972`; com `ipi_na_base` → `vBC 11000, vICMS 1980, vICMSST 792` |
| ST valor da operação | `mod_bc_st:6 p_icms_st:25` | `vBCST 10000, vICMSST 700`; com `p_red_bc_st:20` → `vBCST 8000, vICMSST 200` |
| ST MVA+redução | `mod_bc_st:4 p_mva_st:40 p_red_bc_st:20` | `vBCST 11200, vICMSST 216` |
| ST pauta | `mod_bc_st:5 v_pauta_st:'120,00' p_icms_st:18`, `valor 20000 qTrib 2` | `vBCST 24000, vICMSST 720` (próprio 3600) |
| ST negativo | `mod_bc_st:6 p_icms_st:12` | `vBCST 10000, vICMSST 0` (nunca negativo) |
| ICMS30 | `mod_bc_st:4 p_mva_st:40 p_icms_st:18 p_icms_proprio_st:18` | `vBCST 14000, vICMSST 720`, sem `vICMS` |
| SN201 | idem + `p_cred_sn:2.5` | `vICMSST 720, vCredICMSSN 250` |
| ICMS51 dif. | `mod_bc:3 p_icms:18 p_dif:50` | `vBC 10000, vICMSOp 1800, pDif 50, vICMSDif 900, vICMS 900`; com `p_fcp:2 p_fcp_dif:50` → `vBCFCP 10000, vFCP 200, pFCPDif 50, vFCPDif 100, vFCPEfet 100`; bloco vazio → só `orig, CST` |
| ICMS60 retida | `valor 30000, qCom 3`: `v_bc_st_ret_un:'40,00' p_st:18 v_icms_substituto_un:'5,40' v_icms_st_ret_un:'7,20' p_fcp_st_ret:2 p_red_bc_efet:10 p_icms_efet:18` | `vBCSTRet 12000, pST 18, vICMSSubstituto 1620, vICMSSTRet 2160, vBCFCPSTRet 12000, pFCPSTRet 2, vFCPSTRet 240, pRedBCEfet 10, vBCEfet 27000, pICMSEfet 18, vICMSEfet 4860` |
| Partilha | CST 10 `part`: `p_bc_op:50 uf_st:SP` + ICMS/ST do ICMS10 | `pBCOp 50, UFST SP` além dos de ICMS10 |
| ICMSST repasse | CST 60 `st_repasse`, `qCom 3`: `v_bc_st_dest_un:'45,00' v_icms_st_dest_un:'8,10'` + retida do caso acima | `vBCSTDest 13500, vICMSSTDest 2430` |
| Monofásico | `qTrib 3`: 02 `ad_rem:'1,2'` | `qBCMono 3, adRemICMS 1.2, vICMSMono 360`; 53 com `p_dif_mono:50` → `vICMSMonoOp 360, pDif 50, vICMSMonoDif 180, vICMSMono 180`; 15 + `ad_rem_reten:'0,5'` → `vICMSMono 360, qBCMonoReten 3, vICMSMonoReten 150` (e `p_red_ad_rem:10 mot_red_ad_rem:1` passam adiante sem recalcular); 61 `ad_rem_ret:'0,5'` → `qBCMonoRet 3, vICMSMonoRet 150` |
| Simples | CSOSN 101 `p_cred_sn:2.5` | `pCredSN 2.5, vCredICMSSN 250`; SN900 `mod_bc:3 p_icms:18 p_cred_sn:2` → `vBC 10000, vICMS 1800, vCredICMSSN 200`; 102/103/300/400/500 → só `orig, CSOSN` |
| Frete | `valorOperacao({valor:10000, frete:500})` = `10500`; ICMS00 mod 3 p 18 → `vBC 10500, vICMS 1890` | |
| Erros | CST 10 `mod_bc_st:5` sem `v_pauta_st` | `erros[0].codigo === 'campo_obrigatorio'` (cálculo não inventa pauta) |

Convenções fixadas: valores "por unidade" (`v_pauta`, `v_pauta_st`, `v_unid`, `*_un`, `ad_rem*`) em R$ com vírgula; ST retida/repasse multiplicam por **`qCom`**, monofásico e pauta por **`qTrib`**; `vBCFCP = vBC` e `vBCFCPST = vBCST` só nos grupos que têm a tag; `vBCFCPSTRet = vBCSTRet`; `vBCEfet = op × (1 − pRedBCEfet/100)`; `vICMSEfet = vBCEfet × pICMSEfet/100`; ICMS próprio da dedução do ST = `vBC × pICMS` cheio (antes de diferimento/desoneração); `vICMSSTDeson = vBCST × p_des_st/100` (com `formula_des` `fora`/`dentro`); `vICMSMono = qBC × adRem` (redução `pRedAdRem` só informativa).
- [ ] **Step 2: Rodar — FAIL.**
- [ ] **Step 3: Implementar** `valorOperacao` e `calcularIcms` (uma função por família: própria, diferimento, ST, desoneração, retida, monofásica, especial), guiadas por `NfeGruposCore.nos(grupo)` (só emite tag que o grupo tem).
- [ ] **Step 4: Rodar `node --test tests/nfe-calculo-core.test.js` e `npm test` — PASS.**
- [ ] **Step 5: Commit** `feat(nfe): núcleo de cálculo do ICMS`.

---

### Task 5: Cálculo — IPI, PIS/COFINS (e ST), DIFAL, operação e item completo

**Files:**
- Modify: `js/nfe-calculo-core.js`
- Test: `tests/nfe-calculo-core.test.js`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: `operacao(a: { ufEmit, ufDest, ie }) -> { idDest: '1'|'2', indFinal: '1', indIEDest: '1'|'2'|'9' }` (`ie` vazio → `'9'`, `'isento'` (qualquer caixa) → `'2'`, dígitos → `'1'`; idDest `'1'` quando as UFs são iguais); `exigeDifal(op) -> boolean` (`idDest==='2' && indFinal==='1' && indIEDest==='9'`); `escolherBloco(produto, op, ufDest) -> { bloco: Bloco, origem: 'interno'|'interestadual'|'uf' }` (interestadual: `icms_uf[ufDest]` se tiver `cod`, senão `icms_inter` se tiver `cod`, senão `icms`); `qTrib(linha, produto) -> number` (`quantidade × fator_trib` quando `unidade_trib` ≠ `unidade`; senão `quantidade`); `calcularIpi(ipi, ctx)`, `calcularPisCofins(nome: 'PIS'|'COFINS', cfg, ctx)`, `calcularDifal(bloco, ctx)`; **`calcularItem(e: { linha, produto, regime, op, ufDest }) -> Calculo`** com `Calculo = { op: number (valor da operação), qCom, qTrib, bloco, origemBloco, icms: {grupo, valores, extras}, ipi: {grupo, valores}|null, pis: {grupo, valores}, cofins: {grupo, valores}, pisst: {valores}|null, cofinsst: {valores}|null, ufdest: {valores}|null, prod: { cBenef?: string, gCred: {cCredPresumido, pCredPresumido, vCredPresumido}[] }, somas: {...}, erros: Erro[] }`. `somas` (somente números, centavos) = `{ vBC, vICMS, vICMSDeson, vICMSDesonDeduz, vFCP, vBCST, vST, vFCPST, vFCPSTRet, vFCPUFDest, vICMSUFDest, vICMSUFRemet, qBCMono, vICMSMono, qBCMonoReten, vICMSMonoReten, qBCMonoRet, vICMSMonoRet, vIPI, vPIS, vCOFINS, vPISSTsoma, vCOFINSSTsoma }` (cada uma é o valor da tag de mesmo nome do item; `vST ← vICMSST`; `vICMSDesonDeduz` só quando `deduzDeson`; `vICMSSTDeson` não entra em nada).

- [ ] **Step 1: Testes** (op = 10000, `qTrib 3` onde indicado):
  - `ipi aliq` CST 50 `aliq:10` → `{ vBC 10000, pIPI 10, vIPI 1000 }`; `ipi unid` `tipo:'unid' v_unid:'1,50' qTrib 3` → `{ qUnid 3, vUnid 1.5, vIPI 450 }`; CST 01 (IPINT) → só `CST`; `c_selo:'AB1'`, `q_selo:'12'`, `cnpj_prod` passam; `enq` sempre.
  - `PIS aliq` CST 01 `aliq:'1,65'` → `vBC 10000, pPIS 1.65, vPIS 165`; com `excluir_icms` e `vICMS 1800` → `vBC 8200, vPIS 135`; COFINS 7,6 nessa base → `vCOFINS 623`; sem exclusão `760`.
  - `PIS qtde` CST 03 `v_aliq_prod:'0,50' qTrib 3` → `qBCProd 3, vAliqProd 0.5, vPIS 150` (agora por `qTrib`, não `quantidade`); `PISNT` 04–09 → só `CST`; `PISOutr` 99 `tipo:'aliq' aliq:1.65` → `vBC 10000, pPIS 1.65, vPIS 165`, `tipo:'qtde'` → como 03; **99 sem `tipo` → erro `campo_obrigatorio` e nenhum zero inventado**.
  - `PISST` `aliq:1.65 ind_soma:'1'` → `{ vBC 10000, pPIS 1.65, vPIS 165, indSomaPISST 1 }` e `somas.vPISSTsoma 165`; `ind_soma:'0'` → `indSomaPISST 0`, soma 0; vazio → sem tag; `COFINSST` `tipo:'qtde'` `qTrib 3 v_aliq_prod:'0,50'` → `qBCProd 3, vAliqProd 0.5, vCOFINS 150`; base do ST que dá 0 → erro `campo_obrigatorio` (vBC do ST não aceita zero).
  - `DIFAL única` (`p_icms_uf_dest:18 p_icms_inter:'12.00' difal_base:unica`, `vIPI 0`) → `vBCUFDest 10000, pICMSUFDest 18, pICMSInter '12.00', pICMSInterPart 100, vICMSUFDest 600, vICMSUFRemet 0`; com `vIPI 1000` → `vBCUFDest 11000, vICMSUFDest 660`; com `p_fcp_uf_dest:2` (única, vIPI 0) → `vBCFCPUFDest 10000, pFCPUFDest 2, vFCPUFDest 200`; **dupla** (sem IPI) → `vBCUFDest 10732, vICMSUFDest 732` (conta: `(10000−1200)/(1−0,18)=10731,7073`; `×0,18−1200=731,7073`), com FCP 2 → `vFCPUFDest 215`.
  - `exigeDifal`/`calcularItem`: op `{idDest:'2', indFinal:'1', indIEDest:'9'}` com bloco sem campos de DIFAL → `erros` contém `{ codigo:'difal_ausente', mensagem: 'informe o DIFAL para a UF de destino SP.' }` e `ufdest === null`; op com `indIEDest:'1'` e DIFAL preenchido → `ufdest === null` (não presume).
  - `escolherBloco`: UF com bloco próprio vence `icms_inter`, que vence `icms`; operação interna ignora `icms_inter`/`icms_uf`; `icms_inter` vazio → `origem:'interno'`.
  - `operacao`: `('SP','SP','')` → `{idDest:'1', indFinal:'1', indIEDest:'9'}`; `('SP','RJ','ISENTO')` → `{'2','1','2'}`; `('SP','RJ','123.456')` → `indIEDest '1'`.
  - `qTrib`: `unidade UN, unidade_trib M2, fator_trib '2,5'`, `quantidade 4` → `10`; unidades iguais → `4`; unidades diferentes sem fator → `calcularItem.erros[0].codigo === 'fator_trib'`.
  - `prod`: `bloco.cbenef:'ABC12345'` → `prod.cBenef`; `gcred:[{codigo:'SP000001', p:'2'}]` com `vBC 10000` → `{ cCredPresumido:'SP000001', pCredPresumido:2, vCredPresumido:200 }` (base = `vBC` do ICMS próprio); grupo sem `vBC` (CST 40) com `gcred` → erro `gcred_sem_base`.
  - `somas`: ICMS10 do caso "com IPI" → `vBCST 15400, vST 972`; ICMS40 deson `ind_deduz_des:1` → `vICMSDeson 1200, vICMSDesonDeduz 1200`.
- [ ] **Step 2: Rodar — FAIL.**
- [ ] **Step 3: Implementar.** `calcularItem` ordem: `qTrib` → IPI → bloco → ICMS (`vIPI`) → PIS/COFINS (`vICMS`) → ST de PIS/COFINS → DIFAL (só se `exigeDifal`) → `prod` → `somas`. Erros de entrada ausente nunca viram valor.
- [ ] **Step 4: Rodar `npm test` — PASS.**
- [ ] **Step 5: Commit** `feat(nfe): cálculo de IPI, PIS/COFINS, DIFAL e item completo`.

---

### Task 6: XML dos grupos de ICMS, validado no XSD por grupo

**Files:**
- Create: `js/nfe-xml-impostos-core.js`, `tests/nfe-xsd-ajuda.js` (move `comAssinatura`/`noXsd` de `tests/nfe-xml-core.test.js`)
- Test: `tests/nfe-xml-impostos-core.test.js`

**Interfaces:**
- Consumes: Tasks 1, 4, 5.
- Produces (UMD `NfeXmlImpostosCore`): `grupoXml(nome: string, valores: object, opcoes?: { envolver?: string }) -> { xml: string, erros: Erro[] }` — percorre `NfeGruposCore.nos(nome)` na ordem do XSD, emite cada tag com `NfeGruposCore.formatar(no.tipo, valor)`, envolve em `<nome>…</nome>` (conjunto sem nenhum valor some; conjunto parcial → erro `conjunto_incompleto`; tag `min 1` ausente → erro `campo_obrigatorio`; valor zero em tipo `opc` → erro `zero_nao_permitido`; nunca emite `0.0000`/`0.00` por ausência). `icmsXml(calculoIcms) -> { xml: '<ICMS><ICMSxx>…</ICMSxx></ICMS>', erros }`.

- [ ] **Step 1: Testes.** `tests/nfe-xsd-ajuda.js` exporta `comAssinatura`, `noXsd`, `montaNota(regime, itemOverrides)` e fixtures `base/estadoCom/TRIB/empresa` hoje locais ao teste (o teste antigo passa a importá-los). Em `tests/nfe-xml-impostos-core.test.js`, um teste **por grupo** `XML <grupo> passa no XSD e traz os valores`: monta a nota completa (via fixtures + `NotaPedidoCore`/`NfeXmlCore` ainda na forma antiga **não serve**: usar um helper `notaComIcms(regime, icmsXml)` em `tests/nfe-xsd-ajuda.js`, que injeta o `<ICMS>` gerado no `det` de uma nota base válida montada pelo código antigo) para cada um dos 21 grupos de ICMS, usando os blocos do caso correspondente da Task 4 (ICMS00 com e sem FCP, 02, 10, 15, 20 com deson, 30, 40 com deson, 51 com e sem diferimento, 53, 60, 61, 70, 90 vazio e preenchido, Part, ST, SN101, SN102, SN201, SN202, SN500 vazio e com retida, SN900 vazio e preenchido). Cada um: `await noXsd(xml, chave)` e uma asserção de string literal do trecho, p.ex. ICMS10: `'<ICMS10><orig>0</orig><CST>10</CST><modBC>3</modBC><vBC>100.00</vBC><pICMS>18.0000</pICMS><vICMS>18.00</vICMS><modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>7.20</vICMSST></ICMS10>'` (sem `pRedBCST`, sem FCP: não informados). Mais: `conjunto parcial vira erro e não XML`, `zero em pFCP vira erro`, `ICMSSN102 e SN900 emitem orig (opcional) sempre`, `CSOSN 900 vazio` = `<ICMSSN900><orig>0</orig><CSOSN>900</CSOSN></ICMSSN900>`.
- [ ] **Step 2: Rodar — FAIL.**
- [ ] **Step 3: Implementar** `grupoXml`/`icmsXml` e o helper de teste. Não tocar ainda em `nfe-xml-core.js`.
- [ ] **Step 4: Rodar `npm test` — PASS.**
- [ ] **Step 5: Commit** `feat(nfe): XML genérico dos grupos de ICMS, validado no XSD`.

---

### Task 7: XML de det/prod, IPI, PIS/COFINS (+ST) e ICMSUFDest

**Files:**
- Modify: `js/nfe-xml-impostos-core.js`, `js/nfe-xml-core.js` (`prod`, `imposto`, `infAdProd`, `ide.idDest/indIEDest` via `NfeCalculoCore.operacao`)
- Test: `tests/nfe-xml-impostos-core.test.js`, `tests/nfe-xml-core.test.js`

**Interfaces:**
- Consumes: Tasks 5 e 6.
- Produces: `ipiXml(calculoIpi) -> {xml, erros}` (`<IPI>` com `CNPJProd`, `cSelo`, `qSelo`, `cEnq` e `IPITrib`/`IPINT` na ordem do XSD); `pisCofinsXml('PIS'|'COFINS', calculo) -> {xml, erros}`; `stXml('PISST'|'COFINSST', valores) -> {xml, erros}`; `ufDestXml(valores) -> {xml, erros}`; `prodXml(l, p, calculo, crt) -> string` (ordem do XSD: `cProd, cEAN, cBarra?, xProd, NCM, NVE*, [CEST, indEscala?, CNPJFab?], cBenef?, gCred*, EXTIPI?, CFOP, uCom, qCom, vUnCom, vProd, cEANTrib, uTrib, qTrib, vUnTrib, vFrete?, vSeg?, vDesc?, vOutro?, indTot, cAtivSN?`; `vFrete/vSeg/vDesc/vOutro` só se > 0; `vUnTrib = vProd ÷ qTrib` com 10 casas). `det` = `prod + imposto (ICMS, IPI, PIS, PISST, COFINS, COFINSST, ICMSUFDest, IBSCBS) + infAdProd?` (`infAdProd` só se `inf_ad_prod` preenchido). Ordem de `imposto`: ICMS, IPI, PIS, PISST, COFINS, COFINSST, ICMSUFDest, IBSCBS.

- [ ] **Step 1: Testes** (todos com `noXsd`): IPITrib por alíquota; IPITrib por unidade (`<qUnid>3.0000</qUnid><vUnid>1.5000</vUnid><vIPI>4.50</vIPI>`); IPINT; IPI com `cSelo/qSelo/CNPJProd`; PISAliq; PISQtde; PISNT; PISOutr alíquota e quantidade; **sem** `<vBC>0.00</vBC>` constante em nenhum; PISST (`indSomaPISST` presente só se preenchido); COFINS análogos incl. COFINSST por quantidade (`<qBCProd>3.0000</qBCProd><vAliqProd>0.5000</vAliqProd>`); ICMSUFDest única e dupla com FCP (`<pICMSInter>12.00</pICMSInter>`, `<pICMSInterPart>100.0000</pICMSInterPart>`, `<vICMSUFRemet>0.00</vICMSUFRemet>`); `det/prod` completo (todos os campos novos preenchidos: `cEAN` GTIN real, `cBarra`, `NVE`×2, `CEST+indEscala+CNPJFab`, `cBenef`, `gCred`, `EXTIPI`, frete 500, `cAtivSN`) validando e na ordem; **`prod` sem campo novo gera o mesmo XML de hoje** (`SEM GTIN`, sem opcionais) — teste de regressão com literal; unidade tributável diferente com fator `2,5` e `qCom 4` → `<qTrib>10.0000</qTrib>`; `gtin_trib` usado só com unidades diferentes; `infAdProd` depois de `imposto`; `idDest`/`indIEDest` do `ide` agora vêm de `NfeCalculoCore.operacao` (mesmos valores de hoje nos testes existentes).
- [ ] **Step 2: Rodar — FAIL.**
- [ ] **Step 3: Implementar.** Em `nfe-xml-core.js`, `montar` usa `l.calculo` (ainda vindo de uma ponte temporária: se `l.calculo` não existir, chama `NfeCalculoCore.calcularItem` com a `op` da montagem; a ponte sai na Task 9) e remove `icmsXml/ipiXml/pisCofinsXml` locais, `IPI_TRIB` e o `modBC`/zeros fixos. Erros do XML entram em `erros` com o estilo `Produto fiscal "<nome>": <mensagem>`.
- [ ] **Step 4: Rodar `npm test` — PASS.** (O teste antigo "ICMS não suportado vira erro" e as mensagens de PIS 50/COFINS 70 somem ou são trocadas pelas versões novas.)
- [ ] **Step 5: Commit** `feat(nfe): XML do produto, IPI, PIS/COFINS, ST e DIFAL`.

---

### Task 8: Totais (`ICMSTot`) e fórmula do `vNF`

**Files:**
- Modify: `js/nfe-calculo-core.js` (`totais`), `js/nfe-xml-impostos-core.js` (`icmsTotXml`), `js/nfe-xml-core.js` (bloco `total`)
- Test: `tests/nfe-calculo-core.test.js`, `tests/nfe-xml-impostos-core.test.js`, `tests/nfe-xml-core.test.js`

**Interfaces:**
- Consumes: Tasks 5–7.
- Produces: `NfeCalculoCore.totais(linhas: { valor, desconto, frete?, seguro?, outros?, calculo: Calculo }[]) -> Totais` com `Totais = { vProd, vDesc, vFrete, vSeg, vOutro, vII: 0, vIPIDevol: 0, vBC, vICMS, vICMSDeson, vFCP, vBCST, vST, vFCPST, vFCPSTRet, vFCPUFDest, vICMSUFDest, vICMSUFRemet, qBCMono, vICMSMono, qBCMonoReten, vICMSMonoReten, qBCMonoRet, vICMSMonoRet, vIPI, vPIS, vCOFINS, vNF, temUFDest: boolean, temMono: boolean }` (soma por item das `somas`; `vII`/`vIPIDevol` são zero porque o sistema não gera esses grupos — não presunção); `icmsTotXml(totais) -> string` (ordem e opcionais do XSD: `vFCPUFDest`/`vICMSUFDest`/`vICMSUFRemet` só se `temUFDest`; `qBCMono…vICMSMonoRet` só se algum item os trouxe; quantidades formatadas como `TDec_1302`, arredondando a soma em 1/10000 para 2 casas).
- **`vNF = vProd − vDesc − vICMSDesonDeduz + vST + vFCPST + vFrete + vSeg + vOutro + vII + vIPI + vIPIDevol + vPISSTsoma + vCOFINSSTsoma`**; `vICMSDeson` do total é a soma de **todos** os itens (o `vICMSSTDeson` não entra).

- [ ] **Step 1: Testes** (números conferidos à mão). Dois itens: **A** valor 10000, ICMS10 `mod_bc:3 p_icms:18 mod_bc_st:4 p_mva_st:40 p_icms_st:18 p_fcp_st:2`, IPI CST 50 aliq 10 (`vIPI 1000`); **B** valor 20000, desconto 2000, CST 40 `p_des:12 base_des:operacao formula_des:fora mot_des:7 ind_deduz_des:1` (op 18000 → `vICMSDeson 2160`); PIS/COFINS CST 04 nos dois. Esperado: `vBC 10000, vICMS 1800, vICMSDeson 2160, vFCP 0, vBCST 15400, vST 972, vFCPST 308, vFCPSTRet 0, vProd 30000, vFrete 0, vSeg 0, vDesc 2000, vII 0, vIPI 1000, vIPIDevol 0, vPIS 0, vCOFINS 0, vOutro 0, vNF 28120` (`30000 − 2000 − 2160 + 972 + 308 + 1000`). Variantes: B sem `ind_deduz_des` → `vICMSDeson 2160` no total mas `vNF 30280`; A com `pis.st {usa, tipo:aliq, aliq:1.65, ind_soma:'1'}` → `vNF 28285` (e `vPIS` do total **não** muda); A com `ind_soma:'0'` → `vNF 28120`; frete 500 em A (op 10500, ICMS00 mod 3 p 18 → `vBC 10500`) → `vFrete 500` e `vNF` +500; DIFAL (caso "única" da Task 5) → `vFCPUFDest/vICMSUFDest/vICMSUFRemet` presentes, `vICMSUFDest 600`; ST de repasse e `vBCSTDest` **fora** dos totais; sem nenhum item com DIFAL/mono → as tags opcionais não saem. XML: o `<total>` passa no XSD; as tags obrigatórias saem com a soma real (`0.00` só quando a soma dos itens é zero); `pag/detPag/vPag = vNF`.
- [ ] **Step 2: Rodar — FAIL.**
- [ ] **Step 3: Implementar** `totais`/`icmsTotXml` e trocar o `vNF` e o bloco `total` de `nfe-xml-core.js` (some `vNF = vProd - vDesc + ct.ipi`, `tot.vBC` por CST e os `z`). O `IBSCBSTot` fica como hoje.
- [ ] **Step 4: Rodar `npm test` — PASS.**
- [ ] **Step 5: Commit** `feat(nfe): ICMSTot com somas reais e vNF oficial`.

---

### Task 9: Integração no `NotaPedidoCore` e bloqueios estruturados

**Files:**
- Modify: `js/nota-pedido-core.js` (`tributos`, `montar`), `js/nfe-xml-core.js` (remover a ponte da Task 7), `js/nota-pedido.js` (leitura dos campos novos do produto), todos os html que carregam `nota-pedido-core.js`/`nfe-xml-core.js`/`produtos-fiscais-core.js` (`grep -l`) para incluir, **antes** deles e na ordem, `js/nfe-grupos-xsd.js`, `js/nfe-grupos-core.js`, `js/nfe-calculo-core.js`, `js/nfe-xml-impostos-core.js`
- Test: `tests/nota-pedido-core.test.js`, `tests/nfe-xml-core.test.js`

**Interfaces:**
- Consumes: Tasks 2, 3, 5, 8.
- Produces: cada linha da `montagem` ganha `{ calculo, bloco, origemBloco }` e `tributos` vira **resumo compatível** `{ base: calculo.op, icms, bc_icms, cred_sn, ipi, pis, cofins, st, fcp, difal }` (centavos, derivado de `calculo.somas`); `montagem.operacao = NfeCalculoCore.operacao(...)`; `montagem.totais = NfeCalculoCore.totais(linhas)` **mantendo** as chaves atuais `valor, desconto, icms, ipi, pis, cofins` (aliases de `vProd, vDesc, vICMS, vIPI, vPIS, vCOFINS`) e acrescentando as de `Totais`. `NotaPedidoCore.tributos(linha, produto, regime, op?)` passa a delegar a `calcularItem` e devolver o resumo. O IBS/CBS em `ibsCbsItem` lê `l.tributos.base` (igual a `calculo.op`). Bloqueios de produto usam `PF.pendenciasDetalhe(...).filter(x => PF.CODIGOS_TABELA.includes(x.codigo))` (some a regex) e `calculo.erros` como `Produto fiscal "<nome>": <mensagem>`; **somem** os bloqueios "substituição tributária ainda não suportada" e "diferimento (CST 51) ainda não suportado".

- [ ] **Step 1: Testes.** (a) `tributos` com os mesmos números da Task 4 via `N.tributos` (ICMS00 18% → `icms 1800`; CST 20 → `icms 900, bc_icms 5000`; CSOSN 101 → `cred_sn 250`; PIS 03 por `qTrib`). (b) `montar: produto com ST (CST 10) emite sem bloqueio` — `bloqueios` vazio, `totais.st === 720`, `linhas[0].calculo.icms.valores.vICMSST === 720`. (c) `montar: diferimento CST 51 sem bloqueio`. (d) `montar: interestadual a consumidor sem IE e sem DIFAL` → bloqueio exato `'Produto fiscal "Cortina sob medida": informe o DIFAL para a UF de destino RJ.'`; com `icms_uf.RJ` com DIFAL → sem bloqueio e `totais.vICMSUFDest` correto; com IE `'123456789'` e sem DIFAL → sem bloqueio. (e) `código vencido/inexistente aparece pelo código, sem regex` (mensagem exata da tabela, produto não muda de código). (f) `unidade_trib ≠ unidade sem fator` → bloqueio por falta de conferência + mensagem do fator. (g) `nfe-xml-core.test.js`: nota completa com ST e outra com DIFAL passam no XSD ponta a ponta (`NotaPedidoCore.montar` → `NfeXmlCore.montar` → `noXsd`), e `vNF` = `totais.vNF`. Corrigir os fixtures dos testes existentes que usam CST 00/20/90/PIS 49/99 (`mod_bc:'3'`, `pis.tipo`).
- [ ] **Step 2: Rodar — FAIL.**
- [ ] **Step 3: Implementar.** `montar` chama `escolherBloco` → `calcularItem` por linha (agrupada) e junta `calculo.erros` (uma vez por produto, como o `vistos` de hoje). Atualizar `nota-pedido.js` linhas 69-75 para `p.icms.cod`, `p.pis.cst`, `p.cofins.cst`.
- [ ] **Step 4: Rodar `npm test` — PASS.**
- [ ] **Step 5: Commit** `feat(nota): NotaPedidoCore usa o cálculo único; ST, diferimento e DIFAL sem bloqueio fixo`.

---

### Task 10: Formulário do produto montado a partir do mapa

**Files:**
- Modify: `js/produtos-fiscais.js` (`htmlFiscal`, `lerForm`, `ESTRUTURAIS`; some `ICMS_ALIQ/ICMS_RED/IPI_ALIQ`), `empresa.html` (scripts novos), CSS existente da tela se faltar espaço em 390 px
- Test: `tests/e2e/produtos-fiscais-icms.spec.js` (novo), ajustes em `tests/e2e/produtos-fiscais.spec.js` e nos e2e que gravam `icms_cod` plano

**Interfaces:**
- Consumes: Tasks 1–3. Produces: seções **Identificação · ICMS (operação interna) · ICMS interestadual (opcional) · Regras por UF de destino (+ Adicionar UF) · IPI · PIS · COFINS · IBS/CBS**; seções opcionais começam fechadas (`<details>`); ids `pf-icms-<campo>`, `pf-inter-<campo>`, `pf-uf-<UF>-<campo>`, `pf-ipi-<campo>`, `pf-pis-<campo>`, `pf-pis-st-<campo>`. Cada campo mostrado = `rotulo + ' (' + tag + ')'`. A dica "Os valores da substituição tributária são informados na emissão." **sai**. `lerForm` lê só os campos que a tela mostra para o código escolhido (`camposDoBloco`) e **zera o resto do bloco**; ao trocar o CST/CSOSN, `grupo_especial` ou `tipo`, o formulário re-renderiza (`ESTRUTURAIS` vira "qualquer campo que mude o conjunto exibido"). Quando `icms_inter` está vazio a seção diz: `"Vazio: operações interestaduais usam o ICMS da operação interna."`. As seções de DIFAL (campos `p_icms_uf_dest`, `p_fcp_uf_dest`, `p_icms_inter` com `opcoes('p_icms_inter')`, `difal_base`) aparecem só nos blocos interestadual e por UF; `ipi_na_base`, `cbenef` e `gcred` (até 4 linhas) aparecem em todos os blocos.

- [ ] **Step 1: Teste e2e** (Playwright fora do repo, ver `tests/e2e/README.md`): (a) escolher CST 10 mostra `modBC`, `pICMS`, `modBCST`, `pICMSST`… e **não** mostra `pCredSN`; trocar para 00 some os de ST e `lerForm`/salvar grava o bloco **sem** os valores velhos (checar `sc_empresa.produtos_fiscais` no `localStorage`: `icms.mod_bc_st === ''`); (b) `modBCST` 4 mostra `pMVAST`, 5 mostra o valor de pauta; (c) "Adicionar UF" cria bloco para SP, com DIFAL; remover UF apaga o bloco; (d) preencher `Desoneração` parcial mostra a pendência de conjunto na hora; (e) item antigo plano (gravado no formato velho no `localStorage`) abre e mostra os valores migrados; (f) viewport 390 px sem rolagem horizontal; tema escuro (do mesmo jeito que os outros e2e da tela ativam o tema); (g) caixa "Classificação conferida pelo contador" só com zero pendências.
- [ ] **Step 2: Rodar o e2e — FAIL.**
- [ ] **Step 3: Implementar** `htmlFiscal` a partir de `camposDoBloco`/`CAMPOS_BLOCO` (função `htmlBloco(prefixo, bloco, grupo)` reutilizada nas três seções), `lerForm` por bloco com limpeza dos escondidos, listas `opcoes(...)` nos `<select>`; manter `sfCampo`/`SeletorFiscal` para os códigos de tabela.
- [ ] **Step 4: Rodar `npm test` e os e2e `produtos-fiscais*.spec.js`, `seletor-fiscal.spec.js`, `configuracao-fiscal.spec.js` — PASS.**
- [ ] **Step 5: Commit** `feat(produtos-fiscais): formulário montado pelo mapa de grupos, com ICMS interestadual e regras por UF`.

---

### Task 11: Tela da nota e DANFE com os totais novos

**Files:**
- Modify: `js/nota-pedido.js` (`tabela`, linha `np-totais`), `js/danfe-core.js` (leitura e quadro de totais)
- Test: `tests/danfe-core.test.js`, `tests/e2e/nota-st-difal.spec.js` (novo)

**Interfaces:**
- Consumes: Tasks 8 e 9. Produces: a linha `#np-totais` passa a mostrar `ICMS ST`, `FCP`, `FCP ST`, `ICMS desonerado`, `DIFAL destino` e `FCP destino` **só quando > 0** (mesmo estilo `· ` dos atuais); `danfe-core.js` lê de `ICMSTot` também `vFCP`, `vFCPST`, `vICMSUFDest`, `vFCPUFDest` e os imprime nos totais **só quando > 0**; no item, `vBC/vICMS/pICMS` seguem lidos do grupo (ICMS10/70/90/Part/ST: primeiro `vBC`, `vICMS`; grupos sem `vICMS` imprimem vazio).

- [ ] **Step 1: Testes.** `danfe-core`: nota normal com ICMS10 (`vBCST 140.00`, `vST 7.20`) mostra `Base de cálc. ICMS ST` e `Valor do ICMS ST` preenchidos; com `vFCPST > 0` aparece o campo `Valor do FCP ST`; sem FCP/DIFAL nenhuma dessas rótulos aparece; item de ICMS60 imprime `vBC`/`vICMS` vazios; CSOSN 101 continua `0101`. E2E `nota-st-difal.spec.js`: produto com ST (CST 10) emite a nota de teste até o XML (`NfeXmlCore.montar` na página) e mostra `ICMS ST R$ 7,20` na `#np-totais`; destino em outra UF, consumidor sem IE e produto com bloco `icms_uf` com DIFAL → a nota monta, sem bloqueio, XML tem `<ICMSUFDest>`; sem o bloco, o bloqueio exato da Task 9 aparece na tela. (Nenhum envio à SEFAZ.)
- [ ] **Step 2: Rodar — FAIL.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar `npm test` e os e2e `nota-do-pedido.spec.js`, `nfe-danfe.spec.js`, `nota-st-difal.spec.js` — PASS.**
- [ ] **Step 5: Commit** `feat(nota): totais de ST, FCP, desoneração e DIFAL na tela e no DANFE`.

---

### Task 12: Documentação, pendências e cache-bust

**Files:**
- Modify: `FUNCIONALIDADES_SCTECH.txt` (seção "Configurar NF-e › Produtos fiscais", ~linha 2956 e o texto do XML/DANFE), `Docs/superpowers/pendencias-gerais.md` (nova seção "NF-e completa, parte 2a"), todos os html raiz, `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`

- [ ] **Step 1: FUNCIONALIDADES.** Descrever: blocos de ICMS (interno, interestadual, por UF), todos os grupos, ST, diferimento, desoneração, monofásico, partilha/ST de repasse, IPI por alíquota/unidade, PIS/COFINS com ST, DIFAL, campos de `det/prod`, "o contador informa e o sistema calcula e valida", mensagens de bloqueio na emissão, `ICMSTot` real e fórmula do `vNF`, DANFE.
- [ ] **Step 2: Pendências (anotar, não resolver agora).** cEnq do IPI só valida o formato (3 dígitos) — não há fonte oficial legível sem biblioteca nova (decisão 9 do spec); tabela de `cBenef` por UF; `vICMSSTDeson` e `vBCFCPSTRet`/`vBCEfet`/monofásico/`gcred` seguem leituras do plano (conferir com o contador: lista no PR); `qBCMono` do total com 2 casas; `vTotTrib`; `ICMSPrevistoPagtoAntecip`; GTIN sem conferir dígito verificador; IS/ISSQN/`comb`/veículos/medicamentos/rastro/`gPagAntecipado`/`DFeReferenciado`/`impostoDevol` fora do projeto; IBS/CBS Simples/MEI (`gTribSN`) segue sem gerar (a tela da 2b avisa).
- [ ] **Step 3: Cache-bust** `?v=20261249a` → `?v=20261250a` por script Node (utf8, CRLF preservado) em todos os html raiz, `js/nfse-emissao.js` e `tests/e2e/nfse-diagnostico.spec.js` (inclusive as asserções). Conferir `grep -rn 20261249a --include=*.html --include=*.js .` sem resultado.
- [ ] **Step 4: Verificação final:** `npm test` inteiro; e2e `produtos-fiscais*`, `nota-do-pedido`, `nfe-danfe`, `nfe-envio`, `nota-st-difal`, `nfse-diagnostico`, `empresa-imposto-estimado-fiscal`; `node tools/tabelas-fiscais/gerar-grupos.js` não altera `js/nfe-grupos-xsd.js` (`git status` limpo).
- [ ] **Step 5: Commit** `docs: NF-e parte 2a (funcionalidades, pendências e cache-bust)`.

---

## Autorrevisão

- **Cobertura do spec:** ICMS todos os grupos (T1, T4, T6); modBC/MVA/pauta (T4); FCP, diferimento, desoneração, ST, retida, monofásico, ICMSPart/ICMSST (T4/T6); IPI (T5/T7); PIS/COFINS/ST (T5/T7); DIFAL e escolha interno/interestadual/UF (T5/T7/T9); campos de `det/prod` (T3/T7); modelo, migração e assinatura (T2); validação com mensagens e conjuntos (T3); erros estruturados sem regex (T3/T9); núcleo de cálculo único (T4/T5/T9); `ICMSTot` completo e `vNF` (T8); formulário pelo mapa, seções, limpeza de escondidos (T10); tela e DANFE (T11); docs/pendências/cache-bust (T12). IBS/CBS completo é 2b.
- **Tipos consistentes:** `Bloco`, `Erro`, `Calculo`, `Totais`, `NfeGruposCore.camposDoBloco`, `NfeCalculoCore.calcularItem/operacao/escolherBloco/totais`, `NfeXmlImpostosCore.grupoXml/icmsXml/icmsTotXml` têm a mesma forma em todas as tasks que os citam.
- **Proporção:** corpo de função só onde o algoritmo não decorre da assinatura e dos números; fórmulas ficam nas tabelas de teste.
