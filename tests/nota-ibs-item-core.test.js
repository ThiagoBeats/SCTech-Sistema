'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/nota-ibs-item-core.js');

const DATA = '2026-12-17';
const vazioN = () => C.normalizar(undefined);
const com = (grupo, campos) => { const n = vazioN(); Object.assign(n[grupo], campos); return n; };
const v = (n, pede, fonte) => C.validar(n, { item: 2, pede, fonte: fonte || {}, data: DATA });

test('GRUPOS e COMPET_MINIMA (confere o minInclusive de TCompetApur no XSD)', () => {
    assert.deepStrictEqual(C.GRUPOS, ['estorno', 'transf', 'ajuste', 'zfm']);
    const xsd = fs.readFileSync(path.join(__dirname, '..', 'servidor', 'schemas', 'nfe', 'DFeTiposBasicos_v1.00.xsd'), 'utf8');
    const m = xsd.match(/<xs:simpleType name="TCompetApur">[\s\S]*?<xs:minInclusive value="([^"]+)"/);
    assert.strictEqual(C.COMPET_MINIMA, m[1]);
});

test('normalizar: sempre objetos de texto', () => {
    const vazio = { estorno: { vIBS: '', vCBS: '', dPerda: '' }, transf: { competApur: '', vIBS: '', vCBS: '' }, ajuste: { competApur: '', vIBS: '', vCBS: '' }, zfm: { competApur: '', vCredPres: '' } };
    assert.deepStrictEqual(C.normalizar(undefined), vazio);
    const n = C.normalizar({ estorno: 5, transf: [], zfm: { vCredPres: 12 } });
    const esperado = JSON.parse(JSON.stringify(vazio)); esperado.zfm.vCredPres = '12';
    assert.deepStrictEqual(n, esperado);
    assert.strictEqual(C.normalizar({ transf: { vIBS: '  1,5 ', vCBS: {} } }).transf.vIBS, '1,5');
    assert.strictEqual(C.normalizar({ transf: { vCBS: {} } }).transf.vCBS, '');
    assert.strictEqual(C.vazio(C.normalizar(undefined)), true);
    assert.strictEqual(C.vazio(n), false);
    assert.strictEqual(C.grupoPreenchido(n, 'zfm'), true);
    assert.strictEqual(C.grupoPreenchido(n, 'estorno'), false);
});

test('centavos: casos', () => {
    assert.strictEqual(C.centavos('0'), 0);
    assert.strictEqual(C.centavos('0,00'), 0);
    assert.strictEqual(C.centavos('0,1'), 10);
    assert.strictEqual(C.centavos('1234,56'), 123456);
    assert.strictEqual(C.centavos('1234.5'), 123450);
    assert.strictEqual(C.centavos('9999999999999,99'), 999999999999999);
    for (const ruim of ['', '1.234,56', '-1', '1,234', 'abc', '12345678901234', '1,', ',5', undefined, null, 5]) {
        assert.strictEqual(C.centavos(ruim), null, String(ruim));
    }
});

test('validar: falta', () => {
    const r = v(vazioN(), ['estorno'], { estorno: 'cClassTrib 410030' });
    assert.deepStrictEqual(r, [
        'Item 2: estorno de crédito (gEstornoCred), exigido pelo cClassTrib 410030: informe o valor do IBS estornado (vIBSEstCred).',
        'Item 2: estorno de crédito (gEstornoCred), exigido pelo cClassTrib 410030: informe o valor da CBS estornada (vCBSEstCred).'
    ]);
    assert.deepStrictEqual(v(vazioN(), ['transf'], { transf: 'CST 800' }), [
        'Item 2: transferência de crédito (gTransfCred), exigido pelo CST 800: informe a competência da apuração (competApur).',
        'Item 2: transferência de crédito (gTransfCred), exigido pelo CST 800: informe o valor do IBS a transferir (vIBS).',
        'Item 2: transferência de crédito (gTransfCred), exigido pelo CST 800: informe o valor da CBS a transferir (vCBS).'
    ]);
    assert.deepStrictEqual(v(vazioN(), ['ajuste'], { ajuste: 'CST 811' }), [
        'Item 2: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe a competência da apuração (competApur).',
        'Item 2: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe o valor do IBS do ajuste (vIBS).',
        'Item 2: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe o valor da CBS do ajuste (vCBS).'
    ]);
    assert.deepStrictEqual(v(vazioN(), ['zfm'], { zfm: 'CST 810' }), [
        'Item 2: crédito presumido do IBS na ZFM (gCredPresIBSZFM), exigido pelo CST 810: informe a competência da apuração (competApur).',
        'Item 2: crédito presumido do IBS na ZFM (gCredPresIBSZFM), exigido pelo CST 810: informe o valor do crédito presumido (vCredPresIBSZFM).'
    ]);
    const dois = v(vazioN(), ['estorno', 'transf'], { estorno: 'cClassTrib 410030', transf: 'CST 800' });
    assert.strictEqual(dois.length, 5);
    assert.ok(dois[0].includes('gEstornoCred') && dois[2].includes('gTransfCred'));
});

