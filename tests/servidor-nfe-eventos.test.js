'use strict';
// Rotas /api/nfe/evento e /api/nfe/inutilizar contra a "SEFAZ falsa" (HTTPS local, certificado FALSO). Nada chega a SEFAZ real.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const Servidor = require('../servidor/servidor.js');
const NfeWs = require('../servidor/nfe-ws.js');
const NfeEventoCore = require('../js/nfe-evento-core.js');
const { iniciarSefazFalsa } = require('./sefaz-falsa.js');

process.env.SCTECH_LOG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-logs-nfe-ev-'));
process.env.SCTECH_DIAG_CONSOLE = '0';
const pfxArq = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'certificado', n));
const SENHA = 'teste123';
const CNPJ = '12345678000195';
const chaveDe = (uf, n) => NfeWs.codigoUf(uf) + '2612' + CNPJ + '55' + '001' + String(n).padStart(9, '0') + '1' + '12345678' + '0';
const AGORA = new Date('2026-12-17T14:00:00Z');

const cancelar = (uf, n, o) => NfeEventoCore.montarCancelamento(Object.assign({ chave: chaveDe(uf, n), cnpj: CNPJ, nProt: '142260000000001', justificativa: 'Cancelamento por erro de digitacao', dhEvento: AGORA }, o || {})).xml;
const cce = (uf, n, o) => NfeEventoCore.montarCce(Object.assign({ chave: chaveDe(uf, n), cnpj: CNPJ, correcao: 'Corrigir o endereco de entrega do destinatario', nSeq: 1, dhEvento: AGORA }, o || {})).xml;
const inut = (uf, o) => NfeEventoCore.montarInutilizacao(Object.assign({ uf, cnpj: CNPJ, ano: '26', serie: 1, inicio: 5, fim: 7, justificativa: 'Numeracao pulada por erro no sistema' }, o || {})).xml;

async function subir(opcoes) {
    opcoes = opcoes || {};
    const F = await iniciarSefazFalsa();
    const vistas = [];
    const mapearUrl = u => { vistas.push(u); return opcoes.alvo ? opcoes.alvo(u) : F.url + new URL(u).pathname; };
    const srv = Servidor.criarServidor({ sefin: { urlTestes: F.url, cas: [], casTestes: [F.caPem], timeoutMs: opcoes.timeoutMs || 15000 }, sefaz: { mapearUrl } });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const porta = srv.address().port;
    return {
        F, srv, porta, vistas,
        api: (rota, corpo) => postar(porta, 'nfe/' + rota, corpo),
        async certificado(arq) {
            const r = await postar(porta, 'nfse/certificado', { pfxB64: pfxArq(arq || 'teste-aes.pfx').toString('base64'), senha: SENHA });
            assert.strictEqual(r.json.ok, true, JSON.stringify(r.json));
            return r.json;
        },
        async fechar() { srv.closeAllConnections && srv.closeAllConnections(); await new Promise(r => srv.close(r)); await F.fechar(); },
    };
}
function postar(porta, rota, corpo) {
    const dados = JSON.stringify(corpo);
    const headers = { 'Content-Type': 'application/json', 'X-SCTech': '1', Origin: 'http://localhost:' + porta, Host: 'localhost:' + porta, 'Content-Length': Buffer.byteLength(dados) };
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: porta, path: '/api/' + rota, method: 'POST', headers }, res => {
            const p = []; res.on('data', d => p.push(d));
            res.on('end', () => { const t = Buffer.concat(p).toString('utf8'); let json = null; try { json = JSON.parse(t); } catch (e) { /* nao e json */ } resolve({ status: res.statusCode, texto: t, json }); });
        });
        req.on('error', reject); req.write(dados); req.end();
    });
}
const evento = (A, uf, xml, extra) => A.api('evento', Object.assign({ uf, ambiente: 'testes', xml }, extra || {}));
const inutilizar = (A, uf, xml, extra) => A.api('inutilizar', Object.assign({ uf, ambiente: 'testes', xml }, extra || {}));

