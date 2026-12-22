'use strict';
// Pagamento da NF-e (parte 4a): normalizacao, validacao de linhas e de totais, linhas do XML. Valores de teste, nao sao recomendacao fiscal.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../js/nota-pagamento-core.js');

const CNPJ1 = '11222333000181', CNPJ2 = '11444777000161';
const CTX = { dataEmi: '2026-12-17', finNFe: '1' };
const L = (o, c) => Object.assign({ tPag: '01', vPag: '10,00' }, o, c ? { card: c } : {});
const V = (linhas, ctx, vTroco) => P.validarLinhas({ linhas, vTroco: vTroco || '' }, Object.assign({}, CTX, ctx));
const T = (linhas, vNF, vTroco, ctx) => P.validarTotais({ linhas, vTroco: vTroco || '' }, Object.assign({ vNF, finNFe: '1' }, ctx));
const tem = (erros, m) => assert.ok(erros.includes(m), m + ' <- ' + JSON.stringify(erros));
const nao = (erros, m) => assert.ok(!erros.includes(m), m + ' <- ' + JSON.stringify(erros));

test('constantes', () => {
    assert.deepStrictEqual(P.CARTAO_TPAG, ['03', '04', '10', '11', '12', '13', '15', '17', '18']);
    assert.strictEqual(P.MAX_LINHAS, 100);
    assert.strictEqual(P.TROCO_MAX, 30000000);
});

test('normalizar: formato antigo vira uma linha', () => {
    const a = P.normalizar({ tPag: '01', indPag: '0', xPag: 'Permuta' });
    assert.strictEqual(a.linhas.length, 1);
    assert.strictEqual(a.vTroco, '');
    assert.strictEqual(a.linhas[0].tPag, '01');
    assert.strictEqual(a.linhas[0].indPag, '0');
    assert.strictEqual(a.linhas[0].xPag, '');
    assert.strictEqual(P.normalizar({ tPag: '99', xPag: 'X' }).linhas[0].xPag, 'X');
    assert.strictEqual(P.normalizar({ tPag: ' 17 ', indPag: 1 }).linhas[0].indPag, '1');
});

test('normalizar: formato novo', () => {
    const n = P.normalizar({ vTroco: ' 5,00 ', linhas: [
        { tPag: '03', vPag: ' 10,00 ', CNPJPag: '11.222.333/0001-81', UFPag: ' sp ', card: { tpIntegra: '2', CNPJ: '11.444.777/0001-61', CNPJReceb: '11.222.333/0001-81', cAut: ' 123 ' } },
        'lixo', null, 5, [1]] });
    assert.strictEqual(n.linhas.length, 1);
    assert.strictEqual(n.vTroco, '5,00');
    const l = n.linhas[0];
    assert.strictEqual(l.vPag, '10,00');
    assert.strictEqual(l.CNPJPag, CNPJ1);
    assert.strictEqual(l.UFPag, 'SP');
    assert.deepStrictEqual(l.card, { tpIntegra: '2', CNPJ: CNPJ2, tBand: '', cAut: '123', CNPJReceb: CNPJ1, idTermPag: '' });
    const vazia = P.normalizar({}).linhas[0];
    [undefined, null, 'x', 7, [], { linhas: [] }, { linhas: ['a'] }].forEach(x => {
        const r = P.normalizar(x);
        assert.strictEqual(r.linhas.length, 1);
        assert.strictEqual(r.vTroco, '');
        assert.strictEqual(r.linhas[0].tPag, '');
        assert.strictEqual(r.linhas[0].vPag, '');
    });
    assert.strictEqual(vazia.tPag, '');
    // idempotente
    assert.deepStrictEqual(P.normalizar(n), n);
});

test('temCard', () => {
    assert.strictEqual(P.temCard(P.normalizar({}).linhas[0]), false);
    assert.strictEqual(P.temCard({ card: { tpIntegra: '', cAut: 'x' } }), true);
    assert.strictEqual(P.temCard({}), false);
});

