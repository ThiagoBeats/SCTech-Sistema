// Entrega 2 da NFS-e: tela de emissao no pedido (Acoes > Notas fiscais). O envio so existe na entrega 3.
// Relogio fixo: 01/12/2026. Sem rede real: ViaCEP e BrasilAPI sao interceptados.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 1, 10, 0, 0);

const amb = (nome, l, a, v, tec) => ({ id: 1, amb: nome, largura: l, altura: a, calculado: true, tecidos: [{ tecidoNome: tec || 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = () => [
    { id: 26401, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3450, amb: 'Sala, Quarto, Cozinha',
        ambientes: [amb('Sala', 3.2, 2.6, 1500), amb('Quarto', 2.5, 2.5, 1200, 'Blackout Cinza'), amb('Cozinha', 1.8, 1.4, 750)], itens: [] },
    { id: 26403, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Orçamento', valor: 500, amb: 'Cozinha' },
];
const CLIENTES = [{ id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' }];
const FISCAL_OK = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: '' },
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
    await entrar(page, BASE, { sc_ped: PEDIDOS(), sc_cli: CLIENTES, sc_empresa: empresa || EMPRESA() });
    await page.goto(BASE + '/pedidos.html');
}
const menuPed = (page, id) => page.locator(`button[aria-label="Ações do pedido #${id}"]`);
async function abrirTela(page, id) {
    await menuPed(page, id || 26401).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();   // entrega 4: a acao abre o historico; Emitir NFS-e abre a tela de emissao
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#nfse-emissao')).toBeVisible();
}

test('Acoes > Notas fiscais abre a tela preenchida: ambiente, prestador, tomador, discriminacao por ambiente e total', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await expect(page.locator('#nfse-emissao h3')).toContainText('Emitir NFS-e — Pedido #26401');
    await expect(page.locator('#ne-ambiente')).toHaveText('TESTES — sem valor');
    await expect(page.locator('#ne-prestador')).toContainText('CORTINAS EXEMPLO LTDA');
    await expect(page.locator('#ne-prestador')).toContainText('12.345.678/0001-95');
    await expect(page.locator('#ne-prestador')).toContainText('ME/EPP');
    await expect(page.locator('#ne-editar-fiscal')).toHaveAttribute('href', 'empresa.html#fiscal');
    await expect(page.locator('#ne-tom-nome')).toHaveValue('Maria da Silva');
    await expect(page.locator('#ne-tom-doc')).toHaveValue('12345678909');
    await expect(page.locator('#ne-tom-cidade')).toHaveValue('Campinas');
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');   // vem do CEP do cadastro (ViaCEP simulado)
    await expect(page.locator('#ne-ctribnac')).toHaveText('140101');
    const desc = await page.locator('#ne-desc').inputValue();
    expect(desc).toBe(['Cortina Sala — 3,20 m × 2,60 m — R$ 1.500,00', 'Cortina Quarto — 2,50 m × 2,50 m — R$ 1.200,00', 'Cortina Cozinha — 1,80 m × 1,40 m — R$ 750,00', 'Pedido #26401'].join('\n'));
    expect(desc).not.toMatch(/Linho|Blackout/);
    await expect(page.locator('#ne-valores')).toContainText('R$ 3.450,00');
    await expect(page.locator('#ne-valores')).toContainText('alíquota não informada');
    await expect(page.locator('#ne-valores')).toContainText('6% (Simples Nacional)');
    await expect(page.locator('#ne-pend-ok')).toBeVisible();
    await expect(page.locator('#ne-emitir')).toBeEnabled();
});

test('Ver XML da DPS mostra a previa e editar a discriminacao muda a previa', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');
    await page.locator('#ne-ver-xml').click();
    const pre = page.locator('#ne-xml-pre');
    await expect(pre).toBeVisible();
    await expect(pre).toContainText('<vServ>3450.00</vServ>');
    await expect(pre).toContainText('<dhEmi>2026-12-01T09:58:00-03:00</dhEmi>');
    await expect(pre).toContainText('DPS4106902' + '2' + '12345678000195' + '00001' + '000000000000042');
    await expect(pre).not.toContainText('Signature');
    await page.locator('#ne-desc').fill('Cortinas da sala e quartos, conforme combinado.');
    await expect(pre).toContainText('Cortinas da sala e quartos, conforme combinado.');
    await expect(page.locator('#ne-desc-cont')).toHaveText('47 / 1000');
    await page.locator('#ne-desc').fill('x'.repeat(1001));
    await expect(page.locator('#ne-pendencias')).toContainText('passa de 1000 caracteres');
    await expect(page.locator('#ne-emitir')).toBeDisabled();
});

test('configuracao incompleta bloqueia o botao e lista o que falta com link', async ({ page }) => {
    await abrir(page, EMPRESA({ fiscal: { municipio_ibge: '4106902', uf: 'PR', op_simples: '' }, certificado: null }));
    await abrirTela(page);
    await expect(page.locator('#ne-emitir')).toBeDisabled();
    await expect(page.locator('#ne-pendencias')).toContainText('Escolha a situação no Simples Nacional');
    await expect(page.locator('#ne-pendencias')).toContainText('código de tributação nacional tem 6 dígitos');
    await expect(page.locator('#ne-pendencias')).toContainText('Anexe o certificado digital A1');
    await expect(page.locator('#ne-pend-link')).toHaveAttribute('href', 'empresa.html#fiscal');
    await page.locator('#ne-emitir').click({ force: true });
    await expect(page.locator('#sc-modal-msg')).toHaveCount(0);
});

test('certificado vencido bloqueia (relogio 01/12/2026)', async ({ page }) => {
    await abrir(page, EMPRESA({ certificado: Object.assign({}, CERT, { valido_ate: '2026-11-30' }) }));
    await abrirTela(page);
    await expect(page.locator('#ne-pendencias')).toContainText('certificado digital A1 está vencido');
    await expect(page.locator('#ne-emitir')).toBeDisabled();
});

test('pendencias da nota: tomador sem CPF/CNPJ e sem numero bloqueiam; preencher libera', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await expect(page.locator('#ne-emitir')).toBeEnabled();
    await page.locator('#ne-tom-doc').fill('');
    await expect(page.locator('#ne-pendencias')).toContainText('Tomador: informe o CPF ou o CNPJ');
    await expect(page.locator('#ne-emitir')).toBeDisabled();
    await page.locator('#ne-tom-doc').fill('11.222.333/0001-81');
    await page.locator('#ne-tom-numero').fill('');
    await expect(page.locator('#ne-pendencias')).toContainText('Tomador: informe o número');
    await page.locator('#ne-tom-numero').fill('S/N');
    await expect(page.locator('#ne-pendencias')).not.toContainText('Tomador');
    await page.locator('#ne-ver-xml').click();
    await expect(page.locator('#ne-xml-pre')).toContainText('<CNPJ>11222333000181</CNPJ>');
    await expect(page.locator('#ne-xml-pre')).toContainText('<nro>S/N</nro>');
});

test('trocar o CEP do tomador busca o endereco e o IBGE (ViaCEP)', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await page.route('https://viacep.com.br/**', r => r.fulfill({ json: { cep: '80020-310', logradouro: 'Rua XV de Novembro', bairro: 'Centro Cívico', localidade: 'Curitiba', uf: 'PR', ibge: '4106902' } }));
    await page.locator('#ne-tom-cep').fill('80020310');
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('');
    await page.locator('#ne-tom-buscar-cep').click();
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('4106902');
    await expect(page.locator('#ne-tom-cidade')).toHaveValue('Curitiba');
    await expect(page.locator('#ne-tom-rua')).toHaveValue('Rua XV de Novembro');
});

test('Emitir NFS-e sem o arquivo do certificado neste navegador: avisa, nao reserva numero e nao grava nada (o envio real e testado em nfse-envio.spec.js)', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await expect(page.locator('#ne-emitir')).toBeEnabled();
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-resultado')).toContainText('O arquivo do certificado não está neste navegador');
    await expect(page.locator('#ne-resultado')).toContainText('Nada foi enviado');
    await expect(page.locator('#ne-emitir')).toBeEnabled();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sc_nf') || '[]'))).toEqual([]);
    const emp = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')));
    expect(emp.fiscal.dps.proximo_numero).toBe(42);   // nada de numero reservado
    const ped = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped')).find(p => p.id === 26401));
    expect(ped.nfse_tentativas).toBeUndefined();
});

