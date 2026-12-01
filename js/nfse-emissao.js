'use strict';
// Tela de emissao da NFS-e (Emissor Nacional) no pedido. Entrega 2: monta e confere a DPS; o envio so existe na entrega 3.
// Usa: NfseConfigCore (regras/validacao), NfseDpsCore (DPS), FiscalCore (tomador), janela e helpers de fin-notas.js.
// A configuracao fiscal vem SEMPRE do que esta salvo (getEmpresa().fiscal), nunca de um formulario.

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

    function situacao() {
        const ped = pedidoDe(est.pedidoId);
        const emp = getEmpresa();
        const fiscal = emp.fiscal || null;   // SALVO
        const cfgV = NfseConfigCore.validar(fiscal, { certificado: emp.certificado || null });
        const dps = NfseDpsCore.montarDps({
            pedido: ped, cliente: clienteDe(ped), empresa: emp, fiscal, agora: new Date(),
            tomadorIbge: v('ne-tom-ibge'), localIbge: localIbgeAtual(ped), tomador: tomadorDaTela(), discriminacao: v('ne-desc')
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

    async function emitir() {
        if (!est || est.enviando) return;
        atualizar();   // revalida no instante do clique
        const s = est.ultima;
        if (!s || !s.dps.ok || s.cfg.length || s.nota.length) return;
        est.enviando = true;
        document.getElementById('ne-emitir').disabled = true;
        try { await enviar(s.dps); }
        finally { if (est) { est.enviando = false; atualizar(); } }
    }

    // Entrega 3 liga o servidor local (assina, envia a Receita e guarda o resultado). Aqui nada e enviado nem guardado.
    async function enviar(dps) {
        await showAlert('Servidor de emissão ainda não disponível nesta versão.', 'ℹ️');
        return { ok: false, motivo: 'servidor_indisponivel' };
    }

    return { abrir, emitir, enviar, alternarXml, ibgeDoCep };
})();

function abrirNfseDoPedido(pedidoId) { NfseEmissao.abrir(pedidoId); }
