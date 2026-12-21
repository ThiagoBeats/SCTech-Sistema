'use strict';
const test = require('node:test');
const assert = require('node:assert');
const N = require('../js/nota-pedido-core.js');
const { registrarTabelasDeTeste, TC } = require('./tabelas-fiscais-teste.js');
registrarTabelasDeTeste();
const P = require('../js/produtos-fiscais-core.js');

// valores de teste apenas (nao sao recomendacao fiscal)
// PIS/COFINS Outr (49 a 99) pedem `tipo` e CST 00/20/90 pedem modBC (NF-e parte 2a): o fixture os informa, como o contador faria
const base = (extra) => {
    const i = P.normalizarItem(Object.assign({
        id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', cativ_sn: '01',
        ibscbs_cst: '000', cclasstrib: '000001'   // Regime Normal exige o IBS/CBS no produto (2b)
    }, extra));
    ['pis', 'cofins'].forEach(n => { if (Number(i[n].cst) >= 49 && !i[n].tipo) { i[n].tipo = 'aliq'; if (i[n].aliq === '') i[n].aliq = '0'; } });
    if ((['00', '20', '70'].includes(i.icms.cod) || (i.icms.cod === '90' && i.icms.p_icms !== '')) && !i.icms.mod_bc) i.icms.mod_bc = '3';
    return i;
};
const estadoCom = (regime, ...itens) => {
    const todos = { itens: itens.map(P.normalizarItem) };
    return { itens: todos.itens.map(i => i.usa_produto ? i : P.conferir(i, 'teste', new Date('2026-12-17T10:00:00Z'), todos, regime)) };
};
const ESTADO = estadoCom('simples', base());

const EMPRESA = {
    cnpj: '11222333000181', razao_social: 'Cortinas LTDA', cep: '01001000', logradouro: 'Rua A', numero: '10', bairro: 'Centro',
    cidade: 'Sao Paulo', uf: 'SP', municipio_ibge: '3550308', inscricao_estadual: 'ISENTO', regime: 'simples',
    nfe: { natureza_operacao: 'Venda', emite: true }, produtos_fiscais: ESTADO
};
const DEST = { nome: 'Maria', doc: '529.982.247-25', ie: '', cep: '01001-000', rua: 'Rua B', numero: '5', complemento: '', bairro: 'Centro', cidade: 'Sao Paulo', uf: 'SP', ibge: '3550308' };
const amb = (nome, valor, extra) => Object.assign({ amb: nome, largura: 2, altura: 2.5, tecidos: [{ total_material: valor }] }, extra);
const PEDIDO = {
    id: 7, valor: 4500, maoObra: 600, desconto_valor: 500,
    ambientes: [amb('Sala', 1000), amb('Quarto', 3000)],
    itens: [{ materialId: 'm1', nome: 'Trilho', quantidade: 1, unidade: 'un', subtotal: 400 }]
};

test('emiteNfe', () => {
    assert.strictEqual(N.emiteNfe({ nfe: { emite: true } }), true);
    assert.strictEqual(N.emiteNfe({ nfe: { emite: 'true' } }), false);
    assert.strictEqual(N.emiteNfe({ nfe: {} }), false);
    assert.strictEqual(N.emiteNfe(null), false);
});

test('dividir: desconto proporcional, acessorio repartido, soma fecha', () => {
    const d = N.dividir(PEDIDO, ESTADO);
    assert.deepStrictEqual(d.erros, []);
    assert.strictEqual(d.valor, 450000);
    assert.deepStrictEqual(d.servico, { bruto: 60000, desconto: 6000, valor: 54000 });
    assert.deepStrictEqual(d.produtos, { bruto: 440000, desconto: 44000, valor: 396000 });
    assert.deepStrictEqual(d.linhas.map(l => l.valor), [110000, 330000]);
    assert.deepStrictEqual(d.linhas.map(l => l.desconto), [11000, 33000]);
    assert.strictEqual(d.linhas.reduce((s, l) => s + l.valor - l.desconto, 0), d.produtos.valor);
    assert.strictEqual(d.produtos.valor + d.servico.valor, d.valor);
    assert.strictEqual(d.linhas[0].origem, 'ambiente');
    assert.strictEqual(d.linhas[0].produto_id, 'cortina');
    assert.strictEqual(d.linhas[0].descricao, 'Cortina — Sala — 2,00 × 2,50 m');
    assert.strictEqual(d.linhas[0].quantidade, 1);
});

