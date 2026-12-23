'use strict';
// Conferencia "Emitir nota fiscal — Pedido #N": divide o pedido em NF-e (pecas + acessorios) e NFS-e (mao de obra).
// "Enviar NF-e à SEFAZ" envia em HOMOLOGACAO (NfeXmlCore monta, NfeEnvio envia pelo servidor local, sem duplicidade). Calculos: NotaPedidoCore.
const NotaPedido = (() => {
    const ID = 'nota-pedido';
    const versaoTabelas = (() => { const sc = document.currentScript; const m = sc && /[?&]v=([^&]+)/.exec(sc.src || ''); return m ? decodeURIComponent(m[1]) : ''; })();
    const esc = s => (typeof _nfEsc === 'function' ? _nfEsc(s) : escapeHtml(String(s == null ? '' : s)));
    const soDig = s => String(s == null ? '' : s).replace(/\D/g, '');
    const v = id => { const e = document.getElementById(id); return e ? e.value : ''; };
    const brl = c => (c < 0 ? '-R$ ' : 'R$ ') + (Math.abs(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const MSG_SEM_PRODUTO = 'Este pedido não tem produtos: não há NF-e.';
    const MSG_SEM_SERVICO = 'Este pedido não tem mão de obra/instalação: não há NFS-e.';
    const MSG_PRODUCAO = 'A emissão em produção é liberada depois do teste em homologação.';
    const CAMPOS = ['nome', 'doc', 'ie', 'cep', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'ibge'];
    // tabelas oficiais do bloco "Operação" (e do CFOP por item); as do regime vêm de ProdutosFiscaisCore.tabelasDoRegime
    const TABELAS_OP = ['fin_nfe', 'ind_pres', 'tp_nf', 'ind_final', 'ind_iedest', 'ind_intermed', 'tp_nf_credito', 'tp_nf_debito', 'ind_ref_perda', 'ind_op_cn', 'cind_op', 'cfop', 'uf', 'paises', 'municipios'];
    // ação sobre uma NF-e autorizada do pedido: finalidade, nome e título da janela
    const ACOES = { devolucao: { fin: '4', nome: 'Devolução' }, complementar: { fin: '2', nome: 'Complementar' }, ajuste: { fin: '3', nome: 'Ajuste' },
        credito: { fin: '5', nome: 'Nota de crédito' }, debito: { fin: '6', nome: 'Nota de débito' } };
    const TIPOS_REF = [['refNFe', 'NF-e (chave de acesso)'], ['refNFeSig', 'NF-e sem sigilo (chave de acesso)'], ['refNF', 'NF modelo 1/1A ou 2 (papel)'],
        ['refNFP', 'NF de produtor rural'], ['refCTe', 'CT-e (chave de acesso)'], ['refECF', 'Cupom fiscal (ECF)']];
    // campos de cada tipo de referência: [chave do campo, rótulo, tipo do controle]
    const CHAVE = [['chave', 'Chave de acesso (44 caracteres)']];
    const CAMPOS_REF = {
        refNFe: CHAVE, refNFeSig: CHAVE, refCTe: CHAVE,
        refNF: [['cUF', 'UF do emitente', 'uf'], ['aamm', 'AAMM (ex.: 2612)'], ['cnpj', 'CNPJ do emitente'], ['mod', 'Modelo', ['01', '02']], ['serie', 'Série'], ['nNF', 'Número']],
        refNFP: [['cUF', 'UF do produtor', 'uf'], ['aamm', 'AAMM (ex.: 2612)'], ['cnpj', 'CNPJ do produtor'], ['cpf', 'CPF do produtor'], ['ie', 'Inscrição estadual'], ['mod', 'Modelo', ['01', '04']], ['serie', 'Série'], ['nNF', 'Número']],
        refECF: [['mod', 'Modelo', ['2B', '2C', '2D']], ['nECF', 'Nº do ECF'], ['nCOO', 'COO']]
    };
    let est = null;

    const pedidoDe = id => (db.pedidos || []).find(p => p.id == id);
    const clienteDe = ped => (db.clientes || []).find(c => c.id == (ped && ped.clienteId));
    const tabela_ = nome => (window.TabelasFiscais && window.TabelasFiscais[nome] && window.TabelasFiscais[nome].itens) || [];
    const rotulo = i => i.codigo + ' — ' + i.descricao;
    const num = c => String(c).replace('.', ',');

    // destinatario no exterior: a caixa ligada; so entao o pais e o documento do exterior valem (desligada = vazio)
    const exteriorLigado = () => { const e = document.getElementById('np-d-exterior'); return !!(e && e.checked); };
    function destinatarioDaTela() {
        const d = {};
        CAMPOS.forEach(k => { d[k] = v('np-d-' + k); });
        if (exteriorLigado()) Object.assign(d, { uf: NotaOperacaoCore.UF_EXTERIOR, ibge: NotaOperacaoCore.MUN_EXTERIOR, cep: '', doc: '', ie: '' });
        return d;
    }
    function campo(k, rot, val, extra) {
        return `<div class="form-group"><label for="np-d-${k}">${rot}</label><input type="text" id="np-d-${k}" value="${esc(val)}" ${extra || ''}></div>`;
    }
    // 4a: pagamento e cobrança são texto cru em est (pagLinhas, troco, cobranca); quem valida é o núcleo
    const FP_LEG = { tpag: 'np-tpag', indpag: 'np-indpag', xpag: 'np-xpag' };   // a linha 0 mantém os ids de antes
    const FP_CAMPOS = { tpag: ['tPag'], indpag: ['indPag'], xpag: ['xPag'], vpag: ['vPag'], dpag: ['dPag'], cnpjpag: ['CNPJPag'], ufpag: ['UFPag'],
        tpintegra: ['card', 'tpIntegra'], cnpjcard: ['card', 'CNPJ'], tband: ['card', 'tBand'], caut: ['card', 'cAut'], cnpjreceb: ['card', 'CNPJReceb'], idterm: ['card', 'idTermPag'] };
    const fpId = (i, k) => (i === 0 && FP_LEG[k]) || 'np-fp-' + i + '-' + k;
    const novaLinhaPag = () => ({ indPag: '0', tPag: '', xPag: '', vPag: '', dPag: '', CNPJPag: '', UFPag: '', card: { tpIntegra: '', CNPJ: '', tBand: '', cAut: '', CNPJReceb: '', idTermPag: '' }, aberto: false });
    const pagamentoDaTela = () => ({
        linhas: est.pagLinhas.map(l => ({ indPag: l.indPag, tPag: l.tPag, xPag: l.tPag === '99' ? l.xPag : '', vPag: l.vPag, dPag: l.dPag, CNPJPag: l.CNPJPag, UFPag: l.UFPag, card: Object.assign({}, l.card) })),
        vTroco: est.troco });
    // duplicata em branco (só o número sugerido pelo "+ duplicata") não vai para a nota
    const dupEmBranco = d => String(d.dVenc).trim() === '' && String(d.vDup).trim() === '' && d.nDup === d.auto;
    const cobrancaDaTela = () => ({ fat: Object.assign({}, est.cobranca.fat),
        dup: est.cobranca.dup.filter(d => !dupEmBranco(d)).map(d => ({ nDup: d.nDup, dVenc: d.dVenc, vDup: d.vDup })) });
    // 4b: transporte e despesas. Texto cru em est.transp; quem valida e o NotaTransporteCore; as despesas vao ao rateio em centavos (montar de NotaPedidoCore).
    const novoTransp = () => ({ modFrete: '9', vFrete: '', vSeg: '', vOutro: '', porItem: { frete: {}, seguro: {}, outros: {} },
        transporta: { doc: '', xNome: '', IE: '', xEnder: '', xMun: '', UF: '' }, retTransp: { vServ: '', vBCRet: '', pICMSRet: '', vICMSRet: '', CFOP: '', cMunFG: '' },
        tipoVeic: 'veiculo', veiculo: { placa: '', UF: '', RNTC: '' }, reboques: [], vagao: '', balsa: '', volumes: [], verItens: false });
    const DESP = [['frete', 'vFrete', 'np-vfrete'], ['seguro', 'vSeg', 'np-vseg'], ['outros', 'vOutro', 'np-voutro']];
    const MSG_VALOR_DESP = 'Frete, seguro ou outras despesas: o valor deve ser em reais, sem sinal, com até 13 inteiros e 2 casas.';
    const MSG_DICA_PESO = 'Use vírgula para os decimais: 1234,500';
    const fmtReais = c => Math.floor(c / 100) + ',' + String(c % 100).padStart(2, '0');
    const copiaVol = x => Object.assign({}, x, { lacres: x.lacres.slice() });
    function freteDaTela() {
        const t = est.transp, ve = t.tipoVeic === 'veiculo';
        return { modFrete: v('np-modfrete') || '9',
            vFrete: est.acao ? '' : t.vFrete, vSeg: est.acao ? '' : t.vSeg, vOutro: est.acao ? '' : t.vOutro,
            transporta: Object.assign({}, t.transporta), retTransp: Object.assign({}, t.retTransp),
            veiculo: ve ? Object.assign({}, t.veiculo) : {}, reboques: ve ? t.reboques.map(r => Object.assign({}, r)) : [],
            vagao: t.tipoVeic === 'vagao' ? t.vagao : '', balsa: t.tipoVeic === 'balsa' ? t.balsa : '', volumes: t.volumes.map(copiaVol) };
    }
    // cabecalho e edicoes por item em centavos (o nucleo da nota trata texto invalido como 0; quem avisa e errosDespesas)
    function despesasDaTela() {
        const r = { vFrete: 0, vSeg: 0, vOutro: 0, itens: {} };
        if (est.acao) return r;
        DESP.forEach(([campo, chave]) => {
            const c = NotaTransporteCore.centavos(est.transp[chave]);
            r[chave] = c === null ? 0 : c;
            Object.keys(est.transp.porItem[campo]).forEach(pos => {
                const x = NotaTransporteCore.centavos(est.transp.porItem[campo][pos]);
                if (x !== null) (r.itens[pos] || (r.itens[pos] = {}))[campo] = x;
            });
        });
        return r;
    }
    function errosDespesas() {
        if (est.acao) return [];
        const t = est.transp;
        const ruim = DESP.some(([campo, chave]) => NotaTransporteCore.centavos(t[chave]) === null || Object.values(t.porItem[campo]).some(x => NotaTransporteCore.centavos(x) === null));
        return ruim ? [MSG_VALOR_DESP] : [];
    }
    const opcoes = (lista, atual, vazio) => (vazio ? '<option value="">' + esc(vazio) + '</option>' : '')
        + lista.map(o => '<option value="' + esc(o.v) + '"' + (o.v === atual ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('');
    const selTab = (id, nome, atual, o) => {
        const x = o || {};
        const itens = tabela_(nome).filter(i => !x.so || x.so.includes(i.codigo));
        return `<select id="${id}"${x.desabilitado ? ' disabled' : ''}>${opcoes(itens.map(i => ({ v: i.codigo, l: rotulo(i) })), atual, x.vazio)}</select>`;
    };

    // ---------- operação da nota (o ÚNICO lugar que lê a tela: montar, prévia, validação e envio usam esta função) ----------
    function lerOperacao() {
        const pres = v('np-op-indpres');
        const comInterm = NotaOperacaoCore.PRES_COM_INTERMED.includes(pres);
        const ind = comInterm ? v('np-op-intermed') : '';
        return NotaOperacaoCore.normalizar({
            finNFe: v('np-op-fin'), tpNF: v('np-op-tpnf'), natOp: v('np-op-natop'), indFinal: v('np-op-indfinal'), indPres: pres, indIEDest: v('np-op-iedest'),
            dhSaiEnt: v('np-op-dhsai'), indIntermed: ind, intermed: ind === '1' ? { cnpj: v('np-op-intermed-cnpj'), id: v('np-op-intermed-id') } : {},
            nfref: est.nfref, origem: est.origem,
            tpNFCredito: v('np-op-tpcred'), tpNFDebito: v('np-op-tpdeb'), refItens: (document.getElementById('np-op-refitens') || {}).checked ? '1' : '', pagAntecipado: est.pagAntecipado,
            exterior: exteriorLigado() ? { cPais: v('np-d-pais'), idEstrangeiro: v('np-d-idestrangeiro') } : {},
            exporta: { UFSaidaPais: v('np-op-exp-uf'), xLocExporta: v('np-op-exp-loc'), xLocDespacho: v('np-op-exp-desp') },
            reforma: { cMunFGIBS: v('np-op-cmunfgibs'), cIndOp: v('np-op-cind') },
            dest: { cCIBObra: v('np-op-cibobra'), idAdicional: v('np-op-idadic') }, cIndOpCN: v('np-op-cindopcn')
        });
    }
    // campo com a máscara de moeda ("R$ 1.234,50") -> centavos; texto que não é número -> NaN (o núcleo diz "informe o valor")
    function centavos(txt) {
        const s = String(txt == null ? '' : txt).trim();
        const n = s === '' || typeof MascarasCore === 'undefined' ? null : MascarasCore.lerMoeda(s);
        return n === null || !Number.isFinite(n) ? NaN : Math.round(n * 100 + (n < 0 ? -1e-9 : 1e-9));
    }
    // seleção da tela -> NotaPedidoCore.devolucao (null na emissão normal)
    function devolucaoAtual() {
        if (!est.acao) return null;
        const ped = pedidoDe(est.pedidoId);
        const selecao = {};
        Object.keys(est.dev).forEach(ch => {
            const d = est.dev[ch];
            if (!d || !d.sel) return;
            const o = { quantidade: d.qtd };
            if (est.fin === '4') {
                if (String(d.ipi).trim() !== '') o.v_ipi_devol = centavos(d.ipi);
                if (String(d.p).trim() !== '') o.p_devol = String(d.p).trim().replace(',', '.');
            } else o.valor = centavos(d.valor);
            selecao[ch] = o;
        });
        return NotaPedidoCore.devolucao({ pedido: ped, empresa: getEmpresa(), original: est.original, tentativas: NfeEnvioCore.tentativas(ped), selecao, finNFe: est.fin });
    }
    function montar(op, dev) {
        const ped = pedidoDe(est.pedidoId);
        return NotaPedidoCore.montar({ pedido: ped, empresa: getEmpresa(), destinatario: destinatarioDaTela(), data: NotaPedidoCore.dataDaNota(), operacao: op, cfops: est.cfops, detExport: est.detExport, ibsItem: ibsItemPodado(), isItem: isItemPodado(), refItem: refItemPodado(), pagAntecipadoItem: pagItemPodado(), despesas: despesasDaTela(), devolucao: dev || undefined });
    }

    // Confere o que a NF-e exigiria agora (XML de ensaio, nada e gravado nem enviado): devolve as pendencias.
    // Modo contingencia SVC ligado na Configuracao Fiscal -> { tpEmis, tipo, c } | null
    function contingenciaDaEmpresa(emp) {
        const c = FiscalEmpresaCore.normalizarNfe(emp.nfe).contingencia;
        const tp = c && c.ativa === true ? NfeXmlCore.TPEMIS_SVC[c.tipo] : 0;
        return tp ? { tpEmis: tp, tipo: c.tipo, c } : null;
    }
    function contingenciaPrevia(emp) {
        const sv = contingenciaDaEmpresa(emp);
        return sv ? { tpEmis: sv.tpEmis, dhCont: new Date(sv.c.dh_entrada), xJust: sv.c.justificativa } : undefined;
    }
    function previa(m, ped, op) {
        const emp = getEmpresa();
        const nfe = FiscalEmpresaCore.normalizarNfe(emp.nfe);
        const numero = Number.isInteger(nfe.proximo_numero) && nfe.proximo_numero > 0 ? nfe.proximo_numero : 1;
        try {
            const r = NfeXmlCore.montar({ montagem: m, operacao: op, empresa: emp, destinatario: destinatarioDaTela(), pedidoId: ped.id, numero, serie: nfe.serie,
                cnf: NfeXmlCore.novoCnf(numero, 0.5), dhEmi: new Date(), ambiente: 'homologacao', pagamento: pagamentoDaTela(), cobranca: cobrancaDaTela(), frete: freteDaTela(), versao: NfeEnvio.VERSAO,
                contingencia: contingenciaPrevia(emp) });
            return r.ok ? { erros: [], avisos: r.avisos || [] } : { erros: r.erros, avisos: [] };
        } catch (e) { return { erros: ['Não foi possível conferir a NF-e: ' + (e && e.message ? e.message : 'erro inesperado') + '.'], avisos: [] }; }
    }

    function resumo(div) {
        const l = (k, val, id) => `<div class="ne-linha"><span class="ne-k">${k}</span><span class="ne-v"${id ? ` id="${id}"` : ''}>${val}</span></div>`;
        return l('Produtos (NF-e)', brl(div.produtos.bruto) + ' − desconto ' + brl(div.produtos.desconto) + ' = <strong>' + brl(div.produtos.valor) + '</strong>', 'np-res-prod')
            + l('Serviço (NFS-e)', brl(div.servico.bruto) + ' − desconto ' + brl(div.servico.desconto) + ' = <strong>' + brl(div.servico.valor) + '</strong>', 'np-res-serv')
            + l('Total do pedido', '<strong>' + brl(div.valor) + '</strong>', 'np-res-total');
    }

    // ST, FCP, desoneracao, DIFAL, IBS e CBS: so quando > 0
    function extrasTotais(T) {
        return [['ICMS ST', T.vST], ['FCP', T.vFCP], ['FCP ST', T.vFCPST], ['ICMS desonerado', T.vICMSDeson], ['DIFAL destino', T.vICMSUFDest], ['FCP destino', T.vFCPUFDest], ['IBS', T.ibs], ['CBS', T.cbs]]
            .filter(x => Number(x[1]) > 0).map(x => ' · ' + x[0] + ' ' + brl(x[1])).join('');
    }
    // frete, seguro e outras despesas (4b): so quando > 0
    const despTotais = T => [['Frete', T.vFrete], ['Seguro', T.vSeg], ['Outras despesas', T.vOutro]].filter(x => Number(x[1]) > 0).map(x => ' · ' + x[0] + ' ' + brl(x[1])).join('');
    const SEM = '<span style="color:#8a8a8a">—</span>';
    // ICMS, IPI, PIS, COFINS e IBS/CBS de uma linha (o produto fiscal é o da venda)
    function celulasTributos(l) {
        if (!l) return `<td>${SEM}</td><td>${SEM}</td><td>${SEM}</td><td>${SEM}</td><td>${SEM}</td>`;
        const p = l.produto, t = l.tributos;
        const ipi = p && p.ipi && p.ipi.usa ? esc(p.ipi.cst) + ' · ' + brl(t.ipi) : SEM;
        const pis = p && p.pis.cst ? esc(p.pis.cst) + ' · ' + brl(t.pis) : SEM;
        const cof = p && p.cofins.cst ? esc(p.cofins.cst) + ' · ' + brl(t.cofins) : SEM;
        const codIcms = (l.bloco && l.bloco.cod) || (p && p.icms.cod);   // o CST do bloco realmente usado (interno, interestadual ou da UF)
        const icms = p && codIcms ? esc(codIcms) + ' · ' + brl(t.icms) : SEM;
        const ib = p && p.ibscbs ? p.ibscbs : {};
        const ibs = ib.cst || ib.cclasstrib ? esc(ib.cst) + ' / ' + esc(ib.cclasstrib) : SEM;
        return `<td>${icms}</td><td>${ipi}</td><td>${pis}</td><td>${cof}</td><td>${ibs}</td>`;
    }
    const cfopInput = (i, val) => `<input type="text" id="np-cfop-${i}" value="${esc(val)}" maxlength="4" inputmode="numeric" aria-label="CFOP do item ${i + 1}" style="width:64px">`;
    const totaisHtml = m => `<div class="ne-linha" id="np-totais"><span class="ne-k">Totais da NF-e</span><span class="ne-v">Valor ${brl(m.totais.valor)} · Desconto ${brl(m.totais.desconto)}${despTotais(m.totais)} · ICMS ${brl(m.totais.icms)} · IPI ${brl(m.totais.ipi)} · PIS ${brl(m.totais.pis)} · COFINS ${brl(m.totais.cofins)}${extrasTotais(m.totais)}</span></div>`;

    // valores da reforma por item (3c1): texto cru em est.ibsItem[chave]; so as chaves com algum campo vao para a nota, o envio e a tentativa
    // chaves (opcional): so as das linhas da nota atual (linha desmarcada na devolucao nao fica na tentativa)
    function ibsItemPodado(chaves) {
        const out = {};
        Object.keys(est.ibsItem).forEach(k => { if (Array.isArray(chaves) && !chaves.includes(k)) return; const n = NotaIbsItemCore.normalizar(est.ibsItem[k]); if (!NotaIbsItemCore.vazio(n)) out[k] = n; });
        return out;
    }
    // 3c4: Imposto Seletivo por item (texto cru em est.isItem[chave]); só as chaves com algum campo vão para a nota, o envio e a tentativa
    function isItemPodado(chaves) {
        const out = {};
        Object.keys(est.isItem).forEach(k => { if (Array.isArray(chaves) && !chaves.includes(k)) return; const n = NotaIsItemCore.normalizar(est.isItem[k]); if (!NotaIsItemCore.vazio(n)) out[k] = n; });
        return out;
    }
    // 3c4: indRefPerda e chaves de pagamento antecipado por item (texto cru em est.refItem/est.pagItem); só as chaves com dado vão para a nota, o envio e a tentativa
    function refItemPodado(chaves) {
        const out = {};
        Object.keys(est.refItem).forEach(k => { if (Array.isArray(chaves) && !chaves.includes(k)) return; const n = NotaItemRefCore.normalizarRef(est.refItem[k]); if (!NotaItemRefCore.refVazio(n)) out[k] = n; });
        return out;
    }
    function pagItemPodado(chaves) {
        const out = {};
        Object.keys(est.pagItem).forEach(k => { if (Array.isArray(chaves) && !chaves.includes(k)) return; const n = NotaItemRefCore.normalizarPag(est.pagItem[k]); if (n.length) out[k] = n; });
        return out;
    }
    const IBS_GRUPOS = [
        { g: 'estorno', p: 'est', t: 'Estorno de crédito (gEstornoCred)', c: [['vibs', 'vIBS', 'IBS estornado (vIBSEstCred)'], ['vcbs', 'vCBS', 'CBS estornada (vCBSEstCred)'], ['dperda', 'dPerda', 'Data da perda (dPerda), opcional, AAAA-MM-DD']] },
        { g: 'transf', p: 'tr', t: 'Transferência de crédito (gTransfCred)', c: [['comp', 'competApur', 'Competência (competApur), AAAA-MM'], ['vibs', 'vIBS', 'IBS a transferir (vIBS)'], ['vcbs', 'vCBS', 'CBS a transferir (vCBS)']] },
        { g: 'ajuste', p: 'aj', t: 'Ajuste de competência (gAjusteCompet)', c: [['comp', 'competApur', 'Competência (competApur), AAAA-MM'], ['vibs', 'vIBS', 'IBS do ajuste (vIBS)'], ['vcbs', 'vCBS', 'CBS do ajuste (vCBS)']] },
        { g: 'zfm', p: 'zfm', t: 'Crédito presumido do IBS na ZFM (gCredPresIBSZFM)', c: [['comp', 'competApur', 'Competência (competApur), AAAA-MM'], ['v', 'vCredPres', 'Crédito presumido (vCredPresIBSZFM)']] }
    ];
    // 3c2b: grupos opcionais da reforma por item; mapa id -> (grupo, campo) do estado cru (est.ibsItem[chave][grupo][campo])
    const IBS_OUTROS = {
        'duf-p': ['devUF', 'pDevTrib'], 'duf-v': ['devUF', 'vDevTrib'], 'dmun-p': ['devMun', 'pDevTrib'], 'dmun-v': ['devMun', 'vDevTrib'], 'dcbs-p': ['devCBS', 'pDevTrib'], 'dcbs-v': ['devCBS', 'vDevTrib'],
        'red-vibs': ['redBC', 'vRedBCIBS'], 'red-vcbs': ['redBC', 'vRedBCCBS'],
        'zfmcbs-tp': ['zfmCBS', 'tpALCZFMCBS'], 'zfmcbs-proc': ['zfmCBS', 'nProcSuframa'], 'zfmcbs-p': ['zfmCBS', 'pAliqEfetRegCBS'], 'zfmcbs-v': ['zfmCBS', 'vTribRegCBS'],
        'bem': ['bemUsado', 'indBemMovelUsado'], 'trans': ['transicao', 'indTransicao408'],
        'sn-pibs': ['tribSN', 'pIBSSN'], 'sn-vibs': ['tribSN', 'vIBSSN'], 'sn-pcbs': ['tribSN', 'pCBSSN'], 'sn-vcbs': ['tribSN', 'vCBSSN']
    };
    const GRUPOS_OUTROS = ['devUF', 'devMun', 'devCBS', 'redBC', 'zfmCBS', 'bemUsado', 'transicao', 'tribSN'];
    function blocoOutros(i, l, cru, n) {
        const val = (g, c) => { const src = cru[g] && typeof cru[g] === 'object' ? cru[g] : {}; return src[c] == null ? '' : String(src[c]); };
        const campo = (s, rot, dica) => {
            const id = 'np-ibs-' + i + '-' + s, [g, c] = IBS_OUTROS[s];
            return `<div class="form-group"><label for="${id}">${esc(rot)}</label><input type="text" id="${id}" value="${esc(val(g, c))}" inputmode="decimal" autocomplete="off"></div>`;
        };
        const dev = (p, nome, titulo) => `<div class="np-ibs-grupo" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px"><strong>${esc(titulo)}</strong><div class="nf-grade">${campo(p + '-p', 'Percentual devolvido (pDevTrib), opcional')}${campo(p + '-v', 'Valor devolvido (vDevTrib)')}</div></div>`;
        const xsd = typeof NfeGruposXsd !== 'undefined' ? NfeGruposXsd : { enums: {}, descricoes: {} };
        const opcoes = (nome, atual, comTexto) => '<option value=""' + (atual === '' ? ' selected' : '') + '>Não informar</option>'
            + (xsd.enums[nome] || []).map(v => '<option value="' + esc(v) + '"' + (atual === v ? ' selected' : '') + '>' + esc(comTexto ? v + ' — ' + ((xsd.descricoes[nome] || {})[v] || '') : v) + '</option>').join('');
        const sel = (s, rot, nome, comTexto) => { const id = 'np-ibs-' + i + '-' + s, [g, c] = IBS_OUTROS[s]; return `<div class="form-group"><label for="${id}">${esc(rot)}</label><select id="${id}">${opcoes(nome, val(g, c), comTexto)}</select></div>`; };
        const aberto = GRUPOS_OUTROS.some(g => NotaIbsItemCore.grupoPreenchido(n, g)) || est.outrosAberto[l.chave];
        const corpo = '<p style="margin:6px 0">Devolução de tributo (cashback, LC 214 art. 118) — não é a nota de devolução de mercadoria</p>'
            + dev('duf', 'IBS estadual', 'Devolução de tributo do IBS estadual (gDevTrib)') + dev('dmun', 'IBS municipal', 'Devolução de tributo do IBS municipal (gDevTrib)') + dev('dcbs', 'CBS', 'Devolução de tributo da CBS (gDevTrib)')
            + `<div class="np-ibs-grupo" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px"><strong>Bem móvel usado e redução da base (gRedBC)</strong><div class="nf-grade">${sel('bem', 'Indicador de bem móvel usado (indBemMovelUsado)', 'indBemMovelUsado', true)}${campo('red-vibs', 'Redução da base do IBS (vRedBCIBS)')}${campo('red-vcbs', 'Redução da base da CBS (vRedBCCBS)')}</div></div>`
            + `<div class="np-ibs-grupo" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px"><strong>CBS: art. 408 e ZFM/ALC (gALCZFMCBS)</strong><div class="nf-grade"><div class="form-group"><label for="np-ibs-${i}-trans"><input type="checkbox" id="np-ibs-${i}-trans"${val('transicao', 'indTransicao408') !== '' ? ' checked' : ''}> CBS: fornecimento do art. 408 (indTransicao408)</label></div>${sel('zfmcbs-tp', 'Tipo de aplicação da alíquota zero da CBS (tpALCZFMCBS)', 'tpALCZFMCBS', false)}${campo('zfmcbs-proc', 'Processo na Suframa (nProcSuframa), opcional')}${campo('zfmcbs-p', 'Alíquota efetiva sem a redução (pAliqEfetRegCBS)')}${campo('zfmcbs-v', 'Valor sem a redução (vTribRegCBS)')}</div></div>`
            + `<div class="np-ibs-grupo" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px"><strong>Simples Nacional (gTribSN)</strong><div class="nf-grade">${campo('sn-pibs', 'Percentual do IBS (pIBSSN)')}${campo('sn-vibs', 'Valor do IBS (vIBSSN)')}${campo('sn-pcbs', 'Percentual da CBS (pCBSSN)')}${campo('sn-vcbs', 'Valor da CBS (vCBSSN)')}</div></div>`;
        return `<details id="np-ibs-${i}-outros" data-chave="${esc(l.chave)}"${aberto ? ' open' : ''}><summary>Outros grupos da reforma (opcional)</summary>${corpo}</details>`;
    }
    // area "Reforma (IBS/CBS)" de um item: aparece quando o nucleo diz que o item pede algum grupo (calculo.ibscbs.pede) ou quando a linha tem valores digitados
    function areaReforma(i, l) {
        if (!l) return '<td class="np-ibs-cel"></td>';
        const pede = (l.calculo && l.calculo.ibscbs && Array.isArray(l.calculo.ibscbs.pede)) ? l.calculo.ibscbs.pede : [];
        const cru = est.ibsItem[l.chave] || {};
        const n = NotaIbsItemCore.normalizar(cru);
        const grupos = IBS_GRUPOS.filter(x => pede.includes(x.g) || NotaIbsItemCore.grupoPreenchido(n, x.g));
        const outros = l.produto || GRUPOS_OUTROS.some(g => NotaIbsItemCore.grupoPreenchido(n, g)) ? blocoOutros(i, l, cru, n) : '';   // sem produto fiscal o bloco so aparece se ja ha dado digitado
        if (!grupos.length) return '<td class="np-ibs-cel">' + outros + '</td>';
        const corpo = grupos.map(x => {
            const src = cru[x.g] && typeof cru[x.g] === 'object' ? cru[x.g] : {};
            const campos = x.c.map(([s, campo, rot]) => {
                const id = 'np-ibs-' + i + '-' + x.p + '-' + s;
                return `<div class="form-group"><label for="${id}">${esc(rot)}</label><input type="text" id="${id}" value="${esc(src[campo] == null ? '' : src[campo])}" inputmode="decimal" autocomplete="off"></div>`;
            }).join('');
            return `<div class="np-ibs-grupo" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px"><strong>${esc(x.t)}</strong><div class="nf-grade">${campos}</div></div>`;
        }).join('');
        return `<td class="np-ibs-cel"><details id="np-ibs-${i}" data-chave="${esc(l.chave)}" open><summary>Reforma (IBS/CBS)</summary>${corpo}</details>${outros}</td>`;
    }

    // 3c4: area "Imposto Seletivo" de um item: so em item cujo produto tem os dois codigos do IS ou que ja tem valor digitado (para o erro ter saida); texto cru em est.isItem[chave]
    const IS_CAMPOS = [['vbc', 'vBCIS', 'Base de cálculo (vBCIS)'], ['pis', 'pIS', 'Alíquota em percentual (pIS)'], ['adrem', 'adRemIS', 'Alíquota por valor (adRemIS), opcional'],
        ['utrib', 'uTrib', 'Unidade (uTrib), opcional'], ['qtrib', 'qTrib', 'Quantidade (qTrib), opcional'], ['vis', 'vIS', 'Valor do Imposto Seletivo (vIS)']];
    function areaIs(i, l) {
        if (!l) return '<td class="np-is-cel"></td>';
        const cru = est.isItem[l.chave] || {};
        const dado = !NotaIsItemCore.vazio(NotaIsItemCore.normalizar(cru));
        if (!NotaIsItemCore.produtoTemIs(l.produto) && !dado) return '<td class="np-is-cel"></td>';
        const campos = IS_CAMPOS.map(([s, c, rot]) => {
            const id = 'np-is-' + i + '-' + s;
            return `<div class="form-group"><label for="${id}">${esc(rot)}</label><input type="text" id="${id}" value="${esc(cru[c] == null ? '' : cru[c])}" ${s === 'utrib' ? '' : 'inputmode="decimal" '}autocomplete="off"></div>`;
        }).join('');
        return `<td class="np-is-cel"><details id="np-is-${i}" data-chave="${esc(l.chave)}"${dado || est.isAberto[l.chave] ? ' open' : ''}><summary>Imposto Seletivo (opcional)</summary><div class="nf-grade">${campos}</div></details></td>`;
    }

    // area "Exportacao" (detExport) de um item: texto cru em est.detExport[chave]; quem normaliza e valida e o nucleo
    function areaExportacao(i, chave) {
        const regs = est.detExport[chave] || [];
        const pre = 'np-exp-' + i + '-';
        const linhas = regs.map((r, k) => {
            const p = pre + k + '-';
            const c = (id, rot, val, ex) => `<div class="form-group"><label for="${p}${id}">${rot}</label><input type="text" id="${p}${id}" value="${esc(val)}" ${ex || ''}></div>`;
            return `<div class="np-exp-reg" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px"><div class="nf-grade">${c('ndraw', 'Ato concessório de drawback (opcional)', r.nDraw, 'maxlength="20"')}${c('nre', 'Registro de exportação (nRE)', r.nRE, 'inputmode="numeric" maxlength="12"')}${c('chnfe', 'Chave de acesso da NF-e de exportação', r.chNFe, 'maxlength="44"')}${c('qexport', 'Quantidade exportada', r.qExport, 'inputmode="decimal"')}</div>
                <button type="button" class="btn btn-outline btn-sm" id="${p}rem" aria-label="Remover a exportação ${k + 1} do item ${i + 1}" onclick="NotaPedido.remExp(${i},${k})">Remover</button></div>`;
        }).join('');
        return `<td class="np-exp-cel"><details id="np-exp-${i}" data-chave="${esc(chave)}"${est.expAberto[chave] ? ' open' : ''}><summary>Exportação${regs.length ? ' (' + regs.length + ')' : ''}</summary>${linhas}
            <button type="button" class="btn btn-outline btn-sm" id="np-exp-${i}-add" onclick="NotaPedido.addExp(${i})">+ Adicionar exportação</button></details></td>`;
    }
    function addExp(i) {
        const ch = est && est.chaves && est.chaves[i];
        if (ch === undefined) return;
        (est.detExport[ch] || (est.detExport[ch] = [])).push({ nDraw: '', nRE: '', chNFe: '', qExport: '' });
        est.expAberto[ch] = true;
        atualizar();
    }
    function remExp(i, k) {
        const ch = est && est.chaves && est.chaves[i];
        if (ch === undefined || !est.detExport[ch] || !est.detExport[ch][k]) return;
        est.detExport[ch].splice(k, 1);
        atualizar();
        const add = document.getElementById('np-exp-' + i + '-add'); if (add) add.focus();
    }

    // área "Referência e pagamento antecipado" de um item: texto cru; quem valida é o núcleo
    function areaRef(i, chave) {
        const cru = est.refItem[chave] && typeof est.refItem[chave] === 'object' ? est.refItem[chave] : {};
        const perda = cru.indRefPerda == null ? '' : String(cru.indRefPerda);
        const ehCD = est.fin === '5' || est.fin === '6';
        const refItens = (document.getElementById('np-op-refitens') || {}).checked === true;
        const sel = ehCD && (refItens || perda !== '')   // com a opção desmarcada, um valor já digitado continua visível para o erro ter saída
            ? `<div class="form-group"><label for="np-ref-${i}-perda">Tributo a estornar (indRefPerda)</label><select id="np-ref-${i}-perda">${opcoes(tabela_('ind_ref_perda').map(x => ({ v: x.codigo, l: rotulo(x) })), perda, 'Não informar')}</select></div>` : '';
        const regs = Array.isArray(est.pagItem[chave]) ? est.pagItem[chave] : [];
        const aberto = regs.some(k => String(k).trim() !== '') || est.pagAberto[chave];
        const linhas = regs.map((k, j) => `<div class="form-group"><label for="np-pag-${i}-${j}">Chave de acesso da NF-e de antecipação ${j + 1}</label><input type="text" id="np-pag-${i}-${j}" value="${esc(k)}" autocomplete="off"></div>
            <button type="button" class="btn btn-outline btn-sm" id="np-pag-${i}-${j}-rem" aria-label="Remover a chave ${j + 1} do pagamento antecipado do item ${i + 1}" onclick="NotaPedido.remPagItem(${i},${j})">Remover</button>`).join('');
        return `<td class="np-ref-cel">${sel}<details id="np-pag-${i}" data-chave="${esc(chave)}"${aberto ? ' open' : ''}><summary>Pagamento antecipado do item (opcional)</summary>${linhas}
            <button type="button" class="btn btn-outline btn-sm" id="np-pag-${i}-add" onclick="NotaPedido.addPagItem(${i})">+ chave</button></details></td>`;
    }
    function addPagItem(i) {
        const ch = est && est.chaves && est.chaves[i];
        if (ch === undefined) return;
        (est.pagItem[ch] || (est.pagItem[ch] = [])).push('');
        est.pagAberto[ch] = true;
        atualizar();
    }
    function remPagItem(i, k) {
        const ch = est && est.chaves && est.chaves[i];
        if (ch === undefined || !est.pagItem[ch] || est.pagItem[ch][k] === undefined) return;
        est.pagItem[ch].splice(k, 1);
        atualizar();
        const add = document.getElementById('np-pag-' + i + '-add'); if (add) add.focus();
    }

    function tabela(m) {
        if (!m.linhas.length) return `<p id="np-sem-produtos">${esc(MSG_SEM_PRODUTO)}</p>`;
        est.chaves = m.linhas.map(l => l.chave);
        const tr = m.linhas.map((l, i) => {
            const p = l.produto;
            return `<tr class="np-linha"><td>${p ? esc(p.nome || p.descricao) : SEM}</td><td>${esc(l.descricao)}</td><td>${esc(l.quantidade)}</td>
                <td>${p ? esc(p.unidade) : ''}</td><td>${brl(l.valor)}</td><td>${brl(l.desconto)}</td><td>${p ? esc(p.ncm) : ''}</td>
                <td>${cfopInput(i, l.cfop)}</td>${celulasTributos(l)}${areaExportacao(i, l.chave)}${areaReforma(i, l)}${areaIs(i, l)}${areaRef(i, l.chave)}</tr>`;
        }).join('');
        return `<div style="overflow-x:auto"><table class="np-tabela" id="np-linhas" style="width:100%;font-size:12px;border-collapse:collapse">
            <thead><tr><th>Produto</th><th>Descrição</th><th>Qtd</th><th>Un.</th><th>Valor</th><th>Desconto</th><th>NCM</th><th>CFOP</th><th>CST/CSOSN · ICMS</th><th>IPI</th><th>PIS</th><th>COFINS</th><th>IBS/CBS</th><th>Exportação</th><th>Reforma (IBS/CBS)</th><th>Imposto Seletivo</th><th>Referência e pagamento antecipado</th></tr></thead>
            <tbody>${tr}</tbody></table></div>${totaisHtml(m)}`;
    }
    // devolução / complementar / ajuste: todos os itens da nota original, com os campos de cada ação
    function tabelaAcao(m, dev) {
        const itens = dev && dev.itens ? dev.itens : [];
        if (!itens.length) return '';
        const ehDev = est.fin === '4';
        est.chaves = itens.map(it => it.chave);
        const tr = itens.map((it, i) => {
            const d = est.dev[it.chave] || {};
            const l = m.linhas.find(x => x.chave === it.chave);
            const dl = (dev.linhas || []).find(x => x.chave === it.chave);
            const ent = ehDev
                ? `<td><input type="text" id="np-dev-qtd-${i}" value="${esc(d.qtd || '')}" inputmode="decimal" aria-label="Quantidade a devolver do item ${i + 1}" style="width:70px"><div id="np-dev-resta-${i}" style="font-size:11px">ainda pode devolver: ${esc(num(it.restante))}</div></td>
                   <td><input type="text" id="np-dev-ipi-${i}" data-moeda value="${esc(d.ipi || '')}" inputmode="decimal" placeholder="R$" aria-label="IPI devolvido do item ${i + 1}" style="width:80px"></td>
                   <td><input type="text" id="np-dev-p-${i}" value="${esc(d.p || '')}" inputmode="decimal" placeholder="${esc(dl ? dl.p_devol : '')}" aria-label="Percentual devolvido do item ${i + 1}" style="width:70px"></td>`
                : `<td><input type="text" id="np-dev-qtd-${i}" value="${esc(d.qtd || '')}" inputmode="decimal" aria-label="Quantidade do item ${i + 1}" style="width:70px"></td>
                   <td><input type="text" id="np-dev-valor-${i}" data-moeda value="${esc(d.valor || '')}" inputmode="decimal" placeholder="R$" aria-label="Valor do item ${i + 1}" style="width:90px"></td>`;
            const cf = l ? l.cfop : (est.cfops[it.chave] || '');
            return `<tr class="np-linha"><td><input type="checkbox" id="np-dev-sel-${i}"${d.sel ? ' checked' : ''} aria-label="Escolher o item ${i + 1}"></td><td>${it.nItem}</td><td>${esc(it.descricao)}</td>
                <td>${esc(num(it.quantidade))}</td><td>${brl(it.valor)}</td>${ent}<td>${cfopInput(i, cf)}</td>${celulasTributos(l)}${areaReforma(i, l)}${areaIs(i, l)}${areaRef(i, it.chave)}</tr>`;
        }).join('');
        const cab = ehDev ? '<th>Devolver</th><th>IPI devolvido (R$)</th><th>% devolvido</th>' : '<th>Quantidade</th><th>Valor (R$)</th>';
        return `<div style="overflow-x:auto"><table class="np-tabela" id="np-linhas" style="width:100%;font-size:12px;border-collapse:collapse">
            <thead><tr><th></th><th>Item</th><th>Descrição</th><th>Qtd original</th><th>Valor original</th>${cab}<th>CFOP</th><th>CST/CSOSN · ICMS</th><th>IPI</th><th>PIS</th><th>COFINS</th><th>IBS/CBS</th><th>Reforma (IBS/CBS)</th><th>Imposto Seletivo</th><th>Referência e pagamento antecipado</th></tr></thead>
            <tbody>${tr}</tbody></table></div>${m.linhas.length ? totaisHtml(m) : ''}`;
    }

    // o foco e o cursor sobrevivem ao redesenho da tabela
    function guardarFoco(corpo) {
        const a = document.activeElement;
        if (!a || !a.id || !corpo.contains(a)) return null;
        let ini = null, fim = null;
        try { ini = a.selectionStart; fim = a.selectionEnd; } catch (e) { /* checkbox */ }
        return { id: a.id, ini, fim };
    }
    function devolverFoco(f) {
        if (!f) return;
        const e = document.getElementById(f.id);
        if (!e) return;
        e.focus();
        if (f.ini != null) { try { e.setSelectionRange(f.ini, f.fim); } catch (x) { /* sem cursor */ } }
    }

    function detExportPodado() {   // so as chaves com registro de verdade (a lista vazia ou em branco nao vai para a nota nem para a tentativa)
        const out = {};
        Object.keys(est.detExport).forEach(k => { const r = NotaOperacaoCore.normalizarDetExport(est.detExport[k]); if (r.length) out[k] = r; });
        return out;
    }
    function atualizar() {
        const corpo = document.getElementById('np-nfe-corpo');
        if (!corpo || !est) return;
        const foco = guardarFoco(corpo);
        const ped = pedidoDe(est.pedidoId);
        est.pagLinhas.forEach((l, i) => {   // só mostra/esconde: nada é apagado ao trocar a forma
            const x = document.getElementById(i === 0 ? 'np-xpag-grupo' : 'np-fp-' + i + '-xpag-grupo'); if (x) x.style.display = l.tPag === '99' ? '' : 'none';
            const c = document.getElementById('np-fp-' + i + '-cartao'); if (c) c.style.display = (NotaPagamentoCore.CARTAO_TPAG.includes(l.tPag) || NotaPagamentoCore.temCard(l)) ? '' : 'none';
        });
        const op = lerOperacao();
        const dev = devolucaoAtual();
        const m = montar(op, dev);
        const lista = [];
        const add = t => { if (!lista.includes(t)) lista.push(t); };
        const pv = m.linhas.length ? previa(m, ped, op) : { erros: [], avisos: [] };
        pv.erros.forEach(add);
        m.bloqueios.forEach(add);
        errosDespesas().forEach(add);
        (m.erros || []).forEach(add);
        if (dev) dev.erros.forEach(add);
        if (m.linhas.length || est.acao) {   // o núcleo da operação: também aparece com a devolução ainda sem item escolhido
            { const dd = destinatarioDaTela(); NotaOperacaoCore.validar(op, { ie: dd.ie, exterior: dd.uf === NotaOperacaoCore.UF_EXTERIOR }).forEach(add); }
            NotaOperacaoCore.validarNfref(op.nfref, {}).forEach(add);
        }
        { const ex = document.getElementById('np-op-exporta'); if (ex) { const temDados = ['np-op-exp-uf', 'np-op-exp-loc', 'np-op-exp-desp'].some(id => v(id) !== ''); ex.style.display = (m.operacao && m.operacao.idDest === '3' && op.tpNF === '1') || temDados ? '' : 'none'; } }   // idDest vem do nucleo, nunca da tela; com dados fica visivel para o erro ter saida
        { const g = document.getElementById('np-op-cmunfgibs-grupo'); if (g) g.style.display = v('np-op-indpres') === '5' || v('np-op-cmunfgibs') !== '' ? '' : 'none'; }   // so mostra; quem valida e o nucleo
        { const g = document.getElementById('np-op-contranota-grupo'); if (g) g.style.display = v('np-op-tpnf') === '0' || v('np-op-cindopcn') !== '' ? '' : 'none'; }   // so mostra (tipo 0 ou valor ja escolhido); quem valida e o nucleo
        est.erros = lista;
        est.avisos = pv.avisos;
        const bloq = lista.length
            ? `<div id="np-bloqueios" style="color:#F43927;font-size:13px;margin-top:8px"><strong>Antes de emitir a NF-e:</strong><ul class="nf-falta" id="np-erros">${lista.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>`
            : (m.linhas.length ? '<div id="np-bloqueios-ok" style="font-size:13px;margin-top:8px">✔ Nada bloqueia a NF-e.</div>' : '');
        // so redesenha quando o texto mudou: um campo da tabela que acabou de receber o foco nao pode ser trocado por causa do "change" do campo anterior
        const avisosHtml = est.avisos.length ? `<div id="np-avisos" style="color:#9a6200;font-size:13px;margin-top:8px"><strong>Avisos (não bloqueiam a NF-e):</strong><ul class="nf-falta" id="np-avisos-lista">${est.avisos.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>` : '';
        const html = (est.acao ? tabelaAcao(m, dev) : tabela(m)) + bloq + avisosHtml;
        if (html !== est.htmlCorpo || !corpo.firstChild) { corpo.innerHTML = html; est.htmlCorpo = html; devolverFoco(foco); }
        atualizarDespesas(m);
        atualizarEnvio(m);
    }
    function atualizarEnvio(m) {
        const bt = document.getElementById('np-enviar-nfe');
        if (!bt || !est) return;
        const producao = FiscalEmpresaCore.normalizarNfe(getEmpresa().nfe).ambiente === 'producao';
        const sem = typeof _nfPode === 'function' && !_nfPode();
        bt.disabled = !m.linhas.length || (est.erros || []).length > 0 || producao || sem || !!est.enviando;
        bt.title = producao ? MSG_PRODUCAO : sem ? 'Você não tem permissão para emitir notas.' : '';
        const fx = document.getElementById('np-faixa-contingencia');
        if (fx) { const sv = contingenciaDaEmpresa(getEmpresa()); fx.textContent = sv ? 'Emitindo em contingência (' + sv.tipo + ')' : ''; fx.style.display = sv ? '' : 'none'; }
        const av = document.getElementById('np-aviso-envio');
        if (av) av.textContent = producao ? MSG_PRODUCAO : sem ? 'Você não tem permissão para emitir notas.' : 'Homologação: a NF-e vai para a SEFAZ de testes e não tem valor fiscal.';
    }
    function mostrarResultado(html) { const e = document.getElementById('np-nfe-resultado'); if (e) e.innerHTML = html || ''; }

    // Clique em "Enviar NF-e à SEFAZ": revalida, trava contra clique duplo e entrega ao NfeEnvio (que reserva o numero e envia sem duplicar).
    async function enviar() {
        if (!est || est.enviando) return;
        atualizar();   // revalida no instante do clique
        const bt = document.getElementById('np-enviar-nfe');
        if (!bt || bt.disabled) return;
        est.enviando = true;
        bt.disabled = true;
        const opEnvio = lerOperacao(), devEnvio = devolucaoAtual();
        const chavesLinhas = montar(opEnvio, devEnvio).linhas.map(l => l.chave);   // só as linhas da nota atual (linha não escolhida não vai)
        const dados = { destinatario: destinatarioDaTela(), pagamento: pagamentoDaTela(), cobranca: cobrancaDaTela(), frete: freteDaTela(), operacao: opEnvio, cfops: Object.assign({}, est.cfops), detExport: detExportPodado(), ibsItem: ibsItemPodado(chavesLinhas), isItem: isItemPodado(chavesLinhas), refItem: refItemPodado(chavesLinhas), pagAntecipadoItem: pagItemPodado(chavesLinhas), despesas: despesasDaTela(),
            escopo: est.escopo, ref_chave: est.origem ? est.origem.chave : '', devolucao: devEnvio };
        const pedidoId = est.pedidoId;
        try { await NfeEnvio.emitir(pedidoId, dados, mostrarResultado); }
        finally { if (est) { est.enviando = false; atualizar(); } }
    }
    function mostrarSituacaoDoPedido(ped) {
        const lista = NfeEnvioCore.tentativas(ped).filter(x => NfeEnvioCore.escopoDe(x) === est.escopo);   // a situacao desta nota (venda ou a da devolucao/complementar/ajuste)
        if (lista.length) mostrarResultado(NfeEnvio.htmlTentativa(lista[lista.length - 1], ped.id));
    }

    // As tabelas fiscais oficiais (NCM, CFOP, CST...) ficam em arquivos a parte: carrega as do regime antes de conferir os produtos.
    // Se alguma nao carregar, a conferencia mostra "Nao foi possivel carregar a tabela X" (e nao um bloqueio por outro motivo).
    function carregarTabelas() {
        if (typeof TabelasFiscaisCore === 'undefined' || typeof ProdutosFiscaisCore === 'undefined') return Promise.resolve();
        const regime = FiscalEmpresaCore.dadosFiscais(getEmpresa()).regime;
        const nomes = ProdutosFiscaisCore.tabelasDoRegime(regime).concat(TABELAS_OP.filter(n => !ProdutosFiscaisCore.tabelasDoRegime(regime).includes(n)));
        return TabelasFiscaisCore.carregar(nomes, { versao: versaoTabelas });
    }

    // ---------- bloco "Operação" ----------
    function blocoOperacao(op, acao) {
        const tpLivre = ['3', '4', '5', '6'].includes(op.finNFe);
        const ehCD = op.finNFe === '5' || op.finNFe === '6';
        const tipoCD = op.finNFe === '5' ? `<div class="form-group"><label for="np-op-tpcred">Tipo da nota de crédito (tpNFCredito)</label>${selTab('np-op-tpcred', 'tp_nf_credito', op.tpNFCredito, { vazio: 'Escolha…' })}</div>`
            : op.finNFe === '6' ? `<div class="form-group"><label for="np-op-tpdeb">Tipo da nota de débito (tpNFDebito)</label>${selTab('np-op-tpdeb', 'tp_nf_debito', op.tpNFDebito, { vazio: 'Escolha…' })}</div>` : '';
        const aviso = acao ? `<div id="np-op-aviso" class="info-tag" style="margin:6px 0;font-size:12px">O sistema não escolhe a natureza da operação, a presença nem o CFOP de ${esc(ACOES[acao].nome.toLowerCase())}: preencha cada um. Escolha os itens e as quantidades na tabela.</div>` : '<div id="np-op-aviso"></div>';
        return `<details open id="np-op" class="np-op" style="${acao ? 'border:2px solid var(--primary, #1a73e8);' : 'border:1px solid #d0d0d0;'}border-radius:8px;padding:8px 12px;margin-bottom:10px">
            <summary style="cursor:pointer;font-weight:700">Operação</summary>${aviso}
            <div class="nf-grade">
                <div class="form-group"><label for="np-op-natop">Natureza da operação</label><input type="text" id="np-op-natop" value="${esc(op.natOp)}"></div>
                <div class="form-group"><label for="np-op-fin">Finalidade</label>${selTab('np-op-fin', 'fin_nfe', op.finNFe, { so: [op.finNFe], desabilitado: true })}</div>
                <div class="form-group"><label for="np-op-tpnf">Tipo</label>${selTab('np-op-tpnf', 'tp_nf', op.tpNF, { desabilitado: !tpLivre })}</div>
                ${tipoCD}
                <div class="form-group"><label for="np-op-indfinal">Consumidor final</label>${selTab('np-op-indfinal', 'ind_final', op.indFinal, { vazio: 'Escolha…' })}</div>
                <div class="form-group"><label for="np-op-indpres">Presença</label>${selTab('np-op-indpres', 'ind_pres', op.indPres, { vazio: 'Escolha…' })}</div>
                <div class="form-group" id="np-op-iedest-grupo"><label for="np-op-iedest">IE do destinatário</label><select id="np-op-iedest"></select></div>
                <div class="form-group"><label for="np-op-dhsai">Data/hora de saída (opcional)</label><input type="datetime-local" id="np-op-dhsai" value="${esc(op.dhSaiEnt)}"></div>
            </div>
            ${ehCD ? '<div class="form-group"><label for="np-op-refitens" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="np-op-refitens" style="width:auto"> Referenciar cada item ao item da nota original (DFeReferenciado)</label></div>' : ''}
            <div class="nf-grade" id="np-op-intermed-bloco" style="display:none">
                <div class="form-group"><label for="np-op-intermed">Intermediador</label>${selTab('np-op-intermed', 'ind_intermed', op.indIntermed, { vazio: 'Escolha…' })}</div>
                <div class="form-group" id="np-op-intermed-dados" style="display:none"><label for="np-op-intermed-cnpj">CNPJ do intermediador</label><input type="text" id="np-op-intermed-cnpj" value="${esc(op.intermed.cnpj)}" autocapitalize="characters" oninput="mascaraMaiuscula(this)"></div>
                <div class="form-group" id="np-op-intermed-dados2" style="display:none"><label for="np-op-intermed-id">Identificador cadastrado no intermediador</label><input type="text" id="np-op-intermed-id" value="${esc(op.intermed.id)}"></div>
            </div>
            <div class="nf-grade" id="np-op-exporta" style="display:none">
                <div class="form-group"><label for="np-op-exp-uf">UF de saída do País (exportação)</label><select id="np-op-exp-uf">${opcoes(tabela_('uf').filter(u => u.codigo !== NotaOperacaoCore.UF_EXTERIOR).map(u => ({ v: u.codigo, l: u.codigo })), op.exporta.UFSaidaPais, 'Escolha…')}</select></div>
                <div class="form-group"><label for="np-op-exp-loc">Local de exportação</label><input type="text" id="np-op-exp-loc" maxlength="60" value="${esc(op.exporta.xLocExporta)}"></div>
                <div class="form-group"><label for="np-op-exp-desp">Local de despacho (opcional)</label><input type="text" id="np-op-exp-desp" maxlength="60" value="${esc(op.exporta.xLocDespacho)}"></div>
            </div>
            <details id="np-op-dest" style="margin-top:8px"${op.dest.cCIBObra !== '' || op.dest.idAdicional !== '' ? ' open' : ''}>
                <summary style="cursor:pointer;font-weight:600">Destinatário: obra e identificação adicional (opcional)</summary>
                <div class="nf-grade">
                    <div class="form-group"><label for="np-op-cibobra">Destinatário: CIB-Obras/CNO</label><input type="text" id="np-op-cibobra" maxlength="12" autocomplete="off" value="${esc(op.dest.cCIBObra)}"></div>
                    <div class="form-group"><label for="np-op-idadic">Destinatário: identificação adicional (CPF ou CNPJ)</label><input type="text" id="np-op-idadic" autocapitalize="characters" oninput="mascaraMaiuscula(this)" autocomplete="off" value="${esc(op.dest.idAdicional)}"></div>
                </div>
            </details>
            <div id="np-op-contranota-grupo" style="margin-top:8px;display:${op.tpNF === '0' || op.cIndOpCN !== '' ? '' : 'none'}">
                <div class="form-group"><label for="np-op-cindopcn">Contranota de produtor rural</label>${selTab('np-op-cindopcn', 'ind_op_cn', op.cIndOpCN, { vazio: 'Não informar' })}</div>
            </div>
            <details id="np-op-reforma" style="margin-top:8px"${op.reforma.cMunFGIBS !== '' || op.reforma.cIndOp !== '' ? ' open' : ''}>
                <summary style="cursor:pointer;font-weight:600">Reforma (IBS/CBS)</summary>
                <div class="nf-grade">
                    <div class="form-group"><label for="np-op-cind">Código indicador do local da operação (cIndOp)</label><input type="text" id="np-op-cind" maxlength="6" inputmode="numeric" value="${esc(op.reforma.cIndOp)}"></div>
                    <div class="form-group" id="np-op-cmunfgibs-grupo" style="display:none"><label for="np-op-cmunfgibs">Município do fato gerador do IBS/CBS (cMunFGIBS)</label><input type="text" id="np-op-cmunfgibs" maxlength="7" inputmode="numeric" value="${esc(op.reforma.cMunFGIBS)}"><span class="info-tag" style="font-size:12px">Com o município informado, o endereço do destinatário não sai no XML.</span></div>
                </div>
            </details>
            <h5 style="margin:10px 0 4px">Notas referenciadas <span style="font-weight:400;font-size:12px">(opcional na venda; obrigatória em complementar, ajuste, devolução, nota de crédito e nota de débito)</span></h5>
            <div id="np-op-nfref"></div>
            <button type="button" class="btn btn-outline btn-sm" id="np-op-nfref-add" onclick="NotaPedido.addNfref()">+ Adicionar nota referenciada</button>
            <details id="np-op-pag" style="margin-top:8px"><summary style="cursor:pointer;font-weight:600">Pagamento antecipado (opcional)</summary>
                <div class="info-tag" style="font-size:12px">Chaves de acesso das NF-e de antecipação: o sistema não procura nem liga notas sozinho.</div>
                <div id="np-op-pag-lista"></div>
                <button type="button" class="btn btn-outline btn-sm" id="np-op-pag-add" onclick="NotaPedido.addPag()">+ chave</button>
            </details>
        </details>`;
    }
    // as opções do indicador da IE só trazem o que a IE do destinatário permite
    function sincronizarIE(inicial) {
        const sel = document.getElementById('np-op-iedest');
        if (!sel) return;
        const ie = destinatarioDaTela().ie;
        const perm = exteriorLigado() ? ['9'] : NotaOperacaoCore.indIEDestPermitidos(ie);   // exterior: o nucleo exige 9
        const sig = perm.join(',');
        if (inicial === undefined && sel.dataset.perm === sig) return;
        const atual = inicial !== undefined ? inicial : sel.value;
        const itens = tabela_('ind_iedest').filter(i => perm.includes(i.codigo));
        const valor = perm.includes(atual) ? atual : exteriorLigado() ? '9' : NotaOperacaoCore.indIEDestPadrao(ie);
        sel.innerHTML = opcoes(itens.map(i => ({ v: i.codigo, l: rotulo(i) })), valor, perm.length ? '' : 'Escolha…');
        sel.dataset.perm = sig;
    }
    function mostrarIntermed() {
        const bloco = document.getElementById('np-op-intermed-bloco');
        if (!bloco) return;
        const com = NotaOperacaoCore.PRES_COM_INTERMED.includes(v('np-op-indpres'));
        bloco.style.display = com ? '' : 'none';
        const sim = com && v('np-op-intermed') === '1';
        ['np-op-intermed-dados', 'np-op-intermed-dados2'].forEach(i => { const e = document.getElementById(i); if (e) e.style.display = sim ? '' : 'none'; });
    }
    // notas referenciadas (em est.nfref): redesenhadas só quando a estrutura muda (adicionar, remover, trocar o tipo)
    function renderNfref() {
        const alvo = document.getElementById('np-op-nfref');
        if (!alvo) return;
        const foco = guardarFoco(alvo);
        alvo.innerHTML = est.nfref.map((r, i) => {
            const trava = i === 0 && !!est.origem;
            const pre = 'np-op-nfref-' + i + '-';
            const dis = trava ? ' disabled' : '';
            const campos = (CAMPOS_REF[r.tipo] || []).map(([k, rot, ctl]) => {
                const val = r[k] || '';
                let h;
                if (ctl === 'uf') h = `<select id="${pre}${k.toLowerCase()}"${dis}>${opcoes(tabela_('uf').map(u => ({ v: u.ibge, l: u.codigo })), val, 'Escolha…')}</select>`;
                else if (Array.isArray(ctl)) h = `<select id="${pre}${k.toLowerCase()}"${dis}>${opcoes(ctl.map(c => ({ v: c, l: c })), val, 'Escolha…')}</select>`;
                else h = `<input type="text" id="${pre}${k.toLowerCase()}" value="${esc(val)}"${k === 'cnpj' ? ' autocapitalize="characters" oninput="mascaraMaiuscula(this)"' : ''}${trava ? ' readonly' : ''}>`;
                return `<div class="form-group"><label for="${pre}${k.toLowerCase()}">${esc(rot)}</label>${h}</div>`;
            }).join('');
            return `<div class="np-nfref-linha" data-i="${i}" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px">
                <div class="nf-grade"><div class="form-group"><label for="${pre}tipo">Nota referenciada ${i + 1}</label>
                    <select id="${pre}tipo"${dis}>${opcoes(TIPOS_REF.map(([c, l]) => ({ v: c, l })), r.tipo, 'Escolha o tipo…')}</select></div>${campos}</div>
                ${trava ? '<div style="font-size:12px">Esta é a NF-e original; não pode ser removida.</div>' : `<button type="button" class="btn btn-outline btn-sm" id="${pre}rem" aria-label="Remover a nota referenciada ${i + 1}" onclick="NotaPedido.remNfref(${i})">Remover</button>`}
            </div>`;
        }).join('');
        devolverFoco(foco);
    }
    // pagamento antecipado da nota (est.pagAntecipado): redesenhado só quando a estrutura muda
    function renderPag() {
        const alvo = document.getElementById('np-op-pag-lista');
        if (!alvo) return;
        alvo.innerHTML = est.pagAntecipado.map((k, i) => `<div class="np-pag-linha" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px"><div class="form-group"><label for="np-op-pag-${i}">Chave de acesso da NF-e de antecipação ${i + 1}</label><input type="text" id="np-op-pag-${i}" value="${esc(k)}" autocomplete="off"></div>
            <button type="button" class="btn btn-outline btn-sm" id="np-op-pag-${i}-rem" aria-label="Remover a chave ${i + 1} do pagamento antecipado" onclick="NotaPedido.remPag(${i})">Remover</button></div>`).join('');
    }
    function addPag() {
        if (!est) return;
        est.pagAntecipado.push('');
        renderPag(); atualizar();
        const novo = document.getElementById('np-op-pag-' + (est.pagAntecipado.length - 1)); if (novo) novo.focus();
    }
    function remPag(i) {
        if (!est || est.pagAntecipado[i] === undefined) return;
        est.pagAntecipado.splice(i, 1);
        renderPag(); atualizar();
        const add = document.getElementById('np-op-pag-add'); if (add) add.focus();
    }
    // 4b: seção "Transporte e despesas". Os blocos são fixos; só as listas (veículo, reboques, volumes, lacres) e a tabela por item são redesenhadas.
    const campoTr = (id, rot, val, extra) => `<div class="form-group"><label for="${id}">${rot}</label><input type="text" id="${id}" value="${esc(val)}" autocomplete="off" ${extra || ''}></div>`;
    const DET = 'style="margin-top:8px"', SUM = 'style="cursor:pointer;font-weight:600"';
    function secaoTransporte(acao) {
        const t = est.transp;
        const desp = acao ? '' : `${campoTr('np-vfrete', 'Frete (R$)', t.vFrete, 'inputmode="decimal"')}${campoTr('np-vseg', 'Seguro (R$)', t.vSeg, 'inputmode="decimal"')}${campoTr('np-voutro', 'Outras despesas (R$)', t.vOutro, 'inputmode="decimal"')}
            <div class="form-group" style="grid-column:1/-1"><button type="button" class="btn btn-outline btn-sm" id="np-ver-itens" aria-expanded="false" aria-controls="np-itens-desp" onclick="NotaPedido.verItens()">Ver por item</button>
                <div id="np-soma-itens" role="status" style="font-size:12px;margin-top:4px"></div><div id="np-itens-desp" style="overflow-x:auto"></div></div>`;
        const tr = t.transporta, rt = t.retTransp;
        return `<h4 class="nf-sub">Transporte e despesas</h4><div class="nf-grade" id="np-transp">
            <div class="form-group"><label for="np-modfrete">Modalidade do frete</label><select id="np-modfrete">${opcoes(NfeXmlCore.MOD_FRETE, '9')}</select></div>${desp}
        </div>
        <details id="np-tr-transportadora" ${DET}><summary ${SUM}>Transportadora (opcional)</summary><div class="nf-grade" style="margin-top:6px">
            ${campoTr('np-tr-doc', 'CPF/CNPJ da transportadora', tr.doc, 'placeholder="CPF ou CNPJ" autocapitalize="characters" oninput="mascaraCnpjCpf(this)"')}${campoTr('np-tr-nome', 'Nome da transportadora', tr.xNome)}
            ${campoTr('np-tr-ie', 'Inscrição estadual', tr.IE)}${campoTr('np-tr-ender', 'Endereço', tr.xEnder)}${campoTr('np-tr-mun', 'Município', tr.xMun)}${campoTr('np-tr-uf', 'UF', tr.UF, 'maxlength="2" autocapitalize="characters"')}
        </div></details>
        <details id="np-tr-retencao" ${DET}><summary ${SUM}>Retenção de ICMS do transporte (opcional)</summary><div class="nf-grade" style="margin-top:6px">
            ${campoTr('np-rt-vserv', 'Valor do serviço (R$)', rt.vServ, 'inputmode="decimal"')}${campoTr('np-rt-vbc', 'Base de cálculo da retenção (R$)', rt.vBCRet, 'inputmode="decimal"')}
            ${campoTr('np-rt-picms', 'Alíquota da retenção (%)', rt.pICMSRet, 'inputmode="decimal"')}${campoTr('np-rt-vicms', 'ICMS retido (R$)', rt.vICMSRet, 'inputmode="decimal"')}
            ${campoTr('np-rt-cfop', 'CFOP do serviço', rt.CFOP, 'maxlength="4"')}${campoTr('np-rt-cmun', 'Município do fato gerador (código IBGE)', rt.cMunFG, 'maxlength="7"')}
        </div></details>
        <details id="np-tr-veiculo" ${DET}><summary ${SUM}>Veículo (opcional)</summary>
            <div class="form-group" style="margin-top:6px"><label for="np-tipo-veic">Meio de transporte</label><select id="np-tipo-veic"><option value="veiculo">Veículo (com reboques)</option><option value="vagao">Vagão</option><option value="balsa">Balsa</option></select></div>
            <div id="np-veic-corpo"></div>
        </details>
        <details id="np-tr-volumes" ${DET}><summary ${SUM}>Volumes (opcional)</summary>
            <div id="np-vol-lista"></div>
            <div style="margin-top:6px"><button type="button" class="btn btn-outline btn-sm" id="np-vol-add" onclick="NotaPedido.addVolume()">+ volume</button></div>
        </details>`;
    }
    function renderVeiculo() {
        const alvo = document.getElementById('np-veic-corpo');
        if (!alvo || !est) return;
        const t = est.transp;
        if (t.tipoVeic === 'vagao') { alvo.innerHTML = campoTr('np-vagao', 'Identificação do vagão', t.vagao); return; }
        if (t.tipoVeic === 'balsa') { alvo.innerHTML = campoTr('np-balsa', 'Identificação da balsa', t.balsa); return; }
        const trio = (pre, o, rot) => `<div class="nf-grade">${campoTr(pre + '-placa', 'Placa' + rot, o.placa, 'autocapitalize="characters" maxlength="8"')}${campoTr(pre + '-uf', 'UF da placa' + rot, o.UF, 'maxlength="2" autocapitalize="characters"')}${campoTr(pre + '-rntc', 'RNTC (ANTT)' + rot, o.RNTC)}</div>`;
        const mais = t.reboques.length < NotaTransporteCore.MAX_REBOQUES ? '<button type="button" class="btn btn-outline btn-sm" id="np-rb-add" onclick="NotaPedido.addReboque()">+ reboque</button>' : '';
        alvo.innerHTML = trio('np-vc', t.veiculo, '') + t.reboques.map((r, i) => `<div class="np-rb-linha" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px">${trio('np-rb-' + i, r, ' do reboque ' + (i + 1))}
            <button type="button" class="btn btn-outline btn-sm" id="np-rb-${i}-rem" aria-label="Remover o reboque ${i + 1}" onclick="NotaPedido.remReboque(${i})">Remover</button></div>`).join('')
            + `<div style="margin-top:6px">${mais}</div>`;
    }
    function renderVolumes() {
        const alvo = document.getElementById('np-vol-lista');
        if (!alvo || !est) return;
        alvo.innerHTML = est.transp.volumes.map((x, i) => `<div class="np-vol-linha" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px"><div class="nf-grade">
            ${campoTr('np-vol-' + i + '-qvol', 'Quantidade de volumes (' + (i + 1) + ')', x.qVol, 'inputmode="numeric"')}${campoTr('np-vol-' + i + '-esp', 'Espécie (' + (i + 1) + ')', x.esp)}
            ${campoTr('np-vol-' + i + '-marca', 'Marca (' + (i + 1) + ')', x.marca)}${campoTr('np-vol-' + i + '-nvol', 'Numeração (' + (i + 1) + ')', x.nVol)}
            ${campoTr('np-vol-' + i + '-pesol', 'Peso líquido em kg (' + (i + 1) + ')', x.pesoL, 'inputmode="decimal"')}${campoTr('np-vol-' + i + '-pesob', 'Peso bruto em kg (' + (i + 1) + ')', x.pesoB, 'inputmode="decimal"')}
            </div><div class="np-dica" id="np-vol-${i}-dica" style="font-size:11px;color:#6b6b6b">${MSG_DICA_PESO}</div>
            ${x.lacres.map((l, j) => `<div style="display:flex;gap:8px;align-items:flex-end">${campoTr('np-vol-' + i + '-lacre-' + j, 'Lacre ' + (j + 1) + ' do volume ' + (i + 1), l)}
                <button type="button" class="btn btn-outline btn-sm" id="np-vol-${i}-lacre-${j}-rem" aria-label="Remover o lacre ${j + 1} do volume ${i + 1}" onclick="NotaPedido.remLacre(${i}, ${j})" style="margin-bottom:12px">Remover</button></div>`).join('')}
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px"><button type="button" class="btn btn-outline btn-sm" id="np-vol-${i}-lacre-add" onclick="NotaPedido.addLacre(${i})">+ lacre</button>
                <button type="button" class="btn btn-outline btn-sm" id="np-vol-${i}-rem" aria-label="Remover o volume ${i + 1}" onclick="NotaPedido.remVolume(${i})">Remover</button></div></div>`).join('');
    }
    const foca = id => { const e = document.getElementById(id); if (e) e.focus(); };
    function addReboque() {
        if (!est || est.transp.reboques.length >= NotaTransporteCore.MAX_REBOQUES) return;
        est.transp.reboques.push({ placa: '', UF: '', RNTC: '' });
        renderVeiculo(); atualizar(); foca('np-rb-' + (est.transp.reboques.length - 1) + '-placa');
    }
    function remReboque(i) {
        if (!est || !est.transp.reboques[i]) return;
        est.transp.reboques.splice(i, 1);
        renderVeiculo(); atualizar(); foca('np-rb-add');
    }
    function addVolume() {
        if (!est || est.transp.volumes.length >= NotaTransporteCore.MAX_VOLUMES) return;
        est.transp.volumes.push({ qVol: '', esp: '', marca: '', nVol: '', pesoL: '', pesoB: '', lacres: [] });
        renderVolumes(); atualizar(); foca('np-vol-' + (est.transp.volumes.length - 1) + '-qvol');
    }
    function remVolume(i) {
        if (!est || !est.transp.volumes[i]) return;
        est.transp.volumes.splice(i, 1);
        renderVolumes(); atualizar(); foca('np-vol-add');
    }
    function addLacre(i) {
        const x = est && est.transp.volumes[i];
        if (!x || x.lacres.length >= NotaTransporteCore.MAX_LACRES) return;
        x.lacres.push('');
        renderVolumes(); atualizar(); foca('np-vol-' + i + '-lacre-' + (x.lacres.length - 1));
    }
    function remLacre(i, j) {
        const x = est && est.transp.volumes[i];
        if (!x || x.lacres[j] === undefined) return;
        x.lacres.splice(j, 1);
        renderVolumes(); atualizar(); foca('np-vol-' + i + '-lacre-add');
    }
    function verItens() {
        if (!est) return;
        est.transp.verItens = !est.transp.verItens;
        atualizar();
    }
    // editar um item grava em porItem (todos os itens daquele campo ficam fixos) e o cabeçalho vira a soma dos itens
    function editarItemDespesa(campo, pos, texto) {
        const t = est.transp, linhas = (montar(lerOperacao(), devolucaoAtual()).divisao || { linhas: [] }).linhas;
        if (pos >= linhas.length) return;
        const po = t.porItem[campo];
        linhas.forEach((l, j) => { if (po[j] === undefined) po[j] = fmtReais(Number(l[campo]) || 0); });
        po[pos] = texto;
        const d = DESP.find(x => x[0] === campo);
        t[d[1]] = fmtReais(linhas.reduce((s, l, j) => s + (NotaTransporteCore.centavos(po[j]) || 0), 0));
        const el = document.getElementById(d[2]); if (el) el.value = t[d[1]];
    }
    // soma dos itens e, se aberta, a tabela "por item" (valores digitados ficam como digitados; os demais vêm do rateio)
    function atualizarDespesas(m) {
        const soma = document.getElementById('np-soma-itens');
        if (!soma || !est) return;
        const d = m.despesas || { vFrete: 0, vSeg: 0, vOutro: 0 };
        soma.textContent = 'Soma dos itens: Frete ' + brl(d.vFrete) + ' · Seguro ' + brl(d.vSeg) + ' · Outras despesas ' + brl(d.vOutro);
        const bt = document.getElementById('np-ver-itens');
        if (bt) bt.setAttribute('aria-expanded', est.transp.verItens ? 'true' : 'false');
        const linhas = est.transp.verItens && m.divisao ? m.divisao.linhas : [];
        const cel = (campo, i, l) => { const x = est.transp.porItem[campo][i]; return `<td><input type="text" id="np-di-${campo}-${i}" value="${esc(x !== undefined ? x : fmtReais(Number(l[campo]) || 0))}" inputmode="decimal" autocomplete="off" aria-label="${campo === 'frete' ? 'Frete' : campo === 'seguro' ? 'Seguro' : 'Outras despesas'} do item ${i + 1} (R$)" style="width:90px"></td>`; };
        const html = linhas.length ? `<table class="np-tabela" id="np-itens-desp-tab" style="font-size:12px;border-collapse:collapse;margin-top:6px"><thead><tr><th>Item</th><th>Descrição</th><th>Valor</th><th>Frete (R$)</th><th>Seguro (R$)</th><th>Outras despesas (R$)</th></tr></thead><tbody>${linhas.map((l, i) => `<tr class="np-linha-desp"><td>${i + 1}</td><td>${esc(l.descricao)}</td><td>${brl(l.valor)}</td>${cel('frete', i, l)}${cel('seguro', i, l)}${cel('outros', i, l)}</tr>`).join('')}</tbody></table>` : '';
        const alvo = document.getElementById('np-itens-desp');
        if (alvo && html !== est.htmlItensDesp) { const foco = guardarFoco(alvo); alvo.innerHTML = html; est.htmlItensDesp = html; devolverFoco(foco); }
    }
    // placa em maiúscula (só ASCII) e sem hífen nem espaço, sem pular o cursor
    function limparPlaca(el) {
        const novo = el.value.replace(/[\s-]/g, '').replace(/[a-z]/g, c => c.toUpperCase());
        if (novo === el.value) return;
        const ini = el.selectionStart;
        const removidos = ini == null ? 0 : el.value.slice(0, ini).length - el.value.slice(0, ini).replace(/[\s-]/g, '').length;
        el.value = novo;
        if (ini != null && document.activeElement === el) el.setSelectionRange(ini - removidos, ini - removidos);
    }
    // um campo do transporte mudou: guarda no estado (true = era um campo do transporte)
    function guardarTransp(e) {
        const id = e.target.id || '', val = e.target.value, t = est.transp;
        let m = /^np-(vfrete|vseg|voutro)$/.exec(id);
        if (m) { const d = DESP.find(x => x[2] === id); t[d[1]] = val; t.porItem[d[0]] = {}; return true; }   // editar o cabeçalho redistribui e descarta as edições por item
        m = /^np-di-(frete|seguro|outros)-(\d+)$/.exec(id);
        if (m) { editarItemDespesa(m[1], Number(m[2]), val); return true; }
        m = /^np-tr-(doc|nome|ie|ender|mun|uf)$/.exec(id);
        if (m) { t.transporta[{ doc: 'doc', nome: 'xNome', ie: 'IE', ender: 'xEnder', mun: 'xMun', uf: 'UF' }[m[1]]] = val; return true; }
        m = /^np-rt-(vserv|vbc|picms|vicms|cfop|cmun)$/.exec(id);
        if (m) { t.retTransp[{ vserv: 'vServ', vbc: 'vBCRet', picms: 'pICMSRet', vicms: 'vICMSRet', cfop: 'CFOP', cmun: 'cMunFG' }[m[1]]] = val; return true; }
        if (id === 'np-tipo-veic') { t.tipoVeic = val; renderVeiculo(); return true; }
        if (id === 'np-vagao') { t.vagao = val; return true; }
        if (id === 'np-balsa') { t.balsa = val; return true; }
        m = /^np-vc-(placa|uf|rntc)$/.exec(id);
        if (m) { if (m[1] === 'placa') limparPlaca(e.target); t.veiculo[{ placa: 'placa', uf: 'UF', rntc: 'RNTC' }[m[1]]] = e.target.value; return true; }
        m = /^np-rb-(\d+)-(placa|uf|rntc)$/.exec(id);
        if (m) { const r = t.reboques[Number(m[1])]; if (r) { if (m[2] === 'placa') limparPlaca(e.target); r[{ placa: 'placa', uf: 'UF', rntc: 'RNTC' }[m[2]]] = e.target.value; } return true; }
        m = /^np-vol-(\d+)-(qvol|esp|marca|nvol|pesol|pesob)$/.exec(id);
        if (m) { const x = t.volumes[Number(m[1])]; if (x) x[{ qvol: 'qVol', esp: 'esp', marca: 'marca', nvol: 'nVol', pesol: 'pesoL', pesob: 'pesoB' }[m[2]]] = val; return true; }
        m = /^np-vol-(\d+)-lacre-(\d+)$/.exec(id);
        if (m) { const x = t.volumes[Number(m[1])]; if (x && x.lacres[Number(m[2])] !== undefined) x.lacres[Number(m[2])] = val; return true; }
        return false;
    }
    // formas de pagamento (est.pagLinhas): redesenhadas só quando a estrutura muda
    function linhaPagHtml(l, i, n) {
        const id = k => fpId(i, k);
        const rot = n > 1 ? ' ' + (i + 1) : '';
        const tem = [l.dPag, l.CNPJPag, l.UFPag].some(x => String(x).trim() !== '') || NotaPagamentoCore.temCard(l);
        const selT = (k, nome, atual, rotuloNao) => `<select id="${id(k)}"><option value="">${rotuloNao}</option>${tabela_(nome).map(it => '<option value="' + esc(it.codigo) + '"' + (it.codigo === atual ? ' selected' : '') + '>' + esc(rotulo(it)) + '</option>').join('')}</select>`;
        const inp = (k, rot2, val, extra) => `<div class="form-group"><label for="${id(k)}">${rot2}</label><input type="text" id="${id(k)}" value="${esc(val)}" autocomplete="off" ${extra || ''}></div>`;
        const c = l.card;
        return `<div class="np-fp-linha" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px">
            <div class="nf-grade">
                <div class="form-group"><label for="${id('tpag')}">Forma de pagamento${rot}</label><select id="${id('tpag')}">${opcoes(NfeXmlCore.TPAG, l.tPag, 'Escolha…')}</select></div>
                <div class="form-group" id="${i === 0 ? 'np-xpag-grupo' : 'np-fp-' + i + '-xpag-grupo'}" style="display:${l.tPag === '99' ? '' : 'none'}"><label for="${id('xpag')}">Descreva o meio de pagamento (Outros)</label><input type="text" id="${id('xpag')}" maxlength="60" value="${esc(l.xPag)}"></div>
                <div class="form-group"><label for="${id('vpag')}">Valor (R$)</label><input type="text" id="${id('vpag')}" inputmode="decimal" autocomplete="off" value="${esc(l.vPag)}">${n === 1 ? '<span class="info-tag" style="font-size:12px">em branco vale o total da nota</span>' : ''}</div>
                <div class="form-group"><label for="${id('indpag')}">Prazo</label><select id="${id('indpag')}"><option value="0"${l.indPag === '0' ? ' selected' : ''}>Pagamento à vista</option><option value="1"${l.indPag === '1' ? ' selected' : ''}>Pagamento a prazo</option></select></div>
            </div>
            <details id="np-fp-${i}-mais" style="margin-top:4px"${tem || l.aberto ? ' open' : ''}><summary style="cursor:pointer">Mais detalhes (opcional)</summary>
                <div class="nf-grade" style="margin-top:4px">
                    <div class="form-group"><label for="${id('dpag')}">Data do pagamento</label><input type="date" id="${id('dpag')}" value="${esc(l.dPag)}"></div>
                    ${inp('cnpjpag', 'CNPJ de quem pagou', l.CNPJPag, 'autocapitalize="characters" oninput="mascaraMaiuscula(this)"')}${inp('ufpag', 'UF de quem pagou', l.UFPag, 'maxlength="2"')}
                </div>
                <div class="nf-grade" id="np-fp-${i}-cartao" style="margin-top:4px;display:${NotaPagamentoCore.CARTAO_TPAG.includes(l.tPag) || NotaPagamentoCore.temCard(l) ? '' : 'none'}">
                    <div class="form-group"><label for="${id('tpintegra')}">Integração do cartão</label>${selT('tpintegra', 'tp_integra', c.tpIntegra, 'Não informar')}</div>
                    ${inp('cnpjcard', 'CNPJ da credenciadora', c.CNPJ, 'autocapitalize="characters" oninput="mascaraMaiuscula(this)"')}
                    <div class="form-group"><label for="${id('tband')}">Bandeira</label>${selT('tband', 'tband', c.tBand, 'Não informar')}</div>
                    ${inp('caut', 'Autorização', c.cAut)}${inp('cnpjreceb', 'CNPJ do recebedor', c.CNPJReceb, 'autocapitalize="characters" oninput="mascaraMaiuscula(this)"')}${inp('idterm', 'Terminal', c.idTermPag)}
                </div>
            </details>
            ${n > 1 ? `<button type="button" class="btn btn-outline btn-sm" id="np-fp-${i}-rem" aria-label="Remover a forma de pagamento ${i + 1}" onclick="NotaPedido.remForma(${i})">Remover</button>` : ''}
        </div>`;
    }
    function renderFormas() {
        const alvo = document.getElementById('np-pag-lista');
        if (!alvo || !est) return;
        alvo.innerHTML = est.pagLinhas.map((l, i) => linhaPagHtml(l, i, est.pagLinhas.length)).join('');
    }
    function addForma() {
        if (!est || est.pagLinhas.length >= NotaPagamentoCore.MAX_LINHAS) return;
        est.pagLinhas.push(novaLinhaPag());
        renderFormas(); atualizar();
        const novo = document.getElementById(fpId(est.pagLinhas.length - 1, 'tpag')); if (novo) novo.focus();
    }
    function remForma(i) {
        if (!est || est.pagLinhas.length < 2 || !est.pagLinhas[i]) return;
        est.pagLinhas.splice(i, 1);
        renderFormas(); atualizar();
        const add = document.getElementById('np-fp-add'); if (add) add.focus();
    }
    // cobrança (est.cobranca): a lista de duplicatas é redesenhada só quando a estrutura muda
    function renderDups() {
        const alvo = document.getElementById('np-cobr-dup-lista');
        if (!alvo || !est) return;
        alvo.innerHTML = est.cobranca.dup.map((d, i) => `<div class="np-dup-linha" style="border-top:1px dashed #ccc;padding-top:6px;margin-top:6px"><div class="nf-grade">
            <div class="form-group"><label for="np-cobr-dup-${i}-ndup">Duplicata ${i + 1}: número</label><input type="text" id="np-cobr-dup-${i}-ndup" maxlength="60" value="${esc(d.nDup)}" autocomplete="off"></div>
            <div class="form-group"><label for="np-cobr-dup-${i}-dvenc">Vencimento</label><input type="date" id="np-cobr-dup-${i}-dvenc" value="${esc(d.dVenc)}"></div>
            <div class="form-group"><label for="np-cobr-dup-${i}-vdup">Valor (R$)</label><input type="text" id="np-cobr-dup-${i}-vdup" inputmode="decimal" autocomplete="off" value="${esc(d.vDup)}"></div></div>
            <button type="button" class="btn btn-outline btn-sm" id="np-cobr-dup-${i}-rem" aria-label="Remover a duplicata ${i + 1}" onclick="NotaPedido.remDup(${i})">Remover</button></div>`).join('');
    }
    const COBR_FAT = { nfat: 'nFat', vorig: 'vOrig', vdesc: 'vDesc', vliq: 'vLiq' };
    function addDup() {
        if (!est) return;
        const nDup = String(est.cobranca.dup.length + 1).padStart(3, '0');
        est.cobranca.dup.push({ nDup, dVenc: '', vDup: '', auto: nDup });
        renderDups(); atualizar();
        const novo = document.getElementById('np-cobr-dup-' + (est.cobranca.dup.length - 1) + '-dvenc'); if (novo) novo.focus();
    }
    function remDup(i) {
        if (!est || !est.cobranca.dup[i]) return;
        est.cobranca.dup.splice(i, 1);
        renderDups(); atualizar();
        const add = document.getElementById('np-cobr-add'); if (add) add.focus();
    }
    async function trazerParcelas() {
        if (!est) return;
        const aviso = document.getElementById('np-cobr-aviso');
        const r = NotaCobrancaCore.dosFinanceiro(db.contas_receber, est.pedidoId);
        if (!r.qtd) { if (aviso) aviso.textContent = r.aviso; return; }
        if (!NotaCobrancaCore.vazia(cobrancaDaTela()) && !await showConfirm('Substituir a fatura e as duplicatas pelas parcelas em aberto do Financeiro?', '❓', 'Substituir', 'Cancelar')) return;
        if (!est) return;
        est.cobranca = { fat: Object.assign({}, r.cobranca.fat), dup: r.cobranca.dup.map(d => ({ nDup: d.nDup, dVenc: d.dVenc, vDup: d.vDup, auto: '' })) };
        Object.keys(COBR_FAT).forEach(k => { const e = document.getElementById('np-cobr-' + k); if (e) e.value = est.cobranca.fat[COBR_FAT[k]]; });
        if (aviso) aviso.textContent = '';
        renderDups(); atualizar();
    }
    function addNfref() { if (!est) return; est.nfref.push({ tipo: 'refNFe', chave: '' }); renderNfref(); atualizar(); }
    function remNfref(i) {
        if (!est || (i === 0 && est.origem) || !est.nfref[i]) return;
        est.nfref.splice(i, 1); renderNfref(); atualizar();
        const add = document.getElementById('np-op-nfref-add'); if (add) add.focus();   // a lista foi reindexada: o foco guardado cairia no Remover da nota seguinte
    }

    // um campo da tela mudou: guarda no estado o que a tabela redesenhada precisa lembrar
    function guardarCampo(e) {
        const id = e.target.id || '';
        if (guardarTransp(e)) return false;
        let m = /^np-cfop-(\d+)$/.exec(id);
        if (m) { const ch = est.chaves && est.chaves[Number(m[1])]; if (ch !== undefined) est.cfops[ch] = e.target.value; return false; }
        m = /^np-exp-(\d+)-(\d+)-(ndraw|nre|chnfe|qexport)$/.exec(id);
        if (m) {
            const ch = est.chaves && est.chaves[Number(m[1])];
            const r = ch !== undefined && est.detExport[ch] && est.detExport[ch][Number(m[2])];
            if (r) r[{ ndraw: 'nDraw', nre: 'nRE', chnfe: 'chNFe', qexport: 'qExport' }[m[3]]] = e.target.value;
            return false;
        }
        m = /^np-ibs-(\d+)-(est|tr|aj|zfm)-(comp|vibs|vcbs|dperda|v)$/.exec(id);
        if (m) {
            const ch = est.chaves && est.chaves[Number(m[1])];
            const gr = IBS_GRUPOS.find(x => x.p === m[2]);
            const cp = gr && gr.c.find(x => x[0] === m[3]);
            if (ch !== undefined && cp) {
                const reg = est.ibsItem[ch] || (est.ibsItem[ch] = {});
                (reg[gr.g] && typeof reg[gr.g] === 'object' ? reg[gr.g] : (reg[gr.g] = {}))[cp[1]] = e.target.value;
            }
            return false;
        }
        m = /^np-ibs-(\d+)-(duf|dmun|dcbs|red|zfmcbs|sn)-(p|v|vibs|vcbs|tp|proc|pibs|pcbs)$/.exec(id) || /^np-ibs-(\d+)-(bem|trans)$/.exec(id);
        if (m) {
            const ch = est.chaves && est.chaves[Number(m[1])];
            const alvo = IBS_OUTROS[id.replace(/^np-ibs-\d+-/, '')];
            if (ch !== undefined && alvo) {
                const reg = est.ibsItem[ch] || (est.ibsItem[ch] = {});
                const grp = reg[alvo[0]] && typeof reg[alvo[0]] === 'object' ? reg[alvo[0]] : (reg[alvo[0]] = {});
                grp[alvo[1]] = e.target.type === 'checkbox' ? (e.target.checked ? '1' : '') : e.target.value;
            }
            return false;
        }
        m = /^np-is-(\d+)-(vbc|pis|adrem|utrib|qtrib|vis)$/.exec(id);
        if (m) {
            const ch = est.chaves && est.chaves[Number(m[1])];
            const cp = IS_CAMPOS.find(x => x[0] === m[2]);
            if (ch !== undefined && cp) (est.isItem[ch] && typeof est.isItem[ch] === 'object' ? est.isItem[ch] : (est.isItem[ch] = {}))[cp[1]] = e.target.value;
            return false;
        }
        m = /^np-fp-(\d+)-([a-z]+)$/.exec(id);
        let k = null, li = null;
        if (m && FP_CAMPOS[m[2]]) { k = m[2]; li = Number(m[1]); }
        else { k = Object.keys(FP_LEG).find(x => FP_LEG[x] === id) || null; if (k) li = 0; }
        if (k) {
            const l = est.pagLinhas[li], p = FP_CAMPOS[k];
            if (l) { if (p.length === 2) l[p[0]][p[1]] = e.target.value; else l[p[0]] = e.target.value; }
            return false;
        }
        if (id === 'np-troco') { est.troco = e.target.value; return false; }
        m = /^np-cobr-(nfat|vorig|vdesc|vliq)$/.exec(id);
        if (m) { est.cobranca.fat[COBR_FAT[m[1]]] = e.target.value; return false; }
        m = /^np-cobr-dup-(\d+)-(ndup|dvenc|vdup)$/.exec(id);
        if (m) { const d = est.cobranca.dup[Number(m[1])]; if (d) d[{ ndup: 'nDup', dvenc: 'dVenc', vdup: 'vDup' }[m[2]]] = e.target.value; return false; }
        m = /^np-op-pag-(\d+)$/.exec(id);
        if (m) { if (est.pagAntecipado[Number(m[1])] !== undefined) est.pagAntecipado[Number(m[1])] = e.target.value; return false; }
        m = /^np-ref-(\d+)-perda$/.exec(id);
        if (m) { const ch = est.chaves && est.chaves[Number(m[1])]; if (ch !== undefined) est.refItem[ch] = { indRefPerda: e.target.value }; return false; }
        m = /^np-pag-(\d+)-(\d+)$/.exec(id);
        if (m) { const ch = est.chaves && est.chaves[Number(m[1])]; if (ch !== undefined && est.pagItem[ch] && est.pagItem[ch][Number(m[2])] !== undefined) est.pagItem[ch][Number(m[2])] = e.target.value; return false; }
        m = /^np-dev-(sel|qtd|valor|ipi|p)-(\d+)$/.exec(id);
        if (m) {
            const ch = est.chaves && est.chaves[Number(m[2])];
            if (ch === undefined) return false;
            const d = est.dev[ch] || (est.dev[ch] = { sel: false, qtd: '', valor: '', ipi: '', p: '' });
            if (m[1] === 'sel') d.sel = e.target.checked;
            else { d[m[1]] = e.target.value; if (e.target.value !== '') d.sel = true; }
            return false;
        }
        m = /^np-op-nfref-(\d+)-(.+)$/.exec(id);
        if (m) {
            const r = est.nfref[Number(m[1])];
            if (!r) return false;
            if (m[2] === 'tipo') { est.nfref[Number(m[1])] = { tipo: e.target.value }; renderNfref(); return false; }
            const k = (CAMPOS_REF[r.tipo] || []).map(c => c[0]).find(c => c.toLowerCase() === m[2]);
            if (k) r[k] = e.target.value;
            return false;
        }
        if (id === 'np-op-indpres' || id === 'np-op-intermed') mostrarIntermed();
        if (id === 'np-d-ie') sincronizarIE();
        if (id === 'np-d-exterior') aplicarExterior(e.target.checked, true);
        return false;
    }

    async function abrir(pedidoId, opcoesAbrir) {
        if (typeof _nfPodeVer === 'function' && !_nfPodeVer()) return;
        if (!pedidoDe(pedidoId)) return;
        try { await carregarTabelas(); } catch (e) { /* a conferencia mostra o aviso da tabela */ }
        const ped = pedidoDe(pedidoId);
        if (!ped) return;
        const emp = getEmpresa();
        const acao = opcoesAbrir && ACOES[opcoesAbrir.acao] ? opcoesAbrir.acao : '';
        let op0 = NotaOperacaoCore.padrao(emp);
        let tom = FiscalCore.dadosNotaDoPedido({ pedido: ped, cliente: clienteDe(ped), empresa: emp, tipo: 'nfe' }).tomador;
        let ie0 = '';
        est = { pedidoId: ped.id, acao: '', fin: '1', escopo: 'venda', origem: null, original: null, nfref: [], cfops: {}, detExport: {}, ibsItem: {}, isItem: {}, isAberto: {}, expAberto: {}, outrosAberto: {}, dev: {}, chaves: [], pagAntecipado: [], refItem: {}, pagItem: {}, pagAberto: {}, pagLinhas: [novaLinhaPag()], troco: '', cobranca: { fat: { nFat: '', vOrig: '', vDesc: '', vLiq: '' }, dup: [] }, transp: novoTransp(), htmlItensDesp: '', avisos: [] };
        if (acao) {
            const orig = NfeEnvioCore.tentativas(ped).find(t => t.id === opcoesAbrir.tentativaId);
            if (!orig || orig.status !== 'autorizada' || NfeEnvioCore.escopoDe(orig) !== 'venda') { showAlert('Esta ação só vale para uma NF-e de venda autorizada do pedido.', '⚠️'); est = null; return; }
            const original = { xml_nfe: orig.xml_nfe, tentativa: orig };
            const fin = ACOES[acao].fin;
            const d0 = NotaPedidoCore.devolucao({ pedido: ped, empresa: emp, original, tentativas: NfeEnvioCore.tentativas(ped), selecao: {}, finNFe: fin });
            if (!d0.destinatario) { showAlert(d0.erros[0] || 'Não foi possível ler a NF-e original.', '⚠️'); est = null; return; }
            op0 = NotaOperacaoCore.padraoDeOrigem(emp, fin, { chave: orig.id, ide: d0.ide, dest: d0.destinatario, tentativa_id: orig.id });
            tom = d0.destinatario;
            ie0 = d0.destinatario.ie;
            Object.assign(est, { acao, fin, escopo: fin + ':' + orig.id, origem: op0.origem, original });
        }
        est.brUf = String(tom.uf || '').toUpperCase(); est.brIbge = '';   // o que o usuario ve ao desligar o modo exterior (UF do cadastro; o IBGE vem do CEP)
        est.nfref = op0.nfref.map(r => Object.assign({}, r));
        const div = NotaPedidoCore.dividir(ped, emp.produtos_fiscais);
        const temProd = div.linhas.length > 0;
        const temServ = div.servico.bruto > 0 && !acao;
        const ro = acao ? 'readonly' : '';
        const UFX = NotaOperacaoCore.UF_EXTERIOR;
        const pais0 = acao ? op0.exterior.cPais : tom.pais || '', idEst0 = acao ? op0.exterior.idEstrangeiro : tom.id_estrangeiro || '';
        const exterior0 = acao ? String(tom.uf || '').toUpperCase() === UFX : !!pais0 && pais0 !== NotaOperacaoCore.PAIS_BRASIL;
        const titulo = acao ? `${esc(ACOES[acao].nome)} da NF-e nº ${esc(est.original.tentativa.numero)} — Pedido #${esc(formatPedidoId(ped.id))}` : `Emitir nota fiscal — Pedido #${esc(formatPedidoId(ped.id))}`;
        _nfJanela(ID, titulo, `
            ${acao ? '' : `<h4 class="nf-sub">Divisão do pedido</h4><div id="np-resumo">${resumo(div)}</div>`}
            <h4 class="nf-sub">NF-e (produtos)</h4>
            ${temProd ? blocoOperacao(op0, acao) : ''}
            ${temProd ? `<div class="nf-grade" id="np-dest">
                <div class="form-group" style="grid-column:1/-1"><label for="np-d-exterior" style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="np-d-exterior" style="width:auto" ${exterior0 ? 'checked' : ''} ${acao ? 'disabled' : ''}> Destinatário no exterior</label></div>
                <div class="form-group" id="np-d-pais-grupo"><label for="np-d-pais">País</label>${selTab('np-d-pais', 'paises', exterior0 ? pais0 : '', { vazio: 'Escolha o país…', desabilitado: !!acao })}</div>
                <div class="form-group" id="np-d-idestrangeiro-grupo"><label for="np-d-idestrangeiro">Documento no exterior (opcional)</label><input type="text" id="np-d-idestrangeiro" maxlength="20" value="${esc(exterior0 ? idEst0 : '')}" ${ro}></div>
                ${campo('nome', 'Nome', tom.nome, ro)}${campo('doc', 'CPF/CNPJ', tom.doc, 'autocapitalize="characters" oninput="mascaraMaiuscula(this)" ' + ro)}${campo('ie', 'Inscrição estadual (opcional)', ie0, ro)}
                ${campo('cep', 'CEP', tom.cep, 'inputmode="numeric" maxlength="9" ' + ro)}${campo('rua', 'Rua', tom.rua, ro)}${campo('numero', 'Número', tom.numero, ro)}
                ${campo('complemento', 'Complemento', tom.complemento, ro)}${campo('bairro', 'Bairro', tom.bairro, ro)}${campo('cidade', 'Cidade', tom.cidade, ro)}
                ${acao ? campo('uf', 'UF', tom.uf, ro) : '<div class="form-group" id="np-d-uf-sel"></div><div class="form-group" id="np-d-mun-sel"></div>'}${campo('ibge', 'Código IBGE da cidade ' + (acao ? '' : '<span class="info-tag">vem do CEP</span>'), acao ? tom.ibge : '', 'inputmode="numeric" maxlength="7" ' + ro)}
            </div>` : ''}
            ${temProd ? `<h4 class="nf-sub">Forma de pagamento</h4><div class="nf-grade" id="np-pag">
                <div id="np-pag-lista" style="grid-column:1/-1"></div>
                <div class="form-group" style="grid-column:1/-1"><button type="button" class="btn btn-outline btn-sm" id="np-fp-add" onclick="NotaPedido.addForma()">+ forma de pagamento</button></div>
                <div class="form-group"><label for="np-troco">Troco (opcional)</label><input type="text" id="np-troco" inputmode="decimal" autocomplete="off"></div>
            </div>
            <details id="np-cobr" style="margin-top:8px"><summary style="cursor:pointer;font-weight:600">Cobrança (fatura e duplicatas) (opcional)</summary>
                <div class="nf-grade" style="margin-top:6px">
                    <div class="form-group"><label for="np-cobr-nfat">Número da fatura</label><input type="text" id="np-cobr-nfat" maxlength="60" autocomplete="off"></div>
                    <div class="form-group"><label for="np-cobr-vorig">Valor original (R$)</label><input type="text" id="np-cobr-vorig" inputmode="decimal" autocomplete="off"></div>
                    <div class="form-group"><label for="np-cobr-vdesc">Desconto (R$) (opcional)</label><input type="text" id="np-cobr-vdesc" inputmode="decimal" autocomplete="off"></div>
                    <div class="form-group"><label for="np-cobr-vliq">Valor líquido (R$)</label><input type="text" id="np-cobr-vliq" inputmode="decimal" autocomplete="off"></div>
                </div>
                <div id="np-cobr-dup-lista"></div>
                <div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap">
                    <button type="button" class="btn btn-outline btn-sm" id="np-cobr-add" onclick="NotaPedido.addDup()">+ duplicata</button>
                    <button type="button" class="btn btn-outline btn-sm" id="np-cobr-trazer" onclick="NotaPedido.trazerParcelas()">Trazer as parcelas do Financeiro</button>
                </div>
                <div id="np-cobr-aviso" role="status" style="font-size:13px;margin-top:6px"></div>
            </details>${secaoTransporte(acao)}` : ''}
            <div id="np-nfe-corpo"></div>
            <div id="np-faixa-contingencia" role="status" style="display:none;margin-top:8px;padding:6px 10px;border-radius:6px;background:#fff3cd;color:#7a5200;font-weight:700;font-size:13px"></div>
            <div class="nf-rodape" style="margin-top:8px">
                <button type="button" class="btn btn-success" id="np-enviar-nfe" onclick="NotaPedido.enviar()" disabled>Enviar NF-e à SEFAZ</button>
                <span id="np-aviso-envio" style="font-size:13px"></span>
            </div>
            <div id="np-nfe-resultado" role="status" aria-live="polite"></div>
            ${acao ? '' : `<h4 class="nf-sub">NFS-e (serviço)</h4>
            ${temServ ? `<div class="ne-linha"><span class="ne-k">Valor do serviço</span><span class="ne-v" id="np-valor-servico">${brl(div.servico.valor)}</span></div>
                <button type="button" class="btn btn-primary" id="np-abrir-nfse" onclick="NotaPedido.abrirNfse()">Abrir emissão da NFS-e</button>`
                : `<p id="np-sem-servico">${esc(MSG_SEM_SERVICO)}</p>`}`}
            <div class="nf-rodape"><button type="button" class="btn btn-outline" onclick="_nfFechar('${ID}')">Fechar</button></div>`, 1100);
        const o = document.getElementById(ID);
        const aoMudar = e => {
            guardarCampo(e);
            if (!acao) {
                if (e.type === 'input' && e.target.id === 'np-d-cep') { const ib = document.getElementById('np-d-ibge'); if (ib) ib.value = ''; montarMunicipio(); buscarIbge(); }
                else if (e.type === 'input' && e.target.id === 'np-d-cidade') montarMunicipio();
                else if (e.type === 'change' && e.target.id === 'np-d-uf') { const ib = document.getElementById('np-d-ibge'); if (ib) ib.value = ''; montarMunicipio(); }
                else if (e.type === 'change' && e.target.id === 'np-d-mun') municipioEscolhido(e.target);
            }
            atualizar();
        };
        o.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.chave !== undefined && /^np-exp-/.test(d.id || '')) est.expAberto[d.dataset.chave] = d.open; }, true);
        o.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.chave !== undefined && /^np-ibs-\d+-outros$/.test(d.id || '')) { const n = NotaIbsItemCore.normalizar(est.ibsItem[d.dataset.chave] || {}); est.outrosAberto[d.dataset.chave] = d.open && !GRUPOS_OUTROS.some(g => NotaIbsItemCore.grupoPreenchido(n, g)); } }, true);   // so guarda a abertura feita pelo usuario; a abertura por haver dados nao fica gravada
        o.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.chave !== undefined && /^np-is-\d+$/.test(d.id || '')) est.isAberto[d.dataset.chave] = d.open && NotaIsItemCore.vazio(NotaIsItemCore.normalizar(est.isItem[d.dataset.chave])); }, true);   // só guarda a abertura feita pelo usuário
        o.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.chave !== undefined && /^np-pag-\d+$/.test(d.id || '')) { const tem = (est.pagItem[d.dataset.chave] || []).some(k => String(k).trim() !== ''); est.pagAberto[d.dataset.chave] = d.open && !tem; } }, true);   // só guarda a abertura feita pelo usuário
        o.addEventListener('toggle', e => { const d = e.target; const mm = d && /^np-fp-(\d+)-mais$/.exec(d.id || ''); if (mm && est && est.pagLinhas[Number(mm[1])]) est.pagLinhas[Number(mm[1])].aberto = d.open; }, true);
        o.addEventListener('input', aoMudar);
        o.addEventListener('change', aoMudar);
        if (temProd) {
            if (!acao && typeof SeletorFiscal !== 'undefined') SeletorFiscal.montar(document.getElementById('np-d-uf-sel'), { id: 'np-d-uf', tabela: 'uf', rotulo: 'UF', valor: String(tom.uf || '').toUpperCase(), vazio: 'Digite a sigla ou o nome' });
            if (!acao) montarMunicipio();
            aplicarExterior(exterior0, false);
            sincronizarIE(op0.indIEDest);
            mostrarIntermed();
            renderNfref();
            renderPag();
            renderFormas();
            renderDups();
            renderVeiculo();
            renderVolumes();
        }
        atualizar();
        if (NfeEnvioCore.tentativas(ped).some(t => NfeEnvioCore.escopoDe(t) === est.escopo)) mostrarSituacaoDoPedido(ped);
        if (temProd && !acao) buscarIbge();
    }

    // liga/desliga o modo exterior: mostra pais e documento, esconde CPF/CNPJ, IE e CEP e trava UF "EX" e IBGE 9999999.
    // Desligar (pela caixa) limpa pais e documento do exterior e devolve os campos do Brasil como o usuario os deixou.
    function aplicarExterior(ligado, porClique) {
        const ver = (id, sim) => { const e = document.getElementById(id); const g = e && (e.closest('.form-group') || e); if (g) g.style.display = sim ? '' : 'none'; };
        const ib = document.getElementById('np-d-ibge');
        ['np-d-pais-grupo', 'np-d-idestrangeiro-grupo'].forEach(i => { const g = document.getElementById(i); if (g) g.style.display = ligado ? '' : 'none'; });
        ['np-d-doc', 'np-d-ie', 'np-d-cep'].forEach(i => ver(i, !ligado));
        if (est.acao) { if (ib) ib.readOnly = true; return; }
        const selUf = document.getElementById('np-d-uf-sel'), selMun = document.getElementById('np-d-mun-sel');
        if (ligado) {
            const ufAtual = document.getElementById('np-d-uf');
            if (porClique && !(ufAtual && ufAtual.readOnly)) { est.brUf = v('np-d-uf'); est.brIbge = v('np-d-ibge'); }   // o evento input e o change chegam os dois: guarda so na primeira vez
            if (selUf) selUf.innerHTML = '<label for="np-d-uf">UF</label><input type="text" id="np-d-uf" value="' + esc(NotaOperacaoCore.UF_EXTERIOR) + '" readonly>';
            if (selMun) selMun.style.display = 'none';
            if (ib) { ib.value = NotaOperacaoCore.MUN_EXTERIOR; ib.readOnly = true; }
        } else if (porClique || !est.brUf) {
            if (porClique) { const p = document.getElementById('np-d-pais'), d = document.getElementById('np-d-idestrangeiro'); if (p) p.value = ''; if (d) d.value = ''; }
            if (selUf && typeof SeletorFiscal !== 'undefined') SeletorFiscal.montar(selUf, { id: 'np-d-uf', tabela: 'uf', rotulo: 'UF', valor: String(est.brUf || '').toUpperCase(), vazio: 'Digite a sigla ou o nome' });
            if (selMun) selMun.style.display = '';
            if (ib) { ib.readOnly = false; ib.value = est.brIbge || ''; }
            montarMunicipio();
            if (!ib || !ib.value) buscarIbge();
        }
        sincronizarIE();
    }

    // Seletor de municipio (tabela do IBGE) filtrado pela UF escolhida; escolher preenche a cidade e o codigo IBGE.
    function montarMunicipio() {
        const alvo = document.getElementById('np-d-mun-sel');
        if (!alvo || typeof SeletorFiscal === 'undefined') return;
        const uf = v('np-d-uf').toUpperCase();
        SeletorFiscal.montar(alvo, { id: 'np-d-mun', tabela: 'municipios', rotulo: 'Buscar município', valor: v('np-d-ibge'),
            filtro: m => m.uf === uf, vazio: uf ? 'Digite o nome do município' : 'Escolha a UF primeiro' });
    }
    function municipioEscolhido(hidden) {
        const it = hidden.value ? TabelasFiscaisCore.obter('municipios', hidden.value) : null;
        if (!it) return;
        const cid = document.getElementById('np-d-cidade'), ib = document.getElementById('np-d-ibge');
        if (cid) cid.value = it.descricao;
        if (ib) ib.value = it.codigo;
    }

    function buscarIbge() {
        const cep = soDig(v('np-d-cep'));
        if (cep.length !== 8 || typeof NfseEmissao === 'undefined') return;
        NfseEmissao.ibgeDoCep(cep).then(ib => {
            const el = document.getElementById('np-d-ibge');
            if (el && ib && !el.value && soDig(v('np-d-cep')) === cep) { el.value = ib; montarMunicipio(); atualizar(); }
        });
    }

    function abrirNfse() {
        const id = est && est.pedidoId;
        if (id == null) return;
        _nfFechar(ID);
        NfseEmissao.abrir(id);
    }

    return { abrir, atualizar, abrirNfse, enviar, addNfref, remNfref, addExp, remExp, addPag, remPag, addForma, remForma, addDup, remDup, trazerParcelas, addPagItem, remPagItem, addReboque, remReboque, addVolume, remVolume, addLacre, remLacre, verItens, contingenciaDaEmpresa, contingenciaPrevia };
})();

