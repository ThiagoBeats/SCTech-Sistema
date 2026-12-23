# NF-e completa — Parte 4b: transporte (`transp`) e rateio de frete, seguro e outras despesas

Data: 22/12/2026. Branch `feat/nfe-p4b-transporte`, empilhada no PR #81 (CNPJ alfanumérico, ainda não mesclado). Segunda metade da parte 4 (a 4a foi
pagamento e cobrança). Continua valendo a diretriz do dono: o leiaute oficial inteiro (modelo 55); o contador configura; o desenvolvedor nunca presume
código, alíquota, base nem fórmula; o sistema valida e diz exatamente o que corrigir; nenhum teste fala com a SEFAZ nem com a rede.

Fontes: XSD `servidor/schemas/nfe/leiauteNFe_v4.00.xsd` (PL_010i, vale em caso de dúvida), MOC 7.0 Anexo I, NT 2016.002, NT 2021.004 v1.35. Regras
com texto e página em `regras-p4.md`, seção 6 (rascunho de pesquisa, fora do repositório).

## Por que

| Ponto | Hoje |
|---|---|
| `transp` | só `modFrete` (`nfe-xml-core.js:383`); nunca `transporta`, `retTransp`, veículo, reboque, vagão, balsa, `vol`, `lacres` |
| `vFrete`, `vSeg`, `vOutro` por item | o núcleo já lê `l.frete/seguro/outros` (`nfe-xml-core.js:296`, `nfe-xml-impostos-core.js:177`), mas **ninguém preenche**; o pedido não tem frete |
| Totais (`ICMSTot`) e `vNF` | já somam os três (`nfe-calculo-core.js:800-829`); hoje sempre 0,00 |
| Tela | só o `<select id="np-modfrete">` (`nota-pedido.js:801`); default `'9'` em dois lugares (`nfe-xml-core.js:217`, `nota-pedido.js:62`) |
| DANFE | lê só o primeiro `vol` e mostra qtd/espécie/pesos; sem placa, ANTT, marca, lacres, reboque |

## Objetivos

1. **Grupo `transp` inteiro**, na ordem do XSD: `modFrete`; `transporta` (CNPJ ou CPF, `xNome`, `IE`, `xEnder`, `xMun`, `UF`); `retTransp`
   (`vServ`, `vBCRet`, `pICMSRet`, `vICMSRet`, `CFOP`, `cMunFG`); **uma** escolha entre {`veicTransp` + até 5 `reboque`}, `vagao` ou `balsa`;
   `vol` (0 a 5000) com `qVol`, `esp`, `marca`, `nVol`, `pesoL`, `pesoB` e `lacres` (0 a 5000).
2. **Frete, seguro e outras despesas** digitados no cabeçalho da nota, **rateados** nos itens (visíveis e editáveis por item), com
   `ICMSTot` e `vNF` batendo ao centavo (rejeições 535, 536, 604, 610).
3. **Validação antes de emitir** de todas as regras da lista abaixo, com mensagem em português que cita a rejeição oficial.
4. **DANFE** com o bloco da transportadora completo e volumes somados quando há mais de um.
5. Sem mexer em nada disso, o XML é **byte a byte igual** ao de hoje (só `modFrete`, sem frete/seguro/outros).

## Não-objetivos

- Campo de frete no **pedido** (o pedido continua sem frete; só a nota recebe os valores).
- Cadastro de transportadoras (item futuro opcional, vai para as pendências).
- Mudar como frete, seguro e outras despesas entram nas bases de ICMS/IPI/ST/PIS/COFINS/DIFAL/IBS/CBS (decisão 4).
- CT-e/MDF-e, cálculo de frete, retenção calculada: `retTransp` é digitado.
- Restaurar o transporte ao reabrir/corrigir nota (mesma limitação já registrada para pagamento e cobrança).

## Anti-objetivos

- Escolher sozinho transportadora, veículo, volume, CFOP ou município do `retTransp`.
- Bloquear por regra não confirmada (lista NÃO CONFIRMADO abaixo).
- Alterar os quatro testes de regressão protegidos de `tests/nfe-xml-core.test.js` ou qualquer XML de nota sem os campos novos.
- Ratear frete em serviço (NFS-e/mão de obra): vale só para linhas de produto da NF-e.

## Modelo de dados

`frete` (já existente, hoje `{ modFrete }`) passa a ser guardado no rascunho da nota como pagamento e cobrança (4a):