test('dividir: maior resto, 3 linhas iguais com 1,00 de acessorio', () => {
    const ped = { valor: 301, maoObra: 0, desconto_valor: 0, ambientes: [amb('A', 100), amb('B', 100), amb('C', 100)], itens: [{ materialId: 'x', subtotal: 1 }] };
    const d = N.dividir(ped, ESTADO);
    assert.deepStrictEqual(d.linhas.map(l => l.valor), [10034, 10033, 10033]);
    assert.deepStrictEqual(d.erros, []);
    assert.deepStrictEqual(N.repartir(100, [1, 1, 1]), [34, 33, 33]);
    assert.deepStrictEqual(N.repartir(5, [0, 0]), [3, 2]);
});

test('dividir: so servico e mao de obra zero', () => {
    const so = N.dividir({ valor: 540, maoObra: 600, desconto_valor: 60 }, ESTADO);
    assert.deepStrictEqual(so.linhas, []);
    assert.deepStrictEqual(so.produtos, { bruto: 0, desconto: 0, valor: 0 });
    assert.deepStrictEqual(so.servico, { bruto: 60000, desconto: 6000, valor: 54000 });
    assert.deepStrictEqual(so.erros, []);
    const sem = N.dividir({ valor: 1000, maoObra: 0, desconto_valor: 0, ambientes: [amb('A', 1000)] }, ESTADO);
    assert.deepStrictEqual(sem.servico, { bruto: 0, desconto: 0, valor: 0 });
    assert.strictEqual(sem.produtos.valor, 100000);
});

test('dividir: acessorio com produto avulso vira linha propria', () => {
    const estado = estadoCom('simples', base(), base({ id: 'av:1', tipo: 'avulso', nome: 'Trilho', descricao: 'Trilho de aluminio', material_id: 'm1' }));
    const ped = { valor: 1400, maoObra: 0, desconto_valor: 0, ambientes: [amb('A', 1000)], itens: [{ materialId: 'm1', quantidade: 2, subtotal: 400 }] };
    const d = N.dividir(ped, estado);
    assert.strictEqual(d.linhas.length, 2);
    const av = d.linhas[1];
    assert.deepStrictEqual([av.origem, av.itemIdx, av.produto_id, av.descricao, av.quantidade, av.valor], ['item', 0, 'av:1', 'Trilho de aluminio', 2, 40000]);
    assert.strictEqual(d.linhas[0].valor, 100000);
});

test('dividir: erros (acessorio sem peca, valores nao fecham)', () => {
    const a = N.dividir({ valor: 400, itens: [{ materialId: 'z', subtotal: 400 }] }, ESTADO);
    assert.ok(a.erros.some(e => /acessórios/.test(e)));
    const b = N.dividir({ valor: 1200, maoObra: 0, desconto_valor: 0, ambientes: [amb('A', 1000)], itens: [{ materialId: 'z', subtotal: 100 }] }, ESTADO);
    assert.ok(b.erros.some(e => e.startsWith('Os valores do pedido não fecham')));
    assert.ok(b.produtos.desconto < 0);
});

test('dividir: pedido antigo sem ambientes/total_acessorios nao quebra', () => {
    const d = N.dividir({ valor: 100, maoObra: 100 }, ESTADO);
    assert.deepStrictEqual(d.erros, []);
    assert.strictEqual(d.servico.valor, 10000);
    assert.doesNotThrow(() => N.dividir(null, null));
});

