# NF-e completa — Parte 1: tabelas oficiais

Data: 19/12/2026. Primeira de cinco partes do projeto "NF-e completa".

## Por que

Diretriz do dono (texto do irmão, 19/12/2026): o sistema deve oferecer a estrutura completa do leiaute oficial da NF-e, com
**todas as opções selecionáveis vindas das tabelas oficiais atualizadas**, sem limitar a uma lista pequena de códigos. O
contador de cada cliente (cortineiros de todo o Brasil, qualquer UF e regime) configura; o sistema oferece os campos,
valida, aponta exatamente o que corrigir e gera o XML. O desenvolvedor **nunca** escolhe ou presume código, enquadramento
ou alíquota.

Escopo do projeto: só NF-e modelo 55 (NFC-e e NFS-e ficam fora por enquanto). Partes, nesta ordem:
1. **Tabelas oficiais** (este documento).
2. Produto fiscal completo (todos os grupos de ICMS/IPI/PIS/COFINS/IBS/CBS, ST, diferimento, redução, cBenef).
3. Operação da nota (tpNF, finalidade, devolução/NFref, indFinal, indIEDest, destinatário completo).
4. Pagamento (incl. grupo card), cobrança (fat/dup) e transporte completos.
5. Validação cruzada (regras de rejeição da SEFAZ antes de transmitir).

## Objetivo da parte 1

Ter dentro do sistema as tabelas oficiais completas, com origem e data, e trocar os campos de código de hoje (listas
curtas digitadas à mão ou texto livre só com formato) por **seletores com busca** sobre essas tabelas, validando que o
código existe e está vigente.

### Não-objetivos (ficam para as partes 2–5)
- Novos grupos/campos de tributação no produto ou no XML (ST, diferimento, redução, gIBSCBS completo etc.).
- Regras de compatibilidade entre campos (ex.: CEST × NCM, cClassTrib × grupos obrigatórios, CFOP × operação).
  Na parte 1 só se guarda nas tabelas o que essas regras vão precisar (indicadores do cClassTrib, ligação CEST–NCM).
- cBenef: não há tabela nacional (cada SEFAZ publica a sua, em PDF/XLS); entra na parte 2 como campo do produto, com
  formato validado e, se possível, tabela por UF importável pelo contador.
- Atualizar tabelas pela internet dentro do sistema (decisão do dono: as tabelas vão junto com o sistema).

### Anti-objetivos (seria falha mesmo funcionando)
- Pré-selecionar ou sugerir código "padrão" para o cliente.
- Tabela incompleta ou montada à mão a partir de memória/site não oficial.
- Item já conferido pelo contador mudar de código sozinho.

## Abordagens consideradas (atualização das tabelas)

- **A — tabelas vão junto com o sistema (escolhida pelo dono).** Geradas a partir das publicações oficiais por scripts de
  desenvolvimento, conferidas, testadas e distribuídas em nova versão do sistema. Funciona sem internet, resultado
  reproduzível e testável. Custo: depende de a SCTech soltar versões.
- B — o sistema baixa da internet ("Atualizar tabelas"). Descartada: só a NCM tem fonte estruturada estável; CEST, CFOP
  e cClassTrib saem em HTML/PDF/planilha que mudam de formato — risco de dado errado na nota.
- C — misto (A + NCM pela internet). Possível evolução futura; não agora.

## Tabelas, fontes e conteúdo

Cada tabela vira um arquivo gerado `js/tabelas-fiscais/<nome>.js` (padrão de `js/bancos-base.js`: script tag, funciona
sem servidor, "não editar à mão"), que registra em `window.TabelasFiscais.<nome>` um objeto:
`{ meta: { nome, fonte, url, ato_ou_versao, vigente_em, gerado_em, total }, itens: [...] }`.

