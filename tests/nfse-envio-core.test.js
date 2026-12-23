'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../js/nfse-envio-core.js');

const T0 = Date.UTC(2026, 11, 1, 13, 0, 0);
const ctx = (extra) => Object.assign({ serie: '1', ambiente: 'testes', agora: T0 }, extra || {});
const nfseXml = (id, doc, v) => '<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse"><infNFSe Id="NFS' + '1'.repeat(50) + '"><nNFSe>33</nNFSe><DPS><infDPS Id="' + id + '"><toma><CPF>' + doc + '</CPF></toma><valores><vServPrest><vServ>' + v + '</vServ></vServPrest></valores></infDPS></DPS></infNFSe></NFSe>';
const dados = (n, extra) => Object.assign({ id: 'DPS' + String(n).padStart(42, '0'), numero: n, serie: '1', ambiente: 'testes' }, extra || {});

test('sem tentativas: numero novo', () => {
    assert.deepStrictEqual(E.decidir({}, ctx()), { acao: 'novo' });
    assert.deepStrictEqual(E.decidir({ nfse_tentativas: 'lixo' }, ctx()), { acao: 'novo' });
    assert.deepStrictEqual(E.decidir(null, ctx()), { acao: 'novo' });
});

test('iniciar grava a tentativa como enviando ANTES do envio; reabrir a mesma DPS conta mais um envio', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(5), T0);
    assert.strictEqual(ped.nfse_tentativas.length, 1);
    assert.deepStrictEqual([t.id, t.numero, t.serie, t.ambiente, t.status, t.envios], [dados(5).id, 5, '1', 'testes', 'enviando', 1]);
    E.aplicar(t, { resultado: 'rejeitada', erros: [{ codigo: 'E1', descricao: 'x', complemento: '' }] }, T0 + 1000);
    const t2 = E.iniciar(ped, dados(5), T0 + 5000);
    assert.strictEqual(t2, t);
    assert.strictEqual(ped.nfse_tentativas.length, 1);   // mesmo numero: nao cria outra
    assert.deepStrictEqual([t.status, t.envios, t.erros.length], ['enviando', 2, 0]);
});

test('enviando recente (clique duplo / outra aba): aguardar; antigo: consultar antes de tudo', () => {
    const ped = {};
    E.iniciar(ped, dados(1), T0);
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 30 * 1000 })).acao, 'aguardar');
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + E.ENVIANDO_RECENTE_MS + 1 })).acao, 'consultar');
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + E.ENVIANDO_RECENTE_MS + 1 })).tentativa.id, dados(1).id);
});

test('desconhecido bloqueia: so consultar, mesmo que haja rejeitada depois', () => {
    const ped = {};
    const a = E.iniciar(ped, dados(1), T0);
    E.aplicar(a, { resultado: 'desconhecido', mensagem: 'caiu' }, T0 + 1);
    assert.strictEqual(a.status, 'desconhecido');
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'consultar');
    // qualquer coisa que nao seja um desfecho claro tambem e desconhecido
    const b = E.iniciar({}, dados(2), T0);
    E.aplicar(b, { resultado: 'coisa-estranha' }, T0);
    assert.strictEqual(b.status, 'desconhecido');
    E.aplicar(b, undefined, T0);
    assert.strictEqual(b.status, 'desconhecido');
});

test('consulta: achou -> autorizada (sem reenviar); nao achou -> libera o mesmo numero; inconclusiva -> continua bloqueando', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(7), T0);
    E.aplicar(t, { resultado: 'desconhecido' }, T0);
    assert.deepStrictEqual(E.aplicarConsulta(t, { existe: null, mensagem: 'sem rede' }, T0 + 10), { mudou: false, existe: null });
    assert.strictEqual(t.status, 'desconhecido');
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'consultar');
    // nao achou
    E.aplicarConsulta(t, { existe: false }, T0 + E.DESCONHECIDO_MIN_MS);
    assert.strictEqual(t.status, 'nao_enviada');
    const d = E.decidir(ped, ctx());
    assert.deepStrictEqual([d.acao, d.tentativa.numero], ['reusar', 7]);
    // achou (outro cenario)
    const p2 = {};
    const u = E.iniciar(p2, dados(8), T0);
    E.aplicar(u, { resultado: 'desconhecido' }, T0);
    E.aplicarConsulta(u, { existe: true, chave: '1'.repeat(50), numero: '33', xmlNfse: nfseXml(dados(8).id, '1', '10.00') }, T0 + 30);
    assert.deepStrictEqual([u.status, u.chave, u.numero_nfse], ['autorizada', '1'.repeat(50), '33']);
    assert.strictEqual(E.decidir(p2, ctx()).acao, 'ja_autorizada');
});

