'use strict';
// Imposto Seletivo por item (NF-e 3c4): normalizacao, validacao e valores do XML. Valores de teste, nao sao recomendacao fiscal.
const test = require('node:test');
const assert = require('node:assert');
const S = require('../js/nota-is-item-core.js');

const V = (x, temIs) => S.validar(x, { item: 3, temIs: temIs !== false });
const PI = 'Item 3: Imposto Seletivo: ';

test('normalizar: lixo, número e texto aparado', () => {
    const vazio = { vBCIS: '', pIS: '', adRemIS: '', uTrib: '', qTrib: '', vIS: '' };
    assert.deepStrictEqual(S.normalizar(undefined), vazio);
    assert.deepStrictEqual(S.normalizar(null), vazio);
    assert.deepStrictEqual(S.normalizar('x'), vazio);
    assert.deepStrictEqual(S.normalizar([1]), vazio);
    assert.deepStrictEqual(S.normalizar({ vBCIS: {}, pIS: [], vIS: true }), vazio);
    assert.deepStrictEqual(S.normalizar({ vBCIS: ' 10,5 ', pIS: 7, uTrib: ' kg ', qTrib: '2' }), { vBCIS: '10,5', pIS: '7', adRemIS: '', uTrib: 'kg', qTrib: '2', vIS: '' });
    assert.deepStrictEqual(S.CAMPOS, ['vBCIS', 'pIS', 'adRemIS', 'uTrib', 'qTrib', 'vIS']);
});

test('vazio e produtoTemIs', () => {
    assert.strictEqual(S.vazio(S.normalizar({})), true);
    assert.strictEqual(S.vazio(undefined), true);
    assert.strictEqual(S.vazio({ vBCIS: '0' }), false);
    assert.strictEqual(S.vazio({ vBCIS: '  ' }), true);
    assert.strictEqual(S.produtoTemIs({ cst_is: '123', cclasstrib_is: '654321' }), true);
    assert.strictEqual(S.produtoTemIs({ cst_is: '123', cclasstrib_is: '' }), false);
    assert.strictEqual(S.produtoTemIs({ cst_is: '', cclasstrib_is: '654321' }), false);
    assert.strictEqual(S.produtoTemIs(null), false);
});

test('validar: sem IS no produto', () => {
    assert.deepStrictEqual(V({ vIS: '1' }, false), ['Item 3: este produto não tem Imposto Seletivo (CST e cClassTrib do IS no produto fiscal); apague os valores do Imposto Seletivo do item.']);
    assert.deepStrictEqual(V({}, false), []);
    assert.deepStrictEqual(V(undefined, false), []);
    assert.deepStrictEqual(V({ vBCIS: '  ' }, false), []);
});

test('validar: obrigatórios', () => {
    assert.deepStrictEqual(V({ vBCIS: '100' }), [PI + 'informe a alíquota em percentual (pIS).', PI + 'informe o valor do Imposto Seletivo (vIS).']);
    assert.deepStrictEqual(V({ vIS: '1' }), [PI + 'informe a base de cálculo (vBCIS).', PI + 'informe a alíquota em percentual (pIS).']);
    assert.deepStrictEqual(V({ adRemIS: '1' }).length, 3);
    assert.deepStrictEqual(V({ vBCIS: '100', pIS: '7,5', vIS: '7,50' }), []);
    assert.deepStrictEqual(V({}), []);
});

test('validar: unidade e quantidade juntas', () => {
    const m = PI + 'informe a unidade (uTrib) e a quantidade (qTrib) juntas, ou deixe as duas em branco.';
    const ok = { vBCIS: '1', pIS: '1', vIS: '1' };
    assert.deepStrictEqual(V(Object.assign({ uTrib: 'kg' }, ok)), [m]);
    assert.deepStrictEqual(V(Object.assign({ qTrib: '2' }, ok)), [m]);
    assert.deepStrictEqual(V(Object.assign({ uTrib: 'kg', qTrib: '2' }, ok)), []);
});

test('validar: formatos', () => {
    const ok = { vBCIS: '1', pIS: '1', vIS: '1' };
    const com = x => V(Object.assign({}, ok, x));
    const DIN = ' deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.';
    const PCT = ' deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).';
    assert.deepStrictEqual(com({ vBCIS: '-1' }), [PI + 'a base de cálculo (vBCIS)' + DIN]);
    assert.deepStrictEqual(com({ vBCIS: '1,234' }), [PI + 'a base de cálculo (vBCIS)' + DIN]);
    assert.deepStrictEqual(com({ vIS: '-1' }), [PI + 'o valor do Imposto Seletivo (vIS)' + DIN]);
    ['1000', '1,23456', 'abc'].forEach(v => assert.deepStrictEqual(com({ pIS: v }), [PI + 'a alíquota em percentual (pIS)' + PCT], v));
    assert.deepStrictEqual(com({ adRemIS: ',5' }), [PI + 'a alíquota por valor (adRemIS)' + PCT]);
    const Q = PI + 'a quantidade (qTrib) deve ser maior que zero, com até 11 inteiros e 4 casas decimais.';
    assert.deepStrictEqual(com({ uTrib: 'kg', qTrib: '0' }), [Q]);
    assert.deepStrictEqual(com({ uTrib: 'kg', qTrib: '0,0000' }), [Q]);
    const U = PI + 'a unidade (uTrib) deve ter de 1 a 6 caracteres, sem tab e sem símbolos como € (só letras, números e símbolos do Latin-1); espaços no começo e no fim são ignorados.';
    assert.deepStrictEqual(com({ uTrib: 'abcdefg', qTrib: '1' }), [U]);
    ['a\tb', '€', 'a\u0100'].forEach(u => assert.deepStrictEqual(com({ uTrib: u, qTrib: '1' }), [U], JSON.stringify(u)));
    ['a b', 'ÿ', 'm²', ' kg ', 'kg '].forEach(u => assert.deepStrictEqual(com({ uTrib: u, qTrib: '1' }), [], JSON.stringify(u)));
    assert.deepStrictEqual(com({ uTrib: 'abcdef', qTrib: '1' }), []);
    assert.deepStrictEqual(V({ vBCIS: '0', pIS: '0', vIS: '0,00', adRemIS: '0' }), []);
});

test('paraXml', () => {
    assert.deepStrictEqual(S.paraXml({ vBCIS: '100,5', pIS: '7,5', vIS: '7,54' }), { vBC: 10050, p: '7.5000', v: 754 });
    assert.deepStrictEqual(S.paraXml({ vBCIS: '1', pIS: '1', adRemIS: '2,25', uTrib: 'kg', qTrib: '2,5', vIS: '3' }), { vBC: 100, p: '1.0000', adRem: '2.2500', uTrib: 'kg', qTrib: '2.5000', v: 300 });
    const r = S.paraXml({ vBCIS: '1', pIS: '1', vIS: '1' });
    assert.deepStrictEqual(Object.keys(r), ['vBC', 'p', 'v']);
    assert.strictEqual(S.paraXml({}), null);
    assert.strictEqual(S.paraXml(undefined), null);
    assert.deepStrictEqual(S.paraXml({ vBCIS: '0', pIS: '0', vIS: '0' }), { vBC: 0, p: '0.0000', v: 0 });
});
