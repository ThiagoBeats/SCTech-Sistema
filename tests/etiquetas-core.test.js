'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/etiquetas-core.js');

test('montarCodigoVolume: pedido + volume e total com 2 digitos, so numeros', () => {
    assert.strictEqual(E.montarCodigoVolume(26001, 2, 3), '260010203');
    assert.strictEqual(E.montarCodigoVolume(26001, 1, 4), '260010104');
    assert.strictEqual(E.montarCodigoVolume(26001, 12, 99), '260011299');
});

test('lerCodigo reconhece documento e volume', () => {
    assert.deepStrictEqual(E.lerCodigo('26001'), { tipo: 'pedido', pedidoId: 26001 });
    assert.deepStrictEqual(E.lerCodigo(' 260010203 \r\n'), { tipo: 'volume', pedidoId: 26001, volume: 2, total: 3 });
    assert.deepStrictEqual(E.lerCodigo('260011299'), { tipo: 'volume', pedidoId: 26001, volume: 12, total: 99 });
    assert.deepStrictEqual(E.lerCodigo('026001'), { tipo: 'pedido', pedidoId: 26001 });
    // etiquetas impressas no formato antigo, com hifen, continuam valendo
    assert.deepStrictEqual(E.lerCodigo('26001-2-3'), { tipo: 'volume', pedidoId: 26001, volume: 2, total: 3 });
});

test('lerCodigo com a lista de pedidos: numero de pedido existente vence a divisao', () => {
    const existe = id => [26001, 9999, 123456789].indexOf(id) >= 0;
    assert.deepStrictEqual(E.lerCodigo('123456789', existe), { tipo: 'pedido', pedidoId: 123456789 });
    assert.deepStrictEqual(E.lerCodigo('260010203', existe), { tipo: 'volume', pedidoId: 26001, volume: 2, total: 3 });
    // pedido antigo com numero curto
    assert.deepStrictEqual(E.lerCodigo('99990101', existe), { tipo: 'volume', pedidoId: 9999, volume: 1, total: 1 });
    // pedido que nao existe: documento curto continua sendo documento
    assert.deepStrictEqual(E.lerCodigo('26002', existe), { tipo: 'pedido', pedidoId: 26002 });
    assert.deepStrictEqual(E.lerCodigo('260020101', existe), { tipo: 'volume', pedidoId: 26002, volume: 1, total: 1 });
});

test('lerCodigo recusa lixo e volume fora do total', () => {
    for (const t of ['', '   ', 'abc', '260010003', '260010403', '260010100', '26001-0-3', '26001-4-3', '26001-1-0', '26001-2', '26001/2/3', '26001 0203', null, undefined]) {
        assert.deepStrictEqual(E.lerCodigo(t), { tipo: 'invalido' }, JSON.stringify(t));
    }
});

const dentro = (m) => m.elementos.every(e => e.x_mm >= 0 && e.y_mm >= 0 && e.x_mm + e.w_mm <= m.largura_mm && e.y_mm + e.h_mm <= m.altura_mm);

test('formatos e campos padrao', () => {
    assert.deepStrictEqual(E.FORMATOS_ETIQUETA.map(f => f.id), ['100x50', '100x100', '100x150', '60x40', '50x30']);
    assert.deepStrictEqual(E.CAMPOS_ETIQUETA_PEDIDO.map(c => c.campo),
        ['numero', 'cliente', 'endereco', 'telefone', 'entrega', 'vendedor', 'status', 'ambientes', 'observacoes', 'volume']);
});

test('modelo padrao 100x50 traz os elementos combinados e cabe na etiqueta', () => {
    const m = E.modeloPadraoPedido(100, 50);
    assert.strictEqual(m.formato, '100x50');
    const chaves = m.elementos.map(e => e.tipo === 'campo' ? e.campo : e.tipo).sort();
    assert.deepStrictEqual(chaves, ['barcode', 'cliente', 'endereco', 'entrega', 'numero', 'qrcode', 'volume']);
    assert.ok(dentro(m));
    assert.strictEqual(new Set(m.elementos.map(e => e.id)).size, m.elementos.length);
});

