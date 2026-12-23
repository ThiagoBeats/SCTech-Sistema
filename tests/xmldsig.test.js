'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const X = require('../servidor/xmldsig.js');
const Cert = require('../servidor/certificado.js');

const pfx = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'certificado', n));
const cred = Cert.abrir(pfx('teste-aes.pfx'), 'teste123');
assert.ok(cred.ok);

const NS = 'http://www.sped.fazenda.gov.br/nfse';
const dps = (corpo, id) => '<?xml version="1.0" encoding="UTF-8"?><DPS xmlns="' + NS + '" versao="1.01"><infDPS Id="' + (id || 'DPS355030821234567800019500001000000000000001') + '">' + corpo + '</infDPS></DPS>';
const infDe = xml => X.analisar(xml).filhos.find(f => typeof f !== 'string' && f.nome === 'infDPS');
const canon = xml => X.canonicalizar(infDe(xml));

// ---------- C14N 1.0 inclusiva (casos verificados com a canonicalizacao do Python/ElementTree, que concorda nestes) ----------
test('c14n: o namespace herdado da raiz e declarado no elemento assinado e os atributos saem ordenados', () => {
    const x = '<DPS xmlns="' + NS + '" versao="1.01"><infDPS Id="DPS1" b="2" a="1"><x>1</x></infDPS></DPS>';
    assert.strictEqual(canon(x), '<infDPS xmlns="' + NS + '" Id="DPS1" a="1" b="2"><x>1</x></infDPS>');
});

test('c14n: escapes do texto e do atributo', () => {
    const x = '<DPS xmlns="' + NS + '"><infDPS Id="D1" t="a&quot;b&#9;c&#10;d&amp;e&lt;f>g"><x>a &amp; b &lt; c &gt; d "q" \'s\' &#233; &#13;fim</x></infDPS></DPS>';
    assert.strictEqual(canon(x), '<infDPS xmlns="' + NS + '" Id="D1" t="a&quot;b&#x9;c&#xA;d&amp;e&lt;f>g"><x>a &amp; b &lt; c &gt; d "q" \'s\' é &#xD;fim</x></infDPS>');
    // &apos; e &quot; no texto viram os proprios caracteres; ">" e escapado no texto
    assert.strictEqual(canon(dps('<x>&apos;&quot;&gt;</x>')), '<infDPS xmlns="' + NS + '" Id="DPS355030821234567800019500001000000000000001"><x>\'"&gt;</x></infDPS>');
});

test('c14n: elementos vazios viram <a></a> (inclusive os escritos <a/>)', () => {
    assert.strictEqual(canon(dps('<a></a><b/><c>  </c>')), '<infDPS xmlns="' + NS + '" Id="DPS355030821234567800019500001000000000000001"><a></a><b></b><c>  </c></infDPS>');
});

test('c14n: quebras de linha CRLF viram LF; referencia &#13; vira &#xD;', () => {
    assert.strictEqual(canon(dps('<x>l1\r\nl2&#13;l3</x>')).includes('<x>l1\nl2&#xD;l3</x>'), true);
});

test('c14n: prefixos — declaracoes ordenadas (padrao primeiro), so as que ainda nao foram escritas, e xmlns="" so quando desfaz um padrao', () => {
    const x = '<r xmlns="urn:a" xmlns:z="urn:z" xmlns:b="urn:b"><s xmlns:b="urn:b" z:k="1" b:j="2" i="3"><t xmlns="" xmlns:z="urn:z2"><u/></t></s></r>';
    const raiz = X.analisar(x);
    const s = raiz.filhos[0];
    assert.strictEqual(X.canonicalizar(s), '<s xmlns="urn:a" xmlns:b="urn:b" xmlns:z="urn:z" i="3" b:j="2" z:k="1"><t xmlns="" xmlns:z="urn:z2"><u></u></t></s>');
});

test('c14n: Signature dentro do que e assinado e omitida (enveloped-signature)', () => {
    const x = '<DPS xmlns="' + NS + '"><infDPS Id="D1"><a>1</a><Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><k/></Signature></infDPS></DPS>';
    const inf = X.analisar(x).filhos[0];
    const sig = inf.filhos.find(f => typeof f !== 'string' && f.nome === 'Signature');
    assert.strictEqual(X.canonicalizar(inf, sig), '<infDPS xmlns="' + NS + '" Id="D1"><a>1</a></infDPS>');
});

