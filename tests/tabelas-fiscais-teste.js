'use strict';
// Ajuda dos testes: registra as tabelas fiscais que o nucleo dos produtos fiscais consulta.
// As pequenas e estaveis vem do arquivo oficial gerado; NCM e CEST (grandes) sao falsas e pequenas.
const path = require('path');
const TC = require('../js/tabelas-fiscais-core.js');

const falsa = (nome, titulo, itens) => ({ meta: { nome, titulo, vigente_em: '2026-12-01', gerado_em: '2026-12-01', total: itens.length }, itens });

function registrarTabelasDeTeste() {
    TC.carregar(['origem', 'cst_icms', 'csosn', 'cst_ipi', 'cst_pis_cofins', 'cfop', 'cst_ibscbs', 'cclasstrib', 'ccredpres', 'mod_bc', 'mod_bc_st', 'mot_des_icms', 'uf'],
        { base: path.join(__dirname, '..', 'js', 'tabelas-fiscais') + path.sep });
    TC.registrar('ncm', falsa('ncm', 'NCM', [
        { codigo: '63039200', descricao: 'Cortinas de fibras sinteticas' }, { codigo: '63039100', descricao: 'Cortinas de algodao' },
        { codigo: '63019000', descricao: 'Outras mantas' }, { codigo: '12345678', descricao: 'Item de teste' },
        { codigo: '39253000', descricao: 'Persianas de plastico', inicio: '2020-01-01' },
        { codigo: '99999999', descricao: 'Item vencido', fim: '2020-01-01' }]));
    TC.registrar('cest', falsa('cest', 'CEST', [{ codigo: '1234567', descricao: 'CEST de teste' }]));
    // o CST 010 nao tem cClassTrib liberado na NF-e na tabela oficial: item sintetico so para exercitar o grupo no XML
    const cc = TC.obter('cclasstrib', '000001');
    const ct = require('../js/tabelas-fiscais/cclasstrib.js');
    TC.registrar('cclasstrib', { meta: ct.meta, itens: ct.itens.concat([Object.assign({}, cc, { codigo: '010999', cst: '010', nome: 'sintetico de teste', descricao: 'sintetico de teste' })]) });
    return TC;
}
// Completa o item como o contador faria pelas regras da parte 2a: PIS/COFINS Outr (49 a 99) pedem tipo (aliquota) e CST 00/20/70/90 pedem modBC.
// opcoes.difal: como o contador configura quando ha venda a consumidor final de outra UF (DIFAL na UF de destino)
function completarItem(i, opcoes) {
    if (opcoes && opcoes.difal) Object.assign(i.icms, { p_icms_uf_dest: '18', p_icms_inter: '12', difal_base: 'unica' });
    ['pis', 'cofins'].forEach(n => { if (Number(i[n].cst) >= 49 && !i[n].tipo) { i[n].tipo = 'aliq'; if (i[n].aliq === '') i[n].aliq = '0'; } });
    if ((['00', '20', '70'].includes(i.icms.cod) || (i.icms.cod === '90' && i.icms.p_icms !== '')) && !i.icms.mod_bc) i.icms.mod_bc = '3';
    return i;
}
module.exports = { registrarTabelasDeTeste, completarItem, TC };
