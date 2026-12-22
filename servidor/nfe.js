'use strict';
// Rotas /api/nfe/* do servidor local: NF-e modelo 55 (layout 4.00) - assinatura, envio e consulta na SEFAZ do estado da empresa.
// SO HOMOLOGACAO nesta etapa: ambiente 'producao' e recusado aqui (erro producao_bloqueada), alem de na tela.
// Usa o MESMO certificado em memoria da NFS-e (cofre do nfse.js) e a mesma configuracao de TLS/prazos (sefin.requisitarUrl).
// A senha do certificado nao passa por aqui. Todas as rotas recebem POST com JSON (a protecao de cabecalhos/Origem fica em servidor.js).
//
// POST /api/nfe/status     { uf, ambiente, svc? }                 -> { ok, cStat, xMotivo, tipo? }   (svc:true = status do SVC da UF; tipo 'SVC-AN'|'SVC-RS')
// POST /api/nfe/autorizar  { uf, ambiente, xml }                  -> { ok, resultado, cStat, xMotivo, protocolo, dhRecbto, chave, xml_proc, xml_assinado }
//     O endereco vem do tpEmis do XML: 1 = autorizador normal da UF; 6 (SVC-AN) / 7 (SVC-RS) = contingencia, so o SVC da propria UF
//     (senao 400 xml_invalido "Este estado usa a contingencia SVC-xx."), exigindo ide/dhCont e ide/xJust. Outro tpEmis = 400.
// POST /api/nfe/consultar  { uf, ambiente, chave, svc?, xml?|xml_assinado? } -> { ok, situacao, cStat, xMotivo, protocolo, dhRecbto, xml_prot, xml_proc }
// POST /api/nfe/evento     { uf, ambiente, xml }                  -> { ok, resultado, tpEvento, chave, nSeq, cStat, xMotivo, protocolo, dhRegEvento, xml_proc }
//     svc:true + chave com tpEmis 6/7 (posicao 35, do SVC da UF) = consulta no SVC; senao, no autorizador normal.
//     xml = <evento> SEM assinatura (cancelamento 110111 ou carta de correcao 110110); resultado: registrado|rejeitado|duplicidade|desconhecido|nao_enviado
// POST /api/nfe/inutilizar { uf, ambiente, xml }                  -> { ok, resultado, cStat, xMotivo, protocolo, dhRecbto, xml_proc, mensagem? }
//     xml = <inutNFe> SEM assinatura; resultado: homologada|ja_inutilizada (563, mesma faixa)|rejeitada|indisponivel (AC/BA/SP, HTTP 404, cStat 998)|desconhecido|nao_enviada
// Eventos e inutilizacao vao SEMPRE ao autorizador normal (o SVC nao tem inutilizacao; notas de contingencia cancelam na SEFAZ normal).
// (opcional em todas: sha256 do certificado; sem ele vale o ultimo certificado carregado)
// Respostas de negocio vem com HTTP 200; erro de uso (JSON ruim, campo faltando, producao, XML fora do XSD) vem 400/409.

const xmldsig = require('./xmldsig.js');
const sefin = require('./sefin.js');
const nfeWs = require('./nfe-ws.js');
const nfeXsd = require('./nfe-xsd.js');
const NfeEventoCore = require('../js/nfe-evento-core.js');   // nucleo UMD (puro): so envolverLote, ufSemInutilizacao e MSG_SEM_INUT
const CnpjCore = require('../js/cnpj-core.js');   // nucleo UMD (puro): confere o CNPJ do XML com o do certificado (letras, mascara e minuscula)

const NS_NFE = 'http://www.portalfiscal.inf.br/nfe';
const ID_NFE = /^NFe(\d{6}[0-9A-Z]{12}\d{26})$/;
const CHAVE = /^\d{6}[0-9A-Z]{12}\d{26}$/;
const LIMITE_LOG = 20000;

const erroUso = (status, erro, mensagem, extra) => ({ status, json: Object.assign({ ok: false, erro, mensagem }, extra || {}) });
const ok = json => ({ status: 200, json: Object.assign({ ok: true }, json) });

// ---------- leitura tolerante do SOAP/XML de resposta (texto; o protNFe volta a ser copiado do jeito que a SEFAZ mandou) ----------
const NOME = '(?:[\\w.\\-]+:)?';
function bloco(xml, nome) {
    const m = new RegExp('<' + NOME + nome + '(?=[\\s>/])[\\s\\S]*?</' + NOME + nome + '>').exec(xml || '');
    return m ? m[0] : '';
}
const ENTIDADES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': '\'' };
function texto(xml, nome) {
    const m = new RegExp('<' + NOME + nome + '>([^<]*)</' + NOME + nome + '>').exec(xml || '');
    return m ? m[1].replace(/&(amp|lt|gt|quot|apos);/g, e => ENTIDADES[e]).trim() : '';
}
const semBlocos = (xml, nomes) => nomes.reduce((x, n) => { const b = bloco(x, n); return b ? x.replace(b, '') : x; }, xml);

// Mensagens de rede do sefin.js falam em "Receita"; aqui e a SEFAZ.
const paraSefaz = m => String(m || '').replace(/\bda Receita\b/g, 'da SEFAZ').replace(/\bcom a Receita\b/g, 'com a SEFAZ').replace(/\bA Receita\b/g, 'A SEFAZ').replace(/\bà Receita\b/g, 'à SEFAZ');

function envelopeSoap(ns, mensagem) {
    return '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body>'
        + '<nfeDadosMsg xmlns="' + ns + '">' + mensagem + '</nfeDadosMsg></soap:Body></soap:Envelope>';
}
const semDeclaracao = xml => String(xml).replace(/^﻿/, '').replace(/^\s*<\?xml[^>]*\?>\s*/, '');

