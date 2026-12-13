// Persianas no pedido (entrega 4a): seletor Tipo de produto no ambiente, campos da
// persiana, calculo por m2 (area minima, limites), imagem fixa da abertura, totais com
// cortina + persiana, salvar/reabrir e pedido antigo (sem produto_tipo) igual a antes.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const fixarRelogio = page => page.clock.setFixedTime(new Date(2026, 11, 12, 9, 0, 0));

const VEND = [{ id: 1, nome: 'Ana', comissao_pct: 5 }];
const CLI = [{ id: 9, nome: 'Cli Teste' }];
const TEC = { id: 1, referencia: 'TEC-01', nome: 'TRICO HERA', preco: 100, preco_custo: 60, largura_rolo: 2.8, estoque_infinito: true };
const MAT = { id: 11, referencia: 'MAT-01', nome: 'TRILHO SUICO', unidade: 'm', preco: 48, preco_custo: 30, estoque_atual: 50 };
const PERS_A = { id: 51, referencia: 'ROL-01', modelo: 'Rolô', nome: 'ROLO BLACKOUT', colecao: '', cor: 'Branco', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1, largura_max: 2.8, altura_max: 3, fornecedor_id: null, fornecedor_nome: '', imagem: '', estoque_atual: 12.5, min_estoque: 5, estoque_infinito: false };
const PERS_B = { ...PERS_A, id: 52, referencia: 'ROM-01', modelo: 'Romana', nome: 'ROMANA LINHO', cor: '', preco: 100, area_minima: null, largura_max: null, altura_max: null };

// Pedido antigo de cortina (sem produto_tipo, sem persiana).
const PED_ANTIGO = {
    id: 777, clienteId: 9, clienteNome: 'Cli Teste', amb: 'Sala', status: 'Orçamento', data_criacao: 1700000000000,
    ambientes: [{ id: 1, calculado: true, amb: 'Sala', fixacao: 'Trilho Suico', abertura: 'C', local_instalacao: 'Teto', largura: 2, altura: 2.6,
        acionamento: 'com', altura_acionamento: 1.2,
        tecidos: [{ tecidoId: 1, tecidoNome: 'TRICO HERA', largura_rolo: 2.8, prega: 'Wave Botao', fator: 2, bainha_cm: 15, cabecote_cm: 0, num_panos: 2, alt_corte: 2.75, consumo_linear: 5.5, total_material: 550 }],
        total_material: 550 }],
    itens: [], maoObra: 0, total_material: 550, total_acessorios: 0, desconto_pct: 0, desconto_valor: 0, valor: 550,
    vendedor_id: 1, vendedor_nome: 'Ana'
};

const SEED = { sc_vend: VEND, sc_cli: CLI, sc_cat: [TEC], sc_mat: [MAT], sc_pers: [PERS_A, PERS_B], sc_ped: [], sc_est: [] };

async function abrir(page, extras) {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({}, SEED, extras || {}));
    await page.goto(BASE + '/pedido.html');
    await page.waitForFunction(() => typeof pedidoDraft !== 'undefined' && pedidoDraft.ambientes.length > 0);
}
async function abrirEdicao(page, id, extras) {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({}, SEED, extras || {}));
    await page.evaluate(i => localStorage.setItem('sc_editando_id', i), id);
    await page.goto(BASE + '/pedido.html');
    await page.waitForFunction(() => typeof pedidoDraft !== 'undefined' && pedidoDraft.ambientes.length > 0);
}
const dinheiro = (page, id) => page.locator(id).innerText().then(t => Number(t));

