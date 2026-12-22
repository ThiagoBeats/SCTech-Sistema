// Configurar NF-e (empresa): tpRegimeIBSCBS e o bloco de aliquotas conforme FiscalEmpresaCore.geraIbsCbs. A tela so mostra o que o nucleo devolve.
// Relogio fixo: 22/12/2026. Sem rede real. Os valores de tpRegimeIBSCBS 1 a 4 sao os do XSD; nada e sugerido pela tela.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 11, 22, 10, 0, 0);

const EMPRESA = (regime, trib) => ({
    razao_social: 'EMPRESA TESTE LTDA', cnpj: '11.222.333/0001-81', logo_base64: 'data:image/png;base64,AAAA', feriados_municipais: [{ id: 1 }],
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902',
    inscricao_estadual: 'ISENTO', regime,
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', ...(trib ? { trib } : {}) },
    fiscal: { cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '555', op_simples: '3', reg_ap_trib_sn: '1' }
});

async function abrir(page, regime, trib) {
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.route('https://viacep.com.br/**', r => r.abort());
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_empresa: EMPRESA(regime, trib) });
    await page.goto(BASE + '/empresa.html#fiscal');
    await expect(page.locator('#tab-emp-fiscal')).toBeVisible();
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-ind-pres')).toBeVisible();
}
const empresa = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa') || '{}'));
// a mensagem exata do nucleo (Task 1), lida da mesma funcao que a tela usa
const mensagemNucleo = (page, regime, tp) => page.evaluate(([r, v]) => FiscalEmpresaCore.validarNfe({ serie: 1, proximo_numero: 1, trib: { ind_pres: '1', tp_regime_ibscbs: v } }, r).filter(t => /tpRegimeIBSCBS/.test(t)), [regime, tp]);

// o regime fica em "Dados fiscais da empresa": volta, troca (sem salvar) e reabre Configurar NF-e
async function trocarRegime(page, regime) {
    await page.locator('#fis-voltar-nfe').click();
    await page.locator('#fis-regime').selectOption(regime);
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-ind-pres')).toBeVisible();
}

test('empresa: o tipo de regime lista as quatro opções oficiais', async ({ page }) => {
    await abrir(page, 'normal');
    const op = page.locator('#nfe-tp-regime-ibscbs option');
    await expect(op).toHaveCount(5);
    await expect(op.nth(0)).toHaveText('Não informar');
    await expect(op.nth(0)).toHaveAttribute('value', '');
    await expect(op.nth(1)).toHaveText(/^1 — Contribuinte do Simples Nacional \(CRT=1 ou 2\) com opção/);
    await expect(op.nth(2)).toHaveText(/^2 — Contribuinte do Regime Normal \(CRT=3\)/);
    await expect(op.nth(3)).toHaveText(/^3 — Contribuinte do Regime Normal \(CRT=3\)/);
    await expect(op.nth(4)).toHaveText(/^4 — Contribuinte do Regime Normal \(CRT=3\)/);
    await expect(page.locator('#nfe-tp-regime-ibscbs')).toHaveValue('');   // nada vem escolhido
    await expect(page.locator('#nfe-tp-regime-grupo')).toContainText('Quem define é o contador; vazio = a tag não sai. No Simples Nacional só o valor 1 liga o IBS/CBS nos itens.');
});

test('empresa: Simples com a opção 1 mostra e exige as alíquotas', async ({ page }) => {
    await abrir(page, 'simples');
    await expect(page.locator('#nfe-trib-aliq')).toBeHidden();
    await page.locator('#nfe-tp-regime-ibscbs').selectOption('1');
    await expect(page.locator('#nfe-trib-aliq')).toBeVisible();
    await page.locator('#nfe-emite').check();
    await page.locator('#nfe-ind-pres').selectOption('1');
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('Configuração tributária: informe a alíquota do CBS em % (0 a 100, até 4 casas).');
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('informe a alíquota do IBS estadual');
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('informe a alíquota do IBS municipal');
    expect((await empresa(page)).nfe.trib).toBeUndefined();   // nao gravou
    await page.locator('#nfe-p-cbs').fill('0,9');
    await page.locator('#nfe-p-ibs-uf').fill('0,1');
    await page.locator('#nfe-p-ibs-mun').fill('0');
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toHaveCount(0);
    expect((await empresa(page)).nfe.trib.tp_regime_ibscbs).toBe('1');
    await page.reload();
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-tp-regime-ibscbs')).toHaveValue('1');
    await expect(page.locator('#nfe-trib-aliq')).toBeVisible();
});

test('empresa: Simples sem a opção não mostra as alíquotas', async ({ page }) => {
    await abrir(page, 'simples');
    await expect(page.locator('#nfe-tp-regime-grupo')).toBeVisible();
    await expect(page.locator('#nfe-trib-aliq')).toBeHidden();
    await page.locator('#nfe-emite').check();
    await page.locator('#nfe-ind-pres').selectOption('1');
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toHaveCount(0);
    expect((await empresa(page)).nfe.trib.tp_regime_ibscbs).toBe('');
});

