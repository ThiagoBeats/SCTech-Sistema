'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const T = require('../js/tabelas-fiscais-core.js');
const { registrar, buscar, validarCodigo, avisoAntiga, obter, carregar, indAtivo, disponivel, vigente } = T;

registrar('ncm', { meta: { nome: 'ncm', titulo: 'NCM', vigente_em: '2026-12-19', gerado_em: '2026-12-19' }, itens: [
    { codigo: '63039200', descricao: 'Cortinados... De fibras sintéticas', inicio: '2022-04-01', fim: '9999-12-31' },
    { codigo: '39253000', descricao: 'Postigos, estores (incluindo as venezianas) e artefatos semelhantes', inicio: '2022-04-01', fim: '9999-12-31' },
    { codigo: '63039900', descricao: 'Outras', inicio: '2017-01-01', fim: '2026-04-01' }] });
registrar('uf', { meta: { nome: 'uf', titulo: 'UF', vigente_em: '', gerado_em: '2026-12-19' }, itens: [{ codigo: 'SP', descricao: 'São Paulo' }] });

test('buscar', () => {
    assert.deepEqual(buscar('ncm', '6303', { data: '2026-12-20' }).map(i => i.codigo), ['63039200']);
    assert.deepEqual(buscar('ncm', 'VENEZIANAS', { data: '2026-12-20' }).map(i => i.codigo), ['39253000']);
    assert.deepEqual(buscar('ncm', 'sinteticas', { data: '2026-12-20' }).map(i => i.codigo), ['63039200']);
    assert.deepEqual(buscar('ncm', '6303', { data: '2026-01-01' }).map(i => i.codigo), ['63039200', '63039900']);
    assert.deepEqual(buscar('ncm', '', { data: '2026-12-20', limite: 1 }).length, 1);
    assert.deepEqual(buscar('ncm', 'estores', { data: '2026-12-20', filtro: i => i.codigo === '1' }), []);
    assert.deepEqual(buscar('naoexiste', 'x'), []);
});
test('obter e vigente', () => {
    assert.equal(obter('ncm', '6303.92.00').codigo, '63039200');
    assert.equal(obter('uf', 'sp').descricao, 'São Paulo');
    assert.equal(obter('ncm', '1'), null);
    assert.equal(vigente({ codigo: 'x' }, '2020-01-01'), true);
    assert.equal(vigente({ inicio: '2022-01-01' }, '2020-01-01'), false);
});
test('validarCodigo', () => {
    assert.equal(validarCodigo('ncm', '12345678', { campo: 'NCM' }), 'NCM 12345678 não existe na tabela NCM vigente em 19/12/2026.');
    assert.equal(validarCodigo('ncm', '63039900', { campo: 'NCM', data: '2026-12-20' }), 'NCM 63039900 deixou de valer em 01/04/2026.');
    assert.equal(validarCodigo('ncm', '6303.92.00', { campo: 'NCM', data: '2026-12-20' }), null);
    assert.equal(validarCodigo('cest', '1234567', { campo: 'CEST' }), 'Não foi possível carregar a tabela CEST. Recarregue a página.');
    assert.equal(validarCodigo('cclasstrib', '1', {}), 'Não foi possível carregar a tabela cClassTrib. Recarregue a página.');
});
test('aviso de tabela antiga', () => {
    assert.equal(avisoAntiga('2027-04-01'), 'Esta versão do sistema tem tabelas de 19/12/2026. Atualize o sistema.');
    assert.equal(avisoAntiga('2027-03-01'), null);
    assert.equal(T.diasDesdeGeracao('ncm', '2026-12-20'), 1);
    assert.equal(T.diasDesdeGeracao('cest', '2026-12-20'), null);
    assert.equal(T.meta('cest'), null);
});
test('carregar no Node', async () => {
    const base = path.join(__dirname, 'fixtures', 'tabelas-fiscais');
    assert.deepEqual(await carregar(['fx'], { base }), { ok: true, faltando: [] });
    assert.equal(disponivel('fx'), true);
    assert.deepEqual(await carregar(['fx', 'x'], { base }), { ok: false, faltando: ['x'] });
});
test('indAtivo', () => {
    for (const v of ['1', 'S', 's', 'SIM', 'sim', true]) assert.equal(indAtivo(v), true);
    for (const v of ['0', 'N', '', null, undefined, false, 'nao']) assert.equal(indAtivo(v), false);
});
test('TITULOS tem os 21 nomes', () => assert.equal(Object.keys(T.TITULOS).length, 21));

test('buscar: tabela alfanumerica (uf) acha pela sigla digitada, a sigla vem primeiro', () => {
    const C = require('../js/tabelas-fiscais-core.js');
    C.registrar('uf', require('../js/tabelas-fiscais/uf.js'));
    const r = C.buscar('uf', 'sp');
    assert.strictEqual(r[0].codigo, 'SP');
    assert.ok(r.some(i => i.codigo === 'ES'));
});

test('buscar: tabela numerica nao acha pelo codigo quando o texto tem palavras fora da descricao', () => {
    const C = require('../js/tabelas-fiscais-core.js');
    C.registrar('mod_frete', require('../js/tabelas-fiscais/mod_frete.js'));
    assert.deepStrictEqual(C.buscar('mod_frete', 'abc 1'), []);
    assert.deepStrictEqual(C.buscar('mod_frete', 'frete 9'), []);
    assert.strictEqual(C.buscar('mod_frete', '9')[0].codigo, '9');
});
