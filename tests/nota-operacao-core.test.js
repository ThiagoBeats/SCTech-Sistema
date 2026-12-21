'use strict';
const test = require('node:test');
const assert = require('node:assert');
const N = require('../js/nota-operacao-core.js');
const FE = require('../js/fiscal-empresa-core.js');

const CHAVE = '35261211222333000181550010000001231123456780';
const emp = (nat, pres) => ({ nfe: { natureza_operacao: nat, trib: { ind_pres: pres } } });
const venda = (extra) => Object.assign(N.padrao(emp('Venda de mercadoria', '0')), { indIEDest: '9' }, extra);
const tem = (erros, m) => assert.ok(erros.includes(m), m + ' em ' + JSON.stringify(erros));
const ctx = (extra) => Object.assign({ ie: '', dhEmi: '2026-12-21T10:00:00-03:00' }, extra);

test('padrao: venda usa natOp e indPres da empresa', () => {
    const op = N.padrao(emp('Venda de mercadoria', '0'));
    assert.deepStrictEqual([op.finNFe, op.tpNF, op.indFinal, op.natOp, op.indPres], ['1', '1', '1', 'Venda de mercadoria', '0']);
    assert.deepStrictEqual(op.nfref, []);
    assert.strictEqual(op.origem, null);
});

test('padrao: empresa sem nfe cai no padrao de hoje (indPres vazio, como normalizarNfe)', () => {
    const op = N.padrao({});
    assert.strictEqual(op.natOp, '');
    assert.strictEqual(op.indPres, FE.normalizarNfe({}).trib.ind_pres);
    assert.strictEqual(op.indPres, '');
});

test('padraoDeOrigem: devolucao', () => {
    const op = N.padraoDeOrigem({}, '4', { chave: CHAVE, tentativa_id: 't1', ide: { indFinal: '0', tpNF: '1' }, dest: { indIEDest: '9' } });
    assert.strictEqual(op.finNFe, '4');
    assert.strictEqual(op.tpNF, '0');
    assert.strictEqual(op.natOp, '');
    assert.strictEqual(op.indPres, '');
    assert.strictEqual(op.indFinal, '0');
    assert.strictEqual(op.indIEDest, '9');
    assert.deepStrictEqual(op.nfref, [{ tipo: 'refNFe', chave: CHAVE }]);
    assert.strictEqual(op.origem.chave, CHAVE);
    assert.strictEqual(op.origem.tentativa_id, 't1');
});

test('padraoDeOrigem: complementar e saida', () => {
    const o = { chave: CHAVE, tentativa_id: 't1', ide: { indFinal: '1' }, dest: { indIEDest: '1' } };
    assert.strictEqual(N.padraoDeOrigem({}, '2', o).tpNF, '1');
    assert.strictEqual(N.padraoDeOrigem({}, '3', o).tpNF, '1');
});

test('normalizar: aparado, nfref array e intermed objeto', () => {
    const op = N.normalizar({ natOp: '  x ', nfref: 'lixo', intermed: null, indPres: 3, origem: 'a' });
    assert.strictEqual(op.natOp, 'x');
    assert.deepStrictEqual(op.nfref, []);
    assert.deepStrictEqual(op.intermed, { cnpj: '', id: '' });
    assert.strictEqual(op.indPres, '3');
    assert.strictEqual(op.origem, null);
    assert.strictEqual(N.normalizar(null).finNFe, '');
});

test('indIEDest: derivacao', () => {
    assert.deepStrictEqual(N.indIEDestPermitidos('123456'), ['1']);
    assert.deepStrictEqual(N.indIEDestPermitidos('ISENTO'), ['2']);
    assert.deepStrictEqual(N.indIEDestPermitidos(''), ['2', '9']);
    assert.strictEqual(N.indIEDestPadrao(''), '9');
    assert.deepStrictEqual(N.indIEDestPermitidos('abc'), []);
});

test('validar: natureza obrigatoria e 60', () => {
    tem(N.validar(venda({ natOp: '' }), ctx()), 'Operação: informe a natureza da operação.');
    tem(N.validar(venda({ natOp: 'a'.repeat(61) }), ctx()), 'Operação: a natureza da operação pode ter até 60 caracteres.');
});

test('validar: finalidade 5 e 6', () => {
    tem(N.validar(venda({ finNFe: '5' }), ctx()), 'Finalidade 5 — Nota de crédito ainda não é gerada pelo sistema.');
    tem(N.validar(venda({ finNFe: '7' }), ctx()), 'Operação: finalidade inválida.');
});

