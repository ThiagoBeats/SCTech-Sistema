'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/nota-ibs-item-core.js');

const DATA = '2026-12-17';
const vazioN = () => C.normalizar(undefined);
const com = (grupo, campos) => { const n = vazioN(); Object.assign(n[grupo], campos); return n; };
const v = (n, pede, fonte) => C.validar(n, { item: 2, pede, fonte: fonte || {}, data: DATA });

test('GRUPOS e COMPET_MINIMA (confere o minInclusive de TCompetApur no XSD)', () => {
    assert.deepStrictEqual(C.GRUPOS, ['estorno', 'transf', 'ajuste', 'zfm']);
    const xsd = fs.readFileSync(path.join(__dirname, '..', 'servidor', 'schemas', 'nfe', 'DFeTiposBasicos_v1.00.xsd'), 'utf8');
    const m = xsd.match(/<xs:simpleType name="TCompetApur">[\s\S]*?<xs:minInclusive value="([^"]+)"/);
    assert.strictEqual(C.COMPET_MINIMA, m[1]);
});

test('normalizar: sempre objetos de texto', () => {
    const vazio = { estorno: { vIBS: '', vCBS: '', dPerda: '' }, transf: { competApur: '', vIBS: '', vCBS: '' }, ajuste: { competApur: '', vIBS: '', vCBS: '' }, zfm: { competApur: '', vCredPres: '' }, devUF: { pDevTrib: '', vDevTrib: '' }, devMun: { pDevTrib: '', vDevTrib: '' }, devCBS: { pDevTrib: '', vDevTrib: '' }, redBC: { vRedBCIBS: '', vRedBCCBS: '' }, zfmCBS: { tpALCZFMCBS: '', nProcSuframa: '', pAliqEfetRegCBS: '', vTribRegCBS: '' }, bemUsado: { indBemMovelUsado: '' }, transicao: { indTransicao408: '' }, tribSN: { pIBSSN: '', vIBSSN: '', pCBSSN: '', vCBSSN: '' } };
    assert.deepStrictEqual(C.normalizar(undefined), vazio);
    const n = C.normalizar({ estorno: 5, transf: [], zfm: { vCredPres: 12 } });
    const esperado = JSON.parse(JSON.stringify(vazio)); esperado.zfm.vCredPres = '12';
    assert.deepStrictEqual(n, esperado);
    assert.strictEqual(C.normalizar({ transf: { vIBS: '  1,5 ', vCBS: {} } }).transf.vIBS, '1,5');
    assert.strictEqual(C.normalizar({ transf: { vCBS: {} } }).transf.vCBS, '');
    assert.strictEqual(C.vazio(C.normalizar(undefined)), true);
    assert.strictEqual(C.vazio(n), false);
    assert.strictEqual(C.grupoPreenchido(n, 'zfm'), true);
    assert.strictEqual(C.grupoPreenchido(n, 'estorno'), false);
});

test('centavos: casos', () => {
    assert.strictEqual(C.centavos('0'), 0);
    assert.strictEqual(C.centavos('0,00'), 0);
    assert.strictEqual(C.centavos('0,1'), 10);
    assert.strictEqual(C.centavos('1234,56'), 123456);
    assert.strictEqual(C.centavos('1234.5'), 123450);
    assert.strictEqual(C.centavos('9999999999999,99'), 999999999999999);
    for (const ruim of ['', '1.234,56', '-1', '1,234', 'abc', '12345678901234', '1,', ',5', undefined, null, 5]) {
        assert.strictEqual(C.centavos(ruim), null, String(ruim));
    }
});

