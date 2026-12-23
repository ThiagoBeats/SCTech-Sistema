# Pendências gerais

Pendências pequenas fora do Financeiro, para revisar quando o usuário pedir.

## Carrinho, histórico e menu de ações (branch feat/carrinho-e-acoes)

### Dados
- [x] Pedido de compra sem data de envio e sem data de criação gera NaN no histórico do fornecedor. (Resolvido: sem data, a coluna fica vazia.)
- [x] Pedido de compra novo não nasce com `data_envio: null`. (Resolvido: o formulário grava `data_envio: null`.)
- [x] Registros de carrinho vazio ficam no banco depois de esvaziados; limpar. (Resolvido: não grava carrinho sem item e limpa os que já estavam gravados ao carregar/importar.)
- [x] Arredondamento do histórico é local (cópia); unificar com o core. (Resolvido: o núcleo do carrinho usa o `arredondar` do financeiro, sem cópia.)

### Telas e textos
- [x] Menu ⋮ aberto durante um re-render aponta para ids antigos. (Resolvido: o menu fecha quando o botão dele sai da página por causa de um redesenho da lista.)
- [x] Bloqueio de exclusão diz "1 itens"; ajustar o singular. (Resolvido: "1 item".)
- [x] Clique no ✕ logo após editar a quantidade pode ser perdido no re-render. (Resolvido: editar a quantidade só atualiza os números, sem trocar a tabela.)
- [x] Enter não confirma quando o foco está no select de fornecedor da janela de adicionar. (Resolvido.)
- [x] Quantidade "1.000" é lida como mil; definir regra de separador. (Regra: a mesma dos valores em R$ — "1.000" = mil, "1,5" = 1,5, "1.250,50" = 1250,5, "1250.5" = 1250,5; documentada e testada.)
- [x] Tabela de 7 colunas usa colspan 6 na linha vazia (já existia antes). (Resolvido: Estoque de materiais vazio usa colspan 7.)
- [x] Filtro do histórico se perde ao abrir o PDF de um pedido. (Resolvido: ao fechar o PDF volta ao histórico com o mesmo filtro.)
- [x] Mesmo item adicionado de novo mantém a unidade gravada na primeira vez; se a unidade do cadastro mudar entre os dois, as quantidades somam com o rótulo antigo. (Resolvido: unidade diferente vira outra linha; editar/tirar mexe só na linha da unidade certa.) Linha na unidade antiga vira linha separada no pedido de compra; ao receber, entra no estoque na unidade atual do item.
- [x] Fechar carrinho abre o PDF simples, não a janela de compartilhar (WhatsApp). (Resolvido: o PDF do pedido de compra agora tem o botão Enviar.)
- [x] Carrinho só com itens sem preço gera pedido de R$ 0. (Resolvido: pergunta antes de gerar o pedido de R$ 0,00.)
- [x] Comentários de cabeçalho da galeria ainda citam o simulador. (Resolvido: cabeçalhos dizem que o simulador está desligado por `SIMULADOR_ATIVO`.)
- [x] Loader do SheetJS duplicado (app.js e importador-ui.js); unificar. (Resolvido: `garantirSheetJs` em app.js; o importador e o histórico usam a mesma função, mesma versão e CDN; também corrige o importador, que não tentava de novo depois de falha de rede.)
- [x] Comentário sobre escapar onclick no `menuAcoesHtml`. (Resolvido: comentário explica o escape; conferido que está correto e testado com aspas, & e <.)

### Testes que faltam
- [x] Menu ⋮: posição (flip) perto da borda e tema escuro. (Testes em `pendencias-gerais-menu.spec.js`.)
- [x] Teste "não contém Simular" está amplo demais; restringir. (Resolvido: só a área da galeria.)
- [x] Seletor solto no teste do ver senha. (Resolvido: botão da aba pelo `data-tab`.)

## Do tema e da busca no estoque (2026-11-13)
- [x] Tema escuro: outras telas e janelas ainda têm cores claras fixas no estilo da linha (como o Balanço tinha); revisar tela a tela. (Resolvido: cores claras fixas viraram variáveis de CSS com valor escuro (`--surface-2`, `--info-bg`, `--danger-bg`, `--warn-bg`, `--ok-bg` etc.); documentos e PDF (proposta, OS, pedido de compra, relatórios, etiquetas) continuam claros de propósito, inclusive dentro da janela de documento. Teste em `pendencias-gerais-tema-escuro.spec.js`.)
- [x] Balanço: dois itens com o mesmo nome (ex.: um tecido e um material) — o nome puxa o código do primeiro que achar.
- (15/12/2026) Teste e2e financeiro-pendencias-r3-fase0.spec.js:288 (estorno, exportar e importar) falha de vez em quando (falhou varias vezes em 15/12, inclusive na base da entrega 1, e passou na bateria completa da entrega 3) — nao vem das persianas; investigar (possivel dependencia de horario/data).

## NF-e parte 3 (nota a partir do pedido) — menores deixados para depois
- Pedido com valores que não fecham (valor salvo diferente da soma das partes) e "A empresa emite NF-e" ligada: a NF-e bloqueia, mas a tela da NFS-e ainda abre com mão de obra − desconto proporcional; as duas não somam o pedido. Proteger com o mesmo erro de dividir() na NFS-e e tratar liquido < 0 em dividir(). (Resolvido: dividir() acusa liquido < 0 e a NFS-e leva os erros de dividir() na lista "Antes de emitir", bloqueando o envio.)
- NotaPedido.abrir exige só permissão de ver (o botão exige a de emitir); abrir não grava nada (só o envio grava).

## NF-e: perguntas para o contador
Dúvidas que ficaram da montagem do XML da NF-e (homologação). Nada abaixo foi "decidido" pelo sistema além do que o XSD oficial exige.
- [ ] Base de cálculo do IBS/CBS: o sistema usa valor dos produtos − desconto (sem deduzir ICMS/PIS/COFINS e sem frete/IPI). Conferir a regra de 2026. Ver também a pergunta da parte 4b (frete, seguro e outras despesas em cada base): esta linha diz "sem frete" e o cálculo (nfe-calculo-core.js, perto da linha 583) precisa ser reconciliado com a resposta do contador.
- [ ] IBS/CBS suportado só com CST 000/010/011 (com o grupo gIBSCBS) e 400/410 (sem grupo). CSTs 200–222 (redução), 510/515 (diferimento), 550, 620 (monofasia) e 8xx viram erro até o contador dizer quais a loja usa; 010/011 podem exigir campos que o XSD não cobra.
- [ ] Simples/MEI: confirmar se o cAtivSN é exigido no MEI e se a NT 2026.005 pede o grupo gTribSN na loja (hoje não é emitido; 3c4: digitado, só em item que gera IBS/CBS). O tpRegimeIBSCBS também não é emitido (só vale para Simples com opção pelo regime regular).
- [ ] Emitente com inscrição estadual "ISENTO" passa no XSD, mas a SEFAZ pode rejeitar (cadastro). Só dá para saber no teste em homologação.
- [ ] Forma de pagamento cartão (03/04), boleto (15) e PIX (17) podem exigir o grupo `card` ou dados do meio de pagamento na SEFAZ; hoje não é emitido.
- [ ] indFinal fixo em 1 (consumidor final), tpNF 1 (saída); PIS/COFINS com CST 49/99 saem zerados. Confirmar se é isso mesmo.
- [ ] Produtos fiscais do Simples já conferidos perderam a conferência (novo campo cAtivSN): o contador precisa escolher o código de cada produto e conferir de novo.
- [ ] Presença do comprador (indPres): qual usar para venda de cortina sob medida com medição/instalação na casa do cliente?

## NF-e: antes de liberar produção
- Teste real em homologação com o certificado (endereços de homologação vieram de fonte secundária, sped-nfe).
- Tirar do diagnóstico o XML assinado (dados do cliente).
- Teste garantindo que VERSAO do navegador (js/nota-pedido.js, verProc) é igual ao package.json.
- Responder as perguntas para o contador (seção acima).
- Menores: protNFe com prefixo no nfeProc; erro de verificação TLS conta como nao_enviada; SEM_CONTATO sem hasOwnProperty; filtro por texto em pendenciasTrib; tentativas antigas sem dh_emi recusam reenvio na virada do mês.

