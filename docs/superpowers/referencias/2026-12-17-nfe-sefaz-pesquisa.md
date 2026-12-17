# Pesquisa NF-e modelo 55 (layout 4.00) - emissao direta a SEFAZ (data: 2026-12-17)

Legenda: [OFICIAL] = Portal Nacional da NF-e baixado/lido hoje; [SEC] = fonte secundaria (sped-nfe, npm, etc).
Obs: o portal tem cadeia TLS que o WebFetch nao valida; as paginas foram lidas com curl -k (so conteudo publico).
Base portal: https://www.nfe.fazenda.gov.br/portal/ (links "exibirArquivo.aspx?conteudo=<id>" abaixo).

## 1. Autorizador por UF + contingencia

Fonte [OFICIAL]: https://www.nfe.fazenda.gov.br/portal/webServices.aspx ("Relacao de Servicos Web")
- SVAN existe, mas hoje atende SO o MA.
- SVRS (demais servicos da NF-e): AC, AL, AP, CE, DF, ES, PA, PB, PI, RJ, RN, RO, RR, SC, SE, TO.
- SEFAZ propria: AM, BA, GO, MG, MS, MT, PE, PR, RS, SP.
- SVC-AN (contingencia, tpEmis=6): AC AL AP CE DF ES MG PA PB PI RJ RN RO RR RS SC SE SP TO.
- SVC-RS (contingencia, tpEmis=7): AM BA GO MA MS MT PE PR.
- AN (Ambiente Nacional): so RecepcaoEvento (eventos do destinatario/fisco) e NFeDistribuicaoDFe; nao autoriza NF-e.

| UF | Autorizador normal | Contingencia | UF | Autorizador normal | Contingencia |
|----|----|----|----|----|----|
| AC | SVRS | SVC-AN | PB | SVRS | SVC-AN |
| AL | SVRS | SVC-AN | PE | propria | SVC-RS |
| AM | propria | SVC-RS | PI | SVRS | SVC-AN |
| AP | SVRS | SVC-AN | PR | propria | SVC-RS |
| BA | propria | SVC-RS | RJ | SVRS | SVC-AN |
| CE | SVRS | SVC-AN | RN | SVRS | SVC-AN |
| DF | SVRS | SVC-AN | RO | SVRS | SVC-AN |
| ES | SVRS | SVC-AN | RR | SVRS | SVC-AN |
| GO | propria | SVC-RS | RS | propria | SVC-AN |
| MA | SVAN | SVC-RS | SC | SVRS | SVC-AN |
| MG | propria | SVC-AN | SE | SVRS | SVC-AN |
| MS | propria | SVC-RS | SP | propria | SVC-AN |
| MT | propria | SVC-RS | TO | SVRS | SVC-AN |
(10 proprias + 16 SVRS + 1 SVAN = 27; 19 SVC-AN + 8 SVC-RS = 27.)

ATENCAO (novidade relevante): NT 2023.002 v1.02 (out/2026) [OFICIAL]
https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=DCFRgnlk4g8= (NFe_NT2023.002_v1.02.pdf)
- Servico de INUTILIZACAO deixa de existir em AC, BA e SP (Ajustes SINIEF 38/2026 e 40/2026), implantacao
  teste e producao em 11/11/2026. Retorna HTTP 404 ou rejeicao 998 "Servico Desativado". Ou seja, hoje (17/12/2026) nao ha
  inutilizacao nesses 3 estados; nos demais ainda existe. O emissor nao deve depender de inutilizacao.
- Autorizacao assincrona (indSinc=0) sera eliminada: regra GAP03a-6, rejeicao 129 "A autorizacao deve ser solicitada de forma sincrona".
  Cronograma da NT: homologacao ate 01/02/2027, producao 05/04/2027.

## 2. Endpoints (SOAP 1.2, mTLS com certificado A1/A3 do emitente)

Producao: [OFICIAL] webServices.aspx (acima), conferido linha a linha com o sped-nfe. A pagina oficial NAO lista homologacao;
homologacao vem do [SEC] https://raw.githubusercontent.com/nfephp-org/sped-nfe/master/storage/wsnfe_4.00_mod55.xml
(arquivo tambem traz, por servico, os atributos method/operation usados abaixo). No oficial, GO/MT/PR vem com sufixo "?wsdl"; remover.
Nota: SVRS responde 403 sem certificado de cliente (observado) - o WSDL so abre com mTLS.

