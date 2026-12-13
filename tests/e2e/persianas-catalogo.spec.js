// Aba "Persianas" do Catalogo (entrega 1): cadastro por m2 com margem, tabela sem
// custo, codigo unico no sistema inteiro, edicao, estoque infinito x controlado,
// backup e as outras abas intactas.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const MENU = '#menu-acoes-flutuante';

// Relogio fixo: nada aqui depende do dia em que o teste roda.
const fixarRelogio = page => page.clock.setFixedTime(new Date(2026, 11, 12, 9, 0, 0));

const TEC = { id: 1, referencia: 'TEC-01', nome: 'TRICO HERA', preco: 100, preco_custo: 60, largura_rolo: 1.4, min_estoque: 10 };
const MAT = { id: 11, referencia: 'MAT-01', nome: 'TRILHO SUICO', unidade: 'm', preco: 48, preco_custo: 30, min_estoque: 0, estoque_atual: 5 };
const KIT = { id: 31, referencia: 'KIT-01', nome: 'KIT PRONTO', tipo: 'pronto', estoque_atual: 3, preco: 50, itens: [] };
const PERS = { id: 51, referencia: 'ROL-01', modelo: 'Rolô', nome: 'ROLO BLACKOUT', colecao: '', cor: 'Branco', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1, largura_max: 2.8, altura_max: 3, fornecedor_id: null, fornecedor_nome: '', imagem: '', estoque_atual: 12.5, min_estoque: 5, estoque_infinito: false };
const PERS_INF = { ...PERS, id: 52, referencia: 'ROL-02', nome: 'ROLO INFINITO', cor: 'Cinza', area_minima: null, largura_max: null, altura_max: null, estoque_atual: 0, min_estoque: 0, estoque_infinito: true };

// O relogio fixo some com as entradas de navegacao do navegador, e e por elas que a
// tela sabe que foi recarregada; o teste que confere a aba depois de salvar roda sem ele.
async function abrir(page, extras, comRelogio = true) {
    if (comRelogio) await fixarRelogio(page);
    await entrar(page, BASE, Object.assign({ sc_cat: [TEC], sc_mat: [MAT], sc_kits: [KIT], sc_est: [], sc_ped: [], sc_forn: [] }, extras || {}));
    await page.goto(BASE + '/catalogo.html');
    await page.click('button[data-tab="cat-persianas"]');
}

async function preencher(page, d) {
    if (d.ref !== undefined) await page.fill('#pers-ref', d.ref);
    if (d.modelo !== undefined) await page.fill('#pers-modelo', d.modelo);
    if (d.nome !== undefined) await page.fill('#pers-nome', d.nome);
    if (d.cor !== undefined) await page.fill('#pers-cor', d.cor);
    if (d.custo !== undefined) await page.fill('#pers-custo', d.custo);
    if (d.areaMin !== undefined) await page.fill('#pers-area-min', d.areaMin);
    if (d.largMax !== undefined) await page.fill('#pers-larg-max', d.largMax);
    if (d.altMax !== undefined) await page.fill('#pers-alt-max', d.altMax);
    if (d.margem !== undefined) await page.fill('#pers-markup', d.margem);
}
const aviso = async page => (await page.locator('.sc-modal-msg').innerText()).replace(/\s+/g, ' ');
const fecharAviso = async page => { const ok = page.locator('#sc-modal-ok'); if (await ok.count()) await ok.click(); await page.waitForTimeout(200); };
const persistidas = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_pers') || '[]'));
const cabecalhos = (page, tabela) => page.locator(tabela + ' thead th').allInnerTexts().then(l => l.map(t => t.replace(/[⇅▲▼]/g, '').trim()));

// --- Cadastro --------------------------------------------------------------

