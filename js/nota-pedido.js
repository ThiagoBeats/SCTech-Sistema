'use strict';
// Conferencia "Emitir nota fiscal — Pedido #N": divide o pedido em NF-e (pecas + acessorios) e NFS-e (mao de obra).
// A NF-e NAO e transmitida nesta etapa (o botao de envio fica sempre desligado). Calculos: NotaPedidoCore.
const NotaPedido = (() => {
    const ID = 'nota-pedido';
    const esc = s => (typeof _nfEsc === 'function' ? _nfEsc(s) : escapeHtml(String(s == null ? '' : s)));
    const soDig = s => String(s == null ? '' : s).replace(/\D/g, '');
    const v = id => { const e = document.getElementById(id); return e ? e.value : ''; };
    const brl = c => (c < 0 ? '-R$ ' : 'R$ ') + (Math.abs(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const MSG_SEM_PRODUTO = 'Este pedido não tem produtos: não há NF-e.';
    const MSG_SEM_SERVICO = 'Este pedido não tem mão de obra/instalação: não há NFS-e.';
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
        const bloq = m.bloqueios.length
            ? `<div id="np-bloqueios" style="color:#F43927;font-size:13px;margin-top:8px"><strong>Antes de emitir a NF-e:</strong><ul class="nf-falta">${m.bloqueios.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>`
            : (m.linhas.length ? '<div id="np-bloqueios-ok" style="font-size:13px;margin-top:8px">✔ Nada bloqueia a NF-e.</div>' : '');
        corpo.innerHTML = tabela(m) + bloq;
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
            <div id="np-nfe-corpo"></div>
            <div class="nf-rodape" style="margin-top:8px">
                <button type="button" class="btn btn-success" id="np-enviar-nfe" disabled>Enviar NF-e à SEFAZ</button>
                <span id="np-aviso-envio" style="font-size:13px">O envio da NF-e à SEFAZ entra na próxima etapa.</span>
            </div>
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
        atualizar();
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

    return { abrir, atualizar, abrirNfse };
})();
