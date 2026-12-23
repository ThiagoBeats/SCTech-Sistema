// Reforma na operacao da nota (NF-e parte 3c2a): cMunFGIBS e cIndOp no bloco "Operacao", o envio sem enderDest e o Simples com a opcao
// pelo regime regular. Sem rede: ViaCEP/BrasilAPI e a SEFAZ sao interceptados. Os codigos abaixo sao so dados de teste, nao recomendacao fiscal.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const NX = require(path.join(process.env.TESTDIR || __dirname, '../../js/nfe-xml-core.js'));
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { noXsd } = require(path.join(process.env.TESTDIR || __dirname, '../nfe-xsd-ajuda.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = [
    { id: 30001, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 100, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 100)], itens: [] },   // PR, mesma UF
    { id: 30002, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 100, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 100)], itens: [] },   // SP, outra UF
];
const CLIENTES = [
    { id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000' },
    { id: 2, nome: 'Joao do Parana', cpf: '529.982.247-25', rua: 'Rua B', numero: '20', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR', cep: '80020-310' },
];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

function cortina(regime) {
    const normal = regime === 'normal';
    const base = { id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: normal ? '40' : '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001' };
    if (!normal) base.cativ_sn = '01';
    const it = PF.normalizarItem(base);
    return { itens: [PF.conferir(completarItem(it), 'Contador', new Date(2026, 11, 17), { itens: [it] }, regime)] };
}
const EMPRESA = (regime, trib) => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime,
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: cortina(regime),
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
        trib: Object.assign({ ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' }, trib || {}) } });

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
            json = { ok: true, resultado: 'autorizada', cStat: '100', xMotivo: 'Autorizado o uso da NF-e', protocolo: '135260000000001', dhRecbto: '2026-12-17T10:00:00-03:00',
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
async function abrir(page, id, empresa) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: cep === '13000000' ? 'SP' : 'PR', ibge: cep === '13000000' ? '3509502' : '4106902' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS, sc_cli: CLIENTES, sc_empresa: empresa || EMPRESA('normal') });
    await semearCertificado(page);
    await page.goto(BASE + '/pedidos.html');
    await page.locator(`button[aria-label="Ações do pedido #${id}"]`).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('');
    await page.locator('#np-op-indpres').selectOption('1');
    await page.locator('#np-tpag').selectOption('17');
}
// indPres 5 exige nota referenciada (rejeicao 864): adiciona uma refNFe pela tela
const chaveRef = () => { const c43 = '41' + '2612' + '12345678000195' + '55' + '001' + '000000077' + '1' + '12345678'; return c43 + NX.dv(c43); };
async function referenciar(page) {
    await page.locator('#np-op-nfref-add').click();
    await page.locator('#np-op-nfref-0-chave').fill(chaveRef());
}
const erros = page => page.locator('#np-erros');
const lerPed = (page, id) => page.evaluate(i => JSON.parse(localStorage.getItem('sc_ped')).find(p => p.id === i), id);
const abrirReforma = page => page.locator('#np-op-reforma > summary').click();
const MSG_7 = 'Operação: o município do fato gerador do IBS/CBS (cMunFGIBS) deve ter 7 dígitos.';
const MSG_INEXISTE = 'Operação: o município 9999999 do fato gerador do IBS/CBS (cMunFGIBS) não existe na tabela oficial do IBGE.';
const MSG_CIND = 'Operação: o código indicador do local da operação (cIndOp) deve ter 6 dígitos.';

test('operação: reforma recolhida e sem o município por padrão', async ({ page }) => {
    await abrir(page, 30001);
    await expect(page.locator('#np-op-reforma')).toHaveCount(1);
    await expect(page.locator('#np-op-reforma')).not.toHaveAttribute('open', /.*/);
    await expect(page.locator('#np-op-cmunfgibs-grupo')).toBeHidden();
    await abrirReforma(page);
    await expect(page.locator('#np-op-cind')).toBeVisible();
    await expect(page.locator('#np-op-cind')).toHaveValue('');
    await expect(page.locator('#np-op-cmunfgibs-grupo')).toBeHidden();
});

test('operação: presença 5 mostra o município', async ({ page }) => {
    await abrir(page, 30001);
    await abrirReforma(page);
    await page.locator('#np-op-indpres').selectOption('5');
    await expect(page.locator('#np-op-cmunfgibs-grupo')).toBeVisible();
    await expect(page.locator('#np-op-cmunfgibs-grupo')).toContainText('Com o município informado, o endereço do destinatário não sai no XML.');
    await page.locator('#np-op-indpres').selectOption('1');
    await expect(page.locator('#np-op-cmunfgibs-grupo')).toBeHidden();
    await page.locator('#np-op-indpres').selectOption('5');
    await page.locator('#np-op-cmunfgibs').fill('3550308');
    await page.locator('#np-op-indpres').selectOption('1');
    await expect(page.locator('#np-op-cmunfgibs-grupo')).toBeVisible();   // com valor continua visivel
    const d5 = await page.evaluate(() => (window.TabelasFiscais.ind_pres.itens.find(i => i.codigo === '5') || {}).descricao);
    await expect(erros(page)).toContainText('Operação: o município do fato gerador do IBS/CBS (cMunFGIBS) só se informa com a presença "5 — ' + d5 + '"; apague o município ou mude a presença.');
});

test('operação: município inválido e cIndOp inválido', async ({ page }) => {
    await abrir(page, 30001);
    await abrirReforma(page);
    await page.locator('#np-op-indpres').selectOption('5');
    await page.locator('#np-op-cmunfgibs').fill('355030');
    await expect(erros(page)).toContainText(MSG_7);
    await page.locator('#np-op-cmunfgibs').fill('9999999');
    await expect(erros(page)).toContainText(MSG_INEXISTE);
    await page.locator('#np-op-cmunfgibs').fill('3550308');
    await expect(erros(page).locator('li', { hasText: 'cMunFGIBS' })).toHaveCount(0);
    await page.locator('#np-op-cind').fill('12345');
    await expect(erros(page)).toContainText(MSG_CIND);
    await page.locator('#np-op-cind').fill('123456');
    await expect(erros(page)).toContainText('o cIndOp 123456 não existe na tabela oficial (Anexo VII); escolha um código da lista com o contador.');
    await page.locator('#np-op-cind').fill('010101');
    await expect(erros(page).locator('li', { hasText: 'cIndOp' })).toHaveCount(0);
});

test('operação: interestadual e exterior com o município', async ({ page }) => {
    await abrir(page, 30002);   // destinatario em SP, emitente no PR
    await abrirReforma(page);
    await page.locator('#np-op-indpres').selectOption('5');
    await page.locator('#np-op-cmunfgibs').fill('3550308');
    await expect(erros(page)).toContainText('Operação: com o município do fato gerador do IBS/CBS (cMunFGIBS) o endereço do destinatário não sai no XML e a UF dele se perde; por isso só vale em operação dentro do estado.');
    await page.locator('#np-d-exterior').check();
    await expect(erros(page)).toContainText('Operação: o município do fato gerador do IBS/CBS (cMunFGIBS) não vale para destinatário no exterior.');
});

test('operação: Enviar NF-e segue desabilitado enquanto houver erro', async ({ page }) => {
    await abrir(page, 30001);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await abrirReforma(page);
    await page.locator('#np-op-cind').fill('12');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-op-cind').fill('');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-op-indpres').selectOption('5');
    await page.locator('#np-op-cmunfgibs').fill('9999999');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
});

test('envio com cMunFGIBS: XML sem enderDest', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 30001);
    await abrirReforma(page);
    await page.locator('#np-op-indpres').selectOption('5');
    await referenciar(page);
    await page.locator('#np-op-cmunfgibs').fill('3550308');
    await page.locator('#np-op-cind').fill('010101');
    for (const k of ['cep', 'rua', 'numero', 'bairro']) await page.locator('#np-d-' + k).fill('');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<cMunFGIBS>3550308</cMunFGIBS>');
    expect(xml).toContain('<cIndOp>010101</cIndOp>');
    expect(xml).not.toContain('<enderDest>');
    await noXsd(xml, chaveDe(xml));
    const t = (await lerPed(page, 30001)).nfe_tentativas[0];
    expect(t.operacao.reforma).toEqual({ cMunFGIBS: '3550308', cIndOp: '010101' });
});

test('envio no Simples com a opção', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 30001, EMPRESA('simples', { tp_regime_ibscbs: '1' }));
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<CRT>1</CRT><tpRegimeIBSCBS>1</tpRegimeIBSCBS>');
    expect(xml).toContain('<IBSCBS>');
    expect(xml).toContain('<IBSCBSTot>');
    await noXsd(xml, chaveDe(xml));
});

test('Simples sem a opção segue sem IBS/CBS', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 30001, EMPRESA('simples'));
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    expect(xml).not.toContain('<IBSCBS>');
    expect(xml).not.toContain('<tpRegimeIBSCBS>');
    await noXsd(xml, chaveDe(xml));
});
