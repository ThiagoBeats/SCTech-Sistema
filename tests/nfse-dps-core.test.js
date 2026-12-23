'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../js/nfse-dps-core.js');
const N = require('../js/nfse-config-core.js');
const { noXsdDps, dpsDe } = require('./nfse-xsd-ajuda.js');

const AGORA = new Date('2026-12-01T13:00:00Z');   // 10:00 em Brasilia
const EMPRESA = { razao_social: 'EMPRESA TESTE LTDA', cnpj: '12.345.678/0001-95' };
const CLIENTE = { id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' };
const amb = (nome, l, a, v) => ({ amb: nome, largura: l, altura: a, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDO3 = { id: 26401, clienteId: 1, valor: 3450, ambientes: [amb('Sala', 3.2, 2.6, 1500), amb('Quarto', 2.5, 2.5, 1200), amb('Cozinha', 1.8, 1.4, 750)] };
const base = extra => Object.assign(N.padrao(), { municipio_ibge: '4106902', uf: 'PR', cep: '80020310', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: '' } }, extra);
const FISCAL_ME = () => base({ op_simples: '3', reg_ap_trib_sn: '1', tot_trib: { p_sn: 6, fed: null, est: null, mun: null } });
// IBS/CBS de teste: valores de teste, nao recomendacao fiscal (quem escolhe os codigos e o contador).
const OK_IB = { cst: '000', c_class_trib: '000001', c_ind_op: '020201' };
const NBS = '101065000';
const RN = (ib, extra) => base(Object.assign({ op_simples: '1', tot_trib: { p_sn: null, fed: 1, est: 1, mun: 1 }, ibscbs: ib, servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: NBS, descricao_padrao: '' } }, extra || {}));
const MSG_E0855 = 'Configuração fiscal: informe o CST, a classificação tributária (cClassTrib) e, se pedido, o indicador da operação (cIndOp) do IBS/CBS — obrigatório desde 01/10/2026 (rejeição E0855). Confirme com o contador.';
const montar = (extra, fiscal) => D.montarDps(Object.assign({ pedido: PEDIDO3, cliente: CLIENTE, empresa: EMPRESA, fiscal: fiscal || FISCAL_ME(), agora: AGORA, tomadorIbge: '3509502' }, extra || {}));

test('discriminacao: 3 ambientes, texto exato (sem nomes de estoque)', () => {
    const t = D.discriminacao(PEDIDO3, N.padrao());
    assert.strictEqual(t, [
        'Cortina Sala — 3,20 m × 2,60 m — R$ 1.500,00',
        'Cortina Quarto — 2,50 m × 2,50 m — R$ 1.200,00',
        'Cortina Cozinha — 1,80 m × 1,40 m — R$ 750,00',
        'Pedido #26401'].join('\n'));
    assert.ok(!/Linho/.test(t));
});

test('discriminacao: descricao padrao no topo', () => {
    const f = base({ servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Fornecimento e instalação de cortinas' } });
    assert.ok(D.discriminacao(PEDIDO3, f).startsWith('Fornecimento e instalação de cortinas\nCortina Sala'));
});

test('discriminacao: instalacao, acessorios e desconto viram linhas e a soma bate com o total', () => {
    const p = { id: 7, valor: 3100, maoObra: 400, total_acessorios: 200, desconto_valor: 300, ambientes: [amb('Sala', 3, 2.5, 2800)] };
    const t = D.discriminacao(p, N.padrao());
    assert.strictEqual(t, ['Cortina Sala — 3,00 m × 2,50 m — R$ 2.800,00', 'Acessórios — R$ 200,00', 'Instalação — R$ 400,00', 'Desconto — -R$ 300,00', 'Pedido #7'].join('\n'));
    assert.strictEqual(2800 + 200 + 400 - 300, 3100);
});

test('discriminacao: valor do pedido diferente da conta vira "Ajuste do pedido" e a soma bate', () => {
    const p = { id: 8, valor: 1000, ambientes: [amb('Sala', 3, 2.5, 900)] };
    assert.ok(D.discriminacao(p, N.padrao()).includes('Ajuste do pedido — R$ 100,00'));
    const q = { id: 9, valor: 800, ambientes: [amb('Sala', 3, 2.5, 900)] };
    assert.ok(D.discriminacao(q, N.padrao()).includes('Ajuste do pedido — -R$ 100,00'));
});

test('discriminacao: sem ambientes usa uma linha com o total', () => {
    assert.strictEqual(D.discriminacao({ id: 5, valor: 1234.5 }, N.padrao()), 'Serviços do pedido — R$ 1.234,50\nPedido #5');
});

test('discriminacao: acima de 1000 caracteres resume os ambientes e mantem o total', () => {
    const ambs = []; let soma = 0;
    for (let i = 0; i < 40; i++) { ambs.push(amb('Ambiente com nome comprido numero ' + i, 3, 2.5, 100)); soma += 100; }
    const p = { id: 10, valor: soma, ambientes: ambs };
    const t = D.discriminacao(p, N.padrao());
    assert.ok(t.length <= 1000);
    assert.strictEqual(t, 'Cortinas — 40 ambientes — R$ 4.000,00\nPedido #10');
});

test('montarDps ME-EPP sem retencao: sem pAliq, pTotTribSN, Id de 45 caracteres, valores e dhEmi', () => {
    const r = montar({ numero: 42 });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.strictEqual(r.id, 'DPS' + '4106902' + '2' + '12345678000195' + '00001' + '000000000000042');
    assert.strictEqual(r.id.length, 45);
    assert.ok(r.xml.includes('<infDPS Id="' + r.id + '">'));
    assert.ok(!r.xml.includes('pAliq>'));
    assert.ok(!r.xml.includes('<pAliq'));
    assert.ok(r.xml.includes('<pTotTribSN>6.00</pTotTribSN>'));
    assert.ok(r.xml.includes('<vServ>3450.00</vServ>'));
    assert.ok(r.xml.includes('<dhEmi>2026-12-01T09:58:00-03:00</dhEmi>'));
    assert.ok(r.xml.includes('<dCompet>2026-12-01</dCompet>'));
    assert.ok(r.xml.includes('<tpAmb>2</tpAmb>'));
    assert.ok(r.xml.includes('<regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib>'));
    assert.ok(r.xml.includes('<serie>1</serie><nDPS>42</nDPS>'));
    assert.ok(!r.xml.includes('Signature'));
    assert.ok(!/<[a-z]+:[A-Za-z]/.test(r.xml.replace('<?xml', '')));   // sem prefixo de namespace
    assert.ok(r.xml.startsWith('<?xml version="1.0" encoding="UTF-8"?><DPS xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">'));
});

test('montarDps ordem do xs:sequence', () => {
    const x = montar().xml;
    const ordem = ['<tpAmb>', '<dhEmi>', '<verAplic>', '<serie>', '<nDPS>', '<dCompet>', '<tpEmit>', '<finNFSe>', '<cLocEmi>', '<prest>', '<toma>', '<indDest>', '<serv>', '<valores>'];
    let ult = -1;
    for (const e of ordem) { const i = x.indexOf(e); assert.ok(i > ult, e); ult = i; }
    assert.ok(x.indexOf('<vServPrest>') < x.indexOf('<trib>'));
    assert.ok(x.indexOf('<tribMun>') < x.indexOf('<totTrib>'));
});

test('montarDps ME-EPP com retencao: pAliq presente (2.50) e tpRetISSQN 2', () => {
    const f = FISCAL_ME(); f.iss = { trib_issqn: '1', tp_ret: '2', aliquota: 2.5 };
    const r = montar({}, f);
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>2</tpRetISSQN><pAliq>2.50</pAliq></tribMun>'));
});

test('montarDps MEI: sem regApTribSN, sem pAliq, indTotTrib 0, sem tribFed', () => {
    const r = montar({}, base({ op_simples: '2' }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<regTrib><opSimpNac>2</opSimpNac><regEspTrib>0</regEspTrib></regTrib>'));
    assert.ok(!r.xml.includes('pAliq'));
    assert.ok(!r.xml.includes('regApTribSN'));
    assert.ok(r.xml.includes('<totTrib><indTotTrib>0</indTotTrib></totTrib>'));
    assert.ok(!r.xml.includes('tribFed'));
});

test('montarDps nao optante: pTotTrib fed/est/mun, sem pAliq (convenio ativo); PIS/COFINS e retencoes em valores', () => {
    const f = base({ op_simples: '1', tot_trib: { p_sn: null, fed: 13.45, est: 0, mun: 3 }, ibscbs: OK_IB, servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: NBS, descricao_padrao: '' } });
    f.pis_cofins = { usar: true, cst: '01', aliq_pis: 0.65, aliq_cofins: 3, ret_pis_cofins: '1', ret_ir: 1.5, ret_csll: 1, ret_cp: 11 };
    const r = montar({ pedido: { id: 1, valor: 1000, ambientes: [amb('Sala', 3, 2, 1000)] } }, f);
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<totTrib><pTotTrib><pTotTribFed>13.45</pTotTribFed><pTotTribEst>0.00</pTotTribEst><pTotTribMun>3.00</pTotTribMun></pTotTrib></totTrib>'));
    assert.ok(!r.xml.includes('<pAliq>'));
    assert.ok(r.xml.includes('<tribFed><piscofins><CST>01</CST><vBCPisCofins>1000.00</vBCPisCofins><pAliqPis>0.65</pAliqPis><pAliqCofins>3.00</pAliqCofins><vPis>6.50</vPis><vCofins>30.00</vCofins><tpRetPisCofins>1</tpRetPisCofins></piscofins><vRetCP>110.00</vRetCP><vRetIRRF>15.00</vRetIRRF><vRetCSLL>10.00</vRetCSLL></tribFed>'));
    assert.ok(!r.xml.includes('regApTribSN'));
    assert.ok(r.xml.includes('<tribFed>') && r.xml.indexOf('</tribMun>') < r.xml.indexOf('<tribFed>') && r.xml.indexOf('</tribFed>') < r.xml.indexOf('<totTrib>'));
});

test('montarDps nao optante: PIS/COFINS com arredondamento de 2 casas', () => {
    const f = base({ op_simples: '1', tot_trib: { p_sn: null, fed: 1, est: 1, mun: 1 }, ibscbs: OK_IB, servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: NBS, descricao_padrao: '' } });
    f.pis_cofins = { usar: true, cst: '01', aliq_pis: 0.65, aliq_cofins: 3, ret_pis_cofins: '', ret_ir: null, ret_csll: null, ret_cp: null };
    const r = montar({ pedido: { id: 1, valor: 333.33, ambientes: [amb('Sala', 3, 2, 333.33)] } }, f);
    assert.ok(r.xml.includes('<vPis>2.17</vPis><vCofins>10.00</vCofins>'), r.xml);   // 2,166645 -> 2,17 ; 9,9999 -> 10,00
});

test('montarDps nao optante sem alíquota local: ajuste por municipio so zera o que o regime proibe', () => {
    const f = base({ op_simples: '1', tot_trib: { p_sn: null, fed: 1, est: 1, mun: 1 }, ibscbs: OK_IB, servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: NBS, descricao_padrao: '' }, por_municipio: [{ ibge: '3509502', nome: 'Campinas', c_trib_mun: '007', aliquota: 3, tp_ret: '' }] });
    const r = montar({}, f);
    assert.ok(r.xml.includes('<cTribMun>007</cTribMun>'));
    assert.ok(!r.xml.includes('pAliq'));   // nao optante com convenio ativo: proibida
});

test('montarDps tomador CPF e CNPJ, com complemento e e-mail', () => {
    let r = montar({ tomador: { complemento: 'Apto 5' } });
    assert.ok(r.xml.includes('<toma><CPF>12345678909</CPF><xNome>Maria da Silva</xNome><end><endNac><cMun>3509502</cMun><CEP>13000000</CEP></endNac><xLgr>Rua A</xLgr><nro>10</nro><xCpl>Apto 5</xCpl><xBairro>Centro</xBairro></end><email>maria@x.com</email></toma>'), r.xml);
    r = montar({ tomador: { doc: '11.222.333/0001-81', nome: 'Loja LTDA', email: '' } });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<toma><CNPJ>11222333000181</CNPJ><xNome>Loja LTDA</xNome>'));
    assert.ok(!r.xml.includes('<email>'));
});

test('montarDps local da prestacao: instalacao usa o IBGE do local; empresa usa o da empresa', () => {
    let r = montar({ localIbge: '3550308' });
    assert.ok(r.xml.includes('<cLocPrestacao>3550308</cLocPrestacao>'));
    r = montar({}, Object.assign(FISCAL_ME(), { local_prestacao: 'empresa' }));
    assert.ok(r.xml.includes('<cLocPrestacao>4106902</cLocPrestacao>'));
    r = montar({});
    assert.ok(r.xml.includes('<cLocPrestacao>3509502</cLocPrestacao>'));   // sem localIbge: o do tomador
});

test('montarDps escapa & < > " e nao deixa o nome quebrar o XML', () => {
    const r = montar({ tomador: { nome: 'Silva & "Filhos" <ME>' }, discriminacao: 'Cortina "A" & <B>\nPedido #1' });
    assert.ok(r.xml.includes('<xNome>Silva &amp; &quot;Filhos&quot; &lt;ME&gt;</xNome>'));
    assert.ok(r.xml.includes('<xDescServ>Cortina &quot;A&quot; &amp; &lt;B&gt;\nPedido #1</xDescServ>'));
});

test('montarDps: discriminacao editada vale e passa de 1000 caracteres e recusada', () => {
    const r = montar({ discriminacao: 'x'.repeat(1001) });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(e => /1000 caracteres/.test(e)));
    assert.strictEqual(montar({ discriminacao: 'x'.repeat(1000) }).ok, true);
});

test('montarDps: pendencias bloqueiam (config vazia, tomador sem doc/endereco/IBGE, CNPJ ruim, pedido sem valor)', () => {
    let r = D.montarDps({ pedido: PEDIDO3, cliente: CLIENTE, empresa: EMPRESA, fiscal: N.padrao(), agora: AGORA, tomadorIbge: '3509502' });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(e => /Simples Nacional/.test(e)));
    r = montar({ cliente: { id: 2, nome: 'Sem Doc' }, tomadorIbge: '' });
    assert.strictEqual(r.ok, false);
    ['CPF ou o CNPJ', 'CEP', 'IBGE', 'rua', 'bairro'].forEach(p => assert.ok(r.erros.some(e => e.includes(p)), p));
    r = montar({ empresa: { cnpj: '12.345.678/0001-96' } });
    assert.ok(r.erros.some(e => /CNPJ não é válido/.test(e)));
    r = montar({ pedido: { id: 1, valor: 0, ambientes: [] } });
    assert.ok(r.erros.some(e => /não tem valor/.test(e)));
    r = montar({ tomador: { doc: '111.111.111-11' } });
    assert.ok(r.erros.some(e => /CPF não é válido/.test(e)));
});

