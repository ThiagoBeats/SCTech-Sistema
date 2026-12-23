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
    assert.strictEqual(r.beneficiario.nome, 'Receita Federal do Brasil');
    assert.strictEqual(r.beneficiario.doc, '00394460005887');
    assert.strictEqual(r.beneficiario.origemDoc, 'tabela');
    assert.strictEqual(r.vencimento, '2026-11-30');
    assert.strictEqual(r.valor, 1500);
    assert.strictEqual(r.numeroDocumento, '07.14.26.298.0001234-5');
    assert.strictEqual(r.competencia, '2026-10');
});

test('DAS (Simples Nacional): pagar ate, numero, periodo por extenso', () => {
    const r = ler('das.txt');
    assert.strictEqual(r.tipo, 'das');
    assert.strictEqual(r.beneficiario.nome, 'Receita Federal do Brasil');
    assert.strictEqual(r.beneficiario.doc, '00394460005887');
    assert.strictEqual(r.beneficiario.origemDoc, 'tabela');
    assert.strictEqual(r.vencimento, '2026-12-21');
    assert.strictEqual(r.valor, 2347.89);
    assert.strictEqual(r.numeroDocumento, '07.18.26255.2345678-9');
    assert.strictEqual(r.competencia, '2026-10');
});

test('GPS (INSS): vencimento, competencia mm/aaaa, total', () => {
    const r = ler('gps.txt');
    assert.strictEqual(r.tipo, 'gps');
    assert.strictEqual(r.beneficiario.nome, 'Receita Federal do Brasil');
    assert.strictEqual(r.beneficiario.doc, '00394460005887');
    assert.strictEqual(r.beneficiario.origemDoc, 'tabela');
    assert.strictEqual(r.vencimento, '2026-12-15');
    assert.strictEqual(r.valor, 3210.45);
    assert.strictEqual(r.competencia, '2026-11');
});

test('GNRE: Secretaria da Fazenda com a UF do texto', () => {
    const r = ler('gnre.txt');
    assert.strictEqual(r.tipo, 'gnre');
    assert.strictEqual(r.beneficiario.nome, 'Secretaria da Fazenda do Estado do Paraná');
    assert.strictEqual(r.vencimento, '2026-12-20');
    assert.strictEqual(r.valor, 845.1);
    assert.strictEqual(r.competencia, '2026-11');
    assert.strictEqual(r.beneficiario.doc, null);
});

test('DAE estadual: UF pelo nome do estado, numero e referencia', () => {
    const r = ler('dae.txt');
    assert.strictEqual(r.tipo, 'dae');
    assert.strictEqual(r.beneficiario.nome, 'Secretaria de Estado de Fazenda de Minas Gerais');
    assert.strictEqual(r.beneficiario.doc, null); // o unico CNPJ do texto e o do contribuinte
    assert.strictEqual(r.vencimento, '2026-12-22');
    assert.strictEqual(r.valor, 612.33);
    assert.strictEqual(r.numeroDocumento, '1.26.0000456789.12');
    assert.strictEqual(r.competencia, '2026-11');
});

test('DAM/ISS municipal: Prefeitura da cidade, competencia por extenso', () => {
    const r = ler('dam.txt');
    assert.strictEqual(r.tipo, 'dam');
    assert.strictEqual(r.beneficiario.nome, 'Prefeitura Municipal de Campinas');
    assert.strictEqual(r.beneficiario.doc, null);
    assert.strictEqual(r.vencimento, '2026-12-10');
    assert.strictEqual(r.valor, 389);
    assert.strictEqual(r.numeroDocumento, '2026/0098123');
    assert.strictEqual(r.competencia, '2026-11');
});

