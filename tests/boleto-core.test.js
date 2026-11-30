'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../js/boleto-core.js');

const fx = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'boletos', n), 'utf8').replace(/\r\n/g, '\n'); // checkout no Windows (autocrlf) traz CRLF
const HOJE = new Date('2026-11-30T12:00:00Z');
const EMPRESA = '22334455000186';
const ler = (n, extra) => B.ler(fx(n), Object.assign({ cnpjEmpresa: EMPRESA, hoje: HOJE }, extra));

test('validarCPF / validarCNPJ por digito verificador', () => {
    assert.strictEqual(B.validarCPF('123.456.789-09'), true);
    assert.strictEqual(B.validarCPF('123.456.789-10'), false);
    assert.strictEqual(B.validarCPF('111.111.111-11'), false);
    assert.strictEqual(B.validarCNPJ('22.334.455/0001-86'), true);
    assert.strictEqual(B.validarCNPJ('22.334.455/0001-87'), false);
});

test('fator de vencimento: base nova (desde 22/02/2025) e base antiga', () => {
    assert.strictEqual(B.fatorParaData(1000, new Date('2025-03-01T12:00:00Z')), '2025-02-22');
    assert.strictEqual(B.fatorParaData(1664, HOJE), '2026-12-18');
    assert.strictEqual(B.fatorParaData(9999, new Date('2025-02-10T12:00:00Z')), '2025-02-21');
});

test('boleto Itau: beneficiario PJ, valor/vencimento pelo codigo, numero do documento', () => {
    const r = ler('boleto-itau-pj.txt');
    assert.strictEqual(r.tipo, 'boleto');
    assert.strictEqual(r.linhaDigitavel, '34191090081234567890312345678903116640000123456');
    assert.strictEqual(r.valor, 1234.56);
    assert.strictEqual(r.vencimento, '2026-12-18');
    assert.strictEqual(r.numeroDocumento, '004512/01');
    assert.strictEqual(r.beneficiario.nome, 'TECIDOS ALVORADA COMÉRCIO LTDA');
    assert.strictEqual(r.beneficiario.doc, '45012345000101');
    assert.strictEqual(r.confianca.valor, 'alta');
    assert.strictEqual(r.confianca.beneficiario, 'alta');
});

test('boleto Bradesco: beneficiario final PF, rotulos em maiusculas sem acento', () => {
    const r = ler('boleto-bradesco-pf.txt');
    assert.strictEqual(r.tipo, 'boleto');
    assert.strictEqual(r.valor, 487.5);
    assert.strictEqual(r.vencimento, '2026-12-21');
    assert.strictEqual(r.numeroDocumento, 'PED-2026-0087');
    assert.strictEqual(r.beneficiario.nome, 'CARLOS EDUARDO MENEZES');
    assert.strictEqual(r.beneficiario.doc, '12345678909');
});

test('boleto onde o pagador e a propria empresa: nunca vira fornecedor', () => {
    const r = ler('boleto-pagador-empresa.txt');
    assert.strictEqual(r.valor, 980);
    assert.strictEqual(r.vencimento, '2026-12-10');
    assert.strictEqual(r.numeroDocumento, '8841');
    assert.strictEqual(r.beneficiario.nome, 'Aviamentos Santa Clara Eireli');
    assert.strictEqual(r.beneficiario.doc, '46123456000140');
    assert.notStrictEqual(r.beneficiario.doc, EMPRESA);
});

test('boleto sem rotulo de beneficiario: nao inventa fornecedor (pagador/empresa ficam de fora)', () => {
    const t = 'Pagador: CORTINAS HORIZONTE LTDA CNPJ: 22.334.455/0001-86\n00190.00009 00123.456782 90123.456783 2 16560000098000\nSacado Cortinas';
    const r = B.ler(t, { cnpjEmpresa: EMPRESA, hoje: HOJE });
    assert.strictEqual(r.beneficiario.doc, null);
    assert.strictEqual(r.beneficiario.nome, null);
    assert.strictEqual(r.valor, 980);
});

test('beneficiario cujo CNPJ e o da empresa e descartado', () => {
    const t = 'Beneficiário\nCORTINAS HORIZONTE LTDA\nCNPJ 22.334.455/0001-86\nVencimento 10/12/2026\nPagador\nFulano';
    const r = B.ler(t, { cnpjEmpresa: EMPRESA, hoje: HOJE });
    assert.strictEqual(r.beneficiario.doc, null);
    assert.strictEqual(r.vencimento, '2026-12-10');
});

