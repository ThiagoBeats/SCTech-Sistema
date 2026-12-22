// Configurar NF-e (empresa): Suframa e identificacao adicional do emitente (NF-e parte 3c4). A tela so guarda o texto; quem diz o que esta errado e o nucleo.
// Relogio fixo: 22/12/2026. Sem rede real.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 11, 22, 10, 0, 0);

const EMPRESA = () => ({
    razao_social: 'EMPRESA TESTE LTDA', cnpj: '11.222.333/0001-81', logo_base64: 'data:image/png;base64,AAAA', feriados_municipais: [{ id: 1 }],
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902',
    inscricao_estadual: 'ISENTO', regime: 'normal',
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria' },
    fiscal: { cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '555', op_simples: '3', reg_ap_trib_sn: '1' }
});
async function abrir(page) {
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.route('https://viacep.com.br/**', r => r.abort());
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_empresa: EMPRESA() });
    await page.goto(BASE + '/empresa.html#fiscal');
    await expect(page.locator('#tab-emp-fiscal')).toBeVisible();
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-ind-pres')).toBeVisible();
}
const empresa = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa') || '{}'));
const pend = page => page.locator('#fis-nfe-pendencias');

test('empresa: Suframa e identificação adicional', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#nfe-isuf-emit')).toHaveValue('');
    await expect(page.locator('#nfe-id-adicional')).toHaveValue('');
    await expect(page.locator('label[for="nfe-isuf-emit"]')).toHaveText('Inscrição Suframa do emitente (ISUFEmit)');
    await expect(page.locator('label[for="nfe-id-adicional"]')).toHaveText('Identificação adicional do emitente (CPF ou CNPJ)');
    // vazios: nada de erro e nada gravado de novo
    await page.locator('#nfe-salvar').click();
    await expect(pend(page)).toHaveCount(0);
    let trib = (await empresa(page)).nfe.trib;
    expect(trib.isuf_emit).toBe('');
    expect(trib.id_adicional).toBe('');
    // Suframa com 7 digitos
    await page.locator('#nfe-isuf-emit').fill('1234567');
    await page.locator('#nfe-salvar').click();
    await expect(pend(page)).toContainText('Configuração tributária: a inscrição do emitente na Suframa (ISUFEmit) deve ter 8 ou 9 dígitos.');
    // CPF com DV errado
    await page.locator('#nfe-isuf-emit').fill('12.345.678');
    await page.locator('#nfe-id-adicional').fill('123.456.789-10');
    await page.locator('#nfe-salvar').click();
    await expect(pend(page)).toContainText('Configuração tributária: identificação adicional do emitente: o CPF não é válido.');
    await expect(pend(page)).not.toContainText('Suframa');
    trib = (await empresa(page)).nfe.trib;
    expect(trib.isuf_emit).toBe('');   // nao gravou
    // validos, com mascara: salvam so os digitos
    await page.locator('#nfe-id-adicional').fill('123.456.789-09');
    await page.locator('#nfe-salvar').click();
    await expect(pend(page)).toHaveCount(0);
    trib = (await empresa(page)).nfe.trib;
    expect(trib.isuf_emit).toBe('12345678');
    expect(trib.id_adicional).toBe('12345678909');
    await page.reload();
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-isuf-emit')).toHaveValue('12345678');
    await expect(page.locator('#nfe-id-adicional')).toHaveValue('12345678909');
});
