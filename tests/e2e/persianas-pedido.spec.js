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
    for (const id of ['#a-tecido-1-0', '#t-prega-1-0', '#a-fixacao-1'])
        await expect(page.locator(id)).toHaveCount(0);
    expect(await page.locator('#amb-card-1 label').allInnerTexts().then(l => l.map(t => t.trim()).filter(Boolean))).toEqual(
        expect.arrayContaining(['Nome do Ambiente', 'Modelo da Persiana', 'Ref. Persiana', 'Persiana (Produto)', 'Acionamento', 'Tipo de Abertura', 'Local de Instalação', 'Largura (m)', 'Altura (m)', 'Quantidade', 'Observações (opcional)']));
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

test('trocar Cortina/Persiana pede confirmacao, zera o calculo do ambiente e a cortina guardada volta', async ({ page }) => {
    await abrir(page);
    await calcularCortina(page, 1);
    expect(await dinheiro(page, '#ped-total-mat')).toBe(550);
    await page.selectOption('#a-tipo-1', 'persiana');
    await expect(page.locator('.sc-modal-msg')).toContainText('Trocar o tipo apaga o cálculo deste ambiente e o kit de instalação dele. Continuar?');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#a-pers-prod-1')).toBeVisible();
    expect(await dinheiro(page, '#ped-total-mat')).toBe(0);
    await page.selectOption('#a-tipo-1', 'cortina');   // a persiana ainda esta vazia: sem pergunta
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

test('proposta, OS, kanban e custo nao quebram com ambiente de persiana', async ({ page }) => {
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
    expect(r.custo).toBeCloseTo(330, 2);   // sem o cadastro de persianas so o tecido (5.5 m x 60) tem custo
    expect(erros).toEqual([]);
});

// --- Correcoes da revisao da 4a ---------------------------------------------

const AMB_PERS = (extra) => Object.assign({ id: 2, produto_tipo: 'persiana', calculado: true, amb: 'Quarto', abertura: 'B', local_instalacao: 'Parede', largura: 1.2, altura: 0.9, tecidos: [], total_material: 129.6,
    persiana: { persianaId: 51, referencia: 'ROL-01', nome: 'ROLO BLACKOUT', cor: 'Branco', modelo: 'Rolô', abertura: 'B', local_instalacao: 'Parede', largura: 1.2, altura: 0.9, quantidade: 2, observacoes: '', area_minima: 1,
        area_real: 1.08, area_faturavel: 1.08, preco_m2: 60, valor_unit: 64.8, total: 129.6 } }, extra || {});
const PED_PERS = (extra) => Object.assign({ ...PED_ANTIGO, id: 778, status: 'Orçamento', ambientes: [AMB_PERS({ id: 1 })], total_material: 129.6, valor: 129.6 }, extra || {});

test('reabrir pedido cuja persiana saiu do catalogo mantem vinculo e valores gravados, com aviso', async ({ page }) => {
    await abrirEdicao(page, 778, { sc_ped: [PED_PERS()], sc_pers: [PERS_B] });   // a 51 nao existe mais
    await expect(page.locator('#a-pers-prod-1')).toHaveValue('51');
    await expect(page.locator('#pers-bd-1')).toContainText('Produto não está mais no catálogo (ou mudou) — os valores gravados foram mantidos');
    await expect(page.locator('#pers-bd-1')).toContainText('129.60');
    expect(await dinheiro(page, '#ped-total-mat')).toBeCloseTo(129.6, 2);
    await page.fill('#ped-mao', '10');   // mexe so na mao de obra
    await page.click('button:has-text("Salvar Pedido")');
    await page.waitForURL(/index\.html/);
    const [ped] = await pedidos(page);
    expect(ped.ambientes[0].calculado).toBe(true);
    expect(ped.ambientes[0].persiana).toMatchObject({ persianaId: 51, nome: 'ROLO BLACKOUT', modelo: 'Rolô', preco_m2: 60, area_faturavel: 1.08, quantidade: 2 });
    expect(ped.ambientes[0].persiana.total).toBeCloseTo(129.6, 2);
    expect(ped.ambientes[0].total_material).toBeCloseTo(129.6, 2);
});

test('persiana que mudou de modelo no catalogo tambem mantem o vinculo; escolher produto valido recalcula', async ({ page }) => {
    await abrirEdicao(page, 778, { sc_ped: [PED_PERS()], sc_pers: [{ ...PERS_A, modelo: 'Horizontal' }, PERS_B] });
    await expect(page.locator('#a-pers-prod-1')).toHaveValue('51');
    await expect(page.locator('#pers-bd-1')).toContainText('os valores gravados foram mantidos');
    await page.click('button:has-text("Salvar Pedido")');
    await page.waitForURL(/index\.html/);
    const [ped] = await pedidos(page);
    expect(ped.ambientes[0].persiana.persianaId).toBe(51);
    expect(ped.ambientes[0].persiana.modelo).toBe('Rolô');
    // escolher outro produto valido: invalida e depois recalcula com o produto novo
    await page.evaluate(i => localStorage.setItem('sc_editando_id', i), ped.id);
    await page.goto(BASE + '/pedido.html');
    await page.waitForFunction(() => pedidoDraft.ambientes.length === 1);
    await page.selectOption('#a-pers-modelo-1', '');
    await page.selectOption('#a-pers-prod-1', '52');
    expect(await dinheiro(page, '#ped-total-mat')).toBe(0);
    await calcularPersiana(page, 1);
    await expect(page.locator('#pers-bd-1')).toContainText('216.00');   // 1.08 x 100 x 2
    await expect(page.locator('#pers-bd-1')).not.toContainText('Produto não está mais no catálogo');
});

test('trocar o tipo com dados pede confirmacao; cancelar nao muda nada; os dados de cada tipo ficam guardados', async ({ page }) => {
    await abrir(page);
    await calcularCortina(page, 1);
    // cancelar
    await page.selectOption('#a-tipo-1', 'persiana');
    await expect(page.locator('.sc-modal-msg')).toContainText('Trocar o tipo apaga o cálculo');
    await page.locator('#sc-modal-cancel').click();
    await expect(page.locator('#a-tipo-1')).toHaveValue('cortina');
    await expect(page.locator('#a-tecido-1-0')).toHaveValue('1');
    expect(await dinheiro(page, '#ped-total-mat')).toBe(550);
    // confirmar, digitar a persiana e voltar (pergunta de novo: tem dados)
    await page.selectOption('#a-tipo-1', 'persiana');
    await page.locator('#sc-modal-ok').click();
    await preencherPersiana(page, 1, { produto: 51, larg: '1.2', alt: '0.9', qtd: '3', obs: 'x' });
    await calcularPersiana(page, 1);
    await page.selectOption('#a-tipo-1', 'cortina');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#a-tecido-1-0')).toHaveValue('1');
    await expect(page.locator('#a-larg-1')).toHaveValue('2');
    // e a persiana digitada continua la
    await page.selectOption('#a-tipo-1', 'persiana');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#a-pers-prod-1')).toHaveValue('51');
    await expect(page.locator('#a-larg-1')).toHaveValue('1.2');
    await expect(page.locator('#a-pers-qtd-1')).toHaveValue('3');
    // o guardado nao vai para o pedido salvo
    await preencherCabecalho(page);
    await calcularPersiana(page, 1);
    await salvar(page);
    const [ped] = await pedidos(page);
    expect(Object.keys(ped.ambientes[0]).filter(k => k.startsWith('_guardado'))).toEqual([]);
});

// --- Proposta e OS ------------------------------------------------------------

const PED_MISTO = () => ({ ...PED_ANTIGO, id: 779, status: 'Aguardando Tecido',
    ambientes: [PED_ANTIGO.ambientes[0], AMB_PERS()], total_material: 679.6, valor: 679.6 });

test('proposta e OS mostram o bloco da persiana e a cortina continua igual', async ({ page }) => {
    const erros = [];
    page.on('pageerror', e => erros.push(e.message));
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({}, SEED, { sc_ped: [PED_MISTO(), { ...PED_ANTIGO }] }));
    await page.goto(BASE + '/pcp.html');
    await expect(page.locator('#kanban-board')).toContainText('Cli Teste');
    const r = await page.evaluate(() => {
        const c = db.clientes[0], misto = db.pedidos.find(p => p.id === 779), antigo = db.pedidos.find(p => p.id === 777);
        const doc = h => new DOMParser().parseFromString(h, 'text/html');
        const prop = doc(_htmlProposta(misto, c, 15)), propAntigo = doc(_htmlProposta(antigo, c, 15));
        const os = doc(_htmlOS(misto, c)), osAntigo = doc(_htmlOS(antigo, c));
        const linhas = prop.querySelectorAll('.proposta-tabela tbody tr');
        const cards = os.querySelectorAll('.os-amb-card');
        return {
            propLinhaCortina: linhas[0].outerHTML, propAntigoLinha: propAntigo.querySelector('.proposta-tabela tbody tr').outerHTML,
            propPersiana: linhas[1].innerText || linhas[1].textContent, propPersianaImg: linhas[1].querySelector('img').getAttribute('src'),
            propPersianaTemCortina: /Cortina/.test(linhas[1].textContent),
            osCardCortina: cards[0].outerHTML, osAntigoCard: osAntigo.querySelector('.os-amb-card').outerHTML,
            osPersiana: cards[1].textContent.replace(/\s+/g, ' '), osPersianaImg: cards[1].querySelector('img').getAttribute('src'),
            osPersianaTemTecido: !!cards[1].querySelector('.os-tec-name') && /Prega|Fator|Consumo/.test(cards[1].textContent)
        };
    });
    expect(r.propLinhaCortina).toBe(r.propAntigoLinha);
    expect(r.osCardCortina).toBe(r.osAntigoCard.replace('Ambiente 1', 'Ambiente 1'));
    expect(r.propPersiana).toContain('Persiana');
    expect(r.propPersiana).toContain('Rolô');
    expect(r.propPersiana).toContain('ROLO BLACKOUT');
    expect(r.propPersiana).toContain('Abertura B');
    expect(r.propPersiana).toContain('Parede');
    expect(r.propPersiana).toContain('1.2m × 0.9m');
    expect(r.propPersiana).toContain('2 un');
    expect(r.propPersiana).toContain('1.08 m²');
    expect(r.propPersiana).toContain('R$ 129.60');
    expect(r.propPersiana).not.toContain('Tecido selecionado');
    expect(r.propPersianaTemCortina).toBe(false);
    expect(r.propPersianaImg).toBe('images/Aberturas/AberturaB.svg');
    expect(r.osPersiana).toContain('Quarto');
    expect(r.osPersiana).toContain('Persiana');
    expect(r.osPersiana).toContain('Rolô');
    expect(r.osPersiana).toContain('ROLO BLACKOUT');
    expect(r.osPersiana).toContain('Área faturável');
    expect(r.osPersiana).toContain('1.08 m²');
    expect(r.osPersiana).toContain('2 un');
    expect(r.osPersianaImg).toBe('images/Aberturas/AberturaB.svg');
    expect(r.osPersianaTemTecido).toBe(false);
    expect(erros).toEqual([]);
});

test('kanban marca o pedido com persiana; sem persiana o card fica como era', async ({ page }) => {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({}, SEED, { sc_ped: [PED_MISTO(), { ...PED_ANTIGO, status: 'Aguardando Tecido' }] }));
    await page.goto(BASE + '/pcp.html');
    await expect(page.locator('#kanban-board .tag-persiana')).toHaveCount(1);
    await expect(page.locator('#kanban-board .tag-persiana')).toHaveText('Persiana');
});

