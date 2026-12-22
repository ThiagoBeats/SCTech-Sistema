'use strict';
// Servidor local + API /api/nfe/* contra a "SEFAZ falsa" (HTTPS local com certificado FALSO). Nada chega a SEFAZ real.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const Servidor = require('../servidor/servidor.js');
const NfeWs = require('../servidor/nfe-ws.js');
const xmldsig = require('../servidor/xmldsig.js');
const { iniciarSefazFalsa } = require('./sefaz-falsa.js');

process.env.SCTECH_LOG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-logs-nfe-'));
process.env.SCTECH_DIAG_CONSOLE = '0';
const pfxArq = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'certificado', n));
const SENHA = 'teste123';
const CNPJ = '12345678000195';
const NS = 'http://www.portalfiscal.inf.br/nfe';

// ---------- NF-e de teste (assinatura so e anexada pelo servidor) ----------
function chaveDe(uf, n, tpEmis) { return NfeWs.codigoUf(uf) + '2612' + CNPJ + '55' + '001' + String(n).padStart(9, '0') + (tpEmis || 1) + '12345678' + '0'; }
function nfeXml(uf, n, o) {
    o = o || {};
    const cuf = o.cUF || NfeWs.codigoUf(uf);
    const chave = o.chave || chaveDe(uf, n, o.tpEmis);
    const emit = o.semEmit ? '' : '<emit><CNPJ>' + (o.cnpj || CNPJ) + '</CNPJ><xNome>Cortinas Teste LTDA</xNome><enderEmit><xLgr>Rua A</xLgr><nro>10</nro>'
        + '<xBairro>Centro</xBairro><cMun>4205407</cMun><xMun>Florianopolis</xMun><UF>SC</UF><CEP>88010000</CEP></enderEmit>'
        + '<IE>123456789</IE><CRT>1</CRT></emit>';
    const xNomeDest = o.xNome || 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
    return '<?xml version="1.0" encoding="UTF-8"?><NFe xmlns="' + NS + '"><infNFe Id="NFe' + chave + '" versao="4.00">'
        + '<ide><cUF>' + cuf + '</cUF><cNF>12345678</cNF><natOp>Venda</natOp><mod>55</mod><serie>1</serie><nNF>' + n + '</nNF>'
        + '<dhEmi>2026-12-17T10:00:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>4205407</cMunFG><tpImp>1</tpImp>'
        + '<tpEmis>' + (o.tpEmis || 1) + '</tpEmis><cDV>0</cDV><tpAmb>' + (o.tpAmb || '2') + '</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres>'
        + '<procEmi>0</procEmi><verProc>SCTech 1.0.0</verProc>' + (o.dhCont ? '<dhCont>' + o.dhCont + '</dhCont>' : '') + (o.xJust ? '<xJust>' + o.xJust + '</xJust>' : '') + '</ide>' + emit
        + '<dest><CNPJ>98765432000110</CNPJ><xNome>' + xNomeDest + '</xNome><enderDest><xLgr>Rua B</xLgr><nro>20</nro>'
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
        + '</infNFe></NFe>';
}

// ---------- ambiente de teste ----------
async function subir(opcoes) {
    opcoes = opcoes || {};
    const F = await iniciarSefazFalsa();
    const vistas = [];   // urls "reais" (de homologacao) que o servidor tentou chamar
    const mapearUrl = u => { vistas.push(u); return opcoes.alvo ? opcoes.alvo(u) : F.url + new URL(u).pathname; };
    const srv = Servidor.criarServidor({
        sefin: { urlTestes: F.url, cas: [], casTestes: [F.caPem], timeoutMs: opcoes.timeoutMs || 15000 },
        sefaz: { mapearUrl },
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const porta = srv.address().port;
    const A = {
        F, srv, porta, vistas,
        api: (rota, corpo, h) => postar(porta, 'nfe/' + rota, corpo, h),
        async certificado(arq) {
            const r = await postar(porta, 'nfse/certificado', { pfxB64: pfxArq(arq || 'teste-aes.pfx').toString('base64'), senha: SENHA });
            assert.strictEqual(r.json.ok, true, JSON.stringify(r.json));
            return r.json;
        },
        async fechar() { srv.closeAllConnections && srv.closeAllConnections(); await new Promise(r => srv.close(r)); await F.fechar(); },
    };
    return A;
}
function postar(porta, rota, corpo, h) {
    h = h || {};
    const dados = JSON.stringify(corpo);
    const headers = Object.assign({ 'Content-Type': 'application/json', 'X-SCTech': '1', Origin: 'http://localhost:' + porta, Host: 'localhost:' + porta }, h.headers || {});
    Object.keys(headers).forEach(k => { if (headers[k] === null) delete headers[k]; });
    if (h.metodo !== 'GET') headers['Content-Length'] = Buffer.byteLength(dados);
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: porta, path: '/api/' + rota, method: h.metodo || 'POST', headers }, res => {
            const p = []; res.on('data', d => p.push(d));
            res.on('end', () => { const t = Buffer.concat(p).toString('utf8'); let json = null; try { json = JSON.parse(t); } catch (e) { /* nao e json */ } resolve({ status: res.statusCode, headers: res.headers, texto: t, json }); });
        });
        req.on('error', reject);
        if (h.metodo !== 'GET') req.write(dados);
        req.end();
    });
}
const autorizar = (A, uf, n, extra) => A.api('autorizar', Object.assign({ uf, ambiente: 'testes', xml: nfeXml(uf, n) }, extra || {}));
const consultar = (A, uf, chave, extra) => A.api('consultar', Object.assign({ uf, ambiente: 'testes', chave }, extra || {}));

