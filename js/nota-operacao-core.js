'use strict';
// Nucleo da operacao da nota (NF-e parte 3a): natureza, finalidade, tipo, consumidor final, presenca,
// indicador da IE, data de saida, intermediador e notas referenciadas. So funcoes puras — sem DOM, sem db, sem rede.
// Regras: docs/superpowers/specs/2026-12-21-nfe-p3a-operacao-design.md.
(function (raiz) {

    const FE = typeof require === 'function' ? require('./fiscal-empresa-core.js') : raiz.FiscalEmpresaCore;

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : ''));
    const soDig = v => t(v).replace(/\D/g, '');
    const FINALIDADES_GERADAS = ['1', '2', '3', '4'];
    const PRES_COM_INTERMED = ['2', '3', '4', '9'];

    // Tabelas oficiais (js/tabelas-fiscais): no Node por require, no navegador pela pagina; ctx.tabelas pode substituir.
    function codigos(nome, ctx) {
        const sub = ctx && ctx.tabelas && ctx.tabelas[nome];
        let tab = sub;
        if (!tab && typeof require === 'function') { try { tab = require('./tabelas-fiscais/' + nome + '.js'); } catch (e) { /* cai no global */ } }
        if (!tab) tab = raiz.TabelasFiscais && raiz.TabelasFiscais[nome];
        return ((tab && tab.itens) || []).map(i => i.codigo);
    }

    function cnpjValido(d) {
        if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
        for (let n = 12; n <= 13; n++) {
            const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
            let s = 0;
            for (let i = 0; i < n; i++) s += Number(d[i]) * pesos[i];
            const r = s % 11;
            if ((r < 2 ? 0 : 11 - r) !== Number(d[n])) return false;
        }
        return true;
    }

    const vazia = () => ({ finNFe: '1', tpNF: '1', natOp: '', indFinal: '1', indPres: '', indIEDest: '', dhSaiEnt: '', indIntermed: '', intermed: { cnpj: '', id: '' }, nfref: [], origem: null });

    function padrao(empresa) {
        const nfe = FE.normalizarNfe(empresa && empresa.nfe);
        return Object.assign(vazia(), { natOp: nfe.natureza_operacao, indPres: nfe.trib.ind_pres });
    }

    function padraoDeOrigem(empresa, finNFe, original) {
        const o = original && typeof original === 'object' ? original : {};
        const fin = FINALIDADES_GERADAS.includes(t(finNFe)) && t(finNFe) !== '1' ? t(finNFe) : '4';
        const chave = t(o.chave);
        return Object.assign(vazia(), {
            finNFe: fin,
            tpNF: fin === '4' ? '0' : '1',
            natOp: '',
            indPres: '',
            indFinal: t(o.ide && o.ide.indFinal),
            indIEDest: t(o.dest && o.dest.indIEDest),
            nfref: [{ tipo: 'refNFe', chave }],
            origem: { chave, tentativa_id: t(o.tentativa_id) }
        });
    }

    function normalizar(op) {
        const x = op && typeof op === 'object' ? op : {};
        const im = x.intermed && typeof x.intermed === 'object' ? x.intermed : {};
        const nfref = (Array.isArray(x.nfref) ? x.nfref : []).filter(r => r && typeof r === 'object').map(r => {
            const n = {};
            Object.keys(r).forEach(k => { n[k] = typeof r[k] === 'string' || typeof r[k] === 'number' ? t(r[k]) : ''; });
            n.tipo = t(r.tipo);
            return n;
        });
        const og = x.origem && typeof x.origem === 'object' ? { chave: t(x.origem.chave), tentativa_id: t(x.origem.tentativa_id) } : null;
        return {
            finNFe: t(x.finNFe), tpNF: t(x.tpNF), natOp: t(x.natOp), indFinal: t(x.indFinal), indPres: t(x.indPres),
            indIEDest: t(x.indIEDest), dhSaiEnt: t(x.dhSaiEnt), indIntermed: t(x.indIntermed),
            intermed: { cnpj: soDig(im.cnpj), id: t(im.id) },
            nfref, origem: og
        };
    }

    function tipoIE(ie) {
        const s = t(ie);
        if (s === '') return 'vazia';
        if (/^\d+$/.test(s)) return 'digitos';
        if (s.toLocaleLowerCase('pt-BR') === 'isento') return 'isento';
        return 'outro';
    }
    function indIEDestPermitidos(ie) {
        const k = tipoIE(ie);
        return k === 'digitos' ? ['1'] : k === 'isento' ? ['2'] : k === 'vazia' ? ['2', '9'] : [];
    }
    function indIEDestPadrao(ie) {
        const k = tipoIE(ie);
        return k === 'digitos' ? '1' : k === 'isento' ? '2' : k === 'vazia' ? '9' : '';
    }

    // 'AAAA-MM-DDTHH:MM[:SS]' valido (calendario e hora) -> ms em -03:00; senao null
    function msSaida(s) {
        const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s);
        if (!m) return null;
        const [a, mo, d, h, mi, se] = m.slice(1).map(v => (v === undefined ? 0 : Number(v)));
        const dt = new Date(Date.UTC(a, mo - 1, d, h, mi, se));
        if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || h > 23 || mi > 59 || se > 59) return null;
        return dt.getTime() + 3 * 3600 * 1000;
    }

    function validar(opEntrada, ctx) {
        const op = normalizar(opEntrada);
        const c = ctx || {};
        const ie = c.ie;
        const erros = [];
        const add = m => erros.push(m);

        // natureza
        if (op.natOp === '') add('Opera\u00e7\u00e3o: informe a natureza da opera\u00e7\u00e3o.');
        else if (op.natOp.length > 60) add('Opera\u00e7\u00e3o: a natureza da opera\u00e7\u00e3o pode ter at\u00e9 60 caracteres.');

        // finalidade
        const pendencia = FE.pendenciaFinalidade(op.finNFe);
        if (pendencia) add(pendencia);
        else if (!FINALIDADES_GERADAS.includes(op.finNFe) || !codigos('fin_nfe', c).includes(op.finNFe)) add('Opera\u00e7\u00e3o: finalidade inv\u00e1lida.');

        // tipo
        if (!codigos('tp_nf', c).includes(op.tpNF)) add('Opera\u00e7\u00e3o: escolha o tipo da nota (entrada ou sa\u00edda).');
        else if (op.tpNF === '0' && (op.finNFe === '1' || op.finNFe === '2')) add('Opera\u00e7\u00e3o: nota de entrada (tpNF 0) s\u00f3 vale para devolu\u00e7\u00e3o.');

        // consumidor final
        if (!codigos('ind_final', c).includes(op.indFinal)) add('Opera\u00e7\u00e3o: escolha se o destinat\u00e1rio \u00e9 consumidor final.');
        else if (op.indFinal === '0' && op.indIEDest === '9') add('Opera\u00e7\u00e3o: destinat\u00e1rio n\u00e3o contribuinte do ICMS precisa ser consumidor final.');

        // indicador da IE
        const k = tipoIE(ie);
        if (k === 'outro') add('Destinat\u00e1rio: inscri\u00e7\u00e3o estadual inv\u00e1lida.');
        else if (!codigos('ind_iedest', c).includes(op.indIEDest)) add('Destinat\u00e1rio: escolha o indicador da inscri\u00e7\u00e3o estadual.');
        else if (!indIEDestPermitidos(ie).includes(op.indIEDest)) {
            if (k === 'digitos') add('Destinat\u00e1rio: com inscri\u00e7\u00e3o estadual informada, o indicador da IE \u00e9 "1 \u2014 Contribuinte".');
            else if (k === 'isento') add('Destinat\u00e1rio: com inscri\u00e7\u00e3o estadual "isento", o indicador da IE \u00e9 "2 \u2014 Contribuinte isento".');
            else if (op.indIEDest === '1') add('Destinat\u00e1rio: contribuinte do ICMS precisa da inscri\u00e7\u00e3o estadual.');
        }

        // presenca
        const presOk = codigos('ind_pres', c).includes(op.indPres);
        if (!presOk) add('Opera\u00e7\u00e3o: escolha o indicador de presen\u00e7a.');

        // intermediador
        const indOk = op.indIntermed === '' || codigos('ind_intermed', c).includes(op.indIntermed);
        if (presOk) {
            if (PRES_COM_INTERMED.includes(op.indPres)) {
                if (op.indIntermed === '' || !indOk) add('Opera\u00e7\u00e3o: informe se houve intermediador (obrigat\u00f3rio para presen\u00e7a 2, 3, 4 ou 9).');
            } else if (op.indIntermed !== '') add('Opera\u00e7\u00e3o: o intermediador s\u00f3 se informa nas presen\u00e7as 2, 3, 4 ou 9.');
        }
        if (op.indIntermed === '1') {
            if (op.intermed.cnpj === '') add('Intermediador: informe o CNPJ.');
            else if (!cnpjValido(op.intermed.cnpj)) add('Intermediador: CNPJ inv\u00e1lido.');
            if (op.intermed.id.length < 2 || op.intermed.id.length > 60) add('Intermediador: informe o identificador cadastrado (2 a 60 caracteres).');
        }

        // data/hora de saida
        if (op.dhSaiEnt !== '') {
            const s = msSaida(op.dhSaiEnt);
            if (s === null) add('Opera\u00e7\u00e3o: data/hora de sa\u00edda inv\u00e1lida.');
            else {
                const e = Date.parse(t(c.dhEmi));
                if (Number.isFinite(e) && s < e) add('Opera\u00e7\u00e3o: a data/hora de sa\u00edda n\u00e3o pode ser anterior \u00e0 emiss\u00e3o.');
            }
        }

        // referencias (so a contagem; cada referencia e validada na Task 3)
        if (['2', '3', '4'].includes(op.finNFe) && op.nfref.length === 0) add('Opera\u00e7\u00e3o: a finalidade ' + op.finNFe + ' exige pelo menos uma nota referenciada.');

        return erros;
    }

    const api = { padrao, padraoDeOrigem, normalizar, indIEDestPermitidos, indIEDestPadrao, validar, cnpjValido, FINALIDADES_GERADAS, PRES_COM_INTERMED };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaOperacaoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
