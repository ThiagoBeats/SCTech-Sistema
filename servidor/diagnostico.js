'use strict';
// Registro de eventos da NFS-e no servidor (diagnostico para o teste real com a Receita).
// - Buffer em memoria (ultimos 500 eventos) + arquivo servidor/logs/nfse-AAAA-MM-DD.log (uma linha JSON por evento; a pasta e criada
//   so na primeira gravacao; fica fora das pastas servidas pelo servidor e no .gitignore).
// - Uma linha curta em portugues por evento na janela preta (console.log).
// - TUDO passa por DiagCore.limparSegredos antes de ir para o buffer, o arquivo ou a janela: senha, chave privada e .pfx nunca saem daqui.
//   Quem chama tambem nao deve passar esses dados (a senha do certificado nem entra neste modulo).
// Pasta dos logs: opcao { pasta } > variavel de ambiente SCTECH_LOG_DIR > servidor/logs. SCTECH_DIAG_CONSOLE=0 silencia a janela (testes).

const fs = require('node:fs');
const path = require('node:path');
const { limparSegredos } = require('../js/diag-core.js');

const MAX_EVENTOS = 500;
const MAX_ARQUIVO = 10 * 1024 * 1024;   // arquivo diario: passando disto, segue em nfse-AAAA-MM-DD-2.log, -3.log...
const PASTA_PADRAO = path.join(__dirname, 'logs');

const dois = n => String(n).padStart(2, '0');
const dataLocal = d => d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate());
const horaLocal = d => dois(d.getHours()) + ':' + dois(d.getMinutes()) + ':' + dois(d.getSeconds());
const curto = id => { const s = String(id || ''); return s.length > 14 ? s.slice(0, 6) + '…' + s.slice(-4) : s; };
const rotaDe = url => { try { return new URL(url).pathname; } catch (e) { return String(url || ''); } };
const erros1 = ev => (ev.erros && ev.erros.length) ? ': ' + ev.erros.slice(0, 2).map(e => [e.codigo, e.descricao].filter(Boolean).join(' ')).join('; ') : '';

// Uma linha curta em portugues (sem a hora) para a janela preta.
function resumo(ev) {
    const id = ev.idDps ? curto(ev.idDps) : '';
    const ms = ev.ms != null ? ' em ' + ev.ms + ' ms' : '';
    switch (ev.tipo) {
        case 'servidor_iniciado': return 'Servidor pronto (Node ' + ev.node + ', ' + ev.plataforma + ', ' + ev.autoridadesExtras + ' certificado(s) extra(s) em servidor/ca). Registros em ' + ev.pastaLogs;
        case 'certificado': return ev.ok ? 'Certificado carregado: ' + ev.titular + ' (CNPJ ' + ev.cnpj + ', vale até ' + ev.validoAte + ')' : 'Certificado NÃO carregado: ' + (ev.erro || '') + ' ' + (ev.mensagem || '');
        case 'certificado_esquecido': return 'Certificado esquecido (a senha será pedida de novo)';
        case 'envio_inicio': return 'Enviando ' + id + ' → ' + ev.metodo + ' ' + ev.url + ' (assinatura ' + ev.algoritmo + ', XML ' + ev.tamanhoXml + ' bytes)';
        case 'dps_assinada': return 'DPS ' + id + ' assinada (' + ev.algoritmo + ', ' + ev.tamanhoXml + ' bytes)';
        case 'http_pedido': return ev.metodo + ' ' + rotaDe(ev.url);
        case 'tls': return ev.ok
            ? 'Conexão segura ok com ' + (ev.servidorAssunto || 'a Receita') + ' (emissor: ' + (ev.servidorEmissor || '?') + ')' + ms
            : 'Conexão segura FALHOU: ' + (ev.codigo || '') + ms + (ev.servidorEmissor ? ' (emissor do servidor: ' + ev.servidorEmissor + ')' : '');
        case 'http_resposta': return ev.metodo + ' ' + rotaDe(ev.url) + ' → HTTP ' + ev.status + ms;
        case 'http_erro': return ev.metodo + ' ' + rotaDe(ev.url) + ' → falha ' + (ev.codigo || '') + ms + (ev.enviou ? ' (a requisição já tinha sido enviada)' : '');
        case 'emissao_resultado': {
            const http = ev.httpStatus ? 'HTTP ' + ev.httpStatus : 'sem resposta HTTP';
            return 'Envio ' + (id || '(sem id)') + ' → ' + http + ms + ': '
                + (ev.resultado || ev.erro || '?') + (ev.erros && ev.erros.length ? erros1(ev) : (ev.mensagem ? ' — ' + ev.mensagem : ''));
        }
        case 'consulta_resultado': return 'Consulta ' + id + ' → ' + (ev.existe === true ? 'a nota existe' + (ev.chave ? ' (chave ' + ev.chave + ')' : '') : ev.existe === false ? 'não existe' : 'inconclusiva') + (ev.mensagem ? ' — ' + ev.mensagem : '') + ms;
        case 'nfe_assinada': return 'NF-e ' + curto(ev.chave) + ' assinada (' + ev.algoritmo + ', ' + ev.tamanhoXml + ' bytes)';
        case 'nfe_resultado': return 'NF-e ' + curto(ev.chave) + ' (' + (ev.uf || '?') + ') → ' + (ev.httpStatus ? 'HTTP ' + ev.httpStatus : 'sem resposta HTTP') + ms + ': '
            + (ev.resultado || ev.erro || '?') + (ev.cStat ? ' cStat ' + ev.cStat : '') + (ev.xMotivo ? ' ' + ev.xMotivo : (ev.mensagem ? ' — ' + ev.mensagem : ''));
        case 'nfe_consulta': return 'Consulta da NF-e ' + curto(ev.chave) + ' (' + (ev.uf || '?') + ') → ' + (ev.situacao || ev.erro || '?') + (ev.cStat ? ' cStat ' + ev.cStat : '') + (ev.mensagem ? ' — ' + ev.mensagem : '') + ms;
        case 'nfe_status': return 'Status da SEFAZ (' + (ev.uf || '?') + ') → ' + (ev.cStat ? 'cStat ' + ev.cStat + ' ' + (ev.xMotivo || '') : (ev.erro || '?') + (ev.mensagem ? ' — ' + ev.mensagem : '')) + ms;
        case 'testar_passo': return 'Testar conexão: ' + (ev.ok ? 'ok' : 'FALHOU') + ' — ' + ev.texto;
        case 'testar_conexao': return 'Testar conexão ' + (ev.resultado ? 'funcionou' : 'NÃO funcionou') + ms;
        case 'excecao': return 'ERRO inesperado: ' + (ev.mensagem || '') + (ev.onde ? ' (' + ev.onde + ')' : '');
        default: return ev.tipo + (ev.mensagem ? ': ' + ev.mensagem : '');
    }
}

