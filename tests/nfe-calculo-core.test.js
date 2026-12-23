'use strict';
// Nucleo de calculo do ICMS (parte 2a): numeros conferidos a mao (op = 10000 centavos, qTrib = qCom = 1, salvo indicacao).
const test = require('node:test');
const assert = require('node:assert');
require('./tabelas-fiscais-teste.js').registrarTabelasDeTeste();
const C = require('../js/nfe-calculo-core.js');

const calc = (bloco, grupo, extra) => C.calcularIcms(bloco, Object.assign({ grupo, origem: '0', op: 10000, qTrib: 1, qCom: 1, vIPI: 0 }, extra || {}));
// confere os valores esperados (e que nao ha erro); `ausentes` lista tags que NAO podem existir
function ok(r, esperado, ausentes) {
    assert.deepStrictEqual(r.erros, []);
    for (const k of Object.keys(esperado)) assert.strictEqual(r.valores[k], esperado[k], k);
    for (const k of ausentes || []) assert.ok(!(k in r.valores), 'nao deveria ter ' + k);
    return r;
}

test('valorOperacao: valor - desconto + frete + seguro + outros', () => {
    assert.strictEqual(C.valorOperacao({ valor: 10000, frete: 500 }), 10500);
    assert.strictEqual(C.valorOperacao({ valor: 10000, desconto: 1000, frete: 500, seguro: 200, outros: 300 }), 10000);
    assert.strictEqual(C.valorOperacao({ valor: 10000 }), 10000);
});

test('ICMS00: modalidade 3, FCP sem vBCFCP, MVA, pauta e frete', () => {
    ok(calc({ cod: '00', mod_bc: '3', p_icms: '18' }, 'ICMS00'), { orig: '0', CST: '00', modBC: '3', vBC: 10000, pICMS: 18, vICMS: 1800 }, ['pFCP', 'vFCP']);
    ok(calc({ cod: '00', mod_bc: '3', p_icms: '18', p_fcp: '2' }, 'ICMS00'), { vBC: 10000, vICMS: 1800, pFCP: 2, vFCP: 200 }, ['vBCFCP']);
    ok(calc({ cod: '00', mod_bc: '0', p_mva: '20', p_icms: '18' }, 'ICMS00'), { vBC: 12000, vICMS: 2160 });
    ok(calc({ cod: '00', mod_bc: '1', v_pauta: '50,00', p_icms: '12' }, 'ICMS00', { qTrib: 3 }), { vBC: 15000, vICMS: 1800 });
    ok(calc({ cod: '00', mod_bc: '3', p_icms: '18' }, 'ICMS00', { op: C.valorOperacao({ valor: 10000, frete: 500 }) }), { vBC: 10500, vICMS: 1890 });
});

test('ICMS20: redução da base e desoneração (fora/dentro, base operação/reduzida)', () => {
    const base = { cod: '20', mod_bc: '3', p_red_bc: '50', p_icms: '18' };
    ok(calc(base, 'ICMS20'), { pRedBC: 50, vBC: 5000, vICMS: 900 }, ['vICMSDeson']);
    const des = (base_des, formula_des) => calc(Object.assign({ p_des: '12', mot_des: '9', base_des, formula_des }, base), 'ICMS20');
    ok(des('operacao', 'fora'), { vICMSDeson: 1200, motDesICMS: '9', vICMS: 900 });
    ok(des('reduzida', 'fora'), { vICMSDeson: 600, vICMS: 900 });
    ok(des('operacao', 'dentro'), { vICMSDeson: 1364, vICMS: 900 });
    ok(des('reduzida', 'dentro'), { vICMSDeson: 682, vICMS: 900 });
});

test('ICMS40: desoneração com e sem indDeduzDeson', () => {
    const b = { cod: '40', p_des: '12', base_des: 'operacao', formula_des: 'fora', mot_des: '7' };
    const com = ok(calc(Object.assign({ ind_deduz_des: '1' }, b), 'ICMS40'), { vICMSDeson: 1200, motDesICMS: '7', indDeduzDeson: '1' });
    assert.strictEqual(com.extras.deduzDeson, true);
    const sem = ok(calc(b, 'ICMS40'), { vICMSDeson: 1200, motDesICMS: '7' }, ['indDeduzDeson']);
    assert.strictEqual(sem.extras.deduzDeson, false);
    ok(calc({ cod: '41' }, 'ICMS40'), { orig: '0', CST: '41' }, ['vICMSDeson', 'motDesICMS']);
});

