// Cliente no exterior (NF-e parte 3b): pais (tabela oficial) e documento no exterior no cadastro. Sem rede.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PAISES = require(path.join(process.env.TESTDIR || __dirname, '../../js/tabelas-fiscais/paises.js'));

const BASE = process.env.BASE || 'http://localhost:8131';
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c)), k);
const PAIS = PAISES.itens.find(i => !i.fim && i.codigo !== '1058');

async function abrir(page) {
    await page.route('https://viacep.com.br/**', r => r.abort());
    await entrar(page, BASE, {});
    await page.goto(BASE + '/clientes.html');
    await expect(page.locator('#cli-pais')).toBeVisible();
}
async function preencher(page, pais, id) {
    await page.fill('#cli-nome', 'Cliente Exterior');
    await page.fill('#cli-rua', 'Main Street');
    await page.fill('#cli-cidade', 'Lisboa');
    if (pais !== undefined) await page.selectOption('#cli-pais', pais);
    if (id !== undefined) await page.fill('#cli-id-estrangeiro', id);
}

test('cliente: país e documento no exterior são salvos e relidos', async ({ page }) => {
    await abrir(page);
    await preencher(page, PAIS.codigo, 'AB12345');
    await page.click('#cli-btn-salvar');
    await expect(page.locator('#tb-clientes')).toContainText('Cliente Exterior');
    const c = (await lerLS(page, 'sc_cli'))[0];
    expect(c.pais).toBe(PAIS.codigo);
    expect(c.id_estrangeiro).toBe('AB12345');
    await page.evaluate(id => editarCliente(id), c.id);
    await expect(page.locator('#cli-pais')).toHaveValue(PAIS.codigo);
    await expect(page.locator('#cli-id-estrangeiro')).toHaveValue('AB12345');
});

test('cliente: país Brasil é recusado', async ({ page }) => {
    await abrir(page);
    await preencher(page, '1058');
    await page.click('#cli-btn-salvar');
    await expect(page.getByText('Cliente: o país não pode ser o Brasil; deixe em branco para cliente no Brasil.')).toBeVisible();
    expect(await lerLS(page, 'sc_cli')).toEqual([]);
});

test('cliente: documento curto é recusado', async ({ page }) => {
    await abrir(page);
    await preencher(page, PAIS.codigo, 'AB1');
    await page.click('#cli-btn-salvar');
    await expect(page.getByText('Cliente: o documento no exterior deve ter de 5 a 20 caracteres, sem espaços.')).toBeVisible();
    expect(await lerLS(page, 'sc_cli')).toEqual([]);
});

test('cliente: documento sem país é recusado', async ({ page }) => {
    await abrir(page);
    await preencher(page, '', 'AB12345');
    await page.click('#cli-btn-salvar');
    await expect(page.getByText('Cliente: informe o país para usar o documento no exterior.')).toBeVisible();
    expect(await lerLS(page, 'sc_cli')).toEqual([]);
});

test('cliente: sem país salva como hoje', async ({ page }) => {
    await abrir(page);
    await preencher(page);
    await page.click('#cli-btn-salvar');
    await expect(page.locator('#tb-clientes')).toContainText('Cliente Exterior');
    const c = (await lerLS(page, 'sc_cli'))[0];
    expect(c.pais || '').toBe('');
    expect(c.id_estrangeiro || '').toBe('');
});
