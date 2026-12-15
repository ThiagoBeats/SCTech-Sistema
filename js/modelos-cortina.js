'use strict';
// Janela "Configurar Modelos de Cortinas" (Gestao de Estoque): para cada modelo, os acessorios
// padrao (escolhidos entre os materiais ja cadastrados) e as regras de calculo. A regra de
// calculo mora em ModelosCortinaCore; aqui so a tela e a gravacao em `sc_modelos_cortina`.
(function () {
    const Core = window.ModelosCortinaCore;
    const CAMPOS_ACESSORIO = [
        { campo: 'rodizio_id', rotulo: 'Deslizante/Rodízio' },
        { campo: 'terminal_id', rotulo: 'Terminal' },
        { campo: 'corda_id', rotulo: 'Corda de Espaçamento / Rosário' }
    ];
    // Icone de cada cartao: uma cortina simples (cortineiro + pregas), na cor do texto.
    const ICONE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">'
        + '<path d="M3 4h18"/><path d="M5 4v16M9 4c1 5 1 11 0 16M13 4c1 5 1 11 0 16M17 4c1 5 1 11 0 16M20 4v16"/></svg>';

    let rascunho = null;   // { [chave]: config } editada na janela; so vai para o storage em "Salvar"
    let atual = null;      // chave do modelo selecionado
    let rascunhoInst = null; // { [kitId]: { produto_id, suporte_teto_id, suporte_parede_id, ponteira_id, esp_suporte_cm } } da aba Materiais de Instalacao
    let rascunhoPers = null; // { [chaveModelo]: { guia, bando } } da aba Modelos de Persianas (valor bruto em texto ate salvar)
    let persAtual = null;    // chave do modelo de persiana selecionado
    let persErroPendente = null; // mensagem de erro a mostrar ao redesenhar a aba de persianas
    let aba = 'modelos';   // 'modelos' | 'instalacao' | 'persianas'
    const ICONE_PERSIANA = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">'
        + '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M4 7.5h16M4 12h16M4 16.5h16"/></svg>';

    function esc(s) { return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
    function lerStorage() { try { return localStorage.getItem(Core.CHAVE_STORAGE); } catch (e) { return null; } }
    function materiais() { return (typeof db !== 'undefined' && db.materiais) || []; }

    // ── Seletor pesquisavel (reutilizavel) ─────────────────────────────────────
    // Abre ao clicar; campo de pesquisa no topo; lista filtrada por nome ou codigo enquanto
    // digita; setas/Enter/Esc; clicar fora fecha; "— nenhum —" limpa.
    let painelAberto = null;
    function fecharPainel() {
        if (!painelAberto) return;
        painelAberto.painel.remove();
        painelAberto.gatilho.setAttribute('aria-expanded', 'false');
        document.removeEventListener('mousedown', painelAberto.fora, true);
        document.removeEventListener('scroll', painelAberto.rolou, true);
        window.removeEventListener('resize', fecharPainel);
        painelAberto = null;
    }
    function textoBusca(o) { return Core.semAcento((o.codigo || '') + ' ' + (o.nome || '')); }

    function abrirPainel(gatilho, opcoes, valor, aoEscolher) {
        fecharPainel();
        const painel = document.createElement('div');
        painel.className = 'mc-painel';
        painel.innerHTML = '<input type="text" class="mc-busca" placeholder="Pesquisar por nome ou código..." autocomplete="off" aria-label="Pesquisar produto">'
            + '<ul class="mc-lista" role="listbox"></ul>';
        document.body.appendChild(painel);
        const r = gatilho.getBoundingClientRect();
        const abaixo = window.innerHeight - r.bottom;
        painel.style.left = Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 280) - 8)) + 'px';
        painel.style.minWidth = r.width + 'px';
        if (abaixo < 280 && r.top > abaixo) { painel.style.bottom = (window.innerHeight - r.top + 4) + 'px'; }
        else { painel.style.top = (r.bottom + 4) + 'px'; }
        gatilho.setAttribute('aria-expanded', 'true');

        const busca = painel.querySelector('.mc-busca');
        const lista = painel.querySelector('.mc-lista');
        let visiveis = [], ativo = 0;
        function desenhar() {
            const q = Core.semAcento(busca.value);
            visiveis = [{ id: null, nome: '— nenhum —', nenhum: true }].concat(opcoes.filter(o => !q || textoBusca(o).includes(q)).slice(0, 200));
            if (ativo >= visiveis.length) ativo = visiveis.length - 1;
            lista.innerHTML = visiveis.map((o, i) => o.nenhum
                ? `<li class="mc-opcao mc-opcao-nenhum${i === ativo ? ' ativo' : ''}" data-i="${i}" role="option">— nenhum —</li>`
                : `<li class="mc-opcao${i === ativo ? ' ativo' : ''}${String(o.id) === String(valor) ? ' atual' : ''}" data-i="${i}" data-id="${esc(o.id)}" role="option">`
                    + `<span class="mc-opcao-cod">${esc(o.codigo || '—')}</span><span class="mc-opcao-nome">${esc(o.nome)}</span><span class="mc-opcao-un">${esc(o.unidade || '')}</span></li>`).join('');
            if (visiveis.length === 1 && q) lista.insertAdjacentHTML('beforeend', '<li class="mc-vazio">Nenhum produto encontrado</li>');
            const el = lista.querySelector('.ativo'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
        }
        function escolher(i) {
            const o = visiveis[i]; if (!o) return;
            fecharPainel();
            aoEscolher(o.nenhum ? null : o.id);
            gatilho.focus();
        }
        busca.addEventListener('input', () => { ativo = 0; desenhar(); });
        busca.addEventListener('keydown', ev => {
            if (ev.key === 'ArrowDown') { ev.preventDefault(); ativo = Math.min(visiveis.length - 1, ativo + 1); desenhar(); }
            else if (ev.key === 'ArrowUp') { ev.preventDefault(); ativo = Math.max(0, ativo - 1); desenhar(); }
            else if (ev.key === 'Enter') { ev.preventDefault(); escolher(ativo); }
            else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fecharPainel(); gatilho.focus(); }
            else if (ev.key === 'Tab') { fecharPainel(); }
        });
        lista.addEventListener('mousedown', ev => { ev.preventDefault(); });
        lista.addEventListener('click', ev => { const li = ev.target.closest('.mc-opcao'); if (li) escolher(+li.dataset.i); });
        lista.addEventListener('mousemove', ev => { const li = ev.target.closest('.mc-opcao'); if (li && +li.dataset.i !== ativo) { ativo = +li.dataset.i; lista.querySelectorAll('.mc-opcao').forEach(x => x.classList.toggle('ativo', +x.dataset.i === ativo)); } });
        const fora = ev => { if (!painel.contains(ev.target) && !gatilho.contains(ev.target)) fecharPainel(); };
        // um scroll pendente (da rolagem que trouxe o gatilho a vista) pode chegar depois de abrir: so fecha se o gatilho saiu do lugar
        const rolou = ev => { if (painel.contains(ev.target)) return; const n = gatilho.getBoundingClientRect(); if (Math.abs(n.top - r.top) > 1 || Math.abs(n.left - r.left) > 1) fecharPainel(); };
        document.addEventListener('mousedown', fora, true);
        document.addEventListener('scroll', rolou, true);
        window.addEventListener('resize', fecharPainel);
        painelAberto = { painel, gatilho, fora, rolou };
        desenhar();
        busca.focus();
    }

    // Monta o seletor dentro de `host`; `aoMudar(idOuNull)` recebe a escolha.
    function seletorPesquisavel(host, { campo, valor, opcoes, aoMudar }) {
        const achado = valor === null || valor === undefined ? null : opcoes.find(o => String(o.id) === String(valor));
        const semProduto = valor !== null && valor !== undefined && !achado;
        const gatilho = document.createElement('button');
        gatilho.type = 'button';
        gatilho.className = 'mc-sel' + (semProduto ? ' mc-sel-erro' : '');
        gatilho.dataset.campo = campo;
        gatilho.setAttribute('aria-haspopup', 'listbox');
        gatilho.setAttribute('aria-expanded', 'false');
        const txt = achado ? achado.nome : (semProduto ? 'produto não encontrado' : '— nenhum —');
        gatilho.innerHTML = `<span class="mc-sel-txt${achado ? '' : ' vazio'}">${esc(txt)}</span><span class="mc-sel-seta" aria-hidden="true">▾</span>`;
        if (achado && achado.codigo) gatilho.title = achado.codigo + ' — ' + achado.nome;
        gatilho.addEventListener('click', () => {
            if (painelAberto && painelAberto.gatilho === gatilho) { fecharPainel(); return; }
            abrirPainel(gatilho, opcoes, valor, id => aoMudar(id));
        });
        host.innerHTML = '';
        host.appendChild(gatilho);
        return gatilho;
    }

    // ── Janela ────────────────────────────────────────────────────────────────
    function opcoesMateriais() {
        return materiais().map(m => ({ id: m.id, codigo: m.referencia || '', nome: m.nome || '', unidade: m.unidade || 'un' }))
            .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    }
    function rotuloAtual() { return (Core.MODELOS.find(m => m.chave === atual) || {}).rotulo || ''; }

    function htmlCartoes() {
        return Core.MODELOS.map(m => `<button type="button" class="mc-modelo${m.chave === atual ? ' selecionado' : ''}" data-modelo="${m.chave}" aria-pressed="${m.chave === atual}">`
            + `<span class="mc-modelo-icone">${ICONE}</span><span class="mc-modelo-nome">${esc(m.rotulo)}</span><span class="mc-modelo-seta" aria-hidden="true">›</span></button>`).join('');
    }

    function htmlConfig() {
        const cfg = rascunho[atual];
        const esp = v => v === null || v === undefined ? '' : String(v).replace('.', ',');
        return `<h4 class="mc-titulo-config">Configuração do Modelo ${esc(rotuloAtual())}</h4>
            <div class="mc-colunas">
                <div class="mc-coluna">
                    <h5>Acessórios Padrão</h5>
                    ${CAMPOS_ACESSORIO.map(c => `<div class="mc-linha"><label>${c.rotulo}</label><div class="mc-sel-host" data-campo="${c.campo}"></div>`
                        // a caixa da corda fica na propria linha da corda, logo abaixo do produto
                        + (c.campo === 'corda_id' ? `<label class="mc-check mc-check-linha"><input type="checkbox" id="mc-usa-corda"${cfg.usa_corda ? ' checked' : ''}> Utiliza corda de espaçamento / Rosário</label>`
                            + '<p class="mc-dica mc-check-linha">Marcado, a corda é calculada com o espaçamento dos rodízios.</p>' : '')
                        + '</div>').join('')}
                </div>
                <div class="mc-coluna">
                    <h5>Regras de Cálculo</h5>
                    <div class="mc-linha"><label for="mc-esp-rodizio">Espaçamento entre rodízios</label>
                        <div class="mc-campo-un"><input type="text" id="mc-esp-rodizio" inputmode="decimal" autocomplete="off" placeholder="Ex.: 8" value="${esc(esp(cfg.esp_rodizio_cm_txt !== undefined ? cfg.esp_rodizio_cm_txt : cfg.esp_rodizio_cm))}"><span>cm</span></div></div>
                </div>
            </div>
            <div class="mc-erro" id="mc-erro" role="alert" hidden></div>`;
    }

    function desenharConfig() {
        const cfg = rascunho[atual];
        const opcoes = opcoesMateriais();
        document.getElementById('mc-cartoes').innerHTML = htmlCartoes();
        const alvo = document.getElementById('mc-config');
        alvo.innerHTML = htmlConfig();
        alvo.querySelectorAll('.mc-sel-host').forEach(host => {
            const campo = host.dataset.campo;
            const montar = () => seletorPesquisavel(host, { campo, valor: rascunho[atual][campo], opcoes, aoMudar: id => { rascunho[atual][campo] = id; montar(); } });
            montar();
        });
        const guardaEsp = (id, campo) => document.getElementById(id).addEventListener('input', ev => {
            // guarda o texto digitado (a validacao acontece ao salvar); numero valido vai para a config
            rascunho[atual][campo + '_txt'] = ev.target.value;
            const n = Core.numero(ev.target.value);
            rascunho[atual][campo] = n !== null && n > 0 ? n : null;
            document.getElementById('mc-erro').hidden = true;
        });
        guardaEsp('mc-esp-rodizio', 'esp_rodizio_cm');
        document.getElementById('mc-usa-corda').addEventListener('change', ev => { rascunho[atual].usa_corda = ev.target.checked; });
        // erro de validacao pendente neste modelo
        if (cfgErroPendente && cfgErroPendente.chave === atual) mostrarErro(cfgErroPendente.msg);
        cfgErroPendente = null;
    }
    let cfgErroPendente = null;
    function mostrarErro(msg) { const e = document.getElementById('mc-erro'); if (e) { e.textContent = msg; e.hidden = false; } }

    // ── Aba Materiais de Instalacao: por kit de fixacao, trilho/varao, suportes, ponteira e espacamento ──
    const CAMPOS_INSTALACAO = [
        { campo: 'produto_id', sufixo: '', rotulo: 'Trilho ou Varão' },
        { campo: 'suporte_teto_id', sufixo: '-suporte_teto', rotulo: 'Suporte (Teto)' },
        { campo: 'suporte_parede_id', sufixo: '-suporte_parede', rotulo: 'Suporte (Parede)' },
        { campo: 'ponteira_id', sufixo: '-ponteira', rotulo: 'Ponteira' }
    ];
    let instErroPendente = null;
    function kitsInstalacao() {
        const kits = (typeof db !== 'undefined' && db.kits) || [];
        return kits.filter(k => typeof ehKitFixacao === 'function' ? ehKitFixacao(k) : false)
            .slice().sort((x, y) => String(x.nome).localeCompare(String(y.nome), 'pt-BR'));
    }
    function instRascunho(kitId) {
        if (!rascunhoInst[kitId]) rascunhoInst[kitId] = { produto_id: null, suporte_teto_id: null, suporte_parede_id: null, ponteira_id: null, esp_suporte_cm: null };
        return rascunhoInst[kitId];
    }
    function desenharInstalacao() {
        const alvo = document.getElementById('mc-instalacao');
        const kits = kitsInstalacao();
        const opcoes = opcoesMateriais();
        const esp = v => v === null || v === undefined ? '' : String(v).replace('.', ',');
        alvo.innerHTML = '<h4 class="mc-titulo-config">Materiais de Instalação</h4>'
            + '<p class="mc-dica mc-dica-inst">Produtos padrão do estoque para cada Material de Instalação. No pedido: trilho/varão = largura da cortina (m); suporte do local escolhido (teto ou parede) pelo espaçamento; ponteira = 2 por ambiente.</p>'
            + (kits.length ? kits.map(k => {
                const c = rascunhoInst[k.id] || {};
                const txt = c.esp_suporte_cm_txt !== undefined ? c.esp_suporte_cm_txt : c.esp_suporte_cm;
                return `<div class="mc-bloco-inst"><h5>${esc(k.nome)}`
                    + `${(k.itens || []).length ? '<span class="mc-aviso-kit">este kit já tem itens na composição</span>' : ''}</h5>`
                    + CAMPOS_INSTALACAO.map(f => `<div class="mc-linha mc-linha-inst"><label>${f.rotulo}</label><div class="mc-sel-host" data-kit="${esc(k.id)}" data-chave="${f.campo}" data-campo="inst-${esc(k.id)}${f.sufixo}"></div></div>`).join('')
                    + `<div class="mc-linha mc-linha-inst"><label for="mc-esp-sup-${esc(k.id)}">Espaçamento entre suportes</label>`
                    + `<div class="mc-campo-un"><input type="text" id="mc-esp-sup-${esc(k.id)}" data-kit="${esc(k.id)}" inputmode="decimal" autocomplete="off" placeholder="Ex.: 60" value="${esc(esp(txt))}"><span>cm</span></div></div></div>`;
            }).join('')
                : '<p class="mc-dica">Nenhum Material de Instalação cadastrado em Kits.</p>')
            + '<div class="mc-erro" id="mc-erro-inst" role="alert" hidden></div>';
        alvo.querySelectorAll('.mc-sel-host').forEach(host => {
            const kitId = host.dataset.kit, chave = host.dataset.chave, campo = host.dataset.campo;
            const montar = () => seletorPesquisavel(host, { campo, valor: rascunhoInst[kitId] ? rascunhoInst[kitId][chave] : null, opcoes,
                aoMudar: id => { instRascunho(kitId)[chave] = id; montar(); } });
            montar();
        });
        alvo.querySelectorAll('input[data-kit]').forEach(inp => inp.addEventListener('input', ev => {
            // guarda o texto digitado (validacao ao salvar); numero valido vai para a config
            const c = instRascunho(inp.dataset.kit);
            c.esp_suporte_cm_txt = ev.target.value;
            const n = Core.numero(ev.target.value);
            c.esp_suporte_cm = n !== null && n > 0 ? n : null;
            document.getElementById('mc-erro-inst').hidden = true;
        }));
        if (instErroPendente) { const e = document.getElementById('mc-erro-inst'); e.textContent = instErroPendente; e.hidden = false; instErroPendente = null; }
    }
    // ── Aba Modelos de Persianas: adicionais (guia niveladora, bando) por modelo cadastrado ──
    function modelosPersiana() {
        const mapa = new Map();
        ((typeof db !== 'undefined' && db.persianas) || []).forEach(p => {
            const nome = String(p && p.modelo !== undefined && p.modelo !== null ? p.modelo : '').trim();
            const chave = Core.chaveModeloPersiana(nome);
            if (chave && !mapa.has(chave)) mapa.set(chave, nome);
        });
        return Array.from(mapa, ([chave, rotulo]) => ({ chave, rotulo })).sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
    }
    function adicionalRascunho(chave, adic) {
        if (!rascunhoPers[chave]) rascunhoPers[chave] = {};
        if (!rascunhoPers[chave][adic]) rascunhoPers[chave][adic] = { ativo: false, forma: 'metro', valor: 0 };
        return rascunhoPers[chave][adic];
    }
    function desenharPersianas() {
        const alvo = document.getElementById('mc-persianas');
        const modelos = modelosPersiana();
        if (!modelos.length) {
            alvo.innerHTML = '<p class="mc-dica">Nenhum modelo de persiana cadastrado. Cadastre persianas em Catálogo > Persianas.</p><div class="mc-erro" id="mc-erro-pers" role="alert" hidden></div>';
            return;
        }
        if (!modelos.some(m => m.chave === persAtual)) persAtual = modelos[0].chave;
        const rotulo = modelos.find(m => m.chave === persAtual).rotulo;
        const cartoes = modelos.map(m => `<button type="button" class="mc-modelo${m.chave === persAtual ? ' selecionado' : ''}" data-pers-modelo="${esc(m.chave)}" aria-pressed="${m.chave === persAtual}">`
            + `<span class="mc-modelo-icone">${ICONE_PERSIANA}</span><span class="mc-modelo-nome">${esc(m.rotulo)}</span><span class="mc-modelo-seta" aria-hidden="true">›</span></button>`).join('');
        const cfg = rascunhoPers[persAtual] || {};
        const blocos = Core.ADICIONAIS_PERSIANA.map(a => {
            const c = cfg[a.chave] || { ativo: false, forma: 'metro', valor: 0 };
            const num = c.valor_txt !== undefined ? Core.numero(c.valor_txt) : (c.ativo || c.valor ? c.valor : null);   // ativo salvo com 0 reabre como R$ 0,00
            const bruto = num === null ? '' : MascarasCore.formatarMoeda(num);
            return `<div class="mc-coluna">
                <h5>${esc(a.rotulo)}</h5>
                <label class="mc-check"><input type="checkbox" id="mp-${a.chave}-ativo"${c.ativo ? ' checked' : ''}> Ativo</label>
                <div class="mc-linha"><label for="mp-${a.chave}-forma">Forma de cobrança</label>
                    <select id="mp-${a.chave}-forma">${Core.FORMAS_COBRANCA.map(f => `<option value="${f.v}"${c.forma === f.v ? ' selected' : ''}>${esc(f.l)}</option>`).join('')}</select></div>
                <div class="mc-linha"><label for="mp-${a.chave}-valor">Valor</label>
                    <div class="mc-campo-un"><input type="text" id="mp-${a.chave}-valor" inputmode="decimal" data-moeda autocomplete="off" placeholder="R$ 0,00" value="${esc(bruto)}"></div></div>
            </div>`;
        }).join('');
        alvo.innerHTML = `<div class="mc-cartoes" id="mc-cartoes-pers">${cartoes}</div>
            <h4 class="mc-titulo-config">Adicionais do Modelo ${esc(rotulo)}</h4>
            <div class="mc-colunas">${blocos}</div>
            <div class="mc-erro" id="mc-erro-pers" role="alert" hidden></div>`;
        document.getElementById('mc-cartoes-pers').addEventListener('click', ev => { const b = ev.target.closest('.mc-modelo'); if (b) { persAtual = b.dataset.persModelo; desenharPersianas(); } });
        Core.ADICIONAIS_PERSIANA.forEach(a => {
            const quando = () => document.getElementById('mc-erro-pers').hidden = true;
            document.getElementById('mp-' + a.chave + '-ativo').addEventListener('change', ev => {
                const c = adicionalRascunho(persAtual, a.chave);
                c.ativo = ev.target.checked;
                if (c.ativo && c.valor_txt === undefined && !c.valor) c.valor_txt = '';   // recem-ativado sem valor: vazio, nao zero
                quando();
            });
            document.getElementById('mp-' + a.chave + '-forma').addEventListener('change', ev => { adicionalRascunho(persAtual, a.chave).forma = ev.target.value; });
            document.getElementById('mp-' + a.chave + '-valor').addEventListener('input', ev => {
                const c = adicionalRascunho(persAtual, a.chave);
                const n = window.lerCampoMoeda ? window.lerCampoMoeda(ev.target) : Core.numero(ev.target.value);
                c.valor_txt = n === null ? '' : String(n);   // texto numerico ('' = vazio) ate salvar
                c.valor = n !== null && n > 0 ? n : 0;
                quando();
            });
        });
        if (persErroPendente) { const e = document.getElementById('mc-erro-pers'); e.textContent = persErroPendente; e.hidden = false; persErroPendente = null; }
    }

    function mostrarAba(nome) {
        fecharPainel();
        aba = nome;
        document.querySelectorAll('#modelos-overlay .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.aba === nome));
        document.getElementById('mc-painel-modelos').hidden = nome !== 'modelos';
        document.getElementById('mc-instalacao').hidden = nome !== 'instalacao';
        document.getElementById('mc-persianas').hidden = nome !== 'persianas';
        if (nome === 'instalacao') desenharInstalacao();
        if (nome === 'persianas') desenharPersianas();
    }

    function selecionar(chave) {
        fecharPainel();
        atual = chave;
        desenharConfig();
    }

    function fechar() {
        fecharPainel();
        const ov = document.getElementById('modelos-overlay');
        if (ov) ov.remove();
        document.removeEventListener('keydown', teclaGeral, true);
        rascunho = null;
        rascunhoInst = null;
        rascunhoPers = null;
    }
    function teclaGeral(ev) { if (ev.key === 'Escape' && !painelAberto) fechar(); }

    function salvar() {
        fecharPainel();
        for (const m of Core.MODELOS) {
            const c = rascunho[m.chave];
            const erros = Core.validarConfig({
                esp_rodizio_cm: c.esp_rodizio_cm_txt !== undefined ? c.esp_rodizio_cm_txt : c.esp_rodizio_cm
            });
            if (erros.length) {
                cfgErroPendente = { chave: m.chave, msg: (m.chave === atual ? '' : 'Modelo ' + m.rotulo + ' — ') + erros.join(' ') };
                mostrarAba('modelos');   // o erro fica na aba dos modelos: mostra ela antes
                selecionar(m.chave);
                return;
            }
        }
        for (const k of kitsInstalacao()) {
            const c = rascunhoInst[k.id];
            if (!c) continue;
            const erros = Core.validarInstalacao({ esp_suporte_cm: c.esp_suporte_cm_txt !== undefined ? c.esp_suporte_cm_txt : c.esp_suporte_cm });
            if (erros.length) {
                instErroPendente = k.nome + ' — ' + erros.join(' ');
                mostrarAba('instalacao');
                return;
            }
        }
        for (const m of modelosPersiana()) {
            const c = rascunhoPers[m.chave] || {};
            for (const a of Core.ADICIONAIS_PERSIANA) {
                const ad = c[a.chave] || {};
                const erros = Core.validarAdicional({ ativo: ad.ativo, valor: ad.valor_txt !== undefined ? ad.valor_txt : (ad.ativo ? ad.valor : '') });
                if (erros.length) {
                    persErroPendente = 'Modelo ' + m.rotulo + ' — ' + a.rotulo + ': ' + erros.join(' ');
                    persAtual = m.chave;
                    mostrarAba('persianas');
                    return;
                }
            }
        }
        const saida = {};
        Core.MODELOS.forEach(m => { saida[m.chave] = Core.normalizarConfig(rascunho[m.chave]); });
        saida.instalacao = Core.normalizarInstalacao(rascunhoInst);
        saida.persianas = Core.normalizarPersianas(rascunhoPers);
        try { localStorage.setItem(Core.CHAVE_STORAGE, JSON.stringify(saida)); }
        catch (e) { mostrarErro('Não foi possível salvar a configuração neste navegador.'); return; }
        fechar();
        if (typeof toast === 'function') toast('Configuração dos modelos salva.');
    }

    function abrirConfigurarModelos() {
        const velho = document.getElementById('modelos-overlay');
        if (velho) velho.remove();
        rascunho = Core.lerTodas(lerStorage());
        rascunhoInst = Core.lerInstalacao(lerStorage());
        rascunhoPers = Core.lerPersianas(lerStorage());
        persAtual = null;
        aba = 'modelos';
        atual = Core.MODELOS[0].chave;
        const ov = document.createElement('div');
        ov.id = 'modelos-overlay';
        ov.className = 'modal-overlay';
        ov.innerHTML = `<div class="modal-box mc-box" role="dialog" aria-modal="true" aria-labelledby="mc-titulo">
            <div class="modal-header">
                <div>
                    <h3 id="mc-titulo" style="margin:0">Configurar Modelos de Cortinas</h3>
                    <p class="mc-sub">Selecione um modelo para configurar seus acessórios e regras de cálculo.</p>
                </div>
                <button type="button" class="modal-close" id="mc-fechar" aria-label="Fechar">×</button>
            </div>
            <div class="modal-body">
                <div class="tab-nav" role="tablist">
                    <button type="button" class="tab-btn active" data-aba="modelos" role="tab">Modelos de Cortinas</button>
                    <button type="button" class="tab-btn" data-aba="instalacao" role="tab">Materiais de Instalação</button>
                    <button type="button" class="tab-btn" data-aba="persianas" role="tab">Modelos de Persianas</button>
                </div>
                <div id="mc-painel-modelos">
                    <div class="mc-cartoes" id="mc-cartoes"></div>
                    <div id="mc-config"></div>
                </div>
                <div id="mc-instalacao" hidden></div>
                <div id="mc-persianas" hidden></div>
            </div>
            <div class="mc-rodape">
                <button type="button" class="btn btn-outline" id="mc-cancelar">Cancelar</button>
                <button type="button" class="btn btn-success" id="mc-salvar">Salvar Configuração</button>
            </div>
        </div>`;
        document.body.appendChild(ov);
        document.getElementById('mc-cartoes').addEventListener('click', ev => { const b = ev.target.closest('.mc-modelo'); if (b) selecionar(b.dataset.modelo); });
        ov.querySelector('.tab-nav').addEventListener('click', ev => { const b = ev.target.closest('.tab-btn'); if (b) mostrarAba(b.dataset.aba); });
        document.getElementById('mc-fechar').addEventListener('click', fechar);
        document.getElementById('mc-cancelar').addEventListener('click', fechar);
        document.getElementById('mc-salvar').addEventListener('click', salvar);
        document.addEventListener('keydown', teclaGeral, true);
        desenharConfig();
    }

    // O botao so aparece para quem pode editar o Estoque (mesmo criterio do Balanco no resto do sistema).
    function ajustarBotao() {
        const b = document.getElementById('btn-config-modelos');
        if (!b) return;
        let pode = true;
        try { if (typeof temAcesso === 'function') pode = temAcesso('estoque', 'completo'); } catch (e) { pode = true; }
        if (!pode) b.style.display = 'none';
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ajustarBotao); else ajustarBotao();

    window.abrirConfigurarModelos = abrirConfigurarModelos;
    window.ModelosCortinaUI = { seletorPesquisavel };
})();