test('validar: tpNF 0 so em devolucao', () => {
    const m = 'Operação: nota de entrada (tpNF 0) só vale para devolução.';
    tem(N.validar(venda({ tpNF: '0' }), ctx()), m);
    const ref = [{ tipo: 'refNFe', chave: CHAVE }];
    assert.ok(!N.validar(venda({ finNFe: '4', tpNF: '0', nfref: ref }), ctx()).includes(m));
    tem(N.validar(venda({ finNFe: '2', tpNF: '0', nfref: ref }), ctx()), m);
});

test('validar: indFinal', () => {
    tem(N.validar(venda({ indFinal: '' }), ctx()), 'Operação: escolha se o destinatário é consumidor final.');
    tem(N.validar(venda({ indFinal: '0', indIEDest: '9' }), ctx()), 'Operação: destinatário não contribuinte do ICMS precisa ser consumidor final.');
});

test('validar: indIEDest', () => {
    tem(N.validar(venda({ indIEDest: '9' }), ctx({ ie: '123456' })), 'Destinatário: com inscrição estadual informada, o indicador da IE é "1 — Contribuinte".');
    tem(N.validar(venda({ indIEDest: '1' }), ctx({ ie: '' })), 'Destinatário: contribuinte do ICMS precisa da inscrição estadual.');
    tem(N.validar(venda({ indIEDest: '9' }), ctx({ ie: 'ISENTO' })), 'Destinatário: com inscrição estadual "isento", o indicador da IE é "2 — Contribuinte isento".');
    assert.deepStrictEqual(N.validar(venda({ indIEDest: '1' }), ctx({ ie: '123456' })), []);
});

test('validar: indPres', () => {
    const m = 'Operação: escolha o indicador de presença.';
    tem(N.validar(venda({ indPres: '' }), ctx()), m);
    tem(N.validar(venda({ indPres: '7' }), ctx()), m);
});

test('validar: intermediador', () => {
    tem(N.validar(venda({ indPres: '2' }), ctx()), 'Operação: informe se houve intermediador (obrigatório para presença 2, 3, 4 ou 9).');
    tem(N.validar(venda({ indPres: '0', indIntermed: '0' }), ctx()), 'Operação: o intermediador só se informa nas presenças 2, 3, 4 ou 9.');
    tem(N.validar(venda({ indPres: '2', indIntermed: '1' }), ctx()), 'Intermediador: informe o CNPJ.');
    tem(N.validar(venda({ indPres: '2', indIntermed: '1', intermed: { cnpj: '11222333000180', id: 'LOJA-01' } }), ctx()), 'Intermediador: CNPJ inválido.');
    tem(N.validar(venda({ indPres: '2', indIntermed: '1', intermed: { cnpj: '11222333000181', id: 'a' } }), ctx()), 'Intermediador: informe o identificador cadastrado (2 a 60 caracteres).');
    const ok = N.validar(venda({ indPres: '2', indIntermed: '1', intermed: { cnpj: '11222333000181', id: 'LOJA-01' } }), ctx());
    assert.ok(!ok.some(m => m.startsWith('Intermediador') || m.includes('intermediador')), JSON.stringify(ok));
    assert.deepStrictEqual(N.validar(venda({ indPres: '2', indIntermed: '0' }), ctx()), []);
});

test('validar: dhSaiEnt', () => {
    tem(N.validar(venda({ dhSaiEnt: '2026-12-21T25:00' }), ctx()), 'Operação: data/hora de saída inválida.');
    tem(N.validar(venda({ dhSaiEnt: '2026-12-21T09:00' }), ctx()), 'Operação: a data/hora de saída não pode ser anterior à emissão.');
    assert.deepStrictEqual(N.validar(venda({ dhSaiEnt: '2026-12-21T11:00' }), ctx()), []);
});

test('validar: finalidade 2, 3 e 4 sem referencia', () => {
    tem(N.validar(venda({ finNFe: '4', tpNF: '0' }), ctx()), 'Operação: a finalidade 4 exige pelo menos uma nota referenciada.');
    const op = N.padraoDeOrigem({}, '4', { chave: CHAVE, tentativa_id: 't', ide: { indFinal: '1' }, dest: { indIEDest: '9' } });
    op.natOp = 'Devolução'; op.indPres = '0';
    assert.deepStrictEqual(N.validar(op, ctx()), []);
});

test('validar: venda completa sem erros', () => {
    assert.deepStrictEqual(N.validar(venda({ indIEDest: '9', indFinal: '1', indPres: '0' }), ctx()), []);
});

