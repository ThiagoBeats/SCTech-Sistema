// GERADO por tools/tabelas-fiscais/gerar-xsd.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['cst_ipi'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"CST IPI","fonte":"Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=","ato_ou_versao":"Pacote PL_010i v1.02 (NT 2025.002 v1.60 + NT 2026.011 v1.00, publicado em 07/12/2026)","vigente_em":"","nome":"cst_ipi","gerado_em":"2026-12-20","total":14},"itens":[
{"codigo":"00","descricao":"Entrada com recuperação de crédito"},
{"codigo":"01","descricao":"Entrada tributada com alíquota zero"},
{"codigo":"02","descricao":"Entrada isenta"},
{"codigo":"03","descricao":"Entrada não-tributada"},
{"codigo":"04","descricao":"Entrada imune"},
{"codigo":"05","descricao":"Entrada com suspensão"},
{"codigo":"49","descricao":"Outras entradas"},
{"codigo":"50","descricao":"Saída tributada"},
{"codigo":"51","descricao":"Saída tributada com alíquota zero"},
{"codigo":"52","descricao":"Saída isenta"},
{"codigo":"53","descricao":"Saída não-tributada"},
{"codigo":"54","descricao":"Saída imune"},
{"codigo":"55","descricao":"Saída com suspensão"},
{"codigo":"99","descricao":"Outras saídas"}
]});
