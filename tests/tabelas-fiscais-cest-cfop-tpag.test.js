'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const gerarCest = require('../tools/tabelas-fiscais/gerar-cest');
const gerarCfop = require('../tools/tabelas-fiscais/gerar-cfop');
const gerarTpag = require('../tools/tabelas-fiscais/gerar-tpag');
const gerarTband = require('../tools/tabelas-fiscais/gerar-tband');
const comum = require('../tools/tabelas-fiscais/comum');

const FX = path.join(__dirname, 'fixtures', 'tabelas-fiscais');
const pagina = () => fs.readFileSync(path.join(FX, 'cest-amostra.html'), 'utf8');
const itensCest = () => gerarCest.montar(gerarCest.dividirAnexos(pagina()));

test('CEST dividirAnexos: anexos I a XXVII, sem o formulario', () => {
    const a = gerarCest.dividirAnexos(pagina());
    assert.strictEqual(a.length, 4);
    assert.ok(!a.some(h => /FORMUL/.test(h)));
    assert.deepStrictEqual(gerarCest.segmentos(a[0]), { '01': 'Autopeças', '02': 'Bebidas alcoólicas, exceto cerveja e chope', '03': 'Cervejas, chopes, refrigerantes, águas e outras bebidas' });
});

test('CEST montar: mesmo CEST em varias linhas vira 1 item com as NCM juntas', () => {
    const it = itensCest().find(i => i.codigo === '0100100');
    assert.deepStrictEqual(it.ncms, ['38151210', '38151290', '3917']);
    assert.strictEqual(it.segmento, 'Autopeças');
    assert.strictEqual(itensCest().filter(i => i.codigo === '0100100').length, 1);
});

test('CEST montar: NCM como publicada sem pontos, entidades decodificadas, codigo de 7 digitos', () => {
    const itens = itensCest();
    const c = itens.find(i => i.codigo === '0100200');
    assert.deepStrictEqual(c.ncms, ['40103', '59100000']);
    assert.strictEqual(c.descricao, 'Correias & “correntes”');
    assert.deepStrictEqual(itens.find(i => i.codigo === '0100700').ncms, ['87089990']);
    assert.ok(itens.every(i => /^\d{7}$/.test(i.codigo)));
});

test('CEST montar: descarta REVOGADO e redacao antiga, guarda a vigente', () => {
    const itens = itensCest();
    assert.strictEqual(itens.find(i => i.codigo === '0100400'), undefined);
    assert.strictEqual(itens.find(i => i.codigo === '0100500').descricao, 'Queijos, nova redação');
    assert.strictEqual(itens.find(i => i.codigo === '0300600'), undefined);
});

test('CEST montar: capitulos ficam fora das NCM; estrutura inesperada lanca erro', () => {
    const c = itensCest().find(i => i.codigo === '0100600');
    assert.deepStrictEqual(c.ncms, []);
    assert.strictEqual(c.capitulos, 'Capítulos 33 e 34');
    assert.throws(() => gerarCest.montar([]), /nenhum anexo/);
    assert.throws(() => gerarCest.montar(['<p>sem segmentos</p>']), /anexo I/);
    assert.throws(() => gerarCest.dividirAnexos('<html></html>'), /nenhum anexo/);
});

test('CEST montar: CEST com redacoes diferentes une as NCM de todas as linhas (fonte oficial salva)', () => {
    const html = fs.readFileSync(path.join(__dirname, '..', 'tools', 'tabelas-fiscais', 'fontes', 'cest', 'cv142-18-2026-12-20.html'), 'utf8');
    const it = gerarCest.montar(gerarCest.dividirAnexos(html)).find(i => i.codigo === '0301000');
    assert.ok(it.ncms.includes('2202'), 'CEST 03.010.00 deve incluir a NCM 2202');
});

test('CEST gerar: total abaixo do minimo nao escreve arquivo', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cest-'));
    const dirFontes = fs.mkdtempSync(path.join(os.tmpdir(), 'cestf-'));
    fs.copyFileSync(path.join(FX, 'cest-amostra.html'), path.join(dirFontes, 'cv142-18-2026-12-20.html'));
    assert.throws(() => gerarCest.gerar({ dir, dirFontes }), /minimo/);
    assert.deepStrictEqual(fs.readdirSync(dir), []);
    const arq = gerarCest.gerar({ dir, dirFontes, minimo: 1 });
    const t = require(arq);
    assert.strictEqual(t.meta.nome, 'cest');
    assert.strictEqual(t.meta.total, t.itens.length);
});

const CAB_CFOP = ['CFOP', 'Início de vigência', 'Fim de vigência', 'indNFe', 'Título do CFOP', 'Descrição (nota explicativa)'];

test('CFOP montar: codigo de 4 digitos, datas do Excel, titulo sem ponto final', () => {
    const itens = gerarCfop.montar([CAB_CFOP,
        ['5102', '38718', null, '1', 'Venda de mercadoria adquirida ou recebida de terceiros.', 'nota']]);
    assert.deepStrictEqual(itens, [{ codigo: '5102', descricao: 'Venda de mercadoria adquirida ou recebida de terceiros', inicio: '2006-01-01' }]);
    const v = gerarCfop.montar([CAB_CFOP, ['5.102', '38718', '44348', '1', 'T', 'n']]);
    assert.deepStrictEqual([v[0].codigo, v[0].fim], ['5102', '2021-06-01']);
});