## NF-e: DANFE (menores)
- Duplicatas (<cobr>) não são impressas; XML com prefixo de namespace (ns:) não abre o DANFE.
- Descrição só com letras largas (W/M) pode passar da folha; texto de dados adicionais gigante pode passar da folha extra.
- Conferir a impressão do DANFE no Firefox/Edge (calibrado no Chromium; usa :has()).

## NF-e: eventos (menores)
- Conferir no teste real em homologação: cStat 136 na carta de correção (registrado sem vínculo) é tratado como registrada; 218/573 no cancelamento e 563 na inutilização vêm como esperado.
- Inutilização: o número usado é conferido só antes do envio (outra aba pode reservar um número da faixa durante a chamada); a conferência de sobreposição ignora o ambiente (hoje tudo é homologação).
- Série em branco em nota antiga conta como série 0 em numerosUsados (Number vs inteiro).
- Cancelamento confirmado por consulta guarda a data da consulta, não a do cancelamento real, e não tem o XML do evento.
- Carta registrada por duplicidade (573) ainda mostra "Baixar XML da carta" (só avisa que não há XML).
- Falha ao gravar o Financeiro depois de cancelar não tem teste.

## NF-e: contingência (menores)
- Conferir no teste real: SVC continua respondendo consulta das notas dele depois que a contingência é desligada pelo estado; DANFE de nota SVC não tem marca especial (conferir no MOC).
- Verificar cancelamento de nota SVC consulta o SVC, que provavelmente não mostra o cancelamento feito na SEFAZ normal (a nova tentativa recebe 573 e confirma); cancelar antes de a SEFAZ normal receber a nota SVC devolve a rejeição 217 sem dica de esperar.
- "SEFAZ normal fora" inclui resposta_invalida, que cobre também HTTP 403 (certificado recusado); a conferência do SVC limita o estrago.
- Aviso ao sair da contingência lê sc_ped do armazenamento e não avisa para rejeitada incerta (a emissão normal bloqueia do mesmo jeito).

## NF-e completa, parte 1: tabelas oficiais (menores)
- Dica de regime ("o regime pede CSOSN/CST") não aparece na tela depois de trocar o regime: a página carrega só a tabela ICMS do regime atual. Correção: tabelasDoRegime carregar cst_icms e csosn (as duas são pequenas).
- Cartão NF-e na tela inicial fica neutro até abrir Configurar NF-e (para não baixar o ncm.js de 4,4 MB em toda abertura); a contagem "N produtos sem conferência" só aparece depois. Confirmar com o dono se está bom.
- Produtos fiscais: novo() não fica bloqueado enquanto as tabelas carregam; nota-pedido-core filtra pendências por texto (regex).
- CFOP: só 5xxx/6xxx são oferecidos; entrada de importação (3xxx) fica fora da 3b (nota sem pedido, fora por enquanto) e segue pendente (ver "NF-e completa, parte 3b").
- PIS/COFINS sem descrição oficial no XSD para alguns códigos (49-98 têm texto do grupo); tentar a Tabela 4.3.3 do SPED.
- Geradores: gerar-cfop descarta códigos x00 sem avisar; faltam testes de "não escreve" em CFOP/tPag/RTC e um fixture xlsx; textoPuro corta texto depois de "<" solto; descricaoDe depende da ordem do XSD; escreverMetas recarrega o ncm.js a cada tabela gravada.
- RTC: revisto na parte 2b. A planilha do cClassTrib não tem colunas de alíquota (pRedIBS/pRedCBS já são importados) e as colunas de texto/alíquota do cCredPres não são necessárias. Fica como pendência só a "nota referenciada" (dicas do cClassTrib).
- Core: carregar no Node usa caminho relativo; obter com código duplicado pega o último, não o vigente; busca só com pontuação acha tudo.
- Seletor: container antigo fica com a classe sf; sem teste de toque; e2e seletor-fiscal oscila sob carga (passa sozinho).
- Finalidade salva diferente de 1 impede salvar outros campos da NF-e até trocar; data "vigente em" difere entre tabelas; IBGE da empresa não é conferido na tabela de municípios.

## NF-e completa, parte 2a (menores)
- IPI: o enquadramento (cEnq) só valida o formato de 3 dígitos; não há fonte oficial legível sem biblioteca nova (decisão 9 do spec). Trazer a tabela quando houver.
- Tabela de cBenef por UF não existe; o código é só conferido no formato.
- vICMSSTDeson, vBCFCPSTRet, vBCEfet, monofásico e gcred seguem leituras do plano; conferir com o contador (lista abaixo).
- qBCMono do total sai com 2 casas; conferir se o leiaute pede mais.
- vTotTrib (lei da transparência) não é gerado.
- ICMSPrevistoPagtoAntecip não é gerado.
- GTIN é conferido só pelo formato, sem o dígito verificador.
- Fora do projeto: IS, ISSQN, combustíveis (comb), veículos, medicamentos, rastreabilidade, gPagAntecipado, DFeReferenciado e impostoDevol.
- IBS/CBS no Simples/MEI (gTribSN) segue sem gerar; a tela da parte 2b avisa.
- ICMS53: adRemICMSDif e qBCMonoDif não são oferecidos.
- A reserva de 3 linhas da linha de totais do DANFE não foi medida na impressão; conferir ao imprimir.
- A regra do IPI legado está duplicada na validação e no cálculo.
- A obrigatoriedade das escolhas (choice) é deduzida, porque o gerador não grava o minOccurs de uma escolha.
- Faltam e2e: troca de grupo_especial, escape de "<" e salvar sem mudar um item conferido com ICMS 20/PIS.
- Faltam testes unitários de alguns caminhos de erro: ie_invalida, regime, DIFAL negativo e percentual do gcred.
- num0 transforma números ausentes do contexto em 0 em calcularIcms.
- Operação mais estrita que o XML antigo: "isento" em minúsculo vira indicador 2 e IE sem dígito vira ie_invalida.
- Erro de ST descarta o vPIS principal das somas.
- completarItem dos e2e mascara casos (alíquota 0, DIFAL em toda parte).
- Frete, seguro e outros ficam zerados até a parte 4.
- Renormalização de nve pendente.
- Produto antigo com desoneração do ST: a emissão usa a fórmula da desoneração própria (formula_des) quando formula_des_st está vazia, mas a conferência do produto exige formula_des_st; o contador precisa preenchê-la e conferir de novo.
- Base da desoneração "parte reduzida" num grupo sem base do ICMS próprio deixa o produto Pendente mesmo sem desoneração preenchida (a emissão aceitaria); basta limpar o campo.
- Conferir com o contador o campo novo cEANTrib (gtin_trib) quando a unidade tributável difere da comercial.

## NF-e completa, parte 2b (menores)
- Seção do IBS/CBS com campo obrigatório vazio reabre a cada nova montagem da tela, mesmo se o contador fechar.
- A mensagem de alíquota fora da faixa fala "até 4 casas", mas mais casas ainda não são recusadas nessa conferência.
- Monofásico (CST 620, gIBSCBSMono) não é gerado: todos os cClassTrib 620 são de combustíveis, que exigem o grupo comb (fora do projeto). Escolher 620 dá "ainda não é gerado" (decisão 17). Continua pendente depois da 3c1 (ver a seção da parte 3c1).
- Resolvido na 3c1: CST 800, 810 e 811 e os cClassTrib com estorno de crédito (200054, 410026, 410030) agora são gerados. Seguem "ainda não gerados" só o CST 620 e os cClassTrib de monofasia ou biodiesel (620001 a 620006), pela decisão 30. Quando o 620 entrar, as classes de alíquota uniforme setorial (620001 a 620006) não usam as alíquotas da empresa.
- Redutor de base (gRedBC, CST 222) não é oferecido: nenhum cClassTrib do CST 222 vale na NF-e (decisão 18). Se a tabela mudar, voltar a oferecer.
- DANFE sem IBS/CBS: aguarda modelo oficial; só a tela da nota mostra IBS e CBS (decisão 28).
- tpRegimeIBSCBS (grupo emit, depois do CRT) não é gerado; é da operação, parte 3 (decisão 29).
- gTribSN (IBS/CBS no Simples/MEI) segue sem gerar; a tela avisa.
- cCredPres: colunas de texto e alíquota e pRedTransicaoIBS não são importadas (não são necessárias hoje); falta a "nota referenciada" (dicas do cClassTrib).
- Gerador do mapa do XSD: ramo excluído dentro de uma escolha obrigatória é descartado em silêncio (o XSD atual não dispara); os ids de escolha repetem por grupo pai (e1), quem consome usa o pai; nenhum teste fixa os enums de indDoacao/xDecPag nem o mínimo das folhas; TDec1302RTC repete o corpo de TDec_1302.
- Cálculo: vDevTrib sai como 0 literal (equivale à soma real, pois gDevTrib não é gerado); a detecção de alíquota inválida da empresa é por regex no texto de validarNfe (nos dois núcleos); hojeLocal está duplicado; faltam testes de meio centavo, de erro de IBS virando erro do item e de rejeição de alíquota acima de 100; o teste antigo do CST 200 não valida contra o XSD.
- Tela: cond_sus é mantida quando o código do crédito presumido não é achado; reg_cclasstrib não é limpo ao trocar reg_cst (a validação pega); faltam e2e de salvar sem mudar um produto conferido com IBS/CBS e de trocar o cClassTrib dentro do mesmo CST.
- Crédito presumido só pode ser escolhido a partir de 2027 (vigência da tabela cCredPres).