// ---------- cStat ----------
// autorizacao: protocolo da NF-e (infProt/cStat) se houver, senao o do lote.
function classificarAutorizacao(cStat, temProtocolo) {
    if (cStat === '100' || cStat === '150') return 'autorizada';
    if (cStat === '110' || cStat === '301' || cStat === '302') return 'denegada';
    if (cStat === '204' || cStat === '539') return 'duplicidade';
    if (!temProtocolo && (cStat === '103' || cStat === '104' || cStat === '105')) return 'desconhecido';   // lote sem resultado (sincronismo inesperado): consultar a chave
    return 'rejeitada';
}
function classificarSituacao(cStat) {
    if (cStat === '100' || cStat === '150') return 'autorizada';
    if (cStat === '110' || cStat === '301' || cStat === '302') return 'denegada';
    if (cStat === '101' || cStat === '151' || cStat === '155') return 'cancelada';
    if (cStat === '217') return 'inexistente';
    return 'desconhecido';
}

function criarRotas(opcoes) {
    opcoes = opcoes || {};
    const cofre = opcoes.cofre;
    const diag = opcoes.diag;
    const sefaz = opcoes.sefaz || {};   // so testes: { mapearUrl(url) -> url, timeoutMs, prazoMs }
    const cfg = Object.assign({}, opcoes.sefin || sefin.configDoAmbiente(process.env));
    if (sefaz.timeoutMs) cfg.timeoutMs = sefaz.timeoutMs;
    if (sefaz.prazoMs) cfg.prazoMs = sefaz.prazoMs;
    const mapearUrl = typeof sefaz.mapearUrl === 'function' ? sefaz.mapearUrl : (u => u);
    const emAndamento = new Set();    // chaves sendo enviadas agora (clique duplo / duas abas): so uma sai
    let seqLote = 0;

    // ---------- entrada comum ----------
    function lerEntrada(c) {
        const amb = String(c.ambiente == null ? '' : c.ambiente);
        if (amb === 'producao') return { erro: erroUso(400, 'producao_bloqueada', 'A emissão de NF-e em produção ainda não está liberada. Use o ambiente de homologação.') };
        if (amb !== 'testes' && amb !== 'homologacao') return { erro: erroUso(400, 'ambiente', 'Ambiente inválido (use testes/homologacao).') };
        if (!nfeWs.ufValida(c.uf)) return { erro: erroUso(400, 'uf_invalida', 'UF inválida.') };
        return { uf: nfeWs.normalizarUf(c.uf) };
    }
    function lerCredencial(c) {
        const cred = c.sha256 ? cofre.obter(c.sha256) : cofre.ultima();
        if (!cred) return { erro: erroUso(409, 'certificado_nao_carregado', 'A senha do certificado ainda não foi informada neste servidor.') };
        return { cred };
    }

    // ---------- chamada SOAP ----------
    // -> { status, texto } ou lanca { rede, codigo, mensagem, enviou } (mensagem ja trocada para SEFAZ)
    // tpEmis 6/7 = contingencia SVC da UF (omitido/1 = autorizador normal)
    async function chamar(cred, uf, servico, mensagem, ctx, tpEmis) {
        const sv = nfeWs.SERVICOS[servico];
        const urlOriginal = nfeWs.url(uf, servico, 'testes', { tpEmis });
        const alvo = mapearUrl(urlOriginal);
        const base = { uf, servico, chave: ctx.chave, metodo: 'POST' };
        if (tpEmis === 6 || tpEmis === 7) base.tpEmis = tpEmis;
        let urlVista = urlOriginal;
        const observador = ev => {
            if (ev.fase === 'pedido') diag.registrar('http_pedido', Object.assign({}, base, { url: urlOriginal, tamanhoCorpo: ev.tamanhoCorpo, nfe: true }));
            else if (ev.fase === 'tls') diag.registrar('tls', Object.assign({}, base, { url: urlVista }, ev, { fase: undefined }));
            else if (ev.fase === 'resposta') {
                ctx.http = { status: ev.status, ms: ev.ms };
                const t = ev.corpo.toString('utf8');
                diag.registrar('http_resposta', Object.assign({}, base, { url: urlVista, status: ev.status, contentType: ev.headers && ev.headers['content-type'], ms: ev.ms,
                    tamanhoCorpo: ev.corpo.length, corpo: t.length > LIMITE_LOG ? t.slice(0, LIMITE_LOG) + '…' : t }));
            } else if (ev.fase === 'erro') {
                ctx.http = { erro: ev.codigo, ms: ev.ms };
                diag.registrar('http_erro', Object.assign({}, base, { url: urlVista, codigo: ev.codigo, mensagem: paraSefaz(ev.mensagem), enviou: ev.enviou, ms: ev.ms }));
            }
        };
        try {
            const r = await sefin.requisitarUrl(cfg, cred, {
                ambiente: 'testes', urlTexto: alvo, metodo: 'POST', corpo: envelopeSoap(sv.ns, semDeclaracao(mensagem)),
                tipoConteudo: 'application/soap+xml; charset=utf-8; action="' + sv.ns + '/' + sv.metodo + '"',
                accept: 'application/soap+xml, text/xml;q=0.9, */*;q=0.5', observador,
            });
            return { status: r.status, texto: r.corpo.toString('utf8').replace(/^﻿/, '') };
        } catch (e) {
            if (e && e.rede) throw Object.assign({}, e, { mensagem: paraSefaz(e.mensagem) });
            throw e;
        }
    }

    // ---------- NF-e: conferencias e assinatura ----------
    // -> { erro: mensagem, codigo? } | { chave, id, cnpj, tpEmis }
    function conferirNfe(xml, uf, cred) {
        if (typeof xml !== 'string' || !xml.trim()) return { erro: 'Falta o XML da NF-e.' };
        let raiz;
        try { raiz = xmldsig.analisar(xml); } catch (e) { return { erro: 'O XML da NF-e não pôde ser lido: ' + e.message }; }
        const filho = (no, nome) => (no && no.filhos || []).find(f => typeof f !== 'string' && f.nome === nome);
        const txt = no => (no && no.filhos || []).filter(f => typeof f === 'string').join('').trim();
        if (raiz.nome !== 'NFe') return { erro: 'O XML enviado não é uma NF-e (a raiz precisa ser <NFe>).' };
        if (raiz.ns.get('') !== NS_NFE) return { erro: 'A NF-e precisa declarar o namespace ' + NS_NFE + ' na própria tag <NFe>.' };
        const inf = filho(raiz, 'infNFe');
        if (!inf) return { erro: 'O XML da NF-e não tem <infNFe>.' };
        const id = (inf.attrs.find(a => a.nome === 'Id') || {}).valor || '';
        const m = ID_NFE.exec(id);
        if (!m) return { erro: 'O identificador da NF-e (Id) é inválido.' };
        const ide = filho(inf, 'ide');
        if (txt(filho(ide, 'tpAmb')) !== '2') return { erro: 'O ambiente da NF-e não é homologação (tpAmb 2); a nota não foi enviada.' };
        if (txt(filho(ide, 'mod')) !== '55') return { erro: 'O modelo da NF-e precisa ser 55.' };
        const cUF = nfeWs.codigoUf(uf);
        if (txt(filho(ide, 'cUF')) !== cUF || m[1].slice(0, 2) !== cUF) return { erro: 'A UF da NF-e não confere com a UF da empresa (' + uf + ').' };
        const tpEmis = Number(txt(filho(ide, 'tpEmis')));
        if (tpEmis !== 1) {
            const svc = nfeWs.contingencia(uf);
            if (tpEmis !== 6 && tpEmis !== 7) return { erro: 'O tipo de emissão (tpEmis) da NF-e não é suportado; use 1 (normal) ou a contingência SVC do estado.' };
            if (tpEmis !== nfeWs.TPEMIS_SVC[svc]) return { erro: 'Este estado usa a contingência ' + svc + '.' };
            if (!txt(filho(ide, 'dhCont')) || !txt(filho(ide, 'xJust'))) return { erro: 'A NF-e em contingência precisa de data/hora de entrada (dhCont) e justificativa (xJust).' };
        }
        if (m[1][34] !== String(tpEmis)) return { erro: 'A chave de acesso não confere com o tipo de emissão (tpEmis) da NF-e.' };
        const emit = filho(inf, 'emit');
        const cnpj = txt(filho(emit, 'CNPJ'));
        if (CnpjCore.confere(cnpj, cred.cnpj) === false) {
            return { erro: 'O CNPJ do certificado digital (' + cred.cnpj + ') é diferente do CNPJ do emitente da NF-e (' + cnpj + '). A SEFAZ exige o certificado do emitente.', codigo: 'cnpj_diferente' };
        }
        return { chave: m[1], id, cnpj, tpEmis };
    }
    function assinarNfe(xml, cred) {
        return xmldsig.assinarNfe(semDeclaracao(xml), { chavePem: cred.chavePem, certDerB64: cred.certDerB64, algoritmo: 'sha1' });
    }
    // Valida contra o XSD oficial. -> null (ok) ou resposta de erro de uso com erros_xsd
    async function validarXsd(xml, esquema, o) {
        const r = await nfeXsd.validar(xml, esquema);
        if (r.ok) return null;
        const erros = r.erros.map(e => ({ linha: e.linha, mensagem: 'Esquema oficial da NF-e' + (e.linha ? ' (linha ' + e.linha + ')' : '') + ': ' + e.mensagem }));
        return erroUso(400, 'xml_invalido', (o && o.mensagem) || 'O XML não está de acordo com o esquema oficial da NF-e 4.00. Nada foi enviado à SEFAZ.', { erros_xsd: erros });
    }
    const montarProc = (nfeAssinada, prot) => '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="' + NS_NFE + '" versao="4.00">' + semDeclaracao(nfeAssinada) + prot + '</nfeProc>';

    // ---------- status ----------
    async function statusInterno(c, d) {
        const e = lerEntrada(c); if (e.erro) return e.erro;
        const lc = lerCredencial(c); if (lc.erro) return lc.erro;
        const msg = '<consStatServ xmlns="' + NS_NFE + '" versao="4.00"><tpAmb>2</tpAmb><cUF>' + nfeWs.codigoUf(e.uf) + '</cUF><xServ>STATUS</xServ></consStatServ>';
        const inv = await validarXsd(msg, 'consStatServ'); if (inv) return inv;
        const svc = c.svc === true ? nfeWs.contingencia(e.uf) : null;   // svc:true = status do SVC da UF
        const tipo = svc ? { tipo: svc } : {};
        let res;
        try { res = await chamar(lc.cred, e.uf, 'status', msg, d, svc ? nfeWs.TPEMIS_SVC[svc] : 1); }
        catch (x) { return ok(Object.assign({ ok: false, erro: 'sem_conexao', mensagem: x.mensagem || 'Falha na comunicação com a SEFAZ.', cStat: '', xMotivo: '' }, tipo)); }
        const ret = bloco(res.texto, 'retConsStatServ');
        const cStat = texto(ret, 'cStat'), xMotivo = texto(ret, 'xMotivo');
        if (!ret || !cStat) return ok(Object.assign({ ok: false, erro: 'resposta_invalida', mensagem: 'A SEFAZ respondeu HTTP ' + res.status + ' sem um retorno de status legível.', cStat: '', xMotivo: '' }, tipo));
        return ok(Object.assign({ ok: cStat === '107', cStat, xMotivo }, tipo));
    }
    async function rotaStatus(c) {
        const t0 = Date.now(); const d = {};
        const r = await statusInterno(c, d); const j = r.json || {};
        diag.registrar('nfe_status', { ambiente: String(c.ambiente || ''), uf: String(c.uf || ''), ms: Date.now() - t0, httpStatus: d.http && d.http.status, httpErro: d.http && d.http.erro,
            statusLocal: r.status, cStat: j.cStat, xMotivo: j.xMotivo, erro: j.erro, mensagem: j.mensagem });
        return r;
    }

    // ---------- autorizar ----------
    async function autorizarInterno(c, d) {
        const e = lerEntrada(c); if (e.erro) return e.erro;
        const lc = lerCredencial(c); if (lc.erro) return lc.erro;
        const conf = conferirNfe(c.xml, e.uf, lc.cred);
        if (conf.erro) return erroUso(400, conf.codigo || 'xml_invalido', conf.erro);
        const chave = conf.chave;
        d.chave = chave;
        d.tpEmis = conf.tpEmis;
        let assinado;
        try { assinado = assinarNfe(c.xml, lc.cred); } catch (x) { return erroUso(400, 'xml_invalido', x.message); }
        const idLote = String(Date.now()) + String(++seqLote % 100).padStart(2, '0');   // 15 digitos
        const lote = '<enviNFe xmlns="' + NS_NFE + '" versao="4.00"><idLote>' + idLote + '</idLote><indSinc>1</indSinc>' + assinado + '</enviNFe>';
        const inv = await validarXsd(lote, 'enviNFe'); if (inv) return inv;   // nada sai se o XML nao passa no XSD
        diag.registrar('nfe_assinada', { uf: e.uf, chave, algoritmo: 'sha1', tamanhoXml: Buffer.byteLength(assinado, 'utf8'), xml: assinado });
        if (emAndamento.has(chave)) return erroUso(409, 'em_andamento', 'Esta NF-e já está sendo enviada. Aguarde o resultado.');
        emAndamento.add(chave);
        try {
            let res;
            try { res = await chamar(lc.cred, e.uf, 'autorizacao', lote, d, conf.tpEmis); }
            catch (x) {
                // conexao que nem subiu: nada saiu; qualquer outra falha pode ter chegado a SEFAZ -> consultar a chave antes de reenviar
                if (x && x.rede && !x.enviou) return ok({ resultado: 'nao_enviada', mensagem: x.mensagem, chave, xml_assinado: assinado });
                return ok({ resultado: 'desconhecido', mensagem: (x && x.mensagem) || 'Falha na comunicação com a SEFAZ.', chave, xml_assinado: assinado, cStat: '', xMotivo: '', protocolo: '', dhRecbto: '', xml_proc: null });
            }
            return ok(interpretarAutorizacao(res, chave, assinado));
        } finally { emAndamento.delete(chave); }
    }
    function interpretarAutorizacao(res, chave, assinado) {
        const base = { chave, xml_assinado: assinado, cStat: '', xMotivo: '', protocolo: '', dhRecbto: '', xml_proc: null };
        const incerto = mensagem => Object.assign(base, { resultado: 'desconhecido', mensagem });
        const ret = bloco(res.texto, 'retEnviNFe');
        if (!ret) {
            if (res.status === 403) return Object.assign(base, { resultado: 'rejeitada', xMotivo: 'Certificado recusado pela SEFAZ (TLS). Confira se o certificado A1 é ICP-Brasil, está válido e é o da empresa emitente.' });
            return incerto('A SEFAZ respondeu HTTP ' + res.status + ' sem um retorno de lote legível; consulte a chave antes de reenviar.');
        }
        const prot = bloco(ret, 'protNFe');
        const infProt = bloco(prot, 'infProt');
        const lote = semBlocos(ret, ['protNFe']);
        const cStatLote = texto(lote, 'cStat'), xMotivoLote = texto(lote, 'xMotivo');
        const cStat = prot ? texto(infProt, 'cStat') : cStatLote;
        const xMotivo = prot ? texto(infProt, 'xMotivo') : xMotivoLote;
        if (!cStat) return incerto('O retorno da SEFAZ não trouxe o código de resultado; consulte a chave antes de reenviar.');
        const chProt = texto(infProt, 'chNFe');
        if (prot && chProt && chProt !== chave) return Object.assign(incerto('O protocolo devolvido é de outra chave de acesso; consulte a chave antes de reenviar.'), { cStat, xMotivo });
        const resultado = classificarAutorizacao(cStat, !!prot);
        Object.assign(base, { resultado, cStat, xMotivo, protocolo: texto(infProt, 'nProt'), dhRecbto: texto(infProt, 'dhRecbto') || texto(lote, 'dhRecbto') });
        if (resultado === 'autorizada') {
            if (!prot) return incerto('A SEFAZ informou autorização sem o protocolo; consulte a chave antes de reenviar.');
            base.xml_proc = montarProc(assinado, prot);
        }
        if (resultado === 'desconhecido') base.mensagem = 'A SEFAZ ainda não tem o resultado do lote (cStat ' + cStat + '); consulte a chave antes de reenviar.';
        if (resultado === 'duplicidade') base.mensagem = 'A SEFAZ já tem uma NF-e com esta numeração (cStat ' + cStat + '); consulte a chave.';
        return base;
    }
    async function rotaAutorizar(c) {
        const t0 = Date.now(); const d = {};
        const r = await autorizarInterno(c, d); const j = r.json || {};
        diag.registrar('nfe_resultado', { ambiente: String(c.ambiente || ''), uf: String(c.uf || ''), chave: j.chave || d.chave, ms: Date.now() - t0, httpStatus: d.http && d.http.status, httpErro: d.http && d.http.erro,
            statusLocal: r.status, resultado: j.resultado, cStat: j.cStat, xMotivo: j.xMotivo, protocolo: j.protocolo, erro: j.ok === false ? j.erro : undefined, mensagem: j.mensagem,
            erros: j.erros_xsd });
        return r;
    }

    // ---------- consultar ----------
    async function consultarInterno(c, d) {
        const e = lerEntrada(c); if (e.erro) return e.erro;
        const chave = String(c.chave == null ? '' : c.chave).trim();
        if (!CHAVE.test(chave)) return erroUso(400, 'chave', 'Chave de acesso inválida (44 caracteres).');
        if (/[A-Z]/.test(chave) && !CnpjCore.chaveValida(chave)) return erroUso(400, 'chave', 'Chave de acesso inválida (dígito verificador não confere).');   // com letras o DV e' conferido; so de numeros segue como sempre
        d.chave = chave;
        const lc = lerCredencial(c); if (lc.erro) return lc.erro;
        // A NF-e (opcional) serve para montar o nfeProc quando a SEFAZ confirma a autorizacao: ja assinada, ou sem assinar (a assinatura RSA e deterministica)
        let nfeAssinada = '';
        const xmlNfe = typeof c.xml_assinado === 'string' && c.xml_assinado ? c.xml_assinado : (typeof c.xml === 'string' && c.xml ? c.xml : '');
        if (xmlNfe) {
            const conf = conferirNfe(xmlNfe, e.uf, lc.cred);
            if (conf.erro) return erroUso(400, conf.codigo || 'xml_invalido', conf.erro);
            if (conf.chave !== chave) return erroUso(400, 'xml_invalido', 'O XML da NF-e não é da chave consultada.');
            if (/<(?:[\w.\-]+:)?Signature[\s>]/.test(xmlNfe)) nfeAssinada = xmlNfe;
            else { try { nfeAssinada = assinarNfe(xmlNfe, lc.cred); } catch (x) { return erroUso(400, 'xml_invalido', x.message); } }
        }
        const msg = '<consSitNFe xmlns="' + NS_NFE + '" versao="4.00"><tpAmb>2</tpAmb><xServ>CONSULTAR</xServ><chNFe>' + chave + '</chNFe></consSitNFe>';
        const inv = await validarXsd(msg, 'consSitNFe'); if (inv) return inv;
        // SVC so com svc:true E chave emitida em contingencia da UF (tpEmis da chave = SVC da UF); senao, autorizador normal
        const tpChave = Number(chave[34]);
        const tpConsulta = c.svc === true && tpChave === nfeWs.TPEMIS_SVC[nfeWs.contingencia(e.uf)] ? tpChave : 1;
        let res;
        try { res = await chamar(lc.cred, e.uf, 'consulta', msg, d, tpConsulta); }
        catch (x) { return ok({ situacao: 'desconhecido', mensagem: x.mensagem || 'Falha na comunicação com a SEFAZ.', chave, cStat: '', xMotivo: '', protocolo: '', dhRecbto: '', xml_prot: null, xml_proc: null }); }
        const ret = bloco(res.texto, 'retConsSitNFe');
        const sai = { chave, cStat: '', xMotivo: '', protocolo: '', dhRecbto: '', xml_prot: null, xml_proc: null };
        if (!ret) return ok(Object.assign(sai, { situacao: 'desconhecido', mensagem: 'A SEFAZ respondeu HTTP ' + res.status + ' sem um retorno de consulta legível.' }));
        const prot = bloco(ret, 'protNFe');
        const infProt = bloco(prot, 'infProt');
        const topo = semBlocos(ret, ['protNFe', 'procEventoNFe']);
        const cStat = texto(topo, 'cStat');
        const situacao = classificarSituacao(cStat);
        Object.assign(sai, { situacao, cStat, xMotivo: texto(topo, 'xMotivo'), protocolo: texto(infProt, 'nProt'), dhRecbto: texto(infProt, 'dhRecbto') || texto(topo, 'dhRecbto'), xml_prot: prot || null });
        if (situacao === 'autorizada' && prot && nfeAssinada) sai.xml_proc = montarProc(nfeAssinada, prot);
        return ok(sai);
    }
    async function rotaConsultar(c) {
        const t0 = Date.now(); const d = {};
        const r = await consultarInterno(c, d); const j = r.json || {};
        diag.registrar('nfe_consulta', { ambiente: String(c.ambiente || ''), uf: String(c.uf || ''), chave: d.chave, ms: Date.now() - t0, httpStatus: d.http && d.http.status, httpErro: d.http && d.http.erro,
            statusLocal: r.status, situacao: j.situacao, cStat: j.cStat, xMotivo: j.xMotivo, protocolo: j.protocolo, temXmlProc: j.xml_proc ? true : undefined, erro: j.ok === false ? j.erro : undefined, mensagem: j.mensagem });
        return r;
    }

    // ---------- eventos (cancelamento 110111 / carta de correcao 110110) e inutilizacao ----------
    const filhoDe = (no, nome) => (no && no.filhos || []).find(f => typeof f !== 'string' && f.nome === nome);
    const txtDe = no => (no && no.filhos || []).filter(f => typeof f === 'string').join('').trim();
    const campo = (no, nome) => txtDe(filhoDe(no, nome));
    const ESQUEMA_EVENTO = { '110111': 'envEventoCancNFe', '110110': 'envCCe' };

    // -> { erro, codigo? } | { chave, tpEvento, nSeq, id, cnpj }
    function conferirEvento(xml, uf, cred) {
        if (typeof xml !== 'string' || !xml.trim()) return { erro: 'Falta o XML do evento.' };
        let raiz;
        try { raiz = xmldsig.analisar(xml); } catch (e) { return { erro: 'O XML do evento não pôde ser lido: ' + e.message }; }
        if (raiz.nome !== 'evento') return { erro: 'O XML enviado não é um evento da NF-e (a raiz precisa ser <evento>).' };
        if (raiz.ns.get('') !== NS_NFE) return { erro: 'O evento precisa declarar o namespace ' + NS_NFE + ' na própria tag <evento>.' };
        const inf = filhoDe(raiz, 'infEvento');
        if (!inf) return { erro: 'O XML do evento não tem <infEvento>.' };
        const id = (inf.attrs.find(a => a.nome === 'Id') || {}).valor || '';
        const chave = campo(inf, 'chNFe'), tpEvento = campo(inf, 'tpEvento'), nSeq = campo(inf, 'nSeqEvento');
        if (!ESQUEMA_EVENTO[tpEvento]) return { erro: 'Tipo de evento não suportado (use 110111 cancelamento ou 110110 carta de correção).' };
        if (!CHAVE.test(chave)) return { erro: 'A chave de acesso do evento é inválida.' };
        if (!/^\d{1,2}$/.test(nSeq)) return { erro: 'A sequência do evento (nSeqEvento) é inválida.' };
        if (id !== 'ID' + tpEvento + chave + nSeq.padStart(2, '0')) return { erro: 'O identificador do evento (Id) não confere com o tipo, a chave e a sequência.' };
        if (campo(inf, 'tpAmb') !== '2') return { erro: 'O ambiente do evento não é homologação (tpAmb 2); nada foi enviado.' };
        const cUF = nfeWs.codigoUf(uf);
        if (campo(inf, 'cOrgao') !== cUF || chave.slice(0, 2) !== cUF) return { erro: 'A UF do evento não confere com a UF da empresa (' + uf + ').' };
        const cnpj = campo(inf, 'CNPJ');
        if (CnpjCore.confere(cnpj, cred.cnpj) === false) {
            return { erro: 'O CNPJ do certificado digital (' + cred.cnpj + ') é diferente do CNPJ do evento (' + cnpj + '). A SEFAZ exige o certificado do emitente.', codigo: 'cnpj_diferente' };
        }
        return { chave, tpEvento, nSeq: Number(nSeq), id, cnpj };
    }
    // -> { erro, codigo? } | { id, cnpj, serie, ini, fim }
    function conferirInut(xml, uf, cred) {
        if (typeof xml !== 'string' || !xml.trim()) return { erro: 'Falta o XML da inutilização.' };
        let raiz;
        try { raiz = xmldsig.analisar(xml); } catch (e) { return { erro: 'O XML da inutilização não pôde ser lido: ' + e.message }; }
        if (raiz.nome !== 'inutNFe') return { erro: 'O XML enviado não é uma inutilização (a raiz precisa ser <inutNFe>).' };
        if (raiz.ns.get('') !== NS_NFE) return { erro: 'A inutilização precisa declarar o namespace ' + NS_NFE + ' na própria tag <inutNFe>.' };
        const inf = filhoDe(raiz, 'infInut');
        if (!inf) return { erro: 'O XML da inutilização não tem <infInut>.' };
        const id = (inf.attrs.find(a => a.nome === 'Id') || {}).valor || '';
        if (!/^ID\d{4}[0-9A-Z]{12}\d{25}$/.test(id)) return { erro: 'O identificador da inutilização (Id) é inválido.' };
        if (campo(inf, 'tpAmb') !== '2') return { erro: 'O ambiente da inutilização não é homologação (tpAmb 2); nada foi enviado.' };
        if (campo(inf, 'mod') !== '55') return { erro: 'O modelo da inutilização precisa ser 55.' };
        const cUF = nfeWs.codigoUf(uf);
        if (campo(inf, 'cUF') !== cUF) return { erro: 'A UF da inutilização não confere com a UF da empresa (' + uf + ').' };
        const cnpj = campo(inf, 'CNPJ');
        if (CnpjCore.confere(cnpj, cred.cnpj) === false) {
            return { erro: 'O CNPJ do certificado digital (' + cred.cnpj + ') é diferente do CNPJ da inutilização (' + cnpj + '). A SEFAZ exige o certificado do emitente.', codigo: 'cnpj_diferente' };
        }
        const esperado = 'ID' + cUF + campo(inf, 'ano').padStart(2, '0') + CnpjCore.normalizar(cnpj) + '55' + campo(inf, 'serie').padStart(3, '0') + campo(inf, 'nNFIni').padStart(9, '0') + campo(inf, 'nNFFin').padStart(9, '0');
        if (id !== esperado) return { erro: 'O identificador da inutilização (Id) não confere com a UF, o ano, o CNPJ, a série e a faixa informados.' };
        return { id, cnpj, serie: Number(campo(inf, 'serie')), ini: Number(campo(inf, 'nNFIni')), fim: Number(campo(inf, 'nNFFin')) };
    }
    const assinarGeral = (xml, cred, raizNome, infNome) =>
        xmldsig.assinar(semDeclaracao(xml), { chavePem: cred.chavePem, certDerB64: cred.certDerB64, algoritmo: 'sha1', raizNome, infNome });
    const novoIdLote = () => String(Date.now()) + String(++seqLote % 100).padStart(2, '0');   // 15 digitos

    // ---------- evento ----------
    async function eventoInterno(c, d) {
        const e = lerEntrada(c); if (e.erro) return e.erro;
        const lc = lerCredencial(c); if (lc.erro) return lc.erro;
        const conf = conferirEvento(c.xml, e.uf, lc.cred);
        if (conf.erro) return erroUso(400, conf.codigo || 'xml_invalido', conf.erro);
        const { chave, tpEvento, nSeq } = conf;
        Object.assign(d, { chave, tpEvento, nSeq });
        let assinado;
        try { assinado = assinarGeral(c.xml, lc.cred, 'evento', 'infEvento'); } catch (x) { return erroUso(400, 'xml_invalido', x.message); }
        const lote = NfeEventoCore.envolverLote(assinado, novoIdLote());
        const inv = await validarXsd(lote, ESQUEMA_EVENTO[tpEvento], { mensagem: 'O evento não está de acordo com o esquema oficial da NF-e. Nada foi enviado à SEFAZ.' }); if (inv) return inv;
        diag.registrar('nfe_evento_assinado', { uf: e.uf, chave, tpEvento, nSeq, algoritmo: 'sha1', tamanhoXml: Buffer.byteLength(assinado, 'utf8'), xml: assinado });
        const guarda = 'evento:' + chave + ':' + tpEvento + ':' + nSeq;
        if (emAndamento.has(guarda)) return erroUso(409, 'em_andamento', 'Este evento já está sendo enviado. Aguarde o resultado.');
        emAndamento.add(guarda);
        try {
            const base = { tpEvento, chave, nSeq, cStat: '', xMotivo: '', protocolo: '', dhRegEvento: '', xml_proc: null };
            let res;
            try { res = await chamar(lc.cred, e.uf, 'evento', lote, d); }
            catch (x) {
                if (x && x.rede && !x.enviou) return ok(Object.assign(base, { resultado: 'nao_enviado', mensagem: x.mensagem }));
                return ok(Object.assign(base, { resultado: 'desconhecido', mensagem: (x && x.mensagem) || 'Falha na comunicação com a SEFAZ.' }));
            }
            return ok(interpretarEvento(res, base, assinado));
        } finally { emAndamento.delete(guarda); }
    }
    function interpretarEvento(res, base, assinado) {
        const incerto = mensagem => Object.assign(base, { resultado: 'desconhecido', mensagem });
        const ret = bloco(res.texto, 'retEnvEvento');
        if (!ret) {
            if (res.status === 403) return Object.assign(base, { resultado: 'rejeitado', xMotivo: 'Certificado recusado pela SEFAZ (TLS). Confira se o certificado A1 é ICP-Brasil, está válido e é o da empresa emitente.' });
            return incerto('A SEFAZ respondeu HTTP ' + res.status + ' sem um retorno de evento legível; verifique na SEFAZ antes de reenviar.');
        }
        const retEv = bloco(ret, 'retEvento');
        if (!retEv) {
            // sem resultado por evento: so o lote. 128 sem retEvento e incerto; outro codigo de lote e rejeicao do lote inteiro.
            const lote = semBlocos(ret, ['retEvento']);
            const cl = texto(lote, 'cStat'), xl = texto(lote, 'xMotivo');
            Object.assign(base, { cStat: cl, xMotivo: xl });
            if (!cl || cl === '128') return incerto('A SEFAZ processou o lote sem devolver o resultado do evento; verifique na SEFAZ antes de reenviar.');
            return Object.assign(base, { resultado: 'rejeitado' });
        }
        const inf = bloco(retEv, 'infEvento') || retEv;
        const cStat = texto(inf, 'cStat'), xMotivo = texto(inf, 'xMotivo');
        Object.assign(base, { cStat, xMotivo, protocolo: texto(inf, 'nProt'), dhRegEvento: texto(inf, 'dhRegEvento') });
        if (!cStat) return incerto('O retorno da SEFAZ não trouxe o código de resultado do evento; verifique na SEFAZ antes de reenviar.');
        const chRet = texto(inf, 'chNFe'), tpRet = texto(inf, 'tpEvento'), seqRet = texto(inf, 'nSeqEvento');
        const outro = () => incerto('O retorno da SEFAZ é de outro evento (chave, tipo ou sequência diferentes); verifique na SEFAZ antes de reenviar.');
        if ((chRet && chRet !== base.chave) || (tpRet && tpRet !== base.tpEvento) || (seqRet && Number(seqRet) !== base.nSeq)) return outro();
        if (cStat === '573') return Object.assign(base, { resultado: 'duplicidade', mensagem: 'A SEFAZ já tem este evento registrado (cStat 573); verifique na SEFAZ.' });
        // 218 = NF-e ja cancelada (talvez fora do SCTech): tratada como duplicidade, a tela oferece "Verificar na SEFAZ"
        if (cStat === '218' && base.tpEvento === '110111') return Object.assign(base, { resultado: 'duplicidade', mensagem: 'A SEFAZ informa que esta NF-e já está cancelada (cStat 218); verifique na SEFAZ.' });
        const SUCESSO = { '110111': ['135', '155'], '110110': ['135', '136'] };
        const eSucesso = ['135', '136', '155'].indexOf(cStat) >= 0;
        if (!eSucesso) return Object.assign(base, { resultado: 'rejeitado' });
        if (SUCESSO[base.tpEvento].indexOf(cStat) < 0) return incerto('A SEFAZ devolveu o código ' + cStat + ', que não confirma este tipo de evento; verifique na SEFAZ antes de reenviar.');
        if (!chRet || !tpRet || !seqRet) return incerto('O retorno da SEFAZ não identifica a chave, o tipo e a sequência do evento; verifique na SEFAZ antes de reenviar.');
        if (!base.protocolo) return incerto('A SEFAZ informou o registro sem o protocolo; verifique na SEFAZ antes de reenviar.');
        base.resultado = 'registrado';
        base.xml_proc = '<?xml version="1.0" encoding="UTF-8"?><procEventoNFe xmlns="' + NS_NFE + '" versao="1.00">' + semDeclaracao(assinado) + retEv + '</procEventoNFe>';
        return base;
    }
    async function rotaEvento(c) {
        const t0 = Date.now(); const d = {};
        const r = await eventoInterno(c, d); const j = r.json || {};
        diag.registrar('nfe_evento', { ambiente: String(c.ambiente || ''), uf: String(c.uf || ''), chave: j.chave || d.chave, tpEvento: j.tpEvento || d.tpEvento, nSeq: j.nSeq || d.nSeq,
            ms: Date.now() - t0, httpStatus: d.http && d.http.status, httpErro: d.http && d.http.erro, statusLocal: r.status, resultado: j.resultado, cStat: j.cStat, xMotivo: j.xMotivo,
            protocolo: j.protocolo, erro: j.ok === false ? j.erro : undefined, mensagem: j.mensagem, erros: j.erros_xsd });
        return r;
    }

    // ---------- inutilizacao ----------
    async function inutilizarInterno(c, d) {
        const e = lerEntrada(c); if (e.erro) return e.erro;
        if (NfeEventoCore.ufSemInutilizacao(e.uf)) return ok({ resultado: 'indisponivel', mensagem: NfeEventoCore.MSG_SEM_INUT, cStat: '', xMotivo: '', protocolo: '', dhRecbto: '', xml_proc: null });
        const lc = lerCredencial(c); if (lc.erro) return lc.erro;
        const conf = conferirInut(c.xml, e.uf, lc.cred);
        if (conf.erro) return erroUso(400, conf.codigo || 'xml_invalido', conf.erro);
        d.id = conf.id;
        let assinado;
        try { assinado = assinarGeral(c.xml, lc.cred, 'inutNFe', 'infInut'); } catch (x) { return erroUso(400, 'xml_invalido', x.message); }
        const inv = await validarXsd(assinado, 'inutNFe', { mensagem: 'A inutilização não está de acordo com o esquema oficial da NF-e. Nada foi enviado à SEFAZ.' }); if (inv) return inv;
        diag.registrar('nfe_inut_assinada', { uf: e.uf, id: conf.id, algoritmo: 'sha1', tamanhoXml: Buffer.byteLength(assinado, 'utf8'), xml: assinado });
        const guarda = 'inut:' + conf.id;
        if (emAndamento.has(guarda)) return erroUso(409, 'em_andamento', 'Esta inutilização já está sendo enviada. Aguarde o resultado.');
        emAndamento.add(guarda);
        try {
            const base = { cStat: '', xMotivo: '', protocolo: '', dhRecbto: '', xml_proc: null };
            let res;
            try { res = await chamar(lc.cred, e.uf, 'inutilizacao', assinado, d); }
            catch (x) {
                if (x && x.rede && !x.enviou) return ok(Object.assign(base, { resultado: 'nao_enviada', mensagem: x.mensagem }));
                return ok(Object.assign(base, { resultado: 'desconhecido', mensagem: (x && x.mensagem) || 'Falha na comunicação com a SEFAZ.' }));
            }
            return ok(interpretarInut(res, base, assinado, conf));
        } finally { emAndamento.delete(guarda); }
    }
    function interpretarInut(res, base, assinado, conf) {
        const incerto = mensagem => Object.assign(base, { resultado: 'desconhecido', mensagem });
        const indisp = () => Object.assign(base, { resultado: 'indisponivel', mensagem: 'A SEFAZ deste estado não oferece mais o serviço de inutilização.' });
        const ret = bloco(res.texto, 'retInutNFe');
        if (!ret) {
            if (res.status === 404) return indisp();
            if (res.status === 403) return Object.assign(base, { resultado: 'rejeitada', xMotivo: 'Certificado recusado pela SEFAZ (TLS). Confira se o certificado A1 é ICP-Brasil, está válido e é o da empresa emitente.' });
            return incerto('A SEFAZ respondeu HTTP ' + res.status + ' sem um retorno de inutilização legível; verifique na SEFAZ antes de reenviar.');
        }
        const inf = bloco(ret, 'infInut') || ret;
        const cStat = texto(inf, 'cStat'), xMotivo = texto(inf, 'xMotivo');
        Object.assign(base, { cStat, xMotivo, protocolo: texto(inf, 'nProt'), dhRecbto: texto(inf, 'dhRecbto') });
        if (!cStat) return incerto('O retorno da SEFAZ não trouxe o código de resultado; verifique na SEFAZ antes de reenviar.');
        if (cStat === '998') return indisp();
        if (cStat !== '102' && cStat !== '563') return Object.assign(base, { resultado: 'rejeitada' });
        const ini = texto(inf, 'nNFIni'), fim = texto(inf, 'nNFFin'), serie = texto(inf, 'serie');
        if ((ini && Number(ini) !== conf.ini) || (fim && Number(fim) !== conf.fim) || (serie && Number(serie) !== conf.serie)) {
            return incerto('O retorno da SEFAZ é de outra faixa de numeração; verifique na SEFAZ antes de reenviar.');
        }
        // 563 com a mesma serie/faixa: ja inutilizada na SEFAZ (sem protocolo nem XML aqui)
        if (cStat === '563') return Object.assign(base, { resultado: 'ja_inutilizada', mensagem: 'A SEFAZ já tem esta faixa inutilizada (cStat 563).', xml_proc: null });
        if (!base.protocolo) return incerto('A SEFAZ informou a homologação sem o protocolo; verifique na SEFAZ antes de reenviar.');
        base.resultado = 'homologada';
        base.xml_proc = '<?xml version="1.0" encoding="UTF-8"?><procInutNFe versao="4.00" xmlns="' + NS_NFE + '">' + semDeclaracao(assinado) + ret + '</procInutNFe>';
        return base;
    }
    async function rotaInutilizar(c) {
        const t0 = Date.now(); const d = {};
        const r = await inutilizarInterno(c, d); const j = r.json || {};
        diag.registrar('nfe_inutilizacao', { ambiente: String(c.ambiente || ''), uf: String(c.uf || ''), id: d.id, ms: Date.now() - t0, httpStatus: d.http && d.http.status, httpErro: d.http && d.http.erro,
            statusLocal: r.status, resultado: j.resultado, cStat: j.cStat, xMotivo: j.xMotivo, protocolo: j.protocolo, erro: j.ok === false ? j.erro : undefined, mensagem: j.mensagem, erros: j.erros_xsd });
        return r;
    }

    const rotas = { 'status': rotaStatus, 'autorizar': rotaAutorizar, 'consultar': rotaConsultar, 'evento': rotaEvento, 'inutilizar': rotaInutilizar };

    // rota: texto depois de /api/nfe/. corpo: objeto JSON ja lido.
    async function tratar(rota, corpo) {
        const fn = Object.prototype.hasOwnProperty.call(rotas, rota) ? rotas[rota] : null;
        if (!fn) return erroUso(404, 'rota', 'Rota não encontrada.');
        if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return erroUso(400, 'json', 'O corpo precisa ser um objeto JSON.');
        try { return await fn(corpo); }
        catch (e) {
            diag.registrar('excecao', { onde: 'rota nfe/' + rota, mensagem: e && e.message, nome: e && e.name, codigo: e && e.code, stack: e && e.stack });
            return erroUso(500, 'interno', 'Erro interno ao processar o pedido.');
        }
    }

    return { tratar };
}

module.exports = { criarRotas, classificarAutorizacao, classificarSituacao };