async function calcularCortina(page, id) {
    await page.fill(`#a-larg-${id}`, '2');
    await page.fill(`#a-alt-${id}`, '2.6');
    await page.selectOption(`#a-tecido-${id}-0`, '1');
    await page.selectOption(`#t-fator-${id}-0`, '2.5');
    await page.click(`#amb-card-${id} button:has-text("Calcular Consumo")`);
}
async function virarPersiana(page, id) {
    await page.selectOption(`#a-tipo-${id}`, 'persiana');
    await expect(page.locator(`#a-pers-prod-${id}`)).toBeVisible();
}
async function preencherPersiana(page, id, d) {
    if (d.nome !== undefined) await page.fill(`#a-amb-${id}`, d.nome);
    if (d.modelo !== undefined) await page.selectOption(`#a-pers-modelo-${id}`, d.modelo);
    if (d.produto !== undefined) await page.selectOption(`#a-pers-prod-${id}`, String(d.produto));
    if (d.abertura !== undefined) await page.selectOption(`#a-abertura-${id}`, d.abertura);
    if (d.local !== undefined) await page.selectOption(`#a-local-${id}`, d.local);
    if (d.larg !== undefined) { await page.fill(`#a-larg-${id}`, d.larg); await page.locator(`#a-larg-${id}`).dispatchEvent('change'); }
    if (d.alt !== undefined) { await page.fill(`#a-alt-${id}`, d.alt); await page.locator(`#a-alt-${id}`).dispatchEvent('change'); }
    if (d.qtd !== undefined) { await page.fill(`#a-pers-qtd-${id}`, d.qtd); await page.locator(`#a-pers-qtd-${id}`).dispatchEvent('change'); }
    if (d.obs !== undefined) await page.fill(`#a-pers-obs-${id}`, d.obs);
}
const calcularPersiana = (page, id) => page.click(`#amb-card-${id} button:has-text("Calcular Valor")`);

async function preencherCabecalho(page) {
    await page.fill('#ped-cliente-busca', 'Cli Teste');
    await page.evaluate(() => filtrarClientes());
    await page.selectOption('#ped-cliente', '9');
    await page.selectOption('#ped-vendedor', '1');
    await page.fill('#ped-entrega', '2099-12-01');
}
const salvar = async page => { await page.click('button:has-text("Salvar Pedido")'); await page.waitForURL(/index\.html/); };
const pedidos = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped') || '[]'));
const aviso = async page => (await page.locator('.sc-modal-msg').innerText()).replace(/\s+/g, ' ');

// --- Seletor e campos ------------------------------------------------------

test('cada ambiente tem Tipo de produto, padrao Cortina; persiana mostra so os campos dela', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#a-tipo-1')).toHaveValue('cortina');
    expect(await page.locator('#a-tipo-1 option').allInnerTexts()).toEqual(['Cortina', 'Persiana']);
    await expect(page.locator('#a-tecido-1-0')).toBeVisible();
    await expect(page.locator('#a-pers-prod-1')).toHaveCount(0);

    await virarPersiana(page, 1);
    for (const id of ['#a-amb-1', '#a-pers-modelo-1', '#a-pers-prod-1', '#a-abertura-1', '#a-local-1', '#a-larg-1', '#a-alt-1', '#a-pers-qtd-1', '#a-pers-obs-1'])
        await expect(page.locator(id)).toBeVisible();
    // nada de cortina na persiana
    for (const id of ['#a-tecido-1-0', '#t-prega-1-0', '#a-fixacao-1', '#a-acion-grupo-1'])
        await expect(page.locator(id)).toHaveCount(0);
    expect(await page.locator('#amb-card-1 label').allInnerTexts().then(l => l.map(t => t.trim()).filter(Boolean))).toEqual(
        expect.arrayContaining(['Nome do Ambiente', 'Modelo da Persiana', 'Persiana (Produto)', 'Tipo de Abertura', 'Local de Instalação', 'Largura (m)', 'Altura (m)', 'Quantidade', 'Observações (opcional)']));
    await expect(page.locator('#a-pers-qtd-1')).toHaveValue('1');

    // voltar para Cortina traz o formulario de cortina de volta
    await page.selectOption('#a-tipo-1', 'cortina');
    await expect(page.locator('#a-tecido-1-0')).toBeVisible();
    await expect(page.locator('#a-pers-prod-1')).toHaveCount(0);
});

test('o modelo filtra a lista de produtos e escolher o produto preenche o modelo', async ({ page }) => {
    await abrir(page);
    await virarPersiana(page, 1);
    expect(await page.locator('#a-pers-prod-1 option').count()).toBe(3);   // placeholder + 2
    await page.selectOption('#a-pers-modelo-1', 'Romana');
    const opcoes = await page.locator('#a-pers-prod-1 option').allInnerTexts();
    expect(opcoes.length).toBe(2);
    expect(opcoes[1]).toContain('ROMANA LINHO');
    expect(opcoes[1]).toContain('R$ 100.00/m²');
    await page.selectOption('#a-pers-modelo-1', '');
    await page.selectOption('#a-pers-prod-1', '51');
    await expect(page.locator('#a-pers-modelo-1')).toHaveValue('Rolô');
});

// --- Imagem da abertura ----------------------------------------------------

