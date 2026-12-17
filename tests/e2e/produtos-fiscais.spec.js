// Configurar NF-e > Gerenciar produtos fiscais. Relogio fixo: 17/12/2026. Sem rede real.
// Os codigos fiscais abaixo sao so dados de teste (NCM 63039200 etc.), nao recomendacao fiscal.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);

const EMPRESA = (extra) => ({
    razao_social: 'EMPRESA TESTE LTDA', cnpj: '11.222.333/0001-81', logo_base64: 'data:image/png;base64,AAAA', feriados_municipais: [{ id: 1 }],
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902',
    inscricao_estadual: 'ISENTO', regime: 'simples',
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria' },
    fiscal: { cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '555', op_simples: '3', reg_ap_trib_sn: '1' },
    ...(extra || {})
});
const PERS = () => [
    { id: 1, nome: 'ROLO BRANCO', modelo: 'ROLÔ', preco: 100, estoque_atual: 1 },
    { id: 2, nome: 'ROLO CINZA', modelo: 'Rolô', preco: 100, estoque_atual: 1 },
    { id: 3, nome: 'DV BEGE', modelo: 'DOUBLE VISION', preco: 100, estoque_atual: 1 }
];
const MAT = () => [{ id: 11, referencia: 'TR-01', nome: 'TRILHO SUICO', unidade: 'm', preco: 48, min_estoque: 0, estoque_atual: 5 }];

async function abrir(page, extras) {
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.route('https://viacep.com.br/**', r => r.abort());
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_empresa: EMPRESA(), sc_pers: PERS(), sc_mat: MAT(), ...(extras || {}) });
    await page.goto(BASE + '/empresa.html#fiscal');
    await expect(page.locator('#tab-emp-fiscal')).toBeVisible();
}
async function gerenciar(page) {
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await expect(page.locator('#fis-nfe-produtos')).toBeVisible();
}
const empresa = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa') || '{}'));
const linha = (page, nome) => page.locator('#pf-lista tbody tr', { has: page.locator('strong', { hasText: new RegExp('^' + nome + '$') }) });
async function preencherCortina(page) {
    await page.locator('#pf-unidade').fill('UN');
    await page.locator('#pf-ncm').fill('63039200');
    await page.locator('#pf-origem').selectOption('0');
    await page.locator('#pf-cfop-int').fill('5102');
    await page.locator('#pf-cfop-ext').fill('6102');
    await page.locator('#pf-icms-cod').selectOption('102');
    await page.locator('#pf-pis-cst').selectOption('49');
    await page.locator('#pf-cofins-cst').selectOption('49');
    if (await page.locator('#pf-cativ-sn').count()) await page.locator('#pf-cativ-sn').selectOption('01');   // so no Simples/MEI
}

test('resumo, lista automatica, preencher, conferir, mudar NCM volta, sem duplicar e sem apagar o resto da empresa', async ({ page }) => {
    await abrir(page);
    const antes = await empresa(page);
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-produtos-resumo')).toContainText('3 produtos · 3 pendentes');
    await expect(page.locator('#fis-nfe')).toContainText('A forma de pagamento e o frete são escolhidos na hora de emitir, no pedido.');
    await page.locator('#nfe-gerenciar-produtos').click();
    const nomes = await page.locator('#pf-lista tbody tr td:first-child strong').allTextContents();
    expect(nomes).toEqual(['Cortina sob medida', 'Persiana Double Vision', 'Persiana Rolô']);
    for (const n of nomes) await expect(linha(page, n)).toContainText('⚠ Pendente');
    expect((await empresa(page)).produtos_fiscais.itens.map(i => i.id)).toEqual(['cortina', 'pers:DOUBLE VISION', 'pers:ROLO']);

    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-pendencias')).toContainText('NCM deve ter 8 dígitos');
    await expect(page.locator('#pf-conferido')).toHaveCount(0);   // so com tudo certo
    await preencherCortina(page);
    await expect(page.locator('#pf-pendencias')).toHaveCount(0);
    await expect(page.locator('#pf-conferido')).toBeVisible();
    await expect(page.locator('#pf-conferido')).not.toBeChecked();
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Cortina sob medida')).toContainText('⏳ Falta conferir');
    await expect(page.locator('#nfe-produtos-resumo')).toContainText('3 produtos · 2 pendentes · 1 falta conferir');

    await page.locator('#pf-conferido').check();
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Cortina sob medida')).toContainText('✔ Conferido');
    await expect(linha(page, 'Cortina sob medida')).toContainText('por Teste em 17/12/2026');
    await expect(page.locator('#pf-conferido')).toBeChecked();
    const c = (await empresa(page)).produtos_fiscais.itens.find(i => i.id === 'cortina');
    expect(c.conferido.por).toBe('Teste');
    expect(c.ncm).toBe('63039200');

    // mudar o NCM tira o conferido
    await page.locator('#pf-ncm').fill('63039100');
    await expect(page.locator('#pf-conferido')).not.toBeChecked();
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Cortina sob medida')).toContainText('⏳ Falta conferir');

    // reabrir (inclusive recarregando a pagina) nao duplica
    await page.reload();
    await gerenciar(page);
    await expect(page.locator('#pf-lista tbody tr')).toHaveCount(3);
    await page.locator('#fis-voltar-produtos').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await expect(page.locator('#pf-lista tbody tr')).toHaveCount(3);

    const depois = await empresa(page);
    expect(depois.nfe).toEqual(antes.nfe);
    expect(depois.fiscal).toEqual(antes.fiscal);
    expect(depois.logo_base64).toBe(antes.logo_base64);
    expect(depois.feriados_municipais).toEqual(antes.feriados_municipais);
});