### Conferir com o contador (parte 2b)
- Decisão 19: base do IBS/CBS = valor da operação; se ICMS/PIS/COFINS saem da base, vira campo do contador.
- Decisão 21: redução de alíquota (gRed) e alíquota efetiva = p x (1 - pRedAliq/100) com 4 casas.
- Decisão 22: diferimento — vDif = valor x pDif/100 e o valor informado é o valor menos o vDif.
- Decisão 23: tributação regular usa as alíquotas da empresa (não as do produto) com a redução do cClassTrib regular.
- Decisão 24: crédito presumido — base = vBC do item, percentuais do contador, condição suspensiva e texto de xDecPag.
- Decisão 26: no Regime Normal, produto sem CST/cClassTrib de IBS/CBS fica Pendente.

### Conferir com o contador (leituras do desenvolvedor)
- As fórmulas das "Decisões do desenvolvedor" 13 a 16 do spec: dedução do ICMS próprio no ST, base e fórmula da desoneração, base do ST com redução (× (1 + MVA) × (1 − pRedBCST)) e totais pela soma do campo de mesmo nome (vICMSSTDeson fora do vICMSDeson total).
- excluir_icms também vale para a base do PISST/COFINSST.
- ICMS70: pRedBC não reduz a base do ST.
- O vBC do CSOSN 900 agora entra no vBC total.
- vICMSSTDeson = vBCST × p_des_st.
- vBCFCPSTRet = vBCSTRet.
- vBCEfet = operação × (1 − pRedBCEfet).
- Monofásico: vICMSMono = qBC × adRem; pRedAdRem é só informativo.
- gcred: vCredPresumido = vBC × p.
- Os rótulos escolhidos para difal_base, indSoma e indEscala.
- O frete entra na base do IPI (valor da operação, RIPI art. 190).

## NF-e completa, parte 3a (menores)
- Nota sem pedido (avulsa) — fora por decisão do dono, por enquanto ("não precisa de nota sem pedido por enquanto"). Casos: devolução de compra, entrada de terceiros, devolução de venda anterior ao sistema, remessa. Proposta guardada: cadastro "Notas avulsas" (`sc_nfe_avulsas`) reaproveitando numeração e NfeEnvioCore.
- Padrão por finalidade na configuração: natureza da operação, indPres e CFOP de devolução/complementar/ajuste hoje começam vazios; o contador pode querer um padrão.
- CST próprio de devolução: os itens da devolução usam a tributação do produto fiscal, como na venda (decisão 18).
- DIFAL da devolução (tpNF 0) não é gerado; devolução interestadual a consumidor final com DIFAL é bloqueada com mensagem (decisão 17).
- Complementar só de valor (qCom 0) não é aceita: a quantidade precisa ser maior que zero (decisão 15).
- dPrevEntrega não entra (fora do projeto).
- cMunFGIBS não é gerado, mesmo com indPres 5 (decisão 9).
- tpRegimeIBSCBS (grupo emit, depois do CRT) continua sem gerar; é da 3c.
- Regexes de parênteses de descricaoDe sem teste direto.
- CNPJ alfanumérico e chave de acesso: casos de borda sem teste (minúsculas, caracteres não alfanuméricos).
- A duplicidade de NFref compara o CNPJ com e sem máscara como texto cru.
- O teste de XML idêntico (sem operação = hoje) cobre só o caso intra-estadual (falta interestadual e contingência).
- pDevol com mais de 2 casas decimais é arredondado em silêncio.
- est.chaves é atribuído durante o render (tabela/tabelaAcao).
- O redesenho da tabela da nota volta a rolagem horizontal ao início.
- O select de finalidade fica vazio se uma tabela fiscal (fin_nfe) não carregar; a mensagem seria só "finalidade inválida".
- O indicador da IE continua 2 depois que "isento" é apagado (decisão 7; conferir com o contador).

## NF-e completa, parte 3b (exterior) — menores deixados para depois
- Importação fora desta parte: DI/adi, `II`, `nFCI` e CFOP 3xxx de entrada com `tpNF` 0 e `finNFe` 1. Só a devolução de exportação (3xxx, `tpNF` 0, `finNFe` 4) foi feita.
- PERGUNTA AO DONO: o SCTech precisa emitir nota de importação? Isso depende da nota avulsa (sem pedido, fora por enquanto) e das fórmulas do contador para o imposto de importação. O dono respondeu na 3a: "não precisa de nota sem pedido por enquanto". Ao fazer o merge do #73 ele disse "pode seguir" sem responder a pergunta da 3b; ficou de fora.
- `ISUF` e `IM` do destinatário (prometidos pela 3a) continuam sem sair.
- `fone` do destinatário no exterior não é gerado.
- CST de PIS/COFINS/IPI próprio para exportação: hoje há um só por produto, igual em qualquer operação; só o ICMS tem bloco por operação (`icms_exterior`).
- `indFinal` 0 em exportação a não contribuinte (`indIEDest` 9) segue bloqueado pela regra da 3a.
- `exporta` é opcional; não é obrigatório para CFOP 7xxx, nem a tela avisa quando falta.
- IBS/CBS no exterior (grupos de operação, imunidade, `cClassTrib` de exportação): parte 3c; hoje `idDest` 3 usa o `ibscbs` do produto.
- `nRE` e `chNFe` são normalizados em silêncio (só dígitos no `nRE`; espaços e minúsculas no `chNFe`), sem aviso ao usuário.
- O histórico do cadastro do cliente ignora mudanças só em país e documento no exterior (`ClienteSync.camposAlterados`); falta incluir os dois campos e um rótulo.
- A lista de países do cadastro mostra também os países com vigência encerrada (a nota os bloqueia com mensagem própria); opcionalmente filtrar só os vigentes.
- `nRE` vazio é aceito pelo XSD (`[0-9]{0,12}`), mas o sistema exige de 1 a 12 dígitos quando há `exportInd`.

### Conferir com o contador (parte 3b)
- Decisão 2: UF "EX", `cMun` 9999999 e `indIEDest` 9 para destinatário no exterior.
- Decisão 4: tributação da exportação (bloco `icms_exterior`; IPI, PIS e COFINS iguais aos da venda interna) e IBS/CBS com o `ibscbs` do produto.
- Decisão 5: `exporta` (`UFSaidaPais`, `xLocExporta`, `xLocDespacho`) opcional; é obrigatório para CFOP 7xxx?
- Decisão 6: `detExport` opcional, em qualquer item, até 500 por item; `exportInd` com `nRE`, `chNFe` e `qExport` obrigatórios.
- Decisão 8: DANFE imprime `idEstrangeiro` no campo "CNPJ / CPF", o país no endereço e o `exporta` em "Informações complementares".
- Decisão 11: `indFinal` em exportação a não contribuinte aceita 0?

