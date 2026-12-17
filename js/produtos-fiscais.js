'use strict';
// Tela "Gerenciar produtos fiscais" (Configurar Empresa > Configuracao Fiscal > Configurar NF-e).
// As regras ficam em ProdutosFiscaisCore; aqui so a tela. Dados em sc_empresa.produtos_fiscais = { itens: [...] }.
// Nenhum codigo ou aliquota vem preenchido: quem classifica e o contador.
(function (raiz) {

    const PC = raiz.ProdutosFiscaisCore;
    const FC = raiz.FiscalEmpresaCore;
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
    const ESTRUTURAIS = ['pf-icms-cod', 'pf-ipi-usa', 'pf-ipi-cst', 'pf-pis-cst', 'pf-cofins-cst', 'pf-usa-produto'];

    let rasc = null;       // rascunho em edicao (item) ou null
    let novoItem = false;  // o rascunho ainda nao foi salvo
    let marcado = null;    // escolha explicita da caixa de conferencia (null = segue a assinatura)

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
        if (e) e.textContent = resumoTexto(estado);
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
        alvo.innerHTML = '<table class="pf-tabela"><thead><tr><th>Produto</th><th>Tipo</th><th>NCM</th><th>CFOP</th><th>Situação</th><th></th></tr></thead><tbody>' + linhas + '</tbody></table>';
    }

    // ---------- formulario ----------
    function campo(id, rotulo, valor, extra) {
        return '<div class="form-group"><label for="' + id + '">' + esc(rotulo) + '</label><input type="text" id="' + id + '" value="' + esc(valor) + '" ' + (extra || '') + '></div>';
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
        const tab = PC.tabelaIcms(regime());
        let h = '<h4 class="pf-sec">Identificação</h4><div class="form-row">'
            + campo('pf-descricao', 'Descrição na nota', i.descricao, 'maxlength="120"')
            + campo('pf-unidade', 'Unidade comercial (ex.: UN, M2)', i.unidade, 'maxlength="6"')
            + campo('pf-unidade-trib', 'Unidade tributável (se diferente)', i.unidade_trib, 'maxlength="6"') + '</div>'
            + '<div class="form-row">' + campo('pf-ncm', 'NCM (8 dígitos)', i.ncm, 'maxlength="10" inputmode="numeric"')
            + campo('pf-cest', 'CEST (7 dígitos, opcional)', i.cest, 'maxlength="9" inputmode="numeric"')
            + seletor('pf-origem', 'Origem da mercadoria', PC.ORIGENS, i.origem, 'Escolha…') + '</div>'
            + '<div class="form-row">' + campo('pf-cfop-int', 'CFOP dentro do estado (começa com 5)', i.cfop_interno, 'maxlength="4" inputmode="numeric"')
            + campo('pf-cfop-ext', 'CFOP fora do estado (começa com 6)', i.cfop_externo, 'maxlength="4" inputmode="numeric"') + '</div>';

        h += '<h4 class="pf-sec">ICMS</h4>';
        if (!tab) {
            h += '<div class="nf-dica" id="pf-aviso-regime">Escolha o regime tributário em Dados fiscais da empresa.</div>';
        } else {
            h += '<div class="form-row">' + seletor('pf-icms-cod', tab === 'csosn' ? 'CSOSN do ICMS' : 'CST do ICMS', tab === 'csosn' ? PC.CSOSN : PC.CST_ICMS, i.icms_cod, 'Escolha…');
            if (tab === 'csosn' && ['101', '201'].includes(i.icms_cod)) h += campo('pf-cred-sn', '% de crédito do Simples', i.cred_sn, 'inputmode="decimal"');
            if (tab === 'cst' && ICMS_ALIQ.includes(i.icms_cod)) h += campo('pf-icms-aliq', '% de ICMS', i.icms_aliq, 'inputmode="decimal"');
            if (tab === 'cst' && ICMS_RED.includes(i.icms_cod)) h += campo('pf-icms-red', '% de redução da base de cálculo', i.icms_red_bc, 'inputmode="decimal"');
            h += '</div>';
            if (PC.exigeCativSn(regime()) || regime() === 'mei') {
                h += '<div class="form-row">' + seletor('pf-cativ-sn', 'Código de atividade do Simples Nacional (cAtivSN)', PC.CATIV_SN, i.cativ_sn, 'Escolha…') + '</div>'
                    + '<div class="nf-dica" id="pf-dica-cativ">A NF-e do Simples Nacional leva este código em cada item. Produtos já conferidos antes dele existir precisam escolher o código e ser conferidos de novo.</div>';
            }
            if (PC.temST(i, regime())) h += '<div class="nf-dica" id="pf-aviso-st">Os valores da substituição tributária são informados na emissão.</div>';
        }

        h += '<h4 class="pf-sec">IPI</h4>'
            + '<label class="pf-check"><input type="checkbox" id="pf-ipi-usa"' + (i.ipi.usa ? ' checked' : '') + '> Este produto tem IPI</label>';
        if (i.ipi.usa) {
            h += '<div class="form-row">' + seletor('pf-ipi-cst', 'CST do IPI', PC.CST_IPI, i.ipi.cst, 'Escolha…')
                + campo('pf-ipi-enq', 'Código de enquadramento (3 dígitos)', i.ipi.enq, 'maxlength="3" inputmode="numeric"');
            if (IPI_ALIQ.includes(i.ipi.cst)) h += campo('pf-ipi-aliq', '% de IPI', i.ipi.aliq, 'inputmode="decimal"');
            h += '</div>';
        }

        [['PIS', 'pis', i.pis_cst, i.pis_aliq], ['COFINS', 'cofins', i.cofins_cst, i.cofins_aliq]].forEach(([nome, k, cst, aliq]) => {
            h += '<h4 class="pf-sec">' + nome + '</h4><div class="form-row">' + seletor('pf-' + k + '-cst', 'CST do ' + nome, PC.CST_PIS_COFINS, cst, 'Escolha…');
            if (cst === '01' || cst === '02') h += campo('pf-' + k + '-aliq', '% de ' + nome, aliq, 'inputmode="decimal"');
            if (cst === '03') h += campo('pf-' + k + '-aliq', 'R$ por unidade de ' + nome, aliq, 'inputmode="decimal"');
            h += '</div>';
        });

        h += '<h4 class="pf-sec">IBS/CBS (Reforma Tributária, opcional)</h4><div class="form-row">'
            + campo('pf-ibs-cst', 'CST do IBS/CBS (3 dígitos)', i.ibscbs_cst, 'maxlength="3" inputmode="numeric"')
            + campo('pf-cclasstrib', 'cClassTrib (6 dígitos)', i.cclasstrib, 'maxlength="6" inputmode="numeric"') + '</div>'
            + '<div class="nf-dica">Se preencher um, precisa dos dois.</div>';
        return h;
    }

    function renderForm() {
        const card = el('pf-form-card');
        const f = el('pf-form');
        if (!card || !f) return;
        if (!rasc) { card.style.display = 'none'; f.innerHTML = ''; return; }
        card.style.display = '';
        const estado = lerEstado();
        const i = rasc;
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
        Object.assign(base, {
            descricao: t(v('pf-descricao')), unidade: t(v('pf-unidade')), unidade_trib: t(v('pf-unidade-trib')),
            ncm: dig('pf-ncm'), cest: dig('pf-cest'), origem: v('pf-origem'), cfop_interno: dig('pf-cfop-int'), cfop_externo: dig('pf-cfop-ext'),
            icms_cod: v('pf-icms-cod'), icms_aliq: t(v('pf-icms-aliq')), icms_red_bc: t(v('pf-icms-red')), cred_sn: t(v('pf-cred-sn')),
            ipi: { usa: ipiUsa, cst: ipiUsa ? v('pf-ipi-cst') : '', enq: ipiUsa ? dig('pf-ipi-enq') : '', aliq: ipiUsa ? t(v('pf-ipi-aliq')) : '' },
            pis_cst: v('pf-pis-cst'), pis_aliq: t(v('pf-pis-aliq')), cofins_cst: v('pf-cofins-cst'), cofins_aliq: t(v('pf-cofins-aliq')),
            ibscbs_cst: dig('pf-ibs-cst'), cclasstrib: dig('pf-cclasstrib')
        });
        if (el('pf-cativ-sn')) base.cativ_sn = v('pf-cativ-sn');
        // o que a tela escondeu (porque o codigo escolhido nao pede) nao fica guardado
        const tab = PC.tabelaIcms(regime());
        if (!(tab === 'csosn' && ['101', '201'].includes(base.icms_cod))) base.cred_sn = '';
        if (!(tab === 'cst' && ICMS_ALIQ.includes(base.icms_cod))) base.icms_aliq = '';
        if (!(tab === 'cst' && ICMS_RED.includes(base.icms_cod))) base.icms_red_bc = '';
        if (!['01', '02', '03'].includes(base.pis_cst)) base.pis_aliq = '';
        if (!['01', '02', '03'].includes(base.cofins_cst)) base.cofins_aliq = '';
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
    function abrir() {
        const estado = sincronizado();
        rasc = null; novoItem = false; marcado = null;
        renderLista(estado);
        renderForm();
        const r = el('nfe-produtos-resumo'); if (r) r.textContent = resumoTexto(estado);
    }
    function editar(id) {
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
            marcado = null;
            rasc = lerForm();
            if (ev.type === 'change' && ESTRUTURAIS.includes(ev.target.id)) {
                const id = ev.target.id;
                renderForm();
                const e = el(id); if (e) e.focus();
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
