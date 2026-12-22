'use strict';
// Validacao do XML contra os XSD oficiais da NF-e 4.00 (xmllint-wasm copiado em servidor/vendor). Tudo offline.

const test = require('node:test');
const assert = require('node:assert');
const { validar } = require('../servidor/nfe-xsd');

const CHAVE = '35261212345678000195550010000000011123456780';
// Assinatura FICTICIA: so respeita a estrutura do XSD (digest 20 bytes, assinatura 128 bytes, certificado qualquer base64).
const B64_20 = Buffer.alloc(20, 1).toString('base64');
const B64_128 = Buffer.alloc(128, 2).toString('base64');
const B64_CERT = Buffer.alloc(300, 3).toString('base64');
const ASSINATURA = '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo>'
    + '<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>'
    + '<SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"/>'
    + '<Reference URI="#NFe' + CHAVE + '"><Transforms>'
    + '<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>'
    + '<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/></Transforms>'
    + '<DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"/><DigestValue>' + B64_20 + '</DigestValue></Reference>'
    + '</SignedInfo><SignatureValue>' + B64_128 + '</SignatureValue>'
    + '<KeyInfo><X509Data><X509Certificate>' + B64_CERT + '</X509Certificate></X509Data></KeyInfo></Signature>';

function nfe({ comEmit = true, xNomeCliente = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL' } = {}) {
    const emit = comEmit
        ? '<emit><CNPJ>12345678000195</CNPJ><xNome>Cortinas Teste LTDA</xNome><enderEmit><xLgr>Rua A</xLgr><nro>10</nro>'
        + '<xBairro>Centro</xBairro><cMun>4205407</cMun><xMun>Florianopolis</xMun><UF>SC</UF><CEP>88010000</CEP></enderEmit>'
        + '<IE>123456789</IE><CRT>1</CRT></emit>'
        : '';
    return '<?xml version="1.0" encoding="UTF-8"?>'
        + '<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe' + CHAVE + '" versao="4.00">'
        + '<ide><cUF>35</cUF><cNF>12345678</cNF><natOp>Venda</natOp><mod>55</mod><serie>1</serie><nNF>1</nNF>'
        + '<dhEmi>2026-12-17T10:00:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>4205407</cMunFG><tpImp>1</tpImp>'
        + '<tpEmis>1</tpEmis><cDV>0</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres>'
        + '<procEmi>0</procEmi><verProc>SCTech 1.0.0</verProc></ide>'
        + emit
        + '<dest><CNPJ>98765432000110</CNPJ><xNome>' + xNomeCliente + '</xNome><enderDest><xLgr>Rua B</xLgr><nro>20</nro>'
        + '<xBairro>Centro</xBairro><cMun>4205407</cMun><xMun>Florianopolis</xMun><UF>SC</UF><CEP>88010000</CEP></enderDest>'
        + '<indIEDest>9</indIEDest></dest>'
        + '<det nItem="1"><prod><cProd>1</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina</xProd><NCM>63039100</NCM><CFOP>5102</CFOP>'
        + '<uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>100.0000000000</vUnCom><vProd>100.00</vProd><cEANTrib>SEM GTIN</cEANTrib>'
        + '<uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>100.0000000000</vUnTrib><indTot>1</indTot></prod>'
        + '<imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS>'
        + '<PIS><PISNT><CST>07</CST></PISNT></PIS><COFINS><COFINSNT><CST>07</CST></COFINSNT></COFINS></imposto></det>'
        + '<total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST>'
        + '<vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>100.00</vProd><vFrete>0.00</vFrete>'
        + '<vSeg>0.00</vSeg><vDesc>0.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS>'
        + '<vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>100.00</vNF></ICMSTot></total>'
        + '<transp><modFrete>9</modFrete></transp>'
        + '<pag><detPag><tPag>01</tPag><vPag>100.00</vPag></detPag></pag>'
        + '</infNFe>' + ASSINATURA + '</NFe>';
}

test('NF-e minima valida passa no XSD oficial, em menos de 5 s', async () => {
    const t0 = Date.now();
    const r = await validar(nfe(), 'nfe');
    const ms = Date.now() - t0;
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
    assert.ok(ms < 5000, 'demorou ' + ms + ' ms');
});

test('NF-e completa com gIBSCBS em 2026: vItem depois do imposto e vNFTot por ultimo no total, com assinatura ficticia', async () => {
    const ibs = '<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>100.00</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>0.10</vIBSUF></gIBSUF>'
        + '<gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.10</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>0.90</vCBS></gCBS></gIBSCBS></IBSCBS>';
    const tot = '<IBSCBSTot><vBCIBSCBS>100.00</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>0.10</vIBSUF></gIBSUF>'
        + '<gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.10</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS>'
        + '<gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>0.90</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot>';
    const xml = nfe().replace('</imposto></det>', ibs + '</imposto><vItem>100.00</vItem></det>').replace('</ICMSTot></total>', '</ICMSTot>' + tot + '<vNFTot>100.00</vNFTot></total>');
    assert.ok(xml.includes('</imposto><vItem>100.00</vItem></det>') && xml.includes('</IBSCBSTot><vNFTot>100.00</vNFTot></total>'));
    const r = await validar(xml, 'nfe');
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
    // vNFTot antes do IBSCBSTot (fora da ordem do XSD) e recusado
    const torto = nfe().replace('</ICMSTot></total>', '</ICMSTot><vNFTot>100.00</vNFTot>' + tot + '</total>').replace('</imposto></det>', ibs + '</imposto><vItem>100.00</vItem></det>');
    assert.strictEqual((await validar(torto, 'nfe')).ok, false);
});

test('NF-e com caractere especial e acento no nome do cliente continua valida', async () => {
    const r = await validar(nfe({ xNomeCliente: 'Jo&#227;o &amp; Cia &lt;Cortinas&gt;' }), 'nfe');
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
});

test('NF-e sem <emit> e recusada, com linha e mensagem', async () => {
    const r = await validar(nfe({ comEmit: false }), 'nfe');
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.length >= 1);
    assert.match(r.erros[0].mensagem, /emit|dest/);
    assert.ok(typeof r.erros[0].mensagem === 'string' && r.erros[0].mensagem.length > 0);
    assert.ok('linha' in r.erros[0]);
});

