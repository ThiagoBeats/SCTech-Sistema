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
    E.aplicarConsulta(t, { existe: false }, T0 + 20);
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
    E.aplicarConsulta(t, { existe: false }, T0 + 1);
    const decisao = E.decidir(ped, ctx());                 // o que o navegador carrega para reservar
    const fresca = E.decidir(ped, ctx({ agora: T0 + 2 })); // a nova leitura dentro de reservar()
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
    E.aplicarConsulta(t, { existe: false }, T0 + 1);
    const d = E.decidir(ped, ctx());
    assert.deepStrictEqual([d.acao, d.tentativa.id], ['reusar', dados(11).id]);
});
