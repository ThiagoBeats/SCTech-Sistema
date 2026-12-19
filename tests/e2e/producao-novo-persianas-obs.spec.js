// Producao "novo" (selo no menu e no card) + detalhes de persiana: observacoes do pedido de compra
// importado, linha de observacao da proposta e modelo antes do nome na Consulta de estoque.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const ler = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || '[]'), k);

const ped = (id, nome, status, extra) => ({ id, clienteId: 1, clienteNome: nome, status, valor: 1000, amb: 'Sala', ...(extra || {}) });
const selo = page => page.locator('#nav-selo-producao');

test('card novo: numero no menu, selo no card (kanban e lista) e some ao abrir o card', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await entrar(page, BASE, { sc_ped: [ped(26401, 'Antigo Ana', 'Medição', { data_producao: 1000 })], sc_cli: [{ id: 1, nome: 'Ana' }] });
    await page.goto(BASE + '/pcp.html?view=kanban');
    // primeira vez: linha de base; o que ja estava na producao nao e novo
    await expect(page.locator('.kanban-card', { hasText: 'Antigo Ana' })).toBeVisible();
    await expect(selo(page)).toBeHidden();
    await expect(page.locator('.selo-novo-card')).toHaveCount(0);

    // dois pedidos chegam depois (um aprovado, outro ja adiante na producao)
    await page.evaluate(() => {
        const p = JSON.parse(localStorage.getItem('sc_ped'));
        const t = Date.now() + 5000;
        p.push({ id: 26402, clienteId: 1, clienteNome: 'Novo Bia', status: 'Medição', valor: 1, amb: 'Sala', data_producao: t });
        p.push({ id: 26403, clienteId: 1, clienteNome: 'Novo Caio', status: 'Na Costura', valor: 1, amb: 'Sala', data_producao: t });
        localStorage.setItem('sc_ped', JSON.stringify(p));
    });
    await page.reload();
    await expect(selo(page)).toBeVisible();
    await expect(selo(page)).toHaveText('2');
    await expect(page.locator('.kanban-card', { hasText: 'Novo Bia' }).locator('.selo-novo-card')).toHaveText('novo');
    await expect(page.locator('.kanban-card', { hasText: 'Antigo Ana' }).locator('.selo-novo-card')).toHaveCount(0);

    // lista mostra o mesmo selo
    await page.click('#pcp-modo-lista');
    await expect(page.locator('.pcp-linha', { hasText: 'Novo Caio' }).locator('.selo-novo-card')).toHaveText('novo');
    await page.click('#pcp-modo-kanban');

    // so abrir o card tira o selo (e continua fora depois de recarregar)
    await page.locator('.kanban-card', { hasText: 'Novo Bia' }).locator('.kanban-card-id').click();
    await page.waitForURL(/pedido\.html/);
    await page.goto(BASE + '/pcp.html?view=kanban');
    await expect(page.locator('.kanban-card', { hasText: 'Novo Bia' })).toBeVisible();
    await expect(page.locator('.kanban-card', { hasText: 'Novo Bia' }).locator('.selo-novo-card')).toHaveCount(0);
    await expect(page.locator('.kanban-card', { hasText: 'Novo Caio' }).locator('.selo-novo-card')).toHaveCount(1);
    await expect(selo(page)).toHaveText('1');
});

test('mudar de etapa nao tira o selo; o numero aparece nas outras telas', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await entrar(page, BASE, { sc_ped: [], sc_cli: [{ id: 1, nome: 'Ana' }] });
    await page.goto(BASE + '/pcp.html?view=kanban');
    await page.evaluate(() => localStorage.setItem('sc_ped', JSON.stringify([
        { id: 26410, clienteId: 1, clienteNome: 'Novo Duda', status: 'Medição', valor: 1, amb: 'Sala', data_producao: Date.now() + 5000 }])));
    await page.goto(BASE + '/estoque.html');
    await expect(selo(page)).toHaveText('1');
    await page.goto(BASE + '/pcp.html?view=kanban');
    await page.locator('.kanban-card', { hasText: 'Novo Duda' }).locator('.kanban-seta-avancar').click();
    await expect(page.locator('.kanban-col[data-status="Aguardando Tecido"]')).toContainText('Novo Duda');
    await expect(page.locator('.kanban-card', { hasText: 'Novo Duda' }).locator('.selo-novo-card')).toHaveCount(1);
    await expect(selo(page)).toHaveText('1');
});

