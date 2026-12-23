// Substituicao da NFS-e: "Substituir NFS-e" no historico abre a emissao ligada a nota antiga (grupo subst da DPS); a antiga vira Substituida
// (marcada pelo SCTech so depois de a nova ser autorizada, nunca por evento enviado pelo cliente) e a reconciliacao e idempotente.
// AUTOSSUFICIENTE (como nfse-cancelamento.spec.js): cada teste sobe a "Receita falsa" e o servidor REAL do SCTech em portas livres.
// Rodar:  cd <pasta do playwright> && NODE_PATH=$PWD/node_modules TESTDIR=<projeto>/tests/e2e npx playwright test -c repo.config.js nfse-substituicao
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

const MOTIVOS = [['', 'Escolha o motivo'], ['01', 'Desenquadramento de NFS-e do Simples Nacional'], ['02', 'Enquadramento de NFS-e no Simples Nacional'],
    ['03', 'Inclusão Retroativa de Imunidade/Isenção para NFS-e'], ['04', 'Exclusão Retroativa de Imunidade/Isenção para NFS-e'],
    ['05', 'Rejeição de NFS-e pelo tomador ou pelo intermediário se responsável pelo recolhimento do tributo'], ['99', 'Outros']];
const MSG_ESCOLHA = 'Substituição: escolha o motivo.';
const MSG_OUTROS = 'Substituição: com o motivo "Outros" a justificativa é obrigatória (15 a 255 caracteres).';
const JUST_SUBST = 'Tomador rejeitou a nota emitida';
const dpsId = n => 'DPS' + '4106902' + '2' + '12345678000195' + '00001' + String(n).padStart(15, '0');

// abre o historico e clica em "Substituir NFS-e" da linha Autorizada
async function abrirSubst(page) {
    await abrirHist(page);
    await linha(page, 'autorizada').locator('.nh-substituir').click();
    await expect(page.locator('#nfse-emissao')).toBeVisible();
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');
}
// emite a nota 1 (pede a senha), abre a substituicao e escolhe o motivo
async function prepararSubst(page, motivo, just) {
    await emitirNota(page, 26401, true);
    const chave = await chaveDa(page);
    await abrirSubst(page);
    await page.locator('#ne-subst-motivo').selectOption(motivo || '05');
    if (just) await page.locator('#ne-subst-xmotivo').fill(just);
    return chave;
}
const pendencias = page => page.locator('#ne-pendencias');
// substitui e deixa a nota nova autorizada; fecha a tela de emissao
async function substituirPelaTela(page, motivo, just) {
    const chave = await prepararSubst(page, motivo, just);
    await expect(page.locator('#ne-emitir')).toBeEnabled();
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    await page.locator('#nfse-emissao .modal-close').click();
    return chave;
}

test('Substituir NFS-e abre a emissão ligada à nota antiga: título, bloco da nota substituída, motivo sem pré-seleção; Emitir fica bloqueado até escolher o motivo', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    const chave = await chaveDa(page);
    await abrirHist(page);
    await expect(linha(page, 'autorizada').locator('.nh-substituir')).toHaveText('Substituir NFS-e');
    await linha(page, 'autorizada').locator('.nh-substituir').click();
    await expect(page.locator('#nfse-hist')).toHaveCount(0);
    await expect(page.locator('#nfse-emissao')).toBeVisible();
    await expect(page.locator('#nfse-emissao .modal-header h3')).toHaveText('Substituir NFS-e — Pedido #26401');
    await expect(page.locator('#ne-subst')).toContainText('Substitui a NFS-e nº 1 (chave ' + chave + ')');
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');
    await expect(page.locator('#ne-subst-motivo')).toHaveValue('');
    expect(await page.locator('#ne-subst-motivo option').evaluateAll(os => os.map(o => [o.value, o.textContent]))).toEqual(MOTIVOS);
    await expect(page.locator('#ne-subst-cont')).toHaveText('0 / 255');
    await expect(page.locator('#ne-emitir')).toHaveText('Emitir NFS-e');
    await expect(page.locator('#ne-emitir')).toBeDisabled();
    await expect(pendencias(page)).toContainText(MSG_ESCOLHA);
    await page.locator('#ne-subst-motivo').selectOption('05');
    await expect(pendencias(page)).not.toContainText('Substituição');
    await expect(page.locator('#ne-emitir')).toBeEnabled();
    await page.locator('#ne-subst-motivo').selectOption('');
    await expect(page.locator('#ne-emitir')).toBeDisabled();
    await expect(pendencias(page)).toContainText(MSG_ESCOLHA);
    expect(S.ultimaDps.idDps).toBe(dpsId(42));   // nada novo foi enviado: so a nota 1
    expect(S.postsEvento).toEqual({});
});

