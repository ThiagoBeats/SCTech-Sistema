# Pacote de atualizações (dono, 2026-11-30) — design curto + plano por entrega

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Pedido do dono (2026-11-30)** — dez itens; decisões:
- **Comissões (opção A do dono):** Vendedores/Arquitetos passa a ser só cadastro + registro das comissões (sem registrar pagamento nem status de pagamento). O pagamento ao vendedor é lançado em Financeiro › Lançamentos (conta a pagar, categoria "Comissões").
- **Certificado digital (minha proposta, não corrigida):** campo em Dados da Empresa para anexar o A1 (.pfx/.p12) e a senha; o sistema confere se arquivo e senha combinam e mostra CNPJ, titular e validade; a **senha não é guardada**; o arquivo fica reservado para ser enviado ao servidor Node.js (a emissão real acontece lá).
- **Cliente sincronizado (minha proposta):** nome, telefone, e-mail e documento sincronizam em todo o sistema; o endereço de medição/instalação só volta ao cadastro do cliente quando era o mesmo endereço dele.

## Entregas (cada uma vira um PR)
1. **Ajustes rápidos** (esta): DRE/relatórios com grupos e subgrupos destacados e em MAIÚSCULAS; relatório/PDF/imprimir da DRE e do Fluxo abrindo na própria tela (janela do sistema `abrirDocModal`, como os outros PDFs), não em outra aba; categorias reais no "Importar nota/boleto" (entrada/saída); cidade obrigatória e sempre visível em cliente, agendar medição e agendar instalação; "Emitir nota" puxa tomador com endereço completo (rua, número, bairro, cidade, UF, CEP).
2. Leitura automática de boleto e guias de imposto (CNPJ/CPF e nome do beneficiário, vencimento, valor, número).
3. Cliente sincronizado no sistema todo.
4. NF-e anexada aos pedidos de compra.
5. Vendedores/Arquitetos: sem pagamento; busca por nome, filtros por período e status do pedido, relatório em PDF.
6. Certificado digital em Dados da Empresa.

## Global Constraints
- Vanilla JS sem build; textos em português; layout atual mantido (só o que o item pede muda).
- `?v=` sobe uma vez por entrega (entrega 1: `20261212a`).
- Manter fim de linha (git `core.autocrlf=true`); specs e2e novos em CRLF; relógio fixo; sem rede real.
- Atualizar `FUNCIONALIDADES_SCTECH.txt`.
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

### Entrega 1 — Task única: ajustes rápidos
**Files:** `css/style.css`, `js/fin-dre.js` (impressão/PDF/Excel), `js/fin-fluxo.js` (relatórios), `js/app.js` (importar nota/boleto `cpm-categoria` ~16428/16563, formulário do cliente, agendar medição/instalação, `abrirDocModal` ~8504), `js/fiscal-core.js` / `js/fin-notas.js` (tomador), `FUNCIONALIDADES_SCTECH.txt`; e2e `tests/e2e/pacote-dez-e1.spec.js` + ajuste dos specs que esperavam `window.open`.
- **DRE destacada:** linhas de grupo e subgrupo (tela da DRE, relatórios AV/AH, impressão/PDF) com fundo mais forte que o atual (grupo mais forte que subgrupo; ambos claramente diferentes das categorias, nos temas claro e escuro) e rótulo em MAIÚSCULAS (`text-transform: uppercase` na tela/impressão; no Excel o texto do grupo/subgrupo vai em maiúsculas).
- **Na própria tela:** "Imprimir" e "PDF" da DRE, dos relatórios AV/AH e dos relatórios do Fluxo abrem o documento em `abrirDocModal` (mesma janela dos outros PDFs do sistema, com os botões dela), não em nova aba/janela. Nada de `window.open` nesses caminhos.
- **Importar nota/boleto:** o campo Categoria lista as categorias reais (`db.fin_categorias`, ativas): saídas quando é pagamento (o caso atual) e entradas quando o modal for usado para recebimento; grava `categoria_id` (e mantém `categoria` legado coerente quando a categoria escolhida tiver código antigo correspondente, p.ex. Impostos → 'imposto' para o mês de referência continuar funcionando).
- **Cidade obrigatória:** cliente (cadastro/edição), agendar medição e agendar instalação (novo e editar/reagendar) não salvam sem Cidade — mensagem "Informe a cidade." e foco no campo; listas/cartões/agenda mostram a cidade sempre que houver (cliente "endereço — Cidade/UF" já existe; conferir medição, instalação, rotas e agenda).
- **Emitir nota:** `dadosNotaDoPedido` preenche tomador com nome, CPF/CNPJ, rua, número, complemento, bairro, cidade, UF, CEP e e-mail a partir do cadastro do cliente (partes de endereço), com fallback para o endereço da instalação do pedido; e2e confere os campos preenchidos na janela.
- e2e: classes/estilo dos grupos (cor de fundo diferente das categorias e uppercase); clicar PDF/Imprimir não chama `window.open` e mostra a janela do documento; categorias do importar = categorias de saída ativas (inclui uma criada pelo usuário); salvar cliente/medição/instalação sem cidade bloqueia com a mensagem; emitir nota mostra cidade/UF/CEP do cliente.