test('o anexo manual nao aparece mais no pedido; as notas ja registradas continuam acessiveis', async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => { localStorage.setItem('sc_nf', JSON.stringify([{ id: 1, pedido_id: 26401, tipo: 'nfse', status: 'autorizada', numero: '10', valor: 3450, data_emissao: '2026-11-20', eventos: [] }])); });
    await page.reload();
    await abrirTela(page);
    await expect(page.locator('#ne-ver-anexadas')).toContainText('(1)');
    await page.locator('#ne-ver-anexadas').click();
    await expect(page.locator('#nf-janela')).toBeVisible();
    await expect(page.locator('#nf-btn-emitir')).toHaveCount(0);
    await expect(page.locator('#nf-janela')).toContainText('Nº 10');
});

test('Orcamento continua sem a acao; sem nota registrada nao ha link de notas anexadas', async ({ page }) => {
    await abrir(page);
    await menuPed(page, 26403).click();
    await expect(page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await abrirTela(page);
    await expect(page.locator('#ne-ver-anexadas')).toHaveCount(0);
});

test('ambiente Producao mostra o selo PRODUCAO; 390px sem rolagem horizontal', async ({ page }) => {
    const f = FISCAL_OK(); f.ambiente = 'producao';
    await abrir(page, EMPRESA({ fiscal: f }));
    await abrirTela(page);
    await expect(page.locator('#ne-ambiente')).toHaveText('PRODUÇÃO');
    await page.setViewportSize({ width: 390, height: 800 });
    const over = await page.evaluate(() => { const b = document.querySelector('#nfse-emissao .modal-box'); return b.scrollWidth - b.clientWidth; });
    expect(over).toBeLessThanOrEqual(1);
});