```
frete = {
  modFrete,                         // '0'|'1'|'2'|'3'|'4'|'9' (default '9', como hoje)
  vFrete, vSeg, vOutro,             // texto em reais (cabeçalho; ajudante do rateio)
  transporta: { doc, xNome, IE, xEnder, xMun, UF },   // doc = CNPJ (alfanumérico) ou CPF, texto cru
  retTransp:  { vServ, vBCRet, pICMSRet, vICMSRet, CFOP, cMunFG },
  veiculo:  { placa, UF, RNTC },
  reboques: [ { placa, UF, RNTC } ],   // 0 a 5
  vagao, balsa,                        // texto
  volumes:  [ { qVol, esp, marca, nVol, pesoL, pesoB, lacres: [ nLacre ] } ]   // 0 a 5000
}
```

- `linhas[i].frete/seguro/outros` (já lidos pelo XML) são a **fonte da verdade**. O cabeçalho `vFrete/vSeg/vOutro` é só um ajudante que redistribui.
- Núcleo novo `js/nota-transporte-core.js` (UMD, como `nota-pagamento-core` e `nota-cobranca-core`): `normalizar`, `validar`, `paraXml`.
- O CNPJ da transportadora usa `CnpjCore` (`normalizar`, `valido`, `tipoDoc`, `mascaraDoc`, `MSG_INVALIDO`); o CPF reaproveita a função de CPF já
  existente (exportada, sem terceira cópia). Letras do CNPJ são convertidas para maiúsculas na normalização e no XML.
- Tentativa (`NfeEnvioCore.iniciar`): guarda o `frete` normalizado.

## Rateio

Função `ratearCabecalho(linhas, {vFrete, vSeg, vOutro})` em `nota-pedido-core.js`, ao lado do desconto, **antes** de `calcularItem` (as bases usam
`valorOperacao`) e **antes** de `agrupar`:

- Reaproveita `repartir` (maior resto, centavos inteiros). Peso = `vProd` bruto de cada linha de produto. Sobras: aos maiores restos; empate, à linha anterior.
- Pesos todos zero: partes iguais (comportamento de `repartir`). Item que recebe 0 não emite a tag (`din` omite zero; TDec_1302Opc não aceita 0).
- Soma dos itens = cabeçalho, sempre. Se o usuário **edita um item**, o cabeçalho passa a ser a soma dos itens (a tela atualiza o campo).
  Se o usuário **edita o cabeçalho**, redistribui e descarta as edições por item daquele campo.
- `agrupar` passa a comparar e somar também `frete`, `seguro` e `outros`: linhas com valores diferentes não se fundem.
- `vNF` sobe pelo rateio e o `vPag` automático da 4a acompanha. Duplicatas digitadas **não** mudam sozinhas: a regra 851 acusa e a tela avisa.
- O total da nota passa do `ped.valor`; o aviso de `fiscal-core.js:331` já diz "com frete e impostos" (esperado).

## Regras e validação (cada uma com a rejeição que evita)

Confirmadas (Anexo I 7.00 e NTs):
- **modFrete** da tabela oficial `mod_frete` (0, 1, 2, 3, 4, 9) na data de emissão.
- **845**: modFrete 9 com `transporta` preenchido.
- **868**: operação interestadual (`idDest` = 2) com `veicTransp` ou `reboque`.
- **542** CNPJ inválido (zeros/DV, via `CnpjCore`); **543** CPF inválido.
- **559** IE sem UF; **544** IE (≠ `ISENTO`) inválida para a UF da transportadora.
- **846** modFrete 3: com documento da transportadora informado, o CNPJ base (8 primeiros, via `CnpjCore`) ou o CPF deve ser igual ao do remetente:
  saída (`tpNF` 1) = **emitente**; entrada (`tpNF` 0) = **destinatário** (o remetente é o E02 numa nota de entrada). Senão, bloqueia citando a 846.
- **848** modFrete 4: saída (`tpNF` 1): o documento deve ser igual ao do **destinatário**; senão, bloqueia citando a 848. Entrada: o texto oficial só diz "idem"
  e é ambíguo; **não bloqueia**, só avisa que a transportadora deve ser a empresa que recebe a mercadoria (o emitente da nota) (NÃO CONFIRMADO).
- `tpNF` diferente de 0 e 1: 846/848 não rodam. Sem documento da transportadora, não se aplicam. Documento do emitente/destinatário vazio com documento da
  transportadora informado: bloqueia.
- **535 / 536 / 604 / 610**: total = soma dos itens e `vNF` pela fórmula oficial (garantido pelo rateio exato e conferido em teste).
- **722 / 288** (`retTransp`): CFOP no padrão do XSD (`[1,2,3,5,6,7]` + 3 dígitos) e município IBGE; a existência do CFOP na tabela de transporte só entra
  se a tabela estiver nas tabelas fiscais, senão vai para NÃO CONFIRMADO.

