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
            const usa = g.usaProprio(grupo, b);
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
            const usa = g.usaST(grupo, b);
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
                    if (tem('vICMSSTDeson') && algum(['p_des_st', 'mot_des_st', 'formula_des_st'])) {
                        const pd = ler('p_des_st');
                        const mot = lerEnum('mot_des_st', 'motDesICMSST');
                        // produto antigo: a fórmula do ST era a da desoneração própria (formula_des); vale quando formula_des_st está vazia
                        const formula = lerFormula(!cheio('formula_des_st') && cheio('formula_des') ? 'formula_des' : 'formula_des_st');
                        if (pd !== null && mot !== null && formula !== null) {
                            const v = desonerar(vBCST, pd, formula);
                            if (v === null) falha('formato', 'p_des_st', 'a desoneração do ST por dentro exige percentual menor que 100.');
                            else { put('vICMSSTDeson', v); put('motDesICMSST', mot); }
                        }
                    }
                }
            }
        }
        function lerFormula(campo) {
            if (!cheio(campo)) { falha('campo_obrigatorio', campo, 'informe ' + rot(campo) + '.'); return null; }
            const f = t(b[campo]);
            if (f !== 'fora' && f !== 'dentro') { falha('formato', campo, rot(campo) + ' deve ser "fora" ou "dentro".'); return null; }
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
            const formula = lerFormula('formula_des');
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
            if (g.usaMono(grupo, b)) {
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

    // ---------- entrada de contexto: nunca vira zero por omissao ----------
    const finito = v => typeof v === 'number' && Number.isFinite(v);
    // percentual 0..100 (virgula ou ponto); NaN fora disso
    function pct(v) { const n = dec(v); return Number.isNaN(n) || n > 100 ? NaN : n; }

    // ---------- IPI ----------
    // ipi: { usa, cst, enq, tipo, aliq, v_unid, c_selo, q_selo, cnpj_prod }; ctx: { op, qTrib } (op em centavos).
    // Devolve null quando o item nao usa IPI; senao { grupo, valores, erros }.
    function calcularIpi(ipi, ctx) {
        const g = G();
        const i = ipi || {};
        const c = ctx || {};
        if (i.usa !== true) return null;
        const valores = {}, erros = [];
        const falha = (codigo, campo, texto) => { erros.push({ codigo, campo: 'ipi.' + campo, mensagem: 'IPI: ' + texto }); };
        const entrada = k => { if (finito(c[k])) return c[k]; falha('entrada_ausente', k, 'o cálculo não recebeu ' + k + '.'); return null; };
        const cst = t(i.cst);
        let grupo = null;
        if (cst === '') falha('campo_obrigatorio', 'cst', 'escolha o CST do IPI.');
        else {
            const enumDe = nome => { const n = g.nos(nome)[0]; return n && n.enum ? n.enum : []; };
            if (enumDe('IPITrib').includes(cst)) grupo = 'IPITrib';
            else if (enumDe('IPINT').includes(cst)) grupo = 'IPINT';
            else falha('formato', 'cst', 'o CST ' + cst + ' não tem grupo de IPI conhecido.');
        }
        if (t(i.enq) === '') falha('campo_obrigatorio', 'enq', 'informe o código de enquadramento legal do IPI (cEnq).');
        else if (!/^\d{3}$/.test(t(i.enq))) falha('formato', 'enq', 'o código de enquadramento do IPI (cEnq) deve ter 3 dígitos.');
        if (grupo === 'IPITrib') {
            // item legado: tipo vazio com aliquota preenchida vale como aliquota (mesma regra da validacao)
            const tipo = t(i.tipo) !== '' ? t(i.tipo) : (t(i.aliq) !== '' ? 'aliq' : '');
            if (tipo === '') falha('campo_obrigatorio', 'tipo', 'escolha se o IPI é por alíquota ou por unidade (tipo).');
            else if (tipo === 'aliq') {
                const op = entrada('op');
                if (t(i.aliq) === '') falha('campo_obrigatorio', 'aliq', 'informe o percentual do IPI (pIPI).');
                else if (Number.isNaN(pct(i.aliq))) falha('formato', 'aliq', 'o percentual do IPI (pIPI) deve ser um número de 0 a 100.');
                else if (op !== null) { const p = pct(i.aliq); valores.vBC = op; valores.pIPI = p; valores.vIPI = arred(op * p / 100); }
            } else if (tipo === 'unid') {
                const q = entrada('qTrib');
                if (t(i.v_unid) === '') falha('campo_obrigatorio', 'v_unid', 'informe o valor do IPI por unidade (vUnid).');
                else if (Number.isNaN(dec(i.v_unid))) falha('formato', 'v_unid', 'o valor do IPI por unidade (vUnid) deve ser um valor em reais, zero ou maior.');
                else if (q !== null) { const v = dec(i.v_unid); valores.qUnid = q; valores.vUnid = v; valores.vIPI = arred(q * v * 100); }
            } else falha('formato', 'tipo', 'o tipo deve ser alíquota ou unidade.');
        }
        if (grupo) valores.CST = cst;
        if (t(i.enq) !== '' && /^\d{3}$/.test(t(i.enq))) valores.cEnq = t(i.enq);
        if (t(i.c_selo) !== '') valores.cSelo = t(i.c_selo);
        if (t(i.q_selo) !== '') valores.qSelo = t(i.q_selo);
        if (t(i.cnpj_prod) !== '') valores.CNPJProd = t(i.cnpj_prod);
        return { grupo, valores, erros };
    }

    // ---------- PIS / COFINS ----------
    // cfg: { cst, tipo, aliq, v_aliq_prod, excluir_icms, st: { usa, tipo, aliq, v_aliq_prod, ind_soma } };
    // ctx: { op, qTrib, vICMS } (centavos; vICMS so e lido quando excluir_icms).
    // Devolve { grupo, valores, st: { valores }|null, erros }; o ST so tem valores quando calculou sem erro.
    function calcularPisCofins(nome, cfg, ctx) {
        const g = G();
        const b = cfg || {};
        const c = ctx || {};
        const chave = nome.toLowerCase();
        const Pn = 'p' + nome, Vn = 'v' + nome;
        const erros = [];
        const falha = (codigo, campo, texto) => { erros.push({ codigo, campo, mensagem: texto }); };
        const entrada = (k, sec) => { if (finito(c[k])) return c[k]; falha('entrada_ausente', chave + '.' + k, sec + ': o cálculo não recebeu ' + k + '.'); return null; };

        // base de aliquota e valor por quantidade, compartilhados entre o grupo normal e o ST
        function ramo(tipo, src, pre, sec, ehST) {
            const v = {};
            const antes = erros.length;
            if (tipo === 'aliq') {
                if (t(src.aliq) === '') falha('campo_obrigatorio', pre + 'aliq', sec + ': informe o percentual de ' + nome + ' (' + Pn + ').');
                else if (Number.isNaN(pct(src.aliq))) falha('formato', pre + 'aliq', sec + ': o percentual de ' + nome + ' (' + Pn + ') deve ser um número de 0 a 100.');
                const op = entrada('op', sec);
                let desconto = 0;
                if (b.excluir_icms === true) { const ic = entrada('vICMS', sec); desconto = ic === null ? null : ic; }
                if (erros.length === antes && op !== null && desconto !== null) {
                    const base = op - desconto;
                    if (base < 0) falha('formato', pre + 'aliq', sec + ': o ICMS excluído da base é maior que o valor da operação.');
                    else if (ehST && base === 0) falha('campo_obrigatorio', pre + 'aliq', sec + ': a base de cálculo (vBC) não pode ser 0; desmarque o ST se não se aplica.');
                    else { const p = pct(src.aliq); v.vBC = base; v[Pn] = p; v[Vn] = arred(base * p / 100); }
                }
            } else if (tipo === 'qtde') {
                if (t(src.v_aliq_prod) === '') falha('campo_obrigatorio', pre + 'v_aliq_prod', sec + ': informe o valor do ' + nome + ' em R$ por unidade (vAliqProd).');
                else if (Number.isNaN(dec(src.v_aliq_prod))) falha('formato', pre + 'v_aliq_prod', sec + ': o valor do ' + nome + ' em R$ por unidade (vAliqProd) deve ser um valor em reais, zero ou maior.');
                const q = entrada('qTrib', sec);
                if (erros.length === antes && q !== null) { const va = dec(src.v_aliq_prod); v.qBCProd = q; v.vAliqProd = va; v[Vn] = arred(q * va * 100); }
            }
            return erros.length === antes ? v : null;
        }

        const cst = t(b.cst);
        let grupo = null;
        const valores = {};
        if (cst === '') falha('campo_obrigatorio', chave + '.cst', 'Escolha o CST do ' + nome + '.');
        else {
            const enumDe = sufixo => { const n = g.nos(nome + sufixo)[0]; return n && n.enum ? n.enum : []; };
            let tipo = null;
            if (enumDe('Aliq').includes(cst)) { grupo = nome + 'Aliq'; tipo = 'aliq'; }
            else if (enumDe('Qtde').includes(cst)) { grupo = nome + 'Qtde'; tipo = 'qtde'; }
            else if (enumDe('NT').includes(cst)) grupo = nome + 'NT';
            else if (enumDe('Outr').includes(cst)) {
                grupo = nome + 'Outr';
                const tp = t(b.tipo);
                if (tp === '') falha('campo_obrigatorio', chave + '.tipo', nome + ': escolha alíquota ou valor por unidade (tipo).');
                else if (tp !== 'aliq' && tp !== 'qtde') falha('formato', chave + '.tipo', nome + ': o tipo deve ser alíquota ou valor por unidade.');
                else tipo = tp;
            } else falha('formato', chave + '.cst', 'o CST ' + cst + ' do ' + nome + ' não tem grupo conhecido.');
            valores.CST = cst;
            if (tipo) {
                const v = ramo(tipo, b, chave + '.', nome, false);
                if (v) Object.assign(valores, v);
            }
        }

        let st = null;
        if (b.st && b.st.usa === true) {
            const s = b.st, sec = nome + ' ST', pre = chave + '.st.';
            const tp = t(s.tipo);
            const antes = erros.length;
            let v = null;
            if (tp === '') falha('campo_obrigatorio', pre + 'tipo', sec + ': escolha alíquota ou valor por unidade (tipo).');
            else if (tp !== 'aliq' && tp !== 'qtde') falha('formato', pre + 'tipo', sec + ': o tipo deve ser alíquota ou valor por unidade.');
            else v = ramo(tp, s, pre, sec, true);
            const ind = t(s.ind_soma);
            if (ind !== '' && ind !== '0' && ind !== '1') falha('formato', pre + 'ind_soma', sec + ': o indicador de soma do ' + nome + ' ST deve ser 0 ou 1.');
            st = { valores: {} };
            if (v && erros.length === antes) {
                st.valores = v;
                if (ind !== '') st.valores['indSoma' + nome + 'ST'] = ind;
            }
        }
        return { grupo, valores, st, erros };
    }

    // ---------- DIFAL ----------
    // bloco: bloco de ICMS da operacao; ctx: { op, vIPI, ufDest } (centavos). Devolve { valores, erros }.
    function calcularDifal(bloco, ctx) {
        const b = bloco || {};
        const c = ctx || {};
        const valores = {}, erros = [];
        const falha = (codigo, campo, texto) => { erros.push({ codigo, campo, mensagem: texto }); };
        const campos = ['p_icms_uf_dest', 'p_icms_inter', 'difal_base'];
        if (!campos.some(k => t(b[k]) !== '')) {
            falha('difal_ausente', 'difal', 'informe o DIFAL para a UF de destino ' + t(c.ufDest) + '.');
            return { valores, erros };
        }
        const rot = { p_icms_uf_dest: 'a alíquota interna da UF de destino (pICMSUFDest)', p_icms_inter: 'a alíquota interestadual (pICMSInter)', difal_base: 'a base de cálculo do DIFAL (única ou dupla)' };
        for (const k of campos) if (t(b[k]) === '') falha('campo_obrigatorio', k, 'DIFAL: informe ' + rot[k] + '.');
        const uf = t(b.p_icms_uf_dest) !== '' ? pct(b.p_icms_uf_dest) : null;
        if (uf !== null && Number.isNaN(uf)) falha('formato', 'p_icms_uf_dest', 'DIFAL: a alíquota interna da UF de destino (pICMSUFDest) deve ser um número de 0 a 100.');
        let inter = null;
        if (t(b.p_icms_inter) !== '') {
            const n = pct(b.p_icms_inter);
            const texto = Number.isNaN(n) ? '' : n.toFixed(2);
            const x = xsdGrupos();
            if (!texto || !x.enums.pICMSInter.includes(texto)) falha('formato', 'p_icms_inter', 'DIFAL: a alíquota interestadual (pICMSInter) deve ser ' + x.enums.pICMSInter.join(', ') + '.');
            else inter = { n, texto };
        }
        const base = t(b.difal_base);
        if (base !== '' && base !== 'unica' && base !== 'dupla') falha('formato', 'difal_base', 'DIFAL: a base de cálculo deve ser única ou dupla.');
        let fcp = null;
        if (t(b.p_fcp_uf_dest) !== '') {
            fcp = pct(b.p_fcp_uf_dest);
            if (Number.isNaN(fcp)) { falha('formato', 'p_fcp_uf_dest', 'DIFAL: o percentual do FCP da UF de destino (pFCPUFDest) deve ser um número de 0 a 100.'); fcp = null; }
        }
        if (!finito(c.op)) falha('entrada_ausente', 'op', 'DIFAL: o cálculo não recebeu op.');
        if (base === 'unica' && !finito(c.vIPI)) falha('entrada_ausente', 'vIPI', 'DIFAL: o cálculo não recebeu vIPI.');
        if (erros.length || uf === null || inter === null) return { valores, erros };
        let vBC, vICMS;
        if (base === 'unica') {
            vBC = arred(c.op + c.vIPI);
            vICMS = arred(vBC * (uf - inter.n) / 100);
        } else {
            if (uf >= 100) { falha('formato', 'p_icms_uf_dest', 'DIFAL: a base dupla exige alíquota interna menor que 100.'); return { valores, erros }; }
            const bruta = (c.op - c.op * inter.n / 100) / (1 - uf / 100);
            vBC = arred(bruta);
            vICMS = arred(bruta * uf / 100 - c.op * inter.n / 100);
        }
        if (vICMS < 0) { falha('formato', 'p_icms_uf_dest', 'DIFAL: a alíquota interna da UF de destino não pode ser menor que a interestadual.'); return { valores, erros }; }
        valores.vBCUFDest = vBC;
        if (fcp !== null) { valores.vBCFCPUFDest = vBC; valores.pFCPUFDest = fcp; }
        valores.pICMSUFDest = uf;
        valores.pICMSInter = inter.texto;
        valores.pICMSInterPart = 100;
        if (fcp !== null) valores.vFCPUFDest = arred(vBC * fcp / 100);
        valores.vICMSUFDest = vICMS;
        valores.vICMSUFRemet = 0;
        return { valores, erros };
    }
    function xsdGrupos() { return noNode ? require('./nfe-grupos-xsd.js') : raiz.NfeGruposXsd; }

    // ---------- operacao ----------
    // a: { ufEmit, ufDest, ie }. IE vazia = nao contribuinte (9); "isento" = 2; com digitos = contribuinte (1); outro texto = null (invalido).
    function operacao(a) {
        const x = a || {};
        const ie = t(x.ie);
        let indIEDest;
        if (ie === '') indIEDest = '9';
        else if (/^isento$/i.test(ie)) indIEDest = '2';
        else if (/\d/.test(ie)) indIEDest = '1';
        else indIEDest = null;
        // campos novos (NF-e 3a): indFinal e indIEDest escolhidos na nota; sem eles vale o de hoje
        const indFinal = ['0', '1'].includes(t(x.indFinal)) ? t(x.indFinal) : '1';
        if (['1', '2', '9'].includes(t(x.indIEDest)) && indIEDest !== null) indIEDest = t(x.indIEDest);
        const exterior = t(x.ufDest) === 'EX';   // destinatario no exterior: idDest 3 e IE sempre "9"; quem acusa IE preenchida e o NotaOperacaoCore.validar
        if (exterior) indIEDest = '9';
        return { idDest: exterior ? '3' : (t(x.ufEmit) === t(x.ufDest) ? '1' : '2'), indFinal, indIEDest, tpNF: t(x.tpNF) === '0' ? '0' : '1' };
    }
    // DIFAL so em saida (tpNF 1; ausente conta como saida) interestadual a consumidor final nao contribuinte
    const exigeDifal = op => !!op && op.idDest === '2' && op.indFinal === '1' && op.indIEDest === '9' && op.tpNF !== '0';

    const MSG_SEM_BLOCO_EXTERIOR = 'ICMS: esta é uma operação com o exterior e o produto não tem o bloco "ICMS para o exterior"; configure em Produtos fiscais.';
    // bloco de ICMS da operacao: interna usa `icms`; interestadual prefere a UF, depois `icms_inter`, depois `icms`
    function escolherBloco(produto, op, ufDest) {
        const p = produto || {};
        const tem = b => !!b && t(b.cod) !== '';
        // exterior: so o bloco proprio; sem ele nao cai no ICMS interno (o contador configura)
        if (op && op.idDest === '3') return tem(p.icms_exterior) ? { bloco: p.icms_exterior, origem: 'exterior' } : { bloco: null, origem: 'exterior_ausente' };
        if (op && op.idDest === '2') {
            const porUf = p.icms_uf && p.icms_uf[ufDest];
            if (tem(porUf)) return { bloco: porUf, origem: 'uf' };
            if (tem(p.icms_inter)) return { bloco: p.icms_inter, origem: 'interestadual' };
        }
        return { bloco: p.icms || {}, origem: 'interno' };
    }

    // quantidade tributavel: quantidade x fator quando a unidade tributavel difere (comparacao exata); NaN se faltar o fator
    function qTribDetalhe(linha, produto) {
        const l = linha || {}, p = produto || {};
        const q = Number(l.quantidade);
        const ut = t(p.unidade_trib), un = t(p.unidade);
        if (ut === '' || ut === un) return { valor: q };
        const f = dec(p.fator_trib);
        if (Number.isNaN(f) || f <= 0) {
            return { valor: NaN, erro: { codigo: 'fator_trib', campo: 'fator_trib', mensagem: 'Informe o fator de conversão da unidade tributável (quantas ' + ut + ' há em 1 ' + un + ').' } };
        }
        return { valor: q * f };
    }
    const qTrib = (linha, produto) => qTribDetalhe(linha, produto).valor;

    // ---------- IBS/CBS ----------
    const PF = () => (noNode ? require('./produtos-fiscais-core.js') : raiz.ProdutosFiscaisCore);
    const TF = () => (noNode ? require('./tabelas-fiscais-core.js') : raiz.TabelasFiscaisCore);
    const NI = () => (noNode ? require('./nota-ibs-item-core.js') : raiz.NotaIbsItemCore);
    const r4 = x => Math.round(x * 10000 + 1e-9) / 10000;
    const IBS_SOMAS = ['vBCIBSCBS', 'vIBSUF', 'vIBSMun', 'vIBS', 'vCBS', 'vDifUF', 'vDifMun', 'vDifCBS',
        'vCredPresIBS', 'vCredPresCondSusIBS', 'vCredPresCBS', 'vCredPresCondSusCBS', 'vIBSEstCred', 'vCBSEstCred', 'vDevTribUF', 'vDevTribMun', 'vDevTribCBS', 'vIBSSN', 'vCBSSN'];
    const zeroIbs = () => { const s = {}; IBS_SOMAS.forEach(k => { s[k] = 0; }); return s; };
    // texto fixo do leiaute para xDecPag: o valor do enum do no na arvore do IBSCBS
    function textoDecPag() {
        const achar = n => { if (n.tag === 'xDecPag') return n; for (const f of n.filhos || []) { const x = achar(f); if (x) return x; } return null; };
        const no = achar(G().arvore('IBSCBS'));
        return no && no.enum && no.enum.length ? no.enum[0] : '';
    }

    // e: { linha, produto, aliq: { p_ibs_uf, p_ibs_mun, p_cbs } (da empresa), data, ibsItem? (NotaIbsItemCore.normalizar), item? (numero do item) }. Dinheiro em centavos; percentuais com 4 casas.
    function calcularIbsCbs(e) {
        const E = e || {};
        const produto = Object.assign({}, E.produto || {}, { usa_produto: '' });
        const b = PF().normalizarItem(produto).ibscbs;
        const erros = [];
        const r = { cst: b.cst, cclasstrib: b.cclasstrib, grupo: null, somas: zeroIbs(), erros };
        // Simples com a opcao pelo regime regular do IBS/CBS (regime diferente de 'normal'): sem CST ou cClassTrib no produto nao ha o que calcular
        if (t(E.regime) && t(E.regime) !== 'normal' && (b.cst === '' || b.cclasstrib === '')) {
            erros.push({ codigo: 'campo_obrigatorio', campo: 'ibscbs.cst', mensagem: 'IBS/CBS: informe o CST e o cClassTrib do IBS/CBS no produto (a empresa optou pelo regime regular do IBS/CBS no Simples Nacional, tpRegimeIBSCBS 1).' });
            return r;
        }
        // o produto e a fonte das regras: as mesmas mensagens da validacao do produto fiscal
        PF().pendenciasDetalhe(produto, null, 'normal', E.data ? { data: E.data } : undefined)
            .filter(x => /^ibscbs/.test(x.campo)).forEach(x => erros.push(x));
        if (erros.length) return r;
        if (b.cst === '' && b.cclasstrib === '') return r;
        const G2 = PF().gruposIbs(b.cst, b.cclasstrib);
        if (G2.naoGerado) { erros.push({ codigo: 'formato', campo: 'ibscbs.cst', mensagem: 'IBS/CBS: ' + PF().msgNaoGerado(b.cst, b.cclasstrib) }); return r; }
        if (G2.doacao === '1' || (G2.doacao === '2' && b.ind_doacao)) r.indDoacao = '1';
        const vBC = valorOperacao(E.linha);
        const empresa = E.aliq || {};
        // aliquota: a do produto vale quando preenchida (inclusive 0); senao a da empresa
        const nomes = { p_ibs_uf: 'IBS UF (pIBSUF)', p_ibs_mun: 'IBS municipal (pIBSMun)', p_cbs: 'CBS (pCBS)' };
        const aliq = {};
        Object.keys(nomes).forEach(k => {
            const v = b[k] !== '' ? dec(b[k]) : dec(empresa[k]);
            const neg = /^\s*-/.test(String(b[k] !== '' ? b[k] : (empresa[k] == null ? '' : empresa[k])));
            if (Number.isNaN(v) && !neg) erros.push({ codigo: 'campo_obrigatorio', campo: 'aliq.' + k, mensagem: 'IBS/CBS: informe a alíquota do ' + nomes[k] + ' no produto ou nos dados da empresa.' });
            else if (neg || v < 0 || v > 100) erros.push({ codigo: 'formato', campo: 'aliq.' + k, mensagem: 'IBS/CBS: a alíquota do ' + nomes[k] + ' deve ser de 0 a 100, com até 4 casas.' });
            else aliq[k] = r4(v);
        });
        if (erros.length) return r;
        // tributação regular usa só a alíquota da empresa (sem cair na do produto)
        if (G2.gIBSCBS && G2.tribRegular) {
            Object.keys(nomes).forEach(k => {
                const v = dec(empresa[k]);
                const neg = /^\s*-/.test(String(empresa[k] == null ? '' : empresa[k]));
                if (Number.isNaN(v) && !neg) erros.push({ codigo: 'campo_obrigatorio', campo: 'aliq.' + k, mensagem: 'IBS/CBS: a tributação regular usa a alíquota da empresa; informe a alíquota do ' + nomes[k] + ' nos dados da empresa.' });
                else if (neg || v < 0 || v > 100) erros.push({ codigo: 'formato', campo: 'aliq.' + k, mensagem: 'IBS/CBS: a alíquota da empresa do ' + nomes[k] + ' deve ser de 0 a 100, com até 4 casas.' });
            });
            if (erros.length) return r;
        }
        const cl = TF() && TF().obter('cclasstrib', b.cclasstrib);
        const pRed = { uf: cl ? dec(cl.p_red_ibs) || 0 : 0, mun: cl ? dec(cl.p_red_ibs) || 0 : 0, cbs: cl ? dec(cl.p_red_cbs) || 0 : 0 };

        if (G2.gIBSCBS) {
            const trib = (p, red, difP) => {
                const o = { p };
                let pe = p;
                if (G2.gRed) { pe = r4(p * (1 - red / 100)); o.red = { pRed: r4(red), pEfet: pe }; }
                const valor = arred(vBC * pe / 100);
                let v = valor;
                if (G2.gDif) { const pd = r4(dec(difP)); const vd = arred(valor * pd / 100); o.dif = { p: pd, v: vd }; v = valor - vd; }
                o.v = v;
                return o;
            };
            const uf = trib(aliq.p_ibs_uf, pRed.uf, b.p_dif_ibs_uf), mun = trib(aliq.p_ibs_mun, pRed.mun, b.p_dif_ibs_mun), cbs = trib(aliq.p_cbs, pRed.cbs, b.p_dif_cbs);
            const g = { vBC, uf, mun, vIBS: uf.v + mun.v, cbs };
            if (G2.tribRegular) {
                const rc = TF() && TF().obter('cclasstrib', b.reg_cclasstrib);
                const ri = r4(rc ? dec(rc.p_red_ibs) || 0 : 0), rb = r4(rc ? dec(rc.p_red_cbs) || 0 : 0);
                // a regular usa as alíquotas da empresa (as do produto valem só para o grupo do CST dele)
                const emp = k => r4(dec(empresa[k]));
                const pu = r4(emp('p_ibs_uf') * (1 - ri / 100)), pm = r4(emp('p_ibs_mun') * (1 - ri / 100)), pc = r4(emp('p_cbs') * (1 - rb / 100));
                g.regular = { cst: b.reg_cst, cclasstrib: b.reg_cclasstrib, pUF: pu, vUF: arred(vBC * pu / 100), pMun: pm, vMun: arred(vBC * pm / 100), pCBS: pc, vCBS: arred(vBC * pc / 100) };
            }
            r.grupo = g;
            const S = r.somas;
            S.vBCIBSCBS = vBC; S.vIBSUF = uf.v; S.vIBSMun = mun.v; S.vIBS = g.vIBS; S.vCBS = cbs.v;
            S.vDifUF = uf.dif ? uf.dif.v : 0; S.vDifMun = mun.dif ? mun.dif.v : 0; S.vDifCBS = cbs.dif ? cbs.dif.v : 0;
        }

        if (G2.credPres) {
            const cp = b.cred_pres;
            const c = { cod: cp.cod, vBC };
            if (cp.dec_pag) c.xDecPag = textoDecPag();
            const parte = (p, soma, somaSus) => {
                if (p === '') return undefined;
                const pp = r4(dec(p)), v = arred(vBC * pp / 100);
                S[cp.cond_sus ? somaSus : soma] += v;
                return { p: pp, v, condSus: cp.cond_sus === true };
            };
            const S = r.somas;
            const ibs = parte(cp.p_ibs, 'vCredPresIBS', 'vCredPresCondSusIBS'), cbs = parte(cp.p_cbs, 'vCredPresCBS', 'vCredPresCondSusCBS');
            if (ibs) c.ibs = ibs;
            if (cbs) c.cbs = cbs;
            r.credPres = c;
        }

        // grupos por item (3c1): so as flags oficiais decidem; os valores sao os digitados na nota (nada e calculado nem presumido)
        const pede = [G2.estornoCred && 'estorno', G2.transfCred && 'transf', G2.ajusteCompet && 'ajuste', G2.credPresZfm && 'zfm'].filter(Boolean);
        const digitado = E.ibsItem && !NI().vazio(E.ibsItem);
        if (pede.length || digitado) {
            if (pede.length) r.pede = pede;
            const cc = 'cClassTrib ' + b.cclasstrib, cs = 'CST ' + b.cst;
            // 3c2b: gDevTrib, gRedBC, indTransicao408 e gALCZFMCBS so valem no ramo gIBSCBS (sem transferencia nem ajuste)
            const gera = !!r.grupo && !pede.includes('transf') && !pede.includes('ajuste');
            const msgs = NI().validar(E.ibsItem, { item: E.item, pede, data: E.data, geraGIBSCBS: gera, temIbsCbs: true, fonte: { estorno: cc, transf: cs, ajuste: cs, zfm: cs, cstClass: cs + ', ' + cc } });
            if (msgs.length) { msgs.forEach(m => erros.push({ codigo: 'ibs_item', campo: 'ibs_item', mensagem: m })); return r; }
            const v = NI().paraCalculo(E.ibsItem, pede);
            // 3c2b: so o que foi digitado; nada e calculado (vBC, vIBS e vCBS nao mudam)
            const dev = {};
            [['uf', 'devUF', 'vDevTribUF'], ['mun', 'devMun', 'vDevTribMun'], ['cbs', 'devCBS', 'vDevTribCBS']].forEach(([esc, g, soma]) => {
                if (!v[g]) return;
                dev[esc] = v[g]; r.somas[soma] += v[g].v;
            });
            if (Object.keys(dev).length) r.devTrib = dev;
            if (v.redBC) r.redBC = v.redBC;
            if (v.zfmCBS) r.zfmCBS = v.zfmCBS;
            if (v.transicao) r.transicao408 = true;
            if (v.tribSN) { r.tribSN = v.tribSN; r.somas.vCBSSN += v.tribSN.cbs.v; if (v.tribSN.ibs) r.somas.vIBSSN += v.tribSN.ibs.v; }
            if (pede.length) {
                if (v.estorno) { r.estorno = v.estorno; r.somas.vIBSEstCred = v.estorno.vIBS; r.somas.vCBSEstCred = v.estorno.vCBS; }
                if (v.transf) r.transf = v.transf;
                if (v.ajuste) r.ajuste = v.ajuste;
                if (v.zfm) r.zfm = { competApur: v.zfm.competApur, tp: b.zfm_tp, vCredPres: v.zfm.vCredPres };
            }
        }
        return r;
    }

    // ---------- item completo ----------
    const SOMAS = ['vBC', 'vICMS', 'vICMSDeson', 'vICMSDesonDeduz', 'vFCP', 'vBCST', 'vST', 'vFCPST', 'vFCPSTRet', 'vFCPUFDest', 'vICMSUFDest', 'vICMSUFRemet',
        'qBCMono', 'vICMSMono', 'qBCMonoReten', 'vICMSMonoReten', 'qBCMonoRet', 'vICMSMonoRet', 'vIPI', 'vPIS', 'vCOFINS', 'vPISSTsoma', 'vCOFINSSTsoma'];
    const DO_ICMS = ['vBC', 'vICMS', 'vICMSDeson', 'vFCP', 'vBCST', 'vFCPST', 'vFCPSTRet', 'qBCMono', 'vICMSMono', 'qBCMonoReten', 'vICMSMonoReten', 'qBCMonoRet', 'vICMSMonoRet'];

    // e: { linha: { valor, desconto, frete, seguro, outros, quantidade }, produto, regime, op, ufDest, aliqIbs, data, ibsItem?, item? }
    // aliqIbs (alíquotas do IBS/CBS da empresa): sem ele o IBS/CBS não é calculado (ibscbs: null)
    function calcularItem(e) {
        const g = G();
        const E = e || {};
        const linha = E.linha || {}, produto = E.produto || {}, opInfo = E.op || {};
        const erros = [];
        const somas = {};
        SOMAS.forEach(k => { somas[k] = 0; });
        const r = {
            op: valorOperacao(linha), qCom: Number(linha.quantidade), qTrib: NaN, bloco: null, origemBloco: null,
            icms: null, ipi: null, pis: null, cofins: null, pisst: null, cofinsst: null, ufdest: null,
            prod: { gCred: [] }, ibscbs: null, somas, erros
        };
        if (!finito(linha.valor)) erros.push({ codigo: 'campo_obrigatorio', campo: 'valor', mensagem: 'Informe o valor do item.' });
        if (!finito(r.qCom) || r.qCom <= 0) erros.push({ codigo: 'quantidade', campo: 'quantidade', mensagem: 'Informe a quantidade do item (maior que 0).' });
        if (erros.length) return r;
        const qt = qTribDetalhe(linha, produto);
        if (qt.erro) { erros.push(qt.erro); return r; }
        r.qTrib = qt.valor;
        const op = r.op;

        // IPI
        const ipi = calcularIpi(produto.ipi, { op, qTrib: r.qTrib });
        let ipiOk = true;
        if (ipi) { r.ipi = { grupo: ipi.grupo, valores: ipi.valores }; erros.push(...ipi.erros); ipiOk = !ipi.erros.length; }
        const vIPI = ipi && ipiOk ? ipi.valores.vIPI : 0;

        // bloco de ICMS
        const esc = escolherBloco(produto, opInfo, E.ufDest);
        r.bloco = esc.bloco; r.origemBloco = esc.origem;
        if (esc.origem === 'exterior_ausente') { erros.push({ codigo: 'bloco_exterior', campo: 'icms_exterior', mensagem: MSG_SEM_BLOCO_EXTERIOR }); return r; }
        const bl = esc.bloco;
        let icmsOk = false;
        const tab = { mei: 'csosn', simples: 'csosn', simples_excesso: 'cst', normal: 'cst' }[t(E.regime)];
        if (opInfo.indIEDest === null) erros.push({ codigo: 'ie_invalida', campo: 'ie', mensagem: 'A inscrição estadual do destinatário deve ser vazia, ISENTO ou ter números.' });
        if (!tab) erros.push({ codigo: 'regime', campo: 'regime', mensagem: 'ICMS: o regime tributário do emitente não é reconhecido.' });
        else if (t(bl.cod) === '') erros.push({ codigo: 'campo_obrigatorio', campo: 'cod', mensagem: 'ICMS: escolha o ' + (tab === 'csosn' ? 'CSOSN' : 'CST') + ' do ICMS.' });
        else {
            const grupo = g.grupoDoCodigo(t(bl.cod), tab, bl.grupo_especial);
            if (!grupo) erros.push({ codigo: 'formato', campo: 'cod', mensagem: 'ICMS: o código ' + t(bl.cod) + ' não tem grupo de ICMS para este regime e grupo especial.' });
            else {
                const ic = calcularIcms(bl, { grupo, origem: produto.origem, op, qTrib: r.qTrib, qCom: r.qCom, vIPI });
                erros.push(...ic.erros);
                icmsOk = !ic.erros.length && ipiOk;
                r.icms = { grupo, valores: ipiOk ? ic.valores : {}, extras: ic.extras };
            }
        }
        const vICMS = icmsOk ? (r.icms.valores.vICMS !== undefined ? r.icms.valores.vICMS : 0) : undefined;

        // PIS / COFINS (e ST): a exclusao do ICMS depende do ICMS ter sido calculado
        const pc = (nome, cfg) => {
            const x = cfg || {};
            if (x.excluir_icms === true && vICMS === undefined) return { grupo: null, valores: {}, st: null, erros: [], pulado: true };
            return calcularPisCofins(nome, x, { op, qTrib: r.qTrib, vICMS });
        };
        const pis = pc('PIS', produto.pis), cofins = pc('COFINS', produto.cofins);
        r.pis = { grupo: pis.grupo, valores: pis.valores };
        r.cofins = { grupo: cofins.grupo, valores: cofins.valores };
        if (pis.st) r.pisst = { valores: pis.st.valores };
        if (cofins.st) r.cofinsst = { valores: cofins.st.valores };
        erros.push(...pis.erros, ...cofins.erros);

        // DIFAL
        let difal = null;
        if (exigeDifal(opInfo)) {
            const d = calcularDifal(bl, { op, vIPI, ufDest: E.ufDest });
            erros.push(...d.erros);
            if (!d.erros.length && ipiOk) { difal = d; r.ufdest = { valores: d.valores }; }
        }

        // det/prod: beneficio fiscal e credito presumido
        if (t(bl.cbenef) !== '') r.prod.cBenef = t(bl.cbenef);
        const creds = (Array.isArray(bl.gcred) ? bl.gcred : []).filter(x => x && (t(x.codigo) !== '' || t(x.p) !== ''));
        if (creds.length && icmsOk) {
            const vBC = r.icms.valores.vBC;
            if (vBC === undefined) erros.push({ codigo: 'gcred_sem_base', campo: 'gcred', mensagem: 'Crédito presumido: o CST ' + t(bl.cod) + ' não tem base de cálculo (vBC) para calcular o crédito presumido.' });
            else {
                creds.forEach((x, k) => {
                    if (t(x.codigo) === '') erros.push({ codigo: 'campo_obrigatorio', campo: 'gcred.' + k + '.codigo', mensagem: 'Crédito presumido: informe o código do crédito presumido (cCredPresumido).' });
                    else if (Number.isNaN(pct(x.p))) erros.push({ codigo: t(x.p) === '' ? 'campo_obrigatorio' : 'formato', campo: 'gcred.' + k + '.p', mensagem: 'Crédito presumido: informe o percentual (pCredPresumido) de 0 a 100.' });
                    else { const p = pct(x.p); r.prod.gCred.push({ cCredPresumido: t(x.codigo), pCredPresumido: p, vCredPresumido: arred(vBC * p / 100) }); }
                });
            }
        }

        // IBS/CBS
        if (E.aliqIbs) { r.ibscbs = calcularIbsCbs({ linha, produto, regime: E.regime, aliq: E.aliqIbs, data: E.data, ibsItem: E.ibsItem, item: E.item }); erros.push(...r.ibscbs.erros); }
        // indBemMovelUsado e do prod e vale em qualquer item (tambem na empresa que nao gera IBS/CBS)
        NI().validarProd(E.ibsItem, { item: E.item }).forEach(m => erros.push({ codigo: 'ibs_item', campo: 'ibs_item', mensagem: m }));
        const bemUsado = NI().normalizar(E.ibsItem).bemUsado.indBemMovelUsado;
        if (bemUsado !== '' && !NI().validarProd(E.ibsItem).length) r.prod.indBemMovelUsado = bemUsado;

        // somas: so de partes calculadas sem erro
        const soma = (k, v) => { if (finito(v)) somas[k] += v; };
        if (icmsOk) {
            DO_ICMS.forEach(k => soma(k, r.icms.valores[k]));
            soma('vST', r.icms.valores.vICMSST);
            if (r.icms.extras.deduzDeson) soma('vICMSDesonDeduz', r.icms.valores.vICMSDeson);
        }
        if (ipi && ipiOk) soma('vIPI', ipi.valores.vIPI);
        if (!pis.erros.length && !pis.pulado) soma('vPIS', pis.valores.vPIS);
        if (!cofins.erros.length && !cofins.pulado) soma('vCOFINS', cofins.valores.vCOFINS);
        if (!pis.erros.length && pis.st && pis.st.valores.indSomaPISST === '1') soma('vPISSTsoma', pis.st.valores.vPIS);
        if (!cofins.erros.length && cofins.st && cofins.st.valores.indSomaCOFINSST === '1') soma('vCOFINSSTsoma', cofins.st.valores.vCOFINS);
        if (difal) ['vFCPUFDest', 'vICMSUFDest', 'vICMSUFRemet'].forEach(k => soma(k, difal.valores[k]));
        return r;
    }

    // ---------- totais da nota (ICMSTot) ----------
    // linhas: [{ valor, desconto, frete, seguro, outros, calculo }] (centavos); calculo: resultado de calcularItem sem erros.
    // vNF = vProd - vDesc - vICMSDesonDeduz + vST + vFCPST + vFrete + vSeg + vOutro + vII + vIPI + vIPIDevol + vPISSTsoma + vCOFINSSTsoma
    // (vICMSDeson do total e a soma de todos os itens; o vICMSSTDeson nao entra). vII: o sistema nao gera esse grupo; vIPIDevol vem de linha.vIPIDevol (devolucao).
    const MONO = { mono: ['qBCMono', 'vICMSMono'], reten: ['qBCMonoReten', 'vICMSMonoReten'], ret: ['qBCMonoRet', 'vICMSMonoRet'] };
    function totais(linhas) {
        const T = { vProd: 0, vDesc: 0, vFrete: 0, vSeg: 0, vOutro: 0, vII: 0, vIPIDevol: 0 };
        const S = {};
        SOMAS.forEach(k => { S[k] = 0; });
        let temUFDest = false;
        const monoGrupos = { mono: false, reten: false, ret: false };
        const n = x => (finito(Number(x)) ? Number(x) : 0);
        const I = zeroIbs();
        let temEstorno = false, temTribSN = false;
        (Array.isArray(linhas) ? linhas : []).forEach(l => {
            T.vIPIDevol += n(l.vIPIDevol);
            T.vII += n(l.vII);
            T.vProd += n(l.valor); T.vDesc += n(l.desconto); T.vFrete += n(l.frete); T.vSeg += n(l.seguro); T.vOutro += n(l.outros);
            const c = l.calculo || {};
            SOMAS.forEach(k => { S[k] += n(c.somas && c.somas[k]); });
            if (c.ibscbs && c.ibscbs.somas) IBS_SOMAS.forEach(k => { I[k] += n(c.ibscbs.somas[k]); });
            if (c.ibscbs && c.ibscbs.estorno) temEstorno = true;
            if (c.ibscbs && c.ibscbs.tribSN) temTribSN = true;
            if (c.ufdest) temUFDest = true;
            const iv = c.icms && c.icms.valores ? c.icms.valores : {};
            Object.keys(MONO).forEach(g => { if (MONO[g].some(k => iv[k] !== undefined)) monoGrupos[g] = true; });
        });
        const out = Object.assign({}, T);
        ['vBC', 'vICMS', 'vICMSDeson', 'vFCP', 'vBCST', 'vST', 'vFCPST', 'vFCPSTRet', 'vFCPUFDest', 'vICMSUFDest', 'vICMSUFRemet',
            'vICMSMono', 'vICMSMonoReten', 'vICMSMonoRet', 'vIPI', 'vPIS', 'vCOFINS'].forEach(k => { out[k] = S[k]; });
        ['qBCMono', 'qBCMonoReten', 'qBCMonoRet'].forEach(k => { out[k] = r4(S[k]); });
        out.vNF = out.vProd - out.vDesc - S.vICMSDesonDeduz + out.vST + out.vFCPST + out.vFrete + out.vSeg + out.vOutro + out.vII
            + out.vIPI + out.vIPIDevol + S.vPISSTsoma + S.vCOFINSSTsoma;
        out.ibscbs = Object.assign(I, { temEstorno, temTribSN });
        out.temUFDest = temUFDest;
        out.temMono = monoGrupos.mono || monoGrupos.reten || monoGrupos.ret;
        out.monoGrupos = monoGrupos;
        return out;
    }

    // ---------- vItem por item e vigencia (parte 5) ----------
    // NT 2026.008 v1.02, formula de 2025/2026 (a conta do vNF por item): sem vIBS, vCBS, vIS nem monofasicos de IBS/CBS.
    // Pendencia datada: a formula de 2027 e contraditoria na NT (possivel dupla contagem); decidir com o contador ate 29/03/2027 (homologacao) / 26/04/2027 (producao).
    const VITEM_ATE = '2027-01-01';
    // Le o texto da data local do dhEmi e ignora o deslocamento (-03:00) de proposito: o sistema sempre emite -03:00.
    function vigenciaVItem(dhEmi) {
        if (typeof dhEmi !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(dhEmi)) return false;
        return dhEmi.slice(0, 10) < VITEM_ATE;
    }
    // vNF x monofasico retido: vItem soma vICMSMonoReten (formula oficial), mas totais.vNF nao soma. Para nao quebrar a soma da 1094,
    // a nota com qualquer item assim (ou de importacao, CFOP 3) fica sem vItem/vNFTot. PENDENCIA para o contador: se o vNF deve
    // incluir vICMSMonoReten (NT 2023.001); ate la o vNF nao muda.
    // linhas: mesmo formato de totais; l.cfop opcional (a Task 5 o informa).
    function vItemDispensado(linhas) {
        return (Array.isArray(linhas) ? linhas : []).some(l => {
            l = l || {};
            const cfop = String(l.cfop === undefined || l.cfop === null ? '' : l.cfop).replace(/\D/g, '');
            const iv = l.calculo && l.calculo.icms && l.calculo.icms.valores ? l.calculo.icms.valores : {};
            return cfop.charAt(0) === '3' || Number(iv.vICMSMonoReten) > 0;
        });
    }
    function vItem(l) {
        l = l || {};
        const n = x => (finito(Number(x)) ? Number(x) : 0);
        const c = l.calculo || {};
        const so = c.somas || {};
        const iv = c.icms && c.icms.valores ? c.icms.valores : {};
        return n(l.valor) - n(l.desconto) - n(so.vICMSDesonDeduz) + n(so.vST) + n(iv.vICMSMonoReten) + n(so.vFCPST)
            + n(l.frete) + n(l.seguro) + n(l.outros) + n(l.vII) + n(so.vIPI) + n(l.vIPIDevol)
            + n(so.vPISSTsoma) + n(so.vCOFINSSTsoma);
    }

    return { valorOperacao, calcularIcms, calcularIpi, calcularPisCofins, calcularDifal, calcularIbsCbs, operacao, exigeDifal, escolherBloco, MSG_SEM_BLOCO_EXTERIOR, qTrib, calcularItem, totais, vItem, vigenciaVItem, vItemDispensado };
});
