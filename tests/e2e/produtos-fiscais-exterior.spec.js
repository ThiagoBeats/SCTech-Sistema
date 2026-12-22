// Configurar NF-e > Produtos fiscais: bloco de ICMS para o exterior (NF-e parte 3b). Relogio fixo: 17/12/2026. Sem rede real.
// Os codigos abaixo sao so dados de teste, nao recomendacao fiscal.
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

const linha = (page, nome) => page.locator('#pf-lista tbody tr', { has: page.locator('strong', { hasText: new RegExp('^' + nome + '$') }) });

test('produto fiscal: bloco do exterior abre vazio e sem DIFAL', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await expect(page.locator('#pf-det-exterior')).toBeVisible();
    await expect(page.locator('#pf-det-exterior')).not.toHaveAttribute('open', '');
    await page.locator('#pf-det-exterior > summary').click();
    await expect(page.locator('#pf-exterior-cod')).toHaveValue('');
    await expect(page.locator('#pf-exterior-vazio')).toContainText('operações com o exterior ficam bloqueadas');
    await escolherFiscal(page, 'pf-exterior-cod', '41');
    await expect(page.locator('#pf-exterior-cod')).toHaveValue('41');
    await expect(page.locator('#pf-exterior-p_icms_inter')).toHaveCount(0);
    await expect(page.locator('#pf-exterior-p_icms_uf_dest')).toHaveCount(0);
    await expect(page.locator('#pf-exterior-difal_base')).toHaveCount(0);
});

test('produto fiscal: grava e relê o bloco do exterior', async ({ page }) => {
    await abrir(page);
    await editarCortina(page);
    await page.locator('#pf-det-exterior > summary').click();
    await escolherFiscal(page, 'pf-exterior-cod', '41');
    await page.locator('#pf-salvar').click();
    await expect(page.locator('#pf-titulo')).toHaveText('Cortina sob medida');
    const c = await cortinaSalva(page);
    expect(c.icms_exterior.cod).toBe('41');
    expect(c.icms_exterior.p_icms_inter).toBe('');
    await editarCortina(page);
    await expect(page.locator('#pf-det-exterior')).toHaveAttribute('open', '');
    await expect(page.locator('#pf-exterior-cod')).toHaveValue('41');
});

test('produto fiscal: conferido antes continua conferido', async ({ page }) => {
    const it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '41', pis_cst: '07', cofins_cst: '07', ibscbs_cst: '000', cclasstrib: '000001' });
    const est = { itens: [PF.conferir(it, 'Contador', new Date(2026, 11, 1))] };
    delete est.itens[0].icms_exterior;   // gravado antes do bloco existir
    await abrir(page, { sc_empresa: EMPRESA({ produtos_fiscais: est }) });
    await expect(linha(page, 'Cortina sob medida')).toContainText('✔ Conferido');
});
