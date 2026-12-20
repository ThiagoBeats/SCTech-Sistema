'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const rtc = require('../tools/tabelas-fiscais/gerar-rtc');

const CAB_CST = ['CST-IBS/CBS', 'Descrição CST-IBS/CBS', 'ind_gIBSCBS', 'ind_ gCredPresIBSZFM'];
const CAB_CLASS = ['CST-IBS/CBS', 'Descrição CST-IBS/CBS', 'cClassTrib', 'Nome cClassTrib', 'Descrição cClassTrib', 'Tipo de Alíquota', 'pRedIBS', 'pRedCBS',
    'ind_gTribRegular', 'ind_gCredPresOper', 'ind_gMonoPadrao', 'ind_gMonoReten', 'ind_gMonoRet', 'ind_gpBioDiferenca', 'ind_gEstornoCred',
    'tpRBSN', 'tpDoacao', 'dIniVig', 'dFimVig', 'indNFe', 'indNFCe'];
const CAB_CRED = ['cCredPres', 'Descrição', 'Apropria via NF?', 'Apropria via evento?', 'indDeduzCredPres', 'ind_gCBSCredPres', 'ind_gIBSCredPres',
    'dIniVigCBS', 'dFimVigCBS', 'dIniVigIBS', 'dFimVigIBS', 'indDecPag', 'indNFe', 'indNFCe', 'indCTe', 'indNFSe'];

function planilhas(linhasClass, cabClass) {
    return {
        'cClass 2026-09-01': [cabClass || CAB_CLASS].concat(linhasClass || [['000', 'Tributação integral', '000001', 'Nome <i>x</i>', 'Desc', 'Padrão', '0', '0', '0', '0', '0', '0', '0', '0', '0', '1', '2', '46023', '', '1', '0']]),
        'CST 2026-09-01': [CAB_CST, ['000', 'Tributação integral', '1', '0'], ['010', 'Alíquotas uniformes', '1', '0'], [null, 'Legenda:']],
        cCredPres: [CAB_CRED, ['01', 'Crédito', '0', '1', '', '1', '1', '46388', '', '46388', '', '1', '1', '0', '0', '1'],
            ['03', 'Resíduos', '0', '1', '', '1', '1', '46388', '', '46388', '47119', '1', '1', '0', '0', '0']]
    };
}

test('montar: cClassTrib valido, valores como publicados', () => {
    const r = rtc.montar(planilhas());
    assert.deepStrictEqual(r.cst_ibscbs.map(i => i.codigo), ['000', '010']);
    assert.strictEqual(r.cst_ibscbs[0].ind_gCredPresIBSZFM, '0');
    const c = r.cclasstrib[0];
    assert.strictEqual(c.codigo, '000001'); assert.strictEqual(c.cst, '000');
    assert.strictEqual(c.nome, 'Nome x');
    assert.strictEqual(c.ind_nfe, '1'); assert.strictEqual(c.ind_nfce, '0');
    assert.strictEqual(c.tp_rbsn, '1'); assert.strictEqual(c.ind_doacao, '2');
    assert.strictEqual(c.inicio, '2026-01-01'); assert.strictEqual(c.fim, undefined);
    assert.strictEqual(r.ccredpres[0].codigo, '01'); assert.strictEqual(r.ccredpres[0].inicio, '2027-01-01');
    assert.strictEqual(r.ccredpres[0].fim, undefined);
    assert.strictEqual(r.ccredpres[1].fim_ibs, '2029-01-01');
    assert.strictEqual(r.ccredpres[1].fim, undefined); // CBS sem fim: continua vigente
});

test('montar: cClassTrib diverge do CST -> erro', () => {
    const l = [['000', 'x', '010001', 'n', 'd', 'Padrão', '0', '0', '0', '0', '0', '0', '0', '0', '0', '1', '2', '46023', '', '1', '0']];
    assert.throws(() => rtc.montar(planilhas(l)), /CST/);
});

test('montar: coluna cClassTrib ausente -> erro nomeando a coluna', () => {
    const cab = CAB_CLASS.filter(c => c !== 'cClassTrib');
    assert.throws(() => rtc.montar(planilhas([], cab)), /cClassTrib/);
});

test('montar: aba ausente -> erro', () => {
    const p = planilhas(); delete p.cCredPres;
    assert.throws(() => rtc.montar(p), /cCredPres/);
});

test('gerar: fontes oficiais salvas geram as 3 tabelas coerentes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtc-'));
    const r = rtc.gerar({ dir });
    const cst = require(r.cst_ibscbs), cc = require(r.cclasstrib), cp = require(r.ccredpres);
    assert.ok(cst.itens.length >= 15 && cc.itens.length >= 100 && cp.itens.length >= 10);
    assert.ok(cc.itens.every(i => i.codigo.slice(0, 3) === i.cst && cst.itens.some(c => c.codigo === i.cst)));
    assert.ok(cc.itens.find(i => i.codigo === '000001') && cc.itens.every(i => /^[01]$/.test(i.ind_nfe)));
    assert.match(cc.meta.ato_ou_versao, /^Informe Técnico 2025\.002 v[\d.]+/);
    fs.rmSync(dir, { recursive: true, force: true });
});