test('rejeitada: reaproveita o MESMO numero (mesma serie e ambiente); outra serie ou ambiente pede numero novo', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(9), T0);
    E.aplicar(t, { resultado: 'rejeitada', erros: [{ codigo: 'E0600', descricao: 'd', complemento: 'c' }] }, T0);
    assert.deepStrictEqual(t.erros, [{ codigo: 'E0600', descricao: 'd', complemento: 'c' }]);
    let d = E.decidir(ped, ctx());
    assert.deepStrictEqual([d.acao, d.tentativa.numero], ['reusar', 9]);
    assert.strictEqual(E.decidir(ped, ctx({ serie: '2' })).acao, 'novo');
    assert.strictEqual(E.decidir(ped, ctx({ ambiente: 'producao' })).acao, 'novo');
    // nao_enviada (sem conexao) tambem reaproveita
    E.aplicar(t, { resultado: 'nao_enviada', mensagem: 'sem internet' }, T0);
    assert.strictEqual(t.mensagem, 'sem internet');
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'reusar');
    // 403 do certificado: rejeitada com motivo
    E.aplicar(t, { resultado: 'rejeitada', motivo: 'certificado', erros: [{ codigo: 'HTTP403', descricao: 'x', complemento: '' }] }, T0);
    assert.strictEqual(t.mensagem, 'Certificado recusado pela Receita (TLS).');
});

test('autorizada: guarda chave, numero e XML; nova emissao no mesmo ambiente pede confirmacao; em outro ambiente segue', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(3), T0);
    E.aplicar(t, { resultado: 'autorizada', chave: '2'.repeat(50), numero: '12', xmlNfse: '<NFSe>x</NFSe>' }, T0 + 5);
    assert.deepStrictEqual([t.status, t.chave, t.numero_nfse, t.xml_nfse], ['autorizada', '2'.repeat(50), '12', '<NFSe>x</NFSe>']);
    assert.strictEqual(t.historico.length, 1);
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'ja_autorizada');
    assert.strictEqual(E.decidir(ped, ctx({ ambiente: 'producao' })).acao, 'novo');
});

test('autorizada seguida de nova tentativa rejeitada: a rejeitada e a que e refeita', () => {
    const ped = {};
    E.aplicar(E.iniciar(ped, dados(1), T0), { resultado: 'autorizada', chave: '1'.repeat(50) }, T0);
    E.aplicar(E.iniciar(ped, dados(2), T0 + 100), { resultado: 'rejeitada', erros: [] }, T0 + 100);
    const d = E.decidir(ped, ctx());
    assert.deepStrictEqual([d.acao, d.tentativa.numero], ['reusar', 2]);
});

test('historico fica limitado', () => {
    const t = E.iniciar({}, dados(1), T0);
    for (let i = 0; i < 40; i++) E.aplicar(t, { resultado: 'rejeitada', erros: [] }, T0 + i);
    assert.strictEqual(t.historico.length, 20);
});

test('R2.2: numero_usado descarta a tentativa e a proxima emissao pede numero novo (nunca reaproveita)', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(5), T0);
    E.aplicar(t, { resultado: 'nao_enviada', codigo: 'numero_usado', mensagem: 'x' }, T0);
    assert.strictEqual(t.status, 'descartada');
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'novo');
});

test('R4: desconhecido -> consulta existe:false -> reusar o mesmo Id; a nova decisao antes de reservar coincide (nao aborta por engano)', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(6), T0);
    E.aplicar(t, { resultado: 'desconhecido' }, T0);
    const antes = E.decidir(ped, ctx());
    assert.strictEqual(antes.acao, 'consultar');
    E.aplicarConsulta(t, { existe: false }, T0 + E.DESCONHECIDO_MIN_MS);
    const decisao = E.decidir(ped, ctx());                 // o que o navegador carrega para reservar
    const fresca = E.decidir(ped, ctx({ agora: T0 + E.DESCONHECIDO_MIN_MS + 2 })); // a nova leitura dentro de reservar()
    assert.deepStrictEqual([decisao.acao, decisao.tentativa.id], ['reusar', dados(6).id]);
    assert.deepStrictEqual([fresca.acao, fresca.tentativa.id], [decisao.acao, decisao.tentativa.id]);
});

