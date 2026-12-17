// Entrega 1 da NFS-e: Configurar Empresa > Configuracao Fiscal > Configurar NFS-e (configuracao fiscal + certificado A1 movido para la).
// Relogio fixo: 01/12/2026. Sem rede real: ViaCEP e BrasilAPI sao interceptados.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 11, 1, 10, 0, 0);
const fx = n => path.join(__dirname, '..', 'fixtures', 'certificado', n);

async function abrir(page, extras) {
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, extras || {});
    await page.goto(BASE + '/empresa.html#fiscal');
    await expect(page.locator('#tab-emp-fiscal')).toBeVisible();
    await page.locator('#fis-abrir-nfse').click();   // a configuracao da NFS-e fica atras do cartao "Configurar NFS-e"
    await expect(page.locator('#fis-nfse')).toBeVisible();
}
// CEP, municipio, UF, IBGE, inscricao municipal e regime sao dados fiscais compartilhados (tela Dados fiscais): aqui simulados direto nos dados.
const OP_REGIME = { '1': 'normal', '2': 'mei', '3': 'simples', '': '' };
const compart = (page, d) => page.evaluate(d => {
    const e = JSON.parse(localStorage.getItem('sc_empresa') || '{}'); const f = e.fiscal = e.fiscal || {};
    if ('op' in d) { f.op_simples = d.op; e.regime = d.op === '1' ? 'normal' : d.op === '2' ? 'mei' : d.op === '3' ? 'simples' : ''; }
    ['uf', 'municipio_ibge', 'inscricao_municipal', 'cep'].forEach(k => { if (k in d) { e[k] = d[k]; f[k] = d[k]; } });
    if ('cidade' in d) { e.cidade = d.cidade; f.municipio_nome = d.cidade; }
    localStorage.setItem('sc_empresa', JSON.stringify(e)); NfseConfig.recarregar();
}, d);
const fiscalSalvo = page => page.evaluate(() => (JSON.parse(localStorage.getItem('sc_empresa') || '{}')).fiscal || null);

test('a area NFS-e abre, o certificado A1 fica nos dados fiscais e nao em Dados da Empresa', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('.emp-tab-btn[data-tab="fiscal"]')).toHaveText(/Configuração Fiscal/);
    await expect(page.locator('#fis-dados #emp-cert-card')).toHaveCount(1);
    await expect(page.locator('#tab-emp-dados #emp-cert-card')).toHaveCount(0);
    await expect(page.locator('#fis-nfse h3').first()).toContainText('Configurações fiscais e emissão de NFS-e');
    // nada vem preenchido com aliquota
    for (const id of ['nf-aliq', 'nf-psn', 'nf-fed', 'nf-est', 'nf-mun']) await expect(page.locator('#' + id)).toHaveValue('');
    await expect(page.locator('#nf-ambiente')).toHaveValue('testes');
    await expect(page.locator('#nf-serie')).toHaveValue('1');
    await expect(page.locator('#nf-prox')).toHaveValue('1');
    // a aba Dados nao tem mais regime, estimativa de imposto nem tipo de nota (ficam nesta aba)
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();
    for (const id of ['emp-regime', 'emp-aliquota', 'emp-nota-tipo']) await expect(page.locator('#' + id)).toHaveCount(0);
});

test('MEI desabilita aliquota e retencao; ME-EPP: aliquota so com retencao', async ({ page }) => {
    await abrir(page);
    await compart(page, { op: '2' });
    await expect(page.locator('#nf-aliq')).toBeDisabled();
    await expect(page.locator('#nf-tpret')).toBeDisabled();
    await expect(page.locator('#nf-regap-grupo')).toBeHidden();
    await expect(page.locator('#nf-aliq-dica')).toContainText('Não informar: pela sua configuração a Receita calcula/proíbe');
    await expect(page.locator('#nf-tot-ind0')).toBeVisible();
    await expect(page.locator('#nf-tot-psn')).toBeHidden();
    await expect(page.locator('#nf-pc-card')).toBeHidden();

    await compart(page, { op: '3' });
    await expect(page.locator('#nf-regap-grupo')).toBeVisible();
    await expect(page.locator('#nf-tot-psn')).toBeVisible();
    await page.locator('#nf-regap').selectOption('1');
    await expect(page.locator('#nf-aliq')).toBeDisabled();          // sem retencao: proibida
    await expect(page.locator('#nf-tpret')).toBeEnabled();
    await page.locator('#nf-tpret').selectOption('2');
    await expect(page.locator('#nf-aliq')).toBeEnabled();           // com retencao: obrigatoria
    await expect(page.locator('#nf-aliq-dica')).toContainText('entre 1,8% e 5%');
    await page.locator('#nf-aliq').fill('1,79');
    await expect(page.locator('#nf-situacao')).toContainText('Alíquota do ISS precisa estar entre 1,8% e 5%');
    await page.locator('#nf-aliq').fill('2,5');
    await expect(page.locator('#nf-situacao')).not.toContainText('Alíquota do ISS');

    await compart(page, { op: '1' });
    await expect(page.locator('#nf-regap-grupo')).toBeHidden();
    await expect(page.locator('#nf-aliq')).toBeDisabled();           // nao optante: convenio ativo
    await expect(page.locator('#nf-aliq')).toHaveValue('');
    await expect(page.locator('#nf-tot-vp')).toBeVisible();
    await expect(page.locator('#nf-pc-card')).toBeVisible();
    await expect(page.locator('#nf-pc-campos')).toBeHidden();
    await page.locator('#nf-pc-usar').check();
    await expect(page.locator('#nf-pc-campos')).toBeVisible();
});

