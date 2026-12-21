// Configurar NF-e > Produtos fiscais: formulario montado pelo mapa de grupos (ICMS interno, interestadual, por UF, IPI, PIS/COFINS).
// Relogio fixo: 17/12/2026. Sem rede real. Os codigos abaixo sao so dados de teste, nao recomendacao fiscal.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar, escolherFiscal } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));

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
const NCM_FALSO = `(function (r, d) { r.TabelasFiscais = r.TabelasFiscais || {}; r.TabelasFiscais['ncm'] = d; })(self, {"meta":{"nome":"ncm","titulo":"NCM","vigente_em":"2026-12-01","gerado_em":"2026-12-01","total":2},"itens":[
{"codigo":"63039200","descricao":"Cortinas de fibras sinteticas"},{"codigo":"63039100","descricao":"Cortinas de algodao"}]});`;

async function abrir(page, extras, largura) {
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.route('https://viacep.com.br/**', r => r.abort());
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.route('**/js/tabelas-fiscais/ncm.js*', r => r.fulfill({ contentType: 'application/javascript', body: NCM_FALSO }));
    if (largura) await page.setViewportSize({ width: largura, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_empresa: EMPRESA(), sc_pers: PERS(), ...(extras || {}) });
    await page.goto(BASE + '/empresa.html#fiscal');
    await expect(page.locator('#tab-emp-fiscal')).toBeVisible();
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await expect(page.locator('#fis-nfe-produtos')).toBeVisible();
    await expect(page.locator('#pf-lista tbody tr').first()).toBeVisible();
}
const empresa = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa') || '{}'));
const cortinaSalva = async page => (await empresa(page)).produtos_fiscais.itens.find(i => i.id === 'cortina');
const editarCortina = page => page.locator('#pf-lista tbody tr', { has: page.locator('strong', { hasText: /^Cortina sob medida$/ }) }).getByRole('button', { name: 'Editar' }).click();
async function identificacao(page) {
    await page.locator('#pf-unidade').fill('UN');
    await escolherFiscal(page, 'pf-ncm', '63039200');
    await escolherFiscal(page, 'pf-origem', '0');
    await escolherFiscal(page, 'pf-cfop-int', '5102');
    await escolherFiscal(page, 'pf-cfop-ext', '6102');
}
async function pisCofins07(page) {
    await escolherFiscal(page, 'pf-pis-cst', '07');
    await escolherFiscal(page, 'pf-cofins-cst', '07');
}
const semRolagem = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('CST 10 mostra os campos do grupo e nao os do Simples; voltar para 00 grava o bloco sem os valores de ST', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await escolherFiscal(page, 'pf-icms-cod', '10');
    await expect(page.locator('#pf-icms-mod_bc')).toBeVisible();
    await expect(page.locator('#pf-icms-p_icms')).toBeVisible();
    await expect(page.locator('#pf-icms-mod_bc_st')).toBeVisible();
    await expect(page.locator('#pf-icms-p_icms_st')).toBeVisible();
    await expect(page.locator('#pf-icms-p_cred_sn')).toHaveCount(0);
    await expect(page.locator('label[for="pf-icms-mod_bc_st"]')).toHaveText('Modalidade da base de cálculo do ST (modBCST)');
    await expect(page.locator('#pf-aviso-st')).toHaveCount(0);   // a dica antiga saiu
    await page.locator('#pf-icms-mod_bc').selectOption('3');
    await page.locator('#pf-icms-p_icms').fill('18');
    await page.locator('#pf-icms-mod_bc_st').selectOption('4');
    await page.locator('#pf-icms-p_mva_st').fill('40');
    await page.locator('#pf-icms-p_icms_st').fill('12');
    await expect(page.locator('#pf-icms-p_icms_st')).toHaveValue('12');
    // CST 00: some o ST e o que foi digitado nele
    await escolherFiscal(page, 'pf-icms-cod', '00');
    await expect(page.locator('#pf-icms-mod_bc_st')).toHaveCount(0);
    await expect(page.locator('#pf-icms-p_icms_st')).toHaveCount(0);
    await expect(page.locator('#pf-icms-p_icms')).toHaveValue('18');   // o que o 00 tambem usa fica
    await page.locator('#pf-salvar').click();
    await expect(page.locator('#pf-titulo')).toHaveText('Cortina sob medida');
    const c = await cortinaSalva(page);
    expect(c.icms.cod).toBe('00');
    expect(c.icms.p_icms).toBe('18');
    expect(c.icms.mod_bc_st).toBe('');
    expect(c.icms.p_mva_st).toBe('');
    expect(c.icms.p_icms_st).toBe('');
});

