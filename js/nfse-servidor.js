'use strict';
// Conversa do navegador com o servidor local do SCTech (/api/nfse/*) para a NFS-e. Global: NfseServidor.
// - Toda chamada e POST com JSON e o cabecalho X-SCTech: 1 (o servidor recusa o resto).
// - SENHA DO CERTIFICADO: pedida numa janela propria quando o servidor ainda nao a tem; enviada SO para /api/nfse/certificado;
//   o campo e limpo logo depois. Nunca vai para localStorage, IndexedDB, console ou mensagem de erro. O servidor a guarda so na memoria.
(function (raiz) {

    const SENHA_ID = 'nfse-senha-overlay';
    let _shaSessao = null;    // sha256 que o servidor devolveu nesta pagina (igual ao de sc_empresa.certificado.sha256 quando o navegador calcula o mesmo hash)
    const MSG_OFFLINE = 'Não foi possível falar com o servidor do SCTech. Abra o sistema pelo Iniciar-SCTech.bat (http://localhost:3210) e não feche a janela preta.';

    const el = id => document.getElementById(id);
    const lerEmpresa = () => (typeof getEmpresa === 'function' ? getEmpresa() : JSON.parse(localStorage.getItem('sc_empresa') || '{}'));

    // POST /api/nfse/<rota>. Resolve { status, json }. Rejeita com { offline:true, mensagem } se nao falou com o servidor
    // ou se o tempo acabou (o chamador decide o que isso significa: antes de enviar = nada saiu; durante o envio = resultado desconhecido).
    // Diagnostico: cada chamada deixa rota, status, duracao e um resumo do resultado em NfseDiag (NUNCA o corpo enviado: tem senha e arquivo do certificado).
    const dg = (tipo, d) => { try { if (typeof NfseDiag !== 'undefined') NfseDiag.registrar(tipo, d); } catch (e) { /* diagnostico nunca atrapalha */ } };
    // prefixo (opcional): 'nfe' fala com /api/nfe/<rota> (NF-e); sem ele, /api/nfse/<rota> como sempre.
    async function api(rota, corpo, ms, prefixo) {
        const t0 = Date.now();
        const rotaDg = prefixo ? prefixo + '/' + rota : rota;
        try {
            const r = await apiBruta(rota, corpo, ms, prefixo);
            if (rota !== 'diagnostico') dg('api', Object.assign({ rota: rotaDg, status: r.status, ms: Date.now() - t0 }, typeof NfseDiag !== 'undefined' ? NfseDiag.resumoApi(r.json) : {}));
            return r;
        } catch (e) {
            if (rota !== 'diagnostico') dg('api', { rota: rotaDg, offline: true, abortou: !!(e && e.abortou), ms: Date.now() - t0, mensagem: e && e.mensagem });
            throw e;
        }
    }
    async function apiBruta(rota, corpo, ms, prefixo) {
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const t = ctl ? setTimeout(() => ctl.abort(), ms || 30000) : null;
        let r;
        try {
            r = await fetch('/api/' + (prefixo || 'nfse') + '/' + rota, {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SCTech': '1' },
                body: JSON.stringify(corpo || {}), signal: ctl ? ctl.signal : undefined, cache: 'no-store'
            });
        } catch (e) {
            throw { offline: true, abortou: !!(ctl && ctl.signal.aborted), mensagem: ctl && ctl.signal.aborted ? 'O servidor do SCTech demorou demais para responder.' : MSG_OFFLINE };
        } finally { if (t) clearTimeout(t); }
        let json = null;
        try { json = await r.json(); } catch (e) { json = null; }
        if (!json) throw { offline: true, abortou: false, mensagem: MSG_OFFLINE };
        return { status: r.status, json };
    }

    function paraBase64(buf) {
        const b = new Uint8Array(buf); let s = '';
        for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
        return btoa(s);
    }

    // ---------- janela da senha ----------
    // Resolve a senha digitada, ou null se o usuario cancelar. O campo e esvaziado e a janela removida antes de resolver.
    function pedirSenha(aviso) {
        return new Promise(resolve => {
            const antigo = el(SENHA_ID); if (antigo) antigo.remove();
            const o = document.createElement('div');
            o.id = SENHA_ID;
            o.className = 'sc-modal-overlay';
            o.innerHTML = '<div class="sc-modal-box" role="dialog" aria-modal="true" aria-labelledby="nfse-senha-titulo" style="text-align:left">'
                + '<h3 id="nfse-senha-titulo" style="margin:0 0 6px;color:var(--primary)">Senha do certificado</h3>'
                + '<p style="font-size:13px;margin:0 0 12px;color:var(--text-strong)">Digite a senha do certificado A1 para assinar e enviar a nota. Ela fica só na memória do servidor, nunca é gravada, e some ao fechar a janela preta.</p>'
                + '<div class="form-group"><label for="nfse-senha-campo">Senha</label><input type="password" id="nfse-senha-campo" autocomplete="new-password"></div>'
                + '<div id="nfse-senha-aviso" role="alert" style="color:#F43927;font-size:13px;min-height:18px;margin-bottom:8px"></div>'
                + '<div class="sc-modal-btns"><button type="button" class="btn btn-outline" id="nfse-senha-cancelar">Cancelar</button>'
                + '<button type="button" class="btn btn-success" id="nfse-senha-ok">Continuar</button></div></div>';
            document.body.appendChild(o);
            const campo = el('nfse-senha-campo');
            el('nfse-senha-aviso').textContent = aviso || '';
            const fim = valor => { campo.value = ''; o.remove(); document.removeEventListener('keydown', tecla, true); resolve(valor); };
            const confirmar = () => { if (!campo.value) { el('nfse-senha-aviso').textContent = 'Digite a senha.'; return; } fim(campo.value); };
            const tecla = e => { if (e.key === 'Escape') { e.stopPropagation(); fim(null); } else if (e.key === 'Enter' && o.contains(document.activeElement)) { e.preventDefault(); confirmar(); } };
            el('nfse-senha-ok').addEventListener('click', confirmar);
            el('nfse-senha-cancelar').addEventListener('click', () => fim(null));
            document.addEventListener('keydown', tecla, true);
            campo.focus();
        });
    }

    // ---------- certificado no servidor ----------
    // -> { ok:true, sha256 } | { ok:false, motivo:'cancelado'|'offline'|'sem_certificado'|'erro', mensagem }
    async function garantirCertificado() {
        const meta = lerEmpresa().certificado || null;
        if (!meta || !meta.sha256) return { ok: false, motivo: 'sem_certificado', mensagem: 'Anexe o certificado digital A1 da empresa em Configurações fiscais.' };
        let reg = null;
        try { reg = typeof CertificadoA1 !== 'undefined' ? await CertificadoA1.lerArquivo() : null; } catch (e) { reg = null; }
        if (!reg || !reg.bytes) return { ok: false, motivo: 'sem_certificado', mensagem: 'O arquivo do certificado não está neste navegador. Anexe o certificado de novo em Configurações fiscais.' };
        try {
            const s = await api('certificado/situacao', { sha256: _shaSessao || meta.sha256 });
            if (s.json.ok && s.json.carregado) return { ok: true, sha256: _shaSessao || meta.sha256 };
        } catch (e) { return { ok: false, motivo: 'offline', mensagem: e.mensagem }; }
        let aviso = '';
        for (;;) {
            let senha = await pedirSenha(aviso);
            if (senha == null) return { ok: false, motivo: 'cancelado', mensagem: 'A senha do certificado não foi informada.' };
            let r;
            try { r = await api('certificado', { pfxB64: paraBase64(reg.bytes), senha }); }
            catch (e) { senha = ''; return { ok: false, motivo: 'offline', mensagem: e.mensagem }; }
            senha = '';
            if (r.json.ok) { _shaSessao = r.json.sha256; return { ok: true, sha256: r.json.sha256, titular: r.json.titular }; }
            if (r.json.erro === 'senha') { aviso = 'Senha incorreta — confira e tente de novo.'; continue; }
            return { ok: false, motivo: 'erro', mensagem: r.json.mensagem || 'Não foi possível abrir o certificado.' };
        }
    }

    async function esquecer() {
        try { await api('certificado/esquecer', {}); } catch (e) { return { ok: false, mensagem: e.mensagem }; }
        _shaSessao = null;
        return { ok: true };
    }

    // O servidor esqueceu (reiniciou): a proxima chamada pede a senha de novo.
    const esquecerLocal = () => { _shaSessao = null; };

    const apiNfe = (rota, corpo, ms) => api(rota, corpo, ms, 'nfe');

    raiz.NfseServidor = { api, apiNfe, garantirCertificado, esquecer, esquecerLocal, pedirSenha, paraBase64, MSG_OFFLINE };
})(window);
