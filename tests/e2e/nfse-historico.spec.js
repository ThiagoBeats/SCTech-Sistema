// Entrega 4 da NFS-e: historico no pedido (Acoes > Notas fiscais), DANFSe gerado pelo SCTech, Baixar XML, Detalhes,
// Verificar agora, Resolver manualmente, pedido com NFS-e nao pode ser excluido, backup leva a nota.
// AUTOSSUFICIENTE (como nfse-envio.spec.js): cada teste sobe a "Receita falsa" e o servidor REAL do SCTech em portas livres.
// Rodar:  cd <pasta do playwright> && NODE_PATH=$PWD/node_modules TESTDIR=<projeto>/tests/e2e npx playwright test -c repo.config.js nfse-historico
// Relogio do navegador fixo em 01/12/2026. ViaCEP e BrasilAPI sao interceptados. Sem rede real.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { entrar } = require('./ajuda.js');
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
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: '' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] }, extra || {});
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2028-01-04', sha256: SHA };
const EMPRESA = fiscal => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95', fiscal: FISCAL_OK(fiscal), certificado: CERT });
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
const pedido = async (page, id) => (await lerLS(page, 'sc_ped')).find(p => p.id === (id || 26401));
// emite pela tela (1a vez pede a senha) e fecha a tela de emissao
async function emitirNota(page, id, primeira) {
    await abrirEmissao(page, id);
    await page.locator('#ne-emitir').click();
    if (primeira) await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    await page.locator('#nfse-emissao .modal-close').click();
}
const linha = (page, st) => page.locator('#nfse-hist .nh-linha' + (st ? `[data-status="${st}"]` : ''));

test('Acoes > Notas fiscais abre o historico; vazio no inicio; Emitir NFS-e abre a tela de emissao', async ({ page }) => {
    await abrir(page);
    await abrirHist(page);
    await expect(page.locator('#nfse-hist h3')).toHaveText('Notas fiscais — Pedido #26401');
    await expect(page.locator('#nh-vazio')).toHaveText('Nenhuma NFS-e emitida neste pedido.');
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#nfse-emissao h3')).toContainText('Emitir NFS-e — Pedido #26401');
    await expect(page.locator('#nfse-hist')).toHaveCount(0);
});

test('Depois de emitir: a nota aparece no historico com numero, ambiente, valor e selo Autorizada; sc_nf guarda o XML; selo no pedido', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await abrirHist(page);
    await expect(linha(page)).toHaveCount(1);
    const l = linha(page, 'autorizada');
    await expect(l.locator('.nh-num')).toHaveText('NFS-e nº 1');
    await expect(l.locator('.nh-amb')).toHaveText('Testes');
    await expect(l.locator('.nh-valor')).toHaveText('R$ 3.450,00');
    await expect(l.locator('.nh-selo')).toHaveText('Autorizada');
    await expect(l.locator('.nh-ver')).toBeVisible();
    await expect(l.locator('.nh-xml')).toBeVisible();
    await expect(l.locator('.nh-detalhes')).toBeVisible();

    const notas = await lerLS(page, 'sc_nf');
    expect(notas).toHaveLength(1);
    expect(notas[0]).toMatchObject({ tipo: 'nfse', origem: 'sctech_nfse', pedido_id: 26401, cliente_id: 1, ambiente: 'testes', id_dps: ID_42, serie: '1', numero_dps: 42,
        status: 'autorizada', numero: '1', valor: 3450, tomador_doc: '12345678909', emitente_doc: '12345678000195', erros: [] });
    expect(notas[0].chave).toMatch(/^\d{50}$/);
    expect(notas[0].xml).toContain('<nNFSe>1</nNFSe>');
    expect(notas[0].data_emissao).toBe('2026-12-01');
    expect(notas[0].tentativas.map(t => t.resultado)).toEqual(['autorizada']);

    // abrir o historico de novo nao duplica o registro
    await page.locator('#nfse-hist .modal-close').click();
    await abrirHist(page);
    expect(await lerLS(page, 'sc_nf')).toHaveLength(1);
    await page.locator('#nfse-hist .modal-close').click();

    // selo na lista de pedidos
    await expect(page.locator('tr', { hasText: '26401' }).locator('.selo-nfse')).toHaveText('NFS-e nº 1');

    // a nota tambem aparece na lista do Financeiro (mesma estrutura de sc_nf), sem PDF/cancelar manual
    await page.evaluate(() => abrirNotasDoPedido(26401));
    await expect(page.locator('#nf-janela .nf-ver-danfse')).toBeVisible();
    await expect(page.locator('#nf-janela .nf-cancelar')).toHaveCount(0);
});

