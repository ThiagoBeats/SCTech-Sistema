// Persianas - ajustes que sobraram: Estoque Futuro (m2 comprometidos, saldo atual e futuro, infinito),
// dashboards (PCP "Persianas mais usadas"; Estoque com filtro Persianas) e codigo unico (tecido e
// material nao aceitam o codigo de uma persiana).
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const fixarRelogio = page => page.clock.setFixedTime(new Date(2026, 11, 12, 9, 0, 0));
const ler = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || '[]'), k);
const aviso = async page => (await page.locator('.sc-modal-msg').innerText()).replace(/\s+/g, ' ');

const TEC = { id: 1, referencia: 'TEC-01', nome: 'TRICO HERA', preco: 100, preco_custo: 60, largura_rolo: 1.4, min_estoque: 0 };
const EST = [{ id: 1, tecido_id: 1, lote: 'L-01', metragem_inicial: 30, metragem_atual: 25, data_entrada: '2026-10-05' }];
const MAT = { id: 11, referencia: 'MAT-01', nome: 'TRILHO SUICO', unidade: 'm', preco: 48, preco_custo: 30, min_estoque: 0, estoque_atual: 5 };
const PERS = { id: 51, referencia: 'ROL-01', modelo: 'Rolô', nome: 'Rolô Blackout', cor: 'Branco', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1, fornecedor_id: 7, fornecedor_nome: 'Persianas Sul', estoque_atual: 3, min_estoque: 5, estoque_infinito: false };
const PERS_OK = { ...PERS, id: 52, referencia: 'ROM-10', modelo: 'Romana', nome: 'Romana Linho', estoque_atual: 20, min_estoque: 5 };
const INF = { ...PERS, id: 53, referencia: 'INF-01', modelo: 'Vertical', nome: 'Vertical Infinita', estoque_atual: 0, min_estoque: 0, estoque_infinito: true };
const FORN = [{ id: 7, nome: 'Persianas Sul' }];

const ambPers = (id, amb, persianaId, nome, area_real, quantidade) => ({ id, amb, produto_tipo: 'persiana', calculado: true, tecidos: [], total_material: 100,
    persiana: { persianaId, referencia: 'X', nome, largura: 1, altura: 1, quantidade, area_real, area_faturavel: area_real, total: 100 } });
const ped = (id, status, ambientes, extra) => ({ id, clienteId: 1, clienteNome: 'Pedro Alves', status, valor: 1000, itens: [], ambientes, ...(extra || {}) });

async function abrir(page, pagina, extras) {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({ sc_forn: FORN, sc_cat: [TEC], sc_est: EST, sc_mat: [MAT], sc_kits: [], sc_pers: [PERS, PERS_OK, INF], sc_ped: [], sc_mov: [] }, extras || {}));
    await page.goto(BASE + '/' + pagina);
}

// --- Estoque Futuro ----------------------------------------------------------

const PEDIDOS_FUT = [
    ped(26001, 'Na Costura', [ambPers(1, 'Sala', 51, 'Rolô Blackout', 1.2, 2), ambPers(2, 'Quarto', 51, 'Rolô Blackout', 0.9, 1), ambPers(3, 'Varanda', 53, 'Vertical Infinita', 2, 1)]),
    ped(26002, 'Medição', [ambPers(4, 'Escritorio', 52, 'Romana Linho', 1.5, 2)]),
    ped(26003, 'Orçamento', [ambPers(5, 'Fora', 51, 'Rolô Blackout', 9, 1)]),                                   // ainda nao esta em producao
    ped(26004, 'Na Costura', [ambPers(6, 'Ja baixou', 51, 'Rolô Blackout', 9, 1)], { baixa_pers_realizada: true }), // ja saiu do estoque
];

test('estoque futuro: persianas comprometidas, saldo atual e saldo futuro (infinito mostra ∞)', async ({ page }) => {
    await abrir(page, 'estoque.html', { sc_ped: PEDIDOS_FUT });
    await page.evaluate(() => mostrarTabEstoque('futuro'));
    const card = page.locator('#futuro-persianas');
    await expect(card).toContainText('2 pedido(s) em produção com persiana a baixar');
    const linhas = card.locator('tbody tr');
    await expect(linhas).toHaveCount(3);
    const rolo = linhas.filter({ hasText: 'Rolô Blackout' }).locator('td');
    await expect(rolo.nth(1)).toHaveText('1');
    await expect(rolo.nth(2)).toHaveText('3.30 m²');            // 1,2 x 2 + 0,9 x 1
    await expect(rolo.nth(3)).toHaveText('3.00 m²');
    await expect(rolo.nth(4)).toHaveText('-0.30 m²');           // saldo futuro negativo: reposicao
    const romana = linhas.filter({ hasText: 'Romana Linho' }).locator('td');
    await expect(romana.nth(2)).toHaveText('3.00 m²');
    await expect(romana.nth(4)).toHaveText('+17.00 m²');
    const inf = linhas.filter({ hasText: 'Vertical Infinita' }).locator('td');
    await expect(inf.nth(3)).toHaveText('∞');
    await expect(inf.nth(4)).toHaveText('sem controle');
    // o card dos tecidos continua o de sempre, primeiro na tela
    await expect(page.locator('#tab-futuro .card').first()).toContainText('Consumo Previsto — Pedidos em Produção');
    await expect(page.locator('#tab-futuro .card').first()).toContainText('Nenhum tecido consumido');
});

