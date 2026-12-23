// GERADO por tools/tabelas-fiscais/gerar-xsd.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['tp_integra'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"Tipo de integração do pagamento com o cartão","fonte":"Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=","ato_ou_versao":"Pacote PL_010i v1.02 (NT 2025.002 v1.60 + NT 2026.011 v1.00, publicado em 07/12/2026)","vigente_em":"","nome":"tp_integra","gerado_em":"2026-12-22","total":2},"itens":[
{"codigo":"1","descricao":"Pagamento integrado com o sistema de automação da empresa (Ex.: equipamento TEF, Comércio Eletrônico, POS Integrado)"},
{"codigo":"2","descricao":"Pagamento não integrado com o sistema de automação da empresa (Ex.: equipamento POS Simples)"}
]});
