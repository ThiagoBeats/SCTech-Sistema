// Cancelamento da NFS-e (evento 101101) pelo historico do pedido (Acoes > Notas fiscais > Cancelar NFS-e):
// janela com motivo e justificativa, aceite, rejeicao da Receita, queda (pendente / consulta), E0840, duas janelas, senha cancelada.
// AUTOSSUFICIENTE (como nfse-historico.spec.js): cada teste sobe a "Receita falsa" e o servidor REAL do SCTech em portas livres.
// Rodar:  cd <pasta do playwright> && NODE_PATH=$PWD/node_modules TESTDIR=<projeto>/tests/e2e npx playwright test -c repo.config.js nfse-cancelamento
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
const JUST = 'Serviço não foi prestado ao cliente';
const TEXTO_TESTES = 'Ambiente de Testes: a nota não tem validade jurídica.';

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
const NS = 'http://www.sped.fazenda.gov.br/nfse';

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
// abre a janela Cancelar NFS-e na linha Autorizada e preenche (sem clicar em Cancelar)
async function preencherCancelar(page, o) {
    o = o || {};
    await linha(page, 'autorizada').locator('.nh-cancelar').click();
    await expect(page.locator('#nfse-cancelar')).toBeVisible();
    await page.locator('#nc-motivo').selectOption(o.motivo || '2');
    await page.locator('#nc-just').fill(o.just || JUST);
}
// preenche, clica em Cancelar e confirma o aviso de que nao da para desfazer
async function cancelarPelaTela(page, o) {
    await preencherCancelar(page, o);
    await page.locator('#nc-ok').click();
    await page.locator('#sc-modal-ok').click();
}
const chaveDa = async page => (await lerLS(page, 'sc_nf'))[0].chave;

test('Cancelar NFS-e: janela sem motivo pré-selecionado; o botão só habilita com motivo e justificativa de 15 a 255; o texto diz que não dá para desfazer', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await abrirHist(page);
    await expect(linha(page, 'autorizada').locator('.nh-cancelar')).toHaveText('Cancelar NFS-e');
    await preencherCancelar(page);
    await page.locator('#nc-motivo').selectOption('');
    await page.locator('#nc-just').fill('');
    await expect(page.locator('#nc-motivo')).toHaveValue('');
    await expect(page.locator('#nc-motivo option')).toHaveCount(4);
    expect(await page.locator('#nc-motivo option').evaluateAll(os => os.map(o => [o.value, o.textContent]))).toEqual(
        [['', 'Escolha o motivo'], ['1', 'Erro na Emissão'], ['2', 'Serviço não Prestado'], ['9', 'Outros']]);
    await expect(page.locator('#nc-testes')).toHaveText(TEXTO_TESTES);
    await expect(page.locator('#nc-ok')).toBeDisabled();
    await page.locator('#nc-motivo').selectOption('2');
    await page.locator('#nc-just').fill('x'.repeat(14));
    await expect(page.locator('#nc-cont')).toHaveText('14 / 255');
    await expect(page.locator('#nc-ok')).toBeDisabled();
    await page.locator('#nc-just').fill('x'.repeat(15));
    await expect(page.locator('#nc-ok')).toBeEnabled();
    await page.locator('#nc-just').fill('x'.repeat(256));
    await expect(page.locator('#nc-ok')).toBeDisabled();
    await page.locator('#nc-just').fill('x'.repeat(255));
    await expect(page.locator('#nc-ok')).toBeEnabled();
    await page.locator('#nc-motivo').selectOption('');
    await expect(page.locator('#nc-ok')).toBeDisabled();
    await page.locator('#nc-motivo').selectOption('9');
    await expect(page.locator('#nc-ok')).toBeEnabled();
    await page.locator('#nc-ok').click();
    await expect(page.locator('#sc-modal-msg')).toHaveText('A nota será cancelada na Receita; não dá para desfazer. ' + TEXTO_TESTES);
    await page.locator('#sc-modal-cancel').click();   // Voltar: nada e enviado
    await expect(page.locator('#nfse-cancelar')).toBeVisible();
    expect(S.postsEvento).toEqual({});
    expect((await pedido(page)).nfse_tentativas[0].cancelamento).toBeUndefined();
});