test('modBCST 4 mostra a margem (pMVAST); 5 mostra o valor de pauta; o outro some e e limpo', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await escolherFiscal(page, 'pf-icms-cod', '10');
    await expect(page.locator('#pf-icms-p_mva_st')).toHaveCount(0);
    await expect(page.locator('#pf-icms-v_pauta_st')).toHaveCount(0);
    await page.locator('#pf-icms-mod_bc_st').selectOption('4');
    await expect(page.locator('#pf-icms-p_mva_st')).toBeVisible();
    await expect(page.locator('#pf-icms-v_pauta_st')).toHaveCount(0);
    await expect(page.locator('label[for="pf-icms-p_mva_st"]')).toHaveText('Margem de valor agregado do ST (pMVAST)');
    await page.locator('#pf-icms-p_mva_st').fill('40');
    await page.locator('#pf-icms-mod_bc_st').selectOption('5');
    await expect(page.locator('#pf-icms-p_mva_st')).toHaveCount(0);
    await expect(page.locator('#pf-icms-v_pauta_st')).toBeVisible();
    await expect(page.locator('label[for="pf-icms-v_pauta_st"]')).toContainText('vBCST');   // diz a tag que o valor alimenta, sem se passar por ela
    await page.locator('#pf-salvar').click();
    const c = await cortinaSalva(page);
    expect(c.icms.mod_bc_st).toBe('5');
    expect(c.icms.p_mva_st).toBe('');
});

test('modBC 0 pede a margem do ICMS proprio; 1 pede a pauta; 3 nenhum dos dois', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await escolherFiscal(page, 'pf-icms-cod', '00');
    await page.locator('#pf-icms-mod_bc').selectOption('0');
    await expect(page.locator('#pf-icms-p_mva')).toBeVisible();
    await page.locator('#pf-icms-mod_bc').selectOption('1');
    await expect(page.locator('#pf-icms-v_pauta')).toBeVisible();
    await expect(page.locator('#pf-icms-p_mva')).toHaveCount(0);
    await page.locator('#pf-icms-mod_bc').selectOption('3');
    await expect(page.locator('#pf-icms-v_pauta')).toHaveCount(0);
    await expect(page.locator('#pf-icms-p_mva')).toHaveCount(0);
});

