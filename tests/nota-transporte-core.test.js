'use strict';
// Transporte da NF-e (parte 4b): normalizar, centavos, validar (formato) e paraXml do grupo transp.
const test = require('node:test');
const assert = require('node:assert');
const T = require('../js/nota-transporte-core.js');
const CC = require('../js/cnpj-core.js');
const { noXsd, base, empresa, gerar } = require('./nfe-xsd-ajuda.js');

const el = (n, v) => '<' + n + '>' + String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</' + n + '>';
const tag = (n, ...filhos) => '<' + n + '>' + filhos.join('') + '</' + n + '>';
const xml = f => T.paraXml(f, el, tag);
const erros = f => T.validar(f);
const P = 'Transporte: ';

test('normalizar: padrão', () => {
    [undefined, null, 'x', 5, [], {}].forEach(x => {
        const n = T.normalizar(x);
        assert.strictEqual(n.modFrete, '9');
        assert.deepStrictEqual(n.reboques, []);
        assert.deepStrictEqual(n.volumes, []);
        assert.deepStrictEqual(n.transporta, { doc: '', xNome: '', IE: '', xEnder: '', xMun: '', UF: '' });
        assert.deepStrictEqual(n.retTransp, { vServ: '', vBCRet: '', pICMSRet: '', vICMSRet: '', CFOP: '', cMunFG: '' });
        assert.deepStrictEqual(n.veiculo, { placa: '', UF: '', RNTC: '' });
        assert.strictEqual(n.vagao, '');
        assert.strictEqual(n.balsa, '');
        assert.strictEqual(n.vFrete + n.vSeg + n.vOutro, '');
    });
});

test('normalizar: CNPJ alfanumérico em minúsculas, CPF, placa, UF', () => {
    assert.strictEqual(T.normalizar({ transporta: { doc: '12.abc.345/01de-35' } }).transporta.doc, '12ABC34501DE35');
    assert.strictEqual(T.normalizar({ transporta: { doc: '529.982.247-25' } }).transporta.doc, '52998224725');
    assert.strictEqual(T.normalizar({ veiculo: { placa: 'abc-1d23' } }).veiculo.placa, 'ABC1D23');
    assert.strictEqual(T.normalizar({ veiculo: { placa: ' ab c 1234 ' } }).veiculo.placa, 'ABC1234');
    assert.strictEqual(T.normalizar({ transporta: { UF: ' sp ', IE: ' isento ' } }).transporta.UF, 'SP');
    assert.strictEqual(T.normalizar({ transporta: { IE: ' isento ' } }).transporta.IE, 'ISENTO');
    assert.strictEqual(T.normalizar({ retTransp: { CFOP: ' 5353 ' } }).retTransp.CFOP, '5353');
});

test('normalizar: pesos', () => {
    const peso = s => T.normalizar({ volumes: [{ pesoL: s }] }).volumes[0].pesoL;
    const tab = { '12,5': '12.500', '0,5': '0.500', '1.234,567': '1234.567', '0': '0.000', '012,500': '12.500', '12.5': '12.500' };
    Object.keys(tab).forEach(k => assert.strictEqual(peso(k), tab[k], k));
    ['0,0005', '-1', 'abc'].forEach(k => {
        assert.strictEqual(peso(k), k);
        const msgs = erros({ volumes: [{ pesoL: k }] });
        assert.ok(msgs.some(m => m.includes('o peso líquido deve ser em kg')), k);
    });
});

