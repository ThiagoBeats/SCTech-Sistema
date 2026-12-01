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
const LIMITE_RESPOSTA = 10 * 1024 * 1024;

// ---------- configuracao (lida UMA vez, quando o servidor liga) ----------
function lerPemsDaPasta(pasta) {
    let nomes = [];
    try { nomes = fs.readdirSync(pasta); } catch (e) { return []; }
    return nomes.filter(n => /\.pem$/i.test(n)).sort().map(n => fs.readFileSync(path.join(pasta, n), 'utf8'));
}
// env: SEFIN_URL_TESTES (endereco base de Testes, so para testes locais), SEFIN_CA_ARQUIVO (PEM extra), SEFIN_TIMEOUT_MS.
function configDoAmbiente(env, pastaCa) {
    env = env || process.env;
    const cas = lerPemsDaPasta(pastaCa || path.join(__dirname, 'ca'));
    if (env.SEFIN_CA_ARQUIVO) cas.push(fs.readFileSync(env.SEFIN_CA_ARQUIVO, 'utf8'));
    const t = Number(env.SEFIN_TIMEOUT_MS);
    return {
        urlTestes: env.SEFIN_URL_TESTES ? String(env.SEFIN_URL_TESTES).replace(/\/+$/, '') : '',
        cas,
        timeoutMs: Number.isFinite(t) && t > 0 ? t : TIMEOUT_PADRAO_MS,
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
};
function mensagemRede(e) {
    const c = e && e.code;
    if (c && ERROS_REDE[c]) return ERROS_REDE[c];
    return 'Falha na comunicação com a Receita' + (c ? ' (' + c + ')' : '') + '.';
}

// ---------- requisicao ----------
// cred: { chavePem, cadeiaPem } do cofre. Resolve { status, headers, corpo:Buffer }.
// Rejeita com { rede:true, codigo, mensagem, enviou } — enviou:false = a conexao nem chegou a ser estabelecida (nada saiu).
function requisitar(cfg, cred, { ambiente, caminhoTestes, metodo, caminho, corpo }) {
    return new Promise((resolve, reject) => {
        let url;
        try { url = new URL(baseUrl(cfg, ambiente, caminhoTestes) + caminho); } catch (e) { reject({ rede: true, codigo: 'URL', mensagem: 'Endereço da Receita inválido.', enviou: false }); return; }
        const dados = corpo == null ? null : Buffer.from(corpo, 'utf8');
        const headers = { Accept: 'application/json, application/xml;q=0.9, */*;q=0.5', 'User-Agent': 'SCTech' };
        if (dados) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = dados.length; }
        let conectou = false, terminou = false;
        const falhar = e => {
            if (terminou) return; terminou = true;
            reject({ rede: true, codigo: e && e.code ? e.code : 'ERRO', mensagem: mensagemRede(e), enviou: conectou });
        };
        const req = https.request({
            protocol: url.protocol, hostname: url.hostname, port: url.port || 443, path: url.pathname + url.search, method: metodo,
            key: cred.chavePem, cert: cred.cadeiaPem,
            ca: tls.rootCertificates.concat(cfg.cas || []),
            minVersion: 'TLSv1.2', headers,
            agent: false,   // uma conexao por pedido: assim "conectou" so e verdadeiro se ESTA conexao subiu
            // a verificacao do certificado do servidor fica no padrao do Node (ligada): NUNCA desligar.
        }, res => {
            const partes = []; let total = 0;
            res.on('data', d => { total += d.length; if (total > LIMITE_RESPOSTA) { res.destroy(Object.assign(new Error('resposta grande demais'), { code: 'SCTECH_GRANDE' })); return; } partes.push(d); });
            res.on('end', () => { if (terminou) return; terminou = true; resolve({ status: res.statusCode, headers: res.headers, corpo: Buffer.concat(partes) }); });
            res.on('error', falhar);
            res.on('aborted', () => falhar({ code: 'ECONNRESET' }));
        });
        req.on('socket', s => { s.once('secureConnect', () => { conectou = true; }); });
        req.setTimeout(cfg.timeoutMs || TIMEOUT_PADRAO_MS, () => req.destroy(Object.assign(new Error('tempo esgotado'), { code: 'SCTECH_TIMEOUT' })));
        req.on('error', falhar);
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
            const xml = zlib.gunzipSync(Buffer.from(v, 'base64')).toString('utf8').replace(/^﻿/, '');
            if (xml.trim().startsWith('<')) return xml;
        } catch (e) { /* tenta o proximo */ }
    }
    return null;
}
const chaveDoXml = xml => { const m = /<infNFSe[^>]*\sId="NFS(\d{50})"/.exec(xml || ''); return m ? m[1] : ''; };
const numeroDoXml = xml => { const m = /<nNFSe>\s*(\d+)\s*<\/nNFSe>/.exec(xml || ''); return m ? m[1] : ''; };
function chaveDoJson(json) {
    for (const [k, v] of varrer(json)) if (/chave/.test(k) && typeof v === 'string' && /^\d{50}$/.test(v.trim())) return v.trim();
    return '';
}
const pareceXml = buf => /^\s*(﻿)?<(\?xml|NFSe|nfse)/i.test(buf.toString('utf8', 0, Math.min(buf.length, 200)));