test('regras por UF: adicionar SP cria o bloco com DIFAL; remover apaga; DIFAL nao aparece no bloco interno', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await expect(page.locator('#pf-det-uf')).not.toHaveAttribute('open', '');   // opcional: comeca fechada
    await page.locator('#pf-det-uf > summary').click();
    await page.locator('#pf-uf-nova').selectOption('SP');
    await page.locator('[data-pf-acao="add-uf"]').click();
    await expect(page.locator('#pf-uf-SP-cod-busca')).toBeVisible();
    await expect(page.locator('#pf-uf-nova option[value="SP"]')).toHaveCount(0);   // nao oferece de novo
    await escolherFiscal(page, 'pf-uf-SP-cod', '00');
    await expect(page.locator('#pf-uf-SP-mod_bc')).toBeVisible();
    await expect(page.locator('#pf-uf-SP-p_icms_uf_dest')).toBeVisible();
    await expect(page.locator('#pf-uf-SP-p_fcp_uf_dest')).toBeVisible();
    await expect(page.locator('#pf-uf-SP-p_icms_inter option')).toHaveText(['Não informar', '4,00%', '7,00%', '12,00%']);
    await expect(page.locator('#pf-uf-SP-difal_base')).toBeVisible();
    await expect(page.locator('#pf-icms-p_icms_uf_dest')).toHaveCount(0);   // so nos blocos interestadual e por UF
    await page.locator('#pf-uf-SP-mod_bc').selectOption('3');
    await page.locator('#pf-uf-SP-p_icms').fill('18');
    await page.locator('#pf-uf-SP-p_icms_uf_dest').fill('18');
    await page.locator('#pf-uf-SP-p_icms_inter').selectOption('12.00');
    await page.locator('#pf-uf-SP-difal_base').selectOption('unica');
    await page.locator('#pf-uf-SP-ipi_na_base').check();
    await page.locator('#pf-salvar').click();
    let c = await cortinaSalva(page);
    expect(Object.keys(c.icms_uf)).toEqual(['SP']);
    expect(c.icms_uf.SP).toMatchObject({ cod: '00', mod_bc: '3', p_icms: '18', p_icms_uf_dest: '18', p_icms_inter: '12.00', difal_base: 'unica', ipi_na_base: true });
    // reabre sozinho (tem UF) e remove
    await expect(page.locator('#pf-uf-SP-cod')).toHaveValue('00');
    await page.locator('[data-pf-uf-remover="SP"]').click();
    await expect(page.locator('#pf-uf-SP-cod-busca')).toHaveCount(0);
    await expect(page.locator('#pf-uf-nova option[value="SP"]')).toHaveCount(1);
    await page.locator('#pf-salvar').click();
    c = await cortinaSalva(page);
    expect(c.icms_uf).toEqual({});
});

test('ICMS interestadual: vazio diz que usa o interno; escolher o CST abre os campos e grava', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await expect(page.locator('#pf-det-inter')).not.toHaveAttribute('open', '');
    await page.locator('#pf-det-inter > summary').click();
    await expect(page.locator('#pf-inter-vazio')).toContainText('Vazio: operações interestaduais usam o ICMS da operação interna.');
    // o DIFAL nao e configuravel no bloco interno: a tela diz onde configurar (em linguagem simples)
    await expect(page.locator('#pf-dica-difal')).toContainText('ICMS interestadual');
    await expect(page.locator('#pf-dica-difal')).toContainText('Regras por UF de destino');
    await expect(page.locator('#pf-inter-vazio')).toContainText('DIFAL');
    await escolherFiscal(page, 'pf-inter-cod', '00');
    // depois de escolher o CST o foco volta ao campo, sem abrir a lista (que taparia o Salvar)
    await expect(page.locator('#pf-inter-cod-busca')).toBeFocused();
    await expect(page.locator('#pf-inter-cod-lista')).not.toHaveClass(/aberta/);
    await expect(page.locator('#pf-salvar')).toBeVisible();
    await expect(page.locator('#pf-inter-vazio')).toHaveCount(0);
    await expect(page.locator('#pf-inter-mod_bc')).toBeVisible();
    await expect(page.locator('#pf-inter-p_icms_uf_dest')).toBeVisible();
    await page.locator('#pf-inter-mod_bc').selectOption('3');
    await page.locator('#pf-inter-p_icms').fill('12');
    await page.locator('#pf-salvar').click();
    const c = await cortinaSalva(page);
    expect(c.icms_inter).toMatchObject({ cod: '00', mod_bc: '3', p_icms: '12' });
    // limpar o CST do bloco interestadual apaga o bloco inteiro
    await page.locator('#pf-inter-cod-box .sf-limpar').click();
    await expect(page.locator('#pf-inter-vazio')).toBeVisible();
    await page.locator('#pf-salvar').click();
    expect((await cortinaSalva(page)).icms_inter.mod_bc).toBe('');
});

test('desoneracao parcial mostra a pendencia de conjunto na hora', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await escolherFiscal(page, 'pf-icms-cod', '20');
    await expect(page.locator('#pf-icms-mot_des')).toBeVisible();
    await page.locator('#pf-icms-mot_des').selectOption({ index: 1 });
    await expect(page.locator('#pf-pendencias')).toContainText('exige');
    await expect(page.locator('#pf-pendencias')).toContainText('preencha os dois ou deixe os dois em branco');
    await page.locator('#pf-icms-mot_des').selectOption('');
    await expect(page.locator('#pf-pendencias')).not.toContainText('preencha os dois ou deixe os dois em branco');
});

