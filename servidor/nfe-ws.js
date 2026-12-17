'use strict';
// Tabela dos Web Services da NF-e 4.00 (modelo 55): UF -> autorizador -> endereco de cada servico, em homologacao e producao.
// Fonte: docs/superpowers/referencias/2026-12-17-nfe-sefaz-pesquisa.md (secoes 1 e 2): producao = Portal Nacional da NF-e
// (webServices.aspx); homologacao = wsnfe_4.00_mod55.xml do sped-nfe (o portal nao lista homologacao). Embutida de proposito:
// nada e lido da rede. Quando um endereco mudar, e so editar aqui.
//
//   NfeWs.autorizador('SC')                 -> 'SVRS'
//   NfeWs.url('SC', 'autorizacao', 'testes') -> 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx'
// ambiente: 'testes' (= homologacao) ou 'producao'. servico: 'autorizacao' | 'retAutorizacao' | 'consulta' | 'status' | 'evento' | 'inutilizacao'.
//
// Contingencia SVC (tpEmis 6 = SVC-AN, 7 = SVC-RS): cada UF tem UM servidor de contingencia (NfeWs.contingencia('PR') -> 'SVC-RS').
//   NfeWs.url('PR', 'autorizacao', 'testes', { tpEmis: 7 }) -> endereco do SVRS (SVC-RS = mesmas URLs do SVRS; SVC-AN = mesmas do SVAN).
// O SVC nao tem inutilizacao e so atende o seu tpEmis: qualquer outra combinacao lanca Error.

const NS_WSDL = 'http://www.portalfiscal.inf.br/nfe/wsdl/';

// Namespace do WSDL, metodo (SOAPAction = namespace + '/' + metodo) e elemento raiz da mensagem (SOAP 1.2, sem nfeCabecMsg na 4.00).
const SERVICOS = {
    autorizacao: { ns: NS_WSDL + 'NFeAutorizacao4', metodo: 'nfeAutorizacaoLote', raiz: 'enviNFe', versao: '4.00' },
    retAutorizacao: { ns: NS_WSDL + 'NFeRetAutorizacao4', metodo: 'nfeRetAutorizacaoLote', raiz: 'consReciNFe', versao: '4.00' },
    consulta: { ns: NS_WSDL + 'NFeConsultaProtocolo4', metodo: 'nfeConsultaNF', raiz: 'consSitNFe', versao: '4.00' },
    status: { ns: NS_WSDL + 'NFeStatusServico4', metodo: 'nfeStatusServicoNF', raiz: 'consStatServ', versao: '4.00' },
    evento: { ns: NS_WSDL + 'NFeRecepcaoEvento4', metodo: 'nfeRecepcaoEvento', raiz: 'envEvento', versao: '1.00' },
    inutilizacao: { ns: NS_WSDL + 'NFeInutilizacao4', metodo: 'nfeInutilizacaoNF', raiz: 'inutNFe', versao: '4.00' },
};

// Codigo IBGE da UF (cUF da chave de acesso e do consStatServ).
const CUF = {
    AC: '12', AL: '27', AM: '13', AP: '16', BA: '29', CE: '23', DF: '53', ES: '32', GO: '52', MA: '21', MG: '31', MS: '50', MT: '51',
    PA: '15', PB: '25', PE: '26', PI: '22', PR: '41', RJ: '33', RN: '24', RO: '11', RR: '14', RS: '43', SC: '42', SE: '28', SP: '35', TO: '17',
};

// Autorizador normal de cada UF: 10 proprias + 16 SVRS + 1 SVAN (MA) = 27.
const AUTORIZADOR = {
    AC: 'SVRS', AL: 'SVRS', AP: 'SVRS', CE: 'SVRS', DF: 'SVRS', ES: 'SVRS', PA: 'SVRS', PB: 'SVRS', PI: 'SVRS', RJ: 'SVRS', RN: 'SVRS',
    RO: 'SVRS', RR: 'SVRS', SC: 'SVRS', SE: 'SVRS', TO: 'SVRS',
    MA: 'SVAN',
    AM: 'AM', BA: 'BA', GO: 'GO', MG: 'MG', MS: 'MS', MT: 'MT', PE: 'PE', PR: 'PR', RS: 'RS', SP: 'SP',
};

