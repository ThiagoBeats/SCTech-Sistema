'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/nfe-envio-core.js');

const T0 = Date.UTC(2026, 11, 1, 13, 0, 0);
const MIN5 = E.DESCONHECIDO_MIN_MS;
const ctx = (extra) => Object.assign({ serie: '1', ambiente: 'homologacao', agora: T0 }, extra || {});
const dados = (n, extra) => Object.assign({ chave: String(n).padStart(44, '0'), numero: n, serie: '1', cnf: '12345678', ambiente: 'homologacao' }, extra || {});

test('sem tentativas: numero novo', () => {
    assert.deepStrictEqual(E.decidir({}, ctx()), { acao: 'novo' });
    assert.deepStrictEqual(E.decidir({ nfe_tentativas: 'lixo' }, ctx()), { acao: 'novo' });
    assert.deepStrictEqual(E.decidir(null, ctx()), { acao: 'novo' });
});

test('iniciar grava a tentativa como enviando ANTES do envio (id = chave, guarda cnf); reabrir a mesma chave conta mais um envio', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(5), T0);
    assert.strictEqual(ped.nfe_tentativas.length, 1);
    assert.deepStrictEqual([t.id, t.numero, t.serie, t.cnf, t.ambiente, t.status, t.envios], [dados(5).chave, 5, '1', '12345678', 'homologacao', 'enviando', 1]);
    E.aplicarRetorno(t, { resultado: 'rejeitada', cStat: 225, xMotivo: 'Falha no Schema XML' }, T0 + 1000);
    const t2 = E.iniciar(ped, dados(5), T0 + 5000);
    assert.strictEqual(t2, t);
    assert.strictEqual(ped.nfe_tentativas.length, 1);
    assert.deepStrictEqual([t.status, t.envios], ['enviando', 2]);
});

test('enviando recente (clique duplo / outra aba): aguardar; antigo: consultar a chave', () => {
    const ped = {};
    E.iniciar(ped, dados(1), T0);
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 30 * 1000 })).acao, 'aguardar');
    const d = E.decidir(ped, ctx({ agora: T0 + E.ENVIANDO_RECENTE_MS + 1 }));
    assert.deepStrictEqual([d.acao, d.tentativa.id], ['consultar', dados(1).chave]);
});

test('autorizada: guarda protocolo, xml_proc, cStat; nova emissao no mesmo ambiente pede confirmacao; outro ambiente segue', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(3), T0);
    E.aplicarRetorno(t, { ok: true, resultado: 'autorizada', cStat: 100, xMotivo: 'Autorizado o uso da NF-e', protocolo: '135260000000001', dhRecbto: '2026-12-01T10:00:00-03:00', xml_proc: '<nfeProc/>' }, T0 + 5);
    assert.deepStrictEqual([t.status, t.cstat, t.protocolo, t.xml_proc, t.dh_recbto], ['autorizada', '100', '135260000000001', '<nfeProc/>', '2026-12-01T10:00:00-03:00']);
    assert.strictEqual(t.historico.length, 1);
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'ja_autorizada');
    assert.strictEqual(E.decidir(ped, ctx({ ambiente: 'producao' })).acao, 'novo');
    assert.strictEqual(E.iniciar(ped, dados(3), T0 + 9), null);   // nunca reabre
});

test('rejeitada: reaproveita o MESMO numero e cNF (mesma serie/ambiente); outra serie ou ambiente pede numero novo', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(9), T0);
    E.aplicarRetorno(t, { resultado: 'rejeitada', cStat: 539, xMotivo: 'x' }, T0);
    assert.strictEqual(t.status, 'rejeitada');
    assert.match(t.mensagem, /539/);
    const d = E.decidir(ped, ctx());
    assert.deepStrictEqual([d.acao, d.tentativa.numero, d.tentativa.cnf], ['reusar', 9, '12345678']);
    assert.strictEqual(E.decidir(ped, ctx({ serie: '2' })).acao, 'novo');
    assert.strictEqual(E.decidir(ped, ctx({ ambiente: 'producao' })).acao, 'novo');
});

test('denegada consome o numero: proxima emissao e nova e a chave nao reabre', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(4), T0);
    E.aplicarRetorno(t, { resultado: 'denegada', cStat: 302, xMotivo: 'Irregularidade fiscal do destinatario' }, T0);
    assert.strictEqual(t.status, 'denegada');
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'novo');
    assert.strictEqual(E.iniciar(ped, dados(4), T0 + 1), null);
});

test('duplicidade (204/539) vira desconhecido incerto: so consulta, nunca numero novo', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(6), T0);
    E.aplicarRetorno(t, { resultado: 'duplicidade', cStat: 539, xMotivo: 'Duplicidade' }, T0 + 1);
    assert.deepStrictEqual([t.status, t.incerta], ['desconhecido', true]);
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'consultar');
    assert.strictEqual(E.decidir(ped, ctx({ serie: '9' })).acao, 'consultar');
});

test('desconhecido (queda) bloqueia: so consultar; resposta estranha tambem e desconhecida', () => {
    const ped = {};
    const a = E.iniciar(ped, dados(1), T0);
    E.aplicarRetorno(a, { resultado: 'desconhecido' }, T0 + 1);
    assert.strictEqual(a.status, 'desconhecido');
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'consultar');
    const b = E.iniciar({}, dados(2), T0);
    E.aplicarRetorno(b, { resultado: 'coisa-estranha' }, T0);
    assert.strictEqual(b.status, 'desconhecido');
    E.aplicarRetorno(b, undefined, T0);
    assert.strictEqual(b.status, 'desconhecido');
    const c = E.iniciar({}, dados(3), T0);
    E.aplicarRetorno(c, { ok: false, erro: 'codigo_novo' }, T0);
    assert.strictEqual(c.status, 'desconhecido');
});