test('estoque futuro: depois da baixa a persiana sai da lista (e a secao some)', async ({ page }) => {
    await abrir(page, 'estoque.html', { sc_ped: [PEDIDOS_FUT[1]] });
    await page.evaluate(() => mostrarTabEstoque('futuro'));
    await expect(page.locator('#futuro-persianas')).toContainText('Romana Linho');
    await page.evaluate(() => { realizarBaixaPersianas(db.pedidos[0]); renderEstoqueFuturo(); });
    await expect(page.locator('#futuro-persianas')).toHaveCount(0);
    expect((await page.evaluate(() => db.pedidos[0].baixa_pers_realizada))).toBe(true);
    expect((await page.evaluate(() => db.persianas.find(p => p.id === 52).estoque_atual))).toBe(17);
});

test('estoque futuro: sem persiana nos pedidos a tela e a de sempre (so o card de tecidos)', async ({ page }) => {
    await abrir(page, 'estoque.html', { sc_ped: [ped(26001, 'Na Costura', [{ id: 1, amb: 'Sala', tecidos: [{ tecidoId: 1, tecidoNome: 'TRICO HERA', consumo_linear: 6 }] }])] });
    await page.evaluate(() => mostrarTabEstoque('futuro'));
    await expect(page.locator('#tab-futuro .card')).toHaveCount(1);
    await expect(page.locator('#tab-futuro tbody tr td').first()).toContainText('TRICO HERA');
    await expect(page.locator('#futuro-persianas')).toHaveCount(0);
});

// --- Dashboards --------------------------------------------------------------

test('dashboard PCP: "Persianas mais usadas" conta por produto e so aparece com persianas', async ({ page }) => {
    await abrir(page, 'dashboards.html?dash=producao', { sc_ped: [
        ped(26001, 'Na Costura', [ambPers(1, 'A', 51, 'Rolô Blackout', 1, 1), ambPers(2, 'B', 51, 'Rolô Blackout', 1, 1), ambPers(3, 'C', 52, 'Romana Linho', 1, 1)]),
        ped(26002, 'Medição', [ambPers(4, 'D', 51, 'Rolô Blackout', 1, 1)]),
    ] });
    await expect(page.locator('#dc-pcp-pers')).toBeVisible();
    await expect(page.locator('.dchart-card h3', { hasText: 'Persianas mais usadas' })).toBeVisible();
    const dados = await page.evaluate(() => { const c = Chart.getChart('dc-pcp-pers'); return { l: c.data.labels, v: c.data.datasets[0].data }; });
    expect(dados).toEqual({ l: ['Rolô Blackout', 'Romana Linho'], v: [3, 1] });
});

test('dashboard PCP: sem persiana nos pedidos nao ha o grafico (tecidos como antes)', async ({ page }) => {
    await abrir(page, 'dashboards.html?dash=producao', { sc_ped: [ped(26001, 'Na Costura', [{ id: 1, amb: 'Sala', tecidos: [{ tecidoId: 1, tecidoNome: 'TRICO HERA', consumo_linear: 6 }] }])] });
    await expect(page.locator('#dc-pcp-tec')).toBeVisible();
    await expect(page.locator('#dc-pcp-pers')).toHaveCount(0);
    const dados = await page.evaluate(() => { const c = Chart.getChart('dc-pcp-tec'); return { l: c.data.labels, v: c.data.datasets[0].data }; });
    expect(dados).toEqual({ l: ['TRICO HERA'], v: [1] });
});

const kpi = (page, nome) => page.locator('.dkpi').filter({ hasText: nome }).locator('.dkpi-value');

