# NF-e completa, parte 1 — Tabelas oficiais: plano de execução

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Embutir no sistema as tabelas fiscais oficiais da NF-e (geradas a partir das fontes do governo) e trocar os campos de código por seletores com busca que validam existência e vigência.

**Architecture:** Geradores Node em `tools/tabelas-fiscais/` leem as fontes oficiais e escrevem arquivos UMD determinísticos `js/tabelas-fiscais/<nome>.js` (servem no navegador por `<script>` e no Node por `require`). Um núcleo puro `js/tabelas-fiscais-core.js` carrega, busca e valida. Um componente `js/seletor-fiscal.js` substitui `<select>`/inputs de código. As listas fixas espalhadas no código passam a ler das tabelas.

**Tech Stack:** HTML/JS sem build, localStorage, Node (só built-ins: fs, zlib, https/fetch), `node --test`, Playwright (harness fora do repo).

**Spec:** `docs/superpowers/specs/2026-12-19-nfe-completa-p1-tabelas-design.md`

## Global Constraints

- Só NF-e modelo 55. Não criar novos grupos de tributação nem mudar o XML gerado (isso é parte 2+), exceto ler listas das tabelas.
- **Nada vem preenchido** e nenhum código "padrão" é sugerido. Valor gravado continua sendo só o código (string).
- Tabelas montadas **só de fonte oficial** (Siscomex, CONFAZ, Portal da NF-e/SVRS, IBGE, Receita/SPED, Bacen, XSD oficial em `servidor/schemas/nfe`). Nunca de memória nem de site não oficial. Se a fonte oficial não tiver descrição: descrição vazia.
- Fonte só em PDF: não ler PDF por programa; usar equivalente HTML/planilha/TXT oficial. Se não houver (ex.: tPag), usar **transcrição conferida**: arquivo `tools/tabelas-fiscais/fontes/<nome>-transcricao.csv` com cabeçalho citando documento oficial, versão e página; o gerador lê esse CSV.
- Gerador **para com erro e não escreve arquivo** se a estrutura da fonte não for a esperada (colunas, total mínimo, formato de código, duplicados). Saída ordenada por código.
- Arquivo gerado: cabeçalho `// GERADO por tools/tabelas-fiscais/<gerador>.js — nao editar a mao`.
- Nenhuma dependência nova. `.xlsx` lido com o leitor sem dependência que já existe em `tests/xlsx-min.js` (mover para `tools/xlsx-min.js` e fazer `tests/xlsx-min.js` reexportar).
- Testes nunca acessam internet nem serviço externo: geradores são testados com amostras pequenas em `tests/fixtures/tabelas-fiscais/`.
- Mensagens (pt-BR, exatas): `"<CAMPO> <código> não existe na tabela <TABELA> vigente em dd/mm/aaaa."` e `"<CAMPO> <código> deixou de valer em dd/mm/aaaa."`; tabela não carregada: `"Não foi possível carregar a tabela <TABELA>. Recarregue a página."`
- Aviso de tabela antiga: `"Esta versão do sistema tem tabelas de dd/mm/aaaa. Atualize o sistema."` quando NCM ou cClassTrib tiver `gerado_em` há mais de 90 dias.
- Item conferido nunca troca de código sozinho; só vira pendente se o código não existir/não vigorar.
- Editar arquivos preservando CRLF (scripts Node com 'utf8'; nunca `sed -i`). Cache-bust final: `?v=20261248a` em todos os html raiz, `js/nfse-emissao.js` e `tests/e2e/nfse-diagnostico.spec.js` (inclusive asserções).
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Não fazer push.

## Review Focus

1. Busca por texto sem acento/maiúscula ("pvc" acha "PVC", "persiana" acha descrições com "Persianas") e por prefixo de código ("6303" lista os 6303xxxx) — Task 1.
2. Tabela que não carregou (script falhou): pendências mostram a mensagem de "não foi possível carregar" e a emissão bloqueia; **não** marcam todos os códigos como inexistentes — Task 1 e Task 7.
3. Produto conferido com código vencido: vira pendente com a data, o código gravado não muda e a conferência volta ao corrigir — Task 7.
4. Fonte oficial com estrutura mudada (coluna renomeada, poucas linhas): gerador falha sem escrever nada — Task 2.
5. Seletor em 390 px, tema escuro, só teclado (setas/Enter/Esc) e toque — Task 6.

