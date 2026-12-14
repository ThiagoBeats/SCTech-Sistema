// Pedido de fornecedor gerado a partir do pedido do cliente (pedido_venda_id):
// quando o pedido do cliente entra em Na Costura, Pronto p/ Instalacao,
// Aguardando Financeiro ou Instalado, a compra vira Recebido sozinha. So o
// status: nao abre a conta a pagar nem a entrada no estoque. Compras manuais
// (sem vinculo) continuam manuais.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';

const FORN = [{ id: 7, nome: 'RC Tecidos' }];
const item = { tipo: 'material', item_id: 11, item_nome: 'TRILHO', unidade: 'm', quantidade: 3, preco_unit: 30, subtotal: 90 };
const pc = (id, status, extra) => ({ id, fornecedor_id: 7, fornecedor_nome: 'RC Tecidos', status, data_criacao: Date.UTC(2026, 11, 1), itens: [item], ...(extra || {}) });
const ped = (id, status, extra) => ({ id, clienteId: 1, clienteNome: 'Pedro Alves', status, valor: 1000, ambientes: [], itens: [], timeline: [], ...(extra || {}) });

async function abrir(page, pedidos, compras) {
    await entrar(page, BASE, {
        sc_forn: FORN, sc_cli: [{ id: 1, nome: 'Pedro Alves' }],
        sc_mat: [{ id: 11, referencia: 'M-01', nome: 'TRILHO', unidade: 'm', preco: 50, preco_custo: 30, estoque_atual: 0 }],
        sc_ped: pedidos, sc_pc: compras, sc_est: [], sc_cr: [], sc_cp: [],
    });
    await page.goto(BASE + '/pcp.html');
    await page.waitForFunction(() => typeof db !== 'undefined' && Array.isArray(db.pedidos_compra));
}
const lerPC = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_pc')));
const porId = (lista, id) => lista.find(p => p.id === id);

test('Kanban: Aguardando Tecido -> Na Costura marca Recebido so a compra vinculada', async ({ page }) => {
    await abrir(page, [ped(26001, 'Aguardando Tecido')], [
        pc(1, 'Enviado', { pedido_venda_id: 26001, pedido_venda_cliente: 'Pedro Alves' }),
        pc(2, 'Enviado'),                                   // manual, mesmo fornecedor
        pc(3, 'Enviado', { pedido_venda_id: 26999 }),       // de outro pedido
    ]);
    // moverStatus espera o modal de confirmacao: dispara sem await.
    await page.evaluate(() => { moverStatus(26001, 1); });
    await expect(page.locator('#sc-modal-overlay')).toBeVisible();
    await page.click('#sc-modal-btns button:has-text("Confirmar")');
    await page.waitForLoadState('load');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sc_ped'))[0].status === 'Na Costura');

    const pcs = await lerPC(page);
    expect(porId(pcs, 1).status).toBe('Recebido');
    expect(porId(pcs, 1).recebido_auto.pedido_venda_id).toBe(26001);
    expect(porId(pcs, 1).conta_pagar_gerada, 'conta a pagar nao e gerada').toBeFalsy();
    expect(porId(pcs, 1).entrada_estoque_data, 'entrada no estoque nao e lancada').toBeFalsy();
    expect(porId(pcs, 2).status, 'compra manual continua manual').toBe('Enviado');
    expect(porId(pcs, 3).status, 'compra de outro pedido nao muda').toBe('Enviado');
    await expect(page.locator('#pcent-modal')).toHaveCount(0);

    // Na lista de pedidos de compra: Recebido, "sem conta a pagar" e o botao Gerar conta.
    await page.goto(BASE + '/fornecedores.html?tab=pedidos');
    const linha = page.locator('#tb-pedidos-compra tr[data-pc-id="1"]');
    await expect(linha.locator('.status-tag')).toHaveText('Recebido');
    await expect(linha).toContainText('sem conta a pagar');
    await expect(linha.locator('button:has-text("Gerar conta")')).toBeVisible();
    await expect(page.locator('#tb-pedidos-compra tr[data-pc-id="2"] .status-tag')).toHaveText('Enviado');
});

test('avanco para etapa anterior a costura nao mexe na compra', async ({ page }) => {
    await abrir(page, [ped(26002, 'Orçamento')], [pc(1, 'Enviado', { pedido_venda_id: 26002 })]);
    const r = await page.evaluate(() => {
        const p = db.pedidos[0];
        p.status = 'Medição';
        return receberComprasDoPedido(p);
    });
    expect(r).toBe('');
    expect(await page.evaluate(() => db.pedidos_compra[0].status)).toBe('Enviado');
});

