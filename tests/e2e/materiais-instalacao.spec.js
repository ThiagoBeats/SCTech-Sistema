// Configurar Modelos > aba "Materiais de Instalacao": produto padrao do estoque para cada kit de
// fixacao; no pedido, o produto entra em Materiais e Acessorios (largura x preco por metro) com o
// selo "instalacao", refeito ao calcular, com ajustes manuais, sem mexer na composicao do kit nem no estoque.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const fixarRelogio = page => page.clock.setFixedTime(new Date(2026, 11, 13, 9, 0, 0));
const ler = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);

const mat = (id, referencia, nome, unidade, preco) => ({ id, referencia, nome, unidade, preco, preco_custo: 5, min_estoque: 0, estoque_atual: 100 });
const MATS = [
    mat(21, 'TRI-S1', 'TRILHO SUICO SIMPLES BRANCO', 'm', 25.5),
    mat(22, 'TRI-S2', 'TRILHO SUICO SIMPLES PRETO', 'm', 30),
    mat(23, 'VAR-01', 'VARAO ALUMINIO 28MM', 'm', 12),
    mat(24, 'TRI-M1', 'TRILHO MOTORIZADO 3M', 'm', 40),
    mat(17, 'BAR-01', 'BARRA DO KIT', 'un', 30),
    mat(25, 'TRI-U1', 'TRILHO EM BARRA', 'un', 90),
    mat(31, 'SUP-T1', 'SUPORTE TETO', 'un', 3),
    mat(32, 'SUP-P1', 'SUPORTE PAREDE', 'un', 2),
    mat(33, 'PON-01', 'PONTEIRA', 'un', 1)
];
const TEC = [{ id: 1, referencia: 'TEC-1', nome: 'LINHO', preco: 50, largura_rolo: 2.8 }];
const KITS = [
    { id: 905, referencia: 'FX-9', nome: 'Trilho Motorizador', fixacao: true, itens: [{ materialId: 17, nome: 'BARRA DO KIT', unidade: 'un', quantidade: 1, por_metro: false }] },
    { id: 906, referencia: 'FX-8', nome: 'Trilho Suíço Simples', fixacao: true, itens: [] },
    { id: 907, referencia: 'FX-7', nome: 'Varão Alumínio Comum', fixacao: true, itens: [] },
    { id: 908, referencia: 'KIT-X', nome: 'Kit qualquer sem fixacao', itens: [] }
];
const VAZIO = (p, extra) => Object.assign({ produto_id: p, suporte_teto_id: null, suporte_parede_id: null, ponteira_id: null, esp_suporte_cm: null }, extra || {});
const CFG = { instalacao: { 905: { produto_id: 24 }, 906: { produto_id: 21 }, 907: { produto_id: 23 } } };

async function abrir(page, pagina, extras) {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({ sc_mat: MATS, sc_cat: TEC, sc_kits: KITS, sc_est: [], sc_mov: [], sc_modelos_cortina: CFG, sc_vend: [{ id: 1, nome: 'Ana', comissao_pct: 5 }], sc_cli: [{ id: 9, nome: 'Cli Teste' }] }, extras || {}));
    await page.goto(BASE + '/' + pagina);
}
const abrirPedido = (page, extras) => abrir(page, 'pedido.html', extras);
async function abrirAba(page, extras) {
    await abrir(page, 'estoque.html', extras);
    await page.locator('#btn-config-modelos').click();
    await expect(page.locator('#modelos-overlay')).toBeVisible();
    await page.locator('#modelos-overlay .tab-btn', { hasText: 'Materiais de Instalação' }).click();
}
const linhas = page => page.evaluate(() => {
    const r = {};
    pedidoDraft.itens.forEach(i => { r[i.materialId + '|' + (i.origem || 'manual')] = i.quantidade; });
    return r;
});
async function calcular(page, { larg = 3, fixacao = '906' } = {}) {
    await page.selectOption('#a-fixacao-1', fixacao);
    await page.fill('#a-larg-1', String(larg));
    await page.locator('#a-larg-1').dispatchEvent('change');
    await page.fill('#a-alt-1', '2.5');
    await page.selectOption('#a-tecido-1-0', '1');
    await page.click('button:has-text("Calcular Consumo")');
    await expect(page.locator('.breakdown-box').first()).toBeVisible();
}
const linhaTr = (page, nome) => page.locator('#tb-itens-pedido tr', { hasText: nome });
const gatilho = (page, kit) => page.locator(`#modelos-overlay .mc-sel[data-campo="inst-${kit}"]`);

