# Materiais de Instalação v2 (trilho/varão + suportes + ponteira por opção) — design

Data: 15/12/2026 · Entrega 3 de 4 do pedido de 15/12 · Aprovado pelo dono ("pode seguir").

## Por quê
O suporte depende do trilho/varão, não da prega. Hoje ele está em Modelos de Cortinas e é contado por tecido
(cortina dupla conta suportes em dobro). O dono quer configurar tudo que é da instalação em "Materiais de Instalação"
e deixar em Modelos de Cortinas só o que depende do modelo.

## O que muda
1. **Aba Materiais de Instalação** (janela Configurar Modelos): para cada opção de instalação (os kits de fixação já
   listados hoje — Trilho Motorizador, Trilho Suíço Duplo, Duplo com Espaço, Simples, Triplo, Varão Alumínio Comum,
   Varão Suíço/Wave), os campos, todos com o seletor pesquisável já existente:
   - Trilho ou varão padrão (o campo que já existe);
   - Suporte de teto padrão;
   - Suporte de parede padrão;
   - Ponteira padrão;
   - Espaçamento entre suportes (cm).
2. **Aba Modelos de Cortinas**: saem Suporte (Teto), Suporte (Parede) e Espaçamento entre suportes. Ficam rodízio,
   terminal, corda, espaçamento entre rodízios e "Utiliza corda". O cartão Trilho Motorizado continua.
3. **Pedido** (ao calcular a cortina), por ambiente de cortina calculado com opção de instalação configurada:
   - trilho/varão: quantidade = largura (m) — como hoje;
   - suporte do local do ambiente (Teto → suporte de teto; Parede → suporte de parede): quantidade =
     arredondar para cima(largura × 100 ÷ espaçamento) + 1 (mesma conta de hoje, com o mesmo cuidado de arredondamento);
     sem espaçamento ou sem suporte configurado: nada;
   - ponteira: 2 por ambiente;
   - tudo somado por produto entre os ambientes; preço = preço do estoque; linhas na seção Materiais e Acessórios
     com origem 'instalacao' (as mesmas de hoje); ajustes manuais no pedido continuam valendo (chave 'i:<materialId>').
   - Suporte e ponteira contam **uma vez por ambiente**, não por tecido.
   - Os acessórios do modelo (rodízio, terminal, corda) continuam por tecido, como hoje, mas sem suporte.
4. Campo vazio não puxa nada. Persianas não entram.

## Dados
- Mesmo texto gravado `sc_modelos_cortina` (já no backup). `instalacao: { [kitId]: { produto_id, suporte_teto_id,
  suporte_parede_id, ponteira_id, esp_suporte_cm } }` — ids nulos/ausentes = desligado; espaçamento vazio ou ≤ 0 = sem suportes.
- Configuração antiga `{ produto_id }` continua válida (só o trilho).
- Kit com só suporte/ponteira (sem trilho) também vale.
- `suporte_teto_id`, `suporte_parede_id`, `esp_suporte_cm` gravados nos modelos de cortina: **ignorados** daqui em diante,
  sem migração automática (um modelo de prega não corresponde a uma opção de instalação). O dono configura uma vez na aba nova.
- Pedidos já gravados não mudam até um novo cálculo.

## Abordagens
- **Escolhida:** suportes, espaçamento e ponteira por opção de instalação, contagem por ambiente.
- Descartada: manter o espaçamento no modelo — o dono pediu só regras que dependem do modelo lá.
- Descartada: migrar os suportes antigos — não há correspondência modelo → opção de instalação.

## Fora do escopo
Mudar o layout geral, criar módulo novo, mexer em kits com composição (linhas origem 'fixacao' continuam iguais).
