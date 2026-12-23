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
    // 3c3: 5 e 6 deixam de ter a pendencia "ainda nao e gerada"; sem o tipo, falta so ele
    const e5 = N.validar(venda({ finNFe: '5' }), ctx());
    assert.ok(!e5.some(m => /ainda n\u00e3o \u00e9 gerada/.test(m)), JSON.stringify(e5));
    tem(e5, 'Operação: informe o tipo da nota de crédito (tpNFCredito).');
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
    for (const f of ['2', '4']) assert.ok(!N.validar(venda({ finNFe: f, tpNF: f === '4' ? '0' : '1' }), ctx()).includes('Operação: a finalidade ' + f + ' exige pelo menos uma nota referenciada.'));
    for (const f of ['3', '5', '6']) tem(N.validar(venda({ finNFe: f, tpNFCredito: '04', tpNFDebito: '04' }), ctx()), 'Operação: a finalidade ' + f + ' exige pelo menos uma nota referenciada.');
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
    assert.strictEqual(v(c7, { idDest: '' }), '');
    assert.strictEqual(v(c3, { tpNF: '0', idDest: '' }), '');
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
    const casos = [undefined, null, {}, { finalidade: '' }, { finalidade: '1' }, { finalidade: 1 }, { finalidade: '2', tp_nf: '1' }, { finalidade: '3', tp_nf: '1' }, { finalidade: '4', tp_nf: '0' }, { tp_nf: '0' }, { tp_nf: '1' }, { finalidade: '5', tp_nf: '1' }, { finalidade: '6', tp_nf: '1' }, { finalidade: 5, tp_nf: '0' }];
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

// ---------- NF-e 3b, Task 1: exterior, exporta, detExport e CFOP com idDest 3 ----------
const PAISES = require('../js/tabelas-fiscais/paises.js');
const paisVig = PAISES.itens.find(i => !i.fim && i.codigo !== '1058');
const paisVenc = PAISES.itens.find(i => i.fim);
const brData = iso => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
const opEx = (cPais, idEstrangeiro) => ({ exterior: { cPais, idEstrangeiro } });
const vEx = (op, extra) => N.validarExterior(op, Object.assign({ ufDest: 'EX', data: '2026-12-21' }, extra));

test('normalizar: exterior e exporta sempre objetos', () => {
    const v = N.normalizar({});
    assert.deepStrictEqual(v.exterior, { cPais: '', idEstrangeiro: '' });
    assert.deepStrictEqual(v.exporta, { UFSaidaPais: '', xLocExporta: '', xLocDespacho: '' });
    const l = N.normalizar({ exterior: 5, exporta: [] });
    assert.deepStrictEqual(l.exterior, { cPais: '', idEstrangeiro: '' });
    assert.deepStrictEqual(l.exporta, { UFSaidaPais: '', xLocExporta: '', xLocDespacho: '' });
    const a = N.normalizar({ exterior: { cPais: ' 0132 ', idEstrangeiro: ' AB12345 ' }, exporta: { UFSaidaPais: ' SP ', xLocExporta: ' Santos ', xLocDespacho: ' x ' } });
    assert.deepStrictEqual(a.exterior, { cPais: '0132', idEstrangeiro: 'AB12345' });
    assert.deepStrictEqual(a.exporta, { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: 'x' });
    assert.strictEqual(N.UF_EXTERIOR, 'EX');
    assert.strictEqual(N.MUN_EXTERIOR, '9999999');
    assert.strictEqual(N.PAIS_BRASIL, '1058');
    assert.strictEqual(N.MAX_DET_EXPORT, 500);
});

test('padraoDeOrigem: copia pais e idEstrangeiro', () => {
    const op = N.padraoDeOrigem({}, '4', { chave: CHAVE, tentativa_id: 't1', dest: { cPais: paisVig.codigo, idEstrangeiro: 'AB12345' } });
    assert.deepStrictEqual(op.exterior, { cPais: paisVig.codigo, idEstrangeiro: 'AB12345' });
    assert.deepStrictEqual(N.padraoDeOrigem({}, '4', { chave: CHAVE }).exterior, { cPais: '', idEstrangeiro: '' });
});

