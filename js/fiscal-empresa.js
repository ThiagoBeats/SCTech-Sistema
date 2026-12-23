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
        const CC = raiz.CnpjCore;
        return CC.normalizar(d).length === 14 ? CC.mascara(d) : String(d || '');   // numerico ou com letras; fora de 14 caracteres fica como veio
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
        montarMunicipio();
        if (typeof _enderecoBotaoCep === 'function') _enderecoBotaoCep('fis');
    }

    // Seletor de municipio (tabela oficial do IBGE) filtrado pela UF escolhida; escolher preenche a cidade e o codigo IBGE.
    // Remonta quando UF, cidade ou IBGE mudam (a mao, pelo CEP ou pela consulta do CNPJ) para refletir o que esta nos campos.
    function montarMunicipio() {
        const alvo = el('fis-mun-sel');
        if (!alvo || !raiz.SeletorFiscal || !raiz.TabelasFiscaisCore) return;
        const uf = val('fis-uf').toUpperCase();
        raiz.SeletorFiscal.montar(alvo, { id: 'fis-mun', tabela: 'municipios', rotulo: 'Buscar município', valor: val('fis-ibge'),
            filtro: m => m.uf === uf, vazio: uf ? 'Digite o nome do município' : 'Escolha o estado primeiro' });
    }
    function municipioEscolhido(ev) {
        if (!ev.target || ev.target.id !== 'fis-mun' || !ev.target.value) return;
        const it = raiz.TabelasFiscaisCore.obter('municipios', ev.target.value);
        if (!it) return;
        setv('fis-cidade', it.descricao);
        setv('fis-ibge', it.codigo);
    }

    function mensagem(html) { const m = el('fis-dados-msg'); if (m) m.innerHTML = html || ''; }

    // ---------- cartoes ----------
    function cartao(id, ok, texto) {
        const e = el(id);
        if (!e) return;
        e.className = 'fis-cartao-estado ' + (ok ? 'fis-ok' : 'fis-pend');
        e.textContent = (ok ? '✔ ' : '⚠ ') + texto;
    }
    function cartaoNeutro(id, texto) {
        const e = el(id);
        if (!e) return;
        e.className = 'fis-cartao-estado';
        e.textContent = texto;
    }
    // As tabelas grandes (NCM 4 MB, CEST, CFOP, cClassTrib) NAO carregam ao abrir a pagina: so quando o usuario abre Configurar NF-e
    // (carregarTabelasDosProdutos). Ate la, e depois de uma troca de regime que pede a outra tabela de ICMS, o cartao fica neutro.
    const versaoTabelas = (() => { const sc = document.currentScript; const m = sc && /[?&]v=([^&]+)/.exec(sc.src || ''); return m ? decodeURIComponent(m[1]) : ''; })();
    let _carregandoTabelas = false;
    function carregarTabelasDosProdutos() {
        const TFC = raiz.TabelasFiscaisCore, PFC = raiz.ProdutosFiscaisCore;
        if (!TFC || !PFC) return;
        const lista = PFC.tabelasDoRegime(FC.dadosFiscais(lerEmpresa()).regime);
        if (!PFC.tabelasFaltando(lista).length) return;
        _carregandoTabelas = true;
        TFC.carregar(lista, { versao: versaoTabelas }).then(() => { _carregandoTabelas = false; atualizarCartoes(); });
    }
    function atualizarCartoes() {
        avisoTabelas();
        const dadosOk = FC.validarDados(FC.dadosFiscais(lerEmpresa())).length === 0;
        const nfseOk = dadosOk && !!(raiz.NfseConfig && raiz.NfseConfig.pronto());
        cartao('fis-estado-nfse', nfseOk, nfseOk ? 'Pronta para emitir' : (dadosOk ? 'Falta configurar' : 'Dados fiscais pendentes'));
        const nfeOk = dadosOk && !!String(((lerEmpresa().nfe) || {}).natureza_operacao || '').trim() && !FC.pendenciaFinalidadeEmpresa(FC.normalizarNfe(lerEmpresa().nfe).finalidade);
        // produtos fiscais ainda sem conferencia do contador (so o que ja foi gravado; abrir Configurar NF-e cria a lista)
        let semConf = 0, aConferir = false;
        const PFC = raiz.ProdutosFiscaisCore;
        if (nfeOk && PFC) {
            const rg = FC.dadosFiscais(lerEmpresa()).regime;
            const estadoPf = PFC.normalizarEstado(lerEmpresa().produtos_fiscais);
            // tabelas oficiais deste regime ainda nao carregadas: sem elas todo produto pareceria pendente, entao nao conta (estado neutro)
            aConferir = !!(raiz.TabelasFiscaisCore && estadoPf.itens.length && PFC.tabelasFaltando(PFC.tabelasDoRegime(rg)).length);
            if (!aConferir) {
                const r = PFC.resumo(estadoPf, rg);
                semConf = r.pendentes + r.falta_conferir;
            }
        }
        if (nfeOk && aConferir) cartaoNeutro('fis-estado-nfe', _carregandoTabelas ? 'Carregando tabelas fiscais…' : 'Dados da emissão preenchidos · abra Configurar NF-e para conferir os produtos fiscais');
        else if (nfeOk && semConf > 0) cartao('fis-estado-nfe', false, semConf + ' produto(s) fiscal(is) sem conferência');
        else cartao('fis-estado-nfe', nfeOk, nfeOk ? 'Dados da emissão completos' : (dadosOk ? (FC.pendenciaFinalidadeEmpresa(FC.normalizarNfe(lerEmpresa().nfe).finalidade) ? 'Revise a finalidade padrão da emissão' :'Falta a natureza da operação') : 'Dados fiscais pendentes'));
    }

    // ---------- NF-e: cartao "Tabelas fiscais" ----------
    // Tudo vem de js/tabelas-fiscais/_metas.js (so os metas): a lista e o aviso de tabela antiga aparecem sem carregar a NCM (4 MB).
    const dataBr = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
    function linkSeguro(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }
    function avisoTabelas() {
        const TFC = raiz.TabelasFiscaisCore;
        const a = (TFC && TFC.avisoAntiga()) || '';
        ['nfe-tabelas-aviso', 'fis-aviso-tabelas'].forEach(id => { const e = el(id); if (e) e.textContent = a; });
    }
    function renderTabelas() {
        const TFC = raiz.TabelasFiscaisCore, lista = el('nfe-tabelas-lista');
        avisoTabelas();
        if (!TFC || !lista) return;
        const linhas = Object.keys(TFC.TITULOS).map(nome => {
            const m = TFC.meta(nome);
            if (!m) return '<tr data-tabela="' + esc(nome) + '"><td>' + esc(TFC.TITULOS[nome]) + '</td><td colspan="5" style="color:#F43927">Não foi possível carregar a tabela ' + esc(TFC.TITULOS[nome]) + '. Recarregue a página.</td></tr>';
            const u = linkSeguro(m.url);
            const fonte = u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(m.fonte) + '</a>' : esc(m.fonte);
            return '<tr data-tabela="' + esc(nome) + '"><td>' + esc(m.titulo || TFC.TITULOS[nome]) + '</td><td>' + fonte + '</td><td>' + esc(m.ato_ou_versao) + '</td><td>' + esc(dataBr(m.vigente_em) || '—') + '</td><td>' + esc(dataBr(m.gerado_em)) + '</td><td>' + esc(m.total) + ' códigos</td></tr>';
        });
        lista.innerHTML = '<div style="overflow-x:auto"><table class="nf-tabela" style="width:100%;border-collapse:collapse"><thead><tr><th style="text-align:left">Tabela</th><th style="text-align:left">Fonte</th><th style="text-align:left">Ato ou versão</th><th style="text-align:left">Vigente em</th><th style="text-align:left">Gerada em</th><th style="text-align:left">Total</th></tr></thead><tbody>' + linhas.join('') + '</tbody></table></div>';
    }

    // ---------- NF-e: dados da emissao ----------
    function preencherNfe() {
        const n = FC.normalizarNfe(lerEmpresa().nfe);
        setv('nfe-modelo', n.modelo); setv('nfe-serie', n.serie); setv('nfe-proximo', n.proximo_numero);
        setv('nfe-ambiente', n.ambiente); setv('nfe-finalidade', n.finalidade); avisoFinalidade(); setv('nfe-natureza', n.natureza_operacao);
        const em = el('nfe-emite'); if (em) em.checked = n.emite === true;
        setv('nfe-ind-pres', n.trib.ind_pres); opcaoTpRegime(n.trib.tp_regime_ibscbs); setv('nfe-tp-regime-ibscbs', n.trib.tp_regime_ibscbs); setv('nfe-p-cbs', n.trib.p_cbs); setv('nfe-p-ibs-uf', n.trib.p_ibs_uf); setv('nfe-p-ibs-mun', n.trib.p_ibs_mun); setv('nfe-isuf-emit', n.trib.isuf_emit); setv('nfe-id-adicional', n.trib.id_adicional); { const iv = el('nfe-informar-vitem'); if (iv) iv.checked = n.trib.informar_vitem === '1'; }
        atualizarBlocoTrib();
        const m = el('fis-nfe-msg'); if (m) m.innerHTML = '';
        renderInutilizacoes();
        renderContingencia();
        renderTabelas();
    }
    // valor gravado que nao esta na lista oficial (ex.: '5' a mao no storage) continua visivel, para a mensagem da validacao ter saida e nada ser apagado em silencio
    function opcaoTpRegime(v) {
        const s = el('nfe-tp-regime-ibscbs'); if (!s || v == null || v === '') return;
        if (![...s.options].some(o => o.value === String(v))) { const o = document.createElement('option'); o.value = String(v); o.textContent = String(v); s.appendChild(o); }
    }
    function avisoFinalidade() {
        const a = el('nfe-finalidade-aviso');
        if (a) a.textContent = FC.pendenciaFinalidadeEmpresa(val('nfe-finalidade'));
    }
    // regime em edicao: o escolhido na tela (mesmo antes de salvar) ou, sem escolha, o gravado
    const regimeAtual = () => val('fis-regime') || String(FC.dadosFiscais(lerEmpresa()).regime || '');
    // Mostra o que o nucleo decide: o grupo do tipo de regime (MEI so com valor, para o erro ter saida) e as aliquotas (geraIbsCbs). Nao mexe nos valores digitados.
    function atualizarBlocoTrib() {
        const rg = regimeAtual(), tp = val('nfe-tp-regime-ibscbs');
        const g = el('nfe-tp-regime-grupo'); if (g) g.style.display = rg === 'mei' && tp === '' ? 'none' : '';
        const al = el('nfe-trib-aliq'); if (al) al.style.display = FC.geraIbsCbs(rg, { trib: { tp_regime_ibscbs: tp } }) ? '' : 'none';
    }
    // Configuracao tributaria: com "A empresa emite NF-e" ligada tudo e exigido (indPres; e, quando FiscalEmpresaCore.geraIbsCbs (Regime Normal, ou Simples/excesso de sublimite com tpRegimeIBSCBS 1, nunca MEI), as aliquotas do IBS/CBS);
    // desligada, so o que foi preenchido e conferido (campo vazio nao reclama).
    function pendenciasTrib(n) {
        const p = FC.validarNfe(n, regimeAtual());
        const pf = FC.pendenciaFinalidadeEmpresa(n.finalidade);
        if (pf) p.push(pf);
        if (n.emite) return p;
        const vazio = { '(indPres)': !n.trib.ind_pres, 'alíquota do CBS ': !n.trib.p_cbs, 'alíquota do IBS estadual ': !n.trib.p_ibs_uf, 'alíquota do IBS municipal ': !n.trib.p_ibs_mun };
        return p.filter(t => !Object.keys(vazio).some(k => vazio[k] && t.indexOf(k) >= 0 && /^Configuração tributária/.test(t)));
    }
    function salvarNfe() {
        const n = FC.normalizarNfe({ serie: val('nfe-serie'), proximo_numero: val('nfe-proximo'), ambiente: val('nfe-ambiente'),
            finalidade: val('nfe-finalidade'), natureza_operacao: val('nfe-natureza'), emite: !!(el('nfe-emite') && el('nfe-emite').checked),
            trib: { ind_pres: val('nfe-ind-pres'), tp_regime_ibscbs: val('nfe-tp-regime-ibscbs'), p_cbs: val('nfe-p-cbs'), p_ibs_uf: val('nfe-p-ibs-uf'), p_ibs_mun: val('nfe-p-ibs-mun'), isuf_emit: val('nfe-isuf-emit'), id_adicional: val('nfe-id-adicional'), informar_vitem: el('nfe-informar-vitem') && el('nfe-informar-vitem').checked ? '1' : '' },
            inutilizacoes: (lerEmpresa().nfe || {}).inutilizacoes,
            contingencia: (lerEmpresa().nfe || {}).contingencia });   // faixas inutilizadas e modo contingencia (SVC) nao saem do formulario: preservados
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

    // ---------- NF-e: inutilizar numeracao (homologacao) ----------
    // Mesma permissao de emitir nota (a pagina ja e restrita a quem configura a empresa; vale a mais restrita das duas).
    const podeEmitirNota = () => typeof temAcesso === 'function' && (temAcesso('financeiro.receber', 'completo') || temAcesso('pedidos', 'completo'));
    const lerLS = (k, padrao) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? padrao : v; } catch (e) { return padrao; } };
    const inutilizacoesGravadas = () => { const i = (lerEmpresa().nfe || {}).inutilizacoes; return Array.isArray(i) ? i : []; };
    function renderInutilizacoes() {
        const box = el('inut-lista');
        if (!box) return;
        const l = inutilizacoesGravadas();
        if (!l.length) { box.innerHTML = '<div class="nf-dica">Nenhuma faixa inutilizada por aqui ainda.</div>'; return; }
        box.innerHTML = '<table class="tabela" id="inut-tabela" style="width:100%;font-size:13px"><thead><tr><th>Série</th><th>Faixa</th><th>Data</th><th>Protocolo</th><th></th></tr></thead><tbody>'
            + l.map((i, k) => '<tr class="inut-linha"><td>' + esc(i.serie) + '</td><td>' + esc(i.inicio) + ' a ' + esc(i.fim) + '</td><td>' + esc(String(i.dh || '').slice(0, 10).split('-').reverse().join('/'))
                + '</td><td>' + esc(i.protocolo) + '</td><td>' + (i.confirmada_por_duplicidade ? '<span class="nf-dica">já inutilizada na SEFAZ (sem o XML aqui)</span>' : i.xml_proc ? '<button type="button" class="btn btn-outline btn-sm inut-baixar" data-i="' + k + '">Baixar XML</button>' : '') + '</td></tr>').join('')
            + '</tbody></table>';
    }
    function baixarInutilizacao(k) {
        const i = inutilizacoesGravadas()[k];
        if (!i || !i.xml_proc) return;
        const url = URL.createObjectURL(new Blob([i.xml_proc], { type: 'application/xml' }));
        const a = document.createElement('a');
        a.href = url; a.download = 'inut-' + i.serie + '-' + i.inicio + '-' + i.fim + '-procInutNFe.xml';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    let _inutilizando = false;
    async function inutilizar() {
        if (_inutilizando) return;
        const saida = el('inut-msg'), bt = el('inut-enviar');
        const mostrar = (tipo, texto) => {
            if (!saida) return;
            const cor = { ok: 'var(--success, #2e7d32)', erro: '#F43927', aviso: '#e08a00' }[tipo];
            saida.innerHTML = '<div id="inut-resultado" data-tipo="' + tipo + '" style="color:' + cor + ';font-weight:600;overflow-wrap:anywhere">' + esc(texto) + '</div>';
        };
        if (!podeEmitirNota()) { mostrar('erro', 'Você não tem permissão para inutilizar números da NF-e.'); return; }
        const dados = FC.dadosFiscais(lerEmpresa());
        const uf = String(dados.uf || '').toUpperCase();
        const EV = raiz.NfeEventoCore;
        if (!EV) { mostrar('erro', 'O módulo de eventos da NF-e não está disponível nesta página.'); return; }
        if (!uf) { mostrar('erro', 'Informe a UF da empresa em "Dados fiscais da empresa" antes de inutilizar.'); return; }
        if (EV.ufSemInutilizacao(uf)) { mostrar('erro', EV.MSG_SEM_INUT); return; }
        const faixa = { serie: val('inut-serie'), inicio: val('inut-ini'), fim: val('inut-fim') };
        const inutAntes = inutilizacoesGravadas();
        const usados = EV.numerosUsados({ pedidos: lerLS('sc_ped', []), notas: lerLS('sc_nf', []), serie: faixa.serie, ambiente: 'homologacao' });
        const conflito = EV.conflitoFaixa(faixa, usados, inutAntes);
        if (conflito) { mostrar('erro', conflito); return; }
        const ano = String(new Date().getFullYear() % 100).padStart(2, '0');
        const m = EV.montarInutilizacao({ uf, cnpj: dados.cnpj, ano, serie: faixa.serie, inicio: faixa.inicio, fim: faixa.fim, justificativa: val('inut-just') });
        if (m.erros) { mostrar('erro', m.erros[0]); return; }
        if (!raiz.NfseServidor) { mostrar('erro', 'A comunicação com o servidor do SCTech não está disponível nesta página.'); return; }
        _inutilizando = true;
        if (bt) bt.disabled = true;
        mostrar('aviso', 'Enviando à SEFAZ…');
        try {
            let j = null;
            for (let tentativa = 0; tentativa < 2; tentativa++) {
                const cert = await raiz.NfseServidor.garantirCertificado();
                if (!cert.ok) { mostrar(cert.motivo === 'cancelado' ? 'aviso' : 'erro', cert.mensagem); return; }
                let r;
                try { r = await raiz.NfseServidor.apiNfe('inutilizar', { uf, ambiente: 'homologacao', xml: m.xml, sha256: cert.sha256 }, 60000); }
                catch (e) { mostrar('erro', e.mensagem); return; }
                j = r.json || {};
                if (j.erro === 'certificado_nao_carregado') { raiz.NfseServidor.esquecerLocal(); j = null; continue; }
                break;
            }
            if (!j) { mostrar('erro', 'O servidor perdeu o certificado (foi reiniciado). Clique de novo para informar a senha.'); return; }
            if (j.resultado === 'homologada' || j.resultado === 'ja_inutilizada') {
                const dup = j.resultado === 'ja_inutilizada';
                const emp = lerEmpresa();
                const nfe = emp.nfe && typeof emp.nfe === 'object' ? emp.nfe : {};
                const lista = Array.isArray(nfe.inutilizacoes) ? nfe.inutilizacoes.slice() : [];
                lista.push(Object.assign({ serie: Number(faixa.serie), inicio: Number(faixa.inicio), fim: Number(faixa.fim), justificativa: val('inut-just').trim(), protocolo: dup ? '' : (j.protocolo || ''),
                    dh: (!dup && j.dhRecbto) || new Date().toISOString(), xml_proc: dup ? '' : (j.xml_proc || ''), ambiente: 'homologacao' }, dup ? { confirmada_por_duplicidade: true } : {}));
                try { localStorage.setItem('sc_empresa', JSON.stringify({ ...emp, nfe: { ...nfe, inutilizacoes: lista } })); }
                catch (e) { mostrar('erro', 'A SEFAZ inutilizou a faixa (protocolo ' + (j.protocolo || '') + '), mas não foi possível gravar: o armazenamento do navegador está cheio.'); return; }
                renderInutilizacoes();
                setv('inut-ini', ''); setv('inut-fim', ''); setv('inut-just', '');
                mostrar('ok', dup ? 'Faixa ' + faixa.inicio + ' a ' + faixa.fim + ' (série ' + faixa.serie + ') já estava inutilizada na SEFAZ (homologação); registrada aqui.'
                    : 'Faixa ' + faixa.inicio + ' a ' + faixa.fim + ' (série ' + faixa.serie + ') inutilizada na SEFAZ (homologação). Protocolo ' + (j.protocolo || '') + '.');
            } else if (j.resultado === 'desconhecido') {
                mostrar('aviso', (j.mensagem || 'Não deu para saber se a SEFAZ inutilizou a faixa.') + ' Nada foi gravado: tente de novo mais tarde (enviar a mesma faixa outra vez é seguro: se já estiver inutilizada, a SEFAZ avisa).');
            } else if (j.resultado === 'rejeitada') {
                mostrar('erro', 'A SEFAZ rejeitou: ' + (j.cStat || '') + ' — ' + (j.xMotivo || ''));
            } else {
                mostrar('erro', j.mensagem || (j.cStat ? j.cStat + ' — ' + (j.xMotivo || '') : 'Não foi possível inutilizar a numeração.'));
            }
        } finally { _inutilizando = false; if (bt) bt.disabled = false; }
    }

    // ---------- NF-e: modo contingencia SVC (homologacao) ----------
    const dataHoraBr = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0');
        return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
    const contingenciaGravada = () => { const c = (lerEmpresa().nfe || {}).contingencia; return c && c.ativa === true ? c : null; };
    const nomeUsuario = () => { try { const u = typeof getUsuarioLogado === 'function' ? getUsuarioLogado() : null; return u ? String(u.nome || u.email || '') : ''; } catch (e) { return ''; } };
    function renderContingencia() {
        const box = el('cont-corpo');
        if (!box) return;
        const c = contingenciaGravada();
        if (c) {
            box.innerHTML = '<div id="cont-estado" class="nf-dica" style="color:#e08a00;font-weight:600;margin-bottom:8px">Contingência ligada</div>'
                + '<div style="font-size:14px;line-height:1.6"><div>Servidor: <strong id="cont-tipo">' + esc(c.tipo) + '</strong></div>'
                + '<div>Desde: <strong id="cont-desde">' + esc(dataHoraBr(c.dh_entrada)) + '</strong></div>'
                + '<div>Justificativa: <span id="cont-just">' + esc(c.justificativa) + '</span></div></div>'
                + '<button type="button" class="btn btn-outline" id="cont-sair" style="margin-top:8px" onclick="FiscalEmpresa.sairContingencia()">Sair da contingência</button>';
        } else {
            box.innerHTML = '<div class="form-group"><label for="cont-just-in">Justificativa (15 a 256 caracteres)</label><textarea id="cont-just-in" rows="2" maxlength="256"></textarea></div>'
                + '<button type="button" class="btn btn-outline" id="cont-entrar" onclick="FiscalEmpresa.entrarContingencia()">Entrar em contingência (SVC)</button>';
        }
    }
    function mostrarContingencia(tipo, texto) {
        const saida = el('cont-msg');
        if (!saida) return;
        const cor = { ok: 'var(--success, #2e7d32)', erro: '#F43927', aviso: '#e08a00' }[tipo];
        saida.innerHTML = '<div id="cont-resultado" data-tipo="' + tipo + '" style="color:' + cor + ';font-weight:600;overflow-wrap:anywhere">' + esc(texto) + '</div>';
    }
    function gravarNfe(nfe) {
        try { localStorage.setItem('sc_empresa', JSON.stringify({ ...lerEmpresa(), nfe })); return true; }
        catch (e) { mostrarContingencia('erro', 'Não foi possível gravar: o armazenamento do navegador está cheio.'); return false; }
    }
    let _contingenciando = false;
    async function entrarContingencia() {
        if (_contingenciando) return;
        if (!podeEmitirNota()) { mostrarContingencia('erro', 'Você não tem permissão para alterar a contingência da NF-e.'); return; }
        const uf = String(FC.dadosFiscais(lerEmpresa()).uf || '').toUpperCase();
        if (!uf) { mostrarContingencia('erro', 'Informe a UF da empresa em "Dados fiscais da empresa" antes de entrar em contingência.'); return; }
        const just = val('cont-just-in');
        const previa = FC.entrarContingencia(lerEmpresa().nfe, { uf, justificativa: just, usuario: nomeUsuario() });
        if (previa.erros) { mostrarContingencia('erro', previa.erros[0]); return; }
        if (!raiz.NfseServidor) { mostrarContingencia('erro', 'A comunicação com o servidor do SCTech não está disponível nesta página.'); return; }
        const bt = el('cont-entrar');
        _contingenciando = true;
        if (bt) bt.disabled = true;
        mostrarContingencia('aviso', 'Consultando a SEFAZ normal e o SVC…');
        try {
            let normal = null, svc = null;
            for (let tentativa = 0; tentativa < 2; tentativa++) {
                const cert = await raiz.NfseServidor.garantirCertificado();
                if (!cert.ok) { mostrarContingencia(cert.motivo === 'cancelado' ? 'aviso' : 'erro', cert.mensagem); return; }
                let perdeu = false;
                // "normal fora" so quando a SEFAZ do estado nao respondeu bem: sem conexao, resposta ilegivel ou cStat diferente de 107.
                // Problema local (servidor do SCTech fora, UF/ambiente invalidos, erro interno) aborta: nao prova nada sobre a SEFAZ.
                try { const r = await raiz.NfseServidor.apiNfe('status', { uf, ambiente: 'homologacao', sha256: cert.sha256 }, 60000); normal = r.json || {}; }
                catch (e) { mostrarContingencia('erro', (e && e.mensagem) || 'Não foi possível falar com o servidor do SCTech.'); return; }
                if (normal.erro === 'certificado_nao_carregado') perdeu = true;
                else if (normal.ok === true) { mostrarContingencia('erro', 'A SEFAZ normal está funcionando; não é preciso contingência.'); return; }
                else {
                    const foraDoAr = normal.erro === 'sem_conexao' || normal.erro === 'resposta_invalida' || (!normal.erro && !!normal.cStat && normal.cStat !== '107');
                    if (!foraDoAr) { mostrarContingencia('erro', normal.mensagem || 'Não foi possível conferir a SEFAZ normal agora; nada foi alterado.'); return; }
                    try { const r = await raiz.NfseServidor.apiNfe('status', { uf, ambiente: 'homologacao', sha256: cert.sha256, svc: true }, 60000); svc = r.json || {}; } catch (e) { svc = { ok: false }; }
                    if (svc.erro === 'certificado_nao_carregado') perdeu = true;
                }
                if (perdeu) { raiz.NfseServidor.esquecerLocal(); normal = null; svc = null; continue; }
                break;
            }
            if (!normal || !svc) { mostrarContingencia('erro', 'O servidor perdeu o certificado (foi reiniciado). Clique de novo para informar a senha.'); return; }
            if (svc.ok !== true) {
                const localErr = svc.erro && svc.erro !== 'sem_conexao' && svc.erro !== 'resposta_invalida' && svc.mensagem;
                mostrarContingencia('erro', localErr ? svc.mensagem : 'A contingência SVC não está ligada para este estado agora.');
                return;
            }
            const r = FC.entrarContingencia(lerEmpresa().nfe, { uf, justificativa: just, usuario: nomeUsuario() });
            if (r.erros) { mostrarContingencia('erro', r.erros[0]); return; }
            if (!gravarNfe(r.nfe)) return;
            renderContingencia();
            mostrarContingencia('ok', 'Contingência ligada (' + r.nfe.contingencia.tipo + '). As próximas NF-e saem por ela.');
        } finally { _contingenciando = false; const b = el('cont-entrar'); if (b) b.disabled = false; }
    }
    async function sairContingencia() {
        if (!podeEmitirNota()) { mostrarContingencia('erro', 'Você não tem permissão para alterar a contingência da NF-e.'); return; }
        let peds = [];
        try { peds = JSON.parse(localStorage.getItem('sc_ped') || '[]'); } catch (e) { peds = []; }
        const incerta = (Array.isArray(peds) ? peds : []).some(p => Array.isArray(p && p.nfe_tentativas) && p.nfe_tentativas.some(t => t && (Number(t.tpEmis) === 6 || Number(t.tpEmis) === 7) && ['enviando', 'desconhecido', 'conflito'].includes(t.status)));
        if (incerta) {
            const ok = typeof showConfirm === 'function' ? await showConfirm('Há NF-e emitida em contingência ainda sem resposta. Ela continuará sendo verificada no SVC. Sair mesmo assim?', '⚠️', 'Sair mesmo assim', 'Cancelar') : true;
            if (!ok) return;
        }
        const r = FC.sairContingencia(lerEmpresa().nfe, { usuario: nomeUsuario() });
        if (r.erros) { mostrarContingencia('erro', r.erros[0]); return; }
        if (!gravarNfe(r.nfe)) return;
        renderContingencia();
        mostrarContingencia('ok', 'Contingência desligada. As próximas NF-e saem pela SEFAZ normal.');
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
        const dig = raiz.CnpjCore.normalizar(campo.value);
        const st = el('fis-cnpj-status');
        if (!raiz.CnpjCore.valido(dig)) {
            _consultado = '';
            if (st) st.innerHTML = dig.length === 14 ? '<span style="color:#F43927">⚠️ ' + raiz.CnpjCore.MSG_INVALIDO + '</span>' : '';
            return;
        }
        if (dig === _consultado) return;
        _consultado = dig;
        if (st) st.innerHTML = '<span style="color:#8F8F8F">⏳ Consultando...</span>';
        const atual = () => raiz.CnpjCore.normalizar(campo.value) === dig;   // a resposta de um CNPJ que ja foi trocado nao vale
        try {
            const { razao_social, est } = await consultarCNPJ(dig);
            if (!atual()) return;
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
            montarMunicipio();
            if (typeof _enderecoBotaoCep === 'function') _enderecoBotaoCep('fis');
            if (st) { st.innerHTML = '<span style="color:var(--primary-text)">✅ Dados preenchidos!</span>'; setTimeout(() => { st.innerHTML = ''; }, 4000); }
        } catch (e) {
            if (!atual()) return;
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
        if (area === 'nfe' || area === 'nfe-produtos') carregarTabelasDosProdutos();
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
        if (fin) fin.innerHTML = FC.FINALIDADES.map(f => '<option value="' + esc(f.v) + '">' + esc(f.l) + '</option>').join('');
        if (fin) fin.addEventListener('change', avisoFinalidade);
        const tpr = el('nfe-tp-regime-ibscbs');
        if (tpr) {
            tpr.innerHTML = '<option value="">Não informar</option>' + FC.TP_REGIME_IBSCBS().map(o => '<option value="' + esc(o.v) + '">' + esc(o.l) + '</option>').join('');
            tpr.addEventListener('change', atualizarBlocoTrib);
        }
        sel.addEventListener('change', atualizarBlocoTrib);
        const ip = el('nfe-ind-pres');
        if (ip) ip.innerHTML = '<option value="">Escolha…</option>' + FC.IND_PRES.map(o => '<option value="' + esc(o.v) + '">' + esc(o.l) + '</option>').join('');
        const ufSel = el('fis-uf');
        if (ufSel && raiz.TabelasFiscais && raiz.TabelasFiscais.uf) {
            ufSel.innerHTML = '<option value=""></option>' + raiz.TabelasFiscais.uf.itens.map(u => '<option value="' + esc(u.codigo) + '">' + esc(u.codigo) + '</option>').join('');
        }
        preencher(lerEmpresa());
        preencherNfe();
        if (typeof enderecoAnexar === 'function') enderecoAnexar('fis');
        // municipio ou UF mudados a mao: o IBGE antigo nao vale mais e precisa ser refeito (pelo CEP ou digitado)
        const limparIbge = () => { setv('fis-ibge', ''); montarMunicipio(); };
        el('fis-cidade').addEventListener('input', limparIbge);
        el('fis-uf').addEventListener('change', limparIbge);
        el('fis-ibge').addEventListener('input', montarMunicipio);
        const munSel = el('fis-mun-sel');
        if (munSel) munSel.addEventListener('change', municipioEscolhido);
        atualizarCartoes();
        const lista = el('inut-lista');
        if (lista) lista.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('.inut-baixar'); if (b) baixarInutilizacao(Number(b.dataset.i)); });
        // o estado da NFS-e depende da tela dela, que se atualiza a cada alteracao
        const nfse = el('fis-nfse');
        if (nfse) { nfse.addEventListener('input', atualizarCartoes); nfse.addEventListener('change', atualizarCartoes); }
        const corpo = el('emp-cert-corpo');
        if (corpo && raiz.MutationObserver) new MutationObserver(atualizarCartoes).observe(corpo, { childList: true });
    }

    raiz.FiscalEmpresa = { salvar, salvarNfe, testarConexao, inutilizar, entrarContingencia, sairContingencia, cnpjMudou, recarregar, atualizarCartoes };
    raiz.mostrarAreaFiscal = mostrarAreaFiscal;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(window);
