'use strict';
// Servidor local + API /api/nfse/* contra a "Receita falsa" (HTTPS local com certificado FALSO). Sem rede real.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const Servidor = require('../servidor/servidor.js');
const Sefin = require('../servidor/sefin.js');
const { iniciarSefinFalsa } = require('./sefin-falsa.js');
const { dpsDe } = require('./nfse-xsd-ajuda.js');

// diagnostico (servidor/diagnostico.js): estes testes nunca escrevem em servidor/logs nem na janela preta
process.env.SCTECH_LOG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-logs-'));
process.env.SCTECH_DIAG_CONSOLE = '0';
const pfxArq = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'certificado', n));
const SENHA = 'teste123';
const CNPJ = '12345678000195';
const NS = 'http://www.sped.fazenda.gov.br/nfse';
const idDe = (n, cnpj) => 'DPS' + '4106902' + '2' + (cnpj || CNPJ) + '00001' + String(n).padStart(15, '0');
const dpsXml = (n, o) => dpsDe(n, o);

// ---------- ambiente de teste ----------
async function subir(opcoes) {
    opcoes = opcoes || {};
    const S = await iniciarSefinFalsa(opcoes.fake);
    const cfg = { urlTestes: S.url, casTestes: opcoes.semCa ? [] : [S.caPem], timeoutMs: opcoes.timeoutMs || 15000, prazoMs: opcoes.prazoMs };
    const srv = Servidor.criarServidor({ sefin: cfg, diagnostico: opcoes.diagnostico });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const porta = srv.address().port;
    const A = {
        S, srv, porta, base: 'http://127.0.0.1:' + porta,
        // POST como o navegador do proprio SCTech faria
        api: (rota, corpo, h) => postar(porta, rota, corpo, h),
        async certificado(arq, senha) {
            const r = await postar(porta, 'certificado', { pfxB64: pfxArq(arq || 'teste-aes.pfx').toString('base64'), senha: senha || SENHA });
            assert.strictEqual(r.json.ok, true, JSON.stringify(r.json));
            return r.json.sha256;
        },
        async fechar() { srv.closeAllConnections && srv.closeAllConnections(); await new Promise(r => srv.close(r)); await S.fechar(); },
    };
    return A;
}

// Requisicao crua (o fetch do Node nao deixa mexer em Origin/Host).
function postar(porta, rota, corpo, h) {
    h = h || {};
    const dados = h.bruto != null ? h.bruto : JSON.stringify(corpo);
    const headers = Object.assign({ 'Content-Type': 'application/json', 'X-SCTech': '1', Origin: 'http://localhost:' + porta, Host: 'localhost:' + porta }, h.headers || {});
    Object.keys(headers).forEach(k => { if (headers[k] === null) delete headers[k]; });
    if (h.metodo !== 'GET') headers['Content-Length'] = Buffer.byteLength(dados);
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port: porta, path: '/api/nfse/' + rota, method: h.metodo || 'POST', headers }, res => {
            const p = []; res.on('data', d => p.push(d));
            res.on('end', () => { const t = Buffer.concat(p).toString('utf8'); let json = null; try { json = JSON.parse(t); } catch (e) { /* nao e json */ } resolve({ status: res.statusCode, headers: res.headers, texto: t, json }); });
        });
        req.on('error', reject);
        if (h.metodo !== 'GET') req.write(dados);
        req.end();
    });
}
const emitir = (A, sha, n, extra) => A.api('emitir', Object.assign({ sha256: sha, ambiente: 'testes', idDps: idDe(n), xml: dpsXml(n), pedido_id: 1 }, extra || {}));
const consultar = (A, sha, n, extra) => A.api('consultar-dps', Object.assign({ sha256: sha, ambiente: 'testes', idDps: idDe(n), pedido_id: 1 }, extra || {}));

// ---------- protecao da API local ----------
test('API: so aceita POST + JSON + X-SCTech + Origin/Host do proprio servidor; nada chega a Receita', async () => {
    const A = await subir();
    try {
        const corpo = { sha256: 'a'.repeat(64) };
        const ok = await A.api('certificado/situacao', corpo);
        assert.strictEqual(ok.status, 200);
        assert.deepStrictEqual(ok.json, { ok: true, carregado: false });
        assert.strictEqual(ok.headers['access-control-allow-origin'], undefined);
        assert.strictEqual(ok.headers['cache-control'], 'no-store');

        const so = (r, status) => { assert.strictEqual(r.status, status, r.texto); assert.strictEqual(r.json.ok, false); assert.strictEqual(r.headers['access-control-allow-origin'], undefined); };
        so(await A.api('certificado/situacao', corpo, { metodo: 'GET' }), 405);
        so(await A.api('certificado/situacao', corpo, { metodo: 'OPTIONS' }), 405);
        so(await A.api('certificado/situacao', corpo, { metodo: 'PUT' }), 405);
        so(await A.api('certificado/situacao', corpo, { headers: { 'X-SCTech': null } }), 403);
        so(await A.api('certificado/situacao', corpo, { headers: { 'X-SCTech': '0' } }), 403);
        so(await A.api('certificado/situacao', corpo, { headers: { Origin: 'https://site-malicioso.example' } }), 403);
        so(await A.api('certificado/situacao', corpo, { headers: { Origin: 'http://localhost:1' } }), 403);   // outra porta
        so(await A.api('certificado/situacao', corpo, { headers: { Origin: 'null' } }), 403);
        so(await A.api('certificado/situacao', corpo, { headers: { Origin: null } }), 403);                     // sem Origin
        so(await A.api('certificado/situacao', corpo, { headers: { Host: 'atacante.example:' + A.porta } }), 403);   // DNS rebinding
        so(await A.api('certificado/situacao', corpo, { headers: { 'Sec-Fetch-Site': 'cross-site' } }), 403);
        so(await A.api('certificado/situacao', corpo, { headers: { 'Content-Type': 'text/plain' } }), 415);
        so(await A.api('certificado/situacao', corpo, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }), 415);
        so(await A.api('certificado/situacao', corpo, { headers: { 'Content-Type': null } }), 415);
        so(await A.api('certificado/situacao', null, { bruto: '{nao e json' }), 400);
        so(await A.api('certificado/situacao', null, { bruto: '[1,2]' }), 400);
        so(await A.api('rota-que-nao-existe', corpo), 404);
        so(await A.api('..%2fstatus', corpo), 404);
        // 127.0.0.1 e localhost valem; com charset tambem
        const r127 = await A.api('certificado/situacao', corpo, { headers: { Origin: 'http://127.0.0.1:' + A.porta, Host: '127.0.0.1:' + A.porta, 'Content-Type': 'application/json; charset=utf-8' } });
        assert.strictEqual(r127.status, 200);
        // corpo gigante
        so(await A.api('certificado/situacao', null, { bruto: '{"x":"' + 'a'.repeat(5 * 1024 * 1024) + '"}' }).catch(e => ({ status: 413, json: { ok: false }, headers: {} })), 413);
        // nada disso falou com a Receita
        assert.strictEqual(A.S.registros.length, 0);
        // a parte estatica continua protegida e so GET/HEAD
        assert.strictEqual((await fetch(A.base + '/package.json')).status, 404);
        assert.strictEqual((await fetch(A.base + '/servidor/nfse.js')).status, 404);
        assert.strictEqual((await fetch(A.base + '/', { method: 'POST' })).status, 405);
        assert.strictEqual((await fetch(A.base + '/api/status')).status, 200);
        assert.strictEqual((await fetch(A.base + '/api/nfse/emitir')).status, 405);   // GET
    } finally { await A.fechar(); }
});

// ---------- certificado: senha so em memoria ----------
test('certificado: abre o A1, devolve dados sem segredos; senha errada nao e ecoada; situacao e esquecer', async () => {
    const A = await subir();
    try {
        const segredo = 'Seg-redo-XyZ-9917';
        const errada = await A.api('certificado', { pfxB64: pfxArq('teste-aes.pfx').toString('base64'), senha: segredo });
        assert.strictEqual(errada.status, 200);
        assert.deepStrictEqual(errada.json, { ok: false, erro: 'senha', mensagem: 'Senha do certificado incorreta.' });
        assert.ok(!errada.texto.includes(segredo));

        const lixo = await A.api('certificado', { pfxB64: Buffer.from('isto nao e um pfx').toString('base64'), senha: segredo });
        assert.strictEqual(lixo.json.erro, 'arquivo');
        assert.ok(!lixo.texto.includes(segredo));
        assert.strictEqual((await A.api('certificado', { senha: segredo })).status, 400);

        const arq = pfxArq('teste-aes.pfx');
        const sha = crypto.createHash('sha256').update(arq).digest('hex');
        assert.deepStrictEqual((await A.api('certificado/situacao', { sha256: sha })).json, { ok: true, carregado: false });
        const boa = await A.api('certificado', { pfxB64: arq.toString('base64'), senha: SENHA });
        assert.strictEqual(boa.json.ok, true);
        assert.strictEqual(boa.json.titular, 'EMPRESA TESTE LTDA');
        assert.strictEqual(boa.json.cnpj, CNPJ);
        assert.strictEqual(boa.json.validoAte, '2028-01-04');
        assert.strictEqual(boa.json.sha256, sha);
        assert.ok(!boa.texto.includes(SENHA) && !/PRIVATE KEY/.test(boa.texto));
        assert.deepStrictEqual(Object.keys(boa.json).sort(), ['cnpj', 'ok', 'sha256', 'titular', 'validoAte']);
        assert.deepStrictEqual((await A.api('certificado/situacao', { sha256: sha })).json, { ok: true, carregado: true });
        assert.deepStrictEqual((await A.api('certificado/situacao', { sha256: 'b'.repeat(64) })).json, { ok: true, carregado: false });
        assert.strictEqual((await A.api('certificado/situacao', { sha256: 'xx' })).status, 400);
        // sem a senha guardada: a emissao ainda funciona (usa a chave aberta), e esquecer apaga tudo
        assert.deepStrictEqual((await A.api('certificado/esquecer', {})).json, { ok: true, esquecido: true });
        assert.deepStrictEqual((await A.api('certificado/situacao', { sha256: sha })).json, { ok: true, carregado: false });
        const r = await emitir(A, sha, 1);
        assert.strictEqual(r.status, 409);
        assert.strictEqual(r.json.erro, 'certificado_nao_carregado');
        assert.strictEqual(A.S.registros.length, 0);
    } finally { await A.fechar(); }
});

