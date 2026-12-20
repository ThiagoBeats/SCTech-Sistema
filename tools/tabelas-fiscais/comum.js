'use strict';
// Infra comum dos geradores de tabelas fiscais (so Node, sem dependencias).
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const RAIZ = path.join(__dirname, '..', '..');
const DIR_SAIDA = path.join(RAIZ, 'js', 'tabelas-fiscais');
const colador = new Intl.Collator('en', { numeric: true });

function hojeISO() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

// Valida sem escrever (usado por escreverTabela e por geradores que validam tudo antes de gravar).
function validarTabela(nome, itens, opcoes) {
    const { formato, minimo } = opcoes || {};
    if (!(formato instanceof RegExp)) throw new Error(nome + ': formato de codigo nao informado');
    if (!Array.isArray(itens)) throw new Error(nome + ': itens invalidos');
    const vistos = new Set();
    for (const it of itens) {
        const c = it && it.codigo;
        if (typeof c !== 'string' || !formato.test(c)) throw new Error(nome + ': codigo fora do formato esperado: ' + JSON.stringify(c));
        if (vistos.has(c)) throw new Error(nome + ': codigo duplicado: ' + c);
        vistos.add(c);
        if (typeof it.descricao !== 'string') throw new Error(nome + ': descricao ausente no codigo ' + c);
    }
    if (itens.length < (minimo || 0)) throw new Error(nome + ': ' + itens.length + ' itens, minimo esperado ' + minimo + ' (estrutura da fonte mudou?)');
}

// opcoes: { formato: RegExp, minimo: number, dir?: string (so testes) }
function escreverTabela(nome, meta, itens, opcoes) {
    validarTabela(nome, itens, opcoes);
    const ordenados = itens.slice().sort((a, b) => colador.compare(a.codigo, b.codigo));
    const m = Object.assign({}, meta, { nome, gerado_em: hojeISO(), total: ordenados.length });
    const gerador = m.gerador || nome;
    delete m.gerador;
    const corpo = '// GERADO por tools/tabelas-fiscais/' + gerador + '.js — nao editar a mao\n' +
        '(function (raiz, dados) {\n' +
        "    if (typeof module === 'object' && module.exports) module.exports = dados;\n" +
        "    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['" + nome + "'] = dados; }\n" +
        "})(typeof self !== 'undefined' ? self : this, {\"meta\":" + JSON.stringify(m) + ',"itens":[\n' +
        ordenados.map(i => JSON.stringify(i)).join(',\n') + '\n]});\n';
    const dir = opcoes.dir || DIR_SAIDA;
    fs.mkdirSync(dir, { recursive: true });
    const destino = path.join(dir, nome + '.js');
    fs.writeFileSync(destino, corpo.replace(/\n/g, '\r\n'), 'utf8');
    escreverMetas(dir);
    return destino;
}

// _metas.js: so o meta de cada tabela gerada (pequeno), para a tela avisar de tabela antiga sem carregar a NCM.
// Refeito a partir dos arquivos existentes em dir a cada tabela escrita, entao nunca fica fora de sincronia.
function escreverMetas(dir) {
    const alvo = dir || DIR_SAIDA;
    const metas = {};
    for (const f of fs.readdirSync(alvo).filter(x => /\.js$/.test(x) && x !== '_metas.js').sort()) {
        const caminho = path.join(alvo, f);
        delete require.cache[require.resolve(caminho)];
        const t = require(caminho);
        delete require.cache[require.resolve(caminho)];
        if (t && t.meta && t.meta.nome) metas[t.meta.nome] = t.meta;
    }
    const corpo = '// GERADO por tools/tabelas-fiscais/comum.js — nao editar a mao\n' +
        '(function (raiz, dados) {\n' +
        "    if (typeof module === 'object' && module.exports) module.exports = dados;\n" +
        "    else raiz.TabelasFiscaisMetas = dados;\n" +
        "})(typeof self !== 'undefined' ? self : this, " + JSON.stringify(metas, null, 0).replace(/"\},"/g, '"},\n"') + ');\n';
    const destino = path.join(alvo, '_metas.js');
    fs.writeFileSync(destino, corpo.replace(/\n/g, '\r\n'), 'utf8');
    return destino;
}

function lerCsv(caminho) {
    const texto = fs.readFileSync(caminho, 'utf8').replace(/^﻿/, '');
    const linhas = texto.split(/\r?\n/).filter(l => l.trim() !== '' && !l.startsWith('#')).map(l => l.split(';').map(c => c.trim()));
    if (!linhas.length) throw new Error('CSV vazio: ' + caminho);
    return { cabecalho: linhas[0], linhas: linhas.slice(1) };
}

function exigirColunas(cabecalho, nomes) {
    for (const n of nomes) {
        if (cabecalho.indexOf(n) === -1) throw new Error('Coluna ausente na fonte: ' + n);
    }
}

// HTML da fonte -> texto puro (sup/sub viram caracteres Unicode, entidades decodificadas)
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

// Data serial do Excel (dias desde 30/12/1899) -> 'AAAA-MM-DD'
function isoDeSerial(valor) {
    const n = Number(valor);
    if (!Number.isInteger(n) || n < 1) throw new Error('Data (serial do Excel) invalida: ' + JSON.stringify(valor));
    return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
}

// So uso manual (download das fontes oficiais); nunca chamado pelos testes.
function baixar(url, destino, limite) {
    limite = limite == null ? 5 : limite;
    return new Promise((resolve, reject) => {
        https.get(url, { headers: { 'User-Agent': 'sctech-tabelas-fiscais' } }, res => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                res.resume();
                if (limite <= 0) return reject(new Error('Redirecionamentos demais: ' + url));
                return resolve(baixar(new URL(res.headers.location, url).href, destino, limite - 1));
            }
            if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode + ' em ' + url)); }
            fs.mkdirSync(path.dirname(destino), { recursive: true });
            const tmp = destino + '.tmp';
            const saida = fs.createWriteStream(tmp);
            const falhar = e => { saida.destroy(); fs.rmSync(tmp, { force: true }); reject(e); };
            res.pipe(saida);
            res.on('error', falhar);
            res.on('aborted', () => falhar(new Error('Download interrompido: ' + url)));
            saida.on('finish', () => saida.close(() => {
                if (res.complete === false) return falhar(new Error('Download incompleto: ' + url));
                fs.renameSync(tmp, destino);
                resolve(destino);
            }));
            saida.on('error', falhar);
        }).on('error', reject);
    });
}

module.exports = { isoDeSerial, textoPuro, validarTabela, RAIZ, DIR_SAIDA, hojeISO, escreverTabela, escreverMetas, lerCsv, exigirColunas, baixar };