test('normalizar: reais e percentual em forma canônica', () => {
    assert.strictEqual(T.normalizar({ vFrete: '1.234,5', vSeg: '10', vOutro: '' }).vFrete, '1234.50');
    assert.strictEqual(T.normalizar({ vFrete: '1.234,5', vSeg: '10', vOutro: '' }).vSeg, '10.00');
    assert.strictEqual(T.normalizar({ vFrete: '1.234,5', vSeg: '10', vOutro: '' }).vOutro, '');
    assert.strictEqual(T.normalizar({ vFrete: 'abc' }).vFrete, 'abc');
    assert.strictEqual(T.normalizar({ vFrete: '1,234' }).vFrete, '1,234');
    assert.strictEqual(T.normalizar({ retTransp: { vServ: '100,5', pICMSRet: '7,5' } }).retTransp.vServ, '100.50');
    assert.strictEqual(T.normalizar({ retTransp: { pICMSRet: '7,5' } }).retTransp.pICMSRet, '7.50');
    assert.strictEqual(T.normalizar({ retTransp: { pICMSRet: '12' } }).retTransp.pICMSRet, '12');
});

test('normalizar: volumes e lacres vazios descartados', () => {
    const n = T.normalizar({ volumes: [{ qVol: '1' }, {}, { lacres: ['', '  '] }, { lacres: ['A', ' ', 'B'] }, 'lixo', null], reboques: [{}, { placa: 'abc1234' }] });
    assert.strictEqual(n.volumes.length, 2);
    assert.deepStrictEqual(n.volumes[1].lacres, ['A', 'B']);
    assert.strictEqual(n.reboques.length, 1);
});

test('centavos', () => {
    assert.strictEqual(T.centavos('100,00'), 10000);
    assert.strictEqual(T.centavos('1.234,56'), 123456);
    assert.strictEqual(T.centavos('0,01'), 1);
    assert.strictEqual(T.centavos('1234.50'), 123450);
    assert.strictEqual(T.centavos(''), 0);
    assert.strictEqual(T.centavos('-1'), null);
    assert.strictEqual(T.centavos('1,234'), null);
    assert.strictEqual(T.centavos('abc'), null);
    assert.strictEqual(T.centavos('1' + '0'.repeat(13)), null);
    assert.strictEqual(T.centavos('9'.repeat(13) + ',99'), Number('9'.repeat(13) + '99'));
});

test('validar: padrão limpo e modFrete', () => {
    assert.deepStrictEqual(erros(undefined), []);
    assert.deepStrictEqual(erros({}), []);
    assert.deepStrictEqual(erros({ modFrete: '5' }), [P + 'escolha a modalidade do frete.']);
    ['0', '1', '2', '3', '4', '9'].forEach(m => assert.deepStrictEqual(erros({ modFrete: m }), [], m));
});

test('validar: 845', () => {
    assert.deepStrictEqual(erros({ modFrete: '9', transporta: { xNome: 'Rapido' } }), [P + 'com a modalidade 9 (sem ocorrência de transporte) não informe a transportadora (rejeição 845).']);
    assert.deepStrictEqual(erros({ modFrete: '0', transporta: { xNome: 'Rapido' } }), []);
});

