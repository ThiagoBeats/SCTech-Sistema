// Configurar Modelos de cortina: botao ao lado do Balanco, janela com os 7 modelos, seletor
// pesquisavel por nome e codigo, salvar/reabrir, um conjunto por modelo, Cancelar, backup.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const fixarRelogio = page => page.clock.setFixedTime(new Date(2026, 11, 13, 9, 0, 0));
const lerCfg = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_modelos_cortina') || 'null'));

const mat = (id, referencia, nome, unidade) => ({ id, referencia, nome, unidade, preco: 10, preco_custo: 5, min_estoque: 0, estoque_atual: 100 });
const MATS = [
    mat(11, 'SUP-T1', 'Suporte Teto Duplo', 'un'),
    mat(12, 'SUP-P1', 'Suporte Parede Reforçado', 'un'),
    mat(13, 'ROD-01', 'Rodízio Silencioso', 'un'),
    mat(14, 'TER-01', 'Terminal Cromado', 'un'),
    mat(15, 'ROS-01', 'Rosário Preto', 'm'),
    mat(16, 'ROD-02', 'Rodízio Pesado', 'un')
];
const NOMES = ['Wave', 'Wave Plus', 'Franzido', 'Prega Americana', 'Prega Macho', 'Painel', 'Trilho Motorizado'];

async function abrir(page, extras) {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({ sc_mat: MATS, sc_cat: [], sc_est: [], sc_kits: [], sc_ped: [] }, extras || {}));
    await page.goto(BASE + '/estoque.html');
}
async function abrirJanela(page) {
    await page.locator('#btn-config-modelos').click();
    await expect(page.locator('#modelos-overlay')).toBeVisible();
}
// Escolhe num seletor pesquisavel: abre, digita (opcional) e clica na opcao do texto dado.
async function escolher(page, campo, busca, opcao) {
    await page.locator(`#modelos-overlay .mc-sel[data-campo="${campo}"]`).click();
    if (busca) await page.locator('.mc-painel .mc-busca').fill(busca);
    await page.locator('.mc-painel .mc-opcao', { hasText: opcao }).first().click();
    await expect(page.locator('.mc-painel')).toHaveCount(0);
}
const trigger = (page, campo) => page.locator(`#modelos-overlay .mc-sel[data-campo="${campo}"] .mc-sel-txt`);
const modelo = (page, nome) => page.locator('#modelos-overlay .mc-modelo', { hasText: new RegExp('^\\s*' + nome + '\\s*›?\\s*$') });

test('o botao fica ao lado do Balanco e abre a janela com os 7 modelos', async ({ page }) => {
    await abrir(page);
    const botoes = page.locator('.header button');
    await expect(botoes.nth(0)).toHaveText(/Balanço de Estoque/);
    await expect(botoes.nth(1)).toHaveText(/Configurar Modelos/);
    await abrirJanela(page);
    await expect(page.locator('#modelos-overlay h3')).toHaveText('Configurar Modelos de Cortinas');
    await expect(page.locator('#modelos-overlay .mc-modelo')).toHaveCount(7);
    expect((await page.locator('#modelos-overlay .mc-modelo-nome').allTextContents()).map(t => t.trim())).toEqual(NOMES);
    await expect(page.locator('#modelos-overlay .mc-modelo.selecionado')).toHaveCount(1);
    await expect(page.locator('#modelos-overlay .mc-modelo.selecionado .mc-modelo-nome')).toHaveText('Wave');
    await expect(page.locator('#mc-config h4')).toHaveText('Configuração do Modelo Wave');
    await expect(page.locator('#mc-config h5')).toHaveText(['Acessórios Padrão', 'Regras de Cálculo']);
    expect((await page.locator('#mc-config .mc-coluna').first().locator('label').allTextContents()).map(t => t.trim()))
        .toEqual(['Deslizante/Rodízio', 'Terminal', 'Corda de Espaçamento / Rosário', 'Utiliza corda de espaçamento / Rosário']);
    // a caixa da corda fica na linha da corda, e nao mais nas Regras de Calculo
    await expect(page.locator('#mc-config .mc-coluna').first().locator('.mc-linha').last().locator('#mc-usa-corda')).toHaveCount(1);
    await expect(page.locator('#mc-config .mc-coluna').nth(1).locator('#mc-usa-corda')).toHaveCount(0);
    await expect(page.locator('#mc-cancelar')).toHaveText('Cancelar');
    await expect(page.locator('#mc-salvar')).toHaveText('Salvar Configuração');
    await modelo(page, 'Painel').click();
    await expect(page.locator('#mc-config h4')).toHaveText('Configuração do Modelo Painel');
    await expect(page.locator('#modelos-overlay .mc-modelo.selecionado .mc-modelo-nome')).toHaveText('Painel');
    await page.screenshot({ path: process.env.CAPTURA_MODELOS || 'modelos-janela.png' });
});

