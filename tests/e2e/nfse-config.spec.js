// Entrega 1 da NFS-e: Configurar Empresa > Fiscal e NFS-e (configuracao fiscal + certificado A1 movido para la).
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
}
const fiscalSalvo = page => page.evaluate(() => (JSON.parse(localStorage.getItem('sc_empresa') || '{}')).fiscal || null);

test('a aba nova abre e o certificado A1 aparece nela e nao em Dados da Empresa', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('.emp-tab-btn[data-tab="fiscal"]')).toHaveText(/Fiscal e NFS-e/);
    await expect(page.locator('#tab-emp-fiscal #emp-cert-card')).toBeVisible();
    await expect(page.locator('#tab-emp-dados #emp-cert-card')).toHaveCount(0);
    await expect(page.locator('#tab-emp-fiscal h3').first()).toContainText('Configurações fiscais e emissão de NFS-e');
    // nada vem preenchido com aliquota
    for (const id of ['nf-aliq', 'nf-psn', 'nf-fed', 'nf-est', 'nf-mun']) await expect(page.locator('#' + id)).toHaveValue('');
    await expect(page.locator('#nf-ambiente')).toHaveValue('testes');
    await expect(page.locator('#nf-serie')).toHaveValue('1');
    await expect(page.locator('#nf-prox')).toHaveValue('1');
    // a aba Dados continua com o campo de estimativa e a dica para a aba nova
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();
    await expect(page.locator('#emp-aliquota')).toBeVisible();
    await expect(page.locator('#tab-emp-dados a[href="#fiscal"]')).toBeVisible();
});

test('MEI desabilita aliquota e retencao; ME-EPP: aliquota so com retencao', async ({ page }) => {
    await abrir(page);
    await page.locator('#nf-op').selectOption('2');
    await expect(page.locator('#nf-aliq')).toBeDisabled();
    await expect(page.locator('#nf-tpret')).toBeDisabled();
    await expect(page.locator('#nf-regap-grupo')).toBeHidden();
    await expect(page.locator('#nf-aliq-dica')).toContainText('Não informar: pela sua configuração a Receita calcula/proíbe');
    await expect(page.locator('#nf-tot-ind0')).toBeVisible();
    await expect(page.locator('#nf-tot-psn')).toBeHidden();
    await expect(page.locator('#nf-pc-card')).toBeHidden();

    await page.locator('#nf-op').selectOption('3');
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

    await page.locator('#nf-op').selectOption('1');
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
    await page.locator('#nfse-cidade').fill('Curitiba');
    await page.locator('#nfse-uf').selectOption('PR');
    await page.locator('#nfse-ibge').fill('4106902');
    await page.locator('#nf-im').fill('123456');
    await page.locator('#nf-op').selectOption('3');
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
    await expect(page.locator('#nfse-ibge')).toHaveValue('4106902');
    await expect(page.locator('#nf-op')).toHaveValue('3');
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
    await page.locator('#nf-im').fill('999');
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
    await page.locator('#nf-op').selectOption('2');
    await page.locator('#nfse-uf').selectOption('PR');
    await page.locator('#nfse-ibge').fill('3550308');
    await expect(page.locator('#nf-situacao')).toContainText('código IBGE não é da UF informada');
    await page.locator('#nfse-ibge').fill('4106902');
    await page.locator('#nf-ctribnac').fill('140101');
    await expect(page.locator('#nf-situacao')).not.toContainText('IBGE');
    await expect(page.locator('#nf-situacao')).toContainText('Anexe o certificado digital A1');
    await page.locator('#emp-cert-arquivo').setInputFiles(fx('teste-aes.pfx'));
    await page.locator('#emp-cert-senha').fill('teste123');
    await page.locator('#emp-cert-conferir').click();
    await expect(page.locator('#emp-cert-titular')).toHaveText('EMPRESA TESTE LTDA');
    await expect(page.locator('#nf-situacao-ok')).toHaveText(/Pronta para emitir/);
    // tirar o regime volta a faltar
    await page.locator('#nf-op').selectOption('');
    await expect(page.locator('#nf-situacao-falta')).toBeVisible();
});

test('CEP da empresa preenche cidade, UF e o IBGE (ViaCEP)', async ({ page }) => {
    await page.route('https://viacep.com.br/**', r => r.fulfill({ json: { cep: '80020-310', logradouro: 'Rua XV de Novembro', bairro: 'Centro', localidade: 'Curitiba', uf: 'PR', ibge: '4106902' } }));
    await abrir(page);
    await page.locator('#nfse-cep').fill('80020310');
    await page.locator('#nfse-buscar-cep').click();
    await expect(page.locator('#nfse-ibge')).toHaveValue('4106902');
    await expect(page.locator('#nfse-cidade')).toHaveValue('Curitiba');
    await expect(page.locator('#nfse-uf')).toHaveValue('PR');
    await expect(page.locator('#nf-situacao')).not.toContainText('IBGE');
    await page.locator('#nf-salvar').click();
    const f = await fiscalSalvo(page);
    expect(f.municipio_ibge).toBe('4106902');
    expect(f.cep).toBe('80020310');
});

test('BrasilAPI nao traz IBGE: o campo fica vazio e editavel', async ({ page }) => {
    await page.route('https://viacep.com.br/**', r => r.fulfill({ status: 500, body: 'erro' }));
    await page.route('https://brasilapi.com.br/**', r => r.fulfill({ json: { cep: '80020310', state: 'PR', city: 'Curitiba', neighborhood: 'Centro', street: 'Rua XV de Novembro' } }));
    await abrir(page);
    await page.locator('#nfse-ibge').fill('1234567');   // codigo de outro CEP: nao vale para a cidade nova
    await page.locator('#nfse-cep').fill('80020310');
    await page.locator('#nfse-buscar-cep').click();
    await expect(page.locator('#nfse-cidade')).toHaveValue('Curitiba');
    await expect(page.locator('#nfse-ibge')).toHaveValue('');
    await expect(page.locator('#nfse-ibge')).toBeEditable();
    await page.locator('#nfse-ibge').fill('4106902');
    await expect(page.locator('#nf-situacao')).not.toContainText('código IBGE');
});

test('editar cidade ou UF a mao limpa o IBGE; regime especial em ME-EPP mostra aviso', async ({ page }) => {
    await abrir(page);
    await page.locator('#nfse-ibge').fill('4106902');
    await page.locator('#nfse-cidade').fill('Curitiba');
    await expect(page.locator('#nfse-ibge')).toHaveValue('');
    await page.locator('#nfse-ibge').fill('4106902');
    await page.locator('#nfse-uf').selectOption('SC');
    await expect(page.locator('#nfse-ibge')).toHaveValue('');
    await page.locator('#nf-op').selectOption('3');
    await page.locator('#nf-regap').selectOption('2');
    await page.locator('#nf-regesp').selectOption('5');
    await page.locator('#nf-regap').selectOption('1');
    await expect(page.locator('#nf-regesp')).toHaveValue('0');
    await expect(page.locator('#nf-regesp-nota')).toBeVisible();
    await expect(page.locator('#nf-regesp-nota')).toContainText('Com regime especial, a retenção e a alíquota não são informadas.');
    await page.locator('#nf-op').selectOption('2');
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
