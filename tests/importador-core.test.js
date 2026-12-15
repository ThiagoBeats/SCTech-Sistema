'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/importador-core.js');

test('normalizarCodigo remove o asterisco e marca promocional', () => {
    assert.deepStrictEqual(C.normalizarCodigo('*AC123'), { codigo: 'AC123', promocional: true });
    assert.deepStrictEqual(C.normalizarCodigo('AC123'), { codigo: 'AC123', promocional: false });
    assert.deepStrictEqual(C.normalizarCodigo('  ac 123 '), { codigo: 'AC123', promocional: false });
    assert.deepStrictEqual(C.normalizarCodigo(''), { codigo: '', promocional: false });
    assert.deepStrictEqual(C.normalizarCodigo(null), { codigo: '', promocional: false });
});

test('normalizarPreco aceita virgula, ponto e numero', () => {
    assert.deepStrictEqual(C.normalizarPreco('78,90'), { valor: 78.9, ok: true, motivo: null });
    assert.deepStrictEqual(C.normalizarPreco('78.90'), { valor: 78.9, ok: true, motivo: null });
    assert.deepStrictEqual(C.normalizarPreco('R$ 78,90'), { valor: 78.9, ok: true, motivo: null });
    assert.deepStrictEqual(C.normalizarPreco(78.900000000000006), { valor: 78.9, ok: true, motivo: null });
});

test('normalizarPreco recusa traco, vazio e texto', () => {
    for (const bruto of ['--', '', '   ', null, undefined, 'sob consulta']) {
        const r = C.normalizarPreco(bruto);
        assert.strictEqual(r.ok, false, `deveria recusar ${JSON.stringify(bruto)}`);
        assert.strictEqual(r.valor, null);
        assert.ok(r.motivo && r.motivo.length > 0);
    }
});

test('normalizarLargura avisa quando passa de 10', () => {
    assert.deepStrictEqual(C.normalizarLargura('2,80'), { valor: 2.8, aviso: null });
    assert.deepStrictEqual(C.normalizarLargura(3), { valor: 3, aviso: null });
    const cm = C.normalizarLargura('280');
    assert.strictEqual(cm.valor, 280);
    assert.match(cm.aviso, /cent[ií]metro/i);
    assert.deepStrictEqual(C.normalizarLargura(''), { valor: null, aviso: null });
});

test('normalizarNome colapsa espacos', () => {
    assert.strictEqual(C.normalizarNome('  LINHO   BELGA  '), 'LINHO BELGA');
    assert.strictEqual(C.normalizarNome(null), '');
});

test('normalizarLargura com sufixo de unidade (Finding A)', () => {
    // FINDING A: widths with unit suffixes should parse, not silently lose the value
    assert.deepStrictEqual(C.normalizarLargura('2,80m'), { valor: 2.8, aviso: null });
    assert.deepStrictEqual(C.normalizarLargura('2.80 m'), { valor: 2.8, aviso: null });
    const cm = C.normalizarLargura('280cm');
    assert.strictEqual(cm.valor, 280);
    assert.match(cm.aviso, /cent[ií]metro/i);
    // Currency symbol in width cell means column mapping is wrong — reject it
    assert.deepStrictEqual(C.normalizarLargura('R$ 2,80'), { valor: null, aviso: null });
});

test('normalizarPreco e normalizarLargura rejeitam valores negativos (Finding B)', () => {
    // FINDING B: negative prices and widths should be rejected
    const preco1 = C.normalizarPreco('-78,90');
    assert.strictEqual(preco1.ok, false);
    assert.strictEqual(preco1.valor, null);
    assert.ok(preco1.motivo && preco1.motivo.length > 0);

    const preco2 = C.normalizarPreco(-78.9);
    assert.strictEqual(preco2.ok, false);
    assert.strictEqual(preco2.valor, null);
    assert.ok(preco2.motivo && preco2.motivo.length > 0);

    // Zero stays valid for both
    assert.deepStrictEqual(C.normalizarPreco(0), { valor: 0, ok: true, motivo: null });
    assert.deepStrictEqual(C.normalizarPreco('0'), { valor: 0, ok: true, motivo: null });

    // Width: negative values should return null
    assert.deepStrictEqual(C.normalizarLargura(-5), { valor: null, aviso: null });
});

const path = require('node:path');
const { lerXlsx } = require('./xlsx-min.js');
const PLANILHA = path.join(__dirname, '..', 'docs', 'Tabela RC - SETEMBRO - 2024.xlsx');

test('detectarCabecalho acha a linha 2 nas abas de tecido', () => {
    const { abas } = lerXlsx(PLANILHA);
    for (const aba of ['Book 10', 'Book 12', 'Book 13', 'Book 14', 'Book 15', 'Book 16']) {
        const r = C.detectarCabecalho(abas[aba]);
        assert.strictEqual(r.indice, 1, `${aba}: cabecalho deveria estar no indice 1`);
        assert.ok(r.colunas.some(c => /C[OÓ]DIGO/i.test(c)), `${aba}: faltou CODIGO`);
    }
});

test('detectarCabecalho devolve -1 quando nao ha cabecalho', () => {
    const r = C.detectarCabecalho([['', ''], ['algum texto solto'], ['']]);
    assert.strictEqual(r.indice, -1);
    assert.deepStrictEqual(r.colunas, []);
});

test('ehLinhaDeProduto exige codigo e nome', () => {
    const mapa = { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 };
    assert.strictEqual(C.ehLinhaDeProduto(['AC1', 'Linho', '', '2.8', '78,90'], mapa), true);
    assert.strictEqual(C.ehLinhaDeProduto(['AC1', '', '', '', ''], mapa), false);
    assert.strictEqual(C.ehLinhaDeProduto(['', 'Linho', '', '', '78,90'], mapa), false);
    assert.strictEqual(C.ehLinhaDeProduto([], mapa), false);
});

test('a observacao do MODELO WAVE PLUS nao passa por linha de produto', () => {
    const mapa = { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 };
    const obs = ['MODELO WAVE PLUS NAO ACOMPANHA A ENTRETELA'];
    assert.strictEqual(C.ehLinhaDeProduto(obs, mapa), false);
});

test('linha com preco invalido continua sendo linha de produto', () => {
    const mapa = { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 };
    assert.strictEqual(C.ehLinhaDeProduto(['AC1', 'Linho', '', '2.8', '--'], mapa), true);
});

test('SUPPVC-Retangular-Unic cabecalho agora detecta na linha 1 (nao mais 9)', () => {
    const { abas } = lerXlsx(PLANILHA);
    const r = C.detectarCabecalho(abas['SUPPVC-Retangular-Unic']);
    assert.strictEqual(r.indice, 1, 'cabecalho deve estar no indice 1');
});

test('primeira linha de produto apos cabecalho do SUPPVC e SP001', () => {
    const { abas } = lerXlsx(PLANILHA);
    const aba = abas['SUPPVC-Retangular-Unic'];
    const r = C.detectarCabecalho(aba);
    const mapa = { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 };
    // Proxima linha apos cabecalho deve ser SP001
    const proximaLinha = aba[r.indice + 1];
    assert.ok(proximaLinha && proximaLinha[0], 'tem uma proxima linha');
    const { codigo } = C.normalizarCodigo(proximaLinha[0]);
    assert.strictEqual(codigo, 'SP001', 'primeira linha de produto e SP001');
});

test('linha que parece cabecalho (rotulos de COD e DESCRICAO) e rejeitada como produto', () => {
    const mapa = { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 };
    // Uma linha que tem os rotulos de cabecalho como valores
    const linhaRotulos = ['CÓD.', 'DESCRIÇÃO', 'DOURADO', 'CROMADO', 'AÇO ESC.', 'OURO VELHO', 'BRANCO', 'PRETO'];
    assert.strictEqual(C.ehLinhaDeProduto(linhaRotulos, mapa), false, 'linha com rotulos de cabecalho deve ser rejeitada');
});

test('linha com CÓD. e ARTIGO (real da planilha Cor Metal) e rejeitada', () => {
    const mapa = { codigo: 0, nome: 1 };
    // Real: row 59 de "Cor Metal" tem exatamente isso
    assert.strictEqual(C.ehLinhaDeProduto(['CÓD.', 'ARTIGO'], mapa), false, 'linha CÓD./ARTIGO e um header duplicado');
});

test('produto com nome PRODUTO (isolado) passa porque codigo nao e rotulo', () => {
    const mapa = { codigo: 0, nome: 1 };
    // "AC1" nao e um rotulo de codigo (nao tem COD/REF), entao mesmo que PRODUTO seja rotulo de nome, passa
    assert.strictEqual(C.ehLinhaDeProduto(['AC1', 'PRODUTO'], mapa), true, 'produto com nome PRODUTO e valido se codigo nao e rotulo');
});

test('codigo que contem COD (como CODIGO-123) passa porque nome nao e rotulo', () => {
    const mapa = { codigo: 0, nome: 1 };
    // "CODIGO-123" match /C[OÓ]D/i, mas "Linho Belga" nao match nenhum rotulo de nome, entao passa
    assert.strictEqual(C.ehLinhaDeProduto(['CODIGO-123', 'Linho Belga'], mapa), true);
});

test('codigos como REF001, CODIGO123, COD-99, REFORCO com nome normal passam', () => {
    const mapa = { codigo: 0, nome: 1 };
    assert.strictEqual(C.ehLinhaDeProduto(['REF001', 'Algodao'], mapa), true);
    assert.strictEqual(C.ehLinhaDeProduto(['CODIGO123', 'Poliester'], mapa), true);
    assert.strictEqual(C.ehLinhaDeProduto(['COD-99', 'Seda'], mapa), true);
    assert.strictEqual(C.ehLinhaDeProduto(['REFORCO', 'Reforcado'], mapa), true);
});

test('todas as 22 abas tem cabecalho nas posicoes esperadas (regressao)', () => {
    const { abas } = lerXlsx(PLANILHA);
    const resultados = {};
    for (const [aba, linhas] of Object.entries(abas)) {
        const r = C.detectarCabecalho(linhas);
        resultados[aba] = r.indice;
    }

    // Posicoes esperadas: o SUPPVC agora deve retornar 1, todos os others devem manter seus valores
    const esperados = {
        'Capa': -1,
        'Promocionais-Book 06': 1,
        'Book 10': 1,
        'Book 12': 1,
        'Book 13': 1,
        'Book 14': 1,
        'Book 15': 1,
        'Book 16': 1,
        'Trilho Motorizado': -1,
        'Varão Prime Montado': -1,
        'Trilho Slim Montado': -1,
        'Trilho Square Montado': -1,
        'Varão Unic 19mm Montado': -1,
        'Wave-Square-Retangular': 1,
        'Trilhos': 2,
        'SUPPVC-Retangular-Unic': 1,
        'Cor Metal': 2,
        'Abraçadeira-Ponteira': 1,
        'Cor Madeira': 2,
        'Barras': 3,
        'Broca-Bucha-Parafuso': 1,
        'Aviamentos-Pingentes': 1
    };

    for (const [aba, esperado] of Object.entries(esperados)) {
        assert.strictEqual(resultados[aba], esperado, `${aba}: esperado ${esperado}, obteve ${resultados[aba]}`);
    }
});

test('sugerirMapeamento identifica as colunas do layout de tecido', () => {
    const colunas = ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE', 'PEÇA'];
    assert.deepStrictEqual(C.sugerirMapeamento(colunas), {
        codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1
    });
});

test('sugerirMapeamento prefere CORTE a PECA quando os dois existem', () => {
    const m = C.sugerirMapeamento(['CÓDIGO', 'DESCRIÇÃO', '', 'LARGURA', 'PEÇA', 'CORTE']);
    assert.strictEqual(m.preco, 5);
});

test('sugerirMapeamento cai para PRECO quando nao ha CORTE', () => {
    const m = C.sugerirMapeamento(['CÓD', 'DESCRIÇÃO', 'CORES', 'QUANT.', 'PREÇO']);
    assert.strictEqual(m.codigo, 0);
    assert.strictEqual(m.nome, 1);
    assert.strictEqual(m.preco, 4);
    assert.strictEqual(m.largura, -1);
});

test('sugerirMapeamento devolve -1 para o que nao achou', () => {
    const m = C.sugerirMapeamento(['A', 'B', 'C']);
    assert.deepStrictEqual(m, { codigo: -1, nome: -1, largura: -1, preco: -1, unidade: -1 });
});

test('sugerirTipoAba separa tecido, material e Capa', () => {
    assert.strictEqual(C.sugerirTipoAba('Book 10', ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE']), 'tecido');
    assert.strictEqual(C.sugerirTipoAba('Trilhos', ['CÓD', 'DESCRIÇÃO', 'CORES', 'PREÇO']), 'material');
    assert.strictEqual(C.sugerirTipoAba('Capa', []), 'ignorar');
});

test('todas as abas de tecido da planilha real sao sugeridas como tecido', () => {
    const { abas } = lerXlsx(PLANILHA);
    for (const aba of ['Book 10', 'Book 12', 'Book 13', 'Book 14', 'Book 15', 'Book 16']) {
        const { colunas } = C.detectarCabecalho(abas[aba]);
        assert.strictEqual(C.sugerirTipoAba(aba, colunas), 'tecido', aba);
    }
});

test('detectarCabecalho e sugerirMapeamento concordam sobre ARTIGO (real do Cor Metal)', () => {
    // ARTIGO é usado como coluna de nome na planilha real (Cor Metal, row 59)
    // Ambas as funções devem reconhecer esta linha como cabeçalho
    const linhaComArtigo = ['CÓD.', 'ARTIGO', 'PREÇO'];

    // detectarCabecalho deve reconhecer como cabeçalho
    const r = C.detectarCabecalho([linhaComArtigo]);
    assert.strictEqual(r.indice, 0, 'detectarCabecalho deve reconhecer ARTIGO como cabeçalho');

    // sugerirMapeamento deve encontrar ARTIGO como coluna de nome
    const m = C.sugerirMapeamento(linhaComArtigo);
    assert.strictEqual(m.codigo, 0, 'deve encontrar CÓD. como codigo');
    assert.strictEqual(m.nome, 1, 'deve encontrar ARTIGO como nome');
    assert.strictEqual(m.preco, 2, 'deve encontrar PREÇO como preco');
});

test('detectarCabecalho e sugerirMapeamento concordam sobre REF (bare, sem ERENCIA)', () => {
    // REF deve ser reconhecido como codigo (padrão REF(ER[EÊ]NCIA)? permite isso)
    const linhaComRef = ['REF', 'DESCRIÇÃO', 'PREÇO'];

    // detectarCabecalho deve reconhecer como cabeçalho
    const r = C.detectarCabecalho([linhaComRef]);
    assert.strictEqual(r.indice, 0, 'detectarCabecalho deve reconhecer REF como cabeçalho');

    // sugerirMapeamento deve encontrar REF como coluna de codigo
    const m = C.sugerirMapeamento(linhaComRef);
    assert.strictEqual(m.codigo, 0, 'deve encontrar REF como codigo');
    assert.strictEqual(m.nome, 1, 'deve encontrar DESCRIÇÃO como nome');
    assert.strictEqual(m.preco, 2, 'deve encontrar PREÇO como preco');
});

const MAPA_TECIDO = { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 };

test('montarItens converte as linhas do Book 10 em itens', () => {
    const { abas } = lerXlsx(PLANILHA);
    const itens = C.montarItens({
        linhas: abas['Book 10'], cabecalhoIndice: 1, mapa: MAPA_TECIDO, tipo: 'tecido', aba: 'Book 10'
    });
    assert.ok(itens.length >= 30, `esperava 30+ itens, veio ${itens.length}`);
    assert.ok(itens.every(i => i.codigo), 'todo item precisa ter codigo');
    assert.ok(itens.every(i => i.nome), 'todo item precisa ter nome');
    assert.ok(itens.every(i => i.tipo === 'tecido'));
    assert.ok(itens.every(i => i.unidade === 'm'), 'tecido e sempre vendido por metro');
});

test('montarItens marca com problema as linhas de preco --', () => {
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['AC1', 'Com preco', '', '2,80', '78,90'],
            ['AC2', 'Sem preco', '', '2,80', '--']
        ],
        cabecalhoIndice: 0, mapa: MAPA_TECIDO, tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens.length, 2);
    assert.strictEqual(itens[0].problema, null);
    assert.strictEqual(itens[0].preco_custo, 78.9);
    assert.ok(itens[1].problema, 'o item sem preco precisa de um motivo escrito');
    assert.strictEqual(itens[1].preco_custo, null);
});

test('montarItens guarda o aviso de promocional e o de largura em cm', () => {
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['*AC9', 'Promo', '', '280', '50,00']
        ],
        cabecalhoIndice: 0, mapa: MAPA_TECIDO, tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens[0].codigo, 'AC9');
    assert.strictEqual(itens[0].promocional, true);
    assert.strictEqual(itens[0].avisos.length, 2);
    assert.ok(itens[0].avisos.some(a => /promo/i.test(a)));
    assert.ok(itens[0].avisos.some(a => /cent[ií]metro/i.test(a)));
});

