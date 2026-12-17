// Entrega 3 da NFS-e: emissao pelo servidor local (assinatura, TLS mutuo, envio, consulta, sem duplicidade).
// AUTOSSUFICIENTE: cada teste sobe a "Receita falsa" (HTTPS local com certificado falso) e o servidor REAL do SCTech
// (servidor/servidor.js) em portas livres, apontado para ela. Nao precisa de BASE nem de servidor externo, e nunca fala com a Receita de verdade.
// Rodar:  cd <pasta do playwright> && NODE_PATH=$PWD/node_modules TESTDIR=<projeto>/tests/e2e npx playwright test -c repo.config.js nfse-envio
// Relogio do navegador fixo em 01/12/2026. ViaCEP e BrasilAPI sao interceptados.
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

// Guarda o .pfx no IndexedDB do SCTech (como o cartao do certificado faz), sem a senha.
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
async function abrir(page, fiscal, pagina) {
    await page.route('https://viacep.com.br/**', r => r.fulfill({ json: VIACEP }));
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: PEDIDOS(), sc_cli: CLIENTES, sc_empresa: EMPRESA(fiscal) });
    await semearCertificado(page);
    await page.goto(BASE + (pagina || '/pedidos.html'));
    if (/empresa\.html#fiscal/.test(pagina || '')) await page.locator('#fis-abrir-nfse').click();   // a configuracao da NFS-e fica atras do cartao
}
const ibgeEmpresa = (page, v) => page.evaluate(v => { const e = JSON.parse(localStorage.getItem('sc_empresa')); e.municipio_ibge = v; e.fiscal.municipio_ibge = v; localStorage.setItem('sc_empresa', JSON.stringify(e)); NfseConfig.recarregar(); }, v);
const menuPed = (page, id) => page.locator(`button[aria-label="Ações do pedido #${id}"]`);
async function abrirTela(page, id) {
    await menuPed(page, id || 26401).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();   // entrega 4: a acao abre o historico; Emitir NFS-e abre a tela de emissao
    await page.locator('#nh-emitir').click();
    await expect(page.locator('#nfse-emissao')).toBeVisible();
    await expect(page.locator('#ne-tom-ibge')).toHaveValue('3509502');
}
const senha = async (page, texto) => { await page.locator('#nfse-senha-campo').fill(texto || SENHA); await page.locator('#nfse-senha-ok').click(); };
const pedido = (page, id) => page.evaluate(i => JSON.parse(localStorage.getItem('sc_ped')).find(p => p.id === i), id || 26401);
const proximo = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')).fiscal.dps.proximo_numero);
const emitirBtn = page => page.locator('#ne-emitir');

