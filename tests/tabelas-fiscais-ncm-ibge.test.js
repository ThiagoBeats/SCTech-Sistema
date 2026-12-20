'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const gerarNcm = require('../tools/tabelas-fiscais/gerar-ncm');
const gerarIbge = require('../tools/tabelas-fiscais/gerar-ibge');
const gerarPaises = require('../tools/tabelas-fiscais/gerar-paises');

const FX = path.join(__dirname, 'fixtures', 'tabelas-fiscais');
const lerFx = n => JSON.parse(fs.readFileSync(path.join(FX, n), 'utf8'));

test('NCM montar: 8 digitos, hierarquia com " › ", sem "-" iniciais', () => {
    const itens = gerarNcm.montar(lerFx('ncm-amostra.json'));
    const it = itens.find(i => i.codigo === '63039200');
    assert.ok(it);
    assert.ok(it.descricao.includes(' › '));
    assert.ok(!it.descricao.startsWith('-'));
    assert.ok(!/(^| › )-/.test(it.descricao));
    assert.ok(it.descricao.startsWith('Outros artigos têxteis confeccionados'));
    assert.ok(it.descricao.endsWith('De fibras sintéticas'));
    assert.strictEqual(it.inicio, '2022-04-01');
    assert.strictEqual(it.fim, undefined);
    assert.ok(itens.every(i => /^\d{8}$/.test(i.codigo)));
});

test('NCM montar: vencido mantem fim e codigo com pontos vira 8 digitos', () => {
    const itens = gerarNcm.montar(lerFx('ncm-amostra.json'));
    const v = itens.find(i => i.codigo === '63039110');
    assert.deepStrictEqual([v.inicio, v.fim], ['2000-01-01', '2022-03-31']);
    assert.ok(itens.find(i => i.codigo === '63031900') === undefined);
    assert.ok(itens.find(i => i.codigo === '63031910'));
});

test('NCM montar: estrutura inesperada lanca erro; metaDe le ato e vigencia', () => {
    assert.throws(() => gerarNcm.montar({}), /Nomenclaturas/);
    const m = gerarNcm.metaDe(lerFx('ncm-amostra.json'), '2026-12-20', 'ncm-2026-12-20.json');
    assert.strictEqual(m.vigente_em, '2026-12-19');
    assert.ok(m.ato_ou_versao);
    assert.throws(() => gerarNcm.metaDe({ Ato: 'x' }, 'd', 'a'), /Data_Ultima/);
});

test('NCM gerar: amostra pequena fica abaixo do minimo e nao escreve', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabfisc-'));
    const arq = path.join(dir, 'ncm-2026-01-01.json');
    assert.throws(() => require('../tools/tabelas-fiscais/comum').escreverTabela('ncm', {}, gerarNcm.montar(lerFx('ncm-amostra.json')), Object.assign({ dir }, gerarNcm.REGRA)), /minimo/);
    assert.ok(!fs.existsSync(path.join(dir, 'ncm.js')) && !fs.existsSync(arq));
});

test('IBGE: municipios e UFs', () => {
    const m = gerarIbge.montarMunicipios(lerFx('ibge-municipios-amostra.json'));
    assert.deepStrictEqual(m.find(x => x.codigo === '3550308'), { codigo: '3550308', descricao: 'São Paulo', uf: 'SP' });
    assert.ok(m.every(x => /^\d{7}$/.test(x.codigo)));
    const u = gerarIbge.montarUfs(lerFx('ibge-estados-amostra.json'));
    assert.deepStrictEqual(u[0], { codigo: 'RO', descricao: 'Rondônia', ibge: '11' });
    assert.throws(() => gerarIbge.montarMunicipios([{ id: 1, nome: 'X' }]), /sem id\/nome\/UF/);
});

test('Paises: lerAbas/montar sobre trecho de content.xml', () => {
    const cel = (t, rep) => '<table:table-cell office:value-type="string"' + (rep ? ' table:number-columns-repeated="' + rep + '"' : '') + '><text:p>' + t + '</text:p></table:table-cell>';
    const vaz = '<table:table-cell/>';
    const linha = (...c) => '<table:table-row>' + c.join('') + '</table:table-row>';
    const xml = '<table:table table:name="cPais_2">' +
        linha(cel('Tabela de País')) +
        linha(cel('cPais'), cel('Nome País'), cel('SITUAÇÃO'), cel('Data Início'), cel('Data Fim')) +
        linha(cel('132'), cel('AFEGANISTAO'), vaz, cel('01/01/2006'), vaz) +
        linha(cel('1988'), cel('COVEITE'), cel('APENAS ALTERAÇÃO DE NOME'), cel('01/01/2006'), vaz) +
        linha(cel('1988'), cel('KUWAIT'), cel('APENAS ALTERAÇÃO DE NOME'), cel('01/01/2006'), vaz) +
        linha(cel('200'), cel('CURACAO <text:s/>X'), cel('ALTERADO'), cel('07/12/2015'), cel('31/05/2018')) +
        '</table:table>';
    const itens = gerarPaises.montar(gerarPaises.lerAbas(xml).cPais_2);
    assert.deepStrictEqual(itens.map(i => i.codigo), ['0132', '1988', '0200']);
    assert.strictEqual(itens[1].descricao, 'KUWAIT');
    assert.deepStrictEqual(itens[2], { codigo: '0200', descricao: 'CURACAO X', inicio: '2015-12-07', fim: '2018-05-31' });
    const dup = gerarPaises.lerAbas(xml.replace('APENAS ALTERAÇÃO DE NOME', 'X')).cPais_2;
    assert.throws(() => gerarPaises.montar(dup.filter(l => l[0] !== '200').map(l => l[0] === '1988' ? [l[0], l[1], 'OUTRA', l[3], l[4]] : l)), /duplicado/);
});

test('Paises: planilha oficial local (sem internet) gera tabela valida', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabfisc-'));
    const arq = gerarPaises.gerar({ dir });
    const t = require(arq);
    assert.strictEqual(t.itens.find(i => i.codigo === '1058').descricao, 'BRASIL');
    assert.ok(t.itens.length >= 200);
});
