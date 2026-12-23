'use strict';
// Nucleo do cancelamento e da substituicao da NFS-e. So funcoes puras — sem DOM, sem db, sem rede.
// Partes: o pedido de registro de evento 101101 (cancelamento), a orientacao por codigo de erro da Receita e os estados do
// cancelamento guardados NA tentativa (t.cancelamento), gravados ANTES de falar com a Receita.
//   t.cancelamento = { status:'enviando'|'desconhecido'|'rejeitada'|'cancelada'|'substituida', cMotivo, xMotivo, por, por_id, envios, incerta,
//                      erros, mensagem, dh, xml_evento, confirmada_por_consulta, substituida_por, numero_nova, criada_em, atualizada_em, historico }
// A tentativa continua status 'autorizada' (a NFS-e foi emitida); quem diz que ela esta inativa e t.cancelamento (NfseEnvioCore.inativa).
// Global: NfseCancelCore.
(function (raiz) {

    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    const DPS = typeof require === 'function' ? require('./nfse-dps-core.js') : raiz.NfseDpsCore;
    const ENV = typeof require === 'function' ? require('./nfse-envio-core.js') : raiz.NfseEnvioCore;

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


    // ---------- estados do cancelamento ----------
    const MSG_SEM_EVENTO = 'A Receita não tem o cancelamento desta nota: pode tentar de novo.';
    const MSG_OUTRO_EVENTO = tipo => 'Esta NFS-e já tem outro evento registrado (tipo ' + String(tipo || '?') + ', ex.: substituição). Confira no Emissor Nacional.';
    const iso = ms => new Date(ms).toISOString();
    const idadeMs = (c, agora) => agora - Date.parse(c.atualizada_em || c.criada_em || 0);
    const cabeca = (c, ms) => ({ em: iso(ms), status: c.status, mensagem: c.mensagem || '' });
    const guardar = (c, ms) => { c.historico = (c.historico || []).concat([cabeca(c, ms)]).slice(-20); };
    const agoraDe = a => Number.isFinite(a) ? a : Date.now();

    function podeCancelar(t) {
        if (!t || t.status !== 'autorizada' || !t.chave) return { ok: false, erro: 'Só uma NFS-e autorizada, com chave de acesso, pode ser cancelada.' };
        const c = t.cancelamento;
        if (c && c.status === 'cancelada') return { ok: false, erro: 'Esta NFS-e já está cancelada.' };
        if (c && c.status === 'substituida') return { ok: false, erro: 'Esta NFS-e já foi substituída.' };
        if (c && c.status === 'outro_evento') return { ok: false, erro: c.mensagem || MSG_OUTRO_EVENTO(c.tipo_evento) };
        if (c && (c.status === 'enviando' || c.status === 'desconhecido')) return { ok: false, erro: 'Há um cancelamento desta NFS-e sem resposta da Receita: consulte antes de tentar de novo.' };
        return { ok: true };
    }

    // Grava (na memoria da tentativa) que vai enviar o cancelamento. -> o cancelamento, ou null (nao pode / ja ha envio em andamento).
    function iniciarCancelamento(t, d, agora) {
        agora = agoraDe(agora);
        if (decidirCancelamento(t, agora).acao !== 'enviar') return null;   // so envia quando nao ha nada a consultar nem aguardar
        const ant = t.cancelamento || {};
        d = d || {};
        t.cancelamento = {
            status: 'enviando', cMotivo: String(d.cMotivo == null ? '' : d.cMotivo), xMotivo: justificativa(d.xMotivo),
            por: String(d.por || ''), por_id: d.por_id != null ? d.por_id : null,
            envios: (ant.envios || 0) + 1, incerta: ant.incerta === true, erros: [], mensagem: '',
            criada_em: ant.criada_em || iso(agora), atualizada_em: iso(agora), historico: ant.historico || [],
        };
        guardar(t.cancelamento, agora);
        return t.cancelamento;
    }

    // r: { resultado:'cancelada'|'rejeitada'|'desconhecido'|'nao_enviada', xmlEvento?, dh?, erros?, mensagem?, codigo? }
    function aplicarCancelamento(t, r, agora) {
        agora = agoraDe(agora);
        const c = t.cancelamento;
        if (!c) return { cancelada: false };
        r = r || {};
        const res = r.resultado;
        // resposta atrasada (outra aba/requisicao em voo) nao desfaz um estado final; so uma 'cancelada' confirma
        if ((c.status === 'cancelada' || c.status === 'substituida' || c.status === 'outro_evento') && !(res === 'cancelada' && c.status === 'cancelada')) return { cancelada: c.status === 'cancelada' };
        const erros = Array.isArray(r.erros) ? r.erros : [];
        c.atualizada_em = iso(agora);
        c.erros = [];
        c.mensagem = '';
        if (res === 'cancelada') {
            c.status = 'cancelada';
            c.dh = r.dh || c.dh || '';
            if (r.xmlEvento) c.xml_evento = r.xmlEvento;
            c.incerta = false;
        } else if (res === 'rejeitada' && erros.some(e => e && e.codigo === 'E0840')) {
            c.status = 'desconhecido';   // E0840: ja existe evento para a nota — pode ser o nosso: consulta antes de qualquer reenvio
            c.incerta = true;
            c.erros = erros;
            c.mensagem = 'A Receita informa que já existe um evento para esta nota. Consulte para confirmar.';
        } else if (res === 'rejeitada') {
            c.status = 'rejeitada';
            c.erros = erros;
        } else if (res === 'nao_enviada') {
            c.status = 'rejeitada';   // nem chegou a conectar: libera reenviar
            c.mensagem = r.mensagem || 'O cancelamento não foi enviado.';
        } else {
            c.status = 'desconhecido';
            c.incerta = true;
            c.mensagem = r.mensagem || 'Não foi possível saber se a Receita registrou o cancelamento.';
        }
        guardar(c, agora);
        return { cancelada: c.status === 'cancelada' };
    }

    // -> { acao:'enviar'|'consultar'|'aguardar'|'cancelada'|'substituida'|'bloqueada', erro? }
    function decidirCancelamento(t, agora) {
        agora = agoraDe(agora);
        const c = t && t.cancelamento;
        if (!c) { const p = podeCancelar(t); return p.ok ? { acao: 'enviar' } : { acao: 'bloqueada', erro: p.erro }; }
        if (c.status === 'cancelada') return { acao: 'cancelada' };
        if (c.status === 'substituida') return { acao: 'substituida' };
        if (c.status === 'outro_evento') return { acao: 'bloqueada', erro: c.mensagem || MSG_OUTRO_EVENTO(c.tipo_evento) };
        if (c.status === 'enviando') {
            const idade = idadeMs(c, agora);
            return idade >= 0 && idade < ENV.ENVIANDO_RECENTE_MS ? { acao: 'aguardar' } : { acao: 'consultar' };
        }
        if (c.status === 'desconhecido') return { acao: 'consultar' };
        if (c.status === 'rejeitada' && c.incerta) return { acao: 'consultar' };
        const p = podeCancelar(t);
        return p.ok ? { acao: 'enviar' } : { acao: 'bloqueada', erro: p.erro };
    }

    // c: { existe:true, tipo, xmlEvento?, dh? } | { existe:false } | { existe:null, mensagem }
    function aplicarConsultaEventos(t, c, agora) {
        agora = agoraDe(agora);
        const k = t.cancelamento;
        if (!k) return { mudou: false, existe: null };
        if (k.status === 'cancelada' || k.status === 'substituida' || k.status === 'outro_evento') return { mudou: false, existe: c && c.existe === true && c.tipo === '101101' ? true : null };
        if (!c || c.existe === null || c.existe === undefined) return { mudou: false, existe: null };
        const pendente = k.status === 'enviando' || k.status === 'desconhecido';
        if (pendente) k.incerta = true;
        if (c.existe) {
            if (c.tipo !== '101101') {
                // outro evento (ex.: 105102 substituicao): estado final que bloqueia; NUNCA marca substituida (a chave da nova nota e desconhecida)
                if (k.mensagem) k.mensagem_anterior = k.mensagem;
                k.status = 'outro_evento';
                k.tipo_evento = String(c.tipo || '');
                k.incerta = false; k.erros = [];
                k.mensagem = MSG_OUTRO_EVENTO(c.tipo);
                k.atualizada_em = iso(agora);
                guardar(k, agora);
                return { mudou: true, existe: true, outro_evento: true };
            }
            k.status = 'cancelada';
            k.confirmada_por_consulta = true;
            k.dh = c.dh || k.dh || '';
            if (c.xmlEvento) k.xml_evento = c.xmlEvento;
            k.incerta = false; k.erros = []; k.mensagem = '';
            k.atualizada_em = iso(agora);
            guardar(k, agora);
            return { mudou: true, existe: true };
        }
        if (!(pendente || k.incerta === true)) return { mudou: false, existe: false };
        if (!(idadeMs(k, agora) >= ENV.DESCONHECIDO_MIN_MS)) { k.mensagem = ENV.MSG_AINDA_NAO; return { mudou: false, existe: null, cedo: true }; }
        // Diferente da emissao (que mantem t.incerta), aqui o flag cai: manter faria decidir cair em 'consultar' para sempre e a nota
        // nunca mais poderia ser reenviada. E seguro: o evento de cancelamento e unico por nota (Id PRE+chave+101101 deterministico);
        // se o primeiro pedido for processado tarde, o reenvio volta E0840 -> desconhecido -> consulta acha o 101101 -> cancelada.
        k.status = 'rejeitada';
        k.incerta = false; k.erros = [];
        k.mensagem = MSG_SEM_EVENTO;
        k.atualizada_em = iso(agora);
        guardar(k, agora);
        return { mudou: true, existe: false };
    }

    // A nota antiga foi substituida por uma nova autorizada. So nota ativa; idempotente. -> true se marcou.
    // outro_evento (105102 achado antes por consulta) PODE virar substituida: a substituta autorizada e local e agora e conhecida. cancelada nunca.
    function marcarSubstituida(antiga, nova, agora) {
        agora = agoraDe(agora);
        if (!antiga || antiga.status !== 'autorizada' || !nova) return false;
        const ant = antiga.cancelamento;
        if (ant && (ant.status === 'cancelada' || ant.status === 'substituida')) return false;
        const s = nova.substitui || {};
        const c = Object.assign({}, ant || {}, {
            status: 'substituida', substituida_por: nova.chave || '', numero_nova: nova.numero_nfse || '',
            cMotivo: s.cMotivo || '', xMotivo: s.xMotivo || '', erros: [], mensagem: '', incerta: false,
            atualizada_em: iso(agora), criada_em: (ant && ant.criada_em) || iso(agora),
        });
        delete c.tipo_evento; delete c.mensagem_anterior;   // vinha de outro_evento (105102): agora se conhece a substituta
        antiga.cancelamento = c;
        guardar(c, agora);
        return true;
    }

    const api = { MOTIVOS_CANCELAMENTO, JUST_MIN, JUST_MAX, MSG_IRREVERSIVEL, idPedido, justificativa, montarPedidoCancelamento, orientacao,
        podeCancelar, iniciarCancelamento, aplicarCancelamento, decidirCancelamento, aplicarConsultaEventos, marcarSubstituida };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfseCancelCore = api;
})(typeof window !== 'undefined' ? window : null);
