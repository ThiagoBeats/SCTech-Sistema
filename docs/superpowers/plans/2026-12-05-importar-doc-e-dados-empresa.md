# Ajustes 05/12 — importar nota/boleto com CNPJ e credor; Dados da Empresa sem os campos fiscais repetidos

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Pedido do dono (2026-12-05):**
- "ao importar nota/boleto, o sistema deve tentar puxar automaticamente o cnpj/cpf e o credor/fornecedor. isso para todo tipo de guia."
- "em configurar empresa>>dados da empresa, remova os campos 'regime tributário', '% de imposto estimado', 'tipo de nota mais usado'. esses campos já vão ser preenchidos em fiscal e nfs-e."

## Global Constraints
- Vanilla JS sem build; textos em português; layout atual mantido fora do que o item pede.
- `?v=20261223a` em todas as páginas da raiz.
- Manter fim de linha (git `core.autocrlf=true`); specs e2e novos em CRLF; relógio fixo; sem rede real (interceptar `publica.cnpj.ws`, ViaCEP, BrasilAPI).
- Nunca adivinhar: dado que não dá para ler ou deduzir com segurança fica vazio para o usuário preencher (como hoje). O CNPJ/CPF da própria empresa e o do pagador nunca viram credor.
- Atualizar `FUNCIONALIDADES_SCTECH.txt`. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

### Task 1: importar nota/boleto puxa CNPJ/CPF e credor em todo tipo de documento
**Hoje:** `js/app.js` `_extrairCamposGenericos` (≈ linha 17180) usa `BoletoCore.ler` (`js/boleto-core.js`). Boleto bancário: beneficiário por rótulo. Guias (DARF, DAS, GPS, FGTS, DAE, DAM, GNRE): nome = órgão fixo/por UF/cidade (`orgaoDaGuia`), CNPJ só quando aparece na MESMA linha do nome do órgão (`docDoOrgao`) — quase sempre fica sem CNPJ. Conta de consumo (código de barras de arrecadação/convênio, 48 dígitos): só `orgao` pelo segmento, sem credor nem CNPJ. Nota (XML/DANFE): conferir o que já sai.
**Fazer (no núcleo puro, com testes):**
1. **Guias federais** — sem CNPJ no texto, usar o do órgão arrecadador: DARF, DAS e GPS → credor "Receita Federal do Brasil", CNPJ `00.394.460/0058-87`; FGTS → "Caixa Econômica Federal", CNPJ `00.360.305/0001-04`. Marcar `origemDoc:'tabela'` e mostrar na tela "CNPJ do órgão arrecadador — confira". CNPJ impresso no documento ao lado do órgão sempre vence a tabela.
2. **Guias estaduais/municipais (DAE, GNRE, DAM e outras)** — procurar o CNPJ do órgão num bloco de até 3 linhas em volta do nome do órgão (Secretaria da Fazenda, SEFAZ, Prefeitura, Município de…, Fundo/Autarquia) e nas 15 primeiras linhas (cabeçalho), aceitando só CNPJ diferente do da empresa e do contribuinte/pagador (CNPJ/CPF que aparece junto de "contribuinte", "pagador", "sacado", "razão social do contribuinte", "CPF/CNPJ do contribuinte" nunca entra). Credor = nome do órgão como está no documento quando houver (ex. "Prefeitura Municipal de Curitiba", "Secretaria de Estado da Fazenda do Paraná"); senão o atual (por UF/cidade).
3. **Contas de consumo (convênio)** — energia, água, gás, telefone/internet etc.: credor = razão social/nome da empresa emissora (cabeçalho: linha com CNPJ que não é da empresa/pagador, ou a linha logo acima dele); CNPJ dela; sem nome, deixa o segmento como hoje.
4. **Boleto com CPF** de beneficiário (pessoa física): aceitar CPF válido (dígito verificador) como documento do credor.
5. **Nota (XML NF-e/NFS-e e DANFE em PDF)** — garantir CNPJ/CPF e nome do emitente/prestador (XML pelos campos; DANFE por rótulo "Emitente"/"Razão social" junto da chave; se só o CNPJ, a consulta pública como hoje).
6. **Fornecedor cadastrado** — para qualquer tipo, se o CNPJ/CPF lido bater com um fornecedor, usar o nome do cadastro e ligar o lançamento a ele (como hoje para boleto).
7. Consulta pública de CNPJ (`publica.cnpj.ws`) também para guias estaduais/municipais e contas de consumo quando há CNPJ e não há nome (hoje fica de fora para guias).
**Testes:** unitários em `tests/boleto-core.test.js` com as fixtures de `tests/fixtures/boletos/` (adaptar/estender: DARF, DAS, GPS, FGTS sem CNPJ → tabela; DAE/GNRE/DAM com CNPJ do órgão 1–3 linhas abaixo do nome → lido; CNPJ do contribuinte nunca; conta de consumo nova fixture `conta-energia.txt` e `conta-agua.txt` com emissora + CNPJ; boleto com CPF do beneficiário; DANFE em texto com emitente). e2e: importar uma guia (DAS) e uma conta de consumo preenche CNPJ e credor no formulário; texto "CNPJ do órgão arrecadador — confira" aparece só na guia federal.

### Task 2: Dados da Empresa sem "Regime tributário", "% de imposto estimado" e "Tipo de nota mais usado"
**Hoje:** `empresa.html` (≈ linhas 115–140: `emp-regime`, `emp-aliquota`, `emp-nota-tipo`); `js/app.js` grava/lê `regime_tributario`, `aliquota_estimada`, `nota_tipo_padrao` (≈ 561–590 e 1550–1565). `aliquota_estimada` é usada pelo Resultado do mês (`js/app.js` ≈ 17728, imposto estimado sobre o faturamento); `nota_tipo_padrao` por `FiscalCore.tipoPadrao` (padrão `nfse`).
**Fazer:**
1. Tirar os três campos da tela (e as dicas/rodapés ligados a eles); não apagar os dados antigos gravados.
2. Resultado do mês passa a pegar o % estimado da configuração fiscal: nova função pura `NfseConfigCore.aliquotaEstimada(fiscal)` → ME-EPP (`op_simples '3'`): `tot_trib.p_sn`; não optante (`'1'`): `fed + est + mun`; MEI (`'2'`): `0`; sem configuração/valor: `null`. No Resultado: usar `aliquotaEstimada(fiscal)`; se `null`, cair no `aliquota_estimada` antigo gravado (empresas que já tinham), senão 0 — e, quando vier de lá, a tela do Resultado mostra a origem: "Imposto estimado: X% (Configurações fiscais)".
3. `tipoPadrao` fica sempre `nfse` quando não há `nota_tipo_padrao` (já é); nada mais lê o campo da tela.
**Testes:** unitário de `aliquotaEstimada` (ME-EPP, não optante, MEI, vazio); e2e: Dados da Empresa não mostra os três campos; salvar Dados da Empresa não apaga `fiscal` nem os valores antigos; Resultado usa o % da aba Fiscal (ME-EPP 6% → imposto estimado 6% do faturamento) e, sem configuração fiscal, o antigo gravado.
