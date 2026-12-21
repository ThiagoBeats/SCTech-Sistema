// NF-e eventos (etapa 3): cancelar na SEFAZ e carta de correcao pela tela (pedido e Financeiro), "Ver DANFE" com a tarja NF-e CANCELADA.
// NADA e real: /api/nfe/* e /api/nfse/certificado* sao interceptados com page.route. O nfeProc e montado com os nucleos do sistema.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const RAIZ = process.env.TESTDIR ? path.join(process.env.TESTDIR, '../..') : path.join(__dirname, '../..');
const X = require(path.join(RAIZ, 'js/nfe-xml-core.js'));
const N = require(path.join(RAIZ, 'js/nota-pedido-core.js'));
const P = require(path.join(RAIZ, 'js/produtos-fiscais-core.js'));
const { completarItem } = require(path.join(RAIZ, 'tests/tabelas-fiscais-teste.js'));
require(path.join(RAIZ, 'tests/tabelas-fiscais-teste.js')).registrarTabelasDeTeste();   // tabelas fiscais no Node (PF.conferir valida os codigos)
const EV = require(path.join(RAIZ, 'js/nfe-evento-core.js'));

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';
const PROT = '135260000000001';
const JUST = 'Pedido emitido em duplicidade por engano';
const CORRECAO = 'O bairro do destinatario deve ser Jardim das Flores';