---

## Formato comum das tabelas (usado por todas as tasks)

Arquivo `js/tabelas-fiscais/<nome>.js`, UMD:
```js
// GERADO por tools/tabelas-fiscais/<gerador>.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['<nome>'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{...},"itens":[...]});
```
- `meta = { nome, titulo, fonte, url, ato_ou_versao, vigente_em: 'AAAA-MM-DD'|'' , gerado_em: 'AAAA-MM-DD', total }`
- cada item: `{ codigo: string, descricao: string, inicio?: 'AAAA-MM-DD', fim?: 'AAAA-MM-DD', ...campos próprios }`, um item por linha.
- Nomes de tabela (chaves): `ncm, cest, cfop, origem, cst_icms, csosn, mod_bc, mod_bc_st, mot_des_icms, cst_ipi, cst_pis_cofins, fin_nfe, ind_pres, mod_frete, tpag, uf, municipios, paises, cst_ibscbs, cclasstrib, ccredpres`.

---

### Task 1: Núcleo `tabelas-fiscais-core`

**Files:**
- Create: `js/tabelas-fiscais-core.js`
- Test: `tests/tabelas-fiscais-core.test.js`

**Interfaces:**
- Produces (UMD global `TabelasFiscaisCore`):
  - `registrar(nome: string, tabela: {meta, itens}) -> void` (também lê `globalThis.TabelasFiscais[nome]` se já existir)
  - `disponivel(nome) -> boolean`
  - `carregar(nomes: string[], { base = 'js/tabelas-fiscais/', versao }) -> Promise<{ ok: boolean, faltando: string[] }>` (navegador: insere `<script>` uma vez por tabela; Node: `require`)
  - `obter(nome, codigo) -> item|null` (código normalizado: só dígitos para tabelas numéricas; `uf` em maiúsculas)
  - `vigente(item, dataISO) -> boolean` (sem `inicio`/`fim` = sempre vigente)
  - `buscar(nome, texto, { filtro?: (item)=>boolean, data?: string, limite = 50 }) -> item[]` — dígitos = prefixo do código; texto = todas as palavras (sem acento/maiúscula) na descrição; exclui não vigentes na `data` (padrão hoje); ordena: código exato, prefixo, depois código.
  - `validarCodigo(nome, codigo, { campo, data }) -> null | string` — devolve a mensagem exata dos Global Constraints (inexistente / deixou de valer / tabela não carregada).
  - `meta(nome) -> meta|null`, `diasDesdeGeracao(nome, hojeISO) -> number|null`, `avisoAntiga(hojeISO) -> string|null` (90 dias, NCM ou cclasstrib).

- [ ] **Step 1: testes** com tabela fake registrada no teste:
```js
registrar('ncm', { meta: { nome:'ncm', titulo:'NCM', vigente_em:'2026-12-19', gerado_em:'2026-12-19' }, itens: [
  { codigo:'63039200', descricao:'Cortinados... De fibras sintéticas', inicio:'2022-04-01', fim:'9999-12-31' },
  { codigo:'39253000', descricao:'Postigos, estores (incluindo as venezianas) e artefatos semelhantes', inicio:'2022-04-01', fim:'9999-12-31' },
  { codigo:'63039900', descricao:'Outras', inicio:'2017-01-01', fim:'2026-04-01' } ] });
assert.deepEqual(buscar('ncm','6303',{data:'2026-12-20'}).map(i=>i.codigo), ['63039200']);      // vencido some
assert.deepEqual(buscar('ncm','VENEZIANAS',{data:'2026-12-20'}).map(i=>i.codigo), ['39253000']);
assert.deepEqual(buscar('ncm','sinteticas',{data:'2026-12-20'}).map(i=>i.codigo), ['63039200']); // sem acento
assert.equal(validarCodigo('ncm','12345678',{campo:'NCM'}), 'NCM 12345678 não existe na tabela NCM vigente em 19/12/2026.');
assert.equal(validarCodigo('ncm','63039900',{campo:'NCM',data:'2026-12-20'}), 'NCM 63039900 deixou de valer em 01/04/2026.');
assert.equal(validarCodigo('ncm','6303.92.00',{campo:'NCM',data:'2026-12-20'}), null);
assert.equal(validarCodigo('cest','1234567',{campo:'CEST'}), 'Não foi possível carregar a tabela CEST. Recarregue a página.'); // não registrada: usa titulo padrão do nome
assert.equal(avisoAntiga('2027-04-01'), 'Esta versão do sistema tem tabelas de 19/12/2026. Atualize o sistema.');
assert.equal(avisoAntiga('2027-03-01'), null);
```
  Mais: `carregar` no Node com diretório de fixture devolve `{ok:true, faltando:[]}` e `{ok:false, faltando:['x']}` para tabela ausente. Títulos padrão para tabela não registrada: mapa fixo `TITULOS` com os 21 nomes do formato comum (ex.: `cest:'CEST'`, `cclasstrib:'cClassTrib'`, `municipios:'Municípios IBGE'`).