test('Motivo 99 exige justificativa (E0078); 01 a 05 não', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await abrirSubst(page);
    await page.locator('#ne-subst-motivo').selectOption('99');
    await expect(pendencias(page)).toContainText(MSG_OUTROS);
    await expect(page.locator('#ne-emitir')).toBeDisabled();
    await page.locator('#ne-subst-xmotivo').fill('x'.repeat(14));
    await expect(page.locator('#ne-subst-cont')).toHaveText('14 / 255');
    await expect(pendencias(page)).toContainText('Substituição: a justificativa deve ter de 15 a 255 caracteres.');
    await expect(page.locator('#ne-emitir')).toBeDisabled();
    await page.locator('#ne-subst-xmotivo').fill('x'.repeat(15));
    await expect(pendencias(page)).not.toContainText('Substituição');
    await expect(page.locator('#ne-emitir')).toBeEnabled();
    await page.locator('#ne-subst-xmotivo').fill('');
    await expect(pendencias(page)).toContainText(MSG_OUTROS);
    for (const cod of ['01', '02', '03', '04', '05']) {
        await page.locator('#ne-subst-motivo').selectOption(cod);
        await expect(pendencias(page)).not.toContainText('Substituição');
        await expect(page.locator('#ne-emitir')).toBeEnabled();
    }
});

test('Substituição autorizada: DPS leva subst, número novo (43), sem o aviso de "já tem a NFS-e", antiga vira Substituída, nova mostra "Substitui a NFS-e nº 1", sc_nf: antiga cancelada com substituida_por, DANFSe antigo "NFS-e SUBSTITUÍDA", DANFSe novo "Substitui a NFS-e"', async ({ page }) => {
    await abrir(page);
    const chaveAntiga = await prepararSubst(page, '05');
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(await page.locator('#sc-modal-ok').isVisible()).toBe(false);   // sem "Este pedido ja tem a NFS-e ... Emitir outra mesmo assim?"
    // a DPS leva o grupo subst e o numero novo
    expect(S.ultimaDps.idDps).toBe(dpsId(43));
    expect(S.ultimaDps.verificacao.ok).toBe(true);
    expect(S.ultimaDps.xmlAssinado).toContain('<subst><chSubstda>' + chaveAntiga + '</chSubstda><cMotivo>05</cMotivo>');
    // quem registra o evento 105102 na antiga e a Receita; o SCTech nao envia evento algum
    expect(S.eventos.get(chaveAntiga)[0].tipo).toBe('105102');
    expect(S.postsEvento).toEqual({});
    const notas = await lerLS(page, 'sc_nf');
    expect(notas).toHaveLength(2);
    const nova = notas.find(n => n.id_dps === dpsId(43));
    const antiga = notas.find(n => n.id_dps === dpsId(42));
    expect(antiga.status).toBe('cancelada');
    expect(antiga.substituida_por).toBe(nova.chave);
    expect(antiga.eventos.map(e => e.tipo)).toEqual(['emissao', 'cancelada']);
    expect(antiga.eventos[1].texto || antiga.eventos[1].descricao || JSON.stringify(antiga.eventos[1])).toContain('substituída pela nota nº 2');
    expect(nova.status).not.toBe('cancelada');
    const ts = (await pedido(page)).nfse_tentativas;
    expect(ts[1].substitui).toEqual({ chave: chaveAntiga, cMotivo: '05', xMotivo: '' });
    expect(ts[0].status).toBe('autorizada');
    expect(ts[0].cancelamento.status).toBe('substituida');
    expect(ts[0].cancelamento.substituida_por).toBe(nova.chave);
    expect(ts[0].cancelamento.numero_nova).toBe('2');
    // historico
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    const velha = linha(page, 'substituida');
    await expect(velha).toHaveCount(1);
    await expect(velha.locator('.nh-selo')).toHaveText('Substituída');
    await expect(velha.locator('.nh-subst-por')).toHaveText('Substituída pela NFS-e nº 2');
    await expect(velha.locator('.nh-cancelar')).toHaveCount(0);
    await expect(velha.locator('.nh-substituir')).toHaveCount(0);
    const atual = linha(page, 'autorizada');
    await expect(atual).toHaveCount(1);
    await expect(atual.locator('.nh-subst-de')).toHaveText('Substitui a NFS-e nº 1');
    await expect(atual.locator('.nh-cancelar')).toHaveCount(1);
    await expect(atual.locator('.nh-substituir')).toHaveCount(1);
    // DANFSe das duas notas
    await velha.locator('.nh-ver').click();
    await expect(page.locator('#doc-modal-paper')).toContainText('NFS-e SUBSTITUÍDA');
    await page.locator('.doc-modal-btn-close').click();
    await atual.locator('.nh-ver').click();
    await expect(page.locator('#doc-modal-paper')).toContainText('Substitui a NFS-e');
    await expect(page.locator('#doc-modal-paper')).toContainText(chaveAntiga);
    await page.locator('.doc-modal-btn-close').click();
    // detalhes da nota nova
    await atual.locator('.nh-detalhes').click();
    await expect(page.locator('#nfse-det')).toContainText('Substitui a NFS-e nº');
    await page.locator('#nfse-det .modal-close').click();
    await page.locator('#nfse-hist .modal-close').click();
    // a nota nova esta ativa: o pedido continua travado
    await page.evaluate(() => { excluirPedido(26401); });
    await expect(page.locator('#sc-modal-msg')).toContainText('NFS-e nº 2 autorizada');
    await page.locator('#sc-modal-ok').click();
});

