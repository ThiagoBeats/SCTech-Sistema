'use strict';
// Gera js/nfe-grupos-xsd.js: o mapa dos grupos de imposto da NF-e (ICMS, IPI, PIS, COFINS, ST, DIFAL, ICMSTot)
// lido do XSD oficial — ordem das tags, obrigatoriedade, conjuntos "tudo ou nada" e escolhas.
// So le servidor/schemas/nfe (nao usa rede; --local e ignorado).
const fs = require('node:fs');
const path = require('node:path');
const comum = require('./comum');
const xsd = require('./gerar-xsd');

const DIR_XSD = path.join(comum.RAIZ, 'servidor', 'schemas', 'nfe');
const DESTINO = path.join(comum.RAIZ, 'js', 'nfe-grupos-xsd.js');
const FONTE = 'Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)';

const GRUPOS = [
    'ICMS00', 'ICMS02', 'ICMS10', 'ICMS15', 'ICMS20', 'ICMS30', 'ICMS40', 'ICMS51', 'ICMS53', 'ICMS60', 'ICMS61', 'ICMS70', 'ICMS90',
    'ICMSPart', 'ICMSST', 'ICMSSN101', 'ICMSSN102', 'ICMSSN201', 'ICMSSN202', 'ICMSSN500', 'ICMSSN900',
    'IPITrib', 'IPINT', 'PISAliq', 'PISQtde', 'PISNT', 'PISOutr', 'PISST', 'COFINSAliq', 'COFINSQtde', 'COFINSNT', 'COFINSOutr', 'COFINSST',
    'ICMSUFDest', 'ICMSTot'
];

// Subarvores do IBS/CBS que a NF-e deste projeto ainda nao emite (ficam para as proximas partes). So podem ser opcionais no XSD.
const EXCLUIR_RTC = ['gIBSCBSMono', 'gTribSN', 'gTribCompraGov', 'gMono'];
// Arvores: { nome: [tipo complexo | elemento] }
const ARVORES = { IBSCBS: { tipo: 'TTribNFe' }, IBSCBSTot: { elemento: 'IBSCBSTot' } };

const semPrefixo = s => String(s || '').replace(/^.*:/, '');

function ocorrencia(no, nome, padrao) {
    const v = no.attrs[nome];
    return v === undefined ? padrao : v;
}

function elementoUnico(arvore, nome) {
    const achados = [];
    for (const n of xsd.percorrer(arvore)) if (n.tag === 'xs:element' && n.attrs.name === nome) achados.push(n);
    if (achados.length !== 1) throw new Error('Grupo ' + nome + ': esperado 1 elemento no XSD, achei ' + achados.length);
    return achados[0];
}

function tipoDe(el) {
    if (el.attrs.type) return semPrefixo(el.attrs.type);
    const st = el.filhos.find(f => f.tag === 'xs:simpleType');
    const r = st && st.filhos.find(f => f.tag === 'xs:restriction');
    return r ? semPrefixo(r.attrs.base) : '';
}

// Conteudo (xs:sequence/xs:choice) do elemento: tipo inline ou complexType nomeado.
function modeloDo(ctx, complexos, el) {
    let ct = el.filhos.find(f => f.tag === 'xs:complexType');
    if (!ct && el.attrs.type) ct = complexos[semPrefixo(el.attrs.type)];
    if (!ct) throw new Error('Elemento ' + el.attrs.name + ' sem xs:complexType');
    const modelo = ct.filhos.filter(f => f.tag === 'xs:sequence' || f.tag === 'xs:choice');
    if (modelo.length !== 1 || modelo[0].tag !== 'xs:sequence') throw new Error('Elemento ' + el.attrs.name + ': modelo de conteudo inesperado (esperava uma xs:sequence)');
    return modelo[0];
}