test('confirmar a entrega (-> Aguardando Financeiro) marca a compra vinculada', async ({ page }) => {
    await abrir(page, [ped(26003, 'Pronto p/ Instalação')], [
        pc(1, 'Enviado', { pedido_venda_id: 26003 }),
        pc(2, 'Rascunho', { pedido_venda_id: 26003 }),
        pc(4, 'Recebido', { pedido_venda_id: 26003, conta_pagar_gerada: true }),
    ]);
    const r = await page.evaluate(() => {
        const p = db.pedidos[0];
        const aviso = aplicarConfirmacaoEntrega(p, 'pago');
        return { aviso, esperado: `Pedidos de fornecedor #${formatPedidoId(1)}, #${formatPedidoId(2)} marcados como Recebido`,
                 st: db.pedidos_compra.map(c => [c.id, c.status, !!c.recebido_auto]) };
    });
    expect(r.aviso).toBe(r.esperado);
    expect(r.st).toEqual([[1, 'Recebido', true], [2, 'Recebido', true], [4, 'Recebido', false]]);
});

test('confirmar o pagamento (-> Instalado) marca a compra vinculada', async ({ page }) => {
    await abrir(page, [ped(26004, 'Aguardando Financeiro')], [pc(1, 'Rascunho', { pedido_venda_id: 26004 })]);
    // As parcelas que o sistema cria ao abrir ficam pagas: so o aviso simples.
    await page.evaluate(() => {
        db.contas_receber.filter(c => c.pedido_id == 26004).forEach(c => { c.status = 'Pago'; });
        confirmarPagamentoPedido(26004);
    });
    await page.click('#sc-modal-btns button:has-text("Marcar como instalado")');
    await page.waitForFunction(() => db.pedidos[0].status === 'Instalado');
    const c = await page.evaluate(() => db.pedidos_compra[0]);
    expect(c.status).toBe('Recebido');
    expect(c.data_envio ?? null, 'nunca foi enviada: data de envio continua vazia').toBeNull();
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('sc_pc')))[0].status, 'gravado').toBe('Recebido');
    await expect(page.locator('.sc-toast', { hasText: 'Pedido de fornecedor' })).toBeVisible();
});

test('campo Status do Pedido: salvar o orcamento em Na Costura marca a compra vinculada', async ({ page }) => {
    await entrar(page, BASE, {
        sc_forn: FORN, sc_cli: [{ id: 9, nome: 'Cli Teste' }], sc_vend: [{ id: 1, nome: 'Ana', comissao_pct: 5 }],
        sc_mat: [{ id: 1, referencia: 'X', nome: 'X', unidade: 'un', preco: 1000, estoque_atual: 0, estoque_infinito: true }],
        sc_ped: [ped(26005, 'Orçamento', { clienteId: 9, clienteNome: 'Cli Teste', vendedor_id: 1, vendedor_nome: 'Ana', data_entrega: '2099-12-01', ambientes: [{ id: 1, amb: 'Sala', calculado: true, tecidos: [] }] })],
        sc_pc: [pc(1, 'Enviado', { pedido_venda_id: 26005 }), pc(2, 'Enviado')], sc_est: [], sc_cr: [], sc_cp: [],
    });
    await page.evaluate(() => localStorage.setItem('sc_editando_id', '26005'));
    await page.goto(BASE + '/pedido.html');
    await page.waitForFunction(() => typeof pedidoDraft !== 'undefined' && document.getElementById('ped-status'));
    await page.selectOption('#ped-vendedor', '1');
    await page.selectOption('#ped-status', 'Na Costura');
    await page.evaluate(() => {
        pedidoDraft.ambientes.forEach(a => { a.calculado = true; });
        pedidoDraft.itens = [{ materialId: 1, nome: 'X', unidade: 'un', quantidade: 1, preco_unit: 1000, subtotal: 1000 }];
        document.getElementById('ped-desconto').value = 0;
        salvarPedido();
    });
    await page.waitForURL(/index\.html/);
    const pcs = await lerPC(page);
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('sc_ped')))[0].status).toBe('Na Costura');
    expect(porId(pcs, 1).status).toBe('Recebido');
    expect(porId(pcs, 1).recebido_auto.pedido_venda_id).toBe(26005);
    expect(porId(pcs, 2).status, 'compra manual continua manual').toBe('Enviado');
});