test('Emitir NFS-e: pede a senha UMA vez, mostra autorizada, usa o A1 (TLS mutuo) e guarda a tentativa no pedido', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await emitirBtn(page).click();
    // senha errada nao passa e nao e repetida na tela
    await expect(page.locator('#nfse-senha-campo')).toBeVisible();
    await senha(page, 'senha-errada-123');
    await expect(page.locator('#nfse-senha-aviso')).toHaveText('Senha incorreta — confira e tente de novo.');
    await expect(page.locator('#nfse-senha-campo')).toHaveValue('');
    expect(await page.locator('#nfse-senha-overlay').innerText()).not.toContain('senha-errada-123');
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    await expect(page.locator('#ne-resultado')).toContainText('Número da nota: 1');
    await expect(page.locator('#ne-resultado')).toContainText('Ambiente de Testes');
    await expect(page.locator('#nfse-senha-overlay')).toHaveCount(0);

    // a Receita falsa recebeu UM envio, assinado, com o certificado de cliente da empresa
    expect(S.postsNfse()).toBe(1);
    expect(S.postsPorId[ID_42]).toBe(1);
    expect(S.registros.find(r => r.metodo === 'POST').clienteCN).toContain('EMPRESA TESTE LTDA:12345678000195');
    expect(S.ultimaDps.verificacao).toEqual({ ok: true, algoritmo: 'sha1' });
    expect(S.ultimaDps.certConfere).toBe(true);
    expect(S.ultimaDps.xmlAssinado).toContain('<vServ>3450.00</vServ>');
    expect(S.ultimaDps.xmlAssinado).toContain('Cortina Sala — 3,20 m × 2,60 m — R$ 1.500,00');

    // numero reservado e tentativa gravada no pedido
    expect(await proximo(page)).toBe(43);
    const p = await pedido(page);
    expect(p.nfse_tentativas).toHaveLength(1);
    expect(p.nfse_tentativas[0]).toMatchObject({ id: ID_42, numero: 42, serie: '1', ambiente: 'testes', status: 'autorizada', envios: 1, numero_nfse: '1' });
    expect(p.nfse_tentativas[0].chave).toMatch(/^\d{50}$/);
    expect(p.nfse_tentativas[0].xml_nfse).toContain('<nNFSe>1</nNFSe>');

    // a senha nao esta em lugar nenhum do navegador
    const guardado = await page.evaluate(async () => {
        const partes = [JSON.stringify(localStorage), JSON.stringify(sessionStorage)];
        for (const info of await indexedDB.databases()) {
            partes.push(await new Promise(ok => { const r = indexedDB.open(info.name); r.onsuccess = () => { const d = r.result; const l = Array.from(d.objectStoreNames); if (!l.length) { d.close(); ok(''); return; } const t = d.transaction(l, 'readonly'); const acc = []; l.forEach(n => { const g = t.objectStore(n).getAll(); g.onsuccess = () => acc.push(JSON.stringify(g.result, (k, v) => v instanceof ArrayBuffer ? 'bytes' : v)); }); t.oncomplete = () => { d.close(); ok(acc.join('')); }; }; }));
        }
        return partes.join('\n');
    });
    expect(guardado).not.toContain(SENHA);

    // segunda nota (outro pedido): o servidor ja tem o certificado aberto -> NAO pede a senha de novo
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirTela(page, 26402);
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    await expect(page.locator('#nfse-senha-overlay')).toHaveCount(0);
    expect(S.postsNfse()).toBe(2);
    expect(await proximo(page)).toBe(44);
    expect(S.ultimaDps.idDps).toContain('000000000000043');
});

test('Cancelar a janela da senha: nada e reservado nem enviado', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await emitirBtn(page).click();
    await page.locator('#nfse-senha-cancelar').click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('Emissão não iniciada');
    await expect(page.locator('#ne-resultado')).toContainText('Nada foi enviado');
    expect(S.registros).toHaveLength(0);
    expect(await proximo(page)).toBe(42);
    expect((await pedido(page)).nfse_tentativas).toBeUndefined();
    await expect(emitirBtn(page)).toBeEnabled();
});

test('Rejeicao mostra o codigo e o motivo, mantem o numero e permite corrigir e reenviar SEM duplicar', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'rejeitada';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('A Receita recusou a nota');
    await expect(page.locator('#ne-erros')).toContainText('E0600');
    await expect(page.locator('#ne-erros')).toContainText('Aliquota do ISSQN nao pode ser informada para este regime.');
    await expect(page.locator('#ne-erros')).toContainText('(pAliq)');
    await expect(page.locator('#ne-resultado')).toContainText('o mesmo número (42) será usado');
    expect((await pedido(page)).nfse_tentativas[0].status).toBe('rejeitada');
    expect(await proximo(page)).toBe(43);
    await expect(emitirBtn(page)).toBeEnabled();

    // corrige (muda a discriminacao) e reenvia: mesmo numero 42, nenhum numero novo gasto
    S.modo = 'autorizada';
    await page.locator('#ne-desc').fill('Cortinas da sala, quarto e cozinha.');
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.postsPorId[ID_42]).toBe(2);
    expect(S.notas.size).toBe(1);
    expect(S.ultimaDps.xmlAssinado).toContain('Cortinas da sala, quarto e cozinha.');
    expect(await proximo(page)).toBe(43);
    const t = (await pedido(page)).nfse_tentativas;
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ numero: 42, status: 'autorizada', envios: 2 });
    expect(t[0].historico.map(h => h.status)).toEqual(['rejeitada', 'autorizada']);
});

test('Rejeicao com erros em minusculas tambem e lida; a rejeicao persiste ao reabrir a tela', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'rejeitada-min';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-erros li')).toHaveCount(2);
    await expect(page.locator('#ne-erros')).toContainText('E0160');
    await expect(page.locator('#ne-erros')).toContainText('E0037');
    await page.reload();
    await abrirTela(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('A Receita recusou a nota');
    await expect(page.locator('#ne-erros li')).toHaveCount(2);
});

