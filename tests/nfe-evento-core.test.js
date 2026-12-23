'use strict';
// Nucleo dos eventos da NF-e: XML (cancelamento, CC-e, inutilizacao) contra o XSD oficial, validacoes e aplicacao dos retornos.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../js/nfe-evento-core.js');
const X = require('../servidor/xmldsig.js');
const Cert = require('../servidor/certificado.js');
const { validar } = require('../servidor/nfe-xsd');

const cred = Cert.abrir(fs.readFileSync(path.join(__dirname, 'fixtures', 'certificado', 'teste-aes.pfx')), 'teste123');
assert.ok(cred.ok);
const assinar = (xml, raizNome, infNome) => X.assinar(xml, { chavePem: cred.chavePem, certDerB64: cred.certDerB64, algoritmo: 'sha1', raizNome, infNome });

const CHAVE = '42261212345678000195550010000000011123456780';
const CNPJ = '12345678000195';
const NPROT = '142260000000001';
const DH = new Date('2026-12-17T15:00:00Z'); // 12:00 em Brasilia, sem margem
const JUST = 'Nota emitida com valor errado pelo vendedor';

test('cancelamento: Id, campos e ordem do XSD; passa no XSD assinado e dentro do lote', async () => {
    const r = E.montarCancelamento({ chave: CHAVE, cnpj: CNPJ, nProt: NPROT, justificativa: JUST, dhEvento: DH });
    assert.strictEqual(r.id, 'ID110111' + CHAVE + '01');
    assert.ok(!r.erros, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<infEvento Id="' + r.id + '">'));
    assert.ok(r.xml.includes('<cOrgao>42</cOrgao><tpAmb>2</tpAmb><CNPJ>' + CNPJ + '</CNPJ><chNFe>' + CHAVE + '</chNFe><dhEvento>2026-12-17T12:00:00-03:00</dhEvento><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><verEvento>1.00</verEvento>'));
    assert.ok(r.xml.includes('<detEvento versao="1.00"><descEvento>Cancelamento</descEvento><nProt>' + NPROT + '</nProt><xJust>' + JUST + '</xJust></detEvento>'));
    const ass = assinar(r.xml, 'evento', 'infEvento');
    const v = await validar(ass, 'eventoCancNFe');
    assert.deepStrictEqual(v.erros, []);
    const lote = E.envolverLote(ass, 7);
    assert.ok(lote.startsWith('<envEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><idLote>7</idLote><evento'));
    const w = await validar(lote, 'envEventoCancNFe');
    assert.deepStrictEqual(w.erros, []);
});

test('cancelamento: justificativa com acento, & < > e aspas sai escapada e passa no XSD', async () => {
    const r = E.montarCancelamento({ chave: CHAVE, cnpj: CNPJ, nProt: NPROT, justificativa: 'Cliente João & Cia <desistiu> do "pedido" — erro', dhEvento: DH });
    assert.ok(!r.erros, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('Jo\u00E3o &amp; Cia &lt;desistiu&gt; do &quot;pedido&quot; - erro'));
    const v = await validar(assinar(r.xml, 'evento', 'infEvento'), 'eventoCancNFe');
    assert.deepStrictEqual(v.erros, []);
});

test('cancelamento: justificativa 14 -> erro, 15 e 255 ok, 256 -> erro; entradas invalidas', () => {
    const base = { chave: CHAVE, cnpj: CNPJ, nProt: NPROT, dhEvento: DH };
    assert.ok(E.montarCancelamento({ ...base, justificativa: 'a'.repeat(14) }).erros);
    assert.ok(!E.montarCancelamento({ ...base, justificativa: 'a'.repeat(15) }).erros);
    assert.ok(!E.montarCancelamento({ ...base, justificativa: 'a'.repeat(255) }).erros);
    assert.ok(E.montarCancelamento({ ...base, justificativa: 'a'.repeat(256) }).erros);
    assert.ok(E.montarCancelamento({ ...base, justificativa: '               x' .slice(0, 16) }).erros, 'espacos nao contam');
    assert.ok(E.montarCancelamento({ ...base, justificativa: JUST, chave: '123' }).erros);
    assert.ok(E.montarCancelamento({ ...base, justificativa: JUST, cnpj: '1' }).erros);
    assert.ok(E.montarCancelamento({ ...base, justificativa: JUST, nProt: '12' }).erros);
    assert.ok(E.montarCancelamento({ ...base, justificativa: JUST, dhEvento: undefined }).erros);
});

test('CC-e: Id com nSeq de 2 digitos, xCondUso exato; passa no XSD assinado e no lote', async () => {
    const r = E.montarCce({ chave: CHAVE, cnpj: CNPJ, correcao: 'Corrigir o endereço de entrega: Rua Nova, 10', nSeq: 3, dhEvento: DH });
    assert.ok(!r.erros, JSON.stringify(r.erros));
    assert.strictEqual(r.id, 'ID110110' + CHAVE + '03');
    assert.ok(r.xml.includes('<tpEvento>110110</tpEvento><nSeqEvento>3</nSeqEvento><verEvento>1.00</verEvento>'));
    assert.ok(r.xml.includes('<descEvento>Carta de Correcao</descEvento><xCorrecao>Corrigir o endere\u00E7o de entrega: Rua Nova, 10</xCorrecao><xCondUso>' + E.COND_USO + '</xCondUso>'));
    const ass = assinar(r.xml, 'evento', 'infEvento');
    const v = await validar(ass, 'CCe');
    assert.deepStrictEqual(v.erros, []);
    const w = await validar(E.envolverLote(ass, '123456789012345'), 'envCCe');
    assert.deepStrictEqual(w.erros, []);
});

test('dhEvento: nao fica antes da autorizacao (dhRecbto); depois dela vale o instante exato', () => {
    const base = { chave: CHAVE, cnpj: CNPJ, nProt: NPROT, justificativa: JUST };
    const dh = x => x.xml.match(/<dhEvento>([^<]*)</)[1];
    const antes = E.montarCancelamento({ ...base, dhEvento: new Date('2026-12-17T15:00:40Z'), dhRecbto: '2026-12-17T12:00:50-03:00' });
    assert.strictEqual(dh(antes), '2026-12-17T12:00:50-03:00');
    const depois = E.montarCancelamento({ ...base, dhEvento: new Date('2026-12-17T15:00:40Z'), dhRecbto: '2026-12-17T12:00:10-03:00' });
    assert.strictEqual(dh(depois), '2026-12-17T12:00:40-03:00');
    const cce = E.montarCce({ chave: CHAVE, cnpj: CNPJ, correcao: 'a'.repeat(20), nSeq: 1, dhEvento: new Date('2026-12-17T15:00:40Z'), dhRecbto: '2026-12-17T12:00:50-03:00' });
    assert.strictEqual(dh(cce), '2026-12-17T12:00:50-03:00');
    assert.strictEqual(dh(E.montarCancelamento({ ...base, dhEvento: new Date('2026-12-17T15:00:40Z'), dhRecbto: 'lixo' })), '2026-12-17T12:00:40-03:00');
});

test('aplicarCce guarda a sequencia enviada; nao grava duas vezes a mesma', () => {
    const t = AUT();
    const a = E.aplicarCce(t, REG, 'correcao enviada como 3', DH, 3);
    assert.strictEqual(a.seq, 3);
    assert.strictEqual(E.aplicarCce(t, { ...REG, nSeq: 3 }, 'repetida aqui ok', DH).motivo, 'duplicada');
    assert.strictEqual(E.aplicarCce(t, { ...REG, nSeq: 4 }, 'quarta carta aqui', DH).seq, 4);
    assert.strictEqual(t.cces.length, 2);
    assert.strictEqual(E.aplicarCce(t, REG, 'fora do limite ok', DH, 21).motivo, 'limite');
});

test('CC-e: COND_USO e o 2o texto do enum do XSD; limites de correcao e sequencia', () => {
    const xsd = fs.readFileSync(path.join(__dirname, '..', 'servidor', 'schemas', 'nfe-evento-cce', 'e110110_v1.00.xsd'), 'utf8');
    const enums = [...xsd.matchAll(/xCondUso[\s\S]*?<\/xs:element>/g)][0][0].match(/enumeration value="([^"]*)"/g).map(s => s.slice(19, -1));
    assert.strictEqual(E.COND_USO, enums[1]);
    const base = { chave: CHAVE, cnpj: CNPJ, nSeq: 1, dhEvento: DH };
    assert.ok(E.montarCce({ ...base, correcao: 'a'.repeat(14) }).erros);
    assert.ok(!E.montarCce({ ...base, correcao: 'a'.repeat(1000) }).erros);
    assert.ok(E.montarCce({ ...base, correcao: 'a'.repeat(1001) }).erros);
    assert.ok(E.montarCce({ ...base, correcao: 'a'.repeat(20), nSeq: 0 }).erros);
    assert.ok(E.montarCce({ ...base, correcao: 'a'.repeat(20), nSeq: 21 }).erros);
    assert.ok(!E.montarCce({ ...base, correcao: 'a'.repeat(20), nSeq: 20 }).erros);
});

