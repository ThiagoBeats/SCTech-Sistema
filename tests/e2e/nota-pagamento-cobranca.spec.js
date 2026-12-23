// NF-e parte 4a: lista de formas de pagamento (valor, mais detalhes, cartao), troco e cobranca (fatura e duplicatas) com o botao
// "Trazer as parcelas do Financeiro". Sem rede real: ViaCEP/BrasilAPI e a SEFAZ sao interceptados (page.route). Relogio fixo em 22/12/2026.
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
const PID = 27401;

// 10 unidades de um produto avulso (material m1), R$ 500,00: cliente do Parana (mesma UF da empresa, sem DIFAL)
const PEDIDOS = [
    { id: PID, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', financeiro_gerado: true, valor: 500, maoObra: 0, desconto_valor: 0, amb: '', ambientes: [], itens: [{ materialId: 'm1', quantidade: 10, subtotal: 500 }] },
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

// parcelas do Financeiro: duas em aberto (fora de ordem de vencimento), uma paga e uma cancelada
const CR = [
    { id: 1, pedido_id: PID, valor: 300, data_vencimento: '2027-02-10', status: 'Pendente' },
    { id: 2, pedido_id: PID, valor: 200, data_vencimento: '2027-01-10', status: 'Pendente' },
    { id: 3, pedido_id: PID, valor: 100, data_vencimento: '2026-12-01', status: 'Pago' },
    { id: 4, pedido_id: PID, valor: 50, data_vencimento: '2027-03-10', status: 'Cancelado' },
    { id: 5, pedido_id: 99999, valor: 70, data_vencimento: '2027-01-05', status: 'Pendente' }];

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
async function abrirNota(page, extras) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: 'PR', ibge: '4106902' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_ped: PEDIDOS, sc_cli: CLIENTES, sc_empresa: EMPRESA() }, extras || {}));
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
const tentativas = async page => (await lerLS(page, 'sc_ped')).find(p => p.id === PID).nfe_tentativas || [];
const enviar = async page => { await page.locator('#np-enviar-nfe').click(); await expect(page.locator('#np-resultado-ok')).toBeVisible(); };

test('pagamento: começa com uma linha vazia, sem cartão nem bandeira pré-escolhidos', async ({ page }) => {
    await sefazFalsa(page);
    await abrirNota(page);
    await expect(page.locator('#np-tpag')).toHaveValue('');
    await expect(page.locator('#np-tpag option').first()).toHaveText('Escolha…');
    await expect(page.locator('#np-fp-0-tpintegra')).toHaveValue('');
    await expect(page.locator('#np-fp-0-tpintegra option').first()).toHaveText('Não informar');
    expect(await page.locator('#np-fp-0-tpintegra option').count()).toBe(3);   // Não informar, 1 e 2 (tabela carregada)
    await expect(page.locator('#np-fp-0-tband')).toHaveValue('');
    await expect(page.locator('#np-fp-0-tband option').first()).toHaveText('Não informar');
    expect(await page.locator('#np-fp-0-tband option').count()).toBeGreaterThan(20);
    await expect(page.locator('#np-fp-0-vpag')).toHaveValue('');
    await expect(page.locator('#np-troco')).toHaveValue('');
    await expect(page.locator('#np-cobr')).not.toHaveAttribute('open', /.*/);
    await expect(page.locator('#np-cobr-nfat')).toHaveValue('');
    await expect(page.locator('#np-cobr-dup-lista > *')).toHaveCount(0);
    await expect(page.locator('#np-fp-0-rem')).toHaveCount(0);
    await expect(page.locator('#np-fp-0-mais')).not.toHaveAttribute('open', /.*/);
    await expect(page.locator('#np-fp-0-cartao')).toBeHidden();
});