test('modelo padrao cabe em todos os formatos', () => {
    for (const f of E.FORMATOS_ETIQUETA) assert.ok(dentro(E.modeloPadraoPedido(f.largura_mm, f.altura_mm)), f.id);
});

test('ajustarAoFormato traz para dentro e encolhe o que nao cabe', () => {
    const m = E.modeloPadraoPedido(100, 150);
    const r = E.ajustarAoFormato(m, 50, 30);
    assert.ok(dentro(r.modelo));
    assert.ok(r.ajustados.length > 0);
    assert.strictEqual(r.modelo.largura_mm, 50);
    assert.strictEqual(m.largura_mm, 100, 'nao muta a entrada');
});

test('encaixarNaGrade arredonda para 1 mm', () => {
    assert.strictEqual(E.encaixarNaGrade(12.4), 12);
    assert.strictEqual(E.encaixarNaGrade(12.6), 13);
    assert.strictEqual(E.encaixarNaGrade(-3), 0);
});

test('avisosLegibilidade de barras e QR', () => {
    // '260010203' tem 9 caracteres: 11*(9+2)+13+20 = 154 modulos; 0,25 mm => 38,5 mm
    assert.strictEqual(E.avisosLegibilidade({ tipo: 'barcode', w_mm: 45, h_mm: 12 }, '260010203').length, 0);
    assert.strictEqual(E.avisosLegibilidade({ tipo: 'barcode', w_mm: 30, h_mm: 12 }, '260010203').length, 1);
    assert.strictEqual(E.avisosLegibilidade({ tipo: 'barcode', w_mm: 45, h_mm: 6 }, '260010203').length, 1);
    // o numero escrito embaixo ocupa parte da altura: barras com texto pedem 11 mm
    assert.strictEqual(E.avisosLegibilidade({ tipo: 'barcode', w_mm: 45, h_mm: 10 }, '260010203').length, 1);
    assert.strictEqual(E.avisosLegibilidade({ tipo: 'barcode', w_mm: 45, h_mm: 11 }, '260010203').length, 0);
    assert.strictEqual(E.avisosLegibilidade({ tipo: 'qrcode', w_mm: 20, h_mm: 20 }, '260010203').length, 0);
    assert.strictEqual(E.avisosLegibilidade({ tipo: 'qrcode', w_mm: 12, h_mm: 20 }, '260010203').length, 1);
    assert.strictEqual(E.avisosLegibilidade({ tipo: 'campo', campo: 'cliente', w_mm: 5, h_mm: 5 }, 'x').length, 0);
});

test('lerConfigEtiquetas devolve o padrao para vazio, lixo ou formato antigo', () => {
    for (const bruto of [null, '', '{', '[]', '{"modelos":{}}', '{"modelos":{"pedido":{"elementos":"x"}}}']) {
        const cfg = E.lerConfigEtiquetas(bruto);
        assert.strictEqual(cfg.modelos.pedido.formato, '100x50', bruto);
        assert.ok(cfg.modelos.pedido.elementos.length > 0);
    }
    const salvo = { modelos: { pedido: E.modeloPadraoPedido(60, 40) } };
    assert.strictEqual(E.lerConfigEtiquetas(JSON.stringify(salvo)).modelos.pedido.formato, '60x40');
});

test('valoresEtiquetaPedido monta os textos', () => {
    const { pedido, cliente } = E.pedidoExemplo();
    const v = E.valoresEtiquetaPedido(pedido, cliente, 2, 3, 'logo.png');
    assert.strictEqual(v.numero, '26001');
    assert.strictEqual(v.cliente, 'Maria Souza');
    assert.strictEqual(v.entrega, '14/11/2026');
    assert.strictEqual(v.volume, '2/3');
    assert.strictEqual(v.ambientes, '3');
    assert.strictEqual(v.logo, 'logo.png');
});

