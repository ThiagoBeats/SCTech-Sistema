'use strict';
// Nucleo dos valores por item dos grupos da reforma (NF-e parte 3c1): estorno de credito, transferencia de credito,
// ajuste de competencia e credito presumido da ZFM. So funcoes puras — sem DOM, sem db, sem rede.
// Nada e calculado nem sugerido: vazio e vazio (nunca 0). Regras: docs/superpowers/specs/2026-12-22-nfe-p3c1-reforma-itens-design.md.
(function (raiz) {

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : ''));

    const GRUPOS = ['estorno', 'transf', 'ajuste', 'zfm'];
    // 3c2b: grupos opcionais do item (gDevTrib por escopo, gRedBC, gALCZFMCBS, indBemMovelUsado, indTransicao408)
    const GRUPOS_REFORMA = ['devUF', 'devMun', 'devCBS', 'redBC', 'zfmCBS', 'bemUsado', 'transicao', 'tribSN'];
    const TODOS = GRUPOS.concat(GRUPOS_REFORMA);
    const COMPET_MINIMA = '2025-01'; // minInclusive de TCompetApur (DFeTiposBasicos_v1.00.xsd)
    const CAMPOS = { estorno: ['vIBS', 'vCBS', 'dPerda'], transf: ['competApur', 'vIBS', 'vCBS'], ajuste: ['competApur', 'vIBS', 'vCBS'], zfm: ['competApur', 'vCredPres'],
        devUF: ['pDevTrib', 'vDevTrib'], devMun: ['pDevTrib', 'vDevTrib'], devCBS: ['pDevTrib', 'vDevTrib'],
        redBC: ['vRedBCIBS', 'vRedBCCBS'], zfmCBS: ['tpALCZFMCBS', 'nProcSuframa', 'pAliqEfetRegCBS', 'vTribRegCBS'],
        bemUsado: ['indBemMovelUsado'], transicao: ['indTransicao408'], tribSN: ['pIBSSN', 'vIBSSN', 'pCBSSN', 'vCBSSN'] };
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

    // Enums do XSD (NfeGruposXsd), resolvidos na hora do uso como em fiscal-empresa-core.js; nunca escritos a mao aqui.
    const gruposXsd = () => (typeof require === 'function' ? (() => { try { return require('./nfe-grupos-xsd.js'); } catch (e) { return null; } })() : null) || raiz.NfeGruposXsd || { enums: {}, descricoes: {} };
    const enumXsd = nome => gruposXsd().enums[nome] || [];
    const lista = vs => vs.length > 1 ? vs.slice(0, -1).join(', ') + ' ou ' + vs[vs.length - 1] : vs.join('');
    const NOME_NOVO = {
        devUF: 'devolução de tributo do IBS estadual (gDevTrib)', devMun: 'devolução de tributo do IBS municipal (gDevTrib)', devCBS: 'devolução de tributo da CBS (gDevTrib)',
        redBC: 'a redução da base (gRedBC)', zfmCBS: 'a ZFM/ALC da CBS (gALCZFMCBS)', transicao: 'o art. 408 (indTransicao408)'
    };
    const APAGAR = {
        devUF: 'a devolução de tributo do IBS estadual (gDevTrib)', devMun: 'a devolução de tributo do IBS municipal (gDevTrib)', devCBS: 'a devolução de tributo da CBS (gDevTrib)',
        redBC: 'a redução da base (gRedBC)', transicao: 'o art. 408 (indTransicao408)', zfmCBS: 'a ZFM/ALC da CBS (gALCZFMCBS)'
    };
    const ROTULO_NOVO = {
        pIBSSN: 'o percentual do IBS (pIBSSN)', vIBSSN: 'o valor do IBS (vIBSSN)', pCBSSN: 'o percentual da CBS (pCBSSN)', vCBSSN: 'o valor da CBS (vCBSSN)',
        pDevTrib: 'o percentual devolvido (pDevTrib)', vDevTrib: 'o valor devolvido (vDevTrib)',
        vRedBCIBS: 'o valor da redução da base do IBS (vRedBCIBS)', vRedBCCBS: 'o valor da redução da base da CBS (vRedBCCBS)',
        tpALCZFMCBS: 'o tipo (tpALCZFMCBS)', pAliqEfetRegCBS: 'a alíquota efetiva sem a redução (pAliqEfetRegCBS)', vTribRegCBS: 'o valor sem a redução (vTribRegCBS)'
    };

    function normalizar(x) {
        const o = x && typeof x === 'object' && !Array.isArray(x) ? x : {};
        const r = {};
        for (const g of TODOS) {
            const src = o[g] && typeof o[g] === 'object' && !Array.isArray(o[g]) ? o[g] : {};
            r[g] = {};
            for (const c of CAMPOS[g]) r[g][c] = t(src[c]);
        }
        return r;
    }

    const grupoPreenchido = (n, g) => !!(n && n[g]) && CAMPOS[g].some(c => t(n[g][c]) !== '');
    const vazio = n => !TODOS.some(g => grupoPreenchido(n, g));
    // algum dos grupos novos do gIBSCBS (exceto o bem usado, que e do prod) preenchido
    const temGrupoIbsCbs = n => GRUPOS_REFORMA.some(g => g !== 'bemUsado' && grupoPreenchido(n, g));
    const temGrupoReforma = n => temGrupoIbsCbs(n) || GRUPOS.some(g => grupoPreenchido(n, g));   // qualquer grupo, menos bemUsado

    // TDec1302RTC por texto, sem ponto flutuante: ate 13 inteiros e 2 casas; '0' e '0,00' valem; vazio nao e 0.
    function centavos(texto) {
        const s = typeof texto === 'string' ? texto.trim() : '';
        const m = /^(\d{1,13})(?:[.,](\d{1,2}))?$/.exec(s);
        if (!m) return null;
        return Number(m[1] + (m[2] || '').padEnd(2, '0'));
    }

    // TDec0302Max4 / percentual por texto, sem ponto flutuante: ate 3 inteiros e 4 decimais; devolve a forma canonica
    // (inteiro sem zeros a esquerda; com decimais, ponto, sem zeros finais alem de 2 casas) ou null.
    function percentual(texto) {
        const s = typeof texto === 'string' ? texto.trim() : '';
        const m = /^(\d{1,3})(?:[.,](\d{1,4}))?$/.exec(s);
        if (!m) return null;
        const inteiro = m[1].replace(/^0+(?=\d)/, '');
        if (m[2] === undefined) return inteiro;
        let dec = m[2].replace(/0+$/, '');
        if (dec.length < 2) dec = dec.padEnd(2, '0');
        return inteiro + '.' + dec;
    }
    const procSuframaValido = s => /^[!-\u00ff][ -\u00ff]{6,10}[!-\u00ff]$/.test(s);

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
        // 3c2b: grupos opcionais do gIBSCBS (o bemUsado fica em validarProd)
        const gera = c.geraGIBSCBS === true;
        for (const g of GRUPOS_REFORMA) {
            if (g === 'bemUsado' || g === 'tribSN' || !grupoPreenchido(nn, g)) continue;
            if (!gera) { msgs.push(pre + 'este item não gera o grupo gIBSCBS do IBS/CBS; apague ' + APAGAR[g] + '.'); continue; }
            const q = nn[g], nome = NOME_NOVO[g];
            const din = campo => { if (q[campo] !== '' && centavos(q[campo]) === null) msgs.push(pre + nome + ': ' + ROTULO_NOVO[campo] + ' deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.'); };
            const pct = campo => { if (q[campo] !== '' && percentual(q[campo]) === null) msgs.push(pre + nome + ': ' + ROTULO_NOVO[campo] + ' deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).'); };
            if (g === 'devUF' || g === 'devMun' || g === 'devCBS') {
                if (q.vDevTrib === '') msgs.push(pre + nome + ': informe ' + ROTULO_NOVO.vDevTrib + '.');
                pct('pDevTrib'); din('vDevTrib');
            } else if (g === 'redBC') {
                if (!['2', '3'].includes(nn.bemUsado.indBemMovelUsado)) msgs.push(pre + 'a redução da base (gRedBC) só vale com o indicador de bem móvel usado 2 ou 3.');
                din('vRedBCIBS'); din('vRedBCCBS');
            } else if (g === 'zfmCBS') {
                for (const campo of ['tpALCZFMCBS', 'pAliqEfetRegCBS', 'vTribRegCBS']) if (q[campo] === '') msgs.push(pre + 'a ZFM/ALC da CBS (gALCZFMCBS): informe ' + ROTULO_NOVO[campo] + '.');
                const tps = enumXsd('tpALCZFMCBS');
                if (q.tpALCZFMCBS !== '' && !tps.includes(q.tpALCZFMCBS)) msgs.push(pre + nome + ': o tipo (tpALCZFMCBS) deve ser ' + lista(tps) + '.');
                if (q.nProcSuframa !== '' && !procSuframaValido(q.nProcSuframa)) msgs.push(pre + nome + ': o número do processo na Suframa (nProcSuframa) deve ter de 8 a 12 caracteres, sem espaço no começo nem no fim.');
                pct('pAliqEfetRegCBS'); din('vTribRegCBS');
            } else if (g === 'transicao') {
                const vs = enumXsd('indTransicao408');
                if (!vs.includes(q.indTransicao408)) msgs.push(pre + nome + ' só aceita ' + (vs.length === 1 ? 'o valor ' + vs[0] : 'os valores ' + lista(vs)) + '.');
            }
        }
        // 3c4: composicao do Simples (gTribSN): vale em item que emite o IBSCBS (ctx.temIbsCbs), inclusive o de CST 410 sem gIBSCBS
        if (grupoPreenchido(nn, 'tribSN')) {
            if (c.temIbsCbs !== true) msgs.push(pre + 'este item não gera o grupo IBSCBS do IBS/CBS; apague a composição do Simples Nacional (gTribSN).');
            else {
                const q = nn.tribSN, nome = 'a composição do Simples Nacional (gTribSN)';
                if ((q.pIBSSN === '') !== (q.vIBSSN === '')) msgs.push(pre + nome + ': informe o percentual (pIBSSN) e o valor (vIBSSN) do IBS juntos, ou deixe os dois em branco.');
                if (q.pCBSSN === '') msgs.push(pre + nome + ': informe ' + ROTULO_NOVO.pCBSSN + '.');
                if (q.vCBSSN === '') msgs.push(pre + nome + ': informe ' + ROTULO_NOVO.vCBSSN + '.');
                for (const campo of ['pIBSSN', 'pCBSSN']) if (q[campo] !== '' && percentual(q[campo]) === null) msgs.push(pre + nome + ': ' + ROTULO_NOVO[campo] + ' deve ser um percentual de 0 a 999,9999, com até 3 inteiros e 4 decimais (vírgula ou ponto).');
                for (const campo of ['vIBSSN', 'vCBSSN']) if (q[campo] !== '' && centavos(q[campo]) === null) msgs.push(pre + nome + ': ' + ROTULO_NOVO[campo] + ' deve ser um valor em reais, sem sinal, com até 13 inteiros e 2 casas decimais.');
            }
        }
        return msgs;
    }

    // indBemMovelUsado e do prod (vale em qualquer item): so o enum do XSD.
    function validarProd(n, ctx) {
        const c = ctx || {};
        const pre = c.item === undefined || c.item === null || c.item === '' ? '' : 'Item ' + c.item + ': ';
        const v = normalizar(n).bemUsado.indBemMovelUsado, vs = enumXsd('indBemMovelUsado');
        return v !== '' && !vs.includes(v) ? [pre + 'o indicador de bem móvel usado (indBemMovelUsado) deve ser ' + lista(vs) + '.'] : [];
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
        // 3c2b: so o que foi preenchido; supoe validar sem erros
        for (const g of ['devUF', 'devMun', 'devCBS']) {
            if (!grupoPreenchido(nn, g)) continue;
            const o = {};
            if (nn[g].pDevTrib !== '') o.p = Number(percentual(nn[g].pDevTrib));
            o.v = centavos(nn[g].vDevTrib);
            r[g] = o;
        }
        if (grupoPreenchido(nn, 'redBC')) {
            const o = {};
            if (nn.redBC.vRedBCIBS !== '') o.vRedBCIBS = centavos(nn.redBC.vRedBCIBS);
            if (nn.redBC.vRedBCCBS !== '') o.vRedBCCBS = centavos(nn.redBC.vRedBCCBS);
            r.redBC = o;
        }
        if (grupoPreenchido(nn, 'zfmCBS')) {
            const q = nn.zfmCBS, o = { tp: q.tpALCZFMCBS };
            if (q.nProcSuframa !== '') o.nProc = q.nProcSuframa;
            o.pAliqEf = Number(percentual(q.pAliqEfetRegCBS));
            o.vTrib = centavos(q.vTribRegCBS);
            r.zfmCBS = o;
        }
        if (grupoPreenchido(nn, 'transicao')) r.transicao = true;
        if (grupoPreenchido(nn, 'tribSN')) {
            const q = nn.tribSN, o = { cbs: { p: Number(percentual(q.pCBSSN)), v: centavos(q.vCBSSN) } };
            if (q.pIBSSN !== '' && q.vIBSSN !== '') o.ibs = { p: Number(percentual(q.pIBSSN)), v: centavos(q.vIBSSN) };
            r.tribSN = o;
        }
        if (grupoPreenchido(nn, 'bemUsado')) r.bemUsado = nn.bemUsado.indBemMovelUsado;
        return r;
    }

    const api = { GRUPOS, GRUPOS_REFORMA, COMPET_MINIMA, normalizar, vazio, grupoPreenchido, temGrupoIbsCbs, temGrupoReforma, centavos, percentual, validar, validarProd, paraCalculo };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaIbsItemCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
