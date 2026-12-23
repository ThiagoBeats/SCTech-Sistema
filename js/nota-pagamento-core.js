'use strict';
// Pagamento da NF-e (parte 4a): ate 100 formas (detPag), grupo do cartao, troco. Normaliza o formato novo e o antigo, valida linha a linha
// e os totais, e devolve as linhas efetivas para o XML. So funcoes puras — sem DOM, sem db, sem rede. Nada e presumido nem calculado:
// vazio e vazio; o troco e o digitado (so conferido). Regras: docs/superpowers/specs/2026-12-22-nfe-p4a-pagamento-cobranca-design.md.
(function (raiz) {

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' && Number.isFinite(v) ? String(v) : ''));
    const soDig = v => t(v).replace(/\D/g, '');
    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    const NI = () => (typeof require === 'function' ? require('./nota-ibs-item-core.js') : raiz.NotaIbsItemCore);
    const TX = () => (typeof require === 'function' ? require('./nfe-xml-impostos-core.js') : raiz.NfeXmlImpostosCore);
    const tam = s => TX().txt(s).length;   // tamanho do que vai para o XML (depois do tratamento do texto)
    const FE = () => (typeof require === 'function' ? require('./fiscal-empresa-core.js') : raiz.FiscalEmpresaCore);

    const CARTAO_TPAG = ['03', '04', '10', '11', '12', '13', '15', '17', '18'];
    const MAX_LINHAS = 100;
    const TROCO_MAX = 30000000;   // R$ 300.000,00 em centavos (rejeicao 965)

    // Tabelas oficiais: ctx.tabelas (testes) > require > global da pagina (script da tabela antes deste)
    const itensDe = (nome, ctx) => {
        if (ctx && ctx.tabelas && ctx.tabelas[nome]) return ctx.tabelas[nome].itens || [];
        if (typeof require === 'function') { try { return require('./tabelas-fiscais/' + nome + '.js').itens || []; } catch (e) { /* cai no global */ } }
        const g = raiz.TabelasFiscais;
        return (g && g[nome] && g[nome].itens) || [];
    };
    const vigenteEm = (i, d) => !d || ((!i.inicio || d >= i.inicio) && (!i.fim || d <= i.fim));
    const valeEm = (nome, cod, dataISO, ctx) => cod !== '' && itensDe(nome, ctx).some(i => i.codigo === cod && vigenteEm(i, dataISO));

    const CAMPOS_CARD = ['tpIntegra', 'CNPJ', 'tBand', 'cAut', 'CNPJReceb', 'idTermPag'];
    const linhaVazia = () => ({ indPag: '', tPag: '', xPag: '', vPag: '', dPag: '', CNPJPag: '', UFPag: '', card: { tpIntegra: '', CNPJ: '', tBand: '', cAut: '', CNPJReceb: '', idTermPag: '' } });
    const objeto = x => !!x && typeof x === 'object' && !Array.isArray(x);

    function linhaNormal(o) {
        const l = linhaVazia();
        l.indPag = t(o.indPag); l.tPag = t(o.tPag); l.xPag = t(o.xPag); l.vPag = t(o.vPag); l.dPag = t(o.dPag);
        l.CNPJPag = CC.normalizar(o.CNPJPag); l.UFPag = t(o.UFPag).toUpperCase();
        const c = objeto(o.card) ? o.card : {};
        CAMPOS_CARD.forEach(k => { l.card[k] = t(c[k]); });
        l.card.CNPJ = CC.normalizar(c.CNPJ); l.card.CNPJReceb = CC.normalizar(c.CNPJReceb);
        return l;
    }

    // Formato novo { linhas: [...], vTroco } ou antigo { tPag, indPag, xPag } (uma linha; xPag so na forma 99). Ausente/lixo: uma linha vazia.
    function normalizar(x) {
        if (!objeto(x)) return { linhas: [linhaVazia()], vTroco: '' };
        if (Array.isArray(x.linhas)) {
            const ls = x.linhas.filter(objeto).map(linhaNormal);
            return { linhas: ls.length ? ls : [linhaVazia()], vTroco: t(x.vTroco) };
        }
        const l = linhaVazia();
        l.tPag = t(x.tPag); l.indPag = t(x.indPag);
        if (l.tPag === '99') l.xPag = t(x.xPag);
        return { linhas: [l], vTroco: '' };
    }

    const temCard = l => !!l && objeto(l.card) && CAMPOS_CARD.some(k => t(l.card[k]) !== '');
    const semValor = tPag => tPag === '90' || tPag === '91';

    // vPag em centavos; vazio: linha unica = total da nota (0 nas formas 90/91), formas 90/91 = 0; senao null
    function valorEfetivo(linha, unica, vNF) {
        const v = t(linha && linha.vPag);
        if (v !== '') return NI().centavos(v);
        if (semValor(t(linha && linha.tPag))) return 0;
        return unica ? vNF : null;
    }

    const dataReal = s => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return false;
        const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
    };
    const reais = c => (c < 0 ? '-' : '') + Math.floor(Math.abs(c) / 100) + ',' + String(Math.abs(c) % 100).padStart(2, '0');
    const FMT_DIN = ' em reais, sem sinal, com até 13 inteiros e 2 casas decimais';

    // ctx: { dataEmi (AAAA-MM-DD), finNFe, tabelas? }
    function validarLinhas(n, ctx) {
        const c = ctx || {};
        const nn = normalizar(n);
        const erros = [];
        const varias = nn.linhas.length > 1;
        const dataEmi = t(c.dataEmi);
        const fin = t(c.finNFe);
        nn.linhas.forEach((l, i) => {
            const tag = 'Forma de pagamento' + (varias ? ' ' + (i + 1) : '');
            const add = m => erros.push(m);
            const tpagOk = valeEm('tpag', l.tPag, dataEmi, c);
            if (!tpagOk) add(tag + ': escolha uma opção.');
            else if (l.tPag === '99' && (tam(l.xPag) < 2 || tam(l.xPag) > 60)) add(tag + ' "Outros": descreva o meio de pagamento (2 a 60 caracteres) (rejeição 441).');
            else if (l.tPag !== '99' && l.xPag !== '') add(tag + ': a descrição só vale na forma 99 - Outros; apague-a (rejeição 442).');
            if (l.indPag !== '' && !['0', '1'].includes(l.indPag)) add(tag + ': indicador (à vista/a prazo) inválido.');
            if (tpagOk && (fin === '3' || fin === '4') && l.tPag !== '90') add(tag + ': em nota de ajuste ou de devolução a forma de pagamento deve ser 90 - Sem pagamento (rejeição 871).');

            // valor
            const cent = l.vPag === '' ? null : NI().centavos(l.vPag);
            if (l.vPag !== '' && cent === null) add(tag + ': o valor deve ser' + FMT_DIN + ' (ex.: 1500,00).');
            else if (l.vPag === '' && varias && !semValor(l.tPag)) add(tag + ': informe o valor.');
            else if (cent !== null && semValor(l.tPag) && cent !== 0) add(tag + ': nas formas 90 e 91 o valor deve ser 0,00 (rejeição 904).');

            // data do pagamento
            if (l.dPag !== '') {
                if (!dataReal(l.dPag)) add(tag + ': data do pagamento inválida (use dia/mês/ano válidos).');
                else if (dataEmi !== '' && l.dPag > dataEmi) add(tag + ': a data do pagamento não pode ser depois da emissão da nota (rejeição 657).');
            }

            // quem pagou
            if ((l.CNPJPag === '') !== (l.UFPag === '')) add(tag + ': informe o CNPJ e a UF de quem pagou juntos, ou deixe os dois em branco.');
            else if (l.CNPJPag !== '') {
                if (!FE().cnpjValido(l.CNPJPag)) add(tag + ': o CNPJ de quem pagou não é válido (rejeição 961).');
                if (!itensDe('uf', c).some(u => u.codigo === l.UFPag && u.codigo !== 'EX')) add(tag + ': a UF de quem pagou não existe.');
            }

            // cartao
            if (temCard(l) && tpagOk) {
                const cd = l.card;
                if (!CARTAO_TPAG.includes(l.tPag)) add(tag + ': esta forma de pagamento não aceita os dados do cartão; apague-os (rejeição 963).');
                else {
                    const tp = cd.tpIntegra;
                    if (tp === '') add(tag + ': cartão: informe o tipo de integração.');
                    else if (!itensDe('tp_integra', c).some(u => u.codigo === tp)) add(tag + ': cartão: o tipo de integração não existe na tabela.');
                    else if (tp === '1' && (cd.CNPJ === '' || cd.cAut === '')) add(tag + ': cartão: com pagamento integrado, informe o CNPJ da credenciadora e a autorização (rejeição 392).');
                    if (cd.CNPJ !== '' && !FE().cnpjValido(cd.CNPJ)) add(tag + ': cartão: o CNPJ da credenciadora não é válido (rejeição 437).');
                    if (cd.CNPJReceb !== '' && !FE().cnpjValido(cd.CNPJReceb)) add(tag + ': cartão: o CNPJ do recebedor não é válido (rejeição 796).');
                    if (cd.tBand !== '' && !valeEm('tband', cd.tBand, dataEmi, c)) add(tag + ': cartão: a bandeira não existe na tabela oficial (rejeição 443).');
                    if (tam(cd.cAut) > 128) add(tag + ': cartão: a autorização deve ter de 1 a 128 caracteres.');
                    if (tam(cd.idTermPag) > 40) add(tag + ': cartão: o terminal deve ter até 40 caracteres.');
                }
            }
        });
        if (nn.linhas.length > MAX_LINHAS) erros.push('Pagamento: no máximo ' + MAX_LINHAS + ' formas de pagamento.');
        return erros;
    }

    // ctx: { vNF (centavos), finNFe, dataEmi?, tabelas? }. So confere os totais se as linhas estiverem sem erro.
    function validarTotais(n, ctx) {
        const c = ctx || {};
        const nn = normalizar(n);
        if (validarLinhas(nn, c).length) return [];
        const vNF = Number(c.vNF);
        const unica = nn.linhas.length === 1;
        const soma = nn.linhas.reduce((a, l) => a + valorEfetivo(l, unica, vNF), 0);
        const erros = [];
        const fin = t(c.finNFe);
        let troco = null;
        if (nn.vTroco !== '') {
            troco = NI().centavos(nn.vTroco);
            if (troco === null) erros.push('Pagamento: o troco deve ser' + FMT_DIN.replace(/^ em/, ' em') + '.');
        }
        if (soma < vNF && fin !== '3' && fin !== '4' && !nn.linhas.some(l => semValor(l.tPag)))
            erros.push('Pagamento: a soma das formas de pagamento (R$ ' + reais(soma) + ') é menor que o total da nota (R$ ' + reais(vNF) + ') (rejeição 865).');
        if (nn.vTroco === '' && soma > vNF)
            erros.push('Pagamento: a soma das formas de pagamento (R$ ' + reais(soma) + ') passa do total da nota (R$ ' + reais(vNF) + '); informe o troco (rejeição 866).');
        if (troco !== null) {
            if (troco !== soma - vNF) erros.push(soma <= vNF ? 'Pagamento: não informe troco: a soma das formas não passa do total da nota (rejeição 869).' : 'Pagamento: o troco deve ser R$ ' + reais(soma - vNF) + ', a soma das formas menos o total da nota (rejeição 869).');
            if (troco > TROCO_MAX) erros.push('Pagamento: o troco não pode passar de R$ ' + reais(TROCO_MAX) + ' (rejeição 965).');
        }
        return erros;
    }

    // Linhas para o XML (so chaves com valor); supoe validacao limpa
    function linhasXml(n, vNF) {
        const nn = normalizar(n);
        const unica = nn.linhas.length === 1;
        return nn.linhas.map(l => {
            const o = {};
            if (l.indPag !== '') o.indPag = l.indPag;
            o.tPag = l.tPag;
            if (l.xPag !== '') o.xPag = l.xPag;
            o.vPag = valorEfetivo(l, unica, vNF);
            if (l.dPag !== '') o.dPag = l.dPag;
            if (l.CNPJPag !== '') { o.CNPJPag = l.CNPJPag; o.UFPag = l.UFPag; }
            if (temCard(l)) {
                o.card = {};
                CAMPOS_CARD.forEach(k => { if (l.card[k] !== '') o.card[k] = l.card[k]; });
            }
            return o;
        });
    }
    function trocoXml(n) {
        const nn = normalizar(n);
        return nn.vTroco === '' ? undefined : NI().centavos(nn.vTroco);
    }

    const api = { CARTAO_TPAG, MAX_LINHAS, TROCO_MAX, normalizar, temCard, valorEfetivo, validarLinhas, validarTotais, linhasXml, trocoXml };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaPagamentoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
