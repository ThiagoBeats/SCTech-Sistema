'use strict';
// Transporte da NF-e (parte 4b): grupo transp inteiro (modalidade, transportadora, retencao de ICMS, veiculo e reboques ou vagao ou balsa,
// volumes e lacres). Normaliza, valida o formato com as rejeicoes oficiais e gera o XML na ordem do XSD (leiauteNFe_v4.00.xsd, transp; TDec_1203
// dos pesos). So funcoes puras — sem DOM, sem db, sem rede. Nada e presumido: vazio e vazio; valores e pesos por texto, nunca por ponto flutuante.
// Regras: docs/superpowers/specs/2026-12-22-nfe-p4b-transporte-design.md.
(function (raiz) {

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''));
    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    const TX = () => (typeof require === 'function' ? require('./nfe-xml-impostos-core.js') : raiz.NfeXmlImpostosCore);
    const FE = () => (typeof require === 'function' ? require('./fiscal-empresa-core.js') : raiz.FiscalEmpresaCore);
    const tam = s => TX().txt(s).length;   // tamanho do que vai para o XML (depois do tratamento do texto)
    const objeto = x => !!x && typeof x === 'object' && !Array.isArray(x);
    const maius = s => s.replace(/[a-z]/g, c => c.toUpperCase());   // so ASCII

    const MAX_REBOQUES = 5;
    const MAX_VOLUMES = 5000;
    const MAX_LACRES = 5000;
    const MODALIDADES = ['0', '1', '2', '3', '4', '9'];
    const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO', 'EX'];
    const RE_PLACA = /^(?:[A-Z]{2,3}[0-9]{4}|[A-Z]{3,4}[0-9]{3}|[A-Z0-9]{7})$/;
    const RE_PESO = /^(?:0|0\.[0-9]{3}|[1-9][0-9]{0,11}(?:\.[0-9]{3})?)$/;
    const RE_PCT = /^(?:0|0\.[0-9]{2,4}|[1-9][0-9]{0,2}(?:\.[0-9]{2,4})?)$/;
    const CAMPOS_RET = ['vServ', 'vBCRet', 'pICMSRet', 'vICMSRet', 'CFOP', 'cMunFG'];
    const CAMPOS_VOL = ['qVol', 'esp', 'marca', 'nVol', 'pesoL', 'pesoB'];

    // Tabelas oficiais (so quando disponiveis); senao a lista fixa acima
    const itensDe = nome => {
        if (typeof require === 'function') { try { return require('./tabelas-fiscais/' + nome + '.js').itens || []; } catch (e) { /* cai no global */ } }
        const g = raiz.TabelasFiscais;
        return (g && g[nome] && g[nome].itens) || [];
    };
    const codigosDe = (nome, padrao) => { const l = itensDe(nome).map(i => i.codigo); return l.length ? l : padrao; };

    // Numero por texto: com virgula, os pontos sao milhar (1.234,56); sem virgula, o ponto e decimal (12.5). Devolve { int, dec } ou null.
    function numero(texto) {
        const s = t(texto);
        const m = s.includes(',') ? /^(\d+|\d{1,3}(?:\.\d{3})+),(\d+)$/.exec(s) : /^(\d+)(?:\.(\d+))?$/.exec(s);
        if (!m) return null;
        return { int: m[1].replace(/\./g, '').replace(/^0+(?=\d)/, ''), dec: m[2] || '' };
    }
    // Forma canonica ('1234.50', '12.500') ou, se nao for numero valido nos limites, o texto como digitado (o validar acusa)
    function reais(texto) {
        const s = t(texto);
        if (s === '') return '';
        const n = numero(s);
        return !n || n.int.length > 13 || n.dec.length > 2 ? s : n.int + '.' + n.dec.padEnd(2, '0');
    }
    function peso(texto) {
        const s = t(texto);
        if (s === '') return '';
        const n = numero(s);
        return !n || n.int.length > 12 || n.dec.length > 3 ? s : n.int + '.' + n.dec.padEnd(3, '0');
    }
    function percentual(texto) {
        const s = t(texto);
        if (s === '') return '';
        const n = numero(s);
        if (!n || n.int.length > 3 || n.dec.length > 4) return s;
        const dec = n.dec.replace(/0+$/, '');
        return dec === '' ? n.int : n.int + '.' + dec.padEnd(2, '0');
    }

    // Reais em centavos inteiros; '' = 0; invalido, negativo ou fora de 13 inteiros/2 casas = null
    function centavos(texto) {
        const s = t(texto);
        if (s === '') return 0;
        const n = numero(s);
        if (!n || n.int.length > 13 || n.dec.length > 2) return null;
        return Number(n.int + n.dec.padEnd(2, '0'));
    }

    const placaNorm = v => maius(t(v)).replace(/[\s-]/g, '');
    const veicNorm = o => { const s = objeto(o) ? o : {}; return { placa: placaNorm(s.placa), UF: maius(t(s.UF)), RNTC: t(s.RNTC) }; };
    const veicVazio = v => v.placa === '' && v.UF === '' && v.RNTC === '';

    // Frete completo do spec; entrada nao-objeto devolve o padrao (modFrete 9, tudo vazio)
    function normalizar(x) {
        const o = objeto(x) ? x : {};
        const tr = objeto(o.transporta) ? o.transporta : {};
        const rt = objeto(o.retTransp) ? o.retTransp : {};
        const retTransp = {};
        CAMPOS_RET.forEach(k => { retTransp[k] = t(rt[k]); });
        retTransp.vServ = reais(rt.vServ); retTransp.vBCRet = reais(rt.vBCRet); retTransp.vICMSRet = reais(rt.vICMSRet);
        retTransp.pICMSRet = percentual(rt.pICMSRet);
        retTransp.CFOP = maius(t(rt.CFOP));
        const volumes = (Array.isArray(o.volumes) ? o.volumes : []).filter(objeto).map(v => {
            const r = {};
            CAMPOS_VOL.forEach(k => { r[k] = t(v[k]); });
            r.pesoL = peso(v.pesoL); r.pesoB = peso(v.pesoB);
            r.lacres = (Array.isArray(v.lacres) ? v.lacres : []).map(t).filter(l => l !== '');
            return r;
        }).filter(v => v.lacres.length > 0 || CAMPOS_VOL.some(k => v[k] !== ''));
        return {
            modFrete: t(o.modFrete) || '9',
            transporta: { doc: CC.normalizar(t(tr.doc)), xNome: t(tr.xNome), IE: maius(t(tr.IE)), xEnder: t(tr.xEnder), xMun: t(tr.xMun), UF: maius(t(tr.UF)) },
            retTransp,
            veiculo: veicNorm(o.veiculo),
            reboques: (Array.isArray(o.reboques) ? o.reboques : []).map((r, i) => Object.assign(veicNorm(r), { pos: i + 1 })).filter(v => !veicVazio(v)),
            vagao: t(o.vagao), balsa: t(o.balsa),
            volumes,
            vFrete: reais(o.vFrete), vSeg: reais(o.vSeg), vOutro: reais(o.vOutro)
        };
    }

    const temTransporta = tr => ['doc', 'xNome', 'IE', 'xEnder', 'xMun', 'UF'].some(k => tr[k] !== '');
    const temRet = r => CAMPOS_RET.some(k => r[k] !== '');

    // CPF: igual (11 digitos); CNPJ: mesma raiz (8 primeiros), filial vale. Tipos diferentes nunca casam.
    function mesmoDoc(a, b) {
        const ta = CC.tipoDoc(a);
        if (ta === '' || ta !== CC.tipoDoc(b)) return false;
        return ta === 'cpf' ? CC.normalizar(a) === CC.normalizar(b) : CC.mesmaRaiz(a, b);
    }

    // Formato e, com ctx { idDest, tpNF, emitenteDoc, destinatarioDoc }, as regras cruzadas com a operacao
    function validar(x, ctx) {
        const n = normalizar(x);
        const erros = [];
        const add = m => erros.push('Transporte: ' + m);
        const ufs = codigosDe('uf', UFS.slice(0, -1)).filter(u => u !== 'EX').concat('EX');

        if (!codigosDe('mod_frete', MODALIDADES).includes(n.modFrete)) add('escolha a modalidade do frete.');

        // transportadora
        const tr = n.transporta;
        if (n.modFrete === '9' && temTransporta(tr)) add('com a modalidade 9 (sem ocorrência de transporte) não informe a transportadora (rejeição 845).');
        const pt = 'transportadora: ';
        if (tr.doc !== '') {
            if (CC.tipoDoc(tr.doc) === 'cpf') { if (!FE().cpfValido(tr.doc)) add(pt + 'o CPF não é válido (rejeição 543).'); }
            else if (!CC.valido(tr.doc)) add(pt + CC.MSG_INVALIDO + ' (rejeição 542)');
        }
        if (tr.xNome !== '' && (tam(tr.xNome) < 2 || tam(tr.xNome) > 60)) add(pt + 'o nome deve ter de 2 a 60 caracteres.');
        if (tam(tr.xEnder) > 60) add(pt + 'o endereço deve ter até 60 caracteres.');
        if (tam(tr.xMun) > 60) add(pt + 'o município deve ter até 60 caracteres.');
        if (tr.UF !== '' && !ufs.includes(tr.UF)) add(pt + 'a UF não existe.');
        if (tr.IE !== '') {
            if (tr.UF === '') add(pt + 'informe a UF junto com a inscrição estadual (rejeição 559).');
            else if (tr.IE !== 'ISENTO' && !/^\d{2,14}$/.test(tr.IE)) add(pt + 'a inscrição estadual não é válida para a UF (rejeição 544); use ISENTO ou deixe em branco se não for contribuinte.');
        }

        // retencao de ICMS
        const rt = n.retTransp;
        if (temRet(rt)) {
            const pr = 'retenção de ICMS: ';
            if (CAMPOS_RET.some(k => rt[k] === '')) add(pr + 'informe os seis campos ou nenhum.');
            const NOME = { vServ: 'o valor do serviço', vBCRet: 'a base de cálculo', vICMSRet: 'o valor do ICMS retido' };
            ['vServ', 'vBCRet', 'vICMSRet'].forEach(k => { if (rt[k] !== '' && centavos(rt[k]) === null) add(pr + NOME[k] + ' deve ser em reais, sem sinal, com até 13 inteiros e 2 casas.'); });
            if (rt.pICMSRet !== '' && !RE_PCT.test(rt.pICMSRet)) add(pr + 'a alíquota deve ser um percentual sem sinal, com até 3 inteiros e de 2 a 4 casas (ex.: 12 ou 7,5000).');
            if (rt.CFOP !== '' && !/^[123567][0-9]{3}$/.test(rt.CFOP)) add(pr + 'o CFOP deve ter 4 algarismos e começar por 1, 2, 3, 5, 6 ou 7 (rejeição 722).');
            if (rt.cMunFG !== '' && !/^[0-9]{7}$/.test(rt.cMunFG)) add(pr + 'o município deve ter 7 algarismos, o código do IBGE (rejeição 288).');
        }

        // veiculo, reboques, vagao, balsa
        const veic = (rot, v) => {
            if (!RE_PLACA.test(v.placa)) add(rot + ': a placa deve ter 7 caracteres (ex.: ABC1D23 ou ABC1234), em maiúsculas e sem hífen.');
            if (v.UF !== '' && !ufs.includes(v.UF)) add(rot + ': a UF não existe.');
            if (tam(v.RNTC) > 20) add(rot + ': o RNTC deve ter de 1 a 20 caracteres.');
        };
        const temVeic = !veicVazio(n.veiculo);
        if (temVeic) veic('veículo', n.veiculo);
        n.reboques.forEach(v => veic('reboque ' + v.pos, v));   // numeracao da lista que o usuario ve (o reboque vazio some, a posicao fica)
        if (n.reboques.length > MAX_REBOQUES) add('no máximo ' + MAX_REBOQUES + ' reboques.');
        if (n.vagao !== '' && tam(n.vagao) > 20) add('vagão: deve ter de 1 a 20 caracteres.');
        if (n.balsa !== '' && tam(n.balsa) > 20) add('balsa: deve ter de 1 a 20 caracteres.');
        if ([temVeic || n.reboques.length > 0, n.vagao !== '', n.balsa !== ''].filter(Boolean).length > 1)
            add('informe só veículo (com reboques), ou vagão, ou balsa; não dois deles.');

        // volumes (a numeracao e a da lista ja normalizada)
        if (n.volumes.length > MAX_VOLUMES) add('no máximo ' + MAX_VOLUMES + ' volumes.');
        n.volumes.forEach((v, i) => {
            const pv = 'volume ' + (i + 1) + ': ';
            if (v.qVol !== '' && !/^[0-9]{1,15}$/.test(v.qVol)) add(pv + 'a quantidade deve ter só algarismos (até 15).');
            [['esp', 'a espécie'], ['marca', 'a marca'], ['nVol', 'a numeração']].forEach(([k, nome]) => { if (tam(v[k]) > 60) add(pv + nome + ' deve ter de 1 a 60 caracteres.'); });
            [['pesoL', 'líquido'], ['pesoB', 'bruto']].forEach(([k, nome]) => { if (v[k] !== '' && !RE_PESO.test(v[k])) add(pv + 'o peso ' + nome + ' deve ser em kg, sem sinal, com até 12 inteiros e 3 casas (ex.: 12,500).'); });
            if (v.lacres.length > MAX_LACRES) add(pv + 'no máximo ' + MAX_LACRES + ' lacres.');
            v.lacres.forEach((l, j) => { if (tam(l) < 1 || tam(l) > 60) add(pv + 'o lacre ' + (j + 1) + ' deve ter de 1 a 60 caracteres.'); });
        });

        // regras cruzadas com a operacao (so com ctx): 868 e 846/848
        if (objeto(ctx)) {
            if (t(ctx.idDest) === '2' && (temVeic || n.reboques.length > 0)) add('em operação interestadual não informe veículo nem reboque (rejeição 868); use o campo de observações se precisar da placa.');
            // 846 (modalidade 3): saida = emitente, entrada = destinatario (o remetente e o E02); 848 (modalidade 4): saida = destinatario;
            // entrada: texto oficial ambiguo, so aviso (avisos). tpNF fora de 0 e 1: nada.
            const tp = t(ctx.tpNF);
            const proprio = { '3': ['transporte próprio do remetente', 'remetente', '846', tp === '1' ? ctx.emitenteDoc : tp === '0' ? ctx.destinatarioDoc : null],
                '4': ['transporte próprio do destinatário', 'destinatário', '848', tp === '1' ? ctx.destinatarioDoc : null] }[n.modFrete];
            const docOk = tr.doc !== '' && (CC.tipoDoc(tr.doc) === 'cpf' ? FE().cpfValido(tr.doc) : CC.valido(tr.doc));
            if (proprio && proprio[3] !== null && docOk && !mesmoDoc(tr.doc, proprio[3]))
                add('com a modalidade ' + n.modFrete + ' (' + proprio[0] + ') a transportadora deve ser o próprio ' + proprio[1] + ' (rejeição ' + proprio[2] + ').');
        }

        // frete, seguro e outras despesas (cabecalho)
        if ([n.vFrete, n.vSeg, n.vOutro].some(v => v !== '' && centavos(v) === null))
            erros.push('Frete, seguro ou outras despesas: o valor deve ser em reais, sem sinal, com até 13 inteiros e 2 casas.');
        return erros;
    }

    // O grupo transp na ordem do XSD; `el(nome, valor)` e `tag(nome, ...filhos)` sao os ajudantes de nfe-xml-core. Vazios omitidos. Supoe validar limpo.
    function paraXml(x, el, tag) {
        const n = normalizar(x);
        const tx = (nome, v) => (v === '' ? '' : el(nome, TX().txt(v)));
        const ve = (nome, v) => (v === '' ? '' : el(nome, v));
        const veiculo = (nome, v) => tag(nome, el('placa', v.placa), ve('UF', v.UF), tx('RNTC', v.RNTC));
        const partes = [el('modFrete', n.modFrete)];
        const tr = n.transporta;
        if (temTransporta(tr)) {
            partes.push(tag('transporta', tr.doc === '' ? '' : el(CC.tipoDoc(tr.doc) === 'cpf' ? 'CPF' : 'CNPJ', tr.doc),
                tx('xNome', tr.xNome), ve('IE', tr.IE), tx('xEnder', tr.xEnder), tx('xMun', tr.xMun), ve('UF', tr.UF)));
        }
        const rt = n.retTransp;
        if (temRet(rt)) partes.push(tag('retTransp', CAMPOS_RET.map(k => el(k, rt[k])).join('')));
        if (!veicVazio(n.veiculo) || n.reboques.length > 0) {
            if (!veicVazio(n.veiculo)) partes.push(veiculo('veicTransp', n.veiculo));
            n.reboques.forEach(r => partes.push(veiculo('reboque', r)));
        } else if (n.vagao !== '') partes.push(tx('vagao', n.vagao));
        else if (n.balsa !== '') partes.push(tx('balsa', n.balsa));
        n.volumes.forEach(v => {
            partes.push(tag('vol', tx('qVol', v.qVol), tx('esp', v.esp), tx('marca', v.marca), tx('nVol', v.nVol), ve('pesoL', v.pesoL), ve('pesoB', v.pesoB),
                v.lacres.map(l => tag('lacres', el('nLacre', TX().txt(l)))).join('')));
        });
        return tag('transp', partes.join(''));
    }

    // Avisos (nunca bloqueiam); despesas: { vFrete, vSeg, vOutro } em numero
    function avisos(x, despesas, ctx) {
        const n = normalizar(x);
        const d = objeto(despesas) ? despesas : {};
        const out = [];
        if (n.modFrete === '9' && [d.vFrete, d.vSeg, d.vOutro].some(v => { const n2 = numero(v); return !!n2 && /[1-9]/.test(n2.int + n2.dec); })) out.push('Transporte: há frete, seguro ou outras despesas com a modalidade 9 (sem ocorrência de transporte); confira a modalidade.');
        if (n.reboques.length > 0 && veicVazio(n.veiculo)) out.push('Transporte: há reboque sem veículo; confira.');
        if (n.modFrete === '4' && n.transporta.doc !== '' && objeto(ctx) && t(ctx.tpNF) === '0')
            out.push('Transporte: com a modalidade 4 em nota de entrada, a transportadora deve ser a empresa que recebe a mercadoria (o emitente da nota); a regra oficial não detalha este caso (não confirmado, não bloqueia).');
        return out;
    }

    const api = { MAX_REBOQUES, MAX_VOLUMES, MAX_LACRES, normalizar, centavos, validar, avisos, paraXml };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaTransporteCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
