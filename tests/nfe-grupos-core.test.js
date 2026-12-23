'use strict';
// Mapa de grupos da NF-e gerado do XSD oficial + campos do bloco de ICMS + enumeracoes pequenas.
const test = require('node:test');
const assert = require('node:assert');
require('./tabelas-fiscais-teste.js').registrarTabelasDeTeste();
const G = require('../js/nfe-grupos-core.js');
const XSD = require('../js/nfe-grupos-xsd.js');
const gerador = require('../tools/tabelas-fiscais/gerar-grupos.js');

const no = (grupo, tag) => G.nos(grupo).find(n => n.tag === tag);
const campos = (grupo, bloco) => G.camposDoBloco(grupo, bloco).map(c => c.campo);

test('todos os grupos pedidos existem no mapa', () => {
    assert.strictEqual(gerador.GRUPOS.length, 35);
    for (const g of gerador.GRUPOS) assert.ok(G.nos(g).length > 0, g);
    assert.deepStrictEqual(G.nos('NaoExiste'), []);
    for (const g of gerador.GRUPOS) {
        const tags = G.tagsDoGrupo(g);
        assert.strictEqual(new Set(tags).size, tags.length, 'tag repetida em ' + g);
    }
});

test('ICMS10: ordem das tags e conjuntos tudo-ou-nada vêm do XSD', () => {
    assert.deepStrictEqual(G.tagsDoGrupo('ICMS10'), ['orig', 'CST', 'modBC', 'vBC', 'pICMS', 'vICMS', 'vBCFCP', 'pFCP', 'vFCP', 'modBCST', 'pMVAST', 'pRedBCST', 'vBCST', 'pICMSST', 'vICMSST', 'vBCFCPST', 'pFCPST', 'vFCPST', 'vICMSSTDeson', 'motDesICMSST']);
    const c = G.conjuntos('ICMS10');
    assert.deepStrictEqual(Object.values(c).map(x => x.join()).sort(), ['vBCFCP,pFCP,vFCP', 'vBCFCPST,pFCPST,vFCPST', 'vICMSSTDeson,motDesICMSST'].sort());
    assert.strictEqual(no('ICMS10', 'pMVAST').min, 0);
    assert.strictEqual(no('ICMS10', 'modBCST').min, 1);
});

test('ICMS00: FCP é só pFCP+vFCP (sem vBCFCP); pFCP é Opc', () => {
    const c = G.conjuntos('ICMS00');
    assert.deepStrictEqual(Object.values(c), [['pFCP', 'vFCP']]);
    assert.ok(!G.tagsDoGrupo('ICMS00').includes('vBCFCP'));
    assert.strictEqual(no('ICMS00', 'pFCP').opc, true);
    assert.strictEqual(no('ICMS00', 'pICMS').opc, false);
    assert.strictEqual(no('ICMS00', 'pFCP').tipo, 'TDec_0302a04Opc');
    assert.deepStrictEqual(no('ICMS00', 'modBC').enum, ['0', '1', '2', '3']);
    assert.strictEqual(no('ICMS00', 'orig').tipo, 'Torig');
});

test('ICMS90: conjuntos aninhados', () => {
    const c = G.conjuntos('ICMS90');
    // o conjunto externo começa em modBC e traz os internos
    const externo = Object.keys(c).find(id => c[id][0] === 'modBC');
    assert.ok(externo);
    for (const t of ['vICMSOp', 'pDif', 'vICMSDif', 'vBCFCP', 'pFCP', 'pFCPDif', 'vFCPEfet', 'vICMS']) assert.ok(c[externo].includes(t), t);
    assert.ok(!c[externo].includes('modBCST'));
    assert.strictEqual(no('ICMS90', 'vICMSOp').conj.length, 2);
    assert.strictEqual(no('ICMS90', 'vICMSOp').conj[0], externo);
    const interno = no('ICMS90', 'vICMSOp').conj[1];
    assert.deepStrictEqual(c[interno], ['vICMSOp', 'pDif', 'vICMSDif']);
    assert.strictEqual(no('ICMS90', 'vICMS').conj.length, 1);
    assert.strictEqual(no('ICMS90', 'orig').conj.length, 0);
    assert.strictEqual(no('ICMS90', 'vFCPEfet').min, 0);
});