test('a aba nova fica ao lado de "Modelos de Cortinas", que continua igual', async ({ page }) => {
    await abrirAba(page);
    const abas = page.locator('#modelos-overlay .tab-nav .tab-btn');
    expect((await abas.allTextContents()).map(t => t.trim())).toEqual(['Modelos de Cortinas', 'Materiais de Instalação', 'Modelos de Persianas']);
    await expect(abas.nth(1)).toHaveClass(/active/);
    await expect(page.locator('#mc-instalacao')).toBeVisible();
    await expect(page.locator('#mc-cartoes')).toBeHidden();
    await abas.nth(0).click();
    await expect(abas.nth(0)).toHaveClass(/active/);
    await expect(page.locator('#modelos-overlay .mc-modelo')).toHaveCount(7);
    await expect(page.locator('#mc-config h4')).toHaveText('Configuração do Modelo Wave');
    await expect(page.locator('#mc-config h5')).toHaveText(['Acessórios Padrão', 'Regras de Cálculo']);
    await expect(page.locator('#mc-instalacao')).toBeHidden();
});

test('lista os kits de fixacao com o produto padrao; pesquisar por nome ou codigo e escolher; salvar e reabrir', async ({ page }) => {
    await abrirAba(page, { sc_modelos_cortina: {} });
    const linhasKit = page.locator('#mc-instalacao .mc-bloco-inst h5');
    expect((await linhasKit.allTextContents()).map(t => t.trim().replace(/este kit já tem.*/, '').trim()))
        .toEqual(['Trilho Motorizador', 'Trilho Suíço Simples', 'Varão Alumínio Comum']);
    await expect(page.locator('#mc-instalacao')).not.toContainText('Kit qualquer');
    // composicao: so o Trilho Motorizador tem
    await expect(page.locator('#mc-instalacao .mc-aviso-kit')).toHaveCount(1);
    await expect(page.locator('#mc-instalacao .mc-aviso-kit')).toContainText('este kit já tem itens na composição');
    // por codigo
    await gatilho(page, 906).click();
    await page.locator('.mc-painel .mc-busca').fill('tri-s2');
    await page.locator('.mc-painel .mc-opcao', { hasText: 'PRETO' }).click();
    await expect(gatilho(page, 906).locator('.mc-sel-txt')).toHaveText('TRILHO SUICO SIMPLES PRETO');
    // por nome
    await gatilho(page, 907).click();
    await page.locator('.mc-painel .mc-busca').fill('varao');
    await page.locator('.mc-painel .mc-opcao', { hasText: 'VARAO ALUMINIO' }).click();
    await page.screenshot({ path: process.env.CAPTURA_INSTALACAO || 'aba-instalacao.png' });
    await page.click('#mc-salvar');
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
    expect((await ler(page, 'sc_modelos_cortina')).instalacao).toEqual({ 906: VAZIO(22), 907: VAZIO(23) });
    // reabre
    await page.locator('#btn-config-modelos').click();
    await page.locator('#modelos-overlay .tab-btn', { hasText: 'Materiais de Instalação' }).click();
    await expect(gatilho(page, 906).locator('.mc-sel-txt')).toHaveText('TRILHO SUICO SIMPLES PRETO');
    await expect(gatilho(page, 907).locator('.mc-sel-txt')).toHaveText('VARAO ALUMINIO 28MM');
    await expect(gatilho(page, 905).locator('.mc-sel-txt')).toHaveText('— nenhum —');
});

