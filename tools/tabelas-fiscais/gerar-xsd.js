'use strict';
// Extrai as tabelas pequenas (origem, CST/CSOSN, modalidades etc.) do XSD oficial da NF-e.
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const { TITULOS } = require('../../js/tabelas-fiscais-core.js');

const DIR_XSD = path.join(comum.RAIZ, 'servidor', 'schemas', 'nfe');
const URL_PORTAL = 'https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=';
const FONTE = 'Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)';

// --- mini parser XML (suficiente para o XSD) ---
function decodificar(s) {
    return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function analisarXml(texto) {
    const raiz = { tag: '#raiz', attrs: {}, filhos: [], texto: '' };
    const pilha = [raiz];
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(texto))) {
        if (m[5] !== undefined) { pilha[pilha.length - 1].texto += decodificar(m[5]); continue; }
        if (m[2] === undefined) continue;
        if (m[1]) {
            if (pilha.length < 2 || pilha[pilha.length - 1].tag !== m[2]) throw new Error('XSD mal formado perto de </' + m[2] + '>');
            pilha.pop();
            continue;
        }
        const attrs = {};
        m[3].replace(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, k, a, b) => { attrs[k] = decodificar(a !== undefined ? a : b); return ''; });
        const no = { tag: m[2], attrs, filhos: [], texto: '', pai: pilha[pilha.length - 1] };
        pilha[pilha.length - 1].filhos.push(no);
        if (!m[4]) pilha.push(no);
    }
    if (pilha.length !== 1) throw new Error('XSD mal formado: tags nao fechadas');
    return raiz;
}
function* percorrer(no) {
    yield no;
    for (const f of no.filhos) yield* percorrer(f);
}
function documentacao(no) {
    const an = no.filhos.find(f => f.tag === 'xs:annotation');
    const doc = an && an.filhos.find(f => f.tag === 'xs:documentation');
    return doc ? doc.texto : '';
}

// Todos os textos de xs:documentation do elemento (alguns tem mais de um: titulo e lista de valores).
function documentacoes(no) {
    const an = no.filhos.find(f => f.tag === 'xs:annotation');
    return an ? an.filhos.filter(f => f.tag === 'xs:documentation').map(d => d.texto) : [];
}

function montarContexto(xsdTextos) {
    const arvore = { tag: '#raiz', attrs: {}, filhos: [], texto: '' };
    for (const t of [].concat(xsdTextos)) arvore.filhos.push(...analisarXml(t).filhos);
    const tipos = {};
    for (const n of percorrer(arvore)) {
        if (n.tag === 'xs:simpleType' && n.attrs.name) tipos[n.attrs.name] = n;
    }
    return { arvore, tipos };
}

// Enumeracoes de um elemento (tipo inline ou nomeado) + textos de documentacao (elemento, depois tipo).
function enumeracoes(ctx, elemento) {
    const docs = [documentacao(elemento)];
    let tipo = null;
    if (elemento.tag === 'xs:simpleType') tipo = elemento;
    else if (elemento.attrs.type) {
        tipo = ctx.tipos[elemento.attrs.type.replace(/^.*:/, '')] || null;
        if (!tipo) throw new Error('Tipo nao encontrado no XSD: ' + elemento.attrs.type);
    } else tipo = elemento.filhos.find(f => f.tag === 'xs:simpleType') || null;
    // documentacao dos grupos que contem o elemento (usada so como ultimo recurso)
    for (let p = elemento.pai; p && p.tag !== '#raiz'; p = p.pai) if (p.tag === 'xs:element') docs.push(documentacao(p));
    const valores = [];
    if (tipo) {
        if (tipo !== elemento) docs.push(documentacao(tipo));
        for (const n of percorrer(tipo)) if (n.tag === 'xs:enumeration') valores.push(n.attrs.value);
    }
    return { valores, docs };
}