async function abrirComNovo(page, papel) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await entrar(page, BASE, { sc_ped: [], sc_cli: [{ id: 1, nome: 'Ana' }] });
    if (papel) await page.evaluate(pp => {
        const u = JSON.parse(localStorage.getItem('sc_usr')); u[0].papel_id = pp; localStorage.setItem('sc_usr', JSON.stringify(u));
    }, papel);
    await page.goto(BASE + '/pcp.html?view=kanban');
    await page.evaluate(() => localStorage.setItem('sc_ped', JSON.stringify([
        { id: 26420, clienteId: 1, clienteNome: 'Novo Eva', status: 'Medição', valor: 1, amb: 'Sala', data_producao: Date.now() + 5000 }])));
    await page.reload();
    await expect(selo(page)).toHaveText('1');
}

test('usuario sem permissao de editar pedido: clicar no card ainda tira o selo e o numero', async ({ page }) => {
    await abrirComNovo(page, 2);   // Financeiro: pedidos so visualizar, producao completo
    await page.locator('.kanban-card', { hasText: 'Novo Eva' }).locator('.kanban-card-id').click();
    await expect(selo(page)).toBeHidden();
    await expect(page.locator('.kanban-card', { hasText: 'Novo Eva' }).locator('.selo-novo-card')).toHaveCount(0);
    await page.reload();
    await expect(selo(page)).toBeHidden();
});

test('acao do menu do card (timeline) tira o selo', async ({ page }) => {
    await abrirComNovo(page);
    await page.locator('.kanban-card', { hasText: 'Novo Eva' }).locator('.btn-kebab').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Ver timeline' }).click();
    await expect(selo(page)).toBeHidden();
    await expect(page.locator('.selo-novo-card')).toHaveCount(0);
});

test('mover de etapa pelo menu nao tira o selo', async ({ page }) => {
    await abrirComNovo(page);
    await page.locator('.kanban-card', { hasText: 'Novo Eva' }).locator('.btn-kebab').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Avançar etapa' }).click();
    await expect(page.locator('.kanban-col[data-status="Aguardando Tecido"]')).toContainText('Novo Eva');
    await expect(selo(page)).toHaveText('1');
    await expect(page.locator('.selo-novo-card')).toHaveCount(1);
});

const FORN = [{ id: 7, nome: 'Persianas Sul' }];
const PERS = { id: 51, referencia: 'ROL-01', modelo: 'Rolô', nome: 'Blackout', cor: 'Branco', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1, fornecedor_id: 7, fornecedor_nome: 'Persianas Sul', estoque_atual: 12.5, min_estoque: 5 };
const AMB_PERS = (id, amb, extra, pers) => ({ id, amb, produto_tipo: 'persiana', calculado: true, tecidos: [], total_material: 100, abertura: 'C',
    acionamento: 'com', altura_acionamento: 1.2, ...(extra || {}),
    persiana: { persianaId: 51, referencia: 'ROL-01', modelo: 'Rolô', nome: 'Blackout', cor: 'Branco', abertura: 'C', largura: 1.5, altura: 2, quantidade: 2,
        area_real: 3, area_faturavel: 3, total: 180, com_bando: true, com_guia: false, observacoes: '', adicionais: [{ chave: 'bando', texto: 'Bandô', forma: 'fixo', valor: 10 }], ...(pers || {}) } });
