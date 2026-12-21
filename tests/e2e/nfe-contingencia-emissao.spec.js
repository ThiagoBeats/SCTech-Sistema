// NF-e em contingencia SVC (etapa 3): faixa na emissao, XML com tpEmis 6/7 + dhCont/xJust, bloqueio de tentativa incerta, sugestao ao falhar a rede,
// reuso do numero com nova chave e consulta com svc:true so com o modo ligado. NADA e real: /api/nfe/* e certificado sao interceptados com page.route.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();   // tabelas fiscais no Node (PF.conferir valida os codigos)

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = () => [
    { id: 26601, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3240, maoObra: 600, desconto_valor: 360, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] },
    { id: 26602, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3000, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] },
];
const CLIENTES = [{ id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' }];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

function cortina(regime) {
    let it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: regime === 'normal' || regime === 'simples_excesso' ? '00' : '102', icms_aliq: regime === 'normal' || regime === 'simples_excesso' ? '18' : '', pis_cst: '49', cofins_cst: '49',
        ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    it = PF.conferir(completarItem(it, { difal: true }), 'Contador', new Date(2026, 11, 17), { itens: [it] }, regime);
    return { itens: [it] };
}
const NFE = extra => Object.assign({ modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
    trib: { ind_pres: '1', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } }, extra || {});
const EMPRESA = (extra, regime) => Object.assign({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: regime || 'simples',
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: cortina(regime || 'simples'), nfe: NFE() }, extra || {});

// ---------- SEFAZ falsa (so page.route) ----------
const chaveDe = xml => (/Id="NFe(\w{44})"/.exec(xml) || [])[1];
const nfeProc = (xml, prot) => '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">' + xml
    + '<protNFe versao="4.00"><infProt><nProt>' + prot + '</nProt><cStat>100</cStat></infProt></protNFe></nfeProc>';
const autorizada = (corpo) => ({ json: { ok: true, resultado: 'autorizada', cStat: '100', xMotivo: 'Autorizado o uso da NF-e', protocolo: '135260000000001', dhRecbto: '2026-12-17T10:00:00-03:00',
    chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, xml_proc: nfeProc(corpo.xml, '135260000000001') } });
const rejeitada = (corpo) => ({ json: { ok: true, resultado: 'rejeitada', cStat: '225', xMotivo: 'Rejeicao: Falha no Schema XML', protocolo: '', dhRecbto: '', chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, xml_proc: null } });
const desconhecida = (corpo) => ({ json: { ok: true, resultado: 'desconhecido', mensagem: 'A SEFAZ demorou demais para responder.', chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, cStat: '', xMotivo: '', protocolo: '', dhRecbto: '', xml_proc: null } });
const consultaAutorizada = (corpo) => ({ json: { ok: true, situacao: 'autorizada', cStat: '100', xMotivo: 'Autorizado o uso da NF-e', protocolo: '135260000000009', dhRecbto: '2026-12-17T10:01:00-03:00', chave: corpo.chave,
    xml_prot: '<protNFe/>', xml_proc: corpo.xml || corpo.xml_assinado ? nfeProc(corpo.xml_assinado || corpo.xml, '135260000000009') : null } });

// respostas: { autorizar: [fn...], consultar: [fn...], status: fn } -- cada rota consome a fila; fila vazia = autorizada / inexistente
async function sefazFalsa(page, respostas) {
    const est = { chamadas: [] };
    respostas = respostas || {};
    await page.route('**/api/nfe/*', async route => {
        const rota = new URL(route.request().url()).pathname.split('/').pop();
        const corpo = JSON.parse(route.request().postData() || '{}');
        est.chamadas.push({ rota, corpo });
        const fila = respostas[rota];
        let fn = Array.isArray(fila) ? fila.shift() : fila;
        if (!fn) fn = rota === 'autorizar' ? autorizada : rota === 'status' ? (() => ({ json: { ok: true, cStat: '107', xMotivo: 'Servico em Operacao' } })) : (c => ({ json: { ok: true, situacao: 'inexistente', cStat: '217', xMotivo: 'Rejeicao: NF-e nao consta na base', chave: c.chave } }));
        const r = await fn(corpo);
        await route.fulfill({ status: r.status || 200, contentType: 'application/json', body: JSON.stringify(r.json) });
    });
    await page.route('**/api/nfse/certificado**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, carregado: true, sha256: SHA }) }));
    est.autorizar = () => est.chamadas.filter(c => c.rota === 'autorizar');
    est.consultar = () => est.chamadas.filter(c => c.rota === 'consultar');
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

const IBGE = { '13000000': '3509502', '80020310': '4106902' };
async function abrirPagina(page, pagina, empresa, extras) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: 'SP', ibge: IBGE[cep] || '3509502' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_ped: PEDIDOS(), sc_cli: CLIENTES, sc_empresa: empresa }, extras || {}));
    await semearCertificado(page);
    await page.goto(BASE + pagina);
}
const abrirPedidos = (page, empresa, extras) => abrirPagina(page, '/pedidos.html', empresa, extras);
async function janelaNotas(page, id) {
    await page.locator(`button[aria-label="Ações do pedido #${id}"]`).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
}
async function conferencia(page, id) {
    await janelaNotas(page, id || 26601);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).toHaveValue('3509502');
}
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const proximo = async page => (await lerLS(page, 'sc_empresa')).nfe.proximo_numero;
async function escolherPagamento(page) { await page.locator('#np-tpag').selectOption('17'); await expect(page.locator('#np-enviar-nfe')).toBeEnabled(); }
async function enviar(page) { await escolherPagamento(page); await page.locator('#np-enviar-nfe').click(); }

