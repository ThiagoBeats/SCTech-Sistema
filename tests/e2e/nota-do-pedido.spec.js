// "Emitir nota fiscal" no pedido (parte 3 da NF-e): caixa em Configurar NF-e e conferencia que divide o pedido em NF-e + NFS-e.
// Sem rede real: ViaCEP e BrasilAPI sao interceptados; a NF-e nunca e enviada. Codigos fiscais abaixo sao so dados de teste.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar, escolherFiscal } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();   // tabelas fiscais no Node (PF.conferir valida os codigos)

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
// 3000 de pecas + 600 de mao de obra - 360 de desconto = 3240; servico = 540; NF-e = 2700 (desconto 300)
const PEDIDOS = (nomeAmb) => [
    { id: 26601, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3240, maoObra: 600, desconto_valor: 360, amb: nomeAmb || 'Sala', ambientes: [amb(nomeAmb || 'Sala', 3000)], itens: [] },
    { id: 26602, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3000, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] },
    { id: 26603, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 600, maoObra: 600, amb: '', ambientes: [], itens: [] },
    { id: 26604, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 3000, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] },
];
const CLIENTES = (nome) => [
    { id: 1, nome: nome || 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' },
    { id: 2, nome: 'Joao do Parana', cpf: '529.982.247-25', rua: 'Rua B', numero: '20', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR', cep: '80020-310' },
];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: 'abc' };

function cortina(conferida) {
    const regime = 'simples';
    let it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    if (conferida) it = PF.conferir(completarItem(it, { difal: true }), 'Contador', new Date(2026, 11, 17), { itens: [it] }, regime);
    return { itens: [it] };
}
const EMPRESA = (extra, conferida) => Object.assign({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'simples',
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: cortina(conferida !== false),
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
        trib: { ind_pres: '1', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } } }, extra || {});

const IBGE = { '13000000': '3509502', '80020310': '4106902' };
async function abrir(page, empresa, extras) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: 'SP', ibge: IBGE[cep] || '3509502' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_ped: PEDIDOS(), sc_cli: CLIENTES(), sc_empresa: empresa }, extras || {}));
    await page.goto(BASE + '/pedidos.html');
}
async function janelaNotas(page, id) {
    await page.locator(`button[aria-label="Ações do pedido #${id}"]`).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
}
async function conferencia(page, id) {
    await janelaNotas(page, id);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
}

