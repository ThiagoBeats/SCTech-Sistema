'use strict';
// "SEFAZ falsa" para os testes da NF-e: imita os Web Services SOAP 1.2 (NFeStatusServico4, NFeAutorizacao4, NFeConsultaProtocolo4)
// por HTTPS (certificado de servidor FALSO de tests/fixtures/sefin-falsa) e PEDE o certificado de cliente, registrando qual veio.
// Confere o Content-Type/action do SOAP, o namespace do nfeDadosMsg e a assinatura da NF-e (xmldsig.verificar).
// Nada aqui fala com a rede real. O servidor do SCTech chega nela por criarServidor({ sefaz: { mapearUrl } }) (troca so o host).
//
//   const F = await iniciarSefazFalsa();
//   F.modo = 'autorizada' | 'denegada' | 'duplicidade' | 'rejeitada' | 'lote-103' | 'lote-215' | 'erro500' | 'queda-gerou' | 'queda-nao-gerou' | 'timeout'
//   F.cStatStatus = '107';  F.cStatConsulta = null (usa o banco de notas) ou '101' etc.
//   F.fila.push('rejeitada', 'autorizada')   // consome um por autorizacao
//   F.registros, F.notas (chave -> { nProt, situacao }), F.ultimaAutorizacao ...

const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const xmldsig = require('../servidor/xmldsig.js');

const PASTA = path.join(__dirname, 'fixtures', 'sefin-falsa');
const CA_ARQUIVO = path.join(PASTA, 'cert.pem');
const NS = 'http://www.portalfiscal.inf.br/nfe';
const WSDL = NS + '/wsdl/';

