// Kanban do Painel de Producao: segurar o card (~500 ms) e arrastar para a coluna vizinha.
// Pointer Events (mouse e toque). Quem decide se pode mover e kanbanMover (app.js).
(function () {
    'use strict';
    var ESPERA_MS = 500;
    var TOLERANCIA_PX = 8;
    var ZONA_BORDA_PX = 40;
    var VEL_MAX_PX = 12;
    var IGNORAR = 'button, a, input, select, textarea, .btn-acoes, .menu-acoes';

    var st = null; // { card, id, pid, x0, y0, timer, ativo, fantasma, dx, dy, colAlvo, obs }

    function colunaEm(x, y) {
        var el = document.elementFromPoint(x, y);
        return el && el.closest ? el.closest('.kanban-col[data-status]') : null;
    }

    function marcarAlvo(col) {
        if (st.colAlvo === col) return;
        if (st.colAlvo) st.colAlvo.classList.remove('kanban-col-alvo');
        st.colAlvo = col;
        if (col) col.classList.add('kanban-col-alvo');
    }

    function posicionar(x, y) {
        if (!st.fantasma) return;
        st.fantasma.style.left = (x - st.dx) + 'px';
        st.fantasma.style.top = (y - st.dy) + 'px';
    }

    function limpar() {
        if (!st) return;
        var s = st;
        st = null;
        clearTimeout(s.timer);
        if (s.raf) cancelAnimationFrame(s.raf);
        if (s.obs) s.obs.disconnect();
        if (s.colAlvo) s.colAlvo.classList.remove('kanban-col-alvo');
        if (s.fantasma && s.fantasma.parentNode) s.fantasma.parentNode.removeChild(s.fantasma);
        if (s.card) {
            s.card.classList.remove('kanban-card-levantado');
            try { if (s.card.hasPointerCapture && s.card.hasPointerCapture(s.pid)) s.card.releasePointerCapture(s.pid); } catch (_) { /* ignore */ }
        }
        document.documentElement.classList.remove('kanban-arrastando');
        document.removeEventListener('pointermove', aoMover, true);
        document.removeEventListener('pointerup', aoSoltar, true);
        document.removeEventListener('pointercancel', aoCancelar, true);
        document.removeEventListener('keydown', aoTecla, true);
        document.removeEventListener('touchmove', travarRolagem, true);
        document.removeEventListener('contextmenu', travarMenu, true);
    }

    function travarRolagem(e) { if (st && st.ativo && e.cancelable) e.preventDefault(); }
    function travarMenu(e) { if (st) e.preventDefault(); }

    function suprimirProximoClique() {
        function engolir(e) { e.stopPropagation(); e.preventDefault(); }
        document.addEventListener('click', engolir, true);
        setTimeout(function () { document.removeEventListener('click', engolir, true); }, 350);
    }

    function levantar() {
        if (!st || !st.card.isConnected) { limpar(); return; }
        st.ativo = true;
        var r = st.card.getBoundingClientRect();
        st.dx = st.x0 - r.left;
        st.dy = st.y0 - r.top;
        var f = st.card.cloneNode(true);
        f.removeAttribute('data-pedido-id');
        f.classList.add('kanban-fantasma');
        f.style.width = r.width + 'px';
        f.style.left = r.left + 'px';
        f.style.top = r.top + 'px';
        document.body.appendChild(f);
        st.fantasma = f;
        st.card.classList.add('kanban-card-levantado');
        document.documentElement.classList.add('kanban-arrastando');
        try { st.card.setPointerCapture(st.pid); } catch (_) { /* ignore */ }
        // re-render do quadro troca os cards: cancela o arrasto
        var board = document.getElementById('kanban-board');
        if (board && window.MutationObserver) {
            st.obs = new MutationObserver(function () { if (st && !st.card.isConnected) limpar(); });
            st.obs.observe(board, { childList: true, subtree: true });
        }
        document.addEventListener('touchmove', travarRolagem, { capture: true, passive: false });
        st.px = st.x0;
        st.py = st.y0;
        marcarAlvo(colunaEm(st.x0, st.y0));
        st.raf = requestAnimationFrame(rolarBorda);
    }

    // Perto da borda esquerda/direita do quadro, rola o quadro (o toque nao rola sozinho durante o arrasto).
    function rolarBorda() {
        if (!st || !st.ativo) return;
        st.raf = requestAnimationFrame(rolarBorda);
        var board = document.getElementById('kanban-board');
        if (!board) return;
        var r = board.getBoundingClientRect();
        var v = 0;
        if (st.px < r.left + ZONA_BORDA_PX) v = -Math.min(1, (r.left + ZONA_BORDA_PX - st.px) / ZONA_BORDA_PX) * VEL_MAX_PX;
        else if (st.px > r.right - ZONA_BORDA_PX) v = Math.min(1, (st.px - (r.right - ZONA_BORDA_PX)) / ZONA_BORDA_PX) * VEL_MAX_PX;
        if (v) board.scrollLeft += v;
        marcarAlvo(colunaEm(st.px, st.py));
    }

    function aoMover(e) {
        if (!st || e.pointerId !== st.pid) return;
        if (!st.ativo) {
            if (Math.abs(e.clientX - st.x0) > TOLERANCIA_PX || Math.abs(e.clientY - st.y0) > TOLERANCIA_PX) limpar();
            return;
        }
        e.preventDefault();
        st.px = e.clientX;
        st.py = e.clientY;
        posicionar(e.clientX, e.clientY);
        marcarAlvo(colunaEm(e.clientX, e.clientY));
    }

    function aoSoltar(e) {
        if (!st || e.pointerId !== st.pid) return;
        if (!st.ativo) { limpar(); return; }
        var id = st.id;
        var origem = st.card.closest ? st.card.closest('.kanban-col[data-status]') : null;
        var destino = colunaEm(e.clientX, e.clientY);
        var ok = st.card.isConnected;
        limpar();
        suprimirProximoClique();
        if (ok && destino && destino !== origem && typeof kanbanMover === 'function') {
            kanbanMover(id, destino.getAttribute('data-status'));
        }
    }

    function aoCancelar(e) {
        if (!st || e.pointerId !== st.pid) return;
        var ativo = st.ativo;
        limpar();
        if (ativo) suprimirProximoClique();
    }

    function aoTecla(e) {
        if (e.key === 'Escape' && st) {
            var ativo = st.ativo;
            limpar();
            if (ativo) suprimirProximoClique();
        }
    }

    function aoApertar(e) {
        if (st) limpar();
        if (e.button !== 0 || e.isPrimary === false) return;
        var alvo = e.target;
        if (!alvo || !alvo.closest) return;
        if (alvo.closest(IGNORAR)) return;
        var card = alvo.closest('.kanban-card[data-pedido-id]');
        if (!card) return;
        st = { card: card, id: card.getAttribute('data-pedido-id'), pid: e.pointerId, x0: e.clientX, y0: e.clientY, ativo: false, timer: null, fantasma: null, dx: 0, dy: 0, colAlvo: null, obs: null, raf: 0, px: e.clientX, py: e.clientY };
        st.timer = setTimeout(levantar, ESPERA_MS);
        document.addEventListener('pointermove', aoMover, true);
        document.addEventListener('pointerup', aoSoltar, true);
        document.addEventListener('pointercancel', aoCancelar, true);
        document.addEventListener('keydown', aoTecla, true);
        document.addEventListener('contextmenu', travarMenu, true);
    }

    function iniciar() {
        var board = document.getElementById('kanban-board');
        if (!board) return;
        board.addEventListener('pointerdown', aoApertar);
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
    else iniciar();
})();
