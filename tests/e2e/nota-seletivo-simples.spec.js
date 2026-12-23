// Imposto Seletivo e composicao do Simples (gTribSN) por item, destinatario (CIB-Obras e identificacao adicional) e contranota de produtor rural na
// janela "Emitir nota fiscal" (NF-e parte 3c4). Sem rede: ViaCEP/BrasilAPI e a SEFAZ sao interceptados. Os codigos abaixo sao so dados de teste, nao recomendacao fiscal.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { noXsd } = require(path.join(process.env.TESTDIR || __dirname, '../nfe-xsd-ajuda.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 22, 10, 0, 0);
const SHA = 'abc123';

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = [
    { id: 31001, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 100, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 100)], itens: [] },
    { id: 31002, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 500, maoObra: 0, desconto_valor: 0, amb: '', ambientes: [], itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }] },
];
let PID = 31001;
test.beforeEach(() => { PID = 31001; });
const CLIENTES = [{ id: 2, nome: 'Joao do Parana', cpf: '529.982.247-25', rua: 'Rua B', numero: '20', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR', cep: '80020-310' }];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

// Regime Normal (CRT 3), ICMS 40 (isenta) para nao pedir mais nada; is = true poe CST e cClassTrib do IS no produto
function produtoNormal(is) {
    const base = { id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0', cfop_interno: '5102', cfop_externo: '6102',
        icms_cod: '40', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001' };
    if (is) Object.assign(base, { cst_is: '123', cclasstrib_is: '654321' });
    const it = PF.normalizarItem(base);
    return { itens: [PF.conferir(completarItem(it), 'Contador', new Date(2026, 11, 22), { itens: [it] }, 'normal')] };
}
// Simples: cortina (pedido 31001) e trilho avulso (pedido 31002)
function produtosSimples() {
    const c = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    const t = PF.normalizarItem({ id: 'av:1', tipo: 'avulso', nome: 'Trilho', descricao: 'Trilho de aluminio', unidade: 'UN', ncm: '63039200', origem: '0', material_id: 'm1',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    const estado = { itens: [c, t] };
    return { itens: [c, t].map(i => PF.conferir(completarItem(i, { difal: true }), 'Contador', new Date(2026, 11, 22), estado, 'simples')) };
}
const EMPRESA = (o) => {
    const x = o || {};
    const regime = x.regime || 'normal';
    return { razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
        cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime,
        fiscal: FISCAL(), certificado: CERT, produtos_fiscais: regime === 'normal' ? produtoNormal(x.is) : produtosSimples(),
        nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
            trib: Object.assign({ ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' }, x.trib || {}) } };
};

const chaveDe = xml => (/Id="NFe(\w{44})"/.exec(xml) || [])[1];
const nfeProc = (xml, prot) => '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">' + xml
    + '<protNFe versao="4.00"><infProt><nProt>' + prot + '</nProt><cStat>100</cStat></infProt></protNFe></nfeProc>';
async function sefazFalsa(page) {
    const est = { xmls: [] };
    await page.route('**/api/nfe/*', async route => {
        const rota = new URL(route.request().url()).pathname.split('/').pop();
        const corpo = JSON.parse(route.request().postData() || '{}');
        let json = { ok: true, situacao: 'inexistente', cStat: '217', xMotivo: 'Rejeicao: NF-e nao consta na base', chave: corpo.chave };
        if (rota === 'autorizar') {
            est.xmls.push(corpo.xml);
            json = { ok: true, resultado: 'autorizada', cStat: '100', xMotivo: 'Autorizado o uso da NF-e', protocolo: '135260000000001', dhRecbto: '2026-12-22T10:00:00-03:00',
                chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, xml_proc: nfeProc(corpo.xml, '135260000000001') };
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json) });
    });
    await page.route('**/api/nfse/certificado**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, carregado: true, sha256: SHA }) }));
    return est;
}
async function semearCertificado(page) {
    await page.evaluate(async () => {
        await new Promise((ok, erro) => {
            const r = indexedDB.open('sctech_certificado', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('a1');
            r.onsuccess = () => {
                const t = r.result.transaction('a1', 'readwrite');
                const bytes = new Uint8Array([1, 2, 3, 4]);
                t.objectStore('a1').put({ bytes: bytes.buffer, nome: 'teste.pfx', tamanho: 4, sha256: 'abc123', guardado_em: new Date().toISOString() }, 'atual');
                t.oncomplete = () => { r.result.close(); ok(); };
                t.onerror = () => erro(t.error);
            };
            r.onerror = () => erro(r.error);
        });
    });
}
async function abrirPagina(page, empresa) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'Curitiba', uf: 'PR', ibge: '4106902' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS, sc_cli: CLIENTES, sc_empresa: empresa });
    await semearCertificado(page);
    await page.goto(BASE + '/pedidos.html');
}
async function janelaNotas(page) {
    await page.locator(`button[aria-label="Ações do pedido #${PID}"]`).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
}
// venda: o pedido 31001 (cortina); o IBS/CBS e o IS do item 0 ficam na tela
async function abrir(page, empresa) {
    await abrirPagina(page, empresa);
    await janelaNotas(page);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('');
    await page.locator('#np-op-indpres').selectOption('1');
    await page.locator('#np-tpag').selectOption('17');
}
const erros = page => page.locator('#np-erros');
const lerPed = (page, id) => page.evaluate(i => JSON.parse(localStorage.getItem('sc_ped')).find(p => p.id === i), id);
const is = (page, s) => page.locator('#np-is-0-' + s);
const sn = (page, s) => page.locator('#np-ibs-0-sn-' + s);
const abrirIs = async page => { await page.locator('#np-is-0 > summary').click(); await expect(page.locator('#np-is-0')).toHaveJSProperty('open', true); };
const abrirOutros = async page => { await page.locator('#np-ibs-0-outros > summary').click(); await expect(page.locator('#np-ibs-0-outros')).toHaveJSProperty('open', true); };
const enviar = async (page, sefaz) => {
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    return sefaz.xmls[0];
};
const MSG_IS_P = 'Item 1: Imposto Seletivo: informe a alíquota em percentual (pIS).';
const MSG_IS_V = 'Item 1: Imposto Seletivo: informe o valor do Imposto Seletivo (vIS).';
const MSG_IS_PCT = 'Item 1: Imposto Seletivo: a alíquota em percentual (pIS) deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).';

test('IS: bloco só em produto com IS', async ({ page }) => {
    await abrir(page, EMPRESA());
    await expect(page.locator('#np-linhas')).toBeVisible();
    await expect(page.locator('#np-is-0')).toHaveCount(0);   // o produto não tem IS
    await expect(page.locator('#np-linhas th', { hasText: 'Imposto Seletivo' })).toHaveCount(1);
});

test('IS: produto com IS mostra o bloco recolhido e vazio', async ({ page }) => {
    await abrir(page, EMPRESA({ is: true }));
    const bloco = page.locator('#np-is-0');
    await expect(bloco).toHaveCount(1);
    await expect(bloco).toHaveJSProperty('open', false);
    await expect(bloco.locator('summary')).toHaveText('Imposto Seletivo (opcional)');
    await abrirIs(page);
    for (const s of ['vbc', 'pis', 'adrem', 'utrib', 'qtrib', 'vis']) await expect(is(page, s)).toHaveValue('');
    await expect(page.locator('label[for="np-is-0-vbc"]')).toHaveText('Base de cálculo (vBCIS)');
    await expect(page.locator('label[for="np-is-0-pis"]')).toHaveText('Alíquota em percentual (pIS)');
    await expect(page.locator('label[for="np-is-0-adrem"]')).toHaveText('Alíquota por valor (adRemIS), opcional');
    await expect(page.locator('label[for="np-is-0-utrib"]')).toHaveText('Unidade (uTrib), opcional');
    await expect(page.locator('label[for="np-is-0-qtrib"]')).toHaveText('Quantidade (qTrib), opcional');
    await expect(page.locator('label[for="np-is-0-vis"]')).toHaveText('Valor do Imposto Seletivo (vIS)');
    await expect(erros(page)).toHaveCount(0);
});

test('IS: erros exatos com o número do item', async ({ page }) => {
    await abrir(page, EMPRESA({ is: true }));
    await abrirIs(page);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await is(page, 'vbc').fill('100,00');
    await expect(erros(page)).toContainText(MSG_IS_P);
    await expect(erros(page)).toContainText(MSG_IS_V);
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await is(page, 'pis').fill('1000');
    await expect(erros(page)).toContainText(MSG_IS_PCT);
    await expect(erros(page)).not.toContainText(MSG_IS_P);
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await expect(page.locator('#np-is-0')).toHaveJSProperty('open', true);   // o bloco com dado reabre depois do redesenho
    await is(page, 'pis').fill('');
    await is(page, 'vbc').fill('');
    await expect(erros(page)).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
});

test('IS: valor digitado em produto sem IS aparece com a mensagem', async ({ page }) => {
    await abrir(page, EMPRESA({ is: true }));
    await abrirIs(page);
    await is(page, 'vbc').fill('1,00');
    // o produto perde o IS (cadastro mudou) mas a nota ainda tem o valor digitado: o bloco continua para o erro ter saída
    await page.evaluate(e => localStorage.setItem('sc_empresa', JSON.stringify(e)), EMPRESA());
    await page.locator('#np-cfop-0').fill('5101');
    await page.locator('#np-cfop-0').blur();
    await expect(page.locator('#np-is-0')).toHaveCount(1);
    await expect(erros(page)).toContainText('Item 1: este produto não tem Imposto Seletivo (CST e cClassTrib do IS no produto fiscal); apague os valores do Imposto Seletivo do item.');
    await is(page, 'vbc').fill('');
    await expect(erros(page)).toHaveCount(0);
});

test('IS: envio', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, EMPRESA({ is: true }));
    await abrirIs(page);
    await is(page, 'vbc').fill('100,00');
    await is(page, 'pis').fill('7,5');
    await is(page, 'adrem').fill('2');
    await is(page, 'utrib').fill('UN');
    await is(page, 'qtrib').fill('10');
    await is(page, 'vis').fill('7,50');
    await expect(erros(page)).toHaveCount(0);
    const xml = await enviar(page, sefaz);
    const det = xml.slice(xml.indexOf('<det '), xml.indexOf('</det>'));
    expect(det.indexOf('<IS>')).toBeGreaterThan(-1);
    expect(det.indexOf('<IS>')).toBeLessThan(det.indexOf('<IBSCBS>'));
    expect(det).toContain('<IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS><vBCIS>100.00</vBCIS><pIS>7.5000</pIS>');
    expect(det).toContain('<vIS>7.50</vIS></IS>');
    expect(xml).toContain('</ICMSTot><ISTot><vIS>7.50</vIS></ISTot><IBSCBSTot>');
    await noXsd(xml, chaveDe(xml));
    const ped = await lerPed(page, 31001);
    const t = ped.nfe_tentativas[0];
    expect(t.is_item['0:cortina']).toEqual({ vBCIS: '100,00', pIS: '7,5', adRemIS: '2', uTrib: 'UN', qTrib: '10', vIS: '7,50' });
    // o vNF não muda com o IS: continua o valor do item (100,00), sem somar o IS
    const vNF = /<vNF>([^<]+)<\/vNF>/.exec(xml)[1];
    expect(vNF).toBe('100.00');
});

test('IS: envio só com os códigos do produto', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, EMPRESA({ is: true }));
    const xml = await enviar(page, sefaz);
    expect(xml).toContain('<IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS></IS>');
    expect(xml).toContain('<ISTot><vIS>0.00</vIS></ISTot>');
    await noXsd(xml, chaveDe(xml));
    expect((await lerPed(page, 31001)).nfe_tentativas[0].is_item).toBeUndefined();
});

test('IS: sem IS no produto o XML não tem IS nem ISTot', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, EMPRESA());
    const xml = await enviar(page, sefaz);
    expect(xml).not.toContain('<IS>');
    expect(xml).not.toContain('<ISTot>');
    expect(xml).not.toContain('gTribSN');
    await noXsd(xml, chaveDe(xml));
});

