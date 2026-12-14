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
            <div class="form-group"><label>Regime</label><div class="dre-seg" role="group" aria-label="Regime" style="width:max-content"><button type="button" class="dre-seg-btn active" id="dreitem-regime-competencia" aria-pressed="true">Competência</button></div></div>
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
// ctx (opcional, vindo dos Relatorios): { tab, params } usa a tabela e o periodo do relatorio.
function abrirDetalheDreItem(chave, indice, ctx) {
    const tab = ctx ? ctx.tab : finDreItemTabelaAtual();
    const linha = tab.linhas.find(l => l.chave === chave);
    if (!linha || linha.tipo !== 'categoria') return;
    const ano = _dreItemAnoAtual();
    const total = !ctx && (indice < 0 || indice >= tab.periodos.length);
    const per = total ? null : tab.periodos[indice];
    if (!total && !per) return;
    const lista = DreItemCore.detalheItens(ctx ? ctx.params : _dreItemParams(ano + '-01-01', ano + '-12-31', 'mensal'), chave, total ? -1 : indice);
    const brl = v => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dataBr = d => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
    const periodoTxt = ctx ? per.rotulo : total ? String(ano) : _dreMeses[Number(per.de.slice(5, 7)) - 1] + '/' + per.de.slice(0, 4);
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
    o.tabIndex = -1;
    document.body.appendChild(o);
    o.addEventListener('click', e => { if (e.target === o) fecharDetalheDreItem(); });
    // Esc so vale para esta janela (o ouvinte e do proprio overlay, nao do documento).
    o.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); fecharDetalheDreItem(); } });
    const fx = o.querySelector('#dreitem-det-fechar');
    (fx || o).focus();
}

function fecharDetalheDreItem() {
    const o = document.getElementById('dreitem-detalhe-overlay');
    if (o) o.remove();
}

// Outra aba mexeu em pedidos, compras ou cadastros: a tela se redesenha se estiver visivel.
window.addEventListener('storage', e => {
    if (!['sc_ped', 'sc_pc', 'sc_cat', 'sc_mat', 'sc_kits', 'sc_pers'].includes(e.key)) return;
    const alvo = document.getElementById('fin-dre-item-conteudo');
    const painel = document.getElementById('fin-dre');
    if (!alvo || alvo.style.display === 'none' || !painel || !painel.classList.contains('active')) return;
    // sc_pc e sc_kits nao estao na lista de releitura geral (_DB_CHAVE_CAMPO): relidos aqui.
    const proprias = { sc_pc: 'pedidos_compra', sc_kits: 'kits' };
    if (proprias[e.key]) {
        try { const v = JSON.parse(localStorage.getItem(e.key)); if (Array.isArray(v)) db[proprias[e.key]] = v; } catch (err) { /* segue com o que ha */ }
    } else {
        try { _dbRecarregarChave(e.key); } catch (err) { /* sem recarga: segue com o que ha */ }
    }
    renderFinDreItem();
});

// ===================== RELATORIOS (Analise Vertical / Horizontal) e EXPORTACAO =====================
const finRelItem = { tipo: 'vertical', intervalo: 'mensal', de: '', ate: '', abertos: new Set() };