test('validar: falta', () => {
    const r = v(vazioN(), ['estorno'], { estorno: 'cClassTrib 410030' });
    assert.deepStrictEqual(r, [
        'Item 2: estorno de crédito (gEstornoCred), exigido pelo cClassTrib 410030: informe o valor do IBS estornado (vIBSEstCred).',
        'Item 2: estorno de crédito (gEstornoCred), exigido pelo cClassTrib 410030: informe o valor da CBS estornada (vCBSEstCred).'
    ]);
    assert.deepStrictEqual(v(vazioN(), ['transf'], { transf: 'CST 800' }), [
        'Item 2: transferência de crédito (gTransfCred), exigido pelo CST 800: informe a competência da apuração (competApur).',
        'Item 2: transferência de crédito (gTransfCred), exigido pelo CST 800: informe o valor do IBS a transferir (vIBS).',
        'Item 2: transferência de crédito (gTransfCred), exigido pelo CST 800: informe o valor da CBS a transferir (vCBS).'
    ]);
    assert.deepStrictEqual(v(vazioN(), ['ajuste'], { ajuste: 'CST 811' }), [
        'Item 2: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe a competência da apuração (competApur).',
        'Item 2: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe o valor do IBS do ajuste (vIBS).',
        'Item 2: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe o valor da CBS do ajuste (vCBS).'
    ]);
    assert.deepStrictEqual(v(vazioN(), ['zfm'], { zfm: 'CST 810' }), [
        'Item 2: crédito presumido do IBS na ZFM (gCredPresIBSZFM), exigido pelo CST 810: informe a competência da apuração (competApur).',
        'Item 2: crédito presumido do IBS na ZFM (gCredPresIBSZFM), exigido pelo CST 810: informe o valor do crédito presumido (vCredPresIBSZFM).'
    ]);
    const dois = v(vazioN(), ['estorno', 'transf'], { estorno: 'cClassTrib 410030', transf: 'CST 800' });
    assert.strictEqual(dois.length, 5);
    assert.ok(dois[0].includes('gEstornoCred') && dois[2].includes('gTransfCred'));
});

test('validar: valor, competência e dPerda', () => {
    const f = { transf: 'CST 800', estorno: 'cClassTrib 410030' };
    const ok = { competApur: '2026-12', vIBS: '1', vCBS: '1' };
    assert.deepStrictEqual(v(com('transf', Object.assign({}, ok, { vIBS: '1.234,56' })), ['transf'], f),
        ['Item 2: transferência de crédito (gTransfCred): o valor do IBS a transferir (vIBS) deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.']);
    for (const c of ['2024-12', '2026-13', '2026-1', '202612']) {
        assert.deepStrictEqual(v(com('transf', Object.assign({}, ok, { competApur: c })), ['transf'], f),
            ['Item 2: transferência de crédito (gTransfCred): a competência da apuração (competApur) deve ser AAAA-MM, de 2025-01 em diante.'], c);
    }
    for (const c of ['2025-01', '2026-12']) assert.deepStrictEqual(v(com('transf', Object.assign({}, ok, { competApur: c })), ['transf'], f), [], c);
    const est = { vIBS: '1', vCBS: '1' };
    for (const d of ['2026-02-30', '2100-01-01', '1999-12-31', '2026-2-3', 'abc']) {
        assert.deepStrictEqual(v(com('estorno', Object.assign({}, est, { dPerda: d })), ['estorno'], f),
            ['Item 2: estorno de crédito (gEstornoCred): a data da perda (dPerda) deve ser uma data AAAA-MM-DD válida, de 2000 a 2099.'], d);
    }
    assert.deepStrictEqual(v(com('estorno', Object.assign({}, est, { dPerda: '2026-12-18' })), ['estorno'], f),
        ['Item 2: estorno de crédito (gEstornoCred): a data da perda (dPerda) não pode ser posterior à data da nota (17/12/2026).']);
    for (const d of ['2026-12-17', '2024-02-29', '']) assert.deepStrictEqual(v(com('estorno', Object.assign({}, est, { dPerda: d })), ['estorno'], f), [], d);
    assert.strictEqual(v(com('estorno', Object.assign({}, est, { dPerda: '2025-02-29' })), ['estorno'], f).length, 1);
    // vazio nunca vira 0; 0 e 0,00 valem
    assert.deepStrictEqual(v(com('estorno', { vIBS: '0', vCBS: '0,00' }), ['estorno'], f), []);
    assert.strictEqual(v(com('estorno', { vIBS: '0' }), ['estorno'], f).length, 1);
    for (const x of ['-1', '1,234', 'abc', '12345678901234']) assert.strictEqual(v(com('estorno', { vIBS: x, vCBS: '1' }), ['estorno'], f).length, 1, x);
});