test('Cancelamento aceito: linha Cancelada, sem Cancelar/Substituir, sc_nf cancelada com XML do evento, DANFSe com "NFS-e CANCELADA", pedido volta a poder excluir e voltar a Orçamento', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    const chave = await chaveDa(page);
    await abrirHist(page);
    await cancelarPelaTela(page, { motivo: '1', just: 'Valor do serviço digitado errado' });
    await expect(page.locator('#nfse-cancelar')).toHaveCount(0);
    expect(S.postsEvento[chave]).toBe(1);
    expect(S.ultimoPedReg.verificacao.ok).toBe(true);
    const l = linha(page, 'cancelada');
    await expect(l).toHaveCount(1);
    await expect(l.locator('.nh-selo')).toHaveText('Cancelada');
    await expect(l.locator('.nh-cancelar')).toHaveCount(0);
    await expect(l.locator('.nh-substituir')).toHaveCount(0);
    await expect(l.locator('.nh-verificar-canc')).toHaveCount(0);
    await expect(page.locator('#nh-aviso')).toContainText('NFS-e nº 1 cancelada na Receita');
    const notas = await lerLS(page, 'sc_nf');
    expect(notas).toHaveLength(1);
    expect(notas[0].status).toBe('cancelada');
    expect(notas[0].xml_cancelamento).toContain('e101101');
    expect(notas[0].cancelamento_motivo).toBe('1');
    expect(notas[0].cancelamento_justificativa).toBe('Valor do serviço digitado errado');
    expect(notas[0].eventos.map(e => e.tipo)).toEqual(['emissao', 'cancelada']);
    const t = (await pedido(page)).nfse_tentativas[0];
    expect(t.status).toBe('autorizada');
    expect(t.cancelamento.status).toBe('cancelada');
    expect(t.cancelamento.xml_evento).toContain('e101101');
    // abrir o historico de novo nao duplica nem desfaz
    await page.locator('#nfse-hist .modal-close').click();
    await abrirHist(page);
    expect(await lerLS(page, 'sc_nf')).toHaveLength(1);
    // DANFSe marcado
    await linha(page, 'cancelada').locator('.nh-ver').click();
    await expect(page.locator('#doc-modal-paper')).toContainText('NFS-e CANCELADA');
    await page.locator('.doc-modal-btn-close').click();
    await page.locator('#nfse-hist .modal-close').click();
    // selo na lista de pedidos
    await expect(page.locator('tr', { hasText: '26401' }).locator('.selo-nfse')).toHaveText('NFS-e nº 1 cancelada');
    // o pedido deixa de estar travado pela NFS-e
    await page.evaluate(() => { excluirPedido(26401); });
    await expect(page.locator('#sc-modal-msg')).toContainText('Excluir este pedido permanentemente?');
    await page.locator('#sc-modal-cancel').click();
    expect((await lerLS(page, 'sc_ped')).map(p => p.id)).toContain(26401);
    await page.evaluate(() => { voltarPedidoParaOrcamento(26401); });
    await expect(page.locator('#sc-modal-msg')).toContainText('para Orçamento?');
    await expect(page.locator('#sc-modal-msg')).not.toContainText('NFS-e');
    await page.locator('#sc-modal-cancel').click();
});

test('Só Administrador vê Cancelar NFS-e', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await abrirHist(page);
    await expect(linha(page, 'autorizada').locator('.nh-cancelar')).toHaveCount(1);
    await page.locator('#nfse-hist .modal-close').click();
    await page.evaluate(() => { window.__eaOrig = window.ehAdministrador; window.ehAdministrador = () => false; });
    await abrirHist(page);
    await expect(linha(page, 'autorizada')).toHaveCount(1);
    await expect(linha(page, 'autorizada').locator('.nh-cancelar')).toHaveCount(0);
    await page.evaluate(() => { window.ehAdministrador = window.__eaOrig; });
    expect(S.postsEvento).toEqual({});
});

test('Rejeitada E0822: a linha continua Autorizada, mostra o código e a orientação do Emissor Nacional, e dá para tentar de novo', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    const chave = await chaveDa(page);
    await abrirHist(page);
    S.modoEvento = 'E0822';
    await cancelarPelaTela(page);
    const ORIENT = 'O município exige análise fiscal para este cancelamento. Peça o cancelamento no Emissor Nacional (nfse.gov.br).';
    await expect(page.locator('#nc-msg')).toContainText('E0822');
    await expect(page.locator('#nc-msg')).toContainText(ORIENT);
    const l = linha(page, 'autorizada');
    await expect(l).toHaveCount(1);
    await expect(l.locator('.nh-selo')).toHaveText('Autorizada');
    await expect(l.locator('.nh-erros')).toContainText('E0822');
    await expect(l.locator('.nh-erros')).toContainText('prazo do municipio para cancelar a NFS-e expirou');
    await expect(l.locator('.nh-erros')).toContainText(ORIENT);
    await expect(l.locator('.nh-canc-pend')).toHaveCount(0);
    expect(S.postsEvento[chave]).toBe(1);
    expect((await pedido(page)).nfse_tentativas[0].cancelamento.status).toBe('rejeitada');
    expect((await lerLS(page, 'sc_nf'))[0].status).toBe('autorizada');
    // tenta de novo (a janela continua aberta)
    S.modoEvento = 'aceita';
    await page.locator('#nc-ok').click();
    await page.locator('#sc-modal-ok').click();
    await expect(linha(page, 'cancelada')).toHaveCount(1);
    await expect(page.locator('#nfse-cancelar')).toHaveCount(0);
    expect(S.postsEvento[chave]).toBe(2);
    expect((await lerLS(page, 'sc_nf'))[0].status).toBe('cancelada');
});

