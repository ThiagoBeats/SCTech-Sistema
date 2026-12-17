// Ajustes de 05/12: o % de imposto estimado do Resultado vem de Configuracoes fiscais (Configuração Fiscal);
// sem configuracao fiscal cai no valor antigo gravado em Dados da Empresa. Relogio fixo: 05/12/2026.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 11, 5, 10, 0, 0);
const M = '2026-11';
const CR = [{ id: 1, pedido_id: 1, cliente_nome: 'Cli', descricao: 'Pedido', valor: 10000, data_vencimento: '2026-11-05', data_pagamento: '2026-11-10', status: 'Pago', parcela_tipo: 'saldo' }];
const fiscal = (op, tot) => ({ op_simples: op, reg_ap_trib_sn: op === '3' ? '1' : '', tot_trib: Object.assign({ p_sn: null, fed: null, est: null, mun: null }, tot) });

async function abrir(page, empresa) {
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_cr: CR, sc_cp: [], sc_empresa: Object.assign({ razao_social: 'CORTINAS X' }, empresa) });
    await page.goto(BASE + '/financeiro.html');
}
const imposto = page => page.evaluate(m => { const r = resultadoFinanceiroDoMes(m); return { valor: r.imposto.valor, estimado: r.imposto.estimado, semAliquota: !!r.imposto.semAliquota }; }, M);
const aviso = page => page.evaluate(m => { renderResultadoMes(m); return document.getElementById('res-imposto-aviso').textContent; }, M);

test('ME-EPP 6% na aba Fiscal: imposto estimado = 6% do faturamento, com a origem na tela do Resultado', async ({ page }) => {
    await abrir(page, { fiscal: fiscal('3', { p_sn: 6 }) });
    expect(await imposto(page)).toEqual({ valor: 600, estimado: true, semAliquota: false });
    expect(await aviso(page)).toBe('guia ainda não lançada — estimativa R$ 600,00 · Imposto estimado: 6% (Configurações fiscais)');
});

test('a configuracao fiscal vence o valor antigo gravado em Dados da Empresa', async ({ page }) => {
    await abrir(page, { aliquota_estimada: 10, fiscal: fiscal('3', { p_sn: 6.5 }) });
    expect((await imposto(page)).valor).toBe(650);
    expect(await aviso(page)).toContain('Imposto estimado: 6,5% (Configurações fiscais)');
});

test('nao optante soma federal + estadual + municipal; MEI nao estima imposto', async ({ page }) => {
    await abrir(page, { fiscal: fiscal('1', { fed: 4, est: 1, mun: 2 }) });
    expect((await imposto(page)).valor).toBe(700);
    await abrir(page, { aliquota_estimada: 10, fiscal: fiscal('2', {}) });
    expect(await imposto(page)).toEqual({ valor: 0, estimado: true, semAliquota: true });
    expect(await aviso(page)).toBe('MEI: imposto fixo mensal (DAS-MEI), sem % sobre o faturamento');
});

test('sem configuracao fiscal: usa o valor antigo gravado (e mostra a origem); sem nada, pede para informar em Configuração Fiscal', async ({ page }) => {
    await abrir(page, { aliquota_estimada: 5 });
    expect((await imposto(page)).valor).toBe(500);
    expect(await aviso(page)).toContain('Imposto estimado: 5% (valor salvo antes em Dados da Empresa)');
    await abrir(page, {});
    expect((await imposto(page)).semAliquota).toBe(true);
    expect(await aviso(page)).toBe('Informe o % de tributos em Configuração Fiscal para estimar o imposto');
});

test('Visao Geral usa a mesma aliquota fiscal', async ({ page }) => {
    await abrir(page, { fiscal: fiscal('3', { p_sn: 6 }) });
    const lucro = await page.evaluate(() => { _finPeriodo = 'custom'; _finDataIni = '2026-11-01'; _finDataFim = '2026-11-30'; return dinheiroDoPeriodoFin().lucro; });
    expect(lucro).toBe(9400);
});
