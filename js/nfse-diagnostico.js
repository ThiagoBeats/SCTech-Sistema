'use strict';
// Diagnostico da NFS-e no navegador (para o teste real com a Receita). Global: NfseDiag.
// - registrar(tipo, dados): guarda os ultimos 200 eventos em localStorage 'sc_nfse_diag' e escreve no console do navegador.
//   TUDO passa por DiagCore.limparSegredos (js/diag-core.js): senha, chave privada e .pfx nunca entram aqui (e quem registra nem os passa).
// - relatorio({ pedidoId }): texto para mandar ao suporte (configuracao fiscal, certificado SEM senha/arquivo, tentativas do pedido,
//   eventos do navegador e do servidor). gerarRelatorio abre a janela (Copiar / Baixar .txt / Limpar registros); copiarDetalhes copia direto.
// - Erros de JavaScript (error / unhandledrejection) das paginas que carregam a NFS-e tambem ficam registrados.
(function (raiz) {

    const CHAVE = 'sc_nfse_diag';
    const MAX_EVENTOS = 200;
    const LIMITE_TEXTO_NAVEGADOR = 2000;   // textos do navegador cabem folgados no localStorage
    const OVERLAY = 'nfse-diag-overlay';
    const DC = raiz.DiagCore;
    const VERSAO = (() => { try { const m = /[?&]v=([\w.-]+)/.exec((document.currentScript && document.currentScript.src) || ''); return m ? m[1] : ''; } catch (e) { return ''; } })();

    const MOTIVOS = {
        aguardar: 'Há uma tentativa "enviando" recente neste pedido (outra janela ou clique duplo): espera.',
        consultar: 'Há uma tentativa pendente/sem resposta (ou rejeição de um número que já foi incerto): consulta a Receita antes de enviar.',
        conflito: 'A Receita tem uma nota com este número que não confere com o pedido: bloqueado.',
        reusar: 'A última tentativa foi rejeitada/não enviada: reutiliza o mesmo número.',
        ja_autorizada: 'O pedido já tem NFS-e autorizada neste ambiente: pede confirmação para emitir outra.',
        novo: 'Nenhuma tentativa em aberto: reserva um número novo.',
    };

    const dois = n => String(n).padStart(2, '0');
    const dataBr = d => dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + dois(d.getHours()) + ':' + dois(d.getMinutes()) + ':' + dois(d.getSeconds());
    const limpar = v => DC.limparSegredos(v, { limite: LIMITE_TEXTO_NAVEGADOR });

    // ---------- registro ----------
    function ler() {
        try { const l = JSON.parse(localStorage.getItem(CHAVE) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; }
    }
    function registrar(tipo, dados) {
        try {
            const ev = limpar(Object.assign({ em: new Date().toISOString(), tipo: String(tipo) }, dados && typeof dados === 'object' ? dados : {}));
            ev.em = new Date().toISOString(); ev.tipo = String(tipo);   // nenhum campo de `dados` troca o tipo do evento
            const lista = ler(); lista.push(ev);
            while (lista.length > MAX_EVENTOS) lista.shift();
            try { localStorage.setItem(CHAVE, JSON.stringify(lista)); } catch (e) { /* sem espaco: o console ainda mostra */ }
            try { console.info('[SCTech NFS-e]', ev.tipo, ev); } catch (e) { /* sem console */ }
            return ev;
        } catch (e) { return null; }
    }
    const eventos = limite => { const l = ler(); return limite ? l.slice(-limite) : l; };
    function limparRegistros() { try { localStorage.removeItem(CHAVE); } catch (e) { /* ignora */ } }

    // Resumo seguro da resposta do servidor local (nunca o corpo inteiro: pode ter o XML da nota).
    function resumoApi(j) {
        if (!j || typeof j !== 'object') return {};
        const o = {};
        ['ok', 'erro', 'mensagem', 'resultado', 'codigo', 'motivo', 'existe', 'jaAutorizada', 'chave', 'numero', 'carregado', 'esquecido'].forEach(k => { if (j[k] !== undefined) o[k] = j[k]; });
        if (j.precisaSenha) o.certificadoAusente = true;   // (a chave 'precisaSenha' seria mascarada: o nome tem "senha")
        if (Array.isArray(j.erros)) o.erros = j.erros.slice(0, 8).map(e => ({ codigo: e && e.codigo, descricao: e && e.descricao, complemento: e && e.complemento }));
        if (Array.isArray(j.passos)) o.passos = j.passos.map(p => ({ id: p.id, ok: p.ok, texto: p.texto, codigo: p.codigo }));
        if (j.xmlNfse) o.temXml = true;
        if (j.titular) { o.titular = j.titular; o.cnpj = j.cnpj; o.validoAte = j.validoAte; }
        return o;
    }
    const motivoDecisao = acao => MOTIVOS[acao] || '';
    function resumoTentativa(t) {
        if (!t) return null;
        const r = { idDps: t.id, numero: t.numero, serie: t.serie, ambiente: t.ambiente, status: t.status, envios: t.envios, incerta: t.incerta === true || undefined,
            mensagem: t.mensagem, erros: t.erros, chave: t.chave, numeroNfse: t.numero_nfse };
        // cancelamento: so o estado (nunca o XML do evento nem a justificativa digitada)
        const c = t.cancelamento;
        if (c && typeof c === 'object') r.cancelamento = { status: c.status, envios: c.envios, incerta: c.incerta === true || undefined, cMotivo: c.cMotivo, mensagem: c.mensagem, erros: c.erros };
        return r;
    }

    // ---------- texto do relatorio ----------
    const rot = (k, v) => k + ': ' + (v === undefined || v === null || v === '' ? '(vazio)' : v);
    const OP = { '1': 'Não optante pelo Simples Nacional', '2': 'MEI', '3': 'ME/EPP (Simples Nacional)' };
    const RET = { '1': 'Não retido', '2': 'Retido pelo tomador', '3': 'Retido pelo intermediário' };

    function empresaAtual() {
        try { if (typeof getEmpresa === 'function') return getEmpresa() || {}; } catch (e) { /* cai no storage */ }
        try { return JSON.parse(localStorage.getItem('sc_empresa') || '{}') || {}; } catch (e) { return {}; }
    }
    function secaoFiscal(emp) {
        const L = [];
        const NC = raiz.NfseConfigCore;
        if (!NC) return ['(NfseConfigCore não carregado nesta página)'];
        const f = NC.normalizar(emp.fiscal);
        L.push(rot('Ambiente', f.ambiente === 'producao' ? 'PRODUÇÃO' : 'Testes (Produção Restrita)'));
        L.push(rot('Município / IBGE', (f.municipio_nome || '') + ' / ' + (f.municipio_ibge || '')));
        L.push(rot('UF', f.uf));
        L.push(rot('Regime (opSimpNac)', f.op_simples + (OP[f.op_simples] ? ' — ' + OP[f.op_simples] : '')));
        L.push(rot('regApTribSN', f.reg_ap_trib_sn));
        L.push(rot('regEspTrib', f.reg_esp_trib));
        L.push(rot('cTribNac', f.servico.c_trib_nac));
        L.push(rot('cTribMun', f.servico.c_trib_mun));
        L.push(rot('NBS', f.servico.c_nbs));
        L.push(rot('Retenção do ISS (tpRetISSQN)', f.iss.tp_ret + (RET[f.iss.tp_ret] ? ' — ' + RET[f.iss.tp_ret] : '')));
        L.push(rot('Alíquota do ISS (%)', f.iss.aliquota));
        L.push(rot('Local da prestação', f.local_prestacao));
        L.push(rot('Série', f.dps.serie));
        L.push(rot('Próximo número da DPS', f.dps.proximo_numero));
        L.push(rot('Algoritmo da assinatura', f.assinatura));
        L.push(rot('Caminho de Testes', f.caminho_testes));
        L.push(rot('Convênio ativo', f.municipio_convenio_ativo ? 'sim' : 'não'));
        L.push(rot('Inscrição municipal informada', f.inscricao_municipal ? 'sim' : 'não'));
        L.push(rot('Ajustes por município', (f.por_municipio || []).length));
        const v = NC.validar(f, { certificado: emp.certificado || null });
        L.push('Validação da configuração: ' + (v.ok ? 'OK (pronta para emitir)' : 'FALTA CONFIGURAR'));
        if (!v.ok) v.faltando.forEach(t => L.push('  - ' + t));
        return L;
    }
    async function secaoCertificado(emp) {
        const L = [];
        const c = emp.certificado || null;
        if (!c) return ['Nenhum certificado anexado em Configurações fiscais.'];
        L.push(rot('Titular', c.titular));
        L.push(rot('CNPJ', c.cnpj));
        L.push(rot('Válido até', c.valido_ate));
        L.push(rot('Emissor', c.emissor));
        L.push(rot('sha256 do arquivo', c.sha256));
        let guardado = 'não foi possível verificar';
        try { const reg = raiz.CertificadoA1 ? await raiz.CertificadoA1.lerArquivo() : null; guardado = reg && reg.bytes ? 'sim' : 'não'; } catch (e) { /* mantem */ }
        L.push('Arquivo guardado neste navegador: ' + guardado);
        if (c.sha256) {
            try {
                const r = await postar('certificado/situacao', { sha256: c.sha256 }, 5000);
                L.push('Aberto na memória do servidor (senha já informada): ' + (r.json && r.json.ok ? (r.json.carregado ? 'sim' : 'não') : 'não foi possível verificar'));
            } catch (e) { L.push('Aberto na memória do servidor: não foi possível verificar (' + (e && e.mensagem || 'servidor não respondeu') + ')'); }
        }
        L.push('(A senha e o arquivo do certificado nunca fazem parte deste relatório.)');
        return L;
    }
    function secaoPedido(pedidoId) {
        const L = [];
        let ped = null;
        try { ped = (typeof db !== 'undefined' && db.pedidos || JSON.parse(localStorage.getItem('sc_ped') || '[]')).find(p => String(p.id) === String(pedidoId)); } catch (e) { ped = null; }
        if (!ped) return ['Pedido ' + pedidoId + ' não encontrado neste navegador.'];
        L.push(rot('Pedido', ped.id) + ' | valor: ' + ped.valor + ' | situação: ' + ped.status);
        const tentativas = Array.isArray(ped.nfse_tentativas) ? ped.nfse_tentativas : [];
        if (!tentativas.length) L.push('Nenhuma tentativa de emissão registrada neste pedido.');
        tentativas.forEach((t, i) => {
            L.push('Tentativa ' + (i + 1) + ': status ' + t.status + ' | ambiente ' + t.ambiente + ' | série ' + t.serie + ' | nº DPS ' + t.numero + ' | envios ' + (t.envios || 0) + (t.incerta ? ' | já foi incerta' : ''));
            L.push('  idDps: ' + t.id);
            L.push('  criada: ' + (t.criada_em || '') + ' | atualizada: ' + (t.atualizada_em || ''));
            if (t.mensagem) L.push('  mensagem: ' + t.mensagem);
            (t.erros || []).forEach(e => L.push('  erro ' + (e.codigo || '') + ': ' + (e.descricao || '') + (e.complemento ? ' (' + e.complemento + ')' : '')));
            if (t.chave) L.push('  chave: ' + t.chave + ' | NFS-e nº ' + (t.numero_nfse || ''));
            L.push('  XML da NFS-e guardado: ' + (t.xml_nfse ? 'sim' : 'não'));
            (t.historico || []).slice(-10).forEach(h => L.push('  histórico ' + (h.em || '') + ' ' + (h.status || '') + (h.mensagem ? ' — ' + h.mensagem : '')));
            if (t.resolucao) L.push('  resolvida manualmente: ' + (t.resolucao.motivo || '') + ' (' + (t.resolucao.por || '') + ', ' + (t.resolucao.em || '') + ')');
        });
        return L;
    }
    const linhaEvento = e => { const o = Object.assign({}, e); delete o.em; delete o.tipo; const r = JSON.stringify(o); return (e.em || '') + ' ' + (e.tipo || '') + (r === '{}' ? '' : ' ' + r); };

    // POST /api/nfse/<rota> (sem depender do NfseServidor, que pode nem estar carregado). Resolve { status, json }.
    async function postar(rota, corpo, ms) {
        const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const t = ctl ? setTimeout(() => ctl.abort(), ms || 8000) : null;
        try {
            const r = await fetch('/api/nfse/' + rota, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-SCTech': '1' }, body: JSON.stringify(corpo || {}), signal: ctl ? ctl.signal : undefined, cache: 'no-store' });
            let json = null; try { json = await r.json(); } catch (e) { json = null; }
            if (!json) throw { mensagem: 'resposta ilegível (HTTP ' + r.status + ')' };
            return { status: r.status, json };
        } catch (e) { throw { mensagem: (e && e.mensagem) || (ctl && ctl.signal.aborted ? 'o servidor demorou demais' : 'o servidor do SCTech não respondeu') }; }
        finally { if (t) clearTimeout(t); }
    }

    // -> Promise<texto>. opcoes: { pedidoId, eventosServidor (so testes) }
    async function relatorio(opcoes) {
        opcoes = opcoes || {};
        const agora = new Date();
        const emp = empresaAtual();
        const L = [];
        const sec = t => { L.push(''); L.push('===== ' + t + ' ====='); };
        L.push('SCTech — Diagnóstico NFS-e');
        L.push('Gerado em: ' + dataBr(agora) + ' (' + agora.toISOString() + ')');
        L.push(rot('Versão do sistema (?v=)', VERSAO));
        L.push(rot('Navegador', navigator.userAgent));
        L.push(rot('Endereço da página', location.href));
        L.push('Fuso do navegador: UTC' + (agora.getTimezoneOffset() > 0 ? '-' : '+') + dois(Math.floor(Math.abs(agora.getTimezoneOffset()) / 60)) + ':' + dois(Math.abs(agora.getTimezoneOffset()) % 60));
        sec('CONFIGURAÇÃO FISCAL');
        try { L.push(...secaoFiscal(emp)); } catch (e) { L.push('(não foi possível ler a configuração: ' + (e && e.message) + ')'); }
        sec('CERTIFICADO');
        try { L.push(...await secaoCertificado(emp)); } catch (e) { L.push('(não foi possível ler o certificado: ' + (e && e.message) + ')'); }
        if (opcoes.pedidoId != null && opcoes.pedidoId !== '') {
            sec('PEDIDO ' + opcoes.pedidoId + ' — TENTATIVAS DE EMISSÃO');
            try { L.push(...secaoPedido(opcoes.pedidoId)); } catch (e) { L.push('(não foi possível ler o pedido: ' + (e && e.message) + ')'); }
        }
        sec('EVENTOS DO NAVEGADOR (últimos 50)');
        const nav = eventos(50);
        if (nav.length) nav.forEach(e => L.push(linhaEvento(e))); else L.push('(nenhum evento registrado)');
        sec('SERVIDOR DO SCTECH (últimos 100 eventos)');
        try {
            const r = opcoes.eventosServidor ? { json: opcoes.eventosServidor } : await postar('diagnostico', { limite: 100 }, 8000);
            const j = r.json || {};
            if (!j.ok) throw { mensagem: j.mensagem || 'o servidor recusou o pedido' };
            const s = j.servidor || {};
            L.push(rot('Versão do servidor', s.versao) + ' | Node ' + s.node + ' | ' + s.plataforma);
            L.push(rot('Pasta dos registros', s.pastaLogs));
            L.push(rot('Certificados extras em servidor/ca', s.autoridadesExtras) + ' | ' + rot('URL de Testes', s.urlTestes) + ' | ' + rot('Tempo limite (ms)', s.timeoutMs));
            if ((j.eventos || []).length) j.eventos.forEach(e => L.push(linhaEvento(e))); else L.push('(nenhum evento registrado no servidor)');
        } catch (e) {
            L.push('NÃO foi possível obter os eventos do servidor: ' + (e && e.mensagem || 'servidor não respondeu') + '.');
            L.push('Confira se a janela preta do SCTech está aberta e peça também o arquivo mais recente da pasta servidor/logs.');
        }
        L.push('');
        L.push('— Fim do relatório. Este texto não contém a senha, a chave privada nem o arquivo do certificado. —');
        return DC.limparSegredos(L.join('\n'), { limite: 0 });
    }

    // ---------- janela ----------
    function nomeDoArquivo(d) {
        return 'diagnostico-nfse-' + d.getFullYear() + '-' + dois(d.getMonth() + 1) + '-' + dois(d.getDate()) + '-' + dois(d.getHours()) + dois(d.getMinutes()) + '.txt';
    }
    async function copiarTexto(t) {
        try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(t); return true; } } catch (e) { /* tenta o outro jeito */ }
        try {
            const ta = document.createElement('textarea');
            ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
            document.body.appendChild(ta); ta.select();
            const ok = document.execCommand('copy');
            ta.remove();
            return !!ok;
        } catch (e) { return false; }
    }
    const aviso = (t, tipo) => { if (typeof toast === 'function') toast(t, tipo || 'success', 4000); };
    function baixar(texto) {
        const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url; a.download = nomeDoArquivo(new Date());
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    function fechar() { const o = document.getElementById(OVERLAY); if (o) o.remove(); document.removeEventListener('keydown', teclaFechar, true); }
    function teclaFechar(e) { if (e.key === 'Escape' && document.getElementById(OVERLAY)) { e.stopPropagation(); fechar(); } }

    function abrirJanela(texto, aviso1) {
        fechar();
        const o = document.createElement('div');
        o.id = OVERLAY; o.className = 'sc-modal-overlay';
        o.innerHTML = '<div class="sc-modal-box" role="dialog" aria-modal="true" aria-labelledby="nd-titulo" style="text-align:left;max-width:820px">'
            + '<h3 id="nd-titulo" style="margin:0 0 6px;color:var(--primary)">Relatório de diagnóstico da NFS-e</h3>'
            + '<p style="font-size:13px;margin:0 0 8px;color:var(--text-strong)">Se der algum erro, mande este texto (ou o arquivo) para o suporte. Ele não contém a senha do certificado.</p>'
            + (aviso1 ? '<p id="nd-aviso" style="font-size:13px;margin:0 0 8px;color:#e08a00">' + aviso1 + '</p>' : '')
            + '<textarea id="nd-texto" readonly rows="16" style="width:100%;font-family:Consolas,monospace;font-size:12px;box-sizing:border-box"></textarea>'
            + '<div class="sc-modal-btns" style="margin-top:12px">'
            + '<button type="button" class="btn btn-success" id="nd-copiar">Copiar</button>'
            + '<button type="button" class="btn btn-outline" id="nd-baixar">Baixar .txt</button>'
            + '<button type="button" class="btn btn-outline" id="nd-limpar">Limpar registros</button>'
            + '<button type="button" class="btn btn-outline" id="nd-fechar">Fechar</button></div></div>';
        document.body.appendChild(o);
        const area = document.getElementById('nd-texto');
        area.value = texto;
        document.getElementById('nd-copiar').addEventListener('click', async () => {
            const ok = await copiarTexto(area.value);
            if (ok) aviso('Relatório copiado. Cole na conversa com o suporte.');
            else { area.focus(); area.select(); aviso('Não foi possível copiar sozinho: o texto está selecionado, use Ctrl+C.', 'warning'); }
        });
        document.getElementById('nd-baixar').addEventListener('click', () => baixar(area.value));
        document.getElementById('nd-limpar').addEventListener('click', limparTudo);
        document.getElementById('nd-fechar').addEventListener('click', fechar);
        document.addEventListener('keydown', teclaFechar, true);
        area.focus();
    }

    async function limparTudo() {
        const sim = typeof showConfirm === 'function'
            ? await showConfirm('Limpar os registros de diagnóstico? Eles ajudam o suporte a achar o problema: limpe só depois de mandar o relatório.', '⚠️', 'Limpar', 'Cancelar')
            : true;
        if (!sim) return;
        limparRegistros();
        let servidor = true;
        try { await postar('diagnostico', { limpar: true, limite: 1 }, 5000); } catch (e) { servidor = false; }
        const area = document.getElementById('nd-texto');
        if (area) area.value = 'Registros limpos' + (servidor ? '.' : ' (o servidor não respondeu: os registros dele continuam).') + ' Gere o relatório de novo se precisar.';
        aviso(servidor ? 'Registros de diagnóstico limpos.' : 'Registros deste navegador limpos; o servidor não respondeu.', servidor ? 'success' : 'warning');
    }

    async function gerarRelatorio(opcoes) {
        registrar('relatorio_gerado', { pedidoId: opcoes && opcoes.pedidoId });
        abrirJanela('Gerando o relatório…');
        const texto = await relatorio(opcoes);
        if (document.getElementById(OVERLAY)) document.getElementById('nd-texto').value = texto;
        return texto;
    }
    // "Copiar detalhes para o suporte": gera o relatorio focado no pedido e copia direto; se o navegador nao deixar, abre a janela.
    async function copiarDetalhes(opcoes) {
        registrar('copiar_detalhes', { pedidoId: opcoes && opcoes.pedidoId });
        const texto = await relatorio(opcoes);
        if (await copiarTexto(texto)) aviso('Detalhes copiados. Cole na conversa com o suporte.');
        else abrirJanela(texto, 'Não foi possível copiar sozinho. Use Copiar ou Baixar .txt e mande para o suporte.');
        return texto;
    }

    // ---------- erros de JavaScript ----------
    function instalarErros() {
        if (!raiz.addEventListener) return;
        raiz.addEventListener('error', e => {
            registrar('js_erro', { mensagem: e && e.message, arquivo: e && e.filename, linha: e && e.lineno, coluna: e && e.colno, stack: e && e.error && e.error.stack });
        });
        raiz.addEventListener('unhandledrejection', e => {
            const r = e && e.reason;
            registrar('js_promessa_rejeitada', { mensagem: r && (r.message || r.mensagem) || String(r), stack: r && r.stack });
        });
    }
    instalarErros();

    raiz.NfseDiag = { registrar, eventos, limpar: limparRegistros, relatorio, gerarRelatorio, copiarDetalhes, resumoApi, resumoTentativa, motivoDecisao, versao: VERSAO, CHAVE, MAX_EVENTOS };
})(window);
