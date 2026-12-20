// NF-e eventos (etapa 3): inutilizar numeracao em Configuracao Fiscal > Configurar NF-e. Homologacao apenas.
// NADA e real: /api/nfe/* e /api/nfse/certificado* sao interceptados com page.route.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();   // tabelas fiscais no Node (PF.conferir valida os codigos)

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';
const JUST = 'Numeracao pulada por falha do sistema';
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = () => [{ id: 26602, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3000, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] }];
const CLIENTES = [{ id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' }];
function cortina() {
    let it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    it = PF.conferir(completarItem(it, { difal: true }), 'Contador', new Date(2026, 11, 17), { itens: [it] }, 'simples');
    return { itens: [it] };
}
const NFE = extra => Object.assign({ modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
    trib: { ind_pres: '1', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } }, extra || {});
const FISCAL = uf => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf, inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null }, dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const EMPRESA = (uf, nfe) => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95', cep: '80020310', logradouro: 'RUA XV',
    numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf, municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'simples', fiscal: FISCAL(uf),
    certificado: CERT, produtos_fiscais: cortina(), nfe: NFE(nfe) });
const FAIXA_ANTES = { serie: 1, inicio: 1, fim: 3, justificativa: 'Numeracao pulada antes', protocolo: '891260000000010', dh: '2026-12-10T10:00:00-03:00', xml_proc: '<procInutNFe/>', ambiente: 'homologacao' };

const homologada = corpo => ({ json: { ok: true, resultado: 'homologada', cStat: '102', xMotivo: 'Inutilizacao de numero homologado', protocolo: '891260000000077',
    dhRecbto: '2026-12-17T10:00:00-03:00', xml_proc: '<procInutNFe versao="4.00"><retInutNFe><infInut><nNFIni>' + /<nNFIni>(\d+)</.exec(corpo.xml)[1] + '</nNFIni></infInut></retInutNFe></procInutNFe>' } });
const desconhecido = () => ({ json: { ok: true, resultado: 'desconhecido', mensagem: 'A SEFAZ demorou demais para responder.', cStat: '', xMotivo: '', protocolo: '', xml_proc: null } });
const chaveDe = xml => (/Id="NFe(\w{44})"/.exec(xml) || [])[1];
const nfeProc = (xml, prot) => '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">' + xml
    + '<protNFe versao="4.00"><infProt><nProt>' + prot + '</nProt><cStat>100</cStat></infProt></protNFe></nfeProc>';
const autorizada = corpo => ({ json: { ok: true, resultado: 'autorizada', cStat: '100', xMotivo: 'Autorizado o uso da NF-e', protocolo: '135260000000001', dhRecbto: '2026-12-17T10:00:00-03:00',
    chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, xml_proc: nfeProc(corpo.xml, '135260000000001') } });

async function sefazFalsa(page, respostas) {
    const est = { chamadas: [] };
    respostas = respostas || {};
    await page.route('**/api/nfe/*', async route => {
        const rota = new URL(route.request().url()).pathname.split('/').pop();
        const corpo = JSON.parse(route.request().postData() || '{}');
        est.chamadas.push({ rota, corpo });
        const fila = respostas[rota];
        let fn = Array.isArray(fila) ? fila.shift() : fila;
        if (!fn) fn = rota === 'inutilizar' ? homologada : autorizada;
        const r = await fn(corpo);
        await route.fulfill({ status: r.status || 200, contentType: 'application/json', body: JSON.stringify(r.json) });
    });
    await page.route('**/api/nfse/certificado**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, carregado: true, sha256: SHA }) }));
    est.inutilizar = () => est.chamadas.filter(c => c.rota === 'inutilizar');
    return est;
}
async function semearCertificado(page) {
    await page.evaluate(async () => {
        await new Promise((ok, erro) => {
            const r = indexedDB.open('sctech_certificado', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('a1');
            r.onsuccess = () => {
                const t = r.result.transaction('a1', 'readwrite');
                t.objectStore('a1').put({ bytes: new Uint8Array([1, 2, 3, 4]).buffer, nome: 'teste.pfx', tamanho: 4, sha256: 'abc123', guardado_em: new Date().toISOString() }, 'atual');
                t.oncomplete = () => { r.result.close(); ok(); };
                t.onerror = () => erro(t.error);
            };
            r.onerror = () => erro(r.error);
        });
    });
}
async function preparar(page, pagina, empresa, extras) {
    await page.route('https://viacep.com.br/**', r => r.fulfill({ json: { cep: '13000000', logradouro: 'Rua', bairro: 'Centro', localidade: 'Campinas', uf: 'SP', ibge: '3509502' } }));
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_ped: PEDIDOS(), sc_cli: CLIENTES, sc_empresa: empresa }, extras || {}));
    await semearCertificado(page);
    await page.goto(BASE + pagina);
}
async function abrirNfe(page, empresa, extras) {
    await preparar(page, '/empresa.html#fiscal', empresa, extras);
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#fis-nfe')).toBeVisible();
}
async function preencher(page, ini, fim, just) {
    await page.locator('#inut-serie').fill('1');
    await page.locator('#inut-ini').fill(String(ini));
    await page.locator('#inut-fim').fill(String(fim));
    await page.locator('#inut-just').fill(just == null ? JUST : just);
}
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const resultado = page => page.locator('#inut-resultado');