test('dashboard Estoque: filtro Persianas, contagens e itens criticos em m²', async ({ page }) => {
    await abrir(page, 'dashboards.html?dash=estoque');
    await expect(page.locator('#df-est-tipo option')).toHaveText(['Todos', 'Tecidos', 'Materiais', 'Persianas']);
    // Todos: 1 rolo + 1 material + 3 persianas; 1 critico (Rolô Blackout 3 de 5 m²)
    await expect(kpi(page, 'Total em Estoque')).toHaveText('5');
    await expect(kpi(page, 'Itens Críticos')).toHaveText('1');
    const recompra = page.locator('.dchart-card', { hasText: 'Itens para Recompra' });
    await expect(recompra).toContainText('Rolô Blackout');
    await expect(recompra).toContainText('Persiana');
    await expect(recompra).toContainText('3.00 m²');
    await expect(recompra).toContainText('2.00 m²');   // deficit
    await expect(recompra).toContainText('Persianas Sul');
    // so Persianas
    await page.selectOption('#df-est-tipo', 'persiana');
    await expect(kpi(page, 'Total em Estoque')).toHaveText('3');
    await expect(kpi(page, 'Itens Críticos')).toHaveText('1');
    await expect(recompra).toContainText('Rolô Blackout');
    // Tecidos e Materiais nao enxergam persiana
    await page.selectOption('#df-est-tipo', 'tecido');
    await expect(kpi(page, 'Total em Estoque')).toHaveText('1');
    await expect(kpi(page, 'Itens Críticos')).toHaveText('0');
    await expect(recompra).not.toContainText('Rolô Blackout');
    await page.selectOption('#df-est-tipo', 'material');
    await expect(kpi(page, 'Total em Estoque')).toHaveText('1');
    await expect(recompra).not.toContainText('Rolô Blackout');
});

test('dashboard Estoque: persiana infinita nunca e critica; filtro de fornecedor vale para persianas', async ({ page }) => {
    const infMin = { ...INF, min_estoque: 5 };   // minimo configurado, mas infinito
    await abrir(page, 'dashboards.html?dash=estoque', { sc_pers: [PERS_OK, infMin] });
    await expect(kpi(page, 'Itens Críticos')).toHaveText('0');
    await expect(page.locator('.dchart-card', { hasText: 'Itens para Recompra' })).toContainText('Nenhum item abaixo do mínimo');
    await page.selectOption('#df-est-forn', '7');
    await expect(kpi(page, 'Total em Estoque')).toHaveText('3');   // 1 rolo + 1 material + 2 persianas (todas do fornecedor 7)
});

// --- Codigo unico ------------------------------------------------------------

test('tecido novo recusa o codigo de uma persiana', async ({ page }) => {
    await abrir(page, 'catalogo.html');
    await page.fill('#cat-nome', 'TECIDO NOVO');
    await page.fill('#cat-ref', 'rol-01');
    await page.click('button[onclick="salvarCatalogo()"]');
    expect(await aviso(page)).toBe('Este código já é usado pela persiana Rolô Blackout.');
    await page.click('#sc-modal-ok');
    expect((await ler(page, 'sc_cat')).map(c => c.nome)).toEqual(['TRICO HERA']);
});

test('tecido editado recusa o codigo de uma persiana, e o proprio codigo continua valendo', async ({ page }) => {
    await abrir(page, 'catalogo.html');
    await page.evaluate(() => editarCatalogo(1));
    await page.fill('#cat-ref', 'ROM-10');
    await page.click('button[onclick="salvarCatalogo()"]');
    expect(await aviso(page)).toBe('Este código já é usado pela persiana Romana Linho.');
    await page.click('#sc-modal-ok');
    expect((await ler(page, 'sc_cat'))[0].referencia).toBe('TEC-01');
    // salvar com o proprio codigo segue funcionando
    await page.fill('#cat-ref', 'TEC-01');
    await Promise.all([page.waitForNavigation(), page.click('button[onclick="salvarCatalogo()"]')]);
    expect((await ler(page, 'sc_cat'))[0].referencia).toBe('TEC-01');
});

test('material novo e editado recusam o codigo de uma persiana', async ({ page }) => {
    await abrir(page, 'catalogo.html');
    await page.click('button[data-tab="cat-materiais"]');
    await page.fill('#mat-nome', 'MATERIAL NOVO');
    await page.fill('#mat-ref', 'inf-01');
    await page.click('button[onclick="salvarMaterial()"]');
    expect(await aviso(page)).toBe('Este código já é usado pela persiana Vertical Infinita.');
    await page.click('#sc-modal-ok');
    expect((await ler(page, 'sc_mat')).map(m => m.nome)).toEqual(['TRILHO SUICO']);
    await page.evaluate(() => editarMaterial(11));
    await page.fill('#mat-ref', 'ROL-01');
    await page.click('button[onclick="salvarMaterial()"]');
    expect(await aviso(page)).toBe('Este código já é usado pela persiana Rolô Blackout.');
    await page.click('#sc-modal-ok');
    expect((await ler(page, 'sc_mat'))[0].referencia).toBe('MAT-01');
});

test('o aviso de codigo repetido entre tecidos continua o de antes', async ({ page }) => {
    await abrir(page, 'catalogo.html');
    await page.fill('#cat-ref', 'TEC-01');
    await page.fill('#cat-nome', 'OUTRO TECIDO');
    await page.click('button[onclick="salvarCatalogo()"]');
    expect(await aviso(page)).toBe('Código "TEC-01" já usado por "TRICO HERA".');
});