test('a caixa "A empresa emite NF-e" aparece em Configurar NF-e e grava sc_empresa.nfe.emite', async ({ page }) => {
    await page.route('https://viacep.com.br/**', r => r.abort());
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_empresa: EMPRESA({ nfe: { natureza_operacao: 'Venda' } }) });
    await page.goto(BASE + '/empresa.html#fiscal');
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('label[for], label', { hasText: 'A empresa emite NF-e' }).first()).toBeVisible();
    await expect(page.locator('#nfe-emite')).not.toBeChecked();
    await page.locator('#nfe-emite').check();
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('presença do comprador');
    await page.locator('#nfe-ind-pres').selectOption('1');
    await page.locator('#nfe-salvar').click();
    expect((await page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')))).nfe.emite).toBe(true);
    await page.reload();
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-emite')).toBeChecked();
    await page.locator('#nfe-emite').uncheck();
    await page.locator('#nfe-salvar').click();
    expect((await page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')))).nfe.emite).toBe(false);
});

test('caixa desligada: a janela Notas fiscais tem "Emitir NFS-e", como hoje', async ({ page }) => {
    await abrir(page, EMPRESA({ nfe: { emite: false } }));
    await janelaNotas(page, 26601);
    await expect(page.locator('#nh-emitir')).toHaveText('Emitir NFS-e');
    await expect(page.locator('#nh-emitir-nota')).toHaveCount(0);
});

test('cliente de outra UF: CFOP 6xxx, descricao com ambiente e medidas, totais, desconto da divisao e envio desligado', async ({ page }) => {
    await abrir(page, EMPRESA());
    await conferencia(page, 26601);
    await expect(page.locator('#nota-pedido h3')).toHaveText('Emitir nota fiscal — Pedido #26601');
    await expect(page.locator('#np-res-prod')).toContainText('R$ 3.000,00 − desconto R$ 300,00 = R$ 2.700,00');
    await expect(page.locator('#np-res-serv')).toContainText('R$ 600,00 − desconto R$ 60,00 = R$ 540,00');
    await expect(page.locator('#np-res-total')).toContainText('R$ 3.240,00');
    await expect(page.locator('#np-d-nome')).toHaveValue('Maria da Silva');
    const l = page.locator('#np-linhas tbody tr');
    await expect(l).toHaveCount(1);
    await expect(l).toContainText('Cortina sob medida — Sala — 3,00 × 2,50 m');
    await expect(l).toContainText('63039200');
    await expect(page.locator('#np-cfop-0')).toHaveValue('6102');
    await expect(l).toContainText('R$ 3.000,00');
    await expect(l).toContainText('R$ 300,00');
    await expect(l).toContainText('000 / 000001');
    await expect(page.locator('#np-totais')).toContainText('Valor R$ 3.000,00 · Desconto R$ 300,00');
    await expect(page.locator('#np-d-ibge')).toHaveValue('3509502');
    await expect(page.locator('#np-bloqueios')).toContainText('Forma de pagamento: escolha uma opção.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-bloqueios-ok')).toBeVisible();
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await expect(page.locator('#np-aviso-envio')).toContainText('Homologação');
});

test('UF e municipio do destinatario pelos seletores: Curitiba/PR preenche cidade e IBGE', async ({ page }) => {
    await abrir(page, EMPRESA());
    await conferencia(page, 26604);
    await escolherFiscal(page, 'np-d-uf', 'SP');   // trocar a UF desfaz o IBGE que veio do CEP
    await expect(page.locator('#np-d-ibge')).toHaveValue('');
    await escolherFiscal(page, 'np-d-uf', 'PR');
    await escolherFiscal(page, 'np-d-mun', '4106902');
    await expect(page.locator('#np-d-cidade')).toHaveValue('Curitiba');
    await expect(page.locator('#np-d-ibge')).toHaveValue('4106902');
});

test('forma de pagamento 91 (pagamento posterior) libera o envio', async ({ page }) => {
    await abrir(page, EMPRESA());
    await conferencia(page, 26604);
    await page.locator('#np-tpag').selectOption('91');
    await expect(page.locator('#np-bloqueios')).toHaveCount(0);   // sem mensagem de forma não gerada
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
});

test('cliente da mesma UF da empresa: CFOP 5xxx; editar a UF do destinatario recalcula', async ({ page }) => {
    await abrir(page, EMPRESA());
    await conferencia(page, 26604);
    await expect(page.locator('#np-cfop-0')).toHaveValue('5102');
    await escolherFiscal(page, 'np-d-uf', 'SP');
    await expect(page.locator('#np-cfop-0')).toHaveValue('6102');
    await page.locator('#np-d-nome').fill('');
    await expect(page.locator('#np-bloqueios')).toContainText('Destinatário: informe o nome.');
});

test('produto fiscal nao conferido aparece nos bloqueios', async ({ page }) => {
    await abrir(page, EMPRESA({}, false));
    await conferencia(page, 26601);
    await expect(page.locator('#np-bloqueios')).toContainText('Produto fiscal "Cortina sob medida" não está conferido');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
});

test('Abrir emissao da NFS-e fecha a conferencia e abre a NFS-e com o valor do servico', async ({ page }) => {
    await abrir(page, EMPRESA());
    await conferencia(page, 26601);
    await expect(page.locator('#np-valor-servico')).toHaveText('R$ 540,00');
    await page.locator('#np-abrir-nfse').click();
    await expect(page.locator('#nota-pedido')).toHaveCount(0);
    await expect(page.locator('#nfse-emissao')).toBeVisible();
    await expect(page.locator('#ne-valores')).toContainText('R$ 540,00');
});

test('pedido sem mao de obra: nao ha NFS-e; pedido so de servico: nao ha NF-e', async ({ page }) => {
    await abrir(page, EMPRESA());
    await conferencia(page, 26602);
    await expect(page.locator('#np-sem-servico')).toHaveText('Este pedido não tem mão de obra/instalação: não há NFS-e.');
    await expect(page.locator('#np-abrir-nfse')).toHaveCount(0);
    await page.evaluate(() => { _nfFechar('nota-pedido'); _nfFechar('nfse-hist'); });
    await conferencia(page, 26603);
    await expect(page.locator('#np-sem-produtos')).toHaveText('Este pedido não tem produtos: não há NF-e.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await expect(page.locator('#np-valor-servico')).toHaveText('R$ 600,00');
});

test('texto do cliente e do ambiente com HTML aparece como texto', async ({ page }) => {
    await abrir(page, EMPRESA(), { sc_ped: PEDIDOS('Sala <i>x</i> & cia'), sc_cli: CLIENTES('<b>Maria</b> & Cia') });
    await conferencia(page, 26601);
    await expect(page.locator('#np-d-nome')).toHaveValue('<b>Maria</b> & Cia');
    await expect(page.locator('#np-linhas tbody tr')).toContainText('Sala <i>x</i> & cia');
    await expect(page.locator('#nota-pedido b')).toHaveCount(0);
    await expect(page.locator('#np-linhas i')).toHaveCount(0);
});

test('a seção Transporte e despesas aparece com os campos', async ({ page }) => {
    await abrir(page, EMPRESA());
    await conferencia(page, 26602);
    await expect(page.locator('#nota-pedido h4.nf-sub', { hasText: 'Transporte e despesas' })).toHaveCount(1);
    for (const id of ['np-modfrete', 'np-vfrete', 'np-vseg', 'np-voutro', 'np-ver-itens']) await expect(page.locator('#' + id)).toHaveCount(1);
    for (const t of ['Transportadora (opcional)', 'Retenção de ICMS do transporte (opcional)', 'Veículo (opcional)', 'Volumes (opcional)'])
        await expect(page.locator('#nota-pedido details > summary', { hasText: t })).toHaveCount(1);
    await expect(page.locator('#nota-pedido h4.nf-sub', { hasText: 'Forma de pagamento' })).toHaveText('Forma de pagamento');
    await expect(page.locator('#np-tr-doc')).not.toHaveAttribute('inputmode', 'numeric');
});

test('frete do cabeçalho é rateado, editar um item vira a soma no cabeçalho e o totais mostra o frete', async ({ page }) => {
    await abrir(page, EMPRESA());
    await conferencia(page, 26602);
    await page.locator('#np-vfrete').fill('100,50');
    await expect(page.locator('#np-totais')).toContainText('Frete R$ 100,50');
    await expect(page.locator('#np-soma-itens')).toContainText('Frete R$ 100,50');
    await page.locator('#np-ver-itens').click();
    await expect(page.locator('#np-di-frete-0')).toHaveValue('100,50');
    await page.locator('#np-di-frete-0').fill('80');
    await expect(page.locator('#np-vfrete')).toHaveValue('80,00');
    await page.locator('#np-vfrete').fill('-5');
    await expect(page.locator('#np-erros')).toContainText('Frete, seguro ou outras despesas: o valor deve ser em reais');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
});
