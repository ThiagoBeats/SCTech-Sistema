'use strict';
// Certificado digital A1 (.pfx/.p12) em Configurar Empresa > Dados da Empresa. Global: CertificadoA1.
// - O ARQUIVO fica no IndexedDB proprio 'sctech_certificado' (loja 'a1', chave 'atual'), separado dos PDFs
//   ('sctech_arquivos'), que a restauracao de backup limpa. O backup nao leva o arquivo.
// - Os DADOS (titular, CNPJ, validade...) ficam em sc_empresa.certificado (sem segredo).
// - A SENHA nunca e guardada: so e usada na conferencia e o campo e limpo logo depois.
// A emissao real das notas acontece no servidor Node.js; o arquivo fica reservado para ser enviado la.
(function (raiz) {

    const BANCO = 'sctech_certificado', LOJA = 'a1', CHAVE = 'atual';
    const LIMITE = 1024 * 1024;   // 1 MB
    const FORGE_SRC = 'js/vendor/forge.min.js?v=20261218a';

    // ---------- IndexedDB ----------
    function abrirBanco() {
        return new Promise((ok, erro) => {
            let idb = null;
            try { idb = raiz.indexedDB; } catch (e) { idb = null; }
            if (!idb) { erro(new Error('sem IndexedDB')); return; }
            let r;
            try { r = idb.open(BANCO, 1); } catch (e) { erro(e); return; }
            r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(LOJA)) r.result.createObjectStore(LOJA); };
            r.onsuccess = () => ok(r.result);
            r.onerror = () => erro(r.error || new Error('IndexedDB'));
            r.onblocked = () => erro(new Error('IndexedDB bloqueado'));
        });
    }
    function transacao(modo, fn) {
        return abrirBanco().then(banco => new Promise((ok, erro) => {
            let t, req;
            try { t = banco.transaction(LOJA, modo); req = fn(t.objectStore(LOJA)); } catch (e) { banco.close(); erro(e); return; }
            t.oncomplete = () => { banco.close(); ok(req ? req.result : undefined); };
            t.onerror = t.onabort = () => { banco.close(); erro(t.error || new Error('IndexedDB')); };
        }));
    }
    const lerRegistro = () => transacao('readonly', s => s.get(CHAVE)).then(r => r || null, () => null);
    const gravarRegistro = reg => transacao('readwrite', s => s.put(reg, CHAVE));
    const apagarRegistro = () => transacao('readwrite', s => s.delete(CHAVE));

    // ---------- forge sob demanda ----------
    let _forgePromessa = null;
    function carregarForge() {
        if (raiz.forge && raiz.forge.pkcs12) return Promise.resolve(raiz.forge);
        if (!_forgePromessa) {
            _forgePromessa = new Promise((ok, erro) => {
                const s = document.createElement('script');
                const falhar = () => { if (s.parentNode) s.parentNode.removeChild(s); erro(new Error('forge')); };
                s.src = FORGE_SRC;
                s.onload = () => (raiz.forge && raiz.forge.pkcs12) ? ok(raiz.forge) : falhar();
                s.onerror = falhar;
                document.head.appendChild(s);
            }).catch(e => { _forgePromessa = null; throw e; });
        }
        return _forgePromessa;
    }

    // ---------- util ----------
    const esc = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const soDigitos = s => String(s == null ? '' : s).replace(/\D/g, '');
    const fmtCnpj = s => { const d = soDigitos(s); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (s || ''); };
    const fmtData = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
    const hojeIso = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    const paraBinario = buf => {
        const b = new Uint8Array(buf); let s = '';
        for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
        return s;
    };
    const lerEmpresa = () => (typeof getEmpresa === 'function' ? getEmpresa() : JSON.parse(localStorage.getItem('sc_empresa') || '{}'));
    function gravarMeta(meta) {
        try {
            const emp = lerEmpresa();
            if (meta) emp.certificado = meta; else delete emp.certificado;
            localStorage.setItem('sc_empresa', JSON.stringify(emp));
            return true;
        } catch (e) { return false; }
    }
    // Impressao digital do arquivo: liga os dados (sc_empresa) ao arquivo (IndexedDB).
    // Sem crypto.subtle (pagina fora de contexto seguro) cai num resumo simples, so para o vinculo.
    async function hashDe(buf) {
        try {
            if (raiz.crypto && raiz.crypto.subtle) {
                const h = new Uint8Array(await raiz.crypto.subtle.digest('SHA-256', buf));
                return Array.from(h).map(x => x.toString(16).padStart(2, '0')).join('');
            }
        } catch (e) { /* cai no resumo simples */ }
        const b = new Uint8Array(buf); let h1 = 0x811c9dc5, h2 = 5381;
        for (let i = 0; i < b.length; i++) { h1 = Math.imul(h1 ^ b[i], 16777619) >>> 0; h2 = (Math.imul(h2, 33) + b[i]) >>> 0; }
        return 'f' + b.length + '-' + h1.toString(16) + h2.toString(16);
    }
    const ERROS = {
        senha: 'Senha incorreta — confira e tente de novo.',
        arquivo: 'Este arquivo não é um certificado A1 (.pfx ou .p12) válido.',
        sem_chave: 'O arquivo não tem a chave do certificado; exporte de novo com a chave privada.',
        sem_certificado: 'Este arquivo não é um certificado A1 (.pfx ou .p12) válido.'
    };
    const MSG_FORGE = 'Não foi possível carregar o leitor de certificados. Recarregue a página e tente de novo.';

    // ---------- tela ----------
    let _trocando = false;
    const el = id => document.getElementById(id);
    function msg(texto, tipo) {
        const m = el('emp-cert-msg');
        if (!m) return;
        m.textContent = texto || '';
        m.style.color = tipo === 'ok' ? 'var(--success, #2e7d32)' : '#F43927';
    }

    function linha(rotulo, valor) {
        return '<div><div style="font-size:12px;color:#8F8F8F">' + rotulo + '</div><div style="font-weight:600">' + valor + '</div></div>';
    }

    function formulario(pedirArquivo, aviso, comCancelar, extras) {
        return (aviso ? '<div style="font-size:13px;margin-bottom:10px">' + esc(aviso) + '</div>' : '') +
            '<div class="grid" style="margin-bottom:0">' +
            (pedirArquivo ? '<div class="form-group"><label for="emp-cert-arquivo">Arquivo do certificado (.pfx ou .p12)</label>' +
                '<input type="file" id="emp-cert-arquivo" accept=".pfx,.p12"></div>' : '') +
            '<div class="form-group"><label for="emp-cert-senha">Senha do certificado</label>' +
            '<input type="password" id="emp-cert-senha" autocomplete="new-password"></div></div>' +
            '<div style="display:flex;gap:10px;align-items:center;margin-top:4px">' +
            '<button class="btn btn-success" id="emp-cert-conferir" onclick="CertificadoA1.conferir()">Conferir e guardar</button>' +
            (comCancelar ? '<button class="btn btn-outline" onclick="CertificadoA1.cancelarTroca()">Cancelar</button>' : '') +
            (extras || '') +
            '</div>';
    }

    const avisoCnpj = meta => (meta && CertificadoCore.cnpjConfere(meta.cnpj, lerEmpresa().cnpj) === false)
        ? '<div id="emp-cert-aviso-cnpj" style="color:#e08a00;font-size:13px;margin-bottom:8px">O CNPJ do certificado é diferente do CNPJ da empresa.</div>' : '';

    // Atualiza so o aviso de CNPJ diferente (sem refazer a tela: nao perde um "Trocar" em andamento).
    function atualizarAviso() {
        const slot = el('emp-cert-aviso-slot');
        if (slot) slot.innerHTML = avisoCnpj(lerEmpresa().certificado || null);
    }

    async function render() {
        const corpo = el('emp-cert-corpo');
        if (!corpo) return;
        const meta = lerEmpresa().certificado || null;
        const reg = await lerRegistro();
        const hashReg = reg ? (reg.sha256 || await hashDe(reg.bytes)) : '';
        // Os dados so valem para ESTE arquivo: sem sha256 ou com sha256 diferente, nao sao mostrados.
        const casam = !!(meta && reg && meta.sha256 && meta.sha256 === hashReg);
        let html;
        if (_trocando) {
            html = formulario(true, '', true);
        } else if (casam) {
            const sit = CertificadoCore.situacao(meta.valido_ate, hojeIso());
            const selo = sit.codigo === 'vencido' ? ['Vencido', '#F43927']
                : sit.codigo === 'vence_logo' ? ['Vence em ' + sit.dias + (sit.dias === 1 ? ' dia' : ' dias'), '#e08a00']
                : ['Válido', '#2e7d32'];
            html = '<div style="display:flex;flex-wrap:wrap;gap:24px;margin-bottom:10px">' +
                linha('Titular', '<span id="emp-cert-titular">' + esc(meta.titular) + '</span>') +
                linha('CNPJ', '<span id="emp-cert-cnpj">' + esc(fmtCnpj(meta.cnpj) || 'não informado no certificado') + '</span>') +
                linha('Válido de', '<span id="emp-cert-de">' + fmtData(meta.valido_de) + '</span>') +
                linha('Válido até', '<span id="emp-cert-ate">' + fmtData(meta.valido_ate) + '</span>') +
                linha('Situação', '<span id="emp-cert-selo" style="color:' + selo[1] + '">' + selo[0] + '</span>') +
                '</div>' +
                '<div id="emp-cert-aviso-slot">' + avisoCnpj(meta) + '</div>' +
                '<div style="font-size:12px;color:#8F8F8F;margin-bottom:10px">A senha não é guardada. O arquivo fica guardado neste computador e será enviado ao servidor do sistema, onde as notas fiscais serão emitidas.</div>' +
                '<div style="display:flex;gap:10px">' +
                '<button class="btn btn-outline" id="emp-cert-trocar" onclick="CertificadoA1.trocar()">Trocar certificado</button>' +
                '<button class="btn btn-outline" id="emp-cert-remover" onclick="CertificadoA1.remover()">Remover</button></div>';
        } else if (reg) {
            // arquivo guardado, mas sem dados (ou dados de outro arquivo): confere o arquivo guardado
            html = formulario(false, 'Há um certificado guardado. Digite a senha para conferir.', false,
                '<button class="btn btn-outline" id="emp-cert-outro" onclick="CertificadoA1.trocar()">Usar outro arquivo</button>' +
                '<button class="btn btn-outline" id="emp-cert-remover" onclick="CertificadoA1.remover()">Remover</button>');
        } else if (meta) {
            html = formulario(true, 'O arquivo do certificado não está neste computador. Anexe de novo.', false);
        } else {
            html = formulario(true, '', false);
        }
        corpo.innerHTML = html + '<div id="emp-cert-msg" role="alert" style="font-size:13px;margin-top:8px;min-height:16px"></div>';
    }

    let _ocupado = false;
    async function conferir() {
        if (_ocupado) return;
        _ocupado = true;   // travado antes de qualquer await: duplo clique nao dispara duas conferencias
        const campoSenha = el('emp-cert-senha'), campoArq = el('emp-cert-arquivo');
        const btn = el('emp-cert-conferir');
        if (btn) btn.disabled = true;
        try {
            const senha = campoSenha ? campoSenha.value : '';
            let bytes, nome, tamanho;
            if (campoArq) {
                const f = campoArq.files && campoArq.files[0];
                if (!f) { msg('Escolha o arquivo do certificado (.pfx ou .p12).'); return; }
                if (f.size > LIMITE) { msg('O arquivo é grande demais (máximo 1 MB).'); return; }
                nome = f.name; tamanho = f.size;
                try { bytes = await f.arrayBuffer(); } catch (e) { msg(ERROS.arquivo); return; }
            } else {
                const reg = await lerRegistro();
                if (!reg) { await render(); return; }
                bytes = reg.bytes; nome = reg.nome; tamanho = reg.tamanho;
            }
            if (!senha) { msg('Digite a senha do certificado.'); return; }
            let forge;
            try { forge = await carregarForge(); } catch (e) { msg(MSG_FORGE); return; }
            const r = CertificadoCore.lerPfx(forge, paraBinario(bytes), senha);
            if (campoSenha) campoSenha.value = '';
            if (!r.ok) { msg(ERROS[r.erro] || ERROS.arquivo); return; }
            const sha256 = await hashDe(bytes);
            const anterior = await lerRegistro();
            try {
                await gravarRegistro({ bytes, nome, tamanho, sha256, guardado_em: new Date().toISOString() });
            } catch (e) { msg('Não foi possível guardar o arquivo neste navegador.'); return; }
            const ok = gravarMeta({
                nome_arquivo: nome, titular: r.titular, cnpj: r.cnpj,
                valido_de: r.validoDe, valido_ate: r.validoAte, emissor: r.emissor, sha256,
                conferido_em: new Date().toISOString()
            });
            if (!ok) {
                // os dados nao couberam: devolve o arquivo anterior (ou tira o novo) para tela e IndexedDB ficarem iguais
                try { if (anterior) await gravarRegistro(anterior); else await apagarRegistro(); } catch (e) { /* melhor esforco */ }
                msg('Não foi possível guardar os dados do certificado (o armazenamento do navegador está cheio).');
                return;
            }
            _trocando = false;
            await render();
            if (typeof toast === 'function') toast('Certificado conferido e guardado!', 'success');
        } finally {
            if (campoSenha) campoSenha.value = '';
            const b2 = el('emp-cert-conferir'); if (b2) b2.disabled = false;
            _ocupado = false;
        }
    }

    async function remover() {
        if (typeof showConfirm === 'function' && !await showConfirm('Remover o certificado digital? O arquivo e os dados guardados serão apagados.', '⚠️', 'Remover', 'Cancelar')) return;
        try { await apagarRegistro(); } catch (e) {
            msg('Não foi possível apagar o arquivo do certificado. Tente de novo.');
            return;   // o arquivo continua guardado: os dados tambem ficam
        }
        gravarMeta(null);
        _trocando = false;
        await render();
    }

    const trocar = () => { _trocando = true; return render(); };
    const cancelarTroca = () => { _trocando = false; return render(); };

    // Para o envio ao servidor (futuro): devolve o arquivo guardado, ou null.
    // A senha NAO e guardada: sera pedida ao usuario na hora do envio ao servidor.
    async function lerArquivo() {
        const reg = await lerRegistro();
        return reg ? { bytes: reg.bytes, nome: reg.nome } : null;
    }

    const api = { conferir, trocar, cancelarTroca, remover, lerArquivo, render, atualizarAviso };
    raiz.CertificadoA1 = api;
    if (typeof document !== 'undefined') {
        const iniciar = () => { if (el('emp-cert-corpo')) render(); };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
    }
})(typeof window !== 'undefined' ? window : globalThis);