test('montarItens ignora observacoes e linhas em branco', () => {
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['AC1', 'Real', '', '2,80', '10,00'],
            ['MODELO WAVE PLUS NAO ACOMPANHA A ENTRETELA'],
            [],
            ['', '', '', '', '']
        ],
        cabecalhoIndice: 0, mapa: MAPA_TECIDO, tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens.length, 1);
    assert.strictEqual(itens[0].codigo, 'AC1');
});

test('montarItens usa a coluna de unidade quando o tipo e material', () => {
    const itens = C.montarItens({
        linhas: [
            ['CÓD', 'DESCRIÇÃO', 'UNID.', 'PREÇO'],
            ['TR1', 'Trilho', 'm', '25,00'],
            ['TR2', 'Suporte', '', '3,00']
        ],
        cabecalhoIndice: 0,
        mapa: { codigo: 0, nome: 1, largura: -1, preco: 3, unidade: 2 },
        tipo: 'material', aba: 'Trilhos'
    });
    assert.strictEqual(itens[0].unidade, 'm');
    assert.strictEqual(itens[1].unidade, 'un');
    assert.strictEqual(itens[0].largura, null);
});

test('montarItens NAO remapeia: mudanca de layout no meio da planilha so marca problema, com o mapa original', () => {
    // Reproduz o defeito real da Promocionais-Book 06: uma segunda sub-tabela comeca
    // com um cabecalho repetido mas em ORDEM DIFERENTE (sem coluna de nome, largura e
    // preco deslocados). O mapa original continua sendo usado para TODAS as linhas —
    // os itens da segunda secao entram, mas marcados com `problema` para conferencia.
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['AC1', 'Real um', '', '2,80', '10,00'],
            ['Secao dois'],
            ['CODIGO', 'LARGURA', 'CORTE', '', 'PEÇA'],  // cabecalho diferente do original
            ['AC2', '2,5', '20,00', '', '19,00']          // continua usando o mapa ORIGINAL
        ],
        cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 },
        tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens.length, 2, 'nenhum item foi perdido');

    assert.strictEqual(itens[0].codigo, 'AC1');
    assert.strictEqual(itens[0].nome, 'Real um');
    assert.strictEqual(itens[0].preco_custo, 10.0);
    assert.strictEqual(itens[0].problema, null, 'primeira secao nao tem problema');

    assert.strictEqual(itens[1].codigo, 'AC2', 'item da segunda secao esta presente');
    assert.strictEqual(itens[1].nome, '2,5', 'nome ainda vem da coluna 1 do mapa ORIGINAL (nao houve remapeamento)');
    assert.strictEqual(itens[1].largura, null, 'largura ainda le a coluna 3 do mapa original (vazia nesta linha)');
    assert.strictEqual(itens[1].preco_custo, 19.0, 'preco ainda le a coluna 4 do mapa original');
    assert.ok(itens[1].problema, 'item da segunda secao precisa entrar com problema marcado');
    assert.match(itens[1].problema, /muda de layout/i);
    assert.match(itens[1].problema, /linha 4/);
    assert.ok(itens[1].avisos.some(a => /puramente numérico/i.test(a)),
        'nome numerico ainda gera o aviso de sempre');
});

test('montarItens nao marca problema quando o cabecalho repetido e identico ao original', () => {
    // Cor Metal e Cor Madeira repetem o MESMO cabecalho no meio da planilha (ex.: CÓD./ARTIGO
    // varias vezes). Isso nao e mudanca de layout: nao deve gerar nenhum aviso nem problema.
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['AC1', 'Real um', '', '2,80', '10,00'],
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],  // cabecalho repetido, identico
            ['AC2', 'Real dois', '', '2,60', '12,00']
        ],
        cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 },
        tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens.length, 2, 'a linha de cabecalho repetido nao vira item');
    assert.strictEqual(itens[0].problema, null);
    assert.strictEqual(itens[1].problema, null, 'cabecalho identico nao gera problema');
    assert.strictEqual(itens[1].codigo, 'AC2');
    assert.strictEqual(itens[1].nome, 'Real dois');
});

test('montarItens nunca trata codigos de produto como REF001 ou COD-99 como cabecalho', () => {
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['REF001', 'Algodão', '', '2,80', '10,00'],
            ['COD-99', 'Seda', '', '2,50', '12,00']
        ],
        cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 },
        tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens.length, 2, 'REF001 e COD-99 sao codigos de produto, nao cabecalhos');
    assert.strictEqual(itens[0].codigo, 'REF001');
    assert.strictEqual(itens[0].problema, null);
    assert.strictEqual(itens[1].codigo, 'COD-99');
    assert.strictEqual(itens[1].problema, null);
});

test('montarItens nao trata produtos com nomes contendo substrings de rótulos como headers', () => {
    // Reproduz o caso real de ABRAÇADEIRA CORAÇÃO (contém COR que match /COR/i)
    // e UNIDADE (que match /UNID/i) na linha de dados
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['AC1', 'Real um', '', '2,80', '10,00'],
            ['REF-PROD-99', 'ABRAÇADEIRA CORAÇÃO DECORATIVA', '', '2,50', '12,00'],
            ['AC3', 'Produto normal', '', '2,60', '9,00']
        ],
        cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 },
        tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens.length, 3, 'todos 3 produtos devem ser incluídos');
    assert.strictEqual(itens[0].codigo, 'AC1');
    assert.strictEqual(itens[1].codigo, 'REF-PROD-99', 'ABRAÇADEIRA CORAÇÃO não deve ser tratado como header');
    assert.strictEqual(itens[1].nome, 'ABRAÇADEIRA CORAÇÃO DECORATIVA');
    assert.strictEqual(itens[2].codigo, 'AC3');
    itens.forEach(i => {
        assert.strictEqual(i.avisos.length, 0, 'nenhum item deve ter aviso');
        assert.strictEqual(i.problema, null, 'nenhum item deve estar marcado com problema');
    });
});

test('montarItens adiciona aviso de nome numerico', () => {
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['AC1', '1.4', '', '2,80', '10,00'],
            ['AC2', '2.5m', '', '3,00', '15,00'],
            ['AC3', 'Normal', '', '2,50', '12,00']
        ],
        cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 },
        tipo: 'tecido', aba: 'Teste'
    });
    assert.ok(itens[0].avisos.some(a => /puramente numérico/i.test(a)), 'item 0 com nome "1.4" deve ter aviso');
    assert.strictEqual(itens[1].avisos.length, 0, 'item 1 com nome "2.5m" nao e puramente numerico');
    assert.strictEqual(itens[2].avisos.length, 0, 'item 2 com nome normal nao tem aviso numerico');
});

test('markupDeExistente deriva o percentual do item salvo', () => {
    assert.strictEqual(C.markupDeExistente({ preco_custo: 100, preco: 180 }), 80);
    assert.strictEqual(C.markupDeExistente({ preco_custo: 50, preco: 50 }), 0);
});

test('markupDeExistente devolve null quando nao da para derivar', () => {
    assert.strictEqual(C.markupDeExistente({ preco_custo: 0, preco: 180 }), null);
    assert.strictEqual(C.markupDeExistente({ preco: 180 }), null);
    assert.strictEqual(C.markupDeExistente({ preco_custo: 100 }), null);
    assert.strictEqual(C.markupDeExistente({ preco_custo: 100, preco: 0 }), null);
    assert.strictEqual(C.markupDeExistente(null), null);
});

test('aplicarMarkup calcula a venda a partir do custo', () => {
    assert.strictEqual(C.aplicarMarkup(100, 80), 180);
    assert.strictEqual(C.aplicarMarkup(78.9, 0), 78.9);
    assert.strictEqual(C.aplicarMarkup(33.33, 50), 50);
});

test('custo novo preserva o markup do item existente', () => {
    const existente = { preco_custo: 100, preco: 180 };
    const markup = C.markupDeExistente(existente);
    assert.strictEqual(C.aplicarMarkup(120, markup), 216);
});

function itemDeTeste(extra) {
    return Object.assign({
        aba: 'Teste', linha: 1, codigo: 'AC1', nome: 'Linho', largura: 2.8,
        preco_custo: 100, unidade: 'm', tipo: 'tecido', promocional: false,
        avisos: [], problema: null
    }, extra || {});
}

test('classificar separa novo de atualizado', () => {
    const catalogo = [{ id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 7 }];
    const r = C.classificar({
        itens: [itemDeTeste({ codigo: 'AC1' }), itemDeTeste({ codigo: 'AC2', nome: 'Voil' })],
        catalogo, materiais: [], fornecedorId: 7
    });
    assert.strictEqual(r.atualizados.length, 1);
    assert.strictEqual(r.atualizados[0].existente.id, 1);
    assert.strictEqual(r.novos.length, 1);
    assert.strictEqual(r.novos[0].item.codigo, 'AC2');
});

test('classificar marca conflito quando o codigo e de outro fornecedor', () => {
    const catalogo = [{ id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 99 }];
    const r = C.classificar({ itens: [itemDeTeste()], catalogo, materiais: [], fornecedorId: 7 });
    assert.strictEqual(r.conflitos.length, 1);
    assert.strictEqual(r.atualizados.length, 0);
    assert.match(r.conflitos[0].motivo, /fornecedor/i);
});

test('classificar acha conflito tambem entre tecido e material', () => {
    const materiais = [{ id: 5, referencia: 'AC1', nome: 'Trilho', preco_custo: 10, preco: 18, fornecedor_id: 99 }];
    const r = C.classificar({ itens: [itemDeTeste()], catalogo: [], materiais, fornecedorId: 7 });
    assert.strictEqual(r.conflitos.length, 1, 'codigo e unico somando catalogo e materiais');
});

test('classificar separa item existente sem markup derivavel', () => {
    const catalogo = [{ id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 0, preco: 0, fornecedor_id: 7 }];
    const r = C.classificar({ itens: [itemDeTeste()], catalogo, materiais: [], fornecedorId: 7 });
    assert.strictEqual(r.sem_markup.length, 1);
    assert.strictEqual(r.atualizados.length, 0);
});

test('classificar bloqueia nome repetido de outro item', () => {
    const catalogo = [{ id: 1, referencia: 'ZZ9', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 7 }];
    const r = C.classificar({ itens: [itemDeTeste({ codigo: 'AC1', nome: 'linho' })], catalogo, materiais: [], fornecedorId: 7 });
    assert.strictEqual(r.nomes_repetidos.length, 1);
    assert.strictEqual(r.novos.length, 0);
    assert.match(r.nomes_repetidos[0].motivo, /nome/i);
});

test('classificar poe o item com problema no grupo de problemas', () => {
    const r = C.classificar({
        itens: [itemDeTeste({ preco_custo: null, problema: 'Pre�o "--" � item sem pre�o na tabela' })],
        catalogo: [], materiais: [], fornecedorId: 7
    });
    assert.strictEqual(r.problemas.length, 1);
    assert.strictEqual(r.novos.length, 0);
});

test('classificar lista o que sumiu da tabela do mesmo fornecedor', () => {
    const catalogo = [
        { id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 7 },
        { id: 2, referencia: 'AC2', nome: 'Voil', preco_custo: 50, preco: 90, fornecedor_id: 7 },
        { id: 3, referencia: 'XX1', nome: 'De outro', preco_custo: 50, preco: 90, fornecedor_id: 99 }
    ];
    const r = C.classificar({ itens: [itemDeTeste({ codigo: 'AC1' })], catalogo, materiais: [], fornecedorId: 7 });
    assert.strictEqual(r.sumiram.length, 1);
    assert.strictEqual(r.sumiram[0].existente.referencia, 'AC2');
});

