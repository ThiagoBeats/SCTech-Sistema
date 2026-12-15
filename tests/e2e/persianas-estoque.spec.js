// Aba "Persianas" do Estoque (entrega 3): entrada com Codigo -> Nome -> Modelo ligados
// (busca nos dois sentidos, nomes parecidos, nao encontrado), saldo e historico,
// saida que recusa mais que o saldo, estoque infinito, tabela sem custo, consulta e
// as outras abas do estoque intactas.
const { test, expect } = require('@playwright/test');
const { entrar, abrirMenuAcoes } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const MENU = '#menu-acoes-flutuante';

// Relogio fixo: nada aqui depende do dia em que o teste roda.
const fixarRelogio = page => page.clock.setFixedTime(new Date(2026, 11, 12, 9, 0, 0));

const TEC = { id: 1, referencia: 'TEC-01', nome: 'TRICO HERA', preco: 100, preco_custo: 60, largura_rolo: 1.4, min_estoque: 10 };
const MAT = { id: 11, referencia: 'MAT-01', nome: 'TRILHO SUICO', unidade: 'm', preco: 48, preco_custo: 30, min_estoque: 0, estoque_atual: 5 };
const PERS = { id: 51, referencia: 'ROL-01', modelo: 'Rolô', nome: 'Rolô Blackout', colecao: '', cor: 'Branco', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1, largura_max: 2.8, altura_max: 3, fornecedor_id: 7, fornecedor_nome: 'Persianas Sul', imagem: '', estoque_atual: 12.5, min_estoque: 5, estoque_infinito: false };
const PERS2 = { ...PERS, id: 52, referencia: 'ROL-02', cor: 'Grafite', preco_custo: 42, preco: 63, estoque_atual: 3 };
const ROMANA = { ...PERS, id: 53, referencia: 'ROM-10', modelo: 'Romana', nome: 'Romana Linho', cor: '', preco_custo: 80, preco: 120, estoque_atual: 20, min_estoque: 0, fornecedor_nome: 'Persianas Norte' };
const HOR25 = { ...PERS, id: 54, referencia: 'HOR 25', modelo: 'Horizontal', nome: 'Horizontal Alumínio 25mm', cor: '', estoque_atual: 8, min_estoque: 0 };
const HOR50 = { ...HOR25, id: 55, referencia: 'HOR-50', nome: 'Horizontal Alumínio 50mm' };
const INF = { ...PERS, id: 56, referencia: 'INF-01', modelo: 'Vertical', nome: 'Vertical Infinita', cor: '', estoque_atual: 0, min_estoque: 0, estoque_infinito: true };
const TODAS = [PERS, PERS2, ROMANA, HOR25, HOR50, INF];

async function abrir(page, extras) {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({ sc_cat: [TEC], sc_mat: [MAT], sc_kits: [], sc_est: [], sc_ped: [], sc_forn: [], sc_pers: TODAS, sc_mov: [] }, extras || {}));
    await page.goto(BASE + '/estoque.html');
    await page.click('button[data-tab="persianas"]');
}

const persistidas = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers') || '[]'));
const movimentos = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_mov') || '[]'));
const aviso = async page => (await page.locator('.sc-modal-msg').innerText()).replace(/\s+/g, ' ');
const fecharAviso = async page => { const ok = page.locator('#sc-modal-ok'); if (await ok.count()) await ok.click(); await page.waitForTimeout(200); };
const cabecalhos = (page, tabela) => page.locator(tabela + ' thead th').allInnerTexts().then(l => l.map(t => t.replace(/[⇅▲▼]/g, '').trim()));
// Confirma o dialogo e espera a tela recarregar (salvarERecarregar).
const confirmarERecarregar = page => Promise.all([page.waitForNavigation(), page.click('#sc-modal-ok')]);

// --- Aba e formulario --------------------------------------------------------

