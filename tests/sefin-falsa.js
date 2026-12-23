'use strict';
// "Receita falsa" para os testes: imita a API Sefin Nacional por HTTPS (certificado de servidor FALSO de
// tests/fixtures/sefin-falsa) e PEDE o certificado de cliente, registrando qual veio — assim os testes provam que o
// TLS mutuo usou o A1 da empresa. Nada aqui fala com a rede real.
//
// Uso:
//   const S = await iniciarSefinFalsa();            // escuta em https://localhost:<porta livre>
//   S.modo = 'rejeitada';                           // ou S.fila.push('403', 'autorizada') (consome um por POST /nfse)
//   ... S.registros, S.notas, S.postsPorId ...
//   await S.fechar();
// O servidor do SCTech aponta para ela com SEFIN_URL_TESTES=<S.url> e SEFIN_CA_ARQUIVO=<S.caArquivo>
// (ou, nos testes, criarServidor({ sefin: { urlTestes: S.url, cas: [S.caPem], timeoutMs } })).

const https = require('node:https');
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const xmldsig = require('../servidor/xmldsig.js');

const PASTA = path.join(__dirname, 'fixtures', 'sefin-falsa');
const CA_ARQUIVO = path.join(PASTA, 'cert.pem');

// Modos de resposta do POST /nfse:
//   autorizada | rejeitada (Erros/Codigo/Descricao) | rejeitada-min (erros/codigo/descricao/complemento) | 403 | erro500
//   gotejar (cabecalhos e depois 1 byte a cada 100 ms), 202/302/409/429/400-sem-erros (status puro), timeout (nunca responde) | queda-gerou (gera a nota e derruba a conexao) | queda-nao-gerou (derruba sem gerar)
//   sem-xml (201 sem o XML da nota) | autorizada-so-chave (201 so com a chave; o XML vem do GET /nfse/{chave})
async function iniciarSefinFalsa(opcoes) {
    opcoes = opcoes || {};
    const caminhos = opcoes.caminhos || ['/API/SefinNacional', '/SefinNacional'];
    const S = {
        modo: 'autorizada', fila: [], atrasoMs: 0,
        registros: [],               // { metodo, caminho, clienteCN, clienteFp }
        notas: new Map(),            // idDps -> { chave, numero, xml }
        porChave: new Map(),
        postsPorId: {},              // idDps -> quantas vezes chegou um POST
        ultimaDps: null,             // { xmlAssinado, verificacao, certConfere }
        aceitaPrefixoDps: opcoes.aceitaPrefixoDps !== false,
        aceitaSemPrefixoDps: opcoes.aceitaSemPrefixoDps !== false,
        convenioInexistente: new Set(['0000000']),
        caPem: fs.readFileSync(CA_ARQUIVO, 'utf8'), caArquivo: CA_ARQUIVO,
        segurar: [], semNfseGet: !!opcoes.semNfseGet,
        // eventos (cancelamento): modoEvento/filaEvento = aceita | E0822 | E0823 | E0827 | E0840 | queda-gerou | queda-nao-gerou | sem-xml | erro500
        modoEvento: 'aceita', filaEvento: [],
        eventos: new Map(),          // chave -> [{ tipo, xml, dh }]
        postsEvento: {},             // chave -> quantas vezes chegou um POST de evento
        rejeitarSubst: null,         // null | 'E0050' | 'E0068' | 'E0060': recusa DPS com subst (depois de E0044/E0046)
        ultimoPedReg: null,          // { xmlAssinado, verificacao, certConfere, chave }
    };
    let sequencia = 0;

    const json = (res, status, obj) => {
        const corpo = JSON.stringify(obj);
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(corpo) });
        res.end(corpo);
    };
    const gz = xml => zlib.gzipSync(Buffer.from(xml, 'utf8')).toString('base64');

    function gerarNota(idDps, dpsXml) {
        sequencia++;
        const n = String(sequencia);
        const chave = ('2' + idDps.slice(3, 10) + '2' + idDps.slice(11, 25).replace(/[^0-9]/g, '0') + n.padStart(13, '0') + '26' + '12' + '0000000').slice(0, 50).padEnd(50, '0');
        // IBS/CBS "calculado pela Sefin": so quando a DPS traz o grupo; posicao do XSD 1.02 (apos valores, antes de DPS). Valores fixos da falsa.
        const dpsLimpa = dpsXml.replace(/^<\?xml[^>]*\?>/, '');
        const vServ = (/<vServ>([^<]+)<\/vServ>/.exec(dpsXml) || [])[1] || '0.00';
        const ibscbs = dpsXml.includes('<IBSCBS>') ? '<IBSCBS><totCIBS><vTotNF>' + vServ + '</vTotNF><gIBS><vIBSTot>3.45</vIBSTot><gIBSUFTot><vIBSUF>1.73</vIBSUF></gIBSUFTot><gIBSMunTot><vIBSMun>1.72</vIBSMun></gIBSMunTot></gIBS><gCBS><vCBS>31.05</vCBS></gCBS></totCIBS></IBSCBS>' : '';
        const xml = '<?xml version="1.0" encoding="UTF-8"?><NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS' + chave + '">'
            + '<nNFSe>' + n + '</nNFSe><dhProc>2026-12-01T10:00:00-03:00</dhProc>' + ibscbs + dpsLimpa + '</infNFSe></NFSe>';
        const nota = { chave, numero: n, xml };
        S.notas.set(idDps, nota);
        S.porChave.set(chave, nota);
        // DPS de substituicao: a nota antiga recebe o evento 105102 (substituicao) apontando para a nova
        const chSub = (/<chSubstda>([0-9A-Z]{50})<\/chSubstda>/.exec(dpsXml) || [])[1];
        if (chSub) {
            const dh = '2026-12-22T11:00:00-03:00';
            const evXml = '<?xml version="1.0" encoding="UTF-8"?><evento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infEvento Id="EVT' + chSub + '105102001">'
                + '<nSeqEvento>1</nSeqEvento><dhProc>' + dh + '</dhProc><pedRegEvento><infPedReg><chNFSe>' + chSub + '</chNFSe><e105102><xDesc>Cancelamento de NFS-e por Substituicao</xDesc><chSubstituta>' + chave + '</chSubstituta></e105102></infPedReg></pedRegEvento></infEvento></evento>';
            const lista = S.eventos.get(chSub) || [];
            lista.push({ tipo: '105102', xml: evXml, dh, chSubstituta: chave });
            S.eventos.set(chSub, lista);
        }
        return nota;
    }
    const idSemPrefixo = id => (id.startsWith('DPS') ? id.slice(3) : id);
    const acharNota = id => {
        if (/^DPS/.test(id)) return S.aceitaPrefixoDps ? S.notas.get(id) : undefined;
        return S.aceitaSemPrefixoDps ? S.notas.get('DPS' + id) : undefined;
    };

    function postNfse(req, res, corpoBuf, certCliente) {
        let idDps = '', dpsXml = '';
        try {
            const j = JSON.parse(corpoBuf.toString('utf8'));
            dpsXml = zlib.gunzipSync(Buffer.from(String(j.dpsXmlGZipB64 || ''), 'base64')).toString('utf8');
            idDps = (/<infDPS[^>]*\sId="(DPS\d{8}[0-9A-Z]{14}\d{20})"/.exec(dpsXml) || [])[1] || '';
        } catch (e) {
            return json(res, 400, { erros: [{ Codigo: 'E1225', Descricao: 'Falha na decodificacao da base 64 da area de dados.' }] });
        }
        S.postsPorId[idDps] = (S.postsPorId[idDps] || 0) + 1;
        const verificacao = xmldsig.verificarDps(dpsXml);
        let certConfere = false;
        try {
            const m = /<X509Certificate>([^<]+)<\/X509Certificate>/.exec(dpsXml);
            const fpAssinatura = crypto.createHash('sha256').update(Buffer.from(m[1], 'base64')).digest('hex');
            certConfere = !!certCliente && certCliente.fingerprint256 && fpAssinatura.toUpperCase() === certCliente.fingerprint256.replace(/:/g, '').toUpperCase();
        } catch (e) { certConfere = false; }
        S.ultimaDps = { xmlAssinado: dpsXml, verificacao, certConfere, idDps };
        if (!verificacao.ok) return json(res, 400, { tipoAmbiente: 2, idDPS: idDps, erros: [{ Codigo: 'E0714', Descricao: 'Arquivo enviado com erro na assinatura.', Complemento: verificacao.motivo }] });
        if (S.notas.has(idDps)) return json(res, 400, { tipoAmbiente: 2, idDPS: idDps, erros: [{ Codigo: 'E0014', Descricao: 'DPS ja utilizada (numero repetido).' }] });

        // substituicao (grupo subst): a antiga tem de existir (E0044) e nao ter evento (E0046); S.rejeitarSubst forca E0050/E0068/E0060
        const chSub = (/<chSubstda>([0-9A-Z]{50})<\/chSubstda>/.exec(dpsXml) || [])[1];
        if (chSub) {
            const recusa = (cod, desc) => json(res, 400, { tipoAmbiente: 2, idDPS: idDps, erros: [{ Codigo: cod, Descricao: desc }] });
            if (!S.porChave.has(chSub)) return recusa('E0044', 'A NFS-e a ser substituida nao foi encontrada.');
            if ((S.eventos.get(chSub) || []).length) return recusa('E0046', 'A NFS-e a ser substituida possui evento e nao pode ser substituida.');
            if (S.rejeitarSubst) return recusa(S.rejeitarSubst, 'Substituicao recusada (' + S.rejeitarSubst + ').');
        }
        const modo = S.fila.length ? S.fila.shift() : S.modo;
        if (S.atrasoMs > 0) return setTimeout(() => responderModo(modo, idDps, dpsXml, req, res), S.atrasoMs);
        return responderModo(modo, idDps, dpsXml, req, res);
    }

    const ERROS_EVENTO = {
        E0822: 'O prazo do municipio para cancelar a NFS-e expirou.',
        E0823: 'Valor da NFS-e acima do permitido para cancelamento sem analise.',
        E0827: 'Tributos da NFS-e ja recolhidos: nao e possivel cancelar.',
        E0840: 'Ja existe um evento de cancelamento para esta NFS-e.',
    };
    function registrarEvento(chave, pedXml) {
        const dh = '2026-12-22T11:00:00-03:00';
        const xml = '<?xml version="1.0" encoding="UTF-8"?><evento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infEvento Id="EVT' + chave + '101101001">'
            + '<nSeqEvento>1</nSeqEvento><dhProc>' + dh + '</dhProc>' + pedXml.replace(/^<\?xml[^>]*\?>/, '') + '</infEvento></evento>';
        const lista = S.eventos.get(chave) || [];
        lista.push({ tipo: '101101', xml, dh });
        S.eventos.set(chave, lista);
        return { xml, dh };
    }
    function postEvento(req, res, corpoBuf, certCliente, chave) {
        let pedXml = '';
        try {
            const j = JSON.parse(corpoBuf.toString('utf8'));
            pedXml = zlib.gunzipSync(Buffer.from(String(j.pedidoRegistroEventoXmlGZipB64 || ''), 'base64')).toString('utf8');
        } catch (e) {
            return json(res, 400, { erros: [{ Codigo: 'E1225', Descricao: 'Falha na decodificacao da base 64 da area de dados.' }] });
        }
        S.postsEvento[chave] = (S.postsEvento[chave] || 0) + 1;
        const verificacao = xmldsig.verificar(pedXml);
        let certConfere = false;
        try {
            const m = /<X509Certificate>([^<]+)<\/X509Certificate>/.exec(pedXml);
            const fp = crypto.createHash('sha256').update(Buffer.from(m[1], 'base64')).digest('hex');
            certConfere = !!certCliente && certCliente.fingerprint256 && fp.toUpperCase() === certCliente.fingerprint256.replace(/:/g, '').toUpperCase();
        } catch (e) { certConfere = false; }
        S.ultimoPedReg = { xmlAssinado: pedXml, verificacao, certConfere, chave };
        if (!verificacao.ok) return json(res, 400, { erros: [{ Codigo: 'E0714', Descricao: 'Arquivo enviado com erro na assinatura.', Complemento: verificacao.motivo }] });
        if (!S.porChave.has(chave)) return json(res, 404, { erros: [{ Codigo: 'E1831', Descricao: 'NFS-e nao encontrada para o evento.' }] });
        if ((S.eventos.get(chave) || []).length) return json(res, 400, { erros: [{ Codigo: 'E0840', Descricao: ERROS_EVENTO.E0840 }] });
        const modo = S.filaEvento.length ? S.filaEvento.shift() : S.modoEvento;
        if (ERROS_EVENTO[modo]) return json(res, 400, { erros: [{ Codigo: modo, Descricao: ERROS_EVENTO[modo] }] });
        switch (modo) {
            case 'aceita': {
                const ev = registrarEvento(chave, pedXml);
                return json(res, 201, { tipoAmbiente: 2, versaoAplicativo: 'SefinNacionalFalsa_1.0', eventoXmlGZipB64: gz(ev.xml) });
            }
            case 'sem-xml':
                registrarEvento(chave, pedXml);
                return json(res, 201, { tipoAmbiente: 2, mensagem: 'ok' });
            case 'queda-gerou':
                registrarEvento(chave, pedXml);
                req.socket.destroy();
                return undefined;
            case 'queda-nao-gerou':
                req.socket.destroy();
                return undefined;
            case 'erro500':
                return json(res, 500, { erros: [{ Codigo: 'E999', Descricao: 'Erro nao catalogado' }] });
            default:
                return json(res, 500, { message: 'modo de evento desconhecido: ' + modo });
        }
    }

    function responderModo(modo, idDps, dpsXml, req, res) {
        switch (modo) {
            case 'autorizada': {
                const nota = gerarNota(idDps, dpsXml);
                return json(res, 201, { tipoAmbiente: 2, versaoAplicativo: 'SefinNacionalFalsa_1.0', idDps, chaveAcesso: nota.chave, nfseXmlGZipB64: gz(nota.xml), alertas: [] });
            }
            case 'autorizada-so-chave': {
                const nota = gerarNota(idDps, dpsXml);
                return json(res, 201, { tipoAmbiente: 2, idDps, chaveAcesso: nota.chave });
            }
            case 'sem-xml':
                gerarNota(idDps, dpsXml);
                return json(res, 201, { tipoAmbiente: 2, mensagem: 'ok' });
            case 'rejeitada':
                return json(res, 400, { tipoAmbiente: 2, versaoAplicativo: 'SefinNacionalFalsa_1.0', idDPS: idDps, erros: [{ Parametros: null, Codigo: 'E0600', Descricao: 'Aliquota do ISSQN nao pode ser informada para este regime.', Complemento: 'pAliq' }] });
            case 'rejeitada-min':
                return json(res, 400, { idDps, erros: [{ codigo: 'E0160', descricao: 'Regime tributario diferente do cadastro do Simples Nacional.', complemento: 'opSimpNac' }, { codigo: 'E0037', descricao: 'Municipio sem convenio ativo.' }] });
            case '202': case '302': case '409': case '429':
                gerarNota(idDps, dpsXml);   // pior caso: a Receita pode ter gerado
                return json(res, Number(modo), { mensagem: 'status ' + modo });
            case '400-sem-erros':
                return json(res, 400, { message: 'Bad Request' });
            case '403':
                return json(res, 403, { message: 'Forbidden' });
            case 'erro500':
                return json(res, 500, { erros: [{ Codigo: 'E999', Descricao: 'Erro nao catalogado' }] });
            case 'chave-fantasma':   // 201 so com uma chave que a Receita nao conhece (GET /nfse/{chave} -> 404)
                return json(res, 201, { chaveAcesso: '9'.repeat(50) });
            case 'xml-outra-dps': {  // NFS-e valida, mas de OUTRA DPS
                const nota = gerarNota(idDps, dpsXml.replace(idDps, 'DPS' + '1'.repeat(42)));
                return json(res, 201, { chaveAcesso: nota.chave, nfseXmlGZipB64: gz(nota.xml) });
            }
            case 'xml-erro': {       // 200 com XML que e pagina de erro, nao NFS-e
                const corpo = '<?xml version="1.0"?><erro>falha</erro>';
                res.writeHead(200, { 'Content-Type': 'application/xml', 'Content-Length': Buffer.byteLength(corpo) });
                return res.end(corpo);
            }
            case 'gotejar': {   // manda os cabecalhos e depois 1 byte a cada 100 ms, sem terminar (derrota o tempo ocioso)
                res.writeHead(200, { 'Content-Type': 'application/json' });
                const iv = setInterval(() => { try { res.write(' '); } catch (e) { clearInterval(iv); } }, 100);
                res.on('close', () => clearInterval(iv));
                return undefined;
            }
            case 'timeout':
                S.segurar.push(res);
                return undefined;           // nunca responde
            case 'queda-gerou':
                gerarNota(idDps, dpsXml);
                req.socket.destroy();
                return undefined;
            case 'queda-nao-gerou':
                req.socket.destroy();
                return undefined;
            default:
                return json(res, 500, { message: 'modo desconhecido: ' + modo });
        }
    }

    const servidor = https.createServer({
        key: fs.readFileSync(path.join(PASTA, 'chave.pem')), cert: fs.readFileSync(CA_ARQUIVO),
        requestCert: true, rejectUnauthorized: false,    // pede o certificado do cliente e decide por conta propria (para registrar)
    }, (req, res) => {
        const pc = req.socket.getPeerCertificate && req.socket.getPeerCertificate();
        const temCert = !!(pc && pc.subject);
        const cn = temCert ? String((pc.subject && pc.subject.CN) || '') : '';
        const caminhoCompleto = String(req.url || '').split('?')[0];
        const base = caminhos.find(b => caminhoCompleto.startsWith(b + '/'));
        S.registros.push({ metodo: req.method, caminho: caminhoCompleto, clienteCN: cn, clienteFp: temCert ? pc.fingerprint256 : '' });
        if (!temCert) return json(res, 403, { message: 'Forbidden (sem certificado de cliente)' });
        if (!base) return json(res, 404, { message: 'nao encontrado' });
        const rota = caminhoCompleto.slice(base.length);
        const partes = [];
        req.on('data', d => partes.push(d));
        req.on('end', () => {
            const corpo = Buffer.concat(partes);
            if (req.method === 'POST' && rota === '/nfse') {
                if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) return json(res, 415, { message: "The request entity's media type is not supported" });
                return postNfse(req, res, corpo, pc);
            }
            let m;
            if ((m = /^\/nfse\/([0-9A-Z]{50})\/eventos$/.exec(rota))) {
                if (req.method === 'POST') {
                    if (!/^application\/json/i.test(String(req.headers['content-type'] || ''))) return json(res, 415, { message: "The request entity's media type is not supported" });
                    return postEvento(req, res, corpo, pc, m[1]);
                }
                if (req.method === 'GET') {
                    const lista = S.eventos.get(m[1]) || [];
                    return lista.length ? json(res, 200, { eventos: lista.map(e => ({ tipoEvento: e.tipo, nSeqEvento: 1, eventoXmlGZipB64: gz(e.xml) })) })
                        : json(res, 404, { erros: [{ Codigo: 'E2404', Descricao: 'Nenhum evento encontrado para a NFS-e.' }] });
                }
            }
            if ((m = /^\/dps\/([^/]+)$/.exec(rota))) {
                const nota = acharNota(m[1]);
                if (req.method === 'HEAD') { res.writeHead(nota ? 200 : 404); return res.end(); }
                if (req.method === 'GET') return nota ? json(res, 200, { chaveAcesso: nota.chave, idDps: 'DPS' + idSemPrefixo(m[1]) })
                    : json(res, 404, { Erros: [{ Codigo: 'E2404', Descricao: 'Nao foi gerada uma NFS-e com o identificador de DPS informado.' }] });
            }
            if ((m = /^\/nfse\/(\d{50})$/.exec(rota)) && req.method === 'GET') {
                const nota = S.porChave.get(m[1]);
                return nota && !S.semNfseGet ? json(res, 200, { nfseXmlGZipB64: gz(nota.xml) }) : json(res, 404, { erros: [{ codigo: 'E2404', descricao: 'NFS-e nao encontrada.' }] });
            }
            if ((m = /^\/parametros_municipais\/(\d{7})\/convenio$/.exec(rota)) && req.method === 'GET') {
                return S.convenioInexistente.has(m[1]) ? json(res, 404, { erros: [{ codigo: 'E404', descricao: 'Municipio nao encontrado.' }] })
                    : json(res, 200, { codigoMunicipio: m[1], aderidoAmbienteNacional: 1, situacao: 'ATIVO' });
            }
            return json(res, 404, { message: 'nao encontrado' });
        });
    });
    await new Promise(r => servidor.listen(0, '127.0.0.1', r));
    S.porta = servidor.address().port;
    S.url = 'https://localhost:' + S.porta;
    S.postsNfse = () => S.registros.filter(r => r.metodo === 'POST' && /\/nfse$/.test(r.caminho)).length;
    S.fechar = () => new Promise(r => {
        S.segurar.forEach(x => { try { x.socket.destroy(); } catch (e) { /* ja fechado */ } });
        servidor.closeAllConnections && servidor.closeAllConnections();
        servidor.close(() => r());
    });
    return S;
}

module.exports = { iniciarSefinFalsa, CA_ARQUIVO };