test('exterior: casos', () => {
    const P = 'Destinat\u00e1rio no exterior: ';
    assert.deepStrictEqual(vEx(opEx('', '')), [P + 'escolha o pa\u00eds.']);
    assert.ok(!PAISES.itens.some(i => i.codigo === '9999'));
    assert.deepStrictEqual(vEx(opEx('9999', '')), [P + 'o pa\u00eds 9999 n\u00e3o existe na tabela oficial.']);
    assert.deepStrictEqual(vEx(opEx(paisVenc.codigo, '')), [P + 'o pa\u00eds ' + paisVenc.codigo + ' \u2014 ' + paisVenc.descricao + ' deixou de valer em ' + brData(paisVenc.fim) + '.']);
    const fut = { paises: { itens: [{ codigo: '0132', descricao: 'AFEGANISTAO', inicio: '2027-01-01' }] } };
    assert.deepStrictEqual(vEx(opEx('0132', ''), { tabelas: fut }), [P + 'o pa\u00eds 0132 \u2014 AFEGANISTAO s\u00f3 vale a partir de 01/01/2027.']);
    assert.deepStrictEqual(vEx(opEx('1058', '')), [P + 'o pa\u00eds n\u00e3o pode ser o Brasil; para destinat\u00e1rio no Brasil desligue "Destinat\u00e1rio no exterior".']);
    const msgId = P + 'o documento no exterior (idEstrangeiro) deve ter de 5 a 20 caracteres, sem espa\u00e7os.';
    ['AB 123', '1234', 'A'.repeat(21)].forEach(id => assert.deepStrictEqual(vEx(opEx(paisVig.codigo, id)), [msgId], id));
    assert.deepStrictEqual(vEx(opEx(paisVig.codigo, 'AB12345')), []);
    assert.deepStrictEqual(vEx(opEx(paisVig.codigo, 'A'.repeat(20))), []);
    assert.deepStrictEqual(vEx(opEx(paisVig.codigo, '')), []);
});

test('exterior: UF do Brasil com dados do exterior', () => {
    const m = 'Destinat\u00e1rio: pa\u00eds e documento no exterior s\u00f3 valem com o destinat\u00e1rio no exterior.';
    assert.deepStrictEqual(N.validarExterior(opEx(paisVig.codigo, ''), { ufDest: 'SP', data: '2026-12-21' }), [m]);
    assert.deepStrictEqual(N.validarExterior(opEx('', 'AB12345'), { ufDest: 'SP', data: '2026-12-21' }), [m]);
    assert.deepStrictEqual(N.validarExterior(opEx('', ''), { ufDest: 'SP', data: '2026-12-21' }), []);
});

test('validar: exterior forca indIEDest 9', () => {
    const P = 'Destinat\u00e1rio no exterior: ';
    tem(N.validar(venda({ indIEDest: '2' }), ctx({ ie: '', exterior: true })), P + 'o indicador da IE \u00e9 "9 \u2014 N\u00e3o contribuinte".');
    const ok = N.validar(venda({ indIEDest: '9' }), ctx({ ie: '', exterior: true }));
    assert.ok(!ok.some(m => m.startsWith('Destinat\u00e1rio')), JSON.stringify(ok));
    tem(N.validar(venda({ indIEDest: '9' }), ctx({ ie: '123', exterior: true })), P + 'n\u00e3o tem inscri\u00e7\u00e3o estadual; deixe a IE em branco.');
    // sem exterior segue a regra da 3a
    tem(N.validar(venda({ indIEDest: '1' }), ctx({ ie: '' })), 'Destinat\u00e1rio: contribuinte do ICMS precisa da inscri\u00e7\u00e3o estadual.');
});

test('exporta: casos', () => {
    const E = (exporta, idDest, tpNF) => N.validarExporta(Object.assign(venda({ tpNF: tpNF || '1' }), { exporta }), { idDest });
    const vazio = { UFSaidaPais: '', xLocExporta: '', xLocDespacho: '' };
    assert.deepStrictEqual(E(vazio, '3'), []);
    assert.deepStrictEqual(E(Object.assign({}, vazio, { xLocDespacho: 'Porto' }), '3'),
        ['Exporta\u00e7\u00e3o: informe a UF de sa\u00edda do Pa\u00eds.', 'Exporta\u00e7\u00e3o: informe o local de exporta\u00e7\u00e3o (1 a 60 caracteres).']);
    assert.deepStrictEqual(E({ UFSaidaPais: 'EX', xLocExporta: 'Santos', xLocDespacho: '' }, '3'),
        ['Exporta\u00e7\u00e3o: a UF de sa\u00edda do Pa\u00eds deve ser uma das 27 UFs (n\u00e3o vale EX).']);
    assert.deepStrictEqual(E({ UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: 'a'.repeat(61) }, '3'),
        ['Exporta\u00e7\u00e3o: o local de despacho pode ter at\u00e9 60 caracteres.']);
    const so = 'Exporta\u00e7\u00e3o: o local de exporta\u00e7\u00e3o s\u00f3 se informa em nota de sa\u00edda para o exterior.';
    const ok = { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: '' };
    assert.deepStrictEqual(E(ok, '1'), [so]);
    assert.deepStrictEqual(E(ok, '3', '0'), [so]);
    assert.deepStrictEqual(E(ok, '3', '1'), []);
    assert.deepStrictEqual(E(vazio, '1'), []);
});

