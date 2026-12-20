'use strict';
// Gera a tabela NCM a partir do JSON publico do Siscomex (Classif). Baixa a fonte, salvo com --local.
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const URL_FONTE = 'https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json?perfil=PUBLICO';
const DIR_FONTES = path.join(__dirname, 'fontes');
const REGRA = { formato: /^\d{8}$/, minimo: 9000 };

function isoDeBr(s) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s || ''));
    if (!m) throw new Error('Data fora do formato dd/mm/aaaa na fonte NCM: ' + JSON.stringify(s));
    return m[3] + '-' + m[2] + '-' + m[1];
}
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '(': '⁽', ')': '⁾' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉' };
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// A fonte traz HTML (<i>, <sup>, <sub>); a tabela guarda texto puro.
function textoPuro(s) {
    return String(s)
        .replace(/<sup>([\s\S]*?)<\/sup>/gi, (_, x) => /^[0-9+()-]+$/.test(x) ? x.replace(/./g, c => SUP[c]) : x)
        .replace(/<sub>([\s\S]*?)<\/sub>/gi, (_, x) => /^[0-9]+$/.test(x) ? x.replace(/./g, c => SUB[c]) : x)
        .replace(/<[^>]*>/g, '')
        .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, h, n) => {
            if (d) return String.fromCodePoint(Number(d));
            if (h) return String.fromCodePoint(parseInt(h, 16));
            return Object.prototype.hasOwnProperty.call(ENTIDADES, n.toLowerCase()) ? ENTIDADES[n.toLowerCase()] : m;
        })
        .replace(/\s+/g, ' ');
}
const semTracos = d => textoPuro(d).replace(/^[\s-]+/, '').trim();

// json: conteudo do download do Siscomex -> itens { codigo, descricao, inicio, fim? }
function montar(json) {
    if (!json || !Array.isArray(json.Nomenclaturas)) throw new Error('NCM: fonte sem a lista Nomenclaturas (estrutura mudou?)');
    const porDigitos = new Map();
    for (const n of json.Nomenclaturas) {
        if (typeof n.Codigo !== 'string' || typeof n.Descricao !== 'string') throw new Error('NCM: registro sem Codigo/Descricao');
        porDigitos.set(n.Codigo.replace(/\./g, ''), n);
    }
    const itens = [];
    for (const [digitos, n] of porDigitos) {
        if (digitos.length !== 8) continue;
        const partes = [];
        for (const tam of [2, 4, 5, 6, 7]) {
            const anc = porDigitos.get(digitos.slice(0, tam));
            if (anc) partes.push(semTracos(anc.Descricao));
        }
        partes.push(semTracos(n.Descricao));
        const item = { codigo: digitos, descricao: partes.join(' › '), inicio: isoDeBr(n.Data_Inicio) };
        const fim = isoDeBr(n.Data_Fim);
        if (fim !== '9999-12-31') item.fim = fim;
        itens.push(item);
    }
    return itens;
}

function metaDe(json, dataDownload, nomeArquivo) {
    const m = /(\d{2}\/\d{2}\/\d{4})/.exec(json.Data_Ultima_Atualizacao_NCM || '');
    if (!m) throw new Error('NCM: Data_Ultima_Atualizacao_NCM ausente ou fora do formato');
    if (!json.Ato) throw new Error('NCM: campo Ato ausente');
    return {
        titulo: TITULOS.ncm,
        fonte: 'Siscomex - Portal Unico, Classif (nomenclatura publica), baixado em ' + dataDownload + ' (fontes/' + nomeArquivo + ')',
        url: URL_FONTE, ato_ou_versao: json.Ato, vigente_em: isoDeBr(m[1]), gerador: 'gerar-ncm'
    };
}

function maisRecente(dirFontes) {
    const arqs = fs.readdirSync(dirFontes).filter(f => /^ncm-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    if (!arqs.length) throw new Error('Nenhuma fonte fontes/ncm-AAAA-MM-DD.json encontrada');
    return arqs[arqs.length - 1];
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const dirFontes = opcoes.dirFontes || DIR_FONTES;
    const arquivo = opcoes.arquivo || maisRecente(dirFontes);
    const json = JSON.parse(fs.readFileSync(path.join(dirFontes, arquivo), 'utf8'));
    const itens = montar(json);
    const meta = metaDe(json, arquivo.slice(4, 14), arquivo);
    return comum.escreverTabela('ncm', meta, itens, Object.assign({ dir: opcoes.dir }, REGRA, opcoes.minimo != null ? { minimo: opcoes.minimo } : {}));
}

module.exports = { textoPuro, montar, metaDe, gerar, URL_FONTE, REGRA };

if (require.main === module) {
    (async () => {
        let arquivo;
        if (!process.argv.includes('--local')) {
            arquivo = 'ncm-' + comum.hojeISO() + '.json';
            await comum.baixar(URL_FONTE, path.join(DIR_FONTES, arquivo));
        }
        console.log('gerar-ncm: ' + gerar({ arquivo }));
    })().catch(e => { console.error('gerar-ncm: ' + e.message); process.exit(1); });
}