test('agrupar: iguais somam, diferentes ficam separados', () => {
    const ped = { valor: 2000, ambientes: [amb('Sala', 1000), amb('Sala', 1000)] };
    const d = N.dividir(ped, ESTADO);
    const g = N.agrupar(d.linhas);
    assert.strictEqual(g.length, 1);
    assert.deepStrictEqual([g[0].quantidade, g[0].valor], [2, 200000]);
    const ped2 = { valor: 2500, ambientes: [amb('Sala', 1000), amb('Sala', 1500)] };
    assert.strictEqual(N.agrupar(N.dividir(ped2, ESTADO).linhas).length, 2);
});

test('tributos', () => {
    const l = { valor: 10000, desconto: 0, quantidade: 1 };
    const cst = (extra) => P.normalizarItem(base(extra));
    assert.strictEqual(N.tributos(l, cst({ icms_cod: '00', icms_aliq: '18' }), 'normal').icms, 1800);
    assert.strictEqual(N.tributos(l, cst({ icms_cod: '90', icms_aliq: '18,5' }), 'normal').icms, 1850);
    const r20 = N.tributos(l, cst({ icms_cod: '20', icms_aliq: '18', icms_red_bc: '50' }), 'normal');
    assert.strictEqual(r20.icms, 900);
    assert.strictEqual(r20.bc_icms, 5000);
    assert.strictEqual(N.tributos(l, cst({ icms_cod: '101', cred_sn: '2,5' }), 'simples').cred_sn, 250);
    const r102 = N.tributos(l, cst({ icms_cod: '102' }), 'simples');
    assert.deepStrictEqual([r102.icms, r102.cred_sn], [0, 0]);
    assert.strictEqual(N.tributos(l, cst({ ipi: { usa: true, cst: '50', enq: '999', aliq: '10' } }), 'simples').ipi, 1000);
    assert.strictEqual(N.tributos(l, cst({ ipi: { usa: false, aliq: '10' } }), 'simples').ipi, 0);
    assert.strictEqual(N.tributos(l, cst({ pis_cst: '01', pis_aliq: '1,65' }), 'simples').pis, 165);
    assert.strictEqual(N.tributos({ valor: 10000, desconto: 0, quantidade: 3 }, cst({ pis_cst: '03', pis_aliq: '0,50', cofins_cst: '03', cofins_aliq: '0,50' }), 'simples').pis, 150);
    assert.strictEqual(N.tributos({ valor: 10000, desconto: 2000, quantidade: 1 }, cst({ icms_cod: '00', icms_aliq: '10' }), 'normal').icms, 800);
    assert.deepStrictEqual(N.tributos(l, null, 'simples'), { base: 10000, icms: 0, bc_icms: 0, cred_sn: 0, ipi: 0, pis: 0, cofins: 0, st: 0, fcp: 0, difal: 0, ibs: 0, cbs: 0 });
});

test('montar: nota completa, CFOP pela UF, totais, sem bloqueios', () => {
    const r = N.montar({ pedido: PEDIDO, empresa: EMPRESA, destinatario: DEST });
    assert.deepStrictEqual(r.bloqueios, []);
    assert.strictEqual(r.linhas.length, 2);
    assert.strictEqual(r.linhas[0].cfop, '5102');
    assert.strictEqual(r.linhas[0].produto.id, 'cortina');
    assert.deepStrictEqual([r.totais.valor, r.totais.desconto], [440000, 44000]);
    const fora = N.montar({ pedido: PEDIDO, empresa: EMPRESA, destinatario: Object.assign({}, DEST, { uf: 'RJ' }) });
    assert.strictEqual(fora.linhas[0].cfop, '6102');
});

test('montar: sem produtos nao ha linhas nem bloqueios', () => {
    const r = N.montar({ pedido: { valor: 540, maoObra: 600, desconto_valor: 60 }, empresa: {}, destinatario: {} });
    assert.deepStrictEqual(r.linhas, []);
    assert.deepStrictEqual(r.bloqueios, []);
});

