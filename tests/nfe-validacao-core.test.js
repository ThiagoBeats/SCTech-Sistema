'use strict';
const test = require('node:test');
const assert = require('node:assert');
const V = require('../js/nfe-validacao-core.js');

const CH = '35261211222333000181550010000001231123456780';
const OUTRA = '35261211222333000181550010000009991123456781';
const M254 = 'Nota complementar (finalidade 2): informe a NF-e referenciada (rejeição 254).';
const M255 = 'Nota complementar (finalidade 2): informe exatamente uma NF-e referenciada (rejeição 255).';
const M321 = 'Devolução (finalidade 4): informe a NF-e referenciada; sem ela só são aceitos os CFOP 1.201, 1.202, 1.410, 1.411, 5.921 e 6.921 (rejeição 321).';
const M864 = 'Presencial fora do estabelecimento (indicador de presença 5): informe a NF-e ou a NF referenciada (rejeição 864).';
const M794 = 'Nota modelo 55 não aceita o indicador de presença 4 (NFC-e com entrega em domicílio) (rejeição 794).';
const M316 = 'Documento referenciado: a chave informada é a chave desta própria nota (rejeição 316).';
const nfe = c => ({ tipo: 'refNFe', chave: c || OUTRA });
const sig = c => ({ tipo: 'refNFeSig', chave: c || OUTRA });
const v = e => V.validarCruzadas(Object.assign({ finNFe: '1', indPres: '1', refs: [], cfops: ['5102'] }, e));

test('254/255: complementar sem referência e com mais de uma', () => {
    assert.deepStrictEqual(v({ finNFe: '2' }), [M254]);
    assert.deepStrictEqual(v({ finNFe: '2', refs: [nfe(), nfe(CH)] }), [M255]);
    assert.deepStrictEqual(v({ finNFe: '2', refs: [nfe(), { tipo: 'refNF' }] }), [M255]);
    assert.deepStrictEqual(v({ finNFe: '2', refs: [{ tipo: 'refNF' }] }), []);
    assert.deepStrictEqual(v({ finNFe: '2', refs: [nfe(), sig()] }), []);
    assert.deepStrictEqual(v({ finNFe: '2', refs: [nfe()] }), []);
    assert.deepStrictEqual(v({ finNFe: '2', refs: [sig()] }), []);
    assert.deepStrictEqual(v({ finNFe: '1', refs: [nfe(), nfe(CH)] }), []);
});

test('255: refNF modelo 02 dispensa a 254 mas não conta na 255 (NÃO CONFIRMADO)', () => {
    assert.deepStrictEqual(v({ finNFe: '2', refs: [nfe(), { tipo: 'refNF', mod: '02' }] }), []);
    assert.deepStrictEqual(v({ finNFe: '2', refs: [nfe(), { tipo: 'refNF', mod: '01' }] }), [M255]);
    assert.deepStrictEqual(v({ finNFe: '2', refs: [{ tipo: 'refNF', mod: '02' }] }), []);
});

test('321: devolução sem referência só com CFOP da lista', () => {
    assert.deepStrictEqual(v({ finNFe: '4', cfops: ['5102'] }), [M321]);
    for (const c of ['1201', '1.202', '1410', '1411', '5.921', '6921']) assert.deepStrictEqual(v({ finNFe: '4', cfops: [c] }), [], c);
    assert.deepStrictEqual(v({ finNFe: '4', cfops: ['5102', '5921'] }), []);
    assert.deepStrictEqual(v({ finNFe: '4', refs: [{ tipo: 'refCTe' }], cfops: ['5102'] }), []);
    assert.deepStrictEqual(v({ finNFe: '4', refs: [nfe()], cfops: ['5102'] }), []);
    assert.deepStrictEqual(v({ finNFe: '3', cfops: ['5102'] }), []);
    assert.deepStrictEqual(V.CFOP_DEV_SEM_REF, ['1201', '1202', '1410', '1411', '5921', '6921']);
});

test('864: presença 5 exige NF-e ou NF referenciada', () => {
    assert.deepStrictEqual(v({ indPres: '5' }), [M864]);
    for (const r of [nfe(), sig(), { tipo: 'refNF' }]) assert.deepStrictEqual(v({ indPres: '5', refs: [r] }), [], r.tipo);
    for (const t of ['refNFP', 'refECF', 'refCTe']) assert.deepStrictEqual(v({ indPres: '5', refs: [{ tipo: t }] }), [M864], t);
    assert.deepStrictEqual(v({ indPres: '1' }), []);
});

test('794: modelo 55 não aceita presença 4', () => {
    assert.deepStrictEqual(v({ indPres: '4' }), [M794]);
    for (const p of ['0', '1', '2', '3', '9', '']) assert.deepStrictEqual(v({ indPres: p }), [], p);
    assert.deepStrictEqual(v({ indPres: '5' }), [M864]);
});

test('316: referência com a chave da própria nota', () => {
    assert.deepStrictEqual(v({ chave: CH, refs: [nfe(CH)] }), [M316]);
    assert.deepStrictEqual(v({ chave: CH, refs: [sig(CH)] }), []);
    assert.deepStrictEqual(v({ chave: CH, refs: [{ tipo: 'refCTe', chave: CH }] }), []);
    assert.deepStrictEqual(v({ refs: [nfe(CH)] }), []);
    assert.deepStrictEqual(v({ chave: '', refs: [nfe('')] }), []);
    assert.deepStrictEqual(v({ chave: CH, refs: [nfe(OUTRA)] }), []);
});

test('ordem, acúmulo e entradas vazias', () => {
    assert.deepStrictEqual(v({ finNFe: '4', indPres: '4' }), [M321, M794]);
    assert.deepStrictEqual(V.validarCruzadas(undefined), []);
    assert.deepStrictEqual(V.validarCruzadas({}), []);
    assert.deepStrictEqual(V.validarCruzadas('x'), []);
});