test('validarLinhas: forma, descricao e indicador', () => {
    const U = 'Forma de pagamento';
    tem(V([L({ tPag: '' })]), U + ': escolha uma opção.');
    tem(V([L({ tPag: '06' })]), U + ': escolha uma opção.');
    nao(V([L()]), U + ': escolha uma opção.');
    assert.deepStrictEqual(V([L()]), []);
    // 20-24 e 91 deixam de bloquear
    ['20', '21', '22', '23', '24', '91'].forEach(c => assert.deepStrictEqual(V([L({ tPag: c, vPag: '' })]), [], c));
    // 99
    const OUT = U + ' "Outros": descreva o meio de pagamento (2 a 60 caracteres) (rejeição 441).';
    tem(V([L({ tPag: '99' })]), OUT);
    tem(V([L({ tPag: '99', xPag: 'A' })]), OUT);
    nao(V([L({ tPag: '99', xPag: 'AB' })]), OUT);
    nao(V([L({ tPag: '99', xPag: 'x'.repeat(60) })]), OUT);
    tem(V([L({ tPag: '99', xPag: 'x'.repeat(61) })]), OUT);
    tem(V([L({ tPag: '01', xPag: 'Permuta' })]), U + ': a descrição só vale na forma 99 - Outros; apague-a (rejeição 442).');
    // indicador
    tem(V([L({ indPag: '2' })]), U + ': indicador (à vista/a prazo) inválido.');
    ['0', '1', ''].forEach(i => nao(V([L({ indPag: i })]), U + ': indicador (à vista/a prazo) inválido.'));
    // varias linhas: rotulo com o numero
    tem(V([L(), L({ tPag: '' })]), U + ' 2: escolha uma opção.');
    tem(V([L({ tPag: '99' }), L()]), U + ' 1 "Outros": descreva o meio de pagamento (2 a 60 caracteres) (rejeição 441).');
});

test('validarLinhas: vigencia na data de emissao', () => {
    // 23 e 24 so a partir de 04/05/2026; 91 de 03/11/2025
    tem(V([L({ tPag: '23' })], { dataEmi: '2026-05-03' }), 'Forma de pagamento: escolha uma opção.');
    nao(V([L({ tPag: '23' })], { dataEmi: '2026-05-04' }), 'Forma de pagamento: escolha uma opção.');
    tem(V([L({ tPag: '91' })], { dataEmi: '2025-11-02' }), 'Forma de pagamento: escolha uma opção.');
});

test('validarLinhas: valor', () => {
    const U = 'Forma de pagamento';
    const FMT = U + ': o valor deve ser em reais, sem sinal, com até 13 inteiros e 2 casas decimais (ex.: 1500,00).';
    ['-1', '1.000,00', 'abc', '1,234'].forEach(v => tem(V([L({ vPag: v })]), FMT));
    ['1', '1,5', '1500,00', '1500.00', '0'].forEach(v => nao(V([L({ vPag: v })]), FMT));
    // vazio: linha unica vale o total; varias linhas exige
    assert.deepStrictEqual(V([L({ vPag: '' })]), []);
    tem(V([L({ vPag: '' }), L()]), U + ' 1: informe o valor.');
    nao(V([L({ tPag: '90', vPag: '' }), L()]), U + ' 1: informe o valor.');
    nao(V([L({ tPag: '91', vPag: '' }), L()]), U + ' 1: informe o valor.');
    // 90 e 91
    const M904 = U + ': nas formas 90 e 91 o valor deve ser 0,00 (rejeição 904).';
    tem(V([L({ tPag: '90', vPag: '1' })]), M904);
    tem(V([L({ tPag: '91', vPag: '0,01' })]), M904);
    nao(V([L({ tPag: '91', vPag: '0,00' })]), M904);
    nao(V([L({ tPag: '91', vPag: '' })]), M904);
    nao(V([L({ tPag: '90', vPag: '0' })]), M904);
});

test('validarLinhas: finalidade 3 e 4 exigem a forma 90 (871)', () => {
    const M = 'Forma de pagamento: em nota de ajuste ou de devolução a forma de pagamento deve ser 90 - Sem pagamento (rejeição 871).';
    tem(V([L()], { finNFe: '4' }), M);
    tem(V([L()], { finNFe: '3' }), M);
    nao(V([L({ tPag: '90', vPag: '' })], { finNFe: '4' }), M);
    nao(V([L()], { finNFe: '5' }), M);
    nao(V([L()], { finNFe: '1' }), M);
    tem(V([L({ tPag: '90', vPag: '' }), L()], { finNFe: '4' }), 'Forma de pagamento 2: em nota de ajuste ou de devolução a forma de pagamento deve ser 90 - Sem pagamento (rejeição 871).');
});