test('R3: existe:true so anexa se a NFS-e confere (Id da DPS, tomador, vServ); senao conflito bloqueia sem reenvio nem numero novo', () => {
    const mk = () => { const ped = {}; const t = E.iniciar(ped, dados(11, { tomador_doc: '12345678909', v_serv: '3450.00' }), T0); E.aplicar(t, { resultado: 'desconhecido' }, T0); return { ped, t }; };
    // confere -> autorizada
    let { ped, t } = mk();
    let r = E.aplicarConsulta(t, { existe: true, chave: '1'.repeat(50), xmlNfse: nfseXml(dados(11).id, '12345678909', '3450.00') }, T0 + 1);
    assert.deepStrictEqual([r.conflito, t.status], [undefined, 'autorizada']);
    // Id diferente, tomador diferente, valor diferente -> conflito
    for (const xml of [nfseXml(dados(12).id, '12345678909', '3450.00'), nfseXml(dados(11).id, '98765432100', '3450.00'), nfseXml(dados(11).id, '12345678909', '3450.01')]) {
        ({ ped, t } = mk());
        r = E.aplicarConsulta(t, { existe: true, chave: '1'.repeat(50), xmlNfse: xml }, T0 + 1);
        assert.deepStrictEqual([r.conflito, t.status, t.mensagem], [true, 'conflito', E.MSG_CONFLITO]);
        assert.match(t.mensagem, /Não reenvie; confira no Consulta Pública e fale com o suporte/);
        assert.strictEqual(E.decidir(ped, ctx()).acao, 'conflito');           // bloqueado: nao reenvia
        assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 1e9 })).acao, 'conflito');   // nem com o tempo, nem com numero novo
    }
    // existe mas sem XML para conferir: continua pendente (consultar), nada muda
    ({ ped, t } = mk());
    r = E.aplicarConsulta(t, { existe: true, chave: '1'.repeat(50), xmlNfse: null }, T0 + 1);
    assert.deepStrictEqual([r.mudou, r.existe, t.status], [false, null, 'desconhecido']);
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'consultar');
    // um desconhecido nunca e descartado por nada alem de fato da Receita: existe:false -> reusar o mesmo Id
    ({ ped, t } = mk());
    E.aplicarConsulta(t, { existe: false }, T0 + E.DESCONHECIDO_MIN_MS);
    const d = E.decidir(ped, ctx());
    assert.deepStrictEqual([d.acao, d.tentativa.id], ['reusar', dados(11).id]);
});

// ---------- entrega 4: itens carregados da revisao da entrega 3 ----------
const MIN5 = E.DESCONHECIDO_MIN_MS;

