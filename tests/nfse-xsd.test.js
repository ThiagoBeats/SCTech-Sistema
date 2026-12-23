'use strict';
// XSD oficial da NFS-e 1.02 (vendorizado em servidor/schemas/nfse/1.02) e o validador dps102/nfse102. Tudo offline.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { validar } = require('../servidor/nfe-xsd');

const DIR = path.join(__dirname, '..', 'servidor', 'schemas', 'nfse', '1.02');
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const SHA = {
    'CNC_v1.00.xsd': 'eec2bfbf7b00e1b098f72d097a2d7a1bb103340ccd760bdfea1d539a5f7b6826',
    'DPS_v1.02.xsd': '9a63a03fc220eb1859075354fd32e7acd96c0903ee905c5dd0ca928074c25a07',
    'NFSe_v1.02.xsd': 'c0ff9343af22ba9672882eddffa1f0c8a5718da6aa00e644dfbb436088898d90',
    'evento_v1.02.xsd': '72152f2610bc515d3b7a7ea51def03b2786c09c3c8d57487e7c62493e5de9e38',
    'pedRegEvento_v1.02.xsd': '4577cd8b7ecfa97cf7feb48b34be9c03c67732895768528cc7d7833f37357a03',
    'tiposCnc_v1.02.xsd': '9c71b0764f40c4e0265ce4175e31b8f1654880fbd2f5739fc7c2b44981b709f8',
    'tiposComplexos_v1.02.xsd': 'e54883863f2add2dd7e14586cfc56519e2a79422e0d8bca113e962b921effe77',
    'tiposEventos_v1.02.xsd': '4e9ddebf9b88fc1841bda6658d8fce74a86041609372eb73b2add73bfc20faf0',
    'tiposSimples_v1.02.xsd': '62b3de90b9678a587b00da737866399157c11368e3a673686d6ea65f275b9a6a',
    'xmldsig-core-schema.xsd': '8c9792a056aedcadfc95bf16f2d7448a35da40df71533e20aea37d0329980c48',
};

// DPS 1.02 minima valida: MEI, tomador CPF com endereco nacional, servico 140101, R$ 100,00.
function dps({ versao = '1.02', semFin = false, ibs = '', cnpj = '12345678000195' } = {}) {
    return '<?xml version="1.0" encoding="UTF-8"?>'
        + '<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="' + versao + '">'
        + '<infDPS Id="DPS410690221234567800019500001000000000000001">'
        + '<tpAmb>2</tpAmb><dhEmi>2026-12-22T22:41:00-03:00</dhEmi><verAplic>SCTech-1.0</verAplic><serie>1</serie><nDPS>1</nDPS>'
        + '<dCompet>2026-12-22</dCompet><tpEmit>1</tpEmit>' + (semFin ? '' : '<finNFSe>0</finNFSe>') + '<cLocEmi>4106902</cLocEmi>'
        + '<prest><CNPJ>' + cnpj + '</CNPJ><regTrib><opSimpNac>2</opSimpNac><regEspTrib>0</regEspTrib></regTrib></prest>'
        + '<toma><CPF>12345678909</CPF><xNome>Maria</xNome><end><endNac><cMun>3509502</cMun><CEP>13000000</CEP></endNac>'
        + '<xLgr>A</xLgr><nro>1</nro><xBairro>C</xBairro></end></toma>'
        + '<indDest>0</indDest>'
        + '<serv><locPrest><cLocPrestacao>3509502</cLocPrestacao></locPrest><cServ><cTribNac>140101</cTribNac>'
        + '<xDescServ>Cortina</xDescServ></cServ></serv>'
        + '<valores><vServPrest><vServ>100.00</vServ></vServPrest><trib><tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>'
        + '<totTrib><indTotTrib>0</indTotTrib></totTrib></trib></valores>'
        + ibs
        + '</infDPS></DPS>';
}

test('XSD NFS-e 1.02: os 10 arquivos vendorizados são os oficiais (sha256 fixo, nunca editar)', () => {
    for (const [nome, sha] of Object.entries(SHA)) assert.strictEqual(sha256(fs.readFileSync(path.join(DIR, nome))), sha, nome);
    assert.strictEqual(fs.readdirSync(DIR).filter(f => f.endsWith('.xsd')).length, 10);
});

