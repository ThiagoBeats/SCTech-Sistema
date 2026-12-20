'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../js/persianas-core.js');

const base = () => ({ referencia: 'rol 01', modelo: 'Rolô', nome: 'Rolô Blackout', preco_custo: '40,50', preco: 60 });

test('a unidade e sempre m2, mesmo que venha outra', () => {
    assert.strictEqual(P.UNIDADE, 'm²');
    assert.strictEqual(P.normalizarPersiana(Object.assign(base(), { unidade: 'un' })).unidade, 'm²');
    assert.strictEqual(P.normalizarPersiana({}).unidade, 'm²');
});

test('modelos padrao incluem os pedidos pelo dono', () => {
    ['Rolô', 'Romana', 'Horizontal', 'Vertical', 'Double Vision', 'Painel', 'Celular', 'Outro']
        .forEach(m => assert.ok(P.MODELOS_PADRAO.includes(m), m));
});

test('normalizar: codigo em maiusculas sem espacos, numeros e textos limpos', () => {
    const p = P.normalizarPersiana(Object.assign(base(), { colecao: ' Luz ', cor: ' Branco ' }));
    assert.strictEqual(p.referencia, 'ROL01');
    assert.strictEqual(p.preco_custo, 40.5);
    assert.strictEqual(p.preco, 60);
    assert.strictEqual(p.colecao, 'Luz');
    assert.strictEqual(p.cor, 'Branco');
});

test('normalizar: limites nao configurados ficam null (nada e inventado)', () => {
    const p = P.normalizarPersiana(base());
    assert.strictEqual(p.area_minima, null);
    assert.strictEqual(p.largura_max, null);
    assert.strictEqual(p.altura_max, null);
    const q = P.normalizarPersiana(Object.assign(base(), { area_minima: '', largura_max: 0, altura_max: -2 }));
    assert.strictEqual(q.area_minima, null);
    assert.strictEqual(q.largura_max, null);
    assert.strictEqual(q.altura_max, null);
});

test('normalizar: limites configurados aceitam virgula', () => {
    const p = P.normalizarPersiana(Object.assign(base(), { area_minima: '1,5', largura_max: '2.8', altura_max: 3 }));
    assert.strictEqual(p.area_minima, 1.5);
    assert.strictEqual(p.largura_max, 2.8);
    assert.strictEqual(p.altura_max, 3);
});

test('normalizar: estoque infinito zera saldo e minimo; controlado guarda', () => {
    const inf = P.normalizarPersiana(Object.assign(base(), { estoque_infinito: true, estoque_atual: 10, min_estoque: 5 }));
    assert.strictEqual(inf.estoque_infinito, true);
    assert.strictEqual(inf.estoque_atual, 0);
    assert.strictEqual(inf.min_estoque, 0);
    const ctl = P.normalizarPersiana(Object.assign(base(), { estoque_atual: '12,5', min_estoque: 3 }));
    assert.strictEqual(ctl.estoque_infinito, false);
    assert.strictEqual(ctl.estoque_atual, 12.5);
    assert.strictEqual(ctl.min_estoque, 3);
});

test('normalizar: id e fornecedor so entram quando informados; nao muta a entrada', () => {
    const entrada = Object.assign(base(), { id: 7, fornecedor_id: 3, fornecedor_nome: 'Forn A' });
    const copia = JSON.stringify(entrada);
    const p = P.normalizarPersiana(entrada);
    assert.strictEqual(p.id, 7);
    assert.strictEqual(p.fornecedor_id, 3);
    assert.strictEqual(p.fornecedor_nome, 'Forn A');
    assert.strictEqual(JSON.stringify(entrada), copia);
    const sem = P.normalizarPersiana(base());
    assert.ok(!('id' in sem));
    assert.strictEqual(sem.fornecedor_id, null);
    assert.strictEqual(sem.fornecedor_nome, '');
});

