'use strict';
// CNPJ alfanumerico (Receita Federal, vigente a partir de julho/2026): 8 de raiz + 4 de ordem em [0-9A-Z], 2 digitos verificadores numericos.
// DV por modulo 11, pesos 2..9 da direita para a esquerda; valor do caractere = codigo ASCII - 48 (numeros seguem iguais ao algoritmo antigo).
// Fonte: RFB/Serpro, "Calculo dos digitos verificadores de CNPJ alfanumerico" (05/11/2024), gov.br/receitafederal (documentos tecnicos do CNPJ), e seus vetores oficiais. So funcoes puras — sem DOM, sem db, sem rede.
// Spec: docs/superpowers/specs/2026-12-22-cnpj-alfanumerico-design.md.
(function (raiz) {

    const maiuscula = v => String(v == null ? '' : v).replace(/[a-z]/g, c => c.toUpperCase()); // so ASCII: ß, ı, ﬁ nao viram letras validas
    const normalizar = v => maiuscula(v).replace(/[.\/\-\s]/g, '');
    const MSG_INVALIDO = 'CNPJ inválido — confira os caracteres.';   // a mesma frase em toda tela

    const PESOS = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    function calc(s, pesos) {
        let soma = 0;
        for (let i = 0; i < s.length; i++) soma += (s.charCodeAt(i) - 48) * pesos[i];
        const r = soma % 11;
        return r < 2 ? 0 : 11 - r;
    }
    function dv(base12) {
        if (typeof base12 !== 'string' || !/^[0-9A-Z]{12}$/.test(base12)) return null;
        const d1 = calc(base12, PESOS.slice(1));
        const d2 = calc(base12 + d1, PESOS);
        return String(d1) + String(d2);
    }

    function valido(v) {
        const n = normalizar(v);
        if (!/^[0-9A-Z]{12}\d{2}$/.test(n)) return false;
        if (/^(.)\1{13}$/.test(n)) return false;
        return dv(n.slice(0, 12)) === n.slice(12);
    }

    // 2.3.3.4.2 -> AA.AAA.AAA/AAAA-DD, progressiva
    function aplicar(s) {
        const g = [s.slice(0, 2), s.slice(2, 5), s.slice(5, 8), s.slice(8, 12), s.slice(12, 14)];
        let o = g[0];
        if (g[1]) o += '.' + g[1];
        if (g[2]) o += '.' + g[2];
        if (g[3]) o += '/' + g[3];
        if (g[4]) o += '-' + g[4];
        return o;
    }
    function mascaraParcial(v) {
        const src = maiuscula(v).replace(/[^0-9A-Z]/g, '');
        let s = '';
        for (const c of src) {
            if (s.length >= 14) break;
            if (s.length >= 12 && !/\d/.test(c)) continue;
            s += c;
        }
        return aplicar(s);
    }
    function mascara(v) {
        const n = normalizar(v);
        return n.length === 14 ? aplicar(n) : mascaraParcial(v);
    }

    function tipoDoc(v) {
        const n = normalizar(v);
        if (/^\d{11}$/.test(n)) return 'cpf';
        if (!/\d/.test(n)) return '';   // sem nenhum digito nao e documento (CNPJ alfa sempre termina em 2 DV numericos): "N/A" nao e CNPJ
        if (n.length === 14 || /[A-Z]/.test(n)) return 'cnpj';
        return '';
    }
    function mascaraDoc(v) {
        const n = maiuscula(v).replace(/[^0-9A-Z]/g, '');
        if (/^\d{0,11}$/.test(n)) {
            const g = [n.slice(0, 3), n.slice(3, 6), n.slice(6, 9), n.slice(9, 11)];
            let o = g[0];
            if (g[1]) o += '.' + g[1];
            if (g[2]) o += '.' + g[2];
            if (g[3]) o += '-' + g[3];
            return o;
        }
        return mascaraParcial(v);
    }

    const igual = (a, b) => { const x = normalizar(a); return x !== '' && x === normalizar(b); };
    function mesmaRaiz(a, b) {
        const x = normalizar(a), y = normalizar(b);
        return x.length >= 8 && y.length >= 8 && x.slice(0, 8) === y.slice(0, 8);
    }
    function confere(a, b) {
        const x = normalizar(a), y = normalizar(b);
        if (x === '' || y === '') return null;
        return x === y;
    }

    const RE_CHAVE = /^\d{6}[0-9A-Z]{12}\d{26}$/;
    // Tira so separadores (espaco . - / ") e o prefixo Id=/NFe; qualquer outro caractere fica e faz RE_CHAVE recusar.
    const normalizarChave = v => maiuscula(v).replace(/^\s*(ID\s*=\s*)?"?\s*NFE/, '').replace(/[\s.\-\/"]/g, '');

    // DV da chave de acesso: mod 11, pesos 2..9 da direita para a esquerda, valor = ASCII - 48 (NT Conjunta DFe 2025.001, "Calculo do DV da Chave de Acesso").
    function dvChave(c43) {
        let soma = 0, peso = 2;
        for (let i = c43.length - 1; i >= 0; i--) { soma += (c43.charCodeAt(i) - 48) * peso; peso = peso === 9 ? 2 : peso + 1; }
        const r = soma % 11;
        return r < 2 ? 0 : 11 - r;
    }
    // Chave de acesso (44 posicoes, numerica ou com letras no CNPJ) -> chave normalizada, ou '' se nao for. Chave so de numeros: so o formato (como sempre);
    // com letras tambem exige o DV certo.
    function chaveValida(v) {
        const n = normalizarChave(v);
        if (!RE_CHAVE.test(n)) return '';
        if (/[A-Z]/.test(n) && String(dvChave(n.slice(0, 43))) !== n[43]) return '';
        return n;
    }
    // Chave impressa no texto de um DANFE (PDF/OCR). Primeiro a so de numeros, como sempre (44 digitos entre separadores); senao a com letras, que so
    // vale impressa em grupos separados por espaco (nunca uma palavra solta de 44 caracteres), com formato e DV certos.
    function chaveNoTexto(texto) {
        const s = String(texto == null ? '' : texto);
        for (const cand of (s.match(/\d[\d.\s]{40,180}\d/g) || [])) {
            const d = cand.replace(/\D/g, '');
            if (d.length === 44) return d;
        }
        const tok = maiuscula(s.slice(0, 400000)).split(/\s+/);
        for (let i = 0; i < tok.length; i++) {
            let acc = '', j = i;
            while (j < tok.length && /^[0-9A-Z.]+$/.test(tok[j])) {
                acc += tok[j].replace(/\./g, ''); j++;
                if (acc.length >= 44) break;
            }
            if (acc.length === 44 && j - i >= 2 && /[A-Z]/.test(acc)) { const k = chaveValida(acc); if (k) return k; }
        }
        return '';
    }

    const api = { MSG_INVALIDO, chaveValida, chaveNoTexto, normalizar, dv, valido, mascara, mascaraParcial, tipoDoc, mascaraDoc, igual, mesmaRaiz, confere, RE_CHAVE, normalizarChave };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.CnpjCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
