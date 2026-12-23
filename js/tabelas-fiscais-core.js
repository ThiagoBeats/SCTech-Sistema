'use strict';
// Nucleo das tabelas fiscais oficiais da NF-e (parte 1): registro, carga, busca e validacao de codigos.
// So logica pura — sem db, sem rede. No navegador a carga insere <script>; no Node usa require.
// Regra de ouro: nenhum codigo vem preenchido; o sistema so confere se o codigo existe e vigora.
(function (raiz, fabrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabrica(raiz);
    else raiz.TabelasFiscaisCore = fabrica(raiz);
})(typeof self !== 'undefined' ? self : this, function (raiz) {

    const TITULOS = {
        ncm: 'NCM', cest: 'CEST', cfop: 'CFOP', origem: 'Origem da mercadoria', cst_icms: 'CST ICMS', csosn: 'CSOSN',
        mod_bc: 'Modalidade da BC do ICMS', mod_bc_st: 'Modalidade da BC do ICMS ST', mot_des_icms: 'Motivo da desoneração do ICMS',
        cst_ipi: 'CST IPI', cst_pis_cofins: 'CST PIS/COFINS', fin_nfe: 'Finalidade da NF-e', ind_pres: 'Indicador de presença',
        mod_frete: 'Modalidade do frete', tpag: 'Meio de pagamento', uf: 'UF', municipios: 'Municípios IBGE', paises: 'Países',
        cst_ibscbs: 'CST IBS/CBS', cclasstrib: 'cClassTrib', ccredpres: 'cCredPres',
        tp_nf: 'Tipo do documento (entrada/saída)', id_dest: 'Local de destino da operação', ind_final: 'Consumidor final',
        ind_iedest: 'Indicador da IE do destinatário', ind_intermed: 'Intermediador da transação',
        tp_nf_credito: 'Tipo da nota de crédito', tp_nf_debito: 'Tipo da nota de débito',
        ind_ref_perda: 'Tributo a estornar do item referenciado',
        ind_op_cn: 'Tipo de operação da contranota de produtor rural',
        tband: 'Bandeira do cartão de crédito/débito',
        cind_op: 'Indicador da operação (cIndOp)',
        tp_integra: 'Tipo de integração do pagamento com o cartão'
    };
    const NAO_NUMERICAS = { uf: true };
    const DIAS_ANTIGA = 90;

    const registro = {};
    const indices = {};
    const carregando = {};

    function normCodigo(nome, codigo) {
        const s = String(codigo == null ? '' : codigo).trim();
        return NAO_NUMERICAS[nome] ? s.toUpperCase() : s.replace(/\D/g, '');
    }
    function semAcento(s) {
        return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    }
    function hojeISO() {
        const d = new Date();
        const p = n => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    }
    function dataBR(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        return m ? m[3] + '/' + m[2] + '/' + m[1] : String(iso || '');
    }
    function indAtivo(v) {
        if (v === true) return true;
        const s = String(v == null ? '' : v).trim().toUpperCase();
        return s === '1' || s === 'S' || s === 'SIM';
    }
    function titulo(nome) {
        const t = registro[nome];
        return (t && t.meta && t.meta.titulo) || TITULOS[nome] || nome;
    }

    function registrar(nome, tabela) {
        registro[nome] = tabela;
        delete indices[nome];
    }
    function tabela(nome) {
        if (registro[nome]) return registro[nome];
        const g = raiz && raiz.TabelasFiscais;
        if (g && g[nome]) { registrar(nome, g[nome]); return registro[nome]; }
        return null;
    }
    function disponivel(nome) { return !!tabela(nome); }
    // meta da tabela carregada; sem ela, o resumo leve de _metas.js (so no navegador), que evita carregar a NCM so para ler a data
    function meta(nome) {
        const t = tabela(nome);
        if (t && t.meta) return t.meta;
        const m = raiz && raiz.TabelasFiscaisMetas;
        return (m && m[nome]) || null;
    }

    function indice(nome) {
        if (indices[nome]) return indices[nome];
        const t = tabela(nome);
        if (!t) return null;
        const porCodigo = {};
        const lista = (t.itens || []).map(item => {
            const cod = normCodigo(nome, item.codigo);
            (porCodigo[cod] = porCodigo[cod] || []).push(item);
            return { item, cod, desc: semAcento(item.descricao) };
        });
        return (indices[nome] = { porCodigo, lista });
    }

    function vigente(item, dataISO) {
        if (!item) return false;
        const d = dataISO || hojeISO();
        if (item.inicio && d < item.inicio) return false;
        if (item.fim && d > item.fim) return false;
        return true;
    }

    function obter(nome, codigo) {
        const ix = indice(nome);
        if (!ix) return null;
        const arr = ix.porCodigo[normCodigo(nome, codigo)];
        return arr ? arr[arr.length - 1] : null;
    }

    function buscar(nome, texto, opcoes) {
        const o = opcoes || {};
        const ix = indice(nome);
        if (!ix) return [];
        const limite = o.limite == null ? 50 : o.limite;
        const data = o.data || hojeISO();
        const bruto = String(texto == null ? '' : texto).trim();
        const soDigitos = bruto !== '' && /^[\d.\-\/\s]+$/.test(bruto);
        const dig = bruto.replace(/\D/g, '');
        const palavras = semAcento(bruto).split(/\s+/).filter(Boolean);
        const achados = [];
        for (const e of ix.lista) {
            if (!vigente(e.item, data)) continue;
            if (o.filtro && !o.filtro(e.item)) continue;
            let ordem;
            if (bruto === '') ordem = 2;
            else if (soDigitos) {
                if (e.cod === dig) ordem = 0;
                else if (e.cod.startsWith(dig)) ordem = 1;
                else continue;
            } else {
                const igualCodigo = NAO_NUMERICAS[nome] && e.cod !== '' && e.cod === normCodigo(nome, bruto);   // sigla da UF digitada
                if (!igualCodigo && !palavras.every(p => e.desc.indexOf(p) >= 0)) continue;
                ordem = igualCodigo ? 0 : 2;
            }
            achados.push({ item: e.item, cod: e.cod, ordem });
        }
        achados.sort((a, b) => a.ordem - b.ordem || (a.cod < b.cod ? -1 : a.cod > b.cod ? 1 : 0));
        return achados.slice(0, limite).map(a => a.item);
    }

    function validarCodigo(nome, codigo, opcoes) {
        const o = opcoes || {};
        const tit = titulo(nome);
        const t = tabela(nome);
        if (!t) return 'Não foi possível carregar a tabela ' + tit + '. Recarregue a página.';
        const campo = o.campo || tit;
        const cod = normCodigo(nome, codigo);
        const data = o.data || hojeISO();
        const itens = (indice(nome).porCodigo[cod]) || [];
        if (itens.some(i => vigente(i, data))) return null;
        const passados = itens.filter(i => i.fim && data > i.fim);
        if (passados.length) {
            const fim = passados.map(i => i.fim).sort().pop();
            return campo + ' ' + cod + ' deixou de valer em ' + dataBR(fim) + '.';
        }
        const m = t.meta || {};
        return campo + ' ' + cod + ' não existe na tabela ' + tit + ' vigente em ' + dataBR(m.vigente_em || m.gerado_em) + '.';
    }

    function diasDesdeGeracao(nome, hoje) {
        const m = meta(nome);
        if (!m || !m.gerado_em) return null;
        const p = s => { const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); return x ? Date.UTC(+x[1], +x[2] - 1, +x[3]) : NaN; };
        const a = p(m.gerado_em), b = p(hoje || hojeISO());
        if (isNaN(a) || isNaN(b)) return null;
        return Math.round((b - a) / 86400000);
    }

    function avisoAntiga(hoje) {
        for (const nome of ['ncm', 'cclasstrib']) {
            const dias = diasDesdeGeracao(nome, hoje);
            if (dias != null && dias > DIAS_ANTIGA) {
                return 'Esta versão do sistema tem tabelas de ' + dataBR(meta(nome).gerado_em) + '. Atualize o sistema.';
            }
        }
        return null;
    }

    function carregar(nomes, opcoes) {
        const o = opcoes || {};
        const base = o.base == null ? 'js/tabelas-fiscais/' : o.base;
        const lista = nomes || [];
        const noNode = typeof module === 'object' && module.exports && typeof require === 'function';
        const um = nome => {
            if (disponivel(nome)) return Promise.resolve();
            if (noNode) {
                try {
                    const path = require('path');
                    const dados = require(path.join(base, nome + '.js'));
                    if (dados && dados.itens) registrar(nome, dados);
                } catch (e) { /* ausente: fica em faltando */ }
                return Promise.resolve();
            }
            if (carregando[nome]) return carregando[nome];
            carregando[nome] = new Promise(resolve => {
                const s = raiz.document.createElement('script');
                s.src = base + nome + '.js' + (o.versao ? '?v=' + encodeURIComponent(o.versao) : '');
                s.async = true;
                s.onload = s.onerror = () => { delete carregando[nome]; resolve(); };
                raiz.document.head.appendChild(s);
            });
            return carregando[nome];
        };
        return Promise.all(lista.map(um)).then(() => {
            const faltando = lista.filter(n => !disponivel(n));
            return { ok: faltando.length === 0, faltando };
        });
    }

    return { TITULOS, registrar, disponivel, carregar, obter, vigente, buscar, validarCodigo, meta, diasDesdeGeracao, avisoAntiga, indAtivo };
});
