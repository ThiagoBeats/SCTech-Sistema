# Categoria "Persianas" — design curto + plano por entrega

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Pedido do dono (2026-12-12):** prompt fechado "ADICIONAR A CATEGORIA PERSIANAS AO SISTEMA" (catálogo, importação, pedido sob medida por m², estoque com entrada/saída, sem mexer no que já funciona). Texto integral: `docs/superpowers/specs/2026-12-12-persianas-pedido.md`.
**Decisões do dono (2026-12-12):** a persiana **aparece na proposta** e **dá baixa automática** no estoque.

## Decisões minhas (o dono pode corrigir)
- **Dados:** lista própria `db.persianas` (chave `sc_pers`), registro `{ id, referencia (código), modelo, nome, colecao, cor, unidade:'m²', preco_custo (R$/m²), preco (venda R$/m²), area_minima|null, largura_max|null, altura_max|null, fornecedor_id, fornecedor_nome, imagem, estoque_atual (m²), min_estoque, estoque_infinito }` — mesmo formato dos materiais (saldo numérico), mais foto como o tecido.
- **Modelos:** lista padrão `Rolô, Romana, Horizontal, Vertical, Double Vision, Painel, Celular, Outro` (campo de texto com sugestões — o dono pode digitar outro).
- **Margem/preço:** os mesmos cartões de configuração do cadastro (`renderCartoesConfig`, `_CFG_ABAS` ganha `pers`), sem regra nova.
- **Código:** duplicidade dentro de Persianas como nos outros cadastros; `donoDoCodigo`/importador passam a enxergar Persianas para não haver código igual entre categorias.
- **Pedido:** cada ambiente ganha `produto_tipo` (`'cortina'` padrão, que é o que todo ambiente antigo é) ou `'persiana'`. Ambiente persiana guarda `a.persiana = { persianaId, nome, modelo, abertura, local_instalacao, largura, altura, quantidade, area_real, area_faturavel, preco_m2, valor_unit, total }`, `a.tecidos = []` e `a.total_material = total` — assim os totais e telas que já somam `total_material` continuam certos. O formulário de cortina não muda; ao escolher "Persiana" o mesmo cartão de ambiente mostra só os campos da persiana.
- **Abertura na persiana:** as mesmas opções A–H e as **imagens estáticas** de `images/Aberturas/` (o desenho animado com pregas é de cortina e não é usado na persiana).
- **Baixa automática:** no mesmo momento em que o pedido já baixa tecidos e materiais (`realizarBaixaEstoque` ao mudar o status), baixa a **área real × quantidade** (m² que sai do estoque; a área mínima é só cobrança). Estoque infinito não baixa. Marca `baixa_pers_realizada` (não baixa duas vezes).
- **Saída manual:** não deixa sair mais do que o saldo (como a baixa de tecido).
- **Onde a persiana aparece:** proposta, OS/PCP, kanban, NFS-e (linha "Persiana {modelo} {ambiente} — L m × A m — {qtd} un — R$"), custo do pedido no Financeiro (custo m² × área faturável × qtd). Fora desta etapa: carrinho/pedido de compra de persiana, dashboards por produto, estoque futuro.

## Entregas (cada uma vira um PR)
1. Cadastro no catálogo (aba Persianas) + dados, backup, permissões, código único.
2. Importação de tabela de fornecedor para Persianas.
3. Estoque: aba Persianas, entrada (Código → Nome → Modelo, busca nos dois sentidos), saída, histórico, consulta.
4. Pedido: ambiente do tipo Persiana (cálculo por m², área mínima, limites), proposta/OS/kanban/NFS-e/custo e baixa automática.

