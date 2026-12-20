// Seletor fiscal com busca: tabela fake (sem o NCM real de 4,4 MB), montado em empresa.html.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const FAKE = {
    meta: { nome: 'ncm', titulo: 'NCM', gerado_em: '2026-12-01', vigente_em: '2026-12-01', total: 4 },
    itens: [
        { codigo: '39253000', descricao: 'Persianas, venezianas e artefatos semelhantes, de plásticos' },
        { codigo: '63039100', descricao: 'Cortinas de algodão <b>& forros</b>' },
        { codigo: '63039200', descricao: 'Cortinas de fibras sintéticas' },
        { codigo: '94039900', descricao: 'Partes de móveis' }
    ]
};

async function abrir(page, largura) {
    if (largura) await page.setViewportSize({ width: largura, height: 800 });
    await page.addInitScript(f => { window.TabelasFiscais = window.TabelasFiscais || {}; window.TabelasFiscais.ncm = f; }, FAKE);
    await entrar(page, BASE);
    await page.goto(BASE + '/empresa.html');
    await page.evaluate(() => {
        const d = document.createElement('div'); d.id = 'teste-sf'; d.style.cssText = 'padding:16px;position:relative;z-index:9999;background:inherit';
        document.body.prepend(d);
        window.__mudou = [];
    });
}
const montar = (page, extra) => page.evaluate(e => {
    const el = document.createElement('div'); document.getElementById('teste-sf').appendChild(el);
    SeletorFiscal.montar(el, Object.assign({ id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM' }, e || {}));
    document.getElementById('sf-ncm').addEventListener('change', ev => window.__mudou.push(ev.target.value));
}, extra);
const hid = page => page.locator('#sf-ncm');

test('digitar venez lista 39253000; Enter grava no hidden e dispara change', async ({ page }) => {
    await abrir(page);
    await montar(page);
    const campo = page.locator('#sf-ncm-busca');
    await expect(campo).toHaveAttribute('role', 'combobox');
    await campo.fill('venez');
    await expect(campo).toHaveAttribute('aria-expanded', 'true');
    const ops = page.locator('#sf-ncm-lista [role=option]');
    await expect(ops).toHaveCount(1);
    await expect(ops.first()).toContainText('39253000');
    await campo.press('Enter');
    await expect(hid(page)).toHaveValue('39253000');
    expect(await page.evaluate(() => window.__mudou)).toEqual(['39253000']);
    await expect(page.locator('#sf-ncm-atual')).toContainText('39253000 — Persianas');
    await expect(campo).toHaveAttribute('aria-expanded', 'false');
});

test('setas mudam o ativo, Esc fecha, descricao com < e & aparece como texto', async ({ page }) => {
    await abrir(page);
    await montar(page);
    const campo = page.locator('#sf-ncm-busca');
    await campo.fill('cortinas');
    const ops = page.locator('#sf-ncm-lista [role=option]');
    await expect(ops).toHaveCount(2);
    await expect(ops.nth(0)).toContainText('<b>& forros</b>');
    expect(await page.locator('#sf-ncm-lista b').count()).toBe(0);
    await campo.press('ArrowDown');
    await expect(ops.nth(0)).toHaveClass(/ativa/);
    const id0 = await ops.nth(0).getAttribute('id');
    await expect(campo).toHaveAttribute('aria-activedescendant', id0);
    await campo.press('ArrowDown');
    await expect(ops.nth(1)).toHaveClass(/ativa/);
    await campo.press('ArrowUp');
    await expect(ops.nth(0)).toHaveClass(/ativa/);
    await campo.press('Escape');
    await expect(campo).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#sf-ncm-lista')).toBeHidden();
    await expect(hid(page)).toHaveValue('');
});

test('clique escolhe; x limpa e dispara change; limpar(id) tambem', async ({ page }) => {
    await abrir(page);
    await montar(page);
    const campo = page.locator('#sf-ncm-busca');
    await campo.fill('63039200');
    await expect(page.locator('#sf-ncm-lista [role=option]')).toHaveCount(1);
    await page.locator('#sf-ncm-lista [role=option]').first().click();
    await expect(hid(page)).toHaveValue('63039200');
    await page.getByRole('button', { name: /Limpar NCM/ }).click();
    await expect(hid(page)).toHaveValue('');
    await expect(page.locator('#sf-ncm-atual')).toBeHidden();
    await campo.fill('9403');
    await campo.press('Enter');
    await expect(hid(page)).toHaveValue('94039900');
    await page.evaluate(() => SeletorFiscal.limpar('sf-ncm'));
    await expect(hid(page)).toHaveValue('');
    expect(await page.evaluate(() => window.__mudou)).toEqual(['63039200', '', '94039900', '']);
});

test('valor inicial existente e inexistente; tabela ausente mostra mensagem', async ({ page }) => {
    await abrir(page);
    await montar(page, { valor: '63039100' });
    await expect(page.locator('#sf-ncm-atual')).toHaveText('63039100 — Cortinas de algodão <b>& forros</b>');
    await page.evaluate(() => {
        const el = document.createElement('div'); document.getElementById('teste-sf').appendChild(el);
        SeletorFiscal.montar(el, { id: 'sf-x', tabela: 'ncm', rotulo: 'X', valor: '11111111' });
        const el2 = document.createElement('div'); document.getElementById('teste-sf').appendChild(el2);
        SeletorFiscal.montar(el2, { id: 'sf-y', tabela: 'cest', rotulo: 'Y' });
    });
    await expect(page.locator('#sf-x-atual')).toHaveText('11111111 — não encontrado na tabela');
    await page.route(/tabelas-fiscais\/cest\.js/, r => r.fulfill({ status: 404, body: '' }));
    await page.locator('#sf-y-busca').focus();
    await expect(page.locator('#sf-y-lista')).toContainText('Não foi possível carregar a tabela CEST. Recarregue a página.');
});

test('390 px sem rolagem horizontal e tema escuro com fundo nao branco', async ({ page }) => {
    await abrir(page, 390);
    await montar(page);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await page.locator('#sf-ncm-busca').fill('cortinas');
    await expect(page.locator('#sf-ncm-lista [role=option]').first()).toBeVisible();
    const r = await page.evaluate(() => ({
        sobra: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        campo: getComputedStyle(document.getElementById('sf-ncm-busca')).backgroundColor,
        lista: getComputedStyle(document.getElementById('sf-ncm-lista')).backgroundColor
    }));
    expect(r.sobra).toBeLessThanOrEqual(0);
    expect(r.campo).not.toBe('rgb(255, 255, 255)');
    expect(r.lista).not.toBe('rgb(255, 255, 255)');
});

test('remontar no mesmo id preserva o hidden e o ouvinte direto; a instancia antiga nao reage', async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => {
        const el = document.createElement('div'); el.id = 'sf-el'; document.getElementById('teste-sf').appendChild(el);
        SeletorFiscal.montar(el, { id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM' });
        window.__hid = document.getElementById('sf-ncm');
        window.__hid.addEventListener('change', ev => window.__mudou.push(ev.target.value));
        SeletorFiscal.montar(el, { id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM', valor: '94039900' });
    });
    expect(await page.evaluate(() => document.getElementById('sf-ncm') === window.__hid)).toBe(true);
    await expect(page.locator('#sf-el #sf-ncm-busca')).toHaveCount(1);
    await expect(hid(page)).toHaveValue('94039900');
    const campo = page.locator('#sf-ncm-busca');
    await campo.fill('venez');
    await expect(page.locator('#sf-ncm-lista [role=option]')).toHaveCount(1);
    await campo.press('Enter');
    await expect(hid(page)).toHaveValue('39253000');
    expect(await page.evaluate(() => window.__mudou)).toEqual(['39253000']);
    // instancia antiga: nenhum temporizador seu mexe no novo DOM
    await page.waitForTimeout(400);
    await expect(page.locator('#sf-ncm-lista')).toBeHidden();
});

test('carga lenta que termina depois do blur deixa a lista fechada', async ({ page }) => {
    await abrir(page);
    await page.route(/tabelas-fiscais\/cest\.js/, async r => {
        await new Promise(res => setTimeout(res, 800));
        await r.fulfill({ status: 200, contentType: 'application/javascript', body: "window.TabelasFiscais=window.TabelasFiscais||{};window.TabelasFiscais.cest={meta:{nome:'cest',titulo:'CEST',gerado_em:'2026-12-01'},itens:[{codigo:'1000100',descricao:'Teste'}]};" });
    });
    await page.evaluate(() => {
        const el = document.createElement('div'); document.getElementById('teste-sf').appendChild(el);
        SeletorFiscal.montar(el, { id: 'sf-c', tabela: 'cest', rotulo: 'CEST' });
    });
    await page.locator('#sf-c-busca').focus();
    await page.locator('#sf-c-busca').blur();
    await page.waitForFunction(() => window.TabelasFiscaisCore.disponivel('cest'));
    await page.waitForTimeout(200);
    await expect(page.locator('#sf-c-busca')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#sf-c-lista')).toBeHidden();
});

test('filtro e data sao respeitados', async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => {
        TabelasFiscaisCore.registrar('cfop', { meta: { nome: 'cfop', titulo: 'CFOP', gerado_em: '2026-12-01' }, itens: [
            { codigo: '5101', descricao: 'Venda producao' }, { codigo: '6101', descricao: 'Venda interestadual' },
            { codigo: '5102', descricao: 'Venda antiga', fim: '2020-12-31' }
        ] });
        const el = document.createElement('div'); document.getElementById('teste-sf').appendChild(el);
        SeletorFiscal.montar(el, { id: 'sf-f', tabela: 'cfop', rotulo: 'CFOP', filtro: i => i.codigo.startsWith('5'), data: '2026-12-20' });
    });
    await page.locator('#sf-f-busca').fill('venda');
    const ops = page.locator('#sf-f-lista [role=option]');
    await expect(ops).toHaveCount(1);
    await expect(ops.first()).toContainText('5101');
    await expect(page.locator('#sf-f-lista')).toHaveAttribute('aria-label', 'CFOP');
});

const CEST_LENTO = "window.TabelasFiscais=window.TabelasFiscais||{};window.TabelasFiscais.cest={meta:{nome:'cest',titulo:'CEST',gerado_em:'2026-12-01'},itens:[{codigo:'1000100',descricao:'Teste'}]};";

test('Esc durante a carga lenta cancela: a lista nao abre quando a carga termina', async ({ page }) => {
    await abrir(page);
    await page.route(/tabelas-fiscais\/cest\.js/, async r => {
        await new Promise(res => setTimeout(res, 800));
        await r.fulfill({ status: 200, contentType: 'application/javascript', body: CEST_LENTO });
    });
    await page.evaluate(() => {
        const el = document.createElement('div'); document.getElementById('teste-sf').appendChild(el);
        SeletorFiscal.montar(el, { id: 'sf-c', tabela: 'cest', rotulo: 'CEST' });
    });
    await page.locator('#sf-c-busca').focus();
    await page.locator('#sf-c-busca').press('Escape');
    await page.waitForFunction(() => window.TabelasFiscaisCore.disponivel('cest'));
    await page.waitForTimeout(200);
    await expect(page.locator('#sf-c-busca')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#sf-c-lista')).toBeHidden();
});

test('remontar com debounce pendente: o temporizador antigo nao roda', async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => {
        const el = document.createElement('div'); el.id = 'sf-el'; document.getElementById('teste-sf').appendChild(el);
        SeletorFiscal.montar(el, { id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM' });
        window.__antigaLista = document.getElementById('sf-ncm-lista');
        window.__buscas = 0;
        for (const fn of ['buscar', 'disponivel', 'carregar']) {
            const orig = TabelasFiscaisCore[fn];
            TabelasFiscaisCore[fn] = function () { window.__buscas++; return orig.apply(this, arguments); };
        }
        const antes0 = () => { window.__buscas = 0; };
        const b = document.getElementById('sf-ncm-busca');
        b.value = 'cortinas';
        b.dispatchEvent(new Event('input', { bubbles: true }));
        SeletorFiscal.montar(el, { id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM' });
        antes0();
    });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__buscas)).toBe(0);
    expect(await page.evaluate(() => window.__antigaLista.children.length)).toBe(0);
});

test('montar o mesmo id em outro container remove o DOM antigo (sem ids duplicados)', async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => {
        const a = document.createElement('div'), b = document.createElement('div');
        document.getElementById('teste-sf').append(a, b);
        SeletorFiscal.montar(a, { id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM' });
        SeletorFiscal.montar(b, { id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM' });
    });
    await expect(page.locator('#sf-ncm-busca')).toHaveCount(1);
    await expect(page.locator('input[id="sf-ncm"]')).toHaveCount(1);
});

test('mesmo id em outro container preserva o resto do conteudo do container antigo', async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => {
        const a = document.createElement('div'), b = document.createElement('div');
        a.id = 'cont-a'; document.getElementById('teste-sf').append(a, b);
        SeletorFiscal.montar(a, { id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM' });
        const p = document.createElement('p'); p.id = 'outro'; p.textContent = 'fica'; a.appendChild(p);
        SeletorFiscal.montar(b, { id: 'sf-ncm', tabela: 'ncm', rotulo: 'NCM' });
    });
    await expect(page.locator('#cont-a #sf-ncm-busca')).toHaveCount(0);
    await expect(page.locator('#cont-a #outro')).toHaveCount(1);
});
