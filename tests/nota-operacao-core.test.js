'use strict';
const test = require('node:test');
const assert = require('node:assert');
const N = require('../js/nota-operacao-core.js');
const FE = require('../js/fiscal-empresa-core.js');

const CHAVE = '35261211222333000181550010000001231123456780';
const emp = (nat, pres) => ({ nfe: { natureza_operacao: nat, trib: { ind_pres: pres } } });
const venda = (extra) => Object.assign(N.padrao(emp('Venda de mercadoria', '0')), { indIEDest: '9' }, extra);
const tem = (erros, m) => assert.ok(erros.includes(m), m + ' em ' + JSON.stringify(erros));
const ctx = (extra) => Object.assign({ ie: '', dhEmi: '2026-12-21T10:00:00-03:00' }, extra);

test('padrao: venda usa natOp e indPres da empresa', () => {
    const op = N.padrao(emp('Venda de mercadoria', '0'));
    assert.deepStrictEqual([op.finNFe, op.tpNF, op.indFinal, op.natOp, op.indPres], ['1', '1', '1', 'Venda de mercadoria', '0']);
    assert.deepStrictEqual(op.nfref, []);
    assert.strictEqual(op.origem, null);
});

test('padrao: empresa sem nfe cai no padrao de hoje (indPres vazio, como normalizarNfe)', () => {
    const op = N.padrao({});
    assert.strictEqual(op.natOp, '');
    assert.strictEqual(op.indPres, FE.normalizarNfe({}).trib.ind_pres);
    assert.strictEqual(op.indPres, '');
});

test('padraoDeOrigem: devolucao', () => {
    const op = N.padraoDeOrigem({}, '4', { chave: CHAVE, tentativa_id: 't1', ide: { indFinal: '0', tpNF: '1' }, dest: { indIEDest: '9' } });
    assert.strictEqual(op.finNFe, '4');
    assert.strictEqual(op.tpNF, '0');
    assert.strictEqual(op.natOp, '');
    assert.strictEqual(op.indPres, '');
    assert.strictEqual(op.indFinal, '0');
    assert.strictEqual(op.indIEDest, '9');
    assert.deepStrictEqual(op.nfref, [{ tipo: 'refNFe', chave: CHAVE }]);
    assert.strictEqual(op.origem.chave, CHAVE);
    assert.strictEqual(op.origem.tentativa_id, 't1');
});

test('padraoDeOrigem: complementar e saida', () => {
    const o = { chave: CHAVE, tentativa_id: 't1', ide: { indFinal: '1' }, dest: { indIEDest: '1' } };
    assert.strictEqual(N.padraoDeOrigem({}, '2', o).tpNF, '1');
    assert.strictEqual(N.padraoDeOrigem({}, '3', o).tpNF, '1');
});

test('normalizar: aparado, nfref array e intermed objeto', () => {
    const op = N.normalizar({ natOp: '  x ', nfref: 'lixo', intermed: null, indPres: 3, origem: 'a' });
    assert.strictEqual(op.natOp, 'x');
    assert.deepStrictEqual(op.nfref, []);
    assert.deepStrictEqual(op.intermed, { cnpj: '', id: '' });
    assert.strictEqual(op.indPres, '3');
    assert.strictEqual(op.origem, null);
    assert.strictEqual(N.normalizar(null).finNFe, '');
});

test('indIEDest: derivacao', () => {
    assert.deepStrictEqual(N.indIEDestPermitidos('123456'), ['1']);
    assert.deepStrictEqual(N.indIEDestPermitidos('ISENTO'), ['2']);
    assert.deepStrictEqual(N.indIEDestPermitidos(''), ['2', '9']);
    assert.strictEqual(N.indIEDestPadrao(''), '9');
    assert.deepStrictEqual(N.indIEDestPermitidos('abc'), []);
});

test('validar: natureza obrigatoria e 60', () => {
    tem(N.validar(venda({ natOp: '' }), ctx()), 'Operação: informe a natureza da operação.');
    tem(N.validar(venda({ natOp: 'a'.repeat(61) }), ctx()), 'Operação: a natureza da operação pode ter até 60 caracteres.');
});

test('validar: finalidade 5 e 6', () => {
    tem(N.validar(venda({ finNFe: '5' }), ctx()), 'Finalidade 5 — Nota de crédito ainda não é gerada pelo sistema.');
    tem(N.validar(venda({ finNFe: '7' }), ctx()), 'Operação: finalidade inválida.');
});

