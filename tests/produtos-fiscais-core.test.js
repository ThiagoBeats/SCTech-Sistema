'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../js/produtos-fiscais-core.js');
const { registrarTabelasDeTeste, TC } = require('./tabelas-fiscais-teste.js');
registrarTabelasDeTeste();
const M = require('../js/modelos-cortina-core.js');

// campos planos antigos -> blocos novos (a saida de normalizarItem nao tem mais as chaves planas)
const aplicar = (item, extra) => {
    const m = { icms_cod: ['icms', 'cod'], icms_aliq: ['icms', 'p_icms'], icms_red_bc: ['icms', 'p_red_bc'], cred_sn: ['icms', 'p_cred_sn'],
        pis_cst: ['pis', 'cst'], pis_aliq: ['pis', 'aliq'], cofins_cst: ['cofins', 'cst'], cofins_aliq: ['cofins', 'aliq'],
        mod_bc: ['icms', 'mod_bc'], ibscbs_cst: ['ibscbs', 'cst'], cclasstrib: ['ibscbs', 'cclasstrib'], pis_tipo: ['pis', 'tipo'], cofins_tipo: ['cofins', 'tipo'] };
    const out = JSON.parse(JSON.stringify(item));
    Object.keys(extra || {}).forEach(k => { if (m[k]) out[m[k][0]][m[k][1]] = extra[k]; else out[k] = extra[k]; });
    // CST 03 guarda o valor por unidade em v_aliq_prod; os demais, o percentual em aliq
    ['pis', 'cofins'].forEach(n => { if (out[n].cst === '03' && out[n].aliq !== '') { out[n].v_aliq_prod = out[n].aliq; out[n].aliq = ''; } });
    return out;
};
// valores de teste apenas (nao sao recomendacao fiscal)
const completo = (extra) => aplicar(P.normalizarItem({
    id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
    cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis: { cst: '49', tipo: 'aliq', aliq: '1,65' }, cofins: { cst: '49', tipo: 'aliq', aliq: '7,6' }, cativ_sn: '01',
    ibscbs_cst: '000', cclasstrib: '000001'   // Regime Normal exige o IBS/CBS (2b); os demais regimes aceitam
}), extra);
// sem IBS/CBS (testes de datas antigas: a tabela do cClassTrib so vale a partir de 2026)
const semIbs = extra => completo(Object.assign({ ibscbs_cst: '', cclasstrib: '' }, extra));
const estadoCom = (...itens) => ({ itens: itens.map(P.normalizarItem) });

test('validacao usa as tabelas oficiais (codigos da tabela passam, fora dela nao)', () => {
    const e = estadoCom(completo());
    assert.deepStrictEqual(P.pendencias(completo(), e, 'simples'), []);
    assert.ok(P.pendencias(completo({ icms_cod: '999' }), e, 'simples').some(m => /^CSOSN do ICMS 999 não existe na tabela CSOSN vigente em/.test(m)));
    assert.ok(P.pendencias(completo({ pis_cst: '77' }), e, 'simples').some(m => /^CST do PIS 77 não existe/.test(m)));
    assert.ok(P.pendencias(completo({ cofins_cst: '77' }), e, 'simples').some(m => /^CST do COFINS 77 não existe/.test(m)));
    assert.ok(P.pendencias(completo({ ipi: { usa: true, cst: '77', enq: '999' } }), e, 'simples').some(m => /^CST do IPI 77 não existe/.test(m)));
    assert.ok(P.pendencias(completo({ cfop_interno: '5999' }), e, 'simples').some(m => /^CFOP dentro do estado 5999 não existe/.test(m)));
    assert.ok(P.pendencias(completo({ cfop_externo: '6999' }), e, 'simples').some(m => /^CFOP fora do estado 6999 não existe/.test(m)));
    assert.ok(P.pendencias(completo({ cest: '7654321' }), e, 'simples').some(m => /^CEST 7654321 não existe/.test(m)));
    assert.deepStrictEqual(P.tabelasDoRegime('simples'), ['ncm', 'cest', 'cfop', 'origem', 'cst_icms', 'csosn', 'mod_bc', 'mod_bc_st', 'mot_des_icms', 'cst_ipi', 'cst_pis_cofins', 'cst_ibscbs', 'cclasstrib', 'ccredpres']);
    assert.ok(P.tabelasDoRegime('normal').includes('cst_icms'));
});

test('NCM: inexistente, vencido (deixou de valer) e vigente em outra data', () => {
    const completo = x => semIbs(x);
    const e = estadoCom(completo());
    assert.deepStrictEqual(P.pendencias(completo({ ncm: '11112222' }), e, 'simples'), ['NCM 11112222 não existe na tabela NCM vigente em 01/12/2026.']);
    assert.deepStrictEqual(P.pendencias(completo({ ncm: '99999999' }), e, 'simples'), ['NCM 99999999 deixou de valer em 01/01/2020.']);
    assert.deepStrictEqual(P.pendencias(completo({ ncm: '99999999' }), e, 'simples', { data: '2019-06-01' }), []);
    assert.ok(P.pendencias(completo({ ncm: '39253000' }), e, 'simples', { data: '2019-06-01' }).some(m => /^NCM 39253000 não existe/.test(m)));
});

test('normalizarItem tira pontos e espacos de NCM, CEST e CFOP; item conferido antes continua conferido', () => {
    const n = P.normalizarItem({ id: 'x', ncm: ' 6303.92.00 ', cest: '12.345.67', cfop_interno: '5.102', cfop_externo: '6 102' });
    assert.deepStrictEqual([n.ncm, n.cest, n.cfop_interno, n.cfop_externo], ['63039200', '1234567', '5102', '6102']);
    const salvo = completo();                  // item conferido com o codigo sem pontos
    const e = estadoCom(salvo);
    const conf = P.conferir(salvo, 'ana', new Date('2026-12-17T10:00:00Z'), e, 'simples');
    const comPontos = Object.assign({}, conf, { ncm: '6303.92.00' });
    assert.strictEqual(P.situacao(comPontos, e, 'simples'), 'conferido');
    assert.strictEqual(P.assinatura(comPontos), P.assinatura(conf));
});

test('item conferido com NCM que deixou de valer vira pendente e o codigo nao muda', () => {
    const salvo = semIbs({ ncm: '99999999' });
    const e = estadoCom(salvo);
    const conf = P.conferir(salvo, 'ana', new Date('2019-12-17T10:00:00Z'), e, 'simples', { data: '2019-06-01' });
    assert.strictEqual(P.situacao(conf, e, 'simples', { data: '2019-06-01' }), 'conferido');
    assert.strictEqual(P.situacao(conf, e, 'simples'), 'pendente');
    assert.deepStrictEqual(P.pendencias(conf, e, 'simples'), ['NCM 99999999 deixou de valer em 01/01/2020.']);
    assert.strictEqual(P.normalizarItem(conf).ncm, '99999999');
    assert.deepStrictEqual(P.resumo({ itens: [conf] }, 'simples'), { total: 1, pendentes: 1, falta_conferir: 0, conferidos: 0 });
});

test('tabela nao carregada: uma unica pendencia (nao uma por campo) e nada de inexistente', () => {
    const e = estadoCom(completo());
    TC.registrar('ncm', null);
    try {
        assert.deepStrictEqual(P.pendencias(completo(), e, 'simples'), ['Não foi possível carregar a tabela NCM. Recarregue a página.']);
        assert.deepStrictEqual(P.pendencias(completo({ ncm: '11112222', cfop_interno: '1' }), e, 'simples'), ['Não foi possível carregar a tabela NCM. Recarregue a página.']);
        assert.deepStrictEqual(P.tabelasFaltando(['ncm', 'origem']), ['Não foi possível carregar a tabela NCM. Recarregue a página.']);
        assert.strictEqual(P.situacao(completo(), e, 'simples'), 'pendente');
    } finally { registrarTabelasDeTeste(); }
    assert.deepStrictEqual(P.pendencias(completo(), e, 'simples'), []);
});

test('IBS/CBS: CST e cClassTrib pela tabela; cClassTrib deve pertencer ao CST e valer na NF-e', () => {
    const e = estadoCom(completo());
    const ok = completo({ ibscbs_cst: '000', cclasstrib: '000001' });
    assert.deepStrictEqual(P.pendencias(ok, e, 'normal').filter(m => /IBS|cClassTrib/.test(m)), []);
    assert.ok(P.pendencias(completo({ ibscbs_cst: '999', cclasstrib: '000001' }), e, 'normal').some(m => /^CST do IBS\/CBS 999 não existe/.test(m)));
    assert.ok(P.pendencias(completo({ ibscbs_cst: '000', cclasstrib: '999999' }), e, 'normal').some(m => /^cClassTrib 999999 não existe/.test(m)));
    assert.ok(P.pendencias(completo({ ibscbs_cst: '410', cclasstrib: '000001' }), e, 'normal').includes('cClassTrib 000001 não pertence ao CST 410.'));
    assert.ok(P.pendencias(completo({ ibscbs_cst: '200', cclasstrib: '200001' }), e, 'normal').includes('cClassTrib 200001 não pode ser usado na NF-e.'));
    assert.ok(P.pendencias(completo({ ibscbs_cst: '000', cclasstrib: '' }), e, 'simples').some(m => /cClassTrib deve ter 6 dígitos/.test(m)));
});

test('chaveModelo e nomeModelo', () => {
    assert.strictEqual(P.chaveModelo('Rolô '), 'ROLO');
    ['Double Vision', 'rôlo', '  Romana ', null, undefined, ''].forEach(s => assert.strictEqual(P.chaveModelo(s), M.chaveModeloPersiana(s)));
    assert.strictEqual(P.nomeModelo('DOUBLE VISION'), 'Persiana Double Vision');
    assert.strictEqual(P.nomeModelo('rolô'), 'Persiana Rolô');
});

test('modelosDasPersianas: distintos, sem vazios, ordenados', () => {
    assert.deepStrictEqual(P.modelosDasPersianas([{ modelo: 'ROLÔ' }, { modelo: 'Rolô' }, { modelo: '' }, { modelo: null }, null]),
        [{ chave: 'ROLO', rotulo: 'Persiana Rolô' }]);
    const r = P.modelosDasPersianas([{ modelo: 'Romana' }, { modelo: 'Double Vision' }, { modelo: 'Álamo' }]);
    assert.deepStrictEqual(r.map(x => x.rotulo), ['Persiana Álamo', 'Persiana Double Vision', 'Persiana Romana']);
});

test('normalizarEstado: campos ausentes viram vazio', () => {
    assert.deepStrictEqual(P.normalizarEstado(null), { itens: [] });
    const e = P.normalizarEstado({ itens: [{ id: 'cortina' }, { nome: 'sem id' }] });
    assert.strictEqual(e.itens.length, 1);
    assert.strictEqual(e.itens[0].ncm, '');
    assert.deepStrictEqual(e.itens[0].ipi, { usa: false, cst: '', enq: '', tipo: '', aliq: '', v_unid: '', c_selo: '', q_selo: '', cnpj_prod: '' });
    assert.strictEqual(e.itens[0].conferido, null);
});

