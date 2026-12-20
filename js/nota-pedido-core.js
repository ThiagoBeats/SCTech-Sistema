'use strict';
// Nucleo da nota a partir do pedido (parte 3 da NF-e): divide o pedido em NF-e (pecas) e NFS-e (mao de obra),
// com desconto proporcional, acessorios embutidos nas pecas, agrupamento de linhas, tributos e bloqueios.
// So funcoes puras — sem DOM, sem db, sem rede. Tudo em centavos inteiros. Regras: docs/superpowers/specs/2026-12-17-nota-do-pedido-design.md.
(function (raiz) {

    const PF = typeof require === 'function' ? require('./produtos-fiscais-core.js') : raiz.ProdutosFiscaisCore;
    const FE = typeof require === 'function' ? require('./fiscal-empresa-core.js') : raiz.FiscalEmpresaCore;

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
    const MSG_VALORES = 'Os valores do pedido não fecham com as peças, a mão de obra e o desconto; salve o pedido de novo.';

    // percentual/valor com virgula ou ponto; vazio ou invalido -> NaN
    function numero(v) {
        const s = t(v).replace(',', '.');
        return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
    }
    const arred = x => Math.round(x + 1e-9);

    function cpfValido(d) {
        if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
        for (let n = 9; n <= 10; n++) {
            let s = 0;
            for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
            if ((s * 10 % 11) % 10 !== Number(d[n])) return false;
        }
        return true;
    }
    function cnpjValido(d) {
        if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
        for (let n = 12; n <= 13; n++) {
            const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
            let s = 0;
            for (let i = 0; i < n; i++) s += Number(d[i]) * pesos[i];
            const r = s % 11;
            if ((r < 2 ? 0 : 11 - r) !== Number(d[n])) return false;
        }
        return true;
    }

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
            if (dP < 0) erros.push(MSG_VALORES);
            else repartir(dP, linhas.map(l => l.valor)).forEach((x, i) => { linhas[i].desconto = x; });
        } else {
            produtos = { bruto: 0, desconto: 0, valor: 0 };
            if (V !== servico.valor) erros.push(MSG_VALORES);
        }
        return { valor: V, servico, produtos, linhas, erros };
    }

    // ---------- agrupamento ----------
    function agrupar(linhas) {
        const out = [];
        (Array.isArray(linhas) ? linhas : []).forEach(l => {
            const g = out.find(o => o.produto_id === l.produto_id && o.descricao === l.descricao
                && o.valor * l.quantidade === l.valor * o.quantidade && o.desconto * l.quantidade === l.desconto * o.quantidade);
            if (g) { g.quantidade += l.quantidade; g.valor += l.valor; g.desconto += l.desconto; }
            else out.push(Object.assign({}, l));
        });
        return out;
    }

    // ST ainda nao suportada (a Task 3 troca por regras por grupo): CSOSN 201/202/203, CST 10/30/70
    function temST(produto, regime) {
        const tab = PF.tabelaIcms(regime);
        const c = t(produto && produto.icms && produto.icms.cod);
        return tab === 'csosn' ? ['201', '202', '203'].includes(c) : tab === 'cst' ? ['10', '30', '70'].includes(c) : false;
    }

    // ---------- tributos ----------
    // base = valor - desconto. bc_icms = base do ICMS já reduzida (só CST 20), em centavos.
    function tributos(linha, produto, regime) {
        const r = { base: 0, icms: 0, bc_icms: 0, cred_sn: 0, ipi: 0, pis: 0, cofins: 0 };
        linha = linha || {};
        r.base = (Number(linha.valor) || 0) - (Number(linha.desconto) || 0);
        if (!produto) return r;
        const base = r.base;
        const tab = PF.tabelaIcms(regime);
        produto = PF.normalizarItem(produto);
        const cod = t(produto.icms.cod);
        const aliq = numero(produto.icms.p_icms);
        if (tab === 'csosn') {
            const c = numero(produto.icms.p_cred_sn);
            if (cod === '101' && !Number.isNaN(c)) r.cred_sn = arred(base * c / 100);
        } else if (tab === 'cst') {
            if ((cod === '00' || cod === '90') && !Number.isNaN(aliq)) r.icms = arred(base * aliq / 100);
            else if (cod === '20' && !Number.isNaN(aliq)) {
                const red = numero(produto.icms.p_red_bc);
                if (!Number.isNaN(red)) {
                    r.bc_icms = arred(base * (100 - red) / 100);
                    r.icms = arred(base * (100 - red) * aliq / 10000);
                }
            }
        }
        if (produto.ipi && produto.ipi.usa) {
            const p = numero(produto.ipi.aliq);
            if (!Number.isNaN(p)) r.ipi = arred(base * p / 100);
        }
        const piscof = (cst, al) => {
            const n = numero(al);
            if (Number.isNaN(n)) return 0;
            if (cst === '01' || cst === '02') return arred(base * n / 100);
            if (cst === '03') return arred((Number(linha.quantidade) || 0) * n * 100);
            return 0;
        };
        r.pis = piscof(t(produto.pis.cst), t(produto.pis.cst) === '03' ? produto.pis.v_aliq_prod : produto.pis.aliq);
        r.cofins = piscof(t(produto.cofins.cst), t(produto.cofins.cst) === '03' ? produto.cofins.v_aliq_prod : produto.cofins.aliq);
        return r;
    }

    // ---------- montagem da NF-e ----------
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

        const grupos = agrupar(divisao.linhas);
        if (!grupos.length) {
            return { divisao, linhas: [], totais: { valor: 0, desconto: 0, icms: 0, ipi: 0, pis: 0, cofins: 0 }, bloqueios: bloq };
        }

        FE.validarDados(dados).filter(m => m !== 'Escolha o regime tributário.').forEach(m => add('Dados fiscais: ' + m));
        FE.validarNfe(FE.normalizarNfe(emp.nfe)).forEach(m => add('Dados da emissão: ' + m));
        if (!PF.tabelaIcms(regime)) add('Regime tributário não informado: escolha o regime em Dados fiscais da empresa.');

        const ufEmp = t(dados.uf).toUpperCase();
        const ufDest = t(dest.uf).toUpperCase();
        const vistos = new Set();
        const linhas = grupos.map(l => {
            const produto = l.produto_id ? itemFiscal(estado, l.produto_id) : null;
            const amb = l.origem === 'ambiente' ? ambientesDoPedido(ped)[l.ambienteIdx] : null;
            const nomeAmb = amb ? (t(amb.amb) || 'ambiente ' + (l.ambienteIdx + 1)) : '';
            if (!produto) {
                if (amb && amb.produto_tipo === 'persiana') {
                    const modelo = t(amb.persiana && amb.persiana.modelo);
                    add(modelo ? 'Ambiente ' + nomeAmb + ': a persiana modelo ' + modelo + ' não tem produto fiscal cadastrado.'
                        : 'Ambiente ' + nomeAmb + ': persiana sem modelo; escolha o modelo para achar o produto fiscal.');
                } else add('Ambiente ' + nomeAmb + ': não há produto fiscal cadastrado para esta peça.');
            } else if (!vistos.has(produto.id)) {
                vistos.add(produto.id);
                const nome = t(produto.descricao) || produto.id;
                const proprio = amb ? proprioDoAmbiente(estado, amb) : produto;
                // tabela fiscal nao carregada (pagina sem o script/arquivo): avisa isso, em vez de dizer que o produto nao esta conferido
                const semTabela = PF.tabelasFaltando ? PF.tabelasFaltando(PF.tabelasDoItem(PF.normalizarItem(proprio || produto), regime)) : [];
                if (semTabela.length) semTabela.forEach(m => add('Produto fiscal "' + nome + '": ' + m));
                else if (PF.faltaCativSn && PF.faltaCativSn(proprio || produto, estado, regime)) add('Produto fiscal "' + nome + '": ' + PF.MSG_FALTA_CATIV);
                else if (PF.situacao(proprio || produto, estado, regime) !== 'conferido') add('Produto fiscal "' + nome + '" não está conferido (Produtos fiscais: ✔ Conferido).');
                // codigo fiscal que nao existe / deixou de valer: mostra a mensagem exata da tabela (o codigo do produto nao muda sozinho)
                if (!semTabela.length && PF.situacao(proprio || produto, estado, regime) === 'pendente') {
                    PF.pendencias(proprio || produto, estado, regime).filter(m => /deixou de valer em|não existe na tabela|não pertence ao CST|não pode ser usado na NF-e/.test(m)).forEach(m => add('Produto fiscal "' + nome + '": ' + m));
                }
                if (temST(produto, regime)) add('Produto fiscal "' + nome + '": substituição tributária (ICMS ' + t(produto.icms.cod) + ') ainda não suportada; fale com o contador.');
                if (PF.tabelaIcms(regime) === 'cst' && t(produto.icms.cod) === '51') add('Produto fiscal "' + nome + '": diferimento (CST 51) ainda não suportado; fale com o contador.');
            }
            const cfop = !produto || !ufDest ? '' : (ufDest === ufEmp ? t(produto.cfop_interno) : t(produto.cfop_externo));
            return Object.assign({}, l, { produto, cfop, tributos: tributos(l, produto, regime) });
        });

        // destinatário
        const doc = soDig(dest.doc);
        if (!t(dest.nome)) add('Destinatário: informe o nome.');
        if (!doc) add('Destinatário: informe o CPF ou CNPJ.');
        else if (!(doc.length === 11 ? cpfValido(doc) : doc.length === 14 ? cnpjValido(doc) : false)) add('Destinatário: CPF/CNPJ inválido.');
        if (soDig(dest.cep).length !== 8) add('Destinatário: CEP deve ter 8 dígitos.');
        if (!t(dest.rua)) add('Destinatário: informe a rua.');
        if (!t(dest.numero)) add('Destinatário: informe o número.');
        if (!t(dest.bairro)) add('Destinatário: informe o bairro.');
        if (!t(dest.cidade)) add('Destinatário: informe a cidade.');
        if (!COD_UF.includes(ufDest)) add('Destinatário: informe a UF.');
        if (!/^\d{7}$/.test(soDig(dest.ibge))) add('Destinatário: informe o código IBGE do município (7 dígitos).');

        const soma = k => linhas.reduce((s, l) => s + l.tributos[k], 0);
        const totais = {
            valor: linhas.reduce((s, l) => s + l.valor, 0), desconto: linhas.reduce((s, l) => s + l.desconto, 0),
            icms: soma('icms'), ipi: soma('ipi'), pis: soma('pis'), cofins: soma('cofins')
        };
        return { divisao, linhas, totais, bloqueios: bloq };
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

    const api = { emiteNfe, dividir, agrupar, tributos, montar, discriminacaoServico, repartir };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NotaPedidoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
