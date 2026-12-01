# NFS-e Padrao Nacional - pesquisa tecnica (data: 2026-11-30)

Legenda: [OFICIAL] = confirmado em documento oficial baixado/lido (gov.br/nfse). [SECUNDARIO] = so blog/forum/provedor. [NAO CONFIRMADO] = sem fonte; nao assumir.

Arquivos oficiais baixados e lidos (base https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/):
- documentacao-atual/esquemas-xsd-v1.01-20260209.zip (XSD em PRODUCAO)
- documentacao-atual/anexo-i-sefin-adn-dps-nfse-snnfse-v1.01-20260209.xlsx (layout + regras de negocio em PRODUCAO)
- documentacao-atual/manual-contribuintes-emissor-publico-api-snnfse-v1.0-20250317.pdf (metodos da API Sefin)
- documentacao-atual/manual-contribuintes-api-adn-snnfse-v1-1-20261103.pdf (ADN contribuintes)
- producao-restrita/esquemas-xsd-producao-restrita-20261124.zip e anexo_i-...prodrest-v1-01-20261124.xlsx (layout NOVO, so em Prod. Restrita)
- rtc/nota-tecnica-009-se-cgnfs-e-v-1-01.pdf (NT 009) e rtc/nt-008-se-cgnfse-danfse-20260714-v1-02.pdf (NT 008, DANFSe)
- atualizacoes-e-implantacoes (tabela Producao x Producao Restrita por data)