test('validar: sobra', () => {
    const f = { cstClass: 'CST 811, cClassTrib 811001' };
    assert.deepStrictEqual(v(com('estorno', { vIBS: '1' }), [], f),
        ['Item 2: estorno de crédito (gEstornoCred): este item não pede este grupo (CST 811, cClassTrib 811001); apague os valores.']);
    assert.strictEqual(v(com('estorno', { vIBS: '1', vCBS: '2', dPerda: '2026-01-01' }), [], f).length, 1);
    assert.deepStrictEqual(v(vazioN(), [], f), []);
    const cheio = C.normalizar({ estorno: { vIBS: '1', vCBS: '0', dPerda: '2026-12-01' }, zfm: { competApur: '2026-11', vCredPres: '3,5' } });
    assert.deepStrictEqual(v(cheio, ['estorno', 'zfm'], { estorno: 'cClassTrib 410030', zfm: 'CST 810' }), []);
});

test('validar: sem data da nota não acusa dPerda posterior; data inválida idem', () => {
    const n = com('estorno', { vIBS: '1', vCBS: '1', dPerda: '2099-01-01' });
    assert.deepStrictEqual(C.validar(n, { item: 1, pede: ['estorno'], fonte: { estorno: 'cClassTrib 410030' } }), []);
    assert.deepStrictEqual(C.validar(n, { item: 1, pede: ['estorno'], fonte: { estorno: 'x' }, data: 'amanhã' }), []);
    assert.strictEqual(C.validar(n, { item: 1, pede: ['estorno'], fonte: { estorno: 'x' }, data: DATA }).length, 1);
});

test('validar: fonte, cstClass ou item ausentes nunca imprimem "undefined"', () => {
    const faltando = C.validar(vazioN(), { pede: ['estorno', 'transf'], fonte: {} }).concat(C.validar(com('zfm', { vCredPres: '1' }), { item: 3, pede: [] }), C.validar(vazioN(), { item: 2, pede: ['zfm'] }));
    assert.ok(faltando.length >= 5);
    faltando.forEach(m => { assert.ok(!/undefined|null|\(\)/.test(m), m); });
    assert.deepStrictEqual(C.validar(com('zfm', { vCredPres: '1' }), { item: 3, pede: [] }), ['Item 3: crédito presumido do IBS na ZFM (gCredPresIBSZFM): este item não pede este grupo; apague os valores.']);
    assert.ok(C.validar(vazioN(), { item: 2, pede: ['zfm'], fonte: {} }).includes('Item 2: crédito presumido do IBS na ZFM (gCredPresIBSZFM): informe a competência da apuração (competApur).'));
});

test('paraCalculo', () => {
    const n = C.normalizar({
        estorno: { vIBS: '1234,56', vCBS: '0' },
        transf: { competApur: '2026-11', vIBS: '1', vCBS: '2' },
        zfm: { competApur: '2026-12', vCredPres: '0,1' }
    });
    assert.deepStrictEqual(C.paraCalculo(n, ['estorno', 'zfm']), {
        estorno: { vIBS: 123456, vCBS: 0 },
        zfm: { competApur: '2026-12', vCredPres: 10 }
    });
    assert.ok(!('dPerda' in C.paraCalculo(n, ['estorno']).estorno));
    n.estorno.dPerda = '2026-12-01';
    assert.strictEqual(C.paraCalculo(n, ['estorno']).estorno.dPerda, '2026-12-01');
    assert.deepStrictEqual(C.paraCalculo(n, ['transf']), { transf: { competApur: '2026-11', vIBS: 100, vCBS: 200 } });
    assert.deepStrictEqual(C.paraCalculo(n, []), {});
});