test('E4.1: rejeicao de um Id que ja foi incerto NAO reenvia: consulta antes (mesmo trocando a serie)', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(20), T0);
    E.aplicar(t, { resultado: 'desconhecido' }, T0);
    E.aplicarConsulta(t, { existe: false }, T0 + MIN5);     // a Receita ainda nao tinha: libera o mesmo Id
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + MIN5 })).acao, 'reusar');
    E.iniciar(ped, dados(20), T0 + MIN5 + 1);
    E.aplicar(t, { resultado: 'rejeitada', erros: [{ codigo: 'E0014', descricao: 'DPS ja existe', complemento: '' }] }, T0 + MIN5 + 2);
    assert.strictEqual(E.jaIncerta(t), true);
    let d = E.decidir(ped, ctx({ agora: T0 + MIN5 + 3 }));
    assert.deepStrictEqual([d.acao, d.tentativa.id], ['consultar', dados(20).id]);
    d = E.decidir(ped, ctx({ agora: T0 + MIN5 + 3, serie: '2' }));          // trocar a serie nao abandona o Id
    assert.deepStrictEqual([d.acao, d.tentativa.id], ['consultar', dados(20).id]);
    d = E.decidir(ped, ctx({ agora: T0 + MIN5 + 3, ambiente: 'producao' }));
    assert.strictEqual(d.acao, 'consultar');
    // a consulta nao acha -> volta a reusar; acha -> autorizada
    const copia = JSON.parse(JSON.stringify(ped));
    E.aplicarConsulta(copia.nfse_tentativas[0], { existe: false }, T0 + 2 * MIN5 + 10);
    assert.strictEqual(E.decidir(copia, ctx({ agora: T0 + 2 * MIN5 + 11 })).acao, 'reusar');
    E.aplicarConsulta(t, { existe: true, chave: '5'.repeat(50), numero: '8', xmlNfse: nfseXml(dados(20).id, '1', '10.00') }, T0 + MIN5 + 4);
    assert.strictEqual(t.status, 'autorizada');
    // rejeitada comum (nunca incerta) continua reusando direto
    const p2 = {};
    E.aplicar(E.iniciar(p2, dados(21), T0), { resultado: 'rejeitada', erros: [] }, T0);
    assert.strictEqual(E.jaIncerta(p2.nfse_tentativas[0]), false);
    assert.strictEqual(E.decidir(p2, ctx()).acao, 'reusar');
    // dados da entrega 3 (sem o campo incerta, so o historico) tambem valem
    const p3 = { nfse_tentativas: [{ id: dados(22).id, numero: 22, serie: '1', ambiente: 'testes', status: 'rejeitada', historico: [{ status: 'desconhecido' }, { status: 'rejeitada' }] }] };
    assert.strictEqual(E.decidir(p3, ctx()).acao, 'consultar');
});

test('E4.2: QUALQUER autorizada no ambiente pede confirmacao (nao so a ultima); trocar a serie nao abandona Id incerto', () => {
    const ped = {};
    E.aplicar(E.iniciar(ped, dados(1), T0), { resultado: 'autorizada', chave: '1'.repeat(50), numero: '1' }, T0);
    E.aplicar(E.iniciar(ped, dados(2), T0 + 1), { resultado: 'autorizada', chave: '2'.repeat(50), numero: '2' }, T0 + 1);
    E.aplicar(E.iniciar(ped, dados(3, { serie: '9' }), T0 + 2), { resultado: 'nao_enviada', mensagem: 'x' }, T0 + 2);
    let d = E.decidir(ped, ctx({ serie: '1', agora: T0 + 3 }));
    assert.deepStrictEqual([d.acao, d.tentativa.numero], ['ja_autorizada', 2]);   // a ultima autorizada
    // a ultima tentativa nao e autorizada (descartada), mas existe uma antes: ainda pede confirmacao
    const p2 = {};
    E.aplicar(E.iniciar(p2, dados(1), T0), { resultado: 'autorizada', chave: '1'.repeat(50), numero: '1' }, T0);
    E.aplicar(E.iniciar(p2, dados(2), T0 + 1), { resultado: 'nao_enviada', codigo: 'numero_usado' }, T0 + 1);
    assert.strictEqual(p2.nfse_tentativas[1].status, 'descartada');
    d = E.decidir(p2, ctx({ agora: T0 + 5 }));
    assert.deepStrictEqual([d.acao, d.tentativa.numero], ['ja_autorizada', 1]);
    assert.strictEqual(E.decidir(p2, ctx({ agora: T0 + 5, ambiente: 'producao' })).acao, 'novo');
    // Id incerto + serie nova: tem que ser consultado antes de reservar numero novo
    const p3 = {};
    E.aplicar(E.iniciar(p3, dados(30), T0), { resultado: 'desconhecido' }, T0);
    assert.strictEqual(E.decidir(p3, ctx({ serie: '77', agora: T0 + MIN5 })).acao, 'consultar');
});