test('CC-e: & < > escapados e passa no XSD', async () => {
    const r = E.montarCce({ chave: CHAVE, cnpj: CNPJ, correcao: 'Trocar "Silva & Filhos" por <Silva e Filhos>', nSeq: 1, dhEvento: DH });
    assert.ok(r.xml.includes('&amp;') && r.xml.includes('&lt;Silva e Filhos&gt;'));
    const v = await validar(assinar(r.xml, 'evento', 'infEvento'), 'CCe');
    assert.deepStrictEqual(v.erros, []);
});

test('inutilizacao: Id de 41 digitos, elementos na ordem do XSD, passa no XSD assinado', async () => {
    const r = E.montarInutilizacao({ uf: 'SC', cnpj: CNPJ, ano: '26', serie: 1, inicio: 5, fim: 8, justificativa: 'Numeracao pulada por falha do sistema' });
    assert.ok(!r.erros, JSON.stringify(r.erros));
    assert.strictEqual(r.id, 'ID4226' + CNPJ + '55' + '001' + '000000005' + '000000008');
    assert.ok(r.xml.startsWith('<inutNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><infInut Id="' + r.id + '">'));
    assert.ok(r.xml.includes('<tpAmb>2</tpAmb><xServ>INUTILIZAR</xServ><cUF>42</cUF><ano>26</ano><CNPJ>' + CNPJ + '</CNPJ><mod>55</mod><serie>1</serie><nNFIni>5</nNFIni><nNFFin>8</nNFFin><xJust>'));
    const v = await validar(assinar(r.xml, 'inutNFe', 'infInut'), 'inutNFe');
    assert.deepStrictEqual(v.erros, []);
});

