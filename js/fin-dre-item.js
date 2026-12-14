'use strict';
// Subaba "DRE por Item" do Painel de Acompanhamento: vendas e compras por produto, mes a mes, no formato da DRE.
// Os numeros vem do DreItemCore (aqui so montagem). Carregado depois de fin-dre.js (reusa finDreFormatarValor).

const finDreItem = { ano: null, abertos: new Set(), sub: 'dre' };
try { if (sessionStorage.getItem('sc_fin_dre_sub') === 'item') finDreItem.sub = 'item'; } catch (e) { /* sem sessionStorage: abre em DRE */ }

const DRE_ITEM_TITULO = 'DRE por Item — Vendas e compras por produto';

function mostrarSubDre(sub) {
    finDreItem.sub = sub === 'item' ? 'item' : 'dre';
    try { sessionStorage.setItem('sc_fin_dre_sub', finDreItem.sub); } catch (e) { /* ignora */ }
    document.querySelectorAll('.dre-sub-btn').forEach(b => {
        const ativo = b.dataset.sub === finDreItem.sub;
        b.classList.toggle('active', ativo);
        b.setAttribute('aria-pressed', ativo);
    });
    const dre = document.getElementById('fin-dre-conteudo');
    const item = document.getElementById('fin-dre-item-conteudo');
    if (finDreItem.sub === 'item') {
        if (dre) dre.style.display = 'none';
        if (item) item.style.display = '';
        renderFinDreItem();
    } else {
        if (item) item.style.display = 'none';
        if (dre) dre.style.display = '';
        renderFinDre();
    }
}

// Parametros do nucleo a partir do db (status normalizado, ambientes normalizados, persiana do app).
function _dreItemParams(de, ate, intervalo) {
    return {
        de, ate, intervalo,
        pedidos: (db.pedidos || []).map(p => Object.assign({}, p, { ambientes: normalizarAmbientes(p) })),
        pedidosCompra: db.pedidos_compra || [],
        cadastros: { catalogo: db.catalogo || [], materiais: db.materiais || [], kits: db.kits || [], persianas: db.persianas || [] },
        statusDe: p => normalizarStatus(p.status),
        ehPersiana
    };
}

function _dreItemAnoAtual() {
    if (!finDreItem.ano) finDreItem.ano = Number(hojeLocal().slice(0, 4));
    return finDreItem.ano;
}

function finDreItemTabelaAtual() {
    const ano = _dreItemAnoAtual();
    return DreItemCore.tabelaItens(_dreItemParams(ano + '-01-01', ano + '-12-31', 'mensal'));
}

function _dreItemAnos() {
    const anos = new Set([Number(hojeLocal().slice(0, 4))]);
    const add = d => { if (d && /^\d{4}/.test(d)) anos.add(Number(d.slice(0, 4))); };
    (db.pedidos || []).forEach(p => { if (p) add(DreItemCore.dataVenda(p)); });
    (db.pedidos_compra || []).forEach(pc => { if (pc) add(DreItemCore.dataCompra(pc)); });
    if (finDreItem.ano) anos.add(finDreItem.ano);
    return [...anos].sort((a, b) => a - b);
}

function _dreItemLinhasVisiveis(tab) {
    const porChave = new Map(tab.linhas.map(l => [l.chave, l]));
    const visivel = l => !l.pai || (finDreItem.abertos.has(l.pai) && visivel(porChave.get(l.pai)));
    return tab.linhas.filter(visivel);
}

function _dreItemCelula(l, v, i, ehTotal) {
    const f = finDreFormatarValor(v, l.sinal);
    const clicavel = l.tipo === 'categoria' && (Number(v) || 0) !== 0;
    return `<td class="dre-num${f.neg ? ' dre-neg' : ''}${clicavel ? ' dre-clicavel' : ''}${ehTotal ? ' dre-total' : ''}"${clicavel ? ` data-chave="${escapeHtml(l.chave)}" data-i="${ehTotal ? -1 : i}" tabindex="0" role="button"` : ''}>${f.txt}</td>`;
}