test('grupos sem conjunto e opcionais do XSD', () => {
    assert.strictEqual(no('ICMSSN102', 'orig').min, 0);
    assert.strictEqual(no('ICMSSN900', 'orig').min, 0);
    assert.strictEqual(no('ICMSSN101', 'pCredSN').min, 1);
    assert.deepStrictEqual(G.conjuntos('ICMSSN101'), {});
    assert.deepStrictEqual(G.tagsDoGrupo('ICMSSN102'), ['orig', 'CSOSN']);
    // ICMS60 tem tres conjuntos opcionais; vICMSSubstituto é opcional dentro do primeiro
    assert.deepStrictEqual(Object.values(G.conjuntos('ICMS60')).map(x => x.join()), ['vBCSTRet,pST,vICMSSubstituto,vICMSSTRet', 'vBCFCPSTRet,pFCPSTRet,vFCPSTRet', 'pRedBCEfet,vBCEfet,pICMSEfet,vICMSEfet']);
    assert.strictEqual(no('ICMS60', 'vICMSSubstituto').min, 0);
});

test('ICMSTot: ordem oficial dos totais', () => {
    assert.deepStrictEqual(G.tagsDoGrupo('ICMSTot').slice(0, 7), ['vBC', 'vICMS', 'vICMSDeson', 'vFCPUFDest', 'vICMSUFDest', 'vICMSUFRemet', 'vFCP']);
    assert.strictEqual(G.tagsDoGrupo('ICMSTot').slice(-2).join(), 'vNF,vTotTrib');
    assert.strictEqual(no('ICMSTot', 'vFCPUFDest').min, 0);
    assert.strictEqual(no('ICMSTot', 'vNF').min, 1);
});

test('grupoDoCodigo', () => {
    assert.strictEqual(G.grupoDoCodigo('00', 'cst', ''), 'ICMS00');
    assert.strictEqual(G.grupoDoCodigo('41', 'cst', ''), 'ICMS40');
    assert.strictEqual(G.grupoDoCodigo('41', 'cst', 'st_repasse'), 'ICMSST');
    assert.strictEqual(G.grupoDoCodigo('60', 'cst', 'st_repasse'), 'ICMSST');
    assert.strictEqual(G.grupoDoCodigo('10', 'cst', 'part'), 'ICMSPart');
    assert.strictEqual(G.grupoDoCodigo('20', 'cst', 'part'), 'ICMSPart');
    assert.strictEqual(G.grupoDoCodigo('90', 'cst', 'part'), 'ICMSPart');
    assert.strictEqual(G.grupoDoCodigo('00', 'cst', 'part'), null);
    assert.strictEqual(G.grupoDoCodigo('10', 'cst', 'st_repasse'), null);
    assert.strictEqual(G.grupoDoCodigo('41', 'cst', 'part'), null);
    assert.strictEqual(G.grupoDoCodigo('203', 'csosn', ''), 'ICMSSN202');
    assert.strictEqual(G.grupoDoCodigo('400', 'csosn', ''), 'ICMSSN102');
    assert.strictEqual(G.grupoDoCodigo('102', 'csosn', 'part'), null);
    assert.strictEqual(G.grupoDoCodigo('99', 'cst', ''), null);
    assert.strictEqual(G.grupoDoCodigo('00', 'outra', ''), null);
    assert.strictEqual(G.grupoDoCodigo('00', 'cst', 'xyz'), null);
});

test('subconjuntos de motDesICMS por grupo (do XSD, não digitados)', () => {
    assert.deepStrictEqual(G.opcoes('mot_des_icms', 'ICMS30').map(o => o.v), ['6', '7', '9']);
    assert.deepStrictEqual(G.opcoes('mot_des_icms', 'ICMS20').map(o => o.v), ['3', '9', '10', '11', '12']);
    assert.deepStrictEqual(G.opcoes('mot_des_icms', 'ICMS40').map(o => o.v), ['1', '3', '4', '5', '6', '7', '8', '9', '10', '11', '16', '90']);
    assert.deepStrictEqual(G.opcoes('mot_des_icms', 'ICMSPart').map(o => o.v), ['9', '10', '11']);
    assert.deepStrictEqual(G.opcoes('mot_des_icms', 'ICMS00'), []);
    assert.deepStrictEqual(G.opcoes('mot_des_icms_st').map(o => o.v), ['3', '9', '12']);
    assert.deepStrictEqual(G.opcoes('p_icms_inter').map(o => o.v), ['4.00', '7.00', '12.00']);
    assert.deepStrictEqual(G.opcoes('ind_deduz_des').map(o => o.v), ['0', '1']);
    assert.deepStrictEqual(G.opcoes('mod_bc').map(o => o.v), ['0', '1', '2', '3']);
    assert.deepStrictEqual(G.opcoes('mod_bc_st').map(o => o.v), ['0', '1', '2', '3', '4', '5', '6']);
    assert.strictEqual(G.opcoes('origem').length, 9);
    assert.strictEqual(G.opcoes('uf').length, 27);
    assert.deepStrictEqual(G.opcoes('uf', 'ICMSPart').slice(-1).map(o => o.v), ['EX']);   // UFST do XSD aceita EX
    assert.deepStrictEqual(G.opcoes('inexistente'), []);
});