test('inutilizacao: validacoes (justificativa, faixa, UF, ano, serie)', () => {
    const base = { uf: 'SC', cnpj: CNPJ, ano: '26', serie: 1, inicio: 5, fim: 8, justificativa: 'Numeracao pulada por falha' };
    assert.ok(!E.montarInutilizacao({ ...base, inicio: 5, fim: 5 }).erros);
    assert.ok(!E.montarInutilizacao({ ...base, serie: 0 }).erros);
    assert.ok(E.montarInutilizacao({ ...base, justificativa: 'curta' }).erros);
    assert.ok(E.montarInutilizacao({ ...base, justificativa: 'a'.repeat(256) }).erros);
    assert.ok(E.montarInutilizacao({ ...base, inicio: 9, fim: 8 }).erros);
    assert.ok(E.montarInutilizacao({ ...base, inicio: 0 }).erros);
    assert.ok(E.montarInutilizacao({ ...base, inicio: 1, fim: 10001 }).erros);
    assert.ok(!E.montarInutilizacao({ ...base, inicio: 1, fim: 10000 }).erros);
    assert.ok(E.montarInutilizacao({ ...base, serie: 1000 }).erros);
    assert.ok(E.montarInutilizacao({ ...base, ano: '2026' }).erros);
    assert.ok(E.montarInutilizacao({ ...base, uf: 'XX' }).erros);
    assert.ok(E.montarInutilizacao({ ...base, cnpj: '123' }).erros);
    const ba = E.montarInutilizacao({ ...base, uf: 'ba' });
    assert.deepStrictEqual(ba.erros, [E.MSG_SEM_INUT]);
});

test('ufSemInutilizacao: AC, BA, SP (qualquer caixa); SC nao', () => {
    assert.strictEqual(E.ufSemInutilizacao('ba'), true);
    assert.strictEqual(E.ufSemInutilizacao('SP'), true);
    assert.strictEqual(E.ufSemInutilizacao(' ac '), true);
    assert.strictEqual(E.ufSemInutilizacao('SC'), false);
    assert.strictEqual(E.MSG_SEM_INUT, 'Este estado não tem mais o serviço de inutilização (desde 11/11/2026).');
});

