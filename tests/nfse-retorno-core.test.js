'use strict';
const test = require('node:test');
const assert = require('node:assert');
const R = require('../js/nfse-retorno-core.js');
const F = require('../js/fiscal-core.js');

const CHAVE = '41069022' + '2' + '12345678000195' + '0'.repeat(26);   // 8+1+14+26 = 49 -> completa abaixo
const CH = (CHAVE + '7').slice(0, 50);
const ID_DPS = 'DPS' + '4106902' + '2' + '12345678000195' + '00001' + '000000000000042';

// NFS-e nacional de exemplo, montada a partir da ordem do XSD (infNFSe: xLocEmi.. nNFSe.. dhProc.. emit, valores, DPS)
function nfse(o) {
    o = o || {};
    const amb = o.tpAmb || '2';
    return '<?xml version="1.0" encoding="UTF-8"?><NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS' + CH + '">'
        + '<xLocEmi>Curitiba</xLocEmi><xLocPrestacao>Campinas</xLocPrestacao><nNFSe>' + (o.numero || '123') + '</nNFSe><xLocIncid>Campinas</xLocIncid>'
        + '<xTribNac>Instalação de cortinas</xTribNac><verAplic>1.0</verAplic><ambGer>2</ambGer><tpEmis>1</tpEmis><procEmi>1</procEmi><cStat>100</cStat>'
        + '<dhProc>2026-12-01T10:00:05-03:00</dhProc><nDFSe>9001</nDFSe>'
        + '<emit><CNPJ>12345678000195</CNPJ><IM>123456</IM><xNome>CORTINAS EXEMPLO LTDA</xNome><enderNac><xLgr>Rua das Flores</xLgr><nro>100</nro><xBairro>Centro</xBairro><cMun>4106902</cMun><UF>PR</UF><CEP>80020310</CEP></enderNac><fone>4133334444</fone><email>contato@exemplo.com</email></emit>'
        + '<valores><vBC>3450.00</vBC><pAliqAplic>2.50</pAliqAplic><vISSQN>86.25</vISSQN><vTotalRet>0.00</vTotalRet><vLiq>' + (o.vLiq || '3450.00') + '</vLiq></valores>'
        + (o.ibs ? '<IBSCBS><totCIBS><vTotNF>3450.00</vTotNF><gIBS><vIBSTot>3.45</vIBSTot></gIBS><gCBS><vCBS>31.05</vCBS></gCBS></totCIBS></IBSCBS>' : '')
        + '<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="' + (o.ibs ? '1.02' : '1.01') + '"><infDPS Id="' + ID_DPS + '"><tpAmb>' + amb + '</tpAmb><dhEmi>2026-12-01T09:58:00-03:00</dhEmi><verAplic>SCTech-1.0</verAplic><serie>1</serie><nDPS>42</nDPS><dCompet>2026-12-01</dCompet><tpEmit>1</tpEmit><cLocEmi>4106902</cLocEmi>'
        + (o.ibs ? '<finNFSe>0</finNFSe><indDest>0</indDest>' : '') + '<prest><CNPJ>12345678000195</CNPJ><IM>123456</IM><regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib></prest>'
        + '<toma><CPF>12345678909</CPF><xNome>Maria da Silva &amp; Cia &lt;x&gt;</xNome><end><endNac><cMun>3509502</cMun><CEP>13000000</CEP></endNac><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro></end><email>maria@x.com</email></toma>'
        + '<serv><locPrest><cLocPrestacao>3509502</cLocPrestacao></locPrest><cServ><cTribNac>140101</cTribNac><xDescServ>Cortina Sala — 3,20 m × 2,60 m — R$ 1.500,00\nCortina Quarto — R$ 1.200,00\nPedido #26401 &lt;script&gt;</xDescServ></cServ></serv>'
        + '<valores><vServPrest><vServ>3450.00</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN><pAliq>2.50</pAliq></tribMun><totTrib><pTotTribSN>6.00</pTotTribSN></totTrib></trib></valores>'
        + (o.ibs ? '<IBSCBS><cIndOp>020201</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS>' : '')
        + '</infDPS><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo/></Signature></DPS></infNFSe></NFSe>';
}