test('emitir: DPS 1.01 (sem finNFSe e indDest) é recusada com 400 xml_invalido e nada chega à Receita', async () => {
    const A = await subir(); try {
        const sha = await A.certificado();
        const r = await emitir(A, sha, 5, { xml: dpsDe(5).replace('versao="1.02"', 'versao="1.01"').replace('<finNFSe>0</finNFSe>', '') });
        assert.strictEqual(r.status, 400); assert.strictEqual(r.json.erro, 'xml_invalido');
        assert.strictEqual(r.json.mensagem, 'A tela do sistema está desatualizada (DPS na versão antiga 1.01). Recarregue a página com Ctrl+F5 e emita de novo. Nada foi enviado à Receita.');
        assert.strictEqual(A.S.postsNfse(), 0, 'nada deveria ir à Receita');
    } finally { await A.fechar(); }
});
test('emitir: DPS 1.02 sem finNFSe continua recusada pelo esquema oficial 1.02', async () => {
    const A = await subir(); try {
        const sha = await A.certificado();
        const r = await emitir(A, sha, 5, { xml: dpsDe(5).replace('<finNFSe>0</finNFSe>', '') });
        assert.strictEqual(r.status, 400); assert.strictEqual(r.json.erro, 'xml_invalido');
        assert.ok(r.json.erros_xsd.length > 0); assert.match(r.json.mensagem, /esquema oficial da NFS-e 1\.02/);
        assert.strictEqual(A.S.postsNfse(), 0);
    } finally { await A.fechar(); }
});
test('emitir: nome do tomador com 301 caracteres quebra o XSD: 400 e o número não fica preso', async () => {
    const A = await subir(); try {
        const sha = await A.certificado();
        const longo = dpsDe(5).replace('<xNome>Maria da Silva</xNome>', '<xNome>' + 'A'.repeat(301) + '</xNome>');
        assert.notStrictEqual(longo, dpsDe(5), 'o xNome do tomador deveria ter sido trocado');
        const r = await emitir(A, sha, 5, { xml: longo });
        assert.strictEqual(r.status, 400); assert.strictEqual(r.json.erro, 'xml_invalido');
        assert.strictEqual(A.S.postsNfse(), 0);
        const r2 = await emitir(A, sha, 5);
        assert.strictEqual(r2.json.resultado, 'autorizada', JSON.stringify(r2.json));
        assert.strictEqual(A.S.postsNfse(), 1);
    } finally { await A.fechar(); }
});
test('emitir: DPS 1.02 válida com IBSCBS é assinada e enviada', async () => {
    const A = await subir(); try {
        const sha = await A.certificado();
        const r = await emitir(A, sha, 5, { xml: dpsDe(5, { ibscbs: true }) });
        assert.strictEqual(r.json.resultado, 'autorizada', JSON.stringify(r.json));
        assert.strictEqual(A.S.postsNfse(), 1);
    } finally { await A.fechar(); }
});

test('a senha nao aparece em nenhum lugar: saida do servidor, mensagens de erro e respostas', async () => {
    const A = await subir();
    const logs = [];
    const orig = { log: console.log, error: console.error, warn: console.warn };
    ['log', 'error', 'warn'].forEach(k => { console[k] = (...a) => logs.push(a.join(' ')); });
    try {
        const segredo = 'Outra-Senha-QqQ-4410';
        const respostas = [];
        respostas.push(await A.api('certificado', { pfxB64: pfxArq('teste-aes.pfx').toString('base64'), senha: segredo }));
        respostas.push(await A.api('certificado', { pfxB64: '@@@', senha: segredo }));
        respostas.push(await A.api('certificado', { pfxB64: pfxArq('teste-aes.pfx').toString('base64'), senha: { x: segredo } }));
        respostas.push(await A.api('certificado', { senha: segredo }, { bruto: '{"senha":"' + segredo + '"' }));
        respostas.forEach(r => assert.ok(!r.texto.includes(segredo)));
        assert.ok(!logs.join('\n').includes(segredo));
    } finally { Object.assign(console, orig); await A.fechar(); }
});

// ---------- emitir ----------
test('emitir: autorizada (201) — assina, TLS mutuo com o A1 da empresa, resposta lida', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        const r = await emitir(A, sha, 1);
        assert.strictEqual(r.status, 200, r.texto);
        assert.strictEqual(r.json.resultado, 'autorizada');
        assert.match(r.json.chave, /^\d{50}$/);
        assert.strictEqual(r.json.numero, '1');
        assert.ok(r.json.xmlNfse.includes('<infNFSe Id="NFS' + r.json.chave + '">'));
        assert.ok(r.json.xmlNfse.includes('<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">'));   // a DPS assinada vai dentro da NFS-e
        // a Receita falsa viu o certificado de cliente da empresa (TLS mutuo) e a assinatura confere com ELE
        const post = A.S.registros.find(x => x.metodo === 'POST');
        assert.strictEqual(post.caminho, '/API/SefinNacional/nfse');
        assert.match(post.clienteCN, /EMPRESA TESTE LTDA:12345678000195/);
        assert.strictEqual(A.S.ultimaDps.verificacao.ok, true);
        assert.strictEqual(A.S.ultimaDps.verificacao.algoritmo, 'sha1');   // padrao
        assert.strictEqual(A.S.ultimaDps.certConfere, true);               // certificado da assinatura == certificado do TLS
        assert.strictEqual(A.S.postsPorId[idDe(1)], 1);
        // clique duplo/duas abas depois: devolve a mesma nota sem enviar de novo
        const de_novo = await emitir(A, sha, 1);
        assert.strictEqual(de_novo.json.resultado, 'autorizada');
        assert.strictEqual(de_novo.json.jaAutorizada, true);
        assert.strictEqual(de_novo.json.chave, r.json.chave);
        assert.strictEqual(A.S.postsNfse(), 1);
    } finally { await A.fechar(); }
});

test('emitir: sha256 configurado vira rsa-sha256 na assinatura; algoritmo invalido e recusado', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado('teste-3des.pfx');   // 3DES antigo tambem abre (forge le o PKCS#12; o TLS usa PEM)
        const r = await emitir(A, sha, 3, { assinatura: 'sha256' });
        assert.strictEqual(r.json.resultado, 'autorizada');
        assert.strictEqual(A.S.ultimaDps.verificacao.algoritmo, 'sha256');
        const ruim = await emitir(A, sha, 4, { assinatura: 'md5' });
        assert.strictEqual(ruim.status, 400);
        assert.strictEqual(A.S.postsNfse(), 1);
    } finally { await A.fechar(); }
});

test('emitir: conferencias antes de enviar (ambiente, id, CNPJ do certificado, XML) — nada sai', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        const base = { sha256: sha, ambiente: 'testes', idDps: idDe(5), xml: dpsXml(5), pedido_id: 1 };
        const so400 = async (extra, erro, texto) => {
            const r = await A.api('emitir', Object.assign({}, base, extra));
            assert.strictEqual(r.status, 400, r.texto);
            assert.strictEqual(r.json.erro, erro);
            if (texto) assert.match(r.json.mensagem, texto);
        };
        await so400({ ambiente: 'producao' }, 'dps_invalida', /ambiente da DPS não confere/);     // DPS de testes nunca vai para a producao
        await so400({ xml: dpsXml(5, { tpAmb: '1' }) }, 'dps_invalida', /ambiente da DPS não confere/);
        await so400({ idDps: idDe(6) }, 'dps_invalida', /identificador/);
        await so400({ xml: dpsXml(5, { cnpj: '98765432000110' }), idDps: idDe(5, '98765432000110') }, 'dps_invalida', /CNPJ do certificado/);
        await so400({ idDps: 'DPS123' }, 'idDps');
        await so400({ ambiente: 'homolog' }, 'ambiente');
        await so400({ caminhoTestes: '/qualquer/coisa' }, 'caminho');
        await so400({ xml: '' }, 'xml');
        await so400({ xml: '<DPS><infDPS Id="' + idDe(5) + '"><!-- c --></infDPS></DPS>' }, 'dps_invalida', /fora do que o SCTech sabe assinar|não confere/);
        assert.strictEqual(A.S.registros.length, 0);
    } finally { await A.fechar(); }
});

test('emitir: rejeitada (400) com erros em MAIUSCULAS e em minusculas; depois pode reenviar com o MESMO numero', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        A.S.modo = 'rejeitada';
        let r = await emitir(A, sha, 7);
        assert.strictEqual(r.json.resultado, 'rejeitada');
        assert.deepStrictEqual(r.json.erros, [{ codigo: 'E0600', descricao: 'Aliquota do ISSQN nao pode ser informada para este regime.', complemento: 'pAliq' }]);
        A.S.modo = 'rejeitada-min';
        r = await emitir(A, sha, 7);
        assert.strictEqual(r.json.resultado, 'rejeitada');
        assert.deepStrictEqual(r.json.erros.map(e => e.codigo), ['E0160', 'E0037']);
        assert.strictEqual(r.json.erros[0].complemento, 'opSimpNac');
        assert.strictEqual(r.json.erros[1].complemento, '');
        // rejeicao nao gera nota: o mesmo numero vai de novo e e autorizado
        A.S.modo = 'autorizada';
        r = await emitir(A, sha, 7);
        assert.strictEqual(r.json.resultado, 'autorizada');
        assert.strictEqual(A.S.postsPorId[idDe(7)], 3);
        assert.strictEqual(A.S.notas.size, 1);
    } finally { await A.fechar(); }
});

test('emitir: 403 = certificado recusado pela Receita (TLS)', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        A.S.modo = '403';
        const r = await emitir(A, sha, 8);
        assert.strictEqual(r.json.resultado, 'rejeitada');
        assert.strictEqual(r.json.motivo, 'certificado');
        assert.strictEqual(r.json.erros[0].descricao, 'Certificado recusado pela Receita (TLS).');
        assert.strictEqual(A.S.notas.size, 0);
    } finally { await A.fechar(); }
});

test('emitir: resposta sem XML mas com chave busca a nota; 201 sem nada legivel vira desconhecido', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        A.S.modo = 'autorizada-so-chave';
        const r = await emitir(A, sha, 9);
        assert.strictEqual(r.json.resultado, 'autorizada');
        assert.ok(r.json.xmlNfse && r.json.xmlNfse.includes('<nNFSe>'));
        assert.ok(A.S.registros.some(x => x.metodo === 'GET' && x.caminho.startsWith('/API/SefinNacional/nfse/')));
        A.S.modo = 'sem-xml';
        const d = await emitir(A, sha, 10);
        assert.strictEqual(d.json.resultado, 'desconhecido');
    } finally { await A.fechar(); }
});

// ---------- sem duplicidade ----------
test('resultado desconhecido (queda DEPOIS de gerar): nao reenvia; a consulta acha a nota', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        A.S.modo = 'queda-gerou';
        const r = await emitir(A, sha, 11);
        assert.strictEqual(r.json.resultado, 'desconhecido');
        assert.strictEqual(A.S.notas.size, 1);   // a Receita gerou, a resposta se perdeu
        // reenviar agora e proibido: o servidor exige consultar antes
        A.S.modo = 'autorizada';
        const bloqueado = await emitir(A, sha, 11);
        assert.strictEqual(bloqueado.status, 409);
        assert.strictEqual(bloqueado.json.erro, 'consulta_pendente');
        assert.strictEqual(A.S.postsNfse(), 1);
        // consulta: HEAD /dps/{id} -> GET /dps/{id} -> GET /nfse/{chave}
        const c = await consultar(A, sha, 11);
        assert.strictEqual(c.json.existe, true);
        assert.match(c.json.chave, /^\d{50}$/);
        assert.ok(c.json.xmlNfse.includes('<nNFSe>1</nNFSe>'));
        assert.strictEqual(c.json.numero, '1');
        const metodos = A.S.registros.map(x => x.metodo + ' ' + x.caminho.replace('/API/SefinNacional', ''));
        assert.deepStrictEqual(metodos.slice(1), ['HEAD /dps/' + idDe(11), 'GET /dps/' + idDe(11), 'GET /nfse/' + c.json.chave]);
        // e depois de achar a nota, emitir de novo devolve a nota sem enviar
        const de_novo = await emitir(A, sha, 11);
        assert.strictEqual(de_novo.json.resultado, 'autorizada');
        assert.strictEqual(de_novo.json.jaAutorizada, true);
        assert.strictEqual(A.S.postsNfse(), 1);
    } finally { await A.fechar(); }
});