test('Rejeição E0046 (antiga já cancelada em outro lugar) mostra a mensagem da Receita e a orientação; E0050 idem; nada fica marcado', async ({ page }) => {
    await abrir(page);
    const chave = await prepararSubst(page, '05');
    // a Receita ja tem um evento na nota antiga (cancelada fora do SCTech)
    S.eventos.set(chave, [{ tipo: '101101', dh: '2026-12-20T09:00:00-03:00', xml: '<evento xmlns="' + NS + '"/>' }]);
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('A Receita recusou a nota');
    await expect(page.locator('#ne-erros')).toContainText('E0046');
    await expect(page.locator('#ne-erros')).toContainText('possui evento e nao pode ser substituida');
    await expect(page.locator('#nfse-emissao .ne-orient')).toHaveText('Esta NFS-e já está cancelada: não pode ser substituída.');
    expect((await pedido(page)).nfse_tentativas[0].cancelamento).toBeUndefined();
    expect((await pedido(page)).nfse_tentativas[1].status).toBe('rejeitada');
    expect(await lerLS(page, 'sc_nf')).toHaveLength(1);
    // outro motivo de recusa: prazo do municipio (E0050); o mesmo numero e reaproveitado
    S.eventos.delete(chave);
    S.rejeitarSubst = 'E0050';
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-erros')).toContainText('E0050');
    await expect(page.locator('#nfse-emissao .ne-orient')).toHaveText('O prazo do município para substituir esta NFS-e acabou. Fale com o contador.');
    expect(S.postsPorId[dpsId(43)]).toBe(2);
    expect((await pedido(page)).nfse_tentativas).toHaveLength(2);
    // historico: antiga continua Autorizada; a recusada mostra o codigo e a orientacao
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    await expect(linha(page, 'autorizada')).toHaveCount(1);
    await expect(linha(page, 'autorizada').locator('.nh-selo')).toHaveText('Autorizada');
    await expect(linha(page, 'substituida')).toHaveCount(0);
    await expect(linha(page, 'rejeitada').locator('.nh-erros')).toContainText('E0050');
    await expect(linha(page, 'rejeitada').locator('.nh-orient')).toHaveText('O prazo do município para substituir esta NFS-e acabou. Fale com o contador.');
    expect((await lerLS(page, 'sc_nf'))).toHaveLength(1);
    expect((await lerLS(page, 'sc_nf'))[0].status).toBe('autorizada');
    // "Corrigir e tentar de novo" volta para a substituicao ligada a mesma nota antiga
    await linha(page, 'rejeitada').locator('.nh-corrigir').click();
    await expect(page.locator('#nfse-emissao .modal-header h3')).toHaveText('Substituir NFS-e — Pedido #26401');
    await expect(page.locator('#ne-subst')).toContainText(chave);
});

