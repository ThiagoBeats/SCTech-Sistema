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

test('dividir: valor do pedido menor que o servico (liquido negativo) da erro e nao reparte desconto', () => {
    const d = N.dividir({ valor: 300, maoObra: 600, desconto_valor: 0, ambientes: [amb('A', 1000)], itens: [] }, ESTADO);
    assert.ok(d.erros.some(e => e.startsWith('Os valores do pedido não fecham')));
    assert.ok(d.linhas.every(l => l.desconto === 0));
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

// ---------- NF-e parte 3a, Task 5: operacao, CFOP e devolucao ----------
const NOpC = require('../js/nota-operacao-core.js');
const CH_ORIG = '35261211222333000181550010000001231123456780';
const empAv = empresaCom('simples', base(), base({ id: 'av:1', tipo: 'avulso', nome: 'Trilho', descricao: 'Trilho de aluminio', material_id: 'm1' }));
const pedAv = { id: 11, valor: 500, maoObra: 0, desconto_valor: 0, ambientes: [], itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }] };
const OP_VENDA = (extra) => Object.assign(NOpC.normalizar(NOpC.padrao(empAv)), { indIEDest: '9', natOp: 'Venda', indPres: '0' }, extra);
const OP_DEV = (extra) => Object.assign(NOpC.normalizar(NOpC.padraoDeOrigem(empAv, '4', { chave: CH_ORIG, ide: { indFinal: '1' }, dest: { indIEDest: '9' } })), { natOp: 'Devolução de venda', indPres: '0' }, extra);
const chaveAv = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST }).linhas[0].chave;

function xmlOriginal(o) {
    o = o || {};
    const det = (o.itens || [{ q: '10.0000', vUn: '50.0000000000', v: '500.00', d: '0.00' }]).map((i, n) =>
        '<det nItem="' + (n + 1) + '"><prod><cProd>av:1</cProd><xProd>Trilho de aluminio</xProd><qCom>' + i.q + '</qCom><vUnCom>' + i.vUn + '</vUnCom><vProd>' + i.v + '</vProd>' + (Number(i.d) > 0 ? '<vDesc>' + i.d + '</vDesc>' : '') + '</prod><imposto/></det>').join('');
    return '<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe' + CH_ORIG + '"><ide><cUF>35</cUF><serie>1</serie><nNF>123</nNF><tpNF>1</tpNF><idDest>' + (o.idDest || '1') + '</idDest><finNFe>1</finNFe><indFinal>' + (o.indFinal || '1') + '</indFinal></ide>'
        + '<dest><CPF>52998224725</CPF><xNome>Maria &amp; Filhos</xNome><enderDest><xLgr>Rua B</xLgr><nro>5</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderDest><indIEDest>' + (o.indIEDest || '9') + '</indIEDest><email>m@x.com</email></dest>'
        + det + '</infNFe></NFe>';
}
const devArg = (sel, extra) => Object.assign({ pedido: pedAv, empresa: empAv, original: { xml_nfe: xmlOriginal(), tentativa: { id: CH_ORIG, numero: 123 } }, tentativas: [], selecao: sel, finNFe: '4' }, extra || {});
const jaDev = (q, status) => ({ id: '9'.repeat(44), status: status || 'autorizada', escopo: '4:' + CH_ORIG,
    xml_nfe: xmlOriginal({ itens: [{ q: q + '.0000', vUn: '50.0000000000', v: (q * 50) + '.00', d: '0.00' }] }) });

test('montar: sem operacao e igual a hoje (erros vazios, chave e cfop do produto)', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST });
    assert.deepStrictEqual(r.bloqueios, []);
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.linhas[0].cfop, '5102');
    assert.strictEqual(r.linhas[0].chave, '0:av:1');
    const com = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: OP_VENDA() });
    assert.deepStrictEqual(com.erros, []);
    assert.strictEqual(com.linhas[0].cfop, '5102');
    assert.strictEqual(com.linhas[0].valor, r.linhas[0].valor);
});

test('montar: indFinal 0 tira o DIFAL do item interestadual', () => {
    const rj = Object.assign({}, DEST, { uf: 'RJ', ie: '123456789' });
    const it = base({ id: 'av:1', tipo: 'avulso', nome: 'Trilho', descricao: 'Trilho', material_id: 'm1' });
    it.icms_uf = { RJ: Object.assign({}, it.icms, { p_icms_uf_dest: '20', p_icms_inter: '12', difal_base: 'unica' }) };
    const emp = empresaCom('simples', base(), it);
    const rjSemIe = Object.assign({}, rj, { ie: '' });
    const com = N.montar({ pedido: pedAv, empresa: emp, destinatario: rjSemIe, operacao: OP_VENDA({ indFinal: '1', indIEDest: '9' }) });
    assert.ok(com.totais.vICMSUFDest > 0);
    const sem = N.montar({ pedido: pedAv, empresa: emp, destinatario: Object.assign({}, rjSemIe, { ie: 'ISENTO' }), operacao: OP_VENDA({ indFinal: '0', indIEDest: '2' }) });
    assert.strictEqual(sem.totais.vICMSUFDest || 0, 0);
    assert.strictEqual(sem.operacao.indFinal, '0');
});

test('montar: CFOP escolhido vale mais que o do produto', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: OP_VENDA(), cfops: { [chaveAv]: '5949' } });
    assert.strictEqual(r.linhas[0].cfop, '5949');
    assert.deepStrictEqual(r.erros, []);
    const ruim = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: OP_VENDA(), cfops: { [chaveAv]: '6102' } });
    assert.ok(ruim.erros.some(e => /^Item 1: .*interno/.test(e)), ruim.erros.join('|'));
});

test('montar: finalidade 4 nao sugere CFOP', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: OP_DEV({ tpNF: '0' }) });
    assert.strictEqual(r.linhas[0].cfop, '');
    assert.ok(r.erros.includes('Item 1: informe o CFOP.'), r.erros.join('|'));
    const ok = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: OP_DEV({ tpNF: '0' }), cfops: { [chaveAv]: '1202' } });
    assert.strictEqual(ok.linhas[0].cfop, '1202');
    assert.ok(!ok.erros.some(e => /CFOP/.test(e)), ok.erros.join('|'));
});

test('montar: indIEDest 9 com IE de digitos da a mensagem do nucleo (nos erros, nao nos bloqueios)', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: Object.assign({}, DEST, { ie: '123456789' }), operacao: OP_VENDA({ indIEDest: '9' }) });
    assert.ok(r.erros.includes('Destinatário: com inscrição estadual informada, o indicador da IE é "1 — Contribuinte".'), r.erros.join('|'));
    assert.ok(!r.bloqueios.some(b => /indicador da IE/.test(b)));
});

test('devolucao: itens e dest lidos do XML', () => {
    const r = N.devolucao(devArg({ [chaveAv]: { quantidade: 4 } }));
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.destinatario.nome, 'Maria & Filhos');
    assert.strictEqual(r.destinatario.doc, '52998224725');
    assert.strictEqual(r.destinatario.uf, 'SP');
    assert.strictEqual(r.destinatario.ibge, '3550308');
    assert.strictEqual(r.destinatario.cep, '01001000');
    assert.strictEqual(r.destinatario.indIEDest, '9');
    assert.strictEqual(r.destinatario.email, 'm@x.com');
    assert.deepStrictEqual([r.ide.indFinal, r.ide.tpNF, r.ide.idDest], ['1', '1', '1']);
    assert.strictEqual(r.itens[0].quantidade, 10);
});

test('devolucao: uma linha por linha da tabela (4, 10, 11)', () => {
    const quatro = N.devolucao(devArg({ [chaveAv]: { quantidade: 4 } }));
    assert.strictEqual(quatro.linhas.length, 1);
    assert.strictEqual(quatro.linhas[0].quantidade, 4);
    assert.strictEqual(quatro.linhas[0].valor, 20000);
    assert.strictEqual(quatro.linhas[0].p_devol, '40.00');
    assert.strictEqual(quatro.linhas[0].produto_id, 'av:1');
    assert.strictEqual(quatro.linhas[0].chave, chaveAv);
    assert.strictEqual(N.devolucao(devArg({ [chaveAv]: { quantidade: 10 } })).linhas[0].p_devol, '100.00');
    assert.deepStrictEqual(N.devolucao(devArg({ [chaveAv]: { quantidade: 11 } })).erros,
        ['Item 1: a quantidade devolvida (11) passa do que ainda pode ser devolvido (10).']);
    assert.deepStrictEqual(N.devolucao(devArg({ [chaveAv]: { quantidade: 0 } })).erros, ['Item 1: informe a quantidade a devolver (maior que zero).']);
    assert.deepStrictEqual(N.devolucao(devArg({})).erros, ['Devolução: escolha pelo menos um item.']);
});