test('montarDps: ambiente producao -> tpAmb 1; Id com serie e numero com zeros a esquerda; fuso fixo -03:00 independente da hora UTC', () => {
    const f = FISCAL_ME(); f.ambiente = 'producao'; f.dps = { serie: '7', proximo_numero: 123 };
    const r = montar({ agora: new Date('2026-12-02T02:30:00Z') }, f);   // 23:30 do dia 1 em Brasilia
    assert.ok(r.xml.includes('<tpAmb>1</tpAmb>'));
    assert.ok(r.xml.includes('<dhEmi>2026-12-01T23:28:00-03:00</dhEmi>'));
    assert.ok(r.xml.includes('<dCompet>2026-12-01</dCompet>'));
    assert.ok(r.id.endsWith('00007000000000000123'));
});

test('montarDps: valor com centavos e o IM quando ha', () => {
    const f = FISCAL_ME(); f.inscricao_municipal = '12345';
    const r = montar({ pedido: { id: 1, valor: 1234.5, ambientes: [amb('Sala', 3, 2, 1234.5)] } }, f);
    assert.ok(r.xml.includes('<vServ>1234.50</vServ>'));
    assert.ok(r.xml.includes('<CNPJ>12345678000195</CNPJ><IM>12345</IM><regTrib>'));
});