// ---------- tabela de enderecos ----------
test('tabela: SP (propria), SC (SVRS) e MA (SVAN) e os enderecos de homologacao', () => {
    assert.strictEqual(NfeWs.autorizador('SP'), 'SP');
    assert.strictEqual(NfeWs.autorizador('SC'), 'SVRS');
    assert.strictEqual(NfeWs.autorizador('MA'), 'SVAN');
    assert.strictEqual(NfeWs.url('SP', 'autorizacao', 'testes'), 'https://homologacao.nfe.fazenda.sp.gov.br/ws/nfeautorizacao4.asmx');
    assert.strictEqual(NfeWs.url('SC', 'autorizacao', 'testes'), 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx');
    assert.strictEqual(NfeWs.url('SC', 'consulta', 'testes'), 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeConsulta/NfeConsulta4.asmx');
    assert.strictEqual(NfeWs.url('MA', 'status', 'testes'), 'https://hom.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx');
    assert.strictEqual(NfeWs.url('MT', 'consulta', 'testes'), 'https://homologacao.sefaz.mt.gov.br/nfews/v2/services/NfeConsulta4');
    assert.strictEqual(NfeWs.url('SP', 'status', 'producao'), 'https://nfe.fazenda.sp.gov.br/ws/nfestatusservico4.asmx');
    assert.strictEqual(NfeWs.url('sc', 'status', 'homologacao'), NfeWs.url('SC', 'status', 'testes'));
    assert.throws(() => NfeWs.url('XX', 'status', 'testes'));
    assert.throws(() => NfeWs.url('SP', 'status', 'outro'));
    assert.throws(() => NfeWs.url('SP', 'xyz', 'testes'));
});
test('tabela: as 27 UF tem autorizador e endereco https de todos os servicos, nos dois ambientes', () => {
    const ufs = Object.keys(NfeWs.CUF);
    assert.strictEqual(ufs.length, 27);
    assert.strictEqual(new Set(ufs.map(u => NfeWs.codigoUf(u))).size, 27);
    const cont = {};
    ufs.forEach(uf => {
        const aut = NfeWs.autorizador(uf);
        assert.ok(aut, uf);
        cont[aut === 'SVRS' || aut === 'SVAN' ? aut : 'propria'] = (cont[aut === 'SVRS' || aut === 'SVAN' ? aut : 'propria'] || 0) + 1;
        Object.keys(NfeWs.SERVICOS).forEach(sv => ['testes', 'producao'].forEach(amb => {
            const u = new URL(NfeWs.url(uf, sv, amb));
            assert.strictEqual(u.protocol, 'https:', uf + ' ' + sv + ' ' + amb);
            assert.ok(u.pathname.length > 1 && !/\?/.test(u.href), uf + ' ' + sv);
        }));
    });
    assert.deepStrictEqual(cont, { SVRS: 16, SVAN: 1, propria: 10 });
    Object.keys(NfeWs.SERVICOS).forEach(sv => {
        const s = NfeWs.SERVICOS[sv];
        assert.ok(s.ns.startsWith('http://www.portalfiscal.inf.br/nfe/wsdl/') && s.metodo && s.raiz, sv);
    });
});

// ---------- status ----------
test('status: 107 -> ok; chama a URL de homologacao do autorizador da UF; SOAP 1.2 com namespace e action certos; TLS mutuo com o A1', async () => {
    const A = await subir();
    try {
        const cert = await A.certificado();
        const r = await A.api('status', { uf: 'SC', ambiente: 'testes' });
        assert.strictEqual(r.status, 200, r.texto);
        assert.deepStrictEqual(r.json, { ok: true, cStat: '107', xMotivo: 'Servico em Operacao' });
        assert.deepStrictEqual(A.vistas, [NfeWs.url('SC', 'status', 'testes')]);
        const reg = A.F.registros[0];
        assert.strictEqual(reg.contentType, 'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeStatusServico4/nfeStatusServicoNF"');
        assert.strictEqual(reg.servico, 'NFeStatusServico4');
        assert.ok(reg.clienteFp && reg.clienteCN, 'a SEFAZ falsa deveria ter recebido o certificado de cliente');
        assert.match(reg.corpo, /<nfeDadosMsg xmlns="http:\/\/www\.portalfiscal\.inf\.br\/nfe\/wsdl\/NFeStatusServico4"><consStatServ xmlns="http:\/\/www\.portalfiscal\.inf\.br\/nfe" versao="4\.00"><tpAmb>2<\/tpAmb><cUF>42<\/cUF><xServ>STATUS<\/xServ><\/consStatServ>/);
        assert.ok(cert.cnpj);
        A.F.cStatStatus = '108';
        const r2 = await A.api('status', { uf: 'SC', ambiente: 'testes' });
        assert.strictEqual(r2.json.ok, false);
        assert.strictEqual(r2.json.cStat, '108');
    } finally { await A.fechar(); }
});
test('status: cada UF chama o endereco do seu autorizador (SP, SC/SVRS, MA/SVAN)', async () => {
    const A = await subir();
    try {
        await A.certificado();
        for (const uf of ['SP', 'SC', 'MA']) {
            const r = await A.api('status', { uf, ambiente: 'testes' });
            assert.strictEqual(r.json.cStat, '107', uf);
        }
        assert.deepStrictEqual(A.vistas, [
            'https://homologacao.nfe.fazenda.sp.gov.br/ws/nfestatusservico4.asmx',
            'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeStatusServico/NfeStatusServico4.asmx',
            'https://hom.sefazvirtual.fazenda.gov.br/NFeStatusServico4/NFeStatusServico4.asmx',
        ]);
    } finally { await A.fechar(); }
});
test('status/autorizar/consultar: erros de uso (UF, ambiente, certificado, producao) sem falar com a SEFAZ', async () => {
    const A = await subir();
    try {
        const so = (r, status, erro) => { assert.strictEqual(r.status, status, r.texto); assert.strictEqual(r.json.ok, false); assert.strictEqual(r.json.erro, erro, r.texto); };
        // producao e bloqueada ANTES de qualquer outra coisa (mesmo sem certificado e com UF invalida)
        so(await A.api('status', { uf: 'SC', ambiente: 'producao' }), 400, 'producao_bloqueada');
        so(await A.api('autorizar', { uf: 'SC', ambiente: 'producao', xml: nfeXml('SC', 1) }), 400, 'producao_bloqueada');
        so(await A.api('consultar', { uf: 'SC', ambiente: 'producao', chave: chaveDe('SC', 1) }), 400, 'producao_bloqueada');
        so(await A.api('status', { uf: 'SC', ambiente: 'xyz' }), 400, 'ambiente');
        so(await A.api('status', { uf: 'XX', ambiente: 'testes' }), 400, 'uf_invalida');
        so(await A.api('status', { ambiente: 'testes' }), 400, 'uf_invalida');
        so(await A.api('status', { uf: 'SC', ambiente: 'testes' }), 409, 'certificado_nao_carregado');
        so(await autorizar(A, 'SC', 1), 409, 'certificado_nao_carregado');
        so(await consultar(A, 'SC', chaveDe('SC', 1)), 409, 'certificado_nao_carregado');
        so(await A.api('rota-que-nao-existe', {}), 404, 'rota');
        assert.strictEqual(A.F.registros.length, 0);
        assert.deepStrictEqual(A.vistas, []);
    } finally { await A.fechar(); }
});
test('API /api/nfe/: mesma protecao da NFS-e (so POST + JSON + X-SCTech + Origin do proprio servidor)', async () => {
    const A = await subir();
    try {
        const corpo = { uf: 'SC', ambiente: 'testes' };
        const so = (r, status) => { assert.strictEqual(r.status, status, r.texto); assert.strictEqual(r.json.ok, false); assert.strictEqual(r.headers['access-control-allow-origin'], undefined); };
        so(await A.api('status', corpo, { metodo: 'GET' }), 405);
        so(await A.api('status', corpo, { headers: { 'X-SCTech': null } }), 403);
        so(await A.api('status', corpo, { headers: { Origin: 'https://site-malicioso.example' } }), 403);
        so(await A.api('status', corpo, { headers: { 'Content-Type': 'text/plain' } }), 415);
        assert.strictEqual(A.F.registros.length, 0);
    } finally { await A.fechar(); }
});

// ---------- autorizar ----------
test('autorizar 100: assina (RSA-SHA1), SOAP certo, indSinc 1, nfeProc com NFe + protNFe', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const r = await autorizar(A, 'SC', 1);
        assert.strictEqual(r.status, 200, r.texto);
        const j = r.json, chave = chaveDe('SC', 1);
        assert.strictEqual(j.ok, true);
        assert.strictEqual(j.resultado, 'autorizada');
        assert.strictEqual(j.cStat, '100');
        assert.strictEqual(j.xMotivo, 'Autorizado o uso da NF-e');
        assert.strictEqual(j.chave, chave);
        assert.match(j.protocolo, /^\d{15}$/);
        assert.strictEqual(j.dhRecbto, '2026-12-17T10:00:05-03:00');
        assert.strictEqual(j.erros_xsd, undefined);
        // a SEFAZ (falsa) recebeu o certo
        const u = A.F.ultimaAutorizacao;
        assert.strictEqual(u.verificacao.ok, true, JSON.stringify(u.verificacao));
        assert.strictEqual(u.verificacao.algoritmo, 'sha1');
        assert.strictEqual(u.certConfere, true);
        assert.strictEqual(u.chave, chave);
        assert.strictEqual(u.indSinc, '1');
        assert.match(u.idLote, /^\d{15}$/);
        assert.match(u.lote, /^<enviNFe xmlns="http:\/\/www\.portalfiscal\.inf\.br\/nfe" versao="4\.00"><idLote>\d{15}<\/idLote><indSinc>1<\/indSinc><NFe xmlns=/);
        assert.ok(!/<\?xml/.test(u.lote), 'sem declaracao dentro do envio');
        assert.ok(!/<Signature xmlns="[^"]*"[^>]*>[\s\S]*<ds:/.test(u.nfe), 'sem prefixo');
        assert.match(u.nfe, /<\/infNFe><Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#">/);
        assert.match(u.nfe, new RegExp('<Reference URI="#NFe' + chave + '">'));
        assert.ok(u.nfe.includes('http://www.w3.org/2000/09/xmldsig#rsa-sha1') && u.nfe.includes('http://www.w3.org/2000/09/xmldsig#sha1'));
        const reg = A.F.registros[0];
        assert.strictEqual(reg.contentType, 'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote"');
        assert.deepStrictEqual(A.vistas, ['https://nfe-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx']);
        // XML devolvido
        assert.strictEqual(xmldsig.verificar(j.xml_assinado).ok, true);
        assert.ok(j.xml_proc.startsWith('<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe '));
        assert.ok(j.xml_proc.includes(j.xml_assinado.replace(/^<\?xml[^>]*\?>/, '')));
        assert.match(j.xml_proc, /<protNFe versao="4\.00"><infProt>[\s\S]*<nProt>\d{15}<\/nProt>[\s\S]*<cStat>100<\/cStat>[\s\S]*<\/protNFe><\/nfeProc>$/);
        assert.strictEqual(xmldsig.verificar(j.xml_proc, 'NFe').ok, true, 'a assinatura continua valendo dentro do nfeProc');
        assert.ok(!JSON.stringify(j).includes(SENHA));
    } finally { await A.fechar(); }
});
test('autorizar: nome com & < e acento continua valido no XSD e na assinatura', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const xml = nfeXml('SP', 7, { xNome: 'Maria &amp; Cia &lt;Ltda&gt; Açaí "Ônix"' });
        const r = await A.api('autorizar', { uf: 'SP', ambiente: 'testes', xml });
        assert.strictEqual(r.json.resultado, 'autorizada', r.texto);
        assert.strictEqual(A.F.ultimaAutorizacao.verificacao.ok, true);
        assert.ok(A.F.ultimaAutorizacao.nfe.includes('Maria &amp; Cia &lt;Ltda&gt; Açaí'));
        assert.deepStrictEqual(A.vistas, ['https://homologacao.nfe.fazenda.sp.gov.br/ws/nfeautorizacao4.asmx']);
    } finally { await A.fechar(); }
});
test('autorizar: XML fora do XSD nao sai (xml_invalido + erros_xsd em portugues); conferencias antes do envio', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const r = await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: nfeXml('SC', 1, { semEmit: true }) });
        assert.strictEqual(r.status, 400, r.texto);
        assert.strictEqual(r.json.ok, false);
        assert.strictEqual(r.json.erro, 'xml_invalido');
        assert.ok(Array.isArray(r.json.erros_xsd) && r.json.erros_xsd.length > 0);
        assert.ok(r.json.erros_xsd.every(e => /^Esquema oficial da NF-e/.test(e.mensagem)), JSON.stringify(r.json.erros_xsd));
        assert.ok(r.json.erros_xsd.some(e => /emit/.test(e.mensagem)));
        const so = (r2, erro) => { assert.strictEqual(r2.status, 400, r2.texto); assert.strictEqual(r2.json.erro, erro, r2.texto); assert.strictEqual(r2.json.erros_xsd, undefined); };
        so(await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: '' }), 'xml_invalido');
        so(await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: '<NFe' }), 'xml_invalido');
        so(await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: nfeXml('SC', 1, { tpAmb: '1' }) }), 'xml_invalido');
        so(await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: nfeXml('SP', 1) }), 'xml_invalido');   // cUF de SP numa empresa de SC
        so(await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: nfeXml('SC', 1).replace('<NFe xmlns="' + NS + '">', '<NFe>') }), 'xml_invalido');
        assert.strictEqual(A.F.autorizacoes, 0, 'nada deveria ter saido');
        assert.deepStrictEqual(A.vistas, []);
    } finally { await A.fechar(); }
});
test('autorizar: CNPJ do certificado diferente do emitente -> cnpj_diferente, nada sai', async () => {
    const A = await subir();
    try {
        const c = await A.certificado('outro-cnpj.pfx');
        assert.notStrictEqual(c.cnpj, CNPJ);
        const r = await autorizar(A, 'SC', 1);
        assert.strictEqual(r.status, 400, r.texto);
        assert.strictEqual(r.json.erro, 'cnpj_diferente');
        assert.strictEqual(A.F.autorizacoes, 0);
    } finally { await A.fechar(); }
});
test('autorizar: 539 -> duplicidade; 302 -> denegada; 225 -> rejeitada; lote 103 e lote 215', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.modo = 'duplicidade';
        let r = await autorizar(A, 'SC', 1);
        assert.strictEqual(r.json.resultado, 'duplicidade');
        assert.strictEqual(r.json.cStat, '539');
        assert.strictEqual(r.json.xml_proc, null);
        assert.ok(r.json.mensagem);
        A.F.modo = 'denegada';
        r = await autorizar(A, 'SC', 2);
        assert.strictEqual(r.json.resultado, 'denegada');
        assert.strictEqual(r.json.cStat, '302');
        assert.match(r.json.protocolo, /^\d{15}$/);
        assert.strictEqual(r.json.xml_proc, null);
        A.F.modo = 'rejeitada';
        r = await autorizar(A, 'SC', 3);
        assert.strictEqual(r.json.resultado, 'rejeitada');
        assert.strictEqual(r.json.cStat, '225');
        assert.match(r.json.xMotivo, /Falha no Schema/);
        assert.strictEqual(r.json.protocolo, '');
        A.F.modo = 'lote-103';
        r = await autorizar(A, 'SC', 4);
        assert.strictEqual(r.json.resultado, 'desconhecido');
        assert.strictEqual(r.json.cStat, '103');
        A.F.modo = 'lote-215';
        r = await autorizar(A, 'SC', 5);
        assert.strictEqual(r.json.resultado, 'rejeitada');
        assert.strictEqual(r.json.cStat, '215');
        assert.ok(r.json.xml_assinado);
        // rejeitada: o mesmo XML pode ser reenviado (autorizada na sequencia)
        A.F.fila.push('rejeitada', 'autorizada');
        assert.strictEqual((await autorizar(A, 'SC', 6)).json.resultado, 'rejeitada');
        assert.strictEqual((await autorizar(A, 'SC', 6)).json.resultado, 'autorizada');
    } finally { await A.fechar(); }
});
test('autorizar: HTTP 500 / queda depois do envio -> desconhecido; consultar depois acha (ou nao) a nota', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.modo = 'erro500';
        let r = await autorizar(A, 'SC', 1);
        assert.strictEqual(r.json.ok, true);
        assert.strictEqual(r.json.resultado, 'desconhecido');
        assert.ok(r.json.mensagem);
        A.F.modo = 'queda-gerou';
        r = await autorizar(A, 'SC', 2);
        assert.strictEqual(r.json.resultado, 'desconhecido', r.texto);
        assert.ok(r.json.xml_assinado && r.json.xml_assinado.includes('<Signature'));
        const c = await consultar(A, 'SC', chaveDe('SC', 2), { xml_assinado: r.json.xml_assinado });
        assert.strictEqual(c.json.situacao, 'autorizada');
        assert.ok(c.json.xml_proc && c.json.xml_proc.includes('<nfeProc'));
        A.F.modo = 'queda-nao-gerou';
        r = await autorizar(A, 'SC', 3);
        assert.strictEqual(r.json.resultado, 'desconhecido');
        assert.strictEqual((await consultar(A, 'SC', chaveDe('SC', 3))).json.situacao, 'inexistente');
    } finally { await A.fechar(); }
});
test('autorizar: sem resposta no prazo -> desconhecido; conexao recusada antes de enviar -> nao_enviada (sem ambiguidade)', async () => {
    const A = await subir({ timeoutMs: 400 });
    try {
        await A.certificado();
        A.F.modo = 'timeout';
        const r = await autorizar(A, 'SC', 1);
        assert.strictEqual(r.json.resultado, 'desconhecido', r.texto);
        assert.ok(r.json.xml_assinado);
    } finally { await A.fechar(); }
    // porta fechada: nada saiu
    const livre = await new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
    const B = await subir({ alvo: u => 'https://localhost:' + livre + new URL(u).pathname });
    try {
        await B.certificado();
        const r = await autorizar(B, 'SC', 1);
        assert.strictEqual(r.status, 200, r.texto);
        assert.strictEqual(r.json.resultado, 'nao_enviada');
        assert.ok(r.json.mensagem);
        assert.ok(!/Receita/.test(r.json.mensagem), r.json.mensagem);
        assert.strictEqual(B.F.autorizacoes, 0);
    } finally { await B.fechar(); }
});
test('autorizar: clique duplo / duas abas -> so uma chamada chega a SEFAZ (a outra recebe em_andamento)', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.atrasoMs = 300;
        const [a, b] = await Promise.all([autorizar(A, 'SC', 9), autorizar(A, 'SC', 9)]);
        const rs = [a, b];
        assert.strictEqual(A.F.autorizacoes, 1);
        assert.strictEqual(rs.filter(r => r.status === 200 && r.json.resultado === 'autorizada').length, 1);
        const outra = rs.find(r => r.status !== 200);
        assert.strictEqual(outra.status, 409);
        assert.strictEqual(outra.json.erro, 'em_andamento');
    } finally { await A.fechar(); }
});

