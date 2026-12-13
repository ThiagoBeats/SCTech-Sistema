// Persianas na compra (pos-entrega 4): "Adicionar ao carrinho" (Catalogo, Estoque e selecao
// em lote) em m2, carrinho -> pedido de compra, item de persiana no formulario manual,
// recebimento (soma saldo, registra movimento, NAO mexe no preco de venda) e "Pedido de
// compra a partir da venda" com cortina + persiana (area real x quantidade).
const { test, expect } = require('@playwright/test');
const { entrar, acaoMenu } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const MODAL = '#carrinho-add-modal';
const fixarRelogio = page => page.clock.setFixedTime(new Date(2026, 11, 12, 9, 0, 0));
const ler = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || '[]'), k);

const FORN = [{ id: 7, nome: 'Persianas Sul' }, { id: 8, nome: 'RC Tecidos' }];
const TEC = { id: 1, referencia: 'TEC-01', nome: 'TRICO HERA', preco: 100, preco_custo: 60, largura_rolo: 1.4, min_estoque: 0, fornecedor_id: 8, fornecedor_nome: 'RC Tecidos' };
const PERS = { id: 51, referencia: 'ROL-01', modelo: 'Rolô', nome: 'Rolô Blackout', cor: 'Branco', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1, fornecedor_id: 7, fornecedor_nome: 'Persianas Sul', estoque_atual: 12.5, min_estoque: 5, estoque_infinito: false };
const SEMFORN = { ...PERS, id: 52, referencia: 'ROL-02', nome: 'Rolô Grafite', cor: 'Grafite', fornecedor_id: null, fornecedor_nome: '', estoque_atual: 3 };
const INF = { ...PERS, id: 53, referencia: 'INF-01', modelo: 'Vertical', nome: 'Vertical Infinita', estoque_atual: 0, min_estoque: 0, estoque_infinito: true };
const MAT = { id: 11, referencia: 'MAT-01', nome: 'TRILHO', unidade: 'm', preco: 48, preco_custo: 30, estoque_atual: 5, fornecedor_id: 8, fornecedor_nome: 'RC Tecidos' };

async function abrir(page, pagina, extras) {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({ sc_forn: FORN, sc_cat: [TEC], sc_mat: [MAT], sc_kits: [], sc_est: [], sc_ped: [], sc_pc: [], sc_mov: [], sc_carrinhos: [], sc_pers: [PERS, SEMFORN, INF] }, extras || {}));
    await page.goto(BASE + '/' + pagina);
}

// --- Carrinho ----------------------------------------------------------------

test('Catalogo > Persianas: o menu da linha adiciona ao carrinho em m2, do fornecedor do cadastro', async ({ page }) => {
    await abrir(page, 'catalogo.html');
    await page.click('button[data-tab="cat-persianas"]');
    await acaoMenu(page, page.locator('#tb-persianas tr', { hasText: 'Rolô Blackout' }), 'Adicionar ao carrinho');
    const modal = page.locator(MODAL);
    await expect(modal).toContainText('Rolô Blackout');
    await expect(modal).toContainText('Persianas Sul');
    await expect(modal.locator('.car-add-un')).toHaveText('m²');
    await page.fill(MODAL + ' .car-add-qtd', '7,5');
    await page.click(MODAL + ' button:has-text("Adicionar")');
    await expect(page.locator('.sc-toast').last()).toHaveText('Adicionado ao carrinho de Persianas Sul');
    const c = await ler(page, 'sc_carrinhos');
    expect(c).toHaveLength(1);
    expect(c[0].fornecedor_id).toBe(7);
    expect(c[0].itens).toEqual([{ tipo: 'persiana', item_id: 51, item_nome: 'Rolô Blackout', referencia: 'ROL-01', unidade: 'm²', quantidade: 7.5, preco_unit: 40, subtotal: 300, observacao: '' }]);
    // somar de novo vira a mesma linha
    await acaoMenu(page, page.locator('#tb-persianas tr', { hasText: 'Rolô Blackout' }), 'Adicionar ao carrinho');
    await page.fill(MODAL + ' .car-add-qtd', '2,5');
    await page.click(MODAL + ' button:has-text("Adicionar")');
    const c2 = await ler(page, 'sc_carrinhos');
    expect(c2[0].itens).toHaveLength(1);
    expect(c2[0].itens[0]).toMatchObject({ quantidade: 10, subtotal: 400 });
});