test('ICMS10: ST por MVA, FCP, FCP-ST e IPI', () => {
    const b = { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' };
    ok(calc(b, 'ICMS10'), { modBCST: '4', pMVAST: 40, vBCST: 14000, pICMSST: 18, vICMSST: 720 }, ['pFCPST', 'vBCFCP']);
    ok(calc(Object.assign({ p_fcp_st: '2' }, b), 'ICMS10'), { vBCFCPST: 14000, pFCPST: 2, vFCPST: 280 });
    ok(calc(Object.assign({ p_fcp: '1' }, b), 'ICMS10'), { vBCFCP: 10000, pFCP: 1, vFCP: 100 });
    ok(calc(b, 'ICMS10', { vIPI: 1000 }), { vBC: 10000, vBCST: 15400, vICMSST: 972 });
    ok(calc(Object.assign({ ipi_na_base: true }, b), 'ICMS10', { vIPI: 1000 }), { vBC: 11000, vICMS: 1980, vBCST: 15400, vICMSST: 792 });
});

test('ST: valor da operação, redução, MVA+redução, pauta, nunca negativo', () => {
    const p = { cod: '10', mod_bc: '3', p_icms: '18' };
    ok(calc(Object.assign({ mod_bc_st: '6', p_icms_st: '25' }, p), 'ICMS10'), { vBCST: 10000, vICMSST: 700 });
    ok(calc(Object.assign({ mod_bc_st: '6', p_icms_st: '25', p_red_bc_st: '20' }, p), 'ICMS10'), { pRedBCST: 20, vBCST: 8000, vICMSST: 200 });
    ok(calc(Object.assign({ mod_bc_st: '4', p_mva_st: '40', p_red_bc_st: '20', p_icms_st: '18' }, p), 'ICMS10'), { vBCST: 11200, vICMSST: 216 });
    ok(calc(Object.assign({ mod_bc_st: '5', v_pauta_st: '120,00', p_icms_st: '18' }, p), 'ICMS10', { op: 20000, qTrib: 2 }), { vBC: 20000, vICMS: 3600, vBCST: 24000, vICMSST: 720 });
    ok(calc(Object.assign({ mod_bc_st: '6', p_icms_st: '12' }, p), 'ICMS10'), { vBCST: 10000, vICMSST: 0 });
});

test('ICMS30 e SN201/SN202: ICMS próprio do ST vem de p_icms_proprio_st; SN201 tem crédito', () => {
    const st = { mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18', p_icms_proprio_st: '18' };
    ok(calc(Object.assign({ cod: '30' }, st), 'ICMS30'), { vBCST: 14000, vICMSST: 720 }, ['vICMS', 'vBC']);
    ok(calc(Object.assign({ cod: '201', p_cred_sn: '2.5' }, st), 'ICMSSN201'), { CSOSN: '201', vBCST: 14000, vICMSST: 720, pCredSN: 2.5, vCredICMSSN: 250 });
    ok(calc(Object.assign({ cod: '202' }, st), 'ICMSSN202'), { vICMSST: 720 }, ['vCredICMSSN']);
});

test('ICMS51: diferimento, FCP diferido e bloco vazio', () => {
    ok(calc({ cod: '51', mod_bc: '3', p_icms: '18', p_dif: '50' }, 'ICMS51'), { vBC: 10000, vICMSOp: 1800, pDif: 50, vICMSDif: 900, vICMS: 900 });
    ok(calc({ cod: '51', mod_bc: '3', p_icms: '18', p_dif: '50', p_fcp: '2', p_fcp_dif: '50' }, 'ICMS51'), { vBCFCP: 10000, pFCP: 2, vFCP: 200, pFCPDif: 50, vFCPDif: 100, vFCPEfet: 100 });
    const v = ok(calc({ cod: '51' }, 'ICMS51'), { orig: '0', CST: '51' });
    assert.deepStrictEqual(Object.keys(v.valores).sort(), ['CST', 'orig']);
});

test('ICMS60: ST retida (por qCom), FCP retido e base efetiva', () => {
    const b = { cod: '60', v_bc_st_ret_un: '40,00', p_st: '18', v_icms_substituto_un: '5,40', v_icms_st_ret_un: '7,20', p_fcp_st_ret: '2', p_red_bc_efet: '10', p_icms_efet: '18' };
    ok(calc(b, 'ICMS60', { op: 30000, qCom: 3 }), { vBCSTRet: 12000, pST: 18, vICMSSubstituto: 1620, vICMSSTRet: 2160, vBCFCPSTRet: 12000, pFCPSTRet: 2, vFCPSTRet: 240, pRedBCEfet: 10, vBCEfet: 27000, pICMSEfet: 18, vICMSEfet: 4860 });
    ok(calc({ cod: '60' }, 'ICMS60'), { orig: '0', CST: '60' }, ['vBCSTRet']);
});

test('Partilha (ICMSPart) e repasse (ICMSST)', () => {
    const b = { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18', grupo_especial: 'part', p_bc_op: '50', uf_st: 'SP' };
    ok(calc(b, 'ICMSPart'), { vBCST: 14000, vICMSST: 720, pBCOp: 50, UFST: 'SP' });
    const r = { cod: '60', grupo_especial: 'st_repasse', v_bc_st_ret_un: '40,00', p_st: '18', v_icms_substituto_un: '5,40', v_icms_st_ret_un: '7,20', v_bc_st_dest_un: '45,00', v_icms_st_dest_un: '8,10' };
    ok(calc(r, 'ICMSST', { op: 30000, qCom: 3 }), { vBCSTRet: 12000, vICMSSTRet: 2160, vBCSTDest: 13500, vICMSSTDest: 2430 });
});

test('Monofásico: 02, 53, 15 e 61 (por qTrib)', () => {
    ok(calc({ cod: '02', ad_rem: '1,2' }, 'ICMS02', { qTrib: 3 }), { qBCMono: 3, adRemICMS: 1.2, vICMSMono: 360 });
    ok(calc({ cod: '53', ad_rem: '1,2', p_dif_mono: '50' }, 'ICMS53', { qTrib: 3 }), { qBCMono: 3, adRemICMS: 1.2, vICMSMonoOp: 360, pDif: 50, vICMSMonoDif: 180, vICMSMono: 180 });
    ok(calc({ cod: '53' }, 'ICMS53'), { CST: '53' }, ['qBCMono', 'vICMSMono']);
    ok(calc({ cod: '15', ad_rem: '1,2', ad_rem_reten: '0,5' }, 'ICMS15', { qTrib: 3 }), { vICMSMono: 360, qBCMonoReten: 3, adRemICMSReten: 0.5, vICMSMonoReten: 150 }, ['pRedAdRem']);
    ok(calc({ cod: '15', ad_rem: '1,2', ad_rem_reten: '0,5', p_red_ad_rem: '10', mot_red_ad_rem: '1' }, 'ICMS15', { qTrib: 3 }), { vICMSMono: 360, pRedAdRem: 10, motRedAdRem: '1' });
    ok(calc({ cod: '61', ad_rem_ret: '0,5' }, 'ICMS61', { qTrib: 3 }), { qBCMonoRet: 3, adRemICMSRet: 0.5, vICMSMonoRet: 150 });
});

test('Simples Nacional: 101, 900 e CSOSN sem valores', () => {
    ok(calc({ cod: '101', p_cred_sn: '2.5' }, 'ICMSSN101'), { CSOSN: '101', pCredSN: 2.5, vCredICMSSN: 250 });
    ok(calc({ cod: '900', mod_bc: '3', p_icms: '18', p_cred_sn: '2' }, 'ICMSSN900'), { vBC: 10000, vICMS: 1800, vCredICMSSN: 200 });
    for (const cod of ['102', '103', '300', '400']) {
        const r = ok(calc({ cod }, 'ICMSSN102'), { orig: '0', CSOSN: cod });
        assert.deepStrictEqual(Object.keys(r.valores).sort(), ['CSOSN', 'orig']);
    }
    const r500 = ok(calc({ cod: '500' }, 'ICMSSN500'), { CSOSN: '500' });
    assert.deepStrictEqual(Object.keys(r500.valores).sort(), ['CSOSN', 'orig']);
});

test('erros: o cálculo não inventa valores', () => {
    const r = calc({ cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '5', p_icms_st: '18' }, 'ICMS10');
    assert.strictEqual(r.erros[0].codigo, 'campo_obrigatorio');
    assert.strictEqual(r.erros[0].campo, 'v_pauta_st');
    assert.ok(!('vBCST' in r.valores));
    const s = calc({ cod: '00', mod_bc: '3' }, 'ICMS00');
    assert.strictEqual(s.erros[0].campo, 'p_icms');
    assert.ok(!('vBC' in s.valores));
    const d = calc({ cod: '40', p_des: '12', mot_des: '7' }, 'ICMS40');
    assert.deepStrictEqual(d.erros.map(e => e.campo).sort(), ['base_des', 'formula_des']);
    const m = calc({ cod: '40', p_des: '12', base_des: 'operacao', formula_des: 'fora', mot_des: '12' }, 'ICMS40');
    assert.strictEqual(m.erros[0].codigo, 'formato');
    assert.strictEqual(m.erros[0].mensagem, 'ICMS: motivo da desoneração 12 não é aceito no CST 40.');
});

// ---------- Task 5: IPI, PIS/COFINS, DIFAL, operacao e item completo ----------
const ctx5 = extra => Object.assign({ op: 10000, qTrib: 1, vICMS: 0 }, extra || {});
const igual = (v, esperado) => { for (const k of Object.keys(esperado)) assert.strictEqual(v[k], esperado[k], k); };

test('IPI: alíquota, unidade, não tributado, selo e enquadramento', () => {
    let r = C.calcularIpi({ usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '10' }, ctx5());
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.grupo, 'IPITrib');
    igual(r.valores, { CST: '50', vBC: 10000, pIPI: 10, vIPI: 1000, cEnq: '999' });
    assert.ok(!('qUnid' in r.valores));
    r = C.calcularIpi({ usa: true, cst: '50', enq: '999', tipo: 'unid', v_unid: '1,50' }, ctx5({ qTrib: 3 }));
    assert.deepStrictEqual(r.erros, []);
    igual(r.valores, { qUnid: 3, vUnid: 1.5, vIPI: 450 });
    assert.ok(!('vBC' in r.valores));
    r = C.calcularIpi({ usa: true, cst: '01', enq: '999' }, ctx5());
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.grupo, 'IPINT');
    assert.deepStrictEqual(Object.keys(r.valores).sort(), ['CST', 'cEnq']);
    r = C.calcularIpi({ usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '10', c_selo: 'AB1', q_selo: '12', cnpj_prod: '12345678000195' }, ctx5());
    igual(r.valores, { cSelo: 'AB1', qSelo: '12', CNPJProd: '12345678000195' });
    assert.strictEqual(C.calcularIpi({ usa: false, cst: '50' }, ctx5()), null);
});

test('IPI: item legado (tipo vazio, alíquota preenchida) vale como alíquota; sem dados vira erro', () => {
    const r = C.calcularIpi({ usa: true, cst: '50', enq: '999', tipo: '', aliq: '5' }, ctx5());
    assert.deepStrictEqual(r.erros, []);
    igual(r.valores, { vBC: 10000, pIPI: 5, vIPI: 500 });
    const e = C.calcularIpi({ usa: true, cst: '50', enq: '999', tipo: '', aliq: '' }, ctx5());
    assert.strictEqual(e.erros[0].codigo, 'campo_obrigatorio');
    assert.ok(!('vIPI' in e.valores));
    assert.strictEqual(C.calcularIpi({ usa: true, cst: '', enq: '999' }, ctx5()).erros[0].campo, 'ipi.cst');
});

test('PIS/COFINS: alíquota, exclusão do ICMS da base', () => {
    let r = C.calcularPisCofins('PIS', { cst: '01', aliq: '1,65' }, ctx5());
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.grupo, 'PISAliq');
    igual(r.valores, { CST: '01', vBC: 10000, pPIS: 1.65, vPIS: 165 });
    r = C.calcularPisCofins('PIS', { cst: '01', aliq: '1,65', excluir_icms: true }, ctx5({ vICMS: 1800 }));
    igual(r.valores, { vBC: 8200, vPIS: 135 });
    r = C.calcularPisCofins('COFINS', { cst: '01', aliq: '7,6', excluir_icms: true }, ctx5({ vICMS: 1800 }));
    assert.strictEqual(r.grupo, 'COFINSAliq');
    igual(r.valores, { vBC: 8200, pCOFINS: 7.6, vCOFINS: 623 });
    r = C.calcularPisCofins('COFINS', { cst: '01', aliq: '7,6' }, ctx5({ vICMS: 1800 }));
    assert.strictEqual(r.valores.vCOFINS, 760);
    // exclusão marcada sem o ICMS calculado: erro, nunca zero
    r = C.calcularPisCofins('PIS', { cst: '01', aliq: '1,65', excluir_icms: true }, { op: 10000, qTrib: 1 });
    assert.strictEqual(r.erros[0].codigo, 'entrada_ausente');
    assert.ok(!('vPIS' in r.valores));
});

test('PIS/COFINS: quantidade, não tributado, Outr', () => {
    let r = C.calcularPisCofins('PIS', { cst: '03', v_aliq_prod: '0,50' }, ctx5({ qTrib: 3 }));
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.grupo, 'PISQtde');
    igual(r.valores, { qBCProd: 3, vAliqProd: 0.5, vPIS: 150 });
    for (const cst of ['04', '05', '06', '07', '08', '09']) {
        r = C.calcularPisCofins('PIS', { cst }, ctx5());
        assert.deepStrictEqual(r.erros, []);
        assert.deepStrictEqual(r.valores, { CST: cst });
    }
    r = C.calcularPisCofins('PIS', { cst: '99', tipo: 'aliq', aliq: 1.65 }, ctx5());
    assert.strictEqual(r.grupo, 'PISOutr');
    igual(r.valores, { vBC: 10000, pPIS: 1.65, vPIS: 165 });
    r = C.calcularPisCofins('PIS', { cst: '99', tipo: 'qtde', v_aliq_prod: '0,50' }, ctx5({ qTrib: 3 }));
    igual(r.valores, { qBCProd: 3, vAliqProd: 0.5, vPIS: 150 });
    assert.ok(!('vBC' in r.valores));
    r = C.calcularPisCofins('PIS', { cst: '99' }, ctx5());
    assert.strictEqual(r.erros[0].codigo, 'campo_obrigatorio');
    assert.deepStrictEqual(r.valores, { CST: '99' });
});

test('PISST e COFINSST: alíquota, quantidade, soma e base zero', () => {
    let r = C.calcularPisCofins('PIS', { cst: '01', aliq: '1,65', st: { usa: true, tipo: 'aliq', aliq: 1.65, ind_soma: '1' } }, ctx5());
    assert.deepStrictEqual(r.erros, []);
    igual(r.st.valores, { vBC: 10000, pPIS: 1.65, vPIS: 165, indSomaPISST: '1' });
    r = C.calcularPisCofins('PIS', { cst: '01', aliq: '1,65', st: { usa: true, tipo: 'aliq', aliq: 1.65, ind_soma: '0' } }, ctx5());
    assert.strictEqual(r.st.valores.indSomaPISST, '0');
    r = C.calcularPisCofins('PIS', { cst: '01', aliq: '1,65', st: { usa: true, tipo: 'aliq', aliq: 1.65, ind_soma: '' } }, ctx5());
    assert.ok(!('indSomaPISST' in r.st.valores));
    r = C.calcularPisCofins('COFINS', { cst: '01', aliq: '7,6', st: { usa: true, tipo: 'qtde', v_aliq_prod: '0,50', ind_soma: '1' } }, ctx5({ qTrib: 3 }));
    igual(r.st.valores, { qBCProd: 3, vAliqProd: 0.5, vCOFINS: 150, indSomaCOFINSST: '1' });
    assert.ok(!('vBC' in r.st.valores));
    r = C.calcularPisCofins('PIS', { cst: '01', aliq: '1,65', excluir_icms: true, st: { usa: true, tipo: 'aliq', aliq: 1.65 } }, ctx5({ vICMS: 10000 }));
    assert.ok(r.erros.some(e => e.codigo === 'campo_obrigatorio' && /ST/.test(e.mensagem)), JSON.stringify(r.erros));
    assert.ok(!('vPIS' in r.st.valores));
});

