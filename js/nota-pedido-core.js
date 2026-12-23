'use strict';
// Nucleo da nota a partir do pedido (parte 3 da NF-e): divide o pedido em NF-e (pecas) e NFS-e (mao de obra),
// com desconto proporcional, acessorios embutidos nas pecas, agrupamento de linhas, tributos e bloqueios.
// So funcoes puras — sem DOM, sem db, sem rede. Tudo em centavos inteiros. Regras: docs/superpowers/specs/2026-12-17-nota-do-pedido-design.md.
(function (raiz) {

    const PF = typeof require === 'function' ? require('./produtos-fiscais-core.js') : raiz.ProdutosFiscaisCore;
    const FE = typeof require === 'function' ? require('./fiscal-empresa-core.js') : raiz.FiscalEmpresaCore;
    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    // calculo unico da NF-e (js/nfe-calculo-core.js); resolvido na hora do uso
    const XC = () => (typeof require === 'function' ? require('./nfe-xml-core.js') : raiz.NfeXmlCore);
    const NO = () => (typeof require === 'function' ? require('./nota-operacao-core.js') : raiz.NotaOperacaoCore);
    const NC = () => (typeof require === 'function' ? require('./nfe-calculo-core.js') : raiz.NfeCalculoCore);
    const NI = () => (typeof require === 'function' ? require('./nota-ibs-item-core.js') : raiz.NotaIbsItemCore);
    const NR = () => (typeof require === 'function' ? require('./nota-item-ref-core.js') : raiz.NotaItemRefCore);
    const NIS = () => (typeof require === 'function' ? require('./nota-is-item-core.js') : raiz.NotaIsItemCore);

    const t = v => String(v == null ? '' : v).trim();
    const soDig = v => String(v == null ? '' : v).replace(/\D/g, '');
    const cent = v => Math.round((Number(v) || 0) * 100 + (Number(v) < 0 ? -1e-9 : 1e-9));
    const brl = c => { const a = Math.abs(c); return String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + String(a % 100).padStart(2, '0'); };
    const dinheiro = c => (c < 0 ? '-R$ ' : 'R$ ') + brl(c);
    const metros = v => { const n = Number(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) && n > 0 ? n.toFixed(2).replace('.', ',') : ''; };
    // siglas das UF, da tabela oficial "uf": no Node por require, no navegador pela pagina (script js/tabelas-fiscais/uf.js antes deste)
    const COD_UF = (function () {
        let tab = null;
        if (typeof require === 'function') { try { tab = require('./tabelas-fiscais/uf.js'); } catch (e) { /* cai no global */ } }
        if (!tab) tab = raiz.TabelasFiscais && raiz.TabelasFiscais.uf;
        return ((tab && tab.itens) || []).map(i => i.codigo);
    })();
    // tabela oficial do CFOP (js/tabelas-fiscais/cfop.js): no Node por require, no navegador pela pagina
    const tabelaCfop = () => {
        if (typeof require === 'function') { try { return require('./tabelas-fiscais/cfop.js'); } catch (e) { /* cai no global */ } }
        return (raiz.TabelasFiscais && raiz.TabelasFiscais.cfop) || { itens: [] };
    };
    const MSG_VALORES = 'Os valores do pedido não fecham com as peças, a mão de obra e o desconto; salve o pedido de novo.';

    function cpfValido(d) {
        if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
        for (let n = 9; n <= 10; n++) {
            let s = 0;
            for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
            if ((s * 10 % 11) % 10 !== Number(d[n])) return false;
        }
        return true;
    }
    const cnpjValido = d => CC.valido(d);

    function valorDoAmbiente(a) {
        const tec = (a && a.tecidos) || [];
        if (tec.length) return tec.reduce((s, x) => s + (Number(x && x.total_material) || 0), 0);
        return Number(a && a.total_material) || 0;
    }

    // Repartição por maior resto: total (inteiro >= 0) em partes proporcionais a pesos (inteiros >= 0).
    // Parte inteira de cada um; centavos que sobram vão para os maiores restos; empate -> linha anterior. Sem pesos -> partes iguais.
    function repartir(total, pesos) {
        const n = pesos.length;
        if (!n) return [];
        let w = pesos.map(p => BigInt(Math.max(0, p)));
        let soma = w.reduce((s, x) => s + x, 0n);
        if (soma === 0n) { w = w.map(() => 1n); soma = BigInt(n); }
        const tot = BigInt(total);
        const partes = w.map(x => (tot * x) / soma);
        const restos = w.map((x, i) => ({ i, r: (tot * x) % soma }));
        let sobra = Number(tot - partes.reduce((s, x) => s + x, 0n));
        restos.sort((a, b) => (a.r === b.r ? a.i - b.i : (a.r > b.r ? -1 : 1)));
        const out = partes.map(Number);
        for (let k = 0; k < sobra; k++) out[restos[k].i] += 1;
        return out;
    }

    function itemFiscal(estado, id) {
        const lst = estado && Array.isArray(estado.itens) ? estado.itens : [];
        return lst.find(i => i && i.id === id) || null;
    }
    // item fiscal do próprio ambiente (a persiana com usa_produto mantém o nome dela; os códigos são do alvo)
    function proprioDoAmbiente(estado, a) {
        if (a && a.produto_tipo === 'persiana') {
            const chave = PF.chaveModelo(a.persiana && a.persiana.modelo);
            return chave ? itemFiscal(estado, 'pers:' + chave) : null;
        }
        return itemFiscal(estado, 'cortina');
    }

    // Mesmo criterio de NfseDpsCore: usa o normalizador do sistema (app.js) quando existe; senao a copia da regra do pedido antigo de um ambiente.
    function ambientesDoPedido(ped) {
        ped = ped || {};
        if (typeof normalizarAmbientes === 'function') { try { return (normalizarAmbientes(ped) || []).filter(Boolean); } catch (e) { /* cai na copia */ } }
        if (Array.isArray(ped.ambientes) && ped.ambientes.length) return ped.ambientes.filter(Boolean);
        if (ped.tecidoId || ped.largura) {
            return [{ amb: ped.amb || '', largura: ped.largura || 0, altura: ped.altura || 0,
                tecidos: [{ total_material: ped.total_material || Math.max(0, (ped.valor || 0) - (ped.maoObra || 0)) }] }];
        }
        return [];
    }

    function emiteNfe(emp) { return !!(emp && emp.nfe && emp.nfe.emite === true); }

    // ---------- divisão ----------
    function dividir(ped, estadoProdutos) {
        ped = ped && typeof ped === 'object' ? ped : {};
        const estado = PF.normalizarEstado(estadoProdutos);
        const erros = [];
        const itens = Array.isArray(ped.itens) ? ped.itens.filter(Boolean) : [];
        const ambs = ambientesDoPedido(ped);

        const pecas = ambs.map((a, idx) => {
            const pers = a.produto_tipo === 'persiana';
            const pe = (pers && a.persiana) || {};
            const alvo = PF.produtoDoAmbiente(estado, a);
            const proprio = proprioDoAmbiente(estado, a);
            const base = t((proprio && proprio.descricao) || (alvo && alvo.descricao));
            const larg = metros(pers && pe.largura != null ? pe.largura : a.largura);
            const alt = metros(pers && pe.altura != null ? pe.altura : a.altura);
            const med = larg ? larg + (alt ? ' × ' + alt : '') + ' m' : '';
            return {
                origem: 'ambiente', ambienteIdx: idx, produto_id: alvo ? alvo.id : '',
                descricao: [base, t(a.amb), med].filter(Boolean).join(' — '),
                quantidade: pers ? (Number(pe.quantidade) || 1) : 1,
                valor: cent(valorDoAmbiente(a)), desconto: 0
            };
        });

        // acessórios: com produto avulso -> linha própria; sem -> soma A, repartida nas peças
        const avulsas = [];
        let acess = 0;
        itens.forEach((it, idx) => {
            const prod = PF.produtoDoMaterial(estado, it.materialId);
            if (prod) {
                avulsas.push({ origem: 'item', itemIdx: idx, produto_id: prod.id, descricao: t(prod.descricao),
                    quantidade: Number(it.quantidade) || 1, valor: cent(it.subtotal), desconto: 0 });
            } else acess += cent(it.subtotal);
        });
        if (!itens.length && cent(ped.total_acessorios) > 0) acess = cent(ped.total_acessorios);   // pedido antigo sem lista de itens
        if (acess > 0) {
            if (!pecas.length) erros.push('Há acessórios sem nenhuma peça para recebê-los: cadastre-os como produto fiscal avulso.');
            else repartir(acess, pecas.map(p => p.valor)).forEach((x, i) => { pecas[i].valor += x; });
        }

        const linhas = pecas.concat(avulsas);
        const B = linhas.reduce((s, l) => s + l.valor, 0);
        const M = Math.max(0, cent(ped.maoObra));
        const D = Math.max(0, cent(ped.desconto_valor));
        const V = cent(ped.valor);

        const den = BigInt(B + M);
        const dM = den > 0n ? Math.min(M, Number((2n * BigInt(D) * BigInt(M) + den) / (2n * den))) : 0;
        const servico = { bruto: M, desconto: dM, valor: M - dM };

        let produtos = { bruto: B, desconto: 0, valor: 0 };
        if (linhas.length) {
            const liquido = V - servico.valor;
            const dP = B - liquido;
            produtos = { bruto: B, desconto: dP, valor: liquido };
            if (dP < 0 || liquido < 0) erros.push(MSG_VALORES);
            else repartir(dP, linhas.map(l => l.valor)).forEach((x, i) => { linhas[i].desconto = x; });
        } else {
            produtos = { bruto: 0, desconto: 0, valor: 0 };
            if (V !== servico.valor) erros.push(MSG_VALORES);
        }
        return { valor: V, servico, produtos, linhas, erros };
    }

    // ---------- frete, seguro e outras despesas (parte 4b) ----------
    const DESPESAS = [['frete', 'vFrete'], ['seguro', 'vSeg'], ['outros', 'vOutro']];
    const centInt = v => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
    // Rateia o cabecalho (centavos) nas linhas de produto, em proporcao ao valor bruto (l.valor), por maior resto (repartir).
    // Devolve copias com frete/seguro/outros; a soma dos itens e sempre o cabecalho. Sem linhas -> [] (quem chama avisa que nada foi rateado).
    function ratearCabecalho(linhas, d) {
        const ls = Array.isArray(linhas) ? linhas : [];
        const out = ls.map(l => Object.assign({}, l));
        if (!out.length) return out;
        const pesos = ls.map(l => Math.max(0, Math.round(Number(l && l.valor) || 0)));
        DESPESAS.forEach(([campo, chave]) => {
            const total = centInt(d && d[chave]);
            if (total === 0) { out.forEach(l => { if (campo in l) l[campo] = 0; }); return; }
            repartir(total, pesos).forEach((x, i) => { out[i][campo] = x; });
        });
        return out;
    }
    function somarDespesas(linhas) {
        const r = { vFrete: 0, vSeg: 0, vOutro: 0 };
        (Array.isArray(linhas) ? linhas : []).forEach(l => DESPESAS.forEach(([campo, chave]) => { r[chave] += Number(l && l[campo]) || 0; }));
        return r;
    }

    // ---------- agrupamento ----------
    function agrupar(linhas) {
        const out = [];
        (Array.isArray(linhas) ? linhas : []).forEach(l => {
            const g = out.find(o => o.produto_id === l.produto_id && o.descricao === l.descricao
                && o.valor * l.quantidade === l.valor * o.quantidade && o.desconto * l.quantidade === l.desconto * o.quantidade
                && DESPESAS.every(([c]) => (o[c] || 0) * l.quantidade === (l[c] || 0) * o.quantidade));
            if (g) {
                g.quantidade += l.quantidade; g.valor += l.valor; g.desconto += l.desconto;
                DESPESAS.forEach(([c]) => { if (g[c] !== undefined || l[c] !== undefined) g[c] = (g[c] || 0) + (l[c] || 0); });
            }
            else out.push(Object.assign({}, l));
        });
        return out;
    }

    // ---------- tributos ----------
    // Resumo compativel do calculo unico (centavos). base = valor da operacao (calculo.op); bc_icms = vBC do ICMS proprio.
    const OP_INTERNA = { idDest: '1', indFinal: '1', indIEDest: '9' };
    function resumoDe(calculo) {
        const S = calculo.somas || {};
        const sn = calculo.icms && calculo.icms.valores ? Number(calculo.icms.valores.vCredICMSSN) : NaN;
        return {
            base: calculo.op, icms: S.vICMS || 0, bc_icms: S.vBC || 0, cred_sn: Number.isFinite(sn) ? sn : 0,
            ipi: S.vIPI || 0, pis: S.vPIS || 0, cofins: S.vCOFINS || 0, st: S.vST || 0, fcp: S.vFCP || 0, difal: S.vICMSUFDest || 0,
            ibs: calculo.ibscbs && calculo.ibscbs.somas ? calculo.ibscbs.somas.vIBS || 0 : 0, cbs: calculo.ibscbs && calculo.ibscbs.somas ? calculo.ibscbs.somas.vCBS || 0 : 0
        };
    }
    // op: operacao da nota (NfeCalculoCore.operacao); sem ela, operacao interna a consumidor sem IE
    function tributos(linha, produto, regime, op, ufDest) {
        linha = linha || {};
        if (!produto) return { base: (Number(linha.valor) || 0) - (Number(linha.desconto) || 0), icms: 0, bc_icms: 0, cred_sn: 0, ipi: 0, pis: 0, cofins: 0, st: 0, fcp: 0, difal: 0, ibs: 0, cbs: 0 };
        return resumoDe(NC().calcularItem({ linha, produto: PF.normalizarItem(produto), regime, op: op || OP_INTERNA, ufDest }));
    }

    // totais: os de NfeCalculoCore.totais + as chaves antigas (valor, desconto, icms, ipi, pis, cofins)
    function totaisDe(linhas) {
        const T = NC().totais(linhas);
        return Object.assign(T, { valor: T.vProd, desconto: T.vDesc, icms: T.vICMS, ipi: T.vIPI, pis: T.vPIS, cofins: T.vCOFINS, st: T.vST, ibs: T.ibscbs.vIBS, cbs: T.ibscbs.vCBS });
    }

    // ---------- montagem da NF-e ----------
    // Data da nota (AAAA-MM-DD) = a da dhEmi do XML: texto ISO guardado (reenvio) -> seus 10 primeiros caracteres; Date ou vazio -> a mesma conta
    // do XML (NfeXmlCore.dataHora: Brasilia -03:00 menos 2 min), nao o calendario do PC.
    function dataDaNota(dhEmi) {
        if (typeof dhEmi === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(dhEmi)) return dhEmi.slice(0, 10);
        return XC().dataHora(dhEmi instanceof Date ? dhEmi : new Date()).slice(0, 10);
    }
    const hojeLocal = () => dataDaNota();
    // arg.data (AAAA-MM-DD, opcional): data da nota para as tabelas com vigencia (padrao: hoje)
    function montar(arg) {
        arg = arg || {};
        const ped = arg.pedido || {};
        const emp = arg.empresa && typeof arg.empresa === 'object' ? arg.empresa : {};
        const dest = arg.destinatario || {};
        const dados = FE.dadosFiscais(emp);
        const regime = dados.regime;
        const estado = PF.normalizarEstado(emp.produtos_fiscais);
        const divisao = dividir(ped, estado);
        const bloq = [];
        const add = m => { if (!bloq.includes(m)) bloq.push(m); };
        divisao.erros.forEach(add);

        // arg.despesas (4b): frete, seguro e outras despesas do cabecalho rateados nas linhas de produto; itens[posicao] (posicao em divisao.linhas) vence o rateio
        const desp = arg.despesas && typeof arg.despesas === 'object' && !arg.devolucao ? arg.despesas : null;
        if (desp) {
            if (divisao.linhas.length) {
                const rateadas = ratearCabecalho(divisao.linhas, desp);
                const ed = desp.itens && typeof desp.itens === 'object' ? desp.itens : {};
                rateadas.forEach((l, i) => {
                    const e = ed[i];
                    if (e && typeof e === 'object') DESPESAS.forEach(([c]) => { if (e[c] !== undefined && e[c] !== null && e[c] !== '') l[c] = centInt(e[c]); });
                });
                divisao.linhas = rateadas;
            } else if (DESPESAS.some(([, k]) => centInt(desp[k]) > 0)) {
                add('Frete, seguro e outras despesas: o pedido não tem nenhuma peça (produto) para recebê-los; eles só valem para as peças da NF-e, não para a mão de obra.');
            }
        }

        // arg.devolucao (resultado de NotaPedidoCore.devolucao): as linhas da nota sao as escolhidas da original, ja com quantidade, valor e desconto proprios
        const atuais = chaveiar(agrupar(divisao.linhas));
        const grupos = arg.devolucao && Array.isArray(arg.devolucao.linhas) ? arg.devolucao.linhas : atuais;
        const erros = [];
        if (!grupos.length) {
            return { divisao, linhas: [], totais: totaisDe([]), operacao: null, bloqueios: bloq, erros, despesas: somarDespesas([]) };
        }

        FE.validarDados(dados).filter(m => m !== 'Escolha o regime tributário.').forEach(m => add('Dados fiscais: ' + m));
        FE.validarNfe(FE.normalizarNfe(emp.nfe)).forEach(m => add('Dados da emissão: ' + m));
        if (!PF.tabelaIcms(regime)) add('Regime tributário não informado: escolha o regime em Dados fiscais da empresa.');

        const ufEmp = t(dados.uf).toUpperCase();
        const ufDest = t(dest.uf).toUpperCase();
        const exterior = ufDest === NO().UF_EXTERIOR;   // destinatario no exterior (UF "EX"): sem CPF/CNPJ, CEP, UF de 27 nem IBGE
        const ufValida = exterior || COD_UF.includes(ufDest);
        // arg.operacao (op normalizado da nota): a mesma derivacao do NfeXmlCore (NotaOperacaoCore.paraCalculo); sem ele, a venda de sempre
        const operacao = arg.operacao && typeof arg.operacao === 'object' ? NO().paraCalculo(arg.operacao, { ufEmit: ufEmp, ufDest, ie: dest.ie })
            : NC().operacao({ ufEmit: ufEmp, ufDest, ie: dest.ie });
        const temRegime = !!PF.tabelaIcms(regime);
        // UF do emitente ou do destinatario ausente: ja ha a mensagem da UF; nao calcula DIFAL (nem pede o DIFAL de uma UF vazia)
        const opCalc = COD_UF.includes(ufEmp) && ufValida ? operacao : Object.assign({}, operacao, { idDest: '1' });
        // IBS/CBS (so Regime Normal): aliquotas da empresa e data da nota. Aliquota invalida da empresa ja e avisada pela validacao da NF-e (xml-core).
        const nfeEmp = FE.normalizarNfe(emp.nfe);
        const geraIbs = FE.geraIbsCbs(regime, nfeEmp);
        const aliqIbs = geraIbs && !FE.validarNfe(nfeEmp, regime).some(m => /alíquota/.test(m))
            ? { p_ibs_uf: nfeEmp.trib.p_ibs_uf, p_ibs_mun: nfeEmp.trib.p_ibs_mun, p_cbs: nfeEmp.trib.p_cbs } : undefined;
        const dataNota = /^\d{4}-\d{2}-\d{2}$/.test(t(arg.data)) ? t(arg.data) : hojeLocal();
        const opNota = arg.operacao && typeof arg.operacao === 'object' ? NO().normalizar(arg.operacao) : null;
        const cfops = arg.cfops && typeof arg.cfops === 'object' ? arg.cfops : {};
        const detExp = arg.detExport && typeof arg.detExport === 'object' ? arg.detExport : {};
        const ibsItens = arg.ibsItem && typeof arg.ibsItem === 'object' && !Array.isArray(arg.ibsItem) ? arg.ibsItem : {};   // valores dos grupos da reforma por chave de linha (3c1)
        const refItens = arg.refItem && typeof arg.refItem === 'object' && !Array.isArray(arg.refItem) ? arg.refItem : {};   // indRefPerda por chave de linha (3c3)
        const isItens = arg.isItem && typeof arg.isItem === 'object' && !Array.isArray(arg.isItem) ? arg.isItem : {};   // Imposto Seletivo por chave de linha (3c4)
        const pagItens = arg.pagAntecipadoItem && typeof arg.pagAntecipadoItem === 'object' && !Array.isArray(arg.pagAntecipadoItem) ? arg.pagAntecipadoItem : {};   // chaves de pagamento antecipado por chave de linha (3c3)
        const tabCfop = opNota ? tabelaCfop() : null;
        const vistos = new Set();
        const linhas = grupos.map((l, i) => {
            const produto = l.produto_id ? itemFiscal(estado, l.produto_id) : null;
            const amb = l.origem === 'ambiente' ? ambientesDoPedido(ped)[l.ambienteIdx] : null;
            const nomeAmb = amb ? (t(amb.amb) || 'ambiente ' + (l.ambienteIdx + 1)) : '';
            let calculo = null;
            const ibsItem = NI().normalizar(Object.prototype.hasOwnProperty.call(ibsItens, l.chave) ? ibsItens[l.chave] : undefined);
            if (produto && !geraIbs && NI().temGrupoReforma(ibsItem)) add('Item ' + (l.nItem || i + 1) + ': esta empresa não gera IBS/CBS na NF-e com este regime e este tpRegimeIBSCBS; apague os valores da reforma deste item.');
            if (!produto) {
                if (amb && amb.produto_tipo === 'persiana') {
                    const modelo = t(amb.persiana && amb.persiana.modelo);
                    add(modelo ? 'Ambiente ' + nomeAmb + ': a persiana modelo ' + modelo + ' não tem produto fiscal cadastrado.'
                        : 'Ambiente ' + nomeAmb + ': persiana sem modelo; escolha o modelo para achar o produto fiscal.');
                } else add('Ambiente ' + nomeAmb + ': não há produto fiscal cadastrado para esta peça.');
            } else {
                const nome = t(produto.descricao) || produto.id;
                calculo = NC().calcularItem({ linha: l, produto, regime, op: opCalc, ufDest, aliqIbs, data: dataNota, ibsItem, item: l.nItem || i + 1 });
                if (!vistos.has(produto.id)) {
                    vistos.add(produto.id);
                    const proprio = amb ? proprioDoAmbiente(estado, amb) : produto;
                    // tabela fiscal nao carregada (pagina sem o script/arquivo): avisa isso, em vez de dizer que o produto nao esta conferido
                    const semTabela = PF.tabelasFaltando ? PF.tabelasFaltando(PF.tabelasDoItem(PF.normalizarItem(proprio || produto), regime)) : [];
                    if (semTabela.length) semTabela.forEach(m => add('Produto fiscal "' + nome + '": ' + m));
                    else if (PF.faltaCativSn && PF.faltaCativSn(proprio || produto, estado, regime)) add('Produto fiscal "' + nome + '": ' + PF.MSG_FALTA_CATIV);
                    else if (PF.situacao(proprio || produto, estado, regime, { data: dataNota }) !== 'conferido') add('Produto fiscal "' + nome + '" não está conferido (Produtos fiscais: ✔ Conferido).');
                    // codigo fiscal que nao existe / deixou de valer: mensagem exata da tabela, escolhida pelo codigo da pendencia (o codigo do produto nao muda sozinho)
                    if (!semTabela.length) {
                        PF.pendenciasDetalhe(proprio || produto, estado, regime, { data: dataNota }).filter(x => PF.CODIGOS_TABELA.includes(x.codigo))
                            .forEach(x => add('Produto fiscal "' + nome + '": ' + x.mensagem));
                    }
                }
                // erros do calculo (uma vez por mensagem). A IE do destinatario e o regime tem aviso proprio, dado uma vez so.
                calculo.erros.forEach(e => {
                    if (e.codigo === 'ie_invalida' || (e.codigo === 'regime' && !temRegime)) return;
                    add(e.codigo === 'ibs_item' ? e.mensagem : 'Produto fiscal "' + nome + '": ' + e.mensagem);   // a mensagem dos valores da reforma ja traz o numero do item
                });
            }
            // CFOP escolhido (cfops[chave]) vale mais que o do produto; so a venda (finalidade 1) sugere o do produto, devolucao/complementar/ajuste nao sugerem nada
            const sugere = !opNota || opNota.finNFe === '1';
            const cfop = Object.prototype.hasOwnProperty.call(cfops, l.chave) ? t(cfops[l.chave])
                : (!sugere || !produto || !ufDest || ufDest === 'EX' ? '' : (ufDest === ufEmp ? t(produto.cfop_interno) : t(produto.cfop_externo)));
            const det = NO().normalizarDetExport(detExp[l.chave]);
            const refItem = NR().normalizarRef(Object.prototype.hasOwnProperty.call(refItens, l.chave) ? refItens[l.chave] : undefined);
            const pag = NR().normalizarPag(Object.prototype.hasOwnProperty.call(pagItens, l.chave) ? pagItens[l.chave] : undefined);
            const isN = NIS().normalizar(Object.prototype.hasOwnProperty.call(isItens, l.chave) ? isItens[l.chave] : undefined);
            return Object.assign({}, l, {
                produto, cfop, calculo, bloco: calculo ? calculo.bloco : null, origemBloco: calculo ? calculo.origemBloco : null,
                tributos: calculo ? resumoDe(calculo) : tributos(l, null, regime)
            }, det.length ? { detExport: det } : {}, NI().vazio(ibsItem) ? {} : { ibsItem }, NR().refVazio(refItem) ? {} : { refItem }, pag.length ? { pagAntecipado: pag } : {}, NIS().vazio(isN) ? {} : { isItem: isN });
        });

        // destinatário
        const doc = CC.normalizar(dest.doc);
        if (!t(dest.nome)) add('Destinatário: informe o nome.');
        const semEnd = !!opNota && NO().semEnderecoDest(opNota);   // cMunFGIBS + presenca 5: o enderDest nao sai no XML
        if (!exterior) {
            if (!doc) add('Destinatário: informe o CPF ou CNPJ.');
            else if (!(CC.tipoDoc(doc) === 'cpf' ? cpfValido(doc) : CC.tipoDoc(doc) === 'cnpj' ? cnpjValido(doc) : false)) add('Destinatário: CPF/CNPJ inválido.');
            if (!semEnd && soDig(dest.cep).length !== 8) add('Destinatário: CEP deve ter 8 dígitos.');
        }
        if (!semEnd) {
            if (!t(dest.rua)) add('Destinatário: informe a rua.');
            if (!t(dest.numero)) add('Destinatário: informe o número.');
            if (!t(dest.bairro)) add('Destinatário: informe o bairro.');
            if (!t(dest.cidade)) add('Destinatário: informe a cidade.');
        }
        if (!exterior) {
            if (!COD_UF.includes(ufDest)) add('Destinatário: informe a UF.');
            if (!semEnd && !/^\d{7}$/.test(soDig(dest.ibge))) add('Destinatário: informe o código IBGE do município (7 dígitos).');
        }

        if (operacao.indIEDest === null) add('Destinatário: inscrição estadual inválida.');
        // erros do nucleo da operacao (indIEDest, finalidade, referencias, CFOP por item): so com operacao; a tela mostra junto com os bloqueios
        const adE = m => { if (!erros.includes(m)) erros.push(m); };
        const idDestValido = COD_UF.includes(ufEmp) && ufValida ? opCalc.idDest : '';
        if (opNota) {
            NO().validar(opNota, { ie: dest.ie, exterior }).forEach(adE);
            NO().validarNfref(opNota.nfref, {}).forEach(adE);
            NO().validarExterior(opNota, { ufDest, data: dataNota }).forEach(adE);
            NO().validarExporta(opNota, { idDest: idDestValido }).forEach(adE);
            NO().validarReforma(opNota, { idDest: idDestValido, exterior, data: dataNota }).forEach(adE);
            linhas.forEach((l, i) => { const e = NO().validarCfop({ item: l.nItem || i + 1, cfop: l.cfop, tabela: tabCfop, data: dataNota, tpNF: opNota.tpNF, idDest: idDestValido }); if (e) adE(e); });
        } else if (exterior) NO().validarExterior(NO().normalizar({}), { ufDest, data: dataNota }).forEach(adE);   // sem operacao, UF EX vale a operacao vazia: pede o pais
        linhas.forEach((l, i) => { if (l.detExport) NO().validarDetExport(l.detExport, { item: l.nItem || i + 1 }).forEach(adE); });
        if (opNota) linhas.forEach((l, i) => NR().validar({ ref: l.refItem, pag: l.pagAntecipado }, { item: l.nItem || i + 1, refItens: opNota.refItens === '1' }).forEach(adE));
        linhas.forEach((l, i) => { if (l.isItem && l.produto) NIS().validar(l.isItem, { item: l.nItem || i + 1, temIs: NIS().produtoTemIs(l.produto) }).forEach(adE); });
        const totais = totaisDe(linhas);
        return { divisao, linhas, totais, operacao: opCalc, bloqueios: bloq, erros, despesas: somarDespesas(linhas) };   // opCalc: a operacao realmente usada no calculo
    }

    // chave estavel da linha: posicao no agrupamento + produto (a mesma na tela, no CFOP escolhido e na devolucao)
    function chaveiar(grupos) { return grupos.map((l, i) => Object.assign({}, l, { chave: i + ':' + (l.produto_id || '') })); }

    // ---------- devolucao / complementar / ajuste (a partir de uma NF-e autorizada do pedido) ----------
    const decXml = s => String(s == null ? '' : s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    const tagXml = (x, n) => { const m = new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '>').exec(x || ''); return m ? decXml(m[1]).trim() : ''; };
    const blocoXml = (x, n) => { const m = new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '>').exec(x || ''); return m ? m[1] : ''; };
    const dets = x => { const r = []; const re = /<det\s[^>]*>([\s\S]*?)<\/det>/g; let m; while ((m = re.exec(x || ''))) r.push(m[1]); return r; };
    const centDe = s => { const m = /^(\d+)(?:\.(\d+))?$/.exec(t(s)); return m ? Number(m[1]) * 100 + Math.round(Number(('0.' + (m[2] || '0'))) * 100 + 1e-9) : 0; };
    const num4 = v => Math.round(Number(String(v == null ? '' : v).replace(',', '.')) * 1e4 + 1e-6);   // quantidade em decimos de milesimo
    const fmtQ = n4 => String(n4 / 1e4).replace('.', ',');
    const meioParaCima = (a, b) => (b > 0n ? Number((2n * a + b) / (2n * b)) : 0);   // a / b arredondado (a, b >= 0)
    // vUnCom (ate 10 casas) x quantidade (4 casas) -> centavos, meio-para-cima
    function valorDe(vUn, q4) {
        const m = /^(\d+)(?:\.(\d+))?$/.exec(t(vUn));
        if (!m) return 0;
        const u = BigInt(m[1] + (m[2] || '').padEnd(10, '0').slice(0, 10));
        return meioParaCima(u * BigInt(q4) * 100n, 10n ** 14n);
    }
    const itensDaNota = xml => dets(xml).map((d, i) => {
        const p = blocoXml(d, 'prod');
        return { nItem: i + 1, cProd: tagXml(p, 'cProd'), xProd: tagXml(p, 'xProd'), qCom: tagXml(p, 'qCom'), vUnCom: tagXml(p, 'vUnCom'),
            vProd: centDe(tagXml(p, 'vProd')), vDesc: centDe(tagXml(p, 'vDesc')), q4: num4(tagXml(p, 'qCom')) };
    });
    function destinoDe(xml) {
        const d = blocoXml(xml, 'dest'), e = blocoXml(d, 'enderDest');
        const indIEDest = tagXml(d, 'indIEDest');
        const doc = tagXml(d, 'CNPJ') || tagXml(d, 'CPF');
        // estrangeiro: sem CNPJ/CPF e com idEstrangeiro (mesmo vazio) ou UF EX; cPais/xPais de nota brasileira (1058) nao sao lidos
        const estr = !doc && (/<idEstrangeiro(?:[\s>/])/.test(d) || tagXml(e, 'UF') === NO().UF_EXTERIOR);
        return { nome: tagXml(d, 'xNome'), doc, idEstrangeiro: estr ? tagXml(d, 'idEstrangeiro') : '', cPais: estr ? tagXml(e, 'cPais') : '', xPais: estr ? tagXml(e, 'xPais') : '', ie: tagXml(d, 'IE') || (indIEDest === '2' ? 'ISENTO' : ''), indIEDest,
            email: tagXml(d, 'email'), cep: tagXml(e, 'CEP'), rua: tagXml(e, 'xLgr'), numero: tagXml(e, 'nro'), complemento: tagXml(e, 'xCpl'),
            bairro: tagXml(e, 'xBairro'), cidade: tagXml(e, 'xMun'),
            uf: estr ? NO().UF_EXTERIOR : tagXml(e, 'UF'), ibge: estr ? NO().MUN_EXTERIOR : tagXml(e, 'cMun') };
    }

    // arg: { pedido, empresa? (produtos fiscais, para a chave das linhas), original: { xml_nfe, tentativa }, tentativas (do pedido), selecao: { [chave]: { quantidade, valor?, v_ipi_devol?, p_devol? } }, finNFe: '2'|'3'|'4' }
    // v_ipi_devol e valor (complementar/ajuste) em centavos. -> { ok, erros, linhas, destinatario, ide, jaDevolvido, itens }
    function devolucao(arg) {
        arg = arg || {};
        const fin = t(arg.finNFe) || '4';
        const nome = fin === '4' ? 'Devolução' : fin === '2' ? 'Complementar' : fin === '5' ? 'Nota de crédito' : fin === '6' ? 'Nota de débito' : 'Ajuste';
        const orig = arg.original || {};
        const xml = t(orig.xml_nfe);
        const chaveOrig = t(orig.tentativa && orig.tentativa.id);
        const vazio = (erros) => ({ ok: false, erros, linhas: [], destinatario: null, ide: null, jaDevolvido: {}, itens: [] });
        if (!xml) return vazio([nome + ': a NF-e original não guardou o arquivo XML; peça ao contador para emitir pela nota avulsa.']);
        const ideX = blocoXml(xml, 'ide');
        const ide = { indFinal: tagXml(ideX, 'indFinal'), tpNF: tagXml(ideX, 'tpNF'), idDest: tagXml(ideX, 'idDest'), nNF: tagXml(ideX, 'nNF'), serie: tagXml(ideX, 'serie'), finNFe: tagXml(ideX, 'finNFe') };
        const destinatario = destinoDe(xml);
        const num = ide.nNF || t(orig.tentativa && orig.tentativa.numero);
        const itens = itensDaNota(xml);
        const ped = arg.pedido || {};
        const estado = PF.normalizarEstado(arg.empresa && arg.empresa.produtos_fiscais);
        const atuais = chaveiar(agrupar(dividir(ped, estado).linhas));
        const bate = atuais.length === itens.length && itens.every((it, i) => num4(atuais[i].quantidade) === it.q4 && atuais[i].valor === it.vProd);
        if (!bate) return vazio([nome + ': o pedido mudou depois da NF-e nº ' + num + '; não dá para conferir os itens. Peça ao contador para emitir pela nota avulsa.']);

        // ja devolvido: devolucoes autorizadas (nao canceladas) desta original, lidas do XML delas. Cada linha da devolucao guarda o numero do item
        // da original (tt.itens_ref, na ordem dos det); tentativa antiga sem isso casa por produto e descricao (sem o valor unitario) no primeiro item com saldo.
        const jaDevolvido = {};
        atuais.forEach(a => { jaDevolvido[a.chave] = 0; });
        const soma4 = {}, somaD = {};
        if (fin === '4') {
            (Array.isArray(arg.tentativas) ? arg.tentativas : []).forEach(tt => {
                if (!tt || tt.status !== 'autorizada' || tt.escopo !== '4:' + chaveOrig) return;
                const dts = itensDaNota(t(tt.xml_nfe));
                const refs = Array.isArray(tt.itens_ref) && tt.itens_ref.length === dts.length ? tt.itens_ref : null;
                dts.forEach((it, k) => {
                    let i = refs ? itens.findIndex(o => o.nItem === Number(refs[k])) : -1;
                    if (i < 0 && !refs) {
                        const cand = itens.map((o, j) => j).filter(j => itens[j].cProd === it.cProd && itens[j].xProd === it.xProd);
                        i = cand.find(j => itens[j].q4 - (soma4[j] || 0) > 0);
                        if (i === undefined) i = cand.length ? cand[0] : -1;
                    }
                    if (i >= 0) { soma4[i] = (soma4[i] || 0) + it.q4; somaD[i] = (somaD[i] || 0) + it.vDesc; }
                });
            });
            atuais.forEach((a, i) => { jaDevolvido[a.chave] = (soma4[i] || 0) / 1e4; });
        }

        const erros = [];
        const sel = arg.selecao && typeof arg.selecao === 'object' ? arg.selecao : {};
        const linhas = [];
        atuais.forEach((a, i) => {
            if (!Object.prototype.hasOwnProperty.call(sel, a.chave) || !sel[a.chave]) return;
            const s = sel[a.chave], it = itens[i], n = i + 1, pre = 'Item ' + n + ': ';
            const q4 = num4(s.quantidade);
            let valor, desconto = 0;
            if (!(q4 > 0)) { erros.push(pre + (fin === '4' ? 'informe a quantidade a devolver (maior que zero).' : 'informe a quantidade (maior que zero).')); return; }
            if (fin === '4') {
                const resta4 = it.q4 - (soma4[i] || 0);
                if (q4 > resta4) { erros.push(pre + 'a quantidade devolvida (' + fmtQ(q4) + ') passa do que ainda pode ser devolvido (' + fmtQ(Math.max(0, resta4)) + ').'); return; }
                valor = q4 === it.q4 ? it.vProd : valorDe(it.vUnCom, q4);
                // desconto proporcional; a soma de todas as devolucoes nunca passa do desconto do item, e a que fecha o item leva o que sobrou
                const saldoD = Math.max(0, it.vDesc - (somaD[i] || 0));
                desconto = q4 === resta4 ? Math.min(saldoD, valor) : Math.min(saldoD, valor, meioParaCima(BigInt(it.vDesc) * BigInt(q4), BigInt(it.q4)));
            } else {
                valor = Number(s.valor);
                if (!Number.isInteger(valor) || valor <= 0) { erros.push(pre + 'informe o valor (maior que zero).'); return; }
            }
            const pDig = Number.isFinite(Number(s.p_devol)) && t(s.p_devol) !== '' ? t(s.p_devol) : null;
            const h = meioParaCima(BigInt(q4) * 10000n, BigInt(it.q4));   // percentual em centesimos
            const pSug = Math.floor(h / 100) + '.' + String(h % 100).padStart(2, '0');
            const l = Object.assign({}, a, { nItem: n, quantidade: q4 / 1e4, valor, desconto, p_devol: pDig !== null ? pDig : pSug });
            const ipi = s.v_ipi_devol;
            if (ipi !== undefined && ipi !== null && ipi !== '') {
                if (fin !== '4') { erros.push(pre + 'o IPI devolvido só vale em nota de devolução.'); return; }
                const p = Number(String(l.p_devol).replace(',', '.'));
                if (!Number.isFinite(p) || p < 0.01 || p > 100) { erros.push(pre + 'o percentual devolvido deve ficar entre 0,01 e 100.'); return; }
                if (!Number.isInteger(Number(ipi)) || Number(ipi) < 0) { erros.push(pre + 'o IPI devolvido deve ser um valor em reais, zero ou maior.'); return; }
                l.devolucao = { pDevol: String(l.p_devol), vIPIDevol: Number(ipi) };
            }
            linhas.push(l);
        });
        if (!Object.keys(sel).some(k => sel[k] && atuais.some(a => a.chave === k))) erros.unshift(nome + ': escolha pelo menos um item.');
        if (fin === '4' && ide.idDest === '2' && ide.indFinal === '1' && destinatario.indIEDest === '9') erros.push('Devolução interestadual a consumidor final: o DIFAL da devolução ainda não é gerado pelo sistema; fale com o contador.');
        const itensTela = atuais.map((a, i) => ({ chave: a.chave, nItem: i + 1, descricao: a.descricao, quantidade: itens[i].q4 / 1e4, valor: itens[i].vProd, desconto: itens[i].vDesc, restante: (itens[i].q4 - (soma4[i] || 0)) / 1e4 }));
        return { ok: erros.length === 0, erros, linhas, destinatario, ide, jaDevolvido, itens: itensTela };
    }

    // ---------- NFS-e ----------
    function discriminacaoServico(ped, fiscal, servico) {
        ped = ped || {};
        const f = fiscal || {};
        const s = servico || { bruto: Math.max(0, cent(ped.maoObra)), desconto: 0 };
        const cab = t(f.servico && f.servico.descricao_padrao) || (f.descricao_padrao ? t(f.descricao_padrao) : '');
        const linhas = [cab, 'Mão de obra / instalação — ' + dinheiro(s.bruto)];
        if (s.desconto > 0) linhas.push('Desconto — ' + dinheiro(-s.desconto));
        linhas.push('Pedido #' + (ped.id == null ? '' : ped.id));
        return linhas.filter(Boolean).join('\n');
    }

    const api = { dataDaNota, emiteNfe, dividir, agrupar, tributos, montar, devolucao, discriminacaoServico, repartir, ratearCabecalho, somarDespesas };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaPedidoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
