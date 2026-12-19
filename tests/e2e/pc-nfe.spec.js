// Pacote de atualizacoes, entrega 4: NF-e anexada aos pedidos de compra (Fornecedores > Pedidos de compra).
// Anexar XML (+ PDF opcional), conferencias, chave repetida, ver PDF / baixar XML / remover, selo, conta a pagar,
// "Importar nota" com chave ja anexada e backup (o PDF do pedido de compra tem de sobreviver ao exportar/importar).
// Relogio fixo: 30/11/2026.
const { test, expect } = require('@playwright/test');
const path = require('node:path');
const fs = require('node:fs');
const { entrar, abrirLancamentos } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 10, 30, 10, 0, 0);
const FIX = n => path.join(__dirname, '..', 'fixtures', n);
const CHAVE = '35261111222333000181550010000004561000004560';
const PDF_TXT = '%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF';
const PDF_OK = { name: 'danfe.pdf', mimeType: 'application/pdf', buffer: Buffer.from(PDF_TXT) };
const PDF_FALSO = { name: 'falso.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<html><script>alert(1)</script></html>') };
const OITO = Array.from(Buffer.from(PDF_TXT)).slice(0, 8);

const FORN = [
    { id: 7, nome: 'RC Tecidos', cnpj: '11.222.333/0001-81' },
    { id: 8, nome: 'Alfa Trilhos', cnpj: '55.666.777/0001-88' }
];
const it = v => [{ tipo: 'material', item_id: 1, item_nome: 'X', unidade: 'm', quantidade: 1, preco_unit: v, subtotal: v }];
const pc = (id, forn, status, valor, extra) => Object.assign({
    id, fornecedor_id: forn, fornecedor_nome: forn === 7 ? 'RC Tecidos' : 'Alfa Trilhos',
    data_criacao: new Date(2026, 10, 20).getTime(), status, itens: it(valor)
}, extra || {});
const CP = extra => Object.assign({
    id: 900, pedido_id: null, pedido_compra_id: 26001, tipo: 'variavel', categoria: 'tecido', descricao: 'Pedido de compra #26001',
    credor_nome: 'RC Tecidos', cnpj_fornecedor: '11.222.333/0001-81', valor: 1000, data_vencimento: '2026-12-10', data_pagamento: null, status: 'Pendente'
}, extra || {});
const NFE_SEMENTE = extra => Object.assign({ id: 111, chave: CHAVE, numero: '456', serie: '1', valor: 1000, data_emissao: '2026-11-24', emitente_doc: '11222333000181', emitente_nome: 'X', xml: '<a/>', tem_pdf: false }, extra || {});
const ler = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const idbBytes = (page, id) => page.evaluate(async i => { const b = await NfArquivos.ler(i); return b ? Array.from(b.slice(0, 8)) : null; }, id);

async function abrir(page, pcs, extras, url) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_forn: FORN, sc_pc: pcs }, extras || {}));
    await page.goto(BASE + (url || '/fornecedores.html?tab=pedidos'));
}
const linha = (page, id) => page.locator(`#tb-pedidos-compra tr[data-pc-id="${id}"]`);
async function abrirJanela(page, id) {
    await linha(page, id).locator('.pc-nfe-btn').click();
    await expect(page.locator('#pcnfe-janela')).toBeVisible();
}
async function anexar(page, id, xml, pdf) {
    await abrirJanela(page, id);
    await page.locator('#pcnfe-btn-anexar').click();
    await page.setInputFiles('#pcnfe-xml', xml || FIX('nfe-compra.xml'));
    if (pdf) await page.setInputFiles('#pcnfe-pdf', pdf);
}
async function anexarESalvar(page, id, xml, pdf) {
    await anexar(page, id, xml, pdf);
    await expect(page.locator('#pcnfe-salvar')).toBeEnabled();
    await page.locator('#pcnfe-salvar').click();
    await expect(page.locator('#pcnfe-janela .nf-linha')).not.toHaveCount(0);
}
async function importar(page, json) {
    await page.evaluate(() => { window.__marca = 1; });
    await page.evaluate(j => importarDados({ target: { files: [new File([j], 'b.json')], value: '' } }), json);
    await page.locator('#sc-modal-ok').click();
    await expect.poll(() => page.evaluate(() => window.__marca).catch(() => 'navegando')).toBeUndefined();
    await page.waitForFunction(() => typeof db !== 'undefined');
}