test('resultado desconhecido (queda ANTES de gerar): a consulta nao acha e libera reenviar com o mesmo numero', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        A.S.modo = 'queda-nao-gerou';
        assert.strictEqual((await emitir(A, sha, 12)).json.resultado, 'desconhecido');
        assert.strictEqual((await emitir(A, sha, 12)).json.erro, 'consulta_pendente');
        const c = await consultar(A, sha, 12);
        assert.deepStrictEqual(c.json, { ok: true, existe: false });
        A.S.modo = 'autorizada';
        const r = await emitir(A, sha, 12);
        assert.strictEqual(r.json.resultado, 'autorizada');
        assert.strictEqual(A.S.postsPorId[idDe(12)], 2);
        assert.strictEqual(A.S.notas.size, 1);   // uma nota so
    } finally { await A.fechar(); }
});

test('HTTP 500 tambem e desconhecido (nao se sabe se gerou) e exige consulta', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        A.S.modo = 'erro500';
        const r = await emitir(A, sha, 13);
        assert.strictEqual(r.json.resultado, 'desconhecido');
        assert.strictEqual((await emitir(A, sha, 13)).json.erro, 'consulta_pendente');
        assert.strictEqual(A.S.postsNfse(), 1);
    } finally { await A.fechar(); }
});

test('tempo esgotado: desconhecido; consulta; so entao reenvia', async () => {
    const A = await subir({ timeoutMs: 400 });
    try {
        const sha = await A.certificado();
        A.S.modo = 'timeout';
        const r = await emitir(A, sha, 14);
        assert.strictEqual(r.json.resultado, 'desconhecido');
        assert.match(r.json.mensagem, /não respondeu a tempo/);
        A.S.modo = 'autorizada';
        assert.strictEqual((await emitir(A, sha, 14)).json.erro, 'consulta_pendente');
        assert.strictEqual((await consultar(A, sha, 14)).json.existe, false);
        assert.strictEqual((await emitir(A, sha, 14)).json.resultado, 'autorizada');
    } finally { await A.fechar(); }
});

test('clique duplo / duas abas: o segundo envio da mesma DPS e barrado enquanto o primeiro corre', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        A.S.atrasoMs = 400;
        const [a, b] = await Promise.all([emitir(A, sha, 15), (async () => { await new Promise(r => setTimeout(r, 100)); return emitir(A, sha, 15); })()]);
        assert.strictEqual(a.json.resultado, 'autorizada');
        assert.strictEqual(b.status, 409);
        assert.strictEqual(b.json.erro, 'em_andamento');
        assert.strictEqual(A.S.postsNfse(), 1);
        assert.strictEqual(A.S.notas.size, 1);
    } finally { await A.fechar(); }
});

test('consulta: aceita a Receita que so reconhece o id com "DPS" ou so sem "DPS"; inconclusiva quando a Receita erra', async () => {
    for (const fake of [{ aceitaSemPrefixoDps: false }, { aceitaPrefixoDps: false }]) {
        const A = await subir({ fake });
        try {
            const sha = await A.certificado();
            A.S.modo = 'queda-gerou';
            await emitir(A, sha, 16);
            const c = await consultar(A, sha, 16);
            assert.strictEqual(c.json.existe, true, JSON.stringify(fake));
        } finally { await A.fechar(); }
    }
    const A = await subir();
    try {
        const sha = await A.certificado();
        // certificado "esquecido" no meio: erro de uso, nao "nao existe"
        await A.api('certificado/esquecer', {});
        assert.strictEqual((await consultar(A, sha, 17)).status, 409);
    } finally { await A.fechar(); }
});

// ---------- caminho e TLS ----------
test('caminho de Testes configuravel: /SefinNacional funciona quando e o da Receita; o padrao devolve erro de endereco', async () => {
    const A = await subir({ fake: { caminhos: ['/SefinNacional'] } });
    try {
        const sha = await A.certificado();
        const padrao = await emitir(A, sha, 18);
        assert.strictEqual(padrao.json.resultado, 'desconhecido');   // 404 no POST: nao se sabe; a consulta decide
        assert.strictEqual(A.S.notas.size, 0);
        assert.strictEqual((await consultar(A, sha, 18)).json.existe, false);
        const alt = await emitir(A, sha, 18, { caminhoTestes: '/SefinNacional' });
        assert.strictEqual(alt.json.resultado, 'autorizada');
        assert.strictEqual(A.S.registros[A.S.registros.length - 1].caminho, '/SefinNacional/nfse');
    } finally { await A.fechar(); }
});

