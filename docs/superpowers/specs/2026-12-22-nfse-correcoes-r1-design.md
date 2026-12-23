# NFS-e — correções r1 (antes do teste real)

Data: 22/12/2026. Pedido do dono: "pode seguir nessa ordem" (1º correções da NFS-e, depois teste real pelo irmão, IBS/CBS na DPS, cancelamento).
Branch `feat/nfse-correcoes-r1`, empilhada sobre `feat/nfe-p5-validacao-cruzada` (#83).

## Por quê
Duas falhas conhecidas, anotadas nas pendências, que podem gerar NFS-e errada ou reenvio recusado. São pequenas e não dependem da Receita.

## 1. Conflito nunca vira "não enviada"
- Hoje: `NfseEnvioCore.aplicarConsulta` (js/nfse-envio-core.js) com uma tentativa em `conflito` que não foi incerta e consulta `existe:false` passa para `nao_enviada`; `decidir` então oferece "reusar" o mesmo Id, e a Receita recusa a DPS duplicada (fonte: docs/superpowers/nfse-em-espera.md, item 4).
- Regra nova: tentativa em `conflito` só sai do conflito por "Resolver manualmente" (que já existe) ou por consulta `existe:true` que confere (vira `autorizada`, como hoje). Consulta `existe:false` (ou `null`) num conflito não muda nada: `{ mudou:false, existe:null }`, mensagem `MSG_CONFLITO` mantida.
- Teste: conflito não incerto + `existe:false` → status continua `conflito`, `decidir` continua `conflito`; conflito + `existe:true` que confere → `autorizada` (comportamento de hoje mantido); os testes atuais de conflito continuam verdes.

## 2. NFS-e trava quando os valores do pedido não fecham
- Hoje: com "A empresa emite NF-e" ligada, `servicoDe` (js/nfse-emissao.js) usa `NotaPedidoCore.dividir(...).servico` e ignora `dividir().erros`; a NF-e bloqueia com `MSG_VALORES`, mas a NFS-e abre e envia a mão de obra − desconto, e as duas notas não somam o pedido (pendencias-gerais.md:39).
- Além disso `dividir` não acusa `liquido < 0` (valor do pedido menor que o serviço): o desconto dos produtos passa do bruto e as linhas ficam negativas.
- Regra nova:
  - `dividir`: quando há linhas e `liquido < 0`, empurra `MSG_VALORES` e não reparte o desconto (como já faz com `dP < 0`).
  - NFS-e: com NF-e ligada, se `dividir().erros` não estiver vazio, a situação da emissão leva esses erros na lista `nota` (mesma mensagem `MSG_VALORES` da NF-e), e o botão de enviar fica bloqueado como em qualquer outro erro da nota. Com NF-e desligada nada muda.
- Testes: `dividir` com `liquido < 0` dá `MSG_VALORES` e nenhuma linha com desconto maior que o valor; e2e/unit da emissão da NFS-e com pedido que não fecha mostra a mensagem e não deixa enviar; pedido íntegro segue igual.

## Fora
- Teste real com a Receita (é do irmão do dono), IBS/CBS na DPS, cancelamento/substituição.

## Restrições
- Nada vai à Receita; testes só com o SEFIN falso.
- utf8 + CRLF; cache-bust `20261264a` → `20261265a` em todas as páginas e nos três arquivos de sempre (`js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`, `tests/cnpj-paginas.test.js`).
