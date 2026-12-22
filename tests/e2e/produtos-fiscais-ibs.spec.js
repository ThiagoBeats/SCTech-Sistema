// Configurar NF-e > Produtos fiscais: secao IBS/CBS montada pelo CST e pelo cClassTrib (grupos da tabela oficial).
// Relogio fixo: 17/12/2026. Sem rede real. Os codigos abaixo sao so dados de teste, nao recomendacao fiscal.
const { test, expect } = require('@playwright/test');
const { entrar, escolherFiscal } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);

const EMPRESA = (extra) => ({
    razao_social: 'EMPRESA TESTE LTDA', cnpj: '11.222.333/0001-81', logo_base64: 'data:image/png;base64,AAAA', feriados_municipais: [{ id: 1 }],
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902',
    inscricao_estadual: 'ISENTO', regime: 'normal',
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria' },
    fiscal: { cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '555', op_simples: '3', reg_ap_trib_sn: '1' },
    ...(extra || {})
});
const PERS = () => [{ id: 1, nome: 'ROLO BRANCO', modelo: 'ROLO', preco: 100, estoque_atual: 1 }];

async function abrir(page, extra, hoje) {
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.route('https://viacep.com.br/**', r => r.abort());
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.clock.setFixedTime(hoje || HOJE);
    await entrar(page, BASE, { sc_empresa: EMPRESA(extra), sc_pers: PERS() });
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
const abrirSecao = (page, id) => page.locator('#' + id + ' > summary').click();

test('ibs: 510 mostra diferimento e pede os três percentuais', async ({ page }) => {
    await abrir(page);
    await escolherFiscal(page, 'pf-ibs-cst', '510');
    await escolherFiscal(page, 'pf-cclasstrib', '510001');
    await expect(page.locator('#pf-det-ibs-dif')).toBeVisible();
    await expect(page.locator('#pf-det-ibs-aliq')).toBeVisible();
    await expect(page.locator('#pf-det-ibs-reg')).toHaveCount(0);
    await expect(page.locator('#pf-det-ibs-cp')).toHaveCount(0);
    await expect(page.locator('#pf-det-ibs-doacao')).toHaveCount(0);
    await expect(page.locator('#pf-det-ibs-dif')).toHaveAttribute('open', '');   // tem campo obrigatorio vazio: ja vem aberta
    await expect(page.locator('#pf-det-ibs-aliq')).not.toHaveAttribute('open', '');   // opcional e vazia: fechada
    await expect(page.locator('#pf-ibs-dif-uf')).toBeVisible();
    await expect(page.locator('#pf-pendencias')).toContainText('informe o percentual do diferimento do IBS UF');
    await expect(page.locator('#pf-pendencias')).toContainText('informe o percentual do diferimento do IBS municipal');
    await expect(page.locator('#pf-pendencias')).toContainText('informe o percentual do diferimento da CBS');
    await page.locator('#pf-ibs-dif-uf').fill('100');
    await page.locator('#pf-ibs-dif-mun').fill('100');
    await page.locator('#pf-ibs-dif-cbs').fill('100');
    await expect(page.locator('#pf-pendencias')).not.toContainText('diferimento');
});

test('ibs: 200030 mostra a redução 60% da tabela', async ({ page }) => {
    await abrir(page);
    await escolherFiscal(page, 'pf-ibs-cst', '200');
    await escolherFiscal(page, 'pf-cclasstrib', '200030');
    await abrirSecao(page, 'pf-det-ibs-red');
    await expect(page.locator('#pf-ibs-reducao')).toContainText('60');
    await expect(page.locator('#pf-det-ibs-red input')).toHaveCount(0);   // so leitura
    await expect(page.locator('#pf-det-ibs-doacao')).toBeVisible();       // indDoacao 2: o contador decide
    await abrirSecao(page, 'pf-det-ibs-doacao');
    await expect(page.locator('#pf-ibs-doacao')).toBeVisible();
});

test('ibs: 550001 pede a tributação regular', async ({ page }) => {
    await abrir(page);
    await escolherFiscal(page, 'pf-ibs-cst', '550');
    await escolherFiscal(page, 'pf-cclasstrib', '550001');
    await expect(page.locator('#pf-det-ibs-reg')).toBeVisible();
    await expect(page.locator('#pf-pendencias')).toContainText('informe o CST da tributação regular');
    await expect(page.locator('#pf-pendencias')).toContainText('informe o cClassTrib da tributação regular');
    await expect(page.locator('#pf-det-ibs-reg')).toHaveAttribute('open', '');
    await escolherFiscal(page, 'pf-ibs-reg-cst', '000');
    await escolherFiscal(page, 'pf-ibs-reg-cclasstrib', '000001');
    await expect(page.locator('#pf-pendencias')).not.toContainText('tributação regular');
});

test('ibs: trocar CST de 510 para 000 apaga o diferimento da assinatura', async ({ page }) => {
    await abrir(page);
    await escolherFiscal(page, 'pf-ibs-cst', '510');
    await escolherFiscal(page, 'pf-cclasstrib', '510001');
    await page.locator('#pf-ibs-dif-uf').fill('50');
    await page.locator('#pf-ibs-dif-mun').fill('50');
    await page.locator('#pf-ibs-dif-cbs').fill('50');
    await escolherFiscal(page, 'pf-ibs-cst', '000');
    await escolherFiscal(page, 'pf-cclasstrib', '000001');
    await expect(page.locator('#pf-det-ibs-dif')).toHaveCount(0);
    await expect(page.locator('#pf-pendencias')).not.toContainText('diferimento');
    await page.locator('#pf-salvar').click();
    const c = (await salvo(page)).itens.find(i => i.id === 'cortina');
    expect([c.ibscbs.cst, c.ibscbs.cclasstrib, c.ibscbs.p_dif_ibs_uf, c.ibscbs.p_dif_ibs_mun, c.ibscbs.p_dif_cbs]).toEqual(['000', '000001', '', '', '']);
});

test('ibs: Simples mostra o aviso e normal não', async ({ page }) => {
    await abrir(page, { regime: 'simples' });
    await expect(page.locator('#pf-ibs-aviso-sn')).toHaveText('Com o regime e o tpRegimeIBSCBS atuais da empresa o IBS/CBS não sai na nota (Simples Nacional sem a opção pelo regime regular, ou MEI). Os campos podem ficar preenchidos para quando sair.');
});
test('produto fiscal: aviso do IBS/CBS conforme a empresa', async ({ page }) => {
    const nfe = tp => ({ nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', trib: { tp_regime_ibscbs: tp } } });
    await abrir(page, { regime: 'simples', ...nfe('') });
    await expect(page.locator('#pf-ibs-aviso-sn')).toHaveText('Com o regime e o tpRegimeIBSCBS atuais da empresa o IBS/CBS não sai na nota (Simples Nacional sem a opção pelo regime regular, ou MEI). Os campos podem ficar preenchidos para quando sair.');
    await page.goto(BASE + '/empresa.html#fiscal');
    await page.evaluate(() => { const e = JSON.parse(localStorage.getItem('sc_empresa')); e.regime = 'mei'; localStorage.setItem('sc_empresa', JSON.stringify(e)); });
    await page.reload();
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await page.locator('#pf-lista tbody tr', { has: page.locator('strong', { hasText: /^Cortina sob medida$/ }) }).getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-ibs-cst-busca')).toBeVisible();
    await expect(page.locator('#pf-ibs-aviso-sn')).toHaveText('Com o regime e o tpRegimeIBSCBS atuais da empresa o IBS/CBS não sai na nota (Simples Nacional sem a opção pelo regime regular, ou MEI). Os campos podem ficar preenchidos para quando sair.');
});
test('produto fiscal: Simples com a opção 1 não mostra o aviso', async ({ page }) => {
    await abrir(page, { regime: 'simples', nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', trib: { tp_regime_ibscbs: '1' } } });
    await expect(page.locator('#pf-ibs-aviso-sn')).toHaveCount(0);
});
test('ibs: regime normal não mostra o aviso do Simples', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#pf-ibs-aviso-sn')).toHaveCount(0);
});

test('ibs: alíquota própria 0 fica gravada', async ({ page }) => {
    await abrir(page);
    await escolherFiscal(page, 'pf-ibs-cst', '000');
    await escolherFiscal(page, 'pf-cclasstrib', '000001');
    await abrirSecao(page, 'pf-det-ibs-aliq');
    await expect(page.locator('#pf-det-ibs-aliq')).toContainText('vazio usa a alíquota da empresa');
    await page.locator('#pf-ibs-p-uf').fill('0');
    await page.locator('#pf-ibs-p-mun').fill('0');
    await page.locator('#pf-ibs-p-cbs').fill('0');
    await page.locator('#pf-salvar').click();
    const c = (await salvo(page)).itens.find(i => i.id === 'cortina');
    expect([c.ibscbs.p_ibs_uf, c.ibscbs.p_ibs_mun, c.ibscbs.p_cbs]).toEqual(['0', '0', '0']);
});

test('ibs: crédito presumido mostra os percentuais e a declaração do código escolhido (códigos valem a partir de 2027)', async ({ page }) => {
    await abrir(page, undefined, new Date(2027, 2, 1, 10, 0, 0));
    await escolherFiscal(page, 'pf-ibs-cst', '000');
    await escolherFiscal(page, 'pf-cclasstrib', '000003');
    await expect(page.locator('#pf-det-ibs-cp')).toBeVisible();
    await expect(page.locator('#pf-pendencias')).toContainText('escolha o código do crédito presumido');
    await expect(page.locator('#pf-det-ibs-cp')).toHaveAttribute('open', '');   // codigo obrigatorio vazio: ja vem aberta
    await escolherFiscal(page, 'pf-ibs-cp-cod', '01');
    await expect(page.locator('#pf-det-ibs-cp')).toHaveAttribute('open', '');   // percentuais obrigatorios vazios
    await expect(page.locator('#pf-ibs-cp-ibs')).toBeVisible();
    await expect(page.locator('#pf-ibs-cp-cbs')).toBeVisible();
    await expect(page.locator('#pf-det-ibs-cp')).toContainText('Declaro, para fins de apropriação do crédito presumido');
    await page.locator('#pf-ibs-cp-ibs').fill('10');
    await page.locator('#pf-ibs-cp-cbs').fill('10');
    await page.locator('#pf-ibs-cp-dec').check();
    await expect(page.locator('#pf-pendencias')).not.toContainText('crédito presumido');
});


test('produto fiscal: CST 810 mostra a classificação da ZFM com os rótulos oficiais', async ({ page }) => {
    await abrir(page);
    await escolherFiscal(page, 'pf-ibs-cst', '000');
    await escolherFiscal(page, 'pf-cclasstrib', '000001');
    await expect(page.locator('#pf-det-ibs-zfm')).toHaveCount(0);
    await escolherFiscal(page, 'pf-ibs-cst', '810');
    await escolherFiscal(page, 'pf-cclasstrib', '810001');
    await expect(page.locator('#pf-det-ibs-zfm')).toBeVisible();
    await expect(page.locator('#pf-ibs-zfm-tp option')).toHaveCount(6);   // Escolha… + as 5 do XSD
    await expect(page.locator('#pf-ibs-zfm-tp option')).toContainText(['Escolha…', '0 — Sem crédito presumido', '1 — Bens de consumo final (55%)', '2 — Bens de capital (75%)',
        '3 — Bens intermediários (90,25%)', '4 — Bens de informática e outros definidos em legislação (100%)']);
});

test('produto fiscal: 810 sem classificação não fica conferido', async ({ page }) => {
    await abrir(page);
    await escolherFiscal(page, 'pf-ibs-cst', '810');
    await escolherFiscal(page, 'pf-cclasstrib', '810001');
    await expect(page.locator('#pf-pendencias')).toContainText('IBS/CBS: informe a classificação do crédito presumido da ZFM (tpCredPresIBSZFM: 0, 1, 2, 3 ou 4).');
    await expect(page.locator('#pf-conferido')).toHaveCount(0);
    await page.locator('#pf-ibs-zfm-tp').selectOption('1');
    await expect(page.locator('#pf-pendencias')).not.toContainText('tpCredPresIBSZFM');
    await page.locator('#pf-salvar').click();
    expect((await salvo(page)).itens.find(i => i.id === 'cortina').ibscbs.zfm_tp).toBe('1');
    await page.reload();
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await page.locator('#pf-lista tbody tr', { has: page.locator('strong', { hasText: /^Cortina sob medida$/ }) }).getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-ibs-zfm-tp')).toHaveValue('1');
});

test('produto fiscal: 811 e 410030 não mostram "ainda não é gerado"', async ({ page }) => {
    await abrir(page);
    await escolherFiscal(page, 'pf-ibs-cst', '811');
    await escolherFiscal(page, 'pf-cclasstrib', '811001');
    await expect(page.locator('#pf-ibs-nao-gerado')).toHaveCount(0);
    await escolherFiscal(page, 'pf-ibs-cst', '410');
    await escolherFiscal(page, 'pf-cclasstrib', '410030');
    await expect(page.locator('#pf-ibs-nao-gerado')).toHaveCount(0);
});

test('produto fiscal: 620 continua não gerado', async ({ page }) => {
    await abrir(page);
    await escolherFiscal(page, 'pf-ibs-cst', '620');
    await escolherFiscal(page, 'pf-cclasstrib', '620001');
    await expect(page.locator('#pf-ibs-nao-gerado')).toHaveText('O CST 620 do IBS/CBS ainda não é gerado no XML da NF-e; fale com o contador.');
});
