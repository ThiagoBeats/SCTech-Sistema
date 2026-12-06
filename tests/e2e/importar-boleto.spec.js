// Pacote de atualizacoes, entrega 2: leitura automatica de boletos e guias de imposto no "Importar nota/boleto".
// O texto do PDF vem de fixtures (tests/fixtures/boletos) pelo gancho _extrairTextoPdf; sem rede real.
// Um teste usa o caminho real do pdf.js com a CDN bloqueada: a leitura falha e o modal segue manual.
// Relogio fixo: 30/11/2026.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { entrar, abrirLancamentos } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 10, 30, 10, 0, 0);
const fx = n => fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'boletos', n), 'utf8');
const EMPRESA = { cnpj: '22.334.455/0001-86', razao_social: 'Cortinas Horizonte Ltda' };
const PDF = { name: 'boleto.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 teste') };

async function abrir(page, texto, extras) {
    await page.clock.setFixedTime(HOJE);
    await page.context().route(/publica\.cnpj\.ws/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ razao_social: 'ALVORADA MOCK LTDA', estabelecimento: { nome_fantasia: '' } }) }));
    await entrar(page, BASE, Object.assign({ sc_empresa: EMPRESA }, extras || {}));
    await page.goto(BASE + '/financeiro.html');
    await abrirLancamentos(page, 'pagar');
    if (texto != null) await page.evaluate(t => { window._extrairTextoPdf = async () => t; }, texto);
}
async function anexar(page, arquivo) {
    await page.evaluate(() => abrirModalContaPagar('arquivo'));
    await page.locator('#cpi-file-input').setInputFiles(arquivo || PDF);
    await expect(page.locator('#cpm-descricao')).toBeVisible({ timeout: 8000 });
}
const v = (page, id) => page.locator('#' + id).inputValue();
const valor = page => page.evaluate(() => lerCampoMoeda('cpm-valor'));