test('FiscalCore.lerXmlNota: numero, chave, data, valor, emitente, tomador e extras da NFS-e nacional', () => {
    const r = F.lerXmlNota(nfse());
    assert.strictEqual(r.ok, true);
    const n = r.nota;
    assert.deepStrictEqual([n.tipo, n.numero, n.serie, n.chave, n.data_emissao], ['nfse', '123', '1', CH, '2026-12-01']);
    assert.deepStrictEqual([n.valor, n.valor_servico, n.emitente_doc, n.emitente_nome, n.tomador_doc, n.id_dps, n.ambiente], [3450, 3450, '12345678000195', 'CORTINAS EXEMPLO LTDA', '12345678909', ID_DPS, 'testes']);
    assert.strictEqual(n.tomador_nome, 'Maria da Silva & Cia <x>');
    // com retencao o valor da nota (vLiq) e menor, mas o valor do servico e o do pedido
    const q = F.lerXmlNota(nfse({ vLiq: '3400.00' })).nota;
    assert.deepStrictEqual([q.valor, q.valor_servico], [3400, 3450]);
    assert.strictEqual(F.lerXmlNota(nfse({ tpAmb: '1' })).nota.ambiente, 'producao');
});

test('FiscalCore.lerNfseNacional: grupos do prestador, tomador, servico e valores (valores da NFS-e, nao os da DPS)', () => {
    const d = F.lerNfseNacional(nfse());
    assert.deepStrictEqual([d.numero, d.chave, d.dh_proc, d.ambiente, d.id_dps, d.serie, d.n_dps, d.competencia], ['123', CH, '2026-12-01T10:00:05-03:00', 'testes', ID_DPS, '1', '42', '2026-12-01']);
    assert.deepStrictEqual([d.emit.nome, d.emit.doc, d.emit.im, d.emit.end.rua, d.emit.end.cep, d.emit.end.uf, d.emit.email], ['CORTINAS EXEMPLO LTDA', '12345678000195', '123456', 'Rua das Flores', '80020310', 'PR', 'contato@exemplo.com']);
    assert.deepStrictEqual([d.toma.doc, d.toma.end.rua, d.toma.end.cidade_cod, d.toma.end.cep], ['12345678909', 'Rua A', '3509502', '13000000']);
    assert.deepStrictEqual([d.valores.v_serv, d.valores.v_bc, d.valores.aliq, d.valores.v_iss, d.valores.v_liq], ['3450.00', '3450.00', '2.50', '86.25', '3450.00']);
    assert.deepStrictEqual([d.trib.trib_issqn, d.trib.tp_ret, d.trib.p_tot_trib_sn, d.regime_sn, d.servico.c_trib_nac], ['1', '1', '6.00', '3', '140101']);
    assert.match(d.servico.descricao, /^Cortina Sala/);
    assert.strictEqual(F.lerNfseNacional('<x/>'), null);
    assert.strictEqual(F.lerNfseNacional('lixo'), null);
});

test('NFS-e sem os grupos opcionais (como a Receita falsa devolve): nao quebra e cai no que existe', () => {
    const minimo = '<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe Id="NFS' + CH + '"><nNFSe>5</nNFSe><DPS><infDPS Id="' + ID_DPS + '"><tpAmb>2</tpAmb><serie>1</serie><nDPS>42</nDPS><prest><CNPJ>12345678000195</CNPJ></prest><valores><vServPrest><vServ>10.00</vServ></vServPrest></valores></infDPS></DPS></infNFSe></NFSe>';
    const d = F.lerNfseNacional(minimo);
    assert.deepStrictEqual([d.numero, d.emit.doc, d.emit.nome, d.valores.v_serv, d.valores.v_liq], ['5', '12345678000195', '', '10.00', '']);
    const html = R.danfseHtml(minimo, { razao_social: 'MINHA EMPRESA' });
    assert.match(html, /MINHA EMPRESA/);
    assert.match(html, /R\$ 10,00/);
});

test('DANFSe: numero, chave, data, prestador, tomador, discriminacao, valores, tributos e consulta de autenticidade', () => {
    const html = R.danfseHtml(nfse(), { razao_social: 'OUTRA', cnpj: '99.999.999/0001-99', logo_base64: '' });
    for (const trecho of ['DANFSe v1.0', 'Número da NFS-e', '<strong>123</strong>', CH, '01/12/2026 10:00:05', 'CORTINAS EXEMPLO LTDA', '12.345.678/0001-95', 'Rua das Flores',
        '123.456.789-09', 'Maria da Silva &amp; Cia &lt;x&gt;', 'Rua A, 10', 'CEP 13000-000', '140101 — Instalação de cortinas', 'Cortina Sala — 3,20 m × 2,60 m — R$ 1.500,00',
        'R$ 3.450,00', 'R$ 86,25', '2,5%', 'Operação tributável', 'Não retido', 'ME/EPP (Simples Nacional)', 'Simples Nacional: 6%', 'Consulte a autenticidade',
        'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&amp;chave=' + CH]) {
        assert.ok(html.includes(trecho), 'faltou: ' + trecho);
    }
    assert.ok(!html.includes('OUTRA'), 'o prestador vem do XML, nao da configuracao atual');
    assert.ok(!html.includes('<script>'), 'texto da nota nunca vira HTML');
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(html.includes('<svg'), 'QR Code em SVG');
});