test('descrições das opções vêm da tabela oficial pelo código', () => {
    const o = G.opcoes('mot_des_icms', 'ICMS30').find(x => x.v === '7');
    assert.strictEqual(o.l, '7 — SUFRAMA');
    assert.match(G.opcoes('ind_deduz_des').find(x => x.v === '1').l, /^1 — .*deduz do valor do item/);
    assert.match(G.opcoes('mod_bc_st').find(x => x.v === '4').l, /^4 — /);
});

test('camposDoBloco: ICMS10 pede modBCST; p_mva_st só com mod_bc_st=4; v_pauta só com mod_bc 1 ou 2', () => {
    // estrutura inteira, sem bloco
    const todos = G.camposDoBloco('ICMS10');
    assert.ok(todos.find(c => c.campo === 'mod_bc_st' && c.obrigatorio));
    assert.ok(todos.find(c => c.campo === 'p_icms_st' && c.obrigatorio));
    assert.ok(!todos.find(c => c.campo === 'p_mva_st' && c.obrigatorio));
    // com bloco, dependeDe é resolvido
    assert.ok(!campos('ICMS10', { cod: '10' }).includes('p_mva_st'));
    assert.ok(!campos('ICMS10', { cod: '10', mod_bc_st: '5' }).includes('p_mva_st'));
    const mva = G.camposDoBloco('ICMS10', { cod: '10', mod_bc_st: '4' }).find(c => c.campo === 'p_mva_st');
    assert.ok(mva && mva.obrigatorio === true && mva.conj === null);
    assert.ok(!campos('ICMS10', { cod: '10', mod_bc_st: '4' }).includes('v_pauta_st'));
    assert.ok(campos('ICMS10', { cod: '10', mod_bc_st: '5' }).includes('v_pauta_st'));
    assert.ok(!campos('ICMS10', { mod_bc: '3' }).includes('v_pauta'));
    assert.ok(campos('ICMS10', { mod_bc: '1' }).includes('v_pauta'));
    assert.ok(campos('ICMS10', { mod_bc: '2' }).includes('v_pauta'));
    assert.ok(campos('ICMS10', { mod_bc: '0' }).includes('p_mva'));
    assert.ok(!campos('ICMS10', { mod_bc: '1' }).includes('p_mva'));
    // campos de conjunto: conj e min vêm do XSD
    const fcp = G.camposDoBloco('ICMS10', {}).find(c => c.campo === 'p_fcp');
    assert.strictEqual(fcp.conj, 'c1');
    assert.strictEqual(fcp.obrigatorio, false);
    assert.strictEqual(fcp.tag, 'pFCP');
});

