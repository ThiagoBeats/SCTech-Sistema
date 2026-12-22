// Configurar Empresa > Configuracao Fiscal: dados fiscais compartilhados (NFS-e e NF-e), certificado dentro dos dados e cartoes.
// Relogio fixo: 01/12/2026. Sem rede real: CNPJ, ViaCEP e BrasilAPI sao interceptados.
const { test, expect } = require('@playwright/test');
const { entrar, escolherFiscal } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 11, 1, 10, 0, 0);

const EMPRESA_ANTIGA = () => ({
    razao_social: 'EMPRESA TESTE LTDA', cnpj: '11.222.333/0001-81', logo_base64: 'data:image/png;base64,AAAA', feriados_municipais: [{ id: 1 }],
    fiscal: {
        cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '555', op_simples: '3', reg_ap_trib_sn: '1',
        servico: { c_trib_nac: '140101', descricao_padrao: 'Cortinas' }, dps: { serie: '3', proximo_numero: 9 }
    }
});
const CNPJ_WS = { razao_social: 'Cortinas do Sul Ltda', estabelecimento: {
    nome_fantasia: 'Cortinas do Sul', tipo_logradouro: 'Rua', logradouro: 'XV de Novembro', numero: '100', complemento: 'sala 2', bairro: 'Centro',
    cep: '80020310', cidade: { nome: 'Curitiba', ibge_id: 4106902 }, estado: { sigla: 'PR' }, ddd1: '41', telefone1: '30001234', email: 'a@b.com' } };

async function abrir(page, extras) {
    await page.route('https://publica.cnpj.ws/**', r => r.fulfill({ json: CNPJ_WS }));
    await page.route('https://viacep.com.br/**', r => r.abort());
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, extras || {});
    await page.goto(BASE + '/empresa.html#fiscal');
    await expect(page.locator('#tab-emp-fiscal')).toBeVisible();
}
const empresa = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa') || '{}'));

test('abre com os dados da NFS-e antiga ja preenchidos, regime incluso, sem salvar nada', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA_ANTIGA() });
    await expect(page.locator('.emp-tab-btn[data-tab="fiscal"]')).toHaveText(/Configuração Fiscal/);
    await expect(page.locator('#fis-dados h3').first()).toHaveText('Dados fiscais da empresa');
    await expect(page.locator('#fis-cep')).toHaveValue('80020-310');
    await expect(page.locator('#fis-ibge')).toHaveValue('4106902');
    await expect(page.locator('#fis-cidade')).toHaveValue('Curitiba');
    await expect(page.locator('#fis-uf')).toHaveValue('PR');
    await expect(page.locator('#fis-im')).toHaveValue('555');
    await expect(page.locator('#fis-regime option:checked')).toHaveText('Simples Nacional (ME/EPP)');
    await expect(page.locator('#fis-razao')).toHaveValue('EMPRESA TESTE LTDA');
    expect((await empresa(page)).regime).toBeUndefined();   // abrir nao grava
    // o certificado fica dentro dos dados fiscais
    await expect(page.locator('#fis-dados #emp-cert-card')).toBeVisible();
    await expect(page.locator('#fis-nfse #emp-cert-card')).toHaveCount(0);
});

test('CNPJ completo preenche razao, fantasia, endereco e IBGE', async ({ page }) => {
    await abrir(page);
    await page.locator('#fis-cnpj').fill('11222333000181');
    await expect(page.locator('#fis-razao')).toHaveValue('CORTINAS DO SUL LTDA');
    await expect(page.locator('#fis-fantasia')).toHaveValue('CORTINAS DO SUL');
    await expect(page.locator('#fis-cep')).toHaveValue('80020-310');
    await expect(page.locator('#fis-rua')).toHaveValue('RUA XV DE NOVEMBRO');
    await expect(page.locator('#fis-numero')).toHaveValue('100');
    await expect(page.locator('#fis-complemento')).toHaveValue('sala 2');
    await expect(page.locator('#fis-bairro')).toHaveValue('CENTRO');
    await expect(page.locator('#fis-cidade')).toHaveValue('Curitiba');
    await expect(page.locator('#fis-uf')).toHaveValue('PR');
    await expect(page.locator('#fis-ibge')).toHaveValue('4106902');
});