test('item antigo (formato plano) abre com os valores migrados', async ({ page }) => {
    const antigo = { itens: [{ id: 'cortina', tipo: 'cortina', chave: '', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '20', icms_aliq: '18', icms_red_bc: '10', pis_cst: '01', pis_aliq: '1.65', cofins_cst: '03', cofins_aliq: '0.5',
        ibscbs_cst: '000', cclasstrib: '000001' }] };   // Regime Normal exige o IBS/CBS (2b)
    await abrir(page, { sc_empresa: EMPRESA({ produtos_fiscais: antigo }) });
    await editarCortina(page);
    await expect(page.locator('#pf-icms-cod')).toHaveValue('20');
    await expect(page.locator('#pf-icms-p_icms')).toHaveValue('18');
    await expect(page.locator('#pf-icms-p_red_bc')).toHaveValue('10');
    await expect(page.locator('#pf-icms-mod_bc')).toHaveValue('');   // CST 20 antigo sem modBC: o contador escolhe
    await expect(page.locator('#pf-pendencias')).toContainText('modalidade da base de cálculo (modBC)');
    await expect(page.locator('#pf-pis-aliq')).toHaveValue('1.65');
    await expect(page.locator('#pf-cofins-v_aliq_prod')).toHaveValue('0.5');
    await page.locator('#pf-icms-mod_bc').selectOption('3');
    await expect(page.locator('#pf-pendencias')).toHaveCount(0);
});

test('IPI antigo (tipo vazio com aliquota) aparece como aliquota e salvar sem mexer nao tira a conferencia', async ({ page }) => {
    const it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '00', icms_aliq: '18', pis_cst: '07', cofins_cst: '07', ibscbs_cst: '000', cclasstrib: '000001' });
    it.icms.mod_bc = '3';
    it.ipi = { usa: true, cst: '50', enq: '999', aliq: '5' };   // sem `tipo`: formato de antes
    const est = { itens: [PF.conferir(it, 'Contador', new Date(2026, 11, 1))] };
    await abrir(page, { sc_empresa: EMPRESA({ produtos_fiscais: est }) });
    const linha = page.locator('#pf-lista tbody tr', { has: page.locator('strong', { hasText: /^Cortina sob medida$/ }) });
    await expect(linha).toContainText('✔ Conferido');
    await editarCortina(page);
    await expect(page.locator('#pf-ipi-tipo')).toHaveValue('aliq');
    await expect(page.locator('#pf-ipi-aliq')).toHaveValue('5');
    await expect(page.locator('#pf-conferido')).toBeChecked();
    await page.locator('#pf-salvar').click();
    await expect(linha).toContainText('✔ Conferido');
    const c = await cortinaSalva(page);
    expect(c.ipi.tipo).toBe('');   // o tipo so e gravado quando o usuario o escolhe
    expect(c.conferido).not.toBeNull();
    // escolher o tipo de verdade grava
    await editarCortina(page);
    await page.locator('#pf-ipi-tipo').selectOption('unid');
    await expect(page.locator('#pf-ipi-v_unid')).toBeVisible();
    await expect(page.locator('#pf-ipi-aliq')).toHaveCount(0);
    await page.locator('#pf-ipi-v_unid').fill('1.5');
    await page.locator('#pf-salvar').click();
    const d = await cortinaSalva(page);
    expect([d.ipi.tipo, d.ipi.v_unid, d.ipi.aliq]).toEqual(['unid', '1.5', '']);
});