test('CSOSN 101 pede o credito, 201 mostra o aviso de ST; regime normal usa a tabela CST', async ({ page }) => {
    await abrir(page);
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-icms-cod option').first()).toHaveText('Escolha…');
    await expect(page.locator('#pf-icms-cod option[value="101"]')).toHaveCount(1);
    await expect(page.locator('#pf-icms-cod option[value="00"]')).toHaveCount(0);
    await expect(page.locator('#pf-cred-sn')).toHaveCount(0);
    await page.locator('#pf-icms-cod').selectOption('101');
    await expect(page.locator('#pf-cred-sn')).toBeVisible();
    await expect(page.locator('#pf-pendencias')).toContainText('crédito');
    await page.locator('#pf-icms-cod').selectOption('201');
    await expect(page.locator('#pf-aviso-st')).toHaveText('Os valores da substituição tributária são informados na emissão.');
    await page.locator('#pf-icms-cod').selectOption('102');
    await expect(page.locator('#pf-aviso-st')).toHaveCount(0);
    await expect(page.locator('#pf-cred-sn')).toHaveCount(0);
    // PIS 01 pede a aliquota; IPI so com a caixa
    await page.locator('#pf-pis-cst').selectOption('01');
    await expect(page.locator('#pf-pis-aliq')).toBeVisible();
    await expect(page.locator('#pf-ipi-cst')).toHaveCount(0);
    await page.locator('#pf-ipi-usa').check();
    await expect(page.locator('#pf-ipi-cst')).toBeVisible();
    await expect(page.locator('#pf-ipi-enq')).toBeVisible();
});

test('regime normal mostra a tabela CST; sem regime o produto fica pendente com o aviso', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA({ regime: 'normal' }) });
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('label[for="pf-icms-cod"]')).toHaveText('CST do ICMS');
    await expect(page.locator('#pf-icms-cod option[value="00"]')).toHaveCount(1);
    await expect(page.locator('#pf-icms-cod option[value="102"]')).toHaveCount(0);
    await page.locator('#pf-icms-cod').selectOption('20');
    await expect(page.locator('#pf-icms-aliq')).toBeVisible();
    await expect(page.locator('#pf-icms-red')).toBeVisible();
    await page.locator('#pf-icms-cod').selectOption('10');
    await expect(page.locator('#pf-aviso-st')).toBeVisible();
});

test('sem regime: aviso e pendente', async ({ page }) => {
    const e = EMPRESA(); delete e.regime; delete e.fiscal.op_simples;
    await abrir(page, { sc_empresa: e });
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-aviso-regime')).toHaveText('Escolha o regime tributário em Dados fiscais da empresa.');
    await expect(page.locator('#pf-pendencias')).toContainText('Escolha o regime tributário');
});

