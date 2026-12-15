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
    assert.strictEqual(qtd(l, 2), undefined);      // suporte nao vem mais do modelo
    assert.strictEqual(qtd(l, 3), 39);     // rodizios
    assert.strictEqual(qtd(l, 4), 2);      // terminais
    assert.strictEqual(qtd(l, 5), 3.04);   // corda em metros
    assert.strictEqual(qtd(l, 1), undefined);
    assert.deepStrictEqual(l.map(x => x.materialId), [3, 4, 5]);
});

test('suporte nao vem do modelo, nem com config antiga gravada (teto ou parede)', () => {
    assert.strictEqual(qtd(calc({}, 3, 'Teto'), 1), undefined);
    assert.strictEqual(qtd(calc({}, 3, 'Teto'), 2), undefined);
    assert.strictEqual(qtd(calc({}, 3, 'Parede'), 2), undefined);
    assert.strictEqual(qtd(calc({ suporte_parede_id: 2, esp_suporte_cm: 60 }), 2), undefined);
    assert.ok(calc({ suporte_parede_id: 2, esp_suporte_cm: 60 }).every(x => x.materialId !== 1 && x.materialId !== 2));
});

test('arredonda para cima e nao erra por ponto flutuante', () => {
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
    const n = M.normalizarConfig({ suporte_teto_id: 1, rodizio_id: 3, esp_rodizio_cm: '8,5', esp_suporte_cm: 60, usa_corda: 'sim' });
    assert.deepStrictEqual(Object.keys(n).sort(), ['corda_id', 'esp_rodizio_cm', 'rodizio_id', 'terminal_id', 'usa_corda']);
    assert.strictEqual(n.rodizio_id, 3);
    assert.strictEqual(n.esp_rodizio_cm, 8.5);
    assert.strictEqual(n.usa_corda, false);
    const t = M.lerTodas(JSON.stringify({ wave: CFG }));
    assert.deepStrictEqual(Object.keys(t), M.MODELOS.map(m => m.chave));
    assert.strictEqual(t.wave.esp_rodizio_cm, 8);
    assert.strictEqual(t.painel.rodizio_id, null);
    assert.deepStrictEqual(Object.keys(M.lerTodas('lixo')), M.MODELOS.map(m => m.chave));
    assert.deepStrictEqual(Object.keys(M.lerTodas(null)), M.MODELOS.map(m => m.chave));
});

test('validarConfig: espacamento preenchido precisa ser maior que zero', () => {
    assert.deepStrictEqual(M.validarConfig({ esp_rodizio_cm: '8' }), []);
    assert.deepStrictEqual(M.validarConfig({ esp_rodizio_cm: '' }), []);
    assert.strictEqual(M.validarConfig({ esp_rodizio_cm: '0' }).length, 1);
    assert.strictEqual(M.validarConfig({ esp_rodizio_cm: 'abc', esp_suporte_cm: '-1' }).length, 1);
});

// ── Materiais de Instalacao (aba) ──
const KITS_I = [{ id: 10, nome: 'Trilho Suíço Simples' }, { id: 11, nome: 'Varão Alumínio Comum' }, { id: 12, nome: 'Trilho Suíço Duplo' }];
const MATS_I = [{ id: 100, nome: 'TRILHO', unidade: 'm', preco: 20 }, { id: 101, nome: 'VARAO', unidade: 'm' }, { id: 102, nome: 'TRILHO BARRA', unidade: 'un' }];
const CFG_I = { 10: { produto_id: 100 }, 11: { produto_id: 101 }, 12: { produto_id: 102 } };
const amb = (extra) => Object.assign({ produto_tipo: 'cortina', calculado: true, largura: 3, fixacao_kit_id: 10 }, extra);
const inst = (ambientes, cfg, materiais) => M.linhasInstalacao({ ambientes, cfg: cfg === undefined ? CFG_I : cfg, kits: KITS_I, materiais: materiais || MATS_I });

test('instalacao: normaliza e le a parte instalacao do texto gravado', () => {
    assert.deepStrictEqual(M.lerInstalacao(JSON.stringify({ wave: CFG, instalacao: { 10: { produto_id: 100 }, 11: { produto_id: null }, 12: 'x' } })), { 10: { produto_id: 100, suporte_teto_id: null, suporte_parede_id: null, ponteira_id: null, esp_suporte_cm: null } });
    assert.deepStrictEqual(M.lerInstalacao('lixo'), {});
    assert.deepStrictEqual(M.lerInstalacao(null), {});
    assert.deepStrictEqual(M.lerInstalacao({ instalacao: [1] }), {});
    // a parte nova nao atrapalha a leitura dos modelos
    assert.deepStrictEqual(Object.keys(M.lerTodas(JSON.stringify({ instalacao: { 10: { produto_id: 1 } } }))), M.MODELOS.map(m => m.chave));
});

