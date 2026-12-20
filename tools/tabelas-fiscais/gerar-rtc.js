'use strict';
// Gera as tabelas da Reforma Tributaria (CST IBS/CBS, cClassTrib, cCredPres) a partir das planilhas oficiais do
// Portal da NF-e (Documentos > Diversos), IT 2025.002. O portal exige cookie de sessao, entao o download e manual:
//   "Tabela de Classificacao Tributaria do IBS e CBS" -> fontes/rtc-cclasstrib-it2025002-vX.XX-AAAA-MM-DD.xlsx
//   "Tabela de Codigo de Credito Presumido do IBS e CBS" -> fontes/rtc-ccredpres-it2025002-vX.XX-AAAA-MM-DD.xlsx
// (AAAA-MM-DD = data de publicacao no portal). Este gerador le o arquivo mais recente de cada um.
// Valores dos indicadores ficam exatamente como publicados (strings).
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { lerXlsx } = require('../xlsx-min');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const URL_LISTA = 'https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=/NJarYc9nus=';
const DIR_FONTES = path.join(__dirname, 'fontes');
const REGRAS = {
    cst_ibscbs: { formato: /^\d{3}$/, minimo: 15 },
    cclasstrib: { formato: /^\d{6}$/, minimo: 100 },
    ccredpres: { formato: /^\d{2}$/, minimo: 10 }
};

// colunas ind_* da planilha de cClassTrib que nao seguem o padrao "ind_..." (cabecalho -> chave)
const IND_CCLASS = {
    indNFeABI: 'ind_nfe_abi', indNFe: 'ind_nfe', indNFCe: 'ind_nfce', indCTe: 'ind_cte', indCTeOS: 'ind_cte_os',
    indBPe: 'ind_bpe', indBPeTA: 'ind_bpe_ta', indBPeTM: 'ind_bpe_tm', indNF3e: 'ind_nf3e', indNFSe: 'ind_nfse',
    'indNFSe Via': 'ind_nfse_via', indNFCom: 'ind_nfcom', indNFAg: 'ind_nfag', indNFGas: 'ind_nfgas',
    indDERE: 'ind_dere', indDIR: 'ind_dir', indDUIMP: 'ind_duimp'
};
const OBRIG_CCLASS_IND = ['ind_gTribRegular', 'ind_gCredPresOper', 'ind_gMonoPadrao', 'ind_gMonoReten', 'ind_gMonoRet', 'ind_gpBioDiferenca', 'ind_gEstornoCred'];

const txt = v => v == null ? '' : String(v).trim();
const vazia = l => !l || !l.some(x => txt(x) !== '');

// A planilha oficial nomeia as abas com data ("cClass 2026-09-01"); procura pelo prefixo.
function aba(planilhas, prefixo, rotulo) {
    const k = Object.keys(planilhas || {}).find(n => n.trim().toLowerCase().startsWith(prefixo.toLowerCase()));
    if (!k) throw new Error('RTC: aba ' + rotulo + ' ausente (estrutura mudou?)');
    const linhas = planilhas[k];
    if (!Array.isArray(linhas) || !linhas.length) throw new Error('RTC: aba ' + rotulo + ' vazia');
    return linhas;
}

function cabecalho(linhas, rotulo, obrigatorias) {
    const cab = linhas[0].map(txt);
    for (const n of obrigatorias) if (cab.indexOf(n) === -1) throw new Error('RTC: coluna ausente na aba ' + rotulo + ': ' + n);
    return cab;
}

const semEspacos = s => s.replace(/\s+/g, '');
const serial = v => comum.isoDeSerial(txt(v));
function datas(item, l, col, ini, fim) {
    if (ini && txt(l[col(ini)]) !== '') item.inicio = serial(l[col(ini)]);
    if (fim && txt(l[col(fim)]) !== '') item.fim = serial(l[col(fim)]);
}

function montarCst(linhas) {
    const cab = cabecalho(linhas, 'CST', ['CST-IBS/CBS', 'Descrição CST-IBS/CBS']);
    const col = n => cab.indexOf(n);
    const inds = cab.map((n, i) => ({ n: semEspacos(n), i })).filter(x => x.n.startsWith('ind_'));
    if (!inds.length) throw new Error('RTC: coluna ausente na aba CST: ind_*');
    const itens = [];
    for (const l of linhas.slice(1)) {
        if (vazia(l)) continue;
        const codigo = txt(l[col('CST-IBS/CBS')]);
        if (!codigo) continue; // rodape (legenda)
        const item = { codigo, descricao: comum.textoPuro(txt(l[col('Descrição CST-IBS/CBS')])).trim() };
        for (const x of inds) item[x.n] = txt(l[x.i]);
        itens.push(item);
    }
    return itens;
}