test('Certificado recusado (403): mensagem de TLS, nada gerado, pode tentar de novo com o mesmo numero', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = '403';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('Certificado recusado pela Receita (TLS).');
    expect(S.notas.size).toBe(0);
    S.modo = 'autorizada';
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.postsPorId[ID_42]).toBe(2);
});

test('Queda DEPOIS de gerar a nota: fica pendente, sobrevive ao recarregar e a consulta recupera a nota SEM reenviar', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'queda-gerou';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    expect((await pedido(page)).nfse_tentativas[0].status).toBe('desconhecido');
    expect(S.notas.size).toBe(1);   // a Receita gerou; a resposta se perdeu
    expect(S.postsNfse()).toBe(1);

    // fecha e abre tudo de novo: a pendencia continua la
    await page.reload();
    await abrirTela(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    S.modo = 'autorizada';   // se reenviasse, a Receita falsa recusaria como duplicada
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    await expect(page.locator('#ne-resultado')).toContainText('Número da nota: 1');
    expect(S.postsNfse()).toBe(1);                       // NAO reenviou
    expect(S.registros.some(r => r.metodo === 'HEAD' && r.caminho.endsWith('/dps/' + ID_42))).toBe(true);
    expect(S.notas.size).toBe(1);
    const t = (await pedido(page)).nfse_tentativas;
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ status: 'autorizada', numero_nfse: '1' });
    expect(t[0].chave).toMatch(/^\d{50}$/);
    expect(await proximo(page)).toBe(43);
});

test('Queda ANTES de gerar: a consulta nao acha a nota e o reenvio usa o MESMO numero (uma nota so)', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'queda-nao-gerou';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    S.modo = 'autorizada';
    // E4.4: com menos de 5 minutos a Receita "nao ter a DPS" nao basta: avisa e NAO reenvia
    await emitirBtn(page).click();
    await expect(page.locator('#ne-resultado')).toContainText('A Receita ainda não respondeu sobre esta nota. Verifique de novo em alguns minutos.');
    expect(S.postsPorId[ID_42]).toBe(1);
    await page.clock.setFixedTime(new Date(HOJE.getTime() + 6 * 60 * 1000));
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    await expect(page.locator('#ne-resultado')).not.toContainText('Outra janela');   // a nova decisao antes de reservar nao aborta por engano
    expect(S.postsPorId[ID_42]).toBe(2);   // reenviou, mas so depois de consultar e com o mesmo numero
    expect(S.notas.size).toBe(1);
    const consultas = S.registros.map(r => r.metodo);
    expect(consultas.indexOf('HEAD')).toBeGreaterThan(consultas.indexOf('POST'));
    expect(consultas.lastIndexOf('POST')).toBeGreaterThan(consultas.indexOf('HEAD'));
    expect(await proximo(page)).toBe(43);
});

test('Tempo esgotado: vira pendente (nao reenvia sozinho) e a consulta decide', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'timeout';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente', { timeout: 20000 });
    await expect(page.locator('#ne-resultado')).toContainText('não respondeu a tempo');
    expect(S.postsNfse()).toBe(1);
    S.modo = 'autorizada';
    await page.clock.setFixedTime(new Date(HOJE.getTime() + 6 * 60 * 1000));   // E4.4: so depois de 5 min a consulta "nao existe" libera o reenvio
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.postsPorId[ID_42]).toBe(2);
    expect(S.notas.size).toBe(1);
});

test('Clique duplo no Emitir: um unico envio', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.atrasoMs = 700;
    await emitirBtn(page).dblclick();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.postsNfse()).toBe(1);
    expect((await pedido(page)).nfse_tentativas).toHaveLength(1);
    expect(await proximo(page)).toBe(43);
});