test('gTribSN: bloco, erro e envio', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, EMPRESA());
    await abrirOutros(page);
    await expect(page.locator('#np-ibs-0-outros')).toContainText('Simples Nacional (gTribSN)');
    for (const s of ['pibs', 'vibs', 'pcbs', 'vcbs']) await expect(sn(page, s)).toHaveValue('');
    await expect(page.locator('label[for="np-ibs-0-sn-pibs"]')).toHaveText('Percentual do IBS (pIBSSN)');
    await sn(page, 'pibs').fill('7,5');
    await sn(page, 'vibs').fill('12,34');
    await expect(erros(page)).toContainText('Item 1: a composição do Simples Nacional (gTribSN): informe o percentual da CBS (pCBSSN).');
    await expect(erros(page)).toContainText('Item 1: a composição do Simples Nacional (gTribSN): informe o valor da CBS (vCBSSN).');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await expect(page.locator('#np-ibs-0-outros')).toHaveJSProperty('open', true);
    await sn(page, 'pcbs').fill('0,1234');
    await sn(page, 'vcbs').fill('5,00');
    await expect(erros(page)).toHaveCount(0);
    const xml = await enviar(page, sefaz);
    expect(xml.match(/<gTribSN>/g).length).toBe(2);   // no item e no total do IBS/CBS
    expect(xml).toContain('<gTribSN><gIBSSN><pIBSSN>7.5000</pIBSSN><vIBSSN>12.34</vIBSSN></gIBSSN><gCBSSN><pCBSSN>0.1234</pCBSSN><vCBSSN>5.00</vCBSSN></gCBSSN></gTribSN>');
    await noXsd(xml, chaveDe(xml));
    expect((await lerPed(page, 31001)).nfe_tentativas[0].ibs_item['0:cortina'].tribSN).toEqual({ pIBSSN: '7,5', vIBSSN: '12,34', pCBSSN: '0,1234', vCBSSN: '5,00' });
});

