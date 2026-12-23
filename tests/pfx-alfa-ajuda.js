'use strict';
// Ajuda de teste: gera um certificado A1 (.pfx, PKCS#12) autoassinado, com o CNPJ no otherName do SAN
// (OID 2.16.76.1.3.3, onde a ICP-Brasil grava o CNPJ do e-CNPJ). Serve para CNPJ com letras, que nao existe nos
// certificados reais de hoje (NAO CONFIRMADO que as ACs gravem assim). So para testes: a chave e a senha sao descartaveis.
// O forge vendorizado (build de navegador) le `window` ao carregar: define so durante o require e restaura, sem vazar para o teste que usa o helper.
const _tinhaWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window'), _window = globalThis.window;
globalThis.window = globalThis;
const forge = require('../js/vendor/forge.min.js');
if (_tinhaWindow) globalThis.window = _window; else delete globalThis.window;

const nodeCrypto = require('node:crypto');

// O forge vendorizado e a versao de navegador: sem crypto do Node ele nao tem aleatoriedade. Aqui ela vem do node:crypto.
forge.random.getBytesSync = n => nodeCrypto.randomBytes(n).toString('binary');
forge.random.getBytes = (n, cb) => { const b = forge.random.getBytesSync(n); if (cb) { cb(null, b); return undefined; } return b; };

const OID_CNPJ = '2.16.76.1.3.3';

// gerarPfxAlfa({ cnpj, senha, cn?, semSan? }) -> Buffer (PKCS#12). `cnpj` vai exatamente como dado (maiuscula/minuscula/mascara) no SAN.
function gerarPfxAlfa({ cnpj, senha, cn, semSan }) {
    const asn1 = forge.asn1;
    const par = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'pkcs1', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } });
    const keys = { publicKey: forge.pki.publicKeyFromPem(par.publicKey), privateKey: forge.pki.privateKeyFromPem(par.privateKey) };
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = '01';
    cert.validity.notBefore = new Date('2026-01-01T00:00:00Z');
    cert.validity.notAfter = new Date('2028-01-01T00:00:00Z');
    const attrs = [{ name: 'commonName', value: cn || 'EMPRESA ALFA LTDA' }];
    cert.setSubject(attrs);
    cert.setIssuer(attrs);
    if (!semSan && cnpj != null) {
        const nome = asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [
            asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, asn1.oidToDer(OID_CNPJ).getBytes()),
            asn1.create(asn1.Class.CONTEXT_SPECIFIC, 0, true, [
                asn1.create(asn1.Class.UNIVERSAL, asn1.Type.UTF8, false, forge.util.encodeUtf8(String(cnpj)))
            ])
        ]);
        const san = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [nome]);
        cert.setExtensions([{ id: '2.5.29.17', critical: false, value: asn1.toDer(san).getBytes() }]);
    }
    cert.sign(keys.privateKey, forge.md.sha256.create());
    const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], senha, { algorithm: 'aes256', generateLocalKeyId: true });
    return Buffer.from(asn1.toDer(p12).getBytes(), 'binary');
}

module.exports = { gerarPfxAlfa };