// ---------- Task 3: chave, notas referenciadas e CFOP ----------
const NX = require('../js/nfe-xml-core.js');
const CFOP = require('../js/tabelas-fiscais/cfop.js');
const CH_SIG = '35261211222333000181550010000001231000000002';
const comDv = c43 => c43 + NX.dv(c43);
const nref = (r, ctx) => N.validarNfref([r], ctx);
const cfopDe = ini => CFOP.itens.find(i => i.codigo[0] === ini).codigo;

test('chave: valida', () => {
    assert.deepStrictEqual(N.chaveValida(CHAVE, { modelos: ['55', '65'] }), { ok: true, motivo: '' });
    assert.strictEqual(N.chaveValida(CHAVE.slice(0, 43) + '1').motivo, 'dv');
    assert.strictEqual(N.chaveValida(CHAVE.slice(0, 43)).motivo, 'tamanho');
    assert.strictEqual(N.chaveValida('00' + CHAVE.slice(2)).motivo, 'uf');
    assert.strictEqual(N.chaveValida(comDv('3526131122233300018155001000000123112345678')).motivo, 'mes');
    assert.strictEqual(N.chaveValida(comDv('3526121122233300018157001000000123112345678'), { modelos: ['55', '65'] }).motivo, 'modelo');
});

test('nfref: refNFe', () => {
    assert.deepStrictEqual(nref({ tipo: 'refNFe', chave: CHAVE }), []);
    assert.deepStrictEqual(nref({ tipo: 'refNFe', chave: CHAVE.slice(0, 40) }), ['Nota referenciada 1: a chave de acesso deve ter 44 caracteres.']);
    assert.deepStrictEqual(nref({ tipo: 'refNFe', chave: CHAVE.slice(0, 43) + '1' }), ['Nota referenciada 1: o d\u00edgito verificador da chave est\u00e1 errado.']);
    assert.deepStrictEqual(nref({ tipo: 'refNFe', chave: comDv('3526121122233300018157001000000123112345678') }), ['Nota referenciada 1: o modelo da chave \u00e9 57; aqui vale 55 ou 65.']);
    assert.deepStrictEqual(nref({ tipo: 'refNFe', chave: '00' + CHAVE.slice(2) }), ['Nota referenciada 1: a UF da chave n\u00e3o existe.']);
    assert.deepStrictEqual(nref({ tipo: 'refNFe', chave: comDv('3526131122233300018155001000000123112345678') }), ['Nota referenciada 1: o m\u00eas da chave \u00e9 inv\u00e1lido.']);
});

test('nfref: refNFeSig', () => {
    assert.deepStrictEqual(nref({ tipo: 'refNFeSig', chave: CHAVE }), ['Nota referenciada 1: a chave sem sigilo deve ter o c\u00f3digo num\u00e9rico 00000000.']);
    assert.deepStrictEqual(nref({ tipo: 'refNFeSig', chave: CH_SIG }), []);
});

test('nfref: refCTe', () => {
    assert.deepStrictEqual(nref({ tipo: 'refCTe', chave: CHAVE }), ['Nota referenciada 1: o modelo da chave \u00e9 55; aqui vale 57 ou 67.']);
    assert.deepStrictEqual(nref({ tipo: 'refCTe', chave: comDv('3526121122233300018157001000000123112345678') }), []);
});

test('nfref: refNF', () => {
    const ok = { tipo: 'refNF', cUF: '35', aamm: '2612', cnpj: '11222333000181', mod: '01', serie: '1', nNF: '123' };
    assert.deepStrictEqual(nref(ok), []);
    const msg = (campos, m) => assert.deepStrictEqual(nref(Object.assign({}, ok, campos)), ['Nota referenciada 1: ' + m]);
    msg({ aamm: '2613' }, 'informe o m\u00eas e o ano (AAMM) com m\u00eas de 01 a 12.');
    msg({ mod: '03' }, 'modelo: escolha 01 (NF 1/1A) ou 02.');
    msg({ serie: '1000' }, 's\u00e9rie de 0 a 999.');
    msg({ nNF: '0' }, 'n\u00famero de 1 a 999999999.');
    msg({ cUF: '99' }, 'informe a UF do emitente.');
    msg({ cnpj: '11222333000182' }, 'CNPJ do emitente inv\u00e1lido.');
});

