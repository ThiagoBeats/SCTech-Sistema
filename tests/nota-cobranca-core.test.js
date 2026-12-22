'use strict';
// Cobranca da NF-e (parte 4a): normalizar, validar (rejeicoes 797, 850 a 853, 900, 901, 902, 905), paraXml e o auxiliar "trazer do Financeiro".
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/nota-cobranca-core.js');

const EMI = '2026-12-17';
const ctx = { dataEmi: EMI };
const fat = (o) => Object.assign({ nFat: '123', vOrig: '100,00', vDesc: '', vLiq: '100,00' }, o);
const dup = (n, d, v) => ({ nDup: n, dVenc: d, vDup: v });
const cob = (f, ds) => ({ fat: f === null ? undefined : fat(f), dup: ds || [] });
const erros = (n, c) => C.validar(n, c || ctx);

test('normalizar: lixo, numero, aparado', () => {
    const vazio = { fat: { nFat: '', vOrig: '', vDesc: '', vLiq: '' }, dup: [] };
    [undefined, null, 'x', 5, [], {}, { fat: 'x', dup: 'y' }].forEach(x => assert.deepStrictEqual(C.normalizar(x), vazio));
    const n = C.normalizar({ fat: { nFat: ' 55 ', vOrig: 10.5, vDesc: ' 0,50 ', vLiq: ' 10,00 ' }, dup: [{ nDup: ' 001 ', dVenc: ' 2026-12-20 ', vDup: ' 10,00 ' }] });
    assert.deepStrictEqual(n.fat, { nFat: '55', vOrig: '10.5', vDesc: '0,50', vLiq: '10,00' });
    assert.deepStrictEqual(n.dup, [{ nDup: '001', dVenc: '2026-12-20', vDup: '10,00' }]);
});

test('normalizar: duplicata em branco descartada; so uma com vencimento mantida', () => {
    const n = C.normalizar({ dup: [dup('', '', ''), dup(' ', ' ', ' '), 'lixo', null, dup('', '2026-12-20', '')] });
    assert.deepStrictEqual(n.dup, [dup('', '2026-12-20', '')]);
    assert.strictEqual(C.vazia({ dup: [dup('', '', '')] }), true);
});

test('vazia: sem fat e sem dup', () => {
    assert.strictEqual(C.vazia(undefined), true);
    assert.strictEqual(C.vazia({}), true);
    assert.strictEqual(C.vazia({ fat: { nFat: '', vOrig: '', vDesc: '', vLiq: '' }, dup: [] }), true);
    assert.strictEqual(C.vazia({ fat: { vDesc: '1' } }), false);
    assert.strictEqual(C.vazia({ dup: [dup('001', '', '')] }), false);
    assert.deepStrictEqual(C.validar({}, ctx), []);
    assert.strictEqual(C.paraXml({}), null);
});