test('evento: cancelamento 135 -> registrado, assinado, action SOAP certa e xml_proc procEventoNFe', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const r = await evento(A, 'SC', cancelar('SC', 1));
        assert.strictEqual(r.status, 200, r.texto);
        const j = r.json;
        assert.strictEqual(j.ok, true);
        assert.strictEqual(j.resultado, 'registrado');
        assert.strictEqual(j.tpEvento, '110111');
        assert.strictEqual(j.chave, chaveDe('SC', 1));
        assert.strictEqual(j.nSeq, 1);
        assert.strictEqual(j.cStat, '135');
        assert.ok(/^\d{15}$/.test(j.protocolo), j.protocolo);
        assert.strictEqual(j.dhRegEvento, '2026-12-17T10:30:00-03:00');
        assert.ok(j.xml_proc.includes('<procEventoNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00">'));
        assert.ok(j.xml_proc.includes('<retEvento') && j.xml_proc.includes('<Signature'));
        // chamada real ao servico certo, com assinatura valida e certificado do cofre
        assert.strictEqual(A.F.eventos, 1);
        const reg = A.F.registros.find(x => x.servico === 'NFeRecepcaoEvento4');
        assert.ok(reg && reg.action.endsWith('/NFeRecepcaoEvento4/nfeRecepcaoEvento'), JSON.stringify(reg));
        assert.strictEqual(A.F.ultimoEvento.verificacao.ok, true, JSON.stringify(A.F.ultimoEvento.verificacao));
        assert.strictEqual(A.F.ultimoEvento.certConfere, true);
        assert.ok(/^\d{1,15}$/.test(A.F.ultimoEvento.idLote));
        assert.ok(A.vistas[0].includes('recepcaoevento'), A.vistas[0]);
    } finally { await A.fechar(); }
});
test('evento: 155 (fora do prazo) e CC-e 135/136 -> registrado', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.cStatEvento = '155';
        assert.strictEqual((await evento(A, 'SC', cancelar('SC', 1))).json.resultado, 'registrado');
        A.F.cStatEvento = '135';
        let r = await evento(A, 'SC', cce('SC', 2));
        assert.strictEqual(r.json.resultado, 'registrado', r.texto);
        assert.strictEqual(r.json.tpEvento, '110110');
        assert.ok(r.json.xml_proc.includes('<procEventoNFe'));
        A.F.cStatEvento = '136';
        r = await evento(A, 'SC', cce('SC', 2, { nSeq: 2 }));
        assert.strictEqual(r.json.resultado, 'registrado');
        assert.strictEqual(r.json.nSeq, 2);
        assert.strictEqual(A.F.ultimoEvento.tpEvento, '110110');
        assert.strictEqual(A.F.ultimoEvento.verificacao.ok, true);
    } finally { await A.fechar(); }
});
test('evento: 573 -> duplicidade; outro cStat -> rejeitado (sem xml_proc)', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.cStatEvento = '573';
        let r = await evento(A, 'SC', cancelar('SC', 1));
        assert.strictEqual(r.json.resultado, 'duplicidade');
        assert.strictEqual(r.json.cStat, '573');
        assert.strictEqual(r.json.xml_proc, null);
        A.F.cStatEvento = '220';
        r = await evento(A, 'SC', cancelar('SC', 1));
        assert.strictEqual(r.json.resultado, 'rejeitado');
        assert.strictEqual(r.json.cStat, '220');
        assert.ok(r.json.xMotivo);
        assert.strictEqual(r.json.xml_proc, null);
        A.F.cStatEvento = '135'; A.F.filaEvento.push('sem-ret');
        r = await evento(A, 'SC', cancelar('SC', 1));
        assert.strictEqual(r.json.resultado, 'desconhecido');
    } finally { await A.fechar(); }
});
test('evento: retorno de outra chave -> desconhecido; queda depois do envio -> desconhecido', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.chaveRetorno = chaveDe('SC', 99);
        let r = await evento(A, 'SC', cancelar('SC', 1));
        assert.strictEqual(r.json.resultado, 'desconhecido', r.texto);
        assert.strictEqual(r.json.xml_proc, null);
        A.F.chaveRetorno = null; A.F.filaEvento.push('queda');
        r = await evento(A, 'SC', cancelar('SC', 1));
        assert.strictEqual(r.json.resultado, 'desconhecido');
    } finally { await A.fechar(); }
});
test('evento: conexao recusada antes de enviar -> nao_enviado', async () => {
    const livre = await new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
    const A = await subir({ alvo: u => 'https://localhost:' + livre + new URL(u).pathname });
    try {
        await A.certificado();
        const r = await evento(A, 'SC', cancelar('SC', 1));
        assert.strictEqual(r.status, 200, r.texto);
        assert.strictEqual(r.json.resultado, 'nao_enviado');
        assert.ok(r.json.mensagem && !/Receita/.test(r.json.mensagem));
        assert.strictEqual(A.F.eventos, 0);
    } finally { await A.fechar(); }
});
test('evento: producao -> 400 producao_bloqueada; XML fora do XSD -> 400 xml_invalido sem chamada', async () => {
    const A = await subir();
    try {
        await A.certificado();
        let r = await evento(A, 'SC', cancelar('SC', 1), { ambiente: 'producao' });
        assert.strictEqual(r.status, 400);
        assert.strictEqual(r.json.erro, 'producao_bloqueada');
        // justificativa curta demais (XSD exige 15+ caracteres)
        const curto = cancelar('SC', 1).replace('Cancelamento por erro de digitacao', 'curta');
        r = await evento(A, 'SC', curto);
        assert.strictEqual(r.status, 400, r.texto);
        assert.strictEqual(r.json.erro, 'xml_invalido');
        assert.ok(Array.isArray(r.json.erros_xsd) && r.json.erros_xsd.length > 0);
        assert.strictEqual(A.F.eventos, 0);
        assert.deepStrictEqual(A.vistas, []);
    } finally { await A.fechar(); }
});
test('evento: conferencias (raiz, namespace, tpAmb, UF, CNPJ) recusam sem chamada', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const casos = [
            ['raiz errada', '<NFe xmlns="http://www.portalfiscal.inf.br/nfe"/>', 'xml_invalido'],
            ['sem namespace', cancelar('SC', 1).replace(' xmlns="http://www.portalfiscal.inf.br/nfe"', ''), 'xml_invalido'],
            ['tpAmb 1', cancelar('SC', 1).replace('<tpAmb>2</tpAmb>', '<tpAmb>1</tpAmb>'), 'xml_invalido'],
            ['UF diferente', cancelar('SP', 1), 'xml_invalido'],
            ['CNPJ diferente', cancelar('SC', 1, { cnpj: '11222333000181' }), 'cnpj_diferente'],
            ['sem xml', '', 'xml_invalido'],
        ];
        for (const [nome, xml, erro] of casos) {
            const r = await evento(A, 'SC', xml);
            assert.strictEqual(r.status, 400, nome + ' ' + r.texto);
            assert.strictEqual(r.json.erro, erro, nome);
        }
        assert.strictEqual(A.F.eventos, 0);
    } finally { await A.fechar(); }
});
test('evento: dois envios iguais ao mesmo tempo -> exatamente um chega a SEFAZ e o outro recebe 409 em_andamento', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.atrasoEventoMs = 400;
        const xml = cancelar('SC', 1);
        const rs = await Promise.all([evento(A, 'SC', xml), evento(A, 'SC', xml)]);
        assert.strictEqual(rs.filter(r => r.status === 409 && r.json.erro === 'em_andamento').length, 1, rs.map(r => r.texto).join(' | '));
        assert.strictEqual(rs.filter(r => r.json.resultado === 'registrado').length, 1);
        assert.strictEqual(A.F.eventos, 1);
        // outra sequencia/tipo da mesma nota nao e bloqueada
        const rs2 = await Promise.all([evento(A, 'SC', cce('SC', 1)), evento(A, 'SC', cce('SC', 1, { nSeq: 2 }))]);
        assert.ok(rs2.every(r => r.json.resultado === 'registrado'));
    } finally { await A.fechar(); }
});
test('evento: codigo de sucesso tem que bater com o tipo (cancelamento 136 e CC-e 155 -> desconhecido)', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.cStatEvento = '136';
        let r = await evento(A, 'SC', cancelar('SC', 1));
        assert.strictEqual(r.json.resultado, 'desconhecido', r.texto);
        assert.strictEqual(r.json.xml_proc, null);
        A.F.cStatEvento = '155';
        r = await evento(A, 'SC', cce('SC', 1));
        assert.strictEqual(r.json.resultado, 'desconhecido');
        A.F.cStatEvento = '135';
        assert.strictEqual((await evento(A, 'SC', cancelar('SC', 1))).json.resultado, 'registrado');
        assert.strictEqual((await evento(A, 'SC', cce('SC', 1))).json.resultado, 'registrado');
    } finally { await A.fechar(); }
});
test('evento: registrado exige chNFe, tpEvento e nSeqEvento no retorno; 573/rejeicao de outra chave -> desconhecido', async () => {
    const A = await subir();
    try {
        await A.certificado();
        for (const campo of ['chNFe', 'tpEvento', 'nSeqEvento']) {
            A.F.omitirNoRetorno = [campo];
            const r = await evento(A, 'SC', cancelar('SC', 1));
            assert.strictEqual(r.json.resultado, 'desconhecido', campo + ' ' + r.texto);
            assert.strictEqual(r.json.xml_proc, null);
        }
        A.F.omitirNoRetorno = [];
        A.F.semNProtEvento = true;
        assert.strictEqual((await evento(A, 'SC', cancelar('SC', 1))).json.resultado, 'desconhecido');
        A.F.semNProtEvento = false;
        A.F.chaveRetorno = chaveDe('SC', 99);
        for (const c of ['573', '220']) {
            A.F.cStatEvento = c;
            assert.strictEqual((await evento(A, 'SC', cancelar('SC', 1))).json.resultado, 'desconhecido', c);
        }
    } finally { await A.fechar(); }
});

