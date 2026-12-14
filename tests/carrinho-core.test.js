'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/carrinho-core.js');

const item = (q, p, extra) => Object.assign({ tipo: 'material', item_id: 5, item_nome: 'Trilho', referencia: 'T1', unidade: 'm', quantidade: q, preco_unit: p, observacao: '' }, extra || {});

test('adicionar cria carrinho e soma o mesmo item', () => {
    let c = C.adicionarAoCarrinho([], { fornecedor_id: 1, item: item(2, 10) });
    c = C.adicionarAoCarrinho(c, { fornecedor_id: 1, item: item(1.5, 12) });
    assert.strictEqual(c.length, 1);
    assert.strictEqual(c[0].itens.length, 1);
    const l = c[0].itens[0];
    assert.strictEqual(l.quantidade, 3.5);
    assert.strictEqual(l.preco_unit, 12);
    assert.strictEqual(l.subtotal, 42);
    assert.strictEqual(c[0].novo, true);
    assert.ok(c[0].atualizado_em > 0);
});

test('adicionar nao muta a entrada', () => {
    const base = C.adicionarAoCarrinho([], { fornecedor_id: 1, item: item(1, 10) });
    const copia = JSON.stringify(base);
    C.adicionarAoCarrinho(base, { fornecedor_id: 1, item: item(1, 10) });
    assert.strictEqual(JSON.stringify(base), copia);
});

test('itens de fornecedores diferentes vao para carrinhos diferentes', () => {
    let c = C.adicionarAoCarrinho([], { fornecedor_id: 1, item: item(1, 10) });
    c = C.adicionarAoCarrinho(c, { fornecedor_id: 2, item: item(1, 10) });
    assert.strictEqual(c.length, 2);
    assert.strictEqual(c[0].itens.length, 1);
    assert.strictEqual(c[1].itens.length, 1);
});

test('alterarQuantidade 0 remove e removerItem', () => {
    let c = C.adicionarAoCarrinho([], { fornecedor_id: 1, item: item(2, 10) });
    c = C.adicionarAoCarrinho(c, { fornecedor_id: 1, item: item(1, 8.1, { item_id: 6 }) });
    const alt = C.alterarQuantidade(c[0], 'material', 5, 4);
    assert.strictEqual(alt.itens[0].quantidade, 4);
    assert.strictEqual(alt.itens[0].subtotal, 40);
    const zero = C.alterarQuantidade(c[0], 'material', 5, 0);
    assert.strictEqual(zero.itens.length, 1);
    assert.strictEqual(zero.itens[0].item_id, 6);
    const rem = C.removerItem(c[0], 'material', 6);
    assert.strictEqual(rem.itens.length, 1);
    assert.strictEqual(rem.itens[0].item_id, 5);
    assert.strictEqual(c[0].itens.length, 2);
});

test('totalCarrinho e contarItens', () => {
    const car = { fornecedor_id: 1, itens: [{ subtotal: 42 }, { subtotal: 8.1 }] };
    assert.strictEqual(C.totalCarrinho(car), 50.1);
    assert.strictEqual(C.contarItens(car), 2);
    assert.strictEqual(C.valorPedidoCompra({ itens: car.itens }), 50.1);
});

test('historico so enviados, filtro inclusivo, total', () => {
    const pcs = [
        { id: 1, fornecedor_id: 3, status: 'Rascunho', data_criacao: new Date(2026, 10, 2, 12).getTime(), itens: [{ subtotal: 999 }] },
        { id: 2, fornecedor_id: 3, status: 'Enviado', data_envio: '2026-11-01', data_criacao: new Date(2026, 9, 1, 12).getTime(), itens: [{ subtotal: 100 }] },
        { id: 3, fornecedor_id: 3, status: 'Recebido', data_envio: null, data_criacao: new Date(2026, 9, 15, 12).getTime(), itens: [{ subtotal: 50 }] },
        { id: 4, fornecedor_id: 9, status: 'Enviado', data_envio: '2026-11-01', data_criacao: 1, itens: [{ subtotal: 77 }] }
    ];
    const h = C.historicoFornecedor(pcs, 3, {});
    assert.strictEqual(h.linhas.length, 2);
    assert.strictEqual(h.total, 150);
    assert.strictEqual(h.linhas[0].data_envio, '2026-11-01');
    assert.strictEqual(h.linhas[1].data_envio, '2026-10-15');
    const f = C.historicoFornecedor(pcs, 3, { de: '2026-11-01', ate: '2026-11-01' });
    assert.strictEqual(f.linhas.length, 1);
    assert.strictEqual(f.total, 100);
});

test('ids string e numero', () => {
    const c = C.adicionarAoCarrinho([], { fornecedor_id: 1, item: item(1, 10, { item_id: '5' }) });
    const c2 = C.adicionarAoCarrinho(c, { fornecedor_id: '1', item: item(1, 10, { item_id: 5 }) });
    assert.strictEqual(c2.length, 1);
    assert.strictEqual(c2[0].itens.length, 1);
    assert.strictEqual(c2[0].itens[0].quantidade, 2);
    assert.strictEqual(C.alterarQuantidade(c2[0], 'material', '5', 1).itens[0].quantidade, 1);
    const h = C.historicoFornecedor([{ id: 1, fornecedor_id: '3', status: 'Enviado', data_envio: '2026-11-01', itens: [{ subtotal: 5 }] }], 3, {});
    assert.strictEqual(h.linhas.length, 1);
});