// ---------- nfeProc de teste ----------
const item = (() => {
    const it = P.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', cativ_sn: '01' });
    return P.conferir(completarItem(it), 'teste', new Date('2026-12-17T10:00:00Z'), { itens: [it] }, 'simples');
})();
const EMP = { cnpj: '11222333000181', razao_social: 'Cortinas LTDA', nome_fantasia: 'Cortinas', cep: '01001000', logradouro: 'Rua A', numero: '10', bairro: 'Centro',
    cidade: 'Sao Paulo', uf: 'SP', municipio_ibge: '3550308', inscricao_estadual: '123456789012', regime: 'simples',
    nfe: { natureza_operacao: 'Venda de mercadoria', emite: true, ambiente: 'homologacao', serie: 1, proximo_numero: 13, trib: { ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' } },
    produtos_fiscais: { itens: [item] }, logo_base64: '', certificado: { titular: 'CORTINAS LTDA', cnpj: '11222333000181', valido_ate: '2027-06-30', sha256: SHA } };
const DEST = { nome: 'Maria da Silva', doc: '529.982.247-25', ie: '', cep: '01001-000', rua: 'Rua B', numero: '5', complemento: '', bairro: 'Centro', cidade: 'Sao Paulo', uf: 'SP', ibge: '3550308' };
const amb = (nome, v) => ({ amb: nome, largura: 2, altura: 2.5, tecidos: [{ total_material: v }] });
const PED = { id: 26601, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3000, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] };
const CLIENTES = [{ id: 1, nome: 'Maria da Silva', cpf: '529.982.247-25' }];

const NFE = (() => {
    const montagem = N.montar({ pedido: PED, empresa: EMP, destinatario: DEST });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: PED.id, empresa: EMP, numero: 12, serie: 1, cnf: '40123456', dhEmi: new Date('2026-12-17T13:00:00Z'),
        ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    if (!r.ok) throw new Error(JSON.stringify(r.erros));
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>' + PROT + '</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    return { chave: r.chave, xml: '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + prot + '</nfeProc>' };
})();
const CHAVE = NFE.chave;

const tentativa = extra => Object.assign({ id: CHAVE, numero: 12, serie: '1', cnf: '40123456', ambiente: 'homologacao', status: 'autorizada', criada_em: '2026-12-17T12:59:00.000Z',
    atualizada_em: '2026-12-17T13:00:06.000Z', envios: 1, mensagem: 'Autorizado o uso da NF-e', cstat: '100', xmotivo: 'Autorizado o uso da NF-e', protocolo: PROT,
    dh_recbto: '2026-12-17T10:00:05-03:00', xml_proc: NFE.xml, xml_assinado: '', erros_xsd: [], historico: [], v_nf: 3000 }, extra || {});
const nota = extra => Object.assign({ id: 1, pedido_id: 26601, tipo: 'nfe', origem: 'sctech_nfe', ambiente: 'homologacao', numero: '12', serie: '1', chave: CHAVE, protocolo: PROT,
    status: 'autorizada', data_emissao: '2026-12-17', valor: 3000, cliente_id: 1, emitida_em: '2026-12-17T10:00:05-03:00', xml: NFE.xml, xml_nome: 'NFe' + CHAVE + '-procNFe.xml',
    erros: [], eventos: [], criado_em: '2026-12-17T13:00:07.000Z', criado_por: 1 }, extra || {});
const pedidoCom = t => Object.assign({}, PED, { nfe_tentativas: t });

// ---------- SEFAZ falsa ----------
const procEvento = (tp, seq) => '<procEventoNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><evento><infEvento><tpEvento>' + tp + '</tpEvento></infEvento></evento><retEvento><infEvento><nSeqEvento>' + seq + '</nSeqEvento></infEvento></retEvento></procEventoNFe>';
const registrado = corpo => {
    const tp = /<tpEvento>(\d+)<\/tpEvento>/.exec(corpo.xml)[1], seq = Number(/<nSeqEvento>(\d+)<\/nSeqEvento>/.exec(corpo.xml)[1]);
    return { json: { ok: true, resultado: 'registrado', tpEvento: tp, chave: CHAVE, nSeq: seq, cStat: tp === '110111' ? '135' : '136', xMotivo: 'Evento registrado e vinculado a NF-e',
        protocolo: '13526000000077' + seq, dhRegEvento: '2026-12-17T10:05:00-03:00', xml_proc: procEvento(tp, seq) } };
};
const duplicidade = () => ({ json: { ok: true, resultado: 'duplicidade', tpEvento: '110111', chave: CHAVE, nSeq: 1, cStat: '573', xMotivo: 'Rejeicao: Duplicidade de evento', protocolo: '', dhRegEvento: '', xml_proc: null } });
const rejeitado = () => ({ json: { ok: true, resultado: 'rejeitado', tpEvento: '110110', chave: CHAVE, nSeq: 1, cStat: '215', xMotivo: 'Rejeicao: Falha de schema', protocolo: '', dhRegEvento: '', xml_proc: null } });
const desconhecido = () => ({ json: { ok: true, resultado: 'desconhecido', mensagem: 'A SEFAZ demorou demais para responder.', cStat: '', xMotivo: '', protocolo: '', xml_proc: null } });
const consulta = situacao => corpo => ({ json: { ok: true, situacao, cStat: situacao === 'cancelada' ? '101' : '100', xMotivo: situacao === 'cancelada' ? 'Cancelamento de NF-e homologado' : 'Autorizado o uso da NF-e',
    protocolo: '135260000000999', dhRecbto: '2026-12-17T10:05:00-03:00', chave: corpo.chave, xml_prot: '<protNFe/>', xml_proc: null } });

// respostas: { evento: [fn...], consultar: [fn...] }; fila vazia: evento registrado / consulta autorizada
async function sefazFalsa(page, respostas) {
    const est = { chamadas: [] };
    respostas = respostas || {};
    await page.route('**/api/nfe/*', async route => {
        const rota = new URL(route.request().url()).pathname.split('/').pop();
        const corpo = JSON.parse(route.request().postData() || '{}');
        est.chamadas.push({ rota, corpo });
        const fila = respostas[rota];
        let fn = Array.isArray(fila) ? fila.shift() : fila;
        if (!fn) fn = rota === 'evento' ? registrado : consulta('autorizada');
        const r = await fn(corpo);
        if (r.abortar) { await route.abort(); return; }
        await route.fulfill({ status: r.status || 200, contentType: 'application/json', body: JSON.stringify(r.json) });
    });
    await page.route('**/api/nfse/certificado**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, carregado: true, sha256: SHA }) }));
    est.eventos = () => est.chamadas.filter(c => c.rota === 'evento');
    est.consultas = () => est.chamadas.filter(c => c.rota === 'consultar');
    return est;
}
async function semearCertificado(page) {
    await page.evaluate(async () => {
        await new Promise((ok, erro) => {
            const r = indexedDB.open('sctech_certificado', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('a1');
            r.onsuccess = () => {
                const t = r.result.transaction('a1', 'readwrite');
                const bytes = new Uint8Array([1, 2, 3, 4]);
                t.objectStore('a1').put({ bytes: bytes.buffer, nome: 'teste.pfx', tamanho: 4, sha256: 'abc123', guardado_em: new Date().toISOString() }, 'atual');
                t.oncomplete = () => { r.result.close(); ok(); };
                t.onerror = () => erro(t.error);
            };
            r.onerror = () => erro(r.error);
        });
    });
}

async function abrir(page, pagina, tentativas, notas, extras) {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_ped: [pedidoCom(tentativas)], sc_cli: CLIENTES, sc_empresa: EMP, sc_nf: notas }, extras || {}));
    await semearCertificado(page);
    await page.goto(BASE + pagina);
}
const abrirAutorizada = (page, pagina) => abrir(page, pagina || '/pedidos.html', [tentativa()], [nota()]);
async function janelaNotas(page) {
    await page.locator('button[aria-label="Ações do pedido #26601"]').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
}
const linha = page => page.locator('#nfse-hist .nfe-linha');
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const tentativaLS = async page => (await lerLS(page, 'sc_ped')).find(p => p.id === 26601).nfe_tentativas[0];
async function cancelarComJustificativa(page, texto) {
    await linha(page).locator('.nfe-cancelar').click();
    await expect(page.locator('#nfe-cancelar')).toBeVisible();
    await page.locator('#nfe-canc-just').fill(texto || JUST);
    await page.locator('#nfe-canc-ok').click();
}
async function abrirNotasFinanceiro(page) {
    await page.locator('.fin-tab-btn[data-tab="lancamentos"]').click();
    await page.locator('.fin-lado-btn[data-lado="receber"]').click();
    await page.locator('#lanc-notas').click();
    await expect(page.locator('#nf-lista-janela')).toBeVisible();
}

// ---------- cancelar ----------
test('cancelar: justificativa curta bloqueia (nada e enviado), o aviso de prazo e o contador aparecem', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirAutorizada(page);
    await janelaNotas(page);
    await expect(linha(page).locator('.nfe-cancelar')).toHaveText('Cancelar na SEFAZ');
    await linha(page).locator('.nfe-cancelar').click();
    await expect(page.locator('#nfe-canc-prazo')).toContainText('O cancelamento normal vale até 24 horas depois da autorização.');
    await expect(page.locator('#nfe-canc-cont')).toContainText('0 / 255');
    await page.locator('#nfe-canc-just').fill('curta');
    await expect(page.locator('#nfe-canc-cont')).toContainText('5 / 255');
    await page.locator('#nfe-canc-ok').click();
    await expect(page.locator('#nfe-canc-msg')).toContainText('15 a 255');
    expect(sefaz.eventos()).toHaveLength(0);
    expect((await tentativaLS(page)).status).toBe('autorizada');
});