test('PIS e COFINS CST 49 pedem o tipo (aliquota ou valor por unidade); ST e excluir ICMS da base', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await escolherFiscal(page, 'pf-pis-cst', '49');
    await expect(page.locator('#pf-pis-tipo')).toBeVisible();
    await expect(page.locator('#pf-pendencias')).toContainText('PIS: escolha alíquota ou valor por unidade (tipo).');
    await expect(page.locator('#pf-pis-aliq')).toHaveCount(0);
    await page.locator('#pf-pis-tipo').selectOption('aliq');
    await expect(page.locator('#pf-pis-aliq')).toBeVisible();
    await expect(page.locator('#pf-pis-excluir_icms')).toBeVisible();
    await page.locator('#pf-pis-aliq').fill('1.65');
    await page.locator('#pf-pis-excluir_icms').check();
    await page.locator('#pf-pis-tipo').selectOption('qtde');
    await expect(page.locator('#pf-pis-aliq')).toHaveCount(0);
    await expect(page.locator('#pf-pis-excluir_icms')).toHaveCount(0);
    await expect(page.locator('#pf-pis-v_aliq_prod')).toBeVisible();
    await page.locator('#pf-pis-v_aliq_prod').fill('0.25');
    await escolherFiscal(page, 'pf-cofins-cst', '49');
    await page.locator('#pf-cofins-tipo').selectOption('aliq');
    await page.locator('#pf-cofins-aliq').fill('7.6');
    // ST do PIS
    await page.locator('#pf-pis-st-usa').check();
    await expect(page.locator('#pf-pis-st-tipo')).toBeVisible();
    await page.locator('#pf-pis-st-tipo').selectOption('aliq');
    await page.locator('#pf-pis-st-aliq').fill('2');
    await page.locator('#pf-pis-st-ind_soma').selectOption('1');
    await page.locator('#pf-salvar').click();
    const c = await cortinaSalva(page);
    expect(c.pis).toMatchObject({ cst: '49', tipo: 'qtde', aliq: '', v_aliq_prod: '0.25', excluir_icms: false });
    expect(c.pis.st).toMatchObject({ usa: true, tipo: 'aliq', aliq: '2', v_aliq_prod: '', ind_soma: '1' });
    expect(c.cofins).toMatchObject({ cst: '49', tipo: 'aliq', aliq: '7.6' });
    // desmarcar o ST zera o bloco dele
    await page.locator('#pf-pis-st-usa').uncheck();
    await expect(page.locator('#pf-pis-st-tipo')).toHaveCount(0);
    await page.locator('#pf-salvar').click();
    expect((await cortinaSalva(page)).pis.st).toMatchObject({ usa: false, tipo: '', aliq: '', ind_soma: '' });
});

test('campos do bloco para todos os blocos: cBenef, IPI na base e creditos presumidos (ate 4)', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await escolherFiscal(page, 'pf-icms-cod', '00');
    await expect(page.locator('#pf-icms-cbenef')).toBeVisible();
    await expect(page.locator('#pf-icms-ipi_na_base')).toBeVisible();
    await page.locator('#pf-icms-cbenef').fill('SEM CBENEF');
    await page.locator('#pf-icms-ipi_na_base').check();
    for (let k = 0; k < 4; k++) await page.locator('[data-pf-acao="add-gcred"][data-pf-bloco="icms"]').click();
    await expect(page.locator('[data-pf-acao="add-gcred"][data-pf-bloco="icms"]')).toHaveCount(0);   // no maximo 4
    await page.locator('#pf-icms-gcred-0-codigo').fill('AB123456');
    await page.locator('#pf-icms-gcred-0-p').fill('3');
    await page.locator('#pf-icms-gcred-1-codigo').fill('CD654321');
    await page.locator('#pf-icms-gcred-1-p').fill('2');
    await page.locator('#pf-salvar').click();
    const c = await cortinaSalva(page);
    expect(c.icms.cbenef).toBe('SEM CBENEF');
    expect(c.icms.ipi_na_base).toBe(true);
    expect(c.icms.gcred).toEqual([{ codigo: 'AB123456', p: '3' }, { codigo: 'CD654321', p: '2' }]);   // linhas em branco nao ficam
});

