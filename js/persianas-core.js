'use strict';
// Nucleo da categoria Persianas (vendida por m2): normaliza e valida o cadastro.
// So funcoes puras — sem DOM, sem db, sem localStorage — para rodar em `node --test`.
(function (raiz) {

    // A unidade de cobranca da persiana e sempre m2; nao ha outra.
    const UNIDADE = 'm²';

    // Sugestoes do campo "Modelo": o dono pode digitar qualquer outro.
    const MODELOS_PADRAO = ['Rolô', 'Romana', 'Horizontal', 'Vertical', 'Double Vision', 'Painel', 'Celular', 'Outro'];

    function texto(v) { return v === null || v === undefined ? '' : String(v).trim(); }

    // Nome, codigo e modelo da persiana ficam em MAIUSCULAS.
    function maiusculo(v) { return texto(v).toLocaleUpperCase('pt-BR'); }

    // Numero digitado (aceita virgula decimal). Vazio ou ilegivel = null.
    function numero(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        const n = Number(String(v).trim().replace(',', '.'));
        return String(v).trim() === '' || !isFinite(n) ? null : n;
    }

    // Campo opcional de limite (area minima, largura/altura maximas): so vale
    // quando configurado e maior que zero; o resto vira "nao configurado".
    function limite(v) {
        const n = numero(v);
        return n !== null && n > 0 ? n : null;
    }

    function dinheiro(v) {
        const n = numero(v);
        return n !== null && n >= 0 ? Math.round(n * 100) / 100 : 0;
    }

    function saldo(v) {
        const n = numero(v);
        return n !== null && n >= 0 ? Math.round(n * 1000) / 1000 : 0;
    }

    // Registro no formato gravado em db.persianas. Nao inventa valor: limite nao
    // configurado fica null, e a unidade e sempre m2 (ignora o que vier).
    function normalizarPersiana(bruto) {
        const b = bruto || {};
        const infinito = !!b.estoque_infinito;
        const fornecedorId = b.fornecedor_id === undefined || b.fornecedor_id === '' ? null : b.fornecedor_id;
        const p = {
            referencia: texto(b.referencia).replace(/\s+/g, '').toLocaleUpperCase('pt-BR'),
            modelo: maiusculo(b.modelo),
            nome: maiusculo(b.nome),
            colecao: texto(b.colecao),
            cor: texto(b.cor),
            unidade: UNIDADE,
            preco_custo: dinheiro(b.preco_custo),
            preco: dinheiro(b.preco),
            area_minima: limite(b.area_minima),
            largura_max: limite(b.largura_max),
            altura_max: limite(b.altura_max),
            fornecedor_id: fornecedorId,
            fornecedor_nome: fornecedorId === null ? '' : texto(b.fornecedor_nome),
            imagem: texto(b.imagem),
            estoque_atual: infinito ? 0 : saldo(b.estoque_atual),
            min_estoque: infinito ? 0 : saldo(b.min_estoque),
            estoque_infinito: infinito
        };
        if (b.id !== undefined && b.id !== null) p.id = b.id;
        return p;
    }

    // Erros do cadastro (lista de textos). `bruto` e o que veio do formulario: um
    // limite preenchido e invalido (zero, negativo, texto) e erro, nao "vazio".
    function validarPersiana(bruto) {
        const b = bruto || {};
        const erros = [];
        if (!texto(b.referencia)) erros.push('Informe o código da persiana.');
        if (!texto(b.modelo)) erros.push('Informe o modelo da persiana.');
        if (!texto(b.nome)) erros.push('Informe o nome do produto.');
        const custo = numero(b.preco_custo);
        if (custo === null || custo <= 0) erros.push('Informe o custo por m².');
        [['area_minima', 'A área mínima de cobrança'], ['largura_max', 'A largura máxima'], ['altura_max', 'A altura máxima']]
            .forEach(([campo, rotulo]) => {
                const v = b[campo];
                if (v === null || v === undefined || String(v).trim() === '') return;
                const n = numero(v);
                if (n === null || n <= 0) erros.push(rotulo + ' deve ser maior que zero (ou deixe em branco).');
            });
        return { ok: erros.length === 0, erros };
    }

    // "0,50 m²" ou "—" quando a area minima nao esta configurada.
    function textoAreaMinima(p) {
        const n = p ? limite(p.area_minima) : null;
        return n === null ? '—' : n.toFixed(2).replace('.', ',') + ' ' + UNIDADE;
    }

    // ---- Busca da entrada de estoque (codigo e nome apontam para o mesmo registro) ----

    // Sem acento, sem caixa e com espacos colapsados: "ROLO" acha "Rolô".
    function normalizaBusca(t) {
        return texto(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ');
    }

    // Codigo comparado como o cadastro grava: sem espacos, maiusculo.
    function normalizaCodigo(t) { return texto(t).replace(/\s+/g, '').toUpperCase(); }

    // Persiana cujo codigo e exatamente este (ignora caixa e espacos). Nao achou = null.
    function acharPorCodigo(lista, codigo) {
        const c = normalizaCodigo(codigo);
        if (!c) return null;
        return (lista || []).find(p => normalizaCodigo(p.referencia) === c) || null;
    }

    // Persiana cuja referencia e esta (ignora caixa e espacos). Entre repetidas prefere a
    // ativa (ativo !== false); depois a primeira da lista. Nao achou = null.
    function acharPorReferencia(lista, ref) {
        const c = normalizaCodigo(ref);
        if (!c) return null;
        const iguais = (lista || []).filter(p => normalizaCodigo(p.referencia) === c);
        return iguais.find(p => p.ativo !== false) || iguais[0] || null;
    }

    // Palavras do texto (sem acento, sem caixa, sem pontuacao) separadas por espaco simples.
    function _palavras(t) { return normalizaBusca(t).replace(/[^a-z0-9]+/g, ' ').trim(); }

    // Nome + cor em MAIUSCULAS. A cor so e acrescentada se o nome ainda nao a contem como
    // palavra(s) inteira(s): cor "12" em "Rolo 120" nao conta. Unica regra, usada na migracao e na importacao.
    function juntarCorAoNome(nome, cor) {
        const n = texto(nome), c = texto(cor);
        const jaTem = !c || (' ' + _palavras(n) + ' ').includes(' ' + _palavras(c) + ' ');
        return maiusculo(jaTem ? n : (n + ' ' + c).trim());
    }

    // Migracao unica: a cor passa para o fim do nome (salvo se o nome ja a contem), a cor
    // fica vazia e nome/referencia/modelo vao para maiusculas. Devolve copia; mudou diz se
    // algum cadastro foi alterado.
    function migrarCorParaNome(lista) {
        let mudou = false;
        const nova = (lista || []).map(p => {
            const m = Object.assign({}, p, { nome: juntarCorAoNome(p.nome, p.cor), cor: '', modelo: maiusculo(p.modelo), referencia: maiusculo(p.referencia) });
            if (JSON.stringify(m) !== JSON.stringify(p)) mudou = true;
            return m;
        });
        return { lista: nova, mudou };
    }

    // Persianas cujo codigo contem o que foi digitado (para a lista de sugestoes),
    // em ordem de codigo, no maximo `max`.
    function sugerirPorCodigo(lista, termo, max) {
        const c = normalizaCodigo(termo);
        if (!c) return [];
        return (lista || []).filter(p => normalizaCodigo(p.referencia).includes(c))
            .sort((a, b) => normalizaCodigo(a.referencia).localeCompare(normalizaCodigo(b.referencia), 'pt-BR', { numeric: true }))
            .slice(0, max || 12);
    }

    // Procura pelo nome. situacao:
    //   'vazio'  - nada digitado;
    //   'nenhum' - nenhuma persiana parecida (o formulario avisa, nunca cria produto);
    //   'unico'  - uma so (item preenchido): nome igual ao digitado, ou unico nome parecido;
    //   'varios' - nomes parecidos (itens): o usuario escolhe na lista.
    // Nome igual ao digitado vence os parecidos, mas se mais de um registro tem
    // exatamente esse nome (outro modelo ou cor) ainda e 'varios'.
    function buscarPorNome(lista, nome, max) {
        const t = normalizaBusca(nome);
        if (!t) return { situacao: 'vazio', item: null, itens: [] };
        const todas = lista || [];
        const exatas = todas.filter(p => normalizaBusca(p.nome) === t);
        if (exatas.length === 1) return { situacao: 'unico', item: exatas[0], itens: exatas };
        const itens = (exatas.length ? exatas : todas.filter(p => normalizaBusca(p.nome).includes(t)))
            .sort((a, b) => normalizaBusca(a.nome).localeCompare(normalizaBusca(b.nome), 'pt-BR')
                || normalizaCodigo(a.referencia).localeCompare(normalizaCodigo(b.referencia), 'pt-BR', { numeric: true }))
            .slice(0, max || 12);
        if (!itens.length) return { situacao: 'nenhum', item: null, itens: [] };
        if (itens.length === 1) return { situacao: 'unico', item: itens[0], itens };
        return { situacao: 'varios', item: null, itens };
    }

    // Texto da opcao na lista de escolha: nomes parecidos se distinguem por modelo (a cor fica dentro do nome).
    function rotuloPersiana(p) {
        if (!p) return '';
        return [texto(p.nome), texto(p.modelo)].filter(Boolean).join(' — ');
    }

    // ---- Calculo da persiana no pedido (por m2) ----

    function arred(v, casas) { const f = Math.pow(10, casas); return Math.round((v + Number.EPSILON) * f) / f; }
    function metrosTxt(n) { return n.toFixed(2).replace('.', ','); }

    // Area real = largura x altura; faturavel = a maior entre a real e a area minima
    // (so quando o produto tem area minima configurada); unitario = faturavel x preco/m2;
    // total = unitario x quantidade. Sem folga, acrescimo ou fator que nao esteja
    // configurado. Limites de fabricacao so valem quando configurados. Dinheiro em centavos.
    function calcularItemPersiana(entrada) {
        const e = entrada || {};
        const produto = e.produto || null;
        const erros = [];
        const largura = numero(e.largura), altura = numero(e.altura), quantidade = numero(e.quantidade);
        if (!produto) erros.push('Selecione o produto (persiana).');
        if (largura === null || largura <= 0) erros.push('Informe a largura (maior que zero).');
        if (altura === null || altura <= 0) erros.push('Informe a altura (maior que zero).');
        if (quantidade === null || quantidade <= 0 || Math.floor(quantidade) !== quantidade) erros.push('Informe a quantidade (1 ou mais).');
        if (produto) {
            const lMax = limite(produto.largura_max), aMax = limite(produto.altura_max);
            if (lMax !== null && largura !== null && largura > lMax) erros.push('Medida acima do limite de fabricação (máx. ' + metrosTxt(lMax) + ' m) na largura.');
            if (aMax !== null && altura !== null && altura > aMax) erros.push('Medida acima do limite de fabricação (máx. ' + metrosTxt(aMax) + ' m) na altura.');
            const preco = numero(produto.preco);
            if (preco === null || preco <= 0) erros.push('O produto não tem preço de venda por m² cadastrado.');
        }
        const medidasOk = largura !== null && largura > 0 && altura !== null && altura > 0;
        const area_real = medidasOk ? arred(largura * altura, 4) : 0;
        if (erros.length) return { ok: false, area_real, area_faturavel: 0, valor_unit: 0, total: 0, erros };
        const minima = limite(produto.area_minima);
        const area_faturavel = minima !== null && minima > area_real ? minima : area_real;
        const valor_unit = arred(area_faturavel * Number(produto.preco), 2);
        const total = arred(valor_unit * quantidade, 2);
        return { ok: true, area_real, area_faturavel, valor_unit, total, erros: [] };
    }

    // Ambientes agrupados para a tela e os documentos: a persiana "irma" (grupo_persiana = id de um
    // ambiente anterior) entra no grupo desse ambiente. Mesmo nome sem vinculo nao funde.
    // Devolve [{ titulo, ambientes }] na ordem do primeiro de cada grupo.
    function agruparAmbientes(ambientes) {
        const grupos = [], porId = new Map();
        (ambientes || []).forEach(a => {
            if (!a) return;
            const vinc = a.grupo_persiana !== undefined && a.grupo_persiana !== null && a.grupo_persiana !== ''
                ? porId.get(String(a.grupo_persiana)) : null;
            const g = vinc || { titulo: texto(a.amb), ambientes: [] };
            if (!vinc) grupos.push(g);
            g.ambientes.push(a);
            if (a.id !== undefined && a.id !== null) porId.set(String(a.id), g);
        });
        return grupos;
    }

    // ---- Detalhes de acabamento da persiana no ambiente (observacoes de compra e proposta) ----

    // 1.2 -> '1,20' (medida brasileira, 2 casas); vazio ou ilegivel -> '—'.
    function medidaBR(v) {
        const n = numero(v);
        return n === null ? '—' : n.toFixed(2).replace('.', ',');
    }

    // Verdade do que foi escolhido no pedido: com/sem bando e guia niveladora (mesmo quando o
    // adicional nao e cobrado) e a altura do comando (so com acionamento e altura informada).
    function detalhesPersiana(a) {
        const p = (a && a.persiana) || {};
        const alt = numero(a && a.altura_acionamento);
        return {
            bando: !!p.com_bando,
            guia: !!p.com_guia,
            comando: a && a.acionamento === 'com' && alt !== null && alt > 0 ? alt : null
        };
    }

    // Linha de observacao da proposta: 'Comando: 1,20 m · Com guia niveladora · Sem bandô'.
    function observacaoProposta(a) {
        const d = detalhesPersiana(a);
        return [d.comando !== null ? 'Comando: ' + medidaBR(d.comando) + ' m' : '',
            d.guia ? 'Com guia niveladora' : 'Sem guia niveladora',
            d.bando ? 'Com bandô' : 'Sem bandô'].filter(Boolean).join(' · ');
    }

    // Observacao do pedido de compra para um ambiente de persiana (2 ou 3 linhas).
    // rotuloAbertura: texto da abertura (a tela passa o rotulo completo).
    function observacaoCompra(a, rotuloAbertura) {
        const p = (a && a.persiana) || {};
        const d = detalhesPersiana(a);
        const nome = [texto(p.modelo), texto(p.nome)].filter(Boolean).join(' ');
        const cor = texto(p.cor) ? ' (' + texto(p.cor) + ')' : '';
        const qtd = numero(p.quantidade);
        const linhas = [(texto(a && a.amb) || 'Ambiente') + ' — Persiana ' + nome + cor + ': ' +
            medidaBR(p.largura) + ' × ' + medidaBR(p.altura) + ' m · ' + (qtd === null ? 1 : qtd) + ' un'];
        linhas.push('  ' + [d.bando ? 'Com bandô' : 'Sem bandô', d.guia ? 'Com guia niveladora' : 'Sem guia niveladora',
            d.comando !== null ? 'Comando ' + medidaBR(d.comando) + ' m' : '', texto(rotuloAbertura)].filter(Boolean).join(' · '));
        if (texto(p.observacoes)) linhas.push('  Obs.: ' + texto(p.observacoes));
        return linhas.join('\n');
    }

    // Nome na Consulta de estoque: 'MODELO — Nome' (sem modelo, so o nome). Somente exibicao.
    function nomeConsultaEstoque(p) {
        if (!p) return '';
        return [texto(p.modelo), texto(p.nome)].filter(Boolean).join(' — ');
    }

    const api = { medidaBR, detalhesPersiana, observacaoProposta, observacaoCompra, nomeConsultaEstoque, UNIDADE, MODELOS_PADRAO, normalizarPersiana, validarPersiana, textoAreaMinima, calcularItemPersiana,
        normalizaBusca, normalizaCodigo, acharPorCodigo, sugerirPorCodigo, buscarPorNome, rotuloPersiana,
        maiusculo, juntarCorAoNome, acharPorReferencia, migrarCorParaNome, agruparAmbientes };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else raiz.PersianasCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
