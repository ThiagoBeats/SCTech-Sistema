// Entrega 5 (pacote dez): Vendedores/Arquitetos so cadastro + comissoes (sem pagamento), busca, filtros e relatorio.
// Relogio fixo: 25/11/2026.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 10, 25, 10, 0, 0);
const CLI = [{ id: 1, nome: 'Ana Paula Lima' }];
const VEND = [
    { id: 2, nome: 'Bruno', comissao_pct: 5, tipo: 'vendedor' },
    { id: 4, nome: 'José Alves', comissao_pct: 8, tipo: 'vendedor' },
    { id: 3, nome: 'Studio M', comissao_pct: 10, tipo: 'arquiteto' },
];
const CONTAS = [{ id: 1, nome: 'Banco A', tipo: 'banco', saldo_inicial: 1000, data_saldo_inicial: '2026-10-01', ativo: true }];
const dia = d => new Date(d + 'T12:00:00').getTime();
const ped = (id, extra) => ({ id, clienteId: 1, clienteNome: 'Ana Paula Lima', status: 'Medição', valor: 1000, ambientes: [],
    vendedor_id: 2, vendedor_nome: 'Bruno', comissao_pct: 5, comissao_valor: 50, data_aprovacao: '2026-11-05', ...extra });
const PEDIDOS = () => [
    ped(26801, {}),
    ped(26802, { status: 'Instalado', valor: 1600, comissao_valor: 80, data_aprovacao: '2026-10-10', comissao_status: 'pendente', data_instalado: dia('2026-10-20') }),
    ped(26803, { status: 'Orçamento', valor: 200, comissao_valor: 10, vendedor_id: 4, vendedor_nome: 'José Alves', data_aprovacao: undefined, data_criacao: dia('2026-11-20') }),
    ped(26804, { vendedor_id: 4, vendedor_nome: 'José Alves', comissao_valor: 40, valor: 500, data_aprovacao: '2026-11-07', arq_id: 3, arq_nome: 'Studio M', arq_comissao_pct: 10, arq_comissao_valor: 100 }),
];

async function abrir(page, extras, url) {
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_cli: CLI, sc_vend: VEND, sc_contas_fin: CONTAS, sc_ped: PEDIDOS(), ...(extras || {}) });
    await page.goto(BASE + (url || '/vendedores.html?aba=comissoes'));
}
const linhas = page => page.locator('#tb-comissoes tr[data-ped]');
const ids = page => linhas(page).evaluateAll(trs => trs.map(t => t.dataset.ped));

test('aba Comissoes sem nada de pagamento; colunas e cartoes novos; texto aponta o Financeiro', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#tab-vend-comissoes thead th')).toHaveText(['Data', 'Pedido', 'Cliente', 'Status do pedido', 'Valor do pedido', '%', 'Comissão']);
    await expect(page.locator('#tab-vend-comissoes').getByText(/Registrar pagamento|Pagar todos|Desfazer pagamento|Pendente|Paga\b/)).toHaveCount(0);
    await expect(page.locator('#tab-vend-comissoes input[type=checkbox]')).toHaveCount(0);
    await expect(page.locator('#com-nota-pagamento')).toContainText('Financeiro › Lançamentos (categoria Comissões)');
    // padrao: mes atual (26801, 26803, 26804); a de outubro fica de fora
    expect(await ids(page)).toEqual(['26803', '26804', '26801']);
    const bruno = page.locator('.com-cartao', { has: page.locator('h4', { hasText: 'Bruno' }) });
    await expect(bruno.locator('.com-qtd')).toHaveText('1');
    await expect(bruno.locator('.com-total')).toHaveText('R$ 50,00');
    // o cadastro tambem nao mostra status de pagamento
    await page.locator('.vend-tab-btn[data-tab="lista"]').click();
    await expect(page.locator('#tab-vend-lista')).not.toContainText(/pendente|Em dia/);
});

test('busca por nome, com e sem acento', async ({ page }) => {
    await abrir(page);
    await page.locator('#com-filtro-busca').fill('jose');
    expect(await ids(page)).toEqual(['26803', '26804']);
    await page.locator('#com-filtro-busca').fill('JOSÉ al');
    expect(await ids(page)).toEqual(['26803', '26804']);
    await page.locator('#com-filtro-busca').fill('xyz');
    await expect(linhas(page)).toHaveCount(0);
});

test('De/Ate filtram pela data do pedido (aprovacao, senao criacao)', async ({ page }) => {
    await abrir(page);
    await page.locator('#com-filtro-de').fill('2026-10-01');
    expect(await ids(page)).toEqual(['26803', '26804', '26801', '26802']);
    await page.locator('#com-filtro-de').fill('2026-11-06');
    await page.locator('#com-filtro-ate').fill('2026-11-20');
    expect(await ids(page)).toEqual(['26803', '26804']);   // 26803 pela criacao (20/11), 26804 pela aprovacao (07/11)
    await page.locator('#com-filtro-ate').fill('2026-11-19');
    expect(await ids(page)).toEqual(['26804']);
});