test('devolucao: a linha vai por montar e o calculo normal (quantidade, valor, total)', () => {
    const dv = N.devolucao(devArg({ [chaveAv]: { quantidade: 4 } }));
    const m = N.montar({ pedido: pedAv, empresa: empAv, destinatario: dv.destinatario, operacao: OP_DEV({ tpNF: '0' }), cfops: { [chaveAv]: '1202' }, devolucao: dv });
    assert.deepStrictEqual(m.bloqueios, []);
    assert.deepStrictEqual(m.erros, []);
    assert.strictEqual(m.linhas.length, 1);
    assert.strictEqual(m.linhas[0].quantidade, 4);
    assert.strictEqual(m.totais.vProd, 20000);
});

test('devolucao: soma das ja devolvidas; cancelada nao conta', () => {
    const aut = N.devolucao(devArg({ [chaveAv]: { quantidade: 7 } }, { tentativas: [jaDev(4)] }));
    assert.deepStrictEqual(aut.erros, ['Item 1: a quantidade devolvida (7) passa do que ainda pode ser devolvido (6).']);
    assert.strictEqual(aut.jaDevolvido[chaveAv], 4);
    const canc = N.devolucao(devArg({ [chaveAv]: { quantidade: 10 } }, { tentativas: [jaDev(4, 'cancelada')] }));
    assert.deepStrictEqual(canc.erros, []);
    assert.strictEqual(canc.jaDevolvido[chaveAv], 0);
    const outra = Object.assign(jaDev(4), { escopo: '4:' + '1'.repeat(44) });
    assert.deepStrictEqual(N.devolucao(devArg({ [chaveAv]: { quantidade: 10 } }, { tentativas: [outra] })).erros, []);
    const rej = N.devolucao(devArg({ [chaveAv]: { quantidade: 10 } }, { tentativas: [jaDev(4, 'rejeitada')] }));
    assert.deepStrictEqual(rej.erros, []);
});

test('devolucao: desconto proporcional', () => {
    const xml = xmlOriginal({ itens: [{ q: '10.0000', vUn: '50.0000000000', v: '500.00', d: '10.00' }] });
    const ped = Object.assign({}, pedAv, { valor: 490, desconto_valor: 10 });
    const r = N.devolucao(devArg({ [chaveAv]: { quantidade: 4 } }, { pedido: ped, original: { xml_nfe: xml, tentativa: { id: CH_ORIG } } }));
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.linhas[0].desconto, 400);
    assert.strictEqual(r.linhas[0].valor, 20000);
    assert.strictEqual(N.devolucao(devArg({ [chaveAv]: { quantidade: 10 } }, { pedido: ped, original: { xml_nfe: xml, tentativa: { id: CH_ORIG } } })).linhas[0].desconto, 1000);
});

test('devolucao: pedido mudou', () => {
    const ped = Object.assign({}, pedAv, { itens: [{ materialId: 'm1', quantidade: 9, subtotal: 450 }], valor: 450 });
    const r = N.devolucao(devArg({ [chaveAv]: { quantidade: 1 } }, { pedido: ped }));
    assert.strictEqual(r.ok, false);
    assert.deepStrictEqual(r.erros, ['Devolução: o pedido mudou depois da NF-e nº 123; não dá para conferir os itens. Peça ao contador para emitir pela nota avulsa.']);
});

test('devolucao: IPI devolvido preenche p_devol e v_ipi_devol; sem IPI nao gera', () => {
    const com = N.devolucao(devArg({ [chaveAv]: { quantidade: 4, v_ipi_devol: 0 } }));
    assert.deepStrictEqual(com.linhas[0].devolucao, { pDevol: '40.00', vIPIDevol: 0 });
    const com2 = N.devolucao(devArg({ [chaveAv]: { quantidade: 4, v_ipi_devol: 1234 } }));
    assert.deepStrictEqual(com2.linhas[0].devolucao, { pDevol: '40.00', vIPIDevol: 1234 });
    const sem = N.devolucao(devArg({ [chaveAv]: { quantidade: 4 } }));
    assert.strictEqual('devolucao' in sem.linhas[0], false);
    const comp = N.devolucao(devArg({ [chaveAv]: { quantidade: 1, valor: 1000, v_ipi_devol: 100 } }, { finNFe: '2' }));
    assert.deepStrictEqual(comp.erros, ['Item 1: o IPI devolvido só vale em nota de devolução.']);
});

test('devolucao: p_devol fora de 0,01 a 100 da a mensagem', () => {
    const r = N.devolucao(devArg({ [chaveAv]: { quantidade: 4, v_ipi_devol: 0, p_devol: '150' } }));
    assert.deepStrictEqual(r.erros, ['Item 1: o percentual devolvido deve ficar entre 0,01 e 100.']);
    const z = N.devolucao(devArg({ [chaveAv]: { quantidade: 4, v_ipi_devol: 0, p_devol: '0' } }));
    assert.deepStrictEqual(z.erros, ['Item 1: o percentual devolvido deve ficar entre 0,01 e 100.']);
});

test('devolucao: DIFAL com tpNF 0 (interestadual, consumidor final, indIEDest 9)', () => {
    const xml = xmlOriginal({ idDest: '2' });
    const r = N.devolucao(devArg({ [chaveAv]: { quantidade: 4 } }, { original: { xml_nfe: xml, tentativa: { id: CH_ORIG } } }));
    assert.deepStrictEqual(r.erros, ['Devolução interestadual a consumidor final: o DIFAL da devolução ainda não é gerado pelo sistema; fale com o contador.']);
    const naoFinal = N.devolucao(devArg({ [chaveAv]: { quantidade: 4 } }, { original: { xml_nfe: xmlOriginal({ idDest: '2', indFinal: '0' }), tentativa: { id: CH_ORIG } } }));
    assert.deepStrictEqual(naoFinal.erros, []);
});

test('devolucao: complementar pede quantidade e valor (sem limite superior)', () => {
    const r = N.devolucao(devArg({ [chaveAv]: { quantidade: 50, valor: 12345 } }, { finNFe: '2' }));
    assert.deepStrictEqual(r.erros, []);
    assert.deepStrictEqual([r.linhas[0].quantidade, r.linhas[0].valor, r.linhas[0].desconto], [50, 12345, 0]);
    assert.deepStrictEqual(N.devolucao(devArg({ [chaveAv]: { quantidade: 1 } }, { finNFe: '3' })).erros, ['Item 1: informe o valor (maior que zero).']);
    assert.deepStrictEqual(N.devolucao(devArg({}, { finNFe: '3' })).erros, ['Ajuste: escolha pelo menos um item.']);
});

// ---------- Task 5, correcao 1: referencia explicita ao item, quantidade fracionada, desconto limitado ----------
const xmlItens = (itens) => xmlOriginal({ itens });
const devXml = (itens, extra) => Object.assign({ id: String(Math.random()).slice(2).padStart(44, '7'), status: 'autorizada', escopo: '4:' + CH_ORIG, xml_nfe: xmlItens(itens) }, extra || {});
const unAv = (q, v, d) => ({ q: q.toFixed(4), vUn: '1.0000000000', v: (v / 100).toFixed(2), d: ((d || 0) / 100).toFixed(2) });

test('devolucao: vUn de dizima (3 un = 100,00): 1 + 1 + 1 e a quarta bloqueada, mesmo com vUnCom diferente na devolucao', () => {
    const ped = { id: 12, valor: 100, maoObra: 0, desconto_valor: 0, ambientes: [], itens: [{ materialId: 'm1', quantidade: 3, subtotal: 100 }] };
    const orig = { xml_nfe: xmlItens([{ q: '3.0000', vUn: '33.3333333333', v: '100.00', d: '0.00' }]), tentativa: { id: CH_ORIG } };
    const k = N.montar({ pedido: ped, empresa: empAv, destinatario: DEST }).linhas[0].chave;
    const um = () => devXml([{ q: '1.0000', vUn: '33.3300000000', v: '33.33', d: '0.00' }], { itens_ref: [1] });
    const base3 = (tent, q) => N.devolucao({ pedido: ped, empresa: empAv, original: orig, tentativas: tent, selecao: { [k]: { quantidade: q } }, finNFe: '4' });
    assert.deepStrictEqual(base3([um(), um()], 1).erros, []);
    assert.deepStrictEqual(base3([um(), um(), um()], 1).erros, ['Item 1: a quantidade devolvida (1) passa do que ainda pode ser devolvido (0).']);
    // tentativa antiga, sem itens_ref: o vUnCom diferente nao atrapalha
    const antiga = () => { const x = um(); delete x.itens_ref; return x; };
    assert.deepStrictEqual(base3([antiga(), antiga(), antiga()], 1).erros, ['Item 1: a quantidade devolvida (1) passa do que ainda pode ser devolvido (0).']);
    assert.strictEqual(base3([antiga(), antiga()], 1).jaDevolvido[k], 2);
});

