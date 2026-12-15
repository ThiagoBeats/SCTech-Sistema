# Persianas — ajustes de cadastro, importação e pedido (entrega 1 de 4)

Pedido do dono de 15/12. As outras três entregas do mesmo pedido vêm depois, nesta ordem: 2) aba "Modelos de Persianas" com guia niveladora e bandô; 3) Materiais de Instalação com trilho/varão, suportes e ponteira; 4) Kanban com arrastar, setas e valor.

## Por quê
Deixar o cadastro de persianas no mesmo padrão dos outros itens (MAIÚSCULAS e a cor dentro do nome) e o pedido de persiana com as mesmas facilidades da cortina: acionamento, busca por código e mais de uma persiana no mesmo ambiente.

## O que muda

### Cadastro (Cadastro/Catálogo › Persianas)
- O campo **"Cor ou Código da Cor"** sai do formulário.
- O rótulo **"Nome do Produto"** passa a ser **"Nome do Produto + Cor"**.
- **Nome, código (referência) e modelo** ficam em MAIÚSCULAS ao digitar e ao salvar, como nos outros cadastros. Use o mesmo mecanismo de maiúscula automática que o sistema já usa nos outros itens.
- **Migração única** (com marca, para rodar uma vez só):
  - nos cadastros com `cor` preenchida, a cor é juntada ao fim do nome (`NOME COR`), a não ser que o nome já contenha a cor;
  - em seguida, `cor` fica vazia;
  - nome, referência e modelo de todos os cadastros vão para MAIÚSCULAS.
  - Os pedidos já gravados não mudam: guardam o retrato do produto.
- A busca de duplicado e o texto da opção na lista de escolha deixam de usar a cor. Pedidos antigos com `cor` gravada continuam mostrando a cor onde já mostravam.

### Importação de tabela de persianas
- Aviso fixo, bem visível, no topo da tela de importação: **é preciso escolher o Modelo de cada persiana**, para ela se vincular e aparecer no pedido; e **informar a Área mínima**. O aviso fica no mesmo estilo dos avisos de destaque já usados no sistema.
- Os valores importados também entram em MAIÚSCULAS (nome, código, modelo).

### Pedido (ambiente de persiana)
- **Acionamento:** os mesmos "Com acionamento / Sem acionamento" da cortina, com a altura do comando quando "com". Mesmo visual, mesma gravação (`acionamento`, `altura_acionamento`) e mesmo texto na proposta/OS (`textoAcionamento`).
- **Ref. Persiana:** um campo novo entre "Modelo de persiana" e "Persianas (produto)". Ao digitar o código e sair do campo, ou apertar Enter, o sistema acha o produto pela referência (sem diferença de maiúsculas) e preenche o modelo e o produto. Se não achar, aparece o aviso "código não encontrado" e nada muda. Escolher o produto na lista preenche a Ref.
- **"+" para mais de uma persiana no mesmo ambiente** (forma B, escolhida pelo dono):
  - por dentro, cada persiana a mais é um ambiente "irmão" do tipo persiana, com o mesmo nome e um vínculo de grupo (`grupo_persiana` = id do primeiro);
  - na tela do pedido, as irmãs aparecem dentro do mesmo bloco do ambiente, cada uma com as próprias medidas, modelo, Ref, produto e acionamento, e com um "×" em cada persiana quando o grupo tem 2 ou mais (inclusive na primeira: a seguinte assume o vínculo); remover o ambiente remove o grupo inteiro e, com 2 ou mais persianas, pede confirmação;
  - mudar o nome do ambiente muda o nome das irmãs.
  - Baixa no estoque, compras ("Importar de pedido"), nota fiscal, etiquetas e DRE por Item continuam como estão, porque já trabalham por ambiente.
  - **Proposta, ordem de serviço e demais documentos** que listam ambientes: as persianas do mesmo grupo aparecem sob um único título de ambiente, uma linha por persiana.
- Pedidos antigos funcionam sem conversão (ambiente sem `grupo_persiana` = grupo de um).

## Fora do escopo desta entrega
Guia niveladora e bandô (entrega 2), Materiais de Instalação (3) e Kanban (4).

## Abordagens consideradas para o "+"
- A: o ambiente guarda uma lista de persianas. Muda cerca de 60 trechos em 9 arquivos e exige converter pedidos antigos.
- **B (escolhida):** ambientes irmãos agrupados na tela e nos documentos. Mexe só no formulário do pedido e nos documentos.

## Fica com o construtor
- Onde exatamente fica o "+" no bloco da persiana (seguir o "+" de tecido da cortina).
- Ordem das irmãs: a de criação.