test('inutilizar: 102 -> homologada com xml_proc procInutNFe, assinada, action certa', async () => {
    const A = await subir();
    try {
        await A.certificado();
        const r = await inutilizar(A, 'SC', inut('SC'));
        assert.strictEqual(r.status, 200, r.texto);
        const j = r.json;
        assert.strictEqual(j.resultado, 'homologada');
        assert.strictEqual(j.cStat, '102');
        assert.ok(/^\d{15}$/.test(j.protocolo));
        assert.strictEqual(j.dhRecbto, '2026-12-17T10:40:00-03:00');
        assert.ok(j.xml_proc.includes('<procInutNFe versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">'));
        assert.ok(j.xml_proc.includes('<Signature') && j.xml_proc.includes('<retInutNFe'));
        const reg = A.F.registros.find(x => x.servico === 'NFeInutilizacao4');
        assert.ok(reg && reg.action.endsWith('/NFeInutilizacao4/nfeInutilizacaoNF'), JSON.stringify(reg));
        assert.strictEqual(A.F.ultimaInut.verificacao.ok, true, JSON.stringify(A.F.ultimaInut.verificacao));
        assert.strictEqual(A.F.ultimaInut.certConfere, true);
    } finally { await A.fechar(); }
});
test('inutilizar: AC/BA/SP -> indisponivel sem chamada (mensagem exata); 998 e HTTP 404 -> indisponivel', async () => {
    const A = await subir();
    try {
        await A.certificado();
        for (const uf of ['SP', 'AC', 'BA']) {
            const r = await inutilizar(A, uf, 'qualquer coisa');
            assert.strictEqual(r.status, 200, r.texto);
            assert.strictEqual(r.json.resultado, 'indisponivel');
            assert.strictEqual(r.json.mensagem, 'Este estado não tem mais o serviço de inutilização (desde 11/11/2026).');
        }
        assert.strictEqual(A.F.inutilizacoes, 0);
        assert.deepStrictEqual(A.vistas, []);
        A.F.cStatInut = '998';
        let r = await inutilizar(A, 'SC', inut('SC'));
        assert.strictEqual(r.json.resultado, 'indisponivel');
        assert.strictEqual(r.json.cStat, '998');
        A.F.cStatInut = 'http404';
        r = await inutilizar(A, 'SC', inut('SC'));
        assert.strictEqual(r.json.resultado, 'indisponivel');
    } finally { await A.fechar(); }
});
test('inutilizar: rejeicao -> rejeitada; faixa diferente no retorno ou sem retorno -> desconhecido; queda -> desconhecido', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.cStatInut = '215';
        let r = await inutilizar(A, 'SC', inut('SC'));
        assert.strictEqual(r.json.resultado, 'rejeitada');
        assert.strictEqual(r.json.cStat, '215');
        assert.strictEqual(r.json.xml_proc, null);
        A.F.cStatInut = '102'; A.F.iniRetorno = '50';
        r = await inutilizar(A, 'SC', inut('SC'));
        assert.strictEqual(r.json.resultado, 'desconhecido', r.texto);
        assert.strictEqual(r.json.xml_proc, null);
        A.F.iniRetorno = null; A.F.filaInut.push('sem-ret', 'queda');
        assert.strictEqual((await inutilizar(A, 'SC', inut('SC'))).json.resultado, 'desconhecido');
        assert.strictEqual((await inutilizar(A, 'SC', inut('SC'))).json.resultado, 'desconhecido');
    } finally { await A.fechar(); }
});
test('inutilizar: conexao recusada -> nao_enviada; producao -> 400; XML fora do XSD -> 400 sem chamada; CNPJ/UF diferentes', async () => {
    const livre = await new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
    const B = await subir({ alvo: u => 'https://localhost:' + livre + new URL(u).pathname });
    try {
        await B.certificado();
        const r = await inutilizar(B, 'SC', inut('SC'));
        assert.strictEqual(r.json.resultado, 'nao_enviada');
        assert.strictEqual(B.F.inutilizacoes, 0);
    } finally { await B.fechar(); }
    const A = await subir();
    try {
        await A.certificado();
        let r = await inutilizar(A, 'SC', inut('SC'), { ambiente: 'producao' });
        assert.strictEqual(r.status, 400);
        assert.strictEqual(r.json.erro, 'producao_bloqueada');
        r = await inutilizar(A, 'SC', inut('SC').replace('<mod>55</mod>', '<mod>55</mod><extra/>'));
        assert.strictEqual(r.status, 400, r.texto);
        assert.strictEqual(r.json.erro, 'xml_invalido');
        assert.ok(r.json.erros_xsd.length > 0);
        r = await inutilizar(A, 'SC', inut('SC', { cnpj: '11222333000181' }));
        assert.strictEqual(r.json.erro, 'cnpj_diferente');
        // Id que nao confere com o corpo
        r = await inutilizar(A, 'SC', inut('SC').replace('<nNFFin>7</nNFFin>', '<nNFFin>8</nNFFin>'));
        assert.strictEqual(r.status, 400, r.texto);
        assert.strictEqual(r.json.erro, 'xml_invalido');
        r = await inutilizar(A, 'SC', inut('MG'));
        assert.strictEqual(r.status, 400);
        r = await inutilizar(A, 'SC', inut('SC').replace('<tpAmb>2</tpAmb>', '<tpAmb>1</tpAmb>'));
        assert.strictEqual(r.status, 400);
        assert.strictEqual(A.F.inutilizacoes, 0);
        assert.deepStrictEqual(A.vistas, []);
    } finally { await A.fechar(); }
});
test('inutilizar: dois envios iguais ao mesmo tempo -> exatamente um chega a SEFAZ e o outro recebe 409 em_andamento', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.atrasoEventoMs = 400;
        const xml = inut('SC');
        const rs = await Promise.all([inutilizar(A, 'SC', xml), inutilizar(A, 'SC', xml)]);
        assert.strictEqual(rs.filter(r => r.status === 409 && r.json.erro === 'em_andamento').length, 1, rs.map(r => r.texto).join(' | '));
        assert.strictEqual(rs.filter(r => r.json.resultado === 'homologada').length, 1);
        assert.strictEqual(A.F.inutilizacoes, 1);
    } finally { await A.fechar(); }
});