test('devolucao: itens_ref manda; as devolucoes do item 2 nao saem do item 1 (mesmo produto, descricao e preco)', () => {
    const empDois = empAv;
    const pedDois = { id: 14, valor: 1000, maoObra: 0, desconto_valor: 0, ambientes: [], itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }, { materialId: 'm1', quantidade: 10, subtotal: 500 }] };
    const ls = N.dividir(pedDois, P.normalizarEstado(empDois.produtos_fiscais)).linhas;
    assert.ok(ls.length === 2);
    // forca duas linhas distintas no agrupamento: valores diferentes, mesma descricao
    const ped = Object.assign({}, pedDois, { valor: 900, itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }, { materialId: 'm1', quantidade: 10, subtotal: 400 }] });
    const m = N.montar({ pedido: ped, empresa: empDois, destinatario: DEST });
    assert.strictEqual(m.linhas.length, 2);
    const orig = { xml_nfe: xmlItens([{ q: '10.0000', vUn: '50.0000000000', v: '500.00', d: '0.00' }, { q: '10.0000', vUn: '40.0000000000', v: '400.00', d: '0.00' }]), tentativa: { id: CH_ORIG } };
    const d2 = devXml([{ q: '6.0000', vUn: '40.0000000000', v: '240.00', d: '0.00' }], { itens_ref: [2] });
    const r = N.devolucao({ pedido: ped, empresa: empDois, original: orig, tentativas: [d2], selecao: { [m.linhas[0].chave]: { quantidade: 10 }, [m.linhas[1].chave]: { quantidade: 4 } }, finNFe: '4' });
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.jaDevolvido[m.linhas[0].chave], 0);
    assert.strictEqual(r.jaDevolvido[m.linhas[1].chave], 6);
    const mais = N.devolucao({ pedido: ped, empresa: empDois, original: orig, tentativas: [d2], selecao: { [m.linhas[1].chave]: { quantidade: 5 } }, finNFe: '4' });
    assert.deepStrictEqual(mais.erros, ['Item 2: a quantidade devolvida (5) passa do que ainda pode ser devolvido (4).']);
});

test('devolucao: o erro de CFOP usa o numero do item da original, nao a posicao entre os escolhidos', () => {
    const ped = { id: 14, valor: 900, maoObra: 0, desconto_valor: 0, ambientes: [], itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }, { materialId: 'm1', quantidade: 10, subtotal: 400 }] };
    const m0 = N.montar({ pedido: ped, empresa: empAv, destinatario: DEST });
    const orig = { xml_nfe: xmlItens([{ q: '10.0000', vUn: '50.0000000000', v: '500.00', d: '0.00' }, { q: '10.0000', vUn: '40.0000000000', v: '400.00', d: '0.00' }]), tentativa: { id: CH_ORIG } };
    const dev = N.devolucao({ pedido: ped, empresa: empAv, original: orig, tentativas: [], selecao: { [m0.linhas[1].chave]: { quantidade: 3 } }, finNFe: '4' });
    assert.deepStrictEqual(dev.erros, []);
    const m = N.montar({ pedido: ped, empresa: empAv, destinatario: DEST, operacao: OP_VENDA({ finNFe: '4', tpNF: '0' }), devolucao: dev });
    assert.strictEqual(m.linhas.length, 1);
    assert.ok(m.erros.includes('Item 2: informe o CFOP.'), JSON.stringify(m.erros));
    assert.ok(!m.erros.some(e => /^Item 1:/.test(e)));
});

test('devolucao: quantidade 0,07 nao e tratada como "pedido mudou"', () => {
    const ped = { id: 15, valor: 7, maoObra: 0, desconto_valor: 0, ambientes: [], itens: [{ materialId: 'm1', quantidade: 0.07, subtotal: 7 }] };
    const orig = { xml_nfe: xmlItens([{ q: '0.0700', vUn: '100.0000000000', v: '7.00', d: '0.00' }]), tentativa: { id: CH_ORIG } };
    const k = N.montar({ pedido: ped, empresa: empAv, destinatario: DEST }).linhas[0].chave;
    const r = N.devolucao({ pedido: ped, empresa: empAv, original: orig, tentativas: [], selecao: { [k]: { quantidade: 0.07 } }, finNFe: '4' });
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.linhas[0].valor, 700);
});

test('devolucao: o desconto das devolucoes nunca passa do desconto do item; a que fecha o item leva o que sobrou', () => {
    const ped = { id: 16, valor: 1.95, maoObra: 0, desconto_valor: 0.05, ambientes: [], itens: [{ materialId: 'm1', quantidade: 2, subtotal: 2 }] };
    const orig = { xml_nfe: xmlItens([{ q: '2.0000', vUn: '1.0000000000', v: '2.00', d: '0.05' }]), tentativa: { id: CH_ORIG } };
    const k = N.montar({ pedido: ped, empresa: empAv, destinatario: DEST }).linhas[0].chave;
    const dev = (tent, q) => N.devolucao({ pedido: ped, empresa: empAv, original: orig, tentativas: tent, selecao: { [k]: { quantidade: q } }, finNFe: '4' });
    const a = dev([], 1);
    assert.strictEqual(a.linhas[0].desconto, 3);   // 0,025 -> 0,03 (meio para cima)
    const anterior = devXml([{ q: '1.0000', vUn: '1.0000000000', v: '1.00', d: '0.03' }], { itens_ref: [1] });
    const b = dev([anterior], 1);
    assert.strictEqual(b.linhas[0].desconto, 2);   // fecha o item: o que sobrou, nao 3
});

test('montar: UF do emitente vazia nao manda trocar o CFOP (sem mensagem de interestadual); so a da UF', () => {
    const emp = Object.assign({}, empAv, { uf: '' });
    const dest = Object.assign({}, DEST, { uf: 'SC' });
    const r = N.montar({ pedido: pedAv, empresa: emp, destinatario: dest, operacao: OP_VENDA(), cfops: { [chaveAv]: '6102' } });
    assert.ok(!r.erros.some(e => /interestadual|dentro do estado/.test(e)), JSON.stringify(r.erros));
    assert.ok(!r.bloqueios.some(e => /interestadual|dentro do estado/.test(e)), JSON.stringify(r.bloqueios));
    const comUf = N.montar({ pedido: pedAv, empresa: Object.assign({}, empAv, { uf: 'PR' }), destinatario: dest, operacao: OP_VENDA(), cfops: { [chaveAv]: '5102' } });
    assert.ok(comUf.erros.some(e => /pede CFOP interestadual/.test(e)), JSON.stringify(comUf.erros));
});

test('devolucao: duas linhas de mesmo preco e desconto diferente nao se fundem; itens_ref do item 2 nao reduz o item 1', () => {
    const ped = { id: 16, valor: 199.99, maoObra: 0, desconto_valor: 0.01, ambientes: [], itens: [{ materialId: 'm1', quantidade: 2, subtotal: 100 }, { materialId: 'm1', quantidade: 2, subtotal: 100 }] };   // o desconto de 1 centavo cai so numa das linhas
    const orig = { xml_nfe: xmlItens([{ q: '2.0000', vUn: '50.0000000000', v: '100.00', d: '0.01' }, { q: '2.0000', vUn: '50.0000000000', v: '100.00', d: '0.00' }]), tentativa: { id: CH_ORIG } };
    const ant = devXml([{ q: '1.0000', vUn: '50.0000000000', v: '50.00', d: '0.00' }], { itens_ref: [2] });
    const m = N.montar({ pedido: ped, empresa: empAv, destinatario: DEST });
    const sel = {}; m.linhas.forEach(l => { sel[l.chave] = { quantidade: 1 }; });
    const r = N.devolucao({ pedido: ped, empresa: empAv, original: orig, tentativas: [ant], selecao: sel, finNFe: '4' });
    const ks = Object.keys(r.jaDevolvido);
    assert.strictEqual(ks.length, 2, JSON.stringify(r.jaDevolvido));
    assert.strictEqual(r.jaDevolvido[ks[0]], 0);
    assert.strictEqual(r.jaDevolvido[ks[1]], 1);
    assert.deepStrictEqual(r.linhas.map(l => l.nItem), [1, 2]);
    assert.deepStrictEqual(r.linhas.map(l => l.desconto), [1, 0]);
});

