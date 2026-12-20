'use strict';
// XML dos grupos de ICMS (parte 2a): cada grupo gerado do calculo, validado no XSD oficial (offline) e com o trecho conferido.
const test = require('node:test');
const assert = require('node:assert');
require('./tabelas-fiscais-teste.js').registrarTabelasDeTeste();
const C = require('../js/nfe-calculo-core.js');
const I = require('../js/nfe-xml-impostos-core.js');
const { noXsd, notaComIcms } = require('./nfe-xsd-ajuda.js');

const calc = (bloco, grupo, extra) => C.calcularIcms(bloco, Object.assign({ grupo, origem: '0', op: 10000, qTrib: 1, qCom: 1, vIPI: 0 }, extra || {}));
const ST = { mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' };
const STP = Object.assign({ p_icms_proprio_st: '18' }, ST);
// gera o <ICMS> do bloco, valida a nota inteira no XSD e confere o trecho do grupo (valores conferidos a mao contra a Task 4)
async function confere(grupo, bloco, extra, trecho) {
    const r = I.icmsXml(calc(bloco, grupo, extra));
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.xml, '<ICMS>' + trecho + '</ICMS>');
    const nota = notaComIcms('simples', r.xml);
    await noXsd(nota.xml, nota.chave);
}

// [nome, grupo, bloco do contador, contexto extra do calculo, trecho esperado do grupo]
const CASOS = [
    ['ICMS00', 'ICMS00', { cod: '00', mod_bc: '3', p_icms: '18' }, {},
        '<ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>100.00</vBC><pICMS>18.0000</pICMS><vICMS>18.00</vICMS></ICMS00>'],
    ['ICMS00 com FCP', 'ICMS00', { cod: '00', mod_bc: '3', p_icms: '18', p_fcp: '2' }, {},
        '<ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>100.00</vBC><pICMS>18.0000</pICMS><vICMS>18.00</vICMS><pFCP>2.0000</pFCP><vFCP>2.00</vFCP></ICMS00>'],
    ['ICMS02', 'ICMS02', { cod: '02', ad_rem: '1,2' }, { qTrib: 3 },
        '<ICMS02><orig>0</orig><CST>02</CST><qBCMono>3.0000</qBCMono><adRemICMS>1.2000</adRemICMS><vICMSMono>3.60</vICMSMono></ICMS02>'],
    ['ICMS10', 'ICMS10', { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' }, {},
        '<ICMS10><orig>0</orig><CST>10</CST><modBC>3</modBC><vBC>100.00</vBC><pICMS>18.0000</pICMS><vICMS>18.00</vICMS><modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>7.20</vICMSST></ICMS10>'],
    ['ICMS15', 'ICMS15', { cod: '15', ad_rem: '1,2', ad_rem_reten: '0,5', p_red_ad_rem: '10', mot_red_ad_rem: '1' }, { qTrib: 3 },
        '<ICMS15><orig>0</orig><CST>15</CST><qBCMono>3.0000</qBCMono><adRemICMS>1.2000</adRemICMS><vICMSMono>3.60</vICMSMono><qBCMonoReten>3.0000</qBCMonoReten><adRemICMSReten>0.5000</adRemICMSReten><vICMSMonoReten>1.50</vICMSMonoReten><pRedAdRem>10.00</pRedAdRem><motRedAdRem>1</motRedAdRem></ICMS15>'],
    ['ICMS20 com deson', 'ICMS20', { cod: '20', mod_bc: '3', p_red_bc: '50', p_icms: '18', p_des: '12', mot_des: '9', base_des: 'operacao', formula_des: 'fora' }, {},
        '<ICMS20><orig>0</orig><CST>20</CST><modBC>3</modBC><pRedBC>50.0000</pRedBC><vBC>50.00</vBC><pICMS>18.0000</pICMS><vICMS>9.00</vICMS><vICMSDeson>12.00</vICMSDeson><motDesICMS>9</motDesICMS></ICMS20>'],
    ['ICMS30', 'ICMS30', { cod: '30', p_icms_proprio_st: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' }, {},
        '<ICMS30><orig>0</orig><CST>30</CST><modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>7.20</vICMSST></ICMS30>'],
    ['ICMS40 com deson', 'ICMS40', { cod: '40', p_des: '12', base_des: 'operacao', formula_des: 'fora', mot_des: '7', ind_deduz_des: '1' }, {},
        '<ICMS40><orig>0</orig><CST>40</CST><vICMSDeson>12.00</vICMSDeson><motDesICMS>7</motDesICMS><indDeduzDeson>1</indDeduzDeson></ICMS40>'],
    ['ICMS51 sem diferimento', 'ICMS51', { cod: '51' }, {},
        '<ICMS51><orig>0</orig><CST>51</CST></ICMS51>'],
    ['ICMS51 com diferimento', 'ICMS51', { cod: '51', mod_bc: '3', p_icms: '18', p_dif: '50', p_fcp: '2', p_fcp_dif: '50' }, {},
        '<ICMS51><orig>0</orig><CST>51</CST><modBC>3</modBC><vBC>100.00</vBC><pICMS>18.0000</pICMS><vICMSOp>18.00</vICMSOp><pDif>50.0000</pDif><vICMSDif>9.00</vICMSDif><vICMS>9.00</vICMS><vBCFCP>100.00</vBCFCP><pFCP>2.0000</pFCP><vFCP>2.00</vFCP><pFCPDif>50.0000</pFCPDif><vFCPDif>1.00</vFCPDif><vFCPEfet>1.00</vFCPEfet></ICMS51>'],
    ['ICMS53', 'ICMS53', { cod: '53', ad_rem: '1,2', p_dif_mono: '50' }, { qTrib: 3 },
        '<ICMS53><orig>0</orig><CST>53</CST><qBCMono>3.0000</qBCMono><adRemICMS>1.2000</adRemICMS><vICMSMonoOp>3.60</vICMSMonoOp><pDif>50.0000</pDif><vICMSMonoDif>1.80</vICMSMonoDif><vICMSMono>1.80</vICMSMono></ICMS53>'],
    ['ICMS60', 'ICMS60', { cod: '60', v_bc_st_ret_un: '40,00', p_st: '18', v_icms_substituto_un: '5,40', v_icms_st_ret_un: '7,20', p_fcp_st_ret: '2', p_red_bc_efet: '10', p_icms_efet: '18' }, { op: 30000, qCom: 3 },
        '<ICMS60><orig>0</orig><CST>60</CST><vBCSTRet>120.00</vBCSTRet><pST>18.0000</pST><vICMSSubstituto>16.20</vICMSSubstituto><vICMSSTRet>21.60</vICMSSTRet><vBCFCPSTRet>120.00</vBCFCPSTRet><pFCPSTRet>2.0000</pFCPSTRet><vFCPSTRet>2.40</vFCPSTRet><pRedBCEfet>10.0000</pRedBCEfet><vBCEfet>270.00</vBCEfet><pICMSEfet>18.0000</pICMSEfet><vICMSEfet>48.60</vICMSEfet></ICMS60>'],
    ['ICMS61', 'ICMS61', { cod: '61', ad_rem_ret: '0,5' }, { qTrib: 3 },
        '<ICMS61><orig>0</orig><CST>61</CST><qBCMonoRet>3.0000</qBCMonoRet><adRemICMSRet>0.5000</adRemICMSRet><vICMSMonoRet>1.50</vICMSMonoRet></ICMS61>'],
    ['ICMS70', 'ICMS70', { cod: '70', mod_bc: '3', p_red_bc: '20', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' }, {},
        '<ICMS70><orig>0</orig><CST>70</CST><modBC>3</modBC><pRedBC>20.0000</pRedBC><vBC>80.00</vBC><pICMS>18.0000</pICMS><vICMS>14.40</vICMS><modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>10.80</vICMSST></ICMS70>'],
    ['ICMS90 vazio', 'ICMS90', { cod: '90' }, {},
        '<ICMS90><orig>0</orig><CST>90</CST></ICMS90>'],
    ['ICMS90 preenchido', 'ICMS90', { cod: '90', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' }, {},
        '<ICMS90><orig>0</orig><CST>90</CST><modBC>3</modBC><vBC>100.00</vBC><pICMS>18.0000</pICMS><vICMS>18.00</vICMS><modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>7.20</vICMSST></ICMS90>'],
    ['ICMSPart', 'ICMSPart', { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18', grupo_especial: 'part', p_bc_op: '50', uf_st: 'SP' }, {},
        '<ICMSPart><orig>0</orig><CST>10</CST><modBC>3</modBC><vBC>100.00</vBC><pICMS>18.0000</pICMS><vICMS>18.00</vICMS><modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>7.20</vICMSST><pBCOp>50.0000</pBCOp><UFST>SP</UFST></ICMSPart>'],
    ['ICMSST', 'ICMSST', { cod: '60', grupo_especial: 'st_repasse', v_bc_st_ret_un: '40,00', p_st: '18', v_icms_substituto_un: '5,40', v_icms_st_ret_un: '7,20', v_bc_st_dest_un: '45,00', v_icms_st_dest_un: '8,10' }, { op: 30000, qCom: 3 },
        '<ICMSST><orig>0</orig><CST>60</CST><vBCSTRet>120.00</vBCSTRet><pST>18.0000</pST><vICMSSubstituto>16.20</vICMSSubstituto><vICMSSTRet>21.60</vICMSSTRet><vBCSTDest>135.00</vBCSTDest><vICMSSTDest>24.30</vICMSSTDest></ICMSST>'],
    ['ICMSSN101', 'ICMSSN101', { cod: '101', p_cred_sn: '2.5' }, {},
        '<ICMSSN101><orig>0</orig><CSOSN>101</CSOSN><pCredSN>2.5000</pCredSN><vCredICMSSN>2.50</vCredICMSSN></ICMSSN101>'],
    ['ICMSSN102', 'ICMSSN102', { cod: '102' }, {},
        '<ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102>'],
    ['ICMSSN201', 'ICMSSN201', { cod: '201', p_cred_sn: '2.5', p_icms_proprio_st: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' }, {},
        '<ICMSSN201><orig>0</orig><CSOSN>201</CSOSN><modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>7.20</vICMSST><pCredSN>2.5000</pCredSN><vCredICMSSN>2.50</vCredICMSSN></ICMSSN201>'],
    ['ICMSSN202', 'ICMSSN202', { cod: '202', p_icms_proprio_st: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' }, {},
        '<ICMSSN202><orig>0</orig><CSOSN>202</CSOSN><modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>7.20</vICMSST></ICMSSN202>'],
    ['ICMSSN500 vazio', 'ICMSSN500', { cod: '500' }, {},
        '<ICMSSN500><orig>0</orig><CSOSN>500</CSOSN></ICMSSN500>'],
    ['ICMSSN500 retida', 'ICMSSN500', { cod: '500', v_bc_st_ret_un: '40,00', p_st: '18', v_icms_substituto_un: '5,40', v_icms_st_ret_un: '7,20' }, {},
        '<ICMSSN500><orig>0</orig><CSOSN>500</CSOSN><vBCSTRet>40.00</vBCSTRet><pST>18.0000</pST><vICMSSubstituto>5.40</vICMSSubstituto><vICMSSTRet>7.20</vICMSSTRet></ICMSSN500>'],
    ['ICMSSN900 vazio', 'ICMSSN900', { cod: '900' }, {},
        '<ICMSSN900><orig>0</orig><CSOSN>900</CSOSN></ICMSSN900>'],
    ['ICMSSN900 preenchido', 'ICMSSN900', { cod: '900', mod_bc: '3', p_icms: '18', p_cred_sn: '2', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' }, {},
        '<ICMSSN900><orig>0</orig><CSOSN>900</CSOSN><modBC>3</modBC><vBC>100.00</vBC><pICMS>18.0000</pICMS><vICMS>18.00</vICMS><modBCST>4</modBCST><pMVAST>40.0000</pMVAST><vBCST>140.00</vBCST><pICMSST>18.0000</pICMSST><vICMSST>7.20</vICMSST><pCredSN>2.0000</pCredSN><vCredICMSSN>2.00</vCredICMSSN></ICMSSN900>'],
];

for (const [nome, grupo, bloco, extra, trecho] of CASOS) {
    test('XML ' + nome + ' passa no XSD e traz os valores', () => confere(grupo, bloco, extra, trecho));
}
test('conjunto parcial vira erro e não XML', () => {
    const r = I.grupoXml('ICMS00', { orig: '0', CST: '00', modBC: '3', vBC: 10000, pICMS: 18, vICMS: 1800, pFCP: 2 });
    assert.strictEqual(r.xml, '');
    assert.deepStrictEqual(r.erros.map(e => e.codigo + ':' + e.campo), ['conjunto_incompleto:vFCP']);
    const sem = I.grupoXml('ICMS00', { orig: '0', CST: '00', modBC: '3', vBC: 10000, pICMS: 18 });
    assert.deepStrictEqual(sem.erros.map(e => e.codigo + ':' + e.campo), ['campo_obrigatorio:vICMS']);
    assert.strictEqual(sem.xml, '');
    // conjunto interno incompleto dentro de um externo completo
    const dif = I.grupoXml('ICMS90', { orig: '0', CST: '90', modBC: '3', vBC: 10000, pICMS: 1800, vICMS: 1800, vICMSOp: 100 });
    assert.deepStrictEqual(dif.erros.map(e => e.campo), ['pDif', 'vICMSDif']);
});

test('zero em pFCP vira erro', () => {
    const r = I.grupoXml('ICMS00', { orig: '0', CST: '00', modBC: '3', vBC: 10000, pICMS: 18, vICMS: 1800, pFCP: 0, vFCP: 0 });
    assert.strictEqual(r.xml, '');
    assert.deepStrictEqual(r.erros.map(e => e.codigo + ':' + e.campo), ['zero_nao_permitido:pFCP']);
    // zero num tipo comum (dinheiro) e valido; NaN nunca vira texto
    assert.match(I.grupoXml('ICMS00', { orig: '0', CST: '00', modBC: '3', vBC: 0, pICMS: 18, vICMS: 0 }).xml, /<vBC>0\.00<\/vBC>/);
    const nan = I.grupoXml('ICMS00', { orig: '0', CST: '00', modBC: '3', vBC: NaN, pICMS: 18, vICMS: 0 });
    assert.deepStrictEqual(nan.erros.map(e => e.codigo + ':' + e.campo), ['formato:vBC']);
});

test('ICMSSN102 e SN900 emitem orig (opcional) sempre', () => {
    for (const [grupo, cod] of [['ICMSSN102', '102'], ['ICMSSN900', '900']]) {
        const r = I.icmsXml(calc({ cod }, grupo));
        assert.deepStrictEqual(r.erros, []);
        assert.ok(r.xml.includes('<' + grupo + '><orig>0</orig><CSOSN>' + cod + '</CSOSN>'), r.xml);
    }
});

test('CSOSN 900 vazio', () => {
    assert.strictEqual(I.icmsXml(calc({ cod: '900' }, 'ICMSSN900')).xml, '<ICMS><ICMSSN900><orig>0</orig><CSOSN>900</CSOSN></ICMSSN900></ICMS>');
});

test('ausência nunca vira zero; erros do cálculo passam adiante; envolver e grupo desconhecido', () => {
    const r = I.grupoXml('ICMS51', { orig: '0', CST: '51' });
    assert.ok(!/0\.0000|0\.00/.test(r.xml), r.xml);
    const c = calc({ cod: '00', mod_bc: '3' }, 'ICMS00');
    const e = I.icmsXml(c);
    assert.strictEqual(e.xml, '');
    assert.deepStrictEqual(e.erros, c.erros);
    assert.strictEqual(I.grupoXml('ICMS51', { orig: '0', CST: '51' }, { envolver: 'X' }).xml, '<X><orig>0</orig><CST>51</CST></X>');
    assert.strictEqual(I.grupoXml('ICMS51', { orig: '0', CST: '51' }, { envolver: '' }).xml, '<orig>0</orig><CST>51</CST>');
    assert.strictEqual(I.grupoXml('NAOEXISTE', {}).erros[0].codigo, 'grupo_desconhecido');
});
