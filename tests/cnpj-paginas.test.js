'use strict';
// Guarda: toda pagina que carrega um arquivo js que cita CnpjCore carrega js/cnpj-core.js antes dele (tag <script src> estatica).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const JS = path.join(RAIZ, 'js');

const arquivoJs = src => path.basename(src.split('?')[0]);
const usaCnpjCore = f => {
    const p = path.join(JS, f);
    return f !== 'cnpj-core.js' && fs.existsSync(p) && /CnpjCore/.test(fs.readFileSync(p, 'utf8'));
};

function scriptsDaPagina(html) {
    const re = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
    const o = [];
    let m;
    while ((m = re.exec(html))) {
        const src = m[1].split('?')[0];
        if (/^js\/[^/]+\.js$/.test(src)) o.push(src.slice(3));
    }
    return o;
}

test('toda pagina que carrega arquivo que usa CnpjCore carrega js/cnpj-core.js antes', () => {
    const paginas = fs.readdirSync(RAIZ).filter(f => /\.html$/.test(f));
    assert.ok(paginas.length > 0);
    const falhas = [];
    for (const pg of paginas) {
        const scripts = scriptsDaPagina(fs.readFileSync(path.join(RAIZ, pg), 'utf8'));
        const iCore = scripts.indexOf('cnpj-core.js');
        scripts.forEach((f, i) => {
            if (!usaCnpjCore(f)) return;
            if (iCore < 0) falhas.push(pg + ': ' + f + ' usa CnpjCore mas a pagina nao carrega js/cnpj-core.js');
            else if (iCore > i) falhas.push(pg + ': ' + f + ' e carregado antes de js/cnpj-core.js');
        });
    }
    assert.deepStrictEqual(falhas, [], falhas.join('\n'));
});

test('as 20 paginas dos nucleos carregam js/cnpj-core.js exatamente uma vez com o mesmo cache-bust', () => {
    const lista = ['catalogo', 'clientes', 'configuracoes', 'dashboards', 'empresa', 'estoque', 'expedicao', 'financeiro', 'fornecedores', 'galeria',
        'index', 'login', 'os', 'pcp', 'pedido-compra', 'pedido', 'pedidos', 'proposta', 'relatorios', 'vendedores'];
    for (const nome of lista) {
        const html = fs.readFileSync(path.join(RAIZ, nome + '.html'), 'utf8');
        const tags = html.match(/<script src="js\/cnpj-core\.js[^"]*"><\/script>/g) || [];
        assert.strictEqual(tags.length, 1, nome + '.html: tag de cnpj-core.js ' + tags.length + ' vez(es)');
        assert.strictEqual(tags[0], '<script src="js/cnpj-core.js?v=20261264a"></script>', nome + '.html');
    }
});

test('o guarda enxerga o problema: pagina que usa CnpjCore sem a tag e reprovada', () => {
    const scripts = scriptsDaPagina('<script src="js/fiscal-core.js?v=1"></script>');
    assert.deepStrictEqual(scripts, ['fiscal-core.js']);
    assert.ok(usaCnpjCore('fiscal-core.js'));
    assert.strictEqual(scripts.indexOf('cnpj-core.js'), -1);
});

test('toda pagina que carrega nfe-xml-core.js carrega nota-transporte-core.js antes, e cnpj-core.js antes dele', () => {
    const paginas = fs.readdirSync(RAIZ).filter(f => /\.html$/.test(f));
    const falhas = [];
    let vistas = 0;
    for (const pg of paginas) {
        const scripts = scriptsDaPagina(fs.readFileSync(path.join(RAIZ, pg), 'utf8'));
        const iXml = scripts.indexOf('nfe-xml-core.js');
        if (iXml < 0) continue;
        vistas++;
        const iTr = scripts.indexOf('nota-transporte-core.js');
        const iCnpj = scripts.indexOf('cnpj-core.js');
        if (iTr < 0) falhas.push(pg + ': carrega nfe-xml-core.js sem js/nota-transporte-core.js');
        else if (iTr > iXml) falhas.push(pg + ': nota-transporte-core.js vem depois de nfe-xml-core.js');
        const iVal = scripts.indexOf('nfe-validacao-core.js');
        if (iVal < 0) falhas.push(pg + ': carrega nfe-xml-core.js sem js/nfe-validacao-core.js');
        else if (iVal > iXml) falhas.push(pg + ': nfe-validacao-core.js vem depois de nfe-xml-core.js');
        if (iTr >= 0 && (iCnpj < 0 || iCnpj > iTr)) falhas.push(pg + ': cnpj-core.js deve vir antes de nota-transporte-core.js');
    }
    assert.ok(vistas >= 5, 'achou as paginas da NF-e?');
    assert.deepStrictEqual(falhas, [], falhas.join('\n'));
});