// Celulas (texto, cor e numero para o Excel): igual a _dreCelulas, mas a analise vertical e % do proprio grupo.
function _dreItemCelulas(modo, tab, rotuloTotal) {
    const av = modo === 'vertical' ? DreItemCore.analiseVerticalItens(tab) : null;
    const ah = modo === 'horizontal' ? DreCore.analiseHorizontal(tab) : null;
    const cab = [];
    tab.periodos.forEach((p, i) => {
        cab.push({ grupo: p.rotulo, sub: modo === 'dre' ? '' : 'valor', plano: p.rotulo });
        if (modo === 'vertical') cab.push({ grupo: p.rotulo, sub: 'AV%', plano: p.rotulo + ' AV%', pct: true });
        else if (modo === 'horizontal' && i > 0) cab.push({ grupo: p.rotulo, sub: 'AH%', plano: p.rotulo + ' AH%', pct: true });
    });
    if (modo === 'dre') cab.push({ grupo: rotuloTotal, sub: '', plano: rotuloTotal, total: true });
    const valor = (l, v, i, total) => {
        const f = finDreFormatarValor(v, l.sinal);
        return { txt: f.txt, neg: f.neg, num: _dreR2((l.sinal === 'saida' ? -1 : 1) * (Number(v) || 0)), i, clicavel: l.tipo === 'categoria' && (Number(v) || 0) !== 0 && !total, total };
    };
    const linhas = tab.linhas.map(l => {
        const cel = [];
        tab.periodos.forEach((p, i) => {
            cel.push(valor(l, l.valores[i], i));
            if (av) { const a = av[l.chave][i]; cel.push({ txt: a == null ? '—' : _dreFmt(a, 1) + '%', num: a == null ? null : _dreR1(a), pct: true }); }
            else if (ah && i > 0) {
                const a = ah[l.chave][i];
                const base = a.pct == null ? '—' : a.acima999 ? '> 999%' : (a.pct > 0 ? '+' : '') + _dreFmt(a.pct, 2) + '%';
                const seta = a.pct == null ? '' : a.seta === 'up' ? '↑ ' : a.seta === 'down' ? '↓ ' : '';
                cel.push({ txt: seta + base, num: a.pct == null ? null : _dreR1(a.pct), pct: true, fav: a.pct == null ? null : a.favoravel });
            }
        });
        if (modo === 'dre') cel.push(valor(l, l.total, tab.periodos.length, true));
        return { l, cel };
    });
    return { cab, linhas };
}

function _dreItemMatrizExcel(modo, tab, rotuloTotal) {
    const { cab, linhas } = _dreItemCelulas(modo, tab, rotuloTotal);
    const aoa = [['ITEM'].concat(cab.map(c => c.plano))];
    aoa.pctCel = [];
    linhas.forEach(({ l, cel }) => {
        cel.forEach((c, j) => { if (c.pct && c.num != null) aoa.pctCel.push([aoa.length, j + 1]); });
        aoa.push([' '.repeat(l.nivel * 2) + (l.tipo === 'grupo' ? String(l.rotulo).toLocaleUpperCase('pt-BR') : l.rotulo)].concat(cel.map(c => c.num == null ? '' : c.num)));
    });
    return aoa;
}

function _dreItemImprimir(titulo, periodoTxt, modo, tab, rotuloTotal, dicaPdf) {
    const { cab, linhas } = _dreItemCelulas(modo, tab, rotuloTotal);
    const dois = modo !== 'dre';
    const th = (t, extra) => `<th style="text-align:right;${extra || ''}">${escapeHtml(t)}</th>`;
    let h1 = '<th rowspan="' + (dois ? 2 : 1) + '" style="text-align:left">ITEM</th>', h2 = '';
    if (dois) {
        const por = []; cab.forEach(c => { if (!por.length || por[por.length - 1].g !== c.grupo) por.push({ g: c.grupo, n: 0 }); por[por.length - 1].n++; });
        h1 += por.map(g => `<th colspan="${g.n}" style="text-align:center">${escapeHtml(g.g)}</th>`).join('');
        h2 = '<tr>' + cab.map(c => th(c.sub)).join('') + '</tr>';
    } else h1 += cab.map(c => th(c.grupo)).join('');
    const corpo = linhas.map(({ l, cel }) => {
        const estilo = l.tipo === 'grupo' ? 'font-weight:800;text-transform:uppercase;background:#BFD2C7;' : '';
        const tds = cel.map(c => {
            const cor = c.neg || c.fav === false ? '#C0392B' : c.fav === true ? '#1E8449' : '';
            return `<td style="text-align:right;white-space:nowrap;${cor ? 'color:' + cor + ';' : ''}">${escapeHtml(c.txt)}</td>`;
        }).join('');
        return `<tr style="${estilo}"><td style="padding-left:${6 + l.nivel * 16}px">${escapeHtml(l.rotulo)}</td>${tds}</tr>`;
    }).join('');
    _dreAbrirImpressao(titulo, `Regime: Competência &nbsp;·&nbsp; Período: ${escapeHtml(periodoTxt)}`,
        `<table><thead><tr>${h1}</tr>${h2}</thead><tbody>${corpo}</tbody></table>`, dicaPdf);
}

