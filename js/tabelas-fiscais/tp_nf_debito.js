// GERADO por tools/tabelas-fiscais/gerar-xsd.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['tp_nf_debito'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"Tipo da nota de débito","fonte":"Esquema oficial da NF-e (pacote do leiaute em servidor/schemas/nfe)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=BMPFMBoln3w=","ato_ou_versao":"Pacote PL_010i v1.02 (NT 2025.002 v1.60 + NT 2026.011 v1.00, publicado em 07/12/2026)","vigente_em":"","nome":"tp_nf_debito","gerado_em":"2026-12-22","total":9},"itens":[
{"codigo":"01","descricao":"Transferência de créditos para Cooperativas"},
{"codigo":"02","descricao":"Anulação de Crédito por Saídas Imunes/Isentas"},
{"codigo":"03","descricao":"Débitos de notas fiscais não processadas na apuração"},
{"codigo":"04","descricao":"Multa e juros"},
{"codigo":"05","descricao":"Transferência de crédito na sucessão"},
{"codigo":"06","descricao":"Pagamento antecipado"},
{"codigo":"07","descricao":"Perda em estoque (Perecimento, Perda, Furto, Roubo)"},
{"codigo":"08","descricao":"Desenquadramento do SN"},
{"codigo":"09","descricao":"Retorno por recusa parcial na entrega (emitida pelo Destinatário)"}
]});