test('texto de PDF todo em uma linha (pdf.js sem quebras) tambem le', () => {
    const r = B.ler(fx('boleto-itau-pj.txt').replace(/\r?\n/g, ' '), { cnpjEmpresa: EMPRESA, hoje: HOJE });
    assert.strictEqual(r.valor, 1234.56);
    assert.strictEqual(r.vencimento, '2026-12-18');
    assert.strictEqual(r.beneficiario.nome, 'TECIDOS ALVORADA COMÉRCIO LTDA');
    assert.strictEqual(r.beneficiario.doc, '45012345000101');
    assert.strictEqual(r.numeroDocumento, '004512/01');
});

test('digitos da linha digitavel separados por espaco (letter-spacing do pdf.js)', () => {
    const t = 'Beneficiário Loja X CNPJ 45.012.345/0001-01\n' + '34191090081234567890312345678903116640000123456'.split('').join(' ');
    const r = B.ler(t, { cnpjEmpresa: EMPRESA, hoje: HOJE });
    assert.strictEqual(r.valor, 1234.56);
    assert.strictEqual(r.vencimento, '2026-12-18');
});

test('DARF: orgao fixo, vencimento, valor total, numero de referencia, periodo de apuracao', () => {
    const r = ler('darf.txt');
    assert.strictEqual(r.tipo, 'darf');
    assert.strictEqual(r.beneficiario.nome, 'Receita Federal (DARF)');
    assert.strictEqual(r.beneficiario.doc, null);
    assert.strictEqual(r.vencimento, '2026-11-30');
    assert.strictEqual(r.valor, 1500);
    assert.strictEqual(r.numeroDocumento, '07.14.26.298.0001234-5');
    assert.strictEqual(r.competencia, '2026-10');
});

test('DAS (Simples Nacional): pagar ate, numero, periodo por extenso', () => {
    const r = ler('das.txt');
    assert.strictEqual(r.tipo, 'das');
    assert.strictEqual(r.beneficiario.nome, 'Simples Nacional (DAS)');
    assert.strictEqual(r.vencimento, '2026-12-21');
    assert.strictEqual(r.valor, 2347.89);
    assert.strictEqual(r.numeroDocumento, '07.18.26255.2345678-9');
    assert.strictEqual(r.competencia, '2026-10');
});

test('GPS (INSS): vencimento, competencia mm/aaaa, total', () => {
    const r = ler('gps.txt');
    assert.strictEqual(r.tipo, 'gps');
    assert.strictEqual(r.beneficiario.nome, 'INSS - Previdência Social (GPS)');
    assert.strictEqual(r.vencimento, '2026-12-15');
    assert.strictEqual(r.valor, 3210.45);
    assert.strictEqual(r.competencia, '2026-11');
});

test('GNRE: Secretaria da Fazenda com a UF do texto', () => {
    const r = ler('gnre.txt');
    assert.strictEqual(r.tipo, 'gnre');
    assert.strictEqual(r.beneficiario.nome, 'Secretaria da Fazenda PR');
    assert.strictEqual(r.vencimento, '2026-12-20');
    assert.strictEqual(r.valor, 845.1);
    assert.strictEqual(r.competencia, '2026-11');
    assert.strictEqual(r.beneficiario.doc, null);
});

test('DAE estadual: UF pelo nome do estado, numero e referencia', () => {
    const r = ler('dae.txt');
    assert.strictEqual(r.tipo, 'dae');
    assert.strictEqual(r.beneficiario.nome, 'Secretaria da Fazenda MG');
    assert.strictEqual(r.vencimento, '2026-12-22');
    assert.strictEqual(r.valor, 612.33);
    assert.strictEqual(r.numeroDocumento, '1.26.0000456789.12');
    assert.strictEqual(r.competencia, '2026-11');
});

test('DAM/ISS municipal: Prefeitura da cidade, competencia por extenso', () => {
    const r = ler('dam.txt');
    assert.strictEqual(r.tipo, 'dam');
    assert.strictEqual(r.beneficiario.nome, 'Prefeitura de Campinas');
    assert.strictEqual(r.vencimento, '2026-12-10');
    assert.strictEqual(r.valor, 389);
    assert.strictEqual(r.numeroDocumento, '2026/0098123');
    assert.strictEqual(r.competencia, '2026-11');
});

