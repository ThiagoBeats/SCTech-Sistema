'use strict';
// Seletor fiscal com busca: campo de texto + lista (combobox) sobre uma tabela oficial de TabelasFiscaisCore.
// O valor gravado e so o codigo (input hidden com o id pedido). Nada vem preenchido nem sugerido.
// A tabela e carregada na primeira vez que o campo e usado (ou ao montar com valor inicial).
(function (raiz) {
    const doc = raiz.document;
    const versao = (function () {
        const s = doc && doc.currentScript;
        const m = s && /[?&]v=([^&]+)/.exec(s.src || '');
        return m ? decodeURIComponent(m[1]) : '';
    })();
    const instancias = {};
    const ATRASO = 150;

    function nucleo() { return raiz.TabelasFiscaisCore; }
    function titulo(nome) { const c = nucleo(); return (c.meta(nome) && c.meta(nome).titulo) || (c.TITULOS && c.TITULOS[nome]) || nome; }
    function msgFalha(nome) { return 'Não foi possível carregar a tabela ' + titulo(nome) + '. Recarregue a página.'; }

    function montar(el, opcoes) {
        const o = opcoes || {};
        const id = o.id, tabela = o.tabela;
        const vazio = o.vazio == null ? 'Digite o código ou parte da descrição' : o.vazio;
        const C = nucleo();
        let ativo = -1, resultados = [], timer = null, aberta = false, falhou = false, seq = 0, pendente = false, morto = false, tBlur = null, suprimir = false;

        // Remontar no mesmo id: desmonta a instancia anterior. No mesmo container o hidden e preservado (ouvintes diretos de change
        // sobrevivem); em outro container so os nos da instancia antiga sao removidos, para o id nao duplicar.
        const anterior = instancias[id];
        if (anterior) { anterior.destruir(); if (anterior.el !== el) anterior.nos.forEach(n => n.remove()); }
        const hiddenExistente = Array.from(el.children).find(n => n.tagName === 'INPUT' && n.type === 'hidden' && n.id === id) || null;
        if (hiddenExistente) el.removeChild(hiddenExistente);
        el.textContent = '';
        el.classList.add('sf');
        const campoId = id + '-busca', listaId = id + '-lista', atualId = id + '-atual';

        const label = doc.createElement('label');
        label.className = 'sf-rotulo';
        label.htmlFor = campoId;
        label.textContent = o.rotulo || titulo(tabela);

        const caixa = doc.createElement('div');
        caixa.className = 'sf-caixa';
        const busca = doc.createElement('input');
        busca.type = 'text'; busca.id = campoId; busca.className = 'sf-busca';
        busca.autocomplete = 'off'; busca.placeholder = vazio;
        busca.setAttribute('role', 'combobox');
        busca.setAttribute('aria-autocomplete', 'list');
        busca.setAttribute('aria-expanded', 'false');
        busca.setAttribute('aria-controls', listaId);
        busca.setAttribute('aria-describedby', atualId);
        const x = doc.createElement('button');
        x.type = 'button'; x.className = 'sf-limpar'; x.textContent = '×';
        x.setAttribute('aria-label', 'Limpar ' + (o.rotulo || titulo(tabela)));
        const lista = doc.createElement('div');
        lista.className = 'sf-lista'; lista.id = listaId;
        lista.setAttribute('role', 'listbox');
        lista.setAttribute('aria-label', o.rotulo || titulo(tabela));
        caixa.append(busca, x, lista);

        const atual = doc.createElement('div');
        atual.className = 'sf-atual'; atual.id = atualId;
        const hidden = hiddenExistente || doc.createElement('input');
        hidden.type = 'hidden'; hidden.id = id; hidden.value = '';
        el.append(label, caixa, atual, hidden);

        function textoAtual() {
            const v = hidden.value;
            if (!v) { atual.textContent = ''; atual.classList.remove('sf-atual-erro'); x.hidden = true; return; }
            x.hidden = false;
            const it = C.disponivel(tabela) ? C.obter(tabela, v) : null;
            if (it) { atual.textContent = it.codigo + ' — ' + it.descricao; atual.classList.remove('sf-atual-erro'); }
            else if (C.disponivel(tabela)) { atual.textContent = v + ' — não encontrado na tabela'; atual.classList.add('sf-atual-erro'); }
            else { atual.textContent = v; atual.classList.remove('sf-atual-erro'); }
        }
        function definir(codigo, silencioso) {
            const antes = hidden.value;
            hidden.value = codigo == null ? '' : String(codigo);
            textoAtual();
            if (!silencioso && antes !== hidden.value) hidden.dispatchEvent(new raiz.Event('change', { bubbles: true }));
        }
        function fechar() {
            seq++; pendente = false;
            aberta = false; ativo = -1;
            lista.classList.remove('aberta');
            busca.setAttribute('aria-expanded', 'false');
            busca.removeAttribute('aria-activedescendant');
        }
        function marcar(i) {
            const ops = lista.querySelectorAll('.sf-op');
            ops.forEach(n => { n.classList.remove('ativa'); n.setAttribute('aria-selected', 'false'); });
            ativo = i;
            if (i >= 0 && ops[i]) {
                ops[i].classList.add('ativa'); ops[i].setAttribute('aria-selected', 'true');
                busca.setAttribute('aria-activedescendant', ops[i].id);
                ops[i].scrollIntoView({ block: 'nearest' });
            } else busca.removeAttribute('aria-activedescendant');
        }
        function escolher(i) {
            const it = resultados[i];
            if (!it) return;
            busca.value = '';
            definir(it.codigo);
            fechar();
        }
        function desenhar() {
            lista.textContent = '';
            if (falhou) {
                const m = doc.createElement('div'); m.className = 'sf-msg'; m.textContent = msgFalha(tabela); lista.appendChild(m);
            } else if (!resultados.length) {
                const m = doc.createElement('div'); m.className = 'sf-msg'; m.textContent = 'Nenhum resultado'; lista.appendChild(m);
            } else {
                resultados.forEach((it, i) => {
                    const op = doc.createElement('div');
                    op.className = 'sf-op'; op.id = id + '-op-' + i;
                    op.setAttribute('role', 'option'); op.setAttribute('aria-selected', 'false');
                    const c = doc.createElement('span'); c.className = 'sf-cod'; c.textContent = it.codigo;
                    const d = doc.createElement('span'); d.className = 'sf-desc'; d.textContent = it.descricao;
                    op.append(c, d);
                    op.addEventListener('mousedown', e => e.preventDefault());
                    op.addEventListener('click', () => escolher(i));
                    lista.appendChild(op);
                });
            }
            aberta = true;
            lista.classList.add('aberta');
            busca.setAttribute('aria-expanded', 'true');
            marcar(-1);
        }
        function pesquisar() {
            resultados = C.buscar(tabela, busca.value, { filtro: o.filtro, data: o.data, limite: 50 });
            desenhar();
        }
        function garantir() {
            if (C.disponivel(tabela)) return Promise.resolve(true);
            return C.carregar([tabela], { versao }).then(r => { falhou = !r.ok; return r.ok; });
        }
        function abrir() {
            const meu = ++seq;
            pendente = true;
            garantir().then(ok => {
                if (morto || meu !== seq) return;
                pendente = false;
                if (!ok) { falhou = true; resultados = []; desenhar(); } else { falhou = false; pesquisar(); } });
        }

        busca.addEventListener('focus', () => {
            clearTimeout(tBlur); tBlur = null;   // refoco logo apos o blur (ex.: botao x): o fechamento pendente nao vale mais
            if (suprimir) { suprimir = false; return; }
            abrir();
        });
        busca.addEventListener('click', () => { if (!aberta) abrir(); });
        busca.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(() => { timer = null; abrir(); }, ATRASO);
        });
        busca.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!aberta) { abrir(); return; }
                const n = resultados.length;
                if (!n) return;
                marcar(e.key === 'ArrowDown' ? (ativo + 1) % n : (ativo <= 0 ? n - 1 : ativo - 1));
            } else if (e.key === 'Enter') {
                if (aberta) {
                    e.preventDefault();
                    if (timer) { clearTimeout(timer); timer = null; if (C.disponivel(tabela)) pesquisar(); }
                    if (ativo < 0 && resultados.length) marcar(0);
                    escolher(ativo);
                }
            } else if (e.key === 'Escape') {
                const consome = aberta || pendente || timer;
                clearTimeout(timer); timer = null;
                fechar();
                if (consome) { e.preventDefault(); e.stopPropagation(); }
            }
        });
        busca.addEventListener('blur', () => { clearTimeout(timer); timer = null; tBlur = setTimeout(() => { tBlur = null; if (!morto && doc.activeElement !== busca) fechar(); }, 0); });
        x.addEventListener('click', () => { busca.value = ''; definir(''); fechar(); busca.focus(); });

        function destruir() {
            morto = true; seq++;
            clearTimeout(timer); clearTimeout(tBlur);
            timer = tBlur = null;
            if (instancias[id] === inst) delete instancias[id];
        }
        // devolve o foco ao campo sem abrir a lista (ex.: depois de remontar a tela)
        function focar() { suprimir = true; busca.focus(); if (doc.activeElement !== busca) suprimir = false; }
        const inst = { el, nos: [label, caixa, atual, hidden], definir, busca, fechar, destruir, focar };
        instancias[id] = inst;
        definir(o.valor == null ? '' : o.valor, true);
        if (hidden.value && !C.disponivel(tabela)) {
            C.carregar([tabela], { versao }).then(() => textoAtual());
        }
    }

    function limpar(id) {
        const i = instancias[id];
        if (!i) return;
        i.busca.value = '';
        i.definir('');
        i.fechar();
    }

    function focar(id) {
        const i = instancias[id];
        if (i) i.focar();
    }

    raiz.SeletorFiscal = { montar, limpar, focar };
})(typeof self !== 'undefined' ? self : this);
