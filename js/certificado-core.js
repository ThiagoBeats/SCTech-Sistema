'use strict';
// Nucleo da conferencia do certificado digital A1 (.pfx/.p12). So funcoes puras — sem DOM, sem db, sem rede.
// O node-forge entra por parametro (a tela o carrega so quando preciso). Global: CertificadoCore.
// A senha so existe dentro de lerPfx: nada aqui a guarda nem a escreve em log.
(function (raiz) {

    const OID_CNPJ = '2.16.76.1.3.3';   // ICP-Brasil: CNPJ do responsavel (e-CNPJ), otherName do SAN
    const soDigitos = s => String(s == null ? '' : s).replace(/\D/g, '');

    // Data do forge (Date) -> 'AAAA-MM-DD' em UTC.
    const dataIso = d => (d instanceof Date && !isNaN(d)) ? d.toISOString().slice(0, 10) : '';

    // Procura o CNPJ no otherName 2.16.76.1.3.3 do SAN. O valor vem como [OID, [0] explicito com a string].
    function cnpjDoSan(forge, cert) {
        let ext = null;
        try { ext = cert.getExtension('subjectAltName'); } catch (e) { ext = null; }
        if (!ext || !Array.isArray(ext.altNames)) return '';
        const oidBin = forge.asn1.oidToDer(OID_CNPJ).getBytes();
        const textoDe = no => {
            if (!no) return '';
            if (typeof no.value === 'string') return no.value;
            if (Array.isArray(no.value)) return no.value.map(textoDe).join('');
            return '';
        };
        for (const alt of ext.altNames) {
            if (alt.type !== 0 || !Array.isArray(alt.value) || !alt.value.length) continue;
            const oid = alt.value[0];
            if (!oid || oid.value !== oidBin) continue;
            const d = soDigitos(textoDe(alt.value[1]));
            if (d.length === 14) return d;
        }
        return '';
    }

    function ehAc(cert) {
        let bc = null;
        try { bc = cert.getExtension('basicConstraints'); } catch (e) { bc = null; }
        return !!(bc && bc.cA);
    }

    const idLocal = bag => { const a = bag && bag.attributes && bag.attributes.localKeyId; return a && a[0] != null ? String(a[0]) : null; };

    // Abre o PKCS#12. `binario` = string binaria (readAsBinaryString / forge.util).
    function lerPfx(forge, binario, senha) {
        let p12;
        try {
            const asn1 = forge.asn1.fromDer(forge.util.createBuffer(String(binario), 'raw'));
            p12 = forge.pkcs12.pkcs12FromAsn1(asn1, String(senha == null ? '' : senha));
        } catch (e) {
            return { ok: false, erro: /password|MAC/i.test(String((e && e.message) || e)) ? 'senha' : 'arquivo' };
        }
        const oids = forge.pki.oids;
        const pegar = tipo => { const b = p12.getBags({ bagType: tipo }); return (b && b[tipo]) || []; };
        const chaves = pegar(oids.pkcs8ShroudedKeyBag).concat(pegar(oids.keyBag));
        const certs = pegar(oids.certBag).filter(b => b && b.cert);
        if (!chaves.length) return { ok: false, erro: 'sem_chave' };
        if (!certs.length) return { ok: false, erro: 'sem_certificado' };

        const idsChave = chaves.map(idLocal).filter(x => x != null);
        const bag = certs.find(b => idLocal(b) != null && idsChave.indexOf(idLocal(b)) >= 0)
            || certs.find(b => !ehAc(b.cert))
            || certs[0];
        const cert = bag.cert;
        const fcn = cert.subject.getField('CN');
        const cn = fcn && fcn.value ? String(fcn.value) : '';
        const i = cn.indexOf(':');
        const titular = (i >= 0 ? cn.slice(0, i) : cn).trim();
        let cnpj = cnpjDoSan(forge, cert);
        if (!cnpj && i >= 0) { const d = soDigitos(cn.slice(i + 1)); if (d.length === 14) cnpj = d; }
        const fe = cert.issuer.getField('CN') || cert.issuer.getField('O');
        return {
            ok: true,
            titular,
            cnpj,
            validoDe: dataIso(cert.validity.notBefore),
            validoAte: dataIso(cert.validity.notAfter),
            emissor: fe && fe.value ? String(fe.value) : ''
        };
    }

    // `validoAte` em 'AAAA-MM-DD'; `hoje` em 'AAAA-MM-DD' ou Date. dias = dias que faltam (negativo se vencido).
    function situacao(validoAte, hoje) {
        const dia = v => {
            const s = v instanceof Date
                ? v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0')
                : String(v);
            const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
            return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : NaN;
        };
        const dias = Math.round(dia(validoAte) - dia(hoje));
        const codigo = dias < 0 ? 'vencido' : dias <= 30 ? 'vence_logo' : 'valido';
        return { codigo, dias };
    }

    // true/false; null quando nao da para comparar (algum lado vazio).
    function cnpjConfere(cnpjCert, cnpjEmpresa) {
        const a = soDigitos(cnpjCert), b = soDigitos(cnpjEmpresa);
        if (!a || !b) return null;
        return a === b;
    }

    const api = { lerPfx, situacao, cnpjConfere };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.CertificadoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
