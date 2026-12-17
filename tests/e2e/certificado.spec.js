// Entrega 6 (pacote dez): certificado digital A1 em Configurar Empresa > Configuração Fiscal.
// Relogio fixo: 01/12/2026 (alguns testes usam outra data). Certificados falsos em tests/fixtures/certificado (senha teste123).
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const SENHA = 'teste123';
const fx = n => path.join(__dirname, '..', 'fixtures', 'certificado', n);
const HOJE = new Date(2026, 11, 1, 10, 0, 0);

async function abrir(page, extras, hoje) {
    await page.clock.setFixedTime(hoje || HOJE);
    await entrar(page, BASE, extras || {});
    await page.goto(BASE + '/empresa.html#fiscal');
    await expect(page.locator('#emp-cert-card')).toBeVisible();
    await expect(page.locator('#emp-cert-conferir, #emp-cert-trocar').first()).toBeVisible();
}
async function enviar(page, arquivo, senha) {
    if (arquivo) await page.locator('#emp-cert-arquivo').setInputFiles(fx(arquivo));
    await page.locator('#emp-cert-senha').fill(senha);
    await page.locator('#emp-cert-conferir').click();
}
// Tudo que ha em todos os bancos IndexedDB, como texto.
const despejarIdb = page => page.evaluate(async () => {
    const saida = {};
    for (const info of await indexedDB.databases()) {
        saida[info.name] = await new Promise((ok, erro) => {
            const r = indexedDB.open(info.name);
            r.onsuccess = () => {
                const db = r.result, lojas = Array.from(db.objectStoreNames), res = {};
                if (!lojas.length) { db.close(); ok(res); return; }
                const t = db.transaction(lojas, 'readonly');
                lojas.forEach(l => { const g = t.objectStore(l).getAll(); g.onsuccess = () => { res[l] = g.result.map(x => JSON.stringify(x, (k, v) => v instanceof ArrayBuffer ? 'bytes:' + v.byteLength : v)); }; });
                t.oncomplete = () => { db.close(); ok(res); };
                t.onerror = () => erro(t.error);
            };
            r.onerror = () => erro(r.error);
        });
    }
    return saida;
});
const temArquivo = page => page.evaluate(() => CertificadoA1.lerArquivo().then(r => r ? { nome: r.nome, tam: r.bytes.byteLength } : null));
const meta = page => page.evaluate(() => (JSON.parse(localStorage.getItem('sc_empresa') || '{}')).certificado || null);

test('senha errada mostra a mensagem e nada e guardado', async ({ page }) => {
    await abrir(page);
    await enviar(page, 'teste-aes.pfx', 'errada');
    await expect(page.locator('#emp-cert-msg')).toHaveText('Senha incorreta — confira e tente de novo.');
    expect(await temArquivo(page)).toBeNull();
    expect(await meta(page)).toBeNull();
    await expect(page.locator('#emp-cert-senha')).toHaveValue('');
});

test('arquivo que nao e certificado mostra a mensagem', async ({ page }) => {
    await abrir(page);
    await page.locator('#emp-cert-arquivo').setInputFiles({ name: 'x.pfx', mimeType: 'application/octet-stream', buffer: Buffer.from('nada a ver') });
    await page.locator('#emp-cert-senha').fill('x');
    await page.locator('#emp-cert-conferir').click();
    await expect(page.locator('#emp-cert-msg')).toHaveText('Este arquivo não é um certificado A1 (.pfx ou .p12) válido.');
    expect(await temArquivo(page)).toBeNull();
});

for (const arq of ['teste-aes.pfx', 'teste-3des.pfx']) {
    test(`senha certa (${arq}): mostra os dados, a senha nao e guardada e recarregar mantem`, async ({ page }) => {
        await abrir(page);
        await enviar(page, arq, SENHA);
        await expect(page.locator('#emp-cert-titular')).toHaveText('EMPRESA TESTE LTDA');
        await expect(page.locator('#emp-cert-cnpj')).toHaveText('12.345.678/0001-95');
        await expect(page.locator('#emp-cert-de')).toHaveText(/^\d{2}\/\d{2}\/\d{4}$/);
        await expect(page.locator('#emp-cert-ate')).toHaveText('04/01/2028');
        await expect(page.locator('#emp-cert-selo')).toHaveText('Válido');
        expect(await meta(page)).toMatchObject({ nome_arquivo: arq, titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2028-01-04' });
        expect((await temArquivo(page)).nome).toBe(arq);
        // a senha nao aparece em lugar nenhum
        const ls = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)]))));
        expect(ls).not.toContain(SENHA);
        const idb = await despejarIdb(page);
        expect(JSON.stringify(idb)).not.toContain(SENHA);
        expect(Object.keys(idb)).toContain('sctech_certificado');
        await page.reload();
        await expect(page.locator('#emp-cert-titular')).toHaveText('EMPRESA TESTE LTDA');
        await expect(page.locator('#emp-cert-selo')).toHaveText('Válido');
    });
}

