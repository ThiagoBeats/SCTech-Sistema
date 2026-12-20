'use strict';
const test = require('node:test');
const assert = require('node:assert');
const N = require('../js/producao-novos-core.js');

const prod = p => p.status !== 'Orçamento';
const peds = [
    { id: 1, status: 'Medição', data_producao: 1000 },
    { id: 2, status: 'Na Costura', data_producao: 3000 },
    { id: 3, status: 'Orçamento', data_producao: 4000 },
    { id: 4, status: 'Instalado', data_producao: 5000 },
    { id: 5, status: 'Medição' }
];

test('novo: depois da linha de base, na producao e ainda nao visto', () => {
    assert.deepStrictEqual(N.idsNovos(peds, 2000, [], prod), [2, 4]);
});

test('pedido ja visto nao e novo; ids comparados como texto', () => {
    assert.deepStrictEqual(N.idsNovos(peds, 2000, ['2'], prod), [4]);
});

test('sem linha de base valida nada e novo', () => {
    assert.deepStrictEqual(N.idsNovos(peds, null, [], prod), []);
    assert.deepStrictEqual(N.idsNovos(peds, 0, [], prod), []);
});

test('marcarVisto acrescenta sem repetir e descarta pedidos que nao existem mais', () => {
    assert.deepStrictEqual(N.marcarVisto([1, 2], 3, [1, 2, 3]), [1, 2, 3]);
    assert.deepStrictEqual(N.marcarVisto([1, 2], 2, [1, 2]), [1, 2]);
    assert.deepStrictEqual(N.marcarVisto([1, 9], 3, [1, 3]), [1, 3]);
});