const DH_ENTRADA = new Date(2026, 11, 17, 9, 0, 0).toISOString();
const CONT = (extra) => Object.assign({ ativa: true, tipo: 'SVC-RS', dh_entrada: DH_ENTRADA, justificativa: 'SEFAZ do Parana fora do ar desde as 09h', usuario: 'Teste',
    historico: [{ acao: 'entrada', dh: DH_ENTRADA, usuario: 'Teste', justificativa: 'SEFAZ do Parana fora do ar desde as 09h' }] }, extra || {});
const empresaCont = (cont) => EMPRESA({ nfe: NFE(cont === undefined ? { contingencia: CONT() } : cont ? { contingencia: cont } : {}) });
const naoEnviada = () => ({ json: { ok: true, resultado: 'nao_enviada', mensagem: 'Não foi possível conectar à SEFAZ.' } });
const ligar = (page, cont) => page.evaluate(c => {
    const e = JSON.parse(localStorage.getItem('sc_empresa'));
    if (c) e.nfe.contingencia = c; else delete e.nfe.contingencia;
    localStorage.setItem('sc_empresa', JSON.stringify(e));
}, cont);
const tentativas = async page => (await lerLS(page, 'sc_ped')).find(p => p.id === 26601).nfe_tentativas || [];

test('modo ligado: faixa na emissao, XML com tpEmis 7, dhCont e xJust, nota Autorizada e DANFE abre', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page, empresaCont());
    await conferencia(page);
    await expect(page.locator('#np-faixa-contingencia')).toHaveText('Emitindo em contingência (SVC-RS)');
    await enviar(page);
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    expect(sefaz.autorizar()).toHaveLength(1);
    const xml = sefaz.autorizar()[0].corpo.xml;
    expect(xml).toContain('<tpEmis>7</tpEmis>');
    expect(chaveDe(xml)[34]).toBe('7');
    expect(xml).toMatch(/<dhCont>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00<\/dhCont>/);
    expect(xml).toContain('<xJust>SEFAZ do Parana fora do ar desde as 09h</xJust>');
    expect((await tentativas(page))[0]).toMatchObject({ tpEmis: 7, status: 'autorizada' });
    await page.locator('#nota-pedido .modal-close').click();
    await janelaNotas(page, 26601);
    await expect(page.locator('#nfse-hist .nfe-linha[data-status="autorizada"]')).toHaveCount(1);
    await page.locator('#nfse-hist .nfe-linha .nfe-danfe').click();
    await expect(page.locator('#doc-modal-paper')).toContainText('SEM VALOR FISCAL');
});