test('validar: cadastro completo e valido', () => {
    assert.deepStrictEqual(P.validarPersiana(base()), { ok: true, erros: [] });
});

test('validar: exige codigo, modelo, nome e custo', () => {
    const r = P.validarPersiana({});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.erros.length, 4);
    assert.ok(r.erros.some(e => /código/.test(e)));
    assert.ok(r.erros.some(e => /modelo/.test(e)));
    assert.ok(r.erros.some(e => /nome/.test(e)));
    assert.ok(r.erros.some(e => /custo/.test(e)));
    assert.strictEqual(P.validarPersiana(Object.assign(base(), { preco_custo: 0 })).ok, false);
    assert.strictEqual(P.validarPersiana(Object.assign(base(), { preco_custo: 'abc' })).ok, false);
});

test('validar: limite preenchido e invalido e erro; vazio e permitido', () => {
    assert.strictEqual(P.validarPersiana(Object.assign(base(), { area_minima: '', largura_max: null })).ok, true);
    assert.strictEqual(P.validarPersiana(Object.assign(base(), { area_minima: '1,5', largura_max: 2.8, altura_max: '3' })).ok, true);
    ['0', -1, 'x'].forEach(v => {
        ['area_minima', 'largura_max', 'altura_max'].forEach(c => {
            assert.strictEqual(P.validarPersiana(Object.assign(base(), { [c]: v })).ok, false, c + '=' + v);
        });
    });
});

test('textoAreaMinima: traco quando nao configurada, senao em m2 com virgula', () => {
    assert.strictEqual(P.textoAreaMinima({}), '—');
    assert.strictEqual(P.textoAreaMinima(null), '—');
    assert.strictEqual(P.textoAreaMinima({ area_minima: 0 }), '—');
    assert.strictEqual(P.textoAreaMinima({ area_minima: 0.5 }), '0,50 m²');
    assert.strictEqual(P.textoAreaMinima({ area_minima: 1.25 }), '1,25 m²');
});

// ---- busca da entrada de estoque ----
const LISTA = [
    { id: 1, referencia: 'ROL-01', nome: 'Rolô Blackout', modelo: 'Rolô', cor: 'Branco' },
    { id: 2, referencia: 'ROL-02', nome: 'Rolô Blackout', modelo: 'Rolô', cor: 'Grafite' },
    { id: 3, referencia: 'ROM-10', nome: 'Romana Linho', modelo: 'Romana', cor: '' },
    { id: 4, referencia: 'HOR 25', nome: 'Horizontal Alumínio 25mm', modelo: 'Horizontal', cor: '' },
    { id: 5, referencia: 'HOR-50', nome: 'Horizontal Alumínio 50mm', modelo: 'Horizontal', cor: '' }
];

test('acharPorCodigo ignora caixa e espacos e so aceita o codigo inteiro', () => {
    assert.strictEqual(P.acharPorCodigo(LISTA, 'rol-01').id, 1);
    assert.strictEqual(P.acharPorCodigo(LISTA, ' hor25 ').id, 4);
    assert.strictEqual(P.acharPorCodigo(LISTA, 'ROL'), null);
    assert.strictEqual(P.acharPorCodigo(LISTA, ''), null);
    assert.strictEqual(P.acharPorCodigo(null, 'ROL-01'), null);
});

test('sugerirPorCodigo lista os codigos que contem o texto, em ordem', () => {
    assert.deepStrictEqual(P.sugerirPorCodigo(LISTA, 'ro').map(p => p.id), [1, 2, 3]);
    assert.deepStrictEqual(P.sugerirPorCodigo(LISTA, 'zzz'), []);
    assert.deepStrictEqual(P.sugerirPorCodigo(LISTA, ''), []);
    assert.strictEqual(P.sugerirPorCodigo(LISTA, 'ro', 2).length, 2);
});

