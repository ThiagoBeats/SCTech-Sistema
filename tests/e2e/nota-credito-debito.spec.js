// Nota de credito e de debito (NF-e parte 3c3) a partir da NF-e de venda autorizada do pedido (NF-e parte 3a, mesma base da devolucao): botao na lista de situacoes, janela com a operacao de origem,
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
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-dev-qtd-0').fill(String(qtd));
    await page.locator('#np-cfop-0').fill('1202');
    if (extras && extras.ipi) await page.locator('#np-dev-ipi-0').fill(extras.ipi);
}

// ---------- parte 3c3: nota de credito e de debito ----------
// chave de NF-e de antecipacao valida (modelo 55, UF 41, DV certo); n escolhe o numero
const chaveAnt = n => NX.chave({ cUF: 41, aamm: '2611', cnpj: '12345678000195', mod: '55', serie: 1, nNF: 900 + n, tpEmis: 1, cNF: 31000000 + n });
const ERR_TIPO = { credito: 'Operação: informe o tipo da nota de crédito (tpNFCredito).', debito: 'Operação: informe o tipo da nota de débito (tpNFDebito).' };
const TPSEL = { credito: '#np-op-tpcred', debito: '#np-op-tpdeb' };
async function preencherCD(page, o) {
    await page.locator('#np-op-natop').fill('Nota de ajuste de valor');
    await page.locator('#np-op-indpres').selectOption('0');
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-dev-qtd-0').fill('1');
    await page.locator('#np-dev-valor-0').fill('50,00');
    await page.locator('#np-cfop-0').fill('5102');
    if (o && o.tipo) await page.locator(TPSEL[o.acao]).selectOption(o.tipo);
}
async function addChaveNota(page, valor) {
    const det = page.locator('#np-op-pag');
    if (!(await det.evaluate(d => d.open))) await det.locator('summary').click();
    await page.locator('#np-op-pag-add').click();
    const k = await page.locator('[id^="np-op-pag-"][id$="-rem"]').count() - 1;
    await page.locator('#np-op-pag-' + k).fill(valor);
}

test('botões: crédito e débito só na NF-e de venda autorizada', async ({ page }) => {
    await sefazFalsa(page, { autorizar: [rejeitada] });
    await abrirPedidos(page);
    await emitirVenda(page);
    await expect(page.locator('#np-resultado-erro')).toBeVisible();
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await janelaNotas(page);
    await expect(page.locator('#nfse-hist .nfe-credito')).toHaveCount(0);
    await expect(page.locator('#nfse-hist .nfe-debito')).toHaveCount(0);
    await page.evaluate(() => _nfFechar('nfse-hist'));
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-corrigir').click();
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await janelaNotas(page);
    await expect(page.locator('#nfse-hist .nfe-credito')).toHaveText('Emitir nota de crédito');
    await expect(page.locator('#nfse-hist .nfe-debito')).toHaveText('Emitir nota de débito');
    await expect(page.locator('#nfse-hist .nfe-ajuste')).toHaveCount(1);
    await page.evaluate(() => _nfFechar('nfse-hist'));
    // emite uma nota de crédito: ela mesma não ganha os botões (só a venda)
    await abrirDevolucao(page, 'credito');
    await preencherCD(page, { acao: 'credito', tipo: '04' });
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await janelaNotas(page);
    await expect(page.locator('#nfse-hist .nfe-linha')).toHaveCount(2);
    await expect(page.locator('#nfse-hist .nfe-linha', { hasText: 'Nota de crédito da NF-e nº 1' }).locator('.nfe-credito, .nfe-debito, .nfe-devolucao')).toHaveCount(0);
    await expect(page.locator('#nfse-hist .nfe-credito')).toHaveCount(1);
});