test('cada kit e um bloco com trilho, suporte de teto e de parede, ponteira e espacamento; salvar grava; reabrir mostra; persianas preservado', async ({ page }) => {
    const PERS = { 'ROMANA': { guia: { ativo: true, forma: 'metro', valor: 5 } } };
    await abrirAba(page, { sc_modelos_cortina: { persianas: PERS } });
    const bloco = page.locator('#mc-instalacao .mc-bloco-inst', { hasText: 'Trilho Suíço Simples' });
    await expect(bloco.locator('.mc-linha label')).toHaveText(['Trilho ou Varão', 'Suporte (Teto)', 'Suporte (Parede)', 'Ponteira', 'Espaçamento entre suportes']);
    const pick = async (campo, termo) => { await page.locator(`#modelos-overlay .mc-sel[data-campo="${campo}"]`).click(); await page.locator('.mc-painel .mc-busca').fill(termo); await page.locator('.mc-painel .mc-opcao:not(.mc-opcao-nenhum)').first().click(); };
    await pick('inst-906', 'tri-s1');
    await pick('inst-906-suporte_teto', 'sup-t');
    await pick('inst-906-suporte_parede', 'sup-p');
    await pick('inst-906-ponteira', 'pont');
    await page.fill('#mc-esp-sup-906', '60');
    await page.click('#mc-salvar');
    await expect(page.locator('#modelos-overlay')).toHaveCount(0);
    const c = await ler(page, 'sc_modelos_cortina');
    expect(c.instalacao[906]).toEqual({ produto_id: 21, suporte_teto_id: 31, suporte_parede_id: 32, ponteira_id: 33, esp_suporte_cm: 60 });
    expect(c.persianas).toBeTruthy();
    expect(Object.keys(c.persianas)).toEqual(['ROMANA']);
    await page.locator('#btn-config-modelos').click();
    await page.locator('#modelos-overlay .tab-btn', { hasText: 'Materiais de Instalação' }).click();
    await expect(page.locator('#modelos-overlay .mc-sel[data-campo="inst-906-suporte_teto"] .mc-sel-txt')).toHaveText('SUPORTE TETO');
    await expect(page.locator('#modelos-overlay .mc-sel[data-campo="inst-906-ponteira"] .mc-sel-txt')).toHaveText('PONTEIRA');
    await expect(page.locator('#mc-esp-sup-906')).toHaveValue('60');
});

test('espacamento entre suportes "0": mostra erro na aba, nao grava nada', async ({ page }) => {
    await abrirAba(page);
    await page.fill('#mc-esp-sup-906', '0');
    await page.locator('#modelos-overlay .tab-btn', { hasText: 'Modelos de Cortinas' }).click();
    await page.click('#mc-salvar');
    await expect(page.locator('#modelos-overlay')).toBeVisible();
    await expect(page.locator('#mc-instalacao')).toBeVisible();
    await expect(page.locator('#mc-erro-inst')).toContainText('Trilho Suíço Simples — Espaçamento entre suportes: informe um número maior que zero');
    expect((await ler(page, 'sc_modelos_cortina')).instalacao[906]).toEqual({ produto_id: 21 });
});

test('Cancelar descarta a escolha; salvar na primeira aba preserva a instalacao e os modelos', async ({ page }) => {
    await abrirAba(page);
    await gatilho(page, 906).click();
    await page.locator('.mc-painel .mc-opcao', { hasText: 'PRETO' }).click();
    await page.click('#mc-cancelar');
    expect((await ler(page, 'sc_modelos_cortina')).instalacao[906]).toEqual({ produto_id: 21 });
    await page.locator('#btn-config-modelos').click();
    await page.locator('#mc-esp-rodizio').fill('8');
    await page.click('#mc-salvar');
    const c = await ler(page, 'sc_modelos_cortina');
    expect(c.instalacao).toEqual({ 905: VAZIO(24), 906: VAZIO(21), 907: VAZIO(23) });
    expect(c.wave.esp_rodizio_cm).toBe(8);
});

