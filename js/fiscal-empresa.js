'use strict';
// Aba "Configuracao Fiscal" (Configurar Empresa): dados fiscais compartilhados da NFS-e e da NF-e, certificado e os
// cartoes "Configurar NFS-e" / "Configurar NF-e". Global: FiscalEmpresa e mostrarAreaFiscal().
// As regras (normalizar, validar, gravar) ficam em FiscalEmpresaCore; aqui so a tela.
(function (raiz) {

    const FC = raiz.FiscalEmpresaCore;
    const el = id => document.getElementById(id);
    const val = id => { const e = el(id); return e ? e.value : ''; };
    const setv = (id, v) => { const e = el(id); if (e) e.value = v == null ? '' : v; };
    const esc = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const lerEmpresa = () => (typeof getEmpresa === 'function' ? getEmpresa() : JSON.parse(localStorage.getItem('sc_empresa') || '{}'));

    const CAMPOS = { cnpj: 'fis-cnpj', razao_social: 'fis-razao', nome_fantasia: 'fis-fantasia', cep: 'fis-cep', logradouro: 'fis-rua', numero: 'fis-numero',
        complemento: 'fis-complemento', bairro: 'fis-bairro', municipio: 'fis-cidade', uf: 'fis-uf', municipio_ibge: 'fis-ibge',
        inscricao_estadual: 'fis-ie', inscricao_municipal: 'fis-im', regime: 'fis-regime' };

    function mascaraCnpj(d) {
        const x = String(d || '').replace(/\D/g, '');
        return x.length === 14 ? x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(d || '');
    }

    function lerForm() {
        const d = {};
        Object.keys(CAMPOS).forEach(k => { d[k] = val(CAMPOS[k]); });
        return d;
    }
    function preencher(emp) {
        const d = FC.dadosFiscais(emp);
        // sem CEP informado, sugere o que ja consta no endereco de "Dados da Empresa"
        if (!d.cep) { const m = /(\d{5})-?(\d{3})/.exec(String((emp && emp.endereco) || '')); if (m) d.cep = m[1] + m[2]; }
        Object.keys(CAMPOS).forEach(k => {
            if (k === 'cep') setv(CAMPOS[k], EnderecoCore.mascaraCep(d.cep));
            else setv(CAMPOS[k], k === 'uf' ? String(d[k] || '').toUpperCase() : d[k]);
        });
        const st = el('fis-cep-status'); if (st) st.textContent = '';
        if (typeof _enderecoBotaoCep === 'function') _enderecoBotaoCep('fis');
    }

    function mensagem(html) { const m = el('fis-dados-msg'); if (m) m.innerHTML = html || ''; }

    // ---------- cartoes ----------
    function cartao(id, ok, texto) {
        const e = el(id);
        if (!e) return;
        e.className = 'fis-cartao-estado ' + (ok ? 'fis-ok' : 'fis-pend');
        e.textContent = (ok ? '✔ ' : '⚠ ') + texto;
    }
    function atualizarCartoes() {
        const dadosOk = FC.validarDados(FC.dadosFiscais(lerEmpresa())).length === 0;
        const nfseOk = dadosOk && !!(raiz.NfseConfig && raiz.NfseConfig.pronto());
        cartao('fis-estado-nfse', nfseOk, nfseOk ? 'Pronta para emitir' : (dadosOk ? 'Falta configurar' : 'Dados fiscais pendentes'));
        const nfeOk = dadosOk && !!String(((lerEmpresa().nfe) || {}).natureza_operacao || '').trim();
        // produtos fiscais ainda sem conferencia do contador (so o que ja foi gravado; abrir Configurar NF-e cria a lista)
        let semConf = 0;
        const PFC = raiz.ProdutosFiscaisCore;
        if (nfeOk && PFC) {
            const r = PFC.resumo(PFC.normalizarEstado(lerEmpresa().produtos_fiscais), FC.dadosFiscais(lerEmpresa()).regime);
            semConf = r.pendentes + r.falta_conferir;
        }
        if (nfeOk && semConf > 0) cartao('fis-estado-nfe', false, semConf + ' produto(s) fiscal(is) sem conferência');
        else cartao('fis-estado-nfe', nfeOk, nfeOk ? 'Dados da emissão completos' : (dadosOk ? 'Falta a natureza da operação' : 'Dados fiscais pendentes'));
    }

    // ---------- NF-e: dados da emissao ----------
    function preencherNfe() {
        const n = FC.normalizarNfe(lerEmpresa().nfe);
        setv('nfe-modelo', n.modelo); setv('nfe-serie', n.serie); setv('nfe-proximo', n.proximo_numero);
        setv('nfe-ambiente', n.ambiente); setv('nfe-finalidade', n.finalidade); setv('nfe-natureza', n.natureza_operacao);
        const em = el('nfe-emite'); if (em) em.checked = n.emite === true;
        setv('nfe-ind-pres', n.trib.ind_pres); setv('nfe-p-cbs', n.trib.p_cbs); setv('nfe-p-ibs-uf', n.trib.p_ibs_uf); setv('nfe-p-ibs-mun', n.trib.p_ibs_mun);
        const al = el('nfe-trib-aliq'); if (al) al.style.display = regimeAtual() === 'normal' ? '' : 'none';
        const m = el('fis-nfe-msg'); if (m) m.innerHTML = '';
    }
    const regimeAtual = () => String(FC.dadosFiscais(lerEmpresa()).regime || '');
    // Configuracao tributaria: com "A empresa emite NF-e" ligada tudo e exigido (indPres; e, no Regime Normal, as aliquotas do IBS/CBS);
    // desligada, so o que foi preenchido e conferido (campo vazio nao reclama).
    function pendenciasTrib(n) {
        const p = FC.validarNfe(n, regimeAtual());
        if (n.emite) return p;
        const vazio = { indPres: !n.trib.ind_pres, CBS: !n.trib.p_cbs, 'IBS estadual': !n.trib.p_ibs_uf, 'IBS municipal': !n.trib.p_ibs_mun };
        return p.filter(t => !Object.keys(vazio).some(k => vazio[k] && t.indexOf(k) >= 0 && /^Configuração tributária/.test(t)));
    }
    function salvarNfe() {
        const n = FC.normalizarNfe({ serie: val('nfe-serie'), proximo_numero: val('nfe-proximo'), ambiente: val('nfe-ambiente'),
            finalidade: val('nfe-finalidade'), natureza_operacao: val('nfe-natureza'), emite: !!(el('nfe-emite') && el('nfe-emite').checked),
            trib: { ind_pres: val('nfe-ind-pres'), p_cbs: val('nfe-p-cbs'), p_ibs_uf: val('nfe-p-ibs-uf'), p_ibs_mun: val('nfe-p-ibs-mun') } });
        const m = el('fis-nfe-msg');
        const p = pendenciasTrib(n);
        if (p.length) {
            if (m) m.innerHTML = '<div id="fis-nfe-pendencias" style="color:#F43927;font-size:13px"><strong>Corrija antes de salvar:</strong><ul class="nf-falta">' + p.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul></div>';
            return;
        }
        if (m) m.innerHTML = '';
        try {
            localStorage.setItem('sc_empresa', JSON.stringify({ ...lerEmpresa(), nfe: n }));
        } catch (e) {
            if (typeof showAlert === 'function') showAlert('Não foi possível salvar: o armazenamento do navegador está cheio.', '⚠️');
            return;
        }
        preencherNfe();
        atualizarCartoes();
        if (typeof toast === 'function') toast('Dados da emissão da NF-e salvos!', 'success');
    }

    // ---------- NF-e: testar a conexao com a SEFAZ (status do servico, homologacao) ----------
    let _testando = false;
    async function testarConexao() {
        if (_testando) return;
        const saida = el('nfe-teste-resultado');
        const bt = el('nfe-testar');
        const mostrar = (tipo, texto) => {
            if (!saida) return;
            const cor = { ok: 'var(--success, #2e7d32)', erro: '#F43927', aviso: '#e08a00' }[tipo];
            saida.innerHTML = '<div id="nfe-teste-msg" data-tipo="' + tipo + '" style="color:' + cor + ';font-weight:600;overflow-wrap:anywhere">' + esc(texto) + '</div>';
        };
        const uf = String(FC.dadosFiscais(lerEmpresa()).uf || '').toUpperCase();
        if (!uf) { mostrar('erro', 'Informe a UF da empresa em "Dados fiscais da empresa" antes de testar.'); return; }
        if (!raiz.NfseServidor) { mostrar('erro', 'A comunicação com o servidor do SCTech não está disponível nesta página.'); return; }
        _testando = true;
        if (bt) bt.disabled = true;
        mostrar('aviso', 'Consultando a SEFAZ…');
        try {
            const cert = await raiz.NfseServidor.garantirCertificado();
            if (!cert.ok) { mostrar(cert.motivo === 'cancelado' ? 'aviso' : 'erro', cert.mensagem); return; }
            let r;
            try { r = await raiz.NfseServidor.apiNfe('status', { uf, ambiente: 'homologacao', sha256: cert.sha256 }, 60000); }
            catch (e) { mostrar('erro', e.mensagem); return; }
            const j = r.json || {};
            if (j.erro === 'certificado_nao_carregado') { raiz.NfseServidor.esquecerLocal(); mostrar('erro', 'O servidor perdeu o certificado (foi reiniciado). Clique de novo para informar a senha.'); return; }
            if (j.ok) mostrar('ok', 'A SEFAZ de ' + uf + ' respondeu (homologação): ' + j.cStat + ' — ' + j.xMotivo);
            else if (j.cStat) mostrar('erro', 'A SEFAZ de ' + uf + ' respondeu (homologação): ' + j.cStat + ' — ' + (j.xMotivo || ''));
            else mostrar('erro', j.mensagem || 'Não foi possível testar a conexão com a SEFAZ.');
        } finally { _testando = false; if (bt) bt.disabled = false; }
    }

    // ---------- salvar ----------
    async function salvar() {
        const d = lerForm();
        const p = FC.validarDados(d);
        if (p.length) {
            mensagem('<div id="fis-pendencias" style="color:#F43927;font-size:13px"><strong>Corrija antes de salvar:</strong><ul class="nf-falta">' + p.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul></div>');
            return;
        }
        mensagem('');
        try {
            const emp = FC.aplicarNaEmpresa(lerEmpresa(), d);
            emp.cnpj = mascaraCnpj(emp.cnpj);   // a aba Dados da Empresa sempre guardou o CNPJ com mascara
            localStorage.setItem('sc_empresa', JSON.stringify(emp));
        } catch (e) {
            if (typeof showAlert === 'function') showAlert('Não foi possível salvar: o armazenamento do navegador está cheio.', '⚠️');
            return;
        }
        recarregar();
        if (typeof atualizarTopbar === 'function') atualizarTopbar();
        if (typeof atualizarPreviewCabecalho === 'function') atualizarPreviewCabecalho();
        if (typeof CertificadoA1 !== 'undefined') CertificadoA1.atualizarAviso();
        if (typeof toast === 'function') toast('Dados fiscais salvos!', 'success');
    }

    // Os valores gravados mudaram (aqui ou na aba Dados da Empresa): as duas abas e a NFS-e mostram o mesmo.
    function recarregar() {
        const emp = lerEmpresa();
        preencher(emp);
        // campos que tambem aparecem na aba Dados da Empresa
        setv('emp-razao', String(emp.razao_social || '').toLocaleUpperCase('pt-BR'));
        setv('emp-fantasia', String(emp.nome_fantasia || '').toLocaleUpperCase('pt-BR'));
        setv('emp-cnpj', emp.cnpj); setv('emp-end', emp.endereco); setv('emp-cidade', emp.cidade); setv('emp-uf', emp.uf);
        if (raiz.NfseConfig && raiz.NfseConfig.recarregar) raiz.NfseConfig.recarregar();
        preencherNfe();
        atualizarCartoes();
    }

    // ---------- consulta do CNPJ ----------
    let _consultado = '';
    async function cnpjMudou(campo) {
        if (typeof mascaraCNPJ === 'function') mascaraCNPJ(campo);
        const dig = campo.value.replace(/\D/g, '');
        const st = el('fis-cnpj-status');
        if (dig.length !== 14) { _consultado = ''; if (st) st.innerHTML = ''; return; }
        if (dig === _consultado) return;
        _consultado = dig;
        if (st) st.innerHTML = '<span style="color:#8F8F8F">⏳ Consultando...</span>';
        try {
            const { razao_social, est } = await consultarCNPJ(dig);
            // so preenche o que estiver vazio: o que foi digitado manda
            const set = (id, v) => { if (!v) return; const c = el(id); if (c && !c.value.trim()) c.value = v; };
            const logr = [est.tipo_logradouro, est.logradouro].filter(Boolean).join(' ');
            set('fis-razao', String(razao_social || '').toLocaleUpperCase('pt-BR'));
            set('fis-fantasia', String(est.nome_fantasia || '').toLocaleUpperCase('pt-BR'));
            set('fis-cep', EnderecoCore.mascaraCep(String(est.cep || '')));
            set('fis-rua', logr.toLocaleUpperCase('pt-BR'));
            set('fis-numero', est.numero || '');
            set('fis-complemento', est.complemento || '');
            set('fis-bairro', String(est.bairro || '').toLocaleUpperCase('pt-BR'));
            set('fis-cidade', est.cidade && est.cidade.nome || '');
            set('fis-uf', est.estado && est.estado.sigla || '');
            set('fis-ibge', est.cidade && est.cidade.ibge_id ? String(est.cidade.ibge_id) : '');
            if (typeof _enderecoBotaoCep === 'function') _enderecoBotaoCep('fis');
            if (st) { st.innerHTML = '<span style="color:var(--primary-text)">✅ Dados preenchidos!</span>'; setTimeout(() => { st.innerHTML = ''; }, 4000); }
        } catch (e) {
            _consultado = '';
            if (st) st.innerHTML = typeof _cnpjMensagemDeErro === 'function' ? _cnpjMensagemDeErro(e) : '';
        }
    }

    // ---------- areas ----------
    function mostrarAreaFiscal(area) {
        if (!['inicio', 'nfse', 'nfe', 'nfe-produtos'].includes(area)) area = 'inicio';
        const alvo = { inicio: 'fis-dados', nfse: 'fis-nfse', nfe: 'fis-nfe', 'nfe-produtos': 'fis-nfe-produtos' };
        Object.keys(alvo).forEach(a => { const e = el(alvo[a]); if (e) e.style.display = a === area ? '' : 'none'; });
        if (area === 'nfse' && raiz.NfseConfig) raiz.NfseConfig.atualizar();
        if (area === 'nfe') { preencherNfe(); if (raiz.ProdutosFiscais) raiz.ProdutosFiscais.atualizarResumo(); }
        if (area === 'nfe-produtos' && raiz.ProdutosFiscais) raiz.ProdutosFiscais.abrir();
        if (area === 'inicio') atualizarCartoes();
        if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
    }

    function iniciar() {
        if (!el('fis-dados') || !FC) return;
        const sel = el('fis-regime');
        sel.innerHTML = '<option value="">Escolha…</option>' + FC.REGIMES.map(r => '<option value="' + r.v + '">' + esc(r.l) + '</option>').join('');
        const fin = el('nfe-finalidade');
        if (fin) fin.innerHTML = FC.FINALIDADES.map(f => '<option value="' + f.v + '">' + esc(f.l) + '</option>').join('');
        const ip = el('nfe-ind-pres');
        if (ip) ip.innerHTML = '<option value="">Escolha…</option>' + FC.IND_PRES.map(o => '<option value="' + esc(o.v) + '">' + esc(o.l) + '</option>').join('');
        preencher(lerEmpresa());
        preencherNfe();
        if (typeof enderecoAnexar === 'function') enderecoAnexar('fis');
        // municipio ou UF mudados a mao: o IBGE antigo nao vale mais e precisa ser refeito (pelo CEP ou digitado)
        const limparIbge = () => setv('fis-ibge', '');
        el('fis-cidade').addEventListener('input', limparIbge);
        el('fis-uf').addEventListener('change', limparIbge);
        atualizarCartoes();
        // o estado da NFS-e depende da tela dela, que se atualiza a cada alteracao
        const nfse = el('fis-nfse');
        if (nfse) { nfse.addEventListener('input', atualizarCartoes); nfse.addEventListener('change', atualizarCartoes); }
        const corpo = el('emp-cert-corpo');
        if (corpo && raiz.MutationObserver) new MutationObserver(atualizarCartoes).observe(corpo, { childList: true });
    }

    raiz.FiscalEmpresa = { salvar, salvarNfe, testarConexao, cnpjMudou, recarregar, atualizarCartoes };
    raiz.mostrarAreaFiscal = mostrarAreaFiscal;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(window);