test('buscarPorNome: sem acento, sem caixa, parcial', () => {
    const r = P.buscarPorNome(LISTA, 'ROMANA LINHO');
    assert.strictEqual(r.situacao, 'unico');
    assert.strictEqual(r.item.id, 3);
    const p = P.buscarPorNome(LISTA, 'linho');
    assert.strictEqual(p.situacao, 'unico');
    assert.strictEqual(p.item.id, 3);
    assert.strictEqual(P.buscarPorNome(LISTA, 'aluminio 25').item.id, 4);
});

test('buscarPorNome: nomes parecidos viram lista; nome igual em duas cores tambem', () => {
    const v = P.buscarPorNome(LISTA, 'horizontal');
    assert.strictEqual(v.situacao, 'varios');
    assert.deepStrictEqual(v.itens.map(p => p.id), [4, 5]);
    const d = P.buscarPorNome(LISTA, 'Rolo Blackout');
    assert.strictEqual(d.situacao, 'varios');
    assert.deepStrictEqual(d.itens.map(p => p.id), [1, 2]);
});

test('buscarPorNome: nome igual vence os parecidos; nao achou e vazio sao situacoes proprias', () => {
    const lista = LISTA.concat([{ id: 9, referencia: 'ROM-99', nome: 'Romana Linho Premium', modelo: 'Romana' }]);
    const r = P.buscarPorNome(lista, 'romana linho');
    assert.strictEqual(r.situacao, 'unico');
    assert.strictEqual(r.item.id, 3);
    assert.strictEqual(P.buscarPorNome(LISTA, 'cortina').situacao, 'nenhum');
    assert.strictEqual(P.buscarPorNome(LISTA, '  ').situacao, 'vazio');
    assert.strictEqual(P.buscarPorNome(null, 'x').situacao, 'nenhum');
});

test('rotuloPersiana distingue por modelo (a cor agora esta no nome)', () => {
    assert.strictEqual(P.rotuloPersiana(LISTA[0]), 'Rolô Blackout — Rolô');
    assert.strictEqual(P.rotuloPersiana(LISTA[2]), 'Romana Linho — Romana');
    assert.strictEqual(P.rotuloPersiana(null), '');
});

// --- calcularItemPersiana (pedido, entrega 4a) ---
const PROD = { id: 1, preco: 60, area_minima: null, largura_max: null, altura_max: null };

test('calcularItemPersiana: area real, unitario e total sem area minima nem limites', () => {
    const r = P.calcularItemPersiana({ largura: 1.2, altura: 1.5, quantidade: 2, produto: PROD });
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.area_real, 1.8);
    assert.strictEqual(r.area_faturavel, 1.8);
    assert.strictEqual(r.valor_unit, 108);
    assert.strictEqual(r.total, 216);
});

test('calcularItemPersiana: area minima so entra quando configurada e maior que a real', () => {
    const minima = { ...PROD, area_minima: 1 };
    const pequena = P.calcularItemPersiana({ largura: 0.5, altura: 1, quantidade: 1, produto: minima });
    assert.strictEqual(pequena.area_real, 0.5);
    assert.strictEqual(pequena.area_faturavel, 1);
    assert.strictEqual(pequena.valor_unit, 60);
    const grande = P.calcularItemPersiana({ largura: 2, altura: 1, quantidade: 1, produto: minima });
    assert.strictEqual(grande.area_faturavel, 2);
    // sem area minima configurada (null, 0 ou vazio) nada e acrescentado
    [null, 0, ''].forEach(v => {
        const r = P.calcularItemPersiana({ largura: 0.5, altura: 1, quantidade: 1, produto: { ...PROD, area_minima: v } });
        assert.strictEqual(r.area_faturavel, 0.5);
        assert.strictEqual(r.valor_unit, 30);
    });
});