test('XML que nao e bem formado e recusado sem lancar', async () => {
    const r = await validar('<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe></NFe>', 'nfe');
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.length >= 1);
});

test('consStatServ valido passa; versao errada e recusada', async () => {
    const ok = await validar('<consStatServ xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><tpAmb>2</tpAmb><cUF>42</cUF><xServ>STATUS</xServ></consStatServ>', 'consStatServ');
    assert.deepStrictEqual(ok.erros, []);
    assert.strictEqual(ok.ok, true);
    const ruim = await validar('<consStatServ xmlns="http://www.portalfiscal.inf.br/nfe" versao="3.10"><tpAmb>2</tpAmb><cUF>42</cUF><xServ>STATUS</xServ></consStatServ>', 'consStatServ');
    assert.strictEqual(ruim.ok, false);
});

test('consSitNFe valido passa e enviNFe com a NF-e dentro passa (lote de 1, indSinc=1)', async () => {
    const sit = await validar('<consSitNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><tpAmb>2</tpAmb><xServ>CONSULTAR</xServ><chNFe>' + CHAVE + '</chNFe></consSitNFe>', 'consSitNFe');
    assert.deepStrictEqual(sit.erros, []);
    const corpo = nfe().replace('<?xml version="1.0" encoding="UTF-8"?>', '').replace('<NFe xmlns="http://www.portalfiscal.inf.br/nfe">', '<NFe>');
    const lote = '<enviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><idLote>1</idLote><indSinc>1</indSinc>' + corpo + '</enviNFe>';
    const r = await validar(lote, 'enviNFe');
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
});

test('esquema desconhecido rejeita', async () => {
    await assert.rejects(() => validar('<a/>', 'xyz'), /desconhecido/);
});

// ---------- NF-e 4b: transp completo (sonda do XSD, ponta a ponta com assinatura ficticia) ----------
const NT = require('../js/nota-transporte-core.js');
const elT = (n, v) => '<' + n + '>' + v + '</' + n + '>';
const tagT = (n, ...f) => '<' + n + '>' + f.join('') + '</' + n + '>';
const comTransp = frete => nfe().replace('<transp><modFrete>9</modFrete></transp>', () => NT.paraXml(frete, elT, tagT));
const FRETE_SONDA = {
    modFrete: '1',
    transporta: { doc: '12ABC34501DE35', xNome: 'Transportes Rapidos Ltda', IE: 'ISENTO', xEnder: 'Rua do Frete, 10', xMun: 'Sao Paulo', UF: 'SP' },
    retTransp: { vServ: '100,00', vBCRet: '100,00', pICMSRet: '12', vICMSRet: '12,00', CFOP: '5353', cMunFG: '3550308' },
    veiculo: { placa: 'ABC1D23', UF: 'SP', RNTC: '12345678' },
    reboques: [{ placa: 'DEF1234', UF: 'SP' }, { placa: 'GHI5J67' }],
    volumes: [{ qVol: '3', esp: 'Caixa', marca: 'SCTech', nVol: '1-3', pesoL: '10,5', pesoB: '12', lacres: ['L001', 'L002'] }, { qVol: '1', pesoB: '2,250', lacres: ['L003'] }]
};

test('transp completo (CNPJ alfanumerico, retTransp, veiculo e 2 reboques, 2 volumes com lacres) passa no XSD oficial', async () => {
    const xml = comTransp(FRETE_SONDA);
    assert.ok(xml.includes('<CNPJ>12ABC34501DE35</CNPJ>') && xml.includes('<reboque><placa>GHI5J67</placa></reboque>'));
    const r = await validar(xml, 'nfe');
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
});

test('transp com vagao e com balsa passam no XSD; veiculo com vagao o XSD recusa (o nucleo ja barra antes)', async () => {
    for (const f of [{ modFrete: '2', vagao: 'VG-1234' }, { modFrete: '2', balsa: 'BALSA 7' }, { modFrete: '0' }, { modFrete: '4', transporta: { doc: '52998224725' } }]) {
        const r = await validar(comTransp(f), 'nfe');
        assert.deepStrictEqual(r.erros, [], JSON.stringify(f));
    }
    const ruim = comTransp({ modFrete: '2', veiculo: { placa: 'ABC1234' } }).replace('</veicTransp>', '</veicTransp><vagao>VG-1</vagao>');
    assert.strictEqual((await validar(ruim, 'nfe')).ok, false);
});