test('a aba Persianas vem depois de Kits e abre o formulario', async ({ page }) => {
    await abrir(page);
    const abas = (await page.locator('.tab-nav .tab-btn:not(.tab-back-btn)').allInnerTexts()).map(t => t.trim());
    expect(abas.length).toBe(4);
    expect(abas[3]).toContain('Persianas');
    expect(abas[2]).toContain('Kits');
    await expect(page.locator('#tab-cat-persianas')).toBeVisible();
    await expect(page.locator('#pers-unidade')).toHaveValue('m²');
    await expect(page.locator('#pers-unidade')).toHaveAttribute('readonly', '');
    expect(await page.locator('#pers-cfg .imp-cfg-card').count()).toBe(4);
});

test('cadastrar com margem: preco de venda por m2 certo e unidade m2', async ({ page }) => {
    await abrir(page, {}, false);
    await preencher(page, { ref: 'rol 10', modelo: 'Romana', nome: 'ROMANA LINHO', cor: 'Areia', custo: '40,00', margem: '50' });
    await expect(page.locator('#pers-venda')).toHaveText('R$ 60.00/m²');
    await page.fill('#pers-area-min', '1.5');
    await page.fill('#pers-larg-max', '2.8');
    await page.fill('#pers-alt-max', '3');
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page)).length).toBe(1);
    const [p] = await persistidas(page);
    expect(p).toMatchObject({ referencia: 'ROL10', modelo: 'Romana', nome: 'ROMANA LINHO', cor: 'Areia', unidade: 'm²', preco_custo: 40, preco: 60, area_minima: 1.5, largura_max: 2.8, altura_max: 3, estoque_infinito: false, estoque_atual: 0 });
    // a aba continua aberta depois de salvar e a linha aparece
    await expect(page.locator('#tab-cat-persianas')).toBeVisible();
    await expect(page.locator('#tb-persianas tr', { hasText: 'ROMANA LINHO' })).toHaveCount(1);
});

test('margem depois: venda igual ao custo; sem margem informada o cadastro e recusado', async ({ page }) => {
    await abrir(page);
    await preencher(page, { ref: 'P-1', modelo: 'Vertical', nome: 'VERTICAL PVC', custo: '30,00' });
    await page.click('#pers-btn-salvar');
    expect(await aviso(page)).toContain('margem');
    await fecharAviso(page);
    expect(await persistidas(page)).toEqual([]);
    await page.click('input[name="pers-cfg-margem"][value="item"]');
    await expect(page.locator('#pers-venda')).toHaveText('R$ 30.00/m²');
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page)).length).toBe(1);
    expect((await persistidas(page))[0].preco).toBe(30);
});

test('campos obrigatorios e limites invalidos sao recusados, sem gravar nada', async ({ page }) => {
    await abrir(page);
    await preencher(page, { margem: '30' });
    await page.click('#pers-btn-salvar');
    expect(await aviso(page)).toContain('código');
    await fecharAviso(page);
    await preencher(page, { ref: 'X-1', nome: 'SEM MODELO', custo: '10,00' });
    await page.click('#pers-btn-salvar');
    expect(await aviso(page)).toContain('modelo');
    await fecharAviso(page);
    await preencher(page, { modelo: 'Painel', areaMin: '-1' });
    await page.click('#pers-btn-salvar');
    expect(await aviso(page)).toContain('área mínima');
    await fecharAviso(page);
    expect(await persistidas(page)).toEqual([]);
});

test('estoque infinito no cadastro: sem minimo, sem saldo e sem movimento', async ({ page }) => {
    await abrir(page);
    await preencher(page, { ref: 'INF-9', modelo: 'Celular', nome: 'CELULAR INF', custo: '20,00', margem: '100' });
    await page.click('input[name="pers-cfg-estoque"][value="infinito"]');
    await expect(page.locator('#pers-min')).toBeHidden();
    await page.fill('#pers-qtd', '8');
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page)).length).toBe(1);
    const [p] = await persistidas(page);
    expect(p).toMatchObject({ estoque_infinito: true, estoque_atual: 0, min_estoque: 0, preco: 40 });
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sc_mov') || '[]').length)).toBe(0);
    await expect(page.locator('#tb-persianas tr', { hasText: 'CELULAR INF' }).locator('td.col-num').last()).toContainText('∞');
});

