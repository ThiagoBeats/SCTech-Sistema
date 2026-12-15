# Modelos de Persianas (adicionais Guia Niveladora e Bandô) — design

Data: 15/12/2026 · Entrega 2 de 4 do pedido de 15/12 · Aprovado pelo dono ("pode seguir").

## Por quê
Algumas persianas são vendidas com guia niveladora e/ou bandô, que têm preço à parte e dependem do modelo.
Hoje o vendedor soma isso de cabeça. O dono quer configurar o preço por modelo e marcar no pedido.

## O que é
1. Nova 3ª aba **"Modelos de Persianas"** na janela Configurar Modelos (Gestão de Estoque), ao lado de
   "Modelos de Cortinas" e "Materiais de Instalação".
   - Os modelos vêm sozinhos do cadastro de persianas (valores distintos de `modelo`). Sem cadastro: aviso "Nenhum modelo de persiana cadastrado".
   - Um cartão por modelo, com o mesmo ícone de persiana para todos, no estilo dos cartões de cortina.
   - Para o modelo escolhido, dois blocos: **Guia Niveladora** e **Bandô**, cada um com: ativo (liga/desliga),
     forma de cobrança (Por metro / Por m² / Por unidade) e valor (R$).
2. No pedido, em cada persiana, as caixas **"Com guia niveladora"** e **"Com bandô"** aparecem só quando o
   adicional está ativo para o modelo do produto escolhido (ou já marcado no pedido).
3. O valor do adicional soma no valor da própria persiana (mesmo item). Não cria linha em Materiais e Acessórios.

## Regras
- Por metro: valor × largura × quantidade.
- Por m²: valor × largura × altura × quantidade — **área real**, não a área mínima.
- Por unidade: valor × quantidade.
- Arredondar cada adicional a 2 casas.
- Total da persiana = total da área (PersianasCore) + soma dos adicionais marcados.
- **Retrato (snapshot):** no cálculo, o pedido guarda forma, valor de configuração e valor calculado de cada adicional.
  Mudar a configuração depois não altera pedidos gravados; só um novo "Calcular Valor" usa a configuração nova.
- Adicional marcado mas desativado (ou sem valor) na configuração atual, ao recalcular: soma 0 e não aparece no texto.
- Guia e bandô são só valor: sem baixa de estoque, sem compras, sem custo no DRE.
- Proposta e OS mostram "Com guia niveladora" / "Com bandô" na linha da persiana.
- Configuração gravada junto com a dos modelos de cortina (`sc_modelos_cortina`, chave `persianas`), que já entra no backup.
  Salvar a janela não pode apagar as outras chaves (modelos, `instalacao`).
- Chave do modelo: nome sem acento, sem espaços nas pontas, em maiúsculas (o cadastro já grava maiúsculo).

## Abordagens consideradas
- **A (escolhida):** adicional dentro do item da persiana, com retrato no pedido. Simples para o vendedor e a proposta.
- B: linha separada em Materiais e Acessórios — descartada pelo dono (quer no mesmo item).
- C: ler a configuração sempre ao vivo — descartada: pedidos antigos mudariam de valor.

## Fora do escopo
Estoque/compras de guia e bandô; preço diferente por produto (é por modelo); outros adicionais.
