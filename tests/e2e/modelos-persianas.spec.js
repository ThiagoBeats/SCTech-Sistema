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
    expect(cfg.instalacao).toEqual({ 7: { produto_id: 11, suporte_teto_id: null, suporte_parede_id: null, ponteira_id: null, esp_suporte_cm: null } });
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

// ---- Adicionais no pedido, proposta e OS ----------------------------------
const PERS_ROLO = { id: 51, referencia: 'ROL-01', modelo: 'ROLÔ', nome: 'ROLO BLACKOUT', cor: 'Branco', unidade: 'm²', preco_custo: 40, preco: 100, area_minima: 1, estoque_infinito: true };
const PERS_OUTRA = { ...PERS_ROLO, id: 52, referencia: 'DV-01', modelo: 'DOUBLE VISION', nome: 'DOUBLE' };
const CFG = (guia) => ({ persianas: { ROLO: { guia: Object.assign({ ativo: true, forma: 'metro', valor: 10 }, guia), bando: { ativo: true, forma: 'unidade', valor: 25 } } } });
const CLI = [{ id: 9, nome: 'Cli Teste' }];
const VEND = [{ id: 1, nome: 'Ana', comissao_pct: 5 }];

async function abrirPedido(page, cfg, extras) {
    await page.clock.setFixedTime(new Date(2026, 11, 15, 9, 0, 0));
    await entrar(page, BASE, Object.assign({ sc_vend: VEND, sc_cli: CLI, sc_cat: [], sc_mat: [], sc_pers: [PERS_ROLO, PERS_OUTRA], sc_ped: [], sc_est: [], sc_modelos_cortina: cfg }, extras || {}));
    if (extras && extras.editando) await page.evaluate(i => localStorage.setItem('sc_editando_id', i), extras.editando);
    await page.goto(BASE + '/pedido.html');
    await page.waitForFunction(() => typeof pedidoDraft !== 'undefined' && pedidoDraft.ambientes.length > 0);
}
async function montar(page, id, larg, alt, qtd, marcar) {
    await page.selectOption(`#a-tipo-${id}`, 'persiana');
    await page.selectOption(`#a-pers-prod-${id}`, '51');
    for (const [c, v] of [[`#a-larg-${id}`, larg], [`#a-alt-${id}`, alt], [`#a-pers-qtd-${id}`, qtd]]) { await page.fill(c, v); await page.locator(c).dispatchEvent('change'); }
    for (const ch of marcar || []) await page.locator(`#a-pers-${ch}-${id}`).check();
    await page.click(`#amb-card-${id} button:has-text("Calcular Valor")`);
}
const totalAmb = page => page.evaluate(() => pedidoDraft.ambientes[0].total_material);

test('guia por metro e bando por unidade somam ao total do ambiente', async ({ page }) => {
    await abrirPedido(page, CFG());
    await montar(page, 1, '2', '1.5', '1', ['guia', 'bando']);
    expect(await totalAmb(page)).toBe(345);
    await expect(page.locator('#pers-bd-1')).toContainText('Com guia niveladora');
    await expect(page.locator('#pers-bd-1')).toContainText('Com bandô');
    const p = await page.evaluate(() => pedidoDraft.ambientes[0].persiana);
    expect(p.valor_unit).toBe(300);
    expect(p.valor_adicionais).toBe(45);
    expect(p.adicionais.map(x => x.chave)).toEqual(['guia', 'bando']);
});

test('por m2 usa a area real, nao a minima', async ({ page }) => {
    await abrirPedido(page, CFG({ forma: 'm2' }));
    await montar(page, 1, '0.5', '0.5', '1', ['guia']);
    const p = await page.evaluate(() => pedidoDraft.ambientes[0].persiana);
    expect(p.adicionais[0].valor).toBe(2.5);
    expect(await totalAmb(page)).toBe(102.5);
});

