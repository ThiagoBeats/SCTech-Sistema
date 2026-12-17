'use strict';
// Conferencia "Emitir nota fiscal — Pedido #N": divide o pedido em NF-e (pecas + acessorios) e NFS-e (mao de obra).
// "Enviar NF-e à SEFAZ" envia em HOMOLOGACAO (NfeXmlCore monta, NfeEnvio envia pelo servidor local, sem duplicidade). Calculos: NotaPedidoCore.
const NotaPedido = (() => {
    const ID = 'nota-pedido';
    const esc = s => (typeof _nfEsc === 'function' ? _nfEsc(s) : escapeHtml(String(s == null ? '' : s)));
    const soDig = s => String(s == null ? '' : s).replace(/\D/g, '');
    const v = id => { const e = document.getElementById(id); return e ? e.value : ''; };
    const brl = c => (c < 0 ? '-R$ ' : 'R$ ') + (Math.abs(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const MSG_SEM_PRODUTO = 'Este pedido não tem produtos: não há NF-e.';
    const MSG_SEM_SERVICO = 'Este pedido não tem mão de obra/instalação: não há NFS-e.';
    const MSG_PRODUCAO = 'A emissão em produção é liberada depois do teste em homologação.';
    const CAMPOS = ['nome', 'doc', 'ie', 'cep', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'ibge'];
    let est = null;

    const pedidoDe = id => (db.pedidos || []).find(p => p.id == id);
    const clienteDe = ped => (db.clientes || []).find(c => c.id == (ped && ped.clienteId));

    function destinatarioDaTela() {
        const d = {};
        CAMPOS.forEach(k => { d[k] = v('np-d-' + k); });
        return d;
    }
    function campo(k, rot, val, extra) {
        return `<div class="form-group"><label for="np-d-${k}">${rot}</label><input type="text" id="np-d-${k}" value="${esc(val)}" ${extra || ''}></div>`;
    }
    function montar() {
        const ped = pedidoDe(est.pedidoId);
        return NotaPedidoCore.montar({ pedido: ped, empresa: getEmpresa(), destinatario: destinatarioDaTela() });
    }
    const pagamentoDaTela = () => ({ tPag: v('np-tpag'), indPag: v('np-indpag') || '0', xPag: v('np-xpag') });
    const freteDaTela = () => ({ modFrete: v('np-modfrete') || '9' });
    const opcoes = (lista, atual, vazio) => (vazio ? '<option value="">' + esc(vazio) + '</option>' : '')
        + lista.map(o => '<option value="' + esc(o.v) + '"' + (o.v === atual ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('');
    // Confere o que a NF-e exigiria agora (XML de ensaio, nada e gravado nem enviado): devolve as pendencias.
    function previa(m, ped) {
        const emp = getEmpresa();
        const nfe = FiscalEmpresaCore.normalizarNfe(emp.nfe);
        const numero = Number.isInteger(nfe.proximo_numero) && nfe.proximo_numero > 0 ? nfe.proximo_numero : 1;
        try {
            const r = NfeXmlCore.montar({ montagem: m, empresa: emp, destinatario: destinatarioDaTela(), pedidoId: ped.id, numero, serie: nfe.serie,
                cnf: NfeXmlCore.novoCnf(numero, 0.5), dhEmi: new Date(), ambiente: 'homologacao', pagamento: pagamentoDaTela(), frete: freteDaTela(), versao: NfeEnvio.VERSAO });
            return r.ok ? [] : r.erros;
        } catch (e) { return ['Não foi possível conferir a NF-e: ' + (e && e.message ? e.message : 'erro inesperado') + '.']; }
    }

    function resumo(div) {
        const l = (k, val, id) => `<div class="ne-linha"><span class="ne-k">${k}</span><span class="ne-v"${id ? ` id="${id}"` : ''}>${val}</span></div>`;
        return l('Produtos (NF-e)', brl(div.produtos.bruto) + ' − desconto ' + brl(div.produtos.desconto) + ' = <strong>' + brl(div.produtos.valor) + '</strong>', 'np-res-prod')
            + l('Serviço (NFS-e)', brl(div.servico.bruto) + ' − desconto ' + brl(div.servico.desconto) + ' = <strong>' + brl(div.servico.valor) + '</strong>', 'np-res-serv')
            + l('Total do pedido', '<strong>' + brl(div.valor) + '</strong>', 'np-res-total');
    }

    function tabela(m) {
        if (!m.linhas.length) return `<p id="np-sem-produtos">${esc(MSG_SEM_PRODUTO)}</p>`;
        const tr = m.linhas.map(l => {
            const p = l.produto, t = l.tributos;
            const sem = '<span style="color:#8a8a8a">—</span>';
            const ipi = p && p.ipi && p.ipi.usa ? esc(p.ipi.cst) + ' · ' + brl(t.ipi) : sem;
            const pis = p && p.pis_cst ? esc(p.pis_cst) + ' · ' + brl(t.pis) : sem;
            const cof = p && p.cofins_cst ? esc(p.cofins_cst) + ' · ' + brl(t.cofins) : sem;
            const icms = p && p.icms_cod ? esc(p.icms_cod) + ' · ' + brl(t.icms) : sem;
            const ibs = p && (p.ibscbs_cst || p.cclasstrib) ? esc(p.ibscbs_cst) + ' / ' + esc(p.cclasstrib) : sem;
            return `<tr class="np-linha"><td>${p ? esc(p.nome || p.descricao) : sem}</td><td>${esc(l.descricao)}</td><td>${esc(l.quantidade)}</td>
                <td>${p ? esc(p.unidade) : ''}</td><td>${brl(l.valor)}</td><td>${brl(l.desconto)}</td><td>${p ? esc(p.ncm) : ''}</td>
                <td>${esc(l.cfop) || sem}</td><td>${icms}</td><td>${ipi}</td><td>${pis}</td><td>${cof}</td><td>${ibs}</td></tr>`;
        }).join('');
        return `<div style="overflow-x:auto"><table class="np-tabela" id="np-linhas" style="width:100%;font-size:12px;border-collapse:collapse">
            <thead><tr><th>Produto</th><th>Descrição</th><th>Qtd</th><th>Un.</th><th>Valor</th><th>Desconto</th><th>NCM</th><th>CFOP</th><th>CST/CSOSN · ICMS</th><th>IPI</th><th>PIS</th><th>COFINS</th><th>IBS/CBS</th></tr></thead>
            <tbody>${tr}</tbody></table></div>
            <div class="ne-linha" id="np-totais"><span class="ne-k">Totais da NF-e</span><span class="ne-v">Valor ${brl(m.totais.valor)} · Desconto ${brl(m.totais.desconto)} · ICMS ${brl(m.totais.icms)} · IPI ${brl(m.totais.ipi)} · PIS ${brl(m.totais.pis)} · COFINS ${brl(m.totais.cofins)}</span></div>`;
    }

    function atualizar() {
        const corpo = document.getElementById('np-nfe-corpo');
        if (!corpo || !est) return;
        const m = montar();
        const ped = pedidoDe(est.pedidoId);
        const x = document.getElementById('np-xpag-grupo'); if (x) x.style.display = v('np-tpag') === '99' ? '' : 'none';
        const lista = m.linhas.length ? previa(m, ped) : m.bloqueios.slice();
        m.bloqueios.forEach(b => { if (!lista.includes(b)) lista.push(b); });
        est.erros = lista;
        const bloq = lista.length
            ? `<div id="np-bloqueios" style="color:#F43927;font-size:13px;margin-top:8px"><strong>Antes de emitir a NF-e:</strong><ul class="nf-falta">${lista.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>`
            : (m.linhas.length ? '<div id="np-bloqueios-ok" style="font-size:13px;margin-top:8px">✔ Nada bloqueia a NF-e.</div>' : '');
        corpo.innerHTML = tabela(m) + bloq;
        atualizarEnvio(m);
    }
    function atualizarEnvio(m) {
        const bt = document.getElementById('np-enviar-nfe');
        if (!bt || !est) return;
        const producao = FiscalEmpresaCore.normalizarNfe(getEmpresa().nfe).ambiente === 'producao';
        const sem = typeof _nfPode === 'function' && !_nfPode();
        bt.disabled = !m.linhas.length || (est.erros || []).length > 0 || producao || sem || !!est.enviando;
        bt.title = producao ? MSG_PRODUCAO : sem ? 'Você não tem permissão para emitir notas.' : '';
        const av = document.getElementById('np-aviso-envio');
        if (av) av.textContent = producao ? MSG_PRODUCAO : sem ? 'Você não tem permissão para emitir notas.' : 'Homologação: a NF-e vai para a SEFAZ de testes e não tem valor fiscal.';
    }
    function mostrarResultado(html) { const e = document.getElementById('np-nfe-resultado'); if (e) e.innerHTML = html || ''; }

    // Clique em "Enviar NF-e à SEFAZ": revalida, trava contra clique duplo e entrega ao NfeEnvio (que reserva o numero e envia sem duplicar).
    async function enviar() {
        if (!est || est.enviando) return;
        atualizar();   // revalida no instante do clique
        const bt = document.getElementById('np-enviar-nfe');
        if (!bt || bt.disabled) return;
        est.enviando = true;
        bt.disabled = true;
        const dados = { destinatario: destinatarioDaTela(), pagamento: pagamentoDaTela(), frete: freteDaTela() };
        const pedidoId = est.pedidoId;
        try { await NfeEnvio.emitir(pedidoId, dados, mostrarResultado); }
        finally { if (est) { est.enviando = false; atualizar(); } }
    }
    function mostrarSituacaoDoPedido(ped) {
        const lista = NfeEnvioCore.tentativas(ped);
        if (lista.length) mostrarResultado(NfeEnvio.htmlTentativa(lista[lista.length - 1], ped.id));
    }

    function abrir(pedidoId) {
        if (typeof _nfPodeVer === 'function' && !_nfPodeVer()) return;
        const ped = pedidoDe(pedidoId);
        if (!ped) return;
        const emp = getEmpresa();
        const tom = FiscalCore.dadosNotaDoPedido({ pedido: ped, cliente: clienteDe(ped), empresa: emp, tipo: 'nfe' }).tomador;
        est = { pedidoId: ped.id };
        const div = NotaPedidoCore.dividir(ped, emp.produtos_fiscais);
        const temProd = div.linhas.length > 0;
        const temServ = div.servico.bruto > 0;
        _nfJanela(ID, `Emitir nota fiscal — Pedido #${esc(formatPedidoId(ped.id))}`, `
            <h4 class="nf-sub">Divisão do pedido</h4>
            <div id="np-resumo">${resumo(div)}</div>
            <h4 class="nf-sub">NF-e (produtos)</h4>
            ${temProd ? `<div class="nf-grade" id="np-dest">
                ${campo('nome', 'Nome', tom.nome)}${campo('doc', 'CPF/CNPJ', tom.doc)}${campo('ie', 'Inscrição estadual (opcional)', '')}
                ${campo('cep', 'CEP', tom.cep, 'inputmode="numeric" maxlength="9"')}${campo('rua', 'Rua', tom.rua)}${campo('numero', 'Número', tom.numero)}
                ${campo('complemento', 'Complemento', tom.complemento)}${campo('bairro', 'Bairro', tom.bairro)}${campo('cidade', 'Cidade', tom.cidade)}
                ${campo('uf', 'UF', tom.uf, 'maxlength="2"')}${campo('ibge', 'Código IBGE da cidade <span class="info-tag">vem do CEP</span>', '', 'inputmode="numeric" maxlength="7"')}
            </div>` : ''}
            ${temProd ? `<h4 class="nf-sub">Forma de pagamento e frete</h4><div class="nf-grade" id="np-pag">
                <div class="form-group"><label for="np-tpag">Forma de pagamento</label><select id="np-tpag">${opcoes(NfeXmlCore.TPAG, '', 'Escolha…')}</select></div>
                <div class="form-group" id="np-xpag-grupo" style="display:none"><label for="np-xpag">Descreva o meio de pagamento (Outros)</label><input type="text" id="np-xpag" maxlength="60"></div>
                <div class="form-group"><label for="np-indpag">Prazo</label><select id="np-indpag"><option value="0">Pagamento à vista</option><option value="1">Pagamento a prazo</option></select></div>
                <div class="form-group"><label for="np-modfrete">Frete</label><select id="np-modfrete">${opcoes(NfeXmlCore.MOD_FRETE, '9')}</select></div>
            </div>` : ''}
            <div id="np-nfe-corpo"></div>
            <div class="nf-rodape" style="margin-top:8px">
                <button type="button" class="btn btn-success" id="np-enviar-nfe" onclick="NotaPedido.enviar()" disabled>Enviar NF-e à SEFAZ</button>
                <span id="np-aviso-envio" style="font-size:13px"></span>
            </div>
            <div id="np-nfe-resultado" role="status" aria-live="polite"></div>
            <h4 class="nf-sub">NFS-e (serviço)</h4>
            ${temServ ? `<div class="ne-linha"><span class="ne-k">Valor do serviço</span><span class="ne-v" id="np-valor-servico">${brl(div.servico.valor)}</span></div>
                <button type="button" class="btn btn-primary" id="np-abrir-nfse" onclick="NotaPedido.abrirNfse()">Abrir emissão da NFS-e</button>`
                : `<p id="np-sem-servico">${esc(MSG_SEM_SERVICO)}</p>`}
            <div class="nf-rodape"><button type="button" class="btn btn-outline" onclick="_nfFechar('${ID}')">Fechar</button></div>`, 1100);
        const o = document.getElementById(ID);
        o.addEventListener('input', e => {
            if (e.target.id === 'np-d-cep') { const ib = document.getElementById('np-d-ibge'); if (ib) ib.value = ''; buscarIbge(); }
            atualizar();
        });
        o.addEventListener('change', () => atualizar());
        atualizar();
        if (NfeEnvioCore.tentativas(ped).length) mostrarSituacaoDoPedido(ped);
        if (temProd) buscarIbge();
    }

    function buscarIbge() {
        const cep = soDig(v('np-d-cep'));
        if (cep.length !== 8 || typeof NfseEmissao === 'undefined') return;
        NfseEmissao.ibgeDoCep(cep).then(ib => {
            const el = document.getElementById('np-d-ibge');
            if (el && ib && !el.value && soDig(v('np-d-cep')) === cep) { el.value = ib; atualizar(); }
        });
    }

    function abrirNfse() {
        const id = est && est.pedidoId;
        if (id == null) return;
        _nfFechar(ID);
        NfseEmissao.abrir(id);
    }

    return { abrir, atualizar, abrirNfse, enviar };
})();

// ---------- Envio da NF-e a SEFAZ (homologacao) ----------
// Sem duplicidade, como a NFS-e: a tentativa (ped.nfe_tentativas) e o proximo numero (sc_empresa.nfe.proximo_numero) sao gravados ANTES de falar
// com o servidor local; resposta desconhecida/pendente => a proxima vez consulta a chave antes de qualquer reenvio. Regras: NfeEnvioCore.
// Toda NF-e autorizada vira um registro em db.notas_fiscais (tipo 'nfe', com o nfeProc). Aparece na janela "Notas fiscais" do pedido (bloco NF-e).
const NfeEnvio = (() => {
    const ORIGEM = 'sctech_nfe';
    const VERSAO = '1.0.0';   // = package.json; vai em verProc ("SCTech 1.0.0")
    const AMBIENTE = 'homologacao';
    const MSG_PRODUCAO = 'A emissão em produção é liberada depois do teste em homologação.';
    const MSG_PEDIDO_MUDOU = 'O pedido mudou em outra janela. Atualize a tela.';
    const MSG_OUTRA_JANELA = 'Outra janela já está emitindo/emitiu a NF-e deste pedido. Atualize a tela.';
    const MSG_CONSULTAR_ANTES = 'Há uma NF-e deste pedido que ainda precisa ser conferida na SEFAZ. Clique em Enviar NF-e à SEFAZ de novo: ela é consultada antes de qualquer envio.';
    const MSG_XML_INDISPONIVEL = 'XML ainda não disponível. Tente de novo em instantes.';
    const ID_DET = 'nfe-det', ID_RES = 'nfe-resolver';
    const esc = s => (typeof _nfEsc === 'function' ? _nfEsc(s) : escapeHtml(String(s == null ? '' : s)));
    const ROT = {
        autorizada: ['Autorizada', 'fin-badge-green'], pendente: ['Pendente', 'fin-badge-blue'], rejeitada: ['Rejeitada', 'fin-badge-red'],
        nao_enviada: ['Não enviada', 'fin-badge-gray'], conflito: ['Conflito', 'fin-badge-red'], resolvida_manual: ['Resolvida manualmente', 'fin-badge-gray'],
        denegada: ['Denegada', 'fin-badge-red'], cancelada: ['Cancelada', 'fin-badge-red']
    };
    const statusDe = t => (t.status === 'enviando' || t.status === 'desconhecido') ? 'pendente' : t.status;
    let emVoo = false;           // uma operacao com a SEFAZ por vez nesta aba (clique duplo)
    let ultimoAviso = null;      // { tipo, texto } do ultimo "Verificar agora" / "Baixar XML"

    const pedidoDe = id => (db.pedidos || []).find(p => p.id == id);
    const recarregarPedidos = () => { if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_ped'); };
    const gravarPedido = () => NfseEmissao.gravarPedido();
    const ehNota = n => !!n && n.tipo === 'nfe' && n.origem === ORIGEM;
    const empresaCrua = () => { let tx = null; try { tx = localStorage.getItem('sc_empresa'); } catch (e) { tx = null; } return { texto: tx, emp: JSON.parse(tx || '{}') }; };
    const ufDe = emp => String(FiscalEmpresaCore.dadosFiscais(emp).uf || '').toUpperCase();
    const vNfDe = xml => { const m = /<vNF>\s*([\d.]+)\s*<\/vNF>/.exec(xml || ''); return m ? Number(m[1]) : 0; };
    const dataDe = xml => { const m = /<dhEmi>\s*(\d{4}-\d{2}-\d{2})/.exec(xml || ''); return m ? m[1] : ''; };
    const tentativaDe = (ped, id) => NfeEnvioCore.tentativas(ped).find(x => x.id === id);
    const chamar = async (rota, corpo, ms) => { try { return await NfseServidor.apiNfe(rota, corpo, ms); } catch (e) { return { semResposta: true, mensagem: e.mensagem }; } };

    // ---------- nota em db.notas_fiscais ----------
    // Uma por (ambiente, chave): repetir nao duplica. Sem espaco no navegador o aviso aparece e a tentativa autorizada (com o XML) continua no pedido.
    function registrarAutorizada(ped, t) {
        if (!ped || !t || t.status !== 'autorizada' || typeof _nfNotas !== 'function') return null;
        if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        const notas = _nfNotas();
        const ja = notas.find(x => x && x.tipo === 'nfe' && x.chave === t.id && x.ambiente === t.ambiente);
        if (ja) {
            if (!ja.xml && t.xml_proc) { const antes = ja.xml; ja.xml = t.xml_proc; if (!_nfGravar(() => { ja.xml = antes; })) return null; }
            return ja;
        }
        const iso = new Date().toISOString();
        const reg = {
            id: _nfNovoId(), tipo: 'nfe', origem: ORIGEM, pedido_id: ped.id, cliente_id: ped.clienteId != null ? ped.clienteId : null,
            ambiente: t.ambiente, serie: String(t.serie), numero: String(t.numero), chave: t.id, protocolo: t.protocolo || '', codigo_verificacao: null,
            status: 'autorizada', data_emissao: dataDe(t.xml_nfe) || String(t.dh_recbto || iso).slice(0, 10), valor: Number(t.v_nf) || vNfDe(t.xml_nfe),
            emitida_em: t.dh_recbto || iso, xml: t.xml_proc || '', xml_nome: 'NFe' + t.id + '-procNFe.xml', erros: [], criado_em: iso
        };
        reg.eventos = [_nfEvento('emissao', 'NF-e nº ' + reg.numero + ' série ' + reg.serie + ' autorizada (emitida pelo SCTech, homologação, sem valor fiscal).')];
        notas.push(reg);
        if (!_nfGravar(() => { const i = notas.indexOf(reg); if (i >= 0) notas.splice(i, 1); })) return null;
        return reg;
    }
    // Leva para sc_nf as tentativas autorizadas que ainda nao viraram nota (ex.: faltou espaco antes).
    function conciliar(ped) {
        NfeEnvioCore.tentativas(ped).forEach(t => { if (t.status === 'autorizada') registrarAutorizada(ped, t); });
    }

    // ---------- consulta ----------
    // -> true (a SEFAZ tem um desfecho final: autorizada/denegada/cancelada) | false (nao tem esta chave) | 'conflito' | null (nao deu para saber)
    async function consultarTentativa(t, uf, sha, pedidoId) {
        const corpo = { uf, ambiente: AMBIENTE, chave: t.id, sha256: sha };
        if (t.xml_assinado) corpo.xml_assinado = t.xml_assinado; else if (t.xml_nfe) corpo.xml = t.xml_nfe;
        const resp = await chamar('consultar', corpo, 60000);
        if (resp.semResposta) { t.mensagem = resp.mensagem; return null; }
        const j = resp.json || {};
        if (j.erro === 'certificado_nao_carregado') { NfseServidor.esquecerLocal(); t.mensagem = 'O servidor perdeu o certificado (foi reiniciado). Tente de novo para informar a senha.'; return null; }
        if (!j.ok) { t.mensagem = j.mensagem || 'Não foi possível consultar a SEFAZ.'; return null; }
        // relê o pedido (outra aba pode ter gravado durante a consulta) e aplica o resultado na tentativa de la
        recarregarPedidos();
        const fresca = tentativaDe(pedidoDe(pedidoId), t.id);
        if (!fresca) { t.mensagem = MSG_PEDIDO_MUDOU; return null; }
        const res = NfeEnvioCore.aplicarConsulta(fresca, j, Date.now());
        let mudou = res.mudou;
        if (fresca.status === 'autorizada' && !fresca.xml_proc && j.xml_proc) { fresca.xml_proc = j.xml_proc; if (!fresca.protocolo && j.protocolo) fresca.protocolo = j.protocolo; mudou = true; }
        Object.assign(t, fresca);
        if (res.situacao === 'desconhecido' && !res.mudou && j.mensagem) t.mensagem = j.mensagem;
        if (mudou) gravarPedido();
        if (fresca.status === 'autorizada') registrarAutorizada(pedidoDe(pedidoId), fresca);
        if (fresca.status === 'conflito') return 'conflito';
        if (res.cedo) return null;
        if (res.situacao === 'inexistente') return res.mudou ? false : null;
        return ['autorizada', 'denegada', 'cancelada'].includes(res.situacao) ? true : null;
    }

    // ---------- reserva do numero ----------
    function numerosUsados(serie) {
        const s = new Set();
        (db.pedidos || []).forEach(p => NfeEnvioCore.tentativas(p).forEach(t => { if (String(t.serie) === String(serie) && t.ambiente === AMBIENTE) s.add(Number(t.numero)); }));
        _nfNotas().forEach(n => { if (ehNota(n) && String(n.serie) === String(serie) && n.ambiente === AMBIENTE) s.add(Number(n.numero)); });
        return s;
    }
    function montarXml(ped, emp, dados, o) {
        const m = NotaPedidoCore.montar({ pedido: ped, empresa: emp, destinatario: dados.destinatario });
        return NfeXmlCore.montar({ montagem: m, empresa: emp, destinatario: dados.destinatario, pedidoId: ped.id, numero: o.numero, serie: o.serie, cnf: o.cnf,
            dhEmi: o.dhEmi || new Date(), ambiente: AMBIENTE, pagamento: dados.pagamento, frete: dados.frete, versao: VERSAO });
    }
    // Em varias abas, a reserva roda dentro de um lock do navegador; sem ele, o bloco sincrono abaixo.
    function reservarComTrava(pedidoId, decisao, dados) {
        if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
            return navigator.locks.request('sctech-nfe-numero', () => reservar(pedidoId, decisao, dados));
        }
        return Promise.resolve(reservar(pedidoId, decisao, dados));
    }
    // Tudo sincrono: relê pedido e configuracao do storage, decide DE NOVO, reserva o numero (so se for NOVO) e grava a tentativa.
    // -> { xml, tentativa } | { erro:[texto], outra?:true }
    function reservar(pedidoId, decisao, dados) {
        recarregarPedidos();
        const ped = pedidoDe(pedidoId);
        if (!ped) return { erro: ['Pedido não encontrado.'] };
        const { texto: empTexto, emp } = empresaCrua();
        const nfe = FiscalEmpresaCore.normalizarNfe(emp.nfe);
        if (nfe.ambiente === 'producao') return { erro: [MSG_PRODUCAO] };
        const fresca = NfeEnvioCore.decidir(ped, { serie: nfe.serie, ambiente: AMBIENTE, agora: Date.now() });
        if (['consultar', 'aguardar', 'conflito'].includes(fresca.acao)) return { erro: [fresca.acao === 'consultar' ? MSG_CONSULTAR_ANTES : MSG_OUTRA_JANELA], outra: true };
        const igual = ['novo', 'reusar'].includes(fresca.acao) && fresca.acao === decisao.acao && (fresca.acao !== 'reusar' || (decisao.tentativa && fresca.tentativa.id === decisao.tentativa.id));
        const confirmada = fresca.acao === 'ja_autorizada' && decisao.acao === 'novo' && decisao.confirmada && fresca.tentativa.id === decisao.confirmada;
        if (!igual && !confirmada) return { erro: [MSG_OUTRA_JANELA], outra: true };
        const reusar = decisao.acao === 'reusar' && decisao.tentativa;
        let numero;
        if (reusar) numero = Number(decisao.tentativa.numero);
        else {
            if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
            const usados = numerosUsados(nfe.serie);
            numero = nfe.proximo_numero;
            while (usados.has(numero)) numero++;
            if (numero > 999999999) return { erro: ['A numeração da NF-e acabou (999999999).'] };
        }
        const cnf = reusar ? decisao.tentativa.cnf : NfeXmlCore.novoCnf(numero, Math.random());
        // reenvio com o mesmo numero: reaproveita a dhEmi da tentativa para a chave (AAMM) nao mudar nem nascer uma 2a tentativa com o mesmo numero
        const dhOriginal = reusar && /^\d{4}-\d{2}-\d{2}T/.test(decisao.tentativa.dh_emi || '') ? decisao.tentativa.dh_emi : '';
        const r = montarXml(ped, emp, dados, { numero, serie: nfe.serie, cnf, dhEmi: dhOriginal });
        if (!r.ok) return { erro: r.erros };
        if (reusar && r.chave !== decisao.tentativa.id) return { erro: ['A chave de acesso mudaria neste reenvio (dados da empresa ou data da nota mudaram). Peça ao administrador para resolver esta emissão manualmente.'] };
        const antes = JSON.stringify(ped.nfe_tentativas === undefined ? null : ped.nfe_tentativas);
        const desfazer = () => {
            const v = JSON.parse(antes);
            if (v === null) delete ped.nfe_tentativas; else ped.nfe_tentativas = v;
            if (!reusar) { try { localStorage.setItem('sc_empresa', empTexto || '{}'); } catch (e) { /* melhor esforco */ } }
        };
        const t = NfeEnvioCore.iniciar(ped, { chave: r.chave, numero, serie: nfe.serie, cnf, ambiente: AMBIENTE }, Date.now());
        if (!t) return { erro: ['Esta NF-e já está concluída ou bloqueada neste pedido. Atualize a tela. Nada foi enviado.'], outra: true };
        t.xml_nfe = r.xml; t.v_nf = vNfDe(r.xml);
        t.dh_emi = (/<dhEmi>([^<]+)<\/dhEmi>/.exec(r.xml) || [])[1] || '';
        if (!reusar) {
            emp.nfe = Object.assign({}, emp.nfe, { proximo_numero: numero + 1 });
            try { localStorage.setItem('sc_empresa', JSON.stringify(emp)); } catch (e) { desfazer(); return { erro: ['Não foi possível reservar o número da NF-e (espaço do navegador cheio).'] }; }
            let lido = null;
            try { lido = JSON.parse(localStorage.getItem('sc_empresa') || '{}').nfe.proximo_numero; } catch (e) { lido = null; }
            if (lido !== numero + 1) { desfazer(); return { erro: ['O número da NF-e mudou em outra janela durante a reserva. Atualize a tela e tente de novo.'], outra: true }; }
        }
        if (!gravarPedido()) { desfazer(); return { erro: ['Não foi possível guardar a emissão no navegador.'] }; }
        return { xml: r.xml, tentativa: t };
    }

    // ---------- resultado na tela ----------
    function caixa(tipo, titulo, linhas, extra) {
        const cor = { ok: 'var(--success, #2e7d32)', erro: '#F43927', aviso: '#e08a00' }[tipo] || '#e08a00';
        return `<div class="ne-res ne-res-${tipo}" id="np-resultado-${tipo}" style="border:1px solid ${cor};border-radius:8px;padding:10px 12px;margin-top:12px">
            <div style="font-weight:700;color:${cor}" id="np-res-titulo">${esc(titulo)}</div>
            ${(linhas || []).filter(Boolean).map(l => `<div style="font-size:13px;margin-top:4px;overflow-wrap:anywhere">${esc(l)}</div>`).join('')}${extra || ''}</div>`;
    }
    const listaXsd = erros => (erros && erros.length) ? '<ul class="ne-pend" id="np-erros-xsd" style="margin-top:6px">' + erros.map(e => `<li>${esc(e && e.mensagem != null ? e.mensagem : e)}</li>`).join('') + '</ul>' : '';
    function htmlTentativa(t, pedidoId) {
        const n = t.numero;
        if (t.status === 'autorizada') {
            return caixa('ok', 'NF-e autorizada', ['Número: ' + n + ' · Série: ' + t.serie, 'Chave de acesso: ' + t.id, 'Protocolo: ' + (t.protocolo || '—'), 'Ambiente de homologação: a nota não tem valor fiscal.'],
                `<div style="margin-top:8px"><button type="button" class="btn btn-outline btn-sm" id="np-baixar-xml" onclick="NfeEnvio.baixarXml(${esc(JSON.stringify(pedidoId))}, ${esc(JSON.stringify(t.id))})">Baixar XML</button></div>`);
        }
        if (t.status === 'rejeitada') return caixa('erro', t.mensagem || 'A SEFAZ rejeitou a NF-e', ['Nada foi gerado. Corrija o que foi apontado e clique em Enviar NF-e à SEFAZ de novo: o mesmo número (' + n + ') será usado.']);
        if (t.status === 'nao_enviada') return caixa('aviso', 'A NF-e não foi enviada', [t.mensagem || '', 'Nada foi gerado. Resolva o problema e clique em Enviar NF-e à SEFAZ de novo: o mesmo número (' + n + ') será usado.'], listaXsd(t.erros_xsd));
        if (t.status === 'denegada') return caixa('erro', 'NF-e denegada pela SEFAZ', [t.mensagem || '', t.xmotivo ? t.cstat + ' - ' + t.xmotivo : '']);
        if (t.status === 'cancelada') return caixa('aviso', 'NF-e cancelada', [t.mensagem || '']);
        if (t.status === 'conflito') return caixa('erro', 'Número já usado em outra NF-e', [t.mensagem || NfeEnvioCore.MSG_CONFLITO]);
        if (t.status === 'resolvida_manual') return caixa('aviso', 'Emissão resolvida manualmente', [t.mensagem || '']);
        return caixa('aviso', 'Emissão pendente: ainda não se sabe se a SEFAZ gerou a nota', [t.mensagem || '', 'Clique em Enviar NF-e à SEFAZ: o SCTech consulta a SEFAZ antes de enviar de novo, para nunca duplicar a nota (NF-e nº ' + n + ').']);
    }

    // ---------- o fluxo de envio ----------
    // dados: { destinatario, pagamento, frete } lidos da tela no clique. saida(html): onde mostrar o resultado.
    async function emitir(pedidoId, dados, saida) {
        if (emVoo) return { ok: false, motivo: 'em_voo' };
        emVoo = true;
        try { return await fluxo(pedidoId, dados, saida || (() => {})); }
        finally { emVoo = false; }
    }
    async function fluxo(pedidoId, dados, mostrar) {
        recarregarPedidos();
        if (!pedidoDe(pedidoId)) return { ok: false };
        mostrar('');
        const { emp } = empresaCrua();
        const nfe = FiscalEmpresaCore.normalizarNfe(emp.nfe);
        if (nfe.ambiente === 'producao') { mostrar(caixa('aviso', 'NF-e não enviada', [MSG_PRODUCAO])); return { ok: false, motivo: 'producao' }; }
        const uf = ufDe(emp);
        const mostrarT = t => mostrar(htmlTentativa(t, pedidoId));

        // 1) certificado/senha no servidor (ate aqui nada foi reservado nem enviado)
        let cert = await NfseServidor.garantirCertificado();
        if (!cert.ok) {
            mostrar(caixa(cert.motivo === 'cancelado' ? 'aviso' : 'erro', cert.motivo === 'cancelado' ? 'Envio não iniciado' : 'Não foi possível usar o certificado', [cert.mensagem, 'Nada foi enviado.']));
            return { ok: false, motivo: cert.motivo };
        }

        // 2) o que ja existe neste pedido manda: aguardar, consultar, reusar o numero ou pedir confirmacao
        const decidir = () => NfeEnvioCore.decidir(pedidoDe(pedidoId), { serie: nfe.serie, ambiente: AMBIENTE, agora: Date.now() });
        let decisao = null;
        const consultadas = new Set();
        for (;;) {
            decisao = decidir();
            if (decisao.acao === 'conflito') { mostrarT(decisao.tentativa); return { ok: false, motivo: 'conflito' }; }
            if (decisao.acao === 'aguardar') {
                mostrar(caixa('aviso', 'Já existe um envio em andamento neste pedido', ['Pode ser outra janela do SCTech enviando agora. Aguarde um instante e clique em Enviar NF-e à SEFAZ de novo: nada foi enviado.']));
                return { ok: false, motivo: 'em_andamento' };
            }
            if (decisao.acao !== 'consultar') break;
            const t = decisao.tentativa;
            if (consultadas.has(t.id)) {
                mostrar(caixa('aviso', 'Ainda há uma NF-e a conferir na SEFAZ', [t.mensagem || 'Tente de novo em instantes.', 'Por segurança nada foi reenviado.']));
                return { ok: false, motivo: 'consulta_incerta' };
            }
            consultadas.add(t.id);
            mostrar(caixa('aviso', 'Consultando a SEFAZ…', ['Há um envio deste pedido sem resposta. Antes de enviar de novo, o SCTech confere se a SEFAZ já gerou a nota.']));
            const existe = await consultarTentativa(t, uf, cert.sha256, pedidoId);
            if (existe === null) {
                mostrar(caixa('aviso', 'Não foi possível confirmar na SEFAZ se a nota foi gerada', [t.mensagem || 'Tente de novo em instantes.', 'Por segurança nada foi reenviado.']));
                return { ok: false, motivo: 'consulta_incerta' };
            }
            if (existe === 'conflito') { mostrarT(t); return { ok: false, motivo: 'conflito' }; }
            if (existe) { mostrarT(t); return { ok: t.status === 'autorizada', resultado: t.status, recuperada: true }; }
        }
        if (decisao.acao !== 'novo' && decisao.acao !== 'reusar' && decisao.acao !== 'ja_autorizada') {
            mostrar(caixa('aviso', 'Não foi possível preparar a NF-e', ['Situação inesperada dos envios deste pedido. Atualize a tela. Nada foi enviado.']));
            return { ok: false, motivo: 'preparo' };
        }
        if (decisao.acao === 'ja_autorizada') {
            const ok = typeof showConfirm === 'function' ? await showConfirm('Este pedido já tem a NF-e nº ' + decisao.tentativa.numero + '. Emitir outra mesmo assim?', '⚠️', 'Emitir outra', 'Cancelar') : false;
            if (!ok) { mostrarT(decisao.tentativa); return { ok: false, motivo: 'ja_autorizada' }; }
            decisao = { acao: 'novo', confirmada: decisao.tentativa.id };
        }

        // 3) reserva o numero e grava a tentativa; 4) envia
        const r = await reservarComTrava(pedidoId, decisao, dados);
        if (r.erro) {
            mostrar(caixa(r.outra ? 'aviso' : 'erro', r.outra ? 'Outra janela está emitindo este pedido' : 'Não foi possível preparar a NF-e', r.erro.concat(['Nada foi enviado.'])));
            return { ok: false, motivo: r.outra ? 'outra_janela' : 'preparo' };
        }
        const t = r.tentativa;
        let resp = null;
        for (let tenta = 0; tenta < 2; tenta++) {
            resp = await chamar('autorizar', { uf, ambiente: AMBIENTE, xml: r.xml, sha256: cert.sha256 }, 90000);
            if (tenta === 0 && resp.json && resp.json.erro === 'certificado_nao_carregado') {   // servidor reiniciou no meio: nada saiu; pede a senha de novo
                NfseServidor.esquecerLocal();
                cert = await NfseServidor.garantirCertificado();
                if (cert.ok) continue;
                NfeEnvioCore.aplicarRetorno(t, { resultado: 'nao_enviada', mensagem: cert.mensagem }, Date.now());
                gravarPedido(); mostrarT(t);
                return { ok: false, motivo: cert.motivo };
            }
            break;
        }
        const retorno = resp.semResposta ? { resultado: 'desconhecido', mensagem: resp.mensagem } : (resp.json || {});
        NfeEnvioCore.aplicarRetorno(t, retorno, Date.now());
        gravarPedido();
        if (t.status === 'autorizada') registrarAutorizada(pedidoDe(pedidoId), t);
        mostrarT(t);
        return { ok: t.status === 'autorizada', resultado: t.status, tentativa: t };
    }

    // ---------- baixar XML ----------
    function xmlDe(ped, chave) {
        const n = _nfNotas().find(x => ehNota(x) && x.chave === chave);
        const t = ped && tentativaDe(ped, chave);
        return (n && _nfXmlTexto(n)) || (t && t.xml_proc) || '';
    }
    function baixarArquivo(texto, nome) {
        const url = URL.createObjectURL(new Blob([texto], { type: 'application/xml' }));
        const a = document.createElement('a');
        a.href = url; a.download = nome;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    // Autorizada por consulta sem o nfeProc (ou sem ele guardado): reconsulta a chave com a NF-e (a assinatura e deterministica) e guarda o nfeProc.
    async function buscarXml(pedidoId, chave) {
        if (emVoo) return { tipo: 'aviso', texto: 'Aguarde: há outra operação com a SEFAZ em andamento.' };
        emVoo = true;
        try {
            recarregarPedidos();
            const ped = pedidoDe(pedidoId);
            const t = ped && tentativaDe(ped, chave);
            if (!t) return { tipo: 'erro', texto: 'NF-e não encontrada neste pedido.' };
            if (!t.xml_assinado && !t.xml_nfe) return { tipo: 'aviso', texto: MSG_XML_INDISPONIVEL + ' Esta nota não guardou o arquivo: consulte a chave no portal da SEFAZ.' };
            const cert = await NfseServidor.garantirCertificado();
            if (!cert.ok) return { tipo: cert.motivo === 'cancelado' ? 'aviso' : 'erro', texto: cert.mensagem };
            await consultarTentativa(t, ufDe(empresaCrua().emp), cert.sha256, pedidoId);
            recarregarPedidos();
            return xmlDe(pedidoDe(pedidoId), chave) ? { tipo: 'ok', texto: 'XML da NF-e recuperado.' } : { tipo: 'aviso', texto: MSG_XML_INDISPONIVEL };
        } catch (e) { return { tipo: 'erro', texto: 'Não foi possível consultar a SEFAZ agora.' }; }
        finally { emVoo = false; }
    }
    async function baixarXml(pedidoId, chave) {
        recarregarPedidos();
        if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        let xml = xmlDe(pedidoDe(pedidoId), chave);
        if (!xml) {
            const r = await buscarXml(pedidoId, chave);
            ultimoAviso = r;
            xml = xmlDe(pedidoDe(pedidoId), chave);
            if (!xml) { if (typeof toast === 'function') toast(r.texto, 'warning'); refrescar(); return; }
            refrescar();
        }
        baixarArquivo(xml, 'NFe' + chave + '-procNFe.xml');
    }
    // Ver DANFE: gerado do nfeProc guardado (so o que a SEFAZ autorizou); sem XML guardado, so o aviso.
    function verDanfe(pedidoId, chave) {
        recarregarPedidos();
        if (typeof _dbRecarregarChave === 'function') _dbRecarregarChave('sc_nf');
        verDanfeXml(xmlDe(pedidoDe(pedidoId), chave));
    }
    function refrescar() { if (typeof NfseHistorico !== 'undefined') NfseHistorico.atualizar(); }

    // ---------- bloco "NF-e" da janela Notas fiscais ----------
    function linhas(ped) {
        const out = [];
        _nfNotas().filter(n => ehNota(n) && String(n.pedido_id) === String(ped.id)).forEach(n => out.push({ ref: n.chave, quando: n.criado_em || '', nota: n, tent: tentativaDe(ped, n.chave) }));
        NfeEnvioCore.tentativas(ped).forEach(t => {
            if (t.status === 'autorizada' && out.some(l => l.nota && l.nota.chave === t.id)) return;
            out.push({ ref: t.id, quando: t.atualizada_em || t.criada_em || '', tent: t });
        });
        return out.sort((a, b) => String(b.quando).localeCompare(String(a.quando)));
    }
    function renderLinha(l, pode, ped) {
        const n = l.nota, t = l.tent;
        const st = n ? 'autorizada' : statusDe(t);
        const [rot, cls] = ROT[st] || [st, 'fin-badge-gray'];
        const numero = n ? n.numero : t.numero, serie = n ? n.serie : t.serie, chave = n ? n.chave : t.id;
        const protocolo = n ? n.protocolo : t.protocolo;
        const valor = n ? n.valor : Number(t.v_nf) || 0;
        const quando = n ? (n.criado_em ? _nfDataHora(n.criado_em) : _nfDataBr(n.data_emissao)) : _nfDataHora(t.atualizada_em || t.criada_em);
        const pid = JSON.stringify(ped.id), ch = JSON.stringify(chave);
        const bt = (cl, txt, fn) => `<button type="button" class="btn btn-outline btn-sm ${cl}" onclick="${esc(fn)}">${txt}</button>`;
        const acoes = [];
        if (st === 'autorizada') acoes.push(bt('nfe-danfe', 'Ver DANFE', `NfeEnvio.verDanfe(${pid}, ${ch})`));
        if (st === 'autorizada') acoes.push(bt('nfe-xml', 'Baixar XML', `NfeEnvio.baixarXml(${pid}, ${ch})`));
        if (t && (st === 'pendente' || (st === 'rejeitada' && NfeEnvioCore.jaIncerta(t))) && pode) acoes.push(bt('nfe-verificar', 'Verificar agora', `NfeEnvio.verificar(${pid}, ${ch})`));
        if ((st === 'rejeitada' || st === 'nao_enviada') && pode) acoes.push('<button type="button" class="btn btn-success btn-sm nfe-corrigir" onclick="NfseHistorico.emitirNota()">Corrigir e tentar de novo</button>');
        acoes.push(bt('nfe-detalhes', 'Detalhes', `NfeEnvio.detalhes(${pid}, ${ch})`));
        const msg = t && ['rejeitada', 'conflito', 'nao_enviada', 'pendente', 'denegada'].includes(st) && t.mensagem
            ? `<div class="nfe-msg" style="font-size:13px;margin-top:6px;overflow-wrap:anywhere">${esc(t.mensagem)}</div>` : '';
        return `<div class="nf-linha nfe-linha" data-nfe="${esc(chave)}" data-status="${esc(st)}">
            <div class="nf-linha-topo">
                <span class="nf-num nfe-num">NF-e nº ${esc(numero)} · série ${esc(serie)}</span>
                <span class="nf-data nfe-data">${esc(quando)}</span>
                <span class="nfe-amb">Homologação</span>
                <span class="nf-valor nfe-valor">R$ ${_nfBrl(valor)}</span>
                <span class="fin-badge ${cls} nf-selo nfe-selo">${esc(rot)}</span>
            </div>
            <div class="nfe-chave" style="font-size:12px;margin-top:4px;overflow-wrap:anywhere">Chave: ${esc(chave)}${protocolo ? ' · Protocolo: ' + esc(protocolo) : ''}</div>${msg}
            <div class="nf-acoes">${acoes.join('')}</div>
        </div>`;
    }
    function bloco(ped, pode) {
        const ls = linhas(ped);
        const aviso = ultimoAviso ? `<div class="nfe-aviso" id="nfe-aviso" role="status" style="border:1px solid ${ultimoAviso.tipo === 'ok' ? 'var(--success, #2e7d32)' : ultimoAviso.tipo === 'erro' ? '#F43927' : '#e08a00'};border-radius:8px;padding:8px 12px;margin-bottom:10px;font-size:13px">${esc(ultimoAviso.texto)}</div>` : '';
        if (!ls.length) return aviso;
        return `<h4 class="nf-sub" id="nfe-hist-titulo">NF-e (produtos)</h4>${aviso}<div class="nf-lista" id="nfe-lista">${ls.map(l => renderLinha(l, pode, ped)).join('')}</div>`;
    }
    const limparAviso = () => { ultimoAviso = null; };

    // ---------- verificar agora (so consulta; nunca reenvia) ----------
    async function verificar(pedidoId, chave) {
        if (emVoo) return;
        emVoo = true;
        document.querySelectorAll('.nfe-verificar').forEach(b => { b.disabled = true; });
        try { ultimoAviso = await verificarAgora(pedidoId, chave); }
        catch (e) { ultimoAviso = { tipo: 'erro', texto: 'Não foi possível consultar a SEFAZ agora.' }; }
        finally { emVoo = false; }
        refrescar();
    }
    async function verificarAgora(pedidoId, chave) {
        recarregarPedidos();
        const t = tentativaDe(pedidoDe(pedidoId), chave);
        if (!t) return { tipo: 'erro', texto: 'NF-e não encontrada neste pedido.' };
        if (!['enviando', 'desconhecido', 'rejeitada'].includes(t.status)) return { tipo: 'aviso', texto: 'Esta NF-e não está pendente.' };
        const cert = await NfseServidor.garantirCertificado();
        if (!cert.ok) return { tipo: cert.motivo === 'cancelado' ? 'aviso' : 'erro', texto: cert.mensagem + ' Nada foi consultado.' };
        const r = await consultarTentativa(t, ufDe(empresaCrua().emp), cert.sha256, pedidoId);
        if (r === 'conflito') return { tipo: 'erro', texto: t.mensagem };
        if (r === true) return t.status === 'autorizada' ? { tipo: 'ok', texto: 'A SEFAZ gerou a NF-e nº ' + t.numero + '. A nota foi anexada ao pedido.' } : { tipo: 'aviso', texto: t.mensagem };
        if (r === false) return { tipo: 'aviso', texto: (t.mensagem || 'A SEFAZ não tem esta NF-e.') + ' Use "Corrigir e tentar de novo": o mesmo número (' + t.numero + ') será usado.' };
        return { tipo: 'aviso', texto: (t.mensagem || 'Não foi possível confirmar na SEFAZ se a nota foi gerada. Tente de novo em instantes.') + ' Nada foi reenviado.' };
    }

    // ---------- detalhes ----------
    function detalhes(pedidoId, chave) {
        const ped = pedidoDe(pedidoId);
        const n = _nfNotas().find(x => ehNota(x) && x.chave === chave);
        const t = ped && tentativaDe(ped, chave);
        const kv = (k, v) => v === '' || v == null ? '' : `<div class="ne-linha"><span class="ne-k">${esc(k)}</span><span class="ne-v" style="overflow-wrap:anywhere">${esc(v)}</span></div>`;
        const st = n ? 'autorizada' : statusDe(t || {});
        const nomeSt = k => (ROT[k === 'enviando' || k === 'desconhecido' ? 'pendente' : k] || [k])[0];
        const hist = (t && t.historico) || [];
        const res = t && t.resolucao ? `<h4 class="nf-sub">Resolução manual</h4>${kv('Motivo', t.resolucao.motivo)}${kv('Por', t.resolucao.por)}${kv('Em', _nfDataHora(t.resolucao.em))}` : '';
        const xsd = t && (t.erros_xsd || []).length ? `<h4 class="nf-sub">Erros do XML</h4>${listaXsd(t.erros_xsd)}` : '';
        const podeRes = !!t && ['conflito', 'enviando', 'desconhecido'].includes(t.status) && typeof ehAdministrador === 'function' && ehAdministrador();
        const corpo = `
            ${kv('Situação', nomeSt(st))}${kv('Ambiente', 'Homologação (sem valor fiscal)')}
            ${kv('Número', n ? n.numero : t && t.numero)}${kv('Série', n ? n.serie : t && t.serie)}${kv('Chave de acesso', chave)}${kv('Protocolo', n ? n.protocolo : t && t.protocolo)}
            ${kv('Valor', 'R$ ' + _nfBrl(n ? n.valor : Number(t && t.v_nf) || 0))}${t ? kv('Envios', String(t.envios || 0)) : ''}
            ${t && t.cstat ? kv('Retorno da SEFAZ', t.cstat + (t.xmotivo ? ' - ' + t.xmotivo : '')) : ''}${t && t.mensagem ? kv('Mensagem', t.mensagem) : ''}${xsd}${res}
            <h4 class="nf-sub">Tentativas</h4>
            ${hist.length ? '<div class="nd-hist">' + hist.map(h => `<div class="nf-evento"><div class="nf-evento-topo"><strong>${esc(_nfDataHora(h.em))}</strong> <span class="nd-st">${esc(nomeSt(h.status))}</span></div>${h.mensagem ? `<div class="nf-evento-txt">${esc(h.mensagem)}</div>` : ''}</div>`).join('') + '</div>' : '<p class="nf-vazio">Sem tentativas registradas.</p>'}
            ${podeRes ? `<div class="nf-rodape"><button type="button" class="btn btn-outline" id="nfe-resolver-bt" onclick="NfeEnvio.resolver(${esc(JSON.stringify(pedidoId))}, ${esc(JSON.stringify(chave))})">Resolver manualmente</button></div>` : ''}`;
        _nfJanela(ID_DET, 'Detalhes da NF-e' + (t || n ? ' nº ' + esc(n ? n.numero : t.numero) : ''), corpo, 620);
    }

    // ---------- resolver manualmente (so Administrador, como na NFS-e) ----------
    function resolver(pedidoId, chave) {
        if (typeof ehAdministrador === 'function' && !ehAdministrador()) { showAlert('Só o Administrador pode resolver uma emissão manualmente.', '🚫'); return; }
        _nfJanela(ID_RES, 'Resolver manualmente', `
            <div class="nf-erro" style="display:block;margin-bottom:10px">Atenção: ao resolver manualmente, o SCTech <strong>deixa de acompanhar</strong> esta NF-e e libera emitir de novo com outro número.
            Se a SEFAZ já tiver gerado esta nota, <strong>a nota poderá ficar duplicada</strong>. Só faça isto depois de conferir a chave no portal da SEFAZ ou com seu contador.</div>
            <div class="form-group"><label for="nfr-motivo">Motivo (obrigatório)</label><textarea id="nfr-motivo" rows="3" placeholder="Ex.: conferi no portal: a nota não existe."></textarea></div>
            <div class="nf-erro" id="nfr-msg" hidden></div>
            <div class="nf-rodape">
                <button type="button" class="btn btn-outline" onclick="_nfFechar('${ID_RES}')">Cancelar</button>
                <button type="button" class="btn btn-danger" id="nfr-ok" onclick="NfeEnvio.confirmarResolver(${esc(JSON.stringify(pedidoId))}, ${esc(JSON.stringify(chave))})">Resolver manualmente</button>
            </div>`, 520);
    }
    async function confirmarResolver(pedidoId, chave) {
        if (typeof ehAdministrador === 'function' && !ehAdministrador()) return;
        const motivo = (document.getElementById('nfr-motivo') || {}).value || '';
        const msg = document.getElementById('nfr-msg');
        const erro = x => { if (msg) { msg.textContent = x; msg.hidden = false; } };
        if (motivo.trim().length < 5) { erro('Informe o motivo (pelo menos 5 caracteres).'); return; }
        recarregarPedidos();
        const t0 = tentativaDe(pedidoDe(pedidoId), chave);
        if (!t0) { erro(MSG_PEDIDO_MUDOU); return; }
        const pode = NfeEnvioCore.podeResolver(t0, Date.now());
        if (!pode.ok) { erro(pode.erro); return; }
        if (!await showConfirm('Resolver esta NF-e manualmente? Ela deixa de ser acompanhada e a nota pode ficar duplicada se a SEFAZ já a gerou.', '⚠️', 'Resolver', 'Cancelar')) return;
        recarregarPedidos();
        const ped = pedidoDe(pedidoId);
        const t = ped && tentativaDe(ped, chave);
        if (!t) { erro(MSG_PEDIDO_MUDOU); return; }
        const copia = JSON.stringify(t);
        const r = NfeEnvioCore.resolverManual(t, { motivo, usuario: typeof _nfQuem === 'function' ? _nfQuem() : '' }, Date.now());
        if (!r.ok) { erro(r.erro); return; }
        const antesLog = ped.nfe_log;
        ped.nfe_log = (Array.isArray(ped.nfe_log) ? ped.nfe_log : []).concat([{ em: t.resolucao.em, por: t.resolucao.por, chave: t.id,
            texto: 'NF-e nº ' + t.numero + ' (homologação) resolvida manualmente — ' + t.resolucao.motivo }]);
        if (!gravarPedido()) { if (antesLog === undefined) delete ped.nfe_log; else ped.nfe_log = antesLog; Object.keys(t).forEach(k => delete t[k]); Object.assign(t, JSON.parse(copia)); erro('Não foi possível guardar no navegador.'); return; }
        _nfFechar(ID_RES); _nfFechar(ID_DET);
        ultimoAviso = { tipo: 'aviso', texto: 'Emissão resolvida manualmente. Já é possível enviar de novo (será usado um número novo).' };
        refrescar();
    }

    return { emitir, htmlTentativa, buscarXml, baixarXml, verDanfe, registrarAutorizada, conciliar, bloco, ehNota, limparAviso, verificar, detalhes, resolver, confirmarResolver, MSG_PRODUCAO, VERSAO };
})();