test('Queda depois de registrar: fica "Cancelamento pendente"; clicar Cancelar de novo CONSULTA (nenhum POST novo) e a nota vira Cancelada', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    const chave = await chaveDa(page);
    await abrirHist(page);
    S.modoEvento = 'queda-gerou';
    await cancelarPelaTela(page);
    await expect(page.locator('#nfse-cancelar')).toHaveCount(0);
    expect(S.postsEvento[chave]).toBe(1);
    const l = linha(page, 'autorizada');
    await expect(l.locator('.nh-canc-pend')).toHaveText('Cancelamento pendente');
    await expect(l.locator('.nh-verificar-canc')).toBeVisible();
    await expect(page.locator('#nh-aviso')).toContainText('Verificar cancelamento');
    expect((await pedido(page)).nfse_tentativas[0].cancelamento.status).toBe('desconhecido');
    expect((await lerLS(page, 'sc_nf'))[0].status).toBe('autorizada');
    // Cancelar de novo: consulta primeiro, acha o evento e NAO reenvia
    await cancelarPelaTela(page);
    await expect(page.locator('#nfse-cancelar')).toHaveCount(0);
    await expect(linha(page, 'cancelada')).toHaveCount(1);
    expect(S.postsEvento[chave]).toBe(1);
    const t = (await pedido(page)).nfse_tentativas[0];
    expect(t.cancelamento.status).toBe('cancelada');
    expect(t.cancelamento.confirmada_por_consulta).toBe(true);
    const nf = (await lerLS(page, 'sc_nf'))[0];
    expect(nf.status).toBe('cancelada');
    expect(nf.xml_cancelamento).toContain('e101101');
});

test('E0840: consulta e fica Cancelada sem novo envio', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    const chave = await chaveDa(page);
    // o evento ja existe na Receita (feito fora do SCTech ou por uma tentativa perdida)
    S.eventos.set(chave, [{ tipo: '101101', dh: '2026-12-20T09:00:00-03:00', xml: '<evento xmlns="' + NS + '"><infEvento><nSeqEvento>1</nSeqEvento><dhProc>2026-12-20T09:00:00-03:00</dhProc><pedRegEvento><infPedReg><chNFSe>' + chave + '</chNFSe><e101101/></infPedReg></pedRegEvento></infEvento></evento>' }]);
    await abrirHist(page);
    await cancelarPelaTela(page);
    await expect(page.locator('#nfse-cancelar')).toHaveCount(0);
    await expect(linha(page, 'cancelada')).toHaveCount(1);
    expect(S.postsEvento[chave]).toBe(1);   // so o POST que recebeu E0840; a consulta resolveu
    const t = (await pedido(page)).nfse_tentativas[0];
    expect(t.cancelamento.status).toBe('cancelada');
    expect(t.cancelamento.confirmada_por_consulta).toBe(true);
    expect(t.cancelamento.erros).toEqual([]);
    expect((await lerLS(page, 'sc_nf'))[0].status).toBe('cancelada');
});