| Tabela | Fonte oficial | Conteúdo de cada item |
|---|---|---|
| NCM | Siscomex Portal Único, JSON público (`portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json?perfil=PUBLICO`) | só códigos de 8 dígitos; `codigo`, `descricao` completa (concatenando os níveis capítulo › posição › subposição › item, porque o JSON traz "- ..." hierárquico), `inicio`, `fim`; `meta.ato_ou_versao` = campo `Ato`, `meta.vigente_em` = `Data_Ultima_Atualizacao_NCM` |
| CEST | Convênio ICMS 142/2018 e alterações (CONFAZ, HTML dos anexos) | `codigo` (7), `descricao`, `segmento` (anexo), `ncms` (lista de NCM/prefixos associados, como publicados) |
| CFOP | Anexo do Convênio s/nº 1970 / Ajustes SINIEF — tabela publicada no Portal da NF-e (Documentos > Diversos, "Tabela CFOP") | `codigo` (4), `descricao`, indicadores que a tabela publicar (ex.: `indExcIBSCBS` na v2.00) guardados sem interpretar |
| CST/CSOSN ICMS, origem, modBC, modBCST, motDesICMS, finNFe, indPres, modFrete, UF, e outras enumerações | XSD oficial já embutido (`servidor/schemas/nfe`, PL_010i) — enumerações + textos das `annotation/documentation`; quando o XSD não traz descrição, MOC/NT | `codigo`, `descricao`; para CST/CSOSN, também em quais grupos `ICMSxx` o código aparece |
| CST IPI, CST PIS/COFINS | MOC da NF-e / tabelas da Receita (as listas fechadas do leiaute) | `codigo`, `descricao` |
| tPag (forma de pagamento) | MOC/NT (o XSD só tem padrão `\d{2}`) | `codigo`, `descricao` |
| CST IBS/CBS e cClassTrib | Informe Técnico 2025.002 (tabela de classificação tributária, planilha do Portal da NF-e; consulta também em `dfe-portal.svrs.rs.gov.br/DFE/TabelaClassificacaoTributaria`) — versão mais recente publicada | CST: `codigo`, `descricao`, todos os indicadores `ind_g*` da tabela. cClassTrib: `codigo` (6), `cst`, `nome`, `descricao`, `tipo_aliquota`, `p_red_ibs`, `p_red_cbs`, `inicio`, `fim`, `ind_nfe` (pode usar na NF-e), demais indicadores `ind_g*`, `tp_rbsn`, `ind_doacao`. Guardados como publicados, sem interpretar |
| cCredPres | mesma publicação (tabela de crédito presumido) | `codigo`, `descricao`, indicadores, vigência |
| Municípios IBGE | API do IBGE (`servicodados.ibge.gov.br/api/v1/localidades/municipios`) | `codigo` (7), `nome`, `uf` |
| Países (cPais) | Tabela de países do Bacen/Siscomex usada na NF-e | `codigo`, `nome` |

Regras dos geradores:
- Um script por tabela em `tools/tabelas-fiscais/`, rodado à mão por quem mantém o sistema (`npm run tabelas-fiscais`
  roda todos). Baixa da fonte quando há arquivo estruturado (NCM, IBGE); para fontes em planilha/PDF/HTML, lê o arquivo
  oficial salvo em `tools/tabelas-fiscais/fontes/` (com data no nome), que fica no repositório para auditoria quando o
  tamanho permitir.
- O gerador **para com erro** (não gera arquivo) se a estrutura da fonte não for a esperada (colunas, total mínimo de
  linhas, códigos fora do formato, duplicados). Nunca gera tabela pela metade.
- Saída determinística (ordenada por código) para o diff mostrar exatamente o que mudou entre versões.
- Testes nunca acessam a internet: os testes dos geradores usam amostras pequenas das fontes em `tests/fixtures/`.

## No sistema

### Carregamento
- Os arquivos de tabela entram por `<script>` (com o cache-bust de sempre) **só nas páginas que usam**
  (Configuração Fiscal/empresa, emissão da nota a partir do pedido, e onde mais o seletor aparecer). NCM é o maior
  (estimativa 1–2 MB depois de enxugado); aceitável (o `app.js` já tem 1,2 MB).
- Um núcleo puro `js/tabelas-fiscais-core.js` (UMD, testado com `node --test`) oferece:
  `buscar(tabela, texto, { filtro, data, limite })` (por código ou por palavras da descrição, sem acento/maiúscula),
  `obter(tabela, codigo)`, `vigente(item, data)`, `meta(tabela)`.

### Seletor com busca
- Componente único (`js/seletor-fiscal.js`) que substitui os `<select>`/inputs de código: campo de texto; ao digitar,
  lista de até N resultados "código — descrição"; teclado (setas/Enter/Esc) e toque; mostra o código escolhido com a
  descrição embaixo. Funciona em 390 px e no tema escuro.
- Nada vem preenchido. Valor gravado continua sendo só o código (compatível com os dados de hoje).
- Filtros de contexto onde a tabela pede, sem escolher pelo usuário: CFOP interno só 5xxx/1xxx e externo só 6xxx/2xxx
  (conforme o campo); CST/CSOSN conforme o regime (como hoje); cClassTrib só do CST de IBS/CBS escolhido e com
  `ind_nfe`; códigos fora de vigência não aparecem na busca.

### Campos que passam a usar tabela nesta parte
- Produto fiscal: NCM, CEST, origem, CFOP interno/externo, CST/CSOSN ICMS, CST IPI, CST PIS, CST COFINS, CST IBS/CBS,
  cClassTrib, cAtivSN (já é lista).
- Configuração da NF-e: presença do comprador (indPres), finalidade.
- Emissão: forma de pagamento (tPag), modalidade de frete, UF e município do destinatário (município por UF + nome,
  além do CEP que já preenche o código).
- Dados fiscais da empresa: município (mesma busca).
- As listas fixas espalhadas no código (`ORIGENS`, `CST_ICMS`, `CSOSN`, `TPAG`, `MOD_FRETE`, `IND_PRES`,
  `FINALIDADES`, `COD_UF` duplicado em 3 arquivos) passam a ler das tabelas. A lógica que hoje depende de subconjuntos
  (ex.: quais CST pedem alíquota, quais CST de IBS/CBS o XML sabe gerar) **não muda nesta parte**; códigos válidos na
  tabela mas que o XML ainda não gera continuam dando o erro claro de hoje ("ainda não é gerado no XML") até a parte 2.

