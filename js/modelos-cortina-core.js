'use strict';
// Nucleo de "Configurar Modelos" de cortina: cada modelo (Wave, Franzido, ...) tem os
// acessorios padrao (suportes, rodizio, terminal, corda) e as regras de calculo
// (espacamentos). So funcoes puras — sem DOM, sem db, sem localStorage — para rodar em `node --test`.
(function (raiz) {

    // Ordem da janela. A chave e o que fica gravado em `sc_modelos_cortina`.
    const MODELOS = [
        { chave: 'wave', rotulo: 'Wave' },
        { chave: 'wave_plus', rotulo: 'Wave Plus' },
        { chave: 'franzido', rotulo: 'Franzido' },
        { chave: 'prega_americana', rotulo: 'Prega Americana' },
        { chave: 'prega_macho', rotulo: 'Prega Macho' },
        { chave: 'painel', rotulo: 'Painel' },
        { chave: 'trilho_motorizado', rotulo: 'Trilho Motorizado' }
    ];
    const CHAVE_STORAGE = 'sc_modelos_cortina';
    const KIT_TRILHO_MOTORIZADO = 'trilho motorizador';

    function semAcento(t) {
        return String(t === null || t === undefined ? '' : t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
    }

    // Numero digitado (aceita virgula decimal). Vazio ou ilegivel = null.
    function numero(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        const s = String(v).trim();
        if (s === '') return null;
        const n = Number(s.replace(',', '.'));
        return isFinite(n) ? n : null;
    }

    function idOuNulo(v) {
        return v === null || v === undefined || v === '' ? null : v;
    }

    function espacamento(v) {
        const n = numero(v);
        return n !== null && n > 0 ? n : null;
    }

    // Configuracao de um modelo, sempre completa: id vazio = peca desligada;
    // espacamento vazio ou invalido = regra desligada.
    function normalizarConfig(c) {
        const x = c || {};
        return {
            suporte_teto_id: idOuNulo(x.suporte_teto_id),
            suporte_parede_id: idOuNulo(x.suporte_parede_id),
            rodizio_id: idOuNulo(x.rodizio_id),
            terminal_id: idOuNulo(x.terminal_id),
            corda_id: idOuNulo(x.corda_id),
            esp_rodizio_cm: espacamento(x.esp_rodizio_cm),
            esp_suporte_cm: espacamento(x.esp_suporte_cm),
            usa_corda: x.usa_corda === true
        };
    }

    // Texto gravado (ou objeto) -> { [chave]: config completa } para os 7 modelos.
    function lerTodas(texto) {
        let obj = texto;
        if (typeof texto === 'string') { try { obj = JSON.parse(texto); } catch (e) { obj = null; } }
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) obj = {};
        const r = {};
        MODELOS.forEach(m => { r[m.chave] = normalizarConfig(obj[m.chave]); });
        return r;
    }

    // Erros de uma configuracao digitada na janela: espacamento preenchido precisa ser > 0.
    function validarConfig(c) {
        const x = c || {};
        const erros = [];
        [['esp_rodizio_cm', 'rodízios'], ['esp_suporte_cm', 'suportes']].forEach(([campo, rotulo]) => {
            const bruto = x[campo];
            if (bruto === null || bruto === undefined || String(bruto).trim() === '') return;
            const n = numero(bruto);
            if (n === null || n <= 0) erros.push('Espaçamento entre ' + rotulo + ': informe um número maior que zero (ex.: 8 ou 7,5).');
        });
        return erros;
    }

    // Pregas do pedido -> modelo.
    function modeloDaPrega(prega) {
        const p = semAcento(prega);
        if (p === 'americana' || p === 'prega americana') return 'prega_americana';
        if (p === 'wave botao' || p === 'wave') return 'wave';
        if (p === 'wave plus' || p === 'wave plus/flex') return 'wave_plus';
        if (p === 'franzido') return 'franzido';
        if (p === 'macho-femea' || p === 'macho femea' || p === 'prega macho-femea' || p === 'prega macho') return 'prega_macho';
        if (p === 'painel' || p === 'painel / sem prega' || p === 'sem prega') return 'painel';
        return null;
    }

    // Ambiente cujo Material de Instalacao e' o kit "Trilho Motorizador": vale a configuracao
    // de Trilho Motorizado no lugar da do modelo da prega. Senao null.
    function chaveDoAmbiente(ambiente, kits) {
        const a = ambiente || {};
        let nome = '';
        if (a.fixacao_kit_id !== null && a.fixacao_kit_id !== undefined) {
            const k = (kits || []).find(x => x && String(x.id) === String(a.fixacao_kit_id));
            if (k) nome = k.nome;
        }
        if (!nome) nome = a.fixacao || '';
        return semAcento(nome) === KIT_TRILHO_MOTORIZADO ? 'trilho_motorizado' : null;
    }

    function arred(n, casas) { const f = Math.pow(10, casas); return Math.round(n * f) / f; }

    // Quantos intervalos de `esp` cm cabem na largura (m), arredondando para cima.
    // O epsilon evita 3,00 m / 0,60 m = 5,000000000000001 -> 6.
    function intervalos(largura, espCm) {
        return Math.ceil(largura * 100 / espCm - 1e-9);
    }

    // Acessorios de UMA camada (um tecido) do ambiente. `largura` em m, `local` 'Teto' | 'Parede',
    // `cfg` a configuracao do modelo, `materiais` o cadastro. Devolve linhas { materialId, quantidade, aviso? }
    // na ordem suporte, rodizio, terminal, corda. Peca vazia, regra desligada ou material excluido: nao entra.
    function acessoriosDaCamada(entrada) {
        const e = entrada || {};
        const largura = numero(e.largura);
        if (largura === null || largura <= 0) return [];
        const cfg = normalizarConfig(e.cfg);
        const materiais = e.materiais || [];
        const acha = id => (id === null ? null : materiais.find(m => m && String(m.id) === String(id)) || null);
        const linhas = [];

        const teto = semAcento(e.local) === 'teto';
        const suporte = acha(teto ? cfg.suporte_teto_id : cfg.suporte_parede_id);
        if (suporte && cfg.esp_suporte_cm !== null) {
            linhas.push({ materialId: suporte.id, quantidade: intervalos(largura, cfg.esp_suporte_cm) + 1 });
        }

        let rodizios = null;
        if (cfg.esp_rodizio_cm !== null) rodizios = intervalos(largura, cfg.esp_rodizio_cm) + 1;
        const rodizio = acha(cfg.rodizio_id);
        if (rodizio && rodizios !== null) linhas.push({ materialId: rodizio.id, quantidade: rodizios });

        const terminal = acha(cfg.terminal_id);
        if (terminal) linhas.push({ materialId: terminal.id, quantidade: 2 });

        const corda = acha(cfg.corda_id);
        if (corda && cfg.usa_corda && rodizios !== null) {
            const cm = (rodizios - 1) * cfg.esp_rodizio_cm;
            const un = semAcento(corda.unidade);
            if (un === 'cm') linhas.push({ materialId: corda.id, quantidade: arred(cm, 2) });
            else if (un === 'm') linhas.push({ materialId: corda.id, quantidade: arred(cm / 100, 4) });
            else linhas.push({ materialId: corda.id, quantidade: arred(cm / 100, 4), aviso: 'unidade da corda não é m/cm — confira' });
        }
        return linhas;
    }

    // ── Materiais de Instalacao (kits de fixacao) ──────────────────────────────
    // `instalacao: { [kitId]: { produto_id } }` mora no mesmo texto gravado, ao lado dos modelos.
    function normalizarInstalacao(x) {
        const r = {};
        if (!x || typeof x !== 'object' || Array.isArray(x)) return r;
        Object.keys(x).forEach(k => {
            const v = x[k];
            const id = v && typeof v === 'object' ? idOuNulo(v.produto_id) : null;
            if (id !== null) r[k] = { produto_id: id };
        });
        return r;
    }

    function lerInstalacao(texto) {
        let obj = texto;
        if (typeof texto === 'string') { try { obj = JSON.parse(texto); } catch (e) { obj = null; } }
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
        return normalizarInstalacao(obj.instalacao);
    }

    // Produto padrao de cada Material de Instalacao x largura do ambiente (m): 1 x largura, somado por produto
    // entre os ambientes de cortina calculados. Devolve linhas { materialId, quantidade (m, 2 casas), aviso? }.
    // `cfg` = { [kitId]: { produto_id } }; produto excluido ou kit sem configuracao: nenhuma linha.
    function linhasInstalacao(entrada) {
        const e = entrada || {};
        const cfg = normalizarInstalacao(e.cfg);
        const kits = e.kits || [];
        const materiais = e.materiais || [];
        const somas = new Map();
        (e.ambientes || []).forEach(a => {
            if (!a || a.produto_tipo === 'persiana' || !a.calculado) return;
            const largura = numero(a.largura);
            if (largura === null || largura <= 0) return;
            let kit = null;
            if (a.fixacao_kit_id !== null && a.fixacao_kit_id !== undefined) kit = kits.find(k => k && String(k.id) === String(a.fixacao_kit_id)) || null;
            if (!kit && a.fixacao) { const alvo = semAcento(a.fixacao); kit = kits.find(k => k && semAcento(k.nome) === alvo) || null; }
            if (!kit || !cfg[kit.id]) return;
            const mat = materiais.find(m => m && String(m.id) === String(cfg[kit.id].produto_id));
            if (!mat) return;
            const s = somas.get(mat.id) || { materialId: mat.id, quantidade: 0 };
            s.quantidade += largura;
            somas.set(mat.id, s);
        });
        return Array.from(somas.values()).map(s => {
            const mat = materiais.find(m => m && String(m.id) === String(s.materialId));
            const l = { materialId: s.materialId, quantidade: arred(s.quantidade, 2) };
            if (!/^(m|mt|mts|ml|metro|metros|metro linear|metros lineares)$/.test(semAcento(mat.unidade).trim())) l.aviso = 'unidade do produto não é metro — confira';
            return l;
        });
    }

    // ── Persianas: adicionais (guia niveladora, bando) configurados por modelo ──
    const ADICIONAIS_PERSIANA = [
        { chave: 'guia', rotulo: 'Guia Niveladora', texto: 'Com guia niveladora' },
        { chave: 'bando', rotulo: 'Bandô', texto: 'Com bandô' }
    ];
    const FORMAS_COBRANCA = [{ v: 'metro', l: 'Por metro' }, { v: 'm2', l: 'Por m²' }, { v: 'unidade', l: 'Por unidade' }];

    function chaveModeloPersiana(modelo) {
        return String(modelo === null || modelo === undefined ? '' : modelo).normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
    }
    function normalizarAdicional(a) {
        a = a && typeof a === 'object' ? a : {};
        const n = numero(a.valor);
        return { ativo: a.ativo === true, forma: FORMAS_COBRANCA.some(f => f.v === a.forma) ? a.forma : 'metro', valor: n !== null && n > 0 ? n : 0 };
    }
    function normalizarPersianas(x) {
        const out = {};
        if (!x || typeof x !== 'object') return out;
        Object.keys(x).forEach(k => {
            const chave = chaveModeloPersiana(k);
            if (!chave) return;
            const c = x[k] && typeof x[k] === 'object' ? x[k] : {};
            out[chave] = { guia: normalizarAdicional(c.guia), bando: normalizarAdicional(c.bando) };
        });
        return out;
    }
    function lerPersianas(entrada) {
        let obj = entrada;
        if (typeof entrada === 'string') { try { obj = JSON.parse(entrada); } catch (e) { return {}; } }
        return normalizarPersianas(obj && typeof obj === 'object' ? obj.persianas : null);
    }
    function configPersiana(cfgPersianas, modelo) {
        const c = (cfgPersianas && cfgPersianas[chaveModeloPersiana(modelo)]) || {};
        return { guia: normalizarAdicional(c.guia), bando: normalizarAdicional(c.bando) };
    }
    function validarAdicional(a) {
        if (!a || !a.ativo) return [];
        const n = numero(a.valor);
        return n === null || n < 0 ? ['informe um valor maior ou igual a zero.'] : [];
    }
    function valorAdicional(p) {
        p = p || {};
        const v = numero(p.valor), l = numero(p.largura), h = numero(p.altura), q = numero(p.quantidade);
        if (v === null || v < 0) return 0;
        let total = 0;
        if (p.forma === 'unidade') { if (q === null) return 0; total = v * q; }
        else if (p.forma === 'm2') { if (l === null || h === null || q === null) return 0; total = v * l * h * q; }
        else if (p.forma === 'metro') { if (l === null || q === null) return 0; total = v * l * q; }
        return Math.round(total * 100) / 100;
    }

    const api = { ADICIONAIS_PERSIANA, FORMAS_COBRANCA, chaveModeloPersiana, normalizarPersianas, lerPersianas, configPersiana, validarAdicional, valorAdicional, MODELOS, CHAVE_STORAGE, normalizarConfig, lerTodas, normalizarInstalacao, lerInstalacao, linhasInstalacao, validarConfig, modeloDaPrega, chaveDoAmbiente, acessoriosDaCamada, numero, semAcento };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.ModelosCortinaCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
