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
const card = (page, nome) => page.locator('.kanban-card:not(.kanban-fantasma)', { hasText: nome });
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

// ---- Segurar e arrastar ----
const centro = async loc => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
async function levantar(page, nome) {
    const o = await centro(card(page, nome).locator('.kanban-card-cliente'));
    await page.mouse.move(o.x, o.y);
    await page.mouse.down();
    await page.waitForTimeout(650);
    return o;
}
async function mouseNaColuna(page, status) {
    const d = await centro(page.locator(`.kanban-col[data-status="${status}"] .kanban-col-body`));
    await page.mouse.move(d.x, d.y, { steps: 6 });
    return d;
}

test('segurar 600 ms e soltar na coluna vizinha move o pedido', async ({ page }) => {
    await abrir(page);
    await levantar(page, 'Medida Ana');
    await expect(card(page, 'Medida Ana')).toHaveClass(/kanban-card-levantado/);
    await mouseNaColuna(page, 'Aguardando Tecido');
    await expect(page.locator('.kanban-col[data-status="Aguardando Tecido"]')).toHaveClass(/kanban-col-alvo/);
    await page.mouse.up();
    await expect(page.locator('.kanban-col[data-status="Aguardando Tecido"]')).toContainText('Medida Ana');
    expect((await lerPed(page, 26401)).status).toBe('Aguardando Tecido');
    await expect(page.locator('.kanban-fantasma')).toHaveCount(0);
});

test('soltar numa coluna a 2 de distancia avisa e nao move', async ({ page }) => {
    await abrir(page);
    await levantar(page, 'Medida Ana');
    await mouseNaColuna(page, 'Na Costura');
    await page.mouse.up();
    await expect(page.locator('.sc-toast').filter({ hasText: 'Mova uma etapa por vez.' }).first()).toBeVisible();
    expect((await lerPed(page, 26401)).status).toBe('Medição');
});

test('clique rapido no numero do pedido abre o pedido, sem arrastar', async ({ page }) => {
    await abrir(page);
    await card(page, 'Medida Ana').locator('.kanban-card-id').click();
    await expect(page).toHaveURL(/pedido\.html/);
});

test('mexer 30 px antes de 500 ms nao levanta o card', async ({ page }) => {
    await abrir(page);
    const o = await centro(card(page, 'Medida Ana').locator('.kanban-card-cliente'));
    await page.mouse.move(o.x, o.y);
    await page.mouse.down();
    await page.mouse.move(o.x + 30, o.y, { steps: 3 });
    await page.waitForTimeout(700);
    await expect(page.locator('.kanban-card-levantado')).toHaveCount(0);
    await expect(page.locator('.kanban-fantasma')).toHaveCount(0);
    await page.mouse.up();
});

test('Esc cancela o arrasto; soltar fora do quadro nao move', async ({ page }) => {
    await abrir(page);
    await levantar(page, 'Medida Ana');
    await mouseNaColuna(page, 'Aguardando Tecido');
    await page.keyboard.press('Escape');
    await expect(page.locator('.kanban-card-levantado')).toHaveCount(0);
    await expect(page.locator('.kanban-fantasma')).toHaveCount(0);
    await page.mouse.up();
    expect((await lerPed(page, 26401)).status).toBe('Medição');
    await levantar(page, 'Medida Ana');
    await page.mouse.move(5, 5, { steps: 6 });
    await page.mouse.up();
    expect((await lerPed(page, 26401)).status).toBe('Medição');
    await expect(page.locator('.kanban-fantasma')).toHaveCount(0);
});

test('botao do card nao inicia arrasto', async ({ page }) => {
    await abrir(page);
    const o = await centro(card(page, 'Medida Ana').locator('.kanban-seta-avancar'));
    await page.mouse.move(o.x, o.y);
    await page.mouse.down();
    await page.waitForTimeout(650);
    await expect(page.locator('.kanban-card-levantado')).toHaveCount(0);
    await page.mouse.up();
});

test('toque: segurar e soltar na coluna vizinha move o pedido', async ({ page }) => {
    await abrir(page);
    const o = await centro(card(page, 'Medida Ana').locator('.kanban-card-cliente'));
    const d = await centro(page.locator('.kanban-col[data-status="Aguardando Tecido"] .kanban-col-body'));
    const ev = (tipo, x, y) => page.evaluate(([t, px, py]) => {
        const alvo = document.elementFromPoint(px, py);
        alvo.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: t === 'pointerup' ? 0 : 1, clientX: px, clientY: py, bubbles: true, cancelable: true }));
    }, [tipo, x, y]);
    await ev('pointerdown', o.x, o.y);
    await page.waitForTimeout(650);
    await expect(card(page, 'Medida Ana')).toHaveClass(/kanban-card-levantado/);
    await ev('pointermove', d.x, d.y);
    await ev('pointerup', d.x, d.y);
    await expect(page.locator('.kanban-col[data-status="Aguardando Tecido"]')).toContainText('Medida Ana');
});

test('re-render no meio do arrasto limpa tudo sem erro', async ({ page }) => {
    const erros = [];
    page.on('pageerror', e => erros.push(e.message));
    await abrir(page);
    await levantar(page, 'Medida Ana');
    await page.evaluate(() => renderKanban());
    await expect(page.locator('.kanban-fantasma')).toHaveCount(0);
    await expect(page.locator('.kanban-card-levantado')).toHaveCount(0);
    await mouseNaColuna(page, 'Aguardando Tecido');
    await page.mouse.up();
    expect((await lerPed(page, 26401)).status).toBe('Medição');
    expect(erros).toEqual([]);
});

test('auto-rolagem na borda: leva o quadro ate a proxima coluna e solta nela', async ({ page }) => {
    await abrir(page);
    await page.setViewportSize({ width: 420, height: 900 });
    await page.waitForTimeout(400);
    const sl0 = await page.evaluate(() => document.getElementById('kanban-board').scrollLeft);
    const o = await centro(card(page, 'Medida Ana').locator('.kanban-card-cliente'));
    await page.mouse.move(o.x, o.y);
    await page.mouse.down();
    await page.waitForTimeout(650);
    const r = await page.evaluate(() => { const b = document.getElementById('kanban-board').getBoundingClientRect(); return { right: b.right, top: b.top }; });
    await page.mouse.move(r.right - 6, o.y, { steps: 6 });
    await page.waitForFunction(s => document.getElementById('kanban-board').scrollLeft > s + 150, sl0);
    await page.mouse.move(r.right - 7, o.y);
    // para de rolar ao sair da zona
    await page.mouse.move(r.right - 200, o.y, { steps: 4 });
    const alvo = page.locator('.kanban-col[data-status="Aguardando Tecido"]');
    const b = await alvo.boundingBox();
    const px = Math.min(Math.max(b.x + b.width / 2, 60), r.right - 80);
    await page.mouse.move(px, o.y, { steps: 4 });
    await expect(alvo).toHaveClass(/kanban-col-alvo/);
    await page.mouse.up();
    await expect(page.locator('.kanban-col[data-status="Aguardando Tecido"]')).toContainText('Medida Ana');
    expect((await lerPed(page, 26401)).status).toBe('Aguardando Tecido');
});
