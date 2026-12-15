// Acessorios do modelo no pedido: "Calcular Consumo" lanca em Materiais e Acessorios as pecas do
// modelo da prega de cada tecido (rodizios, terminais, corda), somadas por material; suportes e ponteira
// vem do Material de Instalacao (uma vez por ambiente); o Trilho Motorizador usa a configuracao de Trilho Motorizado; ajustes manuais sobrevivem
// ao recalculo e "Refazer" os limpa; nada baixa do estoque ao calcular.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const fixarRelogio = page => page.clock.setFixedTime(new Date(2026, 11, 13, 9, 0, 0));
const ler = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);

const mat = (id, referencia, nome, unidade, preco) => ({ id, referencia, nome, unidade, preco: preco === undefined ? 10 : preco, preco_custo: 5, min_estoque: 0, estoque_atual: 100 });
const MATS = [
    mat(11, 'SUP-T1', 'SUPORTE TETO', 'un', 3),
    mat(12, 'SUP-P1', 'SUPORTE PAREDE', 'un', 4),
    mat(13, 'ROD-01', 'RODIZIO', 'un', 0.5),
    mat(14, 'TER-01', 'TERMINAL', 'un', 2),
    mat(15, 'ROS-01', 'ROSARIO', 'm', 6),
    mat(16, 'ROD-02', 'RODIZIO PESADO', 'un', 1),
    mat(17, 'BAR-01', 'BARRA DO KIT', 'un', 30),
    mat(18, 'TRI-01', 'TRILHO SUICO', 'm', 20),
    mat(19, 'PON-01', 'PONTEIRA', 'un', 2.5)
];
const TEC = [{ id: 1, referencia: 'TEC-1', nome: 'LINHO', preco: 50, largura_rolo: 2.8 }, { id: 2, referencia: 'TEC-2', nome: 'VOILE', preco: 40, largura_rolo: 2.8 }];
const KITS = [{ id: 905, referencia: 'FX-9', nome: 'Trilho Motorizador', fixacao: true, itens: [{ materialId: 17, nome: 'BARRA DO KIT', unidade: 'un', quantidade: 1, por_metro: false }] },
              { id: 906, referencia: 'FX-8', nome: 'Trilho Suíço Simples', fixacao: true, itens: [] }];
const CFG_WAVE = { suporte_teto_id: 11, suporte_parede_id: 12, rodizio_id: 13, terminal_id: 14, corda_id: 15, esp_rodizio_cm: 8, esp_suporte_cm: 60, usa_corda: true };
const CFG = {
    wave: CFG_WAVE,
    prega_americana: { suporte_teto_id: 11, suporte_parede_id: 12, rodizio_id: 13, terminal_id: 14, esp_rodizio_cm: 10, esp_suporte_cm: 100, usa_corda: false },
    trilho_motorizado: { suporte_teto_id: 11, suporte_parede_id: 12, rodizio_id: 16, terminal_id: 14, esp_rodizio_cm: 20, esp_suporte_cm: 50, usa_corda: false }
};

const CFG_COM_INST = Object.assign({}, CFG, { instalacao: { 906: { produto_id: 18, suporte_teto_id: 11, suporte_parede_id: 12, ponteira_id: 19, esp_suporte_cm: 60 } } });

async function abrir(page, extras) {
    await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({ sc_mat: MATS, sc_cat: TEC, sc_kits: [], sc_est: [], sc_mov: [], sc_modelos_cortina: CFG, sc_vend: [{ id: 1, nome: 'Ana', comissao_pct: 5 }], sc_cli: [{ id: 9, nome: 'Cli Teste' }] }, extras || {}));
    await page.goto(BASE + '/pedido.html');
}
// Linhas do pedido { 'material|origem': quantidade }
const linhas = page => page.evaluate(() => {
    const r = {};
    pedidoDraft.itens.forEach(i => { r[i.materialId + '|' + (i.origem || 'manual')] = i.quantidade; });
    return r;
});
async function calcular(page, { prega = 'Wave Botao', larg = 3, local = 'Parede', fixacao = '' } = {}) {
    if (fixacao) await page.selectOption('#a-fixacao-1', fixacao);
    await page.selectOption('#a-local-1', local);
    await page.fill('#a-larg-1', String(larg));
    await page.locator('#a-larg-1').dispatchEvent('change');
    await page.fill('#a-alt-1', '2.5');
    await page.selectOption('#a-tecido-1-0', '1');
    await page.selectOption('#t-prega-1-0', prega);
    await page.click('button:has-text("Calcular Consumo")');
    await expect(page.locator('.breakdown-box').first()).toBeVisible();
}
// Linhas de instalacao { materialId: quantidade }
const inst = page => page.evaluate(() => { const r = {}; pedidoDraft.itens.filter(i => i.origem === 'instalacao').forEach(i => { r[i.materialId] = i.quantidade; }); return r; });
const linhaTr = (page, nome) => page.locator('#tb-itens-pedido tr', { hasText: nome });

