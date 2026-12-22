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
    const nota = notaComIcms(r.xml);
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

// ---------- escolhas (um ramo ou outro): PISOutr, IPITrib e PISST ----------
const cod = (g, v) => I.grupoXml(g, v).erros.map(e => e.codigo + ':' + e.campo);
// injeta o grupo gerado numa nota base valida e confere no XSD
async function escolhaNoXsd(xmlGrupo, antes, envolve) {
    const nota = notaComIcms('<ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS>');
    // antes: tag onde inserir antes dela; ou 'PIS' para trocar o <PIS> existente
    const xml = antes === 'PIS' ? nota.xml.replace(/<PIS>.*?<\/PIS>/, () => envolve(xmlGrupo)) : nota.xml.replace(antes, () => envolve(xmlGrupo) + antes);
    assert.notStrictEqual(xml, nota.xml);
    await noXsd(xml, nota.chave);
}

test('escolha PISOutr: um ramo completo passa no XSD; vazio, meio ramo e dois ramos viram erro', async () => {
    const a = I.grupoXml('PISOutr', { CST: '49', vBC: 10000, pPIS: 0.65, vPIS: 65 });
    assert.deepStrictEqual(a.erros, []);
    assert.strictEqual(a.xml, '<PISOutr><CST>49</CST><vBC>100.00</vBC><pPIS>0.6500</pPIS><vPIS>0.65</vPIS></PISOutr>');
    const b = I.grupoXml('PISOutr', { CST: '49', qBCProd: 2, vAliqProd: 1.5, vPIS: 300 });
    assert.deepStrictEqual(b.erros, []);
    assert.strictEqual(b.xml, '<PISOutr><CST>49</CST><qBCProd>2.0000</qBCProd><vAliqProd>1.5000</vAliqProd><vPIS>3.00</vPIS></PISOutr>');
    for (const r of [a, b]) await escolhaNoXsd(r.xml, 'PIS', x => '<PIS>' + x + '</PIS>');
    assert.deepStrictEqual(cod('PISOutr', { CST: '49', vPIS: 0 }), ['campo_obrigatorio:vBC']);
    assert.deepStrictEqual(cod('PISOutr', { CST: '49', vBC: 10000, vPIS: 65 }), ['conjunto_incompleto:pPIS']);
    assert.deepStrictEqual(cod('PISOutr', { CST: '49', qBCProd: 2, vPIS: 65 }), ['conjunto_incompleto:vAliqProd']);
    assert.deepStrictEqual(cod('PISOutr', { CST: '49', vBC: 10000, pPIS: 1, qBCProd: 2, vAliqProd: 1, vPIS: 65 }), ['formato:qBCProd']);
    assert.match(I.grupoXml('PISOutr', { CST: '49', vPIS: 0 }).erros[0].mensagem, /vBC \+ pPIS ou qBCProd \+ vAliqProd/);
});

test('escolha IPITrib: um ramo completo passa no XSD; vazio, meio ramo e dois ramos viram erro', async () => {
    const a = I.grupoXml('IPITrib', { CST: '50', vBC: 10000, pIPI: 5, vIPI: 500 });
    assert.deepStrictEqual(a.erros, []);
    assert.strictEqual(a.xml, '<IPITrib><CST>50</CST><vBC>100.00</vBC><pIPI>5.0000</pIPI><vIPI>5.00</vIPI></IPITrib>');
    const b = I.grupoXml('IPITrib', { CST: '50', qUnid: 3, vUnid: 2, vIPI: 600 });
    assert.deepStrictEqual(b.erros, []);
    assert.strictEqual(b.xml, '<IPITrib><CST>50</CST><qUnid>3.0000</qUnid><vUnid>2.0000</vUnid><vIPI>6.00</vIPI></IPITrib>');
    for (const r of [a, b]) await escolhaNoXsd(r.xml, '<PIS>', x => '<IPI><cEnq>999</cEnq>' + x + '</IPI>');
    assert.deepStrictEqual(cod('IPITrib', { CST: '50', vIPI: 0 }), ['campo_obrigatorio:vBC']);
    assert.deepStrictEqual(cod('IPITrib', { CST: '50', vBC: 10000, vIPI: 5 }), ['conjunto_incompleto:pIPI']);
    assert.deepStrictEqual(cod('IPITrib', { CST: '50', vBC: 10000, pIPI: 5, qUnid: 3, vUnid: 2, vIPI: 5 }), ['formato:qUnid']);
});

test('escolha PISST: um ramo completo passa no XSD; vBC (Opc) zero vira erro; vazio e dois ramos viram erro', async () => {
    const a = I.grupoXml('PISST', { vBC: 10000, pPIS: 0.65, vPIS: 65, indSomaPISST: '1' });
    assert.deepStrictEqual(a.erros, []);
    assert.strictEqual(a.xml, '<PISST><vBC>100.00</vBC><pPIS>0.6500</pPIS><vPIS>0.65</vPIS><indSomaPISST>1</indSomaPISST></PISST>');
    const b = I.grupoXml('PISST', { qBCProd: 2, vAliqProd: 1.5, vPIS: 300 });
    assert.deepStrictEqual(b.erros, []);
    assert.strictEqual(b.xml, '<PISST><qBCProd>2.0000</qBCProd><vAliqProd>1.5000</vAliqProd><vPIS>3.00</vPIS></PISST>');
    for (const r of [a, b]) await escolhaNoXsd(r.xml, '<COFINS>', x => x);
    assert.deepStrictEqual(cod('PISST', { vBC: 0, pPIS: 1, vPIS: 0 }), ['zero_nao_permitido:vBC']);
    assert.deepStrictEqual(cod('PISST', { vPIS: 0 }), ['campo_obrigatorio:vBC']);
    assert.deepStrictEqual(cod('PISST', { vBC: 10000, vPIS: 65 }), ['conjunto_incompleto:pPIS']);
    assert.deepStrictEqual(cod('PISST', { vBC: 10000, pPIS: 1, qBCProd: 2, vAliqProd: 1, vPIS: 65 }), ['formato:qBCProd']);
});