test('DANFSe: tarja "NFS-E SEM VALIDADE JURÍDICA" so em Testes (tpAmb=2)', () => {
    assert.ok(R.danfseHtml(nfse({ tpAmb: '2' })).includes('NFS-E SEM VALIDADE JURÍDICA'));
    assert.ok(!R.danfseHtml(nfse({ tpAmb: '1' })).includes('SEM VALIDADE'));
    assert.strictEqual(R.danfseHtml('<x/>'), '');
});

test('DANFSe: logo so aceita imagem em data URL (nada de javascript:/http)', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    assert.ok(R.danfseHtml(nfse(), { logo_base64: png }).includes('<img src="' + png + '"'));
    assert.ok(!R.danfseHtml(nfse(), { logo_base64: 'javascript:alert(1)' }).includes('<img'));
    assert.ok(!R.danfseHtml(nfse(), { logo_base64: 'http://x/y.png' }).includes('<img'));
});

test('qrCodeHtml devolve um <svg> para a URL de consulta (qrcode-generator vendorizado); urlConsulta monta a URL da NT 008', () => {
    const url = R.urlConsulta(CH);
    assert.strictEqual(url, 'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=' + CH);
    const h = R.qrCodeHtml(url);
    assert.match(h, /<svg [^>]*viewBox=/);
    assert.match(h, /<path d="M/);
    assert.ok(!/<script|onerror|onload/i.test(h));
    // determinístico
    assert.strictEqual(R.qrCodeHtml(url), h);
});

test('registroDaTentativa: registro de sc_nf com XML, numero, chave, valor do servico e historico de tentativas', () => {
    const t = { id: ID_DPS, numero: 42, serie: '1', ambiente: 'testes', status: 'autorizada', xml_nfse: nfse(), numero_nfse: '123', chave: CH, tomador_doc: '12345678909',
        historico: [{ em: '2026-12-01T12:00:00.000Z', status: 'rejeitada' }, { em: '2026-12-01T12:05:00.000Z', status: 'autorizada' }] };
    const r = R.registroDaTentativa({ id: 26401, clienteId: 1 }, t, Date.UTC(2026, 11, 1, 13, 0, 0));
    assert.deepStrictEqual([r.tipo, r.origem, r.pedido_id, r.cliente_id, r.ambiente, r.id_dps, r.serie, r.numero_dps, r.status], ['nfse', 'sctech_nfse', 26401, 1, 'testes', ID_DPS, '1', 42, 'autorizada']);
    assert.deepStrictEqual([r.numero, r.chave, r.data_emissao, r.valor, r.tomador_doc, r.emitente_doc, r.xml_nome], ['123', CH, '2026-12-01', 3450, '12345678909', '12345678000195', 'nfse-123.xml']);
    assert.strictEqual(r.xml, nfse());
    assert.deepStrictEqual(r.tentativas.map(x => x.resultado), ['rejeitada', 'autorizada']);
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(R.ehNfseDoSistema(r), true);
    assert.strictEqual(R.ehNfseDoSistema({ tipo: 'nfse' }), false);
    // sem XML: cai nos dados da tentativa
    const s = R.registroDaTentativa({ id: 1 }, { id: ID_DPS, numero: 42, serie: '1', ambiente: 'producao', numero_nfse: '9', chave: CH, v_serv: '10.00', historico: [] }, Date.UTC(2026, 11, 1, 13, 0, 0));
    assert.deepStrictEqual([s.numero, s.valor, s.xml, s.data_emissao], ['9', 10, '', '2026-12-01']);
});

test('CNPJ alfanumerico: emit.doc da NFS-e e preservado e sai mascarado na impressao', () => {
    const xml = nfse().replace('<emit><CNPJ>12345678000195</CNPJ>', '<emit><CNPJ>12abc34501de35</CNPJ>');
    const d = F.lerNfseNacional(xml);
    assert.strictEqual(d.emit.doc, '12ABC34501DE35');
    assert.ok(R.danfseHtml(xml, { razao_social: 'X' }).includes('12.ABC.345/01DE-35'));
});

const xmlComIbs = nfse({ ibs: true });
test('lerNfseNacional: lê CST/cClassTrib/cIndOp da DPS e os totais do IBS/CBS calculados pela Sefin', () => {
    assert.deepStrictEqual(F.lerNfseNacional(xmlComIbs).ibscbs, { cst: '000', c_class_trib: '000001', c_ind_op: '020201', v_ibs: '3.45', v_cbs: '31.05', v_tot_nf: '3450.00' });
});
test('lerNfseNacional: nota sem IBS/CBS devolve tudo vazio', () => {
    assert.deepStrictEqual(F.lerNfseNacional(nfse()).ibscbs, { cst: '', c_class_trib: '', c_ind_op: '', v_ibs: '', v_cbs: '', v_tot_nf: '' });
});
test('danfseHtml: com IBS/CBS mostra a seção e os valores', () => {
    const h = R.danfseHtml(xmlComIbs, {}, {});
    assert.ok(h.includes('IBS / CBS'));
    assert.ok(h.includes('CST do IBS/CBS:</span> <strong>000</strong>'));
    assert.ok(h.includes('Valor do IBS:</span> <strong>R$ 3,45</strong>'));
    assert.ok(h.includes('Valor da CBS:</span> <strong>R$ 31,05</strong>'));
    assert.ok(h.includes('Valor total da NFS-e:</span> <strong>R$ 3.450,00</strong>'));
    assert.ok(h.indexOf('IBS / CBS') > h.indexOf('Valores e tributação') && h.indexOf('IBS / CBS') < h.indexOf('Consulte a autenticidade'));
});
test('danfseHtml: sem IBS/CBS não mostra a seção', () => assert.ok(!R.danfseHtml(nfse(), {}, {}).includes('IBS / CBS')));
test('danfseHtml: valores do IBS/CBS lidos do XML são escapados', () => {
    const h = R.danfseHtml(xmlComIbs.replace('<CST>000</CST>', '<CST>&lt;img src=x&gt;</CST>'), {}, {});
    assert.ok(!h.includes('<img src=x>') && h.includes('&lt;img src=x&gt;'));
});

test('danfseHtml: situação cancelada/substituída aparece em destaque; sem situação não aparece nada', () => {
    const base = R.danfseHtml(nfse(), {}, {});
    assert.ok(!base.includes('danfse-situacao'));
    const c = R.danfseHtml(nfse(), {}, { situacao: { tipo: 'cancelada', dh: '2026-12-02T10:00:00-03:00' } });
    assert.ok(c.includes('class="danfse-situacao"') && c.includes('NFS-e CANCELADA') && c.includes('Cancelada em 02/12/2026 10:00:00'));
    const s = R.danfseHtml(nfse(), {}, { situacao: { tipo: 'substituida', numero_nova: '7' } });
    assert.ok(s.includes('NFS-e SUBSTITUÍDA') && s.includes('Substituída pela NFS-e nº 7'));
});
test('lerNfseNacional lê infDPS/subst; DANFSe da nota substituta mostra "Substitui a NFS-e"; registroDaTentativa de nota cancelada nasce cancelada', () => {
    const xml = nfse().replace('<prest>', '<subst><chSubstda>' + CH + '</chSubstda><cMotivo>05</cMotivo><xMotivo>Rejeitada pelo tomador</xMotivo></subst><prest>');
    assert.deepStrictEqual(F.lerNfseNacional(xml).subst, { chave: CH, c_motivo: '05', x_motivo: 'Rejeitada pelo tomador' });
    assert.deepStrictEqual(F.lerNfseNacional(nfse()).subst, { chave: '', c_motivo: '', x_motivo: '' });
    const h = R.danfseHtml(xml, {}, {});
    assert.ok(h.includes('Substitui a NFS-e') && h.includes(CH));
    const t = { id: ID_DPS, numero: 42, serie: '1', ambiente: 'testes', status: 'autorizada', xml_nfse: nfse(), numero_nfse: '123', chave: CH, historico: [],
        cancelamento: { status: 'cancelada', dh: '2026-12-02T10:00:00-03:00', xMotivo: 'Valor errado', cMotivo: '1' } };
    const reg = R.registroDaTentativa({ id: 26401 }, t, Date.now());
    assert.deepStrictEqual([reg.status, reg.cancelada_em, reg.cancelamento_justificativa, reg.cancelamento_motivo], ['cancelada', '2026-12-02T10:00:00-03:00', 'Valor errado', '1']);
    const sub = R.registroDaTentativa({ id: 26401 }, Object.assign({}, t, { cancelamento: { status: 'substituida', substituida_por: '9'.repeat(50) } }), Date.now());
    assert.deepStrictEqual([sub.status, sub.substituida_por], ['cancelada', '9'.repeat(50)]);
});
