// Valores da reforma tributaria por item na janela "Emitir nota fiscal" (NF-e parte 3c1): estorno, transferencia, ajuste de competencia e
// credito presumido da ZFM. Sem rede: ViaCEP/BrasilAPI e a SEFAZ sao interceptados. Os codigos abaixo sao so dados de teste, nao recomendacao fiscal.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { noXsd } = require(path.join(process.env.TESTDIR || __dirname, '../nfe-xsd-ajuda.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const pers = (nome, v) => ({ id: 9, amb: nome, produto_tipo: 'persiana', calculado: true, abertura: 'A', local_instalacao: 'Parede', largura: 1.2, altura: 1.5, tecidos: [], total_material: v,
    persiana: { persianaId: 51, referencia: 'ROL-1', nome: 'ROLO BLACKOUT', cor: '', modelo: 'ROLO', abertura: 'A', local_instalacao: 'Parede', largura: 1.2, altura: 1.5, quantidade: 1, observacoes: '', area_minima: 1, area_real: 1.8, area_faturavel: 1.8, preco_m2: 60, valor_unit: v, total: v } });
const PEDIDOS = [
    { id: 29001, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 100, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 100)], itens: [] },
    { id: 29002, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 300, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 200), pers('Quarto', 100)], itens: [] },
    { id: 29003, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 300, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 100), amb('Quarto', 200)], itens: [] },
];
const CLIENTES = [{ id: 2, nome: 'Joao do Parana', cpf: '529.982.247-25', rua: 'Rua B', numero: '20', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR', cep: '80020-310' }];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

// ibs: { cst, cc, zfm? } do produto; Regime Normal (CRT 3), ICMS 40 (isenta) para nao pedir mais nada
function produto(id, tipo, nome, ibs) {
    const base = { id, tipo, nome, descricao: nome, unidade: 'UN', ncm: '63039200', origem: '0', cfop_interno: '5102', cfop_externo: '6102', icms_cod: '40', pis_cst: '49', cofins_cst: '49',
        ibscbs_cst: ibs.cst, cclasstrib: ibs.cc };
    if (tipo === 'persiana') base.chave = 'ROLO';
    const it = PF.normalizarItem(base);
    if (ibs.zfm) it.ibscbs.zfm_tp = ibs.zfm;
    return it;
}
function produtos(cortina, persiana) {
    const lista = [produto('cortina', 'cortina', 'Cortina sob medida', cortina)];
    if (persiana) lista.push(produto('pers:ROLO', 'persiana', 'Persiana Rolo', persiana));
    const estado = { itens: lista };
    return { itens: lista.map(it => PF.conferir(completarItem(it), 'Contador', new Date(2026, 11, 17), estado, 'normal')) };
}
const EMPRESA = (cortina, persiana) => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'normal',
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: produtos(cortina, persiana),
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
        trib: { ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' } } });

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
async function abrir(page, id, cortina, persiana) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'Curitiba', uf: 'PR', ibge: '4106902' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS, sc_cli: CLIENTES, sc_empresa: EMPRESA(cortina, persiana) });
    await semearCertificado(page);
    await page.goto(BASE + '/pedidos.html');
    await page.locator(`button[aria-label="Ações do pedido #${id}"]`).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await page.locator('#np-op-indpres').selectOption('1');
    await page.locator('#np-tpag').selectOption('17');
}
const erros = page => page.locator('#np-erros');
const preencher = async (page, campos) => { for (const [id, v] of Object.entries(campos)) await page.locator('#np-ibs-' + id).fill(v); };
const lerPed = (page, id) => page.evaluate(i => JSON.parse(localStorage.getItem('sc_ped')).find(p => p.id === i), id);

const C000 = { cst: '000', cc: '000001' };
const C811 = { cst: '811', cc: '811001' };
const C410 = { cst: '410', cc: '410030' };
const AJ_COMP = 'Item 1: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe a competência da apuração (competApur).';
const AJ_VIBS = 'Item 1: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe o valor do IBS do ajuste (vIBS).';
const AJ_VCBS = 'Item 1: ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe o valor da CBS do ajuste (vCBS).';

test('reforma: item sem grupo não mostra a área', async ({ page }) => {
    await abrir(page, 29001, C000);
    await expect(page.locator('#np-linhas')).toBeVisible();
    await expect(page.locator('#np-ibs-0')).toHaveCount(0);
});

test('reforma: 811 pede competência e valores', async ({ page }) => {
    await abrir(page, 29001, C811);
    await expect(page.locator('#np-ibs-0')).toBeVisible();
    await expect(erros(page)).toContainText(AJ_COMP);
    await expect(erros(page)).toContainText(AJ_VIBS);
    await expect(erros(page)).toContainText(AJ_VCBS);
    await preencher(page, { '0-aj-comp': '2026-11', '0-aj-vibs': '100,00', '0-aj-vcbs': '0' });
    await expect(page.locator('#np-nfe-corpo')).not.toContainText('Item 1: ajuste');
    await expect(page.locator('#np-ibs-0-aj-comp')).toHaveValue('2026-11');   // o redesenho da tabela guarda o texto digitado
});