function montarClass(linhas, codigosCst) {
    const cab = cabecalho(linhas, 'cClass', ['CST-IBS/CBS', 'cClassTrib', 'Nome cClassTrib', 'Descrição cClassTrib', 'Tipo de Alíquota',
        'pRedIBS', 'pRedCBS', 'tpRBSN', 'tpDoacao', 'dIniVig', 'dFimVig', 'indNFe'].concat(OBRIG_CCLASS_IND));
    const col = n => cab.indexOf(n);
    const indsOpc = Object.keys(IND_CCLASS).filter(n => col(n) !== -1 && n !== 'indNFe');
    const itens = [];
    for (const l of linhas.slice(1)) {
        if (vazia(l)) continue;
        const codigo = txt(l[col('cClassTrib')]);
        const cst = txt(l[col('CST-IBS/CBS')]);
        if (!/^\d{6}$/.test(codigo)) throw new Error('RTC: cClassTrib fora do formato esperado: ' + JSON.stringify(codigo));
        if (codigo.slice(0, 3) !== cst) throw new Error('RTC: cClassTrib ' + codigo + ' diverge do CST ' + cst);
        if (codigosCst && !codigosCst.has(cst)) throw new Error('RTC: CST ' + cst + ' do cClassTrib ' + codigo + ' nao existe na aba CST');
        const item = {
            codigo, cst, nome: comum.textoPuro(txt(l[col('Nome cClassTrib')])).trim(),
            descricao: comum.textoPuro(txt(l[col('Descrição cClassTrib')])).trim(),
            tipo_aliquota: txt(l[col('Tipo de Alíquota')]), p_red_ibs: txt(l[col('pRedIBS')]), p_red_cbs: txt(l[col('pRedCBS')])
        };
        datas(item, l, col, 'dIniVig', 'dFimVig');
        item.ind_nfe = txt(l[col('indNFe')]);
        for (const n of OBRIG_CCLASS_IND) item[n] = txt(l[col(n)]);
        for (const n of indsOpc) item[IND_CCLASS[n]] = txt(l[col(n)]);
        item.tp_rbsn = txt(l[col('tpRBSN')]);
        item.ind_doacao = txt(l[col('tpDoacao')]);
        itens.push(item);
    }
    return itens;
}

const CRED_IND = {
    'Apropria via NF?': 'apropria_nf', 'Apropria via evento?': 'apropria_evento', indDeduzCredPres: 'ind_deduz_cred_pres',
    ind_gCBSCredPres: 'ind_gCBSCredPres', ind_gIBSCredPres: 'ind_gIBSCredPres', indDecPag: 'ind_dec_pag'
};
const CRED_DOC = { indNFe: 'ind_nfe', indNFCe: 'ind_nfce', indCTe: 'ind_cte', indNFSe: 'ind_nfse' };

function montarCred(linhas) {
    const cab = cabecalho(linhas, 'cCredPres', ['cCredPres', 'Descrição', 'dIniVigCBS', 'dFimVigCBS', 'dIniVigIBS', 'dFimVigIBS']
        .concat(Object.keys(CRED_IND), Object.keys(CRED_DOC)));
    const col = n => cab.indexOf(n);
    const itens = [];
    for (const l of linhas.slice(1)) {
        if (vazia(l)) continue;
        const codigo = txt(l[col('cCredPres')]).padStart(2, '0');
        const item = { codigo, descricao: comum.textoPuro(txt(l[col('Descrição')])).trim() };
        for (const n of Object.keys(CRED_IND)) item[CRED_IND[n]] = txt(l[col(n)]);
        for (const n of Object.keys(CRED_DOC)) item[CRED_DOC[n]] = txt(l[col(n)]);
        // vigencia por tributo; inicio/fim gerais: inicio = o mais cedo; fim so se todo tributo com inicio tem fim
        const pares = [['CBS', 'dIniVigCBS', 'dFimVigCBS'], ['IBS', 'dIniVigIBS', 'dFimVigIBS']];
        const inis = [], fins = [];
        let semFim = false;
        for (const [t, i, f] of pares) {
            const ini = txt(l[col(i)]), fim = txt(l[col(f)]);
            if (ini !== '') { item['inicio_' + t.toLowerCase()] = serial(ini); inis.push(serial(ini)); if (fim === '') semFim = true; }
            if (fim !== '') { item['fim_' + t.toLowerCase()] = serial(fim); fins.push(serial(fim)); }
        }
        if (inis.length) item.inicio = inis.sort()[0];
        if (fins.length && !semFim) item.fim = fins.sort().pop();
        itens.push(item);
    }
    return itens;
}