test('a aba Persianas fica entre Materiais e Kits e as outras abas seguem iguais', async ({ page }) => {
    await abrir(page);
    const abas = (await page.locator('.tab-nav .tab-btn:not(.tab-back-btn)').allInnerTexts()).map(t => t.trim());
    expect(abas.length).toBe(5);
    expect(abas[1]).toContain('Materiais');
    expect(abas[2]).toContain('Persianas');
    expect(abas[3]).toContain('Kits');
    await expect(page.locator('#tab-persianas')).toBeVisible();
    // formularios de entrada de tecido e material continuam com margem e preco de venda
    const labelsMat = await page.locator('#tab-materiais .card').first().locator('label').allInnerTexts();
    expect(labelsMat.some(l => /Margem/.test(l))).toBe(true);
    expect(labelsMat.some(l => /Pre[çc]o de Venda/.test(l))).toBe(true);
    const labelsTec = await page.locator('#tab-tecidos .card').first().locator('label').allInnerTexts();
    expect(labelsTec.some(l => /Margem/.test(l))).toBe(true);
});

test('o formulario de entrada tem Codigo, Nome e Modelo nessa ordem, e nenhum campo de margem', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#tab-persianas h3').first()).toHaveText('Registrar entrada de persianas');
    const rotulos = (await page.locator('#tab-persianas .card').first().locator('label').allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim());
    expect(rotulos[0]).toMatch(/^C[óo]digo/);
    expect(rotulos[1]).toMatch(/^Nome/);
    expect(rotulos[2]).toMatch(/^Modelo/);
    expect(rotulos.slice(3).map(r => r.split(' ')[0])).toEqual(['Quantidade', 'Custo', 'Fornecedor', 'Data']);
    expect(rotulos.some(r => /margem|pre[çc]o de venda/i.test(r))).toBe(false);
    await expect(page.locator('#est-pers-modelo')).toHaveAttribute('readonly', '');
    // a ordem na tela: Codigo antes de Nome antes de Modelo
    const x = id => page.locator(id).boundingBox().then(b => b.x);
    const y = id => page.locator(id).boundingBox().then(b => b.y);
    expect(await y('#est-pers-ref') <= await y('#est-pers-nome') + 2).toBe(true);
    expect(await x('#est-pers-ref')).toBeLessThan(await x('#est-pers-nome'));
    expect(await x('#est-pers-nome')).toBeLessThan(await x('#est-pers-modelo'));
});

// --- Busca nos dois sentidos -------------------------------------------------

test('digitar o codigo preenche nome, modelo, custo e fornecedor (sem diferenciar caixa nem espaco)', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-ref', 'rom-10');
    await expect(page.locator('#est-pers-nome')).toHaveValue('Romana Linho');
    await expect(page.locator('#est-pers-modelo')).toHaveValue('Romana');
    await expect(page.locator('#est-pers-custo')).toHaveValue(/80,00/);
    await expect(page.locator('#est-pers-fornecedor')).toHaveValue('Persianas Norte');
    await expect(page.locator('#est-pers-id')).toHaveValue('53');
    // codigo cadastrado com espaco ("HOR 25") acha digitando junto
    await page.fill('#est-pers-ref', 'hor25');
    await expect(page.locator('#est-pers-nome')).toHaveValue('Horizontal Alumínio 25mm');
    await expect(page.locator('#est-pers-id')).toHaveValue('54');
});

test('digitar o nome (sem acento, sem caixa) preenche codigo e modelo do mesmo registro', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-nome', 'romana linho');
    await expect(page.locator('#est-pers-ref')).toHaveValue('ROM-10');
    await expect(page.locator('#est-pers-modelo')).toHaveValue('Romana');
    await expect(page.locator('#est-pers-id')).toHaveValue('53');
    await page.fill('#est-pers-nome', 'horizontal aluminio 50MM');
    await expect(page.locator('#est-pers-ref')).toHaveValue('HOR-50');
    await expect(page.locator('#est-pers-id')).toHaveValue('55');
});

