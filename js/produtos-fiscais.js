'use strict';
// Tela "Gerenciar produtos fiscais" (Configurar Empresa > Configuracao Fiscal > Configurar NF-e).
// As regras ficam em ProdutosFiscaisCore; aqui so a tela. Dados em sc_empresa.produtos_fiscais = { itens: [...] }.
// Nenhum codigo ou aliquota vem preenchido: quem classifica e o contador.
(function (raiz) {

    const PC = raiz.ProdutosFiscaisCore;
    const FC = raiz.FiscalEmpresaCore;
    const TC = raiz.TabelasFiscaisCore;
    const SF = raiz.SeletorFiscal;
    const versaoTabelas = (() => { const sc = document.currentScript; const m = sc && /[?&]v=([^&]+)/.exec(sc.src || ''); return m ? decodeURIComponent(m[1]) : ''; })();
    const el = id => document.getElementById(id);
    const t = v => String(v == null ? '' : v).trim();
    const esc = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const lerEmpresa = () => (typeof getEmpresa === 'function' ? getEmpresa() : JSON.parse(localStorage.getItem('sc_empresa') || '{}'));
    const regime = () => (FC ? FC.dadosFiscais(lerEmpresa()).regime : '');
    const lerEstado = () => PC.normalizarEstado(lerEmpresa().produtos_fiscais);
    const persianasDoEstoque = () => (typeof db !== 'undefined' && db && Array.isArray(db.persianas) ? db.persianas : []);
    const materiais = () => (typeof db !== 'undefined' && db && Array.isArray(db.materiais) ? db.materiais : []);

    const ICMS_ALIQ = ['00', '10', '20', '51', '70', '90'];
    const ICMS_RED = ['20', '70'];
    const IPI_ALIQ = ['00', '49', '50', '99'];
    // ST ainda nao suportada (a Task 10 reescreve o formulario): CSOSN 201/202/203, CST 10/30/70
    const temST = (i, regime) => { const tb = PC.tabelaIcms(regime), c = i.icms.cod; return tb === 'csosn' ? ['201', '202', '203'].includes(c) : tb === 'cst' ? ['10', '30', '70'].includes(c) : false; };
    const ESTRUTURAIS = ['pf-icms-cod', 'pf-ipi-usa', 'pf-ipi-cst', 'pf-pis-cst', 'pf-cofins-cst', 'pf-usa-produto'];

    let rasc = null;       // rascunho em edicao (item) ou null
    let novoItem = false;  // o rascunho ainda nao foi salvo
    let marcado = null;    // escolha explicita da caixa de conferencia (null = segue a assinatura)
    let seqCarga = 0;      // descarta resposta de carga antiga (abrir/atualizarResumo chamados em sequencia)
    let seletores = [];    // seletores fiscais do formulario atual (montados depois do innerHTML)

    // ---------- tabelas oficiais ----------
    // Carrega as tabelas que a validacao consulta (inclui o NCM, grande). Falha nao quebra: as pendencias mostram "Nao foi possivel carregar".
    function garantirTabelas() {
        if (!TC) return Promise.resolve({ ok: false, faltando: [] });
        return TC.carregar(PC.tabelasDoRegime(regime()), { versao: versaoTabelas });
    }
    const TEXTO_CARREGANDO = 'Carregando tabelas fiscais…';
    const avisoTabelas = () => (TC ? PC.tabelasFaltando(PC.tabelasDoRegime(regime())) : []);

    // ---------- gravacao ----------
    function gravar(estado) {
        try {
            localStorage.setItem('sc_empresa', JSON.stringify({ ...lerEmpresa(), produtos_fiscais: estado }));
            return true;
        } catch (e) {
            if (typeof showAlert === 'function') showAlert('Não foi possível salvar: o armazenamento do navegador está cheio.', '⚠️');
            return false;
        }
    }
    // Garante cortina + um produto por modelo de persiana; grava so quando mudou.
    function sincronizado() {
        const atual = lerEstado();
        const r = PC.sincronizar(atual, PC.modelosDasPersianas(persianasDoEstoque()));
        if (r.mudou) gravar(r.estado);
        return r.estado;
    }
    const modeloNoEstoque = item => {
        const chaves = PC.modelosDasPersianas(persianasDoEstoque()).map(m => m.chave);
        return item.tipo !== 'persiana' || chaves.includes(PC.chaveModelo(item.chave));
    };

    // ---------- apresentacao ----------
    const fmtData = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('pt-BR'); };
    function badge(s) {
        const m = { pendente: ['pf-sit-pendente', '⚠ Pendente'], falta_conferir: ['pf-sit-falta', '⏳ Falta conferir'], conferido: ['pf-sit-ok', '✔ Conferido'] }[s];
        return '<span class="pf-sit ' + m[0] + '">' + m[1] + '</span>';
    }
    const TIPOS = { cortina: 'Cortina', persiana: 'Persiana', avulso: 'Avulso' };

    function resumoTexto(estado) {
        const r = PC.resumo(estado, regime());
        let s = r.total + (r.total === 1 ? ' produto' : ' produtos') + ' · ' + r.pendentes + (r.pendentes === 1 ? ' pendente' : ' pendentes');
        if (r.falta_conferir) s += ' · ' + r.falta_conferir + ' falta' + (r.falta_conferir === 1 ? '' : 'm') + ' conferir';
        return s;
    }
    function atualizarResumo() {
        const estado = sincronizado();
        const e = el('nfe-produtos-resumo');
        if (!e) return estado;
        const meu = ++seqCarga;
        e.textContent = TEXTO_CARREGANDO;
        garantirTabelas().then(() => { if (meu === seqCarga || !el('pf-carregando')) e.textContent = resumoTexto(lerEstado()); });
        return estado;
    }

    function renderLista(estado) {
        const alvo = el('pf-lista');
        if (!alvo) return;
        const rg = regime();
        const linhas = PC.ordenar(estado.itens).map(i => {
            const s = PC.situacao(i, estado, rg);
            const usa = i.usa_produto !== '' ? PC.normalizarItem(estado.itens.find(o => o.id === i.usa_produto) || {}) : null;
            const notas = [];
            if (!modeloNoEstoque(i)) notas.push('nenhuma persiana com este modelo');
            if (i.usa_produto !== '') notas.push('usa a classificação de: ' + (usa && usa.nome ? usa.nome : '(produto removido)'));
            if (PC.faltaCativSn(i, estado, rg)) notas.push('Falta o código de atividade do Simples (cAtivSN): escolha-o no produto e confira de novo.');
            const quem = s === 'conferido' && i.conferido && i.usa_produto === '' ? '<div class="nf-dica">por ' + esc(i.conferido.por) + ' em ' + esc(fmtData(i.conferido.em)) + '</div>' : '';
            const cfop = i.usa_produto !== '' ? '' : [i.cfop_interno, i.cfop_externo].filter(Boolean).join(' / ');
            return '<tr data-id="' + esc(i.id) + '">'
                + '<td><strong>' + esc(i.nome) + '</strong>' + notas.map(n => '<div class="nf-dica">' + esc(n) + '</div>').join('') + '</td>'
                + '<td>' + esc(TIPOS[i.tipo] || '') + '</td>'
                + '<td>' + esc(i.usa_produto !== '' ? '' : i.ncm) + '</td>'
                + '<td>' + esc(cfop) + '</td>'
                + '<td>' + badge(s) + quem + '</td>'
                + '<td style="white-space:nowrap"><button type="button" class="btn btn-outline btn-sm" data-pf-editar="' + esc(i.id) + '">Editar</button>'
                + (i.tipo === 'avulso' ? ' <button type="button" class="btn btn-outline btn-sm" data-pf-excluir="' + esc(i.id) + '">Excluir</button>' : '') + '</td></tr>';
        }).join('');
        const falhas = avisoTabelas();
        const banner = falhas.length ? '<div id="pf-aviso-tabelas" style="color:#F43927;font-size:13px;margin-bottom:8px">' + falhas.map(m => esc(m)).join('<br>') + '</div>' : '';
        alvo.innerHTML = banner + '<table class="pf-tabela"><thead><tr><th>Produto</th><th>Tipo</th><th>NCM</th><th>CFOP</th><th>Situação</th><th></th></tr></thead><tbody>' + linhas + '</tbody></table>';
    }

    // ---------- formulario ----------
    function campo(id, rotulo, valor, extra) {
        return '<div class="form-group"><label for="' + id + '">' + esc(rotulo) + '</label><input type="text" id="' + id + '" value="' + esc(valor) + '" ' + (extra || '') + '></div>';
    }
    // seletor fiscal com busca (tabela oficial): so o espaco aqui; o SeletorFiscal e montado depois do innerHTML (ver montarSeletores)
    function sfCampo(id, tabela, rotulo, valor, extra) {
        seletores.push(Object.assign({ id, tabela, rotulo, valor }, extra || {}));
        return '<div class="form-group" id="' + id + '-box"></div>';
    }
    const filtroCclass = cst => c => c.cst === cst && TC.indAtivo(c.ind_nfe);
    function specCclass(cst, valor) {
        return { id: 'pf-cclasstrib', tabela: 'cclasstrib', rotulo: 'cClassTrib (6 dígitos)', valor, filtro: filtroCclass(cst),
            vazio: cst === '' ? 'Escolha antes o CST do IBS/CBS' : 'Digite o código ou parte da descrição' };
    }
    function montarSeletores() {
        if (!SF) return;
        seletores.forEach(sp => {
            const box = el(sp.id + '-box');
            if (box) SF.montar(box, sp);
        });
    }
    function seletor(id, rotulo, opcoes, valor, vazio) {
        const lst = opcoes.slice();
        if (valor !== '' && !lst.some(o => o.v === valor)) lst.push({ v: valor, l: valor + ' — não vale para o regime atual' });
        return '<div class="form-group"><label for="' + id + '">' + esc(rotulo) + '</label><select id="' + id + '">'
            + (vazio ? '<option value="">' + esc(vazio) + '</option>' : '')
            + lst.map(o => '<option value="' + esc(o.v) + '"' + (o.v === valor ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('')
            + '</select></div>';
    }

    function htmlFiscal(i) {
        seletores = [];
        const tab = PC.tabelaIcms(regime());
        let h = '<h4 class="pf-sec">Identificação</h4><div class="form-row">'
            + campo('pf-descricao', 'Descrição na nota', i.descricao, 'maxlength="120"')
            + campo('pf-unidade', 'Unidade comercial (ex.: UN, M2)', i.unidade, 'maxlength="6"')
            + campo('pf-unidade-trib', 'Unidade tributável (se diferente)', i.unidade_trib, 'maxlength="6"') + '</div>'
            + '<div class="form-row">' + sfCampo('pf-ncm', 'ncm', 'NCM (8 dígitos)', i.ncm)
            + sfCampo('pf-cest', 'cest', 'CEST (7 dígitos, opcional)', i.cest)
            + sfCampo('pf-origem', 'origem', 'Origem da mercadoria', i.origem) + '</div>'
            + '<div class="form-row">' + sfCampo('pf-cfop-int', 'cfop', 'CFOP dentro do estado (começa com 5)', i.cfop_interno, { filtro: c => /^5/.test(c.codigo) })
            + sfCampo('pf-cfop-ext', 'cfop', 'CFOP fora do estado (começa com 6)', i.cfop_externo, { filtro: c => /^6/.test(c.codigo) }) + '</div>';

        h += '<h4 class="pf-sec">ICMS</h4>';
        if (!tab) {
            h += '<div class="nf-dica" id="pf-aviso-regime">Escolha o regime tributário em Dados fiscais da empresa.</div>';
        } else {
            h += '<div class="form-row">' + sfCampo('pf-icms-cod', tab === 'csosn' ? 'csosn' : 'cst_icms', tab === 'csosn' ? 'CSOSN do ICMS' : 'CST do ICMS', i.icms.cod);
            if (tab === 'csosn' && ['101', '201'].includes(i.icms.cod)) h += campo('pf-cred-sn', '% de crédito do Simples', i.icms.p_cred_sn, 'inputmode="decimal"');
            if (tab === 'cst' && ICMS_ALIQ.includes(i.icms.cod)) h += campo('pf-icms-aliq', '% de ICMS', i.icms.p_icms, 'inputmode="decimal"');
            if (tab === 'cst' && ICMS_RED.includes(i.icms.cod)) h += campo('pf-icms-red', '% de redução da base de cálculo', i.icms.p_red_bc, 'inputmode="decimal"');
            h += '</div>';
            if (PC.exigeCativSn(regime()) || regime() === 'mei') {
                h += '<div class="form-row">' + seletor('pf-cativ-sn', 'Código de atividade do Simples Nacional (cAtivSN)', PC.CATIV_SN, i.cativ_sn, 'Escolha…') + '</div>'
                    + '<div class="nf-dica" id="pf-dica-cativ">A NF-e do Simples Nacional leva este código em cada item. Produtos já conferidos antes dele existir precisam escolher o código e ser conferidos de novo.</div>';
            }
            if (temST(i, regime())) h += '<div class="nf-dica" id="pf-aviso-st">Os valores da substituição tributária são informados na emissão.</div>';
        }

        h += '<h4 class="pf-sec">IPI</h4>'
            + '<label class="pf-check"><input type="checkbox" id="pf-ipi-usa"' + (i.ipi.usa ? ' checked' : '') + '> Este produto tem IPI</label>';
        if (i.ipi.usa) {
            h += '<div class="form-row">' + sfCampo('pf-ipi-cst', 'cst_ipi', 'CST do IPI', i.ipi.cst)
                + campo('pf-ipi-enq', 'Código de enquadramento (3 dígitos)', i.ipi.enq, 'maxlength="3" inputmode="numeric"');
            if (IPI_ALIQ.includes(i.ipi.cst)) h += campo('pf-ipi-aliq', '% de IPI', i.ipi.aliq, 'inputmode="decimal"');
            h += '</div>';
        }

        [['PIS', 'pis', i.pis], ['COFINS', 'cofins', i.cofins]].forEach(([nome, k, bl]) => {
            const cst = bl.cst, aliq = cst === '03' ? bl.v_aliq_prod : bl.aliq;
            h += '<h4 class="pf-sec">' + nome + '</h4><div class="form-row">' + sfCampo('pf-' + k + '-cst', 'cst_pis_cofins', 'CST do ' + nome, cst);
            if (cst === '01' || cst === '02') h += campo('pf-' + k + '-aliq', '% de ' + nome, aliq, 'inputmode="decimal"');
            if (cst === '03') h += campo('pf-' + k + '-aliq', 'R$ por unidade de ' + nome, aliq, 'inputmode="decimal"');
            h += '</div>';
        });

        h += '<h4 class="pf-sec">IBS/CBS (Reforma Tributária, opcional)</h4><div class="form-row">'
            + sfCampo('pf-ibs-cst', 'cst_ibscbs', 'CST do IBS/CBS (3 dígitos)', i.ibscbs_cst)
            + (seletores.push(specCclass(i.ibscbs_cst, i.cclasstrib)), '<div class="form-group" id="pf-cclasstrib-box"></div>') + '</div>'
            + '<div class="nf-dica">Se preencher um, precisa dos dois.</div>';
        return h;
    }

    function renderForm() {
        const card = el('pf-form-card');
        const f = el('pf-form');
        if (!card || !f) return;
        if (!rasc) { card.style.display = 'none'; f.innerHTML = ''; seletores = []; return; }
        card.style.display = '';
        const estado = lerEstado();
        const i = rasc;
        seletores = [];
        let h = '<h4 style="margin:0 0 6px" id="pf-titulo">' + (novoItem ? 'Novo produto fiscal' : esc(i.nome)) + '</h4>';
        if (!novoItem) h += '<div class="nf-dica" style="margin-bottom:8px">Situação: <span id="pf-situacao">' + badge(PC.situacao(i, estado, regime())) + '</span></div>';
        if (!modeloNoEstoque(i)) h += '<div class="nf-dica" id="pf-sem-estoque">nenhuma persiana com este modelo</div>';
        if (i.tipo === 'avulso') {
            h += '<div class="form-row">' + campo('pf-nome', 'Nome do produto', i.nome, 'maxlength="80"')
                + '<div class="form-group"><label for="pf-material">Material do estoque (opcional)</label><select id="pf-material"><option value="">Nenhum</option>'
                + (() => {
                    const lst = materiais().map(m => ({ v: String(m.id), l: t(m.nome) || ('Material ' + m.id) }));
                    if (i.material_id !== '' && !lst.some(o => o.v === i.material_id)) lst.push({ v: i.material_id, l: '(material removido)' });
                    return lst.sort((a, b) => a.l.localeCompare(b.l, 'pt-BR')).map(o => '<option value="' + esc(o.v) + '"' + (o.v === i.material_id ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('');
                })() + '</select></div></div>';
        }
        if (i.tipo === 'persiana') {
            const alvos = PC.ordenar(estado.itens.filter(o => o.id !== i.id && t(o.usa_produto) === '')).map(o => ({ v: o.id, l: o.nome }));
            h += seletor('pf-usa-produto', 'Usar a classificação de', alvos, i.usa_produto, 'Esta persiana tem classificação própria');
        }
        h += i.usa_produto !== '' ? '' : htmlFiscal(i);
        h += '<div id="pf-msg" role="status" aria-live="polite"></div>';
        h += '<div style="display:flex;gap:10px;align-items:center;margin-top:12px">'
            + '<button type="button" class="btn btn-primary" id="pf-salvar" data-pf-acao="salvar">Salvar produto fiscal</button>'
            + '<button type="button" class="btn btn-outline" id="pf-cancelar" data-pf-acao="fechar">Fechar</button></div>';
        f.innerHTML = h;
        montarSeletores();
        atualizarStatus();
    }

    // le o formulario para um item (campos escondidos voltam vazios; com "usar a classificacao de" mantem os proprios)
    function lerForm() {
        const base = PC.normalizarItem(rasc);
        const v = id => { const e = el(id); return e ? e.value : ''; };
        const dig = id => v(id).replace(/\D/g, '');
        const sel = el('pf-usa-produto');
        if (sel) base.usa_produto = sel.value;
        if (base.tipo === 'avulso') { base.nome = t(v('pf-nome')); base.material_id = v('pf-material'); }
        if (!el('pf-descricao')) return base;   // classificacao de outro produto: sem campos proprios na tela
        const ipiUsa = !!(el('pf-ipi-usa') && el('pf-ipi-usa').checked);
        const cstPis = v('pf-pis-cst'), cstCof = v('pf-cofins-cst');
        Object.assign(base, {
            descricao: t(v('pf-descricao')), unidade: t(v('pf-unidade')), unidade_trib: t(v('pf-unidade-trib')),
            ncm: dig('pf-ncm'), cest: dig('pf-cest'), origem: v('pf-origem'), cfop_interno: dig('pf-cfop-int'), cfop_externo: dig('pf-cfop-ext'),
            icms: Object.assign({}, base.icms, { cod: v('pf-icms-cod'), p_icms: t(v('pf-icms-aliq')), p_red_bc: t(v('pf-icms-red')), p_cred_sn: t(v('pf-cred-sn')) }),
            ipi: Object.assign({}, base.ipi, { usa: ipiUsa, cst: ipiUsa ? v('pf-ipi-cst') : '', enq: ipiUsa ? dig('pf-ipi-enq') : '', aliq: ipiUsa ? t(v('pf-ipi-aliq')) : '' }),
            pis: Object.assign({}, base.pis, { cst: cstPis, aliq: cstPis === '03' ? '' : t(v('pf-pis-aliq')), v_aliq_prod: cstPis === '03' ? t(v('pf-pis-aliq')) : '' }),
            cofins: Object.assign({}, base.cofins, { cst: cstCof, aliq: cstCof === '03' ? '' : t(v('pf-cofins-aliq')), v_aliq_prod: cstCof === '03' ? t(v('pf-cofins-aliq')) : '' }),
            ibscbs_cst: dig('pf-ibs-cst'), cclasstrib: dig('pf-cclasstrib')
        });
        if (el('pf-cativ-sn')) base.cativ_sn = v('pf-cativ-sn');
        // o que a tela escondeu (porque o codigo escolhido nao pede) nao fica guardado
        const tab = PC.tabelaIcms(regime());
        if (!(tab === 'csosn' && ['101', '201'].includes(base.icms.cod))) base.icms.p_cred_sn = '';
        if (!(tab === 'cst' && ICMS_ALIQ.includes(base.icms.cod))) base.icms.p_icms = '';
        if (!(tab === 'cst' && ICMS_RED.includes(base.icms.cod))) base.icms.p_red_bc = '';
        if (!['01', '02', '03'].includes(base.pis.cst)) { base.pis.aliq = ''; base.pis.v_aliq_prod = ''; }
        if (!['01', '02', '03'].includes(base.cofins.cst)) { base.cofins.aliq = ''; base.cofins.v_aliq_prod = ''; }
        if (base.ipi.usa && !IPI_ALIQ.includes(base.ipi.cst)) base.ipi.aliq = '';
        return base;
    }
    const comRascunho = item => PC.salvarItem(lerEstado(), item);

    // pendencias e caixa de conferencia (so quando nao ha pendencias)
    function atualizarStatus() {
        const m = el('pf-msg');
        if (!m || !rasc) return;
        const item = PC.normalizarItem(rasc);
        const estado = comRascunho(item);
        const pend = PC.pendencias(item, estado, regime());
        let h = '';
        if (pend.length) {
            h += '<div id="pf-pendencias" style="color:#F43927;font-size:13px"><strong>Falta corrigir:</strong><ul class="nf-falta">' + pend.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul></div>';
        } else if (item.usa_produto !== '') {
            const alvo = estado.itens.find(o => o.id === item.usa_produto);
            h += '<div class="nf-dica" id="pf-usa-aviso">A situação desta persiana é a de ' + esc(alvo ? alvo.nome : '') + ': ' + badge(PC.situacao(item, estado, regime())) + '</div>';
        } else {
            const igual = !!(item.conferido && item.conferido.assinatura === PC.assinatura(item));
            const marca = marcado !== null ? marcado : igual;
            h += '<label class="pf-check"><input type="checkbox" id="pf-conferido"' + (marca ? ' checked' : '') + '> Classificação conferida pelo contador</label>';
            if (igual) h += '<div class="nf-dica" id="pf-conferido-info">Conferido por ' + esc(item.conferido.por) + ' em ' + esc(fmtData(item.conferido.em)) + '.</div>';
        }
        m.innerHTML = h;
    }

    // ---------- acoes ----------
    async function abrir() {
        sincronizado();
        rasc = null; novoItem = false; marcado = null;
        renderForm();
        const meu = ++seqCarga;
        const alvo = el('pf-lista');
        if (alvo) alvo.innerHTML = '<div class="nf-dica" id="pf-carregando">' + TEXTO_CARREGANDO + '</div>';
        const r0 = el('nfe-produtos-resumo'); if (r0) r0.textContent = TEXTO_CARREGANDO;
        await garantirTabelas();
        if (meu !== seqCarga) return;
        const estado = lerEstado();
        renderLista(estado);
        const r = el('nfe-produtos-resumo'); if (r) r.textContent = resumoTexto(estado);
    }
    function editar(id) {
        if (el('pf-carregando')) return;   // lista ainda carregando as tabelas
        const i = lerEstado().itens.find(o => o.id === id);
        if (!i) return;
        rasc = PC.normalizarItem(i); novoItem = false; marcado = null;
        renderForm();
        const c = el('pf-form-card'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' });
    }
    function novo() {
        rasc = PC.novoAvulso(lerEstado(), ''); novoItem = true; marcado = null;
        renderForm();
        const n = el('pf-nome'); if (n) n.focus();
    }
    function fechar() { rasc = null; novoItem = false; marcado = null; renderForm(); }

    function depoisDeGravar(estado) {
        renderLista(estado);
        const r = el('nfe-produtos-resumo'); if (r) r.textContent = resumoTexto(estado);
        if (raiz.FiscalEmpresa && raiz.FiscalEmpresa.atualizarCartoes) raiz.FiscalEmpresa.atualizarCartoes();
    }

    function salvar() {
        if (!rasc) return;
        const marcou = !!(el('pf-conferido') && el('pf-conferido').checked);
        let item = lerForm();
        if (item.tipo === 'avulso' && item.nome === '') {
            const m = el('pf-msg');
            if (m) m.innerHTML = '<div id="pf-erro-nome" style="color:#F43927;font-size:13px">Informe o nome do produto.</div>';
            return;
        }
        if (item.tipo === 'avulso' && item.descricao === '') item.descricao = item.nome;
        const rg = regime();
        const est = PC.salvarItem(lerEstado(), item);
        const semPend = PC.pendencias(item, est, rg).length === 0;
        if (item.usa_produto === '' && semPend && marcou) {
            if (!(item.conferido && item.conferido.assinatura === PC.assinatura(item))) {
                const u = typeof getUsuarioLogado === 'function' ? getUsuarioLogado() : null;
                item = PC.conferir(item, u && u.nome ? u.nome : '', new Date(), est, rg);
            }
        } else {
            item.conferido = null;
        }
        const final = PC.salvarItem(est, item);
        if (!gravar(final)) return;
        rasc = PC.normalizarItem(final.itens.find(o => o.id === item.id)); novoItem = false; marcado = null;
        depoisDeGravar(final);
        renderForm();
        if (typeof toast === 'function') toast('Produto fiscal salvo!', 'success');
    }

    async function excluir(id) {
        const i = lerEstado().itens.find(o => o.id === id);
        if (!i || i.tipo !== 'avulso') return;
        const ok = typeof showConfirm === 'function' ? await showConfirm('Excluir o produto fiscal "' + i.nome + '"?', '🗑️', 'Excluir') : true;
        if (!ok) return;
        const estado = PC.excluir(lerEstado(), id);
        if (!gravar(estado)) return;
        if (rasc && (rasc.id === id || rasc.usa_produto === id)) { rasc = null; novoItem = false; }
        depoisDeGravar(estado);
        renderForm();
        if (typeof toast === 'function') toast('Produto fiscal excluído.', 'success');
    }

    // marcar/desmarcar a conferencia (a gravacao acontece em Salvar)
    function conferir() {
        const c = el('pf-conferido');
        marcado = !!(c && c.checked);
    }

    function iniciar() {
        if (!PC) return;
        const area = el('fis-nfe-produtos');
        if (!area) return;
        area.addEventListener('click', ev => {
            const b = ev.target.closest('button');
            if (!b) return;
            if (b.hasAttribute('data-pf-editar')) editar(b.getAttribute('data-pf-editar'));
            else if (b.hasAttribute('data-pf-excluir')) excluir(b.getAttribute('data-pf-excluir'));
            else if (b.getAttribute('data-pf-acao') === 'salvar') salvar();
            else if (b.getAttribute('data-pf-acao') === 'fechar') fechar();
        });
        const form = el('pf-form');
        const mudou = ev => {
            if (!rasc) return;
            if (ev.target.id === 'pf-conferido') { conferir(); return; }
            if (ev.target.classList && ev.target.classList.contains('sf-busca')) return;   // digitando na busca: o valor so muda ao escolher
            marcado = null;
            rasc = lerForm();
            if (ev.type === 'change' && ESTRUTURAIS.includes(ev.target.id)) {
                const id = ev.target.id;
                renderForm();
                const e = el(id + '-busca') || el(id); if (e) e.focus();
            } else if (ev.type === 'change' && ev.target.id === 'pf-ibs-cst') {
                // o cClassTrib oferecido depende do CST do IBS/CBS: remonta a lista (o codigo ja escolhido nao e trocado)
                if (SF && el('pf-cclasstrib-box')) SF.montar(el('pf-cclasstrib-box'), specCclass(rasc.ibscbs_cst, rasc.cclasstrib));
                atualizarStatus();
            } else {
                atualizarStatus();
            }
        };
        form.addEventListener('input', mudou);
        form.addEventListener('change', mudou);
    }

    raiz.ProdutosFiscais = { abrir, editar, salvar, novo, excluir, conferir, atualizarResumo };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(window);