// Achata sequence/choice em lista de nos. Falha alto em qualquer construcao que o mapa nao saiba representar.
function achatar(ctx, no, st, saida, onde) {
    for (const f of no.filhos) {
        if (f.tag === 'xs:annotation') continue;
        if (f.tag === 'xs:element') {
            if (f.attrs.maxOccurs && f.attrs.maxOccurs !== '1') throw new Error(onde + ': maxOccurs ' + f.attrs.maxOccurs + ' em ' + f.attrs.name + ' nao suportado');
            const min = ocorrencia(f, 'minOccurs', '1');
            if (min !== '0' && min !== '1') throw new Error(onde + ': minOccurs ' + min + ' em ' + f.attrs.name + ' nao suportado');
            const tipo = tipoDe(f);
            const { valores } = xsd.enumeracoes(ctx, f);
            const n = { tag: f.attrs.name, tipo, min: +min, opc: /Opc$/.test(tipo) };
            if (valores.length) n.enum = valores;
            n.conj = st.conj.slice();
            if (st.escolha) n.escolha = { id: st.escolha.id, ramo: st.escolha.ramo };
            saida.push(n);
        } else if (f.tag === 'xs:sequence') {
            const min = ocorrencia(f, 'minOccurs', '1'), max = ocorrencia(f, 'maxOccurs', '1');
            if (max !== '1' || (min !== '0' && min !== '1')) throw new Error(onde + ': xs:sequence com ocorrencia ' + min + '..' + max + ' nao suportada');
            if (min === '0') {
                const pai = st.conj.length ? st.conj[st.conj.length - 1] : '';
                st.contagem[pai] = (st.contagem[pai] || 0) + 1;
                const id = pai ? pai + '.' + st.contagem[pai] : 'c' + st.contagem[pai];
                achatar(ctx, f, Object.assign({}, st, { conj: st.conj.concat(id) }), saida, onde);
            } else achatar(ctx, f, st, saida, onde);
        } else if (f.tag === 'xs:choice') {
            const min = ocorrencia(f, 'minOccurs', '1'), max = ocorrencia(f, 'maxOccurs', '1');
            if (min !== '1' || max !== '1') throw new Error(onde + ': xs:choice com ocorrencia ' + min + '..' + max + ' nao suportada');
            if (st.escolha) throw new Error(onde + ': escolha aninhada nao suportada');
            st.contagem.__escolhas = (st.contagem.__escolhas || 0) + 1;
            const id = 'e' + st.contagem.__escolhas;
            f.filhos.filter(r => r.tag !== 'xs:annotation').forEach((ramo, i) => {
                const escolha = { id, ramo: i + 1 };
                if (ramo.tag === 'xs:sequence') achatar(ctx, ramo, Object.assign({}, st, { escolha }), saida, onde);
                else if (ramo.tag === 'xs:element') achatar(ctx, { filhos: [ramo] }, Object.assign({}, st, { escolha }), saida, onde);
                else throw new Error(onde + ': ramo de escolha ' + ramo.tag + ' nao suportado');
            });
        } else throw new Error(onde + ': construcao ' + f.tag + ' nao suportada');
    }
}

// ---------- arvores (IBSCBS / IBSCBSTot): estrutura aninhada, na ordem do XSD ----------
function conteudoDe(ct, onde) {
    const modelo = ct.filhos.filter(f => f.tag === 'xs:sequence' || f.tag === 'xs:choice');
    if (modelo.length !== 1 || modelo[0].tag !== 'xs:sequence') throw new Error(onde + ': modelo de conteudo inesperado (esperava uma xs:sequence)');
    return modelo[0];
}