// ---------- emissao (POST /nfse) ----------
// -> { resultado:'autorizada', chave, numero, xmlNfse } | { resultado:'rejeitada', erros:[...], motivo? }
//    | { resultado:'desconhecido', mensagem }
function interpretarEmissao(status, corpoBuf) {
    const json = lerJson(corpoBuf);
    const erros = lerListaErros(json, ['erros', 'erro']);
    const alertas = lerListaErros(json, ['alertas']);
    if (status === 200 || status === 201) {
        let xml = xmlDaResposta(json);
        if (!xml && pareceXml(corpoBuf)) xml = corpoBuf.toString('utf8').replace(/^﻿/, '');
        if (erros.length && !xml) return { resultado: 'rejeitada', erros, alertas };
        const chave = chaveDoXml(xml) || chaveDoJson(json);
        if (xml || chave) return { resultado: 'autorizada', chave, numero: numeroDoXml(xml), xmlNfse: xml || null, alertas, precisaBuscar: !xml };
        return { resultado: 'desconhecido', mensagem: 'A Receita respondeu com sucesso, mas o SCTech não conseguiu ler a nota na resposta.' };
    }
    if (status === 401 || status === 403) {
        return { resultado: 'rejeitada', motivo: 'certificado', erros: [{ codigo: 'HTTP' + status, descricao: 'Certificado recusado pela Receita (TLS).', complemento: 'Confira se o certificado A1 é ICP-Brasil, está válido e é o da empresa que emite a nota.' }] };
    }
    if (status === 408 || status === 409 || status >= 500) {
        // 409 pode ser "DPS ja recebida": a nota talvez exista. 5xx: processamento incerto. Em ambos a consulta decide.
        return { resultado: 'desconhecido', mensagem: 'A Receita respondeu com erro ' + status + ' e não é possível saber se a nota foi gerada.', erros };
    }
    if (status === 404) {
        return { resultado: 'rejeitada', motivo: 'endereco', erros: [{ codigo: 'HTTP404', descricao: 'A Receita não encontrou o endereço do serviço de emissão.', complemento: 'Se o ambiente é Testes, tente o outro caminho em Configurações fiscais (Avançado).' }] };
    }
    if (erros.length) return { resultado: 'rejeitada', erros, alertas };
    const msg = json && (campo(json, 'message') || campo(json, 'mensagem'));
    return { resultado: 'rejeitada', erros: [{ codigo: 'HTTP' + status, descricao: msg ? String(msg) : 'A Receita recusou o envio (HTTP ' + status + ').', complemento: '' }] };
}

// ---------- consulta ----------
// Ordem: HEAD /dps/{id}; existe -> GET /dps/{id} (chave) -> GET /nfse/{chave} (XML). O "DPS" no inicio do id NAO esta confirmado: testa os dois.
function interpretarNfse(res) {
    if (!res || res.status < 200 || res.status > 299) return null;
    if (pareceXml(res.corpo)) return res.corpo.toString('utf8').replace(/^﻿/, '');
    return xmlDaResposta(lerJson(res.corpo));
}

module.exports = {
    configDoAmbiente, baseUrl, requisitar, mensagemRede, lerJson, interpretarEmissao, interpretarNfse,
    xmlDaResposta, chaveDoXml, numeroDoXml, chaveDoJson, lerListaErros, campo, pareceXml,
    CAMINHOS_TESTES, CAMINHO_TESTES_PADRAO, URL_TESTES, URL_PRODUCAO, CAMINHO_PRODUCAO,
};