test('cpfValido / cnpjValido', () => {
    assert.ok(D.cpfValido('12345678909'));
    assert.ok(!D.cpfValido('12345678900'));
    assert.ok(D.cnpjValido('12345678000195'));
    assert.ok(!D.cnpjValido('11111111111111'));
});

test('I1: ajuste do municipio que torna a aliquota obrigatoria (ME-EPP regAp=1, retido) sem aliquota BLOQUEIA, nunca XML sem pAliq', () => {
    const f = FISCAL_ME();
    f.por_municipio = [{ ibge: '3509502', nome: 'Campinas', c_trib_mun: '', aliquota: null, tp_ret: '2' }];
    const r = montar({}, f);
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(e => /Ajuste do município 3509502/.test(e) && /alíquota do ISS/.test(e)), JSON.stringify(r.erros));
    // com aliquota valida no ajuste, sai com pAliq
    f.por_municipio[0].aliquota = 2.5;
    const ok = montar({}, f);
    assert.strictEqual(ok.ok, true, JSON.stringify(ok.erros));
    assert.ok(ok.xml.includes('<tpRetISSQN>2</tpRetISSQN><pAliq>2.50</pAliq>'));
    // aliquota abaixo do minimo de 1,8 apos virar retido
    f.por_municipio[0].aliquota = 1.5;
    const baixo = montar({}, f);
    assert.strictEqual(baixo.ok, false);
    assert.ok(baixo.erros.some(e => /entre 1,8% e 5%/.test(e)));
});