test('validarLinhas: data do pagamento', () => {
    const U = 'Forma de pagamento';
    tem(V([L({ dPag: '2026-02-30' })]), U + ': data do pagamento inválida (use dia/mês/ano válidos).');
    tem(V([L({ dPag: '17/12/2026' })]), U + ': data do pagamento inválida (use dia/mês/ano válidos).');
    tem(V([L({ dPag: '2026-12-18' })]), U + ': a data do pagamento não pode ser depois da emissão da nota (rejeição 657).');
    assert.deepStrictEqual(V([L({ dPag: '2026-12-17' })]), []);
    assert.deepStrictEqual(V([L({ dPag: '2026-01-01' })]), []);
});

test('validarLinhas: quem pagou (CNPJPag e UFPag)', () => {
    const U = 'Forma de pagamento';
    const PAR = U + ': informe o CNPJ e a UF de quem pagou juntos, ou deixe os dois em branco.';
    tem(V([L({ CNPJPag: CNPJ1 })]), PAR);
    tem(V([L({ UFPag: 'SP' })]), PAR);
    assert.deepStrictEqual(V([L({ CNPJPag: CNPJ1, UFPag: 'SP' })]), []);
    assert.deepStrictEqual(V([L({ CNPJPag: '11.222.333/0001-81', UFPag: 'sp' })]), []);
    tem(V([L({ CNPJPag: '11222333000182', UFPag: 'SP' })]), U + ': o CNPJ de quem pagou não é válido (rejeição 961).');
    tem(V([L({ CNPJPag: CNPJ1, UFPag: 'XX' })]), U + ': a UF de quem pagou não existe.');
    tem(V([L({ CNPJPag: CNPJ1, UFPag: 'EX' })]), U + ': a UF de quem pagou não existe.');
});

test('validarLinhas: cartao', () => {
    const U = 'Forma de pagamento';
    const M963 = U + ': esta forma de pagamento não aceita os dados do cartão; apague-os (rejeição 963).';
    tem(V([L({ tPag: '01' }, { tpIntegra: '2' })]), M963);
    tem(V([L({ tPag: '20' }, { tBand: '06' })]), M963);
    P.CARTAO_TPAG.forEach(c => assert.deepStrictEqual(V([L({ tPag: c }, { tpIntegra: '2', tBand: '06' })]), [], c));
    // sem cartao preenchido nada e dito
    assert.deepStrictEqual(V([L({ tPag: '01', card: { tpIntegra: '', cAut: '' } })]), []);
    const sem = U + ': cartão: informe o tipo de integração.';
    tem(V([L({ tPag: '03' }, { cAut: '123' })]), sem);
    nao(V([L({ tPag: '03' }, { tpIntegra: '2', cAut: '123' })]), sem);
    tem(V([L({ tPag: '03' }, { tpIntegra: '3' })]), U + ': cartão: o tipo de integração não existe na tabela.');
    // POS (2): CNPJ e autorizacao opcionais
    assert.deepStrictEqual(V([L({ tPag: '03' }, { tpIntegra: '2' })]), []);
    const M392 = U + ': cartão: com pagamento integrado, informe o CNPJ da credenciadora e a autorização (rejeição 392).';
    tem(V([L({ tPag: '03' }, { tpIntegra: '1' })]), M392);
    tem(V([L({ tPag: '03' }, { tpIntegra: '1', CNPJ: CNPJ2 })]), M392);
    tem(V([L({ tPag: '03' }, { tpIntegra: '1', cAut: 'A1' })]), M392);
    assert.deepStrictEqual(V([L({ tPag: '03' }, { tpIntegra: '1', CNPJ: CNPJ2, cAut: 'A1' })]), []);
    tem(V([L({ tPag: '03' }, { tpIntegra: '2', CNPJ: '11444777000160' })]), U + ': cartão: o CNPJ da credenciadora não é válido (rejeição 437).');
    tem(V([L({ tPag: '03' }, { tpIntegra: '2', CNPJReceb: '11444777000160' })]), U + ': cartão: o CNPJ do recebedor não é válido (rejeição 796).');
    assert.deepStrictEqual(V([L({ tPag: '03' }, { tpIntegra: '2', CNPJ: CNPJ2, CNPJReceb: CNPJ1 })]), []);
    // bandeira
    const M443 = U + ': cartão: a bandeira não existe na tabela oficial (rejeição 443).';
    nao(V([L({ tPag: '03' }, { tpIntegra: '2', tBand: '06' })]), M443);
    nao(V([L({ tPag: '03' }, { tpIntegra: '2', tBand: '99' })]), M443);
    ['6', '28', '00'].forEach(b => tem(V([L({ tPag: '03' }, { tpIntegra: '2', tBand: b })]), M443));
    // autorizacao e terminal
    const MA = U + ': cartão: a autorização deve ter de 1 a 128 caracteres.';
    nao(V([L({ tPag: '03' }, { tpIntegra: '2', cAut: 'a'.repeat(128) })]), MA);
    tem(V([L({ tPag: '03' }, { tpIntegra: '2', cAut: 'a'.repeat(129) })]), MA);
    const MT = U + ': cartão: o terminal deve ter até 40 caracteres.';
    nao(V([L({ tPag: '03' }, { tpIntegra: '2', idTermPag: 't'.repeat(40) })]), MT);
    tem(V([L({ tPag: '03' }, { tpIntegra: '2', idTermPag: 't'.repeat(41) })]), MT);
});