test('detExport: casos', () => {
    const D = lista => N.validarDetExport(lista, { item: 2 });
    const P = 'Item 2, exporta\u00e7\u00e3o 1: ';
    const cheio = { nDraw: '', nRE: '123456789012', chNFe: CHAVE, qExport: '1,5' };
    assert.deepStrictEqual(D([]), []);
    assert.deepStrictEqual(D([{ nDraw: 'a'.repeat(20) }]), []);
    assert.deepStrictEqual(D([{ nDraw: 'a'.repeat(21) }]), [P + 'o ato concess\u00f3rio de drawback (nDraw) pode ter de 1 a 20 caracteres.']);
    assert.deepStrictEqual(D([cheio]), []);
    assert.strictEqual(N.qExportXml('1,5'), '1.5000');
    assert.deepStrictEqual(D([{ nRE: '123456789012' }]), [P + 'informe o registro de exporta\u00e7\u00e3o (nRE), a chave de acesso e a quantidade exportada juntos, ou deixe os tr\u00eas em branco.']);
    assert.deepStrictEqual(D([Object.assign({}, cheio, { nRE: '1234567890123' })]), [P + 'o registro de exporta\u00e7\u00e3o (nRE) deve ter de 1 a 12 d\u00edgitos.']);
    assert.deepStrictEqual(D([Object.assign({}, cheio, { chNFe: CHAVE.slice(0, 43) + '1' })]), [P + 'o d\u00edgito verificador da chave est\u00e1 errado.']);
    const ch65 = comDv(CHAVE.slice(0, 20) + '65' + CHAVE.slice(22, 43));
    assert.deepStrictEqual(D([Object.assign({}, cheio, { chNFe: ch65 })]), [P + 'o modelo da chave \u00e9 65; aqui vale 55.']);
    const mq = P + 'a quantidade exportada (qExport) deve ser maior que zero, com at\u00e9 11 inteiros e 4 casas decimais.';
    ['0', '1,23456', '123456789012'].forEach(q => assert.deepStrictEqual(D([Object.assign({}, cheio, { qExport: q })]), [mq], q));
    const v500 = Array.from({ length: 500 }, () => Object.assign({}, cheio));
    assert.deepStrictEqual(D(v500), []);
    assert.deepStrictEqual(D(v500.concat([cheio])), ['Item 2: no m\u00e1ximo 500 registros de exporta\u00e7\u00e3o.']);
});

test('detExport: normalizar e qExportXml', () => {
    assert.deepStrictEqual(N.normalizarDetExport([{ nDraw: ' 12 ', nRE: '12-34', chNFe: ' ' + CHAVE.toLowerCase() + ' ', qExport: ' 1,5 ' }, null]),
        [{ nDraw: '12', nRE: '1234', chNFe: CHAVE, qExport: '1,5' }]);
    assert.deepStrictEqual(N.normalizarDetExport(5), []);
    assert.strictEqual(N.qExportXml('2'), '2.0000');
    assert.strictEqual(N.qExportXml('0,0001'), '0.0001');
    assert.strictEqual(N.qExportXml('12.345'), '12.3450');
    ['0', '0,0000', '', 'a', '1,23456', '123456789012', '-1'].forEach(q => assert.strictEqual(N.qExportXml(q), '', q));
});

test('cfop: idDest 3', () => {
    const c5 = cfopDe('5'), c6 = cfopDe('6'), c3 = cfopDe('3'), c7 = cfopDe('7');
    const v = (cfop, extra) => N.validarCfop(Object.assign({ cfop, item: 1, tpNF: '1', idDest: '3', data: '2026-12-21', tabela: CFOP }, extra));
    assert.strictEqual(v(c7), '');
    assert.strictEqual(v(c5), 'Item 1: opera\u00e7\u00e3o com o exterior (sa\u00edda) pede CFOP come\u00e7ando com 7; o CFOP ' + c5 + ' n\u00e3o \u00e9 de exporta\u00e7\u00e3o.');
    assert.strictEqual(v(c3, { tpNF: '0' }), '');
    assert.strictEqual(v(c7, { tpNF: '0' }), 'Item 1: devolu\u00e7\u00e3o de opera\u00e7\u00e3o com o exterior pede CFOP come\u00e7ando com 3; o CFOP ' + c7 + ' n\u00e3o \u00e9 de importa\u00e7\u00e3o.');
    ['1', '2'].forEach(d => {
        assert.strictEqual(v(c7, { idDest: d }), 'Item 1: o CFOP ' + c7 + ' \u00e9 de opera\u00e7\u00e3o com o exterior, mas o destinat\u00e1rio est\u00e1 no Brasil.');
        assert.strictEqual(v(c3, { idDest: d, tpNF: '0' }), 'Item 1: o CFOP ' + c3 + ' \u00e9 de opera\u00e7\u00e3o com o exterior, mas o destinat\u00e1rio est\u00e1 no Brasil.');
    });
    assert.strictEqual(v(c7, { idDest: '' }), '');
    assert.strictEqual(v(c3, { idDest: '', tpNF: '0' }), '');
    assert.strictEqual(v(c6, { idDest: '' }), '');
});

