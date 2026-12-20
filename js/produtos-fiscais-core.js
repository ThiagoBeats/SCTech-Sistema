'use strict';
// Nucleo dos produtos fiscais da NF-e (parte 2): tabelas oficiais, normalizacao, pendencias, conferencia.
// So funcoes puras — sem DOM, sem db, sem rede. Autonomo: nao depende de outros nucleos.
// Regra de ouro: nenhum codigo/aliquota vem preenchido; o sistema so confere formato e tabela.
(function (raiz) {

    // tabelas oficiais (TabelasFiscaisCore): em Node vem por require; no navegador, do script tabelas-fiscais-core.js (resolvido na hora do uso)
    const TC = () => (typeof module !== 'undefined' && module.exports && typeof require === 'function' ? require('./tabelas-fiscais-core.js') : raiz.TabelasFiscaisCore);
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
    const ICMS_CRED = ['101', '201'];
    const ICMS_ALIQ = ['00', '10', '20', '51', '70', '90'];
    const ICMS_RED = ['20', '70'];
    const ST_CSOSN = ['201', '202', '203'];
    const ST_CST = ['10', '30', '70'];
    const IPI_ALIQ = ['00', '49', '50', '99'];

    // campos que entram na assinatura (tudo, menos id/tipo/chave/nome/material_id/conferido)
    const CAMPOS_ASSINATURA = ['descricao', 'unidade', 'unidade_trib', 'ncm', 'cest', 'origem', 'cfop_interno', 'cfop_externo', 'icms_cod',
        'icms_aliq', 'icms_red_bc', 'cred_sn', 'ipi.usa', 'ipi.cst', 'ipi.enq', 'ipi.aliq', 'pis_cst', 'pis_aliq', 'cofins_cst', 'cofins_aliq',
        'ibscbs_cst', 'cclasstrib', 'cativ_sn', 'usa_produto'];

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
        const ipi = x.ipi && typeof x.ipi === 'object' ? x.ipi : {};
        const c = x.conferido && typeof x.conferido === 'object' ? x.conferido : null;
        const out = {};
        ['id', 'tipo', 'chave', 'nome', 'descricao', 'unidade', 'unidade_trib', 'ncm', 'cest', 'origem', 'cfop_interno', 'cfop_externo',
            'icms_cod', 'icms_aliq', 'icms_red_bc', 'cred_sn'].forEach(k => { out[k] = t(x[k]); });
        // NCM, CEST e CFOP: pontos e espacos saem (6303.92.00 vira 63039200), para a assinatura da conferencia valer pelo codigo
        ['ncm', 'cest', 'cfop_interno', 'cfop_externo'].forEach(k => { out[k] = out[k].replace(/[.\s]/g, ''); });
        out.ipi = { usa: ipi.usa === true, cst: t(ipi.cst), enq: t(ipi.enq), aliq: t(ipi.aliq) };
        ['pis_cst', 'pis_aliq', 'cofins_cst', 'cofins_aliq', 'ibscbs_cst', 'cclasstrib', 'cativ_sn', 'usa_produto', 'material_id'].forEach(k => { out[k] = t(x[k]); });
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

    function temST(item, regime) {
        const tab = tabelaIcms(regime);
        const c = t(item && item.icms_cod);
        return tab === 'csosn' ? ST_CSOSN.includes(c) : tab === 'cst' ? ST_CST.includes(c) : false;
    }

    // tabelas oficiais que o regime usa (a tela e as paginas de nota carregam estas antes de conferir produtos)
    function tabelasDoRegime(regime) {
        const tab = tabelaIcms(regime);
        return ['ncm', 'cest', 'cfop', 'origem'].concat(tab ? [tab === 'csosn' ? 'csosn' : 'cst_icms'] : [], ['cst_ipi', 'cst_pis_cofins', 'cst_ibscbs', 'cclasstrib']);
    }
    // tabelas que ESTE item precisa para validar (so as dos campos que a validacao consulta)
    function tabelasDoItem(i, regime) {
        const n = ['ncm', 'cfop', 'origem'];
        if (i.cest !== '') n.push('cest');
        const tab = tabelaIcms(regime);
        if (tab && t(i.icms_cod) !== '') n.push(tab === 'csosn' ? 'csosn' : 'cst_icms');
        if (i.ipi && i.ipi.usa) n.push('cst_ipi');
        n.push('cst_pis_cofins');
        if (t(i.ibscbs_cst) !== '' || t(i.cclasstrib) !== '') n.push('cst_ibscbs', 'cclasstrib');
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

    function pendenciasProprias(i, estado, regime, op) {
        const faltam = tabelasFaltando(tabelasDoItem(i, regime));
        if (faltam.length) return faltam;
        const c = TC();
        const data = op && op.data ? op.data : undefined;
        const vc = (nome, cod, campo) => c.validarCodigo(nome, cod, { campo, data });
        const p = [];
        const d = t(i.descricao);
        if (d.length < 1 || d.length > 120) p.push('Descrição na nota deve ter de 1 a 120 caracteres.');
        if (t(i.unidade).length < 1 || t(i.unidade).length > 6) p.push('Unidade comercial deve ter de 1 a 6 caracteres.');
        if (t(i.unidade_trib).length > 6) p.push('Unidade tributável deve ter no máximo 6 caracteres.');
        if (!/^\d{8}$/.test(t(i.ncm))) p.push('NCM deve ter 8 dígitos.');
        else { const m = vc('ncm', i.ncm, 'NCM'); if (m) p.push(m); }
        if (t(i.cest) !== '') {
            if (!/^\d{7}$/.test(t(i.cest))) p.push('CEST deve ter 7 dígitos (ou ficar vazio).');
            else { const m = vc('cest', i.cest, 'CEST'); if (m) p.push(m); }
        }
        if (t(i.origem) === '') p.push('Escolha a origem da mercadoria.');
        else { const m = vc('origem', i.origem, 'Origem da mercadoria'); if (m) p.push(m); }
        [['cfop_interno', '5', 'CFOP dentro do estado'], ['cfop_externo', '6', 'CFOP fora do estado']].forEach(([k, ini, rot]) => {
            if (!new RegExp('^' + ini + '\\d{3}$').test(t(i[k]))) p.push(rot + ' deve ter 4 dígitos e começar com ' + ini + '.');
            else { const m = vc('cfop', i[k], rot); if (m) p.push(m); }
        });

        // ICMS
        const tab = tabelaIcms(regime);
        const cod = t(i.icms_cod);
        if (!tab) p.push(MSG_REGIME);
        else if (cod === '') p.push(tab === 'csosn' ? 'Escolha o CSOSN do ICMS.' : 'Escolha o CST do ICMS.');
        else {
            const m = vc(tab === 'csosn' ? 'csosn' : 'cst_icms', cod, tab === 'csosn' ? 'CSOSN do ICMS' : 'CST do ICMS');
            if (m) {
                // o codigo existe na tabela do outro regime: avisa qual tabela o regime atual pede
                const outra = tab === 'csosn' ? 'cst_icms' : 'csosn';
                const naOutra = !!(c.obter && c.obter(outra, cod));
                p.push(naOutra ? m + ' (o regime pede ' + (tab === 'csosn' ? 'CSOSN' : 'CST') + ')' : m);
            } else if (tab === 'csosn') {
                if (ICMS_CRED.includes(cod) && !porcento(i.cred_sn)) p.push('Informe o % de crédito do Simples (0 a 100).');
            } else {
                if (ICMS_ALIQ.includes(cod) && !porcento(i.icms_aliq)) p.push('Informe o % de ICMS (0 a 100).');
                if (ICMS_RED.includes(cod) && !porcento(i.icms_red_bc)) p.push('Informe o % de redução da base de cálculo (0 a 100).');
            }
        }

        // IPI
        if (i.ipi && i.ipi.usa) {
            if (t(i.ipi.cst) === '') p.push('Escolha o CST do IPI.');
            else { const m = vc('cst_ipi', i.ipi.cst, 'CST do IPI'); if (m) p.push(m); }
            if (!/^\d{3}$/.test(t(i.ipi.enq))) p.push('Código de enquadramento do IPI deve ter 3 dígitos.');
            if (IPI_ALIQ.includes(t(i.ipi.cst)) && !porcento(i.ipi.aliq)) p.push('Informe o % de IPI (0 a 100).');
        }

        // PIS e COFINS
        [['PIS', i.pis_cst, i.pis_aliq], ['COFINS', i.cofins_cst, i.cofins_aliq]].forEach(([nome, cst, aliq]) => {
            const cs = t(cst);
            if (cs === '') { p.push('Escolha o CST do ' + nome + '.'); return; }
            const m = vc('cst_pis_cofins', cs, 'CST do ' + nome);
            if (m) { p.push(m); return; }
            if (cs === '01' || cs === '02') { if (!porcento(aliq)) p.push('Informe o % de ' + nome + ' (0 a 100).'); }
            else if (cs === '03') { const n = numeroAliq(aliq); if (Number.isNaN(n)) p.push('Informe o valor em R$ por unidade do ' + nome + '.'); }
        });

        // IBS/CBS
        const ic = t(i.ibscbs_cst), cc = t(i.cclasstrib);
        if (ic !== '' || cc !== '') {
            const okIc = /^\d{3}$/.test(ic), okCc = /^\d{6}$/.test(cc);
            if (!okIc) p.push('CST do IBS/CBS deve ter 3 dígitos (preencha os dois campos ou nenhum).');
            if (!okCc) p.push('cClassTrib deve ter 6 dígitos (preencha os dois campos ou nenhum).');
            let mIc = null;
            if (okIc) { mIc = vc('cst_ibscbs', ic, 'CST do IBS/CBS'); if (mIc) p.push(mIc); }
            if (okCc) {
                const mCc = vc('cclasstrib', cc, 'cClassTrib');
                if (mCc) p.push(mCc);
                else if (okIc && !mIc) {
                    const ct = c.obter('cclasstrib', cc);
                    if (ct && t(ct.cst) !== ic) p.push('cClassTrib ' + cc + ' não pertence ao CST ' + ic + '.');
                    else if (ct && !c.indAtivo(ct.ind_nfe)) p.push('cClassTrib ' + cc + ' não pode ser usado na NF-e.');
                }
            }
        }

        // cAtivSN: o Simples Nacional (CRT 1 e 2) informa a atividade em cada item (NT 2026.005)
        if ((t(regime) === 'simples' || t(regime) === 'simples_excesso') && !naTabela(CATIV_SN, t(i.cativ_sn))) p.push('Escolha o código de atividade do Simples Nacional (cAtivSN).');
        else if (t(i.cativ_sn) !== '' && !naTabela(CATIV_SN, t(i.cativ_sn))) p.push('O código de atividade do Simples Nacional não está na tabela oficial.');

        // material do avulso
        if (t(i.material_id) !== '') {
            const lst = estado && Array.isArray(estado.itens) ? estado.itens : [];
            if (lst.some(o => o && o.id !== i.id && o.tipo === 'avulso' && t(o.material_id) === t(i.material_id))) p.push(MSG_MATERIAL);
        }
        return p;
    }

    function pendencias(item, estado, regime, op) {
        const i = normalizarItem(item);
        if (i.usa_produto !== '') {
            if (i.usa_produto === i.id) return ['A persiana não pode usar a própria classificação.'];
            const alvo = achar(estado, i.usa_produto);
            if (!alvo) return ['O produto escolhido em "Usar a classificação de" não existe mais.'];
            if (t(alvo.usa_produto) !== '') return ['O produto escolhido em "Usar a classificação de" também usa a classificação de outro produto.'];
            return [];
        }
        return pendenciasProprias(i, estado, regime, op);
    }

    function assinatura(item) {
        const i = normalizarItem(item);
        return CAMPOS_ASSINATURA.map(k => {
            const v = k.startsWith('ipi.') ? i.ipi[k.slice(4)] : i[k];
            return k + '=' + String(v);
        }).join('|');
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

    const api = { exigeCativSn, faltaCativSn, MSG_FALTA_CATIV, CATIV_SN, tabelasDoRegime, tabelasFaltando, tabelasDoItem, chaveModelo, nomeModelo, modelosDasPersianas, normalizarItem, normalizarEstado,
        sincronizar, tabelaIcms, temST, pendencias, assinatura, situacao, conferir, salvarItem, novoAvulso, excluir, ordenar,
        produtoDoAmbiente, produtoDoMaterial, resumo };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.ProdutosFiscaisCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
