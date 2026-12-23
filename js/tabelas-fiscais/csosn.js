// GERADO por tools/tabelas-fiscais/gerar-xsd.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['csosn'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"CSOSN","fonte":"Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=","ato_ou_versao":"Pacote PL_010i v1.02 (NT 2025.002 v1.60 + NT 2026.011 v1.00, publicado em 07/12/2026)","vigente_em":"","nome":"csosn","gerado_em":"2026-12-22","total":10},"itens":[
{"codigo":"101","descricao":"Tributada pelo Simples Nacional com permissão de crédito. (v.2.0)","grupos":["ICMSSN101"]},
{"codigo":"102","descricao":"Tributada pelo Simples Nacional sem permissão de crédito","grupos":["ICMSSN102"]},
{"codigo":"103","descricao":"Isenção do ICMS no Simples Nacional para faixa de receita bruta","grupos":["ICMSSN102"]},
{"codigo":"201","descricao":"Tributada pelo Simples Nacional com permissão de crédito e com cobrança do ICMS por Substituição Tributária (v.2.0)","grupos":["ICMSSN201"]},
{"codigo":"202","descricao":"Tributada pelo Simples Nacional sem permissão de crédito e com cobrança do ICMS por Substituição Tributária","grupos":["ICMSSN202"]},
{"codigo":"203","descricao":"Isenção do ICMS nos Simples Nacional para faixa de receita bruta e com cobrança do ICMS por Substituição Tributária (v.2.0)","grupos":["ICMSSN202"]},
{"codigo":"300","descricao":"Imune","grupos":["ICMSSN102"]},
{"codigo":"400","descricao":"Não tributda pelo Simples Nacional (v.2.0) (v.2.0)","grupos":["ICMSSN102"]},
{"codigo":"500","descricao":"ICMS cobrado anterirmente por substituição tributária (substituído) ou por antecipação","grupos":["ICMSSN500"]},
{"codigo":"900","descricao":"Outros(v2.0)","grupos":["ICMSSN900"]}
]});
