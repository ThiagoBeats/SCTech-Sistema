'use strict';
// Nucleo da emissao da NFS-e sem duplicidade (entrega 3). So funcoes puras — sem DOM, sem db, sem rede.
// Cada envio de DPS vira uma "tentativa" guardada NO PEDIDO (ped.nfse_tentativas), gravada ANTES de falar com a Receita:
//   { id (idDps), numero, serie, ambiente, status, criada_em, atualizada_em, envios, erros, mensagem, chave, numero_nfse, xml_nfse, historico }
//   status: 'enviando' (saiu e ainda nao voltou) | 'desconhecido' (queda/tempo esgotado: pode ter gerado a nota)
//         | 'rejeitada' (a Receita recusou: NAO gera nota) | 'nao_enviada' (nem chegou a conectar) | 'autorizada'
//         | 'descartada' (SO quando o servidor respondeu numero_usado ao emitir: nada saiu; nao reutilizar)
//         | 'conflito' (a Receita tem nota com este Id que nao confere com o pedido: bloqueado, sem reenvio e sem numero novo)
//         | 'resolvida_manual' (SO o Administrador, com motivo: libera emitir de novo; o Id e abandonado e nunca reutilizado)
// t.incerta = true: este Id ja teve um desfecho desconhecido (pode existir na Receita) -> uma rejeicao dele NAO libera reenvio sem consultar.
// Regras (decidir):
//   1. tentativa 'enviando' recente (outra aba/clique duplo)      -> aguardar
//   2. 'enviando' antiga ou 'desconhecido'                         -> consultar a Receita ANTES de qualquer envio
//   3. 'rejeitada' de um Id que ja foi incerto (qualquer serie/ambiente) -> consultar ANTES (pode ser "DPS ja existe")
//   4. ultima tentativa 'rejeitada'/'nao_enviada' (mesma serie e ambiente) -> reusar o MESMO numero
//   5. QUALQUER tentativa 'autorizada' ATIVA no mesmo ambiente      -> ja_autorizada (so emite outra se o usuario confirmar)
//   6. senao                                                       -> novo numero (reservado antes do envio)
// Global: NfseEnvioCore.
(function (raiz) {

    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;

    const ENVIANDO_RECENTE_MS = 2 * 60 * 1000;   // "enviando" mais novo que isto: ainda pode estar em andamento (outra janela)
    const FINAIS = ['autorizada', 'rejeitada', 'nao_enviada'];
    const DESCONHECIDO_MIN_MS = 5 * 60 * 1000;    // "a Receita nao tem esta DPS" so vale para um desfecho desconhecido com 5 min ou mais
    const MSG_AINDA_NAO = 'A Receita ainda não respondeu sobre esta nota. Verifique de novo em alguns minutos.';
    const MOTIVO_MIN = 5;
    const iso = ms => new Date(ms).toISOString();
    const cabeca = (a, ms) => ({ em: iso(ms), status: a.status, mensagem: a.mensagem || '' });

    // O Id ja teve um envio sem resposta (enviando/desconhecido)? Vale tambem para dados antigos (historico com 'desconhecido').
    function jaIncerta(t) {
        return !!t && (t.incerta === true || (Array.isArray(t.historico) && t.historico.some(h => h && h.status === 'desconhecido')));
    }

    function tentativas(ped) {
        return Array.isArray(ped && ped.nfse_tentativas) ? ped.nfse_tentativas.filter(t => t && typeof t === 'object' && t.id) : [];
    }

    // Nota autorizada que foi cancelada ou substituida na Receita: nao conta como "ja emitida".
    function inativa(t) {
        const c = t && t.cancelamento;
        return !!c && (c.status === 'cancelada' || c.status === 'substituida');
    }

    // ctx: { substituindo:chave (opcional), serie:'1', ambiente:'testes'|'producao', agora:ms }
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
        // rejeicao de um Id que ja foi incerto pode ser "DPS ja existe": consulta antes de reenviar (mesmo trocando serie/ambiente)
        const rejInc = lista.find(t => t.status === 'rejeitada' && jaIncerta(t));
        if (rejInc) return { acao: 'consultar', tentativa: rejInc };
        const ultima = lista[lista.length - 1];
        if (ultima && (ultima.status === 'rejeitada' || ultima.status === 'nao_enviada')
            && String(ultima.serie) === String(ctx.serie) && ultima.ambiente === ctx.ambiente) return { acao: 'reusar', tentativa: ultima };
        const aut = lista.filter(t => t.status === 'autorizada' && t.ambiente === ctx.ambiente && !inativa(t) && !(ctx.substituindo && t.chave === ctx.substituindo));
        if (aut.length) return { acao: 'ja_autorizada', tentativa: aut[aut.length - 1] };
        return { acao: 'novo' };
    }

    const REABRIVEIS = ['enviando', 'desconhecido', 'rejeitada', 'nao_enviada'];
    // Primeiro numero >= inicio cujo Id de DPS (mesma serie e ambiente) NAO existe em nenhuma tentativa de nenhum pedido nem em notas guardadas.
    // usados: [{ id, ambiente }]. O Id termina em serie (5 digitos) + numero (15 digitos): compara so esse final (o prefixo e da empresa).
    function proximoLivre(inicio, serie, ambiente, usados) {
        const fim = n => String(serie).padStart(5, '0') + String(n).padStart(15, '0');
        const set = new Set((usados || []).filter(u => u && typeof u.id === 'string' && u.ambiente === ambiente).map(u => u.id.slice(-20)));
        let n = Math.max(1, Math.floor(Number(inicio)) || 1);
        for (let i = 0; i < 100000 && set.has(fim(n)); i++) n++;
        return n;
    }
    // Ids ja conhecidos: tentativas de TODOS os pedidos (qualquer status, inclusive descartada) e notas guardadas (id_dps).
    function idsUsados(pedidos, notas) {
        const out = [];
        (pedidos || []).forEach(p => tentativas(p).forEach(t => out.push({ id: t.id, ambiente: t.ambiente })));
        (notas || []).forEach(n => { if (n && n.id_dps) out.push({ id: n.id_dps, ambiente: n.ambiente }); });
        return out;
    }

    // Grava (na memoria do pedido) que vai enviar: cria a tentativa ou reabre a existente (mesmo id) como 'enviando'.
    // NUNCA reabre/sobrescreve autorizada, conflito, resolvida_manual ou descartada -> devolve null (nada muda).
    function iniciar(ped, dados, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        const existente = Array.isArray(ped.nfse_tentativas) ? ped.nfse_tentativas.find(x => x && x.id === dados.id) : null;
        if (existente && !REABRIVEIS.includes(existente.status)) return null;
        if (!Array.isArray(ped.nfse_tentativas)) ped.nfse_tentativas = [];
        let t = existente || null;
        const reabre = !!t && (t.status === 'enviando' || t.status === 'desconhecido');
        if (!t) {
            t = { id: dados.id, numero: dados.numero, serie: String(dados.serie), ambiente: dados.ambiente, tomador_doc: dados.tomador_doc || '', v_serv: dados.v_serv || '', status: 'enviando',
                criada_em: iso(agora), atualizada_em: iso(agora), envios: 0, erros: [], mensagem: '', chave: '', numero_nfse: '', xml_nfse: '', historico: [] };
            ped.nfse_tentativas.push(t);
        }
        if (dados.substitui) t.substitui = dados.substitui;
        if (reabre) t.incerta = true;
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
            t.incerta = true;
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
        const idm = /<infDPS[^>]*\sId="(DPS\d{8}[0-9A-Z]{14}\d{20})"/.exec(xml || '');
        if (!idm || idm[1] !== t.id) return false;
        const tm = /<toma>\s*<(?:CPF|CNPJ)>([0-9A-Za-z]+)</.exec(xml);
        const vm = /<vServ>\s*([\d.]+)\s*<\/vServ>/.exec(xml);
        if (t.tomador_doc && (!tm || CC.normalizar(tm[1]) !== CC.normalizar(t.tomador_doc))) return false;
        if (t.v_serv && (!vm || vm[1] !== t.v_serv)) return false;
        return true;
    }
    function aplicarConsulta(t, c, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        // Uma autorizada nunca e rebaixada por consulta: so confirma (existe:true com o XML que confere) ou nao muda nada.
        if (t.status === 'autorizada') return { mudou: false, existe: c && c.existe === true && c.xmlNfse && confere(t, c.xmlNfse) ? true : null };
        if (!c || c.existe === null || c.existe === undefined) return { mudou: false, existe: null };
        if (c.existe && !c.xmlNfse) {
            t.mensagem = 'A Receita informa que a nota existe, mas não foi possível baixá-la para conferir. Não reenvie.';
            return { mudou: false, existe: null };
        }
        const pendente = t.status === 'enviando' || t.status === 'desconhecido';
        if (pendente) t.incerta = true;
        // "A Receita nao tem esta DPS" so vale depois de 5 min para QUALQUER tentativa incerta (pendente, ou rejeitada/conflito/nao_enviada
        // de um Id que ja foi incerto): a Receita pode ainda estar processando
        if (!c.existe && (pendente || jaIncerta(t))) {
            const idade = agora - Date.parse(t.atualizada_em || t.criada_em || 0);
            if (!(idade >= DESCONHECIDO_MIN_MS)) { t.mensagem = MSG_AINDA_NAO; return { mudou: false, existe: null, cedo: true }; }
        }
        // Conflito so sai por 'Resolver manualmente' ou por consulta que confere: "a Receita nao tem" nao reabre o mesmo Id (seria recusado como duplicado)
        if (t.status === 'conflito' && !c.existe) return { mudou: false, existe: null };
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

    // Saida manual para 'conflito' e pendente sem XML (so Administrador; a tela confirma). Marca quem/quando/por que e libera emitir de novo.
    // O Id fica abandonado (nunca reutilizado): a proxima emissao reserva outro numero.
    // -> { ok:true } | { ok:false, erro }
    const MSG_AGUARDE_5 = 'Aguarde 5 minutos após o último envio para resolver manualmente.';
    // Pode abrir a saida manual? (sem motivo): conflito/pendente sem XML; pendente so com 5 min ou mais desde o ultimo envio.
    function podeResolver(t, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        if (!t || !['conflito', 'enviando', 'desconhecido'].includes(t.status)) return { ok: false, erro: 'Só uma emissão em conflito ou sem resposta pode ser resolvida manualmente.' };
        if (t.status !== 'conflito' && !(agora - Date.parse(t.atualizada_em || t.criada_em || 0) >= DESCONHECIDO_MIN_MS)) return { ok: false, cedo: true, erro: MSG_AGUARDE_5 };
        if (t.status !== 'conflito' && t.xml_nfse) return { ok: false, erro: 'Esta emissão já tem o XML da nota.' };
        return { ok: true };
    }
    function resolverManual(t, dados, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        const motivo = String((dados && dados.motivo) || '').trim();
        const pode = podeResolver(t, agora);
        if (!pode.ok) return pode;
        if (motivo.length < MOTIVO_MIN) return { ok: false, erro: 'Informe o motivo (pelo menos ' + MOTIVO_MIN + ' caracteres).' };
        t.status_antes = t.status;
        t.status = 'resolvida_manual';
        t.resolucao = { motivo, por: String((dados && dados.por) || ''), por_id: dados && dados.por_id != null ? dados.por_id : null, em: iso(agora) };
        t.atualizada_em = iso(agora);
        t.mensagem = 'Resolvida manualmente por ' + (t.resolucao.por || 'Administrador') + ': ' + motivo;
        t.erros = [];
        t.historico = (t.historico || []).concat([cabeca(t, agora)]).slice(-20);
        return { ok: true };
    }

    const api = { decidir, inativa, iniciar, aplicar, aplicarConsulta, confere, jaIncerta, proximoLivre, idsUsados, podeResolver, resolverManual, MSG_AGUARDE_5, MSG_CONFLITO, MSG_AINDA_NAO, tentativas, ENVIANDO_RECENTE_MS, DESCONHECIDO_MIN_MS, FINAIS };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfseEnvioCore = api;
})(typeof window !== 'undefined' ? window : null);
