// Devolucao de venda a partir da NF-e autorizada do pedido (NF-e parte 3a): botao na lista de situacoes, janela com a operacao de origem,
// quantidade e IPI devolvidos, XML enviado (conferido no XSD oficial), limite da segunda devolucao e a venda que nao se mistura com a devolucao.
// Sem rede real: ViaCEP/BrasilAPI e a SEFAZ sao interceptados (page.route). Codigos fiscais: so dados de teste.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const NX = require(path.join(process.env.TESTDIR || __dirname, '../../js/nfe-xml-core.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();
const { noXsd } = require(path.join(process.env.TESTDIR || __dirname, '../nfe-xsd-ajuda.js'));

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';

// 10 unidades de um produto avulso (material m1), R$ 500,00: cliente do Parana (mesma UF da empresa, sem DIFAL)
const PEDIDOS = [
    { id: 27101, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 500, maoObra: 0, desconto_valor: 0, amb: '', ambientes: [], itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }] },
];
let PID = 27101;   // pedido em uso (o de varios itens muda)
test.beforeEach(() => { PID = 27101; });
const CLIENTES = [{ id: 2, nome: 'Joao do Parana', cpf: '529.982.247-25', rua: 'Rua B', numero: '20', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR', cep: '80020-310' }];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

function trilho(ext) {
    let it = PF.normalizarItem(Object.assign({ id: 'av:1', tipo: 'avulso', nome: 'Trilho', descricao: 'Trilho de aluminio', unidade: 'UN', ncm: '63039200', origem: '0', material_id: 'm1',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' }, ext ? { icms_exterior: { cod: '102' } } : {}));
    it = PF.conferir(completarItem(it, { difal: true }), 'Contador', new Date(2026, 11, 17), { itens: [it] }, 'simples');
    return { itens: [it] };
}
const EMPRESA = () => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'simples',
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: trilho(),
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
        trib: { ind_pres: '1', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } } });

// ---------- SEFAZ falsa ----------
const chaveDe = xml => (/Id="NFe(\w{44})"/.exec(xml) || [])[1];
const nfeProc = (xml, prot) => '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">' + xml
    + '<protNFe versao="4.00"><infProt><nProt>' + prot + '</nProt><cStat>100</cStat></infProt></protNFe></nfeProc>';
// respostas.autorizar: fila de fn(corpo) -> json; fila vazia = autorizada
async function sefazFalsa(page, respostas) {
    const est = { xmls: [] };
    const fila = (respostas && respostas.autorizar) || [];
    await page.route('**/api/nfe/*', async route => {
        const rota = new URL(route.request().url()).pathname.split('/').pop();
        const corpo = JSON.parse(route.request().postData() || '{}');
        let json = { ok: true, situacao: 'inexistente', cStat: '217', xMotivo: 'Rejeicao: NF-e nao consta na base', chave: corpo.chave };
        if (rota === 'autorizar') {
            est.xmls.push(corpo.xml);
            const fn = fila.shift();
            json = fn ? fn(corpo) : { ok: true, resultado: 'autorizada', cStat: '100', xMotivo: 'Autorizado o uso da NF-e', protocolo: '135260000000001', dhRecbto: '2026-12-17T10:00:00-03:00',
                chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, xml_proc: nfeProc(corpo.xml, '135260000000001') };
        }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(json) });
    });
    await page.route('**/api/nfse/certificado**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, carregado: true, sha256: SHA }) }));
    return est;
}
const rejeitada = corpo => ({ ok: true, resultado: 'rejeitada', cStat: '225', xMotivo: 'Rejeicao: Falha no Schema XML', protocolo: '', dhRecbto: '', chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, xml_proc: null });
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

const IBGE = { '80020310': '4106902' };
async function abrirPedidos(page, extras) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: 'PR', ibge: IBGE[cep] || '4106902' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_ped: PEDIDOS, sc_cli: CLIENTES, sc_empresa: EMPRESA() }, extras || {}));
    await semearCertificado(page);
    await page.goto(BASE + '/pedidos.html');
}
async function janelaNotas(page) {
    await page.locator('button[aria-label="Ações do pedido #' + PID + '"]').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
}
async function emitirVenda(page) {
    await janelaNotas(page);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('');
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
}
const venda = async page => { await emitirVenda(page); await expect(page.locator('#np-resultado-ok')).toBeVisible(); await page.evaluate(() => _nfFechar('nota-pedido')); };
async function abrirDevolucao(page, acao) {
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-linha', { hasText: 'Venda' }).locator('.nfe-' + (acao || 'devolucao')).click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-linhas')).toBeVisible();
}
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const tentativas = async page => (await lerLS(page, 'sc_ped')).find(p => p.id === PID).nfe_tentativas || [];
async function preencherDevolucao(page, qtd, extras) {
    await page.locator('#np-op-natop').fill('Devolução de venda');
    await page.locator('#np-op-indpres').selectOption('0');
    await page.locator('#np-tpag').selectOption('90');   // devolucao: forma 90 (rejeicao 871)
    await page.locator('#np-dev-qtd-0').fill(String(qtd));
    await page.locator('#np-cfop-0').fill('1202');
    if (extras && extras.ipi) await page.locator('#np-dev-ipi-0').fill(extras.ipi);
}