test('seletor: pesquisa por nome e por codigo enquanto digita, setas+Enter, nenhum, Esc e clicar fora', async ({ page }) => {
    await abrir(page);
    await abrirJanela(page);
    // por nome (sem acento/caixa)
    await page.locator('.mc-sel[data-campo="rodizio_id"]').click();
    await page.locator('.mc-busca').fill('silenc');
    await expect(page.locator('.mc-painel .mc-opcao:not(.mc-opcao-nenhum)')).toHaveCount(1);
    await expect(page.locator('.mc-painel .mc-opcao-cod')).toHaveText('ROD-01');
    // por codigo
    await page.locator('.mc-busca').fill('rod-02');
    await expect(page.locator('.mc-painel .mc-opcao:not(.mc-opcao-nenhum) .mc-opcao-nome')).toHaveText('Rodízio Pesado');
    await page.locator('.mc-busca').fill('xyz');
    await expect(page.locator('.mc-vazio')).toBeVisible();
    // setas + Enter: filtra "rod", ArrowDown 2x (nenhum -> 1o -> 2o), Enter
    await page.locator('.mc-busca').fill('rod');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(trigger(page, 'rodizio_id')).toHaveText('Rodízio Silencioso');
    // Esc fecha so o seletor, nao a janela
    await page.locator('.mc-sel[data-campo="rodizio_id"]').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.mc-painel')).toHaveCount(0);
    await expect(page.locator('#modelos-overlay')).toBeVisible();
    // clicar fora fecha
    await page.locator('.mc-sel[data-campo="terminal_id"]').click();
    await expect(page.locator('.mc-painel')).toHaveCount(1);
    await page.locator('#mc-config h4').click();
    await expect(page.locator('.mc-painel')).toHaveCount(0);
    // "nenhum" limpa
    await page.locator('.mc-sel[data-campo="rodizio_id"]').click();
    await page.locator('.mc-opcao-nenhum').click();
    await expect(trigger(page, 'rodizio_id')).toHaveText('— nenhum —');
});

test('salvar grava sc_modelos_cortina e reabrir mantem; cada modelo com a sua configuracao', async ({ page }) => {
    await abrir(page);
    await abrirJanela(page);
    // suporte e espacamento entre suportes nao existem mais no modelo (moram em Materiais de Instalacao)
    await expect(page.locator('.mc-sel[data-campo^="suporte"]')).toHaveCount(0);
    await expect(page.locator('#mc-esp-suporte')).toHaveCount(0);
    await escolher(page, 'rodizio_id', '', 'Rodízio Silencioso');
    await escolher(page, 'terminal_id', 'cromado', 'Terminal Cromado');
    await escolher(page, 'corda_id', 'ros-01', 'Rosário Preto');
    await page.fill('#mc-esp-rodizio', '8');
    await page.check('#mc-usa-corda');
    // outro modelo, outra configuracao (o rascunho do Wave continua na janela)
    await modelo(page, 'Franzido').click();
    await expect(trigger(page, 'rodizio_id')).toHaveText('— nenhum —');
    await escolher(page, 'rodizio_id', '', 'Rodízio Pesado');
    await page.fill('#mc-esp-rodizio', '10');
    await modelo(page, 'Wave').click();
    await expect(trigger(page, 'rodizio_id')).toHaveText('Rodízio Silencioso');
    await expect(page.locator('#mc-esp-rodizio')).toHaveValue('8');
    await page.click('#mc-salvar');
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
    const cfg = await lerCfg(page);
    expect(cfg.wave).toEqual({ rodizio_id: 13, terminal_id: 14, corda_id: 15, esp_rodizio_cm: 8, usa_corda: true });
    expect(cfg.franzido.rodizio_id).toBe(16);
    expect(cfg.franzido.esp_rodizio_cm).toBe(10);
    expect(cfg.franzido.usa_corda).toBe(false);
    expect(cfg.painel.rodizio_id).toBeNull();
    // reabre (apos recarregar): tudo no lugar
    await page.reload();
    await abrirJanela(page);
    await expect(trigger(page, 'corda_id')).toHaveText('Rosário Preto');
    await expect(page.locator('#mc-esp-rodizio')).toHaveValue('8');
    await expect(page.locator('#mc-usa-corda')).toBeChecked();
    await modelo(page, 'Franzido').click();
    await expect(trigger(page, 'rodizio_id')).toHaveText('Rodízio Pesado');
    await expect(page.locator('#mc-usa-corda')).not.toBeChecked();
    await modelo(page, 'Trilho Motorizado').click();
    await expect(trigger(page, 'rodizio_id')).toHaveText('— nenhum —');
});

