'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../js/modelos-cortina-core.js');

const MATS = [
    { id: 1, nome: 'SUPORTE TETO', unidade: 'un' },
    { id: 2, nome: 'SUPORTE PAREDE', unidade: 'un' },
    { id: 3, nome: 'RODIZIO', unidade: 'un' },
    { id: 4, nome: 'TERMINAL', unidade: 'un' },
    { id: 5, nome: 'ROSARIO', unidade: 'm' },
    { id: 6, nome: 'ROSARIO CM', unidade: 'cm' },
    { id: 7, nome: 'ROSARIO ROLO', unidade: 'rolo' }
];
const CFG = { suporte_teto_id: 1, suporte_parede_id: 2, rodizio_id: 3, terminal_id: 4, corda_id: 5, esp_rodizio_cm: 8, esp_suporte_cm: 60, usa_corda: true };
const calc = (extra, largura, local) => M.acessoriosDaCamada({ largura: largura === undefined ? 3 : largura, local: local || 'Parede', cfg: Object.assign({}, CFG, extra || {}), materiais: MATS });
const qtd = (linhas, id) => { const l = linhas.find(x => x.materialId === id); return l ? l.quantidade : undefined; };

test('sao 7 modelos, na ordem da janela', () => {
    assert.deepStrictEqual(M.MODELOS.map(m => m.chave), ['wave', 'wave_plus', 'franzido', 'prega_americana', 'prega_macho', 'painel', 'trilho_motorizado']);
    assert.deepStrictEqual(M.MODELOS.map(m => m.rotulo), ['Wave', 'Wave Plus', 'Franzido', 'Prega Americana', 'Prega Macho', 'Painel', 'Trilho Motorizado']);
});

test('mapa prega -> modelo', () => {
    assert.strictEqual(M.modeloDaPrega('Americana'), 'prega_americana');
    assert.strictEqual(M.modeloDaPrega('Wave Botao'), 'wave');
    assert.strictEqual(M.modeloDaPrega('Wave Botão'), 'wave');
    assert.strictEqual(M.modeloDaPrega('Wave Plus'), 'wave_plus');
    assert.strictEqual(M.modeloDaPrega('Franzido'), 'franzido');
    assert.strictEqual(M.modeloDaPrega('Macho-Femea'), 'prega_macho');
    assert.strictEqual(M.modeloDaPrega('Macho-Fêmea'), 'prega_macho');
    assert.strictEqual(M.modeloDaPrega('Painel'), 'painel');
    assert.strictEqual(M.modeloDaPrega('Outra'), null);
    assert.strictEqual(M.modeloDaPrega(undefined), null);
});

test('Trilho Motorizado: pelo kit do Material de Instalacao (id ou nome, sem acento/caixa)', () => {
    const kits = [{ id: 10, nome: 'Trilho Motorizador' }, { id: 11, nome: 'Trilho Suíço Simples' }];
    assert.strictEqual(M.chaveDoAmbiente({ fixacao_kit_id: 10, fixacao: 'Trilho Motorizador' }, kits), 'trilho_motorizado');
    assert.strictEqual(M.chaveDoAmbiente({ fixacao_kit_id: 11, fixacao: 'Trilho Suíço Simples' }, kits), null);
    assert.strictEqual(M.chaveDoAmbiente({ fixacao: '  TRILHO  motorizador ' }, kits), 'trilho_motorizado');
    assert.strictEqual(M.chaveDoAmbiente({}, kits), null);
    assert.strictEqual(M.chaveDoAmbiente(null, null), null);
});

test('exemplo do dono: 3,00 m, rodizios a cada 8 cm, suportes a cada 60 cm', () => {
    const l = calc();
    assert.strictEqual(qtd(l, 2), 6);      // suporte de parede
    assert.strictEqual(qtd(l, 3), 39);     // rodizios
    assert.strictEqual(qtd(l, 4), 2);      // terminais
    assert.strictEqual(qtd(l, 5), 3.04);   // corda em metros
    assert.strictEqual(qtd(l, 1), undefined);
    assert.deepStrictEqual(l.map(x => x.materialId), [2, 3, 4, 5]);
});

test('teto usa o suporte de teto; parede, o de parede', () => {
    assert.strictEqual(qtd(calc({}, 3, 'Teto'), 1), 6);
    assert.strictEqual(qtd(calc({}, 3, 'Teto'), 2), undefined);
    assert.strictEqual(qtd(calc({}, 3, 'teto'), 1), 6);
    assert.strictEqual(qtd(calc({}, 3, 'Parede'), 2), 6);
    assert.strictEqual(qtd(calc({}, 3, undefined), 2), 6);
});

