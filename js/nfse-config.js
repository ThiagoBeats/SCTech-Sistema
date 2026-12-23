'use strict';
// Tela "Configuracoes fiscais e emissao de NFS-e" (Configurar Empresa > Configuracao Fiscal > Configurar NFS-e). Global: NfseConfig.
// Os dados ficam em sc_empresa.fiscal; as regras da Receita e a validacao vem de NfseConfigCore (js/nfse-config-core.js).
// Nada e preenchido com aliquota: o que a regra do regime proibe fica desabilitado e vazio.
(function (raiz) {

    const NC = raiz.NfseConfigCore;
    const IC = raiz.NfseIbscbsCore;
    const el = id => document.getElementById(id);
    const esc = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const val = id => { const e = el(id); return e ? e.value : ''; };
    const setv = (id, v) => { const e = el(id); if (e) e.value = v == null ? '' : v; };
    const numTxt = v => (v == null || (typeof v === 'number' && !Number.isFinite(v))) ? '' : String(v).replace('.', ',');

    let _salvo = null;      // configuracao salva (normalizada)
    let _ambiente = 'testes';   // ambiente aceito na tela (para desfazer a troca recusada)
    let _pronto = false;
    let _notaRegEsp = false;   // aviso: regime especial anulou retencao/aliquota (ME-EPP pagando ISS pelo Simples)

    const lerEmpresa = () => (typeof getEmpresa === 'function' ? getEmpresa() : JSON.parse(localStorage.getItem('sc_empresa') || '{}'));
    // CEP, municipio, UF, IBGE, inscricao municipal e regime sao dados fiscais compartilhados (NFS-e e NF-e):
    // vem de FiscalEmpresaCore.dadosFiscais(empresa) e nao tem mais campo nesta area.
    function compartilhados(emp) {
        const FC = raiz.FiscalEmpresaCore;
        if (!FC) { const f = (emp && emp.fiscal) || {}; return { cep: f.cep, municipio_nome: f.municipio_nome, uf: f.uf, municipio_ibge: f.municipio_ibge, inscricao_municipal: f.inscricao_municipal, op_simples: f.op_simples }; }
        const d = FC.dadosFiscais(emp);
        return { cep: EnderecoCore.soDigitosCep(d.cep), municipio_nome: d.municipio, uf: d.uf, municipio_ibge: d.municipio_ibge,
            inscricao_municipal: d.inscricao_municipal, op_simples: FC.opSimplesDoRegime(d.regime) };
    }
    const REGIME_TXT = { '1': 'Regime Normal (não optante do Simples)', '2': 'MEI', '3': 'Simples Nacional (ME/EPP)' };
    function resumo(c) {
        const e = el('nfse-resumo');
        if (!e) return;
        const dado = (r, v) => r + ': ' + (v ? esc(v) : '<em>não informado</em>');
        e.innerHTML = 'Dados fiscais da empresa (alterar no início da aba): ' + [dado('CEP', EnderecoCore.mascaraCep(c.cep)), dado('Município', c.municipio_nome), dado('UF', c.uf),
            dado('IBGE', c.municipio_ibge), dado('Inscrição municipal', c.inscricao_municipal), dado('Regime', REGIME_TXT[c.op_simples] || '')].join(' · ');
    }

    // ---------- tela <-> dados ----------
    function lerMunicipios() {
        return Array.from(document.querySelectorAll('#nf-mun-lista .nf-mun-row')).map(r => {
            const q = k => (r.querySelector('[data-k="' + k + '"]') || {}).value || '';
            return { ibge: q('ibge'), nome: q('nome'), c_trib_mun: q('c_trib_mun'), aliquota: q('aliquota'), tp_ret: q('tp_ret') };
        });
    }
    function lerForm() {
        return {
            ambiente: val('nf-ambiente'),
            ...compartilhados(lerEmpresa()),
            reg_ap_trib_sn: val('nf-regap'), reg_esp_trib: val('nf-regesp'),
            servico: { c_trib_nac: val('nf-ctribnac'), c_trib_mun: val('nf-ctribmun'), c_nbs: val('nf-nbs'), descricao_padrao: val('nf-desc') },
            iss: { trib_issqn: '1', tp_ret: val('nf-tpret'), aliquota: val('nf-aliq') },
            local_prestacao: val('nf-local'),
            ibscbs: { cst: val('nf-ibs-cst'), c_class_trib: val('nf-ibs-cclass'), c_ind_op: val('nf-ibs-cind') },
            tot_trib: { p_sn: val('nf-psn'), fed: val('nf-fed'), est: val('nf-est'), mun: val('nf-mun') },
            pis_cofins: { usar: !!(el('nf-pc-usar') || {}).checked, cst: val('nf-pc-cst'), aliq_pis: val('nf-pc-pis'), aliq_cofins: val('nf-pc-cofins'),
                ret_pis_cofins: val('nf-pc-retpc'), ret_ir: val('nf-pc-ir'), ret_csll: val('nf-pc-csll'), ret_cp: val('nf-pc-cp') },
            dps: { serie: val('nf-serie'), proximo_numero: val('nf-prox') },
            municipio_convenio_ativo: val('nf-convenio') !== 'nao',
            assinatura: val('nf-assinatura'),
            caminho_testes: val('nf-caminho'),
            por_municipio: lerMunicipios()
        };
    }
    function renderMunicipios(lista) {
        const box = el('nf-mun-lista');
        if (!box) return;
        box.innerHTML = lista.map((m, i) =>
            '<div class="nf-mun-row" data-i="' + i + '">' +
            '<div class="form-group"><label>IBGE</label><input type="text" data-k="ibge" inputmode="numeric" maxlength="7" value="' + esc(m.ibge) + '" aria-label="IBGE do município ' + (i + 1) + '"></div>' +
            '<div class="form-group"><label>Município</label><input type="text" data-k="nome" value="' + esc(m.nome) + '" aria-label="Nome do município ' + (i + 1) + '"></div>' +
            '<div class="form-group"><label>Cód. municipal</label><input type="text" data-k="c_trib_mun" inputmode="numeric" maxlength="3" value="' + esc(m.c_trib_mun) + '" aria-label="Código municipal do município ' + (i + 1) + '"></div>' +
            '<div class="form-group"><label>Alíquota %</label><input type="text" data-k="aliquota" inputmode="decimal" value="' + esc(numTxt(m.aliquota)) + '" aria-label="Alíquota do município ' + (i + 1) + '"></div>' +
            '<div class="form-group"><label>Retenção</label><select data-k="tp_ret" aria-label="Retenção do município ' + (i + 1) + '">' +
            [['', 'Não alterar'], ['1', 'Não retido'], ['2', 'Retido pelo tomador'], ['3', 'Retido pelo intermediário']]
                .map(o => '<option value="' + o[0] + '"' + (o[0] === m.tp_ret ? ' selected' : '') + '>' + o[1] + '</option>').join('') +
            '</select></div>' +
            '<button type="button" class="btn btn-outline" onclick="NfseConfig.removerMunicipio(' + i + ')" aria-label="Remover município ' + (i + 1) + '">Remover</button>' +
            '</div>').join('');
    }
    function addMunicipio() {
        const l = lerMunicipios();
        l.push({ ibge: '', nome: '', c_trib_mun: '', aliquota: '', tp_ret: '' });
        renderMunicipios(l);
    }
    function removerMunicipio(i) {
        const l = lerMunicipios();
        l.splice(i, 1);
        renderMunicipios(l);
        atualizar();
    }
    function preencher(f, emp) {
        _ambiente = f.ambiente;
        setv('nf-ambiente', f.ambiente);
        setv('nf-convenio', f.municipio_convenio_ativo ? 'sim' : 'nao'); setv('nf-assinatura', f.assinatura); setv('nf-caminho', f.caminho_testes);
        resumo(compartilhados(emp));
        setv('nf-regap', f.reg_ap_trib_sn); setv('nf-regesp', f.reg_esp_trib);
        setv('nf-ctribnac', f.servico.c_trib_nac); setv('nf-ctribmun', f.servico.c_trib_mun); setv('nf-nbs', f.servico.c_nbs);
        setv('nf-desc', f.servico.descricao_padrao);
        setv('nf-tpret', f.iss.tp_ret); setv('nf-aliq', numTxt(f.iss.aliquota));
        setv('nf-local', f.local_prestacao);
        setv('nf-psn', numTxt(f.tot_trib.p_sn)); setv('nf-fed', numTxt(f.tot_trib.fed)); setv('nf-est', numTxt(f.tot_trib.est)); setv('nf-mun', numTxt(f.tot_trib.mun));
        const pc = f.pis_cofins;
        if (el('nf-pc-usar')) el('nf-pc-usar').checked = !!pc.usar;
        setv('nf-pc-cst', pc.cst); setv('nf-pc-pis', numTxt(pc.aliq_pis)); setv('nf-pc-cofins', numTxt(pc.aliq_cofins));
        setv('nf-pc-retpc', pc.ret_pis_cofins); setv('nf-pc-ir', numTxt(pc.ret_ir)); setv('nf-pc-csll', numTxt(pc.ret_csll)); setv('nf-pc-cp', numTxt(pc.ret_cp));
        setv('nf-serie', f.dps.serie); setv('nf-prox', f.dps.proximo_numero);
        renderMunicipios(f.por_municipio);
        montarIbs(f.ibscbs);
    }

    // ---------- IBS/CBS (o contador escolhe; nada vem preenchido) ----------
    const DICA_IBS = 'Referência, não é recomendação: o Anexo VIII do Comitê Gestor da NFS-e (correlação item da LC 116 × NBS × cIndOp × cClassTrib) lista os códigos usados em cada serviço, inclusive o item 07.06 (instalação de cortinas). Escolha com o contador; o sistema não preenche nada sozinho.';
    function montarClasse(cst, valor) {
        const box = el('nf-ibs-cclass-box');
        if (!box || !raiz.SeletorFiscal) return;
        raiz.SeletorFiscal.montar(box, { id: 'nf-ibs-cclass', tabela: 'cclasstrib', rotulo: 'Classificação tributária (cClassTrib)', valor: valor || '',
            filtro: c => c.cst === cst && c.ind_nfse === '1', vazio: cst ? 'Digite o código ou parte da descrição' : 'Escolha antes o CST' });
        const b = el('nf-ibs-cclass-busca');
        if (b) b.disabled = !cst;
    }
    function montarIbs(ib) {
        if (!raiz.SeletorFiscal || !el('nf-ibs-cst-box')) return;
        const v = ib || { cst: '', c_class_trib: '', c_ind_op: '' };
        dica('nf-ibs-dica', DICA_IBS);
        raiz.SeletorFiscal.montar(el('nf-ibs-cst-box'), { id: 'nf-ibs-cst', tabela: 'cst_ibscbs', rotulo: 'CST do IBS/CBS', valor: v.cst });
        montarClasse(v.cst, v.c_class_trib);
        const exige = IC ? IC.exigeCIndOp(v.cst) : null;
        raiz.SeletorFiscal.montar(el('nf-ibs-cind-box'), { id: 'nf-ibs-cind', tabela: 'cind_op', rotulo: 'Indicador da operação (cIndOp)', valor: exige === false ? '' : v.c_ind_op,
            filtro: i => i.ind_nfse === 'S' });
        mostrar('nf-ibs-cind-box', exige !== false);
    }
    // o CST mudou: a classificação escolhida deixa de valer e a lista é refeita; o cIndOp é limpo e some quando o CST não o admite
    function cstMudou() {
        const cst = val('nf-ibs-cst');
        montarClasse(cst, '');
        if (raiz.SeletorFiscal) raiz.SeletorFiscal.limpar('nf-ibs-cind');   // o indicador escolhido antes pode nao servir ao novo CST: o contador escolhe de novo
        mostrar('nf-ibs-cind-box', !(IC && IC.exigeCIndOp(cst) === false));
    }
    const hojeLocal = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
    function situacaoIbs(n) {
        if (!IC) return { erros: [], avisos: [] };
        const r = IC.avaliar({ fiscal: n, dCompet: hojeLocal() });
        const regra = n.op_simples === '1' ? 'Regime Normal: obrigatório desde 01/10/2026.'
            : (n.op_simples === '2' || n.op_simples === '3') ? 'Simples: opcional em 2026; obrigatório a partir de 01/01/2027.' : '';
        const box = el('nf-ibs-situacao');
        if (box) box.innerHTML = [regra].concat(r.avisos).filter(Boolean).map(t => '<div>' + esc(t) + '</div>').join('');
        return r;
    }

    // ---------- regras na tela ----------
    const mostrar = (id, sim) => { const e = el(id); if (e) e.style.display = sim ? '' : 'none'; };
    const dica = (id, txt) => { const e = el(id); if (e) e.textContent = txt || ''; };
    function aplicarRegras(n) {
        const r = NC.regras(n);
        const op = n.op_simples;
        // Como paga no Simples: so ME/EPP
        mostrar('nf-regap-grupo', op === '3');
        // Regime especial
        const re = el('nf-regesp');
        if (re) {
            re.disabled = r.regEspTribSoZero;
            if (r.regEspTribSoZero) re.value = '0';
        }
        mostrar('nf-regesp-nota', _notaRegEsp);
        dica('nf-regesp-dica', r.regEspTribSoZero ? (op === '2' ? 'MEI: a Receita exige "Nenhum".' : 'Para quem paga federais e ISS pelo Simples a Receita exige "Nenhum".') : '');
        // Retencao
        const tr = el('nf-tpret');
        if (tr) { tr.disabled = !r.retencaoPermitida; if (!r.retencaoPermitida) tr.value = '1'; }
        dica('nf-tpret-dica', r.retencaoPermitida ? '' : (op === '2' ? 'MEI: a Receita não permite retenção do ISS.' : 'Com regime especial de tributação a Receita não permite retenção do ISS.'));
        // Aliquota
        const al = el('nf-aliq');
        if (al) {
            al.disabled = r.aliquota === 'proibida';
            if (r.aliquota === 'proibida') al.value = '';
            al.setAttribute('aria-required', r.aliquota === 'obrigatoria' ? 'true' : 'false');
        }
        dica('nf-aliq-dica',
            r.aliquota === 'proibida' ? 'Não informar: pela sua configuração a Receita calcula/proíbe a alíquota.'
                : r.aliquota === 'obrigatoria' ? 'Obrigatória: entre ' + String(r.aliquotaMin).replace('.', ',') + '% e ' + String(r.aliquotaMax).replace('.', ',') + '%, com no máximo 2 casas.'
                    : op ? '' : 'Escolha o regime acima.');
        // Tributos aproximados
        mostrar('nf-tot-psn', op && r.totTrib === 'p_sn');
        mostrar('nf-tot-vp', op && r.totTrib === 'v_ou_p');
        mostrar('nf-tot-ind0', r.totTrib === 'ind0');
        mostrar('nf-tot-vazio', !op);
        // PIS/COFINS: so nao optante
        mostrar('nf-pc-card', op === '1');
        mostrar('nf-pc-campos', op === '1' && n.pis_cofins.usar);
        // Numeracao: avisa ao diminuir
        const prox = Number(val('nf-prox'));
        const antes = _salvo ? _salvo.dps.proximo_numero : 0;
        dica('nf-prox-dica', _salvo && Number.isFinite(prox) && prox < antes
            ? 'Atenção: o número salvo é ' + antes + '. Diminuir pode repetir um número de nota já usado.' : '');
    }
    function lista(faltando) {
        return '<div id="nf-situacao-falta" style="color:#e08a00;font-weight:600">⚠️ Falta configurar</div><ul class="nf-falta">' +
            faltando.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>';
    }
    function atualizar() {
        if (!el('nf-situacao')) return;
        const bruto = lerForm();
        resumo(bruto);
        const n = NC.normalizar(bruto);
        const meEpp1 = n.op_simples === '3' && n.reg_ap_trib_sn === '1';
        if (meEpp1 && bruto.reg_esp_trib !== '0') _notaRegEsp = true;   // o regime especial foi zerado: avisa (nao e silencioso)
        else if (!meEpp1) _notaRegEsp = false;
        aplicarRegras(n);
        const v = NC.validar(n, { certificado: lerEmpresa().certificado || null });
        const ibs = situacaoIbs(n);
        const faltando = v.faltando.concat(ibs.erros.filter(t => !v.faltando.includes(t)));
        _pronto = v.ok && !ibs.erros.length;
        el('nf-situacao').innerHTML = _pronto
            ? '<div id="nf-situacao-ok" style="color:#1a9d4d;font-weight:600">✅ Pronta para emitir</div>'
            : lista(faltando);
        const msg = el('nf-salvo-msg');
        if (msg && _salvo) msg.textContent = JSON.stringify(n) === JSON.stringify(_salvo) ? '' : 'Há alterações não salvas.';
    }

    // ---------- ambiente ----------
    async function trocouAmbiente() {
        const novo = val('nf-ambiente');
        if (novo === 'producao' && _ambiente !== 'producao') {
            const ok = typeof showConfirm === 'function'
                ? await showConfirm('Trocar para PRODUÇÃO? As notas emitidas passam a ter valor fiscal e não podem ser desfeitas por aqui. Para testar, mantenha o ambiente de Testes.', '⚠️', 'Usar Produção', 'Continuar em Testes')
                : true;
            if (!ok) { setv('nf-ambiente', _ambiente); atualizar(); return; }
        }
        _ambiente = novo;
        atualizar();
    }

    // ---------- comunicacao com a Receita ----------
    function caixaTeste(html) { const b = el('nf-teste-resultado'); if (b) b.innerHTML = html; }
    const passoHtml = p => '<div class="nf-passo" data-passo="' + esc(p.id) + '" style="font-size:13px;margin-top:6px;overflow-wrap:anywhere"><span style="color:' + (p.ok ? '#1a9d4d' : '#F43927') + ';font-weight:700">'
        + (p.ok ? '✅ ' : '❌ ') + '</span>' + esc(p.texto) + (p.detalhe ? '<div style="font-size:11px;color:#8F8F8F;margin-left:22px">' + esc(p.detalhe) + '</div>' : '') + '</div>';
    // Botao "Copiar detalhes para o suporte" (relatorio de diagnostico, sem senha) em toda mensagem de falha do teste.
    const btSuporte = () => typeof NfseDiag !== 'undefined'
        ? '<div style="margin-top:10px"><button type="button" class="btn btn-outline btn-sm" id="nf-teste-suporte" onclick="NfseDiag.copiarDetalhes({})">Copiar detalhes para o suporte</button></div>' : '';
    const erroTeste = t => { dg('testar_conexao_tela', { erro: t }); return '<div id="nf-teste-erro" style="color:#F43927;font-size:13px">' + esc(t) + '</div>' + btSuporte(); };
    const dg = (tipo, d) => { try { if (typeof NfseDiag !== 'undefined') NfseDiag.registrar(tipo, d); } catch (e) { /* diagnostico nunca atrapalha */ } };
    async function testarConexao() {
        const n = NC.normalizar(lerForm());
        if (!/^\d{7}$/.test(n.municipio_ibge)) { caixaTeste(erroTeste('Informe o código IBGE do município da empresa para testar.')); return; }
        dg('testar_conexao_clique', { ambiente: n.ambiente, caminhoTestes: n.caminho_testes, municipioIbge: n.municipio_ibge });
        const bt = el('nf-testar-conexao');
        if (bt) bt.disabled = true;
        caixaTeste('<div style="font-size:13px;color:#8F8F8F">Testando a conexão com a Receita…</div>');
        try {
            const cert = await NfseServidor.garantirCertificado();
            if (!cert.ok) { caixaTeste(erroTeste(cert.mensagem)); return; }
            let r;
            try { r = await NfseServidor.api('testar-conexao', { sha256: cert.sha256, ambiente: n.ambiente, caminhoTestes: n.caminho_testes, municipioIbge: n.municipio_ibge }, 60000); }
            catch (e) { caixaTeste(erroTeste(e.mensagem)); return; }
            const j = r.json || {};
            if (!j.ok) { caixaTeste(erroTeste(j.mensagem || 'O teste não pôde ser feito.')); return; }
            if (j.precisaSenha) NfseServidor.esquecerLocal();
            dg('testar_conexao_tela', { resultado: !!j.resultado, passos: (j.passos || []).map(p => ({ id: p.id, ok: p.ok, texto: p.texto, codigo: p.codigo })) });
            caixaTeste('<div id="nf-teste-titulo" style="font-weight:700;color:' + (j.resultado ? '#1a9d4d' : '#F43927') + '">' + (j.resultado ? 'Conexão com a Receita funcionando' : 'A conexão com a Receita não está pronta') + '</div>'
                + (j.passos || []).map(passoHtml).join('')
                + '<div style="font-size:11px;color:#8F8F8F;margin-top:8px">Ambiente testado: ' + (n.ambiente === 'producao' ? 'Produção' : 'Testes') + '. Nenhuma nota é emitida neste teste.</div>'
                + (j.resultado ? '' : btSuporte()));
        } finally { if (bt) bt.disabled = false; }
    }
    async function esquecerSenha() {
        const r = await NfseServidor.esquecer();
        caixaTeste(r.ok ? '<div id="nf-teste-ok" style="font-size:13px;color:#1a9d4d">Senha esquecida. Ela será pedida de novo na próxima emissão.</div>' : erroTeste(r.mensagem));
    }

    // ---------- salvar ----------
    function temNumeroInvalido(n) {
        const ruim = v => typeof v === 'number' && !Number.isFinite(v);
        return [n.iss.aliquota, n.dps.proximo_numero, ...Object.values(n.tot_trib),
            n.pis_cofins.aliq_pis, n.pis_cofins.aliq_cofins, n.pis_cofins.ret_ir, n.pis_cofins.ret_csll, n.pis_cofins.ret_cp,
            ...n.por_municipio.map(m => m.aliquota)].some(ruim);
    }
    async function salvar() {
        const n = NC.normalizar(lerForm());
        if (temNumeroInvalido(n)) {
            if (typeof showAlert === 'function') await showAlert('Há campos numéricos com valor inválido. Use só números (ex.: 2,5).', '⚠️');
            return;
        }
        const antes = _salvo ? _salvo.dps.proximo_numero : 0;
        if (_salvo && n.dps.proximo_numero < antes && typeof showConfirm === 'function'
            && !await showConfirm('O próximo número da DPS (' + n.dps.proximo_numero + ') é menor que o salvo (' + antes + '). Isso pode repetir um número já usado e a Receita rejeitar a nota. Salvar mesmo assim?', '⚠️', 'Salvar mesmo assim', 'Cancelar')) return;
        try {
            const emp = lerEmpresa();
            emp.fiscal = n;
            localStorage.setItem('sc_empresa', JSON.stringify(emp));
        } catch (e) {
            if (typeof showAlert === 'function') showAlert('Não foi possível salvar: o armazenamento do navegador está cheio.', '⚠️');
            return;
        }
        _salvo = n;
        preencher(n, lerEmpresa());
        atualizar();
        if (typeof toast === 'function') toast('Configuração fiscal salva!', 'success');
    }

    const salvoDe = emp => NC.normalizar(Object.assign({}, emp.fiscal || {}, compartilhados(emp)));
    // Os dados fiscais compartilhados mudaram (salvos pela area de Dados fiscais): a configuracao salva e a tela acompanham.
    function recarregar() {
        if (!NC || !el('nf-situacao')) return;
        const emp = lerEmpresa();
        _salvo = salvoDe(emp);
        resumo(compartilhados(emp));
        atualizar();
    }

    function iniciar() {
        const painel = el('tab-emp-fiscal');
        if (!painel || !NC) return;
        const emp = lerEmpresa();
        _salvo = salvoDe(emp);
        const bf = emp.fiscal || {};
        _notaRegEsp = String(bf.op_simples) === '3' && String(bf.reg_ap_trib_sn) === '1' && String(bf.reg_esp_trib || '0') !== '0';
        preencher(_salvo, emp);
        painel.addEventListener('input', atualizar);
        painel.addEventListener('change', e => {
            if (e.target && e.target.id === 'nf-ambiente') trocouAmbiente();
            else { if (e.target && e.target.id === 'nf-ibs-cst') cstMudou(); atualizar(); }
        });
        // o cartao do certificado se redesenha sozinho: a situacao acompanha
        const corpo = el('emp-cert-corpo');
        if (corpo && raiz.MutationObserver) new MutationObserver(() => atualizar()).observe(corpo, { childList: true });
        atualizar();
    }

    const api = { salvar, addMunicipio, removerMunicipio, atualizar, recarregar, testarConexao, esquecerSenha, pronto: () => _pronto };
    raiz.NfseConfig = api;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(window);