test('instalacao: quantidade = largura do ambiente (m)', () => {
    assert.deepStrictEqual(inst([amb()]), [{ materialId: 100, quantidade: 3 }]);
    assert.deepStrictEqual(inst([amb({ largura: 2.456 })]), [{ materialId: 100, quantidade: 2.46 }]);
});

test('instalacao: soma entre ambientes com o mesmo produto e separa produtos diferentes', () => {
    const r = inst([amb(), amb({ largura: 1.5 }), amb({ fixacao_kit_id: 11, largura: 2 })]);
    assert.deepStrictEqual(r, [{ materialId: 100, quantidade: 4.5 }, { materialId: 101, quantidade: 2 }]);
});

test('instalacao: persiana, ambiente nao calculado e largura vazia nao entram', () => {
    assert.deepStrictEqual(inst([amb({ produto_tipo: 'persiana' }), amb({ calculado: false }), amb({ largura: 0 }), amb({ largura: null })]), []);
});

test('instalacao: produto excluido, kit sem configuracao ou sem kit nao geram linha', () => {
    assert.deepStrictEqual(inst([amb()], { 10: { produto_id: 999 } }), []);
    assert.deepStrictEqual(inst([amb({ fixacao_kit_id: 11 })], { 10: { produto_id: 100 } }), []);
    assert.deepStrictEqual(inst([amb({ fixacao_kit_id: null, fixacao: '' })]), []);
    assert.deepStrictEqual(inst([amb()], {}), []);
});

test('instalacao: pedido antigo so com o nome do kit acha o kit pelo nome', () => {
    assert.deepStrictEqual(inst([amb({ fixacao_kit_id: null, fixacao: 'trilho suico simples' })]), [{ materialId: 100, quantidade: 3 }]);
});

test('instalacao: unidade diferente de metro leva aviso', () => {
    assert.deepStrictEqual(inst([amb({ fixacao_kit_id: 12 })]), [{ materialId: 102, quantidade: 3, aviso: 'unidade do produto não é metro — confira' }]);
});

test('instalacao v2: normalizarInstalacao completa, descarta kit vazio', () => {
    assert.deepStrictEqual(M.normalizarInstalacao({ K: {}, J: { ponteira_id: '5' } }), { J: { produto_id: null, suporte_teto_id: null, suporte_parede_id: null, ponteira_id: '5', esp_suporte_cm: null } });
});

test('instalacao v2: validarInstalacao', () => {
    assert.strictEqual(M.validarInstalacao({ esp_suporte_cm: '0' }).length, 1);
    assert.strictEqual(M.validarInstalacao({ esp_suporte_cm: '0' })[0], 'Espaçamento entre suportes: informe um número maior que zero (ex.: 8 ou 7,5).');
    assert.deepStrictEqual(M.validarInstalacao({ esp_suporte_cm: '7,5' }), []);
    assert.deepStrictEqual(M.validarInstalacao({ esp_suporte_cm: '' }), []);
    assert.strictEqual(M.validarInstalacao({ esp_suporte_cm: 'abc' }).length, 1);
});

const KIT_V2 = { 10: { produto_id: 100, suporte_teto_id: 200, suporte_parede_id: 201, ponteira_id: 202, esp_suporte_cm: 60 } };
const MATS_V2 = MATS_I.concat([{ id: 200, nome: 'SUP TETO', unidade: 'un' }, { id: 201, nome: 'SUP PAREDE', unidade: 'un' }, { id: 202, nome: 'PONTEIRA', unidade: 'un' }]);
const q2 = (l, id) => { const x = l.find(y => y.materialId === id); return x ? x.quantidade : undefined; };

test('instalacao v2: um ambiente, parede, 2 tecidos: suportes e ponteira uma vez so', () => {
    const l = inst([amb({ local_instalacao: 'Parede', tecidos: [1, 2] })], KIT_V2, MATS_V2);
    assert.strictEqual(q2(l, 100), 3);
    assert.strictEqual(q2(l, 201), 6);
    assert.strictEqual(q2(l, 200), undefined);
    assert.strictEqual(q2(l, 202), 2);
});