test('erros sem contato com a SEFAZ viram nao_enviada com mensagem e o mesmo numero e reaproveitado', () => {
    for (const erro of ['xml_invalido', 'cnpj_diferente', 'certificado_nao_carregado', 'producao_bloqueada']) {
        const ped = {};
        const t = E.iniciar(ped, dados(7), T0);
        E.aplicarRetorno(t, { ok: false, erro, erros_xsd: [{ linha: 1, mensagem: 'x' }] }, T0 + 1);
        assert.strictEqual(t.status, 'nao_enviada', erro);
        assert.ok(t.mensagem.length > 5, erro);
        const d = E.decidir(ped, ctx({ agora: T0 + 2 }));
        assert.deepStrictEqual([d.acao, d.tentativa.numero], ['reusar', 7], erro);
    }
    const t = E.iniciar({}, dados(8), T0);
    E.aplicarRetorno(t, { ok: false, erro: 'xml_invalido', erros_xsd: [{ linha: 3, mensagem: 'faltou emit' }] }, T0);
    assert.deepStrictEqual(t.erros_xsd, [{ linha: 3, mensagem: 'faltou emit' }]);
    const u = E.iniciar({}, dados(9), T0);
    E.aplicarRetorno(u, { resultado: 'nao_enviada', mensagem: 'sem internet' }, T0);
    assert.deepStrictEqual([u.status, u.mensagem], ['nao_enviada', 'sem internet']);
});

test('em_andamento: nada muda, continua enviando e aguardando', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(10), T0);
    E.aplicarRetorno(t, { ok: false, erro: 'em_andamento' }, T0 + 1000);
    assert.strictEqual(t.status, 'enviando');
    assert.strictEqual(t.atualizada_em, new Date(T0).toISOString());
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 1000 })).acao, 'aguardar');
});

test('consulta autorizada: registra sem reenviar (protocolo/xml_proc); denegada consome numero; inconclusiva nao muda', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(11), T0);
    E.aplicarRetorno(t, { resultado: 'desconhecido' }, T0);
    assert.deepStrictEqual(E.aplicarConsulta(t, { situacao: 'desconhecido' }, T0 + 10), { mudou: false, situacao: 'desconhecido' });
    assert.deepStrictEqual(E.aplicarConsulta(t, undefined, T0 + 10), { mudou: false, situacao: 'desconhecido' });
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'consultar');
    const r = E.aplicarConsulta(t, { situacao: 'autorizada', cStat: 100, xMotivo: 'Autorizado', protocolo: '1352600', xml_proc: '<nfeProc/>' }, T0 + 20);
    assert.deepStrictEqual([r.mudou, t.status, t.protocolo, t.xml_proc], [true, 'autorizada', '1352600', '<nfeProc/>']);
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'ja_autorizada');
    const p2 = {};
    const u = E.iniciar(p2, dados(12), T0);
    E.aplicarRetorno(u, { resultado: 'desconhecido' }, T0);
    E.aplicarConsulta(u, { situacao: 'denegada', cStat: 301 }, T0 + 1);
    assert.strictEqual(u.status, 'denegada');
    assert.strictEqual(E.decidir(p2, ctx()).acao, 'novo');
});

test('consulta inexistente so libera reuso com 5 min ou mais; antes disso mensagem e nada muda', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(13), T0);
    E.aplicarRetorno(t, { resultado: 'desconhecido', mensagem: 'caiu' }, T0);
    let r = E.aplicarConsulta(t, { situacao: 'inexistente' }, T0 + MIN5 - 1);
    assert.deepStrictEqual([r.mudou, r.cedo, t.status, t.mensagem], [false, true, 'desconhecido', E.MSG_AINDA_NAO]);
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + MIN5 })).acao, 'consultar');
    r = E.aplicarConsulta(t, { situacao: 'inexistente' }, T0 + MIN5);
    assert.deepStrictEqual([r.mudou, t.status], [true, 'nao_enviada']);
    const d = E.decidir(ped, ctx({ agora: T0 + MIN5 }));
    assert.deepStrictEqual([d.acao, d.tentativa.numero], ['reusar', 13]);
    // enviando antigo (sem resposta) tambem espera 5 min
    const q = {};
    const e = E.iniciar(q, dados(14), T0);
    assert.strictEqual(E.aplicarConsulta(e, { situacao: 'inexistente' }, T0 + 3 * 60 * 1000).cedo, true);
});

test('rejeitada de chave que ja foi incerta: consulta antes (mesmo trocando serie/ambiente); a regra dos 5 min vale tambem para ela', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(20), T0);
    E.aplicarRetorno(t, { resultado: 'desconhecido' }, T0);
    E.aplicarConsulta(t, { situacao: 'inexistente' }, T0 + MIN5);
    E.iniciar(ped, dados(20), T0 + MIN5 + 1);
    E.aplicarRetorno(t, { resultado: 'rejeitada', cStat: 539, xMotivo: 'dup' }, T0 + MIN5 + 2);
    assert.strictEqual(E.jaIncerta(t), true);
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + MIN5 + 3 })).acao, 'consultar');
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + MIN5 + 3, serie: '2' })).acao, 'consultar');
    assert.strictEqual(E.aplicarConsulta(t, { situacao: 'inexistente' }, T0 + MIN5 + 10).cedo, true);
    // rejeitada comum continua reusando direto
    const p2 = {};
    E.aplicarRetorno(E.iniciar(p2, dados(21), T0), { resultado: 'rejeitada', cStat: 225 }, T0);
    assert.strictEqual(E.decidir(p2, ctx()).acao, 'reusar');
});

test('consulta cancelada: autorizada vira cancelada (numero consumido, nova emissao pede confirmacao)', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(30), T0);
    E.aplicarRetorno(t, { resultado: 'autorizada', cStat: 100, protocolo: 'P1', xml_proc: '<nfeProc/>' }, T0);
    const r = E.aplicarConsulta(t, { situacao: 'cancelada', cStat: 101, xMotivo: 'Cancelamento homologado' }, T0 + 1);
    assert.deepStrictEqual([r.mudou, t.status, t.protocolo], [true, 'cancelada', 'P1']);
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'ja_autorizada');
    assert.strictEqual(E.iniciar(ped, dados(30), T0 + 2), null);
    // desconhecido -> cancelada tambem
    const p2 = {};
    const u = E.iniciar(p2, dados(31), T0);
    E.aplicarRetorno(u, { resultado: 'desconhecido' }, T0);
    E.aplicarConsulta(u, { situacao: 'cancelada', cStat: 101 }, T0 + 1);
    assert.strictEqual(u.status, 'cancelada');
    assert.strictEqual(E.decidir(p2, ctx()).acao, 'ja_autorizada');
});

