// GERADO por tools/tabelas-fiscais/gerar-tpag.js — nao editar a mao
(function (raiz, dados) {
    if (typeof module === 'object' && module.exports) module.exports = dados;
    else { raiz.TabelasFiscais = raiz.TabelasFiscais || {}; raiz.TabelasFiscais['tpag'] = dados; }
})(typeof self !== 'undefined' ? self : this, {"meta":{"titulo":"Meio de pagamento","fonte":"Portal Nacional da NF-e - Tabela de Meios de pagamento, publicada em 2026-03-06 (fontes/tpag-2026-03-06.xlsx)","url":"https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=/NJarYc9nus=","ato_ou_versao":"Tabela de Meios de pagamento (publicada em 2026-03-06)","vigente_em":"","nome":"tpag","gerado_em":"2026-12-20","total":23},"itens":[
{"codigo":"01","descricao":"Dinheiro","inicio":"2020-01-01"},
{"codigo":"02","descricao":"Cheque","inicio":"2020-01-01"},
{"codigo":"03","descricao":"Cartão de Crédito","inicio":"2020-01-01"},
{"codigo":"04","descricao":"Cartão de Débito","inicio":"2020-01-01"},
{"codigo":"05","descricao":"Cartão da Loja (Private Label), Crediário Digital, Outros Crediários","inicio":"2024-07-01","observacao":"Cartão da loja (na forma de crediário), Crediário Digital, Crediário com ou sem Carnê etc. Não usar para o cartão de loja \"bandeirado\"."},
{"codigo":"10","descricao":"Vale Alimentação","inicio":"2020-01-01"},
{"codigo":"11","descricao":"Vale Refeição","inicio":"2020-01-01"},
{"codigo":"12","descricao":"Vale Presente","inicio":"2020-01-01"},
{"codigo":"13","descricao":"Vale Combustível","inicio":"2020-01-01"},
{"codigo":"14","descricao":"Duplicata Mercantil","inicio":"2020-01-01","observacao":"Duplicata Mercantil é um título de crédito vinculado a uma operação de venda ou prestação de serviços, disciplinado pela Lei nº 5.474/68."},
{"codigo":"15","descricao":"Boleto Bancário","inicio":"2020-01-01"},
{"codigo":"16","descricao":"Depósito Bancário","inicio":"2020-01-01"},
{"codigo":"17","descricao":"Pagamento Instantâneo (PIX) - Dinâmico","inicio":"2024-07-01","observacao":"PIX realizado com a geração do Qr-Code de forma dinâmica ou URL dinâmica. As UF podem exigir que o código de transação do pagamento desse tipo de PIX seja informado na NF-e/NFC-e."},
{"codigo":"18","descricao":"TED (Transferência Eletrônica Disponível)","inicio":"2020-01-01","observacao":"Transferência entre contas de diferentes bancos."},
{"codigo":"19","descricao":"Programa de fidelidade, Cashback, Crédito Virtual","inicio":"2020-01-01"},
{"codigo":"20","descricao":"Pagamento Instantâneo (PIX) - Estático","inicio":"2024-07-01","observacao":"Pix realizado com QR code estático, ou chave Pix, ou informações de agência e conta."},
{"codigo":"21","descricao":"Crédito em Loja","inicio":"2024-07-01","observacao":"Crédito em loja decorrente de valor pago anteriormente, de devolução de mercadoria etc."},
{"codigo":"22","descricao":"Pagamento Eletrônico não Informado - falha de hardware do sistema emissor","inicio":"2024-07-01","observacao":"Usado para informar que o pagamento por meio eletrônico não foi integrado por falha no hardware do sistema emissor de documento fiscal eletrônico, exclusivamente quando, por tal falha, não for possível a emissão offline. É uma informação útil para as empresas que utilizam sistemas integrados, sobretudo para aquelas que são obrigadas à integração do pagamento eletrônico com o documento fiscal pela sua UF."},
{"codigo":"23","descricao":"Pagamento Instantâneo (PIX) - Automático","inicio":"2026-05-04","observacao":"Pagamentos recorrentes configurados para serem debitados automaticamente via Pix, a partir de autorização do pagador."},
{"codigo":"24","descricao":"TEF - \"Book Transfer\"","inicio":"2026-05-04","observacao":"Transferência entre contas do mesmo banco."},
{"codigo":"90","descricao":"Sem Pagamento","inicio":"2020-01-01"},
{"codigo":"91","descricao":"Pagamento Posterior","inicio":"2025-11-03","observacao":"Usado para informar quando o pagamento for ocorrer em momento posterior à emissão do documento fiscal ou fato gerador do imposto. Especialmente nos casos em que a integração e vinculação dos meios de pagamentos ao documento fiscal seja obrigatória, via emissão de novo documento fiscal ou evento. Aplicabilidade: Pagamento Integral ou Parcial Posterior"},
{"codigo":"99","descricao":"Outros","inicio":"2020-01-01","observacao":"Quando o pagamento não estiver no rol desta tabela, o contribuinte deverá preencher o tipo de pagamento com \"Outros\" e informar, em campo específico da Nota Fiscal, a descrição adequada do meio de pagamento utilizado na operação ou prestação."}
]});