test('validar: transportadora', () => {
    const tr = o => erros({ modFrete: '0', transporta: o });
    const msgCnpj = P + 'transportadora: ' + CC.MSG_INVALIDO + ' (rejeição 542)';
    assert.deepStrictEqual(tr({ doc: '00000000000000' }), [msgCnpj]);
    assert.deepStrictEqual(tr({ doc: '12ABC34501DE36' }), [msgCnpj]);
    assert.deepStrictEqual(tr({ doc: '12ABC34501DE35' }), []);
    assert.deepStrictEqual(tr({ doc: '1345C3A5000106' }), []);
    const msgCpf = P + 'transportadora: o CPF não é válido (rejeição 543).';
    assert.deepStrictEqual(tr({ doc: '11111111111' }), [msgCpf]);
    assert.deepStrictEqual(tr({ doc: '52998224726' }), [msgCpf]);
    assert.deepStrictEqual(tr({ doc: '52998224725' }), []);
    assert.deepStrictEqual(tr({}), []);
    const msgNome = P + 'transportadora: o nome deve ter de 2 a 60 caracteres.';
    assert.deepStrictEqual(tr({ xNome: 'A' }), [msgNome]);
    assert.deepStrictEqual(tr({ xNome: 'A'.repeat(61) }), [msgNome]);
    assert.deepStrictEqual(tr({ xNome: 'AB' }), []);
    assert.deepStrictEqual(tr({ xNome: 'A'.repeat(60) }), []);
    assert.strictEqual(tr({ xEnder: 'A'.repeat(61) }).length, 1);
    assert.strictEqual(tr({ xMun: 'A'.repeat(61) }).length, 1);
    assert.deepStrictEqual(tr({ xEnder: 'A'.repeat(60), xMun: 'A'.repeat(60) }), []);
    assert.deepStrictEqual(tr({ IE: '123456789' }), [P + 'transportadora: informe a UF junto com a inscrição estadual (rejeição 559).']);
    assert.deepStrictEqual(tr({ IE: 'ABC', UF: 'SP' }), [P + 'transportadora: a inscrição estadual não é válida para a UF (rejeição 544); use ISENTO ou deixe em branco se não for contribuinte.']);
    assert.deepStrictEqual(tr({ IE: 'ISENTO', UF: 'SP' }), []);
    assert.deepStrictEqual(tr({ IE: '123456789', UF: 'SP' }), []);
    assert.deepStrictEqual(tr({ UF: 'EX' }), []);
    assert.strictEqual(tr({ UF: 'XX' }).length, 1);
});

test('validar: retTransp', () => {
    const ok = { vServ: '100,00', vBCRet: '100,00', pICMSRet: '12', vICMSRet: '12,00', CFOP: '5353', cMunFG: '3550308' };
    const rt = o => erros({ modFrete: '0', retTransp: Object.assign({}, ok, o) });
    assert.deepStrictEqual(erros({ modFrete: '0', retTransp: { vServ: '1' } }), [P + 'retenção de ICMS: informe os seis campos ou nenhum.']);
    assert.deepStrictEqual(rt({}), []);
    const cf = rt({ CFOP: '4101' });
    assert.strictEqual(cf.length, 1); assert.ok(cf[0].startsWith(P) && cf[0].includes('722'));
    assert.strictEqual(rt({ CFOP: '51011' }).length, 1);
    assert.strictEqual(rt({ CFOP: '6353' }).length, 0);
    const mu = rt({ cMunFG: '123' });
    assert.strictEqual(mu.length, 1); assert.ok(mu[0].includes('288'));
    assert.deepStrictEqual(rt({ pICMSRet: '12' }), []);
    assert.strictEqual(rt({ pICMSRet: '1000' }).length, 1);
    assert.strictEqual(rt({ pICMSRet: '0,12345' }).length, 1);
    assert.strictEqual(rt({ vServ: '1,234' }).length, 1);
    assert.strictEqual(rt({ vICMSRet: 'abc' }).length, 1);
});