test('anexar o XML preenche os dados, grava no pedido e mostra o selo na lista', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000)]);
    await anexar(page, 26001);
    await expect(page.locator('#pcnfe-lido')).toContainText('NF-e nº 456 / série 1');
    await expect(page.locator('#pcnfe-lido')).toContainText('R$ 1.000,00');
    await expect(page.locator('#pcnfe-lido')).toContainText('Tecidos Fornecedor Exemplo Ltda (11.222.333/0001-81)');
    await expect(page.locator('#pcnfe-avisos')).toBeHidden();
    await page.locator('#pcnfe-salvar').click();
    await expect(page.locator('#pcnfe-janela .nf-linha')).toHaveCount(1);
    const nfe = (await ler(page, 'sc_pc'))[0].nfes[0];
    expect(nfe).toMatchObject({ chave: CHAVE, numero: '456', serie: '1', data_emissao: '2026-11-24', valor: 1000, emitente_doc: '11222333000181', emitente_nome: 'Tecidos Fornecedor Exemplo Ltda', tem_pdf: false, xml_nome: 'nfe-compra.xml' });
    expect(nfe.xml).toContain('<nNF>456</nNF>');
    await expect(linha(page, 26001).locator('.pc-nfe-selo')).toHaveText('🧾 NF-e nº 456');
});

test('pedido Recebido (bloqueado) aceita anexar; a conta a pagar do pedido recebe a chave e o numero', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Recebido', 1000, { conta_pagar_gerada: true })], { sc_cp: [CP(), CP({ id: 901, pedido_compra_id: 99999, descricao: 'outra' })] });
    await anexarESalvar(page, 26001);
    const cps = await ler(page, 'sc_cp');
    expect(cps.find(c => c.id === 900)).toMatchObject({ chave_acesso: CHAVE, numero_documento: '456' });
    expect(cps.find(c => c.id === 901).chave_acesso).toBeUndefined();
    expect((await ler(page, 'sc_pc'))[0].status).toBe('Recebido');
});

test('gerar a conta a pagar depois de anexar a NF-e leva a chave para a conta', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Recebido', 1000)]);
    await anexarESalvar(page, 26001);
    await page.evaluate(() => gerarContaPagarPC(db.pedidos_compra[0], { valor: 1000, modo: 'avista', hoje: '2026-11-30', vencimento: '2026-12-15', numParcelas: 1, intervaloDias: 30 }));
    const cps = await ler(page, 'sc_cp');
    expect(cps).toHaveLength(1);
    expect(cps[0]).toMatchObject({ pedido_compra_id: 26001, chave_acesso: CHAVE });
});

test('avisos amarelos: emitente diferente do fornecedor e soma diferente do pedido; ainda deixa salvar', async ({ page }) => {
    await abrir(page, [pc(26002, 8, 'Rascunho', 1500)]);
    await anexar(page, 26002);
    const av = page.locator('#pcnfe-avisos .nf-aviso');
    await expect(av).toHaveCount(2);
    await expect(av.nth(0)).toHaveText('O emitente da nota (CNPJ 11.222.333/0001-81) não é o fornecedor deste pedido.');
    await expect(av.nth(1)).toHaveText('As notas somam R$ 1.000,00 (com frete e impostos) e o pedido R$ 1.500,00.');
    await expect(page.locator('#pcnfe-salvar')).toBeEnabled();
    await page.locator('#pcnfe-salvar').click();
    await expect(page.locator('#pcnfe-janela .nf-linha')).toHaveCount(1);
});

test('varias notas no mesmo pedido: a soma e conferida contra o total', async ({ page }) => {
    const parcial = NFE_SEMENTE({ chave: '9'.repeat(44), numero: '1', valor: 500 });
    await abrir(page, [pc(26001, 7, 'Enviado', 1500, { nfes: [parcial] })]);
    await anexar(page, 26001);
    await expect(page.locator('#pcnfe-lido')).toBeVisible();
    await expect(page.locator('#pcnfe-avisos')).toBeHidden();   // 500 + 1000 = 1500
    await page.locator('#pcnfe-salvar').click();
    await expect(page.locator('#pcnfe-janela .nf-linha')).toHaveCount(2);
    await expect(linha(page, 26001).locator('.pc-nfe-selo')).toHaveText('🧾 NF-e nº 1, 456');
});

