'use strict';
// Validacao offline do XML da NF-e 4.00 contra os XSD oficiais (servidor/schemas/nfe), usando o xmllint-wasm
// COPIADO em servidor/vendor/xmllint-wasm (nada de node_modules, nada de rede).
//
//   const { validar } = require('./nfe-xsd');
//   const r = await validar(xml, 'nfe');   // 'nfe' | 'enviNFe' | 'consSitNFe' | 'consStatServ'
//   r = { ok: true|false, erros: [{ linha, mensagem }] }
//
// Erro de XSD/execucao (nao de validacao) rejeita a Promise. Os XSD sao lidos uma vez e reaproveitados.

const fs = require('node:fs');
const path = require('node:path');
const { validateXML } = require('./vendor/xmllint-wasm/index-node.js');

const PASTA = path.join(__dirname, 'schemas', 'nfe');
const ESQUEMAS = {
    nfe: 'nfe_v4.00.xsd',
    enviNFe: 'enviNFe_v4.00.xsd',
    consSitNFe: 'consSitNFe_v4.00.xsd',
    consStatServ: 'consStatServ_v4.00.xsd',
};

let cache = null; // { arquivos: { nome: conteudo } }
function carregar() {
    if (cache) return cache;
    const arquivos = {};
    for (const nome of fs.readdirSync(PASTA)) {
        if (nome.toLowerCase().endsWith('.xsd')) arquivos[nome] = fs.readFileSync(path.join(PASTA, nome), 'utf8');
    }
    cache = arquivos;
    return cache;
}

async function validar(xml, esquema) {
    const principal = ESQUEMAS[esquema];
    if (!principal) throw new Error('Esquema desconhecido: ' + esquema);
    const arquivos = carregar();
    if (!arquivos[principal]) throw new Error('XSD ausente em servidor/schemas/nfe: ' + principal);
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