test('cancelar: registrado vira Cancelada no pedido (tentativa e sc_nf), avisa do financeiro, nao oferece CC-e nem cancelar de novo e o DANFE sai com a tarja', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirAutorizada(page);
    await janelaNotas(page);
    await cancelarComJustificativa(page);
    await expect(page.locator('#nfe-cancelar')).toHaveCount(0);
    await expect(page.locator('#nfe-aviso')).toContainText('Confira o financeiro deste pedido.');
    await expect(linha(page)).toHaveAttribute('data-status', 'cancelada');
    await expect(linha(page).locator('.nfe-selo')).toHaveText('Cancelada');
    await expect(linha(page).locator('.nfe-cancel-info')).toContainText('Justificativa: ' + JUST);
    await expect(linha(page).locator('.nfe-cancelar')).toHaveCount(0);
    await expect(linha(page).locator('.nfe-cce')).toHaveCount(0);
    await expect(page.locator('#nfse-hist').getByRole('button', { name: 'Carta de correção' })).toHaveCount(0);
    // o que foi para o servidor
    expect(sefaz.eventos()).toHaveLength(1);
    const env = sefaz.eventos()[0].corpo;
    expect(env.ambiente).toBe('homologacao');
    expect(env.sha256).toBe(SHA);
    expect(env.xml).toContain('<tpEvento>110111</tpEvento>');
    expect(env.xml).toContain('<nProt>' + PROT + '</nProt>');
    expect(env.xml).toContain('<xJust>' + JUST + '</xJust>');
    // gravado
    const t = await tentativaLS(page);
    expect(t.status).toBe('cancelada');
    expect(t.cancelamento.protocolo).toBe('135260000000771');
    const n = (await lerLS(page, 'sc_nf'))[0];
    expect(n.status).toBe('cancelada');
    expect(n.xml_cancelamento).toBe(t.cancelamento.xml_proc);
    expect(n.xml).toBe(NFE.xml);   // o nfeProc autorizado continua guardado
    expect(n.eventos.map(e => e.tipo)).toContain('cancelada');
    // DANFE com a tarja
    await linha(page).locator('.nfe-danfe').click();
    await expect(page.locator('#doc-modal-paper .danfe-tarja-cancelada')).toHaveText('NF-e CANCELADA');
    await expect(page.locator('#doc-modal-paper')).toContainText('SEM VALOR FISCAL');
    await page.locator('#doc-modal-topbar-actions .doc-modal-btn-close').click();
    // cancelar duas vezes nao chega ao servidor
    await expect(linha(page).locator('.nfe-cancelar')).toHaveCount(0);
    expect(sefaz.eventos()).toHaveLength(1);
});