// ---- 3c2b: grupos opcionais da reforma no item ----
const NOVOS = ['devUF', 'devMun', 'devCBS', 'redBC', 'zfmCBS', 'bemUsado', 'transicao', 'tribSN'];
const vN = (n, extra) => C.validar(n, Object.assign({ item: 2, pede: [], fonte: {}, data: DATA, geraGIBSCBS: true }, extra || {}));
const prefixo = 'Item 2: ';
const MSG_DIN = (nome, rot) => prefixo + nome + ': ' + rot + ' deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.';
const MSG_PCT = (nome, rot) => prefixo + nome + ': ' + rot + ' deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).';
const DEV = { devUF: 'devolução de tributo do IBS estadual (gDevTrib)', devMun: 'devolução de tributo do IBS municipal (gDevTrib)', devCBS: 'devolução de tributo da CBS (gDevTrib)' };

test('percentual: forma canônica', () => {
    const casos = { '7,5': '7.50', '12': '12', '0,1234': '0.1234', '007': '7', '0': '0', '1,2300': '1.23', ' 7,5 ': '7.50', '999,9999': '999.9999', '7.5': '7.50', '5,0': '5.00', '100': '100', '0,10': '0.10' };
    for (const [e, s] of Object.entries(casos)) assert.strictEqual(C.percentual(e), s, e);
});

test('percentual: formatos inválidos', () => {
    for (const ruim of ['1000', '1,23456', '-1', 'abc', '', ',5', '5,', '1,2,3', '1.234,5', undefined, null, 5]) assert.strictEqual(C.percentual(ruim), null, String(ruim));
});

test('normalizar: grupos novos', () => {
    assert.deepStrictEqual(C.GRUPOS, ['estorno', 'transf', 'ajuste', 'zfm']);
    assert.deepStrictEqual(C.GRUPOS_REFORMA, NOVOS);
    const vazioNovo = { devUF: { pDevTrib: '', vDevTrib: '' }, devMun: { pDevTrib: '', vDevTrib: '' }, devCBS: { pDevTrib: '', vDevTrib: '' }, redBC: { vRedBCIBS: '', vRedBCCBS: '' }, zfmCBS: { tpALCZFMCBS: '', nProcSuframa: '', pAliqEfetRegCBS: '', vTribRegCBS: '' }, bemUsado: { indBemMovelUsado: '' }, transicao: { indTransicao408: '' }, tribSN: { pIBSSN: '', vIBSSN: '', pCBSSN: '', vCBSSN: '' } };
    for (const x of [undefined, {}, null, 'lixo', [], { devUF: 5, redBC: [], zfmCBS: 'x' }]) {
        const n = C.normalizar(x);
        for (const g of NOVOS) assert.deepStrictEqual(n[g], vazioNovo[g], g);
        assert.strictEqual(C.vazio(n), true);
    }
    const n = C.normalizar({ devUF: { pDevTrib: ' 7,5 ', vDevTrib: 5 }, bemUsado: { indBemMovelUsado: 2 } });
    assert.strictEqual(n.devUF.pDevTrib, '7,5');
    assert.strictEqual(n.devUF.vDevTrib, '5');
    assert.strictEqual(n.bemUsado.indBemMovelUsado, '2');
    assert.strictEqual(C.vazio(n), false);
    assert.strictEqual(C.grupoPreenchido(n, 'devUF'), true);
    assert.strictEqual(C.grupoPreenchido(n, 'devMun'), false);
    assert.strictEqual(C.vazio(C.normalizar({ transicao: { indTransicao408: '1' } })), false);
    // tentativa antiga da 3c1 (sem as chaves novas) normaliza para vazio nos grupos novos
    const antigo = { estorno: { vIBS: '', vCBS: '', dPerda: '' }, transf: { competApur: '', vIBS: '', vCBS: '' }, ajuste: { competApur: '', vIBS: '', vCBS: '' }, zfm: { competApur: '', vCredPres: '' } };
    assert.strictEqual(C.vazio(C.normalizar(antigo)), true);
    assert.deepStrictEqual(C.normalizar(antigo).devCBS, { pDevTrib: '', vDevTrib: '' });
});