test('validar: fatura', () => {
    const M905 = 'Cobrança: informe o número, o valor original e o valor líquido da fatura (rejeição 905).';
    assert.deepStrictEqual(erros(cob({})), []);
    assert.deepStrictEqual(erros(cob({ vDesc: '0,00' })), []);
    assert.deepStrictEqual(erros(cob({ vDesc: '0' })), []);
    // so o desconto, ou faltando um dos tres obrigatorios: 905
    assert.deepStrictEqual(erros({ fat: { vDesc: '1,00' } }), [M905]);
    assert.deepStrictEqual(erros(cob({ nFat: '' })), [M905]);
    assert.deepStrictEqual(erros(cob({ vOrig: '' })), [M905]);
    assert.deepStrictEqual(erros(cob({ vLiq: '' })), [M905]);
    // duplicata sem fatura: 905
    assert.deepStrictEqual(erros(cob(null, [dup('001', '2026-12-20', '10,00')])), [M905]);
    assert.ok(erros(cob({ nFat: 'x'.repeat(61) })).includes('Cobrança: o número da fatura deve ter de 1 a 60 caracteres.'));
    assert.deepStrictEqual(erros(cob({ nFat: 'x'.repeat(60) })), []);
    // formatos
    assert.deepStrictEqual(erros(cob({ vOrig: '1.000,00' })), ['Cobrança: o valor original da fatura deve ser em reais, sem sinal, com até 13 inteiros e 2 casas decimais.']);
    assert.deepStrictEqual(erros(cob({ vDesc: '-1' })), ['Cobrança: o desconto da fatura deve ser em reais, sem sinal, com até 13 inteiros e 2 casas decimais.']);
    assert.deepStrictEqual(erros(cob({ vLiq: '1,234' })), ['Cobrança: o valor líquido da fatura deve ser em reais, sem sinal, com até 13 inteiros e 2 casas decimais.']);
    // 901 e 902
    assert.deepStrictEqual(erros(cob({ vDesc: '100,01' })), ['Cobrança: o desconto da fatura não pode ser maior que o valor original (rejeição 901).']);
    assert.deepStrictEqual(erros(cob({ vDesc: '10,00', vLiq: '100,00' })), ['Cobrança: o valor líquido da fatura deve ser o valor original menos o desconto (R$ 90,00) (rejeição 902).']);
    assert.deepStrictEqual(erros(cob({ vDesc: '10,00', vLiq: '90,00' })), []);
    assert.deepStrictEqual(erros(cob({ vLiq: '99,99' })), ['Cobrança: o valor líquido da fatura deve ser o valor original menos o desconto (R$ 100,00) (rejeição 902).']);
});

test('validar: duplicatas', () => {
    const f = { vOrig: '100,00', vLiq: '100,00' };
    const ok = (ds, ff) => assert.deepStrictEqual(erros(cob(ff || f, ds)), []);
    const msg = (ds, m, ff) => assert.deepStrictEqual(erros(cob(ff || f, ds)), [m]);
    const tres = [dup('001', '2026-12-20', '33,33'), dup('002', '2027-01-20', '33,33'), dup('003', '2027-02-20', '33,34')];
    ok(tres);
    // 852
    msg([dup('001', '2026-12-20', '50,00'), dup('003', '2027-01-20', '50,00')], 'Cobrança: duplicata 2: o número deve ser 002; use 3 algarismos em sequência: 001, 002, 003... (rejeição 852).');
    msg([dup('002', '2026-12-20', '100,00')], 'Cobrança: duplicata 1: o número deve ser 001; use 3 algarismos em sequência: 001, 002, 003... (rejeição 852).');
    msg([dup('1', '2026-12-20', '100,00')], 'Cobrança: duplicata 1: o número deve ser 001; use 3 algarismos em sequência: 001, 002, 003... (rejeição 852).');
    // vencimentos iguais valem
    ok([dup('001', '2026-12-20', '50,00'), dup('002', '2026-12-20', '50,00')]);
    // 900
    msg([dup('001', '2026-12-16', '100,00')], 'Cobrança: duplicata 1: o vencimento não pode ser antes da emissão da nota (rejeição 900).');
    // 850
    msg([dup('001', '2027-01-20', '50,00'), dup('002', '2026-12-20', '50,00')], 'Cobrança: duplicata 2: o vencimento não pode ser antes do da duplicata anterior (rejeição 850).');
    // 797: 10 anos da emissao
    ok([dup('001', '2036-12-17', '100,00')]);
    msg([dup('001', '2036-12-18', '100,00')], 'Cobrança: duplicata 1: o vencimento passa de 10 anos da emissão (rejeição 797).');
    // vencimento ausente ou invalido
    msg([dup('001', '2026-02-30', '100,00')], 'Cobrança: duplicata 1: informe o vencimento (dia/mês/ano válidos).');
    msg([dup('001', '', '100,00')], 'Cobrança: duplicata 1: informe o vencimento (dia/mês/ano válidos).');
    // valor
    const MV = 'Cobrança: duplicata 1: o valor deve ser maior que zero, em reais, com até 13 inteiros e 2 casas decimais.';
    msg([dup('001', '2026-12-20', '0')], MV, { vOrig: '0', vLiq: '0' });
    msg([dup('001', '2026-12-20', '0,00')], MV, { vOrig: '0', vLiq: '0' });
    msg([dup('001', '2026-12-20', '')], MV);
    msg([dup('001', '2026-12-20', '1.000,00')], MV);
    // 853
    msg([dup('001', EMI, '100,00')], 'Cobrança: uma única duplicata com vencimento no dia da emissão é pagamento à vista; retire a cobrança (rejeição 853).');
    ok([dup('001', EMI, '50,00'), dup('002', EMI, '50,00')]);
    // 851 por centavos
    msg([dup('001', '2026-12-20', '33,33'), dup('002', '2027-01-20', '33,33'), dup('003', '2027-02-20', '33,33')], 'Cobrança: a soma das duplicatas (R$ 99,99) deve ser igual ao valor líquido da fatura (R$ 100,00) (rejeição 851).');
    // 851 usa o liquido (com desconto)
    ok([dup('001', '2026-12-20', '90,00')], { vOrig: '100,00', vDesc: '10,00', vLiq: '90,00' });
    // erro de formato calla as checagens de soma
    assert.deepStrictEqual(erros(cob(f, [dup('001', '2026-12-20', 'x'), dup('002', '2026-12-10', '1,00')])).filter(m => /851|850/.test(m)), []);
});

