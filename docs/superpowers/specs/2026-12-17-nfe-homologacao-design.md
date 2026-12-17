# Emissão da NF-e em homologação (parte 4, etapa 1) — design

Data: 17/12/2026 · Aprovado pelo dono ("pode seguir"). Decisões do dono: SEFAZ direto pelo servidor local; lista de
endereços embutida; autorizada a biblioteca de validação de XML (`xmllint-wasm`).
Etapas da parte 4: **1 emitir em homologação** · 2 DANFE e histórico · 3 cancelamento, carta de correção, inutilização · 4 contingência.

Fatos técnicos (com fontes): `docs/superpowers/referencias/2026-12-17-nfe-sefaz-pesquisa.md`.

## Por quê
A conferência (parte 3) já monta a NF-e do pedido. Falta transmitir: XML oficial, assinatura, envio à SEFAZ do estado
da empresa, protocolo e XML autorizado guardados — sem duplicar número. Empresas de vários estados usam o sistema.

## O que muda
1. **Configurar NF-e → "Configuração tributária"** (preenchida pelo contador, nada sugerido):
   - Tipo de atendimento (`indPres`, tabela oficial: 1 Presencial · 2 Internet · 3 Teleatendimento · 5 Presencial fora do
     estabelecimento · 9 Outros).
   - Regime Normal (CRT 3): % CBS, % IBS estadual, % IBS municipal (grupo IBSCBS obrigatório em homologação desde 07/2026).
   - Simples Nacional (CRT 1/2): os campos da NT 2026.005 (tpRegimeIBSCBS; cAtivSN; gTribSN). O XSD oficial PL_010i decide
     onde cada um fica: campo do emitente → Configuração tributária; campo do item → formulário do produto fiscal (parte 2).
   - MEI: nada (não envia IBSCBS).
   - Botão **"Testar conexão com a SEFAZ"** (status do serviço em homologação; não emite nada).
2. **Conferência do pedido** ganha **Forma de pagamento** (`tPag`, tabela oficial; sem padrão) e **Frete** (`modFrete`,
   padrão "9 — Sem ocorrência de transporte"). O botão **"Enviar NF-e à SEFAZ"** fica ligado quando não há bloqueios **e**
   o ambiente é homologação. Em produção: desligado com "A emissão em produção é liberada depois do teste em homologação."
3. **Envio** (um clique):
   - navegador monta o XML (NF-e 4.00, `tpAmb=2`, `indSinc=1`, um NF-e por lote) a partir de `NotaPedidoCore.montar`;
   - reserva o número (`sc_empresa.nfe.proximo_numero`) e grava a **tentativa** no pedido ANTES de falar com o servidor;
   - servidor local: valida contra o XSD oficial → assina (RSA-SHA1, C14N 1.0, enveloped, Reference `#NFe<chave>`) com o
     certificado A1 já carregado (mesma senha em memória da NFS-e) → envia SOAP 1.2 com TLS mútuo ao autorizador da UF;
   - retorno: autorizada (100) → guarda `nfeProc` (NFe + protNFe) em Notas fiscais; rejeitada → motivo em português, mesmo
     número pode ser reenviado; denegada (110/301/302) → número consumido, aviso; sem resposta → "pendente": antes de
     qualquer reenvio o sistema **consulta a chave** na SEFAZ (nunca duplica). Duplicidade (204/539) → consulta a chave.
4. **Janela "Notas fiscais" do pedido** lista a NF-e autorizada: número, série, chave, protocolo, data, ambiente, **Baixar XML**.
5. Em homologação o destinatário vai com o nome exigido: "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL".

## Regras fixas
- Lista UF → autorizador (próprio/SVRS/SVAN) e URLs de homologação e produção embutidas no servidor (tabela da pesquisa).
- Sempre `indSinc=1`, lote com 1 NF-e. Assinatura SHA-1 (o XSD fixa; SHA-256 é rejeitado).
- Chave: cUF AAMM CNPJ mod(55) série(3) nNF(9) tpEmis(1) cNF(8, aleatório) cDV (módulo 11, pesos 2..9; resto 0/1 → 0;
  caractere alfanumérico vale ASCII−48).
- O **servidor recusa produção** nesta etapa (defesa dupla).
- Senha do certificado nunca gravada/logada; testes nunca falam com a SEFAZ real (SEFAZ falsa local).
- Sem dependência instalada na loja: `xmllint-wasm` (MIT) e os XSD oficiais ficam copiados no repositório.

## Abordagens consideradas
- **Escolhida:** XML montado no navegador (núcleo puro testável, como a DPS da NFS-e); servidor só valida, assina, envia.
- XML montado no servidor: duplicaria a lógica de divisão/tributos que já vive no navegador.
- Validação só pela SEFAZ (sem XSD local): dono autorizou a biblioteca; erros aparecem antes do envio.

## Fora desta etapa
DANFE, cancelamento, CC-e, inutilização, contingência (SVC), produção, consulta de cadastro, NFC-e.