test('somar quantidades decimais nao deixa ruido de ponto flutuante', () => {
    const a = C.adicionarAoCarrinho([], { fornecedor_id: 1, item: item(1, 10, { quantidade: 2.2 }) });
    const b = C.adicionarAoCarrinho(a, { fornecedor_id: 1, item: item(1, 10, { quantidade: 1.1 }) });
    assert.strictEqual(b[0].itens[0].quantidade, 3.3);
    assert.strictEqual(C.alterarQuantidade(b[0], 'material', 5, 0.1 + 0.2).itens[0].quantidade, 0.3);
});

test('historico: pedido sem data de envio e sem data de criacao nao vira NaN', () => {
    const pcs = [
        { id: 1, fornecedor_id: 3, status: 'Enviado', itens: [{ subtotal: 10 }] },
        { id: 2, fornecedor_id: 3, status: 'Enviado', data_envio: null, data_criacao: null, itens: [{ subtotal: 5 }] },
        { id: 3, fornecedor_id: 3, status: 'Enviado', data_envio: '2026-11-01', itens: [{ subtotal: 1 }] }
    ];
    const h = C.historicoFornecedor(pcs, 3, {});
    assert.strictEqual(h.linhas.length, 3);
    h.linhas.forEach(l => assert.ok(!String(l.data_envio).includes('NaN'), String(l.data_envio)));
    assert.strictEqual(h.linhas[0].data_envio, '2026-11-01');
    assert.strictEqual(h.linhas[1].data_envio, '');
    assert.strictEqual(h.total, 16);
});

test('historico usa o mesmo arredondamento do financeiro', () => {
    const F = require('../js/financeiro-core.js');
    const pcs = [{ id: 1, fornecedor_id: 3, status: 'Enviado', data_envio: '2026-11-01', itens: [{ subtotal: 1.005 }, { subtotal: 2.675 }] }];
    const h = C.historicoFornecedor(pcs, 3, {});
    assert.strictEqual(C.arredondar, F.arredondar);
    assert.strictEqual(h.total, F.arredondar(1.005 + 2.675));
    assert.strictEqual(h.linhas[0].valor, F.arredondar(1.005 + 2.675));
});

test('mesmo item com outra unidade vira outra linha; mesma unidade soma', () => {
    let c = C.adicionarAoCarrinho([], { fornecedor_id: 1, item: item(2, 10, { unidade: 'm' }) });
    c = C.adicionarAoCarrinho(c, { fornecedor_id: 1, item: item(1, 10, { unidade: 'pct' }) });
    assert.strictEqual(c[0].itens.length, 2);
    c = C.adicionarAoCarrinho(c, { fornecedor_id: 1, item: item(3, 10, { unidade: 'm' }) });
    assert.strictEqual(c[0].itens.length, 2);
    assert.strictEqual(c[0].itens[0].quantidade, 5);
    assert.strictEqual(c[0].itens[1].quantidade, 1);
    // alterar/remover por unidade mexe so na linha certa
    const alt = C.alterarQuantidade(c[0], 'material', 5, 9, 'pct');
    assert.deepStrictEqual(alt.itens.map(l => l.quantidade), [5, 9]);
    const rem = C.removerItem(c[0], 'material', 5, 'm');
    assert.deepStrictEqual(rem.itens.map(l => l.unidade), ['pct']);
});

test('removerVazios tira carrinho sem item', () => {
    const r = C.removerVazios([{ fornecedor_id: 1, itens: [] }, { fornecedor_id: 2, itens: [{ subtotal: 1 }] }, { fornecedor_id: 3 }]);
    assert.deepStrictEqual(r.map(c => c.fornecedor_id), [2]);
});

// --- Recebido automatico do pedido de fornecedor vinculado ---
const comprasVinc = () => [
    { id: 1, pedido_venda_id: '7', status: 'Enviado' },
    { id: 2, pedido_venda_id: 7, status: 'Rascunho' },
    { id: 3, pedido_venda_id: 7, status: 'Recebido' },
    { id: 4, status: 'Enviado' },
    { id: 5, pedido_venda_id: 8, status: 'Enviado' }
];

test('comprasARecebir: so as vinculadas ao pedido e ainda nao Recebidas', () => {
    assert.deepStrictEqual(C.comprasARecebir(comprasVinc(), 7, 'Na Costura').map(p => p.id), [1, 2]);
    assert.deepStrictEqual(C.comprasARecebir(comprasVinc(), '7', 'Na Costura').map(p => p.id), [1, 2]);
});

test('comprasARecebir: as quatro etapas disparam, as anteriores nao', () => {
    assert.deepStrictEqual(C.ETAPAS_RECEBIMENTO_AUTO, ['Na Costura', 'Pronto p/ Instalação', 'Aguardando Financeiro', 'Instalado']);
    for (const st of C.ETAPAS_RECEBIMENTO_AUTO) assert.deepStrictEqual(C.comprasARecebir(comprasVinc(), 7, st).map(p => p.id), [1, 2], st);
    for (const st of ['Orçamento', 'Medição', 'Aguardando Tecido']) assert.deepStrictEqual(C.comprasARecebir(comprasVinc(), 7, st), [], st);
});

test('comprasARecebir: entradas vazias devolvem lista vazia e nada e alterado', () => {
    assert.deepStrictEqual(C.comprasARecebir(null, 7, 'Na Costura'), []);
    assert.deepStrictEqual(C.comprasARecebir(undefined, 7, 'Na Costura'), []);
    assert.deepStrictEqual(C.comprasARecebir(comprasVinc(), null, 'Na Costura'), []);
    const lista = comprasVinc();
    C.comprasARecebir(lista, 7, 'Instalado');
    assert.deepStrictEqual(lista, comprasVinc());
});
