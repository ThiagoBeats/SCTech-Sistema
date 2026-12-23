'use strict';
// Ajuda dos testes: valida XML da DPS no XSD oficial 1.02 e monta DPS de teste com o montarDps real.
// Os valores de IBS/CBS aqui sao valores de teste, nao recomendacao fiscal.
const assert = require('node:assert');
const D = require('../js/nfse-dps-core.js');
const N = require('../js/nfse-config-core.js');
const { validar } = require('../servidor/nfe-xsd');

const AGORA = new Date('2026-12-01T13:00:00Z');   // 10:00 em Brasilia
const EMPRESA = { razao_social: 'EMPRESA TESTE LTDA', cnpj: '12.345.678/0001-95' };
const CLIENTE = { id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' };
const amb = (nome, l, a, v) => ({ amb: nome, largura: l, altura: a, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDO3 = { id: 26401, clienteId: 1, valor: 3450, ambientes: [amb('Sala', 3.2, 2.6, 1500), amb('Quarto', 2.5, 2.5, 1200), amb('Cozinha', 1.8, 1.4, 750)] };

async function noXsdDps(xml) {
    const r = await validar(xml, 'dps102');
    assert.deepStrictEqual(r.erros, []);
    assert.strictEqual(r.ok, true);
}

// DPS de ME/EPP (Simples) montada por montarDps; `ibscbs` opcional entra na configuracao fiscal.
function dpsDe(n, opc) {
    const o = opc || {};
    const cnpj = o.cnpj || '12345678000195';
    const fiscal = Object.assign(N.padrao(), { municipio_ibge: '4106902', uf: 'PR', cep: '80020310', op_simples: '3', reg_ap_trib_sn: '1',
        tot_trib: { p_sn: 6, fed: null, est: null, mun: null }, servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: o.ibscbs ? '101065000' : '', descricao_padrao: '' } });
    if (o.tpAmb === '1') fiscal.ambiente = 'producao';
    if (o.ibscbs) fiscal.ibscbs = o.ibscbs;
    const r = D.montarDps({ pedido: PEDIDO3, cliente: CLIENTE, empresa: EMPRESA, fiscal, numero: n, agora: AGORA, tomadorIbge: '3509502', substituicao: o.substituicao });
    assert.strictEqual(r.ok, true, JSON.stringify(r.erros));
    if (cnpj === '12345678000195') return r.xml;
    return r.xml.replace('<CNPJ>12345678000195</CNPJ><regTrib>', '<CNPJ>' + cnpj + '</CNPJ><regTrib>').replace(r.id, r.id.replace('12345678000195', cnpj));
}

module.exports = { noXsdDps, dpsDe };