test('DIFAL: base única e dupla, FCP', () => {
    const bl = Object.assign({ p_icms_uf_dest: 18, p_icms_inter: '12.00', difal_base: 'unica' });
    let r = C.calcularDifal(bl, { op: 10000, vIPI: 0, ufDest: 'SP' });
    assert.deepStrictEqual(r.erros, []);
    igual(r.valores, { vBCUFDest: 10000, pICMSUFDest: 18, pICMSInter: '12.00', pICMSInterPart: 100, vICMSUFDest: 600, vICMSUFRemet: 0 });
    assert.ok(!('vFCPUFDest' in r.valores));
    r = C.calcularDifal(bl, { op: 10000, vIPI: 1000, ufDest: 'SP' });
    igual(r.valores, { vBCUFDest: 11000, vICMSUFDest: 660 });
    r = C.calcularDifal(Object.assign({}, bl, { p_fcp_uf_dest: 2 }), { op: 10000, vIPI: 0, ufDest: 'SP' });
    igual(r.valores, { vBCFCPUFDest: 10000, pFCPUFDest: 2, vFCPUFDest: 200 });
    r = C.calcularDifal(Object.assign({}, bl, { difal_base: 'dupla' }), { op: 10000, vIPI: 0, ufDest: 'SP' });
    igual(r.valores, { vBCUFDest: 10732, vICMSUFDest: 732, pICMSInterPart: 100, vICMSUFRemet: 0 });
    r = C.calcularDifal(Object.assign({}, bl, { difal_base: 'dupla', p_fcp_uf_dest: 2 }), { op: 10000, vIPI: 0, ufDest: 'SP' });
    assert.strictEqual(r.valores.vFCPUFDest, 215);
    r = C.calcularDifal({ p_icms_uf_dest: 18, p_icms_inter: '12', difal_base: 'unica' }, { op: 10000, vIPI: 0, ufDest: 'SP' });
    assert.strictEqual(r.valores.pICMSInter, '12.00');
    r = C.calcularDifal({ p_icms_uf_dest: 18, p_icms_inter: '10', difal_base: 'unica' }, { op: 10000, vIPI: 0, ufDest: 'SP' });
    assert.strictEqual(r.erros[0].codigo, 'formato');
});

test('operacao, exigeDifal e escolherBloco', () => {
    assert.deepStrictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'SP', ie: '' }), { idDest: '1', indFinal: '1', indIEDest: '9', tpNF: '1' });
    assert.deepStrictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: 'ISENTO' }), { idDest: '2', indFinal: '1', indIEDest: '2', tpNF: '1' });
    assert.deepStrictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: 'Isento' }).indIEDest, '2');
    assert.strictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: '123.456' }).indIEDest, '1');
    assert.strictEqual(C.exigeDifal({ idDest: '2', indFinal: '1', indIEDest: '9' }), true);
    assert.strictEqual(C.exigeDifal({ idDest: '2', indFinal: '1', indIEDest: '1' }), false);
    assert.strictEqual(C.exigeDifal({ idDest: '1', indFinal: '1', indIEDest: '9' }), false);
    const p = { icms: { cod: '00' }, icms_inter: { cod: '' }, icms_uf: { SP: { cod: '20' } } };
    const inter = { idDest: '2', indFinal: '1', indIEDest: '9' }, interna = { idDest: '1', indFinal: '1', indIEDest: '9' };
    assert.strictEqual(C.escolherBloco(p, inter, 'SP').origem, 'uf');
    assert.strictEqual(C.escolherBloco(p, inter, 'SP').bloco.cod, '20');
    assert.strictEqual(C.escolherBloco(p, inter, 'RJ').origem, 'interno');
    const p2 = { icms: { cod: '00' }, icms_inter: { cod: '10' }, icms_uf: { SP: { cod: '20' } } };
    assert.strictEqual(C.escolherBloco(p2, inter, 'RJ').origem, 'interestadual');
    assert.strictEqual(C.escolherBloco(p2, inter, 'RJ').bloco.cod, '10');
    assert.strictEqual(C.escolherBloco(p2, inter, 'SP').bloco.cod, '20');
    assert.strictEqual(C.escolherBloco(p2, interna, 'SP').origem, 'interno');
    assert.strictEqual(C.escolherBloco(p2, interna, 'SP').bloco.cod, '00');
});

test('qTrib: fator de conversão', () => {
    const prod = { unidade: 'UN', unidade_trib: 'M2', fator_trib: '2,5' };
    assert.strictEqual(C.qTrib({ quantidade: 4 }, prod), 10);
    assert.strictEqual(C.qTrib({ quantidade: 4 }, { unidade: 'UN', unidade_trib: 'UN' }), 4);
    assert.ok(Number.isNaN(C.qTrib({ quantidade: 4 }, { unidade: 'UN', unidade_trib: 'M2', fator_trib: '' })));
});

// produto completo para calcularItem
const prodItem = extra => Object.assign({
    unidade: 'UN', unidade_trib: 'UN', origem: '0',
    icms: { cod: '00', mod_bc: '3', p_icms: '18' }, icms_inter: { cod: '' }, icms_uf: {},
    ipi: { usa: false }, pis: { cst: '01', aliq: '1,65' }, cofins: { cst: '01', aliq: '7,6' }
}, extra || {});
const OPI = { idDest: '1', indFinal: '1', indIEDest: '9' };
const item = (produto, over) => C.calcularItem(Object.assign({ linha: { valor: 10000, quantidade: 1 }, produto, regime: 'normal', op: OPI, ufDest: 'SP' }, over || {}));

test('calcularItem: ICMS, IPI, PIS/COFINS e somas', () => {
    const r = item(prodItem({ ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '10' } }));
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.op, 10000);
    assert.strictEqual(r.qCom, 1);
    assert.strictEqual(r.qTrib, 1);
    assert.strictEqual(r.origemBloco, 'interno');
    assert.strictEqual(r.icms.grupo, 'ICMS00');
    assert.strictEqual(r.ipi.valores.vIPI, 1000);
    assert.strictEqual(r.pis.valores.vPIS, 165);
    assert.strictEqual(r.pisst, null);
    assert.strictEqual(r.ufdest, null);
    igual(r.somas, { vBC: 10000, vICMS: 1800, vIPI: 1000, vPIS: 165, vCOFINS: 760, vST: 0, vICMSDeson: 0, vICMSDesonDeduz: 0, vPISSTsoma: 0, vCOFINSSTsoma: 0 });
});

test('calcularItem: ICMS10 com IPI soma vBCST e vST; desoneração que deduz', () => {
    const p = prodItem({
        ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '10' },
        icms: { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' }
    });
    const r = item(p);
    assert.deepStrictEqual(r.erros, []);
    igual(r.somas, { vBCST: 15400, vST: 972 });
    const d = item(prodItem({ icms: { cod: '40', p_des: '12', mot_des: '7', base_des: 'operacao', formula_des: 'fora', ind_deduz_des: '1' } }));
    assert.deepStrictEqual(d.erros, []);
    igual(d.somas, { vICMSDeson: 1200, vICMSDesonDeduz: 1200 });
    const n = item(prodItem({ icms: { cod: '40', p_des: '12', mot_des: '7', base_des: 'operacao', formula_des: 'fora' } }));
    igual(n.somas, { vICMSDeson: 1200, vICMSDesonDeduz: 0 });
});

test('calcularItem: PIS/COFINS excluem o vICMS e somam o ST', () => {
    const r = item(prodItem({
        pis: { cst: '01', aliq: '1,65', excluir_icms: true, st: { usa: true, tipo: 'aliq', aliq: 1.65, ind_soma: '1' } },
        cofins: { cst: '01', aliq: '7,6', excluir_icms: true, st: { usa: true, tipo: 'qtde', v_aliq_prod: '0,50', ind_soma: '0' } }
    }), { linha: { valor: 10000, quantidade: 3 } });
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.pis.valores.vBC, 8200);
    assert.strictEqual(r.pisst.valores.vPIS, 135);
    assert.strictEqual(r.cofinsst.valores.vCOFINS, 150);
    igual(r.somas, { vPISSTsoma: 135, vCOFINSSTsoma: 0 });
});

test('calcularItem: DIFAL só quando a operação exige; sem DIFAL é erro', () => {
    const inter = { idDest: '2', indFinal: '1', indIEDest: '9' };
    let r = item(prodItem(), { op: inter });
    const e = r.erros.find(x => x.codigo === 'difal_ausente');
    assert.ok(e);
    assert.strictEqual(e.mensagem, 'informe o DIFAL para a UF de destino SP.');
    assert.strictEqual(r.ufdest, null);
    const comDifal = prodItem({ icms: { cod: '00', mod_bc: '3', p_icms: '12', p_icms_uf_dest: 18, p_icms_inter: '12.00', difal_base: 'unica', p_fcp_uf_dest: '2' } });
    r = item(comDifal, { op: inter });
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ufdest.valores.vICMSUFDest, 600);
    igual(r.somas, { vICMSUFDest: 600, vFCPUFDest: 200, vICMSUFRemet: 0 });
    r = item(comDifal, { op: { idDest: '2', indFinal: '1', indIEDest: '1' } });
    assert.strictEqual(r.ufdest, null);
    assert.deepStrictEqual(r.erros, []);
});

test('calcularItem: fator da unidade tributável e crédito presumido', () => {
    const f = item(prodItem({ unidade_trib: 'M2' }));
    assert.strictEqual(f.erros[0].codigo, 'fator_trib');
    const ok2 = item(prodItem({ unidade_trib: 'M2', fator_trib: '2,5' }), { linha: { valor: 10000, quantidade: 4 } });
    assert.deepStrictEqual(ok2.erros, []);
    assert.strictEqual(ok2.qCom, 4);
    assert.strictEqual(ok2.qTrib, 10);
    const g = item(prodItem({ icms: { cod: '00', mod_bc: '3', p_icms: '18', cbenef: 'ABC12345', gcred: [{ codigo: 'SP000001', p: '2' }] } }));
    assert.deepStrictEqual(g.erros, []);
    assert.strictEqual(g.prod.cBenef, 'ABC12345');
    assert.deepStrictEqual(g.prod.gCred, [{ cCredPresumido: 'SP000001', pCredPresumido: 2, vCredPresumido: 200 }]);
    const s = item(prodItem({ icms: { cod: '40', gcred: [{ codigo: 'SP000001', p: '2' }] } }));
    assert.strictEqual(s.erros[0].codigo, 'gcred_sem_base');
});

