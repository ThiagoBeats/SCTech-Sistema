// Regime tributario e aliquota estimada: saíram de Dados da Empresa (ficam em Configuração Fiscal); os valores antigos continuam gravados.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';

test('Dados da Empresa nao mostra regime, % de imposto estimado nem tipo de nota', async ({ page }) => {
    await entrar(page, BASE, { sc_empresa: { razao_social: 'Lírio Cortinas' } });
    await page.goto(BASE + '/empresa.html');
    await expect(page.locator('#emp-razao')).toBeVisible();
    for (const id of ['emp-regime', 'emp-aliquota', 'emp-nota-tipo']) await expect(page.locator('#' + id)).toHaveCount(0);
    await expect(page.locator('#tab-emp-dados')).not.toContainText('Regime Tributário');
    await expect(page.locator('#tab-emp-dados')).not.toContainText('% de imposto estimado');
    await expect(page.locator('#tab-emp-dados')).not.toContainText('Tipo de nota mais usado');
});

test('salvar dados da empresa nao apaga regime, aliquota, tipo de nota, fiscal nem campos que a tela nao tem', async ({ page }) => {
    const fiscal = { op_simples: '3', reg_ap_trib_sn: '1', tot_trib: { p_sn: 6, fed: null, est: null, mun: null } };
    await entrar(page, BASE, { sc_empresa: { razao_social: 'Lírio Cortinas', campo_extra: 'fica', regime_tributario: 'MEI', aliquota_estimada: 4, nota_tipo_padrao: 'nfe', fiscal } });
    await page.goto(BASE + '/empresa.html');
    await page.fill('#emp-fantasia', 'lirio');
    await page.click('text=Salvar Configurações');
    const emp = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')));
    expect(emp.campo_extra).toBe('fica');
    expect(emp.regime_tributario).toBe('MEI');
    expect(emp.aliquota_estimada).toBe(4);
    expect(emp.nota_tipo_padrao).toBe('nfe');
    expect(emp.fiscal).toEqual(fiscal);
    expect(emp.nome_fantasia).toBe('LIRIO');
});