test('Wave 3,00 m: 39 rodizios, 2 terminais, 3,04 m de corda', async ({ page }) => {
    await abrir(page);
    await calcular(page);
    expect(await linhas(page)).toEqual({ '13|modelo': 39, '14|modelo': 2, '15|modelo': 3.04 });
    // linha na tabela: selo "modelo", preco de venda do material, subtotal
    const rod = linhaTr(page, 'RODIZIO').first();
    await expect(rod.locator('.kit-selo')).toHaveText('modelo');
    await expect(rod.locator('input')).toHaveValue('39');
    await expect(rod).toContainText('R$ 0.50');
    await expect(rod).toContainText('R$ 19.50');
    await expect(linhaTr(page, 'ROSARIO')).toContainText('R$ 18.24');
    // nenhuma baixa ao calcular
    const mats = await ler(page, 'sc_mat');
    expect(mats.map(m => m.estoque_atual)).toEqual(MATS.map(() => 100));
    expect(await ler(page, 'sc_mov')).toEqual([]);
});

test('trocar a instalacao para Teto: so o suporte do Material de Instalacao muda (sem precisar recalcular)', async ({ page }) => {
    await abrir(page, { sc_kits: KITS, sc_modelos_cortina: CFG_COM_INST });
    await calcular(page, { fixacao: '906' });
    expect(await inst(page)).toEqual({ 18: 3, 12: 6, 19: 2 });
    await page.selectOption('#a-local-1', 'Teto');
    expect(await inst(page)).toEqual({ 18: 3, 11: 6, 19: 2 });
    await page.click('button:has-text("Calcular Consumo")');
    expect(await inst(page)).toEqual({ 18: 3, 11: 6, 19: 2 });
});

test('cortina dupla (2 tecidos) na parede: trilho 3, suporte de parede 6 e ponteira 2, uma vez por ambiente, com preco do estoque', async ({ page }) => {
    await abrir(page, { sc_kits: KITS, sc_modelos_cortina: CFG_COM_INST });
    await page.evaluate(() => adicionarTecidoAoAmbiente(1));
    await page.selectOption('#a-fixacao-1', '906');
    await page.fill('#a-larg-1', '3');
    await page.locator('#a-larg-1').dispatchEvent('change');
    await page.fill('#a-alt-1', '2.5');
    await page.selectOption('#a-tecido-1-0', '1');
    await page.selectOption('#t-prega-1-0', 'Wave Botao');
    await page.selectOption('#a-tecido-1-1', '2');
    await page.selectOption('#t-prega-1-1', 'Americana');
    await page.click('button:has-text("Calcular Consumo")');
    await expect(page.locator('.breakdown-box').first()).toBeVisible();
    expect(await inst(page)).toEqual({ 18: 3, 12: 6, 19: 2 });
    await expect(linhaTr(page, 'TRILHO SUICO')).toContainText('R$ 60.00');
    await expect(linhaTr(page, 'SUPORTE PAREDE')).toContainText('R$ 24.00');
    await expect(linhaTr(page, 'PONTEIRA')).toContainText('R$ 5.00');
});

test('suporte gravado no modelo (versao antiga) nao entra no pedido', async ({ page }) => {
    await abrir(page);
    await calcular(page);
    const r = await linhas(page);
    expect(r['11|modelo']).toBeUndefined();
    expect(r['12|modelo']).toBeUndefined();
});

