# NF-e etapa 4: contingência SVC — design

Data: 17/12/2026 · Aprovado pelo dono ("pode seguir"). Só homologação, como as etapas anteriores.

## Por quê
Quando a SEFAZ do estado sai do ar, a loja fica sem emitir. A SEFAZ do estado pode ligar a contingência SVC (outro servidor
autoriza no lugar dela). Esta etapa deixa o SCTech emitir por lá enquanto durar.

## O que muda
1. **Modo contingência na Configuração Fiscal** — bloco "Contingência da NF-e":
   - "Entrar em contingência (SVC)": confere o status da SEFAZ normal e do SVC da UF. Recusa se a normal está respondendo
     ("A SEFAZ normal está funcionando; não é preciso contingência.") ou se o SVC não está em operação ("A contingência SVC
     não está ligada para este estado agora."). Pede justificativa (15 a 256 caracteres) e grava a data/hora de entrada.
   - Ligado: mostra o servidor (SVC-AN ou SVC-RS, pela tabela da UF), desde quando e a justificativa; "Sair da contingência"
     volta ao normal. Histórico simples de entradas e saídas.
   - Mesma permissão de emitir nota.
2. **Emissão em contingência** — com o modo ligado, a janela de emissão mostra a faixa "Emitindo em contingência (SVC-AN)"
   (ou SVC-RS) e a NF-e sai com `tpEmis` 6 (SVC-AN) ou 7 (SVC-RS), `dhCont` e `xJust` do modo; a chave muda (o tipo de
   emissão faz parte dela) e o envio vai para o servidor SVC.
3. **Sugestão** — quando um envio normal termina "não enviada" por falta de conexão com a SEFAZ, o aviso ganha "Se a SEFAZ do
   estado estiver fora do ar, você pode entrar em contingência na Configuração Fiscal." (nunca liga sozinho).
4. **Sem nota duplicada** — tentativa normal com resultado incerto (`desconhecido`, `pendente`, `conflito`, `duplicidade`) não
   pode ir para a contingência: o pedido mostra "Esta NF-e ficou sem resposta da SEFAZ normal. Verifique antes de emitir em
   contingência." Tentativa que comprovadamente não gerou nota (`nao_enviada`, `rejeitada`) reaproveita o mesmo número no SVC
   (nova chave), como já acontece no reenvio normal — assim não sobra buraco na numeração. Nenhum número com nota possivelmente
   gerada é reusado.
5. **Depois** — a SEFAZ repassa as notas do SVC ao estado; nada a fazer. A consulta de uma nota SVC vai sempre ao SVC (com o modo ligado ou não): a SEFAZ normal pode ainda não conhecer a nota e dizer "inexistente", o que liberaria um número com nota gerada. Tentativa SVC incerta também bloqueia a emissão normal do pedido. DANFE sai normal com o protocolo do
   SVC. Cancelamento/CC-e de notas emitidas em contingência vão à SEFAZ normal (aviso se ela estiver fora: tente mais tarde).

## Regras
- Servidor escolhe o endereço pelo `tpEmis` do XML (1 normal, 6 SVC-AN, 7 SVC-RS) e recusa `tpEmis` que não seja o SVC da UF.
- SVC-AN usa os endereços do SVAN; SVC-RS os do SVRS (já na tabela). Sem inutilização no SVC.
- Nada de SEFAZ real nos testes.

## Abordagens consideradas
- Modo ligado na Configuração Fiscal (escolhido: uma decisão consciente vale para todas as notas até sair) × escolher por nota
  (mais cliques, mais chance de misturar).
- EPEC e formulário de segurança: fora (complexos/raros; exigem papel especial ou envio posterior).

## Fora
EPEC, FS-DA, entrada automática em contingência, produção.
