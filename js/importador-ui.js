'use strict';
// Assistente de importacao de tabelas de fornecedor.
// A logica pura vive em js/importador-core.js (window.ImportadorCore).

// O app.js nao tem helper de moeda compartilhado — ele repete toLocaleString
// em cada tela. Este modulo define o seu.
function _impMoeda(v) {
    return 'R$ ' + (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// O carregador do SheetJS e um so: garantirSheetJs, em js/app.js.
async function _impGarantirSheetJs() { return garantirSheetJs('o leitor de planilhas'); }

let _impPdfJsPronto = null;

async function _impGarantirPdfJs() {
    if (window.pdfjsLib) return;
    if (!_impPdfJsPronto) {
        _impPdfJsPronto = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
            s.onload = resolve;
            s.onerror = () => reject(new Error('Não foi possível carregar o leitor de PDF — verifique sua conexão.'));
            document.head.appendChild(s);
        }).then(() => {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
        });
    }
    await _impPdfJsPronto;
}

// Cada pagina do PDF vira uma "aba", para reusar todo o fluxo da planilha.
async function _impLerPdf(file) {
    await _impGarantirPdfJs();
    const buf = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
    const abas = {};
    const ordem = [];
    let vazias = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
        const pagina = await pdf.getPage(i);
        const conteudo = await pagina.getTextContent();
        const fragmentos = conteudo.items.map(it => ({ texto: it.str, x: it.transform[4], y: it.transform[5], largura: it.width }));
        const linhas = window.ImportadorCore.agruparLinhasPdf(fragmentos);
        if (linhas.length === 0) vazias++;
        const nome = 'Página ' + i;
        abas[nome] = linhas;
        ordem.push(nome);
    }
    if (vazias === pdf.numPages) {
        throw new Error('Este PDF não tem camada de texto — não dá para ler a tabela dele. Peça o arquivo em Excel ao fornecedor.');
    }
    if (vazias > 0) {
        toast(`${vazias} página(s) do PDF vieram sem texto e ficaram vazias.`, 'warning', 6000);
    }
    return { ordem, abas };
}

// Converte a planilha em { ordem, abas }, o mesmo formato consumido pelo core.
async function _impLerArquivo(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'pdf') return _impLerPdf(file);
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
        throw new Error('Formato não suportado: .' + ext + '. Use .xlsx, .csv ou .pdf.');
    }
    await _impGarantirSheetJs();
    const buf = await file.arrayBuffer();
    const wb = window.XLSX.read(buf, { type: 'array' });
    const abas = {};
    wb.SheetNames.forEach(nome => {
        // header:1 devolve array de arrays; defval:'' evita buracos no meio da linha
        abas[nome] = window.XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, defval: '', raw: false, blankrows: true });
    });
    return { ordem: wb.SheetNames.slice(), abas };
}

const _impEstado = {
    file: null,
    planilha: null,      // { ordem, abas }
    origem: null,        // 'arquivo' | 'colado' — qual fonte gerou `planilha`
    textoColado: '',     // texto bruto colado no passo 1, preservado entre redesenhos
    fornecedor: null,    // { id, nome }
    fornecedorId: null,  // id escolhido no select antes de confirmar no passo 1
    markupPadrao: null,     // margem total; em branco ate o usuario informar
    margemModo: 'total',    // 'total' = uma margem para a tabela toda
                            // 'item'  = cada item recebe a sua na conferência
    estoqueModo: 'ajustar', // 'ajustar'  = controle normal de estoque
                            // 'infinito' = item sempre disponível, sem baixa
    cfgTocada: { margem: false, estoque: false },  // o usuário já mexeu no grupo?
    abas: {},            // { [nomeAba]: 'tecido' | 'material' | 'ignorar' }
    layouts: {},         // { [assinatura]: { mapa, cabecalhoIndice } }
    cores: {},           // { [assinatura]: [indices de coluna que sao cor] }
    grupos: null,        // saida de ImportadorCore.classificar
    gruposKit: null,     // saida de ImportadorCore.classificarKits, quando ha aba Kit
    gruposPers: null,    // saida de ImportadorCore.classificarPersianas, quando ha aba Persiana
    busca: '',           // filtro por codigo/nome no passo 4 — so visual
    excluidas: {},       // { [nomeAba]: [indices de linha tirados no passo 3] }
    mostrarProblemas: false, // painel de layouts com problema, ligado ao tentar Continuar
    novaColunaEm: null,  // indice do layout com o form de nova coluna aberto
    passo: 1
};

function _impResetar() {
    _impEstado.file = null;
    _impEstado.planilha = null;
    _impEstado.origem = null;
    _impEstado.textoColado = '';
    _impEstado.fornecedor = null;
    _impEstado.fornecedorId = null;
    _impEstado.markupPadrao = null;
    _impEstado.margemModo = 'total';
    _impEstado.estoqueModo = 'ajustar';
    _impEstado.cfgTocada = { margem: false, estoque: false };
    _impEstado.abas = {};
    _impEstado.layouts = {};
    _impEstado.cores = {};
    _impEstado.grupos = null;
    _impEstado.gruposKit = null;
    _impEstado.gruposPers = null;
    _impEstado.busca = '';
    _impEstado.excluidas = {};
    _impEstado.mostrarProblemas = false;
    _impEstado.novaColunaEm = null;
    _impEstado.passo = 1;
}

function abrirImportadorTabela() {
    _impResetar();
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'imp-overlay';
    overlay.innerHTML = `<div class="modal-box" style="max-width:1080px">
        <div class="modal-header">
            <h3>Importar tabela de fornecedor</h3>
            <button class="modal-close" onclick="_impFechar()">×</button>
        </div>
        <div class="modal-body" id="imp-corpo"></div>
    </div>`;
    overlay.addEventListener('click', e => { if (e.target === overlay) _impFechar(); });
    document.body.appendChild(overlay);
    _impRenderPasso(1);
}

function _impFechar() {
    const o = document.getElementById('imp-overlay');
    if (o) o.remove();
}

function _impTrilha(atual) {
    const passos = ['Arquivo', 'Abas', 'Colunas', 'Conferência'];
    return `<div style="display:flex;gap:8px;margin-bottom:18px;font-size:12px">` + passos.map((p, i) => {
        const n = i + 1;
        const ativo = n === atual;
        const feito = n < atual;
        const cor = ativo ? 'var(--primary)' : (feito ? 'var(--dark)' : 'var(--muted)');
        const peso = ativo ? '700' : '500';
        return `<span style="color:${cor};font-weight:${peso}">${n}. ${p}</span>`;
    }).join('<span style="color:var(--muted)">›</span>') + `</div>`;
}

function _impRenderPasso(n) {
    _impEstado.passo = n;
    const corpo = document.getElementById('imp-corpo');
    if (!corpo) return;
    if (n === 1) corpo.innerHTML = _impTrilha(1) + _impPasso1HTML();
    if (n === 2) corpo.innerHTML = _impTrilha(2) + _impPasso2HTML();
    if (n === 3) corpo.innerHTML = _impTrilha(3) + _impPasso3HTML();
    if (n === 4) {
        // So reclassifica ao ENTRAR no passo 4 — recalcular a cada render
        // jogaria fora as edicoes que o usuario acabou de fazer na tela
        // (marcar/desmarcar, editar custo/codigo/nome). Voltar ao passo 3 e
        // avancar de novo limpa _impEstado.grupos (ver _impVoltarAoPasso3),
        // entao o mapeamento alterado e reclassificado aqui.
        if (!_impEstado.grupos) _impPrepararConferencia();
        corpo.innerHTML = _impTrilha(4) + _impPasso4HTML();
    }
}

// ── Passo 1: arquivo e fornecedor ────────────────────────────────────────────
function _impPasso1HTML() {
    const opcoes = (db.fornecedores || [])
        .map(f => {
            const sel = (f.id === _impEstado.fornecedorId) ? ' selected' : '';
            return `<option value="${f.id}"${sel}>${escapeHtml(f.nome)}</option>`;
        }).join('');
    const nomeArquivo = _impEstado.file ? escapeHtml(_impEstado.file.name) : '';
    // Mostra qual fonte esta em uso agora — escolher arquivo depois de colar
    // substitui os dados, e vice-versa; o usuario precisa ver qual valeu.
    const origemLinha = `<p id="imp-origem" style="font-size:12px;color:var(--muted);margin-top:6px">${_impTextoDaOrigem(nomeArquivo)}</p>`;
    return `
    <div class="form-group">
        <label>Arquivo da tabela</label>
        <input type="file" id="imp-file" accept=".xlsx,.xls,.csv,.pdf" onchange="_impArquivoEscolhido(this)">
    </div>
    <div class="form-group">
        <label>Ou cole os dados direto da planilha</label>
        <textarea id="imp-colar" rows="6" placeholder="Copie as linhas na planilha (Ctrl+C) e cole aqui (Ctrl+V)" style="width:100%;font-family:monospace;font-size:12px" oninput="_impColadoMudou()">${escapeHtml(_impEstado.textoColado || '')}</textarea>
    </div>
    ${origemLinha}
    <div class="imp-cfg-secao">
        <h4 class="imp-cfg-secao-titulo">Configurações da importação</h4>
        <p class="imp-cfg-secao-ajuda">Escolha como deseja aplicar a margem de lucro e o controle de estoque para os itens desta tabela.</p>
        <div id="imp-cfg" class="imp-cfg-grade">${_impCardsConfigHTML()}</div>
    </div>
    <div class="imp-rodape">
        <div class="form-group imp-rodape-forn">
            <label>Fornecedor desta tabela</label>
            <select id="imp-fornecedor" onchange="_impFornecedorMudou(this.value)">
                <option value="">— Selecione —</option>
                ${opcoes}
            </select>
            <div style="display:flex;gap:8px;margin-top:8px">
                <input type="text" id="imp-novo-fornecedor" placeholder="Nome do novo fornecedor" style="flex:1;font-size:13px">
                <button class="btn btn-outline btn-sm" onclick="_impCriarFornecedorInline()" style="white-space:nowrap">+ Cadastrar</button>
            </div>
        </div>
        <div class="imp-rodape-botoes">
            <button class="btn btn-outline" onclick="_impFechar()">Cancelar</button>
            <button class="btn btn-success" onclick="_impConcluirPasso1()">Continuar</button>
        </div>
    </div>`;
}

// Icones dos cartoes de configuracao, em SVG de traco para ficarem com o mesmo
// peso visual. Emoji variaria de desenho entre sistemas.
const _IMP_ICONES = {
    porcento: '<line x1="19" x2="5" y1="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    sliders: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
    infinito: '<path d="M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z"/>',
    caixa: '<path d="m7.5 4.27 9 5.15"/><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>'
};

function _impIcone(nome) {
    return `<svg class="imp-cfg-icone" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${_IMP_ICONES[nome]}</svg>`;
}

// Um cartao selecionavel. `grupo` e o name do radio: os dois primeiros cartoes
// disputam a margem entre si e os dois ultimos o estoque, de modo que toda
// importacao sai com uma regra de cada.
function _impCardConfigHTML(grupo, valor, icone, titulo, descricao, extra) {
    const atual = grupo === 'margem' ? _impEstado.margemModo : _impEstado.estoqueModo;
    const sel = atual === valor;
    // onclick no cartao inteiro, alem do onchange do radio: clicar no cartao
    // JA SELECIONADO nao dispara change nenhum, e o usuario precisa poder
    // confirmar a escolha padrao para o perfil do fornecedor nao troca-la.
    return `<label class="imp-cfg-card${sel ? ' imp-cfg-card-sel' : ''}" onclick="_impCfgTocada('${grupo}')">
        <div class="imp-cfg-topo">
            <input type="radio" name="imp-cfg-${grupo}" value="${valor}"${sel ? ' checked' : ''}
                   onchange="_impEscolherConfig('${grupo}','${valor}')">
            ${_impIcone(icone)}
            <span class="imp-cfg-titulo">${titulo}</span>
        </div>
        <p class="imp-cfg-desc">${descricao}</p>
        ${sel && extra ? extra : ''}
    </label>`;
}

function _impCardsConfigHTML() {
    const campoMargem = `<div class="imp-cfg-campo">
        <label for="imp-markup">Margem total (%)</label>
        <div class="imp-cfg-campo-caixa">
            <input type="number" id="imp-markup" value="${_impEstado.markupPadrao === null ? '' : _impEstado.markupPadrao}"
                   min="0" step="1" placeholder="Ex.: 30" onclick="event.stopPropagation()">
            <span class="imp-cfg-sufixo">%</span>
        </div>
    </div>`;
    return [
        _impCardConfigHTML('margem', 'total', 'porcento', 'Definir margem total',
            'A mesma margem de lucro será aplicada em todos os itens da tabela, automaticamente.', campoMargem),
        _impCardConfigHTML('margem', 'item', 'sliders', 'Definir margem por item',
            'Você poderá definir margens diferentes para cada item, de forma manual, no momento da conferência ou após a importação.'),
        _impCardConfigHTML('estoque', 'infinito', 'infinito', 'Estoque infinito',
            'Todos os itens da tabela serão marcados como estoque infinito. Não haverá controle de estoque, baixa ou entrada de itens.'),
        _impCardConfigHTML('estoque', 'ajustar', 'caixa', 'Ajustar estoque',
            'O estoque será controlado para cada item. Você poderá dar entrada nos itens manualmente após a importação e o sistema fará a baixa ao sair nos pedidos.')
    ].join('');
}

// Escolher o fornecedor traz a margem e os modos que ele usou da ultima vez,
// JA NOS CARTOES — para o usuario ver o que foi lembrado e poder mudar. Antes
// isso era aplicado escondido no Continuar e passava por cima do que ele tinha
// acabado de clicar.
function _impFornecedorMudou(valor) {
    const C = window.ImportadorCore;
    const id = parseInt(valor, 10);
    _impCapturarPasso1();
    _impEstado.fornecedorId = id || null;
    const perfil = id ? C.perfilDoFornecedor(db.import_perfis, id) : null;
    if (perfil) {
        // O perfil so preenche o que o usuario AINDA NAO escolheu nesta
        // importacao. Sem isto, clicar no cartao e so depois escolher o
        // fornecedor desfazia a escolha — a ordem inversa da que ja foi
        // corrigida antes.
        if (!_impEstado.cfgTocada.margem) {
            if (_impEstado.markupPadrao === null && perfil.markup_padrao) _impEstado.markupPadrao = perfil.markup_padrao;
            if (perfil.margem_modo) _impEstado.margemModo = perfil.margem_modo;
        }
        if (!_impEstado.cfgTocada.estoque && perfil.estoque_modo) _impEstado.estoqueModo = perfil.estoque_modo;
    }
    const alvo = document.getElementById('imp-cfg');
    if (alvo) alvo.innerHTML = _impCardsConfigHTML();
}

// Troca a escolha e redesenha so os cartoes, para o campo de margem aparecer
// ou sumir sem recarregar o passo inteiro (o que perderia o texto colado).
// Qualquer clique num cartao do grupo conta como escolha do usuario.
function _impCfgTocada(grupo) {
    _impEstado.cfgTocada[grupo] = true;
}