const PEDIDO = {
    id: 26001, clienteId: 1, clienteNome: 'Pedro Alves', status: 'Medição', valor: 2000, vendedor_nome: 'Ana', data_entrega: '2026-12-20',
    ambientes: [AMB_PERS(2, 'Escritório', {}, { observacoes: 'Fixar no teto' }), AMB_PERS(3, 'Quarto', { acionamento: 'sem', altura_acionamento: null }, { com_guia: true, com_bando: false, adicionais: [] })]
};

test('importar pedido de compra de persiana: observacoes trazem os detalhes escolhidos', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, BASE, { sc_forn: FORN, sc_pers: [PERS], sc_ped: [PEDIDO], sc_pc: [], sc_cat: [], sc_mat: [], sc_est: [], sc_mov: [], sc_carrinhos: [] });
    await page.goto(BASE + '/fornecedores.html?tab=pedidos');
    await page.click('#pc-btn-importar');
    await page.click('#pc-import-pedidos-tb tr[data-ped="26001"]');
    await page.click('#pc-import-gerar');
    await page.waitForURL(/tab=novo/);
    const obs = await page.inputValue('#pc-obs');
    const linhas = obs.split('\n');
    expect(linhas[0]).toBe('Compra para o pedido #26001 — Pedro Alves');
    expect(linhas[1]).toBe('Escritório — Persiana Rolô Blackout (Branco): 1,50 × 2,00 m · 2 un');
    expect(linhas[2]).toMatch(/^ {2}Com bandô · Sem guia niveladora · Comando 1,20 m · Abertura C/);
    expect(linhas[3]).toBe('  Obs.: Fixar no teto');
    expect(linhas[4]).toBe('Quarto — Persiana Rolô Blackout (Branco): 1,50 × 2,00 m · 2 un');
    expect(linhas[5]).toMatch(/^ {2}Sem bandô · Com guia niveladora · Abertura C/);
    expect(linhas[5]).not.toContain('Comando');
    expect(linhas).toHaveLength(6);
});

test('proposta: cada persiana tem a linha de observacao e a primeira linha nao repete bando/guia', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, BASE, { sc_pers: [PERS], sc_ped: [PEDIDO], sc_cli: [{ id: 1, nome: 'Pedro Alves' }] });
    await page.evaluate(() => localStorage.setItem('sc_proposta_id', '26001'));
    await page.goto(BASE + '/proposta.html');
    const doc = page.locator('#proposta-container, body');
    await expect(doc.first()).toContainText('Comando: 1,20 m · Sem guia niveladora · Com bandô');
    await expect(doc.first()).toContainText('Com guia niveladora · Sem bandô');
    const linha1 = await page.locator('td strong', { hasText: 'Persiana' }).first().locator('xpath=..').innerText();
    expect(linha1.split('\n')[0]).not.toContain('Bandô');
});

test('consulta de estoque: persiana aparece como MODELO — Nome (lista e sugestoes); sem modelo so o nome', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const SEM = { ...PERS, id: 52, referencia: 'ROL-02', modelo: '', nome: 'Sem Modelo' };
    await entrar(page, BASE, { sc_pers: [PERS, SEM], sc_cat: [], sc_mat: [], sc_est: [], sc_mov: [] });
    await page.goto(BASE + '/estoque.html');
    await page.click('text=🔍 Consulta de Estoque');
    await expect(page.locator('.consulta-linha', { hasText: 'ROL-01' }).locator('.consulta-nome')).toContainText('Rolô — Blackout');
    await expect(page.locator('.consulta-linha', { hasText: 'ROL-02' }).locator('.consulta-nome')).toHaveText(/PERSSem Modelo/);
    await page.fill('#consulta-busca', 'black');
    await expect(page.locator('#consulta-sug-nome .consulta-sug-nome')).toHaveText('Rolô — Blackout');
    // o cadastro nao muda
    expect((await ler(page, 'sc_pers'))[0].nome).toBe('Blackout');
});