test('classificar casa codigos ignorando o asterisco e a caixa', () => {
    const catalogo = [{ id: 1, referencia: 'ac1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 7 }];
    const r = C.classificar({ itens: [itemDeTeste({ codigo: 'AC1' })], catalogo, materiais: [], fornecedorId: 7 });
    assert.strictEqual(r.atualizados.length, 1);
});

test('classificar trata fornecedor_id: 0 como fornecedor distinct (FIX 1)', () => {
    // Quando o registro tem fornecedor_id: 0, deve ser tratado como um fornecedor espec�fico,
    // n�o como "sem fornecedor". Isso � importante para sistemas que usam ids sequenciais.
    const catalogo = [
        { id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 0 },
        { id: 2, referencia: 'AC2', nome: 'Voil', preco_custo: 50, preco: 90, fornecedor_id: 7 }
    ];
    
    // Caso 1: 0 vs 0 deve ser mesmo fornecedor (atualizados)
    const r1 = C.classificar({
        itens: [itemDeTeste({ codigo: 'AC1' })],
        catalogo, materiais: [], fornecedorId: 0
    });
    assert.strictEqual(r1.atualizados.length, 1, 'fornecedor_id: 0 vs fornecedorId: 0 deve ser atualizados');
    assert.strictEqual(r1.conflitos.length, 0);
    
    // Caso 2: 0 vs null deve ser conflito (fornecedores diferentes)
    const r2 = C.classificar({
        itens: [itemDeTeste({ codigo: 'AC1' })],
        catalogo, materiais: [], fornecedorId: null
    });
    assert.strictEqual(r2.conflitos.length, 1, 'fornecedor_id: 0 vs fornecedorId: null deve ser conflito');
    assert.strictEqual(r2.atualizados.length, 0);
    
    // Caso 3: 0 vs undefined deve ser conflito
    const r3 = C.classificar({
        itens: [itemDeTeste({ codigo: 'AC1' })],
        catalogo, materiais: [], fornecedorId: undefined
    });
    assert.strictEqual(r3.conflitos.length, 1, 'fornecedor_id: 0 vs fornecedorId: undefined deve ser conflito');
    
    // Caso 4: 0 vs '' (string vazia) deve ser conflito
    const r4 = C.classificar({
        itens: [itemDeTeste({ codigo: 'AC1' })],
        catalogo, materiais: [], fornecedorId: ''
    });
    assert.strictEqual(r4.conflitos.length, 1, 'fornecedor_id: 0 vs fornecedorId: "" deve ser conflito');
    
    // Caso 5: null vs undefined deve ser mesmo fornecedor (ambos representam "sem fornecedor")
    const r5 = C.classificar({
        itens: [itemDeTeste({ codigo: 'AC1' })],
        catalogo: [{ id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: null }],
        materiais: [], fornecedorId: undefined
    });
    assert.strictEqual(r5.atualizados.length, 1, 'fornecedor_id: null vs fornecedorId: undefined deve ser atualizados');
});

test('classificar normaliza codigo e nome do item antes de classificar (FIX 2)', () => {
    // Se o item vem com codigo nao normalizado (com asterisco, minusculas, espacos),
    // deve ser normalizado antes de comparar com os registros indexados.
    const catalogo = [
        { id: 1, referencia: 'ac1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 7 }
    ];

    const itemNaoNormalizado = {
        aba: 'Teste', linha: 1, codigo: '*AC1', nome: 'linho ', largura: 2.8,
        preco_custo: 100, unidade: 'm', tipo: 'tecido', promocional: false,
        avisos: [], problema: null
    };

    const r = C.classificar({
        itens: [itemNaoNormalizado],
        catalogo, materiais: [], fornecedorId: 7
    });

    // O item com codigo '*AC1' e nome 'linho ' deve ser normalizado e encontrado como atualizacao
    assert.strictEqual(r.atualizados.length, 1, 'item nao normalizado deve ser encontrado como atualizados');
    assert.strictEqual(r.atualizados[0].existente.id, 1);
    // Nao deve ficar em sumiram porque foi "visto" apos normalizacao
    assert.strictEqual(r.sumiram.length, 0, 'sumiram deve estar vazio quando o item foi normalizado e encontrado');
});

test('aplicarImportacao cria tecido novo com o markup informado', () => {
    const r = C.aplicarImportacao({
        decisoes: [{ item: itemDeTeste({ codigo: 'AC2', nome: 'Voil', preco_custo: 100 }), existente: null, markup: 80, acao: 'criar' }],
        catalogo: [], materiais: [], fornecedor: { id: 7, nome: 'RC' }, agora: 1000
    });
    assert.strictEqual(r.catalogo.length, 1);
    const t = r.catalogo[0];
    assert.strictEqual(t.referencia, 'AC2');
    assert.strictEqual(t.preco_custo, 100);
    assert.strictEqual(t.preco, 180);
    assert.strictEqual(t.largura_rolo, 2.8);
    assert.strictEqual(t.fornecedor_id, 7);
    assert.strictEqual(t.fornecedor_nome, 'RC');
    // Tecido importado nasce com estoque minimo de 10 m, decisao do usuario.
    assert.strictEqual(t.min_estoque, 10);
    assert.strictEqual(t.id, 1000);
    assert.deepStrictEqual(r.resumo, { criados: 1, atualizados: 0, ignorados: 0 });
});

test('tecido novo nasce com estoque minimo 10 e material com 0', () => {
    const r = C.aplicarImportacao({
        decisoes: [
            { item: itemDeTeste({ codigo: 'T1', nome: 'Tecido um', tipo: 'tecido', preco_custo: 10 }), existente: null, markup: 0, acao: 'criar' },
            { item: itemDeTeste({ codigo: 'M1', nome: 'Material um', tipo: 'material', preco_custo: 10, largura: null }), existente: null, markup: 0, acao: 'criar' }
        ],
        catalogo: [], materiais: [], fornecedor: null, agora: 7000
    });
    assert.strictEqual(r.catalogo[0].min_estoque, 10);
    assert.strictEqual(r.materiais[0].min_estoque, 0);
});

test('atualizar um tecido preserva o estoque minimo ajustado a mao', () => {
    const catalogo = [{
        id: 1, referencia: 'T1', nome: 'Tecido um', preco_custo: 100, preco: 180,
        largura_rolo: 2.8, min_estoque: 45, imagem: 'foto', fornecedor_id: 7, fornecedor_nome: 'RC'
    }];
    const r = C.aplicarImportacao({
        decisoes: [{ item: itemDeTeste({ codigo: 'T1', nome: 'Tecido um', preco_custo: 120 }), existente: catalogo[0], markup: 80, acao: 'atualizar' }],
        catalogo, materiais: [], fornecedor: { id: 7, nome: 'RC' }, agora: 8000
    });
    assert.strictEqual(r.catalogo[0].min_estoque, 45, 'atualizacao nao pode impor os 10 m');
    assert.strictEqual(r.catalogo[0].preco_custo, 120);
});

test('aplicarImportacao cria material novo com unidade e estoque zerado', () => {
    const r = C.aplicarImportacao({
        decisoes: [{ item: itemDeTeste({ codigo: 'TR1', nome: 'Trilho', tipo: 'material', unidade: 'm', preco_custo: 20, largura: null }), existente: null, markup: 50, acao: 'criar' }],
        catalogo: [], materiais: [], fornecedor: { id: 7, nome: 'RC' }, agora: 2000
    });
    assert.strictEqual(r.materiais.length, 1);
    assert.strictEqual(r.catalogo.length, 0);
    const m = r.materiais[0];
    assert.strictEqual(m.unidade, 'm');
    assert.strictEqual(m.preco, 30);
    assert.strictEqual(m.estoque_atual, 0);
});

test('aplicarImportacao atualiza custo e recalcula venda preservando o markup', () => {
    const catalogo = [{ id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 100, preco: 180, largura_rolo: 2.8, min_estoque: 5, fornecedor_id: 7, fornecedor_nome: 'RC', imagem: 'foto' }];
    const r = C.aplicarImportacao({
        decisoes: [{ item: itemDeTeste({ codigo: 'AC1', preco_custo: 120 }), existente: catalogo[0], markup: 80, acao: 'atualizar' }],
        catalogo, materiais: [], fornecedor: { id: 7, nome: 'RC' }, agora: 3000
    });
    const t = r.catalogo[0];
    assert.strictEqual(t.id, 1, 'atualizar nao troca o id');
    assert.strictEqual(t.preco_custo, 120);
    assert.strictEqual(t.preco, 216);
    assert.strictEqual(t.min_estoque, 5, 'estoque minimo nao e tocado');
    assert.strictEqual(t.imagem, 'foto', 'a foto nao e apagada');
    assert.deepStrictEqual(r.resumo, { criados: 0, atualizados: 1, ignorados: 0 });
});

test('aplicarImportacao nao mexe nas listas originais', () => {
    const catalogo = [];
    const r = C.aplicarImportacao({
        decisoes: [{ item: itemDeTeste({ codigo: 'AC2' }), existente: null, markup: 80, acao: 'criar' }],
        catalogo, materiais: [], fornecedor: null, agora: 4000
    });
    assert.strictEqual(catalogo.length, 0, 'a lista recebida continua intacta');
    assert.strictEqual(r.catalogo.length, 1);
});

test('aplicarImportacao respeita acao ignorar', () => {
    const r = C.aplicarImportacao({
        decisoes: [{ item: itemDeTeste({ codigo: 'AC9' }), existente: null, markup: 80, acao: 'ignorar' }],
        catalogo: [], materiais: [], fornecedor: null, agora: 5000
    });
    assert.strictEqual(r.catalogo.length, 0);
    assert.deepStrictEqual(r.resumo, { criados: 0, atualizados: 0, ignorados: 1 });
});

test('aplicarImportacao da ids diferentes para itens criados no mesmo lote', () => {
    const r = C.aplicarImportacao({
        decisoes: [
            { item: itemDeTeste({ codigo: 'A1', nome: 'Um' }), existente: null, markup: 0, acao: 'criar' },
            { item: itemDeTeste({ codigo: 'A2', nome: 'Dois' }), existente: null, markup: 0, acao: 'criar' }
        ],
        catalogo: [], materiais: [], fornecedor: null, agora: 6000
    });
    assert.notStrictEqual(r.catalogo[0].id, r.catalogo[1].id);
});

test('resolverAcao vira atualizar quando o codigo bate com um registro existente', () => {
    const catalogo = [{ id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 99 }];
    const r = C.resolverAcao(itemDeTeste({ codigo: 'AC1' }), catalogo, []);
    assert.strictEqual(r.acao, 'atualizar');
    assert.strictEqual(r.existente.id, 1);
});

test('resolverAcao vira criar quando o usuario editou o codigo para um livre', () => {
    const catalogo = [{ id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 99 }];
    const r = C.resolverAcao(itemDeTeste({ codigo: 'AC1-NOVO' }), catalogo, []);
    assert.strictEqual(r.acao, 'criar');
    assert.strictEqual(r.existente, null);
});

test('validarDecisoes aceita um lote limpo', () => {
    const decisoes = [
        { item: itemDeTeste({ codigo: 'A1', nome: 'Um' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'A2', nome: 'Dois' }), existente: null, markup: 0, acao: 'criar' }
    ];
    assert.deepStrictEqual(C.validarDecisoes(decisoes, [], []), []);
});

test('validarDecisoes pega codigo repetido dentro do proprio lote', () => {
    const decisoes = [
        { item: itemDeTeste({ codigo: 'A1', nome: 'Um' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'A1', nome: 'Dois' }), existente: null, markup: 0, acao: 'criar' }
    ];
    const erros = C.validarDecisoes(decisoes, [], []);
    assert.strictEqual(erros.length, 1);
    assert.match(erros[0], /A1/);
});

test('validarDecisoes pega nome que colide com outro registro', () => {
    const catalogo = [{ id: 1, referencia: 'ZZ9', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 7 }];
    const decisoes = [{ item: itemDeTeste({ codigo: 'A1', nome: 'Linho' }), existente: null, markup: 0, acao: 'criar' }];
    const erros = C.validarDecisoes(decisoes, catalogo, []);
    assert.strictEqual(erros.length, 1);
    assert.match(erros[0], /Linho/);
});

test('validarDecisoes deixa passar o nome do proprio item que esta sendo atualizado', () => {
    const catalogo = [{ id: 1, referencia: 'A1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 7 }];
    const decisoes = [{ item: itemDeTeste({ codigo: 'A1', nome: 'Linho' }), existente: catalogo[0], markup: 0, acao: 'atualizar' }];
    assert.deepStrictEqual(C.validarDecisoes(decisoes, catalogo, []), []);
});

test('validarDecisoes ignora as decisoes marcadas como ignorar', () => {
    const decisoes = [
        { item: itemDeTeste({ codigo: 'A1', nome: 'Um' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'A1', nome: 'Dois' }), existente: null, markup: 0, acao: 'ignorar' }
    ];
    assert.deepStrictEqual(C.validarDecisoes(decisoes, [], []), []);
});

test('REGR-CRITICAL 1a: resolverAcao normaliza codigo antes de lookup', () => {
    const catalogo = [{ id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 99 }];

    // Minusculas
    let r = C.resolverAcao(itemDeTeste({ codigo: 'ac1' }), catalogo, []);
    assert.strictEqual(r.acao, 'atualizar', 'codigo minusculo ac1 deve achar AC1');
    assert.strictEqual(r.existente.id, 1);

    // Com asterisco
    r = C.resolverAcao(itemDeTeste({ codigo: '*AC1' }), catalogo, []);
    assert.strictEqual(r.acao, 'atualizar', 'codigo *AC1 deve achar AC1');
    assert.strictEqual(r.existente.id, 1);

    // Com espacos
    r = C.resolverAcao(itemDeTeste({ codigo: ' AC 1 ' }), catalogo, []);
    assert.strictEqual(r.acao, 'atualizar', 'codigo " AC 1 " deve achar AC1');
    assert.strictEqual(r.existente.id, 1);
});

test('REGR-CRITICAL 1b: validarDecisoes normaliza codigo antes de comparacao', () => {
    const decisoes = [
        { item: itemDeTeste({ codigo: 'AC1', nome: 'Um' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'ac1', nome: 'Dois' }), existente: null, markup: 0, acao: 'criar' }
    ];
    const erros = C.validarDecisoes(decisoes, [], []);
    assert.strictEqual(erros.length, 1, 'AC1 e ac1 sao duplicatas');
    assert.match(erros[0], /aparece 2 vezes/);
});

test('REGR-CRITICAL 1c: validarDecisoes normaliza codigo com asterisco', () => {
    const decisoes = [
        { item: itemDeTeste({ codigo: 'AC1', nome: 'Um' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: '*AC1', nome: 'Dois' }), existente: null, markup: 0, acao: 'criar' }
    ];
    const erros = C.validarDecisoes(decisoes, [], []);
    assert.strictEqual(erros.length, 1, 'AC1 e *AC1 sao duplicatas');
    assert.match(erros[0], /aparece 2 vezes/);
});

test('REGR-CRITICAL 1d: aplicarImportacao armazena codigo normalizado', () => {
    const r = C.aplicarImportacao({
        decisoes: [{ item: itemDeTeste({ codigo: '*ac1 ', nome: 'Voil' }), existente: null, markup: 80, acao: 'criar' }],
        catalogo: [], materiais: [], fornecedor: null, agora: 7000
    });
    assert.strictEqual(r.catalogo.length, 1);
    assert.strictEqual(r.catalogo[0].referencia, 'AC1', 'referencia deve ser normalizada (sem *, sem espacos, uppercase)');
});

test('REGR-CRITICAL 2: aplicarImportacao evita colisao de id com registros existentes', () => {
    const catalogoExistente = [
        { id: 5000, referencia: 'XY1', nome: 'Existente', preco_custo: 100, preco: 180, largura_rolo: 2.8 }
    ];
    const r = C.aplicarImportacao({
        decisoes: [
            { item: itemDeTeste({ codigo: 'A1', nome: 'Um' }), existente: null, markup: 0, acao: 'criar' },
            { item: itemDeTeste({ codigo: 'A2', nome: 'Dois' }), existente: null, markup: 0, acao: 'criar' }
        ],
        catalogo: catalogoExistente, materiais: [], fornecedor: null, agora: 5000
    });

    assert.strictEqual(r.catalogo.length, 3, 'tem 1 existente + 2 novos');
    const ids = r.catalogo.map(r => r.id);
    // Todos os IDs devem ser unicos
    assert.strictEqual(new Set(ids).size, 3, 'todos os 3 IDs devem ser distintos');
    // O primeiro (original) pode ser 5000, mas os novos (indices 1 e 2) devem ser maiores
    assert.strictEqual(ids[0], 5000, 'item copiado mantém seu id');
    assert.ok(ids[1] > 5000 && ids[2] > 5000 && ids[2] > ids[1], 'novos IDs devem ser sequenciais e maiores que o maximo existente');
});

test('REGR-CRITICAL 2b: aplicarImportacao com 200 itens gera 200 ids distintos', () => {
    const decisoes = [];
    for (let i = 0; i < 200; i++) {
        decisoes.push({
            item: itemDeTeste({ codigo: 'CODE' + i, nome: 'Item ' + i }),
            existente: null, markup: 0, acao: 'criar'
        });
    }
    const r = C.aplicarImportacao({
        decisoes, catalogo: [], materiais: [], fornecedor: null, agora: 10000
    });

    const ids = r.catalogo.map(r => r.id);
    assert.strictEqual(ids.length, 200);
    assert.strictEqual(new Set(ids).size, 200, 'todos os 200 IDs devem ser distintos');
});

test('REGR-MINOR 3: validarDecisoes deduplica erros de codigo duplicado', () => {
    const decisoes = [
        { item: itemDeTeste({ codigo: 'VUD01', nome: 'A' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'VUD01', nome: 'B' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'VUD01', nome: 'C' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'VUD01', nome: 'D' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'VUD02', nome: 'X' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'VUD02', nome: 'Y' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'VUD02', nome: 'Z' }), existente: null, markup: 0, acao: 'criar' }
    ];
    const erros = C.validarDecisoes(decisoes, [], []);

    // Deve ter 2 erros: um para VUD01 (aparece 4 vezes) e um para VUD02 (aparece 3 vezes)
    assert.strictEqual(erros.length, 2, 'deve ter 2 erros de codigo duplicado, nao 6');
    assert.ok(erros.some(e => /VUD01.*4 vezes/.test(e)), 'deve relatar VUD01 com 4 vezes');
    assert.ok(erros.some(e => /VUD02.*3 vezes/.test(e)), 'deve relatar VUD02 com 3 vezes');
});

test('montarPerfil normaliza os campos e preenche os defaults', () => {
    const p = C.montarPerfil({ id: 1, nome: '  RC  ', fornecedorId: 7 });
    assert.strictEqual(p.id, 1);
    assert.strictEqual(p.nome, 'RC');
    assert.strictEqual(p.fornecedor_id, 7);
    assert.deepStrictEqual(p.abas, {});
    assert.deepStrictEqual(p.layouts, []);
    assert.deepStrictEqual(p.cores, {});
    assert.strictEqual(p.markup_padrao, 0);
});

test('perfilDoFornecedor acha pelo id do fornecedor', () => {
    const perfis = [
        C.montarPerfil({ id: 1, nome: 'A', fornecedorId: 7 }),
        C.montarPerfil({ id: 2, nome: 'B', fornecedorId: 9 })
    ];
    assert.strictEqual(C.perfilDoFornecedor(perfis, 9).id, 2);
    assert.strictEqual(C.perfilDoFornecedor(perfis, '7').id, 1, 'compara sem se importar com o tipo');
    assert.strictEqual(C.perfilDoFornecedor(perfis, 123), null);
    assert.strictEqual(C.perfilDoFornecedor(null, 7), null);
});

test('assinaturaDoLayout junta os rotulos do cabecalho', () => {
    assert.strictEqual(
        C.assinaturaDoLayout(['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE', 'PEÇA']),
        'CODIGO|DESCRIÇÃO||LARGURA|CORTE|PEÇA'
    );
});

test('assinaturaDoLayout remove colunas vazias no final', () => {
    assert.strictEqual(
        C.assinaturaDoLayout(['A', 'B', '', '']),
        'A|B'
    );
});

test('assinaturaDoLayout preserva colunas vazias no meio', () => {
    assert.strictEqual(
        C.assinaturaDoLayout(['A', '', 'B']),
        'A||B'
    );
});

test('assinaturaDoLayout com todas as colunas vazias devolve string vazia', () => {
    assert.strictEqual(
        C.assinaturaDoLayout(['', '', '']),
        ''
    );
});

test('assinaturaDoLayout ignora trailing empties — two columns differing only in trailing blanks share signature', () => {
    const sig1 = C.assinaturaDoLayout(['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE', 'PEÇA']);
    const sig2 = C.assinaturaDoLayout(['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE', 'PEÇA', '', '']);
    assert.strictEqual(sig1, sig2, 'signatures must be identical');
});

test('as 7 abas de tecido da planilha real compartilham uma assinatura', () => {
    const { abas } = lerXlsx(PLANILHA);
    const assinaturas = new Set();
    for (const aba of ['Book 10', 'Book 12', 'Book 13', 'Book 14', 'Book 15', 'Book 16']) {
        assinaturas.add(C.assinaturaDoLayout(C.detectarCabecalho(abas[aba]).colunas));
    }
    assert.strictEqual(assinaturas.size, 1, 'um mapeamento so deveria servir para todas');
});

test('codigoLivre devolve a base quando ela esta livre', () => {
    assert.strictEqual(C.codigoLivre('1037', new Set()), '1037');
    assert.strictEqual(C.codigoLivre('1037', new Set(['9999'])), '1037');
});

test('codigoLivre acrescenta D ate achar espaco', () => {
    assert.strictEqual(C.codigoLivre('1037', new Set(['1037'])), '1037D');
    assert.strictEqual(C.codigoLivre('1037', new Set(['1037', '1037D'])), '1037DD');
    assert.strictEqual(C.codigoLivre('1037', new Set(['1037', '1037D', '1037DD'])), '1037DDD');
});

test('codigoLivre normaliza a base e compara normalizado', () => {
    assert.strictEqual(C.codigoLivre('*1037', new Set(['1037'])), '1037D');
    assert.strictEqual(C.codigoLivre(' 10 37 ', new Set(['1037'])), '1037D');
});

test('codigoLivre nao entra em laco infinito com base vazia', () => {
    const r = C.codigoLivre('', new Set(['']));
    assert.ok(typeof r === 'string');
    assert.ok(r.length > 0);
});

test('agruparLinhasPdf junta fragmentos da mesma altura', () => {
    const linhas = C.agruparLinhasPdf([
        { texto: 'AC1', x: 10, y: 100 },
        { texto: 'Linho', x: 80, y: 100 },
        { texto: '78,90', x: 200, y: 100 },
        { texto: 'AC2', x: 10, y: 80 },
        { texto: 'Voil', x: 80, y: 80 },
        { texto: '50,00', x: 200, y: 80 }
    ]);
    assert.deepStrictEqual(linhas, [['AC1', 'Linho', '78,90'], ['AC2', 'Voil', '50,00']]);
});

test('agruparLinhasPdf tolera diferenca pequena de y', () => {
    const linhas = C.agruparLinhasPdf([
        { texto: 'A', x: 10, y: 100 },
        { texto: 'B', x: 80, y: 101.5 }
    ]);
    assert.deepStrictEqual(linhas, [['A', 'B']]);
});

test('agruparLinhasPdf concatena fragmentos colados na mesma celula', () => {
    const linhas = C.agruparLinhasPdf([
        { texto: 'LINHO', x: 80, y: 100 },
        { texto: 'BELGA', x: 86, y: 100 },
        { texto: '78,90', x: 300, y: 100 }
    ]);
    assert.deepStrictEqual(linhas, [['LINHO BELGA', '78,90']]);
});

test('agruparLinhasPdf ordena de cima para baixo e da esquerda para a direita', () => {
    const linhas = C.agruparLinhasPdf([
        { texto: 'z', x: 300, y: 10 },
        { texto: 'a', x: 10, y: 200 },
        { texto: 'b', x: 150, y: 200 }
    ]);
    // Detecta 3 colunas: x=10, x=150, x=300
    // Linha 1 (y=200): a na col 0, b na col 1, col 2 vazia
    // Linha 2 (y=10): col 0 e 1 vazias, z na col 2
    assert.deepStrictEqual(linhas, [['a', 'b', ''], ['', '', 'z']]);
});

test('agruparLinhasPdf descarta fragmentos vazios', () => {
    const linhas = C.agruparLinhasPdf([
        { texto: '  ', x: 10, y: 100 },
        { texto: 'A', x: 80, y: 100 }
    ]);
    assert.deepStrictEqual(linhas, [['A']]);
});

test('agruparLinhasPdf mantém índices de coluna quando uma linha está vazia no meio', () => {
    const linhas = C.agruparLinhasPdf([
        { texto: 'A', x: 10, y: 100 },
        { texto: 'B', x: 80, y: 100 },
        { texto: 'C', x: 150, y: 100 },
        { texto: 'X', x: 10, y: 80 },
        { texto: 'Z', x: 150, y: 80 }
    ]);
    // Primeira linha tem células nas colunas 0, 1, 2
    assert.strictEqual(linhas[0][0], 'A');
    assert.strictEqual(linhas[0][1], 'B');
    assert.strictEqual(linhas[0][2], 'C');
    // Segunda linha tem X na coluna 0 e Z na coluna 2, coluna 1 fica vazia
    assert.strictEqual(linhas[1][0], 'X');
    assert.strictEqual(linhas[1][1], '');
    assert.strictEqual(linhas[1][2], 'Z');
    assert.deepStrictEqual(linhas[1], ['X', '', 'Z']);
});

test('agruparLinhasPdf agrupa rotulo de cabecalho centralizado na mesma coluna dos valores alinhados a esquerda', () => {
    // Caso real de tabela de fornecedor em PDF: o rotulo "DESCRIÇÃO" fica CENTRALIZADO
    // sobre a coluna (span 208-268), enquanto os nomes de produto ficam ALINHADOS A
    // ESQUERDA logo abaixo (span 82-229) - x inicial bem diferente, mas os spans se
    // cruzam. Sem a sobreposicao de span, essas duas coisas cairiam em colunas distintas
    // e sugerirMapeamento nunca acharia a coluna de nome (ela ficaria sempre vazia).
    const linhas = C.agruparLinhasPdf([
        { texto: 'CODIGO', x: 30, y: 200, largura: 40 },
        { texto: 'DESCRIÇÃO', x: 208, y: 200, largura: 60 },
        { texto: 'LARGURA', x: 401, y: 200, largura: 50 },
        { texto: '10001', x: 35, y: 180, largura: 30 },
        { texto: 'TRICÔ HERA (PROMOCIONAL)', x: 82, y: 180, largura: 147 },
        { texto: '1,40', x: 416, y: 180, largura: 19 }
    ]);
    assert.deepStrictEqual(linhas, [
        ['CODIGO', 'DESCRIÇÃO', 'LARGURA'],
        ['10001', 'TRICÔ HERA (PROMOCIONAL)', '1,40']
    ]);
});

test('agruparLinhasPdf nao funde duas colunas quando uma celula larga toca as duas', () => {
    // Uma descricao de produto excepcionalmente comprida pode alcancar o span da
    // coluna vizinha (LARGURA). Isso NUNCA pode fundir as duas colunas em uma so -
    // a celula larga e so ATRIBUIDA a coluna com que mais se sobrepoe (DESCRICAO),
    // sem alterar nenhuma das duas colunas envolvidas.
    const linhas = C.agruparLinhasPdf([
        { texto: 'CODIGO', x: 30, y: 200, largura: 40 },
        { texto: 'DESCRIÇÃO', x: 80, y: 200, largura: 60 },
        { texto: 'LARGURA', x: 400, y: 200, largura: 50 },
        { texto: '10001', x: 35, y: 180, largura: 30 },
        { texto: 'TRICÔ HERA', x: 80, y: 180, largura: 60 },
        { texto: '1,40', x: 416, y: 180, largura: 19 },
        { texto: '10002', x: 35, y: 160, largura: 30 },
        { texto: 'LINHO PAPIRO', x: 80, y: 160, largura: 70 },
        { texto: '1,45', x: 416, y: 160, largura: 19 },
        { texto: '10003', x: 35, y: 140, largura: 30 },
        { texto: 'TRICÔ HÓRUS (PROMOCIONAL) (CORES FORA DE LINHA)', x: 80, y: 140, largura: 325 },
        { texto: '2,80', x: 418, y: 140, largura: 19 }
    ]);
    assert.strictEqual(linhas.length, 4);
    assert.strictEqual(linhas[0].length, 3); // continua em 3 colunas, LARGURA nao foi engolida
    assert.strictEqual(linhas[3][0], '10003');
    assert.strictEqual(linhas[3][1], 'TRICÔ HÓRUS (PROMOCIONAL) (CORES FORA DE LINHA)');
    assert.strictEqual(linhas[3][2], '2,80');
});

const COLUNAS_COR = ['CÓD', 'DESCRIÇÃO', 'DOURADO', 'CROMADO', 'BRANCO'];
const MAPA_COR = { codigo: 0, nome: 1, largura: -1, preco: -1, unidade: -1 };

test('expandirPorCor cria um item por cor com preco', () => {
    const itens = C.expandirPorCor({
        linhas: [COLUNAS_COR, ['AC123', 'Ponteira', '10,00', '12,00', '9,50']],
        cabecalhoIndice: 0, mapa: MAPA_COR, colunasCor: [2, 3, 4], colunas: COLUNAS_COR,
        tipo: 'material', aba: 'Cor Metal'
    });
    assert.strictEqual(itens.length, 3);
    assert.strictEqual(itens[0].codigo, 'AC123-DOURADO');
    assert.strictEqual(itens[0].nome, 'Ponteira (DOURADO)');
    assert.strictEqual(itens[0].preco_custo, 10);
    assert.strictEqual(itens[2].codigo, 'AC123-BRANCO');
    assert.strictEqual(itens[2].preco_custo, 9.5);
});

test('expandirPorCor pula a cor sem preco naquela linha', () => {
    const itens = C.expandirPorCor({
        linhas: [COLUNAS_COR, ['AC123', 'Ponteira', '10,00', '--', '']],
        cabecalhoIndice: 0, mapa: MAPA_COR, colunasCor: [2, 3, 4], colunas: COLUNAS_COR,
        tipo: 'material', aba: 'Cor Metal'
    });
    assert.strictEqual(itens.length, 1);
    assert.strictEqual(itens[0].codigo, 'AC123-DOURADO');
});

test('expandirPorCor ignora linhas que nao sao produto', () => {
    const itens = C.expandirPorCor({
        linhas: [COLUNAS_COR, ['OBSERVACAO SOLTA'], [], ['AC1', 'Real', '5,00', '', '']],
        cabecalhoIndice: 0, mapa: MAPA_COR, colunasCor: [2, 3, 4], colunas: COLUNAS_COR,
        tipo: 'material', aba: 'Cor Metal'
    });
    assert.strictEqual(itens.length, 1);
    assert.strictEqual(itens[0].codigo, 'AC1-DOURADO');
});

test('expandirPorCor mantem o aviso de promocional', () => {
    const itens = C.expandirPorCor({
        linhas: [COLUNAS_COR, ['*AC9', 'Promo', '5,00', '', '']],
        cabecalhoIndice: 0, mapa: MAPA_COR, colunasCor: [2, 3, 4], colunas: COLUNAS_COR,
        tipo: 'material', aba: 'Cor Metal'
    });
    assert.strictEqual(itens[0].codigo, 'AC9-DOURADO');
    assert.strictEqual(itens[0].promocional, true);
    assert.ok(itens[0].avisos.some(a => /promo/i.test(a)));
});

// ─────────────────────────────────────────────────────────────────────────────
// Regressao da correcao final (review de branch inteira).
// Cada bloco abaixo falha contra o codigo anterior a esta rodada.
// ─────────────────────────────────────────────────────────────────────────────

// Fragmentos de texto extraidos do PDF real do fornecedor com o proprio
// pdf.js, versionados em tests/fixtures para a suite ser auto-contida.
const FRAGMENTOS_PDF = path.join(__dirname, 'fixtures', 'pdf-fragmentos-reais.json');

function itemParaAplicar(extra) {
    return Object.assign({
        aba: 'Teste', linha: 1, codigo: 'AC1', nome: 'Linho', largura: null,
        largura_ilegivel: false, preco_custo: 100, unidade: null, tipo: 'tecido',
        promocional: false, avisos: [], problema: null
    }, extra || {});
}

// ── C3: largura ilegivel nunca vira 2,80 em silencio ─────────────────────────

test('C3: motivoLarguraIlegivel separa celula vazia de celula ilegivel', () => {
    for (const vazio of ['', null, undefined, '   ']) {
        assert.strictEqual(C.motivoLarguraIlegivel(vazio), null,
            `celula vazia ${JSON.stringify(vazio)} nao tem motivo`);
    }
    for (const ilegivel of ['2,65/2,70', '1,40/2,80', 'ate 3,00', '-', 'R$ 2,80', -5]) {
        const motivo = C.motivoLarguraIlegivel(ilegivel);
        assert.ok(motivo && motivo.length > 0,
            `celula ${JSON.stringify(ilegivel)} precisa de um motivo escrito`);
        assert.match(motivo, /largura/i);
    }
    assert.strictEqual(C.motivoLarguraIlegivel('2,80'), null, 'largura lida nao tem motivo');
});

test('C3: montarItens avisa quando a largura tinha conteudo ilegivel', () => {
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['1031', 'Voil amassado', '', '2,65/2,70', '8,89'],
            ['1032', 'Voil sem largura', '', '', '9,90']
        ],
        cabecalhoIndice: 0, mapa: MAPA_TECIDO, tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens[0].largura, null);
    assert.strictEqual(itens[0].largura_ilegivel, true, 'a celula tinha conteudo e nao pôde ser lida');
    assert.ok(itens[0].avisos.some(a => /2,65\/2,70/.test(a)), 'o aviso precisa citar a celula');
    assert.strictEqual(itens[1].largura_ilegivel, false, 'celula vazia nao e ilegivel');
    assert.strictEqual(itens[1].avisos.length, 0);
});

test('C3: aplicarImportacao nao aplica 2,80 quando a largura era ilegivel', () => {
    const r = C.aplicarImportacao({
        decisoes: [
            { item: itemParaAplicar({ codigo: 'ILEG', nome: 'Ilegivel', largura: null, largura_ilegivel: true }), existente: null, markup: 0, acao: 'criar' },
            { item: itemParaAplicar({ codigo: 'VAZIA', nome: 'Vazia', largura: null, largura_ilegivel: false }), existente: null, markup: 0, acao: 'criar' }
        ],
        catalogo: [], materiais: [], fornecedor: null, agora: 900000
    });
    const ilegivel = r.catalogo.find(t => t.referencia === 'ILEG');
    const vazia = r.catalogo.find(t => t.referencia === 'VAZIA');
    assert.notStrictEqual(ilegivel.largura_rolo, 2.8, 'largura ilegivel nao pode virar 2,80 calado');
    assert.strictEqual(ilegivel.largura_rolo, null);
    assert.strictEqual(vazia.largura_rolo, 2.8, 'celula vazia continua usando o padrao de 2,80');
});

test('C3: o codigo 1031 real de Promocionais-Book 06 chega avisado, nao com 2,80', () => {
    const { abas } = lerXlsx(PLANILHA);
    const dados = abas['Promocionais-Book 06'];
    const cab = C.detectarCabecalho(dados);
    const itens = C.montarItens({
        linhas: dados, cabecalhoIndice: cab.indice, mapa: C.sugerirMapeamento(cab.colunas),
        tipo: 'tecido', aba: 'Promocionais-Book 06'
    });
    const it = itens.find(i => i.codigo === '1031');
    assert.ok(it, 'o codigo 1031 precisa existir');
    assert.strictEqual(it.largura, null);
    assert.strictEqual(it.largura_ilegivel, true);
    assert.ok(it.avisos.some(a => /2,65\/2,70/.test(a)), 'a celula "2,65/2,70" precisa gerar aviso visivel');

    const r = C.aplicarImportacao({
        decisoes: [{ item: it, existente: null, markup: 80, acao: 'criar' }],
        catalogo: [], materiais: [], fornecedor: { id: 7, nome: 'RC' }, agora: 901000
    });
    assert.notStrictEqual(r.catalogo[0].largura_rolo, 2.8,
        'o 1031 nao pode ser gravado como rolo de 2,80 m');
});

// ── I4 + PARKED: linha com preco mas sem codigo OU sem nome nao some ──────────

test('I4: linha com preco e so codigo entra com problema, em vez de sumir', () => {
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['1031', '', '', '2,65', '8,89']
        ],
        cabecalhoIndice: 0, mapa: MAPA_TECIDO, tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens.length, 1, 'a linha nao pode sumir calada');
    assert.strictEqual(itens[0].codigo, '1031');
    assert.ok(itens[0].problema, 'precisa chegar a conferencia com problema preenchido');
    assert.match(itens[0].problema, /nome/i);
});

test('I4: linha com preco e so nome entra com problema', () => {
    const itens = C.montarItens({
        linhas: [
            ['CÓD.', 'DESCRIÇÃO', '', 'QUANT.', 'PREÇO'],
            ['', 'PACOTE C/ 100 RODIZIO ZINCADO', '', 'CENTO', '27,80']
        ],
        cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: -1, preco: 4, unidade: -1 },
        tipo: 'material', aba: 'Teste'
    });
    assert.strictEqual(itens.length, 1);
    assert.strictEqual(itens[0].nome, 'PACOTE C/ 100 RODIZIO ZINCADO');
    assert.ok(itens[0].problema);
    assert.match(itens[0].problema, /c[óo]digo/i);
});

