// Configurar NF-e > Gerenciar produtos fiscais. Relogio fixo: 17/12/2026. Sem rede real.
// Os codigos fiscais abaixo sao so dados de teste (NCM 63039200 etc.), nao recomendacao fiscal.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar, escolherFiscal } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));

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
    await escolherFiscal(page, 'pf-ncm', '63039200');
    await escolherFiscal(page, 'pf-origem', '0');
    await escolherFiscal(page, 'pf-cfop-int', '5102');
    await escolherFiscal(page, 'pf-cfop-ext', '6102');
    await escolherFiscal(page, 'pf-icms-cod', '102');
    await escolherFiscal(page, 'pf-pis-cst', '07');
    await escolherFiscal(page, 'pf-cofins-cst', '07');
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
    await escolherFiscal(page, 'pf-ncm', '63039100');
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

test('CSOSN 101 pede o credito, 201 mostra os campos de ST; regime normal usa a tabela CST', async ({ page }) => {
    await abrir(page);
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('label[for="pf-icms-cod-busca"]')).toHaveText('CSOSN do ICMS');
    await expect(page.locator('#pf-icms-cod')).toHaveValue('');
    await page.locator('#pf-icms-cod-busca').click();
    await expect(page.locator('#pf-icms-cod-lista .sf-op .sf-cod').first()).toHaveText('101');   // so a tabela CSOSN (Simples)
    await expect(page.locator('#pf-icms-cod-lista .sf-op .sf-cod', { hasText: /^00$/ })).toHaveCount(0);
    await expect(page.locator('#pf-icms-p_cred_sn')).toHaveCount(0);
    await escolherFiscal(page, 'pf-icms-cod', '101');
    await expect(page.locator('#pf-icms-p_cred_sn')).toBeVisible();
    await expect(page.locator('#pf-pendencias')).toContainText('crédito');
    await escolherFiscal(page, 'pf-icms-cod', '201');
    await expect(page.locator('#pf-aviso-st')).toHaveCount(0);   // a dica antiga (ST informado na emissao) saiu
    await expect(page.locator('#pf-icms-mod_bc_st')).toBeVisible();
    await expect(page.locator('#pf-icms-p_icms_st')).toBeVisible();
    await escolherFiscal(page, 'pf-icms-cod', '102');
    await expect(page.locator('#pf-icms-mod_bc_st')).toHaveCount(0);
    await expect(page.locator('#pf-icms-p_cred_sn')).toHaveCount(0);
    // PIS 01 pede a aliquota; IPI so com a caixa
    await escolherFiscal(page, 'pf-pis-cst', '01');
    await expect(page.locator('#pf-pis-aliq')).toBeVisible();
    await expect(page.locator('#pf-ipi-cst')).toHaveCount(0);
    await page.locator('#pf-ipi-usa').check();
    await expect(page.locator('#pf-ipi-cst-busca')).toBeVisible();
    await expect(page.locator('#pf-ipi-enq')).toBeVisible();
});

test('PIS e COFINS 49 (Outr) pela tela: o tipo e escolhido, o item confere e grava o tipo', async ({ page }) => {
    await abrir(page);
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await preencherCortina(page);
    await escolherFiscal(page, 'pf-pis-cst', '49');
    await escolherFiscal(page, 'pf-cofins-cst', '49');
    await expect(page.locator('#pf-pendencias')).toContainText('escolha alíquota ou valor por unidade (tipo)');
    await expect(page.locator('#pf-conferido')).toHaveCount(0);
    await page.locator('#pf-pis-tipo').selectOption('aliq');
    await page.locator('#pf-pis-aliq').fill('1.65');
    await page.locator('#pf-cofins-tipo').selectOption('qtde');
    await page.locator('#pf-cofins-v_aliq_prod').fill('0.3');
    await expect(page.locator('#pf-pendencias')).toHaveCount(0);
    await page.locator('#pf-conferido').check();
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Cortina sob medida')).toContainText('✔ Conferido');
    const c = (await empresa(page)).produtos_fiscais.itens.find(i => i.id === 'cortina');
    expect(c.pis).toMatchObject({ cst: '49', tipo: 'aliq', aliq: '1.65', v_aliq_prod: '' });
    expect(c.cofins).toMatchObject({ cst: '49', tipo: 'qtde', aliq: '', v_aliq_prod: '0.3' });
});