test('Estoque > Persianas: o menu da linha tambem adiciona ao carrinho', async ({ page }) => {
    await abrir(page, 'estoque.html');
    await page.click('button[data-tab="persianas"]');
    await acaoMenu(page, page.locator('#tb-estoque-pers tr', { hasText: 'Rolô Blackout' }), 'Adicionar ao carrinho');
    await expect(page.locator(MODAL + ' .car-add-un')).toHaveText('m²');
    await page.fill(MODAL + ' .car-add-qtd', '4');
    await page.click(MODAL + ' button:has-text("Adicionar")');
    const c = await ler(page, 'sc_carrinhos');
    expect(c[0].itens[0]).toMatchObject({ tipo: 'persiana', item_id: 51, unidade: 'm²', quantidade: 4 });
});

test('selecao em lote: agrupa por fornecedor e pergunta o fornecedor de quem nao tem', async ({ page }) => {
    await abrir(page, 'catalogo.html');
    await page.click('button[data-tab="cat-persianas"]');
    await page.locator('#tb-persianas tr', { hasText: 'Rolô Blackout' }).locator('input[type=checkbox]').check();
    await page.locator('#tb-persianas tr', { hasText: 'Rolô Grafite' }).locator('input[type=checkbox]').check();
    await page.click('#sel-pers-barra .btn-sel-carrinho');
    const linhas = page.locator(MODAL + ' .car-add-linha');
    await expect(linhas).toHaveCount(2);
    await linhas.nth(0).locator('.car-add-qtd').fill('3');
    await linhas.nth(1).locator('.car-add-qtd').fill('2');
    await page.click(MODAL + ' button:has-text("Adicionar")');
    await expect(linhas.nth(1).locator('.car-add-erro')).toContainText('Escolha o fornecedor');
    await linhas.nth(1).locator('.car-add-forn').selectOption('8');
    await page.click(MODAL + ' button:has-text("Adicionar")');
    await expect(page.locator(MODAL)).toHaveCount(0);
    const c = await ler(page, 'sc_carrinhos');
    expect(c.map(x => [x.fornecedor_id, x.itens.map(i => [i.item_id, i.quantidade, i.unidade])]).sort()).toEqual([[7, [[51, 3, 'm²']]], [8, [[52, 2, 'm²']]]]);
    // o fornecedor escolhido ficou no cadastro
    expect((await ler(page, 'sc_pers')).find(p => p.id === 52).fornecedor_id).toBe(8);
});

test('tecido e material continuam no carrinho com a unidade de sempre', async ({ page }) => {
    await abrir(page, 'catalogo.html');
    await acaoMenu(page, page.locator('#tb-catalogo tr', { hasText: 'TRICO HERA' }), 'Adicionar ao carrinho');
    await expect(page.locator(MODAL + ' .car-add-un')).toHaveText('m');
    await page.fill(MODAL + ' .car-add-qtd', '5');
    await page.click(MODAL + ' button:has-text("Adicionar")');
    const c = await ler(page, 'sc_carrinhos');
    expect(c[0].itens[0]).toMatchObject({ tipo: 'tecido', unidade: 'm', quantidade: 5 });
});

// --- Carrinho -> pedido de compra -> recebimento --------------------------------

test('carrinho com persiana vira pedido de compra; Recebido soma o saldo, registra o movimento e nao muda o preco de venda', async ({ page }) => {
    const car = { fornecedor_id: 7, novo: true, atualizado_em: 1, itens: [{ tipo: 'persiana', item_id: 51, item_nome: 'Rolô Blackout', referencia: 'ROL-01', unidade: 'm²', quantidade: 6, preco_unit: 45, subtotal: 270, observacao: '' }] };
    await abrir(page, 'fornecedores.html', { sc_carrinhos: [car] });
    await page.click('#btn-abrir-carrinhos');
    await page.locator('#carrinhos-lista-modal .carrinhos-lista-item', { hasText: 'Persianas Sul' }).click();
    await page.locator('#carrinho-modal button:has-text("Fechar e gerar pedido")').click();
    await page.click('#sc-modal-ok');
    const pcs = await ler(page, 'sc_pc');
    expect(pcs).toHaveLength(1);
    expect(pcs[0].itens[0]).toMatchObject({ tipo: 'persiana', item_id: 51, unidade: 'm²', quantidade: 6, preco_unit: 45 });
    const tr = page.locator(`#tb-pedidos-compra tr[data-pc-id="${pcs[0].id}"]`);
    await expect(tr).toContainText('Rascunho');

    await page.evaluate(i => { atualizarStatusPC(i, 'Recebido'); }, pcs[0].id);
    await page.locator('#pcp-agora').click();
    const modal = page.locator('#pcent-modal');
    const linha = modal.locator('.pcent-linha[data-tipo="persiana"]');
    await expect(linha).toContainText('Rolô Blackout');
    await expect(linha).toContainText('(Persiana)');
    await expect(linha.locator('.pcent-qtd')).toHaveValue('6');
    await expect(linha.locator('.pcent-custo')).toHaveValue('R$ 45,00');
    await expect(linha.locator('.pcent-margem'), 'persiana nao tem margem').toHaveCount(0);
    await page.locator('#pcent-ok').click();
    await expect.poll(async () => (await ler(page, 'sc_pers')).find(p => p.id === 51).estoque_atual).toBe(18.5);
    const p = (await ler(page, 'sc_pers')).find(x => x.id === 51);
    expect(p.preco).toBe(60);          // preco de venda intacto
    expect(p.preco_custo).toBe(45);    // so o custo muda
    const mov = await ler(page, 'sc_mov');
    expect(mov).toHaveLength(1);
    expect(mov[0]).toMatchObject({ tipo: 'Entrada', item_tipo: 'persiana', quantidade: 6, unidade: 'm²' });
    expect((await ler(page, 'sc_pc'))[0].entrada_estoque_data).toBe('2026-12-12');
});