test('consulta nunca rebaixa autorizada/denegada/cancelada (inexistente, desconhecido, outra situacao): nada muda', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(40), T0);
    E.aplicarRetorno(t, { resultado: 'autorizada', cStat: 100, protocolo: 'P', xml_proc: '<x/>' }, T0);
    const antes = JSON.stringify(t);
    for (const c of [{ situacao: 'inexistente' }, { situacao: 'desconhecido' }, { situacao: 'autorizada' }, { situacao: 'denegada' }, undefined]) {
        assert.strictEqual(E.aplicarConsulta(t, c, T0 + 10 * MIN5).mudou, false);
        assert.strictEqual(JSON.stringify(t), antes);
    }
    for (const st of ['denegada', 'cancelada']) {
        const u = E.iniciar({}, dados(41), T0);
        E.aplicarRetorno(u, { resultado: st === 'denegada' ? 'denegada' : 'autorizada' }, T0);
        if (st === 'cancelada') E.aplicarConsulta(u, { situacao: 'cancelada' }, T0 + 1);
        const a = JSON.stringify(u);
        for (const sit of ['inexistente', 'autorizada', 'cancelada']) assert.strictEqual(E.aplicarConsulta(u, { situacao: sit }, T0 + 10 * MIN5).mudou, false);
        assert.strictEqual(JSON.stringify(u), a);
    }
});

test('autorizada em qualquer posicao pede confirmacao (nao so a ultima); a ultima tentativa nao_enviada de outra serie nao reusa', () => {
    const ped = {};
    E.aplicarRetorno(E.iniciar(ped, dados(1), T0), { resultado: 'autorizada' }, T0);
    E.aplicarRetorno(E.iniciar(ped, dados(2), T0 + 1), { resultado: 'autorizada' }, T0 + 1);
    E.aplicarRetorno(E.iniciar(ped, dados(3, { serie: '9' }), T0 + 2), { resultado: 'nao_enviada', mensagem: 'x' }, T0 + 2);
    const d = E.decidir(ped, ctx({ agora: T0 + 3 }));
    assert.deepStrictEqual([d.acao, d.tentativa.numero], ['ja_autorizada', 2]);
});

test('historico fica limitado a 20', () => {
    const t = E.iniciar({}, dados(1), T0);
    for (let i = 0; i < 40; i++) E.aplicarRetorno(t, { resultado: 'rejeitada', cStat: 225 }, T0 + i);
    assert.strictEqual(t.historico.length, 20);
});

// ---------- fix round 1 ----------
test('539 em loop: duplicidade -> consulta inexistente (>=5 min) -> conflito (sem reenvio nem numero novo) -> resolverManual -> novo', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(50), T0);
    E.aplicarRetorno(t, { resultado: 'duplicidade', cStat: 539, xMotivo: 'Duplicidade' }, T0 + 1);
    assert.strictEqual(E.aplicarConsulta(t, { situacao: 'inexistente' }, T0 + 1000).cedo, true);
    const r = E.aplicarConsulta(t, { situacao: 'inexistente', cStat: 217 }, T0 + 1 + MIN5);
    assert.deepStrictEqual([r.mudou, t.status, t.mensagem], [true, 'conflito', E.MSG_CONFLITO]);
    assert.match(t.mensagem, /Peça ao administrador para liberar um número novo/);
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 1e9 })).acao, 'conflito');
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 1e9, serie: '2' })).acao, 'conflito');
    assert.strictEqual(E.iniciar(ped, dados(50), T0 + 1e9), null);
    assert.strictEqual(E.aplicarConsulta(t, { situacao: 'inexistente' }, T0 + 1e9).mudou, false);
    assert.strictEqual(E.podeResolver(t, T0 + 2 + MIN5).ok, true);
    assert.strictEqual(E.resolverManual(t, { motivo: 'abc', usuario: 'Ana' }, T0 + MIN5 + 5).ok, false);
    assert.strictEqual(t.status, 'conflito');
    assert.strictEqual(E.resolverManual(t, { motivo: 'Numero ja usado por outro sistema', usuario: 'Ana' }, T0 + MIN5 + 6).ok, true);
    assert.deepStrictEqual([t.status, t.status_antes, t.resolucao.por, t.historico[t.historico.length - 1].status], ['resolvida_manual', 'conflito', 'Ana', 'resolvida_manual']);
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 2 * MIN5 })).acao, 'novo');
    assert.strictEqual(E.iniciar(ped, dados(50), T0 + 2 * MIN5), null);
    // duplicidade seguida de outro resultado limpa a marca: inexistente comum vira nao_enviada
    const q = {};
    const u = E.iniciar(q, dados(51), T0);
    E.aplicarRetorno(u, { resultado: 'duplicidade', cStat: 204 }, T0);
    E.aplicarRetorno(u, { resultado: 'desconhecido' }, T0 + 1);
    E.aplicarConsulta(u, { situacao: 'inexistente' }, T0 + 1 + MIN5);
    assert.strictEqual(u.status, 'nao_enviada');
});

test('resolverManual em desconhecido preso: 5 min e motivo; recusa em enviando recente e em finais', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(60), T0);
    E.aplicarRetorno(t, { resultado: 'desconhecido' }, T0);
    const cedo = E.resolverManual(t, { motivo: 'motivo valido', usuario: 'x' }, T0 + MIN5 - 1);
    assert.deepStrictEqual([cedo.ok, cedo.erro, t.status], [false, E.MSG_AGUARDE_5, 'desconhecido']);
    assert.strictEqual(E.resolverManual(t, { motivo: ' ', usuario: 'x' }, T0 + MIN5).ok, false);
    assert.strictEqual(E.resolverManual(t, { motivo: 'motivo valido', usuario: 'x' }, T0 + MIN5).ok, true);
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + MIN5 + 1 })).acao, 'novo');
    const a = E.iniciar({}, dados(61), T0);
    E.aplicarRetorno(a, { resultado: 'autorizada' }, T0);
    assert.strictEqual(E.resolverManual(a, { motivo: 'motivo valido', usuario: 'x' }, T0 + MIN5).ok, false);
    const r = E.iniciar({}, dados(62), T0);
    E.aplicarRetorno(r, { resultado: 'rejeitada', cStat: 225 }, T0);
    assert.strictEqual(E.podeResolver(r, T0 + MIN5).ok, false);
});

test('erros anteriores ao envio (todos os codigos de servidor/nfe.js) viram nao_enviada; so codigo desconhecido fica desconhecido', () => {
    for (const erro of ['xml_invalido', 'cnpj_diferente', 'certificado_nao_carregado', 'producao_bloqueada', 'uf_invalida', 'ambiente', 'chave', 'json']) {
        const ped = {};
        const t = E.iniciar(ped, dados(70), T0);
        E.aplicarRetorno(t, { ok: false, erro }, T0 + 1);
        assert.strictEqual(t.status, 'nao_enviada', erro);
        assert.ok(!t.incerta, erro);
        assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 2 })).acao, 'reusar', erro);
    }
    for (const erro of ['interno', 'codigo_novo']) {
        const t = E.iniciar({}, dados(71), T0);
        E.aplicarRetorno(t, { ok: false, erro }, T0 + 1);
        assert.strictEqual(t.status, 'desconhecido', erro);
    }
});

