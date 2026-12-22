'use strict';
// Nucleo dos eventos da NF-e 4.00 (modelo 55): cancelamento (110111), carta de correcao (110110) e inutilizacao de numeracao.
// So funcoes puras — sem DOM, sem db, sem rede, sem relogio (data/hora entram como parametro). Monta os XMLs SEM assinatura:
// o servidor assina (<infEvento>/<infInut>), valida no XSD oficial e envia. Elementos e ordem: XSD oficial em
// servidor/schemas/nfe-evento-canc, nfe-evento-cce e nfe (leiauteInutNFe). Textos livres passam pelo mesmo sanitizador
// Latin-1 / escape da NF-e (NfeXmlCore.txt / esc). Somente homologacao (tpAmb 2).
//
// montarX(...) -> { xml, id } | { erros: [mensagens] }
// aplicarCancelamento / aplicarCce recebem o retorno do servidor:
//   { resultado: 'registrado'|'rejeitado'|'duplicidade'|'desconhecido'|'nao_enviado', cStat, xMotivo, protocolo, dhRegEvento, xml_proc }
// e SO gravam em 'registrado'. Devolvem { gravou: true, ... } ou { gravou: false, motivo, mensagem }, com motivo:
//   'rejeitado' | 'duplicidade' | 'desconhecido' | 'nao_enviado' (resultado do servidor, nada gravado; duplicidade/desconhecido
//   pedem "Verificar na SEFAZ"), 'nao_autorizada' (tentativa nao esta autorizada), 'ja_cancelada', 'cancelada' (CC-e em nota cancelada),
//   'limite' (CC-e: 20 cartas ja registradas), 'duplicada' (CC-e: essa sequencia ja esta guardada).
// Global: NfeEventoCore.
(function (raiz) {

    const XC = typeof require === 'function' ? require('./nfe-xml-core.js') : raiz.NfeXmlCore;
    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    const { esc, txt } = XC;

    const NS = 'http://www.portalfiscal.inf.br/nfe';
    const MAX_CCE = 20;
    const MAX_FAIXA = 10000;
    const PRAZO_CANC_H = 24;
    const MSG_SEM_INUT = 'Este estado não tem mais o serviço de inutilização (desde 11/11/2026).';
    // Texto fixo das condicoes de uso (2o valor, sem acentos, do enum xCondUso de e110110_v1.00.xsd).
    const COND_USO = 'A Carta de Correcao e disciplinada pelo paragrafo 1o-A do art. 7o do Convenio S/N, de 15 de dezembro de 1970 e pode ser utilizada para regularizacao de erro ocorrido na emissao de documento fiscal, desde que o erro nao esteja relacionado com: I - as variaveis que determinam o valor do imposto tais como: base de calculo, aliquota, diferenca de preco, quantidade, valor da operacao ou da prestacao; II - a correcao de dados cadastrais que implique mudanca do remetente ou do destinatario; III - a data de emissao ou de saida.';
    const UF_COD = { RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28, BA: 29,
        MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53 };
    const UF_SEM_INUT = ['AC', 'BA', 'SP'];

    const t = v => String(v == null ? '' : v).trim();
    const soDig = v => String(v == null ? '' : v).replace(/\D/g, '');
    const el = (n, v) => '<' + n + '>' + esc(v) + '</' + n + '>';
    const p2 = n => String(n).padStart(2, '0');
    const inteiro = v => { const s = t(v); return /^\d+$/.test(s) ? Number(s) : NaN; };
    const ufSigla = uf => t(uf).toUpperCase();
    const dataValida = d => d instanceof Date && !isNaN(d);

    function ufSemInutilizacao(uf) { return UF_SEM_INUT.indexOf(ufSigla(uf)) >= 0; }

    // ---------- eventos (cancelamento / CC-e) ----------
    // dhEvento: instante exato em -03:00, SEM margem para tras (a SEFAZ recusa evento anterior a autorizacao). Com dhRecbto
    // (autorizacao, ISO com fuso) o evento nunca fica antes dela: dhEvento = max(dhEvento, dhRecbto).
    function dhEventoFmt(dhEvento, dhRecbto) {
        let ms = dhEvento.getTime();
        const rec = Date.parse(t(dhRecbto));
        if (!isNaN(rec) && rec > ms) ms = rec;
        const l = new Date(ms - 3 * 3600 * 1000);
        return l.getUTCFullYear() + '-' + p2(l.getUTCMonth() + 1) + '-' + p2(l.getUTCDate())
            + 'T' + p2(l.getUTCHours()) + ':' + p2(l.getUTCMinutes()) + ':' + p2(l.getUTCSeconds()) + '-03:00';
    }

    function montarEvento({ tpEvento, chave, cnpj, nSeq, dhEvento, dhRecbto, det }) {
        const id = 'ID' + tpEvento + chave + p2(nSeq);
        const xml = '<evento xmlns="' + NS + '" versao="1.00"><infEvento Id="' + id + '">'
            + el('cOrgao', chave.slice(0, 2)) + el('tpAmb', '2') + el('CNPJ', cnpj) + el('chNFe', chave)
            + el('dhEvento', dhEventoFmt(dhEvento, dhRecbto)) + el('tpEvento', tpEvento) + el('nSeqEvento', String(nSeq)) + el('verEvento', '1.00')
            + '<detEvento versao="1.00">' + det + '</detEvento></infEvento></evento>';
        return { xml, id };
    }

    function validarBase(a, erros) {
        if (!CC.RE_CHAVE.test(CC.normalizarChave(a.chave))) erros.push('Chave de acesso inválida (44 caracteres, letras e números).');
        if (!CC.valido(a.cnpj)) erros.push('CNPJ do emitente inválido.');
        if (!dataValida(a.dhEvento)) erros.push('Data/hora do evento inválida.');
    }

    function montarCancelamento(a) {
        a = a || {};
        const erros = [];
        validarBase(a, erros);
        const nSeq = a.nSeq == null ? 1 : inteiro(a.nSeq);
        if (!(nSeq >= 1 && nSeq <= 20)) erros.push('Sequência do evento inválida.');
        const nProt = t(a.nProt);
        if (!/^\d{15}$/.test(nProt)) erros.push('Protocolo de autorização inválido (15 dígitos).');
        const just = txt(a.justificativa);
        if (just.length < 15 || just.length > 255) erros.push('A justificativa do cancelamento deve ter de 15 a 255 caracteres.');
        if (erros.length) return { erros };
        return montarEvento({ tpEvento: '110111', chave: CC.normalizarChave(a.chave), cnpj: CC.normalizar(a.cnpj), nSeq, dhEvento: a.dhEvento, dhRecbto: a.dhRecbto,
            det: el('descEvento', 'Cancelamento') + el('nProt', nProt) + el('xJust', just) });
    }

    function montarCce(a) {
        a = a || {};
        const erros = [];
        validarBase(a, erros);
        const nSeq = inteiro(a.nSeq);
        if (!(nSeq >= 1 && nSeq <= MAX_CCE)) erros.push('Sequência da carta de correção inválida (1 a 20).');
        const corr = txt(a.correcao);
        if (corr.length < 15 || corr.length > 1000) erros.push('A correção deve ter de 15 a 1000 caracteres.');
        if (erros.length) return { erros };
        return montarEvento({ tpEvento: '110110', chave: CC.normalizarChave(a.chave), cnpj: CC.normalizar(a.cnpj), nSeq, dhEvento: a.dhEvento, dhRecbto: a.dhRecbto,
            det: el('descEvento', 'Carta de Correcao') + el('xCorrecao', corr) + el('xCondUso', COND_USO) });
    }

    // Embrulha o <evento> (assinado) no lote do evento: <envEvento versao="1.00"><idLote/>...</envEvento>.
    function envolverLote(eventoXml, idLote) {
        const corpo = String(eventoXml).replace(/^\s*<\?xml[^>]*\?>\s*/, '');
        return '<envEvento xmlns="' + NS + '" versao="1.00"><idLote>' + soDig(idLote) + '</idLote>' + corpo + '</envEvento>';
    }

    // ---------- inutilizacao ----------
    function montarInutilizacao(a) {
        a = a || {};
        const erros = [];
        const sigla = ufSigla(a.uf);
        const cUF = UF_COD[sigla];
        if (!cUF) erros.push('UF inválida.');
        else if (ufSemInutilizacao(sigla)) return { erros: [MSG_SEM_INUT] };
        if (!CC.valido(a.cnpj)) erros.push('CNPJ do emitente inválido.');
        const ano = t(a.ano);
        if (!/^\d{2}$/.test(ano)) erros.push('Ano inválido (2 dígitos).');
        const serie = inteiro(a.serie);
        if (!(serie >= 0 && serie <= 999)) erros.push('Série inválida (0 a 999).');
        const ini = inteiro(a.inicio), fim = inteiro(a.fim);
        if (!(ini >= 1 && ini <= 999999999) || !(fim >= 1 && fim <= 999999999)) erros.push('Número inicial e final devem ser inteiros de 1 a 999999999.');
        else if (fim < ini) erros.push('O número final não pode ser menor que o inicial.');
        else if (fim - ini + 1 > MAX_FAIXA) erros.push('A faixa não pode ter mais de 10.000 números.');
        const just = txt(a.justificativa);
        if (just.length < 15 || just.length > 255) erros.push('A justificativa deve ter de 15 a 255 caracteres.');
        if (erros.length) return { erros };
        const cnpj = CC.normalizar(a.cnpj);
        const id = 'ID' + cUF + ano + cnpj + '55' + String(serie).padStart(3, '0') + String(ini).padStart(9, '0') + String(fim).padStart(9, '0');
        const xml = '<inutNFe xmlns="' + NS + '" versao="4.00"><infInut Id="' + id + '">'
            + el('tpAmb', '2') + el('xServ', 'INUTILIZAR') + el('cUF', String(cUF)) + el('ano', ano) + el('CNPJ', cnpj) + el('mod', '55')
            + el('serie', String(serie)) + el('nNFIni', String(ini)) + el('nNFFin', String(fim)) + el('xJust', just)
            + '</infInut></inutNFe>';
        return { xml, id };
    }

    // Recusa faixa invertida/grande/invalida, com numero ja usado (usados: Set de numeros da MESMA serie) ou que cruze uma
    // inutilizacao existente da mesma serie ([{ serie, inicio, fim }]). null = pode inutilizar.
    function conflitoFaixa(faixa, usados, inutilizacoes) {
        const f = faixa || {};
        const ini = inteiro(f.inicio), fim = inteiro(f.fim);
        if (!(ini >= 1 && ini <= 999999999) || !(fim >= 1 && fim <= 999999999)) return 'Informe o número inicial e o final (inteiros de 1 a 999999999).';
        if (!(inteiro(f.serie) >= 0 && inteiro(f.serie) <= 999)) return 'Série inválida (0 a 999).';
        if (fim < ini) return 'O número final não pode ser menor que o inicial.';
        if (fim - ini + 1 > MAX_FAIXA) return 'A faixa não pode ter mais de 10.000 números.';
        const serie = inteiro(f.serie);
        const us = usados instanceof Set ? usados : new Set(usados || []);
        if (us.size) {
            for (let n = ini; n <= fim; n++) if (us.has(n)) return 'O número ' + n + ' já foi usado em uma NF-e deste sistema e não pode ser inutilizado.';
        }
        for (const i of (inutilizacoes || [])) {
            if (inteiro(i.serie) !== serie) continue;
            if (ini <= inteiro(i.fim) && fim >= inteiro(i.inicio)) return 'Esta faixa se sobrepõe a uma inutilização já feita (' + i.inicio + ' a ' + i.fim + ').';
        }
        return null;
    }

    // ---------- regras da tentativa ----------
    // dhRecbto: data/hora da autorizacao (ISO com fuso). dentro = 24 h ou menos; dentro:null = data ilegivel.
    function prazoCancelamento(dhRecbto, agora) {
        const ini = Date.parse(t(dhRecbto));
        const fim = agora instanceof Date ? agora.getTime() : Date.parse(agora);
        if (isNaN(ini) || isNaN(fim)) return { dentro: null, horas: null };
        const horas = (fim - ini) / 3600000;
        return { dentro: horas <= PRAZO_CANC_H, horas };
    }

    // Proxima sequencia da CC-e: so as cartas REGISTRADAS ficam em tentativa.cces, entao rejeitada nao consome numero. null = limite (20).
    function proximaSeqCce(tentativa) {
        const lista = (tentativa && tentativa.cces) || [];
        const n = lista.reduce((m, c) => Math.max(m, Number(c.seq) || 0), 0) + 1;
        return n > MAX_CCE ? null : n;
    }

    const MSG_NAO_GRAVOU = {
        rejeitado: 'A SEFAZ recusou o evento.',
        duplicidade: 'A SEFAZ informa que este evento já existe. Verifique na SEFAZ.',
        desconhecido: 'Não foi possível saber se a SEFAZ registrou o evento. Verifique na SEFAZ.',
        nao_enviado: 'O evento não chegou à SEFAZ.',
    };
    const recusa = (motivo, mensagem, retorno) => ({ gravou: false, motivo, mensagem: mensagem || MSG_NAO_GRAVOU[motivo] || '', cStat: retorno && retorno.cStat, xMotivo: retorno && retorno.xMotivo });
    const iso = d => (d instanceof Date && !isNaN(d) ? d : new Date()).toISOString();

    function aplicarCancelamento(tentativa, retorno, agora, justificativa) {
        const r = retorno || {};
        if (!tentativa || tentativa.status === 'cancelada') return recusa('ja_cancelada', 'Esta NF-e já está cancelada.', r);
        if (tentativa.status !== 'autorizada') return recusa('nao_autorizada', 'Só é possível cancelar uma NF-e autorizada.', r);
        if (r.resultado !== 'registrado') return recusa(r.resultado || 'desconhecido', null, r);
        tentativa.cancelamento = { status: 'cancelada', protocolo: t(r.protocolo), dh: t(r.dhRegEvento) || iso(agora),
            justificativa: txt(justificativa != null ? justificativa : r.justificativa), xml_proc: r.xml_proc || '', cStat: r.cStat, xMotivo: r.xMotivo };
        tentativa.status = 'cancelada';
        return { gravou: true, cancelamento: tentativa.cancelamento };
    }

    // nSeq: a sequencia que foi ENVIADA (senao retorno.nSeq, senao a proxima livre).
    function aplicarCce(tentativa, retorno, texto, agora, nSeq) {
        const r = retorno || {};
        if (!tentativa) return recusa('nao_autorizada', 'Só é possível enviar carta de correção a uma NF-e autorizada.', r);
        if (tentativa.status === 'cancelada') return recusa('cancelada', 'Nota cancelada: não aceita carta de correção.', r);
        if (tentativa.status !== 'autorizada') return recusa('nao_autorizada', 'Só é possível enviar carta de correção a uma NF-e autorizada.', r);
        const dado = nSeq != null ? inteiro(nSeq) : r.nSeq != null ? inteiro(r.nSeq) : null;
        const seq = dado != null ? dado : proximaSeqCce(tentativa);
        if (seq == null || !(seq >= 1 && seq <= MAX_CCE)) return recusa('limite', 'Esta NF-e já tem 20 cartas de correção (o máximo).', r);
        if (r.resultado !== 'registrado') {
            // recusa final da SEFAZ: a pendencia dessa sequencia sai e o usuario pode digitar outro texto (a sequencia continua livre)
            if (r.resultado === 'rejeitado' && tentativa.cce_pendente && Number(tentativa.cce_pendente.seq) === seq) delete tentativa.cce_pendente;
            return recusa(r.resultado || 'desconhecido', null, r);
        }
        if ((tentativa.cces || []).some(c => Number(c.seq) === seq)) return recusa('duplicada', 'Esta carta de correção já está registrada.', r);
        const cce = { seq, texto: txt(texto), protocolo: t(r.protocolo), dh: t(r.dhRegEvento) || iso(agora), xml_proc: r.xml_proc || '' };
        tentativa.cces = (tentativa.cces || []).concat([cce]);
        delete tentativa.cce_pendente;
        return { gravou: true, seq, cce };
    }

    // CC-e com resposta incerta (desconhecido): guarda { seq, texto } na tentativa para a proxima tentativa REUSAR a mesma sequencia e o mesmo texto.
    function marcarCcePendente(tentativa, seq, texto, agora) {
        if (!tentativa) return null;
        tentativa.cce_pendente = { seq: Number(seq), texto: txt(texto), em: iso(agora) };
        return tentativa.cce_pendente;
    }
    // Sequencia da CC-e a enviar: a pendente (mesma sequencia, mesmo texto) ou a proxima livre. null = limite (20).
    function proximaCce(tentativa) {
        const p = tentativa && tentativa.cce_pendente;
        if (p && Number(p.seq) >= 1 && Number(p.seq) <= MAX_CCE && !((tentativa.cces || []).some(c => Number(c.seq) === Number(p.seq)))) return { seq: Number(p.seq), texto: p.texto, retentativa: true };
        const seq = proximaSeqCce(tentativa);
        return seq == null ? null : { seq, texto: '', retentativa: false };
    }
    // 573 em CC-e: a carta nº seq ja existe na SEFAZ. Guarda localmente (sem XML/protocolo) e limpa a pendencia; a proxima usa seq+1.
    function aplicarCceDuplicidade(tentativa, texto, agora, nSeq) {
        if (!tentativa) return recusa('nao_autorizada', 'Só é possível enviar carta de correção a uma NF-e autorizada.', {});
        if (tentativa.status === 'cancelada') return recusa('cancelada', 'Nota cancelada: não aceita carta de correção.', {});
        if (tentativa.status !== 'autorizada') return recusa('nao_autorizada', 'Só é possível enviar carta de correção a uma NF-e autorizada.', {});
        const seq = inteiro(nSeq);
        if (!(seq >= 1 && seq <= MAX_CCE)) return recusa('limite', 'Sequência da carta de correção inválida (1 a 20).', {});
        if ((tentativa.cces || []).some(c => Number(c.seq) === seq)) { delete tentativa.cce_pendente; return recusa('duplicada', 'Esta carta de correção já está registrada.', {}); }
        const cce = { seq, texto: txt(texto), protocolo: '', dh: iso(agora), xml_proc: '', confirmada_por_duplicidade: true };
        tentativa.cces = (tentativa.cces || []).concat([cce]);
        delete tentativa.cce_pendente;
        return { gravou: true, seq, cce };
    }

    // ---------- documento da carta ----------
    const h = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    function cceHtml({ tentativa, cce, empresa }) {
        tentativa = tentativa || {}; cce = cce || {}; empresa = empresa || {};
        const linha = (r, v) => '<tr><th>' + r + '</th><td>' + h(v) + '</td></tr>';
        return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Carta de Correção Eletrônica</title>'
            + '<style>body{font-family:Arial,sans-serif;margin:24px;color:#111}h1{font-size:20px}table{border-collapse:collapse;width:100%;margin:12px 0}'
            + 'th,td{border:1px solid #999;padding:6px 8px;text-align:left;font-size:13px;vertical-align:top}th{width:28%;background:#f2f2f2}'
            + '.corr{white-space:pre-wrap}.cond{font-size:11px;color:#444}</style></head><body>'
            + '<h1>Carta de Correção Eletrônica</h1><table>'
            + linha('Emitente', empresa.razao_social || empresa.nome || '') + linha('CNPJ', empresa.cnpj || '')
            + linha('NF-e', (tentativa.numero != null ? 'Nº ' + tentativa.numero : '') + (tentativa.serie != null ? ' · Série ' + tentativa.serie : ''))
            + linha('Chave de acesso', tentativa.id || '') + linha('Sequência da carta', cce.seq)
            + linha('Data do registro', cce.dh) + linha('Protocolo do evento', cce.protocolo)
            + '</table><h2>Correção</h2><p class="corr">' + h(cce.texto) + '</p>'
            + '<h2>Condições de uso</h2><p class="cond">' + h(COND_USO) + '</p></body></html>';
    }

    // Numeros da serie ja consumidos no ambiente: tentativas dos pedidos (ped.nfe_tentativas), notas NF-e do SCTech (origem
    // 'sctech_nfe') e faixas inutilizadas (homologadas, mesmo ambiente; limitadas a 10.000 numeros cada).
    function numerosUsados(o) {
        o = o || {};
        const s = new Set(), serie = Number(o.serie), amb = o.ambiente || 'homologacao';
        (o.pedidos || []).forEach(p => (Array.isArray(p && p.nfe_tentativas) ? p.nfe_tentativas : []).forEach(x => {
            if (x && typeof x === 'object' && x.id && Number(x.serie) === serie && x.ambiente === amb) s.add(Number(x.numero));
        }));
        (o.notas || []).forEach(n => { if (n && n.tipo === 'nfe' && n.origem === 'sctech_nfe' && Number(n.serie) === serie && n.ambiente === amb) s.add(Number(n.numero)); });
        (o.inutilizacoes || []).forEach(i => {
            if (!i || Number(i.serie) !== serie || (i.ambiente || 'homologacao') !== amb) return;
            const ini = Number(i.inicio), fim = Math.min(Number(i.fim), ini + 9999);
            for (let n = ini; n <= fim; n++) s.add(n);
        });
        return s;
    }

    const api = { numerosUsados, montarCancelamento, montarCce, montarInutilizacao, envolverLote, prazoCancelamento, proximaSeqCce, ufSemInutilizacao,
        conflitoFaixa, aplicarCancelamento, aplicarCce, marcarCcePendente, proximaCce, aplicarCceDuplicidade, cceHtml, COND_USO, MSG_SEM_INUT, UF_COD };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NfeEventoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
