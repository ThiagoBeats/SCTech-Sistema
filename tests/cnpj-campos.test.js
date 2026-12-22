'use strict';
// Guarda estatica: campo de CNPJ nunca pede teclado numerico (o CNPJ alfanumerico tem letras); CEP e IBGE seguem numericos como eram em 1bd90eb.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..');
const ler = f => fs.readFileSync(path.join(RAIZ, f), 'utf8');
const fontes = [].concat(
    fs.readdirSync(RAIZ).filter(f => /\.html$/.test(f)),
    fs.readdirSync(path.join(RAIZ, 'js')).filter(f => /\.js$/.test(f)).map(f => 'js/' + f));

const NUM = /inputmode\s*=\s*["']numeric["']/i;
const CNPJ = /cnpj|idadic|id-adicional|interm/i;

// ids conhecidos de campo de CNPJ: cada um existe na fonte e nao pede teclado numerico
const IDS = ['cpm-cnpj', 'pf-ipi-cnpj_prod', 'pf-cnpj-fab', 'emp-cnpj', 'fis-cnpj', 'forn-cnpj', 'pc-busca-cnpj', 'nfe-id-adicional', 'np-op-idadic',
    'np-fp-0-cnpjpag', 'np-fp-0-cnpjcard', 'np-fp-0-cnpjreceb', 'np-tr-doc'];

test('nenhuma tag <input> de CNPJ (id, name, label ou classe com cnpj) tem inputmode="numeric", em html e em js', () => {
    const ruins = [];
    let vistos = 0;
    for (const f of fontes) {
        const txt = ler(f);
        for (const m of txt.matchAll(/<input\b[^>]*>/gi)) {
            if (!CNPJ.test(m[0])) continue;
            vistos++;
            if (NUM.test(m[0])) ruins.push(f + ': ' + m[0].slice(0, 120));
        }
        // campos montados por helper campo('id', 'rotulo', valor, 'atributos') ou linhas de js: o id/rotulo com cnpj e os atributos na mesma chamada
        for (const m of txt.matchAll(/\bcampo\s*\(\s*['"`][^'"`]*['"`][^)\n]*\)/g)) {
            if (CNPJ.test(m[0]) && NUM.test(m[0])) ruins.push(f + ': ' + m[0].slice(0, 120));
        }
    }
    assert.ok(vistos >= 10, 'achou campos de CNPJ?');
    assert.deepStrictEqual(ruins, []);
});

test('ids conhecidos de CNPJ existem e nao pedem teclado numerico', () => {
    const todo = fontes.map(f => ({ f, txt: ler(f) }));
    for (const id of IDS) {
        const re = new RegExp('<input\\b[^>]*\\bid\\s*=\\s*["\']' + id.replace(/[-_]/g, '[-_]') + '["\'][^>]*>', 'i');
        const reCampo = new RegExp('campo\\s*\\(\\s*[\'"`]' + id + '[\'"`]', 'i');
        const achou = todo.some(({ txt }) => {
            const m = txt.match(re);
            if (m) { assert.ok(!NUM.test(m[0]), id); return true; }
            return reCampo.test(txt);
        });
        assert.ok(achou || todo.some(({ txt }) => txt.includes(id) || txt.includes(id.replace('np-fp-0-', ''))), id + ' sumiu da fonte (renomeado? atualize a lista)');
    }
});

test('CEP e IBGE seguem com inputmode="numeric" (como em 1bd90eb)', () => {
    const tem = (f, re) => assert.ok(re.test(ler(f)), f + ' ' + re);
    tem('empresa.html', /<input[^>]*id="fis-cep"[^>]*inputmode="numeric"/);
    tem('empresa.html', /<input[^>]*id="fis-ibge"[^>]*inputmode="numeric"/);
    tem('js/app.js', /<input[^>]*id="\$\{p\}-cep"[^>]*inputmode="numeric"/);
    tem('js/nfse-emissao.js', /<input[^>]*id="ne-tom-cep"[^>]*inputmode="numeric"/);
    tem('js/nfse-emissao.js', /campo\('ne-tom-ibge'[^\n]*inputmode="numeric"/);
    tem('js/nota-pedido.js', /campo\('cep', 'CEP'[^\n]*inputmode="numeric"/);
    tem('js/nota-pedido.js', /campo\('ibge'[^\n]*inputmode="numeric"/);
});