test('devolução: botão só aparece na venda autorizada', async ({ page }) => {
    await sefazFalsa(page, { autorizar: [rejeitada] });
    await abrirPedidos(page);
    await emitirVenda(page);
    await expect(page.locator('#np-resultado-erro')).toBeVisible();   // rejeitada pela SEFAZ falsa
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await janelaNotas(page);
    await expect(page.locator('#nfse-hist .nfe-linha')).toHaveCount(1);
    await expect(page.locator('#nfse-hist .nfe-devolucao')).toHaveCount(0);
    await page.evaluate(() => _nfFechar('nfse-hist'));
    // reenvia (mesmo numero) e a SEFAZ autoriza: agora o botao existe so na venda
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-corrigir').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await janelaNotas(page);
    await expect(page.locator('#nfse-hist .nfe-linha .nfe-rotulo')).toHaveText(['Venda']);
    await expect(page.locator('#nfse-hist .nfe-devolucao')).toHaveCount(1);
    await expect(page.locator('#nfse-hist .nfe-complementar')).toHaveCount(1);
    await expect(page.locator('#nfse-hist .nfe-ajuste')).toHaveCount(1);
});

test('devolução: janela abre com o que o spec manda', async ({ page }) => {
    await sefazFalsa(page);
    await abrirPedidos(page);
    await venda(page);
    const chave = (await tentativas(page))[0].id;
    await abrirDevolucao(page);
    await expect(page.locator('#nota-pedido h3')).toContainText('Devolução da NF-e nº 1');
    await expect(page.locator('#np-op-fin')).toHaveValue('4');
    await expect(page.locator('#np-op-tpnf')).toHaveValue('0');
    await expect(page.locator('#np-op-tpnf')).toBeEnabled();
    await expect(page.locator('#np-op-natop')).toHaveValue('');
    await expect(page.locator('#np-op-indpres')).toHaveValue('');
    await expect(page.locator('#np-op-indfinal')).toHaveValue('1');
    await expect(page.locator('#np-op-nfref-0-tipo')).toHaveValue('refNFe');
    await expect(page.locator('#np-op-nfref-0-tipo')).toBeDisabled();
    await expect(page.locator('#np-op-nfref-0-chave')).toHaveValue(chave);
    await expect(page.locator('#np-op-nfref-0-chave')).toHaveAttribute('readonly', '');
    await expect(page.locator('#np-op-nfref-0-rem')).toHaveCount(0);
    for (const k of ['nome', 'doc', 'cep', 'rua', 'numero', 'bairro', 'cidade', 'uf', 'ibge']) await expect(page.locator('#np-d-' + k)).toHaveAttribute('readonly', '');
    await expect(page.locator('#np-d-doc')).toHaveValue('52998224725');
    await expect(page.locator('#np-cfop-0')).toHaveValue('');
    await expect(page.locator('#np-dev-resta-0')).toContainText('ainda pode devolver: 10');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await expect(page.locator('#np-erros')).toContainText('Operação: informe a natureza da operação.');
    await expect(page.locator('#np-erros')).toContainText('Operação: escolha o indicador de presença.');
    await expect(page.locator('#np-erros')).toContainText('Devolução: escolha pelo menos um item.');
    // a quantidade marca o item sozinha
    await page.locator('#np-dev-qtd-0').fill('0');
    await expect(page.locator('#np-dev-sel-0')).toBeChecked();
    await expect(page.locator('#np-erros')).toContainText('Item 1: informe a quantidade a devolver (maior que zero).');
});

