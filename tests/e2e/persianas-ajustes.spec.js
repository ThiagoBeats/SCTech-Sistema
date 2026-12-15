// Persianas — ajustes (entrega 1): cadastro sem o campo cor, rotulo "Nome do Produto + Cor",
// MAIUSCULAS, migracao unica das persianas ja cadastradas e aviso fixo na importacao.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';

const PERS = { id: 51, referencia: 'rol-01', modelo: 'rolô', nome: 'Rolô Blackout', colecao: '', cor: 'Cinza', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1, largura_max: 2.8, altura_max: 3, fornecedor_id: null, fornecedor_nome: '', imagem: '', estoque_atual: 5, min_estoque: 0, estoque_infinito: false };

test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-15T12:00:00Z'));
});

async function abrir(page, pers, semMarca) {
    await entrar(page, BASE, { sc_cat: [], sc_mat: [], sc_est: [], sc_ped: [], sc_forn: [{ id: 7, nome: 'RC Tecidos' }], sc_pers: pers || [] });
    if (semMarca) await page.evaluate(() => localStorage.removeItem('sc_pers_migr_cor_v1'));
    await page.goto(BASE + '/catalogo.html');
    await page.click('button[data-tab="cat-persianas"]');
}

test('o formulario nao tem o campo cor e o rotulo e Nome do Produto + Cor', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#pers-cor')).toHaveCount(0);
    await expect(page.locator('label', { hasText: 'Cor ou Código da Cor' })).toHaveCount(0);
    await expect(page.locator('#tab-cat-persianas label', { hasText: 'Nome do Produto + Cor' })).toHaveCount(1);
});

test('salvar grava nome, codigo e modelo em maiusculas', async ({ page }) => {
    await abrir(page);
    await page.fill('#pers-ref', 'rol 10');
    await page.fill('#pers-modelo', 'rolô');
    await page.fill('#pers-nome', 'rolô blackout');
    await page.fill('#pers-custo', '40,00');
    await page.fill('#pers-markup', '50');
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers') || '[]'))).length).toBe(1);
    const [p] = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers')));
    expect(p).toMatchObject({ referencia: 'ROL10', modelo: 'ROLÔ', nome: 'ROLÔ BLACKOUT', cor: '' });
});

test('migracao unica: a cor vai para o nome, tudo em maiusculas, e a marca e gravada', async ({ page }) => {
    await abrir(page, [PERS, { ...PERS, id: 52, referencia: 'rol-02', nome: 'Rolô Branco', cor: 'branco' }], true);
    await expect.poll(async () => page.evaluate(() => localStorage.getItem('sc_pers_migr_cor_v1'))).toBe('1');
    const lista = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers')));
    expect(lista.map(p => p.nome)).toEqual(['ROLÔ BLACKOUT CINZA', 'ROLÔ BRANCO']);
    expect(lista.map(p => p.cor)).toEqual(['', '']);
    expect(lista[0]).toMatchObject({ referencia: 'ROL-01', modelo: 'ROLÔ' });
    await expect(page.locator('#tb-persianas tr', { hasText: 'ROLÔ BLACKOUT CINZA' })).toHaveCount(1);
});

test('com a marca ja gravada a migracao nao roda de novo', async ({ page }) => {
    await abrir(page, [PERS]);
    await page.evaluate(() => localStorage.setItem('sc_pers_migr_cor_v1', '1'));
    await page.goto(BASE + '/catalogo.html');
    const [p] = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers')));
    expect(p.nome).toBe('Rolô Blackout');
    expect(p.cor).toBe('Cinza');
});

test('a importacao de persianas mostra o aviso fixo', async ({ page }) => {
    await abrir(page);
    await page.click('text=📥 Importar tabela');
    await page.locator('#imp-colar').fill(['Cód.\tDescrição\tModelo\tValor m²', 'RL-01\tBlackout\tRolô\t120,00'].join('\n'));
    await page.selectOption('#imp-fornecedor', '7');
    await page.fill('#imp-markup', '50');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.locator('#imp-corpo tbody select').first().selectOption('persiana');
    await page.click('#imp-corpo button:has-text("Continuar")');
    const texto = 'Atenção: escolha o Modelo de cada persiana (Rolô, Double Vision, Horizontal…) para ela aparecer no pedido, e informe a Área mínima.';
    await expect(page.locator('.imp-aviso-persiana')).toHaveText(texto);
    await expect(page.locator('.imp-aviso-persiana')).toBeVisible();
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.waitForFunction(() => _impEstado.passo === 4);
    await expect(page.locator('.imp-aviso-persiana')).toHaveText(texto);
});

