'use strict';
const test = require('node:test');
const assert = require('node:assert');
const F = require('../js/fiscal-empresa-core.js');

const CNPJ_OK = '11222333000181';
const dadosOk = (extra) => Object.assign({
    cnpj: CNPJ_OK, razao_social: 'EMPRESA TESTE LTDA', nome_fantasia: 'TESTE', cep: '88010000', logradouro: 'RUA A', numero: '10',
    complemento: '', bairro: 'CENTRO', municipio: 'FLORIANOPOLIS', uf: 'SC', municipio_ibge: '4205407',
    inscricao_estadual: 'ISENTO', inscricao_municipal: '123', regime: 'simples'
}, extra);

test('regimes: lista e mapeamentos', () => {
    assert.deepStrictEqual(F.REGIMES.map(r => r.v), ['mei', 'simples', 'simples_excesso', 'normal']);
    assert.strictEqual(F.REGIMES[1].l, 'Simples Nacional (ME/EPP)');
    assert.strictEqual(F.opSimplesDoRegime('mei'), '2');
    assert.strictEqual(F.opSimplesDoRegime('simples'), '3');
    assert.strictEqual(F.opSimplesDoRegime('simples_excesso'), '3');
    assert.strictEqual(F.opSimplesDoRegime('normal'), '1');
    assert.strictEqual(F.opSimplesDoRegime(''), '');
    assert.strictEqual(F.regimeDoOpSimples('1'), 'normal');
    assert.strictEqual(F.regimeDoOpSimples('2'), 'mei');
    assert.strictEqual(F.regimeDoOpSimples('3'), 'simples');
    assert.strictEqual(F.regimeDoOpSimples(''), '');
    assert.strictEqual(F.crtDoRegime('simples'), 1);
    assert.strictEqual(F.crtDoRegime('simples_excesso'), 2);
    assert.strictEqual(F.crtDoRegime('normal'), 3);
    assert.strictEqual(F.crtDoRegime('mei'), 4);
    assert.strictEqual(F.crtDoRegime('x'), null);
    const tab = n => require('../js/tabelas-fiscais/' + n + '.js').itens;
    assert.deepStrictEqual(F.FINALIDADES, tab('fin_nfe').map(i => ({ v: i.codigo, l: i.codigo + ' — ' + i.descricao })));
});

test('dadosFiscais: herda do fiscal quando o topo esta vazio', () => {
    const d = F.dadosFiscais({ cnpj: '11.222.333/0001-81', razao_social: 'X', fiscal: { cep: '88010000', municipio_ibge: '4205407', municipio_nome: 'Florianopolis', uf: 'SC', inscricao_municipal: '55', op_simples: '3' } });
    assert.strictEqual(d.cep, '88010000');
    assert.strictEqual(d.municipio_ibge, '4205407');
    assert.strictEqual(d.municipio, 'Florianopolis');
    assert.strictEqual(d.uf, 'SC');
    assert.strictEqual(d.inscricao_municipal, '55');
    assert.strictEqual(d.regime, 'simples');
    assert.strictEqual(d.razao_social, 'X');
});

test('dadosFiscais: topo vence fiscal; municipio vem de cidade', () => {
    const d = F.dadosFiscais({ cidade: 'Joinville', uf: 'SC', cep: '89200000', regime: 'normal', fiscal: { cep: '1', municipio_nome: 'Outra', uf: 'PR', op_simples: '3' } });
    assert.strictEqual(d.cep, '89200000');
    assert.strictEqual(d.municipio, 'Joinville');
    assert.strictEqual(d.uf, 'SC');
    assert.strictEqual(d.regime, 'normal');
    assert.deepStrictEqual(Object.keys(F.dadosFiscais(null)).length, 14);
});