function _impEscolherConfig(grupo, valor) {
    _impCapturarPasso1();
    // Marca que o usuario mexeu neste grupo: daqui em diante o perfil do
    // fornecedor nao encosta nele, em qualquer ordem de cliques.
    _impEstado.cfgTocada[grupo] = true;
    if (grupo === 'margem') _impEstado.margemModo = valor;
    else _impEstado.estoqueModo = valor;
    const alvo = document.getElementById('imp-cfg');
    if (alvo) alvo.innerHTML = _impCardsConfigHTML();
}

// Guarda o que o usuario ja digitou no passo 1 antes de qualquer re-render.
// TODO caminho que redesenha o passo 1 precisa chamar isto, senao a escolha de
// fornecedor ou a margem digitada somem sem aviso. Regra unica de padrao: campo
// em branco ou ilegivel vira null e o Continuar cobra; um 0 de proposito fica 0.
function _impCapturarPasso1() {
    const selFornecedor = document.getElementById('imp-fornecedor');
    if (selFornecedor && selFornecedor.value) {
        _impEstado.fornecedorId = parseInt(selFornecedor.value, 10);
    }
    const campoMarkup = document.getElementById('imp-markup');
    if (campoMarkup) {
        const bruto = String(campoMarkup.value).trim();
        const v = parseFloat(bruto);
        // Em branco vira null de propósito: com "Definir margem total" escolhida,
        // o Continuar cobra o valor em vez de assumir uma margem calada.
        // Um 0 digitado de propósito continua valendo 0.
        _impEstado.markupPadrao = (bruto !== '' && isFinite(v) && v >= 0) ? v : null;
        if (bruto !== '') _impEstado.cfgTocada.margem = true;
    }
    // Preserva o texto colado entre redesenhos do passo 1, do mesmo jeito que
    // fornecedor e markup — perder o que o usuario acabou de colar seria o
    // mesmo defeito ja corrigido para o markup.
    const campoColar = document.getElementById('imp-colar');
    if (campoColar) _impEstado.textoColado = campoColar.value;
}

async function _impArquivoEscolhido(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
        _impCapturarPasso1();
        _impEstado.file = file;
        _impEstado.planilha = await _impLerArquivo(file);
        _impEstado.origem = 'arquivo';
        _impSugerirAbas();
        _impRenderPasso(1);
    } catch (e) {
        _impEstado.file = null;
        _impEstado.planilha = null;
        _impEstado.origem = null;
        await showAlert(e.message, '⚠️');
    }
}

// Usa o texto colado no lugar do arquivo — mesmo formato { ordem, abas }, o
// resto do fluxo (passo 2, 3, 4) nao muda nada. Escolher um arquivo depois
// substitui estes dados, e vice-versa.
// Texto que descreve a fonte em uso. Escolher arquivo depois de colar
// substitui os dados, e vice-versa; o usuario precisa ver qual valeu.
function _impTextoDaOrigem(nomeArquivo) {
    if (_impEstado.planilha && _impEstado.origem === 'colado') {
        const linhas = (_impEstado.planilha.abas['Dados colados'] || []).length;
        const cols = ((_impEstado.planilha.abas['Dados colados'] || [])[0] || []).length;
        return `Fonte atual: texto colado — ${linhas} linha(s) e ${cols} coluna(s)`;
    }
    if (_impEstado.planilha && _impEstado.origem === 'arquivo') {
        return `Fonte atual: arquivo ${nomeArquivo} — ${_impEstado.planilha.ordem.length} aba(s)`;
    }
    return '';
}

// O texto colado passa a valer sozinho, sem botao: qualquer digitacao ou
// colagem na area ja carrega os dados. Atualizamos so a linha de status, em
// vez de redesenhar o passo 1, porque redesenhar destruiria a area de texto e
// o usuario perderia o foco e o cursor no meio da colagem.
function _impColadoMudou() {
    const C = window.ImportadorCore;
    const campo = document.getElementById('imp-colar');
    if (!campo) return;
    _impEstado.textoColado = campo.value;

    const resultado = C.lerColados(_impEstado.textoColado);
    if (!resultado.ordem.length) {
        // area esvaziada: so descarta se o que estava valendo era o colado
        if (_impEstado.origem === 'colado') {
            _impEstado.planilha = null;
            _impEstado.origem = null;
            _impEstado.abas = {};
        }
    } else {
        _impEstado.file = null;
        const campoArquivo = document.getElementById('imp-file');
        if (campoArquivo) campoArquivo.value = '';
        _impEstado.planilha = resultado;
        _impEstado.origem = 'colado';
        _impSugerirAbas();
    }

    const linha = document.getElementById('imp-origem');
    if (linha) linha.textContent = _impTextoDaOrigem('');
}

// Conta quantos itens a aba produziria com a deteccao automatica. E a mesma
// conta exibida na coluna "Itens" do passo 2, isolada aqui para a sugestao de
// tipo e a tela usarem exatamente o mesmo numero.
function _impContarItensDaAba(nome, tipo) {
    const C = window.ImportadorCore;
    const dados = _impEstado.planilha.abas[nome];
    const { indice, colunas } = C.detectarCabecalho(dados);
    if (indice === -1) return 0;
    if (tipo === 'persiana') {
        return C.montarItensPersiana({ linhas: dados, mapa: C.sugerirMapeamentoPersiana(colunas), inicio: indice + 1 }).length;
    }
    const mapa = C.sugerirMapeamento(colunas);
    return C.montarItens({
        linhas: dados, cabecalhoIndice: indice, mapa,
        tipo: tipo === 'ignorar' ? 'material' : tipo, aba: nome
    }).length;
}

// Quantas linhas da aba tem algum conteudo. Usado so para informar quando a
// contagem de itens ainda nao pode ser feita.
function _impContarLinhasComDados(nome) {
    const dados = _impEstado.planilha.abas[nome] || [];
    return dados.filter(l => (l || []).some(c => String(c === undefined || c === null ? '' : c).trim() !== '')).length;
}

// O que mostrar na coluna "Itens" do passo 2.
//
// Sem cabecalho detectado nao da para saber quantos PRODUTOS a aba tem — isso
// so se decide depois de o usuario mapear as colunas no passo 3. Mostrar "0"
// ali seria mentira e passa a impressao de que nada foi lido. Mostramos entao
// um traco com a contagem de linhas, que e o que de fato se sabe.
function _impRotuloItensDaAba(nome, tipo) {
    const C = window.ImportadorCore;
    const { indice } = C.detectarCabecalho(_impEstado.planilha.abas[nome]);
    if (indice !== -1) return String(_impContarItensDaAba(nome, tipo));
    const linhas = _impContarLinhasComDados(nome);
    if (!linhas) return '0';
    return `<span style="color:var(--muted)">— <span style="font-size:11px">(${linhas} linha${linhas > 1 ? 's' : ''}, mapear no passo 3)</span></span>`;
}

function _impSugerirAbas() {
    const C = window.ImportadorCore;
    _impEstado.abas = {};
    _impEstado.planilha.ordem.forEach(nome => {
        const { colunas } = C.detectarCabecalho(_impEstado.planilha.abas[nome]);
        const tipo = C.sugerirTipoAba(nome, colunas);
        // Aba que nao produz nenhum item so daria trabalho no mapeamento: ja
        // vem como "Ignorar". E so a sugestao — o usuario pode mudar.
        // Dados colados normalmente NAO tem linha de titulo, entao a contagem
        // automatica sempre da zero (nao ha cabecalho para detectar). Se a
        // regra do zero valesse aqui, a unica "aba" do colado ja viria
        // ignorada e o usuario nao conseguiria seguir — por isso ela nao
        // se aplica quando a origem e o texto colado.
        const zeroVaiIgnorar = _impEstado.origem !== 'colado' && _impContarItensDaAba(nome, tipo) === 0;
        _impEstado.abas[nome] = zeroVaiIgnorar ? 'ignorar' : tipo;
    });
}

async function _impCriarFornecedorInline() {
    // Este caminho tambem redesenha o passo 1: sem capturar antes, o markup que
    // o usuario acabou de digitar voltaria ao padrao em silencio.
    _impCapturarPasso1();
    const campo = document.getElementById('imp-novo-fornecedor');
    const limpo = (campo?.value || '').trim();
    if (!limpo) { await showAlert('Escreva o nome do novo fornecedor.', '⚠️'); return; }
    if ((db.fornecedores || []).some(f => f.nome.trim().toLowerCase() === limpo.toLowerCase())) {
        await showAlert('Já existe um fornecedor com esse nome.', '⚠️');
        return;
    }
    const novo = { id: Date.now(), nome: limpo, cnpj: '', nome_fantasia: '', end: '', num: '', cidade: '', estado: '', tel: '', email: '', ie: '', obs: '' };
    db.fornecedores.push(novo);
    syncDB();
    _impEstado.fornecedor = { id: novo.id, nome: novo.nome };
    _impEstado.fornecedorId = novo.id;
    _impRenderPasso(1);
    const sel = document.getElementById('imp-fornecedor');
    if (sel) sel.value = String(novo.id);
    toast('Fornecedor cadastrado.', 'success');
}

async function _impConcluirPasso1() {
    const C = window.ImportadorCore;
    if (!_impEstado.planilha) { await showAlert('Escolha o arquivo da tabela.', '⚠️'); return; }
    const id = parseInt(document.getElementById('imp-fornecedor').value, 10);
    if (!id) { await showAlert('Escolha o fornecedor desta tabela.', '⚠️'); return; }
    const f = db.fornecedores.find(x => x.id === id);
    _impEstado.fornecedor = { id: f.id, nome: f.nome };
    _impCapturarPasso1();
    _impEstado.fornecedorId = id;

    const perfil = C.perfilDoFornecedor(db.import_perfis, id);
    if (perfil) {
        Object.keys(perfil.abas || {}).forEach(aba => {
            if (_impEstado.abas[aba] !== undefined) _impEstado.abas[aba] = perfil.abas[aba];
        });
        (perfil.layouts || []).forEach(l => { _impEstado.layouts[l.assinatura] = { mapa: l.mapa, cabecalhoIndice: l.cabecalhoIndice }; });
        // Margem e modos NAO sao aplicados aqui: eles ja foram carregados nos
        // cartoes quando o fornecedor foi escolhido (_impFornecedorMudou), e
        // o que o usuario clicou depois disso manda. Reaplicar o perfil neste
        // ponto desfazia a escolha dele em silencio — era por isso que "ajustar
        // estoque" virava "estoque infinito" na segunda importacao do mesmo
        // fornecedor.
        (perfil.cores && Object.keys(perfil.cores).forEach(a => { _impEstado.cores[a] = perfil.cores[a]; }));
        toast(`Perfil "${perfil.nome}" aplicado.`, 'info');
        // Perfil cobre abas e mapeamento: o usuario pode ir direto conferir.
        const pular = await showConfirm(
            `Há um perfil salvo para ${_impEstado.fornecedor.nome}. Ir direto para a conferência?`,
            '⚡', 'Ir para a conferência', 'Revisar os passos');
        if (pular && _impPerfilCobreTudo()) {
            if (!await _impMargemTotalValida()) return;
            _impRenderPasso(4);
            return;
        }
    }
    if (!await _impMargemTotalValida()) return;
    _impRenderPasso(2);
}

// Só a margem total exige valor; as outras três configurações não têm campo.
async function _impMargemTotalValida() {
    if (_impEstado.margemModo !== 'total' || _impEstado.markupPadrao !== null) return true;
    await showAlert('Informe a margem total (%) ou escolha “Definir margem por item”.', '⚠️');
    return false;
}

// So pula se o perfil tiver mapeamento para todo layout que sera usado.
function _impPerfilCobreTudo() {
    if (typeof _impLayoutsDistintos !== 'function') return false; // so existe a partir da Task 12
    return _impLayoutsDistintos().every(l => !!_impEstado.layouts[l.assinatura]);
}

// ── Passo 2: abas e tipo ─────────────────────────────────────────────────────
function _impPasso2HTML() {
    const C = window.ImportadorCore;
    const linhas = _impEstado.planilha.ordem.map((nome, ai) => {
        const dados = _impEstado.planilha.abas[nome];
        const { indice } = C.detectarCabecalho(dados);
        const tipo = _impEstado.abas[nome];
        const qtd = _impContarItensDaAba(nome, tipo);
        const sel = t => tipo === t ? 'selected' : '';
        return `<tr>
            <td>${escapeHtml(nome)}</td>
            <td style="color:var(--muted)">${indice === -1 ? 'cabeçalho não encontrado' : 'linha ' + (indice + 1)}</td>
            <td>${_impRotuloItensDaAba(nome, tipo)}</td>
            <td>
                <select onchange="_impTrocarTipoAba(${ai}, this.value)">
                    <option value="tecido" ${sel('tecido')}>Tecido</option>
                    <option value="material" ${sel('material')}>Material</option>
                    <option value="kit" ${sel('kit')}>Kit</option>
                    <option value="persiana" ${sel('persiana')}>Persiana</option>
                    <option value="ignorar" ${sel('ignorar')}>Ignorar</option>
                </select>
            </td>
        </tr>`;
    }).join('');
    return `
    <p style="font-size:13px;color:var(--muted);margin-bottom:12px">Escolha o que fazer com cada aba da planilha. A contagem é de linhas que parecem produto.</p>
    <div style="max-height:380px;overflow:auto">
        <table><thead><tr><th>Aba</th><th>Cabeçalho</th><th>Itens</th><th>Tipo</th></tr></thead><tbody>${linhas}</tbody></table>
    </div>
    <div style="display:flex;justify-content:space-between;margin-top:18px">
        <button class="btn btn-outline" onclick="_impRenderPasso(1)">Voltar</button>
        <button class="btn btn-success" onclick="_impConcluirPasso2()">Continuar</button>
    </div>`;
}

// Indice em vez do nome da aba: nome de aba pode ter aspas e quebraria o onchange.
function _impTrocarTipoAba(indiceAba, tipo) {
    const nome = _impEstado.planilha.ordem[indiceAba];
    _impEstado.abas[nome] = tipo;
}

async function _impConcluirPasso2() {
    const usadas = Object.values(_impEstado.abas).filter(t => t !== 'ignorar');
    if (usadas.length === 0) { await showAlert('Marque ao menos uma aba como Tecido ou Material.', '⚠️'); return; }
    _impRenderPasso(3);
}

// ── Passo 3: mapeamento de colunas ───────────────────────────────────────────
const _IMP_PAPEIS = [
    { valor: 'ignorar',    rotulo: 'Ignorar' },
    { valor: 'codigo',     rotulo: 'Código' },
    { valor: 'nome',       rotulo: 'Nome' },
    { valor: 'largura',    rotulo: 'Largura' },
    { valor: 'preco',      rotulo: 'Preço (corte)' },
    { valor: 'preco_peca', rotulo: 'Preço por peça' },
    { valor: 'unidade',    rotulo: 'Unidade' }
];

// As duas colunas de preco podem conviver: ambas sao gravadas. Quando as duas
// estao mapeadas, o CUSTO sai do CORTE no tecido (vendido por metro cortado) e
// da PECA no material (regra antiga, preservada). Ver _colunaDePreco no core.
const _IMP_PAPEIS_PRECO = ['preco', 'preco_peca'];

// Papeis de uma aba marcada como Kit. Codigo, Nome e Preco sao obrigatorios.
const _IMP_PAPEIS_KIT = [
    { valor: 'ignorar',   rotulo: 'Ignorar' },
    { valor: 'codigo',    rotulo: 'Código' },
    { valor: 'nome',      rotulo: 'Nome' },
    { valor: 'preco',     rotulo: 'Preço' },
    { valor: 'medida',    rotulo: 'Medida' },
    { valor: 'descricao', rotulo: 'Descrição' }
];

