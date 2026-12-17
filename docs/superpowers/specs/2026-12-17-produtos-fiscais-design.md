# Produtos fiscais (parte 2 da NF-e) — design

Data: 17/12/2026 · Aprovado pelo dono ("pode seguir"). Pedido do irmão do dono (itens 6, 7 e 8 do texto dele).
Parte 2 de 4 (1 Configuração Fiscal · 2 Produtos fiscais · 3 Nota a partir do pedido · 4 Emissão real da NF-e).

## Por quê
A NF-e precisa da classificação fiscal de cada produto vendido (NCM, CFOP, origem, CST/CSOSN, PIS, COFINS...).
O cadastro comercial (materiais, tecidos, persianas do estoque) continua como está; o cadastro fiscal é separado e
lista só o que aparece na nota: a cortina pronta, cada modelo de persiana e o que for vendido avulso.

Decisão do dono (17/12): a cortina instalada sai **dividida nas duas notas** — a peça na NF-e, a instalação na NFS-e.
Para a parte 3: o campo do pedido "Mão de Obra / Instalação" vai para a NFS-e; cortinas, persianas e acessórios vão para a NF-e.

## Regra de ouro
**Nenhum código ou alíquota vem preenchido.** O sistema só confere o formato e se o código está na tabela oficial.
A classificação é do contador: o produto só fica ✔ depois de alguém marcar "Classificação conferida pelo contador".

## O que muda
1. Em **Configurar NF-e**, depois de "Dados da emissão", seção **Produtos fiscais** com o resumo
   ("3 produtos · 2 pendentes") e o botão **Gerenciar produtos fiscais**, que abre a área nova (com "← Voltar").
2. Lista: produto, tipo (Cortina / Persiana / Avulso), NCM, CFOP, situação. Botões "Editar" e, só no avulso, "Excluir".
   Botão "+ Novo produto fiscal".
3. Produtos automáticos (criados ao abrir a área e ao abrir Configurar NF-e, sem duplicar):
   - **Cortina sob medida** (sempre existe, não pode excluir);
   - **Persiana \<Modelo\>** para cada modelo distinto do cadastro de persianas (`db.persianas[].modelo`, chave igual a
     `ModelosCortinaCore.chaveModeloPersiana`). Modelo novo aparece sozinho. Se um modelo some do cadastro, o produto fica
     (marcado "nenhuma persiana com este modelo") — preserva o histórico.
   - Nome do modelo em "Título" (ROLÔ → Persiana Rolô).
   - Uma persiana do estoque herda o produto pelo modelo: não há vínculo a fazer à mão.
4. Persiana pode **usar o cadastro de outro produto** ("Usar a classificação de: …") quando a classificação for a mesma.
   Aí não pede os códigos dela; a situação é a do produto usado. Só um nível (não pode apontar para quem já aponta).
5. Avulso: nome, descrição, e opcionalmente o material do estoque ao qual ele corresponde (para a parte 3 reconhecer o
   item avulso no pedido). Um material só pode estar ligado a um produto.
6. Campos de cada produto (formulário de edição):
   - Descrição na nota (até 120), unidade comercial (até 6, ex.: UN, M2) e unidade tributável (opcional, se diferente);
   - NCM (8 dígitos) · CEST (7 dígitos, opcional);
   - Origem da mercadoria (tabela oficial 0–8);
   - CFOP dentro do estado (4 dígitos, começa com 5) e fora do estado (4 dígitos, começa com 6);
   - ICMS: **CSOSN** quando o regime é MEI ou Simples Nacional; **CST** quando é Simples com excesso de sublimite ou
     Regime Normal. Sem regime nos dados fiscais: aviso e o produto fica pendente.
     - CSOSN 101 e 201: % de crédito do Simples. CST 00, 10, 20, 51, 70, 90: % de ICMS. CST 20 e 70: % de redução da base.
     - Códigos com substituição tributária (CSOSN 201/202/203, CST 10/30/70) mostram o aviso
       "Os valores da substituição tributária são informados na emissão" (parte 3).
   - IPI (caixa "Este produto tem IPI"): CST IPI (tabela oficial), código de enquadramento (3 dígitos) e % (CST 00, 49, 50, 99);
   - PIS e COFINS: CST (tabela oficial de saída: 01–09, 49, 99); % para 01 e 02; R$ por unidade para 03;
   - IBS/CBS (Reforma Tributária, opcional): CST (3 dígitos) e classificação tributária cClassTrib (6 dígitos).
     Se preencher um, precisa dos dois. Alíquotas de IBS/CBS ficam para a parte 3.
   - Campos de alíquota só aparecem quando o código escolhido pede.
7. Situação de cada produto:
   - **⚠ Pendente** — falta algum campo obrigatório ou há formato errado (a lista do que falta aparece no formulário);
   - **⏳ Falta conferir** — tudo preenchido, ninguém marcou a conferência;
   - **✔ Conferido** — marcado por \<usuário\> em \<data\>. Mudou algum campo fiscal depois → volta para "Falta conferir".
   - A marcação só fica disponível quando não há pendências.
8. Cartão "Configurar NF-e" (início da aba): se a natureza está ok mas há produtos não conferidos, mostra
   "⚠ N produto(s) fiscal(is) sem conferência".

## Onde fica
`sc_empresa.produtos_fiscais = { itens: [ ... ] }` (junto da empresa: vai no backup e na sincronização como hoje).
Cada item: `id` ('cortina' · 'pers:<CHAVE>' · 'av:<número>'), `tipo`, `chave` (persiana), `nome`, `descricao`, `unidade`,
`unidade_trib`, `ncm`, `cest`, `origem`, `cfop_interno`, `cfop_externo`, `icms_cod`, `icms_aliq`, `icms_red_bc`, `cred_sn`,
`ipi` {`usa`, `cst`, `enq`, `aliq`}, `pis_cst`, `pis_aliq`, `cofins_cst`, `cofins_aliq`, `ibscbs_cst`, `cclasstrib`,
`usa_produto` (persiana), `material_id` (avulso), `conferido` {`por`, `em`, `assinatura`} | null.

## Fora desta parte
Cálculo de tributos, montar a nota a partir do pedido, agrupamento, ST com valores, alíquotas de IBS/CBS (parte 3);
transmissão à SEFAZ (parte 4). Nenhuma mudança em pedidos, estoque, persianas ou modelos.

## Abordagens consideradas
- **Escolhida:** produtos derivados do cadastro de persianas, sincronizados ao abrir a tela (sem gatilho no cadastro de
  persianas) — não mexe no estoque e nunca duplica.
- Gatilho ao salvar persiana no estoque: espalharia código fiscal pelo estoque, que o pedido diz para não alterar.
- Tabela de NCM embutida: grande, desatualiza; o contador digita o NCM.

## Calls do implementador (minhas)
Rótulos das tabelas oficiais escritos por extenso curto; ordem da lista: Cortina, Persianas (A–Z), Avulsos (A–Z).
