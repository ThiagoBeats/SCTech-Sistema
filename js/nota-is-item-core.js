'use strict';
// Imposto Seletivo (IS) por item da NF-e (parte 3c4): base, aliquota, aliquota por valor, unidade/quantidade e valor, todos digitados.
// So funcoes puras — sem DOM, sem db, sem rede. Nada e presumido nem calculado: vazio e vazio (nunca 0).
// Regras: docs/superpowers/specs/2026-12-22-nfe-p3c4-seletivo-simples-design.md.
(function (raiz) {

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : ''));
    const NI = () => (typeof require === 'function' ? require('./nota-ibs-item-core.js') : raiz.NotaIbsItemCore);
    const NO = () => (typeof require === 'function' ? require('./nota-operacao-core.js') : raiz.NotaOperacaoCore);

    const CAMPOS = ['vBCIS', 'pIS', 'adRemIS', 'uTrib', 'qTrib', 'vIS'];
    const ROTULO = { vBCIS: 'a base de cálculo (vBCIS)', pIS: 'a alíquota em percentual (pIS)', vIS: 'o valor do Imposto Seletivo (vIS)' };

    function normalizar(x) {
        const o = x && typeof x === 'object' && !Array.isArray(x) ? x : {};
        const r = {};
        CAMPOS.forEach(c => { r[c] = t(o[c]); });
        return r;
    }
    const vazio = n => !n || typeof n !== 'object' || CAMPOS.every(c => t(n[c]) === '');
    // o produto tem IS quando CST e cClassTrib do IS estao os dois preenchidos
    const produtoTemIs = p => !!p && typeof p === 'object' && t(p.cst_is) !== '' && t(p.cclasstrib_is) !== '';

    // n = valores digitados; ctx = { item, temIs }
    function validar(n, ctx) {
        const c = ctx || {};
        const bruto = n && typeof n === 'object' && !Array.isArray(n) ? n : {};
        const nn = normalizar(bruto);
        if (vazio(nn)) return [];
        const P = 'Item ' + c.item + ': ';
        const PI = P + 'Imposto Seletivo: ';
        if (!c.temIs) return [P + 'este produto não tem Imposto Seletivo (CST e cClassTrib do IS no produto fiscal); apague os valores do Imposto Seletivo do item.'];
        const erros = [];
        ['vBCIS', 'pIS', 'vIS'].forEach(k => { if (nn[k] === '') erros.push(PI + 'informe ' + ROTULO[k] + '.'); });
        if ((nn.uTrib === '') !== (nn.qTrib === '')) erros.push(PI + 'informe a unidade (uTrib) e a quantidade (qTrib) juntas, ou deixe as duas em branco.');
        const cent = k => nn[k] !== '' && NI().centavos(nn[k]) === null;
        const pct = k => nn[k] !== '' && NI().percentual(nn[k]) === null;
        const FMT_DIN = ' deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.';
        const FMT_PCT = ' deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).';
        if (cent('vBCIS')) erros.push(PI + ROTULO.vBCIS + FMT_DIN);
        if (pct('pIS')) erros.push(PI + ROTULO.pIS + FMT_PCT);
        if (pct('adRemIS')) erros.push(PI + 'a alíquota por valor (adRemIS)' + FMT_PCT);
        // padrão TStringRTC do XSD: 1ª e última letra de U+0021 a U+00FF, as do meio de U+0020 a U+00FF; as pontas já vêm aparadas pelo normalizar
        if (nn.uTrib !== '' && (nn.uTrib.length > 6 || !/^[!-\u00ff]([ -\u00ff]*[!-\u00ff])?$/.test(nn.uTrib))) erros.push(PI + 'a unidade (uTrib) deve ter de 1 a 6 caracteres, sem tab e sem símbolos como € (só letras, números e símbolos do Latin-1); espaços no começo e no fim são ignorados.');
        if (nn.qTrib !== '' && NO().qExportXml(nn.qTrib) === '') erros.push(PI + 'a quantidade (qTrib) deve ser maior que zero, com até 11 inteiros e 4 casas decimais.');
        if (cent('vIS')) erros.push(PI + ROTULO.vIS + FMT_DIN);
        return erros;
    }

    // supoe validar sem erros; tudo vazio -> null (so saem CSTIS e cClassTribIS)
    function paraXml(x) {
        const n = normalizar(x);
        if (vazio(n)) return null;
        const r = { vBC: NI().centavos(n.vBCIS), p: Number(NI().percentual(n.pIS)).toFixed(4) };
        if (n.adRemIS !== '') r.adRem = Number(NI().percentual(n.adRemIS)).toFixed(4);
        if (n.uTrib !== '' && n.qTrib !== '') { r.uTrib = n.uTrib; r.qTrib = NO().qExportXml(n.qTrib); }
        r.v = NI().centavos(n.vIS);
        return r;
    }

    const api = { CAMPOS, normalizar, vazio, produtoTemIs, validar, paraXml };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaIsItemCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