test('pagamento: duas formas (PIX e cartão com bandeira)', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-fp-0-vpag').fill('250,00');
    await page.locator('#np-fp-add').click();
    await expect(page.locator('#np-fp-0-rem')).toHaveCount(1);
    await page.locator('#np-fp-1-tpag').selectOption('03');
    await page.locator('#np-fp-1-vpag').fill('250,00');
    await page.locator('#np-fp-1-mais > summary').click();
    await expect(page.locator('#np-fp-1-cartao')).toBeVisible();
    await page.locator('#np-fp-1-tpintegra').selectOption('2');
    await page.locator('#np-fp-1-tband').selectOption('06');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    // tpIntegra 1 sem CNPJ da credenciadora nem autorizacao: rejeicao 392
    await page.locator('#np-fp-1-tpintegra').selectOption('1');
    await expect(page.locator('#np-erros')).toContainText('rejeição 392');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-fp-1-tpintegra').selectOption('2');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect((xml.match(/<detPag>/g) || []).length).toBe(2);
    expect(xml).toContain('<card><tpIntegra>2</tpIntegra><tBand>06</tBand></card>');
    expect(xml).toContain('<vPag>250.00</vPag>');
    await noXsd(xml, chaveDe(xml));
    const t = (await tentativas(page))[0];
    expect(t.pagamento.linhas.length).toBe(2);
    expect(t.pagamento.linhas[1].card.tBand).toBe('06');
});

test('pagamento: erros exatos de totais e troco', async ({ page }) => {
    await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-fp-0-vpag').fill('400,00');
    await expect(page.locator('#np-erros')).toContainText('Pagamento: a soma das formas de pagamento (R$ 400,00) é menor que o total da nota (R$ 500,00) (rejeição 865).');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-fp-0-vpag').fill('600,00');
    await expect(page.locator('#np-erros')).toContainText('Pagamento: a soma das formas de pagamento (R$ 600,00) passa do total da nota (R$ 500,00); informe o troco (rejeição 866).');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-troco').fill('90,00');
    await expect(page.locator('#np-erros')).toContainText('Pagamento: o troco deve ser R$ 100,00, a soma das formas menos o total da nota (rejeição 869).');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-troco').fill('100,00');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    // dados de cartao e depois a forma trocada para 01: o nucleo diz 963 e nada e apagado
    await page.locator('#np-fp-0-mais > summary').click();
    await page.locator('#np-fp-0-tpintegra').selectOption('2');
    await page.locator('#np-fp-0-tband').selectOption('06');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await page.locator('#np-tpag').selectOption('01');
    await expect(page.locator('#np-erros')).toContainText('esta forma de pagamento não aceita os dados do cartão; apague-os (rejeição 963).');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await expect(page.locator('#np-fp-0-cartao')).toBeVisible();
    await expect(page.locator('#np-fp-0-tpintegra')).toHaveValue('2');
    await expect(page.locator('#np-fp-0-tband')).toHaveValue('06');
});

test('pagamento: forma 91 e troco no envio', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-tpag').selectOption('91');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<tPag>91</tPag><vPag>0.00</vPag>');
    await noXsd(xml, chaveDe(xml));
});

test('pagamento: valor maior com troco vai no XML', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-tpag').selectOption('01');
    await page.locator('#np-fp-0-vpag').fill('600,00');
    await page.locator('#np-troco').fill('100,00');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<vPag>600.00</vPag></detPag><vTroco>100.00</vTroco></pag>');
    await noXsd(xml, chaveDe(xml));
    expect((await tentativas(page))[0].pagamento.vTroco).toBe('100,00');
});

