// Outros grupos da reforma por item na janela "Emitir nota fiscal" (NF-e parte 3c2b): gDevTrib, gRedBC, indBemMovelUsado, indTransicao408 e gALCZFMCBS.
// Sem rede: ViaCEP/BrasilAPI e a SEFAZ sao interceptados. Os codigos abaixo sao so dados de teste, nao recomendacao fiscal.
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
const C410 = { cst: '410', cc: '410003' };
const ver = (page, s) => page.locator('#np-ibs-0-' + s);
const abrirBloco = async page => { await page.locator('#np-ibs-0-outros > summary').click(); await expect(page.locator('#np-ibs-0-outros')).toHaveJSProperty('open', true); };
const MSG_DEVUF_V = 'Item 1: devolução de tributo do IBS estadual (gDevTrib): informe o valor devolvido (vDevTrib).';
const MSG_RED = 'Item 1: a redução da base (gRedBC) só vale com o indicador de bem móvel usado 2 ou 3.';
const MSG_PCT = 'Item 1: devolução de tributo do IBS estadual (gDevTrib): o percentual devolvido (pDevTrib) deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).';
const MSG_NAOGERA = 'Item 1: este item não gera o grupo gIBSCBS do IBS/CBS; apague a devolução de tributo da CBS (gDevTrib).';

test('outros grupos: bloco recolhido e nada preenchido', async ({ page }) => {
    await abrir(page, 29001, C000);
    await expect(page.locator('#np-linhas')).toBeVisible();
    await expect(page.locator('#np-ibs-0')).toHaveCount(0);   // este item não pede grupo da 3c1
    const bloco = page.locator('#np-ibs-0-outros');
    await expect(bloco).toHaveCount(1);
    await expect(bloco).toHaveJSProperty('open', false);
    await expect(bloco.locator('summary')).toHaveText('Outros grupos da reforma (opcional)');
    await abrirBloco(page);
    for (const s of ['duf-p', 'duf-v', 'dmun-p', 'dmun-v', 'dcbs-p', 'dcbs-v', 'red-vibs', 'red-vcbs', 'zfmcbs-proc', 'zfmcbs-p', 'zfmcbs-v']) await expect(ver(page, s)).toHaveValue('');
    await expect(ver(page, 'bem')).toHaveValue('');
    await expect(ver(page, 'bem').locator('option:checked')).toHaveText('Não informar');
    await expect(ver(page, 'zfmcbs-tp')).toHaveValue('');
    await expect(ver(page, 'zfmcbs-tp').locator('option:checked')).toHaveText('Não informar');
    await expect(ver(page, 'trans')).not.toBeChecked();
    await expect(bloco).toContainText('não é a nota de devolução de mercadoria');
    await expect(erros(page)).toHaveCount(0);
});

test('outros grupos: rótulos oficiais', async ({ page }) => {
    await abrir(page, 29001, C000);
    await abrirBloco(page);
    const bem = ver(page, 'bem').locator('option');
    await expect(bem).toHaveCount(4);
    await expect(bem.nth(1)).toHaveText(/^1 — Aquisição ou revenda de Bem Móvel Usado/);
    await expect(ver(page, 'zfmcbs-tp').locator('option')).toHaveCount(3);
    await expect(page.locator('#np-ibs-0-outros')).toContainText('CBS: fornecimento do art. 408 (indTransicao408)');
    await expect(page.locator('#np-ibs-0-outros')).toContainText('Tipo de aplicação da alíquota zero da CBS (tpALCZFMCBS)');
});

test('outros grupos: erros exatos com o número do item', async ({ page }) => {
    await abrir(page, 29001, C000);
    await abrirBloco(page);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await ver(page, 'duf-p').fill('7,5');
    await expect(erros(page)).toContainText(MSG_DEVUF_V);
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await ver(page, 'red-vibs').fill('1,00');
    await expect(erros(page)).toContainText(MSG_RED);
    await ver(page, 'duf-p').fill('1000');
    await expect(erros(page)).toContainText(MSG_PCT);
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    for (const s of ['duf-p', 'red-vibs']) await ver(page, s).fill('');
    await expect(erros(page)).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
});