// Papeis de uma aba marcada como Persiana. Codigo, Modelo, Nome e Custo sao
// obrigatorios; a unidade, quando vem, so aceita m². O fornecedor e o da importacao.
const _IMP_PAPEIS_PERS = [
    { valor: 'ignorar',     rotulo: 'Ignorar' },
    { valor: 'codigo',      rotulo: 'Código' },
    { valor: 'modelo',      rotulo: 'Modelo' },
    { valor: 'nome',        rotulo: 'Nome' },
    { valor: 'cor',         rotulo: 'Cor' },
    { valor: 'unidade',     rotulo: 'Unidade' },
    { valor: 'preco',       rotulo: 'Custo por m²' },
    { valor: 'area_minima', rotulo: 'Área mínima' },
    { valor: 'largura_max', rotulo: 'Largura máx.' },
    { valor: 'altura_max',  rotulo: 'Altura máx.' }
];

// ── Linhas tiradas no passo 3 ───────────────────────────────────────────────
// Desmarcar uma linha aqui a retira da importacao de vez: ela nao vira item e
// nao aparece no passo 4. A exclusao e por ABA + indice de linha, nunca por
// layout — um layout cobre varias abas, e a linha 5 de uma nao e a 5 da outra.

function _impEscapaAspas(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function _impLinhaExcluida(aba, indice) {
    return (_impEstado.excluidas[aba] || []).includes(indice);
}

function _impAlternarLinha(aba, indice) {
    const atuais = _impEstado.excluidas[aba] || [];
    _impEstado.excluidas[aba] = atuais.includes(indice)
        ? atuais.filter(i => i !== indice)
        : atuais.concat(indice);
    _impRenderPreservandoRolagem(3);
}

function _impTodasMarcadas(aba, inicio, quantas) {
    const fora = _impEstado.excluidas[aba] || [];
    for (let i = inicio; i < inicio + quantas; i++) if (fora.includes(i)) return false;
    return true;
}

function _impAlternarTodasLinhas(aba, inicio, quantas, marcar) {
    const fora = new Set(_impEstado.excluidas[aba] || []);
    for (let i = inicio; i < inicio + quantas; i++) {
        if (marcar) fora.delete(i); else fora.add(i);
    }
    _impEstado.excluidas[aba] = [...fora];
    _impRenderPreservandoRolagem(3);
}

// Tira da lista os itens cujas linhas o usuario desmarcou no passo 3.
function _impSemExcluidas(itens) {
    return itens.filter(i => !_impLinhaExcluida(i.aba, i.linha));
}

// Sem cabecalho detectado nao ha rotulo de coluna nenhum para mapear — gera
// rotulos posicionais (Coluna 1, Coluna 2...) a partir da linha de dados mais
// larga, so para o usuario ter o que escolher no passo 3. Vale para qualquer
// aba sem cabecalho reconhecivel, nao so para o texto colado.
// Largura do campo em caracteres: input nao cresce sozinho com o conteudo, e
// sem isto nomes longos ficavam cortados na tabela de mapeamento.
function _impTamanhoDaCelula(texto) {
    return Math.min(Math.max((texto || '').length, 8), 32);
}

function _impRotulosPosicionais(dados) {
    let largura = 0;
    (dados || []).forEach(l => { if (l && l.length > largura) largura = l.length; });
    const rotulos = [];
    for (let i = 0; i < largura; i++) rotulos.push('Coluna ' + (i + 1));
    return rotulos;
}

// Agrupa as abas em uso por assinatura de cabecalho: as 7 abas de tecido
// compartilham a mesma, entao o usuario mapeia uma vez so.
function _impLayoutsDistintos() {
    const C = window.ImportadorCore;
    const porAssinatura = {};
    _impEstado.planilha.ordem.forEach(nome => {
        const tipo = _impEstado.abas[nome];
        if (tipo === 'ignorar') return;
        const dados = _impEstado.planilha.abas[nome];
        // A assinatura continua vindo da deteccao automatica: ela e a IDENTIDADE do
        // layout, a mesma chave usada por _impColetarItens e pelos perfis salvos.
        const { indice, colunas: colunasDetectadas } = C.detectarCabecalho(dados);
        const colunas = indice === -1 ? _impRotulosPosicionais(dados) : colunasDetectadas;
        const assinatura = C.assinaturaDoLayout(colunas) + '#' + tipo;
        if (!porAssinatura[assinatura]) {
            // Mas a LINHA DE CABECALHO em uso e a que o usuario escolheu (ou a que
            // veio do perfil), quando houver. Re-detectar aqui apagaria a escolha
            // manual a cada render e no "Continuar" do passo 3.
            const guardado = _impEstado.layouts[assinatura];
            const escolhido = guardado && Number.isInteger(guardado.cabecalhoIndice)
                ? guardado.cabecalhoIndice : indice;
            const colunasEmUso = escolhido === indice
                ? colunas
                : (dados[escolhido] || []).map(c => C.normalizarNome(c));
            porAssinatura[assinatura] = { assinatura, colunas: colunasEmUso, cabecalhoIndice: escolhido, abas: [], tipo };
        }
        porAssinatura[assinatura].abas.push(nome);
    });
    return Object.values(porAssinatura);
}

// Escreve de volta na planilha lida. Não redesenha: o campo já mostra o que
// foi digitado, e recriar a tabela tiraria o foco da célula seguinte.
function _impEditarCelula(aba, linha, coluna, valor) {
    const dados = _impEstado.planilha && _impEstado.planilha.abas[aba];
    if (!dados) return;
    if (!dados[linha]) dados[linha] = [];
    dados[linha][coluna] = valor;
    _impEstado.grupos = null;   // a conferência reclassifica do zero
}

function _impAlternarNovaColuna(li) {
    _impEstado.novaColunaEm = _impEstado.novaColunaEm === li ? null : li;
    _impRenderPreservandoRolagem(3);
}

// Acrescenta uma coluna que a planilha não trazia, em TODAS as abas do layout.
// A assinatura do layout nasce dos rótulos do cabeçalho, então ela muda junto:
// o mapeamento já feito é movido para a assinatura nova, senão a escolha do
// usuário se perderia no redesenho seguinte.
function _impAdicionarColuna(li) {
    const C = window.ImportadorCore;
    const layout = _impLayoutsDistintos()[li];
    if (!layout) return;

    const papel = document.getElementById('imp-nova-papel')?.value || '';
    const valor = document.getElementById('imp-nova-valor')?.value ?? '';
    const digitado = (document.getElementById('imp-nova-rotulo')?.value || '').trim();
    const lista = layout.tipo === 'kit' ? _IMP_PAPEIS_KIT : (layout.tipo === 'persiana' ? _IMP_PAPEIS_PERS : _IMP_PAPEIS);
    const rotulo = digitado || (lista.find(p => p.valor === papel) || {}).rotulo || 'Nova coluna';

    const assinaturaAntiga = layout.assinatura;
    const mapa = Object.assign({}, _impMapaDoLayout(layout));
    const cores = (_impEstado.cores[assinaturaAntiga] || []).slice();

    // O índice precisa ser o MESMO em todas as abas do layout, senão o
    // mapeamento compartilhado apontaria para colunas diferentes em cada uma.
    let indiceNovo = 0;
    layout.abas.forEach(aba => {
        (_impEstado.planilha.abas[aba] || []).forEach(l => {
            if (l && l.length > indiceNovo) indiceNovo = l.length;
        });
    });

    const cab = layout.cabecalhoIndice;
    layout.abas.forEach(aba => {
        const dados = _impEstado.planilha.abas[aba];
        if (!dados) return;
        dados.forEach((l, i) => {
            if (!dados[i]) dados[i] = [];
            if (cab >= 0 && i < cab) dados[i][indiceNovo] = '';
            else if (i === cab) dados[i][indiceNovo] = rotulo;
            else dados[i][indiceNovo] = valor;
        });
    });

    const dadosPrimeira = _impEstado.planilha.abas[layout.abas[0]] || [];
    const det = C.detectarCabecalho(dadosPrimeira);
    const colunas = det.indice === -1 ? _impRotulosPosicionais(dadosPrimeira) : det.colunas;
    const assinaturaNova = C.assinaturaDoLayout(colunas) + '#' + layout.tipo;

    if (papel) mapa[papel] = indiceNovo;
    delete _impEstado.layouts[assinaturaAntiga];
    _impEstado.layouts[assinaturaNova] = { mapa, cabecalhoIndice: cab };
    if (_impEstado.cores[assinaturaAntiga]) {
        _impEstado.cores[assinaturaNova] = cores;
        delete _impEstado.cores[assinaturaAntiga];
    }

    _impEstado.novaColunaEm = null;
    _impEstado.grupos = null;
    _impRenderPreservandoRolagem(3);
}

function _impMapaDoLayout(layout) {
    const C = window.ImportadorCore;
    if (_impEstado.layouts[layout.assinatura]) return _impEstado.layouts[layout.assinatura].mapa;
    if (layout.tipo === 'persiana') return C.sugerirMapeamentoPersiana(layout.colunas);
    return layout.tipo === 'kit'
        ? C.sugerirMapeamentoKit(layout.colunas)
        : C.sugerirMapeamento(layout.colunas);
}

// Aviso fixo da importacao de persianas (no estilo dos avisos de destaque do sistema).
function _impAvisoPersianasHTML() {
    return `<div class="aviso-inst-confirmar imp-aviso-persiana" role="alert"><strong>Atenção: escolha o Modelo de cada persiana (Rolô, Double Vision, Horizontal…) para ela aparecer no pedido, e informe a Área mínima.</strong></div>`;
}

function _impPasso3HTML() {
    const C = window.ImportadorCore;
    const layouts = _impLayoutsDistintos();
    const blocos = layouts.map((layout, li) => {
        const mapa = _impMapaDoLayout(layout);
        const dados = _impEstado.planilha.abas[layout.abas[0]];
        const inicio = layout.cabecalhoIndice + 1;
        // Todas as linhas, nao so uma amostra: o usuario precisa conferir se o
        // mapeamento do cabecalho vale para o conteudo inteiro. A area tem
        // rolagem propria, entao a janela em volta fica parada.
        const amostra = dados.slice(inicio);

        const ehKit = layout.tipo === 'kit';
        const ehPers = layout.tipo === 'persiana';
        const modoCor = !ehKit && !ehPers && !!_impEstado.cores[layout.assinatura];
        const coresColunas = _impEstado.cores[layout.assinatura] || [];
        // Kit tem campos proprios: nada de largura, unidade ou preco por peca.
        const papeis = ehKit ? _IMP_PAPEIS_KIT
            : ehPers ? _IMP_PAPEIS_PERS
            : (modoCor ? _IMP_PAPEIS.concat([{ valor: 'cor', rotulo: 'Cor' }]) : _IMP_PAPEIS);

        const papelDaColuna = ci => {
            if (coresColunas.includes(ci)) return 'cor';
            const achado = Object.keys(mapa).find(k => mapa[k] === ci);
            return achado || 'ignorar';
        };

        // Mostra ao menos ate a linha escolhida, para que uma escolha manual
        // abaixo da 12a continue visivel (e selecionada) no seletor.
        const ateLinha = Math.min(dados.length, Math.max(12, layout.cabecalhoIndice + 1));
        const opcaoSemCabecalho = `<option value="-1" ${layout.cabecalhoIndice === -1 ? 'selected' : ''}>Sem cabeçalho (colunas 1, 2, 3…)</option>`;
        const opcoesLinha = opcaoSemCabecalho + dados.slice(0, ateLinha).map((_, li2) =>
            `<option value="${li2}" ${li2 === layout.cabecalhoIndice ? 'selected' : ''}>Linha ${li2 + 1}</option>`).join('');
        const controles = `
            <div style="display:flex;gap:16px;align-items:center;margin-bottom:10px;flex-wrap:wrap">
                ${ehPers ? '' : `<label style="display:flex;align-items:center;gap:7px;font-size:13px;cursor:pointer">
                    <input type="checkbox" ${modoCor ? 'checked' : ''} onchange="_impAlternarModoCor(${li})"> Esta aba tem preço por cor
                </label>`}
                <label style="display:flex;align-items:center;gap:7px;font-size:13px">
                    Cabeçalho: <select onchange="_impTrocarCabecalho(${li}, this.value)">${opcoesLinha}</select>
                </label>
                <button class="btn btn-outline btn-sm" onclick="_impAlternarNovaColuna(${li})">+ Nova coluna</button>
            </div>
            ${_impEstado.novaColunaEm === li ? `<div class="imp-nova-coluna">
                <span>Nova coluna:</span>
                <input type="text" id="imp-nova-rotulo" placeholder="Título (opcional)">
                <select id="imp-nova-papel">
                    <option value="">— sem papel —</option>
                    ${papeis.filter(p => p.valor !== 'ignorar').map(p => `<option value="${p.valor}">${p.rotulo}</option>`).join('')}
                </select>
                <input type="text" id="imp-nova-valor" data-sem-maiuscula placeholder="Valor para todas as linhas">
                <button class="btn btn-sm" onclick="_impAdicionarColuna(${li})">Adicionar</button>
                <button class="btn btn-outline btn-sm" onclick="_impAlternarNovaColuna(${li})">Cancelar</button>
            </div>` : ''}`;

        const abaPreview = layout.abas[0];
        const cabecalhos = `<th class="imp-col-check"><input type="checkbox" title="Marcar ou desmarcar todas"
                ${_impTodasMarcadas(abaPreview, inicio, amostra.length) ? 'checked' : ''}
                onchange="_impAlternarTodasLinhas('${_impEscapaAspas(abaPreview)}', ${inicio}, ${amostra.length}, this.checked)"></th>`
            + `<th class="imp-col-linha">Linha</th>` + layout.colunas.map((rotulo, ci) => {
            const atual = papelDaColuna(ci);
            const opcoes = papeis.map(p => `<option value="${p.valor}" ${p.valor === atual ? 'selected' : ''}>${p.rotulo}</option>`).join('');
            return `<th style="min-width:130px">
                <div style="font-size:11px;color:var(--muted);margin-bottom:4px">${escapeHtml(rotulo || '(sem título)')}</div>
                <select style="width:100%;font-size:12px" onchange="_impTrocarPapel(${li}, ${ci}, this.value)">${opcoes}</select>
            </th>`;
        }).join('');

        const corpo = amostra.map((linha, idx) => {
            const iLinha = inicio + idx;
            const fora = _impLinhaExcluida(abaPreview, iLinha);
            return `<tr class="${fora ? 'imp-linha-fora' : ''}">`
                + `<td class="imp-col-check"><input type="checkbox" ${fora ? '' : 'checked'}
                    onchange="_impAlternarLinha('${_impEscapaAspas(abaPreview)}', ${iLinha})"></td>`
                + `<td class="imp-col-linha">${iLinha + 1}</td>`
                + layout.colunas.map((_, ci) => {
                    const bruto = String(linha[ci] === undefined ? '' : linha[ci]);
                    return `<td><input class="imp-celula" size="${_impTamanhoDaCelula(bruto)}" value="${escapeHtml(bruto)}"
                        title="${escapeHtml(bruto)}" onchange="_impEditarCelula('${_impEscapaAspas(abaPreview)}', ${iLinha}, ${ci}, this.value)"></td>`;
                }).join('')
                + '</tr>';
        }).join('');

        const itensDaPreview = ehPers
            ? C.montarItensPersiana({ linhas: dados, mapa, inicio }).map(it => Object.assign(it, { aba: abaPreview }))
            : modoCor
            ? C.expandirPorCor({ linhas: dados, cabecalhoIndice: layout.cabecalhoIndice, mapa, colunasCor: coresColunas, colunas: layout.colunas, tipo: layout.tipo, aba: abaPreview })
            : C.montarItens({ linhas: dados, cabecalhoIndice: layout.cabecalhoIndice, mapa, tipo: layout.tipo, aba: abaPreview });
        const qtd = _impSemExcluidas(itensDaPreview).length;
        const tirados = itensDaPreview.length - qtd;

        return `<div class="card" style="margin-bottom:14px" id="imp-layout-${li}">
            <h4 style="margin:0 0 4px;color:var(--dark)">${layout.tipo === 'tecido' ? 'Tecidos' : (ehPers ? 'Persianas' : 'Materiais')} — ${layout.abas.length} aba(s)</h4>
            <p style="font-size:12px;color:var(--muted);margin:0 0 10px">${escapeHtml(layout.abas.join(', '))}</p>
            ${controles}
            <div class="imp-mapa-scroll"><table class="imp-mapa-tabela"><thead><tr>${cabecalhos}</tr></thead><tbody>${corpo}</tbody></table></div>
            <p style="font-size:12px;color:var(--muted);margin:8px 0 0">
                ${amostra.length} linha(s) de <strong>${escapeHtml(layout.abas[0])}</strong>${layout.abas.length > 1 ? ` — o mesmo mapeamento vale para as outras ${layout.abas.length - 1} aba(s)` : ''}.
                Dá ${qtd} item(ns) com o mapeamento atual${tirados ? ` — ${tirados} linha(s) desmarcada(s) ficam de fora` : ''}.
            </p>
            ${qtd === 0 ? `<p class="imp-nota-zero" onclick="_impAcenderErro(${li})" title="Clique para ver onde está o problema">${_impPorQueZeroItens(layout, mapa, modoCor, coresColunas)}<span class="imp-nota-acao">Clique para ver onde está</span></p>` : ''}
            ${mapa.preco >= 0 && mapa.preco_peca >= 0 ? `<p class="imp-nota-preco">
                As duas colunas de preço serão gravadas. ${layout.tipo === 'tecido'
                    ? 'O <strong>preço (corte)</strong> é que forma o preço de venda, porque o tecido é vendido por metro cortado; o preço por peça fica registrado para orçamento, sem margem aplicada.'
                    : 'O <strong>preço por peça</strong> é que forma o preço de venda; o preço (corte) fica registrado para orçamento, sem margem aplicada.'}
            </p>` : ''}
        </div>`;
    }).join('');

    return `
    <p style="font-size:13px;color:var(--muted);margin-bottom:12px">Diga o que é cada coluna — a escolha vale para a coluna inteira. Abas com o mesmo cabeçalho são mapeadas juntas. Desmarque as linhas que não quiser importar.</p>
    ${layouts.some(l => l.tipo === 'persiana') ? _impAvisoPersianasHTML() : ''}
    ${_impPainelProblemasHTML()}
    ${blocos}
    <div style="display:flex;justify-content:space-between;margin-top:8px">
        <button class="btn btn-outline" onclick="_impRenderPasso(2)">Voltar</button>
        <button class="btn btn-success" onclick="_impConcluirPasso3()">Continuar</button>
    </div>`;
}

function _impAlternarModoCor(indiceLayout) {
    const layout = _impLayoutsDistintos()[indiceLayout];
    if (_impEstado.cores[layout.assinatura]) delete _impEstado.cores[layout.assinatura];
    else _impEstado.cores[layout.assinatura] = [];
    _impRenderPreservandoRolagem(3);
}

function _impTrocarCabecalho(indiceLayout, valor) {
    const C = window.ImportadorCore;
    const layout = _impLayoutsDistintos()[indiceLayout];
    const indice = parseInt(valor, 10);
    const dados = _impEstado.planilha.abas[layout.abas[0]];
    // "Sem cabeçalho" (-1): sem linha de titulo nao ha rotulo nenhum vindo da
    // planilha — usa os rotulos posicionais, do mesmo jeito que a deteccao
    // automatica ja faz quando nao acha cabecalho nenhum.
    const colunas = indice === -1 ? _impRotulosPosicionais(dados) : (dados[indice] || []).map(c => C.normalizarNome(c));
    _impEstado.layouts[layout.assinatura] = {
        mapa: layout.tipo === 'persiana' ? C.sugerirMapeamentoPersiana(colunas)
            : (layout.tipo === 'kit' ? C.sugerirMapeamentoKit(colunas) : C.sugerirMapeamento(colunas)),
        cabecalhoIndice: indice
    };
    _impRenderPreservandoRolagem(3);
}

function _impTrocarPapel(indiceLayout, indiceColuna, papel) {
    const layout = _impLayoutsDistintos()[indiceLayout];
    const mapa = Object.assign({}, _impMapaDoLayout(layout));
    const cores = (_impEstado.cores[layout.assinatura] || []).filter(c => c !== indiceColuna);
    // um papel pertence a uma coluna so: limpa quem estava com ele
    Object.keys(mapa).forEach(k => { if (mapa[k] === indiceColuna) mapa[k] = -1; });
    if (papel === 'cor') cores.push(indiceColuna);
    else if (papel !== 'ignorar') mapa[papel] = indiceColuna;
    _impEstado.layouts[layout.assinatura] = { mapa, cabecalhoIndice: layout.cabecalhoIndice };
    if (_impEstado.cores[layout.assinatura]) _impEstado.cores[layout.assinatura] = cores.sort((a, b) => a - b);
    _impRenderPreservandoRolagem(3);
}

// O que falta num layout para ele poder ser importado. Devolve lista vazia
// quando esta tudo certo. Usada pelo painel de problemas e pelo Continuar.
// Zero itens com o mapeamento atual é quase sempre um mal-entendido, e dizer
// só "Dá 0 item(ns)" deixa o usuário sem saída. Esta linha diz o porquê, em
// palavras do dia a dia, e _impAlvoDoErro diz onde acender ao clicar nela.
function _impPorQueZeroItens(layout, mapa, modoCor, coresColunas) {
    if (modoCor && !coresColunas.length) {
        return 'Você marcou que esta aba tem preço por cor, mas não disse qual coluna é uma cor. '
            + 'Nesse modo, <strong>cada cor é uma coluna</strong> da planilha, com o preço daquela cor embaixo. '
            + 'Se na sua tabela a cor é só uma palavra ao lado do produto, desmarque a opção acima: '
            + 'cada linha já é um produto.';
    }
    if (modoCor) {
        return 'As colunas que você marcou como Cor não têm preço nas linhas — têm texto ou estão vazias. '
            + 'Marque as colunas que realmente têm os preços, ou desmarque "Esta aba tem preço por cor" '
            + 'se cada linha da sua tabela já é um produto.';
    }
    const faltas = _impFaltasDoLayout(layout);
    if (faltas.length) return 'Falta dizer qual coluna é <strong>' + faltas.join(', ') + '</strong>. '
        + 'Use os seletores no topo de cada coluna.';
    return 'Nenhuma linha tem código, nome e preço ao mesmo tempo. '
        + 'Confira se a linha de título está certa e se cada coluna aponta para o campo certo.';
}

// Onde acender quando o usuário clica no aviso: { cabecalho, colunas }.
function _impAlvoDoErro(li) {
    const C = window.ImportadorCore;
    const layout = _impLayoutsDistintos()[li];
    if (!layout) return null;
    const mapa = _impMapaDoLayout(layout);
    const coresColunas = _impEstado.cores[layout.assinatura] || [];
    const modoCor = !!_impEstado.cores[layout.assinatura];

    // Colunas já marcadas como Cor: o problema está nelas.
    if (modoCor && coresColunas.length) return { cabecalho: true, colunas: coresColunas };

    // Sem coluna de Cor: aponta as candidatas — as que não têm papel e cujas
    // células parecem preço. É onde o usuário precisa olhar.
    if (modoCor) {
        const dados = _impEstado.planilha.abas[layout.abas[0]] || [];
        const linhas = dados.slice(layout.cabecalhoIndice + 1, layout.cabecalhoIndice + 11);
        const temPapel = ci => Object.keys(mapa).some(k => mapa[k] === ci);
        const candidatas = [];
        for (let ci = 0; ci < layout.colunas.length; ci++) {
            if (temPapel(ci)) continue;
            const comPreco = linhas.filter(l => l && C.normalizarPreco(l[ci]).ok).length;
            if (comPreco >= 2) candidatas.push(ci);
        }
        return { cabecalho: true, colunas: candidatas };
    }
    return { cabecalho: true, colunas: [] };
}

// Rola até a tabela e pulsa o ponto errado. O destaque some sozinho: nada
// fica preso na tela depois que o usuário já entendeu onde olhar.
function _impAcenderErro(li) {
    const alvo = _impAlvoDoErro(li);
    const bloco = document.getElementById('imp-layout-' + li);
    if (!alvo || !bloco) return;

    bloco.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const area = bloco.querySelector('.imp-mapa-scroll');
    if (area) area.scrollTop = 0;

    const marcados = [];
    const acender = (el, classe) => { if (el) { el.classList.add(classe); marcados.push([el, classe]); } };

    if (alvo.cabecalho) bloco.querySelectorAll('.imp-mapa-tabela thead th').forEach(th => acender(th, 'imp-acende-cab'));
    alvo.colunas.forEach(ci => {
        // +3: a tabela tem a caixa de marcar e o número da linha antes das colunas.
        const n = ci + 3;
        bloco.querySelectorAll(`.imp-mapa-tabela thead th:nth-child(${n})`).forEach(th => acender(th, 'imp-acende-col'));
        bloco.querySelectorAll(`.imp-mapa-tabela tbody td:nth-child(${n})`).forEach(td => acender(td, 'imp-acende-col'));
    });
    if (area && alvo.colunas.length) {
        const primeira = bloco.querySelector(`.imp-mapa-tabela thead th:nth-child(${alvo.colunas[0] + 3})`);
        if (primeira) area.scrollLeft = Math.max(0, primeira.offsetLeft - 120);
    }

    setTimeout(() => marcados.forEach(([el, classe]) => el.classList.remove(classe)), 3200);
}

function _impFaltasDoLayout(layout) {
    const mapa = _impMapaDoLayout(layout);
    const faltas = [];
    if (mapa.codigo < 0) faltas.push('Código');
    if (mapa.nome < 0) faltas.push('Nome');
    if (layout.tipo === 'persiana') {
        // Persiana: modelo e custo por m² tambem sao obrigatorios; sem modo cor nem preco por peca.
        if (mapa.modelo < 0) faltas.push('Modelo');
        if (!(mapa.preco >= 0)) faltas.push('Custo por m²');
        return faltas;
    }
    if (layout.tipo === 'kit') {
        // Kit nao tem preco por peca nem modo cor: o preco e obrigatorio e ponto.
        if (!(mapa.preco >= 0)) faltas.push('Preço');
        return faltas;
    }
    const modoCor = !!_impEstado.cores[layout.assinatura];
    const emCor = (_impEstado.cores[layout.assinatura] || []).length > 0;
    if (modoCor && !emCor) {
        // Com "preco por cor" ligado e nenhuma coluna marcada como Cor, a aba
        // produz zero itens. Sem isto o usuario so descobria na ultima tela.
        faltas.push('ao menos uma coluna marcada como Cor');
        return faltas;
    }
    // Qualquer um dos dois papeis de preco serve: o custo sai de um ou do outro.
    if (!emCor && !(mapa.preco >= 0 || mapa.preco_peca >= 0)) faltas.push('Preço (ou Preço por peça)');
    return faltas;
}

function _impLayoutsComProblema() {
    return _impLayoutsDistintos()
        .map((layout, li) => ({ li, layout, faltas: _impFaltasDoLayout(layout) }))
        .filter(x => x.faltas.length);
}

// Painel no topo do passo 3 com cada layout que ainda nao da para importar.
// So aparece depois de o usuario tentar Continuar, para nao poluir a tela na
// primeira chegada, quando nada foi mapeado ainda. Some sozinho ao resolver.
function _impPainelProblemasHTML() {
    if (!_impEstado.mostrarProblemas) return '';
    const problemas = _impLayoutsComProblema();
    if (!problemas.length) return '';
    const linhas = problemas.map((p, i) => {
        const divisor = i > 0 ? 'border-top:1px solid var(--border)' : '';
        const semCabecalho = p.layout.cabecalhoIndice < 0;
        return `<div style="padding:8px 2px;cursor:pointer;${divisor}" onclick="_impIrParaLayout(${p.li})">
            <div style="font-size:13px;color:var(--dark)">
                <strong>${escapeHtml(p.layout.abas.join(', '))}</strong> — falta marcar: ${escapeHtml(p.faltas.join(', '))}
            </div>
            <div style="font-size:11px;color:var(--muted);margin-top:2px">
                ${semCabecalho ? 'Sem cabeçalho reconhecível. Escolha a linha do cabeçalho ou marque as colunas na mão.' : 'Clique para ir até esta tabela e ajustar.'}
            </div>
        </div>`;
    }).join('');
    return `<div class="card" style="margin-bottom:14px;border-color:var(--danger)">
        <h4 style="margin:0 0 4px;color:var(--dark)">Mapeamentos incompletos <span style="color:var(--muted);font-weight:400">(${problemas.length})</span></h4>
        <p style="font-size:12px;color:var(--muted);margin:0 0 8px">Clique num item para ir até a tabela e corrigir ali mesmo. Se a aba não interessa, volte ao passo 2 e marque como "Ignorar".</p>
        <div>${linhas}</div>
    </div>`;
}

// Rola ate o bloco do layout e o destaca por 2 segundos.
function _impIrParaLayout(indiceLayout) {
    const el = document.getElementById('imp-layout-' + indiceLayout);
    if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    el.classList.add('imp-linha-destaque');
    setTimeout(() => el.classList.remove('imp-linha-destaque'), 2000);
}

async function _impConcluirPasso3() {
    const layouts = _impLayoutsDistintos();
    for (const layout of layouts) {
        const mapa = _impMapaDoLayout(layout);
        // Uma fonte so de verdade: o painel de pendencias e o bloqueio do
        // Continuar leem a mesma funcao, senao divergem a cada regra nova.
        if (_impFaltasDoLayout(layout).length) {
            // Em vez de uma janela que some ao fechar, a lista de pendencias
            // fica fixa no topo do passo 3, clicavel, levando ate a tabela.
            _impEstado.mostrarProblemas = true;
            _impRenderPasso(3);
            const corpo = document.getElementById('imp-corpo');
            if (corpo) corpo.scrollTop = 0;
            toast('Há mapeamentos incompletos — veja a lista no topo da tela.', 'warning', 5000);
            return;
        }
        _impEstado.layouts[layout.assinatura] = { mapa, cabecalhoIndice: layout.cabecalhoIndice };
    }
    _impEstado.mostrarProblemas = false;
    _impRenderPasso(4);
}

// ── Passo 4: conferencia ─────────────────────────────────────────────────────
const CHAVE_SNAPSHOT = 'sc_imp_snap';

function _impColetarItens() {
    const C = window.ImportadorCore;
    const itens = [];
    _impEstado.planilha.ordem.forEach(aba => {
        const tipo = _impEstado.abas[aba];
        if (tipo === 'ignorar') return;
        const dados = _impEstado.planilha.abas[aba];
        // A assinatura precisa ser calculada do MESMO jeito que em
        // _impLayoutsDistintos (colunas posicionais quando nao ha cabecalho),
        // senao a chave nao bate com o que foi guardado em _impEstado.layouts
        // e a aba inteira some da conferencia sem aviso.
        const { indice, colunas: colunasDetectadas } = C.detectarCabecalho(dados);
        const colunas = indice === -1 ? _impRotulosPosicionais(dados) : colunasDetectadas;
        const assinatura = C.assinaturaDoLayout(colunas) + '#' + tipo;
        const layout = _impEstado.layouts[assinatura];
        if (!layout) return;
        if (tipo === 'kit') {
            // Kit pronto tem campos proprios (medida, descricao) e vai para
            // db.kits, nao para o catalogo: leitura e classificacao sao outras.
            const kits = C.montarItensKit({
                linhas: dados, mapa: layout.mapa,
                inicio: layout.cabecalhoIndice >= 0 ? layout.cabecalhoIndice + 1 : 0
            });
            kits.forEach(k => { k.aba = aba; k.tipo = 'kit'; });
            itens.push(...kits);
            return;
        }
        if (tipo === 'persiana') {
            // Persiana vai para db.persianas: campos proprios (modelo, limites, m²).
            const pers = C.montarItensPersiana({
                linhas: dados, mapa: layout.mapa,
                inicio: layout.cabecalhoIndice >= 0 ? layout.cabecalhoIndice + 1 : 0
            });
            pers.forEach(p => { p.aba = aba; p.tipo = 'persiana'; });
            itens.push(...pers);
            return;
        }
        const cores = _impEstado.cores[assinatura];
        if (cores && cores.length) {
            itens.push(...C.expandirPorCor({ linhas: dados, cabecalhoIndice: layout.cabecalhoIndice, mapa: layout.mapa, colunasCor: cores, colunas, tipo, aba }));
        } else {
            itens.push(...C.montarItens({ linhas: dados, cabecalhoIndice: layout.cabecalhoIndice, mapa: layout.mapa, tipo, aba }));
        }
    });
    // As linhas desmarcadas no passo 3 saem da importacao de vez: nao viram
    // item, nao aparecem na conferencia e nao entram em contagem nenhuma.
    return _impSemExcluidas(itens);
}

function _impPrepararConferencia() {
    const C = window.ImportadorCore;
    const todos = _impColetarItens();
    // Kits seguem por outra classificacao: o codigo deles disputa com kits,
    // materiais e tecidos, e o destino e db.kits.
    const itensKit = todos.filter(i => i.tipo === 'kit');
    const itensPers = todos.filter(i => i.tipo === 'persiana');
    const grupos = C.classificar({
        itens: todos.filter(i => i.tipo !== 'kit' && i.tipo !== 'persiana'),
        catalogo: db.catalogo,
        materiais: db.materiais,
        fornecedorId: _impEstado.fornecedor.id
    });
    _impPrepararKits(itensKit);
    _impPrepararPersianas(itensPers);
    // marcado/markup por entrada, decididos aqui e editaveis na tela
    const preparar = (lista, marcadoPadrao, markupFn) => lista.forEach(e => {
        e.marcado = marcadoPadrao;
        e.markup = markupFn(e);
    });
    // Com "margem por item" nenhuma linha nasce com margem: o usuário preenche
    // uma a uma aqui na conferência. Item que já existe mantém a margem dele
    // nos dois modos — atualizar um custo nunca mexe na margem antiga.
    const margemInicial = () => (_impEstado.margemModo === 'item' ? null : _impEstado.markupPadrao);
    preparar(grupos.novos, true, margemInicial);
    preparar(grupos.atualizados, true, e => C.markupDeExistente(e.existente));
    preparar(grupos.sem_markup, true, margemInicial);
    preparar(grupos.conflitos, false, margemInicial);
    preparar(grupos.nomes_repetidos, false, margemInicial);
    preparar(grupos.problemas, false, margemInicial);
    _impEstado.grupos = grupos;
}

// Quando a tabela trouxe os dois precos, mostra os dois sob o custo, para o
// usuario ver o que ficara registrado alem do valor que forma a venda.
function _impNotaDosPrecos(it) {
    if (it.preco_corte === null || it.preco_corte === undefined) return '';
    if (it.preco_peca === null || it.preco_peca === undefined) return '';
    return `<div style="font-size:11px;color:var(--muted)">corte ${_impMoeda(it.preco_corte)} · peça ${_impMoeda(it.preco_peca)}</div>`;
}

// ── Kits dentro do fluxo normal ─────────────────────────────────────────────

const _IMP_GRUPOS_KIT = [
    { chave: 'novos',       titulo: 'Kits novos',            ajuda: 'Serão criados como kits prontos, disponíveis para os pedidos.' },
    { chave: 'atualizados', titulo: 'Kits atualizados',      ajuda: 'Kit pronto que já existe com este código: preço e dados são atualizados. O saldo em estoque é preservado.' },
    { chave: 'conflitos',   titulo: 'Kits com código em uso', ajuda: 'O código já pertence a outro item do sistema, ou aparece repetido nesta tabela. Edite o código ou deixe desmarcado.' },
    { chave: 'problemas',   titulo: 'Kits com problema',     ajuda: 'Falta código, nome ou preço. Corrija o que falta ou deixe desmarcado.' }
];

function _impPrepararKits(itens) {
    const C = window.ImportadorCore;
    if (!itens.length) { _impEstado.gruposKit = null; return; }
    const grupos = C.classificarKits({
        itens, kits: db.kits, catalogo: db.catalogo, materiais: db.materiais, persianas: db.persianas
    });
    const margemInicial = () => (_impEstado.margemModo === 'item' ? null : _impEstado.markupPadrao);
    const preparar = (lista, marcado) => lista.forEach(e => {
        e.marcado = marcado;
        // Kit que já existe mantém a margem dele; atualizar custo não mexe nela.
        e.markup = e.existente ? C.markupDeExistente(e.existente) : margemInicial();
    });
    preparar(grupos.novos, true);
    preparar(grupos.atualizados, true);
    preparar(grupos.conflitos, false);
    preparar(grupos.problemas, false);
    _impEstado.gruposKit = grupos;
}

function _impTemKits() {
    const g = _impEstado.gruposKit;
    return !!g && _IMP_GRUPOS_KIT.some(d => (g[d.chave] || []).length);
}

function _impMarcadosKit() {
    const g = _impEstado.gruposKit;
    if (!g) return 0;
    return _IMP_GRUPOS_KIT.reduce((n, d) => n + (g[d.chave] || []).filter(e => e.marcado).length, 0);
}

function _impBlocosDeKitHTML() {
    const C = window.ImportadorCore;
    if (!_impTemKits()) return '';
    return _IMP_GRUPOS_KIT.map(def => {
        const lista = _impEstado.gruposKit[def.chave] || [];
        if (!lista.length) return '';
        const linhas = lista.map((e, i) => {
            const it = e.item;
            const venda = C.aplicarMarkup(it.preco_custo, e.markup);
            const motivo = e.motivo || it.problema;
            const alerta = motivo ? `<div style="font-size:11px;color:var(--muted)">⚠ ${escapeHtml(motivo)}</div>` : '';
            const antes = e.existente
                ? `<div style="font-size:11px;color:var(--muted)">antes: custo ${_impMoeda(e.existente.preco_custo || 0)} · venda ${_impMoeda(e.existente.preco || 0)}</div>`
                : '';
            return `<tr>
                <td><input type="checkbox" ${e.marcado ? 'checked' : ''} onchange="_impAlternarMarcadoKit('${def.chave}', ${i})"></td>
                <td style="font-size:12px;color:var(--muted)">${escapeHtml(it.aba || '')}</td>
                <td><input value="${escapeHtml(it.codigo)}" style="width:100px;font-size:12px" onchange="_impEditarCampoKit('${def.chave}', ${i}, 'codigo', this.value)"></td>
                <td><input value="${escapeHtml(it.nome)}" style="width:130px;font-size:12px" onchange="_impEditarCampoKit('${def.chave}', ${i}, 'nome', this.value)">${alerta}</td>
                <td><input value="${escapeHtml(it.medida || '')}" style="width:90px;font-size:12px" onchange="_impEditarCampoKit('${def.chave}', ${i}, 'medida', this.value)"></td>
                <td><input value="${escapeHtml(it.descricao || '')}" style="width:95px;font-size:12px" onchange="_impEditarCampoKit('${def.chave}', ${i}, 'descricao', this.value)"></td>
                <td><input type="text" inputmode="decimal" data-moeda placeholder="R$ 0,00" value="${it.preco_custo === null ? '' : MascarasCore.formatarMoeda(it.preco_custo)}" style="width:85px;font-size:12px" onchange="_impEditarCampoKit('${def.chave}', ${i}, 'preco_custo', this.value)"></td>
                <td><input type="number" step="1" value="${e.markup === null ? '' : e.markup}" style="width:65px;font-size:12px" onchange="_impEditarCampoKit('${def.chave}', ${i}, 'markup', this.value)"></td>
                <td>${_impMoeda(venda)}${antes}</td>
            </tr>`;
        }).join('');
        return `<div class="card" style="margin-bottom:14px">
            <h4 style="margin:0 0 2px;color:var(--dark)">${def.titulo} <span style="color:var(--muted);font-weight:400">(${lista.length})</span></h4>
            <p style="font-size:12px;color:var(--muted);margin:0 0 10px">${def.ajuda}</p>
            <div data-painel="kit-${def.chave}" style="max-height:260px;overflow:auto"><table>
                <thead><tr><th style="width:30px"></th><th>Aba</th><th>Código</th><th>Nome</th><th>Medida</th><th>Descrição</th><th>Custo</th><th>Margem %</th><th>Venda</th></tr></thead>
                <tbody>${linhas}</tbody>
            </table></div>
        </div>`;
    }).join('');
}

function _impAlternarMarcadoKit(chave, i) {
    _impRenderPasso4Preservando(() => {
        const e = _impEstado.gruposKit[chave][i];
        e.marcado = !e.marcado;
    });
}

function _impEditarCampoKit(chave, i, campo, valor) {
    const C = window.ImportadorCore;
    _impRenderPasso4Preservando(() => {
        const e = _impEstado.gruposKit[chave][i];
        if (campo === 'markup') {
            const v = parseFloat(valor);
            e.markup = isFinite(v) ? v : null;
        } else if (campo === 'preco_custo') {
            const p = C.normalizarPreco(valor);
            e.item.preco_custo = p.ok ? p.valor : null;
        } else if (campo === 'codigo') {
            e.item.codigo = C.normalizarCodigo(valor).codigo;
        } else if (campo === 'nome') {
            e.item.nome = C.normalizarNome(valor);
        } else {
            e.item[campo] = String(valor).trim();
        }
        // Código, nome e custo mudam a classificação: reclassifica preservando
        // margem e marcação, casadas pelo próprio objeto `item`.
        if (campo === 'codigo' || campo === 'nome' || campo === 'preco_custo') _impReclassificarKits();
    });
}

function _impReclassificarKits() {
    const C = window.ImportadorCore;
    const antes = new Map();
    _IMP_GRUPOS_KIT.forEach(d => (_impEstado.gruposKit[d.chave] || []).forEach(e => {
        antes.set(e.item, { markup: e.markup, marcado: e.marcado });
    }));
    const itens = [...antes.keys()];
    itens.forEach(it => {
        const faltas = [];
        if (!it.codigo) faltas.push('código');
        if (!it.nome) faltas.push('nome');
        if (it.preco_custo === null) faltas.push('preço');
        it.problema = faltas.length ? 'Falta ' + faltas.join(', ') : null;
    });
    const grupos = C.classificarKits({ itens, kits: db.kits, catalogo: db.catalogo, materiais: db.materiais, persianas: db.persianas });
    _IMP_GRUPOS_KIT.forEach(d => (grupos[d.chave] || []).forEach(e => {
        const guardado = antes.get(e.item);
        e.markup = guardado ? guardado.markup : null;
        e.marcado = guardado ? guardado.marcado : false;
    }));
    _impEstado.gruposKit = grupos;
}

// Decisões de kit a gravar, e as pendências que impedem a gravação.
function _impDecisoesDeKit() {
    const decisoes = [];
    const barradas = [];
    if (!_impEstado.gruposKit) return { decisoes, barradas };
    _IMP_GRUPOS_KIT.forEach(def => (_impEstado.gruposKit[def.chave] || []).forEach(e => {
        if (!e.marcado) return;
        if (def.chave === 'conflitos' || def.chave === 'problemas') {
            barradas.push('• ' + (e.item.codigo || '(sem código)') + ': ' + (e.motivo || e.item.problema || 'pendência'));
            return;
        }
        decisoes.push({ item: e.item, existente: e.existente || null, markup: e.markup,
                        acao: e.existente ? 'atualizar' : 'criar' });
    }));
    return { decisoes, barradas };
}

// ── Persianas dentro do fluxo normal ────────────────────────────────────────
// Mesmo molde dos kits: lista e classificação próprias (db.persianas), sem
// passar pelo caminho de tecido/material.

const _IMP_GRUPOS_PERS = [
    { chave: 'novos',       titulo: 'Persianas novas',            ajuda: 'Serão criadas na categoria Persianas, cobradas por m².' },
    { chave: 'atualizados', titulo: 'Persianas atualizadas',      ajuda: 'Persiana que já existe com este código: custo, preço e dados são atualizados. O saldo em estoque é preservado.' },
    { chave: 'conflitos',   titulo: 'Persianas com conflito',     ajuda: 'O código já pertence a outro item do sistema (ou a outro fornecedor), ou o nome e modelo já existem. Edite ou deixe desmarcado.' },
    { chave: 'problemas',   titulo: 'Persianas com problema',     ajuda: 'Falta código, modelo, nome ou custo, ou a unidade não é m². Corrija o que falta ou deixe desmarcado.' }
];

function _impPrepararPersianas(itens) {
    const C = window.ImportadorCore;
    if (!itens.length) { _impEstado.gruposPers = null; return; }
    const grupos = C.classificarPersianas({
        itens, persianas: db.persianas, kits: db.kits, catalogo: db.catalogo, materiais: db.materiais,
        fornecedorId: _impEstado.fornecedor.id
    });
    const margemInicial = () => (_impEstado.margemModo === 'item' ? null : _impEstado.markupPadrao);
    const preparar = (lista, marcado, herdaMargem) => lista.forEach(e => {
        e.marcado = marcado;
        // Persiana que já existe mantém a margem dela; sem margem registrada, vale a escolhida na importação.
        const doExistente = herdaMargem && e.existente ? C.markupDeExistente(e.existente) : null;
        e.markup = doExistente !== null ? doExistente : margemInicial();
    });
    preparar(grupos.novos, true, false);
    preparar(grupos.atualizados, true, true);
    preparar(grupos.conflitos, false, false);
    preparar(grupos.problemas, false, false);
    _impEstado.gruposPers = grupos;
}

function _impTemPersianas() {
    const g = _impEstado.gruposPers;
    return !!g && _IMP_GRUPOS_PERS.some(d => (g[d.chave] || []).length);
}

function _impMarcadosPers() {
    const g = _impEstado.gruposPers;
    if (!g) return 0;
    return _IMP_GRUPOS_PERS.reduce((n, d) => n + (g[d.chave] || []).filter(e => e.marcado).length, 0);
}

function _impBlocosDePersianaHTML() {
    const C = window.ImportadorCore;
    if (!_impTemPersianas()) return '';
    return _IMP_GRUPOS_PERS.map(def => {
        const lista = _impEstado.gruposPers[def.chave] || [];
        if (!lista.length) return '';
        const linhas = lista.map((e, i) => {
            const it = e.item;
            const venda = C.aplicarMarkup(it.preco_custo, e.markup);
            const motivo = e.motivo || it.problema;
            const alerta = motivo ? `<div style="font-size:11px;color:var(--muted)">⚠ ${escapeHtml(motivo)}</div>` : '';
            const antes = e.existente && def.chave === 'atualizados'
                ? `<div style="font-size:11px;color:var(--muted)">antes: custo ${_impMoeda(e.existente.preco_custo || 0)} · venda ${_impMoeda(e.existente.preco || 0)}</div>`
                : '';
            const limites = [it.area_minima ? 'mín. ' + it.area_minima + ' m²' : '', it.largura_max ? 'larg. máx. ' + it.largura_max + ' m' : '', it.altura_max ? 'alt. máx. ' + it.altura_max + ' m' : '']
                .filter(Boolean).join(' · ');
            return `<tr>
                <td><input type="checkbox" ${e.marcado ? 'checked' : ''} onchange="_impAlternarMarcadoPers('${def.chave}', ${i})"></td>
                <td style="font-size:12px;color:var(--muted)">${escapeHtml(it.aba || '')}</td>
                <td><input value="${escapeHtml(it.codigo)}" style="width:100px;font-size:12px" onchange="_impEditarCampoPers('${def.chave}', ${i}, 'codigo', this.value)"></td>
                <td><input value="${escapeHtml(it.modelo || '')}" style="width:100px;font-size:12px" onchange="_impEditarCampoPers('${def.chave}', ${i}, 'modelo', this.value)"></td>
                <td><input value="${escapeHtml(it.nome)}" style="width:130px;font-size:12px" onchange="_impEditarCampoPers('${def.chave}', ${i}, 'nome', this.value)">${alerta}<div style="font-size:11px;color:var(--muted)">${escapeHtml(limites)}</div></td>
                <td><input type="text" inputmode="decimal" data-moeda placeholder="R$ 0,00" value="${it.preco_custo === null ? '' : MascarasCore.formatarMoeda(it.preco_custo)}" style="width:85px;font-size:12px" onchange="_impEditarCampoPers('${def.chave}', ${i}, 'preco_custo', this.value)"></td>
                <td><input type="number" step="1" value="${e.markup === null ? '' : e.markup}" style="width:65px;font-size:12px" onchange="_impEditarCampoPers('${def.chave}', ${i}, 'markup', this.value)"></td>
                <td>${_impMoeda(venda)}${antes}</td>
            </tr>`;
        }).join('');
        return `<div class="card" style="margin-bottom:14px">
            <h4 style="margin:0 0 2px;color:var(--dark)">${def.titulo} <span style="color:var(--muted);font-weight:400">(${lista.length})</span></h4>
            <p style="font-size:12px;color:var(--muted);margin:0 0 10px">${def.ajuda}</p>
            <div data-painel="pers-${def.chave}" style="max-height:260px;overflow:auto"><table>
                <thead><tr><th style="width:30px"></th><th>Aba</th><th>Código</th><th>Modelo</th><th>Nome</th><th>Custo por m²</th><th>Margem %</th><th>Venda por m²</th></tr></thead>
                <tbody>${linhas}</tbody>
            </table></div>
        </div>`;
    }).join('');
}

function _impAlternarMarcadoPers(chave, i) {
    _impRenderPasso4Preservando(() => {
        const e = _impEstado.gruposPers[chave][i];
        e.marcado = !e.marcado;
    });
}

function _impEditarCampoPers(chave, i, campo, valor) {
    const C = window.ImportadorCore;
    _impRenderPasso4Preservando(() => {
        const e = _impEstado.gruposPers[chave][i];
        if (campo === 'markup') {
            const v = parseFloat(valor);
            e.markup = isFinite(v) ? v : null;
        } else if (campo === 'preco_custo') {
            const p = C.normalizarPreco(valor);
            e.item.preco_custo = p.ok && p.valor > 0 ? p.valor : null;
        } else if (campo === 'codigo') {
            e.item.codigo = C.normalizarCodigo(valor).codigo;
        } else {
            e.item[campo] = C.normalizarNome(valor);
        }
        if (campo === 'codigo' || campo === 'modelo' || campo === 'nome' || campo === 'preco_custo') _impReclassificarPersianas();
    });
}

// Código, modelo, nome e custo mudam a classificação: reclassifica preservando
// margem e marcação, casadas pelo próprio objeto `item`.
function _impReclassificarPersianas() {
    const C = window.ImportadorCore;
    const antes = new Map();
    _IMP_GRUPOS_PERS.forEach(d => (_impEstado.gruposPers[d.chave] || []).forEach(e => {
        antes.set(e.item, { markup: e.markup, marcado: e.marcado });
    }));
    const itens = [...antes.keys()];
    itens.forEach(it => {
        const faltas = [];
        if (!it.codigo) faltas.push('código');
        if (!it.modelo) faltas.push('modelo');
        if (!it.nome) faltas.push('nome');
        if (it.preco_custo === null) faltas.push('custo por m²');
        const todos = (faltas.length ? ['Falta ' + faltas.join(', ')] : []).concat(it.fixos || []);
        it.problema = todos.length ? todos.join('; ') : null;
    });
    const grupos = C.classificarPersianas({
        itens, persianas: db.persianas, kits: db.kits, catalogo: db.catalogo, materiais: db.materiais,
        fornecedorId: _impEstado.fornecedor.id
    });
    _IMP_GRUPOS_PERS.forEach(d => (grupos[d.chave] || []).forEach(e => {
        const guardado = antes.get(e.item);
        e.markup = guardado ? guardado.markup : null;
        e.marcado = guardado ? guardado.marcado : false;
    }));
    _impEstado.gruposPers = grupos;
}

// Decisões de persiana a gravar, e as pendências que impedem a gravação.
// `outras` são as decisões de tecido/material/kit: um código não pode valer
// para duas categorias na mesma importação.
function _impDecisoesDePersianas(outras) {
    const decisoes = [];
    const barradas = [];
    if (!_impEstado.gruposPers) return { decisoes, barradas };
    const C = window.ImportadorCore;
    const usados = new Set((outras || []).filter(d => d.item && d.acao !== 'ignorar')
        .map(d => C.normalizarCodigo(d.item.codigo).codigo));
    _IMP_GRUPOS_PERS.forEach(def => (_impEstado.gruposPers[def.chave] || []).forEach(e => {
        if (!e.marcado) return;
        if (def.chave === 'conflitos' || def.chave === 'problemas') {
            barradas.push('• ' + (e.item.codigo || '(sem código)') + ': ' + (e.motivo || e.item.problema || 'pendência'));
            return;
        }
        if (usados.has(e.item.codigo)) {
            barradas.push('• ' + e.item.codigo + ': o código também está sendo gravado como tecido, material ou kit nesta importação');
            return;
        }
        decisoes.push({ item: e.item, existente: e.existente || null, markup: e.markup,
                        acao: e.existente ? 'atualizar' : 'criar' });
    }));
    return { decisoes, barradas };
}

const _IMP_GRUPOS = [
    { chave: 'novos',           titulo: 'Novos',                   ajuda: 'Serão criados com a margem informada.' },
    { chave: 'atualizados',     titulo: 'Atualizados',             ajuda: 'Custo novo, venda recalculada com a margem atual do item.' },
    { chave: 'sem_markup',      titulo: 'Sem margem registrada',   ajuda: 'O item já existe mas não tem margem. Defina uma para cada linha.' },
    { chave: 'conflitos',       titulo: 'Conflitos de código',     ajuda: 'O código já é de outro fornecedor, ou já pertence a um item do outro tipo. Edite o código ou desmarque.' },
    { chave: 'nomes_repetidos', titulo: 'Nomes repetidos',         ajuda: 'O nome já pertence a outro produto. Edite o nome ou desmarque.' },
    { chave: 'problemas',       titulo: 'Com problema',            ajuda: 'Preço ilegível, código ou nome faltando, ou mudança de layout na planilha. Corrija o que falta ou deixe desmarcado.' }
];

// Com "margem por item" as linhas novas chegam sem markup, e deixar em branco
// grava a venda igual ao custo. O texto do grupo precisa dizer isso.
function _impAjudaDoGrupo(def) {
    if (def.chave === 'novos' && _impEstado.margemModo === 'item') {
        return 'Defina a margem de cada linha. Linha deixada em branco entra com a venda igual ao custo.';
    }
    return def.ajuda;
}

// Percorre as linhas marcadas na ordem de importacao (ordem dos grupos e,
// dentro de cada grupo, ordem do array — que veio de _impColetarItens).
function _impLinhasMarcadas() {
    const linhas = [];
    _IMP_GRUPOS.forEach(def => {
        (_impEstado.grupos[def.chave] || []).forEach((entrada, indice) => {
            if (entrada.marcado && entrada.item) linhas.push({ chave: def.chave, indice, entrada });
        });
    });
    return linhas;
}

// Codigos que aparecem mais de uma vez entre as linhas marcadas.
function _impDuplicadosNoLote() {
    const porCodigo = new Map();
    _impLinhasMarcadas().forEach(l => {
        const c = l.entrada.item.codigo;
        if (!porCodigo.has(c)) porCodigo.set(c, []);
        porCodigo.get(c).push({ chave: l.chave, indice: l.indice });
    });
    const dups = [];
    porCodigo.forEach((ocorrencias, codigo) => {
        if (ocorrencias.length > 1) dups.push({ codigo, ocorrencias });
    });
    return dups;
}

// Conjunto de codigos ja ocupados: o catalogo, os materiais e as linhas marcadas.
function _impCodigosOcupados() {
    const C = window.ImportadorCore;
    const { porCodigo } = C.indexarExistentes(db.catalogo, db.materiais);
    const ocupados = new Set(porCodigo.keys());
    _impLinhasMarcadas().forEach(l => ocupados.add(l.entrada.item.codigo));
    return ocupados;
}

// Quantas vezes cada nome (em minusculas) aparece no catalogo, nos materiais e
// nas linhas marcadas. E contagem, nao conjunto, para saber se um nome colide
// com OUTRA linha ou se a unica ocorrencia e a propria linha sendo renomeada.
function _impContagemDeNomes() {
    const C = window.ImportadorCore;
    const { porNome } = C.indexarExistentes(db.catalogo, db.materiais);
    const contagem = new Map();
    const somar = nome => {
        const chave = C.normalizarNome(nome).toLowerCase();
        if (!chave) return;
        contagem.set(chave, (contagem.get(chave) || 0) + 1);
    };
    porNome.forEach(achado => somar(achado.registro.nome));
    _impLinhasMarcadas().forEach(l => somar(l.entrada.item.nome));
    return contagem;
}

// Ponto unico por onde toda mudanca de estado do passo 4 passa antes de
// redesenhar. Com centenas de linhas, um redesenho completo (innerHTML)
// jogava o scroll — do corpo do modal e do painel rolavel de cada grupo — de
// volta ao topo a cada marcar/desmarcar/editar. Captura a posicao antes,
// aplica a mudanca, redesenha e restaura a posicao (e o foco/cursor da busca,
// quando for o caso) depois.
//
// NAO substitui o redesenho completo por atualizacao cirurgica do DOM: o
// invariante da Task 13 continua valendo — `_impRenderPasso(4)` so redesenha
// a partir de `_impEstado.grupos`, nunca reclassifica.
function _impRenderPasso4Preservando(mudar) {
    _impRenderPreservandoRolagem(4, mudar);
}

// Redesenha um passo devolvendo a rolagem ao ponto em que estava — a do corpo
// do modal e a de cada area rolavel interna (tabelas do passo 3, paineis do
// passo 4). Sem isto, escolher o papel de uma coluna la embaixo jogava a tela
// de volta ao topo a cada clique.
function _impRenderPreservandoRolagem(n, mudar) {
    _impPreservandoRolagem('imp-corpo', () => {
        if (typeof mudar === 'function') mudar();
        _impRenderPasso(n);
    });
}

// Guarda a rolagem (e o foco do campo de busca) em torno de um redesenho
// qualquer. Usada pelo importador de produtos e pelo de kits.
function _impPreservandoRolagem(corpoId, render) {
    const corpo = document.getElementById(corpoId);
    const scrollCorpo = corpo ? corpo.scrollTop : 0;
    const paineis = {};
    if (corpo) {
        corpo.querySelectorAll('[data-painel]').forEach(el => {
            paineis[el.getAttribute('data-painel')] = el.scrollTop;
        });
        corpo.querySelectorAll('.imp-mapa-scroll').forEach((el, i) => {
            paineis['mapa-' + i] = el.scrollTop;
            paineis['mapa-x-' + i] = el.scrollLeft;
        });
    }
    const campoBusca = document.getElementById('imp-busca');
    const buscaComFoco = !!campoBusca && campoBusca === document.activeElement;
    const selecao = campoBusca ? [campoBusca.selectionStart, campoBusca.selectionEnd] : null;

    render();

    const corpoNovo = document.getElementById(corpoId);
    if (corpoNovo) {
        corpoNovo.scrollTop = scrollCorpo;
        corpoNovo.querySelectorAll('[data-painel]').forEach(el => {
            const chave = el.getAttribute('data-painel');
            if (Object.prototype.hasOwnProperty.call(paineis, chave)) el.scrollTop = paineis[chave];
        });
        corpoNovo.querySelectorAll('.imp-mapa-scroll').forEach((el, i) => {
            if (paineis['mapa-' + i] !== undefined) el.scrollTop = paineis['mapa-' + i];
            if (paineis['mapa-x-' + i] !== undefined) el.scrollLeft = paineis['mapa-x-' + i];
        });
    }
    if (buscaComFoco) {
        const campoBuscaNovo = document.getElementById('imp-busca');
        if (campoBuscaNovo) {
            campoBuscaNovo.focus();
            if (selecao && selecao[0] !== null && selecao[0] !== undefined) {
                try { campoBuscaNovo.setSelectionRange(selecao[0], selecao[1]); } catch (e) { /* alguns navegadores recusam — sem problema */ }
            }
        }
    }
}

function _impDiferenciarDuplicados() {
    const C = window.ImportadorCore;
    const dups = _impDuplicadosNoLote();
    if (!dups.length) return;
    let renomeados = 0;
    _impRenderPasso4Preservando(() => {
        const ocupados = _impCodigosOcupados();
        const nomes = _impContagemDeNomes();
        dups.forEach(d => {
            // a primeira ocorrencia mantem o codigo; da segunda em diante, sufixo
            d.ocorrencias.slice(1).forEach(o => {
                const entrada = _impEstado.grupos[o.chave][o.indice];
                const novo = C.codigoLivre(entrada.item.codigo + 'D', ocupados);
                entrada.item.codigo = novo;
                ocupados.add(novo);
                renomeados++;

                // O nome tambem precisa ser diferenciado: codigos distintos com o
                // mesmo nome passam hoje e travam a importacao do mes seguinte.
                // So renomeia quando o nome e mesmo compartilhado com outra linha.
                const chave = C.normalizarNome(entrada.item.nome).toLowerCase();
                if ((nomes.get(chave) || 0) > 1) {
                    const nomeNovo = C.nomeLivre(entrada.item.nome, new Set(nomes.keys()));
                    nomes.set(chave, nomes.get(chave) - 1);
                    nomes.set(nomeNovo.toLowerCase(), 1);
                    entrada.item.nome = nomeNovo;
                }
            });
        });
    });
    toast(`${renomeados} código(s) diferenciado(s) com "D".`, 'success');
}

function _impDescartarDuplicados() {
    const dups = _impDuplicadosNoLote();
    if (!dups.length) return;
    let descartados = 0;
    _impRenderPasso4Preservando(() => {
        dups.forEach(d => {
            d.ocorrencias.slice(1).forEach(o => {
                _impEstado.grupos[o.chave][o.indice].marcado = false;
                descartados++;
            });
        });
    });
    toast(`${descartados} linha(s) repetida(s) desmarcada(s).`, 'info');
}

// Painel que aparece no topo do passo 4 quando ha codigo repetido no lote.
function _impPainelDuplicadosHTML() {
    const dups = _impDuplicadosNoLote();
    if (!dups.length) return '';
    const lista = dups.slice(0, 10)
        .map(d => `${escapeHtml(d.codigo)} (${d.ocorrencias.length}×)`).join(' · ');
    const resto = dups.length > 10 ? ` e mais ${dups.length - 10}` : '';
    return `<div class="card" style="margin-bottom:14px;border-color:var(--primary)">
        <h4 style="margin:0 0 4px;color:var(--dark)">Códigos repetidos nesta importação <span style="color:var(--muted);font-weight:400">(${dups.length})</span></h4>
        <p style="font-size:12px;color:var(--muted);margin:0 0 8px">${lista}${resto}</p>
        <p style="font-size:12px;color:var(--muted);margin:0 0 10px">Código é único no sistema, então a gravação fica bloqueada enquanto houver repetição. A primeira ocorrência de cada código é sempre preservada.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
            <button class="btn btn-sm" onclick="_impDiferenciarDuplicados()">Diferenciar com "D"</button>
            <button class="btn btn-outline btn-sm" onclick="_impDescartarDuplicados()">Descartar os repetidos</button>
        </div>
    </div>`;
}

// Monta as decisoes exatamente como _impGravar as gravaria, a partir do
// estado ATUAL da tela (marcado/desmarcado, edicoes de codigo/nome/custo).
// Usada tanto por _impGravar quanto pelo painel de pendencias, que precisa
// refletir a cada redesenho o que seria gravado agora — nao so depois de
// apertar o botao.
function _impMontarDecisoes() {
    const C = window.ImportadorCore;
    const g = _impEstado.grupos;
    const decisoes = [];
    _IMP_GRUPOS.forEach(def => {
        g[def.chave].forEach(e => {
            if (!e.marcado || e.item.preco_custo === null) {
                decisoes.push({ item: e.item, existente: e.existente, markup: e.markup, acao: 'ignorar' });
                return;
            }
            // a acao sai do codigo atual do item, nao do grupo: se o usuario
            // editou o codigo de um conflito, isto vira "criar" sozinho
            const r = C.resolverAcao(e.item, db.catalogo, db.materiais);
            decisoes.push({ item: e.item, existente: r.existente, markup: e.markup, acao: r.acao });
        });
    });
    return decisoes;
}

// Pendencias que bloqueiam a gravacao, calculadas sobre as decisoes atuais.
function _impPendenciasAtuais() {
    const C = window.ImportadorCore;
    return C.validarDecisoesDetalhado(_impMontarDecisoes(), db.catalogo, db.materiais);
}

// Acha, entre as linhas marcadas, a que corresponde a uma pendencia (pelo
// codigo e/ou nome que validarDecisoesDetalhado devolveu).
function _impLinhaDaPendencia(pendencia) {
    return _impLinhasMarcadas().find(l => {
        const it = l.entrada.item;
        const codigoBate = pendencia.codigo === null || pendencia.codigo === undefined || it.codigo === pendencia.codigo;
        const nomeBate = pendencia.nome === null || pendencia.nome === undefined || it.nome === pendencia.nome;
        // ao menos um dos dois campos precisa ter vindo preenchido na pendencia
        return (pendencia.codigo || pendencia.nome) && codigoBate && nomeBate;
    });
}

// Painel fixo no topo do passo 4 com cada pendencia que impede gravar,
// logo abaixo do painel de codigos repetidos. Aparece sempre que houver
// pendencia (nao so depois de apertar Gravar) e some sozinho quando a
// ultima for resolvida, porque e recalculado a cada redesenho.
function _impPainelPendenciasHTML() {
    const pendencias = _impPendenciasAtuais();
    if (!pendencias.length) return '';
    const linhas = pendencias.map((p, i) => {
        const divisor = i > 0 ? 'border-top:1px solid var(--border)' : '';
        return `<div style="padding:8px 2px;cursor:pointer;${divisor}" onclick="_impIrParaPendencia(${i})">
            <span style="font-size:13px;color:var(--dark)">${escapeHtml(p.mensagem)}</span>
        </div>`;
    }).join('');
    return `<div class="card" style="margin-bottom:14px;border-color:var(--danger)">
        <h4 style="margin:0 0 4px;color:var(--dark)">Pendências que impedem gravar <span style="color:var(--muted);font-weight:400">(${pendencias.length})</span></h4>
        <p style="font-size:12px;color:var(--muted);margin:0 0 8px">Clique numa pendência para ir até a linha do produto.</p>
        <div>${linhas}</div>
    </div>`;
}

// Clique numa pendencia do painel: rola ate a linha do produto culpado e a
// destaca por 2 segundos. Se a busca estiver escondendo a linha alvo, limpa
// a busca antes de rolar — senao o clique nao leva a lugar nenhum.
function _impIrParaPendencia(indice) {
    const pendencias = _impPendenciasAtuais();
    const p = pendencias[indice];
    if (!p) return;
    const alvo = _impLinhaDaPendencia(p);
    if (!alvo) return;

    if (_impEstado.busca) {
        _impRenderPasso4Preservando(() => { _impEstado.busca = ''; });
    }

    const id = 'imp-linha-' + alvo.chave + '-' + alvo.indice;
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.classList.add('imp-linha-destaque');
    setTimeout(() => el.classList.remove('imp-linha-destaque'), 2000);
}

// Compara sem diferenciar maiusculas/minusculas nem acento, para a busca do
// passo 4 achar "JACQUARD" digitando "jacquard" e "VOIL" digitando "voil".
function _impNormalizarBusca(s) {
    return String(s === null || s === undefined ? '' : s)
        .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// So filtra a TELA — nunca o que sera gravado. Preserva scroll e foco/cursor
// do campo de busca, porque o oninput redesenha a cada letra digitada.
function _impBuscar(valor) {
    _impRenderPasso4Preservando(() => { _impEstado.busca = valor; });
}

function _impLimparBusca() {
    _impRenderPasso4Preservando(() => { _impEstado.busca = ''; });
}

function _impPasso4HTML() {
    const g = _impEstado.grupos;
    const buscaAtual = _impEstado.busca || '';
    const buscaNormalizada = _impNormalizarBusca(buscaAtual);

    const campoBuscaHTML = `
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px">
        <input type="text" id="imp-busca" value="${escapeHtml(buscaAtual)}"
            placeholder="Buscar por código ou nome…"
            oninput="_impBuscar(this.value)"
            onkeydown="if (event.key === 'Escape') _impLimparBusca();"
            style="flex:1">
        ${buscaAtual ? `<button type="button" class="btn btn-outline btn-sm" onclick="_impLimparBusca()">Limpar busca</button>` : ''}
    </div>
    ${buscaAtual ? `<p style="font-size:12px;color:var(--muted);margin:0 0 12px">Filtrando por «${escapeHtml(buscaAtual)}» — a gravação considera todos os itens, não só os visíveis.</p>` : ''}`;

    const blocos = _IMP_GRUPOS.map(def => {
        const lista = g[def.chave];
        if (!lista.length) return '';

        // O indice passado a _impAlternarMarcado/_impEditarCampo e sempre o
        // indice REAL no array do grupo — nunca o da lista filtrada — para a
        // busca continuar so visual.
        const comIndice = lista.map((e, i) => ({ e, i }));
        const visiveis = buscaNormalizada
            ? comIndice.filter(({ e }) => _impNormalizarBusca(e.item.codigo).includes(buscaNormalizada)
                || _impNormalizarBusca(e.item.nome).includes(buscaNormalizada))
            : comIndice;
        if (buscaNormalizada && !visiveis.length) return '';

        const linhas = visiveis.map(({ e, i }) => {
            const it = e.item;
            const venda = window.ImportadorCore.aplicarMarkup(it.preco_custo, e.markup);
            const antes = e.existente
                ? `<div style="font-size:11px;color:var(--muted)">antes: custo ${_impMoeda(e.existente.preco_custo || 0)} · venda ${_impMoeda(e.existente.preco || 0)}</div>`
                : '';
            const alerta = (e.motivo ? [e.motivo] : []).concat(it.avisos)
                .map(a => `<div style="font-size:11px;color:var(--muted)">⚠ ${escapeHtml(a)}</div>`).join('');
            return `<tr id="imp-linha-${def.chave}-${i}">
                <td><input type="checkbox" ${e.marcado ? 'checked' : ''} onchange="_impAlternarMarcado('${def.chave}', ${i})"></td>
                <td style="font-size:12px;color:var(--muted)">${escapeHtml(it.aba)}</td>
                <td><input value="${escapeHtml(it.codigo)}" style="width:110px;font-size:12px" onchange="_impEditarCampo('${def.chave}', ${i}, 'codigo', this.value)"></td>
                <td><input value="${escapeHtml(it.nome)}" style="width:220px;font-size:12px" onchange="_impEditarCampo('${def.chave}', ${i}, 'nome', this.value)">${alerta}</td>
                <td><input type="text" inputmode="decimal" data-moeda placeholder="R$ 0,00" value="${it.preco_custo === null ? '' : MascarasCore.formatarMoeda(it.preco_custo)}" style="width:90px;font-size:12px" onchange="_impEditarCampo('${def.chave}', ${i}, 'preco_custo', this.value)">${_impNotaDosPrecos(it)}</td>
                <td><input type="number" step="1" value="${e.markup === null ? '' : e.markup}" style="width:70px;font-size:12px" onchange="_impEditarCampo('${def.chave}', ${i}, 'markup', this.value)"></td>
                <td>${_impMoeda(venda)}${antes}</td>
            </tr>`;
        }).join('');

        const contagem = buscaNormalizada
            ? `${visiveis.length} de ${lista.length}`
            : `${lista.length}`;

        return `<div class="card" style="margin-bottom:14px">
            <h4 style="margin:0 0 2px;color:var(--dark)">${def.titulo} <span style="color:var(--muted);font-weight:400">(${contagem})</span></h4>
            <p style="font-size:12px;color:var(--muted);margin:0 0 10px">${_impAjudaDoGrupo(def)}</p>
            <div data-painel="${def.chave}" style="max-height:260px;overflow:auto"><table>
                <thead><tr><th></th><th>Aba</th><th>Código</th><th>Nome</th><th>Custo</th><th>Margem %</th><th>Venda</th></tr></thead>
                <tbody>${linhas}</tbody>
            </table></div>
        </div>`;
    }).join('');

    const sumiram = g.sumiram.length
        ? `<div class="card" style="margin-bottom:14px">
            <h4 style="margin:0 0 2px;color:var(--dark)">Sumiram da tabela <span style="color:var(--muted);font-weight:400">(${g.sumiram.length})</span></h4>
            <p style="font-size:12px;color:var(--muted);margin:0">Estão cadastrados e não vieram nesta tabela. Nada será alterado neles.</p>
            <p style="font-size:12px;margin:8px 0 0">${g.sumiram.slice(0, 20).map(e => escapeHtml(e.existente.referencia || e.existente.nome)).join(', ')}${g.sumiram.length > 20 ? '…' : ''}</p>
        </div>` : '';

    const marcados = _IMP_GRUPOS.reduce((n, d) => n + g[d.chave].filter(e => e.marcado).length, 0)
        + _impMarcadosKit() + _impMarcadosPers();

    return `
    <p style="font-size:13px;color:var(--muted);margin-bottom:12px">Confira e ajuste o que quiser. Só as linhas marcadas serão gravadas.</p>
    ${_impTemPersianas() ? _impAvisoPersianasHTML() : ''}
    ${campoBuscaHTML}
    ${_impPainelDuplicadosHTML()}
    ${_impPainelPendenciasHTML()}
    ${blocos}${sumiram}${_impBlocosDeKitHTML()}${_impBlocosDePersianaHTML()}
    <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin:6px 0 14px;cursor:pointer">
        <input type="checkbox" id="imp-salvar-perfil" checked> Salvar este mapeamento como perfil deste fornecedor
    </label>
    <div style="display:flex;justify-content:space-between;align-items:center">
        <button class="btn btn-outline" onclick="_impVoltarAoPasso3()">Voltar</button>
        <button class="btn btn-success" onclick="_impGravar()">Gravar ${marcados} item(ns)</button>
    </div>`;
}

// Voltar do passo 4 para o 3 pode mudar o mapeamento de colunas — limpa os
// grupos para que a proxima entrada no passo 4 reclassifique do zero.
function _impVoltarAoPasso3() {
    _impEstado.grupos = null;
    _impRenderPasso(3);
}

function _impAlternarMarcado(chave, i) {
    _impRenderPasso4Preservando(() => {
        const e = _impEstado.grupos[chave][i];
        e.marcado = !e.marcado;
    });
}

function _impEditarCampo(chave, i, campo, valor) {
    const C = window.ImportadorCore;
    _impRenderPasso4Preservando(() => {
        const e = _impEstado.grupos[chave][i];
        if (campo === 'markup') { e.markup = parseFloat(valor); if (!isFinite(e.markup)) e.markup = 0; }
        else if (campo === 'preco_custo') {
            const p = C.normalizarPreco(valor);
            e.item.preco_custo = p.ok ? p.valor : null;
            e.item.problema = p.ok ? null : p.motivo;
        }
        else if (campo === 'codigo') e.item.codigo = C.normalizarCodigo(valor).codigo;
        else if (campo === 'nome') e.item.nome = C.normalizarNome(valor);
    });
}

// ── Gravacao, snapshot e desfazer ────────────────────────────────────────────

// O desfazer expira: depois disto o botao some. Sem prazo, um clique feito
// semanas depois desfaz sobre um catalogo que ja mudou muito.
const PRAZO_DESFAZER_DIAS = 7;

// O snapshot guarda SO o que o importador escreveu: os ids criados e, para os
// atualizados, os valores anteriores dos campos do importador. Nao copia mais o
// catalogo e os materiais inteiros — que traziam cada imagem em base64 e, pior,
// devolviam saldo de estoque velho ao desfazer.
// Um rolo por tecido infinito que ainda nao tem nenhum. Devolve os ids
// criados, para o desfazer poder remove-los e nao deixar rolo orfao.
// MONTA os rolos, sem gravar: quem grava e o bloco de commit, depois do
// snapshot. Empurrar aqui deixaria rolo solto se a gravacao falhasse.
function _impMontarRolosInfinitos(catalogo) {
    if (_impEstado.estoqueModo !== 'infinito') return [];
    const hoje = new Date().toISOString().slice(0, 10);
    const novos = [];
    let proximo = Date.now();
    (catalogo || []).forEach(c => {
        if (!c.estoque_infinito) return;
        if (db.estoque.some(r => r.tecido_id == c.id)) return;   // ja tem rolo
        novos.push({
            id: proximo++,
            tecido_id: c.id,
            nomeTecido: c.nome,
            lote: 'ESTOQUE INFINITO',
            metragem_inicial: METRAGEM_INFINITA,
            metragem_atual: METRAGEM_INFINITA,
            data_entrada: hoje
        });
    });
    return novos;
}

function _impSalvarSnapshot(resumo, mudancas, rKit, rolosCriados, rPers) {
    localStorage.setItem(CHAVE_SNAPSHOT, JSON.stringify({
        quando: new Date().toISOString(),
        versao: 4,
        resumo,
        mudancas,
        // Rolos criados para tecido infinito: o desfazer tira eles junto,
        // senao sobra rolo sem tecido.
        rolosCriados: rolosCriados || [],
        // Uma importação pode trazer produtos e kits na mesma passada; o
        // desfazer tem de reverter as duas coisas de uma vez.
        resumoKit: rKit ? rKit.resumo : null,
        mudancasKit: rKit ? rKit.mudancas : null,
        // Persianas importadas na mesma passada (lista propria, db.persianas).
        resumoPers: rPers ? rPers.resumo : null,
        mudancasPers: rPers ? rPers.mudancas : null
    }));
}

async function _impGravar() {
    const C = window.ImportadorCore;
    const decisoes = _impMontarDecisoes();

    const { decisoes: decisoesKit, barradas } = _impDecisoesDeKit();
    const { decisoes: decisoesPers, barradas: barradasPers } = _impDecisoesDePersianas(decisoes.concat(decisoesKit));
    const vaiGravar = decisoes.filter(d => d.acao !== 'ignorar').length + decisoesKit.length + decisoesPers.length;
    if (!vaiGravar) { await showAlert('Nenhuma linha marcada para gravar.', '⚠️'); return; }

    if (barradas.length) {
        await showAlert('Resolva estas pendências nos kits antes de gravar:\n\n' + barradas.join('\n'), '⚠️');
        return;
    }

    if (barradasPers.length) {
        await showAlert('Resolva estas pendências nas persianas antes de gravar:\n\n' + barradasPers.join('\n'), '⚠️');
        return;
    }

    // Persiana tem codigo unico no sistema: tecido/material marcado nao pode
    // reaproveitar o codigo de uma persiana que ja existe.
    const persExistentes = new Set((db.persianas || []).map(p => C.normalizarCodigo(p.referencia).codigo).filter(Boolean));
    const colisoes = decisoes.filter(d => d.item && d.acao !== 'ignorar' && persExistentes.has(C.normalizarCodigo(d.item.codigo).codigo));
    if (colisoes.length) {
        await showAlert('Estes códigos já pertencem a persianas cadastradas:\n\n'
            + colisoes.map(d => '• ' + d.item.codigo + (d.item.aba ? ' (aba ' + d.item.aba + ')' : '') + (d.item.nome ? ' — ' + d.item.nome : '')).join('\n') + '\n\nEdite o código ou deixe a linha desmarcada.', '⚠️');
        return;
    }

    // A lista completa ja esta no painel fixo no topo da conferencia — a
    // mensagem aqui pode ser curta. A recusa em si nao muda: continua
    // bloqueando enquanto validarDecisoes reportar qualquer pendencia.
    const erros = C.validarDecisoes(decisoes, db.catalogo, db.materiais);
    if (erros.length) {
        await showAlert('Há pendências que impedem a gravação — veja o painel no topo da conferência.', '⚠️');
        return;
    }

    if (!await showConfirm(`Gravar ${vaiGravar} item(ns)?`, '📥', 'Gravar', 'Cancelar')) return;

    const rKit = decisoesKit.length ? C.aplicarImportacaoKits({
        decisoes: decisoesKit,
        kits: db.kits,
        fornecedor: _impEstado.fornecedor,
        estoqueInfinito: _impEstado.estoqueModo === 'infinito',
        agora: Date.now()
    }) : null;

    const rPers = decisoesPers.length ? C.aplicarImportacaoPersianas({
        decisoes: decisoesPers,
        persianas: db.persianas,
        fornecedor: _impEstado.fornecedor,
        estoqueInfinito: _impEstado.estoqueModo === 'infinito',
        agora: Date.now()
    }) : null;

    const r = C.aplicarImportacao({
        decisoes,
        catalogo: db.catalogo,
        materiais: db.materiais,
        fornecedor: _impEstado.fornecedor,
        estoqueInfinito: _impEstado.estoqueModo === 'infinito',
        agora: Date.now()
    });

    // Tecido infinito ganha um rolo, senao ele nao aparece na aba Estoque:
    // a lista de rolos pula tecido sem rolo nenhum. O rolo NAO e consumido —
    // a baixa do pedido pula item infinito —, entao a metragem fica parada.
    const rolosInfinitos = _impMontarRolosInfinitos(r.catalogo);

    // Snapshot antes de tocar no db: se ele nao couber no armazenamento, nada e
    // gravado — melhor não importar do que importar sem poder desfazer.
    try {
        _impSalvarSnapshot(r.resumo, r.mudancas, rKit, rolosInfinitos.map(x => x.id), rPers);
    } catch (e) {
        await showAlert('Não foi possível preparar o "desfazer" desta importação'
            + (e && e.message ? ' (' + e.message + ')' : '')
            + '.\n\nNada foi gravado. Libere espaço no navegador e tente de novo.', '⚠️');
        return;
    }

    // A gravacao em si tambem pode falhar (cota do navegador). Se falhar, o db em
    // memoria volta ao que era e o usuario e avisado de que nada foi gravado.
    const catalogoAntes = db.catalogo;
    const materiaisAntes = db.materiais;
    const kitsAntes = db.kits;
    const persianasAntes = db.persianas;
    const estoqueAntesDaGravacao = db.estoque.slice();
    try {
        db.catalogo = r.catalogo;
        db.materiais = r.materiais;
        if (rKit) db.kits = rKit.kits;
        if (rPers) db.persianas = rPers.persianas;
        rolosInfinitos.forEach(({ nomeTecido, ...rolo }) => {
            db.estoque.push(rolo);
            registrarMovimento('Entrada', nomeTecido, 'tecido', METRAGEM_INFINITA, 'm', 'Importação — estoque infinito');
        });
        if (document.getElementById('imp-salvar-perfil')?.checked) _impSalvarPerfil();
        // O resumo tem de fechar com o numero de decisoes: linhas que nao puderam
        // ser aplicadas aparecem como ignoradas, nunca somem da conta.
        const naoAplicadas = (r.naoAplicadas || []).length;
        const criados = r.resumo.criados + (rKit ? rKit.resumo.criados : 0) + (rPers ? rPers.resumo.criados : 0);
        const atualizados = r.resumo.atualizados + (rKit ? rKit.resumo.atualizados : 0) + (rPers ? rPers.resumo.atualizados : 0);
        const sobrePersianas = rPers
            ? ` ${rPers.resumo.criados + rPers.resumo.atualizados} persiana(s) — veja em Cadastro › Persianas.`
            : '';
        const sobreKits = rKit
            ? ` ${rKit.resumo.criados + rKit.resumo.atualizados} kit(s) — veja em Cadastro › Kits.`
            : '';
        salvarERecarregar(`Importação concluída: ${criados} criado(s), ${atualizados} atualizado(s).`
            + sobreKits
            + sobrePersianas
            + (naoAplicadas ? ` ${naoAplicadas} linha(s) não puderam ser gravadas.` : ''), { relancarErro: true });
    } catch (e) {
        db.catalogo = catalogoAntes;
        db.materiais = materiaisAntes;
        db.kits = kitsAntes;
        db.persianas = persianasAntes;
        db.estoque = estoqueAntesDaGravacao;
        // Tenta devolver o armazenamento ao estado anterior: syncDB grava sc_cat
        // antes de sc_mat, entao uma falha no meio pode ter persistido so metade.
        try { syncDB({ silencioso: true }); } catch (e2) { /* nada mais a fazer aqui */ }
        try { localStorage.removeItem(CHAVE_SNAPSHOT); } catch (e3) { /* idem */ }
        await showAlert('Não foi possível gravar a importação'
            + (e && e.message ? ' (' + e.message + ')' : '')
            + '.\n\nNada foi gravado no catálogo. Libere espaço no navegador e tente de novo.', '⚠️');
    }
}

function _impSalvarPerfil() {
    const C = window.ImportadorCore;
    const layouts = Object.keys(_impEstado.layouts).map(assinatura => ({
        assinatura,
        mapa: _impEstado.layouts[assinatura].mapa,
        cabecalhoIndice: _impEstado.layouts[assinatura].cabecalhoIndice
    }));
    const existente = C.perfilDoFornecedor(db.import_perfis, _impEstado.fornecedor.id);
    const perfil = C.montarPerfil({
        id: existente ? existente.id : Date.now(),
        nome: _impEstado.fornecedor.nome,
        fornecedorId: _impEstado.fornecedor.id,
        abas: _impEstado.abas,
        layouts,
        cores: _impEstado.cores,
        markupPadrao: _impEstado.markupPadrao,
        margemModo: _impEstado.margemModo,
        estoqueModo: _impEstado.estoqueModo
    });
    if (existente) db.import_perfis[db.import_perfis.indexOf(existente)] = perfil;
    else db.import_perfis.push(perfil);
}

// Devolve o snapshot so quando ele ainda pode ser desfeito com segurança:
// formato novo (com `mudancas`) e dentro do prazo. Um snapshot antigo ou
// vencido e descartado — desfazer sobre um catalogo que ja mudou muito faria
// mais estrago do que a importacao que se quer reverter.
function _impSnapshot() {
    let snap = null;
    try { snap = JSON.parse(localStorage.getItem(CHAVE_SNAPSHOT)); } catch (e) { return null; }
    if (!snap || !snap.mudancas) return null;
    const quando = Date.parse(snap.quando);
    if (!isFinite(quando)) return null;
    if (Date.now() - quando > PRAZO_DESFAZER_DIAS * 24 * 60 * 60 * 1000) return null;
    return snap;
}

async function desfazerUltimaImportacao() {
    const C = window.ImportadorCore;
    const snap = _impSnapshot();
    if (!snap) { await showAlert('Não há importação recente para desfazer.', 'ℹ️'); return; }

    // Uma importação pode ter trazido produtos e kits na mesma passada.
    const temKits = !!(snap.mudancasKit && snap.resumoKit);
    const temPers = !!(snap.mudancasPers && snap.resumoPers);
    const criados = snap.resumo.criados + (temKits ? snap.resumoKit.criados : 0) + (temPers ? snap.resumoPers.criados : 0);
    const atualizados = snap.resumo.atualizados + (temKits ? snap.resumoKit.atualizados : 0) + (temPers ? snap.resumoPers.atualizados : 0);
    const quando = new Date(snap.quando).toLocaleString('pt-BR');
    const msg = `Desfazer a importação de ${quando}?\n\n`
        + `${criados} item(ns) criado(s) serão apagados e `
        + `${atualizados} item(ns) atualizado(s) voltarão ao preço, nome e unidade anteriores.\n\n`
        + (temKits ? 'Kit que já recebeu saldo em estoque é mantido.\n\n' : '')
        + (temPers ? 'Persiana que já recebeu saldo em estoque é mantida.\n\n' : '')
        + `Atenção: qualquer alteração feita nesses produtos depois da importação será perdida. `
        + `O estoque e as movimentações não são tocados.`;
    if (!await showConfirm(msg, '↩️', 'Desfazer', 'Cancelar')) return;

    const r = C.desfazerImportacao({ catalogo: db.catalogo, materiais: db.materiais, mudancas: snap.mudancas });
    // Rolos criados por "estoque infinito" saem junto: eles nao sao estoque de
    // verdade, so existem para o tecido aparecer na lista.
    const rolosFora = new Set((snap.rolosCriados || []).map(String));
    const rKit = temKits ? C.desfazerImportacaoKits({ kits: db.kits, mudancas: snap.mudancasKit }) : null;
    const rPers = temPers ? C.desfazerImportacaoPersianas({ persianas: db.persianas, mudancas: snap.mudancasPers }) : null;

    const catalogoAntes = db.catalogo;
    const materiaisAntes = db.materiais;
    const kitsAntes = db.kits;
    const persianasAntes = db.persianas;
    const estoqueAntes = db.estoque;
    const snapshotBruto = localStorage.getItem(CHAVE_SNAPSHOT);
    try {
        db.catalogo = r.catalogo;
        db.materiais = r.materiais;
        if (rKit) db.kits = rKit.kits;
        if (rPers) db.persianas = rPers.persianas;
        if (rolosFora.size) db.estoque = db.estoque.filter(x => !rolosFora.has(String(x.id)));
        localStorage.removeItem(CHAVE_SNAPSHOT);
        const mantidos = r.resumo.mantidos + (rKit ? rKit.resumo.mantidos : 0) + (rPers ? rPers.resumo.mantidos : 0);
        const sumidos = r.resumo.sumidos + (rKit ? rKit.resumo.sumidos : 0) + (rPers ? rPers.resumo.sumidos : 0);
        const extras = [];
        if (mantidos) extras.push(`${mantidos} item(ns) foram mantidos por já terem estoque`);
        if (sumidos) extras.push(`${sumidos} item(ns) já não existiam`);
        salvarERecarregar('Importação desfeita.' + (extras.length ? ' ' + extras.join('; ') + '.' : ''), { relancarErro: true });
    } catch (e) {
        db.catalogo = catalogoAntes;
        db.materiais = materiaisAntes;
        db.kits = kitsAntes;
        db.persianas = persianasAntes;
        db.estoque = estoqueAntes;
        try { syncDB({ silencioso: true }); } catch (e2) { /* nada mais a fazer aqui */ }
        // o desfazer continua disponivel: nada foi revertido
        try { if (snapshotBruto) localStorage.setItem(CHAVE_SNAPSHOT, snapshotBruto); } catch (e3) { /* idem */ }
        await showAlert('Não foi possível desfazer a importação'
            + (e && e.message ? ' (' + e.message + ')' : '')
            + '.\n\nNada foi alterado no catálogo.', '⚠️');
    }
}

function _impAtualizarBotaoDesfazer() {
    const btn = document.getElementById('btn-desfazer-import');
    if (!btn) return;
    btn.style.display = _impSnapshot() ? '' : 'none';
}
document.addEventListener('DOMContentLoaded', _impAtualizarBotaoDesfazer);
