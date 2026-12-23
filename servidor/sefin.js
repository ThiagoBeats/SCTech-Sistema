'use strict';
// Cliente da API Sefin Nacional (NFS-e Emissor Nacional): HTTPS com TLS mutuo (certificado A1 da empresa) so com modulos do Node.
// A verificacao do certificado do SERVIDOR da Receita fica SEMPRE ligada (nenhuma opcao do Node que a desligue e usada aqui).
// Para uma raiz que o Node nao conhece (ICP-Brasil), coloque o .pem em servidor/ca/ (ver LEIA-ME.txt).
// Fonte dos enderecos e formatos: docs/superpowers/specs/2026-11-30-nfse-nacional-pesquisa.md (secoes 1 a 3). O que nao esta
// confirmado la (campos exatos da resposta, HEAD/GET /dps com ou sem "DPS") e tratado de forma tolerante e esta marcado abaixo.

const https = require('node:https');
const tls = require('node:tls');
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

const URL_PRODUCAO = 'https://sefin.nfse.gov.br';
const CAMINHO_PRODUCAO = '/SefinNacional';
const URL_TESTES = 'https://sefin.producaorestrita.nfse.gov.br';
// Caminho em Producao Restrita NAO CONFIRMADO: o oficial e /API/SefinNacional; um forum relata /SefinNacional (a entrega 5 confirma).
const CAMINHOS_TESTES = ['/API/SefinNacional', '/SefinNacional'];
const CAMINHO_TESTES_PADRAO = CAMINHOS_TESTES[0];
const TIMEOUT_PADRAO_MS = 60000;
const LIMITE_RESPOSTA = 20 * 1024 * 1024;     // corpo da resposta
const LIMITE_GUNZIP = 20 * 1024 * 1024;       // saida descompactada (contra bomba de gzip)
const PRAZO_TOTAL_PADRAO_MS = 60000;          // prazo total da chamada (alem do tempo ocioso)

// ---------- configuracao (lida UMA vez, quando o servidor liga) ----------
function lerPemsDaPasta(pasta) {
    let nomes = [];
    try { nomes = fs.readdirSync(pasta); } catch (e) { return []; }
    return nomes.filter(n => /\.pem$/i.test(n)).sort().map(n => fs.readFileSync(path.join(pasta, n), 'utf8'));
}
// env: SEFIN_URL_TESTES (endereco base de Testes, so para testes locais), SEFIN_CA_ARQUIVO (PEM extra), SEFIN_TIMEOUT_MS.
function configDoAmbiente(env, pastaCa) {
    env = env || process.env;
    const cas = lerPemsDaPasta(pastaCa || path.join(__dirname, 'ca'));          // valem para Testes e Producao (raiz ICP-Brasil)
    const casTestes = env.SEFIN_CA_ARQUIVO ? [fs.readFileSync(env.SEFIN_CA_ARQUIVO, 'utf8')] : [];   // so para Testes: nunca confiado em Producao
    const t = Number(env.SEFIN_TIMEOUT_MS);
    let urlTestes = '';
    if (env.SEFIN_URL_TESTES) {
        urlTestes = String(env.SEFIN_URL_TESTES).replace(/\/+$/, '');
        let u = null;
        try { u = new URL(urlTestes); } catch (e) { u = null; }
        if (!u || u.protocol !== 'https:') throw new Error('SEFIN_URL_TESTES precisa ser um endereco https:// (recebido: ' + env.SEFIN_URL_TESTES + ').');
    }
    return {
        urlTestes,
        cas, casTestes,
        timeoutMs: Number.isFinite(t) && t > 0 ? t : TIMEOUT_PADRAO_MS,
        prazoMs: PRAZO_TOTAL_PADRAO_MS,
    };
}

// ---------- enderecos ----------
function baseUrl(cfg, ambiente, caminhoTestes) {
    if (ambiente === 'producao') return URL_PRODUCAO + CAMINHO_PRODUCAO;
    const caminho = CAMINHOS_TESTES.includes(caminhoTestes) ? caminhoTestes : CAMINHO_TESTES_PADRAO;
    return (cfg.urlTestes || URL_TESTES) + caminho;
}

// ---------- erros de rede em portugues ----------
const MSG_CADEIA = 'Não foi possível confirmar o certificado do servidor da Receita (cadeia de certificação desconhecida). '
    + 'Coloque o certificado raiz da ICP-Brasil (arquivo .pem) na pasta servidor/ca e reinicie o servidor (veja servidor/LEIA-ME.txt).';
