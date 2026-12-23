// GERADO por tools/tabelas-fiscais/gerar-xsd.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['ind_op_cn'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"Tipo de operação da contranota de produtor rural","fonte":"Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=","ato_ou_versao":"Pacote PL_010i v1.02 (NT 2025.002 v1.60 + NT 2026.011 v1.00, publicado em 07/12/2026)","vigente_em":"","nome":"ind_op_cn","gerado_em":"2026-12-22","total":5},"itens":[
{"codigo":"1","descricao":"Contranota de fixação: quando a quantidade e/ou o valor definitivos da operação só são apurados depois do recebimento da mercadoria (ex.: preço a fixar, pesagem ou classificação no destino). Informa as quantidades e os valores totais efetivos da operação, que podem ser diferentes dos que constam na nota do produtor rural referenciada"},
{"codigo":"2","descricao":"Contranota simples: quando as quantidades e os valores da operação são os mesmos que constam na nota do produtor rural referenciada, sem ajuste"},
{"codigo":"3","descricao":"NF-e de Entrada de complementação: quando as quantidades e valores são complementares, referenciando a nota do produtor rural complementada"},
{"codigo":"4","descricao":"NF-e de Entrada, sem emissão de nota pelo produtor rural"},
{"codigo":"5","descricao":"NF-e de Entrada, com emissão de nota posterior pelo produtor rural referenciando a NF-e de Entrada"}
]});
