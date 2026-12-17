# Produtos fiscais Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Em Configurar NF-e, a área "Gerenciar produtos fiscais": Cortina sob medida e uma Persiana \<Modelo\> por modelo criadas sozinhas, avulsos manuais, classificação fiscal por produto (sem valores inventados) e situação Pendente / Falta conferir / Conferido.

**Architecture:** Regras puras num núcleo novo `js/produtos-fiscais-core.js` (UMD, node --test). Tela em `empresa.html` (área nova dentro da aba Configuração Fiscal) + arquivo novo `js/produtos-fiscais.js`. Dados em `sc_empresa.produtos_fiscais`. `js/fiscal-empresa.js` ganha a área 'nfe-produtos' e o resumo/situação no cartão.

**Tech Stack:** HTML/JS puro, localStorage, node --test, Playwright (harness fora do repo).

**Spec:** docs/superpowers/specs/2026-12-17-produtos-fiscais-design.md

## Global Constraints

- Nenhum código/alíquota pré-preenchido. Padrões só: `descricao` = nome do produto, `unidade` = '' (vazio).
- Nomes na tela: seção "Produtos fiscais"; botão "Gerenciar produtos fiscais"; "+ Novo produto fiscal"; "← Voltar"; caixa "Classificação conferida pelo contador"; situações "⚠ Pendente", "⏳ Falta conferir", "✔ Conferido"; aviso ST "Os valores da substituição tributária são informados na emissão."; persiana sem estoque "nenhuma persiana com este modelo"; campo "Usar a classificação de".
- ids: 'cortina' · 'pers:' + chave · 'av:' + inteiro crescente. Chave do modelo = mesma regra de `ModelosCortinaCore.chaveModeloPersiana` (NFD, sem acento, trim, maiúsculas).
- Nome automático: "Cortina sob medida"; "Persiana " + modelo em Título (cada palavra: 1ª letra maiúscula, resto minúscula, pt-BR).
- Formatos: descrição 1–120; unidade 1–6; unidade_trib 0–6; NCM 8 dígitos; CEST vazio ou 7; origem '0'..'8'; CFOP interno /^5\d{3}$/, externo /^6\d{3}$/; enquadramento IPI 3 dígitos; IBS/CBS CST 3 dígitos e cClassTrib 6 dígitos (ambos vazios ou ambos preenchidos); alíquotas número ≥ 0 e ≤ 100 (R$ por unidade: ≥ 0).
- Tabelas oficiais (código → rótulo curto):
  - Origem: 0 Nacional · 1 Estrangeira — importação direta · 2 Estrangeira — adquirida no mercado interno · 3 Nacional, conteúdo de importação > 40% e ≤ 70% · 4 Nacional, processos produtivos básicos · 5 Nacional, conteúdo de importação ≤ 40% · 6 Estrangeira — importação direta, sem similar nacional (CAMEX) · 7 Estrangeira — mercado interno, sem similar nacional (CAMEX) · 8 Nacional, conteúdo de importação > 70%.
  - CSOSN: 101 Tributada com permissão de crédito · 102 Tributada sem permissão de crédito · 103 Isenção para faixa de receita bruta · 201 Com permissão de crédito e com ST · 202 Sem permissão de crédito e com ST · 203 Isenção para faixa de receita bruta e com ST · 300 Imune · 400 Não tributada · 500 ICMS cobrado anteriormente por ST ou antecipação · 900 Outros.
  - CST ICMS: 00 Tributada integralmente · 02 Monofásica própria · 10 Tributada e com ST · 15 Monofásica própria e com retenção · 20 Com redução da base de cálculo · 30 Isenta ou não tributada e com ST · 40 Isenta · 41 Não tributada · 50 Suspensão · 51 Diferimento · 53 Monofásica com diferimento · 60 ICMS cobrado anteriormente por ST · 61 Monofásica cobrada anteriormente · 70 Com redução da base e com ST · 90 Outras.
  - CST PIS/COFINS (saída): 01 Tributável — alíquota básica · 02 Tributável — alíquota diferenciada · 03 Tributável — alíquota por unidade de medida · 04 Monofásica — revenda a alíquota zero · 05 Substituição tributária · 06 Alíquota zero · 07 Isenta · 08 Sem incidência · 09 Suspensão · 49 Outras operações de saída · 99 Outras operações.
  - CST IPI: 00 Entrada com recuperação de crédito · 01 Entrada tributada com alíquota zero · 02 Entrada isenta · 03 Entrada não tributada · 04 Entrada imune · 05 Entrada com suspensão · 49 Outras entradas · 50 Saída tributada · 51 Saída tributada com alíquota zero · 52 Saída isenta · 53 Saída não tributada · 54 Saída imune · 55 Saída com suspensão · 99 Outras saídas.