test('TLS: o certificado do servidor da Receita e verificado; raiz desconhecida da mensagem clara e NADA e enviado', async () => {
    const A = await subir({ semCa: true });
    try {
        const sha = await A.certificado();
        const r = await emitir(A, sha, 19);
        assert.strictEqual(r.json.resultado, 'nao_enviada');
        assert.match(r.json.mensagem, /cadeia de certificação desconhecida/);
        assert.match(r.json.mensagem, /servidor\/ca/);
        assert.strictEqual(A.S.postsNfse(), 0);
        // e nao deixa pendencia: com a raiz instalada o mesmo envio passa
        const t = await A.api('testar-conexao', { sha256: sha, ambiente: 'testes', municipioIbge: '4106902' });
        assert.strictEqual(t.json.resultado, false);
        assert.strictEqual(t.json.passos[1].id, 'tls');
        assert.strictEqual(t.json.passos[1].ok, false);
        assert.ok(['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(t.json.passos[1].codigo), t.json.passos[1].codigo);
    } finally { await A.fechar(); }
});

test('mensagemRede: cadeia, relogio, internet, tempo', () => {
    assert.match(Sefin.mensagemRede({ code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }), /servidor\/ca/);
    assert.match(Sefin.mensagemRede({ code: 'CERT_HAS_EXPIRED' }), /data e a hora/);
    assert.match(Sefin.mensagemRede({ code: 'ENOTFOUND' }), /internet/);
    assert.match(Sefin.mensagemRede({ code: 'SCTECH_TIMEOUT' }), /a tempo/);
    assert.match(Sefin.mensagemRede({ code: 'XYZ' }), /\(XYZ\)/);
});

test('o codigo do produto nunca desliga a verificacao de TLS', () => {
    for (const f of ['sefin.js', 'nfse.js', 'servidor.js', 'certificado.js']) {
        const t = fs.readFileSync(path.join(__dirname, '..', 'servidor', f), 'utf8');
        assert.ok(!/rejectUnauthorized\s*:\s*false/.test(t), f);
        assert.ok(!/NODE_TLS_REJECT_UNAUTHORIZED/.test(t), f);
    }
});

// ---------- testar conexao ----------
test('testar-conexao: passos com o certificado, TLS e convenio do municipio', async () => {
    const A = await subir();
    try {
        const corpo = { ambiente: 'testes', municipioIbge: '4106902' };
        let t = await A.api('testar-conexao', Object.assign({ sha256: 'c'.repeat(64) }, corpo));
        assert.strictEqual(t.json.resultado, false);
        assert.strictEqual(t.json.precisaSenha, true);
        const sha = await A.certificado();
        t = await A.api('testar-conexao', Object.assign({ sha256: sha }, corpo));
        assert.strictEqual(t.json.resultado, true);
        assert.deepStrictEqual(t.json.passos.map(p => [p.id, p.ok]), [['certificado', true], ['tls', true], ['convenio', true]]);
        assert.match(t.json.passos[0].texto, /EMPRESA TESTE LTDA/);
        assert.ok(t.json.passos[2].detalhe.includes('ATIVO'));
        const reg = A.S.registros[0];
        assert.strictEqual(reg.caminho, '/API/SefinNacional/parametros_municipais/4106902/convenio');
        assert.match(reg.clienteCN, /EMPRESA TESTE LTDA/);
        // municipio sem parametros
        t = await A.api('testar-conexao', { sha256: sha, ambiente: 'testes', municipioIbge: '0000000' });
        assert.strictEqual(t.json.resultado, false);
        assert.strictEqual(t.json.passos[1].ok, true);
        assert.strictEqual(t.json.passos[2].ok, false);
        assert.match(t.json.passos[2].texto, /convênio/);
        assert.strictEqual((await A.api('testar-conexao', { sha256: sha, ambiente: 'testes', municipioIbge: '12' })).status, 400);
    } finally { await A.fechar(); }
});

// ---------- leitura da resposta ----------
const gz = x => zlib.gzipSync(Buffer.from(x, 'utf8')).toString('base64');
const NFSE = chave => '<NFSe xmlns="' + NS + '"><infNFSe Id="NFS' + chave + '"><nNFSe>77</nNFSe><DPS><infDPS Id="DPS' + '1'.repeat(42) + '"></infDPS></DPS></infNFSe></NFSe>';
const CH = '3'.repeat(50);
test('interpretarEmissao: campos em qualquer caixa e qualquer *XmlGZipB64', () => {
    const cenarios = [
        [201, { NfseXmlGZipB64: gz(NFSE(CH)) }],
        [200, { dados: { nfseXmlGZipB64: gz(NFSE(CH)) } }],
        [201, { ChaveAcesso: CH, outroXmlGZipB64: gz(NFSE(CH)) }],
    ];
    cenarios.forEach(([st, j]) => {
        const r = Sefin.interpretarEmissao(st, Buffer.from(JSON.stringify(j)));
        assert.strictEqual(r.resultado, 'autorizada', JSON.stringify(j));
        assert.strictEqual(r.chave, CH);
        assert.strictEqual(r.numero, '77');
    });
    const so = Sefin.interpretarEmissao(201, Buffer.from(JSON.stringify({ chaveAcesso: CH })));
    assert.deepStrictEqual([so.resultado, so.chave, so.precisaBuscar, so.xmlNfse], ['autorizada', CH, true, null]);
    // XML cru
    assert.strictEqual(Sefin.interpretarEmissao(200, Buffer.from(NFSE(CH))).resultado, 'autorizada');
    // erros: 400 com Erros/erros, Codigo/codigo; string solta
    assert.deepStrictEqual(Sefin.interpretarEmissao(400, Buffer.from(JSON.stringify({ Erros: [{ Codigo: 'E1', Descricao: 'a', Complemento: 'c' }] }))).erros, [{ codigo: 'E1', descricao: 'a', complemento: 'c' }]);
    assert.deepStrictEqual(Sefin.interpretarEmissao(400, Buffer.from(JSON.stringify({ erros: [{ codigo: 'E2', descricao: 'b' }, 'texto solto'] }))).erros,
        [{ codigo: 'E2', descricao: 'b', complemento: '' }, { codigo: '', descricao: 'texto solto', complemento: '' }]);
    // 400 sem corpo legivel, 415, 404, 429
    assert.match(Sefin.interpretarEmissao(400, Buffer.from('lixo')).mensagem, /HTTP 400/);
    assert.strictEqual(Sefin.interpretarEmissao(415, Buffer.from(JSON.stringify({ message: 'media type' }))).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(404, Buffer.alloc(0)).resultado, 'desconhecido');
    // incertos: 409, 408, 5xx, 201 ilegivel
    for (const st of [409, 408, 500, 502, 503]) assert.strictEqual(Sefin.interpretarEmissao(st, Buffer.alloc(0)).resultado, 'desconhecido', String(st));
    assert.strictEqual(Sefin.interpretarEmissao(201, Buffer.from('{}')).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(403, Buffer.alloc(0)).motivo, 'certificado');
});

// ---------- configuracao por variavel de ambiente ----------
test('configDoAmbiente: SEFIN_URL_TESTES, SEFIN_CA_ARQUIVO, pasta servidor/ca e tempo limite', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-ca-'));
    try {
        const pasta = path.join(tmp, 'ca');
        fs.mkdirSync(pasta);
        fs.writeFileSync(path.join(pasta, 'b.pem'), 'PEM-B');
        fs.writeFileSync(path.join(pasta, 'a.pem'), 'PEM-A');
        fs.writeFileSync(path.join(pasta, 'leia.txt'), 'nao e pem');
        const extra = path.join(tmp, 'extra.pem');
        fs.writeFileSync(extra, 'PEM-X');
        let c = Sefin.configDoAmbiente({ SEFIN_URL_TESTES: 'https://localhost:9999/', SEFIN_CA_ARQUIVO: extra, SEFIN_TIMEOUT_MS: '1500' }, pasta);
        assert.deepStrictEqual([c.urlTestes, c.cas, c.casTestes, c.timeoutMs], ['https://localhost:9999', ['PEM-A', 'PEM-B'], ['PEM-X'], 1500]);
        // SEFIN_CA_ARQUIVO so vale em Testes; servidor/ca vale nos dois
        const tem = (amb, pem) => Sefin.listaCas(c, amb).includes(pem);
        assert.ok(tem('testes', 'PEM-X') && !tem('producao', 'PEM-X'));
        assert.ok(tem('testes', 'PEM-A') && tem('producao', 'PEM-A'));
        // SEFIN_URL_TESTES precisa ser https
        for (const ruim of ['http://localhost:9999', 'localhost:9999', 'ftp://x', 'lixo']) assert.throws(() => Sefin.configDoAmbiente({ SEFIN_URL_TESTES: ruim }, pasta), /SEFIN_URL_TESTES precisa ser um endereco https/, ruim);
        c = Sefin.configDoAmbiente({}, path.join(tmp, 'nao-existe'));
        assert.deepStrictEqual([c.urlTestes, c.cas, c.casTestes, c.timeoutMs], ['', [], [], 60000]);
        assert.strictEqual(Sefin.baseUrl(c, 'testes'), 'https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional');
        assert.strictEqual(Sefin.baseUrl(c, 'testes', '/SefinNacional'), 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional');
        assert.strictEqual(Sefin.baseUrl(c, 'testes', '/outra'), 'https://sefin.producaorestrita.nfse.gov.br/API/SefinNacional');
        assert.strictEqual(Sefin.baseUrl(c, 'producao'), 'https://sefin.nfse.gov.br/SefinNacional');
        // o endereco de Testes por variavel nunca afeta a Producao
        assert.strictEqual(Sefin.baseUrl({ urlTestes: 'https://localhost:1' }, 'producao'), 'https://sefin.nfse.gov.br/SefinNacional');
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

// ---------- rodada 1 da revisao ----------
test('B1: autorizacao de Testes nunca responde um pedido de Producao com o mesmo Id (chaves por ambiente)', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        assert.strictEqual((await emitir(A, sha, 1)).json.resultado, 'autorizada');
        // mesmo Id em Producao: o servidor NAO devolve a nota de Testes (a DPS de Testes tem tpAmb=2, entao e recusada antes de enviar)
        const prod = await A.api('emitir', { sha256: sha, ambiente: 'producao', idDps: idDe(1), xml: dpsXml(1, { tpAmb: '1' }), pedido_id: 1 });
        assert.notStrictEqual(prod.json.jaAutorizada, true);
        assert.notStrictEqual(prod.json.resultado, 'autorizada');
        // consulta em Producao tambem nao herda a nota de Testes: o ambiente faz parte da chave (consulta de Testes ainda acha)
        assert.strictEqual((await consultar(A, sha, 1)).json.existe, true);
        assert.strictEqual(A.S.postsNfse(), 1);
    } finally { await A.fechar(); }
});

test('B1: incerto em Testes nao bloqueia o mesmo Id em outro ambiente (e vice-versa na chave)', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        A.S.modo = 'erro500';
        assert.strictEqual((await emitir(A, sha, 2)).json.resultado, 'desconhecido');
        assert.strictEqual((await emitir(A, sha, 2)).json.erro, 'consulta_pendente');
        const prod = await A.api('emitir', { sha256: sha, ambiente: 'producao', idDps: idDe(2), xml: dpsXml(2, { tpAmb: '1' }), pedido_id: 1 });
        assert.notStrictEqual(prod.json.erro, 'consulta_pendente');
    } finally { await A.fechar(); }
});

test('B3: so NFS-e explicita e autorizada; 202, 302, 409, 429, 5xx, 400 sem erros e 2xx sem nota viram desconhecido; 400/422 com erros e rejeitada', () => {
    const j = o => Buffer.from(JSON.stringify(o));
    for (const st of [202, 204, 302, 301, 409, 429, 500, 503]) {
        const r = Sefin.interpretarEmissao(st, j({ mensagem: 'x' }));
        assert.strictEqual(r.resultado, 'desconhecido', String(st));
    }
    assert.strictEqual(Sefin.interpretarEmissao(400, j({ message: 'Bad Request' })).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(400, Buffer.from('<html>')).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(404, Buffer.alloc(0)).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(200, j({})).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(202, j({ chaveAcesso: '1'.repeat(50) })).resultado, 'desconhecido');   // 202 nunca e autorizada
    const comErros = { erros: [{ Codigo: 'E1', Descricao: 'd' }] };
    assert.strictEqual(Sefin.interpretarEmissao(400, j(comErros)).resultado, 'rejeitada');
    assert.strictEqual(Sefin.interpretarEmissao(422, j(comErros)).resultado, 'rejeitada');
    assert.strictEqual(Sefin.interpretarEmissao(500, j(comErros)).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(200, j(comErros)).resultado, 'desconhecido');   // 200 com erros e sem nota
    assert.strictEqual(Sefin.interpretarEmissao(403, Buffer.alloc(0)).motivo, 'certificado');
    assert.strictEqual(Sefin.interpretarEmissao(201, j({ chaveAcesso: '1'.repeat(50) })).resultado, 'autorizada');
});

test('B3: ponta a ponta — 202/302/409/429 e 400 sem erros exigem consulta antes de reenviar', async () => {
    for (const modo of ['202', '302', '409', '429', '400-sem-erros']) {
        const A = await subir();
        try {
            const sha = await A.certificado();
            A.S.modo = modo;
            const r = await emitir(A, sha, 3);
            assert.strictEqual(r.json.resultado, 'desconhecido', modo);
            assert.strictEqual((await emitir(A, sha, 3)).json.erro, 'consulta_pendente', modo);
            assert.strictEqual(A.S.postsNfse(), 1, modo);
        } finally { await A.fechar(); }
    }
});

test('B7: prazo total — servidor que goteja bytes e cortado e vira desconhecido; B6: bomba de gzip nao estoura', async () => {
    const A = await subir({ timeoutMs: 20000, prazoMs: 700 });
    try {
        const sha = await A.certificado();
        A.S.modo = 'gotejar';
        const t0 = Date.now();
        const r = await emitir(A, sha, 4);
        assert.ok(Date.now() - t0 < 5000);
        assert.strictEqual(r.json.resultado, 'desconhecido');
        assert.match(r.json.mensagem, /prazo total/);
    } finally { await A.fechar(); }
    // gzip de 30 MB de zeros (~30 KB comprimidos) em campo *XmlGZipB64: ignorado, sem estourar
    const bomba = zlib.gzipSync(Buffer.alloc(30 * 1024 * 1024)).toString('base64');
    assert.strictEqual(Sefin.xmlDaResposta({ nfseXmlGZipB64: bomba }), null);
    assert.strictEqual(Sefin.interpretarEmissao(201, Buffer.from(JSON.stringify({ nfseXmlGZipB64: bomba }))).resultado, 'desconhecido');
});

test('B5: requisitar recusa endereco que nao e https sem marcar como enviado', async () => {
    await assert.rejects(Sefin.requisitar({ urlTestes: 'http://localhost:1' }, { chavePem: '', cadeiaPem: '' }, { ambiente: 'testes', metodo: 'GET', caminho: '/x' }),
        e => e.rede === true && e.enviou === false);
});

// ---------- rodada 2 da revisao ----------
test('R2.1: autorizada exige NFS-e (infNFSe Id=NFS+50 digitos) desta DPS; chave so do campo chaveAcesso', () => {
    const id = idDe(5);
    const dpsId = x => '<NFSe xmlns="' + NS + '"><infNFSe Id="NFS' + CH + '"><nNFSe>9</nNFSe>' + x + '</infNFSe></NFSe>';
    // falso positivo 1: chave em campo que apenas "contem chave" nao vale
    assert.strictEqual(Sefin.interpretarEmissao(201, Buffer.from(JSON.stringify({ chaveCliente: CH, chaveNFSe: CH, outraChave: CH })), id).resultado, 'desconhecido');
    // falso positivo 2: XML que nao e NFS-e (pagina de erro), XML de outra DPS, XML com Id sem 50 digitos
    assert.strictEqual(Sefin.interpretarEmissao(200, Buffer.from('<?xml version="1.0"?><erro>falha</erro>'), id).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(200, Buffer.from(dpsId('<DPS><infDPS Id="' + idDe(6) + '"></infDPS></DPS>')), id).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(200, Buffer.from('<NFSe><infNFSe Id="NFS123"></infNFSe></NFSe>'), id).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(200, Buffer.from(JSON.stringify({ nfseXmlGZipB64: gz('<erro/>') })), id).resultado, 'desconhecido');
    // verdadeiros
    const ok1 = Sefin.interpretarEmissao(200, Buffer.from(dpsId('<DPS><infDPS Id="' + id + '"></infDPS></DPS>')), id);
    assert.deepStrictEqual([ok1.resultado, ok1.chave, ok1.precisaBuscar], ['autorizada', CH, false]);
    assert.strictEqual(Sefin.interpretarEmissao(201, Buffer.from(JSON.stringify({ ChaveAcesso: CH })), id).precisaBuscar, true);
    // E4.3: o Id da DPS dentro da NFS-e e obrigatorio (sem ele nao valida, nem com chave igual)
    assert.strictEqual(Sefin.validarNfse(dpsId(''), id, CH), '');
    assert.strictEqual(Sefin.validarNfse(dpsId(''), id), '');
    assert.strictEqual(Sefin.validarNfse(dpsId(''), '', ''), '');
    const comDps = dpsId('<DPS><infDPS Id="' + id + '"></infDPS></DPS>');
    assert.strictEqual(Sefin.validarNfse(comDps, id, CH), CH);
    assert.strictEqual(Sefin.validarNfse(comDps, id), CH);
    assert.strictEqual(Sefin.validarNfse(comDps, id, '4'.repeat(50)), '');
    assert.strictEqual(Sefin.validarNfse(comDps, idDe(6)), '');
    // corpo 200 com NFS-e sem o Id da DPS: desconhecido (nao autorizada)
    assert.strictEqual(Sefin.interpretarEmissao(200, Buffer.from(dpsId('')), id).resultado, 'desconhecido');
});

test('R2.1: chave inventada (GET /nfse/{chave} 404) e NFS-e de outra DPS no corpo viram desconhecido e exigem consulta; nada vira autorizada', async () => {
    for (const modo of ['chave-fantasma', 'xml-outra-dps', 'xml-erro']) {
        const A = await subir();
        try {
            const sha = await A.certificado();
            A.S.modo = modo;
            const r = await emitir(A, sha, 7);
            assert.strictEqual(r.json.resultado, 'desconhecido', modo);
            assert.strictEqual((await emitir(A, sha, 7)).json.erro, 'consulta_pendente', modo);
            assert.strictEqual(A.S.postsNfse(), 1, modo);
        } finally { await A.fechar(); }
    }
});

test('R2.2/R3: DPS usada por outro pedido e recusada (numero_usado) so por quem enviou; a consulta nunca define posse nem devolve outroPedido', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        const a = await emitir(A, sha, 8, { pedido_id: 'A' });
        assert.strictEqual(a.json.resultado, 'autorizada');
        const b = await emitir(A, sha, 8, { pedido_id: 'B' });
        assert.deepStrictEqual([b.json.resultado, b.json.codigo, b.json.jaAutorizada], ['nao_enviada', 'numero_usado', undefined]);
        assert.match(b.json.mensagem, /Número da DPS já usado por outro pedido; tente de novo/);
        assert.strictEqual(b.json.chave, undefined);
        for (const p of ['A', 'B']) {
            const c = await consultar(A, sha, 8, { pedido_id: p });
            assert.strictEqual(c.json.outroPedido, undefined);
            assert.strictEqual(c.json.existe, true);
        }
        assert.strictEqual(A.S.postsNfse(), 1);
        assert.strictEqual((await emitir(A, sha, 8, { pedido_id: 'A' })).json.jaAutorizada, true);
        assert.strictEqual((await emitir(A, sha, 9, { pedido_id: 'B' })).json.resultado, 'autorizada');
        assert.strictEqual((await emitir(A, sha, 10, { pedido_id: '' })).status, 400);
        assert.strictEqual((await consultar(A, sha, 10, { pedido_id: '' })).status, 400);
    } finally { await A.fechar(); }
});

