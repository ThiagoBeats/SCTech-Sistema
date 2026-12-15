const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';

// Planilha de fornecedor com nomes de coluna que o sistema nao usa.
const COLADO = [
    'Cód.\tDescrição\tModelo\tUnid.\tValor m²\tMín. cobrança\tLargura máx.\tAltura máx.',
    'RL-01\tBlackout Cinza\tRolô\tm²\t120,00\t0,50\t2,80\t3,00',
    'RM-02\tLinho Natural\tRomana\t\t150,00\t\t2,50\t',
    'DV-03\tDay Night\tDouble Vision\tm2\t200,00\t1,00\t\t'
].join('\n');

test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-12T12:00:00Z'));
});

async function abrirCatalogo(page, semente) {
    await entrar(page, BASE);
    await page.goto(BASE + '/catalogo.html');
    await page.evaluate(d => {
        localStorage.setItem('sc_forn', JSON.stringify([{ id: 7, nome: 'RC Tecidos' }, { id: 9, nome: 'Outro Forn' }]));
        localStorage.setItem('sc_cat', JSON.stringify(d.cat || []));
        localStorage.setItem('sc_mat', JSON.stringify(d.mat || []));
        localStorage.setItem('sc_kits', JSON.stringify(d.kits || []));
        localStorage.setItem('sc_pers', JSON.stringify(d.pers || []));
        localStorage.setItem('sc_est', JSON.stringify([]));
        localStorage.setItem('sc_ped', JSON.stringify([]));
        localStorage.setItem('sc_mov', JSON.stringify([]));
        localStorage.removeItem('sc_imp_perfis');
        localStorage.removeItem('sc_imp_snap');
    }, semente || {});
    await page.reload();
}

// Cola a tabela, marca a aba como Persiana e vai ate a conferencia.
async function ateAConferencia(page, escolhas) {
    const e = escolhas || {};
    await page.click('text=📥 Importar tabela');
    await page.locator('#imp-colar').fill(e.texto || COLADO);
    await page.selectOption('#imp-fornecedor', String(e.fornecedor || 7));
    if (e.margem) await page.click('input[name="imp-cfg-margem"][value="' + e.margem + '"]');
    if (e.estoque) await page.click('input[name="imp-cfg-estoque"][value="' + e.estoque + '"]');
    if (e.margem !== 'item') await page.fill('#imp-markup', String(e.markup ?? 50));
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.locator('#imp-corpo tbody select').first().selectOption('persiana');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.waitForFunction(() => _impEstado.passo === 4);
}

async function importar(page, escolhas, quantas) {
    await abrirCatalogo(page, (escolhas || {}).semente);
    await ateAConferencia(page, escolhas);
    await page.click('#imp-corpo button:has-text("Gravar")');
    await page.click('#sc-modal-ok');
    const n = quantas || 3;
    await page.waitForFunction(q => typeof db !== 'undefined' && db.persianas.length === q, n);
}

// ─── Passo 2 e 3 ────────────────────────────────────────────────────────

test('o passo 2 oferece Persiana e o passo 3 usa os papeis de persiana', async ({ page }) => {
    const erros = [];
    page.on('pageerror', e => erros.push('pageerror: ' + e.message));
    await abrirCatalogo(page);
    await page.click('text=📥 Importar tabela');
    await page.locator('#imp-colar').fill(COLADO);
    await page.selectOption('#imp-fornecedor', '7');
    await page.fill('#imp-markup', '50');
    await page.click('#imp-corpo button:has-text("Continuar")');

    const tipos = await page.locator('#imp-corpo tbody select').first().locator('option').allInnerTexts();
    expect(tipos).toEqual(['Tecido', 'Material', 'Kit', 'Persiana', 'Ignorar']);

    await page.locator('#imp-corpo tbody select').first().selectOption('persiana');
    await page.click('#imp-corpo button:has-text("Continuar")');

    const papeis = await page.locator('.imp-mapa-tabela thead select').first().locator('option').allInnerTexts();
    expect(papeis).toEqual(['Ignorar', 'Código', 'Modelo', 'Nome', 'Cor', 'Unidade', 'Custo por m²', 'Área mínima', 'Largura máx.', 'Altura máx.']);
    expect(await page.locator('#imp-corpo').getByText('Esta aba tem preço por cor').count()).toBe(0);
    await expect(page.locator('#imp-corpo')).toContainText('Persianas');
    expect(erros, erros.join('\n')).toEqual([]);
});

