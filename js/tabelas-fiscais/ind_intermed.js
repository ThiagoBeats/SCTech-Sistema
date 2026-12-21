// GERADO por tools/tabelas-fiscais/gerar-xsd.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['ind_intermed'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"Intermediador da transação","fonte":"Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=","ato_ou_versao":"Pacote PL_010i v1.02 (NT 2025.002 v1.60 + NT 2026.011 v1.00, publicado em 07/12/2026)","vigente_em":"","nome":"ind_intermed","gerado_em":"2026-12-21","total":2},"itens":[
{"codigo":"0","descricao":"Operação sem intermediador (em site ou plataforma própria)"},
{"codigo":"1","descricao":"Operação em site ou plataforma de terceiros (intermediadores/marketplace)"}
]});