test('quantidade de entrada no cadastro grava o saldo e um movimento "persiana" em m2', async ({ page }) => {
    await abrir(page);
    await preencher(page, { ref: 'EST-1', modelo: 'Horizontal', nome: 'HORIZONTAL ALU', custo: '10,00', margem: '10' });
    await page.fill('#pers-qtd', '20,5'.replace(',', '.'));
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page)).length).toBe(1);
    expect((await persistidas(page))[0].estoque_atual).toBe(20.5);
    const mov = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_mov') || '[]'));
    expect(mov).toHaveLength(1);
    expect(mov[0]).toMatchObject({ tipo: 'Entrada', item_tipo: 'persiana', unidade: 'm²', quantidade: 20.5 });
});

// --- Tabela ----------------------------------------------------------------

test('tabela: colunas pedidas, sem custo, unidade m2, area minima e estoque', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS, PERS_INF] });
    expect(await cabecalhos(page, '#tabela-persianas')).toEqual(['', 'Código', 'Modelo', 'Persiana', 'Unidade', 'Área mín.', 'Preço (R$/m²)', 'Fornecedor', 'Estoque', 'Ações']);
    expect((await page.locator('#tabela-persianas').innerText()).toLowerCase()).not.toContain('custo');
    const a = page.locator('#tb-persianas tr', { hasText: 'ROLO BLACKOUT' });
    await expect(a.locator('td.col-un')).toHaveText('m²');
    await expect(a).toContainText('1,00 m²');
    await expect(a).toContainText('R$ 60.00');
    await expect(a).toContainText('12.50');
    const b = page.locator('#tb-persianas tr', { hasText: 'ROLO INFINITO' });
    await expect(b).toContainText('∞');
    await expect(b.locator('td.col-num').first()).toHaveText('—');
    // o custo continua guardado
    expect((await persistidas(page)).find(p => p.id === 51).preco_custo).toBe(40);
});

test('busca por modelo, ordenacao e contagem', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS, { ...PERS_INF, modelo: 'Vertical' }] });
    await expect(page.locator('#f-pers-contagem')).toHaveText('2 persiana(s)');
    await page.fill('#f-pers-busca', 'vertical');
    await expect(page.locator('#tb-persianas tr')).toHaveCount(1);
    await expect(page.locator('#f-pers-contagem')).toHaveText('1 de 2 persiana(s)');
    await page.click('#tab-cat-persianas button:has-text("Limpar")');
    await page.click('#tabela-persianas th[data-col="preco"]');
    await page.click('#tabela-persianas th[data-col="preco"]');
    await expect(page.locator('#tb-persianas tr').first()).toContainText('ROLO BLACKOUT');
    // a ordem escolhida volta depois de recarregar
    await page.reload();
    await page.click('button[data-tab="cat-persianas"]');
    await expect(page.locator('#tabela-persianas th[data-col="preco"] .sort-icon')).toHaveText('▼');
});

test('menu da linha: Editar, Adicionar ao carrinho e Excluir', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    await page.locator('#tb-persianas tr', { hasText: 'ROLO BLACKOUT' }).locator('button[aria-label="Ações"]').click();
    await expect(page.locator(MENU + ' .menu-acoes-item')).toHaveText([/Editar$/, /Adicionar ao carrinho$/, /Excluir persiana$/]);
});

test('selecao: marcar todos e excluir marcados', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS, PERS_INF] });
    await page.check('#chk-pers-todos');
    await expect(page.locator('#sel-pers-qtd')).toHaveText('2 marcado(s)');
    await page.click('#sel-pers-barra button:has-text("Excluir marcados")');
    expect(await aviso(page)).toContain('2 persiana(s)');
    await page.click('#sc-modal-btns button:has-text("Remover")');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page)).length).toBe(0);
});

