'use strict';
// Nucleo do diagnostico da NFS-e: so a limpeza de segredos (funcao pura, sem DOM, sem rede). Global: DiagCore (navegador) / require (servidor).
// Usado pelo servidor (servidor/diagnostico.js) e pelo navegador (js/nfse-diagnostico.js): TODO registro de diagnostico passa por aqui.
// limparSegredos(valor, { limite }):
//   - chaves de objeto cujo nome casa /senha|passphrase|pfx|privat|chave_?privada|pem|key/i viram "[removido]"
//     (exceto idDps, chaveAcesso e "chave" com os 50 digitos da chave de acesso, que sao publicos);
//   - chaves *GZipB64 (dpsXmlGZipB64, nfseXmlGZipB64...) viram "[gzip+base64: N bytes]";
//   - em textos: blocos -----BEGIN ... PRIVATE KEY----- somem; "campo":"valor" JSON com nome sensivel e *GZipB64 sao tratados igual;
//   - textos maiores que `limite` (padrao 20 000; 0 = sem corte) sao cortados com "...[cortado: N caracteres]" (N = quanto foi cortado).
(function (raiz) {

    const LIMITE_TEXTO = 20000;
    const SENSIVEL = /senha|passphrase|pfx|privat|chave_?privada|pem|key/i;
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
        return SENSIVEL.test(k);
    }

    function limparTexto(s, limite) {
        let t = String(s);
        // bloco PEM de chave privada (inclusive criptografada ou sem o fim)
        t = t.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, MARCA_PEM);
        // JSON dentro de texto: "dpsXmlGZipB64":"...."  e  "senha":"...."
        t = t.replace(/"([A-Za-z0-9_]*GZipB64)"\s*:\s*"([^"]*)"/gi, (m, k, v) => '"' + k + '":"' + marcaGzip(v) + '"');
        t = t.replace(/"([A-Za-z0-9_]*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g, (m, k) => (chaveSensivel(k, '') && !GZIP_B64.test(k)) ? '"' + k + '":"' + MARCA + '"' : m);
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
                return { name: v.name, message: limparTexto(v.message, limite), code: v.code, stack: limparTexto(v.stack || '', limite) };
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