test('validar: limite de 120 duplicatas', () => {
    const mk = n => Array.from({ length: n }, (_, i) => dup(String(i + 1).padStart(3, '0'), '2026-12-20', '1,00'));
    assert.deepStrictEqual(erros(cob({ vOrig: '120,00', vLiq: '120,00' }, mk(120))), []);
    assert.ok(erros(cob({ vOrig: '121,00', vLiq: '121,00' }, mk(121))).includes('Cobrança: no máximo 120 duplicatas.'));
});

test('paraXml: centavos, vDesc ausente sem chave, vazio nulo', () => {
    assert.strictEqual(C.paraXml(undefined), null);
    const x = C.paraXml(cob({}, [dup('001', '2026-12-20', '40,05'), dup('002', '2027-01-20', '59,95')]));
    assert.deepStrictEqual(x, { fat: { nFat: '123', vOrig: 10000, vLiq: 10000 }, dup: [{ nDup: '001', dVenc: '2026-12-20', vDup: 4005 }, { nDup: '002', dVenc: '2027-01-20', vDup: 5995 }] });
    assert.ok(!('vDesc' in x.fat));
    const d = C.paraXml(cob({ vOrig: '100', vDesc: '0,50', vLiq: '99,50' }));
    assert.deepStrictEqual(d, { fat: { nFat: '123', vOrig: 10000, vDesc: 50, vLiq: 9950 }, dup: [] });
});

test('dosFinanceiro: so parcelas em aberto do pedido, ordenadas e numeradas', () => {
    const cr = [
        { id: 1, pedido_id: 12, status: 'Pendente', valor: 100, data_vencimento: '2027-02-10' },
        { id: 2, pedido_id: 12, status: 'Pago', valor: 50, data_vencimento: '2026-12-10' },
        { id: 3, pedido_id: '12', status: 'Atrasado', valor: 100.5, data_vencimento: '2027-01-10' },
        { id: 4, pedido_id: 12, status: 'Cancelado', valor: 70, data_vencimento: '2027-03-10' },
        { id: 5, pedido_id: 13, status: 'Pendente', valor: 999, data_vencimento: '2027-01-01' }
    ];
    const r = C.dosFinanceiro(cr, 12);
    assert.strictEqual(r.qtd, 2);
    assert.strictEqual(r.aviso, '');
    assert.deepStrictEqual(r.cobranca.dup, [dup('001', '2027-01-10', '100,50'), dup('002', '2027-02-10', '100,00')]);
    assert.deepStrictEqual(r.cobranca.fat, { nFat: '', vOrig: '200,50', vDesc: '', vLiq: '200,50' });
    assert.strictEqual(C.dosFinanceiro(cr, '12').qtd, 2);
});

