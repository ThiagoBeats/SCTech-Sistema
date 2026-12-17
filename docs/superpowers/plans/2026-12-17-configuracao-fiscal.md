# Configuração Fiscal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar a aba "Fiscal e NFS-e" em "Configuração Fiscal": dados fiscais da empresa compartilhados no topo, e dois acessos (Configurar NFS-e, Configurar NF-e com Dados da emissão).

**Architecture:** Regras puras num núcleo novo `js/fiscal-empresa-core.js` (UMD, node --test). Tela em `empresa.html` + arquivo novo `js/fiscal-empresa.js`. A NFS-e existente (`js/nfse-config.js`, `sc_empresa.fiscal`) continua igual por dentro; recebe os valores compartilhados por cópia derivada ao salvar.

**Tech Stack:** HTML/JS puro, localStorage, node --test, Playwright (harness fora do repo).

**Spec:** docs/superpowers/specs/2026-12-17-configuracao-fiscal-design.md

## Global Constraints

- Nomes na tela: aba "Configuração Fiscal"; card "Dados fiscais da empresa"; cartões "Configurar NFS-e" e "Configurar NF-e"; botão "← Voltar"; seção "Dados da emissão"; botão "Salvar dados fiscais".
- Regimes (valor → rótulo): 'mei' → "MEI" · 'simples' → "Simples Nacional (ME/EPP)" · 'simples_excesso' → "Simples Nacional — excesso de sublimite" · 'normal' → "Regime Normal (Lucro Presumido ou Real)".
- op_simples da NFS-e: mei → '2'; simples/simples_excesso → '3'; normal → '1'. CRT da NF-e: simples 1, simples_excesso 2, normal 3, mei 4.
- NF-e Dados da emissão: modelo '55' fixo; série inteiro 0–999; próximo número inteiro 1–999999999; ambiente 'homologacao' (padrão) | 'producao'; finalidade '1' (padrão) | '2' | '3' | '4' com rótulos "1 — Normal", "2 — Complementar", "3 — Ajuste", "4 — Devolução"; natureza da operação texto ≤ 60.
- Nenhuma alíquota/código tributário inventado. Certificado: armazenamento e regras de hoje (nunca guardar senha).
- Dados em `sc_empresa` (já no backup). Não reconstruir a NFS-e; seus leitores de `sc_empresa.fiscal` continuam funcionando.
- `data-tab="fiscal"` e âncora `#fiscal` mantidos. Resto de Configurar Empresa sem mudança.
- CRLF preservado; não usar `sed -i`. Cache-bust final `?v=20261239a` (todos os html da raiz, js/nfse-emissao.js, tests/e2e/nfse-diagnostico.spec.js, inclusive asserções).

## Review Focus

- Empresa que já tinha a NFS-e configurada: abre a aba e vê CEP/IBGE/município/UF/IM/regime já preenchidos, sem salvar nada antes.
- Salvar dados fiscais não apaga nada de `sc_empresa.fiscal` (serviço, ISS, numeração DPS, municípios) nem do resto de `sc_empresa` (logo, feriados, layouts).
- Mudar a razão social na aba Dados da Empresa aparece na Configuração Fiscal e vice-versa (mesmo campo gravado).
- Emissão de NFS-e e diagnóstico continuam lendo os mesmos valores (CEP/IBGE/IM/op_simples) depois de salvar pela área nova.
- Inscrição estadual "isento" (minúsculo) é aceita como "ISENTO".

---

### Task 1: Núcleo `fiscal-empresa-core`

**Files:**
- Create: `js/fiscal-empresa-core.js`; Test: `tests/fiscal-empresa-core.test.js`

**Interfaces (Produces)** — `window.FiscalEmpresaCore` / `module.exports`:
- `REGIMES` = `[{ v, l }]` na ordem da Global Constraints; `FINALIDADES` = `[{ v:'1', l:'1 — Normal' }, …]`.
- `opSimplesDoRegime(r) -> '1'|'2'|'3'|''`; `regimeDoOpSimples(op) -> 'normal'|'mei'|'simples'|''`; `crtDoRegime(r) -> 1|2|3|4|null`.
- `dadosFiscais(emp) -> { cnpj, razao_social, nome_fantasia, cep, logradouro, numero, complemento, bairro, municipio, uf, municipio_ibge, inscricao_estadual, inscricao_municipal, regime }` — campo vazio no topo cai no de `emp.fiscal` (cep, municipio_ibge, municipio_nome→municipio, uf, inscricao_municipal, op_simples→regime); `municipio` vem de `emp.cidade`.
- `normalizarDados(d)`: CNPJ só dígitos; CEP só dígitos; textos aparados; razão/fantasia/logradouro/bairro/município em maiúsculas pt-BR; IE "isento" → "ISENTO", senão só dígitos; IBGE só dígitos; UF maiúscula.
- `validarDados(d) -> string[]` (pendências, em português): CNPJ com 14 dígitos e dígitos verificadores válidos; razão social; CEP 8 dígitos; logradouro; número; bairro; município; UF válida; IBGE 7 dígitos começando pelo código da UF; regime; IE obrigatória ("ou ISENTO").
- `aplicarNaEmpresa(emp, d) -> emp novo`: grava os compartilhados no topo (`cidade` = município); preserva todo o resto; `fiscal` recebe `cep, municipio_ibge, municipio_nome, uf, inscricao_municipal, op_simples` derivados (cria `fiscal` só se já existir ou se houver dados); se `emp.endereco` vazio, monta "LOGRADOURO, NÚMERO[ - COMPLEMENTO] - BAIRRO, MUNICÍPIO - UF, CEP 00000-000".
- `normalizarNfe(x)` (padrões da Global Constraints; série/próximo inválidos → NaN para a validação reclamar) e `validarNfe(n) -> string[]`.