test('calcularItemPersiana: limites de fabricacao so valem quando configurados (no limite pode)', () => {
    const lim = { ...PROD, largura_max: 2.5, altura_max: 3 };
    assert.strictEqual(P.calcularItemPersiana({ largura: 2.5, altura: 3, quantidade: 1, produto: lim }).ok, true);
    const l = P.calcularItemPersiana({ largura: 2.6, altura: 1, quantidade: 1, produto: lim });
    assert.strictEqual(l.ok, false);
    assert.strictEqual(l.total, 0);
    assert.ok(l.erros[0].includes('Medida acima do limite de fabricação (máx. 2,50 m)'));
    const a = P.calcularItemPersiana({ largura: 1, altura: 3.01, quantidade: 1, produto: lim });
    assert.ok(a.erros[0].includes('(máx. 3,00 m)'));
    const dois = P.calcularItemPersiana({ largura: 9, altura: 9, quantidade: 1, produto: lim });
    assert.strictEqual(dois.erros.length, 2);
    assert.strictEqual(P.calcularItemPersiana({ largura: 9, altura: 9, quantidade: 1, produto: PROD }).ok, true);
});

test('calcularItemPersiana: medidas e quantidade precisam ser maiores que zero', () => {
    [[0, 1, 1], [1, 0, 1], [-1, 1, 1], [1, -2, 1], ['', 1, 1], [1, 'abc', 1], [1, 1, 0], [1, 1, -1], [1, 1, 1.5], [1, 1, '']].forEach(([largura, altura, quantidade]) => {
        const r = P.calcularItemPersiana({ largura, altura, quantidade, produto: PROD });
        assert.strictEqual(r.ok, false, JSON.stringify([largura, altura, quantidade]));
        assert.strictEqual(r.total, 0);
        assert.ok(r.erros.length >= 1);
    });
});

test('calcularItemPersiana: sem produto ou sem preco nao calcula', () => {
    assert.strictEqual(P.calcularItemPersiana({ largura: 1, altura: 1, quantidade: 1, produto: null }).ok, false);
    assert.strictEqual(P.calcularItemPersiana({ largura: 1, altura: 1, quantidade: 1 }).ok, false);
    assert.strictEqual(P.calcularItemPersiana({ largura: 1, altura: 1, quantidade: 1, produto: { ...PROD, preco: 0 } }).ok, false);
    assert.strictEqual(P.calcularItemPersiana().ok, false);
});

test('calcularItemPersiana: dinheiro arredondado em centavos; total soma o unitario ja arredondado; virgula decimal', () => {
    const r = P.calcularItemPersiana({ largura: '1,15', altura: '1,15', quantidade: 3, produto: { ...PROD, preco: 33.33 } });
    assert.strictEqual(r.area_real, 1.3225);
    assert.strictEqual(r.valor_unit, 44.08);          // 1.3225 x 33.33 = 44.0789...
    assert.strictEqual(r.total, 132.24);               // 44.08 x 3
    assert.strictEqual(P.calcularItemPersiana({ largura: 0.1, altura: 0.2, quantidade: 1, produto: PROD }).area_real, 0.02);
});

test('migrarCorParaNome junta a cor ao nome e poe nome, codigo e modelo em maiusculas', () => {
    const r = P.migrarCorParaNome([{ nome: 'Rolô Blackout', cor: 'Cinza', modelo: 'rolô', referencia: 'rol-1' }]);
    assert.strictEqual(r.mudou, true);
    assert.deepStrictEqual(r.lista, [{ nome: 'ROLÔ BLACKOUT CINZA', cor: '', modelo: 'ROLÔ', referencia: 'ROL-1' }]);
});

test('migrarCorParaNome nao repete a cor que ja esta no nome', () => {
    const r = P.migrarCorParaNome([{ nome: 'Rolô Blackout Cinza', cor: 'cinza', modelo: 'Rolô', referencia: 'R1' }]);
    assert.strictEqual(r.lista[0].nome, 'ROLÔ BLACKOUT CINZA');
    assert.strictEqual(r.lista[0].cor, '');
    const acento = P.migrarCorParaNome([{ nome: 'Linho Cru', cor: 'CRU', modelo: 'x', referencia: 'a' }]);
    assert.strictEqual(acento.lista[0].nome, 'LINHO CRU');
});

