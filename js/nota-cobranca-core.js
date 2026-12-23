'use strict';
// Cobranca da NF-e (parte 4a): fatura (nFat, vOrig, vDesc, vLiq) e ate 120 duplicatas (nDup, dVenc, vDup). Normaliza, valida com as
// rejeicoes oficiais, devolve o que o XML emite e traz, so quando o usuario pede, as parcelas em aberto do Financeiro. So funcoes puras
// — sem DOM, sem db, sem rede. Nada e presumido: o numero da fatura e digitado; vazio e vazio.
// Regras: docs/superpowers/specs/2026-12-22-nfe-p4a-pagamento-cobranca-design.md.
(function (raiz) {

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''));
    const NI = () => (typeof require === 'function' ? require('./nota-ibs-item-core.js') : raiz.NotaIbsItemCore);
    const TX = () => (typeof require === 'function' ? require('./nfe-xml-impostos-core.js') : raiz.NfeXmlImpostosCore);
    const objeto = x => !!x && typeof x === 'object' && !Array.isArray(x);

    const MAX_DUP = 120;
    const CAMPOS_FAT = ['nFat', 'vOrig', 'vDesc', 'vLiq'];
    const FMT_DIN = 'em reais, sem sinal, com até 13 inteiros e 2 casas decimais';

    function normalizar(x) {
        const f = objeto(x) && objeto(x.fat) ? x.fat : {};
        const fat = {};
        CAMPOS_FAT.forEach(k => { fat[k] = t(f[k]); });
        const dup = (objeto(x) && Array.isArray(x.dup) ? x.dup : []).filter(objeto)
            .map(d => ({ nDup: t(d.nDup), dVenc: t(d.dVenc), vDup: t(d.vDup) }))
            .filter(d => d.nDup !== '' || d.dVenc !== '' || d.vDup !== '');
        return { fat, dup };
    }

    const temFat = n => CAMPOS_FAT.some(k => n.fat[k] !== '');
    function vazia(x) { const n = normalizar(x); return !temFat(n) && n.dup.length === 0; }

    const dataReal = s => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return false;
        const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
    };
    // limite de 10 anos contado da emissao (mesmo dia e mes)
    const maisDezAnos = s => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return '';
        return new Date(Date.UTC(Number(m[1]) + 10, Number(m[2]) - 1, Number(m[3]))).toISOString().slice(0, 10);
    };
    const reais = c => (c < 0 ? '-' : '') + Math.floor(Math.abs(c) / 100) + ',' + String(Math.abs(c) % 100).padStart(2, '0');

    // ctx: { dataEmi (AAAA-MM-DD) }. As checagens de soma, liquido e ordem so rodam sem erro de formato.
    function validar(x, ctx) {
        const n = normalizar(x);
        if (!temFat(n) && n.dup.length === 0) return [];
        const dataEmi = t(ctx && ctx.dataEmi);
        const erros = [];
        const add = m => erros.push('Cobrança: ' + m);
        const f = n.fat;

        // fatura
        let fatOk = true;
        if (f.nFat === '' || f.vOrig === '' || f.vLiq === '') { add('informe o número, o valor original e o valor líquido da fatura (rejeição 905).'); fatOk = false; }
        if (TX().txt(f.nFat).length > 60) { add('o número da fatura deve ter de 1 a 60 caracteres.'); fatOk = false; }
        const NOMES = { vOrig: 'o valor original', vDesc: 'o desconto', vLiq: 'o valor líquido' };
        const c = {};
        ['vOrig', 'vDesc', 'vLiq'].forEach(k => {
            if (f[k] === '') return;
            c[k] = NI().centavos(f[k]);
            if (c[k] === null) { add(NOMES[k] + ' da fatura deve ser ' + FMT_DIN + '.'); fatOk = false; }
        });
        if (fatOk) {
            const desc = f.vDesc === '' ? 0 : c.vDesc;
            if (desc > c.vOrig) add('o desconto da fatura não pode ser maior que o valor original (rejeição 901).');
            else if (c.vLiq !== c.vOrig - desc) add('o valor líquido da fatura deve ser o valor original menos o desconto (R$ ' + reais(c.vOrig - desc) + ') (rejeição 902).');
        }

        // duplicatas
        if (n.dup.length > MAX_DUP) add('no máximo ' + MAX_DUP + ' duplicatas.');
        let dupOk = true;
        const venc = [];   // vencimento valido de cada duplicata (ou '')
        const valores = [];
        n.dup.forEach((d, i) => {
            const pre = 'duplicata ' + (i + 1) + ': ';
            const esperado = String(i + 1).padStart(3, '0');
            if (d.nDup !== esperado) { add(pre + 'o número deve ser ' + esperado + '; use 3 algarismos em sequência: 001, 002, 003... (rejeição 852).'); dupOk = false; }
            if (!dataReal(d.dVenc)) { add(pre + 'informe o vencimento (dia/mês/ano válidos).'); dupOk = false; venc.push(''); }
            else venc.push(d.dVenc);
            const v = d.vDup === '' ? null : NI().centavos(d.vDup);
            if (v === null || v === 0) { add(pre + 'o valor deve ser maior que zero, em reais, com até 13 inteiros e 2 casas decimais.'); dupOk = false; }
            valores.push(v);
        });
        if (dupOk) {
            const limite = maisDezAnos(dataEmi);
            n.dup.forEach((d, i) => {
                const pre = 'duplicata ' + (i + 1) + ': ';
                if (dataEmi !== '' && d.dVenc < dataEmi) add(pre + 'o vencimento não pode ser antes da emissão da nota (rejeição 900).');
                if (i > 0 && d.dVenc < n.dup[i - 1].dVenc) add(pre + 'o vencimento não pode ser antes do da duplicata anterior (rejeição 850).');
                if (limite !== '' && d.dVenc > limite) add(pre + 'o vencimento passa de 10 anos da emissão (rejeição 797).');
            });
            if (dataEmi !== '' && n.dup.length === 1 && n.dup[0].dVenc === dataEmi)
                add('uma única duplicata com vencimento no dia da emissão é pagamento à vista; retire a cobrança (rejeição 853).');
            if (fatOk && n.dup.length > 0) {
                const soma = valores.reduce((a, v) => a + v, 0);
                if (soma !== c.vLiq) add('a soma das duplicatas (R$ ' + reais(soma) + ') deve ser igual ao valor líquido da fatura (R$ ' + reais(c.vLiq) + ') (rejeição 851).');
            }
        }
        return erros;
    }

    // Para o XML (supoe validar sem erro): valores em centavos; fat so se algum campo existir; vDesc so se informado.
    function paraXml(x) {
        const n = normalizar(x);
        if (!temFat(n) && n.dup.length === 0) return null;
        const out = {};
        if (temFat(n)) {
            out.fat = { nFat: n.fat.nFat, vOrig: NI().centavos(n.fat.vOrig), vLiq: NI().centavos(n.fat.vLiq) };
            if (n.fat.vDesc !== '') out.fat.vDesc = NI().centavos(n.fat.vDesc);
        }
        out.dup = n.dup.map(d => ({ nDup: d.nDup, dVenc: d.dVenc, vDup: NI().centavos(d.vDup) }));
        return out;
    }

    // Parcelas em aberto do pedido (mesma regra do Financeiro: nem Pago nem Cancelado), por vencimento; so quando o usuario pede.
    // A fatura sai com valor original = liquido = soma; o numero da fatura e do usuario. Nada e validado aqui.
    function dosFinanceiro(contasReceber, pedidoId) {
        const lista = Array.isArray(contasReceber) ? contasReceber : [];
        const alvo = t(typeof pedidoId === 'number' ? String(pedidoId) : pedidoId);
        const abertas = alvo === '' ? [] : lista.filter(c => objeto(c) && c.pedido_id != null && String(c.pedido_id).trim() === alvo && c.status !== 'Pago' && c.status !== 'Cancelado');
        if (!abertas.length) return { cobranca: normalizar({}), qtd: 0, aviso: 'Este pedido não tem parcelas em aberto no Financeiro.' };
        const venc = c => { const m = /^\d{4}-\d{2}-\d{2}/.exec(t(c.data_vencimento)); return m ? m[0] : ''; };
        const ord = abertas.map((c, i) => ({ c, i, v: venc(c) }))
            .sort((a, b) => (a.v === b.v ? a.i - b.i : a.v === '' ? 1 : b.v === '' ? -1 : (a.v < b.v ? -1 : 1)));
        const positivas = ord.filter(o => Math.round((Number(o.c.valor) || 0) * 100) > 0);
        const ignoradas = ord.length - positivas.length;
        if (!positivas.length) return { cobranca: normalizar({}), qtd: 0, aviso: 'As parcelas em aberto deste pedido não têm valor maior que zero.' };
        let soma = 0;
        const dup = positivas.map((o, i) => {
            const cent = Math.round((Number(o.c.valor) || 0) * 100);
            soma += cent;
            return { nDup: String(i + 1).padStart(3, '0'), dVenc: o.v, vDup: reais(cent) };
        });
        return { cobranca: { fat: { nFat: '', vOrig: reais(soma), vDesc: '', vLiq: reais(soma) }, dup }, qtd: dup.length, aviso: ignoradas ? ignoradas + (ignoradas === 1 ? ' parcela com valor zero ou negativo foi ignorada.' : ' parcelas com valor zero ou negativo foram ignoradas.') : '' };
    }

    const api = { MAX_DUP, normalizar, vazia, validar, paraXml, dosFinanceiro };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaCobrancaCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