// planilhas: { [aba]: string[][] } com as abas cClass*, CST* e cCredPres -> { cst_ibscbs, cclasstrib, ccredpres }
function montar(planilhas) {
    const cst_ibscbs = montarCst(aba(planilhas, 'CST', 'CST'));
    const cclasstrib = montarClass(aba(planilhas, 'cClass', 'cClass'), new Set(cst_ibscbs.map(i => i.codigo)));
    const ccredpres = montarCred(aba(planilhas, 'cCredPres', 'cCredPres'));
    return { cst_ibscbs, cclasstrib, ccredpres };
}

function maisRecente(dirFontes, prefixo, rotulo) {
    const re = new RegExp('^' + prefixo + '-it2025002-v([\\d.]+)-(\\d{4}-\\d{2}-\\d{2})\\.xlsx$');
    const arqs = fs.readdirSync(dirFontes).filter(f => re.test(f))
        .sort((a, b) => re.exec(a)[2].localeCompare(re.exec(b)[2]) || a.localeCompare(b, 'en', { numeric: true }));
    if (!arqs.length) throw new Error('Nenhuma fonte fontes/' + prefixo + '-it2025002-vX.XX-AAAA-MM-DD.xlsx encontrada (' + rotulo + ')');
    const arquivo = arqs[arqs.length - 1];
    const m = re.exec(arquivo);
    return { arquivo, versao: m[1], publicada: m[2] };
}

// opcoes: { dirFontes?, dir? (so testes) } -> { cst_ibscbs, cclasstrib, ccredpres } = caminhos escritos
function gerar(opcoes) {
    opcoes = opcoes || {};
    const dirFontes = opcoes.dirFontes || DIR_FONTES;
    const fc = maisRecente(dirFontes, 'rtc-cclasstrib', 'cClassTrib');
    const fp = maisRecente(dirFontes, 'rtc-ccredpres', 'cCredPres');
    const abas = Object.assign({}, lerXlsx(path.join(dirFontes, fc.arquivo)).abas);
    const abasCred = lerXlsx(path.join(dirFontes, fp.arquivo)).abas;
    const kCred = Object.keys(abasCred).find(n => n.trim().toLowerCase().startsWith('ccredpres'));
    if (!kCred) throw new Error('RTC: aba cCredPres ausente em ' + fp.arquivo + ' (estrutura mudou?)');
    abas[kCred] = abasCred[kCred];
    const t = montar(abas);
    for (const n of Object.keys(t)) comum.validarTabela(n, t[n], REGRAS[n]); // valida tudo antes de gravar qualquer arquivo
    const mk = (nome, f, extra) => ({
        titulo: TITULOS[nome], fonte: 'Portal Nacional da NF-e - ' + extra + ', publicada em ' + f.publicada + ' (fontes/' + f.arquivo + ')',
        url: URL_LISTA, ato_ou_versao: 'Informe Técnico 2025.002 v' + f.versao + ' (publicada em ' + f.publicada + ')', vigente_em: '', gerador: 'gerar-rtc'
    });
    const cls = 'Tabela de Classificação Tributária do IBS e CBS (cClassTrib)';
    const out = {};
    out.cst_ibscbs = comum.escreverTabela('cst_ibscbs', mk('cst_ibscbs', fc, cls + ', aba CST'), t.cst_ibscbs, Object.assign({ dir: opcoes.dir }, REGRAS.cst_ibscbs));
    out.cclasstrib = comum.escreverTabela('cclasstrib', mk('cclasstrib', fc, cls), t.cclasstrib, Object.assign({ dir: opcoes.dir }, REGRAS.cclasstrib));
    out.ccredpres = comum.escreverTabela('ccredpres', mk('ccredpres', fp, 'Tabela de Código de Crédito Presumido do IBS e CBS (cCredPres)'), t.ccredpres, Object.assign({ dir: opcoes.dir }, REGRAS.ccredpres));
    return out;
}

module.exports = { montar, gerar, REGRAS, URL_LISTA };

if (require.main === module) {
    try { const r = gerar(); console.log('gerar-rtc: ' + Object.values(r).join(', ')); } catch (e) { console.error('gerar-rtc: ' + e.message); process.exit(1); }
}
