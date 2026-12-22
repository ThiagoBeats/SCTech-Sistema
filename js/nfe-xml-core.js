'use strict';
// Nucleo do XML da NF-e 4.00 (modelo 55) a partir da nota do pedido (NotaPedidoCore.montar). Gera a NF-e SEM assinatura:
// o servidor assina o <infNFe> e embrulha no lote. So funcoes puras — sem DOM, sem db, sem rede, sem relogio, sem aleatorio
// (cNF e dhEmi entram como parametros). Tudo em centavos inteiros; nenhum imposto e recalculado aqui de outro jeito:
// os valores vem de NotaPedidoCore.montar (inclusive o IBS/CBS, calculado de l.calculo.ibscbs).
// Elementos, ordem e cardinalidade: XSD oficial em servidor/schemas/nfe (leiauteNFe_v4.00 + DFeTiposBasicos_v1.00).
(function (raiz) {

    const FE = typeof require === 'function' ? require('./fiscal-empresa-core.js') : raiz.FiscalEmpresaCore;
    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;

    const t = v => String(v == null ? '' : v).trim();
    const soDig = v => String(v == null ? '' : v).replace(/\D/g, '');
    // Textos e escape do XML ficam em NfeXmlImpostosCore (mesma regra de Latin-1 do XSD); resolvidos na hora do uso.
    const II = () => (typeof require === 'function' ? require('./nfe-xml-impostos-core.js') : raiz.NfeXmlImpostosCore);
    const NC = () => (typeof require === 'function' ? require('./nfe-calculo-core.js') : raiz.NfeCalculoCore);
    const NO = () => (typeof require === 'function' ? require('./nota-operacao-core.js') : raiz.NotaOperacaoCore);
    const NR = () => (typeof require === 'function' ? require('./nota-item-ref-core.js') : raiz.NotaItemRefCore);
    const NIS = () => (typeof require === 'function' ? require('./nota-is-item-core.js') : raiz.NotaIsItemCore);
    const PG = () => (typeof require === 'function' ? require('./nota-pagamento-core.js') : raiz.NotaPagamentoCore);
    const CB = () => (typeof require === 'function' ? require('./nota-cobranca-core.js') : raiz.NotaCobrancaCore);
    const NV = () => (typeof require === 'function' ? require('./nfe-validacao-core.js') : raiz.NfeValidacaoCore);
    const NT = () => (typeof require === 'function' ? require('./nota-transporte-core.js') : raiz.NotaTransporteCore);
    const esc = s => II().esc(s);
    const txt = s => II().txt(s);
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
    const MOD_FRETE = opcoesDe('mod_frete');
    const IND_PRES = FE.IND_PRES;                          // enumeracao do XSD (ide/indPres)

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
        const cnpj = t(p.cnpj).replace(/[a-z]/g, c => c.toUpperCase());   // so ASCII: ß nao vira letra valida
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

    // ---------- montagem ----------
    // Guarda: cada campo do ICMSTot deve ser a soma do campo de mesmo nome nos det emitidos (escopo: o grupo do imposto no det).
    // Devolve o nome da primeira tag que nao confere, ou ''.
    const CONFERE = [['vBC', 'ICMS', 'vBC'], ['vICMS', 'ICMS', 'vICMS'], ['vICMSDeson', 'ICMS', 'vICMSDeson'], ['vFCP', 'ICMS', 'vFCP'],
        ['vBCST', 'ICMS', 'vBCST'], ['vST', 'ICMS', 'vICMSST'], ['vFCPST', 'ICMS', 'vFCPST'], ['vFCPSTRet', 'ICMS', 'vFCPSTRet'], ['vIPI', 'IPI', 'vIPI'],
        ['vPIS', 'PIS', 'vPIS'], ['vCOFINS', 'COFINS', 'vCOFINS'], ['vFCPUFDest', 'ICMSUFDest', 'vFCPUFDest'], ['vICMSUFDest', 'ICMSUFDest', 'vICMSUFDest'],
        ['vICMSUFRemet', 'ICMSUFDest', 'vICMSUFRemet'],
        ['vIPIDevol', 'impostoDevol', 'vIPIDevol'],
        ['vICMSMono', 'ICMS', 'vICMSMono'], ['vICMSMonoReten', 'ICMS', 'vICMSMonoReten'], ['vICMSMonoRet', 'ICMS', 'vICMSMonoRet']];
    // qBCMono, qBCMonoReten e qBCMonoRet ficam fora da guarda: no det sao TDec_1104v (4 casas) e no total TDec_1302 (2 casas), entao nao ha soma exata a comparar.
    // IBSCBSTot x det: [tag do total, tags do det somadas], escopo <IBSCBS> do det e <IBSCBSTot> do total (a soma pega todas as ocorrencias)
    const CONFERE_IBS = ['vBCIBSCBS', 'vIBSUF', 'vIBSMun', 'vIBS', 'vCBS', 'vDif', 'vCredPres', 'vCredPresCondSus', 'vIBSEstCred', 'vCBSEstCred', 'vIBSSN', 'vCBSSN'];
    // gTransfCred e gAjusteCompet tem <vIBS> e <vCBS> proprios, que o XSD nao leva a nenhum total: saem do <IBSCBS> antes da soma
    const SEM_TRANSF_AJUSTE = x => x.replace(/<gTransfCred>.*?<\/gTransfCred>/g, '').replace(/<gAjusteCompet>.*?<\/gAjusteCompet>/g, '');
    const DET_IBS = { vBCIBSCBS: 'vBC' };
    // Rejeicoes 564 (vProd), 537 (vDesc), 601 (vII) e 610 (vNF) contra o XML ja gerado: le de cada det os valores que o leiaute manda somar
    // e compara com o ICMSTot. Devolve as mensagens (vazio = confere). Os termos que o ICMSTot traz saem dele; os condicionais, dos det.
    // Leitores de centavos do XML ja gerado: cs le o primeiro <tg>0.00</tg> do trecho (0 se nao houver); grupo devolve o primeiro <g>...</g>.
    const cs = (xml, tg) => { const m = new RegExp('<' + tg + '>([0-9]+\\.[0-9]{2})</' + tg + '>').exec(xml); return m ? Math.round(Number(m[1]) * 100) : 0; };
    const grupo = (d, g) => { const m = new RegExp('<' + g + '>.*?</' + g + '>').exec(d); return m ? m[0] : ''; };
    const fmtR = c => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');
    // Parcelas do leiaute lidas do proprio det (centavos), em comum com a 1105: os termos condicionais (vICMSDeson com indDeduzDeson=1,
    // PISST/COFINSST com indSoma=1) ja vem filtrados; "deson", "pisSt" e "cofSt" sao os valores que entram na soma.
    function parcelasDet(d) {
        const prod = grupo(d, 'prod'), icms = grupo(d, 'ICMS'), pst = grupo(d, 'PISST'), cst = grupo(d, 'COFINSST');
        return {
            vProd: cs(prod, 'vProd'), vDesc: cs(prod, 'vDesc'), vFrete: cs(prod, 'vFrete'), vSeg: cs(prod, 'vSeg'), vOutro: cs(prod, 'vOutro'),
            vII: cs(grupo(d, 'II'), 'vII'), vICMSST: cs(icms, 'vICMSST'), vFCPST: cs(icms, 'vFCPST'), vICMSMonoReten: cs(icms, 'vICMSMonoReten'),
            vIPI: cs(grupo(d, 'IPI'), 'vIPI'), vIPIDevol: cs(grupo(d, 'impostoDevol'), 'vIPIDevol'),
            deson: icms.includes('<indDeduzDeson>1</indDeduzDeson>') ? cs(icms, 'vICMSDeson') : 0,
            pisSt: pst.includes('<indSomaPISST>1</indSomaPISST>') ? cs(pst, 'vPIS') : 0,
            cofSt: cst.includes('<indSomaCOFINSST>1</indSomaCOFINSST>') ? cs(cst, 'vCOFINS') : 0
        };
    }
    function conferirNota(dets, icmsTotXml) {
        const fmt = fmtR;
        let sProd = 0, sDesc = 0, sII = 0, sDeson = 0, sPisSt = 0, sCofSt = 0, temMonoReten = false;
        dets.forEach(d => {
            const p = parcelasDet(d);
            sProd += p.vProd; sDesc += p.vDesc; sII += p.vII; sDeson += p.deson; sPisSt += p.pisSt; sCofSt += p.cofSt;
            if (p.vICMSMonoReten > 0) temMonoReten = true;
        });
        const fim = ' (rejeição ';
        const sufixo = '). Erro interno do sistema; avise o suporte.';
        const out = [];
        const tot = tg => cs(icmsTotXml, tg);
        if (tot('vProd') !== sProd) out.push('Total da nota: o total dos produtos (vProd, ' + fmt(tot('vProd')) + ') difere da soma dos itens (' + fmt(sProd) + ')' + fim + '564' + sufixo);
        if (tot('vDesc') !== sDesc) out.push('Total da nota: o total de descontos (vDesc, ' + fmt(tot('vDesc')) + ') difere da soma dos itens (' + fmt(sDesc) + ')' + fim + '537' + sufixo);
        if (tot('vII') !== sII) out.push('Total da nota: o total do imposto de importação (vII, ' + fmt(tot('vII')) + ') difere da soma dos itens (' + fmt(sII) + ')' + fim + '601' + sufixo);
        // NAO CONFIRMADO: a formula oficial da 610 soma vICMSMonoReten, mas o totais.vNF deste sistema deixa esse termo de fora de proposito
        // (pendencia com o contador, ver pendencias do modulo fiscal); ate a resposta, a 610 nao e conferida quando algum item traz vICMSMonoReten.
        if (!temMonoReten) {
            const esperado = tot('vProd') - tot('vDesc') - sDeson + tot('vST') + tot('vFCPST') + tot('vICMSMonoReten') + tot('vFrete') + tot('vSeg') + tot('vOutro') + tot('vII')
                + tot('vIPI') + tot('vIPIDevol') + sPisSt + sCofSt;
            if (tot('vNF') !== esperado) out.push('Total da nota: o valor da nota (vNF, ' + fmt(tot('vNF')) + ') difere da fórmula oficial (' + fmt(esperado) + ')' + fim + '610' + sufixo);
        }
        return out;
    }
    // 1105 (vItem de cada det = soma das parcelas do proprio det) e 1094 (vNFTot = soma exata dos vItem). Sem vItem e sem vNFTot: nada a conferir.
    function conferirVItem(dets, totalXml) {
        const out = [], sufixo = '). Erro interno do sistema; avise o suporte.';
        let somaVItem = 0;
        (dets || []).forEach((d, i) => {
            const m = /<vItem>([0-9]+\.[0-9]{2})<\/vItem>/.exec(d);
            if (!m) return;
            const vi = Math.round(Number(m[1]) * 100); somaVItem += vi;
            const p = parcelasDet(d);
            const esperado = p.vProd - p.vDesc - p.deson + p.vICMSST + p.vFCPST + p.vICMSMonoReten + p.vFrete + p.vSeg + p.vOutro + p.vII + p.vIPI + p.vIPIDevol + p.pisSt + p.cofSt;
            if (vi !== esperado) { const n = /<det nItem="(\d+)"/.exec(d); out.push('Item ' + (n ? n[1] : i + 1) + ': o valor total do item (vItem, ' + fmtR(vi) + ') difere da soma dos valores que o compõem (' + fmtR(esperado) + ') (rejeição 1105' + sufixo); }
        });
        if (/<vNFTot>/.test(totalXml || '')) {
            const t = cs(totalXml, 'vNFTot');
            if (t !== somaVItem) out.push('Total da nota: vNFTot (' + fmtR(t) + ') difere da soma dos vItem (' + fmtR(somaVItem) + ') (rejeição 1094' + sufixo);
        }
        return out;
    }
    function conferirTotais(dets, icmsTotXml, ibsTotXml, isTotXml) {
        const cents = cs;
        for (const [tagTot, grupo, tagDet] of CONFERE) {
            let soma = 0;
            dets.forEach(d => {
                const g = new RegExp('<' + grupo + '>.*?</' + grupo + '>').exec(d);
                if (g) { const re = new RegExp('<' + tagDet + '>([0-9]+\\.[0-9]{2})</' + tagDet + '>', 'g'); let x; while ((x = re.exec(g[0]))) soma += Math.round(Number(x[1]) * 100); }
            });
            if (cents(icmsTotXml, tagTot) !== soma) return tagTot;
        }
        if (ibsTotXml !== undefined) {
            const somaTags = (xml, tg) => { let s = 0, x; const re = new RegExp('<' + tg + '>([0-9]+\\.[0-9]{2})</' + tg + '>', 'g'); while ((x = re.exec(xml))) s += Math.round(Number(x[1]) * 100); return s; };
            for (const tagTot of CONFERE_IBS) {
                let soma = 0;
                dets.forEach(d => { const g = /<IBSCBS>.*?<\/IBSCBS>/.exec(d); if (g) soma += somaTags(SEM_TRANSF_AJUSTE(g[0]), DET_IBS[tagTot] || tagTot); });
                if (somaTags(ibsTotXml, tagTot) !== soma) return tagTot;
            }
            // vDevTrib existe nos tres escopos (gIBSUF, gIBSMun, gCBS): cada um confere com o do mesmo escopo, nunca os tres juntos
            for (const esc of ['gIBSUF', 'gIBSMun', 'gCBS']) {
                const dentro = xml => { const m = new RegExp('<' + esc + '>.*?</' + esc + '>').exec(xml); return m ? somaTags(m[0], 'vDevTrib') : 0; };
                let soma = 0;
                dets.forEach(d => { const g = /<IBSCBS>.*?<\/IBSCBS>/.exec(d); if (g) soma += dentro(SEM_TRANSF_AJUSTE(g[0])); });
                if (dentro(ibsTotXml) !== soma) return 'vDevTrib (' + esc + ')';
            }
        }
        // ISTot x det (3c4): a soma dos <vIS> de cada <IS> do det confere com o <vIS> do <ISTot>
        if (isTotXml !== undefined) {
            const somaVis = xml => { let s = 0, x; const re = /<vIS>([0-9]+\.[0-9]{2})<\/vIS>/g; while ((x = re.exec(xml))) s += Math.round(Number(x[1]) * 100); return s; };
            let soma = 0;
            dets.forEach(d => { const g = /<IS>.*?<\/IS>/.exec(d); if (g) soma += somaVis(g[0]); });
            if (somaVis(isTotXml) !== soma) return 'vIS';
        }
        return '';
    }

    // NFref (ide, depois de dhCont/xJust): um grupo por referencia, na ordem informada; campos como no XSD (cUF, AAMM, CNPJ|CPF, IE, mod, serie, nNF, nECF, nCOO)
    function nfrefXml(r) {
        const s = k => t(r[k]);
        let miolo;
        if (r.tipo === 'refNFe' || r.tipo === 'refNFeSig' || r.tipo === 'refCTe') miolo = el(r.tipo, s('chave'));
        else if (r.tipo === 'refNF') miolo = tag('refNF', el('cUF', s('cUF')), el('AAMM', s('aamm')), el('CNPJ', CC.normalizar(r.cnpj)), el('mod', s('mod')), el('serie', s('serie')), el('nNF', s('nNF')));
        else if (r.tipo === 'refNFP') miolo = tag('refNFP', el('cUF', s('cUF')), el('AAMM', s('aamm')), CC.normalizar(r.cnpj) ? el('CNPJ', CC.normalizar(r.cnpj)) : el('CPF', soDig(r.cpf)),
            el('IE', s('ie')), el('mod', s('mod')), el('serie', s('serie')), el('nNF', s('nNF')));
        else miolo = tag('refECF', el('mod', s('mod')), el('nECF', s('nECF')), el('nCOO', s('nCOO')));
        return tag('NFref', miolo);
    }
    // 'AAAA-MM-DDTHH:MM[:SS]' da tela -> com segundos e fuso -03:00 (o mesmo do dhEmi)
    const dhSaida = s => (s.length === 16 ? s + ':00' : s) + '-03:00';

    // arg: { montagem (resultado de NotaPedidoCore.montar), destinatario, pedidoId, empresa, numero, serie, cnf, dhEmi (Date ou texto),
    //        ambiente ('homologacao'|'producao'), pagamento: { tPag, indPag, xPag }, frete: Frete de NotaTransporteCore (o { modFrete } antigo vale), versao,
    //        operacao?: op normalizado de NotaOperacaoCore (natOp, finNFe, tpNF, indFinal, indPres, indIEDest, dhSaiEnt, indIntermed, intermed, nfref); sem ele, a venda de sempre
    //        linhas[i].devolucao?: { pDevol, vIPIDevol (centavos) } -> impostoDevol (so finNFe 4)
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
        const geraIbs = FE.geraIbsCbs(regime, nfe);
        const trib = nfe.trib;
        const erros = [];
        const add = x => { if (!erros.includes(x)) erros.push(x); };

        (Array.isArray(m.bloqueios) ? m.bloqueios : []).forEach(add);
        const linhas = Array.isArray(m.linhas) ? m.linhas : [];
        if (!linhas.length) add('O pedido não tem peças para a NF-e.');
        FE.validarNfe(nfe, regime).forEach(add);
        if (!crt) add('Regime tributário não informado: escolha o regime em Dados fiscais da empresa.');
        { const pf = FE.pendenciaFinalidadeEmpresa(nfe.finalidade); if (pf) add(pf); }
        const opNota = arg.operacao && typeof arg.operacao === 'object' ? NO().normalizar(arg.operacao) : null;
        if (!opNota && !nfe.natureza_operacao) add('Dados da emissão: informe a natureza da operação.');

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

        const pag = PG().normalizar(arg.pagamento);
        const dataEmi = dhEmi.slice(0, 10);
        const finPag = opNota ? opNota.finNFe : '1';
        PG().validarLinhas(pag, { dataEmi, finNFe: finPag }).forEach(add);
        const cobr = CB().normalizar(arg.cobranca);
        CB().validar(cobr, { dataEmi }).forEach(add);
        const modFrete = t(arg.frete && arg.frete.modFrete) || '9';
        if (!codigoValeEm('mod_frete', modFrete, dataEmi)) add('Frete: escolha uma opção.');

        const ibge = soDig(dados.municipio_ibge);
        const ufEmp = t(dados.uf).toUpperCase(), ufDest = t(dest.uf).toUpperCase();
        if (!/^\d{7}$/.test(ibge)) add('Município do emitente sem código IBGE.');
        const cnpj = t(dados.cnpj).replace(/[a-z]/g, c => c.toUpperCase()).replace(/[.\/-]/g, '');
        if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj)) add('CNPJ do emitente inválido.');

        // a operacao do calculo vem da montagem (m.operacao, a que calculou os itens); sem ela, e derivada aqui pela mesma funcao
        const esperada = opNota ? NO().paraCalculo(opNota, { ufEmit: ufEmp, ufDest, ie: dest.ie }) : null;
        const op = m.operacao && m.operacao.idDest ? m.operacao : (esperada || NC().operacao({ ufEmit: ufEmp, ufDest, ie: dest.ie }));
        const MSG_DIFAL = n => 'Item ' + n + ': o cálculo do item não confere com a operação da nota (DIFAL). Monte a nota de novo.';
        const opDiverge = !!esperada && ['idDest', 'indFinal', 'indIEDest', 'tpNF'].some(k => (k === 'idDest' && !(ufEmp && ufDest) ? false : op[k] !== esperada[k]));   // sem UF ha a mensagem da UF; idDest nao se compara
        // destinatario no exterior (UF EX): sem operacao, vale a operacao vazia (pede o pais), nunca um XML de estrangeiro sem pais
        const exterior = ufDest === NO().UF_EXTERIOR;
        const opEx = opNota || (exterior ? NO().normalizar({}) : null);
        if (opEx) NO().validarExterior(opEx, { ufDest, data: dataEmi }).forEach(add);
        if (opNota) {
            NO().validar(opNota, { ie: dest.ie, dhEmi, exterior }).forEach(add);
            NO().validarNfref(opNota.nfref, {}).forEach(add);
            NO().validarExporta(opNota, { idDest: ufEmp && ufDest ? op.idDest : '' }).forEach(add);
            NO().validarReforma(opNota, { idDest: ufEmp && ufDest ? op.idDest : '', exterior, data: dataEmi }).forEach(add);
            if (opNota.tpNF === '0' && op.idDest === '2' && op.indFinal === '1' && op.indIEDest === '9') add('Devolução interestadual a consumidor final: o DIFAL da devolução ainda não é gerado pelo sistema; fale com o contador.');
        }
        // transporte (4b): formato e regras cruzadas com a operacao (868, 846, 848); a modalidade segue na checagem de cima (vigencia na data)
        const frete = NT().normalizar(arg.frete);
        const ctxTransp = { idDest: ufEmp && ufDest ? op.idDest : '', tpNF: opNota ? opNota.tpNF : '1', emitenteDoc: cnpj, destinatarioDoc: CC.normalizar(dest.doc) };
        NT().validar(frete, ctxTransp).filter(m => m !== 'Transporte: escolha a modalidade do frete.').forEach(add);
        if (/^[0-9]{7}$/.test(frete.retTransp.cMunFG)) {
            const mun = tabela('municipios').itens;
            if (mun.length && !mun.some(i => i.codigo === frete.retTransp.cMunFG)) add('Transporte: retenção de ICMS: o município ' + frete.retTransp.cMunFG + ' não existe na tabela oficial do IBGE (rejeição 288).');
        }
        const finNota = opNota ? opNota.finNFe : '1';
        const aliqEmpresaInvalida = FE.validarNfe(nfe, regime).some(m => /alíquota/.test(m));
        const detXml = (d, n, vItemXml) => '<det nItem="' + n + '">' + d.prod + d.imposto + d.devolXml + d.infAd + vItemXml + d.dfeRef + d.pagItem + '</det>';
        const itens = [];
        const linhasTot = [];
        const partesDet = [];   // as partes de cada det: a juncao e depois do laco, quando se sabe se a nota leva vItem
        let temIs = false, somaIs = 0;   // Imposto Seletivo (3c4): ha IS em algum item e a soma dos vIS em centavos
        linhas.forEach((l, i) => {
            const p = l.produto, nIt = l.nItem || i + 1;   // numero do item da ORIGINAL na devolucao parcial
            const nome = p ? (t(p.descricao) || p.id) : 'item ' + (i + 1);
            if (!p) return;                                   // o bloqueio do montar ja explica
            const q = Number(l.quantidade) || 0;
            if (!(q > 0) || !(l.valor > 0)) { add('Item ' + nIt + ': quantidade e valor devem ser maiores que zero.'); return; }
            if (opNota) { const e = NO().validarCfop({ item: nIt, cfop: l.cfop, tabela: tabela('cfop'), data: dataEmi, tpNF: opNota.tpNF, idDest: ufEmp && ufDest ? op.idDest : '' }); if (e) add(e); }   // sem UF so ha a mensagem da UF: nada de "interestadual"
            else if (!/^[56]\d{3}$/.test(t(l.cfop))) add('Item ' + nIt + ': CFOP não definido.');
            if (l.detExport) NO().validarDetExport(l.detExport, { item: nIt }).forEach(add);
            if (opNota && (l.refItem || l.pagAntecipado)) NR().validar({ ref: l.refItem, pag: l.pagAntecipado }, { item: nIt, refItens: opNota.refItens === '1' }).forEach(add);
            // Imposto Seletivo digitado (3c4): revalidado aqui, como o refItem; o numero do item e o da nota
            let isErros = 0;
            if (l.isItem) NIS().validar(l.isItem, { item: nIt, temIs: NIS().produtoTemIs(p) }).forEach(m => { isErros++; add(m); });
            // impostoDevol: so em nota de devolucao (finNFe 4); o IPI devolvido e o digitado, nunca calculado aqui
            let devolXml = '', vIPIDevol = 0;
            if (l.devolucao && typeof l.devolucao === 'object') {
                if (finNota !== '4') { add('Item ' + nIt + ': o IPI devolvido só vale em nota de devolução.'); return; }
                const r = II().impostoDevolXml({ pDevol: l.devolucao.pDevol, vIPIDevol: l.devolucao.vIPIDevol });
                if (r.erros.length) { r.erros.forEach(e => add('Item ' + nIt + ': ' + e.mensagem)); return; }
                devolXml = r.xml; vIPIDevol = Math.round(Number(l.devolucao.vIPIDevol));
            }
            // calculo do item: vem de NotaPedidoCore.montar (l.calculo); aqui nada e recalculado. A IE invalida do destinatario e avisada uma vez, abaixo.
            const calc = l.calculo;
            if (!calc) { add('Item ' + nIt + ': a nota do pedido veio sem o cálculo dos impostos.'); return; }
            const errosItem = (calc.erros || []).filter(e => e.codigo !== 'ie_invalida');
            // os erros dos valores da reforma por item (ibs_item) ja trazem o numero do item: entram como estao
            if (errosItem.length) { errosItem.forEach(e => add(e.codigo === 'ibs_item' ? e.mensagem : 'Produto fiscal "' + nome + '": ' + e.mensagem)); return; }
            // guarda: o DIFAL do item (ICMSUFDest) tem de bater com a operacao do cabecalho (idDest, indFinal, indIEDest, tpNF); so depois dos erros do proprio calculo
            if (opDiverge || !!calc.ufdest !== NC().exigeDifal(op)) { add(MSG_DIFAL(nIt)); return; }
            const I = II();
            const parte = r => { (r.erros || []).forEach(e => add('Produto fiscal "' + nome + '": ' + e.mensagem)); return r.xml; };
            const prod = I.prodXml(l, p, calc, crt);
            // IBS/CBS conforme FiscalEmpresaCore.geraIbsCbs (Regime Normal, ou Simples/excesso de sublimite com tpRegimeIBSCBS 1; nunca MEI); sem calculo (empresa sem aliquota valida) a falha ja esta nos erros da empresa
            let ibs = '';
            if (geraIbs) {
                if (calc.ibscbs) ibs = parte(I.ibsCbsXml(calc.ibscbs));
                else if (!aliqEmpresaInvalida) add('Item ' + nIt + ': a nota do pedido veio sem o cálculo do IBS/CBS.');
            }
            let isXml = '';
            if (NIS().produtoTemIs(p)) {
                const v = l.isItem && !isErros ? NIS().paraXml(l.isItem) : null;
                isXml = I.isXml(t(p.cst_is), t(p.cclasstrib_is), v);
                temIs = true; if (v) somaIs += v.v;
            }
            const imposto = tag('imposto', parte(I.icmsXml(calc.icms)), calc.ipi ? parte(I.ipiXml(calc.ipi)) : '',
                parte(I.pisCofinsXml('PIS', calc.pis)), calc.pisst ? parte(I.stXml('PISST', calc.pisst.valores)) : '',
                parte(I.pisCofinsXml('COFINS', calc.cofins)), calc.cofinsst ? parte(I.stXml('COFINSST', calc.cofinsst.valores)) : '',
                calc.ufdest ? parte(I.ufDestXml(calc.ufdest.valores)) : '', isXml, ibs);
            const infAd = t(p.inf_ad_prod) ? el('infAdProd', txt(p.inf_ad_prod).slice(0, 500).trim()) : '';
            linhasTot.push({ cfop: l.cfop, valor: l.valor, desconto: l.desconto, frete: l.frete, seguro: l.seguro, outros: l.outros, calculo: calc, vIPIDevol });
            // 3c3: itens da nota original (so com refItens) e pagamento antecipado do item; a ordem e a do XSD (depois do infAdProd)
            const dfeRef = opNota && opNota.refItens === '1'
                ? tag('DFeReferenciado', el('chaveAcesso', opNota.origem ? opNota.origem.chave : ''), el('nItem', String(nIt)), l.refItem && l.refItem.indRefPerda ? el('indRefPerda', l.refItem.indRefPerda) : '') : '';
            const pagItem = opNota && l.pagAntecipado && l.pagAntecipado.length ? tag('gPagAntecipado', ...l.pagAntecipado.map(k => tag('gRefNFe', el('refNFe', k)))) : '';
            partesDet.push({ prod, imposto, devolXml, infAd, dfeRef, pagItem });
            itens.push(detXml(partesDet[partesDet.length - 1], itens.length + 1, ''));
        });

        // destinatario
        const doc = CC.normalizar(dest.doc);
        const ie = t(dest.ie).toLowerCase() === 'isento' ? 'ISENTO' : soDig(dest.ie);
        if (op.indIEDest === null || ie && ie !== 'ISENTO' && !/^\d{2,14}$/.test(ie)) add('Destinatário: inscrição estadual inválida.');
        const dibge = soDig(dest.ibge);

        // regras cruzadas da nota inteira (255, 321, 864, 794; a 316 so depois da chave)
        const refsNv = opNota ? opNota.nfref.map(r => ({ tipo: r.tipo, chave: r.chave, mod: r.mod })) : [];
        const argNv = { finNFe: finNota, indPres: opNota ? opNota.indPres : trib.ind_pres, refs: refsNv, cfops: linhas.map(l => l.cfop) };
        NV().validarCruzadas(argNv).forEach(add);
        if (erros.length) return { ok: false, erros };

        // totais: somados dos MESMOS calculos que geraram os det (o det e o total nunca divergem)
        const tt = NC().totais(linhasTot);
        const vNF = tt.vNF;
        // frete, seguro e outras despesas do cabecalho tem de ser a soma dos itens (535, 536, 604); o vNF (610) vem da formula oficial dos mesmos itens
        [['vFrete', 'frete'], ['vSeg', 'seguro'], ['vOutro', 'outras despesas']].forEach(([k, nome]) => {
            const c = NT().centavos(frete[k]);
            if (c !== null && frete[k] !== '' && c !== tt[k]) add('Frete: a soma dos itens (R$ ' + dec2(tt[k]).replace('.', ',') + ') deve ser igual ao total de ' + nome + ' (R$ ' + dec2(c).replace('.', ',') + ') (rejeições 535/536/604).');
        });
        PG().validarTotais(pag, { vNF, finNFe: finPag, dataEmi }).forEach(add);
        const icmsTot = II().icmsTotXml(tt);
        icmsTot.erros.forEach(e => add(e.mensagem));
        const ibsTot = geraIbs ? II().ibsCbsTotXml(tt.ibscbs) : null;
        const isTot = temIs ? II().isTotXml(somaIs) : '';
        { const falha = conferirTotais(itens, icmsTot.xml, ibsTot ? ibsTot.xml : undefined, temIs ? isTot : undefined); if (falha) add('Erro interno: total da nota não confere com os itens (' + falha + ').'); }
        conferirNota(itens, icmsTot.xml).forEach(add);
        // vItem (NT 2026.008) e vNFTot: opcional ate 2027, so se o contador ligar (trib.informar_vitem) e com gIBSCBS, ate 2026 e sem item dispensado (importacao CFOP 3 ou monofasico retido); senao o XML e o de hoje
        let vNFTotXml = '';
        if (nfe.trib.informar_vitem === '1' && itens.some(d => d.includes('<gIBSCBS>')) && NC().vigenciaVItem(dhEmi) && !NC().vItemDispensado(linhasTot)) {
            const cents = linhasTot.map(l => Math.round(NC().vItem(l)));
            const soma = cents.reduce((a, b) => a + b, 0);
            if (soma !== vNF) add('Erro interno: a soma dos vItem (R$ ' + dec2(soma).replace('.', ',') + ') não confere com o valor total da nota (R$ ' + dec2(vNF).replace('.', ',') + ').');
            else { cents.forEach((c, i) => { itens[i] = detXml(partesDet[i], i + 1, el('vItem', dec2(c))); }); vNFTotXml = el('vNFTot', dec2(soma)); }
        }
        conferirVItem(itens, vNFTotXml).forEach(add);
        if (erros.length) return { ok: false, erros };
        const cUF = ibge.slice(0, 2);
        const ch = chave({ cUF, aamm: dhEmi.slice(2, 4) + dhEmi.slice(5, 7), cnpj, mod: '55', serie: serieN, nNF: numeroNf, tpEmis, cNF: cnf });
        const cDV = ch.slice(43);
        NV().validarCruzadas(Object.assign({}, argNv, { chave: ch })).filter(m => /rejeição 316/.test(m)).forEach(add);
        if (erros.length) return { ok: false, erros };

        // pais (so o destinatario no exterior): sem CEP, com cPais e xPais (descricao da tabela paises) depois da UF
        const endereco = (tg, d, ibgeX, ufX, cep, pais) => tag(tg, el('xLgr', txt(d.rua || d.logradouro).slice(0, 60).trim()), el('nro', txt(d.numero).slice(0, 60).trim()),
            txt(d.complemento) ? el('xCpl', txt(d.complemento).slice(0, 60).trim()) : '', el('xBairro', txt(d.bairro).slice(0, 60).trim()), el('cMun', ibgeX),
            el('xMun', txt(d.cidade || d.municipio).slice(0, 60).trim()), el('UF', ufX), pais ? '' : el('CEP', soDig(cep)),
            pais ? el('cPais', pais.cPais) + el('xPais', txt(pais.xPais).slice(0, 60).trim()) : '');

        const natOp = opNota ? opNota.natOp : nfe.natureza_operacao;
        const ide = tag('ide', el('cUF', cUF), el('cNF', cnf), el('natOp', txt(natOp)), el('mod', '55'), el('serie', String(serieN)),
            el('nNF', String(numeroNf)), el('dhEmi', dhEmi), opNota && opNota.dhSaiEnt ? el('dhSaiEnt', dhSaida(opNota.dhSaiEnt)) : '',
            el('tpNF', opNota ? opNota.tpNF : '1'), el('idDest', op.idDest), el('cMunFG', ibge), opNota && opNota.reforma.cMunFGIBS !== '' ? el('cMunFGIBS', opNota.reforma.cMunFGIBS) : '',
            el('tpImp', '1'), el('tpEmis', String(tpEmis)), el('cDV', cDV), el('tpAmb', homolog ? '2' : '1'), el('finNFe', finNota),
            opNota && opNota.tpNFDebito !== '' ? el('tpNFDebito', opNota.tpNFDebito) : '', opNota && opNota.tpNFCredito !== '' ? el('tpNFCredito', opNota.tpNFCredito) : '', el('indFinal', opNota ? opNota.indFinal : '1'),
            el('indPres', opNota ? opNota.indPres : trib.ind_pres), opNota && opNota.indIntermed !== '' ? el('indIntermed', opNota.indIntermed) : '',
            opNota && opNota.reforma.cIndOp !== '' ? el('cIndOp', opNota.reforma.cIndOp) : '', el('procEmi', '0'), el('verProc', ('SCTech ' + t(arg.versao)).trim().slice(0, 20)),
            ct0 ? el('dhCont', dhCont) + el('xJust', xJust) : '', opNota ? opNota.nfref.map(nfrefXml).join('') : '',
            opNota && opNota.pagAntecipado.length ? tag('gPagAntecipado', ...opNota.pagAntecipado.map(k => el('refNFe', k))) : '');

        const idAdicionalXml = d => d === '' ? '' : tag('gIdentificacaoAdicional', d.length === 11 ? el('CPFAdicional', d) : el('CNPJAdicional', d));
        const emit = tag('emit', el('CNPJ', cnpj), el('xNome', txt(dados.razao_social).slice(0, 60).trim()),
            dados.nome_fantasia ? el('xFant', txt(dados.nome_fantasia).slice(0, 60).trim()) : '',
            endereco('enderEmit', dados, ibge, ufEmp, dados.cep), el('IE', FE.normalizarDados(dados).inscricao_estadual), el('CRT', String(crt)), nfe.trib.tp_regime_ibscbs !== '' ? el('tpRegimeIBSCBS', nfe.trib.tp_regime_ibscbs) : '',
            nfe.trib.isuf_emit !== '' ? el('ISUFEmit', nfe.trib.isuf_emit) : '', idAdicionalXml(nfe.trib.id_adicional),
            opNota && opNota.cIndOpCN !== '' ? tag('gContranotaPR', el('cIndOpCN', opNota.cIndOpCN)) : '');

        const indIE = op.indIEDest;
        const paisEx = exterior ? (() => { const c = opEx.exterior.cPais, it = tabela('paises').itens.find(i => i.codigo === c); return { cPais: c, xPais: it ? it.descricao : '' }; })() : null;
        const destXml = tag('dest', exterior ? el('idEstrangeiro', opEx.exterior.idEstrangeiro) : CC.tipoDoc(doc) === 'cnpj' ? el('CNPJ', doc) : el('CPF', doc),
            el('xNome', homolog ? HOMOLOG_XNOME : txt(dest.nome).slice(0, 60).trim()),
            opNota && NO().semEnderecoDest(opNota) ? '' : endereco('enderDest', dest, exterior ? NO().MUN_EXTERIOR : dibge, ufDest, dest.cep, paisEx), el('indIEDest', indIE), indIE === '1' ? el('IE', ie) : '',
            t(dest.email) ? el('email', t(dest.email).slice(0, 60)) : '',
            opNota && opNota.dest.cCIBObra !== '' ? el('cCIBObra', opNota.dest.cCIBObra) : '', opNota ? idAdicionalXml(opNota.dest.idAdicional) : '');

        const total = tag('total', icmsTot.xml, isTot, ibsTot ? ibsTot.xml : '', vNFTotXml);

        // detPag na ordem do XSD: indPag?, tPag, xPag?, vPag, dPag?, (CNPJPag, UFPag)?, card?; vTroco? depois do ultimo detPag
        const cardXml = c => tag('card', el('tpIntegra', c.tpIntegra), c.CNPJ ? el('CNPJ', c.CNPJ) : '', c.tBand ? el('tBand', c.tBand) : '', c.cAut ? el('cAut', txt(c.cAut)) : '',
            c.CNPJReceb ? el('CNPJReceb', c.CNPJReceb) : '', c.idTermPag ? el('idTermPag', txt(c.idTermPag)) : '');
        const trocoPag = PG().trocoXml(pag);
        const pagXml = tag('pag', ...PG().linhasXml(pag, vNF).map(l => tag('detPag', l.indPag !== undefined ? el('indPag', l.indPag) : '', el('tPag', l.tPag),
            l.xPag !== undefined ? el('xPag', txt(l.xPag)) : '', el('vPag', dec2(l.vPag)), l.dPag !== undefined ? el('dPag', l.dPag) : '',
            l.CNPJPag !== undefined ? el('CNPJPag', l.CNPJPag) + el('UFPag', l.UFPag) : '', l.card ? cardXml(l.card) : '')),
            trocoPag !== undefined ? el('vTroco', dec2(trocoPag)) : '');

        // cobr (so quando nao vazia; ja validada): fat? (nFat, vOrig, vDesc?, vLiq) e dup* (nDup, dVenc, vDup), entre transp e pag
        const cbx = CB().paraXml(cobr);
        const cobrXml = cbx ? tag('cobr', cbx.fat ? tag('fat', el('nFat', txt(cbx.fat.nFat)), el('vOrig', dec2(cbx.fat.vOrig)), cbx.fat.vDesc !== undefined ? el('vDesc', dec2(cbx.fat.vDesc)) : '', el('vLiq', dec2(cbx.fat.vLiq))) : '',
            ...cbx.dup.map(d => tag('dup', el('nDup', txt(d.nDup)), el('dVenc', d.dVenc), el('vDup', dec2(d.vDup))))) : '';

        const infIntermed = opNota && opNota.indIntermed === '1' ? tag('infIntermed', el('CNPJ', opNota.intermed.cnpj), el('idCadIntTran', txt(opNota.intermed.id))) : '';
        const pid = t(arg.pedidoId != null ? arg.pedidoId : m.pedidoId);
        const infAdic = pid ? tag('infAdic', el('infCpl', txt('Pedido #' + pid))) : '';

        // exporta (so com algum campo; ja validado): depois de infAdic
        const xp = opNota ? opNota.exporta : null;
        const exportaXml = xp && (xp.UFSaidaPais || xp.xLocExporta || xp.xLocDespacho)
            ? tag('exporta', el('UFSaidaPais', xp.UFSaidaPais), el('xLocExporta', txt(xp.xLocExporta)), xp.xLocDespacho ? el('xLocDespacho', txt(xp.xLocDespacho)) : '') : '';
        const xml = '<NFe xmlns="' + NS + '"><infNFe Id="NFe' + ch + '" versao="4.00">' + ide + emit + destXml + itens.join('') + total
            + NT().paraXml(frete, el, tag) + cobrXml + pagXml + infIntermed + infAdic + exportaXml + '</infNFe></NFe>';
        const avisos = NT().avisos(frete, { vFrete: dec2(tt.vFrete), vSeg: dec2(tt.vSeg), vOutro: dec2(tt.vOutro) }, ctxTransp);
        return avisos.length ? { ok: true, xml, chave: ch, avisos } : { ok: true, xml, chave: ch };
    }

    const api = { dv, chave, novoCnf, dataHora, montar, conferirTotais, conferirNota, conferirVItem, tipoSvc, TPEMIS_SVC, TPAG, MOD_FRETE, IND_PRES, HOMOLOG_XNOME, esc, txt };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NfeXmlCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