test('prazoCancelamento: 23h59 dentro, 24h exato dentro, 24h01 fora, data invalida', () => {
    const rec = '2026-12-16T10:00:00-03:00';
    const t = ms => new Date(Date.parse(rec) + ms);
    const m = 60 * 1000;
    const a = E.prazoCancelamento(rec, t(23 * 60 * m + 59 * m)); // 23h59
    assert.strictEqual(a.dentro, true);
    assert.ok(a.horas > 23.9 && a.horas < 24);
    assert.strictEqual(E.prazoCancelamento(rec, t(24 * 60 * m)).dentro, true);
    const c = E.prazoCancelamento(rec, t(24 * 60 * m + m));
    assert.strictEqual(c.dentro, false);
    assert.ok(c.horas > 24);
    assert.strictEqual(E.prazoCancelamento('', new Date()).dentro, null);
});

test('proximaSeqCce: 1 sem cartas; rejeitada nao conta; 20 cartas -> null', () => {
    assert.strictEqual(E.proximaSeqCce({}), 1);
    assert.strictEqual(E.proximaSeqCce({ cces: [] }), 1);
    const t = { status: 'autorizada' };
    const ret = { resultado: 'registrado', protocolo: '1', dhRegEvento: '2026-12-17T10:00:00-03:00', xml_proc: '<x/>' };
    assert.strictEqual(E.aplicarCce(t, { resultado: 'rejeitado', cStat: 573, xMotivo: 'x' }, 'texto da carta 1', DH).gravou, false);
    assert.strictEqual(E.proximaSeqCce(t), 1, 'rejeitada nao consome numero');
    for (let i = 1; i <= 20; i++) {
        const r = E.aplicarCce(t, ret, 'correcao numero ' + i, DH);
        assert.strictEqual(r.gravou, true);
        assert.strictEqual(r.seq, i);
    }
    assert.strictEqual(E.proximaSeqCce(t), null);
    const r21 = E.aplicarCce(t, ret, 'correcao 21 aaaa', DH);
    assert.strictEqual(r21.gravou, false);
    assert.strictEqual(r21.motivo, 'limite');
    assert.strictEqual(t.cces.length, 20);
});

test('conflitoFaixa: numero usado, sobreposicao com inutilizacao (mesma serie), invertida, > 10.000, ok', () => {
    const usados = new Set([3, 10]);
    const inut = [{ serie: 1, inicio: 20, fim: 30 }, { serie: 2, inicio: 40, fim: 50 }];
    assert.strictEqual(E.conflitoFaixa({ serie: 1, inicio: 5, fim: 8 }, usados, inut), null);
    assert.match(E.conflitoFaixa({ serie: 1, inicio: 1, fim: 5 }, usados, inut), /3/);
    assert.match(E.conflitoFaixa({ serie: 1, inicio: 9, fim: 11 }, usados, inut), /10/);
    assert.match(E.conflitoFaixa({ serie: 1, inicio: 28, fim: 35 }, usados, inut), /inutiliz/i);
    assert.strictEqual(E.conflitoFaixa({ serie: 1, inicio: 40, fim: 45 }, usados, inut), null, 'outra serie nao conflita');
    assert.match(E.conflitoFaixa({ serie: 1, inicio: 8, fim: 5 }, usados, inut), /inicial.*final|final.*inicial/i);
    assert.match(E.conflitoFaixa({ serie: 1, inicio: 100, fim: 10100 }, usados, inut), /10\.000/);
    assert.strictEqual(E.conflitoFaixa({ serie: 1, inicio: 100, fim: 10099 }, usados, inut), null);
    assert.ok(E.conflitoFaixa({ serie: 1, inicio: 'a', fim: 5 }, usados, inut));
    assert.ok(E.conflitoFaixa({ inicio: 1, fim: 5 }, usados, inut), 'sem serie');
    assert.ok(E.conflitoFaixa({ serie: 'x', inicio: 1, fim: 5 }, usados, inut));
    assert.ok(E.conflitoFaixa({ serie: 1, inicio: 999999990, fim: 1000000000 }, usados, inut));
});

