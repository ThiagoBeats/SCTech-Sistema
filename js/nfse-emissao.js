'use strict';
// Tela de emissao da NFS-e (Emissor Nacional) no pedido: monta e confere a DPS (entrega 2) e envia pelo servidor local (entrega 3).
// Usa: NfseConfigCore (regras/validacao), NfseDpsCore (DPS), NfseEnvioCore (tentativas sem duplicidade), NfseServidor (API local),
// FiscalCore (tomador), janela e helpers de fin-notas.js.
// A configuracao fiscal vem SEMPRE do que esta salvo (getEmpresa().fiscal), nunca de um formulario.
// SEM DUPLICIDADE: o numero da DPS e reservado e a tentativa gravada no pedido (ped.nfse_tentativas) ANTES de falar com a Receita.
// Resultado desconhecido (queda, tempo esgotado) ou tentativa pendente: consulta a Receita (HEAD/GET /dps/{id}) antes de qualquer reenvio.
// Entrega 4: toda tentativa AUTORIZADA vira um registro em db.notas_fiscais (tipo 'nfse', com o XML) e o historico do pedido
// (NfseHistorico, no fim deste arquivo) lista notas e tentativas: Ver (DANFSe), Baixar XML, Detalhes, Verificar agora, Resolver manualmente.