test('validar: veículo, vagão, balsa, reboques', () => {
    const v = o => erros({ modFrete: '0', veiculo: o });
    ['ABC1D23', 'ABC1234', 'ABCD123', 'AB1234C', 'abc1234', 'ABC-1234'].forEach(p => assert.deepStrictEqual(v({ placa: p }), [], p));
    assert.deepStrictEqual(v({ placa: 'ABC12' }), [P + 'veículo: a placa deve ter 7 caracteres (ex.: ABC1D23 ou ABC1234), em maiúsculas e sem hífen.']);
    assert.deepStrictEqual(erros({ modFrete: '0', veiculo: { placa: 'ABC1234' }, reboques: [{ placa: 'ABC1234' }, { placa: 'XX' }] }),
        [P + 'reboque 2: a placa deve ter 7 caracteres (ex.: ABC1D23 ou ABC1234), em maiúsculas e sem hífen.']);
    assert.deepStrictEqual(v({ placa: 'ABC1234', UF: 'XX' }), [P + 'veículo: a UF não existe.']);
    assert.deepStrictEqual(v({ placa: 'ABC1234', UF: 'sp' }), []);
    assert.strictEqual(v({ placa: 'ABC1234', RNTC: 'R'.repeat(21) }).length, 1);
    assert.deepStrictEqual(v({ placa: 'ABC1234', RNTC: 'R'.repeat(20) }), []);
    const reb = n => Array.from({ length: n }, () => ({ placa: 'ABC1234' }));
    // reboque vazio no meio: a numeracao e a da lista que o usuario ve
    assert.deepStrictEqual(erros({ modFrete: '0', veiculo: { placa: 'ABC1234' }, reboques: [{ placa: 'ABC1234' }, {}, { placa: 'XX' }] }),
        [P + 'reboque 3: a placa deve ter 7 caracteres (ex.: ABC1D23 ou ABC1234), em maiúsculas e sem hífen.']);
    assert.strictEqual(T.normalizar({ reboques: [{}, { placa: 'ABC1234' }] }).reboques.length, 1);
    assert.deepStrictEqual(erros({ modFrete: '0', veiculo: { placa: 'ABC1234' }, reboques: reb(5) }), []);
    assert.deepStrictEqual(erros({ modFrete: '0', veiculo: { placa: 'ABC1234' }, reboques: reb(6) }), [P + 'no máximo 5 reboques.']);
    const dois = P + 'informe só veículo (com reboques), ou vagão, ou balsa; não dois deles.';
    assert.deepStrictEqual(erros({ modFrete: '0', veiculo: { placa: 'ABC1234' }, vagao: 'V1' }), [dois]);
    assert.deepStrictEqual(erros({ modFrete: '0', vagao: 'V1', balsa: 'B1' }), [dois]);
    assert.deepStrictEqual(erros({ modFrete: '0', veiculo: { placa: 'ABC1234' }, balsa: 'B1' }), [dois]);
    assert.deepStrictEqual(erros({ modFrete: '0', vagao: 'V'.repeat(20) }), []);
    assert.strictEqual(erros({ modFrete: '0', vagao: 'V'.repeat(21) }).length, 1);
    assert.strictEqual(erros({ modFrete: '0', balsa: 'B'.repeat(21) }).length, 1);
    assert.deepStrictEqual(erros({ modFrete: '0', balsa: 'B1' }), []);
    assert.deepStrictEqual(erros({ modFrete: '0', reboques: reb(1) }), []);
});

test('validar: volumes', () => {
    const vol = o => erros({ modFrete: '0', volumes: [o] });
    assert.deepStrictEqual(vol({ qVol: '12a' }), [P + 'volume 1: a quantidade deve ter só algarismos (até 15).']);
    assert.strictEqual(vol({ qVol: '1'.repeat(16) }).length, 1);
    assert.deepStrictEqual(vol({ qVol: '1'.repeat(15) }), []);
    assert.strictEqual(vol({ esp: 'e'.repeat(61) }).length, 1);
    assert.strictEqual(vol({ marca: 'e'.repeat(61) }).length, 1);
    assert.strictEqual(vol({ nVol: 'e'.repeat(61) }).length, 1);
    assert.deepStrictEqual(vol({ esp: 'e'.repeat(60) }), []);
    assert.deepStrictEqual(vol({ pesoL: '1,2345' }), [P + 'volume 1: o peso líquido deve ser em kg, sem sinal, com até 12 inteiros e 3 casas (ex.: 12,500).']);
    assert.deepStrictEqual(vol({ pesoB: '1,2345' }), [P + 'volume 1: o peso bruto deve ser em kg, sem sinal, com até 12 inteiros e 3 casas (ex.: 12,500).']);
    assert.strictEqual(vol({ pesoB: '1'.repeat(13) }).length, 1);
    ['0', '0,5', '12,5', '1.234,567'].forEach(p => assert.deepStrictEqual(vol({ pesoL: p, pesoB: p }), [], p));
    assert.deepStrictEqual(vol({ lacres: ['L'.repeat(61)] }), [P + 'volume 1: o lacre 1 deve ter de 1 a 60 caracteres.']);
    assert.deepStrictEqual(vol({ lacres: ['L1'] }), []);
    // numeração das mensagens é a da lista já normalizada (o volume vazio some)
    const m = erros({ modFrete: '0', volumes: [{ qVol: '1' }, {}, { qVol: '12a' }] });
    assert.deepStrictEqual(m, [P + 'volume 2: a quantidade deve ter só algarismos (até 15).']);
    const vols = n => Array.from({ length: n }, () => ({ qVol: '1' }));
    assert.deepStrictEqual(erros({ modFrete: '0', volumes: vols(5000) }), []);
    assert.deepStrictEqual(erros({ modFrete: '0', volumes: vols(5001) }), [P + 'no máximo 5000 volumes.']);
    const lac = n => Array.from({ length: n }, (_, i) => 'L' + i);
    assert.deepStrictEqual(vol({ lacres: lac(5000) }), []);
    assert.strictEqual(vol({ lacres: lac(5001) }).length, 1);
});

