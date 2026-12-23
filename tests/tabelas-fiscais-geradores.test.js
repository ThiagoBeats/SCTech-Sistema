'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const comum = require('../tools/tabelas-fiscais/comum');
const gerarXsd = require('../tools/tabelas-fiscais/gerar-xsd');

const META = { titulo: 'T', fonte: 'f', url: '', ato_ou_versao: 'v', vigente_em: '' };
const OPC = { formato: /^\d$/, minimo: 1 };
function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'tabfisc-')); }

test('escreverTabela: duplicado falha e nao escreve', () => {
    const dir = tmp();
    assert.throws(() => comum.escreverTabela('x', META, [{ codigo: '1', descricao: '' }, { codigo: '1', descricao: '' }], Object.assign({ dir }, OPC)), /duplicado/);
    assert.ok(!fs.existsSync(path.join(dir, 'x.js')));
});

test('escreverTabela: abaixo do minimo falha e nao escreve', () => {
    const dir = tmp();
    assert.throws(() => comum.escreverTabela('x', META, [{ codigo: '1', descricao: '' }, { codigo: '2', descricao: '' }], { formato: /^\d$/, minimo: 3, dir }), /minimo/);
    assert.ok(!fs.existsSync(path.join(dir, 'x.js')));
});

test('escreverTabela: formato invalido falha', () => {
    const dir = tmp();
    assert.throws(() => comum.escreverTabela('x', META, [{ codigo: 'A', descricao: '' }], Object.assign({ dir }, OPC)), /formato/);
});

