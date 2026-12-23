'use strict';
// Assinatura XMLDSig da DPS (NFS-e Emissor Nacional) so com modulos do Node.
// Canonicalizacao: "Canonical XML 1.0" inclusiva, sem comentarios (http://www.w3.org/TR/2001/REC-xml-c14n-20010315).
// Implementada para o XML que o proprio SCTech gera (elementos, atributos, texto, declaracao <?xml?>).
// Fora desse subconjunto (comentarios, CDATA, DOCTYPE, instrucoes, entidades proprias) o parser RECUSA em vez de adivinhar.
// Regras da Receita (pesquisa, secao 5): Signature irma de infDPS, SEM prefixo (E1228), Reference URI="#<Id>",
// transforms enveloped-signature + c14n 20010315, KeyInfo/X509Data/X509Certificate so. Depois de assinar nada reformata o XML.

const crypto = require('node:crypto');

const NS_DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const URI_C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const URI_ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature';
const ALGORITMOS = {
    sha1: { sig: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1', dig: 'http://www.w3.org/2000/09/xmldsig#sha1', hash: 'sha1' },
    sha256: { sig: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', dig: 'http://www.w3.org/2001/04/xmlenc#sha256', hash: 'sha256' },
};

// ---------- parser do subconjunto ----------
function erroXml(msg) { const e = new Error('XML fora do que o SCTech sabe assinar: ' + msg); e.codigo = 'xml_invalido'; return e; }

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
function decodificar(s) {
    return s.replace(/&(#x[0-9A-Fa-f]+|#[0-9]+|[A-Za-z]+);/g, (m, e) => {
        if (e[0] === '#') {
            const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            if (!Number.isInteger(n) || n < 1 || n > 0x10FFFF) throw erroXml('referencia de caractere invalida ' + m);
            return String.fromCodePoint(n);
        }
        if (!(e in ENTIDADES)) throw erroXml('entidade ' + m + ' nao suportada');
        return ENTIDADES[e];
    });
}

// no: { nome, attrs:[{nome,valor}], ns:Map(prefixo->uri) declaradas aqui, filhos:[no|string], pai }
function analisar(xmlBruto) {
    if (typeof xmlBruto !== 'string') throw erroXml('o XML precisa ser texto');
    if (xmlBruto.charCodeAt(0) === 0xFEFF) throw erroXml('o XML nao pode ter BOM');
    const xml = xmlBruto.replace(/\r\n?/g, '\n');
    let i = 0;
    const n = xml.length;
    if (xml.startsWith('<?xml')) {
        const f = xml.indexOf('?>');
        if (f < 0) throw erroXml('declaracao <?xml sem fechamento');
        i = f + 2;
    }
    let raiz = null, atual = null;
    const reNome = /[A-Za-z_][\w.\-]*(?::[A-Za-z_][\w.\-]*)?/y;
    while (i < n) {
        if (xml[i] !== '<') {
            let j = xml.indexOf('<', i);
            if (j < 0) j = n;
            const txt = xml.slice(i, j);
            if (!atual) { if (txt.trim() !== '') throw erroXml('texto fora do elemento raiz'); }
            else atual.filhos.push(decodificar(txt));
            i = j;
            continue;
        }
        if (xml.startsWith('<!', i) || xml.startsWith('<?', i)) throw erroXml('comentario, CDATA, DOCTYPE e instrucoes nao sao suportados');
        if (xml[i + 1] === '/') {
            const f = xml.indexOf('>', i);
            if (f < 0 || !atual) throw erroXml('tag de fechamento inesperada');
            const nome = xml.slice(i + 2, f).trim();
            if (nome !== atual.nome) throw erroXml('</' + nome + '> nao fecha <' + atual.nome + '>');
            atual = atual.pai;
            i = f + 1;
            continue;
        }
        // tag de abertura
        reNome.lastIndex = i + 1;
        const mNome = reNome.exec(xml);
        if (!mNome) throw erroXml('nome de elemento invalido');
        const no = { nome: mNome[0], attrs: [], ns: new Map(), filhos: [], pai: atual };
        i = reNome.lastIndex;
        let vazio = false;
        for (;;) {
            while (i < n && /\s/.test(xml[i])) i++;
            if (xml[i] === '>') { i++; break; }
            if (xml[i] === '/' && xml[i + 1] === '>') { vazio = true; i += 2; break; }
            reNome.lastIndex = i;
            const mA = reNome.exec(xml);
            if (!mA) throw erroXml('atributo invalido em <' + no.nome + '>');
            i = reNome.lastIndex;
            while (i < n && /\s/.test(xml[i])) i++;
            if (xml[i] !== '=') throw erroXml('atributo sem "="');
            i++;
            while (i < n && /\s/.test(xml[i])) i++;
            const asp = xml[i];
            if (asp !== '"' && asp !== '\'') throw erroXml('valor de atributo sem aspas');
            const f = xml.indexOf(asp, i + 1);
            if (f < 0) throw erroXml('valor de atributo sem fechamento');
            const valor = decodificar(xml.slice(i + 1, f).replace(/[\t\n]/g, ' '));
            if (xml.slice(i + 1, f).includes('<')) throw erroXml('"<" em valor de atributo');
            i = f + 1;
            if (mA[0] === 'xmlns') no.ns.set('', valor);
            else if (mA[0].startsWith('xmlns:')) no.ns.set(mA[0].slice(6), valor);
            else {
                if (no.attrs.some(a => a.nome === mA[0])) throw erroXml('atributo repetido ' + mA[0]);
                no.attrs.push({ nome: mA[0], valor });
            }
        }
        if (atual) atual.filhos.push(no); else if (raiz) throw erroXml('mais de um elemento raiz'); else raiz = no;
        if (!vazio) atual = no;
    }
    if (atual) throw erroXml('elemento <' + atual.nome + '> sem fechamento');
    if (!raiz) throw erroXml('sem elemento raiz');
    return raiz;
}

// ---------- namespaces ----------
function emEscopo(no) {
    const cadeia = [];
    for (let x = no; x; x = x.pai) cadeia.unshift(x);
    const m = new Map();
    cadeia.forEach(x => x.ns.forEach((uri, p) => m.set(p, uri)));
    return m;
}
function nomeLocal(q) { const k = q.indexOf(':'); return k < 0 ? q : q.slice(k + 1); }
function prefixoDe(q) { const k = q.indexOf(':'); return k < 0 ? '' : q.slice(0, k); }
function uriDoElemento(no) { return emEscopo(no).get(prefixoDe(no.nome)) || ''; }

// ---------- C14N 1.0 inclusiva ----------
const escTexto = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
const escAttr = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;').replace(/\r/g, '&#xD;');

// Canonicaliza a subarvore de `no`, no contexto dos namespaces herdados dos ancestrais.
// `excluir`: no a omitir (transform enveloped-signature quando a Signature esta dentro do que e assinado).
function canonicalizar(no, excluir) {
    const saida = [];
    function emitir(x, renderizados) {
        const escopo = emEscopo(x);
        const proprios = new Map(renderizados);
        const decls = [];
        for (const [p, uri] of escopo) {
            if (p === 'xml') continue;
            const ja = renderizados.get(p);
            if (p === '' && uri === '') { if (ja) { decls.push(['', '']); proprios.delete(''); } continue; }
            if (ja !== uri) { decls.push([p, uri]); proprios.set(p, uri); }
        }
        decls.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        const atrs = x.attrs.map(a => {
            const p = prefixoDe(a.nome);
            return { nome: a.nome, valor: a.valor, uri: p ? (escopo.get(p) || '') : '', local: nomeLocal(a.nome) };
        }).sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : a.local < b.local ? -1 : a.local > b.local ? 1 : 0));
        let s = '<' + x.nome;
        decls.forEach(([p, uri]) => { s += ' ' + (p ? 'xmlns:' + p : 'xmlns') + '="' + escAttr(uri) + '"'; });
        atrs.forEach(a => { s += ' ' + a.nome + '="' + escAttr(a.valor) + '"'; });
        saida.push(s + '>');
        x.filhos.forEach(f => {
            if (typeof f === 'string') saida.push(escTexto(f));
            else if (f !== excluir) emitir(f, proprios);
        });
        saida.push('</' + x.nome + '>');
    }
    emitir(no, new Map());
    return saida.join('');
}