test('nome parcial com um unico achado vira lista de uma opcao; Enter escolhe', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-nome', 'linho');
    await expect(page.locator('#est-pers-nome-sug .consulta-sug-item')).toHaveCount(1);
    await expect(page.locator('#est-pers-id')).toHaveValue('');
    await page.press('#est-pers-nome', 'Enter');
    await expect(page.locator('#est-pers-ref')).toHaveValue('ROM-10');
    await expect(page.locator('#est-pers-modelo')).toHaveValue('Romana');
});

test('nomes parecidos mostram a lista para escolher, com codigo, modelo e cor', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-nome', 'horizontal');
    const itens = page.locator('#est-pers-nome-sug .consulta-sug-item');
    await expect(itens).toHaveCount(2);
    await expect(page.locator('#est-pers-id')).toHaveValue('');
    await expect(itens.nth(0)).toContainText('HOR 25');
    await expect(itens.nth(1)).toContainText('HOR-50');
    await itens.nth(1).click();
    await expect(page.locator('#est-pers-ref')).toHaveValue('HOR-50');
    await expect(page.locator('#est-pers-nome')).toHaveValue('Horizontal Alumínio 50mm');
    await expect(page.locator('#est-pers-modelo')).toHaveValue('Horizontal');
    await expect(page.locator('#est-pers-nome-sug')).not.toHaveClass(/aberta/);
});

test('mesmo nome em duas cores tambem pede escolha (a cor faz parte do nome)', async ({ page }) => {
    await abrir(page, { sc_pers: [{ ...PERS, nome: 'Rolô Blackout Branco', cor: '' }, { ...PERS2, nome: 'Rolô Blackout Grafite', cor: '' }] });
    await page.fill('#est-pers-nome', 'Rolô Blackout');
    const itens = page.locator('#est-pers-nome-sug .consulta-sug-item');
    await expect(itens).toHaveCount(2);
    await expect(itens.nth(0)).toContainText('Branco');
    await expect(itens.nth(1)).toContainText('Grafite');
    await itens.nth(1).click();
    await expect(page.locator('#est-pers-ref')).toHaveValue('ROL-02');
    await expect(page.locator('#est-pers-custo')).toHaveValue(/42,00/);
});

test('o campo Codigo tambem sugere codigos parecidos', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-ref', 'rol');
    const itens = page.locator('#est-pers-ref-sug .consulta-sug-item');
    await expect(itens).toHaveCount(2);
    await expect(page.locator('#est-pers-id')).toHaveValue('');
    await itens.nth(0).click();
    await expect(page.locator('#est-pers-ref')).toHaveValue('ROL-01');
    await expect(page.locator('#est-pers-nome')).toHaveValue('Rolô Blackout');
});

test('codigo ou nome que nao existe: avisa, nao cria produto e nao deixa registrar', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-ref', 'ZZZ-99');
    await expect(page.locator('#est-pers-msg')).toBeVisible();
    await expect(page.locator('#est-pers-msg')).toContainText('não encontrada');
    await expect(page.locator('#est-pers-id')).toHaveValue('');
    await page.fill('#est-pers-ref', '');
    await expect(page.locator('#est-pers-msg')).toBeHidden();
    await page.fill('#est-pers-nome', 'Cortina Inexistente');
    await expect(page.locator('#est-pers-msg')).toContainText('não encontrada');
    await page.fill('#est-pers-qtd', '5');
    await page.click('#tab-persianas button:has-text("Registrar Entrada")');
    expect(await aviso(page)).toMatch(/Escolha a persiana/);
    await fecharAviso(page);
    expect((await persistidas(page)).length).toBe(TODAS.length);
    expect((await movimentos(page)).length).toBe(0);
});

