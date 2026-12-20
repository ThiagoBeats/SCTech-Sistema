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