- [ ] **Step 2:** `node --test tests/tabelas-fiscais-core.test.js` → FAIL (módulo não existe).
- [ ] **Step 3:** implementar. Índice de busca construído na primeira busca por tabela (descrição normalizada NFD sem diacríticos, minúscula).
- [ ] **Step 4:** teste passa; `npm test` todo verde.
- [ ] **Step 5:** commit `feat(nfe-tabelas): nucleo de tabelas fiscais`.

### Task 2: Infra dos geradores + tabelas do XSD

**Files:**
- Create: `tools/tabelas-fiscais/comum.js`, `tools/tabelas-fiscais/gerar-xsd.js`, `tools/tabelas-fiscais/gerar-todas.js`, `tools/xlsx-min.js` (movido), `tests/tabelas-fiscais-geradores.test.js`, `tests/fixtures/tabelas-fiscais/` (amostras)
- Modify: `tests/xlsx-min.js` (vira `module.exports = require('../tools/xlsx-min.js')`), `package.json` (script `"tabelas-fiscais": "node tools/tabelas-fiscais/gerar-todas.js"`)
- Generate: `js/tabelas-fiscais/{origem,cst_icms,csosn,mod_bc,mod_bc_st,mot_des_icms,cst_ipi,cst_pis_cofins,fin_nfe,ind_pres,mod_frete}.js`

**Interfaces:**
- Produces (`comum.js`):
  - `escreverTabela(nome, meta, itens, { formato: RegExp, minimo: number }) -> caminho` — valida cada `codigo` com `formato`, sem duplicados, `itens.length >= minimo`, ordena, preenche `meta.total` e `meta.gerado_em` (hoje), escreve no formato comum. Erro → `throw` sem escrever.
  - `lerCsv(caminho) -> {cabecalho: string[], linhas: string[][]}` (`;` separador, UTF-8, linhas `#` são comentário/citação), `exigirColunas(cabecalho, nomes[])` (throw com nome da coluna faltante).
  - `baixar(url, destino) -> Promise` (https; só usado manualmente, nunca nos testes).
- `gerar-xsd.js` exporta `extrair(xsdTexto) -> { [nome]: itens[] }` e grava. Fonte: `servidor/schemas/nfe/leiauteNFe_v4.00.xsd` (+ `tiposBasico_v4.00.xsd`). `cst_icms`/`csosn`: percorrer cada grupo `ICMSxx`/`ICMSSNxxx`, juntar valores; item ganha `grupos: ['ICMS00', ...]`. `cst_ipi`, `cst_pis_cofins`: juntar enumerações dos grupos IPITrib/IPINT e PISAliq/PISQtde/PISNT/PISOutr (+COFINS igual, deve coincidir; se divergir, throw). Descrição: texto da `xs:documentation` do valor/elemento quando houver; senão `''`. `meta.fonte = 'Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)'`, `ato_ou_versao` lido de `servidor/schemas/nfe/LEIA-ME.txt`.

