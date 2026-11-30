'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
globalThis.window = globalThis;
const forge = require('../js/vendor/forge.min.js');
const C = require('../js/certificado-core.js');

const bin = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'certificado', n)).toString('binary');

for (const arq of ['teste-3des.pfx', 'teste-aes.pfx']) {
    test('lerPfx abre ' + arq, () => {
        const r = C.lerPfx(forge, bin(arq), 'teste123');
        assert.strictEqual(r.ok, true);
        assert.strictEqual(r.titular, 'EMPRESA TESTE LTDA');
        assert.strictEqual(r.cnpj, '12345678000195');
        assert.strictEqual(r.validoAte, '2028-01-04');
        assert.match(r.validoDe, /^\d{4}-\d{2}-\d{2}$/);
    });
}

test('lerPfx: senha errada', () => {
    assert.deepStrictEqual(C.lerPfx(forge, bin('teste-aes.pfx'), 'errada'), { ok: false, erro: 'senha' });
    assert.deepStrictEqual(C.lerPfx(forge, bin('teste-3des.pfx'), ''), { ok: false, erro: 'senha' });
});

test('lerPfx: bytes quaisquer nao sao certificado', () => {
    assert.deepStrictEqual(C.lerPfx(forge, 'isto nao e um certificado', 'x'), { ok: false, erro: 'arquivo' });
    assert.deepStrictEqual(C.lerPfx(forge, '', 'x'), { ok: false, erro: 'arquivo' });
});

test('lerPfx: sem SAN pega o CNPJ do CN', () => {
    const r = C.lerPfx(forge, bin('outro-cnpj.pfx'), 'teste123');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.titular, 'OUTRA EMPRESA SA');
    assert.strictEqual(r.cnpj, '98765432000110');
});

test('situacao', () => {
    assert.strictEqual(C.situacao('2028-01-04', '2026-12-01').codigo, 'valido');
    assert.deepStrictEqual(C.situacao('2026-12-31', '2026-12-01'), { codigo: 'vence_logo', dias: 30 });
    assert.deepStrictEqual(C.situacao('2027-01-01', '2026-12-01'), { codigo: 'valido', dias: 31 });
    assert.deepStrictEqual(C.situacao('2026-12-01', '2026-12-01'), { codigo: 'vence_logo', dias: 0 });
    assert.deepStrictEqual(C.situacao('2028-01-04', '2028-02-01'), { codigo: 'vencido', dias: -28 });
});

test('cnpjConfere', () => {
    assert.strictEqual(C.cnpjConfere('12345678000195', '12.345.678/0001-95'), true);
    assert.strictEqual(C.cnpjConfere('12.345.678/0001-95', '12345678000195'), true);
    assert.strictEqual(C.cnpjConfere('12345678000195', '98765432000110'), false);
    assert.strictEqual(C.cnpjConfere('', '12345678000195'), null);
    assert.strictEqual(C.cnpjConfere('12345678000195', ''), null);
    assert.strictEqual(C.cnpjConfere(null, undefined), null);
});