// ---------- NF-e 3b, Task 3: destinatario no exterior, detExport e devolucao de exportacao ----------
const PAISES_T = require('../js/tabelas-fiscais/paises.js');
const CFOP_T = require('../js/tabelas-fiscais/cfop.js');
const paisVigT = PAISES_T.itens.find(i => !i.fim && i.codigo !== '1058');
const cfopVig = d => CFOP_T.itens.find(i => !i.fim && String(i.codigo)[0] === d).codigo;
const empEx = empresaCom('simples', base({ icms_exterior: { cod: '102' } }), base({ id: 'av:1', tipo: 'avulso', nome: 'Trilho', descricao: 'Trilho de aluminio', material_id: 'm1', icms_exterior: { cod: '102' } }));
const DEST_EX = { nome: 'Acme Ltd', doc: '', ie: '', cep: '', rua: 'Main St', numero: '5', complemento: '', bairro: 'Downtown', cidade: 'Lisboa', uf: 'EX', ibge: '' };
const opExt = extra => OP_VENDA(Object.assign({ exterior: { cPais: paisVigT.codigo, idEstrangeiro: 'AB12345' } }, extra));
const mEx = (extra) => N.montar(Object.assign({ pedido: pedAv, empresa: empEx, destinatario: DEST_EX, operacao: opExt(), cfops: { [chaveAv]: cfopVig('7') } }, extra));
const MSG_BLOCO = 'ICMS: esta é uma operação com o exterior e o produto não tem o bloco "ICMS para o exterior"; configure em Produtos fiscais.';

test('montar: destinatário no exterior não pede CPF, CEP nem IBGE', () => {
    const r = mEx();
    assert.deepStrictEqual(r.bloqueios, []);
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.operacao.idDest, '3');
    assert.strictEqual(r.operacao.indIEDest, '9');
    assert.strictEqual(r.linhas[0].calculo.origemBloco, 'exterior');
});

test('montar: exterior sem país e país Brasil', () => {
    const r = mEx({ operacao: opExt({ exterior: { cPais: '', idEstrangeiro: '' } }) });
    assert.deepStrictEqual(r.erros, ['Destinatário no exterior: escolha o país.']);
    assert.deepStrictEqual(r.bloqueios, []);
    const b = mEx({ operacao: opExt({ exterior: { cPais: '1058', idEstrangeiro: '' } }) });
    assert.deepStrictEqual(b.erros, ['Destinatário no exterior: o país não pode ser o Brasil; para destinatário no Brasil desligue "Destinatário no exterior".']);
});

test('montar: exterior continua exigindo nome, rua, número, bairro e cidade', () => {
    const r = mEx({ destinatario: Object.assign({}, DEST_EX, { rua: '', numero: '', bairro: '', cidade: '' }) });
    assert.deepStrictEqual(r.bloqueios, ['Destinatário: informe a rua.', 'Destinatário: informe o número.', 'Destinatário: informe o bairro.', 'Destinatário: informe a cidade.']);
    assert.deepStrictEqual(mEx({ destinatario: Object.assign({}, DEST_EX, { nome: '' }) }).bloqueios, ['Destinatário: informe o nome.']);
});

test('montar: UF EX sem bloco do exterior bloqueia uma vez por produto', () => {
    const pedDois = Object.assign({}, pedAv, { itens: [{ materialId: 'm1', quantidade: 5, subtotal: 200 }, { materialId: 'm1', quantidade: 5, subtotal: 300 }] });
    const r = N.montar({ pedido: pedDois, empresa: empAv, destinatario: DEST_EX, operacao: opExt() });
    const msg = 'Produto fiscal "Trilho de aluminio": ' + MSG_BLOCO;
    assert.strictEqual(r.bloqueios.filter(m => m === msg).length, 1, JSON.stringify(r.bloqueios));
});

test('montar: persiana com usa_produto usa o bloco do alvo', () => {
    const emp = empresaCom('simples', base({ icms_exterior: { cod: '102' } }), base({ id: 'pers:ROLO', tipo: 'persiana', chave: 'ROLO', nome: 'Persiana Rolô', descricao: 'Persiana Rolô', usa_produto: 'cortina' }));
    const ped = { valor: 1000, maoObra: 0, desconto_valor: 0, ambientes: [amb('Sala', 1000, { produto_tipo: 'persiana', persiana: { modelo: 'Rolô', quantidade: 2, largura: 1.5, altura: 2 } })] };
    const r = N.montar({ pedido: ped, empresa: emp, destinatario: DEST_EX, operacao: opExt() });
    assert.ok(!r.bloqueios.some(m => m.includes('ICMS para o exterior')), JSON.stringify(r.bloqueios));
    assert.strictEqual(r.linhas[0].calculo.origemBloco, 'exterior');
});

test('montar: CFOP com exterior', () => {
    assert.deepStrictEqual(mEx().erros, []);
    const c5 = cfopVig('5');
    assert.deepStrictEqual(mEx({ cfops: { [chaveAv]: c5 } }).erros, ['Item 1: operação com o exterior (saída) pede CFOP começando com 7; o CFOP ' + c5 + ' não é de exportação.']);
});

test('montar: detExport por chave vai para a linha e valida com o nItem', () => {
    const r = mEx({ detExport: { [chaveAv]: [{ nDraw: ' 123 ', nRE: '', chNFe: '', qExport: '' }, { nDraw: '', nRE: '', chNFe: '', qExport: '' }] } });
    assert.deepStrictEqual(r.linhas[0].detExport, [{ nDraw: '123', nRE: '', chNFe: '', qExport: '' }]);
    assert.deepStrictEqual(r.erros, []);
    const ruim = mEx({ detExport: { [chaveAv]: [{ nDraw: '', nRE: '12', chNFe: '', qExport: '' }] } });
    assert.deepStrictEqual(ruim.erros, ['Item 1, exportação 1: informe o registro de exportação (nRE), a chave de acesso e a quantidade exportada juntos, ou deixe os três em branco.']);
    assert.ok(!('detExport' in mEx({ detExport: { [chaveAv]: [] } }).linhas[0]));
});

test('montar: exporta com destinatário no Brasil', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: OP_VENDA({ exporta: { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: '' } }) });
    assert.deepStrictEqual(r.erros, ['Exportação: o local de exportação só se informa em nota de saída para o exterior.']);
    assert.deepStrictEqual(mEx({ operacao: opExt({ exporta: { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: '' } }) }).erros, []);
});

test('montar: país e documento do exterior com destinatário no Brasil', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: opExt() });
    assert.ok(r.erros.includes('Destinatário: país e documento no exterior só valem com o destinatário no exterior.'));
});

test('montar: sem exterior a linha não ganha detExport', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: OP_VENDA() });
    assert.ok(!('detExport' in r.linhas[0]));
});

const xmlExp = () => xmlOriginal({ idDest: '3' }).replace(/<dest>[\s\S]*<\/dest>/, '<dest><idEstrangeiro>AB12345</idEstrangeiro><xNome>Acme</xNome><enderDest><xLgr>Main</xLgr><nro>5</nro><xBairro>Dt</xBairro><cMun>9999999</cMun><xMun>Lisboa</xMun><UF>EX</UF><cPais>' + paisVigT.codigo + '</cPais><xPais>' + paisVigT.descricao + '</xPais></enderDest><indIEDest>9</indIEDest></dest>');
test('destinoDe: nota de exportação', () => {
    const d = N.devolucao({ pedido: pedAv, empresa: empAv, original: { xml_nfe: xmlExp(), tentativa: { id: CH_ORIG } }, tentativas: [], selecao: {}, finNFe: '4' });
    assert.strictEqual(d.destinatario.doc, '');
    assert.strictEqual(d.destinatario.idEstrangeiro, 'AB12345');
    assert.strictEqual(d.destinatario.cPais, paisVigT.codigo);
    assert.strictEqual(d.destinatario.xPais, paisVigT.descricao);
    assert.strictEqual(d.destinatario.uf, 'EX');
    assert.strictEqual(d.destinatario.ibge, '9999999');
});
test('destinoDe: nota brasileira tem campos de exterior vazios; idEstrangeiro vazio ainda é exterior', () => {
    const d = N.devolucao(devArg({})).destinatario;
    assert.deepStrictEqual([d.idEstrangeiro, d.cPais, d.xPais, d.doc, d.uf], ['', '', '', '52998224725', 'SP']);
    const e = N.devolucao({ pedido: pedAv, empresa: empAv, original: { xml_nfe: xmlExp().replace('<idEstrangeiro>AB12345</idEstrangeiro>', '<idEstrangeiro></idEstrangeiro>'), tentativa: { id: CH_ORIG } }, tentativas: [], selecao: {}, finNFe: '4' }).destinatario;
    assert.deepStrictEqual([e.idEstrangeiro, e.doc, e.uf, e.cPais], ['', '', 'EX', paisVigT.codigo]);
});