test('cancelar de novo, com a tela velha aberta, e recusado sem enviar', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirAutorizada(page);
    await janelaNotas(page);
    await linha(page).locator('.nfe-cancelar').click();
    await page.locator('#nfe-canc-just').fill(JUST);
    // outra aba cancelou enquanto esta janela estava aberta
    await page.evaluate(() => {
        const ped = JSON.parse(localStorage.getItem('sc_ped'));
        ped[0].nfe_tentativas[0].status = 'cancelada';
        localStorage.setItem('sc_ped', JSON.stringify(ped));
    });
    await page.locator('#nfe-canc-ok').click();
    await expect(page.locator('#nfe-canc-msg')).toContainText('já está cancelada');
    expect(sefaz.eventos()).toHaveLength(0);
});

test('financeiro: nota cancelada aparece como Cancelada, Ver DANFE com tarja; NF-e do SCTech nao tem o "Cancelar nota" manual e cancela na SEFAZ', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrir(page, '/financeiro.html', [tentativa()], [nota()]);
    await abrirNotasFinanceiro(page);
    await expect(page.locator('#nfl-tbody tr.nf-lista-linha', { hasText: 'NF-e' }).locator('.fin-badge')).toHaveText('Autorizada');
    await page.locator('#nfl-tbody tr.nf-lista-linha', { hasText: 'NF-e' }).locator('td').first().click();
    await expect(page.locator('#nf-janela')).toBeVisible();
    await expect(page.locator('#nf-janela .nf-cancelar')).toHaveCount(0);
    await expect(page.locator('#nf-janela').getByRole('button', { name: 'Cancelar nota' })).toHaveCount(0);
    await expect(page.locator('#nf-janela .nf-carta')).toHaveText('Carta de correção');
    await page.locator('#nf-janela .nf-cancelar-sefaz').click();
    await expect(page.locator('#nfe-cancelar')).toBeVisible();
    await page.locator('#nfe-canc-just').fill(JUST);
    await page.locator('#nfe-canc-ok').click();
    await expect(page.locator('#nfe-cancelar')).toHaveCount(0);
    await expect(page.locator('.sc-toast', { hasText: 'Confira o financeiro deste pedido.' })).toBeVisible();
    expect(sefaz.eventos()).toHaveLength(1);
    await expect(page.locator('#nf-janela .nf-linha .nf-selo')).toHaveText('Cancelada');
    await expect(page.locator('#nf-janela .nf-cancelar-sefaz')).toHaveCount(0);
    await expect(page.locator('#nf-janela .nf-carta')).toHaveCount(0);
    await expect(page.locator('#nf-janela .nf-desfazer')).toHaveCount(0);
    // a lista do Financeiro mostra Cancelada
    await expect(page.locator('#nfl-tbody tr.nf-lista-linha', { hasText: 'NF-e' }).locator('.fin-badge')).toHaveText('Cancelada');
    // Ver DANFE da lista passa a tarja
    await page.locator('#nf-janela .modal-close').click();
    await page.locator('#nfl-tbody .nf-ver-danfe').click();
    await expect(page.locator('#doc-modal-paper .danfe-tarja-cancelada')).toHaveText('NF-e CANCELADA');
    await page.locator('#doc-modal-topbar-actions .doc-modal-btn-close').click();
    // o historico da nota guarda o evento
    await page.locator('#nfl-tbody tr.nf-lista-linha', { hasText: 'NF-e' }).locator('td').first().click();
    await page.locator('#nf-janela').getByRole('button', { name: 'Histórico' }).click();
    await expect(page.locator('#nf-historico')).toContainText('cancelada na SEFAZ');
});

test('573 (duplicidade): nada fica cancelado; "Verificar na SEFAZ" consulta a chave e, cancelada na SEFAZ, vira Cancelada', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { evento: [duplicidade], consultar: [consulta('cancelada')] });
    await abrirAutorizada(page);
    await janelaNotas(page);
    await cancelarComJustificativa(page);
    await expect(page.locator('#nfe-aviso')).toContainText('Verificar na SEFAZ');
    await expect(linha(page)).toHaveAttribute('data-status', 'autorizada');
    expect((await tentativaLS(page)).status).toBe('autorizada');   // nada marcado cancelado sem confirmacao
    expect((await lerLS(page, 'sc_nf'))[0].status).toBe('autorizada');
    await expect(linha(page).locator('.nfe-verificar-canc')).toHaveText('Verificar na SEFAZ');
    await expect(linha(page).locator('.nfe-cancelar')).toHaveCount(0);   // sem reenviar em cima da pendencia
    await expect(linha(page).locator('.nfe-cce')).toHaveCount(0);
    await linha(page).locator('.nfe-verificar-canc').click();
    await expect(linha(page)).toHaveAttribute('data-status', 'cancelada');
    await expect(linha(page).locator('.nfe-selo')).toHaveText('Cancelada');
    await expect(page.locator('#nfe-aviso')).toContainText('Confira o financeiro deste pedido.');
    expect(sefaz.consultas()).toHaveLength(1);
    expect(sefaz.consultas()[0].corpo.chave).toBe(CHAVE);
    expect(sefaz.eventos()).toHaveLength(1);   // verificar so consulta
    const t = await tentativaLS(page);
    expect(t.status).toBe('cancelada');
    expect(t.cancel_pendente).toBeUndefined();
    expect(t.xml_proc).toBe(NFE.xml);          // o nfeProc autorizado nao e trocado pela consulta
    expect((await lerLS(page, 'sc_nf'))[0].status).toBe('cancelada');
    await linha(page).locator('.nfe-danfe').click();
    await expect(page.locator('#doc-modal-paper .danfe-tarja-cancelada')).toHaveText('NF-e CANCELADA');
});