### Conferir com o contador (parte 3a)
- Decisão 2: finalidades 2, 3 e 4 começam com natureza, indPres e CFOP vazios e obrigatórios.
- Decisão 3: finalidades 2, 3 e 4 só nascem de ação sobre NF-e autorizada; tpNF 1 nas finalidades 1 e 2, e 0 ou 1 em 3 e 4.
- Decisão 4: NFref obrigatório (pelo menos um) nas finalidades 2, 3 e 4.
- Decisão 5: modelos aceitos nas chaves (refNFe 55/65, refCTe 57/67, refNFeSig só 55 com código numérico 00000000).
- Decisão 6: indFinal escolhido na nota; copia o da original em devolução/complementar/ajuste; bloqueio de indFinal 0 com indIEDest 9.
- Decisão 7: regras do indIEDest (IE com dígitos só 1, "isento" só 2, vazia 2 ou 9; o 2 com IE vazia depende da UF).
- Decisão 9: indPres por nota, com o 5 aceito sem cMunFGIBS.
- Decisão 10: indIntermed só nas presenças 2, 3, 4 e 9 e obrigatório nelas.
- Decisão 12: CFOP sugerido pelo produto, editável, validado pela tabela e pelo primeiro dígito.
- Decisão 13: impostoDevol só com IPI devolvido informado; pDevol sugerido por proporção; vIPIDevol nunca calculado.
- Decisão 15: complementar e ajuste com itens e valores digitados, quantidade maior que zero.
- Decisão 17: DIFAL bloqueado com tpNF 0.
- Decisão 18: tributação dos itens da devolução = a do produto fiscal.
- Decisão 21: DANFE imprime as notas referenciadas em "Informações complementares" (o infCpl do XML não muda).

## NF-e completa, parte 3c1 (reforma por item) — menores deixados para depois
- Monofasia (CST 620, gIBSCBSMono, inclusive 620003 e 620007, e o `gMono` do total em `IBSCBSTot`) e biodiesel seguem bloqueados com "ainda não é gerado", porque exigem o grupo `comb`. PERGUNTA AO DONO: o SCTech vende combustível? Sem o `comb` o 620 não sai; se a resposta for não, o bloqueio fica como está.
- Parte 3c2: dividida. A 3c2a (`tpRegimeIBSCBS`, `cMunFGIBS`, `cIndOp` e IBS/CBS no Simples com a opção) está pronta; a 3c2b (`gALCZFMCBS`, `gDevTrib`, `gRedBC`, `indBemMovelUsado`, `indTransicao408`) está pronta, exceto a compra governamental (`gCompraGov`/`gTribCompraGov`), que virou a 3c2c (ver a seção da 3c2b).
- Parte 3c3: pronta (ver a seção da 3c3).
- Parte 3c4: pronta, exceto a compra governamental (3c2c). `vItem`/`vNFTot` foram feitos na parte 5 (opcionais; ver a seção da parte 5).
- `IBSCBSTot` não tem total de transferência, ajuste e crédito da ZFM: o XSD não tem campo; só o estorno ganhou total (`gEstornoCred`).
- `vDevTrib` do total é a soma dos itens por escopo (feito na 3c2b); sem devolução continua 0.
- `dPerda` é opcional; a data só não pode ser posterior à da nota.
- `tpCredPresIBSZFM` 0 ("sem crédito presumido") aceita valor diferente de zero, e o valor do crédito não é conferido contra a classificação.
- Reimportar a tabela oficial (`npm run tabelas-fiscais`) se a NT passar a ligar um grupo por outra coluna que não as flags de hoje.
- Valor digitado num item em que nenhum cálculo de IBS/CBS roda (Simples/MEI, empresa sem alíquotas, produto sem CST) é mantido em silêncio: não dá erro, não entra no XML, mas fica em `ibs_item` da tentativa. Só se alcança com estado velho (por exemplo, trocar o regime com a janela aberta). Resolvido na 3c2a: valor da reforma digitado em item de empresa que não gera IBS/CBS agora dá erro (com o número do item). Segue em silêncio só o caso de produto sem o grupo pedido numa empresa que gera IBS/CBS.
- Numeração em devolução parcial: as mensagens de `ibs_item` dizem "Item n" com o número do item da nota original (como manda o spec), enquanto as demais mensagens do XML usam a posição do `det`. Com seleção parcial os dois números podem diferir na mesma lista; se confundir, acrescentar a descrição do item à mensagem.

### Conferir com o contador (parte 3c1)
- Decisão 1: escopo da 3c1 (estorno com total, transferência, ajuste e crédito da ZFM); monofasia e biodiesel de fora.
- Decisão 2: o grupo do item vem só das flags oficiais (`ind_gEstornoCred`, `ind_gTransfCred`, `ind_gAjusteCompet`, `ind_gCredPresIBSZFM`); a do crédito da ZFM está no CST, embora o XSD cite o cClassTrib.
- Decisão 3: valores digitados por item, nunca calculados; a classificação da ZFM (`tpCredPresIBSZFM`) é do produto fiscal. Pode variar por venda do mesmo produto? Hoje exigiria outro produto fiscal.
- Decisão 5: o `IBSCBSTot` não reflete transferência nem ajuste (os valores deles não entram em nenhum total).
- Decisão 6: `dPerda` opcional e não posterior à data da nota; é obrigatória no 410030 (perecimento)?
- Decisão 7: `tpCredPresIBSZFM` 0 aceita valor diferente de zero e o crédito não é conferido contra a classificação.

## NF-e completa, parte 3c2a (reforma na empresa e na operação) — menores deixados para depois
- Parte 3c2b: pronta, exceto (a) compra governamental (3c2c, ver a seção da 3c2b), `ide/gCompraGov` e `gIBSCBS/gTribCompraGov` juntos (o XSD diz que o segundo acompanha o primeiro; pede seis valores por item e as chaves `refDFeAnt`); (b, pronto) `gALCZFMCBS` por item (ZFM/ALC; o significado de `tpALCZFMCBS` 1 e 2 e a origem de `pAliqEfetRegCBS`/`vTribRegCBS` são da NT/contador); (c, pronto) `gDevTrib` por item e `vDevTrib` do total (soma dos itens por escopo); (d, pronto) `gRedBC` com `indBemMovelUsado`; (e, pronto) `indTransicao408`.
- Parte 3c3: pronta (ver a seção da 3c3). Parte 3c4: pronta, exceto a compra governamental (3c2c); `vItem`/`vNFTot` saíram na parte 5. Monofasia (CST 620) segue "ainda não é gerado".
- Tabela do `cIndOp`: não existe no repo e o portal exige login, então o campo é texto livre e só confere os 6 dígitos do XSD. Para ter a validação pela tabela: baixar à mão, no Portal Nacional da NF-e > Documentos > Diversos (ou no anexo da NT 2025.002), a planilha do indicador do local da operação e colocá-la em `tools/tabelas-fiscais/fontes/` (`cindop-*.xlsx`); depois criar `gerar-cindop.js` no molde de `gerar-tpag.js` e a tabela `cind_op` (o código de validação já usa a tabela quando ela existir). As notas da NFS-e citam um "Anexo VII" do Comitê Gestor com `cIndOp`, sem confirmação de que seja a mesma tabela. PERGUNTA EM ABERTO: quem baixa o arquivo (o dono, ou o contador diz qual é a fonte certa).
- Pendências do contador: a NT pode exigir `tpRegimeIBSCBS` sempre que a nota leva IBS/CBS (hoje é opcional, como no XSD; passa a obrigatório com uma linha em `validarNfe`); e os valores 2 e 3 (tp 2/3) no Regime Normal ("sem regime regular do IBS e da CBS" no XSD) hoje continuam gerando IBS/CBS nos itens.
- `cMunFGIBS` é digitado a cada nota; não há tabela nem regra que diga o município sozinho (e o sistema não infere).