// Por autorizador: base de homologacao (h), base de producao (p) e o trecho final de cada servico.
const caminhos = (aut, ret, con, sta, evt, inu) => ({ autorizacao: aut, retAutorizacao: ret, consulta: con, status: sta, evento: evt, inutilizacao: inu });
const NFE4 = n => 'NFe' + n + '4';   // NFeAutorizacao4 ...
const AUTORIZADORES = {
    SVRS: {
        h: 'https://nfe-homologacao.svrs.rs.gov.br/ws/', p: 'https://nfe.svrs.rs.gov.br/ws/',
        c: caminhos('NfeAutorizacao/NFeAutorizacao4.asmx', 'NfeRetAutorizacao/NFeRetAutorizacao4.asmx', 'NfeConsulta/NfeConsulta4.asmx',
            'NfeStatusServico/NfeStatusServico4.asmx', 'recepcaoevento/recepcaoevento4.asmx', 'nfeinutilizacao/nfeinutilizacao4.asmx'),
    },
    SVAN: {
        h: 'https://hom.sefazvirtual.fazenda.gov.br/', p: 'https://www.sefazvirtual.fazenda.gov.br/',
        c: caminhos('NFeAutorizacao4/NFeAutorizacao4.asmx', 'NFeRetAutorizacao4/NFeRetAutorizacao4.asmx', 'NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx',
            'NFeStatusServico4/NFeStatusServico4.asmx', 'NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx', 'NFeInutilizacao4/NFeInutilizacao4.asmx'),
    },
    SP: {
        h: 'https://homologacao.nfe.fazenda.sp.gov.br/ws/', p: 'https://nfe.fazenda.sp.gov.br/ws/',
        c: caminhos('nfeautorizacao4.asmx', 'nferetautorizacao4.asmx', 'nfeconsultaprotocolo4.asmx', 'nfestatusservico4.asmx', 'nferecepcaoevento4.asmx', 'nfeinutilizacao4.asmx'),
    },
    RS: {
        h: 'https://nfe-homologacao.sefazrs.rs.gov.br/ws/', p: 'https://nfe.sefazrs.rs.gov.br/ws/',
        c: caminhos('NfeAutorizacao/NFeAutorizacao4.asmx', 'NfeRetAutorizacao/NFeRetAutorizacao4.asmx', 'NfeConsulta/NfeConsulta4.asmx',
            'NfeStatusServico/NfeStatusServico4.asmx', 'recepcaoevento/recepcaoevento4.asmx', 'nfeinutilizacao/nfeinutilizacao4.asmx'),
    },
    MG: {
        h: 'https://hnfe.fazenda.mg.gov.br/nfe2/services/', p: 'https://nfe.fazenda.mg.gov.br/nfe2/services/',
        c: caminhos(NFE4('Autorizacao'), NFE4('RetAutorizacao'), 'NFeConsultaProtocolo4', NFE4('StatusServico'), NFE4('RecepcaoEvento'), NFE4('Inutilizacao')),
    },
    BA: {
        h: 'https://hnfe.sefaz.ba.gov.br/webservices/', p: 'https://nfe.sefaz.ba.gov.br/webservices/',
        c: caminhos('NFeAutorizacao4/NFeAutorizacao4.asmx', 'NFeRetAutorizacao4/NFeRetAutorizacao4.asmx', 'NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx',
            'NFeStatusServico4/NFeStatusServico4.asmx', 'NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx', 'NFeInutilizacao4/NFeInutilizacao4.asmx'),
    },
    GO: {
        h: 'https://homolog.sefaz.go.gov.br/nfe/services/', p: 'https://nfe.sefaz.go.gov.br/nfe/services/',
        c: caminhos(NFE4('Autorizacao'), NFE4('RetAutorizacao'), 'NFeConsultaProtocolo4', NFE4('StatusServico'), NFE4('RecepcaoEvento'), NFE4('Inutilizacao')),
    },
    PR: {
        h: 'https://homologacao.nfe.sefa.pr.gov.br/nfe/', p: 'https://nfe.sefa.pr.gov.br/nfe/',
        c: caminhos(NFE4('Autorizacao'), NFE4('RetAutorizacao'), 'NFeConsultaProtocolo4', NFE4('StatusServico'), NFE4('RecepcaoEvento'), NFE4('Inutilizacao')),
    },
    PE: {
        h: 'https://nfehomolog.sefaz.pe.gov.br/nfe-service/services/', p: 'https://nfe.sefaz.pe.gov.br/nfe-service/services/',
        c: caminhos(NFE4('Autorizacao'), NFE4('RetAutorizacao'), 'NFeConsultaProtocolo4', NFE4('StatusServico'), NFE4('RecepcaoEvento'), NFE4('Inutilizacao')),
    },
    MS: {
        h: 'https://hom.nfe.sefaz.ms.gov.br/ws/', p: 'https://nfe.sefaz.ms.gov.br/ws/',
        c: caminhos(NFE4('Autorizacao'), NFE4('RetAutorizacao'), 'NFeConsultaProtocolo4', NFE4('StatusServico'), NFE4('RecepcaoEvento'), NFE4('Inutilizacao')),
    },
    MT: {
        h: 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/', p: 'https://nfe.sefaz.mt.gov.br/nfews/v2/services/',
        c: caminhos('NfeAutorizacao4', 'NfeRetAutorizacao4', 'NfeConsulta4', 'NfeStatusServico4', 'RecepcaoEvento4', 'NfeInutilizacao4'),
    },
    AM: {
        h: 'https://homnfe.sefaz.am.gov.br/services2/services/', p: 'https://nfe.sefaz.am.gov.br/services2/services/',
        c: caminhos('NfeAutorizacao4', 'NfeRetAutorizacao4', 'NfeConsulta4', 'NfeStatusServico4', 'RecepcaoEvento4', 'NfeInutilizacao4'),
    },
};