test('sincronizar: normaliza a chave do modelo (minuscula, acento, espaco)', () => {
    const a = P.sincronizar(null, [{ chave: ' rôlo ', rotulo: 'Persiana Rolô' }]);
    assert.ok(a.estado.itens.some(i => i.id === 'pers:ROLO' && i.chave === 'ROLO'));
    const b = P.sincronizar(a.estado, [{ chave: 'ROLO', rotulo: 'Persiana Rolô' }, { rotulo: 'Double Vision' }]);
    assert.deepStrictEqual(b.estado.itens.map(i => i.id).sort(), ['cortina', 'pers:DOUBLE VISION', 'pers:ROLO']);
});

test('sincronizar: cria cortina e persianas, idempotente, nao toca nos existentes', () => {
    const mods = P.modelosDasPersianas([{ modelo: 'ROLÔ' }, { modelo: 'Rolô' }]);
    const a = P.sincronizar(null, mods);
    assert.strictEqual(a.mudou, true);
    assert.deepStrictEqual(a.estado.itens.map(i => i.id), ['cortina', 'pers:ROLO']);
    assert.strictEqual(a.estado.itens[0].nome, 'Cortina sob medida');
    assert.strictEqual(a.estado.itens[0].descricao, 'Cortina sob medida');
    assert.strictEqual(a.estado.itens[0].unidade, '');
    assert.strictEqual(a.estado.itens[1].nome, 'Persiana Rolô');
    const b = P.sincronizar(a.estado, mods);
    assert.strictEqual(b.mudou, false);
    assert.strictEqual(b.estado.itens.length, 2);
    // existente intocado; modelo que sumiu nao e removido
    const ed = P.salvarItem(a.estado, Object.assign({}, a.estado.itens[0], { ncm: '63039200' }));
    const c = P.sincronizar(ed, []);
    assert.strictEqual(c.mudou, false);
    assert.strictEqual(c.estado.itens.length, 2);
    assert.strictEqual(c.estado.itens[0].ncm, '63039200');
});

test('pendencias: item vazio lista NCM, origem, CFOP e unidade', () => {
    const p = P.pendencias(P.normalizarItem({ id: 'cortina' }), estadoCom({ id: 'cortina' }), 'simples').join(' | ');
    assert.match(p, /NCM/);
    assert.match(p, /origem/);
    assert.match(p, /CFOP dentro/);
    assert.match(p, /CFOP fora/);
    assert.match(p, /Unidade comercial/);
});

test('pendencias: item completo nao tem pendencia', () => {
    const i = completo();
    assert.deepStrictEqual(P.pendencias(i, estadoCom(i), 'simples'), []);
});

test('pendencias: formatos de NCM, CEST, CFOP', () => {
    const e = estadoCom(completo());
    assert.ok(P.pendencias(completo({ ncm: '1234567' }), e, 'simples').some(m => /NCM/.test(m)));
    assert.ok(P.pendencias(completo({ cest: '123' }), e, 'simples').some(m => /CEST/.test(m)));
    assert.deepStrictEqual(P.pendencias(completo({ cest: '1234567' }), e, 'simples'), []);
    assert.ok(P.pendencias(completo({ cfop_interno: '6102' }), e, 'simples').some(m => /dentro do estado/.test(m)));
    assert.ok(P.pendencias(completo({ cfop_externo: '5102' }), e, 'simples').some(m => /fora do estado/.test(m)));
    assert.ok(P.pendencias(completo({ origem: '9' }), e, 'simples').some(m => /^Origem da mercadoria 9 não existe/.test(m)));
});

test('regime sem valor: pendencia do regime; tabelaIcms por regime', () => {
    assert.ok(P.pendencias(completo(), estadoCom(completo()), '').includes('Escolha o regime tributário em Dados fiscais da empresa.'));
    assert.strictEqual(P.tabelaIcms('mei'), 'csosn');
    assert.strictEqual(P.tabelaIcms('simples'), 'csosn');
    assert.strictEqual(P.tabelaIcms('simples_excesso'), 'cst');
    assert.strictEqual(P.tabelaIcms('normal'), 'cst');
    assert.strictEqual(P.tabelaIcms(''), null);
    assert.strictEqual(P.tabelaIcms('xx'), null);
});

test('ICMS: codigo fora da tabela do regime e campos condicionais', () => {
    const e = estadoCom(completo());
    assert.ok(P.pendencias(completo({ icms_cod: '00' }), e, 'simples').some(m => /CSOSN/.test(m)));
    assert.ok(P.pendencias(completo({ icms_cod: '102' }), e, 'normal').some(m => /CST/.test(m)));
    // codigo existe na tabela do outro regime: a mensagem diz qual tabela o regime atual pede; codigo que nao existe em nenhuma, sem a dica
    assert.ok(P.pendencias(completo({ icms_cod: '00' }), e, 'simples').some(m => /^CSOSN do ICMS 00 não existe.*\(o regime pede CSOSN\)$/.test(m)));
    assert.ok(P.pendencias(completo({ icms_cod: '102' }), e, 'normal').some(m => /^CST do ICMS 102 não existe.*\(o regime pede CST\)$/.test(m)));
    assert.ok(P.pendencias(completo({ icms_cod: '999' }), e, 'simples').every(m => !/o regime pede/.test(m)));
    assert.ok(P.pendencias(completo({ icms_cod: '101' }), e, 'simples').some(m => /crédito/.test(m)));
    assert.deepStrictEqual(P.pendencias(completo({ icms_cod: '101', cred_sn: '1,5' }), e, 'mei'), []);
    assert.ok(P.pendencias(completo({ icms_cod: '101', cred_sn: '101' }), e, 'simples').some(m => /crédito/.test(m)));
    const c20 = completo({ icms_cod: '20' });
    const p20 = P.pendencias(c20, e, 'normal').join(' | ');
    assert.match(p20, /ICMS: informe a modalidade da base de cálculo \(modBC\)\./);
    assert.match(p20, /\(pICMS\)/);
    assert.match(p20, /\(pRedBC\)/);
    assert.deepStrictEqual(P.pendencias(completo({ icms_cod: '20', mod_bc: '3', icms_aliq: '18', icms_red_bc: '33,33' }), e, 'normal'), []);
    assert.deepStrictEqual(P.pendencias(completo({ icms_cod: '40' }), e, 'normal'), []);
    assert.ok(P.pendencias(completo({ icms_cod: '00', mod_bc: '3', icms_aliq: '-1' }), e, 'normal').some(m => /\(pICMS\) deve ser um número de 0 a 100/.test(m)));
});

test('PIS/COFINS: aliquota por codigo', () => {
    const e = estadoCom(completo());
    assert.ok(P.pendencias(completo({ pis_cst: '01', pis_aliq: '' }), e, 'simples').includes('PIS: informe o percentual de PIS (pPIS).'));
    assert.ok(P.pendencias(completo({ cofins_cst: '02', cofins_aliq: '' }), e, 'simples').includes('COFINS: informe o percentual de COFINS (pCOFINS).'));
    assert.deepStrictEqual(P.pendencias(completo({ pis_cst: '01', pis_aliq: '0,65' }), e, 'simples'), []);
    assert.ok(P.pendencias(completo({ pis_cst: '01', pis_aliq: '150' }), e, 'simples').some(m => /\(pPIS\) deve ser um número de 0 a 100/.test(m)));
    assert.ok(P.pendencias(completo({ pis_cst: '03', pis_aliq: '' }), e, 'simples').some(m => /R\$ por unidade \(vAliqProd\)/.test(m)));
    assert.deepStrictEqual(P.pendencias(completo({ pis_cst: '03', pis_aliq: '150' }), e, 'simples'), []);
    // CST 04 a 09 nao tem campos; 49 a 99 (Outr) exigem escolher aliquota ou valor por unidade
    assert.deepStrictEqual(P.pendencias(completo({ pis_cst: '04', pis_aliq: '' }), e, 'simples'), []);
    assert.ok(P.pendencias(completo({ pis_cst: '99', pis_tipo: '', pis_aliq: '' }), e, 'simples').includes('PIS: escolha alíquota ou valor por unidade (tipo).'));
    assert.ok(P.pendencias(completo({ cofins_cst: '99', cofins_tipo: '', cofins_aliq: '' }), e, 'simples').includes('COFINS: escolha alíquota ou valor por unidade (tipo).'));
    assert.deepStrictEqual(P.pendencias(completo({ pis_cst: '99', pis_tipo: 'aliq', pis_aliq: '0' }), e, 'simples'), []);
    assert.ok(P.pendencias(completo({ pis_cst: '99', pis_tipo: 'aliq', pis_aliq: '' }), e, 'simples').includes('PIS: informe o percentual de PIS (pPIS).'));
    const qt = completo({ pis_cst: '99', pis_tipo: 'qtde', pis_aliq: '' });
    assert.ok(P.pendencias(qt, e, 'simples').some(m => /vAliqProd/.test(m)));
    qt.pis.v_aliq_prod = '0';
    assert.deepStrictEqual(P.pendencias(qt, e, 'simples'), []);
    // ST do PIS: exige o tipo; zero e aceito (tipos sem Opc)
    const st = completo(); st.pis.st = { usa: true, tipo: '', aliq: '', v_aliq_prod: '', ind_soma: '' };
    assert.ok(P.pendencias(st, e, 'simples').some(m => /^PIS ST: escolha/.test(m)));
    st.pis.st.tipo = 'aliq'; st.pis.st.aliq = '0';
    assert.deepStrictEqual(P.pendencias(st, e, 'simples'), []);
    st.pis.st.tipo = 'qtde'; st.pis.st.v_aliq_prod = '0';
    assert.deepStrictEqual(P.pendencias(st, e, 'simples'), []);
    assert.ok(P.pendencias(completo({ pis_cst: '' }), e, 'simples').some(m => /CST do PIS/.test(m)));
    assert.ok(P.pendencias(completo({ cofins_cst: '10' }), e, 'simples').some(m => /CST do COFINS/.test(m)));
});

