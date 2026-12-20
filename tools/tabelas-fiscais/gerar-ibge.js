'use strict';
// Gera UF e municipios a partir da API de localidades do IBGE. Baixa as fontes, salvo com --local.
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const URL_MUNICIPIOS = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios';
const URL_ESTADOS = 'https://servicodados.ibge.gov.br/api/v1/localidades/estados';
const DIR_FONTES = path.join(__dirname, 'fontes');
const REGRAS = {
    uf: { formato: /^[A-Z]{2}$/, minimo: 27 },
    municipios: { formato: /^\d{7}$/, minimo: 5500 }
};

function siglaDoMunicipio(m) {
    const a = m.microrregiao && m.microrregiao.mesorregiao && m.microrregiao.mesorregiao.UF;
    const b = m['regiao-imediata'] && m['regiao-imediata']['regiao-intermediaria'] && m['regiao-imediata']['regiao-intermediaria'].UF;
    return (a || b || {}).sigla;
}

function montarMunicipios(json) {
    if (!Array.isArray(json)) throw new Error('Municipios IBGE: fonte nao e uma lista');
    return json.map(m => {
        const uf = siglaDoMunicipio(m);
        if (m.id == null || !m.nome || !uf) throw new Error('Municipios IBGE: registro sem id/nome/UF: ' + JSON.stringify(m.id));
        return { codigo: String(m.id), descricao: m.nome, uf };
    });
}

function montarUfs(json) {
    if (!Array.isArray(json)) throw new Error('UF IBGE: fonte nao e uma lista');
    return json.map(e => {
        if (e.id == null || !e.sigla || !e.nome) throw new Error('UF IBGE: registro sem id/sigla/nome');
        return { codigo: e.sigla, descricao: e.nome, ibge: String(e.id).padStart(2, '0') };
    });
}

function maisRecente(prefixo, dirFontes) {
    const arqs = fs.readdirSync(dirFontes).filter(f => new RegExp('^' + prefixo + '-\\d{4}-\\d{2}-\\d{2}\\.json$').test(f)).sort();
    if (!arqs.length) throw new Error('Nenhuma fonte fontes/' + prefixo + '-AAAA-MM-DD.json encontrada');
    return arqs[arqs.length - 1];
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const dirFontes = opcoes.dirFontes || DIR_FONTES;
    const aM = opcoes.arquivoMunicipios || maisRecente('ibge-municipios', dirFontes);
    const aE = opcoes.arquivoEstados || maisRecente('ibge-estados', dirFontes);
    const ler = a => JSON.parse(fs.readFileSync(path.join(dirFontes, a), 'utf8'));
    const regras = {};
    for (const n of Object.keys(REGRAS)) regras[n] = Object.assign({}, REGRAS[n], opcoes.minimos && opcoes.minimos[n] != null ? { minimo: opcoes.minimos[n] } : {});
    const tabelas = { uf: montarUfs(ler(aE)), municipios: montarMunicipios(ler(aM)) };
    for (const n of Object.keys(REGRAS)) comum.validarTabela(n, tabelas[n], regras[n]);
    const origem = { uf: [aE, URL_ESTADOS], municipios: [aM, URL_MUNICIPIOS] };
    return Object.keys(REGRAS).map(n => comum.escreverTabela(n, {
        titulo: TITULOS[n],
        fonte: 'IBGE - API de localidades, baixada em ' + origem[n][0].slice(-15, -5) + ' (fontes/' + origem[n][0] + ')',
        url: origem[n][1], ato_ou_versao: 'API de localidades do IBGE v1', vigente_em: '', gerador: 'gerar-ibge'
    }, tabelas[n], Object.assign({ dir: opcoes.dir }, regras[n])));
}

module.exports = { montarMunicipios, montarUfs, gerar, REGRAS };

if (require.main === module) {
    (async () => {
        let opcoes = {};
        if (!process.argv.includes('--local')) {
            const h = comum.hojeISO();
            opcoes = { arquivoMunicipios: 'ibge-municipios-' + h + '.json', arquivoEstados: 'ibge-estados-' + h + '.json' };
            await comum.baixar(URL_MUNICIPIOS, path.join(DIR_FONTES, opcoes.arquivoMunicipios));
            await comum.baixar(URL_ESTADOS, path.join(DIR_FONTES, opcoes.arquivoEstados));
        }
        console.log('gerar-ibge: ' + gerar(opcoes).join(', '));
    })().catch(e => { console.error('gerar-ibge: ' + e.message); process.exit(1); });
}
