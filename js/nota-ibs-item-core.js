'use strict';
// Nucleo dos valores por item dos grupos da reforma (NF-e parte 3c1): estorno de credito, transferencia de credito,
// ajuste de competencia e credito presumido da ZFM. So funcoes puras — sem DOM, sem db, sem rede.
// Nada e calculado nem sugerido: vazio e vazio (nunca 0). Regras: docs/superpowers/specs/2026-12-22-nfe-p3c1-reforma-itens-design.md.
(function (raiz) {

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : ''));

    const GRUPOS = ['estorno', 'transf', 'ajuste', 'zfm'];
    const COMPET_MINIMA = '2025-01'; // minInclusive de TCompetApur (DFeTiposBasicos_v1.00.xsd)
    const CAMPOS = { estorno: ['vIBS', 'vCBS', 'dPerda'], transf: ['competApur', 'vIBS', 'vCBS'], ajuste: ['competApur', 'vIBS', 'vCBS'], zfm: ['competApur', 'vCredPres'] };
    const NOME = {
        estorno: 'estorno de crédito (gEstornoCred)',
        transf: 'transferência de crédito (gTransfCred)',
        ajuste: 'ajuste de competência (gAjusteCompet)',
        zfm: 'crédito presumido do IBS na ZFM (gCredPresIBSZFM)'
    };
    const COMPET = 'a competência da apuração (competApur)';
    const ROTULO = {
        estorno: { vIBS: 'o valor do IBS estornado (vIBSEstCred)', vCBS: 'o valor da CBS estornada (vCBSEstCred)' },
        transf: { competApur: COMPET, vIBS: 'o valor do IBS a transferir (vIBS)', vCBS: 'o valor da CBS a transferir (vCBS)' },
        ajuste: { competApur: COMPET, vIBS: 'o valor do IBS do ajuste (vIBS)', vCBS: 'o valor da CBS do ajuste (vCBS)' },
        zfm: { competApur: COMPET, vCredPres: 'o valor do crédito presumido (vCredPresIBSZFM)' }
    };

    function normalizar(x) {
        const o = x && typeof x === 'object' && !Array.isArray(x) ? x : {};
        const r = {};
        for (const g of GRUPOS) {
            const src = o[g] && typeof o[g] === 'object' && !Array.isArray(o[g]) ? o[g] : {};
            r[g] = {};
            for (const c of CAMPOS[g]) r[g][c] = t(src[c]);
        }
        return r;
    }

    const grupoPreenchido = (n, g) => !!(n && n[g]) && CAMPOS[g].some(c => t(n[g][c]) !== '');
    const vazio = n => !GRUPOS.some(g => grupoPreenchido(n, g));

    // TDec1302RTC por texto, sem ponto flutuante: ate 13 inteiros e 2 casas; '0' e '0,00' valem; vazio nao e 0.
    function centavos(texto) {
        const s = typeof texto === 'string' ? texto.trim() : '';
        const m = /^(\d{1,13})(?:[.,](\d{1,2}))?$/.exec(s);
        if (!m) return null;
        return Number(m[1] + (m[2] || '').padEnd(2, '0'));
    }

    const bissexto = a => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
    const diasDoMes = (a, m) => [31, bissexto(a) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];

    // TDataRTC: AAAA-MM-DD real, de 2000 a 2099 (calendario por calculo, sem Date)
    function dataValida(s) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return false;
        const a = Number(m[1]), me = Number(m[2]), d = Number(m[3]);
        return a >= 2000 && a <= 2099 && me >= 1 && me <= 12 && d >= 1 && d <= diasDoMes(a, me);
    }
    const competValida = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(s) && s >= COMPET_MINIMA;
    const dataBr = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t(s)); return m ? m[3] + '/' + m[2] + '/' + m[1] : t(s); };

    function validar(n, ctx) {
        const c = ctx || {};
        const pede = Array.isArray(c.pede) ? c.pede : [];
        const fonte = c.fonte || {};
        const nn = normalizar(n);
        const pre = c.item === undefined || c.item === null || c.item === '' ? '' : 'Item ' + c.item + ': ';
        const msgs = [];
        for (const g of GRUPOS) {
            if (!pede.includes(g)) {
                if (grupoPreenchido(nn, g)) msgs.push(pre + NOME[g] + ': este item não pede este grupo' + (t(fonte.cstClass) ? ' (' + t(fonte.cstClass) + ')' : '') + '; apague os valores.');
                continue;
            }
            const q = nn[g];
            for (const campo of CAMPOS[g]) {
                if (campo === 'dPerda') continue;
                const val = q[campo], rot = ROTULO[g][campo];
                if (val === '') { msgs.push(pre + NOME[g] + (t(fonte[g]) ? ', exigido pelo ' + t(fonte[g]) : '') + ': informe ' + rot + '.'); continue; }
                if (campo === 'competApur') {
                    if (!competValida(val)) msgs.push(pre + NOME[g] + ': ' + rot + ' deve ser AAAA-MM, de ' + COMPET_MINIMA + ' em diante.');
                } else if (centavos(val) === null) {
                    msgs.push(pre + NOME[g] + ': ' + rot + ' deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.');
                }
            }
            if (g === 'estorno' && q.dPerda !== '') {
                if (!dataValida(q.dPerda)) msgs.push(pre + NOME[g] + ': a data da perda (dPerda) deve ser uma data AAAA-MM-DD válida, de 2000 a 2099.');
                else if (/^\d{4}-\d{2}-\d{2}/.test(t(c.data)) && q.dPerda > t(c.data)) msgs.push(pre + NOME[g] + ': a data da perda (dPerda) não pode ser posterior à data da nota (' + dataBr(c.data) + ').');
            }
        }
        return msgs;
    }

    // Valores em centavos dos grupos em `pede`; dPerda (texto AAAA-MM-DD) so se preenchida. Supoe validar sem erros.
    function paraCalculo(n, pede) {
        const nn = normalizar(n);
        const r = {};
        for (const g of GRUPOS) {
            if (!Array.isArray(pede) || !pede.includes(g)) continue;
            const q = nn[g], o = {};
            for (const campo of CAMPOS[g]) {
                if (campo === 'competApur') o.competApur = q.competApur;
                else if (campo === 'dPerda') { if (q.dPerda !== '') o.dPerda = q.dPerda; }
                else o[campo] = centavos(q[campo]);
            }
            r[g] = o;
        }
        return r;
    }

    const api = { GRUPOS, COMPET_MINIMA, normalizar, vazio, grupoPreenchido, centavos, validar, paraCalculo };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaIbsItemCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