test('salvar a pagina da empresa nao perde o certificado', async ({ page }) => {
    await abrir(page, { sc_empresa: { razao_social: 'TESTE LTDA' } });
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toBeVisible();
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();   // o Salvar fica na aba Dados da Empresa
    await page.locator('button', { hasText: 'Salvar Configurações' }).first().click();
    expect(await meta(page)).toMatchObject({ titular: 'EMPRESA TESTE LTDA' });
});

test('CNPJ do certificado diferente do da empresa mostra o aviso', async ({ page }) => {
    await abrir(page, { sc_empresa: { razao_social: 'TESTE LTDA', cnpj: '12.345.678/0001-95' } });
    await enviar(page, 'outro-cnpj.pfx', SENHA);
    await expect(page.locator('#emp-cert-cnpj')).toHaveText('98.765.432/0001-10');
    await expect(page.locator('#emp-cert-aviso-cnpj')).toHaveText('O CNPJ do certificado é diferente do CNPJ da empresa.');
});

test('mesmo CNPJ: sem aviso', async ({ page }) => {
    await abrir(page, { sc_empresa: { razao_social: 'TESTE LTDA', cnpj: '12.345.678/0001-95' } });
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toBeVisible();
    await expect(page.locator('#emp-cert-aviso-cnpj')).toHaveCount(0);
});

test('certificado vencido mostra Vencido', async ({ page }) => {
    await abrir(page, {}, new Date(2028, 1, 1, 10, 0, 0));
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-selo')).toHaveText('Vencido');
});

test('faltando 30 dias ou menos mostra Vence em N dias', async ({ page }) => {
    await abrir(page, {}, new Date(2027, 11, 20, 10, 0, 0));
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-selo')).toHaveText('Vence em 15 dias');
});

test('Trocar so substitui quando a nova conferencia da certo; Remover limpa', async ({ page }) => {
    await abrir(page);
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toHaveText('EMPRESA TESTE LTDA');
    await page.locator('#emp-cert-trocar').click();
    await enviar(page, 'outro-cnpj.pfx', 'errada');
    await expect(page.locator('#emp-cert-msg')).toHaveText('Senha incorreta — confira e tente de novo.');
    expect((await temArquivo(page)).nome).toBe('teste-aes.pfx');
    expect((await meta(page)).titular).toBe('EMPRESA TESTE LTDA');
    await enviar(page, 'outro-cnpj.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toHaveText('OUTRA EMPRESA SA');
    expect((await temArquivo(page)).nome).toBe('outro-cnpj.pfx');
    await page.locator('#emp-cert-remover').click();
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#emp-cert-arquivo')).toBeVisible();
    expect(await temArquivo(page)).toBeNull();
    expect(await meta(page)).toBeNull();
});

test('dados sem arquivo: pede para anexar de novo', async ({ page }) => {
    await abrir(page, { sc_empresa: { razao_social: 'X', certificado: { nome_arquivo: 'a.pfx', titular: 'T', cnpj: '12345678000195', valido_de: '2026-01-01', valido_ate: '2028-01-04' } } });
    await expect(page.locator('#emp-cert-corpo')).toContainText('O arquivo do certificado não está neste computador. Anexe de novo.');
    await expect(page.locator('#emp-cert-arquivo')).toBeVisible();
});

test('restaurar um backup nao apaga o arquivo guardado (que fica sem dados: pede so a senha)', async ({ page }) => {
    await abrir(page);
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toBeVisible();
    await page.evaluate(() => { window.__marca = 1; });
    await page.evaluate(json => importarDados({ target: { files: [new File([json], 'b.json')], value: '' } }),
        JSON.stringify({ clientes: [], catalogo: [], pedidos: [], empresa: { razao_social: 'DO BACKUP' } }));
    await page.locator('#sc-modal-ok').click();
    await expect.poll(() => page.evaluate(() => window.__marca).catch(() => 'navegando')).toBeUndefined();
    await page.waitForLoadState('load');
    await expect(page.locator('#emp-cert-corpo')).toContainText('Há um certificado guardado. Digite a senha para conferir.');
    expect((await temArquivo(page)).nome).toBe('teste-aes.pfx');
    await expect(page.locator('#emp-cert-arquivo')).toHaveCount(0);
    await page.locator('#emp-cert-senha').fill(SENHA);
    await page.locator('#emp-cert-conferir').click();
    await expect(page.locator('#emp-cert-titular')).toHaveText('EMPRESA TESTE LTDA');
});

test('o arquivo de backup exportado nao carrega o certificado nem a senha', async ({ page }) => {
    await abrir(page);
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toBeVisible();
    const json = await page.evaluate(() => JSON.stringify(_dadosExportacao(false)));
    expect(json).not.toContain(SENHA);
    expect(json).not.toContain('bytes');
});

// ---------- rodada 1 da revisao ----------
test('dados de OUTRO arquivo (ou sem sha256) nao sao mostrados: pede a senha do arquivo guardado', async ({ page }) => {
    await abrir(page);
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toHaveText('EMPRESA TESTE LTDA');
    // dados de outro computador/arquivo
    await page.evaluate(() => {
        const e = JSON.parse(localStorage.getItem('sc_empresa'));
        e.certificado = Object.assign({}, e.certificado, { titular: 'TITULAR DE OUTRO ARQUIVO', sha256: 'abc123' });
        localStorage.setItem('sc_empresa', JSON.stringify(e));
    });
    await page.reload();
    await expect(page.locator('#emp-cert-corpo')).toContainText('Há um certificado guardado. Digite a senha para conferir.');
    await expect(page.locator('#emp-cert-corpo')).not.toContainText('TITULAR DE OUTRO ARQUIVO');
    await expect(page.locator('#emp-cert-selo')).toHaveCount(0);
    // sem sha256 (dados antigos): mesma coisa
    await page.evaluate(() => {
        const e = JSON.parse(localStorage.getItem('sc_empresa'));
        delete e.certificado.sha256;
        localStorage.setItem('sc_empresa', JSON.stringify(e));
    });
    await page.reload();
    await expect(page.locator('#emp-cert-titular')).toHaveCount(0);
    await page.locator('#emp-cert-senha').fill(SENHA);
    await page.locator('#emp-cert-conferir').click();
    await expect(page.locator('#emp-cert-titular')).toHaveText('EMPRESA TESTE LTDA');
    expect((await meta(page)).sha256).toMatch(/^[0-9a-f]{64}$/);
});

async function arquivoSemDados(page) {
    await abrir(page);
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toBeVisible();
    await page.evaluate(() => { const e = JSON.parse(localStorage.getItem('sc_empresa')); delete e.certificado; localStorage.setItem('sc_empresa', JSON.stringify(e)); });
    await page.reload();
    await expect(page.locator('#emp-cert-corpo')).toContainText('Há um certificado guardado.');
}

test('arquivo sem dados: Usar outro arquivo so substitui com sucesso', async ({ page }) => {
    await arquivoSemDados(page);
    await page.locator('#emp-cert-outro').click();
    await expect(page.locator('#emp-cert-arquivo')).toBeVisible();
    await enviar(page, 'outro-cnpj.pfx', 'errada');
    await expect(page.locator('#emp-cert-msg')).toHaveText('Senha incorreta — confira e tente de novo.');
    expect((await temArquivo(page)).nome).toBe('teste-aes.pfx');
    await enviar(page, 'outro-cnpj.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toHaveText('OUTRA EMPRESA SA');
    expect((await temArquivo(page)).nome).toBe('outro-cnpj.pfx');
});

test('arquivo sem dados: Remover apaga o arquivo', async ({ page }) => {
    await arquivoSemDados(page);
    await page.locator('#emp-cert-remover').click();
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#emp-cert-arquivo')).toBeVisible();
    expect(await temArquivo(page)).toBeNull();
});

test('armazenamento cheio ao guardar os dados: volta o arquivo anterior e avisa', async ({ page }) => {
    await abrir(page);
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toBeVisible();
    await page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k === 'sc_empresa') throw new DOMException('cheio', 'QuotaExceededError'); return orig.call(this, k, v); };
    });
    await page.locator('#emp-cert-trocar').click();
    await enviar(page, 'outro-cnpj.pfx', SENHA);
    await expect(page.locator('#emp-cert-msg')).toHaveText('Não foi possível guardar os dados do certificado (o armazenamento do navegador está cheio).');
    expect((await temArquivo(page)).nome).toBe('teste-aes.pfx');
    expect((await meta(page)).titular).toBe('EMPRESA TESTE LTDA');
});

