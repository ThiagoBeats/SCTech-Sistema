'use strict';
// XML da NF-e a partir do pedido: chave/DV, estrutura, valores contra NotaPedidoCore.montar e validacao no XSD oficial (offline).
const test = require('node:test');
const assert = require('node:assert');
const X = require('../js/nfe-xml-core.js');
require('./tabelas-fiscais-teste.js').registrarTabelasDeTeste();
const N = require('../js/nota-pedido-core.js');
const P = require('../js/produtos-fiscais-core.js');
const { validar } = require('../servidor/nfe-xsd');

const { comAssinatura, noXsd, base, estadoCom, TRIB, empresa, DEST, amb, PEDIDO, DH, gerar } = require('./nfe-xsd-ajuda.js');
const val = (xml, tg) => { const m = new RegExp('<' + tg + '>([^<]*)</' + tg + '>').exec(xml); return m ? m[1] : null; };
const todos = (xml, tg) => Array.from(xml.matchAll(new RegExp('<' + tg + '>([^<]*)</' + tg + '>', 'g')), m => m[1]);

// ---------- chave ----------
test('dv: chave de exemplo do MOC (DV 3) e resto 0/1 -> 0', () => {
    assert.strictEqual(X.dv('3508059999909091027055001000000001518005127'), 3);
    assert.strictEqual(X.chave({ cUF: '35', aamm: '0805', cnpj: '99999090910270', mod: 55, serie: 1, nNF: 1, tpEmis: 5, cNF: '18005127' }), '35080599999090910270550010000000015180051273');
    // so zeros: soma 0 -> resto 0 -> DV 0
    assert.strictEqual(X.dv('0'.repeat(43)), 0);
});

test('chave com CNPJ alfanumerico: letra vale ASCII - 48; tamanho 44', () => {
    const c = X.chave({ cUF: '35', aamm: '2612', cnpj: '12abc34501de35', mod: 55, serie: 1, nNF: 5, tpEmis: 1, cNF: '12345678' });
    assert.strictEqual(c.length, 44);
    assert.match(c, /^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$/);
    assert.strictEqual(c.slice(6, 20), '12ABC34501DE35');
    // conta independente: pesos 2..9 da direita para a esquerda
    const c43 = c.slice(0, 43);
    const valores = Array.from(c43, ch => ch.charCodeAt(0) - 48);
    let s = 0; valores.reverse().forEach((v, i) => { s += v * (2 + (i % 8)); });
    const r = s % 11;
    assert.strictEqual(Number(c[43]), r < 2 ? 0 : 11 - r);
    assert.throws(() => X.chave({ cUF: '35', aamm: '2612', cnpj: '12@45678901234', mod: 55, serie: 1, nNF: 5, tpEmis: 1, cNF: '1' }), /inválidas/);
});

test('novoCnf: 8 digitos, deterministico, nunca igual ao nNF', () => {
    assert.strictEqual(X.novoCnf(12, 0.5), '50000000');
    assert.strictEqual(X.novoCnf(1, 0), '00000000');
    assert.strictEqual(X.novoCnf(40123456, 0.40123456), '40123457');
    assert.strictEqual(X.novoCnf(0, 0), '00000001');
    assert.match(X.novoCnf(5, 0.999999999), /^\d{8}$/);
    assert.notStrictEqual(Number(X.novoCnf(77, 0.00000077)), 77);
});

test('tabelas do XSD: indPres, modFrete e tPag', () => {
    assert.deepStrictEqual(X.IND_PRES.map(o => o.v), ['0', '1', '2', '3', '4', '5', '9']);
    assert.deepStrictEqual(X.MOD_FRETE.map(o => o.v), ['0', '1', '2', '3', '4', '9']);
    assert.deepStrictEqual(X.TPAG.map(o => o.v), require('../js/tabelas-fiscais/tpag.js').itens.map(i => i.codigo));
    assert.deepStrictEqual(X.MOD_FRETE.map(o => o.v), require('../js/tabelas-fiscais/mod_frete.js').itens.map(i => i.codigo));
    assert.ok(X.TPAG.some(o => o.v === '01') && X.TPAG.some(o => o.v === '17') && X.TPAG.some(o => o.v === '99'));
});

// ---------- Simples (CRT 1) ----------
test('pedido Simples (CSOSN 102): XML passa no XSD oficial; estrutura e valores', async () => {
    const emp = empresa('simples', base());
    const { montagem, r } = gerar(emp);
    assert.deepStrictEqual(montagem.bloqueios, []);
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    await noXsd(r.xml, r.chave);
    const x = r.xml;
    assert.ok(x.startsWith('<NFe xmlns="http://www.portalfiscal.inf.br/nfe"><infNFe Id="NFe' + r.chave + '" versao="4.00">'));
    assert.ok(!/>\s+</.test(x), 'sem espacos entre tags');
    assert.ok(!/<[a-z]+:/i.test(x), 'sem prefixos');
    assert.strictEqual(r.chave.length, 44);
    assert.strictEqual(r.chave.slice(0, 6), '352612');
    assert.strictEqual(r.chave.slice(6, 20), '11222333000181');
    assert.strictEqual(r.chave.slice(20, 22), '55');
    assert.strictEqual(r.chave.slice(22, 25), '001');
    assert.strictEqual(r.chave.slice(25, 34), '000000012');
    assert.strictEqual(r.chave.slice(34, 35), '1');
    assert.strictEqual(r.chave.slice(35, 43), '40123456');
    assert.strictEqual(Number(r.chave[43]), X.dv(r.chave.slice(0, 43)));
    assert.strictEqual(val(x, 'cDV'), r.chave[43]);
    // ide
    assert.strictEqual(val(x, 'dhEmi'), '2026-12-17T09:58:00-03:00');
    assert.strictEqual(val(x, 'mod'), '55');
    assert.strictEqual(val(x, 'tpAmb'), '2');
    assert.strictEqual(val(x, 'tpEmis'), '1');
    assert.strictEqual(val(x, 'procEmi'), '0');
    assert.strictEqual(val(x, 'verProc'), 'SCTech 1.0.0');
    assert.strictEqual(val(x, 'indPres'), '1');
    assert.strictEqual(val(x, 'natOp'), 'Venda de mercadoria');
    assert.strictEqual(val(x, 'cMunFG'), '3550308');
    // emit
    assert.strictEqual(val(x, 'CRT'), '1');
    assert.strictEqual(val(x, 'IE'), '123456789012');
    // item: Simples nao leva IBSCBS e leva cAtivSN
    assert.ok(!/IBSCBS/.test(x));
    assert.strictEqual(todos(x, 'cAtivSN').length, 2);
    assert.strictEqual(todos(x, 'CSOSN')[0], '102');
    assert.strictEqual(todos(x, 'cEAN')[0], 'SEM GTIN');
    assert.strictEqual(todos(x, 'cProd')[0], 'cortina');
    assert.strictEqual(todos(x, 'xProd')[0], 'Cortina - Sala - 2,00 × 2,50 m');   // o XSD so aceita Latin-1: o travessao vira hifen
    // infAdic
    assert.strictEqual(val(x, 'infCpl'), 'Pedido #7');
});

test('totais e itens batem com NotaPedidoCore.montar; pag/detPag/vPag = vNF', async () => {
    const { montagem, r } = gerar(empresa('simples', base()));
    const x = r.xml;
    const reais = c => (c / 100).toFixed(2);
    const tot = x.slice(x.indexOf('<ICMSTot>'), x.indexOf('</ICMSTot>'));
    assert.strictEqual(val(tot, 'vProd'), reais(montagem.totais.valor));
    assert.strictEqual(val(tot, 'vDesc'), reais(montagem.totais.desconto));
    assert.strictEqual(val(tot, 'vICMS'), reais(montagem.totais.icms));
    assert.strictEqual(val(tot, 'vIPI'), reais(montagem.totais.ipi));
    assert.strictEqual(val(tot, 'vPIS'), reais(montagem.totais.pis));
    assert.strictEqual(val(tot, 'vCOFINS'), reais(montagem.totais.cofins));
    assert.strictEqual(val(tot, 'vNF'), reais(montagem.totais.valor - montagem.totais.desconto + montagem.totais.ipi));
    assert.strictEqual(val(tot, 'vNF'), reais(montagem.divisao.produtos.valor));
    // itens: soma dos vProd/vDesc dos itens = totais
    const dets = x.split('<det ').slice(1);
    assert.strictEqual(dets.length, montagem.linhas.length);
    const somaProd = dets.reduce((s, d) => s + Math.round(Number(val(d, 'vProd')) * 100), 0);
    assert.strictEqual(somaProd, montagem.totais.valor);
    const somaDesc = dets.reduce((s, d) => s + Math.round(Number(val(d, 'vDesc') || 0) * 100), 0);
    assert.strictEqual(somaDesc, montagem.totais.desconto);
    // pagamento
    const pag = x.slice(x.indexOf('<pag>'), x.indexOf('</pag>'));
    assert.strictEqual(val(pag, 'vPag'), val(tot, 'vNF'));
    assert.strictEqual(val(pag, 'tPag'), '01');
    assert.strictEqual(val(x, 'modFrete'), '9');
    // vUnCom x qCom = vProd (consistente)
    dets.forEach(d => assert.ok(Math.abs(Number(val(d, 'qCom')) * Number(val(d, 'vUnCom')) - Number(val(d, 'vProd'))) < 0.005));
});