test('chave ja anexada a outro pedido e recusada; mesma chave no mesmo pedido tambem', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000), pc(26003, 7, 'Enviado', 1000, { nfes: [NFE_SEMENTE()] })]);
    await anexar(page, 26001);
    await expect(page.locator('#pcnfe-msg-xml')).toHaveText('Esta nota já está anexada ao pedido de compra #26003.');
    await expect(page.locator('#pcnfe-salvar')).toBeDisabled();
    await page.locator('#pcnfe-janela .modal-close').click();
    await abrirJanela(page, 26003);
    await page.locator('#pcnfe-btn-anexar').click();
    await page.setInputFiles('#pcnfe-xml', FIX('nfe-compra.xml'));
    await expect(page.locator('#pcnfe-msg-xml')).toHaveText('Esta nota já está anexada a este pedido de compra.');
    expect((await ler(page, 'sc_pc')).find(p => p.id === 26001).nfes).toBeUndefined();
});

test('XML que nao e NF-e e recusado', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000)]);
    await anexar(page, 26001, { name: 'x.xml', mimeType: 'text/xml', buffer: Buffer.from('<?xml version="1.0"?><pedido><item>1</item></pedido>') });
    await expect(page.locator('#pcnfe-msg-xml')).toHaveText('Este arquivo não é o XML de uma NF-e.');
    await expect(page.locator('#pcnfe-salvar')).toBeDisabled();
    await page.setInputFiles('#pcnfe-xml', FIX('nfse-abrasf.xml'));   // NFS-e tambem nao e NF-e
    await expect(page.locator('#pcnfe-msg-xml')).toHaveText('Este arquivo não é o XML de uma NF-e.');
    await page.setInputFiles('#pcnfe-xml', FIX('nfe-compra.xml'));
    await expect(page.locator('#pcnfe-msg-xml')).toBeHidden();
    await expect(page.locator('#pcnfe-salvar')).toBeEnabled();
});

test('PDF real e aceito (vai para o IndexedDB, nao para o localStorage); PDF falso e recusado', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000)]);
    await anexar(page, 26001, null, PDF_FALSO);
    await expect(page.locator('#pcnfe-msg-pdf')).toHaveText('Este arquivo não é um PDF.');
    await expect(page.locator('#pcnfe-salvar')).toBeDisabled();
    await page.setInputFiles('#pcnfe-pdf', PDF_OK);
    await expect(page.locator('#pcnfe-msg-pdf')).toBeHidden();
    await expect(page.locator('#pcnfe-salvar')).toBeEnabled();
    await page.locator('#pcnfe-salvar').click();
    await expect(page.locator('#pcnfe-janela .nf-linha')).toHaveCount(1);
    const p0 = (await ler(page, 'sc_pc'))[0];
    expect(p0.nfes[0]).toMatchObject({ tem_pdf: true, pdf_nome: 'danfe.pdf', pdf_tamanho: PDF_TXT.length });
    expect(JSON.stringify(p0)).not.toContain('JVBER');
    expect(await idbBytes(page, `pc:26001:${p0.nfes[0].id}`)).toEqual(OITO);
});

test('Ver PDF abre application/pdf, Baixar XML baixa o .xml original e sem PDF avisa', async ({ page }) => {
    await page.addInitScript(() => {
        window.__abertos = [];
        window.open = u => { window.__abertos.push(u); return {}; };
        const cria = URL.createObjectURL.bind(URL);
        window.__blobs = [];
        URL.createObjectURL = b => { window.__blobs.push(b); return cria(b); };
    });
    await abrir(page, [pc(26001, 7, 'Enviado', 1000)]);
    await anexarESalvar(page, 26001, null, PDF_OK);
    await page.locator('#pcnfe-janela').getByRole('button', { name: 'Ver PDF' }).click();
    await expect.poll(() => page.evaluate(() => window.__abertos.length)).toBe(1);
    expect(await page.evaluate(() => window.__blobs.at(-1).type)).toBe('application/pdf');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#pcnfe-janela').getByRole('button', { name: 'Baixar XML' }).click()]);
    expect(dl.suggestedFilename()).toBe('nfe-compra.xml');
    expect(fs.readFileSync(await dl.path(), 'utf8')).toContain('<nNF>456</nNF>');
    await page.evaluate(() => { db.pedidos_compra[0].nfes[0].tem_pdf = false; });
    await page.locator('#pcnfe-janela').getByRole('button', { name: 'Ver PDF' }).click();
    await expect(page.locator('#sc-modal-msg')).toContainText('PDF não anexado');
});