test('montar: com o exterior o CFOP nao e sugerido (fica vazio) e o digitado e mantido', () => {
    const sem = mEx({ cfops: {} });
    assert.strictEqual(sem.linhas[0].cfop, '');
    assert.strictEqual(mEx().linhas[0].cfop, cfopVig('7'));
    // no Brasil a sugestao continua
    assert.strictEqual(N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: OP_VENDA() }).linhas[0].cfop, '5102');
});

// ---------- reforma por item (NF-e parte 3c1): ibsItem por chave de linha ----------
const TRIB_3C1 = { ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' };
const prod3c1 = (cst, cc, extra) => base(Object.assign({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: cst, cclasstrib: cc,
    ibscbs: Object.assign({ cst, cclasstrib: cc }, cst === '810' ? { zfm_tp: '1' } : {}) }, extra));
const emp3c1 = (regime, item) => {
    const todos = { itens: [P.normalizarItem(item)] };
    const itens = todos.itens.map(i => P.conferir(i, 'teste', new Date('2026-12-17T10:00:00Z'), todos, regime, { data: '2026-12-17' }));
    return Object.assign({}, EMPRESA, { regime, nfe: { natureza_operacao: 'Venda', emite: true, trib: TRIB_3C1 }, produtos_fiscais: { itens } });
};
const m3c1 = (emp, extra) => N.montar(Object.assign({ pedido: PEDIDO, empresa: emp, destinatario: DEST, data: '2026-12-17' }, extra));
const MSG_AJUSTE = n => ['a competência da apuração (competApur)', 'o valor do IBS do ajuste (vIBS)', 'o valor da CBS do ajuste (vCBS)']
    .map(c => 'Item ' + n + ': ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe ' + c + '.');

test('montar: 811 sem valores bloqueia com a mensagem do spec (sem prefixo de produto), um item e outro', () => {
    const r = m3c1(emp3c1('normal', prod3c1('811', '811001')));
    const esperadas = MSG_AJUSTE(1).concat(MSG_AJUSTE(2));
    assert.deepStrictEqual(r.bloqueios.filter(m => /gAjusteCompet/.test(m)), esperadas);
    assert.ok(!r.bloqueios.some(m => /undefined/.test(m)));
    assert.ok(!r.bloqueios.some(m => /Produto fiscal ".*gAjusteCompet/.test(m)));
    assert.ok(!r.linhas[0].calculo.erros.length || r.linhas[0].calculo.erros.every(e => e.codigo === 'ibs_item'));
});

test('montar: ibsItem por chave vai para a linha', () => {
    const emp = emp3c1('normal', prod3c1('811', '811001'));
    const chaves = m3c1(emp).linhas.map(l => l.chave);
    const aj = { ajuste: { competApur: '2026-12', vIBS: '1,50', vCBS: '2' } };
    const r = m3c1(emp, { ibsItem: { [chaves[0]]: aj, [chaves[1]]: aj } });
    assert.deepStrictEqual(r.bloqueios, []);
    assert.deepStrictEqual(r.linhas[0].ibsItem, { estorno: { vIBS: '', vCBS: '', dPerda: '' }, transf: { competApur: '', vIBS: '', vCBS: '' },
        ajuste: { competApur: '2026-12', vIBS: '1,50', vCBS: '2' }, zfm: { competApur: '', vCredPres: '' },
        devUF: { pDevTrib: '', vDevTrib: '' }, devMun: { pDevTrib: '', vDevTrib: '' }, devCBS: { pDevTrib: '', vDevTrib: '' }, redBC: { vRedBCIBS: '', vRedBCCBS: '' },
        zfmCBS: { tpALCZFMCBS: '', nProcSuframa: '', pAliqEfetRegCBS: '', vTribRegCBS: '' }, bemUsado: { indBemMovelUsado: '' }, transicao: { indTransicao408: '' },
        tribSN: { pIBSSN: '', vIBSSN: '', pCBSSN: '', vCBSSN: '' } });
    assert.deepStrictEqual([r.linhas[0].calculo.ibscbs.ajuste.vIBS, r.linhas[0].calculo.ibscbs.ajuste.vCBS], [150, 200]);
});

test('montar: valor sobrando em produto comum', () => {
    const emp = emp3c1('normal', prod3c1('000', '000001'));
    const chaves = m3c1(emp).linhas.map(l => l.chave);
    const r = m3c1(emp, { ibsItem: { [chaves[0]]: { estorno: { vIBS: '1', vCBS: '1' } } } });
    assert.deepStrictEqual(r.bloqueios, ['Item 1: estorno de crédito (gEstornoCred): este item não pede este grupo (CST 000, cClassTrib 000001); apague os valores.']);
});

test('montar: chave de outra linha não vaza', () => {
    const emp = emp3c1('normal', prod3c1('000', '000001'));
    const sem = m3c1(emp);
    const com = m3c1(emp, { ibsItem: { 'chave-que-nao-existe': { estorno: { vIBS: '1', vCBS: '1' } } } });
    assert.deepStrictEqual(com.bloqueios, sem.bloqueios);
    assert.deepStrictEqual(com.linhas.map(l => 'ibsItem' in l), sem.linhas.map(() => false));
});

test('montar: dPerda posterior à data da nota', () => {
    const emp = emp3c1('normal', prod3c1('410', '410030'));
    const chaves = m3c1(emp).linhas.map(l => l.chave);
    const ok = { estorno: { vIBS: '1', vCBS: '1', dPerda: '2026-12-17' } };
    assert.deepStrictEqual(m3c1(emp, { ibsItem: { [chaves[0]]: ok, [chaves[1]]: ok } }).bloqueios, []);
    const r = m3c1(emp, { ibsItem: { [chaves[0]]: { estorno: { vIBS: '1', vCBS: '1', dPerda: '2026-12-18' } }, [chaves[1]]: ok } });
    assert.strictEqual(r.bloqueios.length, 1);
    assert.ok(r.bloqueios[0].startsWith('Item 1: '));
    assert.ok(/dPerda|perda/.test(r.bloqueios[0]));
});

test('montar: sem ibsItem é igual a hoje (linhas não ganham chave)', () => {
    const emp = emp3c1('normal', prod3c1('000', '000001'));
    const a = m3c1(emp), b = m3c1(emp, { ibsItem: {} }), c = m3c1(emp, { ibsItem: null });
    assert.deepStrictEqual(b, a);
    assert.deepStrictEqual(c, a);
    a.linhas.forEach(l => assert.ok(!('ibsItem' in l)));
});

test('montar: Simples não exige valores da reforma', () => {
    const r = m3c1(emp3c1('simples', prod3c1('811', '811001', { icms_cod: '102', icms_aliq: '' })));
    assert.ok(!r.bloqueios.some(m => /gAjusteCompet|gEstornoCred|gTransfCred|gCredPres/.test(m)));
});

// ---------- 3c2a Task 2: IBS/CBS no Simples com a opcao pelo regime regular ----------
const trib1 = Object.assign({}, TRIB_3C1, { tp_regime_ibscbs: '1' });
const empSn = (regime, item, trib) => Object.assign(emp3c1(regime, item), { nfe: { natureza_operacao: 'Venda', emite: true, trib } });
const MSG_SEM_GERA = n => 'Item ' + n + ': esta empresa não gera IBS/CBS na NF-e com este regime e este tpRegimeIBSCBS; apague os valores da reforma deste item.';

test('montar: Simples com a opção calcula o IBS/CBS', () => {
    const sn = m3c1(empSn('simples', prod3c1('000', '000001', { icms_cod: '102', icms_aliq: '' }), trib1));
    const nm = m3c1(emp3c1('normal', prod3c1('000', '000001')));
    assert.deepStrictEqual(sn.bloqueios, []);
    assert.ok(sn.linhas[0].calculo.ibscbs.grupo);
    assert.ok(sn.totais.ibs > 0);
    assert.strictEqual(sn.linhas[0].calculo.ibscbs.somas.vIBS, nm.linhas[0].calculo.ibscbs.somas.vIBS);
});

test('montar: Simples sem a opção não calcula', () => {
    const r = m3c1(emp3c1('simples', prod3c1('000', '000001', { icms_cod: '102', icms_aliq: '' })));
    assert.strictEqual(r.linhas[0].calculo.ibscbs, null);
    assert.deepStrictEqual(r.bloqueios, []);
});

test('montar: valor da reforma sem IBS/CBS', () => {
    const aj = { ajuste: { competApur: '2026-12', vIBS: '1,50', vCBS: '2' } };
    const it = () => prod3c1('811', '811001', { icms_cod: '102', icms_aliq: '' });
    const sem = empSn('simples', it(), TRIB_3C1);
    const ch = m3c1(sem).linhas.map(l => l.chave);
    const r = m3c1(sem, { ibsItem: { [ch[0]]: aj } });
    assert.deepStrictEqual(r.bloqueios.filter(m => /não gera IBS\/CBS/.test(m)), [MSG_SEM_GERA(1)]);
    // com a opcao e produto 811 valido: nenhuma
    const com = empSn('simples', it(), trib1);
    const ch2 = m3c1(com).linhas.map(l => l.chave);
    const r2 = m3c1(com, { ibsItem: { [ch2[0]]: aj, [ch2[1]]: aj } });
    assert.ok(!r2.bloqueios.some(m => /não gera IBS\/CBS/.test(m)), r2.bloqueios.join('|'));
    assert.deepStrictEqual(r2.bloqueios, []);
    // Regime Normal sem aliquota valida: so as mensagens de aliquota
    const semAliq = Object.assign(emp3c1('normal', prod3c1('811', '811001')), { nfe: { natureza_operacao: 'Venda', emite: true, trib: { ind_pres: '1' } } });
    const r3 = m3c1(semAliq, { ibsItem: { [m3c1(semAliq).linhas[0].chave]: aj } });
    // as mensagens de aliquota da empresa vem do XML (validarNfe com o regime); aqui so nunca a do item
    assert.ok(!r3.bloqueios.some(m => /não gera IBS\/CBS/.test(m)));
    assert.strictEqual(r3.linhas[0].calculo.ibscbs, null);
});

test('montar: Simples com a opção e produto sem CST', () => {
    const r = m3c1(empSn('simples', prod3c1('', '', { icms_cod: '102', icms_aliq: '', ibscbs: { cst: '', cclasstrib: '' } }), trib1));
    assert.ok(r.bloqueios.includes('Produto fiscal "Cortina": IBS/CBS: informe o CST e o cClassTrib do IBS/CBS no produto (a empresa optou pelo regime regular do IBS/CBS no Simples Nacional, tpRegimeIBSCBS 1).'), r.bloqueios.join('|'));
});

// ---------- 3c2a: destinatario sem endereco (cMunFGIBS + presenca 5) ----------
const SEM_END_N = { nome: 'Maria', doc: '529.982.247-25', ie: '', uf: 'SP' };
const msgsEnd = r => r.bloqueios.filter(m => /^Destinatário: informe (a rua|o número|o bairro|a cidade|o código IBGE)|CEP deve ter/.test(m));
test('montar: destinatário sem endereço com cMunFGIBS e presença 5', () => {
    const op = OP_VENDA({ indPres: '5', reforma: { cMunFGIBS: '3550308' } });
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: SEM_END_N, operacao: op });
    assert.deepStrictEqual(msgsEnd(r), [], r.bloqueios.join('|'));
    const sn = N.montar({ pedido: pedAv, empresa: empAv, destinatario: Object.assign({}, SEM_END_N, { nome: '' }), operacao: op });
    assert.ok(sn.bloqueios.includes('Destinatário: informe o nome.'));
    const sd = N.montar({ pedido: pedAv, empresa: empAv, destinatario: Object.assign({}, SEM_END_N, { doc: '' }), operacao: op });
    assert.ok(sd.bloqueios.includes('Destinatário: informe o CPF ou CNPJ.'));
    const su = N.montar({ pedido: pedAv, empresa: empAv, destinatario: Object.assign({}, SEM_END_N, { uf: '' }), operacao: op });
    assert.ok(su.bloqueios.includes('Destinatário: informe a UF.'));
});
test('montar: sem cMunFGIBS o endereço continua exigido', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: SEM_END_N, operacao: OP_VENDA({ indPres: '5' }) });
    ['Destinatário: informe a rua.', 'Destinatário: informe o número.', 'Destinatário: informe o bairro.', 'Destinatário: informe a cidade.',
        'Destinatário: CEP deve ter 8 dígitos.', 'Destinatário: informe o código IBGE do município (7 dígitos).'].forEach(m => assert.ok(r.bloqueios.includes(m), m));
});
test('montar: presença 1 com cMunFGIBS exige o endereço e acusa o município', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: SEM_END_N, operacao: OP_VENDA({ indPres: '1', reforma: { cMunFGIBS: '3550308' } }) });
    assert.ok(r.bloqueios.includes('Destinatário: informe a rua.'));
    assert.ok(r.erros.some(m => /cMunFGIBS\) só se informa com a presença "5/.test(m)), r.erros.join('|'));
});
test('montar: validarReforma entra em erros', () => {
    const r = N.montar({ pedido: pedAv, empresa: empAv, destinatario: DEST, operacao: OP_VENDA({ reforma: { cIndOp: '12' } }) });
    assert.ok(r.erros.some(m => /cIndOp\) deve ter 6 dígitos/.test(m)), r.erros.join('|'));
});
test('devolução de nota sem endereço', () => {
    const xml = xmlOriginal().replace(/<enderDest>.*?<\/enderDest>/, '');
    const d = N.devolucao(devArg({ [chaveAv]: { quantidade: 4 } }, { original: { xml_nfe: xml, tentativa: { id: CH_ORIG, numero: 123 } } }));
    assert.strictEqual(d.ok, true, JSON.stringify(d.erros));
    assert.strictEqual(d.destinatario.nome, 'Maria & Filhos');
    assert.strictEqual(d.destinatario.rua, '');
    assert.strictEqual(d.destinatario.cidade, '');
    const m = N.montar({ pedido: pedAv, empresa: empAv, destinatario: d.destinatario, operacao: OP_DEV(), cfops: { [chaveAv]: '1202' }, devolucao: d });
    assert.ok(m.bloqueios.includes('Destinatário: informe a rua.'), m.bloqueios.join('|'));
});