test('migrarCorParaNome sem cor so poe em maiusculas, e lista migrada nao muda', () => {
    const r = P.migrarCorParaNome([{ nome: 'Romana Linho', cor: '', modelo: 'Romana', referencia: 'rom-2', preco: 5 }]);
    assert.strictEqual(r.lista[0].nome, 'ROMANA LINHO');
    assert.strictEqual(r.lista[0].preco, 5);
    const de_novo = P.migrarCorParaNome(r.lista);
    assert.strictEqual(de_novo.mudou, false);
    assert.deepStrictEqual(de_novo.lista, r.lista);
    assert.strictEqual(P.migrarCorParaNome([]).mudou, false);
});

test('maiusculo apara e usa pt-BR', () => {
    assert.strictEqual(P.maiusculo('  rolô blackout '), 'ROLÔ BLACKOUT');
    assert.strictEqual(P.maiusculo(null), '');
});

test('acharPorReferencia ignora caixa e espacos, e prefere o ativo', () => {
    const l = [{ id: 1, referencia: 'ROL-1', ativo: false }, { id: 2, referencia: 'ROL-1' }, { id: 3, referencia: 'ROM-2' }];
    assert.strictEqual(P.acharPorReferencia(l, ' rol-1 ').id, 2);
    assert.strictEqual(P.acharPorReferencia(l, ' ro m-2 ').id, 3);
    assert.strictEqual(P.acharPorReferencia(l, 'rom-2').id, 3);
    assert.strictEqual(P.acharPorReferencia(l, 'nada'), null);
    assert.strictEqual(P.acharPorReferencia(l, ''), null);
    const so_inativos = [{ id: 9, referencia: 'X1', ativo: false }, { id: 8, referencia: 'X1', ativo: false }];
    assert.strictEqual(P.acharPorReferencia(so_inativos, 'x1').id, 9);
});

test('migrarCorParaNome so considera a cor ja presente quando ela e palavra inteira', () => {
    assert.strictEqual(P.migrarCorParaNome([{ nome: 'Rolô 120', cor: '12', modelo: 'a', referencia: 'b' }]).lista[0].nome, 'ROLÔ 120 12');
    assert.strictEqual(P.migrarCorParaNome([{ nome: 'Linho Cruzado', cor: 'Cru', modelo: 'a', referencia: 'b' }]).lista[0].nome, 'LINHO CRUZADO CRU');
    assert.strictEqual(P.migrarCorParaNome([{ nome: 'Rolô Blackout Cinza', cor: 'cinza', modelo: 'a', referencia: 'b' }]).lista[0].nome, 'ROLÔ BLACKOUT CINZA');
    assert.strictEqual(P.migrarCorParaNome([{ nome: 'Rolô Blackout Cinza', cor: 'CINZA', modelo: 'a', referencia: 'b' }]).lista[0].nome, 'ROLÔ BLACKOUT CINZA');
    assert.strictEqual(P.juntarCorAoNome('Rolo Cru', 'Crú'), 'ROLO CRU');
});

test('agruparAmbientes junta as irmas (grupo_persiana) ao ambiente anterior e nao funde nomes iguais sem vinculo', () => {
    const A = { id: 1, amb: 'Quarto' }, B = { id: 2, amb: 'Quarto', grupo_persiana: 1 }, C = { id: 3, amb: 'Sala' }, D = { id: 4, amb: 'Quarto' };
    const g = P.agruparAmbientes([A, B, C, D]);
    assert.deepStrictEqual(g.map(x => x.titulo), ['Quarto', 'Sala', 'Quarto']);
    assert.deepStrictEqual(g.map(x => x.ambientes.map(a => a.id)), [[1, 2], [3], [4]]);
});