test('Remover confirma, apaga a nota, o PDF e a chave da conta; o selo some', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000, { conta_pagar_gerada: true })], { sc_cp: [CP()] });
    await anexarESalvar(page, 26001, null, PDF_OK);
    const nfeId = (await ler(page, 'sc_pc'))[0].nfes[0].id;
    await page.locator('#pcnfe-janela .pcnfe-remover').click();
    await expect(page.locator('#sc-modal-msg')).toContainText('Remover a NF-e nº 456');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#pcnfe-janela .nf-linha')).toHaveCount(0);
    expect((await ler(page, 'sc_pc'))[0].nfes).toEqual([]);
    await expect.poll(() => idbBytes(page, `pc:26001:${nfeId}`)).toBeNull();
    expect((await ler(page, 'sc_cp'))[0].chave_acesso).toBeUndefined();
    await expect(linha(page, 26001).locator('.pc-nfe-selo')).toHaveCount(0);
});

test('excluir o pedido de compra apaga o PDF da NF-e', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Rascunho', 1000)]);
    await anexarESalvar(page, 26001, null, PDF_OK);
    const nfeId = (await ler(page, 'sc_pc'))[0].nfes[0].id;
    await page.locator('#pcnfe-janela .modal-close').click();
    await linha(page, 26001).getByRole('button', { name: '🗑️' }).click();
    await page.locator('#sc-modal-ok').click();
    await expect.poll(() => idbBytes(page, `pc:26001:${nfeId}`).catch(() => 'navegando')).toBeNull();   // a tela recarrega depois de excluir
});

test('a janela tambem abre pelo documento do pedido (botao NF-e), por cima dele', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000)]);
    await linha(page, 26001).getByRole('button', { name: /PDF/ }).click();
    await page.locator('#doc-modal-topbar-actions .pc-nfe-doc-btn').click();
    await expect(page.locator('#pcnfe-janela')).toBeVisible();
    const z = await page.evaluate(() => [getComputedStyle(document.getElementById('pcnfe-janela')).zIndex, getComputedStyle(document.getElementById('doc-modal-overlay')).zIndex].map(Number));
    expect(z[0]).toBeGreaterThan(z[1]);
});

test('Importar nota com a chave ja anexada a um pedido oferece ligar a conta dele em vez de duplicar', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Recebido', 1000, { conta_pagar_gerada: true, nfes: [NFE_SEMENTE()] })], { sc_cp: [CP({ cnpj_fornecedor: null })] }, '/financeiro.html');
    await abrirLancamentos(page, 'pagar');
    await page.evaluate(() => abrirModalContaPagar('arquivo'));
    await page.locator('#cpi-file-input').setInputFiles(FIX('nfe-compra.xml'));
    await expect(page.locator('#cpm-descricao')).toBeVisible({ timeout: 8000 });
    if (!(await page.locator('#cpm-descricao').inputValue())) await page.locator('#cpm-descricao').fill('Compra de tecido');
    await page.getByRole('button', { name: 'Lançar Conta a Pagar' }).click();
    await expect(page.locator('#sc-modal-msg')).toContainText('Esta nota já está no pedido de compra #26001');
    await page.getByRole('button', { name: 'Vincular à conta existente' }).click();
    await expect.poll(async () => (await ler(page, 'sc_cp')).length).toBe(1);
    expect((await ler(page, 'sc_cp'))[0]).toMatchObject({ id: 900, chave_acesso: CHAVE, numero_documento: '456' });
});

