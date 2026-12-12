# Pedido do dono (2026-12-12) — texto integral

PROMPT FECHADO — ADICIONAR A CATEGORIA “PERSIANAS” AO SISTEMA

OBJETIVO
Adicionar suporte à categoria “Persianas” no sistema existente de gestão para lojas de cortinas, persianas e decoração, reaproveitando os padrões visuais, componentes, regras e fluxos que já existem. A implementação deve ser incremental e isolada, sem alterar o comportamento atual das demais categorias.

REGRA PRINCIPAL — NÃO ALTERAR O QUE JÁ FUNCIONA
- Não redesenhar o sistema.
- Não mudar o layout geral, a navegação, os estilos, os tamanhos, os componentes ou os fluxos existentes.
- Não alterar telas, campos, cálculos, regras ou funcionalidades de Tecidos, Materiais e Acessórios, Kits ou pedidos de cortinas.
- Manter a identidade visual, espaçamentos, tipografia, botões, tabelas, ícones/emojis e comportamento já usados no sistema.
- Adicionar somente os elementos necessários para a nova categoria “Persianas”.
- Reutilizar a lógica atual de cadastro, margem, preço de venda, configuração de estoque, movimentações, importação e seleção de produtos sempre que compatível.
- Não criar um fluxo paralelo quando for possível estender o fluxo existente.
- Antes de alterar qualquer componente compartilhado, verificar se a mudança afetará outras categorias. Se afetar, implementar a regra de forma específica para Persianas.

1. NOVA CATEGORIA NO CATÁLOGO / PREÇOS

Adicionar uma nova aba chamada “Persianas” na tela de catálogo/preços, ao lado das abas existentes “Tecidos”, “Materiais e Acessórios” e “Kits”, mantendo o mesmo padrão visual e funcionamento das abas atuais.

O cadastro de uma persiana deve conter os campos:
- Código.
- Modelo da persiana (por exemplo: rolô, romana, horizontal, vertical, double vision ou outros modelos aceitos pelo sistema).
- Nome do produto.
- Coleção/linha (opcional).
- Cor ou referência (opcional).
- Unidade de cobrança fixa em m²; não oferecer outra unidade de cobrança para Persianas.
- Custo por m².
- Área mínima de cobrança (opcional).
- Largura máxima de fabricação (opcional).
- Altura máxima de fabricação (opcional).
- Fornecedor, seguindo o padrão atual do sistema.
- Foto do produto (opcional).

Regras do cadastro:
- Reutilizar o mecanismo atual de configuração de margem e cálculo do preço de venda.
- Reutilizar as configurações de estoque já existentes, incluindo estoque infinito ou estoque controlado, conforme as opções atuais do sistema.
- A unidade comercial/de cobrança das Persianas deve ser m².
- Manter o custo armazenado para cálculos internos, mas NÃO exibir coluna de custo na tabela inferior/listagem do catálogo.
- A tabela inferior deve seguir o padrão visual existente e apresentar informações adequadas à categoria, como código, modelo, nome, unidade (m²), área mínima quando aplicável, preço de venda, fornecedor, situação do estoque e ações.
- Não alterar as colunas ou o comportamento das tabelas das outras categorias.

2. IMPORTAÇÃO DE TABELAS DE FORNECEDORES

No fluxo atual de “Importar tabela”, adicionar “Persianas” como uma nova opção de categoria, mantendo o mesmo modal, layout e processo de importação existente.

Não redesenhar nem substituir o processo de importação. Apenas adaptar os campos de destino, o mapeamento e as validações quando a categoria selecionada for “Persianas”.

Campos de destino para Persianas:
- Código.
- Modelo.
- Nome do produto.
- Unidade de cobrança (m², quando fornecida; caso contrário, aplicar m² como unidade padrão da categoria).
- Custo por m².
- Área mínima de cobrança (opcional).
- Largura máxima (opcional).
- Altura máxima (opcional).
- Fornecedor, quando disponível no arquivo ou suportado pelo fluxo atual.

Regras da importação:
- Manter a seleção de arquivo, seleção/mapeamento de colunas, pré-visualização das linhas, seleção de registros e demais interações atuais.
- Permitir mapear as colunas do arquivo do fornecedor para os campos de destino, mesmo que os nomes das colunas sejam diferentes.
- Não exigir que todos os fornecedores usem o mesmo formato de planilha.
- Aplicar validações específicas para Persianas sem modificar as validações das demais categorias.
- Reutilizar a lógica atual de margem e preço de venda, sem criar uma regra paralela desnecessária.
- Os produtos importados devem ser salvos na categoria correta: “Persianas”.
- A importação deve respeitar as configurações atuais de estoque da categoria.
- Não adicionar nem remover campos do fluxo de importação das outras categorias.

3. PEDIDOS — CADASTRO DE PERSIANAS SOB MEDIDA

Ao criar ou editar um pedido, permitir selecionar o tipo de produto “Persiana”. A escolha de “Persiana” deve exibir somente os campos específicos necessários para esse tipo de produto, preservando o estilo visual e a estrutura do formulário existente.

