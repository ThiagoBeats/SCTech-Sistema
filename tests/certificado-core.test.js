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

// ---- CNPJ alfanumerico ----
const { gerarPfxAlfa } = require('./pfx-alfa-ajuda.js');
const lerAlfa = (cnpj, extra) => C.lerPfx(forge, gerarPfxAlfa(Object.assign({ cnpj, senha: 'senha-teste' }, extra || {})).toString('binary'), 'senha-teste');

test('lerPfx: certificado com CNPJ alfanumerico no SAN devolve o CNPJ com as letras', () => {
    const r = lerAlfa('12ABC34501DE35');
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.cnpj, '12ABC34501DE35');
});

test('lerPfx: SAN em minuscula ou com mascara vem normalizado; so numeros segue igual', () => {
    assert.strictEqual(lerAlfa('12abc34501de35').cnpj, '12ABC34501DE35');
    assert.strictEqual(lerAlfa('12.ABC.345/01DE-35').cnpj, '12ABC34501DE35');
    assert.strictEqual(lerAlfa('12345678000195').cnpj, '12345678000195');
    assert.strictEqual(lerAlfa('12.345.678/0001-95').cnpj, '12345678000195');
});

test('lerPfx: SAN que nao e CNPJ (curto, DV com letra) nao vira CNPJ; sem SAN fica vazio', () => {
    assert.strictEqual(lerAlfa('12ABC34501DE').cnpj, '');
    assert.strictEqual(lerAlfa('12ABC34501DEAB').cnpj, '');
    assert.strictEqual(lerAlfa(null, { semSan: true }).cnpj, '');
});

test('lerPfx: sem SAN, o CNPJ alfanumerico do CN (apos os dois pontos) e usado', () => {
    const r = lerAlfa(null, { semSan: true, cn: 'EMPRESA ALFA LTDA:12ABC34501DE35' });
    assert.strictEqual(r.titular, 'EMPRESA ALFA LTDA');
    assert.strictEqual(r.cnpj, '12ABC34501DE35');
});

test('cnpjConfere com CNPJ alfanumerico: mascara/minuscula igual; numerico x alfa bloqueia; vazio nao compara', () => {
    assert.strictEqual(C.cnpjConfere('12ABC34501DE35', '12.abc.345/01de-35'), true);
    assert.strictEqual(C.cnpjConfere('12ABC34501DE35', '12ABC34501DE35'), true);
    assert.strictEqual(C.cnpjConfere('12345678000195', '12ABC34501DE35'), false);
    assert.strictEqual(C.cnpjConfere('12ABC34501DE35', '12345678000195'), false);
    assert.strictEqual(C.cnpjConfere('', '12ABC34501DE35'), null);
    assert.strictEqual(C.cnpjConfere('12ABC34501DE35', null), null);
});

test('cnpj_diferente do certificado: numerico contra CNPJ alfa bloqueia (false), mesmo CNPJ em mascara nao', () => {
    const cert = lerAlfa('12345678000195');
    assert.strictEqual(C.cnpjConfere(cert.cnpj, '12ABC34501DE35'), false);
    const alfa = lerAlfa('12ABC34501DE35');
    assert.strictEqual(C.cnpjConfere(alfa.cnpj, '12.ABC.345/01DE-35'), true);
    assert.strictEqual(C.cnpjConfere(lerAlfa(null, { semSan: true }).cnpj, '12ABC34501DE35'), null);
});

test('lerPfx: so devolve CNPJ com digito verificador certo (SAN e CN)', () => {
    assert.strictEqual(lerAlfa('ABCDEFGHIJKL12').cnpj, '');
    assert.strictEqual(lerAlfa('12ABC34501DE36').cnpj, '');
    assert.strictEqual(lerAlfa('12345678000196').cnpj, '12345678000196');   // so numeros: como sempre
    assert.strictEqual(lerAlfa(null, { semSan: true, cn: 'NOME:ABCDEFGHIJKL12' }).cnpj, '');
    assert.strictEqual(lerAlfa('12ABC34501DE35').cnpj, '12ABC34501DE35');
});
test('o helper gerarPfxAlfa nao deixa globalThis.window para tras', () => {
    const r = require('node:child_process').spawnSync(process.execPath, ['-e', "require('./tests/pfx-alfa-ajuda.js'); process.stdout.write(typeof window)"], { cwd: path.join(__dirname, '..'), encoding: 'utf8' });
    assert.strictEqual(r.stdout, 'undefined');
});