### Conferir com o contador (parte 3c2a)
- Decisão 1: divisão em 3c2a e 3c2b; `gCompraGov` e `gTribCompraGov` ficam juntos na 3c2b. Faz sentido gerar um sem o outro?
- Decisão 2: `tpRegimeIBSCBS` é da empresa, opcional, sem padrão; validado só pelo texto do XSD (1 com CRT 1 ou 2; 2, 3 e 4 com CRT 3). O MEI pode ter algum valor? (hoje dá erro)
- Decisão 3: IBS/CBS no Simples só com `tpRegimeIBSCBS` 1; sem a opção nada sai; no MEI nada sai.
- Decisão 4: Regime Normal com `tpRegimeIBSCBS` 2 ou 3 continua gerando IBS/CBS nos itens como antes.
- Decisão 6: `cMunFGIBS` por nota, só com presença 5, só dentro do estado e sem destinatário no exterior; informado, a nota sai sem `enderDest` (o local de entrega o sistema nunca gera). Uma operação interestadual pode omitir o endereço?
- Decisão 7: `cIndOp` por nota, opcional, sem inferência e sem tabela por enquanto.
- Pergunta 1: a NT torna `tpRegimeIBSCBS` obrigatório quando há IBS/CBS na nota?
- Pergunta 2: Regime Normal com 2 ou 3: o IBS/CBS do item continua saindo ou deve sair vazio? O MEI pode ter o campo?
- Pergunta 3: Simples com a opção: a alíquota é a da empresa ou há alíquota própria do Simples? Há `cClassTrib` específicos além do que as tabelas do repo ligam?
- Pergunta 4: `cMunFGIBS`: quando se aplica na prática e qual município digitar?
- Pergunta 5: `cIndOp`: quando informar e qual código; a tabela é a do Portal da NF-e ou a do Comitê Gestor?

### Perguntas ao dono (parte 3c2a)
- O cliente vende fora do estabelecimento (presença 5) sem o endereço do comprador? Se não, o `cMunFGIBS` pode ficar de fora na prática.
- Compra governamental e ZFM/ALC entram na 3c2b ou ficam de fora? (ZFM/ALC entrou na 3c2b; compra governamental foi para a 3c2c, à espera desta resposta.) Se o SCTech não vende para órgão público nem para a ZFM/ALC, esses grupos nunca serão usados.

## NF-e completa, parte 3c2b (grupos opcionais da reforma no item) — menores deixados para depois
- 3c2c, compra governamental: `gCompraGov` no `ide` e `gTribCompraGov` no item, juntos. Espera a pergunta 7 da 3c2a ao dono (o SCTech vende para órgão público?) e a regra do `pRedutor` pelo contador. `gTribCompraGov` continua em `EXCLUIR_RTC`.

### Conferir com o contador (parte 3c2b)
- Decisão 1: a compra governamental ficou para a 3c2c.
- Decisão 2: nenhum grupo novo é escolhido pelo sistema (não há marcador oficial nas tabelas); quem preenche é o usuário, orientado pelo contador. O `ind_RedutorBC` do CST 222 deve obrigar o `gRedBC`?
- Decisão 3: nada é calculado; `vDevTrib`, `vRedBC*` e `vTribRegCBS` são digitados e o `vBC`, o `vIBS` e o `vCBS` seguem os do cálculo de hoje. A devolução ou a redução devem mudar `vBC`/`vIBS`/`vCBS`?
- Decisão 4: `gRedBC` só com `indBemMovelUsado` 2 ou 3, como diz a documentação do XSD.
- Decisão 5: os grupos novos só valem no ramo `gIBSCBS` do item (o XSD os põe dentro dele).
- Decisão 6: o `vDevTrib` do total é a soma dos itens por escopo; sem nenhum, continua 0.
- Pergunta 1: quando a devolução de tributo (cashback) se aplica a um cortineiro, e ela muda o valor do IBS/CBS do item ou só informa?
- Pergunta 2: redução da base do bem móvel usado: o `vBC` do item já deve vir reduzido? Quem calcula `vRedBCIBS`/`vRedBCCBS`?
- Pergunta 3: art. 408 (`indTransicao408`): em que caso o fornecimento do cortineiro se enquadra?
- Pergunta 4: ZFM/ALC (`gALCZFMCBS`): algum cliente vende com fornecedor e destinatário nessas áreas? O que significam `tpALCZFMCBS` 1 e 2 (o XSD não diz)?

### Pergunta ao dono (parte 3c2b)
- A pergunta 5 do spec (compra governamental entra?) é a mesma pergunta 7 da 3c2a e decide a 3c2c.

## NF-e completa, parte 3c3 (nota de crédito e de débito) — menores deixados para depois
- Nota de crédito ou de débito sem pedido (só existe pendurada numa NF-e de venda autorizada).
- Pagamento antecipado sem procurar nota: as chaves são digitadas; o sistema não busca nem liga a NF-e de antecipação.
- Débito 09 (emitido pelo destinatário): aparece na lista oficial, mas não há fluxo de nota de entrada própria.
- DANFE sem o texto de crédito/débito.
- Reabrir/corrigir uma nota não restaura o `refItem` nem o pagamento antecipado do item (igual aos valores da reforma por item); o usuário preenche de novo.

### Conferir com o contador (parte 3c3)
- Decisão 1: crédito/débito ficam pendurados numa NF-e de venda autorizada (como complementar/ajuste), com valor por item e impostos pelo cálculo de hoje. Deve levar ICMS/IPI/PIS/COFINS ou só IBS/CBS, e com que CFOP/CST/`cClassTrib`?
- Decisão 2: o tipo (`tpNFCredito`/`tpNFDebito`) é obrigatório na finalidade 5/6 e proibido fora dela (o XSD só diz que é opcional).
- Decisão 3: `DFeReferenciado` é opcional e desmarcado; marcado, usa a chave e o `nItem` reais da original. A NT o exige em 5/6?
- Decisão 4: `tpNF` segue a regra de hoje (1 por padrão, editável como no ajuste). Crédito/débito pedem `tpNF` específico?
- Decisão 5: crédito e débito não entram no "Total das autorizadas".
- Decisão 6: pagamento antecipado é lista de chaves digitadas, em qualquer finalidade, validadas como as do `NFref`.
- Decisão 7: os tipos e o `indRefPerda` vêm do XSD por tabela gerada.
- Pergunta 1: quais tipos de crédito/débito um cortineiro usa de fato (ex.: crédito 04 "Redução de valores ou quantidades", débito 04 "Multa e juros")?
- Pergunta 2: a nota leva ICMS/IPI/PIS/COFINS, só IBS/CBS, ou depende do tipo? Qual CFOP/CST/`cClassTrib`? Qual `tpNF`?
- Pergunta 3: `DFeReferenciado` é obrigatório? Quando usar `indRefPerda`?
- Pergunta 4: o cortineiro recebe sinal (entrada) e precisa emitir NF-e de antecipação? Se sim, essa nota (débito 06?) entra numa parte futura. Qual o sinal certo nesses casos?

### Por que o sistema pede quantidade na nota de crédito/débito
- A quantidade maior que zero por item é exigida como na complementar/ajuste. PERGUNTA AO CONTADOR: a "Redução de valores" (crédito 04) deve aceitar item sem quantidade?

### Perguntas ao dono (parte 3c3)
- Pergunta 5 do spec: os clientes dão desconto ou abatimento depois da venda (o caso típico da nota de crédito 04)?

## NF-e completa, parte 3c4 (Imposto Seletivo, gTribSN e campos novos) — menores deixados para depois
- Reabrir/corrigir uma nota não restaura o `isItem`, como os outros mapas por item; o usuário preenche de novo.
- DANFE sem o leiaute oficial da reforma: IBS, CBS e IS entram só como valores no bloco de totais, lidos do XML.
- DANFE: nota do Regime Normal mostra IBS e CBS mesmo com 0,00 (o dono pode preferir esconder as linhas zeradas; é um ajuste pequeno).
- Contranota de produtor rural só vale em tpNF 0; a venda não aceita tpNF 0, então ela só é alcançável em nota de entrada de devolução, ajuste, crédito ou débito. Se o contador quiser em venda, é uma regra a relaxar.
- Simples sem a opção pelo regime regular, com gTribSN digitado: a tela mostra a mensagem genérica de "a empresa não gera IBS/CBS" (manda apagar os valores), não uma mensagem própria do gTribSN.
- Total do `gTribSN` (`IBSCBSTot`): o XSD exige `vIBSSN` e `vCBSSN` juntos; uma nota em que só a CBS do Simples foi digitada sai com `vIBSSN` 0,00 (é a soma, nada é presumido). O contador deve confirmar.