test('Ver abre o DANFSe na janela do sistema: numero, chave, tarja de Testes, QR Code (SVG) e a URL de consulta por extenso', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await abrirHist(page);
    await linha(page, 'autorizada').locator('.nh-ver').click();
    const papel = page.locator('#doc-modal-paper');
    await expect(papel).toContainText('DANFSe v1.0');
    await expect(page.locator('#doc-modal-topbar-title')).toHaveText('DANFSe — NFS-e nº 1');
    await expect(papel.locator('.danfse-tarja')).toHaveText('NFS-E SEM VALIDADE JURÍDICA');
    const chave = (await lerLS(page, 'sc_nf'))[0].chave;
    await expect(papel).toContainText(chave);
    await expect(papel).toContainText('CORTINAS EXEMPLO LTDA');
    await expect(papel).toContainText('123.456.789-09');
    await expect(papel).toContainText('Cortina Sala — 3,20 m × 2,60 m — R$ 1.500,00');
    await expect(papel).toContainText('R$ 3.450,00');
    await expect(papel.locator('.danfse-url')).toHaveText('https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=' + chave);
    await expect(papel.locator('.danfse-qr svg')).toHaveCount(1);
    await expect(page.locator('#doc-modal-topbar-actions')).toContainText('Imprimir / PDF');
    await page.locator('.doc-modal-btn-close').click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
});

test('Baixar XML baixa o XML da NFS-e autorizada', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await abrirHist(page);
    const [dl] = await Promise.all([page.waitForEvent('download'), linha(page, 'autorizada').locator('.nh-xml').click()]);
    expect(dl.suggestedFilename()).toBe('nfse-1.xml');
    const conteudo = fs.readFileSync(await dl.path(), 'utf8');
    expect(conteudo).toContain('<nNFSe>1</nNFSe>');
    expect(conteudo).toContain('Id="' + ID_42 + '"');
    expect(conteudo).toBe((await lerLS(page, 'sc_nf'))[0].xml);
});

test('Detalhes mostra as tentativas e os motivos', async ({ page }) => {
    await abrir(page);
    await abrirEmissao(page);
    S.modo = 'rejeitada';
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('A Receita recusou a nota');
    S.modo = 'autorizada';
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    await linha(page, 'autorizada').locator('.nh-detalhes').click();
    const det = page.locator('#nfse-det');
    await expect(det).toContainText('Autorizada');
    await expect(det).toContainText('Id da DPS');
    await expect(det).toContainText(ID_42);
    await expect(det).toContainText('Envios');
    await expect(det.locator('.nd-hist .nf-evento')).toHaveCount(2);
    await expect(det.locator('.nd-hist')).toContainText('Rejeitada');
    await expect(det.locator('.nd-hist')).toContainText('Autorizada');
    await expect(det.locator('#nd-resolver')).toHaveCount(0);
});

test('Rejeitada: o historico mostra o motivo e "Corrigir e tentar de novo" (mesmo numero, sem duplicar)', async ({ page }) => {
    await abrir(page);
    await abrirEmissao(page);
    S.modo = 'rejeitada';
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('A Receita recusou a nota');
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    const l = linha(page, 'rejeitada');
    await expect(l).toHaveCount(1);
    await expect(l.locator('.nh-selo')).toHaveText('Rejeitada');
    await expect(l.locator('.nh-num')).toHaveText('DPS nº 42');
    await expect(l.locator('.nh-erros')).toContainText('E0600');
    await expect(l.locator('.nh-erros')).toContainText('Aliquota do ISSQN nao pode ser informada para este regime.');
    await expect(l.locator('.nh-ver')).toHaveCount(0);
    expect(await lerLS(page, 'sc_nf')).toEqual([]);   // rejeitada nao vira nota
    await expect(l.locator('.nh-corrigir')).toHaveText('Corrigir e tentar de novo');
    await l.locator('.nh-corrigir').click();
    await expect(page.locator('#nfse-emissao')).toBeVisible();
    await expect(page.locator('#ne-res-titulo')).toHaveText('A Receita recusou a nota');   // a tela de emissao mostra o motivo
    S.modo = 'autorizada';
    await page.locator('#ne-desc').fill('Cortinas da sala, quarto e cozinha.');
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.postsPorId[ID_42]).toBe(2);
    expect(S.notas.size).toBe(1);
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    await expect(linha(page)).toHaveCount(1);
    await expect(linha(page, 'autorizada').locator('.nh-num')).toHaveText('NFS-e nº 1');
});