// ---------- 3c2b Task 3: bemUsado em empresa sem IBS/CBS ----------
test('montar: bemUsado em empresa sem IBS/CBS', () => {
    const it = () => prod3c1('000', '000001', { icms_cod: '102', icms_aliq: '' });
    const sem = empSn('simples', it(), TRIB_3C1);
    const ch = m3c1(sem).linhas.map(l => l.chave);
    const so = m3c1(sem, { ibsItem: { [ch[0]]: { bemUsado: { indBemMovelUsado: '2' } } } });
    assert.ok(!so.bloqueios.some(m => /não gera IBS\/CBS/.test(m)), so.bloqueios.join('|'));
    assert.strictEqual(so.linhas[0].calculo.prod.indBemMovelUsado, '2');
    const dev = m3c1(sem, { ibsItem: { [ch[0]]: { bemUsado: { indBemMovelUsado: '2' }, devUF: { vDevTrib: '1' } } } });
    assert.deepStrictEqual(dev.bloqueios.filter(m => /não gera IBS\/CBS/.test(m)), [MSG_SEM_GERA(1)]);
});

// ---------- NF-e parte 3c3: refItem, pagAntecipadoItem e nota de credito/debito ----------
const NFX3 = require('../js/nfe-xml-core.js');
const chv3 = n => { const c43 = '35261211222333000181550010000001' + String(n).padStart(3, '0') + String(n).padStart(8, '0'); return c43 + NFX3.dv(c43); };
const ped2 = { id: 14, valor: 900, maoObra: 0, desconto_valor: 0, ambientes: [], itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }, { materialId: 'm1', quantidade: 10, subtotal: 400 }] };
const ks2 = () => N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST }).linhas.map(l => l.chave);

test('montar: refItem e pagAntecipadoItem entram so nas linhas que os tem', () => {
    const [k1, k2] = ks2();
    const sem = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST });
    const r = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, refItem: { [k2]: { indRefPerda: ' 2 ' }, [k1]: { indRefPerda: '' }, fora: { indRefPerda: '1' } },
        pagAntecipadoItem: { [k1]: [chv3(1), ' '], [k2]: [] } });
    assert.deepStrictEqual(r.linhas[0].pagAntecipado, [chv3(1)]);
    assert.ok(!('refItem' in r.linhas[0]) && !('pagAntecipado' in r.linhas[1]));
    assert.deepStrictEqual(r.linhas[1].refItem, { indRefPerda: '2' });
    assert.deepStrictEqual(sem.linhas.map(l => Object.keys(l).filter(c => c === 'refItem' || c === 'pagAntecipado')), [[], []]);
    const chavesSem = Object.keys(sem.linhas[0]);
    assert.deepStrictEqual(Object.keys(N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, refItem: {}, pagAntecipadoItem: {} }).linhas[0]), chavesSem);
});

