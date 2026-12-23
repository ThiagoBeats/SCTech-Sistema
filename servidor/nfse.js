'use strict';
// Rotas /api/nfse/* do servidor local: certificado em memoria, assinatura, envio a Receita, consulta e teste de conexao.
// Todas recebem POST com JSON (a protecao de cabecalhos/Origem fica em servidor.js).
// Respostas de negocio vem com HTTP 200 e `ok`/`resultado`; erro de uso (JSON ruim, campo faltando) vem 400/409.
// A senha do certificado so aparece na rota /certificado e nunca e devolvida, escrita em log ou guardada.
// Diagnostico (servidor/diagnostico.js): cada etapa deixa um evento no buffer/arquivo/janela preta; so OBSERVA, nunca muda o resultado.

const zlib = require('node:zlib');
const certificado = require('./certificado.js');
const sefin = require('./sefin.js');
const xmldsig = require('./xmldsig.js');
const diagnostico = require('./diagnostico.js');
const nfeXsd = require('./nfe-xsd.js');   // validador de XSD (tambem valida a DPS 1.02)
const CnpjCore = require('../js/cnpj-core.js');   // nucleo UMD (puro): confere o CNPJ da DPS com o do certificado
const VERSAO = require('../package.json').version;

const SHA = /^[0-9a-f]{64}$/;
const ID_DPS = /^DPS\d{8}[0-9A-Z]{14}\d{20}$/;   // mesmo formato do cliente (nfse-envio-core): DPS + cMun(7) + tpInsc(1) + CNPJ(14, pode ter letras) + serie(5) + numero(15)
const AMBIENTES = ['testes', 'producao'];
const CHAVE_NFSE = /^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/;   // mesma chave do cliente (nfse-cancel-core)

const erroUso = (status, erro, mensagem, extra) => ({ status, json: Object.assign({ ok: false, erro, mensagem }, extra || {}) });
const ok = json => ({ status: 200, json: Object.assign({ ok: true }, json) });

const CABECALHOS_UTEIS = ['content-type', 'content-length', 'content-encoding', 'location', 'www-authenticate', 'retry-after', 'server', 'date', 'via', 'allow'];
const LIMITE_LOG = 20000;

// Valores exatos que so existem durante o pedido /certificado (senha crua, escapada em JSON, codificada em URL; inicio do base64 do .pfx).
// Servem so para o registrador daquele pedido trocar por [removido] (diag.comSegredos); nada disto e guardado.
function segredosDoPedidoCertificado(c) {
    if (!c || typeof c !== 'object') return [];
    const s = typeof c.senha === 'string' ? c.senha : '';
    const lista = [];
    if (s) { lista.push(s, JSON.stringify(s).slice(1, -1)); try { lista.push(encodeURIComponent(s)); } catch (e) { /* surrogate solto: so as outras formas */ } }
    if (typeof c.pfxB64 === 'string' && c.pfxB64.length >= 16) lista.push(c.pfxB64.slice(0, 64));
    return lista;
}

// Corpo da resposta da Receita para o log: JSON como objeto (campos *GZipB64 viram so o tamanho), senao texto; XML compactado tambem descompactado.
const LIMITE_DESCOMPACTAR_LOG = 2 * 1024 * 1024;   // corpo maior: sem parse nem gunzip sincrono dentro do observador
function corpoParaLog(buf) {
    if (buf.length > LIMITE_DESCOMPACTAR_LOG) return { tamanhoCorpo: buf.length, corpo: buf.toString('utf8', 0, LIMITE_LOG * 2), xmlDescompactado: '[não descompactado: corpo maior que 2 MB]' };
    const texto = buf.toString('utf8');
    const j = sefin.lerJson(buf);
    const o = { tamanhoCorpo: buf.length, corpo: j && texto.length <= LIMITE_LOG ? j : texto };
    if (j) { const xml = sefin.xmlDaResposta(j); if (xml) o.xmlDescompactado = xml; }
    return o;
}