### 2.1 Servicos, namespace e SOAPAction (SOAP 1.2) [SEC: sped-nfe src/Common/Tools.php + wsnfe xml; padrao dos WSDL v4]
Envelope: xmlns:soap="http://www.w3.org/2003/05/soap-envelope"; Body = <nfeDadosMsg xmlns="NAMESPACE">XML sem declaracao</nfeDadosMsg>.
Content-Type: application/soap+xml; charset=utf-8; action="NAMESPACE/METODO". (sem nfeCabecMsg na versao 4.00)

| Servico | Operacao / NAMESPACE (http://www.portalfiscal.inf.br/nfe/wsdl/...) | Metodo (action = NAMESPACE/metodo) | Raiz do XML | Versao |
|---|---|---|---|---|
| NFeAutorizacao4 | .../NFeAutorizacao4 | nfeAutorizacaoLote | enviNFe | 4.00 |
| NFeRetAutorizacao4 | .../NFeRetAutorizacao4 | nfeRetAutorizacaoLote | consReciNFe | 4.00 |
| NFeConsultaProtocolo4 | .../NFeConsultaProtocolo4 | nfeConsultaNF | consSitNFe | 4.00 |
| NFeStatusServico4 | .../NFeStatusServico4 | nfeStatusServicoNF | consStatServ | 4.00 |
| NFeRecepcaoEvento4 | .../NFeRecepcaoEvento4 | nfeRecepcaoEvento | envEvento | 1.00 |
| NFeInutilizacao4 | .../NFeInutilizacao4 | nfeInutilizacaoNF | inutNFe | 4.00 |
Ex.: action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote".

### 2.2 URLs por autorizador. H = homologacao [SEC], P = producao [OFICIAL]
Notacao: cada linha = Aut / Ret / Consulta / Status / Evento / Inut. Prefixos H e P dados uma vez por autorizador.

**SVRS** (AC AL AP CE DF ES PA PB PI RJ RN RO RR SC SE TO)
- H base: https://nfe-homologacao.svrs.rs.gov.br/ws/ ; P base: https://nfe.svrs.rs.gov.br/ws/
- Aut: NfeAutorizacao/NFeAutorizacao4.asmx | Ret: NfeRetAutorizacao/NFeRetAutorizacao4.asmx | Consulta: NfeConsulta/NfeConsulta4.asmx
- Status: NfeStatusServico/NfeStatusServico4.asmx | Evento: recepcaoevento/recepcaoevento4.asmx | Inut: nfeinutilizacao/nfeinutilizacao4.asmx

**SVRS como SVC-RS** (contingencia AM BA GO MA MS MT PE PR): mesmas URLs do SVRS, SEM inutilizacao.

**SVAN** (MA) e **SVC-AN** (contingencia de 19 UFs): mesmos hosts/URLs para os dois.
- H base: https://hom.sefazvirtual.fazenda.gov.br/ ; P base: https://www.sefazvirtual.fazenda.gov.br/
- Aut: NFeAutorizacao4/NFeAutorizacao4.asmx | Ret: NFeRetAutorizacao4/NFeRetAutorizacao4.asmx | Consulta: NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx
- Status: NFeStatusServico4/NFeStatusServico4.asmx | Evento: NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx | Inut: NFeInutilizacao4/NFeInutilizacao4.asmx

**AN** (eventos do Ambiente Nacional): Evento H https://hom1.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx ; P https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx

**SP** - H base https://homologacao.nfe.fazenda.sp.gov.br/ws/ ; P base https://nfe.fazenda.sp.gov.br/ws/
- nfeautorizacao4.asmx | nferetautorizacao4.asmx | nfeconsultaprotocolo4.asmx | nfestatusservico4.asmx | nferecepcaoevento4.asmx | nfeinutilizacao4.asmx (inut DESATIVADA desde 11/11/2026)

**RS** - H base https://nfe-homologacao.sefazrs.rs.gov.br/ws/ ; P base https://nfe.sefazrs.rs.gov.br/ws/
- NfeAutorizacao/NFeAutorizacao4.asmx | NfeRetAutorizacao/NFeRetAutorizacao4.asmx | NfeConsulta/NfeConsulta4.asmx | NfeStatusServico/NfeStatusServico4.asmx | recepcaoevento/recepcaoevento4.asmx | nfeinutilizacao/nfeinutilizacao4.asmx

**MG** - H base https://hnfe.fazenda.mg.gov.br/nfe2/services/ ; P base https://nfe.fazenda.mg.gov.br/nfe2/services/
- NFeAutorizacao4 | NFeRetAutorizacao4 | NFeConsultaProtocolo4 | NFeStatusServico4 | NFeRecepcaoEvento4 | NFeInutilizacao4

**BA** - H base https://hnfe.sefaz.ba.gov.br/webservices/ ; P base https://nfe.sefaz.ba.gov.br/webservices/
- NFeAutorizacao4/NFeAutorizacao4.asmx | NFeRetAutorizacao4/NFeRetAutorizacao4.asmx | NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx | NFeStatusServico4/NFeStatusServico4.asmx | NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx | NFeInutilizacao4/NFeInutilizacao4.asmx (inut DESATIVADA)

**GO** - H base https://homolog.sefaz.go.gov.br/nfe/services/ ; P base https://nfe.sefaz.go.gov.br/nfe/services/
- NFeAutorizacao4 | NFeRetAutorizacao4 | NFeConsultaProtocolo4 | NFeStatusServico4 | NFeRecepcaoEvento4 | NFeInutilizacao4

**PR** - H base https://homologacao.nfe.sefa.pr.gov.br/nfe/ ; P base https://nfe.sefa.pr.gov.br/nfe/
- NFeAutorizacao4 | NFeRetAutorizacao4 | NFeConsultaProtocolo4 | NFeStatusServico4 | NFeRecepcaoEvento4 | NFeInutilizacao4

**PE** - H base https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/ ; P base https://nfe.sefaz.pe.gov.br/nfe-service/services/
- NFeAutorizacao4 | NFeRetAutorizacao4 | NFeConsultaProtocolo4 | NFeStatusServico4 | NFeRecepcaoEvento4 | NFeInutilizacao4

**MS** - H base https://hom.nfe.sefaz.ms.gov.br/ws/ ; P base https://nfe.sefaz.ms.gov.br/ws/
- NFeAutorizacao4 | NFeRetAutorizacao4 | NFeConsultaProtocolo4 | NFeStatusServico4 | NFeRecepcaoEvento4 | NFeInutilizacao4

**MT** - H base https://homologacao.sefaz.mt.gov.br/nfews/v2/services/ ; P base https://nfe.sefaz.mt.gov.br/nfews/v2/services/
- NfeAutorizacao4 | NfeRetAutorizacao4 | NfeConsulta4 | NfeStatusServico4 | RecepcaoEvento4 | NfeInutilizacao4

**AM** - H base https://homnfe.sefaz.am.gov.br/services2/services/ ; P base https://nfe.sefaz.am.gov.br/services2/services/
- NfeAutorizacao4 | NfeRetAutorizacao4 | NfeConsulta4 | NfeStatusServico4 | RecepcaoEvento4 | NfeInutilizacao4

(Divergencia de grafia entre autorizadores e normal: AM/MT usam "NfeConsulta4" e "RecepcaoEvento4"; confira cada sufixo acima, nao generalize.)

## 3. Schemas XSD, IBS/CBS, modo sincrono, limites

### 3.1 Pacote oficial atual [OFICIAL]
Pagina: https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w= (Documentos > Esquemas XML)
- MAIS RECENTE em "Versoes oficiais (em uso)": **PL_010i v1.02** (NT 2025.002 v1.60 + NT 2026.011 v1.00), publicado 07/12/2026.
  Download: https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=DPdtd5rxWgs= (PL_010i_v1.02.zip, ~74 KB).
- Antecessores: 010h v1.03 (13/11/2026, conteudo=YhWikFoTxUo=), 010g v1.03 (26/10/2026), 010f v1.04 (31/08/2026), 010e v1.02 (10/07/2026).
- Versao do layout continua 4.00 (versao="4.00", leiauteNFe_v4.00.xsd). Mesmo namespace http://www.portalfiscal.inf.br/nfe.
- ATENCAO: o ZIP oficial e INCREMENTAL. PL_010i contem so NFe/{DFeTiposBasicos_v1.00, leiauteNFe_v4.00, nfe_v4.00, tiposBasico_v4.00,
  xmldsig-core-schema_v1.01}.xsd e Evento/*.xsd (e110001, e112110..e112150, e211110.., e212110/20, e412120/30/50/54, tiposBasico_v1.03).
  Os schemas de servico (enviNFe_v4.00, retEnviNFe_v4.00, consReciNFe, retConsReciNFe, consSitNFe, retConsSitNFe, consStatServ,
  retConsStatServ, inutNFe, retInutNFe, envEvento_v1.00, procNFe...) NAO estao no 010i; vem dos pacotes antigos (PL_009_V4) e nao mudaram.
  O sped-nfe [SEC] mantem o conjunto completo e mesclado em schemes/PL_010i/ (https://github.com/nfephp-org/sped-nfe/tree/master/schemes/PL_010i)
  - boa base para montar a pasta de schemas (conferir leiauteNFe com o oficial).
- Dependencias de schema (para validacao): nfe_v4.00.xsd -> include leiauteNFe_v4.00.xsd -> import xmldsig-core-schema_v1.01.xsd,
  include tiposBasico_v4.00.xsd e DFeTiposBasicos_v1.00.xsd. enviNFe_v4.00.xsd tambem inclui leiauteNFe.
- Padrao do Id: infNFe/@Id = "NFe[0-9]{6}[0-9A-Z]{12}[0-9]{26}" (ja aceita CNPJ alfanumerico, NT 2026.004).

### 3.2 IBS/CBS (Reforma Tributaria) - NT 2025.002-RTC v1.61 (09/12/2026) [OFICIAL]
https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=YtdheW9Fohk= (NT_2025.002_v1.61_RTC.pdf, secao "Detalhamento do Cronograma")
- Grupo no XML: det/imposto/IBSCBS (CST, cClassTrib, gIBSCBS ...); totais em total/IBSCBSTot. Tipos em DFeTiposBasicos_v1.00.xsd.
- CRT=3 (Regime Normal):
  - HOMOLOGACAO: preenchimento obrigatorio a partir de 01/07/2026 (RV UB12-10 rej. 1115 "Grupo IBSCBS nao informado": "implementacao em
    homologacao para NF-e com emissao >= 01/07/2026 e emitente CRT 3").
  - PRODUCAO: SEM rejeicao por ausencia (RV marcada "implementacao futura para producao"); o texto diz que "permanece obrigatorio conforme a
    legislacao vigente", valor juridico desde 01/01/2026. Se preenchido, as RV sao aplicadas (rejeita por erro). Mudancas de producao
    seguem ocorrendo (ex. regras novas previstas 22/03/2027 e 26/04/2027).
- CRT=1/2 (Simples) e CRT=4 (MEI): a NT 2025.002 diz que serao tratados em NT propria "pois a tributacao IBS/CBS so ocorre a partir de 2027"
  (art. 348 LC 214/25). Essa NT saiu: NT 2026.005 v1.01 (nov/2026) https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=zSgnErINMF8=
  - Producao a partir de 14/12/2026 (homologacao: ate 26/10/2026): campos novos tpRegimeIBSCBS (C21a), cAtivSN (I17d), gTribSN (UB115a), totais W59h.
  - CRT=1 SEM opcao pelo regime regular IBS/CBS: tpRegimeIBSCBS nao informado; cAtivSN informado por item; gIBSCBS nao exigido
    (RV de gIBSCBS excecao 2: "nao se aplica quando CRT=1 e tpRegimeIBSCBS nao informado"); gTribSN conforme tabela da NT.
  - CRT=4 (MEI): "nao deve informar o grupo IBSCBS".
  - CRT=1/2 COM regime regular: tpRegimeIBSCBS=1, informa gIBSCBS completo.
  - Conclusao pratica: Simples/MEI nao precisam de IBSCBS grupo cheio hoje; confirmar com NT 2026.005 secao 2.3 antes de implementar cAtivSN/gTribSN.
- Outras fontes de apoio (secundarias, concordam): Senior https://documentacao.senior.com.br/exigenciaslegais/noticias/federal/2025/2025-06-10-nota-tecnica-2025-002-v-1-10-reforma-tributaria-adequacao-nfe-nfce

### 3.3 Modo sincrono e limites
- indSinc: enum "0"|"1" no schema (leiauteNFe: TEnviNFe). Hoje (NT 2025.001 v1.03, MOC Anexo I): lote com 1 NF-e DEVE usar indSinc=1
  (rej. 452 se assincrono com 1 NF-e; rej. 764 se indSinc=1 com lote de >1 NF-e). Resposta sincrona traz protNFe direto, sem recibo/RetAutorizacao.
  https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=NvuzQGYd6E8=
- NT 2023.002 v1.02 acima: indSinc=0 sera rejeitado (129) - producao 05/04/2027. Logo: sempre indSinc=1, 1 NF-e por lote;
  NFeRetAutorizacao4 fica so como fallback (consulta de recibo antigo) e tende a ser dispensavel.
- Limites [OFICIAL, MOC 7.0 Anexo I https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=J+I+v4eN00E= e MOC]: mensagem XML ate 500 KB
  (rej. 214); lote ate 50 NF-e (maxOccurs=50 no XSD); NF-e media ~10 KB. A conexao pode ser derrubada sem erro se passar de 500 KB.
  Existe metodo NfeAutorizacaoLoteZip (gzip+base64 em nfeDadosMsgZip) opcional (MOC 7.0, item 4.1).
- MOC vigente: v7.0 (nov/2020) + NTs: https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=LrBx7WT9PuA=
- Em 2026 tambem: NT 2026.007 (validacoes LCC-RFB/CCC cadastro), NT 2026.008 (valor liquido do produto), 2026.006 (split payment). Ver lista:
  https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=04BIflQt1aY=

## 4. Assinatura [OFICIAL] MOC 7.0 item 4.2.4 + xmldsig-core-schema_v1.01.xsd do PL_010i
- XMLDSig "Enveloped"; <Signature> como filha de <NFe>, apos <infNFe> (nao dentro dele).
- CanonicalizationMethod: http://www.w3.org/TR/2001/REC-xml-c14n-20010315 (C14N 1.0 sem comentarios)
- SignatureMethod: http://www.w3.org/2000/09/xmldsig#rsa-sha1 ; DigestMethod: http://www.w3.org/2000/09/xmldsig#sha1
  => AINDA SHA-1. O proprio XSD (xmldsig-core-schema_v1.01.xsd, PL_010i de 07/12/2026) tem Algorithm fixed="...rsa-sha1" e "...#sha1";
  SHA-256 seria rejeitado por schema. Nao usar SHA-256.
- Reference URI="#NFe<44 digitos>" (= "#" + valor de infNFe/@Id). Transforms: exatamente 2, nesta ordem:
  http://www.w3.org/2000/09/xmldsig#enveloped-signature e http://www.w3.org/TR/2001/REC-xml-c14n-20010315.
- KeyInfo/X509Data/X509Certificate: so o certificado do usuario final (EndCertOnly), base64. Certificado ICP-Brasil A1 ou A3 (e-CNPJ).
  SignatureValue base64. Sem prefixos de namespace no XML (MOC: "Nao e permitida a utilizacao de prefixos de namespace"; Signature usa xmlns default).
- Eventos e inutilizacao sao assinados do mesmo jeito (Reference no Id do infEvento / infInut).
- Observacao: NT 2023.002 v1.02 cita correcao de schema "para evitar caracteres invalidos que quebram a assinatura".

## 5. Chave de acesso (44) [OFICIAL] MOC 7.0 item 2.2.6 + NT Conjunta 2025.001 (CNPJ alfanumerico)
https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=5ZkvIZt10mQ=
Ordem (tamanho): cUF(2) AAMM(4) CNPJ/CPF emitente(14) mod(2) serie(3) nNF(9) tpEmis(1) cNF(8) cDV(1) = 44. Id = "NFe" + chave (47).
- CPF: zeros a esquerda ate 14 posicoes. Serie 920-969 reservada p/ emitente CPF com app proprio (NT 2018.001).
- cNF: 8 digitos aleatorios (MOC: sequencia totalmente aleatoria, nao pode ser derivada de dados da nota); schema: [0-9]{8}.
  (Nao verifiquei no Anexo I se ha RV rejeitando cNF igual a nNF/sequencial - conferir antes de implementar.)
- cDV: modulo 11, pesos 2..9 repetindo da direita para a esquerda sobre os 43 primeiros caracteres; DV = 11 - (soma mod 11); resto 0 ou 1 => DV=0.
- CNPJ alfanumerico (NT Conjunta 2025.001; data de inicio nao confirmada por mim - o schema PL_010i ja aceita): as 12 primeiras posicoes do CNPJ aceitam [0-9A-Z]; no calculo do DV
  da chave cada caractere vira (codigo ASCII - 48) antes do modulo 11 (digitos mantem o valor; A=17 ... Z=42). Regex da chave: [0-9]{6}[0-9A-Z]{12}[0-9]{26}.
- QR Code nao se aplica ao modelo 55 (so NFC-e).

## 6. Validacao XSD em JS/WASM

### xmllint-wasm [npm registry https://registry.npmjs.org/xmllint-wasm (consultado hoje), SEC]
- Latest estavel 5.3.0 (publicado 2026-08-05), licenca MIT, tamanho descompactado 875 KB (12 arquivos), engines node >=16 (README 5.3.0: "Node 16+"),
  libxml2 2.13.8, zero dependencias runtime, mantido por "noppa" (fork de kripken/xml.js). Prerelease "next": 6.0.0-rc.2 (nov/2026, libxml2 2.15.4,
  exige node >=22, 921 KB).
- Usa Worker threads (um worker + runtime wasm por chamada de validateXML).
- API (https://unpkg.com/xmllint-wasm@5.3.0/README.md e index-node.d.ts):
  const { validateXML } = require('xmllint-wasm');
  const r = await validateXML({
    xml: [{ fileName: 'nfe.xml', contents: xmlString }],
    schema: [{ fileName: 'nfe_v4.00.xsd', contents: nfeXsd }],          // XSD principal (primeiro)
    preload: [                                                          // todos os include/import, com fileName IGUAL ao schemaLocation
      { fileName: 'leiauteNFe_v4.00.xsd', contents: ... },
      { fileName: 'tiposBasico_v4.00.xsd', contents: ... },
      { fileName: 'DFeTiposBasicos_v1.00.xsd', contents: ... },
      { fileName: 'xmldsig-core-schema_v1.01.xsd', contents: ... },
    ],
    initialMemoryPages: 256, maxMemoryPages: ...                        // default 16 MiB; max 65536 (4 GiB)
  });
  // r = { valid, errors:[{rawMessage,message,loc:{fileName,lineNumber}}], rawOutput, normalized }
  Erros de validacao NAO rejeitam a Promise (so erro de schema/runtime rejeita). So UTF-8. contents aceita string ou Uint8Array.
  Para lote: use schema enviNFe_v4.00.xsd (que inclui leiauteNFe). Nas versoes novas (6.0 rc) existe XMLLint.init()/mount()/process() para reaproveitar schema.
- Offline: SIM. README: "xmllint-wasm won't make any network requests or other IO to retrieve dependency files" - todos os XSD precisam ser lidos
  antes e passados em preload. WASM vem embutido no pacote; sem rede, sem build nativo, sem node-gyp. Windows OK.
- NAO TESTADO por mim (sem instalar nada, conforme pedido): confirmar na pratica que leiauteNFe_v4.00.xsd (~7 mil linhas, regex pesadas) valida
  dentro do limite de memoria padrao e o tempo (esperado: centenas de ms por chamada pois reparseia o schema).

### libxmljs2 (comparacao) [registry https://registry.npmjs.org/libxmljs2/latest]
- v0.37.0, MIT, node >=22, ~7,2 MB descompactado. Nativo (libxml2 via nan/bindings): scripts.install = "prebuild-install || node-gyp rebuild".
  Usa binario prebuilt quando existe; senao exige toolchain C++ + Python + node-gyp (no Windows: Visual Studio Build Tools). Mais rapido,
  API sincrona (parseXml + validate), resolve xs:include/import relativos do disco (nao testado por mim) - mas e dependencia nativa (risco de
  empacotamento/instalacao em cliente). (libxmljs2 e fork do libxmljs; estado de manutencao do original nao verificado.)
- Recomendacao: xmllint-wasm (sem build nativo, offline, MIT, tamanho pequeno) para o emissor local.

## 7. Notas/risco para o design
1. Ler schemas de pasta local versionada (PL_010i mesclada) e atualizar quando sair PL novo (publicacao mensal em 2026: 010e..010i).
2. Assinar com SHA-1/RSA e C14N 1.0 (xml-crypto/node-forge/self-written); NAO usar SHA-256.
3. Sempre indSinc=1 + 1 NF-e por lote; tratar cStat 100 (autorizada), 104/105/macro de lote, 204 duplicidade (consultar chave), 539, 998 etc.
4. Inutilizacao: nao existe em AC/BA/SP desde 11/11/2026; implementar como "melhor esforco" para os demais.
5. Resolucao de autorizador via tabela UF->autorizador acima; contingencia tpEmis=6 (SVC-AN) ou 7 (SVC-RS) conforme tabela.
6. Fonte de verdade para atualizacoes: webServices.aspx (producao) e wsnfe_4.00_mod55.xml do sped-nfe (homologacao) - a pagina oficial nao lista homologacao.
