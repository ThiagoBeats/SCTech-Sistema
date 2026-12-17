# DANFE da NF-e (parte 4, etapa 2) — design

Data: 17/12/2026 · Aprovado pelo dono ("pode seguir"). O histórico da NF-e no pedido já existe (etapa 1); falta o DANFE.

## O que muda
1. **DANFE retrato A4** no padrão do MOC (Anexo II), montado **só a partir do XML autorizado** (`nfeProc`) guardado na nota:
   - canhoto (recebemos de … os produtos constantes da NF-e indicada ao lado; data de recebimento; identificação e
     assinatura do recebedor; NF-e nº / série);
   - emitente (logo `sc_empresa.logo_base64` se houver, razão social, endereço, fone se houver);
   - quadro "DANFE — Documento Auxiliar da Nota Fiscal Eletrônica", 0-Entrada/1-Saída (`tpNF`), nº (formato 000.000.000),
     série, "Folha X/Y";
   - código de barras **CODE-128 conjunto C** da chave (44 dígitos) e a chave em 11 grupos de 4;
   - "Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora";
   - natureza da operação; protocolo de autorização (nProt + dhRecbto);
   - IE, IE do substituto (vazio), CNPJ do emitente;
   - destinatário/remetente (nome, CNPJ/CPF, data de emissão, endereço, bairro, CEP, município, UF, fone, IE, data de saída vazia);
   - cálculo do imposto (vBC, vICMS, vBCST, vST, vProd, vFrete, vSeg, vDesc, vOutro, vIPI, vNF; vTotTrib se houver);
   - transportador (modFrete com rótulo; demais campos vazios quando não houver `transporta`);
   - dados dos produtos (código, descrição, NCM, CST/CSOSN, CFOP, unidade, quantidade, valor unitário, valor total, desconto,
     BC ICMS, valor ICMS, valor IPI, alíquota ICMS, alíquota IPI);
   - dados adicionais (`infCpl`; em homologação também o aviso).
2. **Várias folhas:** se os itens não couberem, a próxima folha repete o quadro do emitente/DANFE/código de barras e continua a
   tabela; "Folha X/Y" correto. Impressão com quebra de página.
3. **Homologação** (`tpAmb=2`): tarja "SEM VALOR FISCAL — AMBIENTE DE HOMOLOGAÇÃO" em todas as folhas.
4. **Onde:** botão **"Ver DANFE"** em cada NF-e autorizada na janela "Notas fiscais" do pedido e em Financeiro > Notas fiscais
   (registros `tipo:'nfe'` com XML). Abre em `abrirDocModal` com "Imprimir / PDF" e "📤 Enviar" (PDF do DANFE, como os outros
   documentos — `envioDocumentoInterno`/`definirEnvioDoc`).
5. Sem XML guardado ou XML ilegível: aviso "Esta nota não tem XML autorizado guardado." (sem DANFE inventado).

## Regras
- Núcleo puro `js/danfe-core.js` (sem DOM, sem DOMParser — leitura do XML por texto como `js/nfse-retorno-core.js`).
- CODE-128C gerado no sistema (start C 105, checksum módulo 103, stop 106), em SVG; nenhuma biblioteca nova.
- Todo texto vindo do XML escapado. Valores no formato brasileiro.

## Fora
DANFE simplificado/etiqueta, DANFE paisagem, cancelamento/CC-e no DANFE (etapa 3).