test('fix 1: qExportXml tira zeros a esquerda', () => {
    assert.strictEqual(N.qExportXml('007'), '7.0000');
    assert.strictEqual(N.qExportXml('0,5'), '0.5000');
    assert.strictEqual(N.qExportXml('00,5'), '0.5000');
    assert.strictEqual(N.qExportXml('010,25'), '10.2500');
    assert.strictEqual(N.qExportXml('0'), '');
});

test('fix 2: cfop idDest 3 com tpNF fora de 0 e 1 nao da mensagem de exterior', () => {
    const c5 = cfopDe('5');
    const v = tp => N.validarCfop({ cfop: c5, item: 1, tpNF: tp, idDest: '3', data: '2026-12-21', tabela: CFOP });
    assert.strictEqual(v(''), '');
    assert.strictEqual(v('2'), '');
});

test('fix 3: registro de exportacao todo vazio e ignorado', () => {
    assert.deepStrictEqual(N.validarDetExport([{ nDraw: '', nRE: '', chNFe: '', qExport: '' }, {}], { item: 2 }), []);
    assert.deepStrictEqual(N.normalizarDetExport([{ nDraw: ' ', nRE: '', chNFe: '', qExport: '' }, {}, { nDraw: '1' }]),
        [{ nDraw: '1', nRE: '', chNFe: '', qExport: '' }]);
});

// ---------- reforma: cMunFGIBS e cIndOp (NF-e parte 3c2a) ----------
const R = (reforma, extra) => N.normalizar(Object.assign({ indPres: '5', reforma }, extra));
const MSG_PRES = 'Opera\u00e7\u00e3o: o munic\u00edpio do fato gerador do IBS/CBS (cMunFGIBS) s\u00f3 se informa com a presen\u00e7a "5 \u2014 Opera\u00e7\u00e3o presencial, fora do estabelecimento"; apague o munic\u00edpio ou mude a presen\u00e7a.';
const MSG_7 = 'Opera\u00e7\u00e3o: o munic\u00edpio do fato gerador do IBS/CBS (cMunFGIBS) deve ter 7 d\u00edgitos.';
const MSG_EXT = 'Opera\u00e7\u00e3o: o munic\u00edpio do fato gerador do IBS/CBS (cMunFGIBS) n\u00e3o vale para destinat\u00e1rio no exterior.';
const MSG_INTER = 'Opera\u00e7\u00e3o: com o munic\u00edpio do fato gerador do IBS/CBS (cMunFGIBS) o endere\u00e7o do destinat\u00e1rio n\u00e3o sai no XML e a UF dele se perde; por isso s\u00f3 vale em opera\u00e7\u00e3o dentro do estado.';
const MSG_6 = 'Opera\u00e7\u00e3o: o c\u00f3digo indicador do local da opera\u00e7\u00e3o (cIndOp) deve ter 6 d\u00edgitos.';

test('normalizar: reforma', () => {
    const vz = { cMunFGIBS: '', cIndOp: '' };
    assert.deepStrictEqual(N.normalizar(undefined).reforma, vz);
    assert.deepStrictEqual(N.normalizar({}).reforma, vz);
    assert.deepStrictEqual(N.normalizar({ reforma: 5 }).reforma, vz);
    assert.deepStrictEqual(N.normalizar({ reforma: [] }).reforma, vz);
    assert.deepStrictEqual(N.padrao({}).reforma, vz);
    assert.deepStrictEqual(N.normalizar({ reforma: { cMunFGIBS: ' 3550308 ', cIndOp: 123456 } }).reforma, { cMunFGIBS: '3550308', cIndOp: '123456' });
    assert.deepStrictEqual(N.normalizar({ reforma: { cIndOp: 'ab 12' } }).reforma, { cMunFGIBS: '', cIndOp: 'ab 12' });
    assert.deepStrictEqual(N.normalizar({ reforma: { cMunFGIBS: {}, cIndOp: [] } }).reforma, vz);
});

test('validarReforma: cMunFGIBS', () => {
    const v = (reforma, extra, c) => N.validarReforma(R(reforma, extra), Object.assign({ idDest: '1' }, c));
    assert.deepStrictEqual(v({}, { indPres: '1' }), []);
    assert.deepStrictEqual(v({ cMunFGIBS: '3550308' }), []);
    assert.deepStrictEqual(v({ cMunFGIBS: '3550308' }, { indPres: '1' }), [MSG_PRES]);
    ['355030', '35503088', '35503a8'].forEach(m => assert.deepStrictEqual(v({ cMunFGIBS: m }), [MSG_7]));
    assert.deepStrictEqual(v({ cMunFGIBS: '9999999' }), ['Opera\u00e7\u00e3o: o munic\u00edpio 9999999 do fato gerador do IBS/CBS (cMunFGIBS) n\u00e3o existe na tabela oficial do IBGE.']);
    assert.deepStrictEqual(v({ cMunFGIBS: '3550308' }, {}, { exterior: true }), [MSG_EXT]);
    assert.deepStrictEqual(v({ cMunFGIBS: '3550308' }, {}, { idDest: '2' }), [MSG_INTER]);
    assert.deepStrictEqual(v({ cMunFGIBS: '3550308' }, {}, { idDest: '' }), []);
    assert.deepStrictEqual(v({ cMunFGIBS: '3550308' }, { indPres: '1' }, { idDest: '2' }), [MSG_PRES, MSG_INTER]);
});

