'use strict';
// Nucleo do DANFE (parte 4, etapa 2): le o nfeProc (NF-e autorizada) guardado na nota e monta o DANFE retrato A4 (MOC, Anexo II).
// So funcoes puras — sem DOM, sem DOMParser (leitura do XML por texto, como NfseRetornoCore), sem db, sem rede.
// O codigo de barras CODE-128 conjunto C e gerado aqui, em SVG; nenhuma biblioteca.
// Global: DanfeCore.
(function (raiz) {

    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    const TARJA_HOMOLOG = 'SEM VALOR FISCAL — AMBIENTE DE HOMOLOGAÇÃO';
    const TARJA_CANCELADA = 'NF-e CANCELADA';
    const FRASE_CONSULTA = 'Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora';
    const ROT_FRETE = {
        '0': '0 - Contratação do frete por conta do remetente (CIF)',
        '1': '1 - Contratação do frete por conta do destinatário (FOB)',
        '2': '2 - Contratação do frete por conta de terceiros',
        '3': '3 - Transporte próprio por conta do remetente',
        '4': '4 - Transporte próprio por conta do destinatário',
        '9': '9 - Sem ocorrência de transporte'
    };
    // (Orcamento reduzido p/ 40/58 apos conferir a impressao real pelo #doc-print-root do doc-modal: folha cheia de itens de 1 linha estourava 6px.)
    // Orcamento de LINHAS de texto da tabela de produtos por folha (1a: com canhoto, destinatario, impostos e transportador; demais: so cabecalho).
    // Calibrado no Chromium (impressao A4, miolo 285 mm): linha de 3,2 mm; fixo da 1a folha ~122 mm, das demais ~50 mm; dados adicionais ~19 mm. RESERVA_ADICIONAIS = linhas reservadas na ultima folha p/ dados adicionais.
    const ITENS_PRIMEIRA = 40, ITENS_DEMAIS = 58, RESERVA_ADICIONAIS = 6, RESERVA_EXTRA_TOTAIS = 3, RESERVA_VEICULO = 2;   // RESERVA_VEICULO: linhas que a 1a folha perde com a linha da placa/ANTT no transportador   // linhas de item que a 1a folha perde quando ha a linha extra de totais (FCP/DIFAL/desonerado)
    // conferido tambem com descricoes TODAS EM MAIUSCULAS de 3 linhas (Chromium, A4): toda folha cabe na altura impressa
    const CHARS_DESC = 30, CHARS_COD = 10;   // caracteres que cabem por linha na coluna da descricao e na do codigo

    const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const dig = s => String(s == null ? '' : s).replace(/\D/g, '');
    const cp = (m, n) => (n >= 0 && n <= 0x10FFFF && !(n >= 0xD800 && n <= 0xDFFF) ? String.fromCodePoint(n) : m);   // ponto de codigo invalido: deixa a entidade como esta
    // Decodifica cada entidade exatamente uma vez (uma passada so): "&#38;lt;" vira "&lt;" (texto), nunca "<".
    const ENT = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
    const unesc = s => String(s == null ? '' : s).replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(lt|gt|quot|apos|amp));/g,
        (m, h, d, n) => n ? ENT[n] : cp(m, h ? parseInt(h, 16) : Number(d)));

    // ---------- leitura do XML por texto ----------
    // Conteudo interno do primeiro <tag ...>...</tag> de "xml" (nome exato: <IPI> nao casa com <IPITrib>). '' se nao houver.
    function bloco(xml, tag) {
        if (!xml) return '';
        const re = new RegExp('<' + tag + '(?=[\\s>/])[^>]*?(/?)>', 'g');
        const m = re.exec(xml);
        if (!m) return '';
        if (m[1] === '/') return '';
        const ini = m.index + m[0].length;
        const fim = xml.indexOf('</' + tag + '>', ini);
        return fim < 0 ? '' : xml.slice(ini, fim);
    }
    // Texto (ja sem escape XML) do primeiro <tag>valor</tag>.
    function valor(xml, tag) {
        const b = bloco(xml, tag);
        return b.indexOf('<') >= 0 ? '' : unesc(b).trim();
    }
    function atributo(xml, tag, attr) {
        const m = new RegExp('<' + tag + '(?=[\\s>/])([^>]*)>').exec(xml || '');
        if (!m) return '';
        const a = new RegExp('\\b' + attr + '="([^"]*)"').exec(m[1]);
        return a ? unesc(a[1]) : '';
    }
    function blocos(xml, tag) {
        const out = [];
        const re = new RegExp('<' + tag + '(?=[\\s>])[^>]*>([\\s\\S]*?)</' + tag + '>', 'g');
        let m;
        while ((m = re.exec(xml || ''))) out.push(m[1]);
        return out;
    }

    // NFref -> uma linha de texto por referencia (so impressao: o XML nao ganha texto em infCpl)
    function refsDe(ide) {
        const v = (x, k) => valor(x, k);
        return blocos(ide, 'NFref').map(r => {
            if (bloco(r, 'refNFe') || bloco(r, 'refNFeSig')) return 'NF-e referenciada: ' + (v(r, 'refNFe') || v(r, 'refNFeSig'));
            if (bloco(r, 'refCTe')) return 'CT-e referenciado: ' + v(r, 'refCTe');
            const nf = bloco(r, 'refNF'), nfp = bloco(r, 'refNFP'), ecf = bloco(r, 'refECF');
            const modelo = x => 'modelo ' + v(x, 'mod') + ', série ' + v(x, 'serie') + ', número ' + v(x, 'nNF') + ' (' + v(x, 'AAMM') + ')';
            if (nf) return 'NF referenciada: ' + modelo(nf);
            if (nfp) return 'NF de produtor referenciada: ' + modelo(nfp);
            if (ecf) return 'Cupom fiscal referenciado: ECF ' + v(ecf, 'nECF') + ', COO ' + v(ecf, 'nCOO');
            return '';
        }).filter(Boolean);
    }
    const adicionalDe = d => [d.infCpl].concat(d.refs || [], d.exporta || []).filter(Boolean).join(' | ');
    // exporta -> texto so de impressao (o infCpl do XML nao muda)
    function exportaDe(x) {
        if (!x) return '';
        const uf = valor(x, 'UFSaidaPais'), loc = valor(x, 'xLocExporta'), desp = valor(x, 'xLocDespacho');
        return 'Exportação: UF de saída do País ' + uf + '; local de exportação: ' + loc + (desp ? '; local de despacho: ' + desp : '') + '.';
    }

    function endereco(x) {
        return {
            xLgr: valor(x, 'xLgr'), nro: valor(x, 'nro'), xCpl: valor(x, 'xCpl'), xBairro: valor(x, 'xBairro'),
            cMun: valor(x, 'cMun'), xMun: valor(x, 'xMun'), UF: valor(x, 'UF'), CEP: valor(x, 'CEP'), fone: valor(x, 'fone')
        };
    }

    // cobr -> { fat, dup } (texto do XML); null sem cobr
    function cobrancaDe(cobr) {
        if (!cobr) return null;
        const f = bloco(cobr, 'fat');
        return {
            fat: f ? { nFat: valor(f, 'nFat'), vOrig: valor(f, 'vOrig'), vDesc: valor(f, 'vDesc'), vLiq: valor(f, 'vLiq') } : null,
            dup: blocos(cobr, 'dup').map(u => ({ nDup: valor(u, 'nDup'), dVenc: valor(u, 'dVenc'), vDup: valor(u, 'vDup') }))
        };
    }

    // Resumo dos volumes para a linha "Quantidade / Especie / Peso": soma qVol, pesoL e pesoB em inteiros (milesimos nos pesos, sem float);
    // esp, marca e nVol so ficam quando todos os volumes tem o mesmo valor. Com um volume devolve os valores dele.
    function resumoVolumes(vols) {
        const lista = Array.isArray(vols) ? vols.filter(v => v && typeof v === 'object') : [];
        const t = x => (x == null ? '' : String(x).trim());
        const soma = (campo, casas) => {
            let tem = false, falta = false, total = 0n;
            lista.forEach(v => {
                const m = (casas ? /^(\d+)(?:\.(\d{1,3}))?$/ : /^(\d+)$/).exec(t(v[campo]).replace(',', '.'));
                if (!m) { falta = true; return; }
                tem = true;
                total += casas ? BigInt(m[1]) * 1000n + BigInt((m[2] || '').padEnd(3, '0')) : BigInt(m[1]);
            });
            if (!tem || falta) return ''; // volume sem o campo: total em branco, nunca soma parcial
            if (!casas) return String(total);
            return String(total / 1000n) + '.' + String(total % 1000n).padStart(3, '0');
        };
        const comum = campo => { const u = lista.map(v => t(v[campo])); return u.length && u.every(x => x === u[0]) ? u[0] : ''; };
        if (lista.length === 1) { const v = lista[0]; return { qVol: t(v.qVol), esp: t(v.esp), marca: t(v.marca), nVol: t(v.nVol), pesoL: t(v.pesoL), pesoB: t(v.pesoB) }; }
        return { qVol: soma('qVol', 0), esp: comum('esp'), marca: comum('marca'), nVol: comum('nVol'), pesoL: soma('pesoL', 3), pesoB: soma('pesoB', 3) };
    }

    // nfeProc -> dados do DANFE. null quando nao ha protNFe/infProt com cStat 100 ou 150 (nota nao autorizada: nada de DANFE inventado).
    function lerNfeProc(xml) {
        if (typeof xml !== 'string' || !xml) return null;
        const limpo = xml.replace(/<Signature[\s>][\s\S]*?<\/Signature>/g, '');
        const prot = bloco(bloco(limpo, 'protNFe'), 'infProt');
        if (!prot) return null;
        const cStat = valor(prot, 'cStat');
        if (cStat !== '100' && cStat !== '150') return null;
        const infNFe = bloco(limpo, 'infNFe');
        if (!infNFe) return null;
        const ide = bloco(infNFe, 'ide');
        const emitX = bloco(infNFe, 'emit'), destX = bloco(infNFe, 'dest');
        const chave = CC.normalizarChave(valor(prot, 'chNFe')) || CC.normalizarChave(atributo(limpo, 'infNFe', 'Id'));
        if (!CC.RE_CHAVE.test(chave)) return null;   // sem chave valida nao ha codigo de barras: nada de DANFE inventado
        const totX = bloco(infNFe, 'total');
        const tot = bloco(totX, 'ICMSTot');
        const ibsTotX = bloco(totX, 'IBSCBSTot'), isTotX = bloco(totX, 'ISTot');   // grupos da reforma (so quando existem no XML autorizado)
        const T = k => valor(tot, k);
        const itens = blocos(infNFe, 'det').map(det => {
            const prod = bloco(det, 'prod');
            const icmsG = bloco(bloco(det, 'imposto'), 'ICMS');
            const g = icmsG.replace(/^\s*<(ICMS[A-Z0-9]+)[^>]*>([\s\S]*)<\/\1>\s*$/, '$2');   // conteudo de ICMS00/ICMSSN102/...
            const csosn = valor(g, 'CSOSN');
            const cstCod = csosn || valor(g, 'CST');
            const cst = cstCod ? valor(g, 'orig') + cstCod : '';   // O/CST: origem + CST (Normal, ex. 000) ou origem + CSOSN (Simples, ex. 0102)
            const ipi = bloco(bloco(det, 'imposto'), 'IPI');
            return {
                cProd: valor(prod, 'cProd'), xProd: valor(prod, 'xProd'), NCM: valor(prod, 'NCM'), cst, CFOP: valor(prod, 'CFOP'),
                uCom: valor(prod, 'uCom'), qCom: valor(prod, 'qCom'), vUnCom: valor(prod, 'vUnCom'), vProd: valor(prod, 'vProd'), vDesc: valor(prod, 'vDesc'),
                vBC: valor(g, 'vBC'), vICMS: valor(g, 'vICMS'), pICMS: valor(g, 'pICMS'), vIPI: valor(ipi, 'vIPI'), pIPI: valor(ipi, 'pIPI')
            };
        });
        const transp = bloco(infNFe, 'transp');
        const transporta = bloco(transp, 'transporta');
        const veicX = bloco(transp, 'veicTransp');
        const vols = blocos(transp, 'vol').map(v => ({ qVol: valor(v, 'qVol'), esp: valor(v, 'esp'), marca: valor(v, 'marca'), nVol: valor(v, 'nVol'), pesoL: valor(v, 'pesoL'), pesoB: valor(v, 'pesoB') }));
        return {
            chave, tpAmb: valor(prot, 'tpAmb') || valor(ide, 'tpAmb'), tpNF: valor(ide, 'tpNF'), numero: valor(ide, 'nNF'), serie: valor(ide, 'serie'),
            dhEmi: valor(ide, 'dhEmi') || valor(ide, 'dEmi'), dhSaiEnt: valor(ide, 'dhSaiEnt'), natOp: valor(ide, 'natOp'),
            finNFe: valor(ide, 'finNFe'), refs: refsDe(ide), exporta: exportaDe(bloco(infNFe, 'exporta')),
            protocolo: { nProt: valor(prot, 'nProt'), dhRecbto: valor(prot, 'dhRecbto') },
            emit: Object.assign({ CNPJ: valor(emitX, 'CNPJ'), xNome: valor(emitX, 'xNome'), xFant: valor(emitX, 'xFant'), IE: valor(emitX, 'IE'), CRT: valor(emitX, 'CRT') }, endereco(bloco(emitX, 'enderEmit'))),
            dest: (() => {
                const docBr = valor(destX, 'CNPJ') || valor(destX, 'CPF'), idEst = valor(destX, 'idEstrangeiro');
                const e = endereco(bloco(destX, 'enderDest'));
                return Object.assign({ doc: docBr || idEst, docEstrangeiro: !docBr && !!idEst, idEstrangeiro: idEst, xNome: valor(destX, 'xNome'), IE: valor(destX, 'IE') }, e,
                    { xPais: valor(bloco(destX, 'enderDest'), 'xPais') });
            })(),
            itens,
            total: {
                vBC: T('vBC'), vICMS: T('vICMS'), vICMSDeson: T('vICMSDeson'), vBCST: T('vBCST'), vST: T('vST'), vFCP: T('vFCP'), vFCPST: T('vFCPST'), vICMSUFDest: T('vICMSUFDest'), vFCPUFDest: T('vFCPUFDest'), vProd: T('vProd'), vFrete: T('vFrete'),
                vSeg: T('vSeg'), vDesc: T('vDesc'), vII: T('vII'), vIPI: T('vIPI'), vPIS: T('vPIS'), vCOFINS: T('vCOFINS'), vOutro: T('vOutro'),
                vNF: T('vNF'), vTotTrib: T('vTotTrib')
            },
            transp: {
                modFrete: valor(transp, 'modFrete'), xNome: valor(transporta, 'xNome'), doc: valor(transporta, 'CNPJ') || valor(transporta, 'CPF'),
                xEnder: valor(transporta, 'xEnder'), xMun: valor(transporta, 'xMun'), UF: valor(transporta, 'UF'), IE: valor(transporta, 'IE'),
                veic: veicX ? { placa: valor(veicX, 'placa'), UF: valor(veicX, 'UF'), RNTC: valor(veicX, 'RNTC') } : null,
                vols, vol: resumoVolumes(vols)
            },
            infCpl: valor(bloco(infNFe, 'infAdic'), 'infCpl'),
            cobranca: cobrancaDe(bloco(infNFe, 'cobr')),
            reforma: { ibscbs: ibsTotX ? { vIBS: valor(bloco(ibsTotX, 'gIBS'), 'vIBS'), vCBS: valor(bloco(ibsTotX, 'gCBS'), 'vCBS') } : null, is: isTotX ? { vIS: valor(isTotX, 'vIS') } : null }
        };
    }

    // ---------- CODE-128 conjunto C ----------
    // Tabela padrao: 107 padroes (largura de barra/espaco/barra/espaco/barra/espaco); 105 = Start C; 106 = Stop (7 larguras).
    const PADROES = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '
        + '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '
        + '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
        + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
        + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '
        + '114131 311141 411131 211412 211214 211232 2331112').split(' ');
    const START_C = 105, STOP = 106;

    // digitos (numero par de digitos) -> { valores:[105, pares..., checksum, 106], modulos:'1101…' } (modulos sem a zona de silencio)
    function code128c(digitos) {
        const d = dig(digitos);
        if (!d || d.length % 2) throw new Error('CODE-128C precisa de um número par de dígitos.');
        const valores = [START_C];
        for (let i = 0; i < d.length; i += 2) valores.push(Number(d.slice(i, i + 2)));
        let soma = START_C;
        for (let i = 1; i < valores.length; i++) soma += valores[i] * i;
        valores.push(soma % 103, STOP);
        let modulos = '';
        valores.forEach(v => {
            let barra = true;
            Array.from(PADROES[v]).forEach(w => { modulos += (barra ? '1' : '0').repeat(Number(w)); barra = !barra; });
        });
        return { valores, modulos };
    }

    // ---------- CODE-128 hibrido A/C (chave com letras; NT Conjunta DFe 2025.001, item 6) ----------
    // Comeca em C (pares de digitos); letra exige o conjunto A (simbolo = ASCII - 32). Troca C->A = 101, A->C = 99
    // (a NT escreve "100" no texto, mas o exemplo dela usa 101 e 99; 100 e Code B). Em A, run de 4 ou mais digitos volta para C.
    const TROCA_C_A = 101, TROCA_A_C = 99;
    const checksum128 = simbolos => simbolos.reduce((s, v, i) => s + (i ? v * i : v), 0) % 103;
    function modulosDe(valores) {
        let modulos = '';
        valores.forEach(v => {
            let barra = true;
            Array.from(PADROES[v]).forEach(w => { modulos += (barra ? '1' : '0').repeat(Number(w)); barra = !barra; });
        });
        return modulos;
    }
    // texto (4 ou mais digitos no comeco, depois so 0-9 A-Z) -> { valores:[105, ..., checksum, 106], modulos }
    function code128(texto) {
        const t = String(texto == null ? '' : texto);
        if (!/^\d{4,}[0-9A-Z]*$/.test(t)) throw new Error('CODE-128 híbrido: texto inválido.');
        if (/^\d+$/.test(t) && t.length % 2 === 0) return code128c(t);
        const sim = [START_C];
        let conj = 'C';
        const emA = ch => sim.push(ch.charCodeAt(0) - 32);
        (t.match(/\d+|[A-Z]+/g)).forEach(run => {
            if (/^\d/.test(run)) {
                if (conj === 'C') {
                    for (let i = 0; i + 1 < run.length; i += 2) sim.push(Number(run.slice(i, i + 2)));
                    if (run.length % 2) { sim.push(TROCA_C_A); emA(run[run.length - 1]); conj = 'A'; }
                } else if (run.length >= 4) {
                    let i = 0;
                    if (run.length % 2) { emA(run[0]); i = 1; }
                    sim.push(TROCA_A_C); conj = 'C';
                    for (; i < run.length; i += 2) sim.push(Number(run.slice(i, i + 2)));
                } else Array.from(run).forEach(emA);
            } else {
                if (conj === 'C') { sim.push(TROCA_C_A); conj = 'A'; }
                Array.from(run).forEach(emA);
            }
        });
        const valores = sim.concat(checksum128(sim), STOP);
        return { valores, modulos: modulosDe(valores) };
    }

    // SVG escalavel do codigo de barras (zona de silencio de 10 modulos de cada lado)
    function barrasSvg(digitos, opts) {
        const altura = (opts && opts.altura) || 40;
        const c = code128(digitos);
        const SIL = 10, total = c.modulos.length + 2 * SIL;
        let rects = '', i = 0;
        while (i < c.modulos.length) {
            if (c.modulos[i] === '1') {
                let j = i;
                while (j < c.modulos.length && c.modulos[j] === '1') j++;
                rects += '<rect x="' + (SIL + i) + '" y="0" width="' + (j - i) + '" height="' + altura + '"/>';
                i = j;
            } else i++;
        }
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + altura + '" preserveAspectRatio="none" style="width:100%;height:' + altura
            + 'px;display:block" role="img" aria-label="Código de barras da chave de acesso" fill="#000" shape-rendering="crispEdges">' + rects + '</svg>';
    }

    // ---------- paginacao ----------
    // Linhas de texto que o item ocupa na tabela (descricao e codigo quebram em colunas estreitas). Minimo 1.
    function linhasDoItem(i) {
        if (!i || typeof i !== 'object') return 1;
        const n = (t, c) => Math.max(1, Math.ceil(String(t || '').length / c));
        return Math.max(n(i.xProd, CHARS_DESC), n(i.cProd, CHARS_COD));
    }
    // Divide em folhas pelo ORCAMENTO DE LINHAS (nao pela contagem de itens): opts.primeira / opts.demais = linhas da 1a folha / das demais.
    // Todo item entra inteiro (uma folha leva ao menos 1 item, mesmo que sozinho passe do orcamento); sem itens: [[]].
    function paginar(itens, opts) {
        const lista = Array.isArray(itens) ? itens : [];
        const primeira = Math.max(1, (opts && opts.primeira) || ITENS_PRIMEIRA), demais = Math.max(1, (opts && opts.demais) || ITENS_DEMAIS);
        const paginas = [[]];
        let uso = 0;
        lista.forEach(i => {
            const l = linhasDoItem(i), orc = paginas.length === 1 ? primeira : demais, atual = paginas[paginas.length - 1];
            if (atual.length && uso + l > orc) { paginas.push([]); uso = 0; }
            paginas[paginas.length - 1].push(i);
            uso += l;
        });
        return paginas;
    }
    // Folhas do DANFE: paginar + sobra para os dados adicionais na ultima folha (se nao couber, uma folha final so com eles).
    function extrasDoTotal(t) {
        t = t || {};
        return [['Valor do FCP', t.vFCP], ['Valor do FCP ST', t.vFCPST], ['Valor do ICMS desonerado', t.vICMSDeson], ['DIFAL UF destino', t.vICMSUFDest], ['FCP UF destino', t.vFCPUFDest]]
            .filter(x => Number(x[1]) > 0);   // so quando > 0
    }
    // IBS, CBS e IS do total: so o que o XML trouxe (mesmo 0,00)
    function reformaDoTotal(d) {
        const r = (d && d.reforma) || {};
        return (r.ibscbs ? [['Valor do IBS', r.ibscbs.vIBS], ['Valor da CBS', r.ibscbs.vCBS]] : []).concat(r.is ? [['Valor do IS', r.is.vIS]] : []);
    }
    // Linhas de item que o bloco Fatura/Duplicatas toma da ultima folha. Calibrado no Chromium (e2e nfe-danfe): cada linha de caixas (campo) pesa ~1,4 linha de item
    // (a de item tem 3,2 mm; a caixa rotulada passa disso; reservado 1,5), o titulo e a fatura pesam 2 cada. Sem fatura nem duplicatas o bloco nao existe: 0.
    function reservaCobranca(cb) {
        if (!cb || (!cb.fat && !cb.dup.length)) return 0;
        return 2 + (cb.fat ? 2 : 0) + Math.ceil(1.5 * Math.ceil(cb.dup.length / 4));
    }
    function folhasDoDanfe(d) {
        const primeira = ITENS_PRIMEIRA - (extrasDoTotal(d.total).length ? RESERVA_EXTRA_TOTAIS : 0) - (reformaDoTotal(d).length ? RESERVA_EXTRA_TOTAIS : 0) - (d.transp && d.transp.veic ? RESERVA_VEICULO : 0);
        const paginas = paginar(d.itens, { primeira, demais: ITENS_DEMAIS });
        const ultima = paginas[paginas.length - 1];
        const orc = paginas.length === 1 ? primeira : ITENS_DEMAIS;
        const uso = ultima.reduce((s, i) => s + linhasDoItem(i), 0);
        const cb = d.cobranca;
        const cobr = reservaCobranca(cb);
        const adic = RESERVA_ADICIONAIS + Math.ceil(adicionalDe(d).length / 90) + cobr;
        if (ultima.length && uso + adic > orc) paginas.push([]);
        return paginas;
    }

    // ---------- formatos ----------
    function num(s, casas) {
        const n = Number(String(s == null ? '' : s).replace(',', '.'));
        if (s === '' || s == null || !isFinite(n)) return '';
        const c = Math.round(Math.abs(n) * Math.pow(10, casas) + 1e-9), p = String(c).padStart(casas + 1, '0');
        const inteiro = p.slice(0, p.length - casas).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        return (n < 0 ? '-' : '') + inteiro + (casas ? ',' + p.slice(p.length - casas) : '');
    }
    const dinheiro = s => num(s, 2);
    const quant = s => num(s, 4);
    const aliq = s => num(s, 2);
    function dataHora(s) {
        const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(String(s || ''));
        return m ? m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' ' + m[4] : '') : '';
    }
    // protocolo (MOC): dd/mm/aaaa hh:mm:ss
    function dataHoraSeg(s) {
        const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/.exec(String(s || ''));
        return m ? m[3] + '/' + m[2] + '/' + m[1] + ' ' + m[4] + ':' + (m[5] || '00') : dataHora(s);
    }
    const dia = s => dataHora(s).slice(0, 10);
    const numeroNf = n => String(dig(n)).padStart(9, '0').replace(/(\d{3})(\d{3})(\d{3})/, '$1.$2.$3');
    const chaveGrupos = c => CC.normalizarChave(c).replace(/([0-9A-Z]{4})(?=[0-9A-Z])/g, '$1 ');
    function docMasc(d) {
        const s = String(d || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
        if (s.length === 11) return s.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
        if (s.length === 14) return s.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
        return s;
    }
    const cepMasc = c => (dig(c).length === 8 ? dig(c).replace(/(\d{5})(\d{3})/, '$1-$2') : (c || ''));
    function foneMasc(f) {
        const d = dig(f);
        if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
        if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
        return d;
    }
    const logoSeguro = src => (/^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(src || '') || src === 'images/logo.png') ? src : '';
    const endTxt = e => [[[e.xLgr, e.nro].filter(Boolean).join(', '), e.xCpl].filter(Boolean).join(' - '), e.xPais].filter(Boolean).join(' \u2014 ');

    // ---------- HTML ----------
    const BORDA = '1px solid #000';
    // caixa rotulada: rotulo pequeno em cima, valor embaixo
    const campo = (rotulo, v, largura, extra) => '<td style="' + (largura ? 'width:' + largura + ';' : '') + 'border:' + BORDA + ';padding:1px 3px;vertical-align:top;' + (extra || '') + '">'
        + '<div style="font-size:6.5px;text-transform:uppercase;color:#222;line-height:1.1">' + esc(rotulo) + '</div>'
        + '<div style="font-size:9px;font-weight:bold;min-height:11px;line-height:1.2;word-break:break-word">' + (v === '' || v == null ? '&nbsp;' : esc(v)) + '</div></td>';
    const secao = t => '<div style="font-size:8px;font-weight:bold;text-transform:uppercase;margin:3px 0 1px">' + esc(t) + '</div>';
    const tabela = (linhas, extra) => '<table style="width:100%;border-collapse:collapse;table-layout:fixed;' + (extra || '') + '">' + linhas.map(l => '<tr>' + l + '</tr>').join('') + '</table>';

    function cabecalho(d, opts, folha, total) {
        const e = d.emit, homolog = d.tpAmb === '2';
        const logo = logoSeguro(opts.logo !== undefined ? opts.logo : (opts.empresa && opts.empresa.logo_base64) || '');
        const nome = e.xNome || (opts.empresa && (opts.empresa.razao_social || opts.empresa.nome_fantasia)) || '';
        const linhaEnd = [endTxt(e), e.xBairro, [e.xMun, e.UF].filter(Boolean).join(' - '), e.CEP ? 'CEP ' + cepMasc(e.CEP) : '', e.fone ? 'Fone ' + foneMasc(e.fone) : ''].filter(Boolean).join(' · ');
        const tarja = homolog ? '<div class="danfe-tarja" style="margin:0 0 3px;padding:3px;border:2px solid #c62828;color:#c62828;text-align:center;font-weight:900;font-size:12px;letter-spacing:.5px">' + esc(TARJA_HOMOLOG) + '</div>' : '';
        const cancelada = opts.cancelada ? '<div class="danfe-tarja-cancelada" style="margin:0 0 3px;padding:4px;background:#c62828;color:#fff;text-align:center;font-weight:900;font-size:16px;letter-spacing:1px;-webkit-print-color-adjust:exact;print-color-adjust:exact">' + esc(TARJA_CANCELADA) + '</div>' : '';
        const canhoto = folha === 1
            ? '<table style="width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:3px"><tr>'
            + '<td style="border:' + BORDA + ';padding:2px 3px;vertical-align:top"><div style="font-size:8px">RECEBEMOS DE ' + esc(nome) + ' OS PRODUTOS CONSTANTES DA NOTA FISCAL ELETRÔNICA INDICADA AO LADO</div>'
            + '<table style="width:100%;border-collapse:collapse;table-layout:fixed;margin-top:2px"><tr>'
            + campo('Data de recebimento', '', '28%') + campo('Identificação e assinatura do recebedor', '', '') + '</tr></table></td>'
            + '<td style="width:90px;border:' + BORDA + ';padding:2px 3px;text-align:center;vertical-align:middle"><div style="font-size:11px;font-weight:bold">NF-e</div><div style="font-size:9px;font-weight:bold">Nº ' + esc(numeroNf(d.numero)) + '</div><div style="font-size:9px;font-weight:bold">Série ' + esc(d.serie) + '</div></td>'
            + '</tr></table><div style="border-top:1px dashed #000;margin:2px 0 4px"></div>'
            : '';
        const bloco1 = '<table style="width:100%;border-collapse:collapse;table-layout:fixed"><tr>'
            + '<td style="width:38%;border:' + BORDA + ';padding:3px;vertical-align:top;text-align:center">'
            + (logo ? '<img src="' + esc(logo) + '" alt="" style="max-height:40px;max-width:150px;object-fit:contain;display:block;margin:0 auto 2px">' : '')
            + '<div style="font-size:10px;font-weight:bold">' + esc(nome) + '</div><div style="font-size:7.5px;line-height:1.25">' + esc(linhaEnd) + '</div></td>'
            + '<td style="width:17%;border:' + BORDA + ';padding:3px;vertical-align:top;text-align:center"><div style="font-size:15px;font-weight:bold">DANFE</div>'
            + '<div style="font-size:7px;line-height:1.2">Documento Auxiliar da Nota Fiscal Eletrônica</div>'
            + '<div style="font-size:8px;margin-top:3px;text-align:left">0 - Entrada<br>1 - Saída <span style="display:inline-block;border:' + BORDA + ';padding:0 5px;margin-left:4px;font-weight:bold;font-size:11px">' + esc(d.tpNF) + '</span></div>'
            + '<div style="font-size:9px;font-weight:bold;margin-top:3px">Nº ' + esc(numeroNf(d.numero)) + '</div><div style="font-size:9px;font-weight:bold">Série ' + esc(d.serie) + '</div>'
            + '<div style="font-size:9px;font-weight:bold">Folha ' + folha + '/' + total + '</div></td>'
            + '<td style="border:' + BORDA + ';padding:3px;vertical-align:top">' + barrasSvg(d.chave, { altura: 38 })
            + '<div style="font-size:6.5px;text-transform:uppercase;margin-top:3px">Chave de acesso</div><div style="font-size:9px;font-weight:bold;word-spacing:2px">' + esc(chaveGrupos(d.chave)) + '</div>'
            + '<div style="font-size:7px;margin-top:3px;line-height:1.2">' + esc(FRASE_CONSULTA) + '</div></td></tr></table>';
        const bloco2 = tabela([
            campo('Natureza da operação', d.natOp, '50%') + campo('Protocolo de autorização de uso', [d.protocolo.nProt, dataHoraSeg(d.protocolo.dhRecbto)].filter(Boolean).join(' - '), '')
        ]) + tabela([
            campo('Inscrição estadual', e.IE, '33%') + campo('Inscrição estadual do substituto tributário', '', '33%') + campo('CNPJ', docMasc(e.CNPJ), '')
        ]);
        return cancelada + tarja + canhoto + bloco1 + bloco2;
    }

    const volTxt = v => !v ? '' : [v.qVol ? v.qVol + (v.esp ? ' ' + v.esp : '') : v.esp, v.pesoB ? 'Bruto ' + num(v.pesoB, 3) + ' kg' : '', v.pesoL ? 'Líq. ' + num(v.pesoL, 3) + ' kg' : ''].filter(Boolean).join(' · ');
    function blocoDestTotal(d) {
        const x = d.dest, t = d.total, tr = d.transp;
        const dest = secao('Destinatário / Remetente') + tabela([
            campo('Nome / Razão social', x.xNome, '55%') + campo('CNPJ / CPF', x.docEstrangeiro ? x.doc : docMasc(x.doc), '25%') + campo('Data de emissão', dia(d.dhEmi), ''),
            campo('Endereço', [endTxt(x)].filter(Boolean).join(''), '45%') + campo('Bairro / Distrito', x.xBairro, '25%') + campo('CEP', cepMasc(x.CEP), '12%') + campo('Data de saída/entrada', dia(d.dhSaiEnt), ''),
            campo('Município', x.xMun, '45%') + campo('UF', x.UF, '6%') + campo('Fone / Fax', foneMasc(x.fone), '24%') + campo('Inscrição estadual', x.IE, '')
        ]);
        const ex = extrasDoTotal(t);
        const extra = ex.length ? ex.map(x => campo(x[0], dinheiro(x[1]))).join('') + Array(Math.max(0, 5 - ex.length)).fill(campo('', '')).join('') : '';   // completa 5 celulas: a borda direita fecha
        const rf = reformaDoTotal(d);
        const reforma = rf.length ? rf.map(x => campo(x[0], dinheiro(x[1]))).join('') + Array(Math.max(0, 5 - rf.length)).fill(campo('', '')).join('') : '';
        const imp = secao('Cálculo do imposto') + tabela([
            campo('Base de cálc. do ICMS', dinheiro(t.vBC)) + campo('Valor do ICMS', dinheiro(t.vICMS)) + campo('Base de cálc. ICMS ST', dinheiro(t.vBCST))
            + campo('Valor do ICMS ST', dinheiro(t.vST)) + campo('Valor total dos produtos', dinheiro(t.vProd)),
            ...(extra ? [extra] : []),
            ...(reforma ? [reforma] : []),
            campo('Valor do frete', dinheiro(t.vFrete)) + campo('Valor do seguro', dinheiro(t.vSeg)) + campo('Desconto', dinheiro(t.vDesc))
            + campo('Outras despesas', dinheiro(t.vOutro)) + campo('Valor do IPI', dinheiro(t.vIPI)),
            campo('Valor total da nota', dinheiro(t.vNF), '', 'background:#eee') + (t.vTotTrib ? campo('Valor aprox. dos tributos', dinheiro(t.vTotTrib)) : '')
            + campo('', '', '60%')
        ]);
        const transp = secao('Transportador / Volumes transportados') + tabela([
            campo('Nome / Razão social', tr.xNome, '34%') + campo('Frete', ROT_FRETE[tr.modFrete] || tr.modFrete, '30%') + campo('CNPJ / CPF', docMasc(tr.doc), '18%') + campo('Inscrição estadual', tr.IE, ''),
            campo('Endereço', tr.xEnder, '34%') + campo('Município', tr.xMun, '30%') + campo('UF', tr.UF, '8%') + campo('Quantidade / Espécie / Peso', volTxt(tr.vol), '')
            ,...(tr.veic ? [campo('Placa do veículo', tr.veic.placa, '34%') + campo('UF', tr.veic.UF, '8%') + campo('Código ANTT (RNTC)', tr.veic.RNTC, '')] : [])
        ]);
        return dest + imp + transp;
    }

    const COLS = [['Cód.', '7%'], ['Descrição do produto / serviço', ''], ['NCM', '7%'], ['O/CST', '4.5%'], ['CFOP', '4.5%'], ['Un.', '3.5%'], ['Qtd.', '6.5%'],
        ['V. unit.', '6.5%'], ['V. total', '6.5%'], ['Desc.', '5%'], ['BC ICMS', '6%'], ['V. ICMS', '5.5%'], ['V. IPI', '5%'], ['% ICMS', '4%'], ['% IPI', '4%']];
    function tabelaItens(itens) {
        const th = COLS.map(c => '<th style="' + (c[1] ? 'width:' + c[1] + ';' : '') + 'border:' + BORDA + ';font-size:6.5px;padding:1px 2px;background:#eee;text-transform:uppercase">' + esc(c[0]) + '</th>').join('');
        const td = (v, al) => '<td style="border:' + BORDA + ';font-size:7.5px;padding:1px 2px;vertical-align:top;word-break:break-word;text-align:' + (al || 'left') + '">' + (v === '' ? '&nbsp;' : esc(v)) + '</td>';
        const linhas = itens.map(i => '<tr>' + td(i.cProd) + td(i.xProd) + td(i.NCM) + td(i.cst) + td(i.CFOP) + td(i.uCom) + td(quant(i.qCom), 'right') + td(dinheiro(i.vUnCom), 'right')
            + td(dinheiro(i.vProd), 'right') + td(dinheiro(i.vDesc), 'right') + td(dinheiro(i.vBC), 'right') + td(dinheiro(i.vICMS), 'right') + td(dinheiro(i.vIPI), 'right')
            + td(aliq(i.pICMS), 'right') + td(aliq(i.pIPI), 'right') + '</tr>').join('');
        return secao('Dados dos produtos / serviços')
            + '<table class="danfe-itens" style="width:100%;border-collapse:collapse;table-layout:fixed"><thead><tr>' + th + '</tr></thead><tbody>' + linhas + '</tbody></table>';
    }

    // Fatura / Duplicatas (so com cobr): na ultima folha, antes dos dados adicionais
    function blocoCobranca(d) {
        const cb = d.cobranca;
        if (!cb || (!cb.fat && !cb.dup.length)) return '';
        const lote = (cel) => { const out = cel.slice(); while (out.length % 4) out.push(campo('', '')); return out; };
        const linhas = [];
        if (cb.fat) {
            const f = cb.fat;
            const cel = [campo('Fatura', f.nFat)];
            if (f.vOrig !== '') cel.push(campo('Valor original', dinheiro(f.vOrig)));
            if (f.vDesc !== '') cel.push(campo('Desconto', dinheiro(f.vDesc)));
            if (f.vLiq !== '') cel.push(campo('Valor líquido', dinheiro(f.vLiq)));
            linhas.push(lote(cel).join(''));
        }
        const dups = cb.dup.map(u => campo('Nº ' + u.nDup + ' · ' + (dataHora(u.dVenc) || u.dVenc), dinheiro(u.vDup)));
        for (let k = 0; k < dups.length; k += 4) linhas.push(lote(dups.slice(k, k + 4)).join(''));
        return secao('Fatura / Duplicatas') + tabela(linhas);
    }

    function blocoAdicional(d) {
        const homolog = d.tpAmb === '2';
        const txt = [adicionalDe(d), homolog ? TARJA_HOMOLOG : ''].filter(Boolean).join(' | ');
        return secao('Dados adicionais') + '<table style="width:100%;border-collapse:collapse;table-layout:fixed"><tr>'
            + campo('Informações complementares', txt, '65%', 'height:60px') + campo('Reservado ao fisco', '', '', 'height:60px') + '</tr></table>';
    }

    // nfeProc (texto) -> HTML do DANFE (uma <section> A4 por folha, com quebra de pagina). '' sem nota autorizada.
    // opts.cancelada: true -> tarja "NF-e CANCELADA" no topo de toda folha (o nfeProc guardado continua sendo o autorizado).
    function danfeHtml(xml, opts) {
        const d = lerNfeProc(xml);
        if (!d) return '';
        opts = opts || {};
        const paginas = folhasDoDanfe(d);
        const total = paginas.length;
        const css = '<style>@page{size:A4 portrait;margin:6mm}.danfe-folha{box-sizing:border-box;width:198mm;margin:0 auto;padding:0;background:#fff;color:#000;font-family:Arial,Helvetica,sans-serif;page-break-after:always;break-after:page}'
            + '.danfe-folha:last-child{page-break-after:auto;break-after:auto}.danfe-folha td,.danfe-folha th{overflow:hidden}.danfe-folha,.danfe-folha th{-webkit-print-color-adjust:exact;print-color-adjust:exact}@media print{.danfe-folha{width:auto}#doc-print-root:has(.danfe){padding:0 !important}#doc-print-root #doc-modal-paper:has(.danfe){padding:0 !important;margin:0 !important;max-width:none !important;box-shadow:none !important;border-radius:0 !important}}</style>';
        const folhas = paginas.map((itens, k) => {
            const n = k + 1;
            return '<section class="danfe-folha">' + cabecalho(d, opts, n, total)
                + (n === 1 ? blocoDestTotal(d) : '')
                + (itens.length || n === 1 ? tabelaItens(itens) : '')
                + (n === total ? blocoCobranca(d) + blocoAdicional(d) : '') + '</section>';
        }).join('');
        return '<div class="danfe">' + css + folhas + '</div>';
    }

    const api = { lerNfeProc, code128c, code128, checksum128, barrasSvg, paginar, danfeHtml, PADROES, TARJA_HOMOLOG, TARJA_CANCELADA, FRASE_CONSULTA, ROT_FRETE, ITENS_PRIMEIRA, ITENS_DEMAIS, RESERVA_ADICIONAIS, RESERVA_EXTRA_TOTAIS, RESERVA_VEICULO, resumoVolumes, RESERVA_COBRANCA: reservaCobranca, linhasDoItem, folhasDoDanfe, numeroNf, chaveGrupos };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.DanfeCore = api;
})(typeof window !== 'undefined' ? window : null);