test('centavos: dois ambientes com meio-centavo nao geram "Ajuste do pedido" de 1 centavo e a soma bate', () => {
    const p = { id: 3, valor: 20.01, ambientes: [amb('A', 1, 1, 10.005), amb('B', 1, 1, 10.005)] };
    const t = D.discriminacao(p, N.padrao());
    assert.ok(!/Ajuste/.test(t), t);
    const valores = [...t.matchAll(/R\$ ([\d.]+),(\d\d)/g)].map(m => Number(m[1].replace('.', '')) * 100 + Number(m[2]));
    assert.strictEqual(valores.reduce((a, b) => a + b, 0), 2001);
    // diferenca de 2 centavos ou mais continua aparecendo
    assert.ok(D.discriminacao({ id: 4, valor: 20.03, ambientes: [amb('A', 1, 1, 10), amb('B', 1, 1, 10)] }, N.padrao()).includes('Ajuste do pedido — R$ 0,03'));
});

test('pedido legado de ambiente unico (sem ambientes) mostra a linha do ambiente', () => {
    const p = { id: 6, valor: 1500, maoObra: 300, amb: 'Sala', tecidoId: 5, largura: 3, altura: 2.5, total_material: 1200 };
    assert.strictEqual(D.discriminacao(p, N.padrao()), ['Cortina Sala — 3,00 m × 2,50 m — R$ 1.200,00', 'Instalação — R$ 300,00', 'Pedido #6'].join('\n'));
});