test('normalizarDados', () => {
    const n = F.normalizarDados({ cnpj: '11.222.333/0001-81', razao_social: ' empresa ltda ', cep: '88010-000', logradouro: 'rua ação', bairro: 'centro', municipio: 'são josé', uf: 'sc', municipio_ibge: '42.05407', inscricao_estadual: ' isento ', inscricao_municipal: ' 12 ', regime: 'simples', numero: ' 5 ' });
    assert.strictEqual(n.cnpj, CNPJ_OK);
    assert.strictEqual(n.razao_social, 'EMPRESA LTDA');
    assert.strictEqual(n.cep, '88010000');
    assert.strictEqual(n.logradouro, 'RUA AÇÃO');
    assert.strictEqual(n.municipio, 'SÃO JOSÉ');
    assert.strictEqual(n.uf, 'SC');
    assert.strictEqual(n.municipio_ibge, '4205407');
    assert.strictEqual(n.inscricao_estadual, 'ISENTO');
    assert.strictEqual(n.inscricao_municipal, '12');
    assert.strictEqual(n.numero, '5');
    assert.strictEqual(F.normalizarDados({ inscricao_estadual: '12.345-6' }).inscricao_estadual, '123456');
});

test('validarDados: ok e pendencias', () => {
    assert.deepStrictEqual(F.validarDados(dadosOk()), []);
    assert.ok(F.validarDados(dadosOk({ cnpj: '11222333000180' })).some(m => /CNPJ/.test(m)));
    assert.ok(F.validarDados(dadosOk({ cnpj: '11111111111111' })).some(m => /CNPJ/.test(m)));
    assert.ok(F.validarDados(dadosOk({ cnpj: '123' })).some(m => /CNPJ/.test(m)));
    assert.ok(F.validarDados(dadosOk({ municipio_ibge: '3550308' })).some(m => /IBGE/.test(m)));
    assert.ok(F.validarDados(dadosOk({ inscricao_estadual: '' })).some(m => /ISENTO/.test(m)));
    assert.ok(F.validarDados(dadosOk({ razao_social: '' })).some(m => /[Rr]azão/.test(m)));
    assert.ok(F.validarDados(dadosOk({ cep: '123' })).some(m => /CEP/.test(m)));
    assert.ok(F.validarDados(dadosOk({ uf: 'XX' })).some(m => /UF/.test(m)));
    assert.ok(F.validarDados(dadosOk({ regime: '' })).some(m => /[Rr]egime/.test(m)));
    assert.ok(F.validarDados(dadosOk({ logradouro: '', numero: '', bairro: '', municipio: '' })).length >= 4);
});

test('aplicarNaEmpresa: preserva o resto e deriva o fiscal', () => {
    const emp = { logo_base64: 'LOGO', feriados_municipais: ['x'], telefone: '1', fiscal: { servico: { c_trib_nac: '1.01' }, dps: { serie: '1', proximo_numero: 7 } } };
    const r = F.aplicarNaEmpresa(emp, dadosOk({ regime: 'simples_excesso', complemento: 'SALA 2' }));
    assert.strictEqual(r.logo_base64, 'LOGO');
    assert.deepStrictEqual(r.feriados_municipais, ['x']);
    assert.strictEqual(r.telefone, '1');
    assert.strictEqual(r.cidade, 'FLORIANOPOLIS');
    assert.strictEqual(r.cnpj, CNPJ_OK);
    assert.strictEqual(r.fiscal.op_simples, '3');
    assert.strictEqual(r.fiscal.cep, '88010000');
    assert.strictEqual(r.fiscal.municipio_nome, 'FLORIANOPOLIS');
    assert.strictEqual(r.fiscal.inscricao_municipal, '123');
    assert.deepStrictEqual(r.fiscal.servico, { c_trib_nac: '1.01' });
    assert.deepStrictEqual(r.fiscal.dps, { serie: '1', proximo_numero: 7 });
    assert.strictEqual(emp.cidade, undefined); // nao muta
    assert.strictEqual(r.endereco, 'RUA A, 10 - SALA 2 - CENTRO, FLORIANOPOLIS - SC, CEP 88010-000');
    assert.strictEqual(F.dadosFiscais(r).regime, 'simples_excesso'); // topo preserva o excesso; fiscal fica '3'
});