test('excluir uma persiana pede confirmacao; cancelar nao remove', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    await page.locator('#tb-persianas tr', { hasText: 'ROLO BLACKOUT' }).locator('button[aria-label="Ações"]').click();
    await page.locator(MENU + ' .menu-acoes-item', { hasText: 'Excluir' }).click();
    await page.click('#sc-modal-btns button:has-text("Cancelar")');
    await page.waitForTimeout(300);
    expect(await persistidas(page)).toHaveLength(1);
    await page.locator('#tb-persianas tr', { hasText: 'ROLO BLACKOUT' }).locator('button[aria-label="Ações"]').click();
    await page.locator(MENU + ' .menu-acoes-item', { hasText: 'Excluir' }).click();
    await page.click('#sc-modal-btns button:has-text("Remover")');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page)).length).toBe(0);
});

// --- Codigo unico ----------------------------------------------------------

test('codigo repetido e recusado: de persiana, de tecido, de material e de kit', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    for (const [cod, dono] of [['rol-01', 'persiana'], ['tec-01', 'tecido'], ['mat-01', 'material'], ['KIT-01', 'kit']]) {
        await preencher(page, { ref: cod, modelo: 'Romana', nome: 'NOME NOVO ' + dono, custo: '10,00', margem: '10' });
        await page.click('#pers-btn-salvar');
        expect(await aviso(page), cod).toContain('já é de');
        expect(await aviso(page), cod).toContain(dono);
        await fecharAviso(page);
    }
    expect(await persistidas(page)).toHaveLength(1);
});

test('mesmo nome, modelo e cor e recusado; outra cor passa', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    await preencher(page, { ref: 'ROL-77', modelo: 'rolô', nome: 'rolo blackout', cor: 'BRANCO', custo: '10,00', margem: '10' });
    await page.click('#pers-btn-salvar');
    expect(await aviso(page)).toContain('Já existe');
    await fecharAviso(page);
    await page.fill('#pers-cor', 'Preto');
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page)).length).toBe(2);
});

test('kit pronto e kit de montagem tambem recusam codigo de persiana (e tecido/material seguem como antes)', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    const r = await page.evaluate(() => ({
        pers: donoDoCodigo('ROL-01'),
        propria: donoDoCodigo('ROL-01', undefined, 51),
        tec: donoDoCodigo('tec-01'),
        mat: donoDoCodigo('MAT-01'),
        kit: donoDoCodigo('KIT-01'),
        kitIgnorado: donoDoCodigo('KIT-01', 31),
        livre: donoDoCodigo('LIVRE-1')
    }));
    expect(r).toEqual({ pers: 'a persiana "ROLO BLACKOUT"', propria: null, tec: 'o tecido "TRICO HERA"', mat: 'o material "TRILHO SUICO"', kit: 'o kit "KIT PRONTO"', kitIgnorado: null, livre: null });
    await page.click('button[data-tab="cat-kits"]');
    await page.fill('#kp-ref', 'rol-01');
    await page.fill('#kp-nome', 'KIT NOVO');
    await page.fill('#kp-custo', '10,00');
    await page.fill('#kp-markup', '10');
    await page.click('button:has-text("Salvar Kit Pronto")');
    expect(await aviso(page)).toContain('a persiana');
});

// --- Edicao ----------------------------------------------------------------