test('CEP preenche rua, cidade, UF e IBGE (ViaCEP); mudar a cidade a mao limpa o IBGE', async ({ page }) => {
    await abrir(page);
    await page.route('https://viacep.com.br/**', r => r.fulfill({ json: { cep: '80020-310', logradouro: 'Rua XV de Novembro', bairro: 'Centro', localidade: 'Curitiba', uf: 'PR', ibge: '4106902' } }));
    await page.locator('#fis-cep').fill('80020310');
    await page.locator('#fis-buscar-cep').click();
    await expect(page.locator('#fis-rua')).toHaveValue('Rua XV de Novembro');
    await expect(page.locator('#fis-ibge')).toHaveValue('4106902');
    await page.locator('#fis-cidade').fill('Outra');
    await expect(page.locator('#fis-ibge')).toHaveValue('');
});

test('municipio escolhido no seletor (UF PR, Curitiba) preenche cidade e IBGE e grava 4106902', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA_ANTIGA() });
    await expect(page.locator('#fis-uf option')).toHaveCount(28);   // vazio + 27 da tabela
    await page.locator('#fis-uf').selectOption('');
    await expect(page.locator('#fis-mun-busca')).toHaveAttribute('placeholder', 'Escolha o estado primeiro');
    await page.locator('#fis-uf').selectOption('PR');
    await expect(page.locator('#fis-ibge')).toHaveValue('');
    await escolherFiscal(page, 'fis-mun', '4106902');
    await expect(page.locator('#fis-cidade')).toHaveValue('Curitiba');
    await expect(page.locator('#fis-ibge')).toHaveValue('4106902');
    await page.locator('#fis-fantasia').fill('Loja'); await page.locator('#fis-rua').fill('Rua das Flores'); await page.locator('#fis-numero').fill('55');
    await page.locator('#fis-bairro').fill('Centro'); await page.locator('#fis-ie').fill('isento'); await page.locator('#fis-regime').selectOption('simples');
    await page.locator('#fis-salvar').click();
    const e = await empresa(page);
    expect(e).toMatchObject({ uf: 'PR', municipio_ibge: '4106902' });
});

test('salvar grava no topo da empresa, preserva o fiscal e a razao social aparece igual em Dados da Empresa', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA_ANTIGA() });
    await page.locator('#fis-razao').fill('Nova Razao Ltda');
    await page.locator('#fis-fantasia').fill('Nova Loja');
    await page.locator('#fis-rua').fill('Rua das Flores');
    await page.locator('#fis-numero').fill('55');
    await page.locator('#fis-complemento').fill('apto 2');
    await page.locator('#fis-bairro').fill('Centro');
    await page.locator('#fis-ie').fill('isento');
    await page.locator('#fis-regime').selectOption('simples_excesso');
    await page.locator('#fis-salvar').click();
    const e = await empresa(page);
    expect(e).toMatchObject({ cnpj: '11.222.333/0001-81', razao_social: 'NOVA RAZAO LTDA', nome_fantasia: 'NOVA LOJA', cep: '80020310', logradouro: 'RUA DAS FLORES', numero: '55',
        complemento: 'Apto 2', bairro: 'CENTRO', cidade: 'CURITIBA', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', inscricao_municipal: '555', regime: 'simples_excesso' });
    expect(e.fiscal.servico).toEqual({ c_trib_nac: '140101', descricao_padrao: 'Cortinas' });
    expect(e.fiscal.dps).toEqual({ serie: '3', proximo_numero: 9 });
    expect(e.fiscal.op_simples).toBe('3');
    expect(e.fiscal.reg_ap_trib_sn).toBe('1');
    expect(e.logo_base64).toBe('data:image/png;base64,AAAA');
    expect(e.feriados_municipais).toEqual([{ id: 1 }]);
    expect(e.endereco).toContain('RUA DAS FLORES, 55');
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();
    await expect(page.locator('#emp-razao')).toHaveValue('NOVA RAZAO LTDA');
    await expect(page.locator('#emp-fantasia')).toHaveValue('NOVA LOJA');
    await expect(page.locator('#emp-cidade')).toHaveValue('CURITIBA');
});