test('instalacao v2: dois ambientes (teto e parede) somam por produto', () => {
    const l = inst([amb({ largura: 2.5, local_instalacao: 'Teto' }), amb({ largura: 1.2, local_instalacao: 'Parede' })], KIT_V2, MATS_V2);
    assert.strictEqual(q2(l, 100), 3.7);
    assert.strictEqual(q2(l, 200), 6);   // ceil(250/60)=5 +1
    assert.strictEqual(q2(l, 201), 3);   // ceil(120/60)=2 +1
    assert.strictEqual(q2(l, 202), 4);
});

test('instalacao v2: local ausente = parede; config antiga so com trilho; sem espacamento sem suporte', () => {
    assert.strictEqual(q2(inst([amb()], KIT_V2, MATS_V2), 201), 6);
    assert.deepStrictEqual(inst([amb()], { 10: { produto_id: 100 } }, MATS_V2), [{ materialId: 100, quantidade: 3 }]);
    const l = inst([amb()], { 10: Object.assign({}, KIT_V2[10], { esp_suporte_cm: null }) }, MATS_V2);
    assert.strictEqual(q2(l, 201), undefined);
    assert.strictEqual(q2(l, 202), 2);
});

test('instalacao v2: kit so com ponteira vale; ponteira excluida do estoque nao entra', () => {
    assert.deepStrictEqual(inst([amb()], { 10: { ponteira_id: 202 } }, MATS_V2), [{ materialId: 202, quantidade: 2 }]);
    assert.deepStrictEqual(inst([amb()], { 10: { ponteira_id: 999 } }, MATS_V2), []);
});

test('persianas: chaveModeloPersiana', () => {
    assert.strictEqual(M.chaveModeloPersiana(' Rolô '), 'ROLO');
    assert.strictEqual(M.chaveModeloPersiana(null), '');
});

test('persianas: valorAdicional por metro, m2 e unidade', () => {
    assert.strictEqual(M.valorAdicional({ forma: 'metro', valor: 10, largura: 1.5, altura: 2, quantidade: 2 }), 30);
    assert.strictEqual(M.valorAdicional({ forma: 'm2', valor: 10, largura: 1.5, altura: 2, quantidade: 2 }), 60);
    assert.strictEqual(M.valorAdicional({ forma: 'unidade', valor: 12.5, largura: 1.5, altura: 2, quantidade: 3 }), 37.5);
    assert.strictEqual(M.valorAdicional({ forma: 'metro', valor: 3.333, largura: 1, altura: 1, quantidade: 1 }), 3.33);
    assert.strictEqual(M.valorAdicional({ forma: 'metro', valor: 10 }), 0);
});

test('persianas: normalizarPersianas', () => {
    const n = M.normalizarPersianas({ X: { guia: { ativo: true, forma: 'xx', valor: -1 } }, '': { guia: { ativo: true } } });
    assert.deepStrictEqual(n.X.guia, { ativo: true, forma: 'metro', valor: 0 });
    assert.deepStrictEqual(n.X.bando, { ativo: false, forma: 'metro', valor: 0 });
    assert.deepStrictEqual(Object.keys(n), ['X']);
});

test('persianas: lerPersianas e configPersiana', () => {
    const p = M.lerPersianas('{"persianas":{"ROLO":{"bando":{"ativo":true,"forma":"unidade","valor":"25"}}}}');
    assert.deepStrictEqual(p.ROLO.bando, { ativo: true, forma: 'unidade', valor: 25 });
    assert.deepStrictEqual(M.lerPersianas('lixo'), {});
    assert.deepStrictEqual(M.configPersiana(p, 'rolô').bando, { ativo: true, forma: 'unidade', valor: 25 });
    const d = M.configPersiana(p, 'outro');
    assert.strictEqual(d.guia.ativo, false);
    assert.strictEqual(d.bando.ativo, false);
});

test('persianas: validarAdicional', () => {
    assert.strictEqual(M.validarAdicional({ ativo: true, valor: '' }).length, 1);
    assert.deepStrictEqual(M.validarAdicional({ ativo: true, valor: '12,50' }), []);
    assert.deepStrictEqual(M.validarAdicional({ ativo: false, valor: '' }), []);
    assert.strictEqual(M.validarAdicional({ ativo: true, valor: '-2' }).length, 1);
});