test('editar: carrega tudo, altera e mantem o saldo e o custo', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    await page.locator('#tb-persianas tr', { hasText: 'ROLO BLACKOUT' }).locator('button[aria-label="Ações"]').click();
    await page.locator(MENU + ' .menu-acoes-item', { hasText: 'Editar' }).click();
    await expect(page.locator('#pers-ref')).toHaveValue('ROL-01');
    await expect(page.locator('#pers-modelo')).toHaveValue('Rolô');
    await expect(page.locator('#pers-cor')).toHaveValue('Branco');
    await expect(page.locator('#pers-area-min')).toHaveValue('1');
    await expect(page.locator('#pers-larg-max')).toHaveValue('2.8');
    await expect(page.locator('#pers-alt-max')).toHaveValue('3');
    await expect(page.locator('#pers-preco-group')).toBeVisible();
    await expect(page.locator('#pers-btn-salvar')).toHaveText('Atualizar Persiana');
    // sem cartao de preco calculado nem entrada de estoque (nada que nao seria salvo)
    await expect(page.locator('#pers-venda-group')).toBeHidden();
    await expect(page.locator('#pers-qtd-group')).toBeHidden();
    // na edicao so aparecem os cartoes de estoque
    expect(await page.locator('#pers-cfg .imp-cfg-titulo').allInnerTexts()).toEqual(['Estoque infinito', 'Ajustar estoque']);
    await page.fill('#pers-nome', 'ROLO BLACKOUT PREMIUM');
    await page.fill('#pers-preco', '75,00');
    await page.fill('#pers-area-min', '');
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page))[0].nome).toBe('ROLO BLACKOUT PREMIUM');
    const [p] = await persistidas(page);
    expect(p).toMatchObject({ id: 51, preco: 75, preco_custo: 40, area_minima: null, largura_max: 2.8, estoque_atual: 12.5, min_estoque: 5, unidade: 'm²' });
    expect(await persistidas(page)).toHaveLength(1);
});

test('editar: custo apagado pede o custo e nao salva', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    await page.evaluate(() => editarPersiana(51));
    await page.fill('#pers-custo', '');
    await page.click('#pers-btn-salvar');
    expect(await aviso(page)).toContain('Informe o custo por m².');
    await fecharAviso(page);
    const [p] = await persistidas(page);
    expect(p).toMatchObject({ id: 51, preco_custo: 40 });
});

test('tabela de persianas usa layout fixo e corta nome longo com reticencias', async ({ page }) => {
    await abrir(page, { sc_pers: [{ ...PERS, nome: 'Persiana Rolo Blackout Linho Natural Colecao Premium 2026 Edicao Especial Extra Longa', modelo: 'Modelo Extremamente Longo Para Teste' }] });
    expect(await page.locator('#tabela-persianas').evaluate(t => getComputedStyle(t).tableLayout)).toBe('fixed');
    expect(await page.locator('#tb-persianas td.col-nome').first().evaluate(t => getComputedStyle(t).textOverflow)).toBe('ellipsis');
});

test('editar com o proprio codigo nao acusa duplicidade', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS, PERS_INF] });
    await page.evaluate(() => editarPersiana(51));
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect(page.locator('.sc-modal-msg')).toHaveCount(0);
    expect((await persistidas(page)).map(p => p.referencia)).toEqual(['ROL-01', 'ROL-02']);
});

test('editar para o codigo de outra persiana e recusado', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS, PERS_INF] });
    await page.evaluate(() => editarPersiana(51));
    await page.fill('#pers-ref', 'rol-02');
    await page.click('#pers-btn-salvar');
    expect(await aviso(page)).toContain('ROLO INFINITO');
});

// --- Estoque infinito x controlado (como nos materiais) --------------------

test('editar: infinito vira controlado avisando, zera e registra movimento', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS_INF] });
    await page.evaluate(() => editarPersiana(52));
    expect(await page.evaluate(() => document.querySelector('input[name="pers-cfg-estoque"]:checked')?.value)).toBe('infinito');
    await page.click('input[name="pers-cfg-estoque"][value="ajustar"]');
    await page.click('#pers-btn-salvar');
    const msg = await aviso(page);
    expect(msg).toContain('estoque controlado');
    expect(msg).toContain('zerada');
    await page.click('#sc-modal-btns button:has-text("Zerar e controlar")');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page))[0].estoque_infinito).toBe(false);
    expect((await persistidas(page))[0].estoque_atual).toBe(0);
    const mov = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_mov') || '[]'));
    expect(mov[0]).toMatchObject({ tipo: 'Saída', item_tipo: 'persiana', referencia: 'Passou a ter estoque controlado' });
});