test('limites do XSD: nome, rua, numero, complemento, bairro e IM; quebras de linha viram espaco', () => {
    const r = montar({ tomador: { nome: 'n'.repeat(301), rua: 'r'.repeat(256), numero: '1'.repeat(61), complemento: 'c'.repeat(157), bairro: 'b'.repeat(61) } });
    assert.strictEqual(r.ok, false);
    ['o nome', 'a rua', 'o número', 'o complemento', 'o bairro'].forEach(x => assert.ok(r.erros.some(e => e.includes(x)), x));
    const f = FISCAL_ME(); f.inscricao_municipal = '1'.repeat(16);
    assert.ok(montar({}, f).erros.some(e => /Inscrição municipal/.test(e)));
    const ok = montar({ tomador: { rua: 'Rua A\nfundos' } });
    assert.ok(ok.xml.includes('<xLgr>Rua A fundos</xLgr>'));
});

test('PIS/COFINS em centavos inteiros: meio-centavo arredonda para cima', () => {
    const f = base({ op_simples: '1', tot_trib: { p_sn: null, fed: 1, est: 1, mun: 1 }, ibscbs: OK_IB, servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: NBS, descricao_padrao: '' } });
    f.pis_cofins = { usar: true, cst: '01', aliq_pis: 0.65, aliq_cofins: 3, ret_pis_cofins: '', ret_ir: null, ret_csll: null, ret_cp: null };
    const r = montar({ pedido: { id: 1, valor: 3450, ambientes: [amb('Sala', 3, 2, 3450)] } }, f);
    assert.ok(r.xml.includes('<vPis>22.43</vPis><vCofins>103.50</vCofins>'), r.xml);   // 22,425 -> 22,43
});

// ---- persiana no pedido ----
const persAmb = (nome, modelo, l, a, qtd, total) => ({ produto_tipo: 'persiana', amb: nome, largura: l, altura: a, tecidos: [], total_material: total,
    persiana: { persianaId: 5, nome: 'Rolô Blackout', modelo, largura: l, altura: a, quantidade: qtd, total } });

test('discriminacao: ambiente de persiana usa a linha propria e nao diz Cortina', () => {
    const p = { id: 9, valor: 480, ambientes: [persAmb('Quarto', 'Rolô', 1.2, 1.5, 2, 480)] };
    const t = D.discriminacao(p, N.padrao());
    assert.strictEqual(t, ['Persiana Rolô Quarto — 1,20 m × 1,50 m — 2 un — R$ 480,00', 'Pedido #9'].join('\n'));
    assert.ok(!/Cortina/.test(t));
});

test('discriminacao: cortina + persiana misturadas somam o total do pedido (vServ)', () => {
    const p = { id: 10, valor: 1980, ambientes: [amb('Sala', 3, 2.5, 1500), persAmb('Quarto', 'Romana', 1, 1, 1, 480)] };
    const t = D.discriminacao(p, N.padrao());
    assert.strictEqual(t, ['Cortina Sala — 3,00 m × 2,50 m — R$ 1.500,00', 'Persiana Romana Quarto — 1,00 m × 1,00 m — 1 un — R$ 480,00', 'Pedido #10'].join('\n'));
    const dps = montar({ pedido: p });
    assert.strictEqual(dps.ok, true);
    assert.ok(/<vServ>1980\.00<\/vServ>/.test(dps.xml));
});