test('I4: linha sem codigo, sem nome e sem preco continua descartada', () => {
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE'],
            ['', '', '', '', ''],
            ['MODELO WAVE PLUS NAO ACOMPANHA A ENTRETELA'],
            [],
            ['', '', '', '2,80', ''],
            ['AC1', 'Produto real', '', '2,80', '10,00']
        ],
        cabecalhoIndice: 0, mapa: MAPA_TECIDO, tipo: 'tecido', aba: 'Teste'
    });
    assert.strictEqual(itens.length, 1, 'so o produto real entra; ruido de formatacao continua fora');
    assert.strictEqual(itens[0].codigo, 'AC1');
});

test('I4: a linha 51 de Trilhos (codigo mesclado) passa a aparecer marcada com problema', () => {
    const { abas } = lerXlsx(PLANILHA);
    const dados = abas['Trilhos'];
    const cab = C.detectarCabecalho(dados);
    const itens = C.montarItens({
        linhas: dados, cabecalhoIndice: cab.indice, mapa: C.sugerirMapeamento(cab.colunas),
        tipo: 'material', aba: 'Trilhos'
    });
    const l51 = itens.find(i => i.linha === 50);
    assert.ok(l51, 'PACOTE C/ 100 RODIZIO ZINCADO nao pode sumir da conferencia');
    assert.strictEqual(l51.nome, 'PACOTE C/ 100 RODIZIO ZINCADO');
    assert.strictEqual(l51.preco_custo, 27.8);
    assert.ok(l51.problema, 'precisa chegar desmarcada, com o motivo escrito');
});

