'use strict';
// XML generico dos grupos de imposto da NF-e (parte 2a): percorre as tags do grupo na ordem do XSD (NfeGruposCore.nos),
// emite so o que tem valor, aplica "tudo ou nada" dos conjuntos e nunca imprime zero por ausencia. Funcoes puras.
(function (raiz, fabrica) {
    if (typeof module === 'object' && module.exports) module.exports = fabrica(raiz);
    else raiz.NfeXmlImpostosCore = fabrica(raiz);
})(typeof self !== 'undefined' ? self : this, function (raiz) {

    const noNode = typeof module === 'object' && module.exports && typeof require === 'function';
    const G = () => (noNode ? require('./nfe-grupos-core.js') : raiz.NfeGruposCore);

    const tem = v => v !== undefined && v !== null && v !== '';
    const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const erro = (codigo, campo, mensagem) => ({ codigo, campo, mensagem });
    // rotulo do grupo nas mensagens: ICMS10 -> ICMS; IPITrib -> IPI; PISAliq -> PIS; ...
    const rotulo = nome => (/^ICMS/.test(nome) ? 'ICMS' : /^IPI/.test(nome) ? 'IPI' : /^COFINS/.test(nome) ? 'COFINS' : /^PIS/.test(nome) ? 'PIS' : nome);

    // valores: { tagXsd: valor } (dinheiro em centavos, taxa e quantidade em Number, enumeracao em string).
    // Devolve { xml, erros }; com erro o xml vem vazio.
    function grupoXml(nome, valores, opcoes) {
        const g = G();
        const nos = g.nos(nome);
        const v = valores || {};
        const rot = rotulo(nome);
        const erros = [];
        if (!nos.length) return { xml: '', erros: [erro('grupo_desconhecido', nome, rot + ': grupo ' + nome + ' desconhecido.')] };

        // conjuntos "tudo ou nada": ativo quando alguma tag do conjunto (inclusive dos internos) tem valor
        const ids = [];
        for (const n of nos) for (const id of n.conj) if (!ids.includes(id)) ids.push(id);
        const ativo = {};
        for (const id of ids) ativo[id] = nos.some(n => n.conj.includes(id) && tem(v[n.tag]));

        // escolhas (um ramo ou outro): cada ramo e um conjunto implicito, ativo quando alguma tag dele tem valor
        const escolhas = {};
        for (const n of nos) if (n.escolha) {
            const e = escolhas[n.escolha.id] = escolhas[n.escolha.id] || { ramos: {}, min: 0 };
            (e.ramos[n.escolha.ramo] = e.ramos[n.escolha.ramo] || []).push(n);
            if (n.min >= 1) e.min = 1;   // o mapa nao guarda o minimo da escolha: vale o das tags de seus ramos
        }
        const ramoAtivo = {};
        for (const id of Object.keys(escolhas)) {
            const e = escolhas[id];
            const ativos = Object.keys(e.ramos).filter(r => e.ramos[r].some(n => tem(v[n.tag])));
            const descr = Object.keys(e.ramos).map(r => e.ramos[r].map(n => n.tag).join(' + ')).join(' ou ');
            if (ativos.length > 1) erros.push(erro('formato', e.ramos[ativos[1]][0].tag, rot + ': informe só um dos modos no grupo ' + nome + ' (' + descr + '), não os dois.'));
            else if (!ativos.length && e.min) erros.push(erro('campo_obrigatorio', e.ramos[Object.keys(e.ramos)[0]][0].tag, rot + ': informe um dos modos no grupo ' + nome + ': ' + descr + '.'));
            ramoAtivo[id] = ativos.length === 1 ? ativos[0] : null;
        }

        let miolo = '';
        for (const n of nos) {
            const x = v[n.tag];
            if (!tem(x)) {
                if (n.min < 1) continue;
                if (n.escolha) {
                    if (ramoAtivo[n.escolha.id] === String(n.escolha.ramo)) erros.push(erro('conjunto_incompleto', n.tag, rot + ': o campo ' + n.tag + ' precisa ser informado junto com os demais do mesmo modo no grupo ' + nome + '.'));
                    continue;
                }
                const conj = n.conj.length ? n.conj[n.conj.length - 1] : null;
                if (conj === null) erros.push(erro('campo_obrigatorio', n.tag, rot + ': o campo ' + n.tag + ' é obrigatório no grupo ' + nome + '.'));
                else if (ativo[conj]) erros.push(erro('conjunto_incompleto', n.tag, rot + ': o campo ' + n.tag + ' precisa ser informado junto com os demais do mesmo conjunto no grupo ' + nome + '.'));
                continue;
            }
            if (/^TDec/.test(n.tipo || '') && !Number.isFinite(Number(x))) {
                erros.push(erro('formato', n.tag, rot + ': o campo ' + n.tag + ' não tem um valor numérico válido.'));
                continue;
            }
            if (n.opc && Number(x) === 0) {
                erros.push(erro('zero_nao_permitido', n.tag, rot + ': o campo ' + n.tag + ' não aceita zero; deixe em branco quando não se aplica.'));
                continue;
            }
            miolo += '<' + n.tag + '>' + esc(g.formatar(n.tipo, x)) + '</' + n.tag + '>';
        }
        if (erros.length) return { xml: '', erros };
        const envolver = opcoes && typeof opcoes.envolver === 'string' ? opcoes.envolver : nome;
        return { xml: envolver ? '<' + envolver + '>' + miolo + '</' + envolver + '>' : miolo, erros: [] };
    }

    // calculoIcms: resultado de NfeCalculoCore.calcularIcms ({ grupo, valores, extras, erros })
    function icmsXml(calculo) {
        if (!calculo || !calculo.grupo) return { xml: '', erros: [erro('grupo_desconhecido', 'ICMS', 'ICMS: grupo não escolhido.')] };
        if (calculo.erros && calculo.erros.length) return { xml: '', erros: calculo.erros };
        const r = grupoXml(calculo.grupo, calculo.valores);
        return r.erros.length ? r : { xml: '<ICMS>' + r.xml + '</ICMS>', erros: [] };
    }

    return { grupoXml, icmsXml };
});
