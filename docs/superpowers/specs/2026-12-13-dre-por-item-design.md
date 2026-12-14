# Painel de Acompanhamento + DRE por Item — design

## Por quê
O dono quer ver **quais produtos mais vendem e quais mais pesam nas compras**, em reais, mês a mês, no mesmo formato da DRE que ele já usa. Não é análise de margem: vendas e compras ficam lado a lado, sem cruzar uma com a outra.

## Objetivos
1. No Financeiro, a aba principal "DRE" passa a se chamar **Painel de Acompanhamento**. Ela tem duas subabas: **DRE** (a atual, intacta) e **DRE por Item** (nova).
2. A DRE por Item tem o mesmo visual e o mesmo funcionamento da DRE: ano, 12 meses + Total, grupos que abrem e fecham, totais, Relatórios (análise vertical e horizontal), PDF, Excel e Imprimir.
3. As linhas saem sozinhas dos pedidos, sem cadastrar categoria.

## Fora do escopo
- Nada muda na DRE atual (estrutura, categorias, cálculos, filtros, layout e código de `js/fin-dre.js` / `js/dre-core.js`).
- Nada muda nas abas Resumo, Lançamentos e Fluxo de caixa.
- Sem margem, lucro por produto ou quantidades.

## Regras de dados (decididas com o dono)

### Receitas Operacionais: pedidos de clientes
- **Entram:** pedidos com status normalizado **diferente de "Orçamento"**, ou seja, de Medição até Instalado (opção A do dono). Não existe status "Confirmado" no sistema.
- **Data (competência):** o dia em que o pedido saiu do Orçamento, `data_aprovacao` (AAAA-MM-DD), a mesma data que a DRE usa para pedidos. Se faltar, nesta ordem:
  1. a menor data da `timeline` com status ≠ Orçamento;
  2. `data_producao`;
  3. `data_criacao`.
  Sem data nenhuma, o pedido não entra.
- **Linhas por produto, agrupadas pelo cadastro:**
  - **Tecido de cortina:** cada `ambientes[].tecidos[]` com `tecidoId` → linha do tecido do catálogo (`db.catalogo`), valor `total_material`.
  - **Persiana:** ambiente de persiana (`ehPersiana`) → linha da persiana do cadastro (`a.persiana.persianaId` em `db.persianas`), valor `total_material` do ambiente.
  - **Materiais, acessórios e kits:** `itens[]` → `materialId` (`db.materiais`) ou `kitId` (`db.kits`), valor `subtotal`.
  - **Mão de obra:** `maoObra` → linha própria **"Mão de obra / Confecção"**.
  - **Desconto:** `desconto_valor` → linha **"(−) Descontos"**, negativa. Assim a soma das linhas de um pedido bate com o valor do pedido.
- **Nome da linha:** o nome atual do cadastro, que agrupa mesmo que a descrição no pedido seja diferente. Se o cadastro foi apagado, ou o item não tem id, a linha fica pelo nome gravado no item com a marca **"(sem cadastro)"**. Nomes iguais sem cadastro somam juntos, comparados sem acento e sem diferença de maiúsculas.
- A chave do agrupamento inclui o tipo (tecido, persiana, material ou kit), porque os ids de cadastros diferentes podem coincidir.

### Custos Operacionais: pedidos de fornecedor
- **Entram:** `db.pedidos_compra` com status **"Enviado" ou "Recebido"**. Rascunho fica de fora.
- **Data (competência):** `data_envio`. Se faltar, `data_criacao` (ms → dia local). É a mesma regra do histórico do fornecedor (`CarrinhoCore.historicoFornecedor`).
- **Linhas por produto:** cada `itens[]` por `tipo` + `item_id`:
  - tecido → `db.catalogo`;
  - material → `db.materiais`;
  - kit → `db.kits`;
  - persiana → `db.persianas`.
  O valor é `subtotal`. Sem cadastro, a linha fica pelo `item_nome` com "(sem cadastro)".

### Arredondamento
Somas pelo `FinanceiroCore.arredondar`. As células mostram inteiros como na DRE.

## Tabela (mesmo formato do `DreCore.tabela`)
Objeto `{ periodos, linhas }`, com linhas `{ chave, rotulo, tipo, nivel, pai, sinal, valores[12], total }`. Isso permite reaproveitar as funções que já recebem a tabela pronta: `finDreFormatarValor`, `_dreCelula`, `_dreCelulas`, `_dreMatrizExcel`, `_dreBaixarExcel`, `_dreAbrirImpressao`, `DreCore.analiseVertical/analiseHorizontal`. Essas funções são chamadas, nunca alteradas.

Estrutura:
- **RECEITAS OPERACIONAIS** (grupo, entrada): as linhas dos produtos vendidos, ordenadas pelo total do ano (maior primeiro). Depois "Mão de obra / Confecção" e, por último, "(−) Descontos".
- **CUSTOS OPERACIONAIS** (grupo, saída): as linhas dos produtos comprados, ordenadas pelo total do ano.
- Os dois grupos começam fechados, como na DRE, e "+" abre. Não há linha de resultado ou lucro, porque o dono não quer margem. A coluna "Total <ano>" soma os 12 meses.
- Produto sem valor no ano escolhido não aparece.

## Tela
- `financeiro.html`:
  - o botão da aba `data-tab="dre"` muda o texto para "Painel de Acompanhamento". O `data-tab` continua `dre`, para manter os links, as permissões e o `mostrarTabFinanceiro`;
  - dentro de `#fin-dre`, uma `tab-nav` de subabas ("DRE" e "DRE por Item"), com o mesmo estilo das abas existentes;
  - abaixo, `#fin-dre-conteudo` (DRE atual, sem mudança) e `#fin-dre-item-conteudo` (novo). Só um aparece por vez.