// ---------- assinatura ----------
const b64 = buf => Buffer.from(buf).toString('base64');
function acharFilho(no, local, uri) {
    return (no.filhos || []).find(f => typeof f !== 'string' && nomeLocal(f.nome) === local && (uri == null || uriDoElemento(f) === uri)) || null;
}
const textoDe = no => (no.filhos || []).filter(f => typeof f === 'string').join('');

// Assina o XML (string) de um documento cuja raiz e <raizNome> e cujo elemento assinado e <infNome> (Id obrigatorio):
// DPS/infDPS (NFS-e), NFe/infNFe e, depois, evento/infEvento. Devolve o XML com <Signature> como irma do elemento assinado,
// no fim da raiz, pronto para enviar (nada mais mexe nele). Sem opcoes de raiz assina uma DPS.
function assinar(xml, { chavePem, certDerB64, algoritmo, raizNome, infNome }) {
    raizNome = raizNome || 'DPS'; infNome = infNome || 'infDPS';
    const alg = ALGORITMOS[algoritmo || 'sha1'];
    if (!alg) throw erroXml('algoritmo de assinatura desconhecido');
    const raiz = analisar(xml);
    if (nomeLocal(raiz.nome) !== raizNome) throw erroXml('a raiz precisa ser <' + raizNome + '>');
    const inf = acharFilho(raiz, infNome);
    if (!inf) throw erroXml('falta <' + infNome + '>');
    if (acharFilho(raiz, 'Signature')) throw erroXml(raizNome === 'DPS' ? 'a DPS ja esta assinada' : 'o XML ja esta assinado');
    const id = (inf.attrs.find(a => a.nome === 'Id') || {}).valor;
    if (!id || !/^[A-Za-z_][\w.\-]*$/.test(id)) throw erroXml(infNome + ' sem Id valido');
    const fim = xml.lastIndexOf('</' + raizNome + '>');
    if (fim < 0) throw erroXml('falta </' + raizNome + '>');

    const digest = crypto.createHash(alg.hash).update(Buffer.from(canonicalizar(inf), 'utf8')).digest();
    const signedInfo = '<SignedInfo>'
        + '<CanonicalizationMethod Algorithm="' + URI_C14N + '"/>'
        + '<SignatureMethod Algorithm="' + alg.sig + '"/>'
        + '<Reference URI="#' + id + '"><Transforms>'
        + '<Transform Algorithm="' + URI_ENVELOPED + '"/><Transform Algorithm="' + URI_C14N + '"/>'
        + '</Transforms><DigestMethod Algorithm="' + alg.dig + '"/><DigestValue>' + b64(digest) + '</DigestValue></Reference>'
        + '</SignedInfo>';
    // C14N do SignedInfo no contexto em que ele vai ficar: <Signature xmlns="dsig"> (sem prefixo)
    const ctx = analisar('<Signature xmlns="' + NS_DSIG + '">' + signedInfo + '</Signature>');
    const siCanon = canonicalizar(acharFilho(ctx, 'SignedInfo'));
    const valor = crypto.sign(alg.hash, Buffer.from(siCanon, 'utf8'), crypto.createPrivateKey(chavePem));
    const assinatura = '<Signature xmlns="' + NS_DSIG + '">' + signedInfo
        + '<SignatureValue>' + b64(valor) + '</SignatureValue>'
        + '<KeyInfo><X509Data><X509Certificate>' + String(certDerB64).replace(/\s+/g, '') + '</X509Certificate></X509Data></KeyInfo></Signature>';
    return xml.slice(0, fim) + assinatura + xml.slice(fim);
}
const assinarDps = (xml, opcoes) => assinar(xml, Object.assign({}, opcoes, { raizNome: 'DPS', infNome: 'infDPS' }));
const assinarNfe = (xml, opcoes) => assinar(xml, Object.assign({}, opcoes, { raizNome: 'NFe', infNome: 'infNFe' }));
// Pedido de registro de evento da NFS-e (cancelamento etc.): <pedRegEvento>/<infPedReg Id="PRE...">; Signature no fim de pedRegEvento.
const assinarPedRegEvento = (xml, opcoes) => assinar(xml, Object.assign({}, opcoes, { raizNome: 'pedRegEvento', infNome: 'infPedReg' }));