const AUT = () => ({ id: CHAVE, status: 'autorizada', protocolo: NPROT, dh_recbto: '2026-12-17T10:00:00-03:00' });
const REG = { resultado: 'registrado', cStat: 135, xMotivo: 'Evento registrado e vinculado a NF-e', protocolo: '142260000000099', dhRegEvento: '2026-12-17T11:00:00-03:00', xml_proc: '<procEventoNFe/>' };

test('aplicarCancelamento: registrado grava e muda o status; demais resultados nao gravam', () => {
    const t = AUT();
    const r = E.aplicarCancelamento(t, REG, DH, JUST);
    assert.strictEqual(r.gravou, true);
    assert.strictEqual(t.status, 'cancelada');
    assert.deepStrictEqual(t.cancelamento, { status: 'cancelada', protocolo: '142260000000099', dh: '2026-12-17T11:00:00-03:00', justificativa: JUST, xml_proc: '<procEventoNFe/>', cStat: 135, xMotivo: 'Evento registrado e vinculado a NF-e' });
    for (const res of ['rejeitado', 'duplicidade', 'desconhecido', 'nao_enviado']) {
        const u = AUT();
        const x = E.aplicarCancelamento(u, { ...REG, resultado: res }, DH, JUST);
        assert.strictEqual(x.gravou, false, res);
        assert.strictEqual(x.motivo, res);
        assert.strictEqual(u.status, 'autorizada');
        assert.strictEqual(u.cancelamento, undefined);
    }
});

test('aplicarCancelamento: so autorizada; duas vezes recusado; sem dhRegEvento usa agora', () => {
    const t = AUT();
    E.aplicarCancelamento(t, { ...REG, dhRegEvento: '' }, DH, JUST);
    assert.strictEqual(t.cancelamento.dh, DH.toISOString());
    const de = E.aplicarCancelamento(t, REG, DH, JUST);
    assert.strictEqual(de.gravou, false);
    assert.strictEqual(de.motivo, 'ja_cancelada');
    const rej = E.aplicarCancelamento({ status: 'rejeitada' }, REG, DH, JUST);
    assert.strictEqual(rej.gravou, false);
    assert.strictEqual(rej.motivo, 'nao_autorizada');
});

test('aplicarCce: nota cancelada recusa; carta registrada guarda seq, texto, protocolo e XML', () => {
    const t = AUT();
    const r = E.aplicarCce(t, { ...REG, cStat: 135 }, 'Corrigir o complemento', DH);
    assert.strictEqual(r.gravou, true);
    assert.deepStrictEqual(t.cces, [{ seq: 1, texto: 'Corrigir o complemento', protocolo: '142260000000099', dh: '2026-12-17T11:00:00-03:00', xml_proc: '<procEventoNFe/>' }]);
    assert.strictEqual(t.status, 'autorizada');
    E.aplicarCancelamento(t, REG, DH, JUST);
    const c = E.aplicarCce(t, REG, 'outra correcao aqui', DH);
    assert.strictEqual(c.gravou, false);
    assert.strictEqual(c.motivo, 'cancelada');
    assert.strictEqual(t.cces.length, 1);
    assert.strictEqual(E.aplicarCce({ status: 'rejeitada' }, REG, 'x'.repeat(20), DH).motivo, 'nao_autorizada');
});

test('cceHtml: documento com dados da nota, correcao escapada e condicoes de uso', () => {
    const t = { ...AUT(), numero: 12, serie: 1, cces: [] };
    E.aplicarCce(t, REG, 'Trocar <b>Silva</b> & Filhos', DH);
    const h = E.cceHtml({ tentativa: t, cce: t.cces[0], empresa: { razao_social: 'Cortinas & Cia', cnpj: CNPJ } });
    assert.match(h, /Carta de Corre\u00E7\u00E3o Eletr\u00F4nica/);
    assert.ok(h.includes(CHAVE));
    assert.ok(h.includes('142260000000099'));
    assert.ok(h.includes('Trocar &lt;b&gt;Silva&lt;/b&gt; &amp; Filhos'));
    assert.ok(h.includes('Cortinas &amp; Cia'));
    assert.ok(!h.includes('<b>Silva'));
    assert.ok(h.includes(E.COND_USO));
});