function _dreItemTabelaHtml(tab) {
    const filhos = new Set(tab.linhas.filter(l => l.pai).map(l => l.pai));
    const cab = tab.periodos.map(p => `<th class="dre-num">${escapeHtml(p.rotulo)}</th>`).join('');
    const corpo = _dreItemLinhasVisiveis(tab).map(l => {
        const aberto = finDreItem.abertos.has(l.chave);
        const tg = filhos.has(l.chave)
            ? `<button type="button" class="dre-tg" data-tg="${escapeHtml(l.chave)}" aria-expanded="${aberto}" aria-label="${aberto ? 'Recolher' : 'Expandir'} ${escapeHtml(l.rotulo)}">${aberto ? '−' : '+'}</button>`
            : '<span class="dre-tg dre-tg-vazio"></span>';
        return `<tr class="dre-l dre-${l.tipo}" data-chave="${escapeHtml(l.chave)}">
            <th scope="row" class="dre-rot" style="padding-left:${8 + l.nivel * 18}px">${tg}${escapeHtml(l.rotulo)}</th>
            ${l.valores.map((v, i) => _dreItemCelula(l, v, i, false)).join('')}${_dreItemCelula(l, l.total, tab.periodos.length, true)}</tr>`;
    }).join('');
    return `<div class="dre-quadro"><table class="dre-tabela" id="dreitem-tabela">
        <thead><tr><th class="dre-rot">ITEM</th>${cab}<th class="dre-num dre-total">Total ${_dreItemAnoAtual()}</th></tr></thead>
        <tbody>${corpo}</tbody></table></div>`;
}

function renderFinDreItem() {
    const alvo = document.getElementById('fin-dre-item-conteudo');
    if (!alvo) return;
    const ano = _dreItemAnoAtual();
    const tab = finDreItemTabelaAtual();
    const anos = _dreItemAnos();
    alvo.innerHTML = `<div class="dre-topo"><h3>${DRE_ITEM_TITULO}</h3>
        <div class="dre-acoes">
            <button class="btn btn-outline btn-sm" id="dreitem-btn-relatorios" onclick="abrirRelatoriosDreItem()">Relatórios</button>
            <button class="btn btn-outline btn-sm" id="dreitem-btn-pdf" onclick="exportarDreItemPdf()">PDF</button>
            <button class="btn btn-outline btn-sm" id="dreitem-btn-excel" onclick="exportarDreItemExcel()">Excel</button>
            <button class="btn btn-outline btn-sm" id="dreitem-btn-imprimir" onclick="imprimirDreItem()">Imprimir</button>
        </div></div>
        <div class="lanc-barra dre-barra">
            <div class="form-group"><label>Regime</label><div class="dre-seg" role="group" aria-label="Regime"><button type="button" class="dre-seg-btn active" id="dreitem-regime-competencia" aria-pressed="true">Competência</button></div></div>
            <div class="form-group"><label for="dreitem-ano">Ano</label><select id="dreitem-ano" onchange="finDreItemMudarAno(this.value)">${anos.map(a => `<option value="${a}"${a === ano ? ' selected' : ''}>${a}</option>`).join('')}</select></div>
        </div>
        ${_dreItemTabelaHtml(tab)}
        <p class="lanc-sub" style="margin-top:8px">Clique em + para abrir o grupo e no valor de um item para ver os pedidos.</p>`;
    const tb = document.getElementById('dreitem-tabela');
    tb.addEventListener('click', e => {
        const tg = e.target.closest('[data-tg]');
        if (tg) { finDreItemAlternar(tg.dataset.tg); return; }
        const c = e.target.closest('td[data-chave]');
        if (c) abrirDetalheDreItem(c.dataset.chave, Number(c.dataset.i));
    });
    tb.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const c = e.target.closest('td[data-chave]');
        if (c) { e.preventDefault(); abrirDetalheDreItem(c.dataset.chave, Number(c.dataset.i)); }
    });
}

function finDreItemAlternar(chave) {
    if (finDreItem.abertos.has(chave)) {
        const tab = finDreItemTabelaAtual();
        const desc = c => tab.linhas.filter(l => l.pai === c).forEach(l => { finDreItem.abertos.delete(l.chave); desc(l.chave); });
        finDreItem.abertos.delete(chave); desc(chave);
    } else finDreItem.abertos.add(chave);
    renderFinDreItem();
}
function finDreItemMudarAno(a) { finDreItem.ano = Number(a) || Number(hojeLocal().slice(0, 4)); renderFinDreItem(); }