test('backup: o PDF da NF-e do pedido de compra vai no arquivo e volta ao IndexedDB na importacao', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000)]);
    await anexarESalvar(page, 26001, null, PDF_OK);
    const nfeId = (await ler(page, 'sc_pc'))[0].nfes[0].id;
    const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => exportarDados())]);
    const json = fs.readFileSync(await dl.path(), 'utf8');
    expect(JSON.parse(json).pedidos_compra[0].nfes[0].pdf).toMatch(/^data:application\/pdf;base64,/);
    expect(await page.evaluate(() => db.pedidos_compra[0].nfes[0].pdf)).toBeUndefined();   // a exportacao nao mexe na memoria
    await page.evaluate(async () => { await NfArquivos.limpar(); });
    expect(await idbBytes(page, `pc:26001:${nfeId}`)).toBeNull();
    await importar(page, json);
    const n = (await ler(page, 'sc_pc'))[0].nfes[0];
    expect(n.pdf).toBeUndefined();
    expect(n).toMatchObject({ tem_pdf: true, chave: CHAVE });
    expect(await idbBytes(page, `pc:26001:${nfeId}`)).toEqual(OITO);
});

test('backup: importar nao apaga o PDF do pedido de compra que o arquivo diz nao ter incluido, mas apaga o orfao', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000, { nfes: [NFE_SEMENTE({ tem_pdf: true, pdf_nome: 'a.pdf', pdf_tamanho: 14 })] })]);
    await page.evaluate(async () => { await NfArquivos.gravar('pc:26001:111', new TextEncoder().encode('%PDF-1.4 local')); await NfArquivos.gravar('pc:26001:222', new TextEncoder().encode('%PDF-1.4 orfao')); });
    const dados = await page.evaluate(() => JSON.parse(JSON.stringify(_dadosExportacao())));
    dados.pedidos_compra[0].nfes[0].pdf_no_backup = false;   // backup que nao conseguiu incluir o PDF
    await importar(page, JSON.stringify(dados));
    expect(await idbBytes(page, 'pc:26001:111')).not.toBeNull();
    expect(await idbBytes(page, 'pc:26001:222')).toBeNull();
    expect((await ler(page, 'sc_pc'))[0].nfes[0].tem_pdf).toBe(true);
});

test('390px: janela sem rolagem horizontal e legivel no tema escuro', async ({ page }) => {
    await abrir(page, [pc(26002, 8, 'Rascunho', 1500)]);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await anexar(page, 26002, null, PDF_OK);
    await expect(page.locator('#pcnfe-avisos .nf-aviso').first()).toBeVisible();
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, jan: document.documentElement.clientWidth, box: document.querySelector('#pcnfe-janela .nf-box').scrollWidth, boxw: document.querySelector('#pcnfe-janela .nf-box').clientWidth }));
    expect(m.doc).toBeLessThanOrEqual(m.jan);
    expect(m.box).toBeLessThanOrEqual(m.boxw);
    expect(await page.locator('#pcnfe-janela .nf-box').evaluate(e => getComputedStyle(e).backgroundColor)).not.toBe('rgb(255, 255, 255)');
});

test('com 2 notas, a chave so vai para a conta de mesmo valor; sem par unico, a conta fica sem chave', async ({ page }) => {
    const A = NFE_SEMENTE({ chave: '9'.repeat(44), numero: '1', valor: 500 });
    await abrir(page, [pc(26001, 7, 'Recebido', 1500, { conta_pagar_gerada: true, nfes: [A] })], { sc_cp: [CP({ id: 900, valor: 500 }), CP({ id: 901, valor: 1000 })] });
    await anexarESalvar(page, 26001);
    const cps = await ler(page, 'sc_cp');
    expect(cps.find(c => c.id === 900)).toMatchObject({ chave_acesso: '9'.repeat(44), numero_documento: '1' });
    expect(cps.find(c => c.id === 901)).toMatchObject({ chave_acesso: CHAVE, numero_documento: '456' });
});

test('com 2 notas e uma conta unica de valor diferente, nenhuma chave e gravada (nada de adivinhar)', async ({ page }) => {
    const A = NFE_SEMENTE({ chave: '9'.repeat(44), numero: '1', valor: 500 });
    await abrir(page, [pc(26001, 7, 'Recebido', 1500, { conta_pagar_gerada: true, nfes: [A] })], { sc_cp: [CP({ id: 900, valor: 1500 })] });
    await anexarESalvar(page, 26001);
    expect((await ler(page, 'sc_cp'))[0].chave_acesso).toBeUndefined();
});