test('modelo sem adicional ativo nao mostra as caixas', async ({ page }) => {
    await abrirPedido(page, CFG());
    await page.selectOption('#a-tipo-1', 'persiana');
    await page.selectOption('#a-pers-prod-1', '52');
    await expect(page.locator('#a-pers-guia-1')).toHaveCount(0);
    await expect(page.locator('#a-pers-bando-1')).toHaveCount(0);
    await page.selectOption('#a-pers-modelo-1', '');
    await page.selectOption('#a-pers-prod-1', '51');
    await expect(page.locator('#a-pers-guia-1')).toBeVisible();
    await expect(page.locator('#a-pers-bando-1')).toBeVisible();
});

test('caixa marcada que ficou desligada no modelo novo e desmarcada no Calcular', async ({ page }) => {
    await abrirPedido(page, CFG());
    await montar(page, 1, '2', '1.5', '1', ['bando']);
    expect(await totalAmb(page)).toBe(325);
    await page.selectOption('#a-pers-modelo-1', '');
    await page.selectOption('#a-pers-prod-1', '52');
    await expect(page.locator('#a-pers-bando-1')).toBeChecked();
    await page.click('#amb-card-1 button:has-text("Calcular Valor")');
    expect(await totalAmb(page)).toBe(300);
    await expect(page.locator('#a-pers-bando-1')).toHaveCount(0);
    expect(await page.evaluate(() => pedidoDraft.ambientes[0].persiana.com_bando)).toBe(false);
});

test('marcar a caixa depois de calcular invalida o calculo', async ({ page }) => {
    await abrirPedido(page, CFG());
    await montar(page, 1, '2', '1.5', '1', []);
    expect(await totalAmb(page)).toBe(300);
    await page.locator('#a-pers-guia-1').check();
    expect(await page.evaluate(() => pedidoDraft.ambientes[0].calculado)).toBe(false);
});

async function salvarComAdicionais(page) {
    await page.fill('#ped-cliente-busca', 'Cli Teste');
    await page.evaluate(() => filtrarClientes());
    await page.selectOption('#ped-cliente', '9');
    await page.selectOption('#ped-vendedor', '1');
    await page.fill('#ped-entrega', '2099-12-01');
    await page.click('button:has-text("Salvar Pedido")');
    await page.waitForURL(/index\.html/);
}

test('retrato: mudar a config depois nao altera o pedido salvo; proposta e OS mostram os adicionais', async ({ page }) => {
    await abrirPedido(page, CFG());
    await montar(page, 1, '2', '1.5', '1', ['guia', 'bando']);
    await salvarComAdicionais(page);
    const ped = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped'))[0]);
    await page.evaluate(c => localStorage.setItem('sc_modelos_cortina', JSON.stringify(c)), CFG({ valor: 99 }));
    await page.evaluate(i => localStorage.setItem('sc_editando_id', i), ped.id);
    await page.goto(BASE + '/pedido.html');
    await page.waitForFunction(() => typeof pedidoDraft !== 'undefined' && pedidoDraft.ambientes.length > 0);
    expect(await totalAmb(page)).toBe(345);
    await expect(page.locator('#a-pers-guia-1')).toBeChecked();
    await page.goto(BASE + '/pcp.html');
    await page.waitForFunction(() => typeof db !== 'undefined' && db.pedidos.length > 0 && db.clientes.length > 0);
    const r = await page.evaluate(() => { const p = db.pedidos[0], c = db.clientes[0]; return { os: _htmlOS(p, c), proposta: _htmlProposta(p, c, 15) }; });
    for (const h of [r.os, r.proposta]) { expect(h).toContain('Com guia niveladora'); expect(h).toContain('Com bandô'); }
});

test('pedido antigo sem os campos calcula como antes', async ({ page }) => {
    await abrirPedido(page, undefined);
    await montar(page, 1, '2', '1.5', '1', []);
    expect(await totalAmb(page)).toBe(300);
    await expect(page.locator('#a-pers-guia-1')).toHaveCount(0);
});
