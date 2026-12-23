// IBS/CBS na NFS-e (leiaute 1.02): aba Fiscal (o contador escolhe CST, cClassTrib e cIndOp) e tela de emissao (linha IBS/CBS, avisos, bloqueio).
// AUTOSSUFICIENTE (como nfse-historico.spec.js): cada teste sobe a "Receita falsa" e o servidor REAL do SCTech em portas livres.
// Relogio do navegador fixo em 01/12/2026. Sem rede real.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { entrar, escolherFiscal } = require('./ajuda.js');
const Servidor = require('../../servidor/servidor.js');
// diagnostico: o servidor de teste nao escreve em servidor/logs nem na janela preta
process.env.SCTECH_LOG_DIR = process.env.SCTECH_LOG_DIR || fs.mkdtempSync(path.join(require('os').tmpdir(), 'sctech-logs-'));
process.env.SCTECH_DIAG_CONSOLE = '0';
const { iniciarSefinFalsa } = require('../sefin-falsa.js');

const HOJE = new Date(2026, 11, 1, 10, 0, 0);
const MAIS6MIN = new Date(HOJE.getTime() + 6 * 60 * 1000);
const SENHA = 'teste123';
const PFX = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'certificado', 'teste-aes.pfx'));
const SHA = crypto.createHash('sha256').update(PFX).digest('hex');

const amb = (nome, l, a, v) => ({ id: 1, amb: nome, largura: l, altura: a, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = () => [
    { id: 26401, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3450, amb: 'Sala, Quarto, Cozinha',
        ambientes: [amb('Sala', 3.2, 2.6, 1500), amb('Quarto', 2.5, 2.5, 1200), amb('Cozinha', 1.8, 1.4, 750)], itens: [] },
    { id: 26402, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 800, amb: 'Varanda', ambientes: [amb('Varanda', 4, 2.4, 800)], itens: [] },
];
const CLIENTES = [{ id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' }];
const FISCAL_OK = extra => Object.assign({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '1', reg_ap_trib_sn: '', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '101065000', descricao_padrao: '' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: null, fed: 1, est: 1, mun: 1 },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] }, extra || {});
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2028-01-04', sha256: SHA };
const EMPRESA = fiscal => ({ regime: ({ '2': 'mei', '3': 'simples' })[fiscal && fiscal.op_simples] || 'normal', razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95', fiscal: FISCAL_OK(fiscal), certificado: CERT });
const VIACEP = { cep: '13000-000', logradouro: 'Rua A', bairro: 'Centro', localidade: 'Campinas', uf: 'SP', ibge: '3509502' };
const ID_42 = 'DPS' + '4106902' + '2' + '12345678000195' + '00001' + '000000000000042';

let S, srv, BASE;
test.beforeEach(async () => {
    S = await iniciarSefinFalsa();
    srv = Servidor.criarServidor({ sefin: { urlTestes: S.url, casTestes: [S.caPem], timeoutMs: 2500 } });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    BASE = 'http://127.0.0.1:' + srv.address().port;
});
test.afterEach(async () => {
    srv.closeAllConnections && srv.closeAllConnections();
    await new Promise(r => srv.close(r));
    await S.fechar();
});

async function semearCertificado(page) {
    await page.evaluate(async ({ bytes, sha256 }) => {
        await new Promise((ok, erro) => {
            const r = indexedDB.open('sctech_certificado', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('a1');
            r.onsuccess = () => {
                const t = r.result.transaction('a1', 'readwrite');
                t.objectStore('a1').put({ bytes: new Uint8Array(bytes).buffer, nome: 'teste-aes.pfx', tamanho: bytes.length, sha256, guardado_em: new Date().toISOString() }, 'atual');
                t.oncomplete = () => { r.result.close(); ok(); };
                t.onerror = () => erro(t.error);
            };
            r.onerror = () => erro(r.error);
        });
    }, { bytes: Array.from(PFX), sha256: SHA });
}
async function abrir(page, fiscal, extras) {
    await page.route('https://viacep.com.br/**', r => r.fulfill({ json: VIACEP }));
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_ped: PEDIDOS(), sc_cli: CLIENTES, sc_empresa: EMPRESA(fiscal) }, extras || {}));
    await semearCertificado(page);
    await page.goto(BASE + '/pedidos.html');
}
const menuPed = (page, id) => page.locator(`button[aria-label="Ações do pedido #${id}"]`);
async function abrirHist(page, id) {
    await menuPed(page, id || 26401).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
}
async function abrirEmissao(page, id) {
    await abrirHist(page, id);
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#nfse-emissao')).toBeVisible();
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');
}

const senha = async page => { await page.locator('#nfse-senha-campo').fill(SENHA); await page.locator('#nfse-senha-ok').click(); };
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const IBS_OK = { cst: '000', c_class_trib: '000001', c_ind_op: '020201' };

test('Regime Normal sem IBS/CBS: a emissão bloqueia com a mensagem da E0855', async ({ page }) => {
    await abrir(page);
    await abrirEmissao(page);
    await expect(page.locator('#ne-pendencias')).toContainText('obrigatório desde 01/10/2026 (rejeição E0855)');
    await expect(page.locator('#ne-pend-ibs-link')).toContainText('Configurar Empresa › Configuração Fiscal › Configurar NFS-e › IBS/CBS na nota');
    await expect(page.locator('#ne-valores')).toContainText('obrigatório e ainda não configurado');
    await expect(page.locator('#ne-emitir')).toBeDisabled();
    expect(S.postsNfse()).toBe(0);
});

test('Regime Normal configurado: o XML da DPS mostra o grupo e a nota é autorizada', async ({ page }) => {
    await abrir(page, { ibscbs: IBS_OK });
    await abrirEmissao(page);
    await expect(page.locator('#ne-valores')).toContainText('CST 000 · cClassTrib 000001 · cIndOp 020201');
    await expect(page.locator('#ne-pendencias')).toContainText('Tudo certo');
    await page.locator('#ne-ver-xml').click();
    await expect(page.locator('#ne-xml-pre')).toContainText('<finNFSe>0</finNFSe>');
    await expect(page.locator('#ne-xml-pre')).toContainText('<CST>000</CST>');
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-resultado')).toContainText('NFS-e autorizada');
    expect(S.postsNfse()).toBe(1);
});

test('Simples sem configuração: emite sem grupo e sem aviso em dezembro de 2026', async ({ page }) => {
    await abrir(page, { op_simples: '3', reg_ap_trib_sn: '1', tot_trib: { p_sn: 6, fed: null, est: null, mun: null } });
    await abrirEmissao(page);
    await expect(page.locator('#ne-valores')).toContainText('não informado (opcional neste caso)');
    await expect(page.locator('#ne-pendencias')).toContainText('Tudo certo');
    await page.locator('#ne-ver-xml').click();
    await expect(page.locator('#ne-xml-pre')).toContainText('<DPS');
    expect(await page.locator('#ne-xml-pre').textContent()).not.toContain('<IBSCBS>');
    await expect(page.locator('#ne-avisos')).toBeEmpty();
    await expect(page.locator('#ne-emitir')).toBeEnabled();
});

async function abrirAbaFiscal(page, fiscal) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_empresa: EMPRESA(fiscal) });
    await page.goto(BASE + '/empresa.html#fiscal');
    await page.locator('#fis-abrir-nfse').click();
    await expect(page.locator('#nf-ibs-card')).toBeVisible();
}