test('editar: cancelar o aviso nao muda nada', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS_INF] });
    await page.evaluate(() => editarPersiana(52));
    await page.click('input[name="pers-cfg-estoque"][value="ajustar"]');
    await page.click('#pers-btn-salvar');
    await page.click('#sc-modal-btns button:has-text("Cancelar")');
    await page.waitForTimeout(400);
    expect((await persistidas(page))[0].estoque_infinito).toBe(true);
});

test('editar: controlado vira infinito e perde o minimo', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    await page.evaluate(() => editarPersiana(51));
    await page.click('input[name="pers-cfg-estoque"][value="infinito"]');
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page))[0].estoque_infinito).toBe(true);
    expect((await persistidas(page))[0]).toMatchObject({ min_estoque: 0, estoque_atual: 0 });
    const mov = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_mov') || '[]'));
    expect(mov[0]).toMatchObject({ tipo: 'Entrada', item_tipo: 'persiana', referencia: 'Passou a ter estoque infinito' });
});

// --- Backup ----------------------------------------------------------------

test('backup exporta e restaura persianas; backup antigo sem a lista deixa vazio', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS, PERS_INF] });
    const backup = await page.evaluate(() => JSON.parse(JSON.stringify(_dadosExportacao(false))));
    expect(backup.persianas.map(p => p.referencia)).toEqual(['ROL-01', 'ROL-02']);

    const importar = async dados => {
        await page.evaluate(() => { window.__marca = 1; });
        await page.evaluate(json => importarDados({ target: { files: [new File([json], 'b.json')], value: '' } }), JSON.stringify(dados));
        await page.locator('#sc-modal-ok').click();
        await expect.poll(() => page.evaluate(() => window.__marca).catch(() => 'navegando')).toBeUndefined();
        await page.waitForLoadState('load');
    };
    await page.evaluate(() => { localStorage.setItem('sc_pers', '[]'); });
    await page.reload();
    await importar(backup);
    expect((await persistidas(page)).map(p => p.referencia)).toEqual(['ROL-01', 'ROL-02']);
    expect((await persistidas(page))[0]).toMatchObject({ preco_custo: 40, area_minima: 1 });

    const antigo = { ...backup }; delete antigo.persianas;
    await importar(antigo);
    expect(await persistidas(page)).toEqual([]);
});

test('persianas tambem sao regravadas por syncDB e relidas quando outra aba grava', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    await page.evaluate(() => { db.persianas[0].nome = 'ALTERADA'; syncDB(); });
    expect((await persistidas(page))[0].nome).toBe('ALTERADA');
    await page.evaluate(() => { localStorage.setItem('sc_pers', JSON.stringify([{ id: 9, referencia: 'Z', nome: 'DE OUTRA ABA' }])); _dbRecarregarChave('sc_pers'); });
    expect(await page.evaluate(() => db.persianas.map(p => p.nome))).toEqual(['DE OUTRA ABA']);
});

// --- Permissoes ------------------------------------------------------------

test('permissoes: catalogo.persianas e estoque.persianas existem e herdam o nivel do modulo', async ({ page }) => {
    await abrir(page);
    const r = await page.evaluate(() => {
        const sub = (m, s) => (MODULOS_PERMISSAO.find(x => x.key === m).subs || []).map(x => x.key);
        return { cat: sub('catalogo'), est: sub('estoque'), acesso: temAcesso('catalogo.persianas', 'completo'), estAcesso: temAcesso('estoque.persianas', 'completo') };
    });
    expect(r.cat).toEqual(['tecidos', 'materiais', 'persianas']);
    expect(r.est.slice(0, 4)).toEqual(['tecidos', 'materiais', 'persianas', 'kits']);
    expect(r.acesso).toBe(true);
    expect(r.estAcesso).toBe(true);
});

// --- As outras abas ficam como estavam -------------------------------------