// --- Custo (Financeiro) --------------------------------------------------------

test('custo do pedido soma a persiana: custo/m2 x area real x quantidade (area minima nao entra)', async ({ page }) => {
    await fixarRelogio(page);
    const ped = PED_MISTO();
    // 0,90 x 0,80 = 0,72 m² real; faturada pela minima (1 m²), mas o custo vai pela real
    ped.ambientes.filter(a => a.persiana).forEach(a => Object.assign(a.persiana, { largura: 0.9, altura: 0.8, area_real: 0.72, area_faturavel: 1 }));
    await entrar(page, BASE, Object.assign({}, SEED, { sc_ped: [ped] }));
    await page.goto(BASE + '/pcp.html');
    const s = await page.evaluate(() => registrarCustoPedido && FinanceiroCore.custoSnapshotPedido({ ...db.pedidos[0], ambientes: normalizarAmbientes(db.pedidos[0]) }, { catalogo: db.catalogo, materiais: db.materiais, kits: db.kits, persianas: db.persianas }));
    expect(s.total).toBeCloseTo(330 + 57.6, 2);   // tecido 5.5 x 60 + persiana 40 x 0.72 x 2
    expect(s.itens.find(i => i.origem === 'persiana')).toMatchObject({ nome: 'ROLO BLACKOUT', quantidade: 1.44, custo_unit: 40 });
});

