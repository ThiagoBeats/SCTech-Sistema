'use strict';
// Nucleo do XML da NF-e 4.00 (modelo 55) a partir da nota do pedido (NotaPedidoCore.montar). Gera a NF-e SEM assinatura:
// o servidor assina o <infNFe> e embrulha no lote. So funcoes puras — sem DOM, sem db, sem rede, sem relogio, sem aleatorio
// (cNF e dhEmi entram como parametros). Tudo em centavos inteiros; nenhum imposto e recalculado aqui de outro jeito:
// os valores vem de NotaPedidoCore.montar (so IBS/CBS, que o montar nao calcula, sao calculados a partir da aliquota configurada).
// Elementos, ordem e cardinalidade: XSD oficial em servidor/schemas/nfe (leiauteNFe_v4.00 + DFeTiposBasicos_v1.00).
(function (raiz) {

    const FE = typeof require === 'function' ? require('./fiscal-empresa-core.js') : raiz.FiscalEmpresaCore;

    const t = v => String(v == null ? '' : v).trim();
    const soDig = v => String(v == null ? '' : v).replace(/\D/g, '');
    const esc = s => String(s == null ? '' : s)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    // O XSD restringe os textos a Latin-1 (U+0020..U+00FF) sem espaco nas pontas (TString): troca o que sai disso por equivalentes simples.
    const MAPA = { '\u2014': '-', '\u2013': '-', '\u2212': '-', '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u2026': '...', '\u20AC': 'EUR', '\u2022': '-', '\u00A0': ' ' };
    const txt = s => String(s == null ? '' : s)
        .replace(/[\u2014\u2013\u2212\u2018\u2019\u201C\u201D\u2026\u20AC\u2022\u00A0]/g, c => MAPA[c])
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/[^\u0020-\u007E\u00A0-\u00FF]/gu, c => c.normalize('NFD').replace(/[^\u0020-\u007E\u00A0-\u00FF]/gu, '') || '?')
        .replace(/ {2,}/g, ' ').trim();
    const el = (n, v) => '<' + n + '>' + esc(v) + '</' + n + '>';
    const tag = (n, ...filhos) => '<' + n + '>' + filhos.join('') + '</' + n + '>';
    const dec2 = c => Math.floor(Math.abs(c) / 100) + '.' + String(Math.abs(c) % 100).padStart(2, '0');
    const numero = v => { const s = t(v).replace(',', '.'); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
    const pct4 = v => numero(v).toFixed(4);                 // TDec_0302a04: 0 ou 2 a 4 casas
    const arred = x => Math.round(x + 1e-9);

    // Contingencia SVC: SVC-RS (tpEmis 7) para estas UF; as outras 19 usam SVC-AN (tpEmis 6). Mesma tabela de servidor/nfe-ws.js.
    const UF_SVC_RS = ['AM', 'BA', 'GO', 'MA', 'MS', 'MT', 'PE', 'PR'];
    const TPEMIS_SVC = { 'SVC-AN': 6, 'SVC-RS': 7 };
    const tipoSvc = uf => { const u = t(uf).toUpperCase(); return tabela('uf').itens.some(i => i.codigo === u) ? (UF_SVC_RS.includes(u) ? 'SVC-RS' : 'SVC-AN') : null; };

    const HOMOLOG_XNOME = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
    const NS = 'http://www.portalfiscal.inf.br/nfe';

    // Tabelas oficiais tpag e mod_frete (js/tabelas-fiscais): no Node por require, no navegador pela pagina (script da tabela antes deste).
    const tabela = nome => {
        if (typeof require === 'function') { try { return require('./tabelas-fiscais/' + nome + '.js'); } catch (e) { /* cai no global */ } }
        const g = raiz.TabelasFiscais;
        return (g && g[nome]) || { itens: [] };
    };
    const vigenteEm = (i, d) => (!i.inicio || d >= i.inicio) && (!i.fim || d <= i.fim);
    const hojeLocal = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
    const opcoesDe = nome => tabela(nome).itens.filter(i => vigenteEm(i, hojeLocal())).map(i => ({ v: i.codigo, l: i.codigo + ' \u2014 ' + i.descricao }));
    const codigoValeEm = (nome, cod, dataISO) => tabela(nome).itens.some(i => i.codigo === cod && vigenteEm(i, dataISO));
    // tPag: tabela oficial tpag; modFrete: tabela oficial mod_frete
    const TPAG = opcoesDe('tpag');
    // Formas de pagamento que o sistema ja gera (as de antes da tabela oficial). As outras da tabela (20 a 24 e 91) so entram
    // depois que a parte 4 (pagamento) conferir as regras de cada uma.
    const TPAG_SUPORTADOS = ['01', '02', '03', '04', '05', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '90', '99'];
    const MOD_FRETE = opcoesDe('mod_frete');
    const IND_PRES = FE.IND_PRES;                          // enumeracao do XSD (ide/indPres)
    const IPI_TRIB = ['00', '49', '50', '99'];             // CST do IPI que usam IPITrib; os demais, IPINT
    const IBS_COM_GRUPO = ['000', '010', '011'];           // CST do IBS/CBS com gIBSCBS (tributacao normal), sem diferimento/reducao
    const IBS_SEM_GRUPO = ['400', '410'];                  // CST do IBS/CBS sem gIBSCBS (isencao, imunidade)

    // ---------- chave de acesso ----------
    // Mod 11, pesos 2..9 da direita para a esquerda; resto 0 ou 1 -> 0. Caractere alfanumerico (CNPJ) vale ASCII - 48.
    function dv(chave43) {
        const s = t(chave43);
        let soma = 0, peso = 2;
        for (let i = s.length - 1; i >= 0; i--) {
            soma += (s.charCodeAt(i) - 48) * peso;
            peso = peso === 9 ? 2 : peso + 1;
        }
        const r = soma % 11;
        return r < 2 ? 0 : 11 - r;
    }
    // partes: { cUF, aamm, cnpj, mod, serie, nNF, tpEmis, cNF } -> 44 caracteres
    function chave(p) {
        p = p || {};
        const cnpj = t(p.cnpj).toUpperCase();
        const c43 = String(p.cUF).padStart(2, '0') + String(p.aamm).padStart(4, '0')
            + (/^\d+$/.test(cnpj) ? cnpj.padStart(14, '0') : cnpj)
            + String(p.mod).padStart(2, '0') + String(p.serie).padStart(3, '0') + String(p.nNF).padStart(9, '0')
            + String(p.tpEmis) + String(p.cNF).padStart(8, '0');
        if (!/^[0-9]{6}[0-9A-Z]{12}[0-9]{25}$/.test(c43)) throw new Error('Partes da chave inválidas.');
        return c43 + dv(c43);
    }
    // cNF: 8 digitos a partir de um numero aleatorio [0,1) fornecido por quem chama; nunca igual ao nNF
    function novoCnf(nNF, aleatorio) {
        const a = Number(aleatorio);
        let n = Math.floor((Number.isFinite(a) ? Math.min(Math.max(a, 0), 0.99999999) : 0) * 1e8);
        if (n === Number(nNF)) n = (n + 1) % 1e8;
        return String(n).padStart(8, '0');
    }

    // dhEmi com fuso fixo -03:00 (Brasilia), mesma conta da NFS-e: converte o instante e deixa uma margem de 2 min contra relogio adiantado.
    function dataHora(agora) {
        const d = agora instanceof Date && !isNaN(agora) ? agora : new Date();
        const l = new Date(d.getTime() - 3 * 3600 * 1000 - 2 * 60 * 1000);
        const p2 = n => String(n).padStart(2, '0');
        return l.getUTCFullYear() + '-' + p2(l.getUTCMonth() + 1) + '-' + p2(l.getUTCDate())
            + 'T' + p2(l.getUTCHours()) + ':' + p2(l.getUTCMinutes()) + ':' + p2(l.getUTCSeconds()) + '-03:00';
    }

    // ---------- impostos do item ----------
    // Cada funcao devolve o XML do grupo; o que a NF-e ainda nao suporta vai para erros (nada e inventado).
    function icmsXml(l, p, csosn, erros, nome) {
        const orig = el('orig', p.origem);
        const cod = t(p.icms.cod);
        const tr = l.tributos;
        if (csosn) {
            if (cod === '101') return tag('ICMS', tag('ICMSSN101', orig, el('CSOSN', cod), el('pCredSN', pct4(p.icms.p_cred_sn)), el('vCredICMSSN', dec2(tr.cred_sn))));
            if (['102', '103', '300', '400'].includes(cod)) return tag('ICMS', tag('ICMSSN102', orig, el('CSOSN', cod)));
            if (cod === '500') return tag('ICMS', tag('ICMSSN500', orig, el('CSOSN', cod)));
            if (cod === '900') return tag('ICMS', tag('ICMSSN900', orig, el('CSOSN', cod)));
        } else {
            if (cod === '00') return tag('ICMS', tag('ICMS00', orig, el('CST', cod), el('modBC', '3'), el('vBC', dec2(tr.base)), el('pICMS', pct4(p.icms.p_icms)), el('vICMS', dec2(tr.icms))));
            if (cod === '20') return tag('ICMS', tag('ICMS20', orig, el('CST', cod), el('modBC', '3'), el('pRedBC', pct4(p.icms.p_red_bc)), el('vBC', dec2(tr.bc_icms)), el('pICMS', pct4(p.icms.p_icms)), el('vICMS', dec2(tr.icms))));
            if (['40', '41', '50'].includes(cod)) return tag('ICMS', tag('ICMS40', orig, el('CST', cod)));
            if (cod === '60') return tag('ICMS', tag('ICMS60', orig, el('CST', cod)));
            if (cod === '90') return tag('ICMS', tag('ICMS90', orig, el('CST', cod), el('modBC', '3'), el('vBC', dec2(tr.base)), el('pICMS', pct4(p.icms.p_icms)), el('vICMS', dec2(tr.icms))));
        }
        erros.push('Produto fiscal "' + nome + '": o ICMS ' + cod + ' ainda não é gerado no XML da NF-e; fale com o contador.');
        return '';
    }
    function ipiXml(l, p, erros, nome) {
        if (!(p.ipi && p.ipi.usa)) return '';
        const cst = t(p.ipi.cst);
        if (IPI_TRIB.includes(cst)) return tag('IPI', el('cEnq', p.ipi.enq), tag('IPITrib', el('CST', cst), el('vBC', dec2(l.tributos.base)), el('pIPI', pct4(p.ipi.aliq)), el('vIPI', dec2(l.tributos.ipi))));
        if (l.tributos.ipi > 0) erros.push('Produto fiscal "' + nome + '": o IPI CST ' + cst + ' não tributa, mas há alíquota informada; corrija o produto fiscal.');
        return tag('IPI', el('cEnq', p.ipi.enq), tag('IPINT', el('CST', cst)));
    }
    // PIS e COFINS tem a mesma forma (nomes mudam)
    function pisCofinsXml(nome, cst, aliq, valor, l, erros, nomeProd) {
        const tr = l.tributos;
        const g = (suf, ...x) => tag(nome, tag(nome + suf, el('CST', cst), ...x));
        if (cst === '01' || cst === '02') return g('Aliq', el('vBC', dec2(tr.base)), el('p' + nome, pct4(aliq)), el('v' + nome, dec2(valor)));
        if (cst === '03') return g('Qtde', el('qBCProd', (Number(l.quantidade) || 0).toFixed(4)), el('vAliqProd', numero(aliq).toFixed(4)), el('v' + nome, dec2(valor)));
        if (['04', '05', '06', '07', '08', '09'].includes(cst)) return g('NT');
        if (cst === '49' || cst === '99') return g('Outr', el('vBC', '0.00'), el('p' + nome, '0.0000'), el('v' + nome, '0.00'));
        // CST oficial que o gerador ainda nao monta (50 a 98): mensagem clara, nao 'invalido'
        const of = tabela('cst_pis_cofins').itens.find(i => i.codigo === cst);
        if (of) erros.push('Produto fiscal "' + nomeProd + '": ' + nome + ' CST ' + cst + ' — ' + of.descricao + ' ainda não é gerado pelo sistema.');
        else erros.push('Produto fiscal "' + nomeProd + '": ' + nome + ' CST ' + cst + ' inválido.');
        return '';
    }
    // IBS/CBS (so Regime Normal; MEI nao informa; Simples sem opcao pelo regime regular nao exige gIBSCBS)
    function ibsCbsItem(l, p, aliq, erros, nome) {
        const cst = t(p.ibscbs_cst), cc = t(p.cclasstrib);
        const out = { xml: '', bc: 0, uf: 0, mun: 0, cbs: 0 };
        if (!/^\d{3}$/.test(cst) || !/^\d{6}$/.test(cc)) { erros.push('Produto fiscal "' + nome + '": informe o CST e o cClassTrib do IBS/CBS (Regime Normal).'); return out; }
        if (IBS_SEM_GRUPO.includes(cst)) { out.xml = tag('IBSCBS', el('CST', cst), el('cClassTrib', cc)); return out; }
        if (!IBS_COM_GRUPO.includes(cst)) { erros.push('Produto fiscal "' + nome + '": o CST ' + cst + ' do IBS/CBS ainda não é gerado no XML da NF-e; fale com o contador.'); return out; }
        const base = l.tributos.base;
        const v = pct => arred(base * Math.round(numero(pct) * 10000) / 1e6);
        out.bc = base; out.uf = v(aliq.uf); out.mun = v(aliq.mun); out.cbs = v(aliq.cbs);
        out.xml = tag('IBSCBS', el('CST', cst), el('cClassTrib', cc), tag('gIBSCBS', el('vBC', dec2(base)),
            tag('gIBSUF', el('pIBSUF', pct4(aliq.uf)), el('vIBSUF', dec2(out.uf))),
            tag('gIBSMun', el('pIBSMun', pct4(aliq.mun)), el('vIBSMun', dec2(out.mun))),
            el('vIBS', dec2(out.uf + out.mun)),
            tag('gCBS', el('pCBS', pct4(aliq.cbs)), el('vCBS', dec2(out.cbs)))));
        return out;
    }

    // ---------- montagem ----------
    // arg: { montagem (resultado de NotaPedidoCore.montar), destinatario, pedidoId, empresa, numero, serie, cnf, dhEmi (Date ou texto),
    //        ambiente ('homologacao'|'producao'), pagamento: { tPag, indPag, xPag }, frete: { modFrete }, versao,
    //        contingencia?: { tpEmis: 6|7, dhCont (Date ou texto), xJust } -> tpEmis na chave e no ide + dhCont/xJust apos verProc; sem ela, tpEmis 1 }
    function montar(arg) {
        arg = arg || {};
        const m = arg.montagem || {};
        const emp = arg.empresa && typeof arg.empresa === 'object' ? arg.empresa : {};
        const dest = arg.destinatario || {};
        const dados = FE.dadosFiscais(emp);
        const regime = dados.regime;
        const crt = FE.crtDoRegime(regime);
        const nfe = FE.normalizarNfe(emp.nfe);
        const trib = nfe.trib;
        const csosn = regime === 'mei' || regime === 'simples';
        const erros = [];
        const add = x => { if (!erros.includes(x)) erros.push(x); };

        (Array.isArray(m.bloqueios) ? m.bloqueios : []).forEach(add);
        const linhas = Array.isArray(m.linhas) ? m.linhas : [];
        if (!linhas.length) add('O pedido não tem peças para a NF-e.');
        FE.validarNfe(nfe, regime).forEach(add);
        if (!crt) add('Regime tributário não informado: escolha o regime em Dados fiscais da empresa.');
        { const pf = FE.pendenciaFinalidade(nfe.finalidade); if (pf) add(pf); }
        if (!nfe.natureza_operacao) add('Dados da emissão: informe a natureza da operação.');

        const numeroNf = Number(arg.numero), serieN = Number(arg.serie);
        if (!Number.isInteger(numeroNf) || numeroNf < 1 || numeroNf > 999999999) add('Número da NF-e inválido.');
        if (!Number.isInteger(serieN) || serieN < 0 || serieN > 999) add('Série da NF-e inválida.');
        const cnf = t(arg.cnf);
        if (!/^\d{8}$/.test(cnf)) add('Código numérico (cNF) deve ter 8 dígitos.');
        else if (Number(cnf) === numeroNf) add('O código numérico (cNF) não pode ser igual ao número da NF-e.');
        const dhEmi = typeof arg.dhEmi === 'string' ? t(arg.dhEmi) : dataHora(arg.dhEmi);
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[-+]\d{2}:\d{2}$/.test(dhEmi)) add('Data/hora de emissão inválida.');
        const homolog = arg.ambiente !== 'producao';

        // contingencia SVC (opcional): o tpEmis precisa ser o SVC da UF do emitente
        const ct0 = arg.contingencia && typeof arg.contingencia === 'object' ? arg.contingencia : null;
        let tpEmis = 1, dhCont = '', xJust = '';
        if (ct0) {
            const svc = tipoSvc(dados.uf);
            tpEmis = Number(ct0.tpEmis);
            if (tpEmis !== 6 && tpEmis !== 7) { add('Contingência: o tipo de emissão precisa ser 6 (SVC-AN) ou 7 (SVC-RS).'); tpEmis = 1; }
            else if (svc && tpEmis !== TPEMIS_SVC[svc]) { add('Este estado usa a contingência ' + svc + '.'); }
            dhCont = typeof ct0.dhCont === 'string' ? t(ct0.dhCont) : (ct0.dhCont instanceof Date && !isNaN(ct0.dhCont) ? dataHora(ct0.dhCont) : '');
            if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[-+]\d{2}:\d{2}$/.test(dhCont)) add('Contingência: data/hora de entrada na contingência inválida.');
            xJust = txt(ct0.xJust);
            if (Date.parse(dhCont) > Date.parse(dhEmi)) add('Contingência: a data/hora de entrada na contingência não pode ser posterior à emissão.');
            if (xJust.length < 15 || xJust.length > 256) add('Contingência: a justificativa precisa ter de 15 a 256 caracteres.');
        }

        const pag = arg.pagamento || {};
        const dataEmi = dhEmi.slice(0, 10);
        if (!codigoValeEm('tpag', t(pag.tPag), dataEmi)) add('Forma de pagamento: escolha uma opção.');
        else if (!TPAG_SUPORTADOS.includes(t(pag.tPag))) {
            const it = tabela('tpag').itens.find(i => i.codigo === t(pag.tPag));
            add('Forma de pagamento ' + t(pag.tPag) + ' \u2014 ' + (it ? it.descricao : '') + ' ainda n\u00e3o \u00e9 gerada pelo sistema.');
        }
        else if (t(pag.tPag) === '99' && (t(pag.xPag).length < 2 || t(pag.xPag).length > 60)) add('Forma de pagamento "Outros": descreva o meio de pagamento (2 a 60 caracteres).');
        if (pag.indPag != null && t(pag.indPag) !== '' && !['0', '1'].includes(t(pag.indPag))) add('Forma de pagamento: indicador (à vista/a prazo) inválido.');
        const modFrete = t(arg.frete && arg.frete.modFrete) || '9';
        if (!codigoValeEm('mod_frete', modFrete, dataEmi)) add('Frete: escolha uma opção.');

        const ibge = soDig(dados.municipio_ibge);
        const ufEmp = t(dados.uf).toUpperCase(), ufDest = t(dest.uf).toUpperCase();
        if (!/^\d{7}$/.test(ibge)) add('Município do emitente sem código IBGE.');
        const cnpj = t(dados.cnpj).toUpperCase().replace(/[.\/-]/g, '');
        if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) add('CNPJ do emitente inválido.');

        const aliq = { cbs: trib.p_cbs, uf: trib.p_ibs_uf, mun: trib.p_ibs_mun };
        const itens = [];
        const tot = { vBC: 0, ibsBc: 0, ibsUf: 0, ibsMun: 0, cbs: 0 };
        linhas.forEach((l, i) => {
            const p = l.produto;
            const nome = p ? (t(p.descricao) || p.id) : 'item ' + (i + 1);
            if (!p) return;                                   // o bloqueio do montar ja explica
            const tr = l.tributos || {};
            const q = Number(l.quantidade) || 0;
            if (!(q > 0) || !(l.valor > 0)) { add('Item ' + (i + 1) + ': quantidade e valor devem ser maiores que zero.'); return; }
            if (!/^[56]\d{3}$/.test(t(l.cfop))) add('Item ' + (i + 1) + ': CFOP não definido.');
            const vUn = (l.valor / 100 / q).toFixed(10);
            const un = t(p.unidade), unT = t(p.unidade_trib) || un;
            const cest = t(p.cest);
            const prod = tag('prod', el('cProd', p.id), el('cEAN', 'SEM GTIN'), el('xProd', txt(l.descricao).slice(0, 120).trim()), el('NCM', p.ncm),
                cest ? el('CEST', cest) : '', el('CFOP', l.cfop), el('uCom', un), el('qCom', q.toFixed(4)), el('vUnCom', vUn), el('vProd', dec2(l.valor)),
                el('cEANTrib', 'SEM GTIN'), el('uTrib', unT), el('qTrib', q.toFixed(4)), el('vUnTrib', vUn),
                l.desconto > 0 ? el('vDesc', dec2(l.desconto)) : '', el('indTot', '1'),
                crt !== 3 && t(p.cativ_sn) ? el('cAtivSN', p.cativ_sn) : '');
            let ibs = { xml: '' };
            if (crt === 3) {
                ibs = ibsCbsItem(l, p, aliq, erros, nome);
                tot.ibsBc += ibs.bc; tot.ibsUf += ibs.uf; tot.ibsMun += ibs.mun; tot.cbs += ibs.cbs;
            }
            if (['00', '20', '90'].includes(t(p.icms.cod)) && !csosn) tot.vBC += t(p.icms.cod) === '20' ? tr.bc_icms : tr.base;
            const imposto = tag('imposto', icmsXml(l, p, csosn, erros, nome), ipiXml(l, p, erros, nome),
                pisCofinsXml('PIS', t(p.pis.cst), t(p.pis.cst) === '03' ? p.pis.v_aliq_prod : p.pis.aliq, tr.pis, l, erros, nome),
                pisCofinsXml('COFINS', t(p.cofins.cst), t(p.cofins.cst) === '03' ? p.cofins.v_aliq_prod : p.cofins.aliq, tr.cofins, l, erros, nome), ibs.xml);
            itens.push('<det nItem="' + (itens.length + 1) + '">' + prod + imposto + '</det>');
        });

        // destinatario
        const doc = soDig(dest.doc);
        const ie = t(dest.ie).toLowerCase() === 'isento' ? 'ISENTO' : soDig(dest.ie);
        if (ie && ie !== 'ISENTO' && !/^\d{2,14}$/.test(ie)) add('Destinatário: inscrição estadual inválida.');
        const dibge = soDig(dest.ibge);

        if (erros.length) return { ok: false, erros };

        const ct = m.totais || {};
        const vProd = ct.valor, vDesc = ct.desconto;
        const vNF = vProd - vDesc + ct.ipi;                  // vNF = vProd - vDesc + vIPI (sem ST, frete, seguro, outros)
        const cUF = ibge.slice(0, 2);
        const ch = chave({ cUF, aamm: dhEmi.slice(2, 4) + dhEmi.slice(5, 7), cnpj, mod: '55', serie: serieN, nNF: numeroNf, tpEmis, cNF: cnf });
        const cDV = ch.slice(43);

        const endereco = (tg, d, ibgeX, ufX, cep) => tag(tg, el('xLgr', txt(d.rua || d.logradouro).slice(0, 60).trim()), el('nro', txt(d.numero).slice(0, 60).trim()),
            txt(d.complemento) ? el('xCpl', txt(d.complemento).slice(0, 60).trim()) : '', el('xBairro', txt(d.bairro).slice(0, 60).trim()), el('cMun', ibgeX),
            el('xMun', txt(d.cidade || d.municipio).slice(0, 60).trim()), el('UF', ufX), el('CEP', soDig(cep)));

        const ide = tag('ide', el('cUF', cUF), el('cNF', cnf), el('natOp', txt(nfe.natureza_operacao)), el('mod', '55'), el('serie', String(serieN)),
            el('nNF', String(numeroNf)), el('dhEmi', dhEmi), el('tpNF', '1'), el('idDest', ufDest === ufEmp ? '1' : '2'), el('cMunFG', ibge),
            el('tpImp', '1'), el('tpEmis', String(tpEmis)), el('cDV', cDV), el('tpAmb', homolog ? '2' : '1'), el('finNFe', '1'), el('indFinal', '1'),
            el('indPres', trib.ind_pres), el('procEmi', '0'), el('verProc', ('SCTech ' + t(arg.versao)).trim().slice(0, 20)),
            ct0 ? el('dhCont', dhCont) + el('xJust', xJust) : '');

        const emit = tag('emit', el('CNPJ', cnpj), el('xNome', txt(dados.razao_social).slice(0, 60).trim()),
            dados.nome_fantasia ? el('xFant', txt(dados.nome_fantasia).slice(0, 60).trim()) : '',
            endereco('enderEmit', dados, ibge, ufEmp, dados.cep), el('IE', FE.normalizarDados(dados).inscricao_estadual), el('CRT', String(crt)));

        const indIE = ie === 'ISENTO' ? '2' : ie ? '1' : '9';
        const destXml = tag('dest', doc.length === 14 ? el('CNPJ', doc) : el('CPF', doc),
            el('xNome', homolog ? HOMOLOG_XNOME : txt(dest.nome).slice(0, 60).trim()),
            endereco('enderDest', dest, dibge, ufDest, dest.cep), el('indIEDest', indIE), indIE === '1' ? el('IE', ie) : '',
            t(dest.email) ? el('email', t(dest.email).slice(0, 60)) : '');

        const z = '0.00';
        const total = tag('total', tag('ICMSTot', el('vBC', dec2(tot.vBC)), el('vICMS', dec2(ct.icms)), el('vICMSDeson', z), el('vFCP', z), el('vBCST', z),
            el('vST', z), el('vFCPST', z), el('vFCPSTRet', z), el('vProd', dec2(vProd)), el('vFrete', z), el('vSeg', z), el('vDesc', dec2(vDesc)),
            el('vII', z), el('vIPI', dec2(ct.ipi)), el('vIPIDevol', z), el('vPIS', dec2(ct.pis)), el('vCOFINS', dec2(ct.cofins)), el('vOutro', z), el('vNF', dec2(vNF))),
            crt === 3 ? tag('IBSCBSTot', el('vBCIBSCBS', dec2(tot.ibsBc)),
                tag('gIBS', tag('gIBSUF', el('vDif', z), el('vDevTrib', z), el('vIBSUF', dec2(tot.ibsUf))),
                    tag('gIBSMun', el('vDif', z), el('vDevTrib', z), el('vIBSMun', dec2(tot.ibsMun))),
                    el('vIBS', dec2(tot.ibsUf + tot.ibsMun)), el('vCredPres', z), el('vCredPresCondSus', z)),
                tag('gCBS', el('vDif', z), el('vDevTrib', z), el('vCBS', dec2(tot.cbs)), el('vCredPres', z), el('vCredPresCondSus', z))) : '');

        const tPag = t(pag.tPag);
        const pagXml = tag('pag', tag('detPag', t(pag.indPag) !== '' && pag.indPag != null ? el('indPag', t(pag.indPag)) : '', el('tPag', tPag),
            tPag === '99' ? el('xPag', txt(pag.xPag)) : '', el('vPag', tPag === '90' ? z : dec2(vNF))));

        const pid = t(arg.pedidoId != null ? arg.pedidoId : m.pedidoId);
        const infAdic = pid ? tag('infAdic', el('infCpl', txt('Pedido #' + pid))) : '';

        const xml = '<NFe xmlns="' + NS + '"><infNFe Id="NFe' + ch + '" versao="4.00">' + ide + emit + destXml + itens.join('') + total
            + tag('transp', el('modFrete', modFrete)) + pagXml + infAdic + '</infNFe></NFe>';
        return { ok: true, xml, chave: ch };
    }

    const api = { dv, chave, novoCnf, dataHora, montar, tipoSvc, TPEMIS_SVC, TPAG, TPAG_SUPORTADOS, MOD_FRETE, IND_PRES, HOMOLOG_XNOME, esc, txt };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NfeXmlCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