test('Pendente: "Verificar agora" so consulta; antes de 5 minutos avisa, depois diz que a Receita nao tem a DPS; nunca reenvia', async ({ page }) => {
    await abrir(page);
    await abrirEmissao(page);
    S.modo = 'timeout';
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente', { timeout: 20000 });
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    const l = linha(page, 'pendente');
    await expect(l.locator('.nh-selo')).toHaveText('Pendente');
    await expect(l.locator('.nh-corrigir')).toHaveCount(0);
    await l.locator('.nh-verificar').click();
    await expect(page.locator('#nh-aviso')).toContainText('A Receita ainda não respondeu sobre esta nota. Verifique de novo em alguns minutos.');
    await expect(linha(page, 'pendente')).toHaveCount(1);
    await page.clock.setFixedTime(MAIS6MIN);
    await linha(page, 'pendente').locator('.nh-verificar').click();
    await expect(page.locator('#nh-aviso')).toContainText('A Receita não tem esta DPS');
    await expect(linha(page, 'nao_enviada')).toHaveCount(1);
    await expect(linha(page, 'nao_enviada').locator('.nh-corrigir')).toBeVisible();
    expect(S.postsNfse()).toBe(1);   // consultou, nunca reenviou
    expect(S.registros.some(r => r.metodo === 'HEAD')).toBe(true);
});

test('Pendente cuja nota a Receita gerou: "Verificar agora" anexa a nota (Autorizada, com XML e Ver)', async ({ page }) => {
    await abrir(page);
    await abrirEmissao(page);
    S.modo = 'queda-gerou';
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    await expect(linha(page, 'pendente')).toHaveCount(1);
    await expect(page.locator('tr', { hasText: '26401' }).locator('.selo-nfse')).toHaveText('NFS-e pendente');   // selo na lista de pedidos (atras da janela)
    await linha(page, 'pendente').locator('.nh-verificar').click();
    await expect(page.locator('#nh-aviso')).toContainText('A Receita gerou a NFS-e nº 1');
    await expect(page.locator('tr', { hasText: '26401' }).locator('.selo-nfse')).toHaveText('NFS-e nº 1');
    await expect(linha(page, 'autorizada')).toHaveCount(1);
    await expect(linha(page, 'autorizada').locator('.nh-ver')).toBeVisible();
    expect(S.postsNfse()).toBe(1);
    const notas = await lerLS(page, 'sc_nf');
    expect(notas).toHaveLength(1);
    expect(notas[0]).toMatchObject({ status: 'autorizada', numero: '1', id_dps: ID_42 });
    expect(notas[0].xml).toContain('<nNFSe>1</nNFSe>');
});

test('Conflito: Detalhes tem "Resolver manualmente" (so Administrador, motivo obrigatorio, confirmacao) e libera emitir de novo com numero novo', async ({ page }) => {
    await abrir(page);
    await abrirEmissao(page);
    S.modo = 'queda-gerou';
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    await page.evaluate(() => { const l = JSON.parse(localStorage.getItem('sc_ped')); l.find(p => p.id === 26401).nfse_tentativas[0].v_serv = '1.00'; localStorage.setItem('sc_ped', JSON.stringify(l)); });
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('Nota com este número não confere com o pedido');
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    await expect(linha(page, 'conflito').locator('.nh-selo')).toHaveText('Conflito');
    await expect(linha(page, 'conflito')).toContainText('Não reenvie; confira no Consulta Pública');

    // quem nao e Administrador nao ve o botao
    await page.evaluate(() => { window.__eaOrig = window.ehAdministrador; window.ehAdministrador = () => false; });
    await linha(page, 'conflito').locator('.nh-detalhes').click();
    await expect(page.locator('#nfse-det')).toBeVisible();
    await expect(page.locator('#nd-resolver')).toHaveCount(0);
    await page.locator('#nfse-det .modal-close').click();
    await page.evaluate(() => { window.ehAdministrador = window.__eaOrig; });

    await linha(page, 'conflito').locator('.nh-detalhes').click();
    await page.locator('#nd-resolver').click();
    await expect(page.locator('#nfse-resolver')).toContainText('a nota poderá ficar duplicada');
    // sem motivo nao passa
    await page.locator('#nr-ok').click();
    await expect(page.locator('#nr-msg')).toContainText('Informe o motivo');
    expect((await pedido(page)).nfse_tentativas[0].status).toBe('conflito');
    await page.locator('#nr-motivo').fill('Conferi no Consulta Pública: a nota é de outro tomador.');
    await page.locator('#nr-ok').click();
    await page.locator('#sc-modal-ok').click();   // confirmacao
    await expect(linha(page, 'resolvida_manual')).toHaveCount(1);
    await expect(linha(page, 'resolvida_manual').locator('.nh-selo')).toHaveText('Resolvida manualmente');
    const t = (await pedido(page)).nfse_tentativas[0];
    expect(t.status).toBe('resolvida_manual');
    expect(t.resolucao).toMatchObject({ motivo: 'Conferi no Consulta Pública: a nota é de outro tomador.', por: 'Teste', por_id: 1 });
    expect(t.resolucao.em).toMatch(/^2026-12-01T/);
    // libera emitir de novo: numero NOVO (43), o 42 nunca volta
    S.modo = 'autorizada';
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#nfse-emissao')).toBeVisible();
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.ultimaDps.idDps).toContain('000000000000043');
    expect(S.postsNfse()).toBe(2);
});