test('dps102: DPS 1.02 mínima válida passa', async () => {
    const r = await validar(dps(), 'dps102');
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
});

test('dps102: IBSCBS com CST e cClassTrib passa', async () => {
    const r = await validar(dps({ ibs: '<IBSCBS><cIndOp>020201</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS>' }), 'dps102');
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
});

test('dps102: versao 1.01 é recusada', async () => {
    const r = await validar(dps({ versao: '1.01' }), 'dps102');
    assert.strictEqual(r.ok, false, 'versao 1.01 deveria falhar');
});

test('dps102: sem finNFSe é recusada', async () => {
    const r = await validar(dps({ semFin: true }), 'dps102');
    assert.strictEqual(r.ok, false, 'sem finNFSe deveria falhar');
    assert.ok(r.erros.length > 0);
});

test('dps102: CNPJ do prestador com letras passa (TSCNPJ aceita [0-9A-Z]{14})', async () => {
    const r = await validar(dps({ cnpj: '12ABC34501DE35' }), 'dps102');
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
});

test('nfse102: esquema carrega (NFS-e sem conteúdo é recusada, não erro de esquema)', async () => {
    const r = await validar('<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"/>', 'nfse102');
    assert.strictEqual(r.ok, false);
});

const C = require('../js/nfse-cancel-core.js');
const CH = '410690221' + '12345678000195' + '0000000000000000042612' + '00001';
test('pedRegEvento102: o pedido montado pelo núcleo passa no XSD oficial (sem assinatura: Signature é opcional)', async () => {
    const r = await validar(C.montarPedidoCancelamento({ chave: CH, cnpj: '12345678000195', ambiente: 'testes', cMotivo: '9', xMotivo: 'Preço & prazo <errados> ação', agora: new Date('2026-12-01T13:00:00Z') }).xml, 'pedRegEvento102');
    assert.deepStrictEqual(r.erros, []); assert.strictEqual(r.ok, true);
});
test('pedRegEvento102: Id com sufixo 001 (62 caracteres), cMotivo 3 e xMotivo curto são recusados', async () => {
    const xml = C.montarPedidoCancelamento({ chave: CH, cnpj: '12345678000195', ambiente: 'testes', cMotivo: '1', xMotivo: 'Valor do serviço digitado errado', agora: new Date('2026-12-01T13:00:00Z') }).xml;
    for (const ruim of [xml.replace('101101">', '101101001">'), xml.replace('<cMotivo>1<', '<cMotivo>3<'), xml.replace('Valor do serviço digitado errado', 'curto')]) assert.strictEqual((await validar(ruim, 'pedRegEvento102')).ok, false);
});
test('pedRegEvento102: chave e CNPJ com letras montam um pedido válido no XSD', async () => {
    const chA = '410690221' + '12ABC34501DE35' + '0000000000000000042612' + 'A1B2' + '3';
    const r = await validar(C.montarPedidoCancelamento({ chave: chA, cnpj: '12ABC34501DE35', ambiente: 'testes', cMotivo: '1', xMotivo: 'Valor do serviço digitado errado', agora: new Date('2026-12-01T13:00:00Z') }).xml, 'pedRegEvento102');
    assert.deepStrictEqual(r.erros, []); assert.strictEqual(r.ok, true);
});


test('dps102: DPS com grupo subst (entre cLocEmi e prest) passa no XSD; subst depois de prest falha', async () => {
    const { dpsDe, noXsdDps } = require('./nfse-xsd-ajuda.js');
    const xml = dpsDe(7, { substituicao: { chave: CH, cMotivo: '99', xMotivo: 'Valor & prazo corrigidos' } });
    assert.ok(xml.includes('<xMotivo>Valor &amp; prazo corrigidos</xMotivo></subst><prest>'));
    await noXsdDps(xml);
    const grupo = /<subst>.*?<\/subst>/.exec(xml)[0];
    const torto = xml.replace(grupo, '').replace('</prest>', '</prest>' + grupo);
    const r = await validar(torto, 'dps102');
    assert.strictEqual(r.ok, false);
});