for (const [acao, fin, outro, rot] of [['credito', '5', 'debito', 'Nota de crédito'], ['debito', '6', 'credito', 'Nota de débito']]) {
    test(acao + ': janela abre travada e nada preenchido', async ({ page }) => {
        await sefazFalsa(page);
        await abrirPedidos(page);
        await venda(page);
        const errosPagina = [];
        page.on('pageerror', e => errosPagina.push(String(e)));
        await abrirDevolucao(page, acao);
        await expect(page.locator('#nota-pedido h3')).toContainText(rot + ' da NF-e nº 1');
        await expect(page.locator('#np-op-fin')).toHaveValue(fin);
        await expect(page.locator('#np-op-fin')).toBeDisabled();
        await expect(page.locator('#np-op-tpnf')).toHaveValue('1');
        await expect(page.locator('#np-op-tpnf')).toBeEnabled();
        await expect(page.locator(TPSEL[acao])).toHaveValue('');
        await expect(page.locator(TPSEL[acao] + ' option').first()).toHaveText('Escolha…');
        expect(await page.locator(TPSEL[acao] + ' option').count()).toBeGreaterThan(5);   // as tabelas oficiais carregaram
        await expect(page.locator(TPSEL[outro])).toHaveCount(0);
        await expect(page.locator('label[for="' + TPSEL[acao].slice(1) + '"]')).toHaveText(acao === 'credito' ? 'Tipo da nota de crédito (tpNFCredito)' : 'Tipo da nota de débito (tpNFDebito)');
        await expect(page.locator('#np-op-refitens')).not.toBeChecked();
        await expect(page.locator('#np-op-pag')).not.toHaveAttribute('open', /.*/);
        await expect(page.locator('#np-ref-0-perda')).toHaveCount(0);
        await expect(page.locator('#np-pag-0')).not.toHaveAttribute('open', /.*/);
        await expect(page.locator('#np-op-aviso')).toContainText(rot.toLowerCase());
        expect(errosPagina).toEqual([]);
    });
}

test('crédito: tipo obrigatório e chave inválida no pagamento antecipado', async ({ page }) => {
    await sefazFalsa(page);
    await abrirPedidos(page);
    await venda(page);
    await abrirDevolucao(page, 'credito');
    await preencherCD(page);
    await expect(page.locator('#np-erros')).toContainText(ERR_TIPO.credito);
    await expect(page.locator('#np-erros')).not.toContainText('não existe');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await addChaveNota(page, '1'.repeat(43));
    await expect(page.locator('#np-erros')).toContainText('Pagamento antecipado: chave 1: a chave de acesso deve ter 44 caracteres.');
    await page.locator('#np-op-tpcred').selectOption('04');
    await expect(page.locator('#np-erros')).not.toContainText(ERR_TIPO.credito);
    await expect(page.locator('#np-erros')).not.toContainText('não existe');   // tipo aceito: a tabela está carregada
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-op-pag-0').fill('');
    await expect(page.locator('#np-erros')).toHaveCount(0);   // linha em branco não gera erro
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
});

test('crédito: envio', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page);
    await venda(page);
    const original = (await tentativas(page))[0];
    await abrirDevolucao(page, 'credito');
    await preencherCD(page, { acao: 'credito', tipo: '04' });
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    const xml = sefaz.xmls[1];
    expect(xml).toContain('<finNFe>5</finNFe>');
    expect(xml).toContain('<tpNFCredito>04</tpNFCredito>');
    expect(xml).not.toContain('<tpNFDebito>');
    expect(xml).toContain('<NFref><refNFe>' + original.id + '</refNFe></NFref>');
    expect(xml).toContain('<vProd>50.00</vProd>');
    expect(xml).not.toContain('DFeReferenciado');
    expect(xml).not.toContain('gPagAntecipado');
    await noXsd(xml, chaveDe(xml));
    const ts = await tentativas(page);
    expect(ts[0]).toEqual(original);
    expect(ts[1].escopo).toBe('5:' + original.id);
    expect(ts[1].finalidade).toBe('5');
    expect(ts[1].operacao.tpNFCredito).toBe('04');
    expect(ts[1].ref_item).toBeUndefined();
    const nota = (await lerLS(page, 'sc_nf')).find(n => n.chave === ts[1].id);
    expect(nota.finalidade).toBe('5');
    expect(await page.evaluate(n => _nfContaNoTotal(n), nota)).toBe(false);
});