const ERROS_REDE = {
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: MSG_CADEIA,
    UNABLE_TO_GET_ISSUER_CERT: MSG_CADEIA,
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: MSG_CADEIA,
    SELF_SIGNED_CERT_IN_CHAIN: MSG_CADEIA,
    DEPTH_ZERO_SELF_SIGNED_CERT: MSG_CADEIA,
    CERT_UNTRUSTED: MSG_CADEIA,
    CERT_HAS_EXPIRED: 'O certificado do servidor da Receita está vencido segundo o relógio deste computador. Confira a data e a hora do computador.',
    CERT_NOT_YET_VALID: 'O certificado do servidor da Receita ainda não é válido segundo o relógio deste computador. Confira a data e a hora do computador.',
    ERR_TLS_CERT_ALTNAME_INVALID: 'O certificado do servidor da Receita não é do endereço esperado. Por segurança a conexão foi recusada.',
    ECONNREFUSED: 'A Receita recusou a conexão. Tente de novo em instantes.',
    ENOTFOUND: 'Não foi possível encontrar o servidor da Receita. Confira a internet deste computador.',
    EAI_AGAIN: 'Não foi possível encontrar o servidor da Receita. Confira a internet deste computador.',
    EHOSTUNREACH: 'Sem acesso ao servidor da Receita. Confira a internet deste computador.',
    ENETUNREACH: 'Sem acesso ao servidor da Receita. Confira a internet deste computador.',
    ECONNRESET: 'A conexão com a Receita foi interrompida.',
    EPIPE: 'A conexão com a Receita foi interrompida.',
    ETIMEDOUT: 'A Receita não respondeu a tempo.',
    SCTECH_TIMEOUT: 'A Receita não respondeu a tempo.',
    SCTECH_PRAZO: 'A Receita demorou demais para responder (prazo total esgotado).',
    SCTECH_GRANDE: 'A resposta da Receita é grande demais para ser lida com segurança.',
};
function mensagemRede(e) {
    const c = e && e.code;
    if (c && ERROS_REDE[c]) return ERROS_REDE[c];
    return 'Falha na comunicação com a Receita' + (c ? ' (' + c + ')' : '') + '.';
}

// Autoridades confiaveis: raizes do Node + servidor/ca (todos os ambientes) + SEFIN_CA_ARQUIVO (SO Testes).
function listaCas(cfg, ambiente) {
    return tls.rootCertificates.concat(cfg.cas || [], ambiente === 'producao' ? [] : (cfg.casTestes || []));
}