test('dosFinanceiro: 0.1 + 0.2, sem vencimento, sem parcelas, entrada ruim', () => {
    const r = C.dosFinanceiro([{ pedido_id: 1, status: 'Pendente', valor: 0.1, data_vencimento: '2027-01-01' }, { pedido_id: 1, status: 'Pendente', valor: 0.2, data_vencimento: '2027-01-02' }], 1);
    assert.strictEqual(r.cobranca.fat.vOrig, '0,30');
    assert.strictEqual(r.cobranca.fat.vLiq, '0,30');
    const s = C.dosFinanceiro([{ pedido_id: 1, status: 'Pendente', valor: 10 }], 1);
    assert.strictEqual(s.cobranca.dup[0].dVenc, '');
    assert.strictEqual(s.qtd, 1);
    // so pagas/canceladas, de outro pedido, indefinido: sem parcelas
    [[{ pedido_id: 1, status: 'Pago', valor: 1 }, { pedido_id: 1, status: 'Cancelado', valor: 1 }], [], undefined, null, 'x'].forEach(l => {
        const v = C.dosFinanceiro(l, 1);
        assert.strictEqual(v.qtd, 0);
        assert.strictEqual(v.aviso, 'Este pedido não tem parcelas em aberto no Financeiro.');
        assert.strictEqual(C.vazia(v.cobranca), true);
    });
    assert.strictEqual(C.dosFinanceiro([null, 'x', { pedido_id: null, status: 'Pendente', valor: 1 }], 1).qtd, 0);
});

test('dosFinanceiro: ordem estavel com o mesmo vencimento', () => {
    const r = C.dosFinanceiro([{ pedido_id: 1, status: 'Pendente', valor: 1, data_vencimento: '2027-01-01' }, { pedido_id: 1, status: 'Pendente', valor: 2, data_vencimento: '2027-01-01' }], 1);
    assert.deepStrictEqual(r.cobranca.dup.map(d => d.vDup), ['1,00', '2,00']);
});

test('nFat conferido depois do tratamento do texto', () => {
    const M = 'Cobrança: o número da fatura deve ter de 1 a 60 caracteres.';
    assert.ok(erros(cob({ nFat: '\u2026'.repeat(21) })).includes(M));
    assert.ok(!erros(cob({ nFat: '\u2026'.repeat(20) })).includes(M));
});

test('dosFinanceiro: parcela com valor zero ou negativo e ignorada', () => {
    const r = C.dosFinanceiro([{ pedido_id: 1, status: 'Pendente', valor: -1.5, data_vencimento: '2027-01-01' }, { pedido_id: 1, status: 'Pendente', valor: 0, data_vencimento: '2027-01-02' }, { pedido_id: 1, status: 'Pendente', valor: 10, data_vencimento: '2027-01-03' }], 1);
    assert.strictEqual(r.qtd, 1);
    assert.deepStrictEqual(r.cobranca.dup, [dup('001', '2027-01-03', '10,00')]);
    assert.strictEqual(r.cobranca.fat.vLiq, '10,00');
    assert.strictEqual(r.aviso, '2 parcelas com valor zero ou negativo foram ignoradas.');
    const n = C.dosFinanceiro([{ pedido_id: 1, status: 'Pendente', valor: -1.5 }], 1);
    assert.strictEqual(n.qtd, 0);
    assert.ok(C.vazia(n.cobranca));
    assert.ok(n.aviso !== '');
    assert.ok(!JSON.stringify(r).includes('-'.concat('2,')));
});