test('nfref: refNFP', () => {
    const ok = { tipo: 'refNFP', cUF: '35', aamm: '2612', cnpj: '11222333000181', ie: 'ISENTO', mod: '04', serie: '0', nNF: '5' };
    assert.deepStrictEqual(nref(ok), []);
    const msg = (campos, m) => assert.deepStrictEqual(nref(Object.assign({}, ok, campos)), ['Nota referenciada 1: ' + m]);
    msg({ cpf: '52998224725' }, 'informe CNPJ ou CPF do produtor (um s\u00f3).');
    msg({ ie: '1' }, 'inscri\u00e7\u00e3o estadual: "ISENTO" ou de 2 a 14 d\u00edgitos.');
    msg({ mod: '02' }, 'modelo: escolha 01 (NF avulsa) ou 04 (NF de produtor).');
    assert.deepStrictEqual(nref(Object.assign({}, ok, { cnpj: '', cpf: '52998224725' })), []);
    msg({ cnpj: '', cpf: '11111111111' }, 'CPF do produtor inv\u00e1lido.');
});

test('nfref: refECF', () => {
    const ok = { tipo: 'refECF', mod: '2D', nECF: '1', nCOO: '123456' };
    assert.deepStrictEqual(nref(ok), []);
    const msg = (campos, m) => assert.deepStrictEqual(nref(Object.assign({}, ok, campos)), ['Nota referenciada 1: ' + m]);
    msg({ mod: '2A' }, 'modelo: escolha 2B, 2C ou 2D.');
    msg({ nECF: '1234' }, 'n\u00famero do ECF de 1 a 3 d\u00edgitos.');
    msg({ nCOO: '1234567' }, 'COO de 1 a 6 d\u00edgitos.');
});

test('nfref: duplicada e limite', () => {
    const a = { tipo: 'refNFe', chave: CHAVE };
    assert.deepStrictEqual(N.validarNfref([a, { tipo: 'refNFe', chave: CHAVE }]), ['Nota referenciada 2: j\u00e1 foi informada acima.']);
    const muitas = Array.from({ length: 1000 }, (_, i) => ({ tipo: 'refECF', mod: '2D', nECF: '1', nCOO: String(i + 1) }));
    assert.deepStrictEqual(N.validarNfref(muitas), ['Opera\u00e7\u00e3o: no m\u00e1ximo 999 notas referenciadas.']);
    assert.deepStrictEqual(N.validarNfref([{ tipo: 'x' }]), ['Nota referenciada 1: escolha o tipo da nota referenciada.']);
});

test('cfop: casos', () => {
    const c5 = cfopDe('5'), c6 = cfopDe('6'), c1 = cfopDe('1'), c2 = cfopDe('2'), c3 = cfopDe('3'), c7 = cfopDe('7');
    const v = (cfop, extra) => N.validarCfop(Object.assign({ cfop, item: 1, tpNF: '1', idDest: '1', data: '2026-12-21', tabela: CFOP }, extra));
    assert.strictEqual(v(''), 'Item 1: informe o CFOP.');
    assert.ok(!CFOP.itens.some(i => i.codigo === '5000'));
    assert.strictEqual(v('5000'), 'Item 1: o CFOP 5000 n\u00e3o existe na tabela oficial.');
    assert.strictEqual(v(c1), 'Item 1: nota de sa\u00edda pede CFOP come\u00e7ando com 5 ou 6.');
    assert.strictEqual(v(c5, { tpNF: '0' }), 'Item 1: nota de entrada pede CFOP come\u00e7ando com 1 ou 2.');
    assert.strictEqual(v(c7), 'Item 1: CFOP ' + c7 + ' (opera\u00e7\u00e3o com o exterior) ainda n\u00e3o \u00e9 gerado pelo sistema.');
    assert.strictEqual(v(c3, { tpNF: '0' }), 'Item 1: CFOP ' + c3 + ' (opera\u00e7\u00e3o com o exterior) ainda n\u00e3o \u00e9 gerado pelo sistema.');
    assert.strictEqual(v(c6, { idDest: '1' }), 'Item 1: opera\u00e7\u00e3o dentro do estado pede CFOP interno (1xxx ou 5xxx); o CFOP ' + c6 + ' \u00e9 interestadual.');
    assert.strictEqual(v(c5, { idDest: '2' }), 'Item 1: opera\u00e7\u00e3o interestadual pede CFOP interestadual (2xxx ou 6xxx); o CFOP ' + c5 + ' \u00e9 interno.');
    assert.strictEqual(v(c2, { tpNF: '0', idDest: '1' }), 'Item 1: opera\u00e7\u00e3o dentro do estado pede CFOP interno (1xxx ou 5xxx); o CFOP ' + c2 + ' \u00e9 interestadual.');
    assert.strictEqual(v(c5), '');
    assert.strictEqual(v(c6, { idDest: '2' }), '');
    const fut = { itens: [{ codigo: '5949', descricao: 'x', inicio: '2027-01-01' }] };
    assert.strictEqual(v('5949', { tabela: fut }), 'Item 1: o CFOP 5949 s\u00f3 vale a partir de 01/01/2027.');
    const velho = { itens: [{ codigo: '5949', descricao: 'x', inicio: '2000-01-01', fim: '2020-05-31' }] };
    assert.strictEqual(v('5949', { tabela: velho }), 'Item 1: o CFOP 5949 deixou de valer em 31/05/2020.');
});