test('validar: gDevTrib', () => {
    for (const g of ['devUF', 'devMun', 'devCBS']) {
        assert.deepStrictEqual(vN(com(g, { pDevTrib: '5' })), [prefixo + DEV[g] + ': informe o valor devolvido (vDevTrib).'], g);
        assert.deepStrictEqual(vN(com(g, { vDevTrib: '0' })), [], g);
        assert.deepStrictEqual(vN(com(g, { pDevTrib: '5', vDevTrib: '1,5' })), [], g);
        assert.deepStrictEqual(vN(com(g, { vDevTrib: '1,234' })), [MSG_DIN(DEV[g], 'o valor devolvido (vDevTrib)')], g);
        assert.deepStrictEqual(vN(com(g, { pDevTrib: '1000', vDevTrib: '1' })), [MSG_PCT(DEV[g], 'o percentual devolvido (pDevTrib)')], g);
    }
    const n = vazioN();
    n.devCBS.pDevTrib = '1'; n.devUF.pDevTrib = '1'; n.devMun.pDevTrib = '1';
    assert.deepStrictEqual(vN(n), ['devUF', 'devMun', 'devCBS'].map(g => prefixo + DEV[g] + ': informe o valor devolvido (vDevTrib).'));
});

test('validar: gRedBC', () => {
    const MSG = 'Item 2: a redução da base (gRedBC) só vale com o indicador de bem móvel usado 2 ou 3.';
    for (const b of ['2', '3']) {
        const n = com('redBC', { vRedBCIBS: '1' }); n.bemUsado.indBemMovelUsado = b;
        assert.deepStrictEqual(vN(n), [], b);
        const m = com('redBC', { vRedBCCBS: '0' }); m.bemUsado.indBemMovelUsado = b;
        assert.deepStrictEqual(vN(m), [], b);
    }
    for (const b of ['1', '', '9']) {
        const n = com('redBC', { vRedBCIBS: '1', vRedBCCBS: '2' }); n.bemUsado.indBemMovelUsado = b;
        assert.deepStrictEqual(vN(n), [MSG], b);
    }
    const n = com('redBC', { vRedBCIBS: '-1' }); n.bemUsado.indBemMovelUsado = '2';
    assert.deepStrictEqual(vN(n), [MSG_DIN('a redução da base (gRedBC)', 'o valor da redução da base do IBS (vRedBCIBS)')]);
    const m = com('redBC', { vRedBCCBS: 'x' }); m.bemUsado.indBemMovelUsado = '3';
    assert.deepStrictEqual(vN(m), [MSG_DIN('a redução da base (gRedBC)', 'o valor da redução da base da CBS (vRedBCCBS)')]);
});

test('validar: gALCZFMCBS', () => {
    const G = 'a ZFM/ALC da CBS (gALCZFMCBS)';
    assert.deepStrictEqual(vN(com('zfmCBS', { nProcSuframa: '12345678' })), [
        'Item 2: ' + G + ': informe o tipo (tpALCZFMCBS).',
        'Item 2: ' + G + ': informe a alíquota efetiva sem a redução (pAliqEfetRegCBS).',
        'Item 2: ' + G + ': informe o valor sem a redução (vTribRegCBS).'
    ]);
    for (const tp of ['1', '2']) assert.deepStrictEqual(vN(com('zfmCBS', { tpALCZFMCBS: tp, pAliqEfetRegCBS: '7,5', vTribRegCBS: '10' })), [], tp);
    const ok = { tpALCZFMCBS: '1', pAliqEfetRegCBS: '7,5', vTribRegCBS: '10' };
    assert.deepStrictEqual(vN(com('zfmCBS', Object.assign({}, ok, { tpALCZFMCBS: '3' }))), ['Item 2: ' + G + ': o tipo (tpALCZFMCBS) deve ser 1 ou 2.']);
    const MSG_PROC = 'Item 2: ' + G + ': o número do processo na Suframa (nProcSuframa) deve ter de 8 a 12 caracteres, sem espaço no começo nem no fim.';
    for (const p of ['1234567', '1234567890123', ' 1234567', 'a'.repeat(7) + ' ']) assert.deepStrictEqual(vN(com('zfmCBS', Object.assign({}, ok, { nProcSuframa: p }))), [MSG_PROC], p);
    for (const p of ['12345678', '123456789012', '1234 5678']) assert.deepStrictEqual(vN(com('zfmCBS', Object.assign({}, ok, { nProcSuframa: p }))), [], p);
    assert.deepStrictEqual(vN(com('zfmCBS', Object.assign({}, ok, { pAliqEfetRegCBS: '1000' }))), [MSG_PCT(G, 'a alíquota efetiva sem a redução (pAliqEfetRegCBS)')]);
    assert.deepStrictEqual(vN(com('zfmCBS', Object.assign({}, ok, { vTribRegCBS: '-1' }))), [MSG_DIN(G, 'o valor sem a redução (vTribRegCBS)')]);
});