test('camposDoBloco: regras fixadas pelo plano', () => {
    // p_icms_proprio_st: grupo tem vICMSST e não tem pICMS
    for (const g of ['ICMS30', 'ICMSSN201', 'ICMSSN202']) assert.ok(campos(g, {}).includes('p_icms_proprio_st'), g);
    for (const g of ['ICMS10', 'ICMS70', 'ICMS90', 'ICMSPart', 'ICMSSN900', 'ICMS00']) assert.ok(!campos(g, {}).includes('p_icms_proprio_st'), g);
    assert.strictEqual(G.camposDoBloco('ICMS30', {}).find(c => c.campo === 'p_icms_proprio_st').obrigatorio, true);
    // desoneração
    for (const f of ['p_des', 'base_des', 'formula_des', 'mot_des', 'ind_deduz_des']) assert.ok(campos('ICMS40', { cod: '40' }).includes(f), f);
    assert.ok(!campos('ICMS00', {}).includes('p_des'));
    assert.ok(campos('ICMS10', {}).includes('p_des_st'));
    assert.ok(!campos('ICMS20', {}).includes('p_des_st'));
    const des = G.camposDoBloco('ICMS40', { cod: '40' });
    assert.strictEqual(des.find(c => c.campo === 'p_des').conj, 'c1');
    assert.strictEqual(des.find(c => c.campo === 'p_des').min, 1);
    assert.strictEqual(des.find(c => c.campo === 'ind_deduz_des').min, 0);
    assert.strictEqual(des.find(c => c.campo === 'p_des').obrigatorio, false);
    // pDif: p_dif_mono só no ICMS53, p_dif nos outros
    assert.ok(campos('ICMS53', {}).includes('p_dif_mono') && !campos('ICMS53', {}).includes('p_dif'));
    assert.ok(campos('ICMS51', {}).includes('p_dif') && !campos('ICMS51', {}).includes('p_dif_mono'));
    assert.strictEqual(G.CAMPOS_BLOCO.find(c => c.campo === 'p_dif_mono').tag, 'pDif');
    // ST retida e monofásico pelas tags
    assert.ok(campos('ICMS60', { cod: '60' }).includes('v_icms_st_ret_un'));
    assert.ok(campos('ICMSSN500', {}).includes('p_icms_efet'));
    assert.ok(campos('ICMS15', {}).includes('ad_rem_reten') && !campos('ICMS15', {}).includes('ad_rem_ret'));
    assert.ok(campos('ICMS61', {}).includes('ad_rem_ret'));
    assert.ok(campos('ICMS02', {}).includes('ad_rem') && !campos('ICMS02', {}).includes('mod_bc'));
    // grupo especial: só em ICMSPart/ICMSST e nos CST que têm grupo alternativo
    assert.ok(campos('ICMSPart', {}).includes('p_bc_op') && campos('ICMSPart', {}).includes('uf_st'));
    assert.ok(campos('ICMSST', {}).includes('v_bc_st_dest_un') && campos('ICMSST', {}).includes('v_icms_st_dest_un'));
    assert.ok(!campos('ICMS10', {}).includes('p_bc_op'));
    assert.ok(campos('ICMS10', { cod: '10' }).includes('grupo_especial'));
    assert.ok(!campos('ICMS00', { cod: '00' }).includes('grupo_especial'));
    assert.ok(campos('ICMS40', { cod: '41' }).includes('grupo_especial'));
    assert.ok(!campos('ICMS40', { cod: '40' }).includes('grupo_especial'));
    // DIFAL e ipi_na_base ficam fora
    for (const f of ['p_icms_uf_dest', 'p_fcp_uf_dest', 'p_icms_inter', 'difal_base', 'ipi_na_base', 'cod']) assert.ok(!G.CAMPOS_BLOCO.some(c => c.campo === f), f);
    // obrigatório: tag min 1 fora de conjunto
    const sn = G.camposDoBloco('ICMSSN101', {});
    assert.strictEqual(sn.find(c => c.campo === 'p_cred_sn').obrigatorio, true);
    assert.strictEqual(G.camposDoBloco('ICMSST', {}).find(c => c.campo === 'v_bc_st_ret_un').obrigatorio, true);
    assert.strictEqual(G.camposDoBloco('ICMS60', {}).find(c => c.campo === 'v_bc_st_ret_un').obrigatorio, false);
    assert.deepStrictEqual(G.camposDoBloco('ICMSSN102', {}), []);
    assert.deepStrictEqual(G.camposDoBloco('NaoExiste', {}), []);
});

test('CAMPOS_BLOCO: tipos, enums e tags existem no mapa', () => {
    const tiposOk = ['pct', 'money', 'texto', 'enum', 'bool', 'uf'];
    const todasTags = new Set();
    for (const g of gerador.GRUPOS) for (const t of G.tagsDoGrupo(g)) todasTags.add(t);
    const nomes = new Set();
    for (const c of G.CAMPOS_BLOCO) {
        assert.ok(!nomes.has(c.campo), 'campo repetido ' + c.campo);
        nomes.add(c.campo);
        assert.ok(tiposOk.includes(c.tipo), c.campo);
        assert.ok(c.rotulo && c.secao, c.campo);
        for (const t of c.tags) assert.ok(todasTags.has(t), c.campo + ' → ' + t);
        if (c.tipo === 'enum' || c.tipo === 'uf') assert.ok(c.enum, c.campo);
        if (c.enum) assert.ok(G.opcoes(c.enum, c.tipo === 'uf' ? 'ICMSPart' : 'ICMS40').length >= 2 || c.enum === 'grupo_especial', c.campo);
        if (c.dependeDe) assert.ok(G.CAMPOS_BLOCO.some(x => x.campo === c.dependeDe.campo), c.campo);
    }
});

