'use strict';
// Nucleo da DPS da NFS-e (Emissor Nacional): dados do pedido/empresa/cliente -> discriminacao + XML da DPS.
// So funcoes puras — sem DOM, sem db, sem rede. Layout: docs/superpowers/specs/2026-11-30-nfse-nacional-pesquisa.md (secoes 4 e 9).
// O XML sai SEM Signature: quem assina e o servidor local (entrega 3). Nada de aliquota inventada: o que a configuracao
// nao fornece e omitido (onde a regra permite) ou vira pendencia que bloqueia a emissao.
(function (raiz) {

    const cfg = typeof require === 'function' ? require('./nfse-config-core.js') : raiz.NfseConfigCore;
    const fisc = typeof require === 'function' ? require('./fiscal-core.js') : raiz.FiscalCore;
    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    const ibs = typeof require === 'function' ? require('./nfse-ibscbs-core.js') : raiz.NfseIbscbsCore;

    const VER_APLIC = 'SCTech-1.0';
    const LIMITE_DESC = 1000;
    const t = v => String(v == null ? '' : v).trim();
    const soDig = v => String(v == null ? '' : v).replace(/\D/g, '');
    const cent = v => Math.round((Number(v) || 0) * 100 + (Number(v) < 0 ? -1e-9 : 1e-9));
    const brl = c => { const a = Math.abs(c); return String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + String(a % 100).padStart(2, '0'); };
    const dinheiro = c => (c < 0 ? '-R$ ' : 'R$ ') + brl(c);
    const metros = v => { const n = Number(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(n) && n > 0 ? n.toFixed(2).replace('.', ',') : ''; };
    const dec2 = c => (c < 0 ? '-' : '') + Math.floor(Math.abs(c) / 100) + '.' + String(Math.abs(c) % 100).padStart(2, '0');
    const pct2 = v => (Math.round(Number(v) * 100) / 100).toFixed(2);   // TSDec1V2 (2.00) / percentuais

    const esc = s => String(s == null ? '' : s)
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    // ---------- CPF / CNPJ ----------
    function cpfValido(d) {
        if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
        for (let n = 9; n <= 10; n++) {
            let s = 0;
            for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
            if ((s * 10 % 11) % 10 !== Number(d[n])) return false;
        }
        return true;
    }
    // CNPJ numerico ou alfanumerico (regra oficial da Receita). A NFS-e Nacional aceitar letras no TSCnpj/Id da DPS: NAO CONFIRMADO.
    const cnpjValido = d => CC.valido(d);

    // ---------- valores por ambiente ----------
    // O pedido nao guarda preco por ambiente: o total dele soma o valor do tecido de cada ambiente
    // (soma de tecidos[].total_material, a mesma conta de salvarPedido) + acessorios + mao de obra - desconto.
    // A proposta impressa nao mostra preco por ambiente (so o total e o desconto); a descricao usa a conta do pedido.
    function valorDoAmbiente(a) {
        const tec = (a && a.tecidos) || [];
        if (tec.length) return tec.reduce((s, x) => s + (Number(x && x.total_material) || 0), 0);
        return Number(a && a.total_material) || 0;
    }
    const totalPedido = p => cent(p && p.valor);

    // Ambientes do pedido: usa o normalizador do proprio sistema (app.js) quando existe, que tambem converte o pedido legado
    // de ambiente unico (sem `ambientes`); nos testes (Node) usa a copia da regra do legado.
    function ambientesDoPedido(p) {
        p = p || {};
        if (typeof normalizarAmbientes === 'function') { try { return normalizarAmbientes(p) || []; } catch (e) { /* cai na copia */ } }
        if (p.ambientes && p.ambientes.length) return p.ambientes.filter(Boolean);
        if (p.tecidoId || p.largura) {
            return [{ amb: p.amb || '', largura: p.largura || 0, altura: p.altura || 0,
                tecidos: [{ total_material: p.total_material || Math.max(0, (p.valor || 0) - (p.maoObra || 0)) }] }];
        }
        return [];
    }

    // ---------- discriminacao ----------
    // Texto do servico: descricao padrao + uma linha por ambiente + linhas de diferenca + "Pedido #id".
    // Tudo em centavos. A soma das linhas de valor bate com o total do pedido (a nota sai com o total do pedido).
    // Diferenca de 1 centavo (arredondamento de cada ambiente) entra na ultima linha de ambiente; so >= 2 centavos vira "Ajuste do pedido".
    function discriminacao(pedido, fiscal) {
        const p = pedido || {};
        const f = fiscal || {};
        const total = totalPedido(p);
        const ambs = ambientesDoPedido(p).filter(Boolean);
        const linhasAmb = ambs.map(a => {
            const pers = a.produto_tipo === 'persiana';
            const pe = (pers && a.persiana) || {};
            return { nome: t(a.amb), larg: metros(pers && pe.largura != null ? pe.largura : a.largura), alt: metros(pers && pe.altura != null ? pe.altura : a.altura), c: cent(valorDoAmbiente(a)),
                pers, modelo: t(pe.modelo), qtd: Number(pe.quantidade) || 1 };
        });
        // Persiana: "Persiana {modelo} {ambiente} — {L} m × {A} m — {qtd} un — R$ {total}".
        const textoPersiana = l => 'Persiana' + (l.modelo ? ' ' + l.modelo : '') + (l.nome ? ' ' + l.nome : '') + (l.larg ? ' — ' + l.larg + ' m' + (l.alt ? ' × ' + l.alt + ' m' : '') : '') + ' — ' + l.qtd + ' un — ' + dinheiro(l.c);
        const textoAmb = l => l.pers ? textoPersiana(l) : 'Cortina' + (l.nome ? ' ' + l.nome : '') + (l.larg ? ' — ' + l.larg + ' m' + (l.alt ? ' × ' + l.alt + ' m' : '') : '') + ' — ' + dinheiro(l.c);
        const dif = [];
        let somaAmb = linhasAmb.reduce((s, l) => s + l.c, 0);
        if (linhasAmb.length) {
            const inst = cent(p.maoObra), ac = cent(p.total_acessorios != null ? p.total_acessorios : (p.itens || []).reduce((s, i) => s + (Number(i && i.subtotal) || 0), 0));
            const desc = cent(p.desconto_valor);
            const dc = total - (somaAmb + ac + inst - desc);
            if (Math.abs(dc) === 1) { linhasAmb[linhasAmb.length - 1].c += dc; somaAmb += dc; }
            if (ac > 0) dif.push('Acessórios — ' + dinheiro(ac));
            if (inst > 0) dif.push('Instalação — ' + dinheiro(inst));
            if (desc > 0) dif.push('Desconto — ' + dinheiro(-desc));
            const resto = total - (somaAmb + ac + inst - desc);
            if (resto !== 0) dif.push('Ajuste do pedido — ' + dinheiro(resto));
        } else if (total > 0) {
            dif.push('Serviços do pedido — ' + dinheiro(total));
        }
        const cab = t(f.servico && f.servico.descricao_padrao) || (f.descricao_padrao ? t(f.descricao_padrao) : '');
        const rod = 'Pedido #' + (p.id == null ? '' : p.id);
        const monta = linhas => [cab].concat(linhas, dif, [rod]).filter(Boolean).join('\n');
        let texto = monta(linhasAmb.map(textoAmb));
        if (texto.length > LIMITE_DESC && linhasAmb.length) {
            const rotuloResumo = linhasAmb.every(l => l.pers) ? 'Persianas' : linhasAmb.some(l => l.pers) ? 'Ambientes' : 'Cortinas';
            texto = monta([rotuloResumo + ' — ' + linhasAmb.length + (linhasAmb.length === 1 ? ' ambiente' : ' ambientes') + ' — ' + dinheiro(somaAmb)]);
        }
        return texto;
    }

    // ---------- data/hora ----------
    // dhEmi com fuso fixo -03:00 (horario de Brasilia): converte o instante, nao depende do fuso do computador.
    function dataHora(agora) {
        const d = agora instanceof Date && !isNaN(agora) ? agora : new Date();
        // -3h: horario de Brasilia; -2 min: margem contra relogio do PC adiantado (a Receita rejeita dhEmi no futuro, E0008)
        const l = new Date(d.getTime() - 3 * 3600 * 1000 - 2 * 60 * 1000);
        const p2 = n => String(n).padStart(2, '0');
        const dia = l.getUTCFullYear() + '-' + p2(l.getUTCMonth() + 1) + '-' + p2(l.getUTCDate());
        return { dh: dia + 'T' + p2(l.getUTCHours()) + ':' + p2(l.getUTCMinutes()) + ':' + p2(l.getUTCSeconds()) + '-03:00', dia };
    }

    // ---------- tomador ----------
    // Dados do tomador: do cadastro do cliente / instalacao do pedido (mesma logica da nota manual), com ajustes digitados na tela.
    function tomadorDoPedido(pedido, cliente, empresa, ajustes) {
        const dn = fisc.dadosNotaDoPedido({ pedido, cliente, empresa, tipo: 'nfse' }).tomador;
        const a = ajustes || {};
        const pega = (k, base) => (a[k] !== undefined && a[k] !== null ? t(a[k]) : t(base)).replace(/\s*[\r\n]+\s*/g, ' ');
        return {
            nome: pega('nome', dn.nome), doc: CC.normalizar(a.doc !== undefined ? a.doc : dn.doc), email: pega('email', dn.email),
            cep: soDig(a.cep !== undefined ? a.cep : dn.cep), rua: pega('rua', dn.rua), numero: pega('numero', dn.numero),
            complemento: pega('complemento', dn.complemento), bairro: pega('bairro', dn.bairro),
            cidade: pega('cidade', dn.cidade), uf: pega('uf', dn.uf).toUpperCase()
        };
    }

    // ---------- substituicao (grupo subst da DPS) ----------
    // Tabela oficial do cMotivo da substituicao. Nada vem preselecionado: quem escolhe e o usuario/contador.
    const MOTIVOS_SUBSTITUICAO = [
        { cod: '01', texto: 'Desenquadramento de NFS-e do Simples Nacional' },
        { cod: '02', texto: 'Enquadramento de NFS-e no Simples Nacional' },
        { cod: '03', texto: 'Inclusão Retroativa de Imunidade/Isenção para NFS-e' },
        { cod: '04', texto: 'Exclusão Retroativa de Imunidade/Isenção para NFS-e' },
        { cod: '05', texto: 'Rejeição de NFS-e pelo tomador ou pelo intermediário se responsável pelo recolhimento do tributo' },
        { cod: '99', texto: 'Outros' }
    ];
    const MSG_CARACTERES_SUBST = 'Substituição: troque os caracteres especiais (ex.: travessão “–”, aspas curvas, emojis) por caracteres comuns.';
    const RE_CHAVE_NFSE = /^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/;

    // ---------- DPS ----------
    // montarDps({ pedido, cliente, empresa, fiscal, numero, agora, tomadorIbge, localIbge, tomador, discriminacao })
    //  -> { ok:true, id, xml, avisos, numero, serie, ibgeAjuste } | { ok:false, erros:[texto] }
    //  valor: centavos (opcional); ausente = total do pedido. Com a NF-e ligada a tela passa so o valor do servico.
    //  fiscal: sc_empresa.fiscal SALVO. tomador/discriminacao: ajustes feitos na tela (so desta nota).
    //  Valida a configuracao fiscal (sem o certificado, que a tela e o servidor conferem).
    function montarDps(o) {
        o = o || {};
        const pedido = o.pedido || {}, empresa = o.empresa || {};
        const erros = [];
        const f0 = cfg.normalizar(o.fiscal);
        const chk = cfg.validar(f0, { certificado: { valido_ate: '9999-12-31' } });
        chk.faltando.forEach(x => erros.push(x));

        // prestador
        const docEmp = CC.normalizar(empresa.cnpj);
        let tipoInsc = '';
        if (docEmp.length === 14) { tipoInsc = '2'; if (!cnpjValido(docEmp)) erros.push('Dados da Empresa: o CNPJ não é válido.'); }
        else if (docEmp.length === 11 && CC.tipoDoc(docEmp) === 'cpf') { tipoInsc = '1'; if (!cpfValido(docEmp)) erros.push('Dados da Empresa: o CPF não é válido.'); }
        else if (CC.tipoDoc(docEmp) === 'cnpj') erros.push('Dados da Empresa: o CNPJ não é válido (deve ter 14 caracteres).');
        else erros.push('Dados da Empresa: informe o CNPJ do prestador.');

        // valor
        const total = o.valor != null ? Math.max(0, Math.round(Number(o.valor) || 0)) : totalPedido(pedido);
        if (!(total > 0)) erros.push('O pedido não tem valor para emitir a nota.');

        // numeracao
        const serieN = /^\d{1,5}$/.test(f0.dps.serie) ? Number(f0.dps.serie) : NaN;
        const numero = o.numero != null ? o.numero : f0.dps.proximo_numero;
        if (!Number.isInteger(numero) || numero < 1 || numero > 999999999999999) erros.push('Numeração da DPS: número inválido.');

        // tomador
        const tom = tomadorDoPedido(pedido, o.cliente, empresa, o.tomador);
        if (!tom.nome) erros.push('Tomador: informe o nome.');
        if (tom.doc.length === 11 && CC.tipoDoc(tom.doc) === 'cpf') { if (!cpfValido(tom.doc)) erros.push('Tomador: o CPF não é válido.'); }
        else if (tom.doc.length === 14) { if (!cnpjValido(tom.doc)) erros.push('Tomador: o CNPJ não é válido.'); }
        else if (CC.tipoDoc(tom.doc) === 'cnpj') erros.push('Tomador: o CNPJ não é válido (deve ter 14 caracteres).');
        else erros.push('Tomador: informe o CPF ou o CNPJ.');
        const tIbge = soDig(o.tomadorIbge);
        if (!/^\d{8}$/.test(tom.cep)) erros.push('Tomador: informe o CEP (8 dígitos).');
        if (!/^\d{7}$/.test(tIbge)) erros.push('Tomador: o código IBGE da cidade vem do CEP; confira o CEP e busque o endereço.');
        if (!tom.rua) erros.push('Tomador: informe a rua.');
        if (!tom.numero) erros.push('Tomador: informe o número (ou S/N).');
        if (!tom.bairro) erros.push('Tomador: informe o bairro.');
        if (tom.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(tom.email)) erros.push('Tomador: o e-mail não parece válido.');
        if (tom.email.length > 80) erros.push('Tomador: o e-mail passa de 80 caracteres.');
        // Limites de tamanho do XSD. So o e-mail (80) esta na pesquisa; os demais sao os do layout nacional (conferir no XSD na entrega 3).
        [['nome', 300, 'o nome'], ['rua', 255, 'a rua'], ['numero', 60, 'o número'], ['complemento', 156, 'o complemento'], ['bairro', 60, 'o bairro']].forEach(([k, max, rot]) => {
            if (tom[k].length > max) erros.push('Tomador: ' + rot + ' passa de ' + max + ' caracteres.');
        });
        if (f0.inscricao_municipal.length > 15) erros.push('Inscrição municipal da empresa: passa de 15 caracteres.');

        // local da prestacao
        const ibgeEmp = f0.municipio_ibge;
        const localIbge = f0.local_prestacao === 'empresa' ? ibgeEmp : (soDig(o.localIbge) || tIbge);
        if (!/^\d{7}$/.test(localIbge)) erros.push('Serviço: não foi possível definir o município do local da prestação.');

        // discriminacao
        const desc = o.discriminacao != null ? String(o.discriminacao).replace(/\r\n?/g, '\n').trim() : discriminacao(pedido, f0);
        if (!desc) erros.push('Serviço: a discriminação não pode ficar vazia.');
        if (desc.length > LIMITE_DESC) erros.push('Serviço: a discriminação passa de ' + LIMITE_DESC + ' caracteres (' + desc.length + ').');

        // substituicao: valida junto com o resto (nada e presumido; o motivo e escolhido pelo usuario)
        let subst = null;
        if (o.substituicao) {
            const sb = o.substituicao;
            const chS = String(sb.chave == null ? '' : sb.chave).trim().toUpperCase();
            const cM = String(sb.cMotivo == null ? '' : sb.cMotivo).trim();
            const xM = String(sb.xMotivo == null ? '' : sb.xMotivo).replace(/[\t\r\n]+/g, ' ').trim();
            if (!RE_CHAVE_NFSE.test(chS)) erros.push('Substituição: a chave da NFS-e a substituir é inválida.');
            if (!MOTIVOS_SUBSTITUICAO.some(m => m.cod === cM)) erros.push('Substituição: escolha o motivo.');
            else if (cM === '99' && !xM) erros.push('Substituição: com o motivo "Outros" a justificativa é obrigatória (15 a 255 caracteres).');
            else if (xM && (xM.length < 15 || xM.length > 255)) erros.push('Substituição: a justificativa deve ter de 15 a 255 caracteres.');
            else if (/[^ -ÿ]/.test(xM)) erros.push(MSG_CARACTERES_SUBST);
            subst = { chave: chS, cMotivo: cM, xMotivo: xM };
        }
        const { dh, dia } = dataHora(o.agora);
        const avisos = [];
        if (erros.length) return { ok: false, erros };

        // ajuste por municipio (codigo municipal, aliquota, retencao) pelo municipio do local da prestacao
        const f = cfg.aplicarMunicipio(f0, localIbge);
        // O ajuste do municipio pode mudar as regras (ex.: ME-EPP passa a ter ISS retido e a aliquota vira obrigatoria): valida de novo a config efetiva.
        if (f.por_municipio.some(m => m.ibge === localIbge)) {
            const ef = cfg.validar(f, { certificado: { valido_ate: '9999-12-31' } }).faltando;
            if (ef.length) return { ok: false, erros: ef.map(m => 'Ajuste do município ' + localIbge + ': ' + m) };
        }
        const r = cfg.regras(f);
        const amb = f.ambiente === 'producao' ? '1' : '2';
        const id = 'DPS' + ibgeEmp + tipoInsc + docEmp.padStart(14, '0') + String(serieN).padStart(5, '0') + String(numero).padStart(15, '0');

        const x = [];
        const el = (n, v) => '<' + n + '>' + esc(v) + '</' + n + '>';
        x.push('<?xml version="1.0" encoding="UTF-8"?>');
        x.push('<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">');
        x.push('<infDPS Id="' + id + '">');
        x.push(el('tpAmb', amb), el('dhEmi', dh), el('verAplic', VER_APLIC), el('serie', String(serieN)), el('nDPS', String(numero)),
            el('dCompet', dia), el('tpEmit', '1'), el('finNFSe', '0'), el('cLocEmi', ibgeEmp));
        if (subst) x.push('<subst>' + el('chSubstda', subst.chave) + el('cMotivo', subst.cMotivo) + (subst.xMotivo ? el('xMotivo', subst.xMotivo) : '') + '</subst>');
        // prestador
        let reg = el('opSimpNac', f.op_simples);
        if (r.regApTribSN === 'obrigatorio') reg += el('regApTribSN', f.reg_ap_trib_sn);
        reg += el('regEspTrib', f.reg_esp_trib);
        x.push('<prest>' + el(tipoInsc === '2' ? 'CNPJ' : 'CPF', docEmp.padStart(tipoInsc === '2' ? 14 : 11, '0'))
            + (f.inscricao_municipal ? el('IM', f.inscricao_municipal) : '') + '<regTrib>' + reg + '</regTrib></prest>');
        // tomador
        x.push('<toma>' + el(tom.doc.length === 14 ? 'CNPJ' : 'CPF', tom.doc) + el('xNome', tom.nome)
            + '<end><endNac>' + el('cMun', tIbge) + el('CEP', tom.cep) + '</endNac>' + el('xLgr', tom.rua) + el('nro', tom.numero)
            + (tom.complemento ? el('xCpl', tom.complemento) : '') + el('xBairro', tom.bairro) + '</end>'
            + (tom.email ? el('email', tom.email) : '') + '</toma>' + el('indDest', '0'));
        // servico
        x.push('<serv><locPrest>' + el('cLocPrestacao', localIbge) + '</locPrest><cServ>' + el('cTribNac', f.servico.c_trib_nac)
            + (f.servico.c_trib_mun ? el('cTribMun', f.servico.c_trib_mun) : '')
            + (f.servico.c_nbs ? el('cNBS', f.servico.c_nbs) : '') + el('xDescServ', desc) + '</cServ></serv>');   // 1.02: cNBS antes de xDescServ
        // valores e tributos
        let trib = '<tribMun>' + el('tribISSQN', '1') + el('tpRetISSQN', r.retencaoPermitida ? f.iss.tp_ret : '1');
        if (r.aliquota !== 'proibida' && f.iss.aliquota != null) trib += el('pAliq', pct2(f.iss.aliquota));
        trib += '</tribMun>';
        const fed = tribFed(f, r, total);
        if (fed) trib += fed;
        if (r.totTrib === 'p_sn') trib += '<totTrib>' + el('pTotTribSN', pct2(f.tot_trib.p_sn)) + '</totTrib>';
        else if (r.totTrib === 'ind0') trib += '<totTrib>' + el('indTotTrib', '0') + '</totTrib>';
        else trib += '<totTrib><pTotTrib>' + el('pTotTribFed', pct2(f.tot_trib.fed)) + el('pTotTribEst', pct2(f.tot_trib.est)) + el('pTotTribMun', pct2(f.tot_trib.mun)) + '</pTotTrib></totTrib>';
        x.push('<valores><vServPrest>' + el('vServ', dec2(total)) + '</vServPrest><trib>' + trib + '</trib></valores>');
        // IBS/CBS (leiaute 1.02): quem decide se o grupo vai e se esta valido e o nucleo; dCompet e o mesmo dia escrito em <dCompet>
        const ib = ibs.avaliar({ fiscal: f, dCompet: dia });
        ib.avisos.forEach(a => avisos.push(a));
        if (ib.erros.length) return { ok: false, erros: ib.erros.slice() };
        if (ib.grupo) {
            x.push('<IBSCBS>' + (ib.grupo.cIndOp ? el('cIndOp', ib.grupo.cIndOp) : '')
                + '<valores><trib>' + el('CST', ib.grupo.cst) + el('cClassTrib', ib.grupo.cClassTrib) + '</trib></valores></IBSCBS>');
        }
        x.push('</infDPS>', '</DPS>');
        return { ok: true, id, xml: x.join(''), avisos, numero, serie: String(serieN), ibgeAjuste: localIbge, ambiente: f.ambiente,
            ibscbs: { vai: ib.vai, obrigatorio: ib.obrigatorio, grupo: ib.grupo },
            ...(subst ? { substitui: { chave: subst.chave, cMotivo: subst.cMotivo, xMotivo: subst.xMotivo } } : {}) };
    }

    // Valores em reais (centavos, 2 casas) de PIS/COFINS e retencoes federais: as aliquotas/retencoes da config sao % do servico.
    // So nao optante (a config limpa o resto). Devolve null quando nao se aplica.
    function valoresFederais(f, r, total) {
        if (r.tribFed === 'proibido' || f.op_simples !== '1' || !f.pis_cofins.usar) return null;
        const pc = f.pis_cofins;
        // inteiros: centavos x aliquota em centesimos de % (2 casas), arredondando meio-centavo para cima
        const de = p => { if (!(p != null && p > 0)) return 0; const bp = Math.round(p * 100); return Math.floor((total * bp + 5000) / 10000); };
        return { pis: pc.cst !== '00' ? de(pc.aliq_pis) : 0, cofins: pc.cst !== '00' ? de(pc.aliq_cofins) : 0, ret_cp: de(pc.ret_cp), ret_ir: de(pc.ret_ir), ret_csll: de(pc.ret_csll) };
    }

    // tribFed so para nao optante. Percentuais -> valores em reais (2 casas).
    function tribFed(f, r, total) {
        const v = valoresFederais(f, r, total);
        if (!v) return '';
        const pc = f.pis_cofins;
        const el = (n, x) => '<' + n + '>' + x + '</' + n + '>';
        let g = '<piscofins>' + el('CST', pc.cst);
        if (pc.cst !== '00') {
            g += el('vBCPisCofins', dec2(total)) + el('pAliqPis', pct2(pc.aliq_pis)) + el('pAliqCofins', pct2(pc.aliq_cofins))
                + el('vPis', dec2(v.pis)) + el('vCofins', dec2(v.cofins));
            if (pc.ret_pis_cofins) g += el('tpRetPisCofins', pc.ret_pis_cofins);
        }
        g += '</piscofins>';
        if (v.ret_cp > 0) g += el('vRetCP', dec2(v.ret_cp));
        if (v.ret_ir > 0) g += el('vRetIRRF', dec2(v.ret_ir));
        if (v.ret_csll > 0) g += el('vRetCSLL', dec2(v.ret_csll));
        return '<tribFed>' + g + '</tribFed>';
    }

    const api = { discriminacao, montarDps, valoresFederais, dinheiro, cent, tomadorDoPedido, valorDoAmbiente, cpfValido, cnpjValido, dataHora, LIMITE_DESC, VER_APLIC, MOTIVOS_SUBSTITUICAO };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfseDpsCore = api;

})(typeof window !== 'undefined' ? window : null);