// Preenche `saida` com os nos filhos de uma xs:sequence. `forcaMin0`: o no esta num ramo de choice opcional.
function filhosDaSequencia(ctx, complexos, seq, saida, onde, escolhaPai, contagem) {
    for (const f of seq.filhos) {
        if (f.tag === 'xs:annotation') continue;
        if (f.tag === 'xs:element') {
            const nome = f.attrs.name;
            if (f.attrs.maxOccurs && f.attrs.maxOccurs !== '1') throw new Error(onde + ': maxOccurs ' + f.attrs.maxOccurs + ' em ' + nome + ' nao suportado');
            const min = ocorrencia(f, 'minOccurs', '1');
            if (min !== '0' && min !== '1') throw new Error(onde + ': minOccurs ' + min + ' em ' + nome + ' nao suportado');
            const minEfetivo = escolhaPai ? 0 : +min;
            if (EXCLUIR_RTC.includes(nome)) {
                if (minEfetivo !== 0) throw new Error(onde + ': ' + nome + ' (excluido do mapa) e obrigatorio no XSD');
                continue;
            }
            const n = { tag: nome };
            let ct = f.filhos.find(x => x.tag === 'xs:complexType');
            if (!ct && f.attrs.type && complexos[semPrefixo(f.attrs.type)]) ct = complexos[semPrefixo(f.attrs.type)];
            if (ct) {
                n.min = minEfetivo;
                n.filhos = arvoreFilhos(ctx, complexos, ct, onde + '.' + nome);
            } else {
                n.tipo = tipoDe(f);
                n.min = minEfetivo;
                const { valores } = xsd.enumeracoes(ctx, f);
                if (valores.length) n.enum = valores;
            }
            if (escolhaPai) n.escolha = Object.assign({}, escolhaPai);
            saida.push(n);
        } else if (f.tag === 'xs:sequence') {
            const min = ocorrencia(f, 'minOccurs', '1'), max = ocorrencia(f, 'maxOccurs', '1');
            if (min !== '1' || max !== '1') throw new Error(onde + ': xs:sequence com ocorrencia ' + min + '..' + max + ' nao suportada na arvore');
            filhosDaSequencia(ctx, complexos, f, saida, onde, escolhaPai, contagem);   // sequencia obrigatoria: achata
        } else if (f.tag === 'xs:choice') {
            const min = ocorrencia(f, 'minOccurs', '1'), max = ocorrencia(f, 'maxOccurs', '1');
            if (max !== '1' || (min !== '0' && min !== '1')) throw new Error(onde + ': xs:choice com ocorrencia ' + min + '..' + max + ' nao suportada');
            if (escolhaPai) throw new Error(onde + ': escolha aninhada nao suportada');
            contagem.n = (contagem.n || 0) + 1;
            const id = 'e' + contagem.n;
            f.filhos.filter(r => r.tag !== 'xs:annotation').forEach((ramo, i) => {
                if (ramo.tag !== 'xs:element') throw new Error(onde + ': ramo de escolha ' + ramo.tag + ' nao suportado na arvore');
                // choice opcional (min 0): cada ramo e opcional; obrigatoria: um deles e obrigatorio (escolha.obrig)
                const escolha = { id, ramo: i + 1 };
                if (min === '1') escolha.obrig = true;
                filhosDaSequencia(ctx, complexos, { filhos: [ramo] }, saida, onde, escolha, contagem);
            });
        } else throw new Error(onde + ': construcao ' + f.tag + ' nao suportada na arvore');
    }
}

function arvoreFilhos(ctx, complexos, ct, onde) {
    const saida = [];
    filhosDaSequencia(ctx, complexos, conteudoDe(ct, onde), saida, onde, null, {});
    return saida;
}

function arvoreDe(ctx, complexos, cfg, nome) {
    let ct, min = 1;
    if (cfg.tipo) {
        ct = complexos[cfg.tipo];
        if (!ct) throw new Error('Arvore ' + nome + ': tipo ' + cfg.tipo + ' nao encontrado no XSD');
    } else {
        const el = elementoUnico(ctx.arvore, cfg.elemento);
        min = +ocorrencia(el, 'minOccurs', '1');
        ct = el.filhos.find(x => x.tag === 'xs:complexType') || complexos[semPrefixo(el.attrs.type)];
        if (!ct) throw new Error('Arvore ' + nome + ': ' + cfg.elemento + ' sem tipo complexo');
    }
    const filhos = arvoreFilhos(ctx, complexos, ct, nome);
    if (!filhos.length) throw new Error('Arvore ' + nome + ' sem tags');
    return { tag: nome, min, filhos };
}