test('reforma: valor inválido e competência inválida', async ({ page }) => {
    await abrir(page, 29001, C811);
    await preencher(page, { '0-aj-comp': '2024-12', '0-aj-vibs': 'abc', '0-aj-vcbs': '-1' });
    await expect(erros(page)).toContainText('Item 1: ajuste de competência (gAjusteCompet): a competência da apuração (competApur) deve ser AAAA-MM, de 2025-01 em diante.');
    await expect(erros(page)).toContainText('Item 1: ajuste de competência (gAjusteCompet): o valor do IBS do ajuste (vIBS) deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.');
    await expect(erros(page)).toContainText('Item 1: ajuste de competência (gAjusteCompet): o valor da CBS do ajuste (vCBS) deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.');
});

test('reforma: estorno 410030 com dPerda posterior à data da nota', async ({ page }) => {
    await abrir(page, 29001, C410);
    await expect(page.locator('#np-ibs-0')).toBeVisible();
    await preencher(page, { '0-est-vibs': '1,00', '0-est-vcbs': '0,50', '0-est-dperda': '2026-12-18' });
    await expect(erros(page)).toContainText('Item 1: estorno de crédito (gEstornoCred): a data da perda (dPerda) não pode ser posterior à data da nota (17/12/2026).');
    await page.locator('#np-ibs-0-est-dperda').fill('2026-12-17');
    await expect(page.locator('#np-nfe-corpo')).toContainText('Nada bloqueia a NF-e.');
});

test('reforma: Enviar NF-e segue desabilitado enquanto houver erro', async ({ page }) => {
    await abrir(page, 29001, C811);
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await preencher(page, { '0-aj-comp': '2026-11', '0-aj-vibs': '100,00' });
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await preencher(page, { '0-aj-vcbs': '0' });
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-ibs-0-aj-vibs').fill('x');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
});

test('reforma: valor digitado que sobra continua visível e bloqueia até apagar', async ({ page }) => {
    await abrir(page, 29001, C811);
    await preencher(page, { '0-aj-comp': '2026-11', '0-aj-vibs': '1', '0-aj-vcbs': '1' });
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.evaluate(() => {   // o produto passa a CST 000: a area some da tabela do produto, mas os valores digitados continuam na linha
        const e = JSON.parse(localStorage.getItem('sc_empresa'));
        const c = e.produtos_fiscais.itens.find(i => i.id === 'cortina');
        c.ibscbs.cst = '000'; c.ibscbs.cclasstrib = '000001';
        localStorage.setItem('sc_empresa', JSON.stringify(e));
    });
    await page.locator('#np-cfop-0').fill('5102');   // forca o redesenho
    await page.locator('#np-cfop-0').blur();
    await expect(page.locator('#np-ibs-0')).toBeVisible();
    await expect(erros(page)).toContainText('Item 1: ajuste de competência (gAjusteCompet): este item não pede este grupo (CST 000, cClassTrib 000001); apague os valores.');
    await preencher(page, { '0-aj-comp': '', '0-aj-vibs': '', '0-aj-vcbs': '' });
    await expect(page.locator('#np-ibs-0')).toHaveCount(0);
});

test('reforma: envio e XML (estorno em 200054 e ajuste em 811)', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 29002, { cst: '200', cc: '200054' }, C811);
    await expect(page.locator('#np-ibs-0')).toBeVisible();
    await expect(page.locator('#np-ibs-1')).toBeVisible();
    await expect(page.locator('#np-ibs-0-est-vibs')).toBeVisible();
    await expect(page.locator('#np-ibs-1-aj-comp')).toBeVisible();
    await preencher(page, { '0-est-vibs': '1,50', '0-est-vcbs': '0,25', '1-aj-comp': '2026-11', '1-aj-vibs': '100,00', '1-aj-vcbs': '0' });
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<gEstornoCred><vIBSEstCred>1.50</vIBSEstCred><vCBSEstCred>0.25</vCBSEstCred></gEstornoCred>');
    expect(xml).toContain('<gAjusteCompet><competApur>2026-11</competApur><vIBS>100.00</vIBS><vCBS>0.00</vCBS></gAjusteCompet>');
    const tot = xml.slice(xml.indexOf('<IBSCBSTot>'), xml.indexOf('</IBSCBSTot>'));
    expect(tot).toContain('<gEstornoCred><vIBSEstCred>1.50</vIBSEstCred><vCBSEstCred>0.25</vCBSEstCred></gEstornoCred>');
    expect(tot.indexOf('<gEstornoCred>')).toBeGreaterThan(tot.indexOf('</gCBS>'));
    await noXsd(xml, chaveDe(xml));
    const t = (await lerPed(page, 29002)).nfe_tentativas[0];
    expect(Object.keys(t.ibs_item).sort()).toEqual(['0:cortina', '1:pers:ROLO']);
    expect(t.ibs_item['0:cortina'].estorno).toEqual({ vIBS: '1,50', vCBS: '0,25', dPerda: '' });
    expect(t.ibs_item['1:pers:ROLO'].ajuste).toEqual({ competApur: '2026-11', vIBS: '100,00', vCBS: '0' });
});