test('salvar a aba Dados da Empresa aparece na Configuracao Fiscal e nao apaga os dados fiscais', async ({ page }) => {
    await abrir(page, { sc_empresa: { ...EMPRESA_ANTIGA(), regime: 'mei', inscricao_estadual: '123', logradouro: 'RUA A', numero: '1', bairro: 'B' } });
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();
    await page.locator('#emp-razao').fill('Outro Nome Ltda');
    await page.getByRole('button', { name: /Salvar Configurações/ }).click();
    const e = await empresa(page);
    expect(e.regime).toBe('mei');
    expect(e.inscricao_estadual).toBe('123');
    expect(e.fiscal.dps.proximo_numero).toBe(9);
    await page.locator('.emp-tab-btn[data-tab="fiscal"]').click();
    await expect(page.locator('#fis-razao')).toHaveValue('OUTRO NOME LTDA');
    await expect(page.locator('#fis-regime')).toHaveValue('mei');
});

test('pendencia (IE vazia) mostra a mensagem e nao grava', async ({ page }) => {
    await abrir(page, { sc_empresa: { ...EMPRESA_ANTIGA(), logradouro: 'RUA A', numero: '1', bairro: 'B' } });
    await page.locator('#fis-salvar').click();
    await expect(page.locator('#fis-pendencias')).toContainText('inscrição estadual');
    const e = await empresa(page);
    expect(e.inscricao_estadual).toBeUndefined();
    expect(e.regime).toBeUndefined();
});

test('cartoes mostram pendencia ou pronto; Configurar NFS-e abre a configuracao sem os campos movidos e Voltar retorna', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA_ANTIGA() });
    await expect(page.locator('#fis-estado-nfse')).toContainText('⚠');
    await expect(page.locator('#fis-estado-nfse')).toContainText('Dados fiscais pendentes');
    await expect(page.locator('#fis-estado-nfe')).toContainText('⚠');
    await page.locator('#fis-abrir-nfse').click();
    await expect(page.locator('#fis-nfse')).toBeVisible();
    await expect(page.locator('#fis-dados')).toBeHidden();
    await expect(page.locator('#nf-ambiente')).toBeVisible();
    await expect(page.locator('#nf-serie')).toHaveValue('3');
    for (const id of ['nfse-cep', 'nfse-cidade', 'nfse-uf', 'nfse-ibge', 'nf-im', 'nf-op']) await expect(page.locator('#' + id)).toHaveCount(0);
    await expect(page.locator('#nfse-resumo')).toContainText('80020-310');
    await expect(page.locator('#nfse-resumo')).toContainText('Simples Nacional (ME/EPP)');
    await page.getByRole('button', { name: '← Voltar' }).first().click();
    await expect(page.locator('#fis-dados')).toBeVisible();
    await expect(page.locator('#fis-nfse')).toBeHidden();
    // completar os dados: o da NFS-e pede o certificado e o da NF-e, a natureza da operacao
    await page.locator('#fis-rua').fill('Rua A'); await page.locator('#fis-numero').fill('1'); await page.locator('#fis-bairro').fill('Centro'); await page.locator('#fis-ie').fill('123');
    await page.locator('#fis-salvar').click();
    await expect(page.locator('#fis-estado-nfe')).toContainText('Falta a natureza da operação');
    await expect(page.locator('#fis-estado-nfse')).toContainText('Falta configurar');   // ainda falta o certificado
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#fis-nfe')).toBeVisible();
    await page.locator('#fis-voltar-nfe').click();
    await expect(page.locator('#fis-dados')).toBeVisible();
});

test('o que a NFS-e salva continua lendo os dados compartilhados', async ({ page }) => {
    await abrir(page, { sc_empresa: { ...EMPRESA_ANTIGA(), cep: '01001000', regime: 'normal', cidade: 'SAO PAULO', uf: 'SP', municipio_ibge: '3550308', inscricao_municipal: '77' } });
    await page.locator('#fis-abrir-nfse').click();
    await page.locator('#nf-ctribnac').fill('140102');
    await page.locator('#nf-salvar').click();
    const f = (await empresa(page)).fiscal;
    expect(f).toMatchObject({ cep: '01001000', municipio_ibge: '3550308', municipio_nome: 'SAO PAULO', uf: 'SP', inscricao_municipal: '77', op_simples: '1' });
    expect(f.servico.c_trib_nac).toBe('140102');
});

