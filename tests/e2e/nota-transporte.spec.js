// NF-e parte 4b: transporte e despesas na tela da nota (rateio de frete editavel por item, transportadora com CNPJ alfanumerico, veiculo e reboques,
// modalidade 9 com frete, volumes no DANFE). Sem rede real: ViaCEP/BrasilAPI e a SEFAZ sao interceptados (page.route). Relogio fixo em 22/12/2026.
// "Vagao junto com veiculo" nao e produzivel pela tela (np-tipo-veic e exclusivo): a regra e coberta em tests/nota-transporte-core.test.js e tests/nfe-xml-core.test.js.
// Codigos fiscais: so dados de teste.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();
const { noXsd } = require(path.join(process.env.TESTDIR || __dirname, '../nfe-xsd-ajuda.js'));

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 22, 10, 0, 0);
const SHA = 'abc123';
const PID = 27501;

// tres itens avulsos iguais (R$ 100,00 cada, materiais m1..m3): cliente do Parana (mesma UF da empresa)
const PEDIDOS = [
    { id: PID, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', financeiro_gerado: true, valor: 300, maoObra: 0, desconto_valor: 0, amb: '', ambientes: [],
        itens: [1, 2, 3].map(n => ({ materialId: 'm' + n, quantidade: 1, subtotal: 100 })) }];
const CLIENTES = [{ id: 2, nome: 'Joao do Parana', cpf: '529.982.247-25', rua: 'Rua B', numero: '20', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR', cep: '80020-310' }];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

function produtos() {
    const itens = [1, 2, 3].map(n => {
        const it = PF.normalizarItem({ id: 'av:' + n, tipo: 'avulso', nome: 'Trilho ' + n, descricao: 'Trilho de aluminio ' + n, unidade: 'UN', ncm: '63039200', origem: '0', material_id: 'm' + n,
            cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
        return completarItem(it, { difal: true });
    });
    const estado = { itens };
    return { itens: itens.map(it => PF.conferir(it, 'Contador', new Date(2026, 11, 22), estado, 'simples')) };
}
const EMPRESA = () => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'simples',
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: produtos(),
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
        trib: { ind_pres: '1', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } } });

// ---------- SEFAZ falsa ----------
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
async function abrirJanelaNota(page) {
    await page.locator('button[aria-label="Ações do pedido #' + PID + '"]').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
}
async function abrirNota(page) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: 'PR', ibge: '4106902' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS, sc_cli: CLIENTES, sc_empresa: EMPRESA() });
    await semearCertificado(page);
    await page.goto(BASE + '/pedidos.html');
    await abrirJanelaNota(page);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('');
    await page.locator('#np-tpag').selectOption('01');
}
const bloco = (page, id) => page.locator('#' + id + ' > summary').click();
const enviar = async page => { await page.locator('#np-enviar-nfe').click(); await expect(page.locator('#np-resultado-ok')).toBeVisible(); };
const confereItens = async (page, campo, esperado) => { for (let i = 0; i < esperado.length; i++) await expect(page.locator('#np-di-' + campo + '-' + i)).toHaveValue(esperado[i]); };
const numeros = xml => [...xml.split('<ICMSTot>')[0].matchAll(/<vFrete>([\d.]+)<\/vFrete>/g)].map(m => m[1]);   // so os itens (det)
const totalFrete = xml => (/<ICMSTot>.*?<vFrete>([\d.]+)<\/vFrete>/s.exec(xml) || [])[1];

test('frete rateado, editado por item, redistribuido pelo cabeçalho e enviado', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-vfrete').fill('100,00');
    await page.locator('#np-ver-itens').click();
    await confereItens(page, 'frete', ['33,34', '33,33', '33,33']);
    await expect(page.locator('#np-soma-itens')).toContainText('Frete R$ 100,00');
    await expect(page.locator('#np-totais')).toContainText('Frete R$ 100,00');
    // editar o item 1: o cabeçalho vira a soma dos itens e o total acompanha
    await page.locator('#np-di-frete-0').fill('40,00');
    await expect(page.locator('#np-vfrete')).toHaveValue('106,66');
    await expect(page.locator('#np-soma-itens')).toContainText('Frete R$ 106,66');
    await expect(page.locator('#np-totais')).toContainText('Frete R$ 106,66');
    await expect(page.locator('#np-di-frete-1')).toHaveValue('33,33');
    // editar o cabeçalho depois: redistribui e descarta a edição por item
    await page.locator('#np-vfrete').fill('50,00');
    await confereItens(page, 'frete', ['16,67', '16,67', '16,66']);   // maior resto sobre pesos iguais; a edição de 40,00 foi descartada
    await expect(page.locator('#np-soma-itens')).toContainText('Frete R$ 50,00');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect(numeros(xml)).toEqual(['16.67', '16.67', '16.66']);
    expect(totalFrete(xml)).toBe('50.00');
    expect(xml).toContain('<vNF>350.00</vNF>');
    await noXsd(xml, chaveDe(xml));
});

