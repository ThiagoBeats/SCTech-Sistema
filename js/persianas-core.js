'use strict';
// Nucleo da categoria Persianas (vendida por m2): normaliza e valida o cadastro.
// So funcoes puras — sem DOM, sem db, sem localStorage — para rodar em `node --test`.
(function (raiz) {

    // A unidade de cobranca da persiana e sempre m2; nao ha outra.
    const UNIDADE = 'm²';

    // Sugestoes do campo "Modelo": o dono pode digitar qualquer outro.
    const MODELOS_PADRAO = ['Rolô', 'Romana', 'Horizontal', 'Vertical', 'Double Vision', 'Painel', 'Celular', 'Outro'];

    function texto(v) { return v === null || v === undefined ? '' : String(v).trim(); }

    // Numero digitado (aceita virgula decimal). Vazio ou ilegivel = null.
    function numero(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        const n = Number(String(v).trim().replace(',', '.'));
        return String(v).trim() === '' || !isFinite(n) ? null : n;
    }

    // Campo opcional de limite (area minima, largura/altura maximas): so vale
    // quando configurado e maior que zero; o resto vira "nao configurado".
    function limite(v) {
        const n = numero(v);
        return n !== null && n > 0 ? n : null;
    }

    function dinheiro(v) {
        const n = numero(v);
        return n !== null && n >= 0 ? Math.round(n * 100) / 100 : 0;
    }

    function saldo(v) {
        const n = numero(v);
        return n !== null && n >= 0 ? Math.round(n * 1000) / 1000 : 0;
    }

    // Registro no formato gravado em db.persianas. Nao inventa valor: limite nao
    // configurado fica null, e a unidade e sempre m2 (ignora o que vier).
    function normalizarPersiana(bruto) {
        const b = bruto || {};
        const infinito = !!b.estoque_infinito;
        const fornecedorId = b.fornecedor_id === undefined || b.fornecedor_id === '' ? null : b.fornecedor_id;
        const p = {
            referencia: texto(b.referencia).replace(/\s+/g, '').toUpperCase(),
            modelo: texto(b.modelo),
            nome: texto(b.nome),
            colecao: texto(b.colecao),
            cor: texto(b.cor),
            unidade: UNIDADE,
            preco_custo: dinheiro(b.preco_custo),
            preco: dinheiro(b.preco),
            area_minima: limite(b.area_minima),
            largura_max: limite(b.largura_max),
            altura_max: limite(b.altura_max),
            fornecedor_id: fornecedorId,
            fornecedor_nome: fornecedorId === null ? '' : texto(b.fornecedor_nome),
            imagem: texto(b.imagem),
            estoque_atual: infinito ? 0 : saldo(b.estoque_atual),
            min_estoque: infinito ? 0 : saldo(b.min_estoque),
            estoque_infinito: infinito
        };
        if (b.id !== undefined && b.id !== null) p.id = b.id;
        return p;
    }

    // Erros do cadastro (lista de textos). `bruto` e o que veio do formulario: um
    // limite preenchido e invalido (zero, negativo, texto) e erro, nao "vazio".
    function validarPersiana(bruto) {
        const b = bruto || {};
        const erros = [];
        if (!texto(b.referencia)) erros.push('Informe o código da persiana.');
        if (!texto(b.modelo)) erros.push('Informe o modelo da persiana.');
        if (!texto(b.nome)) erros.push('Informe o nome do produto.');
        const custo = numero(b.preco_custo);
        if (custo === null || custo <= 0) erros.push('Informe o custo por m².');
        [['area_minima', 'A área mínima de cobrança'], ['largura_max', 'A largura máxima'], ['altura_max', 'A altura máxima']]
            .forEach(([campo, rotulo]) => {
                const v = b[campo];
                if (v === null || v === undefined || String(v).trim() === '') return;
                const n = numero(v);
                if (n === null || n <= 0) erros.push(rotulo + ' deve ser maior que zero (ou deixe em branco).');
            });
        return { ok: erros.length === 0, erros };
    }

    // "0,50 m²" ou "—" quando a area minima nao esta configurada.
    function textoAreaMinima(p) {
        const n = p ? limite(p.area_minima) : null;
        return n === null ? '—' : n.toFixed(2).replace('.', ',') + ' ' + UNIDADE;
    }

    const api = { UNIDADE, MODELOS_PADRAO, normalizarPersiana, validarPersiana, textoAreaMinima };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.PersianasCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
