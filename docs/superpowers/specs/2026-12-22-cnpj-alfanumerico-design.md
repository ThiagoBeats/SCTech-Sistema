# CNPJ alfanumérico em todo o sistema

Data: 22/12/2026. Branch `feat/cnpj-alfanumerico`, empilhada no #80 (NF-e 4a). Motivo: desde 01/07/2026 a Receita Federal emite CNPJ alfanumérico
(IN RFB 2.229/2024; NT Conjunta DFe 2025.001; NT 2026.004 v1.01). O XSD da NF-e (`TCnpj`, `TChNFe`) já aceita. No sistema, **todas** as conferências de CNPJ
aceitam só números: um cliente, fornecedor, credenciadora ou a própria empresa com CNPJ novo é barrado, e o `\D` apaga as letras sem avisar.

Fontes oficiais (baixadas no desenvolvimento): RFB/Serpro "Cálculo dos DV do CNPJ alfanumérico" (PDF + código de referência), NT 2025.001, NT 2026.004.

## A regra (oficial)

- 14 caracteres: 12 alfanuméricos (A–Z maiúsculas e 0–9) + 2 dígitos verificadores numéricos.
- Valor de cada caractere = código ASCII − 48 (0–9 → 0–9; A → 17 ... Z → 42).
- DV1: pesos 5,4,3,2,9,8,7,6,5,4,3,2 sobre os 12 primeiros; DV2: pesos 6,5,4,3,2,9,8,7,6,5,4,3,2 sobre os 13; resto = soma mod 11; DV = 0 se resto < 2,
  senão 11 − resto. Para CNPJ só com números, dá o mesmo resultado de hoje.
- Inválidos: minúsculas (a referência oficial recusa; o sistema converte para maiúscula **antes** de conferir), todos zeros, todos o mesmo caractere.
- Vetores de teste oficiais: `12ABC34501DE35` válido; `1345C3A5000106`, `R55231B3000757` válidos; `R55231B3000700` inválido; numéricos de hoje continuam
  (`00000000000191` etc.).

## Objetivos

1. Um núcleo só, `js/cnpj-core.js` (`CnpjCore`), usado por tudo: `normalizar` (maiúsculas; tira só `.`, `/`, `-` e espaço), `valido`, `dv`, `mascara`
   (`12.ABC.345/01DE-35`), `mascaraDoc` (CPF por 11 dígitos; CNPJ por 14 caracteres ou qualquer letra), `igual`, `mesmaRaiz` (8 primeiros).
2. Trocar **todos** os validadores e `\D` de CNPJ pelo núcleo: empresa/emitente, destinatário da nota, intermediador, identificação adicional, cartão
   (credenciadora, quem pagou, recebedor), eventos e inutilização, produtos fiscais, NFS-e, fornecedores, contas a pagar, financeiro, boleto (leitura),
   certificado (CNPJ lido do A1) e as comparações do servidor (XML × certificado).
3. Campos de CNPJ na tela: sem `inputmode="numeric"`, máscara que aceita letras e converte para maiúscula ao digitar.
4. **DANFE**: chave de acesso com letras aparece certa (grupos de 4) e o **código de barras** passa a ser CODE-128 híbrido (A/C) quando a chave tem letras,
   como pede a NT 2025.001; chave só numérica continua igual (CODE-128C), DANFE byte a byte igual.
5. Regex de chave de acesso que só aceita números (eventos, tela da nota) passa a aceitar o formato do XSD.
6. CPF, CEP, IE, IBGE e telefone continuam só números.
7. Dados já guardados (só números) continuam valendo sem migração.

## Não-objetivos

- Consultar CNPJ em serviço externo novo.
- Mudar o cadastro de clientes (não há campo de CNPJ lá hoje).

## Decisões do desenvolvedor

1. **Minúscula vira maiúscula** em todo lugar (tela, XML lido, filtros) antes de conferir, guardar ou comparar.
2. **NFS-e Nacional**: aceita CNPJ alfanumérico como o resto (o leiaute nacional segue a Receita); *não confirmado* na documentação baixada — fica como
   pendência para testar em homologação.
3. **Certificado A1**: o CNPJ lido do certificado passa pelo mesmo `normalizar`; se a ICP-Brasil gravar letras, funciona; *não confirmado* — pendência.
4. Sem migração de dados: CNPJ numérico guardado já está na forma normalizada.

## Testes

- Núcleo com os vetores oficiais (válidos e inválidos, minúsculas, máscaras).
- Cada ponto trocado: um teste com CNPJ alfanumérico passando onde antes era barrado (ou apagado).
- XML de NF-e com emitente e destinatário alfanuméricos validado no XSD; chave com letras; DANFE com código de barras híbrido (conferir o padrão das barras
  pelo algoritmo CODE-128) e DANFE numérico idêntico.
- e2e: empresa com CNPJ alfanumérico, destinatário alfanumérico, fornecedor alfanumérico, cartão com credenciadora alfanumérica.

## Perguntas abertas

1. (contador/dono) Algum cliente já tem CNPJ alfanumérico (empresa aberta depois de julho de 2026)?