## ACHADOS DE MAIOR IMPACTO (leia primeiro)
1. A API de DANFSe do ADN (https://adn.nfse.gov.br/danfse/docs/index.html) foi SUSPENSA em 03/08/2026 ("Desativacao da API do DANFSe do ADN (versao 1.0)" em Atualizacoes 03/08/2026; NT 008 secao 1). [OFICIAL] O DANFSe deve ser GERADO LOCALMENTE pelo software emissor conforme NT 008 (QR Code aponta para https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=<chave>; em tpAmb=2 imprimir "NFS-E SEM VALIDADE JURIDICA"). Nao planejar "baixar PDF do ADN".
2. Existem DOIS layouts: Producao usa XSD v1.01 de 09/02/2026; Producao Restrita ja esta com layout NOVO (20/10/2026 e 25/11/2026, NT 009) com campos reposicionados/renomeados (CST/cClassTrib movidos; vDedRed+gReeRepRes viram vAjusteBC; verCalcIBSCBS; opSimpNac ganha valor 4; regApIBSCBSSN; cAtvSN). Na pagina de Atualizacoes essas linhas estao so na coluna "Producao Restrita" (Producao = "-"). Homologar no layout novo pode divergir da producao atual. Parametrizar versao do XSD por ambiente e rechecar Atualizacoes antes de ir a producao. [OFICIAL]
3. O XSD NAO define algoritmos da assinatura (importa xmldsig-core generico). Algoritmos exigidos pela Sefin Nacional NAO constam nos documentos oficiais que consegui abrir (secao 5).
4. O corpo JSON de request/response so existe no Swagger, que responde 403 sem certificado de cliente (testado com curl). Nomes de campos abaixo vem de forum (secundario).

## 1. URLs base e autenticacao
Fonte oficial: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/apis-prod-restrita-e-producao (hrefs lidos do HTML)
- Sefin Nacional PRODUCAO: https://sefin.nfse.gov.br/SefinNacional/ (swagger: .../SefinNacional/docs/index) [OFICIAL]
- Sefin Nacional PROD. RESTRITA: https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional/ (swagger: .../API/SefinNacional/docs/index) [OFICIAL pelo link]. ATENCAO: post de forum (ACBr, jun/2026) usou POST https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse (sem "/API") e obteve resposta JSON do servidor [SECUNDARIO]. NAO CONFIRMADO qual e canonico; deixar configuravel e testar.
- ADN PRODUCAO: https://adn.nfse.gov.br/ ; /contribuintes/docs/index.html ; /parametrizacao/docs/index.html ; /cnc/docs/index.html ; /danfse/docs/index.html (suspensa) [OFICIAL]
- ADN PROD. RESTRITA: https://adn.producaorestrita.nfse.gov.br/ (mesmos sufixos) [OFICIAL]
- Autenticacao: mTLS com certificado ICP-Brasil. Evidencias:
  - Manual ADN v1.1 (OFICIAL): erros E2210-E2214 "Certificado de transmissao invalido/revogado/erro cadeia/expirado/erro LCR". Manual Emissor API v1.0 (OFICIAL): "identificacao do usuario do certificado digital da conexao solicitante".
  - Anexo I aba RN_RECEPCAO_DPS (OFICIAL) "Validacao do Certificado de Transmissao": rejeita certificado inexistente, versao != 3, Basic Constraint CA, KeyUsage invalido (E1200), validade (E1203), cadeia (E1205), LCR (E1206), revogado (E1207), raiz diferente de ICP-Brasil (E1208), falta de extensao CNPJ ou CPF OtherName OID 2.16.76.1.3.3 / 2.16.76.1.3.1 (E1209).
  - Hosts respondem 403 sem cert de cliente (observado).
  - Provedor (secundario) https://notagateway.com.br/?p=6164: mTLS A1 ou A3; 403 = falha mTLS.
- Tokens: nenhum token/OAuth documentado nos manuais lidos; so mTLS. Em Node: https.request com pfx + passphrase.
- ADN GET /DFe/{NSU}: cnpjConsulta/cpfConsulta; mesmo CNPJ raiz do certificado dispensa procuracao (Manual ADN v1.1) [OFICIAL].

## 2. Envio de DPS (POST /nfse)
- POST /nfse (Sefin Nacional): "Geracao sincrona de NFS-e... recepciona uma DPS... rejeita (regra de negocio) ou gera a NFS-e; retorna mensagem de erro com o motivo ou o XML da NFS-e gerada" (Manual Emissor API v1.0, 1.3.2.a) [OFICIAL].
- Corpo JSON: `dpsXmlGZipB64` = Base64(GZip(XML da DPS assinado)); Content-Type application/json (outro tipo -> {"message":"The request entity's media type ... is not supported"}). [SECUNDARIO: https://www.projetoacbr.com.br/forum/topic/71672-nfse-nacional-erro-rng9999-erro-nao-catalogado/ e .../topic/92867-...]. Oficial confirma so o conceito (E1225 "Falha na decodificacao da base 64 da area de dados").
- Resposta de sucesso: NAO CONFIRMADO oficialmente. Forum cita HTTP 201 [SECUNDARIO]. Nome do campo com o XML da NFS-e (nfseXmlGZipB64?), chaveAcesso, idDps, alertas: NAO CONFIRMADO. Hipotese a verificar no swagger com certificado.
- Resposta de erro (SECUNDARIO, forum ACBr):
  {"tipoAmbiente":2,"versaoAplicativo":"SefinNacional_1.6.0","idDPS":"DPS2304400...","erros":[{"Codigo":"E999","Descricao":"Erro nao catalogado"}]}
  {"tipoAmbiente":1,"versaoAplicativo":"SefinNacional_1.0.0","dataHoraProcessamento":"2023-10-11T17:50:07-03:00","idDPS":"DPS5300108...","erros":[{"Parametros":null,"Codigo":"E0692","Descricao":"Arquivo enviado com erro na assinatura."}]}
  Objeto de erro: Codigo, Descricao, Complemento (as vezes), Parametros. Manual ADN v1.1 (OFICIAL): "erros e alertas retornados nas propriedades Erros e Alertas do corpo da resposta, formato Codigo + Descricao" - capitalizacao varia; tratar JSON case-insensitive.
- Status HTTP (SECUNDARIO): 201 criada; 400 rejeicao; 403 certificado invalido/fora do padrao; 500 falha de processamento. 409 (duplicada) e 429 aparecem so em blog de provedor - NAO CONFIRMADO.
- Substituicao: DPS com subst/chSubstda gera evento de cancelamento por substituicao (Manual v1.0) [OFICIAL].
- Codigos padrao oficiais (Atualizacoes 24/04/2026): E1235 falha schema XML; E1634 certificado digital fora do padrao; E1200 certificado de transmissao invalido; E1229 XML nao UTF-8; E1228 XML com prefixo de namespace; E1225 falha ao descompactar Zip B64; E1000 erros da Calculadora RTC.
- Regras de recepcao (RN_RECEPCAO_DPS, OFICIAL): E1228 prefixo de namespace proibido (nada de ds: no Signature; usar xmlns default); E1229 UTF-8 obrigatorio; E1226 estrutura mal formada; E1235 falha de schema.

## 3. Consultas
Manual Emissor API v1.0 (OFICIAL), secoes 1.3-1.5:
- NFS-e por chave: GET /nfse/{chaveAcesso} (retorno em UTF-8 desde 13/03/2026).
- Chave a partir do id da DPS: GET /dps/{id}. Composicao do id no manual: cod IBGE municipio emissor(7) + tipo inscricao(1) + inscricao federal(14, CPF com 000 a esquerda) + serie(5) + num DPS(15). So devolve a chave se o certificado da conexao for ator da NFS-e (prestador/tomador/intermediario).
- HEAD /dps/{id}: informa se a NFS-e foi gerada, sem chave; "atende a qualquer usuario com certificado valido". Ideal para checar duplicidade apos timeout.
- NAO CONFIRMADO se {id} leva o prefixo "DPS" (forum 92867 usou GET /SefinNacional/dps/{idDPS} com "DPS2304..." e recebeu E2404 HTTP 404 "Nao foi gerada uma NFS-e com o identificador de DPS informado" [SECUNDARIO]). Testar ambos.
- Eventos: POST /nfse/{chaveAcesso}/eventos ; GET /nfse/{chaveAcesso}/eventos ; GET .../eventos/{tipoEvento} ; GET .../eventos/{tipoEvento}/{numSeqEvento}. Cancelamento e um tipo de evento (layout no Anexo II anexo-ii-sefin-adn-pedregevt-evt-snnfse-v1.01-20260122.xlsx - nao li) [OFICIAL p/ paths].
- ADN: GET /DFe/{NSU} e GET /NFSe/{ChaveAcesso}/Eventos [OFICIAL Manual ADN v1.1].
- Parametros municipais (Manual v1.0): GET /parametros_municipais/{codigoMunicipio}/convenio ; /{codigoMunicipio}/{codigoServico} (aliquotas, regimes, deducoes) ; /{codigoMunicipio}/{CPF/CNPJ} (retencoes/beneficios) [OFICIAL].
- DANFSe PDF: ver Achado 1.

## 4. Layout DPS (producao: versao 1.01)
Fonte: DPS_v1.01.xsd, tiposComplexos_v1.01.xsd, tiposSimples_v1.01.xsd (09/02/2026) e Anexo I v1.01 [OFICIAL].
- Raiz: `<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01">`. TVerNFSe aceita "1.00" ou "1.01"; IBSCBS so com versao 1.01 (E0854). Filhos: infDPS (Id obrigatorio), Signature (minOccurs 0 no XSD, mas obrigatoria via API: E0717).
- Id (TSIdDPS, pattern `DPS[0-9]{42}`, 45 chars) = "DPS" + cLocEmi(7) + tipoInsc(1: 1=CPF, 2=CNPJ) + inscricao(14; CPF com zeros a esquerda) + serie(5) + nDPS(15). CONFIRMADO. Regra E0004 rejeita Id diferente da concatenacao. Serie e nDPS com zero a esquerda no Id.
- Ordem em infDPS (xs:sequence): tpAmb, dhEmi, verAplic, serie, nDPS, dCompet, tpEmit, [cMotivoEmisTI], [chNFSeRej], cLocEmi, [subst], prest, [toma], [interm], serv, valores, [IBSCBS].
- Formatos: tpAmb 1=Producao 2=Homologacao (deve bater com ambiente, E0006). dhEmi `AAAA-MM-DDThh:mm:ssTZD` com offset obrigatorio (ex -03:00), deve ser <= dhProc (E0008). verAplic 1-20 chars. serie ate 5 digitos; faixa 00001-49999 = aplicativo proprio (E0010). nDPS `[1-9][0-9]{0,14}`. dCompet TSData `AAAA-MM-DD` (com hifens, apesar do texto "AAAAMMDD"), <= data de emissao (E0015). tpEmit 1=Prestador. cLocEmi IBGE 7 digitos, municipio com convenio ATIVO e parametrizado para emissor nacional (E0037-E0039; exceto MEI).
- prest: choice CNPJ|CPF|NIF|cNaoNIF; IM opcional (exigida se ha cadastro complementar no CNC); xNome, end, fone, email opcionais; regTrib OBRIGATORIO.
  - opSimpNac (1-1): 1 Nao optante; 2 MEI; 3 ME/EPP. Deve bater com cadastro Simples na competencia (E0160).
  - regApTribSN (0-1): proibido se opSimpNac 1 ou 2 (E0162); obrigatorio se 3 (E0166). 1 federais+municipal pelo SN; 2 federais pelo SN e ISSQN fora; 3 ambos fora do SN.
  - regEspTrib (1-1): 0 Nenhum; 1 Ato Cooperado; 2 Estimativa; 3 ME Municipal; 4 Notario/Registrador; 5 Autonomo; 6 Sociedade de Profissionais; 9 Outros. Deve ser 0 para MEI (E0174) e ME/EPP com regApTribSN=1 (E0175).
- toma (opcional): choice CNPJ|CPF|NIF|cNaoNIF; xNome obrigatorio quando toma existe (prod v1.01); end opcional (endNac{cMun,CEP} + xLgr, nro, xBairro obrigatorios; xCpl opcional); fone 6-20 digitos; email 1-80 chars validado (E0247). Endereco do tomador e OBRIGATORIO se o servico incide no local do tomador (planilha MUN.INCID_INFO.SERV) ou cIndOp em lista (E0234); com CNPJ de tomador e tpEmit=1, endNac exigido (E0235). Email NAO e obrigatorio.
- serv: locPrest/cLocPrestacao (IBGE 7; 0000000 = aguas maritimas) OBRIGATORIO; cServ/cTribNac 6 digitos `[0-9]{6}` (item 2 + subitem 2 + desdobro nacional 2) OBRIGATORIO; cTribMun opcional 3 digitos (so se municipio administra, E0314); xDescServ 1..2000 no XSD mas Anexo I diz 1000 (DISCREPANCIA - usar <=1000); cNBS opcional 9 digitos (E0316 se inexistente); cIntContrib opcional.
- valores: vServPrest/vServ OBRIGATORIO (TSDec15V2: ponto decimal, ate 2 casas, sem separador de milhar; regex `0|0\.[0-9]{2}|[1-9][0-9]{0,14}(\.[0-9]{2})?` - atencao: "1000.00" ok, "1000.5" NAO); trib OBRIGATORIO com tribMun (1-1), tribFed (0-1), totTrib (1-1).
  - tribMun: tribISSQN (1 tributavel; 2 imunidade; 3 exportacao; 4 nao incidencia); tpRetISSQN (1 nao retido; 2 retido tomador; 3 retido intermediario); pAliq 0-1 (TSDec1V2 = 1 digito + 2 casas, ex "2.00").
  - Regras pAliq (Anexo I RN): max 5% (E0595); proibida p/ MEI (E0600); proibida se tribISSQN 2/3/4 (E0602); proibida se regEspTrib != 0 (E0604). Nao optante: proibida se municipio com convenio ATIVO (E0617), obrigatoria se NAO ativo e regEspTrib=0 (E0619). ME/EPP com regApTribSN=1: se municipio ATIVO, pAliq so obrigatoria COM retencao (tpRetISSQN 2/3; minimo 1,8%; E0621) e PROIBIDA sem retencao (E0625); se municipio NAO ativo, idem (E0628/E0631). ME/EPP com regApTribSN 2 ou 3: proibida se municipio ativo (E0635), obrigatoria se nao ativo (E0640). => ME/EPP no SN sem retencao: OMITIR pAliq.
  - Retencao ISSQN proibida para MEI (E0583) e para regEspTrib != 0 (E0588).
  - tribFed (opcional): piscofins{CST obrigatorio "00"=Nenhum..., vBCPisCofins, pAliqPis, pAliqCofins, vPis, vCofins, tpRetPisCofins opcionais}, vRetCP, vRetIRRF, vRetCSLL. Proibido p/ MEI (E0676). Caso simples: omitir tribFed. (E0675, que proibia CPF, foi desligada em 13/03/2026.)
  - totTrib (OBRIGATORIO), choice de UM: vTotTrib{vTotTribFed,vTotTribEst,vTotTribMun} | pTotTrib{pTotTribFed,Est,Mun} | indTotTrib (fixo 0) | pTotTribSN. Regras: ME/EPP: indTotTrib NUNCA (E0712) -> pTotTribSN; MEI: pTotTribSN NUNCA (E0710) -> indTotTrib=0; Nao optante: indTotTrib e pTotTribSN NUNCA (E0713) -> vTotTrib ou pTotTrib.
- IBSCBS (0-1): secao 8.
- Exemplo oficial minimo: NAO ENCONTRADO em fonte oficial. O exemplo abaixo foi MONTADO POR MIM a partir do XSD 1.01; NAO validado contra XSD nem aceito pela API. Gerar o Id por codigo (padStart), nao copiar.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01">
  <infDPS Id="DPS<cLocEmi7><2><CNPJ14><serie5><nDPS15>">
    <tpAmb>2</tpAmb>
    <dhEmi>2026-11-30T10:00:00-03:00</dhEmi>
    <verAplic>SCTech-1.0</verAplic>
    <serie>1</serie>
    <nDPS>1</nDPS>
    <dCompet>2026-11-30</dCompet>
    <tpEmit>1</tpEmit>
    <cLocEmi>3550308</cLocEmi>
    <prest>
      <CNPJ>12345678000195</CNPJ>
      <regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib>
    </prest>
    <toma>
      <CPF>12345678909</CPF><xNome>Fulano de Tal</xNome>
      <end><endNac><cMun>3550308</cMun><CEP>01001000</CEP></endNac><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro></end>
      <email>fulano@exemplo.com</email>
    </toma>
    <serv>
      <locPrest><cLocPrestacao>3550308</cLocPrestacao></locPrest>
      <cServ><cTribNac>140101</cTribNac><xDescServ>Instalacao de cortinas</xDescServ></cServ>
    </serv>
    <valores>
      <vServPrest><vServ>1000.00</vServ></vServPrest>
      <trib>
        <tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>
        <totTrib><pTotTribSN>6.00</pTotTribSN></totTrib>
      </trib>
    </valores>
  </infDPS>
  <!-- Signature (xmldsig, sem prefixo) entra aqui, como irma de infDPS -->
</DPS>
```
Exemplo de Id: "DPS" + "3550308" + "2" + "12345678000195" + "00001" + "000000000000001".

## 5. Assinatura XMLDSig
- OFICIAL (Anexo I): "Signature - Assinatura XML da DPS segundo o Padrao XML Digital Signature. Obrigatorio quando for enviado para API". Posicao: DPS/Signature, irma de infDPS (TCDPS = sequence infDPS, ds:Signature). Regras: E0714 assinatura valida; E0715 cert da assinatura invalido; E0716 cert fora do padrao (versao 3, nao-CA, KeyUsage Assinatura Digital e Nao Repudio, extensao CNPJ/CPF ICP-Brasil); E0717 obrigatoria via web service; E0718 "assinatura deve ser feita com o certificado digital do EMITENTE da DPS".
- NAO CONFIRMADO em fonte oficial lida: Reference URI, c14n, SignatureMethod, DigestMethod, transforms.
  - SECUNDARIO forum 92867: assinatura sem prefixo ds:, validada com xmlsec1 (References 1/1), mas E999 sem resolucao. Forum 71672: nao alterar o XML apos assinar (nem quebras de linha).
  - Manual de provedor/municipio (https://portalcontribuinte.duquedecaxias.rj.gov.br/pdfs/Manual_integracao_v101.pdf, secao 7.3.3; canal SOAP/lote municipal, NAO a Sefin REST) descreve o "subconjunto XMLDSig do Projeto NFS-e": c14n 1.0 inclusiva (http://www.w3.org/TR/2001/REC-xml-c14n-20010315), SignatureMethod rsa-sha1, DigestMethod sha1, exatamente 2 Transforms (enveloped-signature e c14n-20010315), KeyInfo/X509Data/X509Certificate somente (sem X509SubjectName, IssuerSerial, KeyValue). E o padrao historico; PROVAVEL para Sefin Nacional mas NAO CONFIRMADO (pode aceitar sha256).
  - Recomendacao: implementar parametrizavel (default rsa-sha1/sha1, c14n inclusivo, 2 transforms, Reference URI="#<Id de infDPS>") e testar em Prod. Restrita; se E0714, tentar rsa-sha256/sha256.

## 6. Compressao/encoding
- OFICIAL (RN_RECEPCAO_DPS): E1225 falha na decodificacao base64/descompactacao; E1229 XML nao UTF-8; E1228 prefixo de namespace; E1226 mal formada.
- SECUNDARIO: ordem = assinar -> GZip -> Base64 -> JSON {"dpsXmlGZipB64": ...}. UTF-8 sem BOM (BOM nao testado). GZip RFC1952 (zlib.gzipSync). Nao reformatar apos assinar.

## 7. Credenciamento / Producao Restrita
- NAO ENCONTREI procedimento oficial de credenciamento do contribuinte para Sefin Nacional em Prod. Restrita. Manual ADN v1.1: "Swagger em producao restrita destinada a testes por parte dos contribuintes" (OFICIAL); Manual Emissor v1.0 (mais antigo) fala "municipios conveniados".
- Regras de negocio que dependem de cadastro (OFICIAL, Anexo I): convenio municipal ATIVO e emissor nacional habilitado (E0037-E0039, exceto MEI); estabelecimento do CNPJ no municipio emissor via cadastro CNPJ/RFB ou CNC (E0084); IM se ha registro no CNC; opSimpNac vs cadastro Simples (E0160). Se Prod. Restrita usa cadastros reais ou de teste: NAO CONFIRMADO. Forum 92867: usuario recebeu E999 e perguntou se o CNPJ precisa de habilitacao - sem resposta.
- Limites/rate limit: NAO CONFIRMADO.
- Recomendacao: GET parametros_municipais/{cMun}/convenio antes de emitir.

## 8. Reforma Tributaria (IBS/CBS)
- OFICIAL (Anexo I v1.01 producao, IBSCBS ocorrencia 0-1): "Para optantes dos Simples Nacional, os grupos IBSCBS so serao obrigatorios a partir de 2027." So aceito com dCompet >= 01/01/2026 (E0850) e DPS versao 1.01 (E0854). Se IBSCBS na DPS, NFS-e leva o grupo (E1515); se nao, nao pode (E1517). XSD producao: minOccurs=0.
- Regime normal: data de obrigatoriedade NAO CONFIRMADA no que li. NT 004 v2.00 em Producao desde 05/01/2026 (pagina RTC). A DPS pode omitir IBSCBS em producao (XSD permite).
- Campos quando informado (v1.01 prod): finNFSe (0=regular) 1-1; cIndOp 6 digitos 1-1; indDest 0/1 1-1; dest 0-1; indFinal 0-1 (sera descontinuado); tpOper/gRefNFSe/tpEnteGov opcionais; valores/trib/gIBSCBS{CST 3 digitos, cClassTrib 6 digitos} 1-1. NFS-e calcula via Calculadora (E1000, E15xx).
- Ja em Prod. Restrita (nao em producao ate 30/11/2026): CST/cClassTrib movidos, finNFSe/indDest/dest reposicionados, vDedRed -> vAjusteBC, cIndOp 0-1, verCalcIBSCBS. Calculadora: novo cIndOp (AnexoVII v1.03.00) e aliquota CBS antecipada, vigencia 01/11/2026. NT 009 item 2.4: opSimpNac 4=Optante Pendente; regApIBSCBSSN (1 IBS e CBS no SN; 2 CBS no SN e IBS regular; 3 regular); cAtvSN; receita bruta SN.
- Para ME/EPP/MEI no SN em 2026: omitir IBSCBS e valido ate 2027; planejar para 2027.

## 9. MEI x ME/EPP (OFICIAL, Anexo I RN)
- MEI (opSimpNac=2): regApTribSN proibido (E0162); regEspTrib=0 (E0174); pAliq proibida (E0600); sem retencao (E0583); sem deducao/reducao (E0436) e sem beneficio municipal (E0534); tribFed proibido (E0676); totTrib: indTotTrib=0, pTotTribSN proibido (E0710); regras de convenio ativo nao se aplicam (exceto E0041 municipio = municipio do CNPJ); NFS-e so com vLiq no grupo valores (E1302).
- ME/EPP (3): regApTribSN obrigatorio (E0166); totTrib pTotTribSN (ou v/pTotTrib), indTotTrib proibido (E0712); pAliq conforme secao 4; regEspTrib=0 se regApTribSN=1; deducao/reducao so em subitens especificos quando regApTribSN=1; beneficio municipal vedado se SN e municipio ativo.
- Nao optante (1): regApTribSN proibido; totTrib vTotTrib ou pTotTrib (E0713); pAliq proibida se municipio ativo.

## INCOGNITAS (precisam de teste/leitura do Swagger com o certificado)
1. JSON de sucesso do POST /nfse (campo do XML da NFS-e, chaveAcesso, idDps, alertas) e HTTP 201?. Abrir o swagger com o A1 (curl --cert) em https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional/docs/index.
2. Algoritmos exatos de assinatura aceitos (sha1 x sha256, c14n, Reference URI).
3. Caminho em Prod. Restrita: /API/SefinNacional/nfse x /SefinNacional/nfse.
4. GET/HEAD /dps/{id}: com ou sem prefixo "DPS"; JSON de resposta.
5. Necessidade de habilitacao/credenciamento do CNPJ ou municipio; convenio ATIVO do municipio do cliente.
6. Rate limit e codigo para DPS duplicada.
7. Data de obrigatoriedade IBSCBS no regime normal; quando o layout NT 009 chega a producao.
8. Layout do evento de cancelamento (Anexo II) - nao lido.
9. xDescServ: XSD 2000 x Anexo I 1000.
