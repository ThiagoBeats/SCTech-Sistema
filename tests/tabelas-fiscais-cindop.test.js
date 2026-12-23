'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const g = require('../tools/tabelas-fiscais/gerar-cindop');
const { TITULOS } = require('../js/tabelas-fiscais-core.js');

const CAB = ['Código indOp', 'Tipo de operação', 'Característica do fornecimento', 'Local do fornecimento a ser identificado no DFe',
    'Dispositivo Legal: LC 214/2025', 'Observação', 'indNFe', 'indNFSe', 'indNFSe Via', 'NFSeLocIncidIBS'];

test('montar: indNFSe S vira ind_nfse S; sem marca fica vazio; descricao junta tipo e característica', () => {
    const itens = g.montar([CAB,
        ['010101', 'Bem Móvel Material', 'Presencial', 'Local A', 'Art. 11, I', 'obs', null, 'S', null, 'Estabelecimento'],
        ['010201', 'Bem Móvel Imaterial', 'Remoto', 'Local B', 'Art. 11, II', null, 'S', null, 'S', null],
        []]);
    assert.strictEqual(itens.length, 2);
    assert.strictEqual(itens[0].ind_nfse, 'S');
    assert.strictEqual(itens[0].ind_nfe, '');
    assert.strictEqual(itens[0].descricao, 'Bem Móvel Material — Presencial');
    assert.strictEqual(itens[0].local_incid_ibs, 'Estabelecimento');
    assert.strictEqual(itens[1].ind_nfse, '');
    assert.strictEqual(itens[1].ind_nfe, 'S');
    assert.strictEqual(itens[1].ind_nfse_via, 'S');
});

test('montar: cabeçalho sem a coluna indNFSe falha nomeando a coluna', () => {
    assert.throws(() => g.montar([CAB.filter(c => c !== 'indNFSe'), ['010101', 'a', 'b']]), /indNFSe/);
    assert.throws(() => g.montar([['x']]), /Código indOp/);
});

test('montar: código com menos de 6 dígitos falha na validação da tabela', () => {
    const itens = g.montar([CAB, ['0101', 'a', 'b', 'c', 'd', 'e', null, 'S', null, null]]);
    const comum = require('../tools/tabelas-fiscais/comum');
    assert.throws(() => comum.validarTabela('cind_op', itens, g.REGRA), /fora do formato/);
});

test('gerar: lê a fonte oficial e escreve cind_op igual ao arquivo versionado (40 itens, 28 com indNFSe)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cindop-'));
    const arq = g.gerar({ dir });
    const sem = s => s.replace(/"gerado_em":"[^"]*"/, '');
    const versionado = fs.readFileSync(path.join(__dirname, '..', 'js', 'tabelas-fiscais', 'cind_op.js'), 'utf8');
    assert.strictEqual(sem(fs.readFileSync(arq, 'utf8')), sem(versionado));
    const t = require('../js/tabelas-fiscais/cind_op.js');
    assert.strictEqual(t.itens.length, 40);
    assert.strictEqual(t.meta.total, 40);
    assert.strictEqual(t.itens.filter(i => i.ind_nfse === 'S').length, 28);
});

test('cind_op oficial: 020201 é de NFS-e e a localidade de incidência é a do imóvel', () => {
    const i = require('../js/tabelas-fiscais/cind_op.js').itens.find(x => x.codigo === '020201');
    assert.strictEqual(i.ind_nfse, 'S');
    assert.strictEqual(i.local_incid_ibs, 'Localidade do Imóvel');
});

test('TITULOS e _metas incluem cind_op', () => {
    assert.strictEqual(TITULOS.cind_op, 'Indicador da operação (cIndOp)');
    const m = require('../js/tabelas-fiscais/_metas.js');
    assert.strictEqual(m.cind_op.total, 40);
});
