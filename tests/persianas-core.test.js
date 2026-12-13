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
