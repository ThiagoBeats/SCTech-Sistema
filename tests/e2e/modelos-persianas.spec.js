// Aba "Modelos de Persianas" da janela Configurar Modelos: modelos vindos do cadastro,
// guia niveladora e bando por modelo, salvar/reabrir, validacao e aviso de lista vazia.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const lerCfg = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_modelos_cortina') || 'null'));
const pers = (id, modelo) => ({ id, nome: 'Persiana ' + id, modelo, referencia: 'P' + id, preco_m2: 100, preco_minimo: 0 });
const INST = { '7': { produto_id: 11 } };

async function abrir(page, persianas) {
    await page.clock.setFixedTime(new Date(2026, 11, 15, 9, 0, 0));
    await entrar(page, BASE, { sc_mat: [], sc_cat: [], sc_est: [], sc_kits: [], sc_ped: [],
        sc_pers: persianas, sc_modelos_cortina: { instalacao: INST } });
    await page.goto(BASE + '/estoque.html');
    await page.locator('#btn-config-modelos').click();
    await expect(page.locator('#modelos-overlay')).toBeVisible();
    await page.locator('#modelos-overlay .tab-btn[data-aba="persianas"]').click();
}
const cartao = (page, nome) => page.locator('#mc-cartoes-pers .mc-modelo', { hasText: nome });
const PERS = [pers(1, 'ROLÔ'), pers(2, 'DOUBLE VISION'), pers(3, 'ROLÔ')];

test('a aba lista os modelos distintos do cadastro', async ({ page }) => {
    await abrir(page, PERS);
    await expect(page.locator('#mc-cartoes-pers .mc-modelo')).toHaveCount(2);
    expect((await page.locator('#mc-cartoes-pers .mc-modelo-nome').allTextContents()).map(t => t.trim())).toEqual(['DOUBLE VISION', 'ROLÔ']);
});

test('configurar ROLO, salvar, preservar instalacao e reabrir', async ({ page }) => {
    await abrir(page, PERS);
    await cartao(page, 'ROLÔ').click();
    await page.locator('#mp-guia-ativo').check();
    await page.locator('#mp-guia-forma').selectOption('metro');
    await page.locator('#mp-guia-valor').pressSequentially('1250');
    await page.locator('#mc-salvar').click();
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
    const cfg = await lerCfg(page);
    expect(cfg.persianas.ROLO.guia).toEqual({ ativo: true, forma: 'metro', valor: 12.5 });
    expect(cfg.persianas.ROLO.bando.ativo).toBe(false);
    expect(cfg.instalacao).toEqual(INST);
    await page.locator('#btn-config-modelos').click();
    await page.locator('#modelos-overlay .tab-btn[data-aba="persianas"]').click();
    await cartao(page, 'ROLÔ').click();
    await expect(page.locator('#mp-guia-ativo')).toBeChecked();
    await expect(page.locator('#mp-guia-forma')).toHaveValue('metro');
    await expect(page.locator('#mp-guia-valor')).toHaveValue('R$ 12,50');
    await expect(page.locator('#mp-bando-ativo')).not.toBeChecked();
});

test('ativo com valor vazio mostra erro e nao grava', async ({ page }) => {
    await abrir(page, PERS);
    await cartao(page, 'ROLÔ').click();
    await page.locator('#mp-bando-ativo').check();
    await page.locator('#mc-salvar').click();
    await expect(page.locator('#mc-erro-pers')).toHaveText('Modelo ROLÔ — Bandô: informe um valor maior ou igual a zero.');
    await expect(page.locator('#modelos-overlay')).toBeVisible();
    expect((await lerCfg(page)).persianas).toBeUndefined();
});

test('adicional ativo salvo com 0 reabre como R$ 0,00 e salva de novo sem erro', async ({ page }) => {
    await abrir(page, PERS);
    await cartao(page, 'ROLÔ').click();
    await page.locator('#mp-guia-ativo').check();
    await page.locator('#mp-guia-valor').pressSequentially('0');
    await expect(page.locator('#mp-guia-valor')).toHaveValue('R$ 0,00');
    await page.locator('#mc-salvar').click();
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
    expect((await lerCfg(page)).persianas.ROLO.guia.valor).toBe(0);
    await page.locator('#btn-config-modelos').click();
    await page.locator('#modelos-overlay .tab-btn[data-aba="persianas"]').click();
    await cartao(page, 'ROLÔ').click();
    await expect(page.locator('#mp-guia-valor')).toHaveValue('R$ 0,00');
    await page.locator('#mc-salvar').click();
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
    const cfg = await lerCfg(page);
    expect(cfg.persianas.ROLO.guia).toEqual({ ativo: true, forma: 'metro', valor: 0 });
});

test('sem persianas cadastradas mostra o aviso', async ({ page }) => {
    await abrir(page, []);
    await expect(page.locator('#mc-persianas')).toContainText('Nenhum modelo de persiana cadastrado. Cadastre persianas em Catálogo > Persianas.');
});