test('validarLinhas: no maximo 100 formas', () => {
    const cem = Array.from({ length: 100 }, () => L());
    nao(V(cem), 'Pagamento: no máximo 100 formas de pagamento.');
    tem(V(cem.concat([L()])), 'Pagamento: no máximo 100 formas de pagamento.');
});

test('validarLinhas: linha unica mantem as mensagens de hoje', () => {
    assert.deepStrictEqual(V([L({ tPag: '' })]), ['Forma de pagamento: escolha uma opção.']);
    assert.deepStrictEqual(P.validarLinhas({}, CTX), ['Forma de pagamento: escolha uma opção.']);
    assert.deepStrictEqual(P.validarLinhas({ tPag: '99' }, CTX), ['Forma de pagamento "Outros": descreva o meio de pagamento (2 a 60 caracteres) (rejeição 441).']);
    assert.deepStrictEqual(P.validarLinhas({ tPag: '01', indPag: '7' }, CTX), ['Forma de pagamento: indicador (à vista/a prazo) inválido.']);
    assert.deepStrictEqual(P.validarLinhas({ tPag: '01', indPag: '0', xPag: 'Permuta' }, CTX), []);
});

test('valorEfetivo', () => {
    const l = (tPag, vPag) => ({ tPag, vPag });
    assert.strictEqual(P.valorEfetivo(l('01', '10,50'), false, 999), 1050);
    assert.strictEqual(P.valorEfetivo(l('01', ''), true, 123456), 123456);
    assert.strictEqual(P.valorEfetivo(l('01', ''), false, 123456), null);
    assert.strictEqual(P.valorEfetivo(l('90', ''), true, 123456), 0);
    assert.strictEqual(P.valorEfetivo(l('91', ''), false, 123456), 0);
    assert.strictEqual(P.valorEfetivo(l('01', 'abc'), true, 5), null);
    assert.strictEqual(P.valorEfetivo(l('01', '0,10'), false, 5), 10);
});