- Regras dos campos condicionais: regime 'mei'|'simples' → tabela CSOSN; 'simples_excesso'|'normal' → CST ICMS; sem regime → pendência "Escolha o regime tributário em Dados fiscais da empresa.". `cred_sn` obrigatório em CSOSN 101, 201. `icms_aliq` em CST 00, 10, 20, 51, 70, 90. `icms_red_bc` em CST 20, 70. ST (aviso): CSOSN 201, 202, 203; CST 10, 30, 70. PIS/COFINS: `%` em 01, 02; "R$ por unidade" em 03 (mesmo campo `pis_aliq`/`cofins_aliq`). IPI (se `ipi.usa`): cst e enq obrigatórios; aliq em 00, 49, 50, 99.
- Persiana com `usa_produto`: não exige campos fiscais próprios; alvo precisa existir, não pode ser ela mesma nem um produto que também tem `usa_produto`. Situação = a do alvo.
- Conferência: `conferido = { por, em (ISO), assinatura }`; assinatura = texto estável dos campos fiscais (tudo menos id/tipo/chave/nome/material_id/conferido). Assinatura diferente da atual → situação "Falta conferir". Só pode conferir sem pendências.
- Avulso: `material_id` opcional; o mesmo material não pode estar em dois avulsos (pendência "Este material já está ligado a outro produto fiscal."). Excluir só avulso.
- Dados em `sc_empresa.produtos_fiscais = { itens: [...] }`; toda gravação lê o `sc_empresa` atual e troca só essa chave (não apaga nada mais).
- Sem mudanças em pedidos, estoque, persianas, modelos, NFS-e. CRLF preservado; não usar `sed -i`. Cache-bust final `?v=20261240a` (todos os html da raiz, js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js, inclusive asserções).

## Review Focus

- Abrir a área duas vezes (ou com persianas "ROLÔ" e "Rolô") não duplica "Persiana Rolô".
- Salvar um produto não apaga `sc_empresa.nfe`, `sc_empresa.fiscal`, certificado, logo.
- Regime trocado de Simples para Normal depois de conferido: o código antigo (CSOSN) deixa de valer → produto volta a Pendente.
- Persiana apontando para outra que depois passa a apontar para uma terceira: a primeira fica Pendente (regra de um nível), sem laço.
- Modelo que sumiu do estoque continua na lista com o aviso, com a classificação preservada.

---

### Task 1: Núcleo `produtos-fiscais-core`

**Files:** Create `js/produtos-fiscais-core.js`; Test `tests/produtos-fiscais-core.test.js`

**Interfaces (Produces)** — `window.ProdutosFiscaisCore` / `module.exports`:
- `ORIGENS`, `CSOSN`, `CST_ICMS`, `CST_PIS_COFINS`, `CST_IPI` = `[{ v, l }]` (Global Constraints, nessa ordem).
- `chaveModelo(s) -> string`; `nomeModelo(s) -> 'Persiana Rolô'`.
- `modelosDasPersianas(lista) -> [{ chave, rotulo }]` (distintos por chave, sem vazios, ordenados por rótulo pt-BR).
- `normalizarEstado(x) -> { itens: [] }` (itens normalizados: campos ausentes viram '' / `ipi: { usa:false, cst:'', enq:'', aliq:'' }` / `conferido: null`).
- `sincronizar(estado, modelos) -> { estado, mudou }`: garante 'cortina' e 'pers:<chave>' para cada modelo; não remove nada; não altera itens existentes.
- `tabelaIcms(regime) -> 'csosn'|'cst'|null`.
- `pendencias(item, estado, regime) -> string[]`.
- `assinatura(item) -> string`; `situacao(item, estado, regime) -> 'pendente'|'falta_conferir'|'conferido'`.
- `conferir(item, usuario, agora) -> item novo` (lança Error se houver pendências — o chamador checa antes); `salvarItem(estado, item) -> estado novo` (substitui por id; mantém `conferido` como está — a assinatura decide).
- `novoAvulso(estado, nome) -> item` (id 'av:' + (maior número + 1)); `excluir(estado, id) -> estado` (só 'av:'; demais ignorados; tira `usa_produto` que apontava para ele).
- `ordenar(itens)`: cortina, persianas por nome, avulsos por nome.
- `produtoDoAmbiente(estado, ambiente) -> item|null` (cortina → 'cortina'; `produto_tipo==='persiana'` → 'pers:'+chave de `ambiente.persiana.modelo`, seguindo `usa_produto` um nível) e `produtoDoMaterial(estado, materialId) -> item|null` — para a parte 3.
- `resumo(estado, regime) -> { total, pendentes, falta_conferir, conferidos }`.

