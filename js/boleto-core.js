'use strict';
// Nucleo de leitura de boletos e guias de imposto a partir do TEXTO do documento (camada de texto do PDF
// ou saida de OCR). So funcoes puras — sem DOM, sem db, sem rede. Global: BoletoCore.
// Ideia central: ler pelos ROTULOS ("Beneficiario", "Vencimento", "Valor total"...), com casamento
// tolerante (sem acento, maiusculas, espacos extras, valor na mesma linha ou nas proximas 1-3 linhas).
(function (raiz) {

    const soDigitos = s => String(s == null ? '' : s).replace(/\D/g, '');

    // ---------- CPF / CNPJ ----------
    function validarCPF(v) {
        const d = soDigitos(v);
        if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
        const dv = n => {
            let soma = 0;
            for (let i = 0; i < n; i++) soma += parseInt(d[i], 10) * (n + 1 - i);
            const r = (soma * 10) % 11;
            return r === 10 ? 0 : r;
        };
        return dv(9) === parseInt(d[9], 10) && dv(10) === parseInt(d[10], 10);
    }
    function validarCNPJ(v) {
        const d = soDigitos(v);
        if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
        const calc = base => {
            let pos = base.length - 7, soma = 0;
            for (let i = 0; i < base.length; i++) { soma += parseInt(base[i], 10) * pos--; if (pos < 2) pos = 9; }
            const r = soma % 11;
            return r < 2 ? 0 : 11 - r;
        };
        const d1 = calc(d.slice(0, 12));
        const d2 = calc(d.slice(0, 12) + d1);
        return d === d.slice(0, 12) + d1 + d2;
    }
    const docValido = d => validarCNPJ(d) || validarCPF(d);

    // ---------- linha digitavel / codigo de barras ----------
    function mod10(dig) {
        let soma = 0, peso = 2;
        for (let i = dig.length - 1; i >= 0; i--) {
            let p = parseInt(dig[i], 10) * peso;
            if (p > 9) p -= 9;
            soma += p; peso = peso === 2 ? 1 : 2;
        }
        const r = soma % 10;
        return r === 0 ? 0 : 10 - r;
    }
    function mod11(dig, geral) {
        let soma = 0, peso = 2;
        for (let i = dig.length - 1; i >= 0; i--) { soma += parseInt(dig[i], 10) * peso; peso = peso === 9 ? 2 : peso + 1; }
        const dv = 11 - (soma % 11);
        if (geral) return (dv === 0 || dv === 10 || dv === 11) ? 1 : dv;
        return dv >= 10 ? 0 : dv;
    }
    const DIA = 86400000;
    // Fator de vencimento (FEBRABAN). Base antiga: 07/10/1997 (fator 1000 = 03/07/2000). Desde 22/02/2025 o fator
    // recomeca em 1000 (base 22/02/2025). Fator < 1000 e invalido; 0 = sem vencimento. Dois ciclos podem dar a
    // mesma data-fator: escolhe o que cai na janela de -3 a +6 anos de hoje; fora dela, boleto vencido (ciclo
    // antigo, no passado) tem preferencia sobre uma data no futuro distante.
    function fatorParaData(fator, hoje) {
        if (!fator || fator < 1000) return null;
        const ref = (hoje instanceof Date ? hoje : new Date()).getTime();
        const antiga = new Date(Date.UTC(1997, 9, 7) + fator * DIA);
        const nova = new Date(Date.UTC(2025, 1, 22) + (fator - 1000) * DIA);
        const ok = dt => { const a = (dt.getTime() - ref) / (365 * DIA); return a > -3 && a < 6; };
        const esc = ok(nova) ? nova : ok(antiga) ? antiga : (antiga.getTime() < ref ? antiga : nova);
        return esc.toISOString().slice(0, 10);
    }
    function decodificarLinha(raw, hoje) {
        const d = soDigitos(raw);
        if (d.length === 47) {
            const c1 = d.slice(0, 9), c2 = d.slice(10, 20), c3 = d.slice(21, 31);
            if (mod10(c1) !== +d[9] || mod10(c2) !== +d[20] || mod10(c3) !== +d[31]) return null;
            const fator = d.slice(33, 37), valor = d.slice(37, 47);
            const barras43 = d.slice(0, 4) + fator + valor + c1.slice(4) + c2 + c3;
            if (mod11(barras43, true) !== +d[32]) return null;
            return { tipo: 'boleto', linha: d, banco: d.slice(0, 3), valor: parseInt(valor, 10) / 100 || null, vencimento: fatorParaData(parseInt(fator, 10), hoje) };
        }
        if (d.length === 48 && d[0] === '8') {
            const blocos = [d.slice(0, 12), d.slice(12, 24), d.slice(24, 36), d.slice(36, 48)];
            const ind = d[2];
            const f = (ind === '6' || ind === '7') ? mod10 : (b => mod11(b, false));
            let barras = '';
            for (const b of blocos) { if (f(b.slice(0, 11)) !== +b[11]) return null; barras += b.slice(0, 11); }
            const efetivo = ind === '6' || ind === '8';
            const v = parseInt(barras.slice(4, 15), 10) / 100;
            return { tipo: 'convenio', linha: d, segmento: d[1], valor: efetivo && v > 0 ? v : null };
        }
        return null;
    }
    const SEGMENTOS = { '1': 'Prefeitura', '2': 'Saneamento', '3': 'Energia e gás', '4': 'Telecomunicações', '5': 'Órgão governamental', '6': 'Empresa/carnê', '7': 'Multa de trânsito', '9': 'Outros' };

    function acharLinhaDigitavel(texto, hoje) {
        // formato impresso (47) com pontos/espacos, e corrida (47/48) com espacos entre digitos
        const cands = texto.match(/\d[\d.\s]{35,200}\d/g) || [];
        for (const c of cands) {
            const d = soDigitos(c);
            if (d.length === 47 || d.length === 48) { const r = decodificarLinha(d, hoje); if (r) return r; }
            if (d.length >= 47) {
                // numeros colados no mesmo trecho: tenta janelas de 47/48 digitos
                for (const n of [47, 48]) for (let i = 0; i + n <= d.length; i++) { const r = decodificarLinha(d.slice(i, i + n), hoje); if (r) return r; }
            }
        }
        // convenio impresso em 4 blocos "NNNNNNNNNNN-D"
        const blocos = texto.match(/\d{11}\s*-\s*\d(?:\s+\d{11}\s*-\s*\d){3}/);
        if (blocos) { const r = decodificarLinha(blocos[0], hoje); if (r) return r; }
        return null;
    }

    // ---------- texto ----------
    // pdf.js/OCR as vezes poe espaco entre cada digito e em volta de . , / ("1 8 / 1 2 / 2 0 2 6").
    // So mexe em cadeias com formato de numero (data, valor, CPF/CNPJ); "Item 1 2 3" fica como esta.
    function compactar(s) {
        const um = /(?<!\d)(\d)[ \t]+(?=\d(?!\d))/g;
        return s.replace(/(?<![\w.,\/-])\d+(?:[ \t]*[.,\/-][ \t]*\d+|[ \t]+\d+)+/g, ch => {
            if (/[.,\/-]/.test(ch)) return ch.replace(/(\d)\s*([.,\/-])\s*(?=\d)/g, '$1$2').replace(um, '$1').replace(um, '$1');
            const grupos = ch.split(/[ \t]+/);
            return grupos.length >= 4 && grupos.every(g => g.length === 1) ? grupos.join('') : ch;
        });
    }
    // Mesma extensao do original, sem acento e em minusculas (para casar rotulos).
    function semAcento(s) {
        let o = '';
        for (const ch of s) { const m = ch.normalize('NFD').charAt(0).toLowerCase(); o += m.length === 1 ? m : ch; }
        return o;
    }
    const MESES = { jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12 };
    const iso = (a, m, d) => {
        a = +a; m = +m; d = +d;
        if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && a >= 1990 && a <= 2100)) return null;
        const dt = new Date(Date.UTC(a, m - 1, d));
        if (dt.getUTCMonth() !== m - 1) return null;
        return dt.toISOString().slice(0, 10);
    };
    const reData = /(\d{2})\s*[\/.\-]\s*(\d{2})\s*[\/.\-]\s*(\d{4})/;
    const reDinheiro = /(\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2})(?!\d)/;
    const parseValor = s => { const m = reDinheiro.exec(s); if (!m) return null; const v = parseFloat(m[1].replace(/\./g, '').replace(',', '.')); return v > 0 ? v : null; };
    const parseData = s => { const m = reData.exec(s); return m ? iso(m[3], m[2], m[1]) : null; };
    function parseCompetencia(s) {
        const dd = reData.exec(s);
        if (dd && iso(dd[3], dd[2], dd[1])) return dd[3] + '-' + dd[2];
        const mm = /(?<!\d)(\d{2})\s*[\/.\-]\s*(\d{4})(?!\d)/.exec(s);
        if (mm && +mm[1] >= 1 && +mm[1] <= 12) return mm[2] + '-' + mm[1];
        const nm = /(?<![a-z])(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-z]*\.?\s*(?:\/|de|-)?\s*(\d{4})/.exec(semAcento(s));
        if (nm) return nm[2] + '-' + String(MESES[nm[1]]).padStart(2, '0');
        return null;
    }
    function parseNumero(s) {
        const m = /^[\s:#.\-]*([A-Za-z0-9][A-Za-z0-9.\/\-]*\d[A-Za-z0-9.\/\-]*|\d)/.exec(s);
        if (!m) return null;
        const v = m[1].replace(/[.\-\/]+$/, '');
        return soDigitos(v).length >= 1 && !/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(v) ? v : null;
    }

    // Procura um rotulo e devolve o valor lido por `parse`: primeiro no resto da mesma linha; depois nas
    // proximas `max` linhas, desde que a linha COMECE pelo valor (evita pegar o valor de outro campo).
    function porRotulo(ctx, rotulos, parse, opts) {
        const max = (opts && opts.max) || 2;
        const nLin = Math.min(ctx.n.length, 6000);
        for (const re of rotulos) {
            const g = new RegExp(re.source, 'g');
            for (let i = 0; i < nLin; i++) {
                g.lastIndex = 0;
                let m, achados = 0;
                while ((m = g.exec(ctx.n[i])) && achados++ < 20) {
                    const antes = ctx.n[i].slice(Math.max(0, m.index - 12), m.index);
                    if (/(apos|ate|antes d)\w*\s+(o|a|do|da)?\s*$/.test(antes)) continue;
                    const fim = m.index + m[0].length;
                    const mesma = parse(ctx.l[i].slice(fim));
                    if (mesma) return mesma;
                    for (let k = 1; k <= max && i + k < ctx.l.length; k++) {
                        const prox = ctx.l[i + k];
                        if (!prox.trim()) continue;
                        if (!(opts && opts.letras ? /^\s*[:\-]?\s*(?:r\$\s*)?[\dA-Za-z]/i : /^\s*[:\-]?\s*(?:r\$\s*)?\d/i).test(prox)) break;
                        const r = parse(prox);
                        if (r) return r;
                    }
                }
            }
        }
        return null;
    }

    // ---------- tipo de documento ----------
    // Guia so com cabecalho forte do proprio titulo — nunca palavra solta (Sefaz, ISS, DAM, GPS...),
    // que aparece em DANFE, NFS-e e ate no nome de fornecedores.
    function detectarTipo(n) {
        if (/documento de arrecadacao de receitas federais/.test(n)) return 'darf';
        if (/documento de arrecadacao do simples nacional|\bpgdas(?:-d)?\b/.test(n)) return 'das';
        if (/guia da previdencia social/.test(n)) return 'gps';
        if (/guia nacional de recolhimento de tributos estaduais/.test(n)) return 'gnre';
        if (/\bfgts digital\b|guia de recolhimento do fgts|guia de recolhimento rescisorio do fgts/.test(n)) return 'fgts';
        if (/documento de arrecadacao (?:de receitas )?estadual|\bdare?\b[^\n]{0,30}documento de arrecadacao|documento de arrecadacao[^\n]{0,30}\bdare?\b/.test(n)) return 'dae';
        if (/documento de arrecadacao municipal|guia de recolhimento do iss/.test(n)) return 'dam';
        return null;
    }
    // DANFE / NF-e em PDF: nunca e boleto nem guia (segue o caminho da nota: chave + emitente).
    function ehDanfe(n, texto) {
        if (/\bdanfe\b|documento auxiliar da nota fiscal/.test(n)) return true;
        for (const c of (texto.match(/\d[\d.\s]{40,180}\d/g) || [])) if (soDigitos(c).length === 44) return true;
        return false;
    }

    const UFS = {
        'acre': 'AC', 'alagoas': 'AL', 'amapa': 'AP', 'amazonas': 'AM', 'bahia': 'BA', 'ceara': 'CE', 'distrito federal': 'DF', 'espirito santo': 'ES', 'goias': 'GO',
        'maranhao': 'MA', 'mato grosso do sul': 'MS', 'mato grosso': 'MT', 'minas gerais': 'MG', 'para': 'PA', 'paraiba': 'PB', 'parana': 'PR', 'pernambuco': 'PE',
        'piaui': 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', 'rondonia': 'RO', 'roraima': 'RR', 'santa catarina': 'SC',
        'sao paulo': 'SP', 'sergipe': 'SE', 'tocantins': 'TO'
    };
    const SIGLAS = new Set(Object.values(UFS));
    function acharUF(texto, n) {
        let m = /estado d[eoa]s?\s+([a-z ]+?)(?=\s{2,}|\n|\s+(?:secretaria|documento|guia|cnpj|dare?|dae|gnre)\b|[,.\-/|]|$)/.exec(n);
        if (m && UFS[m[1].trim()]) return UFS[m[1].trim()];
        m = /\buf\b\s*[:\-]?\s*([A-Za-z]{2})\b/.exec(texto);
        if (m && SIGLAS.has(m[1].toUpperCase())) return m[1].toUpperCase();
        m = /\bsefaz\s*[-\/ ]\s*([A-Za-z]{2})\b/i.exec(texto);
        if (m && SIGLAS.has(m[1].toUpperCase())) return m[1].toUpperCase();
        m = /secretaria (?:de estado )?(?:da|de) fazenda (?:do|de|da)\s+(?:estado\s+d[eoa]s?\s+)?([a-z ]+?)(?=\s{2,}|\n|[,.\-/|]|$)/.exec(n);
        if (m && UFS[m[1].trim()]) return UFS[m[1].trim()];
        return null;
    }
    function titulo(s) {
        return s.toLowerCase().replace(/(^|\s)([a-zà-ÿ])/g, (x, a, c) => a + c.toUpperCase()).replace(/\s(da|de|do|das|dos)(?=\s)/gi, t => t.toLowerCase());
    }
    function acharCidade(texto, n) {
        const m = /prefeitura (?:municipal )?d[eoa]s?\s+/.exec(n);
        if (!m) return null;
        let resto = texto.slice(m.index + m[0].length).split('\n')[0];
        const cut = semAcento(resto).search(/\s{2,}|\s+(?:secretaria|documento|dam|iss|cnpj|guia|nota|municipal|de arrecadacao)\b|[,|\/\-–:(]/);
        if (cut >= 0) resto = resto.slice(0, cut);
        resto = resto.trim().split(/\s+/).slice(0, 4).join(' ');
        return resto ? titulo(resto) : null;
    }

    // ---------- beneficiario de boleto ----------
    const reStop = /(?<![a-z])(?:agencia|codigo d[oa] (?:beneficiario|cedente)|nosso numero|pagador|sacado|sacador|vencimento|data d[eo]|valor|local de pagamento|uso do banco|carteira|especie|n[ºo°.]{0,2}\s*(?:d[oe]\s+)?documento|numero d[oe] documento|beneficiario final|aceite|instrucoes|autenticacao)(?![a-z])/;
    const reDocLabel = /(?:cnpj|cpf)(?:\s*\/\s*(?:cnpj|cpf))?/;
    const reCnpjG = /(?<!\d)\d{2}[.\s]*\d{3}[.\s]*\d{3}[\/\s]*\d{4}[-\s]*\d{2}(?!\d)/g;
    const reCpfG = /(?<!\d)\d{3}[.\s]*\d{3}[.\s]*\d{3}[-\s]*\d{2}(?!\d)/g;

    function docsEm(texto) {
        const out = [];
        for (const re of [reCnpjG, reCpfG]) {
            const g = new RegExp(re.source, 'g'); let m;
            while ((m = g.exec(texto))) { const d = soDigitos(m[0]); if (docValido(d)) out.push({ doc: d, i: m.index, len: m[0].length }); }
        }
        return out.sort((a, b) => a.i - b.i);
    }
    function limparNome(s) {
        s = s.replace(/[\s:;|\-–—\/]+$/g, '').replace(/^[\s:;|\-–—\/.]+/g, '').replace(/\s{2,}/g, ' ').trim();
        if (!/[A-Za-zÀ-ÿ]{2}/.test(s) || /^\d[\d\s.\/-]*$/.test(s)) return null;
        return s.length > 80 ? s.slice(0, 80).trim() : s;
    }
    // `texto`: trecho logo apos o rotulo (resto da linha + proximas linhas). Devolve { nome, doc }.
    function nomeEDoc(trecho, empresaDoc) {
        const nt = semAcento(trecho);
        const docs = docsEm(trecho);
        const proprio = docs.some(d => d.doc === empresaDoc);
        if (proprio) return { proprio: true };
        const doc = docs.length ? docs[0] : null;
        // nome: ate o primeiro rotulo de documento/parada
        let corte = nt.search(new RegExp(reDocLabel.source + '|' + reStop.source));
        const iDoc = doc ? doc.i : -1;
        if (corte < 0 || (iDoc >= 0 && iDoc < corte)) corte = iDoc >= 0 ? iDoc : (corte < 0 ? trecho.length : corte);
        let nome = limparNome(trecho.slice(0, corte).replace(/\n/g, ' '));
        if (!nome && doc) {
            let resto = trecho.slice(doc.i + doc.len).replace(/\n/g, ' ');
            const c2 = semAcento(resto).search(reStop);
            if (c2 >= 0) resto = resto.slice(0, c2);
            nome = limparNome(resto.replace(new RegExp(reDocLabel.source, 'gi'), ' '));
        }
        return { nome, doc: doc ? doc.doc : null };
    }
    function beneficiarioPorRotulo(ctx, empresaDoc) {
        // Com "Beneficiario final" no documento, ele e o fornecedor (o outro costuma ser intermediario).
        return beneficiarioComRotulo(ctx, empresaDoc, /beneficiario\s+final(?![a-z])/g)
            || beneficiarioComRotulo(ctx, empresaDoc, /(?:beneficiario(?!\s+final)|cedente|favorecido)(?![a-z])/g);
    }
    function beneficiarioComRotulo(ctx, empresaDoc, reRot) {
        for (let i = 0; i < Math.min(ctx.n.length, 6000); i++) {
            reRot.lastIndex = 0; let m;
            while ((m = reRot.exec(ctx.n[i]))) {
                const antes = ctx.n[i].slice(Math.max(0, m.index - 22), m.index);
                if (/responsabilidade\s+d[oe]\s+$/.test(antes) || /(codigo|agencia)\s*(\/|d[oe])?\s*(d[oe]\s*)?$/.test(antes) || /sacador\s*\/?\s*(avalista)?\s*$/.test(antes)) continue;
                let trecho = ctx.l[i].slice(m.index + m[0].length);
                for (let k = 1; k <= 3 && i + k < ctx.l.length; k++) {
                    const ln = ctx.n[i + k].trim();
                    if (!ln) continue;
                    if (reStop.test(ln.slice(0, 22)) && !new RegExp('^' + reDocLabel.source).test(ln)) break;
                    trecho += '\n' + ctx.l[i + k];
                }
                const iStop = semAcento(trecho).search(reStop);
                if (iStop > 0) trecho = trecho.slice(0, iStop);
                const r = nomeEDoc(trecho, empresaDoc);
                if (r.proprio) continue;
                if (r.nome || r.doc) return { nome: r.nome || null, doc: r.doc || null };
            }
        }
        return null;
    }

    // ---------- orgaos das guias ----------
    const ORGAO = {
        darf: 'Receita Federal (DARF)',
        das: 'Simples Nacional (DAS)',
        gps: 'INSS - Previdência Social (GPS)',
        fgts: 'FGTS - Caixa Econômica Federal'
    };
    function orgaoDaGuia(tipo, ctx, texto, n) {
        if (ORGAO[tipo]) return ORGAO[tipo];
        if (tipo === 'dam') { const c = acharCidade(texto, n); return c ? 'Prefeitura de ' + c : 'Prefeitura Municipal'; }
        const uf = acharUF(texto, n);
        return uf ? 'Secretaria da Fazenda ' + uf : 'Secretaria da Fazenda';
    }
    // CNPJ do orgao so quando vem junto do nome dele (mesma linha) — o CNPJ do contribuinte nunca entra.
    function docDoOrgao(ctx, empresaDoc) {
        const reOrg = /receita federal|secretaria (?:de estado )?da fazenda|\bsefaz\b|prefeitura|caixa economica|previdencia social|ministerio da fazenda/;
        for (let i = 0; i < ctx.n.length; i++) {
            const m = reOrg.exec(ctx.n[i]);
            if (!m) continue;
            const alvo = ctx.l[i].slice(m.index) + (/^\s*(cnpj)/.test(ctx.n[i + 1] || '') ? ' ' + ctx.l[i + 1] : '');
            const d = docsEm(alvo).find(x => x.doc !== empresaDoc && x.doc.length === 14);
            if (d && /cnpj/.test(semAcento(alvo.slice(Math.max(0, d.i - 12), d.i)))) return d.doc;
        }
        return null;
    }

    // ---------- rotulos ----------
    const R = {
        vencimento: [/data de vencimento/, /pagar ate/, /pagavel ate/, /vencimento/],
        valorBoleto: [/valor do documento/, /\(=\)\s*valor cobrado/, /valor cobrado/],
        valorGuia: [/valor total do documento/, /valor total a recolher/, /total a recolher/, /valor total/, /valor a recolher/, /valor do documento/, /\(=\)\s*valor (?:cobrado|arrecadado)/, /valor cobrado/, /valor arrecadado/, /(?<![a-z])total(?![a-z])/],
        numero: [/n[ºo°.]{0,2}\s*do documento/, /numero do documento/, /numero de referencia/, /numero do das/, /numero da guia/, /n[ºo°.]{0,2}\s*de referencia/],
        nossoNumero: [/nosso numero/],
        competencia: [/periodo de apuracao/, /periodo de referencia/, /mes\s*\/\s*ano de referencia/, /competencia/, /mes de referencia/, /referencia/]
    };

    const conf = (v, alta) => v == null ? null : (alta ? 'alta' : 'media');

    function ler(texto, opts) {
        opts = opts || {};
        const hoje = opts.hoje instanceof Date ? opts.hoje : new Date();
        const empresaDoc = soDigitos(opts.cnpjEmpresa);
        const bruto = String(texto == null ? '' : texto).slice(0, 400000).normalize('NFC').replace(/ /g, ' ');
        const vazio = { tipo: null, linhaDigitavel: null, valor: null, vencimento: null, numeroDocumento: null, beneficiario: { nome: null, doc: null }, competencia: null, confianca: { valor: null, vencimento: null, beneficiario: null } };
        if (bruto.replace(/\s/g, '').length < 10) return vazio;

        const l = bruto.split(/\r?\n/).map(compactar);
        const n = l.map(semAcento);
        const ctx = { l, n };
        const nTudo = n.join('\n');

        const cod = acharLinhaDigitavel(bruto, hoje);
        // Linha digitavel valida (47/48) manda: boleto/guia mesmo citando DANFE. So sem ela vale a deteccao de DANFE.
        if (!cod && ehDanfe(nTudo, bruto)) return vazio;
        // Boleto bancario valido (47 digitos) e sempre boleto; guia so em arrecadacao (48) ou sem linha bancaria.
        const guia = cod && cod.tipo === 'boleto' ? null : detectarTipo(nTudo);
        let tipo = guia || (cod ? cod.tipo : null);
        if (!tipo && /beneficiario|cedente/.test(nTudo) && /pagador|sacado/.test(nTudo)) tipo = 'boleto';

        const r = JSON.parse(JSON.stringify(vazio));
        r.tipo = tipo;
        if (cod) r.linhaDigitavel = cod.linha;
        if (!tipo && !cod) return r;

        const ehGuia = !!guia;
        // valor
        const vLabel = () => porRotulo(ctx, ehGuia ? R.valorGuia : R.valorBoleto, parseValor);
        if (ehGuia) {
            const v = vLabel();
            if (v != null) { r.valor = v; r.confianca.valor = 'alta'; }
            else if (cod && cod.valor) { r.valor = cod.valor; r.confianca.valor = 'media'; }
        } else {
            if (cod && cod.valor) { r.valor = cod.valor; r.confianca.valor = 'alta'; }
            else { const v = vLabel(); if (v != null) { r.valor = v; r.confianca.valor = 'media'; } }
        }
        // vencimento
        const vc = porRotulo(ctx, tipo === 'das' ? [/pagar ate/].concat(R.vencimento) : R.vencimento, parseData);
        if (vc) { r.vencimento = vc; r.confianca.vencimento = 'alta'; }
        else if (cod && cod.vencimento) { r.vencimento = cod.vencimento; r.confianca.vencimento = 'media'; }
        // numero
        const nd = porRotulo(ctx, R.numero, parseNumero, { max: 2, letras: true }) || (ehGuia ? null : porRotulo(ctx, R.nossoNumero, parseNumero, { max: 2, letras: true }));
        if (nd) r.numeroDocumento = nd;

        if (ehGuia) {
            r.beneficiario.nome = orgaoDaGuia(tipo, ctx, bruto, nTudo);
            r.beneficiario.doc = docDoOrgao(ctx, empresaDoc);
            r.confianca.beneficiario = 'alta';
            const comp = porRotulo(ctx, R.competencia, parseCompetencia, { letras: true });
            if (comp) r.competencia = comp;
        } else {
            const b = beneficiarioPorRotulo(ctx, empresaDoc);
            if (b) {
                r.beneficiario = { nome: b.nome, doc: b.doc };
                r.confianca.beneficiario = b.nome && b.doc ? 'alta' : 'media';
            }
            if (cod && cod.tipo === 'convenio') r.orgao = SEGMENTOS[cod.segmento] || null;
        }
        return r;
    }

    const api = { ler, compactar, validarCPF, validarCNPJ, decodificarLinha, fatorParaData, semAcento };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.BoletoCore = api;

})(typeof window !== 'undefined' ? window : null);
