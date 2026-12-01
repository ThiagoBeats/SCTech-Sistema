'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { limparSegredos, limparTexto } = require('../js/diag-core.js');

const PEM = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7\nabcdef\n-----END PRIVATE KEY-----';
const ID = 'DPS' + '4106902' + '2' + '12345678000195' + '00001' + '000000000000042';
const CHAVE = '3'.repeat(50);

test('limparSegredos: remove senha, pfx e chave privada em objetos aninhados e listas', () => {
    const r = limparSegredos({
        ok: true, senha: 'teste123',
        certificado: { titular: 'EMPRESA', pfxB64: 'AAAA', pfx: 'BBBB', chavePem: PEM, certPem: 'CCCC', passphrase: 'x', chave_privada: 'y', privateKey: 'z', apiKey: 'k' },
        lista: [{ Senha: 'segredo', texto: 'ok' }, 'normal'],
    });
    const txt = JSON.stringify(r);
    ['teste123', 'AAAA', 'BBBB', 'CCCC', 'segredo', 'MIIEvQ'].forEach(s => assert.ok(!txt.includes(s), s));
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.certificado.titular, 'EMPRESA');
    assert.strictEqual(r.lista[0].texto, 'ok');
    assert.strictEqual(r.lista[1], 'normal');
    assert.strictEqual(r.senha, '[removido]');
});

test('limparSegredos: nao altera o original', () => {
    const o = { senha: 'a', x: { pfx: 'b' } };
    limparSegredos(o);
    assert.deepStrictEqual(o, { senha: 'a', x: { pfx: 'b' } });
});

test('limparSegredos: apaga blocos PEM de chave privada dentro de textos (inclusive sem o fim e criptografada)', () => {
    const t = limparSegredos('antes\n' + PEM + '\ndepois');
    assert.ok(!t.includes('PRIVATE KEY') && !t.includes('MIIEvQ'));
    assert.ok(t.startsWith('antes') && t.endsWith('depois'));
    const enc = limparSegredos('x -----BEGIN ENCRYPTED PRIVATE KEY-----\nQUJD\n-----END ENCRYPTED PRIVATE KEY----- y');
    assert.ok(!enc.includes('QUJD') && !enc.includes('PRIVATE KEY'));
    const semFim = limparSegredos('x -----BEGIN RSA PRIVATE KEY-----\nQUJDREVG');
    assert.ok(!semFim.includes('QUJDREVG'));
    // certificado publico (nao e segredo) continua
    assert.ok(limparSegredos('-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----').includes('BEGIN CERTIFICATE'));
});

test('limparSegredos: campos de JSON dentro de texto tambem sao mascarados', () => {
    const t = limparSegredos('{"pfxB64":"QUJDREVGRw==","senha":"teste123","idDps":"' + ID + '","ok":true}');
    assert.ok(!t.includes('QUJDREVGRw') && !t.includes('teste123'));
    assert.ok(t.includes(ID));
});

test('limparSegredos: idDps, chaveAcesso e chave de 50 digitos continuam', () => {
    const r = limparSegredos({ idDps: ID, chaveAcesso: CHAVE, chave: CHAVE, id_dps: ID });
    assert.deepStrictEqual(r, { idDps: ID, chaveAcesso: CHAVE, chave: CHAVE, id_dps: ID });
});

test('limparSegredos: dpsXmlGZipB64 e qualquer *GZipB64 viram so o tamanho', () => {
    const b64 = Buffer.alloc(300, 7).toString('base64');
    const r = limparSegredos({ dpsXmlGZipB64: b64, resposta: { nfseXmlGZipB64: b64 } });
    assert.strictEqual(r.dpsXmlGZipB64, '[gzip+base64: 300 bytes]');
    assert.strictEqual(r.resposta.nfseXmlGZipB64, '[gzip+base64: 300 bytes]');
    const t = limparSegredos('corpo={"dpsXmlGZipB64":"' + b64 + '"}');
    assert.ok(t.includes('[gzip+base64: 300 bytes]') && !t.includes(b64));
});