### Conferir com o contador (parte 3c4)
- Decisão 1: CST e cClassTrib do IS ficam no produto, como texto de dígitos, sem tabela (não há tabela oficial do IS no repo).
- Decisão 2: o IS não depende da regra de IBS/CBS da empresa; sai sempre que o produto tem os códigos.
- Decisão 3: o `vNF` não muda com IS nem com IBS/CBS; `vItem`/`vNFTot` foram para a parte 5 (opcionais).
- Decisão 4: `gTribSN` é digitado e só vale em item que gera `IBSCBS`; o sistema não verifica o CRT.
- Decisão 5: a contranota só vale em nota de entrada (`tpNF` 0), pela definição dos 5 valores.
- Decisão 6: CIB-Obras/CNO e identificação adicional do destinatário são por nota, não do cadastro do cliente.
- Decisão 7: o DANFE mostra IBS, CBS e IS no bloco de totais, só quando existem no XML.
- Pergunta 1: algum produto de cortineiro tem Imposto Seletivo? Quais CST/cClassTrib do IS?
- Pergunta 2: empresa do Simples: quando usar `gTribSN`? A empresa do Simples sem a opção pelo regime regular deve gerar `IBSCBS` com `gTribSN` (hoje a regra da 3c2a não gera)?
- Pergunta 3: `vItem`/`vNFTot`: a nota precisa deles já? (Respondida na parte 5: ficam opcionais, ver a seção da parte 5.)

### Perguntas ao dono (parte 3c4)
- Pergunta 4: algum cliente tem inscrição na Suframa, faz obra com CNO/CIB, ou compra de produtor rural?
  - **Resposta do dono (22/12/2026):** nenhum cliente tem inscrição na Suframa, faz obra com CNO/CIB, compra de produtor rural nem vende combustível. Os campos ficam (leiaute completo), sem trabalho a mais. A **monofasia** (CST 620, grupo de combustível) sai do roteiro até algum cliente precisar. No DANFE, as linhas de IBS/CBS zeradas **continuam aparecendo** (o dono não quer escondê-las).

## NF-e completa, parte 4a (pagamento e cobrança) — menores deixados para depois
- Reabrir/corrigir uma nota não restaura o pagamento e a cobrança digitados, como os outros mapas; o usuário preenche de novo.
- DANFE: o bloco Fatura/Duplicatas fica na última folha, antes de "Dados adicionais". O leiaute oficial o põe antes dos totais; ajustar se o contador exigir.
- O número da fatura (`nFat`) é digitado pelo usuário; o sistema não o sugere.
- Regra 900 × 850: a ordem do spec foi corrigida pelo Anexo I (a 900 vale antes da emissão).
- Regra 437: vale para o CNPJ da credenciadora do cartão.
- Regra 871 (devolução e ajuste exigem "Sem pagamento"): não era seguida antes; as fixtures de devolução e ajuste foram ajustadas.
- Duplicata sem fatura é erro (905).
- Formas 90 e 91 com valor vazio saem com 0,00; nas outras linhas, valor vazio em nota com mais de uma linha é erro.
- Qualquer campo do cartão exige o tipo de integração (`tpIntegra`) preenchido.
- O `nDup` é sugerido (próximo número) ao incluir duplicata à mão; depois de remover uma, a sugestão pode repetir um número, e o núcleo avisa.
- Regra 797: os 10 anos são contados da data da emissão, não da "data atual" do texto oficial.
- Menores da revisão final: sem e2e para o ramo "Substituir", remover forma e remover duplicata; o aviso #np-cobr-aviso não é limpo; o "detalhes" aberto fica aberto depois de limpar a data; a dica de 120 duplicatas não aparece ao trazer do Financeiro.
- Formato antigo do pagamento (`{tPag, indPag, xPag}`): o `xPag` é descartado em silêncio quando a forma não é 99. Igual ao de antes, porque a tela guarda o texto escondido.
- CNPJ alfanumérico: resolvido na parte "CNPJ alfanumérico em todo o sistema" (ver a seção própria no fim deste arquivo).

### Conferir com o contador (parte 4a)
- Decisão 1: a regra 865 (soma das formas menor que o total) bloqueia, embora a SEFAZ a marque como implementação futura no modelo 55.
- Decisão 2: linha única com valor vazio vale o total da nota (regra de hoje).
- Decisão 3: o cartão não é obrigatório nas formas 03, 04 e 17 (a regra 391 é do modelo 65 / futura no 55).
- Decisão 4: "Trazer as parcelas do Financeiro" só traz parcelas em aberto e só quando o usuário clica.
- Decisão 5: bandeiras: a planilha oficial de 16/03/2021 (28 códigos) é a tabela; o Anexo I cita só 01 a 09 e 99. Qual documento ampliou as bandeiras de 01–09 para 01–27? (a planilha de 16/03/2021 é a fonte usada)
- Pergunta 1: qual forma de pagamento usar para cada meio do Financeiro (PIX dinâmico × estático, boleto, crediário)?
- Pergunta 2: a nota a prazo deve sempre levar a cobrança (duplicatas)?
- A regra 963 não lista as formas 20, 23 e 24: o contador espera cartão ou PIX com dados nessas formas?
- A regra 865 bloqueia embora a SEFAZ a marque como implementação futura no modelo 55 (ver a decisão 1).
- A regra 797 conta os 10 anos da data da emissão; o texto oficial diz "data atual".
- O bloco Fatura/Duplicatas do DANFE na última folha, antes de "Dados adicionais", e não antes dos totais.

### Respondida pelo dono (parte 4a)
- Pergunta 3: os clientes recebem em cartão com maquininha separada (POS), em 22/12/2026. Tipo de integração 2 (não integrado), sem TEF nesta parte; o sistema não pré-escolhe o tipo.

## NF-e completa, parte 4b (transporte e despesas) — menores deixados para depois
- Rateio de frete, seguro e outras despesas por item e transporte (transportadora, veículo, reboques, vagão ou balsa, volumes e lacres) já existem na tela da nota, no XML e no DANFE. O DANFE agora soma vários volumes (quantidades e pesos); espécie, marca e numeração ficam em branco quando diferem entre os volumes. Não achamos regra oficial para isso.
- Ainda não existe cadastro de transportadoras (futuro, opcional) nem frete no pedido (futuro).
- Reabrir/corrigir uma nota não restaura o transporte nem o rateio digitados (junto da linha sobre pagamento e cobrança da parte 4a); o usuário preenche de novo.
- Devolução não devolve frete, seguro nem outras despesas, e também não avisa. Os campos de despesas ficam escondidos em nota de devolução, complementar e de ajuste. Nota complementar com frete não é suportada.
- Pesos: "1.234" sem vírgula é lido como 1,234 kg (ponto é decimal quando não há vírgula). A tela mostra uma dica.
- Rejeição 288: se a tabela de municípios não carregar, a conferência do município do retTransp é pulada em silêncio.
- Os avisos de transporte só aparecem quando a prévia não tem erros.

### Conferir com o contador (parte 4b)
- [ ] Pergunta: o frete, o seguro e as outras despesas integram cada base (ICMS, IPI, ST, PIS/COFINS, DIFAL, IBS/CBS)? NÃO CONFIRMADO. Hoje as bases não mudaram nesta parte. Reconciliar com a linha da base de IBS/CBS ("sem frete") acima.
- [ ] Rejeições 846 e 848 (regra aplicada pelo texto oficial, que prevalece sobre o spec): na saída, a 846 compara o documento da transportadora com o do emitente e a 848 com o do destinatário. Na entrada, a 846 compara com o do destinatário. A 848 em nota de entrada o texto oficial só diz "idem": hoje é só aviso, nunca bloqueio. NÃO CONFIRMADO: perguntar ao contador.
- [ ] NÃO CONFIRMADO (só aviso ou nada, nunca bloqueio): frete, seguro ou outras despesas com modalidade 9 (aviso na tela); UF obrigatória junto da placa (o XSD deixa opcional); 868 observação 1 (interna com município diferente) e 868 com vagão ou balsa; existência do município do retTransp em tabela de transporte e texto exato da 288 (722/288); 1157 (modalidade 1 com data de previsão de entrega, o sistema não emite dPrevEntrega); 847 e 849 (inversas de 846/848, "implementação futura"); modalidade 0, 1 ou 2 sem transportadora (o leiaute permite); 846/848 com UF EX (sem isenção documentada, aplica igual); pesoL maior que pesoB (só o XSD).
- [ ] Rejeição 544 (IE da transportadora × UF): o núcleo confere só o formato (ISENTO ou 2 a 14 dígitos); o dígito verificador por UF não é conferido (o repositório não tem validador de IE por UF e não se presume algoritmo).