- **DRE por Item:**
  - título "DRE por Item — Vendas e compras por produto";
  - barra com Regime (só "Competência", fixo, mesmo componente de botão segmentado) e Ano (anos que têm pedidos ou compras, mais o ano atual);
  - botões Relatórios, PDF, Excel e Imprimir. Não tem "Categorias", porque as linhas são automáticas;
  - estado, ids e funções próprios (`finDreItem`, `dreitem-…`), para não conflitar com a DRE.
- **Clique num valor de produto:** abre o detalhe com a lista de pedidos que formam aquele número (nº do pedido, cliente ou fornecedor, data, valor). Segue o padrão visual do detalhe da DRE.
- **Permissão:** a mesma da aba DRE (`financeiro.dre`). A subaba escolhida pode ser lembrada na sessão; a padrão é "DRE".

## Arquivos
- Novo `js/dre-item-core.js` (UMD puro, `node --test`): `tabelaItens({ pedidos, pedidosCompra, cadastros, de, ate, intervalo })`, mais um auxiliar de detalhe.
- Novo `js/fin-dre-item.js`: tela, relatórios e exportações, chamando as funções compartilhadas sem alterá-las.
- `financeiro.html`: texto da aba, subabas, contêiner e os 2 `<script>`.
- Pouca cola em `js/fin-novo.js`, no ponto onde a aba DRE é renderizada, só para chamar a subaba ativa. A DRE continua sendo renderizada pela mesma função de hoje.
- Testes: `tests/dre-item-core.test.js` e `tests/e2e/dre-por-item.spec.js`. Também a regressão das specs de DRE existentes, que precisam continuar verdes sem edição. A única exceção é um teste que confira o texto do botão da aba.

## Abordagens consideradas
- **1 (escolhida):** arquivos próprios para a DRE por Item, com a tabela no mesmo formato e as funções de exportação compartilhadas. A DRE não é tocada. O custo é cerca de 40 linhas de montagem repetidas.
- 2: adaptar a tela da DRE para servir às duas. Isso mexe no código da DRE, contra o pedido do dono.

## Fica com o construtor
- Texto e posição exatos das subabas, seguindo as `tab-nav` existentes.
- Se a análise horizontal ou vertical precisar de uma linha-base que não existe aqui, usar o total do grupo como base.

## Decisões depois da revisão do construtor (escolhas minhas, marcadas para o dono conferir)
1. **Relatórios:** a DRE por Item tem a sua própria janela de Relatórios, com o mesmo visual: Vertical/Horizontal, intervalo (mensal/trimestral/semestral/personalizado) e datas de/até. O Regime fica fixo em Competência. Ela tem estado e ids próprios (`finRelItem`, `dreitem-rel-*`). Por isso `tabelaItens` aceita `intervalo` e usa `DreCore.periodos` para montar as colunas.
2. **Análise vertical:** cada produto aparece como **% do total do seu grupo**: participação nas vendas ou nas compras. Custos não viram % da receita, para não cruzar vendas e compras. A conta fica no `dre-item-core.js` (função própria). `DreCore.analiseVertical` não é usado nem alterado. A análise horizontal pode usar `DreCore.analiseHorizontal`, que só compara colunas.
3. **Montagem da tabela:** versões próprias de `_dreLinhasVisiveis`/`_dreTabelaHtml` com o estado `finDreItem.abertos`. As linhas de produto usam `tipo: 'categoria'` (para ficarem clicáveis), com chaves `rec:<tipo>:<id>` / `cus:<tipo>:<id>` / `rec:nome:<nome>`. Os grupos usam as chaves `receitas` / `custos`. O cabeçalho da primeira coluna e das exportações é "ITEM" em vez de "RESULTADO": se a função compartilhada fixa "RESULTADO", a DRE por Item usa um wrapper próprio para isso, sem mudar a função.
4. **Pedidos antigos:** pedidos muito antigos já têm o tecido reconstruído pelo `normalizarAmbientes` (de `valor − maoObra`). Se, mesmo assim, a soma das linhas de um pedido diferir do `valor` em R$ 0,01 ou mais, a diferença vai para a linha **"Ajuste de pedidos antigos"**, para o total de receitas bater com a soma dos pedidos. O núcleo recebe os ambientes já normalizados.
5. **Status:** o núcleo recebe o status já normalizado (a tela passa `normalizarStatus`). Entra todo pedido cujo status normalizado não é "Orçamento". Pedido de cliente não tem status de cancelado no sistema.
6. **Pedido de fornecedor:** valor pelo `subtotal` de cada item (soma igual a `CarrinhoCore.valorPedidoCompra`). Os status existentes são só Rascunho, Enviado e Recebido; não há cancelado.
7. **Detalhe do clique:** janela própria (o `abrirDetalheDre` é da DRE). Lista nº do pedido (`formatPedidoId`), cliente (`clienteNome`) ou fornecedor (`fornecedor_nome`), data e valor, sem link para abrir o pedido.
8. **Cola da subaba:** em `mostrarTabFinanceiro`/no ponto onde `renderFinDre` é chamado hoje (`app.js`), ao abrir a aba `dre` renderiza a subaba ativa. O listener de `storage` do `fin-dre.js` continua como está; o `fin-dre-item.js` tem o seu.
