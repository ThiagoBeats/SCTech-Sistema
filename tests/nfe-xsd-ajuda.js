'use strict';
// Ajuda dos testes de XML da NF-e: assinatura ficticia, validacao no XSD offline, fixtures e nota base.
const assert = require('node:assert');
const X = require('../js/nfe-xml-core.js');
require('./tabelas-fiscais-teste.js').registrarTabelasDeTeste();
const N = require('../js/nota-pedido-core.js');
const P = require('../js/produtos-fiscais-core.js');
const NC = require('../js/nfe-calculo-core.js');
const NI = require('../js/nota-ibs-item-core.js');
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
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', cativ_sn: '01',
        ibscbs_cst: '000', cclasstrib: '000001'   // Regime Normal exige o IBS/CBS no produto (2b)
    }, extra));
    ['pis', 'cofins'].forEach(n => { if (Number(i[n].cst) >= 49 && !i[n].tipo) { i[n].tipo = 'aliq'; if (i[n].aliq === '') i[n].aliq = '0'; } });
    if ((['00', '20', '70'].includes(i.icms.cod) || (i.icms.cod === '90' && i.icms.p_icms !== '')) && !i.icms.mod_bc) i.icms.mod_bc = '3';
    return i;
};
// data (AAAA-MM-DD, opcional): vigencia das tabelas na hora de conferir (ex.: credito presumido so existe a partir de 2027)
const estadoEm = (data, regime, ...itens) => {
    const todos = { itens: itens.map(P.normalizarItem) };
    return { itens: todos.itens.map(i => i.usa_produto ? i : P.conferir(i, 'teste', new Date('2026-12-17T10:00:00Z'), todos, regime, data ? { data } : undefined)) };
};
const estadoCom = (regime, ...itens) => estadoEm(undefined, regime, ...itens);
const TRIB = { ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' };
const empresa = (regime, item, extra) => { const { dataConf, ...resto } = extra || {}; return Object.assign({
    cnpj: '11222333000181', razao_social: 'Cortinas LTDA', nome_fantasia: 'Cortinas', cep: '01001000', logradouro: 'Rua A', numero: '10', bairro: 'Centro',
    cidade: 'Sao Paulo', uf: 'SP', municipio_ibge: '3550308', inscricao_estadual: '123456789012', regime,
    nfe: { natureza_operacao: 'Venda de mercadoria', emite: true, trib: TRIB }, produtos_fiscais: estadoEm(dataConf, regime, item)
}, resto); };
const DEST = { nome: 'Maria da Silva', doc: '529.982.247-25', ie: '', cep: '01001-000', rua: 'Rua B', numero: '5', complemento: '', bairro: 'Centro', cidade: 'Sao Paulo', uf: 'SP', ibge: '3550308' };
const amb = (nome, valor) => ({ amb: nome, largura: 2, altura: 2.5, tecidos: [{ total_material: valor }] });
const PEDIDO = { id: 7, valor: 4500, maoObra: 600, desconto_valor: 500, ambientes: [amb('Sala', 1000), amb('Quarto', 3000)], itens: [{ materialId: 'm1', nome: 'Trilho', quantidade: 1, unidade: 'un', subtotal: 400 }] };
const DH = new Date('2026-12-17T13:00:00Z');   // 2026-12-17T09:58:00-03:00

// Valores dos grupos da reforma por item (extra.ibsItem: { [chaveDaLinha]: {...} }, como NotaPedidoCore.montar({ ibsItem }) da Task 4 da 3c1).
// Enquanto o montar nao os trata, o calculo do item e refeito aqui com ibsItem e item; depois da Task 4 isto so repete o mesmo resultado.
function aplicarIbsItem(montagem, emp, destinatario, extra) {
    const mapa = extra && extra.ibsItem;
    if (!mapa || typeof mapa !== 'object') return;
    const nfe = emp.nfe || {}, trib = nfe.trib || {};
    const aliqIbs = emp.regime === 'normal' ? { p_ibs_uf: trib.p_ibs_uf, p_ibs_mun: trib.p_ibs_mun, p_cbs: trib.p_cbs } : undefined;
    const data = (extra && extra.data) || '2026-12-17';
    montagem.linhas.forEach((l, i) => {
        if (!l.produto) return;
        const ibsItem = NI.normalizar(mapa[l.chave]);
        const item = l.nItem || i + 1;
        l.calculo = NC.calcularItem({ linha: l, produto: l.produto, regime: emp.regime, op: montagem.operacao, ufDest: String(destinatario.uf).toUpperCase(), aliqIbs, data, ibsItem, item });
        if (!NI.vazio(ibsItem)) l.ibsItem = ibsItem;
    });
    montagem.bloqueios = montagem.bloqueios.filter(m => !/Item undefined:/.test(m));
}

function gerar(emp, extra) {
    const dest = (extra && extra.destinatario) || DEST;
    const montagem = N.montar({ pedido: (extra && extra.pedido) || PEDIDO, empresa: emp, destinatario: dest, data: extra && extra.data,
        operacao: extra && extra.operacao, cfops: extra && extra.cfops, detExport: extra && extra.detExport, ibsItem: extra && extra.ibsItem });
    aplicarIbsItem(montagem, emp, dest, extra);
    const r = X.montar(Object.assign({
        montagem, destinatario: dest, pedidoId: 7, empresa: emp, numero: 12, serie: 1, cnf: '40123456', dhEmi: DH, ambiente: 'homologacao',
        pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0'
    }, extra));
    return { montagem, r };
}

// chaves de linha da nota (monta sem ibsItem): para o teste indicar os valores de cada item
function chavesDeLinha(emp, extra) {
    const dest = (extra && extra.destinatario) || DEST;
    const montagem = N.montar({ pedido: (extra && extra.pedido) || PEDIDO, empresa: emp, destinatario: dest, data: extra && extra.data,
        operacao: extra && extra.operacao, cfops: extra && extra.cfops });
    return montagem.linhas.map(l => l.chave);
}

// Nota completa e valida (montada pelo codigo atual) com o <ICMS> do item trocado pelo XML informado.
// So o XSD e testado aqui: o XSD nao liga o grupo de ICMS ao regime.
function notaComIcms(icmsXml, itemOverrides) {
    const g = gerar(empresa('simples', base(itemOverrides || {})));
    if (!g.r.ok) throw new Error('nota base invalida: ' + JSON.stringify(g.r.erros));
    if (!/<ICMS>.*?<\/ICMS>/.test(g.r.xml)) throw new Error('nota base sem <ICMS>');
    const xml = g.r.xml.replace(/<ICMS>.*?<\/ICMS>/, () => icmsXml);
    return { xml, chave: g.r.chave };
}

module.exports = { comAssinatura, noXsd, base, estadoCom, TRIB, empresa, DEST, amb, PEDIDO, DH, gerar, chavesDeLinha, notaComIcms };