// Descricao oficial de um valor: segmento "valor - texto" / "valor= texto" na documentacao.
function descricaoDe(valor, docs) {
    for (const d of docs) {
        for (const seg00 of d.split(/[\n;]/)) {
            // lista entre parenteses na mesma linha: 'Titulo (0 - a; 1 - b)' -> '0 - a' / '1 - b'
            let seg0 = seg00.replace(/^[^()]*\(\s*(?=[0-9A-Za-z]+\s*[-=\u2013])/, '');
            if (/\)\s*$/.test(seg0) && (seg0.match(/\(/g) || []).length < (seg0.match(/\)/g) || []).length) seg0 = seg0.replace(/\)\s*$/, '');
            // aceita prefixo "texto: " antes do par "valor - descricao" (ex.: "origem da mercadoria: 0-Nacional")
            const seg = /^\s*[0-9A-Za-z]+\s*[-=\u2013]/.test(seg0) ? seg0 : seg0.replace(/^[^:]*:\s*/, '');
            const m = seg.match(/^\s*(?:CST\s+|CSOSN\s+)?([0-9A-Za-z]+)\s*[-=\u2013:]\s*(.+?)\s*$/);
            if (m && m[1] === valor) {
                const t = m[2].replace(/\s+/g, ' ').replace(/[.;]+$/, '').trim();
                if (t) return t;
            }
        }
    }
    // segunda passada: "Tributacao pelo ICMS 51 - Texto" (sem dois-pontos antes do codigo)
    const esc = valor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp('(?:^|\\s)' + esc + '\\s+[-=\\u2013]\\s+(.+?)\\s*$');
    for (const d of docs) {
        for (const seg of d.split(/[\n;]/)) {
            const m = seg.match(re);
            if (m) { const t = m[1].replace(/\s+/g, ' ').replace(/[.;]+$/, '').trim(); if (t) return t; }
        }
    }
    return '';
}

function acumular(mapa, valor, docs, grupo) {
    let it = mapa.get(valor);
    if (!it) { it = { docs: [], grupos: [] }; mapa.set(valor, it); }
    it.docs.push(...docs);
    if (grupo && !it.grupos.includes(grupo)) it.grupos.push(grupo);
}
function paraItens(mapa, comGrupos) {
    return Array.from(mapa, ([codigo, v]) => {
        const item = { codigo, descricao: descricaoDe(codigo, v.docs) };
        if (comGrupos) item.grupos = v.grupos.slice();
        return item;
    });
}
function elementosNomeados(arvore, nome) {
    const r = [];
    for (const n of percorrer(arvore)) if (n.tag === 'xs:element' && n.attrs.name === nome) r.push(n);
    return r;
}
function filhoElemento(no, nome) {
    for (const n of percorrer(no)) if (n !== no && n.tag === 'xs:element' && n.attrs.name === nome) return n;
    return null;
}

// Une as enumeracoes de todos os elementos <nome> (ex.: modBC aparece em varios grupos do ICMS).
function uniaoPorElemento(ctx, nome, raizBusca) {
    const mapa = new Map();
    const alvos = elementosNomeados(raizBusca || ctx.arvore, nome);
    for (const el of alvos) {
        const { valores, docs } = enumeracoes(ctx, el);
        for (const v of valores) acumular(mapa, v, docs);
    }
    if (!mapa.size) throw new Error('Elemento ' + nome + ' sem enumeracoes no XSD');
    return mapa;
}

// CST/CSOSN por grupo do ICMS (ICMS00, ICMS10, ..., ICMSSN101, ...).
function porGruposIcms(ctx, filtroGrupo, elementoCodigo) {
    const mapa = new Map();
    for (const icms of elementosNomeados(ctx.arvore, 'ICMS')) {
        const grupos = icms.filhos.length ? Array.from(percorrer(icms)).filter(n => n.tag === 'xs:element' && /^ICMS/.test(n.attrs.name || '') && n !== icms) : [];
        if (!grupos.some(g => /^ICMS\d+$|^ICMSSN\d+$/.test(g.attrs.name))) continue;
        for (const g of grupos) {
            if (!filtroGrupo(g.attrs.name)) continue;
            const el = filhoElemento(g, elementoCodigo);
            if (!el) continue;
            const { valores, docs } = enumeracoes(ctx, el);
            for (const v of valores) acumular(mapa, v, docs, g.attrs.name);
        }
    }
    if (!mapa.size) throw new Error('Nenhum ' + elementoCodigo + ' encontrado nos grupos do ICMS');
    return mapa;
}