test('CFOP montar: sem coluna de titulo lanca erro; titulos de grupo (1.000, 5.100) sao descartados', () => {
    assert.throws(() => gerarCfop.montar([['CFOP', 'Início de vigência', 'Fim de vigência'], ['5102', '38718']]), /Título do CFOP/);
    const itens = gerarCfop.montar([CAB_CFOP, ['1.000', '38718', null, '1', 'ENTRADAS', 'n'], ['5.100', '38718', null, '1', 'VENDAS', 'n'], ['5.102', '38718', null, '1', 'Venda', 'n']]);
    assert.deepStrictEqual(itens.map(i => i.codigo), ['5102']);
    assert.throws(() => comum.validarTabela('cfop', [{ codigo: '510', descricao: 'x' }], { formato: gerarCfop.REGRA.formato, minimo: 0 }), /formato/);
});

test('tPag montar: itens com vigencia e observacao; sem coluna descricao lanca erro', () => {
    const itens = gerarTpag.montar([['Tabela dos meios de pagamento'], ['tPag', 'Descrição', 'dIniVig ', 'dFimVig', 'Observações'],
        ['01', 'Dinheiro', '43831'],
        ['99', 'Outros', '43831', '45000', 'Quando o pagamento não estiver no rol.\r\nOutra linha']]);
    assert.deepStrictEqual(itens[0], { codigo: '01', descricao: 'Dinheiro', inicio: '2020-01-01' });
    assert.strictEqual(itens[1].fim, '2023-03-15');
    assert.strictEqual(itens[1].observacao, 'Quando o pagamento não estiver no rol. Outra linha');
    assert.throws(() => gerarTpag.montar([['tPag', 'Nome', 'dIniVig', 'dFimVig'], ['01', 'Dinheiro']]), /Descrição/);
    assert.throws(() => gerarTpag.montar([['x']]), /tPag/);
});

test('tabelas geradas de CEST, CFOP e tPag: formato e itens esperados', () => {
    const cfop = require('../js/tabelas-fiscais/cfop.js'), tpag = require('../js/tabelas-fiscais/tpag.js'), cest = require('../js/tabelas-fiscais/cest.js');
    for (const [t, nome] of [[cfop, 'cfop'], [tpag, 'tpag'], [cest, 'cest']]) {
        assert.strictEqual(t.meta.nome, nome);
        assert.strictEqual(t.meta.total, t.itens.length);
        assert.ok(t.itens.every(i => !/[<>]|&[a-z]+;/.test(i.descricao)));
    }
    assert.ok(cfop.itens.find(i => i.codigo === '5102') && cfop.itens.find(i => i.codigo === '6102'));
    assert.ok(cfop.itens.length >= 500 && cest.itens.length >= 900 && tpag.itens.length >= 15);
    assert.ok(tpag.itens.every(i => /^\d{2}$/.test(i.codigo)));
});

test('tBand montar: itens com vigencia; sem coluna Operadora lanca erro', () => {
    const itens = gerarTband.montar([['Tabela de bandeiras'], ['tBand', 'Operadora', 'dIniVig ', 'dFimVig'], ['01', 'Visa', '43831'], []]);
    assert.deepStrictEqual(itens, [{ codigo: '01', descricao: 'Visa', inicio: '2020-01-01' }]);
    assert.throws(() => gerarTband.montar([['tBand', 'Nome', 'dIniVig', 'dFimVig']]), /Operadora/);
    assert.throws(() => gerarTband.montar([['x']]), /tBand/);
});

test('tabela gerada de tBand: 28 bandeiras da planilha oficial', () => {
    const t = require('../js/tabelas-fiscais/tband.js');
    assert.strictEqual(t.meta.nome, 'tband');
    assert.strictEqual(t.meta.total, 28);
    const d = c => t.itens.find(i => i.codigo === c).descricao;
    assert.strictEqual(d('06'), 'Elo');
    assert.strictEqual(d('18'), 'JcB');
    assert.strictEqual(d('27'), 'Ticket');
    assert.strictEqual(d('99'), 'Outros');
    assert.ok(t.itens.every(i => i.inicio === '2020-01-01' && i.fim === undefined));
    const esperados = []; for (let n = 1; n <= 27; n++) esperados.push(String(n).padStart(2, '0')); esperados.push('99');
    assert.deepStrictEqual(t.itens.map(i => i.codigo), esperados);
    assert.ok(t.itens.every(i => !i.descricao.includes('<')));
});

test('tBand gerar: a tabela gravada esta em dia', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tband-'));
    const arq = gerarTband.gerar({ dir });
    const sem = s => s.replace(/"gerado_em":"[^"]*"/, '');
    const versionado = fs.readFileSync(path.join(__dirname, '..', 'js', 'tabelas-fiscais', 'tband.js'), 'utf8');
    assert.strictEqual(sem(fs.readFileSync(arq, 'utf8')), sem(versionado));
});