test('montar: erro do indRefPerda e da chave do item com o numero do item', () => {
    const [k1, k2] = ks2();
    const v = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, operacao: OP_VENDA(), refItem: { [k2]: { indRefPerda: '1' } } });
    assert.ok(v.erros.includes('Item 2: o indicador do tributo a estornar (indRefPerda) s\u00f3 vale com os itens referenciados.'), v.erros.join('|'));
    const ruim = chv3(1).slice(0, 43) + (chv3(1)[43] === '0' ? '1' : '0');
    const p = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, operacao: OP_VENDA(), pagAntecipadoItem: { [k1]: [ruim] } });
    assert.ok(p.erros.includes('Item 1: pagamento antecipado: chave 1: o d\u00edgito verificador da chave est\u00e1 errado.'), p.erros.join('|'));
    const orig = { xml_nfe: xmlItens([{ q: '10.0000', vUn: '50.0000000000', v: '500.00', d: '0.00' }, { q: '10.0000', vUn: '40.0000000000', v: '400.00', d: '0.00' }]), tentativa: { id: CH_ORIG } };
    const dev = N.devolucao({ pedido: ped2, empresa: empAv, original: orig, tentativas: [], selecao: { [k2]: { quantidade: 3 } }, finNFe: '4' });
    const m = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, operacao: OP_VENDA({ finNFe: '4', tpNF: '0' }), devolucao: dev, refItem: { [k2]: { indRefPerda: '9' } } });
    assert.ok(m.erros.includes('Item 2: o indicador do tributo a estornar (indRefPerda) s\u00f3 vale com os itens referenciados.'), m.erros.join('|'));
    assert.ok(!m.erros.some(e => /^Item 1: .*(indRefPerda|pagamento)/.test(e)));
    const ok = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, operacao: OP_VENDA({ finNFe: '5', tpNF: '1', refItens: '1', origem: { chave: CH_ORIG } }), refItem: { [k1]: { indRefPerda: '4' } } });
    assert.ok(ok.erros.includes('Item 1: o indicador do tributo a estornar (indRefPerda) deve ser 1, 2 ou 3.'), ok.erros.join('|'));
});

test('devolucao: nota de credito e de debito', () => {
    for (const [fin, nome] of [['5', 'Nota de cr\u00e9dito'], ['6', 'Nota de d\u00e9bito']]) {
        assert.deepStrictEqual(N.devolucao(devArg({}, { finNFe: fin })).erros, [nome + ': escolha pelo menos um item.']);
        assert.deepStrictEqual(N.devolucao(devArg({ [chaveAv]: { quantidade: 1 } }, { finNFe: fin })).erros, ['Item 1: informe o valor (maior que zero).']);
        assert.deepStrictEqual(N.devolucao(devArg({ [chaveAv]: { valor: 100 } }, { finNFe: fin })).erros, ['Item 1: informe a quantidade (maior que zero).']);
        const r = N.devolucao(devArg({ [chaveAv]: { quantidade: 50, valor: 12345 } }, { finNFe: fin }));
        const c = N.devolucao(devArg({ [chaveAv]: { quantidade: 50, valor: 12345 } }, { finNFe: '2' }));
        assert.deepStrictEqual(r.erros, []);
        assert.deepStrictEqual([r.linhas[0].quantidade, r.linhas[0].valor, r.linhas[0].desconto], [50, 12345, 0]);
        assert.deepStrictEqual([r.ide, r.destinatario, r.itens, r.linhas], [c.ide, c.destinatario, c.itens, c.linhas]);
    }
});

// ---------- NF-e parte 3c4: isItem (Imposto Seletivo) ----------
test('montar: isItem entra só nas linhas que o têm', () => {
    const [k1, k2] = ks2();
    const sem = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST });
    const r = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, isItem: { [k2]: { vBCIS: ' 100 ', pIS: '7,5', vIS: '7,50', lixo: 'x' }, [k1]: { vBCIS: '', pIS: ' ' }, fora: { vIS: '1' } } });
    assert.ok(!('isItem' in r.linhas[0]));
    assert.deepStrictEqual(r.linhas[1].isItem, { vBCIS: '100', pIS: '7,5', adRemIS: '', uTrib: '', qTrib: '', vIS: '7,50' });
    assert.deepStrictEqual(sem.linhas.map(l => 'isItem' in l), [false, false]);
    assert.deepStrictEqual(Object.keys(N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, isItem: {} }).linhas[0]), Object.keys(sem.linhas[0]));
    assert.deepStrictEqual(Object.keys(r).sort(), Object.keys(sem).sort());
});

test('montar: erro do IS com o número do item', () => {
    const [k1, k2] = ks2();
    const orig = { xml_nfe: xmlItens([{ q: '10.0000', vUn: '50.0000000000', v: '500.00', d: '0.00' }, { q: '10.0000', vUn: '40.0000000000', v: '400.00', d: '0.00' }]), tentativa: { id: CH_ORIG } };
    const dev = N.devolucao({ pedido: ped2, empresa: empAv, original: orig, tentativas: [], selecao: { [k2]: { quantidade: 3 } }, finNFe: '4' });
    const m = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, operacao: OP_VENDA({ finNFe: '4', tpNF: '0' }), devolucao: dev, isItem: { [k2]: { vIS: '1' } } });
    const msg = 'Item 2: este produto não tem Imposto Seletivo (CST e cClassTrib do IS no produto fiscal); apague os valores do Imposto Seletivo do item.';
    assert.ok(m.erros.includes(msg), m.erros.join('|'));
    assert.ok(!m.erros.some(e => /^Item 1: .*Imposto Seletivo/.test(e)));
    const v = N.montar({ pedido: ped2, empresa: empAv, destinatario: DEST, isItem: { [k1]: { vBCIS: '5' } } });
    assert.ok(v.erros.includes(msg.replace('Item 2', 'Item 1')), v.erros.join('|'));
});
// ---------- 3c4: gTribSN em empresa sem IBS/CBS ----------
test('montar: gTribSN em empresa sem IBS/CBS', () => {
    const it = () => prod3c1('000', '000001', { icms_cod: '102', icms_aliq: '' });
    const sem = empSn('simples', it(), TRIB_3C1);
    const ch = m3c1(sem).linhas.map(l => l.chave);
    const r = m3c1(sem, { ibsItem: { [ch[0]]: { tribSN: { pCBSSN: '1', vCBSSN: '2' } } } });
    assert.deepStrictEqual(r.bloqueios.filter(m => /não gera IBS\/CBS/.test(m)), [MSG_SEM_GERA(1)]);
    const so = m3c1(sem, { ibsItem: { [ch[0]]: { bemUsado: { indBemMovelUsado: '2' } } } });
    assert.ok(!so.bloqueios.some(m => /não gera IBS\/CBS/.test(m)), so.bloqueios.join('|'));
});


// ---------- CNPJ alfanumerico (Receita, jul/2026): destinatario ----------
test('destinatário: CNPJ alfanumérico válido passa; DV errado bloqueia; CPF segue igual', () => {
    const bl = doc => N.montar({ pedido: PEDIDO, empresa: EMPRESA, destinatario: Object.assign({}, DEST, { doc }) }).bloqueios;
    assert.deepStrictEqual(bl('12ABC34501DE35'), []);
    assert.deepStrictEqual(bl('12.abc.345/01de-35'), []);
    assert.deepStrictEqual(bl('1345C3A5000106'), []);
    assert.deepStrictEqual(bl('529.982.247-25'), []);
    assert.deepStrictEqual(bl('11.222.333/0001-81'), []);
    assert.ok(bl('12ABC34501DE36').includes('Destinatário: CPF/CNPJ inválido.'));
    assert.ok(bl('12ABC34501').includes('Destinatário: CPF/CNPJ inválido.'));
    assert.ok(bl('529.982.247-26').includes('Destinatário: CPF/CNPJ inválido.'));
    assert.ok(bl('').includes('Destinatário: informe o CPF ou CNPJ.'));
});

// ---------- NF-e 4b: rateio de frete, seguro e outras despesas ----------
const lin = (v, extra) => Object.assign({ valor: v, desconto: 0, quantidade: 1 }, extra);
const frs = (ls) => ls.map(l => l.frete);