test('dest: xNome de homologacao; em producao usa o nome do cliente', () => {
    const h = gerar(empresa('simples', base())).r.xml;
    assert.strictEqual(val(h.slice(h.indexOf('<dest>')), 'xNome'), 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL');
    assert.ok(!h.includes('Maria da Silva'));
    const p = gerar(empresa('simples', base()), { ambiente: 'producao' }).r.xml;
    assert.strictEqual(val(p.slice(p.indexOf('<dest>')), 'xNome'), 'Maria da Silva');
    assert.strictEqual(val(p, 'tpAmb'), '1');
});

test('idDest 1/2 pela UF e CFOP interno/externo; indIEDest 9 sem IE, 1 com IE, 2 para ISENTO', async () => {
    const emp = empresa('simples', base());
    const interno = gerar(emp).r.xml;
    assert.strictEqual(val(interno, 'idDest'), '1');
    assert.strictEqual(todos(interno, 'CFOP')[0], '5102');
    assert.strictEqual(val(interno, 'indIEDest'), '9');
    assert.ok(!/<dest>.*<IE>/.test(interno.slice(interno.indexOf('<dest>'), interno.indexOf('</dest>') + 7)));

    const sc = Object.assign({}, DEST, { uf: 'SC', ibge: '4205407', cep: '88010-000', cidade: 'Florianopolis' });
    // consumidor final nao contribuinte em outra UF exige DIFAL (Task 5): sem ele o item vira erro
    const semDifal = gerar(emp, { destinatario: sc }).r;
    assert.strictEqual(semDifal.ok, false);
    assert.ok(semDifal.erros.some(m => /informe o DIFAL para a UF de destino SC/.test(m)), JSON.stringify(semDifal.erros));
    const comDifal = base();
    Object.assign(comDifal.icms, { p_icms_uf_dest: '17', p_icms_inter: '12', difal_base: 'unica' });
    const g = gerar(empresa('simples', comDifal), { destinatario: sc });
    const ext = g.r.xml;
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(/<ICMSUFDest><vBCUFDest>[\d.]+<\/vBCUFDest><pICMSUFDest>17\.0000<\/pICMSUFDest><pICMSInter>12\.00<\/pICMSInter>/.test(ext), ext);
    assert.strictEqual(val(ext, 'idDest'), '2');
    assert.strictEqual(todos(ext, 'CFOP')[0], '6102');
    await noXsd(ext, g.r.chave);

    const comIe = Object.assign({}, DEST, { doc: '11.222.333/0001-81', ie: '123.456.789.012' });
    const g1 = gerar(emp, { destinatario: comIe });
    const d1 = g1.r.xml.slice(g1.r.xml.indexOf('<dest>'), g1.r.xml.indexOf('</dest>'));
    assert.strictEqual(val(d1, 'indIEDest'), '1');
    assert.strictEqual(val(d1, 'IE'), '123456789012');
    assert.strictEqual(val(d1, 'CNPJ'), '11222333000181');
    assert.ok(d1.indexOf('<indIEDest>') < d1.indexOf('<IE>'));
    await noXsd(g1.r.xml, g1.r.chave);

    const isento = Object.assign({}, DEST, { doc: '11.222.333/0001-81', ie: 'isento' });
    const g2 = gerar(emp, { destinatario: isento });
    const d2 = g2.r.xml.slice(g2.r.xml.indexOf('<dest>'), g2.r.xml.indexOf('</dest>'));
    assert.strictEqual(val(d2, 'indIEDest'), '2');
    assert.ok(!/<IE>/.test(d2));
    await noXsd(g2.r.xml, g2.r.chave);
});

test('caracteres especiais (& < acento) sao escapados e o XML continua valido no XSD', async () => {
    const item = base({ descricao: 'Cortina & Cia <Açaí> "Premium"' });
    const emp = empresa('simples', item, { razao_social: 'Cortinas & Persianas <ME>', nome_fantasia: 'Lar & Cia' });
    const dest = Object.assign({}, DEST, { rua: 'Rua João & Maria <1>', bairro: 'Vila Açaí' });
    const g = gerar(emp, { destinatario: dest, ambiente: 'producao' });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    const x = g.r.xml;
    assert.ok(x.includes('Cortinas &amp; Persianas &lt;ME&gt;'));
    assert.ok(x.includes('Cortina &amp; Cia &lt;Açaí&gt; &quot;Premium&quot; - Sala'));
    assert.ok(x.includes('Rua João &amp; Maria &lt;1&gt;'));
    assert.ok(!/&(?!amp;|lt;|gt;|quot;)/.test(x));
    assert.ok(!/<Açaí>|<ME>/.test(x));
    await noXsd(x, g.r.chave);
});

test('determinismo: mesmos dados geram o mesmo XML e a mesma chave', () => {
    const a = gerar(empresa('simples', base())).r;
    const b = gerar(empresa('simples', base())).r;
    assert.strictEqual(a.xml, b.xml);
    assert.strictEqual(a.chave, b.chave);
    const outro = gerar(empresa('simples', base()), { numero: 13 }).r;
    assert.notStrictEqual(outro.chave, a.chave);
});

// ---------- Regime Normal (CRT 3): ICMS CST + IBS/CBS ----------
test('pedido Regime Normal (CST 00 + IBS/CBS): XML passa no XSD oficial; valores do IBS/CBS', async () => {
    const item = base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001', pis_cst: '01', pis_aliq: '0,65', cofins_cst: '01', cofins_aliq: '3' });
    const emp = empresa('normal', item);
    const { montagem, r } = gerar(emp);
    assert.deepStrictEqual(montagem.bloqueios, []);
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    await noXsd(r.xml, r.chave);
    const x = r.xml;
    assert.strictEqual(val(x, 'CRT'), '3');
    assert.ok(!/cAtivSN/.test(x));
    assert.ok(!/tpRegimeIBSCBS/.test(x));
    // ICMS 00 com os valores do montar
    const l0 = montagem.linhas[0];
    const d0 = x.split('<det ')[1];
    assert.strictEqual(val(d0, 'CST'), '00');
    assert.strictEqual(val(d0, 'vBC'), ((l0.valor - l0.desconto) / 100).toFixed(2));
    assert.strictEqual(val(d0, 'vICMS'), (l0.tributos.icms / 100).toFixed(2));
    assert.strictEqual(val(d0, 'pICMS'), '18.0000');
    // IBS/CBS por item: base x aliquota, em centavos
    const base0 = l0.valor - l0.desconto;
    assert.strictEqual(val(d0.slice(d0.indexOf('<IBSCBS>')), 'pCBS'), '0.9000');
    assert.strictEqual(val(d0.slice(d0.indexOf('<IBSCBS>')), 'vCBS'), (Math.round(base0 * 0.009) / 100).toFixed(2));
    assert.strictEqual(val(d0.slice(d0.indexOf('<IBSCBS>')), 'vIBSUF'), (Math.round(base0 * 0.001) / 100).toFixed(2));
    assert.strictEqual(val(d0.slice(d0.indexOf('<IBSCBS>')), 'vIBSMun'), '0.00');
    // totais: ICMSTot do montar + IBSCBSTot somando os itens
    const tot = x.slice(x.indexOf('<ICMSTot>'), x.indexOf('</ICMSTot>'));
    assert.strictEqual(val(tot, 'vICMS'), (montagem.totais.icms / 100).toFixed(2));
    assert.strictEqual(val(tot, 'vBC'), (montagem.linhas.reduce((s, l) => s + l.valor - l.desconto, 0) / 100).toFixed(2));
    assert.strictEqual(val(tot, 'vPIS'), (montagem.totais.pis / 100).toFixed(2));
    assert.strictEqual(val(tot, 'vCOFINS'), (montagem.totais.cofins / 100).toFixed(2));
    const ibsTot = x.slice(x.indexOf('<IBSCBSTot>'));
    const somaCbs = todos(x.slice(0, x.indexOf('<total>')), 'vCBS').reduce((s, v) => s + Math.round(Number(v) * 100), 0);
    assert.strictEqual(val(ibsTot, 'vCBS'), (somaCbs / 100).toFixed(2));
    assert.strictEqual(val(ibsTot, 'vBCIBSCBS'), (montagem.linhas.reduce((s, l) => s + l.valor - l.desconto, 0) / 100).toFixed(2));
    assert.ok(x.indexOf('</ICMSTot>') < x.indexOf('<IBSCBSTot>'));
});

test('Regime Normal exige CST/cClassTrib do IBS/CBS, aliquotas e indPres', () => {
    // produto sem IBS/CBS no Regime Normal e pendencia do produto (2b): limpado depois de conferido, so para chegar ao XML
    const emp0 = empresa('normal', base({ icms_cod: '00', icms_aliq: '18' }));
    emp0.produtos_fiscais.itens.forEach(i => { i.ibscbs.cst = ''; i.ibscbs.cclasstrib = ''; });
    const sem = gerar(emp0).r;
    assert.strictEqual(sem.ok, false);
    assert.ok(sem.erros.some(m => /IBS\/CBS/.test(m)));
    const item = base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001' });
    const semAliq = gerar(empresa('normal', item, { nfe: { natureza_operacao: 'Venda', emite: true, trib: { ind_pres: '1' } } })).r;
    assert.strictEqual(semAliq.ok, false);
    assert.strictEqual(semAliq.erros.filter(m => /alíquota/.test(m)).length, 3);
    const semPres = gerar(empresa('normal', item, { nfe: { natureza_operacao: 'Venda', emite: true, trib: { p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' } } })).r;
    assert.strictEqual(semPres.ok, false);
    assert.ok(semPres.erros.some(m => /indPres/.test(m)));
    // CST 200 agora sai com gRed (valido no XSD); CST 620 ainda nao e gerado
    const sup = gerar(empresa('normal', base({ icms_cod: '00', icms_aliq: '18', ibscbs: { cst: '200', cclasstrib: '200030' }, ibscbs_cst: '200', cclasstrib: '200030' })));
    assert.strictEqual(sup.r.ok, true, JSON.stringify(sup.r.erros));
    assert.ok(/<gRed>/.test(sup.r.xml));
    const emp620 = empresa('normal', base({ icms_cod: '00', icms_aliq: '18' }));
    emp620.produtos_fiscais.itens.forEach(i => { i.ibscbs.cst = '620'; i.ibscbs.cclasstrib = '620001'; });   // limpado depois de conferido, so para chegar ao XML
    const naoSup = gerar(emp620).r;
    assert.strictEqual(naoSup.ok, false);
    assert.ok(naoSup.erros.some(m => /^Produto fiscal "Cortina": .*CST 620 do IBS\/CBS ainda não é gerado/.test(m)), JSON.stringify(naoSup.erros));
});

test('CST de IBS/CBS sem grupo (410) e MEI sem IBSCBS passam no XSD', async () => {
    const item = base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '410', cclasstrib: '410001' });
    const g = gerar(empresa('normal', item));
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(!/gIBSCBS>/.test(g.r.xml.slice(0, g.r.xml.indexOf('<total>'))));
    await noXsd(g.r.xml, g.r.chave);
    const mei = gerar(empresa('mei', base({ ibscbs_cst: '000', cclasstrib: '000001' })));
    assert.strictEqual(mei.r.ok, true, JSON.stringify(mei.r.erros));
    assert.strictEqual(val(mei.r.xml, 'CRT'), '4');
    assert.ok(!/IBSCBS/.test(mei.r.xml));
    await noXsd(mei.r.xml, mei.r.chave);
});

// ---------- Regime Normal (CRT 3): IBSCBS e IBSCBSTot pela arvore do XSD ----------
// nota de 1 item (operacao 1000,00) com o bloco IBS/CBS do produto; `data` = data da nota e da conferencia do produto
const PED1 = { id: 7, valor: 1000, maoObra: 0, ambientes: [amb('Sala', 1000)], itens: [] };
function notaIbs(ib, data) {
    data = data || '2026-12-17';
    const item = base({ icms_cod: '00', icms_aliq: '18', ibscbs: ib, ibscbs_cst: ib.cst, cclasstrib: ib.cclasstrib });
    const g = gerar(empresa('normal', item, { dataConf: data }), { pedido: PED1, data });
    const x = g.r.xml || '';
    const i = x.indexOf('<IBSCBS>');
    return { g, x, det: i < 0 ? '' : x.slice(i, x.indexOf('</IBSCBS>') + 9), tot: x.includes('<IBSCBSTot>') ? x.slice(x.indexOf('<IBSCBSTot>'), x.indexOf('</IBSCBSTot>') + 12) : '' };
}
async function ibsOk(ib, data) {
    const n = notaIbs(ib, data);
    assert.deepStrictEqual(n.g.montagem.bloqueios, []);
    assert.strictEqual(n.g.r.ok, true, JSON.stringify(n.g.r.erros));
    await noXsd(n.g.r.xml, n.g.r.chave);
    return n;
}

test('IBSCBS no XML: 000/000001', async () => {
    const n = await ibsOk({ cst: '000', cclasstrib: '000001' });
    assert.strictEqual(n.det, '<IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>1000.00</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>1.00</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>1.00</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>9.00</vCBS></gCBS></gIBSCBS></IBSCBS>');
    assert.strictEqual(val(n.tot, 'vBCIBSCBS'), '1000.00');
    assert.strictEqual(val(n.tot, 'vIBS'), '1.00');
    assert.strictEqual(val(n.tot, 'vCBS'), '9.00');
});

test('IBSCBS no XML: 200/200030 com gRed', async () => {
    const n = await ibsOk({ cst: '200', cclasstrib: '200030' });
    assert.strictEqual(todos(n.det, 'pRedAliq').join(), '60.0000,60.0000,60.0000');
    assert.strictEqual(todos(n.det, 'pAliqEfet').join(), '0.0400,0.0000,0.3600');
    assert.strictEqual(val(n.det, 'vIBS'), '0.40');
    assert.strictEqual(val(n.det, 'vCBS'), '3.60');
});

const DIF50 = { p_dif_ibs_uf: '50', p_dif_ibs_mun: '50', p_dif_cbs: '50' };
test('IBSCBS no XML: 510/510001 com gDif e total com vDif', async () => {
    const n = await ibsOk(Object.assign({ cst: '510', cclasstrib: '510001' }, DIF50));
    assert.strictEqual((n.det.match(/<gDif>/g) || []).length, 3);
    assert.strictEqual(todos(n.det, 'pDif').join(), '50.0000,50.0000,50.0000');
    assert.strictEqual(todos(n.det, 'vDif').join(), '0.50,0.00,4.50');
    assert.strictEqual(todos(n.tot, 'vDif').join(), '0.50,0.00,4.50');
    assert.strictEqual(val(n.tot, 'vCBS'), '4.50');
});

test('IBSCBS no XML: 515/515001 com gRed e gDif', async () => {
    const n = await ibsOk(Object.assign({ cst: '515', cclasstrib: '515001' }, DIF50));
    assert.strictEqual(todos(n.det, 'pAliqEfet').join(), '0.0400,0.0000,0.3600');
    assert.strictEqual(todos(n.det, 'vDif').join(), '0.20,0.00,1.80');
});

test('IBSCBS no XML: 550/550001 com gTribRegular', async () => {
    const n = await ibsOk({ cst: '550', cclasstrib: '550001', p_ibs_uf: '0', p_ibs_mun: '0', p_cbs: '0', reg_cst: '000', reg_cclasstrib: '000001' });
    assert.ok(n.det.includes('<gTribRegular><CSTReg>000</CSTReg><cClassTribReg>000001</cClassTribReg><pAliqEfetRegIBSUF>0.1000</pAliqEfetRegIBSUF><vTribRegIBSUF>1.00</vTribRegIBSUF><pAliqEfetRegIBSMun>0.0000</pAliqEfetRegIBSMun><vTribRegIBSMun>0.00</vTribRegIBSMun><pAliqEfetRegCBS>0.9000</pAliqEfetRegCBS><vTribRegCBS>9.00</vTribRegCBS></gTribRegular>'), n.det);
    assert.strictEqual(val(n.tot, 'vIBS'), '0.00');
});

test('IBSCBS no XML: crédito presumido com xDecPag; condSus vai para vCredPresCondSus', async () => {
    const ib = { cst: '000', cclasstrib: '000003', cred_pres: { cod: '01', p_ibs: '1', p_cbs: '2', dec_pag: true } };
    const n = await ibsOk(ib, '2027-01-02');
    assert.ok(/<gCredPresOper><vBCCredPres>1000\.00<\/vBCCredPres><cCredPres>01<\/cCredPres><xDecPag>Declaro, para fins/.test(n.det));
    assert.ok(n.det.includes('<gIBSCredPres><pCredPres>1.0000</pCredPres><vCredPres>10.00</vCredPres></gIBSCredPres><gCBSCredPres><pCredPres>2.0000</pCredPres><vCredPres>20.00</vCredPres></gCBSCredPres>'));
    assert.strictEqual(todos(n.tot, 'vCredPres').join(), '10.00,20.00');
    assert.strictEqual(todos(n.tot, 'vCredPresCondSus').join(), '0.00,0.00');
    const s = await ibsOk(Object.assign({}, ib, { cred_pres: Object.assign({}, ib.cred_pres, { cond_sus: true }) }), '2027-01-02');
    assert.ok(s.det.includes('<gIBSCredPres><pCredPres>1.0000</pCredPres><vCredPresCondSus>10.00</vCredPresCondSus></gIBSCredPres>'));
    assert.ok(!/<vCredPres>/.test(s.det));
    assert.strictEqual(todos(s.tot, 'vCredPresCondSus').join(), '10.00,20.00');
    assert.strictEqual(todos(s.tot, 'vCredPres').join(), '0.00,0.00');
});

test('IBSCBS no XML: 410/410001 so CST/cClassTrib; 410/410003 com indDoacao', async () => {
    const n = await ibsOk({ cst: '410', cclasstrib: '410001' });
    assert.strictEqual(n.det, '<IBSCBS><CST>410</CST><cClassTrib>410001</cClassTrib></IBSCBS>');
    assert.strictEqual(val(n.tot, 'vBCIBSCBS'), '0.00');
    const d = await ibsOk({ cst: '410', cclasstrib: '410003', ind_doacao: true });
    assert.strictEqual(d.det, '<IBSCBS><CST>410</CST><cClassTrib>410003</cClassTrib><indDoacao>1</indDoacao></IBSCBS>');
});

// nota de 2 itens com blocos de IBS/CBS diferentes (o calculo de cada item entra pronto em linhas[].calculo)
function nota2Itens(adultera) {
    const emp = empresa('normal', base({ icms_cod: '00', icms_aliq: '18' }));
    const montagem = gerar(emp, { pedido: PED1, data: '2026-12-17' }).montagem;
    const l = montagem.linhas[0];
    const op = require('../js/nfe-calculo-core.js').operacao({ ufEmit: 'SP', ufDest: 'SP', ie: DEST.ie });
    const calc = ib => require('../js/nfe-calculo-core.js').calcularItem({ linha: l, produto: Object.assign({}, l.produto, { ibscbs: P.normalizarItem({ ibscbs: ib }).ibscbs }), regime: 'normal', op, ufDest: 'SP', aliqIbs: TRIB, data: '2026-12-17' });
    const c1 = calc({ cst: '000', cclasstrib: '000001' }), c2 = calc({ cst: '200', cclasstrib: '200030' });
    assert.deepStrictEqual([c1.erros, c2.erros], [[], []]);
    if (adultera) adultera(c2);
    montagem.linhas = [Object.assign({}, l, { calculo: c1 }), Object.assign({}, l, { calculo: c2 })];
    return X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
}
test('IBSCBSTot de 2 itens (000/000001 + 200/200030): vBCIBSCBS 2000,00, vIBSUF 1,40, vIBS 1,40, vCBS 12,60; passa no XSD', async () => {
    const r = nota2Itens();
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    await noXsd(r.xml, r.chave);
    const tot = r.xml.slice(r.xml.indexOf('<IBSCBSTot>'));
    assert.strictEqual(val(tot, 'vBCIBSCBS'), '2000.00');
    assert.strictEqual(val(tot, 'vIBSUF'), '1.40');
    assert.strictEqual(val(tot, 'vIBS'), '1.40');
    assert.strictEqual(val(tot, 'vCBS'), '12.60');
});

test('guarda: IBSCBSTot adulterado nao confere com os det e nao sai XML', () => {
    const r = nota2Itens(c => { c.ibscbs.somas.vIBS += 100; });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Erro interno: total da nota não confere com os itens (vIBS).'), JSON.stringify(r.erros));
    assert.strictEqual(r.xml, undefined);
    const ok = nota2Itens();
    const dets = ok.xml.split('<det ').slice(1).map(d => '<det ' + d);
    const icms = ok.xml.slice(ok.xml.indexOf('<ICMSTot>'), ok.xml.indexOf('</ICMSTot>') + 10);
    const ibs = ok.xml.slice(ok.xml.indexOf('<IBSCBSTot>'), ok.xml.indexOf('</IBSCBSTot>') + 12);
    assert.strictEqual(X.conferirTotais(dets, icms, ibs), '');
    assert.strictEqual(X.conferirTotais(dets, icms, ibs.replace(/<vCBS>[^<]*<\/vCBS>/, '<vCBS>1.00</vCBS>')), 'vCBS');
});

// ---------- varredura dos grupos de ICMS / IPI / PIS / COFINS no XSD ----------
test('grupos de impostos suportados passam no XSD oficial', async () => {
    const casos = [
        ['simples', { icms_cod: '101', cred_sn: '2,5' }],
        ['simples', { icms_cod: '103' }], ['simples', { icms_cod: '300' }], ['simples', { icms_cod: '400' }],
        ['simples', { icms_cod: '500' }], ['simples', { icms_cod: '900' }],
        ['simples', { pis_cst: '01', pis_aliq: '0,65', cofins_cst: '01', cofins_aliq: '3' }],
        ['simples', { pis_cst: '03', pis_aliq: '0,5', cofins_cst: '03', cofins_aliq: '0,5' }],
        ['simples', { pis_cst: '07', cofins_cst: '07' }],
        ['simples', { pis_cst: '99', cofins_cst: '99' }],
        ['simples', { ipi: { usa: true, cst: '50', enq: '999', aliq: '5' } }],
        ['simples', { ipi: { usa: true, cst: '53', enq: '999' } }],
        ['simples_excesso', { icms_cod: '00', icms_aliq: '12' }],
        ['normal', { icms_cod: '20', icms_aliq: '18', icms_red_bc: '33,33', ibscbs_cst: '000', cclasstrib: '000001' }],
        ['normal', { icms_cod: '40', ibscbs_cst: '000', cclasstrib: '000001' }],
        ['normal', { icms_cod: '41', ibscbs_cst: '000', cclasstrib: '000001' }],
        ['normal', { icms_cod: '60', ibscbs_cst: '000', cclasstrib: '000001' }],
        ['normal', { icms_cod: '90', icms_aliq: '12', ibscbs_cst: '000', cclasstrib: '000001' }],
        ['normal', { icms_cod: '00', icms_aliq: '18', ibscbs_cst: '010', cclasstrib: '010999', ipi: { usa: true, cst: '99', enq: '999', aliq: '10' } }]
    ];
    for (const [regime, extra] of casos) {
        const item = base(Object.assign({ cativ_sn: '01' }, extra));
        const g = gerar(empresa(regime, item));
        assert.strictEqual(g.r.ok, true, regime + ' ' + JSON.stringify(extra) + ' ' + JSON.stringify(g.r.erros));
        const r = await validar(comAssinatura(g.r.xml, g.r.chave), 'nfe');
        assert.deepStrictEqual(r.erros, [], regime + ' ' + JSON.stringify(extra));
    }
});

test('IPI tributado entra no vNF e nos totais do montar', async () => {
    const item = base({ ipi: { usa: true, cst: '50', enq: '999', aliq: '5' } });
    const { montagem, r } = gerar(empresa('simples', item));
    assert.ok(montagem.totais.ipi > 0);
    const tot = r.xml.slice(r.xml.indexOf('<ICMSTot>'), r.xml.indexOf('</ICMSTot>'));
    assert.strictEqual(val(tot, 'vIPI'), (montagem.totais.ipi / 100).toFixed(2));
    assert.strictEqual(val(tot, 'vNF'), ((montagem.totais.valor - montagem.totais.desconto + montagem.totais.ipi) / 100).toFixed(2));
    assert.strictEqual(val(r.xml.slice(r.xml.indexOf('<pag>')), 'vPag'), val(tot, 'vNF'));
});

test('persiana com quantidade e avulso viram itens; XML valido', async () => {
    const pers = base({ id: 'pers:ROMANA', tipo: 'persiana', chave: 'ROMANA', nome: 'Persiana Romana', descricao: 'Persiana Romana' });
    const avulso = base({ id: 'av:1', tipo: 'avulso', nome: 'Trilho', descricao: 'Trilho de aluminio', material_id: 'm1', unidade: 'M' });
    const emp = empresa('simples', base());
    emp.produtos_fiscais = estadoCom('simples', base(), pers, avulso);
    const ped = { id: 9, valor: 5000, maoObra: 0, desconto_valor: 0, ambientes: [amb('Sala', 1000),
        { amb: 'Quarto', produto_tipo: 'persiana', persiana: { modelo: 'Romana', largura: 1, altura: 1, quantidade: 3 }, tecidos: [{ total_material: 3000 }] }],
    itens: [{ materialId: 'm1', nome: 'Trilho', quantidade: 2, unidade: 'm', subtotal: 1000 }] };
    const g = gerar(emp, { pedido: ped, pedidoId: 9 });
    assert.deepStrictEqual(g.montagem.bloqueios, []);
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(todos(g.r.xml, 'qCom').join(','), '1.0000,3.0000,2.0000');
    assert.strictEqual(todos(g.r.xml, 'uCom')[2], 'M');
    assert.ok(g.r.xml.includes('<det nItem="3">'));
    assert.strictEqual(val(g.r.xml, 'infCpl'), 'Pedido #9');
    await noXsd(g.r.xml, g.r.chave);
});

// ---------- erros ----------
test('bloqueios do montar e parametros invalidos viram erros, sem XML', () => {
    const emp = empresa('simples', base());
    const ruim = gerar(emp, { destinatario: Object.assign({}, DEST, { doc: '' }) });
    assert.strictEqual(ruim.r.ok, false);
    assert.ok(ruim.r.erros.some(m => /CPF ou CNPJ/.test(m)));
    assert.strictEqual(ruim.r.xml, undefined);
    const e = (extra) => gerar(emp, extra).r;
    assert.ok(e({ pagamento: {} }).erros.some(m => /Forma de pagamento/.test(m)));
    assert.ok(e({ pagamento: { tPag: '99' } }).erros.some(m => /Outros/.test(m)));
    assert.ok(e({ frete: { modFrete: '7' } }).erros.some(m => /Frete/.test(m)));
    assert.ok(e({ numero: 0 }).erros.some(m => /Número/.test(m)));
    assert.ok(e({ cnf: '123' }).erros.some(m => /cNF/.test(m)));
    assert.ok(e({ cnf: '00000012' }).erros.some(m => /cNF/.test(m)));
    assert.ok(e({ dhEmi: 'ontem' }).erros.some(m => /emissão/.test(m)));
    const semInd = gerar(empresa('simples', base(), { nfe: { natureza_operacao: 'Venda', emite: true } })).r;
    assert.ok(semInd.erros.some(m => /indPres/.test(m)));
    const semNat = gerar(empresa('simples', base(), { nfe: { emite: true, trib: TRIB } })).r;
    assert.ok(semNat.erros.some(m => /natureza/.test(m)));
    assert.strictEqual(X.montar({}).ok, false);
});

test('pagamento: indPag e xPag (Outros) e 90 sem pagamento passam no XSD; ICMS incompleto vira erro', async () => {
    const emp = empresa('simples', base());
    const a = gerar(emp, { pagamento: { tPag: '99', xPag: 'Permuta', indPag: '1' } });
    assert.strictEqual(a.r.ok, true, JSON.stringify(a.r.erros));
    assert.ok(a.r.xml.includes('<detPag><indPag>1</indPag><tPag>99</tPag><xPag>Permuta</xPag><vPag>'));
    await noXsd(a.r.xml, a.r.chave);
    const b = gerar(emp, { pagamento: { tPag: '90' } });
    assert.ok(b.r.xml.includes('<tPag>90</tPag><vPag>0.00</vPag>'));
    await noXsd(b.r.xml, b.r.chave);
    // ICMS02 (monofasico) agora e gerado; se o adRemICMS sumir depois da conferencia o calculo recusa e a nota nao sai
    const monofasico = base({ icms_cod: '02', ibscbs_cst: '000', cclasstrib: '000001' });
    monofasico.icms.ad_rem = '1,2';
    const empN = empresa('normal', monofasico);
    const d = gerar(empN);
    assert.strictEqual(d.r.ok, true, JSON.stringify(d.r.erros));
    assert.ok(d.r.xml.includes('<ICMS02>'));
    empN.produtos_fiscais.itens[0].icms.ad_rem = '';
    const c = gerar(empN);
    assert.strictEqual(c.r.ok, false);
    assert.ok(c.r.erros.some(m => /^Produto fiscal "Cortina": ICMS/.test(m)), JSON.stringify(c.r.erros));
});

test('IE ISENTO do emitente segue o XSD (emit/IE aceita ISENTO)', async () => {
    const g = gerar(empresa('simples', base(), { inscricao_estadual: 'isento' }));
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(val(g.r.xml.slice(g.r.xml.indexOf('<emit>')), 'IE'), 'ISENTO');
    await noXsd(g.r.xml, g.r.chave);
});

test('texto fora do Latin-1 (aspas curvas, travessao, euro, emoji) vira equivalente simples e continua valido no XSD', async () => {
    const item = base({ descricao: '  Cortina \u201Cluxo\u201D \u2013 azul \u20AC \u{1F600}  ' });
    const g = gerar(empresa('simples', item), { ambiente: 'producao', destinatario: Object.assign({}, DEST, { nome: 'Z\u00E9 \u2019Silva\u2019 ' }) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(todos(g.r.xml, 'xProd')[0], 'Cortina &quot;luxo&quot; - azul EUR ? - Sala - 2,00 × 2,50 m');
    assert.ok(g.r.xml.includes("<xNome>Zé 'Silva'</xNome>"));
    await noXsd(g.r.xml, g.r.chave);
});

// ---------- contingencia SVC (tpEmis 6/7, dhCont, xJust) ----------
test('tipoSvc: SVC-RS para AM BA GO MA MS MT PE PR; SVC-AN para as outras; TPEMIS_SVC', () => {
    ['AM', 'BA', 'GO', 'MA', 'MS', 'MT', 'PE', 'PR'].forEach(uf => assert.strictEqual(X.tipoSvc(uf), 'SVC-RS', uf));
    ['SC', 'SP', 'RS', 'MG', 'AC', 'TO', 'DF'].forEach(uf => assert.strictEqual(X.tipoSvc(uf), 'SVC-AN', uf));
    assert.strictEqual(X.tipoSvc('pr'), 'SVC-RS');
    assert.strictEqual(X.tipoSvc('XX'), null);
    assert.deepStrictEqual(X.TPEMIS_SVC, { 'SVC-AN': 6, 'SVC-RS': 7 });
});

test('contingencia SVC-AN (SP): tpEmis 6, dhCont e xJust apos verProc, chave com tpEmis no digito 35; passa no XSD', async () => {
    const emp = empresa('simples', base());
    const { r } = gerar(emp, { contingencia: { tpEmis: 6, dhCont: DH, xJust: 'SEFAZ do estado fora do ar desde as 09h' } });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    await noXsd(r.xml, r.chave);
    assert.strictEqual(r.chave[34], '6');
    assert.strictEqual(Number(r.chave[43]), X.dv(r.chave.slice(0, 43)));
    assert.strictEqual(val(r.xml, 'tpEmis'), '6');
    assert.strictEqual(val(r.xml, 'cDV'), r.chave[43]);
    assert.strictEqual(val(r.xml, 'dhCont'), '2026-12-17T09:58:00-03:00');
    assert.strictEqual(val(r.xml, 'xJust'), 'SEFAZ do estado fora do ar desde as 09h');
    assert.match(r.xml, /<verProc>[^<]*<\/verProc><dhCont>[^<]+<\/dhCont><xJust>[^<]+<\/xJust><\/ide>/);
});

test('contingencia SVC-RS (PR): tpEmis 7, dhCont como texto, xJust sanitizado Latin-1; passa no XSD', async () => {
    const emp = empresa('simples', base(), { uf: 'PR', municipio_ibge: '4106902' });
    const { r } = gerar(emp, { destinatario: Object.assign({}, DEST, { uf: 'PR', ibge: '4106902' }),
        contingencia: { tpEmis: 7, dhCont: '2026-12-17T08:30:00-03:00', xJust: ' Falha — SEFAZ “fora” do ar hoje … ' } });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    await noXsd(r.xml, r.chave);
    assert.strictEqual(r.chave[34], '7');
    assert.strictEqual(val(r.xml, 'dhCont'), '2026-12-17T08:30:00-03:00');
    assert.strictEqual(val(r.xml, 'xJust'), 'Falha - SEFAZ &quot;fora&quot; do ar hoje ...');
});

test('contingencia: tpEmis que nao e o SVC da UF, justificativa curta/longa e dhCont invalido viram erro; sem contingencia nada muda', () => {
    const emp = empresa('simples', base());
    const J = 'Justificativa com mais de quinze';
    const erros = c => { const { r } = gerar(emp, { contingencia: c }); assert.strictEqual(r.ok, false); return r.erros.join(' | '); };
    assert.match(erros({ tpEmis: 7, dhCont: DH, xJust: J }), /SVC-AN/);
    assert.match(erros({ tpEmis: 1, dhCont: DH, xJust: J }), /contingência/i);
    assert.match(erros({ tpEmis: 6, dhCont: DH, xJust: 'curta' }), /15 a 256/);
    assert.match(erros({ tpEmis: 6, dhCont: DH, xJust: 'x'.repeat(257) }), /15 a 256/);
    assert.match(erros({ tpEmis: 6, dhCont: 'ontem', xJust: J }), /entrada na contingência/);
    assert.match(erros({ tpEmis: 6, dhCont: new Date('x'), xJust: J }), /entrada na contingência/);
    const a = gerar(emp).r, b = gerar(emp, { contingencia: null }).r;
    assert.strictEqual(a.xml, b.xml);
    assert.strictEqual(a.chave[34], '1');
    assert.ok(!/dhCont|xJust/.test(a.xml));
});

test('contingencia: dhCont depois da dhEmi vira erro; igual ou antes passa', () => {
    const emp = empresa('simples', base());
    const J = 'Justificativa com mais de quinze';
    const depois = gerar(emp, { contingencia: { tpEmis: 6, dhCont: new Date(DH.getTime() + 60000), xJust: J } }).r;
    assert.strictEqual(depois.ok, false);
    assert.match(depois.erros.join(' | '), /posterior à emissão/);
    assert.strictEqual(gerar(emp, { contingencia: { tpEmis: 6, dhCont: DH, xJust: J } }).r.ok, true);
    assert.strictEqual(gerar(emp, { contingencia: { tpEmis: 6, dhCont: new Date(DH.getTime() - 3600000), xJust: J } }).r.ok, true);
});

test('NfeXmlCore.tipoSvc(uf) == nfe-ws.contingencia(uf) nas 27 UFs', () => {
    const NfeWs = require('../servidor/nfe-ws.js');
    const ufs = Object.keys(require('../js/nfe-evento-core.js').UF_COD);
    assert.strictEqual(ufs.length, 27);
    ufs.forEach(uf => assert.strictEqual(X.tipoSvc(uf), NfeWs.contingencia(uf), uf));
});

test('finalidade da empresa diferente de 1 bloqueia', () => {
    const FE = require('../js/fiscal-empresa-core.js');
    for (const c of ['2', '3', '4', '5', '6']) {
        const emp = empresa('simples', base()); emp.nfe.finalidade = c;
        const r = gerar(emp).r;
        assert.strictEqual(r.ok, false);
        assert.ok(r.erros.includes(FE.pendenciaFinalidadeEmpresa(c)), c);
    }
});

test('tPag: todas as formas vigentes da tabela geram; as fora da vigencia e inexistentes seguem bloqueadas', async () => {
    const emp = empresa('simples', base());
    const tab = require('../js/tabelas-fiscais/tpag.js').itens;
    const vigentes = tab.filter(i => (!i.inicio || '2026-12-17' >= i.inicio) && (!i.fim || '2026-12-17' <= i.fim));
    for (const i of vigentes) {
        const g = gerar(emp, { pagamento: i.codigo === '99' ? { tPag: '99', xPag: 'Permuta' } : { tPag: i.codigo } });
        assert.strictEqual(g.r.ok, true, i.codigo + ' ' + JSON.stringify(g.r.erros));
        assert.ok(g.r.xml.includes('<tPag>' + i.codigo + '</tPag>'), i.codigo);
        await noXsd(g.r.xml, g.r.chave);
    }
    for (const c of ['20', '21', '22', '23', '24', '91']) assert.ok(vigentes.some(i => i.codigo === c), c);
    assert.strictEqual(X.TPAG_SUPORTADOS, undefined);
    assert.ok(gerar(emp, { pagamento: { tPag: '06' } }).r.erros.some(m => /escolha uma opção/.test(m)));
});

test('PIS/COFINS CST 50 a 98 saem como Outr; erro do calculo sai com o nome do produto', async () => {
    const g = gerar(empresa('simples', base({ pis_cst: '50', cofins_cst: '70' })));
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<PISOutr><CST>50</CST>') && g.r.xml.includes('<COFINSOutr><CST>70</CST>'));
    await noXsd(g.r.xml, g.r.chave);
    // erro do calculo (aqui o CST sumiu depois da conferencia) sai com o nome do produto
    const emp = empresa('simples', base());
    emp.produtos_fiscais.itens[0].pis.cst = '10';
    const ruim = gerar(emp);
    assert.strictEqual(ruim.r.ok, false);
    assert.ok(ruim.r.erros.some(e => /^Produto fiscal "Cortina": o CST 10 do PIS não tem grupo conhecido\.$/.test(e)), JSON.stringify(ruim.r.erros));
});

// ---------- Task 8: ICMSTot e vNF ----------
const NCc = require('../js/nfe-calculo-core.js');
// o cadastro/montagem do pedido ainda bloqueia ST (some na Task 9): o calculo do item entra pronto em linhas[].calculo
function montarComCalculo(emp, calcular, arg) {
    const montagem = gerar(emp).montagem;
    const l = montagem.linhas[0];
    const op = NCc.operacao({ ufEmit: 'SP', ufDest: 'SP', ie: DEST.ie });
    const calc = calcular(l, op);
    assert.deepStrictEqual(calc.erros, []);
    montagem.linhas[0] = Object.assign({}, l, { calculo: calc });
    return X.montar(Object.assign({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' }, arg));
}

test('ICMSTot: soma real dos itens (ICMS10 com ST e IPI), vNF pela fórmula oficial e vPag = vNF; passa no XSD', async () => {
    const emp = empresa('normal', base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001' }));
    const r = montarComCalculo(emp, (l, op) => {
        const prodST = Object.assign({}, l.produto, { icms: { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18', p_fcp_st: '2' },
            ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '10' } });
        return NCc.calcularItem({ linha: l, produto: prodST, regime: 'normal', op, ufDest: 'SP', aliqIbs: TRIB });
    });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    const x = r.xml;
    const tot = x.slice(x.indexOf('<ICMSTot>'), x.indexOf('</ICMSTot>'));
    const c = tg => Math.round(Number(val(tot, tg)) * 100);
    const dets = x.split('<det ').slice(1);
    const somaDet = (grupo, tg) => dets.reduce((s, d) => { const m = new RegExp('<' + grupo + '>.*?</' + grupo + '>').exec(d); const v = m && new RegExp('<' + tg + '>([^<]*)</' + tg + '>').exec(m[0]); return s + (v ? Math.round(Number(v[1]) * 100) : 0); }, 0);
    assert.ok(c('vBCST') > 0 && c('vST') > 0 && c('vFCPST') > 0 && c('vIPI') > 0);
    assert.strictEqual(c('vBC'), somaDet('ICMS', 'vBC'));
    assert.strictEqual(c('vICMS'), somaDet('ICMS', 'vICMS'));
    assert.strictEqual(c('vBCST'), somaDet('ICMS', 'vBCST'));
    assert.strictEqual(c('vST'), somaDet('ICMS', 'vICMSST'));
    assert.strictEqual(c('vFCPST'), somaDet('ICMS', 'vFCPST'));
    assert.strictEqual(c('vIPI'), somaDet('IPI', 'vIPI'));
    assert.strictEqual(c('vNF'), c('vProd') - c('vDesc') + c('vST') + c('vFCPST') + c('vFrete') + c('vSeg') + c('vOutro') + c('vIPI'));
    assert.strictEqual(val(x.slice(x.indexOf('<pag>')), 'vPag'), val(tot, 'vNF'));
    assert.ok(!/vFCPUFDest|qBCMono/.test(tot), tot);
    await noXsd(x, r.chave);
});

test('guarda: o ICMSTot sempre confere com os det; total inconsistente vira erro interno e não sai XML', () => {
    const ok = gerar(empresa('simples', base()));
    assert.strictEqual(ok.r.ok, true);
    const dets = ok.r.xml.split('<det ').slice(1).map(d => '<det ' + d);
    const totOk = ok.r.xml.slice(ok.r.xml.indexOf('<ICMSTot>'), ok.r.xml.indexOf('</ICMSTot>') + 10);
    assert.strictEqual(X.conferirTotais(dets, totOk), '');
    // total com vICMS diferente da soma dos det
    assert.strictEqual(X.conferirTotais(dets, totOk.replace(/<vICMS>[^<]*<\/vICMS>/, '<vICMS>1.00</vICMS>')), 'vICMS');
    // calculo inconsistente injetado: somas diferem dos valores que o det emite
    const emp = empresa('normal', base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001' }));
    const r = montarComCalculo(emp, (l, op) => {
        const calc = NCc.calcularItem({ linha: l, produto: l.produto, regime: 'normal', op, ufDest: 'SP', aliqIbs: TRIB });
        calc.somas.vICMS += 100;
        return calc;
    });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Erro interno: total da nota não confere com os itens (vICMS).'), JSON.stringify(r.erros));
    assert.strictEqual(r.xml, undefined);
});

test('monofásico (CST 02, 15, 53, 61): totais do calculo ao XML, ICMSTot = soma dos det, passa no XSD', async () => {
    const emp = empresa('normal', base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001' }));
    const montagem = gerar(emp).montagem;
    const l0 = montagem.linhas[0];
    const op = NCc.operacao({ ufEmit: 'SP', ufDest: 'SP', ie: DEST.ie });
    const blocos = [{ cod: '02', ad_rem: '1,2' }, { cod: '15', ad_rem: '1,2', ad_rem_reten: '0,5', p_red_ad_rem: '10', mot_red_ad_rem: '1' },
        { cod: '53', ad_rem: '1,2', p_dif_mono: '50' }, { cod: '61', ad_rem_ret: '0,5' }];
    const calcs = blocos.map(b => {
        const c = NCc.calcularItem({ linha: l0, produto: Object.assign({}, l0.produto, { icms: b }), regime: 'normal', op, ufDest: 'SP', aliqIbs: TRIB });
        assert.deepStrictEqual(c.erros, []);
        return c;
    });
    montagem.linhas = calcs.map(c => Object.assign({}, l0, { calculo: c }));
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    const x = r.xml;
    const tot = x.slice(x.indexOf('<ICMSTot>'), x.indexOf('</ICMSTot>'));
    const cents = s => Math.round(Number(s) * 100);
    const somaDet = tg => x.split('<det ').slice(1).map(d => d.slice(0, d.indexOf('</det>'))).reduce((s, d) => s + todos(d, tg).reduce((a, v) => a + cents(v), 0), 0);
    ['vICMSMono', 'vICMSMonoReten', 'vICMSMonoRet'].forEach(tg => {
        assert.ok(somaDet(tg) > 0, tg);
        assert.strictEqual(cents(val(tot, tg)), somaDet(tg), tg);
    });
    const q = tg => x.split('<det ').slice(1).map(d => d.slice(0, d.indexOf('</det>'))).reduce((s, d) => s + todos(d, tg).reduce((a, v) => a + Number(v), 0), 0);
    ['qBCMono', 'qBCMonoReten', 'qBCMonoRet'].forEach(tg => assert.strictEqual(val(tot, tg), q(tg).toFixed(2), tg));
    assert.ok(tot.includes('<qBCMono>') && tot.includes('<vICMSMonoRet>'), tot);
    await noXsd(x, r.chave);
    // a guarda cobre o monofasico: total adulterado vira erro
    const dets = x.split('<det ').slice(1).map(d => '<det ' + d);
    assert.strictEqual(X.conferirTotais(dets, tot.replace(/<vICMSMonoReten>[^<]*</, '<vICMSMonoReten>9.99<') + '</ICMSTot>'), 'vICMSMonoReten');
});

// ---------- Task 9: ST e DIFAL ponta a ponta (NotaPedidoCore.montar -> NfeXmlCore.montar -> XSD) ----------
test('nota com ST (CST 10): passa no XSD e vNF = totais.vNF', async () => {
    const it = base({ icms_cod: '10', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001' });
    Object.assign(it.icms, { mod_bc: '3', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' });
    const g = gerar(empresa('normal', it));
    assert.deepStrictEqual(g.montagem.bloqueios, []);
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.montagem.totais.vST > 0);
    assert.strictEqual(g.r.xml.match(/<vNF>([0-9.]+)<\/vNF>/)[1], (g.montagem.totais.vNF / 100).toFixed(2));
    await noXsd(g.r.xml, g.r.chave);
});

test('nota interestadual a consumidor com DIFAL: passa no XSD e vNF = totais.vNF', async () => {
    const it = base();
    it.icms_uf = { RJ: Object.assign({}, it.icms, { p_icms_uf_dest: '20', p_icms_inter: '12', difal_base: 'unica' }) };
    const g = gerar(empresa('simples', it), { destinatario: Object.assign({}, DEST, { uf: 'RJ', ibge: '3304557' }) });
    assert.deepStrictEqual(g.montagem.bloqueios, []);
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.montagem.totais.vICMSUFDest > 0);
    assert.strictEqual(g.r.xml.match(/<vNF>([0-9.]+)<\/vNF>/)[1], (g.montagem.totais.vNF / 100).toFixed(2));
    assert.ok(g.r.xml.includes('<ICMSUFDest>'));
    await noXsd(g.r.xml, g.r.chave);
});

test('montar sem l.calculo (montagem feita a mao) vira erro, sem recalcular', () => {
    const g = gerar(empresa('simples', base()));
    const m = Object.assign({}, g.montagem, { linhas: g.montagem.linhas.map(l => Object.assign({}, l, { calculo: undefined })) });
    const r = X.montar({ montagem: m, destinatario: DEST, empresa: empresa('simples', base()), numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, pagamento: { tPag: '01' }, versao: '1' });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(e => /sem o cálculo/.test(e)));
});

// ---------- NF-e 3a: operacao da nota (ide, NFref, infIntermed, impostoDevol, CFOP) ----------
const NOP = require('../js/nota-operacao-core.js');
const chv = (mod, nNF, cNF) => X.chave({ cUF: '35', aamm: '2612', cnpj: '11222333000181', mod, serie: 1, nNF: nNF || 123, tpEmis: 1, cNF: cNF || '12345678' });
const CH = chv('55');
const opVenda = extra => Object.assign({ finNFe: '1', tpNF: '1', natOp: 'Venda a consumidor', indFinal: '1', indPres: '1', indIEDest: '9' }, extra);
const opDevol = extra => Object.assign({ finNFe: '4', tpNF: '0', natOp: 'Devolucao de venda', indFinal: '1', indPres: '0', indIEDest: '9', nfref: [{ tipo: 'refNFe', chave: CH }] }, extra);
// montagem de hoje + operacao; aj(linhas) pode trocar CFOP/quantidade/devolucao (o calculo do item e refeito)
function comOp(operacao, aj, extra) {
    const emp = empresa('simples', base());
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST, operacao });
    if (extra && extra.uma) montagem.linhas = montagem.linhas.slice(0, 1);   // so o primeiro item (os valores conferidos a mao)
    if (aj) montagem.linhas = montagem.linhas.map((l, i) => {
        const n = Object.assign({}, l, aj(l, i));
        n.calculo = NCc.calcularItem({ linha: n, produto: n.produto, regime: 'simples', op: montagem.operacao, ufDest: 'SP', aliqIbs: TRIB });
        return n;
    });
    return X.montar(Object.assign({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: operacao && ['3', '4'].includes(operacao.finNFe) ? '90' : '01' }, frete: { modFrete: '9' }, versao: '1.0.0', operacao }, extra && extra.arg));
}
const ideDe = x => x.slice(x.indexOf('<ide>'), x.indexOf('</ide>') + 6);

test('ide: sem operacao sai igual a hoje', async () => {
    const { r } = gerar(empresa('simples', base()));
    const ide = ideDe(r.xml);
    assert.match(ide, /<dhEmi>[^<]+<\/dhEmi><tpNF>1<\/tpNF><idDest>1<\/idDest>/);
    assert.match(ide, /<finNFe>1<\/finNFe><indFinal>1<\/indFinal><indPres>1<\/indPres><procEmi>0<\/procEmi>/);
    assert.ok(!/dhSaiEnt|indIntermed|NFref|infIntermed|impostoDevol/.test(r.xml));
    assert.match(ide, /<natOp>Venda de mercadoria<\/natOp>/);
    assert.match(r.xml, /<vIPIDevol>0\.00<\/vIPIDevol>/);
    await noXsd(r.xml, r.chave);
});

test('ide: operação de venda com natOp e indPres da nota', async () => {
    const r = comOp(opVenda({ indPres: '3', indIntermed: '0' }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.strictEqual(val(r.xml, 'natOp'), 'Venda a consumidor');
    assert.strictEqual(val(r.xml, 'indPres'), '3');
    await noXsd(r.xml, r.chave);
});

test('ide: venda com operação igual à de hoje, byte a byte, quando a nota usa os padrões da empresa', () => {
    const hoje = gerar(empresa('simples', base())).r.xml;
    const nova = comOp(opVenda({ natOp: 'Venda de mercadoria' })).xml;
    assert.strictEqual(nova, hoje);
});

test('ide: dhSaiEnt vem depois do dhEmi e com -03:00', async () => {
    const r = comOp(opVenda({ dhSaiEnt: '2026-12-18T08:30' }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(r.xml, /<dhEmi>2026-12-17T09:58:00-03:00<\/dhEmi><dhSaiEnt>2026-12-18T08:30:00-03:00<\/dhSaiEnt><tpNF>1<\/tpNF>/);
    await noXsd(r.xml, r.chave);
    const antes = comOp(opVenda({ dhSaiEnt: '2026-12-17T08:00' }));
    assert.strictEqual(antes.ok, false);
    assert.ok(antes.erros.includes('Operação: a data/hora de saída não pode ser anterior à emissão.'));
});

test('ide: indIntermed e infIntermed', async () => {
    const r = comOp(opVenda({ indPres: '2', indIntermed: '1', intermed: { cnpj: '11222333000181', id: 'LOJA-01' } }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(r.xml, /<indPres>2<\/indPres><indIntermed>1<\/indIntermed><procEmi>/);
    assert.match(r.xml, /<\/pag><infIntermed><CNPJ>11222333000181<\/CNPJ><idCadIntTran>LOJA-01<\/idCadIntTran><\/infIntermed><infAdic>/);
    await noXsd(r.xml, r.chave);
});

test('ide: indIntermed 0 não gera infIntermed', async () => {
    const r = comOp(opVenda({ indPres: '2', indIntermed: '0' }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(r.xml, /<indPres>2<\/indPres><indIntermed>0<\/indIntermed>/);
    assert.ok(!/infIntermed/.test(r.xml));
    await noXsd(r.xml, r.chave);
});

test('NFref: refNFe depois de verProc e, com contingência, depois de xJust', async () => {
    const r = comOp(opVenda({ nfref: [{ tipo: 'refNFe', chave: CH }] }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<verProc>SCTech 1.0.0</verProc><NFref><refNFe>' + CH + '</refNFe></NFref></ide>'));
    await noXsd(r.xml, r.chave);
    const c = comOp(opVenda({ nfref: [{ tipo: 'refNFe', chave: CH }] }), null, { arg: { contingencia: { tpEmis: 6, dhCont: DH, xJust: 'SEFAZ do estado fora do ar desde as 09h' } } });
    assert.strictEqual(c.ok, true, JSON.stringify(c.erros));
    assert.match(c.xml, /<\/xJust><NFref><refNFe>/);
    await noXsd(c.xml, c.chave);
});

test('NFref: as seis opções numa nota, na ordem, uma NFref por referência', async () => {
    const sig = chv('55', 2, '00000000');
    const cte = chv('57', 9, '87654321');
    const nfref = [
        { tipo: 'refNFe', chave: CH },
        { tipo: 'refNFeSig', chave: sig },
        { tipo: 'refNF', cUF: '35', aamm: '2611', cnpj: '11222333000181', mod: '01', serie: '1', nNF: '55' },
        { tipo: 'refNFP', cUF: '35', aamm: '2611', cpf: '52998224725', ie: 'ISENTO', mod: '04', serie: '0', nNF: '9' },
        { tipo: 'refCTe', chave: cte },
        { tipo: 'refECF', mod: '2D', nECF: '3', nCOO: '1234' }];
    const r = comOp(opVenda({ nfref }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.strictEqual((r.xml.match(/<NFref>/g) || []).length, 6);
    assert.ok(r.xml.includes('<NFref><refNFeSig>' + sig + '</refNFeSig></NFref>'));
    assert.strictEqual(sig.slice(35, 43), '00000000');
    assert.ok(r.xml.includes('<NFref><refNF><cUF>35</cUF><AAMM>2611</AAMM><CNPJ>11222333000181</CNPJ><mod>01</mod><serie>1</serie><nNF>55</nNF></refNF></NFref>'));
    assert.ok(r.xml.includes('<NFref><refNFP><cUF>35</cUF><AAMM>2611</AAMM><CPF>52998224725</CPF><IE>ISENTO</IE><mod>04</mod><serie>0</serie><nNF>9</nNF></refNFP></NFref>'));
    assert.ok(r.xml.includes('<NFref><refECF><mod>2D</mod><nECF>3</nECF><nCOO>1234</nCOO></refECF></NFref></ide>'));
    const ordem = ['refNFe', 'refNFeSig', 'refNF', 'refNFP', 'refCTe', 'refECF'].map(k => r.xml.indexOf('<' + k + '>'));
    assert.deepStrictEqual(ordem, ordem.slice().sort((a, b) => a - b));
    await noXsd(r.xml, r.chave);
});

test('devolução: finNFe 4, tpNF 0, CFOP 1202 interno, impostoDevol e total', async () => {
    const r = comOp(opDevol(), (l) => ({ cfop: '1202', quantidade: 4, valor: 20000, desconto: 0, devolucao: { pDevol: '40.00', vIPIDevol: 1000 } }), { uma: true });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.strictEqual(val(r.xml, 'finNFe'), '4');
    assert.strictEqual(val(r.xml, 'tpNF'), '0');
    assert.strictEqual(val(r.xml, 'natOp'), 'Devolucao de venda');
    assert.strictEqual(todos(r.xml, 'CFOP')[0], '1202');
    assert.ok(r.xml.includes('<NFref><refNFe>' + CH + '</refNFe></NFref>'));
    assert.ok(r.xml.includes('</imposto><impostoDevol><pDevol>40.00</pDevol><IPI><vIPIDevol>10.00</vIPIDevol></IPI></impostoDevol></det>'));
    const tot = r.xml.slice(r.xml.indexOf('<ICMSTot>'), r.xml.indexOf('</ICMSTot>'));
    assert.strictEqual(val(tot, 'vProd'), '200.00');
    assert.strictEqual(val(tot, 'vIPIDevol'), '10.00');
    assert.strictEqual(val(tot, 'vNF'), '210.00');
    assert.strictEqual(val(r.xml.slice(r.xml.indexOf('<pag>')), 'vPag'), '0.00');   // devolucao: forma 90 (rejeicao 871)
    assert.ok(!/<ICMSUFDest>/.test(r.xml));
    await noXsd(r.xml, r.chave);
});

test('devolução sem IPI devolvido não gera impostoDevol', async () => {
    const r = comOp(opDevol(), () => ({ cfop: '1202', quantidade: 4, valor: 20000, desconto: 0 }), { uma: true });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(!/impostoDevol/.test(r.xml));
    assert.strictEqual(val(r.xml.slice(r.xml.indexOf('<ICMSTot>')), 'vIPIDevol'), '0.00');
    await noXsd(r.xml, r.chave);
});

test('impostoDevol em venda dá erro', () => {
    const r = comOp(opVenda(), () => ({ devolucao: { pDevol: '40.00', vIPIDevol: 1000 } }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Item 1: o IPI devolvido só vale em nota de devolução.'), JSON.stringify(r.erros));
});

test('impostoDevol: percentual fora de 0,01 a 100 vira erro', () => {
    const r = comOp(opDevol(), () => ({ cfop: '1202', devolucao: { pDevol: '100.01', vIPIDevol: 0 } }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Item 1: o percentual devolvido deve ficar entre 0,01 e 100.'), JSON.stringify(r.erros));
    const ok = comOp(opDevol(), () => ({ cfop: '1202', devolucao: { pDevol: '100.00', vIPIDevol: 0 } }));
    assert.strictEqual(ok.ok, true, JSON.stringify(ok.erros));
    assert.ok(ok.xml.includes('<pDevol>100.00</pDevol><IPI><vIPIDevol>0.00</vIPIDevol></IPI>'));
});

test('CFOP 1xxx/2xxx passam e 7xxx dá a mensagem do núcleo', async () => {
    const entrada = comOp(opDevol(), () => ({ cfop: '1202' }));
    assert.strictEqual(entrada.ok, true, JSON.stringify(entrada.erros));
    const inter = comOp(opDevol(), () => ({ cfop: '2202' }));
    assert.strictEqual(inter.ok, false);
    assert.ok(inter.erros.some(m => /operação dentro do estado pede CFOP interno/.test(m)), JSON.stringify(inter.erros));
    const exterior = comOp(opDevol(), () => ({ cfop: '7102' }));
    assert.strictEqual(exterior.ok, false);
    assert.ok(exterior.erros.includes('Item 1: o CFOP 7102 é de operação com o exterior, mas o destinatário está no Brasil.'), JSON.stringify(exterior.erros));
    const venda = comOp(opVenda(), () => ({ cfop: '1202' }));
    assert.strictEqual(venda.ok, false);
    assert.ok(venda.erros.some(m => /nota de saída pede CFOP começando com 5 ou 6/.test(m)));
});

const M321 = 'Devolução (finalidade 4): informe a NF-e referenciada; sem ela só são aceitos os CFOP 1.201, 1.202, 1.410, 1.411, 5.921 e 6.921 (rejeição 321).';
const M254 = 'Nota complementar (finalidade 2): informe a NF-e referenciada (rejeição 254).';
const M255 = 'Nota complementar (finalidade 2): informe exatamente uma NF-e referenciada (rejeição 255).';
const M864 = 'Presencial fora do estabelecimento (indicador de presença 5): informe a NF-e ou a NF referenciada (rejeição 864).';
const M794 = 'Nota modelo 55 não aceita o indicador de presença 4 (NFC-e com entrega em domicílio) (rejeição 794).';
const M316 = 'Documento referenciado: a chave informada é a chave desta própria nota (rejeição 316).';
test('operação inválida devolve os erros do núcleo', () => {
    const r = comOp(opDevol({ nfref: [] }), () => ({ cfop: '1102' }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes(M321), JSON.stringify(r.erros));
    const r2 = comOp(opVenda({ natOp: '', nfref: [{ tipo: 'refNFe', chave: '123' }] }));
    assert.ok(r2.erros.includes('Operação: informe a natureza da operação.'));
    assert.ok(r2.erros.includes('Nota referenciada 1: a chave de acesso deve ter 44 caracteres.'), JSON.stringify(r2.erros));
});

test('devolução interestadual a consumidor final bloqueia: DIFAL da devolução não é gerado', () => {
    const sc = Object.assign({}, DEST, { uf: 'SC', ibge: '4205407', cep: '88010-000', cidade: 'Florianopolis' });
    const emp = empresa('simples', base());
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: sc, operacao: opDevol() });
    const r = X.montar({ montagem, destinatario: sc, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, pagamento: { tPag: '01' }, operacao: opDevol() });
    assert.ok(r.erros.includes('Devolução interestadual a consumidor final: o DIFAL da devolução ainda não é gerado pelo sistema; fale com o contador.'), JSON.stringify(r.erros));
});

// ---------- uma fonte so para o DIFAL (NotaPedidoCore.montar e NfeXmlCore.montar usam NotaOperacaoCore.paraCalculo) ----------
const SC = Object.assign({}, DEST, { uf: 'SC', ibge: '4205407', cep: '88010-000', cidade: 'Florianopolis' });
const empDifal = () => { const i = base(); Object.assign(i.icms, { p_icms_uf_dest: '17', p_icms_inter: '12', difal_base: 'unica' }); return empresa('simples', i); };
const argXml = (emp, montagem, dest, operacao) => ({ montagem, destinatario: dest, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
    pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0', operacao });

test('interestadual com indFinal 0 pelo NotaPedidoCore.montar real: sem ICMSUFDest, ide indFinal 0, passa no XSD', async () => {
    const emp = empDifal();
    // indFinal 0 com indIEDest 9 e barrado pelo nucleo; aqui o destinatario e contribuinte isento (2)
    const op2 = opVenda({ indFinal: '0', indIEDest: '2' });
    const dest = Object.assign({}, SC, { ie: 'ISENTO' });
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: dest, operacao: op2 });
    assert.deepStrictEqual(montagem.bloqueios, []);
    assert.strictEqual(montagem.operacao.indFinal, '0');
    assert.ok(montagem.linhas.every(l => !l.calculo.ufdest));
    const r = X.montar(argXml(emp, montagem, dest, op2));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(!/ICMSUFDest/.test(r.xml));
    assert.strictEqual(val(r.xml, 'indFinal'), '0');
    assert.strictEqual(val(r.xml, 'idDest'), '2');
    await noXsd(r.xml, r.chave);
});

test('interestadual consumidor final (indFinal 1) pelo NotaPedidoCore.montar real: ICMSUFDest sai e passa no XSD', async () => {
    const emp = empDifal();
    const op = opVenda();
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: SC, operacao: op });
    const r = X.montar(argXml(emp, montagem, SC, op));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(r.xml, /<ICMSUFDest>/);
    await noXsd(r.xml, r.chave);
});

test('guarda: item calculado com outra operacao que a da nota (DIFAL) vira erro', () => {
    const emp = empDifal();
    // itens calculados como consumidor final (com DIFAL), mas a nota diz indFinal 0 / destinatario com IE
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: SC, operacao: opVenda() });
    const msg = 'Item 1: o cálculo do item não confere com a operação da nota (DIFAL). Monte a nota de novo.';
    const dest = Object.assign({}, SC, { ie: 'ISENTO' });
    const r = X.montar(argXml(emp, montagem, dest, opVenda({ indFinal: '0', indIEDest: '2' })));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes(msg), JSON.stringify(r.erros));
    // so o item: calculo com DIFAL numa montagem cuja operacao nao exige DIFAL
    const m2 = Object.assign({}, montagem, { operacao: Object.assign({}, montagem.operacao, { indFinal: '0' }) });
    const r2 = X.montar(argXml(emp, m2, SC, opVenda({ indFinal: '0' })));
    assert.strictEqual(r2.ok, false);
    assert.ok(r2.erros.includes(msg), JSON.stringify(r2.erros));
    // o inverso: montagem calculada sem DIFAL (indFinal 0) e nota que o exige
    const m3 = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: Object.assign({}, SC, { ie: 'ISENTO' }), operacao: opVenda({ indFinal: '0', indIEDest: '2' }) });
    const r3 = X.montar(argXml(emp, m3, SC, opVenda()));
    assert.strictEqual(r3.ok, false);
    assert.ok(r3.erros.includes(msg), JSON.stringify(r3.erros));
});

test('guarda: erro real de DIFAL aparece sozinho, sem a mensagem de "não confere"', () => {
    const emp = empresa('simples', base());   // sem DIFAL configurado
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: SC, operacao: opVenda() });
    const r = X.montar(argXml(emp, montagem, SC, opVenda()));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(m => /informe o DIFAL para a UF de destino SC/.test(m)), JSON.stringify(r.erros));
    assert.ok(!r.erros.some(m => /não confere com a operação/.test(m)), JSON.stringify(r.erros));
});

test('guarda: UF do destinatario ausente mostra so a mensagem da UF', () => {
    const emp = empresa('simples', base());
    const semUf = Object.assign({}, DEST, { uf: '' });
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: semUf, operacao: opVenda() });
    const r = X.montar(argXml(emp, montagem, semUf, opVenda()));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Destinatário: informe a UF.'), JSON.stringify(r.erros));
    assert.ok(!r.erros.some(m => /não confere com a operação|DIFAL/.test(m)), JSON.stringify(r.erros));
});

test('devolução parcial: todos os erros dizem o numero do item da ORIGINAL (Item 2), nao a posicao na selecao', () => {
    const itemDois = (devolucao, cfop) => comOp(opDevol(), () => ({ nItem: 2, cfop: cfop || '1202', devolucao }), { uma: true });
    assert.ok(itemDois({ pDevol: '100.01', vIPIDevol: 0 }).erros.includes('Item 2: o percentual devolvido deve ficar entre 0,01 e 100.'));
    assert.ok(comOp(opVenda(), () => ({ nItem: 2, devolucao: { pDevol: '40.00', vIPIDevol: 1000 } }), { uma: true }).erros.includes('Item 2: o IPI devolvido só vale em nota de devolução.'));
    assert.ok(comOp(opDevol(), () => ({ nItem: 2, cfop: '1202', quantidade: 0 }), { uma: true }).erros.includes('Item 2: quantidade e valor devem ser maiores que zero.'));
    assert.ok(comOp(opDevol(), () => ({ nItem: 2, cfop: '5202' }), { uma: true }).erros.some(e => /^Item 2: /.test(e)));
    assert.ok(!comOp(opDevol(), () => ({ nItem: 2, cfop: '5202', devolucao: { pDevol: '100.01', vIPIDevol: 0 } }), { uma: true }).erros.some(e => /^Item 1/.test(e)));
    // calculo ausente
    const emp = empresa('simples', base());
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST, operacao: opDevol() });
    montagem.linhas = montagem.linhas.slice(0, 1).map(l => Object.assign({}, l, { nItem: 2, cfop: '1202', calculo: null }));
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao', pagamento: { tPag: '90' }, frete: { modFrete: '9' }, versao: '1.0.0', operacao: opDevol() });
    assert.ok(r.erros.includes('Item 2: a nota do pedido veio sem o cálculo dos impostos.'), JSON.stringify(r.erros));
});

test('UF do emitente vazia: o XML nao manda trocar o CFOP por causa de idDest forcado', () => {
    const emp = empresa('simples', base()); emp.uf = '';
    const operacao = opVenda();
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: Object.assign({}, DEST, { uf: 'SC' }), operacao });
    montagem.linhas = montagem.linhas.map(l => Object.assign({}, l, { cfop: '6102' }));
    const r = X.montar({ montagem, destinatario: Object.assign({}, DEST, { uf: 'SC' }), pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0', operacao });
    assert.ok(!r.erros.some(e => /interestadual|dentro do estado/.test(e)), JSON.stringify(r.erros));
});

// ---------- NF-e 3b, Task 4: exterior (idEstrangeiro, cPais, exporta, detExport) ----------
// XML de hoje (HEAD antes da Task 4), parametros fixos: numero 12, serie 1, cnf 40123456, dhEmi 2026-12-17T13:00Z, homologacao, versao 1.0.0
const XML_ANTES = {
    interna: "<NFe xmlns=\"http://www.portalfiscal.inf.br/nfe\"><infNFe Id=\"NFe35261211222333000181550010000000121401234560\" versao=\"4.00\"><ide><cUF>35</cUF><cNF>40123456</cNF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>12</nNF><dhEmi>2026-12-17T09:58:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis><cDV>0</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres><procEmi>0</procEmi><verProc>SCTech 1.0.0</verProc></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Cortinas LTDA</xNome><xFant>Cortinas</xFant><enderEmit><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderEmit><IE>123456789012</IE><CRT>1</CRT></emit><dest><CPF>52998224725</CPF><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome><enderDest><xLgr>Rua B</xLgr><nro>5</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderDest><indIEDest>9</indIEDest></dest><det nItem=\"1\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Sala - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>1100.0000000000</vUnCom><vProd>1100.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>1100.0000000000</vUnTrib><vDesc>110.00</vDesc><indTot>1</indTot><cAtivSN>01</cAtivSN></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>49</CST><vBC>990.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>990.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS></imposto></det><det nItem=\"2\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Quarto - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>3300.0000000000</vUnCom><vProd>3300.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>3300.0000000000</vUnTrib><vDesc>330.00</vDesc><indTot>1</indTot><cAtivSN>01</cAtivSN></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>49</CST><vBC>2970.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>2970.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS></imposto></det><total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>4400.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>440.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>3960.00</vNF></ICMSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>3960.00</vPag></detPag></pag><infAdic><infCpl>Pedido #7</infCpl></infAdic></infNFe></NFe>",
    difal: "<NFe xmlns=\"http://www.portalfiscal.inf.br/nfe\"><infNFe Id=\"NFe35261211222333000181550010000000121401234560\" versao=\"4.00\"><ide><cUF>35</cUF><cNF>40123456</cNF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>12</nNF><dhEmi>2026-12-17T09:58:00-03:00</dhEmi><tpNF>1</tpNF><idDest>2</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis><cDV>0</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres><procEmi>0</procEmi><verProc>SCTech 1.0.0</verProc></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Cortinas LTDA</xNome><xFant>Cortinas</xFant><enderEmit><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderEmit><IE>123456789012</IE><CRT>1</CRT></emit><dest><CPF>52998224725</CPF><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome><enderDest><xLgr>Rua B</xLgr><nro>5</nro><xBairro>Centro</xBairro><cMun>3304557</cMun><xMun>Sao Paulo</xMun><UF>RJ</UF><CEP>01001000</CEP></enderDest><indIEDest>9</indIEDest></dest><det nItem=\"1\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Sala - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>6102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>1100.0000000000</vUnCom><vProd>1100.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>1100.0000000000</vUnTrib><vDesc>110.00</vDesc><indTot>1</indTot><cAtivSN>01</cAtivSN></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>49</CST><vBC>990.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>990.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><ICMSUFDest><vBCUFDest>990.00</vBCUFDest><pICMSUFDest>20.0000</pICMSUFDest><pICMSInter>12.00</pICMSInter><pICMSInterPart>100.0000</pICMSInterPart><vICMSUFDest>79.20</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet></ICMSUFDest></imposto></det><det nItem=\"2\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Quarto - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>6102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>3300.0000000000</vUnCom><vProd>3300.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>3300.0000000000</vUnTrib><vDesc>330.00</vDesc><indTot>1</indTot><cAtivSN>01</cAtivSN></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>49</CST><vBC>2970.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>2970.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><ICMSUFDest><vBCUFDest>2970.00</vBCUFDest><pICMSUFDest>20.0000</pICMSUFDest><pICMSInter>12.00</pICMSInter><pICMSInterPart>100.0000</pICMSInterPart><vICMSUFDest>237.60</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet></ICMSUFDest></imposto></det><total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCPUFDest>0.00</vFCPUFDest><vICMSUFDest>316.80</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>4400.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>440.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>3960.00</vNF></ICMSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>3960.00</vPag></detPag></pag><infAdic><infCpl>Pedido #7</infCpl></infAdic></infNFe></NFe>",
    conting: "<NFe xmlns=\"http://www.portalfiscal.inf.br/nfe\"><infNFe Id=\"NFe35261211222333000181550010000000126401234561\" versao=\"4.00\"><ide><cUF>35</cUF><cNF>40123456</cNF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>12</nNF><dhEmi>2026-12-17T09:58:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>6</tpEmis><cDV>1</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres><procEmi>0</procEmi><verProc>SCTech 1.0.0</verProc><dhCont>2026-12-17T09:58:00-03:00</dhCont><xJust>SEFAZ do estado fora do ar desde as 09h</xJust></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Cortinas LTDA</xNome><xFant>Cortinas</xFant><enderEmit><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderEmit><IE>123456789012</IE><CRT>1</CRT></emit><dest><CPF>52998224725</CPF><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome><enderDest><xLgr>Rua B</xLgr><nro>5</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderDest><indIEDest>9</indIEDest></dest><det nItem=\"1\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Sala - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>1100.0000000000</vUnCom><vProd>1100.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>1100.0000000000</vUnTrib><vDesc>110.00</vDesc><indTot>1</indTot><cAtivSN>01</cAtivSN></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>49</CST><vBC>990.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>990.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS></imposto></det><det nItem=\"2\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Quarto - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>3300.0000000000</vUnCom><vProd>3300.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>3300.0000000000</vUnTrib><vDesc>330.00</vDesc><indTot>1</indTot><cAtivSN>01</cAtivSN></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>49</CST><vBC>2970.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>2970.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS></imposto></det><total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>4400.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>440.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>3960.00</vNF></ICMSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>3960.00</vPag></detPag></pag><infAdic><infCpl>Pedido #7</infCpl></infAdic></infNFe></NFe>",
};

// ---- exterior: fixtures (pais e CFOP da tabela real; nenhum codigo escrito a mao alem do 1058 do Brasil) ----
const PAISES_X = require('../js/tabelas-fiscais/paises.js');
const CFOP_X = require('../js/tabelas-fiscais/cfop.js');
const paisX = PAISES_X.itens.find(i => !i.fim && i.codigo !== '1058');
const cfopX = d => CFOP_X.itens.find(i => !i.fim && String(i.codigo)[0] === d).codigo;
const PED_X = { id: 7, valor: 1000, maoObra: 0, desconto_valor: 0, ambientes: [amb('Sala', 1000)] };
const CHAVE_X = '0:cortina';
const DEST_X = { nome: 'Foreign Buyer Ltd', doc: '', ie: '', cep: '', rua: 'Main St', numero: '5', complemento: '', bairro: 'Downtown', cidade: 'Lisboa', uf: 'EX', ibge: '' };
const EXPORTA_X = { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: 'Porto de Santos' };
const empX = () => empresa('simples', base({ icms_exterior: { cod: '102' } }));
const opX = extra => opVenda(Object.assign({ exterior: { cPais: paisX.codigo, idEstrangeiro: 'AB12345' } }, extra));
function gerarX(extra) {
    const e = Object.assign({ pedido: PED_X, destinatario: DEST_X, operacao: opX(), cfops: { [CHAVE_X]: cfopX('7') } }, extra);
    const g = gerar(empX(), e);
    if (!g.r.ok && !(extra && extra.esperaErro)) throw new Error('nota de exportacao invalida: ' + JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    return g;
}
const REG = (n, extra) => Object.assign({ nDraw: '', nRE: '', chNFe: '', qExport: '' }, extra, { nDraw: 'D' + n });

test('exterior: dest de estrangeiro com idEstrangeiro', async () => {
    const { r } = gerarX();
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    const d = r.xml.slice(r.xml.indexOf('<dest>'), r.xml.indexOf('</dest>') + 7);
    const desc = paisX.descricao.replace(/&/g, '&amp;');
    assert.strictEqual(d, '<dest><idEstrangeiro>AB12345</idEstrangeiro><xNome>' + X.HOMOLOG_XNOME + '</xNome><enderDest><xLgr>Main St</xLgr><nro>5</nro><xBairro>Downtown</xBairro><cMun>9999999</cMun><xMun>Lisboa</xMun><UF>EX</UF><cPais>'
        + paisX.codigo + '</cPais><xPais>' + desc + '</xPais></enderDest><indIEDest>9</indIEDest></dest>');
    assert.ok(!d.includes('<CEP>') && !d.includes('<IE>') && !d.includes('<CNPJ>') && !d.includes('<CPF>'));
    assert.ok(d.indexOf('<idEstrangeiro>') < d.indexOf('<xNome>') && d.indexOf('<UF>') < d.indexOf('<cPais>') && d.indexOf('<cPais>') < d.indexOf('<xPais>'));
    assert.match(ideDe(r.xml), /<idDest>3<\/idDest><cMunFG>3550308<\/cMunFG>/);
    await noXsd(r.xml, r.chave);
});

test('exterior: idEstrangeiro vazio sai como elemento vazio e passa no XSD', async () => {
    const { r } = gerarX({ operacao: opX({ exterior: { cPais: paisX.codigo, idEstrangeiro: '' } }) });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<dest><idEstrangeiro></idEstrangeiro><xNome>'));
    await noXsd(r.xml, r.chave);
});

test('exterior: sem exporta não gera o grupo', async () => {
    const { r } = gerarX();
    assert.ok(!r.xml.includes('<exporta>'));
    await noXsd(r.xml, r.chave);
});

test('exterior: exporta só com os obrigatórios (sem xLocDespacho)', async () => {
    const { r } = gerarX({ operacao: opX({ exporta: { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: '' } }) });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.endsWith('</infAdic><exporta><UFSaidaPais>SP</UFSaidaPais><xLocExporta>Santos</xLocExporta></exporta></infNFe></NFe>'));
    assert.ok(!r.xml.includes('xLocDespacho'));
    await noXsd(r.xml, r.chave);
});

test('exterior: exporta depois de infAdic e antes de </infNFe>', async () => {
    const { r } = gerarX({ operacao: opX({ exporta: EXPORTA_X }) });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.endsWith('</infAdic><exporta><UFSaidaPais>SP</UFSaidaPais><xLocExporta>Santos</xLocExporta><xLocDespacho>Porto de Santos</xLocDespacho></exporta></infNFe></NFe>'), r.xml.slice(-300));
    await noXsd(r.xml, r.chave);
});

test('exterior: idDest 3 sem DIFAL e vNF = vProd', async () => {
    const { r, montagem } = gerarX();
    assert.ok(!r.xml.includes('<ICMSUFDest>'));
    assert.strictEqual(montagem.operacao.idDest, '3');
    assert.strictEqual(val(r.xml, 'vNF'), val(r.xml, 'vProd'));
    await noXsd(r.xml, r.chave);
});

test('exterior: ICMS vem do bloco do exterior', async () => {
    const it = base({ icms_cod: '102', icms_exterior: { cod: '400' } });
    const g = gerar(empresa('simples', it), { pedido: PED_X, destinatario: DEST_X, operacao: opX(), cfops: { [CHAVE_X]: cfopX('7') } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    const icms = /<ICMS>.*?<\/ICMS>/.exec(g.r.xml)[0];
    assert.ok(icms.includes('<CSOSN>400</CSOSN>') && !icms.includes('<CSOSN>102</CSOSN>'), icms);
    await noXsd(g.r.xml, g.r.chave);
});

test('detExport: só nDraw', async () => {
    const { r } = gerarX({ detExport: { [CHAVE_X]: [{ nDraw: '2020001', nRE: '', chNFe: '', qExport: '' }] } });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<indTot>1</indTot><cAtivSN>01</cAtivSN><detExport><nDraw>2020001</nDraw></detExport></prod>'), r.xml.slice(r.xml.indexOf('<indTot>'), r.xml.indexOf('<indTot>') + 200));
    await noXsd(r.xml, r.chave);
});

test('detExport: só exportInd (qExport 1.5000)', async () => {
    const { r } = gerarX({ detExport: { [CHAVE_X]: [{ nDraw: '', nRE: '123456789012', chNFe: CH, qExport: '1,5' }] } });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<detExport><exportInd><nRE>123456789012</nRE><chNFe>' + CH + '</chNFe><qExport>1.5000</qExport></exportInd></detExport></prod>'));
    await noXsd(r.xml, r.chave);
});

test('detExport: nDraw e exportInd', async () => {
    const { r } = gerarX({ detExport: { [CHAVE_X]: [{ nDraw: '2020001', nRE: '12', chNFe: CH, qExport: '2' }] } });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<detExport><nDraw>2020001</nDraw><exportInd><nRE>12</nRE><chNFe>' + CH + '</chNFe><qExport>2.0000</qExport></exportInd></detExport></prod>'));
    await noXsd(r.xml, r.chave);
});

test('detExport: 500 registros valida no XSD (depois de cAtivSN, antes de </prod>)', async () => {
    const lista = Array.from({ length: 500 }, (_, i) => REG(i + 1));
    const { r } = gerarX({ detExport: { [CHAVE_X]: lista } });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.strictEqual((r.xml.match(/<detExport>/g) || []).length, 500);
    assert.ok(r.xml.indexOf('<cAtivSN>') < r.xml.indexOf('<detExport>'));
    assert.ok(r.xml.indexOf('</detExport></prod>') > 0);
    await noXsd(r.xml, r.chave);
});

test('detExport: 501 dá o erro do núcleo', () => {
    const lista = Array.from({ length: 501 }, (_, i) => REG(i + 1));
    const g = gerarX({ esperaErro: true, detExport: { [CHAVE_X]: lista } });
    assert.strictEqual(g.r.ok, false);
    assert.ok(g.r.erros.includes('Item 1: no máximo 500 registros de exportação.'), JSON.stringify(g.r.erros));
});

test('exterior: UF EX sem país devolve o erro e não gera XML', () => {
    const g = gerarX({ esperaErro: true, operacao: opX({ exterior: { cPais: '', idEstrangeiro: '' } }) });
    assert.strictEqual(g.r.ok, false);
    assert.ok(g.r.erros.includes('Destinatário no exterior: escolha o país.'), JSON.stringify(g.r.erros));
    assert.ok(!('xml' in g.r));
});

test('exterior: UF EX sem operação valida o exterior como operação vazia', () => {
    const emp = empX();
    const montagem = N.montar({ pedido: PED_X, empresa: emp, destinatario: DEST_X, cfops: { [CHAVE_X]: cfopX('7') } });
    assert.ok(montagem.erros.includes('Destinatário no exterior: escolha o país.'), JSON.stringify(montagem.erros));
    const r = X.montar({ montagem, destinatario: DEST_X, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, pagamento: { tPag: '01' }, versao: '1.0.0' });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Destinatário no exterior: escolha o país.'), JSON.stringify(r.erros));
    assert.ok(!('xml' in r));
});

test('exterior: exporta com destinatário no Brasil devolve o erro', () => {
    const r = comOp(opVenda({ exporta: EXPORTA_X }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Exportação: o local de exportação só se informa em nota de saída para o exterior.'), JSON.stringify(r.erros));
});

test('devolução de exportação: tpNF 0, finNFe 4, CFOP 3xxx, dest do exterior, NFref', async () => {
    const g = gerarX({ operacao: opDevol({ exterior: { cPais: paisX.codigo, idEstrangeiro: 'AB12345' } }), cfops: { [CHAVE_X]: cfopX('3') } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.match(ideDe(g.r.xml), /<tpNF>0<\/tpNF><idDest>3<\/idDest>/);
    assert.match(ideDe(g.r.xml), /<finNFe>4<\/finNFe>/);
    assert.ok(g.r.xml.includes('<CFOP>' + cfopX('3') + '</CFOP>'));
    assert.ok(g.r.xml.includes('<dest><idEstrangeiro>AB12345</idEstrangeiro>'));
    assert.ok(g.r.xml.includes('<NFref><refNFe>' + CH + '</refNFe></NFref>'));
    assert.ok(!g.r.xml.includes('<exporta>'));
    await noXsd(g.r.xml, g.r.chave);
});

test('regressão: sem exterior o XML é igual ao de antes (venda interna)', () => {
    assert.strictEqual(gerar(empresa('simples', base())).r.xml, XML_ANTES.interna);
});

test('regressão: sem exterior o XML é igual ao de antes (interestadual SP→RJ com DIFAL)', () => {
    const it = base();
    it.icms_uf = { RJ: Object.assign({}, it.icms, { p_icms_uf_dest: '20', p_icms_inter: '12', difal_base: 'unica' }) };
    assert.strictEqual(gerar(empresa('simples', it), { destinatario: Object.assign({}, DEST, { uf: 'RJ', ibge: '3304557' }) }).r.xml, XML_ANTES.difal);
});

test('regressão: sem exterior o XML é igual ao de antes (contingência tpEmis 6)', () => {
    const { r } = gerar(empresa('simples', base()), { contingencia: { tpEmis: 6, dhCont: DH, xJust: 'SEFAZ do estado fora do ar desde as 09h' } });
    assert.strictEqual(r.xml, XML_ANTES.conting);
});

test('exterior: UF diferente de EX com pais e idEstrangeiro devolve o erro e nao gera XML', () => {
    const r = comOp(opVenda({ exterior: { cPais: paisX.codigo, idEstrangeiro: 'AB12345' } }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Destinatário: país e documento no exterior só valem com o destinatário no exterior.'), JSON.stringify(r.erros));
    assert.ok(!('xml' in r));
});

// ---------- regressao 3c1: sem os grupos novos o XML e o mesmo byte a byte (gerado com o codigo de ANTES da 3c1, parametros fixos) ----------
const XML_ANTES_3C1 = {
    normalInterna: "<NFe xmlns=\"http://www.portalfiscal.inf.br/nfe\"><infNFe Id=\"NFe35261211222333000181550010000000121401234560\" versao=\"4.00\"><ide><cUF>35</cUF><cNF>40123456</cNF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>12</nNF><dhEmi>2026-12-17T09:58:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis><cDV>0</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres><procEmi>0</procEmi><verProc>SCTech 1.0.0</verProc></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Cortinas LTDA</xNome><xFant>Cortinas</xFant><enderEmit><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderEmit><IE>123456789012</IE><CRT>3</CRT></emit><dest><CPF>52998224725</CPF><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome><enderDest><xLgr>Rua B</xLgr><nro>5</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderDest><indIEDest>9</indIEDest></dest><det nItem=\"1\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Sala - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>1100.0000000000</vUnCom><vProd>1100.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>1100.0000000000</vUnTrib><vDesc>110.00</vDesc><indTot>1</indTot></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>990.00</vBC><pICMS>18.0000</pICMS><vICMS>178.20</vICMS></ICMS00></ICMS><PIS><PISOutr><CST>49</CST><vBC>990.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>990.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>990.00</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>0.99</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.99</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>8.91</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det><det nItem=\"2\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Quarto - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>3300.0000000000</vUnCom><vProd>3300.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>3300.0000000000</vUnTrib><vDesc>330.00</vDesc><indTot>1</indTot></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>2970.00</vBC><pICMS>18.0000</pICMS><vICMS>534.60</vICMS></ICMS00></ICMS><PIS><PISOutr><CST>49</CST><vBC>2970.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>2970.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>2970.00</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>2.97</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>2.97</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>26.73</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det><total><ICMSTot><vBC>3960.00</vBC><vICMS>712.80</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>4400.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>440.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>3960.00</vNF></ICMSTot><IBSCBSTot><vBCIBSCBS>3960.00</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>3.96</vIBSUF></gIBSUF><gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>3.96</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS><gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>35.64</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>3960.00</vPag></detPag></pag><infAdic><infCpl>Pedido #7</infCpl></infAdic></infNFe></NFe>",
    normalInterestadual: "<NFe xmlns=\"http://www.portalfiscal.inf.br/nfe\"><infNFe Id=\"NFe35261211222333000181550010000000121401234560\" versao=\"4.00\"><ide><cUF>35</cUF><cNF>40123456</cNF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>12</nNF><dhEmi>2026-12-17T09:58:00-03:00</dhEmi><tpNF>1</tpNF><idDest>2</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis><cDV>0</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres><procEmi>0</procEmi><verProc>SCTech 1.0.0</verProc></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Cortinas LTDA</xNome><xFant>Cortinas</xFant><enderEmit><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderEmit><IE>123456789012</IE><CRT>3</CRT></emit><dest><CPF>52998224725</CPF><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome><enderDest><xLgr>Rua B</xLgr><nro>5</nro><xBairro>Centro</xBairro><cMun>3304557</cMun><xMun>Sao Paulo</xMun><UF>RJ</UF><CEP>01001000</CEP></enderDest><indIEDest>9</indIEDest></dest><det nItem=\"1\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Sala - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>6102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>1100.0000000000</vUnCom><vProd>1100.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>1100.0000000000</vUnTrib><vDesc>110.00</vDesc><indTot>1</indTot></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>990.00</vBC><pICMS>18.0000</pICMS><vICMS>178.20</vICMS></ICMS00></ICMS><PIS><PISOutr><CST>49</CST><vBC>990.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>990.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><ICMSUFDest><vBCUFDest>990.00</vBCUFDest><pICMSUFDest>20.0000</pICMSUFDest><pICMSInter>12.00</pICMSInter><pICMSInterPart>100.0000</pICMSInterPart><vICMSUFDest>79.20</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet></ICMSUFDest><IBSCBS><CST>410</CST><cClassTrib>410003</cClassTrib><indDoacao>1</indDoacao></IBSCBS></imposto></det><det nItem=\"2\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Quarto - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>6102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>3300.0000000000</vUnCom><vProd>3300.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>3300.0000000000</vUnTrib><vDesc>330.00</vDesc><indTot>1</indTot></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>2970.00</vBC><pICMS>18.0000</pICMS><vICMS>534.60</vICMS></ICMS00></ICMS><PIS><PISOutr><CST>49</CST><vBC>2970.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>2970.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><ICMSUFDest><vBCUFDest>2970.00</vBCUFDest><pICMSUFDest>20.0000</pICMSUFDest><pICMSInter>12.00</pICMSInter><pICMSInterPart>100.0000</pICMSInterPart><vICMSUFDest>237.60</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet></ICMSUFDest><IBSCBS><CST>410</CST><cClassTrib>410003</cClassTrib><indDoacao>1</indDoacao></IBSCBS></imposto></det><total><ICMSTot><vBC>3960.00</vBC><vICMS>712.80</vICMS><vICMSDeson>0.00</vICMSDeson><vFCPUFDest>0.00</vFCPUFDest><vICMSUFDest>316.80</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>4400.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>440.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>3960.00</vNF></ICMSTot><IBSCBSTot><vBCIBSCBS>0.00</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>0.00</vIBSUF></gIBSUF><gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.00</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS><gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>0.00</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>3960.00</vPag></detPag></pag><infAdic><infCpl>Pedido #7</infCpl></infAdic></infNFe></NFe>",
    normalConting: "<NFe xmlns=\"http://www.portalfiscal.inf.br/nfe\"><infNFe Id=\"NFe35261211222333000181550010000000126401234561\" versao=\"4.00\"><ide><cUF>35</cUF><cNF>40123456</cNF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>12</nNF><dhEmi>2026-12-17T09:58:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>6</tpEmis><cDV>1</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres><procEmi>0</procEmi><verProc>SCTech 1.0.0</verProc><dhCont>2026-12-17T09:58:00-03:00</dhCont><xJust>SEFAZ do estado fora do ar desde as 09h</xJust></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Cortinas LTDA</xNome><xFant>Cortinas</xFant><enderEmit><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderEmit><IE>123456789012</IE><CRT>3</CRT></emit><dest><CPF>52998224725</CPF><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome><enderDest><xLgr>Rua B</xLgr><nro>5</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderDest><indIEDest>9</indIEDest></dest><det nItem=\"1\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Sala - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>1100.0000000000</vUnCom><vProd>1100.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>1100.0000000000</vUnTrib><vDesc>110.00</vDesc><indTot>1</indTot></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>990.00</vBC><pICMS>18.0000</pICMS><vICMS>178.20</vICMS></ICMS00></ICMS><PIS><PISOutr><CST>49</CST><vBC>990.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>990.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>990.00</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>0.99</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.99</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>8.91</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det><det nItem=\"2\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Quarto - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>3300.0000000000</vUnCom><vProd>3300.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>3300.0000000000</vUnTrib><vDesc>330.00</vDesc><indTot>1</indTot></prod><imposto><ICMS><ICMS00><orig>0</orig><CST>00</CST><modBC>3</modBC><vBC>2970.00</vBC><pICMS>18.0000</pICMS><vICMS>534.60</vICMS></ICMS00></ICMS><PIS><PISOutr><CST>49</CST><vBC>2970.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>2970.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>2970.00</vBC><gIBSUF><pIBSUF>0.1000</pIBSUF><vIBSUF>2.97</vIBSUF></gIBSUF><gIBSMun><pIBSMun>0.0000</pIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>2.97</vIBS><gCBS><pCBS>0.9000</pCBS><vCBS>26.73</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det><total><ICMSTot><vBC>3960.00</vBC><vICMS>712.80</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>4400.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>440.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>3960.00</vNF></ICMSTot><IBSCBSTot><vBCIBSCBS>3960.00</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>3.96</vIBSUF></gIBSUF><gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>3.96</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS><gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>35.64</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>3960.00</vPag></detPag></pag><infAdic><infCpl>Pedido #7</infCpl></infAdic></infNFe></NFe>",
    simples: "<NFe xmlns=\"http://www.portalfiscal.inf.br/nfe\"><infNFe Id=\"NFe35261211222333000181550010000000121401234560\" versao=\"4.00\"><ide><cUF>35</cUF><cNF>40123456</cNF><natOp>Venda de mercadoria</natOp><mod>55</mod><serie>1</serie><nNF>12</nNF><dhEmi>2026-12-17T09:58:00-03:00</dhEmi><tpNF>1</tpNF><idDest>1</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp><tpEmis>1</tpEmis><cDV>0</cDV><tpAmb>2</tpAmb><finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres><procEmi>0</procEmi><verProc>SCTech 1.0.0</verProc></ide><emit><CNPJ>11222333000181</CNPJ><xNome>Cortinas LTDA</xNome><xFant>Cortinas</xFant><enderEmit><xLgr>Rua A</xLgr><nro>10</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderEmit><IE>123456789012</IE><CRT>1</CRT></emit><dest><CPF>52998224725</CPF><xNome>NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</xNome><enderDest><xLgr>Rua B</xLgr><nro>5</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>Sao Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderDest><indIEDest>9</indIEDest></dest><det nItem=\"1\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Sala - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>1100.0000000000</vUnCom><vProd>1100.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>1100.0000000000</vUnTrib><vDesc>110.00</vDesc><indTot>1</indTot><cAtivSN>01</cAtivSN></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>49</CST><vBC>990.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>990.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS></imposto></det><det nItem=\"2\"><prod><cProd>cortina</cProd><cEAN>SEM GTIN</cEAN><xProd>Cortina - Quarto - 2,00 × 2,50 m</xProd><NCM>63039200</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>3300.0000000000</vUnCom><vProd>3300.00</vProd><cEANTrib>SEM GTIN</cEANTrib><uTrib>UN</uTrib><qTrib>1.0000</qTrib><vUnTrib>3300.0000000000</vUnTrib><vDesc>330.00</vDesc><indTot>1</indTot><cAtivSN>01</cAtivSN></prod><imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS><PIS><PISOutr><CST>49</CST><vBC>2970.00</vBC><pPIS>0.0000</pPIS><vPIS>0.00</vPIS></PISOutr></PIS><COFINS><COFINSOutr><CST>49</CST><vBC>2970.00</vBC><pCOFINS>0.0000</pCOFINS><vCOFINS>0.00</vCOFINS></COFINSOutr></COFINS></imposto></det><total><ICMSTot><vBC>0.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson><vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet><vProd>4400.00</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>440.00</vDesc><vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol><vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro><vNF>3960.00</vNF></ICMSTot></total><transp><modFrete>9</modFrete></transp><pag><detPag><tPag>01</tPag><vPag>3960.00</vPag></detPag></pag><infAdic><infCpl>Pedido #7</infCpl></infAdic></infNFe></NFe>",
};
const normal3c1 = extra => base(Object.assign({ icms_cod: '00', icms_aliq: '18' }, extra));

test('regressão 3c1: sem grupos novos o XML é igual ao de antes', async () => {
    const RJ = Object.assign({}, DEST, { uf: 'RJ', ibge: '3304557' });
    const casos = {};
    casos.normalInterna = gerar(empresa('normal', normal3c1())).r;
    const it410 = normal3c1({ ibscbs_cst: '410', cclasstrib: '410003' });
    it410.icms_uf = { RJ: Object.assign({}, it410.icms, { p_icms_uf_dest: '20', p_icms_inter: '12', difal_base: 'unica' }) };
    casos.normalInterestadual = gerar(empresa('normal', it410), { destinatario: RJ }).r;
    casos.normalConting = gerar(empresa('normal', normal3c1()), { contingencia: { tpEmis: 6, dhCont: DH, xJust: 'SEFAZ do estado fora do ar desde as 09h' } }).r;
    casos.simples = gerar(empresa('simples', base())).r;
    for (const k of Object.keys(XML_ANTES_3C1)) {
        assert.strictEqual(casos[k].ok, true, k + ': ' + JSON.stringify(casos[k].erros));
        assert.strictEqual(casos[k].xml, XML_ANTES_3C1[k], k);
        await noXsd(casos[k].xml, casos[k].chave);
    }
    assert.ok(XML_ANTES_3C1.normalInterestadual.includes('<ICMSUFDest>'));
    assert.ok(!/<gIBSCBS>/.test(XML_ANTES_3C1.normalInterestadual) && /<IBSCBS>/.test(XML_ANTES_3C1.normalInterestadual));
    assert.ok(!XML_ANTES_3C1.simples.includes('<IBSCBS>'));
});

// ---------- 3c1: grupos da reforma por item (estorno, transferencia, ajuste e credito da ZFM) ----------
const { chavesDeLinha } = require('./nfe-xsd-ajuda.js');
const prod3c1 = (cst, cc, extra) => base(Object.assign({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: cst, cclasstrib: cc,
    ibscbs: Object.assign({ cst, cclasstrib: cc }, cst === '810' ? { zfm_tp: '1' } : {}) }, extra));
const VALORES_3C1 = { estorno: { vIBS: '1,50', vCBS: '0,50', dPerda: '2026-12-01' }, transf: { competApur: '2026-11', vIBS: '3,05', vCBS: '4' },
    ajuste: { competApur: '2025-01', vIBS: '1', vCBS: '2,5' }, zfm: { competApur: '2026-12', vCredPres: '50' } };
// os valores validos que o item pede, lidos das flags da tabela (nunca por codigo escrito no teste)
const valoresDoItem = (cst, cc) => { const G = P.gruposIbs(cst, cc); const v = {};
    if (G.estornoCred) v.estorno = VALORES_3C1.estorno; if (G.transfCred) v.transf = VALORES_3C1.transf;
    if (G.ajusteCompet) v.ajuste = VALORES_3C1.ajuste; if (G.credPresZfm) v.zfm = VALORES_3C1.zfm; return v; };
const emp3c1 = (cst, cc, extra) => empresa('normal', prod3c1(cst, cc, extra));
const paraTodas = (emp, v) => { const o = {}; chavesDeLinha(emp).forEach(k => { o[k] = v; }); return o; };
const partesDoXml = xml => ({ dets: xml.match(/<det .*?<\/det>/g) || [], icms: (/<ICMSTot>.*?<\/ICMSTot>/.exec(xml) || [''])[0], ibs: (/<IBSCBSTot>.*?<\/IBSCBSTot>/.exec(xml) || [''])[0] });
const TAGS_3C1 = { estorno: 'gEstornoCred', transf: 'gTransfCred', ajuste: 'gAjusteCompet', zfm: 'gCredPresIBSZFM' };

test('reforma por item: tabela inteira (nove cClassTrib que ligam um grupo)', async () => {
    const TCm = require('../js/tabelas-fiscais-core.js');
    const linhas = require('../js/tabelas-fiscais/cclasstrib.js').itens.filter(x => TCm.indAtivo(x.ind_nfe) && (x.ind_gEstornoCred === '1' || ['800', '810', '811'].includes(x.cst)));
    assert.strictEqual(linhas.length, 9);
    for (const x of linhas) {
        const emp = emp3c1(x.cst, x.codigo, x.ind_doacao === '2' ? { ibscbs: { cst: x.cst, cclasstrib: x.codigo, ind_doacao: true } } : undefined);
        const v = valoresDoItem(x.cst, x.codigo);
        assert.ok(Object.keys(v).length >= 1, x.codigo);
        const g = gerar(emp, { ibsItem: paraTodas(emp, v) });
        assert.strictEqual(g.r.ok, true, x.codigo + ': ' + JSON.stringify(g.r.erros));
        await noXsd(g.r.xml, g.r.chave);
        Object.keys(TAGS_3C1).forEach(k => assert.strictEqual(g.r.xml.includes('<' + TAGS_3C1[k] + '>'), !!v[k], x.codigo + ' ' + k));
        const p = partesDoXml(g.r.xml);
        assert.strictEqual(p.ibs.includes('<gEstornoCred>'), !!v.estorno, x.codigo);
        assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '', x.codigo);
        if (v.zfm) assert.ok(g.r.xml.includes('<tpCredPresIBSZFM>1</tpCredPresIBSZFM>'));
    }
});

test('reforma por item: estorno com e sem dPerda', async () => {
    const emp = emp3c1('410', '410030');
    const com = gerar(emp, { ibsItem: paraTodas(emp, { estorno: { vIBS: '1,50', vCBS: '0,50', dPerda: '2026-12-01' } }) }).r;
    assert.strictEqual(com.ok, true, JSON.stringify(com.erros));
    assert.ok(com.xml.includes('<gEstornoCred><vIBSEstCred>1.50</vIBSEstCred><vCBSEstCred>0.50</vCBSEstCred><dPerda>2026-12-01</dPerda></gEstornoCred>'));
    await noXsd(com.xml, com.chave);
    const sem = gerar(emp, { ibsItem: paraTodas(emp, { estorno: { vIBS: '0', vCBS: '0,00' } }) }).r;
    assert.strictEqual(sem.ok, true, JSON.stringify(sem.erros));
    assert.ok(sem.xml.includes('<gEstornoCred><vIBSEstCred>0.00</vIBSEstCred><vCBSEstCred>0.00</vCBSEstCred></gEstornoCred>'));
    assert.ok(!sem.xml.includes('<dPerda>'));
    assert.ok(sem.xml.includes('</gCBS><gEstornoCred><vIBSEstCred>0.00</vIBSEstCred><vCBSEstCred>0.00</vCBSEstCred></gEstornoCred></IBSCBSTot>'));
    await noXsd(sem.xml, sem.chave);
});

test('reforma por item: valor máximo (13 inteiros e 2 casas)', async () => {
    const emp = emp3c1('811', '811001');
    const g = gerar(emp, { ibsItem: paraTodas(emp, { ajuste: { competApur: '2026-12', vIBS: '9999999999999,99', vCBS: '1' } }) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<vIBS>9999999999999.99</vIBS>'));
    await noXsd(g.r.xml, g.r.chave);
    const p = partesDoXml(g.r.xml);
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
});

test('reforma por item: dois itens do mesmo produto têm valores independentes', async () => {
    const emp = emp3c1('410', '410030');
    const [k1, k2] = chavesDeLinha(emp);
    const g = gerar(emp, { ibsItem: { [k1]: { estorno: { vIBS: '0', vCBS: '0' } }, [k2]: { estorno: { vIBS: '10,00', vCBS: '5' } } } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.deepStrictEqual(todos(g.r.xml, 'vIBSEstCred'), ['0.00', '10.00', '10.00']);
    assert.deepStrictEqual(todos(g.r.xml, 'vCBSEstCred'), ['0.00', '5.00', '5.00']);
    const p = partesDoXml(g.r.xml);
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
    await noXsd(g.r.xml, g.r.chave);
});

test('reforma por item: nota mista 000 + 811 (o vIBS do ajuste não soma no total)', async () => {
    const cortina = prod3c1('000', '000001');
    const aj = prod3c1('811', '811001', { id: 'pers:ROMANA', tipo: 'persiana', chave: 'ROMANA', nome: 'Persiana Romana', descricao: 'Persiana Romana' });
    const emp = empresa('normal', cortina);
    emp.produtos_fiscais = estadoCom('normal', cortina, aj);
    const ped = { id: 9, valor: 4000, maoObra: 0, desconto_valor: 0, ambientes: [amb('Sala', 1000),
        { amb: 'Quarto', produto_tipo: 'persiana', persiana: { modelo: 'Romana', largura: 1, altura: 1, quantidade: 1 }, tecidos: [{ total_material: 3000 }] }], itens: [] };
    const [, k2] = chavesDeLinha(emp, { pedido: ped });
    const g = gerar(emp, { pedido: ped, pedidoId: 9, ibsItem: { [k2]: { ajuste: { competApur: '2026-12', vIBS: '777,77', vCBS: '888,88' } } } });
    assert.deepStrictEqual(g.montagem.bloqueios, []);
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    const p = partesDoXml(g.r.xml);
    assert.strictEqual(p.dets.length, 2);
    assert.ok(p.dets[0].includes('<gIBSCBS>') && !p.dets[0].includes('gAjusteCompet'));
    assert.ok(p.dets[1].includes('<gAjusteCompet>') && !p.dets[1].includes('<gIBSCBS>'));
    assert.ok(!p.ibs.includes('gEstornoCred'));
    assert.ok(!p.ibs.includes('777.77') && !p.ibs.includes('888.88'));
    // o vIBS/vCBS do total e so o do gIBSCBS do item 000
    assert.strictEqual(val(p.ibs, 'vIBS'), val(p.dets[0], 'vIBS'));
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
    await noXsd(g.r.xml, g.r.chave);
});

test('reforma por item: 410026 leva indDoacao e estorno', async () => {
    const emp = emp3c1('410', '410026');
    const g = gerar(emp, { ibsItem: paraTodas(emp, { estorno: { vIBS: '2', vCBS: '1' } }) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<indDoacao>1</indDoacao><gEstornoCred>'));
    await noXsd(g.r.xml, g.r.chave);
});

test('conferirTotais: ignora vIBS/vCBS de gTransfCred e gAjusteCompet', () => {
    const det = (miolo) => '<det nItem="1"><imposto><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib>' + miolo + '</IBSCBS></imposto></det>';
    const gIbs = '<gIBSCBS><vBC>0.00</vBC><gIBSUF><vIBSUF>1.00</vIBSUF></gIBSUF><gIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>1.00</vIBS><gCBS><vCBS>2.00</vCBS></gCBS></gIBSCBS>';
    const tot = '<IBSCBSTot><vBCIBSCBS>0.00</vBCIBSCBS><vIBSUF>1.00</vIBSUF><vIBSMun>0.00</vIBSMun><vIBS>1.00</vIBS><vCBS>2.00</vCBS></IBSCBSTot>';
    const dets = [det(gIbs), det('<gAjusteCompet><competApur>2026-12</competApur><vIBS>5.00</vIBS><vCBS>6.00</vCBS></gAjusteCompet>'),
        det('<gTransfCred><competApur>2026-12</competApur><vIBS>7.00</vIBS><vCBS>8.00</vCBS></gTransfCred>')];
    assert.strictEqual(X.conferirTotais(dets, '', tot), '');
    // o escopo continua exato: o total que nao bate com o gIBSCBS ainda e acusado
    assert.strictEqual(X.conferirTotais(dets, '', tot.replace('<vIBS>1.00</vIBS>', '<vIBS>13.00</vIBS>')), 'vIBS');
    assert.strictEqual(X.conferirTotais(dets, '', tot.replace('<vCBS>2.00</vCBS>', '<vCBS>16.00</vCBS>')), 'vCBS');
});

test('conferirTotais: estorno do det x total', () => {
    const det = '<det nItem="1"><imposto><IBSCBS><CST>410</CST><cClassTrib>410030</cClassTrib><gEstornoCred><vIBSEstCred>1.00</vIBSEstCred><vCBSEstCred>2.00</vCBSEstCred></gEstornoCred></IBSCBS></imposto></det>';
    const tot = (a, b) => '<IBSCBSTot><vBCIBSCBS>0.00</vBCIBSCBS><gEstornoCred><vIBSEstCred>' + a + '</vIBSEstCred><vCBSEstCred>' + b + '</vCBSEstCred></gEstornoCred></IBSCBSTot>';
    assert.strictEqual(X.conferirTotais([det], '', tot('1.00', '2.00')), '');
    assert.strictEqual(X.conferirTotais([det], '', tot('1.01', '2.00')), 'vIBSEstCred');
    assert.strictEqual(X.conferirTotais([det], '', tot('1.00', '3.00')), 'vCBSEstCred');
});

test('reforma por item: sem valores devolve os erros do spec e não gera XML', () => {
    const emp = emp3c1('811', '811001');
    const r = gerar(emp, { ibsItem: {} }).r;
    assert.strictEqual(r.ok, false);
    assert.ok(!('xml' in r));
    const esperado = [1, 2].flatMap(n => ['a competência da apuração (competApur)', 'o valor do IBS do ajuste (vIBS)', 'o valor da CBS do ajuste (vCBS)']
        .map(c => 'Item ' + n + ': ajuste de competência (gAjusteCompet), exigido pelo CST 811: informe ' + c + '.'));
    assert.deepStrictEqual(r.erros, esperado);
    assert.ok(r.erros.every(m => !m.includes('Produto fiscal')));
});

test('reforma por item: valor em item que não pede o grupo bloqueia', () => {
    const emp = emp3c1('000', '000001');
    const r = gerar(emp, { ibsItem: paraTodas(emp, { estorno: { vIBS: '1', vCBS: '1' } }) }).r;
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Item 1: estorno de crédito (gEstornoCred): este item não pede este grupo (CST 000, cClassTrib 000001); apague os valores.'), JSON.stringify(r.erros));
});

test('reforma por item: Simples não exige nem emite', () => {
    const emp = empresa('simples', base({ ibscbs_cst: '811', cclasstrib: '811001', ibscbs: { cst: '811', cclasstrib: '811001' } }));
    const g = gerar(emp);
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(!g.r.xml.includes('IBSCBS'));
});

test('reforma por item: contingência', async () => {
    const emp = emp3c1('410', '410030');
    const g = gerar(emp, { ibsItem: paraTodas(emp, { estorno: { vIBS: '1', vCBS: '2' } }), contingencia: { tpEmis: 6, dhCont: DH, xJust: 'SEFAZ do estado fora do ar desde as 09h' } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(val(g.r.xml, 'tpEmis'), '6');
    assert.ok(g.r.xml.includes('<gEstornoCred>'));
    await noXsd(g.r.xml, g.r.chave);
});

// ---------- 3c2a Task 2: tpRegimeIBSCBS no emit e IBS/CBS no Simples com a opcao ----------
const tribTp = tp => Object.assign({}, TRIB, { tp_regime_ibscbs: tp });
const comTp = (emp, tp) => Object.assign({}, emp, { nfe: Object.assign({}, emp.nfe, { trib: tribTp(tp) }) });
const sn1 = (item, extra) => comTp(empresa('simples', item || base(), extra), '1');
const snBase = extra => base(Object.assign({ ibscbs_cst: '000', cclasstrib: '000001', ibscbs: { cst: '000', cclasstrib: '000001' } }, extra));

test('emit: tpRegimeIBSCBS logo depois do CRT', async () => {
    for (const tp of ['2', '3', '4']) {
        const { r } = gerar(comTp(empresa('normal', normal3c1()), tp));
        assert.strictEqual(r.ok, true, tp + ': ' + JSON.stringify(r.erros));
        assert.ok(r.xml.includes('<CRT>3</CRT><tpRegimeIBSCBS>' + tp + '</tpRegimeIBSCBS></emit>'), tp);
        await noXsd(r.xml, r.chave);
    }
});

test('emit: sem tpRegimeIBSCBS a tag não sai', async () => {
    for (const emp of [empresa('normal', normal3c1()), empresa('simples', base())]) {
        const { r } = gerar(emp);
        assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
        assert.ok(!/tpRegimeIBSCBS/.test(r.xml));
        await noXsd(r.xml, r.chave);
    }
});

test('Simples com a opção: itens e total', async () => {
    const { r } = gerar(sn1(snBase()));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<CRT>1</CRT><tpRegimeIBSCBS>1</tpRegimeIBSCBS></emit>'));
    assert.strictEqual((r.xml.match(/<IBSCBS>/g) || []).length, 2);
    assert.strictEqual((r.xml.match(/<IBSCBSTot>/g) || []).length, 1);
    const p = partesDoXml(r.xml);
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
    await noXsd(r.xml, r.chave);
});

test('Simples com a opção: DIFAL e contingência', async () => {
    const i = snBase(); Object.assign(i.icms, { p_icms_uf_dest: '17', p_icms_inter: '12', difal_base: 'unica' });
    const emp = sn1(i);
    const SCd = Object.assign({}, DEST, { uf: 'SC', ibge: '4205407', cep: '88010-000', cidade: 'Florianopolis' });
    const op = Object.assign({ finNFe: '1', tpNF: '1', natOp: 'Venda a consumidor', indFinal: '1', indPres: '1', indIEDest: '9' });
    const g = gerar(emp, { destinatario: SCd, operacao: op });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.match(g.r.xml, /<ICMSUFDest>/);
    assert.match(g.r.xml, /<IBSCBS>/);
    await noXsd(g.r.xml, g.r.chave);
    const c = gerar(sn1(snBase()), { contingencia: { tpEmis: 6, dhCont: DH, xJust: 'SEFAZ do estado fora do ar desde as 09h' } }).r;
    assert.strictEqual(c.ok, true, JSON.stringify(c.erros));
    assert.match(c.xml, /<IBSCBSTot>/);
    await noXsd(c.xml, c.chave);
});

test('Simples com a opção: produto 811 usa os valores por item', async () => {
    const emp = sn1(prod3c1('811', '811001', { icms_cod: '102', icms_aliq: '' }));
    const g = gerar(emp, { ibsItem: paraTodas(emp, { ajuste: VALORES_3C1.ajuste }) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<gAjusteCompet>'));
    assert.ok(g.r.xml.includes('<competApur>2025-01</competApur>'));
    assert.deepStrictEqual(todos(g.r.xml, 'vIBS').slice(0, 1).length, 1);
    await noXsd(g.r.xml, g.r.chave);
});

test('Simples sem a opção continua sem IBS/CBS', async () => {
    const { r } = gerar(empresa('simples', snBase()));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(!/<IBSCBS>/.test(r.xml) && !/<IBSCBSTot>/.test(r.xml));
    await noXsd(r.xml, r.chave);
});

test('tpRegimeIBSCBS incompatível não gera XML', () => {
    const n = gerar(comTp(empresa('normal', normal3c1()), '1')).r;
    assert.strictEqual(n.ok, false);
    assert.ok(n.erros.includes('Configuração tributária: o tpRegimeIBSCBS 1 é de contribuinte do Simples Nacional (CRT 1 ou 2), mas a empresa é Regime Normal (Lucro Presumido ou Real) (CRT 3); corrija em Configuração Fiscal.'), JSON.stringify(n.erros));
    const m = gerar(comTp(empresa('mei', base()), '1')).r;
    assert.strictEqual(m.ok, false);
    assert.ok(m.erros.includes('Configuração tributária: o tpRegimeIBSCBS não vale para o MEI (CRT 4); deixe em branco em Configuração Fiscal.'), JSON.stringify(m.erros));
});

test('Simples com a opção sem alíquota da empresa', () => {
    const emp = sn1(snBase());
    emp.nfe.trib = { ind_pres: '1', tp_regime_ibscbs: '1' };
    const { r } = gerar(emp);
    assert.strictEqual(r.ok, false);
    ['CBS', 'IBS estadual', 'IBS municipal'].forEach(nome =>
        assert.ok(r.erros.some(m => m.includes('informe a alíquota do ' + nome + ' em %')), nome + ': ' + JSON.stringify(r.erros)));
});

test('Simples com a opção: item sem CST bloqueia', () => {
    const emp = sn1(base({ ibscbs_cst: '', cclasstrib: '', ibscbs: { cst: '', cclasstrib: '' } }));
    const { r } = gerar(emp);
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('Produto fiscal "Cortina": IBS/CBS: informe o CST e o cClassTrib do IBS/CBS no produto (a empresa optou pelo regime regular do IBS/CBS no Simples Nacional, tpRegimeIBSCBS 1).'), JSON.stringify(r.erros));
});

// ---------- 3c2a: cMunFGIBS, cIndOp e destinatario sem endereco ----------
const RF = (reforma, extra) => opVenda(Object.assign({ indPres: '5', reforma, nfref: [{ tipo: 'refNFe', chave: CH }] }, extra));
const SEM_END = { nome: 'Maria da Silva', doc: '529.982.247-25', ie: '', uf: 'SP' };
function comReforma(op, dest, extra) {
    const emp = empresa('simples', base());
    const d = dest || DEST;
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: d, operacao: op });
    return X.montar(Object.assign({ montagem, destinatario: d, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0', operacao: op }, extra));
}

test('ide: cMunFGIBS logo depois do cMunFG', async () => {
    const r = comReforma(RF({ cMunFGIBS: '3550308' }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(ideDe(r.xml), /<cMunFG>3550308<\/cMunFG><cMunFGIBS>3550308<\/cMunFGIBS><tpImp>/);
    await noXsd(r.xml, r.chave);
});

test('ide: cIndOp depois do indIntermed e antes do procEmi', async () => {
    const r = comReforma(opVenda({ indPres: '2', indIntermed: '0', reforma: { cIndOp: '123456' } }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(ideDe(r.xml), /<indIntermed>0<\/indIntermed><cIndOp>123456<\/cIndOp><procEmi>0<\/procEmi>/);
    await noXsd(r.xml, r.chave);
    const s = comReforma(opVenda({ indPres: '1', reforma: { cIndOp: '123456' } }));
    assert.strictEqual(s.ok, true, JSON.stringify(s.erros));
    assert.match(ideDe(s.xml), /<indPres>1<\/indPres><cIndOp>123456<\/cIndOp><procEmi>0<\/procEmi>/);
    await noXsd(s.xml, s.chave);
});

test('nota sem enderDest com cMunFGIBS', async () => {
    const r = comReforma(RF({ cMunFGIBS: '3550308' }), SEM_END);
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(!/<enderDest>/.test(r.xml));
    assert.match(r.xml, /<indIEDest>9<\/indIEDest>/);
    await noXsd(r.xml, r.chave);
});

test('cMunFGIBS com presença 1 não gera XML', () => {
    const r = comReforma(opVenda({ indPres: '1', reforma: { cMunFGIBS: '3550308' } }), SEM_END);
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(m => /cMunFGIBS\) só se informa com a presença "5/.test(m)), JSON.stringify(r.erros));
});

test('cMunFGIBS interestadual não gera XML', () => {
    const r = comReforma(RF({ cMunFGIBS: '3550308' }), Object.assign({}, SEM_END, { uf: 'RJ' }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(m => /só vale em operação dentro do estado/.test(m)), JSON.stringify(r.erros));
});

test('nota sem os campos novos tem enderDest e ide de hoje', () => {
    const r = comOp(opVenda({ indPres: '5', nfref: [{ tipo: 'refNFe', chave: CH }] }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(r.xml, /<enderDest>/);
    assert.ok(!/<cMunFGIBS>|<cIndOp>/.test(r.xml));
});

test('cIndOp inválido não gera XML', () => {
    const r = comReforma(opVenda({ reforma: { cIndOp: '12345' } }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(m => /cIndOp\) deve ter 6 dígitos/.test(m)), JSON.stringify(r.erros));
});

test('venda com cMunFGIBS em contingência', async () => {
    const r = comReforma(RF({ cMunFGIBS: '3550308' }), SEM_END, { contingencia: { tpEmis: 6, dhCont: DH, xJust: 'SEFAZ do estado fora do ar desde as 09h' } });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(r.xml, /<cMunFGIBS>3550308<\/cMunFGIBS>/);
    await noXsd(r.xml, r.chave);
});

// ---------- 3c2b Task 3: gDevTrib, gRedBC, indBemMovelUsado, indTransicao408 e gALCZFMCBS ----------
const MSG_SEM_GERA_X = n => 'Item ' + n + ': esta empresa não gera IBS/CBS na NF-e com este regime e este tpRegimeIBSCBS; apague os valores da reforma deste item.';
const emp000 = () => emp3c1('000', '000001');
const gNovo = (v, emp) => { const e = emp || emp000(); return gerar(e, { ibsItem: paraTodas(e, v) }); };
async function okNovo(v, emp) {
    const g = gNovo(v, emp);
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    await noXsd(g.r.xml, g.r.chave);
    const p = partesDoXml(g.r.xml);
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
    return g.r.xml;
}

test('gDevTrib: UF, município e CBS na posição do XSD', async () => {
    const x = await okNovo({ devUF: { pDevTrib: '7,5', vDevTrib: '12,34' }, devMun: { vDevTrib: '3' }, devCBS: { pDevTrib: '1', vDevTrib: '0' } });
    assert.ok(/<\/gDif>|<pIBSUF>[^<]*<\/pIBSUF><gDevTrib><pDevTrib>7\.5000<\/pDevTrib><vDevTrib>12\.34<\/vDevTrib><\/gDevTrib><(gRed|vIBSUF)>/.test(x));
    assert.ok(/<pIBSMun>[^<]*<\/pIBSMun><gDevTrib><vDevTrib>3\.00<\/vDevTrib><\/gDevTrib><(gRed|vIBSMun)>/.test(x));
    assert.ok(/<pCBS>[^<]*<\/pCBS><gDevTrib><pDevTrib>1\.0000<\/pDevTrib><vDevTrib>0\.00<\/vDevTrib><\/gDevTrib><(gRed|vCBS)>/.test(x));
    const p = partesDoXml(x);
    assert.strictEqual(todos(p.dets[0], 'vDevTrib').length, 3);
});

test('gDevTrib: depois do gDif e antes do gRed', async () => {
    const e = empresa('normal', prod3c1('515', '515001', { ibscbs: { cst: '515', cclasstrib: '515001', p_dif_ibs_uf: '50', p_dif_ibs_mun: '50', p_dif_cbs: '50' } }));
    const g = gerar(e, { ibsItem: paraTodas(e, { devUF: { pDevTrib: '7,5', vDevTrib: '12,34' } }) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    assert.ok(/<\/gDif><gDevTrib><pDevTrib>7\.5000<\/pDevTrib><vDevTrib>12\.34<\/vDevTrib><\/gDevTrib><gRed>/.test(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
    const p = partesDoXml(g.r.xml);
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
});

test('gRedBC: depois do vBC e antes do gIBSUF', async () => {
    const x = await okNovo({ bemUsado: { indBemMovelUsado: '2' }, redBC: { vRedBCIBS: '5', vRedBCCBS: '6,5' } });
    assert.ok(/<vBC>[^<]*<\/vBC><gRedBC><vRedBCIBS>5\.00<\/vRedBCIBS><vRedBCCBS>6\.50<\/vRedBCCBS><\/gRedBC><gIBSUF>/.test(x));
    const a = await okNovo({ bemUsado: { indBemMovelUsado: '3' }, redBC: { vRedBCIBS: '5' } });
    assert.ok(a.includes('<gRedBC><vRedBCIBS>5.00</vRedBCIBS></gRedBC>'));
    const b = await okNovo({ bemUsado: { indBemMovelUsado: '3' }, redBC: { vRedBCCBS: '0' } });
    assert.ok(b.includes('<gRedBC><vRedBCCBS>0.00</vRedBCCBS></gRedBC>'));
});

test('indBemMovelUsado: no prod, depois do indTot', async () => {
    const x = await okNovo({ bemUsado: { indBemMovelUsado: '2' } });
    assert.ok(x.includes('<indTot>1</indTot><indBemMovelUsado>2</indBemMovelUsado></prod>'));
    const e = empresa('simples', base({ cativ_sn: '01' }), { nfe: { natureza_operacao: 'Venda', emite: true, trib: TRIB } });
    const g = gNovo({ bemUsado: { indBemMovelUsado: '1' } }, e);
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    assert.ok(g.r.xml.includes('<indTot>1</indTot><indBemMovelUsado>1</indBemMovelUsado><cAtivSN>01</cAtivSN></prod>'));
    await noXsd(g.r.xml, g.r.chave);
});

test('indTransicao408: logo depois do pCBS', async () => {
    const x = await okNovo({ transicao: { indTransicao408: '1' } });
    assert.ok(/<pCBS>[^<]*<\/pCBS><indTransicao408>1<\/indTransicao408>/.test(x));
});

test('gALCZFMCBS: depois do gRed e antes do vCBS', async () => {
    const a = await okNovo({ zfmCBS: { tpALCZFMCBS: '1', nProcSuframa: '12345678', pAliqEfetRegCBS: '0,9', vTribRegCBS: '9' } });
    assert.ok(/<gALCZFMCBS><tpALCZFMCBS>1<\/tpALCZFMCBS><nProcSuframa>12345678<\/nProcSuframa><pAliqEfetRegCBS>0\.9000<\/pAliqEfetRegCBS><vTribRegCBS>9\.00<\/vTribRegCBS><\/gALCZFMCBS><vCBS>/.test(a));
    const b = await okNovo({ zfmCBS: { tpALCZFMCBS: '2', pAliqEfetRegCBS: '1', vTribRegCBS: '0' } });
    assert.ok(/<gALCZFMCBS><tpALCZFMCBS>2<\/tpALCZFMCBS><pAliqEfetRegCBS>1\.0000<\/pAliqEfetRegCBS><vTribRegCBS>0\.00<\/vTribRegCBS><\/gALCZFMCBS><vCBS>/.test(b));
});

test('todos os grupos juntos', async () => {
    const x = await okNovo({ devUF: { pDevTrib: '1', vDevTrib: '1' }, devMun: { vDevTrib: '2' }, devCBS: { vDevTrib: '3' }, redBC: { vRedBCIBS: '1', vRedBCCBS: '2' },
        bemUsado: { indBemMovelUsado: '2' }, transicao: { indTransicao408: '1' }, zfmCBS: { tpALCZFMCBS: '1', pAliqEfetRegCBS: '1', vTribRegCBS: '1' } });
    ['gDevTrib', 'gRedBC', 'indBemMovelUsado', 'indTransicao408', 'gALCZFMCBS'].forEach(t => assert.ok(x.includes('<' + t + '>'), t));
});

test('total: vDevTrib é a soma dos itens por escopo', async () => {
    const e = emp000();
    const [k1, k2] = chavesDeLinha(e);
    const g = gerar(e, { ibsItem: { [k1]: { devUF: { vDevTrib: '1,10' } }, [k2]: { devUF: { vDevTrib: '2,20' }, devCBS: { vDevTrib: '4' } } } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    const p = partesDoXml(g.r.xml);
    assert.ok(/<gIBSUF><vDif>[^<]*<\/vDif><vDevTrib>3\.30<\/vDevTrib><vIBSUF>/.test(p.ibs));
    assert.ok(/<gIBSMun><vDif>[^<]*<\/vDif><vDevTrib>0\.00<\/vDevTrib><vIBSMun>/.test(p.ibs));
    assert.ok(/<gCBS><vDif>[^<]*<\/vDif><vDevTrib>4\.00<\/vDevTrib><vCBS>/.test(p.ibs));
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
    await noXsd(g.r.xml, g.r.chave);
});

test('conferirTotais: vDevTrib de um escopo diferente', () => {
    const det = '<det nItem="1"><imposto><IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><vBC>0.00</vBC>'
        + '<gIBSUF><gDevTrib><vDevTrib>1.00</vDevTrib></gDevTrib><vIBSUF>0.00</vIBSUF></gIBSUF><gIBSMun><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.00</vIBS>'
        + '<gCBS><gDevTrib><vDevTrib>2.00</vDevTrib></gDevTrib><vCBS>0.00</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>';
    const tot = (u, m, c) => '<IBSCBSTot><vBCIBSCBS>0.00</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>' + u + '</vDevTrib><vIBSUF>0.00</vIBSUF></gIBSUF>'
        + '<gIBSMun><vDif>0.00</vDif><vDevTrib>' + m + '</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>0.00</vIBS></gIBS>'
        + '<gCBS><vDif>0.00</vDif><vDevTrib>' + c + '</vDevTrib><vCBS>0.00</vCBS></gCBS></IBSCBSTot>';
    assert.strictEqual(X.conferirTotais([det], '', tot('1.00', '0.00', '2.00')), '');
    assert.strictEqual(X.conferirTotais([det], '', tot('1.00', '0.00', '9.00')), 'vDevTrib (gCBS)');
    assert.strictEqual(X.conferirTotais([det], '', tot('2.00', '0.00', '1.00')), 'vDevTrib (gIBSUF)');
    assert.strictEqual(X.conferirTotais([det], '', tot('1.00', '2.00', '0.00')), 'vDevTrib (gIBSMun)');
});

test('Simples sem a opção com bemUsado', async () => {
    const e = empresa('simples', base({ cativ_sn: '01' }));
    const g = gNovo({ bemUsado: { indBemMovelUsado: '2' } }, e);
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    assert.ok(!g.r.xml.includes('<IBSCBS>'));
    assert.ok(g.r.xml.includes('<indBemMovelUsado>2</indBemMovelUsado>'));
    await noXsd(g.r.xml, g.r.chave);
});

test('Simples sem a opção com gDevTrib', () => {
    const e = empresa('simples', base({ cativ_sn: '01' }));
    const g = gNovo({ devUF: { vDevTrib: '1' } }, e);
    assert.strictEqual(g.r.ok, false);
    assert.ok(g.montagem.bloqueios.includes(MSG_SEM_GERA_X(1)) || g.r.erros.includes(MSG_SEM_GERA_X(1)), JSON.stringify(g.montagem.bloqueios) + JSON.stringify(g.r.erros));
});

test('item 410 com grupo novo não gera XML', () => {
    const e = emp3c1('410', '410003');
    const g = gNovo({ devCBS: { vDevTrib: '1' } }, e);
    assert.strictEqual(g.r.ok, false);
    const msg = 'Item 1: este item não gera o grupo gIBSCBS do IBS/CBS; apague a devolução de tributo da CBS (gDevTrib).';
    assert.ok(g.montagem.bloqueios.includes(msg) || g.r.erros.includes(msg), JSON.stringify(g.montagem.bloqueios) + JSON.stringify(g.r.erros));
});

test('sem os campos novos nenhuma tag nova', () => {
    const g = gerar(emp000());
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(!/gDevTrib|gRedBC|indBemMovelUsado|indTransicao408|gALCZFMCBS/.test(g.r.xml));
    const p = partesDoXml(g.r.xml);
    assert.deepStrictEqual(todos(p.ibs, 'vDevTrib'), ['0.00', '0.00', '0.00']);
});

// ---------- NF-e 3c3: nota de credito/debito (tpNFCredito, tpNFDebito, DFeReferenciado, gPagAntecipado) ----------
const opCred = extra => Object.assign({ finNFe: '5', tpNF: '1', natOp: 'Nota de credito', indFinal: '1', indPres: '0', indIEDest: '9', tpNFCredito: '04',
    nfref: [{ tipo: 'refNFe', chave: CH }], origem: { chave: CH, tentativa_id: CH } }, extra);
const opDeb = extra => opCred(Object.assign({ finNFe: '6', natOp: 'Nota de debito', tpNFCredito: '', tpNFDebito: '04' }, extra));
const PA1 = chv('55', 201), PA2 = chv('55', 202), PA3 = chv('55', 203);
const aj3 = (i) => ({ cfop: '5102', nItem: i + 1 });
const MSG_PA = e => e.some(m => /^Pagamento antecipado: chave 1: /.test(m));

test('3c3 ide: nota de crédito com tpNFCredito logo depois do finNFe', async () => {
    const r = comOp(opCred(), (l, i) => aj3(i));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(ideDe(r.xml), /<finNFe>5<\/finNFe><tpNFCredito>04<\/tpNFCredito><indFinal>/);
    assert.ok(!/tpNFDebito/.test(r.xml));
    await noXsd(r.xml, r.chave);
});

test('3c3 ide: nota de débito com tpNFDebito', async () => {
    const r = comOp(opDeb(), (l, i) => aj3(i));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(ideDe(r.xml), /<finNFe>6<\/finNFe><tpNFDebito>04<\/tpNFDebito><indFinal>/);
    assert.ok(!/tpNFCredito/.test(r.xml));
    await noXsd(r.xml, r.chave);
});

test('3c3 det: DFeReferenciado com chave e nItem da original', async () => {
    const r = comOp(opCred({ refItens: '1' }), (l, i) => aj3(i));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('</imposto><DFeReferenciado><chaveAcesso>' + CH + '</chaveAcesso><nItem>1</nItem></DFeReferenciado></det>'));
    assert.ok(r.xml.includes('</imposto><DFeReferenciado><chaveAcesso>' + CH + '</chaveAcesso><nItem>2</nItem></DFeReferenciado></det>'));
    await noXsd(r.xml, r.chave);
    const sem = comOp(opCred(), (l, i) => aj3(i));
    assert.ok(!/DFeReferenciado/.test(sem.xml));
});

test('3c3 det: DFeReferenciado com indRefPerda (vazio não sai)', async () => {
    const r = comOp(opCred({ refItens: '1' }), (l, i) => Object.assign(aj3(i), i === 0 ? { refItem: { indRefPerda: '1' } } : {}));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<nItem>1</nItem><indRefPerda>1</indRefPerda></DFeReferenciado>'));
    assert.strictEqual(todos(r.xml, 'indRefPerda').length, 1);
    await noXsd(r.xml, r.chave);
});

test('3c3 det: devolução parcial, nItem é o da original', async () => {
    const r = comOp(opCred({ refItens: '1' }), () => ({ cfop: '5102', nItem: 2 }), { uma: true });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.match(r.xml, /<det nItem="1">/);
    assert.ok(r.xml.includes('<nItem>2</nItem></DFeReferenciado>'));
    await noXsd(r.xml, r.chave);
});

test('3c3 gPagAntecipado do ide: último filho do ide', async () => {
    const v = comOp(opVenda({ pagAntecipado: [PA1, PA2] }));
    assert.strictEqual(v.ok, true, JSON.stringify(v.erros));
    assert.ok(ideDe(v.xml).endsWith('<gPagAntecipado><refNFe>' + PA1 + '</refNFe><refNFe>' + PA2 + '</refNFe></gPagAntecipado></ide>'));
    await noXsd(v.xml, v.chave);
    const c = comOp(opCred({ pagAntecipado: [PA1] }), (l, i) => aj3(i));
    assert.strictEqual(c.ok, true, JSON.stringify(c.erros));
    assert.ok(ideDe(c.xml).includes('</NFref><gPagAntecipado><refNFe>' + PA1 + '</refNFe></gPagAntecipado></ide>'));
    await noXsd(c.xml, c.chave);
    const ct = comOp(opVenda({ pagAntecipado: [PA1] }), null, { arg: { contingencia: { tpEmis: 6, dhCont: DH, xJust: 'SEFAZ do estado fora do ar desde as 09h' } } });
    assert.strictEqual(ct.ok, true, JSON.stringify(ct.erros));
    assert.match(ideDe(ct.xml), /<\/xJust><gPagAntecipado>/);
    await noXsd(ct.xml, ct.chave);
});

test('3c3 gPagAntecipado do item: gRefNFe/refNFe depois do DFeReferenciado', async () => {
    const com = comOp(opCred({ refItens: '1' }), (l, i) => Object.assign(aj3(i), i === 0 ? { pagAntecipado: [PA1, PA2] } : {}));
    assert.strictEqual(com.ok, true, JSON.stringify(com.erros));
    assert.ok(com.xml.includes('</DFeReferenciado><gPagAntecipado><gRefNFe><refNFe>' + PA1 + '</refNFe></gRefNFe><gRefNFe><refNFe>' + PA2 + '</refNFe></gRefNFe></gPagAntecipado></det>'));
    await noXsd(com.xml, com.chave);
    const sem = comOp(opCred(), (l, i) => Object.assign(aj3(i), i === 0 ? { pagAntecipado: [PA1] } : {}));
    assert.strictEqual(sem.ok, true, JSON.stringify(sem.erros));
    assert.ok(sem.xml.includes('</imposto><gPagAntecipado><gRefNFe><refNFe>' + PA1 + '</refNFe></gRefNFe></gPagAntecipado></det>'));
    assert.ok(!/DFeReferenciado/.test(sem.xml));
    await noXsd(sem.xml, sem.chave);
    // com impostoDevol e infAdProd antes
    const dv = comOp(opDevol(), () => ({ cfop: '1202', pagAntecipado: [PA1], devolucao: { pDevol: '40.00', vIPIDevol: 1000 } }), { uma: true });
    assert.strictEqual(dv.ok, true, JSON.stringify(dv.erros));
    assert.match(dv.xml, /<\/impostoDevol><gPagAntecipado>/);
    await noXsd(dv.xml, dv.chave);
});

test('3c3 tudo junto', async () => {
    const r = comOp(opCred({ refItens: '1', pagAntecipado: [PA1, PA2] }), (l, i) => Object.assign(aj3(i), { refItem: { indRefPerda: '2' }, pagAntecipado: [PA3] }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.strictEqual(todos(r.xml, 'indRefPerda').length, 2);
    assert.strictEqual(r.xml.split('<gRefNFe>').length - 1, 2);
    const dets3 = r.xml.match(/<det nItem=.*?<\/det>/g), icmsTot3 = /<ICMSTot>.*?<\/ICMSTot>/.exec(r.xml)[0];
    assert.strictEqual(dets3.length, 2);
    assert.strictEqual(X.conferirTotais(dets3, icmsTot3), '');
    assert.strictEqual(X.conferirTotais(dets3, icmsTot3.replace(/<vICMS>[^<]*<\/vICMS>/, '<vICMS>9.99</vICMS>')), 'vICMS');
    await noXsd(r.xml, r.chave);
});

test('3c3 venda: gPagAntecipado sem nada mais', async () => {
    const r = comOp(opVenda({ pagAntecipado: [PA1] }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(!/tpNFCredito|tpNFDebito|DFeReferenciado|<gRefNFe>/.test(r.xml));
    await noXsd(r.xml, r.chave);
});

test('3c3 sem os campos novos nenhuma tag nova', () => {
    const rs = [comOp(opVenda()), comOp(opDevol(), () => ({ cfop: '1202' })), comOp(opVenda({ finNFe: '2', nfref: [{ tipo: 'refNFe', chave: CH }] })), comOp(opVenda({ finNFe: '3', nfref: [{ tipo: 'refNFe', chave: CH }] }))];
    rs.forEach(r => { if (r.ok) assert.ok(!/tpNFCredito|tpNFDebito|DFeReferenciado|gPagAntecipado/.test(r.xml)); });
    assert.ok(rs[0].ok);
});

test('3c3 erros: tipo, indRefPerda, chaves e origem; nenhum XML', () => {
    const a = comOp(opCred({ tpNFCredito: '' }), (l, i) => aj3(i));
    assert.strictEqual(a.ok, false);
    assert.ok(a.erros.includes('Operação: informe o tipo da nota de crédito (tpNFCredito).'), JSON.stringify(a.erros));
    assert.ok(!a.xml);
    const b = comOp(opCred(), (l, i) => Object.assign(aj3(i), { refItem: { indRefPerda: '1' } }));
    assert.strictEqual(b.ok, false);
    assert.ok(b.erros.includes('Item 1: o indicador do tributo a estornar (indRefPerda) só vale com os itens referenciados.'), JSON.stringify(b.erros));
    assert.ok(!b.xml);
    const c = comOp(opVenda({ pagAntecipado: ['123'] }));
    assert.strictEqual(c.ok, false);
    assert.ok(MSG_PA(c.erros), JSON.stringify(c.erros));
    assert.ok(!c.xml);
    const d = comOp(opCred(), (l, i) => Object.assign(aj3(i), { pagAntecipado: ['123'] }));
    assert.strictEqual(d.ok, false);
    assert.ok(d.erros.some(m => /^Item 1: pagamento antecipado: chave 1: /.test(m)), JSON.stringify(d.erros));
    assert.ok(!d.xml);
    const e = comOp(opCred({ refItens: '1', origem: null }), (l, i) => aj3(i));
    assert.strictEqual(e.ok, false);
    assert.ok(e.erros.some(m => /NF-e original/.test(m)), JSON.stringify(e.erros));
    assert.ok(!e.xml);
});

// ---------- 3c4: Imposto Seletivo (IS no item, ISTot no total) ----------
const IS_COD = { cst_is: '123', cclasstrib_is: '654321' };   // so formato, nao e recomendacao fiscal
const empIs = (extra) => emp3c1('000', '000001', Object.assign({}, IS_COD, extra));
const gIs = (v, emp) => { const e = emp || empIs(); return gerar(e, { isItem: paraTodas(e, v) }); };
const IS_V = { vBCIS: '100', pIS: '7,5', vIS: '7,50' };
const IS_TAGS = /<IS>|<ISTot>/;
const unico = (xml, tg) => xml.match(new RegExp('<' + tg + '>.*?</' + tg + '>', 'g')) || [];

test('IS: item com valores entre o ICMSUFDest e o IBSCBS', async () => {
    const it = prod3c1('000', '000001', IS_COD);
    it.icms_uf = { RJ: Object.assign({}, it.icms, { p_icms_uf_dest: '20', p_icms_inter: '12', difal_base: 'unica' }) };
    const e = empresa('normal', it);
    const RJ = Object.assign({}, DEST, { uf: 'RJ', ibge: '3304557' });
    const g = gerar(e, { destinatario: RJ, isItem: paraTodas(e, IS_V) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    const x = g.r.xml;
    assert.ok(x.includes('</ICMSUFDest><IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS><vBCIS>100.00</vBCIS><pIS>7.5000</pIS><vIS>7.50</vIS></IS><IBSCBS>'), x);
    await noXsd(x, g.r.chave);
    const i = gIs(IS_V);
    assert.strictEqual(i.r.ok, true, JSON.stringify(i.r.erros));
    assert.ok(i.r.xml.includes('</COFINS><IS>') && i.r.xml.includes('</IS><IBSCBS>'), i.r.xml);
    await noXsd(i.r.xml, i.r.chave);
});

test('IS: unidade, quantidade e alíquota por valor saem na ordem do XSD', async () => {
    const g = gIs({ vBCIS: '100', pIS: '7,5', adRemIS: '2,25', uTrib: 'kg', qTrib: '2,5', vIS: '3' });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<vBCIS>100.00</vBCIS><pIS>7.5000</pIS><adRemIS>2.2500</adRemIS><uTrib>kg</uTrib><qTrib>2.5000</qTrib><vIS>3.00</vIS></IS>'), g.r.xml);
    await noXsd(g.r.xml, g.r.chave);
});

test('IS: unidade com espaço no meio e símbolo do Latin-1 passa no XSD', async () => {
    const g = gIs({ vBCIS: '100', pIS: '7,5', uTrib: 'm² a', qTrib: '2', vIS: '3' });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<uTrib>m² a</uTrib><qTrib>2.0000</qTrib>'), g.r.xml);
    await noXsd(g.r.xml, g.r.chave);
});

test('IS: só os códigos quando nada foi digitado', async () => {
    const g = gerar(empIs());
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS></IS>'), g.r.xml);
    assert.ok(g.r.xml.includes('<ISTot><vIS>0.00</vIS></ISTot>'));
    assert.strictEqual(unico(g.r.xml, 'IS').length, g.montagem.linhas.length);
    await noXsd(g.r.xml, g.r.chave);
});

test('ISTot: soma dos itens entre ICMSTot e IBSCBSTot', async () => {
    const e = empIs();
    const ks = chavesDeLinha(e);
    assert.ok(ks.length >= 2);
    const sem = gerar(e).r;
    const g = gerar(e, { isItem: { [ks[0]]: { vBCIS: '100', pIS: '1', vIS: '12,34' }, [ks[1]]: { vBCIS: '50', pIS: '2', vIS: '5' } } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    assert.ok(g.r.xml.includes('</ICMSTot><ISTot><vIS>17.34</vIS></ISTot><IBSCBSTot>'), g.r.xml);
    assert.strictEqual(val(g.r.xml, 'vNF'), val(sem.xml, 'vNF'));
    await noXsd(g.r.xml, g.r.chave);
});

test('IS: Simples sem a opção também emite', async () => {
    const e = empresa('simples', base(Object.assign({ cativ_sn: '01' }, IS_COD)));
    const g = gerar(e, { isItem: paraTodas(e, IS_V) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    assert.ok(!g.r.xml.includes('<IBSCBS>') && !g.r.xml.includes('<IBSCBSTot>'));
    assert.ok(g.r.xml.includes('<IS>') && g.r.xml.includes('<ISTot>'));
    await noXsd(g.r.xml, g.r.chave);
});

test('IS: produto sem IS com valores digitados', () => {
    const e = emp000();
    const g = gerar(e, { isItem: paraTodas(e, { vIS: '1' }) });
    assert.strictEqual(g.r.ok, false);
    const msg = 'Item 1: este produto não tem Imposto Seletivo (CST e cClassTrib do IS no produto fiscal); apague os valores do Imposto Seletivo do item.';
    assert.ok(g.montagem.erros.includes(msg) || g.r.erros.includes(msg), JSON.stringify(g.montagem.erros) + JSON.stringify(g.r.erros));
    assert.ok(!g.r.xml);
});

test('IS: valores incompletos viram erro e nenhum XML', () => {
    const e = empIs();
    const g = gerar(e, { isItem: paraTodas(e, { vBCIS: '100' }) });
    assert.strictEqual(g.r.ok, false);
    assert.ok(g.montagem.erros.concat(g.r.erros).includes('Item 1: Imposto Seletivo: informe a alíquota em percentual (pIS).'), JSON.stringify(g.montagem.erros) + JSON.stringify(g.r.erros));
    assert.ok(!g.r.xml);
});

test('conferirTotais: ISTot adulterado devolve vIS', () => {
    const det = '<det nItem="1"><imposto><IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS><vBCIS>1.00</vBCIS><pIS>1.0000</pIS><vIS>12.34</vIS></IS></imposto></det>'
        + '<det nItem="2"><imposto><IS><CSTIS>123</CSTIS><cClassTribIS>654321</cClassTribIS></IS></imposto></det>';
    assert.strictEqual(X.conferirTotais([det], '', undefined, '<ISTot><vIS>12.34</vIS></ISTot>'), '');
    assert.strictEqual(X.conferirTotais([det], '', undefined, '<ISTot><vIS>12.35</vIS></ISTot>'), 'vIS');
    assert.strictEqual(X.conferirTotais([det], '', undefined, '<ISTot><vIS>0.00</vIS></ISTot>'), 'vIS');
});

test('sem IS nenhuma tag nova', () => {
    const e = emp000();
    assert.ok(!IS_TAGS.test(gerar(e).r.xml));
    const rs = [comOp(opVenda()), comOp(opDevol(), () => ({ cfop: '1202' })), comOp(opVenda({ finNFe: '2', nfref: [{ tipo: 'refNFe', chave: CH }] })),
        comOp(opVenda({ finNFe: '3', nfref: [{ tipo: 'refNFe', chave: CH }] })), comOp(opCred(), (l, i) => aj3(i)), comOp(opDeb(), (l, i) => aj3(i))];
    rs.forEach(r => { if (r.ok) assert.ok(!IS_TAGS.test(r.xml)); });
    assert.ok(rs[0].ok);
    // produto com IS cadastrado sem valores: so os codigos; sem o IS no produto, nada
    assert.ok(IS_TAGS.test(gerar(empIs()).r.xml));
});
// ---------- 3c4: composição do Simples (gTribSN) ----------
const SN_V = { tribSN: { pIBSSN: '7,5', vIBSSN: '12,34', pCBSSN: '0,1234', vCBSSN: '5' } };
const SN_TAGS = /gTribSN|vIBSSN|vCBSSN/;

test('gTribSN: item com IBS e CBS', async () => {
    const x = await okNovo(SN_V);
    assert.ok(x.includes('</gCBS></gIBSCBS><gTribSN><gIBSSN><pIBSSN>7.5000</pIBSSN><vIBSSN>12.34</vIBSSN></gIBSSN><gCBSSN><pCBSSN>0.1234</pCBSSN><vCBSSN>5.00</vCBSSN></gCBSSN></gTribSN></IBSCBS>'), x);
});

test('gTribSN: só a CBS', async () => {
    const x = await okNovo({ tribSN: { pCBSSN: '1', vCBSSN: '0' } });
    assert.ok(x.includes('<gTribSN><gCBSSN><pCBSSN>1.0000</pCBSSN><vCBSSN>0.00</vCBSSN></gCBSSN></gTribSN>'), x);
    assert.ok(!x.includes('gIBSSN'));
});

test('gTribSN: item 410 sem gIBSCBS', async () => {
    const e = emp3c1('410', '410003');
    const x = await okNovo({ tribSN: { pCBSSN: '1', vCBSSN: '2' } }, e);
    assert.ok(!x.includes('<gIBSCBS>'));
    assert.ok(/<cClassTrib>410003<\/cClassTrib>(<indDoacao>1<\/indDoacao>)?<gTribSN><gCBSSN>/.test(x), x);
});

test('gTribSN: antes do gEstornoCred', async () => {
    const e = emp3c1('410', '410030');
    const x = await okNovo({ estorno: { vIBS: '1', vCBS: '2' }, tribSN: { pCBSSN: '1', vCBSSN: '2' } }, e);
    assert.ok(x.includes('</gTribSN><gEstornoCred>'), x);
});

test('IBSCBSTot: gTribSN soma dos itens', async () => {
    const e = emp000();
    const [k1, k2] = chavesDeLinha(e);
    const g = gerar(e, { ibsItem: { [k1]: { tribSN: { pIBSSN: '1', vIBSSN: '1,10', pCBSSN: '2', vCBSSN: '2,20' } }, [k2]: { tribSN: { pCBSSN: '3', vCBSSN: '4' } } } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    const p = partesDoXml(g.r.xml);
    assert.ok(p.ibs.endsWith('</gCBS><gTribSN><vIBSSN>1.10</vIBSSN><vCBSSN>6.20</vCBSSN></gTribSN></IBSCBSTot>'), p.ibs);
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
    await noXsd(g.r.xml, g.r.chave);
});

test('conferirTotais: vCBSSN adulterado devolve vCBSSN', async () => {
    const e = emp000();
    const g = gerar(e, { ibsItem: paraTodas(e, SN_V) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    const p = partesDoXml(g.r.xml);
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs.replace(/<vCBSSN>[^<]*<\/vCBSSN>/, '<vCBSSN>99.00</vCBSSN>')), 'vCBSSN');
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs.replace(/<vIBSSN>[^<]*<\/vIBSSN>/, '<vIBSSN>99.00</vIBSSN>')), 'vIBSSN');
});

test('Simples sem a opção com gTribSN', () => {
    const e = empresa('simples', base({ cativ_sn: '01' }));
    const g = gNovo(SN_V, e);
    assert.strictEqual(g.r.ok, false);
    assert.ok(g.montagem.bloqueios.includes(MSG_SEM_GERA_X(1)) || g.r.erros.includes(MSG_SEM_GERA_X(1)), JSON.stringify(g.montagem.bloqueios) + JSON.stringify(g.r.erros));
    assert.ok(!g.r.xml);
});

test('sem gTribSN nenhuma tag nova', () => {
    const g = gerar(emp000());
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(!SN_TAGS.test(g.r.xml));
    const p = partesDoXml(g.r.xml);
    assert.ok(p.ibs.endsWith('</gCBS></IBSCBSTot>'), p.ibs);
});

// ---------- 3c4 Task 4: ISUFEmit, identificação adicional, cCIBObra e contranota ----------
const CPF4 = '52998224725', CNPJ4 = '11222333000181';
const emitDe4 = x => x.slice(x.indexOf('<emit>'), x.indexOf('</emit>') + 7);
const destDe4 = x => x.slice(x.indexOf('<dest>'), x.indexOf('</dest>') + 7);
const empTrib4 = (regime, trib) => { const e = empresa(regime, regime === 'normal' ? normal3c1() : base()); return Object.assign({}, e, { nfe: Object.assign({}, e.nfe, { trib: Object.assign({}, e.nfe.trib, trib) }) }); };
const g4 = (emp, op, extra) => gerar(emp, Object.assign({ operacao: op }, op.tpNF === '0' ? { cfops: Object.fromEntries(chavesDeLinha(emp, { operacao: op }).map(k => [k, '1202'])) } : {}, extra));

test('emit: ISUFEmit logo depois do tpRegimeIBSCBS', async () => {
    const a = g4(empTrib4('normal', { tp_regime_ibscbs: '2', isuf_emit: '12.345.678-9' }), opVenda());
    assert.strictEqual(a.r.ok, true, JSON.stringify(a.r.erros));
    assert.ok(a.r.xml.includes('<tpRegimeIBSCBS>2</tpRegimeIBSCBS><ISUFEmit>123456789</ISUFEmit></emit>'), emitDe4(a.r.xml));
    await noXsd(a.r.xml, a.r.chave);
    const b = g4(empTrib4('simples', { isuf_emit: '12345678' }), opVenda());
    assert.strictEqual(b.r.ok, true, JSON.stringify(b.r.erros));
    assert.ok(b.r.xml.includes('<CRT>1</CRT><ISUFEmit>12345678</ISUFEmit></emit>'), emitDe4(b.r.xml));
    await noXsd(b.r.xml, b.r.chave);
});

test('emit: gIdentificacaoAdicional CPF e CNPJ', async () => {
    for (const [v, tag] of [[CPF4, 'CPFAdicional'], [CNPJ4, 'CNPJAdicional']]) {
        const g = g4(empTrib4('simples', { id_adicional: v }), opVenda());
        assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
        assert.ok(g.r.xml.includes('<CRT>1</CRT><gIdentificacaoAdicional><' + tag + '>' + v + '</' + tag + '></gIdentificacaoAdicional></emit>'), emitDe4(g.r.xml));
        await noXsd(g.r.xml, g.r.chave);
    }
});

test('emit: gContranotaPR por último', async () => {
    const op = opDevol({ cIndOpCN: '3' });
    const a = g4(empTrib4('simples', {}), op);
    assert.strictEqual(a.r.ok, true, JSON.stringify(a.r.erros) + JSON.stringify(a.montagem.bloqueios));
    assert.ok(a.r.xml.includes('<CRT>1</CRT><gContranotaPR><cIndOpCN>3</cIndOpCN></gContranotaPR></emit>'), emitDe4(a.r.xml));
    await noXsd(a.r.xml, a.r.chave);
    const b = g4(empTrib4('simples', { tp_regime_ibscbs: '1', isuf_emit: '123456789', id_adicional: CNPJ4 }), op);
    assert.strictEqual(b.r.ok, true, JSON.stringify(b.r.erros) + JSON.stringify(b.montagem.bloqueios));
    assert.ok(b.r.xml.includes('<tpRegimeIBSCBS>1</tpRegimeIBSCBS><ISUFEmit>123456789</ISUFEmit><gIdentificacaoAdicional><CNPJAdicional>' + CNPJ4 + '</CNPJAdicional></gIdentificacaoAdicional><gContranotaPR><cIndOpCN>3</cIndOpCN></gContranotaPR></emit>'), emitDe4(b.r.xml));
    await noXsd(b.r.xml, b.r.chave);
});

test('dest: cCIBObra depois do email e antes da identificação adicional', async () => {
    const d = Object.assign({}, DEST, { email: 'a@b.com' });
    const g = g4(empTrib4('simples', {}), opVenda({ dest: { cCIBObra: 'ABC123456789', idAdicional: CPF4 } }), { destinatario: d });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(destDe4(g.r.xml).includes('<email>a@b.com</email><cCIBObra>ABC123456789</cCIBObra><gIdentificacaoAdicional><CPFAdicional>' + CPF4 + '</CPFAdicional></gIdentificacaoAdicional></dest>'), destDe4(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
});

test('dest: sem email o cCIBObra sai depois do indIEDest', async () => {
    const g = g4(empTrib4('simples', {}), opVenda({ dest: { cCIBObra: 'ABC123456789', idAdicional: CNPJ4 } }));
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(/<indIEDest>9<\/indIEDest><cCIBObra>ABC123456789<\/cCIBObra><gIdentificacaoAdicional><CNPJAdicional>/.test(destDe4(g.r.xml)), destDe4(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
});

test('3c4 tudo junto: ISUFEmit, identificação, cCIBObra, contranota', async () => {
    const g = g4(empTrib4('simples', { isuf_emit: '12345678', id_adicional: CPF4 }), opDevol({ cIndOpCN: '5', dest: { cCIBObra: '123456789012', idAdicional: CNPJ4 } }));
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    ['<ISUFEmit>12345678</ISUFEmit>', '<CPFAdicional>' + CPF4 + '</CPFAdicional>', '<cIndOpCN>5</cIndOpCN>', '<cCIBObra>123456789012</cCIBObra>', '<CNPJAdicional>' + CNPJ4 + '</CNPJAdicional>'].forEach(s => assert.ok(g.r.xml.includes(s), s));
    const p = partesDoXml(g.r.xml);
    assert.strictEqual(X.conferirTotais(p.dets, p.icms, p.ibs), '');
    await noXsd(g.r.xml, g.r.chave);
});

test('3c4 erros: contranota com tpNF 1, ISUFEmit inválido, cCIBObra de 11 caracteres', () => {
    const g = g4(empTrib4('simples', { isuf_emit: '1234567' }), opVenda({ cIndOpCN: '3', dest: { cCIBObra: '12345678901', idAdicional: '' } }));
    assert.strictEqual(g.r.ok, false);
    assert.ok(!g.r.xml);
    [ 'Operação: contranota de produtor rural só vale em nota de entrada (tipo 0)',
      'Destinatário: o código do CIB-Obras ou número do CNO (cCIBObra) deve ter exatamente 12 caracteres.',
      'Configuração tributária: a inscrição do emitente na Suframa (ISUFEmit) deve ter 8 ou 9 dígitos.' ].forEach(m => assert.ok(g.r.erros.includes(m), m + ' em ' + JSON.stringify(g.r.erros)));
});

test('3c4 sem os campos novos nenhuma tag nova', () => {
    const ops = [opVenda(), opDevol(), opVenda({ finNFe: '2', nfref: [{ tipo: 'refNFe', chave: CH }] }), opVenda({ finNFe: '3', nfref: [{ tipo: 'refNFe', chave: CH }] }), opCred(), opDeb()];
    ops.forEach(op => {
        const r = comOp(op, (l, i) => (op.finNFe === '4' ? { cfop: '1202' } : {}));
        if (!r.ok) return;
        assert.ok(!/ISUFEmit|gIdentificacaoAdicional|gContranotaPR|cCIBObra/.test(r.xml), op.finNFe);
    });
    assert.ok(!/ISUFEmit|gIdentificacaoAdicional|gContranotaPR|cCIBObra/.test(g4(empTrib4('normal', {}), opVenda()).r.xml));
});

// ---------- 4a: pagamento com varias formas, cartao e troco ----------
const CNPJ_P = '11222333000181', CNPJ_Q = '11444777000161';
const centavosDe = x => Number(val(x, 'vNF').replace('.', ''));
const reaisDe = c => Math.floor(c / 100) + ',' + String(c % 100).padStart(2, '0');
const pagDe = xml => xml.slice(xml.indexOf('<pag>'), xml.indexOf('</pag>') + 6);

test('pagamento: formato antigo igual ao de antes', async () => {
    const emp = empresa('simples', base());
    const g = gerar(emp, { pagamento: { tPag: '17', indPag: '0' } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(pagDe(g.r.xml), '<pag><detPag><indPag>0</indPag><tPag>17</tPag><vPag>' + val(g.r.xml, 'vNF') + '</vPag></detPag></pag>');
    assert.ok(!/vTroco/.test(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
    // o formato novo com uma linha e o mesmo XML
    const n = gerar(emp, { pagamento: { linhas: [{ tPag: '17', indPag: '0' }] } });
    assert.strictEqual(n.r.xml, g.r.xml);
});

test('pagamento: duas formas PIX e cartao', async () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const a = Math.floor(vNF / 2), b = vNF - a;
    const g = gerar(emp, { pagamento: { linhas: [{ tPag: '17', vPag: reaisDe(a) }, { tPag: '03', vPag: reaisDe(b), card: { tpIntegra: '2', tBand: '06' } }] } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    const d = (c, v) => '<tPag>' + c + '</tPag><vPag>' + (Math.floor(v / 100) + '.' + String(v % 100).padStart(2, '0')) + '</vPag>';
    assert.strictEqual(pagDe(g.r.xml), '<pag><detPag>' + d('17', a) + '</detPag><detPag>' + d('03', b) + '<card><tpIntegra>2</tpIntegra><tBand>06</tBand></card></detPag></pag>');
    await noXsd(g.r.xml, g.r.chave);
});

test('pagamento: todos os campos opcionais na ordem do XSD', async () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const g = gerar(emp, { pagamento: { vTroco: '2,50', linhas: [{ indPag: '1', tPag: '03', vPag: reaisDe(vNF + 250), dPag: '2026-12-16', CNPJPag: '11.222.333/0001-81', UFPag: 'sp',
        card: { tpIntegra: '1', CNPJ: CNPJ_Q, tBand: '06', cAut: 'AUT123', CNPJReceb: CNPJ_P, idTermPag: 'T-01' } }] } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(pagDe(g.r.xml), '<pag><detPag><indPag>1</indPag><tPag>03</tPag><vPag>' + (Math.floor((vNF + 250) / 100) + '.' + String((vNF + 250) % 100).padStart(2, '0')) + '</vPag><dPag>2026-12-16</dPag>'
        + '<CNPJPag>' + CNPJ_P + '</CNPJPag><UFPag>SP</UFPag><card><tpIntegra>1</tpIntegra><CNPJ>' + CNPJ_Q + '</CNPJ><tBand>06</tBand><cAut>AUT123</cAut><CNPJReceb>' + CNPJ_P + '</CNPJReceb><idTermPag>T-01</idTermPag></card></detPag>'
        + '<vTroco>2.50</vTroco></pag>');
    await noXsd(g.r.xml, g.r.chave);
});

test('pagamento: troco', async () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const g = gerar(emp, { pagamento: { vTroco: '5,00', linhas: [{ tPag: '01', vPag: reaisDe(vNF + 500) }] } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<vTroco>5.00</vTroco></pag>'));
    await noXsd(g.r.xml, g.r.chave);
    const z = gerar(emp, { pagamento: { vTroco: '0,00', linhas: [{ tPag: '01', vPag: reaisDe(vNF) }] } });
    assert.strictEqual(z.r.ok, true, JSON.stringify(z.r.erros));
    assert.ok(z.r.xml.includes('<vTroco>0.00</vTroco></pag>'));
    await noXsd(z.r.xml, z.r.chave);
});

test('pagamento: formas 20 a 24 e 91 liberadas', async () => {
    const emp = empresa('simples', base());
    for (const c of ['20', '21', '22', '23', '24', '91']) {
        const g = gerar(emp, { pagamento: { tPag: c } });
        assert.strictEqual(g.r.ok, true, c + JSON.stringify(g.r.erros));
        assert.ok(pagDe(g.r.xml).includes('<tPag>' + c + '</tPag><vPag>' + (c === '91' ? '0.00' : val(g.r.xml, 'vNF')) + '</vPag>'), c);
        await noXsd(g.r.xml, g.r.chave);
    }
    const o = gerar(emp, { pagamento: { tPag: '99', xPag: 'Permuta' } });
    assert.ok(pagDe(o.r.xml).includes('<tPag>99</tPag><xPag>Permuta</xPag>'));
    await noXsd(o.r.xml, o.r.chave);
});

test('pagamento: erros de totais e de linha chegam em erros sem XML', () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const falha = (pagamento, msg) => { const r = gerar(emp, { pagamento }).r; assert.strictEqual(r.ok, false); assert.ok(!r.xml); assert.ok(r.erros.includes(msg), msg + ' em ' + JSON.stringify(r.erros)); };
    falha({ linhas: [{ tPag: '01', vPag: reaisDe(vNF - 100) }] }, 'Pagamento: a soma das formas de pagamento (R$ ' + reaisDe(vNF - 100) + ') é menor que o total da nota (R$ ' + reaisDe(vNF) + ') (rejeição 865).');
    falha({ linhas: [{ tPag: '01', vPag: reaisDe(vNF + 100) }] }, 'Pagamento: a soma das formas de pagamento (R$ ' + reaisDe(vNF + 100) + ') passa do total da nota (R$ ' + reaisDe(vNF) + '); informe o troco (rejeição 866).');
    falha({ vTroco: '2,00', linhas: [{ tPag: '01', vPag: reaisDe(vNF + 100) }] }, 'Pagamento: o troco deve ser R$ 1,00, a soma das formas menos o total da nota (rejeição 869).');
    falha({ linhas: [{ tPag: '01', card: { tpIntegra: '2' } }] }, 'Forma de pagamento: esta forma de pagamento não aceita os dados do cartão; apague-os (rejeição 963).');
});

test('pagamento: finalidade 4 e 3 so com a forma 90 (871)', () => {
    const M = 'Forma de pagamento: em nota de ajuste ou de devolução a forma de pagamento deve ser 90 - Sem pagamento (rejeição 871).';
    const r = comOp(opDevol(), () => ({ cfop: '1202' }), { uma: true, arg: { pagamento: { tPag: '01' } } });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes(M), JSON.stringify(r.erros));
    const ok = comOp(opDevol(), () => ({ cfop: '1202' }), { uma: true });
    assert.strictEqual(ok.ok, true, JSON.stringify(ok.erros));
    assert.ok(pagDe(ok.xml).includes('<tPag>90</tPag><vPag>0.00</vPag>'));
});

test('pagamento: sem pagamento novo nenhuma tag nova', () => {
    const ops = [opVenda(), opDevol(), opVenda({ finNFe: '2', nfref: [{ tipo: 'refNFe', chave: CH }] }), opVenda({ finNFe: '3', nfref: [{ tipo: 'refNFe', chave: CH }] }), opCred(), opDeb()];
    let n = 0;
    ops.forEach(op => {
        const r = comOp(op, (l, i) => (op.finNFe === '4' ? { cfop: '1202' } : aj3(i)));
        assert.strictEqual(r.ok, true, op.finNFe + JSON.stringify(r.erros));
        n++;
        assert.ok(!/<dPag>|<CNPJPag>|<card>|<vTroco>|<cobr>/.test(r.xml), op.finNFe);
    });
    assert.strictEqual(n, 6);
});

// ---------- 4a: cobranca (fatura e duplicatas) ----------
const CB = require('../js/nota-cobranca-core.js');
const cobrDe = xml => xml.slice(xml.indexOf('<cobr>'), xml.indexOf('</cobr>') + 7);
const ptPonto = c => Math.floor(c / 100) + '.' + String(c % 100).padStart(2, '0');

test('cobr: fatura e duas duplicatas entre transp e pag', async () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const a = Math.floor(vNF / 2), b = vNF - a;
    const g = gerar(emp, { cobranca: { fat: { nFat: '123', vOrig: reaisDe(vNF), vLiq: reaisDe(vNF) }, dup: [{ nDup: '001', dVenc: '2026-12-20', vDup: reaisDe(a) }, { nDup: '002', dVenc: '2027-01-20', vDup: reaisDe(b) }] } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(cobrDe(g.r.xml), '<cobr><fat><nFat>123</nFat><vOrig>' + ptPonto(vNF) + '</vOrig><vLiq>' + ptPonto(vNF) + '</vLiq></fat>'
        + '<dup><nDup>001</nDup><dVenc>2026-12-20</dVenc><vDup>' + ptPonto(a) + '</vDup></dup><dup><nDup>002</nDup><dVenc>2027-01-20</dVenc><vDup>' + ptPonto(b) + '</vDup></dup></cobr>');
    assert.ok(g.r.xml.includes('</transp><cobr><fat>'));
    assert.ok(g.r.xml.includes('</dup></cobr><pag>'));
    await noXsd(g.r.xml, g.r.chave);
});

test('cobr: só a fatura com desconto', async () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const g = gerar(emp, { cobranca: { fat: { nFat: 'F-1', vOrig: reaisDe(vNF + 100), vDesc: '1,00', vLiq: reaisDe(vNF) } } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(cobrDe(g.r.xml), '<cobr><fat><nFat>F-1</nFat><vOrig>' + ptPonto(vNF + 100) + '</vOrig><vDesc>1.00</vDesc><vLiq>' + ptPonto(vNF) + '</vLiq></fat></cobr>');
    await noXsd(g.r.xml, g.r.chave);
});

test('cobr: 120 duplicatas', async () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const parte = Math.floor(vNF / 120), resto = vNF - parte * 120;
    const dup = Array.from({ length: 120 }, (_, i) => ({ nDup: String(i + 1).padStart(3, '0'), dVenc: '2027-01-20', vDup: reaisDe(i === 119 ? parte + resto : parte) }));
    const g = gerar(emp, { cobranca: { fat: { nFat: '9', vOrig: reaisDe(vNF), vLiq: reaisDe(vNF) }, dup } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual((g.r.xml.match(/<dup>/g) || []).length, 120);
    await noXsd(g.r.xml, g.r.chave);
});

test('cobr: erros chegam em erros sem XML', () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const falha = (cobranca, msg) => { const r = gerar(emp, { cobranca }).r; assert.strictEqual(r.ok, false); assert.ok(!r.xml); assert.ok(r.erros.includes(msg), msg + ' em ' + JSON.stringify(r.erros)); };
    const f = { nFat: '1', vOrig: reaisDe(vNF), vLiq: reaisDe(vNF) };
    falha({ fat: f, dup: [{ nDup: '001', dVenc: '2026-12-20', vDup: reaisDe(vNF - 100) }] }, 'Cobrança: a soma das duplicatas (R$ ' + reaisDe(vNF - 100) + ') deve ser igual ao valor líquido da fatura (R$ ' + reaisDe(vNF) + ') (rejeição 851).');
    falha({ fat: f, dup: [{ nDup: '002', dVenc: '2026-12-20', vDup: reaisDe(vNF) }] }, 'Cobrança: duplicata 1: o número deve ser 001; use 3 algarismos em sequência: 001, 002, 003... (rejeição 852).');
    falha({ dup: [{ nDup: '001', dVenc: '2026-12-20', vDup: reaisDe(vNF) }] }, 'Cobrança: informe o número, o valor original e o valor líquido da fatura (rejeição 905).');
    falha({ fat: f, dup: [{ nDup: '001', dVenc: '2026-12-16', vDup: reaisDe(vNF) }] }, 'Cobrança: duplicata 1: o vencimento não pode ser antes da emissão da nota (rejeição 900).');
});

test('cobr: vazia não gera tag', () => {
    const emp = empresa('simples', base());
    const ref = gerar(emp).r.xml;
    [undefined, null, 'x', 5, [], {}, { fat: {}, dup: [] }, { fat: { nFat: '', vOrig: '', vDesc: '', vLiq: '' }, dup: [{ nDup: '', dVenc: '', vDup: '' }] }].forEach(c => {
        const r = gerar(emp, { cobranca: c }).r;
        assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
        assert.strictEqual(r.xml, ref);
    });
});

test('sem cobrança nenhuma tag nova', () => {
    const ops = [opVenda(), opDevol(), opVenda({ finNFe: '2', nfref: [{ tipo: 'refNFe', chave: CH }] }), opVenda({ finNFe: '3', nfref: [{ tipo: 'refNFe', chave: CH }] }), opCred(), opDeb()];
    let n = 0;
    ops.forEach(op => {
        const r = comOp(op, (l, i) => (op.finNFe === '4' ? { cfop: '1202' } : aj3(i)));
        assert.strictEqual(r.ok, true, op.finNFe + JSON.stringify(r.erros));
        n++;
        assert.ok(!/<cobr>|<fat>|<dup>/.test(r.xml), op.finNFe);
    });
    assert.strictEqual(n, 6);
});

test('cobr: parcelas do Financeiro de ponta a ponta com nFat digitado', async () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const a = Math.floor(vNF / 2), b = vNF - a;
    const contas = [
        { pedido_id: 7, status: 'Pendente', valor: b / 100, data_vencimento: '2027-01-20' },
        { pedido_id: 7, status: 'Pago', valor: 10, data_vencimento: '2026-12-10' },
        { pedido_id: 7, status: 'Pendente', valor: a / 100, data_vencimento: '2026-12-20' }
    ];
    const r = CB.dosFinanceiro(contas, 7);
    assert.strictEqual(r.qtd, 2);
    r.cobranca.fat.vOrig = r.cobranca.fat.vLiq = reaisDe(vNF);   // a soma das parcelas em aberto cobre a nota neste caso
    assert.strictEqual(r.cobranca.fat.vOrig, CB.dosFinanceiro(contas, 7).cobranca.fat.vLiq);
    r.cobranca.fat.nFat = '777';
    const g = gerar(emp, { cobranca: r.cobranca });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(cobrDe(g.r.xml).startsWith('<cobr><fat><nFat>777</nFat>'));
    assert.ok(cobrDe(g.r.xml).includes('<dup><nDup>001</nDup><dVenc>2026-12-20</dVenc><vDup>' + ptPonto(a) + '</vDup></dup><dup><nDup>002</nDup>'));
    await noXsd(g.r.xml, g.r.chave);
    // sem digitar o numero da fatura: 905
    const s = CB.dosFinanceiro(contas, 7);
    const e = gerar(emp, { cobranca: s.cobranca }).r;
    assert.strictEqual(e.ok, false);
    assert.ok(e.erros.includes('Cobrança: informe o número, o valor original e o valor líquido da fatura (rejeição 905).'));
});

// ---------- CNPJ alfanumerico (Receita, jul/2026): letras chegam intactas ao XML; CNPJ so de numeros segue igual ----------
const ALFA = '12ABC34501DE35', ALFA2 = '1345C3A5000106';
const ALFA_DIGITADO = '12.abc.345/01de-35';

test('CNPJ alfanumérico: destinatário CNPJ', async () => {
    const dest = Object.assign({}, DEST, { doc: ALFA_DIGITADO });
    const g = gerar(empresa('simples', base()), { destinatario: dest, operacao: opVenda() });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<dest><CNPJ>' + ALFA + '</CNPJ><xNome>'), destDe4(g.r.xml));
    assert.ok(!g.r.xml.includes('<CPF>'));
    await noXsd(g.r.xml, g.r.chave);
    const ruim = gerar(empresa('simples', base()), { destinatario: Object.assign({}, DEST, { doc: '12ABC34501DE36' }), operacao: opVenda() });
    assert.strictEqual(ruim.r.ok, false);
    assert.ok(ruim.r.erros.some(e => /CPF\/CNPJ inválido/.test(e)), JSON.stringify(ruim.r.erros));
});

test('CNPJ alfanumérico: refNF', async () => {
    const r = comOp(opVenda({ nfref: [{ tipo: 'refNF', cUF: '35', aamm: '2611', cnpj: ALFA_DIGITADO, mod: '01', serie: '1', nNF: '55' }] }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<NFref><refNF><cUF>35</cUF><AAMM>2611</AAMM><CNPJ>' + ALFA + '</CNPJ><mod>01</mod>'));
    await noXsd(r.xml, r.chave);
});

test('CNPJ alfanumérico: infIntermed', async () => {
    const r = comOp(opVenda({ indPres: '2', indIntermed: '1', intermed: { cnpj: ALFA2.toLowerCase(), id: 'LOJA-01' } }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<infIntermed><CNPJ>' + ALFA2 + '</CNPJ><idCadIntTran>LOJA-01</idCadIntTran></infIntermed>'));
    await noXsd(r.xml, r.chave);
});

test('CNPJ alfanumérico: CNPJAdicional', async () => {
    const g = g4(empTrib4('simples', { id_adicional: ALFA_DIGITADO }), opVenda());
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<gIdentificacaoAdicional><CNPJAdicional>' + ALFA + '</CNPJAdicional></gIdentificacaoAdicional></emit>'), emitDe4(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
    const d = g4(empTrib4('simples', {}), opVenda({ dest: { cCIBObra: '', idAdicional: ALFA2 } }));
    assert.strictEqual(d.r.ok, true, JSON.stringify(d.r.erros));
    assert.ok(d.r.xml.includes('<CNPJAdicional>' + ALFA2 + '</CNPJAdicional>'));
    await noXsd(d.r.xml, d.r.chave);
});

test('CNPJ alfanumérico: CNPJPag e card (CNPJ, CNPJReceb)', async () => {
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const g = gerar(emp, { pagamento: { linhas: [{ tPag: '03', vPag: reaisDe(vNF), CNPJPag: ALFA_DIGITADO, UFPag: 'sp',
        card: { tpIntegra: '1', CNPJ: ALFA2, tBand: '06', cAut: 'AUT123', CNPJReceb: ALFA } }] } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(pagDe(g.r.xml).includes('<CNPJPag>' + ALFA + '</CNPJPag><UFPag>SP</UFPag><card><tpIntegra>1</tpIntegra><CNPJ>' + ALFA2 + '</CNPJ><tBand>06</tBand><cAut>AUT123</cAut><CNPJReceb>' + ALFA + '</CNPJReceb></card>'), pagDe(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
});

test('CNPJ alfanumérico: emitente e chave com letras', async () => {
    const emp = empresa('simples', base(), { cnpj: ALFA });
    const g = gerar(emp);
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(g.r.chave.slice(6, 20), ALFA);
    assert.match(g.r.chave, /^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$/);
    assert.strictEqual(g.r.chave, X.chave({ cUF: '35', aamm: '2612', cnpj: ALFA, mod: 55, serie: 1, nNF: 12, tpEmis: 1, cNF: '40123456' }));
    assert.ok(g.r.xml.includes('<infNFe Id="NFe' + g.r.chave + '" versao="4.00">'));
    assert.ok(g.r.xml.includes('<emit><CNPJ>' + ALFA + '</CNPJ>'));
    assert.strictEqual(val(g.r.xml, 'cDV'), g.r.chave[43]);
    await noXsd(g.r.xml, g.r.chave);
});

test('CNPJ só números: XML idêntico', () => {
    const crypto = require('node:crypto');
    const emp = empresa('simples', base());
    const vNF = centavosDe(gerar(emp).r.xml);
    const dest = Object.assign({}, DEST, { doc: '11.444.777/0001-61' });
    const op = opVenda({ indPres: '2', indIntermed: '1', intermed: { cnpj: '11.222.333/0001-81', id: 'LOJA-01' },
        nfref: [{ tipo: 'refNF', cUF: '35', aamm: '2611', cnpj: '11.444.777/0001-61', mod: '01', serie: '1', nNF: '55' },
            { tipo: 'refNFP', cUF: '35', aamm: '2611', cnpj: '11222333000181', ie: 'ISENTO', mod: '04', serie: '0', nNF: '9' }],
        dest: { cCIBObra: '', idAdicional: '11.444.777/0001-61' } });
    const e2 = empTrib4('simples', { id_adicional: '11.222.333/0001-81' });
    const g = gerar(e2, { destinatario: dest, operacao: op, pagamento: { linhas: [{ tPag: '03', vPag: reaisDe(centavosDe(gerar(e2).r.xml)), CNPJPag: '11.222.333/0001-81', UFPag: 'SP',
        card: { tpIntegra: '1', CNPJ: '11444777000161', tBand: '06', cAut: 'AUT123', CNPJReceb: '11222333000181' } }] } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<dest><CNPJ>11444777000161</CNPJ>'));
    // hash do XML gerado com o codigo de ANTES do CNPJ alfanumerico
    assert.strictEqual(crypto.createHash('sha256').update(g.r.xml).digest('hex'), '4ce190995f6289f07d616e1f281be798957a8892fb365d96c302500cd5e1bb3e');
});

test('CNPJ do emitente: so maiuscula ASCII (ß nao vira SS e passa como CNPJ)', () => {
    const emp = empresa('simples', base(), { cnpj: 'ßABC34501DE35' });   // Unicode toUpperCase() daria SSABC34501DE35 (14 caracteres, formato valido)
    const g = gerar(emp);
    assert.strictEqual(g.r.ok, false);
    assert.ok(g.r.erros.includes('CNPJ do emitente inválido.'), JSON.stringify(g.r.erros));
    assert.throws(() => X.chave({ cUF: '35', aamm: '2612', cnpj: 'ßABC34501DE35', mod: 55, serie: 1, nNF: 1, tpEmis: 1, cNF: '12345678' }));
});

// ---------- NF-e 4b: transp completo, validacao cruzada com a operacao e totais ----------
const crypto = require('node:crypto');
const NT4 = require('../js/nota-transporte-core.js');
const FRETE_COMPLETO = {
    modFrete: '1',
    transporta: { doc: '12abc34501de35', xNome: 'Transportes Rápidos Ltda', IE: 'isento', xEnder: 'Rua do Frete, 10', xMun: 'São Paulo', UF: 'sp' },
    retTransp: { vServ: '100,00', vBCRet: '100,00', pICMSRet: '12', vICMSRet: '12,00', CFOP: '5353', cMunFG: '3550308' },
    veiculo: { placa: 'abc-1d23', UF: 'sp', RNTC: '12345678' },
    reboques: [{ placa: 'DEF1234', UF: 'SP' }, { placa: 'GHI5J67', UF: 'RJ', RNTC: 'R2' }],
    volumes: [{ qVol: '3', esp: 'Caixa', marca: 'SCTech', nVol: '1-3', pesoL: '10,5', pesoB: '12', lacres: ['L001', 'L002'] }, { qVol: '1', esp: 'Rolo', pesoB: '2,250', lacres: ['L003'] }]
};
const PED3 = Object.assign({}, PEDIDO, { ambientes: [amb('Sala', 1000), amb('Quarto', 3000), amb('Copa', 777)] });
// nota inteira com o frete do teste e as despesas do cabecalho rateadas (centavos), como o envio faz
function gerarT(frete, despesas, op) {
    const emp = empresa('simples', base());
    const montagem = N.montar({ pedido: PED3, empresa: emp, destinatario: (op && op.dest) || DEST, despesas });
    return { montagem, r: X.montar({ montagem, destinatario: (op && op.dest) || DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH,
        ambiente: 'homologacao', pagamento: { tPag: '01' }, frete, versao: '1.0.0' }) };
}
const DEST_RJ = Object.assign({}, DEST, { uf: 'RJ', ibge: '3304557' });
const centDe = s => Number(s.replace('.', ''));
const FRETE_TOT = { vFrete: 100001, vSeg: 33333, vOutro: 1 };

test('transp só modFrete: XML idêntico ao de antes (sha256 fixado antes da mudança)', () => {
    const sha = x => crypto.createHash('sha256').update(x).digest('hex');
    const r = gerar(empresa('simples', base())).r;
    assert.strictEqual(sha(r.xml), 'd162f2d583c1349491aa3e9d5efe20bce6c0d4719bda66143e5b079544d81b3b');
    assert.ok(r.xml.includes('<transp><modFrete>9</modFrete></transp>'));
    assert.ok(!('avisos' in r));
});

test('transp: frete e modFrete antigo continuam emitindo só modFrete', async () => {
    const a = gerar(empresa('simples', base()), { frete: { modFrete: '0' } }).r;
    assert.strictEqual(a.ok, true, JSON.stringify(a.erros));
    assert.ok(a.xml.includes('<transp><modFrete>0</modFrete></transp>'));
    await noXsd(a.xml, a.chave);
    const b = gerar(empresa('simples', base()), { frete: undefined }).r;
    assert.ok(b.xml.includes('<transp><modFrete>9</modFrete></transp>'));
    const c = gerarT({ modFrete: '2', transporta: { xNome: '' } }).r;   // objeto antigo sem transporta de verdade
    assert.ok(c.xml.includes('<transp><modFrete>2</modFrete></transp>'));
});

test('transp: nota completa no XSD, com frete rateado e totais conferidos (535/536/604/610)', async () => {
    const { r } = gerarT(FRETE_COMPLETO, FRETE_TOT);
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    const tr = r.xml.slice(r.xml.indexOf('<transp>'), r.xml.indexOf('</transp>') + 9);
    assert.ok(tr.includes('<transporta><CNPJ>12ABC34501DE35</CNPJ><xNome>Transportes Rápidos Ltda</xNome><IE>ISENTO</IE>'));
    assert.ok(tr.includes('<retTransp><vServ>100.00</vServ><vBCRet>100.00</vBCRet><pICMSRet>12</pICMSRet><vICMSRet>12.00</vICMSRet><CFOP>5353</CFOP><cMunFG>3550308</cMunFG></retTransp>'));
    assert.ok(tr.includes('<veicTransp><placa>ABC1D23</placa><UF>SP</UF><RNTC>12345678</RNTC></veicTransp><reboque><placa>DEF1234</placa><UF>SP</UF></reboque><reboque><placa>GHI5J67</placa><UF>RJ</UF><RNTC>R2</RNTC></reboque>'));
    assert.ok(tr.includes('<vol><qVol>3</qVol><esp>Caixa</esp><marca>SCTech</marca><nVol>1-3</nVol><pesoL>10.500</pesoL><pesoB>12.000</pesoB><lacres><nLacre>L001</nLacre></lacres><lacres><nLacre>L002</nLacre></lacres></vol>'));
    assert.ok(tr.includes('<vol><qVol>1</qVol><esp>Rolo</esp><pesoB>2.250</pesoB><lacres><nLacre>L003</nLacre></lacres></vol>'));
    const dets = r.xml.split('<det ').slice(1);
    assert.strictEqual(dets.length, 3);
    const prod = d => d.slice(d.indexOf('<prod>'), d.indexOf('</prod>'));
    const soma = tg => dets.reduce((s, d) => s + centDe(val(prod(d), tg) || '0.00'), 0);
    const tot = r.xml.slice(r.xml.indexOf('<ICMSTot>'), r.xml.indexOf('</ICMSTot>'));
    assert.deepStrictEqual([soma('vFrete'), soma('vSeg'), soma('vOutro')], [100001, 33333, 1]);
    assert.strictEqual(centDe(val(tot, 'vFrete')), 100001);   // 535
    assert.strictEqual(centDe(val(tot, 'vSeg')), 33333);      // 536
    assert.strictEqual(centDe(val(tot, 'vOutro')), 1);        // 604
    // so o item que recebeu valor tem a tag: 1 centavo de outras despesas vai para um unico item
    assert.strictEqual(dets.filter(d => prod(d).includes('<vOutro>')).length, 1);
    assert.strictEqual(dets.filter(d => prod(d).includes('<vFrete>')).length, 3);
    // 610: vNF = vProd - vDesc - vICMSDeson + vST + vFCPST + vFrete + vSeg + vOutro + vII + vIPI + vIPIDevol (+ PISST/COFINSST)
    const c = tg => centDe(val(tot, tg) || '0.00');
    assert.strictEqual(c('vNF'), c('vProd') - c('vDesc') - c('vICMSDeson') + c('vST') + c('vFCPST') + c('vFrete') + c('vSeg') + c('vOutro') + c('vII') + c('vIPI') + c('vIPIDevol') + c('vPISST') + c('vCOFINSST'));
    assert.strictEqual(c('vNF'), c('vProd') - c('vDesc') + 100001 + 33333 + 1);
    await noXsd(r.xml, r.chave);
});

test('transp: vagão e balsa completos no XSD; vagão com veículo é recusado', async () => {
    const v = gerarT({ modFrete: '2', transporta: { doc: '52998224725', xNome: 'Ferrovia SA' }, vagao: 'VG-1234' }).r;
    assert.strictEqual(v.ok, true, JSON.stringify(v.erros));
    assert.ok(v.xml.includes('<transporta><CPF>52998224725</CPF><xNome>Ferrovia SA</xNome></transporta><vagao>VG-1234</vagao>'));
    await noXsd(v.xml, v.chave);
    const b = gerarT({ modFrete: '2', balsa: 'BALSA 7', volumes: [{ qVol: '2' }] }).r;
    assert.strictEqual(b.ok, true, JSON.stringify(b.erros));
    assert.ok(b.xml.includes('<balsa>BALSA 7</balsa><vol><qVol>2</qVol></vol>'));
    await noXsd(b.xml, b.chave);
    const e = gerarT({ modFrete: '2', vagao: 'VG-1', veiculo: { placa: 'ABC1234' } }).r;
    assert.strictEqual(e.ok, false);
    assert.ok(e.erros.includes('Transporte: informe só veículo (com reboques), ou vagão, ou balsa; não dois deles.'), JSON.stringify(e.erros));
});

test('transp: 845 e 868 cruzam com a modalidade e a operação', async () => {
    const e845 = gerarT({ modFrete: '9', transporta: { xNome: 'Alguém' } }).r;
    assert.strictEqual(e845.ok, false);
    assert.ok(e845.erros.some(m => m.includes('(rejeição 845)')), JSON.stringify(e845.erros));
    const inter = gerarT({ modFrete: '1', veiculo: { placa: 'ABC1234' } }, undefined, { dest: DEST_RJ }).r;
    assert.strictEqual(inter.ok, false);
    assert.ok(inter.erros.some(m => m.includes('(rejeição 868)')), JSON.stringify(inter.erros));
    const interReb = gerarT({ modFrete: '1', reboques: [{ placa: 'ABC1234' }] }, undefined, { dest: DEST_RJ }).r;
    assert.ok(interReb.erros.some(m => m.includes('(rejeição 868)')), JSON.stringify(interReb.erros));
    const interna = gerarT({ modFrete: '1', veiculo: { placa: 'ABC1234' } }).r;
    assert.strictEqual(interna.ok, true, JSON.stringify(interna.erros));
    await noXsd(interna.xml, interna.chave);
    // interestadual sem placa passa (so os campos de veiculo sao proibidos)
    const semPlaca = gerarT({ modFrete: '1', volumes: [{ qVol: '1' }] }, undefined, { dest: DEST_RJ }).r;
    assert.ok(!semPlaca.erros || !semPlaca.erros.some(m => m.includes('868')), JSON.stringify(semPlaca.erros));
});

test('transp: 846 e 848 comparam com o emitente e o destinatário da operação (saída) e rodam pelo caminho do XML', async () => {
    const EMIT = '11222333000181', OUTRO = '11444777000161';
    // modalidade 3: o emitente; filial (mesma raiz) vale
    const ok3 = gerarT({ modFrete: '3', transporta: { doc: EMIT, xNome: 'Próprio' } }).r;
    assert.strictEqual(ok3.ok, true, JSON.stringify(ok3.erros));
    await noXsd(ok3.xml, ok3.chave);
    const mau3 = gerarT({ modFrete: '3', transporta: { doc: OUTRO, xNome: 'Outro' } }).r;
    assert.strictEqual(mau3.ok, false);
    assert.ok(mau3.erros.some(m => m.includes('(rejeição 846)')), JSON.stringify(mau3.erros));
    assert.strictEqual(gerarT({ modFrete: '3', transporta: { xNome: 'Sem documento' } }).r.ok, true);
    // modalidade 4: o destinatario (CPF da DEST)
    const ok4 = gerarT({ modFrete: '4', transporta: { doc: '529.982.247-25' } }).r;
    assert.strictEqual(ok4.ok, true, JSON.stringify(ok4.erros));
    const mau4 = gerarT({ modFrete: '4', transporta: { doc: OUTRO } }).r;
    assert.ok(mau4.erros.some(m => m.includes('(rejeição 848)')), JSON.stringify(mau4.erros));
    // um CNPJ nunca casa com o CPF do destinatario, e o emitente nunca vale na 848
    assert.ok(gerarT({ modFrete: '4', transporta: { doc: EMIT } }).r.erros.some(m => m.includes('(rejeição 848)')));
});

test('transp: em nota de entrada a 846 compara com o destinatário e a 848 só avisa', async () => {
    const entrada = (frete, destinatario) => {
        const emp = empresa('simples', base());
        const d = destinatario || DEST;
        const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: d, operacao: opDevol() });
        montagem.linhas = montagem.linhas.map(l => { const n = Object.assign({}, l, { cfop: '1202' }); n.calculo = NCc.calcularItem({ linha: n, produto: n.produto, regime: 'simples', op: montagem.operacao, ufDest: 'SP', aliqIbs: TRIB }); return n; });
        return X.montar({ montagem, destinatario: d, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao', pagamento: { tPag: '90' }, frete, versao: '1.0.0', operacao: opDevol() });
    };
    // 846 na entrada: o remetente e o destinatario (CPF da DEST), nao o emitente
    const ok3 = entrada({ modFrete: '3', transporta: { doc: '52998224725' } });
    assert.strictEqual(ok3.ok, true, JSON.stringify(ok3.erros));
    await noXsd(ok3.xml, ok3.chave);
    const mau3 = entrada({ modFrete: '3', transporta: { doc: '11222333000181' } });
    assert.strictEqual(mau3.ok, false);
    assert.ok(mau3.erros.some(m => m.includes('(rejeição 846)')), JSON.stringify(mau3.erros));
    // 848 na entrada: nunca bloqueia; so o aviso
    const a4 = entrada({ modFrete: '4', transporta: { doc: '11444777000161' } });
    assert.strictEqual(a4.ok, true, JSON.stringify(a4.erros));
    assert.ok(Array.isArray(a4.avisos) && a4.avisos.some(m => m.includes('modalidade 4 em nota de entrada')), JSON.stringify(a4.avisos));
    await noXsd(a4.xml, a4.chave);
    // na saida a 848 bloqueia e nao ha aviso de entrada
    const s4 = gerarT({ modFrete: '4', transporta: { doc: '11444777000161' } }).r;
    assert.ok(s4.erros.some(m => m.includes('(rejeição 848)')));
    // avisos: modalidade 9 com frete
    const av = gerarT({ modFrete: '9' }, { vFrete: 500 }).r;
    assert.strictEqual(av.ok, true, JSON.stringify(av.erros));
    assert.ok(av.avisos.some(m => m.includes('modalidade 9')), JSON.stringify(av.avisos));
});

test('transp: retTransp com município inexistente (rejeição 288) e município real passa', () => {
    const rt = cMunFG => ({ modFrete: '1', retTransp: Object.assign({}, FRETE_COMPLETO.retTransp, { cMunFG }) });
    const mau = gerarT(rt('0000000')).r;
    assert.strictEqual(mau.ok, false);
    assert.ok(mau.erros.some(m => m.includes('(rejeição 288)') && m.includes('0000000')), JSON.stringify(mau.erros));
    assert.strictEqual(gerarT(rt('3550308')).r.ok, true);
    // formato errado: so a mensagem de formato do nucleo (7 algarismos), sem a da tabela
    const fmt = gerarT(rt('123')).r;
    assert.strictEqual(fmt.erros.filter(m => m.includes('288')).length, 1);
});

test('transp: erros do núcleo entram em erros e o total do cabeçalho tem de ser a soma dos itens (535/536/604)', () => {
    const r = gerarT({ modFrete: '1', veiculo: { placa: 'X' }, volumes: [{ qVol: 'abc' }] }).r;
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(m => m.startsWith('Transporte: veículo: a placa')), JSON.stringify(r.erros));
    assert.ok(r.erros.includes('Transporte: volume 1: a quantidade deve ter só algarismos (até 15).'));
    assert.ok(!r.erros.includes('Transporte: escolha a modalidade do frete.'));
    // modalidade invalida: so a mensagem de sempre
    const m = gerarT({ modFrete: '7' }).r;
    assert.deepStrictEqual(m.erros.filter(x => /modalidade|Frete:/.test(x)), ['Frete: escolha uma opção.']);
    // cabecalho informado, itens sem rateio
    const d = gerarT({ modFrete: '1', vFrete: '10,00', vSeg: '1,00' }).r;
    assert.strictEqual(d.ok, false);
    assert.ok(d.erros.includes('Frete: a soma dos itens (R$ 0,00) deve ser igual ao total de frete (R$ 10,00) (rejeições 535/536/604).'), JSON.stringify(d.erros));
    assert.ok(d.erros.some(x => x.includes('total de seguro (R$ 1,00)')));
    // cabecalho igual a soma dos itens passa
    const ok = gerarT({ modFrete: '1', vFrete: '1000,01', vSeg: '333,33', vOutro: '0,01' }, FRETE_TOT).r;
    assert.strictEqual(ok.ok, true, JSON.stringify(ok.erros));
    // cabecalho fora do formato: mensagem do nucleo
    assert.ok(gerarT({ modFrete: '1', vFrete: 'abc' }).r.erros.includes('Frete, seguro ou outras despesas: o valor deve ser em reais, sem sinal, com até 13 inteiros e 2 casas.'));
});

test('transp: o XML da nota é o do núcleo (paraXml) com o mesmo normalizar', () => {
    const { r } = gerarT(FRETE_COMPLETO, FRETE_TOT);
    const el = (n, v) => '<' + n + '>' + v + '</' + n + '>';
    const tag = (n, ...f) => '<' + n + '>' + f.join('') + '</' + n + '>';
    assert.ok(r.xml.includes(NT4.paraXml(FRETE_COMPLETO, (n, v) => el(n, v.replace(/&/g, '&amp;')), tag)));
});

// ---------- NF-e 5: nota sem gIBSCBS, XML identico (sha256 fixado com o codigo de ANTES da parte 5) ----------
const sha5 = x => crypto.createHash('sha256').update(x).digest('hex');
const SEM_VITEM = xml => !/<vItem>|<vNFTot>/.test(xml);
const semGIbs5 = dhEmi => gerar(empresa('normal', normal3c1({ ibscbs_cst: '410', cclasstrib: '410003' })), { dhEmi }).r;   // o dhEmi sai 2 minutos antes do Date

test('pino 5: nota sem gIBSCBS, XML idêntico (2026-12-31)', () => {
    const r = semGIbs5(new Date('2027-01-01T03:01:00Z'));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<dhEmi>2026-12-31T23:59:00-03:00</dhEmi>') && !/<gIBSCBS>/.test(r.xml));
    assert.strictEqual(sha5(r.xml), '72ca6189293fe86a928030727082ccd22e199fda481badb8d7db44d3a0662376');
    assert.ok(SEM_VITEM(r.xml));
});

test('pino 5: nota sem gIBSCBS, XML idêntico (2027-01-01)', () => {
    const r = semGIbs5(new Date('2027-01-01T03:02:00Z'));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<dhEmi>2027-01-01T00:00:00-03:00</dhEmi>') && !/<gIBSCBS>/.test(r.xml));
    assert.strictEqual(sha5(r.xml), '80242f1dc2784710b296b753fe4e5b485b0465d54d9223615385897f129e5067');
    assert.ok(SEM_VITEM(r.xml));
});

test('pino 5: nota sem gIBSCBS, XML idêntico (frete, desconto, IPI e ST)', () => {
    const emp = empresa('normal', normal3c1({ ibscbs_cst: '410', cclasstrib: '410003' }));
    const montagem = N.montar({ pedido: PED3, empresa: emp, destinatario: DEST, despesas: { vFrete: 100001, vSeg: 33333, vOutro: 1 } });
    const l = montagem.linhas[0];
    const op = NCc.operacao({ ufEmit: 'SP', ufDest: 'SP', ie: DEST.ie });
    const prodST = Object.assign({}, l.produto, { icms: { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18', p_fcp_st: '2' },
        ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '10' } });
    const calc = NCc.calcularItem({ linha: l, produto: prodST, regime: 'normal', op, ufDest: 'SP', aliqIbs: TRIB });
    assert.deepStrictEqual(calc.erros, []);
    montagem.linhas[0] = Object.assign({}, l, { calculo: calc });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<dhEmi>2026-12-17T09:58:00-03:00</dhEmi>') && !/<gIBSCBS>/.test(r.xml));
    assert.ok(/<vFrete>/.test(r.xml) && /<vDesc>/.test(r.xml) && /<vIPI>/.test(r.xml) && /<vICMSST>/.test(r.xml));
    assert.strictEqual(sha5(r.xml), '9c6d95e63ac9d406efea2d5dd571316fc2562788cb6fd4d382dbf2fb07d01864');
    assert.ok(SEM_VITEM(r.xml));
});

// ---------- NF-e parte 5: regras cruzadas na montagem ----------
const CFOP_COMP = () => ({ cfop: '5102' });
const opComp = extra => Object.assign({ finNFe: '2', tpNF: '1', natOp: 'Complemento', indFinal: '1', indPres: '0', indIEDest: '9', nfref: [{ tipo: 'refNFe', chave: CH }] }, extra);
const FRASE_GENERICA = f => 'Operação: a finalidade ' + f + ' exige pelo menos uma nota referenciada.';

test('montar: 254 e 255 na nota complementar', () => {
    const duas = comOp(opComp({ nfref: [{ tipo: 'refNFe', chave: CH }, { tipo: 'refNFe', chave: chv('55', 124) }] }), CFOP_COMP);
    assert.strictEqual(duas.ok, false);
    assert.ok(duas.erros.includes(M255), JSON.stringify(duas.erros));
    const zero = comOp(opComp({ nfref: [] }), CFOP_COMP);
    assert.strictEqual(zero.ok, false);
    assert.ok(zero.erros.includes(M254), JSON.stringify(zero.erros));
    assert.ok(!zero.erros.includes(M255) && !zero.erros.includes(FRASE_GENERICA('2')), JSON.stringify(zero.erros));
    const uma = comOp(opComp(), CFOP_COMP);
    assert.ok(!uma.erros || (!uma.erros.includes(M254) && !uma.erros.includes(M255)), JSON.stringify(uma.erros));
});

test('montar: 321 na devolução sem referência', () => {
    const lista = comOp(opDevol({ nfref: [] }), () => ({ cfop: '1202' }));
    assert.ok(!lista.erros || (!lista.erros.includes(M321) && !lista.erros.includes(FRASE_GENERICA('4'))), JSON.stringify(lista.erros));
    const fora = comOp(opDevol({ nfref: [] }), () => ({ cfop: '1102' }));
    assert.strictEqual(fora.ok, false);
    assert.ok(fora.erros.includes(M321), JSON.stringify(fora.erros));
});

test('montar: 864 e 794 no indicador de presença', () => {
    const sem = comOp(opVenda({ indPres: '5' }));
    assert.strictEqual(sem.ok, false);
    assert.ok(sem.erros.includes(M864), JSON.stringify(sem.erros));
    const com = comOp(opVenda({ indPres: '5', nfref: [{ tipo: 'refNFe', chave: CH }] }));
    assert.ok(!com.erros || !com.erros.includes(M864), JSON.stringify(com.erros));
    const q = comOp(opVenda({ indPres: '4' }));
    assert.strictEqual(q.ok, false);
    assert.ok(q.erros.includes(M794), JSON.stringify(q.erros));
});

test('montar: 316 só quando a refNFe é a chave da própria nota', () => {
    const base0 = comOp(opComp(), CFOP_COMP);
    assert.strictEqual(base0.ok, true, JSON.stringify(base0.erros));
    const propria = comOp(opComp({ nfref: [{ tipo: 'refNFe', chave: base0.chave }] }), CFOP_COMP);
    assert.strictEqual(propria.ok, false);
    assert.ok(propria.erros.includes(M316), JSON.stringify(propria.erros));
    const cte = comOp(opComp({ nfref: [{ tipo: 'refNFe', chave: CH }, { tipo: 'refCTe', chave: base0.chave }] }), CFOP_COMP);
    assert.ok(!cte.erros || !cte.erros.includes(M316), JSON.stringify(cte.erros));
});

test('montar: venda sem operacao valida o indPres da empresa (864)', () => {
    const emp = empresa('simples', base());
    emp.nfe.trib = Object.assign({}, emp.nfe.trib, { ind_pres: '5' });
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes(M864), JSON.stringify(r.erros));
});

// ---------- NF-e parte 5, Task 5: vItem em cada det e vNFTot no total ----------
const cent5 = s => Math.round(Number(s) * 100);
const f2 = c => (c / 100).toFixed(2);
const detsDe = xml => xml.match(/<det nItem=.*?<\/det>/g) || [];
const totalDe = xml => (/<total>.*?<\/total>/.exec(xml) || [''])[0];
// nomes dos filhos diretos do elemento raiz do trecho
function filhos5(trecho) {
    const out = []; let prof = 0, m; const re = /<(\/?)([A-Za-z0-9]+)([^>]*?)(\/?)>/g;
    while ((m = re.exec(trecho))) { if (m[1]) { prof--; continue; } if (prof === 1) out.push(m[2]); if (!m[4]) prof++; }
    return out;
}
// nota do Regime Normal com IBS/CBS (000/000001: leva gIBSCBS); prodExtra(l, i) troca blocos do produto e o calculo e refeito
function nota5(opcoes) {
    const o = Object.assign({ pedido: PEDIDO, dhEmi: DH }, opcoes);
    const emp = empresa('normal', normal3c1(o.itemExtra));
    if (o.informar !== false) emp.nfe.trib = Object.assign({}, emp.nfe.trib, { informar_vitem: '1' });   // vItem e opcional: so o contador liga
    const montagem = N.montar({ pedido: o.pedido, empresa: emp, destinatario: DEST, despesas: o.despesas, operacao: o.operacao });
    const op = montagem.operacao || NCc.operacao({ ufEmit: 'SP', ufDest: 'SP', ie: DEST.ie });
    montagem.linhas = montagem.linhas.map((l, i) => {
        const aj = o.aj ? o.aj(l, i) : {};
        const n = Object.assign({}, l, aj);
        const prod = Object.assign({}, n.produto, o.prodExtra ? o.prodExtra(n, i) : {});
        const calc = NCc.calcularItem({ linha: n, produto: prod, regime: 'normal', op, ufDest: 'SP', aliqIbs: TRIB });
        assert.deepStrictEqual(calc.erros, []);
        return Object.assign({}, n, { calculo: calc });
    });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: o.dhEmi, ambiente: 'homologacao',
        pagamento: { tPag: o.operacao && ['3', '4'].includes(o.operacao.finNFe) ? '90' : '01' }, frete: { modFrete: '9' }, versao: '1.0.0', operacao: o.operacao });
    return { montagem, r };
}
// vItem de cada linha pelo nucleo, em centavos
const vItensNucleo = g => g.montagem.linhas.map(l => Math.round(NCc.vItem(l)));
// confere: um vItem por det, soma = vNFTot = vNF, tudo em centavos
function confereSoma5(r, esperados) {
    const dets = detsDe(r.xml), vi = dets.map(d => cent5(val(d, 'vItem')));
    assert.ok(dets.length > 0 && dets.every(d => todos(d, 'vItem').length === 1));
    if (esperados) assert.deepStrictEqual(vi, esperados);
    const soma = vi.reduce((a, b) => a + b, 0);
    assert.strictEqual(cent5(val(totalDe(r.xml), 'vNFTot')), soma);
    assert.strictEqual(cent5(val(totalDe(r.xml), 'vNF')), soma);
    return soma;
}

test('vItem: nota com gIBSCBS em 2026-12-31T23:59:00-03:00 emite', async () => {
    const g = nota5({ dhEmi: new Date('2027-01-01T00:01:00-03:00') });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<dhEmi>2026-12-31T23:59:00-03:00</dhEmi>') && /<gIBSCBS>/.test(g.r.xml));
    const esperados = vItensNucleo(g);
    assert.strictEqual(todos(g.r.xml, 'vItem').length, detsDe(g.r.xml).length);
    assert.deepStrictEqual(todos(g.r.xml, 'vItem'), esperados.map(f2));
    confereSoma5(g.r, esperados);
    assert.ok(totalDe(g.r.xml).endsWith('</IBSCBSTot><vNFTot>' + f2(esperados.reduce((a, b) => a + b, 0)) + '</vNFTot></total>'));
    await noXsd(g.r.xml, g.r.chave);
});

test('vItem: 2027-01-01T00:00:00-03:00 não emite nenhum', async () => {
    const g = nota5({ dhEmi: new Date('2027-01-01T00:02:00-03:00') });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<dhEmi>2027-01-01T00:00:00-03:00</dhEmi>') && /<gIBSCBS>/.test(g.r.xml));
    assert.ok(SEM_VITEM(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
    // a mesma nota um minuto antes emite
    const antes = nota5({ dhEmi: new Date('2027-01-01T00:01:00-03:00') });
    assert.ok(!SEM_VITEM(antes.r.xml));
});

test('vItem: posição no XSD', async () => {
    // nota de crédito (finalidade 5) com refItens, infAdProd e pagAntecipado no item
    const g = nota5({ operacao: opCred({ refItens: '1' }), itemExtra: { inf_ad_prod: 'Observacao do item' },
        aj: (l, i) => Object.assign(aj3(i), i === 0 ? { pagAntecipado: [PA1] } : {}) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    const dets = detsDe(g.r.xml);
    assert.deepStrictEqual(filhos5(dets[0]), ['prod', 'imposto', 'infAdProd', 'vItem', 'DFeReferenciado', 'gPagAntecipado']);
    assert.deepStrictEqual(filhos5(dets[1]), ['prod', 'imposto', 'infAdProd', 'vItem', 'DFeReferenciado']);
    assert.deepStrictEqual(filhos5(totalDe(g.r.xml)).slice(-2), ['IBSCBSTot', 'vNFTot']);
    await noXsd(g.r.xml, g.r.chave);
    // sem refItens e sem infAdProd: logo depois do imposto
    const s = nota5({});
    assert.deepStrictEqual(filhos5(detsDe(s.r.xml)[0]), ['prod', 'imposto', 'vItem']);
    await noXsd(s.r.xml, s.r.chave);
    // com impostoDevol: depois dele; vNFTot depois do ISTot e do IBSCBSTot
    const dv = nota5({ operacao: opDevol(), aj: () => ({ cfop: '1202', devolucao: { pDevol: '40.00', vIPIDevol: 1000 } }), pedido: PED1 });
    assert.strictEqual(dv.r.ok, true, JSON.stringify(dv.r.erros));
    assert.deepStrictEqual(filhos5(detsDe(dv.r.xml)[0]), ['prod', 'imposto', 'impostoDevol', 'vItem']);
    confereSoma5(dv.r);
    await noXsd(dv.r.xml, dv.r.chave);
});

test('vItem: nota com Imposto Seletivo leva o vNFTot depois do ISTot e do IBSCBSTot', async () => {
    const g = nota5({ itemExtra: { cst_is: '000', cclasstrib_is: '000001' }, aj: () => ({ isItem: { vBCIS: '100,00', pIS: '1', vIS: '1,00' } }) });
    if (!g.r.ok) { assert.ok(false, JSON.stringify(g.r.erros)); }
    assert.deepStrictEqual(filhos5(totalDe(g.r.xml)), ['ICMSTot', 'ISTot', 'IBSCBSTot', 'vNFTot']);
    await noXsd(g.r.xml, g.r.chave);
});

test('vItem: importação (CFOP 3) com os outros itens nacionais: nenhum vItem e nenhum vNFTot', async () => {
    const emp = empresa('normal', normal3c1({ icms_exterior: { cod: '41' } }));
    emp.nfe.trib = Object.assign({}, emp.nfe.trib, { informar_vitem: '1' });
    const chaves = chavesDeLinha5(emp);
    const g = gerar(emp, { pedido: PED_X2, destinatario: DEST_X, operacao: opDevol({ exterior: { cPais: paisX.codigo, idEstrangeiro: 'AB12345' } }), cfops: { [chaves[0]]: '3102', [chaves[1]]: cfopX('3') } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros) + JSON.stringify(g.montagem.bloqueios));
    assert.ok(/<gIBSCBS>/.test(g.r.xml) && g.r.xml.includes('<CFOP>3102</CFOP>'));
    assert.ok(SEM_VITEM(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
});
const PED_X2 = Object.assign({}, PED_X, { valor: 2000, ambientes: [amb('Sala', 1000), amb('Quarto', 1000)] });
function chavesDeLinha5(emp) {
    return N.montar({ pedido: PED_X2, empresa: emp, destinatario: DEST_X, operacao: opDevol({ exterior: { cPais: paisX.codigo, idEstrangeiro: 'AB12345' } }) }).linhas.map(l => l.chave);
}

test('vItem: sem gIBSCBS em 2026 nada é emitido', async () => {
    const r = semGIbs5(new Date('2026-12-17T13:00:00Z'));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<dhEmi>2026-12-17T09:58:00-03:00</dhEmi>') && !/<gIBSCBS>/.test(r.xml));
    assert.ok(SEM_VITEM(r.xml));
    await noXsd(r.xml, r.chave);
});

test('vItem: frete, desconto, IPI e ST ao mesmo tempo', async () => {
    const g = nota5({ pedido: PED3, despesas: { vFrete: 100001, vSeg: 33333, vOutro: 1 },
        prodExtra: () => ({ icms: { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18', p_fcp_st: '2' }, ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '10' } }) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(/<gIBSCBS>/.test(g.r.xml));
    const dets = detsDe(g.r.xml);
    const aMao = dets.map(d => ['vProd', 'vFrete', 'vSeg', 'vOutro', 'vIPI', 'vICMSST', 'vFCPST'].reduce((s, t) => s + cent5(val(d, t) || '0'), 0) - cent5(val(d, 'vDesc') || '0'));
    assert.ok(dets.every(d => /<vFrete>/.test(d) && /<vDesc>/.test(d) && /<vIPI>/.test(d) && /<vICMSST>/.test(d)));
    assert.deepStrictEqual(vItensNucleo(g), aMao);
    const soma = confereSoma5(g.r, aMao);
    assert.strictEqual(soma, cent5(val(totalDe(g.r.xml), 'vNF')));
    await noXsd(g.r.xml, g.r.chave);
});

test('vItem: 50 itens com resto de centavos', async () => {
    const amb50 = Array.from({ length: 50 }, (_, i) => amb('A' + i, 100.03 + i * 0.07));
    const somaAmb = Math.round(amb50.reduce((a, x) => a + x.tecidos[0].total_material, 0) * 100) / 100;
    const ped = { id: 7, valor: Math.round((somaAmb - 123.45) * 100) / 100, maoObra: 0, desconto_valor: 123.45, ambientes: amb50 };
    const g = nota5({ pedido: ped, despesas: { vFrete: 10001, vSeg: 3333, vOutro: 7 } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(detsDe(g.r.xml).length, 50);
    const soma = confereSoma5(g.r, vItensNucleo(g));
    assert.ok(soma > 0 && todos(totalDe(g.r.xml), 'vNFTot').length === 1);
    await noXsd(g.r.xml, g.r.chave);
});

test('vItem: PISST/COFINSST com indSoma 0 e 1 acompanham o vNF', async () => {
    const somas = [];
    for (const ind of ['0', '1']) {
        const g = nota5({ prodExtra: () => ({ pis: { cst: '04', st: { usa: true, tipo: 'aliq', aliq: '1.65', ind_soma: ind } }, cofins: { cst: '04', st: { usa: true, tipo: 'aliq', aliq: '7.6', ind_soma: ind } } }) });
        assert.strictEqual(g.r.ok, true, ind + JSON.stringify(g.r.erros));
        assert.ok(g.r.xml.includes('<indSomaPISST>' + ind + '</indSomaPISST>') && /<gIBSCBS>/.test(g.r.xml));
        somas.push(confereSoma5(g.r, vItensNucleo(g)));
        await noXsd(g.r.xml, g.r.chave);
    }
    assert.ok(somas[1] > somas[0]);
});

test('vItem: indDeduzDeson 0 e 1 acompanham o vNF', async () => {
    const somas = [];
    for (const ind of ['0', '1']) {
        const g = nota5({ prodExtra: () => ({ icms: { cod: '40', p_des: '12', mot_des: '7', base_des: 'operacao', formula_des: 'fora', ind_deduz_des: ind } }) });
        assert.strictEqual(g.r.ok, true, ind + JSON.stringify(g.r.erros));
        assert.ok(/<vICMSDeson>/.test(g.r.xml) && /<gIBSCBS>/.test(g.r.xml));
        somas.push(confereSoma5(g.r, vItensNucleo(g)));
        await noXsd(g.r.xml, g.r.chave);
    }
    assert.ok(somas[1] < somas[0]);
});

test('vItem: finalidade 5 (só IBS/CBS) em 2026 emite vProd - desconto + frete + seguro + outros', async () => {
    const g = nota5({ operacao: opCred(), aj: (l, i) => aj3(i), despesas: { vFrete: 1000, vSeg: 200, vOutro: 30 } });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(g.r.xml.includes('<finNFe>5</finNFe>') && /<gIBSCBS>/.test(g.r.xml));
    const aMao = detsDe(g.r.xml).map(d => ['vProd', 'vFrete', 'vSeg', 'vOutro'].reduce((s, t) => s + cent5(val(d, t) || '0'), 0) - cent5(val(d, 'vDesc') || '0'));
    confereSoma5(g.r, aMao);
    await noXsd(g.r.xml, g.r.chave);
});

test('vItem: item com desconto igual ao vProd sai 0.00 e passa no XSD', async () => {
    const g = nota5({ pedido: PED1, aj: l => ({ desconto: l.valor }) });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.strictEqual(val(g.r.xml, 'vItem'), '0.00');
    assert.strictEqual(val(totalDe(g.r.xml), 'vNFTot'), '0.00');
    await noXsd(g.r.xml, g.r.chave);
});

test('vItem: item com monofásico retido (vICMSMonoReten) em nota com gIBSCBS: sem vItem e sem vNFTot', async () => {
    const g = nota5({ pedido: PED3, prodExtra: (l, i) => i === 1 ? { icms: { cod: '15', ad_rem: '1,2', ad_rem_reten: '0,5', p_red_ad_rem: '10', mot_red_ad_rem: '1' } } : {} });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(/<gIBSCBS>/.test(g.r.xml) && cent5(val(g.r.xml, 'vICMSMonoReten')) > 0);
    assert.ok(NCc.vItemDispensado(g.montagem.linhas));
    assert.ok(SEM_VITEM(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
});

test('vItem: a mesma nota com gIBSCBS em 2026 sem a opção do contador não emite vItem nem vNFTot', async () => {
    const g = nota5({ informar: false });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(/<gIBSCBS>/.test(g.r.xml));
    assert.ok(SEM_VITEM(g.r.xml));
    await noXsd(g.r.xml, g.r.chave);
    const ligada = nota5({});
    assert.ok(!SEM_VITEM(ligada.r.xml));
    const desligada = nota5({ informar: true });
    assert.ok(!SEM_VITEM(desligada.r.xml));
});

// ---------- p5 Task 6: conferirNota (564, 537, 601, 610) ----------
const cn6 = {
    det: o => '<det nItem="1"><prod><vProd>' + (o.vProd || '100.00') + '</vProd>' + (o.vFrete ? '<vFrete>' + o.vFrete + '</vFrete>' : '') + (o.vDesc ? '<vDesc>' + o.vDesc + '</vDesc>' : '') + '</prod><imposto>'
        + '<ICMS><ICMS20>' + (o.ind !== undefined ? '<vICMSDeson>10.00</vICMSDeson><indDeduzDeson>' + o.ind + '</indDeduzDeson>' : '') + (o.vICMSST ? '<vICMSST>' + o.vICMSST + '</vICMSST>' : '') + '</ICMS20></ICMS>'
        + (o.vIPI ? '<IPI><IPITrib><vIPI>' + o.vIPI + '</vIPI></IPITrib></IPI>' : '')
        + (o.vII ? '<II><vBC>1.00</vBC><vII>' + o.vII + '</vII></II>' : '')
        + '<PIS><PISAliq><vPIS>7.00</vPIS></PISAliq></PIS>'
        + (o.pisSt ? '<PISST><vPIS>3.00</vPIS><indSomaPISST>' + o.pisSt + '</indSomaPISST></PISST>' : '')
        + '<COFINS><COFINSAliq><vCOFINS>9.00</vCOFINS></COFINSAliq></COFINS>'
        + (o.cofSt ? '<COFINSST><vCOFINS>2.00</vCOFINS><indSomaCOFINSST>' + o.cofSt + '</indSomaCOFINSST></COFINSST>' : '')
        + '</imposto>' + (o.devol ? '<impostoDevol><pDevol>100.00</pDevol><IPI><vIPIDevol>' + o.devol + '</vIPIDevol></IPI></impostoDevol>' : '') + '<vItem>123.45</vItem></det>',
    tot: o => '<ICMSTot><vProd>' + (o.vProd || '100.00') + '</vProd><vDesc>' + (o.vDesc || '0.00') + '</vDesc><vII>' + (o.vII || '0.00') + '</vII><vNF>' + o.vNF + '</vNF>'
        + (o.vST ? '<vST>' + o.vST + '</vST>' : '') + (o.vFCPST ? '<vFCPST>' + o.vFCPST + '</vFCPST>' : '') + (o.vFrete ? '<vFrete>' + o.vFrete + '</vFrete>' : '')
        + (o.vSeg ? '<vSeg>' + o.vSeg + '</vSeg>' : '') + (o.vOutro ? '<vOutro>' + o.vOutro + '</vOutro>' : '') + (o.vIPI ? '<vIPI>' + o.vIPI + '</vIPI>' : '')
        + (o.vIPIDevol ? '<vIPIDevol>' + o.vIPIDevol + '</vIPIDevol>' : '') + '</ICMSTot>',
};
const cn6Run = (d, t) => X.conferirNota([cn6.det(d)], cn6.tot(t));

test('conferirNota: nota íntegra devolve nenhuma mensagem', () => {
    assert.deepStrictEqual(cn6Run({}, { vNF: '100.00' }), []);
    assert.deepStrictEqual(cn6Run({ vFrete: '3.00', vDesc: '5.00', vICMSST: '10.00', vIPI: '4.00', vII: '2.00' },
        { vFrete: '3.00', vDesc: '5.00', vST: '10.00', vFCPST: '0.50', vSeg: '2.00', vOutro: '1.00', vIPI: '4.00', vII: '2.00', vNF: '117.50' }), []);
    assert.deepStrictEqual(cn6Run({ ind: '0' }, { vNF: '100.00' }), []);
    assert.deepStrictEqual(cn6Run({ ind: '1' }, { vNF: '90.00' }), []);
    assert.deepStrictEqual(cn6Run({ pisSt: '0', cofSt: '0' }, { vNF: '100.00' }), []);
    assert.deepStrictEqual(cn6Run({ pisSt: '1', cofSt: '1' }, { vNF: '105.00' }), []);
    assert.deepStrictEqual(cn6Run({ devol: '4.00' }, { vIPIDevol: '4.00', vNF: '104.00' }), []);
});

test('conferirNota: 564, 537, 601 e 610 com a mensagem exata', () => {
    assert.deepStrictEqual(cn6Run({}, { vProd: '100.01', vNF: '100.01' }),
        ['Total da nota: o total dos produtos (vProd, R$ 100,01) difere da soma dos itens (R$ 100,00) (rejeição 564). Erro interno do sistema; avise o suporte.']);
    assert.deepStrictEqual(cn6Run({ vDesc: '5.00' }, { vDesc: '5.50', vNF: '94.50' }),
        ['Total da nota: o total de descontos (vDesc, R$ 5,50) difere da soma dos itens (R$ 5,00) (rejeição 537). Erro interno do sistema; avise o suporte.']);
    assert.deepStrictEqual(cn6Run({}, { vII: '1.00', vNF: '101.00' }),
        ['Total da nota: o total do imposto de importação (vII, R$ 1,00) difere da soma dos itens (R$ 0,00) (rejeição 601). Erro interno do sistema; avise o suporte.']);
    assert.deepStrictEqual(cn6Run({}, { vNF: '100.01' }),
        ['Total da nota: o valor da nota (vNF, R$ 100,01) difere da fórmula oficial (R$ 100,00) (rejeição 610). Erro interno do sistema; avise o suporte.']);
});

test('conferirNota: a 610 depende das condições (indDeduzDeson, indSomaPISST, indSomaCOFINSST) lidas do det', () => {
    const m610 = (x, y) => ['Total da nota: o valor da nota (vNF, R$ ' + x + ') difere da fórmula oficial (R$ ' + y + ') (rejeição 610). Erro interno do sistema; avise o suporte.'];
    assert.deepStrictEqual(cn6Run({ ind: '0' }, { vNF: '90,00'.replace(',', '.') }), m610('90,00', '100,00'));
    assert.deepStrictEqual(cn6Run({ ind: '1' }, { vNF: '100.00' }), m610('100,00', '90,00'));
    assert.deepStrictEqual(cn6Run({ pisSt: '0' }, { vNF: '103.00' }), m610('103,00', '100,00'));
    assert.deepStrictEqual(cn6Run({ pisSt: '1' }, { vNF: '100.00' }), m610('100,00', '103,00'));
    assert.deepStrictEqual(cn6Run({ cofSt: '0' }, { vNF: '102.00' }), m610('102,00', '100,00'));
    // PIS/COFINS normais (vPIS 7, vCOFINS 9) e o vItem do det nunca entram
    assert.deepStrictEqual(cn6Run({}, { vNF: '116.00' }), m610('116,00', '100,00'));
});

test('conferirNota: monofásico retido (vICMSMonoReten) pula só a 610 (pendência do contador), notas do montar saem sem mensagem', () => {
    const g = nota5({ pedido: PED3, prodExtra: (l, i) => i === 1 ? { icms: { cod: '15', ad_rem: '1,2', ad_rem_reten: '0,5', p_red_ad_rem: '10', mot_red_ad_rem: '1' } } : {} });
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
    assert.ok(cent5(val(g.r.xml, 'vICMSMonoReten')) > 0);
    const dets = detsDe(g.r.xml), tot = g.r.xml.slice(g.r.xml.indexOf('<ICMSTot>'), g.r.xml.indexOf('</ICMSTot>') + 10);
    assert.deepStrictEqual(X.conferirNota(dets, tot), []);
    // 610 pulada, mas 564 segue valendo
    assert.deepStrictEqual(X.conferirNota(dets, tot.replace(/<vNF>[^<]*/, '<vNF>1.00')), []);
    assert.strictEqual(X.conferirNota(dets, tot.replace(/<vProd>[^<]*/, '<vProd>1.00')).length, 1);
    // nota íntegra de venda simples: a 610 vale
    const s = gerar(empresa('simples', base())).r.xml;
    const sd = detsDe(s), st = s.slice(s.indexOf('<ICMSTot>'), s.indexOf('</ICMSTot>') + 10);
    assert.deepStrictEqual(X.conferirNota(sd, st), []);
    assert.strictEqual(X.conferirNota(sd, st.replace(/<vNF>[^<]*/, '<vNF>1.00')).length, 1);
});

// ---------- p5 Task 7: conferirVItem (1105 e 1094) ----------
const sufixo7 = '). Erro interno do sistema; avise o suporte.';
const m1105 = (n, x, y) => 'Item ' + n + ': o valor total do item (vItem, R$ ' + x + ') difere da soma dos valores que o compõem (R$ ' + y + ') (rejeição 1105' + sufixo7;
const m1094 = (x, y) => 'Total da nota: vNFTot (R$ ' + x + ') difere da soma dos vItem (R$ ' + y + ') (rejeição 1094' + sufixo7;
const conf7 = xml => X.conferirVItem(detsDe(xml), totalDe(xml));
const mexe7 = (xml, n, novo) => { let k = 0; return xml.replace(/<vItem>[0-9.]+<\/vItem>/g, m => (++k === n ? '<vItem>' + novo + '</vItem>' : m)); };

test('conferirVItem: nota íntegra devolve nenhuma mensagem', () => {
    const notas = [
        nota5({ pedido: PED3 }),
        nota5({ pedido: PED3, despesas: { vFrete: 100001, vSeg: 33333, vOutro: 1 },
            prodExtra: () => ({ icms: { cod: '10', mod_bc: '3', p_icms: '18', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18', p_fcp_st: '2' }, ipi: { usa: true, cst: '50', enq: '999', tipo: 'aliq', aliq: '10' } }) }),
        nota5({ operacao: opCred(), aj: (l, i) => aj3(i), despesas: { vFrete: 1000, vSeg: 200, vOutro: 30 } }),
        nota5({ pedido: PED1, aj: l => ({ desconto: l.valor }) }),
        nota5({ operacao: opDevol(), aj: () => ({ cfop: '1202', devolucao: { pDevol: '40.00', vIPIDevol: 1000 } }), pedido: PED1 })
    ];
    ['0', '1'].forEach(ind => {
        notas.push(nota5({ prodExtra: () => ({ pis: { cst: '04', st: { usa: true, tipo: 'aliq', aliq: '1.65', ind_soma: ind } }, cofins: { cst: '04', st: { usa: true, tipo: 'aliq', aliq: '7.6', ind_soma: ind } } }) }));
        notas.push(nota5({ prodExtra: () => ({ icms: { cod: '40', p_des: '12', mot_des: '7', base_des: 'operacao', formula_des: 'fora', ind_deduz_des: ind } }) }));
    });
    const amb50 = Array.from({ length: 50 }, (_, i) => amb('A' + i, 100.03 + i * 0.07));
    const somaAmb = Math.round(amb50.reduce((a, x) => a + x.tecidos[0].total_material, 0) * 100) / 100;
    notas.push(nota5({ pedido: { id: 7, valor: Math.round((somaAmb - 123.45) * 100) / 100, maoObra: 0, desconto_valor: 123.45, ambientes: amb50 }, despesas: { vFrete: 10001, vSeg: 3333, vOutro: 7 } }));
    notas.forEach((g, i) => {
        assert.strictEqual(g.r.ok, true, i + JSON.stringify(g.r.erros));
        assert.ok(!SEM_VITEM(g.r.xml), 'nota ' + i + ' sem vItem');
        assert.deepStrictEqual(conf7(g.r.xml), [], 'nota ' + i);
    });
});

test('conferirVItem: 1105 com a mensagem exata, só nos itens adulterados e em ordem', () => {
    const g = nota5({ pedido: PED3 });
    const vi = todos(g.r.xml, 'vItem');
    assert.ok(vi.length >= 3);
    const mudado = f2(cent5(vi[1]) + 1);
    const um = mexe7(g.r.xml, 2, mudado);
    // o vNFTot nao foi mexido: a soma dos vItem passa a diferir dele (1094) alem da 1105 do item 2
    const soma = vi.reduce((a, x) => a + cent5(x), 0);
    assert.deepStrictEqual(conf7(um), [m1105(2, mudado.replace('.', ','), vi[1].replace('.', ',')), m1094(f2(soma).replace('.', ','), f2(soma + 1).replace('.', ','))]);
    const dois = mexe7(mexe7(g.r.xml, 3, f2(cent5(vi[2]) + 5)), 1, f2(cent5(vi[0]) + 2));
    const msgs = conf7(dois).filter(m => /1105/.test(m));
    assert.deepStrictEqual(msgs, [m1105(1, f2(cent5(vi[0]) + 2).replace('.', ','), vi[0].replace('.', ',')), m1105(3, f2(cent5(vi[2]) + 5).replace('.', ','), vi[2].replace('.', ','))]);
});

test('conferirVItem: 1094 com o vNFTot do total +0,01', () => {
    const g = nota5({ pedido: PED3 });
    const t = val(totalDe(g.r.xml), 'vNFTot');
    const xml = g.r.xml.replace('<vNFTot>' + t + '</vNFTot>', '<vNFTot>' + f2(cent5(t) + 1) + '</vNFTot>');
    assert.deepStrictEqual(conf7(xml), [m1094(f2(cent5(t) + 1).replace('.', ','), t.replace('.', ','))]);
});

test('conferirVItem: sem vItem nem vNFTot devolve nenhuma mensagem', () => {
    assert.deepStrictEqual(conf7(nota5({ informar: false }).r.xml), []);
    assert.deepStrictEqual(conf7(semGIbs5(new Date('2026-12-17T13:00:00Z')).xml), []);
    const g27 = nota5({ dhEmi: new Date('2027-01-01T00:02:00-03:00') });
    assert.strictEqual(g27.r.ok, true, JSON.stringify(g27.r.erros));
    assert.ok(/<gIBSCBS>/.test(g27.r.xml) && SEM_VITEM(g27.r.xml));
    assert.deepStrictEqual(conf7(g27.r.xml), []);
    const emp = empresa('normal', normal3c1({ icms_exterior: { cod: '41' } }));
    emp.nfe.trib = Object.assign({}, emp.nfe.trib, { informar_vitem: '1' });
    const chaves = chavesDeLinha5(emp);
    const imp = gerar(emp, { pedido: PED_X2, destinatario: DEST_X, operacao: opDevol({ exterior: { cPais: paisX.codigo, idEstrangeiro: 'AB12345' } }), cfops: { [chaves[0]]: '3102', [chaves[1]]: cfopX('3') } });
    assert.strictEqual(imp.r.ok, true, JSON.stringify(imp.r.erros));
    assert.ok(SEM_VITEM(imp.r.xml));
    assert.deepStrictEqual(conf7(imp.r.xml), []);
    assert.deepStrictEqual(X.conferirVItem([], ''), []);
});
