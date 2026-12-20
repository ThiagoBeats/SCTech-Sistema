// GERADO por tools/tabelas-fiscais/gerar-xsd.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['ind_pres'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"Indicador de presença","fonte":"Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=","ato_ou_versao":"Pacote PL_010i v1.02 (NT 2025.002 v1.60 + NT 2026.011 v1.00, publicado em 07/12/2026)","vigente_em":"","nome":"ind_pres","gerado_em":"2026-12-20","total":7},"itens":[
{"codigo":"0","descricao":"Não se aplica (ex.: Nota Fiscal complementar ou de ajuste)"},
{"codigo":"1","descricao":"Operação presencial"},
{"codigo":"2","descricao":"Operação não presencial, internet"},
{"codigo":"3","descricao":"Operação não presencial, teleatendimento"},
{"codigo":"4","descricao":"Operação não presencial com NFC-e e NFe com DANFE Simplificado Tipo 2 (com entrega)"},
{"codigo":"5","descricao":"Operação presencial, fora do estabelecimento"},
{"codigo":"9","descricao":"Operação não presencial, outros"}
]});