test('validar: indTransicao408 e validarProd: indBemMovelUsado', () => {
    assert.deepStrictEqual(vN(com('transicao', { indTransicao408: '1' })), []);
    for (const x of ['2', '0']) assert.deepStrictEqual(vN(com('transicao', { indTransicao408: x })), ['Item 2: o art. 408 (indTransicao408) só aceita o valor 1.'], x);
    const MSG = 'Item 2: o indicador de bem móvel usado (indBemMovelUsado) deve ser 1, 2 ou 3.';
    for (const x of ['1', '2', '3', '']) assert.deepStrictEqual(C.validarProd(com('bemUsado', { indBemMovelUsado: x }), { item: 2 }), [], x);
    for (const x of ['4', '0', 'a']) assert.deepStrictEqual(C.validarProd(com('bemUsado', { indBemMovelUsado: x }), { item: 2 }), [MSG], x);
    assert.deepStrictEqual(C.validarProd(undefined, { item: 2 }), []);
});

test('validar: item que não gera gIBSCBS', () => {
    const casos = {
        devUF: [{ pDevTrib: '1' }, 'a devolução de tributo do IBS estadual (gDevTrib)'],
        devMun: [{ vDevTrib: '1' }, 'a devolução de tributo do IBS municipal (gDevTrib)'],
        devCBS: [{ vDevTrib: '1' }, 'a devolução de tributo da CBS (gDevTrib)'],
        redBC: [{ vRedBCIBS: '1' }, 'a redução da base (gRedBC)'],
        transicao: [{ indTransicao408: '1' }, 'o art. 408 (indTransicao408)'],
        zfmCBS: [{ tpALCZFMCBS: '1' }, 'a ZFM/ALC da CBS (gALCZFMCBS)']
    };
    for (const [g, [campos, nome]] of Object.entries(casos)) {
        const msg = 'Item 2: este item não gera o grupo gIBSCBS do IBS/CBS; apague ' + nome + '.';
        assert.deepStrictEqual(vN(com(g, campos), { geraGIBSCBS: false }), [msg], g);
        assert.deepStrictEqual(vN(com(g, campos), { geraGIBSCBS: undefined }), [msg], g);
    }
    assert.deepStrictEqual(vN(com('bemUsado', { indBemMovelUsado: '2' }), { geraGIBSCBS: false }), []);
    assert.deepStrictEqual(vN(vazioN(), { geraGIBSCBS: false }), []);
    assert.deepStrictEqual(C.validar(vazioN(), { item: 2, pede: [] }), []);
});

test('temGrupoIbsCbs', () => {
    assert.strictEqual(C.temGrupoIbsCbs(com('bemUsado', { indBemMovelUsado: '2' })), false);
    assert.strictEqual(C.temGrupoIbsCbs(vazioN()), false);
    assert.strictEqual(C.temGrupoIbsCbs(undefined), false);
    assert.strictEqual(C.temGrupoIbsCbs(com('estorno', { vIBS: '1' })), false);
    for (const [g, c] of [['devUF', { pDevTrib: '1' }], ['devMun', { vDevTrib: '1' }], ['devCBS', { vDevTrib: '1' }], ['redBC', { vRedBCIBS: '1' }], ['zfmCBS', { tpALCZFMCBS: '1' }], ['transicao', { indTransicao408: '1' }]]) {
        assert.strictEqual(C.temGrupoIbsCbs(com(g, c)), true, g);
    }
});

