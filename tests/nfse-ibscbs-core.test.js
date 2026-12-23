'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/nfse-config-core.js');
const I = require('../js/nfse-ibscbs-core.js');
const CLASSES = require('../js/tabelas-fiscais/cclasstrib.js').itens;
const INDS = require('../js/tabelas-fiscais/cind_op.js').itens;

const F = (op, ib, nbs) => C.normalizar({ op_simples: op, servico: { c_trib_nac: '140101', c_nbs: nbs === undefined ? '101065000' : nbs }, ibscbs: ib });
const OK_IB = { cst: '000', c_class_trib: '000001', c_ind_op: '020201' };
const MSG_E0855 = 'Configuração fiscal: informe o CST, a classificação tributária (cClassTrib) e, se pedido, o indicador da operação (cIndOp) do IBS/CBS — obrigatório desde 01/10/2026 (rejeição E0855). Confirme com o contador.';
const MSG_E0855_SIMPLES = 'Configuração fiscal: o IBS/CBS passa a ser obrigatório também para o Simples Nacional a partir de 01/01/2027 (Ato Conjunto CGIBS/RFB 4/2026, §1º). Informe o CST, a classificação tributária (cClassTrib) e, se pedido, o indicador da operação (cIndOp) com o contador.';
const MSG_SIMPLES = 'Os campos do Simples para o IBS/CBS (NT 009, item 2.4) ainda não estão no leiaute publicado; a nota pode ser recusada. Confirme com o contador.';

