// Destinatario no exterior na janela "Emitir nota fiscal" (NF-e parte 3b). Sem rede: ViaCEP/BrasilAPI e a SEFAZ sao interceptados.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar, escolherFiscal } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const NX = require(path.join(process.env.TESTDIR || __dirname, '../../js/nfe-xml-core.js'));
const { noXsd } = require(path.join(process.env.TESTDIR || __dirname, '../nfe-xsd-ajuda.js'));
const CFOP = require(path.join(process.env.TESTDIR || __dirname, '../../js/tabelas-fiscais/cfop.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();
const PAISES = require(path.join(process.env.TESTDIR || __dirname, '../../js/tabelas-fiscais/paises.js'));

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';
const CFOP7 = CFOP.itens.find(i => !i.fim && String(i.codigo)[0] === '7').codigo;
const PAIS = PAISES.itens.find(i => !i.fim && i.codigo !== '1058');

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = [
    { id: 28001, clienteId: 1, clienteNome: 'Foreign Buyer', status: 'Medição', valor: 100, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 100)], itens: [] },
    { id: 28002, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 100, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 100)], itens: [] },
];
const CLIENTES = [
    { id: 1, nome: 'Foreign Buyer', cpf: '', rua: 'Main Street', numero: '10', bairro: 'Downtown', cidade: 'Lisboa', uf: '', cep: '', pais: PAIS.codigo, id_estrangeiro: 'AB12345' },
    { id: 2, nome: 'Joao do Parana', cpf: '529.982.247-25', rua: 'Rua B', numero: '20', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR', cep: '80020-310' },
];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

function cortina(ext) {
    let it = PF.normalizarItem(Object.assign({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' }, ext ? { icms_exterior: { cod: '102' } } : {}));
    it = PF.conferir(completarItem(it), 'Contador', new Date(2026, 11, 17), { itens: [it] }, 'simples');
    return { itens: [it] };
}
const EMPRESA = ext => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'simples',
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: cortina(ext),
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
        trib: { ind_pres: '1', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } } });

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
async function abrir(page, id, opc) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'Curitiba', uf: 'PR', ibge: '4106902' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS, sc_cli: CLIENTES, sc_empresa: EMPRESA(opc && opc.ext) });
    await semearCertificado(page);
    await page.goto(BASE + '/pedidos.html');
    await page.locator(`button[aria-label="Ações do pedido #${id}"]`).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-exterior')).toBeAttached();
}

test('exterior: abre ligado e preenchido do cliente', async ({ page }) => {
    await abrir(page, 28001);
    await expect(page.locator('#np-d-exterior')).toBeChecked();
    await expect(page.locator('#np-d-pais')).toHaveValue(PAIS.codigo);
    await expect(page.locator('#np-d-idestrangeiro')).toHaveValue('AB12345');
    await expect(page.locator('#np-d-uf')).toHaveValue('EX');
    await expect(page.locator('#np-d-uf')).toHaveAttribute('readonly', '');
    await expect(page.locator('#np-d-ibge')).toHaveValue('9999999');
    await expect(page.locator('#np-d-doc')).toBeHidden();
    await expect(page.locator('#np-d-ie')).toBeHidden();
    await expect(page.locator('#np-d-cep')).toBeHidden();
    await expect(page.locator('#np-erros')).not.toContainText('Destinatário no exterior: escolha o país.');
});

test('exterior: cliente do Brasil abre desligado', async ({ page }) => {
    await abrir(page, 28002);
    await expect(page.locator('#np-d-exterior')).not.toBeChecked();
    await expect(page.locator('#np-d-pais')).toBeHidden();
    await expect(page.locator('#np-d-idestrangeiro')).toBeHidden();
    await expect(page.locator('#np-d-doc')).toBeVisible();
    await expect(page.locator('#np-d-cep')).toBeVisible();
});

