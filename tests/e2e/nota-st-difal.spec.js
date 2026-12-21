// Tela da nota (NF-e): ST, DIFAL e demais totais novos. Sem rede real: ViaCEP/BrasilAPI interceptados; a NF-e nunca e enviada.
// Os codigos fiscais abaixo sao so dados de teste.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);

const PEDIDOS = [{ id: 26701, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 100, maoObra: 0, amb: 'Sala',
    ambientes: [{ id: 1, amb: 'Sala', largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: 100 }], total_material: 100 }], itens: [] }];
const CLIENTES = (uf, cep) => [{ id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Cidade', uf, cep, email: 'maria@x.com' }];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: 'abc' };

function cortina(regime, ajusta) {
    let it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: regime === 'normal' ? '10' : '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    ajusta(it);
    it = PF.conferir(completarItem(it), 'Contador', new Date(2026, 11, 17), { itens: [it] }, regime);
    return { itens: [it] };
}
const EMPRESA = (regime, produtos) => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: '1234567890', regime,
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: produtos,
    nfe: { modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
        trib: { ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' } } });

const IBGE = { '13000000': '3509502', '80020310': '4106902' };
async function conferencia(page, empresa, clientes) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: 'SP', ibge: IBGE[cep] || '3509502' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS, sc_cli: clientes, sc_empresa: empresa });
    await page.goto(BASE + '/pedidos.html');
    await page.locator('button[aria-label="Ações do pedido #26701"]').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
}
// monta o XML de ensaio com o que esta na tela (o mesmo caminho do botao Enviar, sem enviar nada)
function xmlDaTela(page) {
    return page.evaluate(() => {
        const dest = {};
        document.querySelectorAll('[id^="np-d-"]').forEach(e => { if (e.tagName === 'INPUT' || e.tagName === 'SELECT') dest[e.id.slice(5)] = e.value; });
        const emp = JSON.parse(localStorage.getItem('sc_empresa'));
        const ped = JSON.parse(localStorage.getItem('sc_ped'))[0];
        const m = NotaPedidoCore.montar({ pedido: ped, empresa: emp, destinatario: dest });
        const r = NfeXmlCore.montar({ montagem: m, empresa: emp, destinatario: dest, pedidoId: ped.id, numero: 1, serie: 1, cnf: '40123456', dhEmi: new Date(),
            ambiente: 'homologacao', pagamento: { tPag: '17', indPag: '0' }, frete: { modFrete: '9' }, versao: '1.0.0' });
        return { ok: r.ok, erros: r.erros, xml: r.xml || '' };
    });
}

test('produto com ST (CST 10): a tela mostra ICMS ST R$ 7,20 e o XML de ensaio sai com vST', async ({ page }) => {
    const prod = cortina('normal', it => Object.assign(it.icms, { aliq: '18', p_icms: '18', mod_bc: '3', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' }));
    await conferencia(page, EMPRESA('normal', prod), CLIENTES('PR', '80020310'));
    await expect(page.locator('#np-totais')).toContainText('ICMS ST R$ 7,20');
    await expect(page.locator('#np-totais')).toContainText('IBS R$ 0,10 · CBS R$ 0,90');
    await expect(page.locator('#np-totais')).not.toContainText('DIFAL destino');
    const r = await xmlDaTela(page);
    expect(r.erros || []).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.xml).toContain('<vST>7.20</vST>');
});

test('consumidor sem IE em outra UF com DIFAL no bloco da UF: monta sem bloqueio, mostra DIFAL e o XML tem ICMSUFDest', async ({ page }) => {
    const prod = cortina('simples', it => { it.icms_uf = { SP: Object.assign({}, it.icms, { p_icms_uf_dest: '18', p_icms_inter: '12', difal_base: 'unica' }) }; });
    await conferencia(page, EMPRESA('simples', prod), CLIENTES('SP', '13000-000'));
    await expect(page.locator('#np-d-uf')).toHaveValue('SP');
    await expect(page.locator('#np-bloqueios')).not.toContainText('DIFAL');
    await expect(page.locator('#np-totais')).toContainText('DIFAL destino R$ 6,00');
    const r = await xmlDaTela(page);
    expect(r.erros || []).toEqual([]);
    expect(r.xml).toContain('<ICMSUFDest>');
});

test('consumidor sem IE em outra UF sem DIFAL cadastrado: o bloqueio da tela pede o DIFAL da UF', async ({ page }) => {
    const prod = cortina('simples', () => {});
    await conferencia(page, EMPRESA('simples', prod), CLIENTES('SP', '13000-000'));
    await expect(page.locator('#np-bloqueios')).toContainText('Produto fiscal "Cortina sob medida": informe o DIFAL para a UF de destino SP.');
    await expect(page.locator('#np-totais')).not.toContainText('DIFAL destino');
});
