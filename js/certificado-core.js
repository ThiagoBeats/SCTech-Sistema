'use strict';
// Nucleo da conferencia do certificado digital A1 (.pfx/.p12). So funcoes puras — sem DOM, sem db, sem rede.
// O node-forge entra por parametro (a tela o carrega so quando preciso). Global: CertificadoCore.
// A senha so existe dentro de lerPfx: nada aqui a guarda nem a escreve em log.
// CNPJ alfanumerico: se a ICP-Brasil gravar letras no OID 2.16.76.1.3.3 (ou no CN), funciona e vem normalizado (maiusculas, sem mascara);
// NAO CONFIRMADO que as ACs ja emitam assim (pendencia registrada). Certificado so de numeros segue igual.
(function (raiz) {

    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;

    const OID_CNPJ = '2.16.76.1.3.3';   // ICP-Brasil: CNPJ do responsavel (e-CNPJ), otherName do SAN
    const soDigitos = s => String(s == null ? '' : s).replace(/\D/g, '');
    // Texto do certificado -> CNPJ normalizado, ou ''. Com letras exige o DV certo (CnpjCore.valido); so de numeros segue como hoje (14 digitos).
    function cnpjDoTexto(t) {
        const n = CC.normalizar(t);
        if (/[A-Z]/.test(n)) return CC.valido(n) ? n : '';   // com letras: so com o DV certo
        const d = soDigitos(t);                              // so numeros: 14 digitos, como sempre (fixtures de certificado reais tem DV que nao confere)
        return d.length === 14 ? d : '';
    }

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
            const d = cnpjDoTexto(textoDe(alt.value[1]));
            if (d) return d;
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
        if (!cnpj && i >= 0) cnpj = cnpjDoTexto(cn.slice(i + 1));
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
        return CC.confere(cnpjCert, cnpjEmpresa);
    }

    const api = { lerPfx, situacao, cnpjConfere };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.CertificadoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
