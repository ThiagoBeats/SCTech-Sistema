'use strict';
// Dados por item da nota de credito/debito (NF-e parte 3c3): indRefPerda do item referenciado (DFeReferenciado) e
// chaves de pagamento antecipado (pagAntecipadoItem). So funcoes puras — sem DOM, sem db, sem rede.
// Nada e presumido: vazio e vazio. Regras: docs/superpowers/specs/2026-12-22-nfe-p3c3-credito-debito-design.md.
(function (raiz) {

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : ''));
    const NO = () => (typeof require === 'function' ? require('./nota-operacao-core.js') : raiz.NotaOperacaoCore);

    // tabela oficial ind_ref_perda (js/tabelas-fiscais): no Node por require, no navegador pela pagina; ctx.tabelas pode substituir
    function codigosPerda(ctx) {
        let tab = ctx && ctx.tabelas && ctx.tabelas.ind_ref_perda;
        if (!tab && typeof require === 'function') { try { tab = require('./tabelas-fiscais/ind_ref_perda.js'); } catch (e) { /* cai no global */ } }
        if (!tab) tab = raiz.TabelasFiscais && raiz.TabelasFiscais.ind_ref_perda;
        return ((tab && tab.itens) || []).map(i => i.codigo);
    }
    const lista = vs => vs.length > 1 ? vs.slice(0, -1).join(', ') + ' ou ' + vs[vs.length - 1] : vs.join('');

    function normalizarRef(x) {
        const o = x && typeof x === 'object' && !Array.isArray(x) ? x : {};
        return { indRefPerda: t(o.indRefPerda) };
    }
    const refVazio = n => !n || t(n.indRefPerda) === '';
    const normalizarPag = l => NO().normalizarChaves(l);

    // { ref, pag } -> mensagens; ctx = { item, refItens: boolean, ufs?, tabelas? }
    function validar(x, ctx) {
        const c = ctx || {};
        const o = x || {};
        const P = 'Item ' + c.item + ': ';
        const erros = [];
        const ref = normalizarRef(o.ref);
        if (ref.indRefPerda !== '') {
            if (!c.refItens) erros.push(P + 'o indicador do tributo a estornar (indRefPerda) s\u00f3 vale com os itens referenciados.');
            else {
                const cods = codigosPerda(c);
                if (!cods.includes(ref.indRefPerda)) erros.push(P + 'o indicador do tributo a estornar (indRefPerda) deve ser ' + lista(cods) + '.');
            }
        }
        NO().validarChavesPag(normalizarPag(o.pag), P + 'pagamento antecipado: ', c).forEach(m => erros.push(m));
        return erros;
    }

    const api = { normalizarRef, refVazio, normalizarPag, validar };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaItemRefCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