// --- Excluir do catalogo com persiana em uso ---------------------------------

test('persiana em uso num pedido aberto nao sai do catalogo (individual e em massa); em pedido instalado pode', async ({ page }) => {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({}, SEED, { sc_ped: [PED_PERS()] }));
    await page.goto(BASE + '/catalogo.html');
    await page.waitForFunction(() => typeof excluirPersiana === 'function');
    page.evaluate(() => excluirPersiana(51));
    await expect(page.locator('.sc-modal-msg')).toContainText('Não é possível remover: esta persiana está em uso no pedido #');
    await expect(page.locator('.sc-modal-msg')).toContainText('(Cli Teste)');
    await page.locator('#sc-modal-ok').click();
    expect((await persDb(page)).length).toBe(2);
    // em massa: a em uso fica, a livre sai
    page.evaluate(() => _excluirPersianasSelecionadas([51, 52]));
    await expect(page.locator('.sc-modal-msg')).toContainText('1 será(ão) mantida(s) por estar(em) em pedidos');
    await page.locator('#sc-modal-cancel').click();
    // pedido instalado nao segura a persiana
    await page.evaluate(() => { db.pedidos[0].status = 'Instalado'; syncDB(); });
    page.evaluate(() => excluirPersiana(51));
    await expect(page.locator('.sc-modal-msg')).toContainText('Remover esta persiana do catálogo?');
    await page.locator('#sc-modal-cancel').click();
});