test('parser: recusa o que o SCTech nao gera (comentario, CDATA, DOCTYPE, BOM, entidade propria, tag aberta)', () => {
    for (const ruim of [
        '<DPS><!-- x --></DPS>', '<DPS><![CDATA[x]]></DPS>', '<!DOCTYPE DPS><DPS/>', '﻿<DPS/>',
        '<DPS>&nbsp;</DPS>', '<DPS><a></DPS>', '<DPS a="1" a="2"/>', '<DPS>texto</DPS>depois', '<DPS/><DPS/>', '',
    ]) assert.throws(() => X.analisar(ruim), /fora do que o SCTech sabe assinar/, JSON.stringify(ruim));
});

// ---------- assinatura ----------
const CORPO = '<tpAmb>2</tpAmb><dhEmi>2026-12-01T09:58:00-03:00</dhEmi><serie>1</serie><nDPS>1</nDPS><toma><xNome>João &amp; Filhos "Cortinas" &lt;Ltda&gt;</xNome></toma><serv><xDescServ>Cortina Sala — 3,20 m × 2,60 m\nPedido #1</xDescServ></serv><valores><vServ>3450.00</vServ></valores>';

for (const alg of ['sha1', 'sha256']) {
    test('assinar (' + alg + '): estrutura da Signature e verificacao', () => {
        const xml = dps(CORPO);
        const ass = X.assinarDps(xml, { chavePem: cred.chavePem, certDerB64: cred.certDerB64, algoritmo: alg });
        // nada do original foi reformatado: a assinatura entra entre </infDPS> e </DPS>
        const i = ass.indexOf('<Signature');
        assert.strictEqual(ass.slice(0, i), xml.slice(0, xml.lastIndexOf('</DPS>')));
        assert.ok(ass.endsWith('</Signature></DPS>'));
        // sem prefixo, sem quebras de linha/espacos entre tags
        assert.ok(ass.includes('<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo>'));
        assert.ok(!/<ds:|<\/ds:|xmlns:ds/.test(ass));
        assert.ok(!/>\s+</.test(ass.slice(i)));
        // irma de infDPS, referencia pelo Id, 2 transforms, KeyInfo so com X509Certificate
        const raiz = X.analisar(ass);
        assert.deepStrictEqual(raiz.filhos.map(f => f.nome), ['infDPS', 'Signature']);
        assert.ok(ass.includes('<Reference URI="#DPS355030821234567800019500001000000000000001">'));
        assert.strictEqual((ass.match(/<Transform /g) || []).length, 2);
        assert.ok(ass.includes('<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/><Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>'));
        assert.ok(ass.includes('<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>'));
        assert.ok(ass.includes('<KeyInfo><X509Data><X509Certificate>' + cred.certDerB64 + '</X509Certificate></X509Data></KeyInfo>'));
        assert.ok(!/X509SubjectName|X509IssuerSerial|KeyValue/.test(ass));
        const esperado = alg === 'sha1'
            ? ['http://www.w3.org/2000/09/xmldsig#rsa-sha1', 'http://www.w3.org/2000/09/xmldsig#sha1']
            : ['http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', 'http://www.w3.org/2001/04/xmlenc#sha256'];
        assert.ok(ass.includes('<SignatureMethod Algorithm="' + esperado[0] + '"/>'));
        assert.ok(ass.includes('<DigestMethod Algorithm="' + esperado[1] + '"/>'));
        assert.deepStrictEqual(X.verificarDps(ass), { ok: true, algoritmo: alg });
        // UTF-8 sem BOM
        assert.notStrictEqual(Buffer.from(ass, 'utf8')[0], 0xEF);
    });

    test('assinar (' + alg + '): verifica com crypto.verify e o certificado, sobre um SignedInfo canonico escrito a mao', () => {
        const ass = X.assinarDps(dps(CORPO), { chavePem: cred.chavePem, certDerB64: cred.certDerB64, algoritmo: alg });
        const pega = tag => new RegExp('<' + tag + '>([^<]+)</' + tag + '>').exec(ass)[1];
        const hash = alg;
        // digest: infDPS canonico escrito a mao (namespace herdado declarado, atributos em ordem, vazio nao ha aqui)
        const infCanonico = '<infDPS xmlns="' + NS + '" Id="DPS355030821234567800019500001000000000000001">' + CORPO.replace(/"/g, '"') + '</infDPS>';
        const corpoCanonico = '<tpAmb>2</tpAmb><dhEmi>2026-12-01T09:58:00-03:00</dhEmi><serie>1</serie><nDPS>1</nDPS><toma><xNome>João &amp; Filhos "Cortinas" &lt;Ltda&gt;</xNome></toma><serv><xDescServ>Cortina Sala — 3,20 m × 2,60 m\nPedido #1</xDescServ></serv><valores><vServ>3450.00</vServ></valores>';
        const inf = '<infDPS xmlns="' + NS + '" Id="DPS355030821234567800019500001000000000000001">' + corpoCanonico + '</infDPS>';
        assert.ok(infCanonico.length > 0);
        assert.strictEqual(crypto.createHash(hash).update(inf, 'utf8').digest('base64'), pega('DigestValue'));
        // SignedInfo canonico: namespace do Signature herdado, elementos vazios com tag de fechamento
        const algs = alg === 'sha1'
            ? ['http://www.w3.org/2000/09/xmldsig#rsa-sha1', 'http://www.w3.org/2000/09/xmldsig#sha1']
            : ['http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', 'http://www.w3.org/2001/04/xmlenc#sha256'];
        const si = '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#"><CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod>'
            + '<SignatureMethod Algorithm="' + algs[0] + '"></SignatureMethod>'
            + '<Reference URI="#DPS355030821234567800019500001000000000000001"><Transforms><Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform>'
            + '<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform></Transforms><DigestMethod Algorithm="' + algs[1] + '"></DigestMethod>'
            + '<DigestValue>' + pega('DigestValue') + '</DigestValue></Reference></SignedInfo>';
        const publica = new crypto.X509Certificate(Buffer.from(pega('X509Certificate'), 'base64')).publicKey;
        assert.strictEqual(crypto.verify(hash, Buffer.from(si, 'utf8'), publica, Buffer.from(pega('SignatureValue'), 'base64')), true);
    });
}

test('digest muda se o XML muda; adulterar depois de assinar invalida', () => {
    const a = X.assinarDps(dps(CORPO), { chavePem: cred.chavePem, certDerB64: cred.certDerB64 });
    const b = X.assinarDps(dps(CORPO.replace('3450.00', '3450.01')), { chavePem: cred.chavePem, certDerB64: cred.certDerB64 });
    const dig = s => /<DigestValue>([^<]+)</.exec(s)[1];
    assert.notStrictEqual(dig(a), dig(b));
    assert.strictEqual(X.verificarDps(a).ok, true);
    assert.strictEqual(X.verificarDps(a.replace('3450.00', '3450.01')).motivo, 'digest nao confere');
    assert.strictEqual(X.verificarDps(a.replace('<DPS ', '<DPS  ')).ok, true);           // espacos na tag raiz nao entram no infDPS
    assert.strictEqual(X.verificarDps(a.replace('</infDPS>', ' </infDPS>')).motivo, 'digest nao confere');   // reformatar depois de assinar quebra
    const trocada = a.replace(/<SignatureValue>[^<]+/, '<SignatureValue>' + Buffer.alloc(256, 1).toString('base64'));
    assert.strictEqual(X.verificarDps(trocada).motivo, 'assinatura nao confere');
    assert.strictEqual(X.verificarDps(dps(CORPO)).motivo, 'sem Signature');
});

test('a assinatura e determinista; outro certificado muda a assinatura mas nao o digest', () => {
    const outro = Cert.abrir(pfx('outro-cnpj.pfx'), 'teste123');
    const a = X.assinarDps(dps(CORPO), { chavePem: cred.chavePem, certDerB64: cred.certDerB64 });
    const a2 = X.assinarDps(dps(CORPO), { chavePem: cred.chavePem, certDerB64: cred.certDerB64 });
    const b = X.assinarDps(dps(CORPO), { chavePem: outro.chavePem, certDerB64: outro.certDerB64 });
    assert.strictEqual(a, a2);   // RSA PKCS#1 v1.5 e determinista
    const dig = s => /<DigestValue>([^<]+)</.exec(s)[1];
    assert.strictEqual(dig(a), dig(b));
    assert.notStrictEqual(a, b);
    assert.strictEqual(X.verificarDps(b).ok, true);
});

test('assinar recusa: DPS ja assinada, raiz errada, sem infDPS/Id, algoritmo desconhecido, XML fora do subconjunto', () => {
    const k = { chavePem: cred.chavePem, certDerB64: cred.certDerB64 };
    const ass = X.assinarDps(dps(CORPO), k);
    assert.throws(() => X.assinarDps(ass, k), /ja esta assinada/);
    assert.throws(() => X.assinarDps('<NFSe><infDPS Id="a"/></NFSe>', k), /raiz precisa ser <DPS>/);
    assert.throws(() => X.assinarDps('<DPS xmlns="' + NS + '"></DPS>', k), /falta <infDPS>/);
    assert.throws(() => X.assinarDps('<DPS xmlns="' + NS + '"><infDPS></infDPS></DPS>', k), /sem Id valido/);
    assert.throws(() => X.assinarDps(dps(CORPO), Object.assign({ algoritmo: 'md5' }, k)), /algoritmo/);
    assert.throws(() => X.assinarDps(dps('<!-- c -->'), k), /fora do que o SCTech sabe assinar/);
});

test('assina o XML que o proprio SCTech gera (NfseDpsCore.montarDps)', () => {
    const Dps = require('../js/nfse-dps-core.js');
    const fiscal = { ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
        op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: '' },
        iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
        dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] };
    const r = Dps.montarDps({
        pedido: { id: 26401, clienteId: 1, valor: 3450, ambientes: [{ id: 1, amb: 'Sala & "Cozinha"', largura: 3.2, altura: 2.6, calculado: true, tecidos: [{ tecidoNome: 'Linho', total_material: 3450 }], total_material: 3450 }], itens: [] },
        cliente: { id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' },
        empresa: { razao_social: 'CORTINAS EXEMPLO LTDA', cnpj: '12.345.678/0001-95', fiscal }, fiscal, agora: new Date('2026-12-01T13:00:00Z'),
        tomadorIbge: '3509502', localIbge: '3509502',
    });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    for (const alg of ['sha1', 'sha256']) {
        const ass = X.assinarDps(r.xml, { chavePem: cred.chavePem, certDerB64: cred.certDerB64, algoritmo: alg });
        assert.deepStrictEqual(X.verificarDps(ass), { ok: true, algoritmo: alg });
        assert.ok(ass.includes('Id="' + r.id + '"'));
    }
});