test('a imagem da abertura da persiana e a fixa da opcao escolhida (nunca a animada)', async ({ page }) => {
    await abrir(page);
    await virarPersiana(page, 1);
    for (const letra of ['A', 'C', 'H', 'F']) {
        await page.selectOption('#a-abertura-1', letra);
        const src = await page.locator('#img-abertura-1').getAttribute('src');
        expect(src).toBe(`images/Aberturas/Abertura${letra}.svg`);
        expect(src).not.toContain('anim');
        await expect(page.locator('#lbl-abertura-1')).toContainText('Abertura ' + letra);
        const ok = await page.locator('#img-abertura-1').evaluate(i => i.complete && i.naturalWidth > 0);
        expect(ok).toBe(true);
    }
});

// --- Calculo ---------------------------------------------------------------

test('cortina + persiana no mesmo pedido: totais, salvar e reabrir', async ({ page }) => {
    await abrir(page);
    await calcularCortina(page, 1);
    expect(await dinheiro(page, '#ped-total-mat')).toBe(550);

    await page.click('button:has-text("+ Adicionar Ambiente")');
    await virarPersiana(page, 2);
    await preencherPersiana(page, 2, { nome: 'Escritorio', produto: 51, abertura: 'D', local: 'Teto', larg: '1.2', alt: '0.9', qtd: '2', obs: 'corrente branca' });
    await calcularPersiana(page, 2);
    const bd = page.locator('#pers-bd-2');
    await expect(bd).toContainText('1.08');          // area real = faturavel (acima do minimo de 1)
    await expect(bd).toContainText('64.80');         // 1.08 x 60
    await expect(bd).toContainText('129.60');        // x 2
    expect(await dinheiro(page, '#ped-total-mat')).toBeCloseTo(679.6, 2);
    expect(await dinheiro(page, '#ped-total-final')).toBeCloseTo(679.6, 2);

    // componentes e acessorios continuam como hoje
    await page.selectOption('#ped-item-mat', '11');
    await page.fill('#ped-item-qtd', '2');
    await page.click('button[onclick="adicionarItemPedido()"]');
    expect(await dinheiro(page, '#ped-total-itens')).toBe(96);
    expect(await dinheiro(page, '#ped-total-final')).toBeCloseTo(775.6, 2);

    await preencherCabecalho(page);
    await salvar(page);
    const [ped] = await pedidos(page);
    expect(ped.total_material).toBeCloseTo(679.6, 2);
    expect(ped.total_acessorios).toBe(96);
    expect(ped.valor).toBeCloseTo(775.6, 2);
    expect(ped.itens.map(i => [i.nome, i.quantidade])).toEqual([['TRILHO SUICO', 2]]);
    expect(ped.ambientes.length).toBe(2);
    expect(ped.ambientes[0].produto_tipo).toBeUndefined();
    expect(ped.ambientes[0].tecidos.length).toBe(1);
    const a = ped.ambientes[1];
    expect(a).toMatchObject({ produto_tipo: 'persiana', calculado: true, amb: 'Escritorio', tecidos: [], abertura: 'D', local_instalacao: 'Teto', largura: 1.2, altura: 0.9 });
    expect(a.total_material).toBeCloseTo(129.6, 2);
    expect(a.persiana).toMatchObject({ persianaId: 51, referencia: 'ROL-01', nome: 'ROLO BLACKOUT', cor: 'Branco', modelo: 'Rolô', abertura: 'D', local_instalacao: 'Teto',
        largura: 1.2, altura: 0.9, quantidade: 2, observacoes: 'Corrente branca', area_minima: 1, area_real: 1.08, area_faturavel: 1.08, preco_m2: 60, valor_unit: 64.8 });
    expect(a.persiana.total).toBeCloseTo(129.6, 2);

    // reabrir: tudo volta
    await page.evaluate(i => localStorage.setItem('sc_editando_id', i), ped.id);
    await page.goto(BASE + '/pedido.html');
    await page.waitForFunction(() => pedidoDraft.ambientes.length === 2);
    await expect(page.locator('#a-tipo-1')).toHaveValue('cortina');
    await expect(page.locator('#a-tipo-2')).toHaveValue('persiana');
    await expect(page.locator('#a-amb-2')).toHaveValue('Escritorio');
    await expect(page.locator('#a-pers-modelo-2')).toHaveValue('Rolô');
    await expect(page.locator('#a-pers-prod-2')).toHaveValue('51');
    await expect(page.locator('#a-abertura-2')).toHaveValue('D');
    await expect(page.locator('#a-local-2')).toHaveValue('Teto');
    await expect(page.locator('#a-larg-2')).toHaveValue('1.2');
    await expect(page.locator('#a-alt-2')).toHaveValue('0.9');
    await expect(page.locator('#a-pers-qtd-2')).toHaveValue('2');
    await expect(page.locator('#a-pers-obs-2')).toHaveValue('Corrente branca');
    await expect(page.locator('#img-abertura-2')).toHaveAttribute('src', 'images/Aberturas/AberturaD.svg');
    await expect(page.locator('#pers-bd-2')).toContainText('129.60');
    expect(await dinheiro(page, '#ped-total-mat')).toBeCloseTo(679.6, 2);
    expect(await dinheiro(page, '#ped-total-final')).toBeCloseTo(775.6, 2);
    // salvar de novo (sem mexer) nao muda nada
    await salvar(page);
    const [denovo] = await pedidos(page);
    expect(denovo.valor).toBeCloseTo(775.6, 2);
    expect(denovo.ambientes[1].persiana).toMatchObject({ persianaId: 51, quantidade: 2, observacoes: 'Corrente branca' });
    expect(denovo.ambientes[1].tecidos).toEqual([]);
});