test('limparSegredos: corta textos longos (20 000 por padrao; limite configuravel; 0 = sem corte)', () => {
    const longo = 'abcd '.repeat(5000);
    const r = limparSegredos({ t: longo });
    assert.strictEqual(r.t.length, 20000 + '…[cortado: 5000 caracteres]'.length);
    assert.ok(r.t.endsWith('…[cortado: 5000 caracteres]'));
    assert.strictEqual(limparSegredos('abcdef', { limite: 3 }), 'abc…[cortado: 3 caracteres]');
    assert.strictEqual(limparSegredos(longo, { limite: 0 }).length, 25000);
    assert.strictEqual(limparTexto('curto'), 'curto');
});

test('limparSegredos: tipos especiais (Error, Date, Buffer, circular, nulos) sem estourar', () => {
    const c = { a: 1 }; c.eu = c;
    const e = new Error('falhou'); e.code = 'ECONNRESET';
    const r = limparSegredos({ e, d: new Date(Date.UTC(2026, 11, 1)), b: Buffer.from('abc'), c, n: null, u: undefined, num: 3, bol: false });
    assert.strictEqual(r.e.message, 'falhou');
    assert.strictEqual(r.e.code, 'ECONNRESET');
    assert.ok(r.e.stack.includes('falhou'));
    assert.strictEqual(r.d, '2026-12-01T00:00:00.000Z');
    assert.strictEqual(r.b, '[binário: 3 bytes]');
    assert.strictEqual(r.c.eu, '[circular]');
    assert.strictEqual(r.n, null);
    assert.strictEqual(r.num, 3);
    assert.strictEqual(r.bol, false);
});

// ---------- rodada 1 da revisao ----------
test('chaves sensiveis (positivo): password, pwd, pass, secret, segredo, token, p12, private_key, _pem, camelCase', () => {
    const o = { password: 'a1', Password: 'a2', pwd: 'a3', pass: 'a4', passwd: 'a5', secret: 'a6', clientSecret: 'a7', segredo: 'a8', token: 'a9', accessToken: 'b1',
        p12: 'b2', p12B64: 'b3', private_key: 'b4', privateKey: 'b5', pem: 'b6', cert_pem: 'b7', chavePem: 'b8', key: 'b9', api_key: 'c1', apiKey: 'c2', senhaCertificado: 'c3', passphrase: 'c4' };
    const r = limparSegredos(o);
    Object.keys(o).forEach(k => assert.strictEqual(r[k], '[removido]', k));
});

test('chaves sensiveis (negativo): keyboard, monkey, chaveAcesso, idDps, chave de 50 digitos, passo, tokenizer? so o que e seguro fica', () => {
    const r = limparSegredos({ keyboard: 'k', monkey: 'm', passo: 'p', chaveAcesso: CHAVE, idDps: ID, chave: CHAVE, tempo: 3, protocolo: 'TLS', tamanhoXml: 10, titular: 'X' });
    assert.deepStrictEqual(r, { keyboard: 'k', monkey: 'm', passo: 'p', chaveAcesso: CHAVE, idDps: ID, chave: CHAVE, tempo: 3, protocolo: 'TLS', tamanhoXml: 10, titular: 'X' });
});

test('texto: senha=, password:, pass=, pwd= em query string e formulario; chaves inofensivas continuam', () => {
    const t = limparSegredos('GET /x?senha=abc123&pfx=QUJD&ok=1 e password: hunter2, pass=zz9 pwd=yy8; token=tt7 usuario=maria');
    ['abc123', 'QUJD', 'hunter2', 'zz9', 'yy8', 'tt7'].forEach(s => assert.ok(!t.includes(s), s));
    assert.ok(t.includes('ok=1') && t.includes('usuario=maria'));
    assert.ok(t.includes('senha=[removido]') && t.includes('password: [removido]'));
    // texto comum com a palavra senha continua legivel
    assert.strictEqual(limparSegredos('Senha do certificado incorreta.'), 'Senha do certificado incorreta.');
    assert.strictEqual(limparSegredos('Certificado NÃO carregado: senha Senha incorreta'), 'Certificado NÃO carregado: senha Senha incorreta');
});