// --- Pedido: acionamento e Ref. Persiana (entrega 1, tarefa 2) ---------------------------------
const P_A = { id: 51, referencia: 'ROL-1', modelo: 'ROLÔ', nome: 'ROLÔ BLACKOUT', colecao: '', cor: '', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1, largura_max: 2.8, altura_max: 3, fornecedor_id: null, fornecedor_nome: '', imagem: '', estoque_atual: 12, min_estoque: 0, estoque_infinito: false };
const P_B = { ...P_A, id: 52, referencia: 'ROM-1', modelo: 'ROMANA', nome: 'ROMANA LINHO', preco: 100 };
const TEC = { id: 1, referencia: 'TEC-01', nome: 'TRICO HERA', preco: 100, preco_custo: 60, largura_rolo: 2.8, estoque_infinito: true };
const SEED_PED = { sc_vend: [{ id: 1, nome: 'Ana', comissao_pct: 5 }], sc_cli: [{ id: 9, nome: 'Cli Teste' }], sc_cat: [TEC], sc_mat: [], sc_pers: [P_A, P_B], sc_ped: [], sc_est: [] };

async function abrirPedido(page, extras) {
    await entrar(page, BASE, Object.assign({}, SEED_PED, extras || {}));
    await page.goto(BASE + '/pedido.html');
    await page.waitForFunction(() => typeof pedidoDraft !== 'undefined' && pedidoDraft.ambientes.length > 0);
}
const virar = async (page, id) => { await page.selectOption(`#a-tipo-${id}`, 'persiana'); await expect(page.locator(`#a-pers-prod-${id}`)).toBeVisible(); };

test('persiana: acionamento com altura grava no ambiente e a OS mostra o texto', async ({ page }) => {
    await abrirPedido(page);
    await virar(page, 1);
    await expect(page.locator('#a-acion-grupo-1')).toContainText('Com acionamento');
    await expect(page.locator('#a-acion-grupo-1')).toContainText('Sem acionamento');
    await page.fill('#a-amb-1', 'Sala');
    await page.selectOption('#a-pers-prod-1', '51');
    await page.fill('#a-larg-1', '1.2'); await page.locator('#a-larg-1').dispatchEvent('change');
    await page.fill('#a-alt-1', '1.5'); await page.locator('#a-alt-1').dispatchEvent('change');
    await expect(page.locator('#a-acion-alt-grupo-1')).toBeHidden();
    await page.check('input[name="a-acion-1"][value="com"]');
    await expect(page.locator('#a-acion-alt-grupo-1')).toBeVisible();
    await page.fill('#a-acion-alt-1', '1.20');
    await page.click('#amb-card-1 button:has-text("Calcular Valor")');
    await expect(page.locator('#pers-bd-1')).toContainText('Valor da persiana');
    await page.fill('#ped-cliente-busca', 'Cli Teste');
    await page.evaluate(() => filtrarClientes());
    await page.selectOption('#ped-cliente', '9');
    await page.selectOption('#ped-vendedor', '1');
    await page.fill('#ped-entrega', '2099-12-01');
    await page.click('button:has-text("Salvar Pedido")');
    await page.waitForURL(/index\.html/);
    const [ped] = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped')));
    expect(ped.ambientes[0]).toMatchObject({ produto_tipo: 'persiana', acionamento: 'com', altura_acionamento: 1.2 });
    const os = await page.evaluate(id => gerarHTMLOS(id), ped.id);
    expect(os).toContain('Com acionamento — altura 1,2 m');
});

test('trocar cortina -> persiana -> cortina nao perde o acionamento de cada tipo', async ({ page }) => {
    await abrirPedido(page);
    await page.check('input[name="a-acion-1"][value="com"]');
    await page.fill('#a-acion-alt-1', '1.1');
    await virar(page, 1);
    await expect(page.locator('input[name="a-acion-1"]:checked')).toHaveCount(0);
    await page.check('input[name="a-acion-1"][value="sem"]');
    await page.selectOption('#a-tipo-1', 'cortina');
    await expect(page.locator('input[name="a-acion-1"][value="com"]')).toBeChecked();
    await expect(page.locator('#a-acion-alt-1')).toHaveValue('1.1');
    await virar(page, 1);
    await expect(page.locator('input[name="a-acion-1"][value="sem"]')).toBeChecked();
});

