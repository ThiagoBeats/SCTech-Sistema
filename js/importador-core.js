'use strict';
// Nucleo do importador de tabelas de fornecedor: so funcoes puras.
// Sem DOM, sem db, sem localStorage — para poder rodar em `node --test`.
(function (raiz) {

    function normalizarNome(bruto) {
        if (bruto === null || bruto === undefined) return '';
        return String(bruto).replace(/\s+/g, ' ').trim();
    }

    function normalizarCodigo(bruto) {
        if (bruto === null || bruto === undefined) return { codigo: '', promocional: false };
        const texto = String(bruto).trim();
        const promocional = texto.startsWith('*');
        const codigo = texto.replace(/\*/g, '').replace(/\s+/g, '').toUpperCase();
        return { codigo, promocional };
    }

    function normalizarPreco(bruto) {
        const recusa = motivo => ({ valor: null, ok: false, motivo });
        if (bruto === null || bruto === undefined) return recusa('Preço em branco');
        if (typeof bruto === 'number') {
            if (!isFinite(bruto)) return recusa('Preço não é um número');
            if (bruto < 0) return recusa('Preço negativo não é válido');
            return { valor: Math.round(bruto * 100) / 100, ok: true, motivo: null };
        }
        const texto = String(bruto).trim();
        if (!texto) return recusa('Preço em branco');
        if (/^-+$/.test(texto)) return recusa('Preço "' + texto + '" — item sem preço na tabela');
        // tira R$, espacos e separador de milhar; vírgula vira ponto decimal
        const limpo = texto.replace(/R\$/gi, '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
        const n = Number(limpo);
        if (!isFinite(n) || limpo === '') return recusa('Preço "' + texto + '" não é um número');
        if (n < 0) return recusa('Preço negativo não é válido');
        return { valor: Math.round(n * 100) / 100, ok: true, motivo: null };
    }

    // Leitura completa da largura: alem de `valor`/`aviso` devolve tambem `motivo`,
    // que separa CELULA VAZIA (motivo null — nada a dizer) de CELULA ILEGIVEL
    // (havia conteudo e nao deu para ler). Essa diferenca e o que impede a
    // largura padrao de 2,80 m de ser aplicada em silencio a uma celula como
    // "2,65/2,70" (Promocionais-Book 06, codigo 1031).
    function _lerLargura(bruto) {
        const vazio = { valor: null, aviso: null, motivo: null };
        const ilegivel = texto => ({
            valor: null, aviso: null,
            motivo: 'Largura "' + texto + '" não pôde ser lida; confira a largura antes de importar'
        });

        if (bruto === null || bruto === undefined || bruto === '') return vazio;

        // Se é número, valida e processa
        if (typeof bruto === 'number') {
            if (!isFinite(bruto) || bruto < 0) return ilegivel(String(bruto));
            const aviso = bruto > 10
                ? 'Largura ' + bruto + ' parece estar em centímetros; confira se deveria ser em metros'
                : null;
            return { valor: bruto, aviso, motivo: null };
        }

        // String: rejeita R$ (coluna mapeada errado), aceita unidades de comprimento
        const texto = String(bruto).trim();
        if (!texto) return vazio;
        if (/R\$/.test(texto)) return ilegivel(texto);

        // Parse: número com vírgula ou ponto como decimal, opcionalmente seguido de espaço e unidade (m, cm, mm)
        const match = texto.match(/^([\d]+[.,]?[\d]*)\s*([a-z]*)$/i);
        if (!match) return ilegivel(texto);

        const numPart = match[1];
        if (!numPart) return ilegivel(texto);

        // Converte vírgula em ponto e valida número
        const limpo = numPart.replace(',', '.');
        const n = Number(limpo);

        if (!isFinite(n) || n < 0) return ilegivel(texto);

        // Arredonda para 2 casas decimais
        const valor = Math.round(n * 100) / 100;

        // Aviso se parece estar em centímetros
        const aviso = valor > 10
            ? 'Largura ' + valor + ' parece estar em centímetros; confira se deveria ser em metros'
            : null;

        return { valor, aviso, motivo: null };
    }

    // Contrato publico historico: { valor, aviso }. O motivo da recusa fica em
    // `motivoLarguraIlegivel`, funcao irma, para nao mudar a forma deste retorno.
    function normalizarLargura(bruto) {
        const r = _lerLargura(bruto);
        return { valor: r.valor, aviso: r.aviso };
    }

    // Devolve o motivo quando a celula TINHA conteudo e nao pôde ser lida como
    // largura; devolve null para celula vazia e para largura lida com sucesso.
    function motivoLarguraIlegivel(bruto) {
        return _lerLargura(bruto).motivo;
    }

    // Rotulos que indicam que a linha e um cabecalho de tabela.
    const ROTULOS_CABECALHO = [
        /C[OÓ]D/i, /DESCRI/i, /NOME/i, /LARGURA/i, /PRE[CÇ]O/i,
        /CORTE/i, /PE[CÇ]A/i, /UNID/i, /QUANT/i, /COR/i, /REF/i
    ];

    // Padroes para detectar se um rotulo e de codigo ou de nome (para detectarCabecalho)
    const PADROES_CODIGO_CABECALHO = [/C[OÓ]D/i, /REF(ER[EÊ]NCIA)?/i];
    const PADROES_NOME_CABECALHO = [/DESCRI/i, /NOME/i, /PRODUTO/i, /ARTIGO/i];

    function _rotulosDaLinha(linha) {
        return (linha || []).map(c => normalizarNome(c));
    }

    function _ehRotuloCodigo(rotulo) {
        return rotulo && PADROES_CODIGO_CABECALHO.some(r => r.test(rotulo));
    }

    function _ehRotuloNome(rotulo) {
        return rotulo && PADROES_NOME_CABECALHO.some(r => r.test(rotulo));
    }

    function detectarCabecalho(linhas) {
        const limite = Math.min((linhas || []).length, 15);
        let melhor = { indice: -1, pontos: 0, colunas: [] };
        let primeiroComCodigoENome = null;

        for (let i = 0; i < limite; i++) {
            const colunas = _rotulosDaLinha(linhas[i]);
            const preenchidas = colunas.filter(c => c !== '').length;
            if (preenchidas < 2) continue;
            const pontos = colunas.filter(c => c && ROTULOS_CABECALHO.some(r => r.test(c))).length;
            if (pontos >= 2 && pontos > melhor.pontos) melhor = { indice: i, pontos, colunas };

            // Verifica se esta linha tem AMBOS um rotulo de codigo E um rotulo de nome
            const temCodigo = colunas.some(c => _ehRotuloCodigo(c));
            const temNome = colunas.some(c => _ehRotuloNome(c));
            if (temCodigo && temNome && !primeiroComCodigoENome) {
                primeiroComCodigoENome = { indice: i, colunas };
            }
        }

        // Prefere o primeiro cabecalho com AMBOS codigo e nome, senao usa o melhor por pontos
        if (primeiroComCodigoENome) {
            return { indice: primeiroComCodigoENome.indice, colunas: primeiroComCodigoENome.colunas };
        }
        return melhor.indice === -1
            ? { indice: -1, colunas: [] }
            : { indice: melhor.indice, colunas: melhor.colunas };
    }

    function ehLinhaDeProduto(linha, mapa) {
        if (!linha || !mapa) return false;

        // Extrai o codigo e nome da linha
        const codigoBruto = mapa.codigo >= 0 ? linha[mapa.codigo] : undefined;
        const nomeBruto = mapa.nome >= 0 ? linha[mapa.nome] : undefined;

        // Normaliza
        const { codigo } = normalizarCodigo(codigoBruto);
        const nome = normalizarNome(nomeBruto);

        // Rejeita se nao tem codigo ou nome
        if (codigo === '' || nome === '') return false;

        // Rejeita se AMBAS as células parecem ser rótulos de cabeçalho.
        // Uma linha de cabeçalho duplicado tem tanto um código-rótulo (CÓD, REF, etc)
        // quanto um nome-rótulo (DESCRIÇÃO, NOME, ARTIGO, etc).
        // Mas um produto real pode ter um código como "CODIGO-123" ou um nome como "PRODUTO"
        // isoladamente — só rejeitamos se ambos parecem rótulos.
        const codigoEhRotulo = _ehRotuloCodigo(normalizarNome(codigoBruto));
        const nomeEhRotulo = _ehRotuloNome(normalizarNome(nomeBruto));

        if (codigoEhRotulo && nomeEhRotulo) {
            return false;
        }

        return true;
    }

    // Motivo pelo qual uma linha RECUSADA por ehLinhaDeProduto ainda assim deve
    // chegar a conferencia, ou null quando ela e mesmo ruido de formatacao.
    // Regra: preco legivel E pelo menos um entre codigo e nome. Linha sem os
    // tres continua descartada; linha de cabecalho repetido (codigo-rotulo E
    // nome-rotulo) tambem, porque nao e produto.
    function _motivoLinhaIncompleta(linha, mapa) {
        if (!linha || !mapa) return null;

        const codigoBruto = mapa.codigo >= 0 ? linha[mapa.codigo] : undefined;
        const nomeBruto = mapa.nome >= 0 ? linha[mapa.nome] : undefined;
        const codigo = normalizarCodigo(codigoBruto).codigo;
        const nome = normalizarNome(nomeBruto);

        if (codigo !== '' && nome !== '') return null; // cabecalho repetido: nao e produto
        if (codigo === '' && nome === '') return null; // linha sem nada: ruido

        const fonte = _colunaDePreco(mapa);
        if (fonte.indice < 0) return null;
        if (!normalizarPreco(linha[fonte.indice]).ok) return null;

        return codigo === ''
            ? 'Linha com preço mas sem código — complete o código ou deixe desmarcada'
            : 'Linha com preço mas sem nome — complete o nome ou deixe desmarcada';
    }

    // De qual coluna sai o CUSTO que forma o preco de venda. As duas colunas
    // podem ser mapeadas ao mesmo tempo e ambas sao gravadas, mas so uma vira
    // custo; a outra fica registrada crua, como veio, para orcamento e consulta.
    //
    // TECIDO sai do CORTE: ele e' vendido por metro cortado, e e' esse preco
    // que o pedido multiplica pelo consumo linear. MATERIAL mantem a regra
    // antiga, em que a peca manda, para nao mexer no preco do que ja foi
    // importado. Com so uma coluna mapeada, os dois usam a que houver.
    function _colunaDePreco(mapa, tipo) {
        const m = mapa || {};
        const temCorte = m.preco >= 0;
        const temPeca = m.preco_peca >= 0;
        if (tipo === 'tecido' && temCorte) return { indice: m.preco, porPeca: false, temCorte };
        if (temPeca) return { indice: m.preco_peca, porPeca: true, temCorte };
        return { indice: temCorte ? m.preco : -1, porPeca: false, temCorte };
    }

    // Valor cru de uma coluna de preco, ou null quando nao mapeada/ilegivel.
    function _precoCru(linha, indice) {
        if (!(indice >= 0)) return null;
        const p = normalizarPreco(linha[indice]);
        return p.ok ? p.valor : null;
    }

    function _acharColuna(colunas, padroes) {
        for (const padrao of padroes) {
            const i = colunas.findIndex(c => c && padrao.test(c));
            if (i !== -1) return i;
        }
        return -1;
    }

    function sugerirMapeamento(colunas) {
        const cols = (colunas || []).map(c => normalizarNome(c));
        return {
            codigo:  _acharColuna(cols, PADROES_CODIGO_CABECALHO),
            nome:    _acharColuna(cols, PADROES_NOME_CABECALHO),
            largura: _acharColuna(cols, [/LARGURA/i]),
            // CORTE (preco do metro cortado) e o padrao definido na spec
            preco:   _acharColuna(cols, [/CORTE/i, /PRE[CÇ]O/i, /VALOR/i, /PE[CÇ]A/i]),
            unidade: _acharColuna(cols, [/UNID/i, /^UN$/i])
        };
    }

    function sugerirTipoAba(nomeAba, colunas) {
        const nome = normalizarNome(nomeAba).toUpperCase();
        if (nome === 'CAPA' || nome === '') return 'ignorar';
        const cols = (colunas || []).map(c => normalizarNome(c));
        // Persiana: só o nome da aba diz (sem "acessório", "material", "componente"
        // ou "kit"); nunca pelas colunas, para não mudar a sugestão de tecido/material.
        const semAcento = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (/PERSIANA/.test(semAcento) && !/ACESSOR|MATERIAL|MATERIAIS|COMPONENTE|KIT/.test(semAcento)) return 'persiana';
        if (cols.some(c => /LARGURA/i.test(c))) return 'tecido';
        return 'material';
    }

    const UNIDADES_VALIDAS = ['un', 'm', 'cm', 'kg', 'cj', 'cx', 'par', 'pct'];

    // Devolve { unidade, aviso }. `unidade` null significa "a tabela nao disse
    // nada de confiavel sobre a unidade" — quem grava deve PRESERVAR a unidade
    // que o registro ja tem em vez de assumir 'un'. Isso evita que um material
    // que o dono ajustou a mao para 'cx' volte a 'un' na reimportacao mensal.
    function _lerUnidade(bruto, tipo, temColuna) {
        if (tipo === 'tecido') return { unidade: 'm', aviso: null };
        if (!temColuna) return { unidade: null, aviso: null };
        const texto = normalizarNome(bruto);
        if (!texto) return { unidade: 'un', aviso: null };
        const u = texto.toLowerCase().replace(/\./g, '');
        if (UNIDADES_VALIDAS.includes(u)) return { unidade: u, aviso: null };
        return {
            unidade: null,
            aviso: 'Unidade "' + texto + '" não é reconhecida; a unidade atual do item será mantida'
        };
    }

    // Indexacao direta (sem .map) para que "buracos" de celulas mescladas/ausentes
    // e strings vazias sejam tratados da mesma forma ao comparar dois cabecalhos.
    function _celulasParaComparar(linha) {
        const tamanho = (linha || []).length;
        const out = [];
        for (let i = 0; i < tamanho; i++) out.push(normalizarNome(linha[i]));
        return out;
    }

    function montarItens(opcoes) {
        const linhas = opcoes.linhas || [];
        const mapa = opcoes.mapa; // UM UNICO mapeamento para a aba inteira: nao ha remapeamento adaptativo.
        const tipo = opcoes.tipo;
        const aba = opcoes.aba || '';
        const cabecalhoIndice = opcoes.cabecalhoIndice;
        const inicio = (cabecalhoIndice >= 0 ? cabecalhoIndice : -1) + 1;
        const itens = [];

        // Cabecalho com que a aba comecou, para comparar com possiveis cabecalhos repetidos
        // no meio da planilha (algumas planilhas repetem o cabecalho identico a cada secao).
        const cabecalhoOriginal = cabecalhoIndice >= 0 ? _celulasParaComparar(linhas[cabecalhoIndice]) : null;

        // -1 = nenhuma mudanca de layout encontrada ainda; senao, indice da linha
        // (0-based) onde um cabecalho DIFERENTE do original apareceu no meio da planilha.
        let linhaMudancaLayout = -1;

        for (let i = inicio; i < linhas.length; i++) {
            const linha = linhas[i];

            // Deteccao de cabecalho no meio da planilha: a celula na coluna de codigo
            // (posicao definida pelo mapa) e um ROTULO puro de codigo, nao um codigo de produto.
            //
            // Usa um teste ANCORADO (^...$), propositalmente diferente do PADROES_CODIGO_CABECALHO
            // compartilhado (que e uma busca de substring, usada em outros lugares para achar a
            // linha de cabecalho original). Um teste sem ancora aqui destruiria produtos reais:
            // "REF001", "COD-99" e "CODIGO123" sao codigos de produto legitimos e todos contêm
            // "COD"/"REF" como substring. So uma celula que e EXATAMENTE um rotulo de codigo
            // ("CODIGO", "CÓD", "REF", "REFERENCIA"...) conta como cabecalho. Nao "unificar"
            // com PADROES_CODIGO_CABECALHO — isso ja causou perda de dados numa tentativa anterior.
            // "CÓD." — abreviado E com ponto final — e o rotulo usado em TODAS as
            // abas de material do arquivo real. Duas mudancas sao necessarias para
            // reconhece-lo: o ponto final opcional (`\.?$`) e a abreviacao (o antigo
            // `C[OÓ]DIGO?` exigia pelo menos "CODIG" e nunca casou "CÓD"). Continua
            // ancorado, entao "REF001" e "CODIGO123" seguem sendo produto, nao cabecalho.
            const codigoNaLinha = mapa.codigo >= 0 ? normalizarNome(linha[mapa.codigo]) : '';
            const ehCabecalhoMarcado = codigoNaLinha && /^(C[OÓ]D(IGO?)?|REF(ER[EÊ]NCIA)?)\.?$/i.test(codigoNaLinha);

            if (ehCabecalhoMarcado) {
                // Linha de cabecalho no meio da planilha nunca vira item; so serve para
                // avisar (nao para remapear) quando o layout muda.
                if (linhaMudancaLayout === -1) {
                    const colunasAqui = _celulasParaComparar(linha);
                    const igualAoOriginal = cabecalhoOriginal !== null &&
                        JSON.stringify(colunasAqui) === JSON.stringify(cabecalhoOriginal);
                    if (!igualAoOriginal) {
                        // Cabecalho repetido mas DIFERENTE do original (ou nao ha original para
                        // comparar): a partir daqui os itens continuam usando o MESMO `mapa`,
                        // porem marcados com `problema` para conferencia manual.
                        linhaMudancaLayout = i;
                    }
                    // Se for identico ao original, nao muda nada: so pula a linha, sem aviso.
                }
                continue;
            }

            // Linha que nao passa em ehLinhaDeProduto ainda pode ser um produto
            // real cujo codigo ou nome ficou noutra linha fisica (celula mesclada
            // no Excel, descricao quebrada no PDF). Se ela tem PRECO LEGIVEL e ao
            // menos um entre codigo e nome, entra na conferencia com `problema`
            // preenchido, desmarcada, em vez de sumir calada.
            let faltando = null;
            if (!ehLinhaDeProduto(linha, mapa)) {
                faltando = _motivoLinhaIncompleta(linha, mapa);
                if (!faltando) continue;
            }

            const cod = normalizarCodigo(linha[mapa.codigo]);
            const avisos = [];
            if (cod.promocional) avisos.push('Código veio marcado como promocional (com *) na tabela');

            let largura = null;
            let larguraIlegivel = false;
            if (mapa.largura >= 0) {
                const l = _lerLargura(linha[mapa.largura]);
                largura = l.valor;
                if (l.aviso) avisos.push(l.aviso);
                if (l.motivo) { larguraIlegivel = true; avisos.push(l.motivo); }
            }

            const fontePreco = _colunaDePreco(mapa, tipo);
            const p = fontePreco.indice >= 0
                ? normalizarPreco(linha[fontePreco.indice])
                : { valor: null, ok: false, motivo: 'A planilha não tem coluna de preço mapeada' };
            // So avisa quando a coluna de corte NAO foi mapeada: ai o custo vir
            // da peca pode ter sido descuido. Com as duas mapeadas a escolha e
            // deliberada e o aviso viraria ruido em cada linha.
            if (fontePreco.porPeca && p.ok && !fontePreco.temCorte) {
                avisos.push('Custo veio da coluna de preço por peça, não da de preço por corte');
            }

            const nome = normalizarNome(linha[mapa.nome]);

            // Aviso se o nome é puramente numérico (possível mapeamento errado)
            if (nome && /^\d+[.,]?\d*$/.test(nome)) {
                avisos.push('Nome do produto é puramente numérico; verifique se o mapeamento de colunas está correto');
            }

            const u = _lerUnidade(mapa.unidade >= 0 ? linha[mapa.unidade] : '', tipo, mapa.unidade >= 0);
            if (u.aviso) avisos.push(u.aviso);

            let problema = p.ok ? null : p.motivo;
            if (faltando) problema = problema ? problema + ' ' + faltando : faltando;
            if (linhaMudancaLayout >= 0) {
                const avisoLayout = 'A planilha muda de layout a partir da linha ' + (linhaMudancaLayout + 1) +
                    '; confira os valores desta linha antes de importar.';
                problema = problema ? problema + ' ' + avisoLayout : avisoLayout;
            }

            itens.push({
                aba,
                linha: i,
                codigo: cod.codigo,
                nome,
                largura,
                largura_ilegivel: larguraIlegivel,
                preco_custo: p.ok ? p.valor : null,
                // Os dois valores da tabela, crus. O que nao virou custo fica
                // aqui so para registro e orcamento; nenhuma margem incide nele.
                preco_corte: _precoCru(linha, (mapa || {}).preco),
                preco_peca: _precoCru(linha, (mapa || {}).preco_peca),
                unidade: u.unidade,
                tipo,
                promocional: cod.promocional,
                avisos,
                problema
            });
        }
        return itens;
    }

    function markupDeExistente(registro) {
        if (!registro) return null;
        const custo = Number(registro.preco_custo);
        const venda = Number(registro.preco);
        if (!isFinite(custo) || custo <= 0) return null;
        if (!isFinite(venda) || venda <= 0) return null;
        return Math.round(((venda / custo) - 1) * 10000) / 100;
    }

    function aplicarMarkup(precoCusto, markupPercentual) {
        const custo = Number(precoCusto) || 0;
        const markup = Number(markupPercentual) || 0;
        return Math.round(custo * (1 + markup / 100) * 100) / 100;
    }

    function indexarExistentes(catalogo, materiais) {
        const porCodigo = new Map();
        const porNome = new Map();
        const registrar = (lista, tipo) => {
            (lista || []).forEach(registro => {
                const cod = normalizarCodigo(registro.referencia).codigo;
                if (cod) porCodigo.set(cod, { registro, tipo });
                const nome = normalizarNome(registro.nome).toLowerCase();
                if (nome) porNome.set(tipo + '|' + nome, { registro, tipo });
            });
        };
        registrar(catalogo, 'tecido');
        registrar(materiais, 'material');
        return { porCodigo, porNome };
    }

    function classificar(opcoes) {
        const itens = opcoes.itens || [];
        const fornecedorId = opcoes.fornecedorId === undefined ? null : opcoes.fornecedorId;
        const { porCodigo, porNome } = indexarExistentes(opcoes.catalogo, opcoes.materiais);

        // Helper para normalizar IDs de fornecedor sem confundir 0 com ausente
        const normalizarIdFornecedor = v => (v === null || v === undefined) ? '' : String(v);
        const idFornecedorNormalizado = normalizarIdFornecedor(fornecedorId);

        const r = { novos: [], atualizados: [], conflitos: [], nomes_repetidos: [], sem_markup: [], problemas: [], sumiram: [] };
        const vistos = new Set();

        itens.forEach(item => {
            if (item.problema) { r.problemas.push({ item, existente: null, motivo: item.problema }); return; }

            // Normaliza o codigo e nome do item antes de procurar nos indices
            const codigoNormalizado = normalizarCodigo(item.codigo).codigo;
            const nomeNormalizado = normalizarNome(item.nome);

            const achado = porCodigo.get(codigoNormalizado);
            if (achado) {
                vistos.add(codigoNormalizado);
                const existente = achado.registro;
                // Codigo e unico no sistema inteiro: catalogo e materiais dividem o
                // mesmo espaco de nomes. Um codigo que ja existe sob o OUTRO tipo nao
                // pode virar atualizacao — nada seria gravado. E conflito: o usuario
                // decide se edita o codigo.
                if (achado.tipo !== item.tipo) {
                    r.conflitos.push({
                        item, existente,
                        motivo: 'O código ' + codigoNormalizado + ' já pertence a "' + existente.nome + '", cadastrado como '
                            + (achado.tipo === 'tecido' ? 'tecido' : 'material') + '. Edite o código.'
                    });
                    return;
                }
                const idExistenteNormalizado = normalizarIdFornecedor(existente.fornecedor_id);
                const mesmoFornecedor = idExistenteNormalizado === idFornecedorNormalizado;
                if (!mesmoFornecedor) {
                    r.conflitos.push({
                        item, existente,
                        motivo: 'O código ' + codigoNormalizado + ' já pertence a "' + existente.nome + '" de outro fornecedor'
                    });
                    return;
                }
                if (markupDeExistente(existente) === null) {
                    r.sem_markup.push({ item, existente, motivo: 'Item sem margem registrada — defina a margem para calcular a venda' });
                    return;
                }
                r.atualizados.push({ item, existente, motivo: null });
                return;
            }

            const donoDoNome = porNome.get(item.tipo + '|' + nomeNormalizado.toLowerCase());
            if (donoDoNome) {
                r.nomes_repetidos.push({
                    item, existente: donoDoNome.registro,
                    motivo: 'O nome "' + nomeNormalizado + '" já é usado pelo código ' + (donoDoNome.registro.referencia || '(sem código)')
                });
                return;
            }

            r.novos.push({ item, existente: null, motivo: null });
        });

        porCodigo.forEach((achado, codigo) => {
            if (vistos.has(codigo)) return;
            const idExistenteNormalizado = normalizarIdFornecedor(achado.registro.fornecedor_id);
            if (idExistenteNormalizado !== idFornecedorNormalizado) return;
            r.sumiram.push({
                item: null, existente: achado.registro,
                motivo: 'Está cadastrado mas não veio nesta tabela — nada será alterado'
            });
        });

        return r;
    }

    const LARGURA_PADRAO = 2.80;
    // Estoque minimo, em metros, com que todo tecido importado e criado.
    const MIN_ESTOQUE_TECIDO = 10;

    // Unicos campos que o importador escreve num registro. Tudo o que esta fora
    // desta lista — id, min_estoque, imagem, estoque_atual — pertence ao dia a dia
    // do negocio e nunca e tocado, nem ao gravar nem ao desfazer.
    const CAMPOS_DO_IMPORTADOR = [
        'referencia', 'nome', 'preco_custo', 'preco', 'unidade', 'largura_rolo',
        'fornecedor_id', 'fornecedor_nome', 'estoque_infinito',
        'preco_corte', 'preco_peca'
    ];

    function _fotografarCampos(registro) {
        const antes = {};
        CAMPOS_DO_IMPORTADOR.forEach(campo => {
            if (Object.prototype.hasOwnProperty.call(registro, campo)) antes[campo] = registro[campo];
        });
        return antes;
    }

    function aplicarImportacao(opcoes) {
        const catalogo = (opcoes.catalogo || []).map(r => Object.assign({}, r));
        const materiais = (opcoes.materiais || []).map(r => Object.assign({}, r));
        const fornecedor = opcoes.fornecedor || null;
        // Regime de estoque escolhido no passo 1 para esta tabela.
        const estoqueInfinito = !!opcoes.estoqueInfinito;

        // Encontra o maior ID existente nas duas listas para evitar colisao
        let maiorIdExistente = -1;
        catalogo.forEach(r => { if (r.id > maiorIdExistente) maiorIdExistente = r.id; });
        materiais.forEach(r => { if (r.id > maiorIdExistente) maiorIdExistente = r.id; });
        let proximoId = Math.max(Number(opcoes.agora) || Date.now(), maiorIdExistente + 1);

        const resumo = { criados: 0, atualizados: 0, ignorados: 0 };
        // Registro cirurgico do que mudou, para o desfazer nao precisar substituir
        // listas inteiras (e assim nunca devolver estoque velho).
        const mudancas = { criados: [], atualizados: [] };
        // Toda decisao que NAO pôde ser aplicada precisa aparecer aqui: sem isto o
        // resumo mente ("0 criado(s), 0 atualizado(s)") sem que nada tenha sido feito.
        const naoAplicadas = [];

        const ignorar = (item, motivo) => {
            resumo.ignorados++;
            if (motivo) naoAplicadas.push({ item: item || null, motivo });
        };

        (opcoes.decisoes || []).forEach(decisao => {
            const item = decisao.item;
            if (!item) { ignorar(null, 'Decisão sem item — nada a gravar'); return; }
            if (decisao.acao === 'ignorar') { resumo.ignorados++; return; }

            const precoCusto = Number(item.preco_custo) || 0;
            const preco = aplicarMarkup(precoCusto, decisao.markup);
            const codigoNormalizado = normalizarCodigo(item.codigo).codigo;
            const lista = item.tipo === 'tecido' ? catalogo : materiais;

            if (decisao.acao !== 'criar' && decisao.acao !== 'atualizar') {
                ignorar(item, decisao.motivo || ('O código ' + codigoNormalizado + ' não pôde ser gravado nesta importação'));
                return;
            }

            if (decisao.acao === 'atualizar') {
                const alvo = decisao.existente ? lista.find(r => r.id === decisao.existente.id) : null;
                if (!alvo) {
                    ignorar(item, 'O item ' + codigoNormalizado
                        + ' seria atualizado, mas o registro não foi encontrado na lista de '
                        + (item.tipo === 'tecido' ? 'tecidos' : 'materiais') + '; nada foi alterado nele');
                    return;
                }
                mudancas.atualizados.push({ tipo: item.tipo, id: alvo.id, antes: _fotografarCampos(alvo) });
                alvo.referencia = codigoNormalizado;
                alvo.nome = item.nome;
                alvo.preco_custo = precoCusto;
                alvo.preco = preco;
                // Valor em branco na tabela nao apaga o que ja estava registrado.
                if (item.preco_corte !== null && item.preco_corte !== undefined) alvo.preco_corte = item.preco_corte;
                if (item.preco_peca !== null && item.preco_peca !== undefined) alvo.preco_peca = item.preco_peca;
                if (item.tipo === 'tecido') {
                    if (item.largura !== null) alvo.largura_rolo = item.largura;
                } else if (item.unidade) {
                    // unidade so e escrita quando a tabela realmente informou uma
                    // unidade reconhecivel; senao a do registro vivo e preservada.
                    alvo.unidade = item.unidade;
                }
                if (fornecedor) { alvo.fornecedor_id = fornecedor.id; alvo.fornecedor_nome = fornecedor.nome; }
                // O regime de estoque vale para os itens desta importação, que
                // são os únicos abrangidos pela operação.
                alvo.estoque_infinito = estoqueInfinito;
                resumo.atualizados++;
                return;
            }

            const base = {
                id: proximoId++,
                referencia: codigoNormalizado,
                nome: item.nome,
                preco_custo: precoCusto,
                preco,
                // Tecido novo ja nasce com estoque minimo, para o alerta de
                // ponto de pedido valer desde a importacao. Material continua
                // em 0 — a quantidade minima de acessorio varia demais.
                // Isto vale so na CRIACAO: numa atualizacao o minimo que o
                // usuario ajustou a mao e preservado. Tecido sem controle de
                // estoque nao ganha minimo: nao ha ponto de pedido para ele.
                min_estoque: item.tipo === 'tecido' && !estoqueInfinito ? MIN_ESTOQUE_TECIDO : 0,
                fornecedor_id: fornecedor ? fornecedor.id : null,
                fornecedor_nome: fornecedor ? fornecedor.nome : '',
                estoque_infinito: estoqueInfinito,
                // Preco por corte e por peca como vieram na tabela. Nenhum dos
                // dois e recalculado: servem para orcamento e consulta.
                preco_corte: item.preco_corte === undefined ? null : item.preco_corte,
                preco_peca: item.preco_peca === undefined ? null : item.preco_peca
            };
            if (item.tipo === 'tecido') {
                // A largura padrao so vale para celula VAZIA. Celula ilegivel
                // ("2,65/2,70", "ate 3,00", "-") nao pode virar 2,80 em silencio:
                // a largura comanda todo o calculo de corte.
                const larguraPadraoPermitida = item.largura === null && !item.largura_ilegivel;
                catalogo.push(Object.assign(base, {
                    largura_rolo: item.largura !== null ? item.largura : (larguraPadraoPermitida ? LARGURA_PADRAO : null),
                    imagem: ''
                }));
            } else {
                materiais.push(Object.assign(base, { unidade: item.unidade || 'un', estoque_atual: 0 }));
            }
            mudancas.criados.push({ tipo: item.tipo, id: base.id });
            resumo.criados++;
        });

        return { catalogo, materiais, resumo, mudancas, naoAplicadas };
    }

    // Desfaz cirurgicamente uma importacao a partir de `mudancas`: remove o que
    // foi criado e devolve aos atualizados SO os campos que o importador escreveu.
    // Nunca toca em estoque_atual, min_estoque, imagem ou id de registro vivo, e
    // nunca substitui as listas inteiras.
    function desfazerImportacao(opcoes) {
        const catalogo = (opcoes.catalogo || []).map(r => Object.assign({}, r));
        const materiais = (opcoes.materiais || []).map(r => Object.assign({}, r));
        const mudancas = opcoes.mudancas || { criados: [], atualizados: [] };
        const resumo = { removidos: 0, revertidos: 0, sumidos: 0, mantidos: 0 };

        const listaDe = tipo => (tipo === 'tecido' ? catalogo : materiais);

        (mudancas.criados || []).forEach(c => {
            const lista = listaDe(c.tipo);
            const i = lista.findIndex(r => r.id === c.id);
            if (i === -1) { resumo.sumidos++; return; }
            // Se o item criado ja movimentou estoque, apagar o cadastro deixaria
            // saldo orfao: o registro fica, e o desfazer avisa quantos ficaram.
            if (Number(lista[i].estoque_atual) > 0) { resumo.mantidos++; return; }
            lista.splice(i, 1);
            resumo.removidos++;
        });

        (mudancas.atualizados || []).forEach(a => {
            const alvo = listaDe(a.tipo).find(r => r.id === a.id);
            if (!alvo) { resumo.sumidos++; return; }
            CAMPOS_DO_IMPORTADOR.forEach(campo => {
                if (Object.prototype.hasOwnProperty.call(a.antes || {}, campo)) alvo[campo] = a.antes[campo];
                else delete alvo[campo];
            });
            resumo.revertidos++;
        });

        return { catalogo, materiais, resumo };
    }

    // Decide pelo codigo atual do item, nao pelo grupo em que ele caiu na tela.
    // E o que faz "substituir o existente" e "editei o codigo, agora e outro
    // produto" funcionarem sem reclassificar a conferencia inteira.
    function resolverAcao(item, catalogo, materiais) {
        const { porCodigo } = indexarExistentes(catalogo, materiais);
        const codigoNormalizado = normalizarCodigo(item.codigo).codigo;
        const achado = porCodigo.get(codigoNormalizado);
        if (!achado) return { acao: 'criar', existente: null, motivo: null };
        // Mesmo codigo sob o OUTRO tipo: conflito, nunca atualizacao. Atualizar
        // procuraria o registro na lista errada e nao acharia nada.
        if (achado.tipo !== item.tipo) {
            return {
                acao: 'conflito', existente: achado.registro,
                motivo: 'O código ' + codigoNormalizado + ' já pertence a "' + achado.registro.nome + '", cadastrado como '
                    + (achado.tipo === 'tecido' ? 'tecido' : 'material') + '. Edite o código.'
            };
        }
        return { acao: 'atualizar', existente: achado.registro, motivo: null };
    }

    // Guarda da regra "nao pode haver codigo duplicado no sistema".
    // Devolve cada pendencia com o `codigo` e/ou `nome` que identificam a linha
    // culpada, para a interface poder rolar ate ela. Um dos dois pode vir null
    // quando o erro nao aponta para uma unica linha por aquele campo (ex.: um
    // nome repetido em varios codigos differentes nao tem UM codigo culpado).
    function validarDecisoesDetalhado(decisoes, catalogo, materiais) {
        const { porNome } = indexarExistentes(catalogo, materiais);
        const erros = [];
        const errosDeNomeNoBanco = [];
        const codigosDoLote = new Map(); // codigo normalizado -> { count, nomes[] }
        const nomesDoLote = new Map();   // tipo|nome minusculo -> { nome, codigos: Set }

        (decisoes || []).forEach(d => {
            if (!d.item || d.acao === 'ignorar') return;
            const item = d.item;
            const codigoNormalizado = normalizarCodigo(item.codigo).codigo;
            const nomeNormalizado = normalizarNome(item.nome);

            // Rastreia codigos duplicados no lote (deduplicado depois)
            if (codigosDoLote.has(codigoNormalizado)) {
                const info = codigosDoLote.get(codigoNormalizado);
                info.count++;
                if (!info.nomes.includes(nomeNormalizado)) {
                    info.nomes.push(nomeNormalizado);
                }
            } else {
                codigosDoLote.set(codigoNormalizado, { count: 1, nomes: [nomeNormalizado] });
            }

            // Rastreia nomes repetidos DENTRO do lote, do mesmo jeito que os codigos.
            // So conta como repetido quando o mesmo nome aparece sob codigos
            // DIFERENTES: varias linhas do mesmo codigo ja sao relatadas acima, e
            // relatar de novo pelo nome seria ruido.
            const chaveNome = item.tipo + '|' + nomeNormalizado.toLowerCase();
            if (nomeNormalizado) {
                if (!nomesDoLote.has(chaveNome)) nomesDoLote.set(chaveNome, { nome: nomeNormalizado, codigos: new Set() });
                nomesDoLote.get(chaveNome).codigos.add(codigoNormalizado);
            }

            // Verifica colisao de nome com outro registro (ignorando o item sendo atualizado)
            const dono = porNome.get(chaveNome);
            const ehOProprio = dono && d.existente && dono.registro.id === d.existente.id;
            if (dono && !ehOProprio) {
                errosDeNomeNoBanco.push({
                    mensagem: 'O nome "' + nomeNormalizado + '" já pertence ao código '
                        + (dono.registro.referencia || '(sem código)') + '. Edite o nome.',
                    codigo: codigoNormalizado,
                    nome: nomeNormalizado
                });
            }
        });

        errosDeNomeNoBanco.forEach(e => erros.push(e));

        // Relata cada codigo duplicado UMA VEZ, com contagem
        codigosDoLote.forEach((info, codigo) => {
            if (info.count > 1) {
                erros.push({
                    mensagem: 'O código ' + codigo + ' aparece ' + info.count + ' vezes nesta importação ('
                        + info.nomes.join(', ') + '). Edite um dos códigos.',
                    codigo: codigo,
                    nome: null
                });
            }
        });

        // Relata cada nome repetido no lote UMA VEZ, com os codigos envolvidos
        nomesDoLote.forEach(info => {
            if (info.codigos.size > 1) {
                erros.push({
                    mensagem: 'O nome "' + info.nome + '" aparece em ' + info.codigos.size
                        + ' códigos diferentes nesta importação (' + Array.from(info.codigos).join(', ')
                        + '). Edite um dos nomes.',
                    codigo: null,
                    nome: info.nome
                });
            }
        });

        return erros;
    }

    // Involucro historico: so as mensagens, na mesma ordem. Mantido para nenhum
    // teste existente mudar — quem precisa da linha culpada usa a versao detalhada.
    function validarDecisoes(decisoes, catalogo, materiais) {
        return validarDecisoesDetalhado(decisoes, catalogo, materiais).map(e => e.mensagem);
    }

    function assinaturaDoLayout(colunas) {
        const normalized = (colunas || []).map(c => normalizarNome(c));
        // Remove trailing empty segments — empty columns in the MIDDLE must be preserved
        // as they carry positional information for the mapping
        while (normalized.length > 0 && normalized[normalized.length - 1] === '') {
            normalized.pop();
        }
        return normalized.join('|');
    }

    function montarPerfil(opcoes) {
        const o = opcoes || {};
        return {
            id: o.id || Date.now(),
            nome: normalizarNome(o.nome),
            fornecedor_id: o.fornecedorId === undefined ? null : o.fornecedorId,
            abas: o.abas || {},
            layouts: o.layouts || [],
            cores: o.cores || {},
            markup_padrao: Number(o.markupPadrao) || 0,
            margem_modo: o.margemModo === 'item' ? 'item' : 'total',
            estoque_modo: o.estoqueModo === 'infinito' ? 'infinito' : 'ajustar'
        };
    }

    function perfilDoFornecedor(perfis, fornecedorId) {
        if (!perfis || fornecedorId === null || fornecedorId === undefined) return null;
        const alvo = String(fornecedorId);
        return perfis.find(p => String(p.fornecedor_id) === alvo) || null;
    }

    // Acrescenta "D" ao fim ate o codigo ficar livre. Usado na resolucao em
    // massa de codigos repetidos: a primeira ocorrencia fica com o codigo
    // original e as seguintes ganham sufixo.
    function codigoLivre(base, ocupados) {
        let codigo = normalizarCodigo(base).codigo;
        if (!codigo) codigo = 'SEMCODIGO';
        const usados = ocupados || new Set();
        while (usados.has(codigo)) codigo += 'D';
        return codigo;
    }

    // Irma de `codigoLivre` para o NOME: acrescenta " (2)", " (3)"... ate o nome
    // ficar livre. Sem isto, diferenciar os codigos repetidos deixa tres produtos
    // com o mesmo nome — que passam neste mes e travam a importacao do mes seguinte.
    // A comparacao e feita em minusculas, como em indexarExistentes.
    function nomeLivre(base, ocupados) {
        const original = normalizarNome(base) || 'SEM NOME';
        const usados = ocupados || new Set();
        if (!usados.has(original.toLowerCase())) return original;
        let n = 2;
        let nome = original + ' (' + n + ')';
        while (usados.has(nome.toLowerCase())) {
            n++;
            nome = original + ' (' + n + ')';
        }
        return nome;
    }

    // Agrupa fragmentos de texto do PDF em linhas e colunas.
    // Fragmentos com y similar viram a mesma linha, ordenada por x.
    // Fragmentos horizontalmente adjacentes viram uma so celula.
    // Cada célula é colocada no índice de sua coluna (detectada por clustering de x).
    function agruparLinhasPdf(fragmentos, opcoes) {
        const o = opcoes || {};
        const toleranciaY = o.toleranciaY === undefined ? 3 : o.toleranciaY;
        const toleranciaX = o.toleranciaX === undefined ? 12 : o.toleranciaX;
        const LARGURA_NOMINAL = 5; // fallback quando o fragmento nao traz largura (px por caractere)

        const uteis = (fragmentos || [])
            .map(f => ({ texto: normalizarNome(f.texto), x: Number(f.x), y: Number(f.y), largura: Number(f.largura) }))
            .filter(f => f.texto !== '' && isFinite(f.x) && isFinite(f.y));

        if (uteis.length === 0) return [];

        // se a largura vier ausente ou zerada, aproxima por 5px por caractere para
        // ainda assim clusterizar com sentido (em vez de lançar ou colapsar tudo em 0)
        uteis.forEach(f => {
            if (!isFinite(f.largura) || f.largura <= 0) f.largura = Math.max(LARGURA_NOMINAL, f.texto.length * LARGURA_NOMINAL);
        });

        // agrupa por y (no PDF, y cresce de baixo para cima)
        const grupos = [];
        uteis.slice().sort((a, b) => b.y - a.y).forEach(f => {
            const grupo = grupos.find(g => Math.abs(g.y - f.y) <= toleranciaY);
            if (grupo) grupo.itens.push(f);
            else grupos.push({ y: f.y, itens: [f] });
        });

        // constrói as linhas com células mescladas, guardando o span [inicio, fim]
        // de cada célula (usado a seguir para o agrupamento de colunas por sobreposição)
        const linhasComCelulas = grupos.map(grupo => {
            const ordenados = grupo.itens.slice().sort((a, b) => a.x - b.x);
            const celulas = [];
            let atual = null;
            ordenados.forEach(f => {
                const fim = f.x + f.largura;
                if (atual !== null && (f.x - atual.fim) < toleranciaX) {
                    atual.texto += ' ' + f.texto;
                    atual.fim = Math.max(atual.fim, fim);
                } else {
                    atual = { texto: f.texto, inicio: f.x, fim };
                    celulas.push(atual);
                }
            });
            return celulas;
        });

        function sobreposicao(a, b) {
            return Math.min(a.fim, b.fim) - Math.max(a.inicio, b.inicio);
        }

        // PASSO A: constrói o conjunto de colunas por SOBREPOSIÇÃO DE SPAN (não por
        // posição inicial): um rótulo de cabeçalho centralizado e os valores
        // alinhados à esquerda abaixo dele começam em x diferentes, mas seus spans
        // se cruzam. Processa as linhas com MAIS células primeiro — normalmente o
        // cabeçalho e as linhas de produto "limpas" (uma só linha física) — para que
        // elas estabeleçam as colunas antes de qualquer título de seção ou resto de
        // linha quebrada (poucas células, geralmente uma só, e larga) ser processado.
        // Uma célula que sobrepõe exatamente UMA coluna existente pode fazê-la
        // crescer; uma célula que sobrepõe VÁRIAS colunas é apenas atribuída à que
        // mais se sobrepõe, sem alterar nenhuma delas — isso é o que impede uma
        // descrição comprida (ou um título) de engolir a coluna vizinha.
        const ordemConstrucao = linhasComCelulas.slice().sort((a, b) => b.length - a.length);
        const colunas = []; // { inicio, fim }
        ordemConstrucao.forEach(celulas => {
            celulas.forEach(celula => {
                let melhorIndice = -1;
                let melhorSobreposicao = 0;
                let qtdSobrepostas = 0;
                colunas.forEach((col, i) => {
                    const s = sobreposicao(celula, col);
                    if (s > 0) {
                        qtdSobrepostas++;
                        if (s > melhorSobreposicao) { melhorSobreposicao = s; melhorIndice = i; }
                    }
                });
                if (melhorIndice === -1) {
                    colunas.push({ inicio: celula.inicio, fim: celula.fim });
                } else if (qtdSobrepostas === 1) {
                    colunas[melhorIndice].inicio = Math.min(colunas[melhorIndice].inicio, celula.inicio);
                    colunas[melhorIndice].fim = Math.max(colunas[melhorIndice].fim, celula.fim);
                }
            });
        });
        colunas.sort((a, b) => a.inicio - b.inicio);

        // PASSO B: com as colunas finais definidas, percorre a página na ordem
        // natural (de cima para baixo, esquerda para direita) e encaixa cada célula
        // na coluna com que mais se sobrepõe.
        function acharColuna(celula) {
            let melhorIndice = -1;
            let melhorSobreposicao = 0;
            colunas.forEach((col, i) => {
                const s = sobreposicao(celula, col);
                if (s > melhorSobreposicao) { melhorSobreposicao = s; melhorIndice = i; }
            });
            return melhorIndice;
        }

        return linhasComCelulas.map(celulas => {
            const linha = new Array(colunas.length).fill('');
            celulas.forEach(celula => {
                const idx = acharColuna(celula);
                if (idx >= 0) linha[idx] = linha[idx] ? linha[idx] + ' ' + celula.texto : celula.texto;
            });
            return linha;
        });
    }

    // Expande as linhas de uma aba com colunas de cores em multiplos itens (um por cor).
    // Usado para importacao de tabelas de fornecedor que listam cores como colunas.
    // Exemplo: uma linha com AC1 | Fita | 10.00 | 15.00 | 12.00 (DOURADO, CROMADO, PALHA)
    // vira 3 itens: AC1-DOURADO/Fita(DOURADO), AC1-CROMADO/Fita(CROMADO), AC1-PALHA/Fita(PALHA).
    function expandirPorCor(opcoes) {
        const linhas = opcoes.linhas || [];
        const mapa = opcoes.mapa;
        const colunas = (opcoes.colunas || []).map(c => normalizarNome(c));
        const colunasCor = opcoes.colunasCor || [];
        const tipo = opcoes.tipo;
        const aba = opcoes.aba || '';
        const inicio = (opcoes.cabecalhoIndice >= 0 ? opcoes.cabecalhoIndice : -1) + 1;
        const itens = [];

        for (let i = inicio; i < linhas.length; i++) {
            const linha = linhas[i];
            if (!ehLinhaDeProduto(linha, mapa)) continue;
            const cod = normalizarCodigo(linha[mapa.codigo]);
            const nomeBase = normalizarNome(linha[mapa.nome]);

            colunasCor.forEach(ci => {
                const cor = normalizarNome(colunas[ci]).toUpperCase();
                if (!cor) return;
                const p = normalizarPreco(linha[ci]);
                if (!p.ok) return;
                const avisos = [];
                if (cod.promocional) avisos.push('Código veio marcado como promocional (com *) na tabela');
                itens.push({
                    aba,
                    linha: i,
                    codigo: cod.codigo + '-' + cor.replace(/\s+/g, ''),
                    nome: nomeBase + ' (' + cor + ')',
                    largura: null,
                    preco_custo: p.valor,
                    unidade: tipo === 'tecido' ? 'm' : 'un',
                    tipo,
                    promocional: cod.promocional,
                    avisos,
                    problema: null
                });
            });
        }
        return itens;
    }

    // Le texto colado direto da planilha (Ctrl+C / Ctrl+V) e devolve o MESMO
    // formato que a leitura de arquivo: { ordem: ['Dados colados'], abas: {...} }.
    // Dados colados normalmente NAO tem linha de titulo — o resto do fluxo
    // (deteccao de cabecalho, mapeamento) trata isso na camada de UI.
    function lerColados(texto) {
        if (texto === null || texto === undefined || !String(texto).trim()) {
            return { ordem: [], abas: {} };
        }

        // Quebra por linha aceitando \r\n e \n.
        const brutas = String(texto).split(/\r\n|\n/);

        // Linhas totalmente vazias no FIM sao descartadas; no meio, preservadas
        // (podem ser separador de secao — o resto do fluxo ja sabe ignorar).
        while (brutas.length > 0 && brutas[brutas.length - 1].trim() === '') {
            brutas.pop();
        }
        if (brutas.length === 0) return { ordem: [], abas: {} };

        // Separador: tabulacao, a menos que a MAIORIA das linhas com conteudo
        // nao tenha nenhuma — nesse caso cai para dois ou mais espacos.
        const naoVazias = brutas.filter(l => l.trim() !== '');
        const comTab = naoVazias.filter(l => l.includes('\t')).length;
        const usarTab = naoVazias.length === 0 ? true : comTab > naoVazias.length / 2;

        const linhas = brutas.map(l => {
            if (l.trim() === '') return [];
            return usarTab ? l.split('\t') : l.split(/ {2,}/).map(c => c.trim());
        });

        // Preenche todas as linhas ate a largura da linha mais larga, para a
        // grade ficar retangular — inclusive preservando colunas vazias no meio,
        // que ja vieram assim do split acima.
        let largura = 0;
        linhas.forEach(l => { if (l.length > largura) largura = l.length; });
        const retangular = linhas.map(l => {
            const copia = l.slice();
            while (copia.length < largura) copia.push('');
            return copia;
        });

        return { ordem: ['Dados colados'], abas: { 'Dados colados': retangular } };
    }

    // ═══════════════════════════════════════════════════════════════════
    // KITS PRONTOS
    //
    // Um kit pronto vem de uma tabela de fornecedor e, ao contrário do kit
    // de montagem que o usuário compõe a partir de materiais, é um produto
    // em si: tem código, nome e preço próprios e nenhum componente. Por
    // isso ele entra no pedido como UMA linha, e não explodido em itens.
    // ═══════════════════════════════════════════════════════════════════

    const CAMPOS_DO_KIT = ['referencia', 'nome', 'descricao', 'medida', 'preco_custo', 'preco', 'estoque_infinito', 'fornecedor_id', 'fornecedor_nome'];

    // Rótulos reconhecidos por papel, para sugerir o mapeamento das colunas.
    const _ROTULOS_KIT = {
        codigo:    [/^c[oó]d/i, /^ref/i, /^sku$/i, /^item$/i],
        nome:      [/^nome/i, /^descri[cç][aã]o$/i, /^produto/i, /^kit$/i, /^modelo/i],
        preco:     [/^pre[cç]o/i, /^valor/i, /^r\$/i, /^custo/i, /^tabela/i],
        medida:    [/^medida/i, /^tamanho/i, /^faixa/i, /^dimens/i, /^larg/i, /^comprim/i, /^metragem/i],
        descricao: [/^observa/i, /^detalhe/i, /^coment/i, /^especific/i, /^info/i]
    };

    // Sugere qual coluna é qual. "Descrição" sozinha vale como nome; só vira
    // descrição quando já existe outra coluna melhor para o nome.
    function sugerirMapeamentoKit(colunas) {
        const rotulos = _rotulosDaLinha(colunas);
        const mapa = { codigo: -1, nome: -1, preco: -1, medida: -1, descricao: -1 };
        const tomadas = new Set();

        ['codigo', 'nome', 'preco', 'medida', 'descricao'].forEach(papel => {
            for (let i = 0; i < rotulos.length; i++) {
                if (tomadas.has(i) || !rotulos[i]) continue;
                if (_ROTULOS_KIT[papel].some(re => re.test(rotulos[i]))) {
                    mapa[papel] = i;
                    tomadas.add(i);
                    break;
                }
            }
        });
        return mapa;
    }

    // Lê as linhas segundo o mapeamento. Cada item sai com `problema` quando
    // falta um dos três campos obrigatórios, para a conferência mostrar o
    // motivo em vez de a linha sumir em silêncio.
    function montarItensKit(opcoes) {
        const linhas = opcoes.linhas || [];
        const mapa = opcoes.mapa || {};
        const inicio = Number(opcoes.inicio) || 0;
        const itens = [];

        const celula = (linha, indice) => (indice >= 0 ? linha[indice] : undefined);

        for (let i = inicio; i < linhas.length; i++) {
            const linha = linhas[i];
            if (!linha || !linha.length) continue;
            if (linha.every(c => c === undefined || c === null || String(c).trim() === '')) continue;

            const { codigo } = normalizarCodigo(celula(linha, mapa.codigo));
            const nome = normalizarNome(celula(linha, mapa.nome));
            const p = normalizarPreco(celula(linha, mapa.preco));

            const faltas = [];
            if (!codigo) faltas.push('código');
            if (!nome) faltas.push('nome');
            if (!p.ok) faltas.push('preço' + (p.motivo ? ' (' + p.motivo + ')' : ''));

            // Linha sem NENHUM dos três é separador ou sobra da planilha, não erro.
            if (faltas.length === 3) continue;

            itens.push({
                linha: i,
                codigo,
                nome,
                descricao: normalizarNome(celula(linha, mapa.descricao)),
                medida: String(celula(linha, mapa.medida) === undefined ? '' : celula(linha, mapa.medida)).trim(),
                preco_custo: p.ok ? p.valor : null,
                problema: faltas.length ? 'Falta ' + faltas.join(', ') : null
            });
        }
        return itens;
    }

    // Índice dos códigos já ocupados no sistema inteiro: kits, materiais,
    // tecidos e (quando informadas) persianas. Código é único em todo o sistema, não só dentro dos kits.
    function indexarCodigosOcupados(kits, catalogo, materiais, persianas) {
        const porCodigo = new Map();
        const registrar = (lista, tipo) => (lista || []).forEach(r => {
            const cod = normalizarCodigo(r.referencia).codigo;
            if (cod) porCodigo.set(cod, { registro: r, tipo });
        });
        registrar(kits, 'kit');
        registrar(catalogo, 'tecido');
        registrar(materiais, 'material');
        registrar(persianas, 'persiana');
        return porCodigo;
    }

    // Separa o que será criado, atualizado e o que não pode entrar.
    // `atualizar` só vale para um kit pronto do mesmo código: código que
    // pertence a um tecido, a um material ou a um kit de montagem é conflito.
    function classificarKits(opcoes) {
        const itens = opcoes.itens || [];
        const kits = opcoes.kits || [];
        const porCodigo = indexarCodigosOcupados(kits, opcoes.catalogo, opcoes.materiais, opcoes.persianas);
        const r = { novos: [], atualizados: [], conflitos: [], problemas: [] };
        const vistosNoLote = new Map();

        itens.forEach(item => {
            if (item.problema) { r.problemas.push({ item, motivo: item.problema }); return; }

            if (vistosNoLote.has(item.codigo)) {
                r.conflitos.push({ item, motivo: 'O código ' + item.codigo + ' aparece mais de uma vez nesta tabela' });
                return;
            }
            vistosNoLote.set(item.codigo, true);

            const dono = porCodigo.get(item.codigo);
            if (!dono) { r.novos.push({ item, existente: null }); return; }

            if (dono.tipo === 'kit' && dono.registro.tipo === 'pronto') {
                r.atualizados.push({ item, existente: dono.registro });
                return;
            }
            const deQuem = dono.tipo === 'tecido' ? 'um tecido'
                : dono.tipo === 'material' ? 'um material'
                : dono.tipo === 'persiana' ? 'uma persiana'
                : 'um kit de montagem';
            r.conflitos.push({ item, motivo: 'O código ' + item.codigo + ' já é de ' + deQuem + ' ("' + (dono.registro.nome || '') + '")' });
        });

        return r;
    }

    function _fotografarKit(registro) {
        const antes = {};
        CAMPOS_DO_KIT.forEach(campo => {
            if (Object.prototype.hasOwnProperty.call(registro, campo)) antes[campo] = registro[campo];
        });
        return antes;
    }

    // Grava os kits decididos. Devolve uma cópia da lista — quem chama é que
    // troca a lista viva, como já acontece em aplicarImportacao.
    function aplicarImportacaoKits(opcoes) {
        const kits = (opcoes.kits || []).map(k => Object.assign({}, k));
        const fornecedor = opcoes.fornecedor || null;
        const estoqueInfinito = !!opcoes.estoqueInfinito;
        const resumo = { criados: 0, atualizados: 0, ignorados: 0 };
        const mudancas = { criados: [], atualizados: [] };

        let maiorId = -1;
        kits.forEach(k => { if (k.id > maiorId) maiorId = k.id; });
        let proximoId = Math.max(Number(opcoes.agora) || Date.now(), maiorId + 1);

        (opcoes.decisoes || []).forEach(decisao => {
            const item = decisao.item;
            if (!item || decisao.acao === 'ignorar') { resumo.ignorados++; return; }
            if (decisao.acao !== 'criar' && decisao.acao !== 'atualizar') { resumo.ignorados++; return; }

            const precoCusto = Number(item.preco_custo) || 0;
            const preco = aplicarMarkup(precoCusto, decisao.markup);

            if (decisao.acao === 'atualizar') {
                const alvo = decisao.existente ? kits.find(k => k.id === decisao.existente.id) : null;
                if (!alvo) { resumo.ignorados++; return; }
                mudancas.atualizados.push({ id: alvo.id, antes: _fotografarKit(alvo) });
                alvo.referencia = item.codigo;
                alvo.nome = item.nome;
                alvo.preco_custo = precoCusto;
                alvo.preco = preco;
                // Campo opcional em branco não apaga o que já estava lá.
                if (item.medida) alvo.medida = item.medida;
                if (item.descricao) alvo.descricao = item.descricao;
                alvo.estoque_infinito = estoqueInfinito;
                if (fornecedor) { alvo.fornecedor_id = fornecedor.id; alvo.fornecedor_nome = fornecedor.nome; }
                resumo.atualizados++;
                return;
            }

            const novo = {
                id: proximoId++,
                tipo: 'pronto',
                referencia: item.codigo,
                nome: item.nome,
                descricao: item.descricao || '',
                medida: item.medida || '',
                preco_custo: precoCusto,
                preco,
                estoque_atual: 0,
                estoque_infinito: estoqueInfinito,
                fornecedor_id: fornecedor ? fornecedor.id : null,
                fornecedor_nome: fornecedor ? fornecedor.nome : '',
                // Kit pronto não tem componentes; a lista vazia existe para o
                // código que lê k.itens continuar funcionando sem checagem.
                itens: []
            };
            kits.push(novo);
            mudancas.criados.push({ id: novo.id });
            resumo.criados++;
        });

        return { kits, resumo, mudancas };
    }

    function desfazerImportacaoKits(opcoes) {
        const kits = (opcoes.kits || []).map(k => Object.assign({}, k));
        const mudancas = opcoes.mudancas || { criados: [], atualizados: [] };
        const resumo = { removidos: 0, revertidos: 0, sumidos: 0, mantidos: 0 };

        (mudancas.criados || []).forEach(c => {
            const i = kits.findIndex(k => k.id === c.id);
            if (i === -1) { resumo.sumidos++; return; }
            // Kit que já movimentou estoque fica: apagá-lo deixaria saldo órfão.
            if (Number(kits[i].estoque_atual) > 0) { resumo.mantidos++; return; }
            kits.splice(i, 1);
            resumo.removidos++;
        });

        (mudancas.atualizados || []).forEach(a => {
            const alvo = kits.find(k => k.id === a.id);
            if (!alvo) { resumo.sumidos++; return; }
            CAMPOS_DO_KIT.forEach(campo => {
                if (Object.prototype.hasOwnProperty.call(a.antes || {}, campo)) alvo[campo] = a.antes[campo];
                else delete alvo[campo];
            });
            resumo.revertidos++;
        });

        return { kits, resumo };
    }

    // ═══════════════════════════════════════════════════════════════════
    // PERSIANAS (vendidas por m²)
    //
    // Mesma ideia dos kits prontos: uma categoria à parte, com lista e campos
    // próprios (db.persianas), que não passa pelo caminho de tecido/material.
    // A unidade é sempre m²; a margem e o modo de estoque são os da importação.
    // ═══════════════════════════════════════════════════════════════════

    const UNIDADE_PERSIANA = 'm²';

    const CAMPOS_DA_PERSIANA = ['referencia', 'modelo', 'cor', 'nome', 'unidade', 'preco_custo', 'preco',
        'area_minima', 'largura_max', 'altura_max', 'estoque_infinito', 'fornecedor_id', 'fornecedor_nome'];

    // Rótulos reconhecidos por papel. A ordem em que os papéis são varridos
    // (abaixo) importa: os mais específicos primeiro, para "Mín. cobrança" não
    // ser tomado por preço e "Descrição" só virar nome se sobrar.
    const _ROTULOS_PERS = {
        codigo:      [/^c[oó]d/i, /^ref/i, /^sku$/i, /^item$/i],
        modelo:      [/^modelo/i, /^tipo/i, /^linha/i],
        cor:         [/^cor(es)?\b/i, /^colora[cç]/i],
        unidade:     [/^unid/i, /^un\.?$/i],
        area_minima: [/^[aá]rea\s*m[ií]n/i, /m[ií]n.*cobran/i, /cobran.*m[ií]n/i, /^m[ií]n/i],
        largura_max: [/larg.*(m[aá]x|limit|fabric)|(m[aá]x|limit|fabric).*larg/i],
        altura_max:  [/alt.*(m[aá]x|limit|fabric)|(m[aá]x|limit|fabric).*alt/i],
        nome:        [/^nome/i, /^descri[cç][aã]o$/i, /^produto/i, /^persiana$/i, /^artigo/i],
        preco:       [/^custo/i, /^pre[cç]o/i, /^valor/i, /^r\$/i, /^tabela/i]
    };
    const _PAPEIS_PERS = ['codigo', 'modelo', 'cor', 'unidade', 'area_minima', 'largura_max', 'altura_max', 'nome', 'preco'];

    function sugerirMapeamentoPersiana(colunas) {
        const rotulos = _rotulosDaLinha(colunas);
        const mapa = {};
        _PAPEIS_PERS.forEach(p => { mapa[p] = -1; });
        const tomadas = new Set();
        _PAPEIS_PERS.forEach(papel => {
            for (let i = 0; i < rotulos.length; i++) {
                if (tomadas.has(i) || !rotulos[i]) continue;
                if (_ROTULOS_PERS[papel].some(re => re.test(rotulos[i]))) {
                    mapa[papel] = i;
                    tomadas.add(i);
                    break;
                }
            }
        });
        return mapa;
    }

    // Unidade da persiana: vazia vale m²; m²/m2/metro quadrado valem m²; o resto
    // é recusado (persiana não é vendida por metro linear nem por peça).
    function _lerUnidadePersiana(bruto) {
        const texto = normalizarNome(bruto);
        if (!texto) return { ok: true, texto: '' };
        const u = texto.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
        if (['m²', 'm2', 'm^2', 'm 2', 'metro quadrado', 'metros quadrados', 'metro²', 'metros²'].includes(u)) return { ok: true, texto };
        return { ok: false, texto };
    }

    // Limite opcional (área mínima, largura/altura máximas): vazio ou zero =
    // não configurado; texto ilegível ou negativo é problema, não é apagado.
    // Largura/altura máximas (`dimensao`): se o cabeçalho diz "cm" divide por 100,
    // "mm" por 1000; sem unidade, acima de 20 m é suspeito (provavelmente cm).
    function _lerLimitePersiana(bruto, rotulo, cabecalho, dimensao) {
        if (bruto === null || bruto === undefined) return { valor: null, erro: null };
        let n;
        let divisor = 1;
        let comUnidade = false;
        if (dimensao) {
            const un = /(^|[^a-zà-ú])(mm|cm)([^a-zà-ú]|$)/i.exec(String(bruto)) || /(^|[^a-zà-ú])(mm|cm)([^a-zà-ú]|$)/i.exec(String(cabecalho || ''));
            if (un) { divisor = un[2].toLowerCase() === 'mm' ? 1000 : 100; comUnidade = true; }
        }
        if (typeof bruto === 'number') n = bruto;
        else {
            const texto = String(bruto).trim();
            if (!texto) return { valor: null, erro: null };
            const limpo = texto.replace(/\b(mm|cm)\b/gi, '').replace(/m\s*[²2]|metros?|mts?|m\b/gi, '').replace(/\s/g, '')
                .replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
            n = limpo === '' ? NaN : Number(limpo);
            if (!isFinite(n)) return { valor: null, erro: rotulo + ' "' + texto + '" não é um número' };
        }
        if (!isFinite(n) || n < 0) return { valor: null, erro: rotulo + ' não pode ser negativa' };
        if (n === 0) return { valor: null, erro: null };
        n = n / divisor;
        if (dimensao && !comUnidade && n > 20) return { valor: null, erro: 'Limite de fabricação acima de 20 m — confira se está em cm' };
        return { valor: Math.round(n * 1000) / 1000, erro: null };
    }

    // Lê as linhas segundo o mapeamento. Cada item sai com `problema` quando algo
    // impede a gravação, para a conferência mostrar o motivo.
    // Nome, codigo e modelo de persiana entram em MAIUSCULAS (como no cadastro).
    // Regra unica de nome + cor: a do PersianasCore (carregado antes do importador nas telas).
    function _juntarCorAoNome(nome, cor) {
        const PC = typeof PersianasCore !== 'undefined' ? PersianasCore : (typeof require === 'function' ? require('./persianas-core.js') : null);
        return PC.juntarCorAoNome(nome, cor);
    }

    // Palavras do nome sem acento, caixa e espacos repetidos (para comparar nomes).
    function _palavrasNome(v) {
        return normalizarNome(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    }

    function _maiusc(v) { return String(v === null || v === undefined ? '' : v).trim().toLocaleUpperCase('pt-BR'); }

    function montarItensPersiana(opcoes) {
        const linhas = opcoes.linhas || [];
        const mapa = opcoes.mapa || {};
        const inicio = Number(opcoes.inicio) || 0;
        const itens = [];
        const celula = (linha, indice) => (indice >= 0 ? linha[indice] : undefined);
        // Cabeçalho da coluna (para ler "cm"/"mm" dos limites): a linha antes do início.
        const cabecalho = opcoes.colunas || (inicio > 0 ? linhas[inicio - 1] : null) || [];
        const rotuloDe = indice => (indice >= 0 ? normalizarNome(cabecalho[indice]) : '');

        for (let i = inicio; i < linhas.length; i++) {
            const linha = linhas[i];
            if (!linha || !linha.length) continue;
            if (linha.every(c => c === undefined || c === null || String(c).trim() === '')) continue;

            const { codigo } = normalizarCodigo(celula(linha, mapa.codigo));
            const modelo = normalizarNome(celula(linha, mapa.modelo));
            const cor = normalizarNome(celula(linha, mapa.cor));
            // A cor vai para o fim do nome (mesma regra da migracao); o campo cor fica vazio.
            const nomeBruto = normalizarNome(celula(linha, mapa.nome));
            const nome = nomeBruto ? _juntarCorAoNome(nomeBruto, cor) : nomeBruto;
            const p = normalizarPreco(celula(linha, mapa.preco));
            const custoOk = p.ok && p.valor > 0;

            const faltas = [];
            if (!codigo) faltas.push('código');
            if (!modelo) faltas.push('modelo');
            if (!nome) faltas.push('nome');
            if (!custoOk) faltas.push('custo por m²' + (p.ok ? ' (deve ser maior que zero)' : (p.motivo ? ' (' + p.motivo + ')' : '')));

            // Linha sem NENHUM dos quatro é separador ou sobra da planilha.
            if (faltas.length === 4 && !celula(linha, mapa.codigo) && !celula(linha, mapa.nome)) continue;

            // `fixos`: problemas que não se corrigem na conferência (unidade e
            // limites vêm da planilha); a tela os soma ao recalcular o que falta.
            const fixos = [];

            const un = _lerUnidadePersiana(celula(linha, mapa.unidade));
            if (!un.ok) fixos.push('Persiana é cobrada por m² (unidade "' + un.texto + '" não aceita)');

            const amin = _lerLimitePersiana(celula(linha, mapa.area_minima), 'Área mínima');
            const lmax = _lerLimitePersiana(celula(linha, mapa.largura_max), 'Largura máxima', rotuloDe(mapa.largura_max), true);
            const hmax = _lerLimitePersiana(celula(linha, mapa.altura_max), 'Altura máxima', rotuloDe(mapa.altura_max), true);
            [amin, lmax, hmax].forEach(l => { if (l.erro) fixos.push(l.erro); });
            const problemas = (faltas.length ? ['Falta ' + faltas.join(', ')] : []).concat(fixos);

            itens.push({
                linha: i,
                codigo,
                modelo,
                cor: '',
                tinha_cor: !!cor,
                nome,
                unidade: UNIDADE_PERSIANA,
                preco_custo: custoOk ? p.valor : null,
                area_minima: amin.valor,
                largura_max: lmax.valor,
                altura_max: hmax.valor,
                fixos,
                problema: problemas.length ? problemas.join('; ') : null
            });
        }
        return itens;
    }

    // A cor ja esta dentro do nome (item.nome = nome + cor); a chave e nome + modelo.
    function _chaveNomeModelo(nome, modelo) {
        return normalizarNome(nome).toLowerCase() + '|' + normalizarNome(modelo).toLowerCase();
    }

    // Separa o que será criado, atualizado e o que não pode entrar. Código é
    // único no sistema inteiro (as quatro categorias); `atualizar` só vale para
    // persiana do mesmo código (e do mesmo fornecedor, quando ela tem um).
    // Nome + modelo iguais aos de outra persiana sem cor também é conflito: o
    // cadastro manual recusa a mesma combinação.
    function classificarPersianas(opcoes) {
        const itens = opcoes.itens || [];
        const persianas = opcoes.persianas || [];
        const porCodigo = indexarCodigosOcupados(opcoes.kits, opcoes.catalogo, opcoes.materiais, persianas);
        const fornecedorId = opcoes.fornecedorId;
        const idTexto = v => (v === null || v === undefined ? '' : String(v));
        const r = { novos: [], atualizados: [], conflitos: [], problemas: [] };
        const codigosDoLote = new Set();
        const nomesDoLote = new Set();

        const outraComMesmoNome = (item, idProprio) => persianas.find(x =>
            x.id !== idProprio
            && _chaveNomeModelo(x.nome, x.modelo) === _chaveNomeModelo(item.nome, item.modelo));

        itens.forEach(item => {
            if (item.problema) { r.problemas.push({ item, existente: null, motivo: item.problema }); return; }

            if (codigosDoLote.has(item.codigo)) {
                r.conflitos.push({ item, existente: null, motivo: 'O código ' + item.codigo + ' aparece mais de uma vez nesta tabela' });
                return;
            }
            codigosDoLote.add(item.codigo);

            const chaveNome = _chaveNomeModelo(item.nome, item.modelo);
            if (nomesDoLote.has(chaveNome)) {
                r.conflitos.push({ item, existente: null, motivo: 'O nome "' + item.nome + '" do modelo ' + item.modelo + ' aparece mais de uma vez nesta tabela' });
                return;
            }
            nomesDoLote.add(chaveNome);

            const dono = porCodigo.get(item.codigo);
            if (!dono) {
                const igual = outraComMesmoNome(item, null);
                if (igual) {
                    r.conflitos.push({ item, existente: igual, motivo: 'O nome "' + item.nome + '" do modelo ' + item.modelo + ' já é usado pelo código ' + (igual.referencia || '(sem código)') });
                    return;
                }
                r.novos.push({ item, existente: null, motivo: null });
                return;
            }

            if (dono.tipo === 'persiana') {
                const existente = dono.registro;
                if (fornecedorId !== undefined && existente.fornecedor_id !== null && existente.fornecedor_id !== undefined
                    && idTexto(existente.fornecedor_id) !== idTexto(fornecedorId)) {
                    r.conflitos.push({ item, existente, motivo: 'O código ' + item.codigo + ' já pertence a "' + existente.nome + '" de outro fornecedor' });
                    return;
                }
                const igual = outraComMesmoNome(item, existente.id);
                if (igual) {
                    r.conflitos.push({ item, existente: igual, motivo: 'O nome "' + item.nome + '" do modelo ' + item.modelo + ' já é usado pelo código ' + (igual.referencia || '(sem código)') });
                    return;
                }
                r.atualizados.push({ item, existente, motivo: null });
                return;
            }
            const deQuem = dono.tipo === 'tecido' ? 'um tecido'
                : dono.tipo === 'material' ? 'um material'
                : 'um kit';
            r.conflitos.push({ item, existente: dono.registro, motivo: 'O código ' + item.codigo + ' já é de ' + deQuem + ' ("' + (dono.registro.nome || '') + '")' });
        });

        return r;
    }

    function _fotografarPersiana(registro) {
        const antes = {};
        CAMPOS_DA_PERSIANA.forEach(campo => {
            if (Object.prototype.hasOwnProperty.call(registro, campo)) antes[campo] = registro[campo];
        });
        return antes;
    }

    // Grava as persianas decididas. Devolve uma cópia da lista — quem chama é
    // que troca a lista viva. Saldo, mínimo, foto, cor e coleção nunca são tocados
    // numa atualização.
    function aplicarImportacaoPersianas(opcoes) {
        const persianas = (opcoes.persianas || []).map(p => Object.assign({}, p));
        const fornecedor = opcoes.fornecedor || null;
        const estoqueInfinito = !!opcoes.estoqueInfinito;
        const resumo = { criados: 0, atualizados: 0, ignorados: 0 };
        const mudancas = { criados: [], atualizados: [] };

        let maiorId = -1;
        persianas.forEach(p => { if (p.id > maiorId) maiorId = p.id; });
        let proximoId = Math.max(Number(opcoes.agora) || Date.now(), maiorId + 1);

        (opcoes.decisoes || []).forEach(decisao => {
            const item = decisao.item;
            if (!item || decisao.acao === 'ignorar') { resumo.ignorados++; return; }
            if (decisao.acao !== 'criar' && decisao.acao !== 'atualizar') { resumo.ignorados++; return; }

            const precoCusto = Number(item.preco_custo) || 0;
            const preco = aplicarMarkup(precoCusto, decisao.markup);
            const codigo = normalizarCodigo(item.codigo).codigo;

            if (decisao.acao === 'atualizar') {
                const alvo = decisao.existente ? persianas.find(p => p.id === decisao.existente.id) : null;
                if (!alvo) { resumo.ignorados++; return; }
                mudancas.atualizados.push({ id: alvo.id, antes: _fotografarPersiana(alvo) });
                alvo.referencia = _maiusc(codigo);
                alvo.modelo = _maiusc(item.modelo);
                alvo.cor = '';
                // Sem cor na planilha: se o nome gravado e o da planilha + mais palavras (a cor ja
                // migrada para o nome), mantem o nome gravado em vez de apagar a cor.
                const semCor = !item.tinha_cor;
                const gravado = _palavrasNome(alvo.nome), daPlanilha = _palavrasNome(item.nome);
                if (!(semCor && daPlanilha && gravado.startsWith(daPlanilha + ' '))) alvo.nome = _maiusc(item.nome);
                alvo.unidade = UNIDADE_PERSIANA;
                alvo.preco_custo = precoCusto;
                alvo.preco = preco;
                // Limite em branco na tabela não apaga o que já estava configurado.
                if (item.area_minima !== null && item.area_minima !== undefined) alvo.area_minima = item.area_minima;
                if (item.largura_max !== null && item.largura_max !== undefined) alvo.largura_max = item.largura_max;
                if (item.altura_max !== null && item.altura_max !== undefined) alvo.altura_max = item.altura_max;
                alvo.estoque_infinito = estoqueInfinito;
                if (fornecedor) { alvo.fornecedor_id = fornecedor.id; alvo.fornecedor_nome = fornecedor.nome; }
                resumo.atualizados++;
                return;
            }

            const novo = {
                id: proximoId++,
                referencia: _maiusc(codigo),
                modelo: _maiusc(item.modelo),
                nome: _maiusc(item.nome),
                colecao: '',
                cor: '',
                unidade: UNIDADE_PERSIANA,
                preco_custo: precoCusto,
                preco,
                area_minima: item.area_minima === undefined ? null : item.area_minima,
                largura_max: item.largura_max === undefined ? null : item.largura_max,
                altura_max: item.altura_max === undefined ? null : item.altura_max,
                fornecedor_id: fornecedor ? fornecedor.id : null,
                fornecedor_nome: fornecedor ? fornecedor.nome : '',
                imagem: '',
                estoque_atual: 0,
                min_estoque: 0,
                estoque_infinito: estoqueInfinito
            };
            persianas.push(novo);
            mudancas.criados.push({ id: novo.id });
            resumo.criados++;
        });

        return { persianas, resumo, mudancas };
    }

    function desfazerImportacaoPersianas(opcoes) {
        const persianas = (opcoes.persianas || []).map(p => Object.assign({}, p));
        const mudancas = opcoes.mudancas || { criados: [], atualizados: [] };
        const resumo = { removidos: 0, revertidos: 0, sumidos: 0, mantidos: 0 };

        (mudancas.criados || []).forEach(c => {
            const i = persianas.findIndex(p => p.id === c.id);
            if (i === -1) { resumo.sumidos++; return; }
            // Persiana que já recebeu saldo fica: apagá-la deixaria saldo órfão.
            if (Number(persianas[i].estoque_atual) > 0) { resumo.mantidos++; return; }
            persianas.splice(i, 1);
            resumo.removidos++;
        });

        (mudancas.atualizados || []).forEach(a => {
            const alvo = persianas.find(p => p.id === a.id);
            if (!alvo) { resumo.sumidos++; return; }
            CAMPOS_DA_PERSIANA.forEach(campo => {
                if (Object.prototype.hasOwnProperty.call(a.antes || {}, campo)) alvo[campo] = a.antes[campo];
                else delete alvo[campo];
            });
            resumo.revertidos++;
        });

        return { persianas, resumo };
    }

    const api = { normalizarNome, normalizarCodigo, normalizarPreco, normalizarLargura, motivoLarguraIlegivel, detectarCabecalho, ehLinhaDeProduto, sugerirMapeamento, sugerirTipoAba, montarItens, markupDeExistente, aplicarMarkup, indexarExistentes, classificar, aplicarImportacao, desfazerImportacao, resolverAcao, validarDecisoes, validarDecisoesDetalhado, assinaturaDoLayout, montarPerfil, perfilDoFornecedor, codigoLivre, nomeLivre, agruparLinhasPdf, expandirPorCor, lerColados, CAMPOS_DO_IMPORTADOR,
        sugerirMapeamentoKit, montarItensKit, indexarCodigosOcupados, classificarKits, aplicarImportacaoKits, desfazerImportacaoKits, CAMPOS_DO_KIT,
        sugerirMapeamentoPersiana, montarItensPersiana, classificarPersianas, aplicarImportacaoPersianas, desfazerImportacaoPersianas, CAMPOS_DA_PERSIANA, UNIDADE_PERSIANA };

    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.ImportadorCore = api;

})(typeof window !== 'undefined' ? window : null);