test('o mapeamento sai sugerido pelos nomes das colunas e a pre-visualizacao conta os itens', async ({ page }) => {
    await abrirCatalogo(page);
    await page.click('text=📥 Importar tabela');
    await page.locator('#imp-colar').fill(COLADO);
    await page.selectOption('#imp-fornecedor', '7');
    await page.fill('#imp-markup', '50');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.locator('#imp-corpo tbody select').first().selectOption('persiana');
    await page.click('#imp-corpo button:has-text("Continuar")');

    expect(await page.evaluate(() => _impMapaDoLayout(_impLayoutsDistintos()[0])))
        .toEqual({ codigo: 0, nome: 1, modelo: 2, cor: -1, unidade: 3, preco: 4, area_minima: 5, largura_max: 6, altura_max: 7 });
    await expect(page.locator('#imp-corpo')).toContainText('Dá 3 item(ns)');
    await expect(page.locator('#imp-corpo .imp-mapa-tabela tbody input.imp-celula[value="Blackout Cinza"]')).toHaveCount(1);
});

test('persiana sem modelo ou sem custo mapeado barra o Continuar', async ({ page }) => {
    await abrirCatalogo(page);
    await page.click('text=📥 Importar tabela');
    await page.locator('#imp-colar').fill(COLADO);
    await page.selectOption('#imp-fornecedor', '7');
    await page.fill('#imp-markup', '50');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.locator('#imp-corpo tbody select').first().selectOption('persiana');
    await page.click('#imp-corpo button:has-text("Continuar")');

    await page.locator('.imp-mapa-tabela thead select').nth(2).selectOption('ignorar');
    await page.locator('.imp-mapa-tabela thead select').nth(4).selectOption('ignorar');
    await page.click('#imp-corpo button:has-text("Continuar")');

    expect(await page.evaluate(() => _impEstado.passo)).toBe(3);
    await expect(page.locator('#imp-corpo')).toContainText('Mapeamentos incompletos');
    await expect(page.locator('#imp-corpo')).toContainText('Modelo');
    await expect(page.locator('#imp-corpo')).toContainText('Custo por m²');
});

// ─── Conferencia ────────────────────────────────────────────────────────

test('a conferencia traz as persianas num bloco proprio com margem aplicada', async ({ page }) => {
    await abrirCatalogo(page);
    await ateAConferencia(page, { markup: 50 });

    await expect(page.locator('#imp-corpo')).toContainText('Persianas novas');
    const r = await page.evaluate(() => _impEstado.gruposPers.novos.map(e => ({
        cod: e.item.codigo, modelo: e.item.modelo, custo: e.item.preco_custo, markup: e.markup,
        min: e.item.area_minima, larg: e.item.largura_max, alt: e.item.altura_max
    })));
    expect(r).toEqual([
        { cod: 'RL-01', modelo: 'Rolô', custo: 120, markup: 50, min: 0.5, larg: 2.8, alt: 3 },
        { cod: 'RM-02', modelo: 'Romana', custo: 150, markup: 50, min: null, larg: 2.5, alt: null },
        { cod: 'DV-03', modelo: 'Double Vision', custo: 200, markup: 50, min: 1, larg: null, alt: null }
    ]);
    await expect(page.locator('#imp-corpo')).toContainText('Gravar 3 item(ns)');
    expect(await page.evaluate(() => _impEstado.grupos.novos.length), 'nada vai para tecido/material').toBe(0);
});

test('unidade que nao e m2 cai em problema, desmarcada, e nao grava se marcada', async ({ page }) => {
    const texto = COLADO + '\nXX-09\tPeca Avulsa\tRolô\tun\t50,00\t\t\t';
    await abrirCatalogo(page);
    await ateAConferencia(page, { texto, markup: 50 });

    const r = await page.evaluate(() => ({
        novos: _impEstado.gruposPers.novos.length,
        problemas: _impEstado.gruposPers.problemas.map(e => ({ cod: e.item.codigo, marcado: e.marcado, motivo: e.item.problema }))
    }));
    expect(r.novos).toBe(3);
    expect(r.problemas).toHaveLength(1);
    expect(r.problemas[0].marcado).toBe(false);
    expect(r.problemas[0].motivo).toContain('Persiana é cobrada por m²');

    await page.evaluate(() => _impAlternarMarcadoPers('problemas', 0));
    await page.click('#imp-corpo button:has-text("Gravar")');
    await expect(page.locator('#sc-modal-msg')).toContainText('pendências nas persianas');
    expect(await page.evaluate(() => db.persianas.length)).toBe(0);
});

