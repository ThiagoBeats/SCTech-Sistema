'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/nfse-cancel-core.js');

const CH = '410690221' + '12345678000195' + '0000000000000000042612' + '00001';
const AGORA = new Date('2026-12-01T13:00:00Z');
const base = o => Object.assign({ chave: CH, cnpj: '12345678000195', ambiente: 'testes', cMotivo: '1', xMotivo: 'Valor do serviço digitado errado', agora: AGORA }, o);

test('montarPedidoCancelamento: Id PRE + chave + 101101 (59 caracteres) e a ordem do XSD', () => {
    const r = C.montarPedidoCancelamento(base());
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.id, 'PRE' + CH + '101101');
    assert.strictEqual(r.id.length, 59);
    assert.ok(r.xml.includes('<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infPedReg Id="' + r.id + '">'));
    assert.ok(r.xml.includes('<tpAmb>2</tpAmb><verAplic>SCTech-1.0</verAplic><dhEvento>2026-12-01T09:58:00-03:00</dhEvento><CNPJAutor>12345678000195</CNPJAutor><chNFSe>' + CH + '</chNFSe><e101101><xDesc>Cancelamento de NFS-e</xDesc><cMotivo>1</cMotivo><xMotivo>Valor do serviço digitado errado</xMotivo></e101101></infPedReg></pedRegEvento>'));
});
test('montarPedidoCancelamento: produção grava tpAmb 1; CPF de 11 dígitos vira CPFAutor', () => {
    assert.ok(C.montarPedidoCancelamento(base({ ambiente: 'producao' })).xml.includes('<tpAmb>1</tpAmb>'));
    assert.ok(C.montarPedidoCancelamento(base({ cnpj: '12345678909' })).xml.includes('<CPFAutor>12345678909</CPFAutor>'));
});
test('montarPedidoCancelamento: motivo vazio ou fora da tabela não é presumido (erro, nada montado)', () => {
    for (const m of ['', '3', undefined]) assert.deepStrictEqual(C.montarPedidoCancelamento(base({ cMotivo: m })), { ok: false, erros: ['Cancelamento: escolha o motivo.'] });
});
test('montarPedidoCancelamento: justificativa de 15 a 255 caracteres depois do trim; quebras viram espaço; &<> escapados', () => {
    const msg = 'Cancelamento: a justificativa deve ter de 15 a 255 caracteres.';
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: '  curta demais  ' })).erros, [msg]);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(14) })).erros, [msg]);
    assert.strictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(15) })).ok, true);
    assert.strictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(255) })).ok, true);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'a'.repeat(256) })).erros, [msg]);
    const r = C.montarPedidoCancelamento(base({ xMotivo: '  Preço & prazo <errados>\r\nno pedido  ' }));
    assert.ok(r.xml.includes('<xMotivo>Preço &amp; prazo &lt;errados&gt; no pedido</xMotivo>'));
});
test('montarPedidoCancelamento: chave, autor e ambiente inválidos', () => {
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ chave: '123' })).erros, ['Cancelamento: a chave de acesso da NFS-e é inválida.']);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ cnpj: '123' })).erros, ['Cancelamento: o CNPJ da empresa é inválido.']);
    assert.deepStrictEqual(C.montarPedidoCancelamento(base({ ambiente: 'x' })).erros, ['Cancelamento: ambiente inválido.']);
});
test('orientacao (cancelamento): E0822/E0823 mandam para o Emissor Nacional; E0827/E0820/E0844 mandam ao contador; código desconhecido não inventa nada', () => {
    const o = (c, ctx) => C.orientacao([{ codigo: c, descricao: 'x', complemento: '' }], ctx || 'cancelamento');
    const ANALISE = 'O município exige análise fiscal para este cancelamento. Peça o cancelamento no Emissor Nacional (nfse.gov.br).';
    const CONTADOR = 'A Receita não permite o cancelamento agora (veja a mensagem dela acima). Fale com o contador.';
    assert.deepStrictEqual([o('E0822'), o('E0823')], [[ANALISE], [ANALISE]]);
    assert.deepStrictEqual([o('E0827'), o('E0820'), o('E0844')], [[CONTADOR], [CONTADOR], [CONTADOR]]);
    assert.deepStrictEqual(o('E9999'), []);
    assert.deepStrictEqual(o('E0822', 'substituicao'), []);   // o contexto importa
});
test('orientacao (substituição): E0046, E0050, E0068 e E0059 a E0064', () => {
    const o = c => C.orientacao([{ codigo: c, descricao: 'x', complemento: '' }], 'substituicao');
    assert.deepStrictEqual(o('E0046'), ['Esta NFS-e já está cancelada: não pode ser substituída.']);
    assert.deepStrictEqual(o('E0050'), ['O prazo do município para substituir esta NFS-e acabou. Fale com o contador.']);
    assert.deepStrictEqual(o('E0068'), ['Há uma análise fiscal pendente para esta NFS-e. Fale com o contador.']);
    const SN = ['Com o Simples Nacional/MEI, alguns campos da nota (competência, serviço, local, tomador, valor) não podem mudar na substituição. Confira com o contador.'];
    for (const c of ['E0059', 'E0060', 'E0061', 'E0062', 'E0063', 'E0064']) assert.deepStrictEqual(o(c), SN);
});
test('montarPedidoCancelamento: chave e CNPJ com letras são aceitos', () => {
    const chA = '410690221' + '12ABC34501DE35' + '0000000000000000042612' + 'A1B2' + '3';
    const r = C.montarPedidoCancelamento(base({ chave: chA, cnpj: '12.abc.345/01de-35' }));
    assert.strictEqual(r.ok, true);
    assert.ok(r.xml.includes('<CNPJAutor>12ABC34501DE35</CNPJAutor><chNFSe>' + chA + '</chNFSe>'));
    assert.strictEqual(C.montarPedidoCancelamento(base({ cnpj: '12ABC34501DEAB' })).ok, false);
});
test('montarPedidoCancelamento: caracteres fora do conjunto do XSD dão erro amigável; tab vira espaço; acentos passam', () => {
    const msg = 'Justificativa: troque os caracteres especiais (ex.: travessão “–”, aspas curvas, emojis) por caracteres comuns.';
    for (const x of ['Valor – digitado errado', 'Valor “digitado” errado', 'Valor digitado 😀 errado']) assert.deepStrictEqual(C.montarPedidoCancelamento(base({ xMotivo: x })).erros, [msg]);
    assert.ok(C.montarPedidoCancelamento(base({ xMotivo: 'Valor do\tserviço errado' })).xml.includes('<xMotivo>Valor do serviço errado</xMotivo>'));
    assert.strictEqual(C.montarPedidoCancelamento(base({ xMotivo: 'Ação não prestada, observação ÀÉÎÕÜ ç' })).ok, true);
});
test('orientacao (cancelamento): E0812, E1843 e E0824; textos repetidos não se duplicam', () => {
    const o = c => C.orientacao([{ codigo: c }], 'cancelamento');
    assert.deepStrictEqual(o('E0812'), ['O certificado digital não é da empresa que emitiu a nota. Use o certificado da empresa.']);
    assert.deepStrictEqual(o('E1843'), ['A data e a hora do computador estão adiantadas. Acerte o relógio e tente de novo.']);
    assert.deepStrictEqual(o('E0824'), ['A Receita não permite o cancelamento agora (veja a mensagem dela acima). Fale com o contador.']);
    assert.strictEqual(C.orientacao([{ codigo: 'E0822' }, { codigo: 'E0823' }], 'cancelamento').length, 1);
});