test('area minima: medida pequena e cobrada pela area minima', async ({ page }) => {
    await abrir(page);
    await virarPersiana(page, 1);
    await preencherPersiana(page, 1, { produto: 51, larg: '0.5', alt: '1', qtd: '1' });
    await calcularPersiana(page, 1);
    const bd = page.locator('#pers-bd-1');
    await expect(bd).toContainText('Área mínima de cobrança');
    expect(await bd.locator('.breakdown-row', { hasText: 'Área real' }).innerText()).toContain('0.50');
    expect(await bd.locator('.breakdown-row', { hasText: 'Área faturável' }).innerText()).toContain('1.00');
    await expect(bd).toContainText('Valor unitário');
    expect(await dinheiro(page, '#ped-total-mat')).toBe(60);
    const a = await page.evaluate(() => pedidoDraft.ambientes[0]);
    expect(a.persiana.area_faturavel).toBe(1);
    expect(a.total_material).toBe(60);
});

test('persiana sem area minima nem limites nao ganha acrescimo nenhum', async ({ page }) => {
    await abrir(page);
    await virarPersiana(page, 1);
    await preencherPersiana(page, 1, { produto: 52, larg: '0.4', alt: '0.5', qtd: '3' });
    await calcularPersiana(page, 1);
    await expect(page.locator('#pers-bd-1')).not.toContainText('Área mínima');
    expect(await dinheiro(page, '#ped-total-mat')).toBe(60);    // 0.2 m2 x 100 = 20 x 3
    // sem limite: 9 m x 9 m passa
    await preencherPersiana(page, 1, { larg: '9', alt: '9', qtd: '1' });
    await calcularPersiana(page, 1);
    expect(await dinheiro(page, '#ped-total-mat')).toBe(8100);
});

test('limite de fabricacao: erro no resumo, sem valor, e o pedido nao salva', async ({ page }) => {
    await abrir(page);
    await virarPersiana(page, 1);
    await preencherPersiana(page, 1, { produto: 51, larg: '3', alt: '1', qtd: '1' });
    await calcularPersiana(page, 1);
    await expect(page.locator('#pers-bd-1')).toContainText('Medida acima do limite de fabricação (máx. 2,80 m)');
    expect(await dinheiro(page, '#ped-total-mat')).toBe(0);
    expect((await page.evaluate(() => pedidoDraft.ambientes[0])).calculado).toBe(false);
    await preencherPersiana(page, 1, { larg: '1', alt: '3.5' });
    await calcularPersiana(page, 1);
    await expect(page.locator('#pers-bd-1')).toContainText('(máx. 3,00 m)');
    // salvar exige ambiente calculado
    await preencherCabecalho(page);
    await page.click('button:has-text("Salvar Pedido")');
    expect(await aviso(page)).toContain('ainda não calculado');
    await page.click('#sc-modal-ok');
    expect((await pedidos(page)).length).toBe(0);
    // corrigido, calcula e salva
    await preencherPersiana(page, 1, { alt: '3' });
    await calcularPersiana(page, 1);
    await expect(page.locator('#pers-bd-1')).not.toContainText('Medida acima');
    expect(await dinheiro(page, '#ped-total-mat')).toBe(180);
});