test('codigo de persiana que ja e de tecido, material ou kit vira conflito', async ({ page }) => {
    await abrirCatalogo(page, {
        cat: [{ id: 1, referencia: 'RL-01', nome: 'TECIDO', largura_rolo: 2.8, preco: 10, preco_custo: 5, fornecedor_id: 7 }],
        mat: [{ id: 2, referencia: 'RM-02', nome: 'PONTEIRA', unidade: 'un', preco: 5, estoque_atual: 0 }],
        kits: [{ id: 3, tipo: 'pronto', referencia: 'DV-03', nome: 'KIT', preco: 1, itens: [] }]
    });
    await ateAConferencia(page, { markup: 50 });
    const r = await page.evaluate(() => _impEstado.gruposPers.conflitos.map(e => e.motivo));
    expect(r).toHaveLength(3);
    expect(r.join('|')).toContain('um tecido');
    expect(r.join('|')).toContain('um material');
    expect(r.join('|')).toContain('um kit');
});

test('corrigir o codigo na conferencia tira a persiana do conflito', async ({ page }) => {
    await abrirCatalogo(page, {
        mat: [{ id: 2, referencia: 'RM-02', nome: 'PONTEIRA', unidade: 'un', preco: 5, estoque_atual: 0 }]
    });
    await ateAConferencia(page, { markup: 50 });
    await page.evaluate(() => _impEditarCampoPers('conflitos', 0, 'codigo', 'RM-02B'));
    const r = await page.evaluate(() => ({ n: _impEstado.gruposPers.novos.length, c: _impEstado.gruposPers.conflitos.length }));
    expect(r).toEqual({ n: 3, c: 0 });
});

test('kit importado com codigo de persiana existente vira conflito', async ({ page }) => {
    await abrirCatalogo(page, {
        pers: [{ id: 5, referencia: '5501', modelo: 'Rolô', nome: 'P', unidade: 'm²', preco_custo: 10, preco: 20, estoque_atual: 0 }]
    });
    await page.click('text=📥 Importar tabela');
    await page.locator('#imp-colar').fill('CODIGO\tNOME\tMEDIDA\tPRECO\n5501\tKIT A\t1 m\t100,00');
    await page.selectOption('#imp-fornecedor', '7');
    await page.fill('#imp-markup', '50');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.locator('#imp-corpo tbody select').first().selectOption('kit');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.waitForFunction(() => _impEstado.passo === 4);
    const r = await page.evaluate(() => _impEstado.gruposKit.conflitos.map(e => e.motivo));
    expect(r[0]).toContain('uma persiana');
});

// ─── Gravacao ───────────────────────────────────────────────────────────

test('grava em Persianas com preco pela margem, m2, limites e fornecedor', async ({ page }) => {
    await importar(page, { markup: 50 });

    const lista = await page.evaluate(() => db.persianas.map(p => ({
        ref: p.referencia, modelo: p.modelo, nome: p.nome, un: p.unidade, custo: p.preco_custo, preco: p.preco,
        min: p.area_minima, larg: p.largura_max, alt: p.altura_max, forn: p.fornecedor_nome, fornId: p.fornecedor_id,
        saldo: p.estoque_atual, inf: p.estoque_infinito
    })));
    expect(lista[0]).toEqual({ ref: 'RL-01', modelo: 'ROLÔ', nome: 'BLACKOUT CINZA', un: 'm²', custo: 120, preco: 180,
        min: 0.5, larg: 2.8, alt: 3, forn: 'RC Tecidos', fornId: 7, saldo: 0, inf: false });
    expect(lista.map(p => p.preco)).toEqual([180, 225, 300]);
    expect(lista[1].min).toBeNull();

    const fora = await page.evaluate(() => ({ cat: db.catalogo.length, mat: db.materiais.length, kits: db.kits.length }));
    expect(fora).toEqual({ cat: 0, mat: 0, kits: 0 });
});

test('a persiana importada aparece na aba Persianas do catalogo', async ({ page }) => {
    await importar(page, { markup: 50 });
    await page.click('button[data-tab="cat-persianas"]');
    const linha = page.locator('#tabela-persianas tr', { hasText: 'Day Night' }).first();
    await expect(linha).toContainText('DV-03');
    await expect(linha).toContainText('DOUBLE VISION');
});