// ---------- consultar ----------
test('consultar: 100 autorizada (com a NF-e, monta o nfeProc; sem ela, devolve so o protNFe) e 217 inexistente', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const a = await autorizar(A, 'MA', 1);
        assert.strictEqual(a.json.resultado, 'autorizada');
        const chave = chaveDe('MA', 1);
        // sem a NF-e
        let r = await consultar(A, 'MA', chave);
        assert.strictEqual(r.status, 200, r.texto);
        assert.strictEqual(r.json.ok, true);
        assert.strictEqual(r.json.situacao, 'autorizada');
        assert.strictEqual(r.json.cStat, '100');
        assert.strictEqual(r.json.protocolo, a.json.protocolo);
        assert.strictEqual(r.json.xml_proc, null);
        assert.match(r.json.xml_prot, /^<protNFe versao="4\.00"><infProt>[\s\S]*<\/protNFe>$/);
        assert.deepStrictEqual(A.vistas.slice(-1), ['https://hom.sefazvirtual.fazenda.gov.br/NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx']);
        const reg = A.F.registros[A.F.registros.length - 1];
        assert.strictEqual(reg.contentType, 'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeConsultaProtocolo4/nfeConsultaNF"');
        assert.match(reg.corpo, /<consSitNFe xmlns="http:\/\/www\.portalfiscal\.inf\.br\/nfe" versao="4\.00"><tpAmb>2<\/tpAmb><xServ>CONSULTAR<\/xServ><chNFe>\d{44}<\/chNFe><\/consSitNFe>/);
        // com a NF-e ja assinada
        r = await consultar(A, 'MA', chave, { xml_assinado: a.json.xml_assinado });
        assert.strictEqual(r.json.xml_proc, a.json.xml_proc);
        // com a NF-e sem assinar: o servidor assina de novo (assinatura RSA e deterministica) e chega no mesmo nfeProc
        r = await consultar(A, 'MA', chave, { xml: nfeXml('MA', 1) });
        assert.strictEqual(r.json.xml_proc, a.json.xml_proc);
        // NF-e de outra chave
        r = await consultar(A, 'MA', chave, { xml: nfeXml('MA', 2) });
        assert.strictEqual(r.status, 400);
        assert.strictEqual(r.json.erro, 'xml_invalido');
        // chave desconhecida
        r = await consultar(A, 'MA', chaveDe('MA', 55));
        assert.strictEqual(r.json.situacao, 'inexistente');
        assert.strictEqual(r.json.cStat, '217');
        assert.strictEqual(r.json.xml_prot, null);
        assert.strictEqual(r.json.protocolo, '');
        // chave mal formada
        r = await consultar(A, 'MA', '123');
        assert.strictEqual(r.status, 400);
        assert.strictEqual(r.json.erro, 'chave');
    } finally { await A.fechar(); }
});
test('consultar: mapeamento de cStat em situacao (denegada, cancelada, desconhecido)', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const chave = chaveDe('SC', 1);
        const esperado = { 100: 'autorizada', 150: 'autorizada', 110: 'denegada', 301: 'denegada', 302: 'denegada', 101: 'cancelada', 151: 'cancelada', 155: 'cancelada', 217: 'inexistente', 999: 'desconhecido', 656: 'desconhecido' };
        for (const cs of Object.keys(esperado)) {
            A.F.cStatConsulta = cs;
            const r = await consultar(A, 'SC', chave);
            assert.strictEqual(r.json.situacao, esperado[cs], cs);
            assert.strictEqual(r.json.cStat, cs);
        }
        A.F.cStatConsulta = null;
        A.F.modo = 'denegada';
        await autorizar(A, 'SC', 3);
        const r = await consultar(A, 'SC', chaveDe('SC', 3));
        assert.strictEqual(r.json.situacao, 'denegada');
        assert.match(r.json.protocolo, /^\d{15}$/);
    } finally { await A.fechar(); }
});
test('consultar: SEFAZ fora do ar -> situacao desconhecido com mensagem (sem lancar erro)', async () => {
    const livre = await new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
    const A = await subir({ alvo: u => 'https://localhost:' + livre + new URL(u).pathname });
    try {
        await A.certificado();
        const r = await consultar(A, 'SC', chaveDe('SC', 1));
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.json.situacao, 'desconhecido');
        assert.ok(r.json.mensagem);
        const s = await A.api('status', { uf: 'SC', ambiente: 'testes' });
        assert.strictEqual(s.json.ok, false);
        assert.strictEqual(s.json.erro, 'sem_conexao');
    } finally { await A.fechar(); }
});

