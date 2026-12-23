# NFS-e — IBS/CBS na DPS (leiaute 1.02)

Data: 22/12/2026. Pedido do dono: "pode seguir nessa ordem" (correções r1 → teste real → IBS/CBS na NFS-e → cancelamento).
Branch `feat/nfse-ibscbs`, empilhada sobre `feat/nfse-correcoes-r1` (#84).
Pesquisa oficial: scratchpad `recon-nfse-ibscbs.md` (resumo abaixo; fontes gov.br/nfse, Anexo I v1.02 de 10/12/2026, NT 009 v1.02, Ato Conjunto RFB/CGIBS 4/2026).

## Por quê
- A DPS de hoje é `versao="1.01"` e não tem o grupo `IBSCBS`.
- Regra **E0855** (Anexo I v1.02, já em produção): DPS com `dCompet` a partir de 01/10/2026 **sem** IBS/CBS é rejeitada. O Ato Conjunto 4/2026 põe a instalação de cortinas (LC 116, 07.06) na alínea "d", obrigatória desde 01/10/2026 para o **Regime Normal**. Ou seja: hoje toda NFS-e de cliente do Regime Normal seria recusada.
- Simples Nacional: obrigatório só a partir de 01/01/2027 (Ato 4 §1º; CGSN 191/2026). Em 2027 o Simples precisa de campos novos (`opSimpNac` 4, `regApIBSCBSSN`, `cAtvSN`) que **ainda não estão no XSD 1.02 publicado** (previstos na Release 4, 24/12/2026).

## Objetivo
1. DPS passa a `versao="1.02"` com `finNFSe` e `indDest` obrigatórios em `infDPS` (ordem do XSD: … `tpEmit`, `finNFSe`, `cLocEmi`, …, `toma`, `indDest`, …, `serv`, `valores`, `IBSCBS`).
   - `finNFSe` = `0` (regular). Crédito/débito ficam fora.
   - `indDest` = `0` (o destinatário é o próprio tomador). Outro destinatário fica fora.
2. Grupo `IBSCBS` (depois de `valores`) com `valores/trib/CST` e `cClassTrib` e, quando a tabela oficial do `cClassTrib` disser `ind_gIBSCBS` = 1, `cIndOp` (E0859/E0860). `gIBSCBS` e seus subgrupos (`cCredPres`, `gTribRegular`, `gDif`) ficam fora nesta parte (pendência); quando a tabela exigir um deles, o sistema avisa e não monta.
3. Configuração do contador na aba **Fiscal e NFS-e** (`fiscal.ibscbs`: `cst`, `c_class_trib`, `c_ind_op`), com listas das tabelas oficiais que o projeto já tem (`cst_ibscbs`, `cclasstrib`) e uma tabela nova `cind_op` gerada do **Anexo VII v1.03.00** (público, gov.br/nfse; script no molde de `tools/tabelas-fiscais/gerar-*.js`; só itens com `indNFSe`). Nada vem preenchido: o contador escolhe. O Anexo VIII (correlação item LC 116 × NBS × cIndOp × cClassTrib) aparece só como **dica** ao lado dos campos, nunca como valor padrão.
4. Quando o grupo vai:
   - Regime Normal (`op_simples` = 1) e `dCompet` ≥ 01/10/2026: **obrigatório**. Sem configuração → erro "Configuração fiscal: informe o CST, a classificação tributária (cClassTrib) e, se pedido, o indicador da operação (cIndOp) do IBS/CBS — obrigatório desde 01/10/2026 (rejeição E0855). Confirme com o contador." e o envio fica bloqueado.
   - Simples (`op_simples` 2 ou 3) em 2026: vai só se o contador preencher; vazio não bloqueia (a E0855 sem exceção para o Simples é **NÃO CONFIRMADO**: aviso, não bloqueio).
   - Simples com `dCompet` ≥ 01/01/2027: o grupo passa a ser **obrigatório** (Ato Conjunto 4/2026 §1º, confirmado): sem configuração bloqueia com mensagem que cita a obrigatoriedade desde 01/01/2027 e o contador. Continua o aviso "Os campos do Simples para o IBS/CBS (NT 009, item 2.4) ainda não estão no leiaute publicado; a nota pode ser recusada" (NÃO CONFIRMADO; reconferir depois da Release 4). Fronteira: `dCompet` 2026-12-31 é opcional, 2027-01-01 é obrigatório.
   - `dCompet` < 01/01/2026: nunca vai (E0850).
5. Validações locais antes de enviar: CST com 3 dígitos e existente na tabela; `cClassTrib` com 6 dígitos, existente e começando pelo CST (E0959); `cIndOp` obrigatório/proibido conforme `ind_gIBSCBS` (E0860/E0859) e existente na `cind_op`; `cNBS` obrigatório quando o grupo vai (E0322). Mensagens dizem exatamente o que corrigir e onde.
6. Validação pelo XSD oficial: vendorizar o pacote **XSD v1.02 (esquemas-xsd-v1.02-20261208.zip)** em `servidor/schemas/nfse/1.02/` (nunca editar). Testes validam a DPS montada com o mesmo ajudante de XSD da NF-e (`xmllint-wasm`, já autorizado). O servidor passa a validar a DPS contra o XSD antes de assinar/enviar, como faz com a NF-e (`400 xml_invalido`, nada vai à Receita).
7. DANFSe e histórico: a NFS-e autorizada traz o IBS/CBS calculado pela Sefin (`infNFSe/IBSCBS`); o DANFSe mostra CST, cClassTrib e os totais de IBS/CBS quando existirem no XML (só leitura; nada é calculado pelo sistema).

## Fora (pendências)
- Campos do Simples de 2027 (NT 009 2.4) até o XSD sair; reconferir depois de 24/12/2026.
- `gIBSCBS` (crédito presumido, tributação regular, diferimento), compras governamentais, imóveis/bens móveis/condomínio, `finNFSe` 1/2, `indDest` 1/`dest`, `gRefNFSe`.
- Por município/por serviço: uma configuração IBS/CBS por empresa (a configuração "por município" existente não ganha IBS/CBS nesta parte).
- Prazo de aceitação da 1.01 (E1260) e textos dos Atos 7 e 12/2026: NÃO CONFIRMADO.

## Restrições
- Nunca contatar a Receita; testes com o SEFIN falso. Baixar documentos/XSD públicos é permitido.
- Diretriz fiscal: o contador configura; nada presumido; NÃO CONFIRMADO só avisa.
- utf8 + CRLF; cache-bust `20261265a` → `20261266a` na última tarefa.
- Testes da NFS-e existentes que fixam `versao="1.01"` ou o XML da DPS mudam junto (a DPS muda de versão por exigência oficial); os 4 testes protegidos da NF-e não são tocados.

## Resposta do dono (22/12/2026)
- A empresa do teste real é do **Simples**: o teste real pode seguir em paralelo (em 2026 o grupo IBS/CBS é opcional para o Simples).