test('escreverTabela: ordena por codigo, preenche meta e gera UMD carregavel', () => {
    const dir = tmp();
    const itens = [{ codigo: '10', descricao: 'b' }, { codigo: '2', descricao: 'a' }];
    const caminho = comum.escreverTabela('x', META, itens, { formato: /^\d+$/, minimo: 2, dir });
    const t = require(caminho);
    assert.deepStrictEqual(t.itens.map(i => i.codigo), ['2', '10']);
    assert.strictEqual(t.meta.total, 2);
    assert.strictEqual(t.meta.nome, 'x');
    assert.match(t.meta.gerado_em, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(fs.readFileSync(caminho, 'utf8'), /^\/\/ GERADO por tools\/tabelas-fiscais\//);
    const raiz = {};
    new Function('self', fs.readFileSync(caminho, 'utf8').replace('typeof self !== \'undefined\' ? self : this', 'self'))(raiz);
    assert.strictEqual(raiz.TabelasFiscais.x.itens.length, 2);
});

test('lerCsv e exigirColunas', () => {
    const { cabecalho, linhas } = comum.lerCsv(path.join(__dirname, 'fixtures', 'tabelas-fiscais', 'amostra.csv'));
    assert.deepStrictEqual(cabecalho, ['codigo', 'descricao']);
    assert.deepStrictEqual(linhas, [['1', 'Um'], ['2', 'Dois']]);
    comum.exigirColunas(cabecalho, ['codigo']);
    assert.throws(() => comum.exigirColunas(cabecalho, ['vigencia']), /vigencia/);
});

const xsd = ['leiauteNFe_v4.00.xsd', 'tiposBasico_v4.00.xsd'].map(n => fs.readFileSync(path.join(__dirname, '..', 'servidor', 'schemas', 'nfe', n), 'utf8'));
const tab = gerarXsd.extrair(xsd);
const cods = n => tab[n].map(i => i.codigo);

test('extrair: tabelas simples do XSD oficial', () => {
    assert.deepStrictEqual(cods('origem'), ['0', '1', '2', '3', '4', '5', '6', '7', '8']);
    assert.deepStrictEqual(cods('fin_nfe'), ['1', '2', '3', '4', '5', '6']);
    assert.deepStrictEqual(cods('mod_frete'), ['0', '1', '2', '3', '4', '9']);
    assert.deepStrictEqual(cods('ind_pres'), ['0', '1', '2', '3', '4', '5', '9']);
});

test('extrair: tp_nf, id_dest, ind_final, ind_iedest e ind_intermed do XSD oficial', () => {
    assert.deepStrictEqual(cods('tp_nf'), ['0', '1']);
    assert.deepStrictEqual(cods('id_dest'), ['1', '2', '3']);
    assert.deepStrictEqual(cods('ind_final'), ['0', '1']);
    assert.deepStrictEqual(cods('ind_iedest'), ['1', '2', '9']);
    assert.deepStrictEqual(cods('ind_intermed'), ['0', '1']);
    for (const n of ['tp_nf', 'id_dest', 'ind_final', 'ind_iedest', 'ind_intermed']) assert.ok(tab[n].every(i => i.descricao.trim()), n + ' com descricao vazia');
    assert.match(tab.tp_nf.find(i => i.codigo === '1').descricao, /sa[ií]da/i);
    assert.match(tab.ind_iedest.find(i => i.codigo === '9').descricao, /n[ãa]o contribuinte/i);
});

test('extrair: tipos de nota de crédito e de débito e indRefPerda do XSD oficial', () => {
    assert.deepStrictEqual(cods('tp_nf_credito'), ['01', '02', '03', '04', '05', '06']);
    assert.deepStrictEqual(cods('tp_nf_debito'), ['01', '02', '03', '04', '05', '06', '07', '08', '09']);
    assert.deepStrictEqual(cods('ind_ref_perda'), ['1', '2', '3']);
    for (const n of ['tp_nf_credito', 'tp_nf_debito', 'ind_ref_perda']) {
        assert.ok(tab[n].every(i => i.descricao.trim()), n + ' com descricao vazia');
        assert.ok(tab[n].every(i => !i.descricao.includes('\n')), n + ' com quebra de linha');
    }
    const d = (n, c) => tab[n].find(i => i.codigo === c).descricao;
    assert.strictEqual(d('tp_nf_credito', '04'), 'Redução de valores ou quantidades');
    assert.strictEqual(d('tp_nf_debito', '04'), 'Multa e juros');
    assert.strictEqual(d('tp_nf_debito', '06'), 'Pagamento antecipado');
    assert.strictEqual(d('tp_nf_debito', '09'), 'Retorno por recusa parcial na entrega (emitida pelo Destinatário)');
    assert.ok(d('tp_nf_credito', '02').startsWith('Apropriação de crédito presumido de IBS'));
    assert.ok(d('tp_nf_credito', '02').includes('(art. 450, § 1º, LC 214/25)'));
    assert.strictEqual(d('ind_ref_perda', '1'), 'IBS/CBS');
    assert.strictEqual(d('ind_ref_perda', '2'), 'ICMS');
    assert.strictEqual(d('ind_ref_perda', '3'), 'IBS/CBS e ICMS');
});

test('extrair: ind_op_cn do XSD oficial', () => {
    assert.deepStrictEqual(cods('ind_op_cn'), ['1', '2', '3', '4', '5']);
    assert.ok(tab.ind_op_cn.every(i => i.descricao.trim()), 'descricao vazia');
    assert.ok(tab.ind_op_cn.every(i => !i.descricao.includes('\n')), 'quebra de linha');
    const d = c => tab.ind_op_cn.find(i => i.codigo === c).descricao;
    assert.ok(d('1').startsWith('Contranota de fixação'));
    assert.ok(d('2').startsWith('Contranota simples'));
    assert.ok(d('3').startsWith('NF-e de Entrada de complementação'));
    assert.strictEqual(d('4'), 'NF-e de Entrada, sem emissão de nota pelo produtor rural');
    assert.ok(d('5').startsWith('NF-e de Entrada, com emissão de nota posterior'));
});

test('extrair: tp_integra do XSD oficial', () => {
    assert.deepStrictEqual(cods('tp_integra'), ['1', '2']);
    assert.ok(tab.tp_integra.every(i => i.descricao.trim()), 'descricao vazia');
    assert.ok(tab.tp_integra.every(i => !i.descricao.includes('\n')), 'quebra de linha');
    const d = c => tab.tp_integra.find(i => i.codigo === c).descricao;
    assert.ok(d('1').startsWith('Pagamento integrado com o sistema de automação da empresa'));
    assert.ok(d('2').startsWith('Pagamento não integrado'));
});

test('extrair: correcao de erro de digitacao do XSD so atinge ind_iedest 1', () => {
    assert.deepStrictEqual(gerarXsd.CORRECOES, { ind_iedest: { '1': 'Contribuinte ICMS' } });
    assert.strictEqual(tab.ind_iedest.find(i => i.codigo === '1').descricao, 'Contribuinte ICMS');
    assert.strictEqual(tab.ind_iedest.find(i => i.codigo === '2').descricao, 'Contribuinte isento de inscrição');
    assert.strictEqual(tab.ind_iedest.find(i => i.codigo === '9').descricao, 'Não Contribuinte');
});

test('extrair: CSOSN e CST ICMS com grupos', () => {
    const c101 = tab.csosn.find(i => i.codigo === '101');
    assert.deepStrictEqual(c101.grupos, ['ICMSSN101']);
    assert.ok(tab.cst_icms.find(i => i.codigo === '00').grupos.includes('ICMS00'));
});

test('extrair: IPI e PIS/COFINS nao vazios e PIS = COFINS (senao extrair lanca)', () => {
    assert.ok(cods('cst_ipi').includes('50') && cods('cst_ipi').includes('99'));
    assert.ok(cods('cst_pis_cofins').includes('01') && cods('cst_pis_cofins').includes('99'));
});

test('extrair: XSD sem os elementos esperados falha', () => {
    assert.throws(() => gerarXsd.extrair('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"></xs:schema>'));
});

test('gerar: escreve as 21 tabelas num diretorio temporario e todas carregam', () => {
    const dir = tmp();
    const caminhos = gerarXsd.gerar({ dir });
    assert.strictEqual(caminhos.length, 21);
    for (const c of caminhos) {
        const t = require(c);
        assert.strictEqual(t.meta.total, t.itens.length);
        assert.ok(t.meta.titulo && t.meta.ato_ou_versao);
    }
});

const desc = (n, c) => tab[n].find(i => i.codigo === c).descricao;

test('extrair: descricoes oficiais vindas da documentacao do grupo', () => {
    assert.strictEqual(desc('cst_pis_cofins', '49'), 'Outras Operações de Saída');
    assert.strictEqual(desc('cst_pis_cofins', '75'), 'Operação de Aquisição por Substituição Tributária');
    assert.strictEqual(desc('cst_pis_cofins', '98'), 'Outras Operações de Entrada');
    assert.strictEqual(desc('cst_icms', '51'), 'Tributação com Diferimento');
    assert.ok(desc('csosn', '900'));
    // um codigo nao recebe o paragrafo inteiro de varios codigos
    assert.ok(desc('cst_pis_cofins', '49').length < 60);
});

test('extrair: conteudo de mod_bc, mod_bc_st e mot_des_icms', () => {
    assert.deepStrictEqual(cods('mod_bc'), ['0', '1', '2', '3']);
    assert.deepStrictEqual(cods('mod_bc_st'), ['0', '1', '2', '3', '4', '5', '6']);
    assert.strictEqual(desc('mod_bc', '3'), 'Valor da Operação');
    assert.ok(cods('mot_des_icms').includes('9') && cods('mot_des_icms').includes('90'));
    assert.ok(tab.mot_des_icms.every(i => i.descricao));
});

test('extrair: CST de PIS e COFINS divergentes lancam erro', () => {
    const leiaute = xsd[0];
    const ini = leiaute.indexOf('name="COFINSOutr"');
    const pos = leiaute.indexOf('<xs:enumeration value="98"/>', ini);
    assert.ok(ini > 0 && pos > ini);
    const alterado = leiaute.slice(0, pos) + '<xs:enumeration value="97"/>' + leiaute.slice(pos + '<xs:enumeration value="98"/>'.length);
    assert.throws(() => gerarXsd.extrair([alterado, xsd[1]]), /divergem/);
});

test('gerar: falha de validacao em qualquer tabela nao escreve nenhuma', () => {
    const dir = tmp();
    const orig = gerarXsd.REGRAS.mod_frete.minimo;
    gerarXsd.REGRAS.mod_frete.minimo = 99;
    try {
        assert.throws(() => gerarXsd.gerar({ dir }), /minimo/);
    } finally { gerarXsd.REGRAS.mod_frete.minimo = orig; }
    assert.deepStrictEqual(fs.readdirSync(dir), []);
});

test('_metas.js: igual aos metas das 26 tabelas geradas (sem carregar itens)', () => {
    const dir = path.join(__dirname, '..', 'js', 'tabelas-fiscais');
    const metas = require(path.join(dir, '_metas.js'));
    const { TITULOS } = require('../js/tabelas-fiscais-core.js');
    assert.deepStrictEqual(Object.keys(metas).sort(), Object.keys(TITULOS).sort());
    for (const nome of Object.keys(TITULOS)) assert.deepStrictEqual(metas[nome], require(path.join(dir, nome + '.js')).meta, nome);
});

test('escreverTabela refaz o _metas.js do diretorio', () => {
    const dir = tmp();
    comum.escreverTabela('x', META, [{ codigo: '1', descricao: 'a' }], Object.assign({ dir }, OPC));
    comum.escreverTabela('y', META, [{ codigo: '2', descricao: 'b' }], Object.assign({ dir }, OPC));
    const metas = require(path.join(dir, '_metas.js'));
    assert.deepStrictEqual(Object.keys(metas).sort(), ['x', 'y']);
    assert.strictEqual(metas.y.total, 1);
});

test('gerar-todas para no primeiro gerador que falha', () => {
    const t = fs.readFileSync(path.join(__dirname, '..', 'tools', 'tabelas-fiscais', 'gerar-todas.js'), 'utf8');
    assert.match(t, /process\.exit\(1\)/);
    assert.doesNotMatch(t, /falhas\+\+/);
});