test('validarTotais: 865, 866, 869, 965', () => {
    const M865 = (x, y) => 'Pagamento: a soma das formas de pagamento (R$ ' + x + ') é menor que o total da nota (R$ ' + y + ') (rejeição 865).';
    const M866 = (x, y) => 'Pagamento: a soma das formas de pagamento (R$ ' + x + ') passa do total da nota (R$ ' + y + '); informe o troco (rejeição 866).';
    const M869 = z => 'Pagamento: o troco deve ser R$ ' + z + ', a soma das formas menos o total da nota (rejeição 869).';
    // linha unica vazia = total
    assert.deepStrictEqual(T([L({ vPag: '' })], 123456), []);
    // varias linhas fechando
    assert.deepStrictEqual(T([L({ vPag: '600,00' }), L({ vPag: '400,00' })], 100000), []);
    assert.deepStrictEqual(T([L({ vPag: '0,10' }), L({ vPag: '0,20' })], 30), []);
    // 865
    assert.deepStrictEqual(T([L({ vPag: '600,00' }), L({ vPag: '300,00' })], 100000), [M865('900,00', '1000,00')]);
    assert.deepStrictEqual(T([L({ vPag: '10,00' })], 100000, '', { finNFe: '1' }), [M865('10,00', '1000,00')]);
    assert.deepStrictEqual(T([L({ vPag: '10,00' })], 100000, '', { finNFe: '2' }), [M865('10,00', '1000,00')]);
    assert.deepStrictEqual(T([L({ tPag: '90', vPag: '' })], 100000, '', { finNFe: '4' }), []);
    assert.deepStrictEqual(T([L({ vPag: '10,00' })], 100000, '', { finNFe: '5' }), [M865('10,00', '1000,00')]);
    assert.deepStrictEqual(T([L({ tPag: '91', vPag: '' }), L({ vPag: '10,00' })], 100000), []);
    assert.deepStrictEqual(T([L({ tPag: '90', vPag: '' })], 100000), []);
    // 866
    assert.deepStrictEqual(T([L({ vPag: '1500,00' })], 100000), [M866('1500,00', '1000,00')]);
    // troco certo e errado
    assert.deepStrictEqual(T([L({ vPag: '1500,00' })], 100000, '500,00'), []);
    assert.deepStrictEqual(T([L({ vPag: '1500,00' })], 100000, '500'), []);
    assert.deepStrictEqual(T([L({ vPag: '1500,00' })], 100000, '400,00'), [M869('500,00')]);
    assert.deepStrictEqual(T([L({ vPag: '1000,00' })], 100000, '0,00'), []);
    const M869N = 'Pagamento: não informe troco: a soma das formas não passa do total da nota (rejeição 869).';
    assert.deepStrictEqual(T([L({ vPag: '1000,00' })], 100000, '1,00'), [M869N]);
    assert.deepStrictEqual(T([L({ vPag: '950,00' })], 100000, '50,00'), [M865('950,00', '1000,00'), M869N]);
    // 965: a soma e ajustada para a diferenca bater; so o 965 sai
    assert.deepStrictEqual(T([L({ vPag: '301000,00' })], 100000, '300000,00'), []);
    assert.deepStrictEqual(T([L({ vPag: '301000,01' })], 100000, '300000,01'), ['Pagamento: o troco não pode passar de R$ 300000,00 (rejeição 965).']);
    // formato do troco
    ['-1', '1.000,00', 'abc'].forEach(v => assert.deepStrictEqual(T([L({ vPag: '1000,00' })], 100000, v), ['Pagamento: o troco deve ser em reais, sem sinal, com até 13 inteiros e 2 casas decimais.'], v));
    // so roda sem erro de linha
    assert.deepStrictEqual(T([L({ tPag: '06', vPag: '1,00' })], 100000), []);
    assert.deepStrictEqual(T([L({ vPag: '1,00' }), L({ vPag: '' })], 100000), []);
});

test('linhasXml e trocoXml', () => {
    const r = P.linhasXml({ linhas: [
        { indPag: '1', tPag: '03', vPag: '10,50', dPag: '2026-12-17', CNPJPag: CNPJ1, UFPag: 'SP', card: { tpIntegra: '2', tBand: '06' } },
        { tPag: '99', xPag: 'Permuta', vPag: '0,10' }], vTroco: '1,00' }, 5000);
    assert.deepStrictEqual(r, [
        { indPag: '1', tPag: '03', vPag: 1050, dPag: '2026-12-17', CNPJPag: CNPJ1, UFPag: 'SP', card: { tpIntegra: '2', tBand: '06' } },
        { tPag: '99', xPag: 'Permuta', vPag: 10 }]);
    assert.strictEqual(P.trocoXml({ linhas: [], vTroco: '1,00' }), 100);
    assert.strictEqual(P.trocoXml({ vTroco: '0' }), undefined);   // formato antigo nao tem troco
    assert.strictEqual(P.trocoXml({ linhas: [{ tPag: '01' }] }), undefined);
    assert.strictEqual(P.trocoXml({ linhas: [{ tPag: '01' }], vTroco: '0,00' }), 0);
    // formato antigo com vPag vazio e total
    assert.deepStrictEqual(P.linhasXml({ tPag: '01', indPag: '0' }, 123456), [{ indPag: '0', tPag: '01', vPag: 123456 }]);
    assert.deepStrictEqual(P.linhasXml({ tPag: '90' }, 123456), [{ tPag: '90', vPag: 0 }]);
    assert.deepStrictEqual(P.linhasXml({ tPag: '91' }, 123456), [{ tPag: '91', vPag: 0 }]);
});

