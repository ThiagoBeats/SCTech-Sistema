'use strict';
// Rotas /api/nfse/* do servidor local: certificado em memoria, assinatura, envio a Receita, consulta e teste de conexao.
// Todas recebem POST com JSON (a protecao de cabecalhos/Origem fica em servidor.js).
// Respostas de negocio vem com HTTP 200 e `ok`/`resultado`; erro de uso (JSON ruim, campo faltando) vem 400/409.
// A senha do certificado so aparece na rota /certificado e nunca e devolvida, escrita em log ou guardada.

const zlib = require('node:zlib');
const certificado = require('./certificado.js');
const sefin = require('./sefin.js');
const xmldsig = require('./xmldsig.js');

const SHA = /^[0-9a-f]{64}$/;
const ID_DPS = /^DPS\d{42}$/;
const AMBIENTES = ['testes', 'producao'];

const erroUso = (status, erro, mensagem) => ({ status, json: { ok: false, erro, mensagem } });
const ok = json => ({ status: 200, json: Object.assign({ ok: true }, json) });

function criarRotas(opcoes) {
    opcoes = opcoes || {};
    const cfg = opcoes.sefin || sefin.configDoAmbiente(process.env);
    const cofre = opcoes.cofre || certificado.criarCofre();
    const emAndamento = new Set();          // idDps sendo enviado agora (clique duplo / duas abas)
    const autorizadas = new Map();          // idDps -> nota que ja existe na Receita (autorizada aqui ou achada pela consulta): nunca reenvia. Todas as chaves sao 'ambiente|idDps'
    const donos = new Map();                // 'ambiente|idDps' -> pedido_id que usou essa DPS (so memoria)
    const incertos = new Set();             // idDps cujo envio terminou sem resposta: so volta a enviar depois de consultar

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
    async function pedir(cred, amb, metodo, caminho, corpo) {
        return sefin.requisitar(cfg, cred, { ambiente: amb.ambiente, caminhoTestes: amb.caminhoTestes, metodo, caminho, corpo });
    }

    // ---------- certificado ----------
    async function rotaCertificado(c) {
        let pfx;
        try { pfx = Buffer.from(String(c.pfxB64 || ''), 'base64'); } catch (e) { pfx = null; }
        const senha = typeof c.senha === 'string' ? c.senha : '';
        if (!pfx || !pfx.length) return erroUso(400, 'arquivo', 'Falta o arquivo do certificado.');
        if (pfx.length > 1024 * 1024) return erroUso(400, 'arquivo', 'O arquivo do certificado é grande demais.');
        const r = certificado.abrir(pfx, senha);
        if (!r.ok) return { status: 200, json: { ok: false, erro: r.erro, mensagem: r.mensagem } };
        cofre.guardar(r);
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
        if (cnpj && cred.cnpj && cnpj !== cred.cnpj) return 'O CNPJ do certificado digital (' + cred.cnpj + ') é diferente do CNPJ da empresa na nota (' + cnpj + '). A Receita exige o certificado do emitente.';
        return '';
    }

    // ---------- emitir ----------
    async function rotaEmitir(c) {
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
            let res;
            try { res = await pedir(lc.cred, amb, 'POST', '/nfse', corpo); }
            catch (e) {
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
                    try { xml = sefin.interpretarNfse(await pedir(lc.cred, amb, 'GET', '/nfse/' + encodeURIComponent(r.chave))); } catch (e) { xml = null; }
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

    // ---------- consultar ----------
    async function rotaConsultar(c) {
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
            try { h = await pedir(lc.cred, amb, 'HEAD', '/dps/' + id); }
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
            const g = await pedir(lc.cred, amb, 'GET', '/dps/' + usado);
            if (g.status >= 200 && g.status < 300) {
                const j = sefin.lerJson(g.corpo);
                r.chave = sefin.chaveDoJson(j);   // so do campo chaveAcesso (ou do XML validado)
                const xml = sefin.xmlDaResposta(j);
                if (xml && sefin.validarNfse(xml, idDps)) { r.xmlNfse = xml; r.chave = r.chave || sefin.chaveDoXml(xml); }
            }
            if (r.chave && !r.xmlNfse) {
                const n = await pedir(lc.cred, amb, 'GET', '/nfse/' + encodeURIComponent(r.chave));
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

    // ---------- testar conexao ----------
    async function rotaTestar(c) {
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
        try { res = await pedir(lc.cred, amb, 'GET', '/parametros_municipais/' + ibge + '/convenio'); }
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

    const rotas = {
        'certificado': rotaCertificado,
        'certificado/situacao': async c => {
            if (!SHA.test(String(c.sha256 || ''))) return erroUso(400, 'sha256', 'Identificação do certificado inválida.');
            return ok({ carregado: cofre.tem(c.sha256) });
        },
        'certificado/esquecer': async () => { cofre.esquecer(); return ok({ esquecido: true }); },
        'emitir': rotaEmitir,
        'consultar-dps': rotaConsultar,
        'testar-conexao': rotaTestar,
    };

    // rota: texto depois de /api/nfse/. corpo: objeto JSON ja lido.
    async function tratar(rota, corpo) {
        const fn = Object.prototype.hasOwnProperty.call(rotas, rota) ? rotas[rota] : null;
        if (!fn) return erroUso(404, 'rota', 'Rota não encontrada.');
        if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return erroUso(400, 'json', 'O corpo precisa ser um objeto JSON.');
        try { return await fn(corpo); }
        catch (e) { return erroUso(500, 'interno', 'Erro interno ao processar o pedido.'); }   // sem detalhes: nada de senha em mensagem
    }

    return { tratar, cofre };
}

module.exports = { criarRotas };
