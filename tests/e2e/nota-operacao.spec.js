// Bloco "Operacao" da nota do pedido (NF-e parte 3a): natureza, finalidade, tipo, consumidor final, presenca, IE, intermediador,
// CFOP por item e notas referenciadas. Sem rede real: ViaCEP/BrasilAPI e a SEFAZ sao interceptados (page.route). Codigos fiscais: so dados de teste.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const NX = require(path.join(process.env.TESTDIR || __dirname, '../../js/nfe-xml-core.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();   // tabelas fiscais no Node (PF.conferir valida os codigos)

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = [
    { id: 27001, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 100, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 100)], itens: [] },   // SP, outra UF
    { id: 27002, clienteId: 2, clienteNome: 'Joao do Parana', status: 'Medição', valor: 100, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 100)], itens: [] },   // PR, mesma UF
];
const CLIENTES = [
    { id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' },
    { id: 2, nome: 'Joao do Parana', cpf: '529.982.247-25', rua: 'Rua B', numero: '20', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR', cep: '80020-310' },
];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

function cortina() {
    let it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    it.icms_uf = { SP: Object.assign({}, it.icms, { p_icms_uf_dest: '18', p_icms_inter: '12', difal_base: 'unica' }) };   // DIFAL cadastrado para SP
    it = PF.conferir(completarItem(it), 'Contador', new Date(2026, 11, 17), { itens: [it] }, 'simples');
    return { itens: [it] };
}
const EMPRESA = (indPres) => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'simples',
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: cortina(),
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
        trib: { ind_pres: indPres || '1', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } } });

// SEFAZ falsa: so o que o envio usa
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

const IBGE = { '13000000': '3509502', '80020310': '4106902' };
async function conferencia(page, id, empresa) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: 'SP', ibge: IBGE[cep] || '3509502' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS, sc_cli: CLIENTES, sc_empresa: empresa || EMPRESA() });
    await semearCertificado(page);
    await page.goto(BASE + '/pedidos.html');
    await page.locator(`button[aria-label="Ações do pedido #${id}"]`).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).not.toHaveValue('');
}
const chaveCom = (nNF, dvErrado) => {
    const c43 = '41' + '2612' + '12345678000195' + '55' + '001' + String(nNF).padStart(9, '0') + '1' + '12345678';
    const dv = NX.dv(c43);
    return c43 + (dvErrado ? (dv + 1) % 10 : dv);
};

test('operação: bloco vem preenchido com os padrões da empresa', async ({ page }) => {
    await conferencia(page, 27002, EMPRESA('2'));
    await expect(page.locator('#np-op')).toBeVisible();
    await expect(page.locator('#np-op-natop')).toHaveValue('Venda de mercadoria');
    await expect(page.locator('#np-op-fin')).toHaveValue('1');
    await expect(page.locator('#np-op-tpnf')).toHaveValue('1');
    await expect(page.locator('#np-op-tpnf')).toBeDisabled();   // so as finalidades 3 e 4 escolhem o tipo
    await expect(page.locator('#np-op-indfinal')).toHaveValue('1');
    await expect(page.locator('#np-op-indpres')).toHaveValue('2');
    await expect(page.locator('#np-op-iedest')).toHaveValue('9');
    await expect(page.locator('#np-op-fin option')).toHaveCount(1);   // a emissao normal so oferece a finalidade 1
});

test('operação: natureza vazia bloqueia o envio com a mensagem', async ({ page }) => {
    await conferencia(page, 27002);
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-op-natop').fill('');
    await expect(page.locator('#np-erros')).toContainText('Operação: informe a natureza da operação.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-op-natop').fill('Venda de cortina');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
});