test('editar a ponteira para 4 no pedido sobrevive ao recalculo', async ({ page }) => {
    await abrir(page, { sc_kits: KITS, sc_modelos_cortina: CFG_COM_INST });
    await calcular(page, { fixacao: '906' });
    await linhaTr(page, 'PONTEIRA').locator('input').fill('4');
    await linhaTr(page, 'PONTEIRA').locator('input').dispatchEvent('change');
    expect((await inst(page))[19]).toBe(4);
    await page.click('button:has-text("Calcular Consumo")');
    expect((await inst(page))[19]).toBe(4);
});

test('mudar a largura de um ambiente calculado refaz as linhas', async ({ page }) => {
    await abrir(page);
    await calcular(page);
    await page.fill('#a-larg-1', '1.2');
    await page.locator('#a-larg-1').dispatchEvent('change');
    // 1,20 m: rodizios 15+1 = 16; corda 15 x 8 = 1,20 m
    expect(await linhas(page)).toEqual({ '13|modelo': 16, '14|modelo': 2, '15|modelo': 1.2 });
});

test('trocar a prega de um ambiente calculado troca o modelo', async ({ page }) => {
    await abrir(page);
    await calcular(page);
    await page.selectOption('#t-prega-1-0', 'Americana');
    // Prega Americana: rodizios a cada 10 cm = 31, 2 terminais, sem corda
    expect(await linhas(page)).toEqual({ '13|modelo': 31, '14|modelo': 2 });
});

test('duas camadas (Wave + Prega Americana): dois conjuntos somados por material', async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => adicionarTecidoAoAmbiente(1));
    await page.fill('#a-larg-1', '3');
    await page.locator('#a-larg-1').dispatchEvent('change');
    await page.fill('#a-alt-1', '2.5');
    await page.selectOption('#a-tecido-1-0', '1');
    await page.selectOption('#t-prega-1-0', 'Wave Botao');
    await page.selectOption('#a-tecido-1-1', '2');
    await page.selectOption('#t-prega-1-1', 'Americana');
    await page.click('button:has-text("Calcular Consumo")');
    await expect(page.locator('.breakdown-box').first()).toBeVisible();
    // rodizio 39 + 31; terminal 2 + 2; corda so da Wave
    expect(await linhas(page)).toEqual({ '13|modelo': 70, '14|modelo': 4, '15|modelo': 3.04 });
    // um unico lancamento por material
    expect(await page.locator('#tb-itens-pedido tr').count()).toBe(3);
});

test('Trilho Motorizador no Material de Instalacao: vale a configuracao de Trilho Motorizado; o kit continua', async ({ page }) => {
    await abrir(page, { sc_kits: KITS });
    await calcular(page, { fixacao: '905' });
    // 3,00 m: rodizio pesado 300/20 = 15 + 1 = 16; 2 terminais; sem corda; barra do kit
    expect(await linhas(page)).toEqual({ '17|fixacao': 1, '16|modelo': 16, '14|modelo': 2 });
    // outro kit de fixacao volta para o modelo da prega
    await page.selectOption('#a-fixacao-1', '906');
    expect(await linhas(page)).toEqual({ '13|modelo': 39, '14|modelo': 2, '15|modelo': 3.04 });
});

test('editar a quantidade sobrevive ao recalculo; excluir nao volta; Refazer restaura', async ({ page }) => {
    await abrir(page);
    await calcular(page);
    await expect(page.locator('#ped-modelo-refazer')).toBeVisible();
    // edita os terminais para 4
    await linhaTr(page, 'TERMINAL').locator('input').fill('4');
    await linhaTr(page, 'TERMINAL').locator('input').dispatchEvent('change');
    // exclui a corda
    await linhaTr(page, 'ROSARIO').locator('button').click();
    expect(await linhas(page)).toEqual({ '13|modelo': 39, '14|modelo': 4 });
    expect(await page.evaluate(() => pedidoDraft.modelo_ajustes)).toEqual({ 14: { qtd: 4 }, 15: { removido: true } });
    // recalcular (e mudar a largura) respeita os ajustes
    await page.click('button:has-text("Calcular Consumo")');
    expect(await linhas(page)).toEqual({ '13|modelo': 39, '14|modelo': 4 });
    await page.fill('#a-larg-1', '1.2');
    await page.locator('#a-larg-1').dispatchEvent('change');
    expect(await linhas(page)).toEqual({ '13|modelo': 16, '14|modelo': 4 });
    // a configuracao do modelo nunca muda pelo pedido
    expect((await ler(page, 'sc_modelos_cortina')).wave).toEqual(CFG_WAVE);
    // Refazer
    await page.click('#ped-modelo-refazer button');
    expect(await linhas(page)).toEqual({ '13|modelo': 16, '14|modelo': 2, '15|modelo': 1.2 });
    expect(await page.evaluate(() => pedidoDraft.modelo_ajustes)).toEqual({});
});