test('validar: despesas', () => {
    const msg = 'Frete, seguro ou outras despesas: o valor deve ser em reais, sem sinal, com até 13 inteiros e 2 casas.';
    ['abc', '-1', '1,234'].forEach(x => {
        assert.deepStrictEqual(erros({ vFrete: x }), [msg], x);
        assert.deepStrictEqual(erros({ vSeg: x }), [msg], x);
        assert.deepStrictEqual(erros({ vOutro: x }), [msg], x);
    });
    assert.deepStrictEqual(erros({ vFrete: '10,50', vSeg: '0', vOutro: '1.000,00' }), []);
});

const completo = () => ({
    modFrete: '0',
    transporta: { doc: '12abc34501de35', xNome: 'Rapido & Cia', IE: '123456789', xEnder: 'Rua A, 1', xMun: 'Sao Paulo', UF: 'SP' },
    retTransp: { vServ: '100,00', vBCRet: '100,00', pICMSRet: '12', vICMSRet: '12,00', CFOP: '5353', cMunFG: '3550308' },
    veiculo: { placa: 'abc1d23', UF: 'SP', RNTC: '123' },
    reboques: [{ placa: 'ABC1234', UF: 'MG', RNTC: '' }, { placa: 'ABCD123', UF: '', RNTC: '' }],
    volumes: [
        { qVol: '10', esp: 'Caixa', marca: 'SC', nVol: '1', pesoL: '0,5', pesoB: '12,5', lacres: ['L1', 'L2', 'L3'] },
        { qVol: '2', esp: '', marca: '', nVol: '', pesoL: '0', pesoB: '', lacres: [] }
    ]
});
const nomes = s => (s.match(/<([A-Za-z]+)>/g) || []).map(x => x.slice(1, -1));

test('paraXml: ordem do XSD', () => {
    const f = completo();
    assert.deepStrictEqual(erros(f), []);
    const x = xml(f);
    assert.deepStrictEqual(nomes(x), ['transp', 'modFrete',
        'transporta', 'CNPJ', 'xNome', 'IE', 'xEnder', 'xMun', 'UF',
        'retTransp', 'vServ', 'vBCRet', 'pICMSRet', 'vICMSRet', 'CFOP', 'cMunFG',
        'veicTransp', 'placa', 'UF', 'RNTC',
        'reboque', 'placa', 'UF', 'reboque', 'placa',
        'vol', 'qVol', 'esp', 'marca', 'nVol', 'pesoL', 'pesoB', 'lacres', 'nLacre', 'lacres', 'nLacre', 'lacres', 'nLacre',
        'vol', 'qVol', 'pesoL']);
    assert.ok(x.includes('<CNPJ>12ABC34501DE35</CNPJ>'));
    assert.ok(x.includes('<xNome>Rapido &amp; Cia</xNome>'));
    assert.ok(x.includes('<placa>ABC1D23</placa>'));
    assert.ok(x.includes('<vServ>100.00</vServ>') && x.includes('<pICMSRet>12</pICMSRet>'));
    assert.ok(x.includes('<pesoL>0.500</pesoL><pesoB>12.500</pesoB>'));
    assert.ok(x.includes('<pesoL>0.000</pesoL>'));
    f.transporta.doc = '529.982.247-25';
    assert.ok(xml(f).includes('<CPF>52998224725</CPF>') && !xml(f).includes('<CNPJ>'));
});

