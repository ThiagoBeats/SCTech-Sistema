'use strict';
// Nucleo de calculo da NF-e (parte 2a): valor da operacao e ICMS de todos os grupos do XSD.
// Dinheiro em centavos inteiros (arredondado por item); taxa e quantidade em Number; enum em string.
// So funcoes puras. Nada e inventado: o que o contador nao preencheu gera erro, nunca um valor.
(function (raiz, fabrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabrica(raiz);
    else raiz.NfeCalculoCore = fabrica(raiz);
})(typeof self !== 'undefined' ? self : this, function (raiz) {

    const noNode = typeof module === 'object' && module.exports && typeof require === 'function';
    const G = () => (noNode ? require('./nfe-grupos-core.js') : raiz.NfeGruposCore);
    const t = v => String(v == null ? '' : v).trim();
    const arred = x => Math.round(x + 1e-9);
    // numero >= 0 com virgula ou ponto; NaN quando invalido
    function dec(v) {
        const s = t(v).replace(',', '.');
        return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
    }
    const num0 = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

    // valor da operacao do item: vProd - vDesc + vFrete + vSeg + vOutro
    function valorOperacao(linha) {
        const l = linha || {};
        return num0(l.valor) - num0(l.desconto) + num0(l.frete) + num0(l.seguro) + num0(l.outros);
    }

    // desoneracao: fora = base x p; dentro = base / (1 - p) x p. null quando a formula nao existe ou p >= 100 por dentro.
    function desonerar(base, p, formula) {
        if (formula === 'fora') return arred(base * p / 100);
        if (formula === 'dentro' && p < 100) return arred(base / (1 - p / 100) * p / 100);
        return null;
    }

    // ---------- ICMS ----------
    // bloco: bloco de ICMS do produto (strings); ctx: { grupo, origem, op, qTrib, qCom, vIPI } (op e vIPI em centavos).
    // Devolve { grupo, valores: { [tag]: number|string }, extras: { deduzDeson }, erros: [{ codigo, campo, mensagem }] }.
    function calcularIcms(bloco, ctx) {
        const g = G();
        const b = bloco || {};
        const c = ctx || {};
        const grupo = c.grupo;
        const lista = g.nos(grupo);
        const valores = {};
        const erros = [];
        const extras = { deduzDeson: false };
        if (!lista.length) {
            erros.push({ codigo: 'formato', campo: 'cod', mensagem: 'ICMS: o código ' + t(b.cod) + ' não tem grupo de ICMS conhecido.' });
            return { grupo, valores, extras, erros };
        }
        const op = num0(c.op), qTrib = num0(c.qTrib), qCom = num0(c.qCom), vIPI = num0(c.vIPI);
        const no = tag => lista.find(n => n.tag === tag);
        const tem = tag => !!no(tag);
        const put = (tag, v) => { if (tem(tag)) valores[tag] = v; };
        const cheio = k => t(b[k]) !== '';
        const algum = ks => ks.some(cheio);
        // obrigatorio quando usado: tag com min 1; "sempre usado" quando alem disso fora de conjunto
        const exigida = tag => { const n = no(tag); return !!n && n.min === 1; };
        const sempre = tag => { const n = no(tag); return !!n && n.min === 1 && !n.conj.length; };
        const rot = campo => {
            const cp = g.CAMPOS_BLOCO.find(x => x.campo === campo);
            return cp ? cp.rotulo + ' (' + cp.tag + ')' : campo;
        };
        const vistos = new Set();
        const falha = (codigo, campo, texto) => {
            const k = codigo + '|' + campo;
            if (vistos.has(k)) return;
            vistos.add(k);
            erros.push({ codigo, campo, mensagem: 'ICMS: ' + texto });
        };
        // numero do campo (reais, %, ...); null (com erro) se faltar ou for invalido
        const ler = campo => {
            if (!cheio(campo)) { falha('campo_obrigatorio', campo, 'informe ' + rot(campo) + '.'); return null; }
            const n = dec(b[campo]);
            if (Number.isNaN(n)) { falha('formato', campo, rot(campo) + ' deve ser um número maior ou igual a zero.'); return null; }
            return n;
        };
        // enum do campo (texto) validado contra os valores que o XSD aceita no grupo; null (com erro) se faltar ou nao couber
        const lerEnum = (campo, tag) => {
            if (!cheio(campo)) { falha('campo_obrigatorio', campo, 'informe ' + rot(campo) + '.'); return null; }
            const v = t(b[campo]);
            const n = no(tag);
            if (n && n.enum && !n.enum.includes(v)) {
                if (tag === 'motDesICMS') falha('formato', campo, 'motivo da desoneração ' + v + ' não é aceito no CST ' + t(b.cod) + '.');
                else falha('formato', campo, rot(campo) + ': o valor ' + v + ' não é aceito no CST ' + t(b.cod) + '.');
                return null;
            }
            return v;
        };
        const falhas = () => erros.length;

        // ----- identificacao -----
        const origem = t(c.origem);
        if (origem !== '') put('orig', origem);
        else if (exigida('orig')) falha('campo_obrigatorio', 'origem', 'informe a origem da mercadoria.');
        if (t(b.cod) === '') falha('campo_obrigatorio', 'cod', 'escolha o ' + (tem('CSOSN') ? 'CSOSN' : 'CST') + ' do ICMS.');
        else { put('CST', t(b.cod)); put('CSOSN', t(b.cod)); }

        const somaIpi = b.ipi_na_base === true ? vIPI : 0;   // IPI na base do ICMS proprio so quando o contador marcou
        let proprio = null;                                  // { vBC, vICMS } do ICMS proprio, quando calculado
        let proprioFalhou = false;

        // ----- ICMS proprio (base, reducao, aliquota, FCP, diferimento) -----
        if (tem('modBC') && tem('pICMS')) {
            const usa = sempre('modBC') || algum(['mod_bc', 'p_mva', 'v_pauta', 'p_icms', 'p_red_bc', 'cbenef_rbc', 'p_fcp', 'p_dif', 'p_fcp_dif']);
            if (usa) {
                const antes = falhas();
                const modo = lerEnum('mod_bc', 'modBC');
                let base = null;
                if (modo === '0') { const mva = ler('p_mva'); if (mva !== null) base = (op + somaIpi) * (1 + mva / 100); }
                else if (modo === '1' || modo === '2') { const pauta = ler('v_pauta'); if (pauta !== null) base = pauta * 100 * qTrib; }
                else if (modo === '3') base = op + somaIpi;
                else if (modo !== null) falha('formato', 'mod_bc', 'a modalidade ' + modo + ' da base de cálculo não é tratada no cálculo do ICMS próprio.');
                let red = null;
                if (tem('pRedBC') && (exigida('pRedBC') && sempre('pRedBC') || cheio('p_red_bc'))) red = ler('p_red_bc');
                const aliq = ler('p_icms');
                if (tem('cBenefRBC') && cheio('cbenef_rbc')) put('cBenefRBC', t(b.cbenef_rbc));
                if (falhas() === antes && base !== null && aliq !== null) {
                    if (red !== null) base *= (1 - red / 100);
                    const vBC = arred(base);
                    const vICMSCheio = arred(vBC * aliq / 100);
                    proprio = { vBC, vICMS: vICMSCheio };
                    put('modBC', modo);
                    if (red !== null) put('pRedBC', red);
                    put('vBC', vBC);
                    put('pICMS', aliq);
                    // FCP
                    let vFCP = null;
                    if (tem('pFCP') && cheio('p_fcp')) {
                        const pf = ler('p_fcp');
                        if (pf !== null) { vFCP = arred(vBC * pf / 100); put('vBCFCP', vBC); put('pFCP', pf); put('vFCP', vFCP); }
                    }
                    // diferimento do ICMS e do FCP
                    if (tem('pDif') && tem('vICMSOp') && cheio('p_dif')) {
                        const pd = ler('p_dif');
                        if (pd !== null) {
                            const vDif = arred(vICMSCheio * pd / 100);
                            put('vICMSOp', vICMSCheio); put('pDif', pd); put('vICMSDif', vDif);
                            put('vICMS', vICMSCheio - vDif);
                        }
                    } else put('vICMS', vICMSCheio);
                    if (tem('pFCPDif') && cheio('p_fcp_dif')) {
                        const pfd = ler('p_fcp_dif');
                        if (vFCP === null) falha('campo_obrigatorio', 'p_fcp', 'informe ' + rot('p_fcp') + '.');
                        else if (pfd !== null) {
                            const vFCPDif = arred(vFCP * pfd / 100);
                            put('pFCPDif', pfd); put('vFCPDif', vFCPDif); put('vFCPEfet', vFCP - vFCPDif);
                        }
                    }
                } else proprioFalhou = true;
            }
        }

        // ----- ST -----
        if (tem('modBCST')) {
            const usa = sempre('modBCST') || algum(['mod_bc_st', 'p_mva_st', 'p_red_bc_st', 'v_pauta_st', 'p_icms_st', 'p_fcp_st', 'p_des_st', 'mot_des_st']);
            if (usa && !proprioFalhou) {
                const antes = falhas();
                // ICMS proprio a deduzir
                let deduz = 0;
                if (tem('pICMS')) deduz = proprio ? proprio.vICMS : 0;
                else { const pp = ler('p_icms_proprio_st'); deduz = pp === null ? null : arred((op + somaIpi) * pp / 100); }
                const modo = lerEnum('mod_bc_st', 'modBCST');
                let base = null;
                if (modo === '4') { const mva = ler('p_mva_st'); if (mva !== null) base = (op + vIPI) * (1 + mva / 100); }
                else if (modo === '6') base = op + vIPI;
                else if (['0', '1', '2', '3', '5'].includes(modo)) { const pauta = ler('v_pauta_st'); if (pauta !== null) base = pauta * 100 * qTrib; }
                else if (modo !== null) falha('formato', 'mod_bc_st', 'a modalidade ' + modo + ' da base de cálculo do ST não é tratada no cálculo.');
                const red = cheio('p_red_bc_st') ? ler('p_red_bc_st') : undefined;
                const aliq = ler('p_icms_st');
                if (falhas() === antes && base !== null && aliq !== null && deduz !== null) {
                    if (red !== undefined) base *= (1 - red / 100);
                    const vBCST = arred(base);
                    put('modBCST', modo);
                    if (cheio('p_mva_st') && modo === '4') put('pMVAST', dec(b.p_mva_st));
                    if (red !== undefined) put('pRedBCST', red);
                    put('vBCST', vBCST);
                    put('pICMSST', aliq);
                    put('vICMSST', Math.max(0, arred(vBCST * aliq / 100) - deduz));
                    if (tem('pFCPST') && cheio('p_fcp_st')) {
                        const pf = ler('p_fcp_st');
                        if (pf !== null) { put('vBCFCPST', vBCST); put('pFCPST', pf); put('vFCPST', arred(vBCST * pf / 100)); }
                    }
                    if (tem('vICMSSTDeson') && algum(['p_des_st', 'mot_des_st'])) {
                        const pd = ler('p_des_st');
                        const mot = lerEnum('mot_des_st', 'motDesICMSST');
                        const formula = lerFormula();
                        if (pd !== null && mot !== null && formula !== null) {
                            const v = desonerar(vBCST, pd, formula);
                            if (v === null) falha('formato', 'p_des_st', 'a desoneração do ST por dentro exige percentual menor que 100.');
                            else { put('vICMSSTDeson', v); put('motDesICMSST', mot); }
                        }
                    }
                }
            }
        }
        function lerFormula() {
            if (!cheio('formula_des')) { falha('campo_obrigatorio', 'formula_des', 'informe ' + rot('formula_des') + '.'); return null; }
            const f = t(b.formula_des);
            if (f !== 'fora' && f !== 'dentro') { falha('formato', 'formula_des', rot('formula_des') + ' deve ser "fora" ou "dentro".'); return null; }
            return f;
        }

        // ----- desoneracao do ICMS proprio -----
        if (tem('vICMSDeson') && tem('motDesICMS') && algum(['p_des', 'mot_des', 'ind_deduz_des'])) {
            const pd = ler('p_des');
            const mot = lerEnum('mot_des', 'motDesICMS');
            let baseDes = null;
            if (!cheio('base_des')) falha('campo_obrigatorio', 'base_des', 'informe ' + rot('base_des') + '.');
            else if (t(b.base_des) === 'operacao') baseDes = op;
            else if (t(b.base_des) === 'reduzida') {
                if (proprio) baseDes = op - proprio.vBC;
                else if (!proprioFalhou) falha('formato', 'base_des', 'a base "parte reduzida" da desoneração exige a base de cálculo do ICMS próprio, que este grupo não tem.');
            } else falha('formato', 'base_des', rot('base_des') + ' deve ser "operacao" ou "reduzida".');
            const formula = lerFormula();
            let ind = null;
            if (tem('indDeduzDeson') && cheio('ind_deduz_des')) ind = lerEnum('ind_deduz_des', 'indDeduzDeson');
            if (pd !== null && mot !== null && baseDes !== null && formula !== null && (!cheio('ind_deduz_des') || ind !== null)) {
                const v = desonerar(baseDes, pd, formula);
                if (v === null) falha('formato', 'p_des', 'a desoneração por dentro exige percentual menor que 100.');
                else {
                    put('vICMSDeson', v); put('motDesICMS', mot);
                    if (ind !== null) { put('indDeduzDeson', ind); extras.deduzDeson = ind === '1'; }
                }
            }
        }

        // ----- ST retida anteriormente (e repasse) -----
        if (tem('vBCSTRet')) {
            const usa = sempre('vBCSTRet') || algum(['v_bc_st_ret_un', 'p_st', 'v_icms_substituto_un', 'v_icms_st_ret_un', 'p_fcp_st_ret', 'p_red_bc_efet', 'p_icms_efet']);
            if (usa) {
                const antes = falhas();
                const bcRet = ler('v_bc_st_ret_un');
                const pst = tem('pST') && (exigida('pST') || cheio('p_st')) ? ler('p_st') : undefined;
                const subst = tem('vICMSSubstituto') && (exigida('vICMSSubstituto') || cheio('v_icms_substituto_un')) ? ler('v_icms_substituto_un') : undefined;
                const icmsRet = ler('v_icms_st_ret_un');
                const pfcp = tem('pFCPSTRet') && cheio('p_fcp_st_ret') ? ler('p_fcp_st_ret') : undefined;
                let efet = null;
                if (tem('pRedBCEfet') && algum(['p_red_bc_efet', 'p_icms_efet'])) efet = { red: ler('p_red_bc_efet'), aliq: ler('p_icms_efet') };
                if (falhas() === antes) {
                    const vBCSTRet = arred(bcRet * 100 * qCom);
                    put('vBCSTRet', vBCSTRet);
                    if (pst !== undefined) put('pST', pst);
                    if (subst !== undefined) put('vICMSSubstituto', arred(subst * 100 * qCom));
                    put('vICMSSTRet', arred(icmsRet * 100 * qCom));
                    if (pfcp !== undefined) { put('vBCFCPSTRet', vBCSTRet); put('pFCPSTRet', pfcp); put('vFCPSTRet', arred(vBCSTRet * pfcp / 100)); }
                    if (efet) {
                        const vBCEfet = arred(op * (1 - efet.red / 100));
                        put('pRedBCEfet', efet.red); put('vBCEfet', vBCEfet); put('pICMSEfet', efet.aliq); put('vICMSEfet', arred(vBCEfet * efet.aliq / 100));
                    }
                }
            }
        }
        if (tem('vBCSTDest')) {
            const antes = falhas();
            const bc = ler('v_bc_st_dest_un');
            const ic = ler('v_icms_st_dest_un');
            if (falhas() === antes) { put('vBCSTDest', arred(bc * 100 * qCom)); put('vICMSSTDest', arred(ic * 100 * qCom)); }
        }

        // ----- partilha -----
        if (tem('pBCOp')) {
            const antes = falhas();
            const p = ler('p_bc_op');
            if (!cheio('uf_st')) falha('campo_obrigatorio', 'uf_st', 'informe ' + rot('uf_st') + '.');
            if (falhas() === antes) { put('pBCOp', p); put('UFST', t(b.uf_st)); }
        }

        // ----- monofasico -----
        if (tem('adRemICMS')) {
            if (exigida('adRemICMS') || algum(['ad_rem', 'p_dif_mono'])) {
                const antes = falhas();
                const ad = ler('ad_rem');
                const pd = tem('vICMSMonoOp') && cheio('p_dif_mono') ? ler('p_dif_mono') : undefined;
                if (falhas() === antes) {
                    const vMono = arred(qTrib * ad * 100);
                    put('qBCMono', qTrib); put('adRemICMS', ad);
                    if (pd !== undefined) {
                        const vDif = arred(vMono * pd / 100);
                        put('vICMSMonoOp', vMono); put('pDif', pd); put('vICMSMonoDif', vDif); put('vICMSMono', vMono - vDif);
                    } else put('vICMSMono', vMono);
                }
            }
        }
        if (tem('adRemICMSReten') && (exigida('adRemICMSReten') || cheio('ad_rem_reten'))) {
            const ar = ler('ad_rem_reten');
            if (ar !== null) { put('qBCMonoReten', qTrib); put('adRemICMSReten', ar); put('vICMSMonoReten', arred(qTrib * ar * 100)); }
        }
        if (tem('pRedAdRem') && algum(['p_red_ad_rem', 'mot_red_ad_rem'])) {
            const p = ler('p_red_ad_rem');
            const m = lerEnum('mot_red_ad_rem', 'motRedAdRem');
            if (p !== null && m !== null) { put('pRedAdRem', p); put('motRedAdRem', m); }
        }
        if (tem('adRemICMSRet')) {
            const ar = ler('ad_rem_ret');
            if (ar !== null) { put('qBCMonoRet', qTrib); put('adRemICMSRet', ar); put('vICMSMonoRet', arred(qTrib * ar * 100)); }
        }

        // ----- credito do Simples Nacional -----
        if (tem('pCredSN') && (sempre('pCredSN') || cheio('p_cred_sn'))) {
            const p = ler('p_cred_sn');
            if (p !== null) { put('pCredSN', p); put('vCredICMSSN', arred(op * p / 100)); }
        }

        return { grupo, valores, extras, erros };
    }

    return { valorOperacao, calcularIcms };
});