test('validarReforma: cIndOp contra a tabela oficial', () => {
    const v = c => N.validarReforma(R({ cIndOp: c }), { idDest: '1' });
    ['', '010101', '130201'].forEach(c => assert.deepStrictEqual(v(c), []));
    assert.deepStrictEqual(v('123456'), ['Opera\u00e7\u00e3o: o cIndOp 123456 n\u00e3o existe na tabela oficial (Anexo VII); escolha um c\u00f3digo da lista com o contador.']);
    ['12345', '1234567', '12a456'].forEach(c => assert.deepStrictEqual(v(c), [MSG_6]));
});

test('validarReforma: cIndOp com tabela injetada', () => {
    const tabelas = { cind_op: { itens: [
        { codigo: '111111', descricao: 'Teste', inicio: '2027-01-01' },
        { codigo: '222222', descricao: 'Velho', fim: '2026-06-30' },
        { codigo: '333333', descricao: 'Vale' }] } };
    const v = c => N.validarReforma(R({ cIndOp: c }), { idDest: '1', data: '2026-12-17', tabelas });
    assert.deepStrictEqual(v('999999'), ['Opera\u00e7\u00e3o: o cIndOp 999999 n\u00e3o existe na tabela oficial (Anexo VII); escolha um c\u00f3digo da lista com o contador.']);
    assert.deepStrictEqual(v('111111'), ['Opera\u00e7\u00e3o: o cIndOp 111111 \u2014 Teste s\u00f3 vale a partir de 01/01/2027.']);
    assert.deepStrictEqual(v('222222'), ['Opera\u00e7\u00e3o: o cIndOp 222222 \u2014 Velho deixou de valer em 30/06/2026.']);
    assert.deepStrictEqual(v('333333'), []);
});

test('semEnderecoDest e validar sem mensagens novas', () => {
    assert.strictEqual(N.semEnderecoDest(R({ cMunFGIBS: '3550308' })), true);
    assert.strictEqual(N.semEnderecoDest(R({ cMunFGIBS: '3550308' }, { indPres: '1' })), false);
    assert.strictEqual(N.semEnderecoDest(R({})), false);
    const op = venda({ reforma: { cMunFGIBS: '123', cIndOp: 'x' } });
    assert.deepStrictEqual(N.validar(op, ctx()), N.validar(venda(), ctx()));
});

// ---------- 3c3: nota de credito e de debito ----------
const NFX = require('../js/nfe-xml-core.js');
const chv = (n, mod) => { const c43 = '35261211222333000181' + (mod || '55') + '001' + String(n).padStart(9, '0') + '1' + String(n).padStart(8, '0'); return c43 + NFX.dv(c43); };
const REF = [{ tipo: 'refNFe', chave: CHAVE }];
const ORIG = { chave: CHAVE, tentativa_id: 't1' };
const nota = (fin, extra) => venda(Object.assign({ finNFe: fin, nfref: REF, origem: ORIG }, extra));

test('normalizar: campos de 3c3', () => {
    [undefined, {}, 'lixo', { tpNFCredito: {}, refItens: {}, pagAntecipado: 'x' }].forEach(x => {
        const o = N.normalizar(x);
        assert.strictEqual(o.tpNFCredito, ''); assert.strictEqual(o.tpNFDebito, '');
        assert.strictEqual(o.refItens, ''); assert.deepStrictEqual(o.pagAntecipado, []);
    });
    assert.strictEqual(N.normalizar({ tpNFCredito: ' 04 ' }).tpNFCredito, '04');
    assert.strictEqual(N.normalizar({ tpNFDebito: 9 }).tpNFDebito, '9');
    [true, 1, '1'].forEach(v => assert.strictEqual(N.normalizar({ refItens: v }).refItens, '1', String(v)));
    ['0', false, 'x', 0, null, 2].forEach(v => assert.strictEqual(N.normalizar({ refItens: v }).refItens, '', String(v)));
    assert.deepStrictEqual(N.normalizar({ pagAntecipado: [' ' + CHAVE + ' ', '', '  ', 123, {}, null] }).pagAntecipado, [CHAVE, '123']);
    assert.deepStrictEqual(N.padrao(emp('x', '0')).pagAntecipado, []);
    assert.strictEqual(N.padrao(emp('x', '0')).tpNFCredito, '');
});

test('normalizarChaves: so as de verdade', () => {
    assert.deepStrictEqual(N.normalizarChaves('x'), []);
    assert.deepStrictEqual(N.normalizarChaves(null), []);
    assert.deepStrictEqual(N.normalizarChaves([' a ', '', 5, null, {}, ' ']), ['a', '5']);
});