test('FGTS (GRF / FGTS Digital)', () => {
    const r = ler('fgts.txt');
    assert.strictEqual(r.tipo, 'fgts');
    assert.strictEqual(r.beneficiario.nome, 'FGTS - Caixa Econômica Federal');
    assert.strictEqual(r.vencimento, '2026-12-20');
    assert.strictEqual(r.valor, 1126.4);
    assert.strictEqual(r.numeroDocumento, '2611202600045678');
    assert.strictEqual(r.competencia, '2026-11');
});

test('arrecadacao de 48 digitos: valor do codigo, segmento do orgao, beneficiario pelo rotulo', () => {
    const r = ler('convenio-orgao.txt');
    assert.strictEqual(r.tipo, 'convenio');
    assert.strictEqual(r.linhaDigitavel, '856200000128345600123458678901234560789012345672');
    assert.strictEqual(r.valor, 1234.56);
    assert.strictEqual(r.orgao, 'Órgão governamental');
    assert.strictEqual(r.vencimento, '2026-12-15');
    assert.strictEqual(r.beneficiario.nome, 'Prefeitura de Valinhos');
    assert.strictEqual(r.beneficiario.doc, '46123456000140');
});

test('texto sem nada: tudo null', () => {
    for (const t of [fx('sem-nada.txt'), '', null, '   ']) {
        const r = B.ler(t, { cnpjEmpresa: EMPRESA, hoje: HOJE });
        assert.strictEqual(r.tipo, null);
        assert.strictEqual(r.linhaDigitavel, null);
        assert.strictEqual(r.valor, null);
        assert.strictEqual(r.vencimento, null);
        assert.strictEqual(r.numeroDocumento, null);
        assert.strictEqual(r.beneficiario.nome, null);
        assert.strictEqual(r.beneficiario.doc, null);
        assert.strictEqual(r.competencia, null);
    }
});

test('linha digitavel com digito verificador errado e ignorada', () => {
    assert.strictEqual(B.decodificarLinha('34191090081234567890312345678903116640000123457'), null);
});

const OP = { cnpjEmpresa: EMPRESA, hoje: HOJE };

test('DANFE (rodape "Sefaz Autorizadora") nunca vira guia: ler devolve vazio e o app segue o caminho da nota', () => {
    const danfe = [
        'DANFE', 'Documento Auxiliar da Nota Fiscal Eletrônica', 'EMITENTE: TECIDOS ALVORADA COMÉRCIO LTDA',
        'CNPJ 45.012.345/0001-01', 'CHAVE DE ACESSO', '3526 1145 0123 4500 0101 5500 1000 0001 2310 0000 1237',
        'VALOR TOTAL DA NOTA 1.234,56', 'Consulta de autenticidade no portal nacional da NF-e ou no site da Sefaz Autorizadora'
    ].join('\n');
    const r = B.ler(danfe, OP);
    assert.strictEqual(r.tipo, null);
    assert.strictEqual(r.valor, null);
    assert.strictEqual(r.beneficiario.nome, null);
    // sem a palavra DANFE e sem chave, so o rodape "Sefaz" tambem nao e guia
    assert.strictEqual(B.ler('Nota fiscal de serviços\nPrefeitura Municipal de Campinas - ISS retido\nSefaz Autorizadora\nValor total 100,00', OP).tipo, null);
});

test('boleto bancario valido e sempre boleto, mesmo com GPS/DAE/DAS no nome ou nas instrucoes', () => {
    const t = fx('boleto-itau-pj.txt').replace('TECIDOS ALVORADA COMÉRCIO LTDA', 'GPS Comércio Ltda') + '\nPagar na Sefaz ou DAE - guia da previdência social - simples nacional DAS';
    const r = B.ler(t, OP);
    assert.strictEqual(r.tipo, 'boleto');
    assert.strictEqual(r.beneficiario.nome, 'GPS Comércio Ltda');
    assert.strictEqual(r.beneficiario.doc, '45012345000101');
    assert.strictEqual(r.vencimento, '2026-12-18');
});

