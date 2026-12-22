'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/cnpj-core.js');
const X = require('../js/nfe-xml-core.js');

test('dv: vetores oficiais', () => {
    assert.equal(C.dv('12ABC34501DE'), '35');
    assert.equal(C.dv('1345C3A50001'), '06');
    assert.equal(C.dv('R55231B30007'), '57');
    assert.equal(C.dv('000000000001'), '91');
    assert.equal(C.dv('12ABC3450'), null);
    assert.equal(C.dv('12abc34501de'), null);
});

test('valido: oficiais validos', () => {
    ['12ABC34501DE35', '12.ABC.345/01DE-35', '12abc34501de35', '1345C3A5000106', 'R55231B3000757', 'ABCDEFGHIJKL80', '00000000000191',
        '90.021.382/0001-22', '90.024.778/0001-23', '90.025.108/0001-21', '90.025.255/0001-00', '90.024.420/0001-09',
        '90.024.781/0001-47', '04.740.714/0001-97', '44.108.058/0001-29', '90.024.780/0001-00', '90.024.779/0001-78']
        .forEach(v => assert.equal(C.valido(v), true, v));
});

test('valido: invalidos', () => {
    ['R55231B3000700', '90.024.420/0001A2', '90.025.108/0001-01', '12ABC34501DE36', '00000000000000', '11111111111111', 'AAAAAAAAAAAAAA',
        '12ABC34501DE3', '12ABC34501DE350', '12ABC34501DE3Ç', '12ABC34501DE3_', '', null, undefined, 123]
        .forEach(v => assert.equal(C.valido(v), false, String(v)));
    assert.equal(C.valido('12ABC34501DE35\u00A0'), true);
});