test('PISOutr: dois ramos de escolha (vBC+pPIS | qBCProd+vAliqProd); IPITrib idem (vBC+pIPI | qUnid+vUnid)', () => {
    const ramos = (g) => {
        const r = {};
        for (const n of G.nos(g)) if (n.escolha) (r[n.escolha.ramo] = r[n.escolha.ramo] || []).push(n.tag);
        return r;
    };
    assert.deepStrictEqual(G.tagsDoGrupo('PISOutr'), ['CST', 'vBC', 'pPIS', 'qBCProd', 'vAliqProd', 'vPIS']);
    assert.deepStrictEqual(ramos('PISOutr'), { 1: ['vBC', 'pPIS'], 2: ['qBCProd', 'vAliqProd'] });
    assert.deepStrictEqual(ramos('COFINSOutr'), { 1: ['vBC', 'pCOFINS'], 2: ['qBCProd', 'vAliqProd'] });
    assert.deepStrictEqual(ramos('IPITrib'), { 1: ['vBC', 'pIPI'], 2: ['qUnid', 'vUnid'] });
    assert.deepStrictEqual(ramos('PISST'), { 1: ['vBC', 'pPIS'], 2: ['qBCProd', 'vAliqProd'] });
    assert.strictEqual(no('PISOutr', 'vBC').escolha.id, no('PISOutr', 'qBCProd').escolha.id);
    assert.strictEqual(no('PISOutr', 'vPIS').escolha, undefined);
    assert.deepStrictEqual(G.tagsDoGrupo('IPITrib'), ['CST', 'vBC', 'pIPI', 'qUnid', 'vUnid', 'vIPI']);
    assert.deepStrictEqual(G.tagsDoGrupo('IPINT'), ['CST']);
    assert.deepStrictEqual(G.tagsDoGrupo('PISST'), ['vBC', 'pPIS', 'qBCProd', 'vAliqProd', 'vPIS', 'indSomaPISST']);
    assert.strictEqual(no('PISST', 'vBC').opc, true);    // TDec_1302Opc: zero não aceito
    assert.strictEqual(no('PISOutr', 'vBC').opc, false);
    assert.deepStrictEqual(no('PISOutr', 'CST').enum.slice(0, 3), ['49', '50', '51']);
    assert.deepStrictEqual(G.tagsDoGrupo('ICMSUFDest'), ['vBCUFDest', 'vBCFCPUFDest', 'pFCPUFDest', 'pICMSUFDest', 'pICMSInter', 'pICMSInterPart', 'vFCPUFDest', 'vICMSUFDest', 'vICMSUFRemet']);
    assert.deepStrictEqual(no('ICMSUFDest', 'pICMSInter').enum, ['4.00', '7.00', '12.00']);
});

test('arquivo gerado está em dia com o XSD do repositório', () => {
    const atual = gerador.conteudo();
    assert.deepStrictEqual(XSD.grupos, atual.grupos);
    assert.deepStrictEqual(XSD.enums, atual.enums);
    assert.deepStrictEqual(XSD.arvores, atual.arvores);
    assert.deepStrictEqual(XSD.descricoes, atual.descricoes);
    assert.strictEqual(XSD.meta.fonte, atual.fonte);
    assert.match(XSD.meta.gerado_em, /^\d{4}-\d{2}-\d{2}$/);
    // todas as enumerações pedidas existem
    for (const k of ['motDesICMS', 'motDesICMSST', 'indDeduzDeson', 'pICMSInter', 'indSomaPISST', 'indEscala', 'motRedAdRem']) assert.ok(XSD.enums[k], k);
});

test('gerador: saída determinística e sem escrita parcial', () => {
    const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grupos-'));
    const destino = path.join(dir, 'g.js');
    gerador.gerar({ destino });
    const a = fs.readFileSync(destino, 'utf8');
    gerador.gerar({ destino });
    assert.strictEqual(fs.readFileSync(destino, 'utf8'), a);
    assert.ok(a.startsWith('// GERADO por tools/tabelas-fiscais/gerar-grupos.js — nao editar a mao'));
    assert.ok(a.includes('\r\n') && !/[^\r]\n/.test(a));
    // o arquivo do repositório é idêntico (exceto a data de geração)
    const repo = fs.readFileSync(path.join(__dirname, '..', 'js', 'nfe-grupos-xsd.js'), 'utf8');
    const semData = s => s.replace(/"gerado_em":"[^"]*"/, '');
    assert.strictEqual(semData(a), semData(repo));
    fs.rmSync(dir, { recursive: true, force: true });
});

test('XSD sem um grupo da lista falha sem escrever', () => {
    const fs = require('node:fs'), path = require('node:path');
    const ler = n => fs.readFileSync(path.join(__dirname, '..', 'servidor', 'schemas', 'nfe', n), 'utf8');
    const quebrado = ler('leiauteNFe_v4.00.xsd').replace('<xs:element name="ICMSSN500">', '<xs:element name="ICMSSN501">');
    assert.throws(() => gerador.extrair([quebrado, ler('tiposBasico_v4.00.xsd')]), /ICMSSN500/);
});