test('margem por item vale para as persianas', async ({ page }) => {
    await abrirCatalogo(page);
    await ateAConferencia(page, { margem: 'item' });
    expect(await page.evaluate(() => _impEstado.gruposPers.novos.map(e => e.markup))).toEqual([null, null, null]);
    await page.evaluate(() => {
        _impEditarCampoPers('novos', 0, 'markup', '10');
        _impEditarCampoPers('novos', 1, 'markup', '100');
        _impEditarCampoPers('novos', 2, 'markup', '0');
    });
    await page.click('#imp-corpo button:has-text("Gravar")');
    await page.click('#sc-modal-ok');
    await page.waitForFunction(() => typeof db !== 'undefined' && db.persianas.length === 3);
    expect(await page.evaluate(() => db.persianas.map(p => p.preco))).toEqual([132, 300, 200]);
});

test('estoque infinito escolhido vale para as persianas', async ({ page }) => {
    await importar(page, { estoque: 'infinito', markup: 50 });
    expect(await page.evaluate(() => db.persianas.every(p => p.estoque_infinito === true && p.estoque_atual === 0))).toBe(true);
    expect(await page.evaluate(() => db.estoque.length), 'persiana nao cria rolo').toBe(0);
});

test('atualiza a persiana existente sem mexer em saldo e foto (a cor fica so no nome), mantendo a margem dela', async ({ page }) => {
    await importar(page, {
        markup: 99,
        semente: { pers: [{ id: 5, referencia: 'RL-01', modelo: 'Rolo', nome: 'Antigo', cor: 'Branco', colecao: 'C', unidade: 'm²',
            preco_custo: 100, preco: 150, area_minima: 1.5, largura_max: 2, altura_max: 2, fornecedor_id: 7, fornecedor_nome: 'RC Tecidos',
            imagem: 'data:foto', estoque_atual: 8, min_estoque: 3, estoque_infinito: false }] }
    }, 3);
    const p = await page.evaluate(() => db.persianas.find(x => x.id === 5));
    expect(p.nome).toBe('BLACKOUT CINZA');
    expect(p.preco_custo).toBe(120);
    expect(p.preco, 'margem de 50% do registro, nao os 99% da importacao').toBe(180);
    expect(p.estoque_atual).toBe(8);
    expect(p.min_estoque).toBe(3);
    expect(p.imagem).toBe('data:foto');
    expect(p.cor).toBe('');
    expect(p.area_minima).toBe(0.5);
    expect(await page.evaluate(() => db.persianas.length)).toBe(3);
});

test('persiana de outro fornecedor vira conflito', async ({ page }) => {
    await abrirCatalogo(page, {
        pers: [{ id: 5, referencia: 'RL-01', modelo: 'Rolô', nome: 'Antigo', unidade: 'm²', preco_custo: 100, preco: 150, fornecedor_id: 9, estoque_atual: 0 }]
    });
    await ateAConferencia(page, { markup: 50 });
    const r = await page.evaluate(() => _impEstado.gruposPers.conflitos.map(e => e.motivo));
    expect(r[0]).toContain('outro fornecedor');
});

test('falha ao gravar devolve tudo e nao deixa desfazer', async ({ page }) => {
    await abrirCatalogo(page);
    await ateAConferencia(page, { markup: 50 });
    await page.evaluate(() => { window._syncDBBruto = () => { const e = new Error('cheio'); e.name = 'QuotaExceededError'; throw e; }; });
    await page.click('#imp-corpo button:has-text("Gravar")');
    await page.click('#sc-modal-ok');
    await expect(page.locator('#sc-modal-msg')).toContainText('Não foi possível gravar');
    expect(await page.evaluate(() => db.persianas.length)).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('sc_imp_snap'))).toBeNull();
});

// ─── Desfazer ───────────────────────────────────────────────────────────

test('o desfazer remove as persianas criadas', async ({ page }) => {
    await importar(page, { markup: 50 });
    await expect(page.locator('#btn-desfazer-import')).toBeVisible();
    await page.click('#btn-desfazer-import');
    await expect(page.locator('#sc-modal-msg')).toContainText('3 item(ns) criado(s)');
    await expect(page.locator('#sc-modal-msg')).toContainText('Persiana que já recebeu saldo');
    await page.click('#sc-modal-btns button:has-text("Desfazer")');
    await page.waitForFunction(() => typeof db !== 'undefined' && db.persianas.length === 0);
});