test('exterior: ligar à mão e escolher país', async ({ page }) => {
    await abrir(page, 28002);
    await page.locator('#np-d-exterior').check();
    await expect(page.locator('#np-d-pais')).toHaveValue('');
    await expect(page.locator('#np-d-uf')).toHaveValue('EX');
    await expect(page.locator('#np-d-ibge')).toHaveValue('9999999');
    await expect(page.locator('#np-erros')).toContainText('Destinatário no exterior: escolha o país.');
    await page.locator('#np-d-pais').selectOption(PAIS.codigo);
    await expect(page.locator('#np-erros')).not.toContainText('Destinatário no exterior: escolha o país.');
});

test('exterior: país Brasil bloqueia', async ({ page }) => {
    await abrir(page, 28002);
    await page.locator('#np-d-exterior').check();
    await page.locator('#np-d-pais').selectOption('1058');
    await expect(page.locator('#np-erros')).toContainText('Destinatário no exterior: o país não pode ser o Brasil; para destinatário no Brasil desligue "Destinatário no exterior".');
});

test('exterior: documento curto bloqueia', async ({ page }) => {
    await abrir(page, 28001);
    await page.locator('#np-d-idestrangeiro').fill('AB1');
    await expect(page.locator('#np-erros')).toContainText('Destinatário no exterior: o documento no exterior (idEstrangeiro) deve ter de 5 a 20 caracteres, sem espaços.');
});

test('exterior: desligar limpa país e documento', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 28001);
    await page.locator('#np-d-exterior').uncheck();
    await expect(page.locator('#np-d-pais')).toBeHidden();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('9999999');
    await expect(page.locator('#np-d-uf')).toHaveValue('');
    await page.locator('#np-d-exterior').check();
    await expect(page.locator('#np-d-pais')).toHaveValue('');
    await expect(page.locator('#np-d-idestrangeiro')).toHaveValue('');
    await page.locator('#np-d-exterior').uncheck();
    // nota do Brasil com o mesmo cliente: preenche os campos do Brasil e emite; o XML sai sem os dados do exterior
    await page.locator('#np-d-doc').fill('529.982.247-25');
    await escolherFiscal(page, 'np-d-uf', 'PR');
    await page.locator('#np-d-cep').fill('80020-310');
    await expect(page.locator('#np-d-ibge')).toHaveValue('4106902');
    await page.locator('#np-op-indpres').selectOption('1');
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    expect(sefaz.xmls[0]).not.toContain('idEstrangeiro');
    expect(sefaz.xmls[0]).not.toContain('cPais');
    const t = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped')).find(p => p.id === 28001).nfe_tentativas[0]);
    expect(t.operacao.exterior).toEqual({ cPais: '', idEstrangeiro: '' });
});