// ---------- requisicao ----------
// cred: { chavePem, cadeiaPem } do cofre. Resolve { status, headers, corpo:Buffer }.
// Rejeita com { rede:true, codigo, mensagem, enviou } — enviou:false = a conexao nem chegou a ser estabelecida (nada saiu).
// observador (opcional, so para o diagnostico; nunca altera o resultado): chamado com
//   { fase:'pedido', url, metodo, tamanhoCorpo } | { fase:'tls', ok, codigo?, ms, protocolo?, servidorEmissor?, servidorAssunto?, servidorValidoAte? }
//   | { fase:'resposta', status, headers, corpo:Buffer, ms } | { fase:'erro', codigo, mensagem, enviou, ms }
function requisitar(cfg, cred, { ambiente, caminhoTestes, metodo, caminho, corpo, observador }) {
    return requisitarUrl(cfg, cred, { ambiente, urlTexto: baseUrl(cfg, ambiente, caminhoTestes) + caminho, metodo, corpo, observador });
}
// Mesma conexao (TLS mutuo, CA, prazos, limites), para qualquer endereco https. Usada tambem pelo SOAP da NF-e (servidor/nfe.js).
// tipoConteudo (padrao application/json) e accept so mudam os cabecalhos; o resto do comportamento e identico.
function requisitarUrl(cfg, cred, { ambiente, urlTexto, metodo, corpo, tipoConteudo, accept, observador }) {
    const t0 = Date.now();
    const ver = ev => { if (typeof observador !== 'function') return; try { observador(ev); } catch (e) { /* observar nunca quebra o envio */ } };
    const nomeCert = c => { const n = x => (x && (x.CN || x.O)) || ''; return c && c.subject ? { assunto: n(c.subject), emissor: n(c.issuer), validoAte: c.valid_to || '' } : null; };
    return new Promise((resolve, reject) => {
        let url;
        try { url = new URL(urlTexto); if (url.protocol !== 'https:') throw new Error('protocolo'); } catch (e) { ver({ fase: 'erro', codigo: 'URL', mensagem: 'Endereço da Receita inválido.', enviou: false, ms: 0 }); reject({ rede: true, codigo: 'URL', mensagem: 'Endereço da Receita inválido.', enviou: false }); return; }
        const dados = corpo == null ? null : Buffer.from(corpo, 'utf8');
        ver({ fase: 'pedido', url: url.href, metodo, tamanhoCorpo: dados ? dados.length : 0 });
        const headers = { Accept: accept || 'application/json, application/xml;q=0.9, */*;q=0.5', 'User-Agent': 'SCTech' };
        if (dados) { headers['Content-Type'] = tipoConteudo || 'application/json'; headers['Content-Length'] = dados.length; }
        let conectou = false, terminou = false, relogio = null, soquete = null;
        const falhar = e => {
            if (terminou) return; terminou = true; clearTimeout(relogio);
            const codigo = e && e.code ? e.code : 'ERRO';
            if (!conectou) {   // a conexao segura nao subiu: diz o que o servidor da Receita apresentou (se chegou a apresentar)
                let c = null; try { c = soquete && soquete.getPeerCertificate && nomeCert(soquete.getPeerCertificate()); } catch (x) { c = null; }
                ver({ fase: 'tls', ok: false, codigo, ms: Date.now() - t0, servidorEmissor: c && c.emissor, servidorAssunto: c && c.assunto });
            }
            ver({ fase: 'erro', codigo, mensagem: mensagemRede(e), enviou: conectou, ms: Date.now() - t0 });
            reject({ rede: true, codigo, mensagem: mensagemRede(e), enviou: conectou });
        };
        const req = https.request({
            protocol: url.protocol, hostname: url.hostname, port: url.port || 443, path: url.pathname + url.search, method: metodo,
            key: cred.chavePem, cert: cred.cadeiaPem,
            ca: listaCas(cfg, ambiente),
            minVersion: 'TLSv1.2', headers,
            agent: false,   // uma conexao por pedido: assim "conectou" so e verdadeiro se ESTA conexao subiu
            // a verificacao do certificado do servidor fica no padrao do Node (ligada): NUNCA desligar.
        }, res => {
            const partes = []; let total = 0;
            res.on('data', d => { total += d.length; if (total > LIMITE_RESPOSTA) { res.destroy(Object.assign(new Error('resposta grande demais'), { code: 'SCTECH_GRANDE' })); return; } partes.push(d); });
            res.on('end', () => { if (terminou) return; terminou = true; clearTimeout(relogio); const r = { status: res.statusCode, headers: res.headers, corpo: Buffer.concat(partes) }; ver({ fase: 'resposta', status: r.status, headers: r.headers, corpo: r.corpo, ms: Date.now() - t0 }); resolve(r); });
            res.on('error', falhar);
            res.on('aborted', () => falhar({ code: 'ECONNRESET' }));
        });
        req.on('socket', s => {
            soquete = s;
            s.once('secureConnect', () => {
                conectou = true;
                let c = null, protocolo = '';
                try { c = nomeCert(s.getPeerCertificate()); protocolo = s.getProtocol() || ''; } catch (x) { c = null; }
                ver({ fase: 'tls', ok: true, ms: Date.now() - t0, protocolo, servidorEmissor: c && c.emissor, servidorAssunto: c && c.assunto, servidorValidoAte: c && c.validoAte });
            });
        });
        req.setTimeout(cfg.timeoutMs || TIMEOUT_PADRAO_MS, () => req.destroy(Object.assign(new Error('tempo esgotado'), { code: 'SCTECH_TIMEOUT' })));
        req.on('error', falhar);
        // prazo total: um servidor que goteja bytes nao mantem a chamada viva para sempre (o tempo ocioso nao pega isso)
        relogio = setTimeout(() => req.destroy(Object.assign(new Error('prazo total'), { code: 'SCTECH_PRAZO' })), cfg.prazoMs || PRAZO_TOTAL_PADRAO_MS);
        if (dados) req.write(dados);
        req.end();
    });
}