- [ ] **Step 1: testes** (`tests/tabelas-fiscais-geradores.test.js`): `escreverTabela` com duplicado → throw `/duplicado/`; com 2 itens e `minimo: 3` → throw e arquivo não criado (diretório temporário); ordem por código; `extrair` sobre o XSD real do repo devolve `origem` com códigos `0..8`, `csosn` contendo `101` com `grupos: ['ICMSSN101']`, `fin_nfe` com `1..6`, `mod_frete` `['0','1','2','3','4','9']`, `ind_pres` `['0','1','2','3','4','5','9']`.
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** implementar; rodar `node tools/tabelas-fiscais/gerar-xsd.js`; conferir os arquivos gerados.
- [ ] **Step 4:** `npm test` verde (incluindo `xlsx-min.test.js`).
- [ ] **Step 5:** commit `feat(nfe-tabelas): geradores e tabelas do esquema oficial`.

### Task 3: NCM, UF, municípios e países

**Files:**
- Create: `tools/tabelas-fiscais/gerar-ncm.js`, `gerar-ibge.js`, `gerar-paises.js`; fixtures pequenas
- Generate: `js/tabelas-fiscais/{ncm,uf,municipios,paises}.js`

**Interfaces:**
- `gerar-ncm.js`: `montar(json) -> itens` (exportada). Fonte: JSON Siscomex `https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json?perfil=PUBLICO` salvo em `fontes/ncm-AAAA-MM-DD.json` (não commitar se > 5 MB; registrar URL e data no meta). Itens: só `Codigo` com 8 dígitos (tirar pontos); `descricao` = descrições dos ancestrais (capítulo 2, posição 4, subposição 5–6 dígitos, item 7) + a própria, sem os "-" iniciais, unidas por ` › `; `inicio`/`fim` de `Data_Inicio`/`Data_Fim` (dd/mm/aaaa → ISO). Inclui vencidos. `meta.ato_ou_versao = Ato`, `vigente_em` de `Data_Ultima_Atualizacao_NCM`. Mais o item `{codigo:'00', descricao:<texto oficial do MOC para NCM 00>}` só se o texto oficial for obtido; senão omitir e anotar no relatório. Mínimo 9000.
- `gerar-ibge.js`: `montarMunicipios(json) -> itens` (`codigo` 7 dígitos, `descricao` = nome, `uf` sigla), `montarUfs(json) -> itens` (`codigo` sigla, `descricao` nome, `ibge` 2 dígitos). Fontes: `https://servicodados.ibge.gov.br/api/v1/localidades/municipios` e `.../estados`. Mínimos: 5500 municípios, 27 UF.
- `gerar-paises.js`: fonte oficial da tabela de países usada na NF-e (Bacen/Siscomex — o implementador localiza a publicação oficial; se não houver estruturada, transcrição conferida). `codigo` 4 dígitos, `descricao`. Se nenhuma fonte oficial for obtida: parar e reportar NEEDS_CONTEXT.

- [ ] **Step 1: testes** com fixtures: `montar` sobre amostra (capítulo 63, posição 6303, subposições, itens 63039200 e um vencido) → `descricao` de `63039200` contém `' › '` e não começa com `-`; vencido mantém `fim`; código com pontos vira 8 dígitos. `montarMunicipios` amostra → `{codigo:'3550308', descricao:'São Paulo', uf:'SP'}`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar; baixar fontes e gerar. **Step 4:** testes e `npm test` verdes; conferir no arquivo NCM: total > 9000 e `63039200` presente. **Step 5:** commit `feat(nfe-tabelas): NCM, UF, municipios e paises`.

### Task 4: CEST, CFOP e tPag

**Files:**
- Create: `tools/tabelas-fiscais/gerar-cest.js`, `gerar-cfop.js`, `gerar-tpag.js`; fixtures (trechos de HTML oficiais)
- Generate: `js/tabelas-fiscais/{cest,cfop,tpag}.js`