test('Queda depois de a Receita gerar a nota substituta: pendente; "Verificar agora" anexa a nota nova e a antiga vira Substituída (reconciliação)', async ({ page }) => {
    await abrir(page);
    const chave = await prepararSubst(page, '05');
    S.modo = 'queda-gerou';
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    expect((await pedido(page)).nfse_tentativas[1].substitui.chave).toBe(chave);   // gravado ANTES de enviar
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    await expect(linha(page, 'substituida')).toHaveCount(0);
    await expect(linha(page, 'autorizada')).toHaveCount(1);
    S.modo = 'autorizada';
    await linha(page, 'pendente').locator('.nh-verificar').click();
    await expect(page.locator('#nh-aviso')).toContainText('A Receita gerou a NFS-e nº 2. A nota foi anexada ao pedido.');
    await expect(linha(page, 'substituida')).toHaveCount(1);
    await expect(linha(page, 'substituida').locator('.nh-subst-por')).toHaveText('Substituída pela NFS-e nº 2');
    await expect(linha(page, 'autorizada').locator('.nh-subst-de')).toHaveText('Substitui a NFS-e nº 1');
    expect(S.postsPorId[dpsId(43)]).toBe(1);   // nunca reenviou
    expect(S.postsEvento).toEqual({});
    const notas = await lerLS(page, 'sc_nf');
    expect(notas).toHaveLength(2);
    expect(notas.find(n => n.id_dps === dpsId(42)).status).toBe('cancelada');
    expect(notas.find(n => n.id_dps === dpsId(42)).substituida_por).toBe(notas.find(n => n.id_dps === dpsId(43)).chave);
    expect((await pedido(page)).nfse_tentativas[0].cancelamento.status).toBe('substituida');
});

test('Selo do pedido: nota ativa mostra a nova; com a última nota substituída (e nenhuma ativa) mostra "substituída" em cinza', async ({ page }) => {
    await abrir(page);
    await substituirPelaTela(page, '05');
    await expect(page.locator('tr', { hasText: '26401' }).locator('.selo-nfse')).toHaveText('NFS-e nº 2');
    await page.evaluate(() => {   // so a nota antiga (substituida) fica guardada
        const nf = JSON.parse(localStorage.getItem('sc_nf'));
        localStorage.setItem('sc_nf', JSON.stringify(nf.filter(n => n.numero === '1')));
    });
    await page.reload();
    const selo = page.locator('tr', { hasText: '26401' }).locator('.selo-nfse');
    await expect(selo).toHaveText('NFS-e nº 1 substituída');
    await expect(selo).toHaveClass(/fin-badge-gray/);
});

test('Recarregar a página entre a emissão autorizada e a marcação da antiga: ao abrir o histórico a antiga é marcada (idempotente)', async ({ page }) => {
    await abrir(page);
    await substituirPelaTela(page, '05');
    // simula a queda entre autorizar a nova e marcar a antiga: a antiga volta a "autorizada" sem cancelamento (e a nota guardada tambem)
    await page.evaluate(() => {
        const ped = JSON.parse(localStorage.getItem('sc_ped'));
        delete ped.find(p => p.id === 26401).nfse_tentativas[0].cancelamento;
        localStorage.setItem('sc_ped', JSON.stringify(ped));
        const nf = JSON.parse(localStorage.getItem('sc_nf'));
        const antiga = nf.find(n => n.numero === '1');
        antiga.status = 'autorizada'; delete antiga.substituida_por; antiga.eventos = antiga.eventos.filter(e => e.tipo !== 'cancelada');
        localStorage.setItem('sc_nf', JSON.stringify(nf));
    });
    await page.reload();
    await abrirHist(page);
    await expect(linha(page, 'substituida')).toHaveCount(1);
    await expect(linha(page, 'substituida').locator('.nh-selo')).toHaveText('Substituída');
    await expect(linha(page, 'autorizada')).toHaveCount(1);
    const ts = (await pedido(page)).nfse_tentativas;
    expect(ts[0].cancelamento.status).toBe('substituida');
    expect(ts[0].cancelamento.numero_nova).toBe('2');
    const nf = (await lerLS(page, 'sc_nf')).find(n => n.numero === '1');
    expect(nf.status).toBe('cancelada');
    expect(nf.substituida_por).toBe(ts[1].chave);
    expect(nf.eventos.filter(e => e.tipo === 'cancelada')).toHaveLength(1);
    // abrir de novo nao muda nada
    const antes = await page.evaluate(() => [localStorage.getItem('sc_ped'), localStorage.getItem('sc_nf')]);
    await page.locator('#nfse-hist .modal-close').click();
    await abrirHist(page);
    await page.locator('#nfse-hist .modal-close').click();
    await abrirHist(page);
    await expect(linha(page, 'substituida')).toHaveCount(1);
    const depois = await page.evaluate(() => [localStorage.getItem('sc_ped'), localStorage.getItem('sc_nf')]);
    expect(depois).toEqual(antes);
    expect(S.postsEvento).toEqual({});
});