test('unidade tributavel diferente pede o fator de conversao e oferece o GTIN tributavel', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await expect(page.locator('#pf-fator-trib')).toHaveCount(0);
    await page.locator('#pf-unidade').fill('UN');
    await page.locator('#pf-unidade-trib').fill('M2');
    await page.locator('#pf-unidade-trib').blur();
    await expect(page.locator('#pf-fator-trib')).toBeVisible();
    await expect(page.locator('#pf-gtin-trib')).toBeVisible();
    await expect(page.locator('#pf-pendencias')).toContainText('Informe o fator de conversão da unidade tributável');
    await page.locator('#pf-fator-trib').fill('2.5');
    await expect(page.locator('#pf-pendencias')).not.toContainText('fator de conversão');
    await page.locator('#pf-unidade-trib').fill('UN');
    await page.locator('#pf-unidade-trib').blur();
    await expect(page.locator('#pf-fator-trib')).toHaveCount(0);
    await page.locator('#pf-salvar').click();
    const c = await cortinaSalva(page);
    expect([c.fator_trib, c.gtin_trib]).toEqual(['', '']);
});

test('caixa de conferencia so com zero pendencias; item completo confere', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await expect(page.locator('#pf-conferido')).toHaveCount(0);
    await identificacao(page);
    await escolherFiscal(page, 'pf-icms-cod', '00');
    await expect(page.locator('#pf-pendencias')).toContainText('modalidade da base de cálculo');
    await expect(page.locator('#pf-conferido')).toHaveCount(0);
    await page.locator('#pf-icms-mod_bc').selectOption('3');
    await page.locator('#pf-icms-p_icms').fill('18');
    await pisCofins07(page);
    await expect(page.locator('#pf-pendencias')).toContainText('IBS/CBS: informe o CST e o cClassTrib');   // Regime Normal exige (2b)
    await escolherFiscal(page, 'pf-ibs-cst', '000');
    await escolherFiscal(page, 'pf-cclasstrib', '000001');
    await expect(page.locator('#pf-pendencias')).toHaveCount(0);
    await expect(page.locator('#pf-conferido')).toBeVisible();
    await page.locator('#pf-conferido').check();
    await page.locator('#pf-salvar').click();
    await expect(page.locator('#pf-conferido')).toBeChecked();
    await expect(page.locator('#pf-lista')).toContainText('✔ Conferido');
});

for (const [tema, largura] of [['light', 390], ['dark', 390], ['dark', 1280]]) {
    test(`tema ${tema}, largura ${largura}: formulario com todas as secoes abertas sem rolagem horizontal`, async ({ page }) => {
        await abrir(page, undefined, largura);
        await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), tema);
        await editarCortina(page);
        await escolherFiscal(page, 'pf-icms-cod', '90');
        await page.locator('#pf-icms-mod_bc_st').selectOption('4');
        await page.locator('#pf-det-inter > summary').click();
        await escolherFiscal(page, 'pf-inter-cod', '10');
        await page.locator('#pf-det-uf > summary').click();
        await page.locator('#pf-uf-nova').selectOption('SP');
        await page.locator('[data-pf-acao="add-uf"]').click();
        await escolherFiscal(page, 'pf-uf-SP-cod', '10');
        await page.locator('#pf-ipi-usa').check();
        await escolherFiscal(page, 'pf-ipi-cst', '50');
        await escolherFiscal(page, 'pf-pis-cst', '49');
        await page.locator('#pf-pis-st-usa').check();
        await expect(page.locator('#pf-uf-SP-p_icms_uf_dest')).toBeVisible();
        expect(await semRolagem(page)).toBe(true);
        // nenhum controle do formulario passa da largura da tela
        const passam = await page.evaluate(() => Array.from(document.querySelectorAll('#pf-form input:not([type=hidden]), #pf-form select, #pf-form textarea, #pf-form summary'))
            .filter(e => e.offsetParent !== null && e.getBoundingClientRect().right > window.innerWidth + 1).map(e => e.id || e.tagName));
        expect(passam).toEqual([]);
        const fundo = await page.locator('#pf-icms-p_icms').evaluate(e => getComputedStyle(e).backgroundColor);
        const media = fundo.match(/\d+/g).slice(0, 3).reduce((a, n) => a + Number(n), 0) / 3;
        if (tema === 'dark') expect(media).toBeLessThan(80); else expect(media).toBeGreaterThan(240);   // fundo escuro no tema escuro, claro no claro
    });
}