**Interfaces:**
- `gerar-cest.js`: `montar(htmlAnexos: string[]) -> itens`. Fonte: Convênio ICMS 142/2018 consolidado no site do CONFAZ (HTML), anexos salvos em `fontes/cest/`. Item: `codigo` (7 dígitos, sem pontos), `descricao`, `segmento` (título do anexo), `ncms: string[]` (como publicado, sem pontos). Mesmo CEST em várias linhas → juntar `ncms`. Mínimo 900.
- `gerar-cfop.js`: `montar(html) -> itens`. Fonte: Convênio s/nº de 1970, Anexo (CFOP), texto consolidado no CONFAZ (HTML), salvo em `fontes/`. Só códigos de 4 dígitos (descarta títulos de grupo "1.000"), `descricao` = título do código (sem as notas explicativas). Ajustes SINIEF posteriores já vêm no consolidado; se o consolidado não tiver um código criado por Ajuste recente (ex.: 5.905–5.907, Ajuste SINIEF 28/2026), incluir pela transcrição conferida do Ajuste. Mínimo 500.
- `gerar-tpag.js`: fonte = transcrição conferida `fontes/tpag-transcricao.csv` (`codigo;descricao`, cabeçalho `#` citando MOC/NT, versão e página). Formato `^\d{2}$`, mínimo 15.

- [ ] **Step 1: testes** com fixtures: CEST com CEST repetido em 2 linhas → 1 item com 2 NCM; CFOP ignora `1.000` e normaliza `5.102` → `'5102'`; tpag CSV sem coluna `descricao` → throw `/descricao/`.
- [ ] **Step 2–4:** FAIL → implementar, obter fontes, gerar → verde; conferir `5102` e `6102` presentes no CFOP.
- [ ] **Step 5:** commit `feat(nfe-tabelas): CEST, CFOP e formas de pagamento`.

### Task 5: Reforma Tributária — CST IBS/CBS, cClassTrib, cCredPres

**Files:**
- Create: `tools/tabelas-fiscais/gerar-rtc.js`; fixture `.xlsx` mínima (gerar no teste com o escritor que `tests/xlsx-min.js` já oferece, se houver; senão fixture binária pequena)
- Generate: `js/tabelas-fiscais/{cst_ibscbs,cclasstrib,ccredpres}.js`

**Interfaces:**
- `montar(planilhas: { [aba]: string[][] }) -> { cst_ibscbs, cclasstrib, ccredpres }`. Fonte: planilha oficial da Tabela de Classificação Tributária do Informe Técnico 2025.002 (versão mais recente; Portal da NF-e, Documentos > Diversos), salva em `fontes/`. Abas/colunas identificadas pelo cabeçalho (não por posição); coluna esperada ausente → throw com o nome.
- `cst_ibscbs` item: `codigo` (3), `descricao`, e cada coluna `ind_g*`/`ind_*` como `ind_xxx: '0'|'1'|...` (valor como publicado).
- `cclasstrib` item: `codigo` (6), `cst` (3; deve ser igual aos 3 primeiros dígitos, senão throw), `nome`, `descricao`, `tipo_aliquota`, `p_red_ibs`, `p_red_cbs`, `inicio`, `fim`, `ind_nfe`, demais `ind_*`, `tp_rbsn`, `ind_doacao` — valores como publicados (strings).
- `ccredpres` item: `codigo`, `descricao`, indicadores, `inicio`, `fim`.
- `meta.ato_ou_versao` = "Informe Técnico 2025.002 v<versão>" lida da planilha/nome do arquivo.

- [ ] **Step 1: testes**: planilha fake com cClassTrib `000001` de CST `000` → ok; `010001` com `cst:'000'` → throw `/CST/`; aba sem coluna `cClassTrib` → throw `/cClassTrib/`.
- [ ] **Step 2–4:** FAIL → implementar, obter planilha oficial (se o portal recusar download automático: parar e reportar NEEDS_CONTEXT pedindo o arquivo ao dono), gerar → verde.
- [ ] **Step 5:** commit `feat(nfe-tabelas): tabelas da reforma tributaria`.

### Task 6: Seletor com busca

**Files:**
- Create: `js/seletor-fiscal.js`, CSS em `css/style.css` (classes `.sf-*`)
- Test: `tests/e2e/seletor-fiscal.spec.js` (página de teste existente que carregue o componente — usar `empresa.html` com tabela fake registrada via `page.addInitScript`)