test('Pedido com NFS-e autorizada ou pendente nao pode ser excluido nem voltar para Orcamento', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await page.evaluate(() => { excluirPedido(26401); });
    await expect(page.locator('#sc-modal-msg')).toHaveText('Este pedido tem a NFS-e nº 1 autorizada. Para excluir, cancele a nota em Ações › Notas fiscais › Cancelar NFS-e (ou no Emissor Nacional, gov.br/nfse).');
    await page.locator('#sc-modal-ok').click();
    expect((await lerLS(page, 'sc_ped')).map(p => p.id)).toContain(26401);
    // sem o registro em sc_nf (ex.: faltou espaco), a tentativa autorizada ainda protege o pedido
    await page.evaluate(() => { localStorage.setItem('sc_nf', '[]'); _dbRecarregarChave('sc_nf'); });
    await page.evaluate(() => { excluirPedido(26401); });
    await expect(page.locator('#sc-modal-msg')).toContainText('NFS-e emitida ou em andamento');
    await page.locator('#sc-modal-ok').click();
    expect((await lerLS(page, 'sc_ped')).map(p => p.id)).toContain(26401);
    await page.evaluate(() => { voltarPedidoParaOrcamento(26401); });
    await expect(page.locator('#sc-modal-msg')).toHaveText('Este pedido tem a NFS-e nº 1 autorizada. Para voltar para Orçamento, cancele a nota em Ações › Notas fiscais › Cancelar NFS-e (ou no Emissor Nacional, gov.br/nfse).');
    await page.locator('#sc-modal-ok').click();
    // pendente (sem resposta) tambem protege
    await emitirNotaPendente(page);
});
async function emitirNotaPendente(page) {
    await abrirEmissao(page, 26402);
    S.modo = 'queda-nao-gerou';
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    await page.locator('#nfse-emissao .modal-close').click();
    await page.evaluate(() => { excluirPedido(26402); });
    await expect(page.locator('#sc-modal-msg')).toContainText('NFS-e emitida ou em andamento');
    await page.locator('#sc-modal-ok').click();
    expect((await lerLS(page, 'sc_ped')).map(p => p.id)).toContain(26402);
}

test('Pedido com NFS-e autorizada: avisa antes de emitir outra ("Este pedido ja tem a NFS-e no X. Emitir outra mesmo assim?")', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await abrirEmissao(page);
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#sc-modal-msg')).toHaveText('Este pedido já tem a NFS-e nº 1. Emitir outra mesmo assim?');
    await page.locator('#sc-modal-cancel').click();
    expect(S.postsNfse()).toBe(1);
    await page.locator('#ne-emitir').click();
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.postsNfse()).toBe(2);
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    await expect(linha(page, 'autorizada')).toHaveCount(2);
});

test('Producao: pedido com NFS-e autorizada em Producao avisa antes de emitir outra (nada e enviado ao cancelar)', async ({ page }) => {
    const ped = PEDIDOS();
    ped[0].nfse_tentativas = [{ id: 'DPS' + '4106902' + '1' + '12345678000195' + '00001' + '000000000000077', numero: 77, serie: '1', ambiente: 'producao', status: 'autorizada', criada_em: '2026-11-30T12:00:00.000Z', atualizada_em: '2026-11-30T12:00:00.000Z',
        envios: 1, erros: [], mensagem: '', chave: '7'.repeat(50), numero_nfse: '77', xml_nfse: '', historico: [{ em: '2026-11-30T12:00:00.000Z', status: 'autorizada', mensagem: '' }], v_serv: '3450.00', tomador_doc: '12345678909' }];
    await abrir(page, { ambiente: 'producao', dps: { serie: '1', proximo_numero: 78 } }, { sc_ped: ped });
    await abrirHist(page);
    await expect(linha(page, 'autorizada').locator('.nh-amb')).toHaveText('Produção');
    await expect(linha(page, 'autorizada').locator('.nh-num')).toHaveText('NFS-e nº 77');
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#ne-ambiente')).toHaveText('PRODUÇÃO');
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#sc-modal-msg')).toHaveText('Este pedido já tem a NFS-e nº 77. Emitir outra mesmo assim?');
    await page.locator('#sc-modal-cancel').click();
    expect(S.registros.filter(r => r.metodo === 'POST')).toHaveLength(0);
    expect((await pedido(page)).nfse_tentativas).toHaveLength(1);
});

