'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/dre-item-core.js');

const cadastros = {
    catalogo: [{ id: 1, nome: 'Tecido Rústico Flame' }],
    materiais: [{ id: 1, nome: 'Ponteira Wave' }, { id: 2, nome: 'Trilho Suíço' }],
    kits: [{ id: 5, nome: 'Kit Varão' }],
    persianas: [{ id: 3, nome: 'Rolô Blackout' }]
};
const ped = (id, extra) => Object.assign({
    id, status: 'Medição', data_aprovacao: '2026-03-10', clienteNome: 'Cliente ' + id,
    ambientes: [], itens: [], maoObra: 0, desconto_valor: 0
}, extra || {});
const pc = (id, extra) => Object.assign({
    id, status: 'Enviado', data_envio: '2026-03-12', fornecedor_nome: 'Forn ' + id, itens: []
}, extra || {});
const base = extra => Object.assign({ pedidos: [], pedidosCompra: [], cadastros, de: '2026-01-01', ate: '2026-12-31', intervalo: 'mensal' }, extra || {});
const linha = (tab, chave) => tab.linhas.find(l => l.chave === chave);

test('agrupa pelo cadastro', () => {
    const tab = C.tabelaItens(base({ pedidos: [
        ped(1, { itens: [{ materialId: 1, nome: 'Ponteira wave', subtotal: 100 }] }),
        ped(2, { itens: [{ materialId: 1, nome: 'PONTEIRA WAVE 19mm', subtotal: 50 }] })
    ] }));
    const l = linha(tab, 'rec:material:1');
    assert.ok(l);
    assert.strictEqual(l.rotulo, 'Ponteira Wave');
    assert.strictEqual(l.valores[2], 150);
    assert.strictEqual(l.total, 150);
    assert.strictEqual(l.tipo, 'categoria');
    assert.strictEqual(l.nivel, 1);
    assert.strictEqual(l.pai, 'receitas');
    assert.strictEqual(tab.linhas.filter(x => x.chave.startsWith('rec:material')).length, 1);
});

test('tecido e material com o mesmo id ficam separados', () => {
    const tab = C.tabelaItens(base({ pedidos: [ped(1, {
        ambientes: [{ tecidos: [{ tecidoId: 1, total_material: 300 }] }],
        itens: [{ materialId: 1, nome: 'Ponteira', subtotal: 80 }]
    })] }));
    const t = linha(tab, 'rec:tecido:1'), m = linha(tab, 'rec:material:1');
    assert.strictEqual(t.rotulo, 'Tecido Rústico Flame');
    assert.strictEqual(t.valores[2], 300);
    assert.strictEqual(m.rotulo, 'Ponteira Wave');
    assert.strictEqual(m.valores[2], 80);
});

test('persiana, kit, mão de obra e desconto', () => {
    const tab = C.tabelaItens(base({ pedidos: [ped(1, {
        ambientes: [{ produto_tipo: 'persiana', persiana: { persianaId: 3 }, total_material: 800 }],
        itens: [{ kitId: 5, nome: 'Kit', subtotal: 200 }],
        maoObra: 500, desconto_valor: 150, valor: 1350
    })] }));
    assert.strictEqual(linha(tab, 'rec:persiana:3').valores[2], 800);
    assert.strictEqual(linha(tab, 'rec:persiana:3').rotulo, 'Rolô Blackout');
    assert.strictEqual(linha(tab, 'rec:kit:5').valores[2], 200);
    assert.strictEqual(linha(tab, 'rec:mao').valores[2], 500);
    assert.strictEqual(linha(tab, 'rec:mao').rotulo, 'Mão de obra / Confecção');
    assert.strictEqual(linha(tab, 'rec:desconto').valores[2], -150);
    assert.strictEqual(linha(tab, 'rec:desconto').rotulo, '(−) Descontos');
    assert.strictEqual(linha(tab, 'rec:ajuste'), undefined);
    assert.strictEqual(linha(tab, 'receitas').valores[2], 1350);
});

test('sem cadastro agrupa pelo nome', () => {
    const tab = C.tabelaItens(base({ pedidos: [
        ped(1, { itens: [{ nome: 'Cordão ', subtotal: 10 }, { materialId: 99, nome: 'Gancho', subtotal: 7 }] }),
        ped(2, { itens: [{ nome: 'cordão', subtotal: 5 }] })
    ] }));
    const c = linha(tab, 'rec:nome:cordao');
    assert.ok(c);
    assert.strictEqual(c.rotulo, 'Cordão (sem cadastro)');
    assert.strictEqual(c.valores[2], 15);
    assert.strictEqual(linha(tab, 'rec:nome:gancho').rotulo, 'Gancho (sem cadastro)');
});