test('operação: consumidor final não muda o ICMS mas muda o DIFAL', async ({ page }) => {
    await conferencia(page, 27001);   // cliente de SP, sem IE: operacao interestadual a nao contribuinte
    await expect(page.locator('#np-totais')).toContainText('DIFAL destino R$ 6,00');
    await page.locator('#np-op-indfinal').selectOption('0');
    await expect(page.locator('#np-erros')).toContainText('Operação: destinatário não contribuinte do ICMS precisa ser consumidor final.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    // contribuinte (IE com digitos, indicador 1): consumidor final "Nao" vale e o DIFAL do consumidor final nao se aplica
    await page.locator('#np-d-ie').fill('110042490114');
    await expect(page.locator('#np-op-iedest')).toHaveValue('1');
    await expect(page.locator('#np-erros')).not.toContainText('Operação:');
    await expect(page.locator('#np-totais')).not.toContainText('DIFAL destino');
});

test('operação: IE do destinatário só oferece o permitido', async ({ page }) => {
    await conferencia(page, 27002);
    await expect(page.locator('#np-op-iedest option')).toHaveCount(2);
    await expect(page.locator('#np-op-iedest option')).toHaveText(['2 — Contribuinte isento de inscrição', '9 — Não Contribuinte']);
    await page.locator('#np-d-ie').fill('110042490114');
    await expect(page.locator('#np-op-iedest option')).toHaveCount(1);
    await expect(page.locator('#np-op-iedest')).toHaveValue('1');
    await page.locator('#np-d-ie').fill('isento');
    await expect(page.locator('#np-op-iedest option')).toHaveCount(1);
    await expect(page.locator('#np-op-iedest')).toHaveValue('2');
    await page.locator('#np-d-ie').fill('');
    await expect(page.locator('#np-op-iedest option')).toHaveCount(2);
    await expect(page.locator('#np-op-iedest')).toHaveValue('2');   // a escolha que ainda vale fica
    await page.locator('#np-op-iedest').selectOption('9');
    await page.locator('#np-d-ie').fill('110042490114');
    await page.locator('#np-d-ie').fill('');
    await expect(page.locator('#np-op-iedest')).toHaveValue('9');   // saiu do que valia: volta ao padrao da IE vazia
});

test('operação: intermediador aparece com presença 2 e o XML enviado leva infIntermed', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await conferencia(page, 27002);
    await expect(page.locator('#np-op-intermed')).toBeHidden();   // presenca 1
    await page.locator('#np-op-indpres').selectOption('2');
    await expect(page.locator('#np-op-intermed')).toBeVisible();
    await expect(page.locator('#np-erros')).toContainText('Operação: informe se houve intermediador (obrigatório para presença 2, 3, 4 ou 9).');
    await expect(page.locator('#np-op-intermed-cnpj')).toBeHidden();
    await page.locator('#np-op-intermed').selectOption('1');
    await expect(page.locator('#np-op-intermed-cnpj')).toBeVisible();
    await expect(page.locator('#np-op-intermed-id')).toBeVisible();
    await expect(page.locator('#np-erros')).toContainText('Intermediador: informe o CNPJ.');
    await page.locator('#np-op-intermed-cnpj').fill('12.345.678/0001-95');
    await page.locator('#np-op-intermed-id').fill('LOJA-VIRTUAL-1');
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-ok')).toBeVisible();
    expect(sefaz.xmls).toHaveLength(1);
    expect(sefaz.xmls[0]).toContain('<indPres>2</indPres><indIntermed>1</indIntermed>');
    expect(sefaz.xmls[0]).toContain('<infIntermed><CNPJ>12345678000195</CNPJ><idCadIntTran>LOJA-VIRTUAL-1</idCadIntTran></infIntermed>');
    // voltar a presenca 1 some com o intermediador
    const t = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped')).find(p => p.id === 27002).nfe_tentativas[0]);
    expect(t.operacao.indPres).toBe('2');
    expect(t.operacao.intermed).toEqual({ cnpj: '12345678000195', id: 'LOJA-VIRTUAL-1' });
});

test('cfop: coluna vem do produto e é editável', async ({ page }) => {
    await conferencia(page, 27002);   // mesma UF
    await expect(page.locator('#np-cfop-0')).toHaveValue('5102');
    await page.locator('#np-cfop-0').fill('6102');
    await expect(page.locator('#np-cfop-0')).toBeFocused();   // redesenhar a tabela nao tira o foco
    await expect(page.locator('#np-erros')).toContainText('Item 1: operação dentro do estado pede CFOP interno (1xxx ou 5xxx); o CFOP 6102 é interestadual.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-cfop-0').fill('5');
    await page.locator('#np-cfop-0').fill('5405');
    await expect(page.locator('#np-erros')).not.toContainText('Item 1:');
    await page.locator('#np-cfop-0').fill('');
    await expect(page.locator('#np-erros')).toContainText('Item 1: informe o CFOP.');
});

test('nfref: adicionar e remover referências', async ({ page }) => {
    await conferencia(page, 27002);
    await expect(page.locator('#np-op-nfref-0-tipo')).toHaveCount(0);
    await page.locator('#np-op-nfref-add').click();
    await expect(page.locator('#np-op-nfref-0-tipo')).toHaveValue('refNFe');
    await expect(page.locator('#np-erros')).toContainText('Nota referenciada 1: a chave de acesso deve ter 44 caracteres.');
    await page.locator('#np-op-nfref-0-chave').fill(chaveCom(77, true));
    await expect(page.locator('#np-erros')).toContainText('Nota referenciada 1: o dígito verificador da chave está errado.');
    await page.locator('#np-op-nfref-0-chave').fill(chaveCom(77, false));
    await expect(page.locator('#np-erros')).not.toContainText('Nota referenciada');
    // outro tipo: campos da NF de papel
    await page.locator('#np-op-nfref-0-tipo').selectOption('refNF');
    for (const k of ['cuf', 'aamm', 'cnpj', 'mod', 'serie', 'nnf']) await expect(page.locator('#np-op-nfref-0-' + k)).toBeVisible();
    await expect(page.locator('#np-op-nfref-0-chave')).toHaveCount(0);
    await expect(page.locator('#np-erros')).toContainText('Nota referenciada 1: informe a UF do emitente.');
    await page.locator('#np-op-nfref-0-cuf').selectOption('41');
    await page.locator('#np-op-nfref-0-aamm').fill('2613');
    await expect(page.locator('#np-erros')).toContainText('Nota referenciada 1: informe o mês e o ano (AAMM) com mês de 01 a 12.');
    await page.locator('#np-op-nfref-0-aamm').fill('2612');
    await page.locator('#np-op-nfref-0-cnpj').fill('12345678000195');
    await page.locator('#np-op-nfref-0-mod').selectOption('01');
    await page.locator('#np-op-nfref-0-serie').fill('1');
    await page.locator('#np-op-nfref-0-nnf').fill('55');
    await expect(page.locator('#np-erros')).not.toContainText('Nota referenciada');
    // remover limpa
    await page.locator('#np-op-nfref-0-tipo').selectOption('refNFe');
    await expect(page.locator('#np-erros')).toContainText('Nota referenciada 1:');
    await page.locator('#np-op-nfref-0-rem').click();
    await expect(page.locator('#np-op-nfref-0-tipo')).toHaveCount(0);
    await expect(page.locator('#np-erros')).not.toContainText('Nota referenciada');
});