test('Notas anexadas a mao (antigas) continuam: link "Outras notas registradas" e a nota antiga abre normalmente', async ({ page }) => {
    const velha = { id: 111, pedido_id: 26401, tipo: 'nfse', numero: '10', serie: '1', chave: '', codigo_verificacao: null, data_emissao: '2026-11-20', valor: 3450, cliente_id: 1, status: 'autorizada', eventos: [], xml_nome: 'n10.xml', xml: '<x/>' };
    await abrir(page, null, { sc_nf: [velha] });
    await abrirHist(page);
    await expect(linha(page)).toHaveCount(0);
    await expect(page.locator('#nh-outras')).toContainText('(1)');
    await page.locator('#nh-outras').click();
    await expect(page.locator('#nf-janela')).toContainText('Nº 10');
    await expect(page.locator('#nf-janela .nf-linha .nf-acoes')).toContainText('Ver PDF');   // nota antiga mantem as acoes de sempre
    await expect(page.locator('#nf-btn-emitir')).toHaveCount(0);
});

test('Backup e restauracao mantem a NFS-e (XML no registro), o historico e o Ver DANFSe', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    const antes = await lerLS(page, 'sc_nf');
    const backup = await page.evaluate(() => JSON.parse(JSON.stringify(_dadosExportacao(false))));
    expect(backup.notas_fiscais).toHaveLength(1);
    expect(backup.notas_fiscais[0].xml).toContain('<nNFSe>1</nNFSe>');
    expect(backup.pedidos.find(p => p.id === 26401).nfse_tentativas[0]).toMatchObject({ status: 'autorizada', numero_nfse: '1' });
    expect(JSON.stringify(backup)).not.toContain(SENHA);

    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    await page.evaluate(() => { window.__marca = 1; });
    await page.evaluate(json => importarDados({ target: { files: [new File([json], 'b.json')], value: '' } }), JSON.stringify(backup));
    await page.locator('#sc-modal-ok').click();
    await expect.poll(() => page.evaluate(() => window.__marca).catch(() => 'navegando')).toBeUndefined();
    await page.waitForLoadState('load');

    const depois = await lerLS(page, 'sc_nf');
    expect(depois).toHaveLength(1);
    expect(depois[0].xml).toBe(antes[0].xml);
    expect(depois[0]).toMatchObject({ numero: '1', status: 'autorizada', id_dps: ID_42 });
    expect((await pedido(page)).nfse_tentativas[0]).toMatchObject({ status: 'autorizada', numero_nfse: '1' });
    await page.goto(BASE + '/pedidos.html');
    await abrirHist(page);
    await expect(linha(page, 'autorizada').locator('.nh-num')).toHaveText('NFS-e nº 1');
    await linha(page, 'autorizada').locator('.nh-ver').click();
    await expect(page.locator('#doc-modal-paper')).toContainText('DANFSe v1.0');
    expect(await lerLS(page, 'sc_nf')).toHaveLength(1);   // nao duplicou
});

// ---------- rodada 1 da revisao da E4 ----------
const ID_A = 'DPS' + '4106902' + '2' + '12345678000195' + '00009' + '000000000000041';
const VELHO = '2026-11-30T10:00:00.000Z';
const tent = (id, numero, serie, status, extra) => Object.assign({ id, numero, serie, ambiente: 'testes', status, criada_em: VELHO, atualizada_em: VELHO, envios: 1, erros: [], mensagem: '', chave: '', numero_nfse: '', xml_nfse: '',
    historico: [], v_serv: '3450.00', tomador_doc: '12345678909' }, extra || {});
const proximoLS = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')).fiscal.dps.proximo_numero);