test('tamanhos conferidos depois do tratamento do texto (cAut, idTermPag, xPag)', () => {
    const U = 'Forma de pagamento';
    const MA = U + ': cartão: a autorização deve ter de 1 a 128 caracteres.';
    const MT = U + ': cartão: o terminal deve ter até 40 caracteres.';
    // cada reticencia vira 3 pontos no XML: 50 = 150 > 128; 43 = 129 > 128; 42 = 126 ok
    tem(V([L({ tPag: '03' }, { tpIntegra: '2', cAut: '\u2026'.repeat(50) })]), MA);
    tem(V([L({ tPag: '03' }, { tpIntegra: '2', cAut: '\u2026'.repeat(43) })]), MA);
    nao(V([L({ tPag: '03' }, { tpIntegra: '2', cAut: '\u2026'.repeat(42) })]), MA);
    tem(V([L({ tPag: '03' }, { tpIntegra: '2', idTermPag: '\u2026'.repeat(14) })]), MT);
    nao(V([L({ tPag: '03' }, { tpIntegra: '2', idTermPag: '\u2026'.repeat(13) })]), MT);
    tem(V([L({ tPag: '99', xPag: '\u2026'.repeat(21) })]), U + ' "Outros": descreva o meio de pagamento (2 a 60 caracteres) (rejeição 441).');
    nao(V([L({ tPag: '99', xPag: '\u2026'.repeat(20) })]), U + ' "Outros": descreva o meio de pagamento (2 a 60 caracteres) (rejeição 441).');
});

// ---------- CNPJ alfanumerico (Receita, jul/2026) ----------
test('CNPJ alfanumérico: normalizar mantém as letras e tira a máscara', () => {
    const n = P.normalizar({ linhas: [{ tPag: '03', vPag: '10,00', CNPJPag: '12.abc.345/01de-35', UFPag: 'SP',
        card: { tpIntegra: '1', CNPJ: '1345c3a5000106', CNPJReceb: '12.ABC.345/01DE-35' } }] });
    assert.strictEqual(n.linhas[0].CNPJPag, '12ABC34501DE35');
    assert.strictEqual(n.linhas[0].card.CNPJ, '1345C3A5000106');
    assert.strictEqual(n.linhas[0].card.CNPJReceb, '12ABC34501DE35');
});

test('CNPJ alfanumérico: CNPJPag, card.CNPJ e CNPJReceb válidos passam; DV errado dá 961/437/796', () => {
    const ok = V([L({ CNPJPag: '12ABC34501DE35', UFPag: 'SP', tPag: '03' }, { tpIntegra: '1', CNPJ: '1345C3A5000106', tBand: '06', cAut: 'A1', CNPJReceb: '12abc34501de35' })]);
    assert.deepStrictEqual(ok, []);
    tem(V([L({ CNPJPag: '12ABC34501DE36', UFPag: 'SP' })]), 'Forma de pagamento: o CNPJ de quem pagou n\u00e3o \u00e9 v\u00e1lido (rejei\u00e7\u00e3o 961).');
    const c = { tpIntegra: '2', tBand: '06' };
    assert.ok(V([L({ tPag: '03' }, Object.assign({ CNPJ: '12ABC34501DE36' }, c))]).some(e => /rejei\u00e7\u00e3o 437/.test(e)));
    assert.ok(V([L({ tPag: '03' }, Object.assign({ CNPJReceb: '12ABC34501DE36' }, c))]).some(e => /rejei\u00e7\u00e3o 796/.test(e)));
});