test('débito: DFeReferenciado, indRefPerda e pagamento antecipado', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page);
    await venda(page);
    const original = (await tentativas(page))[0];
    const kNota = chaveAnt(1), kItem = chaveAnt(2);
    await abrirDevolucao(page, 'debito');
    await preencherCD(page, { acao: 'debito', tipo: '04' });
    await expect(page.locator('#np-ref-0-perda')).toHaveCount(0);
    await page.locator('#np-op-refitens').check();
    await expect(page.locator('#np-ref-0-perda')).toBeVisible();
    await expect(page.locator('label[for="np-ref-0-perda"]')).toHaveText('Tributo a estornar (indRefPerda)');
    await expect(page.locator('#np-ref-0-perda option').first()).toHaveText('Não informar');
    await page.locator('#np-ref-0-perda').selectOption('3');
    await addChaveNota(page, kNota);
    await page.locator('#np-pag-0 > summary').click();
    await page.locator('#np-pag-0-add').click();
    await page.locator('#np-pag-0-0').fill(kItem);
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    const xml = sefaz.xmls[1];
    expect(xml).toContain('<finNFe>6</finNFe>');
    expect(xml).toContain('<tpNFDebito>04</tpNFDebito>');
    expect(xml).toContain('<DFeReferenciado><chaveAcesso>' + original.id + '</chaveAcesso><nItem>1</nItem><indRefPerda>3</indRefPerda></DFeReferenciado>');
    expect(xml).toContain('<gPagAntecipado><gRefNFe><refNFe>' + kItem + '</refNFe></gRefNFe></gPagAntecipado>');
    expect(xml).toContain('<gPagAntecipado><refNFe>' + kNota + '</refNFe></gPagAntecipado>');
    await noXsd(xml, chaveDe(xml));
    const t = (await tentativas(page))[1];
    expect(t.escopo).toBe('6:' + original.id);
    expect(t.operacao.refItens).toBe('1');
    expect(t.operacao.pagAntecipado).toEqual([kNota]);
    const chaveLinha = Object.keys(t.ref_item);
    expect(chaveLinha.length).toBe(1);
    expect(t.ref_item[chaveLinha[0]]).toEqual({ indRefPerda: '3' });
    expect(t.pag_antecipado_item[chaveLinha[0]]).toEqual([kItem]);
});

test('indRefPerda sem a opção marcada', async ({ page }) => {
    await sefazFalsa(page);
    await abrirPedidos(page);
    await venda(page);
    await abrirDevolucao(page, 'credito');
    await preencherCD(page, { acao: 'credito', tipo: '04' });
    await page.locator('#np-op-refitens').check();
    await page.locator('#np-ref-0-perda').selectOption('2');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await page.locator('#np-op-refitens').uncheck();
    await expect(page.locator('#np-erros')).toContainText('Item 1: o indicador do tributo a estornar (indRefPerda) só vale com os itens referenciados.');
    await expect(page.locator('#np-ref-0-perda')).toHaveValue('2');   // nada apagado em silêncio
    await page.locator('#np-op-refitens').check();
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await expect(page.locator('#np-ref-0-perda')).toHaveValue('2');
});

test('venda: pagamento antecipado em qualquer nota', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page);
    await janelaNotas(page);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('');
    await expect(page.locator('#np-op-tpcred')).toHaveCount(0);
    await expect(page.locator('#np-op-tpdeb')).toHaveCount(0);
    await expect(page.locator('#np-op-refitens')).toHaveCount(0);
    await expect(page.locator('#np-op-pag')).toHaveCount(1);
    await page.locator('#np-tpag').selectOption('17');
    const k = chaveAnt(3);
    await addChaveNota(page, k);
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await page.locator('#np-op-pag-0-rem').click();
    await expect(page.locator('#np-op-pag-0')).toHaveCount(0);
    await expect(page.locator('#np-op-pag-add')).toBeFocused();
    await addChaveNota(page, k);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<gPagAntecipado><refNFe>' + k + '</refNFe></gPagAntecipado>');
    await noXsd(xml, chaveDe(xml));
});

test('venda sem pagamento antecipado: nenhuma tag', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page);
    await emitirVenda(page);
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    expect(sefaz.xmls[0]).not.toContain('gPagAntecipado');
});

test('corrigir e tentar de novo de uma nota de crédito rejeitada reabre a nota de crédito', async ({ page }) => {
    await sefazFalsa(page, { autorizar: [null, rejeitada] });
    await abrirPedidos(page);
    await venda(page);
    const original = (await tentativas(page))[0];
    await abrirDevolucao(page, 'credito');
    await preencherCD(page, { acao: 'credito', tipo: '04' });
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-erro')).toBeVisible();
    await page.evaluate(() => _nfFechar('nota-pedido'));
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-linha', { hasText: 'Nota de crédito' }).locator('.nfe-corrigir').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#nota-pedido h3')).toContainText('Nota de crédito da NF-e nº 1');
    await expect(page.locator('#np-op-fin')).toHaveValue('5');
    await expect(page.locator('#np-op-nfref-0-chave')).toHaveValue(original.id);
});
