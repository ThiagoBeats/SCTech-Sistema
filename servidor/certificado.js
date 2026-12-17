'use strict';
// Certificado A1 no servidor: abre o .pfx com o forge (so para LER o PKCS#12), guarda chave e certificado SO NA MEMORIA.
// A senha do certificado:
//   - existe apenas durante abrir(): nunca vai para disco, log, resposta ou mensagem de erro;
//   - NAO fica guardada depois: guardamos so a chave e o certificado ja abertos (PEM), que e tudo o que a assinatura e o TLS mutuo precisam.
// Fechar a janela do servidor apaga tudo (nada e gravado).

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const RAIZ = path.resolve(__dirname, '..');
let _forge = null;
let _core = null;

// forge.min.js e uma build de navegador: roda num contexto isolado onde `window` e o proprio contexto.
function carregarForge() {
    if (_forge) return _forge;
    const codigo = fs.readFileSync(path.join(RAIZ, 'js', 'vendor', 'forge.min.js'), 'utf8');
    // Date do Node dentro do contexto: o certificado-core confere `instanceof Date` nas datas que o forge devolve.
    const ctx = vm.createContext({ Date });
    ctx.window = ctx;
    ctx.self = ctx;
    vm.runInContext(codigo, ctx, { filename: 'forge.min.js' });
    if (!ctx.forge || !ctx.forge.pkcs12) throw new Error('Não foi possível carregar o leitor de certificados (forge).');
    _forge = ctx.forge;
    return _forge;
}
function carregarCore() {
    if (!_core) _core = require(path.join(RAIZ, 'js', 'certificado-core.js'));
    return _core;
}

const MENSAGENS = {
    senha: 'Senha do certificado incorreta.',
    arquivo: 'Este arquivo não é um certificado A1 (.pfx ou .p12) válido.',
    sem_chave: 'O arquivo não tem a chave do certificado; exporte de novo com a chave privada.',
    sem_certificado: 'Este arquivo não é um certificado A1 (.pfx ou .p12) válido.',
    vencido: 'O certificado digital está vencido.',
    chave_diferente: 'A chave do arquivo não corresponde ao certificado.',
};

const idLocal = bag => { const a = bag && bag.attributes && bag.attributes.localKeyId; return a && a[0] != null ? String(a[0]) : null; };
const ehAc = cert => { let bc = null; try { bc = cert.getExtension('basicConstraints'); } catch (e) { bc = null; } return !!(bc && bc.cA); };

// Abre o .pfx (Buffer). Devolve { ok:true, sha256, titular, cnpj, validoDe, validoAte, emissor, chavePem, certPem, cadeiaPem, certDerB64 }
// ou { ok:false, erro, mensagem }. Nenhum campo do resultado de erro contem a senha.
function abrir(pfxBuf, senha) {
    const forge = carregarForge();
    const core = carregarCore();
    if (!Buffer.isBuffer(pfxBuf) || !pfxBuf.length) return { ok: false, erro: 'arquivo', mensagem: MENSAGENS.arquivo };
    const binario = pfxBuf.toString('binary');
    const r = core.lerPfx(forge, binario, senha);
    if (!r.ok) return { ok: false, erro: r.erro, mensagem: MENSAGENS[r.erro] || MENSAGENS.arquivo };
    if (r.validoAte && r.validoAte < new Date().toISOString().slice(0, 10)) return { ok: false, erro: 'vencido', mensagem: MENSAGENS.vencido };

    // segunda leitura so para tirar chave e certificados em PEM (mesma escolha de bag do lerPfx)
    let p12;
    try {
        p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(binario, 'raw')), String(senha == null ? '' : senha));
    } catch (e) { return { ok: false, erro: 'arquivo', mensagem: MENSAGENS.arquivo }; }
    const oids = forge.pki.oids;
    const pegar = tipo => { const b = p12.getBags({ bagType: tipo }); return (b && b[tipo]) || []; };
    const chaves = pegar(oids.pkcs8ShroudedKeyBag).concat(pegar(oids.keyBag));
    const certs = pegar(oids.certBag).filter(b => b && b.cert);
    const idsChave = chaves.map(idLocal).filter(x => x != null);
    const bagCert = certs.find(b => idLocal(b) != null && idsChave.indexOf(idLocal(b)) >= 0) || certs.find(b => !ehAc(b.cert)) || certs[0];
    const bagChave = chaves.find(b => idLocal(b) != null && idLocal(b) === idLocal(bagCert)) || chaves[0];
    const cert = bagCert.cert;
    const chave = bagChave.key;
    if (!chave || !chave.n || !cert.publicKey || String(cert.publicKey.n) !== String(chave.n)) {
        return { ok: false, erro: 'chave_diferente', mensagem: MENSAGENS.chave_diferente };
    }
    const chavePem = forge.pki.privateKeyToPem(chave);
    const certPem = forge.pki.certificateToPem(cert);
    const outros = certs.filter(b => b !== bagCert).map(b => forge.pki.certificateToPem(b.cert));
    const certDerB64 = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), 'binary').toString('base64');
    return {
        ok: true,
        sha256: crypto.createHash('sha256').update(pfxBuf).digest('hex'),
        titular: r.titular, cnpj: r.cnpj, validoDe: r.validoDe, validoAte: r.validoAte, emissor: r.emissor,
        chavePem, certPem, cadeiaPem: [certPem].concat(outros).join(''), certDerB64,
    };
}

// Cofre em memoria: sha256 do arquivo -> credencial aberta. Cada servidor tem o seu.
function criarCofre() {
    const mapa = new Map();
    return {
        guardar(cred) { mapa.set(cred.sha256, cred); },
        obter(sha) { return mapa.get(String(sha || '')) || null; },
        tem(sha) { return mapa.has(String(sha || '')); },
        ultima() { let u = null; mapa.forEach(v => { u = v; }); return u; },   // a ultima credencial guardada (a NF-e usa o certificado ja carregado)
        esquecer() { mapa.clear(); },
        tamanho() { return mapa.size; },
    };
}

module.exports = { abrir, criarCofre, carregarForge };