function mesclarGrupos(ctx, nomesGrupo, elementoCodigo) {
    const mapa = new Map();
    for (const nome of nomesGrupo) {
        const grupos = elementosNomeados(ctx.arvore, nome);
        if (!grupos.length) throw new Error('Grupo ' + nome + ' nao encontrado no XSD');
        for (const g of grupos) {
            const el = filhoElemento(g, elementoCodigo);
            if (!el) continue;
            const { valores, docs } = enumeracoes(ctx, el);
            for (const v of valores) acumular(mapa, v, docs);
        }
    }
    return mapa;
}

// Erros de digitacao conhecidos no texto oficial do XSD (corrigidos de forma literal e minima).
// indIEDest, leiauteNFe_v4.00.xsd: '1 – Contribuinte ICMSpagamento à vista;' (falta separador entre 'ICMS' e 'pagamento').
const CORRECOES = { ind_iedest: { '1': 'Contribuinte ICMS' } };

// xsdTextos: texto do leiauteNFe (ou lista com os XSDs que o completam, ex.: tiposBasico).
function extrair(xsdTextos) {
    const ctx = montarContexto(xsdTextos);
    const saida = {};

    const orig = ctx.tipos.Torig;
    if (!orig) throw new Error('Tipo Torig nao encontrado no XSD');
    const mo = new Map();
    const eo = enumeracoes(ctx, orig);
    eo.valores.forEach(v => acumular(mo, v, eo.docs));
    saida.origem = paraItens(mo);

    saida.cst_icms = paraItens(porGruposIcms(ctx, n => /^ICMS(?!SN)/.test(n), 'CST'), true);
    saida.csosn = paraItens(porGruposIcms(ctx, n => /^ICMSSN\d+$/.test(n), 'CSOSN'), true);
    saida.mod_bc = paraItens(uniaoPorElemento(ctx, 'modBC'));
    saida.mod_bc_st = paraItens(uniaoPorElemento(ctx, 'modBCST'));
    saida.mot_des_icms = paraItens(uniaoPorElemento(ctx, 'motDesICMS'));

    saida.cst_ipi = paraItens(mesclarGrupos(ctx, ['IPITrib', 'IPINT'], 'CST'));
    const pis = mesclarGrupos(ctx, ['PISAliq', 'PISQtde', 'PISNT', 'PISOutr'], 'CST');
    const cofins = mesclarGrupos(ctx, ['COFINSAliq', 'COFINSQtde', 'COFINSNT', 'COFINSOutr'], 'CST');
    const a = Array.from(pis.keys()).sort().join(','), b = Array.from(cofins.keys()).sort().join(',');
    if (a !== b) throw new Error('CST de PIS e COFINS divergem no XSD: PIS=' + a + ' COFINS=' + b);
    // PIS e COFINS tem os mesmos codigos; a lista completa de descricoes esta na documentacao do COFINS
    cofins.forEach((v, k) => pis.get(k).docs.push(...v.docs));
    saida.cst_pis_cofins = paraItens(pis);

    const fin = ctx.tipos.TFinNFe;
    if (!fin) throw new Error('Tipo TFinNFe nao encontrado no XSD');
    const mf = new Map();
    const ef = enumeracoes(ctx, fin);
    // a documentacao do elemento finNFe (lista completa) vem depois da do tipo
    const elFin = elementosNomeados(ctx.arvore, 'finNFe')[0];
    ef.valores.forEach(v => acumular(mf, v, (elFin ? [documentacao(elFin)] : []).concat(ef.docs)));
    saida.fin_nfe = paraItens(mf);

    // enumeracao do elemento nomeado + documentacao do elemento (primeira ocorrencia)
    const porElemento = nome => {
        const el = elementosNomeados(ctx.arvore, nome)[0];
        const e = el ? enumeracoes(ctx, el) : null;
        if (!e || !e.valores.length) throw new Error('Elemento ' + nome + ' nao encontrado no XSD');
        const m = new Map();
        e.valores.forEach(v => acumular(m, v, e.docs));
        return paraItens(m);
    };
    saida.ind_pres = porElemento('indPres');
    saida.tp_nf = porElemento('tpNF');
    saida.id_dest = porElemento('idDest');
    saida.ind_final = porElemento('indFinal');
    saida.ind_iedest = porElemento('indIEDest');
    saida.ind_intermed = porElemento('indIntermed');
    saida.tp_nf_credito = porElemento('tpNFCredito');
    saida.tp_nf_debito = porElemento('tpNFDebito');
    saida.ind_ref_perda = porElemento('indRefPerda');
    saida.ind_op_cn = porElemento('cIndOpCN');
    saida.tp_integra = porElemento('tpIntegra');

    saida.mod_frete = paraItens(uniaoPorElemento(ctx, 'modFrete'));
    for (const tabela of Object.keys(CORRECOES)) {
        for (const codigo of Object.keys(CORRECOES[tabela])) {
            const it = saida[tabela].find(i => i.codigo === codigo);
            if (!it) throw new Error('Correcao para codigo inexistente: ' + tabela + '/' + codigo);
            it.descricao = CORRECOES[tabela][codigo];
        }
    }
    return saida;
}

