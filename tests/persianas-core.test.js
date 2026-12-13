'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../js/persianas-core.js');

const base = () => ({ referencia: 'rol 01', modelo: 'Rolô', nome: 'Rolô Blackout', preco_custo: '40,50', preco: 60 });

test('a unidade e sempre m2, mesmo que venha outra', () => {
    assert.strictEqual(P.UNIDADE, 'm²');
    assert.strictEqual(P.normalizarPersiana(Object.assign(base(), { unidade: 'un' })).unidade, 'm²');
    assert.strictEqual(P.normalizarPersiana({}).unidade, 'm²');
});

test('modelos padrao incluem os pedidos pelo dono', () => {
    ['Rolô', 'Romana', 'Horizontal', 'Vertical', 'Double Vision', 'Painel', 'Celular', 'Outro']
        .forEach(m => assert.ok(P.MODELOS_PADRAO.includes(m), m));
});

test('normalizar: codigo em maiusculas sem espacos, numeros e textos limpos', () => {
    const p = P.normalizarPersiana(Object.assign(base(), { colecao: ' Luz ', cor: ' Branco ' }));
    assert.strictEqual(p.referencia, 'ROL01');
    assert.strictEqual(p.preco_custo, 40.5);
    assert.strictEqual(p.preco, 60);
    assert.strictEqual(p.colecao, 'Luz');
    assert.strictEqual(p.cor, 'Branco');
});

test('normalizar: limites nao configurados ficam null (nada e inventado)', () => {
    const p = P.normalizarPersiana(base());
    assert.strictEqual(p.area_minima, null);
    assert.strictEqual(p.largura_max, null);
    assert.strictEqual(p.altura_max, null);
    const q = P.normalizarPersiana(Object.assign(base(), { area_minima: '', largura_max: 0, altura_max: -2 }));
    assert.strictEqual(q.area_minima, null);
    assert.strictEqual(q.largura_max, null);
    assert.strictEqual(q.altura_max, null);
});

test('normalizar: limites configurados aceitam virgula', () => {
    const p = P.normalizarPersiana(Object.assign(base(), { area_minima: '1,5', largura_max: '2.8', altura_max: 3 }));
    assert.strictEqual(p.area_minima, 1.5);
    assert.strictEqual(p.largura_max, 2.8);
    assert.strictEqual(p.altura_max, 3);
});

test('normalizar: estoque infinito zera saldo e minimo; controlado guarda', () => {
    const inf = P.normalizarPersiana(Object.assign(base(), { estoque_infinito: true, estoque_atual: 10, min_estoque: 5 }));
    assert.strictEqual(inf.estoque_infinito, true);
    assert.strictEqual(inf.estoque_atual, 0);
    assert.strictEqual(inf.min_estoque, 0);
    const ctl = P.normalizarPersiana(Object.assign(base(), { estoque_atual: '12,5', min_estoque: 3 }));
    assert.strictEqual(ctl.estoque_infinito, false);
    assert.strictEqual(ctl.estoque_atual, 12.5);
    assert.strictEqual(ctl.min_estoque, 3);
});

test('normalizar: id e fornecedor so entram quando informados; nao muta a entrada', () => {
    const entrada = Object.assign(base(), { id: 7, fornecedor_id: 3, fornecedor_nome: 'Forn A' });
    const copia = JSON.stringify(entrada);
    const p = P.normalizarPersiana(entrada);
    assert.strictEqual(p.id, 7);
    assert.strictEqual(p.fornecedor_id, 3);
    assert.strictEqual(p.fornecedor_nome, 'Forn A');
    assert.strictEqual(JSON.stringify(entrada), copia);
    const sem = P.normalizarPersiana(base());
    assert.ok(!('id' in sem));
    assert.strictEqual(sem.fornecedor_id, null);
    assert.strictEqual(sem.fornecedor_nome, '');
});

test('validar: cadastro completo e valido', () => {
    assert.deepStrictEqual(P.validarPersiana(base()), { ok: true, erros: [] });
});

test('validar: exige codigo, modelo, nome e custo', () => {
    const r = P.validarPersiana({});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.erros.length, 4);
    assert.ok(r.erros.some(e => /código/.test(e)));
    assert.ok(r.erros.some(e => /modelo/.test(e)));
    assert.ok(r.erros.some(e => /nome/.test(e)));
    assert.ok(r.erros.some(e => /custo/.test(e)));
    assert.strictEqual(P.validarPersiana(Object.assign(base(), { preco_custo: 0 })).ok, false);
    assert.strictEqual(P.validarPersiana(Object.assign(base(), { preco_custo: 'abc' })).ok, false);
});