test('aplicarNaEmpresa: endereco so quando vazio; fiscal criado se ha dados', () => {
    const r = F.aplicarNaEmpresa({ endereco: 'Meu endereco' }, dadosOk());
    assert.strictEqual(r.endereco, 'Meu endereco');
    assert.ok(r.fiscal && r.fiscal.cep === '88010000');
    assert.strictEqual(F.aplicarNaEmpresa({}, dadosOk()).endereco, 'RUA A, 10 - CENTRO, FLORIANOPOLIS - SC, CEP 88010-000');
});

test('normalizarNfe / validarNfe', () => {
    assert.deepStrictEqual(F.normalizarNfe({}), { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: '', emite: false, trib: { ind_pres: '', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '', tp_regime_ibscbs: '', isuf_emit: '', id_adicional: '', informar_vitem: '' } });
    assert.strictEqual(F.normalizarNfe({ emite: true }).emite, true);
    assert.strictEqual(F.normalizarNfe({ emite: 'true' }).emite, false);
    assert.deepStrictEqual(F.validarNfe(F.normalizarNfe({ natureza_operacao: 'Venda' })), []);
    assert.ok(F.validarNfe(F.normalizarNfe({ serie: '1000' })).length >= 1);
    assert.ok(F.validarNfe(F.normalizarNfe({ serie: 'abc' })).length >= 1);
    assert.ok(F.validarNfe(F.normalizarNfe({ proximo_numero: 0 })).length >= 1);
    assert.ok(F.validarNfe(F.normalizarNfe({ natureza_operacao: 'a'.repeat(61) })).length >= 1);
    assert.deepStrictEqual(F.validarNfe(F.normalizarNfe({ serie: '0', proximo_numero: '999999999', natureza_operacao: 'a'.repeat(60), ambiente: 'producao', finalidade: '1' })), []);
    assert.strictEqual(F.normalizarNfe({ ambiente: 'x', finalidade: '9' }).ambiente, 'homologacao');
});