test('paraCalculo: grupos novos', () => {
    const base = C.normalizar({ estorno: { vIBS: '1', vCBS: '2' } });
    assert.deepStrictEqual(C.paraCalculo(base, ['estorno']), { estorno: { vIBS: 100, vCBS: 200 } });
    const n = C.normalizar({
        devUF: { pDevTrib: '7,5', vDevTrib: '12,5' }, devMun: { vDevTrib: '0' }, devCBS: { pDevTrib: '0,1234', vDevTrib: '3' },
        redBC: { vRedBCCBS: '4,2' },
        zfmCBS: { tpALCZFMCBS: '2', pAliqEfetRegCBS: '007', vTribRegCBS: '9,99' },
        bemUsado: { indBemMovelUsado: '2' }, transicao: { indTransicao408: '1' }
    });
    assert.deepStrictEqual(C.paraCalculo(n, []), {
        devUF: { p: 7.5, v: 1250 }, devMun: { v: 0 }, devCBS: { p: 0.1234, v: 300 },
        redBC: { vRedBCCBS: 420 },
        zfmCBS: { tp: '2', pAliqEf: 7, vTrib: 999 },
        transicao: true, bemUsado: '2'
    });
    n.zfmCBS.nProcSuframa = '12345678'; n.redBC.vRedBCIBS = '1';
    const r = C.paraCalculo(n, []);
    assert.strictEqual(r.zfmCBS.nProc, '12345678');
    assert.deepStrictEqual(r.redBC, { vRedBCIBS: 100, vRedBCCBS: 420 });
    assert.deepStrictEqual(C.paraCalculo(vazioN(), []), {});
});
// ---------- 3c4: composição do Simples (gTribSN) ----------
const vS = (n, extra) => C.validar(n, Object.assign({ item: 2, pede: [], fonte: {}, data: DATA, geraGIBSCBS: true, temIbsCbs: true }, extra || {}));
const SN = 'Item 2: a composição do Simples Nacional (gTribSN): ';
const CBS_OK = { pCBSSN: '1,5', vCBSSN: '2' };

test('normalizar: tribSN', () => {
    const n = C.normalizar({ tribSN: { pIBSSN: ' 1,5 ', vIBSSN: 3, pCBSSN: {}, vCBSSN: '2' } });
    assert.deepStrictEqual(n.tribSN, { pIBSSN: '1,5', vIBSSN: '3', pCBSSN: '', vCBSSN: '2' });
    assert.strictEqual(C.vazio(n), false);
    assert.strictEqual(C.grupoPreenchido(n, 'tribSN'), true);
    assert.deepStrictEqual(C.GRUPOS, ['estorno', 'transf', 'ajuste', 'zfm']);
    assert.strictEqual(C.GRUPOS_REFORMA[C.GRUPOS_REFORMA.length - 1], 'tribSN');
    // tentativa antiga, sem o grupo
    const antigo = { estorno: { vIBS: '', vCBS: '', dPerda: '' }, devUF: { pDevTrib: '', vDevTrib: '' } };
    assert.strictEqual(C.vazio(C.normalizar(antigo)), true);
    assert.deepStrictEqual(C.normalizar(antigo).tribSN, { pIBSSN: '', vIBSSN: '', pCBSSN: '', vCBSSN: '' });
    assert.strictEqual(C.vazio(C.normalizar({ tribSN: 5 })), true);
});