test('sem o modo: sem faixa e XML normal (tpEmis 1, sem dhCont)', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page, empresaCont(null));
    await conferencia(page);
    await expect(page.locator('#np-faixa-contingencia')).toBeHidden();
    await enviar(page);
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    const xml = sefaz.autorizar()[0].corpo.xml;
    expect(xml).toContain('<tpEmis>1</tpEmis>');
    expect(xml).not.toContain('dhCont');
});

test('tentativa normal sem resposta + modo ligado: bloqueia com o texto exato e nada e enviado', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { autorizar: [desconhecida] });
    await abrirPedidos(page, empresaCont(null));
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-resultado-aviso')).toContainText('Emissão pendente');
    await ligar(page, CONT());
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-aviso')).toContainText('Esta NF-e ficou sem resposta da SEFAZ normal. Verifique antes de emitir em contingência.');
    expect(sefaz.chamadas.map(c => c.rota)).toEqual(['autorizar']);   // nenhum envio novo nem consulta
    expect(await tentativas(page)).toHaveLength(1);
});

test('envio normal nao_enviada por falta de conexao: sugere a contingencia; ligar e reenviar reaproveita o numero com nova chave', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { autorizar: [naoEnviada] });
    await abrirPedidos(page, empresaCont(null));
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-resultado-aviso')).toContainText('Se a SEFAZ do estado estiver fora do ar, você pode entrar em contingência na Configuração Fiscal.');
    expect(await proximo(page)).toBe(2);
    const t1 = (await tentativas(page))[0];
    expect(t1).toMatchObject({ status: 'nao_enviada', tpEmis: 1, numero: 1 });
    await ligar(page, CONT());
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    const xml = sefaz.autorizar()[1].corpo.xml;
    expect(xml).toContain('<nNF>1</nNF>');
    expect(xml).toContain('<tpEmis>7</tpEmis>');
    expect(chaveDe(xml)).not.toBe(t1.id);
    const ts = await tentativas(page);
    expect(ts).toHaveLength(2);
    expect(ts[0].status).toBe('nao_enviada');
    expect(ts[1]).toMatchObject({ status: 'autorizada', tpEmis: 7, numero: 1 });
    expect(ts[1].cnf).not.toBe(t1.cnf);
    expect(await proximo(page)).toBe(2);
});

test('a falha de outro tipo (XSD) nao sugere contingencia', async ({ page }) => {
    await sefazFalsa(page, { autorizar: [() => ({ json: { erro: 'xml_invalido', mensagem: 'x', erros_xsd: [] } })] });
    await abrirPedidos(page, empresaCont(null));
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-resultado-aviso')).toContainText('A NF-e não foi enviada');
    await expect(page.locator('#np-resultado-aviso')).not.toContainText('contingência');
});

test('nota SVC sem resposta: sair do modo bloqueia emissao normal; consulta sempre com svc:true e autorizada vira Autorizada', async ({ page }) => {
    const inexistente = c => ({ json: { ok: true, situacao: 'inexistente', cStat: '217', xMotivo: 'Rejeicao: NF-e nao consta na base', chave: c.chave } });
    const sefaz = await sefazFalsa(page, { autorizar: [desconhecida], consultar: [inexistente, consultaAutorizada] });
    await abrirPedidos(page, empresaCont());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-resultado-aviso')).toContainText('Emissão pendente');
    expect((await tentativas(page))[0].tpEmis).toBe(7);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-aviso')).toContainText('Por segurança nada foi reenviado');
    expect(sefaz.consultar()).toHaveLength(1);
    expect(sefaz.consultar()[0].corpo.svc).toBe(true);
    await ligar(page, null);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-aviso')).toContainText('Esta NF-e ficou sem resposta da contingência SVC. Verifique antes de emitir de novo.');
    expect(sefaz.autorizar()).toHaveLength(1);
    expect(sefaz.consultar()).toHaveLength(1);
    await page.locator('#nota-pedido .modal-close').click();
    await janelaNotas(page, 26601);
    await page.locator('#nfse-hist .nfe-linha[data-status="pendente"] .nfe-verificar').click();
    await expect(page.locator('#nfse-hist .nfe-linha[data-status="autorizada"]')).toHaveCount(1);
    expect(sefaz.consultar()).toHaveLength(2);
    expect(sefaz.consultar()[1].corpo.svc).toBe(true);
    expect((await tentativas(page))[0].status).toBe('autorizada');
});