- [ ] **Step 1: Testes**: tabelas têm os códigos exatos da Global Constraints; `chaveModelo('Rolô ')==='ROLO'` e igual a `ModelosCortinaCore.chaveModeloPersiana` para 'Double Vision', 'rôlo'; `nomeModelo('DOUBLE VISION')==='Persiana Double Vision'`; `modelosDasPersianas` com 'ROLÔ','Rolô','', null → 1 modelo; `sincronizar` duas vezes → `mudou` false na 2ª, sem duplicar; item existente não é tocado; `pendencias` de item vazio lista NCM/origem/CFOP/unidade; NCM '1234567' recusado; CFOP interno '6102' recusado; regime 'simples' com `icms_cod` '00' → pendência (código não é da tabela CSOSN); CSOSN 101 sem `cred_sn` → pendência; CST 20 exige `icms_aliq` e `icms_red_bc`; PIS 01 sem alíquota → pendência; IPI usa sem enq → pendência; IBS só CST sem cClassTrib → pendência; sem regime → pendência do regime; persiana com `usa_produto` válido → sem pendências próprias e situação do alvo; `usa_produto` para quem também aponta → pendência; material repetido em dois avulsos → pendência; `situacao` completa sem conferido → 'falta_conferir'; `conferir` → 'conferido'; mudar NCM depois → 'falta_conferir'; `excluir('cortina')` ignorado; `excluir('av:1')` limpa `usa_produto`; `produtoDoAmbiente` para cortina, persiana com e sem `usa_produto`; `produtoDoMaterial`; `resumo`.
- [ ] **Step 2:** `npm test` → falha. **Step 3:** implementar (UMD como `js/fiscal-empresa-core.js`; adicionar o arquivo ao `package.json` só se o script de teste listar arquivos). **Step 4:** `npm test` → tudo passa.
- [ ] **Step 5: Commit** `feat(fiscal): núcleo dos produtos fiscais`.

### Task 2: Tela "Gerenciar produtos fiscais"

**Files:** Create `js/produtos-fiscais.js`, `tests/e2e/produtos-fiscais.spec.js`; Modify `empresa.html`, `js/fiscal-empresa.js`, `css/style.css` (só se precisar), `FUNCIONALIDADES_SCTECH.txt`, todos os html da raiz + `js/nfse-emissao.js` + `tests/e2e/nfse-diagnostico.spec.js` (cache-bust).

**Interfaces:** Consumes Task 1. Produces global `ProdutosFiscais = { abrir(), editar(id), salvar(), novo(), excluir(id), conferir() }`; `mostrarAreaFiscal('nfe-produtos')`.

- [ ] **Step 1: e2e** (`entrar` + `page.clock.setFixedTime`, sem rede): com `sc_pers` contendo modelos 'ROLÔ' (2 persianas) e 'DOUBLE VISION' e regime 'simples': abrir `empresa.html#fiscal` → Configurar NF-e mostra "3 produtos · 3 pendentes"; Gerenciar → lista Cortina sob medida, Persiana Double Vision, Persiana Rolô com "⚠ Pendente"; editar Cortina, preencher (NCM 63039200 é só dado de teste), origem 0, CFOP 5102/6102, CSOSN 102, PIS 49, COFINS 49, unidade UN → salvar → "⏳ Falta conferir"; marcar conferência → "✔ Conferido" com o nome do usuário; mudar NCM → volta "⏳ Falta conferir"; CSOSN 101 mostra o campo de crédito; 201 mostra o aviso ST; Persiana Rolô "Usar a classificação de: Cortina sob medida" → situação da cortina; novo avulso ligado a um material → aparece; excluir avulso; recarregar página e reabrir → nada duplicado; `sc_empresa.nfe` e `sc_empresa.fiscal` intactos; regime 'normal' mostra a tabela CST; cartão do início mostra "⚠ N produto(s) fiscal(is) sem conferência" quando a natureza está preenchida.
- [ ] **Step 2:** rodar o spec → falha. **Step 3:** implementar: em `empresa.html`, dentro de `#fis-nfe` depois de "Dados da emissão", seção "Produtos fiscais" (`#nfe-produtos-resumo`, botão `#nfe-gerenciar-produtos`); nova área `#fis-nfe-produtos` (lista `#pf-lista`, formulário `#pf-form`, mensagens `#pf-msg`); trocar o texto da dica final da NF-e para "Transportadora e pagamento, o cálculo dos impostos e o envio à SEFAZ serão tratados nas próximas etapas."; `<script src="js/produtos-fiscais-core.js?v=...">` e `js/produtos-fiscais.js` depois de `js/fiscal-empresa.js`. Sincroniza com `db.persianas` ao abrir Configurar NF-e e a área, gravando só se `mudou`. Conferência usa `getUsuarioLogado().nome`. `atualizarCartoes` passa a considerar `resumo`.
- [ ] **Step 4:** spec novo + `configuracao-fiscal.spec.js` passam; `npm test` passa. Documentar em `FUNCIONALIDADES_SCTECH.txt` (seção da Configuração Fiscal). Cache-bust `20261240a`.
- [ ] **Step 5: Commit** `feat(fiscal): gerenciar produtos fiscais na Configuração Fiscal`.
