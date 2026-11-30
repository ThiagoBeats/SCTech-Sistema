'use strict';
// Nucleo da sincronia do cliente: o cadastro (db.clientes) e a fonte unica. Mudou nome, telefone,
// e-mail ou documento em qualquer tela, o plano diz o que atualizar nos registros ligados ao cliente;
// o endereco de obra so volta ao cadastro quando era o mesmo endereco do cliente.
// So funcoes puras — sem DOM, sem db global, sem localStorage.
(function (raiz) {

    const EC = (raiz && raiz.EnderecoCore) || (typeof require === 'function' ? require('./endereco-core.js') : null);

    const t = v => String(v == null ? '' : v).trim();
    const dig = v => String(v == null ? '' : v).replace(/\D/g, '');
    const norm = v => t(v).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').toLowerCase();
    const mesmoId = (a, b) => a != null && b != null && String(a) === String(b);
    const CHAVES_PARTES = ['cep', 'rua', 'numero', 'complemento', 'bairro', 'cidade', 'uf'];

    // Partes do endereco de um registro: com "rua" usa as partes; antigo (texto + cidade) vira Rua = texto.
    function partesDe(r, campoTexto) {
        r = r || {};
        if (r.rua !== undefined) return CHAVES_PARTES.reduce((o, k) => { o[k] = r[k] == null ? '' : r[k]; return o; }, {});
        return EC.partesDeRegistroAntigo(r[campoTexto || 'end'] || r.end || r.endereco || '', r.cidade);
    }
    function _partesVazias(p) { return !t(p && p.rua) && !t(p && p.numero) && !dig(p && p.cep); }

    // Dois enderecos sao o mesmo quando o texto montado e a cidade batem (sem diferenca de caixa/acento);
    // UF e CEP so contam quando os dois lados os tem.
    function mesmoEndereco(a, b) {
        if (!a || !b || _partesVazias(a) || _partesVazias(b)) return false;
        if (norm(EC.textoEndereco(a)) !== norm(EC.textoEndereco(b))) return false;
        if (norm(a.cidade) !== norm(b.cidade)) return false;
        if (t(a.uf) && t(b.uf) && norm(a.uf) !== norm(b.uf)) return false;
        if (dig(a.cep) && dig(b.cep) && dig(a.cep) !== dig(b.cep)) return false;
        return true;
    }
    // Chave estrita (para saber se o endereco do cadastro mudou).
    function _chaveEndereco(p) {
        return [norm(EC.textoEndereco(p)), norm(p.cidade), norm(p.uf), dig(p.cep)].join('|');
    }

    function _setPartes(partes, prefixo, campoTexto) {
        const o = {};
        CHAVES_PARTES.forEach(k => { o[prefixo + k] = k === 'cep' ? dig(partes[k]).slice(0, 8) : (partes[k] == null ? '' : partes[k]); });
        o[campoTexto] = EC.textoEndereco(partes);
        return o;
    }

    // Mesma mascara do app: 10 ou 11 digitos viram (DD) NNNN-NNNN / (DD) NNNNN-NNNN; o resto fica como digitado.
    function formatarTel(v) {
        const d = dig(v);
        if (d.length === 11) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
        if (d.length === 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
        return t(v);
    }

    // Cliente de um registro antigo (sem id): nome unico no cadastro (sem homonimo) E mesmo telefone; senao null.
    function clienteDoRegistro({ clienteId, nome, tel, db }) {
        const lista = (db && db.clientes) || [];
        if (clienteId != null) return lista.find(c => mesmoId(c.id, clienteId)) || null;
        if (!t(nome)) return null;
        const mesmos = lista.filter(c => norm(c.nome) === norm(nome));
        return mesmos.length === 1 && dig(mesmos[0].tel) === dig(tel) ? mesmos[0] : null;
    }

    function campoMudou(campo, a, b) {
        if (campo === 'tel' || campo === 'cpf') return dig(a) !== dig(b);
        if (campo === 'email') return norm(a) !== norm(b);
        return t(a) !== t(b);
    }
    // Quais dados do cadastro mudaram: subconjunto de ['nome','tel','email','cpf','endereco'].
    function camposAlterados(antes, depois) {
        const r = [];
        ['nome', 'tel', 'email', 'cpf'].forEach(k => { if (campoMudou(k, antes && antes[k], depois && depois[k])) r.push(k); });
        if (_chaveEndereco(partesDe(antes)) !== _chaveEndereco(partesDe(depois))) r.push('endereco');
        return r;
    }
    const ROTULOS = { nome: 'Nome', tel: 'Telefone', email: 'E-mail', cpf: 'Documento', endereco: 'Endereço' };
    function rotuloDosCampos(campos) {
        const l = (campos || []).map(c => ROTULOS[c]).filter(Boolean);
        if (!l.length) return '';
        return l.length === 1 ? l[0] + ' alterado' : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1] + ' alterados';
    }

    function _pedidoRealizado(p) {
        const s = norm(p && p.status);
        return s === 'instalado' || s === 'faturado' || s.indexOf('aguardando financeiro') === 0;
    }
    function _medPendente(m) {
        const s = norm(m && m.status);
        return s !== 'realizado' && s !== 'cancelado';
    }
    function _crAberta(c) { return !!c && c.status !== 'Pago' && c.status !== 'Cancelado'; }

    // Registro antigo (sem id do cliente): so casa pelo nome antigo exato E o mesmo telefone antigo,
    // e so quando nenhum outro cliente tem o mesmo nome (senao e ambiguo e nao se mexe).
    function _casaPorNome(nomeReg, telReg, antes, db) {
        if (!t(antes.nome) || norm(nomeReg) !== norm(antes.nome) || dig(telReg) !== dig(antes.tel)) return false;
        return !(db.clientes || []).some(c => !mesmoId(c.id, antes.id) && norm(c.nome) === norm(antes.nome));
    }

    function _instProprio(p) {
        if (p.inst_rua !== undefined) {
            return partesDe({ rua: p.inst_rua, numero: p.inst_numero, complemento: p.inst_complemento,
                bairro: p.inst_bairro, cidade: p.inst_cidade, uf: p.inst_uf, cep: p.inst_cep });
        }
        return t(p.inst_endereco) ? EC.partesDeRegistroAntigo(p.inst_endereco, p.inst_cidade) : null;
    }

    // -> [{ chave, id, set }]: o que muda em cada registro ligado ao cliente.
    function planoDeSincronia({ clienteAntes, clienteDepois, db }) {
        const antes = clienteAntes || {}, depois = clienteDepois || {}, base = db || {};
        const plano = [];
        const mudou = { nome: campoMudou('nome', antes.nome, depois.nome), tel: campoMudou('tel', antes.tel, depois.tel),
            email: campoMudou('email', antes.email, depois.email), cpf: campoMudou('cpf', antes.cpf, depois.cpf) };
        const pAntes = partesDe(antes), pDepois = partesDe(depois);
        const endMudou = _chaveEndereco(pAntes) !== _chaveEndereco(pDepois);
        if (!mudou.nome && !mudou.tel && !mudou.email && !mudou.cpf && !endMudou) return plano;
        const diferente = (reg, campo, valor) => !(campo in reg) || t(reg[campo]) !== t(valor);
        const add = (chave, id, set) => { if (Object.keys(set).length) plano.push({ chave, id, set }); };
        const pedidosDoCliente = new Set((base.pedidos || []).filter(p => mesmoId(p.clienteId, antes.id)).map(p => String(p.id)));

        // Medicoes
        (base.medicoes || []).forEach(m => {
            const ligada = m.clienteId != null ? mesmoId(m.clienteId, antes.id) : _casaPorNome(m.clienteNome, m.clienteTel, antes, base);
            if (!ligada) return;
            const set = {};
            if (mudou.nome && diferente(m, 'clienteNome', depois.nome)) set.clienteNome = t(depois.nome);
            if (mudou.tel && diferente(m, 'clienteTel', depois.tel)) set.clienteTel = t(depois.tel);
            if (mudou.email && 'clienteEmail' in m && diferente(m, 'clienteEmail', depois.email)) set.clienteEmail = t(depois.email);
            if (mudou.cpf && 'clienteCpf' in m && diferente(m, 'clienteCpf', depois.cpf)) set.clienteCpf = t(depois.cpf);
            if (m.clienteId == null && Object.keys(set).length) set.clienteId = antes.id;   // casou com certeza: passa a apontar para o cliente
            if (endMudou && _medPendente(m) && mesmoEndereco(partesDe(m, 'endereco'), pAntes)) Object.assign(set, _setPartes(pDepois, '', 'endereco'));
            add('sc_med', m.id, set);
        });

        // Pedidos (nome) e instalacoes ainda nao realizadas (endereco)
        (base.pedidos || []).forEach(p => {
            if (!mesmoId(p.clienteId, antes.id)) return;
            const set = {};
            if (mudou.nome && diferente(p, 'clienteNome', depois.nome)) set.clienteNome = t(depois.nome);
            if (endMudou && !_pedidoRealizado(p)) {
                const proprio = _instProprio(p);
                if (proprio && mesmoEndereco(proprio, pAntes)) Object.assign(set, _setPartes(pDepois, 'inst_', 'inst_endereco'));
            }
            add('sc_ped', p.id, set);
        });

        // Contas a receber em aberto: o nome. As pagas/canceladas guardam o nome historico.
        if (mudou.nome) (base.contas_receber || []).forEach(c => {
            if (!_crAberta(c)) return;
            const ligada = c.cliente_id != null ? mesmoId(c.cliente_id, antes.id)
                : c.pedido_id != null && pedidosDoCliente.has(String(c.pedido_id));
            if (ligada && diferente(c, 'cliente_nome', depois.nome)) add('sc_cr', c.id, { cliente_nome: t(depois.nome) });
        });
        return plano;
    }

    // Dados do registro de agendamento no formato do cadastro (endereco em partes, ou undefined sem endereco proprio).
    function _registro(origem, r) {
        r = r || {};
        const base = { nome: r.clienteNome, tel: r.clienteTel, email: r.clienteEmail, cpf: r.clienteCpf };
        if (origem === 'medicao') {
            base.endereco = r.rua !== undefined || t(r.endereco) ? partesDe(r, 'endereco') : undefined;
        } else {
            const inst = _instProprio(r);
            base.endereco = inst && !_partesVazias(inst) ? inst : undefined;
        }
        return base;
    }

    // O registro (medicao, instalacao ou pedido) foi editado: o que vai para o cadastro e dele para o resto.
    // -> { clienteSet, propagar, campos }. Contato (nome/tel/email/documento) vai sempre que mudou na edicao;
    // endereco so quando o endereco ANTES da edicao era o do cliente (endereco de obra fica no agendamento).
    // semEndereco: o usuario disse que o endereco e so desta obra -> o cadastro nao recebe endereco.
    function deAgendamento({ origem, registroAntes, registroDepois, cliente, db, semEndereco }) {
        const antes = _registro(origem, registroAntes), depois = _registro(origem, registroDepois);
        const cli = cliente || {}, base = db || {};
        const clienteSet = {};
        ['nome', 'tel', 'email', 'cpf'].forEach(k => {
            if (depois[k] === undefined || !campoMudou(k, antes[k], depois[k])) return;
            if (!campoMudou(k, cli[k], depois[k])) return;           // o cadastro ja esta assim
            if (!t(depois[k])) return;                               // campo esvaziado no agendamento nunca apaga o cadastro
            if (k === 'cpf' && dig(depois.cpf) && (base.clientes || []).some(c => !mesmoId(c.id, cli.id) && dig(c.cpf) === dig(depois.cpf))) return;   // documento de outro cliente
            clienteSet[k] = k === 'tel' ? formatarTel(depois[k]) : t(depois[k]);
        });
        const pCli = partesDe(cli);
        // Instalacao sem endereco proprio seguia o do cliente: o "antes" era o do cliente.
        const endAntes = antes.endereco || (origem !== 'medicao' ? pCli : undefined);
        if (!semEndereco && depois.endereco && endAntes && _chaveEndereco(endAntes) !== _chaveEndereco(depois.endereco) && mesmoEndereco(endAntes, pCli)) {
            const p = depois.endereco;
            CHAVES_PARTES.forEach(k => { clienteSet[k] = k === 'cep' ? dig(p[k]).slice(0, 8) : (p[k] == null ? '' : p[k]); });
            clienteSet.end = EC.textoEndereco(p);
        }
        // So completou a cidade que faltava (mesmo endereco): nao e "outro endereco", nao precisa perguntar.
        const soCidade = !!(depois.endereco && endAntes && !t(endAntes.cidade) && t(depois.endereco.cidade)
            && norm(EC.textoEndereco(endAntes)) === norm(EC.textoEndereco(depois.endereco)));
        const campos = ['nome', 'tel', 'email', 'cpf'].filter(k => k in clienteSet);
        if ('rua' in clienteSet) campos.push('endereco');
        const propagar = campos.length ? planoDeSincronia({ clienteAntes: cli, clienteDepois: Object.assign({}, cli, clienteSet), db: base }) : [];
        return { clienteSet, propagar, campos, soCidade };
    }

    const api = { clienteDoRegistro, formatarTel, planoDeSincronia, deAgendamento, mesmoEndereco, camposAlterados, rotuloDosCampos, partesDe };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.ClienteSync = api;

})(typeof window !== 'undefined' ? window : null);