test('o desfazer reverte a atualizada e mantem a criada que ja recebeu saldo', async ({ page }) => {
    await importar(page, {
        markup: 50,
        semente: { pers: [{ id: 5, referencia: 'RL-01', modelo: 'Rolo', nome: 'Antigo', unidade: 'm²',
            preco_custo: 100, preco: 150, area_minima: 1.5, fornecedor_id: 7, estoque_atual: 8, estoque_infinito: false }] }
    }, 3);
    await page.evaluate(() => { db.persianas.find(p => p.referencia === 'DV-03').estoque_atual = 4; syncDB(); });
    await page.click('#btn-desfazer-import');
    await page.click('#sc-modal-btns button:has-text("Desfazer")');
    await page.waitForFunction(() => typeof db !== 'undefined' && db.persianas.length === 2);
    const r = await page.evaluate(() => db.persianas.map(p => ({ ref: p.referencia, nome: p.nome, preco: p.preco, saldo: p.estoque_atual, min: p.area_minima })));
    expect(r).toContainEqual({ ref: 'RL-01', nome: 'Antigo', preco: 150, saldo: 8, min: 1.5 });
    expect(r).toContainEqual({ ref: 'DV-03', nome: 'DAY NIGHT', preco: 300, saldo: 4, min: 1 });
});

// ─── Tecido, material e kit seguem iguais ───────────────────────────────

test('produtos e persianas na mesma importacao vao cada um para o seu lugar', async ({ page }) => {
    await abrirCatalogo(page);
    await page.click('text=📥 Importar tabela');
    await page.locator('#imp-colar').fill(COLADO);
    await page.selectOption('#imp-fornecedor', '7');
    await page.fill('#imp-markup', '50');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.evaluate(() => {
        _impEstado.planilha.abas['Tecidos'] = [
            ['CODIGO', 'NOME', 'LARGURA', 'PRECO'],
            ['T1', 'LINHO BELGA', '2,80', '60,00']
        ];
        _impEstado.planilha.ordem.push('Tecidos');
        _impEstado.abas['Dados colados'] = 'persiana';
        _impEstado.abas['Tecidos'] = 'tecido';
        _impRenderPasso(2);
    });
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.waitForFunction(() => _impEstado.passo === 4);
    await expect(page.locator('#imp-corpo')).toContainText('Gravar 4 item(ns)');
    await page.click('#imp-corpo button:has-text("Gravar")');
    await page.click('#sc-modal-ok');
    await page.waitForFunction(() => typeof db !== 'undefined' && db.persianas.length === 3);
    const r = await page.evaluate(() => ({ pers: db.persianas.map(p => p.referencia), tec: db.catalogo.map(c => c.referencia) }));
    expect(r.pers).toEqual(['RL-01', 'RM-02', 'DV-03']);
    expect(r.tec).toEqual(['T1']);
});

test('tecido marcado com codigo de persiana existente nao grava', async ({ page }) => {
    await abrirCatalogo(page, {
        pers: [{ id: 5, referencia: 'T1', modelo: 'Rolô', nome: 'P', unidade: 'm²', preco_custo: 10, preco: 20, estoque_atual: 0 }]
    });
    await page.click('text=📥 Importar tabela');
    await page.locator('#imp-colar').fill('CODIGO\tNOME\tLARGURA\tPRECO\nT1\tLINHO BELGA\t2,80\t60,00');
    await page.selectOption('#imp-fornecedor', '7');
    await page.fill('#imp-markup', '50');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.locator('#imp-corpo tbody select').first().selectOption('tecido');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.click('#imp-corpo button:has-text("Continuar")');
    await page.waitForFunction(() => _impEstado.passo === 4);
    await page.click('#imp-corpo button:has-text("Gravar")');
    await expect(page.locator('#sc-modal-msg')).toContainText('já pertencem a persianas');
    expect(await page.evaluate(() => db.catalogo.length)).toBe(0);
});

test('coluna Cor: as cores do mesmo produto entram juntas e a cor vai para o nome', async ({ page }) => {
    const texto = [
        'Cód.\tDescrição\tModelo\tCor\tValor m²',
        'RL-10\tBlackout\tRolô\tBranco\t120,00',
        'RL-11\tBlackout\tRolô\tCinza\t120,00',
        'RL-12\tBlackout\tRolô\tCinza\t120,00'
    ].join('\n');
    await abrirCatalogo(page, {});
    await ateAConferencia(page, { texto });
    await page.click('#imp-corpo button:has-text("Gravar")');
    await page.click('#sc-modal-ok');
    await page.waitForFunction(() => typeof db !== 'undefined' && db.persianas.length === 2);
    const lista = await page.evaluate(() => db.persianas.map(p => ({ ref: p.referencia, nome: p.nome, cor: p.cor })));
    expect(lista).toEqual([{ ref: 'RL-10', nome: 'BLACKOUT BRANCO', cor: '' }, { ref: 'RL-11', nome: 'BLACKOUT CINZA', cor: '' }]);
});