test('formatar', () => {
    assert.strictEqual(G.formatar('TDec_1302', 1800), '18.00');
    assert.strictEqual(G.formatar('TDec_1302', 0), '0.00');
    assert.strictEqual(G.formatar('TDec_1302', 5), '0.05');
    assert.strictEqual(G.formatar('TDec_1302Opc', 100001), '1000.01');
    assert.strictEqual(G.formatar('TDec_0302a04Opc', 2), '2.0000');
    assert.strictEqual(G.formatar('TDec_0302a04', 18), '18.0000');
    assert.strictEqual(G.formatar('TDec_0302a04Max100', 12.5), '12.5000');
    assert.strictEqual(G.formatar('TDec_0302Max100', 5), '5.00');
    assert.strictEqual(G.formatar('TDec_1104', 3), '3.0000');
    assert.strictEqual(G.formatar('TDec_1104v', 1.5), '1.5000');
    assert.strictEqual(G.formatar('TDec_1204v', 2), '2.0000');
    assert.strictEqual(G.formatar('string', '12.00'), '12.00');
    assert.strictEqual(G.formatar('Torig', 0), '0');
});

test('formula_des_st: campo do ST (vICMSSTDeson), so nos grupos com desoneracao do ST', () => {
    assert.ok(campos('ICMS10', {}).includes('formula_des_st'));
    assert.ok(!campos('ICMS20', {}).includes('formula_des_st'));
    assert.deepStrictEqual(G.opcoes('formula_des_st').map(o => o.v), ['fora', 'dentro']);
    const f = G.camposDoBloco('ICMS10', {}).find(c => c.campo === 'formula_des_st');
    assert.strictEqual(f.tag, 'vICMSSTDeson');
    assert.strictEqual(f.conj, G.camposDoBloco('ICMS10', {}).find(c => c.campo === 'p_des_st').conj);
});

test('usaProprio / usaST / usaMono: mesmos predicados da validacao e do calculo', () => {
    assert.strictEqual(G.usaProprio('ICMS00', {}), true);          // modBC obrigatorio fora de conjunto
    assert.strictEqual(G.usaProprio('ICMS51', {}), false);
    assert.strictEqual(G.usaProprio('ICMS51', { p_fcp: '2' }), true);
    assert.strictEqual(G.usaProprio('ICMS40', { p_icms: '18' }), false);   // grupo sem modBC/pICMS
    assert.strictEqual(G.usaST('ICMS10', {}), true);
    assert.strictEqual(G.usaST('ICMS90', {}), false);
    assert.strictEqual(G.usaST('ICMS90', { p_fcp_st: '2' }), true);
    assert.strictEqual(G.usaMono('ICMS53', {}), false);
    assert.strictEqual(G.usaMono('ICMS53', { p_dif_mono: '10' }), true);
    assert.strictEqual(G.usaMono('ICMS02', {}), true);
});

// ---------- arvores do IBS/CBS (parte 2b) ----------
const tagsDe = n => n.filhos.map(x => x.tag);
const achar = (n, tag) => { if (n.tag === tag) return n; for (const f of n.filhos || []) { const r = achar(f, tag); if (r) return r; } return null; };

test('arvore IBSCBS: CST, cClassTrib, indDoacao e a escolha com gIBSCBS', () => {
    const a = G.arvore('IBSCBS');
    assert.deepStrictEqual(tagsDe(a).slice(0, 3), ['CST', 'cClassTrib', 'indDoacao']);
    const g = achar(a, 'gIBSCBS');
    assert.ok(g.escolha); assert.strictEqual(g.min, 0);
    assert.ok(achar(a, 'gCredPresOper').escolha);
    for (const tag of gerador.EXCLUIR_RTC) assert.strictEqual(achar(a, tag), null, tag);
    for (const tag of gerador.EXCLUIR_RTC) assert.strictEqual(achar(G.arvore('IBSCBSTot'), tag), null, tag);
});

test('arvore IBSCBS: gIBSCBS completo', () => {
    const g = achar(G.arvore('IBSCBS'), 'gIBSCBS');
    assert.deepStrictEqual(tagsDe(g), ['vBC', 'gRedBC', 'gIBSUF', 'gIBSMun', 'vIBS', 'gCBS', 'gTribRegular']);
    const uf = achar(g, 'gIBSUF');
    assert.deepStrictEqual(tagsDe(uf), ['pIBSUF', 'gDif', 'gDevTrib', 'gRed', 'vIBSUF']);
    assert.deepStrictEqual(tagsDe(achar(uf, 'gDif')), ['pDif', 'vDif']);
    assert.deepStrictEqual(tagsDe(achar(uf, 'gRed')), ['pRedAliq', 'pAliqEfet']);
    assert.match(achar(uf, 'pIBSUF').tipo, /^TDec_0302_04RTC/);
    assert.match(achar(uf, 'vIBSUF').tipo, /^TDec1302RTC/);
    assert.deepStrictEqual(tagsDe(achar(g, 'gCBS')), ['pCBS', 'indTransicao408', 'gDif', 'gDevTrib', 'gRed', 'gALCZFMCBS', 'vCBS']);
    // escolha obrigatoria do credito presumido: vCredPres | vCredPresCondSus
    const cp = achar(achar(G.arvore('IBSCBS'), 'gIBSCredPres'), 'vCredPres');
    assert.strictEqual(cp.escolha.obrig, true);
});

