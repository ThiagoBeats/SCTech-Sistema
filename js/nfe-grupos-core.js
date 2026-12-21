'use strict';
// Nucleo do mapa de grupos de imposto da NF-e (parte 2a): embrulha o mapa gerado do XSD oficial (nfe-grupos-xsd.js),
// escolhe o grupo pelo CST/CSOSN, lista os campos que o formulario do produto mostra e formata os valores do XML.
// So funcoes puras — sem DOM, sem db, sem rede. Nenhum codigo, aliquota ou base vem preenchido.
(function (raiz, fabrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabrica(raiz);
    else raiz.NfeGruposCore = fabrica(raiz);
})(typeof self !== 'undefined' ? self : this, function (raiz) {

    const noNode = typeof module === 'object' && module.exports && typeof require === 'function';
    // dependencias resolvidas na hora do uso: em Node por require; no navegador, dos scripts carregados antes
    const XSD = () => (noNode ? require('./nfe-grupos-xsd.js') : raiz.NfeGruposXsd);
    const TC = () => (noNode ? require('./tabelas-fiscais-core.js') : raiz.TabelasFiscaisCore);
    const t = v => String(v == null ? '' : v).trim();

    // ---------- grupos ----------
    function nos(grupo) {
        const g = XSD().grupos[grupo];
        return g ? g.nos : [];
    }
    function tagsDoGrupo(grupo) { return nos(grupo).map(n => n.tag); }
    // { id: [tags] } — as tags de cada conjunto "tudo ou nada", incluindo as dos conjuntos internos
    function conjuntos(grupo) {
        const r = {};
        for (const n of nos(grupo)) for (const id of n.conj) (r[id] = r[id] || []).push(n.tag);
        return r;
    }

    // CST/CSOSN -> grupo. `especial` escolhe o grupo alternativo da tabela oficial: 'part' (ICMSPart) ou 'st_repasse' (ICMSST).
    function grupoDoCodigo(cod, tabela, especial) {
        const nome = tabela === 'cst' ? 'cst_icms' : tabela === 'csosn' ? 'csosn' : null;
        const tc = TC();
        const item = nome && tc ? tc.obter(nome, cod) : null;
        const grupos = item && item.grupos;
        if (!grupos || !grupos.length) return null;
        const esp = t(especial);
        if (esp === '') return grupos.find(g => g !== 'ICMSPart' && g !== 'ICMSST') || null;
        if (esp === 'part') return grupos.includes('ICMSPart') ? 'ICMSPart' : null;
        if (esp === 'st_repasse') return grupos.includes('ICMSST') ? 'ICMSST' : null;
        return null;
    }

    // ---------- enumeracoes pequenas ----------
    const par = (v, desc) => ({ v, l: desc ? v + ' — ' + desc : v });
    const colador = typeof Intl !== 'undefined' ? new Intl.Collator('en', { numeric: true }) : { compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0) };
    // descricoes vem da tabela oficial pelo codigo; sem lista de codigos, todos os vigentes da tabela (ordem numerica)
    function daTabela(nome, codigos) {
        const tc = TC();
        const lista = codigos || (tc ? tc.buscar(nome, '', { limite: 100000 }).map(i => i.codigo).sort(colador.compare) : []);
        return lista.map(cod => {
            const it = tc && tc.obter(nome, cod);
            return par(cod, it ? it.descricao : '');
        });
    }
    const FIXAS = {
        base_des: [{ v: 'operacao', l: 'Valor da operação' }, { v: 'reduzida', l: 'Parte da base que foi reduzida (operação − vBC)' }],
        formula_des: [{ v: 'fora', l: 'Por fora: base × alíquota' }, { v: 'dentro', l: 'Por dentro: base ÷ (1 − alíquota) × alíquota' }],
        formula_des_st: [{ v: 'fora', l: 'Por fora: base do ST × alíquota' }, { v: 'dentro', l: 'Por dentro: base do ST ÷ (1 − alíquota) × alíquota' }],
        grupo_especial: [{ v: 'part', l: 'Partilha do ICMS (ICMSPart)' }, { v: 'st_repasse', l: 'ST retida em operação interestadual (ICMSST)' }]
    };

    // enumNome: mod_bc | mod_bc_st | mot_des_icms | mot_des_icms_st | ind_deduz_des | p_icms_inter | uf | origem
    //           (+ mot_red_ad_rem, base_des, formula_des, grupo_especial, que o formulario tambem usa).
    // Devolve [{ v, l }]; `grupo` filtra mot_des_icms pelo subconjunto que o XSD aceita no grupo.
    function opcoes(enumNome, grupo) {
        const x = XSD();
        switch (enumNome) {
            case 'mod_bc': case 'mod_bc_st': case 'origem':
                return daTabela(enumNome);
            case 'mot_des_icms':
                return daTabela('mot_des_icms', grupo ? (x.enums.motDesICMS[grupo] || []) : null);
            case 'mot_des_icms_st':
                return daTabela('mot_des_icms', x.enums.motDesICMSST);
            case 'ind_deduz_des':
                return x.enums.indDeduzDeson.map(v => par(v, x.descricoes.indDeduzDeson[v]));
            case 'mot_red_ad_rem':
                return x.enums.motRedAdRem.map(v => par(v, x.descricoes.motRedAdRem[v]));
            case 'p_icms_inter':
                return x.enums.pICMSInter.map(v => ({ v, l: v.replace('.', ',') + '%' }));
            case 'uf': {
                const lista = daTabela('uf');
                // o XSD aceita mais UFs que a tabela do IBGE em UFST (ex.: EX, exterior)
                const no = grupo && nos(grupo).find(n => n.tag === 'UFST');
                if (no && no.enum) for (const v of no.enum) if (!lista.some(o => o.v === v)) lista.push(par(v, v === 'EX' ? 'Exterior' : ''));
                return lista;
            }
            default:
                return (FIXAS[enumNome] || []).map(o => ({ v: o.v, l: o.l }));
        }
    }

    // ---------- campos do bloco de ICMS ----------
    // campo: nome no bloco; tag: tag do XML que o campo preenche (ou a calculada que ele alimenta; '' = escolhe a estrutura);
    // tags: o grupo precisa ter alguma delas para mostrar o campo; semTags: o grupo nao pode ter nenhuma;
    // soGrupos/exceto: restricao por grupo; dependeDe: so aparece quando bloco[campo] esta em valores.
    const SEC = {
        base: 'Base de cálculo e alíquota', fcp: 'Fundo de Combate à Pobreza (FCP)', dif: 'Diferimento', des: 'Desoneração',
        st: 'Substituição tributária (ST)', ret: 'ST retida anteriormente', mono: 'ICMS monofásico', esp: 'Grupo especial'
    };
    function c(campo, rotulo, tag, tipo, secao, extra) {
        return Object.assign({ campo, rotulo, tag, tipo, tags: [tag], secao }, extra || {});
    }
    const CAMPOS_BLOCO = [
        c('mod_bc', 'Modalidade da base de cálculo', 'modBC', 'enum', SEC.base, { enum: 'mod_bc' }),
        c('p_mva', 'Margem de valor agregado do ICMS próprio', 'vBC', 'pct', SEC.base, { dependeDe: { campo: 'mod_bc', valores: ['0'] } }),
        c('v_pauta', 'Valor de pauta ou preço tabelado máximo, por unidade', 'vBC', 'money', SEC.base, { dependeDe: { campo: 'mod_bc', valores: ['1', '2'] } }),
        c('p_red_bc', 'Percentual de redução da base de cálculo', 'pRedBC', 'pct', SEC.base),
        c('p_icms', 'Alíquota do ICMS', 'pICMS', 'pct', SEC.base),
        c('cbenef_rbc', 'Código de benefício fiscal na redução da base de cálculo', 'cBenefRBC', 'texto', SEC.base),
        c('p_cred_sn', 'Alíquota aplicável de cálculo do crédito (Simples Nacional)', 'pCredSN', 'pct', SEC.base),
        c('p_icms_proprio_st', 'Alíquota do ICMS próprio, para deduzir do ST', 'vICMSST', 'pct', SEC.st, { semTags: ['pICMS'] }),
        c('p_fcp', 'Percentual do FCP', 'pFCP', 'pct', SEC.fcp),
        c('p_dif', 'Percentual do diferimento', 'pDif', 'pct', SEC.dif, { exceto: ['ICMS53'] }),
        c('p_fcp_dif', 'Percentual do FCP diferido', 'pFCPDif', 'pct', SEC.dif),
        c('mot_des', 'Motivo da desoneração', 'motDesICMS', 'enum', SEC.des, { enum: 'mot_des_icms' }),
        c('ind_deduz_des', 'A desoneração deduz do valor do item?', 'indDeduzDeson', 'enum', SEC.des, { enum: 'ind_deduz_des' }),
        c('p_des', 'Percentual da desoneração', 'vICMSDeson', 'pct', SEC.des),
        c('base_des', 'Base da desoneração', 'vICMSDeson', 'enum', SEC.des, { enum: 'base_des' }),
        c('formula_des', 'Fórmula da desoneração', 'vICMSDeson', 'enum', SEC.des, { enum: 'formula_des' }),
        c('mod_bc_st', 'Modalidade da base de cálculo do ST', 'modBCST', 'enum', SEC.st, { enum: 'mod_bc_st' }),
        c('p_mva_st', 'Margem de valor agregado do ST', 'pMVAST', 'pct', SEC.st, { dependeDe: { campo: 'mod_bc_st', valores: ['4'] } }),
        c('p_red_bc_st', 'Percentual de redução da base de cálculo do ST', 'pRedBCST', 'pct', SEC.st),
        c('v_pauta_st', 'Valor de pauta ou preço tabelado do ST, por unidade', 'vBCST', 'money', SEC.st, { dependeDe: { campo: 'mod_bc_st', valores: ['0', '1', '2', '3', '5'] } }),
        c('p_icms_st', 'Alíquota do ICMS do ST', 'pICMSST', 'pct', SEC.st),
        c('p_fcp_st', 'Percentual do FCP do ST', 'pFCPST', 'pct', SEC.st),
        c('mot_des_st', 'Motivo da desoneração do ST', 'motDesICMSST', 'enum', SEC.st, { enum: 'mot_des_icms_st' }),
        c('p_des_st', 'Percentual da desoneração do ST', 'vICMSSTDeson', 'pct', SEC.st),
        c('formula_des_st', 'Fórmula da desoneração do ST', 'vICMSSTDeson', 'enum', SEC.st, { enum: 'formula_des_st' }),
        c('v_bc_st_ret_un', 'Valor da base do ST retido anteriormente, por unidade', 'vBCSTRet', 'money', SEC.ret),
        c('p_st', 'Alíquota suportada pelo consumidor final', 'pST', 'pct', SEC.ret),
        c('v_icms_substituto_un', 'Valor do ICMS próprio do substituto, por unidade', 'vICMSSubstituto', 'money', SEC.ret),
        c('v_icms_st_ret_un', 'Valor do ICMS ST retido anteriormente, por unidade', 'vICMSSTRet', 'money', SEC.ret),
        c('p_fcp_st_ret', 'Percentual do FCP retido por substituição tributária', 'pFCPSTRet', 'pct', SEC.ret),
        c('p_red_bc_efet', 'Percentual de redução da base efetiva', 'pRedBCEfet', 'pct', SEC.ret),
        c('p_icms_efet', 'Alíquota do ICMS efetiva', 'pICMSEfet', 'pct', SEC.ret),
        c('ad_rem', 'Alíquota ad rem do ICMS, por unidade', 'adRemICMS', 'money', SEC.mono),
        c('ad_rem_reten', 'Alíquota ad rem do ICMS com retenção, por unidade', 'adRemICMSReten', 'money', SEC.mono),
        c('ad_rem_ret', 'Alíquota ad rem do ICMS retido anteriormente, por unidade', 'adRemICMSRet', 'money', SEC.mono),
        c('p_red_ad_rem', 'Percentual de redução da alíquota ad rem', 'pRedAdRem', 'pct', SEC.mono),
        c('mot_red_ad_rem', 'Motivo da redução da alíquota ad rem', 'motRedAdRem', 'enum', SEC.mono, { enum: 'mot_red_ad_rem' }),
        c('p_dif_mono', 'Percentual do diferimento do ICMS monofásico', 'pDif', 'pct', SEC.mono, { soGrupos: ['ICMS53'] }),
        { campo: 'grupo_especial', rotulo: 'Grupo especial do ICMS', tag: '', tipo: 'enum', enum: 'grupo_especial', tags: [], secao: SEC.esp,
            soGrupos: ['ICMS10', 'ICMS20', 'ICMS90', 'ICMS40', 'ICMS60', 'ICMSPart', 'ICMSST'] },
        c('p_bc_op', 'Percentual da base de cálculo da operação própria', 'pBCOp', 'pct', SEC.esp, { soGrupos: ['ICMSPart'] }),
        c('uf_st', 'UF para qual é devido o ICMS ST', 'UFST', 'uf', SEC.esp, { soGrupos: ['ICMSPart'], enum: 'uf' }),
        c('v_bc_st_dest_un', 'Valor da base do ST da UF de destino, por unidade', 'vBCSTDest', 'money', SEC.esp, { soGrupos: ['ICMSST'] }),
        c('v_icms_st_dest_un', 'Valor do ICMS ST da UF de destino, por unidade', 'vICMSSTDest', 'money', SEC.esp, { soGrupos: ['ICMSST'] })
    ];

    // Campos que o grupo escolhido mostra. Sem `bloco`, lista a estrutura inteira (sem resolver dependeDe);
    // com `bloco`, esconde os campos cujo dependeDe nao esta satisfeito.
    // obrigatorio: tag min 1 fora de conjunto (ou campo cujo dependeDe esta satisfeito); conj: id do conjunto "tudo ou nada"
    // mais interno (os campos de um conjunto sao obrigatorios quando outro do mesmo conjunto esta preenchido); min: da tag no XSD.
    function camposDoBloco(grupo, bloco) {
        const lista = nos(grupo);
        if (!lista.length) return [];
        const tagsG = lista.map(n => n.tag);
        const temBloco = bloco !== undefined && bloco !== null;
        const b = bloco || {};
        const itemCod = temBloco && t(b.cod) !== '' ? (() => {
            const tc = TC();
            return tc && (tc.obter('cst_icms', b.cod) || tc.obter('csosn', b.cod));
        })() : null;
        const saida = [];
        for (const cp of CAMPOS_BLOCO) {
            if (cp.soGrupos && !cp.soGrupos.includes(grupo)) continue;
            if (cp.exceto && cp.exceto.includes(grupo)) continue;
            if (cp.tags.length && !cp.tags.some(x => tagsG.includes(x))) continue;
            if (cp.semTags && cp.semTags.some(x => tagsG.includes(x))) continue;
            if (cp.campo === 'grupo_especial' && itemCod && !(itemCod.grupos && itemCod.grupos.length > 1)) continue;
            let satisfeito = true;
            if (cp.dependeDe) {
                satisfeito = temBloco && cp.dependeDe.valores.includes(t(b[cp.dependeDe.campo]));
                if (temBloco && !satisfeito) continue;
            }
            const no = lista.find(n => n.tag === cp.tag);
            const conj = no && no.conj.length ? no.conj[no.conj.length - 1] : null;
            const obrigatorio = !conj && (cp.dependeDe ? temBloco && satisfeito : !!no && no.min === 1);
            saida.push(Object.assign({}, cp, { obrigatorio, conj, min: no ? no.min : 0 }));
        }
        return saida;
    }

    // ---------- formatador do XML ----------
    // tipo = nome do tipo XSD do No. Dinheiro chega em centavos inteiros; taxa e quantidade em Number.
    // TDec1302RTC (dinheiro do IBS/CBS) chega em reais, 2 casas; TDec_0302_04RTC (percentual do IBS/CBS) em Number, 4 casas.
    // Aceita tambem (valor, tipo): se o 1o argumento nao e texto de tipo e o 2o e, troca.
    function formatar(tipo, valor) {
        if (typeof tipo === 'number' && typeof valor === 'string') { const x = tipo; tipo = valor; valor = x; }
        const nome = String(tipo || '');
        if (/^TDec1302RTC/.test(nome)) return Number(valor).toFixed(2);
        if (/^TDec_0302_04RTC/.test(nome)) return Number(valor).toFixed(4);
        if (/^TDec_1302/.test(nome)) return (Math.round(Number(valor)) / 100).toFixed(2);
        if (/^TDec_0302a04/.test(nome) || /^TDec_1104/.test(nome) || /^TDec_1204/.test(nome)) return Number(valor).toFixed(4);
        if (/^TDec_0302/.test(nome)) return Number(valor).toFixed(2);   // TDec_0302Max100 (pRedAdRem): 2 casas
        return String(valor == null ? '' : valor);
    }

    // ---------- arvores do IBS/CBS (IBSCBS, IBSCBSTot) ----------
    // no = { tag, tipo? (folhas), min, enum?, filhos?, escolha?: { id, ramo, obrig? } }
    function arvore(nome) {
        const a = XSD().arvores && XSD().arvores[nome];
        if (!a) throw new Error('Arvore do XSD desconhecida: ' + nome);
        return a;
    }

    // ---------- o que o bloco usa (predicados unicos: a validacao do produto e o calculo da nota leem os mesmos) ----------
    // campos de entrada do ICMS proprio, do ST e do monofasico: qualquer um preenchido liga o calculo correspondente
    const USA_PROPRIO = ['mod_bc', 'p_mva', 'v_pauta', 'p_icms', 'p_red_bc', 'cbenef_rbc', 'p_fcp', 'p_dif', 'p_fcp_dif'];
    const USA_ST = ['mod_bc_st', 'p_mva_st', 'p_red_bc_st', 'v_pauta_st', 'p_icms_st', 'p_fcp_st', 'p_des_st', 'mot_des_st', 'formula_des_st'];
    const USA_MONO = ['ad_rem', 'p_dif_mono'];
    function usaCampos(grupo, bloco, tagsObrigatorias, campos, ehSempre) {
        const lista = nos(grupo);
        if (!tagsObrigatorias.every(tg => lista.some(n => n.tag === tg))) return false;
        const b = bloco || {};
        if (ehSempre(lista)) return true;
        return campos.some(k => t(b[k]) !== '');
    }
    const sempreTag = (lista, tag) => { const n = lista.find(x => x.tag === tag); return !!n && n.min === 1 && !n.conj.length; };
    // O grupo calcula o ICMS proprio (base, aliquota) neste bloco?
    function usaProprio(grupo, bloco) { return usaCampos(grupo, bloco, ['modBC', 'pICMS'], USA_PROPRIO, l => sempreTag(l, 'modBC')); }
    // O grupo calcula o ST neste bloco?
    function usaST(grupo, bloco) { return usaCampos(grupo, bloco, ['modBCST'], USA_ST, l => sempreTag(l, 'modBCST')); }
    // O grupo calcula o ICMS monofasico proprio (ad rem) neste bloco?
    function usaMono(grupo, bloco) { return usaCampos(grupo, bloco, ['adRemICMS'], USA_MONO, l => { const n = l.find(x => x.tag === 'adRemICMS'); return !!n && n.min === 1; }); }

    return { grupoDoCodigo, nos, tagsDoGrupo, conjuntos, opcoes, CAMPOS_BLOCO, camposDoBloco, formatar, arvore, usaProprio, usaST, usaMono, USA_PROPRIO, USA_ST };
});
