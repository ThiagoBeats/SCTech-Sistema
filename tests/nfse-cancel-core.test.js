'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/nfse-cancel-core.js');

const CH = '410690221' + '12345678000195' + '0000000000000000042612' + '00001';
const AGORA = new Date('2026-12-01T13:00:00Z');
const base = o => Object.assign({ chave: CH, cnpj: '12345678000195', ambiente: 'testes', cMotivo: '1', xMotivo: 'Valor do serviço digitado errado', agora: AGORA }, o);

test('montarPedidoCancelamento: Id PRE + chave + 101101 (59 caracteres) e a ordem do XSD', () => {
    const r = C.montarPedidoCancelamento(base());
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.id, 'PRE' + CH + '101101');
    assert.strictEqual(r.id.length, 59);
    assert.ok(r.xml.includes('<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infPedReg Id="' + r.id + '">'));
    assert.ok(r.xml.includes('<tpAmb>2</tpAmb><verAplic>SCTech-1.0</verAplic><dhEvento>2026-12-01T09:58:00-03:00</dhEvento><CNPJAutor>12345678000195</CNPJAutor><chNFSe>' + CH + '</chNFSe><e101101><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>1</cMotivo><xMotivo>Valor do serviço digitado errado</xMotivo></e101101></infPedReg></pedRegEvento>'));
});
test('montarPedidoCancelamento: produção grava tpAmb 1; CPF de 11 dígitos vira CPFAutor', () => {
    assert.ok(C.montarPedidoCancelamento(base({ ambiente: 'producao' })).xml.includes('<tpAmb>1</tpAmb>'));
    assert.ok(C.montarPedidoCancelamento(base({ cnpj: '12345678909' })).xml.includes('<CPFAutor>12345678909</CPFAutor>'));
});
test('montarPedidoCancelamento: motivo vazio ou fora da tabela não é presumido (erro, nada montado)', () => {
    for (const m of ['', '3', undefined]) assert.deepStrictEqual(C.montarPedidoCancelamento(base({ cMotivo: m })), { ok: false, erros: ['Cancelamento: escolha o motivo.'] });
});
test('montarPedidoCancelamento: justificativa de 15 a 255 caracteres depois do trim; quebras viram espaço; &<> escapados', () => {
    const msg = 'Cancelamento: a justificativa deve ter de 15 a 255 caracteres.';
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: '  curta demais  ' })).erros, [msg]);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(14) })).erros, [msg]);
    assert.strictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(15) })).ok, true);
    assert.strictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(255) })).ok, true);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(256) })).erros, [msg]);
    const r = C.montarPedidoCancelamento(base({ xMotivo: '  Preço & prazo <errados>\r\nno pedido  ' }));
    assert.ok(r.xml.includes('<xMotivo>Preço &amp; prazo &lt;errados&gt; no pedido</xMotivo>'));
});
test('montarPedidoCancelamento: chave, autor e ambiente inválidos', () => {
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ chave: '123' })).erros, ['Cancelamento: a chave de acesso da NFS-e é inválida.']);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ cnpj: '123' })).erros, ['Cancelamento: o CNPJ da empresa é inválido.']);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ ambiente: 'x' })).erros, ['Cancelamento: ambiente inválido.']);
});
test('orientacao (cancelamento): E0822/E0823 mandam para o Emissor Nacional; E0827/E0820/E0844 mandam ao contador; código desconhecido não inventa nada', () => {
    const o = (c, ctx) => C.orientacao([{ codigo: c, descricao: 'x', complemento: '' }], ctx || 'cancelamento');
    const ANALISE = 'O município exige análise fiscal para este cancelamento. Peça o cancelamento no Emissor Nacional (nfse.gov.br).';
    const CONTADOR = 'A Receita não permite o cancelamento agora (veja a mensagem dela acima). Fale com o contador.';
    assert.deepStrictEqual([o('E0822'), o('E0823')], [[ANALISE], [ANALISE]]);
    assert.deepStrictEqual([o('E0827'), o('E0820'), o('E0844')], [[CONTADOR], [CONTADOR], [CONTADOR]]);
    assert.deepStrictEqual(o('E9999'), []);
    assert.deepStrictEqual(o('E0822', 'substituicao'), []);   // o contexto importa
});
test('orientacao (substituição): E0046, E0050, E0068 e E0059 a E0064', () => {
    const o = c => C.orientacao([{ codigo: c, descricao: 'x', complemento: '' }], 'substituicao');
    assert.deepStrictEqual(o('E0046'), ['Esta NFS-e já está cancelada: não pode ser substituída.']);
    assert.deepStrictEqual(o('E0050'), ['O prazo do município para substituir esta NFS-e acabou. Fale com o contador.']);
    assert.deepStrictEqual(o('E0068'), ['Há uma análise fiscal pendente para esta NFS-e. Fale com o contador.']);
    const SN = ['Com o Simples Nacional/MEI, alguns campos da nota (competência, serviço, local, tomador, valor) não podem mudar na substituição. Confira com o contador.'];
    for (const c of ['E0059', 'E0060', 'E0061', 'E0062', 'E0063', 'E0064']) assert.deepStrictEqual(o(c), SN);
});