test('produto excluido do estoque: "produto não encontrado" no campo e nenhuma linha no pedido', async ({ page }) => {
    await abrirAba(page, { sc_modelos_cortina: { instalacao: { 906: { produto_id: 999 } } } });
    await expect(gatilho(page, 906).locator('.mc-sel-txt')).toHaveText('produto não encontrado');
    await page.goto(BASE + '/pedido.html');
    await calcular(page);
    expect(await linhas(page)).toEqual({});
});

test('pedido de 3,00 m com Trilho Suico Simples: 3,00 m x preco/m = total, com o selo instalacao', async ({ page }) => {
    await abrirPedido(page);
    await calcular(page);
    expect(await linhas(page)).toEqual({ '21|instalacao': 3 });
    const tr = linhaTr(page, 'TRILHO SUICO SIMPLES BRANCO');
    await expect(tr.locator('.kit-selo')).toHaveText('instalação');
    await expect(tr.locator('input')).toHaveValue('3');
    await expect(tr).toContainText('R$ 25.50');
    await expect(tr).toContainText('R$ 76.50');
    // nenhuma baixa ao calcular
    expect((await ler(page, 'sc_mat')).map(m => m.estoque_atual)).toEqual(MATS.map(() => 100));
    expect(await ler(page, 'sc_mov')).toEqual([]);
});

test('trocar o Material de Instalacao troca a linha; largura nova refaz; persiana nao usa', async ({ page }) => {
    await abrirPedido(page);
    await calcular(page);
    await page.selectOption('#a-fixacao-1', '907');
    expect(await linhas(page)).toEqual({ '23|instalacao': 3 });
    await page.fill('#a-larg-1', '1.25');
    await page.locator('#a-larg-1').dispatchEvent('change');
    expect(await linhas(page)).toEqual({ '23|instalacao': 1.25 });
    await expect(linhaTr(page, 'VARAO')).toContainText('R$ 15.00');
    await page.evaluate(() => removerAmbiente(1));
    expect(await linhas(page)).toEqual({});
});

test('preco alterado no estoque vale no proximo pedido; o salvo mantem o preco com que foi calculado', async ({ page }) => {
    await abrirPedido(page);
    await calcular(page);
    await page.fill('#ped-cliente-busca', 'Cli Teste');
    await page.evaluate(() => filtrarClientes());
    await page.selectOption('#ped-cliente', '9');
    await page.selectOption('#ped-vendedor', '1');
    await page.evaluate(() => { document.getElementById('ped-desconto').value = 0; salvarPedido(); });
    await page.waitForURL(/index\.html/);
    const [p] = await ler(page, 'sc_ped');
    expect(p.itens.map(i => [i.materialId, i.quantidade, i.preco_unit, i.subtotal, i.origem])).toEqual([[21, 3, 25.5, 76.5, 'instalacao']]);
    // preco do estoque sobe
    await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('sc_mat')).map(x => x.id === 21 ? { ...x, preco: 40 } : x); localStorage.setItem('sc_mat', JSON.stringify(m)); });
    await page.goto(BASE + '/pedido.html');
    await calcular(page);
    await expect(linhaTr(page, 'TRILHO SUICO SIMPLES BRANCO')).toContainText('R$ 120.00');
    // o pedido salvo, reaberto, continua com o preco antigo
    await page.evaluate(id => localStorage.setItem('sc_editando_id', String(id)), p.id);
    await page.goto(BASE + '/pedido.html');
    await expect(linhaTr(page, 'TRILHO SUICO SIMPLES BRANCO')).toContainText('R$ 76.50');
    const [salvo] = await ler(page, 'sc_ped');
    expect(salvo.itens[0].preco_unit).toBe(25.5);
});

