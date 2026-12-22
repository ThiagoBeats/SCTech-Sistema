'use strict';
// XML generico dos grupos de imposto da NF-e (parte 2a): percorre as tags do grupo na ordem do XSD (NfeGruposCore.nos),
// emite so o que tem valor, aplica "tudo ou nada" dos conjuntos e nunca imprime zero por ausencia. Funcoes puras.
(function (raiz, fabrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabrica(raiz);
    else raiz.NfeXmlImpostosCore = fabrica(raiz);
})(typeof self !== 'undefined' ? self : this, function (raiz) {

    const noNode = typeof module === 'object' && module.exports && typeof require === 'function';
    const G = () => (noNode ? require('./nfe-grupos-core.js') : raiz.NfeGruposCore);
    const NOP = () => (noNode ? require('./nota-operacao-core.js') : raiz.NotaOperacaoCore);

    const tem = v => v !== undefined && v !== null && v !== '';
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const erro = (codigo, campo, mensagem) => ({ codigo, campo, mensagem });
    // rotulo do grupo nas mensagens: ICMS10 -> ICMS; IPITrib -> IPI; PISAliq -> PIS; ...
    const rotulo = nome => (/^ICMS/.test(nome) ? 'ICMS' : /^IPI/.test(nome) ? 'IPI' : /^COFINS/.test(nome) ? 'COFINS' : /^PIS/.test(nome) ? 'PIS' : nome);

    // valores: { tagXsd: valor } (dinheiro em centavos, taxa e quantidade em Number, enumeracao em string).
    // Devolve { xml, erros }; com erro o xml vem vazio.
    function grupoXml(nome, valores, opcoes) {
        const g = G();
        const nos = g.nos(nome);
        const v = valores || {};
        const rot = rotulo(nome);
        const erros = [];
        if (!nos.length) return { xml: '', erros: [erro('grupo_desconhecido', nome, rot + ': grupo ' + nome + ' desconhecido.')] };

        // conjuntos "tudo ou nada": ativo quando alguma tag do conjunto (inclusive dos internos) tem valor
        const ids = [];
        for (const n of nos) for (const id of n.conj) if (!ids.includes(id)) ids.push(id);
        const ativo = {};
        for (const id of ids) ativo[id] = nos.some(n => n.conj.includes(id) && tem(v[n.tag]));

        // escolhas (um ramo ou outro): cada ramo e um conjunto implicito, ativo quando alguma tag dele tem valor
        const escolhas = {};
        for (const n of nos) if (n.escolha) {
            const e = escolhas[n.escolha.id] = escolhas[n.escolha.id] || { ramos: {}, min: 0 };
            (e.ramos[n.escolha.ramo] = e.ramos[n.escolha.ramo] || []).push(n);
            if (n.min >= 1) e.min = 1;   // o mapa nao guarda o minimo da escolha: vale o das tags de seus ramos
        }
        const ramoAtivo = {};
        for (const id of Object.keys(escolhas)) {
            const e = escolhas[id];
            const ativos = Object.keys(e.ramos).filter(r => e.ramos[r].some(n => tem(v[n.tag])));
            const descr = Object.keys(e.ramos).map(r => e.ramos[r].map(n => n.tag).join(' + ')).join(' ou ');
            if (ativos.length > 1) erros.push(erro('formato', e.ramos[ativos[1]][0].tag, rot + ': informe só um dos modos no grupo ' + nome + ' (' + descr + '), não os dois.'));
            else if (!ativos.length && e.min) erros.push(erro('campo_obrigatorio', e.ramos[Object.keys(e.ramos)[0]][0].tag, rot + ': informe um dos modos no grupo ' + nome + ': ' + descr + '.'));
            ramoAtivo[id] = ativos.length === 1 ? ativos[0] : null;
        }

        let miolo = '';
        for (const n of nos) {
            const x = v[n.tag];
            if (!tem(x)) {
                if (n.min < 1) continue;
                if (n.escolha) {
                    if (ramoAtivo[n.escolha.id] === String(n.escolha.ramo)) erros.push(erro('conjunto_incompleto', n.tag, rot + ': o campo ' + n.tag + ' precisa ser informado junto com os demais do mesmo modo no grupo ' + nome + '.'));
                    continue;
                }
                const conj = n.conj.length ? n.conj[n.conj.length - 1] : null;
                if (conj === null) erros.push(erro('campo_obrigatorio', n.tag, rot + ': o campo ' + n.tag + ' é obrigatório no grupo ' + nome + '.'));
                else if (ativo[conj]) erros.push(erro('conjunto_incompleto', n.tag, rot + ': o campo ' + n.tag + ' precisa ser informado junto com os demais do mesmo conjunto no grupo ' + nome + '.'));
                continue;
            }
            if (/^TDec/.test(n.tipo || '') && !Number.isFinite(Number(x))) {
                erros.push(erro('formato', n.tag, rot + ': o campo ' + n.tag + ' não tem um valor numérico válido.'));
                continue;
            }
            if (n.opc && Number(x) === 0) {
                erros.push(erro('zero_nao_permitido', n.tag, rot + ': o campo ' + n.tag + ' não aceita zero; deixe em branco quando não se aplica.'));
                continue;
            }
            miolo += '<' + n.tag + '>' + esc(g.formatar(n.tipo, x)) + '</' + n.tag + '>';
        }
        if (erros.length) return { xml: '', erros };
        const envolver = opcoes && typeof opcoes.envolver === 'string' ? opcoes.envolver : nome;
        return { xml: envolver ? '<' + envolver + '>' + miolo + '</' + envolver + '>' : miolo, erros: [] };
    }

    // calculoIcms: resultado de NfeCalculoCore.calcularIcms ({ grupo, valores, extras, erros })
    function icmsXml(calculo) {
        if (!calculo || !calculo.grupo) return { xml: '', erros: [erro('grupo_desconhecido', 'ICMS', 'ICMS: grupo não escolhido.')] };
        if (calculo.erros && calculo.erros.length) return { xml: '', erros: calculo.erros };
        const r = grupoXml(calculo.grupo, calculo.valores);
        return r.erros.length ? r : { xml: '<ICMS>' + r.xml + '</ICMS>', erros: [] };
    }

    // ---------- textos do XML (Latin-1, sem espaco nas pontas) ----------
    // O XSD restringe os textos a Latin-1 (U+0020..U+00FF) sem espaco nas pontas (TString): troca o que sai disso por equivalentes simples.
    const MAPA = { '\u2014': '-', '\u2013': '-', '\u2212': '-', '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2026': '...', '\u20AC': 'EUR', '\u2022': '-', '\u00A0': ' ' };
    const txt = s => String(s == null ? '' : s)
        .replace(/[\u2014\u2013\u2212\u2018\u2019\u201C\u201D\u2026\u20AC\u2022\u00A0]/g, c => MAPA[c])
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/[^\u0020-\u007E\u00A0-\u00FF]/gu, c => c.normalize('NFD').replace(/[^\u0020-\u007E\u00A0-\u00FF]/gu, '') || '?')
        .replace(/ {2,}/g, ' ').trim();
    const escTxt = s => String(s == null ? '' : s)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const el = (n, v) => '<' + n + '>' + escTxt(v) + '</' + n + '>';
    const dec2 = c => Math.floor(Math.abs(c) / 100) + '.' + String(Math.abs(c) % 100).padStart(2, '0');
    const t = v => String(v == null ? '' : v).trim();

    // ---------- IPI ----------
    // calculoIpi: resultado de NfeCalculoCore.calcularIpi ({ grupo, valores, erros }). <IPI> = CNPJProd?, cSelo?, qSelo?, cEnq, IPITrib|IPINT.
    function ipiXml(calculo) {
        if (!calculo || !calculo.grupo) return { xml: '', erros: [erro('grupo_desconhecido', 'IPI', 'IPI: grupo não escolhido.')] };
        if (calculo.erros && calculo.erros.length) return { xml: '', erros: calculo.erros };
        const v = calculo.valores || {};
        if (!tem(v.cEnq)) return { xml: '', erros: [erro('campo_obrigatorio', 'cEnq', 'IPI: o campo cEnq é obrigatório no grupo IPI.')] };
        const r = grupoXml(calculo.grupo, v);
        if (r.erros.length) return r;
        const cab = (tem(v.CNPJProd) ? el('CNPJProd', v.CNPJProd) : '') + (tem(v.cSelo) ? el('cSelo', v.cSelo) : '')
            + (tem(v.qSelo) ? el('qSelo', v.qSelo) : '') + el('cEnq', v.cEnq);
        return { xml: '<IPI>' + cab + r.xml + '</IPI>', erros: [] };
    }

    // ---------- impostoDevol (det, depois de imposto) ----------
    // pDevol: percentual devolvido (0,01 a 100, 2 casas); vIPIDevol: IPI devolvido em CENTAVOS inteiros (digitado, nunca calculado aqui).
    function impostoDevolXml(a) {
        const x = a || {};
        const p = Number(String(x.pDevol == null ? '' : x.pDevol).replace(',', '.'));
        const v = Number(x.vIPIDevol);
        if (String(x.pDevol == null ? '' : x.pDevol).trim() === '' || !Number.isFinite(p) || p < 0.01 || p > 100) return { xml: '', erros: [erro('formato', 'pDevol', 'o percentual devolvido deve ficar entre 0,01 e 100.')] };
        if (!Number.isInteger(v) || v < 0) return { xml: '', erros: [erro('formato', 'vIPIDevol', 'o IPI devolvido deve ser um valor em reais, zero ou maior.')] };
        const dec2 = c => Math.floor(c / 100) + '.' + String(c % 100).padStart(2, '0');
        return { xml: '<impostoDevol>' + el('pDevol', p.toFixed(2)) + '<IPI>' + el('vIPIDevol', dec2(v)) + '</IPI></impostoDevol>', erros: [] };
    }

    // ---------- PIS / COFINS ----------
    // nome: 'PIS'|'COFINS'; calculo: { grupo, valores } de calcularItem (pis / cofins)
    function pisCofinsXml(nome, calculo) {
        if (!calculo || !calculo.grupo) return { xml: '', erros: [erro('grupo_desconhecido', nome, nome + ': grupo não escolhido.')] };
        if (calculo.erros && calculo.erros.length) return { xml: '', erros: calculo.erros };
        const r = grupoXml(calculo.grupo, calculo.valores);
        return r.erros.length ? r : { xml: '<' + nome + '>' + r.xml + '</' + nome + '>', erros: [] };
    }
    // nome: 'PISST'|'COFINSST'; valores: { valores } de calcularItem (pisst / cofinsst). Sem valores = item sem ST (xml vazio).
    function stXml(nome, valores) {
        if (!valores || !Object.keys(valores).length) return { xml: '', erros: [] };
        return grupoXml(nome, valores);
    }
    // valores de calcularItem (ufdest). Sem valores = operacao sem DIFAL (xml vazio).
    function ufDestXml(valores) {
        if (!valores || !Object.keys(valores).length) return { xml: '', erros: [] };
        return grupoXml('ICMSUFDest', valores);
    }

    // ---------- det/prod ----------
    // l: linha da nota (valor, desconto, frete, seguro, outros em centavos; quantidade; cfop; descricao); p: produto fiscal;
    // calculo: resultado de NfeCalculoCore.calcularItem (qTrib, prod.cBenef, prod.gCred); crt: 1|2|3.
    // Ordem do XSD: cProd, cEAN, cBarra?, xProd, NCM, NVE*, [CEST, indEscala?, CNPJFab?], cBenef?, gCred*, EXTIPI?, CFOP, uCom, qCom, vUnCom,
    // vProd, cEANTrib, uTrib, qTrib, vUnTrib, vFrete?, vSeg?, vDesc?, vOutro?, indTot, indBemMovelUsado?, cAtivSN?
    function prodXml(l, p, calculo, crt) {
        const c = calculo || {};
        const q = Number(l.quantidade) || 0;
        const qt = Number.isFinite(c.qTrib) ? c.qTrib : q;
        const un = t(p.unidade), unT = t(p.unidade_trib) || un;
        const gtin = t(p.gtin), gtinT = t(p.gtin_trib);
        const eanTrib = unT === un ? (gtin || 'SEM GTIN') : (gtinT || 'SEM GTIN');
        const vUnCom = (l.valor / 100 / q).toFixed(10), vUnTrib = (l.valor / 100 / qt).toFixed(10);
        const nve = (Array.isArray(p.nve) ? p.nve : []).map(t).filter(Boolean);
        const cest = t(p.cest);
        const pr = c.prod || {};
        const gcred = (Array.isArray(pr.gCred) ? pr.gCred : []).map(x => '<gCred>' + el('cCredPresumido', x.cCredPresumido)
            + el('pCredPresumido', Number(x.pCredPresumido).toFixed(4)) + el('vCredPresumido', dec2(x.vCredPresumido)) + '</gCred>').join('');
        const din = (n, v) => (Number(v) > 0 ? el(n, dec2(v)) : '');
        // detExport (exportacao): nDraw? e exportInd tudo ou nada; so com registros (a lista ja vem normalizada e validada)
        const detExp = NOP().normalizarDetExport(l.detExport).map(r => '<detExport>' + (t(r.nDraw) ? el('nDraw', t(r.nDraw)) : '')
            + (t(r.nRE) && t(r.chNFe) && NOP().qExportXml(r.qExport) ? '<exportInd>' + el('nRE', t(r.nRE)) + el('chNFe', t(r.chNFe)) + el('qExport', NOP().qExportXml(r.qExport)) + '</exportInd>' : '') + '</detExport>').join('');
        return '<prod>' + el('cProd', p.id) + el('cEAN', gtin || 'SEM GTIN') + (t(p.cbarra) ? el('cBarra', t(p.cbarra)) : '')
            + el('xProd', txt(l.descricao).slice(0, 120).trim()) + el('NCM', p.ncm) + nve.map(x => el('NVE', x)).join('')
            + (cest ? el('CEST', cest) + (t(p.ind_escala) ? el('indEscala', t(p.ind_escala)) : '') + (t(p.cnpj_fab) ? el('CNPJFab', t(p.cnpj_fab)) : '') : '')
            + (t(pr.cBenef) ? el('cBenef', t(pr.cBenef)) : '') + gcred + (t(p.extipi) ? el('EXTIPI', t(p.extipi)) : '')
            + el('CFOP', l.cfop) + el('uCom', un) + el('qCom', q.toFixed(4)) + el('vUnCom', vUnCom) + el('vProd', dec2(l.valor))
            + el('cEANTrib', eanTrib) + el('uTrib', unT) + el('qTrib', qt.toFixed(4)) + el('vUnTrib', vUnTrib)
            + din('vFrete', l.frete) + din('vSeg', l.seguro) + din('vDesc', l.desconto) + din('vOutro', l.outros)
            + el('indTot', '1') + (t(pr.indBemMovelUsado) ? el('indBemMovelUsado', t(pr.indBemMovelUsado)) : '') + (crt !== 3 && t(p.cativ_sn) ? el('cAtivSN', p.cativ_sn) : '') + detExp + '</prod>';
    }

    // ---------- total/ICMSTot ----------
    // totais: NfeCalculoCore.totais. Opcionais do XSD so saem quando algum item os trouxe (DIFAL, monofasico).
    function icmsTotXml(totais) {
        const T = totais || {};
        const v = Object.assign({}, T);
        const mg = T.monoGrupos || {};
        const grupos = { mono: ['qBCMono', 'vICMSMono'], reten: ['qBCMonoReten', 'vICMSMonoReten'], ret: ['qBCMonoRet', 'vICMSMonoRet'] };
        if (!T.temUFDest) ['vFCPUFDest', 'vICMSUFDest', 'vICMSUFRemet'].forEach(k => { delete v[k]; });
        Object.keys(grupos).forEach(g => {
            if (!mg[g]) grupos[g].forEach(k => { delete v[k]; });
            else v[grupos[g][0]] = Math.round(Number(T[grupos[g][0]]) * 100 + 1e-9);   // quantidade em 2 casas (TDec_1302 recebe x100)
        });
        ['vBC', 'vICMS', 'vICMSDeson', 'vFCP', 'vBCST', 'vST', 'vFCPST', 'vFCPSTRet', 'vProd', 'vFrete', 'vSeg', 'vDesc', 'vII', 'vIPI',
            'vIPIDevol', 'vPIS', 'vCOFINS', 'vOutro', 'vNF'].forEach(k => { if (v[k] === undefined) v[k] = 0; });
        return grupoXml('ICMSTot', v);
    }

    // ---------- IBS/CBS (arvore do XSD) ----------
    // valores: objeto aninhado pelas tags (folha = valor cru; grupo = objeto). Percorre a arvore na ordem do XSD, emite a folha quando ha
    // valor e o no com filhos quando algum descendente saiu; so um ramo por escolha dentro de cada pai (o primeiro que saiu);
    // obrigatorio faltando dentro de no emitido, ou escolha obrigatoria sem ramo, vira Error com o caminho.
    function arvoreXml(no, valores, caminho) {
        const cam = (caminho ? caminho + '/' : '') + no.tag;
        if (!no.filhos) {
            if (!tem(valores)) return '';
            if (/^TDec/.test(no.tipo || '') && !Number.isFinite(Number(valores))) throw new Error('IBS/CBS: o campo ' + cam + ' não tem um valor numérico válido.');
            return '<' + no.tag + '>' + escTxt(G().formatar(no.tipo, valores)) + '</' + no.tag + '>';
        }
        const v = valores && typeof valores === 'object' ? valores : {};
        const saidas = no.filhos.map(f => ({ f, xml: arvoreXml(f, v[f.tag], cam) }));
        const ramo = {};   // escolha.id -> ramo escolhido (o primeiro que saiu)
        saidas.forEach(s => { if (s.f.escolha && s.xml && ramo[s.f.escolha.id] === undefined) ramo[s.f.escolha.id] = s.f.escolha.ramo; });
        const doRamo = s => !s.f.escolha || ramo[s.f.escolha.id] === s.f.escolha.ramo;
        const miolo = saidas.filter(s => s.xml && doRamo(s)).map(s => s.xml).join('');
        if (!miolo) return '';
        saidas.forEach(s => { if (s.f.min >= 1 && !s.xml) throw new Error('IBS/CBS: o campo ' + cam + '/' + s.f.tag + ' é obrigatório.'); });
        const obrig = no.filhos.filter(f => f.escolha && f.escolha.obrig).map(f => f.escolha.id);
        obrig.forEach(id => { if (ramo[id] === undefined) throw new Error('IBS/CBS: informe um dos campos obrigatórios de ' + cam + '.'); });
        return '<' + no.tag + '>' + miolo + '</' + no.tag + '>';
    }

    // calc: NfeCalculoCore.calcularIbsCbs (centavos e percentuais). Sem grupo nem credito (ex.: CST 410) sai so CST/cClassTrib.
    function ibsCbsXml(calc) {
        const c = calc || {};
        if (c.erros && c.erros.length) return { xml: '', erros: c.erros };
        const trib = (x, tagP, tagV, dev) => {
            const o = {}; o[tagP] = x.p;
            if (x.dif) o.gDif = { pDif: x.dif.p, vDif: x.dif.v };
            if (dev) o.gDevTrib = { pDevTrib: dev.p, vDevTrib: dev.v };
            if (x.red) o.gRed = { pRedAliq: x.red.pRed, pAliqEfet: x.red.pEfet };
            o[tagV] = x.v; return o;
        };
        const val = { CST: c.cst, cClassTrib: c.cclasstrib, indDoacao: c.indDoacao };
        const g = c.grupo;
        if (g) {
            const dv = c.devTrib || {};
            const cbs = trib(g.cbs, 'pCBS', 'vCBS', dv.cbs);
            if (c.transicao408) cbs.indTransicao408 = '1';
            if (c.zfmCBS) cbs.gALCZFMCBS = { tpALCZFMCBS: c.zfmCBS.tp, nProcSuframa: c.zfmCBS.nProc, pAliqEfetRegCBS: c.zfmCBS.pAliqEf, vTribRegCBS: c.zfmCBS.vTrib };
            val.gIBSCBS = { vBC: g.vBC, gRedBC: c.redBC, gIBSUF: trib(g.uf, 'pIBSUF', 'vIBSUF', dv.uf), gIBSMun: trib(g.mun, 'pIBSMun', 'vIBSMun', dv.mun), vIBS: g.vIBS, gCBS: cbs };
            if (g.regular) {
                const r = g.regular;
                val.gIBSCBS.gTribRegular = { CSTReg: r.cst, cClassTribReg: r.cclasstrib, pAliqEfetRegIBSUF: r.pUF, vTribRegIBSUF: r.vUF,
                    pAliqEfetRegIBSMun: r.pMun, vTribRegIBSMun: r.vMun, pAliqEfetRegCBS: r.pCBS, vTribRegCBS: r.vCBS };
            }
        }
        if (c.credPres) {
            const cp = c.credPres;
            const parte = x => { if (!x) return undefined; const o = { pCredPres: x.p }; o[x.condSus ? 'vCredPresCondSus' : 'vCredPres'] = x.v; return o; };
            val.gCredPresOper = { vBCCredPres: cp.vBC, cCredPres: cp.cod, xDecPag: cp.xDecPag, gIBSCredPres: parte(cp.ibs), gCBSCredPres: parte(cp.cbs) };
        }
        // grupos por item (3c1): valores ja validados e em centavos; a ordem do XSD e a da arvore
        if (c.transf) val.gTransfCred = { competApur: c.transf.competApur, vIBS: c.transf.vIBS, vCBS: c.transf.vCBS };
        if (c.ajuste) val.gAjusteCompet = { competApur: c.ajuste.competApur, vIBS: c.ajuste.vIBS, vCBS: c.ajuste.vCBS };
        if (c.estorno) val.gEstornoCred = { vIBSEstCred: c.estorno.vIBS, vCBSEstCred: c.estorno.vCBS, dPerda: c.estorno.dPerda };
        if (c.zfm) val.gCredPresIBSZFM = { competApur: c.zfm.competApur, tpCredPresIBSZFM: c.zfm.tp, vCredPresIBSZFM: c.zfm.vCredPres };
        if (c.tribSN) val.gTribSN = { gIBSSN: c.tribSN.ibs ? { pIBSSN: c.tribSN.ibs.p, vIBSSN: c.tribSN.ibs.v } : undefined, gCBSSN: { pCBSSN: c.tribSN.cbs.p, vCBSSN: c.tribSN.cbs.v } };
        try { return { xml: arvoreXml(G().arvore('IBSCBS'), val), erros: [] }; }
        catch (e) { return { xml: '', erros: [erro('ibscbs_incompleto', 'ibscbs', e.message)] }; }
    }

    // tot: NfeCalculoCore.totais(...).ibscbs (somas em centavos). Sempre sai com os obrigatorios (zeros quando nao ha IBS/CBS nos itens).
    function ibsCbsTotXml(tot) {
        const T = tot || {};
        const n = k => Number(T[k]) || 0;
        const val = { vBCIBSCBS: n('vBCIBSCBS'),
            gIBS: { gIBSUF: { vDif: n('vDifUF'), vDevTrib: n('vDevTribUF'), vIBSUF: n('vIBSUF') }, gIBSMun: { vDif: n('vDifMun'), vDevTrib: n('vDevTribMun'), vIBSMun: n('vIBSMun') },
                vIBS: n('vIBS'), vCredPres: n('vCredPresIBS'), vCredPresCondSus: n('vCredPresCondSusIBS') },
            gCBS: { vDif: n('vDifCBS'), vDevTrib: n('vDevTribCBS'), vCBS: n('vCBS'), vCredPres: n('vCredPresCBS'), vCredPresCondSus: n('vCredPresCondSusCBS') },
            gEstornoCred: T.temEstorno ? { vIBSEstCred: n('vIBSEstCred'), vCBSEstCred: n('vCBSEstCred') } : undefined,
            gTribSN: T.temTribSN ? { vIBSSN: n('vIBSSN'), vCBSSN: n('vCBSSN') } : undefined };
        return { xml: arvoreXml(G().arvore('IBSCBSTot'), val) };
    }

    // Imposto Seletivo do item (3c4): v = NotaIsItemCore.paraXml (centavos e textos ja validados) ou null (so os codigos); ordem do XSD (TISDet)
    function isXml(cst, cClass, v) {
        const f = (n, x) => '<' + n + '>' + x + '</' + n + '>';
        let m = f('CSTIS', escTxt(cst)) + f('cClassTribIS', escTxt(cClass));
        if (v) {
            m += f('vBCIS', dec2(v.vBC)) + f('pIS', v.p) + (v.adRem !== undefined ? f('adRemIS', v.adRem) : '')
                + (v.uTrib !== undefined && v.qTrib !== undefined ? f('uTrib', escTxt(v.uTrib)) + f('qTrib', v.qTrib) : '') + f('vIS', dec2(v.v));
        }
        return '<IS>' + m + '</IS>';
    }
    function isTotXml(centavos) { return '<ISTot><vIS>' + dec2(centavos) + '</vIS></ISTot>'; }

    return { grupoXml, icmsXml, ipiXml, impostoDevolXml, pisCofinsXml, stXml, ufDestXml, prodXml, icmsTotXml, arvoreXml, ibsCbsXml, ibsCbsTotXml, isXml, isTotXml, txt, esc: escTxt };
});
