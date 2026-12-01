'use strict';
// Nucleo da DPS da NFS-e (Emissor Nacional): dados do pedido/empresa/cliente -> discriminacao + XML da DPS.
// So funcoes puras — sem DOM, sem db, sem rede. Layout: docs/superpowers/specs/2026-11-30-nfse-nacional-pesquisa.md (secoes 4 e 9).
// O XML sai SEM Signature: quem assina e o servidor local (entrega 3). Nada de aliquota inventada: o que a configuracao
// nao fornece e omitido (onde a regra permite) ou vira pendencia que bloqueia a emissao.
(function (raiz) {

    const cfg = typeof require === 'function' ? require('./nfse-config-core.js') : raiz.NfseConfigCore;
    const fisc = typeof require === 'function' ? require('./fiscal-core.js') : raiz.FiscalCore;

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
    function cnpjValido(d) {
        if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
        for (let n = 12; n <= 13; n++) {
            const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
            let s = 0;
            for (let i = 0; i < n; i++) s += Number(d[i]) * pesos[i];
            const r = s % 11;
            if ((r < 2 ? 0 : 11 - r) !== Number(d[n])) return false;
        }
        return true;
    }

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

    // ---------- discriminacao ----------
    // Texto do servico: descricao padrao + uma linha por ambiente + linhas de diferenca + "Pedido #id".
    // A soma das linhas de valor bate com o total do pedido (a nota sai com o total do pedido).
    function discriminacao(pedido, fiscal) {
        const p = pedido || {};
        const f = fiscal || {};
        const total = totalPedido(p);
        const ambs = (p.ambientes || []).filter(Boolean);
        const linhasAmb = ambs.map(a => {
            const larg = metros(a.largura), alt = metros(a.altura);
            const medida = larg ? ' — ' + larg + ' m' + (alt ? ' × ' + alt + ' m' : '') : '';
            return { nome: t(a.amb), texto: 'Cortina' + (t(a.amb) ? ' ' + t(a.amb) : '') + medida + ' — ' + dinheiro(cent(valorDoAmbiente(a))), c: cent(valorDoAmbiente(a)) };
        });
        const somaAmb = linhasAmb.reduce((s, l) => s + l.c, 0);
        const dif = [];
        let acum = somaAmb;
        if (linhasAmb.length) {
            const inst = cent(p.maoObra), ac = cent(p.total_acessorios != null ? p.total_acessorios : (p.itens || []).reduce((s, i) => s + (Number(i && i.subtotal) || 0), 0));
            const desc = cent(p.desconto_valor);
            if (ac > 0) { dif.push('Acessórios — ' + dinheiro(ac)); acum += ac; }
            if (inst > 0) { dif.push('Instalação — ' + dinheiro(inst)); acum += inst; }
            if (desc > 0) { dif.push('Desconto — ' + dinheiro(-desc)); acum -= desc; }
            if (acum !== total) { dif.push('Ajuste do pedido — ' + dinheiro(total - acum)); acum = total; }
        } else if (total > 0) {
            dif.push('Serviços do pedido — ' + dinheiro(total));
        }
        const cab = t(f.servico && f.servico.descricao_padrao) || (f.descricao_padrao ? t(f.descricao_padrao) : '');
        const rod = 'Pedido #' + (p.id == null ? '' : p.id);
        const monta = linhas => [cab].concat(linhas, dif, [rod]).filter(Boolean).join('\n');
        let texto = monta(linhasAmb.map(l => l.texto));
        if (texto.length > LIMITE_DESC && linhasAmb.length) {
            texto = monta(['Cortinas — ' + linhasAmb.length + (linhasAmb.length === 1 ? ' ambiente' : ' ambientes') + ' — ' + dinheiro(somaAmb)]);
        }
        return texto;
    }

    // ---------- data/hora ----------
    // dhEmi com fuso fixo -03:00 (horario de Brasilia): converte o instante, nao depende do fuso do computador.
    function dataHora(agora) {
        const d = agora instanceof Date && !isNaN(agora) ? agora : new Date();
        const l = new Date(d.getTime() - 3 * 3600 * 1000);
        const p2 = n => String(n).padStart(2, '0');
        const dia = l.getUTCFullYear() + '-' + p2(l.getUTCMonth() + 1) + '-' + p2(l.getUTCDate());
        return { dh: dia + 'T' + p2(l.getUTCHours()) + ':' + p2(l.getUTCMinutes()) + ':' + p2(l.getUTCSeconds()) + '-03:00', dia };
    }

    // ---------- tomador ----------
    // Dados do tomador: do cadastro do cliente / instalacao do pedido (mesma logica da nota manual), com ajustes digitados na tela.
    function tomadorDoPedido(pedido, cliente, empresa, ajustes) {
        const dn = fisc.dadosNotaDoPedido({ pedido, cliente, empresa, tipo: 'nfse' }).tomador;
        const a = ajustes || {};
        const pega = (k, base) => (a[k] !== undefined && a[k] !== null ? t(a[k]) : t(base));
        return {
            nome: pega('nome', dn.nome), doc: soDig(a.doc !== undefined ? a.doc : dn.doc), email: pega('email', dn.email),
            cep: soDig(a.cep !== undefined ? a.cep : dn.cep), rua: pega('rua', dn.rua), numero: pega('numero', dn.numero),
            complemento: pega('complemento', dn.complemento), bairro: pega('bairro', dn.bairro),
            cidade: pega('cidade', dn.cidade), uf: pega('uf', dn.uf).toUpperCase()
        };
    }

    // ---------- DPS ----------
    // montarDps({ pedido, cliente, empresa, fiscal, numero, agora, tomadorIbge, localIbge, tomador, discriminacao })
    //  -> { ok:true, id, xml, avisos, numero, serie, ibgeAjuste } | { ok:false, erros:[texto] }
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
        const docEmp = soDig(empresa.cnpj);
        let tipoInsc = '';
        if (docEmp.length === 14) { tipoInsc = '2'; if (!cnpjValido(docEmp)) erros.push('Dados da Empresa: o CNPJ não é válido.'); }
        else if (docEmp.length === 11) { tipoInsc = '1'; if (!cpfValido(docEmp)) erros.push('Dados da Empresa: o CPF não é válido.'); }
        else erros.push('Dados da Empresa: informe o CNPJ do prestador.');

        // valor
        const total = totalPedido(pedido);
        if (!(total > 0)) erros.push('O pedido não tem valor para emitir a nota.');

        // numeracao
        const serieN = /^\d{1,5}$/.test(f0.dps.serie) ? Number(f0.dps.serie) : NaN;
        const numero = o.numero != null ? o.numero : f0.dps.proximo_numero;
        if (!Number.isInteger(numero) || numero < 1 || numero > 999999999999999) erros.push('Numeração da DPS: número inválido.');

        // tomador
        const tom = tomadorDoPedido(pedido, o.cliente, empresa, o.tomador);
        if (!tom.nome) erros.push('Tomador: informe o nome.');
        if (tom.doc.length === 11) { if (!cpfValido(tom.doc)) erros.push('Tomador: o CPF não é válido.'); }
        else if (tom.doc.length === 14) { if (!cnpjValido(tom.doc)) erros.push('Tomador: o CNPJ não é válido.'); }
        else erros.push('Tomador: informe o CPF ou o CNPJ.');
        const tIbge = soDig(o.tomadorIbge);
        if (!/^\d{8}$/.test(tom.cep)) erros.push('Tomador: informe o CEP (8 dígitos).');
        if (!/^\d{7}$/.test(tIbge)) erros.push('Tomador: o código IBGE da cidade vem do CEP; confira o CEP e busque o endereço.');
        if (!tom.rua) erros.push('Tomador: informe a rua.');
        if (!tom.numero) erros.push('Tomador: informe o número (ou S/N).');
        if (!tom.bairro) erros.push('Tomador: informe o bairro.');
        if (tom.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(tom.email)) erros.push('Tomador: o e-mail não parece válido.');
        if (tom.email.length > 80) erros.push('Tomador: o e-mail passa de 80 caracteres.');

        // local da prestacao
        const ibgeEmp = f0.municipio_ibge;
        const localIbge = f0.local_prestacao === 'empresa' ? ibgeEmp : (soDig(o.localIbge) || tIbge);
        if (!/^\d{7}$/.test(localIbge)) erros.push('Serviço: não foi possível definir o município do local da prestação.');

        // discriminacao
        const desc = o.discriminacao != null ? String(o.discriminacao).replace(/\r\n?/g, '\n').trim() : discriminacao(pedido, f0);
        if (!desc) erros.push('Serviço: a discriminação não pode ficar vazia.');
        if (desc.length > LIMITE_DESC) erros.push('Serviço: a discriminação passa de ' + LIMITE_DESC + ' caracteres (' + desc.length + ').');

        if (erros.length) return { ok: false, erros };

        // ajuste por municipio (codigo municipal, aliquota, retencao) pelo municipio do local da prestacao
        const f = cfg.aplicarMunicipio(f0, localIbge);
        const r = cfg.regras(f);
        const avisos = [];
        const amb = f.ambiente === 'producao' ? '1' : '2';
        const { dh, dia } = dataHora(o.agora);
        const id = 'DPS' + ibgeEmp + tipoInsc + docEmp.padStart(14, '0') + String(serieN).padStart(5, '0') + String(numero).padStart(15, '0');

        const x = [];
        const el = (n, v) => '<' + n + '>' + esc(v) + '</' + n + '>';
        x.push('<?xml version="1.0" encoding="UTF-8"?>');
        x.push('<DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01">');
        x.push('<infDPS Id="' + id + '">');
        x.push(el('tpAmb', amb), el('dhEmi', dh), el('verAplic', VER_APLIC), el('serie', String(serieN)), el('nDPS', String(numero)),
            el('dCompet', dia), el('tpEmit', '1'), el('cLocEmi', ibgeEmp));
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
            + (tom.email ? el('email', tom.email) : '') + '</toma>');
        // servico
        x.push('<serv><locPrest>' + el('cLocPrestacao', localIbge) + '</locPrest><cServ>' + el('cTribNac', f.servico.c_trib_nac)
            + (f.servico.c_trib_mun ? el('cTribMun', f.servico.c_trib_mun) : '') + el('xDescServ', desc)
            + (f.servico.c_nbs ? el('cNBS', f.servico.c_nbs) : '') + '</cServ></serv>');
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
        x.push('</infDPS>', '</DPS>');
        return { ok: true, id, xml: x.join(''), avisos, numero, serie: String(serieN), ibgeAjuste: localIbge, ambiente: f.ambiente };
    }

    // Valores em reais (centavos, 2 casas) de PIS/COFINS e retencoes federais: as aliquotas/retencoes da config sao % do servico.
    // So nao optante (a config limpa o resto). Devolve null quando nao se aplica.
    function valoresFederais(f, r, total) {
        if (r.tribFed === 'proibido' || f.op_simples !== '1' || !f.pis_cofins.usar) return null;
        const pc = f.pis_cofins;
        const de = p => (p != null && p > 0 ? Math.round(total * p / 100) : 0);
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

    const api = { discriminacao, montarDps, valoresFederais, dinheiro, cent, tomadorDoPedido, valorDoAmbiente, cpfValido, cnpjValido, dataHora, LIMITE_DESC, VER_APLIC };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfseDpsCore = api;

})(typeof window !== 'undefined' ? window : null);
