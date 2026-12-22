// Configurar NF-e > Produtos fiscais: secao "Imposto Seletivo (opcional)" (NF-e parte 3c4): CST e cClassTrib do IS, digitados; nada vem preenchido.
// Relogio fixo: 22/12/2026. Sem rede real. Os codigos abaixo sao so dados de teste, nao recomendacao fiscal.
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
    await entrar(page, BASE, { sc_empresa: EMPRESA(), sc_pers: [{ id: 1, nome: 'ROLO BRANCO', modelo: 'ROLO', preco: 100, estoque_atual: 1 }] });
    await editar(page);
}
async function editar(page) {
    await page.goto(BASE + '/empresa.html#fiscal');
    await expect(page.locator('#tab-emp-fiscal')).toBeVisible();
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await expect(page.locator('#fis-nfe-produtos')).toBeVisible();
    await expect(page.locator('#pf-lista tbody tr').first()).toBeVisible();
    await page.locator('#pf-lista tbody tr', { has: page.locator('strong', { hasText: /^Cortina sob medida$/ }) }).getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-ibs-cst-busca')).toBeVisible();
}
const salvo = async page => (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa') || '{}'))).produtos_fiscais;
const MSG_JUNTOS = 'Imposto Seletivo: informe o CST e o cClassTrib do IS juntos';
const MSG_CST = 'Imposto Seletivo: o CST do IS deve ter 3 dígitos.';
const MSG_CC = 'Imposto Seletivo: o cClassTrib do IS deve ter 6 dígitos.';

test('IS: bloco recolhido, vazio e com a dica', async ({ page }) => {
    await abrir(page);
    const det = page.locator('#pf-det-is');
    await expect(det).toHaveCount(1);
    await expect(det).toHaveJSProperty('open', false);
    await expect(det.locator('summary')).toHaveText('Imposto Seletivo (opcional)');
    await det.locator('summary').click();
    await expect(det).toContainText('Informe só se o contador mandar');
    await expect(page.locator('#pf-is-cst')).toHaveValue('');
    await expect(page.locator('#pf-is-cclasstrib')).toHaveValue('');
    await expect(page.locator('label[for="pf-is-cst"]')).toHaveText('CST do IS (3 dígitos)');
    await expect(page.locator('label[for="pf-is-cclasstrib"]')).toHaveText('cClassTrib do IS (6 dígitos)');
    await expect(page.locator('#pf-pendencias')).not.toContainText('Imposto Seletivo');
});

test('IS: um sem o outro', async ({ page }) => {
    await abrir(page);
    await page.locator('#pf-det-is > summary').click();
    await page.locator('#pf-is-cst').fill('123');
    await expect(page.locator('#pf-pendencias')).toContainText(MSG_JUNTOS);
    await page.locator('#pf-is-cclasstrib').fill('12345');
    await expect(page.locator('#pf-pendencias')).not.toContainText(MSG_JUNTOS);
    await expect(page.locator('#pf-pendencias')).toContainText(MSG_CC);
    await page.locator('#pf-is-cst').fill('12');
    await expect(page.locator('#pf-pendencias')).toContainText(MSG_CST);
    await page.locator('#pf-is-cst').fill('123');
    await page.locator('#pf-is-cclasstrib').fill('654321');
    await expect(page.locator('#pf-pendencias')).not.toContainText('Imposto Seletivo');
    await page.locator('#pf-is-cst').fill('');
    await expect(page.locator('#pf-pendencias')).toContainText(MSG_JUNTOS);
    await page.locator('#pf-is-cclasstrib').fill('');
    await expect(page.locator('#pf-pendencias')).not.toContainText('Imposto Seletivo');
});

test('IS: gravado e reaberto', async ({ page }) => {
    await abrir(page);
    await page.locator('#pf-det-is > summary').click();
    await page.locator('#pf-is-cst').fill('123');
    await page.locator('#pf-is-cclasstrib').fill('654321');
    await page.locator('#pf-salvar').click();
    const c = (await salvo(page)).itens.find(i => i.id === 'cortina');
    expect([c.cst_is, c.cclasstrib_is]).toEqual(['123', '654321']);
    await page.reload();
    await editar(page);
    await expect(page.locator('#pf-det-is')).toHaveJSProperty('open', true);   // tem dado: ja vem aberto
    await expect(page.locator('#pf-is-cst')).toHaveValue('123');
    await expect(page.locator('#pf-is-cclasstrib')).toHaveValue('654321');
});