test('Ref. Persiana: digitar o codigo + Enter preenche modelo e produto; escolher o produto preenche a Ref.', async ({ page }) => {
    await abrirPedido(page);
    await virar(page, 1);
    const rotulos = await page.locator('#amb-card-1 .form-group > label').allInnerTexts();
    const i = rotulos.findIndex(t => t.includes('Ref. Persiana'));
    expect(i).toBeGreaterThan(-1);
    expect(rotulos[i - 1]).toContain('Modelo da Persiana');
    expect(rotulos[i + 1]).toContain('Persiana (Produto)');
    await page.fill('#a-pers-ref-1', 'rol-1');
    await page.press('#a-pers-ref-1', 'Enter');
    await expect(page.locator('#a-pers-modelo-1')).toHaveValue('ROLÔ');
    await expect(page.locator('#a-pers-prod-1')).toHaveValue('51');
    await expect(page.locator('#a-pers-ref-1')).toHaveValue('ROL-1');
    await page.selectOption('#a-pers-prod-1', '51');
    await page.selectOption('#a-pers-modelo-1', '');
    await page.selectOption('#a-pers-prod-1', '52');
    await expect(page.locator('#a-pers-ref-1')).toHaveValue('ROM-1');
});

test('Ref. Persiana inexistente mostra aviso e nao muda nada', async ({ page }) => {
    await abrirPedido(page);
    await virar(page, 1);
    await page.selectOption('#a-pers-prod-1', '52');
    await page.fill('#a-pers-ref-1', 'xx-99');
    await page.locator('#a-pers-ref-1').blur();
    await expect(page.locator('.sc-toast').filter({ hasText: 'Código não encontrado' }).first()).toBeVisible();
    await expect(page.locator('#a-pers-prod-1')).toHaveValue('52');
    await expect(page.locator('#a-pers-modelo-1')).toHaveValue('ROMANA');
});

test('pedido antigo de persiana (sem acionamento) abre e salva sem erro', async ({ page }) => {
    const ped = { id: 888, clienteId: 9, clienteNome: 'Cli Teste', amb: 'Sala', status: 'Orçamento', data_criacao: 1700000000000, data_entrega: '2099-12-01',
        ambientes: [{ id: 1, calculado: true, produto_tipo: 'persiana', amb: 'Sala', abertura: 'A', local_instalacao: 'Parede', largura: 1.2, altura: 1.5, tecidos: [], total_material: 108,
            persiana: { persianaId: 51, referencia: 'ROL-1', nome: 'ROLÔ BLACKOUT', cor: '', modelo: 'ROLÔ', abertura: 'A', local_instalacao: 'Parede', largura: 1.2, altura: 1.5, quantidade: 1, observacoes: '', area_minima: 1, area_real: 1.8, area_faturavel: 1.8, preco_m2: 60, valor_unit: 108, total: 108 } }],
        itens: [], maoObra: 0, total_material: 108, total_acessorios: 0, desconto_pct: 0, desconto_valor: 0, valor: 108, vendedor_id: 1, vendedor_nome: 'Ana' };
    await entrar(page, BASE, Object.assign({}, SEED_PED, { sc_ped: [ped] }));
    await page.evaluate(() => localStorage.setItem('sc_editando_id', 888));
    await page.goto(BASE + '/pedido.html');
    await page.waitForFunction(() => typeof pedidoDraft !== 'undefined' && pedidoDraft.ambientes.length > 0);
    await expect(page.locator('#a-pers-ref-1')).toHaveValue('ROL-1');
    await expect(page.locator('input[name="a-acion-1"]:checked')).toHaveCount(0);
    await page.click('button:has-text("Salvar Pedido")');
    await page.waitForURL(/index\.html/);
    const [salvo] = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped')));
    expect(salvo.ambientes[0].persiana.persianaId).toBe(51);
    expect(salvo.ambientes[0].grupo_persiana).toBeUndefined();
});