test('calcularItem: erro numa parte não alimenta somas nem as partes seguintes', () => {
    const r = item(prodItem({ icms: { cod: '00', mod_bc: '3' }, ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '' } }));
    assert.ok(r.erros.length >= 2);
    assert.strictEqual(r.somas.vICMS, 0);
    assert.strictEqual(r.somas.vIPI, 0);
    assert.strictEqual(r.somas.vBC, 0);
    assert.strictEqual(r.somas.vPIS, 165);
});

// ---------- Task 8: totais ----------
const pA = extra => prodItem(Object.assign({
    icms: { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18', p_fcp_st: '2' },
    ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '10' },
    pis: { cst: '04' }, cofins: { cst: '04' }
}, extra || {}));
const pB = extra => prodItem(Object.assign({
    icms: { cod: '40', p_des: '12', base_des: 'operacao', formula_des: 'fora', mot_des: '7', ind_deduz_des: '1' },
    pis: { cst: '04' }, cofins: { cst: '04' }
}, extra || {}));
const linhaT = (produto, linha, over) => {
    const l = Object.assign({ valor: 10000, quantidade: 1 }, linha || {});
    const calculo = C.calcularItem(Object.assign({ linha: l, produto, regime: 'normal', op: OPI, ufDest: 'SP' }, over || {}));
    assert.deepStrictEqual(calculo.erros, []);
    return { valor: l.valor, desconto: l.desconto, frete: l.frete, seguro: l.seguro, outros: l.outros, calculo };
};
const pSem = extra => prodItem(Object.assign({ pis: { cst: '04' }, cofins: { cst: '04' } }, extra || {}));
const A = (extra, linha) => linhaT(pA(extra), Object.assign({ valor: 10000 }, linha));
const B = extra => linhaT(pB(extra), { valor: 20000, desconto: 2000 });

test('totais: dois itens, vNF = 30000 - 2000 - 2160 + 972 + 308 + 1000', () => {
    const t = C.totais([A(), B()]);
    assert.deepStrictEqual({ vBC: t.vBC, vICMS: t.vICMS, vICMSDeson: t.vICMSDeson, vFCP: t.vFCP, vBCST: t.vBCST, vST: t.vST, vFCPST: t.vFCPST, vFCPSTRet: t.vFCPSTRet },
        { vBC: 10000, vICMS: 1800, vICMSDeson: 2160, vFCP: 0, vBCST: 15400, vST: 972, vFCPST: 308, vFCPSTRet: 0 });
    assert.deepStrictEqual({ vProd: t.vProd, vFrete: t.vFrete, vSeg: t.vSeg, vDesc: t.vDesc, vII: t.vII, vIPI: t.vIPI, vIPIDevol: t.vIPIDevol, vPIS: t.vPIS, vCOFINS: t.vCOFINS, vOutro: t.vOutro, vNF: t.vNF },
        { vProd: 30000, vFrete: 0, vSeg: 0, vDesc: 2000, vII: 0, vIPI: 1000, vIPIDevol: 0, vPIS: 0, vCOFINS: 0, vOutro: 0, vNF: 28120 });
    assert.strictEqual(t.temUFDest, false);
    assert.strictEqual(t.temMono, false);
});

test('totais: desoneração que não deduz fica no vICMSDeson mas não sai do vNF', () => {
    const t = C.totais([A(), B({ icms: { cod: '40', p_des: '12', base_des: 'operacao', formula_des: 'fora', mot_des: '7' } })]);
    assert.strictEqual(t.vICMSDeson, 2160);
    assert.strictEqual(t.vNF, 30280);
});

test('totais: PIS ST soma no vNF só com indSomaPISST 1; vPIS do total não muda', () => {
    const st = ind => A({ pis: { cst: '04', st: { usa: true, tipo: 'aliq', aliq: '1.65', ind_soma: ind } } });
    let t = C.totais([st('1'), B()]);
    assert.strictEqual(t.vNF, 28285);
    assert.strictEqual(t.vPIS, 0);
    t = C.totais([st('0'), B()]);
    assert.strictEqual(t.vNF, 28120);
});

test('totais: frete do item entra no vNF e na base do ICMS', () => {
    const icms00 = { cod: '00', mod_bc: '3', p_icms: '18' };
    // sem IPI: o vNF sobe exatamente o frete
    const semIpi = f => linhaT(pA({ icms: icms00, ipi: { usa: false } }), { valor: 10000, frete: f });
    const t = C.totais([semIpi(500), B()]);
    assert.strictEqual(t.vFrete, 500);
    assert.strictEqual(t.vBC, 10500);
    assert.strictEqual(t.vICMS, 1890);
    assert.strictEqual(t.vNF - C.totais([semIpi(0), B()]).vNF, 500);
    // com IPI de 10%: o frete entra na base do IPI (op 10500), por isso vIPI 1050 e o vNF sobe 550
    const ipi = f => linhaT(pA({ icms: icms00 }), { valor: 10000, frete: f });
    const u = C.totais([ipi(500), B()]);
    assert.strictEqual(u.vIPI, 1050);
    assert.strictEqual(u.vNF, 30000 - 2000 - 2160 + 500 + 1050);
});

test('totais: DIFAL soma e marca temUFDest; repasse de ST fica fora', () => {
    const inter = { idDest: '2', indFinal: '1', indIEDest: '9' };
    const comDifal = prodItem({ icms: { cod: '00', mod_bc: '3', p_icms: '12', p_icms_uf_dest: 18, p_icms_inter: '12.00', difal_base: 'unica', p_fcp_uf_dest: '2' } });
    const t = C.totais([linhaT(comDifal, {}, { op: inter })]);
    assert.strictEqual(t.temUFDest, true);
    assert.strictEqual(t.vICMSUFDest, 600);
    assert.strictEqual(t.vFCPUFDest, 200);
    assert.strictEqual(t.vICMSUFRemet, 0);
    const rep = linhaT(prodItem({ icms: { cod: '41', bc_st_dest: 5000, v_icms_st_dest: 900 } }), {});
    const tr = C.totais([rep]);
    assert.strictEqual(tr.vBCST, 0);
    assert.strictEqual(tr.vST, 0);
    assert.strictEqual(tr.temUFDest, false);
});

test('totais: lista vazia e linhas sem cálculo dão zeros', () => {
    const t = C.totais([]);
    assert.strictEqual(t.vNF, 0);
    assert.strictEqual(C.totais([{ valor: 500 }]).vNF, 500);
});

test('totais: vSeg, vOutro e COFINS ST (indSomaCOFINSST 1) entram no vNF', () => {
    const base0 = C.totais([linhaT(pSem(), { valor: 20000, desconto: 2000 })]).vNF;
    const t = C.totais([linhaT(pSem(), { valor: 20000, desconto: 2000, seguro: 300, outros: 70 })]);
    assert.strictEqual(t.vSeg, 300);
    assert.strictEqual(t.vOutro, 70);
    assert.strictEqual(t.vNF - base0, 370);
    const cof = ind => linhaT(pSem({ cofins: { cst: '04', st: { usa: true, tipo: 'aliq', aliq: '7.6', ind_soma: ind } } }), { valor: 20000, desconto: 2000 });
    assert.strictEqual(C.totais([cof('1')]).vNF - base0, 1368);
    assert.strictEqual(C.totais([cof('0')]).vNF - base0, 0);
    assert.strictEqual(C.totais([cof('1')]).vCOFINS, 0);
});

test('I4: desoneracao do ST usa formula_des_st (vICMSSTDeson); produto antigo cai na formula_des', () => {
    const base = { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '6', p_icms_st: '18', p_des_st: '10', mot_des_st: '9' };
    ok(calc(Object.assign({ formula_des_st: 'fora' }, base), 'ICMS10'), { vBCST: 10000, vICMSSTDeson: 1000, motDesICMSST: '9' });
    ok(calc(Object.assign({ formula_des_st: 'dentro' }, base), 'ICMS10'), { vICMSSTDeson: 1111 });
    // produto antigo (so formula_des preenchida): a formula antiga vale para o ST
    ok(calc(Object.assign({ formula_des: 'fora' }, base), 'ICMS10'), { vICMSSTDeson: 1000 });
    // a formula_des_st manda quando as duas existem
    ok(calc(Object.assign({ formula_des: 'fora', formula_des_st: 'dentro' }, base), 'ICMS10'), { vICMSSTDeson: 1111 });
    // nenhuma das duas: erro apontando a formula do ST (que o contador consegue preencher)
    const r = calc(base, 'ICMS10');
    assert.deepStrictEqual(r.erros.map(e => e.campo), ['formula_des_st']);
    assert.match(r.erros[0].mensagem, /Fórmula da desoneração do ST \(vICMSSTDeson\)/);
    // so a formula do ST, sem percentual e motivo: erro de percentual/motivo, sem calcular
    const so = calc({ cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '6', p_icms_st: '18', formula_des_st: 'fora' }, 'ICMS10');
    assert.deepStrictEqual(so.erros.map(e => e.campo).sort(), ['mot_des_st', 'p_des_st']);
});

// ---------------------------------------------------------------- IBS/CBS por item (NF-e parte 2b, Task 3). Operacao 1000,00 = 100000 centavos
const PF = require('../js/produtos-fiscais-core.js');
const EMP = { p_ibs_uf: '0,1', p_ibs_mun: '0', p_cbs: '0,9' };
const ibsCalc = (b, extra, data) => C.calcularIbsCbs({ linha: { valor: 100000, quantidade: 1 }, produto: { ibscbs: b }, aliq: EMP, data: data });
const ibsOk = (b, extra, data) => { const r = ibsCalc(b, extra, data); assert.deepStrictEqual(r.erros, []); return r; };