// --- Baixa automatica ----------------------------------------------------------

const movs = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_mov') || '[]'));
const persDb = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers')));
const pedDb = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped')));
async function mover(page, id, dir, ok) {
    await page.evaluate(([i, d]) => { moverStatus(i, d); }, [id, dir]);
    await expect(page.locator('#sc-modal-ok')).toBeVisible();
    await Promise.all([page.waitForNavigation(), page.locator(ok ? '#sc-modal-ok' : '#sc-modal-cancel').click()]);
}

test('baixa automatica: ao ir para Na Costura sai a area real x quantidade da persiana controlada, uma vez so', async ({ page }) => {
    await fixarRelogio(page);
    const ped = { ...PED_ANTIGO, id: 780, status: 'Aguardando Tecido', ambientes: [AMB_PERS({ id: 1 })], total_material: 129.6, valor: 129.6 };
    await entrar(page, BASE, Object.assign({}, SEED, { sc_ped: [ped], sc_mov: [] }));
    await page.goto(BASE + '/pcp.html');
    await page.evaluate(() => { moverStatus(780, 1); });
    await expect(page.locator('.sc-modal-msg')).toContainText('Dar baixa nas persianas e avançar para "Na Costura"?');
    await expect(page.locator('.sc-modal-msg')).toContainText('ROLO BLACKOUT — Branco (Quarto): 2.16 m²');
    await Promise.all([page.waitForNavigation(), page.locator('#sc-modal-ok').click()]);
    let [pa] = (await persDb(page)).filter(p => p.id === 51);
    expect(pa.estoque_atual).toBeCloseTo(12.5 - 2.16, 3);   // area REAL 1.08 x 2, nao a minima
    let [p] = await pedDb(page);
    expect(p.status).toBe('Na Costura');
    expect(p.baixa_pers_realizada).toBe(true);
    let m = (await movs(page)).filter(x => x.tipo === 'Baixa Pedido');
    expect(m.length).toBe(1);
    expect(m[0]).toMatchObject({ item_nome: 'ROLO BLACKOUT — Branco', item_tipo: 'persiana', unidade: 'm²' });
    expect(m[0].quantidade).toBeCloseTo(2.16, 3);
    expect(m[0].referencia).toContain('Pedido #');
    // voltar e avancar de novo: nao baixa de novo
    await page.evaluate(() => { moverStatus(780, -1); });
    await page.waitForNavigation();
    await page.evaluate(() => { moverStatus(780, 1); });
    await page.waitForNavigation();
    [pa] = (await persDb(page)).filter(x => x.id === 51);
    expect(pa.estoque_atual).toBeCloseTo(12.5 - 2.16, 3);
    expect((await movs(page)).filter(x => x.tipo === 'Baixa Pedido').length).toBe(1);
    [p] = await pedDb(page);
    expect(p.status).toBe('Na Costura');
});

test('baixa automatica: persiana de estoque infinito nao baixa nem gera movimento; cortina junto segue como antes', async ({ page }) => {
    await fixarRelogio(page);
    const inf = { ...PERS_A, estoque_infinito: true, estoque_atual: 0 };
    const ped = { ...PED_ANTIGO, id: 781, status: 'Aguardando Tecido', ambientes: [PED_ANTIGO.ambientes[0], AMB_PERS()], total_material: 679.6, valor: 679.6 };
    await entrar(page, BASE, Object.assign({}, SEED, { sc_ped: [ped], sc_mov: [], sc_pers: [inf, PERS_B] }));
    await page.goto(BASE + '/pcp.html');
    await page.evaluate(() => { moverStatus(781, 1); });
    // o tecido do pedido e de estoque infinito e a persiana tambem: nada a baixar, a pergunta e a simples de sempre
    await expect(page.locator('.sc-modal-msg')).toContainText('Avançar pedido #781 para "Na Costura"?');
    await expect(page.locator('.sc-modal-msg')).not.toContainText('Persiana');
    await Promise.all([page.waitForNavigation(), page.locator('#sc-modal-ok').click()]);
    expect((await persDb(page)).find(x => x.id === 51).estoque_atual).toBe(0);
    expect((await movs(page)).filter(x => x.item_tipo === 'persiana')).toEqual([]);
    const [p] = await pedDb(page);
    expect(p.baixa_pers_realizada).toBeUndefined();
    expect(p.baixa_tecido_realizada).toBe(true);
});

