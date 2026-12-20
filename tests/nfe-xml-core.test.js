'use strict';
// XML da NF-e a partir do pedido: chave/DV, estrutura, valores contra NotaPedidoCore.montar e validacao no XSD oficial (offline).
const test = require('node:test');
const assert = require('node:assert');
const X = require('../js/nfe-xml-core.js');
require('./tabelas-fiscais-teste.js').registrarTabelasDeTeste();
const N = require('../js/nota-pedido-core.js');
const P = require('../js/produtos-fiscais-core.js');
const { validar } = require('../servidor/nfe-xsd');

// ---------- assinatura FICTICIA (so respeita o XSD; mesma ideia de tests/nfe-xsd.test.js) ----------
function comAssinatura(xml, chave) {
    const ass = '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo>'
        + '<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>'
        + '<SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"/>'
        + '<Reference URI="#NFe' + chave + '"><Transforms>'
        + '<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>'
        + '<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/></Transforms>'
        + '<DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"/><DigestValue>' + Buffer.alloc(20, 1).toString('base64') + '</DigestValue></Reference>'
        + '</SignedInfo><SignatureValue>' + Buffer.alloc(128, 2).toString('base64') + '</SignatureValue>'
        + '<KeyInfo><X509Data><X509Certificate>' + Buffer.alloc(300, 3).toString('base64') + '</X509Certificate></X509Data></KeyInfo></Signature>';
    return '<?xml version="1.0" encoding="UTF-8"?>' + xml.replace('</infNFe></NFe>', '</infNFe>' + ass + '</NFe>');
}
async function noXsd(xml, chave) {
    const r = await validar(comAssinatura(xml, chave), 'nfe');
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
}