test('a busca so enxerga Persianas: codigo de tecido ou material nao e achado', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-ref', 'TEC-01');
    await expect(page.locator('#est-pers-id')).toHaveValue('');
    await expect(page.locator('#est-pers-msg')).toContainText('não encontrada');
    await page.fill('#est-pers-nome', 'TRILHO SUICO');
    await expect(page.locator('#est-pers-id')).toHaveValue('');
    await expect(page.locator('#est-pers-msg')).toContainText('não encontrada');
});

test('trocar de produto limpa os campos ligados (nada de dado velho)', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-ref', 'ROM-10');
    await expect(page.locator('#est-pers-modelo')).toHaveValue('Romana');
    // mexer no Codigo desfaz a escolha: nome, modelo, custo, fornecedor somem
    await page.fill('#est-pers-ref', 'ROM-1');
    await expect(page.locator('#est-pers-id')).toHaveValue('');
    await expect(page.locator('#est-pers-nome')).toHaveValue('');
    await expect(page.locator('#est-pers-modelo')).toHaveValue('');
    await expect(page.locator('#est-pers-custo')).toHaveValue('');
    await expect(page.locator('#est-pers-fornecedor')).toHaveValue('');
    // escolher pelo nome e depois editar o nome: tira o codigo
    await page.fill('#est-pers-nome', 'Romana Linho');
    await expect(page.locator('#est-pers-ref')).toHaveValue('ROM-10');
    await page.fill('#est-pers-nome', 'Romana Lin');
    await expect(page.locator('#est-pers-id')).toHaveValue('');
    await expect(page.locator('#est-pers-ref')).toHaveValue('');
    await expect(page.locator('#est-pers-modelo')).toHaveValue('');
    // trocar direto de um produto para outro
    await page.fill('#est-pers-ref', 'HOR-50');
    await expect(page.locator('#est-pers-nome')).toHaveValue('Horizontal Alumínio 50mm');
    await page.fill('#est-pers-ref', 'ROL-01');
    await expect(page.locator('#est-pers-nome')).toHaveValue('Rolô Blackout');
    await expect(page.locator('#est-pers-modelo')).toHaveValue('Rolô');
    await expect(page.locator('#est-pers-fornecedor')).toHaveValue('Persianas Sul');
});

// --- Entrada -----------------------------------------------------------------

test('entrada soma ao saldo, grava o historico e nao mexe no preco de venda', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-ref', 'ROL-01');
    await page.fill('#est-pers-qtd', '7,5'.replace(',', '.'));
    await page.fill('#est-pers-data', '2026-12-10');
    await page.click('#tab-persianas button:has-text("Registrar Entrada")');
    expect(await aviso(page)).toMatch(/Rolô Blackout/);
    expect(await aviso(page)).toMatch(/7\.5 m²/);
    await confirmarERecarregar(page);
    const p = (await persistidas(page)).find(x => x.id === 51);
    expect(p.estoque_atual).toBe(20);
    expect(p.preco).toBe(60);
    expect(p.preco_custo).toBe(40);
    const mv = (await movimentos(page))[0];
    expect(mv).toMatchObject({ tipo: 'Entrada', item_tipo: 'persiana', quantidade: 7.5, unidade: 'm²' });
    expect(mv.item_nome).toContain('Rolô Blackout');
    expect(mv.referencia).toBe('Entrada 10/12/2026');
    // voltou para a aba Persianas, com o novo saldo
    await expect(page.locator('#tab-persianas')).toBeVisible();
    await expect(page.locator('#tb-estoque-pers tr', { hasText: 'ROL-01' }).first()).toContainText('20.00');
});

test('custo editado na entrada vira o custo cadastrado, mas o preco de venda e a margem nao mudam', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-nome', 'Romana Linho');
    await expect(page.locator('#est-pers-custo')).toHaveValue(/80,00/);
    await page.fill('#est-pers-custo', '95,00');
    await page.fill('#est-pers-qtd', '4');
    await page.click('#tab-persianas button:has-text("Registrar Entrada")');
    expect(await aviso(page)).toMatch(/95\.00/);
    await confirmarERecarregar(page);
    const p = (await persistidas(page)).find(x => x.id === 53);
    expect(p.estoque_atual).toBe(24);
    expect(p.preco_custo).toBe(95);
    expect(p.preco).toBe(120);
});