test('I4: 1031 e as DUAS linhas 1037 da pagina 2 do PDF real aparecem', () => {
    const frag = require(FRAGMENTOS_PDF);
    const pagina2 = frag.paginas.find(p => p.pagina === 2);
    assert.ok(pagina2, 'o fragmento da pagina 2 precisa existir');
    const linhas = C.agruparLinhasPdf(pagina2.fragmentos);
    const cab = C.detectarCabecalho(linhas);
    const itens = C.montarItens({
        linhas, cabecalhoIndice: cab.indice, mapa: C.sugerirMapeamento(cab.colunas),
        tipo: 'tecido', aba: 'Página 2'
    });

    const c1031 = itens.filter(i => i.codigo === '1031');
    assert.strictEqual(c1031.length, 1, 'o 1031 do PDF nao pode sumir');
    assert.ok(c1031[0].problema, 'ele chega com problema porque a descricao ficou noutra linha');

    const c1037 = itens.filter(i => i.codigo === '1037');
    assert.strictEqual(c1037.length, 2, 'o PDF tem DUAS linhas 1037, como o Excel');
    const precos = c1037.map(i => i.preco_custo).sort((a, b) => a - b);
    assert.deepStrictEqual(precos, [7.28, 11.6], 'as duas 1037 do PDF sao de R$ 7,28 e R$ 11,60');
});

test('PARKED L143: "CÓD." com ponto e reconhecido como cabecalho no meio da aba', () => {
    const linhas = [
        ['CÓD.', 'DESCRIÇÃO', 'PREÇO'],
        ['AC1', 'Produto um', '10,00'],
        ['CÓD.', 'DESCRIÇÃO', 'VALOR'],      // cabecalho repetido, layout diferente
        ['AC2', 'Produto dois', '20,00']
    ];
    const itens = C.montarItens({
        linhas, cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: -1, preco: 2, unidade: -1 },
        tipo: 'material', aba: 'Trilhos'
    });
    assert.deepStrictEqual(itens.map(i => i.codigo), ['AC1', 'AC2'],
        'a linha "CÓD." e cabecalho, nunca produto');
    assert.strictEqual(itens[0].problema, null);
    assert.match(itens[1].problema, /layout/i, 'depois do cabecalho diferente, avisa mudanca de layout');
});

test('PARKED L143: REF001 e CODIGO123 continuam sendo produto, nao cabecalho', () => {
    const itens = C.montarItens({
        linhas: [
            ['CÓD.', 'DESCRIÇÃO', 'PREÇO'],
            ['REF001', 'Trilho um', '10,00'],
            ['CODIGO123', 'Trilho dois', '20,00'],
            ['COD-99', 'Trilho tres', '30,00']
        ],
        cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: -1, preco: 2, unidade: -1 },
        tipo: 'material', aba: 'Trilhos'
    });
    assert.deepStrictEqual(itens.map(i => i.codigo), ['REF001', 'CODIGO123', 'COD-99']);
    assert.ok(itens.every(i => i.problema === null), 'nenhum aviso de layout deve disparar aqui');
});

// ── I1: codigo existente sob o outro tipo e conflito, e o resumo nunca mente ──

test('I1: codigo de material que ja existe como tecido vira conflito', () => {
    const catalogo = [{ id: 1, referencia: 'AC019', nome: 'Voil AC019', preco_custo: 10, preco: 18, fornecedor_id: 7 }];
    const item = itemParaAplicar({ codigo: 'AC019', nome: 'Trilho ultra', tipo: 'material' });

    const g = C.classificar({ itens: [item], catalogo, materiais: [], fornecedorId: 7 });
    assert.strictEqual(g.conflitos.length, 1, 'mesmo codigo sob outro tipo e conflito');
    assert.strictEqual(g.atualizados.length, 0, 'nunca pode virar atualizacao');
    assert.match(g.conflitos[0].motivo, /tecido/i);

    const r = C.resolverAcao(item, catalogo, []);
    assert.strictEqual(r.acao, 'conflito');
    assert.ok(r.motivo);
});

test('I1: aplicarImportacao contabiliza TODA decisao no resumo', () => {
    const catalogo = [{ id: 1, referencia: 'AC019', nome: 'Voil AC019', preco_custo: 10, preco: 18, fornecedor_id: 7 }];
    const item = itemParaAplicar({ codigo: 'AC019', nome: 'Trilho ultra', tipo: 'material' });
    const acao = C.resolverAcao(item, catalogo, []);
    const decisoes = [{ item, existente: acao.existente, markup: 80, acao: acao.acao, motivo: acao.motivo }];

    const r = C.aplicarImportacao({
        decisoes, catalogo, materiais: [], fornecedor: { id: 7, nome: 'RC' }, agora: 902000
    });
    const soma = r.resumo.criados + r.resumo.atualizados + r.resumo.ignorados;
    assert.strictEqual(soma, decisoes.length, 'criados + atualizados + ignorados tem de fechar com as decisoes');
    assert.strictEqual(r.resumo.ignorados, 1);
    assert.strictEqual(r.naoAplicadas.length, 1, 'o motivo de nao ter sido aplicada precisa voltar');
    assert.match(r.naoAplicadas[0].motivo, /AC019/);
});

test('I1: atualizar cujo registro nao esta na lista conta como ignorado, nao some', () => {
    const decisoes = [{
        item: itemParaAplicar({ codigo: 'SUM1', tipo: 'tecido' }),
        existente: { id: 12345, referencia: 'SUM1', nome: 'Fantasma' },
        markup: 80, acao: 'atualizar'
    }];
    const r = C.aplicarImportacao({ decisoes, catalogo: [], materiais: [], fornecedor: null, agora: 903000 });
    const soma = r.resumo.criados + r.resumo.atualizados + r.resumo.ignorados;
    assert.strictEqual(soma, 1);
    assert.strictEqual(r.resumo.ignorados, 1);
    assert.strictEqual(r.naoAplicadas.length, 1);
});

// ── I2: a unidade so e escrita quando a tabela realmente informou uma ─────────

test('I2: sem coluna de unidade mapeada o item nao afirma unidade nenhuma', () => {
    const itens = C.montarItens({
        linhas: [
            ['CÓD.', 'DESCRIÇÃO', 'PREÇO'],
            ['TR1', 'Trilho', '25,00']
        ],
        cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: -1, preco: 2, unidade: -1 },
        tipo: 'material', aba: 'Trilhos'
    });
    assert.strictEqual(itens[0].unidade, null, 'sem coluna mapeada nao da para saber a unidade');
});

test('I2: valor de unidade nao reconhecido vira aviso, nao "un" calado', () => {
    const itens = C.montarItens({
        linhas: [
            ['CÓD.', 'DESCRIÇÃO', 'QUANT.', 'PREÇO'],
            ['AC010', 'Pacote c/ 1000 rodizio', 'MIL', '259,00']
        ],
        cabecalhoIndice: 0, mapa: { codigo: 0, nome: 1, largura: -1, preco: 3, unidade: 2 },
        tipo: 'material', aba: 'Trilhos'
    });
    assert.strictEqual(itens[0].unidade, null, '"MIL" nao pode virar "un" em silencio');
    assert.ok(itens[0].avisos.some(a => /MIL/.test(a)), 'o valor nao reconhecido precisa aparecer na conferencia');
});

test('I2: atualizar material sem unidade informada preserva a unidade do registro', () => {
    const materiais = [{
        id: 1, referencia: 'AC010', nome: 'Pacote', preco_custo: 200, preco: 360,
        unidade: 'cx', estoque_atual: 42, min_estoque: 5, fornecedor_id: 7, fornecedor_nome: 'RC'
    }];
    const r = C.aplicarImportacao({
        decisoes: [{
            item: itemParaAplicar({ codigo: 'AC010', nome: 'Pacote', tipo: 'material', unidade: null, preco_custo: 259 }),
            existente: materiais[0], markup: 80, acao: 'atualizar'
        }],
        catalogo: [], materiais, fornecedor: { id: 7, nome: 'RC' }, agora: 904000
    });
    const m = r.materiais[0];
    assert.strictEqual(m.unidade, 'cx', 'a unidade ajustada a mao nao pode voltar para "un"');
    assert.strictEqual(m.estoque_atual, 42, 'o importador nunca toca no estoque');
    assert.strictEqual(m.min_estoque, 5);
    assert.strictEqual(m.preco_custo, 259);
});

test('I2: atualizar material COM unidade informada escreve a unidade nova', () => {
    const materiais = [{
        id: 1, referencia: 'AC010', nome: 'Pacote', preco_custo: 200, preco: 360,
        unidade: 'cx', estoque_atual: 42, min_estoque: 5, fornecedor_id: 7, fornecedor_nome: 'RC'
    }];
    const r = C.aplicarImportacao({
        decisoes: [{
            item: itemParaAplicar({ codigo: 'AC010', nome: 'Pacote', tipo: 'material', unidade: 'm', preco_custo: 259 }),
            existente: materiais[0], markup: 80, acao: 'atualizar'
        }],
        catalogo: [], materiais, fornecedor: { id: 7, nome: 'RC' }, agora: 905000
    });
    assert.strictEqual(r.materiais[0].unidade, 'm');
});

test('I2: criar material sem unidade informada cai no padrao "un"', () => {
    const r = C.aplicarImportacao({
        decisoes: [{
            item: itemParaAplicar({ codigo: 'NOVO1', nome: 'Novo', tipo: 'material', unidade: null }),
            existente: null, markup: 0, acao: 'criar'
        }],
        catalogo: [], materiais: [], fornecedor: null, agora: 906000
    });
    assert.strictEqual(r.materiais[0].unidade, 'un');
});

// ── I3: nome repetido dentro do proprio lote ─────────────────────────────────

test('I3: validarDecisoes pega nome repetido DENTRO do lote', () => {
    const decisoes = ['VUD01', 'VUD01D', 'VUD01DD'].map(codigo => ({
        item: itemParaAplicar({ codigo, nome: 'VARAO WAVE 28MM', tipo: 'material' }),
        existente: null, markup: 0, acao: 'criar'
    }));
    const erros = C.validarDecisoes(decisoes, [], []);
    assert.strictEqual(erros.length, 1, 'tres codigos com o mesmo nome tem de ser um erro');
    assert.match(erros[0], /VARAO WAVE 28MM/);
    assert.match(erros[0], /VUD01DD/);
});