// ---------- estados do cancelamento ----------
const NfseEnvioCore = require('../js/nfse-envio-core.js');
const aut = () => ({ id: 'DPS1', status: 'autorizada', ambiente: 'testes', chave: CH, numero_nfse: '1', historico: [] });
const T0 = Date.parse('2026-12-02T10:00:00Z');
const D = { cMotivo: '1', xMotivo: 'Valor errado no serviço', por: 'Ana', por_id: 3 };
test('podeCancelar: só autorizada com chave; já cancelada/substituída/pendente não', () => {
    assert.deepStrictEqual(C.podeCancelar(aut()), { ok: true });
    assert.strictEqual(C.podeCancelar(Object.assign(aut(), { status: 'rejeitada' })).ok, false);
    assert.strictEqual(C.podeCancelar(Object.assign(aut(), { chave: '' })).ok, false);
    assert.strictEqual(C.podeCancelar(Object.assign(aut(), { cancelamento: { status: 'cancelada' } })).erro, 'Esta NFS-e já está cancelada.');
    assert.strictEqual(C.podeCancelar(Object.assign(aut(), { cancelamento: { status: 'substituida' } })).erro, 'Esta NFS-e já foi substituída.');
    assert.strictEqual(C.podeCancelar(Object.assign(aut(), { cancelamento: { status: 'desconhecido' } })).ok, false);
});
test('iniciarCancelamento grava "enviando" ANTES de enviar e conta os envios; segunda chamada com envio recente devolve null', () => {
    const t = aut(); const c = C.iniciarCancelamento(t, D, T0);
    assert.deepStrictEqual([c.status, c.cMotivo, c.xMotivo, c.por, c.envios], ['enviando', '1', 'Valor errado no serviço', 'Ana', 1]);
    assert.strictEqual(t.cancelamento, c);
    assert.strictEqual(C.iniciarCancelamento(t, D, T0 + 1000), null);
    assert.strictEqual(C.decidirCancelamento(t, T0 + 1000).acao, 'aguardar');
});
test('decidirCancelamento: enviando antigo e desconhecido consultam antes; rejeitada reenvia; rejeitada de envio incerto consulta', () => {
    const t = aut(); C.iniciarCancelamento(t, D, T0);
    assert.strictEqual(C.decidirCancelamento(t, T0 + 3 * 60000).acao, 'consultar');
    C.aplicarCancelamento(t, { resultado: 'desconhecido', mensagem: 'queda' }, T0 + 4 * 60000);
    assert.deepStrictEqual([t.cancelamento.status, t.cancelamento.incerta, C.decidirCancelamento(t, T0 + 5 * 60000).acao], ['desconhecido', true, 'consultar']);
    const u = aut(); C.iniciarCancelamento(u, D, T0);
    C.aplicarCancelamento(u, { resultado: 'rejeitada', erros: [{ codigo: 'E0822', descricao: 'prazo', complemento: '' }] }, T0 + 1000);
    assert.deepStrictEqual([u.cancelamento.status, C.decidirCancelamento(u, T0 + 2000).acao], ['rejeitada', 'enviar']);
});
test('aplicarCancelamento: cancelada guarda dh e XML do evento; E0840 vira consulta (não rejeição); nao_enviada libera', () => {
    const t = aut(); C.iniciarCancelamento(t, D, T0);
    assert.deepStrictEqual(C.aplicarCancelamento(t, { resultado: 'cancelada', dh: '2026-12-02T07:00:03-03:00', xmlEvento: '<evento/>' }, T0 + 5), { cancelada: true });
    assert.deepStrictEqual([t.status, t.cancelamento.status, t.cancelamento.dh, t.cancelamento.xml_evento, NfseEnvioCore.inativa(t)], ['autorizada', 'cancelada', '2026-12-02T07:00:03-03:00', '<evento/>', true]);
    const u = aut(); C.iniciarCancelamento(u, D, T0);
    C.aplicarCancelamento(u, { resultado: 'rejeitada', erros: [{ codigo: 'E0840', descricao: 'já existe evento', complemento: '' }] }, T0 + 5);
    assert.deepStrictEqual([u.cancelamento.status, C.decidirCancelamento(u, T0 + 6).acao], ['desconhecido', 'consultar']);
    const v = aut(); C.iniciarCancelamento(v, D, T0);
    C.aplicarCancelamento(v, { resultado: 'nao_enviada', mensagem: 'sem internet' }, T0 + 5);
    assert.deepStrictEqual([v.cancelamento.status, v.cancelamento.mensagem, C.decidirCancelamento(v, T0 + 6).acao], ['rejeitada', 'sem internet', 'enviar']);
});
test('aplicarConsultaEventos: achou 101101 cancela; não achou só vale com 5 min; evento de outro tipo não cancela; null não muda nada', () => {
    const t = aut(); C.iniciarCancelamento(t, D, T0);
    C.aplicarCancelamento(t, { resultado: 'desconhecido', mensagem: 'queda' }, T0);
    assert.deepStrictEqual(C.aplicarConsultaEventos(t, { existe: false }, T0 + 60000), { mudou: false, existe: null, cedo: true });
    assert.strictEqual(t.cancelamento.mensagem, NfseEnvioCore.MSG_AINDA_NAO);
    assert.deepStrictEqual(C.aplicarConsultaEventos(t, { existe: null, mensagem: 'x' }, T0 + 6 * 60000), { mudou: false, existe: null });
    assert.deepStrictEqual(C.aplicarConsultaEventos(t, { existe: false }, T0 + 6 * 60000), { mudou: true, existe: false });
    assert.deepStrictEqual([t.cancelamento.status, C.decidirCancelamento(t, T0 + 7 * 60000).acao], ['rejeitada', 'enviar']);
    const u = aut(); C.iniciarCancelamento(u, D, T0); C.aplicarCancelamento(u, { resultado: 'desconhecido' }, T0);
    assert.deepStrictEqual(C.aplicarConsultaEventos(u, { existe: true, tipo: '101101', xmlEvento: '<e/>', dh: '2026-12-02T07:00:00-03:00' }, T0 + 1000), { mudou: true, existe: true });
    assert.deepStrictEqual([u.cancelamento.status, u.cancelamento.confirmada_por_consulta], ['cancelada', true]);
});
test('marcarSubstituida: só nota ativa; guarda a chave da nova e é idempotente', () => {
    const a = aut(), n = Object.assign(aut(), { chave: '9'.repeat(50), numero_nfse: '2', substitui: { chave: CH, cMotivo: '05', xMotivo: '' } });
    assert.strictEqual(C.marcarSubstituida(a, n, T0), true);
    assert.deepStrictEqual([a.cancelamento.status, a.cancelamento.substituida_por, a.cancelamento.numero_nova, a.cancelamento.cMotivo], ['substituida', '9'.repeat(50), '2', '05']);
    assert.strictEqual(C.marcarSubstituida(a, n, T0 + 1), false);
    const cancelada = Object.assign(aut(), { cancelamento: { status: 'cancelada' } });
    assert.strictEqual(C.marcarSubstituida(cancelada, n, T0), false);
});
test('iniciarCancelamento: rejeitada de envio incerto não reenvia sem consultar (null)', () => {
    const t = aut(); C.iniciarCancelamento(t, D, T0);
    C.aplicarCancelamento(t, { resultado: 'rejeitada', erros: [] }, T0 + 1);
    t.cancelamento.incerta = true;
    assert.strictEqual(C.decidirCancelamento(t, T0 + 2).acao, 'consultar');
    assert.strictEqual(C.iniciarCancelamento(t, D, T0 + 2), null);
});
test('aplicarConsultaEventos: evento de outro tipo (105102) vira estado final que bloqueia; não marca substituída nem some com a mensagem antiga', () => {
    const t = aut(); C.iniciarCancelamento(t, D, T0);
    C.aplicarCancelamento(t, { resultado: 'desconhecido', mensagem: 'queda' }, T0);
    assert.deepStrictEqual(C.aplicarConsultaEventos(t, { existe: true, tipo: '105102' }, T0 + 1000), { mudou: true, existe: true, outro_evento: true });
    const c = t.cancelamento;
    assert.deepStrictEqual([c.status, c.incerta, c.tipo_evento, c.mensagem_anterior, NfseEnvioCore.inativa(t)], ['outro_evento', false, '105102', 'queda', false]);
    assert.match(c.mensagem, /^Esta NFS-e já tem outro evento registrado \(tipo 105102/);
    assert.strictEqual(C.podeCancelar(t).ok, false);
    assert.strictEqual(C.decidirCancelamento(t, T0 + 9 * 60000).acao, 'bloqueada');
    assert.strictEqual(C.iniciarCancelamento(t, D, T0 + 9 * 60000), null);
    assert.deepStrictEqual(C.aplicarConsultaEventos(t, { existe: false }, T0 + 9 * 60000), { mudou: false, existe: null });
});
test('aplicarCancelamento: resposta atrasada não desfaz cancelada; cancelada confirma de novo', () => {
    const t = aut(); C.iniciarCancelamento(t, D, T0);
    C.aplicarConsultaEventos(t, { existe: true, tipo: '101101', dh: 'x' }, T0 + 1);
    assert.deepStrictEqual(C.aplicarCancelamento(t, { resultado: 'rejeitada', erros: [] }, T0 + 2), { cancelada: true });
    assert.deepStrictEqual(C.aplicarCancelamento(t, { resultado: 'desconhecido' }, T0 + 3), { cancelada: true });
    assert.strictEqual(t.cancelamento.status, 'cancelada');
    assert.deepStrictEqual(C.aplicarCancelamento(t, { resultado: 'cancelada', dh: 'y' }, T0 + 4), { cancelada: true });
});
test('marcarSubstituida: outro_evento (105102 visto na consulta) vira substituida quando a substituta local é conhecida; cancelada continua bloqueada', () => {
    const a = aut(); C.iniciarCancelamento(a, D, T0);
    C.aplicarCancelamento(a, { resultado: 'desconhecido', mensagem: 'queda' }, T0);
    C.aplicarConsultaEventos(a, { existe: true, tipo: '105102' }, T0 + 1000);
    assert.strictEqual(a.cancelamento.status, 'outro_evento');
    const n = { chave: '9'.repeat(50), numero_nfse: '43', substitui: { chave: a.chave, cMotivo: '05', xMotivo: '' } };
    assert.strictEqual(C.marcarSubstituida(a, n, T0 + 2000), true);
    const c = a.cancelamento;
    assert.deepStrictEqual([c.status, c.substituida_por, c.numero_nova, c.tipo_evento, c.mensagem_anterior, NfseEnvioCore.inativa(a)], ['substituida', n.chave, '43', undefined, undefined, true]);
    assert.strictEqual(C.marcarSubstituida(a, n, T0 + 3000), false);
    const canc = Object.assign(aut(), { cancelamento: { status: 'cancelada' } });
    assert.strictEqual(C.marcarSubstituida(canc, n, T0), false);
    assert.strictEqual(canc.cancelamento.status, 'cancelada');
});