test('E4.4: existe:false de um desconhecido so vale com 5 min ou mais; antes disso, mensagem e nada muda', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(40), T0);
    E.aplicar(t, { resultado: 'desconhecido', mensagem: 'caiu' }, T0);
    let r = E.aplicarConsulta(t, { existe: false }, T0 + MIN5 - 1);
    assert.deepStrictEqual([r.mudou, r.existe, r.cedo, t.status], [false, null, true, 'desconhecido']);
    assert.strictEqual(t.mensagem, 'A Receita ainda não respondeu sobre esta nota. Verifique de novo em alguns minutos.');
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + MIN5 })).acao, 'consultar');   // continua bloqueando o reenvio
    r = E.aplicarConsulta(t, { existe: false }, T0 + MIN5);
    assert.deepStrictEqual([r.mudou, r.existe, t.status], [true, false, 'nao_enviada']);
    // existe:true vale sempre, mesmo cedo
    const p2 = {};
    const u = E.iniciar(p2, dados(41), T0);
    E.aplicar(u, { resultado: 'desconhecido' }, T0);
    r = E.aplicarConsulta(u, { existe: true, chave: '4'.repeat(50), numero: '5', xmlNfse: nfseXml(dados(41).id, '1', '10.00') }, T0 + 1000);
    assert.deepStrictEqual([r.mudou, u.status], [true, 'autorizada']);
});

test('E4.5: resolver manualmente (conflito / pendente sem XML): motivo obrigatorio, registra quem/quando, libera emitir de novo com numero novo', () => {
    const mk = st => { const ped = {}; const t = E.iniciar(ped, dados(50), T0); E.aplicar(t, { resultado: 'desconhecido' }, T0); if (st === 'conflito') E.aplicarConsulta(t, { existe: true, chave: '1'.repeat(50), xmlNfse: nfseXml(dados(51).id, '1', '1.00') }, T0 + 1); return { ped, t }; };
    let { ped, t } = mk('conflito');
    assert.strictEqual(t.status, 'conflito');
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'conflito');
    assert.strictEqual(E.resolverManual(t, { motivo: '  ', por: 'Ana' }, T0 + 10).ok, false);
    assert.strictEqual(E.resolverManual(t, { motivo: 'abc', por: 'Ana' }, T0 + 10).ok, false);
    assert.strictEqual(t.status, 'conflito');
    const r = E.resolverManual(t, { motivo: 'Conferi no Consulta Pública: nota de outro tomador.', por: 'Ana', por_id: 1 }, T0 + 20);
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual([t.status, t.status_antes, t.resolucao.por, t.resolucao.por_id, t.resolucao.motivo, t.resolucao.em], ['resolvida_manual', 'conflito', 'Ana', 1, 'Conferi no Consulta Pública: nota de outro tomador.', new Date(T0 + 20).toISOString()]);
    assert.strictEqual(t.historico[t.historico.length - 1].status, 'resolvida_manual');
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 30 })).acao, 'novo');                 // libera; o Id nunca volta
    // pendente sem XML
    ({ ped, t } = mk('pendente'));
    assert.strictEqual(E.resolverManual(t, { motivo: 'Receita fora do ar ha dias', por: 'Ana' }, T0 + MIN5).ok, true);
    assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + MIN5 + 1 })).acao, 'novo');
    // nao vale para enviando recente, autorizada nem rejeitada
    const q = {};
    const a = E.iniciar(q, dados(52), T0);
    assert.strictEqual(E.resolverManual(a, { motivo: 'motivo valido', por: 'x' }, T0 + 1000).ok, false);
    E.aplicar(a, { resultado: 'autorizada', chave: '1'.repeat(50) }, T0);
    assert.strictEqual(E.resolverManual(a, { motivo: 'motivo valido', por: 'x' }, T0 + 1).ok, false);
    E.aplicar(a, { resultado: 'rejeitada', erros: [] }, T0);
    assert.strictEqual(E.resolverManual(a, { motivo: 'motivo valido', por: 'x' }, T0 + 1).ok, false);
});