**Interfaces:**
- Consumes: `TabelasFiscaisCore.buscar/obter/carregar`.
- Produces (global `SeletorFiscal`):
  - `montar(el: HTMLElement, { id, tabela, valor = '', rotulo, filtro?: (item)=>boolean, data?: string, vazio = 'Digite o código ou parte da descrição' }) -> void` — cria `<label for>`, campo de busca, lista (role listbox) e um `<input type="hidden" id="<id>">` com o código; mudar o valor dispara `change` no hidden. Mostra "código — descrição" do valor atual abaixo do campo; valor que não está na tabela aparece como `"<código> — não encontrado na tabela"`.
  - `limpar(id) -> void`.
- Comportamento: busca com debounce ~150 ms, até 50 resultados, setas/Enter/Esc, clique/toque, botão "×" para limpar. Abre carregando a tabela (`carregar`) se necessário; falha → mensagem de tabela não carregada.

- [ ] **Step 1: e2e**: digitar `"venez"` lista `39253000`; Enter grava hidden `39253000` e dispara change; setas mudam o ativo; Esc fecha; `×` limpa; 390 px sem rolagem horizontal; tema escuro com fundo não branco; valor inicial inexistente mostra "não encontrado na tabela".
- [ ] **Step 2–4:** FAIL → implementar → verde.
- [ ] **Step 5:** commit `feat(nfe-tabelas): seletor fiscal com busca`.

### Task 7: Produtos fiscais usando as tabelas

**Files:**
- Modify: `js/produtos-fiscais-core.js`, `js/produtos-fiscais.js`, páginas que abrem produtos fiscais (`empresa.html`) — scripts `tabelas-fiscais-core.js` e `seletor-fiscal.js`
- Test: `tests/produtos-fiscais-core.test.js`, `tests/e2e/produtos-fiscais.spec.js` (+ ajustar specs que usam os `<select>` antigos: `configuracao-fiscal`, `melhorias-conferencia`, `passo-4-conferencia`, `nfse-servico-nfe` etc. — achar com grep por `pf-`)

**Interfaces:**
- Consumes: Task 1, Task 6.
- `pendencias(item, estado, regime, { data })`: troca as listas fixas `ORIGENS, CSOSN, CST_ICMS, CST_PIS_COFINS, CST_IPI` por consulta às tabelas (`origem, csosn, cst_icms, cst_pis_cofins, cst_ipi`) mantendo os subconjuntos de regra (`ICMS_CRED`, `ICMS_ALIQ`, `ICMS_RED`, `ST_*`, `IPI_ALIQ`, `IBS_COM_GRUPO`…) como estão. Valida com `validarCodigo` e mensagens exatas: NCM (campo "NCM"), CEST ("CEST", se preenchido), CFOP interno/externo ("CFOP dentro do estado"/"CFOP fora do estado"; além da regra de 5xxx/6xxx atual), CST IBS/CBS ("CST do IBS/CBS"), cClassTrib ("cClassTrib"; deve pertencer ao CST escolhido e ter `ind_nfe` = '1': mensagem `"cClassTrib <c> não pertence ao CST <cst>."` / `"cClassTrib <c> não pode ser usado na NF-e."`). Tabela não carregada → uma pendência com a mensagem de não carregada (não uma por campo).
- `normalizarItem`: tira pontos/espaços de `ncm`, `cest`, `cfop_*` (assinatura calculada sobre o valor normalizado, então item conferido com o mesmo código continua conferido).
- UI: os campos acima viram `SeletorFiscal.montar` com filtros: CFOP interno `c => /^[15]/.test(c.codigo)`, externo `/^[26]/`; CST/CSOSN conforme `tabelaIcms(regime)`; cClassTrib `c => c.cst === <CST IBS/CBS atual> && c.ind_nfe === '1'` (remonta ao mudar o CST). Página chama `TabelasFiscaisCore.carregar([...])` antes de renderizar a lista.