// ---------- leitura tolerante das respostas ----------
function lerJson(buf) {
    if (!buf || !buf.length) return null;
    try { return JSON.parse(buf.toString('utf8').replace(/^﻿/, '')); } catch (e) { return null; }
}
// Percorre o JSON sem diferenciar maiusculas/minusculas; devolve [chaveEmMinusculas, valor, objetoPai] de tudo que achar.
function varrer(no, saida, profundidade) {
    saida = saida || []; profundidade = profundidade || 0;
    if (!no || typeof no !== 'object' || profundidade > 6) return saida;
    if (Array.isArray(no)) { no.forEach(x => varrer(x, saida, profundidade + 1)); return saida; }
    Object.keys(no).forEach(k => { saida.push([k.toLowerCase(), no[k], no]); varrer(no[k], saida, profundidade + 1); });
    return saida;
}
const campo = (obj, nome) => { const k = Object.keys(obj || {}).find(x => x.toLowerCase() === nome); return k == null ? undefined : obj[k]; };

function lerListaErros(json, nomes) {
    const lista = [];
    varrer(json).forEach(([k, v]) => {
        if (nomes.indexOf(k) < 0 || !Array.isArray(v)) return;
        v.forEach(e => {
            if (e && typeof e === 'object') {
                const compl = campo(e, 'complemento');
                lista.push({
                    codigo: String(campo(e, 'codigo') != null ? campo(e, 'codigo') : ''),
                    descricao: String(campo(e, 'descricao') != null ? campo(e, 'descricao') : (campo(e, 'mensagem') != null ? campo(e, 'mensagem') : '')),
                    complemento: compl == null ? '' : String(compl),
                });
            } else if (typeof e === 'string') lista.push({ codigo: '', descricao: e, complemento: '' });
        });
    });
    return lista;
}

// Acha o XML da NFS-e: qualquer campo "*XmlGZipB64" (base64 de gzip). -> string XML ou null
function xmlDaResposta(json) {
    const candidatos = varrer(json).filter(([k, v]) => /xmlgzipb64$/.test(k) && typeof v === 'string' && v.length > 10);
    candidatos.sort((a, b) => (/nfse/.test(b[0]) ? 1 : 0) - (/nfse/.test(a[0]) ? 1 : 0));
    for (const [, v] of candidatos) {
        try {
            const xml = zlib.gunzipSync(Buffer.from(v, 'base64'), { maxOutputLength: LIMITE_GUNZIP }).toString('utf8').replace(/^﻿/, '');
            if (xml.trim().startsWith('<')) return xml;
        } catch (e) { /* tenta o proximo */ }
    }
    return null;
}
const chaveDoXml = xml => { const m = /<infNFSe[^>]*\sId="NFS(\d{50})"/.exec(xml || ''); return m ? m[1] : ''; };
const numeroDoXml = xml => { const m = /<nNFSe>\s*(\d+)\s*<\/nNFSe>/.exec(xml || ''); return m ? m[1] : ''; };
// So o campo conhecido "chaveAcesso" (qualquer caixa); nunca "qualquer chave que contenha 'chave'".
function chaveDoJson(json) {
    for (const [k, v] of varrer(json)) if (k === 'chaveacesso' && typeof v === 'string' && /^\d{50}$/.test(v.trim())) return v.trim();
    return '';
}
// Valida um XML de NFS-e: infNFSe Id="NFS"+50 digitos (= a chave) E o infDPS Id embutido (DPS+42 digitos), que precisa ser o enviado.
// Sem o Id da DPS dentro da nota nao ha como provar que e desta DPS -> nao valida (nem vira cache de autorizada).
// -> a chave (50 digitos) ou '' se o XML nao serve como prova da nota desta DPS.
function validarNfse(xml, idDps, chaveEsperada) {
    const c = chaveDoXml(xml);
    if (!c) return '';
    if (chaveEsperada && c !== chaveEsperada) return '';
    const m = /<infDPS[^>]*\sId="(DPS\d{8}[0-9A-Z]{14}\d{20})"/.exec(xml);
    if (!m || (idDps && m[1] !== idDps)) return '';
    return c;
}
const pareceXml = buf => /^\s*(﻿)?<(\?xml|NFSe|nfse)/i.test(buf.toString('utf8', 0, Math.min(buf.length, 200)));