test('Recebido: persiana infinita e persiana sem cadastro nao entram', async ({ page }) => {
    const pc = { id: 5001, fornecedor_id: 7, fornecedor_nome: 'Persianas Sul', data_criacao: 1, status: 'Enviado', itens: [
        { tipo: 'persiana', item_id: 53, item_nome: 'Vertical Infinita', unidade: 'm²', quantidade: 4, preco_unit: 40, subtotal: 160 },
        { tipo: 'persiana', item_id: 99, item_nome: 'Apagada', unidade: 'm²', quantidade: 2, preco_unit: 40, subtotal: 80 },
        { tipo: 'persiana', item_id: 52, item_nome: 'Rolô Grafite', unidade: 'm²', quantidade: 2, preco_unit: 40, subtotal: 80 }] };
    await abrir(page, 'fornecedores.html?tab=pedidos', { sc_pc: [pc] });
    await page.evaluate(() => { atualizarStatusPC(5001, 'Recebido'); });
    await page.locator('#pcp-agora').click();
    const modal = page.locator('#pcent-modal');
    await expect(modal.locator('.pcent-infinito')).toContainText('sem controle de estoque');
    await expect(modal.locator('.pcent-sem')).toContainText('sem cadastro');
    await page.locator('#pcent-ok').click();
    await expect.poll(async () => (await ler(page, 'sc_pers')).find(p => p.id === 52).estoque_atual).toBe(5);
    expect((await ler(page, 'sc_pers')).find(p => p.id === 53).estoque_atual).toBe(0);
    expect(await ler(page, 'sc_mov')).toHaveLength(1);
});

// --- Formulario manual do pedido de compra ------------------------------------

test('formulario manual: Tipo Persiana escolhe a persiana, preenche o codigo e usa m² e o custo', async ({ page }) => {
    await abrir(page, 'fornecedores.html?tab=novo');
    await expect(page.locator('#pc-item-tipo option')).toHaveText(['Material', 'Tecido', 'Kit', 'Persiana']);
    await page.selectOption('#pc-item-tipo', 'persiana');
    await page.fill('#pc-item-codigo', 'rol-01');
    await expect(page.locator('#pc-item-id')).toHaveValue('51');
    await page.fill('#pc-item-qtd', '3.5');
    await page.click('button[onclick="adicionarItemPC()"]');
    const linha = page.locator('#tb-pc-draft tr').first();
    await expect(linha).toContainText('Rolô Blackout');
    await expect(linha).toContainText('(Persiana)');
    await expect(linha).toContainText('R$ 40.00/m²');
    await page.selectOption('#pc-fornecedor', '7');
    await page.click('#pc-btn-salvar');
    await page.waitForURL(/tab=pedidos/);
    const pcs = await ler(page, 'sc_pc');
    expect(pcs[0].itens[0]).toMatchObject({ tipo: 'persiana', item_id: 51, unidade: 'm²', quantidade: 3.5, preco_unit: 40, subtotal: 140, referencia: 'ROL-01' });
});

// --- Pedido de compra a partir da venda ----------------------------------------

const AMB_PERS = (id, amb, persianaId, area_real, quantidade) => ({ id, amb, produto_tipo: 'persiana', calculado: true, tecidos: [], total_material: 100,
    persiana: { persianaId, referencia: 'X', nome: 'x', largura: 1, altura: 1, quantidade, area_real, area_faturavel: area_real, total: 100 } });