test('FGTS (GRF / FGTS Digital)', () => {
    const r = ler('fgts.txt');
    assert.strictEqual(r.tipo, 'fgts');
    assert.strictEqual(r.beneficiario.nome, 'Caixa Econômica Federal');
    assert.strictEqual(r.beneficiario.doc, '00360305000104');
    assert.strictEqual(r.beneficiario.origemDoc, 'tabela');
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

// ---------- Ajustes 05/12: CNPJ/CPF e credor em todo tipo de documento ----------
test('tabela dos arrecadadores federais: CNPJs validos', () => {
    assert.strictEqual(B.validarCNPJ('00.394.460/0058-87'), true);
    assert.strictEqual(B.validarCNPJ('00.360.305/0001-04'), true);
});

test('guia federal: CNPJ impresso ao lado do orgao vence a tabela; o do contribuinte nunca entra', () => {
    const r = ler('darf-cnpj-orgao.txt');
    assert.strictEqual(r.tipo, 'darf');
    assert.strictEqual(r.beneficiario.nome, 'Receita Federal do Brasil');
    assert.strictEqual(r.beneficiario.doc, '00394460000141');   // impresso, mesma raiz da Receita: vale o do documento
    // CNPJ de outra raiz colado ao nome da Receita (ex.: o da empresa sem cadastro) nao vence a tabela
    const outro = B.ler(fx('darf-cnpj-orgao.txt').replace('00.394.460/0001-41', '45.012.345/0001-01'), { hoje: HOJE });
    assert.strictEqual(outro.beneficiario.doc, '00394460005887');
    assert.strictEqual(outro.beneficiario.origemDoc, 'tabela');
    assert.strictEqual(r.beneficiario.origemDoc, 'documento');
    // mesmo sem informar o CNPJ da empresa, o do contribuinte (apos "NUMERO DO CPF OU CNPJ") nao e usado
    const s = B.ler(fx('darf.txt'), { hoje: HOJE });
    assert.strictEqual(s.beneficiario.doc, '00394460005887');
    assert.strictEqual(s.beneficiario.origemDoc, 'tabela');
});

test('DAE: CNPJ do orgao 2 linhas abaixo do nome e lido; CPF/CNPJ do contribuinte ignorado', () => {
    const r = ler('dae-cnpj-orgao.txt');
    assert.strictEqual(r.tipo, 'dae');
    assert.strictEqual(r.beneficiario.nome, 'Secretaria de Estado da Fazenda do Paraná');
    assert.strictEqual(r.beneficiario.doc, '33000000000140');
    assert.strictEqual(r.beneficiario.origemDoc, 'documento');
    assert.strictEqual(r.valor, 700);
    assert.strictEqual(r.vencimento, '2026-12-22');
});

test('DAM: CNPJ do orgao 1 linha abaixo da secretaria; contribuinte na linha seguinte nunca entra', () => {
    const r = ler('dam-cnpj-orgao.txt');
    assert.strictEqual(r.tipo, 'dam');
    assert.strictEqual(r.beneficiario.nome, 'Prefeitura Municipal de Curitiba');
    assert.strictEqual(r.beneficiario.doc, '63000000000101');
    assert.notStrictEqual(r.beneficiario.doc, EMPRESA);
    assert.strictEqual(r.competencia, '2026-11');
});

test('guia estadual: CNPJ a 3 linhas do nome vale; CNPJ do contribuinte nunca, nem sem o CNPJ da empresa informado', () => {
    const t = fx('dae-cnpj-orgao.txt').replace('Órgão arrecadador\nCNPJ 33.000.000/0001-40', 'Órgão arrecadador\nSecretaria\nCNPJ 33.000.000/0001-40');
    const r = B.ler(t, { hoje: HOJE }); // sem cnpjEmpresa: o contribuinte so se reconhece pelo rotulo
    assert.strictEqual(r.beneficiario.doc, '33000000000140');
    const so = B.ler(fx('dae.txt'), { hoje: HOJE });
    assert.strictEqual(so.beneficiario.doc, null);
    const gnre = B.ler(fx('gnre.txt'), { hoje: HOJE });
    assert.strictEqual(gnre.beneficiario.doc, null);
});

test('guia estadual: CNPJ de cabecalho (primeiras 15 linhas) longe do nome do orgao', () => {
    const t = 'CNPJ 33.000.000/0001-40\nDAE - Documento de Arrecadação Estadual\n\n\n\n\n\nSECRETARIA DA FAZENDA - UF: SP\nContribuinte\nCORTINAS HORIZONTE LTDA\nCNPJ 22.334.455/0001-86\nVencimento\n22/12/2026\nValor total\nR$ 50,00';
    const r = B.ler(t, OP);
    assert.strictEqual(r.tipo, 'dae');
    assert.strictEqual(r.beneficiario.doc, '33000000000140');
});

test('guia estadual sem nome do orgao no texto: nome padrao por UF e origemNome=padrao', () => {
    const r = B.ler('Documento de Arrecadação Estadual\nUF: SP\nVencimento 10/12/2026\nValor total 10,00', OP);
    assert.strictEqual(r.tipo, 'dae');
    assert.strictEqual(r.beneficiario.nome, 'Secretaria da Fazenda SP');
    assert.strictEqual(r.beneficiario.origemNome, 'padrao');
    assert.strictEqual(r.beneficiario.doc, null);
});

test('conta de energia (convenio): emissora do cabecalho (linha acima do CNPJ) e o CNPJ dela; cliente nunca', () => {
    const r = ler('conta-energia.txt');
    assert.strictEqual(r.tipo, 'convenio');
    assert.strictEqual(r.orgao, 'Energia e gás');
    assert.strictEqual(r.beneficiario.nome, 'CENTRAIS ELÉTRICAS DO SUL S/A');
    assert.strictEqual(r.beneficiario.doc, '51000000000122');
    assert.strictEqual(r.valor, 187.45);
});

test('conta de agua (convenio): "Razao Social: X CNPJ: Y" na mesma linha; titular ignorado', () => {
    const r = ler('conta-agua.txt');
    assert.strictEqual(r.tipo, 'convenio');
    assert.strictEqual(r.beneficiario.nome, 'COMPANHIA DE SANEAMENTO DO VALE');
    assert.strictEqual(r.beneficiario.doc, '42000000000131');
    assert.strictEqual(r.valor, 92.1);
});

test('conta de consumo sem CNPJ de emissora: nao inventa credor (fica so o segmento)', () => {
    const t = 'Conta de gás\nCliente\nCORTINAS HORIZONTE LTDA\nCNPJ 22.334.455/0001-86\nVencimento 15/12/2026\n83600000001-5 87450123987-3 65432109876-0 54321012345-0';
    const r = B.ler(t, OP);
    assert.strictEqual(r.tipo, 'convenio');
    assert.strictEqual(r.beneficiario.nome, null);
    assert.strictEqual(r.beneficiario.doc, null);
    assert.strictEqual(r.orgao, 'Energia e gás');
});

test('conta de consumo com so o CNPJ da emissora (sem nome): le o CNPJ para a consulta publica', () => {
    const t = 'CNPJ 51.000.000/0001-22\nVencimento 15/12/2026\n83600000001-5 87450123987-3 65432109876-0 54321012345-0';
    const r = B.ler(t, OP);
    assert.strictEqual(r.beneficiario.doc, '51000000000122');
    assert.strictEqual(r.beneficiario.nome, null);
});

test('boleto com CPF do beneficiario na mesma linha do nome (pessoa fisica)', () => {
    const t = 'Beneficiário: MARIA APARECIDA SOUZA CPF 123.456.789-09\nVencimento 18/12/2026\nValor do documento 300,00\nPagador\nCORTINAS HORIZONTE LTDA CNPJ 22.334.455/0001-86';
    const r = B.ler(t, OP);
    assert.strictEqual(r.beneficiario.nome, 'MARIA APARECIDA SOUZA');
    assert.strictEqual(r.beneficiario.doc, '12345678909');
    assert.strictEqual(r.beneficiario.origemDoc, 'documento');
    // CPF com digito verificador errado nao e aceito
    const ruim = B.ler(t.replace('123.456.789-09', '123.456.789-10'), OP);
    assert.strictEqual(ruim.beneficiario.doc, null);
});

test('DANFE em texto: emitente por rotulo (nome e CNPJ); o destinatario (empresa) nunca', () => {
    const danfe = [
        'DANFE', 'Documento Auxiliar da Nota Fiscal Eletrônica', 'EMITENTE: TECIDOS ALVORADA COMÉRCIO LTDA',
        'CNPJ 45.012.345/0001-01', 'CHAVE DE ACESSO', '3526 1145 0123 4500 0101 5500 1000 0001 2310 0000 1237',
        'DESTINATÁRIO / REMETENTE', 'NOME / RAZÃO SOCIAL', 'CORTINAS HORIZONTE LTDA', 'CNPJ 22.334.455/0001-86'
    ].join('\n');
    assert.deepStrictEqual(B.emitenteDanfe(danfe, OP), { nome: 'TECIDOS ALVORADA COMÉRCIO LTDA', doc: '45012345000101' });
    // sem "Emitente": razao social antes do bloco do destinatario
    const sem = ['DANFE', 'Razão social: LOJA BETA LTDA CNPJ 46.123.456/0001-40', 'DESTINATÁRIO', 'Razão social: CORTINAS HORIZONTE LTDA CNPJ 22.334.455/0001-86'].join('\n');
    assert.deepStrictEqual(B.emitenteDanfe(sem, OP), { nome: 'LOJA BETA LTDA', doc: '46123456000140' });
    // so o destinatario (empresa) no texto: nada e inventado
    const so = 'DANFE\nDESTINATÁRIO\nRazão social: CORTINAS HORIZONTE LTDA CNPJ 22.334.455/0001-86';
    assert.deepStrictEqual(B.emitenteDanfe(so, OP), { nome: null, doc: null });
    assert.deepStrictEqual(B.emitenteDanfe('', OP), { nome: null, doc: null });
});

// ---------- Rodada 1 da revisao: contribuinte, filial, emissora, DANFE, pagador (casos adversariais) ----------
function gcnpj(base8, filial = '0001') {
    const b = (base8 + filial).split('').map(Number);
    const c = x => { let p = x.length - 7, s = 0; for (const n of x) { s += n * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    const d1 = c(b), d2 = c(b.concat(d1)); const s = b.join('') + d1 + d2;
    return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}
function gcpf(b9) {
    const b = b9.split('').map(Number);
    const c = x => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * (x.length + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
    const d1 = c(b), d2 = c(b.concat(d1)); const s = b.join('') + d1 + d2;
    return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}
const d14 = s => s.replace(/\D/g, '');
const PREF = gcnpj('12345678'), CONTR = gcnpj('87654321'), EMP = gcnpj('11223344'), ENER = gcnpj('55667788'), CLI = gcnpj('99887766');
const PF1 = gcpf('123456789'), PF2 = gcpf('987654321');
const LD = '83600000001-5 87450123987-3 65432109876-0 54321012345-0';
const lerT = (t, o) => B.ler(t, Object.assign({ hoje: HOJE }, o || {}));
const DAM = (corpo) => 'Documento de Arrecadação Municipal\n' + corpo + '\nVencimento 22/12/2026\nValor total R$ 100,00';

test('guia: CNPJ do contribuinte nunca vira o do orgao, com ou sem CNPJ da empresa configurado', () => {
    // sem rotulo "contribuinte": o CNPJ vem logo antes de "Razao Social" (titular da guia)
    assert.strictEqual(lerT(DAM('CNPJ: ' + CONTR + '\nRazão Social: CORTINAS HORIZONTE LTDA\nPREFEITURA MUNICIPAL DE CURITIBA')).beneficiario.doc, null);
    assert.strictEqual(lerT(DAM('PREFEITURA MUNICIPAL DE CURITIBA\nCNPJ: ' + CONTR + '\nRazão Social: CORTINAS HORIZONTE LTDA')).beneficiario.doc, null);
    // rotulos diferentes de "contribuinte", antes na linha ou na linha de cima
    for (const rot of ['Sujeito passivo: X - CNPJ: ' + CONTR, 'Responsável: X\nCNPJ: ' + CONTR, 'Prestador: X\nCNPJ: ' + CONTR, 'Tomador: X\nCNPJ: ' + CONTR,
        'CNPJ do Contribuinte: ' + CONTR, 'Dados do Contribuinte\nCNPJ: ' + CONTR, 'Tomador/Contribuinte dados\nCNPJ: ' + CONTR]) {
        for (const o of [{}, { cnpjEmpresa: EMP }]) {
            const r = lerT(DAM('PREFEITURA MUNICIPAL DE CURITIBA\n' + rot), o);
            assert.strictEqual(r.beneficiario.doc, null, rot);
            assert.strictEqual(r.beneficiario.origemDoc, null);
        }
    }
    assert.strictEqual(lerT(DAM('CPF: ' + PF1 + '\nNome: JOAO\nPREFEITURA MUNICIPAL DE CURITIBA')).beneficiario.doc, null);
});

test('guia: filial da empresa (mesma raiz de 8 digitos) nunca vira CNPJ do orgao; federal cai na tabela', () => {
    const FIL = gcnpj('11223344', '0002');
    const das = lerT('Documento de Arrecadação do Simples Nacional\nReceita Federal do Brasil\nCNPJ: ' + FIL + '\nPagar até 20/12/2026\nValor total R$ 300,00', { cnpjEmpresa: d14(EMP) });
    assert.strictEqual(das.beneficiario.doc, '00394460005887');
    assert.strictEqual(das.beneficiario.origemDoc, 'tabela');
    const fgts = lerT('Guia de Recolhimento do FGTS\nCaixa Econômica Federal\nCNPJ: ' + FIL + '\nValor total R$ 300,00\nVencimento 07/12/2026', { cnpjEmpresa: d14(EMP) });
    assert.strictEqual(fgts.beneficiario.doc, '00360305000104');
    const dae = lerT('DAE - Documento de Arrecadação Estadual\nSECRETARIA DE ESTADO DA FAZENDA DO PARANÁ\nCNPJ ' + FIL + '\nValor total R$ 100,00\nVencimento 15/12/2026', { cnpjEmpresa: d14(EMP) });
    assert.strictEqual(dae.beneficiario.doc, null);
});

test('GNRE: emitente e destinatario nunca viram CNPJ da SEFAZ', () => {
    const t = 'GNRE - Guia Nacional de Recolhimento de Tributos Estaduais\nEmitente: CORTINAS HORIZONTE LTDA\nCNPJ: ' + EMP + '\nSecretaria da Fazenda do Estado de São Paulo\nDestinatário: XYZ\nCNPJ: ' + CONTR + '\nValor total R$ 50,00\nVencimento 10/12/2026';
    for (const o of [{}, { cnpjEmpresa: d14(gcnpj('00000001')) }, { cnpjEmpresa: d14(EMP) }]) assert.strictEqual(lerT(t, o).beneficiario.doc, null);
});

test('guia: mais de um CNPJ candidato para o orgao -> vazio (nunca adivinha); um so e lido', () => {
    const dois = lerT('DAE - Documento de Arrecadação Estadual\nSECRETARIA DE ESTADO DA FAZENDA DO PARANÁ\nCNPJ ' + PREF + '\nOutro órgão CNPJ ' + ENER + '\nValor total R$ 100,00\nVencimento 15/12/2026');
    assert.strictEqual(dois.beneficiario.doc, null);
    const um = lerT('DAE - Documento de Arrecadação Estadual\nSECRETARIA DE ESTADO DA FAZENDA DO PARANÁ\nCNPJ ' + PREF + '\nValor total R$ 100,00\nVencimento 15/12/2026');
    assert.strictEqual(d14(um.beneficiario.doc), d14(PREF));
});

test('conta de consumo: nome so se parece empresa; endereco e rotulo viram vazio e o CNPJ continua lido', () => {
    const casos = [
        ['CENTRAIS ELETRICAS DO SUL S/A\nRua das Usinas, 100 - Centro - Curitiba/PR\nCNPJ ' + ENER, null],
        ['Matrícula 123\nCNPJ ' + ENER, null],
        ['Instalação 55/9\nCNPJ ' + ENER, null],
        ['CENTRAIS ELETRICAS DO SUL S/A\nCNPJ ' + ENER, 'CENTRAIS ELETRICAS DO SUL S/A'],
        ['Companhia de Saneamento do Vale\nCNPJ ' + ENER, 'Companhia de Saneamento do Vale'],
    ];
    for (const [cab, nome] of casos) {
        const r = lerT(cab + '\nVencimento 15/12/2026\nTotal a pagar R$ 187,45\n' + LD, { cnpjEmpresa: d14(EMP) });
        assert.strictEqual(r.beneficiario.doc, d14(ENER), cab);
        assert.strictEqual(r.beneficiario.nome, nome, cab);
    }
});

test('conta de consumo: CNPJ/CPF do cliente nunca e a emissora (rotulo, filial, ou dois candidatos sem rotulo)', () => {
    const base = '\nVencimento 15/12/2026\nTotal a pagar R$ 187,45\n' + LD;
    const nada = { nome: null, doc: null };
    const so = t => { const r = lerT(t + base).beneficiario; return { nome: r.nome, doc: r.doc }; };
    assert.deepStrictEqual(so('Nome: CORTINAS HORIZONTE LTDA\nCNPJ: ' + CLI), nada);
    assert.deepStrictEqual(so('Filial: CNPJ ' + gcnpj('11223344', '0002')), nada);
    assert.deepStrictEqual(so('Unidade consumidora 001\nCNPJ: ' + CLI), nada);
    assert.deepStrictEqual(so('JOAO DA SILVA\nCPF/CNPJ: ' + PF1), nada);
    assert.deepStrictEqual(so('Titular: JOAO\nCNPJ/CPF: ' + PF1), nada);
    // cliente sem rotulo + emissora (empresa nao configurada): ambiguo -> vazio
    assert.deepStrictEqual(so('CORTINAS HORIZONTE LTDA\nCNPJ: ' + CLI + '\nRua das Flores 10\nCENTRAIS ELETRICAS DO SUL S/A\nCNPJ ' + ENER), nada);
    // com a empresa configurada, o cliente sai e a emissora e lida
    const ok = lerT('CORTINAS HORIZONTE LTDA\nCNPJ: ' + CLI + '\nRua das Flores 10\nCENTRAIS ELETRICAS DO SUL S/A\nCNPJ ' + ENER + base, { cnpjEmpresa: d14(CLI) }).beneficiario;
    assert.strictEqual(ok.doc, d14(ENER));
    assert.strictEqual(ok.nome, 'CENTRAIS ELETRICAS DO SUL S/A');
    // emissora primeiro, cliente rotulado depois
    const ag = lerT('COMPANHIA DE SANEAMENTO DO PARANA - SANEPAR\nCNPJ 76.484.013/0001-45\nCliente: CORTINAS LTDA CNPJ ' + CLI + base).beneficiario;
    assert.strictEqual(ag.doc, '76484013000145');
});

test('DANFE: emitente so dentro do bloco do emitente (para em destinatario/remetente/transportador/produtos)', () => {
    const E = (t, o) => B.emitenteDanfe(t, o || {});
    assert.deepStrictEqual(E('DANFE\nEMITENTE\nFORNECEDORA SUL LTDA\nCNPJ ' + ENER + '\nDESTINATARIO\nRazão Social: CORTINAS\nCNPJ ' + EMP), { nome: 'FORNECEDORA SUL LTDA', doc: d14(ENER) });
    // CNPJ so no bloco do destinatario: nome lido, CNPJ vazio, nome sem a palavra seguinte
    assert.deepStrictEqual(E('DANFE\nEMITENTE: FORNECEDORA SUL LTDA\nDESTINATARIO\nCNPJ ' + CONTR), { nome: 'FORNECEDORA SUL LTDA', doc: null });
    assert.deepStrictEqual(E('DANFE\nEMITENTE: FORNECEDORA SUL LTDA DESTINATARIO\nCNPJ ' + CONTR), { nome: 'FORNECEDORA SUL LTDA', doc: null });
    assert.deepStrictEqual(E('DANFE\nEMITENTE: FORNECEDORA SUL LTDA\nTRANSPORTADOR\nCNPJ ' + CONTR), { nome: 'FORNECEDORA SUL LTDA', doc: null });
    // razao social de devolucao da propria empresa: nada
    assert.deepStrictEqual(E('DANFE\nRazão Social: CORTINAS HORIZONTE\nCNPJ: ' + EMP + '\nDESTINATARIO\nRazão Social: CLIENTE\nCNPJ: ' + CONTR, { cnpjEmpresa: d14(EMP) }), { nome: null, doc: null });
});

test('boleto: CPF/CNPJ do pagador nunca vira o do beneficiario (rotulo antes ou depois, na mesma linha ou na seguinte)', () => {
    const LB = '\n34191.09008 12345.678903 12345.678903 1 66640000123456';
    const op = { cnpjEmpresa: d14(EMP) };
    const docs = [
        'Beneficiário: MARIA APARECIDA SOUZA\nCPF/CNPJ do Pagador: ' + PF2 + '\nPagador\nCORTINAS HORIZONTE LTDA',
        'Beneficiário\nMARIA APARECIDA SOUZA\nCPF/CNPJ ' + PF2 + ' Pagador: CORTINAS',
        'Pagador: JOAO ' + PF2 + '\nBeneficiário: MARIA APARECIDA SOUZA\nVencimento 10/12/2026',
        'Beneficiário MARIA APARECIDA SOUZA\nVencimento 10/12/2026\nCPF/CNPJ: ' + PF2 + '\nPagador JOAO',
        'Beneficiário\nMARIA APARECIDA SOUZA\nCPF: ' + PF2 + '\nPagador: JOAO',
    ];
    for (const t of docs) {
        const r = B.ler(t + LB, Object.assign({ hoje: HOJE }, op)).beneficiario;
        assert.strictEqual(r.doc, null, t);
        assert.strictEqual(r.nome, 'MARIA APARECIDA SOUZA', t);
    }
    // o CPF do proprio beneficiario (na linha do rotulo, mesmo com o Pagador logo abaixo) continua valendo
    assert.strictEqual(B.ler('Beneficiário: MARIA APARECIDA SOUZA CPF ' + PF1 + '\nPagador: X CPF ' + PF2 + LB, Object.assign({ hoje: HOJE }, op)).beneficiario.doc, d14(PF1));
});

test('CNPJ alfanumerico: validarCNPJ (alfa e numerico) e docsEm/ler pelo digito verificador', () => {
    assert.strictEqual(B.validarCNPJ('12.ABC.345/01DE-35'), true);
    assert.strictEqual(B.validarCNPJ('12abc34501de35'), true);
    assert.strictEqual(B.validarCNPJ('12.ABC.345/01DE-36'), false);
    assert.strictEqual(B.validarCNPJ('ABCDEFGHIJKLMN'), false);
    assert.strictEqual(B.validarCNPJ('22.334.455/0001-86'), true);
    assert.strictEqual(B.validarCNPJ('00000000000000'), false);
});

test('CNPJ alfanumerico: emitente de DANFE em texto e achado; texto parecido sem DV certo nao vira CNPJ', () => {
    const danfe = cnpj => ['DANFE', 'EMITENTE: LOJA ALFA LTDA', 'CNPJ ' + cnpj, 'DESTINATÁRIO / REMETENTE', 'NOME / RAZÃO SOCIAL', 'CORTINAS HORIZONTE LTDA', 'CNPJ 22.334.455/0001-86'].join('\n');
    assert.deepStrictEqual(B.emitenteDanfe(danfe('12.ABC.345/01DE-35'), { cnpjEmpresa: EMPRESA }), { nome: 'LOJA ALFA LTDA', doc: '12ABC34501DE35' });
    assert.strictEqual(B.emitenteDanfe(danfe('12.ABC.345/01DE-36'), { cnpjEmpresa: EMPRESA }).doc, null);
    assert.strictEqual(B.emitenteDanfe(danfe('ABCDEFGHIJKLMN'), { cnpjEmpresa: EMPRESA }).doc, null);
    assert.strictEqual(B.emitenteDanfe(danfe('AB.CDE.FGH/IJKL-MN'), { cnpjEmpresa: EMPRESA }).doc, null);
});

test('CNPJ alfanumerico: empresa com letras e reconhecida como empresaDoc (nunca vira beneficiario)', () => {
    const danfe = ['DANFE', 'EMITENTE: CORTINAS ALFA LTDA', 'CNPJ 12.ABC.345/01DE-35', 'DESTINATÁRIO / REMETENTE'].join('\n');
    assert.strictEqual(B.emitenteDanfe(danfe, { cnpjEmpresa: '12ABC34501DE35' }).doc, null);
    assert.strictEqual(B.emitenteDanfe(danfe, { cnpjEmpresa: '12.abc.345/01de-35' }).doc, null);
    assert.strictEqual(B.emitenteDanfe(danfe, { cnpjEmpresa: EMPRESA }).doc, '12ABC34501DE35');
});

test('CNPJ alfanumerico: beneficiario de boleto com CNPJ alfa por rotulo', () => {
    const boleto = ['Beneficiário: LOJA ALFA LTDA - CNPJ 12.ABC.345/01DE-35', 'Vencimento 15/12/2026', 'Valor do documento 100,00', 'Pagador: CORTINAS HORIZONTE LTDA CNPJ 22.334.455/0001-86'].join('\n');
    const r = B.ler(boleto, { cnpjEmpresa: EMPRESA, hoje: HOJE });
    assert.strictEqual(r.beneficiario.doc, '12ABC34501DE35');
    const ruim = B.ler(boleto.replace('01DE-35', '01DE-36'), { cnpjEmpresa: EMPRESA, hoje: HOJE });
    assert.notStrictEqual(ruim.beneficiario.doc, '12ABC34501DE36');
    assert.strictEqual(ruim.beneficiario.doc, null);
});