async function iniciarSefazFalsa() {
    const F = {
        modo: 'autorizada', fila: [], cStatStatus: '107', cStatConsulta: null, atrasoMs: 0,
        registros: [],            // { caminho, contentType, action, servico, clienteCN, clienteFp }
        notas: new Map(),         // chave -> { nProt, situacao: 'autorizada'|'denegada' }
        autorizacoes: 0,          // quantas vezes chegou um enviNFe
        ultimaAutorizacao: null,  // { lote, nfe, verificacao, certConfere, chave, indSinc, idLote }
        caPem: fs.readFileSync(CA_ARQUIVO, 'utf8'), caArquivo: CA_ARQUIVO, segurar: [],
    };
    let seq = 0;

    const soap = (res, status, retorno, ns) => {
        const corpo = '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body>'
            + '<nfeResultMsg xmlns="' + ns + '">' + retorno + '</nfeResultMsg></soap:Body></soap:Envelope>';
        res.writeHead(status, { 'Content-Type': 'application/soap+xml; charset=utf-8', 'Content-Length': Buffer.byteLength(corpo) });
        res.end(corpo);
    };
    const falha = (res, status, texto) => {
        const corpo = '<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><soap:Fault><soap:Code><soap:Value>soap:Receiver</soap:Value></soap:Code>'
            + '<soap:Reason><soap:Text xml:lang="pt">' + texto + '</soap:Text></soap:Reason></soap:Fault></soap:Body></soap:Envelope>';
        res.writeHead(status, { 'Content-Type': 'application/soap+xml; charset=utf-8', 'Content-Length': Buffer.byteLength(corpo) });
        res.end(corpo);
    };
    const infProt = (chave, cStat, xMotivo, nProt) => '<infProt><tpAmb>2</tpAmb><verAplic>SEFAZ-FALSA</verAplic><chNFe>' + chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + (nProt ? '<nProt>' + nProt + '</nProt>' : '') + '<digVal>AAAA</digVal><cStat>' + cStat + '</cStat><xMotivo>' + xMotivo + '</xMotivo></infProt>';
    const protNFe = (chave, cStat, xMotivo, nProt) => '<protNFe versao="4.00">' + infProt(chave, cStat, xMotivo, nProt) + '</protNFe>';
    const retLote = (cStat, xMotivo, prot) => '<retEnviNFe xmlns="' + NS + '" versao="4.00"><tpAmb>2</tpAmb><verAplic>SEFAZ-FALSA</verAplic><cStat>' + cStat + '</cStat><xMotivo>' + xMotivo
        + '</xMotivo><cUF>42</cUF><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>' + (prot || '') + '</retEnviNFe>';

    function autorizacao(req, res, lote, cert, ns) {
        F.autorizacoes++;
        const nfe = (/<NFe[\s\S]*<\/NFe>/.exec(lote) || [''])[0];
        const chave = (/<infNFe[^>]*\sId="NFe([0-9A-Z]{44})"/.exec(nfe) || [])[1] || '';
        const verificacao = xmldsig.verificar(lote, 'NFe');
        let certConfere = false;
        try {
            const m = /<X509Certificate>([^<]+)<\/X509Certificate>/.exec(nfe);
            const fp = crypto.createHash('sha256').update(Buffer.from(m[1], 'base64')).digest('hex');
            certConfere = !!cert && !!cert.fingerprint256 && fp.toUpperCase() === cert.fingerprint256.replace(/:/g, '').toUpperCase();
        } catch (e) { certConfere = false; }
        F.ultimaAutorizacao = { lote, nfe, verificacao, certConfere, chave, indSinc: (/<indSinc>(\d)<\/indSinc>/.exec(lote) || [])[1], idLote: (/<idLote>(\d+)<\/idLote>/.exec(lote) || [])[1] };
        if (!verificacao.ok) return soap(res, 200, retLote('215', 'Rejeicao: Falha no schema XML (assinatura: ' + verificacao.motivo + ')'), ns);

        const modo = F.fila.length ? F.fila.shift() : F.modo;
        const nProt = '1' + String(++seq).padStart(14, '0');
        switch (modo) {
            case 'autorizada':
                if (F.notas.has(chave)) return soap(res, 200, retLote('104', 'Lote processado', protNFe(chave, '539', 'Rejeicao: Duplicidade de NF-e, com diferenca na Chave de Acesso')), ns);
                F.notas.set(chave, { nProt, situacao: 'autorizada' });
                return soap(res, 200, retLote('104', 'Lote processado', protNFe(chave, '100', 'Autorizado o uso da NF-e', nProt)), ns);
            case 'denegada':
                F.notas.set(chave, { nProt, situacao: 'denegada' });
                return soap(res, 200, retLote('104', 'Lote processado', protNFe(chave, '302', 'Uso Denegado: Irregularidade fiscal do destinatario', nProt)), ns);
            case 'duplicidade':
                return soap(res, 200, retLote('104', 'Lote processado', protNFe(chave, '539', 'Rejeicao: Duplicidade de NF-e, com diferenca na Chave de Acesso')), ns);
            case 'rejeitada':
                return soap(res, 200, retLote('104', 'Lote processado', protNFe(chave, '225', 'Rejeicao: Falha no Schema XML da NFe')), ns);
            case 'lote-103':
                return soap(res, 200, retLote('103', 'Lote recebido com sucesso'), ns);
            case 'lote-215':
                return soap(res, 200, retLote('215', 'Rejeicao: Falha no schema XML'), ns);
            case 'erro500':
                return falha(res, 500, 'Erro interno');
            case 'queda-gerou':
                F.notas.set(chave, { nProt, situacao: 'autorizada' });
                req.socket.destroy();
                return undefined;
            case 'queda-nao-gerou':
                req.socket.destroy();
                return undefined;
            case 'timeout':
                F.segurar.push(res);
                return undefined;
            default:
                return falha(res, 500, 'modo desconhecido: ' + modo);
        }
    }

    function consulta(res, msg, ns) {
        const chave = (/<chNFe>([0-9A-Z]{44})<\/chNFe>/.exec(msg) || [])[1] || '';
        const nota = F.notas.get(chave);
        const topo = (cStat, xMotivo) => '<retConsSitNFe xmlns="' + NS + '" versao="4.00"><tpAmb>2</tpAmb><verAplic>SEFAZ-FALSA</verAplic><cStat>' + cStat + '</cStat><xMotivo>' + xMotivo
            + '</xMotivo><cUF>42</cUF><dhRecbto>2026-12-17T10:01:00-03:00</dhRecbto><chNFe>' + chave + '</chNFe>';
        if (F.cStatConsulta) return soap(res, 200, topo(F.cStatConsulta, 'Retorno configurado') + '</retConsSitNFe>', ns);
        if (!nota) return soap(res, 200, topo('217', 'Rejeicao: NF-e nao consta na base de dados da SEFAZ') + '</retConsSitNFe>', ns);
        if (nota.situacao === 'denegada') return soap(res, 200, topo('302', 'Uso Denegado') + protNFe(chave, '302', 'Uso Denegado', nota.nProt) + '</retConsSitNFe>', ns);
        return soap(res, 200, topo('100', 'Autorizado o uso da NF-e') + protNFe(chave, '100', 'Autorizado o uso da NF-e', nota.nProt) + '</retConsSitNFe>', ns);
    }

    const servidor = https.createServer({
        key: fs.readFileSync(path.join(PASTA, 'chave.pem')), cert: fs.readFileSync(CA_ARQUIVO),
        requestCert: true, rejectUnauthorized: false,
    }, (req, res) => {
        const pc = req.socket.getPeerCertificate && req.socket.getPeerCertificate();
        const temCert = !!(pc && pc.subject);
        const contentType = String(req.headers['content-type'] || '');
        const action = (/action="([^"]+)"/.exec(contentType) || [])[1] || '';
        const reg = { metodo: req.method, caminho: String(req.url || '').split('?')[0], contentType, action, servico: '', clienteCN: temCert ? String((pc.subject && pc.subject.CN) || '') : '', clienteFp: temCert ? pc.fingerprint256 : '' };
        F.registros.push(reg);
        const partes = [];
        req.on('data', d => partes.push(d));
        req.on('end', () => {
            if (!temCert) return falha(res, 403, 'Forbidden (sem certificado de cliente)');
            if (req.method !== 'POST' || !/^application\/soap\+xml/i.test(contentType)) return falha(res, 415, 'Content-Type precisa ser application/soap+xml');
            const corpo = Buffer.concat(partes).toString('utf8');
            reg.corpo = corpo;
            const env = /<(?:\w+:)?Envelope[^>]*xmlns(?::\w+)?="http:\/\/www\.w3\.org\/2003\/05\/soap-envelope"/.test(corpo);
            const dm = /<nfeDadosMsg xmlns="([^"]+)">([\s\S]*)<\/nfeDadosMsg>/.exec(corpo);
            if (!env || !dm) return falha(res, 400, 'SOAP 1.2 invalido');
            const ns = dm[1], msg = dm[2];
            const sv = ns.startsWith(WSDL) ? ns.slice(WSDL.length) : '';
            reg.servico = sv;
            if (!action.startsWith(ns + '/')) return falha(res, 400, 'action nao confere com o namespace');
            if (/^<\?xml/.test(msg)) return falha(res, 400, 'mensagem com declaracao XML');
            if (sv === 'NFeStatusServico4' && action === ns + '/nfeStatusServicoNF') {
                return soap(res, 200, '<retConsStatServ xmlns="' + NS + '" versao="4.00"><tpAmb>2</tpAmb><verAplic>SEFAZ-FALSA</verAplic><cStat>' + F.cStatStatus
                    + '</cStat><xMotivo>' + (F.cStatStatus === '107' ? 'Servico em Operacao' : 'Servico Paralisado Temporariamente') + '</xMotivo><cUF>42</cUF><dhRecbto>2026-12-17T10:00:00-03:00</dhRecbto></retConsStatServ>', ns);
            }
            if (sv === 'NFeAutorizacao4' && action === ns + '/nfeAutorizacaoLote') return F.atrasoMs > 0 ? setTimeout(() => autorizacao(req, res, msg, pc, ns), F.atrasoMs) : autorizacao(req, res, msg, pc, ns);
            if (sv === 'NFeConsultaProtocolo4' && action === ns + '/nfeConsultaNF') return consulta(res, msg, ns);
            return falha(res, 404, 'servico desconhecido');
        });
    });
    await new Promise(r => servidor.listen(0, '127.0.0.1', r));
    F.porta = servidor.address().port;
    F.url = 'https://localhost:' + F.porta;
    F.fechar = () => new Promise(r => {
        F.segurar.forEach(x => { try { x.socket.destroy(); } catch (e) { /* ja fechado */ } });
        servidor.closeAllConnections && servidor.closeAllConnections();
        servidor.close(() => r());
    });
    return F;
}

module.exports = { iniciarSefazFalsa, CA_ARQUIVO };