// ---------- rodada 2 ----------
test('R2.1: a regra dos 5 minutos vale para QUALQUER tentativa incerta (rejeitada/conflito incerta tambem), nao so enviando/desconhecido', () => {
    const rej = () => { const ped = {}; const t = E.iniciar(ped, dados(60), T0); E.aplicar(t, { resultado: 'desconhecido' }, T0); E.aplicar(t, { resultado: 'rejeitada', erros: [] }, T0 + 1000); return t; };
    let t = rej();
    let r = E.aplicarConsulta(t, { existe: false }, T0 + 1000 + MIN5 - 1);
    assert.deepStrictEqual([r.mudou, r.existe, r.cedo, t.status, t.mensagem], [false, null, true, 'rejeitada', E.MSG_AINDA_NAO]);
    r = E.aplicarConsulta(t, { existe: false }, T0 + 1000 + MIN5);
    assert.deepStrictEqual([r.mudou, t.status], [true, 'nao_enviada']);
    // conflito de Id incerto
    const ped = {};
    const c = E.iniciar(ped, dados(61, { tomador_doc: '1', v_serv: '1.00' }), T0);
    E.aplicar(c, { resultado: 'desconhecido' }, T0);
    E.aplicarConsulta(c, { existe: true, chave: '1'.repeat(50), xmlNfse: nfseXml(dados(62).id, '1', '1.00') }, T0 + 1);
    assert.strictEqual(c.status, 'conflito');
    r = E.aplicarConsulta(c, { existe: false }, T0 + 2);
    assert.deepStrictEqual([r.mudou, r.cedo, c.status], [false, true, 'conflito']);
    // rejeitada que NUNCA foi incerta: sem espera
    const p2 = {};
    const u = E.iniciar(p2, dados(63), T0);
    E.aplicar(u, { resultado: 'rejeitada', erros: [] }, T0);
    assert.strictEqual(E.aplicarConsulta(u, { existe: false }, T0 + 1).mudou, true);
});

test('R2.2: consulta nunca rebaixa uma autorizada (existe:false, sem XML, XML que nao confere): nada muda', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(70, { tomador_doc: '12345678909', v_serv: '10.00' }), T0);
    E.aplicar(t, { resultado: 'autorizada', chave: '2'.repeat(50), numero: '5', xmlNfse: nfseXml(dados(70).id, '12345678909', '10.00') }, T0);
    const antes = JSON.stringify(t);
    for (const c of [{ existe: false }, { existe: null }, { existe: true, chave: '2'.repeat(50) }, { existe: true, xmlNfse: nfseXml(dados(71).id, '12345678909', '10.00') }, undefined]) {
        const r = E.aplicarConsulta(t, c, T0 + 10 * MIN5);
        assert.strictEqual(r.mudou, false);
        assert.strictEqual(JSON.stringify(t), antes);
    }
    assert.strictEqual(E.aplicarConsulta(t, { existe: true, xmlNfse: nfseXml(dados(70).id, '12345678909', '10.00') }, T0 + 1).existe, true);   // so confirma
    assert.strictEqual(t.status, 'autorizada');
});

test('R2.4: resolver manualmente: pendente com menos de 5 min e recusado (mensagem propria); conflito segue; podeResolver nao exige motivo', () => {
    const ped = {};
    const t = E.iniciar(ped, dados(80), T0);
    E.aplicar(t, { resultado: 'desconhecido' }, T0);
    let p = E.podeResolver(t, T0 + MIN5 - 1);
    assert.deepStrictEqual([p.ok, p.cedo, p.erro], [false, true, 'Aguarde 5 minutos após o último envio para resolver manualmente.']);
    const r = E.resolverManual(t, { motivo: 'motivo valido', por: 'x' }, T0 + MIN5 - 1);
    assert.deepStrictEqual([r.ok, r.erro, t.status], [false, E.MSG_AGUARDE_5, 'desconhecido']);
    assert.strictEqual(E.podeResolver(t, T0 + MIN5).ok, true);
    assert.strictEqual(E.resolverManual(t, { motivo: 'motivo valido', por: 'x' }, T0 + MIN5).ok, true);
    // enviando tambem (nao so 2 min)
    const q = {};
    const e = E.iniciar(q, dados(81), T0);
    assert.strictEqual(E.podeResolver(e, T0 + 3 * 60 * 1000).cedo, true);
    assert.strictEqual(E.podeResolver(e, T0 + MIN5).ok, true);
});