test('Queda sem registrar: pendente; antes de 5 min "Verificar cancelamento" diz para aguardar; depois de 6 min diz que a Receita não tem o cancelamento e libera tentar de novo', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    const chave = await chaveDa(page);
    await abrirHist(page);
    S.modoEvento = 'queda-nao-gerou';
    await cancelarPelaTela(page);
    await expect(linha(page, 'autorizada').locator('.nh-canc-pend')).toHaveText('Cancelamento pendente');
    expect(S.postsEvento[chave]).toBe(1);
    // antes de 5 minutos
    await linha(page, 'autorizada').locator('.nh-verificar-canc').click();
    await expect(page.locator('#nh-aviso')).toContainText('Verifique de novo em alguns minutos');
    await expect(linha(page, 'autorizada').locator('.nh-canc-pend')).toHaveCount(1);
    expect(S.postsEvento[chave]).toBe(1);
    // depois de 6 minutos
    await page.clock.setFixedTime(MAIS6MIN);
    await linha(page, 'autorizada').locator('.nh-verificar-canc').click();
    await expect(page.locator('#nh-aviso')).toContainText('A Receita não tem o cancelamento desta nota: pode tentar de novo.');
    await expect(linha(page, 'autorizada').locator('.nh-canc-pend')).toHaveCount(0);
    await expect(linha(page, 'autorizada').locator('.nh-verificar-canc')).toHaveCount(0);
    expect(S.postsEvento[chave]).toBe(1);
    expect((await pedido(page)).nfse_tentativas[0].cancelamento.status).toBe('rejeitada');
    // liberado: tenta de novo
    S.modoEvento = 'aceita';
    await cancelarPelaTela(page);
    await expect(linha(page, 'cancelada')).toHaveCount(1);
    expect(S.postsEvento[chave]).toBe(2);
});

test('Duas janelas/duplo clique: um único POST à Receita', async ({ page, context }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    const chave = await chaveDa(page);
    const page2 = await context.newPage();
    await page2.route('https://viacep.com.br/**', r => r.fulfill({ json: VIACEP }));
    await page2.route('https://brasilapi.com.br/**', r => r.abort());
    await page2.setViewportSize({ width: 1280, height: 900 });
    await page2.clock.setFixedTime(HOJE);
    await page2.goto(BASE + '/login.html');   // a sessao fica no sessionStorage (por aba); o resto (localStorage, IndexedDB) e do contexto
    await page2.evaluate(() => sessionStorage.setItem('sc_user', JSON.stringify({ id: 1, email: 'teste@sctech.local' })));
    await page2.goto(BASE + '/pedidos.html');
    await abrirHist(page);
    await abrirHist(page2);
    await preencherCancelar(page);
    await preencherCancelar(page2);
    await page.locator('#nc-ok').click();
    await page2.locator('#nc-ok').click();
    await expect(page.locator('#sc-modal-ok')).toBeVisible();
    await expect(page2.locator('#sc-modal-ok')).toBeVisible();
    await Promise.all([page.locator('#sc-modal-ok').click(), page2.locator('#sc-modal-ok').click()]);
    await expect(page.locator('#nfse-cancelar')).toHaveCount(0);
    await expect(page2.locator('#nfse-cancelar')).toHaveCount(0);
    await expect.poll(async () => (await pedido(page)).nfse_tentativas[0].cancelamento.status).toBe('cancelada');
    expect(S.postsEvento[chave]).toBe(1);
    // duplo clique na mesma janela: a segunda chamada nem comeca
    const r = await page.evaluate(async () => {
        const t = NfseEmissao.pedidoDe(26401).nfse_tentativas[0];
        const d = { cMotivo: '2', xMotivo: 'Serviço não foi prestado ao cliente' };
        const [a, b] = await Promise.all([NfseEmissao.cancelarNfse(26401, t.id, d), NfseEmissao.cancelarNfse(26401, t.id, d)]);
        return [a.resultado, b.resultado];
    });
    expect(r).toEqual(['cancelada', 'aguardar']);
    expect(S.postsEvento[chave]).toBe(1);
    await page2.close();
});

test('Senha do certificado cancelada: nada é gravado no pedido nem enviado', async ({ page }) => {
    const ped = PEDIDOS();
    ped[0].nfse_tentativas = [{ id: ID_42, numero: 42, serie: '1', ambiente: 'testes', status: 'autorizada', criada_em: HOJE.toISOString(), atualizada_em: HOJE.toISOString(), envios: 1,
        erros: [], mensagem: '', chave: '7'.repeat(50), numero_nfse: '1', xml_nfse: '', historico: [], v_serv: '3450.00', tomador_doc: '12345678909' }];
    await abrir(page, null, { sc_ped: ped });
    await abrirHist(page);
    await preencherCancelar(page);
    await page.locator('#nc-ok').click();
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#nfse-senha-campo')).toBeVisible();   // o servidor nao tem o certificado carregado: pede a senha
    await page.locator('#nfse-senha-cancelar').click();
    await expect(page.locator('#nc-msg')).toContainText('Nada foi enviado');
    await expect(page.locator('#nfse-cancelar')).toBeVisible();
    expect((await pedido(page)).nfse_tentativas[0].cancelamento).toBeUndefined();
    expect(S.postsEvento).toEqual({});
});