const NfseEmissao = (() => {
    const ID = 'nfse-emissao';
    let est = null;               // { pedidoId, ibgeLocal, enviando }
    // Diagnostico (NfseDiag): so observa e registra; nunca muda o fluxo nem derruba a emissao.
    const dg = (tipo, d) => { try { if (typeof NfseDiag !== 'undefined') NfseDiag.registrar(tipo, d); } catch (e) { /* diagnostico nunca atrapalha */ } };
    const tentDg = t => (typeof NfseDiag !== 'undefined' ? NfseDiag.resumoTentativa(t) : null);
    const motivoDg = acao => (typeof NfseDiag !== 'undefined' ? NfseDiag.motivoDecisao(acao) : '');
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
        return { nome: v('ne-tom-nome'), doc: CnpjCore.normalizar(v('ne-tom-doc')), email: v('ne-tom-email'), cep: v('ne-tom-cep'), rua: v('ne-tom-rua'),
            numero: v('ne-tom-numero'), complemento: v('ne-tom-complemento'), bairro: v('ne-tom-bairro'), cidade: v('ne-tom-cidade'), uf: v('ne-tom-uf') };
    }
    // Municipio do local da instalacao quando o pedido tem CEP de instalacao diferente do tomador; senao e o do tomador.
    function localIbgeAtual(ped) {
        const tomIbge = soDig(v('ne-tom-ibge'));
        const cepInst = soDig(ped && ped.inst_cep);
        if (cepInst.length === 8 && cepInst !== soDig(v('ne-tom-cep')) && est && est.ibgeLocal) return est.ibgeLocal;
        return tomIbge;
    }

    const MSG_SEM_SERVICO = 'Este pedido não tem mão de obra/instalação: não há NFS-e.';
    // Com "A empresa emite NF-e" ligada, a NFS-e leva so o servico (mao de obra - sua parte do desconto); desligada: null = total do pedido.
    function servicoDe(ped, emp) {
        if (typeof NotaPedidoCore === 'undefined' || !NotaPedidoCore.emiteNfe(emp)) return null;
        const d = NotaPedidoCore.dividir(ped, emp.produtos_fiscais);
        return Object.assign({}, d.servico, { erros: d.erros || [] });
    }

    function situacao(numero) {
        const ped = pedidoDe(est.pedidoId);
        const emp = getEmpresa();
        const servico = servicoDe(ped, emp);
        const fiscal = emp.fiscal || null;   // SALVO
        const cfgV = NfseConfigCore.validar(fiscal, { certificado: emp.certificado || null });
        const dps = NfseDpsCore.montarDps({
            pedido: ped, cliente: clienteDe(ped), empresa: emp, fiscal, agora: new Date(),
            tomadorIbge: v('ne-tom-ibge'), localIbge: localIbgeAtual(ped), tomador: tomadorDaTela(), discriminacao: v('ne-desc'),
            numero: numero != null ? numero : undefined, valor: servico ? servico.valor : undefined
        });
        const cfgSet = new Set(cfgV.faltando);
        let nota = dps.ok ? [] : dps.erros.filter(e => !cfgSet.has(e));
        if (servico && servico.valor === 0) nota = [MSG_SEM_SERVICO].concat(nota.filter(e => e !== 'O pedido não tem valor para emitir a nota.'));
        if (servico && servico.erros.length) nota = nota.concat(servico.erros.filter(e => !nota.includes(e)));   // os valores nao fecham: a NF-e tambem bloqueia
        return { ped, emp, fiscal, cfg: cfgV.faltando, nota, dps, servico };
    }

    // ---------- desenho ----------
    function resumoValores(s) {
        const total = s.servico ? s.servico.valor : Math.round((Number(s.ped.valor) || 0) * 100);
        const f = NfseConfigCore.aplicarMunicipio(s.fiscal, localIbgeAtual(s.ped) || (s.fiscal && s.fiscal.municipio_ibge));
        const r = NfseConfigCore.regras(f);
        const linhas = [];
        linhas.push([s.servico ? 'Serviço do pedido (valor da nota)' : 'Total do pedido (valor da nota)', NfseDpsCore.dinheiro(total)]);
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
        // DPS bloqueada antes do grupo (ex.: tomador incompleto) nao traz ibscbs: avalia pelo dia local so para mostrar a linha
        const hoje = (d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))(new Date());
        const ib = (s.dps && s.dps.ibscbs) || (typeof NfseIbscbsCore !== 'undefined' ? NfseIbscbsCore.avaliar({ fiscal: f, dCompet: hoje }) : null);
        if (ib) {
            const g = ib.grupo;
            linhas.push(['IBS/CBS', ib.vai && g
                ? 'CST ' + g.cst + ' · cClassTrib ' + g.cClassTrib + (g.cIndOp ? ' · cIndOp ' + g.cIndOp : '') + ' (configurado pelo contador; a Receita calcula os valores)'
                : (ib.obrigatorio ? 'obrigatório e ainda não configurado' : 'não informado (opcional neste caso)')]);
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
            + (s.cfg.length ? '<a class="btn btn-outline btn-sm" id="ne-pend-link" href="empresa.html#fiscal">Abrir Configurações fiscais</a>' : '')
            + (todas.some(x => /IBS\/CBS/.test(x.t)) ? '<div class="nf-dica" id="ne-pend-ibs">Os códigos do IBS/CBS são definidos pelo contador em <a href="empresa.html#fiscal-nfse" id="ne-pend-ibs-link">Configurar Empresa › Configuração Fiscal › Configurar NFS-e › IBS/CBS na nota</a>.</div>' : '');
        const avisos = (s.dps && s.dps.avisos) || [];
        const boxAv = document.getElementById('ne-avisos');
        if (boxAv) boxAv.innerHTML = avisos.length
            ? '<ul class="ne-pend" style="color:#e08a00">' + avisos.map(t => `<li>${esc(t)}</li>`).join('') + '</ul>'
              + '<div class="nf-dica">IBS/CBS: ajuste em <a href="empresa.html#fiscal-nfse" id="ne-avisos-link">Configurar Empresa › Configuração Fiscal › Configurar NFS-e › IBS/CBS na nota</a>, com o contador.</div>' : '';
        const sem = typeof _nfPode === 'function' && !_nfPode();
        const assinaturaPend = JSON.stringify([todas.map(x => x.t), sem]);
        if (est.pendSig !== assinaturaPend) {   // so quando muda: a tela se redesenha a cada tecla
            est.pendSig = assinaturaPend;
            dg('emissao_pendencias', { pedidoId: est.pedidoId, bloqueiaBotao: todas.length > 0 || sem, semPermissao: sem || undefined,
                configuracao: s.cfg, nota: s.nota });
        }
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
        const servico = servicoDe(ped, emp);
        dg('emissao_abrir', { pedidoId: ped.id, ambiente: f.ambiente, valor: servico ? servico.valor / 100 : ped.valor, apenasServico: servico ? true : undefined, tentativas: NfseEnvioCore.tentativas(ped).map(tentDg) });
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
                ${campo('ne-tom-nome', 'Nome', tom.nome)}${campo('ne-tom-doc', 'CPF/CNPJ', tom.doc, 'autocapitalize="characters" oninput="mascaraMaiuscula(this)"')}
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
            <div id="ne-avisos" role="status" aria-live="polite"></div>
            <pre class="ne-xml" id="ne-xml-pre" hidden></pre>
            <div id="ne-resultado" role="status" aria-live="polite"></div>
            <div class="nf-rodape">
                <button type="button" class="btn btn-outline" id="ne-ver-xml" onclick="NfseEmissao.alternarXml()">Ver XML da DPS</button>
                <button type="button" class="btn btn-outline" onclick="_nfFechar('${ID}')">Fechar</button>
                <button type="button" class="btn btn-success" id="ne-emitir" onclick="NfseEmissao.emitir()" disabled>Emitir NFS-e</button>
            </div>`, 820);
        document.getElementById('ne-desc').value = servico ? NotaPedidoCore.discriminacaoServico(ped, f, servico) : NfseDpsCore.discriminacao(ped, f);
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
    // semSuporte: mensagem passageira (ex.: "Consultando a Receita..."), sem o botao de detalhes.
    function caixa(tipo, titulo, linhas, extra, semSuporte) {
        const cor = { ok: 'var(--success, #2e7d32)', erro: '#F43927', aviso: '#e08a00' }[tipo] || '#e08a00';
        dg('emissao_mensagem', { pedidoId: est && est.pedidoId, nivel: tipo, titulo, linhas: (linhas || []).filter(Boolean), erros: undefined });
        const suporte = tipo !== 'ok' && !semSuporte && typeof NfseDiag !== 'undefined' && est
            ? `<div style="margin-top:10px"><button type="button" class="btn btn-outline btn-sm ne-suporte" onclick="NfseDiag.copiarDetalhes({ pedidoId: ${esc(JSON.stringify(est.pedidoId))} })">Copiar detalhes para o suporte</button></div>` : '';
        return `<div class="ne-res ne-res-${tipo}" style="border:1px solid ${cor};border-radius:8px;padding:10px 12px;margin-top:12px">
            <div style="font-weight:700;color:${cor}" id="ne-res-titulo">${esc(titulo)}</div>
            ${(linhas || []).map(l => `<div style="font-size:13px;margin-top:4px;overflow-wrap:anywhere">${esc(l)}</div>`).join('')}${extra || ''}${suporte}</div>`;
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
        if (ok) atualizarListaPedidos();
        return ok;
    }
    // O selo "NFS-e nº X / pendente" da lista de pedidos acompanha a emissao (a lista fica atras da janela).
    function atualizarListaPedidos() {
        try { if (typeof renderDashboard === 'function' && document.getElementById('filtro-status')) renderDashboard(); } catch (e) { /* so o selo fica velho */ }
    }
    function recarregarPedidos() { if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_ped'); }

    // ---------- o fluxo ----------
    async function emitir() {
        if (!est || est.enviando) return;
        atualizar();   // revalida no instante do clique
        const s = est.ultima;
        if (!s || !s.dps.ok || s.cfg.length || s.nota.length) { dg('emissao_clique', { pedidoId: est.pedidoId, bloqueado: true, motivo: 'pendências antes de emitir' }); return; }
        dg('emissao_clique', { pedidoId: est.pedidoId, bloqueado: false });
        est.enviando = true;
        document.getElementById('ne-emitir').disabled = true;
        try { await enviar(); }
        finally { if (est) { est.enviando = false; atualizar(); } }
    }

    const caminhoDe = fiscal => NfseConfigCore.normalizar(fiscal).caminho_testes;

    // Guarda a nota autorizada em db.notas_fiscais (sc_nf): uma por (ambiente, Id da DPS); repetir nao duplica.
    // Sem espaco no navegador o aviso aparece e a tentativa autorizada (com o XML) continua no pedido; o historico tenta de novo ao abrir.
    function registrarAutorizada(ped, t) {
        if (!ped || !t || t.status !== 'autorizada' || typeof _nfNotas !== 'function') return null;
        if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        const notas = _nfNotas();
        const ja = notas.find(x => x && x.tipo === 'nfse' && x.id_dps === t.id && x.ambiente === t.ambiente);
        if (ja) {
            if (!ja.xml && t.xml_nfse) { const antes = ja.xml; ja.xml = t.xml_nfse; if (!_nfGravar(() => { ja.xml = antes; })) return null; }
            return ja;
        }
        const reg = NfseRetornoCore.registroDaTentativa(ped, t, Date.now());
        reg.id = _nfNovoId();
        reg.eventos = [_nfEvento('emissao', 'NFS-e ' + (reg.numero ? 'nº ' + reg.numero + ' ' : '') + 'autorizada (emitida pelo SCTech, ' + (reg.ambiente === 'producao' ? 'Produção' : 'Testes') + ').')];
        notas.push(reg);
        if (!_nfGravar(() => { const i = notas.indexOf(reg); if (i >= 0) notas.splice(i, 1); })) return null;
        atualizarListaPedidos();
        return reg;
    }

    // Consulta a Receita sobre uma tentativa pendente. -> true (a nota existe) | false (nao existe) | null (nao deu para saber)
    async function consultarTentativa(t, fiscal, sha, pedidoId) {
        let r;
        pedidoId = pedidoId != null ? pedidoId : est.pedidoId;
        try { r = await NfseServidor.api('consultar-dps', { sha256: sha, ambiente: t.ambiente, caminhoTestes: caminhoDe(fiscal), idDps: t.id, pedido_id: pedidoId }, 60000); }
        catch (e) { t.mensagem = e.mensagem; return null; }
        if (r.json && r.json.erro === 'certificado_nao_carregado') { NfseServidor.esquecerLocal(); dg('consulta', { pedidoId, idDps: t.id, resultado: 'certificado_nao_carregado' }); return null; }
        if (!r.json || !r.json.ok) { dg('consulta', { pedidoId, idDps: t.id, resultado: 'falhou', erro: r.json && r.json.erro, mensagem: r.json && r.json.mensagem }); return null; }
        if (r.json.existe === null) { t.mensagem = r.json.mensagem || t.mensagem; dg('consulta', { pedidoId, idDps: t.id, resultado: 'inconclusiva', mensagem: r.json.mensagem }); return null; }
        // Relê o pedido do armazenamento (outra aba pode ter gravado durante a consulta) e aplica o resultado na tentativa de la:
        // gravar a lista velha da memoria apagaria o que a outra aba escreveu.
        recarregarPedidos();
        const fresca = NfseEnvioCore.tentativas(pedidoDe(pedidoId)).find(x => x.id === t.id);
        if (!fresca) { t.mensagem = MSG_PEDIDO_MUDOU; return null; }   // nunca cai no objeto velho: nada e gravado nem anexado
        const alvo = fresca;
        const res = NfseEnvioCore.aplicarConsulta(alvo, r.json, Date.now());
        dg('consulta', { pedidoId, idDps: t.id, existe: r.json.existe, mudou: res.mudou, conflito: res.conflito || undefined, tentativa: tentDg(alvo) });
        Object.assign(t, alvo);
        if (res.mudou) gravarPedido();
        if (res.mudou && alvo.status === 'autorizada') registrarAutorizada(pedidoDe(pedidoId), alvo);
        if (res.conflito) return 'conflito';
        return res.existe;
    }

    // "Verificar agora" do historico: so consulta a Receita (nunca reenvia). -> { tipo:'ok'|'aviso'|'erro', texto }
    async function verificarAgora(pedidoId, tid) {
        recarregarPedidos();
        const ped = pedidoDe(pedidoId);
        const t = NfseEnvioCore.tentativas(ped).find(x => x.id === tid);
        if (!t) return { tipo: 'erro', texto: 'Emissão não encontrada neste pedido.' };
        if (!['enviando', 'desconhecido', 'rejeitada'].includes(t.status)) return { tipo: 'aviso', texto: 'Esta emissão não está pendente.' };
        const fiscal = getEmpresa().fiscal || null;
        dg('verificar_agora', { pedidoId, tentativa: tentDg(t) });
        const cert = await NfseServidor.garantirCertificado();
        if (!cert.ok) return { tipo: cert.motivo === 'cancelado' ? 'aviso' : 'erro', texto: cert.mensagem + ' Nada foi consultado.' };
        const r = await consultarTentativa(t, fiscal, cert.sha256, pedidoId);
        if (r === 'conflito') return { tipo: 'erro', texto: t.mensagem };
        if (r === true) return { tipo: 'ok', texto: 'A Receita gerou a NFS-e nº ' + (t.numero_nfse || t.numero) + '. A nota foi anexada ao pedido.' };
        if (r === false) return { tipo: 'aviso', texto: (t.mensagem || 'A Receita não tem esta DPS.') + ' Use "Corrigir e tentar de novo": o mesmo número (' + t.numero + ') será usado.' };
        return { tipo: 'aviso', texto: (t.mensagem || 'Não foi possível confirmar na Receita se a nota foi gerada. Tente de novo em instantes.') + ' Nada foi reenviado.' };
    }

    // Reserva o numero e grava a tentativa (tudo sincrono: nada entre ler e gravar, para duas abas nao pegarem o mesmo numero).
    // ANTES de reservar, relê pedido e configuracao do storage e decide DE NOVO: se outra aba criou uma tentativa pendente/autorizada
    // enquanto esta esperava (ex.: janela da senha), aborta. -> { dps, tentativa } | { erro:[texto], outra?:true }
    const MSG_PEDIDO_MUDOU = 'O pedido mudou em outra janela. Atualize a tela.';
    const MSG_OUTRA_JANELA = 'Outra janela já está emitindo/emitiu a nota deste pedido. Atualize a tela.';
    const MSG_CONSULTAR_ANTES = 'Há uma emissão deste pedido que ainda precisa ser conferida na Receita. Clique em Emitir NFS-e de novo: ela é consultada antes de qualquer envio.';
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
        // Reserva numero NOVO so se a releitura do pedido manda 'novo' / 'reusar' (ou 'ja_autorizada' ja confirmada): consultar, aguardar e
        // conflito nunca sao "iguais" — alguma tentativa ainda precisa ser conferida antes de gastar um numero.
        if (['consultar', 'aguardar', 'conflito'].includes(fresca.acao)) return { erro: [fresca.acao === 'consultar' ? MSG_CONSULTAR_ANTES : MSG_OUTRA_JANELA], outra: true };
        const igual = ['novo', 'reusar'].includes(fresca.acao) && fresca.acao === decisao.acao && (fresca.acao !== 'reusar' || (decisao.tentativa && fresca.tentativa.id === decisao.tentativa.id));
        const confirmada = fresca.acao === 'ja_autorizada' && decisao.acao === 'novo' && decisao.confirmada && fresca.tentativa.id === decisao.confirmada;
        if (!igual && !confirmada) return { erro: [MSG_OUTRA_JANELA], outra: true };
        const reusar = decisao.acao === 'reusar' && decisao.tentativa;
        // numero novo: pula qualquer numero cujo Id (serie + ambiente) ja exista em QUALQUER pedido ou nota guardada (contador voltado por backup, etc.)
        if (!reusar && typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        const numero = reusar ? decisao.tentativa.numero : NfseEnvioCore.proximoLivre(fiscal.dps.proximo_numero, fiscal.dps.serie, fiscal.ambiente, NfseEnvioCore.idsUsados(db.pedidos, db.notas_fiscais));
        const dps = situacao(numero).dps;
        if (!dps.ok) return { erro: dps.erros };
        const antes = JSON.stringify(ped.nfse_tentativas === undefined ? null : ped.nfse_tentativas);
        const desfazer = () => {
            const v = JSON.parse(antes);
            if (v === null) delete ped.nfse_tentativas; else ped.nfse_tentativas = v;
            if (!reusar) { try { localStorage.setItem('sc_empresa', empTexto || '{}'); } catch (e) { /* melhor esforco */ } }
        };
        const tomDoc = CnpjCore.normalizar((/<toma>\s*<(?:CPF|CNPJ)>([0-9A-Za-z]+)</.exec(dps.xml) || [])[1] || '');
        const vServ = (/<vServ>\s*([\d.]+)\s*<\/vServ>/.exec(dps.xml) || [])[1] || '';
        const t = NfseEnvioCore.iniciar(ped, { id: dps.id, numero: dps.numero, serie: dps.serie, ambiente: dps.ambiente, tomador_doc: tomDoc, v_serv: vServ }, Date.now());
        if (!t) return { erro: ['Esta emissão já está concluída ou bloqueada neste pedido. Atualize a tela. Nada foi enviado.'], outra: true };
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
        dg('certificado_navegador', { pedidoId: est.pedidoId, ok: cert.ok, motivo: cert.motivo, mensagem: cert.ok ? undefined : cert.mensagem, titular: cert.titular });
        if (!cert.ok) {
            mostrar(caixa(cert.motivo === 'cancelado' ? 'aviso' : 'erro', cert.motivo === 'cancelado' ? 'Emissão não iniciada' : 'Não foi possível usar o certificado', [cert.mensagem, 'Nada foi enviado.']));
            return { ok: false, motivo: cert.motivo };
        }

        // 2) o que ja existe neste pedido manda: aguardar, consultar, reusar o numero ou pedir confirmacao
        const decidir = () => NfseEnvioCore.decidir(pedidoDe(est.pedidoId), { serie: f.dps.serie, ambiente: f.ambiente, agora: Date.now() });
        // Repete decidir() depois de cada consulta: cada tentativa pendente e consultada UMA vez por clique; so segue para reservar
        // com 'novo' / 'reusar' / 'ja_autorizada' (esta ainda pede confirmacao). Qualquer outra coisa aborta com a mensagem certa.
        let decisao = null;
        const consultadas = new Set();
        for (;;) {
            decisao = decidir();
            dg('decisao', { pedidoId: est.pedidoId, acao: decisao.acao, motivo: motivoDg(decisao.acao), tentativa: tentDg(decisao.tentativa) });
            if (decisao.acao === 'conflito') { mostrarTentativa(decisao.tentativa); return { ok: false, motivo: 'conflito' }; }
            if (decisao.acao === 'aguardar') {
                mostrar(caixa('aviso', 'Já existe uma emissão em andamento neste pedido', ['Pode ser outra janela do SCTech enviando agora. Aguarde um instante e clique em Emitir NFS-e de novo: nada foi enviado.']));
                return { ok: false, motivo: 'em_andamento' };
            }
            if (decisao.acao !== 'consultar') break;
            const t = decisao.tentativa;
            if (consultadas.has(t.id)) {
                mostrar(caixa('aviso', 'Ainda há uma emissão a conferir na Receita', [t.mensagem || 'Tente de novo em instantes.', 'Por segurança nada foi reenviado.']));
                return { ok: false, motivo: 'consulta_incerta' };
            }
            consultadas.add(t.id);
            mostrar(caixa('aviso', 'Consultando a Receita…', ['Há uma emissão deste pedido sem resposta. Antes de enviar de novo, o SCTech confere se a Receita já gerou a nota.'], '', true));
            const existe = await consultarTentativa(t, fiscal, cert.sha256);
            if (existe === null) {
                mostrar(caixa('aviso', 'Não foi possível confirmar na Receita se a nota foi gerada', [t.mensagem || 'Tente de novo em instantes.', 'Por segurança nada foi reenviado.']));
                return { ok: false, motivo: 'consulta_incerta' };
            }
            if (existe === 'conflito') { mostrarTentativa(t); return { ok: false, motivo: 'conflito' }; }
            if (existe) { mostrarTentativa(t); return { ok: true, resultado: 'autorizada', recuperada: true }; }
        }
        if (decisao.acao !== 'novo' && decisao.acao !== 'reusar' && decisao.acao !== 'ja_autorizada') {
            mostrar(caixa('aviso', 'Não foi possível preparar a nota', ['Situação inesperada das emissões deste pedido. Atualize a tela. Nada foi enviado.']));
            return { ok: false, motivo: 'preparo' };
        }
        if (decisao.acao === 'ja_autorizada') {
            const n = decisao.tentativa.numero_nfse || decisao.tentativa.numero;
            const ok = typeof showConfirm === 'function' ? await showConfirm('Este pedido já tem a NFS-e nº ' + n + '. Emitir outra mesmo assim?', '⚠️', 'Emitir outra', 'Cancelar') : false;
            if (!ok) { mostrarTentativa(decisao.tentativa); return { ok: false, motivo: 'ja_autorizada' }; }
            decisao = { acao: 'novo', confirmada: decisao.tentativa.id };
        }

        // 3) reserva o numero e grava a tentativa; 4) envia. A 2a volta so acontece se o servidor lembrar de um envio sem resposta que esta pagina nao conhecia.
        for (let volta = 0; volta < 2; volta++) {
            recarregarPedidos();
            const r = await reservarComTrava(pedidoDe(est.pedidoId), decisao);
            dg('reserva', { pedidoId: est.pedidoId, ok: !r.erro, erro: r.erro, outraJanela: r.outra, idDps: r.dps && r.dps.id, numero: r.dps && r.dps.numero, tentativa: tentDg(r.tentativa) });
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
            dg('emissao_desfecho', { pedidoId: est.pedidoId, statusHttpLocal: resp && resp.status, semResposta: resp && resp.semResposta || undefined, tentativa: tentDg(t) });
            gravarPedido();
            if (t.status === 'autorizada') registrarAutorizada(pedidoDe(est.pedidoId), t);
            if (volta === 0 && resp.json && resp.json.erro === 'consulta_pendente') {
                const existe = await consultarTentativa(t, fiscal, cert.sha256);
                if (existe === false) { decisao = { acao: 'reusar', tentativa: t }; continue; }
                if (existe === 'conflito') { mostrarTentativa(t); return { ok: false, motivo: 'conflito' }; }
                if (existe) { mostrarTentativa(t); return { ok: true, resultado: 'autorizada', recuperada: true }; }
            }
            if (volta === 0 && t.status === 'descartada') { decisao = { acao: 'novo', confirmada: decisao.confirmada }; continue; }   // numero ja usado por outro pedido: reserva outro, uma vez
            mostrarTentativa(t);
            return { ok: t.status === 'autorizada', resultado: t.status, tentativa: t };
        }
        return { ok: false };
    }

    // Antes de "Resolver manualmente": tenta consultar a Receita. -> { r:'existe', numero } (nota achada e que confere: foi anexada)
    // | { r:'nao_existe' } | { r:'conflito' } | { r:'impossivel' } (sem senha/servidor/resposta ou cedo demais: o administrador decide com o texto do risco)
    async function consultarParaResolver(pedidoId, tid) {
        try {
            recarregarPedidos();
            const t = NfseEnvioCore.tentativas(pedidoDe(pedidoId)).find(x => x.id === tid);
            if (!t) return { r: 'impossivel' };
            const cert = await NfseServidor.garantirCertificado();
            if (!cert.ok) return { r: 'impossivel' };
            const r = await consultarTentativa(t, getEmpresa().fiscal || null, cert.sha256, pedidoId);
            if (r === true) return { r: 'existe', numero: t.numero_nfse || t.numero };
            if (r === 'conflito') return { r: 'conflito' };
            if (r === null && t.mensagem === MSG_PEDIDO_MUDOU) return { r: 'mudou' };
            // conflito esta isento da espera de 5 min no passo do resolver (podeResolver ja o libera): "ainda nao respondeu" vira consulta impossivel
            if (r === null && t.mensagem === NfseEnvioCore.MSG_AINDA_NAO && t.status !== 'conflito') return { r: 'cedo' };
            return { r: r === false ? 'nao_existe' : 'impossivel' };
        } catch (e) { return { r: 'impossivel' }; }
    }

    return { abrir, emitir, enviar, alternarXml, ibgeDoCep, registrarAutorizada, verificarAgora, consultarParaResolver, pedidoDe, recarregarPedidos, gravarPedido };
})();

// ---------- Historico de NFS-e do pedido (Acoes > Notas fiscais) ----------
// Mostra as notas emitidas pelo SCTech (db.notas_fiscais, tipo 'nfse') e as emissoes que ainda nao viraram nota (ped.nfse_tentativas:
// pendente, rejeitada, nao enviada, conflito, resolvida manualmente). Por linha: Ver (DANFSe), Baixar XML, Detalhes, Verificar agora,
// Corrigir e tentar de novo. "Emitir NFS-e" abre a tela de emissao. Notas anexadas a mao (antigas) continuam em abrirNotasDoPedido.
const NfseHistorico = (() => {
    const ID = 'nfse-hist', ID_DET = 'nfse-det', ID_RES = 'nfse-resolver';
    const dg = (tipo, d) => { try { if (typeof NfseDiag !== 'undefined') NfseDiag.registrar(tipo, d); } catch (e) { /* diagnostico nunca atrapalha */ } };
    let pedidoId = null;
    let verificando = false;
    const esc = s => (typeof _nfEsc === 'function' ? _nfEsc(s) : escapeHtml(String(s == null ? '' : s)));
    const ROT = {
        autorizada: ['Autorizada', 'fin-badge-green'], pendente: ['Pendente', 'fin-badge-blue'], rejeitada: ['Rejeitada', 'fin-badge-red'],
        nao_enviada: ['Não enviada', 'fin-badge-gray'], conflito: ['Conflito', 'fin-badge-red'], resolvida_manual: ['Resolvida manualmente', 'fin-badge-gray']
    };
    const statusDe = t => (t.status === 'enviando' || t.status === 'desconhecido') ? 'pendente' : t.status;
    const ambRot = a => a === 'producao' ? 'Produção' : 'Testes';
    const pedidoDe = id => NfseEmissao.pedidoDe(id);
    const ehNota = n => n && n.tipo === 'nfse' && NfseRetornoCore.ehNfseDoSistema(n);
    let ultimoAviso = null;   // { tipo, texto } do ultimo "Verificar agora"

    // Atualiza do armazenamento e leva para sc_nf as tentativas autorizadas que ainda nao viraram nota (ex.: faltou espaco antes).
    function conciliar(ped) {
        NfseEmissao.recarregarPedidos();
        if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        NfseEnvioCore.tentativas(ped).forEach(t => { if (t.status === 'autorizada') NfseEmissao.registrarAutorizada(ped, t); });
        if (typeof NfeEnvio !== 'undefined') NfeEnvio.conciliar(ped);   // NF-e autorizada que ainda nao virou nota
    }

    function linhas(ped) {
        const out = [];
        _nfNotas().filter(n => ehNota(n) && String(n.pedido_id) === String(ped.id)).forEach(n => out.push({ ref: 'n:' + n.id, quando: n.criado_em || n.data_emissao || '', nota: n }));
        NfseEnvioCore.tentativas(ped).forEach(t => {
            if (t.status === 'descartada') return;   // nada saiu: so um numero que nao foi usado
            if (t.status === 'autorizada' && out.some(l => l.nota && l.nota.id_dps === t.id && l.nota.ambiente === t.ambiente)) return;
            out.push({ ref: 't:' + t.id, quando: t.atualizada_em || t.criada_em || '', tent: t });
        });
        return out.sort((a, b) => String(b.quando).localeCompare(String(a.quando)));
    }

    function xmlDe(ref, ped) {
        if (ref.startsWith('n:')) { const n = _nfPorId(ref.slice(2)); return n ? _nfXmlTexto(n) : ''; }
        const t = NfseEnvioCore.tentativas(ped).find(x => x.id === ref.slice(2));
        return t && t.xml_nfse ? t.xml_nfse : '';
    }

    function renderLinha(l, pode, ped) {
        const n = l.nota, t = l.tent;
        const st = n ? 'autorizada' : statusDe(t);
        const [rot, cls] = ROT[st] || [st, 'fin-badge-gray'];
        const numero = n ? (n.numero ? 'NFS-e nº ' + n.numero : 'NFS-e') : (t.numero_nfse ? 'NFS-e nº ' + t.numero_nfse : 'DPS nº ' + t.numero);
        const amb = n ? n.ambiente : t.ambiente;
        const valor = n ? n.valor : Number(t.v_serv) || 0;
        const quando = n ? (n.criado_em ? _nfDataHora(n.criado_em) : _nfDataBr(n.data_emissao)) : _nfDataHora(t.atualizada_em || t.criada_em);
        const r = JSON.stringify(l.ref);
        const bt = (cl, txt, fn, extra) => `<button type="button" class="btn btn-outline btn-sm ${cl}" onclick="${esc(fn)}"${extra || ''}>${txt}</button>`;
        const temXml = !!xmlDe(l.ref, ped);
        const acoes = [];
        if (st === 'autorizada' && temXml) { acoes.push(bt('nh-ver', 'Ver', `NfseHistorico.ver(${r})`)); acoes.push(bt('nh-xml', 'Baixar XML', `NfseHistorico.baixarXml(${r})`)); }
        if ((st === 'pendente' || (st === 'rejeitada' && NfseEnvioCore.jaIncerta(t))) && pode) acoes.push(bt('nh-verificar', 'Verificar agora', `NfseHistorico.verificar(${JSON.stringify(t.id)})`));
        if ((st === 'rejeitada' || st === 'nao_enviada') && pode) acoes.push(`<button type="button" class="btn btn-success btn-sm nh-corrigir" onclick="NfseHistorico.emitir()">Corrigir e tentar de novo</button>`);
        acoes.push(bt('nh-detalhes', 'Detalhes', `NfseHistorico.detalhes(${r})`));
        if (t && !n && ['rejeitada', 'conflito', 'nao_enviada', 'pendente'].includes(st) && typeof NfseDiag !== 'undefined') acoes.push(bt('nh-suporte', 'Copiar detalhes para o suporte', `NfseDiag.copiarDetalhes({ pedidoId: ${JSON.stringify(pedidoId)} })`));
        const msg = t && (st === 'rejeitada' || st === 'conflito' || st === 'nao_enviada' || st === 'pendente') && t.mensagem
            ? `<div class="nh-msg" style="font-size:13px;margin-top:6px;overflow-wrap:anywhere">${esc(t.mensagem)}</div>` : '';
        const erros = t && st === 'rejeitada' && (t.erros || []).length
            ? `<ul class="nh-erros ne-pend" style="margin-top:6px">${t.erros.map(e => `<li><strong>${esc(e.codigo || 'Erro')}</strong> — ${esc(e.descricao || '')}${e.complemento ? ' (' + esc(e.complemento) + ')' : ''}</li>`).join('')}</ul>` : '';
        return `<div class="nf-linha nh-linha" data-nh="${esc(l.ref)}" data-status="${esc(st)}">
            <div class="nf-linha-topo">
                <span class="nf-num nh-num">${esc(numero)}</span>
                <span class="nf-data nh-data">${esc(quando)}</span>
                <span class="nh-amb">${esc(ambRot(amb))}</span>
                <span class="nf-valor nh-valor">R$ ${_nfBrl(valor)}</span>
                <span class="fin-badge ${cls} nf-selo nh-selo">${esc(rot)}</span>
            </div>${msg}${erros}
            <div class="nf-acoes">${acoes.join('')}</div>
        </div>`;
    }

    function desenhar() {
        const o = document.getElementById(ID);
        if (!o || pedidoId == null) return;
        const ped = pedidoDe(pedidoId);
        if (!ped) return;
        const pode = typeof _nfPode === 'function' && _nfPode();
        const ls = linhas(ped);
        const ehNfe = n => typeof NfeEnvio !== 'undefined' && NfeEnvio.ehNota(n);   // as NF-e do sistema tem bloco proprio abaixo
        const outras = _nfNotas().filter(n => !ehNota(n) && !ehNfe(n) && String(n.pedido_id) === String(ped.id)).length;
        const aviso = ultimoAviso ? `<div class="nh-aviso" id="nh-aviso" role="status" style="border:1px solid ${ultimoAviso.tipo === 'ok' ? 'var(--success, #2e7d32)' : ultimoAviso.tipo === 'erro' ? '#F43927' : '#e08a00'};border-radius:8px;padding:8px 12px;margin-bottom:10px;font-size:13px">${esc(ultimoAviso.texto)}</div>` : '';
        o.querySelector('.modal-body').innerHTML = `
            <div class="nf-topo">
                <span class="nf-resumo">${esc(ped.clienteNome || '')} · R$ ${_nfBrl(ped.valor)}</span>
                ${pode ? (typeof NotaPedidoCore !== 'undefined' && NotaPedidoCore.emiteNfe(getEmpresa()) ? '<button type="button" class="btn btn-success" id="nh-emitir-nota" onclick="NfseHistorico.emitirNota()">Emitir nota fiscal</button>' : '<button type="button" class="btn btn-success" id="nh-emitir" onclick="NfseHistorico.emitir()">Emitir NFS-e</button>') : ''}
            </div>${aviso}
            <div class="nf-lista" id="nh-lista">${ls.length ? ls.map(l => renderLinha(l, pode, ped)).join('') : '<p class="nf-vazio" id="nh-vazio">Nenhuma NFS-e emitida neste pedido.</p>'}</div>
            ${typeof NfeEnvio !== 'undefined' ? NfeEnvio.bloco(ped, pode) : ''}
            ${outras ? `<p style="margin-top:12px"><button type="button" class="btn btn-outline btn-sm" id="nh-outras" onclick="abrirNotasDoPedido(${esc(JSON.stringify(ped.id))}, 'pedido')">Outras notas registradas neste pedido (${outras})</button></p>` : ''}`;
    }

    function abrir(id) {
        if (typeof _nfPodeVer === 'function' && !_nfPodeVer()) return;
        const ped = pedidoDe(id);
        if (!ped) return;
        pedidoId = ped.id;
        ultimoAviso = null;
        if (typeof NfeEnvio !== 'undefined') NfeEnvio.limparAviso();
        dg('historico_abrir', { pedidoId: ped.id });
        _nfJanela(ID, `Notas fiscais — Pedido #${esc(formatPedidoId(ped.id))}`, '', 820);
        conciliar(ped);
        desenhar();
    }
    function atualizar() { if (document.getElementById(ID)) { const ped = pedidoDe(pedidoId); if (ped) conciliar(ped); desenhar(); } }
    function emitir() {
        if (typeof _nfPode === 'function' && !_nfPode()) return;
        const id = pedidoId;
        _nfFechar(ID);
        NfseEmissao.abrir(id);
    }
    function emitirNota() {
        if (typeof _nfPode === 'function' && !_nfPode()) return;
        const id = pedidoId;
        _nfFechar(ID);
        if (typeof NotaPedido !== 'undefined') NotaPedido.abrir(id);
    }

    // ---------- Ver (DANFSe) e Baixar XML ----------
    let _qrPromessa = null;
    function carregarQr() {
        if (typeof qrcode === 'function') return Promise.resolve(true);
        if (!_qrPromessa) {
            _qrPromessa = new Promise(ok => {
                const s = document.createElement('script');
                s.src = 'js/vendor/qrcode-generator.js?v=20261266a';
                s.onload = () => ok(typeof qrcode === 'function');
                s.onerror = () => { if (s.parentNode) s.parentNode.removeChild(s); ok(false); };
                document.head.appendChild(s);
            }).then(v => { if (!v) _qrPromessa = null; return v; });
        }
        return _qrPromessa;
    }
    async function ver(ref) {
        const ped = pedidoDe(pedidoId);
        const xml = xmlDe(ref, ped);
        if (!xml) { toast('Esta nota não tem XML guardado.', 'warning'); return; }
        await carregarQr();   // sem a biblioteca o DANFSe sai igual, com a URL de consulta por extenso no lugar do QR
        const html = NfseRetornoCore.danfseHtml(xml, getEmpresa(), {});
        if (!html) { toast('Não foi possível ler o XML desta nota.', 'warning'); return; }
        const d = NfseRetornoCore.lerNfse(xml);
        abrirDocModal(html, 'DANFSe — NFS-e nº ' + (d && d.numero || ''));
        // sem :has() no CSS o documento ficaria atras das janelas de notas: sobe o z-index na mao (fecharDocModal limpa)
        const ov = document.getElementById('doc-modal-overlay');
        if (ov && document.querySelector('.nf-overlay')) ov.style.zIndex = '9999';
    }
    function baixarXml(ref) {
        const ped = pedidoDe(pedidoId);
        if (ref.startsWith('n:')) { baixarXmlNota(ref.slice(2)); return; }
        const xml = xmlDe(ref, ped);
        if (!xml) { toast('Esta nota não tem XML guardado.', 'warning'); return; }
        const t = NfseEnvioCore.tentativas(ped).find(x => x.id === ref.slice(2));
        const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml' }));
        const a = document.createElement('a');
        a.href = url; a.download = 'nfse-' + String((t && (t.numero_nfse || t.numero)) || 'nota') + '.xml';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ---------- Verificar agora (so consulta; nunca reenvia) ----------
    async function verificar(tid) {
        if (verificando) return;
        verificando = true;
        const bts = document.querySelectorAll('#' + ID + ' .nh-verificar');
        bts.forEach(b => { b.disabled = true; });
        try { ultimoAviso = await NfseEmissao.verificarAgora(pedidoId, tid); }
        catch (e) { ultimoAviso = { tipo: 'erro', texto: 'Não foi possível consultar a Receita agora.' }; }
        finally { verificando = false; }
        atualizar();
    }

    // ---------- Detalhes ----------
    function detalhes(ref) {
        const ped = pedidoDe(pedidoId);
        const n = ref.startsWith('n:') ? _nfPorId(ref.slice(2)) : null;
        const t = n ? NfseEnvioCore.tentativas(ped).find(x => x.id === n.id_dps) : NfseEnvioCore.tentativas(ped).find(x => x.id === ref.slice(2));
        const kv = (k, v) => v === '' || v == null ? '' : `<div class="ne-linha"><span class="ne-k">${esc(k)}</span><span class="ne-v" style="overflow-wrap:anywhere">${esc(v)}</span></div>`;
        const st = n ? 'autorizada' : statusDe(t || {});
        const hist = (t && t.historico && t.historico.length ? t.historico : (n && n.tentativas) || []).map(h => ({ em: h.em, status: h.status || h.resultado, mensagem: h.mensagem || '' }));
        const erros = t && (t.erros || []).length ? `<h4 class="nf-sub">Motivos da Receita</h4><ul class="ne-pend nd-erros">${t.erros.map(e => `<li><strong>${esc(e.codigo || 'Erro')}</strong> — ${esc(e.descricao || '')}${e.complemento ? ' (' + esc(e.complemento) + ')' : ''}</li>`).join('')}</ul>` : '';
        const nomeSt = k => (ROT[k === 'enviando' || k === 'desconhecido' ? 'pendente' : k] || [k])[0];
        const res = t && t.resolucao ? `<h4 class="nf-sub">Resolução manual</h4>${kv('Motivo', t.resolucao.motivo)}${kv('Por', t.resolucao.por)}${kv('Em', _nfDataHora(t.resolucao.em))}` : '';
        const podeResolver = !!t && (t.status === 'conflito' || ((t.status === 'enviando' || t.status === 'desconhecido') && !t.xml_nfse)) && typeof ehAdministrador === 'function' && ehAdministrador();
        const corpo = `
            ${kv('Situação', (ROT[st] || [st])[0])}${kv('Ambiente', ambRot(n ? n.ambiente : t && t.ambiente))}
            ${kv('Número da NFS-e', n ? n.numero : t && t.numero_nfse)}${kv('Chave de acesso', n ? n.chave : t && t.chave)}
            ${kv('DPS (série / número)', t ? t.serie + ' / ' + t.numero : n ? n.serie + ' / ' + n.numero_dps : '')}${kv('Id da DPS', n ? n.id_dps : t && t.id)}
            ${kv('Valor', 'R$ ' + _nfBrl(n ? n.valor : Number(t && t.v_serv) || 0))}${t ? kv('Envios', String(t.envios || 0)) : ''}
            ${t && t.mensagem ? kv('Mensagem', t.mensagem) : ''}${erros}${res}
            <h4 class="nf-sub">Tentativas</h4>
            ${hist.length ? '<div class="nd-hist">' + hist.map(h => `<div class="nf-evento"><div class="nf-evento-topo"><strong>${esc(_nfDataHora(h.em))}</strong> <span class="nd-st">${esc(nomeSt(h.status))}</span></div>${h.mensagem ? `<div class="nf-evento-txt">${esc(h.mensagem)}</div>` : ''}</div>`).join('') + '</div>' : '<p class="nf-vazio">Sem tentativas registradas.</p>'}
            ${podeResolver ? `<div class="nf-rodape"><button type="button" class="btn btn-outline" id="nd-resolver" onclick="NfseHistorico.resolver(${esc(JSON.stringify(t.id))})">Resolver manualmente</button></div>` : ''}`;
        _nfJanela(ID_DET, 'Detalhes da NFS-e' + (n && n.numero ? ' nº ' + esc(n.numero) : (t ? ' — DPS nº ' + esc(t.numero) : '')), corpo, 620);
    }

    // ---------- Resolver manualmente (so Administrador) ----------
    function resolver(tid) {
        if (typeof ehAdministrador === 'function' && !ehAdministrador()) { showAlert('Só o Administrador pode resolver uma emissão manualmente.', '🚫'); return; }
        _nfJanela(ID_RES, 'Resolver manualmente', `
            <div class="nf-erro" style="display:block;margin-bottom:10px">Atenção: ao resolver manualmente, o SCTech <strong>deixa de acompanhar</strong> esta emissão e libera emitir de novo com outro número.
            Se a Receita já tiver gerado esta nota, <strong>a nota poderá ficar duplicada</strong> (duas notas para o mesmo pedido). Só faça isto depois de conferir no Consulta Pública (nfse.gov.br) ou com seu contador.</div>
            <div class="form-group"><label for="nr-motivo">Motivo (obrigatório)</label><textarea id="nr-motivo" rows="3" placeholder="Ex.: conferi no Consulta Pública: a nota não existe."></textarea></div>
            <div class="nf-erro" id="nr-msg" hidden></div>
            <div class="nf-rodape">
                <button type="button" class="btn btn-outline" onclick="_nfFechar('${ID_RES}')">Cancelar</button>
                <button type="button" class="btn btn-danger" id="nr-ok" onclick="NfseHistorico.confirmarResolver(${esc(JSON.stringify(tid))})">Resolver manualmente</button>
            </div>`, 520);
    }
    async function confirmarResolver(tid) {
        if (typeof ehAdministrador === 'function' && !ehAdministrador()) return;
        const motivo = (document.getElementById('nr-motivo') || {}).value || '';
        const msg = document.getElementById('nr-msg');
        const erro = t => { if (msg) { msg.textContent = t; msg.hidden = false; } };
        if (motivo.trim().length < 5) { erro('Informe o motivo (pelo menos 5 caracteres).'); return; }
        // 0) pendente com menos de 5 min desde o ultimo envio: nem chega a consultar nem ao texto do risco
        NfseEmissao.recarregarPedidos();
        const t0 = NfseEnvioCore.tentativas(pedidoDe(pedidoId)).find(x => x.id === tid);
        if (!t0) { erro('O pedido mudou em outra janela. Atualize a tela.'); return; }
        const pode = NfseEnvioCore.podeResolver(t0, Date.now());
        if (!pode.ok) { erro(pode.erro); return; }
        // 1) primeiro tenta consultar a Receita: se a nota existe e confere, ela e anexada e nao ha o que resolver
        const bt = document.getElementById('nr-ok');
        if (bt) bt.disabled = true;
        erro('Consultando a Receita…');
        const c = await NfseEmissao.consultarParaResolver(pedidoId, tid);
        dg('resolver_manual', { pedidoId, idDps: tid, etapa: 'consulta_antes', resultado: c.r, numero: c.numero });
        if (bt) bt.disabled = false;
        if (msg) msg.hidden = true;
        if (c.r === 'existe' || c.r === 'nao_existe') {   // a consulta ja resolveu: nota anexada, ou a Receita confirmou que nao gerou (emissao liberada)
            _nfFechar(ID_RES); _nfFechar(ID_DET);
            ultimoAviso = c.r === 'existe'
                ? { tipo: 'ok', texto: 'A Receita já tem esta NFS-e (nº ' + c.numero + '): ela foi anexada ao pedido. Não é preciso resolver manualmente.' }
                : { tipo: 'aviso', texto: 'A Receita confirmou que não tem esta DPS: a nota não foi gerada. Não é preciso resolver manualmente; use "Corrigir e tentar de novo" (o mesmo número será usado).' };
            atualizar();
            return;
        }
        if (c.r === 'mudou') { erro('O pedido mudou em outra janela. Atualize a tela.'); return; }
        if (c.r === 'cedo') { erro(NfseEnvioCore.MSG_AGUARDE_5); return; }
        // 2) sem como consultar (ou a Receita nao confirma): so com o texto explicito do risco
        const aviso = c.r === 'impossivel' ? 'Não foi possível consultar a Receita agora, então não dá para saber se a nota existe. ' : 'A nota que a Receita tem para este número não confere com o pedido. ';
        if (!await showConfirm(aviso + 'Resolver esta emissão manualmente? Ela deixa de ser acompanhada e a nota pode ficar duplicada se a Receita já a gerou.', '⚠️', 'Resolver', 'Cancelar')) return;
        NfseEmissao.recarregarPedidos();
        const ped = pedidoDe(pedidoId);
        const t = NfseEnvioCore.tentativas(ped).find(x => x.id === tid);
        if (!t) { erro('Emissão não encontrada.'); return; }
        const copia = JSON.stringify(t);
        const r = NfseEnvioCore.resolverManual(t, { motivo, por: typeof _nfQuem === 'function' ? _nfQuem() : '', por_id: typeof _nfQuemId === 'function' ? _nfQuemId() : null }, Date.now());
        if (!r.ok) { erro(r.erro); return; }
        // registro de auditoria no pedido (aparece em Ver timeline); a tentativa guarda motivo/quem/quando, o historico dela e cortado em 20 itens
        const antesLog = ped.nfse_log;
        ped.nfse_log = (Array.isArray(ped.nfse_log) ? ped.nfse_log : []).concat([{ em: t.resolucao.em, por: t.resolucao.por, por_id: t.resolucao.por_id, id_dps: t.id,
            texto: 'NFS-e: DPS nº ' + t.numero + ' (' + (t.ambiente === 'producao' ? 'Produção' : 'Testes') + ') resolvida manualmente — ' + t.resolucao.motivo }]);
        if (!NfseEmissao.gravarPedido()) { if (antesLog === undefined) delete ped.nfse_log; else ped.nfse_log = antesLog; Object.keys(t).forEach(k => delete t[k]); Object.assign(t, JSON.parse(copia)); erro('Não foi possível guardar no navegador.'); return; }
        dg('resolver_manual', { pedidoId, idDps: tid, etapa: 'resolvida', motivo: t.resolucao.motivo, por: t.resolucao.por });
        _nfFechar(ID_RES); _nfFechar(ID_DET);
        ultimoAviso = { tipo: 'aviso', texto: 'Emissão resolvida manualmente. Já é possível emitir de novo (será usado um número novo).' };
        atualizar();
    }

    return { abrir, atualizar, emitir, emitirNota, ver, baixarXml, verificar, detalhes, resolver, confirmarResolver };
})();

function abrirNfseDoPedido(pedidoId) { NfseHistorico.abrir(pedidoId); }