test('aplicarRetorno nao rebaixa desfecho final (autorizada, denegada, cancelada, conflito, resolvida_manual)', () => {
    for (const st of ['autorizada', 'denegada', 'cancelada', 'conflito', 'resolvida_manual']) {
        const t = E.iniciar({}, dados(80), T0);
        t.status = st; t.protocolo = 'P';
        const antes = JSON.stringify(t);
        for (const r of [{ resultado: 'rejeitada', cStat: 225 }, { resultado: 'desconhecido' }, { ok: false, erro: 'xml_invalido' }, { resultado: 'autorizada' }]) {
            E.aplicarRetorno(t, r, T0 + 99);
            assert.strictEqual(JSON.stringify(t), antes, st);
        }
    }
});

// ---------- contingencia SVC (ctx.tpEmis 6|7) ----------
const chaveN = (n, tp) => String(n).padStart(43, '0') + String(tp);
test('contingencia: tentativa normal desconhecido/enviando antigo/conflito/rejeitada incerta bloqueia; nada e enviado', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(7, { chave: chaveN(7, 1) }), T0);
    E.aplicarRetorno(t, { resultado: 'desconhecido', mensagem: 'x' }, T0 + 1);
    assert.strictEqual(t.status, 'desconhecido');
    const d = E.decidir(ped, ctx({ agora: T0 + MIN5 + 10, tpEmis: 6 }));
    assert.deepStrictEqual([d.acao, d.tentativa.id], ['bloqueio_contingencia', t.id]);
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + MIN5 + 10 })).acao, 'consultar');
    // enviando antigo
    const p2 = {}; E.iniciar(p2, dados(8, { chave: chaveN(8, 1) }), T0);
    assert.strictEqual(E.decidir(p2, ctx({ agora: T0 + E.ENVIANDO_RECENTE_MS + 1, tpEmis: 7 })).acao, 'bloqueio_contingencia');
    // conflito
    const p3 = {}; const c3 = E.iniciar(p3, dados(9, { chave: chaveN(9, 1) }), T0); c3.status = 'conflito';
    assert.strictEqual(E.decidir(p3, ctx({ tpEmis: 6 })).acao, 'bloqueio_contingencia');
    // rejeitada que ja foi incerta
    const p4 = {}; const c4 = E.iniciar(p4, dados(10, { chave: chaveN(10, 1) }), T0); E.aplicarRetorno(c4, { resultado: 'rejeitada', cStat: 225 }, T0 + 1); c4.incerta = true;
    assert.strictEqual(E.decidir(p4, ctx({ tpEmis: 6 })).acao, 'bloqueio_contingencia');
    assert.ok(E.MSG_INCERTA_CONTINGENCIA.startsWith('Esta NF-e ficou sem resposta da SEFAZ normal.'));
});

test('contingencia: nao_enviada/rejeitada reusam o numero (nova tentativa, nova chave com tpEmis); a tentativa SVC pendente consulta', () => {
    const ped = {};
    const t1 = E.iniciar(ped, dados(11, { chave: chaveN(11, 1) }), T0);
    assert.strictEqual(t1.tpEmis, 1);
    E.aplicarRetorno(t1, { resultado: 'nao_enviada', mensagem: 'sem rede' }, T0 + 1);
    assert.strictEqual(t1.sem_conexao, true);
    const d = E.decidir(ped, ctx({ tpEmis: 6 }));
    assert.deepStrictEqual([d.acao, d.tentativa.numero], ['reusar', 11]);
    const t2 = E.iniciar(ped, dados(11, { chave: chaveN(11, 6), tpEmis: 6 }), T0 + 100);
    assert.notStrictEqual(t2, t1);
    assert.strictEqual(ped.nfe_tentativas.length, 2);
    assert.strictEqual(t2.tpEmis, 6);
    assert.strictEqual(t1.status, 'nao_enviada');   // a tentativa antiga continua nao_enviada
    // tentativa SVC pendente com o modo ligado: consulta (nao bloqueia)
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + E.ENVIANDO_RECENTE_MS + 200, tpEmis: 6 })).acao, 'consultar');
    // SVC rejeitada: reusa a SVC
    E.aplicarRetorno(t2, { resultado: 'rejeitada', cStat: 225, xMotivo: 'x' }, T0 + 300);
    const d2 = E.decidir(ped, ctx({ tpEmis: 6 }));
    assert.deepStrictEqual([d2.acao, d2.tentativa.id], ['reusar', t2.id]);
    // numero usado so uma vez no conjunto de numeros
    const NE = require('../js/nfe-evento-core.js');
    assert.deepStrictEqual([...NE.numerosUsados({ pedidos: [ped], notas: [], serie: 1, ambiente: 'homologacao' })], [11]);
});

test('sem_conexao so em nao_enviada vindo da rede; some em outros retornos', () => {
    const ped = {}; const t = E.iniciar(ped, dados(12), T0);
    E.aplicarRetorno(t, { resultado: 'nao_enviada', mensagem: 'sem rede' }, T0 + 1);
    assert.strictEqual(t.sem_conexao, true);
    E.iniciar(ped, dados(12), T0 + 2);
    E.aplicarRetorno(t, { erro: 'certificado_nao_carregado' }, T0 + 3);
    assert.strictEqual(t.sem_conexao, false);
});

