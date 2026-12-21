// GERADO por tools/tabelas-fiscais/gerar-xsd.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['origem'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"Origem da mercadoria","fonte":"Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=","ato_ou_versao":"Pacote PL_010i v1.02 (NT 2025.002 v1.60 + NT 2026.011 v1.00, publicado em 07/12/2026)","vigente_em":"","nome":"origem","gerado_em":"2026-12-21","total":9},"itens":[
{"codigo":"0","descricao":"Nacional exceto as indicadas nos códigos 3, 4, 5 e 8"},
{"codigo":"1","descricao":"Estrangeira - Importação direta"},
{"codigo":"2","descricao":"Estrangeira - Adquirida no mercado interno"},
{"codigo":"3","descricao":"Nacional, conteudo superior 40% e inferior ou igual a 70%"},
{"codigo":"4","descricao":"Nacional, processos produtivos básicos"},
{"codigo":"5","descricao":"Nacional, conteudo inferior 40%"},
{"codigo":"6","descricao":"Estrangeira - Importação direta, com similar nacional, lista CAMEX"},
{"codigo":"7","descricao":"Estrangeira - mercado interno, sem simular,lista CAMEX"},
{"codigo":"8","descricao":"Nacional, Conteúdo de Importação superior a 70%"}
]});