test('quantidade zero, vazia ou negativa e recusada', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-ref', 'ROL-01');
    for (const q of ['', '0', '-3']) {
        await page.fill('#est-pers-qtd', q);
        await page.click('#tab-persianas button:has-text("Registrar Entrada")');
        expect(await aviso(page)).toMatch(/quantidade v[áa]lida/i);
        await fecharAviso(page);
    }
    expect((await persistidas(page)).find(x => x.id === 51).estoque_atual).toBe(12.5);
    expect((await movimentos(page)).length).toBe(0);
});

test('cancelar a confirmacao nao grava nada', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-ref', 'ROL-01');
    await page.fill('#est-pers-qtd', '3');
    await page.click('#tab-persianas button:has-text("Registrar Entrada")');
    await page.click('#sc-modal-cancel');
    expect((await persistidas(page)).find(x => x.id === 51).estoque_atual).toBe(12.5);
    expect((await movimentos(page)).length).toBe(0);
});

test('estoque infinito: entrada registrada no historico, sem saldo, e sem saida', async ({ page }) => {
    await abrir(page);
    await page.fill('#est-pers-ref', 'INF-01');
    await page.fill('#est-pers-qtd', '10');
    await page.click('#tab-persianas button:has-text("Registrar Entrada")');
    await confirmarERecarregar(page);
    const p = (await persistidas(page)).find(x => x.id === 56);
    expect(p.estoque_atual).toBe(0);
    expect(p.estoque_infinito).toBe(true);
    expect((await movimentos(page))[0]).toMatchObject({ tipo: 'Entrada', item_tipo: 'persiana', quantidade: 10 });
    const linha = page.locator('#tb-estoque-pers tr', { hasText: 'INF-01' }).first();
    await expect(linha.locator('.col-num').first()).toContainText('∞');
    // sem "Registrar saida" para quem nao tem saldo: o menu so oferece o carrinho
    await linha.locator('.btn-kebab').click();
    await expect(page.locator(MENU + ' .menu-acoes-item')).toHaveText([/Adicionar ao carrinho$/]);
});

// --- Saida -------------------------------------------------------------------

async function abrirSaida(page, codigo) {
    const linha = page.locator('#tb-estoque-pers tr:not(.ajuste-form)', { hasText: codigo }).first();
    await linha.locator('.btn-kebab').click();
    await page.locator(MENU + ' .menu-acoes-item', { hasText: 'Registrar saída' }).click();
}

test('saida baixa o saldo e grava no historico com data e motivo', async ({ page }) => {
    await abrir(page);
    await abrirSaida(page, 'ROL-01');
    await page.fill('#saida-pers-qtd-51', '2,5'.replace(',', '.'));
    await page.fill('#saida-pers-data-51', '2026-12-11');
    await page.fill('#saida-pers-motivo-51', 'amostra');
    await Promise.all([page.waitForNavigation(), page.click('#saida-pers-qtd-51 >> xpath=../button[contains(text(),"Confirmar")]')]);
    const p = (await persistidas(page)).find(x => x.id === 51);
    expect(p.estoque_atual).toBe(10);
    const mv = (await movimentos(page))[0];
    expect(mv).toMatchObject({ tipo: 'Baixa Manual', item_tipo: 'persiana', quantidade: 2.5, unidade: 'm²' });
    expect(mv.referencia).toMatch(/^Saída 11\/12\/2026 — amostra$/i);   // o campo de texto capitaliza sozinho
});