test('SVC incerta (6/7) bloqueia emissao normal (bloqueio_svc); com o modo ligado consulta; normal incerta continua consultando', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(20, { chave: chaveN(20, 7), tpEmis: 7 }), T0);
    const agora = T0 + MIN5 + 10;
    assert.strictEqual(E.decidir(ped, ctx({ agora })).acao, 'bloqueio_svc');
    assert.strictEqual(E.decidir(ped, ctx({ agora, tpEmis: 1 })).acao, 'bloqueio_svc');
    assert.strictEqual(E.decidir(ped, ctx({ agora, tpEmis: 7 })).acao, 'consultar');
    E.aplicarRetorno(t, { resultado: 'desconhecido', mensagem: 'x' }, T0 + 1);
    assert.strictEqual(E.decidir(ped, ctx({ agora })).acao, 'bloqueio_svc');
    t.status = 'conflito';
    assert.strictEqual(E.decidir(ped, ctx({ agora })).acao, 'bloqueio_svc');
    const p2 = {}; const r = E.iniciar(p2, dados(21, { chave: chaveN(21, 6), tpEmis: 6 }), T0);
    E.aplicarRetorno(r, { resultado: 'rejeitada', cStat: 225 }, T0 + 1); r.incerta = true;
    assert.strictEqual(E.decidir(p2, ctx()).acao, 'bloqueio_svc');
    const p3 = {}; E.iniciar(p3, dados(22, { chave: chaveN(22, 1) }), T0);
    assert.strictEqual(E.decidir(p3, ctx({ agora })).acao, 'consultar');
    assert.strictEqual(E.MSG_INCERTA_SVC, 'Esta NF-e ficou sem resposta da contingência SVC. Verifique antes de emitir de novo.');
});

// ---------- NF-e parte 3a, Task 5: escopo da tentativa ----------
const CH_ORIG = '35261211222333000181550010000001231123456780';
const nova = (ped, n, status, extra) => { const t = E.iniciar(ped, dados(n, extra)); t.status = status; return t; };

test('escopo: tentativa sem escopo e venda', () => {
    assert.strictEqual(E.escopoDe({ id: 'x' }), 'venda');
    assert.strictEqual(E.escopoDe(null), 'venda');
    assert.strictEqual(E.escopoDe({ escopo: '4:' + CH_ORIG }), '4:' + CH_ORIG);
});

test('decidir: devolucao autorizada nao bloqueia a venda', () => {
    const ped = {};
    const venda = nova(ped, 1, 'rejeitada');
    nova(ped, 2, 'autorizada', { escopo: '4:' + CH_ORIG });
    const d = E.decidir(ped, ctx({ escopo: 'venda' }));
    assert.strictEqual(d.acao, 'reusar');
    assert.strictEqual(d.tentativa, venda);
});

test('decidir: venda autorizada nao bloqueia a primeira devolucao', () => {
    const ped = {};
    nova(ped, 1, 'autorizada');
    assert.strictEqual(E.decidir(ped, ctx({ escopo: '4:' + CH_ORIG })).acao, 'novo');
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'ja_autorizada');
});

test('decidir: segunda devolucao da mesma original -> ja_autorizada; outra original e independente', () => {
    const ped = {};
    nova(ped, 1, 'autorizada');
    const dev = nova(ped, 2, 'autorizada', { escopo: '4:' + CH_ORIG });
    const d = E.decidir(ped, ctx({ escopo: '4:' + CH_ORIG }));
    assert.strictEqual(d.acao, 'ja_autorizada');
    assert.strictEqual(d.tentativa, dev);
    assert.strictEqual(E.decidir(ped, ctx({ escopo: '4:' + '1'.repeat(44) })).acao, 'novo');
    assert.strictEqual(E.decidir(ped, ctx({ escopo: '2:' + CH_ORIG })).acao, 'novo');
});

test('decidir: tentativa enviando de outro escopo nao faz aguardar nem consultar', () => {
    const ped = {};
    const dev = E.iniciar(ped, dados(2, { escopo: '4:' + CH_ORIG }), T0);
    assert.strictEqual(dev.status, 'enviando');
    assert.strictEqual(E.decidir(ped, ctx({ escopo: 'venda' })).acao, 'novo');
    assert.strictEqual(E.decidir(ped, ctx({ escopo: '4:' + CH_ORIG })).acao, 'aguardar');
});

test('iniciar grava escopo, operacao e ref_chave; venda nao ganha escopo', () => {
    const ped = {};
    const op = { finNFe: '4', tpNF: '0', natOp: 'Devolução', nfref: [{ tipo: 'refNFe', chave: CH_ORIG }] };
    const t = E.iniciar(ped, dados(5, { escopo: '4:' + CH_ORIG, operacao: op, ref_chave: CH_ORIG }));
    assert.strictEqual(t.escopo, '4:' + CH_ORIG);
    assert.deepStrictEqual(t.operacao, op);
    assert.notStrictEqual(t.operacao, op);   // copia
    assert.strictEqual(t.ref_chave, CH_ORIG);
    assert.strictEqual(t.finalidade, '4');
    assert.strictEqual(t.tp_nf, '0');
    const v = E.iniciar(ped, dados(6));
    assert.strictEqual('escopo' in v, false);
    assert.strictEqual('operacao' in v, false);
});

test('decidir sem ctx.escopo se comporta como hoje (tentativas sem escopo)', () => {
    const ped = {};
    nova(ped, 1, 'rejeitada');
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'reusar');
    assert.strictEqual(E.decidir(ped, ctx({ escopo: undefined })).acao, 'reusar');
});

test('iniciar grava itens_ref; o reuso de rejeitada atualiza operacao, tp_nf e finalidade', () => {
    const ped = {};
    const op1 = { finNFe: '4', tpNF: '0', natOp: 'A' };
    const t = E.iniciar(ped, dados(7, { escopo: '4:' + CH_ORIG, operacao: op1, ref_chave: CH_ORIG, itens_ref: [2, 1] }));
    assert.deepStrictEqual(t.itens_ref, [2, 1]);
    t.status = 'rejeitada';
    const op2 = { finNFe: '3', tpNF: '1', natOp: 'B' };
    const t2 = E.iniciar(ped, dados(7, { escopo: '4:' + CH_ORIG, operacao: op2, ref_chave: CH_ORIG, itens_ref: [1] }));
    assert.strictEqual(t2, t);
    assert.deepStrictEqual([t.operacao.natOp, t.tp_nf, t.finalidade, t.itens_ref], ['B', '1', '3', [1]]);
});

test('iniciar grava det_export (cópia profunda) e no reenvio grava o novo', () => {
    const ped = {};
    const de1 = { '0:av:1': [{ nDraw: '1' }] };
    const t = E.iniciar(ped, dados(8, { detExport: de1 }));
    assert.deepStrictEqual(t.det_export, de1);
    de1['0:av:1'][0].nDraw = 'mudou';
    assert.strictEqual(t.det_export['0:av:1'][0].nDraw, '1');
    t.status = 'rejeitada';
    const de2 = { '0:av:1': [{ nDraw: '2' }] };
    E.iniciar(ped, dados(8, { operacao: { finNFe: '1', tpNF: '1' }, detExport: de2 }));
    assert.deepStrictEqual(t.det_export, de2);
});