test('montar: bloqueios — produto nao conferido, regime ausente, destinatario, dados', () => {
    const naoConf = Object.assign({}, EMPRESA, { produtos_fiscais: { itens: [P.normalizarItem(base())] } });
    assert.ok(N.montar({ pedido: PEDIDO, empresa: naoConf, destinatario: DEST }).bloqueios.some(b => /não está conferido/.test(b)));

    const semRegime = Object.assign({}, EMPRESA, { regime: '' });
    const bs = N.montar({ pedido: PEDIDO, empresa: semRegime, destinatario: DEST }).bloqueios;
    assert.ok(bs.some(b => /Regime tributário não informado/.test(b)));

    const bd = N.montar({ pedido: PEDIDO, empresa: EMPRESA, destinatario: Object.assign({}, DEST, { ibge: '', doc: '111.111.111-11' }) }).bloqueios;
    assert.ok(bd.some(b => /IBGE/.test(b)));
    assert.ok(bd.some(b => /CPF\/CNPJ inválido/.test(b)));

    const dadosRuins = Object.assign({}, EMPRESA, { cnpj: '123', nfe: { serie: '1000' } });
    const bf = N.montar({ pedido: PEDIDO, empresa: dadosRuins, destinatario: DEST }).bloqueios;
    assert.ok(bf.some(b => b.startsWith('Dados fiscais: ')));
    assert.ok(bf.some(b => b.startsWith('Dados da emissão: ')));
});

test('montar: NCM que deixou de valer e tabela nao carregada aparecem como bloqueio (codigo do produto nao muda)', () => {
    const vencido = estadoCom('simples', base());
    vencido.itens[0].ncm = '99999999';
    const emp = Object.assign({}, EMPRESA, { produtos_fiscais: vencido });
    const bs = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST }).bloqueios;
    assert.ok(bs.includes('Produto fiscal "Cortina": NCM 99999999 deixou de valer em 01/01/2020.'), bs.join(' | '));
    assert.ok(bs.some(b => /não está conferido/.test(b)));
    assert.strictEqual(emp.produtos_fiscais.itens[0].ncm, '99999999');
    TC.registrar('ncm', null);
    try {
        const sem = N.montar({ pedido: PEDIDO, empresa: EMPRESA, destinatario: DEST }).bloqueios;
        assert.ok(sem.includes('Produto fiscal "Cortina": Não foi possível carregar a tabela NCM. Recarregue a página.'), sem.join(' | '));
        assert.ok(!sem.some(b => /não está conferido/.test(b)));
    } finally { registrarTabelasDeTeste(); }
});

test('montar: persiana sem modelo bloqueia', () => {
    const ped = { valor: 1000, ambientes: [amb('Sala', 1000, { produto_tipo: 'persiana', persiana: { modelo: '', quantidade: 1 } })] };
    const r = N.montar({ pedido: ped, empresa: EMPRESA, destinatario: DEST });
    assert.ok(r.bloqueios.some(b => /persiana sem modelo/.test(b)));
});

test('montar: persiana com usa_produto — nome da persiana, codigos do alvo', () => {
    const estado = estadoCom('simples', base(), base({ id: 'pers:ROLO', tipo: 'persiana', chave: 'ROLO', nome: 'Persiana Rolô', descricao: 'Persiana Rolô', usa_produto: 'cortina' }));
    const emp = Object.assign({}, EMPRESA, { produtos_fiscais: estado });
    const ped = { valor: 1000, ambientes: [amb('Sala', 1000, { produto_tipo: 'persiana', persiana: { modelo: 'Rolô', quantidade: 2, largura: 1.5, altura: 2 } })] };
    const r = N.montar({ pedido: ped, empresa: emp, destinatario: DEST });
    assert.deepStrictEqual(r.bloqueios, []);
    assert.strictEqual(r.linhas[0].descricao, 'Persiana Rolô — Sala — 1,50 × 2,00 m');
    assert.strictEqual(r.linhas[0].quantidade, 2);
    assert.strictEqual(r.linhas[0].produto.id, 'cortina');
    assert.strictEqual(r.linhas[0].cfop, '5102');
});