test('salvar e recarregar mantem tudo; salvar a aba Dados nao apaga o fiscal e vice-versa', async ({ page }) => {
    await abrir(page, { sc_empresa: { razao_social: 'EMPRESA TESTE LTDA', cnpj: '12.345.678/0001-95' } });
    await page.locator('#nf-ambiente').selectOption('testes');
    await compart(page, { cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_municipal: '123456', op: '3' });
    await page.locator('#nf-regap').selectOption('1');
    await page.locator('#nf-ctribnac').fill('140101');
    await page.locator('#nf-ctribmun').fill('001');
    await page.locator('#nf-desc').fill('Fornecimento e instalação de cortinas');
    await page.locator('#nf-tpret').selectOption('2');
    await page.locator('#nf-aliq').fill('2,5');
    await page.locator('#nf-local').selectOption('empresa');
    await page.locator('#nf-psn').fill('6,5');
    await page.locator('#nf-serie').fill('7');
    await page.locator('#nf-prox').fill('42');
    await page.locator('#nf-mun-add').click();
    await page.locator('#nf-mun-lista [data-k="ibge"]').fill('3550308');
    await page.locator('#nf-mun-lista [data-k="nome"]').fill('São Paulo');
    await page.locator('#nf-mun-lista [data-k="c_trib_mun"]').fill('002');
    await page.locator('#nf-mun-lista [data-k="aliquota"]').fill('3');
    await page.locator('#nf-salvar').click();
    const f = await fiscalSalvo(page);
    expect(f.municipio_ibge).toBe('4106902');
    expect(f.op_simples).toBe('3');
    expect(f.reg_ap_trib_sn).toBe('1');
    expect(f.iss).toEqual({ trib_issqn: '1', tp_ret: '2', aliquota: 2.5 });
    expect(f.tot_trib.p_sn).toBe(6.5);
    expect(f.dps).toEqual({ serie: '7', proximo_numero: 42 });
    expect(f.por_municipio).toEqual([{ ibge: '3550308', nome: 'São Paulo', c_trib_mun: '002', aliquota: 3, tp_ret: '' }]);

    await page.reload();
    await expect(page.locator('#tab-emp-fiscal')).toBeVisible();
    await page.locator('#fis-abrir-nfse').click();
    await expect(page.locator('#nfse-resumo')).toContainText('IBGE: 4106902');
    await expect(page.locator('#nfse-resumo')).toContainText('Simples Nacional (ME/EPP)');
    await expect(page.locator('#nf-regap')).toHaveValue('1');
    await expect(page.locator('#nf-aliq')).toHaveValue('2,5');
    await expect(page.locator('#nf-psn')).toHaveValue('6,5');
    await expect(page.locator('#nf-prox')).toHaveValue('42');
    await expect(page.locator('#nf-local')).toHaveValue('empresa');
    await expect(page.locator('#nf-mun-lista [data-k="nome"]')).toHaveValue('São Paulo');

    // salvar a aba Dados da Empresa preserva o fiscal
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();
    await page.locator('#emp-fantasia').fill('Minha Loja');
    await page.getByRole('button', { name: /Salvar Configurações/ }).click();
    const emp = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')));
    expect(emp.nome_fantasia).toBe('MINHA LOJA');
    expect(emp.fiscal.municipio_ibge).toBe('4106902');
    expect(emp.fiscal.dps.proximo_numero).toBe(42);

    // salvar o fiscal preserva os dados da empresa
    await page.locator('.emp-tab-btn[data-tab="fiscal"]').click();
    await compart(page, { inscricao_municipal: '999' });
    await page.locator('#nf-salvar').click();
    const emp2 = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')));
    expect(emp2.nome_fantasia).toBe('MINHA LOJA');
    expect(emp2.razao_social).toBe('EMPRESA TESTE LTDA');
    expect(emp2.fiscal.inscricao_municipal).toBe('999');
});