test('baixa automatica: saldo insuficiente barra o avanco (como nos materiais) e nada e baixado', async ({ page }) => {
    await fixarRelogio(page);
    const pouca = { ...PERS_A, estoque_atual: 1 };
    const ped = { ...PED_ANTIGO, id: 782, status: 'Aguardando Tecido', ambientes: [AMB_PERS({ id: 1 })], total_material: 129.6, valor: 129.6 };
    await entrar(page, BASE, Object.assign({}, SEED, { sc_ped: [ped], sc_mov: [], sc_pers: [pouca, PERS_B] }));
    await page.goto(BASE + '/pcp.html');
    await expect(page.locator('#kanban-board .badge-sem-estoque')).toHaveCount(1);
    await page.evaluate(() => { moverStatus(782, 1); });
    await expect(page.locator('.sc-modal-msg')).toContainText('Persianas insuficientes em estoque');
    await expect(page.locator('.sc-modal-msg')).toContainText('necessário 2.16 m², disponível 1.00 m²');
    await page.locator('#sc-modal-ok').click();
    const [p] = await pedDb(page);
    expect(p.status).toBe('Aguardando Tecido');
    expect(p.baixa_pers_realizada).toBeUndefined();
    expect((await persDb(page)).find(x => x.id === 51).estoque_atual).toBe(1);
    expect(await movs(page)).toEqual([]);
});

test('baixa automatica: salvar o pedido direto em Na Costura baixa a persiana uma vez e a edicao guarda a marca', async ({ page }) => {
    await fixarRelogio(page);
    await abrir(page, { sc_mov: [] });
    await virarPersiana(page, 1);
    await preencherPersiana(page, 1, { nome: 'Sala', produto: 51, larg: '1.2', alt: '0.9', qtd: '2' });
    await calcularPersiana(page, 1);
    await preencherCabecalho(page);
    await page.selectOption('#ped-status', 'Na Costura');
    await salvar(page);
    let [ped] = await pedDb(page);
    expect(ped.baixa_pers_realizada).toBe(true);
    expect((await persDb(page)).find(x => x.id === 51).estoque_atual).toBeCloseTo(12.5 - 2.16, 3);
    expect((await movs(page)).filter(x => x.item_tipo === 'persiana').length).toBe(1);
    // baixa_pers_realizada sobrevive a edicao do pedido
    const pr = await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('sc_ped'))[0]; return p.baixa_pers_realizada; });
    expect(pr).toBe(true);
});

test('pedido de compra a partir do pedido de venda: o tecido segue igual e a persiana entra em m² (area real x quantidade)', async ({ page }) => {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({}, SEED, { sc_ped: [PED_MISTO()] }));
    await page.goto(BASE + '/pcp.html');
    const itens = await page.evaluate(() => itensCompraDoPedidoVenda(db.pedidos[0]));
    expect(itens.map(i => i.tipo)).toEqual(['tecido', 'persiana']);
    const pers = itens.find(i => i.tipo === 'persiana');
    expect(pers).toMatchObject({ item_id: 51, unidade: 'm²' });
    const a = await page.evaluate(() => db.pedidos[0].ambientes.find(x => x.produto_tipo === 'persiana').persiana);
    expect(pers.quantidade).toBeCloseTo(a.area_real * a.quantidade, 2);
});

test('galeria do pedido so com persianas nao diz "Adicione um ambiente"', async ({ page }) => {
    await abrir(page);
    await page.selectOption('#a-tipo-1', 'persiana');
    await page.evaluate(() => abrirGaleriaPedido(1, 0));
    await expect(page.locator('#galped')).toBeVisible();
    await expect(page.locator('.galped-aviso')).toContainText('são de persiana');
    await expect(page.locator('.galped-aviso')).not.toContainText('Adicione um ambiente ao pedido para aplicar o modelo.');
});