test('devolução: preenchida e enviada', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page);
    await venda(page);
    const original = (await tentativas(page))[0];
    const notaOriginal = (await lerLS(page, 'sc_nf')).find(n => n.chave === original.id);
    await abrirDevolucao(page);
    await preencherDevolucao(page, 4);
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    expect(sefaz.xmls).toHaveLength(2);
    const xml = sefaz.xmls[1];
    expect(xml).toContain('<natOp>Devolução de venda</natOp>');
    expect(xml).toContain('<finNFe>4</finNFe>');
    expect(xml).toContain('<tpNF>0</tpNF>');
    expect(xml).toContain('<indPres>0</indPres>');
    expect(xml).toContain('<NFref><refNFe>' + original.id + '</refNFe></NFref>');
    expect(xml).toContain('<qCom>4.0000</qCom>');
    expect(xml).toContain('<CFOP>1202</CFOP>');
    expect(xml).not.toContain('<impostoDevol>');
    await noXsd(xml, chaveDe(xml));
    // a original continua autorizada e inalterada
    const ts = await tentativas(page);
    expect(ts).toHaveLength(2);
    expect(ts[0]).toEqual(original);
    expect(ts[0].status).toBe('autorizada');
    expect(ts[1].escopo).toBe('4:' + original.id);
    expect(ts[1].status).toBe('autorizada');
    expect(ts[1].itens_ref).toEqual([1]);   // o numero do item da original fica guardado
    const notas = await lerLS(page, 'sc_nf');
    expect(notas).toHaveLength(2);
    expect(notas.find(n => n.chave === original.id)).toEqual(notaOriginal);
    const dev = notas.find(n => n.chave === ts[1].id);
    expect(dev.finalidade).toBe('4');
    expect(dev.tp_nf).toBe('0');
    expect(dev.ref_chave).toBe(original.id);
    expect(dev.status).toBe('autorizada');
});

test('devolução: IPI devolvido gera impostoDevol', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page);
    await venda(page);
    await abrirDevolucao(page);
    await preencherDevolucao(page, 4);
    await expect(page.locator('#np-dev-p-0')).toHaveAttribute('placeholder', '40.00');   // proporcao sugerida
    await page.locator('#np-dev-ipi-0').fill('10,00');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    const xml = sefaz.xmls[1];
    expect(xml).toContain('<impostoDevol><pDevol>40.00</pDevol><IPI><vIPIDevol>10.00</vIPIDevol></IPI></impostoDevol>');
    expect(/<ICMSTot>[\s\S]*<vIPIDevol>10\.00<\/vIPIDevol>[\s\S]*<\/ICMSTot>/.test(xml)).toBe(true);
    await noXsd(xml, chaveDe(xml));
});

test('devolução: segunda devolução limitada', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page);
    await venda(page);
    await abrirDevolucao(page);
    await preencherDevolucao(page, 4);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    await page.evaluate(() => _nfFechar('nota-pedido'));
    // a lista de situacoes: um rotulo por tentativa; so a venda tem os botoes
    await janelaNotas(page);
    await expect(page.locator('#nfse-hist .nfe-linha')).toHaveCount(2);
    expect((await page.locator('#nfse-hist .nfe-linha .nfe-rotulo').allTextContents()).sort()).toEqual(['Devolução da NF-e nº 1', 'Venda']);
    await expect(page.locator('#nfse-hist .nfe-devolucao')).toHaveCount(1);
    await page.evaluate(() => _nfFechar('nfse-hist'));
    await abrirDevolucao(page);
    await expect(page.locator('#np-dev-resta-0')).toContainText('ainda pode devolver: 6');
    await preencherDevolucao(page, 7);
    await expect(page.locator('#np-erros')).toContainText('Item 1: a quantidade devolvida (7) passa do que ainda pode ser devolvido (6).');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-dev-qtd-0').fill('6');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    // a segunda devolucao da mesma original pede a confirmacao de "ja autorizada"
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#sc-modal-msg')).toHaveText('Esta NF-e já tem a devolução nº 2. Emitir outra mesmo assim?');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    expect(sefaz.xmls).toHaveLength(3);
    expect(sefaz.xmls[2]).toContain('<qCom>6.0000</qCom>');
    expect((await tentativas(page)).map(t => t.escopo || 'venda')).toEqual(['venda', '4:' + (await tentativas(page))[0].id, '4:' + (await tentativas(page))[0].id]);
});