test('iniciar sem detExport não cria o campo', () => {
    const t = E.iniciar({}, dados(9, { operacao: { finNFe: '1', tpNF: '1' } }));
    assert.ok(!('det_export' in t));
    const t2 = E.iniciar({}, dados(10, { detExport: {} }));
    assert.ok(!('det_export' in t2));
});

test('iniciar: reenvio com operacao e sem detExport apaga o det_export antigo; sem operacao mantem', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(11, { operacao: { finNFe: '1', tpNF: '1' }, detExport: { 'k': [{ nDraw: '1', nRE: '', chNFe: '', qExport: '' }] } }));
    assert.ok('det_export' in t);
    t.status = 'rejeitada';
    E.iniciar(ped, dados(11, { detExport: { 'k': [{ nDraw: '1', nRE: '', chNFe: '', qExport: '' }] } }));   // sem operacao: nao mexe
    t.status = 'rejeitada';
    E.iniciar(ped, dados(11, {}));
    assert.deepStrictEqual(t.det_export, { 'k': [{ nDraw: '1', nRE: '', chNFe: '', qExport: '' }] });
    t.status = 'rejeitada';
    E.iniciar(ped, dados(11, { operacao: { finNFe: '1', tpNF: '1' } }));
    assert.ok(!('det_export' in t));
});

test('iniciar: detExport so com listas vazias ou registros em branco nao grava e limpa no reenvio', () => {
    const vazio = { k: [], j: [{ nDraw: '', nRE: '  ', chNFe: '', qExport: '' }] };
    const ped = {};
    const t = E.iniciar(ped, dados(12, { detExport: vazio }));
    assert.ok(!('det_export' in t));
    E.iniciar(ped, dados(13, { detExport: { k: [{ nDraw: '5', nRE: '', chNFe: '', qExport: '' }] } }));
    const t2 = ped.nfe_tentativas[1];
    assert.ok('det_export' in t2);
    t2.status = 'rejeitada';
    E.iniciar(ped, dados(13, { operacao: { finNFe: '1', tpNF: '1' }, detExport: vazio }));
    assert.ok(!('det_export' in t2));
});

const NI = require('../js/nota-ibs-item-core.js');
const IBS_1 = { 'k': { estorno: { vIBS: '1,50', vCBS: '', dPerda: '' }, transf: { competApur: '', vIBS: '', vCBS: '' } } };
const IBS_2 = { 'k': { estorno: { vIBS: '2,50', vCBS: '', dPerda: '' }, transf: { competApur: '', vIBS: '', vCBS: '' } } };
const IBS_VAZIO = { 'k': { estorno: { vIBS: '', vCBS: ' ', dPerda: '' }, transf: { competApur: '', vIBS: '', vCBS: '' } }, 'j': null };

test('iniciar grava ibs_item (cópia profunda) e no reenvio da mesma chave grava o novo', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(20, { ibsItem: IBS_1 }));
    assert.deepStrictEqual(t.ibs_item, { k: NI.normalizar(IBS_1.k) });
    IBS_1.k.estorno.vIBS = 'mudou';
    assert.strictEqual(t.ibs_item.k.estorno.vIBS, '1,50');
    IBS_1.k.estorno.vIBS = '1,50';
    t.status = 'rejeitada';
    E.iniciar(ped, dados(20, { operacao: { finNFe: '1', tpNF: '1' }, ibsItem: IBS_2 }));
    assert.deepStrictEqual(t.ibs_item, { k: NI.normalizar(IBS_2.k) });
});

test('iniciar sem ibsItem não cria o campo', () => {
    const t = E.iniciar({}, dados(21, { operacao: { finNFe: '1', tpNF: '1' } }));
    assert.ok(!('ibs_item' in t));
    assert.ok(!('ibs_item' in E.iniciar({}, dados(22, { ibsItem: {} }))));
});

test('iniciar: ibsItem só de campos vazios não grava', () => {
    assert.ok(!('ibs_item' in E.iniciar({}, dados(23, { ibsItem: IBS_VAZIO }))));
});

test('iniciar: reenvio sem ibsItem apaga o antigo (só com operacao)', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(24, { operacao: { finNFe: '1', tpNF: '1' }, ibsItem: IBS_1 }));
    assert.ok('ibs_item' in t);
    t.status = 'rejeitada';
    E.iniciar(ped, dados(24, {}));   // sem operacao: mantem
    assert.deepStrictEqual(t.ibs_item, { k: NI.normalizar(IBS_1.k) });
    t.status = 'rejeitada';
    E.iniciar(ped, dados(24, { operacao: { finNFe: '1', tpNF: '1' }, ibsItem: IBS_VAZIO }));
    assert.ok(!('ibs_item' in t));
});

test('iniciar: ibs_item guarda só as chaves com dados, já normalizadas (uma vazia some, outra com dados fica)', () => {
    const t = E.iniciar({}, dados(25, { ibsItem: { vazia: { estorno: { vIBS: ' ', vCBS: '', dPerda: '' } }, cheia: { ajuste: { competApur: ' 2026-11 ', vIBS: '100,00', vCBS: '0' } }, lixo: 7 } }));
    assert.deepStrictEqual(Object.keys(t.ibs_item), ['cheia']);
    assert.strictEqual(t.ibs_item.cheia.ajuste.competApur, '2026-11');
    assert.deepStrictEqual(t.ibs_item.cheia, NI.normalizar({ ajuste: { competApur: '2026-11', vIBS: '100,00', vCBS: '0' } }));
});

// ---------- NF-e parte 3c3: dados por item e campos novos da operacao ----------
const chvR = n => { const c43 = '35261211222333000181550010000001' + String(n).padStart(3, '0') + String(n).padStart(8, '0'); return c43 + require('../js/nfe-xml-core.js').dv(c43); };