test('queda de rede no cancelamento: fica pendente; se a SEFAZ ainda mostra autorizada, libera cancelar de novo', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { evento: [desconhecido, registrado], consultar: [consulta('autorizada')] });
    await abrirAutorizada(page);
    await janelaNotas(page);
    await cancelarComJustificativa(page);
    await expect(page.locator('#nfe-aviso')).toContainText('Verificar na SEFAZ');
    await expect(linha(page)).toHaveAttribute('data-status', 'autorizada');
    await linha(page).locator('.nfe-verificar-canc').click();
    await expect(page.locator('#nfe-aviso')).toContainText('A SEFAZ ainda mostra a nota autorizada. Você pode tentar cancelar de novo.');
    await expect(linha(page)).toHaveAttribute('data-status', 'autorizada');
    await expect(linha(page).locator('.nfe-cancelar')).toBeVisible();
    await cancelarComJustificativa(page);
    await expect(linha(page)).toHaveAttribute('data-status', 'cancelada');
    expect(sefaz.eventos()).toHaveLength(2);
});

test('573 e a SEFAZ ainda mostra autorizada: Verificar libera o Cancelar na SEFAZ de novo (reenvia nSeq 1)', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { evento: [duplicidade, registrado], consultar: [consulta('autorizada')] });
    await abrirAutorizada(page);
    await janelaNotas(page);
    await cancelarComJustificativa(page);
    await linha(page).locator('.nfe-verificar-canc').click();
    await expect(page.locator('#nfe-aviso')).toContainText('A SEFAZ ainda mostra a nota autorizada. Você pode tentar cancelar de novo.');
    await expect(linha(page).locator('.nfe-verificar-canc')).toHaveCount(0);
    await expect(linha(page).locator('.nfe-cancelar')).toBeVisible();
    expect((await tentativaLS(page)).cancel_pendente).toBeUndefined();
    await cancelarComJustificativa(page);
    await expect(linha(page)).toHaveAttribute('data-status', 'cancelada');
    expect(sefaz.eventos()).toHaveLength(2);
});