test('devolução: o pedido não conta devolução como a nota do pedido', async ({ page }) => {
    // venda cancelada + devolucao autorizada: a nova venda pergunta pela VENDA (nº 1), nao pela devolucao (nº 2)
    const chaveV = '41' + '2612' + '12345678000195' + '55' + '001' + '000000001' + '1' + '12345678';
    const chaveVenda = chaveV + NX.dv(chaveV);
    const chaveD = '41' + '2612' + '12345678000195' + '55' + '001' + '000000002' + '1' + '87654321';
    const chaveDev = chaveD + NX.dv(chaveD);
    const base = { serie: '1', cnf: '12345678', ambiente: 'homologacao', tpEmis: 1, criada_em: '2026-12-17T09:00:00.000Z', atualizada_em: '2026-12-17T09:00:00.000Z', envios: 1, mensagem: '', cstat: '', xmotivo: '',
        protocolo: '', dh_recbto: '', xml_proc: '', xml_assinado: '', erros_xsd: [], historico: [] };
    const ped = Object.assign({}, PEDIDOS[0], { nfe_tentativas: [
        Object.assign({}, base, { id: chaveVenda, numero: 1, status: 'cancelada' }),
        Object.assign({}, base, { id: chaveDev, numero: 2, cnf: '87654321', status: 'autorizada', escopo: '4:' + chaveVenda, finalidade: '4', tp_nf: '0', ref_chave: chaveVenda }),
    ] });
    await sefazFalsa(page);
    await abrirPedidos(page, { sc_ped: [ped] });
    await janelaNotas(page);
    expect((await page.locator('#nfse-hist .nfe-linha .nfe-rotulo').allTextContents()).sort()).toEqual(['Devolução da NF-e nº 1', 'Venda']);
    await expect(page.locator('#nfse-hist .nfe-linha', { hasText: 'Venda' }).locator('.nfe-devolucao')).toHaveCount(0);   // venda cancelada: sem acoes
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('');
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#sc-modal-msg')).toHaveText('Este pedido já tem a NF-e nº 1. Emitir outra mesmo assim?');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    const ts = await tentativas(page);
    expect(ts).toHaveLength(3);
    expect(ts[2].escopo).toBeUndefined();   // e uma venda
    expect(ts[2].finalidade).toBe('1');
    expect((await lerLS(page, 'sc_ped'))[0].status).toBe('Medição');   // a devolucao nao muda o pedido
    // o que a tela de pedidos mostra: o status continua o do pedido, sem "faturado" por causa da devolucao
    await page.evaluate(() => { _nfFechar('nota-pedido'); _nfFechar('nfse-hist'); });
    await page.goto(BASE + '/pedidos.html');
    const botao = page.locator('button[aria-label="Ações do pedido #27101"]');
    await expect(botao).toBeVisible();
    const cartao = botao.locator('xpath=ancestor::*[self::tr or contains(@class,"card")][1]');
    await expect(cartao).toContainText('Medição');
    await expect(cartao).not.toContainText(/faturad/i);
    await expect(cartao.locator('.st-faturado')).toHaveCount(0);
});

test('complementar: itens e valores digitados pelo usuário; a original não muda', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page);
    await venda(page);
    const original = (await tentativas(page))[0];
    await abrirDevolucao(page, 'complementar');
    await expect(page.locator('#nota-pedido h3')).toContainText('Complementar da NF-e nº 1');
    await expect(page.locator('#np-op-fin')).toHaveValue('2');
    await expect(page.locator('#np-op-tpnf')).toHaveValue('1');
    await expect(page.locator('#np-op-tpnf')).toBeDisabled();
    await expect(page.locator('#np-dev-ipi-0')).toHaveCount(0);   // IPI devolvido so existe na devolucao
    await page.locator('#np-op-natop').fill('Complemento de valor');
    await page.locator('#np-op-indpres').selectOption('0');
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-dev-qtd-0').fill('1');
    await expect(page.locator('#np-erros')).toContainText('Item 1: informe o valor (maior que zero).');
    await page.locator('#np-dev-valor-0').fill('50,00');
    await page.locator('#np-cfop-0').fill('5102');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    const xml = sefaz.xmls[1];
    expect(xml).toContain('<finNFe>2</finNFe>');
    expect(xml).toContain('<tpNF>1</tpNF>');
    expect(xml).toContain('<NFref><refNFe>' + original.id + '</refNFe></NFref>');
    expect(xml).toContain('<vProd>50.00</vProd>');
    await noXsd(xml, chaveDe(xml));
    const ts = await tentativas(page);
    expect(ts[0]).toEqual(original);
    expect(ts[1].escopo).toBe('2:' + original.id);
    const nota = (await lerLS(page, 'sc_nf')).find(n => n.chave === ts[1].id);
    expect([nota.finalidade, nota.tp_nf, nota.ref_chave]).toEqual(['2', '1', original.id]);
});