test('paraXml: omite vazios', () => {
    assert.strictEqual(xml({}), '<transp><modFrete>9</modFrete></transp>');
    assert.strictEqual(xml(undefined), '<transp><modFrete>9</modFrete></transp>');
    assert.strictEqual(xml({ modFrete: '0', vagao: 'V1' }), '<transp><modFrete>0</modFrete><vagao>V1</vagao></transp>');
    assert.strictEqual(xml({ modFrete: '0', balsa: 'B1' }), '<transp><modFrete>0</modFrete><balsa>B1</balsa></transp>');
    assert.strictEqual(xml({ modFrete: '9', volumes: [{ lacres: ['L1'] }] }), '<transp><modFrete>9</modFrete><vol><lacres><nLacre>L1</nLacre></lacres></vol></transp>');
    assert.strictEqual(xml({ modFrete: '1', reboques: [{ placa: 'ABC1234' }] }), '<transp><modFrete>1</modFrete><reboque><placa>ABC1234</placa></reboque></transp>');
});

// nota completa e valida do ajudante, com o transp trocado
async function xsd(f) {
    const g = gerar(empresa('simples', base({})));
    const ant = '<transp><modFrete>9</modFrete></transp>';
    assert.ok(g.r.xml.includes(ant));
    await noXsd(g.r.xml.replace(ant, xml(f)), g.r.chave);
}

test('paraXml: XSD (completo, vagão, balsa, 5 reboques e 5 volumes)', async () => {
    await xsd(completo());
    await xsd({ modFrete: '0', vagao: 'VAGAO 1' });
    await xsd({ modFrete: '2', balsa: 'BALSA 7', transporta: { doc: '52998224725', xNome: 'Fulano' } });
    await xsd({ modFrete: '1', veiculo: { placa: 'ABC1234' },
        reboques: Array.from({ length: 5 }, (_, i) => ({ placa: 'ABC123' + i, UF: 'SP', RNTC: 'R' + i })),
        volumes: Array.from({ length: 5 }, (_, i) => ({ qVol: String(i + 1), esp: 'Caixa', pesoL: '1,5', pesoB: '2' + i, lacres: ['A' + i] })) });
});

// ---------- Task 2: regras cruzadas com a operacao e avisos ----------
const EMIT = '12.ABC.345/01DE-35';
const DEST_CNPJ = '11.222.333/0001-81';
const DEST_CPF = '529.982.247-25';
const saida = (o) => Object.assign({ idDest: '1', tpNF: '1', emitenteDoc: EMIT, destinatarioDoc: DEST_CPF }, o);
const comCtx = (f, c) => T.validar(f, c);
const M868 = P + 'em operação interestadual não informe veículo nem reboque (rejeição 868); use o campo de observações se precisar da placa.';

