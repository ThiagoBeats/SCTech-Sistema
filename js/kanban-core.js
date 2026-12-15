'use strict';
// Regras do Kanban do Painel de Producao (mover por seta ou arrasto) e o valor do card.
// So funcoes puras — sem DOM, sem db — para rodar em `node --test`.
(function (raiz) {

    // Decide o que fazer ao mover um pedido de statusAtual para statusDestino.
    // Mesmas regras do Avancar/Voltar etapa do menu.
    function acaoMover({ pipeline, statusAtual, statusDestino, agendado, podeConfirmarPagamento }) {
        const de = pipeline.indexOf(statusAtual);
        const para = pipeline.indexOf(statusDestino);
        if (de < 0 || para < 0 || de === para) return { acao: 'nada' };
        if (Math.abs(para - de) > 1) return { acao: 'nada', aviso: 'Mova uma etapa por vez.' };
        const direcao = para > de ? 1 : -1;
        if (direcao < 0) return de <= 1 ? { acao: 'nada' } : { acao: 'mover', direcao };
        if (de >= pipeline.length - 1) return { acao: 'nada' };
        if (statusAtual === 'Pronto p/ Instalação' && !agendado) return { acao: 'agenda' };
        if (statusAtual === 'Aguardando Financeiro' && !podeConfirmarPagamento)
            return { acao: 'nada', aviso: 'Aguardando confirmação do financeiro.' };
        return { acao: 'mover', direcao };
    }

    // 4350 -> 'R$ 4.350,00'; vazio, zero ou nao numerico -> ''.
    function formatarValor(n) {
        if (n === null || n === undefined || n === '') return '';
        const v = Number(n);
        if (!isFinite(v) || v === 0) return '';
        const [inteiro, cent] = Math.abs(v).toFixed(2).split('.');
        return (v < 0 ? '-' : '') + 'R$ ' + inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + cent;
    }

    const api = { acaoMover, formatarValor };

    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.KanbanCore = api;

})(typeof window !== 'undefined' ? window : null);