const PEDIDO = {
    id: 26001, clienteId: 1, clienteNome: 'Pedro Alves', status: 'Medição', valor: 2000, vendedor_nome: 'Ana', data_entrega: '2026-12-20',
    ambientes: [
        { id: 1, amb: 'Sala', tecidos: [{ tecidoId: 1, tecidoNome: 'TRICO HERA', consumo_linear: 6.5 }] },
        AMB_PERS(2, 'Escritorio', 51, 1.2, 2),
        AMB_PERS(3, 'Quarto', 51, 0.9, 1),
        AMB_PERS(4, 'Varanda', 53, 2, 1),
        AMB_PERS(5, 'Sem produto', null, 2, 1),
    ],
    itens: [{ materialId: 11, nome: 'TRILHO', unidade: 'm', quantidade: 3 }],
};
const linhasImport = page => page.locator('#pc-import-itens tbody tr');
const linhaImport = (page, nome) => linhasImport(page).filter({ has: page.locator('.pc-import-nome', { hasText: nome }) });

test('PC a partir da venda: persianas somam area real x quantidade por produto, com fornecedor e estoque', async ({ page }) => {
    await abrir(page, 'fornecedores.html?tab=pedidos', { sc_ped: [PEDIDO] });
    await page.click('#pc-btn-importar');
    await expect(page.locator('#pc-import-pedidos-tb tr[data-ped="26001"] td').nth(5)).toHaveText('4');   // tecido + 2 persianas + material
    await page.click('#pc-import-pedidos-tb tr[data-ped="26001"]');
    await expect(linhasImport(page)).toHaveCount(4);
    const rolo = linhaImport(page, 'Rolô Blackout');
    await expect(rolo.locator('input[type=number]'), '1,2 x 2 + 0,9 x 1').toHaveValue('3.3');
    await expect(rolo.locator('.pc-import-qtd span')).toHaveText('m²');
    await expect(rolo.locator('.pc-import-tipo')).toHaveText('Persiana');
    await expect(rolo).toContainText('Persianas Sul');
    await expect(rolo).toContainText('ROL-01');
    await expect(rolo.locator('.pc-import-est')).toHaveText('12.50 m²');
    await expect(linhaImport(page, 'Vertical Infinita').locator('.pc-import-est')).toHaveText('∞');
    // tecido e material seguem como antes
    await expect(linhaImport(page, 'TRICO HERA').locator('input[type=number]')).toHaveValue('6.5');
    await expect(linhaImport(page, 'TRILHO').locator('.pc-import-est')).toHaveText('5.00 m');
});

test('PC a partir da venda: gerar com so persianas do mesmo fornecedor leva ao formulario com a origem', async ({ page }) => {
    await abrir(page, 'fornecedores.html?tab=pedidos', { sc_ped: [PEDIDO] });
    await page.click('#pc-btn-importar');
    await page.click('#pc-import-pedidos-tb tr[data-ped="26001"]');
    await page.click('#pc-import-todos');   // desmarca tudo
    await linhaImport(page, 'Rolô Blackout').locator('.pc-import-chk').check();
    await linhaImport(page, 'Vertical Infinita').locator('.pc-import-chk').check();
    await page.click('#pc-import-gerar');
    await page.waitForURL(/tab=novo/);
    await expect(page.locator('#pc-fornecedor')).toHaveValue('7');
    await expect(page.locator('#pc-item-tipo')).toHaveValue('persiana');
    await expect(page.locator('#tb-pc-draft tr')).toHaveCount(3);
    await page.click('#pc-btn-salvar');
    await page.waitForURL(/tab=pedidos/);
    const pcs = await ler(page, 'sc_pc');
    expect(pcs).toHaveLength(1);
    expect(pcs[0]).toMatchObject({ fornecedor_id: 7, pedido_venda_id: 26001 });
    expect(pcs[0].itens.map(i => [i.tipo, i.item_nome, i.quantidade, i.unidade, i.preco_unit])).toEqual([['persiana', 'Rolô Blackout', 3.3, 'm²', 40], ['persiana', 'Vertical Infinita', 2, 'm²', 40]]);
    // o item ja comprado aparece marcado como comprado na proxima importacao
    await page.click('#pc-btn-importar');
    await page.click('#pc-import-pedidos-tb tr[data-ped="26001"]');
    await expect(linhaImport(page, 'Rolô Blackout')).toContainText('Já comprado para este pedido');
    await expect(linhaImport(page, 'TRICO HERA')).not.toContainText('Já comprado');
});

test('pedido so de cortina: a lista de itens e a mesma de antes (sem persiana)', async ({ page }) => {
    const so = { ...PEDIDO, ambientes: [PEDIDO.ambientes[0]] };
    await abrir(page, 'fornecedores.html?tab=pedidos', { sc_ped: [so] });
    await page.click('#pc-btn-importar');
    await page.click('#pc-import-pedidos-tb tr[data-ped="26001"]');
    await expect(linhasImport(page)).toHaveCount(2);
    await expect(page.locator('#pc-import-itens')).not.toContainText('Persiana');
});