IMPORTANTE:
- O formulário atual de pedidos de cortinas deve permanecer exatamente como está.
- Não remover, renomear, reposicionar ou modificar campos, imagens, cálculos ou comportamentos existentes no fluxo de cortinas.
- Os campos específicos de Persianas devem aparecer apenas quando o tipo de produto selecionado for “Persiana”.
- Reutilizar os tipos de abertura já existentes no sistema e suas imagens atuais. A imagem exibida deve corresponder ao tipo de abertura selecionado, seguindo o comportamento existente.

Campos para o pedido de Persiana:
- Nome do ambiente.
- Modelo da persiana.
- Produto/persiana cadastrada.
- Tipo de abertura, utilizando as opções e imagens já existentes.
- Local de instalação: parede ou teto.
- Largura em metros.
- Altura em metros.
- Quantidade.
- Observações (opcional).

Cálculo:
- Área real por unidade = largura × altura.
- Área faturável por unidade = área real, respeitando a área mínima de cobrança cadastrada para o produto, quando houver.
- Valor unitário = área faturável por unidade × preço de venda por m² do produto.
- Valor total do item = valor unitário × quantidade.

Validações:
- Validar largura e altura para que sejam maiores que zero.
- Se o produto tiver largura ou altura máxima de fabricação configurada, validar as medidas informadas contra esses limites.
- Se a área mínima de cobrança estiver configurada, aplicá-la ao cálculo da área faturável.
- Não adicionar folgas, acréscimos, descontos, fatores ou ajustes universais que não estejam previstos nas regras existentes ou explicitamente configurados.
- Usar o preço de venda calculado pela configuração atual de margem do sistema.
- Exibir os valores calculados de maneira clara, respeitando o padrão visual existente.

Componentes e acessórios:
- NÃO implementar nesta etapa novas regras de consumo, baixa automática, composição ou cálculo de componentes separados para Persianas.
- Materiais e acessórios separados devem continuar sendo cadastrados na categoria existente “Materiais e Acessórios”.
- A forma como esses componentes aparecem atualmente nos pedidos deve continuar funcionando exatamente como hoje.
- Não modificar a lógica atual de consumo de componentes para cortinas.

4. ESTOQUE — NOVA ABA “PERSIANAS”

Na tela de estoque, adicionar uma aba “Persianas” entre as abas “Materiais” e “Kits”, seguindo o mesmo padrão visual das abas existentes.

A nova aba deve permitir visualizar o estoque e registrar entradas e saídas de Persianas, reutilizando o mecanismo atual de movimentação e configuração de estoque.

A tabela de estoque de Persianas deve exibir informações adequadas à categoria, como:
- Código.
- Modelo.
- Nome da persiana.
- Unidade: m².
- Saldo/quantidade em estoque ou indicação de estoque infinito.
- Preço de venda.
- Fornecedor.
- Ações disponíveis.

IMPORTANTE:
- Não exibir coluna de custo na tabela inferior de estoque.
- O custo pode permanecer armazenado para cálculos internos e para os campos de movimentação em que já seja necessário.
- Respeitar a configuração de estoque infinito ou estoque controlado do produto.
- Não exigir movimentações de estoque para produtos configurados como estoque infinito.
- Não alterar as abas, tabelas, campos ou regras de estoque das categorias existentes.

5. FORMULÁRIO “REGISTRAR ENTRADA DE PERSIANAS”

Criar o formulário de entrada de estoque de Persianas seguindo o mesmo padrão visual e funcional do formulário atual de entrada de estoque, com os seguintes campos e comportamentos.

Identificação do produto — ORDEM OBRIGATÓRIA DOS CAMPOS:

1. Código da persiana:
   - Primeiro campo do formulário.
   - Campo digitável.
   - Permitir localizar um produto já cadastrado ou importado na categoria “Persianas”.

2. Nome da persiana:
   - Segundo campo do formulário.
   - Campo digitável e pesquisável.
   - Permitir localizar o mesmo produto pelo nome.

3. Modelo:
   - Campo preenchido automaticamente, de acordo com o produto identificado.
   - Não permitir que código, nome e modelo fiquem associados a produtos diferentes.

Comportamento de busca bidirecional:
- Ao digitar ou selecionar um código válido, preencher automaticamente o nome e o modelo correspondentes.
- Ao digitar ou selecionar o nome de uma persiana cadastrada, preencher automaticamente o código e o modelo correspondentes.
- Os dois campos de pesquisa devem apontar para o mesmo registro de produto.
- Se houver nomes semelhantes, exibir opções de seleção para que o usuário escolha o produto correto.
- Se o código ou nome não corresponder a nenhum produto cadastrado/importado, informar que o produto não foi encontrado; não criar automaticamente um produto novo dentro do formulário de entrada.
- Ao trocar o produto selecionado, atualizar todos os campos vinculados para evitar informações antigas ou divergentes.
- A busca deve considerar apenas produtos da categoria “Persianas”.

