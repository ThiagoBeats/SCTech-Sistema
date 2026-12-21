'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/endereco-core.js');

test('textoEndereco junta rua, numero, complemento e bairro sem vazios', () => {
    assert.strictEqual(E.textoEndereco({ rua: 'Rua XV de Novembro', numero: '100', complemento: '', bairro: 'Centro' }), 'Rua XV de Novembro, 100, Centro');
    assert.strictEqual(E.textoEndereco({ rua: ' Rua A ', numero: ' 5 ', complemento: ' ap 2 ', bairro: ' B ' }), 'Rua A, 5, ap 2, B');
    assert.strictEqual(E.textoEndereco({}), '');
});

test('mascara e validacao do CEP', () => {
    assert.strictEqual(E.mascaraCep(' 80.010-000 '), '80010-000');
    assert.strictEqual(E.mascaraCep('80010000'), '80010-000');
    assert.strictEqual(E.mascaraCep('8001'), '8001');
    assert.strictEqual(E.mascaraCep('800100'), '80010-0');
    assert.strictEqual(E.soDigitosCep('80010-000999'), '80010000');
    assert.strictEqual(E.cepCompleto('80010-000'), true);
    assert.strictEqual(E.cepCompleto(' 80010000 '), true);
    assert.strictEqual(E.cepCompleto('8001000'), false);
    assert.strictEqual(E.cepCompleto('800100001'), false);
});

test('partesDeRegistroAntigo poe o texto inteiro na rua e a cidade antiga', () => {
    assert.deepStrictEqual(E.partesDeRegistroAntigo('Rua A, 10 - Centro', 'Curitiba'),
        { cep: '', rua: 'Rua A, 10 - Centro', numero: '', complemento: '', bairro: '', cidade: 'Curitiba', uf: '' });
    assert.deepStrictEqual(E.partesDeRegistroAntigo(undefined, undefined),
        { cep: '', rua: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '' });
});

test('interpretarViaCep', () => {
    assert.strictEqual(E.interpretarViaCep({ erro: true }).ok, false);
    assert.strictEqual(E.interpretarViaCep({ erro: 'true' }).ok, false);
    assert.strictEqual(E.interpretarViaCep({ erro: true }).motivo, 'nao-encontrado');
    assert.deepStrictEqual(E.interpretarViaCep({ cep: '85960-000', logradouro: '', bairro: '', localidade: 'Marechal Cândido Rondon', uf: 'PR' }),
        { ok: true, rua: '', bairro: '', cidade: 'Marechal Cândido Rondon', uf: 'PR', cidadeToda: true, ibge: '' });
    assert.deepStrictEqual(E.interpretarViaCep({ logradouro: 'Rua XV', bairro: 'Centro', localidade: 'Curitiba', uf: 'PR' }),
        { ok: true, rua: 'Rua XV', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR', cidadeToda: false, ibge: '' });
});

test('interpretarBrasilApi', () => {
    assert.deepStrictEqual(E.interpretarBrasilApi({ street: 'Rua XV', neighborhood: 'Centro', city: 'Curitiba', state: 'PR' }),
        { ok: true, rua: 'Rua XV', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR', cidadeToda: false, ibge: '' });
    assert.strictEqual(E.interpretarBrasilApi({ street: null, neighborhood: null, city: 'X', state: 'PR' }).cidadeToda, true);
    assert.strictEqual(E.interpretarBrasilApi(null).ok, false);
});

test('ibge: ViaCEP traz o codigo de 7 digitos; BrasilAPI nao tem e fica vazio; valor torto vira vazio', () => {
    assert.strictEqual(E.interpretarViaCep({ logradouro: 'Rua XV', localidade: 'Curitiba', uf: 'PR', ibge: '4106902' }).ibge, '4106902');
    assert.strictEqual(E.interpretarViaCep({ logradouro: 'Rua XV', localidade: 'Curitiba', uf: 'PR', ibge: 4106902 }).ibge, '4106902');
    assert.strictEqual(E.interpretarViaCep({ logradouro: 'Rua XV', localidade: 'Curitiba', uf: 'PR', ibge: '41069' }).ibge, '');
    assert.strictEqual(E.interpretarViaCep({ logradouro: 'Rua XV', localidade: 'Curitiba', uf: 'PR' }).ibge, '');
    assert.strictEqual(E.interpretarBrasilApi({ street: 'Rua XV', city: 'Curitiba', state: 'PR', cep: '80010000' }).ibge, '');
});

test('UFS tem as 27 siglas em ordem alfabetica', () => {
    assert.strictEqual(E.UFS.length, 27);
    assert.strictEqual(new Set(E.UFS).size, 27);
    assert.deepStrictEqual(E.UFS, E.UFS.slice().sort());
});

test('textoComCidade acrescenta Cidade/UF e CEP so quando o registro tem partes', () => {
    const t = 'Rua A, 10, Centro';
    assert.strictEqual(E.textoComCidade(t, { rua: 'Rua A', cidade: 'Curitiba', uf: 'PR', cep: '80010000' }), t + ' — Curitiba/PR, CEP 80010-000');
    assert.strictEqual(E.textoComCidade(t, { rua: 'Rua A', cidade: 'Curitiba', uf: '', cep: '' }), t + ' — Curitiba');
    assert.strictEqual(E.textoComCidade(t, { rua: 'Rua A', cidade: '', uf: 'PR', cep: '123' }), t);
    assert.strictEqual(E.textoComCidade('', { rua: '', cidade: 'Curitiba', uf: 'PR', cep: '' }), 'Curitiba/PR');
    assert.strictEqual(E.textoComCidade(t, { cidade: 'Curitiba', uf: 'PR' }), t);
    assert.strictEqual(E.textoComCidade(t, null), t);
});

// ---------- NF-e 3b, Task 3: cliente no exterior ----------
const PAISES_E = require('../js/tabelas-fiscais/paises.js');
const paisE = PAISES_E.itens.find(i => !i.fim && i.codigo !== '1058').codigo;
test('validarExterior: cliente', () => {
    assert.deepStrictEqual(E.validarExterior({ pais: '', id_estrangeiro: '' }), []);
    assert.deepStrictEqual(E.validarExterior({}), []);
    assert.deepStrictEqual(E.validarExterior({ pais: paisE, id_estrangeiro: 'AB12345' }), []);
    assert.deepStrictEqual(E.validarExterior({ pais: paisE, id_estrangeiro: '' }), []);
    assert.deepStrictEqual(E.validarExterior({ pais: '1058' }), ['Cliente: o país não pode ser o Brasil; deixe em branco para cliente no Brasil.']);
    assert.deepStrictEqual(E.validarExterior({ pais: '0000' }), ['Cliente: o país 0000 não existe na tabela oficial.']);
    assert.deepStrictEqual(E.validarExterior({ pais: '', id_estrangeiro: 'AB12345' }), ['Cliente: informe o país para usar o documento no exterior.']);
    const doc = 'Cliente: o documento no exterior deve ter de 5 a 20 caracteres, sem espaços.';
    ['AB12', 'A'.repeat(21), 'AB 12345'].forEach(d => assert.deepStrictEqual(E.validarExterior({ pais: paisE, id_estrangeiro: d }), [doc], d));
    const sub = { paises: { itens: [{ codigo: '0001', descricao: 'X' }] } };
    assert.deepStrictEqual(E.validarExterior({ pais: '0001' }, { tabelas: sub }), []);
});