test('FINALIDADES_GERADAS: os seis', () => {
    assert.deepStrictEqual(N.FINALIDADES_GERADAS, ['1', '2', '3', '4', '5', '6']);
});

test('validar: tipo da nota de credito e de debito', () => {
    const SEM5 = 'Operação: informe o tipo da nota de crédito (tpNFCredito).';
    const SEM6 = 'Operação: informe o tipo da nota de débito (tpNFDebito).';
    tem(N.validar(nota('5'), ctx()), SEM5);
    tem(N.validar(nota('6'), ctx()), SEM6);
    assert.ok(!N.validar(nota('5', { tpNFCredito: '04' }), ctx()).some(m => /tipo/.test(m)));
    assert.ok(!N.validar(nota('6', { tpNFDebito: '09' }), ctx()).some(m => /tipo/.test(m)));
    tem(N.validar(nota('5', { tpNFCredito: '09' }), ctx()), 'Operação: o tipo 09 não existe na tabela oficial de crédito.');
    tem(N.validar(nota('6', { tpNFDebito: '99' }), ctx()), 'Operação: o tipo 99 não existe na tabela oficial de débito.');
    tem(N.validar(nota('5', { tpNFCredito: '04', tpNFDebito: '04' }), ctx()), 'Operação: o tipo da nota de débito (tpNFDebito) só vale na finalidade 6.');
    tem(N.validar(nota('6', { tpNFDebito: '04', tpNFCredito: '04' }), ctx()), 'Operação: o tipo da nota de crédito (tpNFCredito) só vale na finalidade 5.');
    tem(N.validar(venda({ tpNFCredito: '01' }), ctx()), 'Operação: o tipo da nota de crédito (tpNFCredito) só vale na finalidade 5.');
    tem(N.validar(venda({ tpNFDebito: '01' }), ctx()), 'Operação: o tipo da nota de débito (tpNFDebito) só vale na finalidade 6.');
    // vazio nunca vira 01; tabelas injetadas
    tem(N.validar(nota('5', { tpNFCredito: '04' }), ctx({ tabelas: { tp_nf_credito: { itens: [{ codigo: '77' }] } } })), 'Operação: o tipo 04 não existe na tabela oficial de crédito.');
    // sem NFref
    tem(N.validar(venda({ finNFe: '5', tpNFCredito: '04' }), ctx()), 'Operação: a finalidade 5 exige pelo menos uma nota referenciada.');
    tem(N.validar(venda({ finNFe: '6', tpNFDebito: '04' }), ctx()), 'Operação: a finalidade 6 exige pelo menos uma nota referenciada.');
    // tpNF 0 ou 1 aceitos
    assert.ok(!N.validar(nota('5', { tpNFCredito: '04', tpNF: '0' }), ctx()).some(m => /tpNF 0/.test(m)));
    assert.ok(!N.validar(nota('6', { tpNFDebito: '04', tpNF: '1' }), ctx()).some(m => /tpNF/.test(m)));
});

test('validar: refItens', () => {
    const MS = 'Operação: referenciar os itens da nota original (DFeReferenciado) só vale na nota de crédito ou de débito.';
    const MO = 'Operação: para referenciar os itens é preciso a NF-e original; use "Emitir nota de crédito" ou "Emitir nota de débito" na NF-e de venda autorizada.';
    tem(N.validar(venda({ refItens: '1' }), ctx()), MS);
    assert.ok(!N.validar(venda({ refItens: '' }), ctx()).includes(MS));
    assert.ok(!N.validar(nota('5', { tpNFCredito: '04', refItens: '1' }), ctx()).some(m => m === MS || m === MO));
    assert.ok(!N.validar(nota('6', { tpNFDebito: '04', refItens: '1' }), ctx()).some(m => m === MS || m === MO));
    tem(N.validar(nota('5', { tpNFCredito: '04', refItens: '1', origem: null }), ctx()), MO);
    tem(N.validar(nota('6', { tpNFDebito: '04', refItens: '1', origem: { chave: '', tentativa_id: '' } }), ctx()), MO);
    assert.ok(!N.validar(nota('5', { tpNFCredito: '04', origem: null }), ctx()).includes(MO));
});