test('iniciar: guarda ref_item e pag_antecipado_item normalizados, so os nao vazios', () => {
    const op = { finNFe: '5', tpNF: '1', tpNFCredito: '01', tpNFDebito: '', refItens: '1', pagAntecipado: [chvR(9)] };
    const t = E.iniciar({}, dados(30, { operacao: op, refItem: { a: { indRefPerda: ' 2 ' }, b: { indRefPerda: ' ' }, c: 7, d: null }, pagAntecipadoItem: { a: [' ' + chvR(1) + ' ', ''], b: [], c: ['', ' '], d: 'x' } }));
    assert.deepStrictEqual(t.ref_item, { a: { indRefPerda: '2' } });
    assert.deepStrictEqual(t.pag_antecipado_item, { a: [chvR(1)] });
    assert.strictEqual(t.finalidade, '5');
    assert.deepStrictEqual([t.operacao.tpNFCredito, t.operacao.tpNFDebito, t.operacao.refItens, t.operacao.pagAntecipado], ['01', '', '1', [chvR(9)]]);
    op.pagAntecipado.push('x');
    assert.deepStrictEqual(t.operacao.pagAntecipado, [chvR(9)]);
    assert.strictEqual(E.iniciar({}, dados(31, { operacao: { finNFe: '6', tpNF: '1' } })).finalidade, '6');
});

test('iniciar: sem os campos novos a tentativa fica igual', () => {
    const t = E.iniciar({}, dados(32, { operacao: { finNFe: '1', tpNF: '1' }, refItem: {}, pagAntecipadoItem: { a: [] } }));
    assert.ok(!('ref_item' in t) && !('pag_antecipado_item' in t));
    const u = E.iniciar({}, dados(33, {}));
    assert.ok(!('ref_item' in u) && !('pag_antecipado_item' in u));
});

test('iniciar: reenvio completo sem eles apaga os antigos; sem operacao mantem; com novos troca', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(34, { operacao: { finNFe: '5', tpNF: '1' }, refItem: { a: { indRefPerda: '1' } }, pagAntecipadoItem: { a: [chvR(1)] } }));
    assert.ok('ref_item' in t && 'pag_antecipado_item' in t);
    t.status = 'rejeitada';
    E.iniciar(ped, dados(34, {}));
    assert.ok('ref_item' in t && 'pag_antecipado_item' in t);
    t.status = 'rejeitada';
    E.iniciar(ped, dados(34, { operacao: { finNFe: '5', tpNF: '1' }, refItem: { a: { indRefPerda: '3' } } }));
    assert.deepStrictEqual(t.ref_item, { a: { indRefPerda: '3' } });
    assert.ok(!('pag_antecipado_item' in t));
    t.status = 'rejeitada';
    E.iniciar(ped, dados(34, { operacao: { finNFe: '5', tpNF: '1' } }));
    assert.ok(!('ref_item' in t) && !('pag_antecipado_item' in t));
});

// ---------- NF-e 3c4: is_item (Imposto Seletivo por item) ----------
const NIS = require('../js/nota-is-item-core.js');

test('iniciar: guarda is_item normalizado, só as chaves não vazias', () => {
    const t = E.iniciar({}, dados(40, { isItem: { cheia: { vBCIS: ' 100 ', pIS: '7,5', vIS: '7,50' }, vazia: { vBCIS: ' ' }, nula: null } }));
    assert.deepStrictEqual(Object.keys(t.is_item), ['cheia']);
    assert.deepStrictEqual(t.is_item.cheia, NIS.normalizar({ vBCIS: '100', pIS: '7,5', vIS: '7,50' }));
});

test('iniciar: sem isItem a tentativa fica igual', () => {
    assert.ok(!('is_item' in E.iniciar({}, dados(41, {}))));
    assert.ok(!('is_item' in E.iniciar({}, dados(42, { isItem: {} }))));
    assert.ok(!('is_item' in E.iniciar({}, dados(43, { isItem: { a: { vIS: '' } } }))));
});

test('iniciar: reenvio completo sem isItem apaga o antigo', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(44, { operacao: { finNFe: '1', tpNF: '1' }, isItem: { a: { vBCIS: '1', pIS: '1', vIS: '1' } } }));
    assert.ok('is_item' in t);
    t.status = 'rejeitada';
    E.iniciar(ped, dados(44, {}));   // sem operacao: mantem
    assert.ok('is_item' in t);
    t.status = 'rejeitada';
    E.iniciar(ped, dados(44, { operacao: { finNFe: '1', tpNF: '1' }, isItem: { a: { vBCIS: '2', pIS: '1', vIS: '1' } } }));
    assert.strictEqual(t.is_item.a.vBCIS, '2');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(44, { operacao: { finNFe: '1', tpNF: '1' } }));
    assert.ok(!('is_item' in t));
});

test('iniciar: tentativa antiga sem is_item segue normal', () => {
    const ped = { nfe_tentativas: [{ id: String(45).padStart(44, '0'), numero: 45, serie: '1', cnf: '12345678', ambiente: 'homologacao', status: 'rejeitada', envios: 1, erros_xsd: [], historico: [] }] };
    const t = E.iniciar(ped, dados(45, {}));
    assert.strictEqual(t.status, 'enviando');
    assert.ok(!('is_item' in t));
});

// ---------- NF-e 4a: pagamento (varias formas, cartao, troco) ----------
const NP = require('../js/nota-pagamento-core.js');

test('iniciar: guarda pagamento normalizado (formato antigo e novo)', () => {
    const a = E.iniciar({}, dados(50, { pagamento: { tPag: '01', indPag: '0', xPag: 'Permuta' } }));
    assert.deepStrictEqual(a.pagamento, NP.normalizar({ tPag: '01', indPag: '0' }));
    assert.strictEqual(a.pagamento.linhas.length, 1);
    const n = E.iniciar({}, dados(51, { pagamento: { vTroco: ' 1,00 ', linhas: [{ tPag: ' 03 ', vPag: ' 10,00 ', CNPJPag: '11.222.333/0001-81', UFPag: 'sp', card: { tpIntegra: '2', tBand: '06' } }, 'lixo', { tPag: '01' }] } }));
    assert.strictEqual(n.pagamento.linhas.length, 2);
    assert.strictEqual(n.pagamento.vTroco, '1,00');
    assert.strictEqual(n.pagamento.linhas[0].tPag, '03');
    assert.strictEqual(n.pagamento.linhas[0].CNPJPag, '11222333000181');
    assert.strictEqual(n.pagamento.linhas[0].UFPag, 'SP');
    assert.strictEqual(n.pagamento.linhas[0].card.tBand, '06');
});

test('iniciar: sem pagamento a tentativa fica igual', () => {
    assert.ok(!('pagamento' in E.iniciar({}, dados(52, {}))));
    assert.ok(!('pagamento' in E.iniciar({}, dados(53, { pagamento: 'x' }))));
    assert.ok(!('pagamento' in E.iniciar({}, dados(54, { pagamento: [] }))));
});