// ---------- Task 7: IPI, PIS/COFINS, ST, DIFAL e det/prod ----------
const { gerar, empresa, base } = require('./nfe-xsd-ajuda.js');
const ctxItem = { op: 10000, qTrib: 3 };
const ipiCalc = (ipi, extra) => C.calcularIpi(Object.assign({ usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '5' }, ipi), Object.assign({}, ctxItem, extra));
const pc = (nome, cfg, extra) => C.calcularPisCofins(nome, cfg, Object.assign({}, ctxItem, extra));
// troca o <IPI>/<PIS>/... da nota base valida pelo trecho gerado e confere no XSD
async function imposto(trechoImposto) {
    const nota = notaComIcms('<ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS>');
    const xml = nota.xml.replace(/<imposto>.*?<\/imposto>/, () => '<imposto>' + trechoImposto + '</imposto>');
    await noXsd(xml, nota.chave);
}
const ICMS102 = '<ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS>';
const PISN = '<PIS><PISNT><CST>04</CST></PISNT></PIS>', COFN = '<COFINS><COFINSNT><CST>04</CST></COFINSNT></COFINS>';

test('IPI por alíquota, por unidade, IPINT e selo/CNPJProd: XML e XSD', async () => {
    const a = I.ipiXml(ipiCalc({}));
    assert.deepStrictEqual(a.erros, []);
    assert.strictEqual(a.xml, '<IPI><cEnq>999</cEnq><IPITrib><CST>50</CST><vBC>100.00</vBC><pIPI>5.0000</pIPI><vIPI>5.00</vIPI></IPITrib></IPI>');
    const u = I.ipiXml(ipiCalc({ tipo: 'unid', aliq: '', v_unid: '1,5' }));
    assert.strictEqual(u.xml, '<IPI><cEnq>999</cEnq><IPITrib><CST>50</CST><qUnid>3.0000</qUnid><vUnid>1.5000</vUnid><vIPI>4.50</vIPI></IPITrib></IPI>');
    const nt = I.ipiXml(ipiCalc({ cst: '53', aliq: '' }));
    assert.strictEqual(nt.xml, '<IPI><cEnq>999</cEnq><IPINT><CST>53</CST></IPINT></IPI>');
    const selo = I.ipiXml(ipiCalc({ c_selo: 'AB12', q_selo: '100', cnpj_prod: '11222333000181' }));
    assert.strictEqual(selo.xml, '<IPI><CNPJProd>11222333000181</CNPJProd><cSelo>AB12</cSelo><qSelo>100</qSelo><cEnq>999</cEnq><IPITrib><CST>50</CST><vBC>100.00</vBC><pIPI>5.0000</pIPI><vIPI>5.00</vIPI></IPITrib></IPI>');
    for (const r of [a, u, nt, selo]) await imposto(ICMS102 + r.xml + PISN + COFN);
});

test('IPI: parte com erro não gera XML; sem grupo ou sem cEnq vira erro', () => {
    const ruim = ipiCalc({ aliq: '' });
    assert.ok(ruim.erros.length);
    const r = I.ipiXml(ruim);
    assert.strictEqual(r.xml, '');
    assert.deepStrictEqual(r.erros, ruim.erros);
    assert.strictEqual(I.ipiXml(null).erros[0].codigo, 'grupo_desconhecido');
    assert.strictEqual(I.ipiXml({ grupo: 'IPINT', valores: { CST: '53' }, erros: [] }).erros[0].campo, 'cEnq');
});