test('Importar nota de um pedido com 2 notas liga a conta que ja tem a chave, nao a da outra nota', async ({ page }) => {
    const A = NFE_SEMENTE({ id: 112, chave: '9'.repeat(44), numero: '1', valor: 500 });
    await abrir(page, [pc(26001, 7, 'Recebido', 1500, { conta_pagar_gerada: true, nfes: [A, NFE_SEMENTE()] })],
        { sc_cp: [CP({ id: 901, valor: 500, chave_acesso: '9'.repeat(44), cnpj_fornecedor: null }), CP({ id: 900, valor: 1000, cnpj_fornecedor: null })] }, '/financeiro.html');
    await abrirLancamentos(page, 'pagar');
    await page.evaluate(() => abrirModalContaPagar('arquivo'));
    await page.locator('#cpi-file-input').setInputFiles(FIX('nfe-compra.xml'));
    await expect(page.locator('#cpm-descricao')).toBeVisible({ timeout: 8000 });
    if (!(await page.locator('#cpm-descricao').inputValue())) await page.locator('#cpm-descricao').fill('Compra de tecido');
    await page.getByRole('button', { name: 'Lançar Conta a Pagar' }).click();
    await expect(page.locator('#sc-modal-msg')).toContainText('Esta nota já está no pedido de compra #26001');
    await page.getByRole('button', { name: 'Vincular à conta existente' }).click();
    await expect.poll(async () => (await ler(page, 'sc_cp')).find(c => c.id === 900).chave_acesso).toBe(CHAVE);
    expect((await ler(page, 'sc_cp')).find(c => c.id === 901).chave_acesso).toBe('9'.repeat(44));
    expect(await ler(page, 'sc_cp')).toHaveLength(2);
});

test('Importar nota sem conta que combine so avisa (nao liga na conta de outro valor)', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Recebido', 1500, { conta_pagar_gerada: true, nfes: [NFE_SEMENTE()] })], { sc_cp: [CP({ valor: 1500, cnpj_fornecedor: null })] }, '/financeiro.html');
    await abrirLancamentos(page, 'pagar');
    await page.evaluate(() => abrirModalContaPagar('arquivo'));
    await page.locator('#cpi-file-input').setInputFiles(FIX('nfe-compra.xml'));
    await expect(page.locator('#cpm-descricao')).toBeVisible({ timeout: 8000 });
    if (!(await page.locator('#cpm-descricao').inputValue())) await page.locator('#cpm-descricao').fill('Compra de tecido');
    await page.getByRole('button', { name: 'Lançar Conta a Pagar' }).click();
    await expect(page.locator('#sc-modal-msg')).toContainText('não há uma conta a pagar dele que combine com ela');
    await expect(page.getByRole('button', { name: 'Vincular à conta existente' })).toHaveCount(0);
});

test('fornecedor sem CNPJ avisa para conferir o emitente; XML de cancelamento tem mensagem propria', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000)], { sc_forn: [{ id: 7, nome: 'RC Tecidos' }] });
    await anexar(page, 26001);
    await expect(page.locator('#pcnfe-avisos .nf-aviso')).toHaveText('O fornecedor deste pedido não tem CNPJ cadastrado; confira o emitente (CNPJ 11.222.333/0001-81).');
    await expect(page.locator('#pcnfe-salvar')).toBeEnabled();
    const canc = '<?xml version="1.0"?><procEventoNFe><evento><infEvento><tpEvento>110111</tpEvento><chNFe>' + CHAVE + '</chNFe></infEvento></evento></procEventoNFe>';
    await page.setInputFiles('#pcnfe-xml', { name: 'canc.xml', mimeType: 'text/xml', buffer: Buffer.from(canc) });
    await expect(page.locator('#pcnfe-msg-xml')).toHaveText('Este XML é de cancelamento de NF-e, não da nota.');
});

test('excluir o pedido sem espaco no navegador: o pedido volta e o PDF da NF-e continua guardado', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Rascunho', 1000)]);
    await anexarESalvar(page, 26001, null, PDF_OK);
    const nfeId = (await ler(page, 'sc_pc'))[0].nfes[0].id;
    await page.locator('#pcnfe-janela .modal-close').click();
    await page.evaluate(() => { const o = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('sc_')) throw new DOMException('cheio', 'QuotaExceededError'); return o.call(this, k, v); }; });
    await linha(page, 26001).getByRole('button', { name: '🗑️' }).click();
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#sc-modal-msg')).toContainText('o espaço do navegador acabou');
    expect(await idbBytes(page, `pc:26001:${nfeId}`)).toEqual(OITO);
    expect((await ler(page, 'sc_pc'))).toHaveLength(1);
});