### Decisões do plano (parte 4b)
- Zeros à esquerda em pesos e valores: normalizar tira os zeros (012,500 vira 12.500) em vez de rejeitar; 0,0005 (mais de 3 casas) é erro. Sem vírgula, o ponto é decimal (12.5 = 12,5); com vírgula, os pontos são milhar (1.234,567 = 1234.567).
- Edição por item do rateio: o rateio roda antes de agrupar, então as edições são indexadas pela posição nas linhas de produto antes do agrupamento; a tabela "Ver por item" lista essas linhas.
- Textos dos dois avisos (o spec não os fixa): "Transporte: há frete, seguro ou outras despesas com a modalidade 9 (sem ocorrência de transporte); confira a modalidade." e "Transporte: há reboque sem veículo; confira."
- Município do retTransp (288): a existência é conferida em nfe-xml-core.js contra a tabela municipios; o núcleo só valida o formato (7 dígitos).

## NF-e completa, parte 5 (validação cruzada, vItem e vNFTot) — menores deixados para depois
- vItem e vNFTot são opcionais e desligados por padrão: o contador marca "Informar o valor total do item e da nota (vItem/vNFTot)" na configuração fiscal da empresa (`trib.informar_vitem`). Só saem com a opção ligada, com `gIBSCBS`, com `dhEmi` antes de 01/01/2027, sem item de importação e sem item com ICMS monofásico retido (`vICMSMonoReten` maior que 0). Sem isso o XML é idêntico ao de antes.
- Mono: o `vNF` deste sistema não inclui o `vICMSMonoReten`. Até o contador responder, nota com mono não emite `vItem`/`vNFTot` e a conferência do total 610 é pulada para ela. O dono não tem cliente de combustível, então o custo é baixo.
- Regras de nota complementar (Anexo I): nenhuma NF-e/NF referenciada (`refNFe`/`refNF`) e nenhuma `refNFeSig` dá 254; mais de uma (`refNFe` + `refNF`) dá 255. A `refNFeSig` só libera a 254 e a 864, nunca bloqueia (NÃO CONFIRMADO). A 316 confere só a `refNFe`. A `refCTe` liberar a 321 é NÃO CONFIRMADO.
- Regra 864: nota com `indPres` 5 (presencial fora do estabelecimento) agora exige uma NF-e ou NF referenciada. Os e2e que usavam `indPres` 5 sem referência foram ajustados.

### Decisão datada (parte 5)
- 22/12/2026: emitir `vItem`/`vNFTot` pelo `dhEmi` antes de 2027, com a fórmula de 2026 e sob opção do contador; não emitir de 2027 em diante. **Decidir com o contador até 29/03/2027 (homologação) / 26/04/2027 (produção).**

### Conferir com o contador (parte 5)
- [ ] A opção de `vItem`/`vNFTot` deve ficar ligada em 2026? Hoje fica desligada (a nota passa sem o campo, que é opcional até as rejeições começarem).
- [ ] O `vNF` deve incluir o `vICMSMonoReten` (NT 2023.001)? Hoje não inclui; enquanto não houver resposta, nota com mono não leva `vItem`/`vNFTot` e pula a conferência 610.
- [ ] Fórmula de 2027 (possível dupla contagem de `vIBS`/`vCBS`/`vIS`).
- [ ] Corte pelo `dhEmi` (31/12/2026 e 01/01/2027, fuso -03:00).
- [ ] Nota com item de importação (hoje não emite `vItem`/`vNFTot`).
- [ ] Finalidades 5 e 6.
- [ ] Rejeição 869 com `vNFTot`.
- [ ] NÃO CONFIRMADO: 321 com algum ou todos os itens na lista de CFOP; `refNF` modelo 02 (dispensa 254/864, não conta na 255); (794: a tabela `ind_pres` oferece o 4 porque a NFC-e usa; a NF-e bloqueia pela 794 e pelo aviso na configuração); 269 e 678; 805; limites por UF (417, 418, 628, 935); 1137, 1004, 865 e 866 com `vNFTot` (vigência 2027); CFOP × finalidade; CEST × NCM; cBenef por UF; cClassTrib × regime; `refNFeSig` (só libera 254 e 864); `refCTe` liberando a 321.
- As sete Resoluções do plano (docs/superpowers/plans/2026-12-22-nfe-p5-validacao-cruzada.md) valem como decisões da parte 5; a regra de nota complementar seguiu o Anexo I oficial (254/255) em vez do texto do plano.

### Menores deixados para depois (parte 5)
- 321 conta `refCTe` (permissivo; comentário NÃO CONFIRMADO).
- Sem testes no nível `montar` para `refNF` + `refNFe` dar 255 e para só `refNFeSig` (o núcleo cobre); asserção frouxa no caso "uma" da 254/255.
- A guarda compara o `vItem` arredondado com o `vNF` cru (inalcançável); vários testes tiram o `vItem` esperado de `NfeCalculoCore.vItem` (circular, conferido contra o `vNF`); `empresa.html:445`: rótulo longo sem `nf-dica`.
- Teste com `replace` só cosmético; o leitor de centavos `cs` devolve 0 em silêncio quando não é `N.NN`; `cs`/grupo repetem os centavos de `conferirTotais`.
- `conferirVItem`: a soma com `vItem` parcial é inalcançável; apelido redundante `const fmt = fmtR` (`nfe-xml-core.js:47`).

## CNPJ alfanumérico — menores deixados para depois
- NÃO CONFIRMADO (testar em homologação): a NFS-e Nacional aceitar CNPJ alfanumérico no leiaute e na `Id` da DPS (`DPS` + 42 caracteres). O servidor e o cliente agora aceitam a `Id` com letras (`DPS\d{8}[0-9A-Z]{14}\d{20}`) e o SEFIN falso troca as letras por 0 na chave falsa de 50 dígitos. Se a Receita aceitar letras na `Id` e na chave, revisar o link de consulta da NFS-e (`urlConsulta`, `dig(chave)`), que hoje descarta as letras.
- NÃO CONFIRMADO: o `2.16.76.1.3.3` do e-CNPJ ICP-Brasil gravar letras (o sistema lê o CNPJ do certificado também com letras; `cnpjDoTexto` só confere o DV quando o texto tem letras, texto só de números é lido como antes).
- NÃO CONFIRMADO: `publica.cnpj.ws` aceitar CNPJ com letras (busca de dados do fornecedor e da empresa). A consulta roda sem mudança de endereço.
- XSD do pacote oficial vendorizado ainda numérico (resultado da sonda da Task 5): para emitente alfanumérico, os XSDs de cancelamento e de CC-e recusam a `Id`, o CNPJ e a `chNFe`, e o de inutilização recusa a `Id`. O servidor responde `400 xml_invalido` e nada vai à SEFAZ. A autorização da NF-e não é afetada, porque o `tiposBasico_v4.00` já é alfanumérico. Correção: baixar o pacote oficial atualizado quando for publicado; nunca editar os schemas atuais. Os testes que fixam isso ficam num único bloco marcado em `tests/servidor-nfe-eventos.test.js`.
- A NT 2025.001 escreve "código 100" no texto, mas usa 101 e 99 no exemplo (CODE-128: 101 troca C para A, 99 troca A para C; 100 é o Code B). Implementado 101 e 99.
- Mudanças de comportamento (avisar o dono): cancelamento, CC-e e inutilização passam a recusar CNPJ do emitente com DV errado (antes só conferiam 14 números); a consulta pública de CNPJ só roda para CNPJ válido (antes rodava também com o DV errado); a regex `conferirInut` do `Id` aceita letras na parte do CNPJ.
- A chave de acesso lida de PDF só vale impressa em grupos e, se tiver letras, com o DV conferido (NT 2025.001, ASCII menos 48, módulo 11).
- Menores da revisão das tasks: não há e2e para 11 caracteres com uma letra, 12 ou 13 dígitos e colar no meio; o cursor pode ficar uma posição fora (limitado); `cnpjMudou` bloqueia a busca quando o DV está errado; o teste-guarda 3 é quase tautológico; `nota-pedido.js` tem uma regex de chave embutida; `modulosDe` repete o laço do `code128c`; falta teste para texto de números ímpar.
- `docDoCliente` (T2): um CPF com caracteres soltos (fora de dígitos e separadores) não é limpo; fica como foi digitado.
- `chaveNoTexto` (T4): a passada por trechos de texto ainda tem um falso positivo residual (um trecho de 44 caracteres em grupos que por acaso tenha formato e DV certos); só o formato e o DV protegem.
- Testes do T3: o fixture do teste de `chaveNoTexto`/code128 é difícil de ler (vetores montados em linha) e falta o teste de texto de dígitos de quantidade ímpar no `code128`.
- Testes-guarda do T5 (os que protegem as regex de `Id` e de chave) não foram feitos em vermelho primeiro (red-green); passam desde que nasceram.
- A chave da NFS-e (50 dígitos) segue só numérica no cliente e no servidor (`chaveDoXml`/`chaveDoJson`, `\d{50}`): NÃO CONFIRMADO se a chave ganha letras com o CNPJ alfanumérico; sem mudança de código até a Receita publicar.

