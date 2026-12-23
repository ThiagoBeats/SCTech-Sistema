'use strict';
// Toda pagina que carrega o nfse-dps-core precisa carregar antes o nucleo do IBS/CBS e as tabelas que ele usa.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

for (const nome of ['index', 'pcp', 'financeiro', 'pedidos']) {
    test(nome + '.html: nfse-ibscbs-core antes do nfse-dps-core', () => {
        const h = fs.readFileSync(path.join(__dirname, '..', nome + '.html'), 'utf8');
        const i = s => h.indexOf('<script src="' + s);
        assert.ok(i('js/nfse-ibscbs-core.js') >= 0, nome + '.html: nfse-ibscbs-core antes do nfse-dps-core');
        assert.ok(i('js/nfse-ibscbs-core.js') < i('js/nfse-dps-core.js'), nome + '.html: nfse-ibscbs-core antes do nfse-dps-core');
        assert.ok(i('js/nfse-config-core.js') >= 0 && i('js/nfse-config-core.js') < i('js/nfse-ibscbs-core.js'), nome + '.html: nfse-config-core antes do nfse-ibscbs-core');
        for (const t of ['cst_ibscbs', 'cclasstrib', 'cind_op']) {
            assert.ok(i('js/tabelas-fiscais/' + t + '.js') >= 0 && i('js/tabelas-fiscais/' + t + '.js') < i('js/nfse-ibscbs-core.js'), nome + '.html: tabela ' + t + ' antes do nfse-ibscbs-core');
        }
    });
}

test('empresa.html: tabelas e nfse-ibscbs-core antes do nfse-config (aba Fiscal)', () => {
    const h = fs.readFileSync(path.join(__dirname, '..', 'empresa.html'), 'utf8');
    const i = s => h.indexOf('<script src="' + s);
    assert.ok(i('js/nfse-ibscbs-core.js') >= 0, 'empresa.html: falta o nfse-ibscbs-core');
    assert.ok(i('js/nfse-config-core.js') >= 0 && i('js/nfse-config-core.js') < i('js/nfse-ibscbs-core.js'), 'empresa.html: nfse-config-core antes do nfse-ibscbs-core');
    assert.ok(i('js/nfse-ibscbs-core.js') < i('js/nfse-config.js'), 'empresa.html: nfse-ibscbs-core antes do nfse-config');
    for (const t of ['cst_ibscbs', 'cclasstrib', 'cind_op']) {
        assert.ok(i('js/tabelas-fiscais/' + t + '.js') >= 0 && i('js/tabelas-fiscais/' + t + '.js') < i('js/nfse-ibscbs-core.js'), 'empresa.html: tabela ' + t + ' antes do nfse-ibscbs-core');
    }
});
