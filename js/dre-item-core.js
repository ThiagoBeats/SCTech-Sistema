'use strict';
// Nucleo da DRE por Item: vendas (pedidos de clientes) e compras (pedidos de fornecedor) por produto,
// mes a mes, no mesmo formato de tabela da DRE. So funcoes puras — sem DOM, sem db, sem localStorage.
(function (raiz) {

    function dep(nome, arquivo) {
        if (raiz && raiz[nome]) return raiz[nome];
        if (typeof require === 'function') { try { return require(arquivo); } catch (e) { return null; } }
        return null;
    }
    const dre = () => dep('DreCore', './dre-core.js');
    const fcore = () => dep('FinanceiroCore', './financeiro-core.js');
    const arredondar = v => fcore().arredondar(v);

    const num = v => (v === '' || v == null ? 0 : Number(v) || 0);
    const pad = n => String(n).padStart(2, '0');
    const ORCAMENTO = 'Orçamento';

    // Sem acento, minusculas, espacos colapsados e aparados.
    function normNome(s) {
        return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    }

    // 'AAAA-MM-DD' (string) ou ms (numero / string numerica, dia local) -> 'AAAA-MM-DD'; invalido -> ''.
    function dia(v) {
        if (v == null || v === '') return '';
        if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
        const ms = typeof v === 'number' ? v : (/^\d+$/.test(String(v).trim()) ? Number(v) : NaN);
        if (!isFinite(ms) || ms <= 0) return '';
        const d = new Date(ms);
        if (isNaN(d.getTime())) return '';
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }

    function dataVenda(ped) {
        ped = ped || {};
        let d = dia(ped.data_aprovacao);
        if (d) return d;
        (ped.timeline || []).forEach(t => {
            if (!t || t.status === ORCAMENTO) return;
            const x = dia(t.data);
            if (x && (!d || x < d)) d = x;
        });
        if (d) return d;
        return dia(ped.data_producao) || dia(ped.data_criacao) || '';
    }

    function dataCompra(pc) {
        pc = pc || {};
        return dia(pc.data_envio) || dia(pc.data_criacao) || '';
    }

    const ehPersianaPadrao = amb => !!amb && amb.produto_tipo === 'persiana';

    const ROTULOS = { mao: 'Mão de obra / Confecção', desconto: '(−) Descontos', ajuste: 'Ajuste de pedidos antigos' };
    const ESPECIAIS = ['mao', 'desconto', 'ajuste'];

    // Contribuicoes {chave, grupo, rotulo, ref (id do pedido), quem, data, valor}.
    function coletar(p) {
        p = p || {};
        const cad = p.cadastros || {};
        const statusDe = typeof p.statusDe === 'function' ? p.statusDe : x => x.status;
        const ehPersiana = typeof p.ehPersiana === 'function' ? p.ehPersiana : ehPersianaPadrao;
        const busca = (lista, id) => (lista || []).find(x => x && String(x.id) === String(id));
        const out = [];

        // Resolve a linha de um produto: pelo cadastro (tipo+id) ou, sem cadastro, pelo nome gravado.
        const produto = (pref, tipo, lista, id, nomeGravado) => {
            const c = id != null && id !== '' ? busca(lista, id) : null;
            if (c) return { chave: pref + ':' + tipo + ':' + c.id, rotulo: c.nome };
            const nome = String(nomeGravado == null ? '' : nomeGravado).trim() || 'Item';
            return { chave: pref + ':nome:' + normNome(nome), rotulo: nome + ' (sem cadastro)' };
        };

        (p.pedidos || []).forEach(ped => {
            if (!ped || statusDe(ped) === ORCAMENTO) return;
            const data = dataVenda(ped);
            if (!data) return;
            const meta = { grupo: 'receitas', ref: ped.id, quem: ped.clienteNome, data };
            let soma = 0;
            const add = (info, valor) => {
                valor = num(valor);
                if (!valor) return;
                soma += valor;
                out.push(Object.assign({ valor }, meta, info));
            };
            (ped.ambientes || []).forEach(amb => {
                if (!amb) return;
                if (ehPersiana(amb)) {
                    const per = amb.persiana || {};
                    add(produto('rec', 'persiana', cad.persianas, per.persianaId, per.nome || amb.nome || 'Persiana'), amb.total_material);
                } else {
                    (amb.tecidos || []).forEach(t => {
                        if (!t) return;
                        add(produto('rec', 'tecido', cad.catalogo, t.tecidoId, t.tecidoNome || t.nome || t.tecido_nome || 'Tecido'), t.total_material);
                    });
                }
            });
            (ped.itens || []).forEach(it => {
                if (!it) return;
                if (it.kitId != null && it.kitId !== '') add(produto('rec', 'kit', cad.kits, it.kitId, it.nome), it.subtotal);
                else add(produto('rec', 'material', cad.materiais, it.materialId, it.nome), it.subtotal);
            });
            add({ chave: 'rec:mao', rotulo: ROTULOS.mao }, ped.maoObra);
            add({ chave: 'rec:desconto', rotulo: ROTULOS.desconto }, -num(ped.desconto_valor));
            if (ped.valor != null && ped.valor !== '') {
                const dif = arredondar(num(ped.valor) - soma);
                if (Math.abs(dif) >= 0.01) out.push(Object.assign({ valor: dif, chave: 'rec:ajuste', rotulo: ROTULOS.ajuste }, meta));
            }
        });

        const listaCompra = { tecido: cad.catalogo, material: cad.materiais, kit: cad.kits, persiana: cad.persianas };
        (p.pedidosCompra || []).forEach(pc => {
            if (!pc || (pc.status !== 'Enviado' && pc.status !== 'Recebido')) return;
            const data = dataCompra(pc);
            if (!data) return;
            const meta = { grupo: 'custos', ref: pc.id, quem: pc.fornecedor_nome, data };
            (pc.itens || []).forEach(it => {
                if (!it) return;
                const valor = num(it.subtotal);
                if (!valor) return;
                out.push(Object.assign({ valor }, meta, produto('cus', it.tipo, listaCompra[it.tipo], it.item_id, it.item_nome)));
            });
        });
        return out;
    }

    function tabelaItens(p) {
        p = p || {};
        const pers = dre().periodos(p.de, p.ate, p.intervalo);
        const idx = d => pers.findIndex(x => d >= x.de && d <= x.ate);
        const contribs = coletar(p);
        const zeros = () => pers.map(() => 0);
        const grupos = { receitas: zeros(), custos: zeros() };
        const linhasPor = { receitas: new Map(), custos: new Map() };
        contribs.forEach(c => {
            const i = idx(c.data);
            if (i < 0) return;
            grupos[c.grupo][i] += c.valor;
            const m = linhasPor[c.grupo];
            if (!m.has(c.chave)) m.set(c.chave, { chave: c.chave, rotulo: c.rotulo, valores: zeros() });
            m.get(c.chave).valores[i] += c.valor;
        });

        const soma = arr => arredondar(arr.reduce((t, v) => t + v, 0));
        const arr = valores => valores.map(arredondar);
        const linhas = [];
        const grupo = (chave, rotulo, sinal, pref) => {
            const gv = arr(grupos[chave]);
            linhas.push({ chave, tipo: 'grupo', nivel: 0, id: chave, rotulo, pai: null, sinal, valores: gv, total: soma(gv) });
            const todas = Array.from(linhasPor[chave].values()).map(l => {
                const valores = arr(l.valores);
                return { chave: l.chave, tipo: 'categoria', nivel: 1, id: l.chave.slice(pref.length + 1), rotulo: l.rotulo, pai: chave, sinal, valores, total: soma(valores) };
            }).filter(l => !(l.total === 0 && l.valores.every(v => v === 0)));
            const esp = k => pref + ':' + k;
            const normais = todas.filter(l => !ESPECIAIS.some(k => l.chave === esp(k)));
            normais.sort((a, b) => (b.total - a.total) || String(a.rotulo).localeCompare(String(b.rotulo), 'pt-BR'));
            normais.forEach(l => linhas.push(l));
            ESPECIAIS.forEach(k => { const l = todas.find(x => x.chave === esp(k)); if (l) linhas.push(l); });
        };
        grupo('receitas', 'RECEITAS OPERACIONAIS', 'entrada', 'rec');
        grupo('custos', 'CUSTOS OPERACIONAIS', 'saida', 'cus');
        return { periodos: pers, linhas };
    }

    // Pedidos/compras que formam a celula; indicePeriodo -1 = periodo todo. Chave de grupo soma o grupo inteiro.
    function detalheItens(p, chave, indicePeriodo) {
        p = p || {};
        const pers = dre().periodos(p.de, p.ate, p.intervalo);
        const idx = Number(indicePeriodo);
        let de = null, ate = null;
        if (idx >= 0) {
            if (!pers[idx]) return [];
            de = pers[idx].de; ate = pers[idx].ate;
        } else if (pers.length) {
            de = pers[0].de; ate = pers[pers.length - 1].ate;
        } else return [];
        const mapa = new Map();
        coletar(p).forEach(c => {
            if (c.chave !== chave && c.grupo !== chave) return;
            if (c.data < de || c.data > ate) return;
            const k = c.grupo + '|' + c.ref;
            if (!mapa.has(k)) mapa.set(k, { id: c.ref, quem: c.quem, data: c.data, valor: 0 });
            mapa.get(k).valor += c.valor;
        });
        const lista = Array.from(mapa.values()).map(x => Object.assign(x, { valor: arredondar(x.valor) }));
        lista.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0)
            || (typeof a.id === 'number' && typeof b.id === 'number' ? a.id - b.id : String(a.id).localeCompare(String(b.id))));
        return lista;
    }

    // Cada linha como % do valor do seu grupo no mesmo periodo (1 casa); grupo = 100; divisor 0 -> null.
    function analiseVerticalItens(tab) {
        const out = {};
        const linhas = (tab && tab.linhas) || [];
        const grupoDe = l => linhas.find(g => g.chave === (l.tipo === 'grupo' ? l.chave : l.pai));
        linhas.forEach(l => {
            const g = grupoDe(l);
            out[l.chave] = l.valores.map((v, i) => {
                const b = g ? g.valores[i] : 0;
                return b ? (Math.round(v / b * 1000) / 10) || 0 : null;
            });
        });
        return out;
    }

    const api = { tabelaItens, detalheItens, analiseVerticalItens, dataVenda, dataCompra };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.DreItemCore = api;

})(typeof window !== 'undefined' ? window : null);