// ---------- senha e diagnostico ----------
test('a senha do certificado nunca aparece em resposta nem no diagnostico; XML assinado e resultados sao registrados', async () => {
    const A = await subir();
    try {
        const textos = [];
        const c = await postar(A.porta, 'nfse/certificado', { pfxB64: pfxArq('teste-aes.pfx').toString('base64'), senha: SENHA });
        textos.push(c.texto);
        textos.push((await A.api('status', { uf: 'SC', ambiente: 'testes' })).texto);
        textos.push((await autorizar(A, 'SC', 1)).texto);
        textos.push((await consultar(A, 'SC', chaveDe('SC', 1), { xml: nfeXml('SC', 1) })).texto);
        textos.push((await autorizar(A, 'SC', 2, { xml: nfeXml('SC', 2, { semEmit: true }) })).texto);
        const dg = await postar(A.porta, 'nfse/diagnostico', { limite: 500 });
        textos.push(dg.texto);
        textos.push(JSON.stringify(A.srv.diag.ultimos(500)));
        const arquivos = fs.readdirSync(process.env.SCTECH_LOG_DIR).map(n => fs.readFileSync(path.join(process.env.SCTECH_LOG_DIR, n), 'utf8'));
        textos.push(arquivos.join('\n'));
        textos.slice(1).forEach(t => assert.ok(!t.includes(SENHA), 'a senha vazou'));
        assert.ok(!c.texto.includes(SENHA));
        const tipos = A.srv.diag.ultimos(500).map(e => e.tipo);
        ['nfe_status', 'nfe_assinada', 'nfe_resultado', 'nfe_consulta', 'http_pedido', 'http_resposta'].forEach(t => assert.ok(tipos.includes(t), t));
        const res = A.srv.diag.ultimos(500).filter(e => e.tipo === 'nfe_resultado');
        assert.strictEqual(res[0].resultado, 'autorizada');
        assert.strictEqual(res[0].cStat, '100');
    } finally { await A.fechar(); }
});