## Global Constraints
- Não alterar telas, campos, cálculos ou comportamentos de Tecidos, Materiais, Kits e pedidos de cortina; nenhum redesenho; reutilizar componentes e estilos existentes.
- Vanilla JS sem build; textos em português; nenhuma biblioteca nova.
- Unidade das Persianas sempre `m²`; a tabela inferior (catálogo e estoque) **não mostra custo**.
- Área mínima e limites de fabricação só valem quando configurados; nenhum acréscimo/folga/fator que não esteja configurado.
- Dados antigos e backups antigos continuam válidos (sem `persianas` → lista vazia); nada destrutivo.
- `?v=` sobe uma vez por entrega (entrega 1: `20261224a`, depois `20261225a`, `20261226a`, `20261227a`).
- Manter fim de linha (git `core.autocrlf=true`); specs e2e novos em CRLF; relógio fixo; sem rede real.
- Atualizar `FUNCIONALIDADES_SCTECH.txt`. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. Regressão nas outras categorias (catálogo, importação, estoque, pedido de cortina) por mudança em função compartilhada.
2. Pedidos antigos (sem `produto_tipo`) e backups antigos.
3. Duplicidade de código entre categorias e no lote importado.
4. Estoque infinito × controlado em todas as telas e na baixa automática (sem baixa dupla ao voltar/avançar status).
5. Totais do pedido, proposta e NFS-e com ambientes misturados (cortina + persiana).

---

### Entrega 1 — Task única: aba "Persianas" no catálogo
**Onde:** `catalogo.html` (abas ≈ l.21-23, painéis l.27/125/223), `js/app.js`: `db` (≈295-330), `_DB_CHAVE_CAMPO` (≈333), `_dbPares` (≈448-480), backup `_dadosExportacao` (≈9026) e `importarDados` (≈9083-9170), `mostrarTabCatalogo` (≈14651) e `lembrarAbaAoRecarregar(... ['tecidos','materiais','kits'])` (≈14331-14450), `_CFG_ABAS`/`renderCartoesConfig`/`_cfgVenda` (≈6793-6945), `donoDoCodigo` (≈6741), `menuAcoesHtml` (≈4730), `previewFotoCatalogo`/`_resizeImageBase64` (≈3256), `MODULOS_PERMISSAO` (l.6-60).
**Fazer:** aba "Persianas" depois de Kits com formulário (Código, Modelo, Nome, Coleção/linha, Cor/referência, Unidade fixa "m²" só leitura, Custo por m², Área mínima, Largura máx., Altura máx., Fornecedor, Foto, cartões de margem/estoque como os outros); salvar/editar/excluir/selecionar como Materiais; tabela: Código, Modelo, Nome, Unidade (m²), Área mín., Preço (R$/m²), Fornecedor, Estoque (saldo m² ou ∞), Ações (Editar, Excluir) — sem custo; busca/ordenação como os outros. Backup leva e restaura `persianas`. Permissões: `catalogo.persianas` e `estoque.persianas` (herdam o nível do módulo). `donoDoCodigo` olha também Persianas.
**Testes:** unitário do que for núcleo puro (ex.: `js/persianas-core.js` com `normalizarPersiana`, `validarPersiana`); e2e `tests/e2e/persianas-catalogo.spec.js`: cadastrar com margem → preço de venda certo; unidade m²; sem coluna de custo; código repetido recusado (inclusive código de tecido/material); editar; infinito × controlado; backup exporta/importa; abas Tecidos/Materiais/Kits iguais (snapshot das colunas).