function valoresUnicos(ctx, arvore, nome) {
    const res = [];
    for (const n of xsd.percorrer(arvore)) if (n.tag === 'xs:element' && n.attrs.name === nome) res.push(xsd.enumeracoes(ctx, n).valores);
    if (!res.length || !res.every(v => v.length)) throw new Error('Enumeracao ' + nome + ' ausente no XSD');
    const chave = JSON.stringify(res[0]);
    if (!res.every(v => JSON.stringify(v) === chave)) throw new Error('Enumeracao ' + nome + ' diverge entre os grupos do XSD');
    return res[0];
}

// xsdTextos: texto do leiauteNFe (ou lista com os XSDs que o completam, ex.: tiposBasico, DFeTiposBasicos). Devolve { grupos, enums, arvores }.
function extrair(xsdTextos) {
    const ctx = xsd.montarContexto(xsdTextos);
    const complexos = {};
    for (const n of xsd.percorrer(ctx.arvore)) if (n.tag === 'xs:complexType' && n.attrs.name) complexos[n.attrs.name] = n;

    const grupos = {};
    for (const nome of GRUPOS) {
        const el = elementoUnico(ctx.arvore, nome);
        const nos = [];
        achatar(ctx, modeloDo(ctx, complexos, el), { conj: [], contagem: {}, escolha: null }, nos, nome);
        if (!nos.length) throw new Error('Grupo ' + nome + ' sem tags');
        grupos[nome] = { nos };
    }

    const motDesICMS = {};
    for (const nome of GRUPOS) {
        const no = grupos[nome].nos.find(n => n.tag === 'motDesICMS');
        if (no) motDesICMS[nome] = no.enum.slice();
    }
    const enums = {
        motDesICMS,
        motDesICMSST: valoresUnicos(ctx, ctx.arvore, 'motDesICMSST'),
        indDeduzDeson: valoresUnicos(ctx, ctx.arvore, 'indDeduzDeson'),
        tpRegimeIBSCBS: valoresUnicos(ctx, ctx.arvore, 'tpRegimeIBSCBS'),
        tpALCZFMCBS: valoresUnicos(ctx, ctx.arvore, 'tpALCZFMCBS'),
        indBemMovelUsado: valoresUnicos(ctx, ctx.arvore, 'indBemMovelUsado'),
        indTransicao408: valoresUnicos(ctx, ctx.arvore, 'indTransicao408'),
        pICMSInter: valoresUnicos(ctx, ctx.arvore, 'pICMSInter'),
        indSomaPISST: valoresUnicos(ctx, ctx.arvore, 'indSomaPISST'),
        indEscala: valoresUnicos(ctx, ctx.arvore, 'indEscala'),
        motRedAdRem: valoresUnicos(ctx, ctx.arvore, 'motRedAdRem')
    };
    const arvores = {};
    for (const nome of Object.keys(ARVORES)) arvores[nome] = arvoreDe(ctx, complexos, ARVORES[nome], nome);
    return { grupos, enums, arvores };
}

// Descricoes oficiais (documentacao do XSD) das enumeracoes pequenas que a tela mostra.
function descricoes(xsdTextos) {
    const ctx = xsd.montarContexto(xsdTextos);
    const saida = {};
    for (const nome of ['indDeduzDeson', 'motRedAdRem', 'tpRegimeIBSCBS', 'indBemMovelUsado']) {
        const el = Array.from(xsd.percorrer(ctx.arvore)).find(n => n.tag === 'xs:element' && n.attrs.name === nome);
        const { valores, docs } = xsd.enumeracoes(ctx, el);
        saida[nome] = {};
        for (const v of valores) {
            const d = xsd.descricaoDe(v, docs);
            if (!d) throw new Error('Descricao oficial ausente: ' + nome + ' ' + v);
            saida[nome][v] = d;
        }
    }
    // tpCredPresIBSZFM: a lista "0 - texto;" esta na segunda documentacao do elemento que a traz
    const zfm = Array.from(xsd.percorrer(ctx.arvore)).filter(n => n.tag === 'xs:element' && n.attrs.name === 'tpCredPresIBSZFM' && xsd.documentacoes(n).length > 1);
    if (zfm.length !== 1) throw new Error('tpCredPresIBSZFM: esperado 1 elemento com a lista de valores no XSD, achei ' + zfm.length);
    const { valores } = xsd.enumeracoes(ctx, zfm[0]);
    saida.tpCredPresIBSZFM = {};
    for (const v of valores) {
        const d = xsd.descricaoDe(v, xsd.documentacoes(zfm[0]));
        if (!d) throw new Error('Descricao oficial ausente: tpCredPresIBSZFM ' + v);
        saida.tpCredPresIBSZFM[v] = d;
    }
    return saida;
}

