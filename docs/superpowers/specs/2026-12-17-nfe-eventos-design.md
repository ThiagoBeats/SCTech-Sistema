# NF-e etapa 3: cancelamento, carta de correção e inutilização — design

Data: 17/12/2026 · Aprovado pelo dono ("pode seguir"). Só homologação, como a emissão (produção continua bloqueada no servidor e na tela).

## Por quê
Depois de emitir (etapa 1) e imprimir (etapa 2), a loja precisa desfazer uma nota errada (cancelar), corrigir detalhe que não
mexe em valor (carta de correção, CC-e) e fechar buracos de numeração (inutilizar). Hoje "Cancelar nota" em Financeiro só marca
notas anexadas; para a NF-e emitida pelo SCTech o cancelamento precisa ir à SEFAZ.

## O que muda
1. **Cancelar NF-e** (evento 110111) — botão "Cancelar na SEFAZ" na NF-e autorizada emitida pelo SCTech, na janela "Notas fiscais" do
   pedido e em Financeiro > Notas fiscais.
   - Justificativa de 15 a 255 caracteres (XSD `TJust`).
   - Aviso do prazo: "O cancelamento normal vale até 24 horas depois da autorização." Passado o prazo o envio continua permitido e a
     resposta da SEFAZ é mostrada como veio (cada estado tem sua regra; não tratamos cancelamento extemporâneo).
   - Registrado (cStat 135/155): a tentativa e o registro em `sc_nf` viram "Cancelada", guardam protocolo, data e o XML do evento
     (`procEventoNFe`); o DANFE passa a sair com a tarja "NF-e CANCELADA"; aviso "Confira o financeiro deste pedido." (as contas
     a receber não mudam). O pedido pode emitir outra NF-e, com a confirmação que já existe.
   - Duplicidade de evento (573) ou falha incerta: oferece "Verificar na SEFAZ" (consulta da chave; situação `cancelada` confirma).
2. **Carta de correção** (evento 110110) — botão "Carta de correção" na NF-e autorizada (não cancelada).
   - Texto de 15 a 1000 caracteres; a tela mostra o texto oficial das condições de uso (o mesmo do `xCondUso`).
   - Até 20 por nota; `nSeqEvento` 1..20 em ordem; cada nova carta substitui a anterior (regra da SEFAZ: a última vale).
   - Cada carta registrada (135/136) fica no histórico da nota com "Ver carta" (documento simples imprimível: dados da nota,
     sequência, correção, protocolo, condições de uso) e o XML guardado.
3. **Inutilizar numeração** — em Configuração Fiscal, bloco "Inutilizar números da NF-e": série, número inicial, número final,
   justificativa (15 a 255).
   - Em AC, BA e SP: "Este estado não tem mais o serviço de inutilização (desde 11/11/2026)." e nada é enviado.
   - Recusa faixa que inclua número já usado por nota/tentativa do SCTech, faixa invertida, ou mais de 10.000 números.
   - Homologada (cStat 102): guarda em `sc_empresa.nfe.inutilizacoes` (série, faixa, justificativa, protocolo, data, XML
     `procInutNFe`), lista na tela; a reserva do próximo número pula números inutilizados.
4. **Servidor local**: rotas `/api/nfe/evento` e `/api/nfe/inutilizar` — conferem, assinam (mesmo XMLDSig SHA-1 da NF-e, Reference
   no Id de `infEvento`/`infInut`), validam no XSD oficial antes de enviar, falam com a SEFAZ da UF e devolvem o resultado.
   Schemas oficiais novos (Portal da NF-e, sem alteração): pacote "Evento Cancelamento" e "Evento CCe v1.01", cada um na sua pasta.

## Regras
- Quem pode: só quem tem permissão de emitir nota fiscal (as três ações).
- Nada vai à SEFAZ real nos testes (SEFAZ falsa / rotas simuladas).
- Montagem dos XMLs num núcleo puro (`js/nfe-evento-core.js`), como a NF-e; o servidor só confere, assina, valida e envia.

## Abordagens consideradas
- Montar o XML do evento no servidor (menos código no navegador) × no navegador (como a NF-e). Escolhido navegador: mesmo padrão
  da etapa 1, testável em núcleo puro, servidor fica genérico.
- Guardar eventos só em `sc_nf` × na tentativa do pedido e em `sc_nf`. Escolhido os dois, como a autorização já faz.

## Fora
Cancelamento extemporâneo, cancelamento por substituição (NFC-e), eventos do destinatário, contingência (etapa 4), produção.