test('ajuste de pedidos antigos', () => {
    const tab = C.tabelaItens(base({ pedidos: [ped(1, { itens: [{ materialId: 2, nome: 'Trilho', subtotal: 900 }], valor: 1000 })] }));
    const a = linha(tab, 'rec:ajuste');
    assert.strictEqual(a.valores[2], 100);
    assert.strictEqual(a.rotulo, 'Ajuste de pedidos antigos');
    assert.strictEqual(linha(tab, 'receitas').valores[2], 1000);
});

test('status', () => {
    const mk = (id, status) => ped(id, { status, itens: [{ materialId: 2, nome: 'Trilho', subtotal: 10 }] });
    const tab = C.tabelaItens(base({ pedidos: [mk(1, 'Orçamento'), mk(2, 'Medição'), mk(3, 'Na Costura'), mk(4, 'Instalado')] }));
    assert.strictEqual(linha(tab, 'rec:material:2').valores[2], 30);
    const tab2 = C.tabelaItens(base({
        pedidos: [mk(1, 'Legado'), mk(2, 'Medição')],
        statusDe: p => (p.status === 'Legado' ? 'Orçamento' : p.status)
    }));
    assert.strictEqual(linha(tab2, 'rec:material:2').valores[2], 10);
});

test('data da venda', () => {
    const itens = [{ materialId: 2, nome: 'Trilho', subtotal: 10 }];
    const dez25 = new Date(2025, 11, 20, 12).getTime();
    const tab = C.tabelaItens(base({ pedidos: [
        ped(1, { itens, data_aprovacao: '2026-01-05', data_criacao: dez25 }),
        ped(2, { itens, data_aprovacao: undefined, data_criacao: dez25, timeline: [{ status: 'Orçamento', data: dez25 }, { status: 'Medição', data: new Date(2026, 3, 8, 12).getTime() }] }),
        ped(3, { itens, data_aprovacao: undefined })
    ] }));
    const l = linha(tab, 'rec:material:2');
    assert.strictEqual(l.valores[0], 10);
    assert.strictEqual(l.valores[3], 10);
    assert.strictEqual(l.total, 20);
    assert.strictEqual(C.dataVenda(ped(9, { data_aprovacao: new Date(2026, 5, 2, 12).getTime() })), '2026-06-02');
    assert.strictEqual(C.dataVenda(ped(9, { data_aprovacao: '2026-06-02' })), '2026-06-02');
    assert.strictEqual(C.dataVenda(ped(9, { data_aprovacao: undefined })), '');
    assert.strictEqual(C.dataVenda(ped(9, { data_aprovacao: undefined, data_producao: new Date(2026, 6, 9, 12).getTime() })), '2026-07-09');
});

test('compras', () => {
    const tab = C.tabelaItens(base({ pedidosCompra: [
        pc(1, { status: 'Rascunho', itens: [{ tipo: 'material', item_id: 1, item_nome: 'x', subtotal: 999 }] }),
        pc(2, { itens: [{ tipo: 'tecido', item_id: 1, item_nome: 'x', subtotal: 400 }, { tipo: 'material', item_id: 1, item_nome: 'y', subtotal: 60 }] }),
        pc(3, { status: 'Recebido', data_envio: undefined, data_criacao: new Date(2026, 4, 3, 12).getTime(),
            itens: [{ tipo: 'kit', item_id: 5, item_nome: 'k', subtotal: 30 }, { tipo: 'persiana', item_id: 3, item_nome: 'p', subtotal: 70 }, { tipo: 'material', item_id: 77, item_nome: 'Parafuso', subtotal: 5 }] })
    ] }));
    const g = linha(tab, 'custos');
    assert.strictEqual(g.sinal, 'saida');
    assert.strictEqual(g.valores[2], 460);
    assert.strictEqual(g.valores[4], 105);
    assert.strictEqual(linha(tab, 'cus:tecido:1').rotulo, 'Tecido Rústico Flame');
    assert.strictEqual(linha(tab, 'cus:material:1').valores[2], 60);
    assert.strictEqual(linha(tab, 'cus:kit:5').valores[4], 30);
    assert.strictEqual(linha(tab, 'cus:persiana:3').valores[4], 70);
    assert.strictEqual(linha(tab, 'cus:nome:parafuso').rotulo, 'Parafuso (sem cadastro)');
    assert.strictEqual(linha(tab, 'cus:tecido:1').pai, 'custos');
    assert.strictEqual(C.dataCompra(pc(1, { data_envio: undefined, data_criacao: new Date(2026, 4, 3, 12).getTime() })), '2026-05-03');
    assert.strictEqual(C.dataCompra(pc(1)), '2026-03-12');
});

