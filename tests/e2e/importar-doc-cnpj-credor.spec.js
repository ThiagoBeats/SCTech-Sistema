// Ajustes de 05/12: importar nota/boleto puxa CNPJ/CPF e credor em todo tipo de documento (guias federais pela tabela do
// arrecadador, guias estaduais/municipais pelo CNPJ do orgao, contas de consumo pela emissora, notas XML).
// O texto do PDF vem de fixtures pelo gancho _extrairTextoPdf; a consulta publica de CNPJ e interceptada (sem rede real).
// Relogio fixo: 30/11/2026.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { entrar, abrirLancamentos } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 10, 30, 10, 0, 0);
const fx = n => fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'boletos', n), 'utf8');
const xml = n => path.join(__dirname, '..', 'fixtures', n);
const EMPRESA = { cnpj: '22.334.455/0001-86', razao_social: 'Cortinas Horizonte Ltda' };
const PDF = { name: 'documento.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 teste') };

async function abrir(page, texto, extras) {
    await page.clock.setFixedTime(HOJE);
    await page.context().route(/publica\.cnpj\.ws/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ razao_social: 'EMISSORA MOCK LTDA', estabelecimento: { nome_fantasia: '' } }) }));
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
const AVISO = 'CNPJ do órgão arrecadador — confira';

