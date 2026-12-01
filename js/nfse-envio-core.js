'use strict';
// Nucleo da emissao da NFS-e sem duplicidade (entrega 3). So funcoes puras — sem DOM, sem db, sem rede.
// Cada envio de DPS vira uma "tentativa" guardada NO PEDIDO (ped.nfse_tentativas), gravada ANTES de falar com a Receita:
//   { id (idDps), numero, serie, ambiente, status, criada_em, atualizada_em, envios, erros, mensagem, chave, numero_nfse, xml_nfse, historico }
//   status: 'enviando' (saiu e ainda nao voltou) | 'desconhecido' (queda/tempo esgotado: pode ter gerado a nota)
//         | 'rejeitada' (a Receita recusou: NAO gera nota) | 'nao_enviada' (nem chegou a conectar) | 'autorizada'
//         | 'descartada' (SO quando o servidor respondeu numero_usado ao emitir: nada saiu; nao reutilizar)
//         | 'conflito' (a Receita tem nota com este Id que nao confere com o pedido: bloqueado, sem reenvio e sem numero novo)
// Regras (decidir):
//   1. tentativa 'enviando' recente (outra aba/clique duplo)      -> aguardar
//   2. 'enviando' antiga ou 'desconhecido'                         -> consultar a Receita ANTES de qualquer envio
//   3. ultima tentativa 'rejeitada'/'nao_enviada' (mesma serie e ambiente) -> reusar o MESMO numero
//   4. ultima tentativa 'autorizada' no mesmo ambiente             -> ja_autorizada (so emite outra se o usuario confirmar)
//   5. senao                                                       -> novo numero (reservado antes do envio)
// Global: NfseEnvioCore.
(function (raiz) {

    const ENVIANDO_RECENTE_MS = 2 * 60 * 1000;   // "enviando" mais novo que isto: ainda pode estar em andamento (outra janela)
    const FINAIS = ['autorizada', 'rejeitada', 'nao_enviada'];
    const iso = ms => new Date(ms).toISOString();
    const cabeca = (a, ms) => ({ em: iso(ms), status: a.status, mensagem: a.mensagem || '' });

    function tentativas(ped) {
        return Array.isArray(ped && ped.nfse_tentativas) ? ped.nfse_tentativas.filter(t => t && typeof t === 'object' && t.id) : [];
    }

    // ctx: { serie:'1', ambiente:'testes'|'producao', agora:ms }
    function decidir(ped, ctx) {
        ctx = ctx || {};
        const agora = Number.isFinite(ctx.agora) ? ctx.agora : Date.now();
        const lista = tentativas(ped);
        for (const t of lista) {
            if (t.status === 'enviando') {
                const idade = agora - Date.parse(t.atualizada_em || t.criada_em || 0);
                if (idade >= 0 && idade < ENVIANDO_RECENTE_MS) return { acao: 'aguardar', tentativa: t };
            }
        }
        const conf = lista.find(t => t.status === 'conflito');
        if (conf) return { acao: 'conflito', tentativa: conf };
        const pend = lista.find(t => t.status === 'enviando' || t.status === 'desconhecido');
        if (pend) return { acao: 'consultar', tentativa: pend };
        const ultima = lista[lista.length - 1];
        if (ultima && (ultima.status === 'rejeitada' || ultima.status === 'nao_enviada')
            && String(ultima.serie) === String(ctx.serie) && ultima.ambiente === ctx.ambiente) return { acao: 'reusar', tentativa: ultima };
        if (ultima && ultima.status === 'autorizada' && ultima.ambiente === ctx.ambiente) return { acao: 'ja_autorizada', tentativa: ultima };
        return { acao: 'novo' };
    }

    // Grava (na memoria do pedido) que vai enviar: cria a tentativa ou reabre a existente (mesmo id) como 'enviando'.
    function iniciar(ped, dados, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        if (!Array.isArray(ped.nfse_tentativas)) ped.nfse_tentativas = [];
        let t = ped.nfse_tentativas.find(x => x && x.id === dados.id);
        if (!t) {
            t = { id: dados.id, numero: dados.numero, serie: String(dados.serie), ambiente: dados.ambiente, tomador_doc: dados.tomador_doc || '', v_serv: dados.v_serv || '', status: 'enviando',
                criada_em: iso(agora), atualizada_em: iso(agora), envios: 0, erros: [], mensagem: '', chave: '', numero_nfse: '', xml_nfse: '', historico: [] };
            ped.nfse_tentativas.push(t);
        }
        t.status = 'enviando'; t.atualizada_em = iso(agora); t.envios = (t.envios || 0) + 1; t.erros = []; t.mensagem = '';
        return t;
    }

    // Aplica o resultado do servidor local. resultado: { resultado:'autorizada'|'rejeitada'|'desconhecido'|'nao_enviada', ... }
    function aplicar(t, r, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        const res = r && r.resultado;
        t.atualizada_em = iso(agora);
        t.erros = [];
        t.mensagem = '';
        if (res === 'autorizada') {
            t.status = 'autorizada';
            t.chave = r.chave || t.chave || '';
            t.numero_nfse = r.numero || t.numero_nfse || '';
            if (r.xmlNfse) t.xml_nfse = r.xmlNfse;
            if (r.mensagem) t.mensagem = r.mensagem;
        } else if (res === 'rejeitada') {
            t.status = 'rejeitada';
            t.erros = Array.isArray(r.erros) ? r.erros : [];
            t.mensagem = r.motivo === 'certificado' ? 'Certificado recusado pela Receita (TLS).' : '';
        } else if (res === 'nao_enviada' && r.codigo === 'numero_usado') {
            t.status = 'descartada';   // o numero ja pertence a outro pedido: nunca mais reutilizar; a proxima emissao reserva outro
            t.mensagem = r.mensagem || 'Número da DPS já usado por outro pedido.';
        } else if (res === 'nao_enviada') {
            t.status = 'nao_enviada';
            t.mensagem = r.mensagem || 'A nota não foi enviada.';
        } else {
            t.status = 'desconhecido';   // qualquer resposta que nao seja um desfecho claro continua "pode ter gerado"
            t.mensagem = (r && r.mensagem) || 'Não foi possível saber se a Receita gerou a nota.';
        }
        t.historico = (t.historico || []).concat([cabeca(t, agora)]).slice(-20);
        return t;
    }

    // Resultado da consulta HEAD/GET /dps: { existe:true, chave, numero, xmlNfse } | { existe:false } | { existe:null, mensagem }
    // existe:true vira autorizada; existe:false libera reenviar com o mesmo numero ('nao_enviada' = a Receita nao tem essa DPS);
    // existe:null NAO muda nada (continua pendente e bloqueando novo envio).
    // A nota achada so e anexada se a NFS-e CONFERE com esta tentativa: Id da DPS dentro dela, CPF/CNPJ do tomador e vServ.
    // Existe mas sem XML para conferir -> continua pendente (nao reenvia). Existe e nao confere -> 'conflito' (bloqueia, sem novo numero).
    const MSG_CONFLITO = 'A Receita já tem uma nota com este número que não confere com este pedido. Não reenvie; confira no Consulta Pública e fale com o suporte.';
    function confere(t, xml) {
        const idm = /<infDPS[^>]*\sId="(DPS\d{42})"/.exec(xml || '');
        if (!idm || idm[1] !== t.id) return false;
        const tm = /<toma>\s*<(?:CPF|CNPJ)>(\d+)</.exec(xml);
        const vm = /<vServ>\s*([\d.]+)\s*<\/vServ>/.exec(xml);
        if (t.tomador_doc && (!tm || tm[1] !== t.tomador_doc)) return false;
        if (t.v_serv && (!vm || vm[1] !== t.v_serv)) return false;
        return true;
    }
    function aplicarConsulta(t, c, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        if (!c || c.existe === null || c.existe === undefined) return { mudou: false, existe: null };
        if (c.existe && !c.xmlNfse) {
            t.mensagem = 'A Receita informa que a nota existe, mas não foi possível baixá-la para conferir. Não reenvie.';
            return { mudou: false, existe: null };
        }
        t.atualizada_em = iso(agora);
        if (c.existe && !confere(t, c.xmlNfse)) {
            t.status = 'conflito';
            t.mensagem = MSG_CONFLITO;
            t.erros = [];
            t.historico = (t.historico || []).concat([cabeca(t, agora)]).slice(-20);
            return { mudou: true, existe: true, conflito: true };
        }
        if (c.existe) {
            t.status = 'autorizada';
            t.chave = c.chave || t.chave || '';
            t.numero_nfse = c.numero || t.numero_nfse || '';
            if (c.xmlNfse) t.xml_nfse = c.xmlNfse;
            t.mensagem = c.mensagem || '';
            t.erros = [];
        } else {
            t.status = 'nao_enviada';
            t.mensagem = 'A Receita não tem esta DPS: a nota não foi gerada.';
            t.erros = [];
        }
        t.historico = (t.historico || []).concat([cabeca(t, agora)]).slice(-20);
        return { mudou: true, existe: !!c.existe };
    }

    const api = { decidir, iniciar, aplicar, aplicarConsulta, confere, MSG_CONFLITO, tentativas, ENVIANDO_RECENTE_MS, FINAIS };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfseEnvioCore = api;
})(typeof window !== 'undefined' ? window : null);