- [ ] **Step 1: Testes** cobrindo: mapeamentos de regime (todos os pares); `dadosFiscais` com só `fiscal` preenchido → herda CEP/IBGE/município/UF/IM/regime; topo preenchido vence `fiscal`; `normalizarDados` (IE "isento", máscaras removidas, maiúsculas); `validarDados` com CNPJ de DV inválido, IBGE de outra UF, IE vazia; `aplicarNaEmpresa` preserva `fiscal.servico`, `fiscal.dps`, `logo_base64`, `feriados_municipais` e grava `fiscal.op_simples` '3' para 'simples_excesso'; endereço montado só quando vazio; `normalizarNfe({})` → `{ modelo:'55', serie:1, proximo_numero:1, ambiente:'homologacao', finalidade:'1', natureza_operacao:'' }`; `validarNfe` recusa série 1000, próximo 0, natureza com 61 caracteres.
- [ ] **Step 2:** `npm test` → falha. **Step 3:** implementar. **Step 4:** `npm test` → passa.
- [ ] **Step 5: Commit** `feat(fiscal): núcleo dos dados fiscais compartilhados e da NF-e`.

### Task 2: Aba Configuração Fiscal — dados compartilhados

**Files:**
- Create: `js/fiscal-empresa.js` (tela; carregado em empresa.html depois de nfse-config.js)
- Modify: `empresa.html` (renomear a aba; card Dados fiscais no topo; mover o card do certificado para dentro dele; cartões NFS-e/NF-e; envolver a configuração atual da NFS-e num painel), `js/nfse-config.js` (o que ele lia de CEP/município/UF/IBGE/IM/"Simples Nacional" passa a vir de `FiscalEmpresaCore.dadosFiscais(emp)`; esses campos saem da área NFS-e), `js/app.js` só se necessário (ex.: `ABAS_EMPRESA`, reaproveitar a consulta de CNPJ/CEP), `css/style.css`
- Test: `tests/e2e/configuracao-fiscal.spec.js` (novo); ajustar specs existentes da aba fiscal/NFS-e que procurem textos/ids movidos

**Interfaces:** Consumes Task 1. Produces: painéis `#fis-dados`, `#fis-nfse`, `#fis-nfe` (este vazio por enquanto) e função `mostrarAreaFiscal('inicio'|'nfse'|'nfe')`.

- [ ] **Step 1: e2e falhando:**
  - empresa com só `fiscal` antigo (CEP, IBGE, município, UF, IM, op_simples '3') → aba "Configuração Fiscal" mostra esses valores e regime "Simples Nacional (ME/EPP)";
  - CNPJ completo (rota da BrasilAPI interceptada) preenche razão, fantasia, CEP, logradouro, número, complemento, bairro, município, UF;
  - salvar → `sc_empresa` tem os campos no topo; `fiscal.servico`/`fiscal.dps` intactos; `fiscal.op_simples` derivado; razão social aparece igual na aba Dados da Empresa;
  - pendência (IE vazia) mostra mensagem e não grava;
  - cartões mostram ✔/⚠; "Configurar NFS-e" abre a configuração de hoje sem os campos movidos e "← Voltar" volta;
  - certificado aparece dentro de Dados fiscais.
- [ ] **Step 2:** rodar → falha. **Step 3:** implementar. **Step 4:** spec novo + todos os specs `nfse-*`, `fiscal*`, `empresa*`, `certificado*` (grep) → passam; `npm test` passa.
- [ ] **Step 5: Commit** `feat(fiscal): aba Configuração Fiscal com dados fiscais compartilhados`.

### Task 3: Configurar NF-e — Dados da emissão

**Files:**
- Modify: `empresa.html` (painel `#fis-nfe`), `js/fiscal-empresa.js`, `css/style.css`; cache-bust `?v=20261239a`; `FUNCIONALIDADES_SCTECH.txt`
- Test: `tests/e2e/configuracao-fiscal.spec.js` (acrescentar)

- [ ] **Step 1: e2e falhando:** abrir Configurar NF-e → campos da Global Constraints com padrões (modelo 55 só leitura, série 1, próximo 1, Homologação, "1 — Normal"); salvar grava `sc_empresa.nfe` sem tocar em `fiscal`; série 1000 → erro e nada gravado; seções futuras aparecem com "nas próximas etapas"; cartão NF-e mostra ⚠ enquanto dados fiscais ou natureza da operação estiverem pendentes e ✔ quando tudo ok.
- [ ] **Step 2:** rodar → falha. **Step 3:** implementar. **Step 4:** specs da Task 2 + `nfse-diagnostico.spec.js` → passam; `npm test` passa.
- [ ] **Step 5:** cache-bust e FUNCIONALIDADES (seção Configurar Empresa).
- [ ] **Step 6: Commit** `feat(fiscal): Configurar NF-e com dados da emissão`.