test('discriminacao: texto muito longo resume como Ambientes quando mistura cortina e persiana', () => {
    const muitos = [];
    for (let i = 0; i < 80; i++) muitos.push(i % 2 ? persAmb('Ambiente numero ' + i, 'Horizontal', 1, 1, 1, 100) : amb('Ambiente numero ' + i, 1, 1, 100));
    const t = D.discriminacao({ id: 11, valor: 8000, ambientes: muitos }, N.padrao());
    assert.ok(t.includes('Ambientes — 80 ambientes — R$ 8.000,00'));
});

test('montarDps: valor (centavos) substitui o total do pedido em vServ; sem valor e o total do pedido', () => {
    assert.ok(montar({ valor: 54000 }).xml.includes('<vServ>540.00</vServ>'));
    assert.ok(montar().xml.includes('<vServ>3450.00</vServ>'));
    assert.ok(montar({ valor: undefined }).xml.includes('<vServ>3450.00</vServ>'));
    const r = montar({ valor: 0 });
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes('O pedido não tem valor para emitir a nota.'));
});

// ---- CNPJ alfanumerico ----
const sha = x => require('node:crypto').createHash('sha256').update(x).digest('hex');
const CLI_CNPJ = Object.assign({}, CLIENTE, { cpf: '11.222.333/0001-81' });

test('regressao: XML da DPS com prestador CNPJ numerico e tomador CPF / CNPJ numerico e o do leiaute 1.02 (sha256 fixado)', () => {
    assert.strictEqual(sha(montar({ numero: 42 }).xml), '54932ed87ce16775febefc0b1c347af6bb321fbc7a3c8aee013bfa35a96921b1');
    assert.strictEqual(sha(montar({ numero: 42, cliente: CLI_CNPJ }).xml), '5edc67cf9b537cca403b5c9ce0597855848f82ef8f3a8d0edd161701be2f0a68');
});

test('montarDps: prestador e tomador com CNPJ alfanumerico saem em <prest>/<toma> e o Id da DPS leva as letras', () => {
    const emp = { razao_social: 'ALFA LTDA', cnpj: '12.abc.345/01de-35' };
    const r = montar({ numero: 42, empresa: emp, cliente: Object.assign({}, CLIENTE, { cpf: '' }), tomador: { doc: '22.ab1.c23/00zx-' + '00' } });
    assert.strictEqual(r.ok, false);   // CNPJ do tomador com DV errado e recusado, nunca apagado em silencio
    assert.ok(r.erros.some(e => /Tomador: o CNPJ/.test(e)));
    const ok = montar({ numero: 42, empresa: emp, cliente: Object.assign({}, CLIENTE, { cpf: '' }), tomador: { doc: '12abc34501de35' } });
    assert.strictEqual(ok.ok, true, JSON.stringify(ok.erros));
    assert.ok(ok.xml.includes('<prest><CNPJ>12ABC34501DE35</CNPJ>'));
    assert.ok(ok.xml.includes('<toma><CNPJ>12ABC34501DE35</CNPJ>'));
    assert.strictEqual(ok.id, 'DPS4106902' + '2' + '12ABC34501DE35' + '00001' + '000000000000042');
    assert.strictEqual(ok.id.length, 45);
});

test('montarDps: CNPJ alfa do prestador com DV errado ou tamanho errado e recusado; tipoInsc 2 so para CNPJ', () => {
    const ruim = montar({ numero: 1, empresa: { cnpj: '12ABC34501DE36' } });
    assert.ok(ruim.erros.some(e => /Empresa: o CNPJ não é válido/.test(e)));
    const curto = montar({ numero: 1, empresa: { cnpj: '12ABC34501D' } });
    assert.ok(curto.erros.some(e => /Empresa: o CNPJ não é válido/.test(e)));
    const cpf = montar({ numero: 1, empresa: { cnpj: '123.456.789-09' } });
    assert.ok(!cpf.erros || !cpf.erros.some(e => /Empresa/.test(e)));
    assert.match(cpf.id, /^DPS41069021/);
});

test('cnpjValido da NFS-e usa a regra oficial (alfa e numerico)', () => {
    assert.ok(D.cnpjValido('12ABC34501DE35'));
    assert.ok(!D.cnpjValido('12ABC34501DE36'));
    assert.ok(D.cnpjValido('12345678000195'));
});