test('cobrança: trazer do Financeiro, editar e enviar', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page, { sc_cr: CR });
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-cobr-dup-lista > *')).toHaveCount(0);   // nada trazido sem o clique
    await expect(page.locator('#np-cobr-nfat')).toHaveValue('');
    await page.locator('#np-cobr > summary').click();
    await page.locator('#np-cobr-trazer').click();
    await expect(page.locator('#np-cobr-dup-lista .np-dup-linha')).toHaveCount(2);
    await expect(page.locator('#np-cobr-dup-0-ndup')).toHaveValue('001');
    await expect(page.locator('#np-cobr-dup-0-dvenc')).toHaveValue('2027-01-10');
    await expect(page.locator('#np-cobr-dup-0-vdup')).toHaveValue('200,00');
    await expect(page.locator('#np-cobr-dup-1-ndup')).toHaveValue('002');
    await expect(page.locator('#np-cobr-dup-1-dvenc')).toHaveValue('2027-02-10');
    await expect(page.locator('#np-cobr-dup-1-vdup')).toHaveValue('300,00');
    await expect(page.locator('#np-cobr-vorig')).toHaveValue('500,00');
    await expect(page.locator('#np-cobr-vliq')).toHaveValue('500,00');
    await expect(page.locator('#np-cobr-nfat')).toHaveValue('');
    await expect(page.locator('#np-erros')).toContainText('rejeição 905');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-cobr-nfat').fill('1001');
    await page.locator('#np-cobr-dup-1-dvenc').fill('2027-02-15');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    // com cobranca digitada, trazer de novo pede confirmacao; Cancelar nao muda nada
    await page.locator('#np-cobr-trazer').click();
    await expect(page.locator('#sc-modal-msg')).toHaveText('Substituir a fatura e as duplicatas pelas parcelas em aberto do Financeiro?');
    await page.locator('#sc-modal-cancel').click();
    await expect(page.locator('#np-cobr-dup-1-dvenc')).toHaveValue('2027-02-15');
    await expect(page.locator('#np-cobr-nfat')).toHaveValue('1001');
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect(xml).toMatch(/<\/transp><cobr><fat><nFat>1001<\/nFat><vOrig>500\.00<\/vOrig><vLiq>500\.00<\/vLiq><\/fat><dup><nDup>001<\/nDup><dVenc>2027-01-10<\/dVenc><vDup>200\.00<\/vDup><\/dup><dup><nDup>002<\/nDup><dVenc>2027-02-15<\/dVenc><vDup>300\.00<\/vDup><\/dup><\/cobr><pag>/);
    await noXsd(xml, chaveDe(xml));
    const t = (await tentativas(page))[0];
    expect(t.cobranca.fat.nFat).toBe('1001');
    expect(t.cobranca.dup.length).toBe(2);
});

test('cobrança: pedido sem parcelas em aberto só mostra o aviso', async ({ page }) => {
    await sefazFalsa(page);
    await abrirNota(page, { sc_cr: CR.filter(c => c.pedido_id !== PID) });
    await page.locator('#np-cobr > summary').click();
    await page.locator('#np-cobr-nfat').fill('777');
    await page.locator('#np-cobr-trazer').click();
    await expect(page.locator('#np-cobr-aviso')).toContainText('Este pedido não tem parcelas em aberto no Financeiro.');
    await expect(page.locator('#np-cobr-nfat')).toHaveValue('777');
    await expect(page.locator('#np-cobr-vorig')).toHaveValue('');
    await expect(page.locator('#np-cobr-dup-lista > *')).toHaveCount(0);
});

test('cobrança: "+ duplicata" em branco não gera erro nem tag', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-cobr > summary').click();
    await page.locator('#np-cobr-add').click();
    await page.locator('#np-cobr-add').click();
    await page.locator('#np-cobr-add').click();
    await expect(page.locator('#np-cobr-dup-0-ndup')).toHaveValue('001');
    await expect(page.locator('#np-cobr-dup-2-ndup')).toHaveValue('003');
    await expect(page.locator('#np-erros')).toHaveCount(0);
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await enviar(page);
    expect(sefaz.xmls[0]).not.toContain('<cobr>');
    expect((await tentativas(page))[0].cobranca).toBeUndefined();
});

test('nota sem nada novo: XML igual ao de antes', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirNota(page);
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-indpag')).toHaveValue('0');
    await enviar(page);
    const xml = sefaz.xmls[0];
    expect(xml).toContain('<pag><detPag><indPag>0</indPag><tPag>17</tPag><vPag>500.00</vPag></detPag></pag>');
    for (const tag of ['<dPag>', '<card', 'vTroco', '<cobr', 'CNPJPag']) expect(xml).not.toContain(tag);
    await noXsd(xml, chaveDe(xml));
});
