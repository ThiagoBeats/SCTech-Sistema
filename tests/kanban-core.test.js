'use strict';
const test = require('node:test');
const assert = require('node:assert');
const K = require('../js/kanban-core.js');

const pipeline = ['Orçamento', 'Medição', 'Aguardando Tecido', 'Na Costura', 'Pronto p/ Instalação', 'Aguardando Financeiro', 'Instalado'];
const a = (de, para, extra) => K.acaoMover({ pipeline, statusAtual: de, statusDestino: para, agendado: true, podeConfirmarPagamento: true, ...(extra || {}) });

test('avancar e voltar uma etapa', () => {
    assert.deepStrictEqual(a('Na Costura', 'Pronto p/ Instalação'), { acao: 'mover', direcao: 1 });
    assert.deepStrictEqual(a('Pronto p/ Instalação', 'Na Costura'), { acao: 'mover', direcao: -1 });
    assert.deepStrictEqual(a('Medição', 'Aguardando Tecido'), { acao: 'mover', direcao: 1 });
});
test('Medicao nao volta para Orcamento', () => {
    assert.deepStrictEqual(a('Medição', 'Orçamento'), { acao: 'nada' });
});
test('mais de uma etapa avisa', () => {
    assert.deepStrictEqual(a('Aguardando Tecido', 'Pronto p/ Instalação'), { acao: 'nada', aviso: 'Mova uma etapa por vez.' });
});
test('mesmo status nao faz nada nem avisa', () => {
    assert.deepStrictEqual(a('Na Costura', 'Na Costura'), { acao: 'nada' });
});
test('avancar do ultimo nao faz nada', () => {
    assert.deepStrictEqual(a('Instalado', 'Instalado'), { acao: 'nada' });
});
test('Pronto sem agendamento abre a agenda', () => {
    assert.deepStrictEqual(a('Pronto p/ Instalação', 'Aguardando Financeiro', { agendado: false }), { acao: 'agenda' });
    assert.deepStrictEqual(a('Pronto p/ Instalação', 'Aguardando Financeiro'), { acao: 'mover', direcao: 1 });
});
test('Aguardando Financeiro depende de permissao', () => {
    assert.deepStrictEqual(a('Aguardando Financeiro', 'Instalado', { podeConfirmarPagamento: false }), { acao: 'nada', aviso: 'Aguardando confirmação do financeiro.' });
    assert.deepStrictEqual(a('Aguardando Financeiro', 'Instalado'), { acao: 'mover', direcao: 1 });
    assert.deepStrictEqual(a('Instalado', 'Aguardando Financeiro'), { acao: 'mover', direcao: -1 });
});
test('formatarValor', () => {
    assert.strictEqual(K.formatarValor(4350), 'R$ 4.350,00');
    assert.strictEqual(K.formatarValor(1234.5), 'R$ 1.234,50');
    assert.strictEqual(K.formatarValor(0), '');
    assert.strictEqual(K.formatarValor('x'), '');
    assert.strictEqual(K.formatarValor(''), '');
    assert.strictEqual(K.formatarValor(null), '');
});