test('ajuste manual sobrevive ao recalculo, excluir nao volta e Refazer limpa', async ({ page }) => {
    await abrirPedido(page);
    await calcular(page);
    await expect(page.locator('#ped-modelo-refazer button')).toHaveText('↺ Refazer acessórios automáticos');
    await linhaTr(page, 'TRILHO SUICO').locator('input').fill('2.5');
    await linhaTr(page, 'TRILHO SUICO').locator('input').dispatchEvent('change');
    expect(await page.evaluate(() => pedidoDraft.modelo_ajustes)).toEqual({ 'i:21': { qtd: 2.5 } });
    await page.click('button:has-text("Calcular Consumo")');
    expect(await linhas(page)).toEqual({ '21|instalacao': 2.5 });
    await page.fill('#a-larg-1', '4');
    await page.locator('#a-larg-1').dispatchEvent('change');
    expect(await linhas(page)).toEqual({ '21|instalacao': 2.5 });
    // excluir: nao volta ao recalcular (tira o foco antes, para o change nativo nao refazer a tabela no meio do clique)
    await page.locator('#a-larg-1').blur();
    await linhaTr(page, 'TRILHO SUICO').locator('button').click();
    expect(await linhas(page)).toEqual({});
    await page.click('button:has-text("Calcular Consumo")');
    expect(await linhas(page)).toEqual({});
    await expect(page.locator('#ped-modelo-refazer')).toBeVisible();
    // trocar o material do pedido a mao: a linha manual convive
    await page.evaluate(() => { document.getElementById('ped-item-mat').value = '22'; document.getElementById('ped-item-qtd').value = '3'; adicionarItemPedido(); });
    expect(await linhas(page)).toEqual({ '22|manual': 3 });
    // Refazer
    await page.click('#ped-modelo-refazer button');
    expect(await linhas(page)).toEqual({ '22|manual': 3, '21|instalacao': 4 });
    expect(await page.evaluate(() => pedidoDraft.modelo_ajustes)).toEqual({});
    // a configuracao nunca muda pelo pedido
    expect((await ler(page, 'sc_modelos_cortina')).instalacao).toEqual(CFG.instalacao);
});

test('a composicao do kit continua lancando as linhas fixacao, junto com a linha instalacao', async ({ page }) => {
    await abrirPedido(page);
    await calcular(page, { fixacao: '905' });
    expect(await linhas(page)).toEqual({ '17|fixacao': 1, '24|instalacao': 3 });
    await expect(linhaTr(page, 'BARRA DO KIT').locator('.kit-selo')).toHaveText('fixação');
    await expect(linhaTr(page, 'TRILHO MOTORIZADO').locator('.kit-selo')).toHaveText('instalação');
    // trocar o kit tira as duas e poe as do novo
    await page.selectOption('#a-fixacao-1', '906');
    expect(await linhas(page)).toEqual({ '21|instalacao': 3 });
});

test('unidade diferente de metro leva aviso na linha', async ({ page }) => {
    await abrirPedido(page, { sc_modelos_cortina: { instalacao: { 906: { produto_id: 25 } } } });
    await calcular(page);
    await expect(linhaTr(page, 'TRILHO EM BARRA')).toContainText('unidade do produto não é metro — confira');
});

test('o backup leva e restaura a configuracao de instalacao', async ({ page }) => {
    await abrirPedido(page);
    const dados = await page.evaluate(() => _dadosExportacao(false));
    expect(JSON.parse(dados.config_ls.sc_modelos_cortina).instalacao[906].produto_id).toBe(21);
    await page.evaluate(() => localStorage.removeItem('sc_modelos_cortina'));
    await page.evaluate(d => localStorage.setItem('sc_modelos_cortina', d.config_ls.sc_modelos_cortina), dados);
    expect((await ler(page, 'sc_modelos_cortina')).instalacao[907]).toEqual({ produto_id: 23 });
});
