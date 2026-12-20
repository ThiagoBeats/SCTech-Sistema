// NF-e contingencia SVC (etapa 4): modo ligado/desligado em Configuracao Fiscal > Configurar NF-e. Homologacao apenas.
// NADA e real: /api/nfe/* e /api/nfse/certificado* sao interceptados com page.route.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();   // tabelas fiscais no Node (PF.conferir valida os codigos)

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';
const JUST = 'SEFAZ do estado fora do ar desde as nove';
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = () => [{ id: 26602, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3000, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] }];
const CLIENTES = [{ id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' }];
function cortina() {
    let it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    it = PF.conferir(completarItem(it), 'Contador', new Date(2026, 11, 17), { itens: [it] }, 'simples');
    return { itens: [it] };
}
const NFE = extra => Object.assign({ modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
    trib: { ind_pres: '1', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } }, extra || {});
const FISCAL = uf => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf, inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null }, dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const EMPRESA = (uf, nfe) => ({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95', cep: '80020310', logradouro: 'RUA XV',
    numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf, municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'simples', fiscal: FISCAL(uf),
    certificado: CERT, produtos_fiscais: cortina(), nfe: NFE(nfe) });
const FAIXA_ANTES = { serie: 1, inicio: 1, fim: 3, justificativa: 'Numeracao pulada antes', protocolo: '891260000000010', dh: '2026-12-10T10:00:00-03:00', xml_proc: '<procInutNFe/>', ambiente: 'homologacao' };

// status: normal (sem svc) e SVC (svc:true) respondem diferente; cada um pode ser ok, fora (cStat 108) ou falha de rede
const ST = {
    ok: () => ({ json: { ok: true, cStat: '107', xMotivo: 'Servico em Operacao', tipo: 'normal' } }),
    fora: () => ({ json: { ok: false, cStat: '108', xMotivo: 'Servico Paralisado Momentaneamente' } }),
    interno: () => ({ json: { ok: false, erro: 'interno', mensagem: 'Erro interno do servidor do SCTech.' }, status: 500 }),
    rede: () => ({ json: { ok: false, erro: 'sem_conexao', mensagem: 'Sem conexao.' }, status: 502 }),
};
async function sefazFalsa(page, { normal, svc }) {
    const est = { chamadas: [] };
    await page.route('**/api/nfe/*', async route => {
        const rota = new URL(route.request().url()).pathname.split('/').pop();
        const corpo = JSON.parse(route.request().postData() || '{}');
        est.chamadas.push({ rota, corpo });
        const r = ST[corpo.svc === true ? svc : normal]();
        await route.fulfill({ status: r.status || 200, contentType: 'application/json', body: JSON.stringify(r.json) });
    });
    await page.route('**/api/nfse/certificado**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, carregado: true, sha256: SHA }) }));
    est.status = () => est.chamadas.filter(c => c.rota === 'status');
    return est;
}
async function semearCertificado(page) {
    await page.evaluate(async () => {
        await new Promise((ok, erro) => {
            const r = indexedDB.open('sctech_certificado', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('a1');
            r.onsuccess = () => {
                const t = r.result.transaction('a1', 'readwrite');
                t.objectStore('a1').put({ bytes: new Uint8Array([1, 2, 3, 4]).buffer, nome: 'teste.pfx', tamanho: 4, sha256: 'abc123', guardado_em: new Date().toISOString() }, 'atual');
                t.oncomplete = () => { r.result.close(); ok(); };
                t.onerror = () => erro(t.error);
            };
            r.onerror = () => erro(r.error);
        });
    });
}
async function preparar(page, pagina, empresa, extras) {
    await page.route('https://viacep.com.br/**', r => r.fulfill({ json: { cep: '13000000', logradouro: 'Rua', bairro: 'Centro', localidade: 'Campinas', uf: 'SP', ibge: '3509502' } }));
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_ped: PEDIDOS(), sc_cli: CLIENTES, sc_empresa: empresa }, extras || {}));
    await semearCertificado(page);
    await page.goto(BASE + pagina);
}
async function abrirNfe(page, empresa, extras) {
    await preparar(page, '/empresa.html#fiscal', empresa, extras);
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#fis-nfe')).toBeVisible();
}
async function preencher(page, ini, fim, just) {
    await page.locator('#inut-serie').fill('1');
    await page.locator('#inut-ini').fill(String(ini));
    await page.locator('#inut-fim').fill(String(fim));
    await page.locator('#inut-just').fill(just == null ? JUST : just);
}
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const resultado = page => page.locator('#cont-resultado');
const CONT = { ativa: true, tipo: 'SVC-AN', dh_entrada: '2026-12-17T12:30:00.000Z', justificativa: JUST, usuario: 'Ana', historico: [{ acao: 'entrada', dh: '2026-12-17T12:30:00.000Z', usuario: 'Ana', justificativa: JUST }] };