test('R3: reinicio do servidor entre envio e consulta — outro pedido consulta primeiro e nada muda; o remetente real acha a nota e nao reenvia', async () => {
    const S = await iniciarSefinFalsa();
    const cfg = { urlTestes: S.url, casTestes: [S.caPem], timeoutMs: 15000 };
    const novo = async () => { const srv = Servidor.criarServidor({ sefin: cfg }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const porta = srv.address().port; return { srv, porta, api: (rota, corpo) => postar(porta, rota, corpo) }; };
    const fechar = srv => new Promise(r => { srv.closeAllConnections && srv.closeAllConnections(); srv.close(r); });
    let s1 = await novo();
    let s2 = null;
    try {
        const pfx = pfxArq('teste-aes.pfx').toString('base64');
        const sha = (await s1.api('certificado', { pfxB64: pfx, senha: SENHA })).json.sha256;
        S.modo = 'queda-gerou';
        const base = { sha256: sha, ambiente: 'testes', idDps: idDe(21), xml: dpsXml(21) };
        assert.strictEqual((await s1.api('emitir', Object.assign({ pedido_id: 'REAL' }, base))).json.resultado, 'desconhecido');
        await fechar(s1.srv); s1 = null;                     // o servidor reinicia: a memoria some
        s2 = await novo();
        await s2.api('certificado', { pfxB64: pfx, senha: SENHA });
        const q = { sha256: sha, ambiente: 'testes', idDps: idDe(21) };
        // OUTRO pedido consulta primeiro: so fatos, sem posse e sem outroPedido
        const outro = (await s2.api('consultar-dps', Object.assign({ pedido_id: 'OUTRO' }, q))).json;
        assert.deepStrictEqual([outro.existe, outro.outroPedido], [true, undefined]);
        // o remetente real consulta depois: acha a MESMA nota, tambem sem outroPedido
        const real = (await s2.api('consultar-dps', Object.assign({ pedido_id: 'REAL' }, q))).json;
        assert.deepStrictEqual([real.existe, real.outroPedido, real.chave, real.xmlNfse.includes('<nNFSe>1</nNFSe>')], [true, undefined, outro.chave, true]);
        // nada foi reenviado
        assert.strictEqual(S.postsNfse(), 1);
        // e o OUTRO pedido nao ganhou a posse: o remetente real ainda pode "emitir" e recebe a propria nota, sem POST
        const rep = (await s2.api('emitir', Object.assign({ pedido_id: 'REAL' }, base))).json;
        assert.strictEqual(rep.jaAutorizada, true);
        assert.strictEqual(S.postsNfse(), 1);
    } finally { if (s1) await fechar(s1.srv); if (s2) await fechar(s2.srv); await S.fechar(); }
});

test('R3: existe sem XML baixavel nao vira cache autorizado (HEAD sozinho nao basta); reenvio continua bloqueado', async () => {
    const A = await subir({ fake: { semNfseGet: true } });
    try {
        const sha = await A.certificado();
        A.S.modo = 'queda-gerou';
        assert.strictEqual((await emitir(A, sha, 22)).json.resultado, 'desconhecido');
        const c = await consultar(A, sha, 22);
        assert.strictEqual(c.json.existe, true);
        assert.strictEqual(c.json.xmlNfse, null);
        assert.match(c.json.mensagem, /Não reenvie/);
        A.S.modo = 'autorizada';
        const e = await emitir(A, sha, 22);
        assert.strictEqual(e.json.erro, 'consulta_pendente');   // continua bloqueado
        assert.strictEqual(A.S.postsNfse(), 1);
    } finally { await A.fechar(); }
});

test('R3: rejeitada ou nao_enviada libera a posse: outro pedido pode usar o numero; autorizada/desconhecido mantem', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        A.S.modo = 'rejeitada';
        assert.strictEqual((await emitir(A, sha, 23, { pedido_id: 'A' })).json.resultado, 'rejeitada');
        A.S.modo = 'autorizada';
        const b = await emitir(A, sha, 23, { pedido_id: 'B' });             // posse liberada: nao e numero_usado
        assert.strictEqual(b.json.resultado, 'autorizada');
        // desconhecido mantem a posse
        A.S.modo = 'erro500';
        assert.strictEqual((await emitir(A, sha, 24, { pedido_id: 'A' })).json.resultado, 'desconhecido');
        assert.strictEqual((await emitir(A, sha, 24, { pedido_id: 'B' })).json.codigo, 'numero_usado');
        // 400 antes de enviar (DPS invalida) tambem libera
        const ruim = await A.api('emitir', { sha256: sha, ambiente: 'producao', idDps: idDe(25), xml: dpsXml(25), pedido_id: 'A' });
        assert.strictEqual(ruim.status, 400);
        A.S.modo = 'autorizada';
        assert.strictEqual((await emitir(A, sha, 25, { pedido_id: 'B' })).json.resultado, 'autorizada');
    } finally { await A.fechar(); }
});

test('R2.3: 401 vira desconhecido (consulta antes de reenviar); 403 continua certificado recusado', async () => {
    assert.strictEqual(Sefin.interpretarEmissao(401, Buffer.alloc(0)).resultado, 'desconhecido');
    assert.strictEqual(Sefin.interpretarEmissao(403, Buffer.alloc(0)).resultado, 'rejeitada');
});


// ---------- diagnostico (entrega 5a) ----------
const lerLog = pasta => fs.readdirSync(pasta).filter(n => /^nfse-\d{4}-\d{2}-\d{2}(-\d+)?\.log$/.test(n)).map(n => fs.readFileSync(path.join(pasta, n), 'utf8')).join('');

test('diagnostico: depois de certificado, emissao, rejeicao, consulta e teste, NADA (arquivo, buffer, janela, rota) tem a senha, a chave privada ou o .pfx', async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-diag-'));
    const linhas = [];
    const A = await subir({ diagnostico: { pasta, console: l => linhas.push(l) } });
    try {
        const pfxB64 = pfxArq('teste-aes.pfx').toString('base64');
        const sha = await A.certificado();
        A.S.modo = 'rejeitada';
        const rej = await emitir(A, sha, 31);
        assert.strictEqual(rej.json.resultado, 'rejeitada');
        A.S.modo = 'autorizada';
        const aut = await emitir(A, sha, 31);
        assert.strictEqual(aut.json.resultado, 'autorizada');
        assert.strictEqual((await consultar(A, sha, 32)).json.existe, false);
        assert.strictEqual((await A.api('testar-conexao', { sha256: sha, ambiente: 'testes', municipioIbge: '4106902' })).json.resultado, true);
        // senha errada tambem passa pelo registro
        await A.api('certificado', { pfxB64, senha: 'errada-QqQ-77' });
        const rota = await A.api('diagnostico', { limite: 500 });
        assert.strictEqual(rota.status, 200);
        assert.strictEqual(rota.json.ok, true);

        const arquivo = lerLog(pasta), buffer = JSON.stringify(rota.json), janela = linhas.join('\n');
        assert.ok(arquivo.length > 0 && buffer.length > 0 && janela.length > 0);
        [['arquivo', arquivo], ['buffer', buffer], ['janela', janela], ['rota', rota.texto]].forEach(([nome, txt]) => {
            ['teste123', 'errada-QqQ-77', 'PRIVATE KEY', pfxB64.slice(0, 120), pfxB64.slice(-120)].forEach(s => assert.ok(!txt.includes(s), nome + ' contem ' + s.slice(0, 20)));
        });
        // o log tem o XML da DPS assinada, o status HTTP, os erros da rejeicao e o certificado (so dados publicos)
        const ev = arquivo.trim().split('\n').map(l => JSON.parse(l));
        const tipos = ev.map(e => e.tipo);
        ['certificado', 'dps_assinada', 'envio_inicio', 'tls', 'http_resposta', 'emissao_resultado', 'consulta_resultado', 'testar_passo', 'testar_conexao'].forEach(t => assert.ok(tipos.includes(t), t));
        const dps = ev.find(e => e.tipo === 'dps_assinada');
        assert.ok(dps.xml.includes('<Signature') && dps.xml.includes('<infDPS Id="' + idDe(31) + '"'));
        assert.strictEqual(dps.algoritmo, 'sha1');
        assert.strictEqual(dps.idDps, idDe(31));
        const ini = ev.find(e => e.tipo === 'envio_inicio');
        assert.strictEqual(ini.metodo, 'POST');
        assert.ok(ini.url.endsWith('/API/SefinNacional/nfse'), ini.url);
        assert.strictEqual(ini.caminhoTestes, '/API/SefinNacional');
        assert.strictEqual(ini.ambiente, 'testes');
        assert.ok(ini.tamanhoXml > 100);
        const tls = ev.find(e => e.tipo === 'tls');
        assert.strictEqual(tls.ok, true);
        assert.ok(tls.servidorEmissor || tls.servidorAssunto, 'emissor/assunto do certificado do servidor');
        assert.match(tls.protocolo, /TLS/);
        const h400 = ev.find(e => e.tipo === 'http_resposta' && e.status === 400);
        assert.ok(h400 && h400.contentType && h400.cabecalhos['content-type'], 'resposta 400 com cabecalhos');
        assert.ok(JSON.stringify(h400.corpo).includes('E0600'));
        const res = ev.filter(e => e.tipo === 'emissao_resultado');
        assert.strictEqual(res[0].resultado, 'rejeitada');
        assert.strictEqual(res[0].httpStatus, 400);
        assert.strictEqual(res[0].erros[0].codigo, 'E0600');
        assert.strictEqual(res[0].pedido_id, '1');
        assert.ok(Number.isFinite(res[0].ms));
        assert.strictEqual(res[1].resultado, 'autorizada');
        assert.match(res[1].chave, /^\d{50}$/);
        const okCert = ev.find(e => e.tipo === 'certificado' && e.ok);
        assert.match(okCert.titular, /EMPRESA TESTE LTDA/);
        assert.strictEqual(okCert.cnpj, CNPJ);
        assert.ok(okCert.validoAte);
        const falhaCert = ev.find(e => e.tipo === 'certificado' && !e.ok);
        assert.strictEqual(falhaCert.erro, 'senha');
        // resposta de sucesso: XML da NFS-e descompactado tambem no registro, base64 nao
        const h201 = ev.find(e => e.tipo === 'http_resposta' && e.status === 201);
        assert.ok(h201.xmlDescompactado.includes('<infNFSe Id="NFS'));
        assert.ok(!/GZipB64"?:\s*"[A-Za-z0-9+/=]{60,}/.test(arquivo));
        // janela preta: uma linha curta em portugues por evento
        assert.ok(janela.split('\n').every(l => /^\[NFS-e \d\d:\d\d:\d\d\] /.test(l)));
        assert.match(janela, /Envio DPS\d{3}…0031 → HTTP 400 em \d+ ms: rejeitada: E0600 Aliquota do ISSQN/);
        assert.match(janela, /Envio DPS\d{3}…0031 → HTTP 201 em \d+ ms: autorizada/);
        assert.match(janela, /Conexão segura ok com/);
        assert.match(janela, /Certificado carregado: EMPRESA TESTE LTDA/);
        assert.match(janela, /Certificado NÃO carregado: senha/);
        assert.match(janela, /Testar conexão funcionou/);
        // o buffer devolvido pela rota e o mesmo que o arquivo, ja limpo
        assert.strictEqual(rota.json.eventos.length, ev.length);
        assert.ok(rota.json.servidor.pastaLogs === pasta && rota.json.servidor.node);
    } finally { await A.fechar(); }
});

