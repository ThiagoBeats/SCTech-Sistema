'use strict';
// Nucleo do diagnostico da NFS-e: so a limpeza de segredos (funcao pura, sem DOM, sem rede). Global: DiagCore (navegador) / require (servidor).
// Usado pelo servidor (servidor/diagnostico.js) e pelo navegador (js/nfse-diagnostico.js): TODO registro de diagnostico passa por aqui.
// limparSegredos(valor, { limite }):
//   - chaves de objeto sensiveis (senha, passw*, pwd, pass, secret, segredo, token, passphrase, pfx, p12, privat*, chave_privada,
//     private_key, pem, *_pem, *Pem, key, *_key, *Key) viram "[removido]"; `keyboard`, `chaveAcesso`, `idDps` e a `chave` de 50 digitos ficam;
//   - chaves *GZipB64 (dpsXmlGZipB64, nfseXmlGZipB64...) viram "[gzip+base64: N bytes]";
//   - em textos: blocos -----BEGIN ... PRIVATE KEY----- somem; "campo":"valor" JSON (tambem escapado \"campo\":\"valor\") com nome sensivel e
//     *GZipB64 sao tratados igual; senha=..., password: ..., pwd=... (query/formulario) e usuario:senha@ em URLs somem;
//   - blobs: qualquer sequencia base64 de 200+ caracteres (ou que comece como DER/PKCS#12, 0x30 0x82) vira "[base64: N caracteres]",
//     EXCETO texto de XML (logo depois de ">"): o XML da DPS/NFS-e e o X509Certificate publico continuam visiveis;
//   - textos maiores que `limite` (padrao 20 000; 0 = sem corte) sao cortados com "...[cortado: N caracteres]" (N = quanto foi cortado).
(function (raiz) {

    const LIMITE_TEXTO = 20000;
    const SENSIVEL = /senha|passw|pwd|^pass$|secret|segredo|token|passphrase|pfx|p12|privat|chave_?privada|private_?key|^pem$|_pem$|^key$|_key$/i;
    const SENSIVEL_CAMEL = /[a-z0-9](Pem|Key)$/;   // chavePem, certPem, apiKey (mas nao keyboard/monkey)
    const GZIP_B64 = /gzipb64$/i;
    const PUBLICAS = ['iddps', 'chaveacesso'];
    const MARCA = '[removido]';
    const MARCA_PEM = '[chave privada removida]';
    const PROFUNDIDADE_MAX = 12;

    const bytesDoBase64 = s => { const t = String(s).replace(/[^A-Za-z0-9+/]/g, ''); return Math.floor(t.length * 3 / 4); };
    const marcaGzip = s => '[gzip+base64: ' + bytesDoBase64(s) + ' bytes]';

    function chaveSensivel(nome, valor) {
        const k = String(nome);
        if (PUBLICAS.indexOf(k.toLowerCase()) >= 0) return false;
        if (k === 'chave' && /^\d{50}$/.test(String(valor == null ? '' : valor).trim())) return false;
        return SENSIVEL.test(k) || SENSIVEL_CAMEL.test(k);
    }

    // base64 corrido: nome-de-campo=valor etc. Texto de XML (">" antes) nunca e tocado.
    function blobsBase64(t) {
        return t.replace(/[A-Za-z0-9+/]{64,}={0,2}/g, (m, pos) => {
            if (pos > 0 && t.charAt(pos - 1) === '>') return m;   // conteudo de tag XML (X509Certificate, SignatureValue...)
            const der = /^MII/.test(m);   // 0x30 0x82: DER/PKCS#12
            if (m.length >= 200 || der) return '[base64: ' + m.length + ' caracteres]';
            return m;
        });
    }

    // "campo":"valor" dentro de texto (aspas normais ou escapadas): valor de campo sensivel vira [removido]; *GZipB64 vira o tamanho.
    // Campos inofensivos nao sao consumidos (o valor deles pode ser outro JSON serializado, com mais campos sensiveis dentro).
    function mascararJson(t) {
        const re = /\\*"([A-Za-z0-9_]*)\\*"\s*:\s*\\*"/g;
        const fim = /(?:[^"\\]|\\[^"])*\\*"/y;
        let out = '', ult = 0, m;
        while ((m = re.exec(t))) {
            const k = m[1], gz = GZIP_B64.test(k);
            if (!gz && !chaveSensivel(k, '')) continue;
            fim.lastIndex = re.lastIndex;
            const f = fim.exec(t);
            if (!f) continue;
            out += t.slice(ult, m.index) + '"' + k + '":"' + (gz ? marcaGzip(f[0].replace(/\\*"$/, '')) : MARCA) + '"';
            ult = re.lastIndex = fim.lastIndex;
        }
        return out + t.slice(ult);
    }

    function limparTexto(s, limite) {
        let t = String(s);
        // bloco PEM de chave privada (inclusive criptografada ou sem o fim)
        t = t.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, MARCA_PEM);
        // JSON dentro de texto: "dpsXmlGZipB64":"...."  e  "senha":"...."
        // (as aspas podem vir escapadas, \\"campo\\":\\"valor\\", quando o JSON foi embutido numa mensagem e serializado de novo)
        t = mascararJson(t);
        // usuario:senha@host em enderecos
        t = t.replace(/(:\/\/[^\/\s:@]+):[^@\s\/]+@/g, '$1:' + MARCA + '@');
        // senha=abc, password: abc, pwd=abc, ?pfx=... (texto livre, query string, formulario)
        t = t.replace(/(^|[?&;,{(\s])([A-Za-z_][A-Za-z0-9_]*)(\s*[=:]\s*)([^\s&;,"'}\\]+)/g, (m, pre, nome, sep, valor) => chaveSensivel(nome, valor) ? pre + nome + sep + MARCA : m);
        t = blobsBase64(t);
        const max = limite === undefined ? LIMITE_TEXTO : limite;
        if (max > 0 && t.length > max) t = t.slice(0, max) + '…[cortado: ' + (t.length - max) + ' caracteres]';
        return t;
    }

    function limpar(v, limite, prof, vistos) {
        if (v == null) return v;
        const tipo = typeof v;
        if (tipo === 'string') return limparTexto(v, limite);
        if (tipo === 'number' || tipo === 'boolean') return v;
        if (tipo === 'bigint') return String(v);
        if (tipo === 'function' || tipo === 'symbol') return '[' + tipo + ']';
        if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString();
        if (typeof Buffer !== 'undefined' && Buffer.isBuffer && Buffer.isBuffer(v)) return '[binário: ' + v.length + ' bytes]';
        if (typeof ArrayBuffer !== 'undefined' && (v instanceof ArrayBuffer || ArrayBuffer.isView(v))) return '[binário: ' + v.byteLength + ' bytes]';
        if (prof > PROFUNDIDADE_MAX) return '[profundo demais]';
        if (vistos.indexOf(v) >= 0) return '[circular]';
        vistos.push(v);
        try {
            if (v instanceof Error) {
                const e = { name: v.name, message: limparTexto(v.message, limite), code: v.code, stack: limparTexto(v.stack || '', limite) };
                if (v.cause !== undefined) e.cause = limpar(v.cause, limite, prof + 1, vistos);
                return e;
            }
            if (Array.isArray(v)) return v.map(x => limpar(x, limite, prof + 1, vistos));
            const o = {};
            Object.keys(v).forEach(k => {
                const x = v[k];
                if (GZIP_B64.test(k) && typeof x === 'string') o[k] = marcaGzip(x);
                else if (chaveSensivel(k, x)) o[k] = MARCA;
                else o[k] = limpar(x, limite, prof + 1, vistos);
            });
            return o;
        } finally { vistos.pop(); }
    }

    // Devolve uma COPIA limpa (o original nunca e alterado).
    function limparSegredos(valor, opcoes) {
        const limite = opcoes && opcoes.limite !== undefined ? opcoes.limite : LIMITE_TEXTO;
        return limpar(valor, limite, 0, []);
    }

    const api = { limparSegredos, limparTexto, LIMITE_TEXTO };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.DiagCore = api;
})(typeof window !== 'undefined' ? window : null);