test('I1: rejeitada incerta (serie trocada) + segunda tentativa pendente: as DUAS sao consultadas antes de qualquer envio e nenhum numero novo e gasto', async ({ page }) => {
    const ped = PEDIDOS();
    ped[0].nfse_tentativas = [
        tent(ID_A, 41, '9', 'rejeitada', { incerta: true, historico: [{ em: VELHO, status: 'desconhecido', mensagem: '' }, { em: VELHO, status: 'rejeitada', mensagem: '' }] }),
        tent(ID_42, 42, '1', 'desconhecido', { incerta: true, historico: [{ em: VELHO, status: 'desconhecido', mensagem: '' }] })];
    await abrir(page, { dps: { serie: '1', proximo_numero: 50 } }, { sc_ped: ped });
    await abrirHist(page);
    await expect(linha(page, 'rejeitada').locator('.nh-verificar')).toBeVisible();   // M6: "Verificar agora" tambem para rejeitada incerta
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    const cam = S.registros.map(r => r.metodo + ' ' + r.caminho);
    const iPost = cam.findIndex(c => c.startsWith('POST'));
    const iHeadA = cam.findIndex(c => c.startsWith('HEAD') && c.includes(ID_A.slice(3)));
    const iHeadB = cam.findIndex(c => c.startsWith('HEAD') && c.includes(ID_42.slice(3)));
    expect(iHeadA).toBeGreaterThanOrEqual(0);
    expect(iHeadB).toBeGreaterThanOrEqual(0);
    expect(iHeadA).toBeLessThan(iPost);
    expect(iHeadB).toBeLessThan(iPost);
    expect(S.postsPorId[ID_42]).toBe(1);          // reaproveitou o numero 42 (nada de numero novo)
    expect(await proximoLS(page)).toBe(50);
});

test('I1: segunda aba grava um envio recente enquanto esta aba consulta: nada e reservado nem enviado', async ({ page }) => {
    const ped = PEDIDOS();
    ped[0].nfse_tentativas = [tent(ID_42, 42, '1', 'desconhecido', { incerta: true, historico: [{ em: VELHO, status: 'desconhecido', mensagem: '' }] })];
    await abrir(page, { dps: { serie: '1', proximo_numero: 50 } }, { sc_ped: ped });
    await page.route('**/api/nfse/consultar-dps', async rota => {
        const resposta = await rota.fetch();
        await page.evaluate(() => {   // "outra aba" grava uma emissao em andamento
            const l = JSON.parse(localStorage.getItem('sc_ped'));
            const agora = new Date().toISOString();
            l.find(p => p.id === 26401).nfse_tentativas.push({ id: 'DPS' + '4106902' + '2' + '12345678000195' + '00001' + '000000000000051', numero: 51, serie: '1', ambiente: 'testes', status: 'enviando', criada_em: agora, atualizada_em: agora, envios: 1, erros: [], mensagem: '', historico: [] });
            localStorage.setItem('sc_ped', JSON.stringify(l));
        });
        await rota.fulfill({ response: resposta });
    });
    await abrirHist(page);
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('Já existe uma emissão em andamento neste pedido');
    expect(S.registros.filter(r => r.metodo === 'POST')).toHaveLength(0);
    expect(await proximoLS(page)).toBe(50);
});

test('M1: Resolver manualmente consulta antes: nota que a Receita tem e confere e anexada (nao resolve)', async ({ page }) => {
    await abrir(page);
    await abrirEmissao(page);
    S.modo = 'queda-gerou';
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    await linha(page, 'pendente').locator('.nh-detalhes').click();
    await page.locator('#nd-resolver').click();
    await page.locator('#nr-motivo').fill('Tentando resolver sem conferir.');
    // R2.4: com menos de 5 minutos desde o ultimo envio nem consulta nem texto do risco
    await page.locator('#nr-ok').click();
    await expect(page.locator('#nr-msg')).toHaveText('Aguarde 5 minutos após o último envio para resolver manualmente.');
    await expect(page.locator('#sc-modal-msg')).toBeHidden();
    expect(S.registros.some(r => r.metodo === 'HEAD')).toBe(false);
    await page.clock.setFixedTime(MAIS6MIN);
    await page.locator('#nr-ok').click();
    await expect(page.locator('#nh-aviso')).toContainText('A Receita já tem esta NFS-e (nº 1): ela foi anexada ao pedido');
    await expect(linha(page, 'autorizada')).toHaveCount(1);
    expect((await pedido(page)).nfse_tentativas[0].status).toBe('autorizada');
    expect((await pedido(page)).nfse_log).toBeUndefined();
});

