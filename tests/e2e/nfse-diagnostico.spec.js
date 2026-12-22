// Entrega 5a da NFS-e: diagnostico para o teste real (relatorio para o suporte, sem senha/chave/pfx).
// AUTOSSUFICIENTE como nfse-envio.spec.js: cada teste sobe a "Receita falsa" (HTTPS local) e o servidor REAL do SCTech em portas livres,
// com a pasta de logs numa pasta temporaria (nunca servidor/logs do repositorio). Nao precisa de BASE nem de servidor externo.
// Rodar:  cd <pasta do playwright> && NODE_PATH=$PWD/node_modules TESTDIR=<projeto>/tests/e2e npx playwright test -c repo.config.js nfse-diagnostico
// Relogio do navegador fixo em 01/12/2026 10:00. ViaCEP e BrasilAPI sao interceptados. A area de transferencia e liberada no contexto.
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

const SECRETOS = [SENHA, 'PRIVATE KEY', PFX.toString('base64').slice(0, 100)];
const semSegredos = texto => SECRETOS.forEach(s => expect(texto).not.toContain(s));
const limparClipboard = page => page.evaluate(() => navigator.clipboard.writeText(''));
const lerClipboard = page => page.evaluate(() => navigator.clipboard.readText());
const eventosNav = page => page.evaluate(() => JSON.parse(localStorage.getItem('sc_nfse_diag') || '[]'));
const eventosServidor = page => page.evaluate(async () => (await (await fetch('/api/nfse/diagnostico', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SCTech': '1' }, body: '{"limite":500}' })).json()).eventos);

test.beforeEach(async ({ context }) => { await context.grantPermissions(['clipboard-read', 'clipboard-write']); });

test('Rejeicao: "Copiar detalhes para o suporte" copia a configuracao, a tentativa, o erro da Receita e os eventos do servidor — sem a senha', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'rejeitada';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('A Receita recusou a nota');
    await expect(page.locator('#ne-resultado .ne-suporte')).toHaveText('Copiar detalhes para o suporte');
    await limparClipboard(page);
    await page.locator('#ne-resultado .ne-suporte').click();
    await expect.poll(() => lerClipboard(page)).toContain('SCTech — Diagnóstico NFS-e');
    const t = await lerClipboard(page);
    semSegredos(t);
    if (process.env.DIAG_AMOSTRA) fs.writeFileSync(process.env.DIAG_AMOSTRA, t);   // so para gerar o exemplo do relatorio
    // cabecalho
    expect(t).toContain('Gerado em: 01/12/2026 10:00:');
    expect(t).toMatch(/Versão do sistema \(\?v=\): 20261257a/);
    expect(t).toContain('Navegador: ');
    expect(t).toContain('Endereço da página: ' + BASE + '/pedidos.html');
    // configuracao fiscal resumida + validacao
    expect(t).toContain('Ambiente: Testes (Produção Restrita)');
    expect(t).toContain('Município / IBGE: Curitiba / 4106902');
    expect(t).toContain('UF: PR');
    expect(t).toContain('Regime (opSimpNac): 3 — ME/EPP (Simples Nacional)');
    expect(t).toContain('regApTribSN: 1');
    expect(t).toContain('regEspTrib: 0');
    expect(t).toContain('cTribNac: 140101');
    expect(t).toContain('cTribMun: (vazio)');
    expect(t).toContain('Alíquota do ISS (%): (vazio)');
    expect(t).toContain('Série: 1');
    expect(t).toContain('Próximo número da DPS: 43');
    expect(t).toContain('Algoritmo da assinatura: sha1');
    expect(t).toContain('Caminho de Testes: /API/SefinNacional');
    expect(t).toContain('Convênio ativo: sim');
    expect(t).toContain('Validação da configuração: OK (pronta para emitir)');
    // certificado: so dados publicos
    expect(t).toContain('Titular: EMPRESA TESTE LTDA');
    expect(t).toContain('CNPJ: 12345678000195');
    expect(t).toContain('Válido até: 2028-01-04');
    expect(t).toContain('sha256 do arquivo: ' + SHA);
    expect(t).toContain('Arquivo guardado neste navegador: sim');
    expect(t).toContain('Aberto na memória do servidor (senha já informada): sim');
    // a tentativa do pedido e o erro
    expect(t).toContain('PEDIDO 26401 — TENTATIVAS DE EMISSÃO');
    expect(t).toContain('Tentativa 1: status rejeitada | ambiente testes | série 1 | nº DPS 42 | envios 1');
    expect(t).toContain('idDps: ' + ID_42);
    expect(t).toContain('erro E0600: Aliquota do ISSQN nao pode ser informada para este regime. (pAliq)');
    // eventos do navegador (decisao com motivo, chamada a API, mensagem da tela)
    expect(t).toContain('EVENTOS DO NAVEGADOR');
    expect(t).toMatch(/ decisao \{.*"acao":"novo".*"motivo":"Nenhuma tentativa em aberto: reserva um número novo\."/);
    expect(t).toMatch(/ api \{"rota":"emitir","status":200,"ms":\d+,"ok":true,"resultado":"rejeitada"/);
    expect(t).toMatch(/ emissao_mensagem \{.*"titulo":"A Receita recusou a nota"/);
    expect(t).toMatch(/ emissao_abrir \{"pedidoId":26401/);
    // eventos do servidor (xml da DPS assinada, URL, status HTTP, erro)
    expect(t).toContain('SERVIDOR DO SCTECH (últimos 100 eventos)');
    expect(t).toMatch(/ dps_assinada \{.*"algoritmo":"sha1".*<Signature/);
    expect(t).toMatch(/ envio_inicio \{.*"url":"https:\/\/localhost:\d+\/API\/SefinNacional\/nfse"/);
    expect(t).toMatch(/ tls \{.*"ok":true/);
    expect(t).toMatch(/ http_resposta \{.*"status":400/);
    expect(t).toMatch(/ emissao_resultado \{.*"httpStatus":400.*"resultado":"rejeitada".*"codigo":"E0600"/);
    expect(t).toContain('Certificados extras em servidor/ca: 0');
    // o aviso na tela
    await expect(page.locator('.sc-toast').first()).toContainText('Detalhes copiados');
});

test('Gerar relatorio (Configuração Fiscal): janela com o texto, Copiar, Baixar .txt e Limpar registros', async ({ page }) => {
    await abrir(page, null, '/empresa.html#fiscal');
    await expect(page.locator('#nf-diag-card')).toContainText('Se der algum erro, gere o relatório e mande o arquivo para o suporte. Ele não contém a senha do certificado.');
    // gera um evento no servidor (teste de conexao) para o relatorio ter o que mostrar
    await page.locator('#nf-testar-conexao').click();
    await senha(page);
    await expect(page.locator('#nf-teste-titulo')).toHaveText('Conexão com a Receita funcionando');
    await page.locator('#nf-diag-gerar').click();
    await expect(page.locator('#nfse-diag-overlay')).toBeVisible();
    await expect(page.locator('#nd-texto')).toHaveValue(/SCTech — Diagnóstico NFS-e/);
    const texto = await page.locator('#nd-texto').inputValue();
    semSegredos(texto);
    expect(texto).toContain('Endereço da página: ' + BASE + '/empresa.html#fiscal');
    expect(texto).not.toContain('TENTATIVAS DE EMISSÃO');   // sem pedido
    expect(texto).toMatch(/ testar_passo \{.*"id":"tls","ok":true/);
    expect(texto).toMatch(/ testar_conexao \{.*"resultado":true/);
    expect(texto).toMatch(/ api \{"rota":"testar-conexao","status":200/);
    // Copiar
    await page.locator('#nd-copiar').click();
    await expect.poll(async () => (await lerClipboard(page)).replace(/\r\n/g, '\n')).toBe(texto);
    // Baixar .txt (relogio fixo: 01/12/2026 10:00)
    const [baixado] = await Promise.all([page.waitForEvent('download'), page.locator('#nd-baixar').click()]);
    expect(baixado.suggestedFilename()).toBe('diagnostico-nfse-2026-12-01-1000.txt');
    const conteudo = fs.readFileSync(await baixado.path(), 'utf8');
    expect(conteudo).toBe(texto);
    // Limpar registros: pede confirmacao; cancelar nao apaga
    expect((await eventosNav(page)).length).toBeGreaterThan(0);
    expect((await eventosServidor(page)).length).toBeGreaterThan(0);
    await page.locator('#nd-limpar').click();
    await page.locator('#sc-modal-cancel').click();
    expect((await eventosNav(page)).length).toBeGreaterThan(0);
    await page.locator('#nd-limpar').click();
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#nd-texto')).toHaveValue(/Registros limpos\./);
    expect(await eventosNav(page)).toEqual([]);
    expect(await eventosServidor(page)).toEqual([]);
    // gerar de novo: so os eventos do proprio ato de gerar (nada do que foi limpo)
    await page.locator('#nd-fechar').click();
    await expect(page.locator('#nfse-diag-overlay')).toHaveCount(0);
    await page.locator('#nf-diag-gerar').click();
    await expect(page.locator('#nd-texto')).toHaveValue(/\(nenhum evento registrado no servidor\)/);
    expect(await page.locator('#nd-texto').inputValue()).not.toContain('testar_passo');
});

test('Testar conexao com falha: botao "Copiar detalhes para o suporte" no resultado', async ({ page }) => {
    await abrir(page, null, '/empresa.html#fiscal');
    await page.locator('#nf-testar-conexao').click();
    await senha(page);
    await expect(page.locator('#nf-teste-titulo')).toHaveText('Conexão com a Receita funcionando');
    await expect(page.locator('#nf-teste-suporte')).toHaveCount(0);   // funcionou: sem o botao
    await ibgeEmpresa(page, '0000000');
    await page.locator('#nf-testar-conexao').click();
    await expect(page.locator('#nf-teste-titulo')).toHaveText('A conexão com a Receita não está pronta');
    await limparClipboard(page);
    await page.locator('#nf-teste-suporte').click();
    await expect.poll(() => lerClipboard(page)).toContain('SCTech — Diagnóstico NFS-e');
    const t = await lerClipboard(page);
    semSegredos(t);
    expect(t).toMatch(/ testar_conexao_tela \{"resultado":false,"passos":\[.*"id":"convenio","ok":false/);
    expect(t).toMatch(/ testar_passo \{.*"id":"convenio","ok":false/);
    expect(t).toMatch(/ http_resposta \{.*"status":404/);
    // erro de verdade (servidor desligado no meio): o botao tambem aparece e o relatorio diz que nao obteve os eventos do servidor
    await page.route('**/api/nfse/**', r => r.abort());
    await page.locator('#nf-testar-conexao').click();
    await expect(page.locator('#nf-teste-erro')).toBeVisible();
    await limparClipboard(page);
    await page.locator('#nf-teste-suporte').click();
    await expect.poll(() => lerClipboard(page)).toContain('NÃO foi possível obter os eventos do servidor');
    semSegredos(await lerClipboard(page));
});

test('Sem resposta (queda): "Copiar detalhes" aparece na emissao pendente e o relatorio mostra a falha de conexao do servidor', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    S.modo = 'queda-nao-gerou';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toContainText('Emissão pendente');
    await expect(page.locator('#ne-resultado .ne-suporte')).toBeVisible();
    await limparClipboard(page);
    await page.locator('#ne-resultado .ne-suporte').click();
    await expect.poll(() => lerClipboard(page)).toContain('SCTech — Diagnóstico NFS-e');
    const t = await lerClipboard(page);
    semSegredos(t);
    expect(t).toContain('Tentativa 1: status desconhecido');
    expect(t).toMatch(/ http_erro \{.*"codigo":"(ECONNRESET|ERRO|EPIPE)"/);
    expect(t).toMatch(/ emissao_resultado \{.*"resultado":"desconhecido"/);
    expect(t).toMatch(/ emissao_desfecho \{.*"status":"desconhecido"/);
});

test('Erros de JavaScript da pagina ficam registrados; o historico oferece "Copiar detalhes" em linha rejeitada', async ({ page }) => {
    await abrir(page);
    await page.evaluate(() => { const s = document.createElement('script'); s.textContent = "throw new Error('quebrou-de-proposito')"; document.body.appendChild(s); Promise.reject(new Error('promessa-de-proposito')); });
    await expect.poll(async () => (await eventosNav(page)).map(e => e.tipo).join()).toMatch(/js_erro.*js_promessa_rejeitada|js_promessa_rejeitada.*js_erro/);
    const ev = await eventosNav(page);
    expect(ev.find(e => e.tipo === 'js_erro').mensagem).toContain('quebrou-de-proposito');
    expect(ev.find(e => e.tipo === 'js_promessa_rejeitada').mensagem).toContain('promessa-de-proposito');
    // rejeicao -> o historico do pedido tambem tem o botao
    await abrirTela(page);
    S.modo = 'rejeitada';
    await emitirBtn(page).click();
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('A Receita recusou a nota');
    await page.locator('#nfse-emissao .modal-close').click();
    await menuPed(page, 26401).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist .nh-linha[data-status="rejeitada"] .nh-suporte')).toHaveText('Copiar detalhes para o suporte');
    await limparClipboard(page);
    await page.locator('#nfse-hist .nh-suporte').click();
    await expect.poll(() => lerClipboard(page)).toContain('PEDIDO 26401');
    semSegredos(await lerClipboard(page));
});

test('Relatorio nunca traz senha nem chave: eventos do navegador e do servidor depois de senha errada, emissao autorizada e consulta', async ({ page }) => {
    await abrir(page);
    await abrirTela(page);
    await emitirBtn(page).click();
    await senha(page, 'senha-errada-ZzZ-91');
    await expect(page.locator('#nfse-senha-aviso')).toHaveText('Senha incorreta — confira e tente de novo.');
    await senha(page);
    await expect(page.locator('#ne-res-titulo')).toHaveText('NFS-e autorizada');
    const t = await page.evaluate(() => NfseDiag.relatorio({ pedidoId: 26401 }));
    semSegredos(t);
    expect(t).not.toContain('senha-errada-ZzZ-91');
    expect(t).not.toMatch(/BEGIN [A-Z ]*KEY/);
    expect(t).toMatch(/ certificado \{"ok":false,"erro":"senha"/);
    expect(t).toMatch(/ certificado \{"ok":true,"titular":"EMPRESA TESTE LTDA"/);
    expect(t).toMatch(/ api \{"rota":"certificado","status":200,"ms":\d+,"ok":false,"erro":"senha"/);
    expect(t).toContain('Tentativa 1: status autorizada');
    expect(t).toMatch(/ http_resposta \{.*"status":201/);
    expect(t).not.toMatch(/GZipB64":"[A-Za-z0-9+/=]{60,}/);
    // tudo o que ficou no localStorage de diagnostico tambem esta limpo
    const guardado = await page.evaluate(() => localStorage.getItem('sc_nfse_diag'));
    semSegredos(guardado);
    expect(JSON.parse(guardado).length).toBeLessThanOrEqual(200);
});