const REGRAS = {
    origem: { formato: /^\d$/, minimo: 9 },
    cst_icms: { formato: /^\d{2}$/, minimo: 10 },
    csosn: { formato: /^\d{3}$/, minimo: 8 },
    mod_bc: { formato: /^\d$/, minimo: 4 },
    mod_bc_st: { formato: /^\d$/, minimo: 6 },
    mot_des_icms: { formato: /^\d{1,2}$/, minimo: 9 },
    cst_ipi: { formato: /^\d{2}$/, minimo: 14 },
    cst_pis_cofins: { formato: /^\d{2}$/, minimo: 30 },
    fin_nfe: { formato: /^\d$/, minimo: 6 },
    ind_pres: { formato: /^\d$/, minimo: 7 },
    mod_frete: { formato: /^\d$/, minimo: 6 },
    tp_nf: { formato: /^\d$/, minimo: 2 },
    id_dest: { formato: /^\d$/, minimo: 3 },
    ind_final: { formato: /^\d$/, minimo: 2 },
    ind_iedest: { formato: /^\d$/, minimo: 3 },
    ind_intermed: { formato: /^\d$/, minimo: 2 },
    tp_nf_credito: { formato: /^\d{2}$/, minimo: 6 },
    tp_nf_debito: { formato: /^\d{2}$/, minimo: 9 },
    ind_ref_perda: { formato: /^\d$/, minimo: 3 },
    ind_op_cn: { formato: /^\d$/, minimo: 5 },
    tp_integra: { formato: /^\d$/, minimo: 2 }
};

function versaoDoPacote(textoLeiaMe) {
    const todos = textoLeiaMe.match(/PL_\w+ v[\d.]+ \([^)]*\)/g);
    if (!todos) throw new Error('LEIA-ME.txt sem a versao do pacote do leiaute');
    return 'Pacote ' + todos[todos.length - 1];
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const ler = n => fs.readFileSync(path.join(DIR_XSD, n), 'utf8');
    const versao = versaoDoPacote(ler('LEIA-ME.txt'));
    const tabelas = extrair([ler('leiauteNFe_v4.00.xsd'), ler('tiposBasico_v4.00.xsd')]);
    // valida tudo antes de gravar qualquer arquivo (sem escrita parcial)
    for (const nome of Object.keys(REGRAS)) comum.validarTabela(nome, tabelas[nome], REGRAS[nome]);
    const caminhos = [];
    for (const nome of Object.keys(REGRAS)) {
        const meta = { titulo: TITULOS[nome], fonte: FONTE, url: URL_PORTAL, ato_ou_versao: versao, vigente_em: '', gerador: 'gerar-xsd' };
        caminhos.push(comum.escreverTabela(nome, meta, tabelas[nome], Object.assign({}, REGRAS[nome], { dir: opcoes.dir })));
    }
    return caminhos;
}

module.exports = { CORRECOES, extrair, gerar, REGRAS, analisarXml, percorrer, montarContexto, enumeracoes, descricaoDe, documentacao, versaoDoPacote, documentacoes };

if (require.main === module) {
    const caminhos = gerar();
    console.log('gerar-xsd: ' + caminhos.length + ' tabelas escritas');
}