// ---------- carta de correcao ----------
test('carta de correcao: texto curto bloqueia; rejeitada nao consome numero; registrada aparece com "Ver carta" (texto, Imprimir, Enviar) e XML; a seguinte e a nº 2', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { evento: [rejeitado, registrado, registrado] });
    await abrirAutorizada(page);
    await janelaNotas(page);
    await expect(linha(page).locator('.nfe-cce-ver')).toHaveCount(0);
    await linha(page).locator('.nfe-cce').click();
    await expect(page.locator('#nfe-carta')).toBeVisible();
    await expect(page.locator('#nfe-cce-seq')).toContainText('Carta nº 1');
    await expect(page.locator('#nfe-cce-cond')).toContainText(EV.COND_USO);
    await expect(page.locator('#nfe-cce-cont')).toContainText('0 / 1000');
    await page.locator('#nfe-cce-texto').fill('curta');
    await expect(page.locator('#nfe-cce-cont')).toContainText('5 / 1000');
    await page.locator('#nfe-cce-ok').click();
    await expect(page.locator('#nfe-cce-msg')).toContainText('15 a 1000');
    expect(sefaz.eventos()).toHaveLength(0);
    // rejeitada: nada gravado e o numero continua o 1
    await page.locator('#nfe-cce-texto').fill(CORRECAO);
    await page.locator('#nfe-cce-ok').click();
    await expect(page.locator('#nfe-cce-msg')).toContainText('215');
    expect((await tentativaLS(page)).cces).toBeUndefined();
    await expect(page.locator('#nfe-cce-seq')).toContainText('Carta nº 1');
    // registrada
    await page.locator('#nfe-cce-ok').click();
    await expect(page.locator('#nfe-carta')).toHaveCount(0);
    expect(sefaz.eventos()).toHaveLength(2);
    expect(sefaz.eventos()[1].corpo.xml).toContain('<tpEvento>110110</tpEvento>');
    expect(sefaz.eventos()[1].corpo.xml).toContain('<nSeqEvento>1</nSeqEvento>');
    expect(sefaz.eventos()[1].corpo.xml).toContain('<xCorrecao>' + CORRECAO + '</xCorrecao>');
    await expect(page.locator('#nfe-aviso')).toContainText('Carta de correção nº 1 registrada');
    await expect(linha(page)).toHaveAttribute('data-status', 'autorizada');
    await expect(linha(page).locator('.nfe-carta-item[data-seq="1"]')).toContainText('Carta de correção nº 1');
    await expect(linha(page).locator('.nfe-cce-ver')).toHaveText('Ver carta');
    const t = await tentativaLS(page);
    expect(t.cces).toHaveLength(1);
    expect(t.cces[0]).toMatchObject({ seq: 1, texto: CORRECAO, protocolo: '135260000000771' });
    expect((await lerLS(page, 'sc_nf'))[0].eventos.map(e => e.tipo)).toContain('carta');
    // Ver carta: documento com o texto, as condicoes de uso, Imprimir e Enviar, acima da janela das notas
    await linha(page).locator('.nfe-cce-ver').click();
    const papel = page.locator('#doc-modal-paper');
    await expect(page.locator('#doc-modal-overlay.active')).toBeVisible();
    await expect(papel).toContainText('Carta de Correção Eletrônica');
    await expect(papel).toContainText(CORRECAO);
    await expect(papel).toContainText(EV.COND_USO.slice(0, 60));
    await expect(papel).toContainText(CHAVE);
    await expect(page.locator('#doc-modal-topbar-actions')).toContainText('Imprimir / PDF');
    await expect(page.locator('#btn-enviar-doc')).toHaveText('📤 Enviar');
    await page.locator('#doc-modal-topbar-actions .doc-modal-btn-close').click();
    await expect(page.locator('#doc-modal-overlay.active')).toHaveCount(0);
    await expect(page.locator('#nfse-hist')).toBeVisible();
    // XML da carta
    const [down] = await Promise.all([page.waitForEvent('download'), linha(page).locator('.nfe-cce-xml').click()]);
    expect(down.suggestedFilename()).toBe('NFe' + CHAVE + '-cce-01-procEventoNFe.xml');
    // a proxima e a nº 2 e a nota continua autorizada, com as duas na lista
    await page.locator('#nfse-hist .nfe-linha > .nf-acoes .nfe-cce').click();
    await expect(page.locator('#nfe-cce-seq')).toContainText('Carta nº 2');
    await page.locator('#nfe-cce-texto').fill('Trocar tambem o complemento para apartamento 12');
    await page.locator('#nfe-cce-ok').click();
    await expect(linha(page).locator('.nfe-carta-item')).toHaveCount(2);
    expect(sefaz.eventos()[2].corpo.xml).toContain('<nSeqEvento>2</nSeqEvento>');
});

test('CC-e 573: a carta ja existe na SEFAZ, fica registrada sem XML, Ver carta funciona e a proxima e a nº 2', async ({ page }) => {
    const dupCce = () => ({ json: { ok: true, resultado: 'duplicidade', tpEvento: '110110', chave: CHAVE, nSeq: 1, cStat: '573', xMotivo: 'Rejeicao: Duplicidade de evento', protocolo: '', dhRegEvento: '', xml_proc: null } });
    const sefaz = await sefazFalsa(page, { evento: [dupCce, registrado] });
    await abrirAutorizada(page);
    await janelaNotas(page);
    await linha(page).locator('.nfe-cce').click();
    await page.locator('#nfe-cce-texto').fill(CORRECAO);
    await page.locator('#nfe-cce-ok').click();
    await expect(page.locator('#nfe-carta')).toHaveCount(0);
    await expect(linha(page).locator('.nfe-carta-item[data-seq="1"]')).toContainText('sem o XML aqui');
    const t = await tentativaLS(page);
    expect(t.cces[0]).toMatchObject({ seq: 1, texto: CORRECAO, protocolo: '', xml_proc: '', confirmada_por_duplicidade: true });
    expect((await lerLS(page, 'sc_nf'))[0].eventos.find(e => e.tipo === 'carta').detalhe).toContain('sem o XML aqui');
    await linha(page).locator('.nfe-cce-ver').click();
    await expect(page.locator('#doc-modal-paper')).toContainText(CORRECAO);
    await page.locator('#doc-modal-topbar-actions .doc-modal-btn-close').click();
    await page.locator('#nfse-hist .nfe-linha > .nf-acoes .nfe-cce').click();
    await expect(page.locator('#nfe-cce-seq')).toContainText('Carta nº 2');
    await page.locator('#nfe-cce-texto').fill('Segunda correcao do cadastro do cliente');
    await page.locator('#nfe-cce-ok').click();
    await expect(linha(page).locator('.nfe-carta-item')).toHaveCount(2);
    expect(sefaz.eventos()[1].corpo.xml).toContain('<nSeqEvento>2</nSeqEvento>');
});