test('regime normal mostra a tabela CST; sem regime o produto fica pendente com o aviso', async ({ page }) => {
    await abrir(page, { sc_empresa: EMPRESA({ regime: 'normal' }) });
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('label[for="pf-icms-cod-busca"]')).toHaveText('CST do ICMS');
    await page.locator('#pf-icms-cod-busca').click();
    await expect(page.locator('#pf-icms-cod-lista .sf-op .sf-cod', { hasText: /^00$/ })).toHaveCount(1);
    await expect(page.locator('#pf-icms-cod-lista .sf-op .sf-cod', { hasText: /^102$/ })).toHaveCount(0);
    await escolherFiscal(page, 'pf-icms-cod', '20');
    await expect(page.locator('#pf-icms-p_icms')).toBeVisible();
    await expect(page.locator('#pf-icms-p_red_bc')).toBeVisible();
    await escolherFiscal(page, 'pf-icms-cod', '10');
    await expect(page.locator('#pf-icms-mod_bc_st')).toBeVisible();
    await expect(page.locator('#pf-aviso-st')).toHaveCount(0);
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

// ---------- seletores com as tabelas oficiais ----------
// NCM falso e pequeno (com um codigo que deixou de valer em 30/06/2026), no lugar do arquivo de 4 MB
const NCM_FALSO = `(function (r, d) { r.TabelasFiscais = r.TabelasFiscais || {}; r.TabelasFiscais['ncm'] = d; })(self, {"meta":{"nome":"ncm","titulo":"NCM","vigente_em":"2026-12-01","gerado_em":"2026-12-01","total":3},"itens":[
{"codigo":"63039200","descricao":"Cortinas de fibras sinteticas"},{"codigo":"63039100","descricao":"Cortinas de algodao <b>&"},{"codigo":"99999999","descricao":"Codigo antigo","fim":"2026-06-30"}]});`;
const ncmFalso = page => page.route('**/js/tabelas-fiscais/ncm.js*', r => r.fulfill({ contentType: 'application/javascript', body: NCM_FALSO }));
const cortinaConferida = (extra, regime) => {
    const it = PF.normalizarItem(Object.assign({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '07', cofins_cst: '07', cativ_sn: '01' }, extra));
    return { itens: [PF.conferir(it, 'Contador', new Date(2026, 11, 1))] };   // sem estado/regime: so grava a conferencia (a validacao e da tela)
};

test('escolher NCM (por descricao), CFOP e CST pelo seletor: so o codigo e gravado; texto da tabela e escapado', async ({ page }) => {
    await ncmFalso(page);
    await abrir(page);
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await page.locator('#pf-ncm-busca').fill('algodao');
    await expect(page.locator('#pf-ncm-lista .sf-op')).toHaveCount(1);
    await expect(page.locator('#pf-ncm-lista .sf-op')).toContainText('Cortinas de algodao <b>&');   // escapado: aparece como texto
    await page.locator('#pf-ncm-lista .sf-op').click();
    await expect(page.locator('#pf-ncm')).toHaveValue('63039100');
    await expect(page.locator('#pf-ncm-atual')).toContainText('63039100 — Cortinas de algodao');
    // CFOP dentro do estado so oferece 5xxx; fora do estado, 6xxx (o validador exige saida)
    await page.locator('#pf-cfop-int-busca').fill('6');
    await expect(page.locator('#pf-cfop-int-lista .sf-msg')).toHaveText('Nenhum resultado');   // 6xxx nao e dentro do estado
    await page.locator('#pf-cfop-int-busca').fill('1');
    await expect(page.locator('#pf-cfop-int-lista .sf-msg')).toHaveText('Nenhum resultado');   // 1xxx e entrada
    await page.locator('#pf-cfop-int-busca').fill('5');
    await expect(page.locator('#pf-cfop-int-lista .sf-op .sf-cod').first()).toHaveText(/^5/);
    await page.locator('#pf-cfop-ext-busca').fill('5');
    await expect(page.locator('#pf-cfop-ext-lista .sf-msg')).toHaveText('Nenhum resultado');   // 5xxx nao e fora do estado
    await page.locator('#pf-cfop-ext-busca').fill('2');
    await expect(page.locator('#pf-cfop-ext-lista .sf-msg')).toHaveText('Nenhum resultado');   // 2xxx e entrada
    await page.locator('#pf-cfop-ext-busca').fill('6');
    await expect(page.locator('#pf-cfop-ext-lista .sf-op .sf-cod').first()).toHaveText(/^6/);
    await escolherFiscal(page, 'pf-cfop-int', '5102');
    await escolherFiscal(page, 'pf-cfop-ext', '6102');
    await expect(page.locator('#pf-pendencias')).not.toContainText('CFOP');
    await escolherFiscal(page, 'pf-origem', '0');
    await escolherFiscal(page, 'pf-icms-cod', '102');
    await escolherFiscal(page, 'pf-pis-cst', '07');
    await escolherFiscal(page, 'pf-cofins-cst', '07');
    await page.locator('#pf-unidade').fill('UN');
    await page.locator('#pf-cativ-sn').selectOption('01');
    await expect(page.locator('#pf-pendencias')).toHaveCount(0);
    await page.locator('#pf-conferido').check();
    await page.locator('#pf-salvar').click();
    await expect(linha(page, 'Cortina sob medida')).toContainText('✔ Conferido');
    const c = (await empresa(page)).produtos_fiscais.itens.find(i => i.id === 'cortina');
    expect([c.ncm, c.cfop_interno, c.cfop_externo, c.origem, c.icms.cod]).toEqual(['63039100', '5102', '6102', '0', '102']);
});

test('cClassTrib: lista so os do CST do IBS/CBS liberados na NF-e; trocar o CST remonta a lista sem trocar o codigo', async ({ page }) => {
    await ncmFalso(page);
    await abrir(page, { sc_empresa: EMPRESA({ regime: 'normal' }) });
    await gerenciar(page);
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await page.locator('#pf-cclasstrib-busca').click();
    await expect(page.locator('#pf-cclasstrib-lista .sf-msg')).toHaveText('Nenhum resultado');   // sem CST escolhido nao ha o que oferecer
    await escolherFiscal(page, 'pf-ibs-cst', '000');
    await page.locator('#pf-cclasstrib-busca').click();
    await expect(page.locator('#pf-cclasstrib-lista .sf-op .sf-cod').first()).toHaveText('000001');
    const todos = await page.locator('#pf-cclasstrib-lista .sf-op .sf-cod').allTextContents();
    expect(todos.every(x => x.startsWith('000'))).toBe(true);
    await escolherFiscal(page, 'pf-cclasstrib', '000001');
    await expect(page.locator('#pf-pendencias')).not.toContainText('cClassTrib 000001');
    await escolherFiscal(page, 'pf-ibs-cst', '410');
    await expect(page.locator('#pf-cclasstrib')).toHaveValue('000001');   // o codigo escolhido nao e trocado sozinho
    await expect(page.locator('#pf-pendencias')).toContainText('cClassTrib 000001 não pertence ao CST 410.');
    await page.locator('#pf-cclasstrib-busca').click();
    const outros = await page.locator('#pf-cclasstrib-lista .sf-op .sf-cod').allTextContents();
    expect(outros.length).toBeGreaterThan(0);
    expect(outros.every(x => x.startsWith('410'))).toBe(true);
    // cClassTrib que a NF-e nao aceita (ind_nfe = 0) nao e oferecido, mas se estiver gravado a pendencia explica
    await escolherFiscal(page, 'pf-ibs-cst', '200');
    await page.locator('#pf-cclasstrib-busca').fill('200001');
    await expect(page.locator('#pf-cclasstrib-lista .sf-msg')).toHaveText('Nenhum resultado');
});

test('conferido com NCM que deixou de valer: aparece pendente com a mensagem e o codigo nao muda', async ({ page }) => {
    await ncmFalso(page);
    await abrir(page, { sc_empresa: EMPRESA({ produtos_fiscais: cortinaConferida({ ncm: '99999999' }) }) });
    await gerenciar(page);
    await expect(linha(page, 'Cortina sob medida')).toContainText('⚠ Pendente');
    await expect(linha(page, 'Cortina sob medida')).toContainText('99999999');
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-pendencias')).toContainText('NCM 99999999 deixou de valer em 30/06/2026.');
    await expect(page.locator('#pf-ncm')).toHaveValue('99999999');
    await expect(page.locator('#pf-conferido')).toHaveCount(0);
    expect((await empresa(page)).produtos_fiscais.itens[0].ncm).toBe('99999999');
});

test('NCM com pontos gravado antes continua conferido (assinatura pelo codigo normalizado)', async ({ page }) => {
    await ncmFalso(page);
    const est = cortinaConferida({ ncm: '63039200' });
    est.itens[0].ncm = '6303.92.00';
    await abrir(page, { sc_empresa: EMPRESA({ produtos_fiscais: est }) });
    await gerenciar(page);
    await expect(linha(page, 'Cortina sob medida')).toContainText('✔ Conferido');
    await expect(linha(page, 'Cortina sob medida')).toContainText('63039200');
});

test('tabela que nao carrega: uma unica mensagem, nada de codigo inexistente', async ({ page }) => {
    await page.route('**/js/tabelas-fiscais/ncm.js*', r => r.abort());
    await abrir(page, { sc_empresa: EMPRESA({ produtos_fiscais: cortinaConferida({}) }) });
    await gerenciar(page);
    await expect(page.locator('#pf-aviso-tabelas')).toHaveText('Não foi possível carregar a tabela NCM. Recarregue a página.');
    await expect(linha(page, 'Cortina sob medida')).toContainText('⚠ Pendente');
    await linha(page, 'Cortina sob medida').getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-pendencias li')).toHaveText(['Não foi possível carregar a tabela NCM. Recarregue a página.']);
    await expect(page.locator('#pf-pendencias')).not.toContainText('não existe');
});

test('enquanto as tabelas carregam aparece o aviso de carregando', async ({ page }) => {
    await page.route('**/js/tabelas-fiscais/ncm.js*', async r => { await new Promise(ok => setTimeout(ok, 800)); await r.fulfill({ contentType: 'application/javascript', body: NCM_FALSO }); });
    await abrir(page);
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await expect(page.locator('#pf-carregando')).toHaveText('Carregando tabelas fiscais…');
    await expect(page.locator('#pf-lista tbody tr')).toHaveCount(3);
    await expect(page.locator('#pf-carregando')).toHaveCount(0);
});