test('discriminacaoServico', () => {
    const f = { servico: { descricao_padrao: 'Instalação de cortinas' } };
    assert.strictEqual(N.discriminacaoServico({ id: 7, maoObra: 600 }, f, { bruto: 60000, desconto: 6000, valor: 54000 }),
        'Instalação de cortinas\nMão de obra / instalação — R$ 600,00\nDesconto — -R$ 60,00\nPedido #7');
    assert.strictEqual(N.discriminacaoServico({ id: 7 }, f, { bruto: 60000, desconto: 0, valor: 60000 }),
        'Instalação de cortinas\nMão de obra / instalação — R$ 600,00\nPedido #7');
});

test('dividir: desconto da mao de obra nunca passa dela (servico.valor >= 0)', () => {
    const r = N.dividir({ valor: 0, maoObra: 100, desconto_valor: 500, ambientes: [] }, ESTADO);
    assert.deepStrictEqual(r.servico, { bruto: 10000, desconto: 10000, valor: 0 });
});

test('dividir: pedido antigo de um ambiente (sem ambientes) entra na divisao', () => {
    const d = N.dividir({ valor: 1100, tecidoId: 5, largura: 2, altura: 2, total_material: 1000, maoObra: 200, desconto_valor: 100 }, ESTADO);
    assert.deepStrictEqual(d.erros, []);
    assert.strictEqual(d.servico.valor, 18333);
    assert.strictEqual(d.produtos.valor, 91667);
    assert.strictEqual(d.linhas.length, 1);
    const ac = N.dividir({ valor: 1150, tecidoId: 5, largura: 2, altura: 2, total_material: 1000, maoObra: 200, total_acessorios: 50, desconto_valor: 100 }, ESTADO);
    assert.ok(!ac.erros.some(e => e.startsWith('Há acessórios sem nenhuma peça')));
    assert.strictEqual(ac.linhas[0].valor, 105000);
});

test('produto conferido antes do cAtivSN existir: o bloqueio explica que falta o codigo de atividade do Simples', () => {
    // conferido com cativ_sn 90, depois o campo foi limpo (equivale a conferencia anterior ao campo): assinatura sem o codigo
    const item = P.normalizarItem(base({ cativ_sn: '' }));
    const conf = Object.assign({}, item, { conferido: { por: 'x', em: '2026-12-01T00:00:00.000Z', assinatura: P.assinatura(item) } });
    const emp = Object.assign({}, EMPRESA, { produtos_fiscais: { itens: [conf] } });
    const b = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST }).bloqueios;
    assert.ok(b.some(m => /falta o código de atividade do Simples \(cAtivSN\)/.test(m)), b.join('|'));
    assert.ok(!b.some(m => /não está conferido/.test(m)));
    // com o codigo preenchido mas sem reconferir: mesma explicacao
    const preenchido = Object.assign({}, conf, { cativ_sn: '01' });
    assert.strictEqual(P.faltaCativSn(preenchido, { itens: [preenchido] }, 'simples'), true);
    assert.strictEqual(P.faltaCativSn(conf, { itens: [conf] }, 'simples_excesso'), true);
    assert.strictEqual(P.faltaCativSn(preenchido, { itens: [preenchido] }, 'normal'), false);
    // reconferido: nao falta mais
    const novo = P.conferir(preenchido, 'x', new Date(), { itens: [preenchido] }, 'simples');
    assert.strictEqual(P.faltaCativSn(novo, { itens: [novo] }, 'simples'), false);
});