// ---------- rodada 3 ----------
test('R3.1: iniciar nunca reabre/sobrescreve autorizada, conflito, resolvida_manual ou descartada (devolve null, nada muda)', () => {
    for (const st of ['autorizada', 'conflito', 'resolvida_manual', 'descartada']) {
        const ped = {};
        const t = E.iniciar(ped, dados(90), T0);
        t.status = st; t.chave = '9'.repeat(50); t.xml_nfse = '<x/>'; t.envios = 1;
        const antes = JSON.stringify(ped);
        assert.strictEqual(E.iniciar(ped, dados(90), T0 + 1000), null, st);
        assert.strictEqual(JSON.stringify(ped), antes, st);
    }
    for (const st of ['enviando', 'desconhecido', 'rejeitada', 'nao_enviada']) {   // estes podem ser reusados
        const ped = {};
        const t = E.iniciar(ped, dados(91), T0);
        t.status = st;
        assert.strictEqual(E.iniciar(ped, dados(91), T0 + 1000), t, st);
        assert.strictEqual(t.status, 'enviando');
    }
    // pedido sem tentativas e com lista vazia: nao cria lista quando recusa
    const p = { nfse_tentativas: [{ id: dados(92).id, status: 'autorizada' }] };
    assert.strictEqual(E.iniciar(p, dados(92), T0), null);
    assert.strictEqual(p.nfse_tentativas.length, 1);
});

test('R3.1: contador voltado por backup atras de uma nota autorizada: o numero novo pula o Id ja usado (qualquer pedido, nota guardada, ambiente e serie certos)', () => {
    const real = n => ({ id: 'DPS' + '4106902' + '2' + '12345678000195' + '00001' + String(n).padStart(15, '0') });   // Id real: ...serie(5)+numero(15)
    const dd = n => dados(n, real(n));
    const A = { nfse_tentativas: [] };
    const aut = E.iniciar(A, dd(42), T0);
    E.aplicar(aut, { resultado: 'autorizada', chave: '4'.repeat(50), numero: '7', xmlNfse: '<x/>' }, T0);
    const outro = { nfse_tentativas: [] };
    E.iniciar(outro, dd(43), T0);                                   // enviando em outro pedido
    const descartada = E.iniciar({ nfse_tentativas: [] }, dd(44), T0);
    const ped3 = { nfse_tentativas: [descartada] }; descartada.status = 'descartada';
    const notas = [{ id: 1, tipo: 'nfse', id_dps: dd(45).id, ambiente: 'testes' }];
    const usados = E.idsUsados([A, outro, ped3], notas);
    assert.strictEqual(E.proximoLivre(42, '1', 'testes', usados), 46);          // pula 42, 43, 44 e 45
    assert.strictEqual(E.proximoLivre(47, '1', 'testes', usados), 47);          // sem colisao: mantem
    assert.strictEqual(E.proximoLivre(42, '1', 'producao', usados), 42);        // outro ambiente nao conta
    assert.strictEqual(E.proximoLivre(42, '2', 'testes', usados), 42);          // outra serie nao conta
    assert.strictEqual(E.proximoLivre(42, '1', 'testes', []), 42);
    assert.strictEqual(E.proximoLivre(undefined, '1', 'testes', []), 1);
    // a autorizada continua intacta mesmo se alguem tentar iniciar o mesmo Id
    const antes = JSON.stringify(A);
    assert.strictEqual(E.iniciar(A, dd(42), T0 + 5), null);
    assert.strictEqual(JSON.stringify(A), antes);
    assert.strictEqual(A.nfse_tentativas[0].status, 'autorizada');
});

test('R3.2: conflito -- podeResolver libera mesmo recente; a consulta com existe:false <5min nao muda o conflito (isento no passo do resolver)', () => {
    const ped = {};
    const c = E.iniciar(ped, dados(95, { tomador_doc: '1', v_serv: '1.00' }), T0);
    E.aplicar(c, { resultado: 'desconhecido' }, T0);
    E.aplicarConsulta(c, { existe: true, chave: '1'.repeat(50), xmlNfse: nfseXml(dados(96).id, '1', '1.00') }, T0 + 1);
    assert.strictEqual(c.status, 'conflito');
    assert.strictEqual(E.podeResolver(c, T0 + 2).ok, true);                         // recente e liberado
    const r = E.aplicarConsulta(c, { existe: false }, T0 + 3);
    assert.deepStrictEqual([r.mudou, r.cedo, c.status], [false, true, 'conflito']);  // nada muda; a tela trata como "consulta impossivel", nao como "aguarde 5 min"
    assert.strictEqual(E.resolverManual(c, { motivo: 'motivo valido', por: 'x' }, T0 + 4).ok, true);
});