// ===================== DETALHE (pedidos que formam uma celula) =====================
function abrirDetalheDreItem(chave, indice) {
    const tab = finDreItemTabelaAtual();
    const linha = tab.linhas.find(l => l.chave === chave);
    if (!linha || linha.tipo !== 'categoria') return;
    const ano = _dreItemAnoAtual();
    const total = indice < 0 || indice >= tab.periodos.length;
    const per = total ? null : tab.periodos[indice];
    if (!total && !per) return;
    const lista = DreItemCore.detalheItens(_dreItemParams(ano + '-01-01', ano + '-12-31', 'mensal'), chave, total ? -1 : indice);
    const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dataBr = d => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
    const periodoTxt = total ? String(ano) : _dreMeses[Number(per.de.slice(5, 7)) - 1] + '/' + per.de.slice(0, 4);
    const soma = lista.reduce((t, i) => t + (Number(i.valor) || 0), 0);
    const quem = linha.sinal === 'saida' ? 'Fornecedor' : 'Cliente';
    const linhasHtml = lista.map(i => `<tr class="dre-det-linha">
        <td>#${escapeHtml(formatPedidoId(i.id))}</td><td>${escapeHtml(i.quem || '—')}</td><td>${dataBr(i.data)}</td><td style="text-align:right;white-space:nowrap">R$ ${brl(i.valor)}</td></tr>`).join('');
    const antigo = document.getElementById('dreitem-detalhe-overlay');
    if (antigo) antigo.remove();
    const o = document.createElement('div');
    o.className = 'modal-overlay';
    o.id = 'dreitem-detalhe-overlay';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.innerHTML = `<div class="modal-box" style="max-width:720px">
        <div class="modal-header"><h3>${escapeHtml(linha.rotulo)} — ${escapeHtml(periodoTxt)}</h3>
            <button class="modal-close" aria-label="Fechar" onclick="fecharDetalheDreItem()">×</button></div>
        <div class="modal-body"><div class="lanc-tabela"><table class="table" style="width:100%"><thead><tr><th>${linha.sinal === 'saida' ? 'Pedido de compra' : 'Pedido'}</th><th>${quem}</th><th>Data</th><th style="text-align:right">Valor</th></tr></thead>
            <tbody id="dreitem-det-corpo">${linhasHtml || '<tr><td colspan="4" class="lanc-sub">Nenhum pedido.</td></tr>'}</tbody></table></div>
            <div class="lanc-rodape"><span class="lanc-sub"></span><strong id="dreitem-det-total">Total: R$ ${brl(soma)}</strong></div>
            <div style="text-align:right;margin-top:10px"><button class="btn btn-outline btn-sm" id="dreitem-det-fechar" onclick="fecharDetalheDreItem()">Fechar</button></div></div></div>`;
    document.body.appendChild(o);
    o.addEventListener('click', e => { if (e.target === o) fecharDetalheDreItem(); });
    document.addEventListener('keydown', _dreItemEsc, true);
}

function _dreItemEsc(e) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    fecharDetalheDreItem();
}

function fecharDetalheDreItem() {
    document.removeEventListener('keydown', _dreItemEsc, true);
    const o = document.getElementById('dreitem-detalhe-overlay');
    if (o) o.remove();
}

// Outra aba mexeu em pedidos, compras ou cadastros: a tela se redesenha se estiver visivel.
window.addEventListener('storage', e => {
    if (!['sc_ped', 'sc_pc', 'sc_cat', 'sc_mat', 'sc_kits', 'sc_pers'].includes(e.key)) return;
    const alvo = document.getElementById('fin-dre-item-conteudo');
    const painel = document.getElementById('fin-dre');
    if (!alvo || alvo.style.display === 'none' || !painel || !painel.classList.contains('active')) return;
    try { _dbRecarregarChave(e.key); } catch (err) { /* sem recarga: segue com o que ha */ }
    renderFinDreItem();
});

// Relatorios e exportacao: implementados na proxima tarefa (por enquanto os botoes nao fazem nada).
function abrirRelatoriosDreItem() { /* Task 3 */ }
function exportarDreItemPdf() { /* Task 3 */ }
function exportarDreItemExcel() { /* Task 3 */ }
function imprimirDreItem() { /* Task 3 */ }