test('valoresEtiquetaPedido aguenta cliente excluido e campos vazios', () => {
    const v = E.valoresEtiquetaPedido({ id: 26002, clienteNome: 'Joao' }, null, 1, 1, '');
    assert.strictEqual(v.cliente, 'Joao');
    assert.strictEqual(v.endereco, '');
    assert.strictEqual(v.telefone, '');
    assert.strictEqual(v.entrega, '');
    assert.strictEqual(v.ambientes, '0');
});

test('htmlEtiqueta posiciona em mm, escapa texto e insere os SVGs', () => {
    const m = { formato: 'custom', largura_mm: 80, altura_mm: 40, elementos: [
        { id: 'a', tipo: 'campo', campo: 'cliente', x_mm: 5, y_mm: 2, w_mm: 40, h_mm: 6, fonte_pt: 10 },
        { id: 'b', tipo: 'campo', campo: 'numero', x_mm: 5, y_mm: 10, w_mm: 40, h_mm: 6, fonte_pt: 12, negrito: true },
        { id: 'c', tipo: 'barcode', x_mm: 5, y_mm: 20, w_mm: 45, h_mm: 12 },
        { id: 'd', tipo: 'qrcode', x_mm: 55, y_mm: 5, w_mm: 20, h_mm: 20 }
    ] };
    const v = { cliente: '<b>Ana</b>', numero: '26001' };
    const html = E.htmlEtiqueta(m, v, { barcode: '<svg id="bc"></svg>', qrcode: '<svg id="qr"></svg>' });
    assert.match(html, /width:80mm/);
    assert.match(html, /left:5mm/);
    assert.match(html, /&lt;b&gt;Ana&lt;\/b&gt;/);
    assert.match(html, /PEDIDO #26001/);
    assert.match(html, /<svg id="bc">/);
    assert.match(html, /<svg id="qr">/);
    assert.match(html, /data-id="a"/);
    assert.match(html, /text-overflow:ellipsis|-webkit-line-clamp/);
});

test('htmlEtiqueta sem SVG mostra lugar reservado e respeita mostrar_rotulo', () => {
    const m = { formato: 'custom', largura_mm: 50, altura_mm: 30, elementos: [
        { id: 'a', tipo: 'campo', campo: 'numero', x_mm: 1, y_mm: 1, w_mm: 30, h_mm: 6, mostrar_rotulo: false },
        { id: 'b', tipo: 'barcode', x_mm: 1, y_mm: 10, w_mm: 45, h_mm: 10 }
    ] };
    const html = E.htmlEtiqueta(m, { numero: '26001' }, {});
    assert.doesNotMatch(html, /PEDIDO #/);
    assert.match(html, /etq-cod-ph/);
});

test('htmlEtiqueta: valor ausente vira vazio, texto e escape de aspas', () => {
    const m = { formato: 'custom', largura_mm: 50, altura_mm: 30, elementos: [
        { id: 'a', tipo: 'campo', campo: 'cliente', x_mm: 1, y_mm: 1, w_mm: 30, h_mm: 6 },
        { id: 't', tipo: 'texto', texto: 'A "B" & C', x_mm: 1, y_mm: 8, w_mm: 30, h_mm: 6 },
        { id: 'e', tipo: 'campo', campo: 'endereco', x_mm: 1, y_mm: 15, w_mm: 30, h_mm: 8, fonte_pt: 8 }
    ] };
    const html = E.htmlEtiqueta(m, { endereco: 'Rua X' }, {});
    assert.doesNotMatch(html, /undefined/);
    assert.match(html, /A &quot;B&quot; &amp; C/);
    assert.match(html, /-webkit-line-clamp:/);
});

// ---- conferencia de volumes ----
const ped = (extra) => Object.assign({ id: 26001, volumes: 3, conferencia: E.conferenciaVazia(), timeline: [] }, extra);

test('avaliarLeitura cobre todos os casos', () => {
    const p = ped(); const q = ped({ id: 26002 }); const semEtq = ped({ id: 26003, volumes: null });
    const lista = [p, q, semEtq];
    assert.strictEqual(E.avaliarLeitura('xx', null, lista).tipo, 'invalido');
    assert.deepStrictEqual(E.avaliarLeitura('99999', null, lista), { tipo: 'nao_encontrado', pedidoId: 99999 });
    assert.deepStrictEqual(E.avaliarLeitura('26001', null, lista), { tipo: 'abrir', pedidoId: 26001 });
    assert.deepStrictEqual(E.avaliarLeitura('26003', null, lista), { tipo: 'sem_etiquetas', pedidoId: 26003 });
    assert.deepStrictEqual(E.avaliarLeitura('260010203', null, lista), { tipo: 'consulta', pedidoId: 26001 });
    assert.deepStrictEqual(E.avaliarLeitura('260020103', 26001, lista), { tipo: 'outro_pedido', pedidoId: 26002, ativoId: 26001 });
    assert.deepStrictEqual(E.avaliarLeitura('260010204', 26001, lista), { tipo: 'etiqueta_desatualizada', pedidoId: 26001 });
    assert.deepStrictEqual(E.avaliarLeitura('260010203', 26001, lista), { tipo: 'conferir', pedidoId: 26001, volume: 2 });
    p.conferencia.volumes_conferidos = [2];
    assert.deepStrictEqual(E.avaliarLeitura('260010203', 26001, lista), { tipo: 'repetido', pedidoId: 26001, volume: 2 });
    assert.deepStrictEqual(E.avaliarLeitura('26002', 26001, lista), { tipo: 'abrir', pedidoId: 26002 });
});

test('marcarVolume conclui no ultimo volume e registra na timeline', () => {
    const p = ped();
    assert.deepStrictEqual(E.marcarVolume(p, 3, 'Ana', 1000), { concluiu: false });
    assert.deepStrictEqual(E.marcarVolume(p, 1, 'Ana', 2000), { concluiu: false });
    assert.deepStrictEqual(E.marcacaoConferencia(p), { texto: '2/3 conferidos', cls: 'badge-conferindo' });
    assert.deepStrictEqual(E.marcarVolume(p, 2, 'Ana', 3000), { concluiu: true });
    assert.deepStrictEqual(p.conferencia, { volumes_conferidos: [1, 2, 3], concluida_em: 3000, conferido_por: 'Ana' });
    assert.deepStrictEqual(p.timeline.at(-1), { status: 'Conferência', data: 3000, label: 'Conferido na expedição por Ana — 3 volume(s)' });
    assert.deepStrictEqual(E.marcacaoConferencia(p), { texto: '✓ Conferido', cls: 'badge-conferido' });
    assert.strictEqual(p.status, undefined, 'status nao e tocado');
});

test('alterarVolumes zera a conferencia so quando ha progresso e o total muda', () => {
    const p = ped();
    assert.deepStrictEqual(E.alterarVolumes(p, 4, 10), { zerou: false });
    assert.strictEqual(p.volumes, 4);
    E.marcarVolume(p, 1, 'Ana', 20);
    assert.deepStrictEqual(E.alterarVolumes(p, 4, 30), { zerou: false });
    assert.deepStrictEqual(E.alterarVolumes(p, 2, 40), { zerou: true });
    assert.deepStrictEqual(p.conferencia, E.conferenciaVazia());
    assert.deepStrictEqual(p.timeline.at(-1), { status: 'Conferência', data: 40, label: 'Conferência zerada: volumes alterados de 4 para 2' });
});

test('zerarConferencia sem progresso nao escreve na timeline; pedido antigo sem campos', () => {
    const antigo = { id: 1 };
    assert.strictEqual(E.zerarConferencia(antigo, 'x', 1), false);
    assert.strictEqual(E.temConferenciaIniciada(antigo), false);
    assert.strictEqual(E.marcacaoConferencia(antigo), null);
    assert.strictEqual((antigo.timeline || []).length, 0);
});

test('lerConfigEtiquetas descarta elementos corrompidos', () => {
    const valido = { id: 'e1', tipo: 'campo', campo: 'numero', x_mm: 3, y_mm: '2', w_mm: 40, h_mm: 6 };
    const cfg = { modelos: { pedido: { formato: '100x50', largura_mm: 100, altura_mm: 50, elementos: [
        null, { tipo: 'qrcode' }, { tipo: 'xyz', x_mm: 1, y_mm: 1, w_mm: 5, h_mm: 5 },
        'texto', { tipo: 'barcode', x_mm: 'a', y_mm: 1, w_mm: 5, h_mm: 5 }, valido
    ] } } };
    const els = E.lerConfigEtiquetas(JSON.stringify(cfg)).modelos.pedido.elementos;
    assert.strictEqual(els.length, 1);
    assert.strictEqual(els[0].id, 'e1');
    assert.strictEqual(els[0].y_mm, 2);
    const ruim = { modelos: { pedido: { formato: '60x40', largura_mm: 60, altura_mm: 40, elementos: [null, { tipo: 'qrcode' }] } } };
    const m = E.lerConfigEtiquetas(JSON.stringify(ruim)).modelos.pedido;
    assert.strictEqual(m.formato, '100x50');
    assert.strictEqual(m.elementos.length, 7);
});

test('htmlEtiqueta trata geometria invalida como zero', () => {
    const h = E.htmlEtiqueta({ largura_mm: 50, altura_mm: 30, elementos: [{ id: 'a', tipo: 'linha', x_mm: undefined, y_mm: 'x', w_mm: 10, h_mm: 1 }] }, {}, {});
    assert.ok(h.includes('left:0mm;top:0mm;width:10mm'), h);
});

test('modeloTemCodigo exige barras ou QR', () => {
    assert.strictEqual(E.modeloTemCodigo(E.modeloPadraoPedido()), true);
    assert.strictEqual(E.modeloTemCodigo({ elementos: [{ tipo: 'qrcode' }] }), true);
    assert.strictEqual(E.modeloTemCodigo({ elementos: [{ tipo: 'campo', campo: 'numero' }] }), false);
    assert.strictEqual(E.modeloTemCodigo({}), false);
});

test('avaliarLeitura deixa fora da expedicao o pedido que ainda nao esta pronto', () => {
    ['Orçamento', 'Medição', 'Aguardando Tecido', 'Na Costura'].forEach((status, i) => {
        const id = 26005 + i;
        const lista = [ped({ id, status })];
        const esperado = { tipo: 'fora_da_expedicao', pedidoId: id, status };
        assert.deepStrictEqual(E.avaliarLeitura(String(id), null, lista), esperado);
        assert.deepStrictEqual(E.avaliarLeitura(id + '0103', null, lista), esperado);
        assert.deepStrictEqual(E.avaliarLeitura(id + '0103', id, lista), esperado);
    });
});

test('avaliarLeitura aceita os pedidos prontos, aguardando financeiro e instalados', () => {
    ['Pronto p/ Instalação', 'Aguardando Financeiro', 'Instalado'].forEach(status => {
        const lista = [ped({ status })];
        assert.deepStrictEqual(E.avaliarLeitura('26001', null, lista), { tipo: 'abrir', pedidoId: 26001 });
    });
});

test('statusPermiteEtiqueta so libera as tres etapas finais', () => {
    assert.deepStrictEqual(E.STATUS_COM_ETIQUETA, ['Pronto p/ Instalação', 'Aguardando Financeiro', 'Instalado']);
    ['Orçamento', 'Medição', 'Aguardando Tecido', 'Na Costura', '', undefined].forEach(s =>
        assert.strictEqual(E.statusPermiteEtiqueta(s), false, String(s)));
    E.STATUS_COM_ETIQUETA.forEach(s => assert.strictEqual(E.statusPermiteEtiqueta(s), true, s));
});

test('htmlEtiqueta escreve o codigo embaixo das barras, uma vez so', () => {
    const svgs = { barcode: '<svg id="b"></svg>', qrcode: '<svg id="q"></svg>', texto: '260010203' };
    const html = E.htmlEtiqueta(E.modeloPadraoPedido(100, 50), {}, svgs);
    assert.strictEqual(html.split('260010203').length - 1, 1);
    const elBarras = html.slice(html.indexOf('<svg id="b">') - 400, html.indexOf('etq-cod-txt') + 300);
    assert.ok(elBarras.indexOf('<svg id="b">') >= 0 && elBarras.indexOf('260010203') >= 0, 'texto no mesmo elemento das barras');
});

test('htmlEtiqueta so com QR escreve o codigo embaixo do QR', () => {
    const m = E.modeloPadraoPedido(100, 50);
    m.elementos = m.elementos.filter(e => e.tipo !== 'barcode');
    const html = E.htmlEtiqueta(m, {}, { qrcode: '<svg id="q"></svg>', texto: '260010203' });
    assert.strictEqual(html.split('260010203').length - 1, 1);
    assert.ok(html.indexOf('<svg id="q">') < html.indexOf('260010203'));
});

test('htmlEtiqueta sem o texto do codigo nao escreve nada a mais', () => {
    const html = E.htmlEtiqueta(E.modeloPadraoPedido(100, 50), {}, { barcode: '<svg id="b"></svg>', qrcode: '<svg id="q"></svg>' });
    assert.strictEqual(html.indexOf('etq-cod-txt'), -1);
});

// ---- leitura sem Enter: quando o texto digitado ja e um codigo completo ----
test('codigoCompleto: volume dispara na hora, pedido espera a pausa', () => {
    const lista = [ped(), ped({ id: 26002, volumes: 2 })];
    // volume de pedido existente: nenhum codigo maior comeca assim
    assert.strictEqual(E.codigoCompleto('260010103', lista), 'agora');
    assert.strictEqual(E.codigoCompleto('260020102', lista), 'agora');
    // etiqueta antiga (total diferente) e pacote de outro pedido tambem disparam: o aviso aparece
    assert.strictEqual(E.codigoCompleto('260010204', lista), 'agora');
    // numero do pedido: tambem e o comeco dos codigos de volume, entao espera a pausa
    assert.strictEqual(E.codigoCompleto('26001', lista), 'pausa');
    // incompleto, invalido ou inexistente: espera o Enter
    assert.strictEqual(E.codigoCompleto('2600', lista), null);
    assert.strictEqual(E.codigoCompleto('2600101', lista), null);
    assert.strictEqual(E.codigoCompleto('260010003', lista), null);   // volume 0
    assert.strictEqual(E.codigoCompleto('260010302', lista), null);   // volume maior que o total
    assert.strictEqual(E.codigoCompleto('990010103', lista), null);   // pedido inexistente
    assert.strictEqual(E.codigoCompleto('26001-1-3', lista), null);   // formato antigo: so com Enter
    assert.strictEqual(E.codigoCompleto('', lista), null);
    assert.strictEqual(E.codigoCompleto('2600101030', lista), null);
});

test('codigoCompleto: codigo que e comeco de outro codigo existente espera a pausa', () => {
    // pedido 26100 volume 1/4 = 261000104, que tambem e o comeco de 2610001040 (pedido 261000, volume 10/40)
    const lista = [ped({ id: 26100, volumes: 4 }), ped({ id: 261000, volumes: 40 })];
    assert.strictEqual(E.codigoCompleto('261000104', lista), 'pausa');
    assert.strictEqual(E.codigoCompleto('2610001040', lista), 'agora');
});

test('valoresEtiquetaPedido: persianas irmas do mesmo ambiente contam uma vez', () => {
    const { pedido, cliente } = E.pedidoExemplo();
    const ped = Object.assign({}, pedido, { ambientes: [
        { id: 1, amb: 'Quarto', produto_tipo: 'persiana' },
        { id: 2, amb: 'Quarto', produto_tipo: 'persiana', grupo_persiana: 1 },
        { id: 3, amb: 'Sala' }
    ] });
    assert.strictEqual(E.valoresEtiquetaPedido(ped, cliente, 1, 1, '').ambientes, '2');
});