test('Tecidos, Materiais e Kits: mesmas colunas de antes (e a aba Persianas nao toca nelas)', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    expect(await cabecalhos(page, '#tabela-tecidos')).toEqual(['', 'Código', 'Tecido', 'Largura', 'Em estoque', 'Estoque mínimo', 'Preço', 'Fornecedor', 'Ação']);
    expect(await cabecalhos(page, '#tabela-materiais')).toEqual(['', 'Código', 'Material', 'Unidade', 'Estoque atual', 'Preço', 'Fornecedor', 'Ações']);
    expect(await cabecalhos(page, '#tabela-kits')).toEqual(['Código', 'Nome', 'Medida', 'Preço', 'Estoque', 'Composição', 'Ações']);
    // o formulario de tecido e de material seguem com os mesmos 4 cartoes e a foto no padrao
    expect(await page.locator('#cat-cfg .imp-cfg-card').count()).toBe(4);
    expect(await page.locator('#mat-cfg .imp-cfg-card').count()).toBe(4);
    await page.click('button[data-tab="cat-tecidos"]');
    await expect(page.locator('#tb-catalogo tr', { hasText: 'TRICO HERA' })).toHaveCount(1);
    await page.click('button[data-tab="cat-materiais"]');
    await expect(page.locator('#tb-materiais tr', { hasText: 'TRILHO SUICO' }).first()).toBeVisible();
});

test('foto do tecido continua indo para o preview do tecido; a da persiana para o dela', async ({ page }) => {
    await abrir(page, { sc_pers: [PERS] });
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await page.setInputFiles('#pers-foto', { name: 'p.png', mimeType: 'image/png', buffer: png });
    await expect.poll(() => page.evaluate(() => document.getElementById('pers-foto-preview').dataset.base64 || '')).toContain('data:image/jpeg');
    expect(await page.evaluate(() => document.getElementById('cat-foto-preview').dataset.base64 || '')).toBe('');
    await page.click('button[data-tab="cat-tecidos"]');
    await page.setInputFiles('#cat-foto', { name: 't.png', mimeType: 'image/png', buffer: png });
    await expect.poll(() => page.evaluate(() => document.getElementById('cat-foto-preview').dataset.base64 || '')).toContain('data:image/jpeg');
});

test('cadastrar com foto grava a imagem e mostra a miniatura na tabela', async ({ page }) => {
    await abrir(page);
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await preencher(page, { ref: 'FOTO-1', modelo: 'Painel', nome: 'PAINEL FOTO', custo: '10,00', margem: '10' });
    await page.setInputFiles('#pers-foto', { name: 'p.png', mimeType: 'image/png', buffer: png });
    await expect.poll(() => page.evaluate(() => document.getElementById('pers-foto-preview').dataset.base64 || '')).toContain('data:image/jpeg');
    await page.click('#pers-btn-salvar');
    await page.waitForLoadState('load');
    await expect.poll(async () => (await persistidas(page)).length).toBe(1);
    expect((await persistidas(page))[0].imagem).toContain('data:image/jpeg');
    await expect(page.locator('#tb-persianas tr', { hasText: 'PAINEL FOTO' }).locator('img')).toHaveCount(1);
});

test('historico do estoque chama o item de Persiana (e Tecido/Material seguem iguais)', async ({ page }) => {
    await fixarRelogio(page);
    await entrar(page, BASE, {
        sc_mov: [
            { id: 1, data: 1, tipo: 'Entrada', item_nome: 'PERS X', item_tipo: 'persiana', quantidade: 2, unidade: 'm²', referencia: '' },
            { id: 2, data: 2, tipo: 'Entrada', item_nome: 'TEC X', item_tipo: 'tecido', quantidade: 2, unidade: 'm', referencia: '' },
            { id: 3, data: 3, tipo: 'Entrada', item_nome: 'MAT X', item_tipo: 'material', quantidade: 2, unidade: 'un', referencia: '' }
        ]
    });
    await page.goto(BASE + '/estoque.html');
    await page.evaluate(() => mostrarTabEstoque('historico'));
    const linhas = (await page.locator('#tb-historico tr').allInnerTexts()).join('|');
    expect(linhas).toContain('PERS X (Persiana)');
    expect(linhas).toContain('TEC X (Tecido)');
    expect(linhas).toContain('MAT X (Material)');
});