test('UF sem servico de inutilizacao (SP): mostra o aviso e nada e enviado', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNfe(page, EMPRESA('SP'));
    await expect(page.locator('#fis-nfe h4', { hasText: 'Inutilizar números da NF-e' })).toBeVisible();
    await preencher(page, 5, 7);
    await page.locator('#inut-enviar').click();
    await expect(resultado(page)).toHaveText('Este estado não tem mais o serviço de inutilização (desde 11/11/2026).');
    expect(sefaz.inutilizar()).toHaveLength(0);
    expect((await lerLS(page, 'sc_empresa')).nfe.inutilizacoes).toBeUndefined();
});

test('faixa com numero ja emitido e recusada sem enviar; faixa invertida e justificativa curta tambem', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    const t = { id: '4'.repeat(44), numero: 6, serie: '1', cnf: '1', ambiente: 'homologacao', status: 'autorizada', criada_em: '2026-12-17T12:00:00.000Z', atualizada_em: '2026-12-17T12:00:00.000Z', envios: 1, historico: [] };
    await abrirNfe(page, EMPRESA('SC'), { sc_ped: [Object.assign({}, PEDIDOS()[0], { nfe_tentativas: [t] })] });
    await preencher(page, 5, 8);
    await page.locator('#inut-enviar').click();
    await expect(resultado(page)).toContainText('O número 6 já foi usado');
    await preencher(page, 9, 8);
    await page.locator('#inut-enviar').click();
    await expect(resultado(page)).toContainText('não pode ser menor');
    await preencher(page, 20, 22, 'curta');
    await page.locator('#inut-enviar').click();
    await expect(resultado(page)).toContainText('15 a 255');
    expect(sefaz.inutilizar()).toHaveLength(0);
});

test('faixa valida: envia (homologacao, uf, sha256), lista com protocolo e Baixar XML; a faixa nao se repete', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNfe(page, EMPRESA('SC'));
    await preencher(page, 5, 7);
    await page.locator('#inut-enviar').click();
    await expect(resultado(page)).toContainText('inutilizada na SEFAZ');
    expect(sefaz.inutilizar()).toHaveLength(1);
    const c = sefaz.inutilizar()[0].corpo;
    expect(c).toMatchObject({ uf: 'SC', ambiente: 'homologacao', sha256: SHA });
    expect(c.xml).toContain('<xServ>INUTILIZAR</xServ>');
    expect(c.xml).toContain('<nNFIni>5</nNFIni><nNFFin>7</nNFFin>');
    const linha = page.locator('#inut-lista .inut-linha');
    await expect(linha).toHaveCount(1);
    await expect(linha).toContainText('5 a 7');
    await expect(linha).toContainText('891260000000077');
    await expect(linha).toContainText('17/12/2026');
    const g = (await lerLS(page, 'sc_empresa')).nfe.inutilizacoes;
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ serie: 1, inicio: 5, fim: 7, justificativa: JUST, protocolo: '891260000000077', ambiente: 'homologacao' });
    expect(g[0].xml_proc).toContain('<procInutNFe');
    const [dl] = await Promise.all([page.waitForEvent('download'), linha.locator('.inut-baixar').click()]);
    expect(dl.suggestedFilename()).toBe('inut-1-5-7-procInutNFe.xml');
    // a mesma faixa (ou que cruze) nao vai de novo
    await preencher(page, 7, 9);
    await page.locator('#inut-enviar').click();
    await expect(resultado(page)).toContainText('se sobrepõe');
    expect(sefaz.inutilizar()).toHaveLength(1);
});