test('Duas abas: tentativa "enviando" recente gravada no pedido bloqueia novo envio; antiga manda consultar', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    // simula outra aba que acabou de gravar o envio (data do relogio fixo do navegador)
    const agora = await page.evaluate(() => new Date().toISOString());
    await page.evaluate(({ id, agora }) => {
        const l = JSON.parse(localStorage.getItem('sc_ped'));
        l.find(p => p.id === 26401).nfse_tentativas = [{ id, numero: 42, serie: '1', ambiente: 'testes', status: 'enviando', criada_em: agora, atualizada_em: agora, envios: 1, erros: [], mensagem: '', chave: '', numero_nfse: '', xml_nfse: '', historico: [] }];
        localStorage.setItem('sc_ped', JSON.stringify(l));
    }, { id: ID_42, agora });
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('Já existe uma emissão em andamento neste pedido');
    expect(S.postsNfse()).toBe(0);
    expect(S.registros.filter(r => r.metodo !== 'GET')).toHaveLength(0);
    expect(await proximo(page)).toBe(42);
    // o mesmo registro, agora velho (a outra aba morreu): consulta; a Receita nao tem a DPS -> reenvia com o mesmo numero
    await page.evaluate(() => {
        const l = JSON.parse(localStorage.getItem('sc_ped'));
        const t = l.find(p => p.id === 26401).nfse_tentativas[0];
        t.criada_em = t.atualizada_em = '2026-11-30T10:00:00.000Z';
        localStorage.setItem('sc_ped', JSON.stringify(l));
    });
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.postsPorId[ID_42]).toBe(1);
    expect(S.registros.some(r => r.metodo === 'HEAD')).toBe(true);
    expect(await proximo(page)).toBe(42);   // o numero ja estava reservado pela tentativa: nenhum novo
});

test('Consulta sem resposta da Receita: nada e reenviado e a tentativa continua pendente', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'queda-nao-gerou';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    // Receita fora do ar: troca o endereco por uma porta fechada reiniciando a fake
    await S.fechar();
    S = await iniciarSefinFalsa();   // outra porta: o SCTech continua apontando para a antiga
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('Não foi possível confirmar na Receita se a nota foi gerada');
    await expect(page.locator('#ne-resultado')).toContainText('nada foi reenviado');
    expect(S.registros).toHaveLength(0);
    expect((await pedido(page)).nfse_tentativas[0].status).toBe('desconhecido');
});

test('Esquecer senha agora: a proxima emissao pede a senha de novo', async ({ page }) => {
    await abrir(page, null, '/empresa.html#fiscal');
    await expect(page.locator('#nf-receita-card')).toBeVisible();
    await page.locator('#nf-testar-conexao').click();
    await senha(page);
    await expect(page.locator('#nf-teste-titulo')).toHaveText('Conexão com a Receita funcionando');
    await page.locator('#nf-testar-conexao').click();   // ja carregada: sem pedir senha
    await expect(page.locator('#nf-teste-titulo')).toHaveText('Conexão com a Receita funcionando');
    await expect(page.locator('#nfse-senha-overlay')).toHaveCount(0);
    await page.locator('#nf-esquecer-senha').click();
    await expect(page.locator('#nf-teste-ok')).toContainText('Senha esquecida');
    await page.locator('#nf-testar-conexao').click();
    await expect(page.locator('#nfse-senha-campo')).toBeVisible();
    await senha(page);
    await expect(page.locator('#nf-teste-titulo')).toHaveText('Conexão com a Receita funcionando');
});

test('Testar conexao mostra os passos (certificado, TLS com o A1, parametros do municipio) e o que deu errado', async ({ page }) => {
    await abrir(page, null, '/empresa.html#fiscal');
    await page.locator('#nf-testar-conexao').click();
    await senha(page);
    await expect(page.locator('#nf-teste-titulo')).toHaveText('Conexão com a Receita funcionando');
    await expect(page.locator('.nf-passo[data-passo="certificado"]')).toContainText('EMPRESA TESTE LTDA');
    await expect(page.locator('.nf-passo[data-passo="tls"]')).toContainText('certificado da empresa');
    await expect(page.locator('.nf-passo[data-passo="convenio"]')).toContainText('4106902');
    await expect(page.locator('#nf-teste-resultado')).toContainText('Nenhuma nota é emitida neste teste');
    expect(S.registros[0].caminho).toBe('/API/SefinNacional/parametros_municipais/4106902/convenio');
    expect(S.registros[0].clienteCN).toContain('EMPRESA TESTE LTDA');
    // municipio sem parametros na Receita
    await ibgeEmpresa(page, '0000000');
    await page.locator('#nf-testar-conexao').click();
    await expect(page.locator('#nf-teste-titulo')).toHaveText('A conexão com a Receita não está pronta');
    await expect(page.locator('.nf-passo[data-passo="convenio"]')).toContainText('convênio');
    // caminho alternativo configurado: a Receita falsa responde nos dois
    await ibgeEmpresa(page, '4106902');
    await page.locator('#nf-avancado summary').click();
    await page.locator('#nf-caminho').selectOption('/SefinNacional');
    await page.locator('#nf-testar-conexao').click();
    await expect(page.locator('#nf-teste-titulo')).toHaveText('Conexão com a Receita funcionando');
    expect(S.registros[S.registros.length - 1].caminho).toBe('/SefinNacional/parametros_municipais/4106902/convenio');
});

