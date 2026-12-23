# NFS-e — cancelamento e substituição pelo SCTech

Data: 22/12/2026. Pedido do dono: "pode começar" (última da ordem combinada: correções r1 → teste real → IBS/CBS → cancelamento/substituição).
Branch `feat/nfse-cancelamento`, empilhada sobre `feat/nfse-ibscbs` (#85).
Pesquisa oficial: scratchpad `recon-nfse-cancel.md` (Anexo II v1.02 de 08/12/2026, Anexo I v1.02, XSD 1.02 vendorizado, manual da API do Emissor Público v1.2). Nada foi testado com a Receita.

## Por quê
Hoje, para cancelar ou corrigir uma NFS-e autorizada, o usuário sai do SCTech e usa o Emissor Nacional; o pedido com nota autorizada fica travado (não exclui, não volta a Orçamento). O dono quer fazer isso dentro do sistema.

## Objetivo
1. **Cancelar** uma NFS-e autorizada pelo SCTech (evento `e101101`).
   - Botão "Cancelar NFS-e" no histórico da nota do pedido; só para **Administrador** (mesma regra do "Resolver manualmente").
   - Janela pede o motivo (`cMotivo`: 1 Erro na emissão, 2 Serviço não prestado, 9 Outros — texto da tabela oficial) e a justificativa (`xMotivo`, 15 a 255 caracteres, obrigatória), com confirmação clara ("a nota será cancelada na Receita; não dá para desfazer").
   - Pedido montado pelo cliente (`pedRegEvento versao="1.02"` > `infPedReg Id="PRE"+chave(50)+"101101"` > `tpAmb`, `verAplic`, `dhEvento`, `CNPJAutor`, `chNFSe`, `e101101{xDesc "Cancelamento de NFS-e", cMotivo, xMotivo}`), validado no XSD `pedRegEvento_v1.02.xsd`, assinado pelo servidor local (mesma assinatura da DPS, referência `#PRE…`) e enviado por `POST /nfse/{chave}/eventos`.
   - Resultado: a tentativa autorizada ganha `cancelamento { status, dh, motivo, xml_evento, mensagem }`; com sucesso a nota fica **CANCELADA** (histórico e DANFSe com a marca "CANCELADA"), o pedido deixa de estar travado pela nota e a NFS-e anexada ao pedido fica marcada como cancelada.
   - Resposta incerta (queda de rede, timeout): consulta `GET /nfse/{chave}/eventos` antes de deixar tentar de novo (mesma filosofia anti-duplicidade da emissão); `E0840` (já existe evento) também leva à consulta.
   - Rejeições com mensagem do que fazer: `E0822` (prazo do município expirou) e `E0823` (valor acima do permitido) → "o município exige análise fiscal; peça o cancelamento no Emissor Nacional"; `E0827` (tributos já recolhidos), `E0820/E0844` (bloqueio) → mostrar a mensagem da Receita e orientar o contador.
2. **Substituir** uma NFS-e autorizada: botão "Substituir NFS-e" (Administrador) abre a tela de emissão já ligada à nota antiga.
   - A DPS nova leva `infDPS/subst` (entre `cLocEmi` e `prest`): `chSubstda` (chave da antiga), `cMotivo` (01 Desenquadramento do Simples, 02 Enquadramento no Simples, 03 Inclusão retroativa de imunidade/isenção, 04 Exclusão retroativa de imunidade/isenção, 05 Rejeição pelo tomador/intermediário, 99 Outros — textos da tabela oficial), `xMotivo` (obrigatório com 99, E0078).
   - A Sefin cancela a antiga sozinha (evento `e105102`); o SCTech não envia evento. Quando a nova sai autorizada, a antiga fica marcada **SUBSTITUÍDA** (com a chave da nova) e a nova "substitui a nota X".
   - A emissão de substituição usa as mesmas proteções da emissão normal (número novo, consulta antes de reenviar, conflito).
   - Rejeições com orientação: `E0046` (antiga já cancelada), `E0050` (prazo do município), `E0068` (análise fiscal pendente), `E0059–E0064` (campos que não podem mudar no Simples/MEI) → mensagem da Receita + orientação.
3. **SEFIN falso** dos testes ganha a rota de eventos (aceita, rejeita com E0822/E0840, responde a consulta) e aceita `subst` (gera a NFS-e nova e marca a antiga). Nenhum teste fala com a Receita.

## NÃO CONFIRMADO (ficam configuráveis/tolerantes e vão para o teste real)
- Nome do campo JSON do `POST /eventos` e se vai em gzip+base64 (o sistema usa o mesmo formato da DPS: campo `pedidoRegistroEventoXmlGZipB64`, gzip+base64 — tolerante na leitura da resposta, como a emissão).
- Formato da resposta (o XML do evento é procurado em qualquer campo `*XmlGZipB64`, como na emissão).
- URI da referência da assinatura (`#PRE…`, por analogia com a DPS).
- Prazo do município (não é nacional; o sistema não bloqueia por prazo, só traduz a rejeição).

## Fora
- Análise fiscal (`e101103`, `e105104/e105105`), manifestação do tomador, cancelamento de NFS-e emitida fora do SCTech, cancelamento em lote.
- Cancelar a NF-e (já existe à parte) — esta parte é só NFS-e.

## Restrições
- Nunca contatar a Receita; testes com o SEFIN falso. Certificado e senha nunca registrados.
- Diretriz fiscal: o usuário/contador escolhe o motivo; nada presumido; NÃO CONFIRMADO só avisa.
- utf8 + CRLF; cache-bust `20261266a` → `20261267a` na última tarefa; os 4 testes protegidos da NF-e intocados.
