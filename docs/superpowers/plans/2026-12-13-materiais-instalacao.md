# Configurar Modelos — aba "Materiais de Instalação" — design curto + plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Pedido do dono (2026-12-13), resumo fiel:** dentro da mesma janela "Configurar Modelos" (sem novo botão/tela), segunda aba **"Materiais de Instalação"** ao lado da aba existente, que passa a se chamar **"Modelos de Cortinas"** e continua exatamente como está. Para cada opção de Material de Instalação que já existe no pedido (Trilho Motorizador, Trilho Suíço Duplo, Trilho Suíço Duplo Com Espaço, Trilho Suíço Simples, Trilho Suíço Triplo, Varão Alumínio Comum, Varão Suíço/Wave) um campo para escolher o **produto padrão do estoque**, com o mesmo seletor pesquisável (nome ou código). No pedido: ao escolher o Material de Instalação, o sistema pega o produto padrão, o **preço por metro** do estoque e calcula pelo **largura** da cortina; produto, quantidade em metros, preço por metro e total entram em **Materiais e Acessórios**. Preço/cadastro atualizados no estoque valem para os próximos pedidos. O usuário pode ajustar material ou quantidade no pedido sem mudar a configuração. Salvo por empresa. Não alterar o layout além da nova aba e seus campos.
**Base:** branch `feat/modelos-cortina` (PR #50, ainda sem merge) — este trabalho vai em cima dela.

## Decisões minhas (o dono pode corrigir)
- **Opções listadas:** todos os kits de fixação (`ehKitFixacao`) — os 7 padrão e qualquer outro criado pela empresa —, na ordem do campo do pedido.
- **Convive com a composição do kit:** o kit de fixação continua lançando os itens da composição dele (linhas "fixação", como hoje); o produto padrão desta aba entra como mais uma linha com o selo **"instalação"**. A janela avisa "este kit já tem itens na composição" quando houver, para o dono não lançar o trilho duas vezes.
- **Quantidade:** 1 × largura do ambiente (m), por ambiente de cortina calculado com aquele Material de Instalação (persianas não usam), somada por produto entre ambientes; metros com 2 casas. **Preço:** `preco` de venda do material no momento do cálculo (pedidos salvos guardam o preço com que foram calculados, como os outros itens). Material com unidade diferente de `m` → linha com aviso "unidade do produto não é metro — confira".
- **Quando refaz:** igual às linhas "modelo" — ao calcular, ao trocar o Material de Instalação, a largura, ou remover o ambiente.
- **Ajustes à mão:** o mesmo mecanismo das linhas "modelo" (quantidade editada e linha excluída ficam valendo; o botão "↺ Refazer acessórios do modelo" passa a se chamar "↺ Refazer acessórios automáticos" e limpa os ajustes dos dois tipos). Trocar o material de uma linha à mão = excluir a automática e lançar a outra à mão.
- **Dados:** `sc_modelos_cortina` ganha `instalacao: { [kitId]: { produto_id } }` (mesma chave, mesmo backup); produto excluído → "produto não encontrado" no campo e nenhuma linha.

## Global Constraints
- Aba "Modelos de Cortinas" e o resto do sistema sem mudança visual ou funcional (além do texto do botão "Refazer").
- Vanilla JS sem build; textos em português; nenhuma biblioteca nova.
- `?v=20261230a` em todas as páginas da raiz (e `js/nfse-emissao.js`, `tests/e2e/nfse-diagnostico.spec.js`).
- Manter fim de linha (git `core.autocrlf=true`; sem Python — Node/Edit); specs e2e novos em CRLF; relógio fixo; sem rede real.
- Nenhuma baixa ao calcular. Atualizar `FUNCIONALIDADES_SCTECH.txt`. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

### Task única
**Onde:** `js/modelos-cortina.js` (janela; abas no padrão de abas do sistema), `js/modelos-cortina-core.js` (normalizar a nova parte da config; `linhasInstalacao({ ambientes, cfg, kits, materiais })`), `js/app.js` (`recalcularItensModelo`, `recalcularItensFixacao`, `renderItensPedido` — selo "instalação" e aviso de unidade, botão Refazer, ajustes, salvar/carregar pedido).
**Testes:** unitário (quantidade = largura, soma entre ambientes, produto ausente, unidade ≠ m, kit sem configuração); e2e `materiais-instalacao.spec.js`: aba nova ao lado de "Modelos de Cortinas" (primeira aba igual); pesquisar e escolher produto por opção; salvar/reabrir; pedido 3,00 m com "Trilho Suíço Simples" → 3,00 m × preço/m = total; trocar o Material de Instalação troca a linha; largura nova refaz; preço do material alterado no estoque vale no próximo pedido (o salvo mantém); ajuste manual sobrevive ao recálculo; Refazer limpa; composição do kit continua lançando as linhas "fixação"; backup leva; regressão: modelos-cortina-config, modelos-cortina-pedido, kits-fixacao, quatro-ajustes, persianas-pedido, pedido-busca-item.