test('ehVenda: sem finalidade ou finalidade 1 e a nota do pedido; 2, 3 e 4 nao', () => {
    const O = require('../js/nota-operacao-core.js');
    assert.strictEqual(O.ehVenda({}), true);
    assert.strictEqual(O.ehVenda({ finalidade: '' }), true);
    assert.strictEqual(O.ehVenda({ finalidade: '1' }), true);
    assert.strictEqual(O.ehVenda({ finalidade: 1 }), true);
    ['2', '3', '4'].forEach(f => assert.strictEqual(O.ehVenda({ finalidade: f }), false, f));
});

test('fin-notas: _nfEhVenda e _nfContaNoTotal seguem a mesma regra do nucleo', () => {
    const O = require('../js/nota-operacao-core.js');
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'js', 'fin-notas.js'), 'utf8');
    const pega = nome => new Function('return ' + /=\s*(n\s*=>[^;\n]*);/.exec(new RegExp('const ' + nome + '\\s*=\\s*(n\\s*=>[^;\\n]*);').exec(src) ? src.match(new RegExp('const ' + nome + '\\s*=\\s*(n\\s*=>[^;\\n]*);'))[0] : '')[1])();
    const venda = pega('_nfEhVenda'), conta = pega('_nfContaNoTotal');
    const casos = [undefined, null, {}, { finalidade: '' }, { finalidade: '1' }, { finalidade: 1 }, { finalidade: '2', tp_nf: '1' }, { finalidade: '3', tp_nf: '1' }, { finalidade: '4', tp_nf: '0' }, { tp_nf: '0' }, { tp_nf: '1' }];
    casos.forEach(c => { assert.strictEqual(venda(c), O.ehVenda(c), JSON.stringify(c)); assert.strictEqual(conta(c), O.contaNoTotal(c), JSON.stringify(c)); });
    assert.strictEqual(O.contaNoTotal({ finalidade: '4', tp_nf: '0' }), false);
    assert.strictEqual(O.contaNoTotal({ finalidade: '2', tp_nf: '1' }), true);
});

test('chaveValida: chave oficial de exemplo (independente do gerador) passa; digito verificador trocado nao', () => {
    const O = require('../js/nota-operacao-core.js');
    const oficial = '35080599999090910270550010000000015180051273';
    assert.deepStrictEqual(O.chaveValida(oficial, { modelos: ['55'] }), { ok: true, motivo: '' });
    const ruim = oficial.slice(0, 43) + '4';
    const r = O.chaveValida(ruim, { modelos: ['55'] });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.motivo, 'dv');
});

test('app.js: _notaEhVendaApp (sem fin-notas.js na pagina) segue a mesma regra do nucleo e nao usa _nfEhVenda', () => {
    const O = require('../js/nota-operacao-core.js');
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'js', 'app.js'), 'utf8');
    assert.ok(!/_nfEhVenda/.test(src), 'app.js nao pode depender de nome definido so em fin-notas.js');
    const m = /function _notaEhVendaApp\(n\) \{ return ([^\n]*?); \}/.exec(src);
    assert.ok(m, '_notaEhVendaApp nao encontrada');
    const casos = [undefined, null, {}, { finalidade: '' }, { finalidade: '1' }, { finalidade: 1 }, { finalidade: '2' }, { finalidade: '3' }, { finalidade: '4' }];
    [undefined, O].forEach(core => {
        const f = new Function('NotaOperacaoCore', 'n', 'return ' + m[1].replace(/typeof NotaOperacaoCore !== 'undefined'/, 'true && typeof NotaOperacaoCore !== "undefined" && NotaOperacaoCore'));
        casos.forEach(c => assert.strictEqual(!!f(core, c), O.ehVenda(c), JSON.stringify(c)));
    });
});