// ---- DRE por Item (tela principal): ano todo, tudo expandido ----
function _dreItemImprimirAtual(dica) {
    const ano = _dreItemAnoAtual();
    _dreItemImprimir(DRE_ITEM_TITULO, '01/01/' + ano + ' a 31/12/' + ano, 'dre', finDreItemTabelaAtual(), 'Total ' + ano, dica);
}
function exportarDreItemPdf() { _dreItemImprimirAtual(true); }
function imprimirDreItem() { _dreItemImprimirAtual(false); }
function exportarDreItemExcel() {
    const ano = _dreItemAnoAtual();
    return _dreBaixarExcel('DRE_por_item_' + ano + '.xlsx', 'DRE por Item', _dreComCabecalhoExcel(_dreItemMatrizExcel('dre', finDreItemTabelaAtual(), 'Total ' + ano), DRE_ITEM_TITULO, 'Competência', '01/01/' + ano + ' a 31/12/' + ano));
}

// ---- Relatorios ----
function _dreItemRelTabela() {
    return DreItemCore.tabelaItens(_dreItemParams(finRelItem.de, finRelItem.ate, finRelItem.intervalo));
}
const _dreItemRelTitulo = () => (finRelItem.tipo === 'horizontal' ? 'Análise Horizontal' : 'Análise Vertical') + ' por Item';

function abrirRelatoriosDreItem() {
    const hoje = hojeLocal();
    Object.assign(finRelItem, { tipo: 'vertical', intervalo: 'mensal', de: hoje.slice(0, 4) + '-01-01', ate: hoje, abertos: new Set() });
    const antigo = document.getElementById('dreitem-rel-overlay');
    if (antigo) antigo.remove();
    const o = document.createElement('div');
    o.id = 'dreitem-rel-overlay';
    o.className = 'dre-rel';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.setAttribute('aria-label', 'Relatórios da DRE por Item');
    o.tabIndex = -1;
    const tip = (v, t) => `<button type="button" class="dre-seg-btn" id="dreitem-rel-tipo-${v}" aria-pressed="false" onclick="finRelItemMudar('tipo','${v}')">${t}</button>`;
    const ints = [['mensal', 'Mensal'], ['trimestral', 'Trimestral'], ['semestral', 'Semestral'], ['anual', 'Anual'], ['personalizado', 'Personalizado']];
    o.innerHTML = `<div class="dre-rel-caixa">
        <div class="dre-topo"><h3 id="dreitem-rel-titulo"></h3>
            <div class="dre-acoes">
                <button class="btn btn-outline btn-sm" id="dreitem-rel-pdf" onclick="exportarRelatorioDreItemPdf()">PDF</button>
                <button class="btn btn-outline btn-sm" id="dreitem-rel-excel" onclick="exportarRelatorioDreItemExcel()">Excel</button>
                <button class="btn btn-outline btn-sm" id="dreitem-rel-imprimir" onclick="imprimirRelatorioDreItem()">Imprimir</button>
                <button class="btn btn-outline btn-sm" id="dreitem-rel-fechar" onclick="_dreItemRelFechar(true)">Fechar</button>
            </div></div>
        <div class="lanc-barra dre-barra">
            <div class="form-group"><label>Tipo</label><div class="dre-seg" role="group" aria-label="Tipo">${tip('vertical', 'Vertical')}${tip('horizontal', 'Horizontal')}</div></div>
            <div class="form-group"><label>Visualizar por</label><div class="dre-seg" role="group" aria-label="Visualizar por"><button type="button" class="dre-seg-btn active" id="dreitem-rel-regime-competencia" aria-pressed="true">Competência</button></div></div>
            <div class="form-group"><label for="dreitem-rel-intervalo">Intervalo</label><select id="dreitem-rel-intervalo" onchange="finRelItemMudar('intervalo',this.value)">${ints.map(i => `<option value="${i[0]}">${i[1]}</option>`).join('')}</select></div>
            <div class="form-group"><label for="dreitem-rel-de">Período de</label><input type="date" id="dreitem-rel-de" value="${finRelItem.de}" onchange="finRelItemMudar('de',this.value)"></div>
            <div class="form-group"><label for="dreitem-rel-ate">até</label><input type="date" id="dreitem-rel-ate" value="${finRelItem.ate}" onchange="finRelItemMudar('ate',this.value)"></div>
        </div>
        <div id="dreitem-rel-corpo"></div></div>`;
    document.body.appendChild(o);
    o.addEventListener('click', e => {
        const tg = e.target.closest('[data-tg]');
        if (tg) { finRelItemAlternar(tg.dataset.tg); o.focus(); return; } // a tabela e redesenhada: devolve o foco para o Esc seguir valendo
        const c = e.target.closest('td[data-chave]');
        if (c) _dreItemRelDetalhe(c.dataset.chave, Number(c.dataset.i));
    });
    // Esc so vale para esta janela (ouvinte do proprio overlay).
    o.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.stopPropagation(); _dreItemRelFechar(true); return; }
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const c = e.target.closest('td[data-chave]');
        if (c) { e.preventDefault(); _dreItemRelDetalhe(c.dataset.chave, Number(c.dataset.i)); }
    });
    _dreItemRelRender();
    o.focus();
}