test('arvore IBSCBSTot: vBCIBSCBS, gIBS, gCBS', () => {
    const a = G.arvore('IBSCBSTot');
    assert.deepStrictEqual(tagsDe(a), ['vBCIBSCBS', 'gIBS', 'gCBS', 'gEstornoCred', 'gTribSN']);
    assert.deepStrictEqual(tagsDe(achar(a, 'gIBS')), ['gIBSUF', 'gIBSMun', 'vIBS', 'vCredPres', 'vCredPresCondSus']);
});

test('arvore IBSCBS: gTribSN na posição do XSD', () => {
    const a = G.arvore('IBSCBS');
    const tags = tagsDe(a);
    const i = tags.indexOf('gTribSN');
    assert.ok(i > 0);
    const ult = Math.max(tags.indexOf('gIBSCBS'), tags.indexOf('gTransfCred'), tags.indexOf('gAjusteCompet'));
    assert.strictEqual(i, ult + 1);
    assert.strictEqual(tags[i + 1], 'gEstornoCred');
    const sn = a.filhos[i];
    assert.strictEqual(sn.min, 0);
    const ibs = achar(sn, 'gIBSSN'), cbs = achar(sn, 'gCBSSN');
    assert.strictEqual(ibs.min, 0);
    assert.deepStrictEqual(tagsDe(ibs), ['pIBSSN', 'vIBSSN']);
    assert.strictEqual(cbs.min, 1);
    assert.deepStrictEqual(tagsDe(cbs), ['pCBSSN', 'vCBSSN']);
});

test('arvore IBSCBSTot: gTribSN é o último filho', () => {
    const a = G.arvore('IBSCBSTot');
    const sn = a.filhos[a.filhos.length - 1];
    assert.strictEqual(sn.tag, 'gTribSN');
    assert.strictEqual(sn.min, 0);
    assert.deepStrictEqual(tagsDe(sn), ['vIBSSN', 'vCBSSN']);
});

test('formatar RTC', () => {
    assert.strictEqual(G.formatar('TDec_0302_04RTC', 0.9), '0.9000');
    assert.strictEqual(G.formatar('TDec1302RTC', 1250), '12.50');
    assert.strictEqual(G.formatar('TDec1302RTC', 0), '0.00');
});

test('arvore de nome desconhecido lança', () => {
    assert.throws(() => G.arvore('XYZ'), /XYZ/);
});

test('arvores: gerador lanca se um excluido for obrigatorio no XSD', () => {
    const fs = require('node:fs'), path = require('node:path');
    const ler = n => fs.readFileSync(path.join(__dirname, '..', 'servidor', 'schemas', 'nfe', n), 'utf8');
    const tipos = ler('DFeTiposBasicos_v1.00.xsd');
    // torna gTribCompraGov (excluido) obrigatorio
    const q2 = tipos.replaceAll('<xs:element name="gTribCompraGov" type="TTribCompraGov" minOccurs="0">', '<xs:element name="gTribCompraGov" type="TTribCompraGov">');
    assert.notStrictEqual(q2, tipos);
    assert.throws(() => gerador.extrair([ler('leiauteNFe_v4.00.xsd'), ler('tiposBasico_v4.00.xsd'), q2]), /gTribCompraGov/);
});

test('arvore IBSCBS: grupos de crédito e estorno', () => {
    const a = G.arvore('IBSCBS');
    assert.deepStrictEqual(achar(a, 'gTransfCred').escolha, { id: 'e1', ramo: 3 });
    assert.deepStrictEqual(achar(a, 'gAjusteCompet').escolha, { id: 'e1', ramo: 4 });
    assert.deepStrictEqual(achar(a, 'gCredPresIBSZFM').escolha, { id: 'e2', ramo: 2 });
    const e = achar(a, 'gEstornoCred');
    assert.strictEqual(e.escolha, undefined);
    assert.strictEqual(e.min, 0);
    assert.deepStrictEqual(tagsDe(e), ['vIBSEstCred', 'vCBSEstCred', 'dPerda']);
    assert.strictEqual(achar(e, 'dPerda').min, 0);
    assert.deepStrictEqual(achar(a, 'tpCredPresIBSZFM').enum, ['0', '1', '2', '3', '4']);
});

