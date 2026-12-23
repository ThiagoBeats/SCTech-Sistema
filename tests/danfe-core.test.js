'use strict';
// DANFE a partir do nfeProc autorizado: leitura por texto, CODE-128C (decodifica de volta a chave), paginacao e HTML.
const test = require('node:test');
const assert = require('node:assert');
const D = require('../js/danfe-core.js');
require('./tabelas-fiscais-teste.js').registrarTabelasDeTeste();
const X = require('../js/nfe-xml-core.js');
const N = require('../js/nota-pedido-core.js');
const P = require('../js/produtos-fiscais-core.js');

// ---------- fixtures (valores de teste) ----------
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
const empresa = (regime, item) => ({
    cnpj: '11222333000181', razao_social: 'Cortinas LTDA', nome_fantasia: 'Cortinas', cep: '01001000', logradouro: 'Rua A', numero: '10', bairro: 'Centro',
    cidade: 'Sao Paulo', uf: 'SP', municipio_ibge: '3550308', inscricao_estadual: '123456789012', regime,
    nfe: { natureza_operacao: 'Venda de mercadoria', emite: true, trib: TRIB }, produtos_fiscais: estadoCom(regime, item)
});
const DEST = { nome: 'Maria da Silva', doc: '529.982.247-25', ie: '', cep: '01001-000', rua: 'Rua B', numero: '5', complemento: '', bairro: 'Centro', cidade: 'Sao Paulo', uf: 'SP', ibge: '3550308' };
const amb = (nome, v) => ({ amb: nome, largura: 2, altura: 2.5, tecidos: [{ total_material: v }] });
const PEDIDO = { id: 7, valor: 4500, maoObra: 600, desconto_valor: 500, ambientes: [amb('Sala', 1000), amb('Quarto', 3000)], itens: [{ materialId: 'm1', nome: 'Trilho', quantidade: 1, unidade: 'un', subtotal: 400 }] };
const DH = new Date('2026-12-17T13:00:00Z');

// nfeProc fictício: NFe montada pelo sistema (+ assinatura de enfeite) + protNFe
function proc(regime, item, { tpAmb = '2', cStat = '100', semProt = false, operacao } = {}) {
    const emp = empresa(regime, item);
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH,
        ambiente: tpAmb === '1' ? 'producao' : 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0', operacao });
    assert.ok(r.ok, JSON.stringify(r.erros));
    const sig = '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><Reference URI="#NFe' + r.chave + '"/></SignedInfo><SignatureValue>AAAA</SignatureValue></Signature>';
    const nfe = r.xml.replace('</infNFe></NFe>', '</infNFe>' + sig + '</NFe>');
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>' + tpAmb + '</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>' + cStat + '</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    const xml = '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + nfe + (semProt ? '' : prot) + '</nfeProc>';
    return { xml, chave: r.chave };
}

// ---------- decodificador independente (inverte a tabela) ----------
function decodificar(modulos) {
    const inv = new Map(D.PADROES.map((p, v) => [p, v]));
    const larguras = [];
    for (let i = 0; i < modulos.length;) { let j = i; while (j < modulos.length && modulos[j] === modulos[i]) j++; larguras.push(j - i); i = j; }
    const valores = [];
    for (let i = 0; i < larguras.length;) {
        const seis = larguras.slice(i, i + 6).join('');
        let v = inv.get(seis);
        if (v === 106) { valores.push(106); i += 7; break; }
        if (v === undefined) { const sete = larguras.slice(i, i + 7).join(''); v = inv.get(sete); assert.strictEqual(v, 106); valores.push(v); i += 7; break; }
        valores.push(v); i += 6;
    }
    return valores;
}

test('tabela CODE-128: 107 padroes unicos, cada um somando 11 modulos (stop 13)', () => {
    assert.strictEqual(D.PADROES.length, 107);
    assert.strictEqual(new Set(D.PADROES).size, 107);
    D.PADROES.forEach((p, v) => assert.strictEqual(Array.from(p).reduce((s, w) => s + Number(w), 0), v === 106 ? 13 : 11, 'padrao ' + v));
    assert.strictEqual(D.PADROES[0], '212222');
    assert.strictEqual(D.PADROES[105], '211232');
    assert.strictEqual(D.PADROES[106], '2331112');
});

test('code128c("12345678"): start C, pares, checksum modulo 103 e stop', () => {
    const c = D.code128c('12345678');
    const cs = (105 + 12 * 1 + 34 * 2 + 56 * 3 + 78 * 4) % 103;
    assert.deepStrictEqual(c.valores, [105, 12, 34, 56, 78, cs, 106]);
    assert.strictEqual(cs, 47);
    assert.match(c.modulos, /^[01]+$/);
    assert.strictEqual(c.modulos.length, 11 * 6 + 13);
    assert.throws(() => D.code128c('123'), /par/);
});

