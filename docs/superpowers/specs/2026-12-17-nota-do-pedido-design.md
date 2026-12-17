# Nota a partir do pedido (parte 3 da NF-e) — design

Data: 17/12/2026 · Aprovado pelo dono ("pode seguir"). Parte 3 de 4 (1 Configuração Fiscal · 2 Produtos fiscais ·
3 Nota a partir do pedido · 4 Emissão real da NF-e).

## Decisões do dono
- A cortina instalada sai **dividida**: peças na NF-e; o campo do pedido "Mão de Obra / Instalação" (`ped.maoObra`) na NFS-e.
- **Desconto proporcional** entre as duas notas.
- **Acessórios embutidos** no valor das peças, na proporção do valor de cada peça; acessório ligado a um produto fiscal
  avulso (`produtoDoMaterial`) sai em linha própria.

## O que muda
1. **Configurar NF-e:** caixa **"A empresa emite NF-e"** (`sc_empresa.nfe.emite`, padrão desligado), salva junto dos dados da emissão.
   Desligada = nada muda (NFS-e com o total do pedido, botão "Emitir NFS-e" como hoje).
2. **Janela "Notas fiscais" do pedido** (Ações > Notas fiscais): com a caixa ligada, o botão "Emitir NFS-e" vira
   **"Emitir nota fiscal"**, que abre a **conferência**.
3. **Conferência — "Emitir nota fiscal — Pedido #N":**
   - Resumo da divisão: produtos (NF-e), serviço (NFS-e), desconto de cada uma, total = valor do pedido.
   - **NF-e:** destinatário (nome, CPF/CNPJ, IE opcional, CEP, rua, número, complemento, bairro, cidade, UF, IBGE —
     vindo do cadastro como na NFS-e, editável só para esta nota); CFOP dentro/fora do estado pela UF do destinatário ×
     UF da empresa; tabela das linhas (produto, descrição, qtd, unidade, valor, desconto, NCM, CFOP, CST/CSOSN, ICMS, IPI,
     PIS, COFINS, classificação IBS/CBS) e totais; lista do que bloqueia; botão **"Enviar NF-e à SEFAZ"** sempre desligado
     com o aviso "O envio da NF-e à SEFAZ entra na próxima etapa."
   - **NFS-e:** valor do serviço e botão **"Abrir emissão da NFS-e"** (abre a tela de emissão de hoje, já com o valor do serviço).
     Sem mão de obra: "Este pedido não tem mão de obra/instalação: não há NFS-e."
   - Sem produtos (pedido só de serviço): a parte NF-e diz "Este pedido não tem produtos: não há NF-e."
4. **NFS-e com a caixa ligada:** valor = mão de obra − parte dela no desconto; discriminação só do serviço
   (descrição padrão + "Mão de obra / instalação — R$ X" + "Desconto — R$ -Y" se houver + "Pedido #N"). O resto da
   emissão (numeração, envio, histórico, consulta) não muda.

## Regras dos valores (centavos)
- P_i = valor de cada ambiente (mesma conta da NFS-e: soma de `tecidos[].total_material`, ou `total_material`).
- Itens do pedido: com produto avulso → linha própria (valor = subtotal); sem → soma A, repartida nas peças proporcional a P_i.
- M = mão de obra, D = desconto do pedido, V = valor do pedido, B = soma de tudo que vai para a NF-e antes do desconto.
- Desconto da NFS-e dM = round(D × M / (B + M)); NFS-e = M − dM; NF-e = V − NFS-e; desconto da NF-e dP = B − NF-e,
  repartido nas linhas proporcional ao valor de cada uma. A soma das duas notas é sempre V.
- Repartições: maior resto (parte inteira de cada um; centavos que sobram vão para os maiores restos; empate → linha anterior).
- Agrupamento: linhas com mesmo produto fiscal, mesma descrição (que já tem ambiente e medidas) e mesmo valor e desconto
  por unidade viram uma, somando quantidades e valores.
- Tributos por linha (base = valor − desconto): ICMS CST 00 e 90 → base × %; CST 20 → base × (1 − redução%) × %;
  CSOSN 101 → crédito do Simples = base × % (informativo); demais códigos sem valor. IPI (se usa) com % → base × %.
  PIS/COFINS 01/02 → base × %; 03 → quantidade × R$. Arredonda cada valor a centavo. IBS/CBS: só mostra a classificação.

## Bloqueios (lista em português, emissão da NF-e não segue)
Dados fiscais da empresa ou Dados da emissão com pendência; regime ausente; ambiente sem produto fiscal (persiana sem
modelo); produto fiscal que não está "✔ Conferido"; código com substituição tributária (`temST`) ou CST 51 (diferimento)
— "ainda não suportado; fale com o contador"; destinatário sem nome, documento válido, CEP, rua, número, bairro,
cidade, UF ou IBGE; acessórios sem nenhuma peça para recebê-los (cadastre-os como produto avulso); valores do pedido
que não fecham (dP < 0: "salve o pedido de novo").

## Fora desta parte
Envio, XML, DANFE, numeração consumida, contingência, cancelamento (parte 4); valores de ST, diferimento e IBS/CBS.
Nenhuma mudança em pedidos, estoque, financeiro.

## Abordagens consideradas
- **Escolhida:** núcleo puro único (`nota-pedido-core`) usado pela conferência e pela emissão da NFS-e — as duas sempre
  calculam a mesma divisão.
- Passar o valor da conferência para a tela da NFS-e: duas fontes da verdade; quem abre a NFS-e pelo histórico teria outro valor.
