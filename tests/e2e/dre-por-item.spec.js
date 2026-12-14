// DRE por Item: aba "Painel de Acompanhamento" com as subabas DRE e DRE por Item. Relogio fixo: 24/11/2026.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 10, 24, 10, 0, 0);

const MAT = [{ id: 1, nome: 'Ponteira Wave' }, { id: 2, nome: 'Trilho Suíço' }];
const CAT = [{ id: 1, nome: 'Tecido Rústico Flame', preco: 50, largura_rolo: 2.8, min_estoque: 0 }];
const PED = [
    { id: 501, clienteNome: 'Cliente Ana', status: 'Medição', data_aprovacao: '2026-03-10', data_criacao: '2026-03-01', valor: 400,
        ambientes: [{ nome: 'Sala', tecidos: [{ tecidoId: 1, nome: 'Tecido Rústico Flame', total_material: 300 }] }],
        itens: [{ materialId: 1, nome: 'Ponteira Wave', subtotal: 100 }] },
    { id: 502, clienteNome: 'Cliente Orc', status: 'Orçamento', data_criacao: '2026-03-02', valor: 999,
        ambientes: [], itens: [{ materialId: 1, nome: 'Ponteira Wave', subtotal: 999 }] },
];
const PC = [
    { id: 701, status: 'Enviado', data_envio: '2026-03-12', fornecedor_nome: 'Forn X', itens: [{ tipo: 'material', item_id: 2, item_nome: 'Trilho Suíço', subtotal: 80 }] },
    { id: 702, status: 'Rascunho', data_criacao: '2026-03-12', fornecedor_nome: 'Forn Y', itens: [{ tipo: 'material', item_id: 2, item_nome: 'Trilho Suíço', subtotal: 777 }] },
];

async function abrir(page) {
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_mat: MAT, sc_cat: CAT, sc_ped: PED, sc_pc: PC });
    await page.goto(BASE + '/financeiro.html');
    await page.locator('.fin-tab-btn[data-tab="dre"]').click();
}
async function abrirItem(page) {
    await abrir(page);
    await page.locator('.dre-sub-btn[data-sub="item"]').click();
    await expect(page.locator('#dreitem-tabela')).toBeVisible();
}
const linha = (page, chave) => page.locator('#dreitem-tabela tr[data-chave="' + chave + '"]');
const celulas = (page, chave) => linha(page, chave).locator('td');
const abrirGrupo = (page, chave) => linha(page, chave).locator('.dre-tg').click();

test('aba chama Painel de Acompanhamento e abre na subaba DRE', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('.fin-tab-btn[data-tab="dre"]')).toHaveText('Painel de Acompanhamento');
    await expect(page.locator('#fin-dre-conteudo')).toBeVisible();
    await expect(page.locator('#fin-dre-item-conteudo')).toBeHidden();
    await expect(page.locator('.dre-sub-btn[data-sub="dre"]')).toHaveClass(/active/);
});

test('DRE por Item mostra receitas e custos por produto', async ({ page }) => {
    await abrirItem(page);
    await expect(page.locator('#fin-dre-conteudo')).toBeHidden();
    await expect(page.locator('#fin-dre-item-conteudo h3').first()).toHaveText('DRE por Item — Vendas e compras por produto');
    await expect(page.locator('#dreitem-tabela thead th').first()).toHaveText('ITEM');
    await expect(page.locator('#dreitem-tabela thead th').nth(13)).toHaveText('Total 2026');
    await expect(linha(page, 'receitas')).toBeVisible();
    await expect(linha(page, 'rec:material:1')).toHaveCount(0);
    await expect(celulas(page, 'receitas').nth(2)).toHaveText('400');
    await abrirGrupo(page, 'receitas');
    await expect(celulas(page, 'rec:material:1').nth(2)).toHaveText('100');
    await expect(celulas(page, 'rec:material:1').nth(12)).toHaveText('100');
    await expect(celulas(page, 'rec:tecido:1').nth(2)).toHaveText('300');
    await expect(linha(page, 'rec:tecido:1')).toContainText('Tecido Rústico Flame');
    await abrirGrupo(page, 'custos');
    await expect(celulas(page, 'cus:material:2').nth(2)).toHaveText('(80)');
    await expect(linha(page, 'cus:material:2')).toContainText('Trilho Suíço');
    const tabela = page.locator('#dreitem-tabela');
    await expect(tabela).not.toContainText('999');
    await expect(tabela).not.toContainText('777');
});

test('clique no valor abre os pedidos', async ({ page }) => {
    await abrirItem(page);
    await abrirGrupo(page, 'receitas');
    await celulas(page, 'rec:material:1').nth(2).click();
    const jan = page.locator('#dreitem-detalhe-overlay');
    await expect(jan).toBeVisible();
    await expect(jan).toContainText('Ponteira Wave');
    await expect(jan).toContainText('#501');
    await expect(jan).toContainText('Cliente Ana');
    await expect(jan).toContainText('10/03/2026');
    await expect(jan).toContainText('100');
    await expect(jan).not.toContainText('Cliente Orc');
    await page.keyboard.press('Escape');
    await expect(jan).toHaveCount(0);
});

test('subaba lembrada', async ({ page }) => {
    await abrirItem(page);
    await page.reload();
    await page.locator('.fin-tab-btn[data-tab="dre"]').click();
    await expect(page.locator('#dreitem-tabela')).toBeVisible();
    await expect(page.locator('.dre-sub-btn[data-sub="item"]')).toHaveClass(/active/);
    await expect(page.locator('#fin-dre-conteudo')).toBeHidden();
});