test('SEFAZ normal funcionando: recusa com o texto exato e nao liga', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { normal: 'ok', svc: 'ok' });
    await abrirNfe(page, EMPRESA('SC'));
    await expect(page.locator('#fis-nfe h4', { hasText: 'Contingência da NF-e' })).toBeVisible();
    await page.locator('#cont-just-in').fill(JUST);
    await page.locator('#cont-entrar').click();
    await expect(resultado(page)).toHaveText('A SEFAZ normal está funcionando; não é preciso contingência.');
    expect(sefaz.status().some(c => c.corpo.svc === true)).toBe(false);
    expect((await lerLS(page, 'sc_empresa')).nfe.contingencia).toBeUndefined();
});

test('justificativa curta: recusa sem consultar a SEFAZ', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { normal: 'fora', svc: 'ok' });
    await abrirNfe(page, EMPRESA('SC'));
    await page.locator('#cont-just-in').fill('curta');
    await page.locator('#cont-entrar').click();
    await expect(resultado(page)).toContainText('15 a 256');
    expect(sefaz.status()).toHaveLength(0);
});

test('normal fora e SVC fora: recusa com o texto exato', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { normal: 'fora', svc: 'fora' });
    await abrirNfe(page, EMPRESA('SC'));
    await page.locator('#cont-just-in').fill(JUST);
    await page.locator('#cont-entrar').click();
    await expect(resultado(page)).toHaveText('A contingência SVC não está ligada para este estado agora.');
    expect(sefaz.status()).toHaveLength(2);
    expect((await lerLS(page, 'sc_empresa')).nfe.contingencia).toBeUndefined();
});

test('falha de rede no SVC: recusa com o texto do SVC', async ({ page }) => {
    await sefazFalsa(page, { normal: 'fora', svc: 'rede' });
    await abrirNfe(page, EMPRESA('SC'));
    await page.locator('#cont-just-in').fill(JUST);
    await page.locator('#cont-entrar').click();
    await expect(resultado(page)).toHaveText('A contingência SVC não está ligada para este estado agora.');
});

test('normal fora (falha de rede) e SVC ok: liga, mostra tipo/desde/justificativa e envia uf, sha256 e svc', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { normal: 'rede', svc: 'ok' });
    await abrirNfe(page, EMPRESA('PR'));
    await page.locator('#cont-just-in').fill(JUST);
    await page.locator('#cont-entrar').click();
    await expect(page.locator('#cont-estado')).toBeVisible();
    await expect(page.locator('#cont-tipo')).toHaveText('SVC-RS');
    await expect(page.locator('#cont-desde')).toHaveText('17/12/2026 10:00');
    await expect(page.locator('#cont-just')).toHaveText(JUST);
    const st = sefaz.status();
    expect(st[0].corpo).toMatchObject({ uf: 'PR', ambiente: 'homologacao', sha256: SHA });
    expect(st[0].corpo.svc).toBeUndefined();
    expect(st[1].corpo).toMatchObject({ uf: 'PR', ambiente: 'homologacao', sha256: SHA, svc: true });
    const c = (await lerLS(page, 'sc_empresa')).nfe.contingencia;
    expect(c).toMatchObject({ ativa: true, tipo: 'SVC-RS', justificativa: JUST });
    expect(c.dh_entrada).toMatch(/^2026-12-17T/);
    expect(c.historico).toHaveLength(1);
    expect(c.historico[0]).toMatchObject({ acao: 'entrada', justificativa: JUST });
});

test('salvar a Configuracao Fiscal (emissao e dados fiscais) com o modo ligado nao o desliga', async ({ page }) => {
    await sefazFalsa(page, { normal: 'fora', svc: 'ok' });
    await abrirNfe(page, EMPRESA('SC', { contingencia: CONT }));
    await expect(page.locator('#cont-tipo')).toHaveText('SVC-AN');
    await page.locator('#nfe-proximo').fill('20');
    await page.locator('#nfe-salvar').click();
    let e = await lerLS(page, 'sc_empresa');
    expect(e.nfe.proximo_numero).toBe(20);
    expect(e.nfe.contingencia).toEqual(CONT);
    await page.locator('#fis-voltar-nfe').click();
    await page.locator('#fis-salvar').click();
    e = await lerLS(page, 'sc_empresa');
    expect(e.nfe.contingencia).toEqual(CONT);
});

