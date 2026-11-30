'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const S = require('../servidor/servidor.js');

test('resolverArquivo: paginas da raiz e pastas publicas', () => {
    assert.strictEqual(S.resolverArquivo('/'), path.join(S.RAIZ, 'index.html'));
    assert.strictEqual(S.resolverArquivo('/login.html?x=1'), path.join(S.RAIZ, 'login.html'));
    assert.strictEqual(S.resolverArquivo('/js/app.js?v=20261217a'), path.join(S.RAIZ, 'js', 'app.js'));
    assert.strictEqual(S.resolverArquivo('/images/logo.png'), path.join(S.RAIZ, 'images', 'logo.png'));
    assert.strictEqual(S.resolverArquivo('/images/icones%20novos/a.png'), path.join(S.RAIZ, 'images', 'icones novos', 'a.png'));
});

test('resolverArquivo: nunca sai da pasta nem mostra arquivos internos', () => {
    for (const p of [
        '/../package.json', '/js/../../x.html', '/js/%2e%2e/%2e%2e/x.html', '/js/..%5c..%5cx.html',
        '/.git/config', '/.superpowers/x.md', '/tests/fixtures/certificado/teste-aes.pfx',
        '/servidor/servidor.js', '/package.json', '/Docs/a.md', '/FUNCIONALIDADES_SCTECH.txt',
        '/js/%00.js', '/%E0%A4%A', '/Iniciar-SCTech.bat', '/js/.oculto.js',
    ]) assert.strictEqual(S.resolverArquivo(p), null, p);
});

test('lerArgs: porta padrao fixa, --porta e --abrir', () => {
    const antes = process.env.PORTA; delete process.env.PORTA;
    try {
        assert.deepStrictEqual(S.lerArgs([]), { porta: 3210, abrir: false });
        assert.deepStrictEqual(S.lerArgs(['--porta', '4000', '--abrir']), { porta: 4000, abrir: true });
        assert.deepStrictEqual(S.lerArgs(['--porta', 'abc']), { porta: 3210, abrir: false });
    } finally { if (antes !== undefined) process.env.PORTA = antes; }
});

test('servidor HTTP: status, pagina, js, 404 e metodo nao permitido', async () => {
    const srv = S.criarServidor();
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
        let r = await fetch(base + '/api/status');
        assert.strictEqual(r.status, 200);
        assert.deepStrictEqual(await r.json(), { ok: true, sistema: 'SCTech', versao: require('../package.json').version });
        r = await fetch(base + '/');
        assert.strictEqual(r.status, 200);
        assert.match(r.headers.get('content-type'), /text\/html/);
        r = await fetch(base + '/js/app.js?v=1');
        assert.strictEqual(r.status, 200);
        assert.match(r.headers.get('content-type'), /javascript/);
        assert.strictEqual((await fetch(base + '/package.json')).status, 404);
        assert.strictEqual((await fetch(base + '/nao-existe.html')).status, 404);
        assert.strictEqual((await fetch(base + '/', { method: 'POST' })).status, 405);
    } finally { await new Promise(r => srv.close(r)); }
});