test('empresa: valor incompatível não salva', async ({ page }) => {
    await abrir(page, 'normal');
    await page.locator('#nfe-ind-pres').selectOption('1');
    await page.locator('#nfe-tp-regime-ibscbs').selectOption('1');
    await page.locator('#nfe-salvar').click();
    const m1 = await mensagemNucleo(page, 'normal', '1');
    expect(m1).toHaveLength(1);
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('Configuração tributária: o tpRegimeIBSCBS 1 é de contribuinte do Simples Nacional (CRT 1 ou 2), mas a empresa é Regime Normal (Lucro Presumido ou Real) (CRT 3); corrija em Configuração Fiscal.');
    await expect(page.locator('#fis-nfe-pendencias')).toContainText(m1[0]);
    expect((await empresa(page)).nfe.trib).toBeUndefined();
    // Simples com 2
    await trocarRegime(page, 'simples');
    await page.locator('#nfe-ind-pres').selectOption('1');
    await page.locator('#nfe-tp-regime-ibscbs').selectOption('2');
    await page.locator('#nfe-salvar').click();
    const m2 = await mensagemNucleo(page, 'simples', '2');
    expect(m2).toHaveLength(1);
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('Configuração tributária: o tpRegimeIBSCBS 2 é de contribuinte do Regime Normal (CRT 3), mas a empresa é Simples Nacional (ME/EPP) (CRT 1); corrija em Configuração Fiscal.');
    await expect(page.locator('#fis-nfe-pendencias')).toContainText(m2[0]);
    expect((await empresa(page)).nfe.trib).toBeUndefined();
});

test('empresa: MEI esconde o campo, com valor mostra e acusa', async ({ page }) => {
    await abrir(page, 'mei');
    await expect(page.locator('#nfe-tp-regime-grupo')).toBeHidden();
    await expect(page.locator('#nfe-trib-aliq')).toBeHidden();
});
test('empresa: MEI com valor salvo mantém o campo visível e acusa', async ({ page }) => {
    await abrir(page, 'mei', { ind_pres: '1', tp_regime_ibscbs: '1' });
    await expect(page.locator('#nfe-tp-regime-grupo')).toBeVisible();
    await expect(page.locator('#nfe-tp-regime-ibscbs')).toHaveValue('1');
    await expect(page.locator('#nfe-trib-aliq')).toBeHidden();
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('Configuração tributária: o tpRegimeIBSCBS não vale para o MEI (CRT 4); deixe em branco em Configuração Fiscal.');
    expect((await empresa(page)).nfe.trib.tp_regime_ibscbs).toBe('1');   // nada apagado em silencio
});

test('empresa: valor salvo fora da lista fica visível e acusa, sem ser apagado', async ({ page }) => {
    await abrir(page, 'normal', { ind_pres: '1', tp_regime_ibscbs: '5' });
    await expect(page.locator('#nfe-tp-regime-ibscbs')).toHaveValue('5');
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('Configuração tributária: o tipo de regime do IBS/CBS (tpRegimeIBSCBS) deve ser 1, 2, 3 ou 4, ou ficar em branco.');
    expect((await empresa(page)).nfe.trib.tp_regime_ibscbs).toBe('5');
});

test('empresa: trocar o regime atualiza o bloco sem perder o valor digitado', async ({ page }) => {
    await abrir(page, 'normal');
    await page.locator('#nfe-ind-pres').selectOption('1');
    await page.locator('#nfe-p-cbs').fill('0,9');
    await page.locator('#nfe-p-ibs-uf').fill('0,1');
    await page.locator('#nfe-p-ibs-mun').fill('0');
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toHaveCount(0);
    await expect(page.locator('#nfe-trib-aliq')).toBeVisible();
    await trocarRegime(page, 'simples');
    await expect(page.locator('#nfe-trib-aliq')).toBeHidden();
    await expect(page.locator('#nfe-tp-regime-grupo')).toBeVisible();
    await page.locator('#nfe-tp-regime-ibscbs').selectOption('1');
    await expect(page.locator('#nfe-trib-aliq')).toBeVisible();
    await expect(page.locator('#nfe-p-cbs')).toHaveValue('0,9');
    await page.locator('#nfe-tp-regime-ibscbs').selectOption('');
    await expect(page.locator('#nfe-trib-aliq')).toBeHidden();
    await trocarRegime(page, 'mei');
    await expect(page.locator('#nfe-tp-regime-grupo')).toBeHidden();   // MEI sem valor: some
    await expect(page.locator('#nfe-trib-aliq')).toBeHidden();
    await trocarRegime(page, 'normal');
    await expect(page.locator('#nfe-trib-aliq')).toBeVisible();
    await expect(page.locator('#nfe-p-cbs')).toHaveValue('0,9');
    await expect(page.locator('#nfe-p-ibs-uf')).toHaveValue('0,1');
    await expect(page.locator('#nfe-p-ibs-mun')).toHaveValue('0');
});