### Entrega 2 — Task única: "Importar tabela" para Persianas
**Onde:** `js/importador-ui.js` (`_impPasso2HTML` ≈542-575, `_IMP_PAPEIS` ≈588, `_IMP_PAPEIS_KIT` ≈604, `_impPasso3HTML` ≈784, `_impColetarItens` ≈1106, `_impPrepararConferencia` ≈1145, `_impGravar` ≈1805-1900 com rollback, `_impSalvarSnapshot`/desfazer ≈1789-1940), `js/importador-core.js` (`sugerirTipoAba` ≈252, `sugerirMapeamento` ≈240, `CAMPOS_DO_IMPORTADOR` ≈534, `indexarExistentes` ≈434, `indexarCodigosOcupados` ≈1146, `validarDecisoes*` ≈721-800, `aplicarImportacao` ≈548, `desfazerImportacao` ≈664, `UNIDADES_VALIDAS`).
**Fazer:** tipo de aba "Persiana" no passo 2; papéis: Código, Modelo, Nome, Unidade (só aceita m²/m2/metro quadrado; vazio → m²; outra unidade → problema "Persiana é cobrada por m²"), Custo por m², Área mínima, Largura máx., Altura máx., Fornecedor; sugestão automática de colunas por nome; conferência com novos/atualizados/conflitos/problemas; gravar em `db.persianas` com a margem e o modo de estoque escolhidos; desfazer e rollback incluem Persianas; códigos ocupados contam as quatro categorias. Tecido/material/kit sem nenhuma mudança.
**Testes:** unitário (`tests/importador-core.test.js`): sugestão de papéis com cabeçalhos variados ("Cód.", "Descrição", "Valor m²", "Mín. cobrança"), unidade inválida vira problema, aplicar/desfazer persianas. e2e `importacao-persianas.spec.js`: planilha com nomes de coluna diferentes → mapeamento → pré-visualização → grava em Persianas com preço pela margem; specs de importação existentes inalterados e verdes.

### Entrega 3 — Task única: estoque de Persianas
**Onde:** `estoque.html` (abas l.21-24; formulários de entrada de tecido l.35-73 e material l.103-148), `js/app.js`: `mostrarTabEstoque` (≈7185), `salvarEntradaMaterial`/`_aplicarEntradaMaterial` (≈14678-14697), `registrarMovimento` (≈1592), `confirmarAjuste` (≈6560), `confirmarBaixa` (≈6288, valida saldo), `renderEstoqueMateriais` (≈14990), `_consultaItens`/`renderConsultaEstoque` (≈14742-14884, select `#consulta-tipo`), `_renderHistPage` (≈7098) + `#hist-filtro-tipo`, `temEstoqueInfinito` (≈5462), alertas de mínimo (≈5240-5260).
**Fazer:** aba "Persianas" entre Materiais e Kits; cartão **"Registrar entrada de persianas"** com campos nesta ordem: 1) **Código** (digitável, lista de sugestões), 2) **Nome** (digitável e pesquisável), 3) **Modelo** (preenchido, só leitura), Quantidade (m²), Custo por m² (pré-preenchido com o cadastrado, editável como na entrada de material), Fornecedor (do cadastro), Data. Busca nos dois sentidos aponta para o mesmo registro; nomes parecidos → lista para escolher; não encontrado → mensagem, nunca cria produto; trocar produto limpa os campos ligados; só Persianas. Sem campo de margem; entrada **não** muda margem/preço (só o custo, se editado, segue a regra que a entrada de material já usa — o implementador confere e documenta). Infinito: entrada não exige saldo (como hoje). Saída: "Registrar saída" por linha (quantidade m², data, motivo) — recusa acima do saldo; histórico com tipo "Persiana"; tabela: Código, Modelo, Nome, Unidade m², Saldo (ou ∞), Preço, Fornecedor, Ações — sem custo; Consulta de estoque com filtro "Persianas"; alerta de mínimo como materiais.
**Testes:** e2e `persianas-estoque.spec.js`: ordem dos campos; código → nome/modelo; nome → código/modelo; nomes parecidos; não encontrado; entrada soma saldo e grava histórico; saída baixa e grava; saída acima do saldo recusada; infinito; sem coluna de custo; specs de estoque existentes verdes.