test('texto: JSON com aspas normais e ESCAPADAS (uma e duas vezes) para qualquer nome sensivel', () => {
    const j = '{"senha":"abc123","password":"p4ss","token":"tk1","ok":true}';
    const a = limparSegredos(j);
    ['abc123', 'p4ss', 'tk1'].forEach(s => assert.ok(!a.includes(s)));
    assert.ok(a.includes('"ok":true'));
    const esc1 = limparSegredos(JSON.stringify({ mensagem: j }));
    ['abc123', 'p4ss', 'tk1'].forEach(s => assert.ok(!esc1.includes(s), 'escapado 1x'));
    const esc2 = limparSegredos(JSON.stringify({ x: JSON.stringify({ mensagem: j }) }));
    ['abc123', 'p4ss', 'tk1'].forEach(s => assert.ok(!esc2.includes(s), 'escapado 2x'));
    // nao sensivel nao e tocado
    assert.ok(limparSegredos('{\\"nome\\":\\"Maria\\"}').includes('Maria'));
});

test('texto: usuario:senha@ em enderecos some; enderecos normais ficam', () => {
    const t = limparSegredos('falhou https://usuario:S3nh4@sefin.exemplo.gov.br/API e https://localhost:3210/x');
    assert.ok(!t.includes('S3nh4'));
    assert.ok(t.includes('https://usuario:[removido]@sefin.exemplo.gov.br/API') && t.includes('https://localhost:3210/x'));
});

test('blobs: base64 de 200+ caracteres some sob qualquer chave e no meio de texto; PKCS#12/DER (MII) some mesmo curto', () => {
    const pfx = Buffer.concat([Buffer.from([0x30, 0x82, 0x0b, 0xb8]), Buffer.alloc(3000, 9)]).toString('base64');
    const r = limparSegredos({ arquivo: pfx, bytes: pfx, nested: { x: ['antes ' + pfx + ' depois'] }, curto: 'QUJDREVG' });
    assert.ok(!JSON.stringify(r).includes(pfx.slice(0, 40)));
    assert.strictEqual(r.arquivo, '[base64: ' + pfx.length + ' caracteres]');
    assert.ok(r.nested.x[0].startsWith('antes [base64:') && r.nested.x[0].endsWith(' depois'));
    assert.strictEqual(r.curto, 'QUJDREVG');
    const der = Buffer.concat([Buffer.from([0x30, 0x82, 0x01, 0x00]), Buffer.alloc(100, 5)]).toString('base64');   // ~140 caracteres, comeca em MII
    assert.ok(der.startsWith('MII') && limparSegredos('x ' + der).includes('[base64:'));
    // 63 caracteres base64 qualquer e hash hex nao sao blob
    assert.strictEqual(limparSegredos('abc' + 'A'.repeat(60)), 'abc' + 'A'.repeat(60));
    const sha = 'f'.repeat(64);
    assert.strictEqual(limparSegredos('sha256 ' + sha), 'sha256 ' + sha);
});

test('blobs: XML da DPS/NFS-e (inclusive X509Certificate e SignatureValue longos) e a chave de 50 digitos continuam visiveis', () => {
    const cert = Buffer.alloc(1400, 7).toString('base64');
    const xml = '<?xml version="1.0"?><DPS><infDPS Id="' + ID + '"><x>1</x></infDPS><Signature><SignatureValue>' + cert + '</SignatureValue><X509Certificate>' + cert + '</X509Certificate></Signature></DPS>';
    assert.strictEqual(limparSegredos({ xml }, { limite: 0 }).xml, xml);
    assert.strictEqual(limparSegredos('chave ' + CHAVE + ' ok'), 'chave ' + CHAVE + ' ok');
    // mas o mesmo base64 solto (nao e texto de XML) some
    assert.ok(limparSegredos('valor=' + cert + ' fim').includes('[base64:'));
});

test('Error: preserva cause (limpa) e nao vaza segredo dela', () => {
    const e = new Error('externo', { cause: new Error('interno senha=abc123') });
    const r = limparSegredos({ e });
    assert.strictEqual(r.e.cause.message, 'interno senha=[removido]');
    assert.ok(!JSON.stringify(r).includes('abc123'));
});
