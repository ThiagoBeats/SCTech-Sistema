'use strict';
// Gera a tabela CFOP a partir da planilha oficial do Portal da NF-e ("Tabela de CFOP", IT 2023.002, .xlsx).
// O portal exige cookie de sessao, entao o download e manual (URL_LISTA, item "Tabela de CFOP" mais recente);
// salvar em fontes/cfop-it2023002-vX.XX-AAAA-MM-DD.xlsx (AAAA-MM-DD = data de publicacao no portal).
// Este gerador le o arquivo mais recente. Titulos de grupo (x.000, x.100...) nao existem na planilha.
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { lerXlsx } = require('../xlsx-min');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const URL_LISTA = 'https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=/NJarYc9nus=';
const DIR_FONTES = path.join(__dirname, 'fontes');
const REGRA = { formato: /^[1-7]\d{3}$/, minimo: 500 };

// linhas: [cabecalho, ...dados] da aba CFOP -> itens { codigo, descricao, inicio, fim? }
function montar(linhas) {
    if (!Array.isArray(linhas) || !linhas.length) throw new Error('CFOP: planilha vazia');
    const cab = linhas[0].map(c => String(c == null ? '' : c).trim());
    comum.exigirColunas(cab, ['CFOP', 'Início de vigência', 'Fim de vigência', 'Título do CFOP']);
    const col = n => cab.indexOf(n);
    const itens = [];
    for (const l of linhas.slice(1)) {
        if (!l || !l.some(x => x != null && String(x).trim() !== '')) continue;
        const codigo = String(l[col('CFOP')] == null ? '' : l[col('CFOP')]).trim().replace(/\./g, '');
        if (/^[1-7]\d00$/.test(codigo)) continue; // titulo de grupo (1.000, 1.100...), nao e CFOP
        const item = { codigo, descricao: comum.textoPuro(l[col('Título do CFOP')] || '').trim().replace(/\.$/, '') };
        const ini = l[col('Início de vigência')], fim = l[col('Fim de vigência')];
        if (ini != null && String(ini).trim() !== '') item.inicio = comum.isoDeSerial(ini);
        if (fim != null && String(fim).trim() !== '') item.fim = comum.isoDeSerial(fim);
        itens.push(item);
    }
    return itens;
}

function maisRecente(dirFontes) {
    const arqs = fs.readdirSync(dirFontes).filter(f => /^cfop-it2023002-v[\d.]+-\d{4}-\d{2}-\d{2}\.xlsx$/.test(f)).sort();
    if (!arqs.length) throw new Error('Nenhuma fonte fontes/cfop-it2023002-vX.XX-AAAA-MM-DD.xlsx encontrada');
    return arqs[arqs.length - 1];
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const dirFontes = opcoes.dirFontes || DIR_FONTES;
    const arquivo = opcoes.arquivo || maisRecente(dirFontes);
    const m = /^cfop-it2023002-v([\d.]+)-(\d{4}-\d{2}-\d{2})\.xlsx$/.exec(arquivo);
    if (!m) throw new Error('CFOP: nome de fonte fora do padrao: ' + arquivo);
    const w = lerXlsx(path.join(dirFontes, arquivo));
    if (!w.abas.CFOP) throw new Error('CFOP: aba CFOP ausente (estrutura mudou?)');
    const itens = montar(w.abas.CFOP);
    const meta = {
        titulo: TITULOS.cfop, fonte: 'Portal Nacional da NF-e - Tabela de CFOP (IT 2023.002), publicada em ' + m[2] + ' (fontes/' + arquivo + ')',
        url: URL_LISTA, ato_ou_versao: 'IT 2023.002 v' + m[1] + ' (publicada em ' + m[2] + ')', vigente_em: '', gerador: 'gerar-cfop'
    };
    return comum.escreverTabela('cfop', meta, itens, Object.assign({ dir: opcoes.dir }, REGRA));
}

module.exports = { montar, gerar, REGRA, URL_LISTA };

if (require.main === module) {
    try { console.log('gerar-cfop: ' + gerar()); } catch (e) { console.error('gerar-cfop: ' + e.message); process.exit(1); }
}