// ---------- assinatura generalizada ----------
test('xmldsig: assinarNfe/assinar sobre NFe e infNFe; adulterar o XML invalida a assinatura', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const a = (await autorizar(A, 'SC', 1)).json.xml_assinado;
        assert.strictEqual(xmldsig.verificar(a).ok, true);
        assert.strictEqual(xmldsig.verificar(a.replace('<vNF>100.00</vNF>', '<vNF>999.00</vNF>')).ok, false);
        assert.throws(() => xmldsig.assinar(a, { chavePem: 'x', certDerB64: 'x', raizNome: 'NFe', infNome: 'infNFe' }), /ja esta assinado/);
        assert.throws(() => xmldsig.assinarNfe('<DPS><infDPS Id="a"/></DPS>', { chavePem: 'x', certDerB64: 'x' }), /raiz precisa ser <NFe>/);
    } finally { await A.fechar(); }
});

// ---------- contingencia SVC (tpEmis 6 = SVC-AN, 7 = SVC-RS) ----------
const DH_CONT = '2026-12-17T09:30:00-03:00', X_JUST = 'SEFAZ do estado fora do ar desde as 09h';
const nfeSvc = (uf, n, tpEmis, o) => nfeXml(uf, n, Object.assign({ tpEmis, dhCont: DH_CONT, xJust: X_JUST }, o || {}));
const HOST_SVAN = 'https://hom.sefazvirtual.fazenda.gov.br/NFeAutorizacao4/NFeAutorizacao4.asmx';
const HOST_SVRS = 'https://nfe-homologacao.svrs.rs.gov.br/ws/NfeAutorizacao/NFeAutorizacao4.asmx';