test('ibscbs: 000/000001', () => {
    const r = ibsOk({ cst: '000', cclasstrib: '000001' });
    assert.strictEqual(r.grupo.vBC, 100000);
    assert.deepStrictEqual(r.grupo.uf, { p: 0.1, v: 100 });
    assert.deepStrictEqual(r.grupo.mun, { p: 0, v: 0 });
    assert.strictEqual(r.grupo.vIBS, 100);
    assert.deepStrictEqual(r.grupo.cbs, { p: 0.9, v: 900 });
    assert.strictEqual(r.somas.vBCIBSCBS, 100000);
    assert.strictEqual(r.somas.vIBS, 100);
    assert.strictEqual(r.somas.vCBS, 900);
});

test('ibscbs: 200/200030 com redução de 60%', () => {
    const r = ibsOk({ cst: '200', cclasstrib: '200030' });
    assert.deepStrictEqual(r.grupo.uf, { p: 0.1, red: { pRed: 60, pEfet: 0.04 }, v: 40 });
    assert.deepStrictEqual(r.grupo.mun, { p: 0, red: { pRed: 60, pEfet: 0 }, v: 0 });
    assert.deepStrictEqual(r.grupo.cbs, { p: 0.9, red: { pRed: 60, pEfet: 0.36 }, v: 360 });
    assert.strictEqual(r.grupo.vIBS, 40);
});

const DIF50 = { p_dif_ibs_uf: '50', p_dif_ibs_mun: '50', p_dif_cbs: '50' };
test('ibscbs: 510/510001 com diferimento', () => {
    const r = ibsOk(Object.assign({ cst: '510', cclasstrib: '510001' }, DIF50));
    assert.deepStrictEqual(r.grupo.uf, { p: 0.1, dif: { p: 50, v: 50 }, v: 50 });
    assert.deepStrictEqual(r.grupo.cbs, { p: 0.9, dif: { p: 50, v: 450 }, v: 450 });
    assert.strictEqual(r.grupo.vIBS, 50);
    assert.strictEqual(r.somas.vDifUF, 50);
    assert.strictEqual(r.somas.vDifMun, 0);
    assert.strictEqual(r.somas.vDifCBS, 450);
    assert.strictEqual(r.somas.vIBS, 50);
    assert.strictEqual(r.somas.vCBS, 450);
});

test('ibscbs: 515/515001 com redução e diferimento', () => {
    const r = ibsOk(Object.assign({ cst: '515', cclasstrib: '515001' }, DIF50));
    assert.deepStrictEqual(r.grupo.uf, { p: 0.1, red: { pRed: 60, pEfet: 0.04 }, dif: { p: 50, v: 20 }, v: 20 });
    assert.deepStrictEqual(r.grupo.cbs, { p: 0.9, red: { pRed: 60, pEfet: 0.36 }, dif: { p: 50, v: 180 }, v: 180 });
});

test('ibscbs: 550/550001 com tributação regular', () => {
    const r = ibsOk({ cst: '550', cclasstrib: '550001', p_ibs_uf: '0', p_ibs_mun: '0', p_cbs: '0', reg_cst: '000', reg_cclasstrib: '000001' });
    assert.deepStrictEqual(r.grupo.uf, { p: 0, v: 0 });
    assert.deepStrictEqual(r.grupo.mun, { p: 0, v: 0 });
    assert.deepStrictEqual(r.grupo.cbs, { p: 0, v: 0 });
    assert.deepStrictEqual(r.grupo.regular, { cst: '000', cclasstrib: '000001', pUF: 0.1, vUF: 100, pMun: 0, vMun: 0, pCBS: 0.9, vCBS: 900 });
});

test('ibscbs: 000/000003 com crédito presumido', () => {
    const b = { cst: '000', cclasstrib: '000003', cred_pres: { cod: '01', p_ibs: '1', p_cbs: '2', dec_pag: true } };
    const r = ibsOk(b, null, '2027-01-02');
    assert.strictEqual(r.credPres.cod, '01');
    assert.strictEqual(r.credPres.vBC, 100000);
    assert.deepStrictEqual(r.credPres.ibs, { p: 1, v: 1000, condSus: false });
    assert.deepStrictEqual(r.credPres.cbs, { p: 2, v: 2000, condSus: false });
    assert.ok(r.credPres.xDecPag && /^Declaro/.test(r.credPres.xDecPag));
    assert.strictEqual(r.somas.vCredPresIBS, 1000);
    assert.strictEqual(r.somas.vCredPresCBS, 2000);
    const s = ibsOk(Object.assign({}, b, { cred_pres: Object.assign({}, b.cred_pres, { cond_sus: true }) }), null, '2027-01-02');
    assert.strictEqual(s.somas.vCredPresCondSusIBS, 1000);
    assert.strictEqual(s.somas.vCredPresIBS, 0);
    assert.strictEqual(s.somas.vCredPresCondSusCBS, 2000);
    assert.strictEqual(s.credPres.ibs.condSus, true);
});

test('ibscbs: 410/410001 sem grupo', () => {
    const r = ibsOk({ cst: '410', cclasstrib: '410001' });
    assert.strictEqual(r.grupo, null);
    assert.strictEqual(r.cst, '410');
    for (const k of Object.keys(r.somas)) assert.strictEqual(r.somas[k], 0, k);
});

test('ibscbs: indDoacao', () => {
    assert.strictEqual(ibsOk({ cst: '000', cclasstrib: '000001' }).indDoacao, undefined);
    assert.strictEqual(ibsOk({ cst: '000', cclasstrib: '000001', ind_doacao: true }).indDoacao, '1');
});

test('ibscbs: alíquota 0 do produto vale', () => {
    const r = ibsOk({ cst: '000', cclasstrib: '000001', p_cbs: '0' });
    assert.strictEqual(r.grupo.cbs.v, 0);
    assert.strictEqual(r.grupo.uf.v, 100);
});

test('ibscbs: erro do produto vira erro do cálculo', () => {
    const r = ibsCalc({ cst: '510', cclasstrib: '510001' });
    const esperado = PF.pendenciasDetalhe({ ibscbs: { cst: '510', cclasstrib: '510001' } }, null, 'normal').filter(x => /^ibscbs/.test(x.campo));
    assert.ok(esperado.length > 0);
    assert.deepStrictEqual(r.erros.map(e => e.mensagem), esperado.map(e => e.mensagem));
    assert.strictEqual(r.grupo, null);
    assert.strictEqual(r.somas.vIBS, 0);
});

test('ibscbs: CST não gerado vira erro', () => {
    const r = ibsCalc({ cst: '620', cclasstrib: '620001' });
    assert.ok(r.erros.some(e => /ainda não é gerado/.test(e.mensagem)));
    assert.strictEqual(r.grupo, null);
});

test('ibscbs: sem alíquota da empresa e sem do produto é erro', () => {
    const r = C.calcularIbsCbs({ linha: { valor: 100000 }, produto: { ibscbs: { cst: '000', cclasstrib: '000001' } }, aliq: {} });
    assert.ok(r.erros.length > 0);
    assert.strictEqual(r.grupo, null);
});

test('ibscbs: tributação regular sem alíquota da empresa é erro (sem cair na do produto)', () => {
    const b = { cst: '550', cclasstrib: '550001', p_ibs_uf: '0', p_ibs_mun: '0', p_cbs: '0', reg_cst: '000', reg_cclasstrib: '000001' };
    const r = C.calcularIbsCbs({ linha: { valor: 100000, quantidade: 1 }, produto: { ibscbs: b }, aliq: { p_ibs_mun: '0', p_cbs: '0,9' } });
    assert.deepStrictEqual(r.erros.map(e => [e.codigo, e.campo]), [['campo_obrigatorio', 'aliq.p_ibs_uf']]);
    assert.strictEqual(r.grupo, null);
});

test('ibscbs: alíquota da empresa fora de 0 a 100 tem mensagem própria', () => {
    const b = { cst: '000', cclasstrib: '000001' };
    ['101', '-1'].forEach(v => {
        const r = C.calcularIbsCbs({ linha: { valor: 100000, quantidade: 1 }, produto: { ibscbs: b }, aliq: Object.assign({}, EMP, { p_cbs: v }) });
        assert.deepStrictEqual(r.erros.map(e => [e.codigo, e.campo]), [['formato', 'aliq.p_cbs']], v);
        assert.ok(/deve ser de 0 a 100, com até 4 casas\.$/.test(r.erros[0].mensagem), r.erros[0].mensagem);
    });
});

test('ibscbs: calcularItem sem aliqIbs não calcula; com aliqIbs e totais somam', () => {
    const base = { linha: { valor: 100000, quantidade: 1 }, regime: 'normal', op: { idDest: '1', indFinal: '1', indIEDest: '9' }, ufDest: 'SP' };
    const icms = { cod: '00', mod_bc: '3', p_icms: '18' };
    const mk = (ib, aliq) => C.calcularItem(Object.assign({}, base, { produto: { origem: '0', icms, ibscbs: ib }, aliqIbs: aliq }));
    assert.strictEqual(mk({ cst: '000', cclasstrib: '000001' }, undefined).ibscbs, null);
    const a = mk({ cst: '000', cclasstrib: '000001' }, EMP), b = mk({ cst: '200', cclasstrib: '200030' }, EMP);
    assert.strictEqual(a.ibscbs.grupo.vIBS, 100);
    const t = C.totais([{ valor: 100000, calculo: a }, { valor: 100000, calculo: b }]);
    assert.strictEqual(t.ibscbs.vBCIBSCBS, 200000);
    assert.strictEqual(t.ibscbs.vIBSUF, 140);
    assert.strictEqual(t.ibscbs.vIBS, 140);
    assert.strictEqual(t.ibscbs.vCBS, 1260);
    assert.strictEqual(C.totais([{ valor: 100000, calculo: mk({ cst: '000', cclasstrib: '000001' }, undefined) }]).ibscbs.vIBS, 0);
});

test('operacao: sem campos novos é igual a hoje', () => {
    assert.deepStrictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: '' }), { idDest: '2', indFinal: '1', indIEDest: '9', tpNF: '1' });
    assert.strictEqual(C.exigeDifal(C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: '' })), true);
    assert.strictEqual(C.exigeDifal({ idDest: '2', indFinal: '1', indIEDest: '9' }), true);   // tpNF ausente conta como saída
});

test('operacao: indFinal 0 desliga o DIFAL', () => {
    const op = C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: '', indFinal: '0' });
    assert.strictEqual(op.indFinal, '0');
    assert.strictEqual(C.exigeDifal(op), false);
    const r = item(prodItem(), { op, ufDest: 'RJ' });
    assert.strictEqual(r.ufdest, null);
    assert.strictEqual(r.somas.vICMSUFDest, 0);
});