Do XSD (formato, sem rejeição numerada):
- `xNome` 2 a 60; `xEnder`, `xMun` 1 a 60; `IE` `ISENTO` ou 2 a 14 dígitos; UF da tabela (inclui `EX`).
- `retTransp`: todos os seis campos juntos ou nenhum; `pICMSRet` TDec_0302a04; valores TDec_1302.
- Placa `[A-Z]{2,3}[0-9]{4}|[A-Z]{3,4}[0-9]{3}|[A-Z0-9]{7}` (maiúscula, sem hífen; a tela converte maiúscula e tira hífen/espaço); RNTC 1 a 20.
- Veículo/reboque, vagão e balsa são **mutuamente exclusivos** (o XSD tem um `choice`); no máximo 5 reboques. Reboque sem veículo é válido no XSD (os dois são opcionais): não bloqueia, só aviso (NÃO CONFIRMADO).
- `vol`: `qVol` só dígitos, 1 a 15; `esp`, `marca`, `nVol`, `nLacre` 1 a 60 sem espaço nas pontas; `pesoL`/`pesoB` TDec_1203 (decisão 8); até 5000 volumes e
  5000 lacres por volume. `vol` totalmente vazio é descartado (não emite tag, sem erro).

### Mensagens (texto fixo)

Começam com `Transporte: `. `<i>` é a posição (de 1). O erro de CNPJ usa `CnpjCore.MSG_INVALIDO` com o prefixo `Transporte: transportadora: `.

- `Transporte: escolha a modalidade do frete.`
- `Transporte: com a modalidade 9 (sem ocorrência de transporte) não informe a transportadora (rejeição 845).`
- `Transporte: transportadora: o CPF não é válido (rejeição 543).` e a de CNPJ (rejeição 542)
- `Transporte: transportadora: o nome deve ter de 2 a 60 caracteres.`
- `Transporte: transportadora: informe a UF junto com a inscrição estadual (rejeição 559).`
- `Transporte: transportadora: a inscrição estadual não é válida para a UF (rejeição 544); use ISENTO ou deixe em branco se não for contribuinte.`
- `Transporte: com a modalidade 3 (transporte próprio do remetente) a transportadora deve ser o próprio remetente (rejeição 846).`
- `Transporte: com a modalidade 4 (transporte próprio do destinatário) a transportadora deve ser o próprio destinatário (rejeição 848).`
- `Transporte: em operação interestadual não informe veículo nem reboque (rejeição 868); use o campo de observações se precisar da placa.`
- `Transporte: informe só veículo (com reboques), ou vagão, ou balsa; não dois deles.`
- `Transporte: no máximo 5 reboques.`
- `Transporte: <veículo|reboque <i>>: a placa deve ter 7 caracteres (ex.: ABC1D23 ou ABC1234), em maiúsculas e sem hífen.`
- `Transporte: <veículo|reboque <i>>: a UF não existe.`
- `Transporte: retenção de ICMS: informe os seis campos ou nenhum.` e uma mensagem por campo de formato (reais, percentual, CFOP, município)
- `Transporte: volume <i>: a quantidade deve ter só algarismos (até 15).`
- `Transporte: volume <i>: o peso <líquido|bruto> deve ser em kg, sem sinal, com até 12 inteiros e 3 casas (ex.: 12,500).`
- `Transporte: volume <i>: o lacre <j> deve ter de 1 a 60 caracteres.`
- `Transporte: no máximo 5000 volumes.`
- `Frete, seguro ou outras despesas: o valor deve ser em reais, sem sinal, com até 13 inteiros e 2 casas.`
- `Frete: a soma dos itens (R$ x) deve ser igual ao total de <frete|seguro|outras despesas> (R$ y) (rejeições 535/536/604).`

### NÃO CONFIRMADO (nunca viram bloqueio sem conferência; vão para as pendências)

- Rejeição para `vFrete/vSeg/vOutro` > 0 com modFrete 9: não há rejeição oficial encontrada. Fica só **aviso** na tela.
- Regras de `pesoL` > `pesoB` ou de volumes: não encontradas (só XSD). Nada é imposto.
- UF obrigatória junto da placa: o XSD deixa opcional; conferir o Anexo I (X20) antes de exigir.
- 868 com vagão/balsa: o texto da regra cita só veículo e reboque; não bloquear.
- 868 observação 1 (interna com município diferente, a critério da UF): só aviso; sem bloqueio.
- 847 e 849 (inversas de 846/848): "implementação futura"; não implementar.
- 362 (combustível sem transportador): o dono confirmou que nenhum cliente vende combustível; fora de escopo.
- 1157 (modFrete 1 com data de previsão de entrega): condição completa não lida; o sistema não emite `dPrevEntrega`.
- Existência do CFOP do `retTransp` em tabela de transporte (722/288) e o texto exato da 288.
- modFrete 0, 1 ou 2 sem `transporta`: o layout permite; mantido opcional.
- Regra 846/848 com UF `EX`: sem isenção documentada; aplica-se igual.
- Regra 848 em nota de entrada (`tpNF` 0): o texto oficial é só "idem"; só aviso, nunca bloqueio.