test('tabela SVC: contingencia(uf), url com tpEmis (SVAN/SVRS), sem inutilizacao e so o SVC da propria UF; 3 argumentos nao mudam', () => {
    ['AM', 'BA', 'GO', 'MA', 'MS', 'MT', 'PE', 'PR'].forEach(uf => assert.strictEqual(NfeWs.contingencia(uf), 'SVC-RS', uf));
    const ufs = Object.keys(NfeWs.CUF);
    assert.strictEqual(ufs.filter(u => NfeWs.contingencia(u) === 'SVC-AN').length, 19);
    assert.strictEqual(NfeWs.contingencia('XX'), null);
    assert.strictEqual(NfeWs.url('SC', 'autorizacao', 'testes', { tpEmis: 6 }), HOST_SVAN);
    assert.strictEqual(NfeWs.url('PR', 'autorizacao', 'testes', { tpEmis: 7 }), HOST_SVRS);
    assert.strictEqual(NfeWs.url('MA', 'consulta', 'testes', { tpEmis: 7 }), NfeWs.url('SC', 'consulta', 'testes'));
    assert.strictEqual(NfeWs.url('SC', 'status', 'testes', { tpEmis: 1 }), NfeWs.url('SC', 'status', 'testes'));
    assert.strictEqual(NfeWs.url('PR', 'status', 'testes', {}), 'https://homologacao.nfe.sefa.pr.gov.br/nfe/NFeStatusServico4');
    assert.throws(() => NfeWs.url('SC', 'inutilizacao', 'testes', { tpEmis: 6 }), /inutiliza/);
    assert.throws(() => NfeWs.url('SC', 'autorizacao', 'testes', { tpEmis: 7 }), /SVC-AN/);
    assert.throws(() => NfeWs.url('PR', 'autorizacao', 'testes', { tpEmis: 6 }), /SVC-RS/);
    assert.throws(() => NfeWs.url('SC', 'autorizacao', 'testes', { tpEmis: 5 }));
});
test('autorizar SVC: SC com tpEmis 6 vai ao host do SVAN; PR com tpEmis 7 ao do SVRS; a SEFAZ falsa recebe o XML assinado', async () => {
    const A = await subir();
    try {
        await A.certificado();
        let r = await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: nfeSvc('SC', 21, 6) });
        assert.strictEqual(r.status, 200, r.texto);
        assert.strictEqual(r.json.resultado, 'autorizada', r.texto);
        assert.strictEqual(r.json.chave[34], '6');
        assert.deepStrictEqual(A.vistas, [HOST_SVAN]);
        assert.strictEqual(A.F.ultimaAutorizacao.verificacao.ok, true);
        assert.match(A.F.ultimaAutorizacao.nfe, /<tpEmis>6<\/tpEmis>.*<dhCont>2026-12-17T09:30:00-03:00<\/dhCont><xJust>/);
        r = await A.api('autorizar', { uf: 'PR', ambiente: 'testes', xml: nfeSvc('PR', 22, 7) });
        assert.strictEqual(r.json.resultado, 'autorizada', r.texto);
        assert.deepStrictEqual(A.vistas, [HOST_SVAN, HOST_SVRS]);
        assert.strictEqual(A.F.autorizacoes, 2);
        // tpEmis 1 continua no autorizador normal
        r = await autorizar(A, 'SC', 23);
        assert.strictEqual(r.json.resultado, 'autorizada');
        assert.strictEqual(A.vistas[2], NfeWs.url('SC', 'autorizacao', 'testes'));
    } finally { await A.fechar(); }
});
test('autorizar SVC: tpEmis que nao e o SVC da UF, sem dhCont/xJust, chave que nao confere ou tpEmis nao suportado -> 400 e nada sai', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const ruim = async (uf, xml, re) => {
            const r = await A.api('autorizar', { uf, ambiente: 'testes', xml });
            assert.strictEqual(r.status, 400, r.texto);
            assert.strictEqual(r.json.ok, false);
            assert.strictEqual(r.json.erro, 'xml_invalido', r.texto);
            assert.match(r.json.mensagem, re, r.texto);
        };
        await ruim('SC', nfeSvc('SC', 31, 7), /^Este estado usa a contingência SVC-AN\.$/);
        await ruim('PR', nfeSvc('PR', 32, 6), /^Este estado usa a contingência SVC-RS\.$/);
        await ruim('SC', nfeXml('SC', 33, { tpEmis: 6, xJust: X_JUST }), /dhCont/);
        await ruim('SC', nfeXml('SC', 34, { tpEmis: 6, dhCont: DH_CONT }), /xJust/);
        await ruim('SC', nfeSvc('SC', 35, 2), /tpEmis|tipo de emissão/i);
        await ruim('SC', nfeSvc('SC', 36, 6, { chave: chaveDe('SC', 36, 1) }), /chave/i);
        assert.deepStrictEqual(A.vistas, []);
        assert.strictEqual(A.F.registros.length, 0);
        assert.strictEqual(A.F.autorizacoes, 0);
    } finally { await A.fechar(); }
});
test('status SVC: svc:true consulta o SVC da UF e devolve o tipo; sem svc nada muda', async () => {
    const A = await subir();
    try {
        await A.certificado();
        let r = await A.api('status', { uf: 'SC', ambiente: 'testes', svc: true });
        assert.deepStrictEqual(r.json, { ok: true, cStat: '107', xMotivo: 'Servico em Operacao', tipo: 'SVC-AN' });
        r = await A.api('status', { uf: 'PR', ambiente: 'testes', svc: true });
        assert.strictEqual(r.json.tipo, 'SVC-RS');
        r = await A.api('status', { uf: 'SC', ambiente: 'testes' });
        assert.deepStrictEqual(r.json, { ok: true, cStat: '107', xMotivo: 'Servico em Operacao' });
        assert.deepStrictEqual(A.vistas, [NfeWs.url('SC', 'status', 'testes', { tpEmis: 6 }), NfeWs.url('PR', 'status', 'testes', { tpEmis: 7 }), NfeWs.url('SC', 'status', 'testes')]);
        A.F.cStatStatus = '108';
        r = await A.api('status', { uf: 'SC', ambiente: 'testes', svc: true });
        assert.strictEqual(r.json.ok, false);
        assert.strictEqual(r.json.tipo, 'SVC-AN');
    } finally { await A.fechar(); }
});
test('consultar SVC: so vai ao SVC com svc:true E chave de tpEmis 6/7; senao, autorizador normal', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const svc = NfeWs.url('SC', 'consulta', 'testes', { tpEmis: 6 }), normal = NfeWs.url('SC', 'consulta', 'testes');
        await consultar(A, 'SC', chaveDe('SC', 41, 6), { svc: true });
        await consultar(A, 'SC', chaveDe('SC', 42, 6));                    // modo desligado: normal
        await consultar(A, 'SC', chaveDe('SC', 43, 1), { svc: true });     // chave normal: normal
        await consultar(A, 'SC', chaveDe('SC', 44, 7), { svc: true });     // 7 nao e o SVC de SC: normal
        await consultar(A, 'PR', chaveDe('PR', 45, 7), { svc: true });
        assert.deepStrictEqual(A.vistas, [svc, normal, normal, normal, NfeWs.url('PR', 'consulta', 'testes', { tpEmis: 7 })]);
        assert.notStrictEqual(svc, normal);
    } finally { await A.fechar(); }
});