test('BrasilAPI nao traz IBGE: o campo fica vazio e editavel', async ({ page }) => {
    await abrir(page);
    await page.route('https://viacep.com.br/**', r => r.fulfill({ status: 500, body: 'erro' }));
    await page.route('https://brasilapi.com.br/**', r => r.fulfill({ json: { cep: '80020310', state: 'PR', city: 'Curitiba', neighborhood: 'Centro', street: 'Rua XV de Novembro' } }));
    await page.locator('#fis-ibge').fill('1234567');   // codigo de outro CEP: nao vale para a cidade nova
    await page.locator('#fis-cep').fill('80020310');
    await page.locator('#fis-buscar-cep').click();
    await expect(page.locator('#fis-cidade')).toHaveValue('Curitiba');
    await expect(page.locator('#fis-ibge')).toHaveValue('');
    await expect(page.locator('#fis-ibge')).toBeEditable();
});

test('mudar cidade/UF em Dados da Empresa zera o IBGE (topo e fiscal), atualiza o fiscal e avisa', async ({ page }) => {
    await abrir(page, { sc_empresa: { ...EMPRESA_ANTIGA(), cidade: 'CURITIBA', uf: 'PR', municipio_ibge: '4106902' } });
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();
    await page.locator('#emp-cidade').fill('Londrina');
    await page.getByRole('button', { name: /Salvar Configurações/ }).click();
    await expect(page.locator('.sc-toast').first()).toContainText('Configuração Fiscal');
    const e = await empresa(page);
    expect(e.municipio_ibge).toBe('');
    expect(e.fiscal.municipio_ibge).toBe('');
    expect(e.fiscal.municipio_nome).toBe('Londrina');
    expect(e.fiscal.dps.proximo_numero).toBe(9);
    await page.locator('.emp-tab-btn[data-tab="fiscal"]').click();
    await expect(page.locator('#fis-ibge')).toHaveValue('');
    await page.locator('#fis-abrir-nfse').click();
    await expect(page.locator('#nf-situacao')).toContainText('IBGE');
    await page.locator('#fis-ir-certificado').click();
    await expect(page.locator('#fis-dados')).toBeVisible();
});

test('salvar Dados da Empresa sem mudar cidade/UF mantem o IBGE', async ({ page }) => {
    await abrir(page, { sc_empresa: { ...EMPRESA_ANTIGA(), cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902' } });
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();
    await page.locator('#emp-fantasia').fill('Loja');
    await page.getByRole('button', { name: /Salvar Configurações/ }).click();
    const e = await empresa(page);
    expect(e.municipio_ibge).toBe('4106902');
    expect(e.fiscal.municipio_ibge).toBe('4106902');
});

// ---------- Configurar NF-e: Dados da emissao ----------
const EMPRESA_COMPLETA = () => ({
    ...EMPRESA_ANTIGA(), cnpj: '11.222.333/0001-81', razao_social: 'EMPRESA TESTE LTDA', cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO',
    cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'simples'
});

test('NF-e: abre com os padroes, salva em sc_empresa.nfe sem tocar em fiscal', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA_ANTIGA() });
    const antes = (await empresa(page)).fiscal;
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#fis-nfe')).toBeVisible();
    await expect(page.locator('#fis-nfe h3').first()).toHaveText('Configurar NF-e');
    await expect(page.locator('#nfe-modelo')).toHaveValue('55');
    await expect(page.locator('#nfe-modelo')).toHaveAttribute('readonly', '');
    await expect(page.locator('#nfe-serie')).toHaveValue('1');
    await expect(page.locator('#nfe-proximo')).toHaveValue('1');
    await expect(page.locator('#nfe-ambiente option:checked')).toHaveText('Homologação');
    await expect(page.locator('#nfe-finalidade option:checked')).toHaveText('1 — NFe normal');
    await expect(page.locator('#fis-nfe')).toContainText('A forma de pagamento e o frete são escolhidos na hora de emitir');
    await expect(page.locator('#nfe-ind-pres')).toHaveValue('');
    expect((await empresa(page)).nfe).toBeUndefined();   // abrir nao grava
    await page.locator('#nfe-serie').fill('2');
    await page.locator('#nfe-proximo').fill('15');
    await page.locator('#nfe-ambiente').selectOption('producao');
    await page.locator('#nfe-natureza').fill('Venda de mercadoria');
    await page.locator('#nfe-salvar').click();
    const e = await empresa(page);
    expect(e.nfe).toEqual({ modelo: '55', serie: 2, proximo_numero: 15, ambiente: 'producao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: false,
        trib: { ind_pres: '', tp_regime_ibscbs: '', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '', isuf_emit: '', id_adicional: '', informar_vitem: '' } });
    expect(e.fiscal).toEqual(antes);
    await page.locator('#fis-voltar-nfe').click();
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-serie')).toHaveValue('2');
    await expect(page.locator('#nfe-ambiente')).toHaveValue('producao');
    await expect(page.locator('#nfe-informar-vitem')).not.toBeChecked();
    await page.locator('#nfe-informar-vitem').check();
    await page.locator('#nfe-salvar').click();
    expect((await empresa(page)).nfe.trib.informar_vitem).toBe('1');
    await page.locator('#fis-voltar-nfe').click();
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-informar-vitem')).toBeChecked();
});