test('persiana usa a classificacao da cortina; muda a situacao junto; modelo que sumiu fica com o aviso', async ({ page }) => {
    await abrir(page);
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await preencherCortina(page);
    await page.locator('#pf-salvar').click();
    await linha(page, 'Persiana Rolô').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-sem-estoque')).toHaveCount(0);
    await page.locator('#pf-usa-produto').selectOption({ label: 'Cortina sob medida' });
    await expect(page.locator('#pf-ncm')).toHaveCount(0);
    await expect(page.locator('#pf-usa-aviso')).toContainText('Cortina sob medida');
    await expect(page.locator('#pf-conferido')).toHaveCount(0);
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Persiana Rolô')).toContainText('⏳ Falta conferir');
    await expect(linha(page, 'Persiana Rolô')).toContainText('usa a classificação de: Cortina sob medida');
    // conferir a cortina muda a da persiana
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await page.locator('#pf-conferido').check();
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Persiana Rolô')).toContainText('✔ Conferido');
    // so se oferece quem tem classificacao propria (um nivel): a Rolô ja usa a cortina, e ninguem oferece a si mesmo
    await linha(page, 'Persiana Double Vision').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-usa-produto option')).toHaveText(['Esta persiana tem classificação própria', 'Cortina sob medida']);

    // some o modelo do estoque: o produto continua, com o aviso
    await page.evaluate(() => localStorage.setItem('sc_pers', JSON.stringify([{ id: 3, nome: 'DV BEGE', modelo: 'DOUBLE VISION' }])));
    await page.reload();
    await gerenciar(page);
    await expect(page.locator('#pf-lista tbody tr')).toHaveCount(3);
    await expect(linha(page, 'Persiana Rolô')).toContainText('nenhuma persiana com este modelo');
    await expect(linha(page, 'Persiana Rolô')).toContainText('✔ Conferido');
    await expect(linha(page, 'Persiana Double Vision')).not.toContainText('nenhuma persiana');
});

test('produto avulso: novo, ligado a um material, aparece; nao liga o mesmo material duas vezes; excluir', async ({ page }) => {
    await abrir(page);
    await gerenciar(page);
    await expect(linha(page, 'Cortina sob medida').getByRole('button', { name: 'Excluir' })).toHaveCount(0);
    await expect(linha(page, 'Persiana Rolô').getByRole('button', { name: 'Excluir' })).toHaveCount(0);
    await page.locator('#pf-novo').click();
    await page.locator('#pf-salvar').click();
    await expect(page.locator('#pf-erro-nome')).toBeVisible();
    await page.locator('#pf-nome').fill('Trilho suíço');
    await page.locator('#pf-material').selectOption('11');
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Trilho suíço')).toContainText('Avulso');
    await expect(linha(page, 'Trilho suíço')).toContainText('⚠ Pendente');
    expect((await empresa(page)).produtos_fiscais.itens.find(i => i.id === 'av:1').material_id).toBe('11');
    // segundo avulso com o mesmo material
    await page.locator('#pf-novo').click();
    await page.locator('#pf-nome').fill('Outro trilho');
    await page.locator('#pf-material').selectOption('11');
    await expect(page.locator('#pf-pendencias')).toContainText('Este material já está ligado a outro produto fiscal.');
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Outro trilho')).toBeVisible();
    await linha(page, 'Outro trilho').getByRole('button', { name: 'Excluir' }).click();
    await page.locator('#sc-modal-ok').click();
    await expect(linha(page, 'Outro trilho')).toHaveCount(0);
    await linha(page, 'Trilho suíço').getByRole('button', { name: 'Excluir' }).click();
    await page.locator('#sc-modal-ok').click();
    await expect(linha(page, 'Trilho suíço')).toHaveCount(0);
    await expect(page.locator('#pf-lista tbody tr')).toHaveCount(3);
});

test('cartao do inicio avisa produtos sem conferencia quando a natureza esta preenchida', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#fis-estado-nfe')).toContainText('Dados da emissão completos');   // lista ainda nao criada
    await gerenciar(page);
    await page.locator('#fis-voltar-produtos').click();
    await page.locator('#fis-voltar-nfe').click();
    await expect(page.locator('#fis-estado-nfe')).toContainText('⚠ 3 produto(s) fiscal(is) sem conferência');
    // com a natureza vazia, o texto de sempre
    const e = EMPRESA(); e.nfe.natureza_operacao = '';
    await page.evaluate(x => localStorage.setItem('sc_empresa', JSON.stringify(x)), e);
    await page.reload();
    await expect(page.locator('#fis-estado-nfe')).toContainText('Falta a natureza da operação');
});

test('conferido some quando o regime muda de Simples para Normal (o CSOSN antigo nao vale)', async ({ page }) => {
    await abrir(page);
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await preencherCortina(page);
    await page.locator('#pf-salvar').click();
    await page.locator('#pf-conferido').check();
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Cortina sob medida')).toContainText('✔ Conferido');
    await page.evaluate(() => { const e = JSON.parse(localStorage.getItem('sc_empresa')); e.regime = 'normal'; localStorage.setItem('sc_empresa', JSON.stringify(e)); });
    await page.reload();
    await gerenciar(page);
    await expect(linha(page, 'Cortina sob medida')).toContainText('⚠ Pendente');
});
