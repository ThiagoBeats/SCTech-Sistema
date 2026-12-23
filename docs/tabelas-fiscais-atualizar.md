# Como atualizar as tabelas fiscais da NF-e

As tabelas (NCM, CEST, CFOP, CST, tPag, municípios etc.) ficam em `js/tabelas-fiscais/*.js`. Esses arquivos são **gerados**
(têm o cabeçalho `// GERADO por tools/tabelas-fiscais/... — nao editar a mao`): nunca edite à mão. Para atualizar, baixe a fonte
oficial, rode o gerador, confira o resultado e publique. O sistema avisa (Configuração Fiscal > Configurar NF-e > Tabelas fiscais)
quando a NCM ou o cClassTrib tem mais de 90 dias.

Quando atualizar: ao sair resolução da Gecex (NCM), nova versão de Informe Técnico (cClassTrib, CFOP, tPag...), novo pacote de
leiaute da NF-e, ou quando o aviso de tabela antiga aparecer.

## 1. Baixar as fontes

Fontes **automáticas** (o gerador baixa sozinho; com `--local` ele usa o que já está salvo):

| Tabela | Fonte oficial | Endereço |
|---|---|---|
| ncm | Siscomex - Classif (JSON público) | https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json?perfil=PUBLICO |
| uf, municipios | IBGE - API de localidades | https://servicodados.ibge.gov.br/api/v1/localidades/estados e https://servicodados.ibge.gov.br/api/v1/localidades/municipios |
| cest | CONFAZ - Convênio ICMS 142/18 (texto consolidado, HTML) | https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV142_18 |

Fontes **manuais** (o Portal da NF-e exige uma sessão do navegador; abra o link, vá em "Documentos > Diversos", baixe a planilha mais
recente do item indicado e salve em `tools/tabelas-fiscais/fontes/` com o nome exato abaixo). Lista:
https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=/NJarYc9nus=

| Tabela | Item no portal | Salvar como (AAAA-MM-DD = data de publicação no portal) |
|---|---|---|
| cfop | "Tabela de CFOP" (IT 2023.002) | `cfop-it2023002-vX.XX-AAAA-MM-DD.xlsx` |
| tpag | "Tabela de Meios de pagamento" | `tpag-AAAA-MM-DD.xlsx` |
| paises | "Tabela de Países" (NT 2018.003) | `paises-nt2018003-vX.XX.ods` (o gerador lê o nome fixo `paises-nt2018003-v1.01.ods`; ajuste a constante `ARQUIVO` em `gerar-paises.js` se a versão mudar) |
| cclasstrib, cst_ibscbs | "Tabela de Classificação Tributária do IBS e CBS" (IT 2025.002) | `rtc-cclasstrib-it2025002-vX.XX-AAAA-MM-DD.xlsx` |
| cind_op | Anexo VII (indicador da operação, cIndOp) da NT 009 do Comitê Gestor da NFS-e (https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc) | `cindop-anexo-vii-vX.XX.XX.xlsx` (o gerador lê só do arquivo local, sem rede) |
| ccredpres | "Tabela de Código de Crédito Presumido do IBS e CBS" (IT 2025.002) | `rtc-ccredpres-it2025002-vX.XX-AAAA-MM-DD.xlsx` |

O gerador usa o arquivo mais recente de cada nome. Não apague as planilhas antigas (ficam como histórico).

As fontes automáticas (ncm, ibge, cest) são salvas com a data do dia (ex.: `ncm-AAAA-MM-DD.json`). Depois de uma geração bem-sucedida, apague a cópia datada anterior de cada uma, para `fontes/` guardar só a mais recente.

Tabelas que vêm do **esquema (XSD) oficial** da NF-e: origem, cst_icms, csosn, mod_bc, mod_bc_st, mot_des_icms, cst_ipi,
cst_pis_cofins, fin_nfe, ind_pres e mod_frete. Para atualizar, baixe o novo pacote de leiaute no Portal da
NF-e (https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=) e copie os `.xsd` para
`servidor/schemas/nfe` (substituindo os antigos; veja o `LEIA-ME.txt` da pasta).

Nunca use site que não seja oficial e nunca preencha tabela de memória. Se a fonte oficial não trouxer descrição, a descrição fica
vazia.

## 2. Gerar

```
npm run tabelas-fiscais            # baixa NCM, IBGE e CEST e lê as planilhas salvas
npm run tabelas-fiscais -- --local # não baixa nada: usa só o que já está em tools/tabelas-fiscais/fontes
```

O gerador **para com erro e não escreve nada** se a fonte mudou de estrutura (coluna ausente, poucos códigos, código fora do formato,
duplicado). O `npm run tabelas-fiscais` também **para no primeiro gerador que falhar** (os seguintes não rodam); confira `git status` antes de continuar. Nesse caso, não force: veja o que mudou na fonte e ajuste o gerador (`tools/tabelas-fiscais/gerar-*.js`) com teste.

## 3. Conferir

1. `git diff --stat js/tabelas-fiscais`: só devem mudar as tabelas cuja fonte mudou (mais a data `gerado_em` das regeneradas) e o `_metas.js`, que o gerador refaz sozinho a cada tabela escrita (resumo usado pela tela para o aviso de tabela antiga).
2. Abra o diff das tabelas pequenas e confira se as mudanças fazem sentido (códigos novos, `fim` de vigência, descrições).
3. `npm test` tem de passar inteiro. Se algum produto fiscal conferido passar a usar código que deixou de valer, a tela mostra a
   pendência na hora (o sistema nunca troca o código sozinho).
4. Rode os testes de tela (`tests/e2e`: pelo menos `tabelas-fiscais-cartao`, `produtos-fiscais*`, `configuracao-fiscal`,
   `nota-do-pedido`), seguindo `tests/e2e/README.md`.

## 4. Publicar

1. Suba o cache-bust: troque o `?v=AAAAMMDDNNx` atual pelo novo em **todos os `.html` da raiz**, em `js/nfse-emissao.js` e em
   `tests/e2e/nfse-diagnostico.spec.js` (inclusive as asserções). Sem isso o navegador do cliente continua com a tabela antiga.
2. Faça o commit (tabelas geradas, fontes novas em `tools/tabelas-fiscais/fontes`, cache-bust) e abra o pull request.
3. Depois do merge, publique como de costume. Em Configuração Fiscal > Configurar NF-e > "Tabelas fiscais" a data "Gerada em" deve ser a nova e o aviso de tabela
   antiga some.