function _dreItemRelFechar(devolverFoco) {
    const o = document.getElementById('dreitem-rel-overlay');
    if (o) o.remove();
    const b = document.getElementById('dreitem-btn-relatorios');
    if (devolverFoco && b) b.focus();
}

function finRelItemMudar(campo, valor) {
    if (campo === 'tipo') finRelItem.tipo = valor === 'horizontal' ? 'horizontal' : 'vertical';
    else finRelItem[campo] = valor;
    _dreItemRelRender();
}

function finRelItemAlternar(chave) {
    if (finRelItem.abertos.has(chave)) {
        const tab = _dreItemRelTabela();
        const desc = c => tab.linhas.filter(l => l.pai === c).forEach(l => { finRelItem.abertos.delete(l.chave); desc(l.chave); });
        finRelItem.abertos.delete(chave); desc(chave);
    } else finRelItem.abertos.add(chave);
    _dreItemRelRender();
}

function _dreItemRelDetalhe(chave, indice) {
    abrirDetalheDreItem(chave, indice, { tab: _dreItemRelTabela(), params: _dreItemParams(finRelItem.de, finRelItem.ate, finRelItem.intervalo) });
}

function _dreItemRelRender() {
    const corpo = document.getElementById('dreitem-rel-corpo');
    if (!corpo) return;
    document.getElementById('dreitem-rel-titulo').textContent = _dreItemRelTitulo();
    ['vertical', 'horizontal'].forEach(t => { const b = document.getElementById('dreitem-rel-tipo-' + t); b.classList.toggle('active', finRelItem.tipo === t); b.setAttribute('aria-pressed', String(finRelItem.tipo === t)); });
    const sel = document.getElementById('dreitem-rel-intervalo'); if (sel) sel.value = finRelItem.intervalo;
    const tab = _dreItemRelTabela();
    if (!tab.periodos.length) { corpo.innerHTML = '<p class="lanc-sub">Período inválido: a data inicial deve ser anterior à final.</p>'; return; }
    const { cab, linhas } = _dreItemCelulas(finRelItem.tipo, tab);
    const filhos = new Set(tab.linhas.filter(l => l.pai).map(l => l.pai));
    const por = []; cab.forEach(c => { if (!por.length || por[por.length - 1].g !== c.grupo) por.push({ g: c.grupo, n: 0 }); por[por.length - 1].n++; });
    const porChave = new Map(tab.linhas.map(l => [l.chave, l]));
    const visivel = l => !l.pai || (finRelItem.abertos.has(l.pai) && visivel(porChave.get(l.pai)));
    const trs = linhas.filter(x => visivel(x.l)).map(({ l, cel }) => {
        const aberto = finRelItem.abertos.has(l.chave);
        const tg = filhos.has(l.chave)
            ? `<button type="button" class="dre-tg" data-tg="${escapeHtml(l.chave)}" aria-expanded="${aberto}" aria-label="${aberto ? 'Recolher' : 'Expandir'} ${escapeHtml(l.rotulo)}">${aberto ? '−' : '+'}</button>`
            : '<span class="dre-tg dre-tg-vazio"></span>';
        const tds = cel.map(c => {
            const cls = 'dre-num' + (c.pct ? ' dre-pct' : '') + (c.neg ? ' dre-neg' : '') + (c.fav === true ? ' dre-fav' : c.fav === false ? ' dre-desfav' : '') + (c.clicavel ? ' dre-clicavel' : '');
            return `<td class="${cls}"${c.clicavel ? ` data-chave="${escapeHtml(l.chave)}" data-i="${c.i}" tabindex="0" role="button"` : ''}>${escapeHtml(c.txt)}</td>`;
        }).join('');
        return `<tr class="dre-l dre-${l.tipo}" data-chave="${escapeHtml(l.chave)}"><th scope="row" class="dre-rot" style="padding-left:${8 + l.nivel * 18}px">${tg}${escapeHtml(l.rotulo)}</th>${tds}</tr>`;
    }).join('');
    corpo.innerHTML = `<div class="dre-quadro"><table class="dre-tabela dre-tabela-rel" id="dreitem-rel-tabela">
        <thead><tr><th class="dre-rot" rowspan="2">ITEM</th>${por.map(g => `<th class="dre-num dre-grupo-cab" colspan="${g.n}">${escapeHtml(g.g)}</th>`).join('')}</tr>
        <tr>${cab.map(c => `<th class="dre-num dre-sub-cab">${escapeHtml(c.sub)}</th>`).join('')}</tr></thead>
        <tbody>${trs}</tbody></table></div>
        ${_dreItemRelNotaParcial(tab)}
        <p class="lanc-sub" style="margin-top:8px">Clique em + para abrir o grupo.</p>`;
}

