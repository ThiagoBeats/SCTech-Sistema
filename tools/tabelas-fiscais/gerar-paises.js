'use strict';
// Gera a tabela de paises (cPais, codigo Bacen) a partir da planilha oficial do Portal da NF-e
// ("Tabela de Paises - Ref. NT 2018.003 v1.01", formato .ods). A planilha fica em fontes/ (o portal exige
// cookie de sessao, entao o download e manual: URL_LISTA, item "Tabela de Paises"); este gerador le o arquivo local.
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { lerZip } = require('../xlsx-min');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const URL_LISTA = 'https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=/NJarYc9nus=';
const URL_FONTE = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=PfPDd6dW200=';
const ARQUIVO = path.join(__dirname, 'fontes', 'paises-nt2018003-v1.01.ods');
const ABA = 'cPais_2';
const REGRA = { formato: /^\d{4}$/, minimo: 200 };

function textoDaCelula(corpo) {
    return corpo.replace(/<text:s\b[^>]*\/>/g, ' ').replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

// content.xml do .ods -> { nomeDaAba: [[celulas da linha]] } (so as 5 primeiras colunas)
function lerAbas(xml) {
    const abas = {};
    for (const [, nome, corpo] of xml.matchAll(/<table:table [^>]*table:name="([^"]*)"[^>]*>([\s\S]*?)<\/table:table>/g)) {
        const linhas = [];
        for (const r of corpo.matchAll(/<table:table-row\b[^>]*?(?:\/>|>([\s\S]*?)<\/table:table-row>)/g)) {
            const v = [];
            for (const c of (r[1] || '').matchAll(/<table:(?:covered-)?table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:covered-)?table-cell>)/g)) {
                const rep = Number((c[1].match(/number-columns-repeated="(\d+)"/) || [])[1] || 1);
                const t = textoDaCelula(c[2] || '').trim();
                for (let k = 0; k < Math.min(rep, 6) && v.length < 5; k++) v.push(t);
            }
            if (v.some(x => x)) linhas.push(v);
        }
        abas[nome] = linhas;
    }
    return abas;
}

function isoDeBr(s) {
    if (!s) return '';
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
    if (!m) throw new Error('Paises: data fora do formato dd/mm/aaaa: ' + s);
    return m[3] + '-' + m[2] + '-' + m[1];
}

// linhas: [cPais, Nome Pais, SITUACAO, Data Inicio, Data Fim] com cabecalho; codigo repetido so e aceito
// quando a situacao e "APENAS ALTERACAO DE NOME" (vale a ultima linha, o nome novo).
function montar(linhas) {
    const i = linhas.findIndex(l => l[0] === 'cPais');
    if (i < 0) throw new Error('Paises: cabecalho cPais nao encontrado');
    const cab = linhas[i];
    comum.exigirColunas(cab, ['cPais', 'Nome País', 'SITUAÇÃO', 'Data Início', 'Data Fim']);
    const col = n => cab.indexOf(n);
    const mapa = new Map();
    for (const l of linhas.slice(i + 1)) {
        if (!/^\d+$/.test(l[col('cPais')] || '')) throw new Error('Paises: codigo invalido: ' + JSON.stringify(l[col('cPais')]));
        const codigo = l[col('cPais')].padStart(4, '0');
        const item = { codigo, descricao: (l[col('Nome País')] || '').replace(/\s+/g, ' ').trim() };
        const ini = isoDeBr(l[col('Data Início')]), fim = isoDeBr(l[col('Data Fim')]);
        if (ini) item.inicio = ini;
        if (fim) item.fim = fim;
        if (mapa.has(codigo) && !/ALTERA[ÇC][ÃA]O DE NOME/i.test(l[col('SITUAÇÃO')] || '')) throw new Error('Paises: codigo duplicado: ' + codigo);
        mapa.set(codigo, item);
    }
    return Array.from(mapa.values());
}

function lerArquivo(caminho) {
    const z = lerZip(caminho);
    if (!z['content.xml']) throw new Error('Paises: content.xml ausente no .ods');
    const abas = lerAbas(z['content.xml'].toString('utf8'));
    if (!abas[ABA]) throw new Error('Paises: aba ' + ABA + ' ausente (estrutura mudou?)');
    return abas[ABA];
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const itens = montar(lerArquivo(opcoes.arquivo || ARQUIVO));
    const meta = {
        titulo: TITULOS.paises, fonte: 'Portal Nacional da NF-e - Tabela de Paises (codigo Bacen), Ref. NT 2018.003 v1.01 (fontes/paises-nt2018003-v1.01.ods)',
        url: URL_LISTA, ato_ou_versao: 'NT 2018.003 v1.01 (atualizada em 12/04/2019)', vigente_em: '', gerador: 'gerar-paises'
    };
    return comum.escreverTabela('paises', meta, itens, Object.assign({ dir: opcoes.dir }, REGRA));
}

module.exports = { lerAbas, montar, lerArquivo, gerar, REGRA, URL_FONTE };

if (require.main === module) {
    try { console.log('gerar-paises: ' + gerar()); } catch (e) { console.error('gerar-paises: ' + e.message); process.exit(1); }
}