test('Avancado: assinatura, caminho de Testes e convenio do municipio sao salvos e a assinatura configurada e a usada', async ({ page }) => {
    await abrir(page, null, '/empresa.html#fiscal');
    await expect(page.locator('#nf-avancado')).toBeVisible();
    await page.locator('#nf-avancado summary').click();
    await expect(page.locator('#nf-assinatura')).toHaveValue('sha1');
    await expect(page.locator('#nf-caminho')).toHaveValue('/API/SefinNacional');
    await expect(page.locator('#nf-convenio')).toHaveValue('sim');
    await page.locator('#nf-assinatura').selectOption('sha256');
    await page.locator('#nf-convenio').selectOption('nao');
    await page.locator('#nf-salvar').click();
    const f = await page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')).fiscal);
    expect(f).toMatchObject({ assinatura: 'sha256', caminho_testes: '/API/SefinNacional', municipio_convenio_ativo: false });
    // convenio "nao" muda a regra da aliquota (ME/EPP regApTribSN=1 continua proibida) — so confere que a tela refletiu o salvo
    await page.reload();
    await page.locator('#fis-abrir-nfse').click();
    await page.locator('#nf-avancado summary').click();
    await expect(page.locator('#nf-assinatura')).toHaveValue('sha256');
    await expect(page.locator('#nf-convenio')).toHaveValue('nao');
    // e a emissao usa SHA-256
    await page.goto(BASE + '/pedidos.html');
    await abrirTela(page);
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.ultimaDps.verificacao).toEqual({ ok: true, algoritmo: 'sha256' });
});

test('B2: outra aba grava uma tentativa enquanto a janela da senha esta aberta — a primeira aba para, sem reservar nem enviar', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await emitirBtn(page).click();
    await expect(page.locator('#nfse-senha-campo')).toBeVisible();
    // "aba B": reserva o numero 42 e grava a tentativa enviando (proximo_numero vira 43), tudo direto no storage
    const agora = await page.evaluate(() => new Date().toISOString());
    await page.evaluate(({ id, agora }) => {
        const l = JSON.parse(localStorage.getItem('sc_ped'));
        l.find(p => p.id === 26401).nfse_tentativas = [{ id, numero: 42, serie: '1', ambiente: 'testes', status: 'enviando', criada_em: agora, atualizada_em: agora, envios: 1, erros: [], mensagem: '', chave: '', numero_nfse: '', xml_nfse: '', historico: [] }];
        localStorage.setItem('sc_ped', JSON.stringify(l));
        const e = JSON.parse(localStorage.getItem('sc_empresa')); e.fiscal.dps.proximo_numero = 43; localStorage.setItem('sc_empresa', JSON.stringify(e));
    }, { id: ID_42, agora });
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText(/Já existe uma emissão em andamento|Outra janela está emitindo/);
    expect(S.postsNfse()).toBe(0);
    expect(await proximo(page)).toBe(43);
    expect((await pedido(page)).nfse_tentativas).toHaveLength(1);
});

test('B2: o pedido ganha uma NFS-e AUTORIZADA em outra aba durante a janela da senha — nao emite outra', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await emitirBtn(page).click();
    await expect(page.locator('#nfse-senha-campo')).toBeVisible();
    const agora = await page.evaluate(() => new Date().toISOString());
    await page.evaluate(({ id, agora }) => {
        const l = JSON.parse(localStorage.getItem('sc_ped'));
        l.find(p => p.id === 26401).nfse_tentativas = [{ id, numero: 42, serie: '1', ambiente: 'testes', status: 'autorizada', criada_em: agora, atualizada_em: agora, envios: 1, erros: [], mensagem: '', chave: '1'.repeat(50), numero_nfse: '7', xml_nfse: '', historico: [] }];
        localStorage.setItem('sc_ped', JSON.stringify(l));
    }, { id: ID_42, agora });
    await senha(page);
    // a decisao inicial era "novo"; a nova leitura acha uma autorizada -> pergunta/aborta antes de reservar
    await expect(page.locator('#sc-modal-msg, #ne-res-titulo').first()).toBeVisible();
    if (await page.locator('#sc-modal-msg').isVisible().catch(() => false)) await page.locator('#sc-modal-cancel').click();
    expect(S.postsNfse()).toBe(0);
    expect(await proximo(page)).toBe(42);
});