// ---- IBS/CBS e leiaute 1.02 ----
test('montarDps 1.02: finNFSe 0 depois do tpEmit e indDest 0 depois do toma', () => {
    const x = montar().xml;
    assert.ok(x.includes('<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>4106902</cLocEmi>'));
    assert.ok(x.includes('</toma><indDest>0</indDest><serv>'));
});
test('montarDps Simples sem configuração: sem IBSCBS', () => assert.ok(!montar().xml.includes('<IBSCBS>')));
test('montarDps Regime Normal configurado: IBSCBS logo depois de valores', () => {
    const r = montar({}, RN(OK_IB));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('</valores><IBSCBS><cIndOp>020201</cIndOp><valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib></trib></valores></IBSCBS></infDPS></DPS>'));
    assert.deepStrictEqual(r.ibscbs, { vai: true, obrigatorio: true, grupo: { cst: '000', cClassTrib: '000001', cIndOp: '020201' } });
});
test('montarDps CST 400 sem cIndOp: IBSCBS sem cIndOp', () => {
    const r = montar({}, RN({ cst: '400', c_class_trib: '400001', c_ind_op: '' }));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('</valores><IBSCBS><valores><trib><CST>400</CST><cClassTrib>400001</cClassTrib></trib></valores></IBSCBS>'));
});
test('montarDps Regime Normal sem configuração em 2026-12-01 bloqueia (E0855)', () => {
    const r = montar({}, RN({}));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes(MSG_E0855));
});
test('montarDps Regime Normal em 2026-09-30 (23:30 em Brasília) sem configuração segue sem grupo', () => {
    const r = montar({ agora: new Date('2026-10-01T02:30:00Z') }, RN({}));
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<dCompet>2026-09-30</dCompet>'));
    assert.ok(!r.xml.includes('<IBSCBS>'));
});
test('montarDps Regime Normal à 00:10 de 2026-10-01 em Brasília passa a exigir', () => {
    const r = montar({ agora: new Date('2026-10-01T03:12:00Z') }, RN({}));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.includes(MSG_E0855));
});
test('montarDps Simples em 2027-01-01: vai, com aviso dos campos do Simples', () => {
    const f = FISCAL_ME(); f.ibscbs = OK_IB; f.servico.c_nbs = NBS;
    const r = montar({ agora: new Date('2027-01-01T13:00:00Z') }, f);
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    assert.ok(r.xml.includes('<IBSCBS>'));
    assert.ok(r.avisos.some(a => /NT 009, item 2\.4/.test(a)));
});
test('montarDps sem NBS e com grupo: E0322 bloqueia', () => {
    const r = montar({}, RN(OK_IB, { servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: '' } }));
    assert.strictEqual(r.ok, false);
    assert.ok(r.erros.some(e => e.includes('E0322')));
});
test('DPS 1.02 gerada passa no XSD oficial (MEI, ME/EPP, Normal sem grupo em 2026-09, Normal com grupo)', async () => {
    const mei = montar({}, base({ op_simples: '2' }));
    const me = montar();
    const sem = montar({ agora: new Date('2026-09-15T13:00:00Z') }, RN({}));
    const com = montar({}, RN(OK_IB));
    for (const r of [mei, me, sem, com]) { assert.strictEqual(r.ok, true, JSON.stringify(r.erros)); await noXsdDps(r.xml); }
    await noXsdDps(dpsDe(7, { tpAmb: '1', cnpj: '11222333000181' }));
    await noXsdDps(dpsDe(8, { ibscbs: OK_IB }));
});

test('DPS 1.02: variantes de tributos, retenção, local e município passam no XSD', async () => {
    const pc = { usar: true, cst: '01', aliq_pis: 0.65, aliq_cofins: 3, ret_pis_cofins: '1', ret_ir: 1.5, ret_csll: 1, ret_cp: 11 };
    const rn = ib => RN(ib, { pis_cofins: pc, iss: { trib_issqn: '1', tp_ret: '2', aliquota: 2.5 } });
    const me = Object.assign(FISCAL_ME(), { iss: { trib_issqn: '1', tp_ret: '2', aliquota: 2.5 } });
    const meEmpresa = Object.assign(FISCAL_ME(), { local_prestacao: 'empresa' });
    const meMun = Object.assign(FISCAL_ME(), { por_municipio: [{ ibge: '3509502', nome: 'Campinas', c_trib_mun: '007', aliquota: 2.5, tp_ret: '2' }] });
    const casos = [
        montar({}, rn(OK_IB)), montar({ agora: new Date('2026-09-15T13:00:00Z') }, rn({})),
        montar({}, me), montar({}, meEmpresa), montar({ localIbge: '3509502' }, FISCAL_ME()), montar({}, meMun),
        montar({ numero: 42, cliente: CLI_CNPJ })
    ];
    for (const r of casos) { assert.strictEqual(r.ok, true, JSON.stringify(r.erros)); await noXsdDps(r.xml); }
});