test('inutilizar: 563 com a mesma faixa -> ja_inutilizada (sem protocolo/xml); faixa diferente no retorno -> desconhecido', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.cStatInut = '563';
        let r = await inutilizar(A, 'SC', inut('SC'));
        assert.strictEqual(r.json.resultado, 'ja_inutilizada', r.texto);
        assert.strictEqual(r.json.cStat, '563');
        assert.strictEqual(r.json.xml_proc, null);
        A.F.iniRetorno = '50';
        assert.strictEqual((await inutilizar(A, 'SC', inut('SC'))).json.resultado, 'desconhecido');
    } finally { await A.fechar(); }
});
test('evento: 218 (NF-e ja cancelada) no cancelamento -> duplicidade', async () => {
    const A = await subir();
    try {
        await A.certificado();
        A.F.cStatEvento = '218';
        let r = await evento(A, 'SC', cancelar('SC', 1));
        assert.strictEqual(r.json.resultado, 'duplicidade');
        assert.strictEqual(r.json.cStat, '218');
        assert.strictEqual(r.json.xml_proc, null);
    } finally { await A.fechar(); }
});

// ---------- CNPJ alfanumerico: evento e inutilizacao x certificado pelo CnpjCore ----------
const { gerarPfxAlfa } = require('./pfx-alfa-ajuda.js');
const CNPJ_ALFA = '12ABC34501DE35';
const chaveAlfa = n => NfeWs.codigoUf('SC') + '2612' + CNPJ_ALFA + '55' + '001' + String(n).padStart(9, '0') + '1' + '12345678' + '0';
async function certAlfa(A) {
    const pfx = gerarPfxAlfa({ cnpj: CNPJ_ALFA, senha: SENHA });
    const r = await postar(A.porta, 'nfse/certificado', { pfxB64: pfx.toString('base64'), senha: SENHA });
    assert.strictEqual(r.json.ok, true, r.texto);
    assert.strictEqual(r.json.cnpj, CNPJ_ALFA);
}
// =====================================================================================================================
// SONDA DO XSD VENDORIZADO (Task 5) - ATUALIZAR QUANDO O PACOTE OFICIAL NOVO FOR VENDORIZADO
// Os XSD oficiais de cancelamento, CC-e e inutilizacao em servidor/schemas ainda sao so numericos. Este bloco fixa as reclamacoes EXATAS
// medidas hoje para CNPJ/chave com letras. Com o pacote atualizado, trocar estes asserts por "autoriza/registra" (e apagar a pendencia).
// =====================================================================================================================
const NSX = "Element '{http://www.portalfiscal.inf.br/nfe}";
const IDEV = (tp, ch) => NSX + "infEvento', attribute 'Id': [facet 'pattern'] The value 'ID" + tp + ch + "01' is not accepted by the pattern 'ID[0-9]{52}'.";
const CNPJEV = NSX + "CNPJ': [facet 'pattern'] The value '12ABC34501DE35' is not accepted by the pattern '[0-9]{0}|[0-9]{14}'.";
const CHNFE = (pad) => NSX + "chNFe': [facet 'pattern'] The value '" + chaveAlfa(1) + "' is not accepted by the pattern '" + pad + "'.";
const PAD_CANC = '(1[1-7]|2[1-9]|3[1,2,3,5]|4[1-3]|5[0-3])(0[6-9]|[1-9][\\d])(0[1-9]|1[0-2])([\\d]{14})([\\d]{5})([\\d]{9})([\\d]{10})';
const PAD_CCE = '[0-9]{44}';
const IDINUT = NSX + "infInut', attribute 'Id': [facet 'pattern'] The value 'ID422612ABC34501DE3555001000000005000000007' is not accepted by the pattern 'ID[0-9]{41}'.";
test('SONDA XSD vendorizado: cancelamento e CC-e com CNPJ/chave alfa passam a conferencia do servidor e o XSD recusa Id, CNPJ e chNFe; inutilizacao so o Id', async () => {
    const A = await subir();
    try {
        await certAlfa(A);
        const msgs = r => r.json.erros_xsd.map(e => e.mensagem).filter(m => !/Missing child element\(s\)\. Expected is \( \{http:\/\/www\.w3\.org\/2000\/09\/xmldsig#\}Signature \)/.test(m));
        const inu = inut('SC', { cnpj: CNPJ_ALFA });
        assert.ok(inu.includes('<CNPJ>' + CNPJ_ALFA + '</CNPJ>'));
        const casos = [
            ['cancelamento', await evento(A, 'SC', cancelar('SC', 1, { chave: chaveAlfa(1), cnpj: CNPJ_ALFA })), [IDEV('110111', chaveAlfa(1)), CNPJEV, CHNFE(PAD_CANC)]],
            ['CC-e', await evento(A, 'SC', cce('SC', 1, { chave: chaveAlfa(1), cnpj: CNPJ_ALFA })), [IDEV('110110', chaveAlfa(1)), CNPJEV, CHNFE(PAD_CCE)]],
            ['inutilizacao', await inutilizar(A, 'SC', inu), [IDINUT]],
        ];
        for (const [nome, r, esperadas] of casos) {
            assert.strictEqual(r.status, 400, nome + ' ' + r.texto);
            assert.strictEqual(r.json.erro, 'xml_invalido', nome);   // nao e cnpj_diferente nem "Id invalido" do servidor
            const m = msgs(r);
            assert.strictEqual(m.length, esperadas.length, nome + ': ' + JSON.stringify(m));   // so estas reclamacoes, nenhuma outra
            esperadas.forEach(e => assert.ok(m.some(x => x.endsWith(e)), nome + ': falta a reclamacao ' + e));
        }
        // a inutilizacao NAO reclama do CNPJ (o leiaute da inutilizacao usa o TCnpj alfa de tiposBasico_v4.00)
        assert.ok(!msgs(casos[2][1]).some(x => x.includes(NSX + "CNPJ'")), 'inutilizacao nao reclama do CNPJ');
        assert.strictEqual(A.F.eventos, 0);
        assert.strictEqual(A.F.inutilizacoes, 0);
        assert.deepStrictEqual(A.vistas, []);
    } finally { await A.fechar(); }
});
test('evento/inutilizacao com CNPJ alfa x certificado numerico (ou outro CNPJ alfa) -> cnpj_diferente', async () => {
    const A = await subir();
    try {
        await A.certificado();
        for (const xml of [cancelar('SC', 1, { chave: chaveAlfa(1), cnpj: CNPJ_ALFA }), cce('SC', 1, { chave: chaveAlfa(1), cnpj: CNPJ_ALFA })]) {
            const r = await evento(A, 'SC', xml);
            assert.strictEqual(r.json.erro, 'cnpj_diferente', r.texto);
            assert.strictEqual(r.json.mensagem, 'O CNPJ do certificado digital (' + CNPJ + ') é diferente do CNPJ do evento (' + CNPJ_ALFA + '). A SEFAZ exige o certificado do emitente.');
        }
        const ri = await inutilizar(A, 'SC', inut('SC', { cnpj: CNPJ_ALFA }));
        assert.strictEqual(ri.json.erro, 'cnpj_diferente', ri.texto);
        assert.strictEqual(ri.json.mensagem, 'O CNPJ do certificado digital (' + CNPJ + ') é diferente do CNPJ da inutilização (' + CNPJ_ALFA + '). A SEFAZ exige o certificado do emitente.');
        await certAlfa(A);
        const outro = '12ABC34501DE35'.replace('12ABC345', '99ZZZ999');
        const outroDv = require('../js/cnpj-core.js').dv(outro.slice(0, 12));
        const r2 = await inutilizar(A, 'SC', inut('SC', { cnpj: outro.slice(0, 12) + outroDv }));
        assert.strictEqual(r2.json.erro, 'cnpj_diferente', r2.texto);
        assert.strictEqual(A.F.eventos, 0);
        assert.strictEqual(A.F.inutilizacoes, 0);
    } finally { await A.fechar(); }
});