test('resultado incerto: nada e gravado e orienta tentar mais tarde', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { inutilizar: [desconhecido] });
    await abrirNfe(page, EMPRESA('SC'));
    await preencher(page, 5, 7);
    await page.locator('#inut-enviar').click();
    await expect(resultado(page)).toContainText('A SEFAZ demorou demais');
    await expect(resultado(page)).toContainText('tente de novo mais tarde');
    expect(sefaz.inutilizar()).toHaveLength(1);
    expect((await lerLS(page, 'sc_empresa')).nfe.inutilizacoes).toBeUndefined();
    await expect(page.locator('#inut-lista .inut-linha')).toHaveCount(0);
});

test('salvar a Configuracao Fiscal (emissao e dados fiscais) nao apaga as inutilizacoes', async ({ page }) => {
    await sefazFalsa(page);
    await abrirNfe(page, EMPRESA('SC', { inutilizacoes: [FAIXA_ANTES] }));
    await expect(page.locator('#inut-lista .inut-linha')).toHaveCount(1);
    await page.locator('#nfe-proximo').fill('20');
    await page.locator('#nfe-salvar').click();
    let e = await lerLS(page, 'sc_empresa');
    expect(e.nfe.proximo_numero).toBe(20);
    expect(e.nfe.inutilizacoes).toEqual([FAIXA_ANTES]);
    await page.locator('#fis-voltar-nfe').click();
    await page.locator('#fis-salvar').click();
    e = await lerLS(page, 'sc_empresa');
    expect(e.nfe.inutilizacoes).toEqual([FAIXA_ANTES]);
});

test('nova emissao reserva o numero depois da faixa inutilizada', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await preparar(page, '/pedidos.html', EMPRESA('PR', { proximo_numero: 1, inutilizacoes: [Object.assign({}, FAIXA_ANTES, { inicio: 1, fim: 3 })] }));
    await page.locator('button[aria-label="Ações do pedido #26602"]').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).toHaveValue('3509502');
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    await expect(page.locator('#np-resultado-ok')).toContainText('Número: 4 · Série: 1');
    const env = sefaz.chamadas.find(c => c.rota === 'autorizar').corpo;
    expect(env.xml).toContain('<nNF>4</nNF>');
    const e = await lerLS(page, 'sc_empresa');
    expect(e.nfe.proximo_numero).toBe(5);
    expect(e.nfe.inutilizacoes).toHaveLength(1);
});

test('563 (ja inutilizada): incerto -> tenta de novo -> grava sem protocolo/XML, sem Baixar XML, e a proxima emissao pula a faixa', async ({ page }) => {
    const ja = () => ({ json: { ok: true, resultado: 'ja_inutilizada', cStat: '563', xMotivo: 'Rejeicao: Ja existe pedido de Inutilizacao com a mesma faixa', protocolo: '', xml_proc: null, mensagem: 'A SEFAZ já tem esta faixa inutilizada (cStat 563).' } });
    const sefaz = await sefazFalsa(page, { inutilizar: [desconhecido, ja] });
    await abrirNfe(page, EMPRESA('SC', { proximo_numero: 1 }));
    await preencher(page, 1, 3);
    await page.locator('#inut-enviar').click();
    await expect(resultado(page)).toContainText('tente de novo mais tarde');
    await expect(page.locator('#inut-lista .inut-linha')).toHaveCount(0);
    await page.locator('#inut-enviar').click();
    await expect(resultado(page)).toContainText('já estava inutilizada');
    expect(sefaz.inutilizar()).toHaveLength(2);
    const linha = page.locator('#inut-lista .inut-linha');
    await expect(linha).toHaveCount(1);
    await expect(linha).toContainText('já inutilizada na SEFAZ (sem o XML aqui)');
    await expect(linha.locator('.inut-baixar')).toHaveCount(0);
    const g = (await lerLS(page, 'sc_empresa')).nfe.inutilizacoes;
    expect(g[0]).toMatchObject({ serie: 1, inicio: 1, fim: 3, protocolo: '', xml_proc: '', confirmada_por_duplicidade: true, ambiente: 'homologacao' });
});