test('UF do destinatario: aceita toda sigla da tabela oficial uf e recusa a que nao existe nela', () => {
    const uf = require('../js/tabelas-fiscais/uf.js').itens.map(i => i.codigo);
    for (const u of uf) assert.ok(!N.montar({ pedido: PEDIDO, empresa: EMPRESA, destinatario: Object.assign({}, DEST, { uf: u }) }).bloqueios.some(b => /informe a UF/.test(b)), u);
    assert.ok(N.montar({ pedido: PEDIDO, empresa: EMPRESA, destinatario: Object.assign({}, DEST, { uf: 'XX' }) }).bloqueios.some(b => /informe a UF/.test(b)));
});

// ---------- Task 9: o montar usa o calculo unico ----------
const empresaCom = (regime, ...itens) => Object.assign({}, EMPRESA, { regime, produtos_fiscais: estadoCom(regime, ...itens) });
const pedidoUm = { id: 8, valor: 100, maoObra: 0, desconto_valor: 0, ambientes: [amb('Sala', 100)] };

test('montar: produto com ST (CST 10) emite sem bloqueio e soma o ICMS ST', () => {
    const it = base({ icms_cod: '10', icms_aliq: '18' });
    Object.assign(it.icms, { mod_bc: '3', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' });
    const emp = empresaCom('normal', it);
    const r = N.montar({ pedido: pedidoUm, empresa: emp, destinatario: DEST });
    assert.deepStrictEqual(r.bloqueios, []);
    assert.strictEqual(r.totais.st, 720);
    assert.strictEqual(r.totais.vST, 720);
    assert.strictEqual(r.linhas[0].calculo.icms.valores.vICMSST, 720);
    assert.strictEqual(r.linhas[0].tributos.st, 720);
    assert.strictEqual(r.operacao.idDest, '1');
    assert.strictEqual(r.linhas[0].origemBloco, 'interno');
    assert.strictEqual(r.linhas[0].bloco, r.linhas[0].calculo.bloco);
    // chaves antigas dos totais continuam
    assert.deepStrictEqual([r.totais.valor, r.totais.vProd, r.totais.icms, r.totais.vICMS, r.totais.desconto, r.totais.vDesc], [10000, 10000, r.totais.vICMS, r.totais.icms, 0, 0]);
});

test('montar: diferimento CST 51 sem bloqueio', () => {
    const it = base({ icms_cod: '51', icms_aliq: '12' });
    Object.assign(it.icms, { mod_bc: '3', p_dif: '33,3333' });
    const r = N.montar({ pedido: pedidoUm, empresa: empresaCom('normal', it), destinatario: DEST });
    assert.ok(!r.bloqueios.some(b => /CST 51|diferimento/.test(b)), r.bloqueios.join(' | '));
});

test('montar: interestadual a consumidor sem IE exige DIFAL; com DIFAL ou com IE passa', () => {
    const nomeSob = { descricao: 'Cortina sob medida' };
    const rj = Object.assign({}, DEST, { uf: 'RJ' });
    const sem = N.montar({ pedido: pedidoUm, empresa: empresaCom('simples', base(nomeSob)), destinatario: rj });
    assert.deepStrictEqual(sem.bloqueios, ['Produto fiscal "Cortina sob medida": informe o DIFAL para a UF de destino RJ.']);
    assert.strictEqual(sem.operacao.idDest, '2');
    const it = base(nomeSob);
    it.icms_uf = { RJ: Object.assign({}, it.icms, { p_icms_uf_dest: '20', p_icms_inter: '12', difal_base: 'unica' }) };
    const com = N.montar({ pedido: pedidoUm, empresa: empresaCom('simples', it), destinatario: rj });
    assert.deepStrictEqual(com.bloqueios, []);
    assert.strictEqual(com.linhas[0].origemBloco, 'uf');
    assert.strictEqual(com.totais.vICMSUFDest, 800);
    assert.strictEqual(com.linhas[0].tributos.difal, 800);
    assert.strictEqual(com.totais.temUFDest, true);
    const ie = N.montar({ pedido: pedidoUm, empresa: empresaCom('simples', base(nomeSob)), destinatario: Object.assign({}, rj, { ie: '123456789' }) });
    assert.deepStrictEqual(ie.bloqueios, []);
});

test('montar: codigo vencido/inexistente aparece pelo codigo, sem regex, e o codigo do produto nao muda', () => {
    const vencido = estadoCom('simples', base());
    vencido.itens[0].ncm = '99999999';
    const det = P.pendenciasDetalhe(vencido.itens[0], vencido, 'simples').filter(x => P.CODIGOS_TABELA.includes(x.codigo));
    assert.ok(det.length >= 1);
    const emp = Object.assign({}, EMPRESA, { produtos_fiscais: vencido });
    const bs = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST }).bloqueios;
    det.forEach(x => assert.ok(bs.includes('Produto fiscal "Cortina": ' + x.mensagem), bs.join(' | ')));
    assert.strictEqual(vencido.itens[0].ncm, '99999999');
});