test('IPI: so confere quando usa', () => {
    const e = estadoCom(completo());
    assert.deepStrictEqual(P.pendencias(completo({ ipi: { usa: false, cst: '', enq: '', aliq: '' } }), e, 'simples'), []);
    const sem = P.pendencias(completo({ ipi: { usa: true, cst: '50', enq: '', aliq: '5' } }), e, 'simples');
    assert.ok(sem.some(m => /enquadramento/.test(m)));
    assert.ok(P.pendencias(completo({ ipi: { usa: true, cst: '', enq: '999', aliq: '' } }), e, 'simples').some(m => /CST do IPI/.test(m)));
    assert.ok(P.pendencias(completo({ ipi: { usa: true, cst: '50', enq: '999', aliq: '' } }), e, 'simples').includes('IPI: escolha se o IPI é por alíquota ou por unidade (tipo).'));
    // item legado (tipo vazio, aliquota preenchida) vale como aliquota, sem gravar o tipo
    assert.deepStrictEqual(P.pendencias(completo({ ipi: { usa: true, cst: '50', enq: '999', aliq: '5' } }), e, 'simples'), []);
    assert.strictEqual(P.normalizarItem(completo({ ipi: { usa: true, cst: '50', enq: '999', aliq: '5' } })).ipi.tipo, '');
    assert.ok(P.pendencias(completo({ ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq' } }), e, 'simples').includes('IPI: informe o percentual do IPI (pIPI).'));
    assert.ok(P.pendencias(completo({ ipi: { usa: true, cst: '50', enq: '999', tipo: 'unid' } }), e, 'simples').includes('IPI: informe o valor do IPI por unidade (vUnid).'));
    assert.deepStrictEqual(P.pendencias(completo({ ipi: { usa: true, cst: '50', enq: '999', tipo: 'unid', v_unid: '0' } }), e, 'simples'), []);
    // IPINT (CST 01): nada alem do enquadramento
    assert.deepStrictEqual(P.pendencias(completo({ ipi: { usa: true, cst: '01', enq: '999' } }), e, 'simples'), []);
    assert.ok(P.pendencias(completo({ ipi: { usa: true, cst: '01', enq: '99' } }), e, 'simples').some(m => /enquadramento/.test(m)));
    assert.ok(P.pendencias(completo({ ipi: { usa: true, cst: '01', enq: '999', q_selo: 'x', cnpj_prod: '123', c_selo: 'a'.repeat(61) } }), e, 'simples').length === 3);
    assert.deepStrictEqual(P.pendencias(completo({ ipi: { usa: true, cst: '52', enq: '999', aliq: '' } }), e, 'simples'), []);
});

test('IBS/CBS: ambos ou nenhum', () => {
    const e = estadoCom(completo());
    assert.ok(P.pendencias(completo({ cclasstrib: '' }), e, 'simples').some(m => /cClassTrib/.test(m)));
    assert.ok(P.pendencias(completo({ ibscbs_cst: '' }), e, 'simples').some(m => /CST do IBS/.test(m)));
    assert.deepStrictEqual(P.pendencias(completo({ ibscbs_cst: '', cclasstrib: '' }), e, 'simples'), []);
    assert.deepStrictEqual(P.pendencias(completo({ ibscbs_cst: '000', cclasstrib: '000001' }), e, 'simples'), []);
});

test('persiana com usa_produto: sem pendencias proprias e situacao do alvo', () => {
    const alvo = completo({ id: 'pers:ROLO', tipo: 'persiana', chave: 'ROLO', nome: 'Persiana Rolô' });
    const pers = P.normalizarItem({ id: 'pers:ROMANA', tipo: 'persiana', chave: 'ROMANA', nome: 'Persiana Romana', usa_produto: 'pers:ROLO' });
    const e = estadoCom(alvo, pers);
    assert.deepStrictEqual(P.pendencias(pers, e, 'simples'), []);
    assert.strictEqual(P.situacao(pers, e, 'simples'), 'falta_conferir');
    const conf = P.conferir(alvo, 'Ana', new Date('2026-12-17T10:00:00Z'));
    const e2 = P.salvarItem(e, conf);
    assert.strictEqual(P.situacao(pers, e2, 'simples'), 'conferido');
    // alvo inexistente, ela mesma, e encadeado
    assert.ok(P.pendencias(Object.assign({}, pers, { usa_produto: 'pers:XX' }), e, 'simples').length);
    assert.ok(P.pendencias(Object.assign({}, pers, { usa_produto: 'pers:ROMANA' }), e, 'simples').length);
    const terceira = P.normalizarItem({ id: 'pers:ALAMO', tipo: 'persiana', chave: 'ALAMO', usa_produto: 'pers:ROMANA' });
    const e3 = estadoCom(alvo, pers, terceira);
    assert.ok(P.pendencias(terceira, e3, 'simples').length);
    assert.strictEqual(P.situacao(terceira, e3, 'simples'), 'pendente');
    // regime ausente: alvo fica pendente e a persiana tambem
    assert.strictEqual(P.situacao(pers, e, ''), 'pendente');
});

test('material repetido em dois avulsos gera pendencia', () => {
    const a = completo({ id: 'av:1', tipo: 'avulso', nome: 'Trilho', material_id: 'm7' });
    const b = completo({ id: 'av:2', tipo: 'avulso', nome: 'Suporte', material_id: 'm7' });
    const c = completo({ id: 'av:3', tipo: 'avulso', nome: 'Outro', material_id: 'm8' });
    const e = estadoCom(a, b, c);
    assert.ok(P.pendencias(a, e, 'simples').includes('Este material já está ligado a outro produto fiscal.'));
    assert.ok(P.pendencias(b, e, 'simples').includes('Este material já está ligado a outro produto fiscal.'));
    assert.deepStrictEqual(P.pendencias(c, e, 'simples'), []);
});

test('situacao, conferir e assinatura', () => {
    const i = completo();
    const e = estadoCom(i);
    assert.strictEqual(P.situacao(P.normalizarItem({ id: 'cortina' }), estadoCom({ id: 'cortina' }), 'simples'), 'pendente');
    assert.strictEqual(P.situacao(i, e, 'simples'), 'falta_conferir');
    const agora = new Date('2026-12-17T12:00:00Z');
    const c = P.conferir(i, 'Maria', agora);
    assert.deepStrictEqual({ por: c.conferido.por, em: c.conferido.em }, { por: 'Maria', em: '2026-12-17T12:00:00.000Z' });
    assert.strictEqual(i.conferido, null);
    assert.strictEqual(P.situacao(c, estadoCom(c), 'simples'), 'conferido');
    const mudou = Object.assign({}, c, { ncm: '63039100' });
    assert.strictEqual(P.situacao(mudou, estadoCom(mudou), 'simples'), 'falta_conferir');
    // mudar o nome nao invalida
    const renomeado = Object.assign({}, c, { nome: 'Outro nome' });
    assert.strictEqual(P.situacao(renomeado, estadoCom(renomeado), 'simples'), 'conferido');
    // regime trocado: CSOSN deixa de valer
    assert.strictEqual(P.situacao(c, estadoCom(c), 'normal'), 'pendente');
});

test('assinatura estavel independente da ordem das chaves', () => {
    const a = { id: 'cortina', ncm: '63039200', unidade: 'UN', ipi: { aliq: '', usa: false, cst: '', enq: '' }, descricao: 'x' };
    const b = { descricao: 'x', ipi: { usa: false, cst: '', enq: '', aliq: '' }, unidade: 'UN', ncm: '63039200', id: 'cortina' };
    assert.strictEqual(P.assinatura(a), P.assinatura(b));
    assert.notStrictEqual(P.assinatura(a), P.assinatura(Object.assign({}, a, { ncm: '63039100' })));
});

test('conferir lanca erro quando ha pendencias e estado/regime foram informados', () => {
    const vazio = P.normalizarItem({ id: 'cortina' });
    assert.throws(() => P.conferir(vazio, 'Ana', new Date(), estadoCom(vazio), 'simples'), /pendências/);
    const ok = completo();
    assert.strictEqual(P.conferir(ok, 'Ana', new Date(), estadoCom(ok), 'simples').conferido.por, 'Ana');
});

test('salvarItem substitui por id e mantem conferido', () => {
    const c = P.conferir(completo(), 'Ana', new Date('2026-12-17T12:00:00Z'));
    const e = P.salvarItem(estadoCom(completo()), c);
    assert.strictEqual(e.itens.length, 1);
    const e2 = P.salvarItem(e, Object.assign({}, c, { ncm: '63039100' }));
    assert.strictEqual(e2.itens.length, 1);
    assert.ok(e2.itens[0].conferido);
    assert.strictEqual(P.situacao(e2.itens[0], e2, 'simples'), 'falta_conferir');
});

test('novoAvulso e excluir', () => {
    const e0 = estadoCom({ id: 'cortina' }, { id: 'av:2' });
    const n = P.novoAvulso(e0, ' Trilho ');
    assert.strictEqual(n.id, 'av:3');
    assert.strictEqual(n.tipo, 'avulso');
    assert.strictEqual(n.nome, 'Trilho');
    assert.strictEqual(n.descricao, 'Trilho');
    assert.strictEqual(P.novoAvulso(estadoCom({ id: 'cortina' }), 'A').id, 'av:1');
    assert.strictEqual(P.excluir(e0, 'cortina').itens.length, 2);
    assert.strictEqual(P.excluir(estadoCom({ id: 'pers:ROLO' }), 'pers:ROLO').itens.length, 1);
    const e = estadoCom({ id: 'cortina' }, { id: 'av:1', tipo: 'avulso' }, { id: 'pers:ROLO', tipo: 'persiana', usa_produto: 'av:1' });
    const r = P.excluir(e, 'av:1');
    assert.deepStrictEqual(r.itens.map(i => i.id), ['cortina', 'pers:ROLO']);
    assert.strictEqual(r.itens[1].usa_produto, '');
});

test('ordenar: cortina, persianas, avulsos', () => {
    const r = P.ordenar([{ id: 'av:2', nome: 'Zebra' }, { id: 'pers:B', nome: 'Persiana B' }, { id: 'av:1', nome: 'Ábaco' },
        { id: 'cortina', nome: 'Cortina sob medida' }, { id: 'pers:A', nome: 'Persiana A' }]);
    assert.deepStrictEqual(r.map(i => i.id), ['cortina', 'pers:A', 'pers:B', 'av:1', 'av:2']);
});

test('produtoDoAmbiente', () => {
    const rolo = completo({ id: 'pers:ROLO', tipo: 'persiana', nome: 'Persiana Rolô' });
    const romana = P.normalizarItem({ id: 'pers:ROMANA', tipo: 'persiana', usa_produto: 'pers:ROLO' });
    const e = estadoCom({ id: 'cortina', tipo: 'cortina' }, rolo, romana);
    assert.strictEqual(P.produtoDoAmbiente(e, {}).id, 'cortina');
    assert.strictEqual(P.produtoDoAmbiente(e, { produto_tipo: 'cortina' }).id, 'cortina');
    assert.strictEqual(P.produtoDoAmbiente(e, { produto_tipo: 'persiana', persiana: { modelo: 'rolô' } }).id, 'pers:ROLO');
    assert.strictEqual(P.produtoDoAmbiente(e, { produto_tipo: 'persiana', persiana: { modelo: 'Romana' } }).id, 'pers:ROLO');
    assert.strictEqual(P.produtoDoAmbiente(e, { produto_tipo: 'persiana', persiana: { modelo: 'Inexistente' } }), null);
    assert.strictEqual(P.produtoDoAmbiente(e, { produto_tipo: 'persiana' }), null);
});

test('produtoDoMaterial', () => {
    const e = estadoCom({ id: 'cortina' }, { id: 'av:1', tipo: 'avulso', material_id: 'm7' });
    assert.strictEqual(P.produtoDoMaterial(e, 'm7').id, 'av:1');
    assert.strictEqual(P.produtoDoMaterial(e, 'm9'), null);
    assert.strictEqual(P.produtoDoMaterial(e, ''), null);
});

test('resumo', () => {
    const ok = P.conferir(completo(), 'Ana', new Date());
    const falta = completo({ id: 'av:1', tipo: 'avulso', nome: 'A' });
    const pend = P.normalizarItem({ id: 'av:2', tipo: 'avulso', nome: 'B' });
    const e = estadoCom(ok, falta, pend);
    assert.deepStrictEqual(P.resumo(e, 'simples'), { total: 3, pendentes: 1, falta_conferir: 1, conferidos: 1 });
    assert.deepStrictEqual(P.resumo({ itens: [] }, 'simples'), { total: 0, pendentes: 0, falta_conferir: 0, conferidos: 0 });
});

test('cAtivSN: o Simples (CRT 1 e 2) exige o codigo; regime normal e MEI nao exigem; codigo fora da tabela e recusado', () => {
    const e = estadoCom(completo());
    const sem = completo({ cativ_sn: '' });
    assert.ok(P.pendencias(sem, e, 'simples').some(m => /cAtivSN/.test(m)));
    assert.ok(P.pendencias(sem, e, 'simples_excesso').some(m => /cAtivSN/.test(m)));
    assert.deepStrictEqual(P.pendencias(sem, e, 'mei'), []);
    assert.deepStrictEqual(P.pendencias(aplicar(sem, { icms_cod: '00', mod_bc: '3', icms_aliq: '18' }), e, 'normal'), []);
    assert.deepStrictEqual(P.pendencias(completo({ cativ_sn: '90' }), e, 'simples'), []);
    assert.ok(P.pendencias(completo({ cativ_sn: '07' }), e, 'simples').some(m => /cAtivSN/.test(m)));
    assert.ok(P.pendencias(completo({ cativ_sn: '07' }), e, 'normal').some(m => /tabela oficial/.test(m)));
    assert.deepStrictEqual(P.CATIV_SN.map(o => o.v), ['01', '02', '03', '04', '90']);
});

test('cAtivSN entra na assinatura: mudar o codigo desfaz a conferencia', () => {
    const e = estadoCom(completo());
    const c = P.conferir(completo(), 'Ana', new Date('2026-12-17T10:00:00Z'), e, 'simples');
    assert.strictEqual(P.situacao(c, estadoCom(c), 'simples'), 'conferido');
    const mudou = Object.assign({}, c, { cativ_sn: '02' });
    assert.strictEqual(P.situacao(mudou, estadoCom(mudou), 'simples'), 'falta_conferir');
});

// ---------------------------------------------------------------- modelo em blocos (NF-e parte 2a, Task 2)
// literais gerados pelo codigo de main (f73edaf) para estes itens: a conferencia do contador nao pode se perder
const FIXTURE = { id: 'a', descricao: 'Cortina', unidade: 'UN', unidade_trib: 'UN', ncm: '63039200', origem: '0', cfop_interno: '5102', cfop_externo: '6102',
    ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01', pis_cst: '01', pis_aliq: '1,65', cofins_cst: '03', cofins_aliq: '0,5',
    ipi: { usa: true, cst: '50', enq: '999', aliq: '10' } };
const SIG_CST20 = 'descricao=Cortina|unidade=UN|unidade_trib=UN|ncm=63039200|cest=|origem=0|cfop_interno=5102|cfop_externo=6102|icms_cod=20|icms_aliq=18|icms_red_bc=50|cred_sn=|ipi.usa=true|ipi.cst=50|ipi.enq=999|ipi.aliq=10|pis_cst=01|pis_aliq=1,65|cofins_cst=03|cofins_aliq=0,5|ibscbs_cst=000|cclasstrib=000001|cativ_sn=01|usa_produto=';
const SIG_CSOSN101 = 'descricao=Cortina|unidade=UN|unidade_trib=UN|ncm=63039200|cest=|origem=0|cfop_interno=5102|cfop_externo=6102|icms_cod=101|icms_aliq=|icms_red_bc=|cred_sn=2,5|ipi.usa=true|ipi.cst=50|ipi.enq=999|ipi.aliq=10|pis_cst=01|pis_aliq=1,65|cofins_cst=03|cofins_aliq=0,5|ibscbs_cst=000|cclasstrib=000001|cativ_sn=01|usa_produto=';
const f20 = () => Object.assign({}, FIXTURE, { icms_cod: '20', icms_aliq: '18', icms_red_bc: '50' });
const f101 = () => Object.assign({}, FIXTURE, { icms_cod: '101', cred_sn: '2,5' });
const novo20 = () => P.normalizarItem(f20());

test('migração: item plano antigo vira blocos', () => {
    const n = P.normalizarItem({ id: 'a', icms_cod: '00', icms_aliq: '18', icms_red_bc: '5', cred_sn: '2', pis_cst: '03', pis_aliq: '0,5', cofins_cst: '01', cofins_aliq: '3' });
    assert.strictEqual(n.icms.cod, '00');
    assert.strictEqual(n.icms.p_icms, '18');
    assert.strictEqual(n.icms.p_red_bc, '5');
    assert.strictEqual(n.icms.p_cred_sn, '2');
    assert.strictEqual(n.pis.v_aliq_prod, '0,5');
    assert.strictEqual(n.pis.aliq, '');
    assert.strictEqual(n.cofins.aliq, '3');
    assert.strictEqual(n.cofins.v_aliq_prod, '');
    ['icms_cod', 'icms_aliq', 'icms_red_bc', 'cred_sn', 'pis_cst', 'pis_aliq', 'cofins_cst', 'cofins_aliq'].forEach(k => assert.ok(!(k in n), k));
    assert.deepStrictEqual(n.icms_inter, P.blocoVazio());
    assert.deepStrictEqual(n.icms_uf, {});
});

test('bloco novo existente vale; campo plano legado so entra sem bloco', () => {
    const n = P.normalizarItem({ id: 'a', icms_cod: '99', icms: { cod: '00', p_fcp: '2', ipi_na_base: true, gcred: [{ codigo: '123456', p: '1' }] } });
    assert.strictEqual(n.icms.cod, '00');
    assert.strictEqual(n.icms.p_fcp, '2');
    assert.strictEqual(n.icms.ipi_na_base, true);
    assert.deepStrictEqual(n.icms.gcred, [{ codigo: '123456', p: '1' }]);
});

test('blocoVazio traz todos os campos do modelo (mapa de grupos + cod, cbenef, DIFAL, ipi_na_base, gcred)', () => {
    const b = P.blocoVazio();
    const NG = require('../js/nfe-grupos-core.js');
    NG.CAMPOS_BLOCO.forEach(c => assert.strictEqual(b[c.campo], '', c.campo));
    ['cod', 'cbenef', 'p_icms_uf_dest', 'p_fcp_uf_dest', 'p_icms_inter', 'difal_base'].forEach(k => assert.strictEqual(b[k], '', k));
    assert.strictEqual(b.ipi_na_base, false);
    assert.deepStrictEqual(b.gcred, []);
    const n = P.normalizarItem({ id: 'a' });
    assert.deepStrictEqual(n.pis, { cst: '', tipo: '', aliq: '', v_aliq_prod: '', excluir_icms: false, st: { usa: false, tipo: '', aliq: '', v_aliq_prod: '', ind_soma: '' } });
    assert.deepStrictEqual(n.nve, []);
});

test('assinatura idêntica à de hoje sem campo novo (CST 20 e CSOSN 101)', () => {
    assert.strictEqual(P.assinatura(f20()), SIG_CST20);
    assert.strictEqual(P.assinatura(f101()), SIG_CSOSN101);
    assert.strictEqual(P.assinatura(novo20()), SIG_CST20);       // item ja normalizado (modelo novo) gera a mesma
});

test('assinatura: campo novo entra só quando preenchido', () => {
    const com = (mut) => { const i = novo20(); mut(i); return P.assinatura(i); };
    assert.strictEqual(com(i => { i.icms.p_fcp = '2'; }), SIG_CST20 + '|icms.p_fcp=2');
    assert.strictEqual(com(i => { i.gtin = '7891234567895'; }), SIG_CST20 + '|gtin=7891234567895');
    assert.strictEqual(com(i => { i.icms_uf.SP = Object.assign(P.blocoVazio(), { cod: '00' }); }), SIG_CST20 + '|icms_uf.SP.cod=00');
    assert.strictEqual(com(i => { i.ipi.tipo = 'aliq'; }), SIG_CST20 + '|ipi.tipo=aliq');
    assert.strictEqual(com(i => { i.icms.ipi_na_base = true; }), SIG_CST20 + '|icms.ipi_na_base=true');
    assert.strictEqual(com(i => { i.icms.ipi_na_base = false; }), SIG_CST20);
    assert.strictEqual(com(i => { i.pis.excluir_icms = true; }), SIG_CST20 + '|pis.excluir_icms=true');
    assert.strictEqual(com(i => { i.cofins.st.usa = true; i.cofins.st.tipo = 'aliq'; }), SIG_CST20 + '|cofins.st.usa=true|cofins.st.tipo=aliq');
    // ordem fixa: item, bloco interno, inter, UFs em ordem alfabetica, ipi, pis, cofins
    assert.strictEqual(com(i => {
        i.icms_uf.SP = Object.assign(P.blocoVazio(), { cod: '00' }); i.icms_uf.MG = Object.assign(P.blocoVazio(), { cod: '10' });
        i.icms_inter.cod = '00'; i.icms.p_fcp = '2'; i.gtin = 'X'; i.nve = ['AA0001', 'BB0002'];
    }), SIG_CST20 + '|gtin=X|nve=AA0001,BB0002|icms.p_fcp=2|icms_inter.cod=00|icms_uf.MG.cod=10|icms_uf.SP.cod=00');
});

test('normalizarItem descarta chave desconhecida e limita nve a 8 e gcred a 4', () => {
    const nve = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', ''];
    const g = [1, 2, 3, 4, 5].map(k => ({ codigo: 'C' + k, p: String(k), lixo: 1 }));
    const n = P.normalizarItem({ id: 'a', nve, lixo: 'x', icms: { cod: '00', lixo: 'y', gcred: g }, icms_uf: { sp: { cod: '00' }, SP: { cod: '10', lixo: 1 } }, ipi: { usa: true, lixo: 1 } });
    assert.ok(!('lixo' in n) && !('lixo' in n.icms) && !('lixo' in n.ipi) && !('lixo' in n.icms_uf.SP));
    assert.deepStrictEqual(Object.keys(n.icms_uf), ['SP']);
    assert.strictEqual(n.nve.length, 8);
    assert.strictEqual(n.icms.gcred.length, 4);
    assert.deepStrictEqual(n.icms.gcred[0], { codigo: 'C1', p: '1' });
});

test('item migrado conferido antes continua conferido (assinatura estavel)', () => {
    const e = estadoCom(P.normalizarItem(f101()));
    const antigo = Object.assign({}, f101(), { conferido: { por: 'ana', em: '2026-12-01T10:00:00.000Z', assinatura: SIG_CSOSN101 } });
    assert.strictEqual(P.situacao(antigo, estadoCom(antigo), 'simples'), 'conferido');
    assert.ok(e);
});

// ---------------------------------------------------------------- validacao por grupo (NF-e parte 2a, Task 3)
const detalhe = (item, regime) => P.pendenciasDetalhe(item, estadoCom(item), regime || 'normal');
const msgs = (item, regime) => detalhe(item, regime).map(x => x.mensagem);
const comIcms = (bloco, extra) => { const i = completo(extra); i.icms = Object.assign(P.blocoVazio(), bloco); return i; };

test('pendenciasDetalhe: pendencias() sao as mensagens; codigos estruturados e CODIGOS_TABELA', () => {
    const i = completo({ ncm: '11112222', cfop_interno: '5999' });
    const d = P.pendenciasDetalhe(i, estadoCom(i), 'simples');
    assert.deepStrictEqual(d.map(x => x.mensagem), P.pendencias(i, estadoCom(i), 'simples'));
    assert.ok(d.every(x => typeof x.codigo === 'string' && typeof x.campo === 'string' && typeof x.mensagem === 'string'));
    assert.strictEqual(d.find(x => x.campo === 'ncm').codigo, 'codigo_inexistente');
    assert.strictEqual(completo({ ncm: '99999999' }) && P.pendenciasDetalhe(completo({ ncm: '99999999' }), estadoCom(completo()), 'simples')[0].codigo, 'codigo_fora_de_vigencia');
    assert.deepStrictEqual(P.CODIGOS_TABELA, ['codigo_inexistente', 'codigo_fora_de_vigencia', 'cst_cclasstrib_incompativel', 'cclasstrib_fora_da_nfe']);
    const v = completo({ ibscbs_cst: '410', cclasstrib: '000001' });
    assert.strictEqual(P.pendenciasDetalhe(v, estadoCom(v), 'normal').find(x => /não pertence/.test(x.mensagem)).codigo, 'cst_cclasstrib_incompativel');
    assert.strictEqual(P.pendenciasDetalhe(completo({ ibscbs_cst: '200', cclasstrib: '200001' }), estadoCom(completo()), 'normal').find(x => /NF-e/.test(x.mensagem)).codigo, 'cclasstrib_fora_da_nfe');
    assert.strictEqual(P.pendenciasDetalhe(completo(), estadoCom(completo()), '')[0].codigo, 'regime');
    assert.strictEqual(P.pendenciasDetalhe(completo({ usa_produto: 'x' }), estadoCom(completo()), 'normal')[0].codigo, 'vinculo');
});

test('ICMS00: modBC obrigatorio; pFCP sozinho vale; zero em campo Opc e pendencia', () => {
    const base = { cod: '00', p_icms: '18' };
    let d = detalhe(comIcms(base));
    assert.deepStrictEqual(d.map(x => [x.codigo, x.mensagem]), [['campo_obrigatorio', 'ICMS: informe a modalidade da base de cálculo (modBC).']]);
    assert.deepStrictEqual(msgs(comIcms(Object.assign({ mod_bc: '3' }, base))), []);
    assert.deepStrictEqual(msgs(comIcms(Object.assign({ mod_bc: '3', p_fcp: '2' }, base))), []);
    d = detalhe(comIcms(Object.assign({ mod_bc: '3', p_fcp: '0' }, base)));
    assert.deepStrictEqual(d.map(x => [x.codigo, x.mensagem]), [['zero_nao_permitido', 'ICMS: o percentual do FCP (pFCP) não pode ser 0; deixe em branco se não se aplica.']]);
    assert.ok(msgs(comIcms({ cod: '00', mod_bc: '3', p_icms: '18', p_fcp: 'x' })).some(m => /\(pFCP\) deve ser um número de 0 a 100/.test(m)));
    assert.ok(msgs(comIcms({ cod: '00', mod_bc: '9', p_icms: '18' })).some(m => /\(modBC\)/.test(m)));
    // modBC 0 e 1 pedem os campos que alimentam o vBC
    assert.ok(msgs(comIcms({ cod: '00', mod_bc: '0', p_icms: '18' })).includes('ICMS: informe a margem de valor agregado do ICMS próprio.'));
    assert.ok(msgs(comIcms({ cod: '00', mod_bc: '1', p_icms: '18' })).includes('ICMS: informe o valor de pauta ou preço tabelado máximo, por unidade.'));
});

test('ICMS10 e ST: modBCST, pMVAST quando modBCST 4, zero em pRedBCST; CST 30 e CSOSN 201 pedem o ICMS proprio', () => {
    const b10 = { cod: '10', mod_bc: '3', p_icms: '18' };
    assert.ok(msgs(comIcms(b10)).includes('ICMS: informe a modalidade da base de cálculo do ST (modBCST).'));
    const st = Object.assign({ mod_bc_st: '4', p_icms_st: '18' }, b10);
    assert.deepStrictEqual(msgs(comIcms(st)), ['ICMS: informe a margem de valor agregado do ST (pMVAST).']);
    assert.deepStrictEqual(msgs(comIcms(Object.assign({ p_mva_st: '40' }, st))), []);
    const z = detalhe(comIcms(Object.assign({ p_mva_st: '40', p_red_bc_st: '0' }, st)));
    assert.deepStrictEqual(z.map(x => x.codigo), ['zero_nao_permitido']);
    assert.match(z[0].mensagem, /\(pRedBCST\) não pode ser 0/);
    assert.ok(msgs(comIcms({ cod: '30', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' })).includes('ICMS: informe o ICMS próprio usado para deduzir do ST (alíquota).'));
    assert.deepStrictEqual(msgs(comIcms({ cod: '30', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18', p_icms_proprio_st: '12' })), []);
    const sn = completo({ icms_cod: '201', cred_sn: '1,5' }); sn.icms.mod_bc_st = '4'; sn.icms.p_mva_st = '40'; sn.icms.p_icms_st = '18';
    assert.ok(msgs(sn, 'simples').includes('ICMS: informe o ICMS próprio usado para deduzir do ST (alíquota).'));
    sn.icms.p_icms_proprio_st = '12';
    assert.deepStrictEqual(msgs(sn, 'simples'), []);
});

test('desoneracao: conjunto, motivo fora do subconjunto do grupo (ruling B)', () => {
    const d = detalhe(comIcms({ cod: '40', p_des: '12' }));
    assert.ok(d.some(x => x.codigo === 'conjunto_incompleto' && x.mensagem === 'ICMS: o percentual da desoneração exige o motivo da desoneração (motDesICMS); preencha os dois ou deixe os dois em branco.'));
    const f = detalhe(comIcms({ cod: '40', p_des: '12', mot_des: '2', base_des: 'operacao', formula_des: 'fora' }));
    assert.deepStrictEqual(f.map(x => [x.codigo, x.mensagem]), [['formato', 'ICMS: motivo da desoneração 2 não é aceito no CST 40.']]);
    assert.deepStrictEqual(msgs(comIcms({ cod: '40', p_des: '12', mot_des: '1', base_des: 'operacao', formula_des: 'fora' })), []);
    assert.deepStrictEqual(msgs(comIcms({ cod: '40' })), []);
});

test('ICMS90: conjunto externo (so a aliquota pede o modBC); vazio total vale', () => {
    assert.deepStrictEqual(msgs(comIcms({ cod: '90' })), []);
    const d = detalhe(comIcms({ cod: '90', p_icms: '18' }));
    assert.deepStrictEqual(d.map(x => x.codigo), ['conjunto_incompleto']);
    assert.match(d[0].mensagem, /\(modBC\)/);
    assert.deepStrictEqual(msgs(comIcms({ cod: '90', p_icms: '18', mod_bc: '3' })), []);
    // vICMSSubstituto (min 0) nao e exigido no CST 60
    assert.deepStrictEqual(msgs(comIcms({ cod: '60', v_bc_st_ret_un: '10', p_st: '18', v_icms_st_ret_un: '1,8' })), []);
    assert.ok(msgs(comIcms({ cod: '60', v_bc_st_ret_un: '10' })).some(m => /exige/.test(m)));
    // SN900: pMVAST dependente (modBCST 4) dentro do conjunto
    const sn = completo({ icms_cod: '900' }); sn.icms.mod_bc_st = '4'; sn.icms.p_icms_st = '18';
    assert.ok(msgs(sn, 'simples').some(m => /\(pMVAST\)/.test(m)));
});

test('grupo especial: partilha (ICMSPart) pede ST e UF; so existe nos CST 10, 20 e 90', () => {
    assert.deepStrictEqual(msgs(comIcms({ cod: '00', mod_bc: '3', p_icms: '18', grupo_especial: 'part' })), ['ICMS: a partilha (ICMSPart) só existe nos CST 10, 20 e 90.']);
    const p = msgs(comIcms({ cod: '10', mod_bc: '3', p_icms: '18', grupo_especial: 'part' }));
    ['(pBCOp)', '(UFST)', '(modBCST)', '(pICMSST)'].forEach(tag => assert.ok(p.some(m => m.includes(tag)), tag));
    assert.deepStrictEqual(msgs(comIcms({ cod: '10', mod_bc: '3', p_icms: '18', grupo_especial: 'part', p_bc_op: '50', uf_st: 'SP', mod_bc_st: '6', p_icms_st: '18' })), []);
    assert.ok(msgs(comIcms({ cod: '10', mod_bc: '3', p_icms: '18', grupo_especial: 'part', p_bc_op: '50', uf_st: 'XX', mod_bc_st: '6', p_icms_st: '18' })).some(m => /\(UFST\)/.test(m)));
});

test('bloco por UF e interestadual: so valem preenchidos; exigem o CST', () => {
    const i = comIcms({ cod: '00', mod_bc: '3', p_icms: '18' });
    assert.deepStrictEqual(msgs(i), []);                                  // icms_inter vazio nao gera pendencia
    i.icms_uf = { SP: Object.assign(P.blocoVazio(), { p_icms: '12' }) };
    assert.deepStrictEqual(detalhe(i).map(x => [x.codigo, x.campo, x.mensagem]), [['campo_obrigatorio', 'icms_uf.SP.cod', 'ICMS para SP: escolha o CST do ICMS.']]);
    i.icms_uf.SP.cod = '00'; i.icms_uf.SP.mod_bc = '3';
    assert.deepStrictEqual(msgs(i), []);
    i.icms_inter = Object.assign(P.blocoVazio(), { cod: '99', p_icms: '12' });
    assert.ok(msgs(i).some(m => /^CST do ICMS interestadual 99 não existe/.test(m)));
    i.icms_inter.cod = '00';
    assert.ok(msgs(i).includes('ICMS interestadual: informe a modalidade da base de cálculo (modBC).'));
});

test('DIFAL, cbenef e gcred: so formato', () => {
    const b = { cod: '00', mod_bc: '3', p_icms: '18' };
    assert.deepStrictEqual(msgs(comIcms(Object.assign({ p_icms_uf_dest: '18', p_fcp_uf_dest: '2', p_icms_inter: '12', difal_base: 'dupla', cbenef: 'SEM CBENEF' }, b))), []);
    assert.ok(msgs(comIcms(Object.assign({ p_icms_inter: '10' }, b))).some(m => /\(pICMSInter\)/.test(m)));
    assert.deepStrictEqual(msgs(comIcms(Object.assign({ p_fcp_uf_dest: '0', p_icms_uf_dest: '18', p_icms_inter: '12', difal_base: 'dupla' }, b))), []);   // pFCPUFDest e TDec_0302a04 (nao Opc): zero vale
    const vazia = comIcms(b); vazia.icms_inter = Object.assign(P.blocoVazio(), { gcred: [{ codigo: '', p: '' }] });
    assert.deepStrictEqual(msgs(vazia), []);   // linha de gcred em branco nao torna o bloco usado
    assert.ok(msgs(comIcms(Object.assign({ difal_base: 'x' }, b))).some(m => /DIFAL/.test(m)));
    const d = detalhe(comIcms(Object.assign({ cbenef: 'ABC' }, b)));
    assert.deepStrictEqual(d.map(x => x.codigo), ['formato']);
    assert.deepStrictEqual(msgs(comIcms(Object.assign({ cbenef: 'AB123456' }, b))), []);
    const g = comIcms(b); g.icms.gcred = [{ codigo: 'ABC', p: '2' }];
    assert.ok(msgs(g).some(m => /\(cCredPresumido\) deve ter 8 ou 10/.test(m)));
    g.icms.gcred = [{ codigo: 'AB123456', p: '2' }];
    assert.deepStrictEqual(msgs(g), []);
});

test('det/prod: fator, GTIN, NVE, EX TIPI, escala, cBenef', () => {
    const u = completo({ unidade_trib: 'M2', unidade: 'UN' });
    const d = P.pendenciasDetalhe(u, estadoCom(u), 'simples');
    assert.deepStrictEqual(d.map(x => [x.codigo, x.mensagem]), [['fator_trib', 'Informe o fator de conversão da unidade tributável (quantas M2 há em 1 UN).']]);
    u.fator_trib = '2,5';
    assert.deepStrictEqual(P.pendencias(u, estadoCom(u), 'simples'), []);
    const um = (extra) => P.pendenciasDetalhe(Object.assign(completo(), extra), estadoCom(completo()), 'simples');
    assert.strictEqual(um({ gtin: '123' })[0].codigo, 'formato');
    ['12345678', '123456789012', '1234567890123', '12345678901234'].forEach(g => assert.deepStrictEqual(um({ gtin: g }), []));
    assert.strictEqual(um({ nve: ['AB12'] })[0].codigo, 'formato');
    assert.deepStrictEqual(um({ nve: ['AB1234'] }), []);
    assert.strictEqual(um({ extipi: '1' })[0].codigo, 'formato');
    assert.deepStrictEqual(um({ extipi: '01' }), []);
    assert.deepStrictEqual(um({ ind_escala: 'S' }).map(x => x.mensagem), ['CEST: informe o CEST para usar indicador de escala e CNPJ do fabricante.']);
    assert.deepStrictEqual(um({ ind_escala: 'S', cest: '1234567', cnpj_fab: '12345678000195' }), []);
    assert.deepStrictEqual(um({ cnpj_fab: '123', cest: '1234567' }).map(x => x.codigo), ['formato']);
});

test('tabelasDoItem: so as tabelas dos campos usados; tabelasDoRegime traz as duas de ICMS', () => {
    ['simples', 'normal'].forEach(r => ['csosn', 'cst_icms', 'mod_bc', 'mot_des_icms'].forEach(n => assert.ok(P.tabelasDoRegime(r).includes(n), n)));
    const i = comIcms({ cod: '00', mod_bc: '3', p_icms: '18' });
    assert.deepStrictEqual(P.tabelasDoItem(i, 'normal'), ['ncm', 'cfop', 'origem', 'cst_icms', 'mod_bc', 'cst_pis_cofins', 'cst_ibscbs', 'cclasstrib']);
    const j = comIcms({ cod: '10', mod_bc: '3', mod_bc_st: '4', mot_des: '3' });
    const t = P.tabelasDoItem(j, 'normal');
    ['mod_bc', 'mod_bc_st', 'mot_des_icms'].forEach(n => assert.ok(t.includes(n), n));
    assert.ok(!P.tabelasDoItem(comIcms({ cod: '40' }), 'normal').includes('mod_bc'));
});

test('I4: desoneracao do ST tem formula propria (formula_des_st), exigida quando ha percentual ou motivo do ST', () => {
    const b10 = { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '6', p_icms_st: '18' };
    const so = { p_des_st: '10', mot_des_st: '9' };
    assert.ok(msgs(comIcms(Object.assign({}, b10, so))).some(m => /fórmula da desoneração do ST/.test(m)));
    assert.deepStrictEqual(msgs(comIcms(Object.assign({ formula_des_st: 'fora' }, b10, so))), []);
    assert.deepStrictEqual(msgs(comIcms(Object.assign({ formula_des_st: 'dentro' }, b10, so))), []);
    assert.ok(msgs(comIcms(Object.assign({ formula_des_st: 'x' }, b10, so))).some(m => /valor inválido/.test(m)));
    // CST 70: so a desoneracao do ST, sem a propria (formula_des fica vazia e nao e exigida)
    const b70 = { cod: '70', mod_bc: '3', p_icms: '18', p_red_bc: '10', mod_bc_st: '6', p_icms_st: '18', p_des_st: '10', mot_des_st: '9', formula_des_st: 'fora' };
    assert.deepStrictEqual(msgs(comIcms(b70)), []);
    // a assinatura de quem nao preenche o campo novo nao muda
    const i = comIcms(b10);
    assert.ok(!P.assinatura(i).includes('formula_des_st'));
    i.icms.formula_des_st = 'fora';
    assert.ok(P.assinatura(i).includes('icms.formula_des_st=fora'));
});

test('I5: validacao e calculo concordam (modificadores sem modBC/pICMS, base reduzida sem vBC, por dentro com 100%, ad rem)', () => {
    // so p_fcp / p_red_bc / p_dif sem modalidade e aliquota: o calculo exige os dois, a validacao tambem
    let m = msgs(comIcms({ cod: '51', p_fcp: '2' }));
    assert.ok(m.includes('ICMS: informe a modalidade da base de cálculo (modBC).') && m.includes('ICMS: informe a alíquota do ICMS (pICMS).'), m.join('|'));
    m = msgs(comIcms({ cod: '90', p_red_bc: '10' }));
    assert.ok(m.some(x => /\(modBC\)/.test(x)) && m.some(x => /\(pICMS\)/.test(x)), m.join('|'));
    m = msgs(completo({ icms_cod: '900' }), 'simples');
    assert.deepStrictEqual(m, []);
    const sn = completo({ icms_cod: '900' }); sn.icms.p_red_bc = '10';
    m = msgs(sn, 'simples');
    assert.ok(m.some(x => /\(modBC\)/.test(x)) && m.some(x => /\(pICMS\)/.test(x)), m.join('|'));
    // ST usado (so a aliquota) pede modalidade e aliquota do ST
    const st = completo({ icms_cod: '900' }); st.icms.mod_bc = '3'; st.icms.p_icms = '18'; st.icms.p_fcp_st = '2';
    m = msgs(st, 'simples');
    assert.ok(m.some(x => /\(modBCST\)/.test(x)) && m.some(x => /\(pICMSST\)/.test(x)), m.join('|'));
    // CST 53: so o diferimento sem a alíquota ad rem
    assert.deepStrictEqual(msgs(comIcms({ cod: '53', p_dif_mono: '10' })), ['ICMS: informe a alíquota ad rem do ICMS, por unidade (adRemICMS).']);
    // base "parte reduzida" em grupo sem base de calculo do ICMS proprio
    m = msgs(comIcms({ cod: '40', p_des: '12', mot_des: '1', base_des: 'reduzida', formula_des: 'fora' }));
    assert.ok(m.some(x => /parte reduzida/.test(x)), m.join('|'));
    assert.deepStrictEqual(msgs(comIcms({ cod: '40', p_des: '12', mot_des: '1', base_des: 'operacao', formula_des: 'fora' })), []);
    // por dentro com 100%
    m = msgs(comIcms({ cod: '40', p_des: '100', mot_des: '1', base_des: 'operacao', formula_des: 'dentro' }));
    assert.deepStrictEqual(m, ['ICMS: a desoneração por dentro exige percentual menor que 100.']);
    assert.deepStrictEqual(msgs(comIcms({ cod: '40', p_des: '100', mot_des: '1', base_des: 'operacao', formula_des: 'fora' })), []);
    m = msgs(comIcms({ cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '6', p_icms_st: '18', p_des_st: '100', mot_des_st: '9', formula_des_st: 'dentro' }));
    assert.deepStrictEqual(m, ['ICMS: a desoneração do ST por dentro exige percentual menor que 100.']);
});

test('M2: DIFAL parcial e pendencia do produto (os tres campos andam juntos)', () => {
    const b = { cod: '00', mod_bc: '3', p_icms: '18' };
    const m = msgs(comIcms(Object.assign({ p_icms_uf_dest: '18' }, b)));
    assert.strictEqual(m.length, 2);
    assert.ok(m.some(x => /\(pICMSInter\)/.test(x)) && m.some(x => /base de cálculo do DIFAL/.test(x)));
    assert.deepStrictEqual(msgs(comIcms(Object.assign({ p_icms_uf_dest: '18', p_icms_inter: '12', difal_base: 'unica' }, b))), []);
    assert.deepStrictEqual(msgs(comIcms(b)), []);   // nenhum DIFAL: nao e pendencia do produto
});

test('M6: sem o NfeGruposCore o modelo do bloco falha alto (nao some campo da assinatura em silencio)', () => {
    const caminho = require.resolve('../js/nfe-grupos-core.js');
    const guardado = require.cache[caminho];
    const Module = require('module');
    const original = Module._load;
    delete require.cache[caminho];
    Module._load = function (req, ...r) { if (/nfe-grupos-core/.test(req)) throw new Error('modulo ausente'); return original.call(this, req, ...r); };
    try {
        assert.throws(() => P.blocoVazio(), /NfeGruposCore/);
    } finally { Module._load = original; require.cache[caminho] = guardado; }
});

// ---------------------------------------------------------------- bloco ibscbs (NF-e parte 2b, Task 2)
const ibs = (b, extra) => { const x = completo(extra); x.ibscbs = Object.assign(P.normalizarItem({}).ibscbs, b); return x; };
const ibsPend = (b, regime, data, extra) => P.pendenciasDetalhe(ibs(b, extra), estadoCom(completo()), regime || 'normal', data ? { data } : undefined).filter(x => /^ibscbs/.test(x.campo));
const cod = (b, regime, data) => ibsPend(b, regime, data).map(x => x.codigo);
const msg = (b, regime, data) => ibsPend(b, regime, data).map(x => x.mensagem);

test('ibscbs: migra campos planos e a assinatura antiga não muda', () => {
    const n = P.normalizarItem(f20());
    assert.strictEqual(n.ibscbs.cst, '000');
    assert.strictEqual(n.ibscbs.cclasstrib, '000001');
    assert.strictEqual(n.ibscbs_cst, undefined);
    assert.strictEqual(P.assinatura(f20()), SIG_CST20);
    assert.strictEqual(P.assinatura(f101()), SIG_CSOSN101);
    assert.strictEqual(P.assinatura(n), SIG_CST20);
    const salvo = P.normalizarItem(Object.assign({}, f20(), { ibscbs: { cst: '510', cclasstrib: '510001' } }));
    assert.strictEqual(salvo.ibscbs.cst, '510');
});

test('ibscbs: linha nova na assinatura só quando preenchida', () => {
    const a = P.normalizarItem(f20());
    a.ibscbs.p_cbs = '0';
    assert.ok(P.assinatura(a).endsWith('|ibscbs.p_cbs=0'));
    a.ibscbs.p_cbs = '';
    assert.strictEqual(P.assinatura(a), SIG_CST20);
    a.ibscbs.cred_pres.cond_sus = true;
    assert.ok(P.assinatura(a).endsWith('|ibscbs.cred_pres.cond_sus=true'));
});

test('ibscbs: Regime Normal exige CST e cClassTrib', () => {
    const vazio = { cst: '', cclasstrib: '' };
    assert.deepStrictEqual(ibsPend(vazio, 'normal').map(x => [x.codigo, x.mensagem]), [['campo_obrigatorio', 'IBS/CBS: informe o CST e o cClassTrib (obrigatórios no Regime Normal).']]);
    assert.deepStrictEqual(ibsPend(vazio, 'simples'), []);
    assert.deepStrictEqual(ibsPend(vazio, 'mei'), []);
    assert.strictEqual(P.situacao(ibs(vazio), estadoCom(completo()), 'normal'), 'pendente');
});

test('ibscbs: gDif exige os três percentuais', () => {
    const base = { cst: '510', cclasstrib: '510001', p_dif_ibs_uf: '1', p_dif_ibs_mun: '1', p_dif_cbs: '1' };
    assert.deepStrictEqual(ibsPend(base), []);
    assert.deepStrictEqual(msg(Object.assign({}, base, { p_dif_cbs: '' })), ['IBS/CBS: informe o percentual do diferimento da CBS (pDif).']);
    assert.deepStrictEqual(msg(Object.assign({}, base, { p_dif_ibs_uf: '' })), ['IBS/CBS: informe o percentual do diferimento do IBS UF (pDif).']);
    assert.deepStrictEqual(msg(Object.assign({}, base, { p_dif_ibs_mun: '' })), ['IBS/CBS: informe o percentual do diferimento do IBS municipal (pDif).']);
    assert.deepStrictEqual(cod(Object.assign({}, base, { p_dif_cbs: '' })), ['campo_obrigatorio']);
});

test('ibscbs: campos de diferimento num CST sem gDif', () => {
    const r = ibsPend({ cst: '000', cclasstrib: '000001', p_dif_cbs: '10' });
    assert.deepStrictEqual(r.map(x => [x.codigo, x.mensagem]), [['formato', 'IBS/CBS: o CST 000 não tem diferimento; apague o percentual do diferimento.']]);
});

test('ibscbs: tributação regular', () => {
    const b = { cst: '550', cclasstrib: '550001' };
    assert.deepStrictEqual(cod(b), ['campo_obrigatorio', 'campo_obrigatorio']);
    assert.deepStrictEqual(ibsPend(Object.assign({}, b, { reg_cst: '000', reg_cclasstrib: '000001' })), []);
    assert.deepStrictEqual(cod(Object.assign({}, b, { reg_cst: '000', reg_cclasstrib: '200030' })), ['cst_cclasstrib_incompativel']);
    const c620 = ibsPend(Object.assign({}, b, { reg_cst: '620', reg_cclasstrib: '620001' }));
    assert.deepStrictEqual(c620.map(x => [x.codigo, x.mensagem]), [['formato', 'IBS/CBS: o CST regular precisa ter o grupo gIBSCBS.']]);
    assert.deepStrictEqual(cod({ cst: '000', cclasstrib: '000001', reg_cst: '000' }), ['formato']);
});

test('ibscbs: crédito presumido', () => {
    const b = { cst: '000', cclasstrib: '000003' };
    const D = '2027-06-01';
    assert.deepStrictEqual(cod(b, 'normal', D), ['campo_obrigatorio']);
    const cp = o => Object.assign({}, b, { cred_pres: Object.assign({ cod: '', p_ibs: '', p_cbs: '', cond_sus: false, dec_pag: false }, o) });
    assert.deepStrictEqual(cod(cp({ cod: '99' }), 'normal', D), ['codigo_inexistente']);
    assert.deepStrictEqual(cod(cp({ cod: '05', p_cbs: '1' }), 'normal', D), []);
    assert.deepStrictEqual(cod(cp({ cod: '05', p_cbs: '1', p_ibs: '2' }), 'normal', D), ['formato']);
    assert.deepStrictEqual(cod(cp({ cod: '05' }), 'normal', D), ['campo_obrigatorio']);
    // 01 tem IBS e CBS e a declaracao (decPag)
    assert.deepStrictEqual(msg(cp({ cod: '01', p_ibs: '1', p_cbs: '1' }), 'normal', D), ['IBS/CBS: marque a declaração do crédito presumido (xDecPag).']);
    assert.deepStrictEqual(cod(cp({ cod: '01', p_ibs: '1', p_cbs: '1', dec_pag: true }), 'normal', D), []);
    // 07: so o IBS (a coluna da CBS vem em branco)
    assert.deepStrictEqual(cod(cp({ cod: '07', p_ibs: '1' }), 'normal', D), []);
    assert.deepStrictEqual(cod(cp({ cod: '05', p_cbs: '1' }), 'normal', '2026-06-01'), ['codigo_fora_de_vigencia']);
    // cClassTrib sem credito presumido
    assert.deepStrictEqual(cod({ cst: '000', cclasstrib: '000001', cred_pres: { cod: '05', p_ibs: '', p_cbs: '1', cond_sus: false, dec_pag: false } }, 'normal', D), ['formato']);
});

test('ibscbs: doação', () => {
    assert.deepStrictEqual(ibsPend({ cst: '410', cclasstrib: '410003' }), []);
    assert.deepStrictEqual(cod({ cst: '000', cclasstrib: '000003', ind_doacao: true, cred_pres: { cod: '', p_ibs: '', p_cbs: '', cond_sus: false, dec_pag: false } }, 'normal', '2027-06-01').filter(c => c === 'formato'), ['formato']);
    // 000001 tem ind_doacao 2: o contador pode marcar
    assert.deepStrictEqual(cod({ cst: '000', cclasstrib: '000001', ind_doacao: true }), []);
});

test('ibscbs: CST 620 não gerado', () => {
    const r = ibsPend({ cst: '620', cclasstrib: '620001' });
    assert.deepStrictEqual(r.map(x => [x.codigo, x.mensagem]), [['formato', 'o CST 620 do IBS/CBS ainda não é gerado no XML da NF-e; fale com o contador.']]);
    assert.strictEqual(P.gruposIbs('620', '620001').naoGerado, true);
    assert.strictEqual(P.gruposIbs('000', '000001').naoGerado, false);
});

test('ibscbs: percentuais', () => {
    const b = { cst: '000', cclasstrib: '000001' };
    assert.deepStrictEqual(cod(Object.assign({}, b, { p_cbs: '101' })), ['formato']);
    assert.deepStrictEqual(cod(Object.assign({}, b, { p_cbs: '1,23456' })), ['formato']);
    assert.deepStrictEqual(cod(Object.assign({}, b, { p_cbs: '1,2345', p_ibs_uf: '0', p_ibs_mun: '100' })), []);
});

test('ibscbs: gruposIbs lê as tabelas; sem tabela devolve nulos', () => {
    assert.deepStrictEqual(P.gruposIbs('510', '510001'), { gIBSCBS: true, gRed: false, gDif: true, tribRegular: false, credPres: false, doacao: '0', naoGerado: false, estornoCred: false, transfCred: false, ajusteCompet: false, credPresZfm: false });
    assert.strictEqual(P.gruposIbs('515', '515001').gRed, true);
    assert.strictEqual(P.gruposIbs('550', '550001').tribRegular, true);
    assert.strictEqual(P.gruposIbs('410', '410003').doacao, '1');
    assert.deepStrictEqual(P.gruposIbs('999', '999999'), { gIBSCBS: null, gRed: null, gDif: null, tribRegular: null, credPres: null, doacao: null, naoGerado: false, estornoCred: null, transfCred: null, ajusteCompet: null, credPresZfm: null });
    assert.deepStrictEqual(P.tabelasDoItem(ibs({ cst: '000', cclasstrib: '000003', cred_pres: { cod: '05' } }), 'normal').filter(n => n === 'ccredpres'), ['ccredpres']);
});

test('ibscbs: cClassTrib que exige grupo que não é gerado é "não gerado" (tabela inteira)', () => {
    const TCm = require('../js/tabelas-fiscais-core.js');
    const FLAGS = ['ind_gMonoPadrao', 'ind_gMonoReten', 'ind_gMonoRet', 'ind_gpBioDiferenca'];
    const linhas = require('../js/tabelas-fiscais/cclasstrib.js').itens.filter(x => TCm.indAtivo(x.ind_nfe));
    assert.ok(linhas.length > 100);
    let comFlag = 0;
    linhas.forEach(x => {
        const flag = FLAGS.some(k => x[k] === '1');
        if (flag) comFlag++;
        const G = P.gruposIbs(x.cst, x.codigo);
        if (flag) assert.strictEqual(G.naoGerado, true, x.codigo);
        else if (x.cst !== '620') assert.strictEqual(G.naoGerado, false, x.codigo);
        if (x.ind_gEstornoCred === '1') { assert.strictEqual(G.estornoCred, true, x.codigo); if (!flag && x.cst !== '620') assert.strictEqual(G.naoGerado, false, x.codigo); }
    });
    assert.strictEqual(comFlag, 5);   // 620001, 620002, 620004, 620005, 620006 (todos no CST 620)
    assert.deepStrictEqual(linhas.filter(x => FLAGS.some(k => x[k] === '1')).map(x => x.cst), ['620', '620', '620', '620', '620']);
    // linhas sinteticas fora do CST 620: so a flag do cClassTrib deve marcar "nao gerado" (o ramo do cClassTrib de gruposIbs)
    const base = TCm.obter('cclasstrib', '000001');
    const tabela = require('../js/tabelas-fiscais/cclasstrib.js');
    const semFlags = {}; FLAGS.forEach(k => { semFlags[k] = '0'; });
    const sinteticas = FLAGS.map((k, i) => Object.assign({}, base, semFlags, { codigo: '000' + (900 + i), cst: '000', [k]: '1' }))
        .concat([Object.assign({}, base, semFlags, { codigo: '000999', cst: '000' })]);
    TCm.registrar('cclasstrib', { meta: tabela.meta, itens: tabela.itens.concat(sinteticas) });
    try {
        FLAGS.forEach((k, i) => assert.strictEqual(P.gruposIbs('000', '000' + (900 + i)).naoGerado, true, k));
        assert.strictEqual(P.gruposIbs('000', '000999').naoGerado, false);
    } finally { TCm.registrar('cclasstrib', tabela.meta ? { meta: tabela.meta, itens: tabela.itens } : tabela); require('./tabelas-fiscais-teste.js').registrarTabelasDeTeste(); }
    ['800', '810', '811'].forEach(cst => linhas.filter(x => x.cst === cst).forEach(x => assert.strictEqual(P.gruposIbs(cst, x.codigo).naoGerado, false, x.codigo)));
    assert.strictEqual(P.gruposIbs('620', '620001').naoGerado, true);
    // zfm_tp
    const z = (cst, cc, zfm) => ibsPend({ cst, cclasstrib: cc, zfm_tp: zfm }).map(x => [x.codigo, x.mensagem]);
    assert.deepStrictEqual(z('810', '810001', ''), [['campo_obrigatorio', 'IBS/CBS: informe a classificação do crédito presumido da ZFM (tpCredPresIBSZFM: 0, 1, 2, 3 ou 4).']]);
    assert.deepStrictEqual(z('810', '810001', '5'), [['formato', 'IBS/CBS: a classificação do crédito presumido da ZFM (tpCredPresIBSZFM) deve ser 0, 1, 2, 3 ou 4.']]);
    assert.deepStrictEqual(z('810', '810001', '0'), []);
    assert.deepStrictEqual(z('000', '000001', '1'), [['formato', 'IBS/CBS: o CST 000 não tem crédito presumido da ZFM; apague a classificação (tpCredPresIBSZFM).']]);
});

test('gruposIbs: grupos da 3c1', () => {
    assert.strictEqual(P.gruposIbs('800', '800001').transfCred, true);
    assert.strictEqual(P.gruposIbs('800', '800001').naoGerado, false);
    assert.strictEqual(P.gruposIbs('811', '811002').ajusteCompet, true);
    assert.strictEqual(P.gruposIbs('810', '810001').credPresZfm, true);
    assert.strictEqual(P.gruposIbs('410', '410030').estornoCred, true);
    const g = P.gruposIbs('200', '200054');
    assert.strictEqual(g.gIBSCBS, true); assert.strictEqual(g.estornoCred, true);
    const v = P.gruposIbs('000', '000001');
    assert.deepStrictEqual([v.estornoCred, v.transfCred, v.ajusteCompet, v.credPresZfm], [false, false, false, false]);
    const n = P.gruposIbs('999', '999999');
    assert.deepStrictEqual([n.estornoCred, n.transfCred, n.ajusteCompet, n.credPresZfm], [null, null, null, null]);
});

test('gruposIbs: 620 continua não gerado', () => {
    assert.strictEqual(P.gruposIbs('620', '620001').naoGerado, true);
    assert.strictEqual(P.gruposIbs('620', '620003').naoGerado, true);
    assert.strictEqual(P.gruposIbs('620', '620007').naoGerado, true);
});

test('ibscbs: produtos 800/810/811 e estorno não são mais bloqueados', () => {
    [['800', '800001'], ['811', '811001'], ['200', '200054'], ['410', '410026'], ['410', '410030']].forEach(([cst, cc]) => assert.deepStrictEqual(ibsPend({ cst, cclasstrib: cc }), [], cc));
    assert.deepStrictEqual(ibsPend({ cst: '810', cclasstrib: '810001', zfm_tp: '1' }), []);
});

test('assinatura: zfm_tp só entra preenchido', () => {
    const mk = zfm => Object.assign({}, f20(), { ibscbs: Object.assign(P.normalizarItem({}).ibscbs, { cst: '000', cclasstrib: '000001', zfm_tp: zfm }) });
    assert.strictEqual(P.assinatura(mk('')), SIG_CST20);
    assert.notStrictEqual(P.assinatura(mk('1')), SIG_CST20);
});

test('normalizarIbs: zfm_tp', () => {
    assert.strictEqual(P.normalizarItem(f20()).ibscbs.zfm_tp, '');
    assert.strictEqual(P.normalizarItem({ ibscbs: { cst: '810', cclasstrib: '810001', zfm_tp: '2' } }).ibscbs.zfm_tp, '2');
    assert.strictEqual(P.normalizarItem({ ibscbs: { cst: '810', zfm_tp: {} } }).ibscbs.zfm_tp, '');
    assert.deepStrictEqual(P.TP_CRED_PRES_ZFM(), ['0', '1', '2', '3', '4']);
});

test('tabelasDoRegime inclui ccredpres (a nota e a empresa carregam só estas)', () => {
    ['normal', 'simples', 'mei'].forEach(r => assert.ok(P.tabelasDoRegime(r).includes('ccredpres'), r));
    const it = ibs({ cst: '000', cclasstrib: '000003', cred_pres: { cod: '05' } });
    const no = P.tabelasDoRegime('normal');
    P.tabelasDoItem(it, 'normal').filter(n => n !== 'uf').forEach(n => assert.ok(no.includes(n), n));
});

// ---------------------------------------------------------------- NF-e 3b: bloco de ICMS para o exterior
test('icms_exterior: item novo tem bloco vazio e não usado', () => {
    const n = P.normalizarItem({ id: 'a' });
    assert.deepStrictEqual(n.icms_exterior, P.blocoVazio());
    assert.deepStrictEqual(P.blocosDoItem(n).map(b => b.campo), ['icms']);
});

test('icms_exterior: DIFAL é limpo na normalização', () => {
    const n = P.normalizarItem({ id: 'a', icms_exterior: { cod: '41', p_icms_inter: '12', p_icms_uf_dest: '18', p_fcp_uf_dest: '2', difal_base: 'unica', cbenef: 'SEM CBENEF' } });
    assert.strictEqual(n.icms_exterior.cod, '41');
    assert.strictEqual(n.icms_exterior.cbenef, 'SEM CBENEF');
    ['p_icms_uf_dest', 'p_fcp_uf_dest', 'p_icms_inter', 'difal_base'].forEach(k => assert.strictEqual(n.icms_exterior[k], '', k));
});

test('blocosDoItem: exterior só quando preenchido', () => {
    const i = novo20();
    assert.strictEqual(P.blocosDoItem(i).length, 1);
    i.icms_exterior.cod = '41';
    const bl = P.blocosDoItem(i);
    assert.strictEqual(bl.length, 2);
    assert.deepStrictEqual([bl[1].secao, bl[1].campo, bl[1].interno], ['ICMS para o exterior', 'icms_exterior', false]);
});

test('assinatura: sem icms_exterior é igual a antes', () => {
    assert.strictEqual(P.assinatura(f20()), SIG_CST20);
    const i = novo20();
    i.icms_inter.cod = '00';
    i.icms_exterior.cod = '41';
    assert.strictEqual(P.assinatura(i), SIG_CST20 + '|icms_inter.cod=00|icms_exterior.cod=41');
    const j = novo20(); j.icms_uf.SP = Object.assign(P.blocoVazio(), { cod: '00' }); j.icms_exterior.cod = '41';
    assert.strictEqual(P.assinatura(j), SIG_CST20 + '|icms_uf.SP.cod=00|icms_exterior.cod=41'.replace('|icms_uf.SP.cod=00|icms_exterior.cod=41', '|icms_exterior.cod=41|icms_uf.SP.cod=00'));
    const conf = P.normalizarItem(Object.assign(f20(), { conferido: { por: 'x', em: '2026-01-01', assinatura: SIG_CST20 } }));
    assert.strictEqual(conf.conferido.assinatura, P.assinatura(conf));
});

test('situacao: bloco do exterior inválido bloqueia', () => {
    const i = comIcms({ cod: '00', mod_bc: '3', p_icms: '18' });
    assert.deepStrictEqual(msgs(i), []);
    i.icms_exterior = Object.assign(P.blocoVazio(), { cod: '99' });
    const d = detalhe(i).filter(x => /^icms_exterior/.test(x.campo));
    assert.deepStrictEqual(d.map(x => [x.codigo, x.campo]), [['codigo_inexistente', 'icms_exterior.cod']]);
    assert.ok(/exterior/.test(d[0].mensagem), d[0].mensagem);
    assert.strictEqual(P.situacao(i, estadoCom(i), 'normal'), 'pendente');
});

test('tabelasDoItem: bloco do exterior com CST pede a tabela do regime', () => {
    const i = completo({ ibscbs_cst: '', cclasstrib: '' }); i.icms = P.blocoVazio();
    assert.ok(!P.tabelasDoItem(i, 'normal').includes('cst_icms'));
    i.icms_exterior = Object.assign(P.blocoVazio(), { cod: '41' });
    assert.ok(P.tabelasDoItem(i, 'normal').includes('cst_icms'));
    assert.ok(P.tabelasDoItem(i, 'simples').includes('csosn'));
});

// ---------- Imposto Seletivo (NF-e 3c4): cst_is e cclasstrib_is ----------
test('IS: normalização e pendências', () => {
    const doIs = x => P.pendenciasDetalhe(completo(x), estadoCom(), 'simples').filter(p => p.campo === 'cst_is' || p.campo === 'cclasstrib_is');
    const n0 = P.normalizarItem({});
    assert.strictEqual(n0.cst_is, '');
    assert.strictEqual(n0.cclasstrib_is, '');
    const n1 = P.normalizarItem({ cst_is: ' 123 ', cclasstrib_is: ' 654321 ' });
    assert.strictEqual(n1.cst_is, '123');
    assert.strictEqual(n1.cclasstrib_is, '654321');
    assert.deepStrictEqual(doIs({}), []);
    assert.deepStrictEqual(doIs({ cst_is: '123' }), [{ codigo: 'conjunto_incompleto', campo: 'cclasstrib_is', mensagem: 'Imposto Seletivo: informe o CST e o cClassTrib do IS juntos' }]);
    assert.deepStrictEqual(doIs({ cclasstrib_is: '654321' }), [{ codigo: 'conjunto_incompleto', campo: 'cst_is', mensagem: 'Imposto Seletivo: informe o CST e o cClassTrib do IS juntos' }]);
    assert.deepStrictEqual(doIs({ cst_is: '12', cclasstrib_is: '65432' }), [
        { codigo: 'formato', campo: 'cst_is', mensagem: 'Imposto Seletivo: o CST do IS deve ter 3 dígitos.' },
        { codigo: 'formato', campo: 'cclasstrib_is', mensagem: 'Imposto Seletivo: o cClassTrib do IS deve ter 6 dígitos.' }]);
    assert.deepStrictEqual(doIs({ cst_is: '123', cclasstrib_is: '654321' }), []);
});

test('IS: assinatura só muda com IS', () => {
    const SEM_IS = 'descricao=Cortina sob medida|unidade=UN|unidade_trib=|ncm=63039200|cest=|origem=0|cfop_interno=5102|cfop_externo=6102|icms_cod=102|icms_aliq=|icms_red_bc=|cred_sn=|ipi.usa=false|ipi.cst=|ipi.enq=|ipi.aliq=|pis_cst=49|pis_aliq=1,65|cofins_cst=49|cofins_aliq=7,6|ibscbs_cst=000|cclasstrib=000001|cativ_sn=01|usa_produto=|pis.tipo=aliq|cofins.tipo=aliq';
    const sem = completo();
    assert.strictEqual(P.assinatura(sem), SEM_IS);
    const com = completo({ cst_is: '123', cclasstrib_is: '654321' });
    assert.notStrictEqual(P.assinatura(com), SEM_IS);
    assert.ok(P.assinatura(com).includes('cst_is=123') && P.assinatura(com).includes('cclasstrib_is=654321'));
    // produto conferido sem IS continua conferido
    const e = estadoCom(sem);
    const conf = P.conferir(sem, 'ana', new Date('2026-12-17T10:00:00Z'), e, 'simples');
    assert.strictEqual(P.situacao(conf, estadoCom(conf), 'simples'), 'conferido');
});

// ---------- CNPJ alfanumerico (Receita, jul/2026) ----------
test('CNPJ alfanumérico: cnpj_fab e ipi.cnpj_prod (normalizados e validados)', () => {
    const um = (extra) => P.pendenciasDetalhe(Object.assign(completo(), extra), estadoCom(completo()), 'simples');
    assert.deepStrictEqual(um({ cest: '1234567', cnpj_fab: '12ABC34501DE35' }), []);
    assert.deepStrictEqual(um({ cest: '1234567', cnpj_fab: '1345C3A5000106' }), []);
    const n = P.normalizarItem(Object.assign(completo(), { cnpj_fab: '12.abc.345/01de-35' }));
    assert.strictEqual(n.cnpj_fab, '12ABC34501DE35');
    const r = um({ cest: '1234567', cnpj_fab: '12ABC34501DE36' });
    assert.deepStrictEqual(r.map(x => x.codigo), ['formato']);
    assert.ok(!/dígitos/.test(r[0].mensagem), r[0].mensagem);
    const ipi = cnpj => um({ ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '5', cnpj_prod: cnpj } }).filter(x => x.campo === 'ipi.cnpj_prod');
    assert.deepStrictEqual(ipi('12ABC34501DE35'), []);
    assert.deepStrictEqual(ipi('12.abc.345/01de-35'), []);
    const e = ipi('12ABC34501DE36');
    assert.strictEqual(e.length, 1);
    assert.ok(!/dígitos/.test(e[0].mensagem), e[0].mensagem);
});