test('Sair da contingencia desliga, mantem o historico e volta a pedir justificativa', async ({ page }) => {
    await sefazFalsa(page, { normal: 'fora', svc: 'ok' });
    await abrirNfe(page, EMPRESA('SC', { contingencia: CONT }));
    await page.locator('#cont-sair').click();
    await expect(page.locator('#cont-entrar')).toBeVisible();
    await expect(resultado(page)).toContainText('desligada');
    const c = (await lerLS(page, 'sc_empresa')).nfe.contingencia;
    expect(c.ativa).toBe(false);
    expect(c.historico.map(h => h.acao)).toEqual(['entrada', 'saida']);
});

test('erro local (interno) no status normal: nao entra e nao consulta o SVC', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { normal: 'interno', svc: 'ok' });
    await abrirNfe(page, EMPRESA('SC'));
    await page.locator('#cont-just-in').fill(JUST);
    await page.locator('#cont-entrar').click();
    await expect(resultado(page)).toHaveText('Erro interno do servidor do SCTech.');
    expect(sefaz.status()).toHaveLength(1);
    expect((await lerLS(page, 'sc_empresa')).nfe.contingencia).toBeUndefined();
});

test('servidor do SCTech fora do ar: aborta com a mensagem de offline e nao liga', async ({ page }) => {
    await page.route('**/api/nfe/*', route => route.abort());
    await page.route('**/api/nfse/certificado**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, carregado: true, sha256: SHA }) }));
    await abrirNfe(page, EMPRESA('SC'));
    await page.locator('#cont-just-in').fill(JUST);
    await page.locator('#cont-entrar').click();
    await expect(resultado(page)).toHaveAttribute('data-tipo', 'erro');
    await expect(page.locator('#cont-estado')).toHaveCount(0);
    expect((await lerLS(page, 'sc_empresa')).nfe.contingencia).toBeUndefined();
});

test('sem permissao de emitir nota: recusa sem consultar a SEFAZ', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { normal: 'fora', svc: 'ok' });
    await abrirNfe(page, EMPRESA('SC'));
    await page.locator('#cont-just-in').fill(JUST);
    await page.evaluate(() => { window.temAcesso = () => false; });
    await page.locator('#cont-entrar').click();
    await expect(resultado(page)).toContainText('permissão');
    expect(sefaz.status()).toHaveLength(0);
    expect((await lerLS(page, 'sc_empresa')).nfe.contingencia).toBeUndefined();
});

test('Sair com NF-e SVC sem resposta pergunta antes (nao bloqueia): cancelar mantem o modo; confirmar desliga', async ({ page }) => {
    await sefazFalsa(page, { normal: 'fora', svc: 'ok' });
    const ped = Object.assign(PEDIDOS()[0], { nfe_tentativas: [{ id: '4'.repeat(43) + '7', numero: 3, serie: '1', cnf: '12345678', ambiente: 'homologacao', tpEmis: 7, status: 'desconhecido', criada_em: '2026-12-17T12:00:00.000Z', atualizada_em: '2026-12-17T12:00:00.000Z', envios: 1, historico: [] }] });
    await abrirNfe(page, EMPRESA('SC', { contingencia: CONT }), { sc_ped: [ped] });
    await page.evaluate(() => { window.__msgs = []; window.__resp = false; window.showConfirm = (m) => { window.__msgs.push(m); return Promise.resolve(window.__resp); }; });
    await page.locator('#cont-sair').click();
    await expect.poll(() => page.evaluate(() => window.__msgs.length)).toBe(1);
    expect(await page.evaluate(() => window.__msgs[0])).toBe('Há NF-e emitida em contingência ainda sem resposta. Ela continuará sendo verificada no SVC. Sair mesmo assim?');
    expect((await lerLS(page, 'sc_empresa')).nfe.contingencia.ativa).toBe(true);
    await page.evaluate(() => { window.__resp = true; });
    await page.locator('#cont-sair').click();
    await expect(page.locator('#cont-entrar')).toBeVisible();
    expect((await lerLS(page, 'sc_empresa')).nfe.contingencia.ativa).toBe(false);
});