- [ ] **Step 1: testes unitários** (tabelas fake): NCM inexistente → pendência exata; NCM vencido → "deixou de valer"; item conferido com `ncm:'6303.92.00'` salvo antes → após normalizar continua `situacao === 'conferido'`; cClassTrib de outro CST → mensagem; tabela ausente → única pendência "Não foi possível carregar a tabela NCM. Recarregue a página.".
- [ ] **Step 2: e2e**: escolher NCM, CFOP, CST pelo seletor e conferir; produto conferido com NCM vencido aparece "⚠ Pendente" com a mensagem e o código não muda; emissão da nota lista o bloqueio.
- [ ] **Step 3–4:** implementar; atualizar specs antigos; `npm test` e e2e dos specs listados verdes.
- [ ] **Step 5:** commit `feat(nfe-tabelas): produtos fiscais usam as tabelas oficiais`.

### Task 8: Configuração, emissão e endereços usando as tabelas

**Files:**
- Modify: `js/fiscal-empresa-core.js`, `js/fiscal-empresa.js`, `js/nota-pedido-core.js`, `js/nota-pedido.js`, `js/nfe-xml-core.js`, `js/nfse-config-core.js`, `empresa.html` e páginas da emissão (`index.html`, `pedidos.html`, `pcp.html`, `financeiro.html` — onde `nota-pedido.js` é carregado)
- Test: unit dos cores tocados + e2e `configuracao-fiscal`, `nfe-envio`, `nfse-servico-nfe`

**Interfaces:**
- `IND_PRES`, `FINALIDADES` (fiscal-empresa-core), `TPAG`, `MOD_FRETE` (nfe-xml-core) e os `COD_UF` (fiscal-empresa-core, nfse-config-core, nota-pedido-core) passam a vir de `ind_pres`, `fin_nfe`, `tpag`, `mod_frete`, `uf`. `nfe-xml-core` roda também no servidor (Node): obter as tabelas por `require('../js/tabelas-fiscais/<nome>.js')` quando `module` existe; no navegador, `TabelasFiscaisCore`. Comportamento do XML não muda (finNFe continua `1` nesta parte; tpag `99` continua exigindo xPag; `90` vPag 0).
- Selects de indPres, finalidade, tPag, modFrete viram `SeletorFiscal` (ou continuam `<select>` populado da tabela quando a lista tiver ≤ 20 itens — decisão do implementador, desde que a origem seja a tabela).
- Município (empresa e destinatário): seletor `municipios` filtrado pela UF escolhida; escolher preenche código IBGE e cidade; CEP continua preenchendo como hoje. UF do destinatário: seletor `uf`.

- [ ] **Step 1: testes**: unitários garantem que as listas vêm das tabelas (ex.: `IND_PRES` igual a `ind_pres.itens`), validação de UF/IBGE usa `uf.ibge`; e2e: escolher município "Curitiba" com UF PR grava `4106902`; emissão com tPag escolhido no seletor continua passando.
- [ ] **Step 2–4:** implementar → `npm test` e e2e dos specs listados verdes.
- [ ] **Step 5:** commit `feat(nfe-tabelas): configuracao e emissao usam as tabelas`.

### Task 9: Cartão "Tabelas fiscais", roteiro e documentação

**Files:**
- Modify: `js/fiscal-empresa.js` (cartão em Configuração Fiscal › Configurar NF-e), `empresa.html`, `FUNCIONALIDADES_SCTECH.txt`, todos os html (cache-bust `20261248a`), `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`
- Create: `docs/tabelas-fiscais-atualizar.md`, `tests/e2e/tabelas-fiscais-cartao.spec.js`

**Interfaces:**
- Cartão lista cada tabela: `titulo`, fonte (link `url`), `ato_ou_versao`, "Vigente em", "Gerada em", `total` códigos. Mostra `avisoAntiga(hoje)` quando houver.
- Roteiro: baixar fontes (lista com URL de cada uma), `npm run tabelas-fiscais`, conferir diff e testes, subir cache-bust, publicar.

- [ ] **Step 1: e2e**: cartão mostra as 21 tabelas com total > 0; com relógio em `gerado_em + 91 dias` aparece o aviso exato; com `+ 89` não aparece.
- [ ] **Step 2–4:** implementar, cache-bust, FUNCIONALIDADES → `npm test` e e2e completo verdes.
- [ ] **Step 5:** commit `feat(nfe-tabelas): cartao de tabelas fiscais e roteiro de atualizacao`.
