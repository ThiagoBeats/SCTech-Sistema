'use strict';
// Gera a tabela de meios de pagamento (tPag) a partir da planilha oficial do Portal da NF-e
// ("Tabela de Meios de pagamento", .xlsx). O portal exige cookie de sessao, entao o download e manual
// (URL_LISTA); salvar em fontes/tpag-AAAA-MM-DD.xlsx (AAAA-MM-DD = data de publicacao no portal).
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { lerXlsx } = require('../xlsx-min');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const URL_LISTA = 'https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=/NJarYc9nus=';
const DIR_FONTES = path.join(__dirname, 'fontes');
const REGRA = { formato: /^\d{2}$/, minimo: 15 };
const vazia = x => x == null || String(x).trim() === '';

// linhas: aba da planilha (titulo, cabecalho tPag/Descricao/dIniVig/dFimVig/Observacoes, dados) -> itens
function montar(linhas) {
    if (!Array.isArray(linhas)) throw new Error('tPag: planilha invalida');
    const i = linhas.findIndex(l => l && l.some(c => String(c == null ? '' : c).trim() === 'tPag'));
    if (i < 0) throw new Error('tPag: cabecalho tPag nao encontrado');
    const cab = linhas[i].map(c => String(c == null ? '' : c).trim());
    comum.exigirColunas(cab, ['tPag', 'Descrição', 'dIniVig', 'dFimVig']);
    const col = n => cab.indexOf(n), obs = cab.indexOf('Observações');
    const itens = [];
    for (const l of linhas.slice(i + 1)) {
        if (!l || vazia(l[col('tPag')])) continue;
        const item = { codigo: String(l[col('tPag')]).trim(), descricao: comum.textoPuro(l[col('Descrição')] || '').trim() };
        if (!vazia(l[col('dIniVig')])) item.inicio = comum.isoDeSerial(l[col('dIniVig')]);
        if (!vazia(l[col('dFimVig')])) item.fim = comum.isoDeSerial(l[col('dFimVig')]);
        if (obs >= 0 && !vazia(l[obs])) item.observacao = comum.textoPuro(l[obs]).trim();
        itens.push(item);
    }
    return itens;
}

function maisRecente(dirFontes) {
    const arqs = fs.readdirSync(dirFontes).filter(f => /^tpag-\d{4}-\d{2}-\d{2}\.xlsx$/.test(f)).sort();
    if (!arqs.length) throw new Error('Nenhuma fonte fontes/tpag-AAAA-MM-DD.xlsx encontrada');
    return arqs[arqs.length - 1];
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const dirFontes = opcoes.dirFontes || DIR_FONTES;
    const arquivo = opcoes.arquivo || maisRecente(dirFontes);
    const w = lerXlsx(path.join(dirFontes, arquivo));
    if (!w.ordem.length) throw new Error('tPag: planilha sem abas');
    const itens = montar(w.abas[w.ordem[0]]);
    const data = arquivo.slice(5, 15);
    const meta = {
        titulo: TITULOS.tpag, fonte: 'Portal Nacional da NF-e - Tabela de Meios de pagamento, publicada em ' + data + ' (fontes/' + arquivo + ')',
        url: URL_LISTA, ato_ou_versao: 'Tabela de Meios de pagamento (publicada em ' + data + ')', vigente_em: '', gerador: 'gerar-tpag'
    };
    return comum.escreverTabela('tpag', meta, itens, Object.assign({ dir: opcoes.dir }, REGRA));
}

module.exports = { montar, gerar, REGRA, URL_LISTA };

if (require.main === module) {
    try { console.log('gerar-tpag: ' + gerar()); } catch (e) { console.error('gerar-tpag: ' + e.message); process.exit(1); }
}