test('diagnostico: falha de TLS (raiz desconhecida) e excecao interna deixam evento com codigo e pilha', async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-diag-'));
    const A = await subir({ semCa: true, diagnostico: { pasta, console: false } });
    try {
        const sha = await A.certificado();
        await emitir(A, sha, 33);
        const ev = (await A.api('diagnostico', { limite: 100 })).json.eventos;
        const tls = ev.find(e => e.tipo === 'tls');
        assert.strictEqual(tls.ok, false);
        assert.ok(['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(tls.codigo), tls.codigo);
        const erro = ev.find(e => e.tipo === 'http_erro');
        assert.strictEqual(erro.enviou, false);
        assert.strictEqual(ev.find(e => e.tipo === 'emissao_resultado').resultado, 'nao_enviada');
        assert.ok(!ev.some(e => e.tipo === 'http_resposta'));
    } finally { await A.fechar(); }
    // excecao inesperada: o envio quebra por dentro -> evento 'excecao' com a pilha; a resposta nao traz detalhes
    const linhas = [];
    const B = await subir({ diagnostico: { pasta, console: l => linhas.push(l) } });
    try {
        const sha = await B.certificado();
        const orig = Sefin.interpretarEmissao;
        Sefin.interpretarEmissao = () => { throw new TypeError('boom interno'); };
        let r;
        try { r = await emitir(B, sha, 34); } finally { Sefin.interpretarEmissao = orig; }
        assert.strictEqual(r.json.erro, 'interno');
        assert.ok(!r.texto.includes('boom'));
        const ex = (await B.api('diagnostico', { limite: 50 })).json.eventos.find(e => e.tipo === 'excecao');
        assert.ok(ex && ex.mensagem === 'boom interno' && /TypeError/.test(ex.stack) && ex.onde === 'rota emitir');
        assert.match(linhas.join('\n'), /ERRO inesperado: boom interno/);
    } finally { await B.fechar(); }
});

test('diagnostico: a rota segue as mesmas protecoes da API (POST, JSON, X-SCTech, origem); limite e limpar', async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-diag-'));
    const A = await subir({ diagnostico: { pasta, console: false } });
    try {
        assert.strictEqual((await A.api('diagnostico', {}, { metodo: 'GET' })).status, 405);
        assert.strictEqual((await A.api('diagnostico', {}, { headers: { 'X-SCTech': null } })).status, 403);
        assert.strictEqual((await A.api('diagnostico', {}, { headers: { Origin: 'http://evil.example' } })).status, 403);
        assert.strictEqual((await A.api('diagnostico', {}, { headers: { Host: 'evil.example' } })).status, 403);
        assert.strictEqual((await A.api('diagnostico', {}, { headers: { 'Content-Type': 'text/plain' } })).status, 415);
        assert.strictEqual((await A.api('diagnostico', {}, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
        assert.strictEqual((await A.api('diagnostico', {}, { bruto: '{' })).status, 400);
        assert.strictEqual(A.srv.diag.total(), 0);   // recusas nao viram eventos nem tocam a Receita
        await A.certificado(); await A.certificado();
        let r = await A.api('diagnostico', { limite: 1 });
        assert.strictEqual(r.json.eventos.length, 1);
        r = await A.api('diagnostico', {});
        assert.strictEqual(r.json.eventos.length, 2);
        r = await A.api('diagnostico', { limpar: true });
        assert.strictEqual(r.json.eventos.length, 0);
        assert.ok(lerLog(pasta).length > 0, 'limpar esvazia so a memoria; os arquivos ficam');
        assert.strictEqual(A.S.registros.length, 0);
    } finally { await A.fechar(); }
});

test('diagnostico: buffer guarda so os ultimos 500 eventos; pasta de logs nao e servida; falha ao gravar arquivo e silenciosa', async () => {
    const { criarDiagnostico } = require('../servidor/diagnostico.js');
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-diag-'));
    const logs = path.join(pasta, 'nova', 'logs');
    const d = criarDiagnostico({ pasta: logs, console: false });
    for (let i = 0; i < 520; i++) d.registrar('x', { i });
    assert.strictEqual(d.total(), 500);
    assert.strictEqual(d.ultimos(1000)[0].i, 20);
    assert.strictEqual(d.ultimos(3).map(e => e.i).join(), '517,518,519');
    assert.strictEqual(fs.readdirSync(logs).length, 1);   // pasta criada sozinha
    assert.strictEqual(fs.readFileSync(path.join(logs, fs.readdirSync(logs)[0]), 'utf8').trim().split('\n').length, 520);
    // arquivo no lugar da pasta: nao pode derrubar nem lancar
    const arq = path.join(pasta, 'arquivo.txt'); fs.writeFileSync(arq, 'x');
    const avisos = [];
    const d2 = criarDiagnostico({ pasta: path.join(arq, 'dentro'), console: l => avisos.push(l) });
    assert.doesNotThrow(() => { d2.registrar('a', {}); d2.registrar('b', {}); });
    assert.strictEqual(d2.total(), 2);
    assert.strictEqual(avisos.filter(l => /não foi possível gravar o arquivo/.test(l)).length, 1);
    // o servidor estatico nunca serve servidor/ nem servidor/logs
    const A = await subir({ diagnostico: { pasta, console: false } });
    try {
        for (const caminho of ['/servidor/logs/nfse-2026-12-01.log', '/servidor/diagnostico.js', '/servidor/logs/', '/js/../servidor/logs/x.log']) {
            const r = await new Promise(res => http.get({ host: '127.0.0.1', port: A.porta, path: caminho }, x => { x.resume(); res(x.statusCode); }));
            assert.strictEqual(r, 404, caminho);
        }
    } finally { await A.fechar(); }
    assert.match(fs.readFileSync(path.join(Servidor.RAIZ, '.gitignore'), 'utf8'), /^servidor\/logs\/\s*$/m);
});


test('diagnostico (rodada 1): arquivo diario passa de 10 MB para nfse-AAAA-MM-DD-2.log sem perder evento nem lancar; segredos em texto livre somem do arquivo', () => {
    const { criarDiagnostico } = require('../servidor/diagnostico.js');
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-diag-'));
    const d = criarDiagnostico({ pasta, console: false, maxBytes: 2000 });
    for (let i = 0; i < 30; i++) d.registrar('x', { i, texto: 'linha ' + 'abcd '.repeat(20) });
    const nomes = fs.readdirSync(pasta).sort();
    assert.ok(nomes.length >= 3, nomes.join());
    assert.ok(nomes.some(n => /^nfse-\d{4}-\d{2}-\d{2}\.log$/.test(n)) && nomes.some(n => /-2\.log$/.test(n)));
    nomes.forEach(n => assert.ok(fs.statSync(path.join(pasta, n)).size <= 2000 + 400, n));   // so a 1a linha de um arquivo pode passar
    const linhas = nomes.map(n => fs.readFileSync(path.join(pasta, n), 'utf8')).join('').trim().split('\n');
    assert.strictEqual(linhas.length, 30);
    // a mensagem de uma excecao que cite o corpo do pedido (JSON ja serializado) nao leva a senha para o arquivo
    d.registrar('excecao', { mensagem: 'Unexpected token em {"pfxB64":"AAAA","senha":"Sup3r-S3nha-9"} e ?password=Sup3r-S3nha-9' });
    const tudo = fs.readdirSync(pasta).map(n => fs.readFileSync(path.join(pasta, n), 'utf8')).join('');
    assert.ok(!tudo.includes('Sup3r-S3nha-9'));
});

test('diagnostico (rodada 2): no pedido /certificado, o registrador troca a senha EXATA (crua, escapada em JSON, codificada em URL) e o inicio do .pfx — mesmo numa excecao', async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'sctech-diag-'));
    const linhas = [];
    const A = await subir({ diagnostico: { pasta, console: l => linhas.push(l) } });
    const Cert = require('../servidor/certificado.js');
    const orig = Cert.abrir;
    const senha = 'Xy7Qr2 "Lm"é/9';   // nada que as regras genericas reconhecam
    const pfxB64 = pfxArq('teste-aes.pfx').toString('base64');
    try {
        Cert.abrir = (pfx, sen) => { throw new Error('falhou ao abrir com [' + sen + '] json=' + JSON.stringify(sen).slice(1, -1) + ' url=' + encodeURIComponent(sen) + ' pfx=' + pfxB64.slice(0, 64) + '...'); };
        const r = await A.api('certificado', { pfxB64, senha });
        assert.strictEqual(r.json.erro, 'interno');
        assert.ok(!r.texto.includes('Xy7Qr2'));
        const buffer = JSON.stringify((await A.api('diagnostico', { limite: 50 })).json);
        const arquivo = fs.readdirSync(pasta).map(n => fs.readFileSync(path.join(pasta, n), 'utf8')).join('');
        [buffer, arquivo, linhas.join('\n')].forEach(txt => {
            ['Xy7Qr2', encodeURIComponent(senha), JSON.stringify(senha).slice(1, -1), pfxB64.slice(0, 64)].forEach(x => assert.ok(!txt.includes(x), x));
        });
        assert.match(arquivo, /"tipo":"excecao"/);
        assert.match(arquivo, /falhou ao abrir com \[\[removido\]\]/);
    } finally { Cert.abrir = orig; await A.fechar(); }
});