test('o item editado sem nenhum frete no cabeçalho vira o frete da nota (soma) e vai ao XML', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-ver-itens').click();
    await page.locator('#np-di-frete-2').fill('7,5');
    await expect(page.locator('#np-vfrete')).toHaveValue('7,50');
    await enviar(page);
    const v = numeros(sefaz.xmls[0]);
    expect(v).toEqual(['7.50']);   // so o item 3 tem frete
    expect(totalFrete(sefaz.xmls[0])).toBe('7.50');
});

test('transportadora com CNPJ alfanumérico: máscara, DV errado bloqueia, XML com o CNPJ', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-modfrete').selectOption('1');
    await bloco(page, 'np-tr-transportadora');
    await page.locator('#np-tr-doc').pressSequentially('12.abc.345/01de-36');
    await expect(page.locator('#np-tr-doc')).toHaveValue('12.ABC.345/01DE-36');
    await expect(page.locator('#np-erros')).toContainText('Transporte: transportadora: CNPJ inválido — confira os caracteres. (rejeição 542)');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-tr-doc').fill('');
    await page.locator('#np-tr-doc').pressSequentially('12.abc.345/01de-35');
    await expect(page.locator('#np-tr-doc')).toHaveValue('12.ABC.345/01DE-35');
    await page.locator('#np-tr-nome').fill('Transportes Rapido Ltda');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<transporta><CNPJ>12ABC34501DE35</CNPJ>');
    // a tentativa guardada no pedido traz o frete normalizado (modalidade e transportadora)
    const ped = (await page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped')))).find(p => p.id === PID);
    expect(ped.nfe_tentativas).toHaveLength(1);
    expect(ped.nfe_tentativas[0].frete).toMatchObject({ modFrete: '1', transporta: { doc: '12ABC34501DE35', xNome: 'Transportes Rapido Ltda' } });
    await noXsd(xml, chaveDe(xml));
});

test('veículo com cinco reboques: placa normalizada, o sexto não existe, XML com veicTransp e 5 reboque', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-modfrete').selectOption('1');
    await bloco(page, 'np-tr-veiculo');
    await page.locator('#np-vc-placa').fill('abc-1d23');
    await expect(page.locator('#np-vc-placa')).toHaveValue('ABC1D23');
    await page.locator('#np-vc-uf').fill('PR');
    for (let i = 0; i < 5; i++) {
        await page.locator('#np-rb-add').click();
        await page.locator('#np-rb-' + i + '-placa').fill('rbq-0a' + i + '1');
        await page.locator('#np-rb-' + i + '-uf').fill('PR');
    }
    await expect(page.locator('#np-rb-add')).toHaveCount(0);   // no máximo 5
    await expect(page.locator('#np-rb-4-placa')).toHaveValue('RBQ0A41');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<veicTransp><placa>ABC1D23</placa><UF>PR</UF></veicTransp>');
    expect((xml.match(/<reboque>/g) || []).length).toBe(5);
    await noXsd(xml, chaveDe(xml));
});

test('modalidade 9 com frete mostra o aviso e não bloqueia a emissão', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-modfrete').selectOption('9');
    await page.locator('#np-vfrete').fill('10,00');
    await expect(page.locator('#np-avisos')).toContainText('há frete, seguro ou outras despesas com a modalidade 9');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await enviar(page);
    expect(sefaz.xmls.length).toBe(1);
});

test('DANFE do que foi emitido mostra transportadora, placa e volumes somados', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-modfrete').selectOption('1');
    await bloco(page, 'np-tr-transportadora');
    await page.locator('#np-tr-nome').fill('Transportes Rapido Ltda');
    await page.locator('#np-tr-doc').fill('11222333000181');
    await bloco(page, 'np-tr-veiculo');
    await page.locator('#np-vc-placa').fill('ABC1D23');
    await page.locator('#np-vc-uf').fill('PR');
    await bloco(page, 'np-tr-volumes');
    const vols = [['2', '5,5'], ['3', '7']];
    for (let i = 0; i < vols.length; i++) {
        await page.locator('#np-vol-add').click();
        await page.locator('#np-vol-' + i + '-qvol').fill(vols[i][0]);
        await page.locator('#np-vol-' + i + '-esp').fill('CAIXA');
        await page.locator('#np-vol-' + i + '-pesob').fill(vols[i][1]);
    }
    await expect(page.locator('#np-vol-0-dica')).toHaveText('Use vírgula para os decimais: 1234,500');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await enviar(page);
    expect(sefaz.xmls[0]).toContain('<vol><qVol>2</qVol><esp>CAIXA</esp><pesoB>5.500</pesoB></vol><vol><qVol>3</qVol><esp>CAIXA</esp><pesoB>7.000</pesoB></vol>');
    await page.evaluate(() => { _nfFechar('nota-pedido'); _nfFechar('nfse-hist'); });
    await abrirJanelaNota(page);
    await page.locator('#nfse-hist .nfe-danfe').click();
    const papel = page.locator('#doc-modal-paper');
    await expect(papel).toBeVisible();
    await expect(papel).toContainText('Transportes Rapido Ltda');
    await expect(papel).toContainText('Placa do veículo');
    await expect(papel).toContainText('ABC1D23');
    await expect(papel).toContainText('5 CAIXA');
    await expect(papel).toContainText('Bruto 12,500 kg');
});
