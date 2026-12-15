// Kanban do Painel de Producao: valor no card e setas ‹ › (mesmas regras do menu "⋮").
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';

const ped = (id, nome, status, extra) => ({ id, clienteId: 1, clienteNome: nome, status, valor: 4350, amb: 'Sala', ...(extra || {}) });
const PED = () => [
    ped(26401, 'Medida Ana', 'Medição'),
    ped(26402, 'Tecido Bia', 'Aguardando Tecido', { valor: 0 }),
    ped(26403, 'Pronto Caio', 'Pronto p/ Instalação', { inst_agendado: false }),
    ped(26404, 'Financeiro Duda', 'Aguardando Financeiro'),
    ped(26405, 'Instalado Edu', 'Instalado', { data_instalado: Date.now() }),
];
const card = (page, nome) => page.locator('.kanban-card', { hasText: nome });
const lerPed = (page, id) => page.evaluate(i => JSON.parse(localStorage.getItem('sc_ped')).find(p => p.id === i), id);

async function abrir(page, papel) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await entrar(page, BASE, { sc_ped: PED(), sc_cli: [{ id: 1, nome: 'Ana' }] });
    if (papel) await page.evaluate(pp => {
        const u = JSON.parse(localStorage.getItem('sc_usr')); u[0].papel_id = pp; localStorage.setItem('sc_usr', JSON.stringify(u));
    }, papel);
    await page.goto(BASE + '/pcp.html?view=kanban');
}

test('card mostra o valor; sem valor nao mostra', async ({ page }) => {
    await abrir(page);
    await expect(card(page, 'Medida Ana').locator('.kanban-card-valor')).toHaveText('R$ 4.350,00');
    await expect(card(page, 'Instalado Edu').locator('.kanban-card-valor')).toHaveText('R$ 4.350,00');
    await expect(card(page, 'Tecido Bia').locator('.kanban-card-valor')).toHaveCount(0);
    await expect(card(page, 'Medida Ana')).toHaveAttribute('data-pedido-id', '26401');
    await expect(page.locator('.kanban-col[data-status="Na Costura"]')).toHaveCount(1);
});

test('› avanca e ‹ volta; Medicao nao tem ‹', async ({ page }) => {
    await abrir(page);
    await expect(card(page, 'Medida Ana').locator('.kanban-seta-voltar')).toHaveCount(0);
    await card(page, 'Medida Ana').locator('.kanban-seta-avancar').click();
    await expect(page.locator('.kanban-col[data-status="Aguardando Tecido"]')).toContainText('Medida Ana');
    expect((await lerPed(page, 26401)).status).toBe('Aguardando Tecido');
    await card(page, 'Medida Ana').locator('.kanban-seta-voltar').click();
    await expect(page.locator('.kanban-col[data-status="Medição"]')).toContainText('Medida Ana');
    expect((await lerPed(page, 26401)).status).toBe('Medição');
});

test('Instalado so tem ‹', async ({ page }) => {
    await abrir(page);
    await expect(card(page, 'Instalado Edu').locator('.kanban-seta-voltar')).toHaveCount(1);
    await expect(card(page, 'Instalado Edu').locator('.kanban-seta-avancar')).toHaveCount(0);
});

test('› em Pronto sem agendamento abre a agenda sem mover', async ({ page }) => {
    await abrir(page);
    await card(page, 'Pronto Caio').locator('.kanban-seta-avancar').click();
    await expect(page.locator('#pcp-view-agenda')).toBeVisible();
    expect((await lerPed(page, 26403)).status).toBe('Pronto p/ Instalação');
});

test('Aguardando Financeiro sem permissao nao mostra ›', async ({ page }) => {
    await abrir(page, 4);
    await expect(card(page, 'Financeiro Duda').locator('.kanban-seta-avancar')).toHaveCount(0);
    await expect(card(page, 'Financeiro Duda').locator('.kanban-seta-voltar')).toHaveCount(1);
});