test('operacao: tpNF 0 desliga o DIFAL', () => {
    const op = C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: '', tpNF: '0' });
    assert.strictEqual(op.tpNF, '0');
    assert.strictEqual(C.exigeDifal(op), false);
});

test('operacao: indIEDest escolhido vale; IE inválida continua null', () => {
    assert.strictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: '', indIEDest: '2' }).indIEDest, '2');
    assert.strictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: 'abc', indIEDest: '2' }).indIEDest, null);
});

test('totais: soma vIPIDevol dos itens', () => {
    const calculo = { somas: {} };
    const t = C.totais([{ valor: 10000, calculo, vIPIDevol: 1000 }, { valor: 5000, calculo, vIPIDevol: 250 }]);
    assert.strictEqual(t.vIPIDevol, 1250);
    assert.strictEqual(t.vNF, 15000 + 1250);
});

test('operacao: UF EX e idDest 3', () => {
    assert.deepStrictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'EX', ie: '' }), { idDest: '3', indFinal: '1', indIEDest: '9', tpNF: '1' });
    assert.strictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'EX', ie: '123', indIEDest: '1' }).indIEDest, '9');
    assert.strictEqual(C.exigeDifal(C.operacao({ ufEmit: 'SP', ufDest: 'EX', ie: '' })), false);
    assert.deepStrictEqual(C.operacao({ ufEmit: 'SP', ufDest: 'RJ', ie: '' }), { idDest: '2', indFinal: '1', indIEDest: '9', tpNF: '1' });
});

// ---------------------------------------------------------------- NF-e 3b: ICMS para o exterior
const OPX = { idDest: '3', indFinal: '1', indIEDest: '9', tpNF: '1' };
test('escolherBloco: idDest 3 usa icms_exterior', () => {
    const p = { icms: { cod: '00' }, icms_inter: { cod: '10' }, icms_uf: { SP: { cod: '20' } }, icms_exterior: { cod: '41' } };
    const e = C.escolherBloco(p, OPX, 'EX');
    assert.strictEqual(e.origem, 'exterior');
    assert.strictEqual(e.bloco.cod, '41');
});

test('escolherBloco: idDest 3 sem bloco não cai no interno', () => {
    const e = C.escolherBloco({ icms: { cod: '00' }, icms_inter: { cod: '10' }, icms_exterior: { cod: '' } }, OPX, 'EX');
    assert.strictEqual(e.bloco, null);
    assert.strictEqual(e.origem, 'exterior_ausente');
    assert.strictEqual(C.escolherBloco({ icms: { cod: '00' } }, OPX, 'EX').origem, 'exterior_ausente');
});

test('calcularItem: idDest 3 sem bloco dá a mensagem', () => {
    const r = item(prodItem(), { op: OPX, ufDest: 'EX' });
    assert.deepStrictEqual(r.erros, [{ codigo: 'bloco_exterior', campo: 'icms_exterior', mensagem: C.MSG_SEM_BLOCO_EXTERIOR }]);
    assert.strictEqual(C.MSG_SEM_BLOCO_EXTERIOR, 'ICMS: esta é uma operação com o exterior e o produto não tem o bloco "ICMS para o exterior"; configure em Produtos fiscais.');
    assert.strictEqual(r.icms, null);
    assert.strictEqual(r.ufdest, null);
});

test('calcularItem: idDest 3 calcula pelo bloco do exterior', () => {
    const r = item(prodItem({ icms_exterior: { cod: '41' } }), { op: OPX, ufDest: 'EX' });
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.origemBloco, 'exterior');
    assert.strictEqual(r.icms.grupo, 'ICMS40');
    assert.strictEqual(r.icms.valores.vICMS, undefined);
    assert.strictEqual(r.somas.vICMS, 0);
    assert.strictEqual(r.ufdest, null);
});

test('calcularItem: idDest 1 e 2 ignoram icms_exterior', () => {
    const base = item(prodItem());
    const com = item(prodItem({ icms_exterior: { cod: '41' } }));
    assert.deepStrictEqual(com, base);
    const inter = { idDest: '2', indFinal: '1', indIEDest: '1' };
    assert.deepStrictEqual(item(prodItem({ icms_exterior: { cod: '41' } }), { op: inter }), item(prodItem(), { op: inter }));
});

// ---------------------------------------------------------------- NF-e 3c1: grupos da reforma por item (estorno, transferencia, ajuste, credito da ZFM)
const DATA_3C1 = '2026-12-17';
const ibsItemCalc = (b, ibsItem, extra) => C.calcularIbsCbs(Object.assign({ linha: { valor: 100000, quantidade: 1 }, produto: { ibscbs: b }, aliq: EMP, data: DATA_3C1, ibsItem, item: 1 }, extra || {}));
const ibsItemOk = (b, ibsItem, extra) => { const r = ibsItemCalc(b, ibsItem, extra); assert.deepStrictEqual(r.erros, []); return r; };
const NIC = require('../js/nota-ibs-item-core.js');

test('calcularIbsCbs: estorno 410030', () => {
    const r = ibsItemOk({ cst: '410', cclasstrib: '410030' }, { estorno: { vIBS: '10,50', vCBS: '2', dPerda: '2026-12-01' } });
    assert.deepStrictEqual(r.pede, ['estorno']);
    assert.deepStrictEqual(r.estorno, { vIBS: 1050, vCBS: 200, dPerda: '2026-12-01' });
    assert.strictEqual(r.grupo, null);
    assert.strictEqual(r.somas.vIBSEstCred, 1050);
    assert.strictEqual(r.somas.vCBSEstCred, 200);
    assert.strictEqual(r.somas.vBCIBSCBS, 0);
});

test('calcularIbsCbs: estorno sem dPerda não leva a chave', () => {
    const r = ibsItemOk({ cst: '410', cclasstrib: '410030' }, { estorno: { vIBS: '0', vCBS: '0,00' } });
    assert.deepStrictEqual(r.estorno, { vIBS: 0, vCBS: 0 });
    assert.ok(!('dPerda' in r.estorno));
});

test('calcularIbsCbs: 200054 tem grupo e estorno', () => {
    const r = ibsItemOk({ cst: '200', cclasstrib: '200054' }, { estorno: { vIBS: '1', vCBS: '2' } });
    assert.ok(r.grupo);
    assert.deepStrictEqual(r.pede, ['estorno']);
    assert.deepStrictEqual(r.estorno, { vIBS: 100, vCBS: 200 });
    assert.strictEqual(r.somas.vIBSEstCred, 100);
    assert.ok(r.somas.vBCIBSCBS > 0);
});

test('calcularIbsCbs: 800001 e 811001 (transferência e ajuste em centavos, sem gIBSCBS)', () => {
    const t = ibsItemOk({ cst: '800', cclasstrib: '800001' }, { transf: { competApur: '2026-11', vIBS: '3,05', vCBS: '4' } });
    assert.deepStrictEqual(t.pede, ['transf']);
    assert.deepStrictEqual(t.transf, { competApur: '2026-11', vIBS: 305, vCBS: 400 });
    assert.strictEqual(t.grupo, null);
    assert.strictEqual(t.somas.vBCIBSCBS, 0);
    assert.strictEqual(t.somas.vIBS, 0);
    const a = ibsItemOk({ cst: '811', cclasstrib: '811001' }, { ajuste: { competApur: '2025-01', vIBS: '0,10', vCBS: '1234,56' } });
    assert.deepStrictEqual(a.pede, ['ajuste']);
    assert.deepStrictEqual(a.ajuste, { competApur: '2025-01', vIBS: 10, vCBS: 123456 });
    assert.strictEqual(a.grupo, null);
    assert.strictEqual(a.somas.vBCIBSCBS, 0);
    assert.strictEqual(a.somas.vCBS, 0);
});

test('calcularIbsCbs: 810001 (crédito presumido da ZFM)', () => {
    const r = ibsItemOk({ cst: '810', cclasstrib: '810001', zfm_tp: '1' }, { zfm: { competApur: '2026-12', vCredPres: '50' } });
    assert.deepStrictEqual(r.pede, ['zfm']);
    assert.deepStrictEqual(r.zfm, { competApur: '2026-12', tp: '1', vCredPres: 5000 });
    assert.strictEqual(r.grupo, null);
});

test('calcularIbsCbs: sem ibsItem dá a mensagem exata do spec e nenhum grupo', () => {
    const r = ibsItemCalc({ cst: '811', cclasstrib: '811001' }, undefined, { item: 2 });
    assert.deepStrictEqual(r.erros.map(e => e.codigo), ['ibs_item', 'ibs_item', 'ibs_item']);
    assert.deepStrictEqual(r.erros.map(e => e.mensagem), [
        'Item 2: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe a competência da apuração (competApur).',
        'Item 2: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe o valor do IBS do ajuste (vIBS).',
        'Item 2: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe o valor da CBS do ajuste (vCBS).'
    ]);
    assert.ok(!('ajuste' in r));
    assert.strictEqual(r.grupo, null);
    const e = ibsItemCalc({ cst: '410', cclasstrib: '410030' }, undefined, { item: 3 });
    assert.deepStrictEqual(e.erros.map(x => x.mensagem), [
        'Item 3: estorno de crédito (gEstornoCred), exigido pelo cClassTrib 410030: informe o valor do IBS estornado (vIBSEstCred).',
        'Item 3: estorno de crédito (gEstornoCred), exigido pelo cClassTrib 410030: informe o valor da CBS estornada (vCBSEstCred).'
    ]);
    assert.ok(!('estorno' in e));
});

test('calcularIbsCbs: item sem flag com valor digitado dá "não pede este grupo"', () => {
    const r = ibsItemCalc({ cst: '000', cclasstrib: '000001' }, { estorno: { vIBS: '1' } }, { item: 4 });
    assert.deepStrictEqual(r.erros.map(e => [e.codigo, e.mensagem]), [['ibs_item', 'Item 4: estorno de crédito (gEstornoCred): este item não pede este grupo (CST 000, cClassTrib 000001); apague os valores.']]);
    assert.ok(!('estorno' in r));
    assert.ok(!('pede' in r));
});