test('PIS e COFINS: Aliq, Qtde, NT e Outr (alíquota e quantidade), sem vBC constante', async () => {
    const casos = [
        ['PIS', { cst: '01', aliq: '0,65' }, '<PIS><PISAliq><CST>01</CST><vBC>100.00</vBC><pPIS>0.6500</pPIS><vPIS>0.65</vPIS></PISAliq></PIS>'],
        ['PIS', { cst: '03', v_aliq_prod: '1,5' }, '<PIS><PISQtde><CST>03</CST><qBCProd>3.0000</qBCProd><vAliqProd>1.5000</vAliqProd><vPIS>4.50</vPIS></PISQtde></PIS>'],
        ['PIS', { cst: '04' }, '<PIS><PISNT><CST>04</CST></PISNT></PIS>'],
        ['PIS', { cst: '49', tipo: 'aliq', aliq: '1' }, '<PIS><PISOutr><CST>49</CST><vBC>100.00</vBC><pPIS>1.0000</pPIS><vPIS>1.00</vPIS></PISOutr></PIS>'],
        ['PIS', { cst: '49', tipo: 'qtde', v_aliq_prod: '2' }, '<PIS><PISOutr><CST>49</CST><qBCProd>3.0000</qBCProd><vAliqProd>2.0000</vAliqProd><vPIS>6.00</vPIS></PISOutr></PIS>'],
        ['COFINS', { cst: '02', aliq: '3' }, '<COFINS><COFINSAliq><CST>02</CST><vBC>100.00</vBC><pCOFINS>3.0000</pCOFINS><vCOFINS>3.00</vCOFINS></COFINSAliq></COFINS>'],
        ['COFINS', { cst: '03', v_aliq_prod: '0,5' }, '<COFINS><COFINSQtde><CST>03</CST><qBCProd>3.0000</qBCProd><vAliqProd>0.5000</vAliqProd><vCOFINS>1.50</vCOFINS></COFINSQtde></COFINS>'],
        ['COFINS', { cst: '06' }, '<COFINS><COFINSNT><CST>06</CST></COFINSNT></COFINS>'],
        ['COFINS', { cst: '99', tipo: 'qtde', v_aliq_prod: '1' }, '<COFINS><COFINSOutr><CST>99</CST><qBCProd>3.0000</qBCProd><vAliqProd>1.0000</vAliqProd><vCOFINS>3.00</vCOFINS></COFINSOutr></COFINS>']
    ];
    for (const [nome, cfg, esperado] of casos) {
        const c = pc(nome, cfg);
        assert.deepStrictEqual(c.erros, [], nome + ' ' + cfg.cst);
        const r = I.pisCofinsXml(nome, c);
        assert.deepStrictEqual(r.erros, []);
        assert.strictEqual(r.xml, esperado);
        assert.ok(!/<vBC>0\.00<\/vBC>/.test(r.xml));
        await imposto(ICMS102 + (nome === 'PIS' ? r.xml + COFN : PISN + r.xml));
    }
    const sem = I.pisCofinsXml('PIS', { grupo: null, valores: {} });
    assert.strictEqual(sem.xml, '');
    assert.strictEqual(sem.erros[0].codigo, 'grupo_desconhecido');
    const err = pc('PIS', { cst: '01', aliq: '' });
    assert.deepStrictEqual(I.pisCofinsXml('PIS', err).erros, err.erros);
});

test('PISST e COFINSST: alíquota e quantidade; indSoma só se preenchido; sem ST = vazio', async () => {
    const a = pc('PIS', { cst: '04', st: { usa: true, tipo: 'aliq', aliq: '0,65' } });
    assert.deepStrictEqual(a.erros, []);
    assert.strictEqual(I.stXml('PISST', a.st.valores).xml, '<PISST><vBC>100.00</vBC><pPIS>0.6500</pPIS><vPIS>0.65</vPIS></PISST>');
    const b = pc('PIS', { cst: '04', st: { usa: true, tipo: 'aliq', aliq: '0,65', ind_soma: '1' } });
    assert.strictEqual(I.stXml('PISST', b.st.valores).xml, '<PISST><vBC>100.00</vBC><pPIS>0.6500</pPIS><vPIS>0.65</vPIS><indSomaPISST>1</indSomaPISST></PISST>');
    const c = pc('COFINS', { cst: '04', st: { usa: true, tipo: 'qtde', v_aliq_prod: '0,5' } });
    const cx = I.stXml('COFINSST', c.st.valores);
    assert.deepStrictEqual(cx.erros, []);
    assert.strictEqual(cx.xml, '<COFINSST><qBCProd>3.0000</qBCProd><vAliqProd>0.5000</vAliqProd><vCOFINS>1.50</vCOFINS></COFINSST>');
    const d = pc('COFINS', { cst: '04', st: { usa: true, tipo: 'aliq', aliq: '3', ind_soma: '0' } });
    const dx = I.stXml('COFINSST', d.st.valores);
    assert.ok(dx.xml.endsWith('<indSomaCOFINSST>0</indSomaCOFINSST></COFINSST>'), dx.xml);
    await imposto(ICMS102 + PISN + I.stXml('PISST', b.st.valores).xml + COFN + cx.xml);
    assert.deepStrictEqual(I.stXml('PISST', null), { xml: '', erros: [] });
    assert.deepStrictEqual(I.stXml('PISST', {}), { xml: '', erros: [] });
});

test('ICMSUFDest: base única e dupla com FCP, validado no XSD', async () => {
    const unica = C.calcularDifal({ p_icms_uf_dest: '17', p_icms_inter: '12', difal_base: 'unica' }, { op: 10000, vIPI: 0, ufDest: 'SC' });
    assert.deepStrictEqual(unica.erros, []);
    const u = I.ufDestXml(unica.valores);
    assert.deepStrictEqual(u.erros, []);
    assert.strictEqual(u.xml, '<ICMSUFDest><vBCUFDest>100.00</vBCUFDest><pICMSUFDest>17.0000</pICMSUFDest><pICMSInter>12.00</pICMSInter><pICMSInterPart>100.0000</pICMSInterPart><vICMSUFDest>5.00</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet></ICMSUFDest>');
    const dupla = C.calcularDifal({ p_icms_uf_dest: '17', p_icms_inter: '12', difal_base: 'dupla', p_fcp_uf_dest: '2' }, { op: 10000, vIPI: 0, ufDest: 'SC' });
    assert.deepStrictEqual(dupla.erros, []);
    const d = I.ufDestXml(dupla.valores);
    assert.deepStrictEqual(d.erros, []);
    assert.ok(d.xml.includes('<pICMSInter>12.00</pICMSInter>') && d.xml.includes('<pICMSInterPart>100.0000</pICMSInterPart>') && d.xml.includes('<vICMSUFRemet>0.00</vICMSUFRemet>'), d.xml);
    assert.ok(d.xml.includes('<vBCFCPUFDest>') && d.xml.includes('<pFCPUFDest>2.0000</pFCPUFDest>') && d.xml.includes('<vFCPUFDest>'), d.xml);
    await imposto(ICMS102 + PISN + COFN + u.xml);
    await imposto(ICMS102 + PISN + COFN + d.xml);
    assert.deepStrictEqual(I.ufDestXml(null), { xml: '', erros: [] });
});