test('trib: normaliza sem valores sugeridos e validarNfe(n, regime) exige indPres e, no Regime Normal, as aliquotas do IBS/CBS', () => {
    assert.deepStrictEqual(F.normalizarNfe({ trib: { ind_pres: ' 1 ', p_cbs: '0,9', x: 'y' } }).trib, { ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '', p_ibs_mun: '', tp_regime_ibscbs: '', isuf_emit: '', id_adicional: '', informar_vitem: '' });
    assert.deepStrictEqual(F.normalizarNfe({ trib: 'x' }).trib, { ind_pres: '', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '', tp_regime_ibscbs: '', isuf_emit: '', id_adicional: '', informar_vitem: '' });
    // sem regime: so os dados da emissao (compatibilidade)
    assert.deepStrictEqual(F.validarNfe(F.normalizarNfe({ natureza_operacao: 'Venda' })), []);
    // com regime: indPres obrigatorio
    assert.ok(F.validarNfe(F.normalizarNfe({}), 'simples').some(m => /indPres/.test(m)));
    assert.ok(F.validarNfe(F.normalizarNfe({ trib: { ind_pres: '7' } }), 'simples').some(m => /indPres/.test(m)));
    assert.deepStrictEqual(F.validarNfe(F.normalizarNfe({ trib: { ind_pres: '1' } }), 'simples'), []);
    assert.ok(F.validarNfe(F.normalizarNfe({ trib: { ind_pres: '4' } }), 'simples').some(m => /794/.test(m) && /só da NFC-e/.test(m)));
    assert.deepStrictEqual(F.validarNfe(F.normalizarNfe({ trib: { ind_pres: '1' } }), 'mei'), []);
    // Regime Normal: as tres aliquotas
    const n = F.normalizarNfe({ trib: { ind_pres: '1' } });
    const p = F.validarNfe(n, 'normal');
    assert.strictEqual(p.length, 3);
    assert.ok(p.some(m => /CBS/.test(m)) && p.some(m => /IBS estadual/.test(m)) && p.some(m => /IBS municipal/.test(m)));
    assert.deepStrictEqual(F.validarNfe(F.normalizarNfe({ trib: { ind_pres: '2', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' } }), 'normal'), []);
    assert.ok(F.validarNfe(F.normalizarNfe({ trib: { ind_pres: '2', p_cbs: '101', p_ibs_uf: '0,1', p_ibs_mun: '0' } }), 'normal').length === 1);
    assert.ok(F.validarNfe(F.normalizarNfe({ trib: { ind_pres: '2', p_cbs: '0,12345', p_ibs_uf: '0,1', p_ibs_mun: '0' } }), 'normal').length === 1);
    assert.deepStrictEqual(F.IND_PRES.map(o => o.v), ['0', '1', '2', '3', '4', '5', '9']);
    assert.deepStrictEqual(F.IND_PRES.map(o => o.v), require('../js/tabelas-fiscais/ind_pres.js').itens.map(i => i.codigo));
});

test('normalizarNfe preserva as inutilizacoes gravadas e ignora lixo', () => {
    const i = { serie: 1, inicio: 5, fim: 7, justificativa: 'Numeracao pulada por engano', protocolo: '1', dh: '2026-12-17T10:00:00-03:00', xml_proc: '<x/>', ambiente: 'homologacao' };
    const n = F.normalizarNfe({ serie: 1, inutilizacoes: [i, null, 'x', { serie: 'a', inicio: 1, fim: 2 }] });
    assert.deepStrictEqual(n.inutilizacoes, [i]);
    assert.strictEqual('inutilizacoes' in F.normalizarNfe({}), false);
});

test('contingencia: entrar exige justificativa 15-256, define o tipo pela UF, grava dh_entrada e historico', () => {
    const agora = new Date('2026-12-17T13:00:00Z');
    const J = 'SEFAZ do estado fora do ar';
    assert.match(F.entrarContingencia({}, { uf: 'SC', justificativa: 'curta', agora }).erros[0], /15 a 256/);
    assert.match(F.entrarContingencia({}, { uf: 'SC', justificativa: 'x'.repeat(257), agora }).erros[0], /15 a 256/);
    assert.match(F.entrarContingencia({}, { uf: 'SC', justificativa: '   ' + 'a'.repeat(10) + '   ', agora }).erros[0], /15 a 256/);
    assert.ok(F.entrarContingencia({}, { uf: 'XX', justificativa: J, agora }).erros);
    const r = F.entrarContingencia({ serie: 1 }, { uf: 'SC', justificativa: '  ' + J + ' ', usuario: 'Ana', agora });
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(r.nfe.contingencia, { ativa: true, tipo: 'SVC-AN', dh_entrada: '2026-12-17T13:00:00.000Z', justificativa: J, usuario: 'Ana',
        historico: [{ acao: 'entrada', dh: '2026-12-17T13:00:00.000Z', usuario: 'Ana', justificativa: J }] });
    assert.strictEqual(F.entrarContingencia({}, { uf: 'PR', justificativa: J, agora }).nfe.contingencia.tipo, 'SVC-RS');
    assert.ok(F.entrarContingencia(r.nfe, { uf: 'SC', justificativa: J, agora }).erros);
});
test('contingencia: sair grava historico e desliga; normalizar preserva', () => {
    const J = 'SEFAZ do estado fora do ar';
    const e = F.entrarContingencia({}, { uf: 'SC', justificativa: J, usuario: 'Ana', agora: new Date('2026-12-17T13:00:00Z') }).nfe;
    assert.deepStrictEqual(F.normalizarNfe(e).contingencia, e.contingencia);
    assert.ok(F.sairContingencia({}, {}).erros);
    const s = F.sairContingencia(e, { usuario: 'Bia', agora: new Date('2026-12-17T14:00:00Z') });
    assert.strictEqual(s.ok, true);
    assert.strictEqual(s.nfe.contingencia.ativa, false);
    assert.deepStrictEqual(s.nfe.contingencia.historico.map(h => h.acao), ['entrada', 'saida']);
    assert.deepStrictEqual(F.normalizarNfe(s.nfe).contingencia, s.nfe.contingencia);
    assert.ok(F.sairContingencia(s.nfe, {}).erros);
    assert.strictEqual('contingencia' in F.normalizarNfe({}), false);
    assert.strictEqual('contingencia' in F.normalizarNfe({ contingencia: { ativa: true, tipo: 'X' } }), false);
    let n = {}; for (let i = 0; i < 40; i++) { n = F.entrarContingencia(n, { uf: 'SC', justificativa: J, agora: new Date(2026, 0, 1 + i) }).nfe; n = F.sairContingencia(n, {}).nfe; }
    assert.strictEqual(n.contingencia.historico.length, 50);
});
test('contingencia: entrar de novo depois de sair grava um dh_entrada novo', () => {
    const J = 'SEFAZ do estado fora do ar';
    let n = F.entrarContingencia({}, { uf: 'SC', justificativa: J, agora: new Date('2026-12-17T13:00:00Z') }).nfe;
    n = F.sairContingencia(n, { agora: new Date('2026-12-17T14:00:00Z') }).nfe;
    n = F.entrarContingencia(n, { uf: 'SC', justificativa: J, agora: new Date('2026-12-17T15:00:00Z') }).nfe;
    assert.strictEqual(n.contingencia.dh_entrada, '2026-12-17T15:00:00.000Z');
    assert.deepStrictEqual(n.contingencia.historico.map(h => h.acao), ['entrada', 'saida', 'entrada']);
});

test('pendenciaFinalidade: 1 a 6 sao geradas (3c3)', () => {
    assert.strictEqual(F.pendenciaFinalidade(''), '');
    for (const c of ['1', '2', '3', '4', '5', '6']) assert.strictEqual(F.pendenciaFinalidade(c), '', c);
});

test('pendenciaFinalidadeEmpresa: so a 1 passa; 2 a 6 mandam escolher em cada nota', () => {
    assert.strictEqual(F.pendenciaFinalidadeEmpresa('1'), '');
    assert.strictEqual(F.pendenciaFinalidadeEmpresa(''), '');
    for (const c of ['2', '3', '4']) assert.strictEqual(F.pendenciaFinalidadeEmpresa(c), 'Configuração da NF-e: a finalidade padrão da empresa só pode ser 1 – NF-e normal. Complementar, ajuste e devolução são escolhidas em cada nota.');
    for (const c of ['5', '6']) assert.strictEqual(F.pendenciaFinalidadeEmpresa(c), 'Configuração da NF-e: a finalidade padrão da empresa só pode ser 1 – NF-e normal. Nota de crédito e nota de débito são escolhidas em cada nota.');
    assert.ok(F.pendenciaFinalidadeEmpresa('7'));
    assert.strictEqual(F.cnpjValido('11222333000181'), true);
});

test('normalizarNfe: tp_regime_ibscbs', () => {
    assert.strictEqual(F.normalizarNfe(undefined).trib.tp_regime_ibscbs, '');
    assert.strictEqual(F.normalizarNfe({}).trib.tp_regime_ibscbs, '');
    assert.strictEqual(F.normalizarNfe({ trib: { tp_regime_ibscbs: ' 1 ' } }).trib.tp_regime_ibscbs, '1');
    assert.strictEqual(F.normalizarNfe({ trib: { tp_regime_ibscbs: 5 } }).trib.tp_regime_ibscbs, '5');
    const { tp_regime_ibscbs, ...resto } = F.normalizarNfe({}).trib;
    assert.deepStrictEqual(resto, { ind_pres: '', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '', isuf_emit: '', id_adicional: '', informar_vitem: '' });
});

test('CRT_DO_TP_REGIME: confere com a documentação do XSD', () => {
    const xsd = require('node:fs').readFileSync(require('node:path').join(__dirname, '../servidor/schemas/nfe/leiauteNFe_v4.00.xsd'), 'utf8');
    const i = xsd.indexOf('name="tpRegimeIBSCBS"');
    const doc = xsd.slice(xsd.indexOf('<xs:documentation>', i), xsd.indexOf('</xs:documentation>', i));
    const achados = {};
    for (const linha of doc.split(/\r?\n/)) {
        const m = /^(\d) - /.exec(linha);
        if (!m) continue;
        const c = /CRT=(\d)( ou (\d))?/.exec(linha);
        achados[m[1]] = c[3] ? [Number(c[1]), Number(c[3])] : [Number(c[1])];
    }
    assert.deepStrictEqual(Object.keys(achados).sort(), ['1', '2', '3', '4']);
    assert.deepStrictEqual(F.CRT_DO_TP_REGIME, achados);
});

test('TP_REGIME_IBSCBS: rótulos oficiais', () => {
    const l = F.TP_REGIME_IBSCBS();
    assert.deepStrictEqual(l.map(o => o.v), ['1', '2', '3', '4']);
    assert.ok(l[0].l.startsWith('1 \u2014 Contribuinte do Simples Nacional'));
});

test('geraIbsCbs: as nove linhas', () => {
    const nfe = v => ({ trib: { tp_regime_ibscbs: v } });
    for (const v of ['', '2', '3', '4', '1']) assert.strictEqual(F.geraIbsCbs('normal', nfe(v)), true, 'normal ' + v);
    for (const r of ['simples', 'simples_excesso']) {
        assert.strictEqual(F.geraIbsCbs(r, nfe('')), false);
        assert.strictEqual(F.geraIbsCbs(r, nfe('1')), true);
        assert.strictEqual(F.geraIbsCbs(r, nfe('2')), false);
    }
    assert.strictEqual(F.geraIbsCbs('mei', nfe('')), false);
    assert.strictEqual(F.geraIbsCbs('mei', nfe('1')), false);
    assert.strictEqual(F.geraIbsCbs('simples', undefined), false);
    assert.strictEqual(F.geraIbsCbs('normal', 'lixo'), true);
});

test('validarNfe: tpRegimeIBSCBS', () => {
    const TRIB = { ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' };
    const v = (regime, tp) => F.validarNfe(F.normalizarNfe({ trib: Object.assign({}, TRIB, { tp_regime_ibscbs: tp }) }), regime);
    assert.deepStrictEqual(v('normal', '1'), ['Configuração tributária: o tpRegimeIBSCBS 1 é de contribuinte do Simples Nacional (CRT 1 ou 2), mas a empresa é Regime Normal (Lucro Presumido ou Real) (CRT 3); corrija em Configuração Fiscal.']);
    assert.deepStrictEqual(v('simples', '2'), ['Configuração tributária: o tpRegimeIBSCBS 2 é de contribuinte do Regime Normal (CRT 3), mas a empresa é Simples Nacional (ME/EPP) (CRT 1); corrija em Configuração Fiscal.']);
    assert.deepStrictEqual(v('simples_excesso', '4'), ['Configuração tributária: o tpRegimeIBSCBS 4 é de contribuinte do Regime Normal (CRT 3), mas a empresa é Simples Nacional — excesso de sublimite (CRT 2); corrija em Configuração Fiscal.']);
    assert.deepStrictEqual(v('mei', '1'), ['Configuração tributária: o tpRegimeIBSCBS não vale para o MEI (CRT 4); deixe em branco em Configuração Fiscal.']);
    assert.deepStrictEqual(v('normal', '5'), ['Configuração tributária: o tipo de regime do IBS/CBS (tpRegimeIBSCBS) deve ser 1, 2, 3 ou 4, ou ficar em branco.']);
    for (const [r, tp] of [['normal', '2'], ['normal', '3'], ['normal', '4'], ['simples', '1'], ['simples_excesso', '1'], ['normal', ''], ['simples', ''], ['simples_excesso', ''], ['mei', '']]) {
        assert.deepStrictEqual(v(r, tp), [], r + ' ' + tp);
    }
    assert.deepStrictEqual(F.validarNfe(F.normalizarNfe({ trib: Object.assign({}, TRIB, { tp_regime_ibscbs: '5' }) })), []);
});

test('validarNfe: alíquotas no Simples com a opção', () => {
    const n = tp => F.normalizarNfe({ trib: { ind_pres: '1', tp_regime_ibscbs: tp } });
    const p = F.validarNfe(n('1'), 'simples');
    assert.strictEqual(p.length, 3);
    assert.ok(p.some(m => /CBS/.test(m)) && p.some(m => /IBS estadual/.test(m)) && p.some(m => /IBS municipal/.test(m)));
    assert.deepStrictEqual(F.validarNfe(n(''), 'simples'), []);
});

// ---------- 3c4 Task 4: ISUFEmit e identificação adicional do emitente ----------
const CPF_OK = '52998224725', CPF_DV = '52998224726';
const msgIdAd = 'Configuração tributária: identificação adicional do emitente: ';
const comTrib = t => F.normalizarNfe({ trib: Object.assign({ ind_pres: '1' }, t) });

test('normalizarNfe: isuf_emit e id_adicional', () => {
    const v = F.normalizarNfe({}).trib;
    assert.strictEqual(v.isuf_emit, ''); assert.strictEqual(v.id_adicional, '');
    const n = F.normalizarNfe({ trib: { isuf_emit: ' 12.345.678-9 ', id_adicional: '529.982.247-25' } }).trib;
    assert.strictEqual(n.isuf_emit, '123456789'); assert.strictEqual(n.id_adicional, CPF_OK);
    assert.strictEqual(F.normalizarNfe({ trib: { isuf_emit: 12345678 } }).trib.isuf_emit, '12345678');
});

test('cpfValido', () => {
    assert.strictEqual(F.cpfValido(CPF_OK), true);
    assert.strictEqual(F.cpfValido(CPF_DV), false);
    assert.strictEqual(F.cpfValido('11111111111'), false);
    assert.strictEqual(F.cpfValido('1234'), false);
});

test('validarNfe: Suframa', () => {
    const m = 'Configuração tributária: a inscrição do emitente na Suframa (ISUFEmit) deve ter 8 ou 9 dígitos.';
    ['1234567', '1234567890'].forEach(v => assert.ok(F.validarNfe(comTrib({ isuf_emit: v }), 'simples').includes(m), v));
    ['12345678', '123456789', ''].forEach(v => assert.ok(!F.validarNfe(comTrib({ isuf_emit: v }), 'simples').includes(m), v));
    assert.ok(F.validarNfe(comTrib({ isuf_emit: '123' })).includes(m));
    assert.deepStrictEqual(F.validarNfe(comTrib({})), []);
});

test('validarNfe: identificação adicional do emitente', () => {
    const e = v => F.validarNfe(comTrib({ id_adicional: v }), 'simples');
    assert.ok(e('123456789012').includes(msgIdAd + 'informe um CPF (11 dígitos) ou um CNPJ (14 caracteres, letras e números).'));
    assert.ok(e(CPF_DV).includes(msgIdAd + 'o CPF não é válido.'));
    assert.ok(e('11222333000182').includes(msgIdAd + 'o CNPJ não é válido.'));
    assert.deepStrictEqual(e(CPF_OK), []);
    assert.deepStrictEqual(e('11222333000181'), []);
    assert.deepStrictEqual(e('529.982.247-25'), []);
    assert.deepStrictEqual(e(''), []);
    assert.deepStrictEqual(F.validarNfe(comTrib({ id_adicional: CPF_DV })).length, 1);
    assert.ok(!/alíquota/.test(e(CPF_DV).join()));
});

test('erroIdAdicional', () => {
    assert.strictEqual(F.erroIdAdicional('', 'X: '), '');
    assert.strictEqual(F.erroIdAdicional(CPF_OK, 'X: '), '');
    assert.strictEqual(F.erroIdAdicional(CPF_DV, 'X: '), 'X: o CPF não é válido.');
});

// ---------- CNPJ alfanumerico (Receita, jul/2026) ----------
const ALFA = '12ABC34501DE35', ALFA2 = '1345C3A5000106';

test('normalizarDados: CNPJ alfanumérico mantém as letras em maiúscula e tira a máscara', () => {
    assert.strictEqual(F.normalizarDados({ cnpj: '12.abc.345/01de-35' }).cnpj, ALFA);
    assert.strictEqual(F.normalizarDados({ cnpj: ALFA2 }).cnpj, ALFA2);
    assert.strictEqual(F.normalizarDados({ cnpj: '11.222.333/0001-81' }).cnpj, '11222333000181');
});

test('cnpjValido: aceita alfanumérico e recusa DV errado', () => {
    assert.strictEqual(F.cnpjValido(ALFA), true);
    assert.strictEqual(F.cnpjValido(ALFA2), true);
    assert.strictEqual(F.cnpjValido('12abc34501de35'), true);
    assert.strictEqual(F.cnpjValido('12ABC34501DE36'), false);
    assert.strictEqual(F.cnpjValido('90.024.420/0001A2'), false);
});

test('validarDados: CNPJ alfanumérico válido passa; inválido e curto têm mensagem', () => {
    assert.deepStrictEqual(F.validarDados(dadosOk({ cnpj: '12.abc.345/01de-35' })), []);
    assert.ok(F.validarDados(dadosOk({ cnpj: '12ABC34501DE36' })).includes('CNPJ inválido (dígitos verificadores não conferem).'));
    assert.ok(F.validarDados(dadosOk({ cnpj: '12ABC345' })).includes('CNPJ deve ter 14 caracteres (letras e números).'));
});

test('erroIdAdicional: CPF, CNPJ alfanumérico e tamanhos errados', () => {
    const p = 'X: ';
    assert.strictEqual(F.erroIdAdicional('52998224725', p), '');
    assert.strictEqual(F.erroIdAdicional(ALFA, p), '');
    assert.strictEqual(F.erroIdAdicional('12.abc.345/01de-35', p), '');
    assert.strictEqual(F.erroIdAdicional('', p), '');
    assert.strictEqual(F.erroIdAdicional('12ABC34501DE36', p), p + 'o CNPJ não é válido.');
    assert.strictEqual(F.erroIdAdicional('12ABC34501DE', p), p + 'informe um CPF (11 dígitos) ou um CNPJ (14 caracteres, letras e números).');
    assert.strictEqual(F.erroIdAdicional('52998224726', p), p + 'o CPF não é válido.');
});

test('normalizarNfe: id_adicional alfanumérico em maiúscula, sem máscara', () => {
    assert.strictEqual(F.normalizarNfe({ trib: { ind_pres: '1', id_adicional: '12.abc.345/01de-35' } }).trib.id_adicional, ALFA);
    assert.strictEqual(F.normalizarNfe({ trib: { ind_pres: '1', id_adicional: '529.982.247-25' } }).trib.id_adicional, '52998224725');
});

test('normalizarNfe: informar_vitem só aceita 1 e vai e volta pelo normalizar', () => {
    assert.strictEqual(F.normalizarNfe({}).trib.informar_vitem, '');
    assert.strictEqual(F.normalizarNfe({ trib: { informar_vitem: ' 1 ' } }).trib.informar_vitem, '1');
    assert.strictEqual(F.normalizarNfe({ trib: { informar_vitem: '0' } }).trib.informar_vitem, '');
    assert.strictEqual(F.normalizarNfe({ trib: { informar_vitem: true } }).trib.informar_vitem, '');
    const n = F.normalizarNfe({ trib: { informar_vitem: '1', ind_pres: '1' } });
    assert.deepStrictEqual(F.normalizarNfe(JSON.parse(JSON.stringify(n))), n);
    assert.deepStrictEqual(F.validarNfe(n, 'simples'), F.validarNfe(F.normalizarNfe({ trib: { ind_pres: '1' } }), 'simples'));
});