test('agruparAmbientes: irma nao adjacente entra no grupo do primeiro; vinculo orfao vira grupo proprio; lista vazia', () => {
    const g = P.agruparAmbientes([{ id: 1, amb: 'A' }, { id: 2, amb: 'B' }, { id: 3, amb: 'A', grupo_persiana: 1 }, { id: 4, amb: 'X', grupo_persiana: 99 }]);
    assert.deepStrictEqual(g.map(x => x.ambientes.map(a => a.id)), [[1, 3], [2], [4]]);
    assert.deepStrictEqual(P.agruparAmbientes([]), []);
    assert.deepStrictEqual(P.agruparAmbientes(null), []);
});

// ---- Detalhes de acabamento: observacoes de compra e proposta, nome na consulta ----
const ambPers = (extra, pers) => Object.assign({
    amb: 'Sala', produto_tipo: 'persiana', acionamento: 'com', altura_acionamento: 1.2,
    persiana: Object.assign({ modelo: 'ROLÔ', nome: 'BLACKOUT', cor: 'Branco', largura: 1.5, altura: 2, quantidade: 2,
        com_bando: true, com_guia: false, observacoes: '' }, pers || {})
}, extra || {});

test('medidaBR: virgula e 2 casas; vazio vira traco', () => {
    assert.strictEqual(P.medidaBR(1.2), '1,20');
    assert.strictEqual(P.medidaBR('2,5'), '2,50');
    assert.strictEqual(P.medidaBR(null), '—');
});

test('detalhes: comando so com acionamento e altura; bando e guia vem dos marcadores', () => {
    assert.deepStrictEqual(P.detalhesPersiana(ambPers()), { bando: true, guia: false, comando: 1.2 });
    assert.strictEqual(P.detalhesPersiana(ambPers({ acionamento: 'sem' })).comando, null);
    assert.strictEqual(P.detalhesPersiana(ambPers({ altura_acionamento: null })).comando, null);
});

test('observacao da proposta: comando, guia e bando', () => {
    assert.strictEqual(P.observacaoProposta(ambPers()), 'Comando: 1,20 m · Sem guia niveladora · Com bandô');
    assert.strictEqual(P.observacaoProposta(ambPers({ acionamento: 'sem' }, { com_guia: true, com_bando: false })),
        'Com guia niveladora · Sem bandô');
});

test('observacao de compra: linha do ambiente, detalhes e obs. da persiana', () => {
    const t = P.observacaoCompra(ambPers(), 'Abertura A — Rec. Esq., Cmd. Esq.').split('\n');
    assert.strictEqual(t[0], 'Sala — Persiana ROLÔ BLACKOUT (Branco): 1,50 × 2,00 m · 2 un');
    assert.strictEqual(t[1], '  Com bandô · Sem guia niveladora · Comando 1,20 m · Abertura A — Rec. Esq., Cmd. Esq.');
    assert.strictEqual(t.length, 2);
    const u = P.observacaoCompra(ambPers({ acionamento: 'sem' }, { cor: '', observacoes: ' Fixar no teto ' }), 'Abertura B').split('\n');
    assert.strictEqual(u[0], 'Sala — Persiana ROLÔ BLACKOUT: 1,50 × 2,00 m · 2 un');
    assert.strictEqual(u[1], '  Com bandô · Sem guia niveladora · Abertura B');
    assert.strictEqual(u[2], '  Obs.: Fixar no teto');
});

test('nome na consulta de estoque: modelo antes do nome; sem modelo, so o nome', () => {
    assert.strictEqual(P.nomeConsultaEstoque({ modelo: 'ROLÔ', nome: 'BLACKOUT' }), 'ROLÔ — BLACKOUT');
    assert.strictEqual(P.nomeConsultaEstoque({ modelo: '', nome: 'BLACKOUT' }), 'BLACKOUT');
});