test('gTribSN: Simples sem a opção não gera o IBSCBS', async ({ page }) => {
    await abrir(page, EMPRESA({ regime: 'simples' }));
    await abrirOutros(page);
    await sn(page, 'pcbs').fill('0,1234');
    await sn(page, 'vcbs').fill('5,00');
    await expect(erros(page)).toContainText('Item 1: esta empresa não gera IBS/CBS na NF-e com este regime e este tpRegimeIBSCBS; apague os valores da reforma deste item.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await sn(page, 'pcbs').fill('');
    await sn(page, 'vcbs').fill('');
    await expect(erros(page)).toHaveCount(0);
});

test('operação: destinatário e contranota', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, EMPRESA());
    // venda (tipo 1): sem contranota na tela e o bloco do destinatário recolhido
    await expect(page.locator('#np-op-contranota-grupo')).toBeHidden();
    const dest = page.locator('#np-op-dest');
    await expect(dest).toHaveJSProperty('open', false);
    await expect(dest.locator('summary')).toHaveText('Destinatário: obra e identificação adicional (opcional)');
    await dest.locator('summary').click();
    await expect(page.locator('#np-op-cibobra')).toHaveValue('');
    await expect(page.locator('#np-op-idadic')).toHaveValue('');
    await expect(page.locator('#np-op-cibobra')).toHaveAttribute('maxlength', '12');
    await expect(page.locator('label[for="np-op-cibobra"]')).toHaveText('Destinatário: CIB-Obras/CNO');
    await expect(page.locator('label[for="np-op-idadic"]')).toHaveText('Destinatário: identificação adicional (CPF ou CNPJ)');
    await page.locator('#np-op-cibobra').fill('12345678901');
    await expect(erros(page)).toContainText('Destinatário: o código do CIB-Obras ou número do CNO (cCIBObra) deve ter exatamente 12 caracteres.');
    await page.locator('#np-op-idadic').fill('123.456.789-10');
    await expect(erros(page)).toContainText('Destinatário: identificação adicional: o CPF não é válido.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-op-cibobra').fill('ABC123456789');
    await page.locator('#np-op-idadic').fill('11.222.333/0001-81');
    await expect(erros(page)).toHaveCount(0);
    const xml = await enviar(page, sefaz);
    const d = xml.slice(xml.indexOf('<dest>'), xml.indexOf('</dest>'));
    expect(d).toContain('<cCIBObra>ABC123456789</cCIBObra>');
    expect(d).toContain('<gIdentificacaoAdicional>');
    expect(d).toContain('11222333000181');
    await noXsd(xml, chaveDe(xml));
    const t = (await lerPed(page, 31001)).nfe_tentativas[0];
    expect(t.operacao.dest).toEqual({ cCIBObra: 'ABC123456789', idAdicional: '11222333000181' });
});

