# Configuração Fiscal (parte 1 da NF-e) — design

Data: 17/12/2026 · Aprovado pelo dono ("pode seguir"). Pedido do irmão do dono: central fiscal única para NFS-e e NF-e.
Esta é a parte 1 de 4 (1 Configuração Fiscal · 2 Produtos fiscais · 3 Nota a partir do pedido · 4 Emissão real da NF-e).

## Por quê
Os dados da empresa estão espalhados (aba Dados da Empresa + aba Fiscal e NFS-e) e faltam campos que a NF-e exige
(inscrição estadual, endereço em campos). O cliente deve preencher os dados gerais uma vez e ter dois acessos:
Configurar NFS-e e Configurar NF-e.

## O que muda
1. Aba "Fiscal e NFS-e" passa a se chamar **Configuração Fiscal** (mesmo `data-tab="fiscal"`, mesma âncora `#fiscal`).
2. Topo da aba: card **Dados fiscais da empresa**:
   - CNPJ (ao completar, puxa da BrasilAPI e preenche o resto — mesma consulta já usada em Dados da Empresa),
     razão social, nome fantasia;
   - CEP (busca endereço, cidade, UF e IBGE — mesma busca de hoje), logradouro, número, complemento, bairro,
     município, UF, código IBGE;
   - inscrição estadual (aceita "ISENTO"), inscrição municipal (opcional);
   - regime tributário: MEI · Simples Nacional (ME/EPP) · Simples Nacional — excesso de sublimite ·
     Regime Normal (Lucro Presumido ou Real);
   - certificado digital A1 (o card de hoje, movido para cá, sem mudança de funcionamento);
   - botão "Salvar dados fiscais".
3. Abaixo, dois cartões: **Configurar NFS-e** e **Configurar NF-e**, cada um com a situação (✔ pronto / ⚠ pendências).
   Clicar abre a área dentro da própria aba, com "← Voltar".
   - **NFS-e:** a configuração de hoje, igual por dentro (ambiente, regime especial e "como paga no Simples", serviço, ISS,
     tributos aproximados, PIS/COFINS, numeração, ajustes por município, comunicação com a Receita, diagnóstico,
     situação, salvar). Saem dela só os campos que viraram compartilhados (CEP, município, UF, IBGE, inscrição municipal,
     "Simples Nacional").
   - **NF-e:** seção **Dados da emissão** — modelo 55 (fixo), série (0–999, padrão 1), próximo número (1–999.999.999),
     ambiente (Homologação — sem valor fiscal / Produção), finalidade padrão (1 Normal, 2 Complementar, 3 Ajuste,
     4 Devolução), natureza da operação padrão (texto até 60). As demais seções (Configuração tributária,
     Certificado e integração, Gerenciar produtos fiscais, Histórico e situação) aparecem como "nas próximas etapas".
4. O resto de Configurar Empresa não muda.

## Dados (uma base só: `sc_empresa`, já no backup)
- Compartilhados no topo de `sc_empresa`: `cnpj`, `razao_social`, `nome_fantasia`, `cidade` (município), `uf` (os de hoje)
  + novos `cep`, `logradouro`, `numero`, `complemento`, `bairro`, `municipio_ibge`, `inscricao_estadual`,
  `inscricao_municipal`, `regime_fiscal` ('mei' | 'simples' | 'simples_excesso' | 'normal').
- CNPJ, razão e fantasia são os mesmos campos da aba Dados da Empresa: editar em qualquer uma muda os dois.
- **Aproveitamento automático:** enquanto um campo novo estiver vazio, vale o que já existe — CEP, IBGE, município,
  UF e inscrição municipal de `sc_empresa.fiscal` (NFS-e); regime a partir de `fiscal.op_simples`
  (2 → MEI, 3 → Simples ME/EPP, 1 → Regime Normal). Nada é pedido de novo.
- **NFS-e continua lendo `sc_empresa.fiscal`** (muitas partes leem de lá). Ao salvar os dados fiscais, o sistema grava
  também em `fiscal` os valores derivados (cep, municipio_ibge, municipio_nome, uf, inscricao_municipal, op_simples:
  MEI → 2, Simples/excesso → 3, Normal → 1). Um só lugar para editar; a NFS-e por dentro não é reconstruída.
- Endereço do cabeçalho dos documentos (`endereco`, texto livre da aba Dados) não muda; se estiver vazio, é montado
  com os campos novos ao salvar.
- NF-e: `sc_empresa.nfe = { modelo: '55', serie, proximo_numero, ambiente: 'homologacao'|'producao', finalidade, natureza_operacao }`.
- Certificado: o mesmo armazenamento de hoje (IndexedDB `sctech_certificado`, reservado ao servidor, senha nunca guardada).

## Regime → códigos oficiais
- NFS-e `opSimpNac`: MEI 2 · ME/EPP 3 · não optante 1 (já usado hoje).
- NF-e `CRT` (para a parte 4): Simples 1 · Simples excesso de sublimite 2 · Regime Normal 3 · MEI 4.

## Abordagens
- **Escolhida:** campos compartilhados no topo de `sc_empresa` + cópia derivada em `fiscal` para a NFS-e.
- Descartada: reescrever todos os leitores de `fiscal` para lerem a base nova — mexe em emissão/assinatura já prontas.
- Descartada: mover todos os dados da aba Dados da Empresa — muda tela que o dono não pediu.

## Fora do escopo (próximas partes)
Tributação da NF-e, produtos fiscais, nota a partir do pedido, emissão/transmissão da NF-e.