test('validar: 868', () => {
    const v = { modFrete: '0', veiculo: { placa: 'ABC1234' } };
    const r = { modFrete: '0', reboques: [{ placa: 'ABC1234' }] };
    assert.deepStrictEqual(comCtx(v, saida({ idDest: '2' })), [M868]);
    assert.deepStrictEqual(comCtx(r, saida({ idDest: '2' })), [M868]);
    assert.deepStrictEqual(comCtx(v, saida({ idDest: '1' })), []);
    assert.deepStrictEqual(comCtx(r, saida({ idDest: '3' })), []);
    assert.deepStrictEqual(comCtx({ modFrete: '0', vagao: 'V1' }, saida({ idDest: '2' })), []);
    assert.deepStrictEqual(comCtx({ modFrete: '0', balsa: 'B1' }, saida({ idDest: '2' })), []);
    assert.deepStrictEqual(erros(v), []);   // sem ctx nada cruzado roda
});

const msg846 = P + 'com a modalidade 3 (transporte próprio do remetente) a transportadora deve ser o próprio remetente (rejeição 846).';
const msg848 = P + 'com a modalidade 4 (transporte próprio do destinatário) a transportadora deve ser o próprio destinatário (rejeição 848).';
const f3 = d => ({ modFrete: '3', transporta: { doc: d } });
const f4 = d => ({ modFrete: '4', transporta: { doc: d } });
const ENTRADA = { tpNF: '0', emitenteDoc: EMIT, destinatarioDoc: DEST_CNPJ };

test('validar: 846 (modalidade 3, saída: o emitente)', () => {
    assert.deepStrictEqual(comCtx(f3('12abc34501de99'), saida()), [P + 'transportadora: ' + CC.MSG_INVALIDO + ' (rejeição 542)']);   // DV errado: so 542
    assert.deepStrictEqual(comCtx(f3('12ABC34501DE35'), saida()), []);
    assert.deepStrictEqual(comCtx(f3('12.ABC.345/0002-69'), saida({ emitenteDoc: '12ABC345000269' })), []);   // filial: mesma raiz
    assert.deepStrictEqual(comCtx(f3('52998224725'), saida()), [msg846]);                  // igual ao destinatario: bloqueia
    assert.deepStrictEqual(comCtx(f3('45723174000110'), saida()), [msg846]);               // outro CNPJ
    assert.deepStrictEqual(comCtx(f3('52998224725'), saida({ emitenteDoc: DEST_CPF })), []);   // CPF igual ao emitente
    assert.deepStrictEqual(comCtx(f3('11144477735'), saida({ emitenteDoc: DEST_CPF })), [msg846]);
    assert.deepStrictEqual(comCtx(f3('12ABC34501DE35'), saida({ emitenteDoc: '' })), [msg846]);   // emitente sem documento: bloqueia
    assert.deepStrictEqual(comCtx({ modFrete: '3' }, saida()), []);                        // sem documento da transportadora
});

test('validar: 848 (modalidade 4, saída: o destinatário)', () => {
    assert.deepStrictEqual(comCtx(f4('52998224725'), saida()), []);
    assert.deepStrictEqual(comCtx(f4('11222333000181'), saida({ destinatarioDoc: DEST_CNPJ })), []);
    assert.deepStrictEqual(comCtx(f4('11222333000199'), saida({ destinatarioDoc: DEST_CNPJ })), [P + 'transportadora: ' + CC.MSG_INVALIDO + ' (rejeição 542)']);
    assert.deepStrictEqual(comCtx(f4('12ABC34501DE35'), saida()), [msg848]);               // igual ao emitente: bloqueia
    assert.deepStrictEqual(comCtx(f4('45723174000110'), saida()), [msg848]);
    assert.deepStrictEqual(comCtx(f4('52998224725'), saida({ destinatarioDoc: '' })), [msg848]);
    assert.deepStrictEqual(comCtx({ modFrete: '4' }, saida()), []);
});

test('validar: entrada (846 contra o destinatário; 848 não bloqueia)', () => {
    assert.deepStrictEqual(comCtx(f3('11222333000181'), ENTRADA), []);
    assert.deepStrictEqual(comCtx(f3('12ABC34501DE35'), ENTRADA), [msg846]);               // emitente: nao e o remetente numa entrada
    assert.deepStrictEqual(comCtx(f3('45723174000110'), ENTRADA), [msg846]);
    ['12ABC34501DE35', '11222333000181', '45723174000110'].forEach(d => assert.deepStrictEqual(comCtx(f4(d), ENTRADA), [], d));
});