test('M2: resolvida manualmente grava no registro do pedido (Ver timeline) e o pedido so e excluido pelo Administrador com confirmacao', async ({ page }) => {
    const ped = PEDIDOS();
    ped[0].nfse_tentativas = [tent(ID_42, 42, '1', 'desconhecido', { incerta: true, historico: [{ em: VELHO, status: 'desconhecido', mensagem: '' }] })];
    await abrir(page, null, { sc_ped: ped });
    await abrirHist(page);
    await linha(page, 'pendente').locator('.nh-detalhes').click();
    await page.locator('#nd-resolver').click();
    await page.locator('#nr-motivo').fill('Conferi no Consulta Pública: nao existe.');
    await page.locator('#nr-ok').click();
    await page.locator('#nfse-senha-cancelar').click();   // sem senha nao ha consulta: o Administrador decide com o texto do risco
    await expect(page.locator('#sc-modal-msg')).toContainText('Não foi possível consultar a Receita agora');
    await page.locator('#sc-modal-ok').click();
    await expect(linha(page, 'resolvida_manual')).toHaveCount(1);
    const p = await pedido(page);
    expect(p.nfse_log).toHaveLength(1);
    expect(p.nfse_log[0]).toMatchObject({ por: 'Teste', por_id: 1, id_dps: ID_42 });
    expect(p.nfse_log[0].texto).toContain('resolvida manualmente — Conferi no Consulta Pública: nao existe.');
    await page.evaluate(() => verTimeline(26401));
    await expect(page.locator('body')).toContainText('resolvida manualmente');
    await page.keyboard.press('Escape');
    // excluir: quem nao e Administrador e barrado; o Administrador confirma
    await page.evaluate(() => { window.__eaOrig = window.ehAdministrador; window.ehAdministrador = () => false; });
    await page.evaluate(() => { excluirPedido(26401); });
    await expect(page.locator('#sc-modal-msg')).toContainText('Pedido com nota resolvida manualmente: confira na Receita antes de excluir.');
    await page.locator('#sc-modal-ok').click();
    expect((await lerLS(page, 'sc_ped')).map(x => x.id)).toContain(26401);
    await page.evaluate(() => { window.ehAdministrador = window.__eaOrig; });
    await page.evaluate(() => { excluirPedido(26401); });
    await expect(page.locator('#sc-modal-msg')).toContainText('Excluir mesmo assim?');
    await page.locator('#sc-modal-cancel').click();
    expect((await lerLS(page, 'sc_ped')).map(x => x.id)).toContain(26401);
});

test('M3: excluir pedido com NFS-e do SCTech autorizada explica onde cancelar (Cancelar NFS-e ou Emissor Nacional)', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await page.evaluate(() => { excluirPedido(26401); });
    await expect(page.locator('#sc-modal-msg')).toHaveText('Este pedido tem a NFS-e nº 1 autorizada. Para excluir, cancele a nota em Ações › Notas fiscais › Cancelar NFS-e (ou no Emissor Nacional, gov.br/nfse).');
    await page.locator('#sc-modal-ok').click();
});

test('M4: o DANFSe fica na frente das janelas de notas mesmo sem :has() (z-index por JS)', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await abrirHist(page);
    await page.addStyleTag({ content: 'body:has(.nf-overlay) #doc-modal-overlay { z-index: 9000; }' });   // como um navegador sem :has(): o JS precisa vencer
    await linha(page, 'autorizada').locator('.nh-ver').click();
    await expect(page.locator('#doc-modal-overlay')).toHaveCSS('z-index', '9999');
    await page.locator('.doc-modal-btn-close').click();
    await expect(page.locator('#doc-modal-overlay')).not.toHaveClass(/active/);
    expect(await page.evaluate(() => document.getElementById('doc-modal-overlay').style.zIndex)).toBe('');
});

test('M5: restaurar backup mais antigo que as notas emitidas avisa e mantem o proximo numero mais alto', async ({ page }) => {
    await abrir(page);
    const velho = await page.evaluate(() => JSON.parse(JSON.stringify(_dadosExportacao(false))));   // antes de emitir
    await emitirNota(page, 26401, true);
    expect(await proximoLS(page)).toBe(43);
    await page.evaluate(() => { window.__marca = 1; });
    await page.evaluate(json => importarDados({ target: { files: [new File([json], 'b.json')], value: '' } }), JSON.stringify(velho));
    await expect(page.locator('#sc-modal-msg')).toContainText('Importar backup de');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#sc-modal-msg')).toContainText('O backup é mais antigo que as notas emitidas');
    await expect(page.locator('#sc-modal-msg')).toContainText('NFS-e nº 1');
    await page.locator('#sc-modal-ok').click();
    await expect.poll(() => page.evaluate(() => window.__marca).catch(() => 'navegando')).toBeUndefined();
    await page.waitForLoadState('load');
    expect(await proximoLS(page)).toBe(43);   // nunca volta o contador
    expect(await lerLS(page, 'sc_nf')).toEqual([]);
});