test('armazenamento cheio sem certificado anterior: o arquivo novo nao fica guardado', async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k === 'sc_empresa') throw new DOMException('cheio', 'QuotaExceededError'); return orig.call(this, k, v); };
    });
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-msg')).toHaveText('Não foi possível guardar os dados do certificado (o armazenamento do navegador está cheio).');
    expect(await temArquivo(page)).toBeNull();
});

test('falha ao apagar o arquivo: Remover avisa e mantem os dados', async ({ page }) => {
    await abrir(page);
    await enviar(page, 'teste-aes.pfx', SENHA);
    await expect(page.locator('#emp-cert-titular')).toBeVisible();
    await page.evaluate(() => { IDBObjectStore.prototype.delete = function () { throw new Error('bloqueado'); }; });
    await page.locator('#emp-cert-remover').click();
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#emp-cert-msg')).toHaveText('Não foi possível apagar o arquivo do certificado. Tente de novo.');
    expect((await meta(page)).titular).toBe('EMPRESA TESTE LTDA');
    expect((await temArquivo(page)).nome).toBe('teste-aes.pfx');
    await expect(page.locator('#emp-cert-titular')).toBeVisible();
});

test('salvar a empresa durante o Trocar nao apaga o formulario aberto', async ({ page }) => {
    await abrir(page, { sc_empresa: { razao_social: 'TESTE LTDA' } });
    await enviar(page, 'teste-aes.pfx', SENHA);
    await page.locator('#emp-cert-trocar').click();
    await page.locator('#emp-cert-senha').fill('rascunho');
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();   // o Salvar fica na aba Dados da Empresa
    await page.locator('button', { hasText: 'Salvar Configurações' }).first().click();
    await expect(page.locator('#emp-cert-senha')).toHaveValue('rascunho');
});