Demais campos da entrada:
- Quantidade de entrada em m².
- Custo de entrada por m², preenchido inicialmente com o custo cadastrado do produto. Permitir edição somente se isso for compatível com o padrão e as permissões atuais do sistema.
- Fornecedor, vinculado ao produto e ajustável apenas conforme o comportamento já permitido no sistema.
- Data da entrada, seguindo o padrão atual.

Regras da entrada:
- Não adicionar um campo de margem neste formulário; a margem deve continuar sendo configurada no cadastro/preços, conforme a lógica atual.
- Ao confirmar a entrada, somar a quantidade informada ao saldo do produto quando ele estiver configurado com estoque controlado.
- Registrar a movimentação no histórico de estoque conforme o mecanismo atual.
- Validar que a quantidade de entrada seja maior que zero.
- Não alterar automaticamente a margem nem o preço de venda ao registrar uma entrada, a menos que essa seja uma regra já existente e configurada no sistema.
- Para produtos configurados com estoque infinito, seguir o comportamento atual do sistema e não exigir saldo físico.

6. SAÍDAS DE ESTOQUE DE PERSIANAS

Permitir registrar saídas usando o mecanismo atual de movimentações:
- Selecionar a persiana cadastrada.
- Informar a quantidade de saída em m².
- Registrar a data e demais informações que o fluxo atual já exigir.
- Atualizar o saldo quando o estoque for controlado.
- Impedir saída superior ao saldo disponível, se essa for a regra usada pelo sistema.
- Registrar a movimentação no histórico.
- Respeitar estoque infinito conforme as regras atuais.
- Não modificar as regras de saída de Tecidos, Materiais ou Kits.

7. REGRAS DE CONSISTÊNCIA E INTEGRAÇÃO

- Persianas deve ser uma categoria própria, separada de Tecidos, Materiais e Acessórios e Kits.
- Produtos cadastrados manualmente ou importados devem ficar disponíveis nos fluxos correspondentes de pedidos e estoque.
- O código deve identificar corretamente o produto e não deve gerar duplicidades silenciosas. Se já existir um código igual na categoria Persianas, aplicar a validação de duplicidade já utilizada pelo sistema.
- A unidade de cobrança de Persianas é m².
- A área mínima e os limites de fabricação são opcionais e só devem ser aplicados quando estiverem configurados.
- O preço de venda deve seguir a lógica atual de margem do sistema.
- A configuração de estoque infinito ou controlado deve ser respeitada em todas as telas pertinentes.
- Não implementar nesta etapa consumo automático de tecidos, materiais, acessórios ou componentes para fabricar a persiana.
- Não afetar dados existentes, pedidos em andamento, históricos, produtos, fórmulas ou configurações de outras categorias.
- Preservar compatibilidade com os registros atuais e evitar migrações destrutivas.
- Manter o padrão responsivo e de acessibilidade já adotado pelo sistema.

8. TESTES OBRIGATÓRIOS ANTES DE CONCLUIR

A. Catálogo: cadastrar uma persiana manualmente; confirmar que a unidade de cobrança é m²; confirmar o cálculo do preço de venda usando a margem atual; confirmar que o custo não aparece na tabela inferior.
B. Importação: importar uma planilha de Persianas com nomes de colunas diferentes; confirmar o mapeamento de campos, a pré-visualização e a gravação na categoria correta; confirmar que as outras categorias continuam importando normalmente.
C. Pedido: criar um pedido de Persiana e validar área, área mínima, preço unitário e valor total; validar os limites de fabricação quando estiverem configurados; confirmar que a imagem de abertura acompanha a opção selecionada; confirmar que o formulário de cortinas continua exatamente como antes; confirmar que os componentes e acessórios continuam aparecendo nos pedidos como atualmente.
D. Entrada de estoque: confirmar a ordem dos campos (Código, Nome e Modelo); digitar um código e verificar o preenchimento automático de nome e modelo; pesquisar pelo nome e verificar o preenchimento automático de código e modelo; testar nomes semelhantes e produto não encontrado; confirmar a soma correta da quantidade ao saldo e o registro no histórico.
E. Saída de estoque: confirmar a atualização do saldo e o registro no histórico; confirmar o comportamento de estoque infinito e controlado.
F. Regressão: testar os fluxos atuais de Tecidos, Materiais e Acessórios, Kits, pedidos de cortinas, importação e estoque; confirmar que nenhum layout, campo, cálculo ou comportamento existente foi alterado.

INSTRUÇÃO FINAL
Implemente somente as alterações descritas neste prompt. Antes de finalizar, revise os componentes compartilhados e os fluxos existentes para garantir que a nova categoria “Persianas” não cause alterações colaterais. Não faça melhorias extras, refatorações gerais ou mudanças visuais não solicitadas. Se alguma regra técnica do sistema atual impedir uma implementação exatamente como descrita, preserve o comportamento existente e informe claramente a limitação, sem alterar outras categorias para contorná-la.

## Decisões posteriores do dono (2026-12-12)
- A persiana aparece na proposta.
- A persiana dá baixa automática no estoque (isto é sobre o estoque da própria persiana; o item "Componentes e acessórios" acima continua valendo: nenhuma baixa automática de componentes separados).