test('saida acima do saldo e recusada, e saida igual ao saldo zera', async ({ page }) => {
    await abrir(page);
    await abrirSaida(page, 'ROL-02');
    await page.fill('#saida-pers-qtd-52', '3.01');
    await page.click('#saida-pers-qtd-52 >> xpath=../button[contains(text(),"Confirmar")]');
    expect(await aviso(page)).toMatch(/maior que o saldo dispon[ií]vel \(3\.00 m²\)/);
    await fecharAviso(page);
    expect((await persistidas(page)).find(x => x.id === 52).estoque_atual).toBe(3);
    expect((await movimentos(page)).length).toBe(0);
    await page.fill('#saida-pers-qtd-52', '0');
    await page.click('#saida-pers-qtd-52 >> xpath=../button[contains(text(),"Confirmar")]');
    expect(await aviso(page)).toMatch(/quantidade da sa[ií]da/i);
    await fecharAviso(page);
    await page.fill('#saida-pers-qtd-52', '3');
    await Promise.all([page.waitForNavigation(), page.click('#saida-pers-qtd-52 >> xpath=../button[contains(text(),"Confirmar")]')]);
    expect((await persistidas(page)).find(x => x.id === 52).estoque_atual).toBe(0);
});

test('cancelar a saida fecha a linha sem gravar', async ({ page }) => {
    await abrir(page);
    await abrirSaida(page, 'ROL-01');
    await expect(page.locator('#saida-pers-51')).toBeVisible();
    await page.click('#saida-pers-51 button:has-text("Cancelar")');
    await expect(page.locator('#saida-pers-51')).toBeHidden();
    expect((await movimentos(page)).length).toBe(0);
});

// --- Tabela, consulta, historico, alertas -------------------------------------

test('a tabela tem Codigo, Modelo, Nome, Unidade, Estoque, Preco, Fornecedor, Acoes e nenhum custo', async ({ page }) => {
    await abrir(page);
    const th = await cabecalhos(page, '#tabela-est-persianas');
    expect(th).toEqual(['Código', 'Modelo', 'Nome', 'Unidade', 'Estoque atual', 'Preço', 'Fornecedor', 'Ações']);
    expect(th.some(t => /custo/i.test(t))).toBe(false);
    const linha = page.locator('#tb-estoque-pers tr:not(.ajuste-form)', { hasText: 'ROM-10' }).first();
    const txt = (await linha.innerText()).replace(/\s+/g, ' ');
    expect(txt).toContain('Romana');
    expect(txt).toContain('m²');
    expect(txt).toContain('20.00');
    expect(txt).toContain('R$ 120.00');
    expect(txt).toContain('Persianas Norte');
    expect(txt).not.toMatch(/80[.,]00/);   // o custo cadastrado nao aparece
    await expect(page.locator('#tb-estoque-pers tr:not(.ajuste-form)')).toHaveCount(TODAS.length);
});

test('a busca da tabela acha por codigo, nome e modelo, e ordenar funciona', async ({ page }) => {
    await abrir(page);
    await page.fill('#busca-est-persianas', 'romana');
    await expect(page.locator('#tb-estoque-pers tr:not(.ajuste-form)')).toHaveCount(1);
    await page.fill('#busca-est-persianas', 'hor-5');
    await expect(page.locator('#tb-estoque-pers tr:not(.ajuste-form)')).toHaveCount(1);
    await page.fill('#busca-est-persianas', 'zzz');
    await expect(page.locator('#tb-estoque-pers')).toContainText('Nenhum item encontrado');
    await page.fill('#busca-est-persianas', '');
    await page.click('#tabela-est-persianas th[data-col="referencia"]');
    const codigos = await page.locator('#tb-estoque-pers tr:not(.ajuste-form) .col-codigo').allInnerTexts();
    expect(codigos).toEqual([...codigos].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })));
});