test('Substituir nota de Testes com a empresa em Produção é bloqueado', async ({ page }) => {
    await abrir(page);
    await emitirNota(page, 26401, true);
    await page.evaluate(() => {
        const e = JSON.parse(localStorage.getItem('sc_empresa'));
        e.fiscal.ambiente = 'producao';
        localStorage.setItem('sc_empresa', JSON.stringify(e));
    });
    await page.reload();
    await abrirHist(page);
    const posts = Object.assign({}, S.postsPorId);
    await linha(page, 'autorizada').locator('.nh-substituir').click();
    await expect(page.locator('#sc-modal-msg')).toHaveText('A NFS-e a substituir é de Testes e a empresa está em Produção. Nada foi enviado.');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#nfse-emissao')).toHaveCount(0);
    expect(S.postsPorId).toEqual(posts);
    expect(S.postsEvento).toEqual({});
    expect((await pedido(page)).nfse_tentativas).toHaveLength(1);
});

test('Cancelar a nota substituta libera o pedido (a antiga substituída não o trava)', async ({ page }) => {
    await abrir(page);
    await substituirPelaTela(page, '05');
    await abrirHist(page);
    await cancelarPelaTela(page, { motivo: '1', just: 'Valor do serviço digitado errado' });
    await expect(page.locator('#nfse-cancelar')).toHaveCount(0);
    await expect(linha(page, 'cancelada')).toHaveCount(1);
    await expect(linha(page, 'substituida')).toHaveCount(1);
    await expect(linha(page, 'autorizada')).toHaveCount(0);
    await page.locator('#nfse-hist .modal-close').click();
    await page.evaluate(() => { excluirPedido(26401); });
    await expect(page.locator('#sc-modal-msg')).toContainText('Excluir este pedido permanentemente?');
    await expect(page.locator('#sc-modal-msg')).not.toContainText('NFS-e');
    await page.locator('#sc-modal-cancel').click();
    expect((await lerLS(page, 'sc_ped')).map(p => p.id)).toContain(26401);
});

test('Substituição recusada seguida de "Emitir NFS-e" comum: pede a confirmação de "já tem a NFS-e" e, ao cancelar, nada é enviado', async ({ page }) => {
    await abrir(page);
    await prepararSubst(page, '05');
    S.rejeitarSubst = 'E0050';
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#ne-erros')).toContainText('E0050');
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirHist(page);
    await expect(linha(page, 'substituida')).toHaveCount(0);
    expect(S.postsPorId[dpsId(43)]).toBe(1);
    // emissao comum pelo botao do topo do historico
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#nfse-emissao')).toBeVisible();
    await expect(page.locator('#ne-subst')).toHaveCount(0);
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');
    await page.locator('#ne-emitir').click();
    await expect(page.locator('#sc-modal-msg')).toHaveText('Este pedido já tem a NFS-e nº 1. Emitir outra mesmo assim?');
    await page.locator('#sc-modal-cancel').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');   // mostra a nota que ja existe
    expect(S.postsPorId[dpsId(43)]).toBe(1);   // nenhum POST novo
    expect(Object.keys(S.postsPorId)).toHaveLength(2);
    expect((await lerLS(page, 'sc_nf'))).toHaveLength(1);
    // confirmando, a emissao comum sai SEM subst e a antiga nao e marcada
    await page.locator('#ne-emitir').click();
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.ultimaDps.xmlAssinado).not.toContain('<subst>');
    const ts = (await pedido(page)).nfse_tentativas;
    expect(ts[1].substitui).toBeUndefined();
    expect(ts[0].cancelamento).toBeUndefined();
});
