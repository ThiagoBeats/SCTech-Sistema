'use strict';
// Nucleo do cancelamento e da substituicao da NFS-e. So funcoes puras — sem DOM, sem db, sem rede.
// Esta parte: o pedido de registro de evento 101101 (cancelamento) e a orientacao por codigo de erro da Receita.
// Global: NfseCancelCore.
(function (raiz) {

    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    const DPS = typeof require === 'function' ? require('./nfse-dps-core.js') : raiz.NfseDpsCore;

    const MOTIVOS_CANCELAMENTO = [
        { cod: '1', texto: 'Erro na Emissão' },
        { cod: '2', texto: 'Serviço não Prestado' },
        { cod: '9', texto: 'Outros' },
    ];
    const JUST_MIN = 15;
    const JUST_MAX = 255;
    const MSG_CARACTERES = 'Justificativa: troque os caracteres especiais (ex.: travessão “–”, aspas curvas, emojis) por caracteres comuns.';
    const MSG_IRREVERSIVEL = 'A nota será cancelada na Receita; não dá para desfazer.';

    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const el = (n, v) => '<' + n + '>' + esc(v) + '</' + n + '>';

    function idPedido(chave) { return 'PRE' + chave + '101101'; }

    function justificativa(texto) {
        return String(texto == null ? '' : texto).trim().replace(/\s*[\r\n]+\s*/g, ' ').replace(/\t+/g, ' ');
    }

    // d: { chave, cnpj, ambiente:'testes'|'producao', cMotivo, xMotivo, agora:Date }
    function montarPedidoCancelamento(d) {
        d = d || {};
        const erros = [];
        const chave = String(d.chave == null ? '' : d.chave).trim().toUpperCase();
        const doc = CC.normalizar(d.cnpj == null ? '' : d.cnpj);
        const cMotivo = String(d.cMotivo == null ? '' : d.cMotivo);
        const xMotivo = justificativa(d.xMotivo);
        if (!/^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/.test(chave)) erros.push('Cancelamento: a chave de acesso da NFS-e é inválida.');
        if (!/^(\d{11}|[0-9A-Z]{12}\d{2})$/.test(doc)) erros.push('Cancelamento: o CNPJ da empresa é inválido.');
        if (d.ambiente !== 'testes' && d.ambiente !== 'producao') erros.push('Cancelamento: ambiente inválido.');
        if (!MOTIVOS_CANCELAMENTO.some(m => m.cod === cMotivo)) erros.push('Cancelamento: escolha o motivo.');
        if (/[^ -ÿ]/.test(xMotivo)) erros.push(MSG_CARACTERES);
        else if (xMotivo.length < JUST_MIN || xMotivo.length > JUST_MAX) erros.push('Cancelamento: a justificativa deve ter de ' + JUST_MIN + ' a ' + JUST_MAX + ' caracteres.');
        if (erros.length) return { ok: false, erros };
        const id = idPedido(chave);
        const { dh } = DPS.dataHora(d.agora);
        const xml = '<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infPedReg Id="' + id + '">' +
            el('tpAmb', d.ambiente === 'producao' ? '1' : '2') + el('verAplic', DPS.VER_APLIC) + el('dhEvento', dh) +
            el(doc.length === 11 ? 'CPFAutor' : 'CNPJAutor', doc) + el('chNFSe', chave) +
            '<e101101>' + el('xDesc', 'Cancelamento de NFS-e') + el('cMotivo', cMotivo) + el('xMotivo', xMotivo) + '</e101101>' +
            '</infPedReg></pedRegEvento>';
        return { ok: true, id, xml };
    }

    // ---------- orientacao por codigo de erro da Receita ----------
    const ANALISE = 'O município exige análise fiscal para este cancelamento. Peça o cancelamento no Emissor Nacional (nfse.gov.br).';
    const CONTADOR = 'A Receita não permite o cancelamento agora (veja a mensagem dela acima). Fale com o contador.';
    const SIMPLES = 'Com o Simples Nacional/MEI, alguns campos da nota (competência, serviço, local, tomador, valor) não podem mudar na substituição. Confira com o contador.';
    const ORIENTACAO = {
        cancelamento: { E0822: ANALISE, E0823: ANALISE, E0827: CONTADOR, E0820: CONTADOR, E0844: CONTADOR,
            E0812: 'O certificado digital não é da empresa que emitiu a nota. Use o certificado da empresa.',
            E1843: 'A data e a hora do computador estão adiantadas. Acerte o relógio e tente de novo.',
            E0824: 'A Receita não deixa cancelar esta nota: ela foi emitida sem tomador identificado (veja a regra do município). Fale com o contador.',
        },
        substituicao: {
            E0046: 'Esta NFS-e já está cancelada: não pode ser substituída.',
            E0050: 'O prazo do município para substituir esta NFS-e acabou. Fale com o contador.',
            E0068: 'Há uma análise fiscal pendente para esta NFS-e. Fale com o contador.',
            E0059: SIMPLES, E0060: SIMPLES, E0061: SIMPLES, E0062: SIMPLES, E0063: SIMPLES, E0064: SIMPLES,
        },
    };

    function orientacao(erros, contexto) {
        const tabela = ORIENTACAO[contexto] || {};
        const out = [];
        for (const e of Array.isArray(erros) ? erros : []) {
            const txt = e && tabela[e.codigo];
            if (txt && !out.includes(txt)) out.push(txt);
        }
        return out;
    }

    const api = { MOTIVOS_CANCELAMENTO, JUST_MIN, JUST_MAX, MSG_IRREVERSIVEL, idPedido, justificativa, montarPedidoCancelamento, orientacao };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfseCancelCore = api;
})(typeof window !== 'undefined' ? window : null);