test('ratearCabecalho: R$ 100,00 em 3 itens iguais', () => {
    const r = N.ratearCabecalho([lin(100), lin(100), lin(100)], { vFrete: 10000, vSeg: 0, vOutro: 0 });
    assert.deepStrictEqual(frs(r), [3334, 3333, 3333]);
    assert.strictEqual(N.somarDespesas(r).vFrete, 10000);
});
test('ratearCabecalho: R$ 0,01 em 3 itens iguais', () => {
    assert.deepStrictEqual(frs(N.ratearCabecalho([lin(100), lin(100), lin(100)], { vFrete: 1, vSeg: 0, vOutro: 0 })), [1, 0, 0]);
});
test('ratearCabecalho: pesos 100,00 e 300,00 com R$ 10,01', () => {
    assert.deepStrictEqual(frs(N.ratearCabecalho([lin(10000), lin(30000)], { vFrete: 1001, vSeg: 0, vOutro: 0 })), [250, 751]);
});
test('ratearCabecalho: pesos 1,00, 2,00, 3,00 com R$ 10,00', () => {
    const r = N.ratearCabecalho([lin(100), lin(200), lin(300)], { vFrete: 1000, vSeg: 0, vOutro: 0 });
    assert.deepStrictEqual(frs(r), [167, 333, 500]);
    assert.strictEqual(N.somarDespesas(r).vFrete, 1000);
});
test('ratearCabecalho: pesos todos zero', () => {
    assert.deepStrictEqual(frs(N.ratearCabecalho([lin(0), lin(0), lin(0)], { vFrete: 1000, vSeg: 0, vOutro: 0 })), [334, 333, 333]);
});
test('ratearCabecalho: seguro e outros independentes do frete', () => {
    const r = N.ratearCabecalho([lin(100), lin(300)], { vFrete: 0, vSeg: 1000, vOutro: 401 });
    assert.deepStrictEqual(r.map(l => l.seguro), [250, 750]);
    assert.deepStrictEqual(r.map(l => l.outros), [100, 301]);
    assert.deepStrictEqual(N.somarDespesas(r), { vFrete: 0, vSeg: 1000, vOutro: 401 });
});
test('ratearCabecalho: zero em tudo nao cria campos; sem linhas devolve []', () => {
    const ls = [lin(100), lin(300)];
    const r = N.ratearCabecalho(ls, { vFrete: 0, vSeg: 0, vOutro: 0 });
    assert.deepStrictEqual(r, ls);
    assert.notStrictEqual(r[0], ls[0]);
    assert.deepStrictEqual(N.ratearCabecalho([], { vFrete: 1000, vSeg: 0, vOutro: 0 }), []);
    assert.deepStrictEqual(N.somarDespesas([]), { vFrete: 0, vSeg: 0, vOutro: 0 });
});
test('ratearCabecalho: cabecalho refeito descarta o frete por item anterior', () => {
    const r = N.ratearCabecalho([lin(100, { frete: 999 }), lin(100, { frete: 1 })], { vFrete: 1000, vSeg: 0, vOutro: 0 });
    assert.deepStrictEqual(frs(r), [500, 500]);
});

test('agrupar: nao funde linhas com frete diferente; iguais fundem e somam', () => {
    const base1 = { produto_id: 'cortina', descricao: 'X', quantidade: 1, valor: 1000, desconto: 0 };
    assert.strictEqual(N.agrupar([Object.assign({}, base1, { frete: 100 }), Object.assign({}, base1, { frete: 200 })]).length, 2);
    assert.strictEqual(N.agrupar([Object.assign({}, base1, { seguro: 1 }), Object.assign({}, base1, { seguro: 2 })]).length, 2);
    assert.strictEqual(N.agrupar([Object.assign({}, base1, { outros: 1 }), Object.assign({}, base1)]).length, 2);
    const g = N.agrupar([Object.assign({}, base1, { frete: 100 }), Object.assign({}, base1, { frete: 100 })]);
    assert.strictEqual(g.length, 1);
    assert.deepStrictEqual([g[0].quantidade, g[0].valor, g[0].frete], [2, 2000, 200]);
    const sem = N.agrupar([Object.assign({}, base1), Object.assign({}, base1)]);
    assert.deepStrictEqual(sem, [{ produto_id: 'cortina', descricao: 'X', quantidade: 2, valor: 2000, desconto: 0 }]);
});

const empD = empresaCom('simples', base());
const pedD = { id: 21, valor: 600, maoObra: 0, desconto_valor: 0, ambientes: [amb('Sala', 100), amb('Quarto', 200), amb('Cozinha', 300)] };
const montD = (despesas, ped) => N.montar({ pedido: ped || pedD, empresa: empD, destinatario: DEST, despesas });
test('montar: despesas rateadas nas linhas e no total', () => {
    const sem = N.montar({ pedido: pedD, empresa: empD, destinatario: DEST });
    assert.deepStrictEqual(sem.despesas, { vFrete: 0, vSeg: 0, vOutro: 0 });
    sem.linhas.forEach(l => assert.ok(!('frete' in l)));
    const com = montD({ vFrete: 10000, vSeg: 0, vOutro: 0 });
    assert.strictEqual(com.totais.vFrete, 10000);
    assert.strictEqual(com.totais.vNF, sem.totais.vNF + 10000);
    assert.strictEqual(com.linhas.reduce((s, l) => s + l.frete, 0), 10000);
    assert.strictEqual(com.divisao.linhas.reduce((s, l) => s + l.frete, 0), 10000);
    assert.deepStrictEqual(com.despesas, { vFrete: 10000, vSeg: 0, vOutro: 0 });
});
test('montar: campo editado no item vence o rateio e o cabecalho vira a soma', () => {
    const r = montD({ vFrete: 10000, vSeg: 0, vOutro: 0, itens: { 0: { frete: 5000 } } });
    assert.strictEqual(r.divisao.linhas[0].frete, 5000);
    assert.strictEqual(r.despesas.vFrete, 5000 + r.divisao.linhas[1].frete + r.divisao.linhas[2].frete);
    assert.notStrictEqual(r.despesas.vFrete, 10000);
    assert.strictEqual(r.totais.vFrete, r.despesas.vFrete);
});
test('montar: servico fica fora do rateio e pedido so de servico avisa', () => {
    const r = montD({ vFrete: 1000, vSeg: 0, vOutro: 0 }, { id: 22, valor: 800, maoObra: 200, desconto_valor: 0, ambientes: [amb('Sala', 600)] });
    assert.strictEqual(r.divisao.servico.bruto, 20000);
    assert.ok(!('frete' in r.divisao.servico));
    assert.strictEqual(r.despesas.vFrete, 1000);
    const so = montD({ vFrete: 1000, vSeg: 0, vOutro: 0 }, { id: 23, valor: 200, maoObra: 200, desconto_valor: 0, ambientes: [] });
    assert.deepStrictEqual(so.linhas, []);
    assert.deepStrictEqual(so.despesas, { vFrete: 0, vSeg: 0, vOutro: 0 });
    assert.ok(so.bloqueios.some(m => /nenhuma peça/.test(m)));
    const zero = montD({ vFrete: 0, vSeg: 0, vOutro: 0 }, { id: 23, valor: 200, maoObra: 200, desconto_valor: 0, ambientes: [] });
    assert.ok(!zero.bloqueios.some(m => /nenhuma peça/.test(m)));
});
test('montar: frete em linhas com valor zero reparte em partes iguais', () => {
    const r = montD({ vFrete: 1000, vSeg: 0, vOutro: 0 }, { id: 24, valor: 0, maoObra: 0, desconto_valor: 0, ambientes: [amb('A', 0), amb('B', 0), amb('C', 0)] });
    assert.deepStrictEqual(r.divisao.linhas.map(l => l.frete), [334, 333, 333]);
});
test('montar: sem arg.despesas o retorno nao muda e devolucao nao recebe rateio', () => {
    const a = N.montar({ pedido: pedD, empresa: empD, destinatario: DEST });
    const b = N.montar({ pedido: pedD, empresa: empD, destinatario: DEST, despesas: undefined });
    assert.deepStrictEqual(b, a);
});
test('montar: vNF e pagamento seguem', () => {
    const NPg = require('../js/nota-pagamento-core.js');
    const r = montD({ vFrete: 5000, vSeg: 0, vOutro: 0 });
    const pag = NPg.normalizar({ linhas: [{ tPag: '01' }] });
    assert.deepStrictEqual(NPg.validarTotais(pag, { vNF: r.totais.vNF, finNFe: '1' }), []);
});