test('trocar para Producao pede confirmacao (cancelar volta para Testes)', async ({ page }) => {
    await abrir(page);
    await page.locator('#nf-ambiente').selectOption('producao');
    await expect(page.locator('#sc-modal-msg')).toContainText('PRODUÇÃO');
    await page.locator('#sc-modal-cancel').click();
    await expect(page.locator('#nf-ambiente')).toHaveValue('testes');
    await page.locator('#nf-ambiente').selectOption('producao');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#nf-ambiente')).toHaveValue('producao');
    await page.locator('#nf-salvar').click();
    expect((await fiscalSalvo(page)).ambiente).toBe('producao');
});

test('diminuir o proximo numero avisa e pede confirmacao ao salvar', async ({ page }) => {
    await abrir(page);
    await page.locator('#nf-prox').fill('10');
    await page.locator('#nf-salvar').click();
    expect((await fiscalSalvo(page)).dps.proximo_numero).toBe(10);
    await page.locator('#nf-prox').fill('3');
    await expect(page.locator('#nf-prox-dica')).toContainText('o número salvo é 10');
    await page.locator('#nf-salvar').click();
    await expect(page.locator('#sc-modal-msg')).toContainText('menor que o salvo');
    await page.locator('#sc-modal-cancel').click();
    expect((await fiscalSalvo(page)).dps.proximo_numero).toBe(10);
});

test('situacao lista o que falta e vira "Pronta para emitir" quando completa (certificado de teste)', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#nf-situacao-falta')).toBeVisible();
    await expect(page.locator('#nf-situacao')).toContainText('código IBGE de 7 dígitos');
    await expect(page.locator('#nf-situacao')).toContainText('Escolha a situação no Simples');
    await expect(page.locator('#nf-situacao')).toContainText('código de tributação nacional tem 6 dígitos');
    await expect(page.locator('#nf-situacao')).toContainText('Anexe o certificado digital A1');
    await compart(page, { op: '2', uf: 'PR', municipio_ibge: '3550308' });
    await expect(page.locator('#nf-situacao')).toContainText('código IBGE não é da UF informada');
    await compart(page, { municipio_ibge: '4106902' });
    await page.locator('#nf-ctribnac').fill('140101');
    await expect(page.locator('#nf-situacao')).not.toContainText('IBGE');
    await expect(page.locator('#nf-situacao')).toContainText('Anexe o certificado digital A1');
    await page.locator('#fis-voltar-nfse').click();   // o certificado fica nos dados fiscais
    await page.locator('#emp-cert-arquivo').setInputFiles(fx('teste-aes.pfx'));
    await page.locator('#emp-cert-senha').fill('teste123');
    await page.locator('#emp-cert-conferir').click();
    await expect(page.locator('#emp-cert-titular')).toHaveText('EMPRESA TESTE LTDA');
    await page.locator('#fis-abrir-nfse').click();
    await expect(page.locator('#nf-situacao-ok')).toHaveText(/Pronta para emitir/);
    // tirar o regime volta a faltar
    await compart(page, { op: '' });
    await expect(page.locator('#nf-situacao-falta')).toBeVisible();
});

test('regime especial em ME-EPP mostra aviso', async ({ page }) => {
    await abrir(page);
    await compart(page, { op: '3' });
    await page.locator('#nf-regap').selectOption('2');
    await page.locator('#nf-regesp').selectOption('5');
    await page.locator('#nf-regap').selectOption('1');
    await expect(page.locator('#nf-regesp')).toHaveValue('0');
    await expect(page.locator('#nf-regesp-nota')).toBeVisible();
    await expect(page.locator('#nf-regesp-nota')).toContainText('Com regime especial, a retenção e a alíquota não são informadas.');
    await compart(page, { op: '2' });
    await expect(page.locator('#nf-regesp-nota')).toBeHidden();
});

test('serie e proximo numero invalidos aparecem na situacao (sem coercao)', async ({ page }) => {
    await abrir(page);
    await page.locator('#nf-prox').fill('0x10');
    await expect(page.locator('#nf-situacao')).toContainText('o próximo número precisa ser um número inteiro');
    await page.locator('#nf-prox').fill('');
    await expect(page.locator('#nf-situacao')).toContainText('o próximo número precisa ser um número inteiro');
    await page.locator('#nf-prox').fill('5');
    await expect(page.locator('#nf-situacao')).not.toContainText('o próximo número');
    await page.locator('#nf-serie').fill('1a');
    await expect(page.locator('#nf-situacao')).toContainText('a série precisa ser um número inteiro');
});