### Validação nesta parte
- Código que não existe na tabela → pendência no produto/configuração, com o nome do campo e o código
  ("NCM 12345678 não existe na tabela NCM vigente em 19/12/2026").
- Código existe mas está fora de vigência na data de emissão → pendência ("NCM … deixou de valer em dd/mm/aaaa").
- Item conferido pelo contador cujo código deixou de existir/vigorar vira "⚠ Pendente" com essa mensagem; o código
  gravado **não é trocado**. Ao corrigir, precisa conferir de novo (regra atual da assinatura).
- A emissão já bloqueia com produto pendente (regra atual); a lista de bloqueios mostra a mensagem acima.

### Tela "Tabelas fiscais"
- Em Configuração Fiscal › Configurar NF-e, um cartão "Tabelas fiscais" lista cada tabela: nome, fonte (link), versão/ato,
  vigente em, gerada em, quantidade de códigos.
- Aviso "Esta versão do sistema tem tabelas de dd/mm/aaaa. Atualize o sistema." quando a tabela NCM ou cClassTrib tiver
  mais de 90 dias de geração (prazo escolhido pelo desenvolvedor; ajustável).

### Manutenção (para quem mantém o sistema)
- `docs/` ganha um roteiro curto "Como atualizar as tabelas fiscais": baixar as fontes, rodar `npm run tabelas-fiscais`,
  conferir o diff e os testes, subir a versão (cache-bust) e publicar.

## Restrições
- Vanilla JS/HTML + localStorage; núcleos puros UMD testados com `node --test`; e2e Playwright no harness fora do repo.
- Arquivos editados preservando CRLF; cache-bust no padrão `?v=AAAAMMDDx` em todas as páginas.
- Nenhum teste acessa serviço externo real (SEFAZ, Siscomex, IBGE, CONFAZ).
- Nenhuma dependência nova sem autorização do dono (geradores usam só Node; planilha `.xlsx` lida sem biblioteca nova
  — se for inviável, usar a versão CSV/HTML oficial ou pedir autorização).
- Dados não saem do computador (tabelas são públicas; nada do cliente é enviado).

## Decisões do desenvolvedor (após a leitura do revisor)
- **Obtenção das fontes:** quem constrói baixa as publicações oficiais (Portal da NF-e, CONFAZ, Siscomex, IBGE, Receita) e
  salva em `tools/tabelas-fiscais/fontes/`. Se algum portal recusar acesso automático, o dono baixa pelo navegador e
  entrega o arquivo — nunca usar site não oficial nem memória.
- **Descrições:** vêm da fonte oficial (MOC, anexos, documentation do XSD). Se a fonte oficial não trouxer descrição de um
  código, o item vai só com o código e descrição vazia — nada inventado.
- **CFOP:** fonte principal = texto oficial do Convênio s/nº 1970 (Anexo, CFOP consolidado) no CONFAZ, em HTML, mais os
  Ajustes SINIEF posteriores que criaram códigos. Indicadores da "Tabela CFOP" do Portal (ex.: indExcIBSCBS) entram só se
  a tabela oficial estiver legível sem biblioteca nova; senão ficam para a parte 5.
- **Planilhas (.xlsx):** lidas sem biblioteca nova (o .xlsx é um zip com XML; Node lê com zlib). PDF não é lido por
  programa: se uma fonte só existir em PDF, procurar a versão HTML/planilha oficial equivalente.
- **Vigência:** tabela sem datas por item (CFOP, CST, tPag, CEST…) → o que não está na tabela atual "não existe na
  tabela vigente". Tabela com datas (NCM, cClassTrib, cCredPres) guarda também os itens vencidos que a fonte trouxer, para
  a mensagem "deixou de valer em dd/mm/aaaa"; vencidos não aparecem na busca.
- **NCM:** aceita o que o leiaute permite (padrão do XSD e MOC: 8 dígitos, e "00" onde o leiaute admite); a busca oferece
  os de 8 dígitos e o "00" com a descrição oficial do MOC.
- **Dados já salvos:** códigos válidos continuam conferidos; só o que não existe/não vigora vira "⚠ Pendente" (é o
  comportamento correto). Antes, normalizar formato (tirar pontos/espaços de NCM, CEST, CFOP) sem mudar o valor.
- **CEST × NCM:** na parte 1 só guardado na tabela; filtro/conferência fica para a parte 5.
- **Carregamento:** se o tamanho pesar (NCM + municípios), carregar o arquivo por script inserido só quando o seletor é
  usado; decisão do construtor, desde que funcione sem servidor.
- **Aviso de tabela antiga:** pela data de geração (`gerado_em`), 90 dias.

## O que fica para o construtor
- Formato interno exato dos arquivos gerados e índices de busca (desde que caibam no carregamento por script e a busca
  responda rápido com ~10 mil NCM).
- Layout do seletor, quantidade de resultados exibidos, debounce.
- Qual versão de cada fonte usar: sempre a mais recente oficial disponível na data da geração, registrada no `meta`.
