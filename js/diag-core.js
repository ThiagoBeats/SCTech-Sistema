'use strict';
// Nucleo do diagnostico da NFS-e: so a limpeza de segredos (funcao pura, sem DOM, sem rede). Global: DiagCore (navegador) / require (servidor).
// Usado pelo servidor (servidor/diagnostico.js) e pelo navegador (js/nfse-diagnostico.js): TODO registro de diagnostico passa por aqui.
// limparSegredos(valor, { limite }):
//   - chaves de objeto sensiveis (senha, passw*, pwd, pass, secret, segredo, token, passphrase, pfx, p12, privat*, chave_privada,
//     private_key, pem, *_pem, *Pem, key, *_key, *Key) viram "[removido]"; `keyboard`, `chaveAcesso`, `idDps` e a `chave` de 50 digitos ficam;
//   - chaves *GZipB64 (dpsXmlGZipB64, nfseXmlGZipB64...) viram "[gzip+base64: N bytes]";
//   - em textos (varredura linear, depois de cortar no limite): blocos -----BEGIN ... PRIVATE KEY----- somem; nome=valor / "nome":"valor" com nome
//     sensivel (aspas normais ou escapadas, valor entre aspas com espacos, nomes com - ou _, dentro de URLs/query strings) e *GZipB64 viram
//     [removido] / tamanho; scheme://usuario:senha@host mascara tudo entre ":" e o ultimo "@";
//   - blobs: base64/base64url de 200+ caracteres (tambem quebrado em linhas de 60-80 colunas) ou que comece como DER/PKCS#12 ("MII") vira
//     "[base64: N caracteres]"; a UNICA excecao e o conteudo de <X509Certificate>...</X509Certificate> (certificado publico da DPS/NFS-e);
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
        const k = String(nome).replace(/-/g, '_');
        if (PUBLICAS.indexOf(k.toLowerCase()) >= 0) return false;
        if (k === 'chave' && /^\d{50}$/.test(String(valor == null ? '' : valor).trim())) return false;
        return SENSIVEL.test(k) || SENSIVEL_CAMEL.test(k);
    }

    // ---------- limpeza de TEXTO (todas as etapas sao lineares: nada de grupos opcionais aninhados) ----------
    const QUICK = /senha|pass|pwd|secret|segredo|token|pfx|p12|privat|pem|key|gzipb64/i;   // so entra no passo de pares se alguma palavra aparece
    const PAR = /(^|[\s?&;,{("'=:>\[|])([A-Za-z_][A-Za-z0-9_-]{0,60})(["']?)(\s*[=:]\s*)/g;      // nome=  nome:  "nome":  (qualquer coisa antes: URL, outro nome=...)
    const VALOR = /"[^"\n]*"|'[^'\n]*'|[^\s&,;)}\]"']+|["'][^\n]*/y;                         // entre aspas (com espacos) ou ate [&espaco,;)}]"']

    // tira as barras que escapam aspas (\" , \\\" ...) para varrer JSON embutido em mensagens; varredura simples, sem regex
    function semBarrasDeAspas(t) {
        const BARRA = String.fromCharCode(92);
        let i = t.indexOf(BARRA);
        if (i < 0) return t;
        const partes = [];
        let ult = 0;
        while (i >= 0) {
            let j = i; while (j < t.length && t.charCodeAt(j) === 92) j++;
            const c = t.charAt(j);
            if (c === '"' || c === "'") { partes.push(t.slice(ult, i)); ult = j; }
            i = t.indexOf(BARRA, j);
        }
        partes.push(t.slice(ult));
        return partes.join('');
    }

    // senha=abc, "password": "a b", client-secret: x, ?pfx=... : o valor de nome sensivel vira [removido]; *GZipB64 vira o tamanho.
    // Nomes inofensivos nao consomem o valor (pode ser uma URL ou outro JSON com mais campos sensiveis dentro).
    function mascararPares(t) {
        if (!QUICK.test(t)) return t;
        t = semBarrasDeAspas(t);
        let out = '', ult = 0, m;
        PAR.lastIndex = 0;
        while ((m = PAR.exec(t))) {
            const nome = m[2], gz = GZIP_B64.test(nome);
            const ini = PAR.lastIndex;
            if (!gz && !chaveSensivel(nome.replace(/-/g, '_'), '')) { PAR.lastIndex = ini - 1; continue; }   // volta 1: o "=" ou ":" serve de limite para um nome logo depois (dados=senha=1)
            if (t.startsWith(MARCA, ini) || t.startsWith('[gzip+base64', ini)) continue;   // ja mascarado (a limpeza pode rodar duas vezes)
            VALOR.lastIndex = ini;
            const v = VALOR.exec(t);
            if (!v) continue;
            const q = v[0].charAt(0), aspas = (q === '"' || q === "'") ? q : '';
            const bruto = aspas ? v[0].slice(1, v[0].length > 1 && v[0].endsWith(aspas) ? -1 : undefined) : v[0];
            out += t.slice(ult, m.index + m[1].length) + nome + m[3] + m[4] + aspas + (gz ? marcaGzip(bruto) : MARCA) + aspas;
            ult = PAR.lastIndex = VALOR.lastIndex;
        }
        return out + t.slice(ult);
    }

    // scheme://usuario:QUALQUER-COISA@host : tudo entre ":" e o ultimo "@" do endereco some (a senha pode ter "/", "@"...)
    function mascararCredenciais(t) {
        if (t.indexOf('@') < 0) return t;
        // usuario sem "/", ":", "@" nem espaco; a senha vai ate o ULTIMO "@" da linha (ate 200 caracteres): espaco, aspas, "/"...
        return t.replace(/:\/\/([^\/\s:@"'<>]{1,200}):[^\n]{1,200}@/g, (m, usuario) => '://' + usuario + ':' + MARCA + '@');
    }

    // base64 / base64url de 200+ caracteres (ou que comece como DER/PKCS#12: 0x30 0x82 = "MII"), inclusive quebrado em linhas de 60-80 colunas
    function mascararBlobs(t) {
        t = t.replace(/[A-Za-z0-9+/_-]{64,}={0,2}/g, m => (m.length >= 200 || m.indexOf('MII') === 0) ? '[base64: ' + m.length + ' caracteres]' : m);
        return mascararLinhasBase64(t);
    }

    // base64 quebrado em linhas (MIME: 60-80 colunas, CRLF ou LF): junta as linhas seguidas (varredura por linha, custo linear)
    const LINHA_B64 = /^[A-Za-z0-9+/_-]{1,80}={0,2}$/;
    function mascararLinhasBase64(t) {
        if (t.indexOf('\n') < 0) return t;
        const linhas = t.split('\n');
        const limpa = l => (l.charCodeAt(l.length - 1) === 13 ? l.slice(0, -1) : l);
        const cheia = l => { const s = limpa(l); return s.length >= 60 && s.length <= 82 && LINHA_B64.test(s); };
        const saida = [];
        for (let i = 0; i < linhas.length;) {
            if (!cheia(linhas[i])) { saida.push(linhas[i++]); continue; }
            let j = i; while (j < linhas.length && cheia(linhas[j])) j++;
            if (j < linhas.length && LINHA_B64.test(limpa(linhas[j]))) j++;   // a ultima linha (mais curta)
            else if (j - i < 2) { saida.push(linhas[i++]); continue; }          // uma unica linha cheia sem continuacao: nao e bloco
            const bloco = linhas.slice(i, j);
            const n = bloco.reduce((a, l) => a + limpa(l).length, 0);
            if (n >= 200 || bloco[0].indexOf('MII') === 0) {
                const cr = linhas[j - 1].charCodeAt(linhas[j - 1].length - 1) === 13 ? String.fromCharCode(13) : '';
                saida.push('[base64: ' + n + ' caracteres]' + cr);
            } else for (const l of bloco) saida.push(l);
            i = j;
        }
        return saida.join('\n');
    }

    // O certificado X509 publico (dentro da DPS/NFS-e assinada) e a UNICA excecao dos blobs: sai do texto durante a limpeza e volta no fim.
    function guardarX509(t, guardados) {
        const ABRE = '<X509Certificate>', FECHA = '</X509Certificate>';
        let out = '', i = 0;
        for (;;) {
            const a = t.indexOf(ABRE, i); if (a < 0) break;
            const ini = a + ABRE.length;
            const b = t.indexOf(FECHA, ini); if (b < 0) break;
            const conteudo = t.slice(ini, b);
            if (!/^\s*[A-Za-z0-9+\/\s]{100,}={0,2}\s*$/.test(conteudo)) { out += t.slice(i, b); i = b; continue; }   // nao e base64 de certificado: passa pela limpeza normal
            guardados.push(conteudo);
            out += t.slice(i, ini) + '\u0000' + (guardados.length - 1) + '\u0000';
            i = b;
        }
        return i === 0 ? t : out + t.slice(i);
    }

    function limparTexto(s, limite) {
        let t = String(s);
        const max = limite === undefined ? LIMITE_TEXTO : limite;
        const total = t.length;
        if (max > 0 && total > max) t = t.slice(0, max);   // corta ANTES de qualquer regex: o custo nunca passa do limite
        const x509 = [];
        t = guardarX509(t, x509);
        // bloco PEM de chave privada (inclusive criptografada ou sem o fim)
        t = t.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, MARCA_PEM);
        t = mascararPares(t);
        t = mascararCredenciais(t);
        t = mascararBlobs(t);
        if (x509.length) t = t.replace(/\u0000(\d+)\u0000/g, (m, i) => (x509[i] !== undefined ? x509[i] : m));
        if (max > 0 && total > max) t += '…[cortado: ' + (total - max) + ' caracteres]';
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