// Contingencia SVC: SVC-RS (tpEmis 7) para estas 8 UF; SVC-AN (tpEmis 6) para as outras 19. SVC-AN usa os hosts do SVAN, SVC-RS os do SVRS.
const UF_SVC_RS = ['AM', 'BA', 'GO', 'MA', 'MS', 'MT', 'PE', 'PR'];
const TPEMIS_SVC = { 'SVC-AN': 6, 'SVC-RS': 7 };
const AUTORIZADOR_SVC = { 'SVC-AN': 'SVAN', 'SVC-RS': 'SVRS' };

const normalizarUf = uf => String(uf == null ? '' : uf).trim().toUpperCase();
const ufValida = uf => Object.prototype.hasOwnProperty.call(AUTORIZADOR, normalizarUf(uf));
const autorizador = uf => (ufValida(uf) ? AUTORIZADOR[normalizarUf(uf)] : null);
const codigoUf = uf => (ufValida(uf) ? CUF[normalizarUf(uf)] : null);

// 'SVC-AN' | 'SVC-RS' (ou null se a UF for invalida)
const contingencia = uf => (ufValida(uf) ? (UF_SVC_RS.includes(normalizarUf(uf)) ? 'SVC-RS' : 'SVC-AN') : null);

// Endereco do servico da UF. Lanca Error se a UF, o servico ou o ambiente forem invalidos.
// opcoes.tpEmis 6/7 -> endereco do SVC da UF (erro para 'inutilizacao' ou se esse tpEmis nao e o SVC da UF); 1/ausente -> autorizador normal.
function url(uf, servico, ambiente, opcoes) {
    let aut = autorizador(uf);
    if (!aut) throw new Error('UF inválida: ' + uf);
    const tpEmis = opcoes && opcoes.tpEmis != null ? Number(opcoes.tpEmis) : 1;
    if (tpEmis !== 1) {
        const svc = contingencia(uf);
        if (tpEmis !== TPEMIS_SVC[svc]) throw new Error('tpEmis ' + opcoes.tpEmis + ' não é a contingência da UF ' + normalizarUf(uf) + ' (' + svc + ').');
        if (servico === 'inutilizacao') throw new Error('A contingência SVC não tem o serviço de inutilização.');
        aut = AUTORIZADOR_SVC[svc];
    }
    if (!Object.prototype.hasOwnProperty.call(SERVICOS, servico)) throw new Error('Serviço desconhecido: ' + servico);
    if (ambiente !== 'testes' && ambiente !== 'homologacao' && ambiente !== 'producao') throw new Error('Ambiente inválido: ' + ambiente);
    const a = AUTORIZADORES[aut];
    return (ambiente === 'producao' ? a.p : a.h) + a.c[servico];
}

module.exports = { url, autorizador, contingencia, TPEMIS_SVC, UF_SVC_RS, codigoUf, ufValida, normalizarUf, SERVICOS, CUF, AUTORIZADOR, AUTORIZADORES, NS_WSDL };