test('R2.2: numero ja usado por OUTRO pedido (aba velha) e recusado pelo servidor e o navegador reserva um numero novo sozinho', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(await proximo(page)).toBe(43);
    // aba "velha" sem NENHUM registro local do 42 (ex.: backup antigo): so o servidor lembra; o contador volta para 42
    await page.evaluate(() => {
        const e = JSON.parse(localStorage.getItem('sc_empresa')); e.fiscal.dps.proximo_numero = 42; localStorage.setItem('sc_empresa', JSON.stringify(e));
        const l = JSON.parse(localStorage.getItem('sc_ped')); delete l.find(p => p.id === 26401).nfse_tentativas; localStorage.setItem('sc_ped', JSON.stringify(l));
        localStorage.setItem('sc_nf', '[]');
    });
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirTela(page, 26402);
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.postsNfse()).toBe(2);                        // so o segundo envio, com numero novo, chegou a Receita
    expect(S.ultimaDps.idDps).toContain('000000000000043');
    const t = (await pedido(page, 26402)).nfse_tentativas;
    expect(t.map(x => [x.numero, x.status])).toEqual([[42, 'descartada'], [43, 'autorizada']]);
    expect(await proximo(page)).toBe(44);
});

test('R3: nota achada na consulta que NAO confere com o pedido vira conflito: bloqueia, sem reenviar e sem numero novo', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'queda-gerou';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    // a tentativa guardada passa a "lembrar" outro valor (a nota da Receita nao confere)
    await page.evaluate(() => { const l = JSON.parse(localStorage.getItem('sc_ped')); l.find(p => p.id === 26401).nfse_tentativas[0].v_serv = '1.00'; localStorage.setItem('sc_ped', JSON.stringify(l)); });
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('Nota com este número não confere com o pedido');
    await expect(page.locator('#ne-resultado')).toContainText('Não reenvie; confira no Consulta Pública e fale com o suporte');
    expect((await pedido(page)).nfse_tentativas[0].status).toBe('conflito');
    // clicar de novo continua bloqueado: nada e enviado e nenhum numero novo e reservado
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('Nota com este número não confere com o pedido');
    expect(S.postsNfse()).toBe(1);
    expect(await proximo(page)).toBe(43);
    expect((await pedido(page)).nfse_tentativas).toHaveLength(1);
});

test('R3: servidor reiniciado entre o envio e a consulta — o remetente acha a propria nota e a anexa, sem reenviar', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'queda-gerou';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    // "reinicia" o servidor do SCTech: handler novo, memoria vazia (a mesma porta, para manter o storage do navegador)
    srv.removeAllListeners('request');
    const novo = Servidor.criarServidor({ sefin: { urlTestes: S.url, casTestes: [S.caPem], timeoutMs: 2500 } });
    novo.listeners('request').forEach(f => srv.on('request', f));
    S.modo = 'autorizada';
    await emitirBtn(page).click();
    await senha(page);   // a memoria do servidor foi apagada: pede a senha de novo
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.postsNfse()).toBe(1);
    expect((await pedido(page)).nfse_tentativas[0]).toMatchObject({ status: 'autorizada', numero: 42 });
});

test('R3.1: contador voltado (backup) atras de uma NFS-e conhecida: o navegador pula o numero ja usado, sem nem tentar o 42 e sem tocar na autorizada', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    const aut = (await pedido(page)).nfse_tentativas[0];
    await page.evaluate(() => { const e = JSON.parse(localStorage.getItem('sc_empresa')); e.fiscal.dps.proximo_numero = 42; localStorage.setItem('sc_empresa', JSON.stringify(e)); });
    await page.locator('#nfse-emissao .modal-close').click();
    await abrirTela(page, 26402);
    await emitirBtn(page).click();
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    expect(S.ultimaDps.idDps).toContain('000000000000043');
    expect(S.postsPorId[ID_42]).toBe(1);   // o 42 nao foi reenviado
    expect((await pedido(page, 26402)).nfse_tentativas.map(x => [x.numero, x.status])).toEqual([[43, 'autorizada']]);
    expect(JSON.stringify((await pedido(page)).nfse_tentativas[0])).toBe(JSON.stringify(aut));
    expect(await proximo(page)).toBe(44);
});