test('validar: pagamento antecipado', () => {
    const P = 'Pagamento antecipado: ';
    const v = lista => N.validar(venda({ pagAntecipado: lista }), ctx()).filter(m => m.startsWith(P));
    assert.deepStrictEqual(v([chv(1)]), []);
    assert.deepStrictEqual(v(['']), []);
    assert.deepStrictEqual(v(['  ' + chv(1) + '  ']), []);
    assert.deepStrictEqual(v([chv(1).slice(0, 43)]), [P + 'chave 1: a chave de acesso deve ter 44 caracteres.']);
    assert.deepStrictEqual(v(['99' + chv(1).slice(2)]), [P + 'chave 1: a UF da chave não existe.']);
    assert.deepStrictEqual(v([chv(1).slice(0, 4) + '13' + chv(1).slice(6)]), [P + 'chave 1: o mês da chave é inválido.']);
    const ruim = chv(1).slice(0, 43) + (chv(1)[43] === '0' ? '1' : '0');
    assert.deepStrictEqual(v([ruim]), [P + 'chave 1: o dígito verificador da chave está errado.']);
    assert.deepStrictEqual(v([chv(1, '65')]), [P + 'chave 1: o modelo da chave é 65; aqui vale 55.']);
    assert.deepStrictEqual(v([chv(1), chv(1)]), [P + 'a chave 2 já foi informada acima.']);
    assert.deepStrictEqual(v([chv(1), '', ' ' + chv(1)]), [P + 'a chave 2 já foi informada acima.']);
    const cem = Array.from({ length: 99 }, (_, i) => chv(i + 1));
    assert.deepStrictEqual(v(cem), []);
    assert.deepStrictEqual(v(cem.concat([chv(100)])), [P + 'no máximo 99 chaves.']);
    // vale tambem na nota de credito
    assert.deepStrictEqual(N.validar(nota('5', { tpNFCredito: '04', pagAntecipado: [chv(1).slice(0, 43)] }), ctx()).filter(m => m.startsWith(P)), [P + 'chave 1: a chave de acesso deve ter 44 caracteres.']);
});

test('validarChavesPag e erroChave: textos identicos ao do NFref', () => {
    assert.deepStrictEqual(N.validarChavesPag([chv(1), chv(1)], 'P: ', {}), ['P: a chave 2 já foi informada acima.']);
    assert.strictEqual(N.erroChave(chv(1), { modelos: ['55'] }), '');
    const casos = [chv(1).slice(0, 43), '99' + chv(1).slice(2), chv(1).slice(0, 4) + '13' + chv(1).slice(6), chv(1).slice(0, 43) + (chv(1)[43] === '0' ? '1' : '0'), chv(1, '65')];
    casos.forEach(c => {
        const viaNfref = N.validarNfref([{ tipo: 'refNFeSig', chave: c }], {})[0].replace('Nota referenciada 1: ', '');
        assert.strictEqual(N.erroChave(c, { modelos: ['55'] }), viaNfref);
    });
});

test('padraoDeOrigem: 5 e 6', () => {
    const orig = { chave: CHAVE, tentativa_id: 't9', ide: { indFinal: '1' }, dest: { indIEDest: '9' } };
    ['5', '6'].forEach(f => {
        const o = N.padraoDeOrigem(emp('x', '0'), f, orig);
        assert.strictEqual(o.finNFe, f); assert.strictEqual(o.tpNF, '1');
        assert.deepStrictEqual(o.nfref, [{ tipo: 'refNFe', chave: CHAVE }]);
        assert.deepStrictEqual(o.origem, { chave: CHAVE, tentativa_id: 't9' });
        assert.strictEqual(o.tpNFCredito, ''); assert.strictEqual(o.tpNFDebito, ''); assert.strictEqual(o.refItens, '');
    });
});

test('contaNoTotal: credito e debito ficam fora', () => {
    assert.strictEqual(N.contaNoTotal({ tp_nf: '1', finalidade: '5' }), false);
    assert.strictEqual(N.contaNoTotal({ tp_nf: '1', finalidade: 6 }), false);
    ['1', '2', '3'].forEach(f => assert.strictEqual(N.contaNoTotal({ tp_nf: '1', finalidade: f }), true, f));
    assert.strictEqual(N.contaNoTotal({ tp_nf: '0', finalidade: '4' }), false);
    assert.strictEqual(N.contaNoTotal(null), true);
    assert.strictEqual(N.ehVenda({ finalidade: '5' }), false);
    assert.strictEqual(N.ehVenda({}), true);
});

// ---------- 3c4 Task 4: destinatário (CIB-Obras, identificação adicional) e contranota ----------
const CPF_OK4 = '52998224725';
const vazioDest = { cCIBObra: '', idAdicional: '' };

test('normalizar: dest e cIndOpCN', () => {
    [undefined, {}, 'lixo', { dest: 'x', cIndOpCN: {} }, { dest: [] }, { dest: { cCIBObra: {}, idAdicional: [] } }].forEach(x => {
        const o = N.normalizar(x);
        assert.deepStrictEqual(o.dest, vazioDest); assert.strictEqual(o.cIndOpCN, '');
    });
    const o = N.normalizar({ dest: { cCIBObra: ' ABC123456789 ', idAdicional: '529.982.247-25' }, cIndOpCN: ' 3 ' });
    assert.deepStrictEqual(o.dest, { cCIBObra: 'ABC123456789', idAdicional: CPF_OK4 });
    assert.strictEqual(o.cIndOpCN, '3');
    assert.deepStrictEqual(N.padrao(emp('x', '0')).dest, vazioDest);
    assert.strictEqual(N.padrao(emp('x', '0')).cIndOpCN, '');
});