// ---------- substituicao (grupo subst) ----------
const CH = '410690221' + '12345678000195' + '0000000000000000042612' + '00001';
const ent = () => ({ pedido: PEDIDO3, cliente: CLIENTE, empresa: EMPRESA, fiscal: FISCAL_ME(), agora: AGORA, tomadorIbge: '3509502' });
test('montarDps com substituição: grupo subst entre cLocEmi e prest, na ordem chSubstda, cMotivo, xMotivo', () => {
    const r = D.montarDps(Object.assign(ent(), { substituicao: { chave: CH, cMotivo: '05', xMotivo: 'Rejeitada pelo tomador, valor corrigido' } }));
    assert.strictEqual(r.ok, true);
    assert.ok(r.xml.includes('<cLocEmi>4106902</cLocEmi><subst><chSubstda>' + CH + '</chSubstda><cMotivo>05</cMotivo><xMotivo>Rejeitada pelo tomador, valor corrigido</xMotivo></subst><prest>'));
    assert.deepStrictEqual(r.substitui, { chave: CH, cMotivo: '05', xMotivo: 'Rejeitada pelo tomador, valor corrigido' });
});
test('montarDps sem substituição: XML idêntico ao de antes e sem r.substitui', () => {
    const r = D.montarDps(ent()); assert.ok(!r.xml.includes('<subst>')); assert.strictEqual(r.substitui, undefined);
});
test('montarDps com substituição: motivo não é presumido; 99 exige xMotivo (E0078); xMotivo de 15 a 255; chave inválida', () => {
    const e = s => D.montarDps(Object.assign(ent(), { substituicao: s })).erros;
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '', xMotivo: '' }), ['Substituição: escolha o motivo.']);
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '07', xMotivo: '' }), ['Substituição: escolha o motivo.']);
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '99', xMotivo: '' }), ['Substituição: com o motivo "Outros" a justificativa é obrigatória (15 a 255 caracteres).']);
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '01', xMotivo: 'curto' }), ['Substituição: a justificativa deve ter de 15 a 255 caracteres.']);
    assert.deepStrictEqual(e({ chave: '1', cMotivo: '01', xMotivo: '' }), ['Substituição: a chave da NFS-e a substituir é inválida.']);
    assert.strictEqual(D.montarDps(Object.assign(ent(), { substituicao: { chave: CH, cMotivo: '01', xMotivo: '' } })).ok, true);   // 01 a 05 sem xMotivo
});
test('montarDps com substituição: caracteres fora de Latin-1 na justificativa são recusados (mesma regra do XSD); quebras viram espaço', () => {
    const e = s => D.montarDps(Object.assign(ent(), { substituicao: s }));
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '99', xMotivo: 'Valor – prazo corrigidos ok' }).erros, ['Substituição: troque os caracteres especiais (ex.: travessão “–”, aspas curvas, emojis) por caracteres comuns.']);
    const r = e({ chave: CH, cMotivo: '99', xMotivo: 'Valor e prazo\ncorrigidos ação' });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.substitui.xMotivo, 'Valor e prazo corrigidos ação');
});
test('montarDps com substituição: caracteres especiais são checados antes do tamanho; chave minúscula aceita; mais de 255 recusado', () => {
    const e = s => D.montarDps(Object.assign(ent(), { substituicao: s }));
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '99', xMotivo: 'a – b' }).erros, ['Substituição: troque os caracteres especiais (ex.: travessão “–”, aspas curvas, emojis) por caracteres comuns.']);
    assert.strictEqual(e({ chave: CH.toLowerCase(), cMotivo: '01', xMotivo: '' }).ok, true);
    assert.deepStrictEqual(e({ chave: CH, cMotivo: '99', xMotivo: 'x'.repeat(256) }).erros, ['Substituição: a justificativa deve ter de 15 a 255 caracteres.']);
    assert.strictEqual(e({ chave: CH, cMotivo: '99', xMotivo: 'x'.repeat(255) }).ok, true);
});
test('MOTIVOS_SUBSTITUICAO: os 6 códigos oficiais com o texto da tabela', () => {
    assert.deepStrictEqual(D.MOTIVOS_SUBSTITUICAO.map(m => m.cod), ['01', '02', '03', '04', '05', '99']);
    assert.strictEqual(D.MOTIVOS_SUBSTITUICAO[0].texto, 'Desenquadramento de NFS-e do Simples Nacional');
    assert.strictEqual(D.MOTIVOS_SUBSTITUICAO[4].texto, 'Rejeição de NFS-e pelo tomador ou pelo intermediário se responsável pelo recolhimento do tributo');
});