test('CC-e pendente: proximaCce reusa sequencia e texto; 573 grava sem XML e a proxima e N+1; sucesso limpa a pendencia', () => {
    const t = { status: 'autorizada', cces: [{ seq: 1, texto: 'primeira correcao ok', protocolo: 'p', dh: 'd', xml_proc: '<x/>' }] };
    assert.deepStrictEqual(E.proximaCce(t), { seq: 2, texto: '', retentativa: false });
    E.marcarCcePendente(t, 2, '  Texto  enviado   sem resposta ', DH);
    const p = E.proximaCce(t);
    assert.strictEqual(p.seq, 2); assert.strictEqual(p.retentativa, true); assert.strictEqual(p.texto, 'Texto enviado sem resposta');
    const a = E.aplicarCceDuplicidade(t, p.texto, DH, 2);
    assert.strictEqual(a.gravou, true);
    assert.deepStrictEqual(t.cces[1], { seq: 2, texto: 'Texto enviado sem resposta', protocolo: '', dh: DH.toISOString(), xml_proc: '', confirmada_por_duplicidade: true });
    assert.strictEqual(t.cce_pendente, undefined);
    assert.strictEqual(E.proximaCce(t).seq, 3);
    assert.strictEqual(E.aplicarCceDuplicidade(t, 'outra vez a mesma', DH, 2).motivo, 'duplicada');
    assert.strictEqual(E.aplicarCceDuplicidade({ status: 'cancelada' }, 'texto qualquer aqui', DH, 1).motivo, 'cancelada');
    // sucesso de uma retentativa limpa a pendencia
    const u = { status: 'autorizada' };
    E.marcarCcePendente(u, 1, 'correcao pendente texto', DH);
    assert.strictEqual(E.aplicarCce(u, { resultado: 'registrado', protocolo: '1' }, 'correcao pendente texto', DH, 1).gravou, true);
    assert.strictEqual(u.cce_pendente, undefined);
    // limite
    assert.strictEqual(E.proximaCce({ status: 'autorizada', cces: Array.from({ length: 20 }, (_, i) => ({ seq: i + 1 })) }), null);
});

test('aplicarCce: rejeicao final limpa a CC-e pendente da mesma sequencia; desconhecido e outra sequencia mantem', () => {
    const t = { status: 'autorizada' };
    E.marcarCcePendente(t, 1, 'texto pendente que a sefaz rejeita', DH);
    assert.strictEqual(E.aplicarCce(t, { resultado: 'desconhecido' }, 'x', DH, 1).motivo, 'desconhecido');
    assert.ok(t.cce_pendente);
    assert.strictEqual(E.aplicarCce(t, { resultado: 'rejeitado', cStat: '215' }, 'x', DH, 2).motivo, 'rejeitado');
    assert.ok(t.cce_pendente);
    assert.strictEqual(E.aplicarCce(t, { resultado: 'rejeitado', cStat: '215' }, 'x', DH, 1).motivo, 'rejeitado');
    assert.strictEqual(t.cce_pendente, undefined);
    assert.deepStrictEqual(E.proximaCce(t), { seq: 1, texto: '', retentativa: false });
});

test('numerosUsados: tentativas, notas do SCTech e faixas inutilizadas da mesma serie/ambiente', () => {
    const s = E.numerosUsados({
        serie: 1, ambiente: 'homologacao',
        pedidos: [{ nfe_tentativas: [{ id: 'a', serie: '1', numero: 3, ambiente: 'homologacao' }, { id: 'b', serie: '2', numero: 4, ambiente: 'homologacao' }, { id: 'c', serie: '1', numero: 5, ambiente: 'producao' }] }],
        notas: [{ tipo: 'nfe', origem: 'sctech_nfe', serie: '1', numero: '6', ambiente: 'homologacao' }, { tipo: 'nfe', origem: 'outra', serie: '1', numero: '7', ambiente: 'homologacao' }],
        inutilizacoes: [{ serie: 1, inicio: 10, fim: 12, ambiente: 'homologacao' }, { serie: 2, inicio: 20, fim: 21 }]
    });
    assert.deepStrictEqual([...s].sort((a, b) => a - b), [3, 6, 10, 11, 12]);
});

