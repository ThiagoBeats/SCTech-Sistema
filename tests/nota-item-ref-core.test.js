'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/nota-item-ref-core.js');
const NFX = require('../js/nfe-xml-core.js');
const chv = (n, mod) => { const c43 = '35261211222333000181' + (mod || '55') + '001' + String(n).padStart(9, '0') + '1' + String(n).padStart(8, '0'); return c43 + NFX.dv(c43); };
const v = (ref, pag, refItens) => C.validar({ ref, pag }, { item: 2, refItens: refItens !== false });
const MSG_VALOR = 'Item 2: o indicador do tributo a estornar (indRefPerda) deve ser 1, 2 ou 3.';

test('normalizarRef: lixo vira vazio, texto aparado, numero vira texto', () => {
    assert.deepStrictEqual(C.normalizarRef(undefined), { indRefPerda: '' });
    assert.deepStrictEqual(C.normalizarRef(null), { indRefPerda: '' });
    assert.deepStrictEqual(C.normalizarRef([1]), { indRefPerda: '' });
    assert.deepStrictEqual(C.normalizarRef({ indRefPerda: {} }), { indRefPerda: '' });
    assert.deepStrictEqual(C.normalizarRef({ indRefPerda: ' 2 ' }), { indRefPerda: '2' });
    assert.deepStrictEqual(C.normalizarRef({ indRefPerda: 2 }), { indRefPerda: '2' });
});

test('refVazio', () => {
    assert.strictEqual(C.refVazio(C.normalizarRef(undefined)), true);
    assert.strictEqual(C.refVazio({ indRefPerda: ' ' }), true);
    assert.strictEqual(C.refVazio({ indRefPerda: '1' }), false);
});

test('normalizarPag: so textos nao vazios, aparados', () => {
    assert.deepStrictEqual(C.normalizarPag([' a ', '', 3, null, {}]), ['a', '3']);
    assert.deepStrictEqual(C.normalizarPag(undefined), []);
});

test('validar: indRefPerda', () => {
    for (const k of ['1', '2', '3']) assert.deepStrictEqual(v({ indRefPerda: k }), []);
    assert.deepStrictEqual(v({ indRefPerda: '' }), []);
    assert.deepStrictEqual(v(undefined), []);
    for (const k of ['4', '0', 'a']) assert.deepStrictEqual(v({ indRefPerda: k }), [MSG_VALOR]);
    assert.deepStrictEqual(v({ indRefPerda: '1' }, [], false), ['Item 2: o indicador do tributo a estornar (indRefPerda) s\u00f3 vale com os itens referenciados.']);
    assert.deepStrictEqual(v({ indRefPerda: '' }, [], false), []);
});

test('validar: pagamento antecipado do item', () => {
    assert.deepStrictEqual(v(undefined, [chv(1), chv(2)]), []);
    const ruim = chv(1).slice(0, 43) + (chv(1)[43] === '0' ? '1' : '0');
    assert.deepStrictEqual(v(undefined, [chv(1), ruim]), ['Item 2: pagamento antecipado: chave 2: o d\u00edgito verificador da chave est\u00e1 errado.']);
    assert.deepStrictEqual(v(undefined, [chv(1), chv(1)]), ['Item 2: pagamento antecipado: a chave 2 j\u00e1 foi informada acima.']);
    const cem = Array.from({ length: 100 }, (_, i) => chv(i + 1));
    assert.deepStrictEqual(v(undefined, cem), ['Item 2: pagamento antecipado: no m\u00e1ximo 99 chaves.']);
    assert.deepStrictEqual(v(undefined, [chv(1), '', '  ']), []);
});
