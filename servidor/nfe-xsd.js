'use strict';
// Validacao offline do XML da NF-e 4.00 e dos eventos contra os XSD oficiais (servidor/schemas/*), usando o xmllint-wasm
// COPIADO em servidor/vendor/xmllint-wasm (nada de node_modules, nada de rede).
//
//   const { validar } = require('./nfe-xsd');
//   const r = await validar(xml, 'nfe');   // 'nfe' | 'enviNFe' | 'consSitNFe' | 'consStatServ' | 'inutNFe'
//                                          // | 'eventoCancNFe' | 'envEventoCancNFe' | 'CCe' | 'envCCe'
//                                          // | 'dps102' | 'nfse102' | 'pedRegEvento102'  (NFS-e 1.02: DPS, NFS-e e pedido de evento, pasta schemas/nfse/1.02)
//   r = { ok: true|false, erros: [{ linha, mensagem }] }
//
// Cada esquema le SO a sua pasta (os pacotes de evento trazem tiposBasico_v1.03.xsd diferentes entre si).
// Erro de XSD/execucao (nao de validacao) rejeita a Promise. Os XSD de cada pasta sao lidos uma vez e reaproveitados.

const fs = require('node:fs');
const path = require('node:path');
const { validateXML } = require('./vendor/xmllint-wasm/index-node.js');

const RAIZ = path.join(__dirname, 'schemas');
const ESQUEMAS = {
    nfe: { pasta: 'nfe', arquivo: 'nfe_v4.00.xsd' },
    enviNFe: { pasta: 'nfe', arquivo: 'enviNFe_v4.00.xsd' },
    consSitNFe: { pasta: 'nfe', arquivo: 'consSitNFe_v4.00.xsd' },
    consStatServ: { pasta: 'nfe', arquivo: 'consStatServ_v4.00.xsd' },
    inutNFe: { pasta: 'nfe', arquivo: 'inutNFe_v4.00.xsd' },
    eventoCancNFe: { pasta: 'nfe-evento-canc', arquivo: 'eventoCancNFe_v1.00.xsd' },
    envEventoCancNFe: { pasta: 'nfe-evento-canc', arquivo: 'envEventoCancNFe_v1.00.xsd' },
    CCe: { pasta: 'nfe-evento-cce', arquivo: 'CCe_v1.00.xsd' },
    envCCe: { pasta: 'nfe-evento-cce', arquivo: 'envCCe_v1.00.xsd' },
    dps102: { pasta: 'nfse/1.02', arquivo: 'DPS_v1.02.xsd' },
    nfse102: { pasta: 'nfse/1.02', arquivo: 'NFSe_v1.02.xsd' },
    pedRegEvento102: { pasta: 'nfse/1.02', arquivo: 'pedRegEvento_v1.02.xsd' },
};

const cache = {}; // pasta -> { nome: conteudo }
function carregar(pasta) {
    if (cache[pasta]) return cache[pasta];
    const dir = path.join(RAIZ, pasta);
    const arquivos = {};
    for (const nome of fs.readdirSync(dir)) {
        if (nome.toLowerCase().endsWith('.xsd')) arquivos[nome] = fs.readFileSync(path.join(dir, nome), 'utf8');
    }
    cache[pasta] = arquivos;
    return arquivos;
}

async function validar(xml, esquema) {
    const def = ESQUEMAS[esquema];
    if (!def) throw new Error('Esquema desconhecido: ' + esquema);
    const principal = def.arquivo;
    const arquivos = carregar(def.pasta);
    if (!arquivos[principal]) throw new Error('XSD ausente em servidor/schemas/' + def.pasta + ': ' + principal);
    const preload = Object.keys(arquivos)
        .filter((nome) => nome !== principal)
        .map((nome) => ({ fileName: nome, contents: arquivos[nome] }));
    const r = await validateXML({
        xml: [{ fileName: 'documento.xml', contents: String(xml) }],
        schema: [{ fileName: principal, contents: arquivos[principal] }],
        preload,
    });
    const erros = (r.errors || []).map((e) => ({
        linha: e.loc && Number.isInteger(e.loc.lineNumber) ? e.loc.lineNumber : null,
        mensagem: String(e.message || e.rawMessage || ''),
    }));
    return { ok: !!r.valid, erros };
}

module.exports = { validar, ESQUEMAS };