// Confere a assinatura de um XML assinado (usada nos testes e pelas Receita/SEFAZ falsas).
// dentroDe (opcional): nome local de um elemento DENTRO do XML (ex.: 'NFe' dentro de <enviNFe>) que e o documento assinado;
// os namespaces herdados dos ancestrais continuam valendo na canonicalizacao.
// -> { ok:true, algoritmo } | { ok:false, motivo }
function verificar(xmlAssinado, dentroDe) {
    let raiz;
    try { raiz = analisar(xmlAssinado); } catch (e) { return { ok: false, motivo: 'xml: ' + e.message }; }
    if (dentroDe) {
        const achar = no => { if (nomeLocal(no.nome) === dentroDe) return no; for (const f of no.filhos) if (typeof f !== 'string') { const r = achar(f); if (r) return r; } return null; };
        raiz = achar(raiz);
        if (!raiz) return { ok: false, motivo: 'sem <' + dentroDe + '>' };
    }
    const sig = acharFilho(raiz, 'Signature', NS_DSIG);
    if (!sig) return { ok: false, motivo: 'sem Signature' };
    if (sig.nome !== 'Signature') return { ok: false, motivo: 'Signature com prefixo' };
    const vazio = { filhos: [] };
    const si = acharFilho(sig, 'SignedInfo', NS_DSIG);
    const sv = acharFilho(sig, 'SignatureValue', NS_DSIG);
    const x509 = acharFilho(acharFilho(acharFilho(sig, 'KeyInfo', NS_DSIG) || vazio, 'X509Data', NS_DSIG) || vazio, 'X509Certificate', NS_DSIG);
    if (!si || !sv || !x509) return { ok: false, motivo: 'Signature incompleta' };
    const attr = (no, a) => (no && (no.attrs.find(x => x.nome === a) || {}).valor);
    if (attr(acharFilho(si, 'CanonicalizationMethod', NS_DSIG), 'Algorithm') !== URI_C14N) return { ok: false, motivo: 'c14n nao suportada' };
    const algSig = attr(acharFilho(si, 'SignatureMethod', NS_DSIG), 'Algorithm');
    const nomeAlg = Object.keys(ALGORITMOS).find(k => ALGORITMOS[k].sig === algSig);
    if (!nomeAlg) return { ok: false, motivo: 'SignatureMethod desconhecido' };
    const ref = acharFilho(si, 'Reference', NS_DSIG);
    const uri = attr(ref, 'URI') || '';
    if (!uri.startsWith('#')) return { ok: false, motivo: 'Reference URI invalida' };
    const alvo = (function procurar(no) {
        if ((no.attrs || []).some(a => a.nome === 'Id' && a.valor === uri.slice(1))) return no;
        for (const f of no.filhos) if (typeof f !== 'string') { const r = procurar(f); if (r) return r; }
        return null;
    })(raiz);
    if (!alvo) return { ok: false, motivo: 'elemento referenciado nao existe' };
    const digEsperado = textoDe(acharFilho(ref, 'DigestValue', NS_DSIG) || vazio).trim();
    const digCalc = crypto.createHash(ALGORITMOS[nomeAlg].hash).update(Buffer.from(canonicalizar(alvo, sig), 'utf8')).digest('base64');
    if (digEsperado !== digCalc) return { ok: false, motivo: 'digest nao confere' };
    let chavePublica;
    try { chavePublica = new crypto.X509Certificate(Buffer.from(textoDe(x509).replace(/\s+/g, ''), 'base64')).publicKey; }
    catch (e) { return { ok: false, motivo: 'certificado ilegivel' }; }
    const ok = crypto.verify(ALGORITMOS[nomeAlg].hash, Buffer.from(canonicalizar(si), 'utf8'), chavePublica, Buffer.from(textoDe(sv).replace(/\s+/g, ''), 'base64'));
    return ok ? { ok: true, algoritmo: nomeAlg } : { ok: false, motivo: 'assinatura nao confere' };
}

const verificarDps = xml => verificar(xml);

module.exports = { analisar, canonicalizar, assinar, assinarDps, assinarNfe, assinarPedRegEvento, verificar, verificarDps, ALGORITMOS, NS_DSIG };
