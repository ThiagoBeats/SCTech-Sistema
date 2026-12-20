// Seletor fiscal com busca: tabela fake (sem o NCM real de 4,4 MB), montado em empresa.html.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const FAKE = {
    meta: { nome: 'ncm', titulo: 'NCM', gerado_em: '2026-12-01', vigente_em: '2026-12-01', total: 4 },
    itens: [
        { codigo: '39253000', descricao: 'Persianas, venezianas e artefatos semelhantes, de plásticos' },
        { codigo: '63039100', descricao: 'Cortinas de algodão <b>& forros</b>' },
        { codigo: '63039200', descricao: 'Cortinas de fibras sintéticas' },
        { codigo: '94039900', descricao: 'Partes de móveis' }
    ]
};

async function abrir(page, largura) {
    if (largura) await page.setViewportSize({ width: largura, height: 800 });
    await page.addInitScript(f => { window.TabelasFiscais = window.TabelasFiscais || {}; window.TabelasFiscais.ncm = f; }, FAKE);
    await entrar(page, BASE);
    await page.goto(BASE + '/empresa.html');
    await page.evaluate(() => {
        const d = document.createElement('div'); d.id = 'teste-sf'; d.style.cssText = 'padding:16px;position:relative;z-index:9999;background:inherit';
        document.body.prepend(d);
        window.__mudou = [];
    });
}
const montar = (page, extra) => page.evaluate(e => {
    const el = document.createElement('div'); document.getElementById('teste-sf').appendChild(el);
    SeletorFiscal.montar(el, Object.assign({ id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM' }, e || {}));
    document.getElementById('sf-ncm').addEventListener('change', ev => window.__mudou.push(ev.target.value));
}, extra);
const hid = page => page.locator('#sf-ncm');

test('digitar venez lista 39253000; Enter grava no hidden e dispara change', async ({ page }) => {
    await abrir(page);
    await montar(page);
    const campo = page.locator('#sf-ncm-busca');
    await expect(campo).toHaveAttribute('role', 'combobox');
    await campo.fill('venez');
    await expect(campo).toHaveAttribute('aria-expanded', 'true');
    const ops = page.locator('#sf-ncm-lista [role=option]');
    await expect(ops).toHaveCount(1);
    await expect(ops.first()).toContainText('39253000');
    await campo.press('Enter');
    await expect(hid(page)).toHaveValue('39253000');
    expect(await page.evaluate(() => window.__mudou)).toEqual(['39253000']);
    await expect(page.locator('#sf-ncm-atual')).toContainText('39253000 — Persianas');
    await expect(campo).toHaveAttribute('aria-expanded', 'false');
});

test('setas mudam o ativo, Esc fecha, descricao com < e & aparece como texto', async ({ page }) => {
    await abrir(page);
    await montar(page);
    const campo = page.locator('#sf-ncm-busca');
    await campo.fill('cortinas');
    const ops = page.locator('#sf-ncm-lista [role=option]');
    await expect(ops).toHaveCount(2);
    await expect(ops.nth(0)).toContainText('<b>& forros</b>');
    expect(await page.locator('#sf-ncm-lista b').count()).toBe(0);
    await campo.press('ArrowDown');
    await expect(ops.nth(0)).toHaveClass(/ativa/);
    const id0 = await ops.nth(0).getAttribute('id');
    await expect(campo).toHaveAttribute('aria-activedescendant', id0);
    await campo.press('ArrowDown');
    await expect(ops.nth(1)).toHaveClass(/ativa/);
    await campo.press('ArrowUp');
    await expect(ops.nth(0)).toHaveClass(/ativa/);
    await campo.press('Escape');
    await expect(campo).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#sf-ncm-lista')).toBeHidden();
    await expect(hid(page)).toHaveValue('');
});

test('clique escolhe; x limpa e dispara change; limpar(id) tambem', async ({ page }) => {
    await abrir(page);
    await montar(page);
    const campo = page.locator('#sf-ncm-busca');
    await campo.fill('63039200');
    await expect(page.locator('#sf-ncm-lista [role=option]')).toHaveCount(1);
    await page.locator('#sf-ncm-lista [role=option]').first().click();
    await expect(hid(page)).toHaveValue('63039200');
    await page.getByRole('button', { name: /Limpar NCM/ }).click();
    await expect(hid(page)).toHaveValue('');
    await expect(page.locator('#sf-ncm-atual')).toBeHidden();
    await campo.fill('9403');
    await campo.press('Enter');
    await expect(hid(page)).toHaveValue('94039900');
    await page.evaluate(() => SeletorFiscal.limpar('sf-ncm'));
    await expect(hid(page)).toHaveValue('');
    expect(await page.evaluate(() => window.__mudou)).toEqual(['63039200', '', '94039900', '']);
});

test('valor inicial existente e inexistente; tabela ausente mostra mensagem', async ({ page }) => {
    await abrir(page);
    await montar(page, { valor: '63039100' });
    await expect(page.locator('#sf-ncm-atual')).toHaveText('63039100 — Cortinas de algodão <b>& forros</b>');
    await page.evaluate(() => {
        const el = document.createElement('div'); document.getElementById('teste-sf').appendChild(el);
        SeletorFiscal.montar(el, { id: 'sf-x', tabela: 'ncm', rotulo: 'X', valor: '11111111' });
        const el2 = document.createElement('div'); document.getElementById('teste-sf').appendChild(el2);
        SeletorFiscal.montar(el2, { id: 'sf-y', tabela: 'cest', rotulo: 'Y' });
    });
    await expect(page.locator('#sf-x-atual')).toHaveText('11111111 — não encontrado na tabela');
    await page.route(/tabelas-fiscais\/cest\.js/, r => r.fulfill({ status: 404, body: '' }));
    await page.locator('#sf-y-busca').focus();
    await expect(page.locator('#sf-y-lista')).toContainText('Não foi possível carregar a tabela CEST. Recarregue a página.');
});

test('390 px sem rolagem horizontal e tema escuro com fundo nao branco', async ({ page }) => {
    await abrir(page, 390);
    await montar(page);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.locator('#sf-ncm-busca').fill('cortinas');
    await expect(page.locator('#sf-ncm-lista [role=option]').first()).toBeVisible();
    const r = await page.evaluate(() => ({
        sobra: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        campo: getComputedStyle(document.getElementById('sf-ncm-busca')).backgroundColor,
        lista: getComputedStyle(document.getElementById('sf-ncm-lista')).backgroundColor
    }));
    expect(r.sobra).toBeLessThanOrEqual(0);
    expect(r.campo).not.toBe('rgb(255, 255, 255)');
    expect(r.lista).not.toBe('rgb(255, 255, 255)');
});