test('medidas e quantidade invalidas e produto nao escolhido aparecem como erro', async ({ page }) => {
    await abrir(page);
    await virarPersiana(page, 1);
    await calcularPersiana(page, 1);
    const bd = page.locator('#pers-bd-1');
    await expect(bd).toContainText('Selecione o produto');
    await expect(bd).toContainText('Informe a largura');
    await expect(bd).toContainText('Informe a altura');
    await preencherPersiana(page, 1, { produto: 51, larg: '0', alt: '-1', qtd: '0' });
    await calcularPersiana(page, 1);
    await expect(bd).toContainText('largura (maior que zero)');
    await expect(bd).toContainText('altura (maior que zero)');
    await expect(bd).toContainText('quantidade');
});

test('mexer nas medidas depois de calcular invalida o valor e tira o total do pedido', async ({ page }) => {
    await abrir(page);
    await virarPersiana(page, 1);
    await preencherPersiana(page, 1, { produto: 52, larg: '1', alt: '1', qtd: '1' });
    await calcularPersiana(page, 1);
    expect(await dinheiro(page, '#ped-total-mat')).toBe(100);
    await preencherPersiana(page, 1, { qtd: '2' });
    expect(await dinheiro(page, '#ped-total-mat')).toBe(0);
    await expect(page.locator('#pers-bd-1')).toBeEmpty();
    await calcularPersiana(page, 1);
    expect(await dinheiro(page, '#ped-total-mat')).toBe(200);
});

test('trocar Cortina/Persiana zera o calculo do ambiente e o cortina guardada volta', async ({ page }) => {
    await abrir(page);
    await calcularCortina(page, 1);
    expect(await dinheiro(page, '#ped-total-mat')).toBe(550);
    await virarPersiana(page, 1);
    expect(await dinheiro(page, '#ped-total-mat')).toBe(0);
    await page.selectOption('#a-tipo-1', 'cortina');
    await expect(page.locator('#a-tecido-1-0')).toHaveValue('1');
    await expect(page.locator('#a-larg-1')).toHaveValue('2');
    expect(await dinheiro(page, '#ped-total-mat')).toBe(0);     // precisa calcular de novo
});

// --- Pedido antigo ---------------------------------------------------------

test('pedido antigo (sem produto_tipo) abre como cortina, com os mesmos campos e valores', async ({ page }) => {
    await abrirEdicao(page, 777, { sc_ped: [PED_ANTIGO] });
    await expect(page.locator('#a-tipo-1')).toHaveValue('cortina');
    await expect(page.locator('#a-amb-1')).toHaveValue('Sala');
    await expect(page.locator('#a-abertura-1')).toHaveValue('C');
    await expect(page.locator('#a-local-1')).toHaveValue('Teto');
    await expect(page.locator('#a-larg-1')).toHaveValue('2');
    await expect(page.locator('#a-alt-1')).toHaveValue('2.6');
    await expect(page.locator('#a-tecido-1-0')).toHaveValue('1');
    await expect(page.locator('#t-prega-1-0')).toHaveValue('Wave Botao');
    await expect(page.locator('#t-fator-1-0')).toHaveValue('2.0');
    await expect(page.locator('input[name="a-acion-1"][value="com"]')).toBeChecked();
    await expect(page.locator('#a-acion-alt-1')).toHaveValue('1.2');
    await expect(page.locator('#a-pers-prod-1')).toHaveCount(0);
    await expect(page.locator('#amb-card-1')).toContainText('Consumo total');
    expect(await dinheiro(page, '#ped-total-mat')).toBe(550);
    // a imagem e o desenho de cortina de sempre (com a prega), nao a imagem da persiana
    const src = await page.locator('#img-abertura-1').getAttribute('src');
    expect(src).not.toBe('images/Aberturas/AberturaC.svg');
    // o objeto do ambiente nao ganhou campos de persiana
    const a = await page.evaluate(() => pedidoDraft.ambientes[0]);
    expect(a.produto_tipo).toBeUndefined();
    expect(a.persiana).toBeUndefined();
    expect(a.tecidos.length).toBe(1);
    // salvar sem mexer: o ambiente antigo continua sem produto_tipo e com o mesmo valor
    await page.click('button:has-text("Salvar Pedido")');
    await page.waitForURL(/index\.html/);
    const [ped] = await pedidos(page);
    expect(ped.valor).toBe(550);
    expect(ped.ambientes[0].produto_tipo).toBeUndefined();
    expect(ped.ambientes[0].persiana).toBeUndefined();
    expect(ped.ambientes[0].tecidos[0]).toMatchObject({ tecidoId: 1, prega: 'Wave Botao', fator: 2, total_material: 550 });
});

