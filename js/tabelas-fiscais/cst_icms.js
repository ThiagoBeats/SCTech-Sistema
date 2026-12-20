// GERADO por tools/tabelas-fiscais/gerar-xsd.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['cst_icms'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"CST ICMS","fonte":"Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=","ato_ou_versao":"Pacote PL_010i v1.02 (NT 2025.002 v1.60 + NT 2026.011 v1.00, publicado em 07/12/2026)","vigente_em":"","nome":"cst_icms","gerado_em":"2026-12-20","total":15},"itens":[
{"codigo":"00","descricao":"Tributada integralmente","grupos":["ICMS00"]},
{"codigo":"02","descricao":"Tributação monofásica própria sobre combustíveis","grupos":["ICMS02"]},
{"codigo":"10","descricao":"Tributada e com cobrança do ICMS por substituição tributária","grupos":["ICMS10","ICMSPart"]},
{"codigo":"15","descricao":"Tributação monofásica própria e com responsabilidade pela retenção sobre combustíveis","grupos":["ICMS15"]},
{"codigo":"20","descricao":"Com redução de base de cálculo","grupos":["ICMS20","ICMSPart"]},
{"codigo":"30","descricao":"Isenta ou não tributada e com cobrança do ICMS por substituição tributária","grupos":["ICMS30"]},
{"codigo":"40","descricao":"Isenta","grupos":["ICMS40"]},
{"codigo":"41","descricao":"Não tributada","grupos":["ICMS40","ICMSST"]},
{"codigo":"50","descricao":"Suspensão","grupos":["ICMS40"]},
{"codigo":"51","descricao":"Tributação com Diferimento","grupos":["ICMS51"]},
{"codigo":"53","descricao":"Tributação monofásica sobre combustíveis com recolhimento diferido","grupos":["ICMS53"]},
{"codigo":"60","descricao":"ICMS cobrado anteriormente por substituição tributária","grupos":["ICMS60","ICMSST"]},
{"codigo":"61","descricao":"Tributação monofásica sobre combustíveis cobrada anteriormente","grupos":["ICMS61"]},
{"codigo":"70","descricao":"Com redução de base de cálculo e cobrança do ICMS por substituição tributária","grupos":["ICMS70"]},
{"codigo":"90","descricao":"Outras","grupos":["ICMS90","ICMSPart"]}
]});