test('reforma: 810 leva a classificação do produto', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 29001, { cst: '810', cc: '810001', zfm: '1' });
    await expect(page.locator('#np-ibs-0-zfm-comp')).toBeVisible();
    await preencher(page, { '0-zfm-comp': '2026-11', '0-zfm-v': '12,34' });
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<gCredPresIBSZFM><competApur>2026-11</competApur><tpCredPresIBSZFM>1</tpCredPresIBSZFM><vCredPresIBSZFM>12.34</vCredPresIBSZFM></gCredPresIBSZFM>');
    await noXsd(xml, chaveDe(xml));
});

test('reforma: dois itens do mesmo produto levam valores diferentes e o total soma', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 29003, C410);
    await preencher(page, { '0-est-vibs': '0', '0-est-vcbs': '0', '1-est-vibs': '10,00', '1-est-vcbs': '5,00' });
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    const dets = xml.split('<det ').slice(1);
    expect(dets.length).toBe(2);
    expect(dets[0]).toContain('<gEstornoCred><vIBSEstCred>0.00</vIBSEstCred><vCBSEstCred>0.00</vCBSEstCred></gEstornoCred>');
    expect(dets[1]).toContain('<gEstornoCred><vIBSEstCred>10.00</vIBSEstCred><vCBSEstCred>5.00</vCBSEstCred></gEstornoCred>');
    const tot = xml.slice(xml.indexOf('<IBSCBSTot>'), xml.indexOf('</IBSCBSTot>'));
    expect(tot).toContain('<gEstornoCred><vIBSEstCred>10.00</vIBSEstCred><vCBSEstCred>5.00</vCBSEstCred></gEstornoCred>');
    await noXsd(xml, chaveDe(xml));
});

// devolucao parcial: a coluna Reforma (IBS/CBS) da tabela da devolucao, o numero do item original e a poda das linhas desmarcadas
test('reforma: devolução mostra a coluna, usa o item da original e não guarda linha desmarcada', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 29003, C410);
    await preencher(page, { '0-est-vibs': '0', '0-est-vcbs': '0', '1-est-vibs': '10,00', '1-est-vcbs': '5,00' });
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await page.locator('button[aria-label="Ações do pedido #29003"]').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await page.locator('#nfse-hist .nfe-linha', { hasText: 'Venda' }).locator('.nfe-devolucao').click();
    await expect(page.locator('#np-linhas')).toBeVisible();
    await expect(page.locator('#np-linhas th', { hasText: 'Reforma (IBS/CBS)' })).toBeVisible();
    await expect(page.locator('#np-ibs-0')).toHaveCount(0);   // linha ainda não escolhida: célula vazia
    await page.locator('#np-op-natop').fill('Devolução de venda');
    await page.locator('#np-op-indpres').selectOption('0');
    await page.locator('#np-tpag').selectOption('90');   // devolucao: forma 90 (rejeicao 871)
    await page.locator('#np-dev-qtd-0').fill('1');
    await page.locator('#np-dev-qtd-1').fill('1');
    await page.locator('#np-cfop-0').fill('1202');
    await page.locator('#np-cfop-1').fill('1202');
    await expect(page.locator('#np-ibs-0')).toBeVisible();
    await expect(page.locator('#np-ibs-1')).toBeVisible();
    await expect(erros(page)).toContainText('Item 2: estorno de crédito (gEstornoCred)');
    await preencher(page, { '0-est-vibs': '1', '0-est-vcbs': '1', '1-est-vibs': '2', '1-est-vcbs': '2' });
    await expect(page.locator('#np-ibs-1-est-vibs')).toHaveValue('2');
    await page.locator('#np-dev-sel-1').uncheck();   // desmarca a linha 2: os valores digitados nela saem da nota e da tentativa
    await expect(page.locator('#np-ibs-1')).toHaveCount(0);
    await expect(erros(page)).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    expect(sefaz.xmls.length).toBe(2);
    const tent = (await lerPed(page, 29003)).nfe_tentativas;
    expect(Object.keys(tent[1].ibs_item)).toEqual(['0:cortina']);
    expect(tent[1].ibs_item['0:cortina'].estorno.vIBS).toBe('1');
});