test('iniciar: reenvio completo sem pagamento apaga o antigo; sem operacao mantem; com novo troca', () => {
    const ped = {};
    const op = { finNFe: '1', tpNF: '1' };
    const t = E.iniciar(ped, dados(55, { operacao: op, pagamento: { tPag: '17' } }));
    assert.strictEqual(t.pagamento.linhas[0].tPag, '17');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(55, {}));   // sem operacao: mantem
    assert.strictEqual(t.pagamento.linhas[0].tPag, '17');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(55, { operacao: op, pagamento: { linhas: [{ tPag: '01', vPag: '5,00' }] } }));
    assert.strictEqual(t.pagamento.linhas[0].tPag, '01');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(55, { operacao: op }));
    assert.ok(!('pagamento' in t));
});

test('iniciar: tentativa antiga sem pagamento segue normal', () => {
    const ped = { nfe_tentativas: [{ id: String(56).padStart(44, '0'), numero: 56, serie: '1', cnf: '12345678', ambiente: 'homologacao', status: 'rejeitada', envios: 1, erros_xsd: [], historico: [] }] };
    const t = E.iniciar(ped, dados(56, {}));
    assert.strictEqual(t.status, 'enviando');
    assert.ok(!('pagamento' in t));
});

// ---------- NF-e 4a: cobranca ----------
const NCb = require('../js/nota-cobranca-core.js');
const COB = { fat: { nFat: ' 9 ', vOrig: '100,00', vLiq: '100,00' }, dup: [{ nDup: '001', dVenc: '2027-01-20', vDup: '100,00' }, { nDup: '', dVenc: '', vDup: '' }] };

test('iniciar: guarda cobranca normalizada', () => {
    const t = E.iniciar({}, dados(60, { cobranca: COB }));
    assert.deepStrictEqual(t.cobranca, NCb.normalizar(COB));
    assert.strictEqual(t.cobranca.fat.nFat, '9');
    assert.strictEqual(t.cobranca.dup.length, 1);
});

test('iniciar: sem cobranca a tentativa fica igual', () => {
    [{}, { cobranca: 'x' }, { cobranca: [] }, { cobranca: {} }, { cobranca: { fat: {}, dup: [{ nDup: '' }] } }].forEach((x, i) => {
        assert.ok(!('cobranca' in E.iniciar({}, dados(61 + i, x))), JSON.stringify(x));
    });
});

test('iniciar: reenvio completo sem cobranca apaga a antiga', () => {
    const ped = {};
    const op = { finNFe: '1', tpNF: '1' };
    const t = E.iniciar(ped, dados(70, { operacao: op, cobranca: COB }));
    assert.strictEqual(t.cobranca.fat.nFat, '9');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(70, {}));   // sem operacao: mantem
    assert.strictEqual(t.cobranca.fat.nFat, '9');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(70, { operacao: op, cobranca: { fat: { nFat: '5', vOrig: '1', vLiq: '1' } } }));
    assert.strictEqual(t.cobranca.fat.nFat, '5');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(70, { operacao: op }));
    assert.ok(!('cobranca' in t));
});

// ---------- NF-e 4b: transporte na tentativa ----------
test('iniciar: guarda o frete normalizado (CNPJ maiusculo, placa sem hifen); sem frete a tentativa nao ganha a chave', () => {
    const t = E.iniciar({}, dados(60, { frete: { modFrete: '1', transporta: { doc: '12abc34501de35', xNome: ' Transp ' }, veiculo: { placa: 'abc-1d23', UF: 'sp' }, volumes: [{ qVol: '2', lacres: [' L1 '] }] } }));
    assert.strictEqual(t.frete.modFrete, '1');
    assert.strictEqual(t.frete.transporta.doc, '12ABC34501DE35');
    assert.strictEqual(t.frete.transporta.xNome, 'Transp');
    assert.strictEqual(t.frete.veiculo.placa, 'ABC1D23');
    assert.deepStrictEqual(t.frete.volumes[0].lacres, ['L1']);
    assert.ok(!('frete' in E.iniciar({}, dados(61, {}))));
    assert.ok(!('frete' in E.iniciar({}, dados(62, { frete: 'x' }))));
    assert.ok(!('frete' in E.iniciar({}, dados(63, { frete: [] }))));
});

test('iniciar: reenvio completo sem frete apaga o antigo; sem operacao mantem; com novo troca', () => {
    const ped = {};
    const op = { finNFe: '1', tpNF: '1' };
    const t = E.iniciar(ped, dados(64, { operacao: op, frete: { modFrete: '3' } }));
    assert.strictEqual(t.frete.modFrete, '3');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(64, {}));
    assert.strictEqual(t.frete.modFrete, '3');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(64, { operacao: op, frete: { modFrete: '0' } }));
    assert.strictEqual(t.frete.modFrete, '0');
    t.status = 'rejeitada';
    E.iniciar(ped, dados(64, { operacao: op }));
    assert.ok(!('frete' in t));
});

test('reenvio de tentativa antiga (frete so com modFrete, sem transporta) monta o XML so com modFrete', async () => {
    const { gerar, empresa, base, noXsd } = require('./nfe-xsd-ajuda.js');
    const antiga = { id: String(65).padStart(44, '0'), numero: 65, serie: '1', cnf: '12345678', ambiente: 'homologacao', status: 'rejeitada', envios: 1, erros_xsd: [], historico: [], frete: { modFrete: '2' } };
    const ped = { nfe_tentativas: [antiga] };
    const t = E.iniciar(ped, dados(65, {}));   // reenvio sem dados novos de transporte: a tentativa antiga continua como estava
    assert.deepStrictEqual(t.frete, { modFrete: '2' });
    const r = gerar(empresa('simples', base()), { frete: t.frete }).r;
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<transp><modFrete>2</modFrete></transp>'));
    assert.ok(!/<transporta>|<retTransp>|<veicTransp>|<vol>/.test(r.xml));
    await noXsd(r.xml, r.chave);
    // normalizar o que ja foi guardado devolve o mesmo (reenvio idempotente) e o XML sai igual
    const NTc = require('../js/nota-transporte-core.js');
    const r2 = gerar(empresa('simples', base()), { frete: NTc.normalizar({ modFrete: '2' }) }).r;
    assert.strictEqual(r2.xml, r.xml);
    // tentativa sem a chave frete (anterior a tudo): XML com modFrete 9
    assert.ok(gerar(empresa('simples', base()), { frete: undefined }).r.xml.includes('<transp><modFrete>9</modFrete></transp>'));
});