// devolução (nasce com tpNF 0) a partir da venda do pedido 31002 (Simples), como em nota-credito-debito.spec.js
async function devolucao(page, sefaz) {
    PID = 31002;
    await abrirPagina(page, EMPRESA({ regime: 'simples', trib: { p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } }));
    await janelaNotas(page);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('');
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    sefaz.xmls.length = 0;
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-linha', { hasText: 'Venda' }).locator('.nfe-devolucao').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-linhas')).toBeVisible();
    await page.locator('#np-op-natop').fill('Devolução de venda');
    await page.locator('#np-op-indpres').selectOption('0');
    await page.locator('#np-tpag').selectOption('90');   // devolucao: forma 90 (rejeicao 871)
    await page.locator('#np-dev-qtd-0').fill('1');
    await page.locator('#np-cfop-0').fill('1202');
}

test('operação: contranota na devolução (tipo 0)', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await devolucao(page, sefaz);
    await expect(page.locator('#np-op-tpnf')).toHaveValue('0');
    const grupo = page.locator('#np-op-contranota-grupo');
    await expect(grupo).toBeVisible();
    await expect(page.locator('label[for="np-op-cindopcn"]')).toHaveText('Contranota de produtor rural');
    await expect(page.locator('#np-op-cindopcn')).toHaveValue('');   // nada vem escolhido
    await expect(page.locator('#np-op-cindopcn option').first()).toHaveText('Não informar');
    const tabela = await page.evaluate(() => window.TabelasFiscais.ind_op_cn.itens);
    expect(tabela.length).toBeGreaterThan(0);
    await expect(page.locator('#np-op-cindopcn option')).toHaveCount(tabela.length + 1);
    await expect(page.locator('#np-op-cindopcn option').nth(1)).toHaveText(tabela[0].codigo + ' — ' + tabela[0].descricao);
    await page.locator('#np-op-cindopcn').selectOption('3');
    // voltar o tipo para 1: o valor escolhido continua visível e o núcleo diz o que está errado
    await page.locator('#np-op-tpnf').selectOption('1');
    await expect(grupo).toBeVisible();
    await expect(page.locator('#np-op-cindopcn')).toHaveValue('3');
    await expect(erros(page)).toContainText('Operação: contranota de produtor rural só vale em nota de entrada (tipo 0)');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    // sem valor escolhido o seletor some com o tipo 1
    await page.locator('#np-op-cindopcn').selectOption('');
    await expect(grupo).toBeHidden();
    await expect(erros(page).locator('li', { hasText: 'contranota' })).toHaveCount(0);
    await page.locator('#np-op-tpnf').selectOption('0');
    await expect(grupo).toBeVisible();
    await page.locator('#np-op-cindopcn').selectOption('3');
    await expect(erros(page).locator('li', { hasText: 'contranota' })).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    expect(xml).toMatch(/<emit>[\s\S]*<gContranotaPR><cIndOpCN>3<\/cIndOpCN><\/gContranotaPR><\/emit>/);
    await noXsd(xml, chaveDe(xml));
    const ped = await lerPed(page, 31002);
    expect(ped.nfe_tentativas[ped.nfe_tentativas.length - 1].operacao.cIndOpCN).toBe('3');
});

test('DANFE: Valor do IS', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, EMPRESA({ is: true }));
    await abrirIs(page);
    await is(page, 'vbc').fill('100,00');
    await is(page, 'pis').fill('7,5');
    await is(page, 'vis').fill('7,50');
    await enviar(page, sefaz);
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-danfe').first().click();
    const papel = page.locator('#doc-modal-paper');
    await expect(papel).toBeVisible();
    await expect(papel).toContainText('Valor do IS');
    await expect(papel).toContainText('Valor do IBS');
    await expect(papel).toContainText('Valor da CBS');
    await expect(papel).toContainText('7,50');
});