test('outros grupos: item que não gera gIBSCBS', async ({ page }) => {
    await abrir(page, 29001, C410);
    await abrirBloco(page);
    await ver(page, 'dcbs-v').fill('1,00');
    await expect(erros(page)).toContainText(MSG_NAOGERA);
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await ver(page, 'dcbs-v').fill('');
    await expect(erros(page)).toHaveCount(0);
});

test('outros grupos: o bloco reabre com dados', async ({ page }) => {
    await abrir(page, 29001, C000);
    await abrirBloco(page);
    await ver(page, 'duf-v').fill('12,34');
    await ver(page, 'bem').selectOption('2');
    await ver(page, 'trans').check();
    await ver(page, 'zfmcbs-tp').selectOption('1');
    await page.locator('#np-cfop-0').fill('5101');   // redesenha a tabela
    await page.locator('#np-cfop-0').blur();
    await expect(page.locator('#np-ibs-0-outros')).toHaveJSProperty('open', true);
    await expect(ver(page, 'duf-v')).toHaveValue('12,34');
    await expect(ver(page, 'bem')).toHaveValue('2');
    await expect(ver(page, 'trans')).toBeChecked();
    await expect(ver(page, 'zfmcbs-tp')).toHaveValue('1');
    await ver(page, 'trans').uncheck();
    await expect(ver(page, 'trans')).not.toBeChecked();
});

test('outros grupos: linha sem produto fiscal não mostra o bloco', async ({ page }) => {
    await abrir(page, 29002, C000);   // a persiana não tem produto fiscal cadastrado
    await expect(page.locator('#np-linhas')).toBeVisible();
    await expect(page.locator('#np-ibs-0-outros')).toHaveCount(1);
    await expect(page.locator('#np-ibs-1-outros')).toHaveCount(0);
});

test('outros grupos: a abertura por haver dados não fica gravada', async ({ page }) => {
    await abrir(page, 29001, C000);
    await abrirBloco(page);
    await ver(page, 'duf-v').fill('12,34');
    await page.locator('#np-ibs-0-outros > summary').click();   // o usuário recolhe
    await expect(page.locator('#np-ibs-0-outros')).toHaveJSProperty('open', false);
    await page.locator('#np-cfop-0').fill('5101'); await page.locator('#np-cfop-0').blur();   // redesenha: reabre por haver dados
    await expect(page.locator('#np-ibs-0-outros')).toHaveJSProperty('open', true);
    await ver(page, 'duf-v').fill('');
    await page.locator('#np-cfop-0').fill('5102'); await page.locator('#np-cfop-0').blur();   // redesenha sem dados
    await expect(page.locator('#np-ibs-0-outros')).toHaveJSProperty('open', false);
});