test('ano vazio', () => {
    const tab = C.tabelaItens(base());
    assert.strictEqual(tab.periodos.length, 12);
    assert.deepStrictEqual(tab.linhas.map(l => l.chave), ['receitas', 'custos']);
    tab.linhas.forEach(l => {
        assert.strictEqual(l.tipo, 'grupo');
        assert.strictEqual(l.nivel, 0);
        assert.strictEqual(l.total, 0);
        assert.strictEqual(l.valores.length, 12);
    });
    assert.strictEqual(tab.linhas[0].sinal, 'entrada');
});

test('ordem', () => {
    const tab = C.tabelaItens(base({ pedidos: [ped(1, {
        itens: [{ materialId: 1, nome: 'a', subtotal: 50 }, { materialId: 2, nome: 'b', subtotal: 500 }],
        maoObra: 1000, desconto_valor: 10, valor: 1540
    })] }));
    assert.deepStrictEqual(tab.linhas.map(l => l.chave), ['receitas', 'rec:material:2', 'rec:material:1', 'rec:mao', 'rec:desconto', 'custos']);
    const tab2 = C.tabelaItens(base({ pedidos: [ped(1, { itens: [{ materialId: 2, nome: 'b', subtotal: 500 }, { materialId: 1, nome: 'a', subtotal: 50 }], maoObra: 10, desconto_valor: 5, valor: 600 })] }));
    assert.deepStrictEqual(tab2.linhas.map(l => l.chave), ['receitas', 'rec:material:2', 'rec:material:1', 'rec:mao', 'rec:desconto', 'rec:ajuste', 'custos']);
});

test('detalheItens', () => {
    const p = base({ pedidos: [
        ped(2, { data_aprovacao: '2026-03-20', itens: [{ materialId: 1, nome: 'a', subtotal: 50 }] }),
        ped(1, { data_aprovacao: '2026-03-10', itens: [{ materialId: 1, nome: 'a', subtotal: 100 }] }),
        ped(3, { data_aprovacao: '2026-05-10', itens: [{ materialId: 1, nome: 'a', subtotal: 7 }] })
    ] });
    const d = C.detalheItens(p, 'rec:material:1', 2);
    assert.deepStrictEqual(d.map(x => x.valor), [100, 50]);
    assert.deepStrictEqual(d.map(x => x.id), [1, 2]);
    assert.strictEqual(d[0].quem, 'Cliente 1');
    assert.strictEqual(d[0].data, '2026-03-10');
    const tab = C.tabelaItens(p);
    assert.strictEqual(d.reduce((s, x) => s + x.valor, 0), linha(tab, 'rec:material:1').valores[2]);
    assert.strictEqual(C.detalheItens(p, 'rec:material:1', -1).length, 3);
    const pcs = base({ pedidosCompra: [pc(8, { itens: [{ tipo: 'kit', item_id: 5, item_nome: 'k', subtotal: 9 }] })] });
    const dc = C.detalheItens(pcs, 'cus:kit:5', 2);
    assert.strictEqual(dc[0].quem, 'Forn 8');
    assert.strictEqual(dc[0].valor, 9);
});

test('analiseVerticalItens', () => {
    const tab = C.tabelaItens(base({ pedidos: [ped(1, { itens: [{ materialId: 1, nome: 'a', subtotal: 150 }, { materialId: 2, nome: 'b', subtotal: 150 }] })] }));
    const v = C.analiseVerticalItens(tab);
    assert.strictEqual(v.receitas[2], 100);
    assert.strictEqual(v['rec:material:1'][2], 50);
    assert.strictEqual(v.receitas[0], null);
    assert.strictEqual(v['rec:material:1'][0], null);
    assert.strictEqual(v.custos[2], null);
});

test('tecido sem cadastro usa o nome gravado no pedido (tecidoNome)', () => {
    const tab = C.tabelaItens(base({ pedidos: [ped(30, {
        ambientes: [{ tecidos: [
            { tecidoId: 99, tecidoNome: 'Linho Antigo', total_material: 200 },
            { tecidoNome: 'Voil Velho', total_material: 100 }
        ] }],
        valor: 300
    })] }));
    const rot = tab.linhas.filter(l => l.pai === 'receitas').map(l => l.rotulo);
    assert.ok(rot.includes('Linho Antigo (sem cadastro)'), rot.join(' | '));
    assert.ok(rot.includes('Voil Velho (sem cadastro)'), rot.join(' | '));
});