test('CC-e sem resposta: fica pendente e a proxima tentativa reusa o mesmo numero e o mesmo texto (travado)', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { evento: [desconhecido, registrado] });
    await abrirAutorizada(page);
    await janelaNotas(page);
    await linha(page).locator('.nfe-cce').click();
    await page.locator('#nfe-cce-texto').fill(CORRECAO);
    await page.locator('#nfe-cce-ok').click();
    await expect(page.locator('#nfe-carta')).toHaveCount(0);
    await expect(linha(page).locator('.nfe-cce-pendente')).toContainText('nº 1');
    expect((await tentativaLS(page)).cces).toBeUndefined();
    await linha(page).locator('.nfe-cce').click();
    await expect(page.locator('#nfe-cce-seq')).toContainText('Carta nº 1');
    await expect(page.locator('#nfe-cce-retentativa')).toContainText('Nova tentativa');
    await expect(page.locator('#nfe-cce-texto')).toHaveValue(CORRECAO);
    await expect(page.locator('#nfe-cce-texto')).toHaveJSProperty('readOnly', true);
    await page.locator('#nfe-cce-ok').click();
    await expect(linha(page).locator('.nfe-carta-item')).toHaveCount(1);
    const [a, b] = sefaz.eventos().map(c => c.corpo.xml);
    expect(b).toContain('<nSeqEvento>1</nSeqEvento>');
    expect(/<xCorrecao>[^<]+/.exec(b)[0]).toBe(/<xCorrecao>[^<]+/.exec(a)[0]);
    const t = await tentativaLS(page);
    expect(t.cce_pendente).toBeUndefined();
    expect(t.cces).toHaveLength(1);
});

test('CC-e pendente reenviada e rejeitada: a pendencia sai, o texto volta a ser editavel e a proxima usa o mesmo numero livre', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { evento: [desconhecido, rejeitado, registrado] });
    await abrirAutorizada(page);
    await janelaNotas(page);
    await linha(page).locator('.nfe-cce').click();
    await page.locator('#nfe-cce-texto').fill(CORRECAO);
    await page.locator('#nfe-cce-ok').click();
    await expect(linha(page).locator('.nfe-cce-pendente')).toBeVisible();
    await linha(page).locator('.nfe-cce').click();
    await expect(page.locator('#nfe-cce-texto')).toHaveJSProperty('readOnly', true);
    await page.locator('#nfe-cce-ok').click();
    await expect(page.locator('#nfe-aviso')).toContainText('215');
    await expect(linha(page).locator('.nfe-cce-pendente')).toHaveCount(0);
    expect((await tentativaLS(page)).cce_pendente).toBeUndefined();
    await linha(page).locator('.nfe-cce').click();
    await expect(page.locator('#nfe-cce-seq')).toContainText('Carta nº 1');
    await expect(page.locator('#nfe-cce-retentativa')).toHaveCount(0);
    await expect(page.locator('#nfe-cce-texto')).toHaveJSProperty('readOnly', false);
    await page.locator('#nfe-cce-texto').fill('Texto novo e corrigido da carta de correcao');
    await page.locator('#nfe-cce-ok').click();
    await expect(linha(page).locator('.nfe-carta-item')).toHaveCount(1);
    expect(sefaz.eventos()[2].corpo.xml).toContain('<nSeqEvento>1</nSeqEvento>');
    expect(sefaz.eventos()[2].corpo.xml).toContain('Texto novo e corrigido');
});

test('carta de correcao: 20 cartas ja registradas recusa a 21a sem enviar', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    const cces = Array.from({ length: 20 }, (_, i) => ({ seq: i + 1, texto: 'Correcao numero ' + (i + 1) + ' do cadastro', protocolo: '1352600000008' + String(i).padStart(2, '0'), dh: '2026-12-17T10:05:00-03:00', xml_proc: '<x/>' }));
    await abrir(page, '/pedidos.html', [tentativa({ cces })], [nota()]);
    await janelaNotas(page);
    await linha(page).locator('.nfe-cce').click();
    await expect(page.locator('#sc-modal-msg')).toContainText('20 cartas');
    await expect(page.locator('#nfe-carta')).toHaveCount(0);
    expect(sefaz.eventos()).toHaveLength(0);
});