### Entrega 4 — Task única: persiana no pedido + proposta/OS/NFS-e/custo + baixa automática
**Onde:** `js/app.js`: `adicionarAmbiente` (≈7467), `renderAmbientes` (≈7364; abertura ≈7439, imagem ≈7458), `syncAmbientesFromDOM` (≈7303), `calcularAmbiente` (≈7591), `atualizarTotalPedido` (≈7831), `salvarPedido` (≈7875), `carregarPedidoParaEdicao` (≈8103), `normalizarAmbientes` (≈3934), `realizarBaixaEstoque`/`realizarBaixaTecidos`/`realizarBaixaMateriais` (≈4151-4198), `moverStatus` (≈4327-4350), `_htmlOS` (≈8721-8755), `_htmlProposta` (≈8902-8931), kanban (≈8232-8361), `itensCompraDoPedidoVenda` (≈11440 — ignorar persiana), `pedidoQueUsaTecido` (≈3371/3461 — persiana em uso bloqueia excluir do catálogo, mesma regra); `js/financeiro-core.js` `tecidosDoPedido`/`custoSnapshotPedido` (≈78-91); `js/nfse-dps-core.js` (≈62-110 `valorDoAmbiente`, `discriminacao`); `js/fiscal-core.js` (≈239); `js/cortina-desenho.js`/`urlDesenhoCortina` (≈7223) só para cortina.
**Fazer:**
- No cartão do ambiente, seletor **Tipo de produto: Cortina | Persiana** (padrão Cortina; ambientes antigos sem `produto_tipo` = Cortina). Cortina: tudo exatamente como hoje. Persiana: Nome do ambiente, Modelo (filtra a lista), Produto (persianas cadastradas), Tipo de abertura (A–H com a imagem estática correspondente de `images/Aberturas/`), Local de instalação (Parede/Teto), Largura (m), Altura (m), Quantidade, Observações.
- Cálculo (núcleo puro `js/persianas-core.js`, `calcularItemPersiana({ largura, altura, quantidade, produto })` → `{ ok, area_real, area_faturavel, valor_unit, total, erros }`): área real = L × A; faturável = max(área real, área mínima) quando houver; unitário = faturável × preço/m²; total = unitário × qtd; largura/altura > 0; acima da largura/altura máx. → erro "Medida acima do limite de fabricação (máx. X m)". Valores e erros mostrados no resumo do ambiente (`renderAmbienteBreakdown`).
- Totais: `a.total_material = total` e `a.tecidos = []`; totais do pedido, proposta e NFS-e somam certo com ambientes misturados.
- Proposta e OS: bloco da persiana (ambiente, modelo, produto, abertura com imagem estática, local, L × A, qtd, área faturável, valor) no lugar do desenho/tecidos da cortina; ambiente de cortina igual a hoje.
- NFS-e (`discriminacao`): linha `Persiana {modelo} {ambiente} — {L} m × {A} m — {qtd} un — R$ {total}`; `fiscal-core` idem.
- Financeiro: custo da persiana = preço_custo/m² × área faturável × qtd no custo do pedido.
- Baixa automática: `realizarBaixaPersianas(ped)` dentro de `realizarBaixaEstoque` — área real × qtd por produto controlado (infinito não baixa), movimento 'Baixa Pedido' tipo persiana, `baixa_pers_realizada`, sem baixa dupla; saldo insuficiente segue o que a baixa de material faz hoje (o implementador confere e documenta).
- Componentes/acessórios do pedido (`itens[]`) continuam como hoje.
**Testes:** unitário `tests/persianas-core.test.js` (área, área mínima, limites, total, arredondamento); `tests/nfse-dps-core.test.js` com ambiente persiana; financeiro-core custo. e2e `persianas-pedido.spec.js`: pedido com cortina + persiana (totais, proposta, OS), área mínima, limite de fabricação, imagem de abertura acompanha a opção, baixa automática ao mudar o status (controlado baixa; infinito não; sem baixa dupla), pedido antigo abre igual; specs de pedido/proposta/OS/NFS-e/kanban existentes verdes.