test('envio com todos os grupos', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 29001, C000);
    await abrirBloco(page);
    await preencher(page, { '0-duf-p': '7,5', '0-duf-v': '12,34', '0-dmun-p': '1', '0-dmun-v': '2,00', '0-dcbs-v': '3', '0-red-vibs': '1,00', '0-red-vcbs': '0,50',
        '0-zfmcbs-proc': '12345678', '0-zfmcbs-p': '6,5', '0-zfmcbs-v': '10,00' });
    await ver(page, 'bem').selectOption('2');
    await ver(page, 'trans').check();
    await ver(page, 'zfmcbs-tp').selectOption('1');
    await expect(erros(page)).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    const det = xml.slice(xml.indexOf('<det '), xml.indexOf('</det>'));
    expect(det.indexOf('<gRedBC>')).toBeGreaterThan(det.indexOf('<vBC>'));
    expect(det.indexOf('<gRedBC>')).toBeLessThan(det.indexOf('<gIBSUF>'));
    expect(det.match(/<gDevTrib>/g).length).toBe(3);
    expect(det).toContain('<gDevTrib><pDevTrib>7.5000</pDevTrib><vDevTrib>12.34</vDevTrib></gDevTrib>');
    expect(det).toContain('<gDevTrib><vDevTrib>3.00</vDevTrib></gDevTrib>');
    expect(det).toContain('<gRedBC><vRedBCIBS>1.00</vRedBCIBS><vRedBCCBS>0.50</vRedBCCBS></gRedBC>');
    expect(det.indexOf('<indTransicao408>1</indTransicao408>')).toBeGreaterThan(det.indexOf('<pCBS>'));
    expect(det.indexOf('<gALCZFMCBS>')).toBeLessThan(det.indexOf('<vCBS>'));
    expect(det).toContain('<tpALCZFMCBS>1</tpALCZFMCBS>');
    expect(det).toContain('<indBemMovelUsado>2</indBemMovelUsado>');
    const prod = det.slice(det.indexOf('<prod>'), det.indexOf('</prod>'));
    expect(prod).toContain('<indBemMovelUsado>2</indBemMovelUsado>');
    const tot = xml.slice(xml.indexOf('<IBSCBSTot>'), xml.indexOf('</IBSCBSTot>'));
    expect(tot).toContain('<gIBSUF><vDif>0.00</vDif><vDevTrib>12.34</vDevTrib>');
    expect(tot).toContain('<gIBSMun><vDif>0.00</vDif><vDevTrib>2.00</vDevTrib>');
    expect(tot).toContain('<gCBS><vDif>0.00</vDif><vDevTrib>3.00</vDevTrib>');
    await noXsd(xml, chaveDe(xml));
    const t = (await lerPed(page, 29001)).nfe_tentativas[0];
    const reg = t.ibs_item['0:cortina'];
    expect(reg.devUF).toEqual({ pDevTrib: '7,5', vDevTrib: '12,34' });
    expect(reg.devMun).toEqual({ pDevTrib: '1', vDevTrib: '2,00' });
    expect(reg.devCBS).toEqual({ pDevTrib: '', vDevTrib: '3' });
    expect(reg.redBC).toEqual({ vRedBCIBS: '1,00', vRedBCCBS: '0,50' });
    expect(reg.zfmCBS).toEqual({ tpALCZFMCBS: '1', nProcSuframa: '12345678', pAliqEfetRegCBS: '6,5', vTribRegCBS: '10,00' });
    expect(reg.bemUsado).toEqual({ indBemMovelUsado: '2' });
    expect(reg.transicao).toEqual({ indTransicao408: '1' });
});

test('envio sem os grupos novos', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 29001, C000);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    for (const tag of ['gDevTrib', 'gRedBC', 'indTransicao408', 'gALCZFMCBS', 'indBemMovelUsado']) expect(xml).not.toContain('<' + tag + '>');
    await noXsd(xml, chaveDe(xml));
    const t = (await lerPed(page, 29001)).nfe_tentativas[0];
    expect(t.ibs_item).toBeUndefined();
});

test('Simples sem a opção com bem móvel usado', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, 29001, C000);
    const simples = EMPRESA(C000);
    simples.regime = 'simples';
    const it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    simples.produtos_fiscais = { itens: [PF.conferir(completarItem(it), 'Contador', new Date(2026, 11, 17), { itens: [it] }, 'simples')] };
    await page.evaluate(e => localStorage.setItem('sc_empresa', JSON.stringify(e)), simples);
    await page.locator('#np-cfop-0').fill('5101');
    await page.locator('#np-cfop-0').blur();
    await abrirBloco(page);
    await ver(page, 'bem').selectOption('3');
    await expect(erros(page)).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(1);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<indBemMovelUsado>3</indBemMovelUsado>');
    expect(xml).not.toContain('<IBSCBS>');
    await noXsd(xml, chaveDe(xml));
});