test('calcularIbsCbs: valor inválido e dPerda depois da nota viram erro do item', () => {
    const r = ibsItemCalc({ cst: '410', cclasstrib: '410030' }, { estorno: { vIBS: '1,234', vCBS: '2', dPerda: '2026-12-18' } }, { item: 1 });
    assert.deepStrictEqual(r.erros.map(e => e.codigo), ['ibs_item', 'ibs_item']);
    assert.ok(r.erros[0].mensagem.includes('vIBSEstCred'));
    assert.ok(r.erros[1].mensagem.includes('não pode ser posterior à data da nota (17/12/2026)'));
});

test('calcularIbsCbs: sem flags e sem ibsItem igual a hoje', () => {
    const b = { cst: '000', cclasstrib: '000001' };
    const hoje = ibsOk(b);
    assert.deepStrictEqual(Object.keys(hoje).sort(), ['cclasstrib', 'cst', 'erros', 'grupo', 'somas']);
    const nova = ibsItemOk(b, undefined);
    assert.deepStrictEqual(nova, hoje);
    assert.deepStrictEqual(ibsItemOk(b, NIC.normalizar({})), hoje);
    assert.strictEqual(hoje.somas.vIBSEstCred, 0);
    assert.strictEqual(hoje.somas.vCBSEstCred, 0);
});

test('totais: soma estorno e temEstorno', () => {
    const mk = (b, ibsItem) => ({ valor: 100000, calculo: { somas: {}, ibscbs: ibsItemOk(b, ibsItem) } });
    const A = mk({ cst: '410', cclasstrib: '410030' }, { estorno: { vIBS: '0', vCBS: '0' } });
    const B = mk({ cst: '410', cclasstrib: '410030' }, { estorno: { vIBS: '10', vCBS: '5' } });
    const t = C.totais([A, B]);
    assert.strictEqual(t.ibscbs.vIBSEstCred, 1000);
    assert.strictEqual(t.ibscbs.vCBSEstCred, 500);
    assert.strictEqual(t.ibscbs.temEstorno, true);
    const sem = C.totais([mk({ cst: '000', cclasstrib: '000001' }, undefined)]);
    assert.strictEqual(sem.ibscbs.temEstorno, false);
    assert.strictEqual(sem.ibscbs.vIBSEstCred, 0);
    assert.strictEqual(C.totais([]).ibscbs.temEstorno, false);
});

test('calcularItem: repassa ibsItem e item ao IBS/CBS', () => {
    const r = C.calcularItem({ linha: { valor: 100000, quantidade: 1 }, regime: 'normal', op: OPI, ufDest: 'SP', aliqIbs: EMP, data: DATA_3C1,
        produto: prodItem({ ibscbs: { cst: '410', cclasstrib: '410030' } }),
        ibsItem: { estorno: { vIBS: '1', vCBS: '1' } }, item: 7 });
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ibscbs.somas.vIBSEstCred, 100);
    const f = C.calcularItem({ linha: { valor: 100000, quantidade: 1 }, regime: 'normal', op: OPI, ufDest: 'SP', aliqIbs: EMP, data: DATA_3C1,
        produto: prodItem({ ibscbs: { cst: '410', cclasstrib: '410030' } }), item: 7 });
    assert.ok(f.erros.every(e => e.codigo === 'ibs_item' && e.mensagem.startsWith('Item 7: ')));
});

// ---------------------------------------------------------------- 3c2a Task 2: IBS/CBS no Simples com a opcao pelo regime regular
const MSG_SN_SEM_CST = 'IBS/CBS: informe o CST e o cClassTrib do IBS/CBS no produto (a empresa optou pelo regime regular do IBS/CBS no Simples Nacional, tpRegimeIBSCBS 1).';
const calcReg = (regime, b) => C.calcularIbsCbs({ linha: { valor: 100000, quantidade: 1 }, produto: { ibscbs: b }, aliq: EMP, regime });

test('calcularIbsCbs: Simples sem CST', () => {
    const esperado = [{ codigo: 'campo_obrigatorio', campo: 'ibscbs.cst', mensagem: MSG_SN_SEM_CST }];
    assert.deepStrictEqual(calcReg('simples', { cst: '', cclasstrib: '' }).erros, esperado);
    assert.deepStrictEqual(calcReg('simples', { cst: '', cclasstrib: '000001' }).erros, esperado);
    assert.deepStrictEqual(calcReg('simples_excesso', { cst: '000', cclasstrib: '' }).erros, esperado);
    const hoje = 'IBS/CBS: informe o CST e o cClassTrib (obrigatórios no Regime Normal).';
    assert.ok(calcReg('normal', { cst: '', cclasstrib: '' }).erros.some(e => e.mensagem === hoje));
    assert.ok(ibsCalc({ cst: '', cclasstrib: '' }).erros.some(e => e.mensagem === hoje));
    assert.ok(!calcReg('normal', { cst: '', cclasstrib: '' }).erros.some(e => e.mensagem === MSG_SN_SEM_CST));
});

test('calcularIbsCbs: Simples com CST', () => {
    const sn = calcReg('simples', { cst: '000', cclasstrib: '000001' }), nm = calcReg('normal', { cst: '000', cclasstrib: '000001' });
    assert.deepStrictEqual(sn.erros, []);
    assert.ok(sn.grupo);
    assert.deepStrictEqual(sn.grupo, nm.grupo);
    assert.deepStrictEqual(sn.somas, nm.somas);
});

// ---------------------------------------------------------------- 3c2b Task 3: grupos opcionais da reforma no item
const B000 = { cst: '000', cclasstrib: '000001' };
test('calcularIbsCbs: gDevTrib', () => {
    const r = ibsItemOk(B000, { devUF: { pDevTrib: '7,5', vDevTrib: '12,34' } });
    assert.deepStrictEqual(r.devTrib, { uf: { p: 7.5, v: 1234 } });
    assert.strictEqual(r.somas.vDevTribUF, 1234);
    assert.strictEqual(r.somas.vDevTribMun, 0);
    assert.strictEqual(r.somas.vDevTribCBS, 0);
    assert.deepStrictEqual(r.erros, []);
    const z = ibsItemOk(B000, { devCBS: { vDevTrib: '0' } });
    assert.deepStrictEqual(z.devTrib, { cbs: { v: 0 } });
    assert.strictEqual(z.somas.vDevTribCBS, 0);
});

test('calcularIbsCbs: item sem gIBSCBS com grupo novo', () => {
    const r = ibsItemCalc({ cst: '410', cclasstrib: '410003' }, { devCBS: { vDevTrib: '1' } }, { item: 2 });
    assert.deepStrictEqual(r.erros.map(e => e.mensagem), ['Item 2: este item não gera o grupo gIBSCBS do IBS/CBS; apague a devolução de tributo da CBS (gDevTrib).']);
    assert.strictEqual(r.erros[0].codigo, 'ibs_item');
    const q = ibsItemCalc(B000, { redBC: { vRedBCIBS: '1' }, bemUsado: { indBemMovelUsado: '1' } }, { item: 1 });
    assert.deepStrictEqual(q.erros.map(e => e.mensagem), ['Item 1: a redução da base (gRedBC) só vale com o indicador de bem móvel usado 2 ou 3.']);
});

test('calcularIbsCbs: vBC, vIBS e vCBS não mudam', () => {
    const a = ibsItemOk(B000, undefined);
    const b = ibsItemOk(B000, { devUF: { pDevTrib: '1', vDevTrib: '5' }, devMun: { vDevTrib: '1' }, devCBS: { vDevTrib: '2' }, redBC: { vRedBCIBS: '3', vRedBCCBS: '4' },
        bemUsado: { indBemMovelUsado: '2' }, transicao: { indTransicao408: '1' }, zfmCBS: { tpALCZFMCBS: '1', pAliqEfetRegCBS: '1', vTribRegCBS: '1' } });
    assert.deepStrictEqual(b.grupo, a.grupo);
    ['vBCIBSCBS', 'vIBSUF', 'vIBSMun', 'vIBS', 'vCBS'].forEach(k => assert.strictEqual(b.somas[k], a.somas[k], k));
    assert.deepStrictEqual(b.redBC, { vRedBCIBS: 300, vRedBCCBS: 400 });
    assert.strictEqual(b.transicao408, true);
    assert.deepStrictEqual(b.zfmCBS, { tp: '1', pAliqEf: 1, vTrib: 100 });
    assert.strictEqual(a.devTrib, undefined);
    assert.strictEqual(a.redBC, undefined);
    assert.strictEqual(a.transicao408, undefined);
    assert.strictEqual(a.zfmCBS, undefined);
});

test('calcularItem: indBemMovelUsado', () => {
    const mk = (ibsItem, aliq) => C.calcularItem({ linha: { valor: 100000, quantidade: 1 }, regime: 'normal', op: OPI, ufDest: 'SP', aliqIbs: aliq, data: DATA_3C1,
        produto: prodItem({ ibscbs: B000 }), ibsItem, item: 5 });
    [EMP, undefined].forEach(aliq => {
        const r = mk({ bemUsado: { indBemMovelUsado: '2' } }, aliq);
        assert.strictEqual(r.prod.indBemMovelUsado, '2');
        assert.ok(!r.erros.some(e => e.codigo === 'ibs_item'));
        const e = mk({ bemUsado: { indBemMovelUsado: '7' } }, aliq);
        assert.deepStrictEqual(e.erros.filter(x => x.codigo === 'ibs_item'), [{ codigo: 'ibs_item', campo: 'ibs_item', mensagem: 'Item 5: o indicador de bem móvel usado (indBemMovelUsado) deve ser 1, 2 ou 3.' }]);
        assert.ok(!('indBemMovelUsado' in e.prod));
        assert.ok(!('indBemMovelUsado' in mk({}, aliq).prod));
        assert.ok(!('indBemMovelUsado' in mk(undefined, aliq).prod));
    });
});