test('dv: igual ao algoritmo de hoje para numeros', () => {
    const antigo = b => {
        const calc = (s, pesos) => { const r = [...s].reduce((a, c, i) => a + Number(c) * pesos[i], 0) % 11; return r < 2 ? 0 : 11 - r; };
        const d1 = calc(b, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
        const d2 = calc(b + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
        return '' + d1 + d2;
    };
    let s = 12345;
    const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s; };
    for (let i = 0; i < 2000; i++) {
        let b = '';
        for (let k = 0; k < 12; k++) b += rnd() % 10;
        assert.equal(C.dv(b), antigo(b), b);
    }
});

test('mascara/mascaraParcial/mascaraDoc/tipoDoc', () => {
    assert.equal(C.mascara('12abc34501de35'), '12.ABC.345/01DE-35');
    assert.equal(C.mascaraParcial('1'), '1');
    assert.equal(C.mascaraParcial('12'), '12');
    assert.equal(C.mascaraParcial('12A'), '12.A');
    assert.equal(C.mascaraParcial('12ABC345'), '12.ABC.345');
    assert.equal(C.mascaraParcial('12ABC34501DE3X5'), '12.ABC.345/01DE-35');
    assert.equal(C.tipoDoc('12345678901'), 'cpf');
    assert.equal(C.tipoDoc('1234567890A'), 'cnpj');
    assert.equal(C.tipoDoc('12ABC34501DE35'), 'cnpj');
    assert.equal(C.tipoDoc('123456789012'), '');
    assert.equal(C.mascaraDoc('12345678901'), '123.456.789-01');
    assert.equal(C.mascaraDoc('1234567890A'), '12.345.678/90A');
});

test('igual/mesmaRaiz/confere/normalizarChave/RE_CHAVE', () => {
    assert.equal(C.confere('12.ABC.345/01DE-35', '12abc34501de35'), true);
    assert.equal(C.confere('', 'x'), null);
    assert.equal(C.confere('12345678000195', '12ABC34501DE35'), false);
    assert.equal(C.igual('', ''), false);
    assert.equal(C.mesmaRaiz('12.ABC.345/0001-00', '12ABC34501DE35'), true);
    assert.equal(C.mesmaRaiz('1234567', '1234567'), false);
    const ch = X.chave({ cUF: 35, aamm: '2612', cnpj: '12ABC34501DE35', mod: 55, serie: 1, nNF: 1, tpEmis: 1, cNF: '12345678' });
    assert.match(ch, /[A-Z]/);
    assert.equal(C.normalizarChave('NFe' + ch), ch);
    assert.ok(C.RE_CHAVE.test(ch));
    assert.ok(!C.RE_CHAVE.test(ch.toLowerCase()));
    assert.ok(!C.RE_CHAVE.test(ch.slice(1)));
});

test('so ASCII e maiuscula: nada e alterado em silencio', () => {
    ['ß', 'ı', 'ﬁ', 'Ç'].forEach(c => {
        assert.equal(C.normalizar(c), c);
        assert.equal(C.valido(c + 'ABC34501DE' + C.dv('SSABC34501DE')), false);
        assert.equal(C.valido(c + 'ABC34501DE35'), false);
    });
    assert.equal(C.valido('ßABC34501DE' + C.dv('SSABC34501DE')), false);
    assert.equal(C.valido('ıABC34501DE' + C.dv('IIABC34501DE')), false);
});

test('O/0 e I/1 sao distintos', () => {
    assert.notEqual(C.dv('OOOOOOOOOOOO'), C.dv('000000000000'));
    assert.notEqual(C.dv('IIIIIIIIIIII'), C.dv('111111111111'));
    assert.equal(C.valido('OOOOOOOOOOOO' + C.dv('OOOOOOOOOOOO')), true);
    assert.equal(C.valido('OOOOOOOOOOOO' + C.dv('000000000000')), false);
});

test('tipoDoc/mascaraDoc: 11 com letra, 12 e 13 digitos; normalizarChave com Id', () => {
    assert.equal(C.tipoDoc('1234567890A'), 'cnpj');
    assert.equal(C.mascaraDoc('1234567890A'), '12.345.678/90A');
    assert.equal(C.tipoDoc('123456789012'), '');
    assert.equal(C.tipoDoc('1234567890123'), '');
    assert.equal(C.mascaraDoc('123456789012'), '12.345.678/9012');
    assert.equal(C.mascaraDoc('1234567890123'), '12.345.678/9012-3');
    const ch = X.chave({ cUF: 35, aamm: '2612', cnpj: '12ABC34501DE35', mod: 55, serie: 1, nNF: 1, tpEmis: 1, cNF: '12345678' });
    assert.equal(C.normalizarChave('Id="NFe' + ch + '"'), ch);
    assert.equal(C.normalizarChave('nfe' + ch.toLowerCase()), ch);
});

test('normalizarChave: tira so separadores, nunca outro caractere', () => {
    const ch = X.chave({ cUF: 35, aamm: '2612', cnpj: '12ABC34501DE35', mod: 55, serie: 1, nNF: 1, tpEmis: 1, cNF: '12345678' });
    ['Ç', 'ß', 'ı', 'ﬁ'].forEach(c => {
        const v = ch.slice(0, 10) + c + ch.slice(10);
        assert.ok(!C.RE_CHAVE.test(C.normalizarChave(v)), c);
        assert.ok(!C.RE_CHAVE.test(C.normalizarChave('NFe' + v)), c);
    });
    assert.equal(C.normalizarChave('Id="NFe' + ch + '"'), ch);
    assert.equal(C.normalizarChave('nfe' + ch.toLowerCase()), ch);
    assert.equal(C.normalizarChave(ch.match(/.{4}/g).join(' ')), ch);
    assert.ok(C.RE_CHAVE.test(C.normalizarChave(ch.match(/.{4}/g).join(' '))));
});

test('tipoDoc: texto sem nenhum digito nao e documento (N/A, letras soltas)', () => {
    assert.equal(C.tipoDoc('N/A'), '');
    assert.equal(C.tipoDoc('ABCDEFGHIJKLMN'), '');
    assert.equal(C.tipoDoc('sem cnpj'), '');
    assert.equal(C.tipoDoc('1234567890A'), 'cnpj');
    assert.equal(C.tipoDoc('12ABC34501DE35'), 'cnpj');
    assert.equal(C.tipoDoc('12345678901'), 'cpf');
});

test('chaveValida / chaveNoTexto: chave com letras (DV ASCII-48), numerica como sempre, sem palavra solta', () => {
    const alfa = X.chave({ cUF: 35, aamm: '2612', cnpj: '12ABC34501DE35', mod: 55, serie: 1, nNF: 1, tpEmis: 1, cNF: '12345678' });
    const num = X.chave({ cUF: 35, aamm: '2612', cnpj: '12345678000195', mod: 55, serie: 1, nNF: 1, tpEmis: 1, cNF: '12345678' });
    assert.equal(C.chaveValida('NFe' + alfa), alfa);
    assert.equal(C.chaveValida('Id="NFe' + alfa.toLowerCase() + '"'), alfa);
    assert.equal(C.chaveValida(num), num);
    assert.equal(C.chaveValida(alfa.slice(0, 43) + ((+alfa[43] + 1) % 10)), '');   // DV errado com letra: recusa
    assert.equal(C.chaveValida(alfa.slice(0, 43)), '');
    assert.equal(C.chaveValida(''), '');
    const grupos = s => s.match(/.{4}/g).join(' ');
    assert.equal(C.chaveNoTexto('DANFE\nCHAVE DE ACESSO\n' + grupos(alfa) + '\nPROTOCOLO 1'), alfa);
    assert.equal(C.chaveNoTexto('CHAVE DE ACESSO ' + grupos(alfa).replace(/ /g, '  ')), alfa);
    assert.equal(C.chaveNoTexto(alfa.split('').join(' ')), alfa);
    assert.equal(C.chaveNoTexto('x ' + alfa + ' y'), '');                       // palavra solta de 44: nao vale
    assert.equal(C.chaveNoTexto(grupos(alfa.slice(0, 43) + ((+alfa[43] + 1) % 10))), '');
    assert.equal(C.chaveNoTexto('CHAVE ' + grupos(num)), num);                  // numerica: igual a hoje
    assert.equal(C.chaveNoTexto(num), num);
    assert.equal(C.chaveNoTexto('nada aqui 1234'), '');
});