// opcoes: { pasta, console: function|false, relogio: () => Date, maxBytes (so testes) }
function criarDiagnostico(opcoes) {
    opcoes = opcoes || {};
    const pasta = opcoes.pasta || process.env.SCTECH_LOG_DIR || PASTA_PADRAO;
    const relogio = opcoes.relogio || (() => new Date());
    const eventos = [];
    let avisouArquivo = false;
    const maxBytes = opcoes.maxBytes > 0 ? opcoes.maxBytes : MAX_ARQUIVO;
    let atual = { data: '', n: 1 };

    // Primeiro arquivo do dia com espaco para esta linha (o 1o e nfse-AAAA-MM-DD.log, depois -2, -3...). Nunca lanca.
    function arquivoDoDia(data, bytes) {
        let n = atual.data === data ? atual.n : 1;
        for (; n < 10000; n++) {
            const caminho = path.join(pasta, 'nfse-' + data + (n === 1 ? '' : '-' + n) + '.log');
            let tam = 0;
            try { tam = fs.statSync(caminho).size; } catch (e) { tam = 0; }
            if (tam === 0 || tam + bytes <= maxBytes) { atual = { data, n }; return caminho; }
        }
        return path.join(pasta, 'nfse-' + data + '-' + n + '.log');
    }

    function saida(linha) {
        if (opcoes.console === false) return;
        if (typeof opcoes.console === 'function') { try { opcoes.console(linha); } catch (e) { /* a janela nao pode derrubar a emissao */ } return; }
        if (process.env.SCTECH_DIAG_CONSOLE === '0') return;
        try { console.log(linha); } catch (e) { /* idem */ }
    }

    // Nunca lanca: diagnostico nao pode alterar o resultado de uma emissao.
    function registrar(tipo, dados) {
        try {
            const agora = relogio();
            const ev = limparSegredos(Object.assign({ em: agora.toISOString(), tipo: String(tipo) }, dados && typeof dados === 'object' ? dados : {}));
            ev.em = agora.toISOString(); ev.tipo = String(tipo);
            eventos.push(ev);
            if (eventos.length > MAX_EVENTOS) eventos.splice(0, eventos.length - MAX_EVENTOS);
            try {
                fs.mkdirSync(pasta, { recursive: true });
                const linha = JSON.stringify(ev) + '\n';
                fs.appendFileSync(arquivoDoDia(dataLocal(agora), Buffer.byteLength(linha, 'utf8')), linha, 'utf8');
            } catch (e) {
                if (!avisouArquivo) { avisouArquivo = true; saida('[NFS-e ' + horaLocal(agora) + '] Aviso: não foi possível gravar o arquivo de registro (' + (e && e.code || 'erro') + '). Os eventos continuam na memória.'); }
            }
            saida('[NFS-e ' + horaLocal(agora) + '] ' + limparSegredos(resumo(ev)));
            return ev;
        } catch (e) { return null; }
    }

    // Defesa em profundidade, SO para o escopo de um pedido (ex.: /api/nfse/certificado, onde a senha e o .pfx existem): devolve um registrador que,
    // alem da limpeza normal, troca os valores EXATOS recebidos (senha crua, escapada em JSON, codificada em URL, inicio do base64 do .pfx) por [removido].
    // A lista vive so na closure deste pedido: nunca e guardada no modulo.
    function comSegredos(segredos) {
        const lista = (segredos || []).filter(s => typeof s === 'string' && s.length > 0);
        const trocar = (v, prof) => {
            if (typeof v === 'string') { let t = v; lista.forEach(s => { t = t.split(s).join('[removido]'); }); return t; }
            if (prof > 8 || !v || typeof v !== 'object') return v;
            if (Array.isArray(v)) return v.map(x => trocar(x, prof + 1));
            if (v instanceof Date) return v;
            const o = {}; Object.keys(v).forEach(k => { o[k] = trocar(v[k], prof + 1); }); return o;
        };
        return { registrar: (tipo, dados) => registrar(tipo, trocar(dados, 0)) };
    }

    return {
        registrar,
        comSegredos,
        ultimos(limite) {
            const n = Math.min(Math.max(parseInt(limite, 10) || 100, 1), MAX_EVENTOS);
            return eventos.slice(-n);
        },
        limpar() { eventos.length = 0; },
        pasta: () => pasta,
        total: () => eventos.length,
    };
}

module.exports = { criarDiagnostico, resumo, limparSegredos, MAX_EVENTOS };