test('DAS sem CNPJ no papel: CNPJ e credor da Receita Federal, com o aviso para conferir', async ({ page }) => {
    await abrir(page, fx('das.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('00.394.460/0058-87');
    expect(await v(page, 'cpm-credor')).toBe('Receita Federal do Brasil');
    await expect(page.locator('#cpm-cnpj-status')).toContainText(AVISO);
});

test('FGTS sem CNPJ no papel: Caixa Economica Federal, com o aviso para conferir', async ({ page }) => {
    await abrir(page, fx('fgts.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('00.360.305/0001-04');
    expect(await v(page, 'cpm-credor')).toBe('Caixa Econômica Federal');
    await expect(page.locator('#cpm-cnpj-status')).toContainText(AVISO);
});

test('DARF com CNPJ do orgao impresso: o do papel vence a tabela e nao pede conferencia', async ({ page }) => {
    await abrir(page, fx('darf-cnpj-orgao.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('00.394.460/0001-41');
    expect(await v(page, 'cpm-credor')).toBe('Receita Federal do Brasil');
    await expect(page.locator('#cpm-cnpj-status')).not.toContainText(AVISO);
});

test('DAE e DAM estaduais/municipais: nome e CNPJ do orgao lidos do documento; sem aviso de tabela; contribuinte nunca', async ({ page }) => {
    await abrir(page, fx('dae-cnpj-orgao.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('33.000.000/0001-40');
    expect(await v(page, 'cpm-credor')).toBe('Secretaria de Estado da Fazenda do Paraná');
    await expect(page.locator('#cpm-cnpj-status')).not.toContainText(AVISO);
    await abrir(page, fx('dam-cnpj-orgao.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('63.000.000/0001-01');
    expect(await v(page, 'cpm-credor')).toBe('Prefeitura Municipal de Curitiba');
    expect(await v(page, 'cpm-cnpj')).not.toContain('22.334.455');
});

test('guia estadual cujo CNPJ vem sem o nome do orgao: a consulta publica completa o credor', async ({ page }) => {
    await abrir(page, 'CNPJ 33.000.000/0001-40\nDAE - Documento de Arrecadação Estadual\nUF: SP\nContribuinte\nCORTINAS HORIZONTE LTDA\nCNPJ 22.334.455/0001-86\nVencimento\n22/12/2026\nValor total\nR$ 50,00\n');
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('33.000.000/0001-40');
    expect(await v(page, 'cpm-credor')).toBe('EMISSORA MOCK LTDA');
});

test('guia estadual sem CNPJ do orgao no papel: credor padrao e CNPJ vazio (nada inventado)', async ({ page }) => {
    await abrir(page, fx('dae.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('');
    expect(await v(page, 'cpm-credor')).toBe('Secretaria de Estado de Fazenda de Minas Gerais');
    await expect(page.locator('#cpm-cnpj-status')).not.toContainText(AVISO);
});

test('conta de energia e de agua: credor e CNPJ da emissora; o cliente/titular (empresa) nunca', async ({ page }) => {
    await abrir(page, fx('conta-energia.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('CENTRAIS ELÉTRICAS DO SUL S/A');
    expect(await v(page, 'cpm-cnpj')).toBe('51.000.000/0001-22');
    expect(await page.evaluate(() => lerCampoMoeda('cpm-valor'))).toBe(187.45);
    await expect(page.locator('#cpm-cnpj-status')).not.toContainText(AVISO);
    await abrir(page, fx('conta-agua.txt'));
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('COMPANHIA DE SANEAMENTO DO VALE');
    expect(await v(page, 'cpm-cnpj')).toBe('42.000.000/0001-31');
    expect(await v(page, 'cpm-cnpj')).not.toContain('22.334.455');
});

test('conta de consumo so com o CNPJ da emissora: a consulta publica completa o credor', async ({ page }) => {
    await abrir(page, 'CNPJ 51.000.000/0001-22\nVencimento 15/12/2026\n83600000001-5 87450123987-3 65432109876-0 54321012345-0\n');
    await anexar(page);
    expect(await v(page, 'cpm-cnpj')).toBe('51.000.000/0001-22');
    expect(await v(page, 'cpm-credor')).toBe('EMISSORA MOCK LTDA');
});

test('CNPJ lido que bate com fornecedor cadastrado: usa o nome do cadastro (conta de consumo, guia federal) e liga o lancamento', async ({ page }) => {
    await abrir(page, fx('conta-energia.txt'), { sc_forn: [
        { id: 7, nome: 'Energia do Sul (cadastro)', cnpj: '51.000.000/0001-22' },
        { id: 8, nome: 'Receita (cadastro)', cnpj: '00.394.460/0058-87' }] });
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('Energia do Sul (cadastro)');
    await page.getByRole('button', { name: 'Lançar Conta a Pagar' }).click();
    await expect.poll(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_cp') || '[]'))).length).toBe(1);
    const cp = (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_cp'))))[0];
    expect(cp.fornecedor_id).toBe(7);
    expect(cp.cnpj_fornecedor).toBe('51.000.000/0001-22');
    await abrir(page, fx('das.txt'), { sc_forn: [{ id: 8, nome: 'Receita (cadastro)', cnpj: '00.394.460/0058-87' }] });
    await anexar(page);
    expect(await v(page, 'cpm-credor')).toBe('Receita (cadastro)');
});

test('NFS-e em XML (ABRASF e nacional): CNPJ e nome do prestador', async ({ page }) => {
    await abrir(page, null);
    await anexar(page, xml('nfse-abrasf.xml'));
    expect(await v(page, 'cpm-cnpj')).toBe('12.345.678/0001-95');
    expect(await v(page, 'cpm-credor')).toBe('Cortinas Exemplo Ltda');
    expect(await page.evaluate(() => lerCampoMoeda('cpm-valor'))).toBe(3450);
    expect(await v(page, 'cpm-vencimento')).toBe('');   // a data de emissao nao e vencimento
    await abrir(page, null);
    await anexar(page, xml('nfse-nacional.xml'));
    expect((await v(page, 'cpm-cnpj')).replace(/\D/g, '')).toMatch(/^\d{14}$/);
    expect((await v(page, 'cpm-credor')).length).toBeGreaterThan(2);
});

test('NF-e em XML de emitente pessoa fisica (CPF): CPF e nome no formulario', async ({ page }) => {
    const nfe = '<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe35261100000000000000550010000001231000001237" versao="4.00"><ide><nNF>123</nNF><dhEmi>2026-11-20T10:00:00-03:00</dhEmi></ide><emit><CPF>12345678909</CPF><xNome>JOAO PRODUTOR RURAL</xNome></emit><total><ICMSTot><vNF>250.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc>';
    await abrir(page, null);
    await anexar(page, { name: 'nota.xml', mimeType: 'text/xml', buffer: Buffer.from(nfe) });
    expect(await v(page, 'cpm-cnpj')).toBe('123.456.789-09');
    expect(await v(page, 'cpm-credor')).toBe('JOAO PRODUTOR RURAL');
    expect(await page.evaluate(() => lerCampoMoeda('cpm-valor'))).toBe(250);
});

test('nota (NFS-e e NF-e) emitida pela propria empresa ou filial: nao vira conta a pagar nem fornecedor', async ({ page }) => {
    // abrasf: prestador 12.345.678/0001-95; a empresa e a propria (ou a matriz, com a filial emitindo)
    for (const cnpj of ['12.345.678/0001-95', '12.345.678/0002-76']) {
        await abrir(page, null, { sc_empresa: { cnpj, razao_social: 'Cortinas Exemplo Ltda' } });
        await anexar(page, xml('nfse-abrasf.xml'));
        expect(await v(page, 'cpm-cnpj')).toBe('');
        expect(await v(page, 'cpm-credor')).toBe('');
        expect(await v(page, 'cpm-vencimento')).toBe('');
        expect(await page.evaluate(() => lerCampoMoeda('cpm-valor'))).toBeFalsy();
        await expect(page.locator('#cpm-doc-help')).toContainText('Esta nota foi emitida pela sua empresa');
    }
    const nfe = '<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe35261100000000000000550010000001231000001237" versao="4.00"><ide><nNF>123</nNF><dhEmi>2026-11-20T10:00:00-03:00</dhEmi></ide><emit><CNPJ>12345678000195</CNPJ><xNome>CORTINAS EXEMPLO</xNome></emit><total><ICMSTot><vNF>250.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc>';
    await abrir(page, null, { sc_empresa: { cnpj: '12.345.678/0001-95' } });
    await anexar(page, { name: 'nota.xml', mimeType: 'text/xml', buffer: Buffer.from(nfe) });
    expect(await v(page, 'cpm-credor')).toBe('');
    await expect(page.locator('#cpm-doc-help')).toContainText('Esta nota foi emitida pela sua empresa');
});

test('consulta publica de CNPJ que nao responde: depois de 8 s o credor fica vazio e o modal abre', async ({ page }) => {
    test.setTimeout(60000);
    await abrir(page, 'Beneficiário\nCNPJ 45.012.345/0001-01\nVencimento\n18/12/2026\nValor do documento\n250,00\nPagador\nCORTINAS HORIZONTE LTDA\n');
    await page.context().unroute(/publica\.cnpj\.ws/);
    await page.context().route(/publica\.cnpj\.ws/, () => { /* nunca responde */ });
    await page.evaluate(() => abrirModalContaPagar('arquivo'));
    await page.locator('#cpi-file-input').setInputFiles(PDF);
    await expect(page.locator('#cpm-descricao')).toBeVisible({ timeout: 20000 });   // 8 s de espera da consulta + abertura
    expect(await v(page, 'cpm-cnpj')).toBe('45.012.345/0001-01');
    expect(await v(page, 'cpm-credor')).toBe('');
});