test('montar: unidade tributavel diferente sem fator bloqueia (conferencia e fator)', () => {
    const it = base({ unidade_trib: 'M2' });
    const emp = Object.assign({}, EMPRESA, { produtos_fiscais: { itens: [it] } });
    const bs = N.montar({ pedido: pedidoUm, empresa: emp, destinatario: DEST }).bloqueios;
    assert.ok(bs.some(b => /não está conferido/.test(b)), bs.join(' | '));
    assert.ok(bs.some(b => /fator de conversão da unidade tributável/.test(b)), bs.join(' | '));
});

test('montar: IE invalida aparece uma vez, como erro do destinatario', () => {
    const r = N.montar({ pedido: PEDIDO, empresa: EMPRESA, destinatario: Object.assign({}, DEST, { ie: 'abc' }) });
    const ies = r.bloqueios.filter(b => /inscrição estadual/i.test(b));
    assert.strictEqual(ies.length, 1, ies.join(' | '));
    assert.ok(ies[0].startsWith('Destinatário:'));
});

test('montar: UF do destinatario ou do emitente vazia nao calcula DIFAL; so a mensagem da UF aparece', () => {
    const semUf = N.montar({ pedido: pedidoUm, empresa: empresaCom('simples', base({ descricao: 'Cortina sob medida' })), destinatario: Object.assign({}, DEST, { uf: '' }) });
    assert.ok(semUf.bloqueios.includes('Destinatário: informe a UF.'), semUf.bloqueios.join(' | '));
    assert.ok(!semUf.bloqueios.some(b => /DIFAL/.test(b)), semUf.bloqueios.join(' | '));
    const emp = empresaCom('simples', base({ descricao: 'Cortina sob medida' }));
    emp.uf = '';
    const semUfEmit = N.montar({ pedido: pedidoUm, empresa: emp, destinatario: DEST });
    assert.ok(!semUfEmit.bloqueios.some(b => /DIFAL/.test(b)), semUfEmit.bloqueios.join(' | '));
});

// ---------- NF-e parte 2b, Task 5: IBS/CBS na nota do pedido ----------
const TRIB_IBS = { p_ibs_uf: '0,1', p_ibs_mun: '0', p_cbs: '0,9' };
const empIbs = (regime, itens, trib) => Object.assign(empresaCom(regime, ...itens), { nfe: { natureza_operacao: 'Venda', emite: true, trib: trib || TRIB_IBS } });
const normal00 = extra => base(Object.assign({ icms_cod: '00', icms_aliq: '18' }, extra));
const pedido1000 = { id: 9, valor: 1000, maoObra: 0, desconto_valor: 0, ambientes: [amb('Sala', 1000)] };