test('link #fiscal-nfse abre direto a Configuração Fiscal › Configurar NFS-e', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_empresa: EMPRESA() });
    await page.goto(BASE + '/empresa.html#fiscal-nfse');
    await expect(page.locator('#nf-ibs-card')).toBeVisible();
});

test('aba Fiscal: CST filtra os cClassTrib, CST 400 esconde o cIndOp e salvar grava fiscal.ibscbs', async ({ page }) => {
    await abrirAbaFiscal(page);
    // nada vem preenchido; sem CST o cClassTrib fica travado
    for (const id of ['nf-ibs-cst', 'nf-ibs-cclass', 'nf-ibs-cind']) await expect(page.locator('#' + id)).toHaveValue('');
    await expect(page.locator('#nf-ibs-cclass-busca')).toBeDisabled();
    await expect(page.locator('#nf-ibs-dica')).toContainText('Anexo VIII');
    await escolherFiscal(page, 'nf-ibs-cst', '000');
    await expect(page.locator('#nf-ibs-cclass-busca')).toBeEnabled();
    await escolherFiscal(page, 'nf-ibs-cclass', '000001');
    await escolherFiscal(page, 'nf-ibs-cind', '020201');
    await expect(page.locator('#nf-ibs-cind-box')).toBeVisible();
    // so classificacoes do CST escolhido
    await page.locator('#nf-ibs-cclass-busca').fill('');
    await page.locator('#nf-ibs-cclass-busca').click();
    const cods = await page.locator('#nf-ibs-cclass-lista .sf-cod').allTextContents();
    expect(cods.length).toBeGreaterThan(0);
    expect(cods.every(c => c.startsWith('000'))).toBe(true);
    await page.keyboard.press('Escape');
    // trocar o CST para 400 limpa a classificacao e esconde o cIndOp
    await escolherFiscal(page, 'nf-ibs-cst', '400');
    await expect(page.locator('#nf-ibs-cclass')).toHaveValue('');
    await expect(page.locator('#nf-ibs-cind-box')).toBeHidden();
    await expect(page.locator('#nf-ibs-cind')).toHaveValue('');
    await page.locator('#nf-salvar').click();
    await expect(page.locator('#nf-salvo-msg')).toHaveText('');
    const f = (await lerLS(page, 'sc_empresa')).fiscal;
    expect(f.ibscbs.cst).toBe('400');
    expect(f.ibscbs.c_class_trib).toBe('');
    expect(f.ibscbs.c_ind_op).toBe('');
});