test('Correcao r1: conflito nunca vira nao_enviada por consulta existe:false/null (so resolver manual ou existe:true que confere)', () => {
    const ped = {};
    const c = E.iniciar(ped, dados(97, { tomador_doc: '1', v_serv: '1.00' }), T0);
    E.aplicar(c, { resultado: 'rejeitada', erros: [] }, T0);          // conflito de uma tentativa que NAO foi incerta
    c.status = 'conflito'; c.incerta = false; c.mensagem = E.MSG_CONFLITO;
    for (const q of [{ existe: false }, { existe: null }, null]) {
        const r = E.aplicarConsulta(c, q, T0 + 1e9);
        assert.deepStrictEqual([r.mudou, r.existe, c.status, c.mensagem], [false, null, 'conflito', E.MSG_CONFLITO]);
        assert.strictEqual(E.decidir(ped, ctx({ agora: T0 + 1e9 })).acao, 'conflito');
    }
    const r2 = E.aplicarConsulta(c, { existe: true, chave: '1'.repeat(50), xmlNfse: nfseXml(dados(97).id, '1', '1.00') }, T0 + 2e9);
    assert.deepStrictEqual([r2.mudou, c.status], [true, 'autorizada']);
});

test('CNPJ alfanumerico: <toma><CNPJ> alfa e lido na conferencia (R3), em maiuscula/minuscula', () => {
    const xmlAlfa = (id, doc) => nfseXml(id, doc, '3450.00').replace('<toma><CPF>' + doc + '</CPF></toma>', '<toma><CNPJ>' + doc + '</CNPJ></toma>');
    const mk = () => { const ped = {}; const t = E.iniciar(ped, dados(11, { tomador_doc: '12ABC34501DE35', v_serv: '3450.00' }), T0); E.aplicar(t, { resultado: 'desconhecido' }, T0); return t; };
    let t = mk();
    let r = E.aplicarConsulta(t, { existe: true, chave: '1'.repeat(50), xmlNfse: xmlAlfa(dados(11).id, '12ABC34501DE35') }, T0 + 1);
    assert.deepStrictEqual([r.conflito, t.status], [undefined, 'autorizada']);
    t = mk();
    r = E.aplicarConsulta(t, { existe: true, chave: '1'.repeat(50), xmlNfse: xmlAlfa(dados(11).id, '12abc34501de35') }, T0 + 1);
    assert.deepStrictEqual([r.conflito, t.status], [undefined, 'autorizada']);
    t = mk();
    r = E.aplicarConsulta(t, { existe: true, chave: '1'.repeat(50), xmlNfse: xmlAlfa(dados(11).id, '12ABC34501DE99') }, T0 + 1);
    assert.strictEqual(r.conflito, true);
});

test('decidir: nota cancelada ou substituída não pede confirmação de "já autorizada"; com ctx.substituindo a nota substituída também não', () => {
    const ped = {}; const t = E.iniciar(ped, dados(3), T0);
    E.aplicar(t, { resultado: 'autorizada', chave: '2'.repeat(50), numero: '12', xmlNfse: '<NFSe>x</NFSe>' }, T0 + 5);
    assert.strictEqual(E.decidir(ped, ctx()).acao, 'ja_autorizada');
    assert.strictEqual(E.decidir(ped, ctx({ substituindo: '2'.repeat(50) })).acao, 'novo');
    assert.strictEqual(E.decidir(ped, ctx({ substituindo: '3'.repeat(50) })).acao, 'ja_autorizada');
    t.cancelamento = { status: 'cancelada' };
    assert.deepStrictEqual([E.inativa(t), E.decidir(ped, ctx()).acao], [true, 'novo']);
    t.cancelamento = { status: 'rejeitada' };
    assert.deepStrictEqual([E.inativa(t), E.decidir(ped, ctx()).acao], [false, 'ja_autorizada']);
});
test('iniciar guarda t.substitui quando a emissão é uma substituição', () => {
    const t = E.iniciar({}, Object.assign(dados(4), { substitui: { chave: '2'.repeat(50), cMotivo: '05', xMotivo: '' } }), T0);
    assert.deepStrictEqual(t.substitui, { chave: '2'.repeat(50), cMotivo: '05', xMotivo: '' });
});