test('exterior: Enviar NF-e segue desabilitado enquanto houver erro', async ({ page }) => {
    await abrir(page, 28001);
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-erros')).toBeVisible();   // sem o bloco "ICMS para o exterior" no produto a nota fica bloqueada
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-d-pais').selectOption('');
    await expect(page.locator('#np-erros')).toContainText('Destinatário no exterior: escolha o país.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
});

// ---------- parte 3b, task 6: exporta, detExport, envio ----------
const chaveValida = (aamm, nNF) => { const b = '41' + aamm + '12345678000195' + '55' + '001' + String(nNF).padStart(9, '0') + '1' + '12345678'; return b + NX.dv(b); };
const CH_OK = chaveValida('2612', 7);
const CH_RUIM = CH_OK.slice(0, 43) + String((Number(CH_OK[43]) + 1) % 10);
const erros = page => page.locator('#np-erros');

test('exterior: np-op-iedest oferece só 9 no modo exterior e volta ao normal no Brasil', async ({ page }) => {
    await abrir(page, 28001, { ext: true });
    await expect(page.locator('#np-op-iedest option')).toHaveCount(1);
    await expect(page.locator('#np-op-iedest')).toHaveValue('9');
    await page.locator('#np-d-exterior').uncheck();
    await expect.poll(() => page.locator('#np-op-iedest option').count()).toBeGreaterThan(1);
});

test('exterior: cliente do Brasil liga e desliga, UF, município e IBGE voltam', async ({ page }) => {
    await abrir(page, 28002, { ext: true });
    await expect(page.locator('#np-d-ibge')).toHaveValue('4106902');
    await expect(page.locator('#np-d-uf')).toHaveValue('PR');
    await page.locator('#np-d-exterior').check();
    await expect(page.locator('#np-d-uf')).toHaveValue('EX');
    await expect(page.locator('#np-d-ibge')).toHaveValue('9999999');
    await page.locator('#np-d-exterior').uncheck();
    await expect(page.locator('#np-d-uf')).toHaveValue('PR');
    await expect(page.locator('#np-d-ibge')).toHaveValue('4106902');
    await expect(page.locator('#np-d-cidade')).toHaveValue('Curitiba');
    await expect(page.locator('#np-d-mun-sel')).toBeVisible();
});

test('exporta: bloco só aparece com idDest 3 e saída', async ({ page }) => {
    await abrir(page, 28002, { ext: true });
    await expect(page.locator('#np-op-exporta')).toBeHidden();
    await page.locator('#np-d-exterior').check();
    await expect(page.locator('#np-op-exporta')).toBeVisible();
    await page.locator('#np-d-exterior').uncheck();
    await expect(page.locator('#np-op-exporta')).toBeHidden();
});

test('exporta: obrigatórios', async ({ page }) => {
    await abrir(page, 28001, { ext: true });
    await page.locator('#np-op-exp-desp').fill('Porto de Santos');
    await expect(erros(page)).toContainText('Exportação: informe a UF de saída do País.');
    await expect(erros(page)).toContainText('Exportação: informe o local de exportação (1 a 60 caracteres).');
    await page.locator('#np-op-exp-uf').selectOption('SP');
    await page.locator('#np-op-exp-loc').fill('Santos');
    await expect(erros(page)).not.toContainText('Exportação:');
});

test('exporta: dados não vazam ao voltar para o Brasil', async ({ page }) => {
    await abrir(page, 28001, { ext: true });
    await page.locator('#np-op-exp-uf').selectOption('SP');
    await page.locator('#np-op-exp-loc').fill('Santos');
    await page.locator('#np-d-exterior').uncheck();
    await expect(page.locator('#np-op-exporta')).toBeVisible();
    await expect(erros(page)).toContainText('Exportação: o local de exportação só se informa em nota de saída para o exterior.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-op-exp-uf').selectOption('');
    await page.locator('#np-op-exp-loc').fill('');
    await expect(page.locator('#np-op-exporta')).toBeHidden();
    await expect(erros(page)).not.toContainText('Exportação:');
});

test('produto sem bloco do exterior bloqueia', async ({ page }) => {
    await abrir(page, 28001);
    await page.locator('#np-cfop-0').fill(CFOP7);
    const msg = 'Produto fiscal "Cortina sob medida": ICMS: esta é uma operação com o exterior e o produto não tem o bloco "ICMS para o exterior"; configure em Produtos fiscais.';
    await expect(erros(page)).toContainText(msg);
    expect(((await erros(page).innerText()).split(msg).length) - 1).toBe(1);
});

test('cfop: 5xxx na exportação e 7xxx no Brasil', async ({ page }) => {
    await abrir(page, 28001, { ext: true });
    await page.locator('#np-cfop-0').fill('5102');
    await expect(erros(page)).toContainText('Item 1: operação com o exterior (saída) pede CFOP começando com 7; o CFOP 5102 não é de exportação.');
});

test('cfop: 7xxx com destinatário do Brasil bloqueia', async ({ page }) => {
    await abrir(page, 28002, { ext: true });
    await page.locator('#np-cfop-0').fill(CFOP7);
    await expect(erros(page)).toContainText('Item 1: o CFOP ' + CFOP7 + ' é de operação com o exterior, mas o destinatário está no Brasil.');
});

test('detExport: área expansível por item', async ({ page }) => {
    await abrir(page, 28001, { ext: true });
    await page.locator('#np-cfop-0').fill(CFOP7);
    await expect(page.locator('#np-exp-0')).toBeAttached();
    await expect(page.locator('#np-exp-0')).not.toHaveAttribute('open', '');
    await page.locator('#np-exp-0 > summary').click();
    await page.locator('#np-exp-0-add').click();
    await page.locator('#np-exp-0-add').click();
    await expect(page.locator('#np-exp-0-1-nre')).toBeVisible();
    await page.locator('#np-exp-0-0-nre').fill('123456789012');
    await page.locator('#np-exp-0-0-chnfe').fill(CH_RUIM);
    await page.locator('#np-exp-0-0-qexport').fill('1,5');
    await expect(erros(page)).toContainText('Item 1, exportação 1: o dígito verificador da chave está errado.');
    await expect(page.locator('#np-exp-0')).toHaveAttribute('open', '');   // redesenhar a tabela não fecha a área
    await page.locator('#np-exp-0-1-nre').fill('5');
    await expect(erros(page)).toContainText('Item 1, exportação 2: informe o registro de exportação (nRE), a chave de acesso e a quantidade exportada juntos, ou deixe os três em branco.');
    await page.locator('#np-exp-0-0-chnfe').fill(CH_OK);
    await expect(erros(page)).not.toContainText('exportação 1:');
    await page.locator('#np-exp-0-1-rem').click();
    await expect(page.locator('#np-exp-0-1-nre')).toHaveCount(0);
    await expect(erros(page)).not.toContainText('Item 1, exportação');
    // exportação indireta também em item de venda interna
    await page.locator('#np-d-exterior').uncheck();
    await page.locator('#np-cfop-0').fill('5501');
    await expect(page.locator('#np-exp-0-0-nre')).toHaveValue('123456789012');
    await page.locator('#np-exp-0-0-chnfe').fill(CH_RUIM);
    await expect(erros(page)).toContainText('Item 1, exportação 1: o dígito verificador da chave está errado.');
});

test('exportação: envio e XML', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 28001, { ext: true });
    await page.locator('#np-op-indpres').selectOption('1');
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-cfop-0').fill(CFOP7);
    await page.locator('#np-op-exp-uf').selectOption('SP');
    await page.locator('#np-op-exp-loc').fill('Santos');
    await page.locator('#np-op-exp-desp').fill('Porto de Santos');
    await page.locator('#np-exp-0 > summary').click();
    await page.locator('#np-exp-0-add').click();
    await page.locator('#np-exp-0-0-ndraw').fill('20260001');
    await page.locator('#np-exp-0-0-nre').fill('123456789012');
    await page.locator('#np-exp-0-0-chnfe').fill(CH_OK);
    await page.locator('#np-exp-0-0-qexport').fill('1.5');
    await expect(erros(page)).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<idDest>3</idDest>');
    expect(xml).toContain('<idEstrangeiro>AB12345</idEstrangeiro>');
    expect(xml).toContain('<UF>EX</UF>');
    expect(xml).toContain('<cMun>9999999</cMun>');
    expect(xml).toContain('<cPais>' + PAIS.codigo + '</cPais>');
    expect(xml).toContain('<xPais>');
    expect(xml.indexOf('<exporta>')).toBeGreaterThan(xml.indexOf('</infAdic>'));
    expect(xml).toContain('<exporta><UFSaidaPais>SP</UFSaidaPais><xLocExporta>Santos</xLocExporta><xLocDespacho>Porto de Santos</xLocDespacho></exporta>');
    expect(xml).toContain('<detExport><nDraw>20260001</nDraw><exportInd><nRE>123456789012</nRE><chNFe>' + CH_OK + '</chNFe><qExport>1.5000</qExport></exportInd></detExport>');
    const enderDest = xml.slice(xml.indexOf('<enderDest>'), xml.indexOf('</enderDest>'));
    expect(enderDest).not.toContain('<CEP>');
    await noXsd(xml, chaveDe(xml));
    const t = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped')).find(p => p.id === 28001).nfe_tentativas[0]);
    expect(t.operacao.exterior).toEqual({ cPais: PAIS.codigo, idEstrangeiro: 'AB12345' });
    expect(t.operacao.exporta).toEqual({ UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: 'Porto de Santos' });
    expect(t.det_export['0:cortina'][0].nRE).toBe('123456789012');
});