test('normalizarAmbientes: persiana fica como foi gravada; cortina e pedido legado seguem iguais', async ({ page }) => {
    await abrir(page);
    const r = await page.evaluate(() => {
        const pers = { id: 2, produto_tipo: 'persiana', calculado: true, amb: 'X', tecidos: [], total_material: 50, persiana: { total: 50 } };
        const cort = { id: 1, calculado: true, amb: 'Y', prega: 'Franzido', tecidos: [{ tecidoId: 1, total_material: 10 }] };
        const antigo = normalizarAmbientes({ ambientes: [pers, cort] });
        const legado = normalizarAmbientes({ ambientes: [{ id: 1, amb: 'Z', tecidoId: 1, tecidoNome: 'T', total_material: 7 }] });
        return { antigo, legado };
    });
    expect(r.antigo[0]).toEqual({ id: 2, produto_tipo: 'persiana', calculado: true, amb: 'X', tecidos: [], total_material: 50, persiana: { total: 50 } });
    expect(r.antigo[1].tecidos[0]).toMatchObject({ tecidoId: 1, prega: 'Franzido', fator: 2.5, bainha_cm: 15, total_material: 10 });
    expect(r.legado[0].tecidos.length).toBe(1);
    expect(r.legado[0].tecidos[0]).toMatchObject({ tecidoId: 1, total_material: 7 });
});

// --- Nada quebra por causa do ambiente de persiana -------------------------

test('galeria do pedido ignora o ambiente de persiana (so oferece tecidos)', async ({ page }) => {
    const erros = [];
    page.on('pageerror', e => erros.push(e.message));
    await abrir(page);
    await page.click('button:has-text("+ Adicionar Ambiente")');
    await virarPersiana(page, 2);
    await page.evaluate(() => abrirGaleriaPedido(1, 0));
    await expect(page.locator('#galped')).toBeVisible();
    expect(await page.locator('#galped-alvo option').count()).toBe(1);
    await page.evaluate(() => fecharGaleriaPedido());
    // so persiana: abre sem erro e avisa
    await page.selectOption('#a-tipo-1', 'persiana');
    await page.evaluate(() => abrirGaleriaPedido(1, 0));
    await expect(page.locator('#galped')).toBeVisible();
    expect(erros).toEqual([]);
});

test('proposta, OS, kanban e NFS-e nao quebram com ambiente de persiana (a 4b os completa)', async ({ page }) => {
    const erros = [];
    page.on('pageerror', e => erros.push(e.message));
    const ped = { ...PED_ANTIGO, id: 778, status: 'Aguardando Tecido',
        ambientes: [PED_ANTIGO.ambientes[0], { id: 2, produto_tipo: 'persiana', calculado: true, amb: 'Quarto', abertura: 'B', local_instalacao: 'Parede', largura: 1.2, altura: 0.9, tecidos: [], total_material: 129.6,
            persiana: { persianaId: 51, nome: 'ROLO BLACKOUT', modelo: 'Rolô', abertura: 'B', local_instalacao: 'Parede', largura: 1.2, altura: 0.9, quantidade: 2, area_real: 1.08, area_faturavel: 1.08, preco_m2: 60, valor_unit: 64.8, total: 129.6 } }],
        total_material: 679.6, valor: 679.6 };
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({}, SEED, { sc_ped: [ped] }));
    await page.goto(BASE + '/pcp.html');
    await expect(page.locator('#kanban-board')).toContainText('Cli Teste');
    const r = await page.evaluate(() => {
        const p = db.pedidos[0], c = db.clientes[0];
        return { os: _htmlOS(p, c).length, proposta: _htmlProposta(p, c, 15).length,
            ambientes: normalizarAmbientes(p).length,
            custo: FinanceiroCore.custoSnapshotPedido({ ...p, ambientes: normalizarAmbientes(p) }, { catalogo: db.catalogo, materiais: db.materiais, kits: db.kits }).total };
    });
    expect(r.os).toBeGreaterThan(100);
    expect(r.proposta).toBeGreaterThan(100);
    expect(r.ambientes).toBe(2);
    expect(r.custo).toBeCloseTo(330, 2);   // so o tecido (5.5 m x 60); a persiana entra na 4b
    expect(erros).toEqual([]);
});