test('validar: limite preenchido e invalido e erro; vazio e permitido', () => {
    assert.strictEqual(P.validarPersiana(Object.assign(base(), { area_minima: '', largura_max: null })).ok, true);
    assert.strictEqual(P.validarPersiana(Object.assign(base(), { area_minima: '1,5', largura_max: 2.8, altura_max: '3' })).ok, true);
    ['0', -1, 'x'].forEach(v => {
        ['area_minima', 'largura_max', 'altura_max'].forEach(c => {
            assert.strictEqual(P.validarPersiana(Object.assign(base(), { [c]: v })).ok, false, c + '=' + v);
        });
    });
});

test('textoAreaMinima: traco quando nao configurada, senao em m2 com virgula', () => {
    assert.strictEqual(P.textoAreaMinima({}), '—');
    assert.strictEqual(P.textoAreaMinima(null), '—');
    assert.strictEqual(P.textoAreaMinima({ area_minima: 0 }), '—');
    assert.strictEqual(P.textoAreaMinima({ area_minima: 0.5 }), '0,50 m²');
    assert.strictEqual(P.textoAreaMinima({ area_minima: 1.25 }), '1,25 m²');
});

// ---- busca da entrada de estoque ----
const LISTA = [
    { id: 1, referencia: 'ROL-01', nome: 'Rolô Blackout', modelo: 'Rolô', cor: 'Branco' },
    { id: 2, referencia: 'ROL-02', nome: 'Rolô Blackout', modelo: 'Rolô', cor: 'Grafite' },
    { id: 3, referencia: 'ROM-10', nome: 'Romana Linho', modelo: 'Romana', cor: '' },
    { id: 4, referencia: 'HOR 25', nome: 'Horizontal Alumínio 25mm', modelo: 'Horizontal', cor: '' },
    { id: 5, referencia: 'HOR-50', nome: 'Horizontal Alumínio 50mm', modelo: 'Horizontal', cor: '' }
];

test('acharPorCodigo ignora caixa e espacos e so aceita o codigo inteiro', () => {
    assert.strictEqual(P.acharPorCodigo(LISTA, 'rol-01').id, 1);
    assert.strictEqual(P.acharPorCodigo(LISTA, ' hor25 ').id, 4);
    assert.strictEqual(P.acharPorCodigo(LISTA, 'ROL'), null);
    assert.strictEqual(P.acharPorCodigo(LISTA, ''), null);
    assert.strictEqual(P.acharPorCodigo(null, 'ROL-01'), null);
});

test('sugerirPorCodigo lista os codigos que contem o texto, em ordem', () => {
    assert.deepStrictEqual(P.sugerirPorCodigo(LISTA, 'ro').map(p => p.id), [1, 2, 3]);
    assert.deepStrictEqual(P.sugerirPorCodigo(LISTA, 'zzz'), []);
    assert.deepStrictEqual(P.sugerirPorCodigo(LISTA, ''), []);
    assert.strictEqual(P.sugerirPorCodigo(LISTA, 'ro', 2).length, 2);
});

test('buscarPorNome: sem acento, sem caixa, parcial', () => {
    const r = P.buscarPorNome(LISTA, 'ROMANA LINHO');
    assert.strictEqual(r.situacao, 'unico');
    assert.strictEqual(r.item.id, 3);
    const p = P.buscarPorNome(LISTA, 'linho');
    assert.strictEqual(p.situacao, 'unico');
    assert.strictEqual(p.item.id, 3);
    assert.strictEqual(P.buscarPorNome(LISTA, 'aluminio 25').item.id, 4);
});

test('buscarPorNome: nomes parecidos viram lista; nome igual em duas cores tambem', () => {
    const v = P.buscarPorNome(LISTA, 'horizontal');
    assert.strictEqual(v.situacao, 'varios');
    assert.deepStrictEqual(v.itens.map(p => p.id), [4, 5]);
    const d = P.buscarPorNome(LISTA, 'Rolo Blackout');
    assert.strictEqual(d.situacao, 'varios');
    assert.deepStrictEqual(d.itens.map(p => p.id), [1, 2]);
});

test('buscarPorNome: nome igual vence os parecidos; nao achou e vazio sao situacoes proprias', () => {
    const lista = LISTA.concat([{ id: 9, referencia: 'ROM-99', nome: 'Romana Linho Premium', modelo: 'Romana' }]);
    const r = P.buscarPorNome(lista, 'romana linho');
    assert.strictEqual(r.situacao, 'unico');
    assert.strictEqual(r.item.id, 3);
    assert.strictEqual(P.buscarPorNome(LISTA, 'cortina').situacao, 'nenhum');
    assert.strictEqual(P.buscarPorNome(LISTA, '  ').situacao, 'vazio');
    assert.strictEqual(P.buscarPorNome(null, 'x').situacao, 'nenhum');
});

test('rotuloPersiana distingue por modelo e cor', () => {
    assert.strictEqual(P.rotuloPersiana(LISTA[0]), 'Rolô Blackout — Rolô — Branco');
    assert.strictEqual(P.rotuloPersiana(LISTA[2]), 'Romana Linho — Romana');
    assert.strictEqual(P.rotuloPersiana(null), '');
});