test('linhas manuais e de fixacao nao sao tocadas; avulso do mesmo material nao se mistura com o do modelo', async ({ page }) => {
    await abrir(page, { sc_kits: KITS });
    await page.evaluate(() => { document.getElementById('ped-item-mat').value = '13'; document.getElementById('ped-item-qtd').value = '5'; adicionarItemPedido(); });
    await calcular(page, { fixacao: '905' });
    expect(await linhas(page)).toEqual({ '13|manual': 5, '17|fixacao': 1, '16|modelo': 16, '14|modelo': 2 });
    // o avulso do mesmo material do modelo vira linha propria
    await page.selectOption('#a-fixacao-1', '906');
    await page.evaluate(() => { document.getElementById('ped-item-mat').value = '13'; document.getElementById('ped-item-qtd').value = '2'; adicionarItemPedido(); });
    expect(await linhas(page)).toEqual({ '13|manual': 7, '13|modelo': 39, '14|modelo': 2, '15|modelo': 3.04 });
});

test('sem configuracao (ou peca vazia) nada entra e o pedido fica como antes', async ({ page }) => {
    await abrir(page, { sc_modelos_cortina: {} });
    await calcular(page);
    expect(await linhas(page)).toEqual({});
    await expect(page.locator('#ped-modelo-refazer')).toBeHidden();
    await expect(page.locator('#tb-itens-pedido')).toContainText('Nenhum item adicionado');
});

test('corda em unidade que nao e m/cm leva aviso na linha', async ({ page }) => {
    await abrir(page, { sc_mat: MATS.map(m => m.id === 15 ? { ...m, unidade: 'rolo' } : m) });
    await calcular(page);
    await expect(linhaTr(page, 'ROSARIO')).toContainText('unidade da corda não é m/cm — confira');
});

test('salvar guarda as linhas e os ajustes; reabrir o pedido mantem tudo e a baixa continua levando os itens', async ({ page }) => {
    await abrir(page);
    await calcular(page);
    await linhaTr(page, 'TERMINAL').locator('input').fill('4');
    await linhaTr(page, 'TERMINAL').locator('input').dispatchEvent('change');
    await linhaTr(page, 'ROSARIO').locator('button').click();
    await page.fill('#ped-cliente-busca', 'Cli Teste');
    await page.evaluate(() => filtrarClientes());
    await page.selectOption('#ped-cliente', '9');
    await page.selectOption('#ped-vendedor', '1');
    await page.evaluate(() => { document.getElementById('ped-desconto').value = 0; salvarPedido(); });
    await page.waitForURL(/index\.html/);
    const [p] = await ler(page, 'sc_ped');
    expect(p.modelo_ajustes).toEqual({ 14: { qtd: 4 }, 15: { removido: true } });
    expect(p.itens.map(i => [i.materialId, i.quantidade, i.origem])).toEqual([[13, 39, 'modelo'], [14, 4, 'modelo']]);
    // reabre para editar: os ajustes voltam e o recalculo os respeita
    await page.evaluate(id => localStorage.setItem('sc_editando_id', String(id)), p.id);
    await page.goto(BASE + '/pedido.html');
    expect(await linhas(page)).toEqual({ '13|modelo': 39, '14|modelo': 4 });
    await page.click('button:has-text("Calcular Consumo")');
    expect(await linhas(page)).toEqual({ '13|modelo': 39, '14|modelo': 4 });
    // a baixa (como hoje) leva os itens do pedido, inclusive os do modelo
    await page.goto(BASE + '/pcp.html');
    const est = await page.evaluate(() => { realizarBaixaMateriais(db.pedidos[0]); return [12, 13, 14, 15].map(id => db.materiais.find(m => m.id === id).estoque_atual); });
    expect(est).toEqual([100, 61, 96, 100]);
});