## Emissão (ordem do XSD)

`prod`: ... `vProd`, ..., `vFrete`?, `vSeg`?, `vDesc`?, `vOutro`?, `indTot`. `transp`: `modFrete`, `transporta`? (`CNPJ`|`CPF`, `xNome`?, `IE`?, `xEnder`?,
`xMun`?, `UF`?), `retTransp`? (`vServ`, `vBCRet`, `pICMSRet`, `vICMSRet`, `CFOP`, `cMunFG`), {(`veicTransp`?, `reboque`*0..5) | `vagao` | `balsa`}, `vol`*
(`qVol`?, `esp`?, `marca`?, `nVol`?, `pesoL`?, `pesoB`?, `lacres`*(`nLacre`)). Depois `cobr`, `pag`... Valores com ponto e 2 casas; pesos com ponto e
exatamente 3 casas; vazios omitidos. `nfe-xml-core.js` troca o `modFrete` fixo por `NotaTransporteCore.paraXml`.

## Tela (esboço)

- Seção "Transporte e despesas" (a de pagamento deixa de se chamar "e frete"; o texto de `configuracao-fiscal.spec.js:237` é ajustado junto):
  - Modalidade do frete (como hoje). "Frete (R$)", "Seguro (R$)", "Outras despesas (R$)" e o botão "Ver por item", que abre a tabela item a item
    (editável); abaixo, "Soma dos itens: R$ x" e o aviso se frete > 0 com modalidade 9.
  - Recolhido "Transportadora (opcional)": CPF/CNPJ (máscara por `mascaraDoc`, sem teclado numérico, maiúscula ao digitar), nome, IE, endereço, município, UF.
  - Recolhido "Retenção de ICMS do transporte (opcional)": os seis campos.
  - Recolhido "Veículo (opcional)": opção Veículo / Vagão / Balsa; veículo mostra placa, UF, RNTC e "+ reboque" (até 5); vagão e balsa, um campo de texto.
  - Recolhido "Volumes (opcional)": lista com "+ volume"; cada um com quantidade, espécie, marca, numeração, peso líquido e bruto (vírgula aceita) e
    "+ lacre". "Remover" em cada linha.
- Totais da prévia passam a mostrar Frete, Seguro e Outras despesas quando houver.

## DANFE

- Bloco "Transportador / Volumes transportados" preenchido: nome, CNPJ/CPF mascarado, IE, endereço, município, UF, texto da modalidade (`ROT_FRETE`) e,
  novos, placa, UF e código ANTT (RNTC) do veículo.
- A leitura passa a pegar **todos** os `vol` (hoje só o primeiro). Com um único volume, a linha é igual à de hoje. **A pesquisa não encontrou regra do
  MOC/DANFE para vários volumes**, então vale a decisão do desenvolvedor: soma `qVol`, `pesoL` e `pesoB`, e deixa espécie, marca e numeração em branco quando
  diferem entre os volumes (se forem todos iguais, mostra o valor comum).
- Reboque, vagão, balsa e lacres não têm campo no DANFE oficial; ficam só no XML. Sem `transporta`/`vol` novos, o DANFE é idêntico ao de hoje.

## Testes

- Núcleo (`tests/nota-transporte-core.test.js`): cada regra e mensagem acima, com e sem erro; `paraXml` na ordem do XSD, vazios omitidos, 3 casas nos pesos.
- Rateio (`tests/nota-pedido-core.test.js`): soma exata, centavos de resto em vários itens, pesos zero, serviço fora, `agrupar` não funde linhas
  com valores diferentes, `vNF` e `vPag` seguem.
- XML (`tests/nfe-xml-core.test.js`, `tests/nfe-xsd.test.js`): nota completa validada no XSD (sonda do XSD, `noXsd` nos testes que só olham regra);
  regressão byte a byte "sem nada"; os quatro testes protegidos intocados; 868/845/846/848 cruzados com a operação.