// ---------- XML opcional: nota so com o PDF ----------
test('so o PDF: salva sem XML, mostra "Só PDF", esconde Baixar XML, selo "NF-e (PDF)" e nao mexe na conta', async ({ page }) => {
    await page.addInitScript(() => { window.__abertos = []; window.open = u => { window.__abertos.push(u); return {}; }; });
    await abrir(page, [pc(26001, 7, 'Recebido', 1000, { conta_pagar_gerada: true })], { sc_cp: [CP()] });
    await abrirJanela(page, 26001);
    await page.locator('#pcnfe-btn-anexar').click();
    await expect(page.locator('label[for="pcnfe-xml"]')).toHaveText('XML da NF-e (opcional)');
    await expect(page.locator('#pcnfe-salvar')).toBeDisabled();   // nada escolhido
    await page.setInputFiles('#pcnfe-pdf', PDF_OK);
    await expect(page.locator('#pcnfe-salvar')).toBeEnabled();
    await page.locator('#pcnfe-salvar').click();
    await expect(page.locator('#pcnfe-janela .nf-linha')).toHaveCount(1);
    await expect(page.locator('#pcnfe-janela .nf-num')).toHaveText('Só PDF · danfe.pdf');
    await expect(page.locator('#pcnfe-janela .nf-valor')).toHaveCount(0);
    await expect(page.locator('#pcnfe-janela .pcnfe-baixar-xml')).toHaveCount(0);
    const n = (await ler(page, 'sc_pc'))[0].nfes[0];
    expect(n).toMatchObject({ chave: '', numero: '', valor: null, tem_pdf: true, pdf_nome: 'danfe.pdf', xml_nome: '' });
    expect(n.xml).toBeUndefined();
    expect(n.xml_b64).toBeUndefined();
    expect(await idbBytes(page, `pc:26001:${n.id}`)).toEqual(OITO);
    expect((await ler(page, 'sc_cp'))[0].chave_acesso).toBeUndefined();
    await expect(linha(page, 26001).locator('.pc-nfe-selo')).toHaveText('🧾 NF-e (PDF)');
    await page.locator('#pcnfe-janela').getByRole('button', { name: 'Ver PDF' }).click();
    await expect.poll(() => page.evaluate(() => window.__abertos.length)).toBe(1);
    await page.locator('#pcnfe-janela .pcnfe-remover').click();
    await expect(page.locator('#sc-modal-msg')).toHaveText('Remover esta NF-e (só PDF) deste pedido de compra?');
});

test('XML recusado continua travando o salvar mesmo com PDF bom', async ({ page }) => {
    await abrir(page, [pc(26001, 7, 'Enviado', 1000)]);
    await anexar(page, 26001, { name: 'x.xml', mimeType: 'text/xml', buffer: Buffer.from('<?xml version="1.0"?><pedido/>') }, PDF_OK);
    await expect(page.locator('#pcnfe-msg-xml')).toHaveText('Este arquivo não é o XML de uma NF-e.');
    await expect(page.locator('#pcnfe-salvar')).toBeDisabled();
});

test('nota so com PDF nao conta como segunda nota: o XML anexado depois liga a conta unica', async ({ page }) => {
    const soPdf = { id: 110, chave: '', numero: '', serie: '', valor: null, data_emissao: '', emitente_doc: '', emitente_nome: '', tem_pdf: false };
    await abrir(page, [pc(26001, 7, 'Recebido', 1000, { conta_pagar_gerada: true, nfes: [soPdf] })], { sc_cp: [CP({ valor: 1200 })] });
    await anexarESalvar(page, 26001);
    expect((await ler(page, 'sc_cp'))[0]).toMatchObject({ chave_acesso: CHAVE, numero_documento: '456' });
    await expect(linha(page, 26001).locator('.pc-nfe-selo')).toHaveText('🧾 NF-e nº 456');
});