function _dreItemRelNotaParcial(tab) {
    const ult = tab.periodos[tab.periodos.length - 1];
    if (finRelItem.tipo !== 'horizontal' || tab.periodos.length < 2 || !/^\d{2}\/\d{2}/.test(ult.rotulo)) return '';
    return `<p class="lanc-sub" id="dreitem-rel-parcial" style="margin-top:8px">A última coluna vai só até ${ult.ate.slice(8, 10)}/${ult.ate.slice(5, 7)}; compare com cuidado.</p>`;
}

function _dreItemRelPeriodoTxt() { return _dreDataBr(finRelItem.de) + ' a ' + _dreDataBr(finRelItem.ate); }
function _dreItemRelImprimirAgora(dica) {
    const tab = _dreItemRelTabela();
    if (!tab.periodos.length) { toast('Período inválido.', 'info'); return; }
    _dreItemImprimir(_dreItemRelTitulo(), _dreItemRelPeriodoTxt(), finRelItem.tipo, tab, '', dica);
}
function exportarRelatorioDreItemPdf() { _dreItemRelImprimirAgora(true); }
function imprimirRelatorioDreItem() { _dreItemRelImprimirAgora(false); }
function exportarRelatorioDreItemExcel() {
    const tab = _dreItemRelTabela();
    if (!tab.periodos.length) { toast('Período inválido.', 'info'); return; }
    return _dreBaixarExcel('Analise_' + finRelItem.tipo + '_por_item_' + finRelItem.de + '_' + finRelItem.ate + '.xlsx', _dreItemRelTitulo(), _dreComCabecalhoExcel(_dreItemMatrizExcel(finRelItem.tipo, tab, ''), _dreItemRelTitulo(), 'Competência', _dreItemRelPeriodoTxt()));
}