test('espacos entre digitos (letter-spacing do pdf.js): data, valor e CNPJ', () => {
    assert.strictEqual(B.compactar('1 8 / 1 2 / 2 0 2 6'), '18/12/2026');
    const t = 'Beneficiário\nLoja Teste Ltda\nCNPJ 4 5 . 0 1 2 . 3 4 5 / 0 0 0 1 - 0 1\nVencimento\n1 8 / 1 2 / 2 0 2 6\nValor do Documento\n1 . 2 3 4 , 5 6\nPagador\nCortinas';
    const r = B.ler(t, OP);
    assert.strictEqual(r.vencimento, '2026-12-18');
    assert.strictEqual(r.valor, 1234.56);
    assert.strictEqual(r.beneficiario.doc, '45012345000101');
    assert.strictEqual(r.beneficiario.nome, 'Loja Teste Ltda');
    assert.strictEqual(B.ler('Beneficiário Loja Y CNPJ 45.012.345/0001-01\nValor do documento\n1 . 234 , 56\nPagador x', OP).valor, 1234.56);
});

test('DAS: "Pagar ate" vale mais que "Data de vencimento"', () => {
    const t = fx('das.txt').replace('Data de Vencimento\nPagar até 21/12/2026', 'Data de Vencimento\n20/12/2026\nPagar até 21/12/2026');
    assert.ok(t.includes('20/12/2026'));
    assert.strictEqual(B.ler(t, OP).vencimento, '2026-12-21');
});

test('beneficiario final apos intermediario: usa o final, sem rotulo no nome', () => {
    const t = 'Beneficiário\nBANCO INTERMEDIÁRIO SA\nCNPJ 46.123.456/0001-40\nBeneficiário Final\nFORNECEDOR REAL LTDA\nCNPJ 45.012.345/0001-01\nVencimento 18/12/2026\nValor do documento 99,00\nPagador\nCortinas';
    const r = B.ler(t, OP);
    assert.strictEqual(r.beneficiario.nome, 'FORNECEDOR REAL LTDA');
    assert.strictEqual(r.beneficiario.doc, '45012345000101');
    const u = B.ler('Beneficiário Loja Beta LTDA Nº Documento 123 Vencimento 10/12/2026 Valor do documento 5,00 Pagador Cortinas', OP);
    assert.strictEqual(u.beneficiario.nome, 'Loja Beta LTDA');
});

test('fator de vencimento: < 1000 invalido; vencido ha mais de 3 anos usa o ciclo antigo', () => {
    assert.strictEqual(B.fatorParaData(500, HOJE), null);
    assert.strictEqual(B.fatorParaData(0, HOJE), null);
    assert.ok(B.fatorParaData(9500, HOJE) < '2026-11-30');
});

test('texto enorme/patologico nao trava', () => {
    const t0 = Date.now();
    B.ler('vencimento '.repeat(50000), OP);
    assert.ok(Date.now() - t0 < 3000);
});

test('boleto que cita DANFE e traz um numero de 44 digitos continua boleto (linha digitavel manda)', () => {
    const t = fx('boleto-bradesco-pf.txt') + '\nRef. NF-e DANFE 35261145012345000101550010000001231000001237\n';
    const r = B.ler(t, OP);
    assert.strictEqual(r.tipo, 'boleto');
    assert.strictEqual(r.linhaDigitavel, '23791234540001234567489012345677116670000048750');
    assert.strictEqual(r.valor, 487.5);
    assert.strictEqual(r.beneficiario.nome, 'CARLOS EDUARDO MENEZES');
});

test('"Beneficiario Final" sem dados utilizaveis nao vira nome "Final"', () => {
    const t = 'Beneficiário Final\nCORTINAS HORIZONTE LTDA\nCNPJ 22.334.455/0001-86\nVencimento 10/12/2026\nValor do documento 10,00\nPagador\nX';
    const r = B.ler(t, OP);
    assert.notStrictEqual(r.beneficiario.nome, 'Final');
    assert.strictEqual(r.beneficiario.nome, null);
});

test('compactar so junta digitos em cadeias com formato de numero', () => {
    assert.strictEqual(B.compactar('Item 1 2 3 do pedido'), 'Item 1 2 3 do pedido');
    assert.strictEqual(B.compactar('Lote 12 34'), 'Lote 12 34');
    assert.strictEqual(B.compactar('Vence 1 8 / 1 2 / 2 0 2 6 às 9 30'), 'Vence 18/12/2026 às 9 30');
    assert.strictEqual(B.compactar('2 0 2 6'), '2026');
});
