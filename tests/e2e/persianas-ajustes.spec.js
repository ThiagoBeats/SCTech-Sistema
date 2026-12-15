// Persianas — ajustes (entrega 1): cadastro sem o campo cor, rotulo "Nome do Produto + Cor",
// MAIUSCULAS, migracao unica das persianas ja cadastradas e aviso fixo na importacao.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';

const PERS = { id: 51, referencia: 'rol-01', modelo: 'rolô', nome: 'Rolô Blackout', colecao: '', cor: 'Cinza', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1, largura_max: 2.8, altura_max: 3, fornecedor_id: null, fornecedor_nome: '', imagem: '', estoque_atual: 5, min_estoque: 0, estoque_infinito: false };

test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-15T12:00:00Z'));
});

async function abrir(page, pers, semMarca) {
    await entrar(page, BASE, { sc_cat: [], sc_mat: [], sc_est: [], sc_ped: [], sc_forn: [{ id: 7, nome: 'RC Tecidos' }], sc_pers: pers || [] });
    if (semMarca) await page.evaluate(() => localStorage.removeItem('sc_pers_migr_cor_v1'));
    await page.goto(BASE + '/catalogo.html');
    await page.click('button[data-tab="cat-persianas"]');
}

test('o formulario nao tem o campo cor e o rotulo e Nome do Produto + Cor', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#pers-cor')).toHaveCount(0);
    await expect(page.locator('label', { hasText: 'Cor ou Código da Cor' })).toHaveCount(0);
    await expect(page.locator('#tab-cat-persianas label', { hasText: 'Nome do Produto + Cor' })).toHaveCount(1);
});

test('salvar grava nome, codigo e modelo em maiusculas', async ({ page }) => {
    await abrir(page);
    await page.fill('#pers-ref', 'rol 10');
    await page.fill('#pers-modelo', 'rolô');
    await page.fill('#pers-nome', 'rolô blackout');
    await page.fill('#pers-custo', '40,00');
    await page.fill('#pers-markup', '50');
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers') || '[]'))).length).toBe(1);
    const [p] = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers')));
    expect(p).toMatchObject({ referencia: 'ROL10', modelo: 'ROLÔ', nome: 'ROLÔ BLACKOUT', cor: '' });
});

test('migracao unica: a cor vai para o nome, tudo em maiusculas, e a marca e gravada', async ({ page }) => {
    await abrir(page, [PERS, { ...PERS, id: 52, referencia: 'rol-02', nome: 'Rolô Branco', cor: 'branco' }], true);
    await expect.poll(async () => page.evaluate(() => localStorage.getItem('sc_pers_migr_cor_v1'))).toBe('1');
    const lista = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers')));
    expect(lista.map(p => p.nome)).toEqual(['ROLÔ BLACKOUT CINZA', 'ROLÔ BRANCO']);
    expect(lista.map(p => p.cor)).toEqual(['', '']);
    expect(lista[0]).toMatchObject({ referencia: 'ROL-01', modelo: 'ROLÔ' });
    await expect(page.locator('#tb-persianas tr', { hasText: 'ROLÔ BLACKOUT CINZA' })).toHaveCount(1);
});

test('com a marca ja gravada a migracao nao roda de novo', async ({ page }) => {
    await abrir(page, [PERS]);
    await page.evaluate(() => localStorage.setItem('sc_pers_migr_cor_v1', '1'));
    await page.goto(BASE + '/catalogo.html');
    const [p] = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers')));
    expect(p.nome).toBe('Rolô Blackout');
    expect(p.cor).toBe('Cinza');
});

test('a importacao de persianas mostra o aviso fixo', async ({ page }) => {
    await abrir(page);
    await page.click('text=📥 Importar tabela');
    await page.locator('#imp-colar').fill(['Cód.\tDescrição\tModelo\tValor m²', 'RL-01\tBlackout\tRolô\t120,00'].join('\n'));
    await page.selectOption('#imp-fornecedor', '7');
    await page.fill('#imp-markup', '50');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.locator('#imp-corpo tbody select').first().selectOption('persiana');
    await page.click('#imp-corpo button:has-text("Continuar")');
    const texto = 'Atenção: escolha o Modelo de cada persiana (Rolô, Double Vision, Horizontal…) para ela aparecer no pedido, e informe a Área mínima.';
    await expect(page.locator('.imp-aviso-persiana')).toHaveText(texto);
    await expect(page.locator('.imp-aviso-persiana')).toBeVisible();
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.waitForFunction(() => _impEstado.passo === 4);
    await expect(page.locator('.imp-aviso-persiana')).toHaveText(texto);
});