test('validar: tribSN', () => {
    assert.deepStrictEqual(vS(com('tribSN', CBS_OK)), []);
    assert.deepStrictEqual(vS(com('tribSN', { pIBSSN: '0,1', vIBSSN: '0,5', pCBSSN: '0,9', vCBSSN: '1,5' })), []);
    assert.deepStrictEqual(vS(com('tribSN', { pCBSSN: '0', vCBSSN: '0' })), []);   // 0 e valido
    assert.deepStrictEqual(vS(com('tribSN', { pCBSSN: '1,5' })), [SN + 'informe o valor da CBS (vCBSSN).']);
    assert.deepStrictEqual(vS(com('tribSN', { vCBSSN: '1,5' })), [SN + 'informe o percentual da CBS (pCBSSN).']);
    assert.deepStrictEqual(vS(com('tribSN', { pIBSSN: '1' })), [SN + 'informe o percentual (pIBSSN) e o valor (vIBSSN) do IBS juntos, ou deixe os dois em branco.',
        SN + 'informe o percentual da CBS (pCBSSN).', SN + 'informe o valor da CBS (vCBSSN).']);
    assert.deepStrictEqual(vS(com('tribSN', Object.assign({ vIBSSN: '1' }, CBS_OK))), [SN + 'informe o percentual (pIBSSN) e o valor (vIBSSN) do IBS juntos, ou deixe os dois em branco.']);
    // formatos
    assert.deepStrictEqual(vS(com('tribSN', { pCBSSN: '1000', vCBSSN: '1' })), [SN + 'o percentual da CBS (pCBSSN) deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).']);
    assert.deepStrictEqual(vS(com('tribSN', { pCBSSN: '1', vCBSSN: '1,234' })), [SN + 'o valor da CBS (vCBSSN) deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.']);
    assert.deepStrictEqual(vS(com('tribSN', { pIBSSN: 'abc', vIBSSN: '-1', pCBSSN: '1', vCBSSN: '1' })), [
        SN + 'o percentual do IBS (pIBSSN) deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).',
        SN + 'o valor do IBS (vIBSSN) deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.']);
    // item que não emite o IBSCBS (mesmo com geraGIBSCBS verdadeiro: o teste é outro)
    const sem = 'Item 2: este item não gera o grupo IBSCBS do IBS/CBS; apague a composição do Simples Nacional (gTribSN).';
    assert.deepStrictEqual(vS(com('tribSN', CBS_OK), { temIbsCbs: false }), [sem]);
    assert.deepStrictEqual(vS(com('tribSN', CBS_OK), { temIbsCbs: undefined }), [sem]);
    assert.deepStrictEqual(C.validar(com('tribSN', CBS_OK), { item: 3, pede: [] }), [sem.replace('Item 2', 'Item 3')]);
    // não passa pelo teste do gIBSCBS: sem geraGIBSCBS (item 410) vale com temIbsCbs
    assert.deepStrictEqual(vS(com('tribSN', CBS_OK), { geraGIBSCBS: false }), []);
    assert.deepStrictEqual(vS(vazioN(), { temIbsCbs: false }), []);
});

test('temGrupoIbsCbs e temGrupoReforma com só tribSN', () => {
    assert.strictEqual(C.temGrupoIbsCbs(com('tribSN', { pCBSSN: '1' })), true);
    assert.strictEqual(C.temGrupoReforma(com('tribSN', { vIBSSN: '1' })), true);
    assert.strictEqual(C.temGrupoReforma(com('bemUsado', { indBemMovelUsado: '2' })), false);
});

test('paraCalculo: tribSN', () => {
    const n = C.normalizar({ tribSN: { pIBSSN: '7,5', vIBSSN: '12,34', pCBSSN: '0,1234', vCBSSN: '0,07' } });
    assert.deepStrictEqual(C.paraCalculo(n, []).tribSN, { ibs: { p: 7.5, v: 1234 }, cbs: { p: 0.1234, v: 7 } });
    const so = C.paraCalculo(C.normalizar({ tribSN: { pCBSSN: '5', vCBSSN: '0' } }), []);
    assert.deepStrictEqual(so.tribSN, { cbs: { p: 5, v: 0 } });
    assert.ok(!('ibs' in so.tribSN));
    assert.ok(!('tribSN' in C.paraCalculo(vazioN(), [])));
});