test('boleto bancario: preenche fornecedor, CNPJ, vencimento, valor e linha digitavel', async ({ page }) => {
    await abrir(page, fx('boleto-itau-pj.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('TECIDOS ALVORADA COMÉRCIO LTDA');
    expect(await v(page, 'cpm-cnpj')).toBe('45.012.345/0001-01');
    expect(await v(page, 'cpm-vencimento')).toBe('2026-12-18');
    expect(await valor(page)).toBe(1234.56);
    expect(await v(page, 'cpm-doc')).toBe('34191090081234567890312345678903116640000123456');
    expect(await v(page, 'cpm-descricao')).toContain('004512/01');
    await expect(page.locator('#cpm-doc-help')).not.toContainText('Não consegui ler');
    await expect(page.locator('#cpm-mes-ref-grupo')).toBeHidden();
});

test('boleto em que o pagador e a propria empresa: o fornecedor e o beneficiario', async ({ page }) => {
    await abrir(page, fx('boleto-pagador-empresa.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('Aviamentos Santa Clara Eireli');
    expect(await v(page, 'cpm-cnpj')).toBe('46.123.456/0001-40');
    expect(await v(page, 'cpm-cnpj')).not.toContain('22.334.455');
    expect(await v(page, 'cpm-vencimento')).toBe('2026-12-10');
    expect(await valor(page)).toBe(980);
});

test('beneficiario pessoa fisica: CPF no campo do documento', async ({ page }) => {
    await abrir(page, fx('boleto-bradesco-pf.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('CARLOS EDUARDO MENEZES');
    expect(await v(page, 'cpm-cnpj')).toBe('123.456.789-09');
    expect(await v(page, 'cpm-vencimento')).toBe('2026-12-21');
    expect(await valor(page)).toBe(487.5);
});

test('guia DAS: categoria Impostos, mes de referencia = competencia, orgao como fornecedor; lancar grava tudo', async ({ page }) => {
    await abrir(page, fx('das.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('Receita Federal do Brasil');
    expect(await v(page, 'cpm-vencimento')).toBe('2026-12-21');
    expect(await valor(page)).toBe(2347.89);
    expect(await v(page, 'cpm-doc')).toBe('07.18.26255.2345678-9');
    expect(await v(page, 'cpm-categoria')).toBe('cat_impostos');
    await expect(page.locator('#cpm-mes-ref-grupo')).toBeVisible();
    // competencia 10/2026 (e nao o mes anterior ao vencimento, que seria 11/2026)
    expect(await v(page, 'cpm-mes-ref')).toBe('2026-10');
    // sem CNPJ do orgao no papel: usa o do arrecadador federal e pede para conferir
    expect(await v(page, 'cpm-cnpj')).toBe('00.394.460/0058-87');
    await expect(page.locator('#cpm-cnpj-status')).toContainText('CNPJ do órgão arrecadador — confira');
    await expect(page.locator('#cpm-doc-help')).not.toContainText('Não consegui ler');
    await page.getByRole('button', { name: 'Lançar Conta a Pagar' }).click();
    await expect.poll(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_cp') || '[]'))).length).toBe(1);
    const cp = (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_cp'))))[0];
    expect(cp.categoria_id).toBe('cat_impostos');
    expect(cp.categoria).toBe('imposto');
    expect(cp.mes_referencia).toBe('2026-10');
    expect(cp.valor).toBe(2347.89);
    expect(cp.data_vencimento).toBe('2026-12-21');
});

for (const [arq, nome, venc, val, comp] of [
    ['darf.txt', 'Receita Federal do Brasil', '2026-11-30', 1500, '2026-10'],
    ['gps.txt', 'Receita Federal do Brasil', '2026-12-15', 3210.45, '2026-11'],
    ['fgts.txt', 'Caixa Econômica Federal', '2026-12-20', 1126.4, '2026-11'],
    ['dam.txt', 'Prefeitura Municipal de Campinas', '2026-12-10', 389, '2026-11'],
]) {
    test(`guia ${arq.replace('.txt', '').toUpperCase()}: orgao, vencimento, valor e competencia`, async ({ page }) => {
        await abrir(page, fx(arq));
        await anexar(page);
        expect(await v(page, 'cpm-credor')).toBe(nome);
        expect(await v(page, 'cpm-vencimento')).toBe(venc);
        expect(await valor(page)).toBe(val);
        expect(await v(page, 'cpm-categoria')).toBe('cat_impostos');
        expect(await v(page, 'cpm-mes-ref')).toBe(comp);
    });
}

test('CNPJ ja cadastrado como fornecedor: usa o nome do cadastro', async ({ page }) => {
    await abrir(page, fx('boleto-itau-pj.txt'), { sc_forn: [{ id: 1, nome: 'Alvorada Tecidos (cadastro)', cnpj: '45.012.345/0001-01' }] });
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('Alvorada Tecidos (cadastro)');
    expect(await v(page, 'cpm-cnpj')).toBe('45.012.345/0001-01');
});

test('nome nao lido mas CNPJ lido: a consulta publica completa o nome', async ({ page }) => {
    await abrir(page, 'Beneficiário\nCNPJ 45.012.345/0001-01\nVencimento\n18/12/2026\nValor do documento\n250,00\nPagador\nCORTINAS HORIZONTE LTDA\n');
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('45.012.345/0001-01');
    expect(await v(page, 'cpm-credor')).toBe('ALVORADA MOCK LTDA');
    expect(await valor(page)).toBe(250);
});

test('campos nao lidos ficam vazios com o aviso "Nao consegui ler"', async ({ page }) => {
    await abrir(page, 'Beneficiário Loja Teste Ltda CNPJ 45.012.345/0001-01\nValor do documento 100,00\nPagador Cortinas\n');
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('Loja Teste Ltda');
    expect(await v(page, 'cpm-vencimento')).toBe('');
    expect(await v(page, 'cpm-doc')).toBe('');
    await expect(page.locator('#cpm-doc-help')).toContainText('Não consegui ler: Vencimento, Nº do documento. Preencha à mão.');
});

test('o que a pessoa ja digitou nao e sobrescrito', async ({ page }) => {
    await abrir(page, null);
    await page.evaluate(() => abrirModalContaPagar('manual'));
    await page.fill('#cpm-credor', 'Meu Credor');
    await page.fill('#cpm-valor', '777,00');
    await page.fill('#cpm-vencimento', '2026-12-30');
    await page.evaluate(async t => { _preencherModalComExtracao(await _extrairCamposGenericos(t), 'boleto.pdf'); }, fx('boleto-itau-pj.txt'));
    expect(await v(page, 'cpm-credor')).toBe('Meu Credor');
    expect(await valor(page)).toBe(777);
    expect(await v(page, 'cpm-vencimento')).toBe('2026-12-30');
    expect(await v(page, 'cpm-cnpj')).toBe('45.012.345/0001-01');
    expect(await v(page, 'cpm-doc')).toBe('34191090081234567890312345678903116640000123456');
});

test('texto sem nada: nada preenchido e nada apagado', async ({ page }) => {
    await abrir(page, fx('sem-nada.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('');
    expect(await v(page, 'cpm-cnpj')).toBe('');
    expect(await v(page, 'cpm-vencimento')).toBe('');
    await expect(page.locator('#cpm-doc-help')).toContainText('preencha manualmente');
    expect(await v(page, 'cpm-descricao')).toContain('boleto.pdf');
});

test('leitura real do PDF abortada (pdf.js indisponivel): o modal abre e funciona a mao', async ({ page }) => {
    await page.context().route(/cdn\.jsdelivr\.net/, r => r.abort());
    await abrir(page, null);
    await anexar(page);
    await expect(page.locator('#cpm-doc-help')).toContainText('preencha manualmente');
    await page.fill('#cpm-credor', 'Manual Ltda');
    await page.fill('#cpm-valor', '50,00');
    await page.fill('#cpm-vencimento', '2026-12-05');
    await page.fill('#cpm-descricao', 'Compra manual');
    await page.getByRole('button', { name: 'Lançar Conta a Pagar' }).click();
    await expect.poll(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_cp') || '[]'))).length).toBe(1);
    const cp = (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_cp'))))[0];
    expect(cp.credor_nome).toBe('Manual Ltda');
    expect(cp.valor).toBe(50);
});

test('CPF do beneficiario continua mascarado como CPF ao digitar; CPF invalido avisa', async ({ page }) => {
    await abrir(page, fx('boleto-bradesco-pf.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('123.456.789-09');
    await page.locator('#cpm-cnpj').press('End');
    await page.locator('#cpm-cnpj').press('Backspace');
    await page.locator('#cpm-cnpj').press('Backspace');
    await page.locator('#cpm-cnpj').pressSequentially('10');
    expect(await v(page, 'cpm-cnpj')).toBe('123.456.789-10');
    await expect(page.locator('#cpm-cnpj-status')).toContainText('CPF inválido');
});

test('DANFE em PDF (rodape Sefaz Autorizadora): segue o caminho da nota com chave e emitente, sem virar guia', async ({ page }) => {
    const danfe = 'DANFE\nDocumento Auxiliar da Nota Fiscal Eletrônica\nEMITENTE TECIDOS ALVORADA COMÉRCIO LTDA CNPJ 45.012.345/0001-01\nCHAVE DE ACESSO\n3526 1145 0123 4500 0101 5500 1000 0001 2310 0000 1237\nVALOR TOTAL DA NOTA R$ 1.234,56\nConsulta no site da Sefaz Autorizadora\n';
    await abrir(page, danfe);
    await anexar(page);
    expect(await v(page, 'cpm-categoria')).not.toBe('cat_impostos');
    expect(await v(page, 'cpm-cnpj')).toBe('45.012.345/0001-01');
    // o nome do emitente vem do proprio DANFE (sem consulta)
    expect(await v(page, 'cpm-credor')).toBe('TECIDOS ALVORADA COMÉRCIO LTDA');
    expect(await valor(page)).toBe(1234.56);
    expect(await v(page, 'cpm-doc')).toBe('35261145012345000101550010000001231000001237');
});

test('DANFE so com o CNPJ (sem rotulo de emitente): a consulta publica completa o nome', async ({ page }) => {
    await abrir(page, 'DANFE\nDocumento Auxiliar da Nota Fiscal Eletrônica\n45.012.345/0001-01\nCHAVE DE ACESSO\n3526 1145 0123 4500 0101 5500 1000 0001 2310 0000 1237\nVALOR TOTAL DA NOTA R$ 99,00\n');
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('45.012.345/0001-01');
    expect(await v(page, 'cpm-credor')).toBe('ALVORADA MOCK LTDA');
});

test('boleto que cita DANFE e traz 44 digitos continua boleto (linha, valor, CPF do beneficiario)', async ({ page }) => {
    await abrir(page, fx('boleto-bradesco-pf.txt') + '\nRef. NF-e DANFE 35261145012345000101550010000001231000001237\n');
    await anexar(page);
    expect(await v(page, 'cpm-doc')).toBe('23791234540001234567489012345677116670000048750');
    expect(await valor(page)).toBe(487.5);
    expect(await v(page, 'cpm-credor')).toBe('CARLOS EDUARDO MENEZES');
});