test('assinarPedRegEvento: Signature no fim de pedRegEvento, Reference #PRE… e verificar() ok', () => {
    const NfseCancelCore = require('../js/nfse-cancel-core.js');
    const chave = '4106902212345678000195' .padEnd(50, '1');
    const xml = NfseCancelCore.montarPedidoCancelamento({ chave, cnpj: '12345678000195', ambiente: 'testes', cMotivo: '1', xMotivo: 'Valor do serviço digitado errado', agora: new Date() }).xml;
    const ass = X.assinarPedRegEvento(xml, { chavePem: cred.chavePem, certDerB64: cred.certDerB64, algoritmo: 'sha1' });
    assert.deepStrictEqual(X.verificar(ass), { ok: true, algoritmo: 'sha1' });
    const raiz = X.analisar(ass);
    assert.strictEqual(raiz.nome, 'pedRegEvento');
    const ultimo = raiz.filhos.filter(f => typeof f !== 'string').pop();
    assert.strictEqual(ultimo.nome, 'Signature');
    assert.ok(ass.includes('<Reference URI="#PRE' + chave + '101101">'));
    assert.throws(() => X.assinarPedRegEvento(ass, { chavePem: cred.chavePem, certDerB64: cred.certDerB64 }), /ja esta assinado/);
    assert.throws(() => X.assinarPedRegEvento(dps('<a/>'), { chavePem: cred.chavePem, certDerB64: cred.certDerB64 }), /pedRegEvento/);
});