test('I3: nome igual sob o MESMO codigo nao vira erro de nome (o de codigo ja cobre)', () => {
    const decisoes = [
        { item: itemParaAplicar({ codigo: 'VUD01', nome: 'VARAO WAVE 28MM', tipo: 'material' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemParaAplicar({ codigo: 'VUD01', nome: 'VARAO WAVE 28MM', tipo: 'material' }), existente: null, markup: 0, acao: 'criar' }
    ];
    const erros = C.validarDecisoes(decisoes, [], []);
    assert.strictEqual(erros.length, 1, 'so o erro de codigo repetido');
    assert.match(erros[0], /c[óo]digo/i);
});

test('I3: nomes iguais sob tipos diferentes nao colidem', () => {
    const decisoes = [
        { item: itemParaAplicar({ codigo: 'T1', nome: 'Wave', tipo: 'tecido' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemParaAplicar({ codigo: 'M1', nome: 'Wave', tipo: 'material' }), existente: null, markup: 0, acao: 'criar' }
    ];
    assert.deepStrictEqual(C.validarDecisoes(decisoes, [], []), []);
});

test('I3: nomeLivre acrescenta um sufixo legivel ate o nome ficar livre', () => {
    assert.strictEqual(C.nomeLivre('VARAO WAVE 28MM', new Set()), 'VARAO WAVE 28MM');
    const ocupados = new Set(['varao wave 28mm']);
    assert.strictEqual(C.nomeLivre('VARAO WAVE 28MM', ocupados), 'VARAO WAVE 28MM (2)');
    ocupados.add('varao wave 28mm (2)');
    assert.strictEqual(C.nomeLivre('VARAO WAVE 28MM', ocupados), 'VARAO WAVE 28MM (3)');
    assert.strictEqual(C.nomeLivre('  Linho  ', new Set()), 'Linho', 'normaliza a base');
    assert.ok(C.nomeLivre('', new Set()).length > 0, 'nao devolve nome vazio');
});

test('I3: diferenciar codigo E nome faz o lote passar em validarDecisoes', () => {
    const nomes = new Set();
    const decisoes = ['VUD01', 'VUD01D', 'VUD01DD'].map(codigo => {
        const nome = C.nomeLivre('VARAO WAVE 28MM', nomes);
        nomes.add(nome.toLowerCase());
        return {
            item: itemParaAplicar({ codigo, nome, tipo: 'material' }),
            existente: null, markup: 0, acao: 'criar'
        };
    });
    assert.deepStrictEqual(C.validarDecisoes(decisoes, [], []), []);
});

// ── C2: desfazer cirurgico, sem devolver estoque velho ───────────────────────

test('C2: desfazerImportacao remove os criados e nao toca no resto', () => {
    const materiais = [
        { id: 1, referencia: 'VELHO', nome: 'Velho', preco_custo: 5, preco: 9, unidade: 'm', estoque_atual: 70, min_estoque: 2 },
        { id: 2, referencia: 'NOVO', nome: 'Novo', preco_custo: 10, preco: 18, unidade: 'un', estoque_atual: 0, min_estoque: 0 }
    ];
    const r = C.desfazerImportacao({
        catalogo: [], materiais,
        mudancas: { criados: [{ tipo: 'material', id: 2 }], atualizados: [] }
    });
    assert.strictEqual(r.materiais.length, 1);
    assert.strictEqual(r.materiais[0].id, 1);
    assert.strictEqual(r.materiais[0].estoque_atual, 70, 'o saldo do registro que ficou nao muda');
    assert.strictEqual(r.resumo.removidos, 1);
});

test('C2: desfazerImportacao devolve SO os campos do importador e preserva o estoque', () => {
    const materiais = [{
        id: 1, referencia: 'AC010', nome: 'Pacote NOVO', preco_custo: 259, preco: 466.2,
        unidade: 'un', estoque_atual: 137, min_estoque: 5, imagem: 'foto',
        fornecedor_id: 7, fornecedor_nome: 'RC'
    }];
    const r = C.desfazerImportacao({
        catalogo: [], materiais,
        mudancas: {
            criados: [],
            atualizados: [{
                tipo: 'material', id: 1,
                antes: { referencia: 'AC010', nome: 'Pacote', preco_custo: 200, preco: 360, unidade: 'cx', fornecedor_id: 7, fornecedor_nome: 'RC' }
            }]
        }
    });
    const m = r.materiais[0];
    assert.strictEqual(m.nome, 'Pacote');
    assert.strictEqual(m.preco_custo, 200);
    assert.strictEqual(m.preco, 360);
    assert.strictEqual(m.unidade, 'cx');
    assert.strictEqual(m.estoque_atual, 137, 'desfazer NUNCA pode devolver saldo de estoque velho');
    assert.strictEqual(m.min_estoque, 5);
    assert.strictEqual(m.imagem, 'foto');
    assert.strictEqual(m.id, 1);
    assert.strictEqual(r.resumo.revertidos, 1);
});

test('C2: desfazer nao apaga um item criado que ja movimentou estoque', () => {
    const materiais = [{ id: 2, referencia: 'NOVO', nome: 'Novo', preco_custo: 10, preco: 18, unidade: 'un', estoque_atual: 12, min_estoque: 0 }];
    const r = C.desfazerImportacao({
        catalogo: [], materiais,
        mudancas: { criados: [{ tipo: 'material', id: 2 }], atualizados: [] }
    });
    assert.strictEqual(r.materiais.length, 1, 'apagar deixaria saldo orfao');
    assert.strictEqual(r.resumo.mantidos, 1);
    assert.strictEqual(r.resumo.removidos, 0);
});

test('C2: desfazer ignora em silencio o que ja nao existe, sem quebrar', () => {
    const r = C.desfazerImportacao({
        catalogo: [], materiais: [],
        mudancas: {
            criados: [{ tipo: 'material', id: 99 }],
            atualizados: [{ tipo: 'tecido', id: 98, antes: { nome: 'X' } }]
        }
    });
    assert.strictEqual(r.resumo.sumidos, 2);
    assert.strictEqual(r.resumo.removidos, 0);
    assert.strictEqual(r.resumo.revertidos, 0);
});

test('C2: aplicarImportacao devolve as mudancas necessarias para desfazer', () => {
    const catalogo = [{ id: 1, referencia: 'AC1', nome: 'Linho', preco_custo: 100, preco: 180, largura_rolo: 2.8, min_estoque: 5, imagem: 'foto', fornecedor_id: 7, fornecedor_nome: 'RC' }];
    const r = C.aplicarImportacao({
        decisoes: [
            { item: itemParaAplicar({ codigo: 'AC1', nome: 'Linho novo', preco_custo: 120, largura: 2.9 }), existente: catalogo[0], markup: 80, acao: 'atualizar' },
            { item: itemParaAplicar({ codigo: 'AC2', nome: 'Voil', preco_custo: 50, largura: 3 }), existente: null, markup: 80, acao: 'criar' }
        ],
        catalogo, materiais: [], fornecedor: { id: 7, nome: 'RC' }, agora: 907000
    });
    assert.strictEqual(r.mudancas.criados.length, 1);
    assert.strictEqual(r.mudancas.atualizados.length, 1);
    assert.strictEqual(r.mudancas.atualizados[0].antes.nome, 'Linho');
    assert.strictEqual(r.mudancas.atualizados[0].antes.preco_custo, 100);
    assert.ok(!('estoque_atual' in r.mudancas.atualizados[0].antes), 'o snapshot nunca guarda estoque');
    assert.ok(!('min_estoque' in r.mudancas.atualizados[0].antes), 'nem estoque minimo');
    assert.ok(!('imagem' in r.mudancas.atualizados[0].antes), 'nem imagem');

    // e o ciclo fecha: desfazer volta ao estado original
    const d = C.desfazerImportacao({ catalogo: r.catalogo, materiais: r.materiais, mudancas: r.mudancas });
    assert.strictEqual(d.catalogo.length, 1);
    assert.deepStrictEqual(
        { nome: d.catalogo[0].nome, preco_custo: d.catalogo[0].preco_custo, preco: d.catalogo[0].preco, largura_rolo: d.catalogo[0].largura_rolo },
        { nome: 'Linho', preco_custo: 100, preco: 180, largura_rolo: 2.8 }
    );
    assert.strictEqual(d.catalogo[0].min_estoque, 5);
    assert.strictEqual(d.catalogo[0].imagem, 'foto');
});

// ── Regressao de contagem contra os arquivos reais ───────────────────────────

test('REGRESSAO: Book 10 continua dando 38 itens com os mesmos codigos, larguras e precos', () => {
    const { abas } = lerXlsx(PLANILHA);
    const dados = abas['Book 10'];
    const cab = C.detectarCabecalho(dados);
    const itens = C.montarItens({
        linhas: dados, cabecalhoIndice: cab.indice, mapa: C.sugerirMapeamento(cab.colunas),
        tipo: 'tecido', aba: 'Book 10'
    });
    assert.strictEqual(itens.length, 38);
    assert.strictEqual(itens.filter(i => i.problema).length, 0, 'nenhum item do Book 10 pode virar problema');
    assert.ok(itens.every(i => i.largura !== null), 'toda largura do Book 10 e legivel');
    assert.ok(itens.every(i => i.preco_custo > 0));
    assert.strictEqual(itens[0].codigo, '10001');
    assert.strictEqual(itens[0].largura, 1.4);
    assert.strictEqual(itens[0].preco_custo, 83.65);
});

test('REGRESSAO: Cor Metal com colunasCor [3..8] continua dando 235 itens sem codigo repetido', () => {
    const { abas } = lerXlsx(PLANILHA);
    const dados = abas['Cor Metal'];
    const cab = C.detectarCabecalho(dados);
    const itens = C.expandirPorCor({
        linhas: dados, cabecalhoIndice: cab.indice, mapa: C.sugerirMapeamento(cab.colunas),
        colunasCor: [3, 4, 5, 6, 7, 8], colunas: cab.colunas, tipo: 'material', aba: 'Cor Metal'
    });
    assert.strictEqual(itens.length, 235);
    const codigos = itens.map(i => i.codigo);
    assert.strictEqual(new Set(codigos).size, 235, 'nenhum codigo repetido depois da expansao por cor');
});

// ── lerColados: colar direto da planilha ─────────────────────────────────────

test('lerColados le o exemplo real do usuario (tabs, coluna vazia no meio)', () => {
    const texto = [
        '12003\tRUSTICO FLAME\t\t3,00\t19,39\t18,42',
        '12004\tRUSTICO FLAME PRIME\t\t3,00\t40,95\t38,90',
        '12005\tJACQUARD PARIS\t\t2,80\t50,06\t47,67',
        '12006\tJACQUARD LYON\t\t2,80\t50,06\t47,67'
    ].join('\n');
    const r = C.lerColados(texto);
    assert.deepStrictEqual(r.ordem, ['Dados colados']);
    const linhas = r.abas['Dados colados'];
    assert.strictEqual(linhas.length, 4);
    linhas.forEach(l => assert.strictEqual(l.length, 6, 'cada linha deve ter 6 colunas'));
    assert.strictEqual(linhas[0][0], '12003');
    assert.strictEqual(linhas[0][1], 'RUSTICO FLAME');
    assert.strictEqual(linhas[0][2], '', 'coluna 2 (indice) deve ficar vazia, preservada');
    assert.strictEqual(linhas[0][3], '3,00');
    assert.strictEqual(linhas[0][4], '19,39');
    assert.strictEqual(linhas[0][5], '18,42');
    assert.strictEqual(linhas[2][1], 'JACQUARD PARIS');
});

test('lerColados aceita \\r\\n e \\n misturados', () => {
    const r = C.lerColados('A1\tNome1\r\nA2\tNome2\n');
    assert.strictEqual(r.abas['Dados colados'].length, 2);
    assert.deepStrictEqual(r.abas['Dados colados'][0], ['A1', 'Nome1']);
    assert.deepStrictEqual(r.abas['Dados colados'][1], ['A2', 'Nome2']);
});

test('lerColados descarta linhas vazias so no final, preserva vazia no meio', () => {
    const r = C.lerColados('A1\tNome1\n\nA2\tNome2\n\n\n');
    const linhas = r.abas['Dados colados'];
    assert.strictEqual(linhas.length, 3, 'a ultima linha vazia (e as seguintes) somem, a do meio fica');
    assert.deepStrictEqual(linhas[0], ['A1', 'Nome1']);
    assert.deepStrictEqual(linhas[1], ['', '']); // linha vazia do meio, preenchida ate a largura
    assert.deepStrictEqual(linhas[2], ['A2', 'Nome2']);
});

test('lerColados cai para 2+ espacos quando a maioria das linhas nao tem tab', () => {
    const texto = 'A1   Nome Um   3,00\nA2   Nome Dois   4,00';
    const r = C.lerColados(texto);
    const linhas = r.abas['Dados colados'];
    assert.deepStrictEqual(linhas[0], ['A1', 'Nome Um', '3,00']);
    assert.deepStrictEqual(linhas[1], ['A2', 'Nome Dois', '4,00']);
});

test('lerColados devolve vazio para texto vazio ou so espacos', () => {
    assert.deepStrictEqual(C.lerColados(''), { ordem: [], abas: {} });
    assert.deepStrictEqual(C.lerColados('   \n   \n'), { ordem: [], abas: {} });
    assert.deepStrictEqual(C.lerColados(null), { ordem: [], abas: {} });
    assert.deepStrictEqual(C.lerColados(undefined), { ordem: [], abas: {} });
});

test('lerColados preenche linhas curtas ate a largura da mais larga', () => {
    const r = C.lerColados('A1\tNome1\t10,00\nA2\tNome2');
    const linhas = r.abas['Dados colados'];
    assert.strictEqual(linhas[0].length, 3);
    assert.strictEqual(linhas[1].length, 3);
    assert.strictEqual(linhas[1][2], '');
});

// ── validarDecisoesDetalhado: mensagens com a linha culpada ──────────────────

test('validarDecisoesDetalhado aponta o codigo do codigo repetido no lote', () => {
    const decisoes = [
        { item: itemDeTeste({ codigo: 'A1', nome: 'Um' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'A1', nome: 'Dois' }), existente: null, markup: 0, acao: 'criar' }
    ];
    const detalhado = C.validarDecisoesDetalhado(decisoes, [], []);
    assert.strictEqual(detalhado.length, 1);
    assert.strictEqual(detalhado[0].codigo, 'A1');
    assert.match(detalhado[0].mensagem, /A1/);
    // validarDecisoes continua devolvendo so as mensagens, na mesma ordem
    assert.deepStrictEqual(C.validarDecisoes(decisoes, [], []), detalhado.map(e => e.mensagem));
});

test('validarDecisoesDetalhado aponta o nome do nome repetido no lote', () => {
    const decisoes = [
        { item: itemDeTeste({ codigo: 'A1', nome: 'Voil', tipo: 'tecido' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'A2', nome: 'Voil', tipo: 'tecido' }), existente: null, markup: 0, acao: 'criar' }
    ];
    const detalhado = C.validarDecisoesDetalhado(decisoes, [], []);
    assert.strictEqual(detalhado.length, 1);
    assert.strictEqual(detalhado[0].nome, 'Voil');
    assert.strictEqual(detalhado[0].codigo, null);
    assert.match(detalhado[0].mensagem, /Voil/);
});

test('validarDecisoesDetalhado aponta codigo e nome do item que colide com o banco', () => {
    const catalogo = [{ id: 1, referencia: 'ZZ9', nome: 'Linho', preco_custo: 90, preco: 162, fornecedor_id: 7 }];
    const decisoes = [{ item: itemDeTeste({ codigo: 'A1', nome: 'Linho' }), existente: null, markup: 0, acao: 'criar' }];
    const detalhado = C.validarDecisoesDetalhado(decisoes, catalogo, []);
    assert.strictEqual(detalhado.length, 1);
    assert.strictEqual(detalhado[0].codigo, 'A1');
    assert.strictEqual(detalhado[0].nome, 'Linho');
});

test('validarDecisoesDetalhado devolve lista vazia para um lote limpo', () => {
    const decisoes = [
        { item: itemDeTeste({ codigo: 'A1', nome: 'Um' }), existente: null, markup: 0, acao: 'criar' },
        { item: itemDeTeste({ codigo: 'A2', nome: 'Dois' }), existente: null, markup: 0, acao: 'criar' }
    ];
    assert.deepStrictEqual(C.validarDecisoesDetalhado(decisoes, [], []), []);
});

// ─────────────────────────────────────────────────────────────────────────────
// "Preco por peca": alternativa a coluna de preco. Marcar uma coluna como
// preco_peca faz ELA valer como custo, no lugar da coluna de preco.
// ─────────────────────────────────────────────────────────────────────────────

const LINHAS_CORTE_PECA = [
    ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE', 'PEÇA'],
    ['10001', 'TRICÔ HERA', '', '1,40', '83,65', '79,47'],
    ['10003', 'TRICÔ PERSEU', '', '1,45', '78,90', '75,14']
];

test('sem preco_peca, o custo sai da coluna de preco', () => {
    const itens = C.montarItens({
        linhas: LINHAS_CORTE_PECA, cabecalhoIndice: 0,
        mapa: { codigo: 0, nome: 1, largura: 3, preco: 4, unidade: -1 },
        tipo: 'tecido', aba: 'T'
    });
    assert.strictEqual(itens.length, 2);
    assert.strictEqual(itens[0].preco_custo, 83.65);
    assert.ok(!itens[0].avisos.some(a => /peça/i.test(a)));
});

test('com preco_peca, o custo sai dela e nao da coluna de preco', () => {
    const itens = C.montarItens({
        linhas: LINHAS_CORTE_PECA, cabecalhoIndice: 0,
        mapa: { codigo: 0, nome: 1, largura: 3, preco: -1, preco_peca: 5, unidade: -1 },
        tipo: 'tecido', aba: 'T'
    });
    assert.strictEqual(itens.length, 2);
    assert.strictEqual(itens[0].preco_custo, 79.47);
    assert.strictEqual(itens[1].preco_custo, 75.14);
    assert.ok(itens[0].avisos.some(a => /peça/i.test(a)),
        'o item precisa avisar que o custo veio do preço por peça');
});

// Tecido e material divergem aqui de proposito. O preco de venda do TECIDO
// sai do metro cortado, que e' como ele e' vendido; o material continua na
// regra antiga, em que a peca manda.
test('tecido: com as duas colunas mapeadas, o custo sai do CORTE', () => {
    const itens = C.montarItens({
        linhas: LINHAS_CORTE_PECA, cabecalhoIndice: 0,
        mapa: { codigo: 0, nome: 1, largura: 3, preco: 4, preco_peca: 5, unidade: -1 },
        tipo: 'tecido', aba: 'T'
    });
    assert.strictEqual(itens[0].preco_custo, 83.65);
    assert.strictEqual(itens[1].preco_custo, 78.90);
    assert.ok(!itens[0].avisos.some(a => /peça/i.test(a)),
        'com o corte mandando nao ha o que avisar sobre a peca');
});

test('material: com as duas colunas mapeadas, o custo continua saindo da PECA', () => {
    const itens = C.montarItens({
        linhas: LINHAS_CORTE_PECA, cabecalhoIndice: 0,
        mapa: { codigo: 0, nome: 1, preco: 4, preco_peca: 5, unidade: -1 },
        tipo: 'material', aba: 'M'
    });
    assert.strictEqual(itens[0].preco_custo, 79.47);
});

test('tecido: os dois valores da tabela ficam gravados, mande quem mandar', () => {
    const itens = C.montarItens({
        linhas: LINHAS_CORTE_PECA, cabecalhoIndice: 0,
        mapa: { codigo: 0, nome: 1, largura: 3, preco: 4, preco_peca: 5, unidade: -1 },
        tipo: 'tecido', aba: 'T'
    });
    assert.strictEqual(itens[0].preco_corte, 83.65);
    assert.strictEqual(itens[0].preco_peca, 79.47);
});

test('tecido: so com a coluna de peca, o custo sai dela e avisa', () => {
    const itens = C.montarItens({
        linhas: LINHAS_CORTE_PECA, cabecalhoIndice: 0,
        mapa: { codigo: 0, nome: 1, largura: 3, preco: -1, preco_peca: 5, unidade: -1 },
        tipo: 'tecido', aba: 'T'
    });
    assert.strictEqual(itens[0].preco_custo, 79.47);
    assert.ok(itens[0].avisos.some(a => /peça/i.test(a)),
        'sem coluna de corte, o usuario precisa saber de onde veio o custo');
});

test('linha sem codigo mas com preco por peca vira pendencia, nao sumico', () => {
    const itens = C.montarItens({
        linhas: [
            ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE', 'PEÇA'],
            ['', 'SEM CODIGO', '', '1,40', '83,65', '79,47']
        ],
        cabecalhoIndice: 0,
        mapa: { codigo: 0, nome: 1, largura: 3, preco: -1, preco_peca: 5, unidade: -1 },
        tipo: 'tecido', aba: 'T'
    });
    assert.strictEqual(itens.length, 1);
    assert.ok(itens[0].problema, 'deveria chegar marcada como pendencia');
});

test('sem nenhuma coluna de preco, o item fica com problema', () => {
    const itens = C.montarItens({
        linhas: LINHAS_CORTE_PECA, cabecalhoIndice: 0,
        mapa: { codigo: 0, nome: 1, largura: 3, preco: -1, unidade: -1 },
        tipo: 'tecido', aba: 'T'
    });
    assert.strictEqual(itens.length, 2);
    assert.strictEqual(itens[0].preco_custo, null);
    assert.match(itens[0].problema, /pre[çc]o/i);
});

// ─────────────────────────────────────────────────────────────────────────
// Regime de estoque escolhido no passo 1
// ─────────────────────────────────────────────────────────────────────────

test('estoqueInfinito marca os itens criados, tecido e material', () => {
    const r = C.aplicarImportacao({
        decisoes: [
            { item: itemDeTeste({ codigo: 'T1', nome: 'Tecido um', tipo: 'tecido', preco_custo: 10 }), existente: null, markup: 0, acao: 'criar' },
            { item: itemDeTeste({ codigo: 'M1', nome: 'Material um', tipo: 'material', preco_custo: 10, largura: null }), existente: null, markup: 0, acao: 'criar' }
        ],
        catalogo: [], materiais: [], fornecedor: null, estoqueInfinito: true, agora: 7000
    });
    assert.strictEqual(r.catalogo[0].estoque_infinito, true);
    assert.strictEqual(r.materiais[0].estoque_infinito, true);
});

test('sem a opcao, o item nasce com controle de estoque normal', () => {
    const r = C.aplicarImportacao({
        decisoes: [{ item: itemDeTeste({ codigo: 'T1', nome: 'Tecido um', preco_custo: 10 }), existente: null, markup: 0, acao: 'criar' }],
        catalogo: [], materiais: [], fornecedor: null, agora: 7000
    });
    assert.strictEqual(r.catalogo[0].estoque_infinito, false);
});

test('atualizar aplica o regime de estoque desta importacao ao item alcancado', () => {
    const catalogo = [{
        id: 1, referencia: 'T1', nome: 'Tecido um', preco_custo: 100, preco: 180,
        largura_rolo: 2.8, min_estoque: 10, estoque_infinito: false
    }];
    const r = C.aplicarImportacao({
        decisoes: [{
            item: itemDeTeste({ codigo: 'T1', nome: 'Tecido um', preco_custo: 120 }),
            existente: catalogo[0], markup: 50, acao: 'atualizar'
        }],
        catalogo, materiais: [], fornecedor: null, estoqueInfinito: true, agora: 7000
    });
    assert.strictEqual(r.catalogo[0].estoque_infinito, true);
});

test('item fora da importacao nao muda de regime', () => {
    const catalogo = [
        { id: 1, referencia: 'T1', nome: 'Tecido um', preco_custo: 100, preco: 180, largura_rolo: 2.8, estoque_infinito: false },
        { id: 2, referencia: 'OUTRO', nome: 'Nao mexido', preco_custo: 50, preco: 90, largura_rolo: 2.8, estoque_infinito: false }
    ];
    const r = C.aplicarImportacao({
        decisoes: [{
            item: itemDeTeste({ codigo: 'T1', nome: 'Tecido um', preco_custo: 120 }),
            existente: catalogo[0], markup: 50, acao: 'atualizar'
        }],
        catalogo, materiais: [], fornecedor: null, estoqueInfinito: true, agora: 7000
    });
    const intocado = r.catalogo.find(c => c.referencia === 'OUTRO');
    assert.strictEqual(intocado.estoque_infinito, false, 'quem ficou fora da tabela nao vira infinito');
});

test('desfazer devolve o regime de estoque anterior', () => {
    const catalogo = [{
        id: 1, referencia: 'T1', nome: 'Tecido um', preco_custo: 100, preco: 180,
        largura_rolo: 2.8, estoque_infinito: false
    }];
    const ap = C.aplicarImportacao({
        decisoes: [{
            item: itemDeTeste({ codigo: 'T1', nome: 'Tecido um', preco_custo: 120 }),
            existente: catalogo[0], markup: 50, acao: 'atualizar'
        }],
        catalogo, materiais: [], fornecedor: null, estoqueInfinito: true, agora: 7000
    });
    assert.strictEqual(ap.catalogo[0].estoque_infinito, true);

    const des = C.desfazerImportacao({
        catalogo: ap.catalogo, materiais: ap.materiais, mudancas: ap.mudancas
    });
    assert.strictEqual(des.catalogo[0].estoque_infinito, false, 'o desfazer precisa devolver o regime antigo');
});

test('desfazer apaga a flag de um item que nao a tinha antes', () => {
    const catalogo = [{ id: 1, referencia: 'T1', nome: 'Tecido um', preco_custo: 100, preco: 180, largura_rolo: 2.8 }];
    const ap = C.aplicarImportacao({
        decisoes: [{
            item: itemDeTeste({ codigo: 'T1', nome: 'Tecido um', preco_custo: 120 }),
            existente: catalogo[0], markup: 50, acao: 'atualizar'
        }],
        catalogo, materiais: [], fornecedor: null, estoqueInfinito: true, agora: 7000
    });
    const des = C.desfazerImportacao({ catalogo: ap.catalogo, materiais: ap.materiais, mudancas: ap.mudancas });
    assert.ok(!('estoque_infinito' in des.catalogo[0]), 'campo que nao existia antes deve sumir no desfazer');
});

test('montarPerfil guarda as duas escolhas do passo 1', () => {
    const p = C.montarPerfil({ id: 1, nome: 'RC', fornecedorId: 7, markupPadrao: 30, margemModo: 'item', estoqueModo: 'infinito' });
    assert.strictEqual(p.margem_modo, 'item');
    assert.strictEqual(p.estoque_modo, 'infinito');
    assert.strictEqual(p.markup_padrao, 30);
});

test('montarPerfil cai no padrao quando as escolhas nao vem', () => {
    const p = C.montarPerfil({ id: 1, nome: 'RC', fornecedorId: 7 });
    assert.strictEqual(p.margem_modo, 'total');
    assert.strictEqual(p.estoque_modo, 'ajustar');
});

// ─────────────────────────────────────────────────────────────────────────
// Kits prontos
// ─────────────────────────────────────────────────────────────────────────

const COLADO_KIT = [
    'CODIGO\tNOME\tMEDIDA\tPRECO',
    '5501\tKIT TRILHO SUICO\t1,00 a 1,50 m\t189,00',
    '5502\tKIT TRILHO SUICO\t1,51 a 2,00 m\t219,00'
].join('\n');

function itensDoColado(texto) {
    const p = C.lerColados(texto);
    const linhas = p.abas['Dados colados'];
    const cab = C.detectarCabecalho(linhas);
    const mapa = C.sugerirMapeamentoKit(cab.colunas);
    return { itens: C.montarItensKit({ linhas, mapa, inicio: cab.indice + 1 }), mapa, cab };
}

test('sugerirMapeamentoKit reconhece codigo, nome, medida e preco', () => {
    const { mapa } = itensDoColado(COLADO_KIT);
    assert.deepStrictEqual(mapa, { codigo: 0, nome: 1, preco: 3, medida: 2, descricao: -1 });
});

test('"Descricao" sozinha vale como nome do kit', () => {
    const mapa = C.sugerirMapeamentoKit(['REF', 'DESCRIÇÃO', 'VALOR']);
    assert.strictEqual(mapa.nome, 1, 'sem outra coluna de nome, a descricao assume');
    assert.strictEqual(mapa.descricao, -1);
});

test('com NOME e OBSERVACAO, cada uma fica no seu papel', () => {
    const mapa = C.sugerirMapeamentoKit(['REF', 'NOME', 'OBSERVAÇÃO', 'PREÇO']);
    assert.strictEqual(mapa.nome, 1);
    assert.strictEqual(mapa.descricao, 2);
});

test('montarItensKit le medida como texto, do jeito que veio', () => {
    const { itens } = itensDoColado(COLADO_KIT);
    assert.strictEqual(itens.length, 2);
    assert.strictEqual(itens[0].codigo, '5501');
    assert.strictEqual(itens[0].nome, 'KIT TRILHO SUICO');
    assert.strictEqual(itens[0].medida, '1,00 a 1,50 m');
    assert.strictEqual(itens[0].preco_custo, 189);
    assert.strictEqual(itens[0].problema, null);
});

test('falta de campo obrigatorio vira problema, nao sumico', () => {
    const { itens } = itensDoColado('CODIGO\tNOME\tPRECO\n\tSEM CODIGO\t10,00\n5502\t\t20,00\n5503\tSEM PRECO\t');
    assert.strictEqual(itens.length, 3, 'as tres linhas precisam aparecer');
    assert.match(itens[0].problema, /código/);
    assert.match(itens[1].problema, /nome/);
    assert.match(itens[2].problema, /preço/);
});

test('linha sem nenhum dos tres campos e separador, nao erro', () => {
    const { itens } = itensDoColado('CODIGO\tNOME\tPRECO\n5501\tKIT A\t10,00\n\t\t\n5502\tKIT B\t20,00');
    assert.strictEqual(itens.length, 2);
});

test('classificarKits separa novos, atualizados e conflitos', () => {
    const { itens } = itensDoColado(COLADO_KIT);
    const kits = [{ id: 1, tipo: 'pronto', referencia: '5502', nome: 'KIT ANTIGO', preco_custo: 100, preco: 180 }];
    const r = C.classificarKits({ itens, kits, catalogo: [], materiais: [] });
    assert.strictEqual(r.novos.length, 1);
    assert.strictEqual(r.novos[0].item.codigo, '5501');
    assert.strictEqual(r.atualizados.length, 1);
    assert.strictEqual(r.atualizados[0].existente.id, 1);
    assert.strictEqual(r.conflitos.length, 0);
});

test('codigo que ja e de material ou tecido vira conflito', () => {
    const { itens } = itensDoColado(COLADO_KIT);
    const r = C.classificarKits({
        itens, kits: [],
        catalogo: [{ id: 9, referencia: '5501', nome: 'LINHO BELGA' }],
        materiais: [{ id: 8, referencia: '5502', nome: 'PONTEIRA' }]
    });
    assert.strictEqual(r.novos.length, 0);
    assert.strictEqual(r.conflitos.length, 2);
    assert.match(r.conflitos[0].motivo, /um tecido/);
    assert.match(r.conflitos[1].motivo, /um material/);
});

test('codigo de kit de MONTAGEM tambem e conflito, nao atualizacao', () => {
    const { itens } = itensDoColado(COLADO_KIT);
    const kits = [{ id: 1, nome: 'Kit Cortina Sala', referencia: '5501', itens: [{ materialId: 3, quantidade: 2 }] }];
    const r = C.classificarKits({ itens, kits, catalogo: [], materiais: [] });
    assert.strictEqual(r.atualizados.length, 0);
    assert.strictEqual(r.conflitos.length, 1);
    assert.match(r.conflitos[0].motivo, /kit de montagem/);
});

test('codigo repetido dentro da mesma tabela vira conflito', () => {
    const { itens } = itensDoColado('CODIGO\tNOME\tPRECO\n5501\tKIT A\t10,00\n5501\tKIT B\t20,00');
    const r = C.classificarKits({ itens, kits: [], catalogo: [], materiais: [] });
    assert.strictEqual(r.novos.length, 1, 'a primeira passa');
    assert.strictEqual(r.conflitos.length, 1, 'a segunda e barrada');
    assert.match(r.conflitos[0].motivo, /mais de uma vez/);
});

test('aplicarImportacaoKits cria kit pronto com preco de venda pelo markup', () => {
    const { itens } = itensDoColado(COLADO_KIT);
    const r = C.aplicarImportacaoKits({
        decisoes: itens.map(item => ({ item, existente: null, markup: 40, acao: 'criar' })),
        kits: [], fornecedor: { id: 7, nome: 'RC' }, agora: 5000
    });
    assert.strictEqual(r.kits.length, 2);
    const k = r.kits[0];
    assert.strictEqual(k.tipo, 'pronto');
    assert.strictEqual(k.referencia, '5501');
    assert.strictEqual(k.medida, '1,00 a 1,50 m');
    assert.strictEqual(k.preco_custo, 189);
    assert.strictEqual(k.preco, 264.6, '189 vezes 1,40');
    assert.strictEqual(k.estoque_atual, 0);
    assert.strictEqual(k.estoque_infinito, false);
    assert.strictEqual(k.fornecedor_nome, 'RC');
    assert.deepStrictEqual(k.itens, [], 'kit pronto nao tem componentes');
    assert.deepStrictEqual(r.resumo, { criados: 2, atualizados: 0, ignorados: 0 });
});

test('estoqueInfinito marca os kits criados', () => {
    const { itens } = itensDoColado(COLADO_KIT);
    const r = C.aplicarImportacaoKits({
        decisoes: itens.map(item => ({ item, existente: null, markup: 0, acao: 'criar' })),
        kits: [], fornecedor: null, estoqueInfinito: true, agora: 5000
    });
    assert.ok(r.kits.every(k => k.estoque_infinito === true));
});

test('atualizar um kit preserva o saldo e nao apaga campo opcional em branco', () => {
    const kits = [{
        id: 1, tipo: 'pronto', referencia: '5501', nome: 'KIT VELHO',
        descricao: 'anotacao antiga', medida: '1,00 a 1,50 m',
        preco_custo: 100, preco: 180, estoque_atual: 7, itens: []
    }];
    const { itens } = itensDoColado('CODIGO\tNOME\tPRECO\n5501\tKIT NOVO\t200,00');
    const r = C.aplicarImportacaoKits({
        decisoes: [{ item: itens[0], existente: kits[0], markup: 50, acao: 'atualizar' }],
        kits, fornecedor: null, agora: 5000
    });
    const k = r.kits[0];
    assert.strictEqual(k.nome, 'KIT NOVO');
    assert.strictEqual(k.preco_custo, 200);
    assert.strictEqual(k.preco, 300);
    assert.strictEqual(k.estoque_atual, 7, 'o saldo nao pode ser zerado por uma atualizacao de preco');
    assert.strictEqual(k.medida, '1,00 a 1,50 m', 'medida em branco na tabela nao apaga a que existia');
    assert.strictEqual(k.descricao, 'anotacao antiga');
    assert.deepStrictEqual(r.resumo, { criados: 0, atualizados: 1, ignorados: 0 });
});

test('desfazer remove os kits criados e devolve os atualizados', () => {
    const kits = [{ id: 1, tipo: 'pronto', referencia: '5502', nome: 'ANTIGO', preco_custo: 100, preco: 180, estoque_atual: 0, itens: [] }];
    const { itens } = itensDoColado(COLADO_KIT);
    const ap = C.aplicarImportacaoKits({
        decisoes: [
            { item: itens[0], existente: null, markup: 40, acao: 'criar' },
            { item: itens[1], existente: kits[0], markup: 40, acao: 'atualizar' }
        ],
        kits, fornecedor: null, agora: 5000
    });
    assert.strictEqual(ap.kits.length, 2);

    const des = C.desfazerImportacaoKits({ kits: ap.kits, mudancas: ap.mudancas });
    assert.strictEqual(des.kits.length, 1, 'o criado sai');
    assert.strictEqual(des.kits[0].nome, 'ANTIGO', 'o atualizado volta ao que era');
    assert.strictEqual(des.kits[0].preco_custo, 100);
    assert.deepStrictEqual(des.resumo, { removidos: 1, revertidos: 1, sumidos: 0, mantidos: 0 });
});

test('desfazer mantem o kit criado que ja tem saldo', () => {
    const { itens } = itensDoColado(COLADO_KIT);
    const ap = C.aplicarImportacaoKits({
        decisoes: [{ item: itens[0], existente: null, markup: 0, acao: 'criar' }],
        kits: [], fornecedor: null, agora: 5000
    });
    ap.kits[0].estoque_atual = 4;   // usuario deu entrada depois de importar
    const des = C.desfazerImportacaoKits({ kits: ap.kits, mudancas: ap.mudancas });
    assert.strictEqual(des.kits.length, 1, 'apagar deixaria saldo orfao');
    assert.strictEqual(des.resumo.mantidos, 1);
});

// ─── Persianas ──────────────────────────────────────────────────────────

const CAB_PERS = ['Cód.', 'Descrição', 'Modelo', 'Unid.', 'Valor m²', 'Mín. cobrança', 'Largura máx.', 'Altura máx.'];

function itensPers(linhas, colunas) {
    const mapa = C.sugerirMapeamentoPersiana(colunas || CAB_PERS);
    return C.montarItensPersiana({ linhas, mapa, inicio: 0 });
}

test('persiana: sugestao de papeis com cabecalhos variados', () => {
    const m = C.sugerirMapeamentoPersiana(CAB_PERS);
    assert.deepStrictEqual(m, { codigo: 0, nome: 1, modelo: 2, cor: -1, unidade: 3, preco: 4, area_minima: 5, largura_max: 6, altura_max: 7 });
    const m2 = C.sugerirMapeamentoPersiana(['SKU', 'Produto', 'Tipo', 'Custo', 'Área mínima']);
    assert.strictEqual(m2.codigo, 0);
    assert.strictEqual(m2.nome, 1);
    assert.strictEqual(m2.modelo, 2);
    assert.strictEqual(m2.preco, 3);
    assert.strictEqual(m2.area_minima, 4);
    assert.strictEqual(m2.unidade, -1);
});

test('persiana: sugerirTipoAba so olha o nome da aba; tecido e material seguem como antes', () => {
    assert.strictEqual(C.sugerirTipoAba('Persianas 2026', ['COD', 'PRECO']), 'persiana');
    assert.strictEqual(C.sugerirTipoAba('Persianas Rolô', ['COD', 'DESCRIÇÃO', 'PREÇO']), 'persiana');
    assert.strictEqual(C.sugerirTipoAba('Acessorios Persiana', ['CÓD', 'DESCRIÇÃO', 'UN', 'PREÇO']), 'material');
    assert.strictEqual(C.sugerirTipoAba('Kit Persiana', ['CÓD', 'DESCRIÇÃO', 'PREÇO']), 'material');
    assert.strictEqual(C.sugerirTipoAba('Plan1', ['COD', 'DESCRIÇÃO', 'ÁREA MÍNIMA', 'VALOR']), 'material');
    assert.strictEqual(C.sugerirTipoAba('Tecidos', ['COD', 'DESCRIÇÃO', 'Largura', 'Área mínima', 'CORTE']), 'tecido');
    assert.strictEqual(C.sugerirTipoAba('Tecidos', ['COD', 'DESCRIÇÃO', 'LARGURA', 'Metragem mínima de cobrança']), 'tecido');
    assert.strictEqual(C.sugerirTipoAba('Tecidos', ['COD', 'DESCRIÇÃO', 'UN', 'Metragem mínima de cobrança']), 'material');
    assert.strictEqual(C.sugerirTipoAba('Book 10', ['CODIGO', 'DESCRIÇÃO', '', 'LARGURA', 'CORTE']), 'tecido');
    assert.strictEqual(C.sugerirTipoAba('Trilhos', ['CÓD', 'DESCRIÇÃO', 'CORES', 'PREÇO']), 'material');
});

test('persiana: le a linha completa e usa m2 como unidade', () => {
    const [a, b] = itensPers([
        ['rl-01', 'Blackout Cinza', 'Rolô', 'm2', 'R$ 120,50', '0,50 m²', '2,80', '3'],
        ['rm-02', 'Linho', 'Romana', '', '150', '', '', '']
    ]);
    assert.strictEqual(a.codigo, 'RL-01');
    assert.strictEqual(a.modelo, 'Rolô');
    assert.strictEqual(a.nome, 'BLACKOUT CINZA');
    assert.strictEqual(a.unidade, 'm²');
    assert.strictEqual(a.preco_custo, 120.5);
    assert.strictEqual(a.area_minima, 0.5);
    assert.strictEqual(a.largura_max, 2.8);
    assert.strictEqual(a.altura_max, 3);
    assert.strictEqual(a.problema, null);
    assert.strictEqual(b.unidade, 'm²', 'unidade vazia vale m²');
    assert.strictEqual(b.area_minima, null, 'limite nao configurado fica null');
    assert.strictEqual(b.problema, null);
});

test('persiana: unidade que nao e m2 vira problema', () => {
    const [a, b, c] = itensPers([
        ['A1', 'X', 'Rolô', 'un', '100', '', '', ''],
        ['A2', 'Y', 'Rolô', 'm', '100', '', '', ''],
        ['A3', 'Z', 'Rolô', 'Metro quadrado', '100', '', '', '']
    ]);
    assert.match(a.problema, /Persiana é cobrada por m²/);
    assert.match(b.problema, /Persiana é cobrada por m²/);
    assert.strictEqual(c.problema, null);
});

test('persiana: falta de codigo, modelo, nome ou custo e limite ilegivel viram problema', () => {
    const [a, b, c] = itensPers([
        ['', 'X', 'Rolô', '', '100', '', '', ''],
        ['A2', 'Y', '', '', '0', '', '', ''],
        ['A3', 'Z', 'Rolô', '', '100', 'abc', '', '']
    ]);
    assert.match(a.problema, /código/);
    assert.match(b.problema, /modelo/);
    assert.match(b.problema, /custo por m²/);
    assert.match(c.problema, /Área mínima/);
    assert.strictEqual(a.preco_custo, 100);
    assert.strictEqual(b.preco_custo, null);
});

test('persiana: linha totalmente vazia e ignorada', () => {
    const itens = itensPers([['', '', '', '', '', '', '', ''], ['A1', 'X', 'Rolô', '', '10', '', '', '']]);
    assert.strictEqual(itens.length, 1);
});

test('persiana: codigos ocupados contam as quatro categorias', () => {
    const idx = C.indexarCodigosOcupados([{ referencia: 'K1' }], [{ referencia: 'T1' }], [{ referencia: 'M1' }], [{ referencia: 'P1' }]);
    assert.strictEqual(idx.get('K1').tipo, 'kit');
    assert.strictEqual(idx.get('T1').tipo, 'tecido');
    assert.strictEqual(idx.get('M1').tipo, 'material');
    assert.strictEqual(idx.get('P1').tipo, 'persiana');
    // sem o quarto argumento o resultado e o de sempre
    assert.strictEqual(C.indexarCodigosOcupados([{ referencia: 'K1' }], [], []).size, 1);
});

test('persiana: classificacao em novos, atualizados, conflitos e problemas', () => {
    const itens = itensPers([
        ['P1', 'Blackout', 'Rolô', '', '100', '', '', ''],
        ['P2', 'Linho', 'Romana', '', '100', '', '', ''],
        ['T1', 'Outro', 'Rolô', '', '100', '', '', ''],
        ['P3', 'Novo', 'Vertical', '', '100', '', '', ''],
        ['P3', 'Repetido', 'Vertical', '', '100', '', '', ''],
        ['P4', 'Sem', 'Rolô', 'un', '100', '', '', ''],
        ['P5', 'Cortina Z', 'celular', '', '100', '', '', '']
    ]);
    const r = C.classificarPersianas({
        itens,
        persianas: [{ id: 1, referencia: 'P1', nome: 'Blackout', modelo: 'Rolô', cor: '', fornecedor_id: 7 }, { id: 2, referencia: 'P2', nome: 'Linho', modelo: 'Romana', fornecedor_id: 9 }, { id: 3, referencia: 'P6', nome: 'cortina z', modelo: 'Celular', cor: '' }],
        catalogo: [{ id: 5, referencia: 'T1', nome: 'Tecido' }], materiais: [], kits: [],
        fornecedorId: 7
    });
    assert.deepStrictEqual(r.atualizados.map(e => e.item.codigo), ['P1']);
    assert.deepStrictEqual(r.novos.map(e => e.item.codigo), ['P3']);
    assert.deepStrictEqual(r.problemas.map(e => e.item.codigo), ['P4']);
    const motivos = r.conflitos.map(e => e.item.codigo + ': ' + e.motivo).join('\n');
    assert.match(motivos, /P2: .*outro fornecedor/);
    assert.match(motivos, /T1: .*tecido/);
    assert.match(motivos, /P3: .*mais de uma vez/);
    assert.match(motivos, /P5: .*já é usado pelo código P6/);
});

test('persiana: kit com codigo de persiana existente vira conflito, e sem persianas nada muda', () => {
    const itens = C.montarItensKit({ linhas: [['P1', 'KIT X', '100']], mapa: { codigo: 0, nome: 1, preco: 2, medida: -1, descricao: -1 }, inicio: 0 });
    const com = C.classificarKits({ itens, kits: [], catalogo: [], materiais: [], persianas: [{ referencia: 'P1', nome: 'Persiana' }] });
    assert.strictEqual(com.conflitos.length, 1);
    assert.match(com.conflitos[0].motivo, /uma persiana/);
    const sem = C.classificarKits({ itens, kits: [], catalogo: [], materiais: [] });
    assert.strictEqual(sem.novos.length, 1);
});

test('persiana: aplicar cria e atualiza sem mexer em saldo, foto e limites ausentes', () => {
    const existente = { id: 1, referencia: 'P1', modelo: 'Rolô', nome: 'Antigo', cor: 'Branco', colecao: 'X', unidade: 'm²', preco_custo: 80, preco: 120,
        area_minima: 1, largura_max: 2, altura_max: 3, fornecedor_id: 3, fornecedor_nome: 'Velho', imagem: 'data:foto', estoque_atual: 6, min_estoque: 2, estoque_infinito: false };
    const itens = itensPers([
        ['P1', 'Novo nome', 'Romana', '', '100', '', '', '2,5'],
        ['P9', 'Criada', 'Vertical', 'm²', '200', '0,6', '', '']
    ]);
    const r = C.aplicarImportacaoPersianas({
        decisoes: [
            { item: itens[0], existente, markup: 50, acao: 'atualizar' },
            { item: itens[1], existente: null, markup: 50, acao: 'criar' }
        ],
        persianas: [existente], fornecedor: { id: 7, nome: 'RC' }, estoqueInfinito: false, agora: 5000
    });
    assert.deepStrictEqual(r.resumo, { criados: 1, atualizados: 1, ignorados: 0 });
    const a = r.persianas[0];
    assert.strictEqual(a.nome, 'NOVO NOME', 'importado em maiusculas');
    assert.strictEqual(a.modelo, 'ROMANA');
    assert.strictEqual(a.preco_custo, 100);
    assert.strictEqual(a.preco, 150);
    assert.strictEqual(a.estoque_atual, 6);
    assert.strictEqual(a.imagem, 'data:foto');
    assert.strictEqual(a.cor, '');
    assert.strictEqual(a.area_minima, 1, 'limite em branco na tabela nao apaga');
    assert.strictEqual(a.altura_max, 2.5);
    assert.strictEqual(a.fornecedor_nome, 'RC');
    const n = r.persianas[1];
    assert.strictEqual(n.referencia, 'P9');
    assert.strictEqual(n.nome, 'CRIADA');
    assert.strictEqual(n.modelo, 'VERTICAL');
    assert.strictEqual(n.unidade, 'm²');
    assert.strictEqual(n.preco, 300);
    assert.strictEqual(n.area_minima, 0.6);
    assert.strictEqual(n.largura_max, null);
    assert.strictEqual(n.estoque_atual, 0);
    assert.strictEqual(n.estoque_infinito, false);
    assert.strictEqual(n.fornecedor_id, 7);
    assert.strictEqual(existente.nome, 'Antigo', 'a lista original nao e alterada');
});

test('persiana: estoque infinito escolhido na importacao vale para as persianas gravadas', () => {
    const itens = itensPers([['P9', 'Criada', 'Vertical', '', '200', '', '', '']]);
    const r = C.aplicarImportacaoPersianas({ decisoes: [{ item: itens[0], existente: null, markup: 0, acao: 'criar' }], persianas: [], estoqueInfinito: true, agora: 1 });
    assert.strictEqual(r.persianas[0].estoque_infinito, true);
    assert.strictEqual(r.persianas[0].estoque_atual, 0);
});

test('persiana: desfazer remove as criadas, reverte as atualizadas e mantem a que tem saldo', () => {
    const existente = { id: 1, referencia: 'P1', modelo: 'Rolô', nome: 'Antigo', unidade: 'm²', preco_custo: 80, preco: 120, area_minima: 1, estoque_atual: 6 };
    const itens = itensPers([
        ['P1', 'Novo nome', 'Romana', '', '100', '0,7', '', ''],
        ['P8', 'A', 'Rolô', '', '10', '', '', ''],
        ['P9', 'B', 'Rolô', '', '10', '', '', '']
    ]);
    const ap2 = C.aplicarImportacaoPersianas({
        decisoes: [
            { item: itens[0], existente, markup: 50, acao: 'atualizar' },
            { item: itens[1], existente: null, markup: 0, acao: 'criar' },
            { item: itens[2], existente: null, markup: 0, acao: 'criar' }
        ],
        persianas: [existente], agora: 5000
    });
    ap2.persianas.find(p => p.referencia === 'P9').estoque_atual = 3;
    const des = C.desfazerImportacaoPersianas({ persianas: ap2.persianas, mudancas: ap2.mudancas });
    assert.deepStrictEqual(des.resumo, { removidos: 1, revertidos: 1, sumidos: 0, mantidos: 1 });
    assert.deepStrictEqual(des.persianas.map(p => p.referencia).sort(), ['P1', 'P9']);
    const p1 = des.persianas.find(p => p.referencia === 'P1');
    assert.strictEqual(p1.nome, 'Antigo');
    assert.strictEqual(p1.preco, 120);
    assert.strictEqual(p1.area_minima, 1);
    assert.strictEqual(p1.estoque_atual, 6);
});

test('persiana: Largura/Altura simples nao viram limite; so com max, limite ou fabricacao', () => {
    const m = C.sugerirMapeamentoPersiana(['Cod', 'Produto', 'Tipo', 'Custo', 'Largura', 'Altura']);
    assert.strictEqual(m.largura_max, -1);
    assert.strictEqual(m.altura_max, -1);
    const m2 = C.sugerirMapeamentoPersiana(['Cod', 'Produto', 'Tipo', 'Custo', 'Largura máxima (cm)', 'Altura limite', 'Cor']);
    assert.strictEqual(m2.largura_max, 4);
    assert.strictEqual(m2.altura_max, 5);
    assert.strictEqual(m2.cor, 6);
    const m3 = C.sugerirMapeamentoPersiana(['Cod', 'Produto', 'Tipo', 'Custo', 'Larg. de fabricação']);
    assert.strictEqual(m3.largura_max, 4);
});

test('persiana: limites em cm e mm dividem pelo cabecalho; sem unidade acima de 20 m e problema', () => {
    const base = { codigo: 0, nome: 1, modelo: 2, preco: 3, largura_max: 4, altura_max: 5 };
    const ler = (cab, lin) => C.montarItensPersiana({ linhas: [cab, lin], mapa: base, inicio: 1 })[0];
    const cm = ler(['Cod', 'Produto', 'Modelo', 'Custo', 'Largura máx. (cm)', 'Altura máx. (mm)'], ['A1', 'Blackout', 'Rolô', '100', '280', '3000']);
    assert.strictEqual(cm.largura_max, 2.8);
    assert.strictEqual(cm.altura_max, 3);
    assert.strictEqual(cm.problema, null);
    const m = ler(['Cod', 'Produto', 'Modelo', 'Custo', 'Largura máx.', 'Altura máx.'], ['A1', 'Blackout', 'Rolô', '100', '2,8', '3']);
    assert.strictEqual(m.largura_max, 2.8);
    assert.strictEqual(m.problema, null);
    const alto = ler(['Cod', 'Produto', 'Modelo', 'Custo', 'Largura máx.', 'Altura máx.'], ['A1', 'Blackout', 'Rolô', '100', '250', '3']);
    assert.match(alto.problema, /Limite de fabricação acima de 20 m — confira se está em cm/);
    assert.strictEqual(alto.largura_max, null);
    const r = C.classificarPersianas({ itens: [alto], persianas: [], kits: [], catalogo: [], materiais: [] });
    assert.strictEqual(r.problemas.length, 1);
    assert.strictEqual(r.novos.length, 0);
});

test('persiana: a cor da planilha vai para o fim do nome (maiusculas), cor fica vazia e a chave e nome+modelo', () => {
    const mapa = { codigo: 0, nome: 1, modelo: 2, cor: 3, preco: 4 };
    const linhas = [['P1', 'Blackout', 'Rolô', 'Branco', '100'], ['P2', 'Blackout', 'Rolô', 'Cinza', '100'], ['P3', 'Blackout', 'Rolô', 'Cinza', '100'], ['P4', 'Linho', 'Rolô', '', '90']];
    const itens = C.montarItensPersiana({ linhas, mapa, inicio: 0 });
    assert.deepStrictEqual(itens.map(i => i.nome), ['BLACKOUT BRANCO', 'BLACKOUT CINZA', 'BLACKOUT CINZA', 'LINHO']);
    assert.deepStrictEqual(itens.map(i => i.cor), ['', '', '', '']);
    const r = C.classificarPersianas({ itens, persianas: [], kits: [], catalogo: [], materiais: [] });
    assert.deepStrictEqual(r.novos.map(e => e.item.codigo), ['P1', 'P2', 'P4']);
    assert.deepStrictEqual(r.conflitos.map(e => e.item.codigo), ['P3']);
    const ap = C.aplicarImportacaoPersianas({ decisoes: r.novos.map(e => ({ item: e.item, existente: null, markup: 0, acao: 'criar' })), persianas: [], agora: 1 });
    assert.deepStrictEqual(ap.persianas.map(p => [p.nome, p.cor]), [['BLACKOUT BRANCO', ''], ['BLACKOUT CINZA', ''], ['LINHO', '']]);
    // existente ja migrado com o mesmo nome conflita; cor diferente nao
    const ex = [{ id: 1, referencia: 'X', nome: 'BLACKOUT BRANCO', modelo: 'ROLÔ', cor: '' }];
    const r2 = C.classificarPersianas({ itens: C.montarItensPersiana({ linhas: [linhas[0], linhas[1]], mapa, inicio: 0 }), persianas: ex, kits: [], catalogo: [], materiais: [] });
    assert.deepStrictEqual(r2.novos.map(e => e.item.codigo), ['P2']);
    assert.deepStrictEqual(r2.conflitos.map(e => e.item.codigo), ['P1']);
});

test('persiana: reimportar por codigo uma persiana ja migrada nao tira a cor do nome nem a repete', () => {
    const mapa = { codigo: 0, nome: 1, modelo: 2, cor: 3, preco: 4 };
    const existente = { id: 1, referencia: 'P1', nome: 'ROLÔ BLACKOUT CINZA', modelo: 'ROLÔ', cor: '', preco_custo: 50, preco: 60 };
    const [a, b] = C.montarItensPersiana({ linhas: [['P1', 'Rolô Blackout', 'Rolô', 'Cinza', '100'], ['P1', 'Rolô Blackout Cinza', 'Rolô', 'cinza', '100']], mapa, inicio: 0 });
    assert.strictEqual(a.nome, 'ROLÔ BLACKOUT CINZA');
    assert.strictEqual(b.nome, 'ROLÔ BLACKOUT CINZA');
    const ap = C.aplicarImportacaoPersianas({ decisoes: [{ item: a, existente, markup: 0, acao: 'atualizar' }], persianas: [existente], agora: 1 });
    assert.strictEqual(ap.persianas[0].nome, 'ROLÔ BLACKOUT CINZA');
    assert.strictEqual(ap.persianas[0].cor, '');
});

test('persiana: reimportar sem cor por codigo mantem o nome que ja tem a cor; nome diferente troca', () => {
    const mapa = { codigo: 0, nome: 1, modelo: 2, preco: 3 };
    const existente = () => ({ id: 1, referencia: 'P1', nome: 'ROLÔ BLACKOUT CINZA', modelo: 'ROLÔ', cor: '', preco_custo: 50, preco: 60 });
    const aplicar = nome => {
        const ex = existente();
        const [it] = C.montarItensPersiana({ linhas: [['P1', nome, 'Rolô', '100']], mapa, inicio: 0 });
        return C.aplicarImportacaoPersianas({ decisoes: [{ item: it, existente: ex, markup: 0, acao: 'atualizar' }], persianas: [ex], agora: 1 }).persianas[0].nome;
    };
    assert.strictEqual(aplicar('Rolô Blackout'), 'ROLÔ BLACKOUT CINZA');
    assert.strictEqual(aplicar('ROLO BLACKOUT  Cinza'), 'ROLO BLACKOUT CINZA');
    assert.strictEqual(aplicar('Rolô Tela Solar'), 'ROLÔ TELA SOLAR');
});