// ---------- fixtures (valores de teste, nao sao recomendacao fiscal) ----------
// PIS/COFINS Outr (49 a 99) pedem `tipo` e CST 00/20/90 pedem modBC (NF-e parte 2a): o fixture os informa, como o contador faria
const base = (extra) => {
    const i = P.normalizarItem(Object.assign({
        id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', cativ_sn: '01'
    }, extra));
    ['pis', 'cofins'].forEach(n => { if (Number(i[n].cst) >= 49 && !i[n].tipo) { i[n].tipo = 'aliq'; if (i[n].aliq === '') i[n].aliq = '0'; } });
    if ((['00', '20', '70'].includes(i.icms.cod) || (i.icms.cod === '90' && i.icms.p_icms !== '')) && !i.icms.mod_bc) i.icms.mod_bc = '3';
    return i;
};
const estadoCom = (regime, ...itens) => {
    const todos = { itens: itens.map(P.normalizarItem) };
    return { itens: todos.itens.map(i => i.usa_produto ? i : P.conferir(i, 'teste', new Date('2026-12-17T10:00:00Z'), todos, regime)) };
};
const TRIB = { ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' };
const empresa = (regime, item, extra) => Object.assign({
    cnpj: '11222333000181', razao_social: 'Cortinas LTDA', nome_fantasia: 'Cortinas', cep: '01001000', logradouro: 'Rua A', numero: '10', bairro: 'Centro',
    cidade: 'Sao Paulo', uf: 'SP', municipio_ibge: '3550308', inscricao_estadual: '123456789012', regime,
    nfe: { natureza_operacao: 'Venda de mercadoria', emite: true, trib: TRIB }, produtos_fiscais: estadoCom(regime, item)
}, extra);
const DEST = { nome: 'Maria da Silva', doc: '529.982.247-25', ie: '', cep: '01001-000', rua: 'Rua B', numero: '5', complemento: '', bairro: 'Centro', cidade: 'Sao Paulo', uf: 'SP', ibge: '3550308' };
const amb = (nome, valor) => ({ amb: nome, largura: 2, altura: 2.5, tecidos: [{ total_material: valor }] });
const PEDIDO = { id: 7, valor: 4500, maoObra: 600, desconto_valor: 500, ambientes: [amb('Sala', 1000), amb('Quarto', 3000)], itens: [{ materialId: 'm1', nome: 'Trilho', quantidade: 1, unidade: 'un', subtotal: 400 }] };
const DH = new Date('2026-12-17T13:00:00Z');   // 2026-12-17T09:58:00-03:00

function gerar(emp, extra) {
    const dest = (extra && extra.destinatario) || DEST;
    const montagem = N.montar({ pedido: (extra && extra.pedido) || PEDIDO, empresa: emp, destinatario: dest });
    const r = X.montar(Object.assign({
        montagem, destinatario: dest, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0'
    }, extra));
    return { montagem, r };
}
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
    const g = gerar(emp, { destinatario: sc });
    const ext = g.r.xml;
    assert.strictEqual(g.r.ok, true, JSON.stringify(g.r.erros));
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
    const sem = gerar(empresa('normal', base({ icms_cod: '00', icms_aliq: '18' }))).r;
    assert.strictEqual(sem.ok, false);
    assert.ok(sem.erros.some(m => /IBS\/CBS/.test(m)));
    const item = base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001' });
    const semAliq = gerar(empresa('normal', item, { nfe: { natureza_operacao: 'Venda', emite: true, trib: { ind_pres: '1' } } })).r;
    assert.strictEqual(semAliq.ok, false);
    assert.strictEqual(semAliq.erros.filter(m => /alíquota/.test(m)).length, 3);
    const semPres = gerar(empresa('normal', item, { nfe: { natureza_operacao: 'Venda', emite: true, trib: { p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' } } })).r;
    assert.strictEqual(semPres.ok, false);
    assert.ok(semPres.erros.some(m => /indPres/.test(m)));
    const naoSup = gerar(empresa('normal', base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '200', cclasstrib: '200002' }))).r;
    assert.strictEqual(naoSup.ok, false);
    assert.ok(naoSup.erros.some(m => /CST 200 do IBS\/CBS/.test(m)));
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

test('pagamento: indPag e xPag (Outros) e 90 sem pagamento passam no XSD; ICMS nao suportado vira erro', async () => {
    const emp = empresa('simples', base());
    const a = gerar(emp, { pagamento: { tPag: '99', xPag: 'Permuta', indPag: '1' } });
    assert.strictEqual(a.r.ok, true, JSON.stringify(a.r.erros));
    assert.ok(a.r.xml.includes('<detPag><indPag>1</indPag><tPag>99</tPag><xPag>Permuta</xPag><vPag>'));
    await noXsd(a.r.xml, a.r.chave);
    const b = gerar(emp, { pagamento: { tPag: '90' } });
    assert.ok(b.r.xml.includes('<tPag>90</tPag><vPag>0.00</vPag>'));
    await noXsd(b.r.xml, b.r.chave);
    const monofasico = base({ icms_cod: '02', ibscbs_cst: '000', cclasstrib: '000001' });
    monofasico.icms.ad_rem = '1,2';   // adRemICMS e obrigatorio no grupo ICMS02
    const c = gerar(empresa('normal', monofasico));
    assert.strictEqual(c.r.ok, false);
    assert.ok(c.r.erros.some(m => /ICMS 02/.test(m)));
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

test('finalidade diferente de 1 bloqueia com a mensagem das tabelas', () => {
    const FE = require('../js/fiscal-empresa-core.js');
    for (const c of ['2', '3', '4', '5', '6']) {
        const emp = empresa('simples', base()); emp.nfe.finalidade = c;
        const r = gerar(emp).r;
        assert.strictEqual(r.ok, false);
        assert.ok(r.erros.includes(FE.pendenciaFinalidade(c)), c);
    }
});

test('tPag: os do sistema continuam; 20-24 e 91 existem na tabela mas bloqueiam ate a parte 4', () => {
    const emp = empresa('simples', base());
    const tab = require('../js/tabelas-fiscais/tpag.js').itens;
    for (const c of X.TPAG_SUPORTADOS) assert.strictEqual(gerar(emp, { pagamento: { tPag: c, xPag: 'Permuta' } }).r.ok, true, c);
    for (const c of ['20', '21', '22', '23', '24', '91']) {
        const it = tab.find(i => i.codigo === c);
        const r = gerar(emp, { pagamento: { tPag: c } }).r;
        assert.strictEqual(r.ok, false, c);
        assert.ok(r.erros.includes('Forma de pagamento ' + c + ' — ' + it.descricao + ' ainda não é gerada pelo sistema.'), c);
    }
    assert.ok(gerar(emp, { pagamento: { tPag: '06' } }).r.erros.some(m => /escolha uma opção/.test(m)));
});

test('PIS/COFINS CST oficial ainda nao gerado (50 a 98): mensagem clara, nao "invalido"', () => {
    const g = gerar(empresa('simples', base({ pis_cst: '50', cofins_cst: '70' })));
    assert.strictEqual(g.r.ok, false);
    const pis = g.r.erros.find(e => /PIS CST 50/.test(e));
    const cof = g.r.erros.find(e => /COFINS CST 70/.test(e));
    assert.ok(/ — .+ ainda não é gerado pelo sistema\.$/.test(pis), pis);
    assert.ok(/ainda não é gerado pelo sistema\.$/.test(cof), cof);
    assert.ok(!g.r.erros.some(e => /inválido/.test(e)));
});