function criarRotas(opcoes) {
    opcoes = opcoes || {};
    const cfg = opcoes.sefin || sefin.configDoAmbiente(process.env);
    const cofre = opcoes.cofre || certificado.criarCofre();
    const diag = opcoes.diag || diagnostico.criarDiagnostico(opcoes.diagnostico);
    const emAndamento = new Set();          // idDps sendo enviado agora (clique duplo / duas abas)
    const autorizadas = new Map();          // idDps -> nota que ja existe na Receita (autorizada aqui ou achada pela consulta): nunca reenvia. Todas as chaves sao 'ambiente|idDps'
    const donos = new Map();                // 'ambiente|idDps' -> pedido_id que usou essa DPS (so memoria)
    const incertos = new Set();             // idDps cujo envio terminou sem resposta: so volta a enviar depois de consultar
    // Cancelamento (evento 101101): mesma ideia, chaves 'ambiente|chaveNFSe'
    const cancelados = new Map();           // evento de cancelamento que ja existe na Receita (com o XML): nunca reenvia
    const emAndamentoEv = new Set();        // cancelamento sendo enviado agora
    const incertosEv = new Set();           // envio terminou sem resposta: so volta a enviar depois de consultar os eventos

    function lerAmbiente(c) {
        if (!AMBIENTES.includes(c.ambiente)) return { erro: erroUso(400, 'ambiente', 'Ambiente inválido (use testes ou producao).') };
        const caminho = c.caminhoTestes == null || c.caminhoTestes === '' ? sefin.CAMINHO_TESTES_PADRAO : c.caminhoTestes;
        if (!sefin.CAMINHOS_TESTES.includes(caminho)) return { erro: erroUso(400, 'caminho', 'Caminho de Testes inválido.') };
        return { ambiente: c.ambiente, caminhoTestes: caminho };
    }
    function lerCredencial(c) {
        if (!SHA.test(String(c.sha256 || ''))) return { erro: erroUso(400, 'sha256', 'Identificação do certificado inválida.') };
        const cred = cofre.obter(c.sha256);
        if (!cred) return { erro: erroUso(409, 'certificado_nao_carregado', 'A senha do certificado ainda não foi informada neste servidor.') };
        return { cred };
    }
    // ctx (so diagnostico): { idDps, pedido_id, inicio?:{...} (vira o evento envio_inicio), http? (preenchido com { status, ms }) }
    async function pedir(cred, amb, metodo, caminho, corpo, ctx) {
        ctx = ctx || {};
        const base = { ambiente: amb.ambiente, idDps: ctx.idDps, pedido_id: ctx.pedido_id, metodo };
        let url = '';
        const observador = ev => {
            if (ev.fase === 'pedido') {
                url = ev.url;
                diag.registrar(ctx.inicio ? 'envio_inicio' : 'http_pedido', Object.assign({}, base, { url, tamanhoCorpo: ev.tamanhoCorpo,
                    caminhoTestes: amb.ambiente === 'testes' ? amb.caminhoTestes : '(produção)' }, ctx.inicio || {}));
            } else if (ev.fase === 'tls') {
                diag.registrar('tls', Object.assign({}, base, { url }, ev, { fase: undefined }));
            } else if (ev.fase === 'resposta') {
                ctx.http = { status: ev.status, ms: ev.ms };
                const h = {};
                Object.keys(ev.headers || {}).forEach(k => { if (CABECALHOS_UTEIS.indexOf(k) >= 0 || k.indexOf('x-') === 0) h[k] = ev.headers[k]; });
                diag.registrar('http_resposta', Object.assign({}, base, { url, status: ev.status, contentType: ev.headers && ev.headers['content-type'], cabecalhos: h, ms: ev.ms }, corpoParaLog(ev.corpo)));
            } else if (ev.fase === 'erro') {
                ctx.http = { erro: ev.codigo, ms: ev.ms };
                diag.registrar('http_erro', Object.assign({}, base, { url, codigo: ev.codigo, mensagem: ev.mensagem, enviou: ev.enviou, ms: ev.ms }));
            }
        };
        return sefin.requisitar(cfg, cred, { ambiente: amb.ambiente, caminhoTestes: amb.caminhoTestes, metodo, caminho, corpo, observador });
    }

    // ---------- certificado ----------
    async function rotaCertificado(c) {
        let pfx;
        try { pfx = Buffer.from(String(c.pfxB64 || ''), 'base64'); } catch (e) { pfx = null; }
        const senha = typeof c.senha === 'string' ? c.senha : '';
        if (!pfx || !pfx.length) return erroUso(400, 'arquivo', 'Falta o arquivo do certificado.');
        if (pfx.length > 1024 * 1024) return erroUso(400, 'arquivo', 'O arquivo do certificado é grande demais.');
        const t0 = Date.now();
        const dg = diag.comSegredos(segredosDoPedidoCertificado(c));   // escopo deste pedido
        const r = certificado.abrir(pfx, senha);
        // nunca a senha, a chave nem o arquivo: so quem e o titular, validade e o tipo do erro
        if (!r.ok) { dg.registrar('certificado', { ok: false, erro: r.erro, mensagem: r.mensagem, tamanhoArquivo: pfx.length, ms: Date.now() - t0 }); return { status: 200, json: { ok: false, erro: r.erro, mensagem: r.mensagem } }; }
        cofre.guardar(r);
        dg.registrar('certificado', { ok: true, titular: r.titular, cnpj: r.cnpj, validoDe: r.validoDe, validoAte: r.validoAte, emissorCertificado: r.emissor, sha256: r.sha256, tamanhoArquivo: pfx.length, ms: Date.now() - t0 });
        return ok({ titular: r.titular, cnpj: r.cnpj, validoAte: r.validoAte, sha256: r.sha256 });
    }

    // ---------- DPS: conferencias antes de assinar ----------
    function conferirDps(xml, idDps, amb, cred) {
        let raiz;
        try { raiz = xmldsig.analisar(xml); } catch (e) { return 'O XML da DPS não pôde ser lido: ' + e.message; }
        const filho = (no, nome) => (no.filhos || []).find(f => typeof f !== 'string' && f.nome === nome);
        const texto = no => (no && no.filhos || []).filter(f => typeof f === 'string').join('').trim();
        const inf = filho(raiz, 'infDPS');
        if (raiz.nome !== 'DPS' || !inf) return 'O XML enviado não é uma DPS.';
        const id = (inf.attrs.find(a => a.nome === 'Id') || {}).valor;
        if (id !== idDps) return 'O identificador da DPS não confere com o XML.';
        const tpAmb = texto(filho(inf, 'tpAmb'));
        if (tpAmb !== (amb.ambiente === 'producao' ? '1' : '2')) return 'O ambiente da DPS não confere com o ambiente de emissão (a nota não foi enviada).';
        const prest = filho(inf, 'prest');
        const cnpj = texto(prest && filho(prest, 'CNPJ'));
        if (CnpjCore.confere(cnpj, cred.cnpj) === false) return 'O CNPJ do certificado digital (' + cred.cnpj + ') é diferente do CNPJ da empresa na nota (' + cnpj + '). A Receita exige o certificado do emitente.';
        return '';
    }

    // ---------- emitir ----------
    async function emitirInterno(c, d) {
        const amb = lerAmbiente(c); if (amb.erro) return amb.erro;
        const idDps = String(c.idDps || '');
        const chaveMem = amb.ambiente + '|' + idDps;   // o Id da DPS e igual em Testes e Producao: o ambiente faz parte da chave
        if (!ID_DPS.test(idDps)) return erroUso(400, 'idDps', 'Identificador da DPS inválido.');
        const pedidoId = String(c.pedido_id == null ? '' : c.pedido_id);
        if (!pedidoId) return erroUso(400, 'pedido_id', 'Falta o pedido da nota.');
        if (typeof c.xml !== 'string' || !c.xml) return erroUso(400, 'xml', 'Falta o XML da DPS.');
        const algoritmo = c.assinatura == null || c.assinatura === '' ? 'sha1' : c.assinatura;
        if (!xmldsig.ALGORITMOS[algoritmo]) return erroUso(400, 'assinatura', 'Algoritmo de assinatura inválido (use sha1 ou sha256).');
        const lc = lerCredencial(c); if (lc.erro) return lc.erro;
        const motivo = conferirDps(c.xml, idDps, amb, lc.cred);
        if (motivo) return erroUso(400, 'dps_invalida', motivo);
        // XSD oficial 1.02 antes de assinar (a assinatura nao esta na DPS crua e Signature e opcional no XSD): nada sai se nao passar
        const mv = /<DPS\b[^>]*?\sversao="([^"]*)"/.exec(c.xml);
        if (mv && mv[1] !== '1.02') {
            return erroUso(400, 'xml_invalido', 'A tela do sistema está desatualizada (DPS na versão antiga ' + mv[1] + '). Recarregue a página com Ctrl+F5 e emita de novo. Nada foi enviado à Receita.');
        }
        const vx = await nfeXsd.validar(c.xml, 'dps102');
        if (!vx.ok) {
            const erros = vx.erros.map(e => ({ linha: e.linha, mensagem: 'Esquema oficial da NFS-e' + (e.linha ? ' (linha ' + e.linha + ')' : '') + ': ' + e.mensagem }));
            return erroUso(400, 'xml_invalido', 'O XML da DPS não está de acordo com o esquema oficial da NFS-e 1.02: ' + (vx.erros[0] ? vx.erros[0].mensagem : 'XML inválido.') + ' Nada foi enviado à Receita.', { erros_xsd: erros });
        }

        if (donos.has(chaveMem) && donos.get(chaveMem) !== pedidoId) {
            return ok({ resultado: 'nao_enviada', codigo: 'numero_usado', mensagem: 'Número da DPS já usado por outro pedido; tente de novo' });
        }
        if (autorizadas.has(chaveMem)) {
            const a = autorizadas.get(chaveMem);
            if (!a.chave && !a.xmlNfse) return erroUso(409, 'ja_existe', 'A Receita já gerou a nota desta DPS, mas ela não pôde ser baixada. Não envie de novo.');
            return ok(Object.assign({ resultado: 'autorizada', jaAutorizada: true }, a));
        }
        if (emAndamento.has(chaveMem)) return erroUso(409, 'em_andamento', 'Esta DPS já está sendo enviada. Aguarde o resultado.');
        if (incertos.has(chaveMem)) return erroUso(409, 'consulta_pendente', 'O envio anterior desta DPS terminou sem resposta. Consulte a Receita antes de enviar de novo.');
        donos.set(chaveMem, pedidoId);   // posse so aqui, imediatamente antes de enviar
        emAndamento.add(chaveMem);
        let resp;
        try {
            resp = await (async () => {
            let assinado;
            try { assinado = xmldsig.assinarDps(c.xml, { chavePem: lc.cred.chavePem, certDerB64: lc.cred.certDerB64, algoritmo }); }
            catch (e) { return erroUso(400, 'dps_invalida', e.message); }
            const corpo = JSON.stringify({ dpsXmlGZipB64: zlib.gzipSync(Buffer.from(assinado, 'utf8')).toString('base64') });
            const tamanhoXml = Buffer.byteLength(assinado, 'utf8');
            diag.registrar('dps_assinada', { ambiente: amb.ambiente, idDps, pedido_id: pedidoId, algoritmo, tamanhoXml, xml: assinado });
            let res;
            const dEnvio = { idDps, pedido_id: pedidoId, inicio: { algoritmo, tamanhoXml } };
            try { res = await pedir(lc.cred, amb, 'POST', '/nfse', corpo, dEnvio); d.http = dEnvio.http; }
            catch (e) {
                d.http = dEnvio.http;
                if (e && e.rede && !e.enviou) return ok({ resultado: 'nao_enviada', mensagem: e.mensagem });
                incertos.add(chaveMem);
                return ok({ resultado: 'desconhecido', mensagem: (e && e.mensagem) || 'Falha na comunicação com a Receita.' });
            }
            const r = sefin.interpretarEmissao(res.status, res.corpo, idDps);
            if (r.resultado === 'desconhecido') { incertos.add(chaveMem); return ok(r); }
            if (r.resultado === 'autorizada') {
                if (r.precisaBuscar) {
                    // so a chave veio: confirma baixando a NFS-e e conferindo que e desta DPS; se nao der, nao e autorizada
                    let xml = null;
                    try { xml = sefin.interpretarNfse(await pedir(lc.cred, amb, 'GET', '/nfse/' + encodeURIComponent(r.chave), undefined, { idDps, pedido_id: pedidoId })); } catch (e) { xml = null; }
                    if (!xml || sefin.validarNfse(xml, idDps, r.chave) !== r.chave) {
                        incertos.add(chaveMem);
                        return ok({ resultado: 'desconhecido', mensagem: 'A Receita informou uma chave, mas o SCTech não conseguiu confirmar a NFS-e desta DPS.' });
                    }
                    r.xmlNfse = xml; r.numero = sefin.numeroDoXml(xml);
                }
                delete r.precisaBuscar;
                autorizadas.set(chaveMem, r);
            }
            return ok(r);
            })();
        } finally { emAndamento.delete(chaveMem); }
        // rejeitada / nao enviada / recusa antes de enviar: nada foi gerado, a posse e liberada (o numero pode ser reutilizado)
        const j = resp.json || {};
        if (resp.status !== 200 || j.resultado === 'rejeitada' || j.resultado === 'nao_enviada') donos.delete(chaveMem);
        return resp;
    }

    async function rotaEmitir(c) {
        const t0 = Date.now();
        const d = { http: null };
        const r = await emitirInterno(c, d);   // uma excecao aqui sobe para tratar(), que a registra com a pilha
        const j = r.json || {};
        diag.registrar('emissao_resultado', { ambiente: String(c.ambiente || ''), idDps: String(c.idDps || ''), pedido_id: c.pedido_id == null ? undefined : String(c.pedido_id), ms: Date.now() - t0,
            httpStatus: d.http && d.http.status, httpErro: d.http && d.http.erro, statusLocal: r.status, resultado: j.resultado, erro: j.ok === false ? j.erro : undefined, codigo: j.codigo, motivo: j.motivo,
            mensagem: j.mensagem, erros: j.erros, alertas: j.alertas, errosXsd: j.erros_xsd, chave: j.chave, numero: j.numero, jaAutorizada: j.jaAutorizada });
        return r;
    }

    // ---------- consultar ----------
    async function consultarInterno(c, d) {
        const amb = lerAmbiente(c); if (amb.erro) return amb.erro;
        const idDps = String(c.idDps || '');
        const chaveMem = amb.ambiente + '|' + idDps;   // o Id da DPS e igual em Testes e Producao: o ambiente faz parte da chave
        if (!ID_DPS.test(idDps)) return erroUso(400, 'idDps', 'Identificador da DPS inválido.');
        const pedidoId = String(c.pedido_id == null ? '' : c.pedido_id);
        if (!pedidoId) return erroUso(400, 'pedido_id', 'Falta o pedido da nota.');
        const lc = lerCredencial(c); if (lc.erro) return lc.erro;
        // A consulta so reporta FATOS da Receita: nunca define nem usa a posse da DPS (donos) e nunca devolve outroPedido.
        if (emAndamento.has(chaveMem)) return erroUso(409, 'em_andamento', 'Esta DPS está sendo enviada agora. Aguarde o resultado.');
        if (autorizadas.has(chaveMem)) return ok(Object.assign({ existe: true }, autorizadas.get(chaveMem)));
        let usado = '';
        let inconclusivo = '';
        // O "DPS" no inicio do id nao esta confirmado na documentacao: testa com e sem.
        for (const id of [idDps, idDps.slice(3)]) {
            let h;
            try { h = await pedir(lc.cred, amb, 'HEAD', '/dps/' + id, undefined, d); }
            catch (e) { return ok({ existe: null, mensagem: e.mensagem || 'Falha na comunicação com a Receita.' }); }
            if (h.status >= 200 && h.status < 300) { usado = id; break; }
            if (h.status !== 404) inconclusivo = 'A Receita respondeu ' + h.status + ' à consulta.';
        }
        if (!usado) {
            if (inconclusivo) return ok({ existe: null, mensagem: inconclusivo });
            incertos.delete(chaveMem);
            return ok({ existe: false });
        }
        const r = { existe: true, chave: '', numero: '', xmlNfse: null };
        try {
            const g = await pedir(lc.cred, amb, 'GET', '/dps/' + usado, undefined, d);
            if (g.status >= 200 && g.status < 300) {
                const j = sefin.lerJson(g.corpo);
                r.chave = sefin.chaveDoJson(j);   // so do campo chaveAcesso (ou do XML validado)
                const xml = sefin.xmlDaResposta(j);
                if (xml && sefin.validarNfse(xml, idDps)) { r.xmlNfse = xml; r.chave = r.chave || sefin.chaveDoXml(xml); }
            }
            if (r.chave && !r.xmlNfse) {
                const n = await pedir(lc.cred, amb, 'GET', '/nfse/' + encodeURIComponent(r.chave), undefined, d);
                const xn = sefin.interpretarNfse(n);
                r.xmlNfse = xn && sefin.validarNfse(xn, idDps, r.chave) ? xn : null;
            }
        } catch (e) { /* a nota existe; chave/XML podem nao estar disponiveis para este certificado */ }
        if (r.xmlNfse) { r.numero = sefin.numeroDoXml(r.xmlNfse); r.chave = r.chave || sefin.chaveDoXml(r.xmlNfse); }
        if (!r.xmlNfse) r.mensagem = 'A Receita informa que a nota existe, mas o SCTech não conseguiu baixá-la para conferir (a Receita só entrega a nota a quem participa dela). Não reenvie.';
        if (r.xmlNfse) {   // so XML validado vira cache (nunca um HEAD sozinho): este servidor nunca mais envia esta DPS
            incertos.delete(chaveMem);
            autorizadas.set(chaveMem, { chave: r.chave, numero: r.numero, xmlNfse: r.xmlNfse, mensagem: r.mensagem });
        }   // sem XML validado, `incertos` continua bloqueando o reenvio
        return ok(r);
    }

    async function rotaConsultar(c) {
        const t0 = Date.now();
        const d = { idDps: String(c.idDps || ''), pedido_id: c.pedido_id == null ? undefined : String(c.pedido_id) };
        const r = await consultarInterno(c, d);
        const j = r.json || {};
        diag.registrar('consulta_resultado', { ambiente: String(c.ambiente || ''), idDps: d.idDps, pedido_id: d.pedido_id, ms: Date.now() - t0, statusLocal: r.status,
            existe: j.existe, chave: j.chave, numero: j.numero, temXml: j.xmlNfse ? true : (j.existe ? false : undefined), erro: j.ok === false ? j.erro : undefined, mensagem: j.mensagem });
        return r;
    }

    // ---------- cancelamento (evento 101101) ----------
    function conferirPedReg(xml, chave, amb, cred) {
        let raiz;
        try { raiz = xmldsig.analisar(xml); } catch (e) { return 'O XML do pedido de cancelamento não pôde ser lido: ' + e.message; }
        const filho = (no, nome) => (no.filhos || []).find(f => typeof f !== 'string' && f.nome === nome);
        const texto = no => (no && no.filhos || []).filter(f => typeof f === 'string').join('').trim();
        const inf = filho(raiz, 'infPedReg');
        if (raiz.nome !== 'pedRegEvento' || !inf) return 'O XML enviado não é um pedido de cancelamento de NFS-e.';
        if (!filho(inf, 'e101101')) return 'O pedido enviado não é de cancelamento (evento 101101).';
        if (texto(filho(inf, 'chNFSe')) !== chave) return 'A chave do pedido não confere com a chave da NFS-e a cancelar.';
        if (texto(filho(inf, 'tpAmb')) !== (amb.ambiente === 'producao' ? '1' : '2')) return 'O ambiente do pedido não confere com o ambiente de emissão (nada foi enviado).';
        const autor = texto(filho(inf, 'CNPJAutor')) || texto(filho(inf, 'CPFAutor'));
        if (CnpjCore.confere(autor, cred.cnpj) === false) return 'O CNPJ do certificado digital (' + cred.cnpj + ') é diferente do CNPJ do autor do pedido (' + autor + '). A Receita exige o certificado do emitente.';
        return '';
    }

    async function cancelarInterno(c, d) {
        const amb = lerAmbiente(c); if (amb.erro) return amb.erro;
        const chave = String(c.chave == null ? '' : c.chave);
        if (!CHAVE_NFSE.test(chave)) return erroUso(400, 'chave', 'Chave de acesso da NFS-e inválida.');
        const chaveMem = amb.ambiente + '|' + chave;
        const pedidoId = String(c.pedido_id == null ? '' : c.pedido_id);
        if (!pedidoId) return erroUso(400, 'pedido_id', 'Falta o pedido da nota.');
        if (typeof c.xml !== 'string' || !c.xml) return erroUso(400, 'xml', 'Falta o XML do pedido de cancelamento.');
        const algoritmo = c.assinatura == null || c.assinatura === '' ? 'sha1' : c.assinatura;
        if (!xmldsig.ALGORITMOS[algoritmo]) return erroUso(400, 'assinatura', 'Algoritmo de assinatura inválido (use sha1 ou sha256).');
        const lc = lerCredencial(c); if (lc.erro) return lc.erro;
        const motivo = conferirPedReg(c.xml, chave, amb, lc.cred);
        if (motivo) return erroUso(400, 'pedido_invalido', motivo);
        const mv = /<pedRegEvento\b[^>]*?\sversao="([^"]*)"/.exec(c.xml);
        if (mv && mv[1] !== '1.02') {
            return erroUso(400, 'xml_invalido', 'A tela do sistema está desatualizada (pedido de cancelamento na versão antiga ' + mv[1] + '). Recarregue a página com Ctrl+F5 e tente de novo. Nada foi enviado à Receita.');
        }
        const vx = await nfeXsd.validar(c.xml, 'pedRegEvento102');
        if (!vx.ok) {
            const erros = vx.erros.map(e => ({ linha: e.linha, mensagem: 'Esquema oficial da NFS-e' + (e.linha ? ' (linha ' + e.linha + ')' : '') + ': ' + e.mensagem }));
            return erroUso(400, 'xml_invalido', 'Esquema oficial da NFS-e 1.02: o XML do pedido de cancelamento não está de acordo. ' + (vx.erros[0] ? vx.erros[0].mensagem : 'XML inválido.') + ' Nada foi enviado à Receita.', { erros_xsd: erros });
        }
        const idInf = /<infPedReg\b[^>]*?\sId="([^"]*)"/.exec(c.xml);
        if (!idInf || idInf[1] !== 'PRE' + chave + '101101') return erroUso(400, 'pedido_invalido', 'O identificador do pedido não confere com a chave da NFS-e (esperado PRE + chave + 101101).');

        if (cancelados.has(chaveMem)) return ok(Object.assign({ resultado: 'cancelada', jaCancelada: true }, cancelados.get(chaveMem)));
        if (emAndamentoEv.has(chaveMem)) return erroUso(409, 'em_andamento', 'O cancelamento desta NFS-e já está sendo enviado. Aguarde o resultado.');
        if (incertosEv.has(chaveMem)) return erroUso(409, 'consulta_pendente', 'O envio anterior do cancelamento terminou sem resposta. Consulte os eventos na Receita antes de enviar de novo.');
        emAndamentoEv.add(chaveMem);
        try {
            let assinado;
            try { assinado = xmldsig.assinarPedRegEvento(c.xml, { chavePem: lc.cred.chavePem, certDerB64: lc.cred.certDerB64, algoritmo }); }
            catch (e) { return erroUso(400, 'pedido_invalido', e.message); }
            const corpo = JSON.stringify({ pedidoRegistroEventoXmlGZipB64: zlib.gzipSync(Buffer.from(assinado, 'utf8')).toString('base64') });
            const tamanhoXml = Buffer.byteLength(assinado, 'utf8');
            diag.registrar('pedido_evento_assinado', { ambiente: amb.ambiente, chave, pedido_id: pedidoId, algoritmo, tamanhoXml, xml: assinado });
            const dEnvio = { idDps: chave, pedido_id: pedidoId, inicio: { algoritmo, tamanhoXml } };
            let res;
            incertosEv.add(chaveMem);   // incerto ate haver resposta definitiva: uma excecao depois do POST nao libera o reenvio
            try { res = await pedir(lc.cred, amb, 'POST', '/nfse/' + chave + '/eventos', corpo, dEnvio); d.http = dEnvio.http; }
            catch (e) {
                d.http = dEnvio.http;
                if (e && e.rede && !e.enviou) { incertosEv.delete(chaveMem); return ok({ resultado: 'nao_enviada', mensagem: e.mensagem }); }
                return ok({ resultado: 'desconhecido', mensagem: (e && e.mensagem) || 'Falha na comunicação com a Receita.' });
            }
            const r = sefin.interpretarEvento(res.status, res.corpo, chave);
            // rejeicao definitiva libera o reenvio, exceto E0840 (ja existe evento): so depois de consultar os eventos
            if (r.resultado === 'rejeitada' && !(r.erros || []).some(e => e.codigo === 'E0840')) incertosEv.delete(chaveMem);
            if (r.resultado === 'cancelada') cancelados.set(chaveMem, { xmlEvento: r.xmlEvento, dh: r.dh });
            return ok(r);
        } finally { emAndamentoEv.delete(chaveMem); }
    }

    async function rotaCancelar(c) {
        const t0 = Date.now();
        const d = { http: null };
        const r = await cancelarInterno(c, d);
        const j = r.json || {};
        diag.registrar('cancelamento_resultado', { ambiente: String(c.ambiente || ''), chave: String(c.chave || ''), pedido_id: c.pedido_id == null ? undefined : String(c.pedido_id), ms: Date.now() - t0,
            httpStatus: d.http && d.http.status, httpErro: d.http && d.http.erro, statusLocal: r.status, resultado: j.resultado, erro: j.ok === false ? j.erro : undefined, motivo: j.motivo,
            mensagem: j.mensagem, erros: j.erros, errosXsd: j.erros_xsd, dh: j.dh, jaCancelada: j.jaCancelada });
        return r;
    }

    // ---------- consultar eventos da NFS-e ----------
    async function consultarEventosInterno(c, d) {
        const amb = lerAmbiente(c); if (amb.erro) return amb.erro;
        const chave = String(c.chave == null ? '' : c.chave);
        if (!CHAVE_NFSE.test(chave)) return erroUso(400, 'chave', 'Chave de acesso da NFS-e inválida.');
        const chaveMem = amb.ambiente + '|' + chave;
        const pedidoId = String(c.pedido_id == null ? '' : c.pedido_id);
        if (!pedidoId) return erroUso(400, 'pedido_id', 'Falta o pedido da nota.');
        const lc = lerCredencial(c); if (lc.erro) return lc.erro;
        if (emAndamentoEv.has(chaveMem)) return erroUso(409, 'em_andamento', 'O cancelamento desta NFS-e está sendo enviado agora. Aguarde o resultado.');
        if (cancelados.has(chaveMem)) { const a = cancelados.get(chaveMem); return ok({ existe: true, tipo: '101101', xmlEvento: a.xmlEvento, dh: a.dh }); }
        let res;
        try { res = await pedir(lc.cred, amb, 'GET', '/nfse/' + chave + '/eventos', undefined, d); }
        catch (e) { return ok({ existe: null, mensagem: e.mensagem || 'Falha na comunicação com a Receita.' }); }
        const r = sefin.interpretarConsultaEventos(res, chave);
        if (r.existe === false) incertosEv.delete(chaveMem);
        else if (r.existe === true && r.xmlEvento) {
            incertosEv.delete(chaveMem);
            if (r.tipo === '101101') cancelados.set(chaveMem, { xmlEvento: r.xmlEvento, dh: r.dh });   // so XML lido vira cache
        }   // existe sem XML legivel: `incertosEv` continua bloqueando o reenvio
        return ok(r);
    }

    async function rotaConsultarEventos(c) {
        const t0 = Date.now();
        const d = { idDps: String(c.chave || ''), pedido_id: c.pedido_id == null ? undefined : String(c.pedido_id) };
        const r = await consultarEventosInterno(c, d);
        const j = r.json || {};
        diag.registrar('consulta_eventos_resultado', { ambiente: String(c.ambiente || ''), chave: String(c.chave || ''), pedido_id: d.pedido_id, ms: Date.now() - t0, statusLocal: r.status,
            existe: j.existe, tipoEvento: j.tipo, dh: j.dh, temXml: j.xmlEvento ? true : (j.existe ? false : undefined), erro: j.ok === false ? j.erro : undefined, mensagem: j.mensagem });
        return r;
    }

    // ---------- testar conexao ----------
    async function testarInterno(c) {
        const amb = lerAmbiente(c); if (amb.erro) return amb.erro;
        const ibge = String(c.municipioIbge || '');
        if (!/^\d{7}$/.test(ibge)) return erroUso(400, 'municipio', 'Informe o código IBGE do município (7 dígitos) em Configurações fiscais.');
        const passos = [];
        const lc = lerCredencial(c);
        if (lc.erro) {
            passos.push({ id: 'certificado', ok: false, texto: 'Certificado digital: a senha ainda não foi informada neste servidor.' });
            return ok({ resultado: false, passos, precisaSenha: true });
        }
        passos.push({ id: 'certificado', ok: true, texto: 'Certificado digital carregado (' + lc.cred.titular + ').' });
        let res;
        try { res = await pedir(lc.cred, amb, 'GET', '/parametros_municipais/' + ibge + '/convenio', undefined, {}); }
        catch (e) {
            passos.push({ id: 'tls', ok: false, texto: 'Conexão segura com a Receita: ' + (e.mensagem || 'falhou.'), codigo: e.codigo || '' });
            return ok({ resultado: false, passos });
        }
        if (res.status === 401 || res.status === 403) {
            passos.push({ id: 'tls', ok: false, texto: 'Conexão segura com a Receita: certificado recusado pela Receita (TLS).' });
            return ok({ resultado: false, passos });
        }
        passos.push({ id: 'tls', ok: true, texto: 'Conexão segura com a Receita estabelecida com o certificado da empresa.' });
        if (res.status >= 200 && res.status < 300) {
            const j = sefin.lerJson(res.corpo);
            const detalhe = (j ? JSON.stringify(j) : res.corpo.toString('utf8')).slice(0, 400);
            passos.push({ id: 'convenio', ok: true, texto: 'Parâmetros do município ' + ibge + ' consultados na Receita.', detalhe });
            return ok({ resultado: true, passos });
        }
        passos.push({ id: 'convenio', ok: false, texto: res.status === 404
            ? 'A Receita não tem parâmetros para o município ' + ibge + ' (o município pode não ter convênio com o Emissor Nacional).'
            : 'A consulta dos parâmetros do município ' + ibge + ' respondeu erro ' + res.status + '.' });
        return ok({ resultado: false, passos });
    }

    async function rotaTestar(c) {
        const t0 = Date.now();
        const r = await testarInterno(c);
        const j = r.json || {};
        (j.passos || []).forEach(p => diag.registrar('testar_passo', { ambiente: String(c.ambiente || ''), id: p.id, ok: p.ok, texto: p.texto, codigo: p.codigo, detalhe: p.detalhe }));
        diag.registrar('testar_conexao', { ambiente: String(c.ambiente || ''), municipioIbge: String(c.municipioIbge || ''), ms: Date.now() - t0, resultado: j.ok ? !!j.resultado : false, erro: j.ok === false ? j.erro : undefined, mensagem: j.ok === false ? j.mensagem : undefined, certificadoAusente: j.precisaSenha });
        return r;
    }

    // ---------- diagnostico (para o relatorio) ----------
    // { limite } -> ultimos eventos ja limpos + dados do servidor. { limpar:true } esvazia a memoria antes (os arquivos de log ficam).
    async function rotaDiagnostico(c) {
        if (c.limpar === true) diag.limpar();
        return ok({
            eventos: diag.ultimos(c.limite),
            servidor: { versao: VERSAO, node: process.version, plataforma: process.platform + ' ' + process.arch, pastaLogs: diag.pasta(), autoridadesExtras: (cfg.cas || []).length,
                urlTestes: cfg.urlTestes || sefin.URL_TESTES, timeoutMs: cfg.timeoutMs },
        });
    }

    const rotas = {
        'certificado': rotaCertificado,
        'certificado/situacao': async c => {
            if (!SHA.test(String(c.sha256 || ''))) return erroUso(400, 'sha256', 'Identificação do certificado inválida.');
            return ok({ carregado: cofre.tem(c.sha256) });
        },
        'certificado/esquecer': async () => { cofre.esquecer(); diag.registrar('certificado_esquecido', {}); return ok({ esquecido: true }); },
        'emitir': rotaEmitir,
        'consultar-dps': rotaConsultar,
        'cancelar': rotaCancelar,
        'consultar-eventos': rotaConsultarEventos,
        'testar-conexao': rotaTestar,
        'diagnostico': rotaDiagnostico,
    };

    // rota: texto depois de /api/nfse/. corpo: objeto JSON ja lido.
    async function tratar(rota, corpo) {
        const fn = Object.prototype.hasOwnProperty.call(rotas, rota) ? rotas[rota] : null;
        if (!fn) return erroUso(404, 'rota', 'Rota não encontrada.');
        if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return erroUso(400, 'json', 'O corpo precisa ser um objeto JSON.');
        try { return await fn(corpo); }
        catch (e) {
            // a pilha vai so para o registro de diagnostico (limpo); a resposta continua sem detalhes: nada de senha em mensagem
            const reg = rota === 'certificado' ? diag.comSegredos(segredosDoPedidoCertificado(corpo)) : diag;
            reg.registrar('excecao', { onde: 'rota ' + rota, mensagem: e && e.message, nome: e && e.name, codigo: e && e.code, stack: e && e.stack });
            return erroUso(500, 'interno', 'Erro interno ao processar o pedido.');
        }
    }

    return { tratar, cofre, diag, cfg };
}

module.exports = { criarRotas };