test('Cancelar descarta o que foi mexido (inclusive em outros modelos)', async ({ page }) => {
    const CFG = { wave: { suporte_teto_id: 11, rodizio_id: 13, esp_rodizio_cm: 8, usa_corda: false } };
    await abrir(page, { sc_modelos_cortina: CFG });
    await abrirJanela(page);
    await escolher(page, 'rodizio_id', '', 'Rodízio Pesado');
    await page.fill('#mc-esp-rodizio', '12');
    await modelo(page, 'Painel').click();
    await escolher(page, 'terminal_id', '', 'Terminal Cromado');
    await page.click('#mc-cancelar');
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
    expect((await lerCfg(page)).wave.rodizio_id).toBe(13);
    expect((await lerCfg(page)).painel).toBeUndefined();
    await abrirJanela(page);
    await expect(trigger(page, 'rodizio_id')).toHaveText('Rodízio Silencioso');
    await expect(page.locator('#mc-esp-rodizio')).toHaveValue('8');
    await modelo(page, 'Painel').click();
    await expect(trigger(page, 'terminal_id')).toHaveText('— nenhum —');
    // Esc na janela tambem cancela
    await page.keyboard.press('Escape');
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
});

test('espacamento invalido nao salva e aponta o modelo; vazio e valido', async ({ page }) => {
    await abrir(page);
    await abrirJanela(page);
    await modelo(page, 'Painel').click();
    await page.fill('#mc-esp-rodizio', '0');
    await modelo(page, 'Wave').click();
    await page.click('#mc-salvar');
    await expect(page.locator('#modelos-overlay')).toBeVisible();
    await expect(page.locator('#mc-config h4')).toHaveText('Configuração do Modelo Painel');
    await expect(page.locator('#mc-erro')).toContainText('maior que zero');
    expect(await lerCfg(page)).toBeNull();
    await page.fill('#mc-esp-rodizio', '');
    await page.click('#mc-salvar');
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
    expect((await lerCfg(page)).painel.esp_rodizio_cm).toBeNull();
});

test('material excluido depois de configurado: o campo mostra "produto nao encontrado"', async ({ page }) => {
    await abrir(page, { sc_modelos_cortina: { wave: { rodizio_id: 999 } } });
    await abrirJanela(page);
    await expect(trigger(page, 'rodizio_id')).toHaveText('produto não encontrado');
});

test('o backup leva e restaura a configuracao dos modelos', async ({ page }) => {
    const CFG = { wave: { suporte_teto_id: 11, rodizio_id: 13, esp_rodizio_cm: 8, esp_suporte_cm: 60, usa_corda: true } };
    await abrir(page, { sc_modelos_cortina: CFG });
    const dados = await page.evaluate(() => _dadosExportacao(false));
    expect(Object.keys(dados.config_ls)).toContain('sc_modelos_cortina');
    expect(JSON.parse(dados.config_ls.sc_modelos_cortina).wave.rodizio_id).toBe(13);
    // sem a chave no armazenamento ela nao entra; com ela voltando do backup, restaura
    await page.evaluate(() => localStorage.removeItem('sc_modelos_cortina'));
    expect(await page.evaluate(() => Object.keys(_configsLS()))).not.toContain('sc_modelos_cortina');
    await page.evaluate(d => localStorage.setItem('sc_modelos_cortina', d.config_ls.sc_modelos_cortina), dados);
    expect((await lerCfg(page)).wave.esp_rodizio_cm).toBe(8);
});

test('o resto do Estoque continua igual: abas e cabecalho', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('.header h2')).toHaveText('Gestão de Estoque');
    expect((await page.locator('.tab-nav .tab-btn').allTextContents()).map(t => t.trim()))
        .toEqual(['🧵 Tecidos', '🔩 Materiais', '🪟 Persianas', '📦 Kits', '🔍 Consulta de Estoque']);
    await page.locator('.header button', { hasText: 'Balanço de Estoque' }).click();
    await expect(page.locator('#balanco-overlay')).toBeVisible();
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
});