test('R2.3: se a tentativa some do pedido relido durante a consulta, aborta ("O pedido mudou em outra janela") e nao anexa nada', async ({ page }) => {
    const ped = PEDIDOS();
    ped[0].nfse_tentativas = [tent(ID_42, 42, '1', 'desconhecido', { incerta: true, historico: [{ em: VELHO, status: 'desconhecido', mensagem: '' }] })];
    await abrir(page, { dps: { serie: '1', proximo_numero: 50 } }, { sc_ped: ped });
    await page.route('**/api/nfse/consultar-dps', async rota => {
        const resposta = await rota.fetch();
        await page.evaluate(() => {   // "outra aba" refaz o pedido sem a tentativa
            const l = JSON.parse(localStorage.getItem('sc_ped'));
            delete l.find(p => p.id === 26401).nfse_tentativas;
            localStorage.setItem('sc_ped', JSON.stringify(l));
        });
        await rota.fulfill({ response: resposta });
    });
    await abrirHist(page);
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');
    await page.locator('#ne-emitir').click();
    await senha(page);
    await expect(page.locator('#ne-resultado')).toContainText('O pedido mudou em outra janela. Atualize a tela.');
    expect(S.registros.filter(r => r.metodo === 'POST')).toHaveLength(0);
    expect(await lerLS(page, 'sc_nf')).toEqual([]);
    expect((await pedido(page)).nfse_tentativas).toBeUndefined();
});

test('R3.2: conflito recente (<5 min) e liberado no resolver: existe:false vira "nao foi possivel consultar" (texto do risco), nunca "aguarde 5 minutos"', async ({ page }) => {
    const ped = PEDIDOS();
    const agora = HOJE.toISOString();
    ped[0].nfse_tentativas = [tent(ID_42, 42, '1', 'conflito', { incerta: true, criada_em: agora, atualizada_em: agora, mensagem: 'A Receita já tem uma nota com este número que não confere com este pedido.', historico: [{ em: agora, status: 'conflito', mensagem: '' }] })];
    await abrir(page, null, { sc_ped: ped });
    await abrirHist(page);
    await linha(page, 'conflito').locator('.nh-detalhes').click();
    await page.locator('#nd-resolver').click();
    await page.locator('#nr-motivo').fill('Conferi no Consulta Pública.');
    await page.locator('#nr-ok').click();
    await senha(page);
    await expect(page.locator('#sc-modal-msg')).toContainText('Não foi possível consultar a Receita agora');
    await expect(page.locator('#nr-msg')).toBeHidden();
    await page.locator('#sc-modal-cancel').click();
    expect((await pedido(page)).nfse_tentativas[0].status).toBe('conflito');
});

test('R3.3: Resolver manualmente com a tentativa sumida do pedido relido: "O pedido mudou em outra janela", sem texto de risco e sem resolver', async ({ page }) => {
    const ped = PEDIDOS();
    ped[0].nfse_tentativas = [tent(ID_42, 42, '1', 'desconhecido', { incerta: true, historico: [{ em: VELHO, status: 'desconhecido', mensagem: '' }] })];
    await abrir(page, null, { sc_ped: ped });
    await page.route('**/api/nfse/consultar-dps', async rota => {
        const resposta = await rota.fetch();
        await page.evaluate(() => {
            const l = JSON.parse(localStorage.getItem('sc_ped'));
            delete l.find(p => p.id === 26401).nfse_tentativas;
            localStorage.setItem('sc_ped', JSON.stringify(l));
        });
        await rota.fulfill({ response: resposta });
    });
    await abrirHist(page);
    await linha(page, 'pendente').locator('.nh-detalhes').click();
    await page.locator('#nd-resolver').click();
    await page.locator('#nr-motivo').fill('Conferi no Consulta Pública.');
    await page.locator('#nr-ok').click();
    await senha(page);
    await expect(page.locator('#nr-msg')).toHaveText('O pedido mudou em outra janela. Atualize a tela.');
    await expect(page.locator('#sc-modal-msg')).toBeHidden();
    expect((await pedido(page)).nfse_log).toBeUndefined();
    expect((await pedido(page)).nfse_tentativas).toBeUndefined();
});

test('R3 (menor): voltar para Orcamento com tentativa autorizada sem numero de NFS-e nao mostra o numero da DPS como se fosse da nota', async ({ page }) => {
    const ped = PEDIDOS();
    ped[0].nfse_tentativas = [tent(ID_42, 42, '1', 'autorizada', { chave: '7'.repeat(50), numero_nfse: '' })];
    await abrir(page, null, { sc_ped: ped });
    await page.evaluate(() => { voltarPedidoParaOrcamento(26401); });
    await expect(page.locator('#sc-modal-msg')).toHaveText('Este pedido tem a NFS-e autorizada. Para voltar para Orçamento, cancele a nota em Ações › Notas fiscais › Cancelar NFS-e (ou no Emissor Nacional, gov.br/nfse).');
    await page.locator('#sc-modal-ok').click();
});