test('devolução de original com 2 itens: só o item 2; o erro de CFOP diz "Item 2"', async ({ page }) => {
    PID = 27102;
    const ped = { id: 27102, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 900, maoObra: 0, desconto_valor: 0, amb: '', ambientes: [],
        itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }, { materialId: 'm1', quantidade: 10, subtotal: 400 }] };
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page, { sc_ped: [ped] });
    await venda(page);
    await abrirDevolucao(page);
    await expect(page.locator('#np-linhas tbody tr')).toHaveCount(2);
    await page.locator('#np-op-natop').fill('Devolução de venda');
    await page.locator('#np-op-indpres').selectOption('0');
    await page.locator('#np-tpag').selectOption('90');   // devolucao: forma 90 (rejeicao 871)
    await page.locator('#np-dev-qtd-1').fill('3');
    await page.locator('#np-cfop-1').fill('5202');
    await expect(page.locator('#np-erros')).toContainText('Item 2: nota de entrada pede CFOP começando com 1 ou 2.');
    await expect(page.locator('#np-erros')).not.toContainText('Item 1:');
    await page.locator('#np-cfop-1').fill('1202');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    expect(sefaz.xmls[1]).toContain('<qCom>3.0000</qCom>');
    expect((await tentativas(page))[1].itens_ref).toEqual([2]);
});

test('corrigir e tentar de novo de uma devolução rejeitada reabre a DEVOLUÇÃO da mesma original, não a venda', async ({ page }) => {
    await sefazFalsa(page, { autorizar: [null, rejeitada] });
    await abrirPedidos(page);
    await venda(page);
    const original = (await tentativas(page))[0];
    await abrirDevolucao(page);
    await preencherDevolucao(page, 4);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-erro')).toBeVisible();   // devolução rejeitada
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-linha', { hasText: 'Devolução' }).locator('.nfe-corrigir').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#nota-pedido h3')).toContainText('Devolução da NF-e nº 1');
    await expect(page.locator('#np-op-fin')).toHaveValue('4');
    await expect(page.locator('#np-op-nfref-0-chave')).toHaveValue(original.id);
    await expect(page.locator('#np-resultado-erro')).toBeVisible();   // mostra a situação da devolução rejeitada
});

test('salvar pedido em pedido.html (sem fin-notas.js) com NF-e autorizada não dá erro; devolução fora da soma', async ({ page }) => {
    const erros = [];
    page.on('pageerror', e => erros.push(String(e)));
    const nota = extra => Object.assign({ id: 501, pedido_id: 26001, tipo: 'nfe', numero: '1', serie: '1', chave: null, data_emissao: '2026-11-20', valor: 100, cliente_id: 9, status: 'autorizada',
        protocolo: null, eventos: [], origem: 'sctech_nfe', criado_em: '2026-11-20T10:00:00Z', criado_por: 1 }, extra || {});
    await entrar(page, BASE, {
        sc_ped: [{ id: 26001, clienteId: 9, clienteNome: 'Cli', status: 'Orçamento', valor: 100, ambientes: [{ id: 1, amb: 'Sala', calculado: true, tecidos: [] }], itens: [] }],
        sc_cli: [{ id: 9, nome: 'Cli' }], sc_vend: [{ id: 1, nome: 'Ana', comissao_pct: 5 }],
        sc_nf: [nota(), nota({ id: 502, numero: '2', valor: 7, finalidade: '4', tp_nf: '0' })],
        sc_editando_id: 26001
    });
    await page.goto(BASE + '/pedido.html');
    expect(await page.evaluate(() => typeof _nfEhVenda)).toBe('undefined');   // a página não carrega fin-notas.js
    await page.selectOption('#ped-vendedor', '1');
    await page.evaluate(() => { pedidoDraft.ambientes.forEach(a => { a.calculado = true; }); salvarPedido(); });
    await expect(page.locator('#sc-modal-msg')).toContainText('ficou diferente das notas emitidas (R$ 100,00)');   // só a venda entra na soma
    await page.locator('#sc-modal-cancel').click();
    expect(erros).toEqual([]);
});