function serializar(meta, dados) {
    const linhas = [];
    linhas.push('// GERADO por tools/tabelas-fiscais/gerar-grupos.js — nao editar a mao');
    linhas.push('(function (raiz, dados) {');
    linhas.push("    if (typeof module === 'object' && module.exports) module.exports = dados;");
    linhas.push('    else raiz.NfeGruposXsd = dados;');
    linhas.push("})(typeof self !== 'undefined' ? self : this, {");
    linhas.push('"meta":' + JSON.stringify(meta) + ',');
    linhas.push('"grupos":{');
    const nomes = Object.keys(dados.grupos);
    nomes.forEach((nome, i) => {
        linhas.push(JSON.stringify(nome) + ':{"nos":[');
        linhas.push(dados.grupos[nome].nos.map(n => JSON.stringify(n)).join(',\n'));
        linhas.push(']}' + (i < nomes.length - 1 ? ',' : ''));
    });
    linhas.push('},');
    linhas.push('"enums":' + JSON.stringify(dados.enums) + ',');
    linhas.push('"arvores":' + JSON.stringify(dados.arvores) + ',');
    linhas.push('"descricoes":' + JSON.stringify(dados.descricoes));
    linhas.push('});');
    return linhas.join('\n') + '\n';
}

function textos() {
    const ler = n => fs.readFileSync(path.join(DIR_XSD, n), 'utf8');
    return { leiaute: [ler('leiauteNFe_v4.00.xsd'), ler('tiposBasico_v4.00.xsd'), ler('DFeTiposBasicos_v1.00.xsd')], leiaMe: ler('LEIA-ME.txt') };
}

// Conteudo gerado (sem meta.gerado_em): usado por gerar() e pelo teste "arquivo em dia".
function conteudo() {
    const t = textos();
    const { grupos, enums, arvores } = extrair(t.leiaute);
    return { fonte: FONTE + ' — ' + xsd.versaoDoPacote(t.leiaMe), grupos, enums, arvores, descricoes: descricoes(t.leiaute) };
}

function gerar(opcoes) {
    opcoes = opcoes || {};
    const c = conteudo();   // falha antes de escrever qualquer coisa
    const destino = opcoes.destino || DESTINO;
    let geradoEm = comum.hojeISO ? comum.hojeISO() : new Date().toISOString().slice(0, 10);
    // saida deterministica: sem mudanca no conteudo, mantem a data do arquivo atual
    if (fs.existsSync(destino)) {
        try {
            delete require.cache[require.resolve(destino)];
            const atual = require(destino);
            delete require.cache[require.resolve(destino)];
            const mesmo = atual && atual.meta && atual.meta.fonte === c.fonte &&
                JSON.stringify({ g: atual.grupos, e: atual.enums, a: atual.arvores, d: atual.descricoes }) === JSON.stringify({ g: c.grupos, e: c.enums, a: c.arvores, d: c.descricoes });
            if (mesmo) geradoEm = atual.meta.gerado_em;
        } catch (e) { /* arquivo ilegivel: regera */ }
    }
    const meta = { gerado_em: geradoEm, fonte: c.fonte };
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, serializar(meta, c).replace(/\n/g, '\r\n'), 'utf8');
    return destino;
}

module.exports = { extrair, conteudo, gerar, GRUPOS, EXCLUIR_RTC };

if (require.main === module) {
    console.log('gerar-grupos: ' + gerar() + ' escrito');
}