test('validar: tpNF 0 so em devolucao', () => {
    const m = 'Operação: nota de entrada (tpNF 0) só vale para devolução.';
    tem(N.validar(venda({ tpNF: '0' }), ctx()), m);
    const ref = [{ tipo: 'refNFe', chave: CHAVE }];
    assert.ok(!N.validar(venda({ finNFe: '4', tpNF: '0', nfref: ref }), ctx()).includes(m));
    tem(N.validar(venda({ finNFe: '2', tpNF: '0', nfref: ref }), ctx()), m);
});

test('validar: indFinal', () => {
    tem(N.validar(venda({ indFinal: '' }), ctx()), 'Operação: escolha se o destinatário é consumidor final.');
    tem(N.validar(venda({ indFinal: '0', indIEDest: '9' }), ctx()), 'Operação: destinatário não contribuinte do ICMS precisa ser consumidor final.');
});

test('validar: indIEDest', () => {
    tem(N.validar(venda({ indIEDest: '9' }), ctx({ ie: '123456' })), 'Destinatário: com inscrição estadual informada, o indicador da IE é "1 — Contribuinte".');
    tem(N.validar(venda({ indIEDest: '1' }), ctx({ ie: '' })), 'Destinatário: contribuinte do ICMS precisa da inscrição estadual.');
    tem(N.validar(venda({ indIEDest: '9' }), ctx({ ie: 'ISENTO' })), 'Destinatário: com inscrição estadual "isento", o indicador da IE é "2 — Contribuinte isento".');
    assert.deepStrictEqual(N.validar(venda({ indIEDest: '1' }), ctx({ ie: '123456' })), []);
});

test('validar: indPres', () => {
    const m = 'Operação: escolha o indicador de presença.';
    tem(N.validar(venda({ indPres: '' }), ctx()), m);
    tem(N.validar(venda({ indPres: '7' }), ctx()), m);
});

test('validar: intermediador', () => {
    tem(N.validar(venda({ indPres: '2' }), ctx()), 'Operação: informe se houve intermediador (obrigatório para presença 2, 3, 4 ou 9).');
    tem(N.validar(venda({ indPres: '0', indIntermed: '0' }), ctx()), 'Operação: o intermediador só se informa nas presenças 2, 3, 4 ou 9.');
    tem(N.validar(venda({ indPres: '2', indIntermed: '1' }), ctx()), 'Intermediador: informe o CNPJ.');
    tem(N.validar(venda({ indPres: '2', indIntermed: '1', intermed: { cnpj: '11222333000180', id: 'LOJA-01' } }), ctx()), 'Intermediador: CNPJ inválido.');
    tem(N.validar(venda({ indPres: '2', indIntermed: '1', intermed: { cnpj: '11222333000181', id: 'a' } }), ctx()), 'Intermediador: informe o identificador cadastrado (2 a 60 caracteres).');
    const ok = N.validar(venda({ indPres: '2', indIntermed: '1', intermed: { cnpj: '11222333000181', id: 'LOJA-01' } }), ctx());
    assert.ok(!ok.some(m => m.startsWith('Intermediador') || m.includes('intermediador')), JSON.stringify(ok));
    assert.deepStrictEqual(N.validar(venda({ indPres: '2', indIntermed: '0' }), ctx()), []);
});

test('validar: dhSaiEnt', () => {
    tem(N.validar(venda({ dhSaiEnt: '2026-12-21T25:00' }), ctx()), 'Operação: data/hora de saída inválida.');
    tem(N.validar(venda({ dhSaiEnt: '2026-12-21T09:00' }), ctx()), 'Operação: a data/hora de saída não pode ser anterior à emissão.');
    assert.deepStrictEqual(N.validar(venda({ dhSaiEnt: '2026-12-21T11:00' }), ctx()), []);
});

test('validar: finalidade 2, 3 e 4 sem referencia', () => {
    tem(N.validar(venda({ finNFe: '4', tpNF: '0' }), ctx()), 'Operação: a finalidade 4 exige pelo menos uma nota referenciada.');
    const op = N.padraoDeOrigem({}, '4', { chave: CHAVE, tentativa_id: 't', ide: { indFinal: '1' }, dest: { indIEDest: '9' } });
    op.natOp = 'Devolução'; op.indPres = '0';
    assert.deepStrictEqual(N.validar(op, ctx()), []);
});

test('validar: venda completa sem erros', () => {
    assert.deepStrictEqual(N.validar(venda({ indIEDest: '9', indFinal: '1', indPres: '0' }), ctx()), []);
});