// ---------- emissao (POST /nfse) ----------
// -> { resultado:'autorizada', chave, numero, xmlNfse } | { resultado:'rejeitada', erros:[...], motivo? }
//    | { resultado:'desconhecido', mensagem }
function interpretarEmissao(status, corpoBuf, idDps) {
    const json = lerJson(corpoBuf);
    const erros = lerListaErros(json, ['erros', 'erro']);
    const alertas = lerListaErros(json, ['alertas']);
    const incerto = msg => ({ resultado: 'desconhecido', mensagem: msg, erros });
    // So uma NFS-e explicita no corpo (XML ou chave de 50 digitos) vale como autorizada, e so em 200/201.
    if (status === 200 || status === 201) {
        let xml = xmlDaResposta(json);
        if (!xml && pareceXml(corpoBuf)) xml = corpoBuf.toString('utf8').replace(/^\uFEFF/, '');
        if (xml) {
            // com XML: so vale se for uma NFS-e (infNFSe Id=NFS+50 digitos) desta DPS
            const chave = validarNfse(xml, idDps);
            if (chave) return { resultado: 'autorizada', chave, numero: numeroDoXml(xml), xmlNfse: xml, alertas, precisaBuscar: false };
            return incerto('A Receita respondeu com sucesso, mas o corpo não traz a NFS-e desta DPS.');
        }
        // so a chave (campo chaveAcesso): provisoria; quem chama precisa baixar GET /nfse/{chave} e validar antes de aceitar
        const chaveJ = chaveDoJson(json);
        if (chaveJ) return { resultado: 'autorizada', chave: chaveJ, numero: '', xmlNfse: null, alertas, precisaBuscar: true };
        return incerto('A Receita respondeu com sucesso, mas o SCTech não conseguiu ler a nota na resposta.');
    }
    // 403: certificado recusado; nada foi gerado. (401 nao: cai em "desconhecido", consulta antes de reenviar.)
    if (status === 403) {
        return { resultado: 'rejeitada', motivo: 'certificado', erros: [{ codigo: 'HTTP' + status, descricao: 'Certificado recusado pela Receita (TLS).', complemento: 'Confira se o certificado A1 é ICP-Brasil, está válido e é o da empresa que emite a nota.' }] };
    }
    // Rejeicao de negocio: SO 400/422 COM lista de erros legivel.
    if ((status === 400 || status === 422) && erros.length) return { resultado: 'rejeitada', erros, alertas };
    // Todo o resto (202, outros 2xx sem nota, 3xx, 404, 409, 429, 5xx, 400 sem erros, corpo ilegivel): pode ter gerado a nota -> consultar antes de reenviar.
    return incerto('A Receita respondeu HTTP ' + status + ' e não é possível saber se a nota foi gerada.');
}

// ---------- consulta ----------
// Ordem: HEAD /dps/{id}; existe -> GET /dps/{id} (chave) -> GET /nfse/{chave} (XML). O "DPS" no inicio do id NAO esta confirmado: testa os dois.
function interpretarNfse(res) {
    if (!res || res.status < 200 || res.status > 299) return null;
    if (pareceXml(res.corpo)) return res.corpo.toString('utf8').replace(/^﻿/, '');
    return xmlDaResposta(lerJson(res.corpo));
}