test('status do pedido: Medicao mostra so pedidos em Medicao; Orcamento tambem aparece', async ({ page }) => {
    await abrir(page);
    await page.locator('#com-filtro-de').fill('2026-10-01');
    await expect(page.locator('#com-filtro-status option')).toHaveText(['Todos', 'Orçamento', 'Medição', 'Aguardando Tecido', 'Na Costura', 'Pronto p/ Instalação', 'Aguardando Financeiro', 'Instalado']);
    await page.locator('#com-filtro-status').selectOption('Medição');
    expect(await ids(page)).toEqual(['26804', '26801']);
    await page.locator('#com-filtro-status').selectOption('Orçamento');
    expect(await ids(page)).toEqual(['26803']);
    await page.locator('#com-filtro-status').selectOption('Instalado');
    expect(await ids(page)).toEqual(['26802']);
});

test('relatorio: pessoa + periodo + status abre na janela do sistema, com linhas e totais', async ({ page }) => {
    await abrir(page);
    let popups = 0;
    page.on('popup', () => { popups++; });
    await page.evaluate(() => { window.__abertas = 0; const o = window.open; window.open = (...a) => { window.__abertas++; return o.apply(window, a); }; });
    await page.locator('#com-btn-relatorio').click();
    const m = page.locator('#com-rel-modal');
    await expect(m).toBeVisible();
    await m.locator('#com-rel-de').fill('2026-10-01');
    await m.locator('#com-rel-ate').fill('2026-11-30');
    await m.locator('#com-rel-st-todos').uncheck();
    await m.locator('.com-rel-st[value="Medição"]').check();
    await m.locator('#com-rel-ok').click();
    await expect(page.locator('#doc-modal-overlay')).toHaveClass(/active/);
    const paper = page.locator('#doc-modal-paper');
    await expect(paper).toContainText('Relatório de comissões — Todos');
    await expect(paper).toContainText('de 01/10/2026 até 30/11/2026');
    await expect(paper).toContainText('Status dos pedidos: Medição');
    await expect(paper.locator('tr.rel-linha')).toHaveCount(2);   // 26801 (Bruno) e 26804 (Jose)
    await expect(paper.locator('tr.rel-pessoa')).toHaveText([/Bruno/, /José Alves/]);
    await expect(paper.locator('.rel-subtotal')).toHaveText(['R$ 50,00', 'R$ 40,00']);
    await expect(paper.locator('#rel-total-geral')).toHaveText('R$ 90,00');
    await expect(paper).toContainText('Emitido em 25/11/2026');
    expect(popups).toBe(0);
    expect(await page.evaluate(() => window.__abertas)).toBe(0);
    // uma pessoa so
    await page.locator('#doc-modal-topbar .doc-modal-btn-close').click();
    await page.locator('#com-btn-relatorio').click();
    await m.locator('#com-rel-pessoa').selectOption('2');
    await m.locator('#com-rel-ok').click();
    await expect(paper).toContainText('Relatório de comissões — Bruno');
    await expect(paper.locator('tr.rel-linha')).toHaveCount(1);
});

test('Fluxo previsto e DRE competencia nao contam comissao pendente; pagamento antigo segue no realizado', async ({ page }) => {
    const mov = { id: 1, conta_id: 1, data: '2026-11-10', sentido: 'saida', valor: 30, origem: 'comissao', origem_id: 26802, papel: 'vendedor', categoria_id: 'cat_comissoes', descricao: 'Comissão Bruno — Pedido #26802' };
    await abrir(page, { sc_mov_fin: [mov] }, '/financeiro.html');
    const r = await page.evaluate(() => ({
        compOut: DreCore.calcular(_dreParams('2026-10-01', '2026-10-31', undefined, 'competencia')).porCategoria.cat_comissoes || 0,
        compNov: DreCore.calcular(_dreParams('2026-11-01', '2026-11-30', undefined, 'competencia')).porCategoria.cat_comissoes || 0,
        caixaNov: DreCore.calcular(_dreParams('2026-11-01', '2026-11-30', undefined, 'caixa')).porCategoria.cat_comissoes || 0,
        prev: _resPrevisto('2026-11').saidas,
    }));
    expect(r.compOut).toBe(0);
    expect(r.prev).toBe(0);
    expect(r.caixaNov).toBe(30);   // historico: o movimento antigo
    expect(r.compNov).toBe(30);
    await page.locator('.fin-tab-btn[data-tab="fluxo"]').click();
    await expect(page.locator('#fluxo-kpi-saidas .res-kpi-valor')).toHaveText('R$ 30,00');
    await expect(page.locator('#fluxo-linhas tr.fluxo-previsto', { hasText: 'Comissão' })).toHaveCount(0);   // nenhuma comissao pendente prevista
});

test('pagamento por Vendedores esta desligado', async ({ page }) => {
    await abrir(page);
    const r = await page.evaluate(() => ({ flag: COMISSAO_PAGAMENTO_NA_TELA, res: registrarPagamentoComissoes({ itens: [{ pedidoId: 26802, papel: 'vendedor' }], contaId: 1, data: '2026-11-10' }) }));
    expect(r.flag).toBe(false);
    expect(r.res.ok).toBe(false);
});