test('validar: valor, competência e dPerda', () => {
    const f = { transf: 'CST 800', estorno: 'cClassTrib 410030' };
    const ok = { competApur: '2026-12', vIBS: '1', vCBS: '1' };
    assert.deepStrictEqual(v(com('transf', Object.assign({}, ok, { vIBS: '1.234,56' })), ['transf'], f),
        ['Item 2: transferência de crédito (gTransfCred): o valor do IBS a transferir (vIBS) deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.']);
    for (const c of ['2024-12', '2026-13', '2026-1', '202612']) {
        assert.deepStrictEqual(v(com('transf', Object.assign({}, ok, { competApur: c })), ['transf'], f),
            ['Item 2: transferência de crédito (gTransfCred): a competência da apuração (competApur) deve ser AAAA-MM, de 2025-01 em diante.'], c);
    }
    for (const c of ['2025-01', '2026-12']) assert.deepStrictEqual(v(com('transf', Object.assign({}, ok, { competApur: c })), ['transf'], f), [], c);
    const est = { vIBS: '1', vCBS: '1' };
    for (const d of ['2026-02-30', '2100-01-01', '1999-12-31', '2026-2-3', 'abc']) {
        assert.deepStrictEqual(v(com('estorno', Object.assign({}, est, { dPerda: d })), ['estorno'], f),
            ['Item 2: estorno de crédito (gEstornoCred): a data da perda (dPerda) deve ser uma data AAAA-MM-DD válida, de 2000 a 2099.'], d);
    }
    assert.deepStrictEqual(v(com('estorno', Object.assign({}, est, { dPerda: '2026-12-18' })), ['estorno'], f),
        ['Item 2: estorno de crédito (gEstornoCred): a data da perda (dPerda) não pode ser posterior à data da nota (17/12/2026).']);
    for (const d of ['2026-12-17', '2024-02-29', '']) assert.deepStrictEqual(v(com('estorno', Object.assign({}, est, { dPerda: d })), ['estorno'], f), [], d);
    assert.strictEqual(v(com('estorno', Object.assign({}, est, { dPerda: '2025-02-29' })), ['estorno'], f).length, 1);
    // vazio nunca vira 0; 0 e 0,00 valem
    assert.deepStrictEqual(v(com('estorno', { vIBS: '0', vCBS: '0,00' }), ['estorno'], f), []);
    assert.strictEqual(v(com('estorno', { vIBS: '0' }), ['estorno'], f).length, 1);
    for (const x of ['-1', '1,234', 'abc', '12345678901234']) assert.strictEqual(v(com('estorno', { vIBS: x, vCBS: '1' }), ['estorno'], f).length, 1, x);
});

test('validar: sobra', () => {
    const f = { cstClass: 'CST 811, cClassTrib 811001' };
    assert.deepStrictEqual(v(com('estorno', { vIBS: '1' }), [], f),
        ['Item 2: estorno de crédito (gEstornoCred): este item não pede este grupo (CST 811, cClassTrib 811001); apague os valores.']);
    assert.strictEqual(v(com('estorno', { vIBS: '1', vCBS: '2', dPerda: '2026-01-01' }), [], f).length, 1);
    assert.deepStrictEqual(v(vazioN(), [], f), []);
    const cheio = C.normalizar({ estorno: { vIBS: '1', vCBS: '0', dPerda: '2026-12-01' }, zfm: { competApur: '2026-11', vCredPres: '3,5' } });
    assert.deepStrictEqual(v(cheio, ['estorno', 'zfm'], { estorno: 'cClassTrib 410030', zfm: 'CST 810' }), []);
});

test('validar: sem data da nota não acusa dPerda posterior; data inválida idem', () => {
    const n = com('estorno', { vIBS: '1', vCBS: '1', dPerda: '2099-01-01' });
    assert.deepStrictEqual(C.validar(n, { item: 1, pede: ['estorno'], fonte: { estorno: 'cClassTrib 410030' } }), []);
    assert.deepStrictEqual(C.validar(n, { item: 1, pede: ['estorno'], fonte: { estorno: 'x' }, data: 'amanhã' }), []);
    assert.strictEqual(C.validar(n, { item: 1, pede: ['estorno'], fonte: { estorno: 'x' }, data: DATA }).length, 1);
});

test('validar: fonte, cstClass ou item ausentes nunca imprimem "undefined"', () => {
    const faltando = C.validar(vazioN(), { pede: ['estorno', 'transf'], fonte: {} }).concat(C.validar(com('zfm', { vCredPres: '1' }), { item: 3, pede: [] }), C.validar(vazioN(), { item: 2, pede: ['zfm'] }));
    assert.ok(faltando.length >= 5);
    faltando.forEach(m => { assert.ok(!/undefined|null|\(\)/.test(m), m); });
    assert.deepStrictEqual(C.validar(com('zfm', { vCredPres: '1' }), { item: 3, pede: [] }), ['Item 3: crédito presumido do IBS na ZFM (gCredPresIBSZFM): este item não pede este grupo; apague os valores.']);
    assert.ok(C.validar(vazioN(), { item: 2, pede: ['zfm'], fonte: {} }).includes('Item 2: crédito presumido do IBS na ZFM (gCredPresIBSZFM): informe a competência da apuração (competApur).'));
});

test('paraCalculo', () => {
    const n = C.normalizar({
        estorno: { vIBS: '1234,56', vCBS: '0' },
        transf: { competApur: '2026-11', vIBS: '1', vCBS: '2' },
        zfm: { competApur: '2026-12', vCredPres: '0,1' }
    });
    assert.deepStrictEqual(C.paraCalculo(n, ['estorno', 'zfm']), {
        estorno: { vIBS: 123456, vCBS: 0 },
        zfm: { competApur: '2026-12', vCredPres: 10 }
    });
    assert.ok(!('dPerda' in C.paraCalculo(n, ['estorno']).estorno));
    n.estorno.dPerda = '2026-12-01';
    assert.strictEqual(C.paraCalculo(n, ['estorno']).estorno.dPerda, '2026-12-01');
    assert.deepStrictEqual(C.paraCalculo(n, ['transf']), { transf: { competApur: '2026-11', vIBS: 100, vCBS: 200 } });
    assert.deepStrictEqual(C.paraCalculo(n, []), {});
});