test('validar: tpNF fora de 0 e 1 não roda 846/848', () => {
    ['', undefined, '2', 'x'].forEach(tp => {
        assert.deepStrictEqual(comCtx(f3('45723174000110'), saida({ tpNF: tp })), [], String(tp));
        assert.deepStrictEqual(comCtx(f4('45723174000110'), saida({ tpNF: tp })), [], String(tp));
    });
});

test('validar: 847/849 nao implementadas e CPF nao casa por raiz de CNPJ', () => {
    ['0', '1', '2'].forEach(m => assert.deepStrictEqual(comCtx({ modFrete: m, transporta: { doc: '45723174000110' } }, saida()), [], m));
    // CPF de 11 digitos nunca vale como raiz de CNPJ
    assert.strictEqual(comCtx({ modFrete: '3', transporta: { doc: '52998224725' } }, saida({ emitenteDoc: '52998224000199', destinatarioDoc: '' })).length, 1);
});

test('avisos', () => {
    const A = (f, d, c) => T.avisos(f, d, c);
    const av9 = P + 'há frete, seguro ou outras despesas com a modalidade 9 (sem ocorrência de transporte); confira a modalidade.';
    assert.deepStrictEqual(A({ modFrete: '9' }, { vFrete: 100, vSeg: 0, vOutro: 0 }), [av9]);
    assert.deepStrictEqual(A({}, { vFrete: 0, vSeg: 5, vOutro: 0 }), [av9]);
    assert.deepStrictEqual(A({ modFrete: '9' }, { vFrete: 0, vSeg: 0, vOutro: 1 }), [av9]);
    assert.deepStrictEqual(A({ modFrete: '0' }, { vFrete: 100, vSeg: 5, vOutro: 1 }), []);
    assert.deepStrictEqual(A({ modFrete: '9' }, { vFrete: 0, vSeg: 0, vOutro: 0 }), []);
    assert.deepStrictEqual(A({ modFrete: '9' }), []);
    assert.deepStrictEqual(A({ modFrete: '0', reboques: [{ placa: 'ABC1234' }] }), [P + 'há reboque sem veículo; confira.']);
    assert.deepStrictEqual(A({ modFrete: '0', veiculo: { placa: 'ABC1234' }, reboques: [{ placa: 'ABC1234' }] }), []);
    assert.deepStrictEqual(A({ modFrete: '9' }, { vFrete: '1,5', vSeg: '0', vOutro: '' }), [av9]);   // texto com virgula, como o normalizar
    assert.deepStrictEqual(A({ modFrete: '9' }, { vFrete: '0,00', vSeg: 'abc' }), []);
    // 848 na entrada: so aviso (NAO CONFIRMADO)
    const av848 = P + 'com a modalidade 4 em nota de entrada, a transportadora deve ser a empresa que recebe a mercadoria (o emitente da nota); a regra oficial não detalha este caso (não confirmado, não bloqueia).';
    assert.deepStrictEqual(A({ modFrete: '4', transporta: { doc: '12ABC34501DE35' } }, undefined, { tpNF: '0' }), [av848]);
    assert.deepStrictEqual(A({ modFrete: '4', transporta: { doc: '12ABC34501DE35' } }, undefined, { tpNF: '1' }), []);
    assert.deepStrictEqual(A({ modFrete: '4' }, undefined, { tpNF: '0' }), []);
    assert.deepStrictEqual(A({ modFrete: '3', transporta: { doc: '12ABC34501DE35' } }, undefined, { tpNF: '0' }), []);
    assert.deepStrictEqual(A(undefined), []);
    assert.deepStrictEqual(A(completo(), { vFrete: 1, vSeg: 0, vOutro: 0 }), []);
});