test('numerosUsados e conflitoFaixa: serie "01" e 1 sao a mesma', () => {
    const s = E.numerosUsados({ serie: '01', ambiente: 'homologacao', pedidos: [{ nfe_tentativas: [{ id: 'a', serie: '1', numero: 3, ambiente: 'homologacao' }] }],
        inutilizacoes: [{ serie: '1', inicio: 10, fim: 11 }] });
    assert.deepStrictEqual([...s].sort((a, b) => a - b), [3, 10, 11]);
    assert.ok(E.conflitoFaixa({ serie: '01', inicio: 10, fim: 12 }, new Set(), [{ serie: 1, inicio: 11, fim: 12 }]));
});

// ---------- CNPJ alfanumerico (Receita, jul/2026) ----------
// A chave e o CNPJ ficam como o leiaute novo manda. Os XSD de evento/inutilizacao vendorizados ainda sao so numericos (Resolucoes do plano, item 2): aqui nao se valida contra eles.
const CNPJ_ALFA = '12ABC34501DE35';
const chaveAlfa = () => '4226' + '12' + CNPJ_ALFA + '55001000000001' + '1' + '12345678' + '0';

test('CNPJ alfanumérico: inutilização com Id e CNPJ com letras', () => {
    const r = E.montarInutilizacao({ uf: 'SC', cnpj: '12.abc.345/01de-35', ano: '26', serie: 1, inicio: 5, fim: 8, justificativa: 'Numeracao pulada por falha do sistema' });
    assert.ok(!r.erros, JSON.stringify(r.erros));
    assert.strictEqual(r.id, 'ID4226' + CNPJ_ALFA + '55' + '001' + '000000005' + '000000008');
    assert.ok(r.xml.includes('<CNPJ>' + CNPJ_ALFA + '</CNPJ><mod>55</mod>'));
    assert.ok(E.montarInutilizacao({ uf: 'SC', cnpj: '12ABC34501DE36', ano: '26', serie: 1, inicio: 5, fim: 8, justificativa: 'Numeracao pulada por falha do sistema' }).erros);
});

test('CNPJ alfanumérico: cancelamento e CC-e aceitam chave com letras; minúscula vira maiúscula', () => {
    const ch = chaveAlfa();
    assert.strictEqual(ch.length, 44);
    const c = E.montarCancelamento({ chave: ch, cnpj: '12.abc.345/01de-35', nProt: NPROT, justificativa: JUST, dhEvento: DH });
    assert.ok(!c.erros, JSON.stringify(c.erros));
    assert.strictEqual(c.id, 'ID110111' + ch + '01');
    assert.ok(c.xml.includes('<CNPJ>' + CNPJ_ALFA + '</CNPJ><chNFe>' + ch + '</chNFe>'));
    const min = E.montarCancelamento({ chave: ch.toLowerCase(), cnpj: CNPJ_ALFA, nProt: NPROT, justificativa: JUST, dhEvento: DH });
    assert.strictEqual(min.xml, c.xml);
    const cce = E.montarCce({ chave: ch, cnpj: CNPJ_ALFA, correcao: 'Corrigir o endereco de entrega', nSeq: 1, dhEvento: DH });
    assert.ok(!cce.erros, JSON.stringify(cce.erros));
    assert.strictEqual(cce.id, 'ID110110' + ch + '01');
    assert.ok(cce.xml.includes('<chNFe>' + ch + '</chNFe>'));
});

test('CNPJ alfanumérico: chave de 43 caracteres e CNPJ com DV errado dão erro', () => {
    const ch = chaveAlfa();
    assert.ok(E.montarCancelamento({ chave: ch.slice(0, 43), cnpj: CNPJ_ALFA, nProt: NPROT, justificativa: JUST, dhEvento: DH }).erros);
    assert.ok(E.montarCancelamento({ chave: ch + '0', cnpj: CNPJ_ALFA, nProt: NPROT, justificativa: JUST, dhEvento: DH }).erros);
    assert.ok(E.montarCancelamento({ chave: ch.slice(0, 20) + '@' + ch.slice(21), cnpj: CNPJ_ALFA, nProt: NPROT, justificativa: JUST, dhEvento: DH }).erros);
    assert.ok(E.montarCancelamento({ chave: ch, cnpj: '12ABC34501DE36', nProt: NPROT, justificativa: JUST, dhEvento: DH }).erros);
});
