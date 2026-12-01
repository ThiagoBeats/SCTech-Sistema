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
    const longo = 'x'.repeat(25000);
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