// ---------- Envio da NF-e a SEFAZ (homologacao) ----------
// Sem duplicidade, como a NFS-e: a tentativa (ped.nfe_tentativas) e o proximo numero (sc_empresa.nfe.proximo_numero) sao gravados ANTES de falar
// com o servidor local; resposta desconhecida/pendente => a proxima vez consulta a chave antes de qualquer reenvio. Regras: NfeEnvioCore.
// Toda NF-e autorizada vira um registro em db.notas_fiscais (tipo 'nfe', com o nfeProc). Aparece na janela "Notas fiscais" do pedido (bloco NF-e).
const NfeEnvio = (() => {
    const ORIGEM = 'sctech_nfe';
    const VERSAO = '1.0.0';   // = package.json; vai em verProc ("SCTech 1.0.0")
    const AMBIENTE = 'homologacao';
    const MSG_PRODUCAO = 'A emissão em produção é liberada depois do teste em homologação.';
    const MSG_PEDIDO_MUDOU = 'O pedido mudou em outra janela. Atualize a tela.';
    const MSG_OUTRA_JANELA = 'Outra janela já está emitindo/emitiu a NF-e deste pedido. Atualize a tela.';
    const MSG_CONSULTAR_ANTES = 'Há uma NF-e deste pedido que ainda precisa ser conferida na SEFAZ. Clique em Enviar NF-e à SEFAZ de novo: ela é consultada antes de qualquer envio.';
    const MSG_SUGERE_CONTINGENCIA = 'Se a SEFAZ do estado estiver fora do ar, você pode entrar em contingência na Configuração Fiscal.';
    const MSG_XML_INDISPONIVEL = 'XML ainda não disponível. Tente de novo em instantes.';
    const ID_DET = 'nfe-det', ID_RES = 'nfe-resolver';
    const esc = s => (typeof _nfEsc === 'function' ? _nfEsc(s) : escapeHtml(String(s == null ? '' : s)));
    const ROT = {
        autorizada: ['Autorizada', 'fin-badge-green'], pendente: ['Pendente', 'fin-badge-blue'], rejeitada: ['Rejeitada', 'fin-badge-red'],
        nao_enviada: ['Não enviada', 'fin-badge-gray'], conflito: ['Conflito', 'fin-badge-red'], resolvida_manual: ['Resolvida manualmente', 'fin-badge-gray'],
        denegada: ['Denegada', 'fin-badge-red'], cancelada: ['Cancelada', 'fin-badge-red']
    };
    const statusDe = t => (t.status === 'enviando' || t.status === 'desconhecido') ? 'pendente' : t.status;
    let emVoo = false;           // uma operacao com a SEFAZ por vez nesta aba (clique duplo)
    let ultimoAviso = null;      // { tipo, texto } do ultimo "Verificar agora" / "Baixar XML"

    const pedidoDe = id => (db.pedidos || []).find(p => p.id == id);
    const recarregarPedidos = () => { if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_ped'); };
    const gravarPedido = () => NfseEmissao.gravarPedido();
    const ehNota = n => !!n && n.tipo === 'nfe' && n.origem === ORIGEM;
    const empresaCrua = () => { let tx = null; try { tx = localStorage.getItem('sc_empresa'); } catch (e) { tx = null; } return { texto: tx, emp: JSON.parse(tx || '{}') }; };
    const ufDe = emp => String(FiscalEmpresaCore.dadosFiscais(emp).uf || '').toUpperCase();
    const vNfDe = xml => { const m = /<vNF>\s*([\d.]+)\s*<\/vNF>/.exec(xml || ''); return m ? Number(m[1]) : 0; };
    const dataDe = xml => { const m = /<dhEmi>\s*(\d{4}-\d{2}-\d{2})/.exec(xml || ''); return m ? m[1] : ''; };
    const tentativaDe = (ped, id) => NfeEnvioCore.tentativas(ped).find(x => x.id === id);
    const contingenciaDe = emp => NotaPedido.contingenciaDaEmpresa(emp);
    const msgBloqueio = acao => acao === 'bloqueio_svc' ? NfeEnvioCore.MSG_INCERTA_SVC : NfeEnvioCore.MSG_INCERTA_CONTINGENCIA;
    const ctxDecisao = (nfe, emp, escopo) => ({ serie: nfe.serie, ambiente: AMBIENTE, agora: Date.now(), tpEmis: (contingenciaDe(emp) || { tpEmis: 1 }).tpEmis, escopo: escopo || 'venda' });
    const chamar = async (rota, corpo, ms) => { try { return await NfseServidor.apiNfe(rota, corpo, ms); } catch (e) { return { semResposta: true, mensagem: e.mensagem }; } };

    // ---------- nota em db.notas_fiscais ----------
    // Uma por (ambiente, chave): repetir nao duplica. Sem espaco no navegador o aviso aparece e a tentativa autorizada (com o XML) continua no pedido.
    function registrarAutorizada(ped, t) {
        if (!ped || !t || t.status !== 'autorizada' || typeof _nfNotas !== 'function') return null;
        if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        const notas = _nfNotas();
        const ja = notas.find(x => x && x.tipo === 'nfe' && x.chave === t.id && x.ambiente === t.ambiente);
        if (ja) {
            if (!ja.xml && t.xml_proc) { const antes = ja.xml; ja.xml = t.xml_proc; if (!_nfGravar(() => { ja.xml = antes; })) return null; }
            return ja;
        }
        const iso = new Date().toISOString();
        const reg = {
            id: _nfNovoId(), tipo: 'nfe', origem: ORIGEM, pedido_id: ped.id, cliente_id: ped.clienteId != null ? ped.clienteId : null,
            ambiente: t.ambiente, serie: String(t.serie), numero: String(t.numero), chave: t.id, protocolo: t.protocolo || '', codigo_verificacao: null,
            finalidade: String(t.finalidade || (t.operacao && t.operacao.finNFe) || '1'), tp_nf: String(t.tp_nf || (t.operacao && t.operacao.tpNF) || '1'), ref_chave: t.ref_chave || '',
            status: 'autorizada', data_emissao: dataDe(t.xml_nfe) || String(t.dh_recbto || iso).slice(0, 10), valor: Number(t.v_nf) || vNfDe(t.xml_nfe),
            emitida_em: t.dh_recbto || iso, xml: t.xml_proc || '', xml_nome: 'NFe' + t.id + '-procNFe.xml', erros: [], criado_em: iso
        };
        reg.eventos = [_nfEvento('emissao', 'NF-e nº ' + reg.numero + ' série ' + reg.serie + ' autorizada (emitida pelo SCTech, homologação, sem valor fiscal).')];
        notas.push(reg);
        if (!_nfGravar(() => { const i = notas.indexOf(reg); if (i >= 0) notas.splice(i, 1); })) return null;
        return reg;
    }
    // Leva para sc_nf as tentativas autorizadas que ainda nao viraram nota (ex.: faltou espaco antes).
    function conciliar(ped) {
        NfeEnvioCore.tentativas(ped).forEach(t => { if (t.status === 'autorizada') registrarAutorizada(ped, t); else if (t.status === 'cancelada') sincronizarNotaCancelada(ped, t); });
    }

    // ---------- consulta ----------
    // -> true (a SEFAZ tem um desfecho final: autorizada/denegada/cancelada) | false (nao tem esta chave) | 'conflito' | null (nao deu para saber)
    async function consultarTentativa(t, uf, sha, pedidoId) {
        const corpo = { uf, ambiente: AMBIENTE, chave: t.id, sha256: sha };
        if (t.xml_assinado) corpo.xml_assinado = t.xml_assinado; else if (t.xml_nfe) corpo.xml = t.xml_nfe;
        if (NfeEnvioCore.tpEmisDe(t) !== 1) corpo.svc = true;   // nota SVC (tpEmis 6/7) e SEMPRE consultada no SVC, com o modo ligado ou nao
        const resp = await chamar('consultar', corpo, 60000);
        if (resp.semResposta) { t.mensagem = resp.mensagem; return null; }
        const j = resp.json || {};
        if (j.erro === 'certificado_nao_carregado') { NfseServidor.esquecerLocal(); t.mensagem = 'O servidor perdeu o certificado (foi reiniciado). Tente de novo para informar a senha.'; return null; }
        if (!j.ok) { t.mensagem = j.mensagem || 'Não foi possível consultar a SEFAZ.'; return null; }
        // relê o pedido (outra aba pode ter gravado durante a consulta) e aplica o resultado na tentativa de la
        recarregarPedidos();
        const fresca = tentativaDe(pedidoDe(pedidoId), t.id);
        if (!fresca) { t.mensagem = MSG_PEDIDO_MUDOU; return null; }
        const antesAut = fresca.status === 'autorizada' ? { protocolo: fresca.protocolo, dh_recbto: fresca.dh_recbto, xml_proc: fresca.xml_proc } : null;
        const res = NfeEnvioCore.aplicarConsulta(fresca, j, Date.now());
        let mudou = res.mudou;
        if (antesAut && fresca.status === 'cancelada') { Object.assign(fresca, antesAut); marcarCanceladaPorConsulta(fresca); mudou = true; }   // o nfeProc autorizado fica (o DANFE sai com a tarja)
        if (fresca.status === 'autorizada' && !fresca.xml_proc && j.xml_proc) { fresca.xml_proc = j.xml_proc; if (!fresca.protocolo && j.protocolo) fresca.protocolo = j.protocolo; mudou = true; }
        Object.assign(t, fresca);
        if (res.situacao === 'desconhecido' && !res.mudou && j.mensagem) t.mensagem = j.mensagem;
        if (mudou) gravarPedido();
        if (fresca.status === 'autorizada') registrarAutorizada(pedidoDe(pedidoId), fresca);
        if (fresca.status === 'cancelada') sincronizarNotaCancelada(pedidoDe(pedidoId), fresca);
        if (fresca.status === 'conflito') return 'conflito';
        if (res.cedo) return null;
        if (res.situacao === 'inexistente') return res.mudou ? false : null;
        return ['autorizada', 'denegada', 'cancelada'].includes(res.situacao) ? true : null;
    }

    // ---------- reserva do numero ----------
    // inclui as faixas inutilizadas (sc_empresa.nfe.inutilizacoes): a reserva pula esses numeros
    function numerosUsados(serie, inutilizacoes) {
        return NfeEventoCore.numerosUsados({ pedidos: db.pedidos, notas: _nfNotas(), serie, ambiente: AMBIENTE, inutilizacoes });
    }
    function montarXml(ped, emp, dados, o) {
        const dh = o.dhEmi || new Date();   // uma so dhEmi: a do XML e a data do calculo
        const m = NotaPedidoCore.montar({ pedido: ped, empresa: emp, destinatario: dados.destinatario, data: NotaPedidoCore.dataDaNota(dh),
            operacao: dados.operacao, cfops: dados.cfops, detExport: dados.detExport, ibsItem: dados.ibsItem, isItem: dados.isItem, refItem: dados.refItem, pagAntecipadoItem: dados.pagAntecipadoItem, despesas: dados.despesas, devolucao: dados.devolucao });
        return NfeXmlCore.montar({ montagem: m, operacao: dados.operacao, empresa: emp, destinatario: dados.destinatario, pedidoId: ped.id, numero: o.numero, serie: o.serie, cnf: o.cnf,
            dhEmi: dh, ambiente: AMBIENTE, pagamento: dados.pagamento, cobranca: dados.cobranca, frete: dados.frete, versao: VERSAO, contingencia: o.contingencia });
    }
    // Em varias abas, a reserva roda dentro de um lock do navegador; sem ele, o bloco sincrono abaixo.
    function reservarComTrava(pedidoId, decisao, dados) {
        if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
            return navigator.locks.request('sctech-nfe-numero', () => reservar(pedidoId, decisao, dados));
        }
        return Promise.resolve(reservar(pedidoId, decisao, dados));
    }
    // Tudo sincrono: relê pedido e configuracao do storage, decide DE NOVO, reserva o numero (so se for NOVO) e grava a tentativa.
    // -> { xml, tentativa } | { erro:[texto], outra?:true }
    function reservar(pedidoId, decisao, dados) {
        recarregarPedidos();
        const ped = pedidoDe(pedidoId);
        if (!ped) return { erro: ['Pedido não encontrado.'] };
        const { texto: empTexto, emp } = empresaCrua();
        const nfe = FiscalEmpresaCore.normalizarNfe(emp.nfe);
        if (nfe.ambiente === 'producao') return { erro: [MSG_PRODUCAO] };
        const fresca = NfeEnvioCore.decidir(ped, ctxDecisao(nfe, emp, dados && dados.escopo));
        if (fresca.acao === 'bloqueio_contingencia' || fresca.acao === 'bloqueio_svc') return { erro: [msgBloqueio(fresca.acao)], outra: true };
        if (['consultar', 'aguardar', 'conflito'].includes(fresca.acao)) return { erro: [fresca.acao === 'consultar' ? MSG_CONSULTAR_ANTES : MSG_OUTRA_JANELA], outra: true };
        const igual = ['novo', 'reusar'].includes(fresca.acao) && fresca.acao === decisao.acao && (fresca.acao !== 'reusar' || (decisao.tentativa && fresca.tentativa.id === decisao.tentativa.id));
        const confirmada = fresca.acao === 'ja_autorizada' && decisao.acao === 'novo' && decisao.confirmada && fresca.tentativa.id === decisao.confirmada;
        if (!igual && !confirmada) return { erro: [MSG_OUTRA_JANELA], outra: true };
        const reusar = decisao.acao === 'reusar' && decisao.tentativa;
        let numero;
        if (reusar) numero = Number(decisao.tentativa.numero);
        else {
            if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
            const usados = numerosUsados(nfe.serie, nfe.inutilizacoes);
            numero = nfe.proximo_numero;
            while (usados.has(numero)) numero++;
            if (numero > 999999999) return { erro: ['A numeração da NF-e acabou (999999999).'] };
        }
        // contingencia SVC: tpEmis 6/7 muda a chave. Reuso do numero com tpEmis diferente (ou dhCont depois da dhEmi guardada) = tentativa NOVA
        // (nova chave, nova dhEmi e novo cNF); so o reenvio do MESMO tpEmis reaproveita chave, cNF e dhEmi.
        const sv = contingenciaDe(emp);
        const tpEmis = sv ? sv.tpEmis : 1;
        const contingencia = NotaPedido.contingenciaPrevia(emp);
        const dhOrig = reusar && /^\d{4}-\d{2}-\d{2}T/.test(decisao.tentativa.dh_emi || '') ? decisao.tentativa.dh_emi : '';
        const mesma = !!reusar && NfeEnvioCore.tpEmisDe(decisao.tentativa) === tpEmis
            && (!contingencia || (!!dhOrig && Date.parse(dhOrig) >= Date.parse(NfeXmlCore.dataHora(contingencia.dhCont))));
        const cnf = mesma ? decisao.tentativa.cnf : NfeXmlCore.novoCnf(numero, Math.random());
        // reenvio com o mesmo numero e tpEmis: reaproveita a dhEmi da tentativa para a chave (AAMM) nao mudar nem nascer uma 2a tentativa com o mesmo numero
        const dhOriginal = mesma ? dhOrig : '';
        const r = montarXml(ped, emp, dados, { numero, serie: nfe.serie, cnf, dhEmi: dhOriginal, contingencia });
        if (!r.ok) return { erro: r.erros };
        if (mesma && r.chave !== decisao.tentativa.id) return { erro: ['A chave de acesso mudaria neste reenvio (dados da empresa ou data da nota mudaram). Peça ao administrador para resolver esta emissão manualmente.'] };
        const antes = JSON.stringify(ped.nfe_tentativas === undefined ? null : ped.nfe_tentativas);
        const desfazer = () => {
            const v = JSON.parse(antes);
            if (v === null) delete ped.nfe_tentativas; else ped.nfe_tentativas = v;
            if (!reusar) { try { localStorage.setItem('sc_empresa', empTexto || '{}'); } catch (e) { /* melhor esforco */ } }
        };
        const t = NfeEnvioCore.iniciar(ped, { chave: r.chave, numero, serie: nfe.serie, cnf, ambiente: AMBIENTE, tpEmis,
            escopo: dados && dados.escopo, pagamento: dados && dados.pagamento, cobranca: dados && dados.cobranca, frete: dados && dados.frete, operacao: dados && dados.operacao, detExport: dados && dados.detExport, ibsItem: dados && dados.ibsItem, isItem: dados && dados.isItem, refItem: dados && dados.refItem, pagAntecipadoItem: dados && dados.pagAntecipadoItem, ref_chave: dados && dados.ref_chave,
            itens_ref: dados && dados.devolucao && Array.isArray(dados.devolucao.linhas) ? dados.devolucao.linhas.map(l => l.nItem) : undefined }, Date.now());
        if (!t) return { erro: ['Esta NF-e já está concluída ou bloqueada neste pedido. Atualize a tela. Nada foi enviado.'], outra: true };
        t.xml_nfe = r.xml; t.v_nf = vNfDe(r.xml);
        t.dh_emi = (/<dhEmi>([^<]+)<\/dhEmi>/.exec(r.xml) || [])[1] || '';
        if (!reusar) {
            emp.nfe = Object.assign({}, emp.nfe, { proximo_numero: numero + 1 });
            try { localStorage.setItem('sc_empresa', JSON.stringify(emp)); } catch (e) { desfazer(); return { erro: ['Não foi possível reservar o número da NF-e (espaço do navegador cheio).'] }; }
            let lido = null;
            try { lido = JSON.parse(localStorage.getItem('sc_empresa') || '{}').nfe.proximo_numero; } catch (e) { lido = null; }
            if (lido !== numero + 1) { desfazer(); return { erro: ['O número da NF-e mudou em outra janela durante a reserva. Atualize a tela e tente de novo.'], outra: true }; }
        }
        if (!gravarPedido()) { desfazer(); return { erro: ['Não foi possível guardar a emissão no navegador.'] }; }
        return { xml: r.xml, tentativa: t };
    }

    // ---------- resultado na tela ----------
    function caixa(tipo, titulo, linhas, extra) {
        const cor = { ok: 'var(--success, #2e7d32)', erro: '#F43927', aviso: '#e08a00' }[tipo] || '#e08a00';
        return `<div class="ne-res ne-res-${tipo}" id="np-resultado-${tipo}" style="border:1px solid ${cor};border-radius:8px;padding:10px 12px;margin-top:12px">
            <div style="font-weight:700;color:${cor}" id="np-res-titulo">${esc(titulo)}</div>
            ${(linhas || []).filter(Boolean).map(l => `<div style="font-size:13px;margin-top:4px;overflow-wrap:anywhere">${esc(l)}</div>`).join('')}${extra || ''}</div>`;
    }
    const listaXsd = erros => (erros && erros.length) ? '<ul class="ne-pend" id="np-erros-xsd" style="margin-top:6px">' + erros.map(e => `<li>${esc(e && e.mensagem != null ? e.mensagem : e)}</li>`).join('') + '</ul>' : '';
    function htmlTentativa(t, pedidoId) {
        const n = t.numero;
        if (t.status === 'autorizada') {
            return caixa('ok', 'NF-e autorizada', ['Número: ' + n + ' · Série: ' + t.serie, 'Chave de acesso: ' + t.id, 'Protocolo: ' + (t.protocolo || '—'), 'Ambiente de homologação: a nota não tem valor fiscal.'],
                `<div style="margin-top:8px"><button type="button" class="btn btn-outline btn-sm" id="np-baixar-xml" onclick="NfeEnvio.baixarXml(${esc(JSON.stringify(pedidoId))}, ${esc(JSON.stringify(t.id))})">Baixar XML</button></div>`);
        }
        if (t.status === 'rejeitada') return caixa('erro', t.mensagem || 'A SEFAZ rejeitou a NF-e', ['Nada foi gerado. Corrija o que foi apontado e clique em Enviar NF-e à SEFAZ de novo: o mesmo número (' + n + ') será usado.']);
        if (t.status === 'nao_enviada') return caixa('aviso', 'A NF-e não foi enviada', [t.mensagem || '', 'Nada foi gerado. Resolva o problema e clique em Enviar NF-e à SEFAZ de novo: o mesmo número (' + n + ') será usado.',
            t.sem_conexao && NfeEnvioCore.tpEmisDe(t) === 1 ? MSG_SUGERE_CONTINGENCIA : ''], listaXsd(t.erros_xsd));
        if (t.status === 'denegada') return caixa('erro', 'NF-e denegada pela SEFAZ', [t.mensagem || '', t.xmotivo ? t.cstat + ' - ' + t.xmotivo : '']);
        if (t.status === 'cancelada') return caixa('aviso', 'NF-e cancelada', [t.mensagem || '']);
        if (t.status === 'conflito') return caixa('erro', 'Número já usado em outra NF-e', [t.mensagem || NfeEnvioCore.MSG_CONFLITO]);
        if (t.status === 'resolvida_manual') return caixa('aviso', 'Emissão resolvida manualmente', [t.mensagem || '']);
        return caixa('aviso', 'Emissão pendente: ainda não se sabe se a SEFAZ gerou a nota', [t.mensagem || '', 'Clique em Enviar NF-e à SEFAZ: o SCTech consulta a SEFAZ antes de enviar de novo, para nunca duplicar a nota (NF-e nº ' + n + ').']);
    }

    // ---------- o fluxo de envio ----------
    // dados: { destinatario, pagamento, frete } lidos da tela no clique. saida(html): onde mostrar o resultado.
    async function emitir(pedidoId, dados, saida) {
        if (emVoo) return { ok: false, motivo: 'em_voo' };
        emVoo = true;
        try { return await fluxo(pedidoId, dados, saida || (() => {})); }
        finally { emVoo = false; }
    }
    async function fluxo(pedidoId, dados, mostrar) {
        recarregarPedidos();
        if (!pedidoDe(pedidoId)) return { ok: false };
        mostrar('');
        const { emp } = empresaCrua();
        const nfe = FiscalEmpresaCore.normalizarNfe(emp.nfe);
        if (nfe.ambiente === 'producao') { mostrar(caixa('aviso', 'NF-e não enviada', [MSG_PRODUCAO])); return { ok: false, motivo: 'producao' }; }
        const uf = ufDe(emp);
        const mostrarT = t => mostrar(htmlTentativa(t, pedidoId));

        // 1) certificado/senha no servidor (ate aqui nada foi reservado nem enviado)
        let cert = await NfseServidor.garantirCertificado();
        if (!cert.ok) {
            mostrar(caixa(cert.motivo === 'cancelado' ? 'aviso' : 'erro', cert.motivo === 'cancelado' ? 'Envio não iniciado' : 'Não foi possível usar o certificado', [cert.mensagem, 'Nada foi enviado.']));
            return { ok: false, motivo: cert.motivo };
        }

        // 2) o que ja existe neste pedido manda: aguardar, consultar, reusar o numero ou pedir confirmacao
        const decidir = () => NfeEnvioCore.decidir(pedidoDe(pedidoId), ctxDecisao(nfe, empresaCrua().emp, dados && dados.escopo));
        let decisao = null;
        const consultadas = new Set();
        for (;;) {
            decisao = decidir();
            if (decisao.acao === 'bloqueio_contingencia' || decisao.acao === 'bloqueio_svc') {
                mostrar(caixa('aviso', decisao.acao === 'bloqueio_svc' ? 'Emissão bloqueada' : 'Emissão em contingência bloqueada', [msgBloqueio(decisao.acao), 'Nada foi enviado.']));
                return { ok: false, motivo: 'incerta_normal' };
            }
            if (decisao.acao === 'conflito') { mostrarT(decisao.tentativa); return { ok: false, motivo: 'conflito' }; }
            if (decisao.acao === 'aguardar') {
                mostrar(caixa('aviso', 'Já existe um envio em andamento neste pedido', ['Pode ser outra janela do SCTech enviando agora. Aguarde um instante e clique em Enviar NF-e à SEFAZ de novo: nada foi enviado.']));
                return { ok: false, motivo: 'em_andamento' };
            }
            if (decisao.acao !== 'consultar') break;
            const t = decisao.tentativa;
            if (consultadas.has(t.id)) {
                mostrar(caixa('aviso', 'Ainda há uma NF-e a conferir na SEFAZ', [t.mensagem || 'Tente de novo em instantes.', 'Por segurança nada foi reenviado.']));
                return { ok: false, motivo: 'consulta_incerta' };
            }
            consultadas.add(t.id);
            mostrar(caixa('aviso', 'Consultando a SEFAZ…', ['Há um envio deste pedido sem resposta. Antes de enviar de novo, o SCTech confere se a SEFAZ já gerou a nota.']));
            const existe = await consultarTentativa(t, uf, cert.sha256, pedidoId);
            if (existe === null) {
                mostrar(caixa('aviso', 'Não foi possível confirmar na SEFAZ se a nota foi gerada', [t.mensagem || 'Tente de novo em instantes.', 'Por segurança nada foi reenviado.']));
                return { ok: false, motivo: 'consulta_incerta' };
            }
            if (existe === 'conflito') { mostrarT(t); return { ok: false, motivo: 'conflito' }; }
            if (existe) { mostrarT(t); return { ok: t.status === 'autorizada', resultado: t.status, recuperada: true }; }
        }
        if (decisao.acao !== 'novo' && decisao.acao !== 'reusar' && decisao.acao !== 'ja_autorizada') {
            mostrar(caixa('aviso', 'Não foi possível preparar a NF-e', ['Situação inesperada dos envios deste pedido. Atualize a tela. Nada foi enviado.']));
            return { ok: false, motivo: 'preparo' };
        }
        if (decisao.acao === 'ja_autorizada') {
            const tipoEsc = { '2': 'o complementar', '3': 'o ajuste', '4': 'a devolução', '5': 'a nota de crédito', '6': 'a nota de débito' }[String((dados && dados.escopo) || '').charAt(0)];   // so no escopo de devolução, complementar e ajuste
            const txtJa = tipoEsc && String((dados && dados.escopo) || '').charAt(1) === ':' ? 'Esta NF-e já tem ' + tipoEsc + ' nº ' + decisao.tentativa.numero + '. Emitir outra mesmo assim?' : 'Este pedido já tem a NF-e nº ' + decisao.tentativa.numero + '. Emitir outra mesmo assim?';
            const ok = typeof showConfirm === 'function' ? await showConfirm(txtJa, '⚠️', 'Emitir outra', 'Cancelar') : false;
            if (!ok) { mostrarT(decisao.tentativa); return { ok: false, motivo: 'ja_autorizada' }; }
            decisao = { acao: 'novo', confirmada: decisao.tentativa.id };
        }

        // 3) reserva o numero e grava a tentativa; 4) envia
        const r = await reservarComTrava(pedidoId, decisao, dados);
        if (r.erro) {
            mostrar(caixa(r.outra ? 'aviso' : 'erro', r.outra ? 'Outra janela está emitindo este pedido' : 'Não foi possível preparar a NF-e', r.erro.concat(['Nada foi enviado.'])));
            return { ok: false, motivo: r.outra ? 'outra_janela' : 'preparo' };
        }
        const t = r.tentativa;
        let resp = null;
        for (let tenta = 0; tenta < 2; tenta++) {
            resp = await chamar('autorizar', { uf, ambiente: AMBIENTE, xml: r.xml, sha256: cert.sha256 }, 90000);
            if (tenta === 0 && resp.json && resp.json.erro === 'certificado_nao_carregado') {   // servidor reiniciou no meio: nada saiu; pede a senha de novo
                NfseServidor.esquecerLocal();
                cert = await NfseServidor.garantirCertificado();
                if (cert.ok) continue;
                NfeEnvioCore.aplicarRetorno(t, { resultado: 'nao_enviada', mensagem: cert.mensagem }, Date.now());
                gravarPedido(); mostrarT(t);
                return { ok: false, motivo: cert.motivo };
            }
            break;
        }
        const retorno = resp.semResposta ? { resultado: 'desconhecido', mensagem: resp.mensagem } : (resp.json || {});
        NfeEnvioCore.aplicarRetorno(t, retorno, Date.now());
        gravarPedido();
        if (t.status === 'autorizada') registrarAutorizada(pedidoDe(pedidoId), t);
        mostrarT(t);
        return { ok: t.status === 'autorizada', resultado: t.status, tentativa: t };
    }

    // ---------- baixar XML ----------
    function xmlDe(ped, chave) {
        const n = _nfNotas().find(x => ehNota(x) && x.chave === chave);
        const t = ped && tentativaDe(ped, chave);
        return (n && _nfXmlTexto(n)) || (t && t.xml_proc) || '';
    }
    function baixarArquivo(texto, nome) {
        const url = URL.createObjectURL(new Blob([texto], { type: 'application/xml' }));
        const a = document.createElement('a');
        a.href = url; a.download = nome;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    // Autorizada por consulta sem o nfeProc (ou sem ele guardado): reconsulta a chave com a NF-e (a assinatura e deterministica) e guarda o nfeProc.
    async function buscarXml(pedidoId, chave) {
        if (emVoo) return { tipo: 'aviso', texto: 'Aguarde: há outra operação com a SEFAZ em andamento.' };
        emVoo = true;
        try {
            recarregarPedidos();
            const ped = pedidoDe(pedidoId);
            const t = ped && tentativaDe(ped, chave);
            if (!t) return { tipo: 'erro', texto: 'NF-e não encontrada neste pedido.' };
            if (!t.xml_assinado && !t.xml_nfe) return { tipo: 'aviso', texto: MSG_XML_INDISPONIVEL + ' Esta nota não guardou o arquivo: consulte a chave no portal da SEFAZ.' };
            const cert = await NfseServidor.garantirCertificado();
            if (!cert.ok) return { tipo: cert.motivo === 'cancelado' ? 'aviso' : 'erro', texto: cert.mensagem };
            await consultarTentativa(t, ufDe(empresaCrua().emp), cert.sha256, pedidoId);
            recarregarPedidos();
            return xmlDe(pedidoDe(pedidoId), chave) ? { tipo: 'ok', texto: 'XML da NF-e recuperado.' } : { tipo: 'aviso', texto: MSG_XML_INDISPONIVEL };
        } catch (e) { return { tipo: 'erro', texto: 'Não foi possível consultar a SEFAZ agora.' }; }
        finally { emVoo = false; }
    }
    async function baixarXml(pedidoId, chave) {
        recarregarPedidos();
        if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        let xml = xmlDe(pedidoDe(pedidoId), chave);
        if (!xml) {
            const r = await buscarXml(pedidoId, chave);
            ultimoAviso = r;
            xml = xmlDe(pedidoDe(pedidoId), chave);
            if (!xml) { if (typeof toast === 'function') toast(r.texto, 'warning'); refrescar(); return; }
            refrescar();
        }
        baixarArquivo(xml, 'NFe' + chave + '-procNFe.xml');
    }
    // Ver DANFE: gerado do nfeProc guardado (so o que a SEFAZ autorizou); sem XML guardado, so o aviso.
    function verDanfe(pedidoId, chave) {
        recarregarPedidos();
        if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        const t = tentativaDe(pedidoDe(pedidoId), chave);
        const n = _nfNotas().find(x => ehNota(x) && x.chave === chave);
        verDanfeXml(xmlDe(pedidoDe(pedidoId), chave), { cancelada: (n && n.status === 'cancelada') || (t && t.status === 'cancelada') });
    }

    // ---------- bloco "NF-e" da janela Notas fiscais ----------
    function linhas(ped) {
        const out = [];
        _nfNotas().filter(n => ehNota(n) && String(n.pedido_id) === String(ped.id)).forEach(n => out.push({ ref: n.chave, quando: n.criado_em || '', nota: n, tent: tentativaDe(ped, n.chave) }));
        NfeEnvioCore.tentativas(ped).forEach(t => {
            if ((t.status === 'autorizada' || t.status === 'cancelada') && out.some(l => l.nota && l.nota.chave === t.id)) return;
            out.push({ ref: t.id, quando: t.atualizada_em || t.criada_em || '', tent: t });
        });
        return out.sort((a, b) => String(b.quando).localeCompare(String(a.quando)));
    }
    // "Venda", "Devolução da NF-e nº N", "Complementar da NF-e nº N" ou "Ajuste da NF-e nº N" (N = número da nota original, que está na chave)
    function rotuloDe(t, n) {
        const fin = String((t && (t.finalidade || (t.operacao && t.operacao.finNFe))) || (n && n.finalidade) || '1');
        const ref = String((t && t.ref_chave) || (n && n.ref_chave) || '');
        const nome = { '2': 'Complementar', '3': 'Ajuste', '4': 'Devolução', '5': 'Nota de crédito', '6': 'Nota de débito' }[fin];
        if (!nome) return 'Venda';
        return nome + (CnpjCore.RE_CHAVE.test(ref) ? ' da NF-e nº ' + Number(ref.slice(25, 34)) : '');
    }
    // abre a janela da nota com a operação de origem (a nota original nunca é alterada)
    function emitirDe(pedidoId, chave, acao) {
        if (!podeEmitir()) { showAlert(MSG_SEM_PERMISSAO, '🚫'); return; }
        if (typeof _nfFechar === 'function') _nfFechar('nfse-hist');
        NotaPedido.abrir(pedidoId, { acao, tentativaId: chave });
    }
    // "Corrigir e tentar de novo": a venda reabre a janela da nota; devolução, complementar e ajuste reabrem a mesma janela, com a ação e a chave da original tiradas do escopo da tentativa
    function corrigir(pedidoId, chave) {
        const t = tentativaDe(pedidoDe(pedidoId), chave);
        const m = /^([23456]):([0-9]{6}[0-9A-Z]{12}[0-9]{26})$/.exec(t ? NfeEnvioCore.escopoDe(t) : 'venda');
        if (!m) { if (typeof NfseHistorico !== 'undefined') NfseHistorico.emitirNota(); return; }
        emitirDe(pedidoId, m[2], { '2': 'complementar', '3': 'ajuste', '4': 'devolucao', '5': 'credito', '6': 'debito' }[m[1]]);
    }
    function renderLinha(l, pode, ped) {
        const n = l.nota, t = l.tent;
        const st = n ? ((n.status === 'cancelada' || (t && t.status === 'cancelada')) ? 'cancelada' : 'autorizada') : statusDe(t);
        const [rot, cls] = ROT[st] || [st, 'fin-badge-gray'];
        const numero = n ? n.numero : t.numero, serie = n ? n.serie : t.serie, chave = n ? n.chave : t.id;
        const protocolo = n ? n.protocolo : t.protocolo;
        const valor = n ? n.valor : Number(t.v_nf) || 0;
        const quando = n ? (n.criado_em ? _nfDataHora(n.criado_em) : _nfDataBr(n.data_emissao)) : _nfDataHora(t.atualizada_em || t.criada_em);
        const pid = JSON.stringify(ped.id), ch = JSON.stringify(chave);
        const bt = (cl, txt, fn) => `<button type="button" class="btn btn-outline btn-sm ${cl}" onclick="${esc(fn)}">${txt}</button>`;
        const acoes = [];
        const pend = t && t.cancel_pendente;
        if (st === 'autorizada' || st === 'cancelada') acoes.push(bt('nfe-danfe', 'Ver DANFE', `NfeEnvio.verDanfe(${pid}, ${ch})`));
        if (st === 'autorizada' || st === 'cancelada') acoes.push(bt('nfe-xml', 'Baixar XML', `NfeEnvio.baixarXml(${pid}, ${ch})`));
        if (st === 'cancelada' && t && t.cancelamento && t.cancelamento.xml_proc) acoes.push(bt('nfe-xml-canc', 'Baixar XML do cancelamento', `NfeEnvio.baixarXmlCancelamento(${pid}, ${ch})`));
        if (st === 'autorizada' && t && pode && !pend) { acoes.push(bt('nfe-cce', 'Carta de correção', `NfeEnvio.carta(${pid}, ${ch})`)); acoes.push(bt('nfe-cancelar', 'Cancelar na SEFAZ', `NfeEnvio.cancelar(${pid}, ${ch})`)); }
        if (st === 'autorizada' && pend && pode) acoes.push(bt('nfe-verificar-canc', 'Verificar na SEFAZ', `NfeEnvio.verificarCancelamento(${pid}, ${ch})`));
        if (t && (st === 'pendente' || (st === 'rejeitada' && NfeEnvioCore.jaIncerta(t))) && pode) acoes.push(bt('nfe-verificar', 'Verificar agora', `NfeEnvio.verificar(${pid}, ${ch})`));
        if ((st === 'rejeitada' || st === 'nao_enviada') && pode) acoes.push(`<button type="button" class="btn btn-success btn-sm nfe-corrigir" onclick="${esc(`NfeEnvio.corrigir(${pid}, ${ch})`)}">Corrigir e tentar de novo</button>`);
        if (st === 'autorizada' && t && pode && !pend && NfeEnvioCore.escopoDe(t) === 'venda' && t.ambiente === AMBIENTE) {   // devolucao, complementar, ajuste, nota de credito e de debito nascem de uma NF-e de venda autorizada
            [['devolucao', 'Emitir devolução'], ['complementar', 'Emitir complementar'], ['ajuste', 'Emitir ajuste'], ['credito', 'Emitir nota de crédito'], ['debito', 'Emitir nota de débito']].forEach(([a, txt]) => acoes.push(bt('nfe-' + a, txt, `NfeEnvio.emitirDe(${pid}, ${ch}, '${a}')`)));
        }
        acoes.push(bt('nfe-detalhes', 'Detalhes', `NfeEnvio.detalhes(${pid}, ${ch})`));
        const msg = t && ['rejeitada', 'conflito', 'nao_enviada', 'pendente', 'denegada'].includes(st) && t.mensagem
            ? `<div class="nfe-msg" style="font-size:13px;margin-top:6px;overflow-wrap:anywhere">${esc(t.mensagem)}</div>` : '';
        const caixaTxt = (cl, txt) => `<div class="${cl}" style="font-size:13px;margin-top:6px;overflow-wrap:anywhere">${esc(txt)}</div>`;
        const c = t && t.cancelamento;
        const infoCanc = st === 'cancelada' ? caixaTxt('nfe-cancel-info', 'Cancelada na SEFAZ' + (c && c.dh ? ' em ' + _nfDataHora(c.dh) : '') + (c && c.protocolo ? ' · Protocolo: ' + c.protocolo : '') + (c && c.justificativa ? ' · Justificativa: ' + c.justificativa : '') + (c && c.confirmada_por_consulta ? ' (confirmado por consulta)' : '')) : '';
        const infoCce = st === 'autorizada' && t && t.cce_pendente ? caixaTxt('nfe-cce-pendente', 'Carta de correção nº ' + t.cce_pendente.seq + ' sem confirmação da SEFAZ. Clique em "Carta de correção" para reenviar o mesmo texto.') : '';
        const infoPend = st === 'autorizada' && pend ? caixaTxt('nfe-cancel-pendente', (pend.mensagem || 'Cancelamento sem confirmação.') + ' Use "Verificar na SEFAZ".') : '';
        const cartas = t && (st === 'autorizada' || st === 'cancelada') ? (t.cces || []).map(cc => `<div class="nfe-carta-item" data-seq="${esc(cc.seq)}" style="font-size:13px;margin-top:6px;overflow-wrap:anywhere">Carta de correção nº ${esc(cc.seq)}${cc.dh ? ' · ' + esc(_nfDataHora(cc.dh)) : ''}${cc.protocolo ? ' · Protocolo: ' + esc(cc.protocolo) : ''}${cc.confirmada_por_duplicidade ? ' · registrada na SEFAZ (sem o XML aqui)' : ''}
                <button type="button" class="btn btn-outline btn-sm nfe-cce-ver" onclick="${esc('NfeEnvio.verCarta(' + pid + ', ' + ch + ', ' + cc.seq + ')')}">Ver carta</button>
                <button type="button" class="btn btn-outline btn-sm nfe-cce-xml" onclick="${esc('NfeEnvio.baixarCarta(' + pid + ', ' + ch + ', ' + cc.seq + ')')}">Baixar XML da carta</button></div>`).join('') : '';
        return `<div class="nf-linha nfe-linha" data-nfe="${esc(chave)}" data-status="${esc(st)}">
            <div class="nf-linha-topo">
                <span class="nf-num nfe-num">NF-e nº ${esc(numero)} · série ${esc(serie)}</span>
                <span class="nfe-rotulo">${esc(rotuloDe(t, n))}</span>
                <span class="nf-data nfe-data">${esc(quando)}</span>
                <span class="nfe-amb">Homologação</span>
                <span class="nf-valor nfe-valor">R$ ${_nfBrl(valor)}</span>
                <span class="fin-badge ${cls} nf-selo nfe-selo">${esc(rot)}</span>
            </div>
            <div class="nfe-chave" style="font-size:12px;margin-top:4px;overflow-wrap:anywhere">Chave: ${esc(chave)}${protocolo ? ' · Protocolo: ' + esc(protocolo) : ''}</div>${msg}${infoCanc}${infoPend}${infoCce}${cartas}
            <div class="nf-acoes">${acoes.join('')}</div>
        </div>`;
    }
    function bloco(ped, pode) {
        const ls = linhas(ped);
        const aviso = ultimoAviso ? `<div class="nfe-aviso" id="nfe-aviso" role="status" style="border:1px solid ${ultimoAviso.tipo === 'ok' ? 'var(--success, #2e7d32)' : ultimoAviso.tipo === 'erro' ? '#F43927' : '#e08a00'};border-radius:8px;padding:8px 12px;margin-bottom:10px;font-size:13px">${esc(ultimoAviso.texto)}</div>` : '';
        if (!ls.length) return aviso;
        return `<h4 class="nf-sub" id="nfe-hist-titulo">NF-e (produtos)</h4>${aviso}<div class="nf-lista" id="nfe-lista">${ls.map(l => renderLinha(l, pode, ped)).join('')}</div>`;
    }
    const limparAviso = () => { ultimoAviso = null; };

    // ---------- verificar agora (so consulta; nunca reenvia) ----------
    async function verificar(pedidoId, chave) {
        if (emVoo) return;
        emVoo = true;
        document.querySelectorAll('.nfe-verificar').forEach(b => { b.disabled = true; });
        try { ultimoAviso = await verificarAgora(pedidoId, chave); }
        catch (e) { ultimoAviso = { tipo: 'erro', texto: 'Não foi possível consultar a SEFAZ agora.' }; }
        finally { emVoo = false; }
        refrescar();
    }
    async function verificarAgora(pedidoId, chave) {
        recarregarPedidos();
        const t = tentativaDe(pedidoDe(pedidoId), chave);
        if (!t) return { tipo: 'erro', texto: 'NF-e não encontrada neste pedido.' };
        if (!['enviando', 'desconhecido', 'rejeitada'].includes(t.status)) return { tipo: 'aviso', texto: 'Esta NF-e não está pendente.' };
        const cert = await NfseServidor.garantirCertificado();
        if (!cert.ok) return { tipo: cert.motivo === 'cancelado' ? 'aviso' : 'erro', texto: cert.mensagem + ' Nada foi consultado.' };
        const r = await consultarTentativa(t, ufDe(empresaCrua().emp), cert.sha256, pedidoId);
        if (r === 'conflito') return { tipo: 'erro', texto: t.mensagem };
        if (r === true) return t.status === 'autorizada' ? { tipo: 'ok', texto: 'A SEFAZ gerou a NF-e nº ' + t.numero + '. A nota foi anexada ao pedido.' } : { tipo: 'aviso', texto: t.mensagem };
        if (r === false) return { tipo: 'aviso', texto: (t.mensagem || 'A SEFAZ não tem esta NF-e.') + ' Use "Corrigir e tentar de novo": o mesmo número (' + t.numero + ') será usado.' };
        return { tipo: 'aviso', texto: (t.mensagem || 'Não foi possível confirmar na SEFAZ se a nota foi gerada. Tente de novo em instantes.') + ' Nada foi reenviado.' };
    }

    // ---------- detalhes ----------
    function detalhes(pedidoId, chave) {
        const ped = pedidoDe(pedidoId);
        const n = _nfNotas().find(x => ehNota(x) && x.chave === chave);
        const t = ped && tentativaDe(ped, chave);
        const kv = (k, v) => v === '' || v == null ? '' : `<div class="ne-linha"><span class="ne-k">${esc(k)}</span><span class="ne-v" style="overflow-wrap:anywhere">${esc(v)}</span></div>`;
        const st = n ? 'autorizada' : statusDe(t || {});
        const nomeSt = k => (ROT[k === 'enviando' || k === 'desconhecido' ? 'pendente' : k] || [k])[0];
        const hist = (t && t.historico) || [];
        const res = t && t.resolucao ? `<h4 class="nf-sub">Resolução manual</h4>${kv('Motivo', t.resolucao.motivo)}${kv('Por', t.resolucao.por)}${kv('Em', _nfDataHora(t.resolucao.em))}` : '';
        const xsd = t && (t.erros_xsd || []).length ? `<h4 class="nf-sub">Erros do XML</h4>${listaXsd(t.erros_xsd)}` : '';
        const podeRes = !!t && ['conflito', 'enviando', 'desconhecido'].includes(t.status) && typeof ehAdministrador === 'function' && ehAdministrador();
        const corpo = `
            ${kv('Situação', nomeSt(st))}${kv('Ambiente', 'Homologação (sem valor fiscal)')}
            ${kv('Número', n ? n.numero : t && t.numero)}${kv('Série', n ? n.serie : t && t.serie)}${kv('Chave de acesso', chave)}${kv('Protocolo', n ? n.protocolo : t && t.protocolo)}
            ${kv('Valor', 'R$ ' + _nfBrl(n ? n.valor : Number(t && t.v_nf) || 0))}${t ? kv('Envios', String(t.envios || 0)) : ''}
            ${t && t.cstat ? kv('Retorno da SEFAZ', t.cstat + (t.xmotivo ? ' - ' + t.xmotivo : '')) : ''}${t && t.mensagem ? kv('Mensagem', t.mensagem) : ''}${xsd}${res}
            <h4 class="nf-sub">Tentativas</h4>
            ${hist.length ? '<div class="nd-hist">' + hist.map(h => `<div class="nf-evento"><div class="nf-evento-topo"><strong>${esc(_nfDataHora(h.em))}</strong> <span class="nd-st">${esc(nomeSt(h.status))}</span></div>${h.mensagem ? `<div class="nf-evento-txt">${esc(h.mensagem)}</div>` : ''}</div>`).join('') + '</div>' : '<p class="nf-vazio">Sem tentativas registradas.</p>'}
            ${podeRes ? `<div class="nf-rodape"><button type="button" class="btn btn-outline" id="nfe-resolver-bt" onclick="NfeEnvio.resolver(${esc(JSON.stringify(pedidoId))}, ${esc(JSON.stringify(chave))})">Resolver manualmente</button></div>` : ''}`;
        _nfJanela(ID_DET, 'Detalhes da NF-e' + (t || n ? ' nº ' + esc(n ? n.numero : t.numero) : ''), corpo, 620);
    }

    // ---------- resolver manualmente (so Administrador, como na NFS-e) ----------
    function resolver(pedidoId, chave) {
        if (typeof ehAdministrador === 'function' && !ehAdministrador()) { showAlert('Só o Administrador pode resolver uma emissão manualmente.', '🚫'); return; }
        _nfJanela(ID_RES, 'Resolver manualmente', `
            <div class="nf-erro" style="display:block;margin-bottom:10px">Atenção: ao resolver manualmente, o SCTech <strong>deixa de acompanhar</strong> esta NF-e e libera emitir de novo com outro número.
            Se a SEFAZ já tiver gerado esta nota, <strong>a nota poderá ficar duplicada</strong>. Só faça isto depois de conferir a chave no portal da SEFAZ ou com seu contador.</div>
            <div class="form-group"><label for="nfr-motivo">Motivo (obrigatório)</label><textarea id="nfr-motivo" rows="3" placeholder="Ex.: conferi no portal: a nota não existe."></textarea></div>
            <div class="nf-erro" id="nfr-msg" hidden></div>
            <div class="nf-rodape">
                <button type="button" class="btn btn-outline" onclick="_nfFechar('${ID_RES}')">Cancelar</button>
                <button type="button" class="btn btn-danger" id="nfr-ok" onclick="NfeEnvio.confirmarResolver(${esc(JSON.stringify(pedidoId))}, ${esc(JSON.stringify(chave))})">Resolver manualmente</button>
            </div>`, 520);
    }
    async function confirmarResolver(pedidoId, chave) {
        if (typeof ehAdministrador === 'function' && !ehAdministrador()) return;
        const motivo = (document.getElementById('nfr-motivo') || {}).value || '';
        const msg = document.getElementById('nfr-msg');
        const erro = x => { if (msg) { msg.textContent = x; msg.hidden = false; } };
        if (motivo.trim().length < 5) { erro('Informe o motivo (pelo menos 5 caracteres).'); return; }
        recarregarPedidos();
        const t0 = tentativaDe(pedidoDe(pedidoId), chave);
        if (!t0) { erro(MSG_PEDIDO_MUDOU); return; }
        const pode = NfeEnvioCore.podeResolver(t0, Date.now());
        if (!pode.ok) { erro(pode.erro); return; }
        if (!await showConfirm('Resolver esta NF-e manualmente? Ela deixa de ser acompanhada e a nota pode ficar duplicada se a SEFAZ já a gerou.', '⚠️', 'Resolver', 'Cancelar')) return;
        recarregarPedidos();
        const ped = pedidoDe(pedidoId);
        const t = ped && tentativaDe(ped, chave);
        if (!t) { erro(MSG_PEDIDO_MUDOU); return; }
        const copia = JSON.stringify(t);
        const r = NfeEnvioCore.resolverManual(t, { motivo, usuario: typeof _nfQuem === 'function' ? _nfQuem() : '' }, Date.now());
        if (!r.ok) { erro(r.erro); return; }
        const antesLog = ped.nfe_log;
        ped.nfe_log = (Array.isArray(ped.nfe_log) ? ped.nfe_log : []).concat([{ em: t.resolucao.em, por: t.resolucao.por, chave: t.id,
            texto: 'NF-e nº ' + t.numero + ' (homologação) resolvida manualmente — ' + t.resolucao.motivo }]);
        if (!gravarPedido()) { if (antesLog === undefined) delete ped.nfe_log; else ped.nfe_log = antesLog; Object.keys(t).forEach(k => delete t[k]); Object.assign(t, JSON.parse(copia)); erro('Não foi possível guardar no navegador.'); return; }
        _nfFechar(ID_RES); _nfFechar(ID_DET);
        ultimoAviso = { tipo: 'aviso', texto: 'Emissão resolvida manualmente. Já é possível enviar de novo (será usado um número novo).' };
        refrescar();
    }

    // ---------- eventos: cancelar na SEFAZ e carta de correcao ----------
    // O XML do evento e montado aqui (NfeEventoCore, sem assinatura); o servidor local assina, valida e envia. So em homologacao.
    // Nada fica "cancelada" sem a SEFAZ confirmar (registrado): duplicidade/resposta incerta deixam t.cancel_pendente e pedem "Verificar na SEFAZ".
    const ID_CANC = 'nfe-cancelar', ID_CCE = 'nfe-carta';
    const MSG_PRAZO = 'O cancelamento normal vale até 24 horas depois da autorização.';
    const MSG_FINANCEIRO = 'Confira o financeiro deste pedido.';
    const MSG_SEM_PERMISSAO = 'Você não tem permissão para emitir notas.';
    const MSG_PENDENTE = 'Há um cancelamento sem confirmação nesta NF-e. Use "Verificar na SEFAZ"; nada foi enviado.';
    const podeEmitir = () => typeof _nfPode === 'function' && _nfPode();
    const agoraData = () => new Date();

    // Por que NAO se pode mandar um evento agora (null = pode). tipo: 'cancelamento' | 'cce'.
    function bloqueioEvento(t, tipo) {
        if (!podeEmitir()) return MSG_SEM_PERMISSAO;
        if (!t) return MSG_PEDIDO_MUDOU;
        if (FiscalEmpresaCore.normalizarNfe(empresaCrua().emp.nfe).ambiente === 'producao') return MSG_PRODUCAO;
        if (t.status === 'cancelada') return tipo === 'cce' ? 'Nota cancelada: não aceita carta de correção.' : 'Esta NF-e já está cancelada.';
        if (t.status !== 'autorizada') return tipo === 'cce' ? 'Só é possível enviar carta de correção a uma NF-e autorizada.' : 'Só é possível cancelar uma NF-e autorizada.';
        if (t.cancel_pendente) return MSG_PENDENTE;
        if (tipo === 'cce' && NfeEventoCore.proximaCce(t) == null) return 'Esta NF-e já tem 20 cartas de correção (o máximo).';
        return null;
    }
    const protocoloDe = (t, ped) => {
        if (/^\d{15}$/.test(String(t.protocolo || ''))) return String(t.protocolo);
        const n = _nfNotas().find(x => ehNota(x) && x.chave === t.id);
        return n && /^\d{15}$/.test(String(n.protocolo || '')) ? String(n.protocolo) : '';
    };
    const textoRecusa = ap => ((ap.cStat ? ap.cStat + ' - ' : '') + (ap.xMotivo || ap.mensagem || '')).trim() || ap.mensagem;
    const iso = () => new Date().toISOString();

    // Mostra o contador "N / max (minimo min)" do campo.
    function contar(idTexto, idCont, min, max) {
        const ta = document.getElementById(idTexto), c = document.getElementById(idCont);
        if (!ta || !c) return;
        const n = ta.value.trim().length;
        c.textContent = n + ' / ' + max + ' caracteres (mínimo ' + min + ')';
        c.style.color = n < min || n > max ? '#F43927' : '';
    }
    const campoTexto = (idTexto, idCont, rotulo, linhas, min, max) => `<div class="form-group"><label for="${idTexto}">${rotulo}</label>
        <textarea id="${idTexto}" rows="${linhas}" maxlength="${max}" oninput="NfeEnvio.contar('${idTexto}','${idCont}',${min},${max})"></textarea>
        <div id="${idCont}" style="font-size:12px;margin-top:2px">0 / ${max} caracteres (mínimo ${min})</div></div>`;
    const mostrarErro = (id, texto) => { const e = document.getElementById(id); if (e) { e.textContent = texto; e.hidden = !texto; } };

    // Mantem as telas abertas em dia (historico do pedido, janela de notas do pedido, lista do Financeiro).
    function refrescar(pedidoId) {
        if (typeof NfseHistorico !== 'undefined') NfseHistorico.atualizar();
        if (pedidoId != null && document.getElementById('nf-janela') && typeof _nfRenderLista === 'function') _nfRenderLista(pedidoId);
        if (document.getElementById('nf-lista-janela') && typeof _nfListaFiltrar === 'function') _nfListaFiltrar();
    }
    function concluir(pedidoId, aviso) {
        ultimoAviso = aviso;
        refrescar(pedidoId);
        if (document.getElementById('nf-janela') && typeof toast === 'function') toast(aviso.texto, aviso.tipo === 'ok' ? 'success' : 'warning', 7000);
    }

    // Envia o evento ao servidor local: certificado, uma nova tentativa se o servidor reiniciou. -> { abortado, tipo, mensagem } | { retorno }
    async function enviarEvento(xml) {
        const uf = ufDe(empresaCrua().emp);
        let cert = await NfseServidor.garantirCertificado();
        if (!cert.ok) return { abortado: true, tipo: cert.motivo === 'cancelado' ? 'aviso' : 'erro', mensagem: (cert.mensagem || 'Não foi possível usar o certificado.') + ' Nada foi enviado.' };
        let resp = null;
        for (let tenta = 0; tenta < 2; tenta++) {
            resp = await chamar('evento', { uf, ambiente: AMBIENTE, xml, sha256: cert.sha256 }, 90000);
            if (tenta === 0 && resp.json && resp.json.erro === 'certificado_nao_carregado') {
                NfseServidor.esquecerLocal();
                cert = await NfseServidor.garantirCertificado();
                if (cert.ok) continue;
                return { abortado: true, tipo: 'aviso', mensagem: (cert.mensagem || 'Não foi possível usar o certificado.') + ' Nada foi enviado.' };
            }
            break;
        }
        if (resp.semResposta) return { retorno: { resultado: 'desconhecido', mensagem: resp.mensagem } };
        const j = resp.json || {};
        if (j.ok && j.resultado) return { retorno: j };
        return { retorno: { resultado: 'nao_enviado', mensagem: (j.mensagem || 'O servidor local recusou o evento.') + ' Nada foi enviado.' } };
    }

    // Leva o cancelamento para a nota em sc_nf (e a cria, se faltar, a partir do nfeProc guardado). Idempotente.
    function sincronizarNotaCancelada(ped, t) {
        if (!ped || !t || t.status !== 'cancelada' || typeof _nfNotas !== 'function') return null;
        if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        let n = _nfNotas().find(x => x && x.tipo === 'nfe' && x.chave === t.id && x.ambiente === t.ambiente);
        if (!n) { if (!t.xml_proc) return null; n = registrarAutorizada(ped, Object.assign({}, t, { status: 'autorizada' })); if (!n) return null; }
        if (n.status === 'cancelada') return n;
        const c = t.cancelamento || {};
        const antes = { status: n.status, ev: n.eventos.length, x: n.xml_cancelamento, p: n.protocolo_cancelamento, em: n.cancelada_em, j: n.cancelamento_justificativa };
        n.status = 'cancelada';
        n.xml_cancelamento = c.xml_proc || ''; n.protocolo_cancelamento = c.protocolo || ''; n.cancelada_em = c.dh || ''; n.cancelamento_justificativa = c.justificativa || '';
        n.eventos.push(_nfEvento('cancelada', 'NF-e cancelada na SEFAZ (homologação)' + (c.protocolo ? '. Protocolo ' + c.protocolo : '') + (c.justificativa ? '. Justificativa: ' + c.justificativa : '') + (c.xml_proc ? '' : ' (confirmado por consulta)') + '.'));
        if (typeof _gravarChaves === 'function' && !_gravarChaves(['sc_nf'], { silencioso: true })) {
            n.status = antes.status; n.eventos.length = antes.ev; n.xml_cancelamento = antes.x; n.protocolo_cancelamento = antes.p; n.cancelada_em = antes.em; n.cancelamento_justificativa = antes.j;
            if (typeof showAlert === 'function') showAlert('A nota foi cancelada na SEFAZ, mas não deu para atualizar o Financeiro. Abra as notas do pedido para sincronizar.', '⚠️');
            return null;
        }
        return n;
    }
    // A consulta mostrou a nota cancelada (sem termos o evento): guarda o que sabemos.
    function marcarCanceladaPorConsulta(t) {
        const pend = t.cancel_pendente || {};
        t.cancelamento = { status: 'cancelada', protocolo: pend.protocolo || '', dh: iso(), justificativa: pend.justificativa || '', xml_proc: '', confirmada_por_consulta: true };
        delete t.cancel_pendente;
    }

    // ---------- cancelar ----------
    function cancelar(pedidoId, chave) {
        recarregarPedidos();
        const t = tentativaDe(pedidoDe(pedidoId), chave);
        const bl = bloqueioEvento(t, 'cancelamento');
        if (bl) { showAlert(bl, '⚠️'); return; }
        const dentro = NfeEventoCore.prazoCancelamento(t.dh_recbto, agoraData()).dentro;
        _nfJanela(ID_CANC, 'Cancelar NF-e nº ' + esc(t.numero) + ' na SEFAZ', `
            <p id="nfe-canc-prazo" style="font-size:13px">${esc(MSG_PRAZO)}${dentro === false ? ' <strong>O prazo já passou: a SEFAZ pode recusar, e a resposta dela é mostrada como veio.</strong>' : ''}</p>
            <p style="font-size:13px">Homologação: o cancelamento vai para a SEFAZ de testes. Depois de cancelada, a NF-e não aceita carta de correção.</p>
            ${campoTexto('nfe-canc-just', 'nfe-canc-cont', 'Justificativa do cancelamento (obrigatória)', 3, 15, 255)}
            <div class="nf-erro" id="nfe-canc-msg" hidden></div>
            <div class="nf-rodape">
                <button type="button" class="btn btn-outline" onclick="_nfFechar('${ID_CANC}')">Voltar</button>
                <button type="button" class="btn btn-danger" id="nfe-canc-ok" onclick="NfeEnvio.confirmarCancelar(${esc(JSON.stringify(pedidoId))}, ${esc(JSON.stringify(chave))})">Cancelar na SEFAZ</button>
            </div>`, 560);
    }
    async function confirmarCancelar(pedidoId, chave) {
        if (emVoo) return;
        const erro = x => mostrarErro('nfe-canc-msg', x);
        const just = ((document.getElementById('nfe-canc-just') || {}).value || '').trim();
        recarregarPedidos();
        const t0 = tentativaDe(pedidoDe(pedidoId), chave);
        const bl = bloqueioEvento(t0, 'cancelamento');
        if (bl) { erro(bl); return; }
        const montado = NfeEventoCore.montarCancelamento({ chave, cnpj: chave.slice(6, 20), nProt: protocoloDe(t0), justificativa: just, nSeq: 1, dhEvento: agoraData(), dhRecbto: t0.dh_recbto });
        if (montado.erros) { erro(montado.erros.join(' ')); return; }
        erro('');
        emVoo = true;
        const ok = document.getElementById('nfe-canc-ok'); if (ok) ok.disabled = true;
        try {
            const env = await enviarEvento(montado.xml);
            if (env.abortado) { erro(env.mensagem); return; }
            // relê o pedido: outra aba pode ter gravado durante o envio
            recarregarPedidos();
            const ped = pedidoDe(pedidoId);
            const t = ped && tentativaDe(ped, chave);
            if (!t) { erro(MSG_PEDIDO_MUDOU); return; }
            if (t.status === 'autorizada') registrarAutorizada(ped, t);   // a nota existe antes de virar cancelada
            const copia = JSON.stringify(t);
            const ap = NfeEventoCore.aplicarCancelamento(t, env.retorno, agoraData(), just);
            if (!ap.gravou) {
                if (ap.motivo === 'duplicidade' || ap.motivo === 'desconhecido') {
                    t.cancel_pendente = { justificativa: just, protocolo: protocoloDe(t), resultado: ap.motivo, mensagem: ap.mensagem, em: iso() };
                    gravarPedido();
                    _nfFechar(ID_CANC);
                    concluir(pedidoId, { tipo: 'aviso', texto: ap.mensagem + ' Clique em "Verificar na SEFAZ" para confirmar se a NF-e foi cancelada.' });
                    return;
                }
                erro(textoRecusa(ap));
                return;
            }
            delete t.cancel_pendente;
            if (!gravarPedido()) {
                Object.keys(t).forEach(k => delete t[k]); Object.assign(t, JSON.parse(copia));
                t.cancel_pendente = { justificativa: just, protocolo: protocoloDe(t), resultado: 'desconhecido', mensagem: 'A SEFAZ registrou o cancelamento, mas não foi possível guardá-lo neste navegador.', em: iso() };
                gravarPedido();
                _nfFechar(ID_CANC);
                concluir(pedidoId, { tipo: 'aviso', texto: 'A SEFAZ registrou o cancelamento, mas não foi possível guardá-lo neste navegador. Clique em "Verificar na SEFAZ".' });
                return;
            }
            const sincronizada = sincronizarNotaCancelada(ped, t);
            _nfFechar(ID_CANC);
            if (!sincronizada) { concluir(pedidoId, { tipo: 'erro', texto: 'A nota foi cancelada na SEFAZ, mas não deu para atualizar o Financeiro. Abra as notas do pedido para sincronizar.' }); return; }
            concluir(pedidoId, { tipo: 'ok', texto: 'NF-e nº ' + t.numero + ' cancelada na SEFAZ (homologação). ' + MSG_FINANCEIRO });
        } catch (e) { erro('Não foi possível cancelar agora. Tente de novo em instantes.'); }
        finally { emVoo = false; const b = document.getElementById('nfe-canc-ok'); if (b) b.disabled = false; }
    }

    // ---------- verificar o cancelamento na SEFAZ (so consulta; nunca reenvia) ----------
    async function verificarCancelamento(pedidoId, chave) {
        if (emVoo) return;
        emVoo = true;
        document.querySelectorAll('.nfe-verificar-canc').forEach(b => { b.disabled = true; });
        let aviso;
        try { aviso = await verificarCancelamentoAgora(pedidoId, chave); }
        catch (e) { aviso = { tipo: 'erro', texto: 'Não foi possível consultar a SEFAZ agora.' }; }
        finally { emVoo = false; }
        concluir(pedidoId, aviso);
    }
    async function verificarCancelamentoAgora(pedidoId, chave) {
        if (!podeEmitir()) return { tipo: 'erro', texto: MSG_SEM_PERMISSAO };
        recarregarPedidos();
        const t = tentativaDe(pedidoDe(pedidoId), chave);
        if (!t) return { tipo: 'erro', texto: 'NF-e não encontrada neste pedido.' };
        if (t.status === 'cancelada') return { tipo: 'ok', texto: 'A NF-e nº ' + t.numero + ' já está cancelada. ' + MSG_FINANCEIRO };
        if (t.status !== 'autorizada' || !t.cancel_pendente) return { tipo: 'aviso', texto: 'Esta NF-e não tem cancelamento a verificar.' };
        const cert = await NfseServidor.garantirCertificado();
        if (!cert.ok) return { tipo: cert.motivo === 'cancelado' ? 'aviso' : 'erro', texto: (cert.mensagem || '') + ' Nada foi consultado.' };
        const r = await consultarTentativa(t, ufDe(empresaCrua().emp), cert.sha256, pedidoId);
        recarregarPedidos();
        const f = tentativaDe(pedidoDe(pedidoId), chave);
        if (f && f.status === 'cancelada') return { tipo: 'ok', texto: 'A SEFAZ confirmou: a NF-e nº ' + f.numero + ' está cancelada. ' + MSG_FINANCEIRO };
        if (r === null || !f || f.status !== 'autorizada') return { tipo: 'aviso', texto: (t.mensagem || 'Não foi possível confirmar na SEFAZ agora. Tente de novo em instantes.') + ' Nada foi reenviado.' };
        // a SEFAZ ainda mostra autorizada: libera cancelar de novo (reenviar o evento 1 e seguro: se ele existir, a SEFAZ responde 573 outra vez)
        delete f.cancel_pendente; gravarPedido();
        return { tipo: 'aviso', texto: 'A SEFAZ ainda mostra a nota autorizada. Você pode tentar cancelar de novo.' };
    }

    // ---------- carta de correcao ----------
    function carta(pedidoId, chave) {
        recarregarPedidos();
        const t = tentativaDe(pedidoDe(pedidoId), chave);
        const bl = bloqueioEvento(t, 'cce');
        if (bl) { showAlert(bl, '⚠️'); return; }
        const pc = NfeEventoCore.proximaCce(t);
        const seq = pc.seq;
        _nfJanela(ID_CCE, 'Carta de correção — NF-e nº ' + esc(t.numero), `
            <p id="nfe-cce-seq" style="font-size:13px"><strong>Carta nº ${seq}</strong> desta NF-e (até 20; a última enviada é a que vale).${pc.retentativa ? ' <strong id="nfe-cce-retentativa">Nova tentativa: a SEFAZ não confirmou o envio anterior. O mesmo texto e o mesmo número são reenviados.</strong>' : ''}</p>
            <h4 class="nf-sub">Condições de uso</h4>
            <p id="nfe-cce-cond" style="font-size:12px;overflow-wrap:anywhere">${esc(NfeEventoCore.COND_USO)}</p>
            ${campoTexto('nfe-cce-texto', 'nfe-cce-cont', 'Correção (o que está errado e como deve ficar)', 5, 15, 1000)}
            <div class="nf-erro" id="nfe-cce-msg" hidden></div>
            <div class="nf-rodape">
                <button type="button" class="btn btn-outline" onclick="_nfFechar('${ID_CCE}')">Voltar</button>
                <button type="button" class="btn btn-success" id="nfe-cce-ok" onclick="NfeEnvio.confirmarCarta(${esc(JSON.stringify(pedidoId))}, ${esc(JSON.stringify(chave))})">Enviar carta de correção</button>
            </div>`, 640);
        if (pc.retentativa) { const ta = document.getElementById('nfe-cce-texto'); ta.value = pc.texto; ta.readOnly = true; contar('nfe-cce-texto', 'nfe-cce-cont', 15, 1000); }
    }
    async function confirmarCarta(pedidoId, chave) {
        if (emVoo) return;
        const erro = x => mostrarErro('nfe-cce-msg', x);
        const textoDigitado = ((document.getElementById('nfe-cce-texto') || {}).value || '').trim();
        recarregarPedidos();
        const t0 = tentativaDe(pedidoDe(pedidoId), chave);
        const bl = bloqueioEvento(t0, 'cce');
        if (bl) { erro(bl); return; }
        const pc = NfeEventoCore.proximaCce(t0);
        const seq = pc.seq;
        const texto = pc.retentativa ? pc.texto : textoDigitado;
        const montado = NfeEventoCore.montarCce({ chave, cnpj: chave.slice(6, 20), correcao: texto, nSeq: seq, dhEvento: agoraData(), dhRecbto: t0.dh_recbto });
        if (montado.erros) { erro(montado.erros.join(' ')); return; }
        erro('');
        emVoo = true;
        const ok = document.getElementById('nfe-cce-ok'); if (ok) ok.disabled = true;
        try {
            const env = await enviarEvento(montado.xml);
            if (env.abortado) { erro(env.mensagem); return; }
            recarregarPedidos();
            const ped = pedidoDe(pedidoId);
            const t = ped && tentativaDe(ped, chave);
            if (!t) { erro(MSG_PEDIDO_MUDOU); return; }
            if (t.status === 'autorizada') registrarAutorizada(ped, t);
            const copia = JSON.stringify(t);
            const dup = env.retorno.resultado === 'duplicidade';
            const ap = dup ? NfeEventoCore.aplicarCceDuplicidade(t, texto, agoraData(), seq) : NfeEventoCore.aplicarCce(t, env.retorno, texto, agoraData(), seq);
            if (!ap.gravou) {
                if (ap.motivo === 'desconhecido') {   // pode ter sido registrada: a proxima tentativa reusa o numero e o texto
                    NfeEventoCore.marcarCcePendente(t, seq, texto, agoraData());
                    gravarPedido();
                    _nfFechar(ID_CCE);
                    concluir(pedidoId, { tipo: 'aviso', texto: 'Não foi possível saber se a SEFAZ registrou a carta nº ' + seq + '. Clique em "Carta de correção" de novo: o mesmo número e o mesmo texto serão reenviados.' });
                    return;
                }
                if (copia !== JSON.stringify(t)) gravarPedido();   // rejeitada: a pendencia (se havia) saiu
                erro(textoRecusa(ap));
                if (pc.retentativa) { _nfFechar(ID_CCE); concluir(pedidoId, { tipo: 'aviso', texto: 'A SEFAZ recusou a carta nº ' + seq + ': ' + textoRecusa(ap) + ' Escreva uma nova carta.' }); }
                return;
            }
            if (!gravarPedido()) {
                Object.keys(t).forEach(k => delete t[k]); Object.assign(t, JSON.parse(copia));
                erro('A SEFAZ registrou a carta nº ' + seq + ', mas não foi possível guardá-la neste navegador. Libere espaço e consulte o portal da SEFAZ.');
                return;
            }
            const n = _nfNotas().find(x => ehNota(x) && x.chave === chave);
            if (n) {
                const antes = n.eventos.length;
                n.eventos.push(_nfEvento('carta', 'Carta de correção nº ' + seq + (dup ? ' registrada na SEFAZ (sem o XML aqui)' : ' registrada na SEFAZ (homologação). Protocolo ' + (ap.cce.protocolo || '—')) + '. Texto: ' + ap.cce.texto));
                _nfGravar(() => { n.eventos.length = antes; });
            }
            _nfFechar(ID_CCE);
            concluir(pedidoId, { tipo: 'ok', texto: 'Carta de correção nº ' + seq + ' registrada na SEFAZ (homologação)' + (dup ? ', sem o XML aqui (a SEFAZ já a tinha)' : '') + '.' });
        } catch (e) { erro('Não foi possível enviar a carta agora. Tente de novo em instantes.'); }
        finally { emVoo = false; const b = document.getElementById('nfe-cce-ok'); if (b) b.disabled = false; }
    }

    const cceDe = (pedidoId, chave, seq) => { recarregarPedidos(); const t = tentativaDe(pedidoDe(pedidoId), chave); return { t, c: t && (t.cces || []).find(x => Number(x.seq) === Number(seq)) }; };
    // cceHtml devolve um documento inteiro: aqui o CSS dele e limitado a um bloco (body/table/th... nao vazam para a tela do sistema).
    function cceParaModal(html) {
        const css = (/<style>([\s\S]*?)<\/style>/.exec(html) || [])[1] || '';
        const corpo = (/<body>([\s\S]*)<\/body>/.exec(html) || [, html])[1];
        const escopo = css.replace(/(^|\})\s*([^{}]+)\{/g, (m, a, sel) => a + sel.split(',').map(s => { s = s.trim(); return s === 'body' ? '.cce-doc' : '.cce-doc ' + s; }).join(',') + '{');
        return '<style>' + escopo + '</style><div class="cce-doc">' + corpo + '</div>';
    }
    function verCarta(pedidoId, chave, seq) {
        const { t, c } = cceDe(pedidoId, chave, seq);
        if (!c) { if (typeof toast === 'function') toast('Carta de correção não encontrada.', 'warning'); return; }
        const emp = empresaCrua().emp;
        const html = cceParaModal(NfeEventoCore.cceHtml({ tentativa: t, cce: c, empresa: { razao_social: emp.razao_social || emp.nome_fantasia || '', cnpj: emp.cnpj || '' } }));
        const titulo = 'Carta de correção nº ' + c.seq + ' — NF-e nº ' + t.numero;
        abrirDocModal(html, titulo, '', envioDocumentoInterno(titulo, 'CCe-NFe-' + t.numero + '-' + c.seq));
        // sem :has() no CSS o documento ficaria atras das janelas de notas: sobe o z-index na mao (fecharDocModal limpa)
        const ov = document.getElementById('doc-modal-overlay');
        if (ov && document.querySelector('.nf-overlay')) ov.style.zIndex = '9999';
    }
    function baixarCarta(pedidoId, chave, seq) {
        const { c } = cceDe(pedidoId, chave, seq);
        if (!c || !c.xml_proc) { if (typeof toast === 'function') toast('Esta carta não tem XML guardado.', 'warning'); return; }
        baixarArquivo(c.xml_proc, 'NFe' + chave + '-cce-' + String(c.seq).padStart(2, '0') + '-procEventoNFe.xml');
    }
    function baixarXmlCancelamento(pedidoId, chave) {
        recarregarPedidos();
        const t = tentativaDe(pedidoDe(pedidoId), chave);
        const x = t && t.cancelamento && t.cancelamento.xml_proc;
        if (!x) { if (typeof toast === 'function') toast('Esta nota não tem o XML do cancelamento guardado.', 'warning'); return; }
        baixarArquivo(x, 'NFe' + chave + '-canc-procEventoNFe.xml');
    }

    return { emitirDe, corrigir, cancelar, confirmarCancelar, verificarCancelamento, carta, confirmarCarta, verCarta, baixarCarta, baixarXmlCancelamento, contar, emitir, htmlTentativa, buscarXml, baixarXml, verDanfe, registrarAutorizada, conciliar, bloco, ehNota, limparAviso, verificar, detalhes, resolver, confirmarResolver, MSG_PRODUCAO, VERSAO };
})();