test('code128c da chave de 44 digitos decodifica de volta para a chave', () => {
    const { chave } = proc('simples', base());
    assert.strictEqual(chave.length, 44);
    const c = D.code128c(chave);
    const v = decodificar(c.modulos);
    assert.deepStrictEqual(v, c.valores);
    assert.strictEqual(v[0], 105);
    assert.strictEqual(v[v.length - 1], 106);
    const pares = v.slice(1, -2);
    assert.strictEqual(pares.map(n => String(n).padStart(2, '0')).join(''), chave);
    let soma = 105; pares.forEach((n, i) => { soma += n * (i + 1); });
    assert.strictEqual(v[v.length - 2], soma % 103);
    const svg = D.barrasSvg(chave, { altura: 40 });
    assert.match(svg, /^<svg /);
    assert.match(svg, /viewBox="0 0 (\d+) 40"/);
    assert.strictEqual(Number(/viewBox="0 0 (\d+)/.exec(svg)[1]), c.modulos.length + 20);   // zona de silencio de 10 modulos de cada lado
});

test('lerNfeProc: dados da NF-e Simples autorizada', () => {
    const { xml, chave } = proc('simples', base());
    const d = D.lerNfeProc(xml);
    assert.ok(d);
    assert.strictEqual(d.chave, chave);
    assert.strictEqual(d.tpAmb, '2');
    assert.strictEqual(d.tpNF, '1');
    assert.strictEqual(d.numero, '12');
    assert.strictEqual(d.serie, '1');
    assert.strictEqual(d.natOp, 'Venda de mercadoria');
    assert.deepStrictEqual(d.protocolo, { nProt: '135260000000001', dhRecbto: '2026-12-17T10:00:05-03:00' });
    assert.strictEqual(d.emit.CNPJ, '11222333000181');
    assert.strictEqual(d.emit.xNome, 'Cortinas LTDA');
    assert.strictEqual(d.emit.IE, '123456789012');
    assert.strictEqual(d.emit.xMun, 'Sao Paulo');
    assert.strictEqual(d.dest.doc, '52998224725');
    assert.ok(d.itens.length >= 1);
    const i = d.itens[0];
    assert.strictEqual(i.cst, '0102');
    assert.match(i.CFOP, /^5\d{3}$/);
    assert.strictEqual(i.NCM, '63039200');
    assert.ok(Number(i.vProd) > 0 && Number(i.qCom) > 0);
    assert.strictEqual(d.total.vNF.length > 0, true);
    assert.strictEqual(d.transp.modFrete, '9');
    assert.strictEqual(d.infCpl, 'Pedido #7');
});

test('lerNfeProc: Regime Normal mostra origem+CST (000) e ICMS', () => {
    const { xml } = proc('normal', base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001', pis_cst: '01', pis_aliq: '0,65', cofins_cst: '01', cofins_aliq: '3' }));
    const d = D.lerNfeProc(xml);
    assert.ok(d);
    assert.strictEqual(d.itens[0].cst, '000');
    assert.strictEqual(d.itens[0].pICMS, '18.0000');
    assert.ok(Number(d.itens[0].vICMS) > 0);
});

test('lerNfeProc: null sem protNFe, com cStat que nao autoriza ou com lixo', () => {
    assert.strictEqual(D.lerNfeProc(proc('simples', base(), { semProt: true }).xml), null);
    assert.strictEqual(D.lerNfeProc(proc('simples', base(), { cStat: '110' }).xml), null);
    assert.ok(D.lerNfeProc(proc('simples', base(), { cStat: '150' }).xml));
    assert.strictEqual(D.lerNfeProc(''), null);
    assert.strictEqual(D.lerNfeProc(null), null);
    assert.strictEqual(D.lerNfeProc('<a>b</a>'), null);
    assert.strictEqual(D.danfeHtml(proc('simples', base(), { semProt: true }).xml), '');
});

test('paginar: 60 itens -> 3 paginas, nada perdido nem repetido', () => {
    const itens = Array.from({ length: 60 }, (_, i) => i);
    const p = D.paginar(itens, { primeira: 18, demais: 36 });
    assert.strictEqual(p.length, 3);
    assert.deepStrictEqual(p.map(x => x.length), [18, 36, 6]);
    assert.deepStrictEqual([].concat(...p), itens);
    assert.deepStrictEqual(D.paginar([], { primeira: 5, demais: 5 }), [[]]);
    assert.strictEqual(D.paginar([1, 2, 3], { primeira: 5, demais: 5 }).length, 1);
    const pad = D.paginar(itens);
    assert.deepStrictEqual([].concat(...pad), itens);
});

test('danfeHtml: textos, chave agrupada, folha, tarja de homologacao e CSOSN', () => {
    const { xml, chave } = proc('simples', base());
    const h = D.danfeHtml(xml, { logo: '' });
    assert.match(h, />DANFE</);
    assert.ok(h.includes('Documento Auxiliar da Nota Fiscal Eletrônica'));
    assert.ok(h.includes('0 - Entrada') && h.includes('1 - Saída'));
    assert.ok(h.includes(chave.replace(/(\d{4})(?=\d)/g, '$1 ')));
    assert.ok(h.includes('Folha 1/1'));
    assert.ok(h.includes('Nº 000.000.012'));
    assert.ok(h.includes('SEM VALOR FISCAL — AMBIENTE DE HOMOLOGAÇÃO'));
    assert.ok(h.includes(D.FRASE_CONSULTA));
    assert.ok(h.includes('RECEBEMOS DE Cortinas LTDA'));
    assert.ok(h.includes('135260000000001'));
    assert.ok(h.includes('17/12/2026'));
    assert.ok(/<td[^>]*>0102<\/td>/.test(h), 'origem+CSOSN na coluna O/CST');
    assert.ok(h.includes('>O/CST<'));
    assert.ok(h.includes('135260000000001 - 17/12/2026 10:00:05'), 'protocolo com segundos');
    assert.ok(h.includes('print-color-adjust:exact') && h.includes('#doc-print-root:has(.danfe)'));
    assert.ok(h.includes('<svg'));
    const prod = D.danfeHtml(proc('simples', base(), { tpAmb: '1' }).xml);
    assert.ok(!prod.includes('SEM VALOR FISCAL'));
    assert.ok(prod.includes('Folha 1/1'));
});

test('danfeHtml: opcao cancelada poe a tarja NF-e CANCELADA em todas as folhas; sem a opcao nao aparece', () => {
    let { xml } = proc('simples', base());
    assert.ok(!D.danfeHtml(xml).includes('NF-e CANCELADA'));
    assert.ok(!D.danfeHtml(xml, { cancelada: false }).includes('NF-e CANCELADA'));
    const um = D.danfeHtml(xml, { cancelada: true });
    assert.strictEqual(um.split('>NF-e CANCELADA<').length - 1, 1);
    assert.ok(um.includes('SEM VALOR FISCAL — AMBIENTE'), 'a tarja de homologacao continua');
    const det = /<det nItem="1">[\s\S]*?<\/det>/.exec(xml)[0];
    const muitos = Array.from({ length: 120 }, (_, i) => det.replace('nItem="1"', 'nItem="' + (i + 1) + '"')).join('');
    xml = xml.replace(/<det nItem=[\s\S]*<\/det>/, muitos);
    const h = D.danfeHtml(xml, { cancelada: true });
    assert.strictEqual((h.match(/<section class="danfe-folha"/g) || []).length, 3);
    assert.strictEqual(h.split('>NF-e CANCELADA<').length - 1, 3);
    assert.ok(D.TARJA_CANCELADA === 'NF-e CANCELADA');
});

test('danfeHtml: Regime Normal mostra origem+CST na coluna CST', () => {
    const h = D.danfeHtml(proc('normal', base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001', pis_cst: '01', pis_aliq: '0,65', cofins_cst: '01', cofins_aliq: '3' })).xml);
    assert.ok(/<td[^>]*>000<\/td>/.test(h));
});

test('danfeHtml: descricao com & < e acento sai escapada e correta; logo so se for imagem segura', () => {
    let { xml } = proc('simples', base());
    xml = xml.replace(/<xProd>[^<]*<\/xProd>/, '<xProd>Tecido A&amp;B &lt;linho&gt; cortina ção</xProd>');
    const d = D.lerNfeProc(xml);
    assert.strictEqual(d.itens[0].xProd, 'Tecido A&B <linho> cortina ção');
    const h = D.danfeHtml(xml);
    assert.ok(h.includes('Tecido A&amp;B &lt;linho&gt; cortina ção'));
    assert.ok(!h.includes('<linho>'));
    assert.ok(!D.danfeHtml(xml, { logo: 'javascript:alert(1)' }).includes('javascript:'));
    assert.ok(D.danfeHtml(xml, { logo: 'data:image/png;base64,iVBORw0KGgo=' }).includes('<img src="data:image/png;base64,iVBORw0KGgo="'));
});

test('danfeHtml: 120 itens curtos -> 3 folhas, cabecalho repetido, nenhuma linha perdida', () => {
    let { xml } = proc('simples', base());
    const det = /<det nItem="1">[\s\S]*?<\/det>/.exec(xml)[0];
    const muitos = Array.from({ length: 120 }, (_, i) => det.replace('nItem="1"', 'nItem="' + (i + 1) + '"').replace(/<cProd>[^<]*<\/cProd>/, '<cProd>P' + String(i + 1).padStart(3, '0') + '</cProd>')).join('');
    xml = xml.replace(/<det nItem=[\s\S]*<\/det>/, muitos);   // troca todos os itens originais pelos 120
    assert.strictEqual(D.lerNfeProc(xml).itens.length, 120);
    const h = D.danfeHtml(xml);
    assert.strictEqual((h.match(/<section class="danfe-folha"/g) || []).length, 3);
    ['Folha 1/3', 'Folha 2/3', 'Folha 3/3'].forEach(t => assert.strictEqual(h.split(t).length - 1, 1, t));
    assert.strictEqual(h.split('>DANFE<').length - 1, 3);                      // cabecalho repetido
    assert.strictEqual(h.split('SEM VALOR FISCAL — AMBIENTE').length - 1, 4);   // tarja nas 3 folhas + aviso em dados adicionais
    for (let i = 1; i <= 120; i++) assert.strictEqual(h.split('>P' + String(i).padStart(3, '0') + '<').length - 1, 1, 'item ' + i);
    assert.strictEqual(h.split('RECEBEMOS DE').length - 1, 1);                 // canhoto so na 1a folha
});

test('paginar: descricoes longas pesam mais (linhas), geram mais folhas e nada se perde nem repete', () => {
    const mk = (n, desc) => Array.from({ length: n }, (_, i) => ({ cProd: 'P' + i, xProd: desc + ' ' + i }));
    const curtos = mk(60, 'Cortina');
    const longos = mk(60, 'Cortina sob medida - Sala 2,00x2,50 Tecido Linho Branco Forro Blackout');   // 3 linhas cada
    const pc = D.paginar(curtos, { primeira: 20, demais: 40 }), pl = D.paginar(longos, { primeira: 20, demais: 40 });
    assert.strictEqual(pc.length, 2);
    assert.ok(pl.length > pc.length);
    assert.deepStrictEqual([].concat(...pl), longos);
    pl.forEach((p, k) => assert.ok(p.reduce((s, i) => s + D.linhasDoItem(i), 0) <= (k ? 40 : 20)));
    assert.strictEqual(D.linhasDoItem({ xProd: 'Cortina' }), 1);
    assert.ok(D.linhasDoItem({ xProd: 'x'.repeat(100) }) >= 3);
    // item maior que o orcamento da folha vai sozinho (nao some, nao entra em loop)
    const gigante = D.paginar([{ xProd: 'y'.repeat(500) }, { xProd: 'a' }], { primeira: 5, demais: 5 });
    assert.deepStrictEqual(gigante.map(p => p.length), [1, 1]);
});

test('danfeHtml: itens de 3 linhas usam mais folhas, Folha n/N coerente; dados adicionais sem espaco ganham folha propria', () => {
    let { xml } = proc('simples', base());
    const det = /<det nItem="1">[\s\S]*?<\/det>/.exec(xml)[0];
    const longa = 'Cortina sob medida - Sala 2,00x2,50 Tecido Linho Branco Forro Blackout';
    const mk = n => Array.from({ length: n }, (_, i) => det.replace(/<xProd>[^<]*<\/xProd>/, '<xProd>' + longa + '</xProd>').replace(/<cProd>[^<]*<\/cProd>/, '<cProd>L' + String(i + 1).padStart(3, '0') + '</cProd>')).join('');
    const doc = n => xml.replace(/<det nItem=[\s\S]*<\/det>/, mk(n));
    const h = D.danfeHtml(doc(60));
    const folhas = (h.match(/<section class="danfe-folha"/g) || []).length;
    assert.ok(folhas >= 3);
    for (let k = 1; k <= folhas; k++) assert.strictEqual(h.split('Folha ' + k + '/' + folhas).length - 1, 1);
    for (let i = 1; i <= 60; i++) assert.strictEqual(h.split('>L' + String(i).padStart(3, '0') + '<').length - 1, 1);
    // ultima folha cheia: os dados adicionais vao para uma folha so deles
    const cheio = D.paginar(D.lerNfeProc(doc(60)).itens);
    const d = D.lerNfeProc(doc(60));
    const usoUltima = cheio[cheio.length - 1].reduce((s, i) => s + D.linhasDoItem(i), 0);
    const orc = cheio.length === 1 ? D.ITENS_PRIMEIRA : D.ITENS_DEMAIS;
    const esperado = cheio.length + (usoUltima + D.RESERVA_ADICIONAIS > orc ? 1 : 0);
    assert.strictEqual(D.folhasDoDanfe(d).length, esperado);
    assert.strictEqual(folhas, esperado);
    assert.ok(h.includes('Informações complementares'));
});

test('lerNfeProc/danfeHtml: chave que nao tem 44 digitos -> null / vazio (sem estourar)', () => {
    const { xml, chave } = proc('simples', base());
    const ruim = xml.split(chave).join(chave.slice(0, 40));
    assert.strictEqual(D.lerNfeProc(ruim), null);
    assert.strictEqual(D.danfeHtml(ruim), '');
    assert.strictEqual(D.danfeHtml(xml.replace(/<chNFe>[^<]*<\/chNFe>/, '').split(chave).join('')), '');
});

test('entidades numericas invalidas no XML nao estouram', () => {
    let { xml } = proc('simples', base());
    xml = xml.replace(/<xProd>[^<]*<\/xProd>/, '<xProd>A&#xFFFFFFFF;B&#99999999999;C&#xD800;D&#65;</xProd>');
    const d = D.lerNfeProc(xml);
    assert.ok(d);
    assert.ok(d.itens[0].xProd.endsWith('A'));
    assert.doesNotThrow(() => D.danfeHtml(xml));
});

test('entidades sao decodificadas uma vez so (&#38;lt; vira o texto &lt;, nao <)', () => {
    let { xml } = proc('simples', base());
    xml = xml.replace(/<xProd>[^<]*<\/xProd>/, '<xProd>A&#38;lt;B &amp;amp; C &amp;#65; D&#x26;gt;E &lt;F&gt;</xProd>');
    const d = D.lerNfeProc(xml);
    assert.strictEqual(d.itens[0].xProd, 'A&lt;B &amp; C &#65; D&gt;E <F>');
});

test('lerNfeProc/danfeHtml: volumes do transporte aparecem em Quantidade / Especie / Peso (vazio sem vol)', () => {
    const { xml } = proc('simples', base());
    assert.deepStrictEqual(D.lerNfeProc(xml).transp.vol, { qVol: '', esp: '', marca: '', nVol: '', pesoL: '', pesoB: '' });
    const comVol = xml.replace('</transp>', '<vol><qVol>3</qVol><esp>CAIXA</esp><pesoL>12.500</pesoL><pesoB>14.000</pesoB></vol></transp>');
    const d = D.lerNfeProc(comVol);
    assert.deepStrictEqual(d.transp.vol, { qVol: '3', esp: 'CAIXA', marca: '', nVol: '', pesoL: '12.500', pesoB: '14.000' });
    assert.ok(D.danfeHtml(comVol).includes('3 CAIXA · Bruto 14,000 kg · Líq. 12,500 kg'));
});

// ---------- totais novos (ST, FCP, DIFAL) e itens de grupos sem vICMS ----------
const itemST = () => base({ icms_cod: '10', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001', pis_cst: '01', pis_aliq: '0,65', cofins_cst: '01', cofins_aliq: '3' });
function procST() {
    const it = itemST();
    Object.assign(it.icms, { mod_bc: '3', mod_bc_st: '4', p_mva_st: '40', p_icms_st: '18' });
    return proc('normal', it).xml;
}
// poe valores no ICMSTot: troca a tag se existe; senao a insere na ordem do XSD (antes da primeira tag seguinte que ja exista)
const ORDEM_TOT = ['vBC', 'vICMS', 'vICMSDeson', 'vFCPUFDest', 'vICMSUFDest', 'vICMSUFRemet', 'vFCP', 'vBCST', 'vST', 'vFCPST', 'vFCPSTRet', 'qBCMono', 'vICMSMono', 'qBCMonoReten', 'vICMSMonoReten', 'qBCMonoRet', 'vICMSMonoRet', 'vProd', 'vFrete', 'vSeg', 'vDesc', 'vII', 'vIPI', 'vIPIDevol', 'vPIS', 'vCOFINS', 'vOutro', 'vNF', 'vTotTrib'];
function noTotal(xml, v) {
    return xml.replace(/<ICMSTot>([\s\S]*?)<\/ICMSTot>/, (_, c) => {
        Object.keys(v).forEach(k => {
            const re = new RegExp('<' + k + '>[^<]*</' + k + '>'), tag = '<' + k + '>' + v[k] + '</' + k + '>';
            if (re.test(c)) { c = c.replace(re, tag); return; }
            const depois = ORDEM_TOT.slice(ORDEM_TOT.indexOf(k) + 1).find(o => new RegExp('<' + o + '>').test(c));
            c = depois ? c.replace('<' + depois + '>', tag + '<' + depois + '>') : c + tag;
        });
        return '<ICMSTot>' + c + '</ICMSTot>';
    });
}
const ROTULOS_NOVOS = ['Valor do FCP', 'Valor do FCP ST', 'Valor do ICMS desonerado', 'DIFAL UF destino', 'FCP UF destino'];

test('danfeHtml: ICMS10 mostra BC e valor do ICMS ST; sem FCP/DIFAL nenhum rotulo novo aparece', () => {
    const xml = procST();
    const d = D.lerNfeProc(xml);
    assert.ok(Number(d.total.vBCST) > 0 && Number(d.total.vST) > 0, JSON.stringify(d.total));
    assert.ok(Number(d.itens[0].vBC) > 0, 'vBC do item vem do grupo (primeiro vBC)');
    const h = D.danfeHtml(xml);
    assert.ok(h.includes('Base de cálc. ICMS ST') && h.includes('Valor do ICMS ST'));
    assert.ok(h.includes(D.lerNfeProc(xml).total.vST.replace('.', ',')), 'valor do ST impresso');
    ROTULOS_NOVOS.forEach(r => assert.ok(!h.includes('>' + r + '<'), r));
});

test('danfeHtml: vFCP, vFCPST, vICMSUFDest e vFCPUFDest > 0 aparecem nos totais; zerados nao', () => {
    let xml = procST();
    xml = noTotal(xml, { vFCP: '1.10', vFCPST: '0.55', vICMSDeson: '3.33', vICMSUFDest: '9.99', vFCPUFDest: '2.22' });
    const d = D.lerNfeProc(xml);
    assert.deepStrictEqual([d.total.vFCP, d.total.vFCPST, d.total.vICMSUFDest, d.total.vFCPUFDest], ['1.10', '0.55', '9.99', '2.22']);
    const h = D.danfeHtml(xml);
    ROTULOS_NOVOS.forEach(r => assert.ok(h.includes('>' + r + '<'), r));
    ['1,10', '0,55', '3,33', '9,99', '2,22'].forEach(v => assert.ok(h.includes(v), v));
    const zero = noTotal(xml, { vFCP: '0.00', vFCPUFDest: '0.00' });
    const hz = D.danfeHtml(zero);
    assert.ok(!hz.includes('>Valor do FCP<') && !hz.includes('>FCP UF destino<'));
    assert.ok(hz.includes('>Valor do FCP ST<') && hz.includes('>DIFAL UF destino<'));
});

test('danfeHtml: com a linha extra de totais a 1a folha cabe 3 itens a menos e a linha tem 5 celulas (borda fecha)', () => {
    let { xml } = proc('simples', base());
    const det = /<det nItem="1">[\s\S]*?<\/det>/.exec(xml)[0];
    const mk = n => Array.from({ length: n }, (_, i) => det.replace('nItem="1"', 'nItem="' + (i + 1) + '"').replace(/<cProd>[^<]*<\/cProd>/, '<cProd>P' + String(i + 1).padStart(3, '0') + '</cProd>')).join('');
    const doc = (n, v) => noTotal(xml.replace(/<det nItem=[\s\S]*<\/det>/, mk(n)), v);
    const n = D.ITENS_PRIMEIRA;
    const sem = D.folhasDoDanfe(D.lerNfeProc(doc(n, {})));
    const com = D.folhasDoDanfe(D.lerNfeProc(doc(n, { vICMSUFDest: '9.99' })));
    assert.strictEqual(sem[0].length, n);
    assert.strictEqual(com[0].length, n - D.RESERVA_EXTRA_TOTAIS);
    assert.deepStrictEqual([].concat(...com).map(i => i.cProd), [].concat(...sem).map(i => i.cProd), 'nenhum item perdido');
    const h = D.danfeHtml(doc(n, { vICMSUFDest: '9.99' }));
    const linha = /<tr>((?:<td[^>]*>(?:(?!<\/tr>)[\s\S])*?)*?DIFAL UF destino(?:(?!<\/tr>)[\s\S])*)<\/tr>/.exec(h)[1];
    assert.strictEqual((linha.match(/<td /g) || []).length, 5);
});

test('lerNfeProc: item de ICMS60 imprime vBC e vICMS vazios; CSOSN 101 continua 0101', () => {
    const { xml } = proc('normal', base({ icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001', pis_cst: '01', pis_aliq: '0,65', cofins_cst: '01', cofins_aliq: '3' }));
    const i60 = xml.replace(/<ICMS00>[\s\S]*?<\/ICMS00>/, '<ICMS60><orig>0</orig><CST>60</CST><vBCSTRet>10.00</vBCSTRet><pST>18.0000</pST><vICMSSTRet>1.80</vICMSSTRet></ICMS60>');
    const it = D.lerNfeProc(i60).itens[0];
    assert.strictEqual(it.cst, '060');
    assert.strictEqual(it.vBC, '');
    assert.strictEqual(it.vICMS, '');
    const sn = xml.replace(/<ICMS00>[\s\S]*?<\/ICMS00>/, '<ICMSSN101><orig>0</orig><CSOSN>101</CSOSN><pCredSN>1.0000</pCredSN><vCredICMSSN>0.10</vCredICMSSN></ICMSSN101>');
    assert.strictEqual(D.lerNfeProc(sn).itens[0].cst, '0101');
});

// ---------- NF-e 3a: notas referenciadas nas informações complementares ----------
test('refs: NF-e referenciada aparece nas informações complementares', () => {
    const chave = X.chave({ cUF: '35', aamm: '2612', cnpj: '11222333000181', mod: '55', serie: 1, nNF: 123, tpEmis: 1, cNF: '12345678' });
    const op = { finNFe: '2', tpNF: '1', natOp: 'Complemento de venda', indFinal: '1', indPres: '0', indIEDest: '9', nfref: [{ tipo: 'refNFe', chave }] };
    const { xml } = proc('simples', base(), { operacao: op });
    const d = D.lerNfeProc(xml);
    assert.strictEqual(d.finNFe, '2');
    assert.strictEqual(d.tpNF, '1');
    assert.deepStrictEqual(d.refs, ['NF-e referenciada: ' + chave]);
    assert.strictEqual(d.infCpl, 'Pedido #7');
    assert.ok(D.danfeHtml(xml).includes('Pedido #7 | NF-e referenciada: ' + chave));
});

test('refs: as seis opções viram uma linha cada', () => {
    const chv = (mod, nNF, cNF) => X.chave({ cUF: '35', aamm: '2612', cnpj: '11222333000181', mod, serie: 1, nNF, tpEmis: 1, cNF });
    const nfref = [{ tipo: 'refNFe', chave: chv('55', 123, '12345678') }, { tipo: 'refNFeSig', chave: chv('55', 2, '00000000') },
        { tipo: 'refNF', cUF: '35', aamm: '2611', cnpj: '11222333000181', mod: '01', serie: '1', nNF: '55' },
        { tipo: 'refNFP', cUF: '35', aamm: '2611', cpf: '52998224725', ie: 'ISENTO', mod: '04', serie: '0', nNF: '9' },
        { tipo: 'refCTe', chave: chv('57', 9, '87654321') }, { tipo: 'refECF', mod: '2D', nECF: '3', nCOO: '1234' }];
    const { xml } = proc('simples', base(), { operacao: { finNFe: '1', tpNF: '1', natOp: 'Venda', indFinal: '1', indPres: '1', indIEDest: '9', nfref } });
    const refs = D.lerNfeProc(xml).refs;
    assert.strictEqual(refs.length, 6);
    assert.ok(refs[0].startsWith('NF-e referenciada: 3526'));
    assert.strictEqual(refs[2], 'NF referenciada: modelo 01, série 1, número 55 (2611)');
    assert.strictEqual(refs[3], 'NF de produtor referenciada: modelo 04, série 0, número 9 (2611)');
    assert.ok(refs[4].startsWith('CT-e referenciado: 3526'));
    assert.strictEqual(refs[5], 'Cupom fiscal referenciado: ECF 3, COO 1234');
});

test('sem NFref nada muda', () => {
    const d = D.lerNfeProc(proc('simples', base()).xml);
    assert.deepStrictEqual(d.refs, []);
    assert.strictEqual(d.finNFe, '1');
    assert.strictEqual(d.infCpl, 'Pedido #7');
});

// ---------- NF-e 3b, Task 4: exterior no DANFE ----------
const PAISES_D = require('../js/tabelas-fiscais/paises.js');
const CFOP_D = require('../js/tabelas-fiscais/cfop.js');
const paisD = PAISES_D.itens.find(i => !i.fim && i.codigo !== '1058');
const cfopD = CFOP_D.itens.find(i => !i.fim && String(i.codigo)[0] === '7').codigo;
const PED_D = { id: 7, valor: 1000, maoObra: 0, desconto_valor: 0, ambientes: [amb('Sala', 1000)] };
const DEST_D = { nome: 'Foreign Buyer Ltd', doc: '', ie: '', cep: '', rua: 'Main St', numero: '5', complemento: '', bairro: 'Downtown', cidade: 'Lisboa', uf: 'EX', ibge: '' };
const OP_D = extra => Object.assign({ finNFe: '1', tpNF: '1', natOp: 'Exportacao', indFinal: '1', indPres: '1', indIEDest: '9', exterior: { cPais: paisD.codigo, idEstrangeiro: 'AB12345' } }, extra);
function procExp(extra, nfref) {
    const emp = empresa('simples', base({ icms_exterior: { cod: '102' } }));
    const operacao = OP_D(extra);
    const montagem = N.montar({ pedido: PED_D, empresa: emp, destinatario: DEST_D, operacao, cfops: { '0:cortina': cfopD } });
    const r = X.montar({ montagem, destinatario: DEST_D, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0', operacao });
    assert.ok(r.ok, JSON.stringify(r.erros) + JSON.stringify(montagem.bloqueios));
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    return '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + prot + '</nfeProc>';
}
const MARCA_DOC = html => { const i = html.indexOf('CNPJ / CPF'); return html.slice(i, i + 400); };

test('dest: idEstrangeiro vai para CNPJ / CPF sem máscara', () => {
    const d = D.lerNfeProc(procExp());
    assert.strictEqual(d.dest.idEstrangeiro, 'AB12345');
    assert.strictEqual(d.dest.docEstrangeiro, true);
    assert.ok(MARCA_DOC(D.danfeHtml(procExp(), { logo: '' })).includes('>AB12345<'));
    // numeros de 11 e 14 digitos sairiam mascarados como CPF/CNPJ: o de estrangeiro sai como esta
    ['12345678901', '12345678901234'].forEach(v => {
        const h = D.danfeHtml(procExp({ exterior: { cPais: paisD.codigo, idEstrangeiro: v } }), { logo: '' });
        assert.ok(MARCA_DOC(h).includes('>' + v + '<'), v);
    });
    // nota brasileira: o CPF continua mascarado
    assert.strictEqual(D.lerNfeProc(proc('simples', base()).xml).dest.docEstrangeiro, false);
    assert.ok(MARCA_DOC(D.danfeHtml(proc('simples', base()).xml, { logo: '' })).includes('529.982.247-25'));
});

test('dest: país no endereço', () => {
    const d = D.lerNfeProc(procExp());
    const desc = paisD.descricao;
    assert.strictEqual(d.dest.xPais, desc);
    const h = D.danfeHtml(procExp(), { logo: '' });
    assert.ok(h.includes('Main St, 5 \u2014 ' + desc.replace(/&/g, '&amp;')), 'endereco com pais');
    // o emitente nao ganha pais
    assert.ok(!h.includes('Rua A, 10 \u2014'));
});

test('exporta: aparece em Informações complementares', () => {
    const x = procExp({ exporta: { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: 'Porto de Santos' } });
    const d = D.lerNfeProc(x);
    assert.strictEqual(d.exporta, 'Exportação: UF de saída do País SP; local de exportação: Santos; local de despacho: Porto de Santos.');
    assert.ok(D.danfeHtml(x, { logo: '' }).includes('Exportação: UF de saída do País SP; local de exportação: Santos; local de despacho: Porto de Santos.'));
    const sem = D.lerNfeProc(procExp({ exporta: { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: '' } }));
    assert.strictEqual(sem.exporta, 'Exportação: UF de saída do País SP; local de exportação: Santos.');
    assert.strictEqual(D.lerNfeProc(procExp()).exporta, '');
});

test('exporta: com referências, separado por " | "', () => {
    const ch = X.chave({ cUF: '35', aamm: '2612', cnpj: '11222333000181', mod: '55', serie: 1, nNF: 123, tpEmis: 1, cNF: '12345678' });
    const x = procExp({ exporta: { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: '' } }).replace('</ide>', '<NFref><refNFe>' + ch + '</refNFe></NFref></ide>');
    const h = D.danfeHtml(x, { logo: '' });
    assert.ok(h.includes('Pedido #7 | NF-e referenciada: ' + ch + ' | Exportação: UF de saída do País SP; local de exportação: Santos.'));
});

test('sem exterior nada muda', () => {
    const c = require('crypto');
    const h = D.danfeHtml(proc('simples', base()).xml, { logo: '' });
    // sha256 do HTML gerado pelo codigo de antes da Task 4 (mesmos parametros)
    assert.strictEqual(c.createHash('sha256').update(h).digest('hex'), '79b0b3f861134c939df3c63481c1c9d5cbef7ecc0652d5615f41bf1ee72b94dc');
});

test('exterior: idEstrangeiro, exporta e pais com < & saem escapados no DANFE', () => {
    let x = procExp({ exporta: { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: '' } });
    x = x.replace('<idEstrangeiro>AB12345</idEstrangeiro>', '<idEstrangeiro>AB&lt;12&gt;5</idEstrangeiro>')
        .replace('<xLocExporta>Santos</xLocExporta>', '<xLocExporta>Porto &lt;A&gt; &amp; B</xLocExporta>')
        .replace(/<xPais>[^<]*<\/xPais>/, '<xPais>Pa&lt;is&gt; &amp; Co</xPais>');
    assert.ok(x.includes('AB&lt;12&gt;5') && x.includes('Porto &lt;A&gt;') && x.includes('Pa&lt;is&gt;'));
    const h = D.danfeHtml(x, { logo: '' });
    assert.ok(h.includes('AB&lt;12&gt;5'));
    assert.ok(h.includes('Porto &lt;A&gt; &amp; B'));
    assert.ok(h.includes('Pa&lt;is&gt; &amp; Co'));
    assert.ok(!h.includes('<12>') && !h.includes('<A>') && !h.includes('Pa<is>'));
});

test('DANFE: nota sem enderDest', () => {
    const emp = empresa('simples', base());
    const dest = { nome: 'Maria da Silva', doc: '529.982.247-25', ie: '', uf: 'SP' };
    const operacao = { finNFe: '1', tpNF: '1', natOp: 'Venda a consumidor', indFinal: '1', indPres: '5', indIEDest: '9', reforma: { cMunFGIBS: '3550308' },
        nfref: [{ tipo: 'refNFe', chave: X.chave({ cUF: '35', aamm: '2612', cnpj: '11222333000181', mod: '55', serie: 1, nNF: 123, tpEmis: 1, cNF: '12345678' }) }] };
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: dest, operacao });
    const r = X.montar({ montagem, destinatario: dest, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0', operacao });
    assert.ok(r.ok, JSON.stringify(r.erros));
    assert.ok(!/<enderDest>/.test(r.xml));
    const sig = '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><Reference URI="#NFe' + r.chave + '"/></SignedInfo><SignatureValue>AAAA</SignatureValue></Signature>';
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    const xml = '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml.replace('</infNFe></NFe>', '</infNFe>' + sig + '</NFe>') + prot + '</nfeProc>';
    const d = D.lerNfeProc(xml);
    assert.strictEqual(d.dest.doc, '52998224725');
    assert.ok(d.dest.xNome);
    assert.ok(!d.dest.xLgr && !d.dest.xMun, JSON.stringify(d.dest));
    const h = D.danfeHtml(xml);
    assert.ok(h.length > 0);
});

const NORMAL_IBS = { icms_cod: '00', icms_aliq: '18', ibscbs_cst: '000', cclasstrib: '000001', pis_cst: '01', pis_aliq: '0,65', cofins_cst: '01', cofins_aliq: '3' };

test('DANFE: sem IBSCBSTot nem ISTot o HTML é igual ao de antes', () => {
    const c = require('crypto');
    const hash = x => c.createHash('sha256').update(D.danfeHtml(x)).digest('hex');
    const { xml } = proc('simples', base());
    assert.ok(!/IBSCBSTot|ISTot/.test(xml));
    assert.strictEqual(hash(xml), '79b0b3f861134c939df3c63481c1c9d5cbef7ecc0652d5615f41bf1ee72b94dc');
    const normal = proc('normal', base(NORMAL_IBS)).xml;
    assert.ok(/<IBSCBSTot>/.test(normal));
    assert.strictEqual(hash(normal.replace(/<IBSCBSTot>[\s\S]*?<\/IBSCBSTot>/, '')), '353206cc56d3f5395a712b78e54e3a222bfa4d16961e8b1304452e8b3a6f0b22');
});

// ---------- DANFE com IBS, CBS e IS (3c4) ----------
const IBS_TXT = v => '<IBSCBSTot><vBCIBSCBS>100.00</vBCIBSCBS><gIBS><gIBSUF><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSUF>' + v.uf + '</vIBSUF></gIBSUF><gIBSMun><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vIBSMun>0.00</vIBSMun></gIBSMun><vIBS>' + v.ibs + '</vIBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gIBS><gCBS><vDif>0.00</vDif><vDevTrib>0.00</vDevTrib><vCBS>' + v.cbs + '</vCBS><vCredPres>0.00</vCredPres><vCredPresCondSus>0.00</vCredPresCondSus></gCBS></IBSCBSTot>';
// reescreve o fim do <total>: so o que se pede (ISTot antes do IBSCBSTot, como no XSD)
function comReforma(xml, { ibs, is }) {
    const semIbs = xml.replace(/<IBSCBSTot>[\s\S]*?<\/IBSCBSTot>/, '').replace(/<ISTot>[\s\S]*?<\/ISTot>/, '');
    return semIbs.replace('</total>', (is ? '<ISTot><vIS>' + is + '</vIS></ISTot>' : '') + (ibs ? IBS_TXT(ibs) : '') + '</total>');
}
const NORMAL_XML = () => proc('normal', base(NORMAL_IBS)).xml;
const IBS_V = { uf: '9.99', ibs: '3.96', cbs: '35.64' };
const ROT_REF = ['Valor do IBS', 'Valor da CBS', 'Valor do IS'];

test('lerNfeProc: reforma', () => {
    const xml = NORMAL_XML();
    let d = D.lerNfeProc(comReforma(xml, { ibs: IBS_V }));
    assert.deepStrictEqual(d.reforma, { ibscbs: { vIBS: '3.96', vCBS: '35.64' }, is: null });   // gIBS/vIBS, nao vIBSUF
    d = D.lerNfeProc(comReforma(xml, { is: '7.50' }));
    assert.deepStrictEqual(d.reforma, { ibscbs: null, is: { vIS: '7.50' } });
    d = D.lerNfeProc(comReforma(xml, { ibs: IBS_V, is: '0.00' }));
    assert.deepStrictEqual(d.reforma, { ibscbs: { vIBS: '3.96', vCBS: '35.64' }, is: { vIS: '0.00' } });
    d = D.lerNfeProc(comReforma(xml, {}));
    assert.deepStrictEqual(d.reforma, { ibscbs: null, is: null });
    assert.deepStrictEqual(Object.keys(d.total).includes('vNF'), true);
});

test('DANFE: Valor do IBS, da CBS e do IS no bloco de totais', () => {
    const xml = NORMAL_XML();
    const tem = (h, r) => h.includes('>' + r + '<');
    let h = D.danfeHtml(comReforma(xml, { ibs: IBS_V, is: '7.50' }));
    ROT_REF.forEach(r => assert.ok(tem(h, r), r));
    ['3,96', '35,64', '7,50'].forEach(v => assert.ok(h.includes('>' + v + '<'), v));
    h = D.danfeHtml(comReforma(xml, { ibs: IBS_V }));
    assert.ok(tem(h, 'Valor do IBS') && tem(h, 'Valor da CBS') && !tem(h, 'Valor do IS'));
    h = D.danfeHtml(comReforma(xml, { is: '7.50' }));
    assert.ok(!tem(h, 'Valor do IBS') && !tem(h, 'Valor da CBS') && tem(h, 'Valor do IS') && h.includes('>7,50<'));
    h = D.danfeHtml(comReforma(xml, { ibs: { uf: '0.00', ibs: '0.00', cbs: '0.00' }, is: '0.00' }));
    ROT_REF.forEach(r => assert.ok(tem(h, r), r));
    const zeros = x => x.split('>0,00<').length - 1;
    assert.strictEqual(zeros(h) - zeros(D.danfeHtml(comReforma(xml, {}))), 3, 'IBS, CBS e IS zerados, uma celula cada');
    h = D.danfeHtml(comReforma(xml, {}));
    ROT_REF.forEach(r => assert.ok(!tem(h, r), r));
    // a linha nova tem 5 celulas e vem depois da linha de extras
    const linha = /<tr>((?:(?!<\/tr>)[\s\S])*?Valor do IBS(?:(?!<\/tr>)[\s\S])*)<\/tr>/.exec(D.danfeHtml(comReforma(xml, { ibs: IBS_V, is: '7.50' })))[1];
    assert.strictEqual((linha.match(/<td /g) || []).length, 5);
});

test('DANFE: IBS, CBS e IS de uma nota montada pelos núcleos (IS e IBS/CBS reais)', () => {
    const { chavesDeLinha } = require('./nfe-xsd-ajuda.js');
    const it = base(Object.assign({ cst_is: '123', cclasstrib_is: '654321' }, NORMAL_IBS));
    const emp = empresa('normal', it);
    const isItem = {}; chavesDeLinha(emp).forEach(k => { isItem[k] = { vBCIS: '100', pIS: '7,5', vIS: '7,50' }; });
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST, isItem });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    assert.ok(r.ok, JSON.stringify(r.erros));
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto><nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    const xml = '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + prot + '</nfeProc>';
    const d = D.lerNfeProc(xml);
    assert.ok(d.reforma.is && d.reforma.ibscbs, JSON.stringify(d.reforma));
    const h = D.danfeHtml(xml);
    ROT_REF.forEach(rt => assert.ok(h.includes('>' + rt + '<'), rt));
    assert.strictEqual(d.reforma.is.vIS, '15.00', 'dois itens com IS de 7,50');
    [d.reforma.is.vIS, d.reforma.ibscbs.vIBS, d.reforma.ibscbs.vCBS].forEach(v => assert.ok(h.includes('>' + v.replace('.', ',') + '<'), v));
});

test('DANFE: a 1ª folha reserva a linha nova', () => {
    const { xml } = proc('normal', base(NORMAL_IBS));
    const det = /<det nItem="1">[\s\S]*?<\/det>/.exec(xml)[0];
    const mk = n => Array.from({ length: n }, (_, i) => det.replace('nItem="1"', 'nItem="' + (i + 1) + '"').replace(/<cProd>[^<]*<\/cProd>/, '<cProd>P' + String(i + 1).padStart(3, '0') + '</cProd>')).join('');
    const doc = (n, v) => comReforma(xml.replace(/<det nItem=[\s\S]*<\/det>/, mk(n)), v);
    const n = D.ITENS_PRIMEIRA;
    const sem = D.folhasDoDanfe(D.lerNfeProc(doc(n, {})));
    const com = D.folhasDoDanfe(D.lerNfeProc(doc(n, { is: '7.50' })));
    assert.strictEqual(sem[0].length, n);
    assert.strictEqual(com[0].length, n - D.RESERVA_EXTRA_TOTAIS);
    assert.deepStrictEqual([].concat(...com).map(i => i.cProd), [].concat(...sem).map(i => i.cProd), 'nenhum item perdido');
    const quarenta = D.folhasDoDanfe(D.lerNfeProc(doc(40, { is: '7.50' })));
    assert.strictEqual([].concat(...quarenta).length, 40, 'nenhum item perdido');
    assert.ok(quarenta.length > 1);
    assert.ok(quarenta[0].reduce((s, i) => s + D.linhasDoItem(i), 0) <= D.ITENS_PRIMEIRA - D.RESERVA_EXTRA_TOTAIS, 'a 1ª folha respeita a reserva');
});

// ---------- DANFE: bloco Fatura / Duplicatas (4a) ----------
// nfeProc montado pelos nucleos com cobranca; cobrFn recebe o vNF (reais, "x.xx") da propria nota
function procCobr(cobrFn, regime = 'simples') {
    const vNF = Number(/<vNF>([\d.]+)<\/vNF>/.exec(proc(regime, base()).xml)[1]);
    const emp = empresa(regime, base());
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0', cobranca: cobrFn(vNF) });
    assert.ok(r.ok, JSON.stringify(r.erros));
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    return '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + prot + '</nfeProc>';
}
const reaisC = c => Math.floor(c / 100) + ',' + String(c % 100).padStart(2, '0');
const dupsDe = (vNF, n) => {
    const tot = Math.round(vNF * 100), b = Math.floor(tot / n);
    return Array.from({ length: n }, (_, k) => {
        const d = new Date(Date.UTC(2027, 0, 1 + k));
        return { nDup: String(k + 1).padStart(3, '0'), dVenc: d.toISOString().slice(0, 10), vDup: reaisC(k === n - 1 ? tot - b * (n - 1) : b) };
    });
};
const semFat = xml => xml.replace(/<fat>[\s\S]*?<\/fat>/, '');
const COBR_2 = v => ({ fat: { nFat: 'F-77', vOrig: reaisC(Math.round(v * 100)), vLiq: reaisC(Math.round(v * 100)) }, dup: dupsDe(v, 2) });

test('DANFE: sem cobr o HTML é igual ao de antes', () => {
    const c = require('crypto');
    const { xml } = proc('simples', base());
    assert.ok(!/<cobr>/.test(xml));
    assert.strictEqual(c.createHash('sha256').update(D.danfeHtml(xml)).digest('hex'), '79b0b3f861134c939df3c63481c1c9d5cbef7ecc0652d5615f41bf1ee72b94dc');
});

test('lerNfeProc: cobranca', () => {
    const xml = procCobr(COBR_2);
    const c = D.lerNfeProc(xml).cobranca;
    assert.strictEqual(c.fat.nFat, 'F-77');
    assert.strictEqual(typeof c.fat.vOrig, 'string');
    assert.strictEqual(c.fat.vOrig, c.fat.vLiq);
    assert.strictEqual(c.fat.vDesc, '');
    assert.strictEqual(c.dup.length, 2);
    assert.deepStrictEqual(Object.keys(c.dup[0]), ['nDup', 'dVenc', 'vDup']);
    assert.strictEqual(c.dup[0].nDup, '001');
    assert.strictEqual(c.dup[0].dVenc, '2027-01-01');
    assert.ok(/^\d+\.\d{2}$/.test(c.dup[1].vDup));
    // com desconto
    const comDesc = D.lerNfeProc(procCobr(v => ({ fat: { nFat: '9', vOrig: reaisC(Math.round(v * 100) + 100), vDesc: '1,00', vLiq: reaisC(Math.round(v * 100)) } }))).cobranca;
    assert.strictEqual(comDesc.fat.vDesc, '1.00');
    assert.deepStrictEqual(comDesc.dup, []);
    // so dup, sem fat
    const soDup = D.lerNfeProc(semFat(procCobr(COBR_2))).cobranca;   // o nucleo exige a fatura com duplicatas; o XML de terceiros pode vir sem ela
    assert.strictEqual(soDup.fat, null);
    assert.strictEqual(soDup.dup.length, 2);
    // sem cobr
    assert.strictEqual(D.lerNfeProc(proc('simples', base()).xml).cobranca, null);
});

test('DANFE: bloco Fatura/Duplicatas', () => {
    const xml = procCobr(COBR_2);
    const d = D.lerNfeProc(xml);
    const h = D.danfeHtml(xml);
    assert.strictEqual(h.split('Fatura / Duplicatas').length - 1, 1);
    d.cobranca.dup.forEach(u => {
        assert.ok(h.includes('>' + u.nDup + '<') || h.includes(u.nDup), u.nDup);
        assert.ok(h.includes(u.dVenc.slice(8) + '/' + u.dVenc.slice(5, 7) + '/' + u.dVenc.slice(0, 4)));
    });
    assert.ok(h.includes('01/01/2027') && h.includes('02/01/2027'));
    const dinh = s => Number(s).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    d.cobranca.dup.forEach(u => assert.ok(h.includes(dinh(u.vDup))));
    assert.ok(h.includes('F-77') && h.includes('Valor original') && h.includes('Valor líquido'));
    const cont = (t, x) => t.split(x).length - 1;
    const semCobr = D.danfeHtml(proc('simples', base()).xml);
    assert.strictEqual(cont(h, 'Desconto'), cont(semCobr, 'Desconto'));   // o rotulo da fatura so existe com vDesc
    assert.ok(h.indexOf('Dados dos produtos') < h.indexOf('Fatura / Duplicatas'));
    assert.ok(h.indexOf('Fatura / Duplicatas') < h.indexOf('Dados adicionais'));
    // so dup: sem linha da fatura
    const h2 = D.danfeHtml(semFat(procCobr(COBR_2)));
    assert.ok(h2.includes('Fatura / Duplicatas'));
    assert.ok(!h2.includes('Valor original') && !h2.includes('Valor líquido'));
    // desconto zerado vira 0,00
    const h3 = D.danfeHtml(procCobr(v => ({ fat: { nFat: '9', vOrig: reaisC(Math.round(v * 100)), vDesc: '0,00', vLiq: reaisC(Math.round(v * 100)) } })));
    assert.strictEqual(h3.split('Desconto').length - 1, cont(semCobr, 'Desconto') + 1);
    assert.ok(h3.includes('0,00'));
    // sem cobr: nada
    assert.ok(!D.danfeHtml(proc('simples', base()).xml).includes('Fatura / Duplicatas'));
});

test('DANFE: 120 duplicatas cabem', () => {
    const xml0 = procCobr(v => ({ fat: { nFat: '1', vOrig: reaisC(Math.round(v * 100)), vLiq: reaisC(Math.round(v * 100)) }, dup: dupsDe(v, 120) }));
    const det = /<det nItem="1">[\s\S]*?<\/det>/.exec(xml0)[0];
    const mk = n => Array.from({ length: n }, (_, i) => det.replace(/<cProd>[^<]*<\/cProd>/, '<cProd>L' + String(i + 1).padStart(3, '0') + '</cProd>')).join('');
    const xml = xml0.replace(/<det nItem=[\s\S]*<\/det>/, mk(40));
    const d = D.lerNfeProc(xml);
    assert.strictEqual(d.cobranca.dup.length, 120);
    const folhas = D.folhasDoDanfe(d);
    folhas.forEach((f, k) => assert.ok(f.reduce((s, i) => s + D.linhasDoItem(i), 0) <= (k === 0 ? D.ITENS_PRIMEIRA : D.ITENS_DEMAIS)));
    assert.strictEqual(folhas.reduce((s, f) => s + f.length, 0), 40);
    const h = D.danfeHtml(xml);
    for (let i = 1; i <= 40; i++) assert.strictEqual(h.split('>L' + String(i).padStart(3, '0') + '<').length - 1, 1);
    assert.strictEqual(h.split('Fatura / Duplicatas').length - 1, 1);
    for (let k = 1; k <= 120; k++) assert.ok(h.includes(String(k).padStart(3, '0')));
    const ultima = h.slice(h.lastIndexOf('<section class="danfe-folha"'));
    assert.ok(ultima.includes('Fatura / Duplicatas') && ultima.includes('Dados adicionais'));
    // 40 itens de 1 linha enchem a 1a folha (40 linhas): o bloco e os adicionais vao para uma folha extra, sem itens, que o comporta
    assert.strictEqual(folhas.length, 2);
    assert.strictEqual(folhas[1].length, 0);
    assert.ok(D.RESERVA_COBRANCA(d.cobranca) <= D.ITENS_DEMAIS * 2);
});

test('DANFE: <cobr/> vazio não desenha bloco nem reserva linhas', () => {
    const { xml } = proc('simples', base());
    const vazio = xml.replace('</transp>', '</transp><cobr/>');
    assert.ok(vazio.includes('<cobr/>'));
    const c = D.lerNfeProc(vazio).cobranca;
    assert.strictEqual(c, null);   // sem fatura nem duplicata e o mesmo que sem cobr
    assert.strictEqual(D.RESERVA_COBRANCA(c), 0);
    assert.strictEqual(D.danfeHtml(vazio), D.danfeHtml(xml));
    const aberto = xml.replace('</transp>', '</transp><cobr></cobr>');
    assert.strictEqual(D.danfeHtml(aberto), D.danfeHtml(xml));
});

test('DANFE: & e < em nFat e nDup saem escapados', () => {
    const xml = procCobr(COBR_2).replace('<nFat>F-77</nFat>', '<nFat>A&amp;B&lt;1</nFat>').replace('<nDup>001</nDup>', '<nDup>X&amp;&lt;Y</nDup>');
    const c = D.lerNfeProc(xml).cobranca;
    assert.strictEqual(c.fat.nFat, 'A&B<1');
    assert.strictEqual(c.dup[0].nDup, 'X&<Y');
    const h = D.danfeHtml(xml);
    assert.ok(h.includes('A&amp;B&lt;1') && h.includes('X&amp;&lt;Y'));
    assert.ok(!h.includes('A&B<1') && !h.includes('X&<Y'));
});

test('RESERVA_COBRANCA: cresce com as linhas de duplicatas', () => {
    const r = n => D.RESERVA_COBRANCA({ fat: {}, dup: Array.from({ length: n }, () => ({})) });
    assert.strictEqual(D.RESERVA_COBRANCA(null), 0);
    assert.ok(r(1) > 0 && r(4) === r(1) && r(5) > r(4) && r(120) > r(60) && r(60) > r(20));
    assert.ok(r(20) >= 4 + Math.ceil(1.4 * 5));   // calibrado no Chromium: caixa rotulada > 1 linha de item
});

// ---------- CNPJ alfanumerico: CODE-128 hibrido A/C e chave com letras ----------
// Decodificador independente: percorre os valores, conhece C (pares), A (ASCII - 32) e as trocas 101 (C->A) e 99 (A->C).
function decodificarHibrido(valores) {
    assert.strictEqual(valores[0], 105);
    assert.strictEqual(valores[valores.length - 1], 106);
    const corpo = valores.slice(1, -2);
    let soma = 105; corpo.forEach((v, i) => { soma += v * (i + 1); });
    assert.strictEqual(valores[valores.length - 2], soma % 103, 'checksum');
    let conj = 'C', texto = '';
    corpo.forEach(v => {
        if (conj === 'C') { if (v === 101) conj = 'A'; else { assert.ok(v <= 99, 'par ' + v); texto += String(v).padStart(2, '0'); } }
        else if (v === 99) conj = 'C';
        else { assert.ok(v <= 63, 'simbolo A ' + v); texto += String.fromCharCode(v + 32); }
    });
    return texto;
}
const chaveAlfa = cnpj => X.chave({ cUF: '35', aamm: '2612', cnpj, mod: '55', serie: 1, nNF: 12, tpEmis: 1, cNF: '40123456' });
const sha = s => require('crypto').createHash('sha256').update(s).digest('hex');

test('code128: só dígitos pares = code128c', () => {
    assert.deepStrictEqual(D.code128('12345678'), D.code128c('12345678'));
    const ch = chaveAlfa('11222333000181');
    assert.deepStrictEqual(D.code128(ch), D.code128c(ch));
});

test('code128: símbolos pela regra da NT', () => {
    const v = t => D.code128(t).valores.slice(0, -2);
    assert.deepStrictEqual(v('12345678'), [105, 12, 34, 56, 78]);
    assert.deepStrictEqual(v('1234A'), [105, 12, 34, 101, 33]);
    assert.throws(() => D.code128('123A'), /CODE-128 híbrido: texto inválido\./);
    assert.deepStrictEqual(v('12345A'), [105, 12, 34, 101, 21, 33]);
    assert.deepStrictEqual(v('1234AB56789C'), [105, 12, 34, 101, 33, 34, 21, 99, 67, 89, 101, 35]);
    assert.deepStrictEqual(v('1234A5678B'), [105, 12, 34, 101, 33, 99, 56, 78, 101, 34]);
    assert.deepStrictEqual(v('1234A567B'), [105, 12, 34, 101, 33, 21, 22, 23, 34]);
    assert.deepStrictEqual(v('1234A56789'), [105, 12, 34, 101, 33, 21, 99, 67, 89]);
    assert.throws(() => D.code128('1234a'), /texto inválido/);
    assert.throws(() => D.code128(''), /texto inválido/);
});

test('checksum128: exemplo da NT e penúltimo valor dos casos gerados', () => {
    assert.strictEqual(D.checksum128([105, 52, 25, 101, 33, 34, 99, 83]), 30);
    ['12345678', '1234A', '12345A', '1234AB56789C', '1234A5678B', '1234A567B', '1234A56789'].forEach(t => {
        const c = D.code128(t);
        assert.strictEqual(c.valores[c.valores.length - 2], D.checksum128(c.valores.slice(0, -2)), t);
    });
});

test('code128: chaves com letras decodificam de volta', () => {
    ['12ABC34501DE35', 'A2B3C4D5E6F735', '12345A678B9035', '123456A7890135', 'ABCDEFGHIJKL80', '1234ABC56789'.slice(0, 12) + '35'].forEach(cnpj => {
        const ch = chaveAlfa(cnpj);
        assert.strictEqual(ch.length, 44);
        assert.strictEqual(ch.slice(6, 20), cnpj);
        const c = D.code128(ch);
        assert.strictEqual(decodificarHibrido(c.valores), ch, cnpj);
        assert.ok(c.valores.every(n => Number.isInteger(n) && n >= 0 && n <= 106));
        assert.match(c.modulos, /^[01]+$/);
        assert.deepStrictEqual(decodificar(c.modulos), c.valores, 'modulos decodificam para os valores');
        assert.ok(c.modulos.endsWith('1100011101011'), 'termina no stop');
        assert.ok(c.modulos.length > D.code128c(chaveAlfa('11222333000181')).modulos.length);
    });
});

test('DANFE: chave numérica igual byte a byte', () => {
    const ch = '35261211222333000181550010000000121401234560';
    assert.strictEqual(chaveAlfa('11222333000181'), ch);
    assert.strictEqual(sha(D.barrasSvg(ch, { altura: 38 })), 'e53d204310e479e9c4c7fb0e758e2d9bc06f387faa3c07b2faedc665ca788e73');
    assert.strictEqual(sha(D.chaveGrupos(ch)), 'e40422785b12bf85fc237dc7f9ac0fccfaea21bca374faaa08dbcb1e9604763a');
    assert.strictEqual(sha(D.danfeHtml(proc('simples', base()).xml, { logo: '' })), '79b0b3f861134c939df3c63481c1c9d5cbef7ecc0652d5615f41bf1ee72b94dc');
});

test('lerNfeProc: chave com letras (com e sem chNFe no protocolo)', () => {
    const ALFA = '12ABC34501DE35';
    const emp = Object.assign(empresa('simples', base()), { cnpj: ALFA });
    const montagem = N.montar({ pedido: PEDIDO, empresa: emp, destinatario: DEST });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    assert.ok(r.ok, JSON.stringify(r.erros));
    assert.strictEqual(r.chave.slice(6, 20), ALFA);
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    const monta = p => '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + p + '</nfeProc>';
    const xml = monta(prot);
    const d = D.lerNfeProc(xml);
    assert.ok(d);
    assert.strictEqual(d.chave, r.chave);
    assert.ok(/[A-Z]/.test(d.chave) && d.chave.length === 44);
    const semCh = D.lerNfeProc(monta(prot.replace(/<chNFe>[^<]*<\/chNFe>/, '')));
    assert.ok(semCh);
    assert.strictEqual(semCh.chave, r.chave);
    const h = D.danfeHtml(xml, { logo: '' });
    assert.ok(h.includes(D.chaveGrupos(r.chave)));
    assert.match(D.chaveGrupos(r.chave), /^\d{4} \d{2}12 ABC3 4501 DE35 /);
    assert.ok(h.includes(D.barrasSvg(r.chave, { altura: 38 })));
    assert.ok(D.code128(r.chave).modulos.length > D.code128c(chaveAlfa('11222333000181')).modulos.length);
    assert.ok(h.includes('12.ABC.345/01DE-35'));
});

// ---------- parte 4b: transportadora completa, placa/ANTT e varios volumes ----------
const TRANSP_VAZIO = '<transp><modFrete>9</modFrete></transp>';
function procTransp(transpXml) {
    const p = proc('simples', base());
    assert.ok(p.xml.includes(TRANSP_VAZIO));
    return p.xml.replace(TRANSP_VAZIO, transpXml);
}
const VOL1 = '<vol><qVol>2</qVol><esp>CAIXA</esp><pesoL>10.500</pesoL><pesoB>12.000</pesoB></vol>';
const TRANSPORTA = '<transporta><CNPJ>12ABC34501DE35</CNPJ><xNome>Transportes Rapido</xNome><IE>123456789</IE><xEnder>Rua T, 9</xEnder><xMun>Campinas</xMun><UF>SP</UF></transporta>';
const VEIC = '<veicTransp><placa>ABC1D23</placa><UF>SP</UF><RNTC>12345678</RNTC></veicTransp>';
const semTags = h => h.replace(/<[^>]*>/g, ' ');

test('DANFE: um volume igual ao de hoje (hash fixado antes da mudanca)', () => {
    const xml = procTransp('<transp><modFrete>1</modFrete>' + TRANSPORTA + VOL1 + '</transp>');
    assert.strictEqual(sha(D.danfeHtml(xml, { logo: '' })), 'cc06e95ee29b0d2712783b3ae39ec87c11a4ace4e48d13fd7b2d63ddd5145f19');
});

test('DANFE: sem transporta e sem vol continua igual ao de hoje', () => {
    assert.strictEqual(sha(D.danfeHtml(proc('simples', base()).xml, { logo: '' })), '79b0b3f861134c939df3c63481c1c9d5cbef7ecc0652d5615f41bf1ee72b94dc');
});

test('resumoVolumes: varios volumes', () => {
    const r = D.resumoVolumes([{ qVol: '2', esp: 'CAIXA', pesoL: '10.500', pesoB: '12.000' }, { qVol: '3', esp: 'CAIXA', pesoL: '4.250', pesoB: '5.000' }]);
    assert.strictEqual(r.qVol, '5');
    assert.strictEqual(r.esp, 'CAIXA');
    assert.strictEqual(r.pesoL, '14.750');
    assert.strictEqual(r.pesoB, '17.000');
    assert.strictEqual(D.resumoVolumes([{ qVol: '1', esp: 'CAIXA' }, { qVol: '1', esp: 'PACOTE' }]).esp, '');
    const m = D.resumoVolumes([{ marca: 'X', nVol: '1' }, { marca: 'X', nVol: '2' }]);
    assert.strictEqual(m.marca, 'X');
    assert.strictEqual(m.nVol, '');
    assert.strictEqual(D.resumoVolumes([{ marca: 'X' }, { marca: 'Y' }]).marca, '');
});

test('resumoVolumes: volume sem o campo deixa o total em branco, sem soma parcial', () => {
    const r = D.resumoVolumes([{ qVol: '2', pesoL: '10.500', pesoB: '12.000' }, { pesoL: '4.250' }, { qVol: '1', pesoL: '1.000', pesoB: '2.000' }]);
    assert.strictEqual(r.qVol, '');
    assert.strictEqual(r.pesoB, '');
    assert.strictEqual(r.pesoL, '15.750');
    assert.strictEqual(D.resumoVolumes([{ qVol: '2' }, { qVol: '3' }]).qVol, '5');
});

test('resumoVolumes: um volume devolve os valores dele; vazio e entradas ruins sem NaN', () => {
    const v = { qVol: '2', esp: 'CAIXA', marca: 'M', nVol: '7', pesoL: '10.500', pesoB: '12.000' };
    assert.deepStrictEqual(D.resumoVolumes([v]), v);
    assert.deepStrictEqual(D.resumoVolumes([]), { qVol: '', esp: '', marca: '', nVol: '', pesoL: '', pesoB: '' });
    assert.deepStrictEqual(D.resumoVolumes(null), { qVol: '', esp: '', marca: '', nVol: '', pesoL: '', pesoB: '' });
    const r = D.resumoVolumes([{ pesoB: '3.000' }, { qVol: '2' }]);
    assert.strictEqual(r.qVol, '');   // um volume sem qVol: total em branco, nunca parcial
    assert.strictEqual(r.pesoL, '');
    assert.strictEqual(r.pesoB, '');
    assert.ok(!JSON.stringify(r).includes('NaN'));
});

test('lerNfeProc: todos os vol e o veiculo', () => {
    const vol = n => '<vol><qVol>' + n + '</qVol><esp>CX</esp></vol>';
    const d = D.lerNfeProc(procTransp('<transp><modFrete>1</modFrete>' + VEIC + vol(1) + vol(2) + vol(3) + '</transp>'));
    assert.strictEqual(d.transp.vols.length, 3);
    assert.strictEqual(d.transp.vol.qVol, '6');
    assert.deepStrictEqual(d.transp.veic, { placa: 'ABC1D23', UF: 'SP', RNTC: '12345678' });
    const sem = D.lerNfeProc(proc('simples', base()).xml);
    assert.strictEqual(sem.transp.veic, null);
    assert.deepStrictEqual(sem.transp.vols, []);
});

test('DANFE: transportadora, placa e ANTT; reboque, vagao, balsa e lacres nao aparecem', () => {
    const xml = procTransp('<transp><modFrete>1</modFrete>' + TRANSPORTA + VEIC + '<reboque><placa>ZZZ9Z99</placa><UF>MG</UF><RNTC>REBANTT1</RNTC></reboque>'
        + '<vol><qVol>2</qVol><esp>CAIXA</esp><pesoL>10.500</pesoL><pesoB>12.000</pesoB><lacres><nLacre>LACREXYZ</nLacre></lacres></vol>'
        + '<vol><qVol>3</qVol><esp>CAIXA</esp><pesoL>4.250</pesoL><pesoB>5.000</pesoB></vol></transp>');
    const t = semTags(D.danfeHtml(xml, { logo: '' }));
    ['12.ABC.345/01DE-35', 'Transportes Rapido', 'ABC1D23', '12345678', 'Campinas', '5 CAIXA', 'Bruto 17,000 kg', 'Líq. 14,750 kg'].forEach(s => assert.ok(t.includes(s), s));
    ['ZZZ9Z99', 'REBANTT1', 'LACREXYZ', 'undefined', 'NaN'].forEach(s => assert.ok(!t.includes(s), s));
    const vagao = semTags(D.danfeHtml(procTransp('<transp><modFrete>1</modFrete><vagao>VAGAO123</vagao></transp>'), { logo: '' }));
    assert.ok(!vagao.includes('VAGAO123'));
    const balsa = semTags(D.danfeHtml(procTransp('<transp><modFrete>1</modFrete><balsa>BALSA456</balsa></transp>'), { logo: '' }));
    assert.ok(!balsa.includes('BALSA456'));
});

test('DANFE: transportadora com CPF e nota sem veiculo nao ganha a linha da placa', () => {
    const cpf = D.danfeHtml(procTransp('<transp><modFrete>0</modFrete><transporta><CPF>52998224725</CPF><xNome>Joao Frete</xNome></transporta></transp>'), { logo: '' });
    assert.ok(semTags(cpf).includes('529.982.247-25'));
    assert.ok(!cpf.includes('Placa'));
    const com = D.danfeHtml(procTransp('<transp><modFrete>1</modFrete>' + VEIC + '</transp>'), { logo: '' });
    assert.ok(com.includes('Placa do veículo') && com.includes('Código ANTT'));
});

test('DANFE: vol sem qVol, pesoB sem pesoL e transp so com modFrete nao mostram NaN nem undefined', () => {
    const cenarios = [
        '<transp><modFrete>1</modFrete><vol><esp>CAIXA</esp></vol></transp>',
        '<transp><modFrete>1</modFrete><vol><pesoB>5.000</pesoB></vol></transp>',
        '<transp><modFrete>1</modFrete><vol><marca>M</marca></vol><vol><qVol>2</qVol></vol></transp>',
        '<transp><modFrete>1</modFrete></transp>',
        '<transp><modFrete>1</modFrete><veicTransp><placa>ABC1D23</placa></veicTransp></transp>'
    ];
    cenarios.forEach(c => {
        const h = D.danfeHtml(procTransp(c), { logo: '' });
        assert.ok(!/NaN|undefined/.test(h), c);
    });
    const so = semTags(D.danfeHtml(procTransp(cenarios[1]), { logo: '' }));
    assert.ok(so.includes('Bruto 5,000 kg') && !so.includes('Líq.'));
});

test('folhasDoDanfe: a placa reserva linhas na 1a folha so quando existe', () => {
    const sem = D.lerNfeProc(proc('simples', base()).xml), com = D.lerNfeProc(procTransp('<transp><modFrete>1</modFrete>' + VEIC + '</transp>'));
    assert.ok(D.RESERVA_VEICULO > 0);
    assert.strictEqual(D.folhasDoDanfe(sem).length, D.folhasDoDanfe(com).length);
});
