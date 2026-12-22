// CNPJ alfanumerico (Receita Federal, a partir de 07/2026), parte das telas: os campos de CNPJ nao pedem teclado numerico, passam a
// maiuscula ao digitar (sem pular o cursor) e a nota/fornecedor/empresa aceitam o CNPJ com letras. Quem diz o que esta errado e o nucleo.
// Sem rede real: consulta de CNPJ, ViaCEP/BrasilAPI e SEFAZ sao interceptados. Relogio fixo em 22/12/2026.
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
const PID = 27401;
const ALFA = '12abc34501de35';            // CNPJ alfanumerico valido (vetor oficial da RFB), como a pessoa digita
const ALFA_MASC = '12.ABC.345/01DE-35';
const ALFA_XML = '12ABC34501DE35';
const ALFA2 = 'r55231b3000757';           // outro vetor oficial (recebedor)
const RUIM = '12abc34501de36';            // DV errado

const PEDIDOS = [
    { id: PID, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', financeiro_gerado: true, valor: 500, maoObra: 0, desconto_valor: 0, amb: '', ambientes: [], itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }] }
];
const CLIENTES = [{ id: 2, nome: 'Joao do Parana', cpf: '529.982.247-25', rua: 'Rua B', numero: '20', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR', cep: '80020-310' }];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };
function trilho() {
    let it = PF.normalizarItem({ id: 'av:1', tipo: 'avulso', nome: 'Trilho', descricao: 'Trilho de aluminio', unidade: 'UN', ncm: '63039200', origem: '0', material_id: 'm1',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    it = PF.conferir(completarItem(it, { difal: true }), 'Contador', new Date(2026, 11, 22), { itens: [it] }, 'simples');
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
async function semRede(page) {
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: 'PR', ibge: '4106902' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
}
async function abrirNota(page) {
    await semRede(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS, sc_cli: CLIENTES, sc_empresa: EMPRESA() });
    await semearCertificado(page);
    await page.goto(BASE + '/pedidos.html');
    await page.locator('button[aria-label="Ações do pedido #' + PID + '"]').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('');
}
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const enviar = async page => { await page.locator('#np-enviar-nfe').click(); await expect(page.locator('#np-resultado-ok')).toBeVisible(); };

test('empresa: CNPJ alfanumérico digitado em minúsculas vira máscara maiúscula e é guardado', async ({ page }) => {
    await semRede(page);
    await entrar(page, BASE, { sc_empresa: { razao_social: 'Lírio Cortinas' } });
    await page.goto(BASE + '/empresa.html');
    const cnpj = page.locator('#emp-cnpj');
    await cnpj.click();
    await cnpj.pressSequentially(ALFA);                       // tecla a tecla: o cursor nao pode pular
    await expect(cnpj).toHaveValue(ALFA_MASC);
    // cursor no meio: digitar no meio nao joga o cursor para o fim
    await cnpj.fill('');
    await cnpj.pressSequentially('12abc345');
    await cnpj.press('Home'); await cnpj.press('ArrowRight'); await cnpj.press('ArrowRight');
    await cnpj.pressSequentially('z');
    await expect(cnpj).toHaveValue('12.ZAB.C34/5');
    expect(await cnpj.evaluate(e => e.selectionStart)).toBe(4);   // depois do Z: 12.Z|
    await cnpj.fill('');
    await cnpj.pressSequentially(ALFA);
    await expect(cnpj).toHaveValue(ALFA_MASC);
    await expect(page.locator('#emp-cnpj-status')).not.toContainText('inválido');   // valido: segue para a consulta (sem rede aqui, falha de conexao)
    await page.locator('button', { hasText: 'Salvar Configurações' }).click();
    expect((await lerLS(page, 'sc_empresa')).cnpj).toBe(ALFA_MASC);
    // aba Dados fiscais: o mesmo CNPJ, e digitar la tambem vira maiuscula
    await page.locator('.emp-tab-btn[data-tab="fiscal"]').click();
    await expect(page.locator('#fis-cnpj')).toHaveValue(ALFA_MASC);
    await page.locator('#fis-cnpj').fill('');
    await page.locator('#fis-cnpj').pressSequentially(ALFA);
    await expect(page.locator('#fis-cnpj')).toHaveValue(ALFA_MASC);
    // DV errado: a mensagem do nucleo, nas duas abas
    await page.locator('#fis-cnpj').fill('');
    await page.locator('#fis-cnpj').pressSequentially(RUIM);
    await expect(page.locator('#fis-cnpj-status')).toContainText('CNPJ inválido');
    await page.locator('.emp-tab-btn[data-tab="dados"]').click();
    await cnpj.fill('');
    await cnpj.pressSequentially(RUIM);
    await expect(page.locator('#emp-cnpj-status')).toContainText('CNPJ inválido');
});

test('empresa: CNPJ alfanumérico salvo em Dados fiscais continua com letras e máscara', async ({ page }) => {
    await semRede(page);
    await entrar(page, BASE, { sc_empresa: EMPRESA() });
    await page.goto(BASE + '/empresa.html#fiscal');
    await page.locator('#fis-cnpj').fill('');
    await page.locator('#fis-cnpj').pressSequentially(ALFA);
    await expect(page.locator('#fis-cnpj')).toHaveValue(ALFA_MASC);
    await page.locator('#fis-salvar').click();
    await expect(page.locator('#fis-pendencias')).toHaveCount(0);
    await expect.poll(async () => (await lerLS(page, 'sc_empresa')).cnpj).toBe(ALFA_MASC);
    await page.reload();
    await expect(page.locator('#fis-cnpj')).toHaveValue(ALFA_MASC);
});

test('destinatário: CNPJ alfanumérico na nota', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-d-doc').fill(ALFA);
    await expect(page.locator('#np-d-doc')).toHaveValue(ALFA_XML);
    await page.locator('#np-tpag').selectOption('91');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect(xml).toMatch(/<dest><CNPJ>12ABC34501DE35<\/CNPJ>/);
    await noXsd(xml, chaveDe(xml));
});

test('fornecedor: CNPJ alfanumérico', async ({ page }) => {
    await semRede(page);
    await entrar(page, BASE, { sc_forn: [{ id: 91, nome: 'LEGADO NUMERICO LTDA', cnpj: '12.345.678/0001-95' }], sc_cat: [], sc_mat: [], sc_pc: [] });
    await page.goto(BASE + '/fornecedores.html');
    await page.locator('#forn-cnpj').pressSequentially(ALFA);
    await expect(page.locator('#forn-cnpj')).toHaveValue(ALFA_MASC);
    await page.locator('#forn-nome').fill('FORNECEDOR ALFA LTDA');
    await page.locator('#forn-btn-salvar').click();
    await expect.poll(async () => (await lerLS(page, 'sc_forn')).length).toBe(2);
    expect((await lerLS(page, 'sc_forn')).find(f => f.nome === 'FORNECEDOR ALFA LTDA').cnpj).toBe(ALFA_MASC);
    await page.reload();
    await page.evaluate(() => editarFornecedor(JSON.parse(localStorage.getItem('sc_forn')).find(f => f.nome === 'FORNECEDOR ALFA LTDA').id));
    await expect(page.locator('#forn-cnpj')).toHaveValue(ALFA_MASC);
    // o mesmo CNPJ em outra grafia (sem mascara, minuscula) e duplicidade
    await page.evaluate(() => cancelarEdicaoFornecedor());
    await page.locator('#forn-cnpj').fill('');
    await page.locator('#forn-cnpj').pressSequentially('12ABC34501de35');
    await page.locator('#forn-nome').fill('OUTRO NOME LTDA');
    await page.locator('#forn-btn-salvar').click();
    await expect(page.getByText('CNPJ já cadastrado')).toBeVisible();
    expect((await lerLS(page, 'sc_forn')).length).toBe(2);
});

test('fornecedor: filtro por CNPJ acha o alfanumérico (em minúsculas) e o legado numérico com máscara', async ({ page }) => {
    await semRede(page);
    await entrar(page, BASE, { sc_forn: [{ id: 91, nome: 'LEGADO NUMERICO LTDA', cnpj: '12.345.678/0001-95' }, { id: 92, nome: 'ALFA LTDA', cnpj: ALFA_MASC }], sc_cat: [], sc_mat: [], sc_pc: [] });
    await page.goto(BASE + '/fornecedores.html');
    await page.locator('.forn-tab-btn[data-tab="novo"]').click();
    const busca = page.locator('#pc-busca-cnpj');
    await busca.pressSequentially('12abc345');
    await expect(busca).toHaveValue('12.ABC.345');
    await expect(page.locator('#pc-fornecedor')).toHaveValue('92');
    await busca.fill('');
    await busca.pressSequentially('12345678');
    await expect(page.locator('#pc-fornecedor')).toHaveValue('91');
});

test('cartão: credenciadora e recebedor alfanuméricos', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-tpag').selectOption('03');
    await page.locator('#np-fp-0-vpag').fill('500,00');
    await page.locator('#np-fp-0-mais > summary').click();
    await expect(page.locator('#np-fp-0-cartao')).toBeVisible();
    await page.locator('#np-fp-0-tpintegra').selectOption('1');
    await page.locator('#np-fp-0-tband').selectOption('06');
    await page.locator('#np-fp-0-caut').fill('A1B2C3');
    await page.locator('#np-fp-0-cnpjcard').pressSequentially(RUIM);
    await expect(page.locator('#np-fp-0-cnpjcard')).toHaveValue(RUIM.toUpperCase());
    await expect(page.locator('#np-bloqueios')).toBeVisible();
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-fp-0-cnpjcard').fill(ALFA);
    await page.locator('#np-fp-0-cnpjreceb').fill(ALFA2);
    await expect(page.locator('#np-fp-0-cnpjcard')).toHaveValue(ALFA_XML);
    await expect(page.locator('#np-fp-0-cnpjreceb')).toHaveValue('R55231B3000757');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<CNPJ>12ABC34501DE35</CNPJ>');
    expect(xml).toMatch(/<card><tpIntegra>1<\/tpIntegra><CNPJ>12ABC34501DE35<\/CNPJ><tBand>06<\/tBand><cAut>A1B2C3<\/cAut><CNPJReceb>R55231B3000757<\/CNPJReceb>/);
    await noXsd(xml, chaveDe(xml));
});

// ---------- consulta de CNPJ: resposta atrasada de um CNPJ que ja foi trocado nao vale ----------
const CNPJ_B = '11222333000181';
const corpoCnpj = (razao, fantasia) => JSON.stringify({ razao_social: razao, estabelecimento: { nome_fantasia: fantasia, cidade: { nome: 'Curitiba' }, estado: { sigla: 'PR' } } });
async function abrirCampo(page, aba, id) {
    await semRede(page);
    await entrar(page, BASE, { sc_empresa: {} });
    await page.goto(BASE + '/empresa.html');
    if (aba === 'fiscal') await page.locator('.emp-tab-btn[data-tab="fiscal"]').click();
    return page.locator('#' + id);
}
for (const [aba, id, pre] of [['dados', 'emp-cnpj', 'emp'], ['fiscal', 'fis-cnpj', 'fis']]) {
    test('consulta de CNPJ (' + id + '): resposta atrasada de um CNPJ valido nao apaga o aviso de CNPJ invalido digitado depois', async ({ page }) => {
        const campo = await abrirCampo(page, aba, id);
        let soltar; const portao = new Promise(r => { soltar = r; });
        let pedidos = 0;
        await page.route('https://publica.cnpj.ws/**', async r => { pedidos++; await portao; await r.fulfill({ status: 200, contentType: 'application/json', body: corpoCnpj('EMPRESA ATRASADA', 'FANTASIA ATRASADA') }); });
        await campo.pressSequentially(ALFA);                          // valido: a consulta sai e fica presa
        await expect.poll(() => pedidos).toBe(1);
        await campo.fill('');
        await campo.pressSequentially(RUIM);                          // DV errado
        const st = page.locator('#' + pre + '-cnpj-status');
        await expect(st).toContainText('CNPJ inválido — confira os caracteres.');
        soltar();
        await page.waitForTimeout(600);                                // a resposta velha chega agora
        await expect(st).toContainText('CNPJ inválido — confira os caracteres.');
        await expect(page.locator('#' + pre + '-fantasia')).toHaveValue('');
        await expect(page.locator('#' + pre + '-razao')).toHaveValue('');
    });
    test('consulta de CNPJ (' + id + '): resposta atrasada do CNPJ anterior nao preenche os campos de quem foi digitado depois', async ({ page }) => {
        const campo = await abrirCampo(page, aba, id);
        let soltar; const portao = new Promise(r => { soltar = r; });
        await page.route('https://publica.cnpj.ws/**', async r => {
            if (r.request().url().endsWith(CNPJ_B)) return r.fulfill({ status: 200, contentType: 'application/json', body: corpoCnpj('EMPRESA B', '') });
            await portao;
            await r.fulfill({ status: 200, contentType: 'application/json', body: corpoCnpj('EMPRESA A', 'FANTASIA A') });
        });
        await campo.pressSequentially(ALFA);                          // A: consulta presa
        await campo.fill('');
        await campo.pressSequentially(CNPJ_B);                        // B: outro CNPJ valido, responde logo
        await expect(page.locator('#' + pre + '-razao')).toHaveValue('EMPRESA B');
        soltar();
        await page.waitForTimeout(600);
        await expect(page.locator('#' + pre + '-fantasia')).toHaveValue('');   // nada de A
        await expect(page.locator('#' + pre + '-razao')).toHaveValue('EMPRESA B');
    });
}

test('campos de CNPJ não pedem teclado numérico', async ({ page }) => {
    await semRede(page);
    await entrar(page, BASE, { sc_empresa: { razao_social: 'Lírio Cortinas' }, sc_forn: [], sc_cat: [], sc_mat: [], sc_pc: [] });
    await page.goto(BASE + '/empresa.html');
    for (const id of ['emp-cnpj', 'fis-cnpj', 'nfe-id-adicional']) await expect(page.locator('#' + id), id).not.toHaveAttribute('inputmode', 'numeric');
    await page.goto(BASE + '/fornecedores.html');
    for (const id of ['forn-cnpj', 'pc-busca-cnpj']) await expect(page.locator('#' + id), id).not.toHaveAttribute('inputmode', 'numeric');
    // CPF, CEP, IE e telefone seguem so numeros onde ja eram
    await page.goto(BASE + '/empresa.html#fiscal');

    // nota do pedido
    await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-tpag').selectOption('03');
    await page.locator('#np-fp-0-mais > summary').click();
    for (const id of ['np-d-doc', 'np-op-idadic', 'np-fp-0-cnpjpag', 'np-fp-0-cnpjcard', 'np-fp-0-cnpjreceb']) await expect(page.locator('#' + id), id).not.toHaveAttribute('inputmode', 'numeric');
    await expect(page.locator('#np-d-cep')).toHaveAttribute('inputmode', 'numeric');
    await expect(page.locator('#np-d-ibge')).toHaveAttribute('inputmode', 'numeric');
});