// ---------- eventos (cancelamento): POST/GET /nfse/{chave}/eventos ----------
const pareceXmlEvento = buf => /^\s*(\uFEFF)?<(\?xml|evento|pedRegEvento)/i.test(buf.toString('utf8', 0, Math.min(buf.length, 200)));
const TIPOS_EVENTO = { e101101: '101101', e105102: '105102' };
// Le um XML de evento: so vale se for do evento da chave pedida. -> { tipo, dh } | null
function lerXmlEvento(xml, chave) {
    if (!xml || xml.indexOf('<chNFSe>' + chave + '</chNFSe>') < 0) return null;
    const tipo = Object.keys(TIPOS_EVENTO).find(k => new RegExp('<' + k + '[\\s>/]').test(xml));
    if (!tipo) return null;
    const m = /<dhProc>\s*([^<]+?)\s*<\/dhProc>/.exec(xml) || /<dhEvento>\s*([^<]+?)\s*<\/dhEvento>/.exec(xml);
    return { tipo: TIPOS_EVENTO[tipo], dh: m ? m[1] : '' };
}
// -> { resultado:'cancelada', xmlEvento, dh } | { resultado:'rejeitada', erros, motivo? } | { resultado:'desconhecido', mensagem }
function interpretarEvento(status, corpoBuf, chave) {
    const json = lerJson(corpoBuf);
    const erros = lerListaErros(json, ['erros', 'erro']);
    const incerto = msg => ({ resultado: 'desconhecido', mensagem: msg, erros });
    if (status === 200 || status === 201) {
        let xml = xmlDaResposta(json);
        if (!xml && pareceXmlEvento(corpoBuf)) xml = corpoBuf.toString('utf8').replace(/^\uFEFF/, '');
        const ev = lerXmlEvento(xml, chave);
        if (ev && ev.tipo === '101101') return { resultado: 'cancelada', xmlEvento: xml, dh: ev.dh };
        return incerto('A Receita respondeu com sucesso, mas o corpo não traz o evento de cancelamento desta NFS-e.');
    }
    if (status === 403) {
        return { resultado: 'rejeitada', motivo: 'certificado', erros: [{ codigo: 'HTTP' + status, descricao: 'Certificado recusado pela Receita (TLS).', complemento: 'Confira se o certificado A1 é ICP-Brasil, está válido e é o da empresa que emitiu a nota.' }] };
    }
    if ((status === 400 || status === 422) && erros.length) return { resultado: 'rejeitada', erros };
    return incerto('A Receita respondeu HTTP ' + status + ' e não é possível saber se o cancelamento foi registrado.');
}
// res: { status, corpo }. -> { existe:true, tipo, xmlEvento, dh } | { existe:false } | { existe:null, mensagem }
function interpretarConsultaEventos(res, chave) {
    if (!res) return { existe: null, mensagem: 'Sem resposta da Receita.' };
    if (res.status === 404) return { existe: false };
    if (res.status < 200 || res.status > 299) return { existe: null, mensagem: 'A Receita respondeu ' + res.status + ' à consulta de eventos.' };
    const corpo = res.corpo || Buffer.alloc(0);
    if (pareceXmlEvento(corpo)) {
        const xml = corpo.toString('utf8').replace(/^\uFEFF/, '');
        const ev = lerXmlEvento(xml, chave);
        return ev ? { existe: true, tipo: ev.tipo, xmlEvento: xml, dh: ev.dh } : { existe: false };
    }
    const json = lerJson(corpo);
    const entradas = [];
    varrer(json).forEach(([k, v]) => { if (Array.isArray(v) && /evento/.test(k)) v.forEach(e => { if (e && typeof e === 'object') entradas.push(e); }); });
    if (Array.isArray(json)) json.forEach(e => { if (e && typeof e === 'object') entradas.push(e); });
    let semXml = null, outro = null;
    for (const e of entradas) {
        const xml = xmlDaResposta(e);
        const ev = lerXmlEvento(xml, chave);
        if (ev && ev.tipo === '101101') return { existe: true, tipo: ev.tipo, xmlEvento: xml, dh: ev.dh };   // o cancelamento tem prioridade
        if (ev && !outro) outro = { existe: true, tipo: ev.tipo, xmlEvento: xml, dh: ev.dh };
        // formato da lista NAO CONFIRMADO: sem XML legivel, o tipo informado basta para nao reenviar
        const t = String(campo(e, 'tipoevento') == null ? '' : campo(e, 'tipoevento'));
        if (!ev && !xml && (t === '101101' || t === '105102') && semXml !== '101101') semXml = t;
    }
    if (semXml === '101101') return { existe: true, tipo: '101101', xmlEvento: null, dh: '' };   // qualquer 101101 vence, com ou sem XML legivel
    if (outro) return outro;
    if (semXml) return { existe: true, tipo: semXml, xmlEvento: null, dh: '' };
    return { existe: false };
}

module.exports = {
    interpretarEvento, interpretarConsultaEventos, configDoAmbiente, baseUrl, listaCas, requisitar, requisitarUrl, mensagemRede, lerJson, interpretarEmissao, interpretarNfse, validarNfse,
    xmlDaResposta, chaveDoXml, numeroDoXml, chaveDoJson, lerListaErros, campo, pareceXml,
    CAMINHOS_TESTES, CAMINHO_TESTES_PADRAO, URL_TESTES, URL_PRODUCAO, CAMINHO_PRODUCAO,
};