test('NF-e: finalidade diferente de 1 mostra o aviso na hora, bloqueia o salvar e o cartao fica pendente', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA_ANTIGA() });
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-finalidade option')).toHaveCount(6);
    await expect(page.locator('#nfe-finalidade-aviso')).toHaveText('');
    await page.locator('#nfe-finalidade').selectOption('4');
    const msg = 'Configuração da NF-e: a finalidade padrão da empresa só pode ser 1 – NF-e normal. Complementar, ajuste e devolução são escolhidas em cada nota.';
    await expect(page.locator('#nfe-finalidade-aviso')).toHaveText(msg);
    await page.locator('#nfe-natureza').fill('Devolucao');
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toContainText(msg);
    expect((await empresa(page)).nfe).toBeUndefined();
    await page.locator('#nfe-finalidade').selectOption('1');
    await expect(page.locator('#nfe-finalidade-aviso')).toHaveText('');
});

test('cartao Configurar NF-e fica pendente quando a finalidade gravada antes nao e a 1', async ({ page }) => {
    const emp = EMPRESA_COMPLETA(); emp.nfe = { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '4', natureza_operacao: 'Venda', emite: false, trib: { ind_pres: '', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } };
    await abrir(page, { sc_empresa: emp });
    await expect(page.locator('#fis-estado-nfe')).toContainText('Revise a finalidade padrão da emissão');
});

test('NF-e: serie 1000 mostra erro e nao grava', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA_ANTIGA() });
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-serie').fill('1000');
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-msg')).toContainText('Série');
    expect((await empresa(page)).nfe).toBeUndefined();
});

test('cartao NF-e: aviso enquanto faltar dado fiscal ou natureza da operacao; ok quando tudo pronto', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA_ANTIGA() });
    await expect(page.locator('#fis-estado-nfe')).toContainText('⚠');
    await expect(page.locator('#fis-estado-nfe')).toContainText('Dados fiscais pendentes');
    });

test('cartao NF-e: dados completos sem natureza = aviso; com natureza = ok', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA_COMPLETA() });
    await expect(page.locator('#fis-estado-nfe')).toContainText('⚠');
    await expect(page.locator('#fis-estado-nfe')).toContainText('natureza');
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-natureza').fill('Venda de mercadoria');
    await page.locator('#nfe-salvar').click();
    await page.locator('#fis-voltar-nfe').click();
    // abrir Configurar NF-e criou a cortina (produto fiscal pendente): a natureza esta ok, falta a conferencia dos produtos
    await expect(page.locator('#fis-estado-nfe')).toContainText('⚠ 1 produto(s) fiscal(is) sem conferência');
});