const devol = extra => Object.assign(venda({ finNFe: '4', tpNF: '0', indPres: '0', nfref: [{ tipo: 'refNFe', chave: CHAVE }] }), extra);

test('validar: cIndOpCN', () => {
    ['1', '2', '3', '4', '5'].forEach(v => assert.deepStrictEqual(N.validar(devol({ cIndOpCN: v }), ctx()), [], v));
    tem(N.validar(venda({ cIndOpCN: '3' }), ctx()), 'Operação: contranota de produtor rural só vale em nota de entrada (tipo 0)');
    tem(N.validar(devol({ cIndOpCN: '9' }), ctx()), 'Operação: o tipo de contranota de produtor rural 9 não existe na tabela oficial.');
    assert.deepStrictEqual(N.validar(devol(), ctx()), []);
    // venda com tpNF 0 segue com a mensagem de hoje
    const v0 = N.validar(venda({ tpNF: '0', cIndOpCN: '3' }), ctx());
    tem(v0, 'Operação: nota de entrada (tpNF 0) só vale para devolução.');
});

test('validar: cCIBObra', () => {
    const m = 'Destinatário: o código do CIB-Obras ou número do CNO (cCIBObra) deve ter exatamente 12 caracteres.';
    const e = v => N.validar(venda({ dest: { cCIBObra: v, idAdicional: '' } }), ctx());
    tem(e('12345678901'), m); tem(e('1234567890123'), m); tem(e(' 1234567890  '), m);
    assert.deepStrictEqual(e('123456789012'), []);
    assert.deepStrictEqual(e('ABC 12345678'), []);
    assert.deepStrictEqual(e(''), []);
});

test('validar: identificação adicional do destinatário', () => {
    const p = 'Destinatário: identificação adicional: ';
    const e = v => N.validar(venda({ dest: { cCIBObra: '', idAdicional: v } }), ctx());
    tem(e('123456789012'), p + 'informe um CPF (11 dígitos) ou um CNPJ (14 caracteres, letras e números).');
    tem(e('52998224726'), p + 'o CPF não é válido.');
    tem(e('11222333000182'), p + 'o CNPJ não é válido.');
    assert.deepStrictEqual(e(CPF_OK4), []);
    assert.deepStrictEqual(e('11222333000181'), []);
    assert.deepStrictEqual(e('529.982.247-25'), []);
});

// ---------- CNPJ alfanumerico (Receita, jul/2026) ----------
test('CNPJ alfanumérico: intermediador e idAdicional', () => {
    const ALFA = '12ABC34501DE35', ALFA2 = '1345C3A5000106';
    assert.strictEqual(N.normalizar({ intermed: { cnpj: '12.abc.345/01de-35', id: 'X' } }).intermed.cnpj, ALFA);
    assert.strictEqual(N.normalizar({ dest: { idAdicional: '12.abc.345/01de-35' } }).dest.idAdicional, ALFA);
    const im = c => venda({ indPres: '2', indIntermed: '1', intermed: { cnpj: c, id: 'LOJA-01' } });
    assert.ok(!N.validar(im(ALFA), ctx()).includes('Intermediador: CNPJ inv\u00e1lido.'));
    assert.ok(!N.validar(im('12.abc.345/01de-35'), ctx()).includes('Intermediador: CNPJ inv\u00e1lido.'));
    tem(N.validar(im('12ABC34501DE36'), ctx()), 'Intermediador: CNPJ inv\u00e1lido.');
    assert.deepStrictEqual(N.validar(venda({ dest: { cCIBObra: '', idAdicional: ALFA2 } }), ctx()).filter(e => /identifica/.test(e)), []);
    tem(N.validar(venda({ dest: { cCIBObra: '', idAdicional: '12ABC34501DE36' } }), ctx()), 'Destinat\u00e1rio: identifica\u00e7\u00e3o adicional: o CNPJ n\u00e3o \u00e9 v\u00e1lido.');
});

test('CNPJ alfanumérico: refNF e refNFP aceitam a letra e recusam DV errado', () => {
    const nf = { tipo: 'refNF', cUF: '35', aamm: '2612', cnpj: '12abc34501de35', mod: '01', serie: '1', nNF: '123' };
    assert.deepStrictEqual(nref(nf), []);
    assert.deepStrictEqual(nref(Object.assign({}, nf, { cnpj: '12.ABC.345/01DE-35' })), []);
    assert.deepStrictEqual(nref(Object.assign({}, nf, { cnpj: '12ABC34501DE36' })), ['Nota referenciada 1: CNPJ do emitente inv\u00e1lido.']);
    const nfp = { tipo: 'refNFP', cUF: '35', aamm: '2612', cnpj: '1345C3A5000106', ie: 'ISENTO', mod: '04', serie: '0', nNF: '5' };
    assert.deepStrictEqual(nref(nfp), []);
    assert.deepStrictEqual(nref(Object.assign({}, nfp, { cnpj: '1345C3A5000107' })), ['Nota referenciada 1: CNPJ do produtor inv\u00e1lido.']);
});
