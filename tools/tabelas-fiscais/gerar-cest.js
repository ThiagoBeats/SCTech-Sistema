'use strict';
// Gera a tabela CEST a partir do Convenio ICMS 142/18 (texto consolidado no site do CONFAZ, HTML).
// A pagina inteira fica salva em fontes/cest/; o gerador separa os anexos (I a XXVII), descarta
// as redacoes antigas e os itens REVOGADO, e junta as NCM de um mesmo CEST. Baixa a fonte, salvo com --local.
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const URL_FONTE = 'https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV142_18';
const DIR_FONTES = path.join(__dirname, 'fontes', 'cest');
const REGRA = { formato: /^\d{7}$/, minimo: 900 };
// Remissao que antecede uma linha dizendo que ela nao e mais a redacao vigente.
const REDACAO_ANTIGA = /Reda[çc][ãa]o (original|anterior)|sem efeitos|sem feitos|efeitos de [\d.]+\s*a\s*[\d.]+|efeitos at[ée]/i;
const CABECALHO_ANEXO = /<p class="A6-1Subtitulo">ANEXO ([IVX]+)<\/p>\s*<p class="A6-1Subtitulo">([^<]*)<\/p>/g;
const texto = s => comum.textoPuro(s).trim();

// Pagina inteira -> um HTML por anexo de mercadorias (anexo I = segmentos, II a XXVII = CEST).
// Os anexos seguintes (formulario e relacao de contribuintes) nao trazem tabela de CEST.
function dividirAnexos(pagina) {
    const cab = [...String(pagina).matchAll(CABECALHO_ANEXO)];
    if (!cab.length) throw new Error('CEST: nenhum anexo encontrado na pagina (estrutura mudou?)');
    const fim = cab.findIndex(m => /^(FORMUL|RELA[ÇC])/i.test(m[2]));
    const uteis = fim < 0 ? cab : cab.slice(0, fim);
    return uteis.map((m, i) => pagina.slice(m.index, i + 1 < cab.length ? cab[i + 1].index : pagina.length));
}

function linhasDe(html) {
    const out = [];
    let rem = '';
    for (const r of html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
        const a8 = [...r[1].matchAll(/<p class="A8-[^"]*">([\s\S]*?)<\/p>/g)].map(m => texto(m[1])).join(' ');
        if (a8) rem = a8;
        const tds = [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => texto(m[1]));
        out.push({ tds, antiga: /verde/.test(r[1]) || REDACAO_ANTIGA.test(rem), cabecalho: !!a8 });
        if (!a8) rem = '';
    }
    return out;
}

// Anexo I: item | nome do segmento | codigo do segmento -> { '01': 'Autopecas', ... }
function segmentos(html) {
    const seg = {};
    for (const l of linhasDe(html)) {
        if (l.tds.length === 3 && /^\d{2}$/.test(l.tds[2])) seg[l.tds[2]] = l.tds[1];
    }
    return seg;
}

function ncmsDe(txt, cest) {
    if (/^Cap[íi]tulos?\b/i.test(txt)) return { ncms: [], capitulos: txt };
    const ncms = [];
    for (const tok of txt.split(/\s+/).filter(Boolean)) {
        const t = tok.replace(/,$/, '');
        if (!/^\d[\d.]*$/.test(t)) throw new Error('CEST ' + cest + ': NCM fora do formato: ' + JSON.stringify(txt));
        ncms.push(t.replace(/\./g, ''));
    }
    return { ncms };
}

// htmlAnexos: HTML de cada anexo (de dividirAnexos), incluindo o anexo I (segmentos) -> itens
function montar(htmlAnexos) {
    if (!Array.isArray(htmlAnexos) || !htmlAnexos.length) throw new Error('CEST: nenhum anexo informado');
    const anexoI = htmlAnexos.find(h => /SEGMENTOS DE MERCADORIAS/.test(h));
    if (!anexoI) throw new Error('CEST: anexo I (segmentos de mercadorias) ausente');
    const seg = segmentos(anexoI);
    if (!Object.keys(seg).length) throw new Error('CEST: tabela de segmentos vazia no anexo I');
    const porCest = new Map();
    for (const html of htmlAnexos) {
        if (html === anexoI) continue;
        for (const l of linhasDe(html)) {
            if (l.tds.length < 4 || !/^\d{2}\.\d{3}\.\d{2}$/.test(l.tds[1])) continue;
            if (l.antiga || l.tds[3] === 'REVOGADO') continue;
            const codigo = l.tds[1].replace(/\./g, '');
            if (!porCest.has(codigo)) porCest.set(codigo, []);
            porCest.get(codigo).push({ descricao: l.tds[3], ...ncmsDe(l.tds[2], l.tds[1]) });
        }
    }
    const itens = [];
    for (const [codigo, linhas] of porCest) {
        const segmento = seg[codigo.slice(0, 2)];
        if (!segmento) throw new Error('CEST ' + codigo + ': segmento ' + codigo.slice(0, 2) + ' nao existe no anexo I');
        // varias linhas do mesmo CEST (uma por grupo de NCM, e o anexo XXVII repete os demais): 1a descricao vence,
        // mas os NCMs e capitulos de todas as linhas do CEST entram (algumas linhas trazem redacao diferente)
        const descricao = linhas[0].descricao;
        const ncms = [], caps = [];
        for (const l of linhas) {
            for (const n of l.ncms) if (!ncms.includes(n)) ncms.push(n);
            if (l.capitulos && !caps.includes(l.capitulos)) caps.push(l.capitulos);
        }
        const item = { codigo, descricao, segmento, ncms };
        if (caps.length) item.capitulos = caps.join('; ');
        itens.push(item);
    }
    return itens;
}

function maisRecente(dirFontes) {
    const arqs = fs.existsSync(dirFontes) ? fs.readdirSync(dirFontes).filter(f => /^cv142-18-\d{4}-\d{2}-\d{2}\.html$/.test(f)).sort() : [];
    if (!arqs.length) throw new Error('Nenhuma fonte fontes/cest/cv142-18-AAAA-MM-DD.html encontrada');
    return arqs[arqs.length - 1];
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const dirFontes = opcoes.dirFontes || DIR_FONTES;
    const arquivo = opcoes.arquivo || maisRecente(dirFontes);
    const pagina = fs.readFileSync(path.join(dirFontes, arquivo), 'utf8');
    const itens = montar(dividirAnexos(pagina));
    const data = arquivo.slice(9, 19);
    const meta = {
        titulo: TITULOS.cest, fonte: 'CONFAZ - Convenio ICMS 142/18, texto consolidado (anexos I a XXVII), baixado em ' + data + ' (fontes/cest/' + arquivo + ')',
        url: URL_FONTE, ato_ou_versao: 'Convenio ICMS 142/18 consolidado', vigente_em: '', gerador: 'gerar-cest'
    };
    return comum.escreverTabela('cest', meta, itens, Object.assign({ dir: opcoes.dir }, REGRA, opcoes.minimo != null ? { minimo: opcoes.minimo } : {}));
}

module.exports = { dividirAnexos, segmentos, montar, gerar, URL_FONTE, REGRA };

if (require.main === module) {
    (async () => {
        let arquivo;
        if (!process.argv.includes('--local')) {
            arquivo = 'cv142-18-' + comum.hojeISO() + '.html';
            await comum.baixar(URL_FONTE, path.join(DIR_FONTES, arquivo));
        }
        console.log('gerar-cest: ' + gerar({ arquivo }));
    })().catch(e => { console.error('gerar-cest: ' + e.message); process.exit(1); });
}