// ---------- det/prod ----------
const LINHA = { quantidade: 4, valor: 100000, desconto: 0, cfop: '5102', descricao: 'Cortina - Sala' };
const PROD = { id: 'cortina', unidade: 'UN', ncm: '63039200' };
const prodDe = (l, p, extra) => I.prodXml(Object.assign({}, LINHA, l), Object.assign({}, PROD, p), C.calcularItem({ linha: Object.assign({}, LINHA, l), produto: Object.assign({ origem: '0', icms: { cod: '102' } }, PROD, p), regime: 'simples', op: C.operacao({ ufEmit: 'SP', ufDest: 'SP', ie: '' }), ufDest: 'SP' }), (extra && extra.crt) || 1);

test('prod sem campo novo gera o mesmo XML de antes (regressão)', () => {
    const x = I.prodXml({ quantidade: 1, valor: 110000, desconto: 11000, cfop: '5102', descricao: 'Cortina - Sala - 2,00 × 2,50 m' }, { id: 'cortina', unidade: 'UN', ncm: '63039200', cativ_sn: '01' }, { qTrib: 1, prod: { gCred: [] } }, 1);
    assert.strictEqual(x, '<prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Sala - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>1100.0000000000</vUnCom><vProd>1100.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>1100.0000000000</vUnTrib><vDesc>110.00</vDesc><indTot>1</indTot><cAtivSN>01</cAtivSN></prod>');
    assert.ok(!prodXml0().includes('<cAtivSN>'));
    function prodXml0() { return I.prodXml(LINHA, PROD, { qTrib: 4, prod: {} }, 3); }
});

test('unidade tributável diferente: qTrib = qCom x fator; gtin_trib só com unidades diferentes', () => {
    const x = prodDe({}, { unidade_trib: 'M2', fator_trib: '2,5', gtin: '7891000100103', gtin_trib: '17891000100100' });
    assert.ok(x.includes('<qCom>4.0000</qCom>') && x.includes('<uTrib>M2</uTrib>') && x.includes('<qTrib>10.0000</qTrib>'), x);
    assert.ok(x.includes('<cEAN>7891000100103</cEAN><xProd>') && x.includes('<cEANTrib>17891000100100</cEANTrib>'), x);
    assert.ok(x.includes('<vUnCom>250.0000000000</vUnCom>') && x.includes('<vUnTrib>100.0000000000</vUnTrib>'), x);
    const igual = prodDe({}, { unidade_trib: 'UN', gtin: '7891000100103', gtin_trib: '17891000100100' });
    assert.ok(igual.includes('<cEANTrib>7891000100103</cEANTrib>') && igual.includes('<qTrib>4.0000</qTrib>'), igual);
    const semTrib = prodDe({}, { unidade_trib: 'M2', fator_trib: '2,5' });
    assert.ok(semTrib.includes('<cEANTrib>SEM GTIN</cEANTrib>'));
});

test('prod completo: todos os campos novos, na ordem do XSD, validado na nota', async () => {
    const p = { gtin: '7891000100103', cbarra: 'ABC-1', nve: ['AA0001', 'BB0002'], cest: '0100100', ind_escala: 'S', cnpj_fab: '11222333000181', extipi: '01', cativ_sn: '01' };
    const l = { frete: 50000 };
    const calc = { qTrib: 4, prod: { cBenef: 'SP000001', gCred: [{ cCredPresumido: 'SP000002', pCredPresumido: 1.5, vCredPresumido: 1500 }] } };
    const x = I.prodXml(Object.assign({}, LINHA, l), Object.assign({}, PROD, p), calc, 1);
    const ordem = ['cProd', 'cEAN', 'cBarra', 'xProd', 'NCM', 'NVE', 'NVE', 'CEST', 'indEscala', 'CNPJFab', 'cBenef', 'gCred', 'EXTIPI', 'CFOP', 'uCom', 'qCom', 'vUnCom', 'vProd',
        'cEANTrib', 'uTrib', 'qTrib', 'vUnTrib', 'vFrete', 'indTot', 'cAtivSN'];
    const achadas = Array.from(x.replace(/<gCred>.*<\/gCred>/, '<gCred></gCred>').matchAll(/<([A-Za-z]+)>/g), m => m[1]).filter(n => n !== 'prod');
    assert.deepStrictEqual(achadas, ordem);
    assert.ok(x.includes('<gCred><cCredPresumido>SP000002</cCredPresumido><pCredPresumido>1.5000</pCredPresumido><vCredPresumido>15.00</vCredPresumido></gCred>'), x);
    assert.ok(x.includes('<vFrete>500.00</vFrete>') && !/<vSeg>|<vDesc>|<vOutro>/.test(x), x);
    const nota = notaComIcms(ICMS102);
    await noXsd(nota.xml.replace(/<prod>.*?<\/prod>/, () => x), nota.chave);
});

