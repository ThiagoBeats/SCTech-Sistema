'use strict';
// Pedidos "novos" na Producao: o pedido que chegou ao painel depois da linha de base do
// usuario e que ele ainda nao abriu. So funcoes puras — sem DOM, sem db, sem localStorage —
// para rodar em `node --test`. A tela guarda a linha de base e os "vistos" por usuario.
(function (raiz) {

    // Ids dos pedidos novos. `ehProducao(p)` diz se o pedido esta numa etapa do painel.
    // pedidos: [{ id, data_producao, status }]; base: ms (linha de base); vistos: [id].
    function idsNovos(pedidos, base, vistos, ehProducao) {
        const b = Number(base);
        if (!isFinite(b) || b <= 0) return [];
        const vistosTxt = new Set((vistos || []).map(String));
        return (pedidos || []).filter(p => {
            if (!p || p.id === undefined || p.id === null) return false;
            if (typeof ehProducao === 'function' && !ehProducao(p)) return false;
            const t = Number(p.data_producao);
            return isFinite(t) && t > b && !vistosTxt.has(String(p.id));
        }).map(p => p.id);
    }

    // Lista de vistos com o pedido acrescentado (sem repetir) e sem ids que nao existem mais.
    function marcarVisto(vistos, id, idsExistentes) {
        const existentes = idsExistentes ? new Set(idsExistentes.map(String)) : null;
        const saida = [];
        [...(vistos || []), id].forEach(v => {
            const k = String(v);
            if (existentes && !existentes.has(k)) return;
            if (!saida.some(x => String(x) === k)) saida.push(v);
        });
        return saida;
    }

    const api = { idsNovos, marcarVisto };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.ProducaoNovosCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