// ---------- CNPJ alfanumerico: DPS x certificado pelo CnpjCore ----------
const { gerarPfxAlfa } = require('./pfx-alfa-ajuda.js');
const CNPJ_ALFA = '12ABC34501DE35';
// O servidor aceita o Id da DPS no formato do cliente (DPS + 8 digitos + 14 caracteres do CNPJ, com letras + 20 digitos).
// Que a NFS-e Nacional real aceite letras no Id e NAO CONFIRMADO (pendencia): aqui so se prova que o servidor local nao barra.
async function certAlfaNfse(A) {
    const pfx = gerarPfxAlfa({ cnpj: CNPJ_ALFA, senha: SENHA });
    const r = await postar(A.porta, 'certificado', { pfxB64: pfx.toString('base64'), senha: SENHA });
    assert.strictEqual(r.json.ok, true, r.texto);
    return r.json.sha256;
}
test('emitir: DPS com Id e <prest><CNPJ> com letras x certificado com letras -> passa o Id, a conferencia e a validacao da nota (autorizada)', async () => {
    const A = await subir();
    try {
        const sha = await certAlfaNfse(A);
        const id = idDe(7, CNPJ_ALFA);
        assert.match(id, /^DPS\d{8}[0-9A-Z]{14}\d{20}$/);
        assert.ok(id.includes(CNPJ_ALFA));
        const r = await A.api('emitir', { sha256: sha, ambiente: 'testes', idDps: id, xml: dpsXml(7, { cnpj: CNPJ_ALFA }), pedido_id: 1 });
        assert.strictEqual(r.status, 200, r.texto);
        assert.strictEqual(r.json.resultado, 'autorizada', r.texto);
        assert.strictEqual(A.S.postsNfse(), 1);
        // minuscula e mascara no <prest> tambem nao bloqueiam a conferencia do CNPJ
        for (const [n, forma] of [[8, '12abc34501de35'], [9, '12.ABC.345/01DE-35']]) {
            const x2 = dpsXml(n, { cnpj: CNPJ_ALFA }).replace('<prest><CNPJ>' + CNPJ_ALFA + '</CNPJ>', '<prest><CNPJ>' + forma + '</CNPJ>');
            const r2 = await A.api('emitir', { sha256: sha, ambiente: 'testes', idDps: idDe(n, CNPJ_ALFA), xml: x2, pedido_id: n });
            assert.ok(!/CNPJ do certificado/.test(r2.json.mensagem || ''), forma + ' ' + r2.texto);
        }
    } finally { await A.fechar(); }
});
test('emitir: DPS com letras x certificado numerico -> mensagem de sempre; Id so numerico continua funcionando', async () => {
    const A = await subir();
    try {
        const sha = await A.certificado();
        const r = await A.api('emitir', { sha256: sha, ambiente: 'testes', idDps: idDe(9, CNPJ_ALFA), xml: dpsXml(9, { cnpj: CNPJ_ALFA }), pedido_id: 3 });
        assert.strictEqual(r.status, 400, r.texto);
        assert.strictEqual(r.json.erro, 'dps_invalida');
        assert.strictEqual(r.json.mensagem, 'O CNPJ do certificado digital (' + CNPJ + ') é diferente do CNPJ da empresa na nota (' + CNPJ_ALFA + '). A Receita exige o certificado do emitente.');
        const ok = await emitir(A, sha, 10);   // Id numerico de sempre
        assert.strictEqual(ok.json.resultado, 'autorizada', ok.texto);
        // Id fora do formato (letra fora do trecho do CNPJ) segue recusado
        const ruim = await A.api('emitir', { sha256: sha, ambiente: 'testes', idDps: idDe(11).replace('DPS4106902', 'DPSA106902'), xml: dpsXml(11), pedido_id: 4 });
        assert.strictEqual(ruim.json.erro, 'idDps');
    } finally { await A.fechar(); }
});

// ---------- cancelamento da NFS-e (evento 101101) ----------
const NfseCancelCore = require('../js/nfse-cancel-core.js');
const pedReg = (chave, o) => NfseCancelCore.montarPedidoCancelamento(Object.assign({ chave, cnpj: CNPJ, ambiente: 'testes', cMotivo: '1', xMotivo: 'Valor do serviço digitado errado', agora: new Date() }, o)).xml;
const corpoCancel = (sha, chave, o) => Object.assign({ sha256: sha, ambiente: 'testes', chave, pedido_id: '26401', xml: pedReg(chave), assinatura: 'sha1' }, o || {});
const emitirNota = async (A, sha, n) => { const r = await emitir(A, sha, n); assert.strictEqual(r.json.resultado, 'autorizada', r.texto); return { chave: r.json.chave }; };
const consultarEv = (A, sha, chave) => A.api('consultar-eventos', { sha256: sha, ambiente: 'testes', chave, pedido_id: '26401' });
const eventosPost = A => A.S.registros.filter(x => x.metodo === 'POST' && /\/eventos$/.test(x.caminho));

test('cancelar: assina o pedido com o A1 (Reference #PRE…), envia à Sefin falsa e devolve a NFS-e cancelada com o XML do evento', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 1);
        const r = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([r.status, r.json.ok, r.json.resultado], [200, true, 'cancelada'], r.texto);
        assert.ok(r.json.xmlEvento.includes('<chNFSe>' + chave + '</chNFSe>') && r.json.dh);
        assert.deepStrictEqual([A.S.ultimoPedReg.verificacao.ok, A.S.ultimoPedReg.certConfere, A.S.postsEvento[chave]], [true, true, 1]);
        assert.ok(A.S.ultimoPedReg.xmlAssinado.includes('<Reference URI="#PRE' + chave + '101101">'));
        assert.deepStrictEqual(eventosPost(A).map(x => x.clienteCN).length, 1);
        assert.ok(eventosPost(A)[0].clienteCN);
    } finally { await A.fechar(); }
});

test('cancelar: reenviar depois de cancelada não vai à Receita (jaCancelada) — clique duplo/duas abas', async () => {
    const A = await subir({ fake: {} }); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 2);
        const [a, b] = await Promise.all([A.api('cancelar', corpoCancel(sha, chave)), A.api('cancelar', corpoCancel(sha, chave))]);
        const ordem = [a, b].sort((x, y) => x.status - y.status);
        assert.deepStrictEqual([ordem[0].status, ordem[0].json.resultado], [200, 'cancelada']);
        assert.deepStrictEqual([ordem[1].status, ordem[1].json.erro], [409, 'em_andamento']);
        const c = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([c.status, c.json.ok, c.json.resultado, c.json.jaCancelada], [200, true, 'cancelada', true]);
        assert.ok(c.json.xmlEvento.includes(chave));
        assert.strictEqual(A.S.postsEvento[chave], 1);
    } finally { await A.fechar(); }
});

test('cancelar: recusas locais não enviam nada (pedido de outro CNPJ, Id sem 101101, tpAmb diferente do ambiente, versão antiga, XSD)', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 3);
        const outro = await A.api('cancelar', corpoCancel(sha, chave, { xml: pedReg(chave, { cnpj: '99999999000199' }) }));
        assert.deepStrictEqual([outro.status, outro.json.erro], [400, 'pedido_invalido']);
        assert.ok(outro.json.mensagem.includes('CNPJ do certificado'), outro.json.mensagem);
        const idRuim = await A.api('cancelar', corpoCancel(sha, chave, { xml: pedReg(chave).replace('101101"', '101101001"') }));
        assert.deepStrictEqual([idRuim.status, idRuim.json.erro], [400, 'xml_invalido'], idRuim.texto);
        assert.ok(idRuim.json.mensagem.includes('Esquema oficial'), idRuim.json.mensagem);
        const prod = await A.api('cancelar', corpoCancel(sha, chave, { ambiente: 'producao' }));   // pedido tem tpAmb 2
        assert.deepStrictEqual([prod.status, prod.json.erro], [400, 'pedido_invalido']);
        assert.ok(prod.json.mensagem.includes('ambiente'));
        const velha = await A.api('cancelar', corpoCancel(sha, chave, { xml: pedReg(chave).replace('versao="1.02"', 'versao="1.01"') }));
        assert.deepStrictEqual([velha.status, velha.json.erro], [400, 'xml_invalido']);
        assert.ok(velha.json.mensagem.includes('desatualizada'));
        const semMotivo = await A.api('cancelar', corpoCancel(sha, chave, { xml: pedReg(chave).replace(/<xMotivo>[^<]*<\/xMotivo>/, '') }));
        assert.deepStrictEqual([semMotivo.status, semMotivo.json.erro], [400, 'xml_invalido']);
        assert.ok(semMotivo.json.mensagem.includes('Esquema oficial'));
        const semId = await A.api('cancelar', corpoCancel(sha, chave, { pedido_id: '' }));
        assert.deepStrictEqual([semId.status, semId.json.erro], [400, 'pedido_id']);
        const semXml = await A.api('cancelar', corpoCancel(sha, chave, { xml: '' }));
        assert.deepStrictEqual([semXml.status, semXml.json.erro], [400, 'xml']);
        assert.deepStrictEqual(A.S.postsEvento, {});
        assert.strictEqual(eventosPost(A).length, 0);
    } finally { await A.fechar(); }
});

test('cancelar: rejeições da Receita voltam como rejeitada com código e descrição (E0822, E0827)', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 4);
        for (const cod of ['E0822', 'E0827']) {
            A.S.modoEvento = cod;
            const r = await A.api('cancelar', corpoCancel(sha, chave));
            assert.deepStrictEqual([r.status, r.json.ok, r.json.resultado, r.json.erros[0].codigo], [200, true, 'rejeitada', cod], r.texto);
            assert.ok(r.json.erros[0].descricao);
        }
        assert.strictEqual(A.S.postsEvento[chave], 2);
        A.S.modoEvento = 'aceita';   // a rejeição liberou: o mesmo pedido ainda pode ser enviado
        const ok2 = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([ok2.json.resultado, ok2.json.jaCancelada], ['cancelada', undefined], ok2.texto);
        assert.strictEqual(A.S.postsEvento[chave], 3);
    } finally { await A.fechar(); }
});

test('cancelar: queda depois de a Receita registrar = desconhecido; reenviar dá 409 consulta_pendente; consultar-eventos acha o 101101 e libera', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 5);
        A.S.modoEvento = 'queda-gerou';
        const r = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([r.status, r.json.ok, r.json.resultado], [200, true, 'desconhecido'], r.texto);
        const de = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([de.status, de.json.erro], [409, 'consulta_pendente']);
        assert.strictEqual(A.S.postsEvento[chave], 1);
        const c = await consultarEv(A, sha, chave);
        assert.deepStrictEqual([c.status, c.json.ok, c.json.existe, c.json.tipo], [200, true, true, '101101'], c.texto);
        assert.ok(c.json.xmlEvento.includes('<chNFSe>' + chave + '</chNFSe>'));
        const ja = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([ja.json.resultado, ja.json.jaCancelada], ['cancelada', true], ja.texto);
        assert.strictEqual(A.S.postsEvento[chave], 1);
    } finally { await A.fechar(); }
});

test('cancelar: queda sem a Receita registrar = desconhecido; consultar-eventos devolve existe:false e o reenvio fica liberado', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 6);
        A.S.modoEvento = 'queda-nao-gerou';
        assert.strictEqual((await A.api('cancelar', corpoCancel(sha, chave))).json.resultado, 'desconhecido');
        assert.strictEqual((await A.api('cancelar', corpoCancel(sha, chave))).json.erro, 'consulta_pendente');
        const c = await consultarEv(A, sha, chave);
        assert.deepStrictEqual([c.status, c.json.ok, c.json.existe], [200, true, false], c.texto);
        A.S.modoEvento = 'aceita';
        const r = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([r.json.resultado, r.json.jaCancelada], ['cancelada', undefined], r.texto);
        assert.strictEqual(A.S.postsEvento[chave], 2);
    } finally { await A.fechar(); }
});