// ---------- CNPJ alfanumerico: XML x certificado pelo CnpjCore ----------
const { gerarPfxAlfa } = require('./pfx-alfa-ajuda.js');
const CNPJ_ALFA = '12ABC34501DE35';
const chaveAlfa = n => NfeWs.codigoUf('SC') + '2612' + CNPJ_ALFA + '55' + '001' + String(n).padStart(9, '0') + '1' + '12345678' + '0';
async function certAlfa(A, opcoes) {
    const pfx = gerarPfxAlfa(Object.assign({ senha: SENHA }, opcoes));
    const r = await postar(A.porta, 'nfse/certificado', { pfxB64: pfx.toString('base64'), senha: SENHA });
    assert.strictEqual(r.json.ok, true, r.texto);
    return r.json;
}
test('autorizar: emitente com letras x certificado com letras -> passa a conferencia do CNPJ e chega a SEFAZ', async () => {
    const A = await subir();
    try {
        const c = await certAlfa(A, { cnpj: CNPJ_ALFA });
        assert.strictEqual(c.cnpj, CNPJ_ALFA);
        const r = await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: nfeXml('SC', 1, { cnpj: CNPJ_ALFA, chave: chaveAlfa(1) }) });
        assert.strictEqual(r.status, 200, r.texto);
        assert.notStrictEqual(r.json.erro, 'cnpj_diferente');
        assert.strictEqual(A.F.autorizacoes, 1);
    } finally { await A.fechar(); }
});
test('autorizar: CNPJ com letras no XML x certificado so numerico -> cnpj_diferente com a mensagem de sempre, nada sai', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const r = await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: nfeXml('SC', 1, { cnpj: CNPJ_ALFA, chave: chaveAlfa(1) }) });
        assert.strictEqual(r.status, 400, r.texto);
        assert.strictEqual(r.json.erro, 'cnpj_diferente');
        assert.strictEqual(r.json.mensagem, 'O CNPJ do certificado digital (' + CNPJ + ') é diferente do CNPJ do emitente da NF-e (' + CNPJ_ALFA + '). A SEFAZ exige o certificado do emitente.');
        assert.strictEqual(A.F.autorizacoes, 0);
    } finally { await A.fechar(); }
});
test('autorizar: CNPJ do XML em minuscula ou com mascara nao e barrado pela conferencia do CNPJ (o XSD e que decide)', async () => {
    const A = await subir();
    try {
        await certAlfa(A, { cnpj: CNPJ_ALFA });
        for (const forma of ['12abc34501de35', '12.ABC.345/01DE-35']) {
            const r = await A.api('autorizar', { uf: 'SC', ambiente: 'testes', xml: nfeXml('SC', 1, { cnpj: forma, chave: chaveAlfa(1) }) });
            assert.notStrictEqual(r.json.erro, 'cnpj_diferente', forma);
            assert.strictEqual(r.json.erro, 'xml_invalido', forma + ' ' + r.texto);   // so o XSD oficial recusa a forma
        }
        assert.strictEqual(A.F.autorizacoes, 0);
    } finally { await A.fechar(); }
});
test('autorizar: certificado sem CNPJ nao compara (nao bloqueia)', async () => {
    const A = await subir();
    try {
        const c = await certAlfa(A, { semSan: true });
        assert.ok(!c.cnpj, 'certificado de teste sem CNPJ');
        const r = await autorizar(A, 'SC', 1);
        assert.strictEqual(r.status, 200, r.texto);
        assert.notStrictEqual(r.json.erro, 'cnpj_diferente');
    } finally { await A.fechar(); }
});

test('consultar: chave com letras so passa com o DV certo (sem rede); chave so de numeros segue como sempre', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const CnpjCore = require('../js/cnpj-core.js');
        const base43 = chaveAlfa(1).slice(0, 43);
        const certo = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => base43 + d).find(c => CnpjCore.chaveValida(c));
        const errado = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => base43 + d).find(c => !CnpjCore.chaveValida(c));
        assert.ok(certo && errado);
        const antes = A.vistas.length;
        let r = await consultar(A, 'SC', errado);
        assert.strictEqual(r.status, 400, r.texto);
        assert.strictEqual(r.json.erro, 'chave');
        assert.strictEqual(A.vistas.length, antes);   // nada saiu
        r = await consultar(A, 'SC', certo);
        assert.strictEqual(r.status, 200, r.texto);   // DV certo: segue (a SEFAZ e a falsa do teste)
        // so numeros: nao se confere o DV aqui (como sempre)
        r = await consultar(A, 'SC', chaveDe('SC', 1).slice(0, 43) + '0');
        assert.notStrictEqual(r.json.erro, 'chave', r.texto);
    } finally { await A.fechar(); }
});