test('troca de ano', async ({ page }) => {
    await abrirItem(page);
    await expect(page.locator('#dreitem-ano option[value="2026"]')).toHaveCount(1);
    await page.selectOption('#dreitem-ano', '2026');
    const anos = await page.locator('#dreitem-ano option').evaluateAll(o => o.map(x => x.value));
    expect(anos).toContain('2026');
    // ano vazio: o proprio select so lista anos com dados + atual; forca um ano sem dados pelo estado
    await page.evaluate(() => { finDreItem.ano = 2030; renderFinDreItem(); });
    await expect(celulas(page, 'receitas').nth(12)).toHaveText('0');
    await expect(celulas(page, 'custos').nth(12)).toHaveText('0');
});

test('Excel da DRE por Item', async ({ page }) => {
    await abrirItem(page);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#dreitem-btn-excel').click()]);
    expect(dl.suggestedFilename()).toBe('DRE_por_item_2026.xlsx');
});

test('Imprimir a DRE por Item', async ({ page }) => {
    await abrirItem(page);
    await page.locator('#dreitem-btn-imprimir').click();
    const ov = page.locator('#doc-modal-overlay');
    await expect(ov).toBeVisible();
    await expect(ov).toContainText('DRE por Item');
    await expect(ov.locator('thead th').first()).toHaveText('ITEM');
    await expect(ov).toContainText('Ponteira Wave');
    await expect(ov).toContainText('Trilho Suíço');
});

async function abrirRel(page) {
    await abrirItem(page);
    await page.locator('#dreitem-btn-relatorios').click();
    await expect(page.locator('#dreitem-rel-overlay')).toBeVisible();
}

test('Relatório vertical por item', async ({ page }) => {
    await abrirRel(page);
    await page.locator('#dreitem-rel-tipo-vertical').click();
    await page.locator('#dreitem-rel-tabela tr[data-chave="receitas"] .dre-tg').click();
    await page.locator('#dreitem-rel-tabela tr[data-chave="custos"] .dre-tg').click();
    await expect(page.locator('#dreitem-rel-tabela tr[data-chave="rec:material:1"]')).toContainText('25%');
    await expect(page.locator('#dreitem-rel-tabela tr[data-chave="cus:material:2"]')).toContainText('100%');
    await expect(page.locator('#dreitem-rel-tabela thead th').first()).toHaveText('ITEM');
});

test('Relatório horizontal por item e Esc', async ({ page }) => {
    await abrirItem(page);
    await page.evaluate(() => {
        db.pedidos.push({ id: 503, clienteNome: 'Cliente Bia', status: 'Medição', data_aprovacao: '2026-04-05', data_criacao: '2026-04-01', valor: 200, ambientes: [], itens: [{ materialId: 1, nome: 'Ponteira Wave', subtotal: 200 }] });
    });
    await page.locator('#dreitem-btn-relatorios').click();
    await page.locator('#dreitem-rel-tipo-horizontal').click();
    await page.selectOption('#dreitem-rel-intervalo', 'trimestral');
    await page.locator('#dreitem-rel-tabela tr[data-chave="receitas"] .dre-tg').click();
    const l = page.locator('#dreitem-rel-tabela tr[data-chave="rec:material:1"]');
    await expect(l).toContainText('+100');
    await expect(page.locator('#dreitem-rel-tabela thead')).toContainText('AH%');
    await page.keyboard.press('Escape');
    await expect(page.locator('#dreitem-rel-overlay')).toHaveCount(0);
});

test('Esc do detalhe não engole Esc de outra janela', async ({ page }) => {
    await abrirItem(page);
    await abrirGrupo(page, 'receitas');
    await celulas(page, 'rec:material:1').nth(2).click();
    await expect(page.locator('#dreitem-detalhe-overlay')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#dreitem-detalhe-overlay')).toHaveCount(0);
    // com o detalhe fechado, Esc chega a quem precisa (Relatórios)
    await page.locator('#dreitem-btn-relatorios').click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#dreitem-rel-overlay')).toHaveCount(0);
});

test('Excel dentro dos Relatórios por item', async ({ page }) => {
    await abrirRel(page);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#dreitem-rel-excel').click()]);
    expect(dl.suggestedFilename()).toMatch(/^Analise_vertical_por_item_.*\.xlsx$/);
});

test('Relatórios por item: clicar no valor abre os pedidos do período', async ({ page }) => {
    await abrirRel(page);
    await page.selectOption('#dreitem-rel-intervalo', 'trimestral');
    await page.locator('#dreitem-rel-tabela tr[data-chave="receitas"] .dre-tg').click();
    await page.locator('#dreitem-rel-tabela tr[data-chave="rec:material:1"] td[data-chave]').first().click();
    const jan = page.locator('#dreitem-detalhe-overlay');
    await expect(jan).toBeVisible();
    await expect(jan).toContainText('#501');
    await expect(jan).toContainText('Cliente Ana');
    await expect(jan).not.toContainText('Cliente Orc');
    await expect(page.locator('#dreitem-det-total')).toContainText('100,00');
    await page.keyboard.press('Escape');
    await expect(jan).toHaveCount(0);
    await expect(page.locator('#dreitem-rel-overlay')).toBeVisible();
});