### Perguntas ao dono (CNPJ alfanumérico)
- Algum cliente já tem CNPJ alfanumérico (empresa aberta depois de julho de 2026)? Com isso dá para testar a NFS-e e o certificado de verdade.

### Decisões do plano (CNPJ alfanumérico)
- A normalização tira só `.`, `/`, `-` e espaço; qualquer outro caractere fica e invalida o CNPJ (nada é apagado em silêncio). O filtro de digitação é outra função e descarta o que não é letra A–Z ou número.
- CNPJ com todos os caracteres iguais é inválido: mais rígido que a referência da RFB, que só recusa zeros.
- Minúscula vira maiúscula só em ASCII (`ß` não vira `SS`).

## Respostas do dono (22/12/2026)
- Venda para órgão público ou Zona Franca/ALC: **não**. A 3c2c (compra governamental, `gCompraGov`/`gTribCompraGov`) **não será feita**; `gTribCompraGov` segue em `EXCLUIR_RTC`. O `gALCZFMCBS` (3c2b) fica pronto, mas sem uso.
- Desconto ou abatimento depois da venda: **não**. A nota de crédito 04 (3c3) fica como está; nada novo a fazer.
- Nota de importação (DI/adi, `II`, `nFCI`, CFOP 3xxx de entrada): **não**. Fica fora; só a devolução de exportação continua.
- Cliente com CNPJ alfanumérico: **não** por enquanto. O suporte já está pronto; os testes reais da NFS-e e do certificado com letras esperam o primeiro cliente assim.
- Junto com as respostas de 22/12 (sem Suframa, sem CNO/CIB, sem produtor rural, sem combustível, DANFE mostra IBS/CBS zerados, cartão em maquininha separada): a NF-e modelo 55 fica completa para o uso dos clientes. O que resta são as perguntas ao contador (seções das partes 3c a 5).

## NFS-e — IBS/CBS na DPS 1.02 — menores deixados para depois
- Campos do Simples de 2027 (`opSimpNac` 4, `regApIBSCBSSN`, `cAtvSN`, NT 009 2.4) não estão no XSD 1.02 publicado em 08/12/2026. **Reconferir depois da Release 4 (24/12/2026)**: se o XSD for republicado, vendorizar o pacote novo (sem regenerar nada à mão) e atualizar `servidor/schemas/nfse/1.02/LEIA-ME.txt`.
- Fora desta entrega: subgrupos de `gIBSCBS` (`cCredPres`, `gTribRegular`, `gDif`; os dois últimos BLOQUEIAM a emissão, `cCredPres` só avisa), compras governamentais, imóveis/bens móveis/condomínio, `finNFSe` 1/2, `indDest` 1/`dest`, `gRefNFSe`.
- Uma configuração de IBS/CBS por empresa (nada por município nem por serviço).
- NÃO CONFIRMADO: E0855 aplicado ao Simples em 2026; `ind_nfse` da tabela cClassTrib = válido para NFS-e (o E0958 quem decide é a Calculadora); prazo de aceitação da 1.01 (E1260); texto dos Atos Conjuntos 7 e 12/2026; endpoint/URL da 1.02 no teste real; se `cCredPres` é obrigatório quando a tabela o prevê.
- O Anexo VIII é só uma dica de texto fixo (sem tabela lida, sem códigos na tela).
- `cind_op` guarda as 40 linhas do Anexo VII (as de NF-e incluídas) e agora valida o `cIndOp` da NF-e: **avisar o dono** (campo deixou de ser texto livre). A fonte da lista de NF-e é o Anexo VII da NFS-e (M2 adiado: conferir com a tabela própria da NF-e).
- O XSD 1.02 `TSCNPJ` aceita `[0-9A-Z]{14}`: a parte de leiaute da pendência do CNPJ alfanumérico está resolvida; o comportamento da Receita segue NÃO CONFIRMADO.
- Tabela do cIndOp (antiga pendência em `pendencias-gerais.md:234`): resolvida na Tarefa 2.
- Menores adiados do desenvolvimento: `dCompet` vazio ou fora do ISO conta como não obrigatório (quem chama deve sempre passar uma `dCompet` real); E0959 é pulado quando falta o CST (inofensivo); erros de carga por tabela são verbosos; a tela de configuração avalia "hoje" com a data do navegador (só `montarDps`, dia de Brasília do `dhEmi`, decide); o rodapé da tela de emissão não explica avisos de qualquer tipo; a SEFIN falsa dos testes devolve NFS-e que não é válida no XSD nfse 1.02 (já era assim).

## NFS-e — cancelamento e substituição

### Decisões desta entrega (branch `feat/nfse-cancelamento`)
- Quem cancela uma NFS-e é o **Administrador**. "Verificar cancelamento" fica aberto a quem pode emitir notas, porque só LÊ a Receita e registra o que já aconteceu (uma nota pode aparecer como Cancelada para quem não é Administrador).
- Nota com **outro evento** na Receita (`outro_evento`, por exemplo já substituída): o cancelamento é bloqueado com "confira no Emissor Nacional". O estado vira "substituída" automaticamente quando a nota substituta foi emitida pelo próprio SCTech; caso contrário, o caso se resolve no Emissor Nacional. O sistema nunca presume o que aconteceu.
- Nota marcada **substituída** não vira "cancelada" por uma resposta posterior da Receita (ficam como estão); os dois casos terminais se resolvem no Emissor Nacional.
- A substituição só vale no **mesmo ambiente** (Testes com Testes, Produção com Produção).
- **Cancelar NFS-e não mexe no Financeiro** (sem sincronização com contas a receber): quem cancela decide, no Financeiro, o que fazer com o lançamento.
- Nota cancelada e nota substituída ficam com `status:'cancelada'` em `sc_nf` (a substituída também guarda `substituida_por`).
- O motivo e a justificativa são escolhidos por quem cancela/substitui (sem motivo padrão); o que não está confirmado só gera aviso.

### NÃO CONFIRMADO — conferir no teste real (ambiente de Testes)
- Nome do campo JSON do `POST /eventos` (`pedidoRegistroEventoXmlGZipB64`) e se vai em gzip + base64.
- Formato das respostas do `POST` e do `GET /eventos` e em qual campo vem o XML do evento (o sistema procura em qualquer campo `*XmlGZipB64`).
- URI da referência da assinatura (`Reference URI="#PRE…"`, por analogia com a DPS).
- Prazo do município (E0822): o sistema NÃO bloqueia por prazo, só traduz a rejeição.
- Se `E0840` é mesmo a resposta de um segundo cancelamento da mesma nota.
- Comportamento do `dhEvento` com 2 minutos a menos (margem de relógio).
- Se o `Id` do evento de 59 caracteres é aceito pelo XSD e pela Sefin reais.

### Fora desta entrega
- Análise fiscal (`e101103`, `e105104/e105105`), manifestação do tomador, cancelamento de NFS-e emitida fora do SCTech, cancelamento em lote.
