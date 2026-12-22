'use strict';
// Nucleo da emissao da NF-e sem duplicidade. So funcoes puras — sem DOM, sem db, sem rede. Espelha js/nfse-envio-core.js.
// Cada envio vira uma "tentativa" guardada NO PEDIDO (ped.nfe_tentativas), gravada ANTES de falar com o servidor/SEFAZ:
//   { id (= chave de 44 digitos), numero, serie, cnf, ambiente, status, criada_em, atualizada_em, envios, mensagem,
//     cstat, xmotivo, protocolo, dh_recbto, xml_proc, xml_assinado, erros_xsd, incerta, historico }
//   status: 'enviando' (saiu e ainda nao voltou) | 'desconhecido' (queda/tempo esgotado/duplicidade: pode ter sido recebida)
//         | 'rejeitada' (SEFAZ recusou: nao gera nota; reenvia com o MESMO numero e cNF)
//         | 'nao_enviada' (provadamente nada chegou a SEFAZ: reenvia com o mesmo numero)
//         | 'autorizada' | 'denegada' (numero consumido: proxima emissao usa numero novo)
//         | 'conflito' (a SEFAZ diz que o numero ja existe em OUTRA NF-e e nao conhece esta chave: bloqueado, sem reenvio e sem numero novo automatico)
//         | 'resolvida_manual' (SO o Administrador, com motivo: o numero e dado como consumido; a proxima emissao usa numero novo)
//         | 'cancelada' (foi autorizada e depois cancelada: numero consumido; emitir outra pede confirmacao)
// t.incerta = true: esta chave ja teve um desfecho desconhecido -> uma rejeicao dela NAO libera reenvio sem consultar.
// Regras (decidir):
//   1. tentativa 'enviando' recente (outra aba/clique duplo)      -> aguardar
//   2. 'enviando' antiga ou 'desconhecido'                         -> consultar a chave ANTES de qualquer envio
//   3. 'rejeitada' de uma chave que ja foi incerta                 -> consultar ANTES
//   4. ultima tentativa 'rejeitada'/'nao_enviada' (mesma serie e ambiente) -> reusar o MESMO numero/cNF
//   5. QUALQUER tentativa 'autorizada'/'cancelada' no mesmo ambiente -> ja_autorizada (so emite outra se o usuario confirmar)
//   6. senao (inclui denegada)                                     -> novo numero
//   7. contingencia SVC (ctx.tpEmis 6|7): tentativa NORMAL (tpEmis 1) enviando/desconhecido/conflito/rejeitada-incerta -> bloqueio_contingencia
//      (pode ter gerado nota na SEFAZ normal: nada e enviado em contingencia). nao_enviada/rejeitada reusam o numero; quem decide a chave (tpEmis novo) e a tela.
// Global: NfeEnvioCore.
(function (raiz) {

    const ENVIANDO_RECENTE_MS = 2 * 60 * 1000;
    const DESCONHECIDO_MIN_MS = 5 * 60 * 1000;   // "a SEFAZ nao conhece esta chave" so vale para um desfecho incerto com 5 min ou mais
    const FINAIS = ['autorizada', 'denegada', 'cancelada', 'rejeitada', 'nao_enviada'];
    const BLOQUEADAS = ['autorizada', 'denegada', 'cancelada', 'conflito', 'resolvida_manual'];   // nunca rebaixadas por retorno/consulta
    const MOTIVO_MIN = 5;
    const MSG_CONFLITO = 'Este número já foi usado em outra NF-e na SEFAZ. Peça ao administrador para liberar um número novo.';
    const MSG_AGUARDE_5 = 'Aguarde 5 minutos após o último envio para resolver manualmente.';
    const REABRIVEIS = ['enviando', 'desconhecido', 'rejeitada', 'nao_enviada'];
    const MSG_AINDA_NAO = 'A SEFAZ ainda não respondeu sobre esta nota. Verifique de novo em alguns minutos.';
    const MSG_DENEGADA = 'A SEFAZ denegou a NF-e. O número foi consumido; a próxima emissão usa outro número.';
    const MSG_DUPLICIDADE = 'A SEFAZ informa que esta NF-e já existe. Consulte a situação antes de qualquer reenvio.';
    const MSG_SEM_RESPOSTA = 'Não foi possível saber se a SEFAZ recebeu a nota. Consulte a situação antes de reenviar.';
    const MSG_CANCELADA = 'Esta NF-e foi autorizada e depois cancelada. O número foi consumido.';
    // Erros do servidor local em que NADA chegou a SEFAZ.
    const SEM_CONTATO = {
        xml_invalido: 'O XML da NF-e não passou na validação. Corrija os dados e envie de novo.',
        certificado_nao_carregado: 'Carregue o certificado digital antes de enviar a NF-e.',
        cnpj_diferente: 'O CNPJ do certificado é diferente do CNPJ da empresa.',
        producao_bloqueada: 'A emissão em produção é liberada depois do teste em homologação.',
        uf_invalida: 'UF da empresa inválida para a NF-e.',
        ambiente: 'Ambiente inválido para a NF-e.',
        chave: 'Chave de acesso inválida.',
        json: 'Pedido inválido ao servidor local.'
    };
    const iso = ms => new Date(ms).toISOString();
    const cabeca = (a, ms) => ({ em: iso(ms), status: a.status, mensagem: a.mensagem || '' });
    const idade = (t, agora) => agora - Date.parse(t.atualizada_em || t.criada_em || 0);
    const guarda = t => { t.historico = (t.historico || []).concat([cabeca(t, Date.parse(t.atualizada_em))]).slice(-20); };

    const tpEmisDe = t => (t && Number(t.tpEmis)) || 1;
    const MSG_INCERTA_SVC = 'Esta NF-e ficou sem resposta da contingência SVC. Verifique antes de emitir de novo.';
    const MSG_INCERTA_CONTINGENCIA = 'Esta NF-e ficou sem resposta da SEFAZ normal. Verifique antes de emitir em contingência.';

    function jaIncerta(t) {
        return !!t && (t.incerta === true || (Array.isArray(t.historico) && t.historico.some(h => h && h.status === 'desconhecido')));
    }

    function tentativas(ped) {
        return Array.isArray(ped && ped.nfe_tentativas) ? ped.nfe_tentativas.filter(t => t && typeof t === 'object' && t.id) : [];
    }

    // Escopo da tentativa: 'venda' (a NF-e do pedido, finalidade 1) ou '<finNFe>:<chave da original>' (devolucao, complementar, ajuste).
    // Cada escopo tem a sua propria fila de regras: uma devolucao autorizada nao e "a venda ja autorizada", nem o contrario.
    function escopoDe(t) { return t && typeof t.escopo === 'string' && t.escopo ? t.escopo : 'venda'; }

    // ctx: { serie:'1', ambiente:'homologacao', agora:ms, tpEmis:1|6|7, escopo?:'venda' (padrao) | '<finNFe>:<chave>' }
    function decidir(ped, ctx) {
        ctx = ctx || {};
        const agora = Number.isFinite(ctx.agora) ? ctx.agora : Date.now();
        const escopo = ctx.escopo || 'venda';
        const lista = tentativas(ped).filter(t => escopoDe(t) === escopo);
        for (const t of lista) {
            if (t.status === 'enviando') {
                const i = idade(t, agora);
                if (i >= 0 && i < ENVIANDO_RECENTE_MS) return { acao: 'aguardar', tentativa: t };
            }
        }
        const emSvc = Number(ctx.tpEmis) === 6 || Number(ctx.tpEmis) === 7;
        // normal incerta + modo ligado -> bloqueio_contingencia; SVC incerta (6/7) + emissao normal -> bloqueio_svc (a nota pode existir no SVC)
        const bloq = t => emSvc ? (tpEmisDe(t) === 1 ? { acao: 'bloqueio_contingencia', tentativa: t } : null) : (tpEmisDe(t) !== 1 ? { acao: 'bloqueio_svc', tentativa: t } : null);
        const conf = lista.find(t => t.status === 'conflito');
        if (conf) return bloq(conf) || { acao: 'conflito', tentativa: conf };
        const pend = lista.find(t => (t.status === 'enviando' || t.status === 'desconhecido') && bloq(t)) || lista.find(t => t.status === 'enviando' || t.status === 'desconhecido');
        if (pend) return bloq(pend) || { acao: 'consultar', tentativa: pend };
        const rejInc = lista.find(t => t.status === 'rejeitada' && jaIncerta(t) && bloq(t)) || lista.find(t => t.status === 'rejeitada' && jaIncerta(t));
        if (rejInc) return bloq(rejInc) || { acao: 'consultar', tentativa: rejInc };
        const ultima = lista[lista.length - 1];
        if (ultima && (ultima.status === 'rejeitada' || ultima.status === 'nao_enviada')
            && String(ultima.serie) === String(ctx.serie) && ultima.ambiente === ctx.ambiente) return { acao: 'reusar', tentativa: ultima };
        const aut = lista.filter(t => (t.status === 'autorizada' || t.status === 'cancelada') && t.ambiente === ctx.ambiente);
        if (aut.length) return { acao: 'ja_autorizada', tentativa: aut[aut.length - 1] };
        return { acao: 'novo' };
    }

    // Grava (na memoria do pedido) que vai enviar: cria a tentativa ou reabre a existente (mesma chave) como 'enviando'.
    // NUNCA reabre autorizada/denegada/cancelada -> devolve null (nada muda).
    // dados: { chave, numero, serie, cnf, ambiente, tpEmis? (1 normal | 6 SVC-AN | 7 SVC-RS), escopo?, operacao?, ref_chave? }
    const temDetExport = d => !!d.detExport && typeof d.detExport === 'object' && !Array.isArray(d.detExport)
        && Object.keys(d.detExport).some(k => Array.isArray(d.detExport[k]) && d.detExport[k].some(r => r && typeof r === 'object' && ['nDraw', 'nRE', 'chNFe', 'qExport'].some(c => String(r[c] == null ? '' : r[c]).trim() !== '')));   // so conta com ao menos um registro de verdade
    // ibsItem (reforma por item): so conta com ao menos um campo preenchido em algum grupo de alguma chave
    const NI = () => (typeof require === 'function' ? require('./nota-ibs-item-core.js') : raiz.NotaIbsItemCore);
    const ibsItemGuardado = d => {   // so as chaves com algum campo, ja normalizadas (texto aparado)
        const src = d && d.ibsItem && typeof d.ibsItem === 'object' && !Array.isArray(d.ibsItem) ? d.ibsItem : {};
        const out = {};
        Object.keys(src).forEach(k => { const n = NI().normalizar(src[k]); if (!NI().vazio(n)) out[k] = n; });
        return out;
    };
    const temIbsItem = d => Object.keys(ibsItemGuardado(d)).length > 0;
    // 3c3: indRefPerda e chaves de pagamento antecipado por chave de linha; so as chaves com algum dado, ja normalizadas
    const NR = () => (typeof require === 'function' ? require('./nota-item-ref-core.js') : raiz.NotaItemRefCore);
    const mapaDe = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
    const refItemGuardado = d => {
        const src = mapaDe(d && d.refItem), out = {};
        Object.keys(src).forEach(k => { const n = NR().normalizarRef(src[k]); if (!NR().refVazio(n)) out[k] = n; });
        return out;
    };
    const pagItemGuardado = d => {
        const src = mapaDe(d && d.pagAntecipadoItem), out = {};
        Object.keys(src).forEach(k => { const n = NR().normalizarPag(src[k]); if (n.length) out[k] = n; });
        return out;
    };
    // 3c4: Imposto Seletivo por chave de linha; so as chaves com algum valor, ja normalizadas
    const NIS = () => (typeof require === 'function' ? require('./nota-is-item-core.js') : raiz.NotaIsItemCore);
    const isItemGuardado = d => {
        const src = mapaDe(d && d.isItem), out = {};
        Object.keys(src).forEach(k => { const n = NIS().normalizar(src[k]); if (!NIS().vazio(n)) out[k] = n; });
        return out;
    };
    // 4a: pagamento (varias formas, cartao, troco) normalizado; so se vier um objeto (qualquer formato)
    const NP = () => (typeof require === 'function' ? require('./nota-pagamento-core.js') : raiz.NotaPagamentoCore);
    const temPagamento = d => !!d && !!d.pagamento && typeof d.pagamento === 'object' && !Array.isArray(d.pagamento);
    const guardaPagamento = (t, dados, reenvio) => {
        if (temPagamento(dados)) t.pagamento = NP().normalizar(dados.pagamento); else if (reenvio) delete t.pagamento;
    };
    // 4a: cobranca (fatura e duplicatas) normalizada; so se nao vazia
    const NCb = () => (typeof require === 'function' ? require('./nota-cobranca-core.js') : raiz.NotaCobrancaCore);
    const guardaCobranca = (t, dados, reenvio) => {
        const c = dados && dados.cobranca !== undefined ? NCb().normalizar(dados.cobranca) : null;
        if (c && !NCb().vazia(c)) t.cobranca = c; else if (reenvio) delete t.cobranca;
    };
    // 4b: transporte normalizado (modalidade, transportadora, veiculo, volumes...); so se vier um objeto; tentativa antiga sem ele segue valendo (so modFrete)
    const NTr = () => (typeof require === 'function' ? require('./nota-transporte-core.js') : raiz.NotaTransporteCore);
    const temFrete = d => !!d && !!d.frete && typeof d.frete === 'object' && !Array.isArray(d.frete);
    const guardaFrete = (t, dados, reenvio) => {
        if (temFrete(dados)) t.frete = NTr().normalizar(dados.frete); else if (reenvio) delete t.frete;
    };
    const guardaIs = (t, dados, reenvio) => {
        const is = isItemGuardado(dados);
        if (Object.keys(is).length) t.is_item = is; else if (reenvio) delete t.is_item;
    };
    const guardaRefPag = (t, dados, reenvio) => {
        const ref = refItemGuardado(dados), pag = pagItemGuardado(dados);
        if (Object.keys(ref).length) t.ref_item = ref; else if (reenvio) delete t.ref_item;
        if (Object.keys(pag).length) t.pag_antecipado_item = pag; else if (reenvio) delete t.pag_antecipado_item;
    };
    function iniciar(ped, dados, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        const id = dados.chave || dados.id;
        const existente = Array.isArray(ped.nfe_tentativas) ? ped.nfe_tentativas.find(x => x && x.id === id) : null;
        if (existente && !REABRIVEIS.includes(existente.status)) return null;
        if (!Array.isArray(ped.nfe_tentativas)) ped.nfe_tentativas = [];
        let t = existente || null;
        const reabre = !!t && (t.status === 'enviando' || t.status === 'desconhecido');
        if (!t) {
            t = { id, numero: dados.numero, serie: String(dados.serie), cnf: dados.cnf, ambiente: dados.ambiente, tpEmis: Number(dados.tpEmis) || 1, status: 'enviando',
                criada_em: iso(agora), atualizada_em: iso(agora), envios: 0, mensagem: '', cstat: '', xmotivo: '', protocolo: '', dh_recbto: '',
                xml_proc: '', xml_assinado: '', erros_xsd: [], historico: [] };
            if (dados.escopo && dados.escopo !== 'venda') t.escopo = String(dados.escopo);
            if (dados.operacao && typeof dados.operacao === 'object') {
                t.operacao = JSON.parse(JSON.stringify(dados.operacao));
                if (t.operacao.finNFe) t.finalidade = String(t.operacao.finNFe);
                if (t.operacao.tpNF !== undefined && t.operacao.tpNF !== '') t.tp_nf = String(t.operacao.tpNF);
            }
            if (dados.ref_chave) t.ref_chave = String(dados.ref_chave);
            if (temIbsItem(dados)) t.ibs_item = ibsItemGuardado(dados);   // reforma por item: valores por chave de linha
            guardaRefPag(t, dados, false);
            guardaIs(t, dados, false);
            guardaPagamento(t, dados, false);
            guardaFrete(t, dados, false);
            guardaCobranca(t, dados, false);
            if (temDetExport(dados)) t.det_export = JSON.parse(JSON.stringify(dados.detExport));   // exportacao: detExport por chave de linha
            if (Array.isArray(dados.itens_ref)) t.itens_ref = dados.itens_ref.map(Number);   // devolucao: numero do item da original de cada linha (na ordem dos det)
            ped.nfe_tentativas.push(t);
        }
        if (reabre) t.incerta = true;
        if (existente) {   // reenvio da mesma chave: a operacao pode ter mudado na tela; o registro guarda a de agora
            if (dados.operacao && typeof dados.operacao === 'object') {
                t.operacao = JSON.parse(JSON.stringify(dados.operacao));
                if (t.operacao.finNFe) t.finalidade = String(t.operacao.finNFe);
                if (t.operacao.tpNF !== undefined && t.operacao.tpNF !== '') t.tp_nf = String(t.operacao.tpNF);
            }
            if (dados.ref_chave) t.ref_chave = String(dados.ref_chave);
            if (temDetExport(dados)) t.det_export = JSON.parse(JSON.stringify(dados.detExport));
            else if (dados.operacao && typeof dados.operacao === 'object') delete t.det_export;   // o envio de agora e completo: sem exportacao, nao guarda a antiga
            if (temIbsItem(dados)) t.ibs_item = ibsItemGuardado(dados);
            else if (dados.operacao && typeof dados.operacao === 'object') delete t.ibs_item;   // idem: sem valores da reforma, nao guarda os antigos
            guardaRefPag(t, dados, !!(dados.operacao && typeof dados.operacao === 'object'));   // idem para o indRefPerda e o pagamento antecipado do item
            guardaIs(t, dados, !!(dados.operacao && typeof dados.operacao === 'object'));   // idem para o Imposto Seletivo do item
            guardaPagamento(t, dados, !!(dados.operacao && typeof dados.operacao === 'object'));   // idem para o pagamento
            guardaFrete(t, dados, !!(dados.operacao && typeof dados.operacao === 'object'));   // idem para o transporte
            guardaCobranca(t, dados, !!(dados.operacao && typeof dados.operacao === 'object'));   // idem para a cobranca
            if (Array.isArray(dados.itens_ref)) t.itens_ref = dados.itens_ref.map(Number);
        }
        t.status = 'enviando'; t.atualizada_em = iso(agora); t.envios = (t.envios || 0) + 1; t.mensagem = ''; t.erros_xsd = [];
        return t;
    }

    function copiaSefaz(t, r) {
        if (r.cStat != null) t.cstat = String(r.cStat);
        if (r.xMotivo != null) t.xmotivo = String(r.xMotivo);
        if (r.protocolo) t.protocolo = r.protocolo;
        if (r.dhRecbto) t.dh_recbto = r.dhRecbto;
        if (r.xml_proc) t.xml_proc = r.xml_proc;
        if (r.xml_assinado) t.xml_assinado = r.xml_assinado;
    }

    // Aplica o retorno do servidor local ao autorizar.
    function aplicarRetorno(t, r, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        r = r || {};
        const res = r.resultado;
        const erro = r.erro || r.codigo;
        if (BLOQUEADAS.includes(t.status)) return t;   // desfecho final nunca e rebaixado
        if (!res && erro === 'em_andamento') {
            // outro envio desta chave ainda corre no servidor: nada muda (continua 'enviando'; recente => aguardar)
            t.mensagem = 'Esta NF-e já está sendo enviada. Aguarde.';
            return t;
        }
        t.atualizada_em = iso(agora);
        t.mensagem = '';
        if (res !== 'duplicidade') t.duplicidade = false;
        t.sem_conexao = false;
        if (res === 'autorizada') {
            t.status = 'autorizada'; copiaSefaz(t, r); t.erros_xsd = [];
            t.mensagem = r.xMotivo || 'NF-e autorizada.';
        } else if (res === 'denegada') {
            t.status = 'denegada'; copiaSefaz(t, r); t.mensagem = MSG_DENEGADA;
        } else if (res === 'rejeitada') {
            t.status = 'rejeitada'; copiaSefaz(t, r);
            t.mensagem = (r.cStat != null ? r.cStat + ' - ' : '') + (r.xMotivo || 'A SEFAZ rejeitou a NF-e.');
        } else if (res === 'duplicidade') {
            t.status = 'desconhecido'; t.incerta = true; t.duplicidade = true; copiaSefaz(t, r); t.mensagem = MSG_DUPLICIDADE;
        } else if (res === 'nao_enviada') {
            t.status = 'nao_enviada'; t.sem_conexao = true; t.mensagem = r.mensagem || 'A nota não foi enviada.';
        } else if (!res && SEM_CONTATO[erro]) {
            t.status = 'nao_enviada';
            t.mensagem = SEM_CONTATO[erro];
            if (erro === 'xml_invalido') t.erros_xsd = Array.isArray(r.erros_xsd) ? r.erros_xsd : [];
        } else {
            t.status = 'desconhecido'; t.incerta = true; copiaSefaz(t, r);
            t.mensagem = r.resultado === 'desconhecido' && r.mensagem ? r.mensagem : MSG_SEM_RESPOSTA;
        }
        guarda(t);
        return t;
    }

    // Aplica a consulta da chave: { situacao:'autorizada'|'denegada'|'cancelada'|'inexistente'|'desconhecido', cStat, xMotivo, protocolo, xml_proc }
    // -> { mudou, situacao, cedo? }
    function aplicarConsulta(t, c, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        const sit = c && c.situacao;
        if (['autorizada', 'denegada', 'cancelada', 'inexistente'].indexOf(sit) < 0) return { mudou: false, situacao: 'desconhecido' };
        // Desfechos finais nunca sao rebaixados: autorizada so pode virar cancelada.
        if (t.status === 'conflito' || t.status === 'resolvida_manual' || t.status === 'denegada' || t.status === 'cancelada') return { mudou: false, situacao: sit };
        if (t.status === 'autorizada' && sit !== 'cancelada') return { mudou: false, situacao: sit };
        const pendente = t.status === 'enviando' || t.status === 'desconhecido';
        if (pendente) t.incerta = true;
        if (sit === 'inexistente' && (pendente || jaIncerta(t))) {
            if (!(idade(t, agora) >= DESCONHECIDO_MIN_MS)) { t.mensagem = MSG_AINDA_NAO; return { mudou: false, situacao: 'desconhecido', cedo: true }; }
        }
        t.atualizada_em = iso(agora);
        if (sit === 'inexistente' && t.duplicidade) {
            // a SEFAZ recusou por duplicidade (numeracao ja usada com outra chave) e nao conhece esta chave: reenviar repetiria o erro
            t.status = 'conflito'; t.mensagem = MSG_CONFLITO;
        } else if (sit === 'inexistente') {
            t.status = 'nao_enviada'; t.mensagem = 'A SEFAZ não tem esta NF-e: a nota não foi gerada.';
        } else {
            t.status = sit; copiaSefaz(t, c); t.erros_xsd = [];
            t.mensagem = sit === 'autorizada' ? (c.xMotivo || 'NF-e autorizada.') : sit === 'denegada' ? MSG_DENEGADA : MSG_CANCELADA;
        }
        guarda(t);
        return { mudou: true, situacao: sit };
    }

    // Saida manual (so Administrador; a tela restringe). Vale para conflito e para pendente (enviando/desconhecido) com 5 min ou mais.
    function podeResolver(t, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        if (!t || !['conflito', 'enviando', 'desconhecido'].includes(t.status)) return { ok: false, erro: 'Só uma emissão em conflito ou sem resposta pode ser resolvida manualmente.' };
        if (t.status !== 'conflito' && !(idade(t, agora) >= DESCONHECIDO_MIN_MS)) return { ok: false, cedo: true, erro: MSG_AGUARDE_5 };
        return { ok: true };
    }
    function resolverManual(t, dados, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        const pode = podeResolver(t, agora);
        if (!pode.ok) return pode;
        const motivo = String((dados && dados.motivo) || '').trim();
        if (motivo.length < MOTIVO_MIN) return { ok: false, erro: 'Informe o motivo (pelo menos ' + MOTIVO_MIN + ' caracteres).' };
        const por = String((dados && (dados.usuario || dados.por)) || '');
        t.status_antes = t.status;
        t.status = 'resolvida_manual';
        t.resolucao = { motivo, por, em: iso(agora) };
        t.atualizada_em = iso(agora);
        t.mensagem = 'Resolvida manualmente por ' + (por || 'Administrador') + ': ' + motivo;
        guarda(t);
        return { ok: true };
    }

    const api = { podeResolver, resolverManual, MSG_CONFLITO, MSG_AGUARDE_5, BLOQUEADAS, decidir, escopoDe, iniciar, aplicarRetorno, aplicarConsulta, jaIncerta, tentativas, ENVIANDO_RECENTE_MS, DESCONHECIDO_MIN_MS, FINAIS, MSG_AINDA_NAO, MSG_DENEGADA, MSG_DUPLICIDADE, MSG_SEM_RESPOSTA, MSG_CANCELADA, MSG_INCERTA_CONTINGENCIA, MSG_INCERTA_SVC, tpEmisDe };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfeEnvioCore = api;
})(typeof window !== 'undefined' ? window : null);
