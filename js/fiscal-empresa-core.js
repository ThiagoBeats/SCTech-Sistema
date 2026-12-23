'use strict';
// Nucleo dos dados fiscais compartilhados da empresa (NFS-e e NF-e) e dos dados de emissao da NF-e.
// So funcoes puras — sem DOM, sem db, sem rede. Autonomo: nao depende de outros nucleos.
(function (raiz) {

    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;

    const t = v => String(v == null ? '' : v).trim();
    const soDig = v => String(v == null ? '' : v).replace(/\D/g, '');
    const maius = v => t(v).toLocaleUpperCase('pt-BR');
    // Tabelas oficiais (js/tabelas-fiscais): no Node por require, no navegador pela pagina (script da tabela antes deste).
    const tabela = nome => {
        if (typeof require === 'function') { try { return require('./tabelas-fiscais/' + nome + '.js'); } catch (e) { /* cai no global */ } }
        const g = raiz.TabelasFiscais;
        return (g && g[nome]) || { itens: [] };
    };
    const hojeLocal = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
    const vigentes = nome => { const h = hojeLocal(); return tabela(nome).itens.filter(i => (!i.inicio || h >= i.inicio) && (!i.fim || h <= i.fim)); };
    const lista = nome => vigentes(nome).map(i => ({ v: i.codigo, l: i.codigo + ' \u2014 ' + i.descricao }));
    // codigo IBGE da UF (2 digitos), da tabela oficial "uf"
    const COD_UF = {};
    tabela('uf').itens.forEach(i => { COD_UF[i.codigo] = i.ibge; });

    const REGIMES = [
        { v: 'mei', l: 'MEI' },
        { v: 'simples', l: 'Simples Nacional (ME/EPP)' },
        { v: 'simples_excesso', l: 'Simples Nacional — excesso de sublimite' },
        { v: 'normal', l: 'Regime Normal (Lucro Presumido ou Real)' }
    ];
    const FINALIDADES = lista('fin_nfe');   // tabela oficial fin_nfe
    const OP = { mei: '2', simples: '3', simples_excesso: '3', normal: '1' };
    const REG_DO_OP = { '1': 'normal', '2': 'mei', '3': 'simples' };
    const CRT = { simples: 1, simples_excesso: 2, normal: 3, mei: 4 };

    const opSimplesDoRegime = r => OP[t(r)] || '';
    const regimeDoOpSimples = o => REG_DO_OP[t(o)] || '';
    const crtDoRegime = r => CRT[t(r)] || null;

    const CAMPOS = ['cnpj', 'razao_social', 'nome_fantasia', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'municipio', 'uf',
        'municipio_ibge', 'inscricao_estadual', 'inscricao_municipal', 'regime'];

    function dadosFiscais(emp) {
        emp = emp && typeof emp === 'object' ? emp : {};
        const f = emp.fiscal && typeof emp.fiscal === 'object' ? emp.fiscal : {};
        const pick = (a, b) => t(a) !== '' ? t(a) : t(b);
        return {
            cnpj: t(emp.cnpj), razao_social: t(emp.razao_social), nome_fantasia: t(emp.nome_fantasia),
            cep: pick(emp.cep, f.cep), logradouro: t(emp.logradouro), numero: t(emp.numero), complemento: t(emp.complemento), bairro: t(emp.bairro),
            municipio: pick(emp.cidade, f.municipio_nome), uf: pick(emp.uf, f.uf),
            municipio_ibge: pick(emp.municipio_ibge, f.municipio_ibge),
            inscricao_estadual: t(emp.inscricao_estadual),
            inscricao_municipal: pick(emp.inscricao_municipal, f.inscricao_municipal),
            regime: pick(emp.regime, regimeDoOpSimples(f.op_simples))
        };
    }

    function normalizarDados(d) {
        d = d && typeof d === 'object' ? d : {};
        const ie = t(d.inscricao_estadual);
        return {
            cnpj: CC.normalizar(d.cnpj), razao_social: maius(d.razao_social), nome_fantasia: maius(d.nome_fantasia),
            cep: soDig(d.cep), logradouro: maius(d.logradouro), numero: t(d.numero), complemento: t(d.complemento), bairro: maius(d.bairro),
            municipio: maius(d.municipio), uf: t(d.uf).toUpperCase(), municipio_ibge: soDig(d.municipio_ibge),
            inscricao_estadual: ie.toLowerCase() === 'isento' ? 'ISENTO' : soDig(ie),
            inscricao_municipal: t(d.inscricao_municipal), regime: t(d.regime)
        };
    }

    // CNPJ numerico ou alfanumerico (regra da Receita, js/cnpj-core.js); aceita maiuscula, minuscula e mascara
    function cnpjValido(c) { return CC.valido(c); }

    function validarDados(d) {
        const n = normalizarDados(d);
        const p = [];
        if (n.cnpj.length !== 14) p.push('CNPJ deve ter 14 caracteres (letras e números).');
        else if (!cnpjValido(n.cnpj)) p.push('CNPJ inválido (dígitos verificadores não conferem).');
        if (!n.razao_social) p.push('Informe a razão social.');
        if (n.cep.length !== 8) p.push('CEP deve ter 8 dígitos.');
        if (!n.logradouro) p.push('Informe o logradouro.');
        if (!n.numero) p.push('Informe o número do endereço.');
        if (!n.bairro) p.push('Informe o bairro.');
        if (!n.municipio) p.push('Informe o município.');
        if (!COD_UF[n.uf]) p.push('UF inválida.');
        if (!/^\d{7}$/.test(n.municipio_ibge)) p.push('Código IBGE do município deve ter 7 dígitos.');
        else if (COD_UF[n.uf] && n.municipio_ibge.slice(0, 2) !== COD_UF[n.uf]) p.push('Código IBGE do município não pertence à UF informada.');
        if (!OP[n.regime]) p.push('Escolha o regime tributário.');
        if (!n.inscricao_estadual) p.push('Informe a inscrição estadual (ou ISENTO).');
        return p;
    }

    function montarEndereco(n) {
        const cep = n.cep.length === 8 ? n.cep.slice(0, 5) + '-' + n.cep.slice(5) : n.cep;
        return n.logradouro + ', ' + n.numero + (n.complemento ? ' - ' + n.complemento : '') + ' - ' + n.bairro + ', ' + n.municipio + ' - ' + n.uf + ', CEP ' + cep;
    }

    function aplicarNaEmpresa(emp, d) {
        const n = normalizarDados(d);
        const r = Object.assign({}, emp && typeof emp === 'object' ? emp : {});
        ['cnpj', 'razao_social', 'nome_fantasia', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'uf',
            'municipio_ibge', 'inscricao_estadual', 'inscricao_municipal', 'regime'].forEach(k => { r[k] = n[k]; });
        r.cidade = n.municipio;
        if (!t(r.endereco) && n.logradouro && n.numero) r.endereco = montarEndereco(n);
        const derivado = { cep: n.cep, municipio_ibge: n.municipio_ibge, municipio_nome: n.municipio, uf: n.uf, inscricao_municipal: n.inscricao_municipal, op_simples: opSimplesDoRegime(n.regime) };
        const temDados = Object.keys(derivado).some(k => derivado[k] !== '');
        if (r.fiscal && typeof r.fiscal === 'object') r.fiscal = Object.assign({}, r.fiscal, derivado);
        else if (temDados) r.fiscal = derivado;
        return r;
    }

    // --- NF-e: dados da emissao ---
    // indPres: tabela oficial ind_pres (enumeracao do XSD, ide/indPres)
    const IND_PRES = lista('ind_pres');
    // tpRegimeIBSCBS (emit): lista e descricoes vem do XSD (NfeGruposXsd); CRT_DO_TP_REGIME e o unico mapa escrito a mao (conferido com o XSD em teste).
    const gruposXsd = () => (typeof require === 'function' ? (() => { try { return require('./nfe-grupos-xsd.js'); } catch (e) { return null; } })() : null) || raiz.NfeGruposXsd || { enums: {}, descricoes: {} };
    const TP_REGIME_IBSCBS = () => { const g = gruposXsd(); return (g.enums.tpRegimeIBSCBS || []).map(v => ({ v, l: v + ' \u2014 ' + ((g.descricoes.tpRegimeIBSCBS || {})[v] || '') })); };
    const CRT_DO_TP_REGIME = { '1': [1, 2], '2': [3], '3': [3], '4': [3] };
    // Regra unica de quando a nota gera IBS/CBS: Regime Normal, ou Simples/excesso de sublimite com a opcao (tpRegimeIBSCBS 1). Nunca MEI.
    function geraIbsCbs(regime, nfe) {
        const r = t(regime);
        if (r === 'normal') return true;
        return (r === 'simples' || r === 'simples_excesso') && normalizarNfe(nfe).trib.tp_regime_ibscbs === '1';
    }
    const TRIB_ALIQ = [['p_cbs', 'CBS'], ['p_ibs_uf', 'IBS estadual'], ['p_ibs_mun', 'IBS municipal']];
    function aliqIbsCbs(v) { const s = t(v).replace(',', '.'); return /^\d{1,3}(\.\d{1,4})?$/.test(s) && Number(s) <= 100; }
    function inteiro(v, padrao) {
        if (v == null || t(v) === '') return padrao;
        const s = t(v);
        return /^\d{1,15}$/.test(s) ? Number(s) : NaN;
    }
    // Modo contingencia SVC (homologacao): { ativa, tipo, dh_entrada, justificativa, usuario, historico:[{ acao, dh, usuario, justificativa? }] }.
    // So entra no objeto quando ligado ou com historico; salvar a configuracao preserva.
    const HIST_MAX = 50;
    function normalizarContingencia(c) {
        if (!c || typeof c !== 'object') return null;
        const hist = (Array.isArray(c.historico) ? c.historico : []).filter(h => h && typeof h === 'object' && (h.acao === 'entrada' || h.acao === 'saida')).slice(-HIST_MAX);
        const ativa = c.ativa === true && (c.tipo === 'SVC-AN' || c.tipo === 'SVC-RS');
        if (!ativa && !hist.length) return null;
        if (!ativa) return { ativa: false, historico: hist };
        return { ativa: true, tipo: c.tipo, dh_entrada: t(c.dh_entrada), justificativa: t(c.justificativa), usuario: t(c.usuario), historico: hist };
    }
    function isoDe(agora) { const d = agora instanceof Date ? agora : new Date(agora == null ? Date.now() : agora); return d.toISOString(); }
    function tipoSvcDaUf(uf) {
        const X = raiz.NfeXmlCore || (typeof require === 'function' ? require('./nfe-xml-core.js') : null);
        return X && X.tipoSvc ? X.tipoSvc(uf) : null;
    }
    function entrarContingencia(nfe, o) {
        o = o || {};
        const n = normalizarNfe(nfe);
        if (n.contingencia && n.contingencia.ativa) return { erros: ['A contingência já está ligada.'] };
        const tipo = tipoSvcDaUf(t(o.uf).toUpperCase());
        if (!tipo) return { erros: ['Não há contingência SVC para o estado da empresa.'] };
        const just = t(o.justificativa);
        if (just.length < 15 || just.length > 256) return { erros: ['A justificativa deve ter de 15 a 256 caracteres.'] };
        const dh = isoDe(o.agora), usuario = t(o.usuario);
        const hist = ((n.contingencia && n.contingencia.historico) || []).concat([{ acao: 'entrada', dh, usuario, justificativa: just }]).slice(-HIST_MAX);
        return { ok: true, nfe: Object.assign({}, n, { contingencia: { ativa: true, tipo, dh_entrada: dh, justificativa: just, usuario, historico: hist } }) };
    }
    function sairContingencia(nfe, o) {
        o = o || {};
        const n = normalizarNfe(nfe);
        if (!n.contingencia || !n.contingencia.ativa) return { erros: ['A contingência não está ligada.'] };
        const hist = n.contingencia.historico.concat([{ acao: 'saida', dh: isoDe(o.agora), usuario: t(o.usuario) }]).slice(-HIST_MAX);
        return { ok: true, nfe: Object.assign({}, n, { contingencia: { ativa: false, historico: hist } }) };
    }
    function normalizarNfe(x) {
        x = x && typeof x === 'object' ? x : {};
        const tr = x.trib && typeof x.trib === 'object' ? x.trib : {};
        // faixas ja inutilizadas na SEFAZ (NfeEventoCore): preservadas ao salvar a configuracao; so entram quando ha alguma
        const inut = (Array.isArray(x.inutilizacoes) ? x.inutilizacoes : []).filter(i => i && typeof i === 'object'
            && Number.isInteger(Number(i.inicio)) && Number.isInteger(Number(i.fim)) && i.serie !== '' && i.serie != null && Number.isInteger(Number(i.serie)));
        const cont = normalizarContingencia(x.contingencia);
        return Object.assign({
            modelo: '55',
            serie: inteiro(x.serie, 1),
            proximo_numero: inteiro(x.proximo_numero, 1),
            ambiente: x.ambiente === 'producao' ? 'producao' : 'homologacao',
            finalidade: FINALIDADES.some(f => f.v === t(x.finalidade)) ? t(x.finalidade) : '1',
            natureza_operacao: t(x.natureza_operacao),
            emite: x.emite === true,
            // configuracao tributaria (NF-e): sem valor sugerido; o contador informa
            trib: {
                ind_pres: t(tr.ind_pres), p_cbs: t(tr.p_cbs), p_ibs_uf: t(tr.p_ibs_uf), p_ibs_mun: t(tr.p_ibs_mun), tp_regime_ibscbs: t(tr.tp_regime_ibscbs),
                isuf_emit: soDig(tr.isuf_emit), id_adicional: CC.normalizar(tr.id_adicional),
                informar_vitem: t(tr.informar_vitem) === '1' ? '1' : ''   // opcional (vItem/vNFTot ate 2027): so o contador liga
            }
        }, inut.length ? { inutilizacoes: inut } : {}, cont ? { contingencia: cont } : {});
    }
    function cpfValido(c) {
        c = String(c == null ? '' : c);
        if (!/^\d{11}$/.test(c) || /^(\d)\1{10}$/.test(c)) return false;
        const dv = n => { const s = c.slice(0, n).split('').reduce((a, d, i) => a + Number(d) * (n + 1 - i), 0) * 10 % 11; return s === 10 ? 0 : s; };
        return Number(c[9]) === dv(9) && Number(c[10]) === dv(10);
    }
    // identificacao adicional (CPF de 11 digitos ou CNPJ de 14 caracteres, com DV valido); vazio nunca da erro
    function erroIdAdicional(dig, prefixo) {
        const d = CC.normalizar(dig), p = prefixo || '';
        if (d === '') return '';
        const tipo = CC.tipoDoc(d);
        if (tipo === 'cpf') return cpfValido(d) ? '' : p + 'o CPF n\u00e3o \u00e9 v\u00e1lido.';
        if (d.length === 14) return cnpjValido(d) ? '' : p + 'o CNPJ n\u00e3o \u00e9 v\u00e1lido.';
        return p + 'informe um CPF (11 d\u00edgitos) ou um CNPJ (14 caracteres, letras e n\u00fameros).';
    }
    // regime (opcional): com ele, exige a configuracao tributaria (indPres sempre; aliquotas do IBS/CBS quando FiscalEmpresaCore.geraIbsCbs: Regime Normal, ou Simples/excesso de sublimite com tpRegimeIBSCBS 1, nunca MEI).
    function validarNfe(n, regime) {
        n = n && typeof n === 'object' ? n : {};
        const p = [];
        if (!Number.isInteger(n.serie) || n.serie < 0 || n.serie > 999) p.push('Série deve ser um número inteiro de 0 a 999.');
        if (!Number.isInteger(n.proximo_numero) || n.proximo_numero < 1 || n.proximo_numero > 999999999) p.push('Próximo número deve ser um inteiro de 1 a 999999999.');
        if (t(n.natureza_operacao).length > 60) p.push('Natureza da operação deve ter no máximo 60 caracteres.');
        { // 3c4: Suframa e identificacao adicional do emitente (sempre; vazio nunca da erro)
            const tr0 = n.trib && typeof n.trib === 'object' ? n.trib : {};
            const su = soDig(tr0.isuf_emit);
            if (su !== '' && su.length !== 8 && su.length !== 9) p.push('Configura\u00e7\u00e3o tribut\u00e1ria: a inscri\u00e7\u00e3o do emitente na Suframa (ISUFEmit) deve ter 8 ou 9 d\u00edgitos.');
            const ea = erroIdAdicional(tr0.id_adicional, 'Configura\u00e7\u00e3o tribut\u00e1ria: identifica\u00e7\u00e3o adicional do emitente: ');
            if (ea) p.push(ea);
        }
        if (regime !== undefined) {
            const tr = n.trib && typeof n.trib === 'object' ? n.trib : {};
            if (!IND_PRES.some(o => o.v === t(tr.ind_pres))) p.push('Configuração tributária: escolha a presença do comprador (indPres).');
            else if (t(tr.ind_pres) === '4') p.push('Configuração tributária: a presença 4 (entrega em domicílio) é só da NFC-e; a NF-e com ela é rejeitada (rejeição 794). Escolha outra presença.');
            const tp = t(tr.tp_regime_ibscbs), rg = t(regime);
            const validos = gruposXsd().enums.tpRegimeIBSCBS || [];
            if (tp !== '' && !validos.includes(tp)) p.push('Configuração tributária: o tipo de regime do IBS/CBS (tpRegimeIBSCBS) deve ser ' + validos.slice(0, -1).join(', ') + ' ou ' + validos[validos.length - 1] + ', ou ficar em branco.');
            else if (tp !== '' && rg === 'mei') p.push('Configuração tributária: o tpRegimeIBSCBS não vale para o MEI (CRT 4); deixe em branco em Configuração Fiscal.');
            else if (tp !== '' && CRT[rg] && !CRT_DO_TP_REGIME[tp].includes(CRT[rg])) {
                const quem = CRT_DO_TP_REGIME[tp].includes(1) ? 'Simples Nacional (CRT 1 ou 2)' : 'Regime Normal (CRT 3)';
                p.push('Configuração tributária: o tpRegimeIBSCBS ' + tp + ' é de contribuinte do ' + quem + ', mas a empresa é ' + REGIMES.find(x => x.v === rg).l + ' (CRT ' + CRT[rg] + '); corrija em Configuração Fiscal.');
            }
            if (geraIbsCbs(regime, n)) {
                TRIB_ALIQ.forEach(([k, nome]) => {
                    if (!aliqIbsCbs(tr[k])) p.push('Configuração tributária: informe a alíquota do ' + nome + ' em % (0 a 100, até 4 casas).');
                });
            }
        }
        return p;
    }

    // Geradas: 1 a 6 (3a: 1 a 4; 3c3: 5 nota de credito e 6 nota de debito). Mantida exportada: os chamadores nao mudam.
    function pendenciaFinalidade(cod) {
        return '';
    }

    // Finalidade padrao da empresa: so a 1. Complementar, ajuste e devolucao (2, 3, 4) sao escolhidas em cada nota (parte 3a, decisao 3).
    function pendenciaFinalidadeEmpresa(cod) {
        const c = t(cod);
        if (c === '' || c === '1') return '';
        if (c === '5' || c === '6') return 'Configura\u00e7\u00e3o da NF-e: a finalidade padr\u00e3o da empresa s\u00f3 pode ser 1 \u2013 NF-e normal. Nota de cr\u00e9dito e nota de d\u00e9bito s\u00e3o escolhidas em cada nota.';
        return 'Configura\u00e7\u00e3o da NF-e: a finalidade padr\u00e3o da empresa s\u00f3 pode ser 1 \u2013 NF-e normal. Complementar, ajuste e devolu\u00e7\u00e3o s\u00e3o escolhidas em cada nota.';
    }

    const api = { pendenciaFinalidade, pendenciaFinalidadeEmpresa, cnpjValido, cpfValido, erroIdAdicional, REGIMES, FINALIDADES, IND_PRES, TP_REGIME_IBSCBS, CRT_DO_TP_REGIME, geraIbsCbs, opSimplesDoRegime, regimeDoOpSimples, crtDoRegime, dadosFiscais, normalizarDados, validarDados, aplicarNaEmpresa, normalizarNfe, validarNfe, entrarContingencia, sairContingencia };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.FiscalEmpresaCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