test('prod: vSeg, vDesc e vOutro só se maiores que zero', () => {
    const x = I.prodXml(Object.assign({}, LINHA, { desconto: 100, seguro: 200, outros: 300, frete: 0 }), PROD, { qTrib: 4, prod: {} }, 1);
    assert.ok(x.includes('<vSeg>2.00</vSeg><vDesc>1.00</vDesc><vOutro>3.00</vOutro><indTot>1</indTot>') && !x.includes('<vFrete>'), x);
});

test('nota completa: IPI, ST, DIFAL e infAdProd no det, na ordem do XSD', async () => {
    const item = base({ inf_ad_prod: 'Cortina & trilho <nota>', gtin: '7891000100103' });
    item.ipi = { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '5', c_selo: '', q_selo: '', cnpj_prod: '' };
    item.pis.st = { usa: true, tipo: 'aliq', aliq: '0,65', v_aliq_prod: '', ind_soma: '1' };
    item.cofins.st = { usa: true, tipo: 'qtde', aliq: '', v_aliq_prod: '0,5', ind_soma: '' };
    Object.assign(item.icms, { p_icms_uf_dest: '17', p_icms_inter: '12', difal_base: 'unica' });
    const sc = { uf: 'SC', ibge: '4205407', cep: '88010-000', cidade: 'Florianopolis' };
    const g = gerar(empresa('simples', item), { destinatario: Object.assign({}, require('./nfe-xsd-ajuda.js').DEST, sc) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    const det = g.r.xml.match(/<det nItem="1">.*?<\/det>/)[0];
    const ordem = ['prod', 'ICMS', 'IPI', 'PIS', 'PISST', 'COFINS', 'COFINSST', 'ICMSUFDest', 'infAdProd'];
    const pos = ordem.map(n => det.indexOf('<' + n + '>'));
    assert.ok(pos.every(x => x >= 0), JSON.stringify(pos));
    assert.deepStrictEqual(pos, pos.slice().sort((a, b) => a - b));
    assert.ok(det.indexOf('</imposto><infAdProd>Cortina &amp; trilho &lt;nota&gt;</infAdProd></det>') > 0, det);
    await noXsd(g.r.xml, g.r.chave);
    const sem = gerar(empresa('simples', base())).r.xml;
    assert.ok(!sem.includes('infAdProd'));
});

test('prod: sem qTrib no cálculo cai para a quantidade comercial (só ocorre fora do montar, que exige cálculo sem erro)', () => {
    const x = I.prodXml(LINHA, PROD, { prod: {} }, 1);
    assert.ok(x.includes('<qTrib>4.0000</qTrib><vUnTrib>250.0000000000</vUnTrib>'), x);
});

test('prod: indEscala e CNPJFab não saem sem CEST', () => {
    const x = I.prodXml(LINHA, Object.assign({}, PROD, { ind_escala: 'S', cnpj_fab: '11222333000181' }), { qTrib: 4, prod: {} }, 1);
    assert.ok(!/<CEST>|<indEscala>|<CNPJFab>/.test(x), x);
    const com = I.prodXml(LINHA, Object.assign({}, PROD, { cest: '0100100', ind_escala: 'S', cnpj_fab: '11222333000181' }), { qTrib: 4, prod: {} }, 1);
    assert.ok(com.includes('<CEST>0100100</CEST><indEscala>S</indEscala><CNPJFab>11222333000181</CNPJFab>'), com);
});

test('IE do destinatário sem dígitos (abc) bloqueia a nota com a mensagem exata', () => {
    const dest = Object.assign({}, require('./nfe-xsd-ajuda.js').DEST, { ie: 'abc' });
    const r = gerar(empresa('simples', base()), { destinatario: dest }).r;
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Destinatário: inscrição estadual inválida.'), JSON.stringify(r.erros));
    assert.strictEqual(r.erros.filter(m => /inscrição estadual/i.test(m)).length, 1, JSON.stringify(r.erros));   // uma vez so, sem repetir por produto
});

// ---------- Task 8: icmsTotXml ----------
const { gerar: gerarNota, empresa: empNota, base: baseNota } = require('./nfe-xsd-ajuda.js');
const totBase = () => ({ vProd: 30000, vDesc: 2000, vFrete: 0, vSeg: 0, vOutro: 0, vII: 0, vIPIDevol: 0, vBC: 10000, vICMS: 1800, vICMSDeson: 2160, vFCP: 0,
    vBCST: 15400, vST: 972, vFCPST: 308, vFCPSTRet: 0, vIPI: 1000, vPIS: 0, vCOFINS: 0, vNF: 28120, temUFDest: false, temMono: false,
    vFCPUFDest: 0, vICMSUFDest: 0, vICMSUFRemet: 0, qBCMono: 0, vICMSMono: 0, qBCMonoReten: 0, vICMSMonoReten: 0, qBCMonoRet: 0, vICMSMonoRet: 0 });

test('icmsTotXml: ordem do XSD, obrigatórias com a soma real, opcionais ausentes sem DIFAL/mono', () => {
    const r = I.icmsTotXml(totBase());
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.xml, '<ICMSTot><vBC>100.00</vBC><vICMS>18.00</vICMS><vICMSDeson>21.60</vICMSDeson><vFCP>0.00</vFCP><vBCST>154.00</vBCST><vST>9.72</vST>'
        + '<vFCPST>3.08</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>300.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>20.00</vDesc><vII>0.00</vII>'
        + '<vIPI>10.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>281.20</vNF></ICMSTot>');
});

test('icmsTotXml: DIFAL e monofásico só saem com temUFDest / grupos presentes; quantidade em 2 casas', () => {
    const t = Object.assign(totBase(), { temUFDest: true, vFCPUFDest: 200, vICMSUFDest: 600, vICMSUFRemet: 0, monoGrupos: { mono: true, reten: false, ret: false }, temMono: true, qBCMono: 12.3456, vICMSMono: 777 });
    const r = I.icmsTotXml(t);
    assert.deepStrictEqual(r.erros, []);
    assert.ok(r.xml.includes('<vICMSDeson>21.60</vICMSDeson><vFCPUFDest>2.00</vFCPUFDest><vICMSUFDest>6.00</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet><vFCP>'), r.xml);
    assert.ok(r.xml.includes('<vFCPSTRet>0.00</vFCPSTRet><qBCMono>12.35</qBCMono><vICMSMono>7.77</vICMSMono><vProd>'), r.xml);
    assert.ok(!/qBCMonoRet/.test(r.xml));
});

test('icmsTotXml: nota completa com ICMSTot gerado passa no XSD', async () => {
    const g = gerarNota(empNota('simples', baseNota()));
    assert.strictEqual(g.r.ok, true);
    await noXsd(g.r.xml, g.r.chave);
});

// ---------- IBS/CBS: arvoreXml generico ----------
test('arvoreXml: so um ramo por escolha, no sem descendente nao sai, obrigatorio faltando vira Error com o caminho', () => {
    const G = require('../js/nfe-grupos-core.js');
    const arv = G.arvore('IBSCBS');
    const cred = { vBCCredPres: 10000, cCredPres: '01', gIBSCredPres: { pCredPres: 1, vCredPres: 100, vCredPresCondSus: 100 } };
    const x = I.arvoreXml(arv, { CST: '000', cClassTrib: '000003', gCredPresOper: cred });
    assert.ok(x.includes('<vCredPres>1.00</vCredPres>') && !x.includes('vCredPresCondSus'), x);
    assert.ok(!x.includes('gIBSCBS'));
    assert.throws(() => I.arvoreXml(arv, { CST: '000' }), /IBSCBS\/cClassTrib/);
    assert.throws(() => I.arvoreXml(arv, { CST: '000', cClassTrib: '000003', gCredPresOper: { vBCCredPres: 1, cCredPres: '01', gIBSCredPres: { pCredPres: 1 } } }), /gIBSCredPres/);
    assert.strictEqual(I.arvoreXml(G.arvore('IBSCBSTot'), {}), '');
});

// ---------- NF-e 3b, Task 4: detExport no prod ----------
test('prodXml: detExport depois de cAtivSN', () => {
    const l = { quantidade: 1, valor: 110000, desconto: 0, cfop: '7101', descricao: 'Cortina', detExport: [{ nDraw: '2020001', nRE: '12', chNFe: '3'.repeat(44), qExport: '1,5' }, { nDraw: '9', nRE: '', chNFe: '', qExport: '' }] };
    const x = I.prodXml(l, { id: 'cortina', unidade: 'UN', ncm: '63039200', cativ_sn: '01' }, { qTrib: 1, prod: {} }, 1);
    assert.ok(x.indexOf('<cAtivSN>') < x.indexOf('<detExport>'));
    assert.ok(x.endsWith('<cAtivSN>01</cAtivSN><detExport><nDraw>2020001</nDraw><exportInd><nRE>12</nRE><chNFe>' + '3'.repeat(44) + '</chNFe><qExport>1.5000</qExport></exportInd></detExport><detExport><nDraw>9</nDraw></detExport></prod>'), x);
});

test('prodXml: sem detExport igual a hoje', () => {
    const l = { quantidade: 1, valor: 110000, desconto: 11000, cfop: '5102', descricao: 'Cortina - Sala - 2,00 × 2,50 m' };
    const p = { id: 'cortina', unidade: 'UN', ncm: '63039200', cativ_sn: '01' };
    const antes = I.prodXml(l, p, { qTrib: 1, prod: { gCred: [] } }, 1);
    assert.ok(!antes.includes('detExport'));
    assert.strictEqual(I.prodXml(Object.assign({}, l, { detExport: [] }), p, { qTrib: 1, prod: { gCred: [] } }, 1), antes);
    assert.strictEqual(I.prodXml(Object.assign({}, l, { detExport: undefined }), p, { qTrib: 1, prod: { gCred: [] } }, 1), antes);
});

test('prodXml: normaliza o detExport cru (nunca emite o texto de entrada)', () => {
    const l = { quantidade: 1, valor: 110000, desconto: 0, cfop: '7101', descricao: 'Cortina', detExport: [
        { nDraw: ' 7 ', nRE: '12-3', chNFe: 'a'.repeat(44), qExport: '1,5' },
        { nDraw: '', nRE: '', chNFe: '', qExport: '' }, 'lixo', null,
        { nDraw: '', nRE: '9', chNFe: 'b'.repeat(44), qExport: '0' }] };
    const x = I.prodXml(l, { id: 'cortina', unidade: 'UN', ncm: '63039200', cativ_sn: '01' }, { qTrib: 1, prod: {} }, 1);
    assert.ok(x.endsWith('<detExport><nDraw>7</nDraw><exportInd><nRE>123</nRE><chNFe>' + 'A'.repeat(44) + '</chNFe><qExport>1.5000</qExport></exportInd></detExport><detExport></detExport></prod>'), x);
    assert.strictEqual((x.match(/<detExport>/g) || []).length, 2);
});

// ---------- NF-e 3c1: grupos da reforma por item no <IBSCBS> e o total <gEstornoCred> ----------
const EMP3C1 = { p_ibs_uf: '0,1', p_ibs_mun: '0', p_cbs: '0,9' };
const ibsXml3c1 = (b, ibsItem) => {
    const c = C.calcularIbsCbs({ linha: { valor: 100000, quantidade: 1 }, produto: { ibscbs: b }, aliq: EMP3C1, data: '2026-12-17', ibsItem, item: 1 });
    assert.deepStrictEqual(c.erros, []);
    const r = I.ibsCbsXml(c);
    assert.deepStrictEqual(r.erros, []);
    return r.xml;
};
const pos = (xml, tg) => { const i = xml.indexOf('<' + tg + '>'); assert.ok(i >= 0, tg + ' ausente em ' + xml); return i; };

test('ibsCbsXml: ordem do XSD com estorno, transferência, ajuste e crédito da ZFM', () => {
    // 200054: gIBSCBS, gEstornoCred, gCredPresOper? (a tabela nao liga o credito presumido aqui; a ordem e a do XSD)
    const e = ibsXml3c1({ cst: '200', cclasstrib: '200054' }, { estorno: { vIBS: '1,50', vCBS: '2', dPerda: '2026-12-01' } });
    assert.ok(pos(e, 'gIBSCBS') < pos(e, 'gEstornoCred'));
    assert.ok(e.includes('<gEstornoCred><vIBSEstCred>1.50</vIBSEstCred><vCBSEstCred>2.00</vCBSEstCred><dPerda>2026-12-01</dPerda></gEstornoCred>'), e);
    // o credito presumido de operacao vem depois do estorno (ordem do XSD) quando os dois existem no mesmo calculo
    const com = I.ibsCbsXml({ cst: '000', cclasstrib: '000003', grupo: null, erros: [], estorno: { vIBS: 100, vCBS: 200 },
        credPres: { vBC: 100000, cod: '1', xDecPag: 'x', ibs: { p: 1, v: 10, condSus: false } } }).xml;
    assert.ok(pos(com, 'gEstornoCred') < pos(com, 'gCredPresOper'), com);
    const d = ibsXml3c1({ cst: '410', cclasstrib: '410026' }, { estorno: { vIBS: '0', vCBS: '0' } });
    assert.ok(pos(d, 'indDoacao') < pos(d, 'gEstornoCred'));
    const t = ibsXml3c1({ cst: '800', cclasstrib: '800001' }, { transf: { competApur: '2026-11', vIBS: '3,05', vCBS: '4' } });
    assert.strictEqual(t, '<IBSCBS><CST>800</CST><cClassTrib>800001</cClassTrib><gTransfCred><competApur>2026-11</competApur><vIBS>3.05</vIBS><vCBS>4.00</vCBS></gTransfCred></IBSCBS>');
    const a = ibsXml3c1({ cst: '811', cclasstrib: '811001' }, { ajuste: { competApur: '2025-01', vIBS: '1', vCBS: '2' } });
    assert.strictEqual(a, '<IBSCBS><CST>811</CST><cClassTrib>811001</cClassTrib><gAjusteCompet><competApur>2025-01</competApur><vIBS>1.00</vIBS><vCBS>2.00</vCBS></gAjusteCompet></IBSCBS>');
    const z = ibsXml3c1({ cst: '810', cclasstrib: '810001', zfm_tp: '1' }, { zfm: { competApur: '2026-12', vCredPres: '50' } });
    assert.strictEqual(z, '<IBSCBS><CST>810</CST><cClassTrib>810001</cClassTrib><gCredPresIBSZFM><competApur>2026-12</competApur><tpCredPresIBSZFM>1</tpCredPresIBSZFM><vCredPresIBSZFM>50.00</vCredPresIBSZFM></gCredPresIBSZFM></IBSCBS>');
});

test('ibsCbsXml: 0 sai 0.00 e dPerda ausente não sai', () => {
    const x = ibsXml3c1({ cst: '410', cclasstrib: '410030' }, { estorno: { vIBS: '0', vCBS: '0,00' } });
    assert.strictEqual(x, '<IBSCBS><CST>410</CST><cClassTrib>410030</cClassTrib><gEstornoCred><vIBSEstCred>0.00</vIBSEstCred><vCBSEstCred>0.00</vCBSEstCred></gEstornoCred></IBSCBS>');
    assert.ok(!x.includes('dPerda'));
    assert.ok(ibsXml3c1({ cst: '800', cclasstrib: '800001' }, { transf: { competApur: '2026-01', vIBS: '0', vCBS: '0' } }).includes('<vIBS>0.00</vIBS><vCBS>0.00</vCBS>'));
});

test('ibsCbsXml: sem os grupos novos o XML é o de antes', () => {
    assert.strictEqual(ibsXml3c1({ cst: '410', cclasstrib: '410001' }), '<IBSCBS><CST>410</CST><cClassTrib>410001</cClassTrib></IBSCBS>');
});

test('ibsCbsTotXml: gEstornoCred só com temEstorno, depois de gCBS', () => {
    const tot = { vBCIBSCBS: 0, vIBSEstCred: 1000, vCBSEstCred: 500 };
    const com = I.ibsCbsTotXml(Object.assign({ temEstorno: true }, tot)).xml;
    assert.ok(com.includes('</gCBS><gEstornoCred><vIBSEstCred>10.00</vIBSEstCred><vCBSEstCred>5.00</vCBSEstCred></gEstornoCred></IBSCBSTot>'), com);
    const zero = I.ibsCbsTotXml({ temEstorno: true }).xml;
    assert.ok(zero.includes('<gEstornoCred><vIBSEstCred>0.00</vIBSEstCred><vCBSEstCred>0.00</vCBSEstCred></gEstornoCred>'), zero);
    const sem = I.ibsCbsTotXml(Object.assign({ temEstorno: false }, tot)).xml;
    assert.ok(!sem.includes('gEstornoCred'));
    assert.ok(!I.ibsCbsTotXml(tot).xml.includes('gEstornoCred'));
    assert.ok(!I.ibsCbsTotXml({}).xml.includes('gEstornoCred'));
});

// ---------- Imposto Seletivo (NF-e 3c4) ----------
test('isXml: só com os códigos', () => {
    assert.strictEqual(I.isXml('123', '654321', null), '<IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS></IS>');
    assert.strictEqual(I.isXml('123', '654321'), '<IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS></IS>');
});

test('isXml: completo, na ordem do XSD', () => {
    const x = I.isXml('123', '654321', { vBC: 10050, p: '7.5000', adRem: '2.2500', uTrib: 'kg', qTrib: '2.5000', v: 754 });
    assert.strictEqual(x, '<IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS><vBCIS>100.50</vBCIS><pIS>7.5000</pIS><adRemIS>2.2500</adRemIS><uTrib>kg</uTrib><qTrib>2.5000</qTrib><vIS>7.54</vIS></IS>');
});

test('isXml: sem adRemIS e sem unidade as tags não saem', () => {
    const x = I.isXml('123', '654321', { vBC: 0, p: '0.0000', v: 0 });
    assert.strictEqual(x, '<IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS><vBCIS>0.00</vBCIS><pIS>0.0000</pIS><vIS>0.00</vIS></IS>');
    assert.ok(!/adRemIS|uTrib|qTrib/.test(x));
});

test('isTotXml', () => {
    assert.strictEqual(I.isTotXml(1734), '<ISTot><vIS>17.34</vIS></ISTot>');
    assert.strictEqual(I.isTotXml(0), '<ISTot><vIS>0.00</vIS></ISTot>');
});
// ---------- 3c4: composição do Simples (gTribSN) ----------
test('ibsCbsXml: gTribSN depois do gIBSCBS e antes do gEstornoCred', () => {
    const SN = { tribSN: { pIBSSN: '7,5', vIBSSN: '12,34', pCBSSN: '0,1234', vCBSSN: '5' } };
    const x = ibsXml3c1({ cst: '000', cclasstrib: '000001' }, SN);
    assert.ok(x.includes('</gCBS></gIBSCBS><gTribSN><gIBSSN><pIBSSN>7.5000</pIBSSN><vIBSSN>12.34</vIBSSN></gIBSSN><gCBSSN><pCBSSN>0.1234</pCBSSN><vCBSSN>5.00</vCBSSN></gCBSSN></gTribSN></IBSCBS>'), x);
    const so = ibsXml3c1({ cst: '000', cclasstrib: '000001' }, { tribSN: { pCBSSN: '1', vCBSSN: '0' } });
    assert.ok(so.includes('</gIBSCBS><gTribSN><gCBSSN><pCBSSN>1.0000</pCBSSN><vCBSSN>0.00</vCBSSN></gCBSSN></gTribSN></IBSCBS>'), so);
    assert.ok(!so.includes('gIBSSN'));
    const dez = ibsXml3c1({ cst: '410', cclasstrib: '410003' }, { tribSN: { pCBSSN: '1', vCBSSN: '2' } });
    assert.ok(dez.startsWith('<IBSCBS><CST>410</CST><cClassTrib>410003</cClassTrib>') && dez.endsWith('<gTribSN><gCBSSN><pCBSSN>1.0000</pCBSSN><vCBSSN>2.00</vCBSSN></gCBSSN></gTribSN></IBSCBS>') && !dez.includes('gIBSCBS'), dez);
    const est = ibsXml3c1({ cst: '410', cclasstrib: '410030' }, { estorno: { vIBS: '1', vCBS: '2' }, tribSN: { pCBSSN: '1', vCBSSN: '2' } });
    assert.ok(/<\/gTribSN><gEstornoCred>/.test(est), est);
});

test('ibsCbsTotXml: gTribSN último filho, só com temTribSN', () => {
    const tot = { vBCIBSCBS: 0, vIBSSN: 1000, vCBSSN: 500 };
    const com = I.ibsCbsTotXml(Object.assign({ temTribSN: true }, tot)).xml;
    assert.ok(com.endsWith('</gCBS><gTribSN><vIBSSN>10.00</vIBSSN><vCBSSN>5.00</vCBSSN></gTribSN></IBSCBSTot>'), com);
    const zero = I.ibsCbsTotXml({ temTribSN: true }).xml;
    assert.ok(zero.includes('<gTribSN><vIBSSN>0.00</vIBSSN><vCBSSN>0.00</vCBSSN></gTribSN>'), zero);
    assert.ok(!I.ibsCbsTotXml(tot).xml.includes('gTribSN'));
    assert.ok(!I.ibsCbsTotXml({}).xml.includes('gTribSN'));
    const ambos = I.ibsCbsTotXml(Object.assign({ temTribSN: true, temEstorno: true }, tot)).xml;
    assert.ok(ambos.indexOf('<gEstornoCred>') < ambos.indexOf('<gTribSN>'), ambos);
});