// ---------- parte 3b: devolucao de nota de exportacao ----------
const PAISES_E = require(path.join(process.env.TESTDIR || __dirname, '../../js/tabelas-fiscais/paises.js'));
const CFOP_E = require(path.join(process.env.TESTDIR || __dirname, '../../js/tabelas-fiscais/cfop.js'));
const PAIS_E = PAISES_E.itens.find(i => !i.fim && i.codigo !== '1058');
const cfopE = d => CFOP_E.itens.find(i => !i.fim && String(i.codigo)[0] === d).codigo;

test('devolução: de nota de exportação', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    const emp = EMPRESA();
    emp.produtos_fiscais = trilho(true);
    PID = 27102;
    await abrirPedidos(page, {
        sc_ped: [{ id: 27102, clienteId: 3, clienteNome: 'Foreign Buyer', status: 'Medição', valor: 500, maoObra: 0, desconto_valor: 0, amb: '', ambientes: [], itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }] }],
        sc_cli: [{ id: 3, nome: 'Foreign Buyer', cpf: '', rua: 'Main Street', numero: '10', bairro: 'Downtown', cidade: 'Lisboa', uf: '', cep: '', pais: PAIS_E.codigo, id_estrangeiro: 'AB12345' }],
        sc_empresa: emp
    });
    await janelaNotas(page);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#np-d-exterior')).toBeChecked();
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-cfop-0').fill(cfopE('7'));
    await page.locator('#np-op-exp-uf').selectOption('SP');
    await page.locator('#np-op-exp-loc').fill('Santos');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await abrirDevolucao(page);
    // o destinatário inteiro é somente leitura, em modo exterior, com país e documento da original
    await expect(page.locator('#np-d-exterior')).toBeChecked();
    await expect(page.locator('#np-d-exterior')).toBeDisabled();
    await expect(page.locator('#np-d-pais')).toHaveValue(PAIS_E.codigo);
    await expect(page.locator('#np-d-pais')).toBeDisabled();
    await expect(page.locator('#np-d-idestrangeiro')).toHaveValue('AB12345');
    for (const k of ['idestrangeiro', 'nome', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'ibge']) await expect(page.locator('#np-d-' + k)).toHaveAttribute('readonly', '');
    await expect(page.locator('#np-d-uf')).toHaveValue('EX');
    await expect(page.locator('#np-d-ibge')).toHaveValue('9999999');
    await expect(page.locator('#np-op-iedest option')).toHaveCount(1);
    await expect(page.locator('#np-op-exporta')).toBeHidden();
    await expect(page.locator('#np-cfop-0')).toHaveValue('');
    await page.locator('#np-op-natop').fill('Devolução de exportação');
    await page.locator('#np-op-indpres').selectOption('0');
    await page.locator('#np-tpag').selectOption('90');   // devolucao: forma 90 (rejeicao 871)
    await page.locator('#np-dev-qtd-0').fill('2');
    await page.locator('#np-cfop-0').fill(cfopE('7'));
    await expect(page.locator('#np-erros')).toContainText('Item 1: devolução de operação com o exterior pede CFOP começando com 3; o CFOP ' + cfopE('7') + ' não é de importação.');
    await page.locator('#np-cfop-0').fill(cfopE('3'));
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect.poll(() => sefaz.xmls.length).toBe(2);
    const xml = sefaz.xmls[1];
    expect(xml).toContain('<finNFe>4</finNFe>');
    expect(xml).toContain('<tpNF>0</tpNF>');
    expect(xml).toContain('<idDest>3</idDest>');
    expect(xml).toContain('<UF>EX</UF>');
    expect(xml).toContain('<idEstrangeiro>AB12345</idEstrangeiro>');
    await noXsd(xml, chaveDe(xml));
});