test('avaliar: Regime Normal em 2026-10-01 sem configuração é obrigatório e bloqueia', () => {
    const r = I.avaliar({ fiscal: F('1', {}), dCompet: '2026-10-01' });
    assert.deepStrictEqual([r.obrigatorio, r.vai, r.grupo], [true, false, null]);
    assert.deepStrictEqual(r.erros, [MSG_E0855]);
});
test('avaliar: Regime Normal em 2026-09-30 sem configuração não vai e não bloqueia', () => {
    const r = I.avaliar({ fiscal: F('1', {}), dCompet: '2026-09-30' });
    assert.deepStrictEqual([r.obrigatorio, r.vai, r.erros, r.avisos], [false, false, [], []]);
});
test('avaliar: Regime Normal configurado em 2026-12-01 monta o grupo', () => {
    const r = I.avaliar({ fiscal: F('1', OK_IB), dCompet: '2026-12-01' });
    assert.strictEqual(r.vai, true);
    assert.deepStrictEqual(r.grupo, { cst: '000', cClassTrib: '000001', cIndOp: '020201' });
    assert.deepStrictEqual(r.erros, []);
});
test('avaliar: Simples e MEI sem configuração em 2026-12-01 não vão e não bloqueiam', () => {
    ['3', '2'].forEach(op => {
        const r = I.avaliar({ fiscal: F(op, {}), dCompet: '2026-12-01' });
        assert.deepStrictEqual([r.obrigatorio, r.vai, r.erros], [false, false, []]);
    });
});
test('avaliar: Simples configurado em 2026-12-01 vai', () => {
    const r = I.avaliar({ fiscal: F('3', OK_IB), dCompet: '2026-12-01' });
    assert.strictEqual(r.vai, true); assert.deepStrictEqual(r.avisos, []);
});
test('avaliar: Simples em 2027-01-01 avisa os campos do Simples (NT 009 2.4) e não bloqueia', () => {
    const r = I.avaliar({ fiscal: F('3', OK_IB), dCompet: '2027-01-01' });
    assert.ok(r.avisos.includes(MSG_SIMPLES)); assert.deepStrictEqual(r.erros, []); assert.strictEqual(r.vai, true);
    assert.ok(!I.avaliar({ fiscal: F('3', OK_IB), dCompet: '2026-12-31' }).avisos.includes(MSG_SIMPLES));
});
test('avaliar: Simples e MEI sem configuração: 2026-12-31 é opcional, 2027-01-01 é obrigatório e bloqueia (Ato Conjunto 4/2026 §1º)', () => {
    ['3', '2'].forEach(op => {
        const a = I.avaliar({ fiscal: F(op, {}), dCompet: '2026-12-31' });
        assert.deepStrictEqual([a.obrigatorio, a.vai, a.erros, a.avisos], [false, false, [], []]);
        const b = I.avaliar({ fiscal: F(op, {}), dCompet: '2027-01-01' });
        assert.deepStrictEqual([b.obrigatorio, b.vai, b.erros], [true, false, [MSG_E0855_SIMPLES]]);
        assert.deepStrictEqual(b.avisos, [MSG_SIMPLES]);
    });
    assert.match(MSG_E0855_SIMPLES, /01\/01\/2027.*contador/);
});
test('avaliar: competência de 2025-12-31 nunca leva o grupo (E0850)', () => {
    const r = I.avaliar({ fiscal: F('1', OK_IB), dCompet: '2025-12-31' });
    assert.deepStrictEqual([r.vai, r.grupo, r.erros], [false, null, []]);
    assert.deepStrictEqual(r.avisos, ['IBS/CBS não vai na nota: competência anterior a 01/01/2026 (rejeição E0850).']);
});
test('avaliar: CST ou cClassTrib com dígitos errados', () => {
    assert.deepStrictEqual(I.avaliar({ fiscal: F('1', { cst: '00', c_class_trib: '000001', c_ind_op: '020201' }), dCompet: '2026-12-01' }).erros, ['IBS/CBS: o CST precisa ter 3 dígitos.']);
    assert.deepStrictEqual(I.avaliar({ fiscal: F('1', { cst: '000', c_class_trib: '00001', c_ind_op: '020201' }), dCompet: '2026-12-01' }).erros, ['IBS/CBS: o cClassTrib precisa ter 6 dígitos.']);
});
test('avaliar: CST fora da tabela', () => {
    const r = I.avaliar({ fiscal: F('1', { cst: '999', c_class_trib: '999001', c_ind_op: '020201' }), dCompet: '2026-12-01' });
    assert.ok(r.erros.includes('IBS/CBS: o CST 999 não existe na tabela oficial (CST IBS/CBS).')); assert.strictEqual(r.vai, false);
});
test('avaliar: cClassTrib que não começa pelo CST (E0959)', () => {
    const r = I.avaliar({ fiscal: F('1', { cst: '000', c_class_trib: '200045', c_ind_op: '020201' }), dCompet: '2026-12-01' });
    assert.deepStrictEqual(r.erros, ['IBS/CBS: o cClassTrib 200045 não pertence ao CST 000 (rejeição E0959): os 3 primeiros dígitos precisam ser o CST.']);
});
test('avaliar: CST com ind_gIBSCBS 1 exige cIndOp (E0860)', () => {
    const r = I.avaliar({ fiscal: F('1', { cst: '000', c_class_trib: '000001', c_ind_op: '' }), dCompet: '2026-12-01' });
    assert.deepStrictEqual(r.erros, ['IBS/CBS: o CST 000 exige o indicador da operação (cIndOp) — rejeição E0860.']);
});
test('avaliar: CST 400 não admite cIndOp (E0859) e sem cIndOp vai', () => {
    const cc = CLASSES.find(i => i.cst === '400').codigo;
    const com = I.avaliar({ fiscal: F('1', { cst: '400', c_class_trib: cc, c_ind_op: '020201' }), dCompet: '2026-12-01' });
    assert.deepStrictEqual(com.erros, ['IBS/CBS: o CST 400 não admite o indicador da operação (cIndOp) — rejeição E0859.']);
    const sem = I.avaliar({ fiscal: F('1', { cst: '400', c_class_trib: cc, c_ind_op: '' }), dCompet: '2026-12-01' });
    assert.strictEqual(sem.vai, true); assert.strictEqual(sem.grupo.cIndOp, '');
});
test('avaliar: cIndOp fora da tabela da NFS-e', () => {
    const naoNfse = INDS.find(i => i.ind_nfse !== 'S').codigo;
    [ '999999', naoNfse ].forEach(c => {
        const r = I.avaliar({ fiscal: F('1', { cst: '000', c_class_trib: '000001', c_ind_op: c }), dCompet: '2026-12-01' });
        assert.deepStrictEqual(r.erros, ['IBS/CBS: o cIndOp ' + c + ' não existe na tabela de indicadores da NFS-e (Anexo VII).']);
    });
});
test('avaliar: sem NBS bloqueia (E0322)', () => {
    const r = I.avaliar({ fiscal: F('1', OK_IB, ''), dCompet: '2026-12-01' });
    assert.deepStrictEqual(r.erros, ['IBS/CBS: informe o código NBS do serviço (9 dígitos) em Serviço padrão — obrigatório quando a nota leva IBS/CBS (rejeição E0322).']);
    assert.strictEqual(r.vai, false);
});
test('avaliar: cClassTrib que exige gTribRegular bloqueia (E0965)', () => {
    const it = CLASSES.find(i => i.ind_gTribRegular === '1');
    const r = I.avaliar({ fiscal: F('1', { cst: it.cst, c_class_trib: it.codigo, c_ind_op: '020201' }), dCompet: '2026-12-01' });
    assert.ok(r.erros.includes('IBS/CBS: a classificação ' + it.codigo + ' exige informar a tributação regular (gTribRegular), que o SCTech ainda não monta; escolha outra classificação com o contador (rejeição E0965).'));
    assert.deepStrictEqual([r.vai, r.grupo], [false, null]);
});
test('avaliar: CST 510 (gDif) bloqueia (E0972)', () => {
    const it = CLASSES.find(i => i.cst === '510');
    const r = I.avaliar({ fiscal: F('1', { cst: '510', c_class_trib: it.codigo, c_ind_op: '020201' }), dCompet: '2026-12-01' });
    assert.ok(r.erros.includes('IBS/CBS: o CST 510 exige informar o diferimento (gDif), que o SCTech ainda não monta; escolha outro CST com o contador (rejeição E0972).'));
    assert.strictEqual(r.vai, false);
});
test('avaliar: cClassTrib com crédito presumido só avisa (cCredPres)', () => {
    const it = CLASSES.find(i => i.ind_gCredPresOper === '1' && i.ind_gTribRegular !== '1');
    const r = I.avaliar({ fiscal: F('1', { cst: it.cst, c_class_trib: it.codigo, c_ind_op: '020201' }), dCompet: '2026-12-01' });
    assert.ok(r.avisos.some(a => a.includes('(cCredPres)')));
    assert.ok(!r.erros.some(e => e.includes('cCredPres')));
});
test('avaliar: cClassTrib com ind_nfse 0 só avisa (E0958 NÃO CONFIRMADO)', () => {
    const r = I.avaliar({ fiscal: F('1', { cst: '000', c_class_trib: '000002', c_ind_op: '020201' }), dCompet: '2026-12-01' });
    assert.ok(r.avisos.some(a => a.includes('E0958') && a.includes('NÃO CONFIRMADO')));
    assert.deepStrictEqual(r.erros, []); assert.strictEqual(r.vai, true);
});
test('avaliar: cClassTrib fora da vigência só avisa', () => {
    const tabelas = {
        cst_ibscbs: { itens: [{ codigo: '000', ind_gIBSCBS: '1', ind_gDif: '0' }] },
        cclasstrib: { itens: [{ codigo: '000001', cst: '000', ind_nfse: '1', inicio: '2026-06-01', fim: '2026-08-31' }] },
        cind_op: { itens: [{ codigo: '020201', ind_nfse: 'S' }] }
    };
    const r = I.avaliar({ fiscal: F('1', OK_IB), dCompet: '2026-12-01', tabelas });
    assert.strictEqual(r.vai, true); assert.ok(r.avisos.some(a => a.includes('não está em vigor')));
});
test('avaliar: sem as tabelas nunca valida como certo', () => {
    const r = I.avaliar({ fiscal: F('1', OK_IB), dCompet: '2026-12-01', tabelas: {} });
    assert.strictEqual(r.vai, false);
    assert.ok(r.erros.includes('Não foi possível carregar a tabela CST IBS/CBS. Recarregue a página.'));
});
test('exigeCIndOp: true, false e null', () => {
    assert.strictEqual(I.exigeCIndOp('000'), true); assert.strictEqual(I.exigeCIndOp('400'), false); assert.strictEqual(I.exigeCIndOp('999'), null);
});
test('classesDoCst e cindOpsDaNfse só devolvem itens de NFS-e', () => {
    const cl = I.classesDoCst('000');
    assert.ok(cl.length > 0 && cl.every(i => i.cst === '000' && i.ind_nfse === '1'));
    assert.ok(!cl.some(i => i.codigo === '000002'));
    const ci = I.cindOpsDaNfse();
    assert.ok(ci.length > 0 && ci.every(i => i.ind_nfse === 'S'));
    assert.deepStrictEqual(I.DATAS, { inicio: '2026-01-01', obrigatorio_normal: '2026-10-01', simples: '2027-01-01' });
});