test('aba Fiscal: Regime Normal sem IBS/CBS lista a pendência e vira Pronta ao configurar', async ({ page }) => {
    await abrirAbaFiscal(page);
    await expect(page.locator('#nf-situacao-falta')).toBeVisible();
    await expect(page.locator('#nf-situacao')).toContainText('rejeição E0855');
    await expect(page.locator('#nf-ibs-situacao')).toContainText('Regime Normal: obrigatório desde 01/10/2026');
    await escolherFiscal(page, 'nf-ibs-cst', '000');
    await escolherFiscal(page, 'nf-ibs-cclass', '000001');
    await escolherFiscal(page, 'nf-ibs-cind', '020201');
    await expect(page.locator('#nf-situacao-ok')).toBeVisible();
});

test('aba Fiscal: Simples (op 2) sem IBS/CBS fica Pronta, sem pendência de IBS/CBS', async ({ page }) => {
    await abrirAbaFiscal(page, { op_simples: '2', reg_ap_trib_sn: '', tot_trib: { p_sn: null, fed: null, est: null, mun: null } });
    await expect(page.locator('#nf-situacao-ok')).toBeVisible();
    await expect(page.locator('#nf-situacao')).not.toContainText('IBS/CBS');
    await expect(page.locator('#nf-ibs-situacao')).toContainText('Simples: opcional em 2026');
});

test('aba Fiscal: salvar e recarregar traz os valores de volta; trocar o CST limpa também o cIndOp', async ({ page }) => {
    await abrirAbaFiscal(page);
    await escolherFiscal(page, 'nf-ibs-cst', '000');
    await escolherFiscal(page, 'nf-ibs-cclass', '000001');
    await escolherFiscal(page, 'nf-ibs-cind', '020201');
    await page.locator('#nf-salvar').click();
    await page.reload();
    await page.locator('#fis-abrir-nfse').click();
    await expect(page.locator('#nf-ibs-cst')).toHaveValue('000');
    await expect(page.locator('#nf-ibs-cclass')).toHaveValue('000001');
    await expect(page.locator('#nf-ibs-cind')).toHaveValue('020201');
    await expect(page.locator('#nf-ibs-cst-atual')).toContainText('000');
    // outro CST que tambem pede cIndOp: o indicador anterior nao fica
    await escolherFiscal(page, 'nf-ibs-cst', '010');
    await expect(page.locator('#nf-ibs-cclass')).toHaveValue('');
    await expect(page.locator('#nf-ibs-cind')).toHaveValue('');
});

test('aba Fiscal: configuração salva antes do IBS/CBS (sem a chave ibscbs) abre sem erro e com os campos vazios', async ({ page }) => {
    const erros = [];
    page.on('pageerror', e => erros.push(String(e)));
    await abrirAbaFiscal(page, { ibscbs: undefined });
    expect((await lerLS(page, 'sc_empresa')).fiscal.ibscbs).toBeUndefined();
    for (const id of ['nf-ibs-cst', 'nf-ibs-cclass', 'nf-ibs-cind']) await expect(page.locator('#' + id)).toHaveValue('');
    await expect(page.locator('#nf-situacao')).toBeVisible();
    expect(erros).toEqual([]);
});

test('aba Fiscal: CST 000 com cIndOp vazio lista a mensagem da E0860', async ({ page }) => {
    await abrirAbaFiscal(page, { ibscbs: { cst: '000', c_class_trib: '000001', c_ind_op: '' } });
    await expect(page.locator('#nf-situacao-falta')).toBeVisible();
    await expect(page.locator('#nf-situacao')).toContainText('E0860');
});

test('Aviso (cClassTrib sem ind_nfse, E0958) aparece em #ne-avisos e o botão Emitir continua habilitado', async ({ page }) => {
    await abrir(page, { ibscbs: { cst: '000', c_class_trib: '000002', c_ind_op: '020201' } });
    await abrirEmissao(page);
    await expect(page.locator('#ne-avisos')).toContainText('E0958');
    await expect(page.locator('#ne-avisos-link')).toContainText('Configurar Empresa › Configuração Fiscal › Configurar NFS-e › IBS/CBS na nota');
    await expect(page.locator('#ne-pendencias')).toContainText('Tudo certo');
    await expect(page.locator('#ne-emitir')).toBeEnabled();
});

test('DANFSe de nota do Regime Normal mostra o IBS/CBS vindo da Receita falsa', async ({ page }) => {
    await abrir(page, { ibscbs: IBS_OK });
    await abrirEmissao(page);
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-resultado')).toContainText('NFS-e autorizada');
    await page.goto(BASE + '/pedidos.html');
    await abrirHist(page);
    await page.locator('#nfse-hist .nh-ver').first().click();
    const papel = page.locator('#doc-modal-paper');
    await expect(papel).toContainText('IBS / CBS');
    await expect(papel).toContainText('CST do IBS/CBS');
    await expect(papel).toContainText('Valor da CBS');
    await expect(papel).toContainText('R$ 31,05');
});
