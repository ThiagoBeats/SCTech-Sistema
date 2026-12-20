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
        pis_cst: ['pis', 'cst'], pis_aliq: ['pis', 'aliq'], cofins_cst: ['cofins', 'cst'], cofins_aliq: ['cofins', 'aliq'] };
    const out = JSON.parse(JSON.stringify(item));
    Object.keys(extra || {}).forEach(k => { if (m[k]) out[m[k][0]][m[k][1]] = extra[k]; else out[k] = extra[k]; });
    // CST 03 guarda o valor por unidade em v_aliq_prod; os demais, o percentual em aliq
    ['pis', 'cofins'].forEach(n => { if (out[n].cst === '03' && out[n].aliq !== '') { out[n].v_aliq_prod = out[n].aliq; out[n].aliq = ''; } });
    return out;
};
// valores de teste apenas (nao sao recomendacao fiscal)
const completo = (extra) => aplicar(P.normalizarItem({
    id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
    cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', cativ_sn: '01'
}), extra);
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
    assert.deepStrictEqual(P.tabelasDoRegime('simples'), ['ncm', 'cest', 'cfop', 'origem', 'csosn', 'cst_ipi', 'cst_pis_cofins', 'cst_ibscbs', 'cclasstrib']);
    assert.ok(P.tabelasDoRegime('normal').includes('cst_icms'));
});

test('NCM: inexistente, vencido (deixou de valer) e vigente em outra data', () => {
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
    const salvo = completo({ ncm: '99999999' });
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
    assert.ok(P.pendencias(completo({ ibscbs_cst: '000' }), e, 'normal').some(m => /cClassTrib deve ter 6 dígitos/.test(m)));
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
    assert.match(p20, /% de ICMS/);
    assert.match(p20, /redução da base/);
    assert.deepStrictEqual(P.pendencias(completo({ icms_cod: '20', icms_aliq: '18', icms_red_bc: '33,33' }), e, 'normal'), []);
    assert.deepStrictEqual(P.pendencias(completo({ icms_cod: '40' }), e, 'normal'), []);
    assert.ok(P.pendencias(completo({ icms_cod: '00', icms_aliq: '-1' }), e, 'normal').some(m => /% de ICMS/.test(m)));
});

test('PIS/COFINS: aliquota por codigo', () => {
    const e = estadoCom(completo());
    assert.ok(P.pendencias(completo({ pis_cst: '01' }), e, 'simples').some(m => /% de PIS/.test(m)));
    assert.ok(P.pendencias(completo({ cofins_cst: '02' }), e, 'simples').some(m => /% de COFINS/.test(m)));
    assert.deepStrictEqual(P.pendencias(completo({ pis_cst: '01', pis_aliq: '0,65' }), e, 'simples'), []);
    assert.ok(P.pendencias(completo({ pis_cst: '01', pis_aliq: '150' }), e, 'simples').some(m => /% de PIS/.test(m)));
    assert.ok(P.pendencias(completo({ pis_cst: '03' }), e, 'simples').some(m => /R\$ por unidade/.test(m)));
    assert.deepStrictEqual(P.pendencias(completo({ pis_cst: '03', pis_aliq: '150' }), e, 'simples'), []);
    assert.ok(P.pendencias(completo({ pis_cst: '' }), e, 'simples').some(m => /CST do PIS/.test(m)));
    assert.ok(P.pendencias(completo({ cofins_cst: '10' }), e, 'simples').some(m => /CST do COFINS/.test(m)));
});

test('IPI: so confere quando usa', () => {
    const e = estadoCom(completo());
    assert.deepStrictEqual(P.pendencias(completo({ ipi: { usa: false, cst: '', enq: '', aliq: '' } }), e, 'simples'), []);
    const sem = P.pendencias(completo({ ipi: { usa: true, cst: '50', enq: '', aliq: '5' } }), e, 'simples');
    assert.ok(sem.some(m => /enquadramento/.test(m)));
    assert.ok(P.pendencias(completo({ ipi: { usa: true, cst: '', enq: '999', aliq: '' } }), e, 'simples').some(m => /CST do IPI/.test(m)));
    assert.ok(P.pendencias(completo({ ipi: { usa: true, cst: '50', enq: '999', aliq: '' } }), e, 'simples').some(m => /% de IPI/.test(m)));
    assert.deepStrictEqual(P.pendencias(completo({ ipi: { usa: true, cst: '52', enq: '999', aliq: '' } }), e, 'simples'), []);
});

test('IBS/CBS: ambos ou nenhum', () => {
    const e = estadoCom(completo());
    assert.ok(P.pendencias(completo({ ibscbs_cst: '000' }), e, 'simples').some(m => /cClassTrib/.test(m)));
    assert.ok(P.pendencias(completo({ cclasstrib: '000001' }), e, 'simples').some(m => /CST do IBS/.test(m)));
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
    assert.deepStrictEqual(P.pendencias(aplicar(sem, { icms_cod: '00', icms_aliq: '18' }), e, 'normal'), []);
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