test('nota cancelada: sem Carta de correcao nem Cancelar na SEFAZ, mas com Ver carta das cartas ja registradas', async ({ page }) => {
    await sefazFalsa(page);
    const cces = [{ seq: 1, texto: CORRECAO, protocolo: '135260000000801', dh: '2026-12-17T10:05:00-03:00', xml_proc: '<x/>' }];
    const cancelamento = { status: 'cancelada', protocolo: '135260000000771', dh: '2026-12-17T10:08:00-03:00', justificativa: JUST, xml_proc: '<canc/>' };
    await abrir(page, '/pedidos.html', [tentativa({ status: 'cancelada', cces, cancelamento })], [nota({ status: 'cancelada', xml_cancelamento: '<canc/>' })]);
    await janelaNotas(page);
    await expect(linha(page)).toHaveCount(1);
    await expect(linha(page)).toHaveAttribute('data-status', 'cancelada');
    await expect(linha(page).locator('.nfe-selo')).toHaveText('Cancelada');
    await expect(linha(page).locator('.nfe-cancelar')).toHaveCount(0);
    await expect(linha(page).locator('div.nf-acoes .nfe-cce')).toHaveCount(0);
    await expect(linha(page).locator('.nfe-cce-ver')).toHaveCount(1);
    await expect(linha(page).locator('.nfe-danfe')).toHaveText('Ver DANFE');
});

// ---------- permissao ----------
test('sem permissao de emitir: nao aparecem Cancelar na SEFAZ, Carta de correcao nem Verificar na SEFAZ (pedido e Financeiro)', async ({ page }) => {
    await sefazFalsa(page);
    await abrir(page, '/pedidos.html', [tentativa({ cancel_pendente: { justificativa: JUST, protocolo: PROT, resultado: 'duplicidade', mensagem: 'x', em: '2026-12-17T13:05:00.000Z' } })], [nota()]);
    await page.evaluate(() => {
        localStorage.setItem('sc_usr', JSON.stringify([{ id: 2, nome: 'Costura', email: 'c@sctech.local', papel_id: 4, ativo: true, permissoes_extras: {}, senha_hash: '' }]));
        sessionStorage.setItem('sc_user', JSON.stringify({ id: 2, email: 'c@sctech.local' }));
    });
    await page.goto(BASE + '/pedidos.html');
    await janelaNotas(page);
    await expect(linha(page)).toHaveCount(1);
    await expect(linha(page).locator('.nfe-danfe')).toHaveCount(1);
    await expect(linha(page).locator('.nfe-cancelar, .nfe-cce, .nfe-verificar-canc')).toHaveCount(0);
    await page.locator('#nfse-hist .modal-close').click();
    await page.evaluate(() => window.abrirNotasDoPedido(26601));
    await expect(page.locator('#nf-janela .nf-linha')).toHaveCount(1);
    await expect(page.locator('#nf-janela .nf-cancelar-sefaz, #nf-janela .nf-carta, #nf-janela .nf-verificar-canc, #nf-janela .nf-cancelar')).toHaveCount(0);
});

test('justificativa com acento, & e < sai escapada no XML do evento', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirAutorizada(page);
    await janelaNotas(page);
    await cancelarComJustificativa(page, 'Cancelamento: João & Maria <teste> de pedido');
    await expect(linha(page)).toHaveAttribute('data-status', 'cancelada');
    const xml = sefaz.eventos()[0].corpo.xml;
    expect(xml).toContain('&amp;');
    expect(xml).toContain('&lt;teste&gt;');
    expect(xml).not.toContain('<teste>');
});

test('218 (NF-e ja cancelada fora do SCTech): vira pendencia; "Verificar na SEFAZ" confirma e marca Cancelada', async ({ page }) => {
    const ja = () => ({ json: { ok: true, resultado: 'duplicidade', tpEvento: '110111', chave: CHAVE, nSeq: 1, cStat: '218', xMotivo: 'Rejeicao: NF-e ja esta cancelada na base de dados da SEFAZ', protocolo: '', dhRegEvento: '', xml_proc: null } });
    const sefaz = await sefazFalsa(page, { evento: [ja], consultar: [consulta('cancelada')] });
    await abrirAutorizada(page);
    await janelaNotas(page);
    await cancelarComJustificativa(page);
    await expect(linha(page)).toHaveAttribute('data-status', 'autorizada');
    await expect(linha(page).locator('.nfe-verificar-canc')).toHaveText('Verificar na SEFAZ');
    await linha(page).locator('.nfe-verificar-canc').click();
    await expect(linha(page)).toHaveAttribute('data-status', 'cancelada');
    expect(sefaz.eventos()).toHaveLength(1);
    expect((await tentativaLS(page)).status).toBe('cancelada');
});
