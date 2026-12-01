'use strict';
// Tela de emissao da NFS-e (Emissor Nacional) no pedido: monta e confere a DPS (entrega 2) e envia pelo servidor local (entrega 3).
// Usa: NfseConfigCore (regras/validacao), NfseDpsCore (DPS), NfseEnvioCore (tentativas sem duplicidade), NfseServidor (API local),
// FiscalCore (tomador), janela e helpers de fin-notas.js.
// A configuracao fiscal vem SEMPRE do que esta salvo (getEmpresa().fiscal), nunca de um formulario.
// SEM DUPLICIDADE: o numero da DPS e reservado e a tentativa gravada no pedido (ped.nfse_tentativas) ANTES de falar com a Receita.
// Resultado desconhecido (queda, tempo esgotado) ou tentativa pendente: consulta a Receita (HEAD/GET /dps/{id}) antes de qualquer reenvio.

const NfseEmissao = (() => {
    const ID = 'nfse-emissao';
    let est = null;               // { pedidoId, ibgeLocal, enviando }
    const cacheIbge = new Map();  // cep -> ibge ('' = nao achou)
    const esc = s => (typeof _nfEsc === 'function' ? _nfEsc(s) : escapeHtml(String(s == null ? '' : s)));
    const v = id => { const e = document.getElementById(id); return e ? e.value : ''; };
    const soDig = s => String(s == null ? '' : s).replace(/\D/g, '');

    const REGIME = { '1': 'Não optante pelo Simples Nacional', '2': 'MEI', '3': 'ME/EPP (Simples Nacional)' };

    function pedidoDe(id) { return (db.pedidos || []).find(p => p.id == id); }
    function clienteDe(ped) { return (db.clientes || []).find(c => c.id == (ped && ped.clienteId)); }

    // IBGE pelo CEP (ViaCEP, depois BrasilAPI). So devolve o codigo; nao mexe em nenhum campo.
    async function ibgeDoCep(cep) {
        cep = soDig(cep);
        if (cep.length !== 8) return '';
        if (cacheIbge.has(cep)) return cacheIbge.get(cep);
        const tenta = async (url, interpretar, tratar404) => {
            const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
            if (r.status === 404 && tratar404) return null;
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return interpretar(await r.json());
        };
        let r = null;
        try { r = await tenta(`https://viacep.com.br/ws/${cep}/json/`, EnderecoCore.interpretarViaCep, false); }
        catch (e1) { try { r = await tenta(`https://brasilapi.com.br/api/cep/v1/${cep}`, EnderecoCore.interpretarBrasilApi, true); } catch (e2) { r = null; } }
        const ibge = r && r.ok && /^\d{7}$/.test(r.ibge || '') ? r.ibge : '';
        if (r) cacheIbge.set(cep, ibge);   // falha de rede nao fica guardada
        return ibge;
    }

    // ---------- leitura da tela ----------
    function tomadorDaTela() {
        return { nome: v('ne-tom-nome'), doc: v('ne-tom-doc'), email: v('ne-tom-email'), cep: v('ne-tom-cep'), rua: v('ne-tom-rua'),
            numero: v('ne-tom-numero'), complemento: v('ne-tom-complemento'), bairro: v('ne-tom-bairro'), cidade: v('ne-tom-cidade'), uf: v('ne-tom-uf') };
    }
    // Municipio do local da instalacao quando o pedido tem CEP de instalacao diferente do tomador; senao e o do tomador.
    function localIbgeAtual(ped) {
        const tomIbge = soDig(v('ne-tom-ibge'));
        const cepInst = soDig(ped && ped.inst_cep);
        if (cepInst.length === 8 && cepInst !== soDig(v('ne-tom-cep')) && est && est.ibgeLocal) return est.ibgeLocal;
        return tomIbge;
    }

    function situacao(numero) {
        const ped = pedidoDe(est.pedidoId);
        const emp = getEmpresa();
        const fiscal = emp.fiscal || null;   // SALVO
        const cfgV = NfseConfigCore.validar(fiscal, { certificado: emp.certificado || null });
        const dps = NfseDpsCore.montarDps({
            pedido: ped, cliente: clienteDe(ped), empresa: emp, fiscal, agora: new Date(),
            tomadorIbge: v('ne-tom-ibge'), localIbge: localIbgeAtual(ped), tomador: tomadorDaTela(), discriminacao: v('ne-desc'),
            numero: numero != null ? numero : undefined
        });
        const cfgSet = new Set(cfgV.faltando);
        const nota = dps.ok ? [] : dps.erros.filter(e => !cfgSet.has(e));
        return { ped, emp, fiscal, cfg: cfgV.faltando, nota, dps };
    }

    // ---------- desenho ----------
    function resumoValores(s) {
        const total = Math.round((Number(s.ped.valor) || 0) * 100);
        const f = NfseConfigCore.aplicarMunicipio(s.fiscal, localIbgeAtual(s.ped) || (s.fiscal && s.fiscal.municipio_ibge));
        const r = NfseConfigCore.regras(f);
        const linhas = [];
        linhas.push(['Total do pedido (valor da nota)', NfseDpsCore.dinheiro(total)]);
        const retido = r.retencaoPermitida && (f.iss.tp_ret === '2' || f.iss.tp_ret === '3');
        if (r.aliquota !== 'proibida' && f.iss.aliquota != null) linhas.push(['ISS', 'alíquota ' + String(f.iss.aliquota).replace('.', ',') + '%' + (retido ? ', retido pelo tomador' : ', não retido')]);
        else linhas.push(['ISS', 'alíquota não informada na nota (a Receita calcula conforme o regime)' + (retido ? ', retido pelo tomador' : '')]);
        if (r.totTrib === 'p_sn') linhas.push(['Tributos aproximados', f.tot_trib.p_sn == null ? '—' : String(f.tot_trib.p_sn).replace('.', ',') + '% (Simples Nacional)']);
        else if (r.totTrib === 'ind0') linhas.push(['Tributos aproximados', 'não informados (MEI)']);
        else linhas.push(['Tributos aproximados', ['fed', 'est', 'mun'].map(k => (f.tot_trib[k] == null ? '—' : String(f.tot_trib[k]).replace('.', ',')) + '% ' + { fed: 'federal', est: 'estadual', mun: 'municipal' }[k]).join(' · ')]);
        const fed = NfseDpsCore.valoresFederais(f, r, total);
        if (fed) {
            const m = c => NfseDpsCore.dinheiro(c);
            linhas.push(['PIS / COFINS', f.pis_cofins.cst === '00' ? 'CST 00 (nenhum)' : 'PIS ' + m(fed.pis) + ' · COFINS ' + m(fed.cofins)]);
            const ret = [['IRRF', fed.ret_ir], ['CSLL', fed.ret_csll], ['Contribuição previdenciária', fed.ret_cp]].filter(x => x[1] > 0);
            if (ret.length) linhas.push(['Retenções federais', ret.map(x => x[0] + ' ' + m(x[1])).join(' · ')]);
        }
        return linhas.map(([k, x]) => `<div class="ne-linha"><span class="ne-k">${esc(k)}</span><span class="ne-v">${esc(x)}</span></div>`).join('');
    }

    function bonito(xml) {
        let nivel = 0;
        return xml.replace(/></g, '>\n<').split('\n').map(l => {
            if (/^<\//.test(l)) nivel = Math.max(0, nivel - 1);
            const out = '  '.repeat(nivel) + l;
            if (/^<[^/?][^>]*[^/]>$/.test(l) && !/<\/[^>]+>$/.test(l)) nivel++;
            return out;
        }).join('\n');
    }

    function atualizar() {
        if (!est || !document.getElementById(ID)) return;
        const s = situacao();
        const cont = document.getElementById('ne-desc-cont');
        const n = v('ne-desc').length;
        cont.textContent = n + ' / ' + NfseDpsCore.LIMITE_DESC;
        cont.classList.toggle('ne-estouro', n > NfseDpsCore.LIMITE_DESC);
        document.getElementById('ne-valores').innerHTML = resumoValores(s);
        const todas = s.cfg.map(t => ({ t, cfg: true })).concat(s.nota.map(t => ({ t, cfg: false })));
        const box = document.getElementById('ne-pendencias');
        if (!todas.length) box.innerHTML = '<div class="ne-ok" id="ne-pend-ok">Tudo certo: a DPS está pronta para ser emitida.</div>';
        else box.innerHTML = '<ul class="ne-pend">' + todas.map(x => `<li>${esc(x.t)}</li>`).join('') + '</ul>'
            + (s.cfg.length ? '<a class="btn btn-outline btn-sm" id="ne-pend-link" href="empresa.html#fiscal">Abrir Configurações fiscais</a>' : '');
        const sem = typeof _nfPode === 'function' && !_nfPode();
        const bt = document.getElementById('ne-emitir');
        bt.disabled = todas.length > 0 || sem || est.enviando;
        bt.title = sem ? 'Você não tem permissão para emitir notas.' : (todas.length ? 'Resolva o que está em "Antes de emitir".' : '');
        const pre = document.getElementById('ne-xml-pre');
        if (!pre.hidden) pre.textContent = s.dps.ok ? bonito(s.dps.xml) : 'Resolva as pendências de "Antes de emitir" para ver o XML da DPS.';
        est.ultima = s;
    }

    function campo(id, rot, val, extra) {
        return `<div class="form-group"><label for="${id}">${rot}</label><input type="text" id="${id}" value="${esc(val)}" ${extra || ''}></div>`;
    }

    function abrir(pedidoId) {
        if (typeof _nfPodeVer === 'function' && !_nfPodeVer()) return;
        const ped = pedidoDe(pedidoId);
        if (!ped) return;
        const emp = getEmpresa();
        const f = NfseConfigCore.normalizar(emp.fiscal);
        const tom = NfseDpsCore.tomadorDoPedido(ped, clienteDe(ped), emp, null);
        est = { pedidoId: ped.id, ibgeLocal: '', enviando: false };
        const testes = f.ambiente !== 'producao';
        const anexadas = typeof _nfNotas === 'function' ? _nfNotas().filter(n => String(n.pedido_id) === String(ped.id)).length : 0;
        const local = f.local_prestacao === 'empresa' ? 'Sede da empresa (' + esc(f.municipio_nome || f.municipio_ibge || '—') + ')' : 'Local da instalação (município do endereço do cliente)';
        _nfJanela(ID, `Emitir NFS-e — Pedido #${esc(formatPedidoId(ped.id))}`, `
            <div class="ne-topo">
                <span class="ne-selo ${testes ? 'ne-selo-testes' : 'ne-selo-prod'}" id="ne-ambiente">${testes ? 'TESTES — sem valor' : 'PRODUÇÃO'}</span>
                ${anexadas ? `<button type="button" class="btn btn-outline btn-sm" id="ne-ver-anexadas" onclick="abrirNotasDoPedido(${esc(JSON.stringify(ped.id))}, 'pedido')">Notas já registradas neste pedido (${anexadas})</button>` : ''}
            </div>
            <h4 class="nf-sub">Prestador</h4>
            <div class="ne-prestador" id="ne-prestador">
                <div><strong>${esc(emp.razao_social || emp.nome_fantasia || '—')}</strong></div>
                <div>CNPJ ${esc(emp.cnpj || '—')}${f.inscricao_municipal ? ' · IM ' + esc(f.inscricao_municipal) : ''}</div>
                <div>${esc(REGIME[f.op_simples] || 'Regime não definido')}${f.municipio_nome || f.uf ? ' · ' + esc([f.municipio_nome, f.uf].filter(Boolean).join('/')) : ''}</div>
                <div><a href="empresa.html#fiscal" id="ne-editar-fiscal">Editar em Configurações fiscais</a></div>
            </div>
            <h4 class="nf-sub">Tomador (só para esta nota)</h4>
            <div class="nf-grade">
                ${campo('ne-tom-nome', 'Nome', tom.nome)}${campo('ne-tom-doc', 'CPF/CNPJ', tom.doc)}
                ${campo('ne-tom-email', 'E-mail', tom.email)}
                <div class="form-group"><label for="ne-tom-cep">CEP</label>
                    <div class="campo-com-botao"><input type="text" id="ne-tom-cep" inputmode="numeric" autocomplete="off" placeholder="00000-000" value="${esc(tom.cep ? EnderecoCore.mascaraCep(tom.cep) : '')}"><button type="button" class="btn btn-outline" id="ne-tom-buscar-cep" style="display:none" onclick="buscarEnderecoCep('ne-tom')">Buscar endereço</button></div>
                    <div class="rota-status end-status" id="ne-tom-cep-status" role="status" aria-live="polite"></div></div>
                ${campo('ne-tom-rua', 'Rua', tom.rua)}${campo('ne-tom-numero', 'Número', tom.numero)}
                ${campo('ne-tom-complemento', 'Complemento', tom.complemento)}${campo('ne-tom-bairro', 'Bairro', tom.bairro)}
                ${campo('ne-tom-cidade', 'Cidade', tom.cidade)}${campo('ne-tom-uf', 'UF', tom.uf, 'maxlength="2"')}
                ${campo('ne-tom-ibge', 'Código IBGE da cidade <span class="info-tag">vem do CEP</span>', '', 'inputmode="numeric" maxlength="7"')}
            </div>
            <h4 class="nf-sub">Serviço</h4>
            <div class="ne-linha"><span class="ne-k">Código de tributação nacional</span><span class="ne-v" id="ne-ctribnac">${esc(f.servico.c_trib_nac || '—')}</span></div>
            <div class="ne-linha"><span class="ne-k">Local da prestação</span><span class="ne-v" id="ne-local">${local}</span></div>
            <div class="form-group"><label for="ne-desc">Discriminação do serviço <span class="ne-cont" id="ne-desc-cont"></span></label>
                <textarea id="ne-desc" rows="7"></textarea></div>
            <h4 class="nf-sub">Valores e tributos</h4>
            <div id="ne-valores"></div>
            <h4 class="nf-sub">Antes de emitir</h4>
            <div id="ne-pendencias" role="status" aria-live="polite"></div>
            <pre class="ne-xml" id="ne-xml-pre" hidden></pre>
            <div id="ne-resultado" role="status" aria-live="polite"></div>
            <div class="nf-rodape">
                <button type="button" class="btn btn-outline" id="ne-ver-xml" onclick="NfseEmissao.alternarXml()">Ver XML da DPS</button>
                <button type="button" class="btn btn-outline" onclick="_nfFechar('${ID}')">Fechar</button>
                <button type="button" class="btn btn-success" id="ne-emitir" onclick="NfseEmissao.emitir()" disabled>Emitir NFS-e</button>
            </div>`, 820);
        document.getElementById('ne-desc').value = NfseDpsCore.discriminacao(ped, f);
        const o = document.getElementById(ID);
        o.addEventListener('input', e => {
            if (e.target.id === 'ne-tom-cep') { const ib = document.getElementById('ne-tom-ibge'); if (ib) ib.value = ''; }
            atualizar();
        });
        if (typeof enderecoAnexar === 'function') enderecoAnexar('ne-tom');
        atualizar();
        mostrarSituacaoDoPedido(ped);
        // IBGE do endereco do tomador (e do local da instalacao, se for outro CEP)
        ibgeDoCep(tom.cep).then(ib => {
            const el = document.getElementById('ne-tom-ibge');
            if (el && ib && !el.value && soDig(v('ne-tom-cep')) === soDig(tom.cep)) { el.value = ib; atualizar(); }
        });
        const cepInst = soDig(ped.inst_cep);
        if (cepInst.length === 8 && cepInst !== soDig(tom.cep)) ibgeDoCep(cepInst).then(ib => { if (est && est.pedidoId === ped.id) { est.ibgeLocal = ib; atualizar(); } });
    }

    function alternarXml() {
        const pre = document.getElementById('ne-xml-pre');
        if (!pre) return;
        pre.hidden = !pre.hidden;
        document.getElementById('ne-ver-xml').textContent = pre.hidden ? 'Ver XML da DPS' : 'Esconder XML da DPS';
        atualizar();
    }

    // ---------- resultado na tela ----------
    function caixa(tipo, titulo, linhas, extra) {
        const cor = { ok: 'var(--success, #2e7d32)', erro: '#F43927', aviso: '#e08a00' }[tipo] || '#e08a00';
        return `<div class="ne-res ne-res-${tipo}" style="border:1px solid ${cor};border-radius:8px;padding:10px 12px;margin-top:12px">
            <div style="font-weight:700;color:${cor}" id="ne-res-titulo">${esc(titulo)}</div>
            ${(linhas || []).map(l => `<div style="font-size:13px;margin-top:4px;overflow-wrap:anywhere">${esc(l)}</div>`).join('')}${extra || ''}</div>`;
    }
    function mostrar(html) { const e = document.getElementById('ne-resultado'); if (e) e.innerHTML = html || ''; }
    const listaErros = erros => '<ul class="ne-pend" id="ne-erros" style="margin-top:6px">' + (erros || []).map(e =>
        `<li><strong>${esc(e.codigo || 'Erro')}</strong> — ${esc(e.descricao || '')}${e.complemento ? ' (' + esc(e.complemento) + ')' : ''}</li>`).join('') + '</ul>';

    function mostrarTentativa(t) {
        const n = t.numero_nfse || t.numero;
        if (t.status === 'autorizada') {
            mostrar(caixa('ok', 'NFS-e autorizada', ['Número da nota: ' + n, t.chave ? 'Chave de acesso: ' + t.chave : '', t.ambiente === 'testes' ? 'Ambiente de Testes: a nota não tem validade jurídica.' : '']
                .filter(Boolean)));
        } else if (t.status === 'rejeitada') {
            mostrar(caixa('erro', t.mensagem || 'A Receita recusou a nota', ['Nada foi gerado. Corrija o que foi apontado e clique em Emitir NFS-e de novo: o mesmo número (' + t.numero + ') será usado.'], listaErros(t.erros)));
        } else if (t.status === 'nao_enviada') {
            mostrar(caixa('aviso', 'A nota não foi enviada', [t.mensagem || '', 'Nada foi gerado. Resolva o problema e clique em Emitir NFS-e de novo: o mesmo número (' + t.numero + ') será usado.']));
        } else if (t.status === 'conflito') {
            mostrar(caixa('erro', 'Nota com este número não confere com o pedido', [t.mensagem || NfseEnvioCore.MSG_CONFLITO]));
        } else {
            mostrar(caixa('aviso', 'Emissão pendente: ainda não se sabe se a Receita gerou a nota', [t.mensagem || '', 'Clique em Emitir NFS-e: o SCTech consulta a Receita antes de enviar de novo, para nunca duplicar a nota (DPS nº ' + t.numero + ').']));
        }
    }
    function mostrarSituacaoDoPedido(ped) {
        const lista = NfseEnvioCore.tentativas(ped);
        if (lista.length) mostrarTentativa(lista[lista.length - 1]);
    }

    // ---------- gravacao ----------
    function gravarPedido() {
        const ok = typeof _gravarChaves === 'function' ? _gravarChaves(['sc_ped'], { silencioso: true }) : false;
        if (!ok && typeof showAlert === 'function') showAlert('Não foi possível guardar a emissão no navegador (espaço cheio). Libere espaço antes de emitir.', '⚠️');
        return ok;
    }
    function recarregarPedidos() { if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_ped'); }

    // ---------- o fluxo ----------
    async function emitir() {
        if (!est || est.enviando) return;
        atualizar();   // revalida no instante do clique
        const s = est.ultima;
        if (!s || !s.dps.ok || s.cfg.length || s.nota.length) return;
        est.enviando = true;
        document.getElementById('ne-emitir').disabled = true;
        try { await enviar(); }
        finally { if (est) { est.enviando = false; atualizar(); } }
    }

    const caminhoDe = fiscal => NfseConfigCore.normalizar(fiscal).caminho_testes;

    // Consulta a Receita sobre uma tentativa pendente. -> true (a nota existe) | false (nao existe) | null (nao deu para saber)
    async function consultarTentativa(t, fiscal, sha) {
        let r;
        try { r = await NfseServidor.api('consultar-dps', { sha256: sha, ambiente: t.ambiente, caminhoTestes: caminhoDe(fiscal), idDps: t.id, pedido_id: est.pedidoId }, 60000); }
        catch (e) { t.mensagem = e.mensagem; return null; }
        if (r.json && r.json.erro === 'certificado_nao_carregado') { NfseServidor.esquecerLocal(); return null; }
        if (!r.json || !r.json.ok) return null;
        if (r.json.existe === null) { t.mensagem = r.json.mensagem || t.mensagem; return null; }
        const res = NfseEnvioCore.aplicarConsulta(t, r.json, Date.now());
        if (res.mudou) gravarPedido();
        if (res.conflito) return 'conflito';
        return res.existe;
    }

    // Reserva o numero e grava a tentativa (tudo sincrono: nada entre ler e gravar, para duas abas nao pegarem o mesmo numero).
    // ANTES de reservar, relê pedido e configuracao do storage e decide DE NOVO: se outra aba criou uma tentativa pendente/autorizada
    // enquanto esta esperava (ex.: janela da senha), aborta. -> { dps, tentativa } | { erro:[texto], outra?:true }
    const MSG_OUTRA_JANELA = 'Outra janela já está emitindo/emitiu a nota deste pedido. Atualize a tela.';
    // Em varias abas, a reserva roda dentro de um lock do navegador (navigator.locks); sem ele, o bloco sincrono abaixo.
    function reservarComTrava(ped, decisao) {
        if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
            return navigator.locks.request('sctech-nfse-numero', () => reservar(ped, decisao));
        }
        return Promise.resolve(reservar(ped, decisao));
    }
    function reservar(ped0, decisao) {
        recarregarPedidos();
        const ped = pedidoDe(est.pedidoId);
        if (!ped) return { erro: ['Pedido não encontrado.'] };
        let empTexto = null;
        try { empTexto = localStorage.getItem('sc_empresa'); } catch (e) { empTexto = null; }
        const emp = JSON.parse(empTexto || '{}');
        const fiscal = NfseConfigCore.normalizar(emp.fiscal);
        const fresca = NfseEnvioCore.decidir(ped, { serie: fiscal.dps.serie, ambiente: fiscal.ambiente, agora: Date.now() });
        const igual = fresca.acao === decisao.acao && (fresca.acao !== 'reusar' || (decisao.tentativa && fresca.tentativa.id === decisao.tentativa.id));
        const confirmada = fresca.acao === 'ja_autorizada' && decisao.acao === 'novo' && decisao.confirmada && fresca.tentativa.id === decisao.confirmada;
        if (!igual && !confirmada) return { erro: [MSG_OUTRA_JANELA], outra: true };
        const reusar = decisao.acao === 'reusar' && decisao.tentativa;
        const numero = reusar ? decisao.tentativa.numero : fiscal.dps.proximo_numero;
        const dps = situacao(numero).dps;
        if (!dps.ok) return { erro: dps.erros };
        const antes = JSON.stringify(ped.nfse_tentativas === undefined ? null : ped.nfse_tentativas);
        const desfazer = () => {
            const v = JSON.parse(antes);
            if (v === null) delete ped.nfse_tentativas; else ped.nfse_tentativas = v;
            if (!reusar) { try { localStorage.setItem('sc_empresa', empTexto || '{}'); } catch (e) { /* melhor esforco */ } }
        };
        const tomDoc = (/<toma>\s*<(?:CPF|CNPJ)>(\d+)</.exec(dps.xml) || [])[1] || '';
        const vServ = (/<vServ>\s*([\d.]+)\s*<\/vServ>/.exec(dps.xml) || [])[1] || '';
        const t = NfseEnvioCore.iniciar(ped, { id: dps.id, numero: dps.numero, serie: dps.serie, ambiente: dps.ambiente, tomador_doc: tomDoc, v_serv: vServ }, Date.now());
        t.tomador_doc = tomDoc; t.v_serv = vServ;
        if (!reusar) {
            emp.fiscal = emp.fiscal || {};
            emp.fiscal.dps = Object.assign({}, emp.fiscal.dps, { proximo_numero: numero + 1 });
            try { localStorage.setItem('sc_empresa', JSON.stringify(emp)); } catch (e) { desfazer(); return { erro: ['Não foi possível reservar o número da nota (espaço do navegador cheio).'] }; }
            // confere que o que ficou gravado e o que foi escrito (outra aba pode ter gravado no meio)
            let lido = null;
            try { lido = JSON.parse(localStorage.getItem('sc_empresa') || '{}').fiscal.dps.proximo_numero; } catch (e) { lido = null; }
            if (lido !== numero + 1) { desfazer(); return { erro: ['O número da nota mudou em outra janela durante a reserva. Atualize a tela e tente de novo.'], outra: true }; }
        }
        if (!gravarPedido()) { desfazer(); return { erro: ['Não foi possível guardar a emissão no navegador.'] }; }
        return { dps, tentativa: t };
    }

    // Traduz a resposta do servidor local no desfecho da tentativa. Qualquer coisa fora do combinado vira "desconhecido".
    function desfecho(resp) {
        const j = resp && resp.json;
        if (!resp || resp.semResposta) return { resultado: 'desconhecido', mensagem: resp && resp.mensagem };
        if (j && j.ok && j.resultado) return j;
        if (resp.status === 400 && j && j.erro) return { resultado: 'nao_enviada', mensagem: j.mensagem };   // o servidor recusou ANTES de enviar (DPS, ambiente, CNPJ do certificado)
        return { resultado: 'desconhecido', mensagem: (j && j.mensagem) || 'Resposta inesperada do servidor do SCTech.' };
    }

    async function enviar() {
        recarregarPedidos();
        const ped0 = pedidoDe(est.pedidoId);
        if (!ped0) return { ok: false };
        mostrar('');
        const fiscal = getEmpresa().fiscal || null;
        const f = NfseConfigCore.normalizar(fiscal);

        // 1) certificado/senha no servidor (ate aqui nada foi reservado nem enviado)
        let cert = await NfseServidor.garantirCertificado();
        if (!cert.ok) {
            mostrar(caixa(cert.motivo === 'cancelado' ? 'aviso' : 'erro', cert.motivo === 'cancelado' ? 'Emissão não iniciada' : 'Não foi possível usar o certificado', [cert.mensagem, 'Nada foi enviado.']));
            return { ok: false, motivo: cert.motivo };
        }

        // 2) o que ja existe neste pedido manda: aguardar, consultar, reusar o numero ou pedir confirmacao
        const decidir = () => NfseEnvioCore.decidir(pedidoDe(est.pedidoId), { serie: f.dps.serie, ambiente: f.ambiente, agora: Date.now() });
        let decisao = decidir();
        if (decisao.acao === 'conflito') { mostrarTentativa(decisao.tentativa); return { ok: false, motivo: 'conflito' }; }
        if (decisao.acao === 'aguardar') {
            mostrar(caixa('aviso', 'Já existe uma emissão em andamento neste pedido', ['Pode ser outra janela do SCTech enviando agora. Aguarde um instante e clique em Emitir NFS-e de novo: nada foi enviado.']));
            return { ok: false, motivo: 'em_andamento' };
        }
        if (decisao.acao === 'consultar') {
            mostrar(caixa('aviso', 'Consultando a Receita…', ['Há uma emissão deste pedido sem resposta. Antes de enviar de novo, o SCTech confere se a Receita já gerou a nota.']));
            const t = decisao.tentativa;
            const existe = await consultarTentativa(t, fiscal, cert.sha256);
            if (existe === null) {
                mostrar(caixa('aviso', 'Não foi possível confirmar na Receita se a nota foi gerada', [t.mensagem || 'Tente de novo em instantes.', 'Por segurança nada foi reenviado.']));
                return { ok: false, motivo: 'consulta_incerta' };
            }
            if (existe === 'conflito') { mostrarTentativa(t); return { ok: false, motivo: 'conflito' }; }
            if (existe) { mostrarTentativa(t); return { ok: true, resultado: 'autorizada', recuperada: true }; }
            decisao = decidir();
        }
        if (decisao.acao === 'ja_autorizada') {
            const n = decisao.tentativa.numero_nfse || decisao.tentativa.numero;
            const ok = typeof showConfirm === 'function' ? await showConfirm('Este pedido já tem a NFS-e nº ' + n + ' autorizada. Emitir outra nota?', '⚠️', 'Emitir outra', 'Cancelar') : false;
            if (!ok) { mostrarTentativa(decisao.tentativa); return { ok: false, motivo: 'ja_autorizada' }; }
            decisao = { acao: 'novo', confirmada: decisao.tentativa.id };
        }

        // 3) reserva o numero e grava a tentativa; 4) envia. A 2a volta so acontece se o servidor lembrar de um envio sem resposta que esta pagina nao conhecia.
        for (let volta = 0; volta < 2; volta++) {
            recarregarPedidos();
            const r = await reservarComTrava(pedidoDe(est.pedidoId), decisao);
            if (r.erro) { mostrar(caixa(r.outra ? 'aviso' : 'erro', r.outra ? 'Outra janela está emitindo este pedido' : 'Não foi possível preparar a nota', r.erro.concat(['Nada foi enviado.']))); return { ok: false, motivo: r.outra ? 'outra_janela' : 'preparo' }; }
            const t = r.tentativa;
            let resp = null;
            for (let tenta = 0; tenta < 2; tenta++) {
                try {
                    resp = await NfseServidor.api('emitir', { sha256: cert.sha256, ambiente: r.dps.ambiente, caminhoTestes: caminhoDe(fiscal), idDps: r.dps.id, pedido_id: est.pedidoId, xml: r.dps.xml, assinatura: f.assinatura }, 90000);
                } catch (e) { resp = { semResposta: true, mensagem: e.mensagem }; }
                if (tenta === 0 && resp.json && resp.json.erro === 'certificado_nao_carregado') {   // servidor reiniciou no meio: nada saiu; pede a senha de novo
                    NfseServidor.esquecerLocal();
                    cert = await NfseServidor.garantirCertificado();
                    if (cert.ok) continue;
                    NfseEnvioCore.aplicar(t, { resultado: 'nao_enviada', mensagem: cert.mensagem }, Date.now());
                    gravarPedido(); mostrarTentativa(t);
                    return { ok: false, motivo: cert.motivo };
                }
                break;
            }
            NfseEnvioCore.aplicar(t, desfecho(resp), Date.now());
            gravarPedido();
            if (volta === 0 && resp.json && resp.json.erro === 'consulta_pendente') {
                const existe = await consultarTentativa(t, fiscal, cert.sha256);
                if (existe === false) { decisao = { acao: 'reusar', tentativa: t }; continue; }
                if (existe === 'conflito') { mostrarTentativa(t); return { ok: false, motivo: 'conflito' }; }
                if (existe) { mostrarTentativa(t); return { ok: true, resultado: 'autorizada', recuperada: true }; }
            }
            if (volta === 0 && t.status === 'descartada') { decisao = { acao: 'novo' }; continue; }   // numero ja usado por outro pedido: reserva outro, uma vez
            mostrarTentativa(t);
            return { ok: t.status === 'autorizada', resultado: t.status, tentativa: t };
        }
        return { ok: false };
    }

    return { abrir, emitir, enviar, alternarXml, ibgeDoCep };
})();

function abrirNfseDoPedido(pedidoId) { NfseEmissao.abrir(pedidoId); }
