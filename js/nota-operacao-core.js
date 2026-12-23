'use strict';
// Nucleo da operacao da nota (NF-e parte 3a): natureza, finalidade, tipo, consumidor final, presenca,
// indicador da IE, data de saida, intermediador e notas referenciadas. So funcoes puras — sem DOM, sem db, sem rede.
// Regras: docs/superpowers/specs/2026-12-21-nfe-p3a-operacao-design.md.
(function (raiz) {

    const FE = typeof require === 'function' ? require('./fiscal-empresa-core.js') : raiz.FiscalEmpresaCore;
    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    // no navegador a pagina carrega o nfe-xml-core depois deste arquivo: resolvido na hora do uso
    const nx = () => (typeof require === 'function' ? require('./nfe-xml-core.js') : raiz.NfeXmlCore);

    const nc = () => (typeof require === 'function' ? require('./nfe-calculo-core.js') : raiz.NfeCalculoCore);

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : ''));
    const soDig = v => t(v).replace(/\D/g, '');
    const FINALIDADES_GERADAS = ['1', '2', '3', '4', '5', '6'];
    const PRES_COM_INTERMED = ['2', '3', '4', '9'];
    const UF_EXTERIOR = 'EX', MUN_EXTERIOR = '9999999', PAIS_BRASIL = '1058', MAX_DET_EXPORT = 500;

    // Tabelas oficiais (js/tabelas-fiscais): no Node por require, no navegador pela pagina; ctx.tabelas pode substituir.
    function codigos(nome, ctx) {
        const sub = ctx && ctx.tabelas && ctx.tabelas[nome];
        let tab = sub;
        if (!tab && typeof require === 'function') { try { tab = require('./tabelas-fiscais/' + nome + '.js'); } catch (e) { /* cai no global */ } }
        if (!tab) tab = raiz.TabelasFiscais && raiz.TabelasFiscais[nome];
        return ((tab && tab.itens) || []).map(i => i.codigo);
    }

    const vazia = () => ({ finNFe: '1', tpNF: '1', natOp: '', indFinal: '1', indPres: '', indIEDest: '', dhSaiEnt: '', indIntermed: '', intermed: { cnpj: '', id: '' }, tpNFCredito: '', tpNFDebito: '', refItens: '', pagAntecipado: [], nfref: [], origem: null, exterior: { cPais: '', idEstrangeiro: '' }, exporta: { UFSaidaPais: '', xLocExporta: '', xLocDespacho: '' }, reforma: { cMunFGIBS: '', cIndOp: '' }, dest: { cCIBObra: '', idAdicional: '' }, cIndOpCN: '' });

    function padrao(empresa) {
        const nfe = FE.normalizarNfe(empresa && empresa.nfe);
        return Object.assign(vazia(), { natOp: nfe.natureza_operacao, indPres: nfe.trib.ind_pres });
    }

    function padraoDeOrigem(empresa, finNFe, original) {
        const o = original && typeof original === 'object' ? original : {};
        const fin = FINALIDADES_GERADAS.includes(t(finNFe)) && t(finNFe) !== '1' ? t(finNFe) : '4';
        const chave = t(o.chave);
        return Object.assign(vazia(), {
            finNFe: fin,
            tpNF: fin === '4' ? '0' : '1',
            natOp: '',
            indPres: '',
            indFinal: t(o.ide && o.ide.indFinal),
            indIEDest: t(o.dest && o.dest.indIEDest),
            nfref: [{ tipo: 'refNFe', chave }],
            origem: { chave, tentativa_id: t(o.tentativa_id) },
            exterior: { cPais: t(o.dest && o.dest.cPais), idEstrangeiro: t(o.dest && o.dest.idEstrangeiro) }
        });
    }

    // lista de chaves digitadas: so strings/numeros aparados; a linha em branco do "+ chave" nao conta
    const normalizarChaves = lista => (Array.isArray(lista) ? lista : []).filter(v => typeof v === 'string' || typeof v === 'number').map(t).filter(v => v !== '');

    function normalizar(op) {
        const x = op && typeof op === 'object' ? op : {};
        const im = x.intermed && typeof x.intermed === 'object' ? x.intermed : {};
        const nfref = (Array.isArray(x.nfref) ? x.nfref : []).filter(r => r && typeof r === 'object').map(r => {
            const n = {};
            Object.keys(r).forEach(k => { n[k] = typeof r[k] === 'string' || typeof r[k] === 'number' ? t(r[k]) : ''; });
            n.tipo = t(r.tipo);
            return n;
        });
        const og = x.origem && typeof x.origem === 'object' ? { chave: t(x.origem.chave), tentativa_id: t(x.origem.tentativa_id) } : null;
        const ex = x.exterior && typeof x.exterior === 'object' && !Array.isArray(x.exterior) ? x.exterior : {};
        const xp = x.exporta && typeof x.exporta === 'object' && !Array.isArray(x.exporta) ? x.exporta : {};
        const rf = x.reforma && typeof x.reforma === 'object' && !Array.isArray(x.reforma) ? x.reforma : {};
        const dt = x.dest && typeof x.dest === 'object' && !Array.isArray(x.dest) ? x.dest : {};
        return {
            finNFe: t(x.finNFe), tpNF: t(x.tpNF), natOp: t(x.natOp), indFinal: t(x.indFinal), indPres: t(x.indPres),
            indIEDest: t(x.indIEDest), dhSaiEnt: t(x.dhSaiEnt), indIntermed: t(x.indIntermed),
            intermed: { cnpj: CC.normalizar(im.cnpj), id: t(im.id) },
            tpNFCredito: t(x.tpNFCredito), tpNFDebito: t(x.tpNFDebito),
            refItens: x.refItens === true || x.refItens === 1 || x.refItens === '1' ? '1' : '',
            pagAntecipado: normalizarChaves(x.pagAntecipado),
            nfref, origem: og,
            exterior: { cPais: t(ex.cPais), idEstrangeiro: t(ex.idEstrangeiro) },
            exporta: { UFSaidaPais: t(xp.UFSaidaPais), xLocExporta: t(xp.xLocExporta), xLocDespacho: t(xp.xLocDespacho) },
            reforma: { cMunFGIBS: t(rf.cMunFGIBS), cIndOp: t(rf.cIndOp) },
            dest: { cCIBObra: t(dt.cCIBObra), idAdicional: CC.normalizar(dt.idAdicional) }, cIndOpCN: t(x.cIndOpCN)
        };
    }

    function tipoIE(ie) {
        const s = t(ie);
        if (s === '') return 'vazia';
        if (/^\d+$/.test(s)) return 'digitos';
        if (s.toLocaleLowerCase('pt-BR') === 'isento') return 'isento';
        return 'outro';
    }
    function indIEDestPermitidos(ie) {
        const k = tipoIE(ie);
        return k === 'digitos' ? ['1'] : k === 'isento' ? ['2'] : k === 'vazia' ? ['2', '9'] : [];
    }
    function indIEDestPadrao(ie) {
        const k = tipoIE(ie);
        return k === 'digitos' ? '1' : k === 'isento' ? '2' : k === 'vazia' ? '9' : '';
    }

    // 'AAAA-MM-DDTHH:MM[:SS]' valido (calendario e hora) -> ms em -03:00; senao null
    function msSaida(s) {
        const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s);
        if (!m) return null;
        const [a, mo, d, h, mi, se] = m.slice(1).map(v => (v === undefined ? 0 : Number(v)));
        const dt = new Date(Date.UTC(a, mo - 1, d, h, mi, se));
        if (dt.getUTCFullYear() !== a || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || h > 23 || mi > 59 || se > 59) return null;
        return dt.getTime() + 3 * 3600 * 1000;
    }

    function validar(opEntrada, ctx) {
        const op = normalizar(opEntrada);
        const c = ctx || {};
        const ie = c.ie;
        const exterior = c.exterior === true;
        const erros = [];
        const add = m => erros.push(m);

        // natureza
        if (op.natOp === '') add('Opera\u00e7\u00e3o: informe a natureza da opera\u00e7\u00e3o.');
        else if (op.natOp.length > 60) add('Opera\u00e7\u00e3o: a natureza da opera\u00e7\u00e3o pode ter at\u00e9 60 caracteres.');

        // finalidade
        const pendencia = FE.pendenciaFinalidade(op.finNFe);
        if (pendencia) add(pendencia);
        else if (!FINALIDADES_GERADAS.includes(op.finNFe) || !codigos('fin_nfe', c).includes(op.finNFe)) add('Opera\u00e7\u00e3o: finalidade inv\u00e1lida.');

        // tipo
        if (!codigos('tp_nf', c).includes(op.tpNF)) add('Opera\u00e7\u00e3o: escolha o tipo da nota (entrada ou sa\u00edda).');
        else if (op.tpNF === '0' && (op.finNFe === '1' || op.finNFe === '2')) add('Opera\u00e7\u00e3o: nota de entrada (tpNF 0) s\u00f3 vale para devolu\u00e7\u00e3o.');

        // consumidor final
        if (!codigos('ind_final', c).includes(op.indFinal)) add('Opera\u00e7\u00e3o: escolha se o destinat\u00e1rio \u00e9 consumidor final.');
        else if (op.indFinal === '0' && op.indIEDest === '9') add('Opera\u00e7\u00e3o: destinat\u00e1rio n\u00e3o contribuinte do ICMS precisa ser consumidor final.');

        // indicador da IE
        const k = tipoIE(ie);
        if (exterior) {
            if (op.indIEDest !== '9') add('Destinat\u00e1rio no exterior: o indicador da IE \u00e9 "9 \u2014 N\u00e3o contribuinte".');
            if (k !== 'vazia') add('Destinat\u00e1rio no exterior: n\u00e3o tem inscri\u00e7\u00e3o estadual; deixe a IE em branco.');
        } else if (k === 'outro') add('Destinat\u00e1rio: inscri\u00e7\u00e3o estadual inv\u00e1lida.');
        else if (!codigos('ind_iedest', c).includes(op.indIEDest)) add('Destinat\u00e1rio: escolha o indicador da inscri\u00e7\u00e3o estadual.');
        else if (!indIEDestPermitidos(ie).includes(op.indIEDest)) {
            if (k === 'digitos') add('Destinat\u00e1rio: com inscri\u00e7\u00e3o estadual informada, o indicador da IE \u00e9 "1 \u2014 Contribuinte".');
            else if (k === 'isento') add('Destinat\u00e1rio: com inscri\u00e7\u00e3o estadual "isento", o indicador da IE \u00e9 "2 \u2014 Contribuinte isento".');
            else if (op.indIEDest === '1') add('Destinat\u00e1rio: contribuinte do ICMS precisa da inscri\u00e7\u00e3o estadual.');
        }

        // presenca
        const presOk = codigos('ind_pres', c).includes(op.indPres);
        if (!presOk) add('Opera\u00e7\u00e3o: escolha o indicador de presen\u00e7a.');

        // intermediador
        const indOk = op.indIntermed === '' || codigos('ind_intermed', c).includes(op.indIntermed);
        if (presOk) {
            if (PRES_COM_INTERMED.includes(op.indPres)) {
                if (op.indIntermed === '' || !indOk) add('Opera\u00e7\u00e3o: informe se houve intermediador (obrigat\u00f3rio para presen\u00e7a 2, 3, 4 ou 9).');
            } else if (op.indIntermed !== '') add('Opera\u00e7\u00e3o: o intermediador s\u00f3 se informa nas presen\u00e7as 2, 3, 4 ou 9.');
        }
        if (op.indIntermed === '1') {
            if (op.intermed.cnpj === '') add('Intermediador: informe o CNPJ.');
            else if (!FE.cnpjValido(op.intermed.cnpj)) add('Intermediador: CNPJ inv\u00e1lido.');
            if (op.intermed.id.length < 2 || op.intermed.id.length > 60) add('Intermediador: informe o identificador cadastrado (2 a 60 caracteres).');
        }

        // data/hora de saida
        if (op.dhSaiEnt !== '') {
            const s = msSaida(op.dhSaiEnt);
            if (s === null) add('Opera\u00e7\u00e3o: data/hora de sa\u00edda inv\u00e1lida.');
            else {
                const e = Date.parse(t(c.dhEmi));
                if (Number.isFinite(e) && s < e) add('Opera\u00e7\u00e3o: a data/hora de sa\u00edda n\u00e3o pode ser anterior \u00e0 emiss\u00e3o.');
            }
        }

        // referencias (so a contagem; cada referencia se valida em validarNfref)
        if (['3', '5', '6'].includes(op.finNFe) && op.nfref.length === 0) add('Opera\u00e7\u00e3o: a finalidade ' + op.finNFe + ' exige pelo menos uma nota referenciada.');

        // tipo da nota de credito (finalidade 5) e de debito (6): nunca presumido; vem da tabela oficial
        [['5', 'tpNFCredito', 'tp_nf_credito', 'cr\u00e9dito'], ['6', 'tpNFDebito', 'tp_nf_debito', 'd\u00e9bito']].forEach(([fin, campo, tab, nome]) => {
            const v = op[campo];
            if (op.finNFe === fin) {
                if (v === '') add('Opera\u00e7\u00e3o: informe o tipo da nota de ' + nome + ' (' + campo + ').');
                else if (!codigos(tab, c).includes(v)) add('Opera\u00e7\u00e3o: o tipo ' + v + ' n\u00e3o existe na tabela oficial de ' + nome + '.');
            } else if (v !== '') add('Opera\u00e7\u00e3o: o tipo da nota de ' + nome + ' (' + campo + ') s\u00f3 vale na finalidade ' + fin + '.');
        });

        // itens da nota original (DFeReferenciado)
        if (op.refItens === '1') {
            if (op.finNFe !== '5' && op.finNFe !== '6') add('Opera\u00e7\u00e3o: referenciar os itens da nota original (DFeReferenciado) s\u00f3 vale na nota de cr\u00e9dito ou de d\u00e9bito.');
            else if (!(op.origem && op.origem.chave)) add('Opera\u00e7\u00e3o: para referenciar os itens \u00e9 preciso a NF-e original; use "Emitir nota de cr\u00e9dito" ou "Emitir nota de d\u00e9bito" na NF-e de venda autorizada.');
        }

        // pagamento antecipado (qualquer finalidade)
        validarChavesPag(op.pagAntecipado, 'Pagamento antecipado: ', c).forEach(add);

        // 3c4: contranota de produtor rural (so nota de entrada), CIB-Obras/CNO e identificacao adicional do destinatario
        if (op.cIndOpCN !== '') {
            if (!codigos('ind_op_cn', c).includes(op.cIndOpCN)) add('Opera\u00e7\u00e3o: o tipo de contranota de produtor rural ' + op.cIndOpCN + ' n\u00e3o existe na tabela oficial.');
            if (op.tpNF !== '0') add('Opera\u00e7\u00e3o: contranota de produtor rural s\u00f3 vale em nota de entrada (tipo 0)');
        }
        if (op.dest.cCIBObra !== '' && !/^[!-\u00ff ]{12}$/.test(op.dest.cCIBObra)) add('Destinat\u00e1rio: o c\u00f3digo do CIB-Obras ou n\u00famero do CNO (cCIBObra) deve ter exatamente 12 caracteres.');
        { const ea = FE.erroIdAdicional(op.dest.idAdicional, 'Destinat\u00e1rio: identifica\u00e7\u00e3o adicional: '); if (ea) add(ea); }

        return erros;
    }

    // ---------- chave de acesso ----------
    function itensDe(nome, ctx) {
        const sub = ctx && ctx.tabelas && ctx.tabelas[nome];
        let tab = sub;
        if (!tab && typeof require === 'function') { try { tab = require('./tabelas-fiscais/' + nome + '.js'); } catch (e) { /* cai no global */ } }
        if (!tab) tab = raiz.TabelasFiscais && raiz.TabelasFiscais[nome];
        return (tab && tab.itens) || [];
    }
    const ufsDe = ctx => (ctx && Array.isArray(ctx.ufs) ? ctx.ufs : itensDe('uf', ctx));
    const ibgeValido = (cuf, ctx) => ufsDe(ctx).some(u => u.ibge === cuf);

    // chave de 44 caracteres (6 digitos, 12 alfanumericos, 26 digitos, como o TChNFe do XSD): tamanho, UF, mes, DV, modelo
    function chaveValida(chave, opc) {
        const o = opc || {};
        const c = t(chave);
        if (!/^[0-9]{6}[0-9A-Z]{12}[0-9]{26}$/.test(c)) return { ok: false, motivo: 'tamanho' };
        if (!ibgeValido(c.slice(0, 2), o)) return { ok: false, motivo: 'uf' };
        if (!/^(0[1-9]|1[0-2])$/.test(c.slice(4, 6))) return { ok: false, motivo: 'mes' };
        if (nx().dv(c.slice(0, 43)) !== Number(c[43])) return { ok: false, motivo: 'dv' };
        if (Array.isArray(o.modelos) && !o.modelos.includes(c.slice(20, 22))) return { ok: false, motivo: 'modelo' };
        return { ok: true, motivo: '' };
    }

    // ---------- notas referenciadas (NFref) ----------
    const MODELOS_CHAVE = { refNFe: ['55', '65'], refNFeSig: ['55'], refCTe: ['57', '67'] };
    const DIG = (v, a, b) => new RegExp('^\\d{' + a + ',' + b + '}$').test(v);
    function cpfValido(d) {
        const dps = typeof require === 'function' ? require('./nfse-dps-core.js') : raiz.NfseDpsCore;
        return !!(dps && dps.cpfValido(d));
    }

    // motivo da chave invalida (texto do NFref) ou '' se valida; opc = { modelos, ufs }
    function erroChave(chave, opc) {
        const o = opc || {};
        const c = t(chave);
        const v = chaveValida(c, o);
        if (v.ok) return '';
        if (v.motivo === 'tamanho') return 'a chave de acesso deve ter 44 caracteres.';
        if (v.motivo === 'uf') return 'a UF da chave n\u00e3o existe.';
        if (v.motivo === 'mes') return 'o m\u00eas da chave \u00e9 inv\u00e1lido.';
        if (v.motivo === 'dv') return 'o d\u00edgito verificador da chave est\u00e1 errado.';
        return 'o modelo da chave \u00e9 ' + c.slice(20, 22) + '; aqui vale ' + o.modelos.join(' ou ') + '.';
    }

    function erroNfref(r, ctx) {
        const tipo = r.tipo;
        if (tipo === 'refNFe' || tipo === 'refNFeSig' || tipo === 'refCTe') {
            const e = erroChave(r.chave, { modelos: MODELOS_CHAVE[tipo], ufs: ctx.ufs });
            if (e) return e;
            if (tipo === 'refNFeSig' && r.chave.slice(35, 43) !== '00000000') return 'a chave sem sigilo deve ter o c\u00f3digo num\u00e9rico 00000000.';
            return '';
        }
        if (tipo === 'refNF' || tipo === 'refNFP') {
            const nfp = tipo === 'refNFP';
            if (!ibgeValido(r.cUF, ctx)) return 'informe a UF do emitente.';
            if (!/^\d{2}(0[1-9]|1[0-2])$/.test(r.aamm)) return 'informe o m\u00eas e o ano (AAMM) com m\u00eas de 01 a 12.';
            if (nfp) {
                const cnpj = CC.normalizar(r.cnpj), cpf = soDig(r.cpf);
                if ((cnpj !== '') === (cpf !== '')) return 'informe CNPJ ou CPF do produtor (um s\u00f3).';
                if (cnpj !== '' && !FE.cnpjValido(cnpj)) return 'CNPJ do produtor inv\u00e1lido.';
                if (cpf !== '' && !cpfValido(cpf)) return 'CPF do produtor inv\u00e1lido.';
                const ie = r.ie;
                if (!(ie === 'ISENTO' || DIG(ie, 2, 14))) return 'inscri\u00e7\u00e3o estadual: "ISENTO" ou de 2 a 14 d\u00edgitos.';
                if (!['01', '04'].includes(r.mod)) return 'modelo: escolha 01 (NF avulsa) ou 04 (NF de produtor).';
            } else {
                if (!FE.cnpjValido(CC.normalizar(r.cnpj))) return 'CNPJ do emitente inv\u00e1lido.';
                if (!['01', '02'].includes(r.mod)) return 'modelo: escolha 01 (NF 1/1A) ou 02.';
            }
            if (!/^(0|[1-9]\d{0,2})$/.test(r.serie)) return 's\u00e9rie de 0 a 999.';
            if (!/^[1-9]\d{0,8}$/.test(r.nNF)) return 'n\u00famero de 1 a 999999999.';
            return '';
        }
        if (tipo === 'refECF') {
            if (!['2B', '2C', '2D'].includes(r.mod)) return 'modelo: escolha 2B, 2C ou 2D.';
            if (!DIG(r.nECF, 1, 3)) return 'n\u00famero do ECF de 1 a 3 d\u00edgitos.';
            if (!DIG(r.nCOO, 1, 6)) return 'COO de 1 a 6 d\u00edgitos.';
            return '';
        }
        return 'escolha o tipo da nota referenciada.';
    }

    // chaves de pagamento antecipado (op.pagAntecipado ou item): lista ja normalizada; modelo 55; ctx = { ufs }
    function validarChavesPag(lista, prefixo, ctx) {
        const l = Array.isArray(lista) ? lista : [];
        if (l.length > 99) return [prefixo + 'no m\u00e1ximo 99 chaves.'];
        const erros = [], vistos = new Set();
        l.forEach((chave, i) => {
            const e = erroChave(chave, { modelos: ['55'], ufs: ctx && ctx.ufs });
            if (e) erros.push(prefixo + 'chave ' + (i + 1) + ': ' + e);
            else if (vistos.has(chave)) erros.push(prefixo + 'a chave ' + (i + 1) + ' j\u00e1 foi informada acima.');
            vistos.add(chave);
        });
        return erros;
    }

    // lista (cada item { tipo, ...campos }) -> mensagens; ctx = { ufs }
    function validarNfref(lista, ctx) {
        const c = ctx || {};
        const itens = (Array.isArray(lista) ? lista : []).filter(r => r && typeof r === 'object').map(r => normalizar({ nfref: [r] }).nfref[0]);
        if (itens.length > 999) return ['Opera\u00e7\u00e3o: no m\u00e1ximo 999 notas referenciadas.'];
        const erros = [];
        const vistos = new Set();
        itens.forEach((r, i) => {
            const pre = 'Nota referenciada ' + (i + 1) + ': ';
            const e = erroNfref(r, c);
            if (e) { erros.push(pre + e); return; }
            const k = JSON.stringify(Object.keys(r).sort().map(x => [x, r[x]]));
            if (vistos.has(k)) erros.push(pre + 'j\u00e1 foi informada acima.');
            vistos.add(k);
        });
        return erros;
    }

    // ---------- CFOP por item ----------
    const dataBR = iso => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
    function validarCfop(p) {
        const x = p || {};
        const pre = 'Item ' + (x.item || 1) + ': ';
        const c = soDig(x.cfop);
        if (c === '') return pre + 'informe o CFOP.';
        const itens = ((x.tabela && x.tabela.itens) || []).filter(i => i.codigo === c);
        if (!itens.length) return pre + 'o CFOP ' + c + ' n\u00e3o existe na tabela oficial.';
        const data = t(x.data) || new Date().toISOString().slice(0, 10);
        if (!itens.some(i => !(i.inicio && data < i.inicio) && !(i.fim && data > i.fim))) {
            const futuros = itens.filter(i => i.inicio && data < i.inicio).map(i => i.inicio).sort();
            if (futuros.length) return pre + 'o CFOP ' + c + ' s\u00f3 vale a partir de ' + dataBR(futuros[0]) + '.';
            return pre + 'o CFOP ' + c + ' deixou de valer em ' + dataBR(itens.map(i => i.fim).sort().pop()) + '.';
        }
        const d = c[0];
        const idDest = t(x.idDest), tpNF = t(x.tpNF);
        if ((idDest === '1' || idDest === '2') && (d === '3' || d === '7')) return pre + 'o CFOP ' + c + ' \u00e9 de opera\u00e7\u00e3o com o exterior, mas o destinat\u00e1rio est\u00e1 no Brasil.';
        if (idDest === '3') {
            if (tpNF === '0') { if (d !== '3') return pre + 'devolu\u00e7\u00e3o de opera\u00e7\u00e3o com o exterior pede CFOP come\u00e7ando com 3; o CFOP ' + c + ' n\u00e3o \u00e9 de importa\u00e7\u00e3o.'; }
            else if (tpNF === '1' && d !== '7') return pre + 'opera\u00e7\u00e3o com o exterior (sa\u00edda) pede CFOP come\u00e7ando com 7; o CFOP ' + c + ' n\u00e3o \u00e9 de exporta\u00e7\u00e3o.';
        }
        const comExt = idDest !== '1' && idDest !== '2';   // sem UF valida (idDest vazio) ou exterior: so o primeiro digito pelo tpNF
        if (tpNF === '1' && !(comExt ? ['5', '6', '7'] : ['5', '6']).includes(d)) return pre + 'nota de sa\u00edda pede CFOP come\u00e7ando com ' + (comExt ? '5, 6 ou 7' : '5 ou 6') + '.';
        if (tpNF === '0' && !(comExt ? ['1', '2', '3'] : ['1', '2']).includes(d)) return pre + 'nota de entrada pede CFOP come\u00e7ando com ' + (comExt ? '1, 2 ou 3' : '1 ou 2') + '.';
        if (t(x.idDest) === '1' && !['1', '5'].includes(d)) return pre + 'opera\u00e7\u00e3o dentro do estado pede CFOP interno (1xxx ou 5xxx); o CFOP ' + c + ' \u00e9 interestadual.';
        if (t(x.idDest) === '2' && !['2', '6'].includes(d)) return pre + 'opera\u00e7\u00e3o interestadual pede CFOP interestadual (2xxx ou 6xxx); o CFOP ' + c + ' \u00e9 interno.';
        return '';
    }

    // ---------- exterior, exporta e detExport (NF-e parte 3b) ----------
    // vigencia na data: '' se vale; senao a mensagem-final
    function vigenciaDe(itens, data) {
        if (itens.some(i => !(i.inicio && data < i.inicio) && !(i.fim && data > i.fim))) return null;
        const futuros = itens.filter(i => i.inicio && data < i.inicio).sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
        if (futuros.length) return { futuro: true, data: futuros[0].inicio, descricao: futuros[0].descricao };
        const ultimo = itens.slice().sort((a, b) => ((a.fim || '') < (b.fim || '') ? -1 : 1)).pop();
        return { futuro: false, data: ultimo.fim, descricao: ultimo.descricao };
    }

    // c = { ufDest, data (AAAA-MM-DD), tabelas? }
    function validarExterior(opEntrada, ctx) {
        const op = normalizar(opEntrada), c = ctx || {};
        const P = 'Destinat\u00e1rio no exterior: ';
        const ex = op.exterior;
        if (t(c.ufDest) !== UF_EXTERIOR) {
            return ex.cPais !== '' || ex.idEstrangeiro !== '' ? ['Destinat\u00e1rio: pa\u00eds e documento no exterior s\u00f3 valem com o destinat\u00e1rio no exterior.'] : [];
        }
        const erros = [];
        const data = t(c.data) || new Date().toISOString().slice(0, 10);
        if (ex.cPais === '') erros.push(P + 'escolha o pa\u00eds.');
        else {
            const itens = itensDe('paises', c).filter(i => i.codigo === ex.cPais);
            if (!itens.length) erros.push(P + 'o pa\u00eds ' + ex.cPais + ' n\u00e3o existe na tabela oficial.');
            else {
                const v = vigenciaDe(itens, data);
                if (v) erros.push(P + 'o pa\u00eds ' + ex.cPais + ' \u2014 ' + v.descricao + (v.futuro ? ' s\u00f3 vale a partir de ' : ' deixou de valer em ') + dataBR(v.data) + '.');
                else if (ex.cPais === PAIS_BRASIL) erros.push(P + 'o pa\u00eds n\u00e3o pode ser o Brasil; para destinat\u00e1rio no Brasil desligue "Destinat\u00e1rio no exterior".');
            }
        }
        if (ex.idEstrangeiro !== '' && !/^[!-\u00ff]{5,20}$/.test(ex.idEstrangeiro)) erros.push(P + 'o documento no exterior (idEstrangeiro) deve ter de 5 a 20 caracteres, sem espa\u00e7os.');
        return erros;
    }

    // c = { idDest, ufs? }; o tpNF vem do op
    function validarExporta(opEntrada, ctx) {
        const op = normalizar(opEntrada), c = ctx || {}, x = op.exporta;
        if (x.UFSaidaPais === '' && x.xLocExporta === '' && x.xLocDespacho === '') return [];
        if (t(c.idDest) !== '3' || op.tpNF !== '1') return ['Exporta\u00e7\u00e3o: o local de exporta\u00e7\u00e3o s\u00f3 se informa em nota de sa\u00edda para o exterior.'];
        const erros = [];
        if (x.UFSaidaPais === '') erros.push('Exporta\u00e7\u00e3o: informe a UF de sa\u00edda do Pa\u00eds.');
        else if (!ufsDe(c).some(u => u.codigo === x.UFSaidaPais)) erros.push('Exporta\u00e7\u00e3o: a UF de sa\u00edda do Pa\u00eds deve ser uma das 27 UFs (n\u00e3o vale EX).');
        if (x.xLocExporta === '' || x.xLocExporta.length > 60) erros.push('Exporta\u00e7\u00e3o: informe o local de exporta\u00e7\u00e3o (1 a 60 caracteres).');
        if (x.xLocDespacho.length > 60) erros.push('Exporta\u00e7\u00e3o: o local de despacho pode ter at\u00e9 60 caracteres.');
        return erros;
    }

    // reforma na nota (NF-e parte 3c2a): c = { idDest, exterior, data (AAAA-MM-DD), tabelas? }; vazios nunca dao erro
    function validarReforma(opEntrada, ctx) {
        const op = normalizar(opEntrada), c = ctx || {}, rf = op.reforma;
        const P = 'Opera\u00e7\u00e3o: ';
        const M = 'o munic\u00edpio do fato gerador do IBS/CBS (cMunFGIBS) ';
        const erros = [];
        if (rf.cMunFGIBS !== '') {
            if (op.indPres !== '5') {
                const d = itensDe('ind_pres', c).filter(i => i.codigo === '5')[0];
                erros.push(P + M + 's\u00f3 se informa com a presen\u00e7a "5' + (d ? ' \u2014 ' + d.descricao : '') + '"; apague o munic\u00edpio ou mude a presen\u00e7a.');
            }
            if (!/^\d{7}$/.test(rf.cMunFGIBS)) erros.push(P + M + 'deve ter 7 d\u00edgitos.');
            else if (!itensDe('municipios', c).some(i => i.codigo === rf.cMunFGIBS)) erros.push(P + 'o munic\u00edpio ' + rf.cMunFGIBS + ' do fato gerador do IBS/CBS (cMunFGIBS) n\u00e3o existe na tabela oficial do IBGE.');
            if (c.exterior === true) erros.push(P + M + 'n\u00e3o vale para destinat\u00e1rio no exterior.');
            if (t(c.idDest) === '2') erros.push(P + 'com ' + M + 'o endere\u00e7o do destinat\u00e1rio n\u00e3o sai no XML e a UF dele se perde; por isso s\u00f3 vale em opera\u00e7\u00e3o dentro do estado.');
        }
        if (rf.cIndOp !== '') {
            if (!/^\d{6}$/.test(rf.cIndOp)) erros.push(P + 'o c\u00f3digo indicador do local da opera\u00e7\u00e3o (cIndOp) deve ter 6 d\u00edgitos.');
            else {
                const tabela = itensDe('cind_op', c);
                if (tabela.length) {
                    const itens = tabela.filter(i => i.codigo === rf.cIndOp);
                    if (!itens.length) erros.push(P + 'o cIndOp ' + rf.cIndOp + ' n\u00e3o existe na tabela oficial (Anexo VII); escolha um c\u00f3digo da lista com o contador.');
                    else {
                        const v = vigenciaDe(itens, t(c.data) || new Date().toISOString().slice(0, 10));
                        if (v) erros.push(P + 'o cIndOp ' + rf.cIndOp + ' \u2014 ' + v.descricao + (v.futuro ? ' s\u00f3 vale a partir de ' : ' deixou de valer em ') + dataBR(v.data) + '.');
                    }
                }
            }
        }
        return erros;
    }

    // com cMunFGIBS e presenca 5 o XML nao leva enderDest
    const semEnderecoDest = opEntrada => { const op = normalizar(opEntrada); return op.reforma.cMunFGIBS !== '' && op.indPres === '5'; };

    function normalizarDetExport(lista) {
        return (Array.isArray(lista) ? lista : []).filter(r => r && typeof r === 'object' && !Array.isArray(r)).map(r => ({
            nDraw: t(r.nDraw), nRE: soDig(r.nRE), chNFe: t(r.chNFe).toUpperCase().replace(/[^0-9A-Z]/g, ''), qExport: t(r.qExport)
        })).filter(r => r.nDraw !== '' || r.nRE !== '' || r.chNFe !== '' || r.qExport !== '');   // registro todo vazio nao gera <detExport>
    }

    // texto -> 'N.NNNN' (sem ponto flutuante); '' se invalido ou zero
    function qExportXml(texto) {
        const m = /^(\d{1,11})(?:[.,](\d{1,4}))?$/.exec(t(texto));
        if (!m) return '';
        const dec = (m[2] || '').padEnd(4, '0');
        if (/^0*$/.test(m[1] + dec)) return '';
        return (m[1].replace(/^0+/, '') || '0') + '.' + dec;
    }

    // c = { item (nItem), ufs? }
    function validarDetExport(lista, ctx) {
        const c = ctx || {};
        const regs = normalizarDetExport(lista);
        const n = c.item || 1;
        if (regs.length > MAX_DET_EXPORT) return ['Item ' + n + ': no m\u00e1ximo ' + MAX_DET_EXPORT + ' registros de exporta\u00e7\u00e3o.'];
        const erros = [];
        regs.forEach((r, i) => {
            const pre = 'Item ' + n + ', exporta\u00e7\u00e3o ' + (i + 1) + ': ';
            if (r.nDraw.length > 20) erros.push(pre + 'o ato concess\u00f3rio de drawback (nDraw) pode ter de 1 a 20 caracteres.');
            const vazios = [r.nRE, r.chNFe, r.qExport].filter(v => v === '').length;
            if (vazios === 3) return;
            if (vazios > 0) { erros.push(pre + 'informe o registro de exporta\u00e7\u00e3o (nRE), a chave de acesso e a quantidade exportada juntos, ou deixe os tr\u00eas em branco.'); return; }
            if (!/^\d{1,12}$/.test(r.nRE)) erros.push(pre + 'o registro de exporta\u00e7\u00e3o (nRE) deve ter de 1 a 12 d\u00edgitos.');
            const v = chaveValida(r.chNFe, { modelos: ['55'], ufs: c.ufs });
            if (!v.ok) {
                if (v.motivo === 'tamanho') erros.push(pre + 'a chave de acesso deve ter 44 caracteres.');
                else if (v.motivo === 'uf') erros.push(pre + 'a UF da chave n\u00e3o existe.');
                else if (v.motivo === 'mes') erros.push(pre + 'o m\u00eas da chave \u00e9 inv\u00e1lido.');
                else if (v.motivo === 'dv') erros.push(pre + 'o d\u00edgito verificador da chave est\u00e1 errado.');
                else erros.push(pre + 'o modelo da chave \u00e9 ' + r.chNFe.slice(20, 22) + '; aqui vale 55.');
            }
            if (qExportXml(r.qExport) === '') erros.push(pre + 'a quantidade exportada (qExport) deve ser maior que zero, com at\u00e9 11 inteiros e 4 casas decimais.');
        });
        return erros;
    }

    // Operacao de calculo (idDest, indFinal, indIEDest, tpNF) a partir do op da nota: UNICA derivacao, usada pelo NotaPedidoCore (calculo dos itens)
    // e pelo NfeXmlCore (cabecalho e guarda). e: { ufEmit, ufDest, ie }.
    function paraCalculo(opEntrada, e) {
        const op = normalizar(opEntrada), x = e || {};
        return nc().operacao({ ufEmit: x.ufEmit, ufDest: x.ufDest, ie: x.ie, indFinal: op.indFinal, indIEDest: op.indIEDest, tpNF: op.tpNF });
    }

    // "a NF-e do pedido" (venda, finalidade 1): nota do registro sem finalidade (NFS-e, notas antigas) conta como venda
    const ehVenda = n => !n || !n.finalidade || String(n.finalidade) === '1';

    // soma de "Total das autorizadas": devolucao (tpNF 0), nota de credito (5) e de debito (6) saem; venda, complementar e ajuste entram
    const contaNoTotal = n => !n || (String(n.tp_nf) !== '0' && !['5', '6'].includes(String(n.finalidade)));

    const api = { UF_EXTERIOR, MUN_EXTERIOR, PAIS_BRASIL, MAX_DET_EXPORT, validarExterior, validarExporta, validarReforma, semEnderecoDest, normalizarDetExport, qExportXml, validarDetExport, contaNoTotal, ehVenda, paraCalculo, chaveValida, erroChave, validarChavesPag, normalizarChaves, validarNfref, validarCfop, padrao, padraoDeOrigem, normalizar, indIEDestPermitidos, indIEDestPadrao, validar, FINALIDADES_GERADAS, PRES_COM_INTERMED };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaOperacaoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
