'use strict';
// Nucleo dos produtos fiscais da NF-e (parte 2): tabelas oficiais, normalizacao, pendencias, conferencia.
// So funcoes puras — sem DOM, sem db, sem rede. Autonomo: nao depende de outros nucleos.
// Regra de ouro: nenhum codigo/aliquota vem preenchido; o sistema so confere formato e tabela.
(function (raiz) {

    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    // tabelas oficiais (TabelasFiscaisCore): em Node vem por require; no navegador, do script tabelas-fiscais-core.js (resolvido na hora do uso)
    const TC = () => (typeof module !== 'undefined' && module.exports && typeof require === 'function' ? require('./tabelas-fiscais-core.js') : raiz.TabelasFiscaisCore);
    // mapa de grupos da NF-e (NfeGruposCore): lista de campos do bloco de ICMS
    const NG = () => {
        if (typeof module !== 'undefined' && module.exports && typeof require === 'function') { try { return require('./nfe-grupos-core.js'); } catch (e) { return undefined; } }
        return raiz.NfeGruposCore;
    };
    const t = v => String(v == null ? '' : v).trim();
    const lista = (...pares) => pares.map(p => ({ v: p[0], l: p[1] }));

    // cAtivSN (NT 2026.005, det/prod): enumeracao do XSD oficial; o contador escolhe, sem valor sugerido
    const CATIV_SN = lista(
        ['01', '01 — Revenda de mercadorias ou venda de mercadorias industrializadas pelo contribuinte (Anexo I)'],
        ['02', '02 — Demais bens materiais, sem incidência de ICMS (Anexo I)'],
        ['03', '03 — Mercadorias industrializadas com incentivo da Zona Franca de Manaus (Anexo II)'],
        ['04', '04 — Demais bens materiais, com incentivo da Zona Franca de Manaus, sem incidência de ICMS (Anexo II)'],
        ['90', '90 — Operações não tributáveis']);

    const MSG_REGIME = 'Escolha o regime tributário em Dados fiscais da empresa.';
    const MSG_MATERIAL = 'Este material já está ligado a outro produto fiscal.';
    // campos que entram na assinatura desde sempre (tudo, menos id/tipo/chave/nome/material_id/conferido); os valores saem dos blocos
    // (icms_cod <- icms.cod, pis_aliq <- pis.cst === '03' ? pis.v_aliq_prod : pis.aliq ...). Nomes e ordem NAO mudam: a conferencia do contador depende deles.
    const CAMPOS_ASSINATURA = ['descricao', 'unidade', 'unidade_trib', 'ncm', 'cest', 'origem', 'cfop_interno', 'cfop_externo', 'icms_cod',
        'icms_aliq', 'icms_red_bc', 'cred_sn', 'ipi.usa', 'ipi.cst', 'ipi.enq', 'ipi.aliq', 'pis_cst', 'pis_aliq', 'cofins_cst', 'cofins_aliq',
        'ibscbs_cst', 'cclasstrib', 'cativ_sn', 'usa_produto'];

    // campos novos do item e dos blocos: entram na assinatura SO quando preenchidos (booleano so quando true), nesta ordem fixa
    const CAMPOS_ITEM_NOVOS = ['gtin', 'gtin_trib', 'cbarra', 'fator_trib', 'nve', 'extipi', 'ind_escala', 'cnpj_fab', 'inf_ad_prod', 'cst_is', 'cclasstrib_is'];
    const CAMPOS_BLOCO_EXTRA = ['cbenef', 'p_icms_uf_dest', 'p_fcp_uf_dest', 'p_icms_inter', 'difal_base'];
    const BLOCO_BOOL = ['ipi_na_base'];
    // campos do bloco que a assinatura antiga ja cobria (so no bloco interno)
    const BLOCO_LEGADO = ['cod', 'p_icms', 'p_red_bc', 'p_cred_sn'];
    const IPI_NOVOS = ['tipo', 'v_unid', 'c_selo', 'q_selo', 'cnpj_prod'];
    const PISCOF_NOVOS = ['tipo', 'excluir_icms', 'st.usa', 'st.tipo', 'st.aliq', 'st.v_aliq_prod', 'st.ind_soma'];

    // --- modelo dos blocos de ICMS ---
    // ordem: cod, campos do mapa de grupos (NfeGruposCore.CAMPOS_BLOCO), cbenef, DIFAL, ipi_na_base, gcred
    function camposDoBlocoTexto() {
        const g = NG();
        if (!g || !Array.isArray(g.CAMPOS_BLOCO)) throw new Error('NfeGruposCore não carregado: inclua js/nfe-grupos-core.js antes de produtos-fiscais-core.js.');
        const doMapa = g.CAMPOS_BLOCO.map(c => c.campo);
        return ['cod'].concat(doMapa.filter(k => k !== 'cod' && !CAMPOS_BLOCO_EXTRA.includes(k)), CAMPOS_BLOCO_EXTRA);
    }
    function blocoVazio() {
        const b = {};
        camposDoBlocoTexto().forEach(k => { b[k] = ''; });
        BLOCO_BOOL.forEach(k => { b[k] = false; });
        b.gcred = [];
        return b;
    }
    function normalizarBloco(x) {
        x = x && typeof x === 'object' ? x : {};
        const b = blocoVazio();
        Object.keys(b).forEach(k => {
            if (BLOCO_BOOL.includes(k)) b[k] = x[k] === true;
            else if (k === 'gcred') b.gcred = (Array.isArray(x.gcred) ? x.gcred : []).filter(g => g && typeof g === 'object').map(g => ({ codigo: t(g.codigo), p: t(g.p) })).slice(0, 4);
            else b[k] = t(x[k]);
        });
        return b;
    }
    function normalizarIpi(x) {
        x = x && typeof x === 'object' ? x : {};
        const o = { usa: x.usa === true };
        ['cst', 'enq', 'tipo', 'aliq', 'v_unid', 'c_selo', 'q_selo', 'cnpj_prod'].forEach(k => { o[k] = k === 'cnpj_prod' ? CC.normalizar(x[k]) : t(x[k]); });
        return o;
    }
    function normalizarPisCofins(x, cst, aliq) {
        const n = x && typeof x === 'object' ? x : null;
        const o = { cst: '', tipo: '', aliq: '', v_aliq_prod: '', excluir_icms: false, st: { usa: false, tipo: '', aliq: '', v_aliq_prod: '', ind_soma: '' } };
        if (n) {
            ['cst', 'tipo', 'aliq', 'v_aliq_prod'].forEach(k => { o[k] = t(n[k]); });
            o.excluir_icms = n.excluir_icms === true;
            const st = n.st && typeof n.st === 'object' ? n.st : {};
            o.st = { usa: st.usa === true, tipo: t(st.tipo), aliq: t(st.aliq), v_aliq_prod: t(st.v_aliq_prod), ind_soma: t(st.ind_soma) };
        } else {
            // item antigo (campos planos): CST 03 e valor por unidade, os demais sao percentual
            o.cst = t(cst);
            if (o.cst === '03') o.v_aliq_prod = t(aliq); else o.aliq = t(aliq);
        }
        return o;
    }

    // --- bloco do IBS/CBS (Reforma Tributaria) ---
    const IBS_PERC = ['p_ibs_uf', 'p_ibs_mun', 'p_cbs', 'p_dif_ibs_uf', 'p_dif_ibs_mun', 'p_dif_cbs', 'reg_cst', 'reg_cclasstrib'];
    function normalizarIbs(x, cst, cclasstrib) {
        const o = { cst: '', cclasstrib: '', p_ibs_uf: '', p_ibs_mun: '', p_cbs: '', p_dif_ibs_uf: '', p_dif_ibs_mun: '', p_dif_cbs: '', reg_cst: '', reg_cclasstrib: '', zfm_tp: '',
            ind_doacao: false, cred_pres: { cod: '', p_ibs: '', p_cbs: '', cond_sus: false, dec_pag: false } };
        if (x && typeof x === 'object') {
            ['cst', 'cclasstrib'].concat(IBS_PERC).forEach(k => { o[k] = t(x[k]); });
            o.zfm_tp = typeof x.zfm_tp === 'string' || typeof x.zfm_tp === 'number' ? t(x.zfm_tp) : '';
            o.ind_doacao = x.ind_doacao === true;
            const cp = x.cred_pres && typeof x.cred_pres === 'object' ? x.cred_pres : {};
            o.cred_pres = { cod: t(cp.cod), p_ibs: t(cp.p_ibs), p_cbs: t(cp.p_cbs), cond_sus: cp.cond_sus === true, dec_pag: cp.dec_pag === true };
        } else { o.cst = t(cst); o.cclasstrib = t(cclasstrib); }   // item antigo: campos planos
        return o;
    }
    // indicador das tabelas oficiais: vazio vale 0
    const ind = v => (TC().indAtivo(v) ? '1' : '0');
    // grupos do XML que o CST + cClassTrib pedem, lidos das tabelas carregadas (uma fonte so: validacao, calculo e tela).
    // Tabela nao carregada ou codigo desconhecido: campos nulos (a pendencia de tabela/codigo cuida do aviso).
    function gruposIbs(cst, cclasstrib) {
        const c = TC();
        const r = { gIBSCBS: null, gRed: null, gDif: null, tribRegular: null, credPres: null, doacao: null, naoGerado: false, estornoCred: null, transfCred: null, ajusteCompet: null, credPresZfm: null };
        const a = c && c.obter('cst_ibscbs', t(cst));
        let porCst = false;
        if (a) {
            r.gIBSCBS = ind(a.ind_gIBSCBS) === '1';
            r.gRed = ind(a.ind_gRed) === '1';
            r.gDif = ind(a.ind_gDif) === '1';
            r.transfCred = ind(a.ind_gTransfCred) === '1';
            r.ajusteCompet = ind(a.ind_gAjusteCompet) === '1';
            r.credPresZfm = ind(a.ind_gCredPresIBSZFM) === '1';
            // so o CST de monofasia (sem gIBSCBS) ainda nao e gerado
            porCst = !r.gIBSCBS && ind(a.ind_gIBSCBSMono) === '1';
            r.naoGerado = porCst;
        }
        const b = c && c.obter('cclasstrib', t(cclasstrib));
        if (b) {
            r.tribRegular = ind(b.ind_gTribRegular) === '1';
            r.credPres = ind(b.ind_gCredPresOper) === '1';
            const d = t(b.ind_doacao);
            r.doacao = d === '1' || d === '2' ? d : '0';
            r.estornoCred = ind(b.ind_gEstornoCred) === '1';
            // grupos que o cClassTrib exige e que a NF-e deste projeto ainda não gera (monofasia, biodiesel)
            if (['ind_gMonoPadrao', 'ind_gMonoReten', 'ind_gMonoRet', 'ind_gpBioDiferenca'].some(k => ind(b[k]) === '1')) r.naoGerado = true;
        }
        return r;
    }
    // mensagem do "ainda não é gerado": diz o CST ou o cClassTrib, conforme a causa
    function msgNaoGerado(cst, cclasstrib) {
        const c = TC(), a = c && c.obter('cst_ibscbs', t(cst));
        const porCst = !!a && ind(a.ind_gIBSCBS) !== '1' && ind(a.ind_gIBSCBSMono) === '1';
        return porCst ? 'o CST ' + cst + ' do IBS/CBS ainda não é gerado no XML da NF-e; fale com o contador.'
            : 'o cClassTrib ' + cclasstrib + ' do IBS/CBS exige um grupo que ainda não é gerado no XML da NF-e; fale com o contador.';
    }

    // --- modelos de persiana ---
    function chaveModelo(s) {
        return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
    }
    function titulo(s) {
        return t(s).split(/\s+/).filter(Boolean).map(w => w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1).toLocaleLowerCase('pt-BR')).join(' ');
    }
    function nomeModelo(s) { return 'Persiana ' + titulo(s); }
    function modelosDasPersianas(lst) {
        const vistos = new Map();
        (Array.isArray(lst) ? lst : []).forEach(p => {
            const m = p && typeof p === 'object' ? p.modelo : p;
            const chave = chaveModelo(m);
            if (chave && !vistos.has(chave)) vistos.set(chave, nomeModelo(m));
        });
        return Array.from(vistos, ([chave, rotulo]) => ({ chave, rotulo })).sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
    }

    // --- normalizacao ---
    function normalizarItem(x) {
        x = x && typeof x === 'object' ? x : {};
        const c = x.conferido && typeof x.conferido === 'object' ? x.conferido : null;
        const out = {};
        ['id', 'tipo', 'chave', 'nome', 'descricao', 'unidade', 'unidade_trib', 'ncm', 'cest', 'origem', 'cfop_interno', 'cfop_externo'].forEach(k => { out[k] = t(x[k]); });
        // NCM, CEST e CFOP: pontos e espacos saem (6303.92.00 vira 63039200), para a assinatura da conferencia valer pelo codigo
        ['ncm', 'cest', 'cfop_interno', 'cfop_externo'].forEach(k => { out[k] = out[k].replace(/[.\s]/g, ''); });
        CAMPOS_ITEM_NOVOS.filter(k => k !== 'nve').forEach(k => { out[k] = k === 'cnpj_fab' ? CC.normalizar(x[k]) : t(x[k]); });
        out.nve = (Array.isArray(x.nve) ? x.nve : []).map(t).filter(v => v !== '').slice(0, 8);
        // blocos: item novo traz icms/ipi/pis/cofins; item antigo (campos planos) e migrado aqui
        if (x.icms && typeof x.icms === 'object') out.icms = normalizarBloco(x.icms);
        else out.icms = Object.assign(blocoVazio(), { cod: t(x.icms_cod), p_icms: t(x.icms_aliq), p_red_bc: t(x.icms_red_bc), p_cred_sn: t(x.cred_sn) });
        out.icms_inter = normalizarBloco(x.icms_inter);
        // ICMS para o exterior (NF-e 3b): nao tem DIFAL; os campos dele sao sempre limpos
        out.icms_exterior = normalizarBloco(x.icms_exterior);
        ['p_icms_uf_dest', 'p_fcp_uf_dest', 'p_icms_inter', 'difal_base'].forEach(k => { out.icms_exterior[k] = ''; });
        out.icms_uf = {};
        const ufs = x.icms_uf && typeof x.icms_uf === 'object' ? x.icms_uf : {};
        Object.keys(ufs).sort().forEach(uf => { if (/^[A-Z]{2}$/.test(uf) && ufs[uf] && typeof ufs[uf] === 'object') out.icms_uf[uf] = normalizarBloco(ufs[uf]); });
        out.ipi = normalizarIpi(x.ipi);
        out.pis = normalizarPisCofins(x.pis, x.pis_cst, x.pis_aliq);
        out.cofins = normalizarPisCofins(x.cofins, x.cofins_cst, x.cofins_aliq);
        out.ibscbs = normalizarIbs(x.ibscbs, x.ibscbs_cst, x.cclasstrib);
        ['cativ_sn', 'usa_produto', 'material_id'].forEach(k => { out[k] = t(x[k]); });
        out.conferido = c ? { por: t(c.por), em: t(c.em), assinatura: t(c.assinatura) } : null;
        return out;
    }
    function normalizarEstado(x) {
        const itens = x && typeof x === 'object' && Array.isArray(x.itens) ? x.itens : [];
        return { itens: itens.map(normalizarItem).filter(i => i.id) };
    }
    function achar(estado, id) {
        const lst = estado && Array.isArray(estado.itens) ? estado.itens : [];
        return lst.find(i => i && i.id === id) || null;
    }

    function sincronizar(estado, modelos) {
        const e = normalizarEstado(estado);
        let mudou = false;
        const novo = (id, tipo, nome, chave) => {
            const i = normalizarItem({ id, tipo, chave, nome, descricao: nome });
            e.itens.push(i);
            mudou = true;
        };
        if (!achar(e, 'cortina')) novo('cortina', 'cortina', 'Cortina sob medida', '');
        (Array.isArray(modelos) ? modelos : []).forEach(m => {
            const chave = chaveModelo(m && (m.chave || m.rotulo));
            if (chave && !achar(e, 'pers:' + chave)) novo('pers:' + chave, 'persiana', t(m.rotulo) || nomeModelo(chave), chave);
        });
        return { estado: e, mudou };
    }

    // --- regras ---
    function tabelaIcms(regime) {
        const r = t(regime);
        if (r === 'mei' || r === 'simples') return 'csosn';
        if (r === 'simples_excesso' || r === 'normal') return 'cst';
        return null;
    }
    function numeroAliq(v) {
        const s = t(v).replace(',', '.');
        return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
    }
    function porcento(v) { const n = numeroAliq(v); return !Number.isNaN(n) && n <= 100; }
    function naTabela(tab, v) { return tab.some(o => o.v === v); }

    // blocos de ICMS que o item usa: o interno sempre; o interestadual e os por UF so quando tem algum campo preenchido
    function blocoUsado(b) {
        if (!b) return false;
        return Object.keys(b).some(k => (k === 'gcred' ? b.gcred.some(g => g && (t(g.codigo) !== '' || t(g.p) !== '')) : k === 'ipi_na_base' ? b[k] === true : t(b[k]) !== ''));
    }
    function blocosDoItem(i) {
        const out = [{ secao: 'ICMS', campo: 'icms', b: i.icms, interno: true }];
        if (blocoUsado(i.icms_inter)) out.push({ secao: 'ICMS interestadual', campo: 'icms_inter', b: i.icms_inter, interno: false });
        Object.keys(i.icms_uf || {}).sort().forEach(uf => { if (blocoUsado(i.icms_uf[uf])) out.push({ secao: 'ICMS para ' + uf, campo: 'icms_uf.' + uf, b: i.icms_uf[uf], interno: false }); });
        if (blocoUsado(i.icms_exterior)) out.push({ secao: 'ICMS para o exterior', campo: 'icms_exterior', b: i.icms_exterior, interno: false });
        return out;
    }

    // tabelas oficiais que o regime usa (a tela e as paginas de nota carregam estas antes de conferir produtos)
    function tabelasDoRegime(regime) {
        return ['ncm', 'cest', 'cfop', 'origem', 'cst_icms', 'csosn', 'mod_bc', 'mod_bc_st', 'mot_des_icms', 'cst_ipi', 'cst_pis_cofins', 'cst_ibscbs', 'cclasstrib', 'ccredpres'];
    }
    // tabelas que ESTE item precisa para validar (so as dos campos que a validacao consulta)
    function tabelasDoItem(i, regime) {
        const n = ['ncm', 'cfop', 'origem'];
        const mais = nome => { if (!n.includes(nome)) n.push(nome); };
        if (i.cest !== '') n.push('cest');
        const tab = tabelaIcms(regime);
        const blocos = blocosDoItem(i);
        if (tab && blocos.some(x => t(x.b.cod) !== '')) mais(tab === 'csosn' ? 'csosn' : 'cst_icms');
        if (blocos.some(x => t(x.b.mod_bc) !== '')) mais('mod_bc');
        if (blocos.some(x => t(x.b.mod_bc_st) !== '')) mais('mod_bc_st');
        if (blocos.some(x => t(x.b.mot_des) !== '' || t(x.b.mot_des_st) !== '')) mais('mot_des_icms');
        if (i.ipi && i.ipi.usa) n.push('cst_ipi');
        n.push('cst_pis_cofins');
        const ib = i.ibscbs;
        if (ib.cst !== '' || ib.cclasstrib !== '' || ib.reg_cst !== '' || ib.reg_cclasstrib !== '') n.push('cst_ibscbs', 'cclasstrib');
        if (ib.cred_pres.cod !== '') n.push('ccredpres');
        return n;
    }
    // uma mensagem por tabela que ainda nao foi carregada (nunca uma por campo)
    function tabelasFaltando(nomes) {
        const c = TC();
        const out = [];
        if (!c) return ['Não foi possível carregar as tabelas fiscais. Recarregue a página.'];
        nomes.forEach(n => { if (!c.disponivel(n)) { const m = c.validarCodigo(n, ''); if (m && !out.includes(m)) out.push(m); } });
        return out;
    }

    // --- frases dos campos do bloco de ICMS ("informe <frase>.") ---
    const GENERO_F = ['Modalidade', 'Margem', 'Alíquota', 'Base', 'Fórmula', 'UF'];
    const FRASE_CAMPO = {
        p_cred_sn: 'a alíquota de crédito do Simples Nacional (pCredSN)',
        p_icms_proprio_st: 'o ICMS próprio usado para deduzir do ST (alíquota)',
        ind_deduz_des: 'o indicador de dedução da desoneração (indDeduzDeson)'
    };
    // campos cuja tag do XML e calculada (o contador informa so a taxa ou a escolha): a frase nao cita a tag
    const SEM_TAG = ['p_mva', 'v_pauta', 'v_pauta_st', 'p_icms_proprio_st', 'p_des', 'base_des', 'formula_des', 'p_des_st', 'formula_des_st', 'grupo_especial'];
    function fraseCampo(cp) {
        if (FRASE_CAMPO[cp.campo]) return FRASE_CAMPO[cp.campo];
        const r = cp.rotulo;
        const minus = /^[A-ZÀ-Ý][a-zà-ÿ]/.test(r) ? r.charAt(0).toLowerCase() + r.slice(1) : r;
        let txt = (GENERO_F.includes(r.split(' ')[0]) ? 'a ' : 'o ') + minus;
        if (cp.tag && !SEM_TAG.includes(cp.campo)) txt += ' (' + cp.tag + ')';
        return txt;
    }
    const CBENEF = /^([!-ÿ]{8}|[!-ÿ]{10}|SEM CBENEF)$/;
    const CBENEF_RBC = /^([!-ÿ]{8}|[!-ÿ]{10})$/;

    // IPI legado (item migrado): CST de IPITrib, `tipo` vazio e aliquota preenchida vale como 'aliq' (sem gravar o tipo no item)
    function ipiTipo(ipi) {
        const tp = t(ipi && ipi.tipo);
        if (tp !== '') return tp;
        return ipi && t(ipi.aliq) !== '' ? 'aliq' : '';
    }

    // valida os campos de UM bloco de ICMS; add(codigo, campo, mensagem)
    function validarBlocoIcms(add, c, data, tab, blocoDoItem) {
        const { secao, campo: pre, b, interno } = blocoDoItem;
        const G = NG();
        const cstOuCsosn = tab === 'csosn' ? 'CSOSN' : 'CST';
        const cod = t(b.cod);
        const msg = txt => secao + ': ' + txt;
        if (cod === '') {
            if (interno) add('campo_obrigatorio', pre + '.cod', 'Escolha o ' + cstOuCsosn + ' do ICMS.');
            else add('campo_obrigatorio', pre + '.cod', msg('escolha o ' + cstOuCsosn + ' do ICMS.'));
            return;
        }
        const nomeTab = tab === 'csosn' ? 'csosn' : 'cst_icms';
        const mc = c.validarCodigo(nomeTab, cod, { campo: cstOuCsosn + ' do ICMS' + (interno ? '' : secao.replace(/^ICMS/, '')), data });
        if (mc) {
            // o codigo existe na tabela do outro regime: avisa qual tabela o regime atual pede
            const outra = tab === 'csosn' ? 'cst_icms' : 'csosn';
            const naOutra = !!(c.obter && c.obter(outra, cod));
            add(c.obter(nomeTab, cod) ? 'codigo_fora_de_vigencia' : 'codigo_inexistente', pre + '.cod', naOutra ? mc + ' (o regime pede ' + cstOuCsosn + ')' : mc);
            return;
        }
        const esp = t(b.grupo_especial);
        let grupo = null;
        if (esp !== '' && esp !== 'part' && esp !== 'st_repasse') {
            add('formato', pre + '.grupo_especial', msg('o grupo especial escolhido não existe.'));
        } else {
            grupo = G.grupoDoCodigo(cod, tab, esp);
            if (esp === 'part' && !grupo) add('formato', pre + '.grupo_especial', msg('a partilha (ICMSPart) só existe nos CST 10, 20 e 90.'));
            else if (esp === 'st_repasse' && !grupo) add('formato', pre + '.grupo_especial', msg('o ICMS ST de repasse (ICMSST) só existe nos CST 41 e 60.'));
        }
        if (grupo) {
            const addGeral = add;
            const ditos = new Set();
            add = (codigo, caminho, texto) => { ditos.add(caminho); addGeral(codigo, caminho, texto); };
            const nos = G.nos(grupo);
            const campos = G.camposDoBloco(grupo, b);
            const noDe = cp => (cp.tag ? nos.find(n => n.tag === cp.tag) : null);
            const cheio = cp => t(b[cp.campo]) !== '';
            // conjuntos "tudo ou nada" em uso: algum campo de entrada preenchido (conta tambem para os conjuntos externos)
            const emUso = new Set();
            campos.forEach(cp => { const n = noDe(cp); if (n && cheio(cp)) n.conj.forEach(id => emUso.add(id)); });
            campos.forEach(cp => {
                const n = noDe(cp);
                const ref = fraseCampo(cp);
                const caminho = pre + '.' + cp.campo;
                if (!cheio(cp)) {
                    const maisInterno = n && n.conj.length ? n.conj[n.conj.length - 1] : null;
                    if (maisInterno) {
                        if (emUso.has(maisInterno) && (n.min === 1 || cp.dependeDe)) {
                            const outro = campos.find(o => cheio(o) && noDe(o) && noDe(o).conj.includes(maisInterno));
                            if (outro) add('conjunto_incompleto', caminho, msg(fraseCampo(outro) + ' exige ' + ref + '; preencha os dois ou deixe os dois em branco.'));
                            else add('campo_obrigatorio', caminho, msg('informe ' + ref + '.'));
                        }
                    } else if (cp.obrigatorio) add('campo_obrigatorio', caminho, msg('informe ' + ref + '.'));
                    return;
                }
                const v = t(b[cp.campo]);
                if (cp.tipo === 'pct' || cp.tipo === 'money') {
                    const num = numeroAliq(v);
                    if (Number.isNaN(num) || (cp.tipo === 'pct' && num > 100)) {
                        add('formato', caminho, msg(ref + (cp.tipo === 'pct' ? ' deve ser um número de 0 a 100.' : ' deve ser um valor em reais, zero ou maior.')));
                    } else if (n && n.opc && num === 0) add('zero_nao_permitido', caminho, msg(ref + ' não pode ser 0; deixe em branco se não se aplica.'));
                } else if (cp.tipo === 'enum' || cp.tipo === 'uf') {
                    const valores = n && n.enum && n.enum.length ? n.enum : G.opcoes(cp.enum, grupo).map(o => o.v);
                    if (!valores.includes(v)) {
                        if (cp.campo === 'mot_des') add('formato', caminho, msg('motivo da desoneração ' + v + ' não é aceito no ' + cstOuCsosn + ' ' + cod + '.'));
                        else if (cp.campo === 'mot_des_st') add('formato', caminho, msg('motivo da desoneração do ST ' + v + ' não é aceito no ' + cstOuCsosn + ' ' + cod + '.'));
                        else add('formato', caminho, msg(ref + ' tem um valor inválido para o ' + cstOuCsosn + ' ' + cod + '.'));
                    }
                } else if (cp.campo === 'cbenef_rbc' && !CBENEF_RBC.test(v)) {
                    add('formato', caminho, msg(ref + ' deve ter 8 ou 10 caracteres.'));
                }
            });
            // o que o calculo da nota exige (mesmos predicados do NfeGruposCore): sem isto o produto apareceria como conferido e a emissão seria bloqueada
            const falta = campo => {
                const cp = G.CAMPOS_BLOCO.find(x => x.campo === campo);
                const cam = pre + '.' + campo;
                if (cp && t(b[campo]) === '' && !ditos.has(cam)) add('campo_obrigatorio', cam, msg('informe ' + fraseCampo(cp) + '.'));
            };
            if (G.usaProprio(grupo, b)) { falta('mod_bc'); falta('p_icms'); }
            if (G.usaST(grupo, b)) { falta('mod_bc_st'); falta('p_icms_st'); }
            if (G.usaMono(grupo, b)) falta('ad_rem');
            if (t(b.base_des) === 'reduzida' && campos.some(x => x.campo === 'base_des') && !G.usaProprio(grupo, b)) {
                add('formato', pre + '.base_des', msg("a base 'parte reduzida' da desoneração exige um grupo com base de cálculo do ICMS próprio; escolha 'valor da operação' ou preencha a modalidade e a alíquota do ICMS."));
            }
            [['p_des', 'formula_des', 'a desoneração'], ['p_des_st', 'formula_des_st', 'a desoneração do ST']].forEach(([p, f, nome]) => {
                if (t(b[f]) === 'dentro' && campos.some(x => x.campo === p) && numeroAliq(b[p]) >= 100) add('formato', pre + '.' + p, msg(nome + ' por dentro exige percentual menor que 100.'));
            });
            add = addGeral;
        }

        // campos do bloco que nao vem do mapa do grupo
        if (t(b.cbenef) !== '' && !CBENEF.test(t(b.cbenef))) add('formato', pre + '.cbenef', msg('o código de benefício fiscal (cBenef) deve ter 8 ou 10 caracteres, ou ser SEM CBENEF.'));
        const noDifal = tag => G.nos('ICMSUFDest').find(n => n.tag === tag);
        const pctExtra = (campo, frase, tag) => {
            const opc = !!(noDifal(tag) && noDifal(tag).opc);
            if (t(b[campo]) === '') return;
            const num = numeroAliq(b[campo]);
            if (Number.isNaN(num) || num > 100) add('formato', pre + '.' + campo, msg(frase + ' deve ser um número de 0 a 100.'));
            else if (opc && num === 0) add('zero_nao_permitido', pre + '.' + campo, msg(frase + ' não pode ser 0; deixe em branco se não se aplica.'));
        };
        // DIFAL: os três campos do cálculo andam juntos (o cálculo da nota exige os três)
        const difalExige = [['p_icms_uf_dest', 'a alíquota interna da UF de destino (pICMSUFDest)'], ['p_icms_inter', 'a alíquota interestadual (pICMSInter)'], ['difal_base', 'a base de cálculo do DIFAL (única ou dupla)']];
        if (difalExige.some(([k]) => t(b[k]) !== '') || t(b.p_fcp_uf_dest) !== '') {
            difalExige.forEach(([k, f]) => { if (t(b[k]) === '') add('campo_obrigatorio', pre + '.' + k, msg('DIFAL: informe ' + f + '; preencha os três campos do DIFAL ou deixe todos em branco.')); });
        }
        pctExtra('p_icms_uf_dest', 'o percentual do ICMS da UF de destino (pICMSUFDest)', 'pICMSUFDest');
        pctExtra('p_fcp_uf_dest', 'o percentual do FCP da UF de destino (pFCPUFDest)', 'pFCPUFDest');
        if (t(b.p_icms_inter) !== '') {
            const num = numeroAliq(b.p_icms_inter);
            const aceitos = G.opcoes('p_icms_inter').map(o => String(Number(o.v)));
            if (!aceitos.some(a => Number(a) === num)) add('formato', pre + '.p_icms_inter', msg('a alíquota interestadual (pICMSInter) deve ser ' + aceitos.join(', ').replace(/, (\d+)$/, ' ou $1') + '.'));
        }
        if (t(b.difal_base) !== '' && !['unica', 'dupla'].includes(t(b.difal_base))) add('formato', pre + '.difal_base', msg('a base de cálculo do DIFAL deve ser única ou dupla.'));
        (b.gcred || []).forEach((g, k) => {
            const cd = t(g.codigo), pc = t(g.p);
            if (cd === '' && pc === '') return;
            const cam = pre + '.gcred.' + k;
            if (cd === '') add('conjunto_incompleto', cam, msg('o percentual do crédito presumido (pCredPresumido) exige o código do crédito presumido (cCredPresumido); preencha os dois ou deixe os dois em branco.'));
            else if (cd.length !== 8 && cd.length !== 10) add('formato', cam, msg('o código do crédito presumido (cCredPresumido) deve ter 8 ou 10 caracteres.'));
            if (pc === '') { if (cd !== '') add('conjunto_incompleto', cam, msg('o código do crédito presumido (cCredPresumido) exige o percentual do crédito presumido (pCredPresumido); preencha os dois ou deixe os dois em branco.')); }
            else { const num = numeroAliq(pc); if (Number.isNaN(num) || num > 100) add('formato', cam, msg('o percentual do crédito presumido (pCredPresumido) deve ser um número de 0 a 100.')); }
        });
    }

    // valores do tpCredPresIBSZFM, lidos do mapa do XSD (nunca escritos a mao)
    function TP_CRED_PRES_ZFM() {
        const g = NG();
        const a = g && g.arvore('IBSCBS');
        const achar = n => { if (n.tag === 'tpCredPresIBSZFM') return n; for (const f of n.filhos || []) { const r = achar(f); if (r) return r; } return null; };
        const n = a && achar(a);
        return n && n.enum ? n.enum.slice() : [];
    }

    // IBS/CBS do produto (spec 2b, decisoes 17-26): o CST e o cClassTrib dizem quais grupos existem (gruposIbs); o resto e do contador
    const pctIbs = v => { const s = t(v).replace(',', '.'); return /^\d{1,3}(\.\d{1,4})?$/.test(s) && Number(s) <= 100; };
    // Imposto Seletivo (3c4): CST e cClassTrib do IS vao juntos, so formato (nao ha tabela oficial no sistema)
    function validarIs(i, add) {
        const cs = t(i.cst_is), cc = t(i.cclasstrib_is);
        if (cs === '' && cc === '') return;
        if (cs === '' || cc === '') { add('conjunto_incompleto', cs === '' ? 'cst_is' : 'cclasstrib_is', 'Imposto Seletivo: informe o CST e o cClassTrib do IS juntos'); return; }
        if (!/^\d{3}$/.test(cs)) add('formato', 'cst_is', 'Imposto Seletivo: o CST do IS deve ter 3 dígitos.');
        if (!/^\d{6}$/.test(cc)) add('formato', 'cclasstrib_is', 'Imposto Seletivo: o cClassTrib do IS deve ter 6 dígitos.');
    }
    function validarIbs(i, regime, c, add, vc) {
        const b = i.ibscbs, cp = b.cred_pres;
        const ic = b.cst, cc = b.cclasstrib;
        const P = 'IBS/CBS: ';
        const normal = t(regime) === 'normal';
        const okIc = /^\d{3}$/.test(ic), okCc = /^\d{6}$/.test(cc);
        if (normal && (ic === '' || cc === '')) add('campo_obrigatorio', ic === '' ? 'ibscbs.cst' : 'ibscbs.cclasstrib', P + 'informe o CST e o cClassTrib (obrigatórios no Regime Normal).');
        else if (ic !== '' || cc !== '') {
            if (!okIc) add(ic === '' ? 'conjunto_incompleto' : 'formato', 'ibscbs.cst', 'CST do IBS/CBS deve ter 3 dígitos (preencha os dois campos ou nenhum).');
            if (!okCc) add(cc === '' ? 'conjunto_incompleto' : 'formato', 'ibscbs.cclasstrib', 'cClassTrib deve ter 6 dígitos (preencha os dois campos ou nenhum).');
        }
        // sem o par valido nada mais se confere (so o formato dos percentuais)
        let par = false;
        if (okIc && okCc) {
            const mIc = vc('cst_ibscbs', ic, 'ibscbs.cst', 'CST do IBS/CBS');
            const mCc = vc('cclasstrib', cc, 'ibscbs.cclasstrib', 'cClassTrib');
            if (!mIc && !mCc) {
                const ct = c.obter('cclasstrib', cc);
                if (ct && t(ct.cst) !== ic) add('cst_cclasstrib_incompativel', 'ibscbs.cclasstrib', 'cClassTrib ' + cc + ' não pertence ao CST ' + ic + '.');
                else if (ct && !c.indAtivo(ct.ind_nfe)) add('cclasstrib_fora_da_nfe', 'ibscbs.cclasstrib', 'cClassTrib ' + cc + ' não pode ser usado na NF-e.');
                else par = true;
            }
        }
        const pct = (campo, valor, frase) => { if (valor !== '' && !pctIbs(valor)) add('formato', campo, P + frase + ' deve ser um número de 0 a 100, com até 4 casas.'); };
        const ALIQ = [['p_ibs_uf', 'a alíquota do IBS UF (pIBSUF)'], ['p_ibs_mun', 'a alíquota do IBS municipal (pIBSMun)'], ['p_cbs', 'a alíquota da CBS (pCBS)']];
        const DIF = [['p_dif_ibs_uf', 'do IBS UF'], ['p_dif_ibs_mun', 'do IBS municipal'], ['p_dif_cbs', 'da CBS']];
        ALIQ.forEach(([k, fr]) => pct('ibscbs.' + k, b[k], fr));
        DIF.forEach(([k, fr]) => pct('ibscbs.' + k, b[k], 'o percentual do diferimento ' + fr + ' (pDif)'));
        pct('ibscbs.cred_pres.p_ibs', cp.p_ibs, 'o percentual do crédito presumido do IBS (pCredPres)');
        pct('ibscbs.cred_pres.p_cbs', cp.p_cbs, 'o percentual do crédito presumido da CBS (pCredPres)');
        if (!par) return;

        const G = gruposIbs(ic, cc);
        // classificacao do credito presumido da ZFM (tpCredPresIBSZFM): so o CST com o grupo, e o contador escolhe
        if (G.credPresZfm) {
            if (b.zfm_tp === '') add('campo_obrigatorio', 'ibscbs.zfm_tp', P + 'informe a classificação do crédito presumido da ZFM (tpCredPresIBSZFM: 0, 1, 2, 3 ou 4).');
            else if (!TP_CRED_PRES_ZFM().includes(b.zfm_tp)) add('formato', 'ibscbs.zfm_tp', P + 'a classificação do crédito presumido da ZFM (tpCredPresIBSZFM) deve ser 0, 1, 2, 3 ou 4.');
        } else if (b.zfm_tp !== '') add('formato', 'ibscbs.zfm_tp', P + 'o CST ' + ic + ' não tem crédito presumido da ZFM; apague a classificação (tpCredPresIBSZFM).');
        if (G.naoGerado) { add('formato', 'ibscbs.cst', msgNaoGerado(ic, cc)); return; }
        if (!G.gIBSCBS) {
            if (ALIQ.some(([k]) => b[k] !== '')) add('formato', 'ibscbs.p_cbs', P + 'o CST ' + ic + ' não tem alíquota própria; apague as alíquotas do produto.');
        }
        // diferimento
        if (G.gDif) DIF.forEach(([k, fr]) => { if (b[k] === '') add('campo_obrigatorio', 'ibscbs.' + k, P + 'informe o percentual do diferimento ' + fr + ' (pDif).'); });
        else if (DIF.some(([k]) => b[k] !== '')) add('formato', 'ibscbs.p_dif_cbs', P + 'o CST ' + ic + ' não tem diferimento; apague o percentual do diferimento.');
        // tributacao regular
        if (G.tribRegular) {
            const rc = b.reg_cst, rcc = b.reg_cclasstrib;
            if (rc === '') add('campo_obrigatorio', 'ibscbs.reg_cst', P + 'informe o CST da tributação regular (CSTReg).');
            else if (!/^\d{3}$/.test(rc)) add('formato', 'ibscbs.reg_cst', P + 'o CST da tributação regular (CSTReg) deve ter 3 dígitos.');
            else if (!vc('cst_ibscbs', rc, 'ibscbs.reg_cst', 'CST da tributação regular')) {
                const reg = c.obter('cst_ibscbs', rc);
                if (!reg || ind(reg.ind_gIBSCBS) !== '1') add('formato', 'ibscbs.reg_cst', P + 'o CST regular precisa ter o grupo gIBSCBS.');
            }
            if (rcc === '') add('campo_obrigatorio', 'ibscbs.reg_cclasstrib', P + 'informe o cClassTrib da tributação regular (cClassTribReg).');
            else if (!/^\d{6}$/.test(rcc)) add('formato', 'ibscbs.reg_cclasstrib', P + 'o cClassTrib da tributação regular (cClassTribReg) deve ter 6 dígitos.');
            else if (!vc('cclasstrib', rcc, 'ibscbs.reg_cclasstrib', 'cClassTrib da tributação regular') && /^\d{3}$/.test(rc)) {
                const ct = c.obter('cclasstrib', rcc);
                if (ct && t(ct.cst) !== rc) add('cst_cclasstrib_incompativel', 'ibscbs.reg_cclasstrib', 'cClassTrib ' + rcc + ' não pertence ao CST ' + rc + '.');
                else if (ct && !c.indAtivo(ct.ind_nfe)) add('cclasstrib_fora_da_nfe', 'ibscbs.reg_cclasstrib', 'cClassTrib ' + rcc + ' não pode ser usado na NF-e.');
            }
        } else if (b.reg_cst !== '' || b.reg_cclasstrib !== '') add('formato', 'ibscbs.reg_cst', P + 'o cClassTrib ' + cc + ' não tem tributação regular; apague o CST e o cClassTrib da tributação regular.');
        // credito presumido
        if (G.credPres) {
            if (cp.cod === '') add('campo_obrigatorio', 'ibscbs.cred_pres.cod', P + 'escolha o código do crédito presumido (cCredPres).');
            else if (!vc('ccredpres', cp.cod, 'ibscbs.cred_pres.cod', 'Crédito presumido')) {
                const r = c.obter('ccredpres', cp.cod);
                if (r && !c.indAtivo(r.ind_nfe)) add('cclasstrib_fora_da_nfe', 'ibscbs.cred_pres.cod', 'Crédito presumido ' + cp.cod + ' não pode ser usado na NF-e.');
                else if (r) {
                    [['p_ibs', 'ind_gIBSCredPres', 'IBS'], ['p_cbs', 'ind_gCBSCredPres', 'CBS']].forEach(([k, ik, nome]) => {
                        const tem = ind(r[ik]) === '1';
                        if (tem && cp[k] === '') add('campo_obrigatorio', 'ibscbs.cred_pres.' + k, P + 'informe o percentual do crédito presumido do ' + nome + ' (pCredPres).');
                        else if (!tem && cp[k] !== '') add('formato', 'ibscbs.cred_pres.' + k, P + 'o crédito presumido ' + cp.cod + ' não tem ' + nome + '; apague o percentual do ' + nome + '.');
                    });
                    const exige = ind(r.ind_dec_pag) === '1';
                    if (exige && !cp.dec_pag) add('campo_obrigatorio', 'ibscbs.cred_pres.dec_pag', P + 'marque a declaração do crédito presumido (xDecPag).');
                    else if (!exige && cp.dec_pag) add('formato', 'ibscbs.cred_pres.dec_pag', P + 'o crédito presumido ' + cp.cod + ' não tem declaração; desmarque a declaração (xDecPag).');
                }
            }
        } else if (cp.cod !== '' || cp.p_ibs !== '' || cp.p_cbs !== '' || cp.cond_sus || cp.dec_pag) add('formato', 'ibscbs.cred_pres.cod', P + 'o cClassTrib ' + cc + ' não tem crédito presumido; apague o crédito presumido.');
        // doacao
        if (b.ind_doacao && G.doacao === '0') add('formato', 'ibscbs.ind_doacao', P + 'o cClassTrib ' + cc + ' não permite marcar a doação (indDoacao).');
    }

    // detalhe estruturado das pendencias proprias do item (sem a regra de "usar a classificacao de")
    function detalheProprio(i, estado, regime, op) {
        const faltam = tabelasFaltando(tabelasDoItem(i, regime));
        if (faltam.length) return faltam.map(m => ({ codigo: 'tabela_ausente', campo: '', mensagem: m }));
        const c = TC();
        const G = NG();
        const data = op && op.data ? op.data : undefined;
        const p = [];
        const add = (codigo, campo, mensagem) => p.push({ codigo, campo, mensagem });
        // confere um codigo de tabela; devolve true se achou problema
        const vc = (nome, cod, campo, rotulo) => {
            const m = c.validarCodigo(nome, cod, { campo: rotulo, data });
            if (!m) return false;
            add(c.obter(nome, cod) ? 'codigo_fora_de_vigencia' : 'codigo_inexistente', campo, m);
            return true;
        };
        const d = t(i.descricao);
        if (d.length < 1 || d.length > 120) add('formato', 'descricao', 'Descrição na nota deve ter de 1 a 120 caracteres.');
        if (t(i.unidade).length < 1 || t(i.unidade).length > 6) add('formato', 'unidade', 'Unidade comercial deve ter de 1 a 6 caracteres.');
        if (t(i.unidade_trib).length > 6) add('formato', 'unidade_trib', 'Unidade tributável deve ter no máximo 6 caracteres.');
        if (!/^\d{8}$/.test(t(i.ncm))) add('formato', 'ncm', 'NCM deve ter 8 dígitos.');
        else vc('ncm', i.ncm, 'ncm', 'NCM');
        if (t(i.cest) !== '') {
            if (!/^\d{7}$/.test(t(i.cest))) add('formato', 'cest', 'CEST deve ter 7 dígitos (ou ficar vazio).');
            else vc('cest', i.cest, 'cest', 'CEST');
        }
        if (t(i.origem) === '') add('campo_obrigatorio', 'origem', 'Escolha a origem da mercadoria.');
        else vc('origem', i.origem, 'origem', 'Origem da mercadoria');
        [['cfop_interno', '5', 'CFOP dentro do estado'], ['cfop_externo', '6', 'CFOP fora do estado']].forEach(([k, ini, rot]) => {
            if (!new RegExp('^' + ini + '\\d{3}$').test(t(i[k]))) add('formato', k, rot + ' deve ter 4 dígitos e começar com ' + ini + '.');
            else vc('cfop', i[k], k, rot);
        });

        // det/prod: unidade tributavel, GTIN, NVE, EX TIPI, escala relevante
        const ut = t(i.unidade_trib), un = t(i.unidade);
        if (t(i.fator_trib) !== '') {
            const f = numeroAliq(i.fator_trib);
            if (Number.isNaN(f) || f <= 0) add('fator_trib', 'fator_trib', 'O fator de conversão da unidade tributável deve ser um número maior que 0.');
        } else if (ut !== '' && ut !== un) {
            add('fator_trib', 'fator_trib', 'Informe o fator de conversão da unidade tributável (quantas ' + ut + ' há em 1 ' + un + ').');
        }
        [['gtin', 'GTIN'], ['gtin_trib', 'GTIN da unidade tributável']].forEach(([k, rot]) => {
            if (t(i[k]) !== '' && !/^(\d{8}|\d{12,14})$/.test(t(i[k]))) add('formato', k, rot + ' deve ter 8, 12, 13 ou 14 dígitos.');
        });
        if (t(i.cbarra) !== '' && (t(i.cbarra).length < 3 || t(i.cbarra).length > 30)) add('formato', 'cbarra', 'Código de barras próprio deve ter de 3 a 30 caracteres.');
        i.nve.forEach((v, k) => { if (!/^[A-Z]{2}\d{4}$/.test(v)) add('formato', 'nve.' + k, 'NVE ' + v + ' deve ter 2 letras maiúsculas e 4 números (ex.: AA0001).'); });
        if (t(i.extipi) !== '' && !/^\d{2,3}$/.test(t(i.extipi))) add('formato', 'extipi', 'EX da TIPI deve ter 2 ou 3 dígitos.');
        if (t(i.ind_escala) !== '' && !['S', 'N'].includes(t(i.ind_escala))) add('formato', 'ind_escala', 'Indicador de escala relevante deve ser S ou N.');
        if (t(i.cnpj_fab) !== '' && !CC.valido(i.cnpj_fab)) add('formato', 'cnpj_fab', 'CNPJ do fabricante inválido: deve ter 14 caracteres (letras e números) e o final (verificador) correto.');
        if ((t(i.ind_escala) !== '' || t(i.cnpj_fab) !== '') && t(i.cest) === '') add('campo_obrigatorio', 'cest', 'CEST: informe o CEST para usar indicador de escala e CNPJ do fabricante.');
        if (t(i.inf_ad_prod).length > 500) add('formato', 'inf_ad_prod', 'Informações adicionais do produto devem ter no máximo 500 caracteres.');

        // ICMS (interno, interestadual e por UF)
        const tab = tabelaIcms(regime);
        if (!tab) add('regime', 'icms.cod', MSG_REGIME);
        else blocosDoItem(i).forEach(bl => validarBlocoIcms(add, c, data, tab, bl));

        // IPI
        if (i.ipi && i.ipi.usa) {
            const ip = i.ipi;
            const cst = t(ip.cst);
            const trib = G.nos('IPITrib')[0];
            if (cst === '') add('campo_obrigatorio', 'ipi.cst', 'Escolha o CST do IPI.');
            else if (!vc('cst_ipi', cst, 'ipi.cst', 'CST do IPI') && trib && trib.enum.includes(cst)) {
                const tipo = ipiTipo(ip);
                if (tipo === '') add('campo_obrigatorio', 'ipi.tipo', 'IPI: escolha se o IPI é por alíquota ou por unidade (tipo).');
                else if (tipo !== 'aliq' && tipo !== 'unid') add('formato', 'ipi.tipo', 'IPI: o tipo deve ser alíquota ou unidade.');
                else if (tipo === 'aliq') {
                    if (t(ip.aliq) === '') add('campo_obrigatorio', 'ipi.aliq', 'IPI: informe o percentual do IPI (pIPI).');
                    else if (!porcento(ip.aliq)) add('formato', 'ipi.aliq', 'IPI: o percentual do IPI (pIPI) deve ser um número de 0 a 100.');
                } else if (t(ip.v_unid) === '') add('campo_obrigatorio', 'ipi.v_unid', 'IPI: informe o valor do IPI por unidade (vUnid).');
                else if (Number.isNaN(numeroAliq(ip.v_unid))) add('formato', 'ipi.v_unid', 'IPI: o valor do IPI por unidade (vUnid) deve ser um valor em reais, zero ou maior.');
            }
            if (!/^\d{3}$/.test(t(ip.enq))) add('formato', 'ipi.enq', 'Código de enquadramento do IPI deve ter 3 dígitos.');
            if (t(ip.c_selo).length > 60) add('formato', 'ipi.c_selo', 'IPI: o código do selo de controle (cSelo) deve ter no máximo 60 caracteres.');
            if (t(ip.q_selo) !== '' && !/^\d{1,12}$/.test(t(ip.q_selo))) add('formato', 'ipi.q_selo', 'IPI: a quantidade de selo de controle (qSelo) deve ter de 1 a 12 dígitos.');
            if (t(ip.cnpj_prod) !== '' && !CC.valido(ip.cnpj_prod)) add('formato', 'ipi.cnpj_prod', 'IPI: o CNPJ do produtor (CNPJProd) é inválido: deve ter 14 caracteres (letras e números) e o final (verificador) correto.');
        }

        // PIS e COFINS: 01/02 usam a aliquota, 03 o valor por unidade; os CST de Outr (49 a 99) exigem `tipo`
        [['PIS', 'pis', i.pis], ['COFINS', 'cofins', i.cofins]].forEach(([nome, chave, bl]) => {
            const cs = t(bl.cst);
            if (cs === '') { add('campo_obrigatorio', chave + '.cst', 'Escolha o CST do ' + nome + '.'); return; }
            if (vc('cst_pis_cofins', cs, chave + '.cst', 'CST do ' + nome)) return;
            const enumDe = g => { const n = G.nos(nome + g)[0]; return n && n.enum ? n.enum : []; };
            let ramo = null;
            if (enumDe('Aliq').includes(cs)) ramo = 'aliq';
            else if (enumDe('Qtde').includes(cs)) ramo = 'qtde';
            else if (enumDe('Outr').includes(cs)) {
                const tp = t(bl.tipo);
                if (tp === '') add('campo_obrigatorio', chave + '.tipo', nome + ': escolha alíquota ou valor por unidade (tipo).');
                else if (tp !== 'aliq' && tp !== 'qtde') add('formato', chave + '.tipo', nome + ': o tipo deve ser alíquota ou valor por unidade.');
                else ramo = tp;
            }
            const pPct = 'p' + nome;
            if (ramo === 'aliq') {
                if (t(bl.aliq) === '') add('campo_obrigatorio', chave + '.aliq', nome + ': informe o percentual de ' + nome + ' (' + pPct + ').');
                else if (!porcento(bl.aliq)) add('formato', chave + '.aliq', nome + ': o percentual de ' + nome + ' (' + pPct + ') deve ser um número de 0 a 100.');
            } else if (ramo === 'qtde') {
                if (t(bl.v_aliq_prod) === '') add('campo_obrigatorio', chave + '.v_aliq_prod', nome + ': informe o valor do ' + nome + ' em R$ por unidade (vAliqProd).');
                else if (Number.isNaN(numeroAliq(bl.v_aliq_prod))) add('formato', chave + '.v_aliq_prod', nome + ': o valor do ' + nome + ' em R$ por unidade (vAliqProd) deve ser um valor em reais, zero ou maior.');
            }
            if (bl.st && bl.st.usa) {
                const st = bl.st, sec = nome + ' ST';
                if (t(st.tipo) === '') add('campo_obrigatorio', chave + '.st.tipo', sec + ': escolha alíquota ou valor por unidade (tipo).');
                else if (t(st.tipo) !== 'aliq' && t(st.tipo) !== 'qtde') add('formato', chave + '.st.tipo', sec + ': o tipo deve ser alíquota ou valor por unidade.');
                else if (t(st.tipo) === 'aliq') {
                    if (t(st.aliq) === '') add('campo_obrigatorio', chave + '.st.aliq', sec + ': informe o percentual de ' + nome + ' (' + pPct + ').');
                    else if (!porcento(st.aliq)) add('formato', chave + '.st.aliq', sec + ': o percentual de ' + nome + ' (' + pPct + ') deve ser um número de 0 a 100.');
                } else if (t(st.v_aliq_prod) === '') add('campo_obrigatorio', chave + '.st.v_aliq_prod', sec + ': informe o valor do ' + nome + ' em R$ por unidade (vAliqProd).');
                else if (Number.isNaN(numeroAliq(st.v_aliq_prod))) add('formato', chave + '.st.v_aliq_prod', sec + ': o valor do ' + nome + ' em R$ por unidade (vAliqProd) deve ser um valor em reais, zero ou maior.');
                if (t(st.ind_soma) !== '' && !['0', '1'].includes(t(st.ind_soma))) add('formato', chave + '.st.ind_soma', sec + ': o indicador de soma do ' + nome + ' ST deve ser 0 ou 1.');
            }
        });

        validarIbs(i, regime, c, add, vc);
        validarIs(i, add);

        // cAtivSN: o Simples Nacional (CRT 1 e 2) informa a atividade em cada item (NT 2026.005)
        if ((t(regime) === 'simples' || t(regime) === 'simples_excesso') && !naTabela(CATIV_SN, t(i.cativ_sn))) add('campo_obrigatorio', 'cativ_sn', 'Escolha o código de atividade do Simples Nacional (cAtivSN).');
        else if (t(i.cativ_sn) !== '' && !naTabela(CATIV_SN, t(i.cativ_sn))) add('formato', 'cativ_sn', 'O código de atividade do Simples Nacional não está na tabela oficial.');

        // material do avulso
        if (t(i.material_id) !== '') {
            const lst = estado && Array.isArray(estado.itens) ? estado.itens : [];
            if (lst.some(o => o && o.id !== i.id && o.tipo === 'avulso' && t(o.material_id) === t(i.material_id))) add('material', 'material_id', MSG_MATERIAL);
        }
        return p;
    }

    // pendencias com codigo estruturado: { codigo, campo, mensagem }
    function pendenciasDetalhe(item, estado, regime, op) {
        const i = normalizarItem(item);
        if (i.usa_produto !== '') {
            const v = mensagem => [{ codigo: 'vinculo', campo: 'usa_produto', mensagem }];
            if (i.usa_produto === i.id) return v('A persiana não pode usar a própria classificação.');
            const alvo = achar(estado, i.usa_produto);
            if (!alvo) return v('O produto escolhido em "Usar a classificação de" não existe mais.');
            if (t(alvo.usa_produto) !== '') return v('O produto escolhido em "Usar a classificação de" também usa a classificação de outro produto.');
            return [];
        }
        return detalheProprio(i, estado, regime, op);
    }
    function pendencias(item, estado, regime, op) {
        return pendenciasDetalhe(item, estado, regime, op).map(x => x.mensagem);
    }

    // valor de um campo legado lido do modelo em blocos
    function valorLegado(i, k) {
        switch (k) {
            case 'icms_cod': return i.icms.cod;
            case 'icms_aliq': return i.icms.p_icms;
            case 'icms_red_bc': return i.icms.p_red_bc;
            case 'cred_sn': return i.icms.p_cred_sn;
            case 'pis_cst': return i.pis.cst;
            case 'pis_aliq': return i.pis.cst === '03' ? i.pis.v_aliq_prod : i.pis.aliq;
            case 'cofins_cst': return i.cofins.cst;
            case 'cofins_aliq': return i.cofins.cst === '03' ? i.cofins.v_aliq_prod : i.cofins.aliq;
            case 'ibscbs_cst': return i.ibscbs.cst;
            case 'cclasstrib': return i.ibscbs.cclasstrib;
            default: return k.startsWith('ipi.') ? i.ipi[k.slice(4)] : i[k];
        }
    }
    // linhas dos campos novos: so valor preenchido (booleano so quando true)
    function linhasNovas(i) {
        const out = [];
        const add = (nome, v) => {
            if (v === true) out.push(nome + '=true');
            else if (typeof v === 'string' && v !== '') out.push(nome + '=' + v);
        };
        CAMPOS_ITEM_NOVOS.forEach(k => { if (k === 'nve') { if (i.nve.length) out.push('nve=' + i.nve.join(',')); } else add(k, i[k]); });
        const bloco = (pref, b, legado) => {
            camposDoBlocoTexto().forEach(k => { if (!(legado && BLOCO_LEGADO.includes(k))) add(pref + '.' + k, b[k]); });
            BLOCO_BOOL.forEach(k => add(pref + '.' + k, b[k]));
            if (b.gcred.length) out.push(pref + '.gcred=' + b.gcred.map(g => g.codigo + ':' + g.p).join(','));
        };
        bloco('icms', i.icms, true);
        bloco('icms_inter', i.icms_inter, false);
        if (blocoUsado(i.icms_exterior)) bloco('icms_exterior', i.icms_exterior, false);   // so entra preenchido: produto conferido sem o bloco nao perde a conferencia
        Object.keys(i.icms_uf).sort().forEach(uf => bloco('icms_uf.' + uf, i.icms_uf[uf], false));
        IPI_NOVOS.forEach(k => add('ipi.' + k, i.ipi[k]));
        [['pis', i.pis], ['cofins', i.cofins]].forEach(([n, b]) => {
            PISCOF_NOVOS.forEach(k => { const v = k.startsWith('st.') ? b.st[k.slice(3)] : b[k]; add(n + '.' + k, v); });
            // o valor que a assinatura antiga ignora (CST 03 usa v_aliq_prod; os demais, aliq)
            add(n + (b.cst === '03' ? '.aliq' : '.v_aliq_prod'), b.cst === '03' ? b.aliq : b.v_aliq_prod);
        });
        // IBS/CBS: cst e cclasstrib ja estao nas chaves legadas; so os campos novos
        IBS_PERC.forEach(k => add('ibscbs.' + k, i.ibscbs[k]));
        add('ibscbs.ind_doacao', i.ibscbs.ind_doacao);
        add('ibscbs.zfm_tp', i.ibscbs.zfm_tp);
        ['cod', 'p_ibs', 'p_cbs', 'cond_sus', 'dec_pag'].forEach(k => add('ibscbs.cred_pres.' + k, i.ibscbs.cred_pres[k]));
        return out;
    }
    function assinatura(item) {
        const i = normalizarItem(item);
        return CAMPOS_ASSINATURA.map(k => k + '=' + String(valorLegado(i, k))).concat(linhasNovas(i)).join('|');
    }

    // O regime exige cAtivSN no item (Simples e Simples com excesso de sublimite)?
    const exigeCativSn = regime => t(regime) === 'simples' || t(regime) === 'simples_excesso';
    // O produto esta bloqueado so (ou tambem) porque falta o cAtivSN: sem o codigo, ou conferido ANTES do campo existir (a conferencia nao o cobre).
    function faltaCativSn(item, estado, regime, op) {
        if (!exigeCativSn(regime)) return false;
        const i = normalizarItem(item);
        if (i.usa_produto !== '') return faltaCativSn(achar(estado, i.usa_produto), estado, regime, op);
        if (!naTabela(CATIV_SN, t(i.cativ_sn))) return true;
        return !!(i.conferido && situacao(i, estado, regime, op) === 'falta_conferir' && i.conferido.assinatura === assinatura(Object.assign({}, i, { cativ_sn: '' })));
    }
    const MSG_FALTA_CATIV = 'falta o código de atividade do Simples (cAtivSN). Preencha em Configurar NF-e > Produtos fiscais e confira de novo.';

    function situacao(item, estado, regime, op) {
        const i = normalizarItem(item);
        if (pendencias(i, estado, regime, op).length) return 'pendente';
        if (i.usa_produto !== '') return situacao(achar(estado, i.usa_produto), estado, regime, op);
        return i.conferido && i.conferido.assinatura === assinatura(i) ? 'conferido' : 'falta_conferir';
    }

    function conferir(item, usuario, agora, estado, regime, op) {
        const i = normalizarItem(item);
        if (estado !== undefined && regime !== undefined && pendencias(i, estado, regime, op).length) {
            throw new Error('Há pendências no produto fiscal; não é possível conferir.');
        }
        i.conferido = { por: t(usuario), em: (agora instanceof Date ? agora : new Date(agora)).toISOString(), assinatura: assinatura(i) };
        return i;
    }

    function salvarItem(estado, item) {
        const e = normalizarEstado(estado);
        const i = normalizarItem(item);
        const pos = e.itens.findIndex(o => o.id === i.id);
        if (pos >= 0) e.itens[pos] = i; else e.itens.push(i);
        return e;
    }

    function novoAvulso(estado, nome) {
        const e = normalizarEstado(estado);
        const maior = e.itens.reduce((m, i) => {
            const mt = /^av:(\d+)$/.exec(i.id);
            return mt ? Math.max(m, Number(mt[1])) : m;
        }, 0);
        return normalizarItem({ id: 'av:' + (maior + 1), tipo: 'avulso', nome: t(nome), descricao: t(nome) });
    }

    function excluir(estado, id) {
        const e = normalizarEstado(estado);
        if (!/^av:/.test(t(id))) return e;
        e.itens = e.itens.filter(i => i.id !== id).map(i => i.usa_produto === id ? Object.assign({}, i, { usa_produto: '' }) : i);
        return e;
    }

    function ordenar(itens) {
        const lst = Array.isArray(itens) ? itens : [];
        const porNome = (a, b) => t(a.nome).localeCompare(t(b.nome), 'pt-BR');
        const grupo = id => id === 'cortina' ? 0 : /^pers:/.test(id) ? 1 : 2;
        return lst.slice().sort((a, b) => grupo(a.id) - grupo(b.id) || porNome(a, b));
    }

    function produtoDoAmbiente(estado, ambiente) {
        const a = ambiente && typeof ambiente === 'object' ? ambiente : {};
        if (a.produto_tipo !== 'persiana') return achar(estado, 'cortina');
        const chave = chaveModelo(a.persiana && a.persiana.modelo);
        const it = chave ? achar(estado, 'pers:' + chave) : null;
        if (!it) return null;
        if (t(it.usa_produto) !== '') return achar(estado, it.usa_produto);
        return it;
    }
    function produtoDoMaterial(estado, materialId) {
        const m = t(materialId);
        if (m === '') return null;
        const lst = estado && Array.isArray(estado.itens) ? estado.itens : [];
        return lst.find(i => i && i.tipo === 'avulso' && t(i.material_id) === m) || null;
    }

    function resumo(estado, regime, op) {
        const lst = estado && Array.isArray(estado.itens) ? estado.itens : [];
        const r = { total: lst.length, pendentes: 0, falta_conferir: 0, conferidos: 0 };
        lst.forEach(i => {
            const s = situacao(i, estado, regime, op);
            if (s === 'pendente') r.pendentes++; else if (s === 'falta_conferir') r.falta_conferir++; else r.conferidos++;
        });
        return r;
    }

    const CODIGOS_TABELA = ['codigo_inexistente', 'codigo_fora_de_vigencia', 'cst_cclasstrib_incompativel', 'cclasstrib_fora_da_nfe'];
    const api = { gruposIbs, msgNaoGerado, TP_CRED_PRES_ZFM, CODIGOS_TABELA, ipiTipo, pendenciasDetalhe, exigeCativSn, faltaCativSn, MSG_FALTA_CATIV, CATIV_SN, tabelasDoRegime, tabelasFaltando, tabelasDoItem, blocosDoItem, chaveModelo, nomeModelo, modelosDasPersianas, normalizarItem, normalizarEstado,
        sincronizar, tabelaIcms, blocoVazio, pendencias, assinatura, situacao, conferir, salvarItem, novoAvulso, excluir, ordenar,
        produtoDoAmbiente, produtoDoMaterial, resumo };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.ProdutosFiscaisCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
