'use strict';
// Nucleo de decisao do IBS/CBS na DPS da NFS-e (leiaute 1.02): quando o grupo vai na nota e se esta valido.
// So funcoes puras — sem DOM, sem db, sem rede. Fonte: docs/superpowers/specs/2026-12-22-nfse-ibscbs-design.md.
// Tabelas (cst_ibscbs, cclasstrib, cind_op): no Node por require; no navegador a pagina precisa carregar
// js/tabelas-fiscais/<nome>.js antes (ficam em TabelasFiscais). Nada e presumido: quem escolhe os codigos e o contador.
(function (raiz) {

    const NFG = typeof require === 'function' ? require('./nfse-config-core.js') : raiz.NfseConfigCore;

    const DATAS = { inicio: '2026-01-01', obrigatorio_normal: '2026-10-01', simples: '2027-01-01' };
    const TITULOS = { cst_ibscbs: 'CST IBS/CBS', cclasstrib: 'cClassTrib', cind_op: 'Indicador da operação (cIndOp)' };

    const MSG_E0855 = 'Configuração fiscal: informe o CST, a classificação tributária (cClassTrib) e, se pedido, o indicador da operação (cIndOp) do IBS/CBS — obrigatório desde 01/10/2026 (rejeição E0855). Confirme com o contador.';
    const MSG_E0855_SIMPLES = 'Configuração fiscal: o IBS/CBS passa a ser obrigatório também para o Simples Nacional a partir de 01/01/2027 (Ato Conjunto CGIBS/RFB 4/2026, §1º). Informe o CST, a classificação tributária (cClassTrib) e, se pedido, o indicador da operação (cIndOp) com o contador.';
    const MSG_SIMPLES = 'Os campos do Simples para o IBS/CBS (NT 009, item 2.4) ainda não estão no leiaute publicado; a nota pode ser recusada. Confirme com o contador.';
    const MSG_E0850 = 'IBS/CBS não vai na nota: competência anterior a 01/01/2026 (rejeição E0850).';

    // tabela: override de teste (exclusivo quando informado), senao require, senao global do navegador
    function tabela(nome, tabelas) {
        let tab = null;
        if (tabelas) tab = tabelas[nome];
        else {
            if (typeof require === 'function') { try { tab = require('./tabelas-fiscais/' + nome + '.js'); } catch (e) { /* cai no global */ } }
            if (!tab && raiz && raiz.TabelasFiscais) tab = raiz.TabelasFiscais[nome];
        }
        return tab && Array.isArray(tab.itens) && tab.itens.length ? tab : null;
    }
    const itens = (nome, tabelas) => { const t = tabela(nome, tabelas); return t ? t.itens : []; };

    function exigeCIndOp(cst, tabelas) {
        const it = itens('cst_ibscbs', tabelas).find(i => i.codigo === String(cst));
        return it ? it.ind_gIBSCBS === '1' : null;
    }
    const classesDoCst = (cst, tabelas) => itens('cclasstrib', tabelas).filter(i => i.cst === String(cst) && i.ind_nfse === '1');
    const cindOpsDaNfse = tabelas => itens('cind_op', tabelas).filter(i => i.ind_nfse === 'S');

    const br = d => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);

    function avaliar(opc) {
        const o = opc || {};
        const fiscal = NFG.normalizar(o.fiscal);
        const dCompet = String(o.dCompet || '').slice(0, 10);
        const ib = fiscal.ibscbs;
        const r = { vai: false, obrigatorio: false, grupo: null, erros: [], avisos: [] };
        const configurado = !!(ib.cst || ib.c_class_trib || ib.c_ind_op);
        const simples = fiscal.op_simples === '2' || fiscal.op_simples === '3';
        r.obrigatorio = (fiscal.op_simples === '1' && dCompet >= DATAS.obrigatorio_normal) || (simples && dCompet >= DATAS.simples);

        if (dCompet < DATAS.inicio) {                       // E0850: nunca leva o grupo
            if (configurado) r.avisos.push(MSG_E0850);
            return r;
        }
        if (!configurado) {
            if (r.obrigatorio) {
                r.erros.push(simples ? MSG_E0855_SIMPLES : MSG_E0855);
                if (simples) r.avisos.push(MSG_SIMPLES);
            }
            return r;
        }

        if (simples && dCompet >= DATAS.simples) r.avisos.push(MSG_SIMPLES);

        const faltam = Object.keys(TITULOS).filter(n => !tabela(n, o.tabelas));
        if (faltam.length) {
            faltam.forEach(n => {
                const t = o.tabelas ? null : (function () { try { return typeof require === 'function' ? require('./tabelas-fiscais/' + n + '.js') : null; } catch (e) { return null; } })() || (raiz && raiz.TabelasFiscais && raiz.TabelasFiscais[n]);
                r.erros.push('Não foi possível carregar a tabela ' + ((t && t.meta && t.meta.titulo) || TITULOS[n]) + '. Recarregue a página.');
            });
            return r;
        }
        const csts = itens('cst_ibscbs', o.tabelas), classes = itens('cclasstrib', o.tabelas), inds = itens('cind_op', o.tabelas);
        const erro = m => r.erros.push(m), aviso = m => r.avisos.push(m);

        let cstItem = null;
        if (!/^\d{3}$/.test(ib.cst)) erro('IBS/CBS: o CST precisa ter 3 dígitos.');
        else {
            cstItem = csts.find(i => i.codigo === ib.cst) || null;
            if (!cstItem) erro('IBS/CBS: o CST ' + ib.cst + ' não existe na tabela oficial (CST IBS/CBS).');
        }

        if (!/^\d{6}$/.test(ib.c_class_trib)) erro('IBS/CBS: o cClassTrib precisa ter 6 dígitos.');
        else if (cstItem && ib.c_class_trib.slice(0, 3) !== ib.cst) {
            erro('IBS/CBS: o cClassTrib ' + ib.c_class_trib + ' não pertence ao CST ' + ib.cst + ' (rejeição E0959): os 3 primeiros dígitos precisam ser o CST.');
        } else {
            const c = classes.find(i => i.codigo === ib.c_class_trib);
            if (!c) erro('IBS/CBS: o cClassTrib ' + ib.c_class_trib + ' não existe na tabela oficial (cClassTrib).');
            else {
                if (c.ind_nfse !== '1') aviso('IBS/CBS: o cClassTrib ' + ib.c_class_trib + ' não está marcado como válido para NFS-e na tabela oficial; a nota pode ser recusada (rejeição E0958 — NÃO CONFIRMADO). Confirme com o contador.');
                if (c.ind_gTribRegular === '1') erro('IBS/CBS: a classificação ' + ib.c_class_trib + ' exige informar a tributação regular (gTribRegular), que o SCTech ainda não monta; escolha outra classificação com o contador (rejeição E0965).');
                // NÃO CONFIRMADO: tratado como crédito presumido opcional (cCredPres), por isso só avisa
                if (c.ind_gCredPresOper === '1') aviso('IBS/CBS: a classificação ' + ib.c_class_trib + ' admite crédito presumido da operação (cCredPres), que o SCTech ainda não monta (NÃO CONFIRMADO). Confirme com o contador.');
                if ((c.inicio && dCompet < c.inicio) || (c.fim && dCompet > c.fim)) {
                    aviso('IBS/CBS: o cClassTrib ' + ib.c_class_trib + ' não está em vigor em ' + br(dCompet) + ' (vigência' + (c.inicio ? ' desde ' + br(c.inicio) : '') + (c.fim ? ' até ' + br(c.fim) : '') + ').');
                }
            }
        }

        if (cstItem && cstItem.ind_gDif === '1') erro('IBS/CBS: o CST ' + ib.cst + ' exige informar o diferimento (gDif), que o SCTech ainda não monta; escolha outro CST com o contador (rejeição E0972).');

        if (cstItem) {
            if (cstItem.ind_gIBSCBS === '1' && !ib.c_ind_op) erro('IBS/CBS: o CST ' + ib.cst + ' exige o indicador da operação (cIndOp) — rejeição E0860.');
            else if (cstItem.ind_gIBSCBS === '0' && ib.c_ind_op) erro('IBS/CBS: o CST ' + ib.cst + ' não admite o indicador da operação (cIndOp) — rejeição E0859.');
        }
        if (ib.c_ind_op && !(cstItem && cstItem.ind_gIBSCBS === '0')) {
            if (!inds.some(i => i.codigo === ib.c_ind_op && i.ind_nfse === 'S')) erro('IBS/CBS: o cIndOp ' + ib.c_ind_op + ' não existe na tabela de indicadores da NFS-e (Anexo VII).');
        }

        if (!fiscal.servico.c_nbs) erro('IBS/CBS: informe o código NBS do serviço (9 dígitos) em Serviço padrão — obrigatório quando a nota leva IBS/CBS (rejeição E0322).');

        if (!r.erros.length) {
            r.vai = true;
            r.grupo = { cst: ib.cst, cClassTrib: ib.c_class_trib, cIndOp: ib.c_ind_op };
        }
        return r;
    }

    const api = { avaliar, exigeCIndOp, classesDoCst, cindOpsDaNfse, DATAS };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfseIbscbsCore = api;

})(typeof window !== 'undefined' ? window : null);
