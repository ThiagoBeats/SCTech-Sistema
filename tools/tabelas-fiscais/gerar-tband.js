'use strict';
// Gera a tabela de bandeiras de cartao (tBand) a partir da planilha oficial do Portal da NF-e
// ("Tabela de bandeiras das Operadoras de cartao de credito e/ou debito", .xlsx). O portal exige cookie de sessao, entao o download e manual
// (URL_LISTA); salvar em fontes/tband-AAAA-MM-DD.xlsx (AAAA-MM-DD = data de publicacao no portal).
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { lerXlsx } = require('../xlsx-min');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const URL_LISTA = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=HoyGo5PttVk=';
const DIR_FONTES = path.join(__dirname, 'fontes');
const REGRA = { formato: /^\d{2}$/, minimo: 28 };
const vazia = x => x == null || String(x).trim() === '';

// linhas: aba da planilha (titulo, cabecalho tBand/Operadora/dIniVig/dFimVig, dados) -> itens
function montar(linhas) {
    if (!Array.isArray(linhas)) throw new Error('tBand: planilha invalida');
    const i = linhas.findIndex(l => l && l.some(c => String(c == null ? '' : c).trim() === 'tBand'));
    if (i < 0) throw new Error('tBand: cabecalho tBand nao encontrado');
    const cab = linhas[i].map(c => String(c == null ? '' : c).trim());
    comum.exigirColunas(cab, ['tBand', 'Operadora', 'dIniVig', 'dFimVig']);
    const col = n => cab.indexOf(n);
    const itens = [];
    for (const l of linhas.slice(i + 1)) {
        if (!l || vazia(l[col('tBand')])) continue;
        const item = { codigo: String(l[col('tBand')]).trim(), descricao: comum.textoPuro(l[col('Operadora')] || '').trim() };
        if (!vazia(l[col('dIniVig')])) item.inicio = comum.isoDeSerial(l[col('dIniVig')]);
        if (!vazia(l[col('dFimVig')])) item.fim = comum.isoDeSerial(l[col('dFimVig')]);
        itens.push(item);
    }
    return itens;
}

function maisRecente(dirFontes) {
    const arqs = fs.readdirSync(dirFontes).filter(f => /^tband-\d{4}-\d{2}-\d{2}\.xlsx$/.test(f)).sort();
    if (!arqs.length) throw new Error('Nenhuma fonte fontes/tband-AAAA-MM-DD.xlsx encontrada');
    return arqs[arqs.length - 1];
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const dirFontes = opcoes.dirFontes || DIR_FONTES;
    const arquivo = opcoes.arquivo || maisRecente(dirFontes);
    const w = lerXlsx(path.join(dirFontes, arquivo));
    if (!w.ordem.length) throw new Error('tBand: planilha sem abas');
    const itens = montar(w.abas[w.ordem[0]]);
    const data = arquivo.slice(6, 16);
    const meta = {
        titulo: TITULOS.tband, fonte: 'Portal Nacional da NF-e - Tabela de bandeiras de cartao, publicada em ' + data + ' (fontes/' + arquivo + ')',
        url: URL_LISTA, ato_ou_versao: 'Tabela de bandeiras de cartao (publicada em ' + data + ')', vigente_em: '', gerador: 'gerar-tband'
    };
    return comum.escreverTabela('tband', meta, itens, Object.assign({ dir: opcoes.dir }, REGRA));
}

module.exports = { montar, gerar, REGRA, URL_LISTA };

if (require.main === module) {
    try { console.log('gerar-tband: ' + gerar()); } catch (e) { console.error('gerar-tband: ' + e.message); process.exit(1); }
}