test('totais: vDevTrib por escopo', () => {
    const mk = somas => ({ valor: 100000, calculo: { somas: {}, ibscbs: { somas } } });
    const t = C.totais([mk({ vDevTribUF: 100 }), mk({ vDevTribCBS: 50 })]);
    assert.strictEqual(t.ibscbs.vDevTribUF, 100);
    assert.strictEqual(t.ibscbs.vDevTribMun, 0);
    assert.strictEqual(t.ibscbs.vDevTribCBS, 50);
});
// ---------- 3c4: composição do Simples (gTribSN) ----------
test('calcularIbsCbs: tribSN', () => {
    const SN = { tribSN: { pIBSSN: '7,5', vIBSSN: '12,34', pCBSSN: '0,1234', vCBSSN: '5' } };
    for (const b of [B000, { cst: '410', cclasstrib: '410003' }]) {
        const sem = ibsItemOk(b, undefined);
        const r = ibsItemOk(b, SN);
        assert.deepStrictEqual(r.tribSN, { ibs: { p: 7.5, v: 1234 }, cbs: { p: 0.1234, v: 500 } }, b.cst);
        assert.strictEqual(r.somas.vIBSSN, 1234);
        assert.strictEqual(r.somas.vCBSSN, 500);
        assert.deepStrictEqual(r.grupo, sem.grupo, b.cst);
        ['vBCIBSCBS', 'vIBS', 'vCBS', 'vIBSUF', 'vIBSMun'].forEach(k => assert.strictEqual(r.somas[k], sem.somas[k], b.cst + k));
        assert.strictEqual(sem.tribSN, undefined);
        assert.strictEqual(sem.somas.vIBSSN, 0);
    }
    const so = ibsItemOk(B000, { tribSN: { pCBSSN: '1', vCBSSN: '0' } });
    assert.deepStrictEqual(so.tribSN, { cbs: { p: 1, v: 0 } });
    assert.strictEqual(so.somas.vIBSSN, 0);
});

test('calcularIbsCbs: tribSN incompleto vira erro', () => {
    const r = ibsItemCalc(B000, { tribSN: { pIBSSN: '1' } }, { item: 4 });
    assert.ok(r.erros.length >= 2 && r.erros.every(e => e.codigo === 'ibs_item' && /^Item 4: a composição do Simples Nacional \(gTribSN\)/.test(e.mensagem)), JSON.stringify(r.erros));
    assert.strictEqual(r.tribSN, undefined);
});

test('totais: gTribSN por tag', () => {
    const mk = somas => ({ valor: 100000, calculo: { somas: {}, ibscbs: { somas, tribSN: somas.vCBSSN !== undefined ? {} : undefined } } });
    const t = C.totais([mk({ vIBSSN: 100, vCBSSN: 50 }), mk({ vCBSSN: 30 })]);
    assert.strictEqual(t.ibscbs.vIBSSN, 100);
    assert.strictEqual(t.ibscbs.vCBSSN, 80);
    assert.strictEqual(t.ibscbs.temTribSN, true);
    const s = C.totais([mk({ vIBS: 10 })]);
    assert.strictEqual(s.ibscbs.temTribSN, false);
    assert.strictEqual(s.ibscbs.vIBSSN, 0);
    assert.strictEqual(C.totais([]).ibscbs.temTribSN, false);
});


// ---------- parte 5: vItem, vigenciaVItem e l.vII em totais ----------
const lin = (over, somas, icmsVal, extras) => Object.assign({ valor: 10000, desconto: 0, frete: 0, seguro: 0, outros: 0,
    calculo: { somas: Object.assign({}, somas || {}), icms: { valores: icmsVal || {}, extras: extras || {} } } }, over || {});

test('vItem: so vProd', () => { assert.strictEqual(C.vItem(lin()), 10000); });
test('vItem: desconto 1500', () => { assert.strictEqual(C.vItem(lin({ desconto: 1500 })), 8500); });
test('vItem: desconto igual ao vProd da zero', () => { assert.strictEqual(C.vItem(lin({ desconto: 10000 })), 0); });
test('vItem: indDeduzDeson 1 subtrai e 0 nao', () => {
    assert.strictEqual(C.vItem(lin({}, { vICMSDesonDeduz: 700 }, { vICMSDeson: 700 }, { deduzDeson: true })), 9300);
    assert.strictEqual(C.vItem(lin({}, { vICMSDesonDeduz: 0 }, { vICMSDeson: 700 }, { deduzDeson: false })), 10000);
    // so somas.vICMSDesonDeduz conta (o mesmo valor que totais usa)
    assert.strictEqual(C.vItem({ valor: 10000, calculo: { icms: { valores: { vICMSDeson: 700 }, extras: { deduzDeson: true } } } }), 10000);
});
test('vItem: ST e FCP ST somam', () => { assert.strictEqual(C.vItem(lin({}, { vST: 800, vFCPST: 100 })), 10900); });
test('vItem: frete 200, seguro 30, outros 40, vII, IPI e IPI devolvido', () => {
    assert.strictEqual(C.vItem(lin({ frete: 200, seguro: 30, outros: 40 })), 10270);
    assert.strictEqual(C.vItem(lin({ vII: 500 })), 10500);
    assert.strictEqual(C.vItem(lin({}, { vIPI: 900 })), 10900);
    assert.strictEqual(C.vItem(lin({ vIPIDevol: 250 })), 10250);
});
test('vItem: PISST/COFINSST so somam com indSoma 1; PIS e COFINS comuns nunca entram', () => {
    assert.strictEqual(C.vItem(lin({}, { vPISSTsoma: 60, vCOFINSSTsoma: 280 })), 10340);
    assert.strictEqual(C.vItem(lin({}, { vPISSTsoma: 0, vCOFINSSTsoma: 0 })), 10000);
    assert.strictEqual(C.vItem(lin({}, { vPIS: 65, vCOFINS: 300 })), 10000);
});
test('vItem: vICMSMonoReten soma; sem calculo so os termos da linha', () => {
    assert.strictEqual(C.vItem(lin({}, {}, { vICMSMonoReten: 120 })), 10120);
    assert.strictEqual(C.vItem({ valor: 10000, desconto: 100, frete: 50 }), 9950);
});
test('vItem: nunca soma IBS, CBS nem IS', () => {
    const l = lin();
    l.calculo.ibscbs = { somas: { vIBS: 500, vCBS: 100, vIS: 40 } };
    l.calculo.somas.vIS = 40;
    assert.strictEqual(C.vItem(l), 10000);
});
test('vItem: tudo junto', () => {
    const l = lin({ desconto: 1500, frete: 200, seguro: 30, outros: 40, vIPIDevol: 250, vII: 500 },
        { vICMSDesonDeduz: 700, vST: 800, vFCPST: 100, vIPI: 900, vPISSTsoma: 60, vCOFINSSTsoma: 280 }, { vICMSDeson: 700 }, { deduzDeson: true });
    assert.strictEqual(C.vItem(l), 10000 - 1500 - 700 + 800 + 100 + 200 + 30 + 40 + 500 + 900 + 250 + 60 + 280);
});
test('invariante: soma dos vItem = vNF em 2026', () => {
    const mk = comII => Array.from({ length: 50 }, (_, i) => lin({ valor: 1001 + i, desconto: i % 7, frete: i % 3, vII: comII ? i % 5 : undefined },
        i % 2 === 0 ? { vIPI: 13 + i, vST: 21 + i } : {}));
    [false, true].forEach(comII => {
        const ls = mk(comII);
        const soma = ls.reduce((a, l) => a + C.vItem(l), 0);
        const T = C.totais(ls);
        assert.strictEqual(soma, T.vNF);
        assert.ok(Number.isInteger(soma));
        if (comII) assert.strictEqual(T.vII, ls.reduce((a, l) => a + l.vII, 0));
    });
});
test('totais: sem l.vII o resultado e igual ao de hoje', () => {
    const ls = [lin({ valor: 5000 }), lin({ valor: 2500, desconto: 100 })];
    const T = C.totais(ls);
    assert.strictEqual(T.vII, 0);
    assert.deepStrictEqual(T, C.totais(ls.map(l => Object.assign({}, l, { vII: 0 }))));
    assert.strictEqual(T.vNF, 7400);
});
test('vigenciaVItem: texto do dhEmi contra 2027-01-01, sem UTC', () => {
    assert.strictEqual(C.vigenciaVItem('2026-12-31T23:59:00-03:00'), true);
    assert.strictEqual(C.vigenciaVItem('2027-01-01T00:00:00-03:00'), false);
    assert.strictEqual(C.vigenciaVItem('2026-01-01T00:00:00-03:00'), true);
    assert.strictEqual(C.vigenciaVItem('2028-06-01T10:00:00-03:00'), false);
    assert.strictEqual(C.vigenciaVItem(''), false);
    assert.strictEqual(C.vigenciaVItem(undefined), false);
    assert.strictEqual(C.vigenciaVItem('31/12/2026'), false);
});

test('vigenciaVItem: deslocamento diferente e data sem hora', () => {
    assert.strictEqual(C.vigenciaVItem('2026-12-31T23:59:00-02:00'), true);
    assert.strictEqual(C.vigenciaVItem('2027-01-01T00:00:00-02:00'), false);
    assert.strictEqual(C.vigenciaVItem('2026-12-31'), true);
    assert.strictEqual(C.vigenciaVItem('2027-01-01'), false);
});
test('vItemDispensado: mono retido ou importacao dispensam; o resto nao', () => {
    assert.strictEqual(C.vItemDispensado([lin(), lin({}, {}, { vICMSMonoReten: 120 })]), true);
    assert.strictEqual(C.vItemDispensado([lin(), lin({ cfop: '3102' })]), true);
    assert.strictEqual(C.vItemDispensado([lin({ cfop: '3.102' })]), true);
    assert.strictEqual(C.vItemDispensado([lin({ cfop: '5102' }), lin({ cfop: '6.102' }), lin({}, {}, { vICMSMonoReten: 0 })]), false);
    assert.strictEqual(C.vItemDispensado([]), false);
    assert.strictEqual(C.vItemDispensado(undefined), false);
});
test('invariante: sem item dispensado soma dos vItem = vNF; com mono o helper acusa', () => {
    const ls = [lin({ cfop: '5102', desconto: 3 }, { vST: 21 }), lin({ cfop: '6102', frete: 7 }, { vIPI: 13 })];
    assert.strictEqual(C.vItemDispensado(ls), false);
    assert.strictEqual(ls.reduce((a, l) => a + C.vItem(l), 0), C.totais(ls).vNF);
    const mono = ls.concat([lin({ cfop: '5102' }, {}, { vICMSMonoReten: 120 })]);
    assert.strictEqual(C.vItemDispensado(mono), true);
    assert.notStrictEqual(mono.reduce((a, l) => a + C.vItem(l), 0), C.totais(mono).vNF);
});
