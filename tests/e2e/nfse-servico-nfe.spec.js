// NFS-e com "A empresa emite NF-e" ligada: a NFS-e sai so com o servico (mao de obra - sua parte do desconto).
// Sem rede real: ViaCEP e BrasilAPI sao interceptados; nada e emitido (so se abre a tela e se le o XML da DPS).
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 1, 10, 0, 0);

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
// 3000 de pecas + 600 de mao de obra - 360 de desconto = 3240; servico = 600 - 360 * 600 / 3600 = 540
const PEDIDOS = () => [
    { id: 26501, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3240, maoObra: 600, desconto_valor: 360, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] },
    { id: 26502, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3000, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] },
    // valor salvo (4000) nao fecha com 3000 de pecas + 600 de mao de obra
    { id: 26503, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 4000, maoObra: 600, desconto_valor: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] },
];
const CLIENTES = [{ id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' }];
const FISCAL_OK = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: 'abc' };
const EMPRESA = extra => Object.assign({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95', fiscal: FISCAL_OK(), certificado: CERT }, extra || {});
const VIACEP = { cep: '13000-000', logradouro: 'Rua A', bairro: 'Centro', localidade: 'Campinas', uf: 'SP', ibge: '3509502' };

async function abrir(page, empresa) {
    await page.route('https://viacep.com.br/**', r => r.fulfill({ json: VIACEP }));
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS(), sc_cli: CLIENTES, sc_empresa: empresa });
    await page.goto(BASE + '/pedidos.html');
}
async function abrirTela(page, id) {
    await page.locator(`button[aria-label="Ações do pedido #${id}"]`).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
    if (await page.locator('#nh-emitir-nota').count()) {
        await page.locator('#nh-emitir-nota').click();
        await expect(page.locator('#nota-pedido')).toBeVisible();
        if (await page.locator('#np-abrir-nfse').count()) await page.locator('#np-abrir-nfse').click();
        else await page.evaluate(id => { _nfFechar('nota-pedido'); NfseEmissao.abrir(id); }, id);   // sem mao de obra a conferencia nao tem o botao
    } else await page.locator('#nh-emitir').click();
    await expect(page.locator('#nfse-emissao')).toBeVisible();
}

test('NF-e ligada: a NFS-e leva so o servico (mao de obra menos a parte do desconto), na tela e no XML', async ({ page }) => {
    await abrir(page, EMPRESA({ nfe: { emite: true } }));
    await abrirTela(page, 26501);
    await expect(page.locator('#ne-valores')).toContainText('Serviço do pedido (valor da nota)');
    await expect(page.locator('#ne-valores')).toContainText('R$ 540,00');
    await expect(page.locator('#ne-valores')).not.toContainText('Total do pedido');
    await expect(page.locator('#ne-desc')).toHaveValue('Instalação de cortinas\nMão de obra / instalação — R$ 600,00\nDesconto — -R$ 60,00\nPedido #26501');
    await expect(page.locator('#ne-pend-ok')).toBeVisible();
    await expect(page.locator('#ne-emitir')).toBeEnabled();
    await page.locator('#ne-ver-xml').click();
    await expect(page.locator('#ne-xml-pre')).toContainText('<vServ>540.00</vServ>');
});

test('NF-e ligada e pedido sem mao de obra: nao ha NFS-e e Emitir fica desligado', async ({ page }) => {
    await abrir(page, EMPRESA({ nfe: { emite: true } }));
    await abrirTela(page, 26502);
    await expect(page.locator('#ne-pendencias')).toContainText('Este pedido não tem mão de obra/instalação: não há NFS-e.');
    await expect(page.locator('#ne-emitir')).toBeDisabled();
});

test('NF-e desligada: a NFS-e sai com o total do pedido, como sempre', async ({ page }) => {
    await abrir(page, EMPRESA());
    await abrirTela(page, 26501);
    await expect(page.locator('#ne-valores')).toContainText('Total do pedido (valor da nota)');
    await expect(page.locator('#ne-valores')).toContainText('R$ 3.240,00');
    await expect(page.locator('#ne-emitir')).toBeEnabled();
    await page.locator('#ne-ver-xml').click();
    await expect(page.locator('#ne-xml-pre')).toContainText('<vServ>3240.00</vServ>');
});

test('NF-e ligada e valores do pedido que nao fecham: a NFS-e mostra o aviso e nao deixa enviar', async ({ page }) => {
    await abrir(page, EMPRESA({ nfe: { emite: true } }));
    await abrirTela(page, 26503);
    await expect(page.locator('#ne-pendencias')).toContainText('Os valores do pedido não fecham com as peças, a mão de obra e o desconto; salve o pedido de novo.');
    await expect(page.locator('#ne-emitir')).toBeDisabled();
});