- DANFE (`tests/danfe-core.test.js`): um volume igual ao de hoje, vários volumes somados, placa/ANTT.
- e2e (`tests/e2e/`): nota com frete rateado e edição por item; transportadora CNPJ alfanumérico; veículo com reboques; erro de vagão com veículo; DANFE.
  Nada de rede nem SEFAZ.

## Foco da revisão (entradas)

1. Transportadora com **CPF** (11 dígitos, válido e inválido) e sem documento.
2. CNPJ alfanumérico em **minúsculas** (`12.abc.345/01de-35`): vira maiúscula na tela, no estado e no XML; DV conferido.
3. **0 volumes**, volume totalmente vazio (descartado), volume só com lacre, 5001 volumes.
4. **Máximo de reboques** (5 passa, 6 falha) e reboque sem veículo (só aviso).
5. **Vagão junto com veículo** (rejeitado) e vagão junto com balsa.
6. **Rateio com centavos de resto em vários itens** (ex.: R$ 100,00 em 3 itens iguais; R$ 0,01 em 3 itens), cabeçalho editado depois de editar o item, e `agrupar` com valores diferentes.
7. Peso `12,5`, `0,5`, `1.234,567`, `0`, `0,0005` e `012,500` (zero à esquerda não passa no XSD).
8. modFrete 3/4 com transportadora igual e diferente do remetente/destinatário, e interestadual com placa.

## Decisões do desenvolvedor (para o dono e o contador conferirem)

1. **Escopo: o grupo `transp` inteiro do XSD.** Motivo: a diretriz do dono (leiaute completo). Custo se errado: tela mais longa que o necessário; os blocos
   são recolhidos e opcionais, então quem não usa não paga. Regras não confirmadas não bloqueiam.
2. **Valores no cabeçalho da nota, não no pedido; itens são a fonte da verdade.** Motivo: o pedido não tem frete e acrescentar um campo é escopo maior.
   Custo se errado: o frete precisa ser redigitado a cada nota do mesmo pedido; migrar para o pedido depois é aditivo.
3. **Rateio por `repartir` com peso = `vProd` bruto.** Motivo: mesmo método do desconto, determinístico, exato ao centavo, e nenhuma regra oficial pede peso
   líquido (líquido faria o frete depender do desconto). Custo se errado: o contador preferir peso líquido ou rateio por quantidade; troca só o vetor de pesos.
4. **Bases inalteradas.** O frete, o seguro e as outras despesas continuam entrando pelo `valorOperacao` atual em ICMS, IPI, ST, PIS/COFINS, DIFAL e IBS/CBS.
   Motivo: não inventar configuração que o contador não pediu; mudar é transversal. Custo se errado: tributo a mais ou a menos conforme o produto.
   **Pergunta ao contador (NÃO CONFIRMADO):** o frete integra cada base? `Docs/superpowers/pendencias-gerais.md:44` diz que o IBS/CBS fica "sem frete" enquanto o
   código (`nfe-calculo-core.js:583`) inclui; reconciliar. Frete cobrado por transportadora terceira (modalidade 1 ou 2) normalmente não entra na nota.
5. **`agrupar` compara frete, seguro e outros.** Motivo: senão funde linhas com rateios diferentes e perde ou sobra centavo. Nota sem os três continua idêntica,
   byte a byte. Custo se errado: nota com mais linhas do que o desejado.
6. **DANFE com vários volumes: soma e em branco quando difere** (a pesquisa não achou regra oficial). Custo se errado: ajuste só no DANFE, sem tocar o XML.
7. **Persistência no rascunho da nota**, como pagamento e cobrança; sem cadastro de transportadora. Custo se errado: redigitar a transportadora; o cadastro
   é item futuro.
8. **Pesos com 3 casas.** Aceita vírgula na tela e sempre emite exatamente 3 decimais (TDec_1203), sem passar por `float`. Custo se errado: rejeição do XSD,
   por isso há teste de borda.

## Pendências a registrar

- Contador: o frete, o seguro e as outras despesas integram cada base (ICMS, IPI, ST, PIS/COFINS, DIFAL, IBS/CBS)? Reconciliar `pendencias-gerais.md:44`.
- Itens da lista NÃO CONFIRMADO acima (aviso com modalidade 9, UF da placa, 868 obs. 1 e vagão/balsa, 722/288, 1157, 847/849).
- Cadastro de transportadoras (futuro, opcional) e frete no pedido (futuro).
- Restaurar transporte e rateio ao reabrir/corrigir nota (junto com pagamento e cobrança, `pendencias-gerais.md:327`).
- Retirar as linhas resolvidas de `pendencias-gerais.md` (`:326` transporte, `:61` vários `vol`) ao final; atualizar `FUNCIONALIDADES_SCTECH.txt` e o cache-bust.