test('EXCLUIR_RTC: a 3c4 tira o gTribSN (3c2a/3c2b: gRedBC, gDevTrib, indTransicao408, gALCZFMCBS)', () => {
    assert.deepStrictEqual(gerador.EXCLUIR_RTC.slice().sort(), ['gIBSCBSMono', 'gTribCompraGov', 'gMono'].sort());
});

test('descricoes: tpCredPresIBSZFM', () => {
    assert.deepStrictEqual(XSD.descricoes.tpCredPresIBSZFM, { '0': 'Sem crédito presumido', '1': 'Bens de consumo final (55%)', '2': 'Bens de capital (75%)', '3': 'Bens intermediários (90,25%)', '4': 'Bens de informática e outros definidos em legislação (100%)' });
});

test('enums: tpRegimeIBSCBS', () => {
    assert.deepStrictEqual(XSD.enums.tpRegimeIBSCBS, ['1', '2', '3', '4']);
});

test('descricoes: tpRegimeIBSCBS', () => {
    const d = XSD.descricoes.tpRegimeIBSCBS;
    assert.deepStrictEqual(Object.keys(d).sort(), ['1', '2', '3', '4']);
    assert.ok(d['1'].startsWith('Contribuinte do Simples Nacional (CRT=1 ou 2)'));
    assert.ok(d['4'].endsWith('com regime regular do IBS e da CBS'));
});

test('EXCLUIR_RTC: a 3c4 tira o gTribSN (lista vigente)', () => {
    assert.deepStrictEqual(gerador.EXCLUIR_RTC.slice().sort(), ['gIBSCBSMono', 'gTribCompraGov', 'gMono'].sort());
});
test('enums: 3c2b', () => {
    assert.deepStrictEqual(XSD.enums.tpALCZFMCBS, ['1', '2']);
    assert.deepStrictEqual(XSD.enums.indBemMovelUsado, ['1', '2', '3']);
    assert.deepStrictEqual(XSD.enums.indTransicao408, ['1']);
});

test('descricoes: indBemMovelUsado', () => {
    const d = XSD.descricoes.indBemMovelUsado;
    assert.deepStrictEqual(Object.keys(d).sort(), ['1', '2', '3']);
    assert.ok(d['1'].startsWith('Aquisição ou revenda de Bem Móvel Usado'));
    assert.ok(d['2'].startsWith('Venda de Bens de Capital Usados'));
    assert.ok(d['3'].startsWith('Revenda de Bens de Capital'));
    for (const k of Object.keys(d)) assert.ok(!d[k].includes('\n'), k);
});

test('arvore IBSCBS: posição dos grupos novos', () => {
    const a = G.arvore('IBSCBS');
    const g = achar(a, 'gIBSCBS');
    assert.deepStrictEqual(tagsDe(g).slice(0, 6), ['vBC', 'gRedBC', 'gIBSUF', 'gIBSMun', 'vIBS', 'gCBS']);
    assert.deepStrictEqual(tagsDe(achar(g, 'gIBSUF')), ['pIBSUF', 'gDif', 'gDevTrib', 'gRed', 'vIBSUF']);
    assert.deepStrictEqual(tagsDe(achar(g, 'gIBSMun')).slice(0, 3), ['pIBSMun', 'gDif', 'gDevTrib']);
    assert.deepStrictEqual(tagsDe(achar(g, 'gCBS')), ['pCBS', 'indTransicao408', 'gDif', 'gDevTrib', 'gRed', 'gALCZFMCBS', 'vCBS']);
    const dev = achar(g, 'gDevTrib');
    assert.strictEqual(achar(dev, 'pDevTrib').min, 0);
    assert.strictEqual(achar(dev, 'vDevTrib').min, 1);
    const al = achar(g, 'gALCZFMCBS');
    assert.deepStrictEqual(tagsDe(al), ['tpALCZFMCBS', 'nProcSuframa', 'pAliqEfetRegCBS', 'vTribRegCBS']);
    assert.strictEqual(achar(al, 'tpALCZFMCBS').min, 1);
    assert.deepStrictEqual(achar(al, 'tpALCZFMCBS').enum, ['1', '2']);
    assert.strictEqual(achar(al, 'nProcSuframa').min, 0);
    assert.strictEqual(achar(al, 'pAliqEfetRegCBS').min, 1);
    assert.strictEqual(achar(al, 'vTribRegCBS').min, 1);
    const rb = achar(g, 'gRedBC');
    assert.deepStrictEqual(tagsDe(rb), ['vRedBCIBS', 'vRedBCCBS']);
    for (const f of rb.filhos) assert.strictEqual(f.min, 0, f.tag);
    assert.strictEqual(achar(a, 'gTribCompraGov'), null);
});