test('arredonda para cima e nao erra por ponto flutuante', () => {
    assert.strictEqual(qtd(calc({}, 3.01), 2), 7);    // 301/60 = 5,01 -> 6 + 1
    assert.strictEqual(qtd(calc({ esp_suporte_cm: 60 }, 3.0), 2), 6); // 300/60 = 5 exato
    assert.strictEqual(qtd(calc({ esp_suporte_cm: 10 }, 1.1), 2), 12); // 110/10 = 11 -> 12
    assert.strictEqual(qtd(calc({ esp_rodizio_cm: '7,5' }, 3), 3), 41); // 40 + 1
});

test('corda: m, cm e outra unidade (com aviso)', () => {
    assert.strictEqual(qtd(calc({ corda_id: 6 }), 6), 304);
    const outra = calc({ corda_id: 7 }).find(x => x.materialId === 7);
    assert.strictEqual(outra.quantidade, 3.04);
    assert.match(outra.aviso, /unidade da corda não é m\/cm/);
    assert.strictEqual(calc().find(x => x.materialId === 5).aviso, undefined);
});

test('corda so entra com o checkbox', () => {
    assert.strictEqual(qtd(calc({ usa_corda: false }), 5), undefined);
    assert.strictEqual(qtd(calc({ usa_corda: false }), 3), 39);
});

test('peca vazia, espacamento vazio, material excluido e sem configuracao: nao entra', () => {
    assert.strictEqual(qtd(calc({ rodizio_id: null }), 3), undefined);
    assert.strictEqual(qtd(calc({ rodizio_id: '' }), 3), undefined);
    assert.strictEqual(qtd(calc({ terminal_id: null }), 4), undefined);
    const semEspRod = calc({ esp_rodizio_cm: null });
    assert.strictEqual(qtd(semEspRod, 3), undefined);
    assert.strictEqual(qtd(semEspRod, 5), undefined);   // corda depende do espacamento dos rodizios
    assert.strictEqual(qtd(semEspRod, 4), 2);
    assert.strictEqual(qtd(calc({ esp_suporte_cm: '' }), 2), undefined);
    assert.strictEqual(qtd(calc({ esp_suporte_cm: 0 }), 2), undefined);
    assert.strictEqual(qtd(calc({ rodizio_id: 999 }), 3), undefined);
    assert.deepStrictEqual(M.acessoriosDaCamada({ largura: 3, local: 'Parede', cfg: null, materiais: MATS }), []);
    assert.deepStrictEqual(M.acessoriosDaCamada({ largura: 3, local: 'Parede', cfg: {}, materiais: MATS }), []);
});

test('largura invalida nao lanca nada', () => {
    assert.deepStrictEqual(calc({}, 0), []);
    assert.deepStrictEqual(calc({}, null), []);
    assert.deepStrictEqual(calc({}, 'abc'), []);
});

test('normalizarConfig e lerTodas', () => {
    const n = M.normalizarConfig({ suporte_teto_id: '', rodizio_id: 3, esp_rodizio_cm: '8,5', esp_suporte_cm: '-2', usa_corda: 'sim' });
    assert.strictEqual(n.suporte_teto_id, null);
    assert.strictEqual(n.rodizio_id, 3);
    assert.strictEqual(n.esp_rodizio_cm, 8.5);
    assert.strictEqual(n.esp_suporte_cm, null);
    assert.strictEqual(n.usa_corda, false);
    const t = M.lerTodas(JSON.stringify({ wave: CFG }));
    assert.deepStrictEqual(Object.keys(t), M.MODELOS.map(m => m.chave));
    assert.strictEqual(t.wave.esp_rodizio_cm, 8);
    assert.strictEqual(t.painel.rodizio_id, null);
    assert.deepStrictEqual(Object.keys(M.lerTodas('lixo')), M.MODELOS.map(m => m.chave));
    assert.deepStrictEqual(Object.keys(M.lerTodas(null)), M.MODELOS.map(m => m.chave));
});

test('validarConfig: espacamento preenchido precisa ser maior que zero', () => {
    assert.deepStrictEqual(M.validarConfig({ esp_rodizio_cm: '8', esp_suporte_cm: '7,5' }), []);
    assert.deepStrictEqual(M.validarConfig({ esp_rodizio_cm: '', esp_suporte_cm: null }), []);
    assert.strictEqual(M.validarConfig({ esp_rodizio_cm: '0' }).length, 1);
    assert.strictEqual(M.validarConfig({ esp_rodizio_cm: 'abc', esp_suporte_cm: '-1' }).length, 2);
});
