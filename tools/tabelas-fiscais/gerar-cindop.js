'use strict';
// Gera a tabela do indicador da operacao (cIndOp) a partir do Anexo VII oficial (NT 009, v1.03.00) do Comite Gestor da NFS-e Nacional.
// Fonte versionada em fontes/cindop-anexo-vii-vX.XX.XX.xlsx; leitura local, sem rede. Mantem as 40 linhas, com as marcas
// indNFe/indNFSe publicadas ('S' ou vazio); quem consome a NFS-e filtra ind_nfse === 'S'.
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { lerXlsx } = require('../xlsx-min');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const URL_LISTA = 'https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc';
const DIR_FONTES = path.join(__dirname, 'fontes');
const REGRA = { formato: /^\d{6}$/, minimo: 30 };
const COLUNAS = ['Código indOp', 'Tipo de operação', 'Característica do fornecimento', 'Local do fornecimento a ser identificado no DFe',
    'Dispositivo Legal: LC 214/2025', 'Observação', 'indNFe', 'indNFSe', 'indNFSe Via', 'NFSeLocIncidIBS'];
const txt = x => comum.textoPuro(x == null ? '' : String(x)).trim();

// linhas: primeira aba (cabecalho na primeira linha nao vazia, depois os dados) -> itens
function montar(linhas) {
    if (!Array.isArray(linhas)) throw new Error('cIndOp: planilha invalida');
    const i = linhas.findIndex(l => l && l.some(c => txt(c) === 'Código indOp'));
    if (i < 0) throw new Error('cIndOp: cabecalho "Código indOp" nao encontrado');
    const cab = linhas[i].map(txt);
    comum.exigirColunas(cab, COLUNAS);
    const v = (l, n) => txt(l[cab.indexOf(n)]);
    const itens = [];
    for (const l of linhas.slice(i + 1)) {
        if (!l || !v(l, 'Código indOp')) continue;
        const tipo = v(l, 'Tipo de operação'), car = v(l, 'Característica do fornecimento');
        itens.push({
            codigo: v(l, 'Código indOp'), descricao: tipo + ' — ' + car, tipo, caracteristica: car,
            local_fornecimento: v(l, 'Local do fornecimento a ser identificado no DFe'), dispositivo: v(l, 'Dispositivo Legal: LC 214/2025'),
            observacao: v(l, 'Observação'), ind_nfe: v(l, 'indNFe'), ind_nfse: v(l, 'indNFSe'), ind_nfse_via: v(l, 'indNFSe Via'),
            local_incid_ibs: v(l, 'NFSeLocIncidIBS')
        });
    }
    return itens;
}

function maisRecente(dirFontes) {
    const arqs = fs.readdirSync(dirFontes).filter(f => /^cindop-anexo-vii-v\d+\.\d+\.\d+\.xlsx$/.test(f))
        .sort((a, b) => a.match(/\d+/g).map(Number).reduce((r, n, k) => r || (n - b.match(/\d+/g).map(Number)[k]), 0));
    if (!arqs.length) throw new Error('Nenhuma fonte fontes/cindop-anexo-vii-vX.XX.XX.xlsx encontrada');
    return arqs[arqs.length - 1];
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const dirFontes = opcoes.dirFontes || DIR_FONTES;
    const arquivo = opcoes.arquivo || maisRecente(dirFontes);
    const w = lerXlsx(path.join(dirFontes, arquivo));
    if (!w.ordem.length) throw new Error('cIndOp: planilha sem abas');
    const itens = montar(w.abas[w.ordem[0]]);
    const versao = arquivo.match(/-v(\d+\.\d+\.\d+)\.xlsx$/)[1];
    const meta = {
        titulo: TITULOS.cind_op, fonte: 'Comitê Gestor da NFS-e Nacional - Anexo VII (indicador da operação, cIndOp), v' + versao + ' (fontes/' + arquivo + ')',
        url: URL_LISTA, ato_ou_versao: 'NT 009 - Anexo VII v' + versao, vigente_em: '', gerador: 'gerar-cindop'
    };
    return comum.escreverTabela('cind_op', meta, itens, Object.assign({ dir: opcoes.dir }, REGRA));
}

module.exports = { montar, gerar, REGRA, URL_LISTA };

if (require.main === module) {
    try { console.log('gerar-cindop: ' + gerar()); } catch (e) { console.error('gerar-cindop: ' + e.message); process.exit(1); }
}