test('alerta de minimo: so persiana controlada abaixo do minimo', async ({ page }) => {
    await abrir(page);   // PERS2 tem 3 m2 e minimo 5; INF e infinita
    const alerta = page.locator('#alertas-pers-min');
    await expect(alerta).toBeVisible();
    await expect(alerta).toContainText('Rolô Blackout');
    await expect(alerta).toContainText('3.00 m²');
    await expect(alerta).not.toContainText('Vertical Infinita');
    await expect(alerta.locator('.alerta-item')).toHaveCount(1);
});

test('a Consulta de Estoque tem o filtro Persianas e mostra saldo e infinito', async ({ page }) => {
    await abrir(page);
    await page.click('.tab-btn[data-tab="consulta"]');
    await expect(page.locator('#consulta-tipo option')).toHaveText(['Todos', 'Tecidos', 'Materiais', 'Persianas', 'Kits']);
    await page.selectOption('#consulta-tipo', 'persiana');
    const linhas = page.locator('#consulta-resultados .consulta-linha');
    await expect(linhas).toHaveCount(TODAS.length);
    await expect(linhas.filter({ hasText: 'ROM-10' })).toContainText('20,00 m²');
    await expect(linhas.filter({ hasText: 'INF-01' })).toContainText('∞');
    await expect(linhas.first().locator('.consulta-tag')).toHaveText('PERS');
    await page.fill('#consulta-busca', 'romana');
    await expect(linhas).toHaveCount(1);
    await linhas.first().click();
    const detalhe = page.locator('#consulta-resultados .consulta-detalhe');
    await expect(detalhe).toContainText('Romana');
    await expect(detalhe).not.toContainText(/Custo/i);
    // Todos: tecido, material e persianas juntos
    await page.fill('#consulta-busca', '');
    await page.selectOption('#consulta-tipo', '');
    await expect(linhas).toHaveCount(2 + TODAS.length);
});

test('o Historico rotula Persiana e filtra por ela', async ({ page }) => {
    const mov = [
        { id: 1, data: Date.parse('2026-12-10T12:00:00'), tipo: 'Entrada', item_nome: 'Rolô Blackout', item_tipo: 'persiana', quantidade: 5, unidade: 'm²', referencia: 'Entrada manual' },
        { id: 2, data: Date.parse('2026-12-09T12:00:00'), tipo: 'Entrada', item_nome: 'TRILHO SUICO', item_tipo: 'material', quantidade: 2, unidade: 'm', referencia: '' },
        { id: 3, data: Date.parse('2026-12-08T12:00:00'), tipo: 'Baixa Manual', item_nome: 'Romana Linho', item_tipo: 'persiana', quantidade: 1, unidade: 'm²', referencia: '' }
    ];
    await abrir(page, { sc_mov: mov });
    await page.evaluate(() => mostrarTabEstoque('historico'));
    await expect(page.locator('#tb-historico tr')).toHaveCount(3);
    await expect(page.locator('#tb-historico tr', { hasText: 'Rolô Blackout' })).toContainText('(Persiana)');
    await expect(page.locator('#tb-historico tr', { hasText: 'TRILHO' })).toContainText('(Material)');
    await page.selectOption('#hist-filtro-tipo', 'persiana');
    await expect(page.locator('#tb-historico tr')).toHaveCount(2);
    await page.selectOption('#hist-filtro-tipo', 'Entrada');
    await expect(page.locator('#tb-historico tr')).toHaveCount(2);
});

test('sem persianas cadastradas a aba avisa e nada quebra; backup antigo sem sc_pers abre', async ({ page }) => {
    const erros = [];
    page.on('pageerror', e => erros.push('pageerror: ' + e.message));
    await abrir(page, { sc_pers: [] });
    await expect(page.locator('#tb-estoque-pers')).toContainText('Nenhuma persiana cadastrada');
    await page.fill('#est-pers-ref', 'ROL-01');
    await expect(page.locator('#est-pers-msg')).toContainText('não encontrada');
    expect(erros, erros.join('\n')).toEqual([]);
});