test('montar: Regime Normal com 000/000001 soma IBS e CBS (centavos) nos tributos e nos totais', () => {
    const r = N.montar({ pedido: pedido1000, empresa: empIbs('normal', [normal00()]), destinatario: DEST });
    assert.deepStrictEqual(r.bloqueios, []);
    assert.strictEqual(r.linhas[0].tributos.ibs, 100);
    assert.strictEqual(r.linhas[0].tributos.cbs, 900);
    assert.strictEqual(r.totais.ibs, 100);
    assert.strictEqual(r.totais.cbs, 900);
    assert.strictEqual(r.linhas[0].calculo.ibscbs.somas.vIBS, 100);
});

test('montar: Simples com IBS preenchido nao calcula IBS/CBS nem da erro', () => {
    const r = N.montar({ pedido: pedido1000, empresa: empIbs('simples', [base()]), destinatario: DEST });
    assert.deepStrictEqual(r.bloqueios, []);
    assert.strictEqual(r.linhas[0].calculo.ibscbs, null);
    assert.strictEqual(r.linhas[0].tributos.ibs, 0);
    assert.strictEqual(r.linhas[0].tributos.cbs, 0);
    assert.strictEqual(r.totais.ibs, 0);
    assert.strictEqual(N.tributos({ valor: 10000, desconto: 0, quantidade: 1 }, null, 'simples').ibs, 0);
});

test('montar: 510 sem pDif no Regime Normal vira erro com o nome do produto', () => {
    const it = normal00({ descricao: 'Cortina sob medida', ibscbs_cst: '510', cclasstrib: '510001' });
    const forjado = Object.assign({}, P.normalizarItem(it), { conferido: { por: 'x', em: '2026-12-01T00:00:00.000Z', assinatura: P.assinatura(P.normalizarItem(it)) } });
    const emp = Object.assign(empIbs('normal', [normal00()]), { produtos_fiscais: { itens: [forjado] } });
    const r = N.montar({ pedido: pedido1000, empresa: emp, destinatario: DEST });
    assert.ok(r.bloqueios.some(m => m.startsWith('Produto fiscal "Cortina sob medida": ') && /pDif|diferimento|IBS|CBS/i.test(m)), r.bloqueios.join(' | '));
});

test('montar: arg.data decide a vigencia (credito presumido 000003+01 so em 2027)', () => {
    const cp = { cod: '01', p_ibs: '1', p_cbs: '2', dec_pag: true };
    const mk = () => { const it = normal00({ cclasstrib: '000003' }); it.ibscbs.cred_pres = cp; return it; };
    const estado = { itens: [P.conferir(mk(), 'teste', new Date('2027-01-05T10:00:00Z'), { itens: [mk()] }, 'normal', { data: '2027-01-05' })] };
    const emp = Object.assign(empIbs('normal', [normal00()]), { produtos_fiscais: estado });
    const em27 = N.montar({ pedido: pedido1000, empresa: emp, destinatario: DEST, data: '2027-01-05' });
    assert.deepStrictEqual(em27.bloqueios, []);
    assert.strictEqual(em27.linhas[0].calculo.ibscbs.credPres.cod, '01');
    const hoje = N.montar({ pedido: pedido1000, empresa: emp, destinatario: DEST });
    assert.ok(hoje.bloqueios.some(m => /Crédito presumido 01 não existe na tabela cCredPres/.test(m)), hoje.bloqueios.join(' | '));
});

test('dataDaNota: Date/vazio seguem a conta do dhEmi (Brasilia -2 min), texto ISO guardado vale como esta', () => {
    assert.strictEqual(N.dataDaNota(new Date('2027-01-01T02:00:00Z')), '2026-12-31');
    assert.strictEqual(N.dataDaNota(new Date('2027-01-01T03:01:00Z')), '2026-12-31');
    assert.strictEqual(N.dataDaNota(new Date('2027-01-01T03:02:00Z')), '2027-01-01');
    assert.strictEqual(N.dataDaNota('2026-12-31T23:59:00-03:00'), '2026-12-31');
    assert.match(N.dataDaNota(), /^\d{4}-\d{2}-\d{2}$/);
});