test('cancelar: resposta de sucesso sem o XML do evento = desconhecido e nada é reenviado; erro 500 também; sem XML na consulta mantém o bloqueio', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 7);
        A.S.modoEvento = 'sem-xml';
        const r = await A.api('cancelar', corpoCancel(sha, chave));
        assert.strictEqual(r.json.resultado, 'desconhecido');
        // a falsa devolve o XML na consulta: cache e libera
        const c = await consultarEv(A, sha, chave);
        assert.strictEqual(c.json.existe, true);
        assert.strictEqual((await A.api('cancelar', corpoCancel(sha, chave))).json.jaCancelada, true);
        const { chave: c2 } = await emitirNota(A, sha, 8);
        A.S.modoEvento = 'erro500';
        assert.strictEqual((await A.api('cancelar', corpoCancel(sha, c2))).json.resultado, 'desconhecido');
        assert.strictEqual((await A.api('cancelar', corpoCancel(sha, c2))).json.erro, 'consulta_pendente');
        // lista com 101101 sem XML legível: existe true, mas o bloqueio continua
        const resp = Sefin.interpretarConsultaEventos({ status: 200, corpo: Buffer.from(JSON.stringify({ eventos: [{ tipoEvento: '101101', nSeqEvento: 1 }] })) }, c2);
        assert.deepStrictEqual(resp, { existe: true, tipo: '101101', xmlEvento: null, dh: '' });
    } finally { await A.fechar(); }
});

test('cancelar: E0840 (já existe evento) é rejeitada com E0840 e consultar-eventos mostra o evento existente', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 9);
        // o evento ja existe na Receita (feito fora do SCTech)
        A.S.eventos.set(chave, [{ tipo: '101101', dh: '2026-12-20T09:00:00-03:00', xml: '<evento xmlns="' + NS + '"><infEvento><nSeqEvento>1</nSeqEvento><dhProc>2026-12-20T09:00:00-03:00</dhProc><pedRegEvento><infPedReg><chNFSe>' + chave + '</chNFSe><e101101/></infPedReg></pedRegEvento></infEvento></evento>' }]);
        const r = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([r.json.resultado, r.json.erros[0].codigo], ['rejeitada', 'E0840'], r.texto);
        // E0840 deixa o reenvio bloqueado ate consultar os eventos (nunca reenvia por conta propria)
        const de = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([de.status, de.json.erro], [409, 'consulta_pendente']);
        assert.strictEqual(A.S.postsEvento[chave], 1);
        const c = await consultarEv(A, sha, chave);
        assert.deepStrictEqual([c.json.existe, c.json.tipo, c.json.dh], [true, '101101', '2026-12-20T09:00:00-03:00'], c.texto);
        const c2 = await consultarEv(A, sha, chave);
        assert.strictEqual(c2.json.existe, true);
        const ja = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([ja.json.resultado, ja.json.jaCancelada], ['cancelada', true], ja.texto);
        assert.strictEqual(A.S.postsEvento[chave], 1);
    } finally { await A.fechar(); }
});

test('cancelar: chave desconhecida na Receita (404 E1831) não é rejeição de negócio: desconhecido, e a consulta de eventos libera', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const chave = '4'.repeat(50);
        const r = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([r.json.resultado, r.json.erros[0].codigo], ['desconhecido', 'E1831'], r.texto);
        assert.strictEqual((await consultarEv(A, sha, chave)).json.existe, false);
    } finally { await A.fechar(); }
});

test('cancelar e consultar-eventos: sem a senha do certificado = 409 certificado_nao_carregado; chave inválida = 400 chave; nada vai à Receita', async () => {
    const A = await subir(); try {
        const chave = '4'.repeat(50); const sha = 'a'.repeat(64);
        const a = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([a.status, a.json.erro], [409, 'certificado_nao_carregado']);
        const b = await consultarEv(A, sha, chave);
        assert.deepStrictEqual([b.status, b.json.erro], [409, 'certificado_nao_carregado']);
        const c = await A.api('cancelar', corpoCancel(sha, 'abc'));
        assert.deepStrictEqual([c.status, c.json.erro], [400, 'chave']);
        const d = await consultarEv(A, sha, '123');
        assert.deepStrictEqual([d.status, d.json.erro], [400, 'chave']);
        assert.deepStrictEqual([(await A.api('cancelar', corpoCancel(sha, chave, { ambiente: 'x' }))).json.erro, (await consultarEv(A, sha, chave, { pedido_id: '' })).json.erro], ['ambiente', 'certificado_nao_carregado']);
        assert.strictEqual(A.S.registros.length, 0);
    } finally { await A.fechar(); }
});

test('cancelar: o diagnóstico registra o pedido assinado e o resultado, sem senha nem arquivo do certificado', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 10);
        assert.strictEqual((await A.api('cancelar', corpoCancel(sha, chave))).json.resultado, 'cancelada');
        await consultarEv(A, sha, chave);
        const rota = await A.api('diagnostico', { limite: 500 });
        const ev = rota.json.eventos;
        const ped = ev.find(e => e.tipo === 'pedido_evento_assinado');
        assert.ok(ped && ped.xml.includes('<Signature') && ped.xml.includes('<infPedReg Id="PRE' + chave + '101101"'));
        const res = ev.find(e => e.tipo === 'cancelamento_resultado');
        assert.deepStrictEqual([res.resultado, res.chave], ['cancelada', chave]);
        assert.ok(ev.some(e => e.tipo === 'consulta_eventos_resultado' && e.existe === true));
        const txt = JSON.stringify(ev);
        const pfxB64 = pfxArq('teste-aes.pfx').toString('base64');
        [SENHA, 'PRIVATE KEY', pfxB64.slice(0, 120)].forEach(s => assert.ok(!txt.includes(s), s.slice(0, 20)));
    } finally { await A.fechar(); }
});

test('cancelar: exceção depois do POST (resposta perdida) deixa o envio incerto: reenviar dá 409 consulta_pendente', async () => {
    const A = await subir(); const orig = Sefin.interpretarEvento;
    try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 11);
        Sefin.interpretarEvento = () => { Sefin.interpretarEvento = orig; throw new Error('falha simulada'); };
        const r = await A.api('cancelar', corpoCancel(sha, chave));
        assert.strictEqual(r.status, 500);
        assert.strictEqual(A.S.postsEvento[chave], 1);
        const de = await A.api('cancelar', corpoCancel(sha, chave));
        assert.deepStrictEqual([de.status, de.json.erro], [409, 'consulta_pendente']);
        assert.strictEqual(A.S.postsEvento[chave], 1);
        assert.strictEqual((await consultarEv(A, sha, chave)).json.existe, true);
    } finally { Sefin.interpretarEvento = orig; await A.fechar(); }
});

test('interpretarConsultaEventos: com 101101 e 105102 na lista, o cancelamento tem prioridade', () => {
    const chave = '4'.repeat(50);
    const ev = (tag, dh) => '<evento xmlns="' + NS + '"><infEvento><dhProc>' + dh + '</dhProc><pedRegEvento><infPedReg><chNFSe>' + chave + '</chNFSe><' + tag + '/></infPedReg></pedRegEvento></infEvento></evento>';
    const e = (tipo, xml) => ({ tipoEvento: tipo, eventoXmlGZipB64: zlib.gzipSync(Buffer.from(xml)).toString('base64') });
    const corpo = ordem => ({ status: 200, corpo: Buffer.from(JSON.stringify({ eventos: ordem })) });
    const a = e('105102', ev('e105102', 'D1')), b = e('101101', ev('e101101', 'D2'));
    assert.deepStrictEqual([Sefin.interpretarConsultaEventos(corpo([a, b]), chave).tipo, Sefin.interpretarConsultaEventos(corpo([b, a]), chave).tipo], ['101101', '101101']);
    assert.strictEqual(Sefin.interpretarConsultaEventos(corpo([a]), chave).tipo, '105102');
});

test('interpretarConsultaEventos: 105102 com XML e 101101 sem XML legível = 101101 sem XML (o cancelamento vence)', () => {
    const chave = '4'.repeat(50);
    const xml105 = '<evento xmlns="' + NS + '"><infEvento><dhProc>D1</dhProc><pedRegEvento><infPedReg><chNFSe>' + chave + '</chNFSe><e105102/></infPedReg></pedRegEvento></infEvento></evento>';
    const a = { tipoEvento: '105102', eventoXmlGZipB64: zlib.gzipSync(Buffer.from(xml105)).toString('base64') }, b = { tipoEvento: '101101', nSeqEvento: 1 };
    [[a, b], [b, a]].forEach(l => assert.deepStrictEqual(Sefin.interpretarConsultaEventos({ status: 200, corpo: Buffer.from(JSON.stringify({ eventos: l })) }, chave), { existe: true, tipo: '101101', xmlEvento: null, dh: '' }));
});


// ---------- substituicao da NFS-e (DPS com subst) ----------
const emitirSubst = (A, sha, n, chave, extra) => A.api('emitir', Object.assign({ sha256: sha, ambiente: 'testes', idDps: idDe(n),
    xml: dpsXml(n, { substituicao: { chave, cMotivo: '05', xMotivo: '' } }), pedido_id: 1 }, extra || {}));
test('emitir com substituição: a Sefin falsa gera a nova NFS-e e marca a antiga (evento 105102); a DPS assinada leva o grupo subst', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 1);
        const r = await emitirSubst(A, sha, 2, chave);
        assert.strictEqual(r.json.resultado, 'autorizada', r.texto);
        assert.ok(A.S.ultimaDps.xmlAssinado.includes('<subst><chSubstda>' + chave));
        const ev = A.S.eventos.get(chave);
        assert.strictEqual(ev.length, 1);
        assert.strictEqual(ev[0].tipo, '105102');
        assert.strictEqual(ev[0].chSubstituta, r.json.chave);
        assert.ok(r.json.xmlNfse.includes('<chSubstda>' + chave + '</chSubstda>'));
        const lista = await consultarEv(A, sha, chave);
        assert.ok(JSON.stringify(lista.json).length > 0 && lista.status === 200, lista.texto);
    } finally { await A.fechar(); }
});
test('emitir com substituição: antiga inexistente = rejeitada E0044; antiga já cancelada = E0046; S.rejeitarSubst E0050 = rejeitada E0050 e nada é gerado', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 1);
        const a = await emitirSubst(A, sha, 2, '5'.repeat(50));
        assert.deepStrictEqual([a.json.resultado, JSON.stringify(a.json)], ['rejeitada', JSON.stringify(a.json)]);
        assert.ok(/E0044/.test(a.texto), a.texto);
        const c = await A.api('cancelar', corpoCancel(sha, chave));
        assert.strictEqual(c.json.resultado, 'cancelada', c.texto);
        const b = await emitirSubst(A, sha, 3, chave);
        assert.strictEqual(b.json.resultado, 'rejeitada', b.texto);
        assert.ok(/E0046/.test(b.texto), b.texto);
        const { chave: chave2 } = await emitirNota(A, sha, 4);
        A.S.rejeitarSubst = 'E0050';
        const d = await emitirSubst(A, sha, 5, chave2);
        assert.strictEqual(d.json.resultado, 'rejeitada', d.texto);
        assert.ok(/E0050/.test(d.texto), d.texto);
        assert.ok(!A.S.notas.has(idDe(5)) && !A.S.notas.has(idDe(2)) && !A.S.notas.has(idDe(3)));
        assert.strictEqual(A.S.eventos.get(chave2), undefined);
    } finally { await A.fechar(); }
});
test('cancelar uma NFS-e já substituída: a Sefin falsa recusa com E0840 (matriz de eventos)', async () => {
    const A = await subir(); try {
        const sha = await A.certificado(); const { chave } = await emitirNota(A, sha, 1);
        const s = await emitirSubst(A, sha, 2, chave);
        assert.strictEqual(s.json.resultado, 'autorizada', s.texto);
        const c = await A.api('cancelar', corpoCancel(sha, chave));
        assert.ok(/E0840/.test(c.texto), c.texto);
        assert.notStrictEqual(c.json.resultado, 'cancelada');
    } finally { await A.fechar(); }
});
