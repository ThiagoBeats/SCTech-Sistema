'use strict';
// Tela "Gerenciar produtos fiscais" (Configurar Empresa > Configuracao Fiscal > Configurar NF-e).
// As regras ficam em ProdutosFiscaisCore; aqui so a tela. Dados em sc_empresa.produtos_fiscais = { itens: [...] }.
// Nenhum codigo ou aliquota vem preenchido: quem classifica e o contador.
(function (raiz) {

    const PC = raiz.ProdutosFiscaisCore;
    const FC = raiz.FiscalEmpresaCore;
    const TC = raiz.TabelasFiscaisCore;
    const SF = raiz.SeletorFiscal;
    const versaoTabelas = (() => { const sc = document.currentScript; const m = sc && /[?&]v=([^&]+)/.exec(sc.src || ''); return m ? decodeURIComponent(m[1]) : ''; })();
    const el = id => document.getElementById(id);
    const t = v => String(v == null ? '' : v).trim();
    const esc = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const lerEmpresa = () => (typeof getEmpresa === 'function' ? getEmpresa() : JSON.parse(localStorage.getItem('sc_empresa') || '{}'));
    const regime = () => (FC ? FC.dadosFiscais(lerEmpresa()).regime : '');
    const lerEstado = () => PC.normalizarEstado(lerEmpresa().produtos_fiscais);
    const persianasDoEstoque = () => (typeof db !== 'undefined' && db && Array.isArray(db.persianas) ? db.persianas : []);
    const materiais = () => (typeof db !== 'undefined' && db && Array.isArray(db.materiais) ? db.materiais : []);

    const NG = raiz.NfeGruposCore;
    // campo que mexe no conjunto de campos mostrados (codigo, estrutura, tipo, "tem IPI/ST"...): ao mudar, o formulario e remontado
    const ESTRUTURAL = /(-cod|-cst|-usa|-tipo|-mod_bc|-mod_bc_st|-grupo_especial)$/;
    const ehEstrutural = id => id === 'pf-usa-produto' || id === 'pf-cclasstrib' || (id !== 'pf-is-cst' && ESTRUTURAL.test(id));   // o CST do IS e texto livre: nao monta nada, so atualiza as pendencias
    // campos sem tag propria no XML: o rotulo diz a tag que o valor alimenta (calculada pelo sistema), sem se passar por ela
    const CALCULADA = ['p_mva', 'v_pauta', 'v_pauta_st', 'p_icms_proprio_st', 'p_des', 'base_des', 'formula_des', 'p_des_st', 'formula_des_st'];
    const MAX_GCRED = 4;
    const DEC = 'inputmode="decimal"';
    const TIPOS_IPI = [{ v: 'aliq', l: 'Percentual sobre o valor (alíquota)' }, { v: 'unid', l: 'Valor por unidade' }];
    const TIPOS_PC = [{ v: 'aliq', l: 'Percentual sobre o valor (alíquota)' }, { v: 'qtde', l: 'Valor por unidade' }];
    const IND_SOMA = nome => [{ v: '0', l: '0 — O ' + nome + ' ST não compõe o valor total da NF-e' }, { v: '1', l: '1 — O ' + nome + ' ST compõe o valor total da NF-e' }];
    const DIFAL_BASE = [{ v: 'unica', l: 'Única (valor da operação + IPI)' }, { v: 'dupla', l: 'Dupla (base calculada por dentro)' }];
    const IND_ESCALA = [{ v: 'S', l: 'S — Produzido em escala relevante' }, { v: 'N', l: 'N — Produzido em escala não relevante' }];

    let extraGcred = {};   // linhas de credito presumido em branco que o usuario pediu, por bloco (so na tela; nao entram no produto)
    let rasc = null;       // rascunho em edicao (item) ou null
    let novoItem = false;  // o rascunho ainda nao foi salvo
    let marcado = null;    // escolha explicita da caixa de conferencia (null = segue a assinatura)
    let seqCarga = 0;      // descarta resposta de carga antiga (abrir/atualizarResumo chamados em sequencia)
    let seletores = [];    // seletores fiscais do formulario atual (montados depois do innerHTML)

    // ---------- tabelas oficiais ----------
    // Carrega as tabelas que a validacao consulta (inclui o NCM, grande). Falha nao quebra: as pendencias mostram "Nao foi possivel carregar".
    function garantirTabelas() {
        if (!TC) return Promise.resolve({ ok: false, faltando: [] });
        return TC.carregar(PC.tabelasDoRegime(regime()).concat(['uf']), { versao: versaoTabelas });
    }
    const TEXTO_CARREGANDO = 'Carregando tabelas fiscais…';
    const avisoTabelas = () => (TC ? PC.tabelasFaltando(PC.tabelasDoRegime(regime())) : []);

    // ---------- gravacao ----------
    function gravar(estado) {
        try {
            localStorage.setItem('sc_empresa', JSON.stringify({ ...lerEmpresa(), produtos_fiscais: estado }));
            return true;
        } catch (e) {
            if (typeof showAlert === 'function') showAlert('Não foi possível salvar: o armazenamento do navegador está cheio.', '⚠️');
            return false;
        }
    }
    // Garante cortina + um produto por modelo de persiana; grava so quando mudou.
    function sincronizado() {
        const atual = lerEstado();
        const r = PC.sincronizar(atual, PC.modelosDasPersianas(persianasDoEstoque()));
        if (r.mudou) gravar(r.estado);
        return r.estado;
    }
    const modeloNoEstoque = item => {
        const chaves = PC.modelosDasPersianas(persianasDoEstoque()).map(m => m.chave);
        return item.tipo !== 'persiana' || chaves.includes(PC.chaveModelo(item.chave));
    };

    // ---------- apresentacao ----------
    const fmtData = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString('pt-BR'); };
    function badge(s) {
        const m = { pendente: ['pf-sit-pendente', '⚠ Pendente'], falta_conferir: ['pf-sit-falta', '⏳ Falta conferir'], conferido: ['pf-sit-ok', '✔ Conferido'] }[s];
        return '<span class="pf-sit ' + m[0] + '">' + m[1] + '</span>';
    }
    const TIPOS = { cortina: 'Cortina', persiana: 'Persiana', avulso: 'Avulso' };

    function resumoTexto(estado) {
        const r = PC.resumo(estado, regime());
        let s = r.total + (r.total === 1 ? ' produto' : ' produtos') + ' · ' + r.pendentes + (r.pendentes === 1 ? ' pendente' : ' pendentes');
        if (r.falta_conferir) s += ' · ' + r.falta_conferir + ' falta' + (r.falta_conferir === 1 ? '' : 'm') + ' conferir';
        return s;
    }
    function atualizarResumo() {
        const estado = sincronizado();
        const e = el('nfe-produtos-resumo');
        if (!e) return estado;
        const meu = ++seqCarga;
        e.textContent = TEXTO_CARREGANDO;
        garantirTabelas().then(() => { if (meu === seqCarga || !el('pf-carregando')) e.textContent = resumoTexto(lerEstado()); });
        return estado;
    }

    function renderLista(estado) {
        const alvo = el('pf-lista');
        if (!alvo) return;
        const rg = regime();
        const linhas = PC.ordenar(estado.itens).map(i => {
            const s = PC.situacao(i, estado, rg);
            const usa = i.usa_produto !== '' ? PC.normalizarItem(estado.itens.find(o => o.id === i.usa_produto) || {}) : null;
            const notas = [];
            if (!modeloNoEstoque(i)) notas.push('nenhuma persiana com este modelo');
            if (i.usa_produto !== '') notas.push('usa a classificação de: ' + (usa && usa.nome ? usa.nome : '(produto removido)'));
            if (PC.faltaCativSn(i, estado, rg)) notas.push('Falta o código de atividade do Simples (cAtivSN): escolha-o no produto e confira de novo.');
            const quem = s === 'conferido' && i.conferido && i.usa_produto === '' ? '<div class="nf-dica">por ' + esc(i.conferido.por) + ' em ' + esc(fmtData(i.conferido.em)) + '</div>' : '';
            const cfop = i.usa_produto !== '' ? '' : [i.cfop_interno, i.cfop_externo].filter(Boolean).join(' / ');
            return '<tr data-id="' + esc(i.id) + '">'
                + '<td><strong>' + esc(i.nome) + '</strong>' + notas.map(n => '<div class="nf-dica">' + esc(n) + '</div>').join('') + '</td>'
                + '<td>' + esc(TIPOS[i.tipo] || '') + '</td>'
                + '<td>' + esc(i.usa_produto !== '' ? '' : i.ncm) + '</td>'
                + '<td>' + esc(cfop) + '</td>'
                + '<td>' + badge(s) + quem + '</td>'
                + '<td style="white-space:nowrap"><button type="button" class="btn btn-outline btn-sm" data-pf-editar="' + esc(i.id) + '">Editar</button>'
                + (i.tipo === 'avulso' ? ' <button type="button" class="btn btn-outline btn-sm" data-pf-excluir="' + esc(i.id) + '">Excluir</button>' : '') + '</td></tr>';
        }).join('');
        const falhas = avisoTabelas();
        const banner = falhas.length ? '<div id="pf-aviso-tabelas" style="color:#F43927;font-size:13px;margin-bottom:8px">' + falhas.map(m => esc(m)).join('<br>') + '</div>' : '';
        alvo.innerHTML = banner + '<table class="pf-tabela"><thead><tr><th>Produto</th><th>Tipo</th><th>NCM</th><th>CFOP</th><th>Situação</th><th></th></tr></thead><tbody>' + linhas + '</tbody></table>';
    }

    // ---------- formulario ----------
    function campo(id, rotulo, valor, extra) {
        return '<div class="form-group"><label for="' + id + '">' + esc(rotulo) + '</label><input type="text" id="' + id + '" value="' + esc(valor) + '" ' + (extra || '') + '></div>';
    }
    // seletor fiscal com busca (tabela oficial): so o espaco aqui; o SeletorFiscal e montado depois do innerHTML (ver montarSeletores)
    function sfCampo(id, tabela, rotulo, valor, extra) {
        seletores.push(Object.assign({ id, tabela, rotulo, valor }, extra || {}));
        return '<div class="form-group" id="' + id + '-box"></div>';
    }
    const filtroCclass = cst => c => c.cst === cst && TC.indAtivo(c.ind_nfe);
    function specCclass(cst, valor) {
        return { id: 'pf-cclasstrib', tabela: 'cclasstrib', rotulo: 'cClassTrib (6 dígitos)', valor, filtro: filtroCclass(cst),
            vazio: cst === '' ? 'Escolha antes o CST do IBS/CBS' : 'Digite o código ou parte da descrição' };
    }
    function montarSeletores() {
        if (!SF) return;
        seletores.forEach(sp => {
            const box = el(sp.id + '-box');
            if (box) SF.montar(box, sp);
        });
    }
    function seletor(id, rotulo, opcoes, valor, vazio) {
        const lst = opcoes.slice();
        if (valor !== '' && !lst.some(o => o.v === valor)) lst.push({ v: valor, l: valor + ' — valor não aceito aqui' });
        return '<div class="form-group"><label for="' + id + '">' + esc(rotulo) + '</label><select id="' + id + '">'
            + (vazio ? '<option value="">' + esc(vazio) + '</option>' : '')
            + lst.map(o => '<option value="' + esc(o.v) + '"' + (o.v === valor ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('')
            + '</select></div>';
    }

    const opcoesDe = (nome, grupo) => { try { return NG.opcoes(nome, grupo); } catch (e) { return []; } };
    const rotuloCampo = cp => (cp.tag ? cp.rotulo + (CALCULADA.includes(cp.campo) ? ' (para ' + cp.tag + ')' : ' (' + cp.tag + ')') : cp.rotulo);
    function checkbox(id, rotulo, marcado) {
        return '<label class="pf-check"><input type="checkbox" id="' + id + '"' + (marcado ? ' checked' : '') + '> ' + esc(rotulo) + '</label>';
    }
    function areaTexto(id, rotulo, valor, extra) {
        return '<div class="form-group"><label for="' + id + '">' + esc(rotulo) + '</label><textarea id="' + id + '" rows="3" ' + (extra || '') + '>' + esc(valor) + '</textarea></div>';
    }
    const mostraFator = i => t(i.unidade_trib) !== '' && t(i.unidade_trib) !== t(i.unidade);
    const blocoDe = (item, pref) => (pref === 'icms' ? item.icms : pref === 'inter' ? item.icms_inter : pref === 'exterior' ? item.icms_exterior : item.icms_uf[pref.slice(3)]);

    // campo do bloco de ICMS que o mapa de grupos manda mostrar
    function controle(pref, cp, b, grupo) {
        const id = 'pf-' + pref + '-' + cp.campo;
        const rot = rotuloCampo(cp);
        if (cp.tipo === 'enum' || cp.tipo === 'uf') return seletor(id, rot, opcoesDe(cp.enum, grupo), b[cp.campo], cp.obrigatorio ? 'Escolha…' : 'Não informar');
        return campo(id, rot, b[cp.campo], cp.tipo === 'texto' ? '' : DEC);
    }

    // creditos presumidos (cCredPresumido + pCredPresumido): linhas preenchidas mais as em branco que o usuario pediu, no maximo 4
    function htmlGcred(pref, b) {
        const linhas = b.gcred.map(g => ({ codigo: g.codigo, p: g.p }));
        const extra = Math.min(extraGcred[pref] || 0, MAX_GCRED - linhas.length);
        for (let k = 0; k < extra; k++) linhas.push({ codigo: '', p: '' });
        let h = '<div class="pf-sub">Crédito presumido (cCredPresumido, pCredPresumido)</div>';
        linhas.forEach((g, k) => {
            const base = 'pf-' + pref + '-gcred-' + k;
            h += '<div class="pf-linha">' + campo(base + '-codigo', 'Código do crédito presumido (cCredPresumido)', g.codigo, 'maxlength="10"')
                + campo(base + '-p', 'Percentual do crédito presumido (pCredPresumido)', g.p, DEC)
                + '<button type="button" class="btn btn-outline btn-sm" data-pf-acao="rem-gcred" data-pf-bloco="' + esc(pref) + '" data-pf-idx="' + k + '">Remover</button></div>';
        });
        if (linhas.length < MAX_GCRED) h += '<button type="button" class="btn btn-outline btn-sm" data-pf-acao="add-gcred" data-pf-bloco="' + esc(pref) + '">+ Adicionar crédito presumido</button>';
        return h;
    }

    // bloco de ICMS (interno, interestadual ou de uma UF): o CST/CSOSN escolhe o grupo e o mapa diz os campos
    // op: { rotulo, vazio (texto quando nao ha codigo), difal (mostra os campos do DIFAL) }
    function htmlBloco(pref, b, tab, op) {
        let h = '<div class="form-row">' + sfCampo('pf-' + pref + '-cod', tab === 'csosn' ? 'csosn' : 'cst_icms', op.rotulo, b.cod) + '</div>';
        if (b.cod === '') return h + (op.vazio ? '<div class="nf-dica" id="pf-' + pref + '-vazio">' + esc(op.vazio) + '</div>' : '');
        const grupo = NG.grupoDoCodigo(b.cod, tab, b.grupo_especial);
        if (!grupo) return h;
        const secoes = [];
        NG.camposDoBloco(grupo, b).forEach(cp => {
            let s = secoes.find(x => x.nome === cp.secao);
            if (!s) { s = { nome: cp.secao, lista: [] }; secoes.push(s); }
            s.lista.push(cp);
        });
        secoes.forEach(s => { h += '<div class="pf-sub">' + esc(s.nome) + '</div><div class="form-row">' + s.lista.map(cp => controle(pref, cp, b, grupo)).join('') + '</div>'; });
        if (op.difal) {
            h += '<div class="pf-sub">DIFAL (venda a consumidor final de outra UF)</div><div class="form-row">'
                + campo('pf-' + pref + '-p_icms_uf_dest', 'Alíquota interna da UF de destino, em % (pICMSUFDest)', b.p_icms_uf_dest, DEC)
                + campo('pf-' + pref + '-p_fcp_uf_dest', 'Percentual do FCP da UF de destino (pFCPUFDest)', b.p_fcp_uf_dest, DEC)
                + seletor('pf-' + pref + '-p_icms_inter', 'Alíquota interestadual (pICMSInter)', opcoesDe('p_icms_inter'), b.p_icms_inter, 'Não informar')
                + seletor('pf-' + pref + '-difal_base', 'Base de cálculo do DIFAL', DIFAL_BASE, b.difal_base, 'Não informar') + '</div>';
        }
        h += '<div class="pf-sub">Outros</div><div class="form-row">' + campo('pf-' + pref + '-cbenef', 'Código de benefício fiscal (cBenef)', b.cbenef, 'maxlength="10"') + '</div>'
            + checkbox('pf-' + pref + '-ipi_na_base', 'O IPI entra na base de cálculo do ICMS', b.ipi_na_base)
            + htmlGcred(pref, b);
        return h;
    }

    function htmlIpi(i) {
        const ip = i.ipi;
        let h = '<h4 class="pf-sec">IPI</h4>' + checkbox('pf-ipi-usa', 'Este produto tem IPI', ip.usa);
        if (!ip.usa) return h;
        const trib = NG.nos('IPITrib')[0];
        const ehTrib = !!(trib && trib.enum && trib.enum.includes(ip.cst));
        const tp = PC.ipiTipo(ip);   // item antigo (tipo vazio com alíquota) aparece como alíquota, sem gravar o tipo
        h += '<div class="form-row">' + sfCampo('pf-ipi-cst', 'cst_ipi', 'CST do IPI', ip.cst)
            + campo('pf-ipi-enq', 'Código de enquadramento (cEnq, 3 dígitos)', ip.enq, 'maxlength="3" inputmode="numeric"');
        if (ehTrib) {
            h += seletor('pf-ipi-tipo', 'Como o IPI é calculado (tipo)', TIPOS_IPI, tp, 'Escolha…');
            if (tp === 'aliq') h += campo('pf-ipi-aliq', '% de IPI (pIPI)', ip.aliq, DEC);
            if (tp === 'unid') h += campo('pf-ipi-v_unid', 'Valor do IPI por unidade, em R$ (vUnid)', ip.v_unid, DEC);
        }
        h += '</div><div class="form-row">' + campo('pf-ipi-c_selo', 'Código do selo de controle (cSelo, opcional)', ip.c_selo, 'maxlength="60"')
            + campo('pf-ipi-q_selo', 'Quantidade de selo de controle (qSelo, opcional)', ip.q_selo, 'inputmode="numeric" maxlength="12"')
            + campo('pf-ipi-cnpj_prod', 'CNPJ do produtor (CNPJProd, opcional)', ip.cnpj_prod, 'autocapitalize="characters" oninput="mascaraMaiuscula(this)" maxlength="18"') + '</div>';
        return h;
    }

    // que ramo o CST do PIS/COFINS pede: 'aliq' (percentual) ou 'qtde' (valor por unidade); os CST de Outr dependem do `tipo`
    function ramoPisCofins(nome, cst, tipo) {
        const enumDe = g => { const n = NG.nos(nome + g)[0]; return n && n.enum ? n.enum : []; };
        if (enumDe('Aliq').includes(cst)) return { ramo: 'aliq', outr: false };
        if (enumDe('Qtde').includes(cst)) return { ramo: 'qtde', outr: false };
        if (enumDe('Outr').includes(cst)) return { ramo: tipo === 'aliq' || tipo === 'qtde' ? tipo : '', outr: true };
        return { ramo: '', outr: false };
    }
    function htmlPisCofins(nome, k, bl) {
        const r = ramoPisCofins(nome, bl.cst, bl.tipo), pre = 'pf-' + k;
        let h = '<h4 class="pf-sec">' + nome + '</h4><div class="form-row">' + sfCampo(pre + '-cst', 'cst_pis_cofins', 'CST do ' + nome, bl.cst);
        if (r.outr) h += seletor(pre + '-tipo', nome + ': como é calculado (tipo)', TIPOS_PC, bl.tipo, 'Escolha…');
        if (r.ramo === 'aliq') h += campo(pre + '-aliq', '% de ' + nome + ' (p' + nome + ')', bl.aliq, DEC);
        if (r.ramo === 'qtde') h += campo(pre + '-v_aliq_prod', 'Valor do ' + nome + ' por unidade, em R$ (vAliqProd)', bl.v_aliq_prod, DEC);
        h += '</div>';
        if (r.ramo === 'aliq') h += checkbox(pre + '-excluir_icms', 'Tirar o ICMS próprio da base de cálculo do ' + nome, bl.excluir_icms);
        h += checkbox(pre + '-st-usa', 'Este produto tem ' + nome + ' por substituição tributária (' + nome + 'ST)', bl.st.usa);
        if (bl.st.usa) {
            h += '<div class="form-row">' + seletor(pre + '-st-tipo', nome + ' ST: como é calculado (tipo)', TIPOS_PC, bl.st.tipo, 'Escolha…');
            if (bl.st.tipo === 'aliq') h += campo(pre + '-st-aliq', '% de ' + nome + ' ST (p' + nome + ')', bl.st.aliq, DEC);
            if (bl.st.tipo === 'qtde') h += campo(pre + '-st-v_aliq_prod', 'Valor do ' + nome + ' ST por unidade, em R$ (vAliqProd)', bl.st.v_aliq_prod, DEC);
            h += seletor(pre + '-st-ind_soma', 'O ' + nome + ' ST soma ao valor total da NF-e? (indSoma' + nome + 'ST)', IND_SOMA(nome), bl.st.ind_soma, 'Não informar') + '</div>';
        }
        return h;
    }

    // ---------- IBS/CBS ----------
    const AVISO_SN = 'Com o regime e o tpRegimeIBSCBS atuais da empresa o IBS/CBS não sai na nota (Simples Nacional sem a opção pelo regime regular, ou MEI). Os campos podem ficar preenchidos para quando sair.';
    const obterTab = (nome, cod) => (TC && cod !== '' ? TC.obter(nome, cod) : null);
    const sim = v => !!(TC && TC.indAtivo(v));
    // texto fixo do leiaute para xDecPag (valor do enum do no na arvore do IBSCBS)
    function textoDecPag() {
        const achar = n => { if (n.tag === 'xDecPag') return n; for (const f of n.filhos || []) { const x = achar(f); if (x) return x; } return null; };
        try { const no = achar(NG.arvore('IBSCBS')); return no && no.enum && no.enum.length ? no.enum[0] : ''; } catch (e) { return ''; }
    }
    const filtroCstRegular = c => sim(c.ind_gIBSCBS);
    function ibsDet(id, titulo, corpo, aberto) { return '<details class="pf-det" id="' + id + '"' + (aberto ? ' open' : '') + '><summary>' + esc(titulo) + '</summary>' + corpo + '</details>'; }
    // classificacao do credito presumido da ZFM (tpCredPresIBSZFM): codigos da arvore do XSD, descricoes oficiais do mapa gerado
    function htmlZfm(valor) {
        const desc = (raiz.NfeGruposXsd && raiz.NfeGruposXsd.descricoes && raiz.NfeGruposXsd.descricoes.tpCredPresIBSZFM) || {};
        return '<div class="form-row">' + seletor('pf-ibs-zfm-tp', 'Classificação do crédito presumido (tpCredPresIBSZFM)', PC.TP_CRED_PRES_ZFM().map(c => ({ v: c, l: c + ' — ' + (desc[c] || c) })), valor, 'Escolha…') + '</div>';
    }
    // Imposto Seletivo (opcional): CST e cClassTrib do IS, digitados; nada vem preenchido nem sugerido
    function htmlIs(i) {
        const cs = t(i.cst_is), cc = t(i.cclasstrib_is);
        return '<h4 class="pf-sec">Imposto Seletivo</h4>' + ibsDet('pf-det-is', 'Imposto Seletivo (opcional)',
            '<div class="nf-dica">Informe só se o contador mandar. Se preencher um, precisa dos dois.</div><div class="form-row">'
            + campo('pf-is-cst', 'CST do IS (3 dígitos)', cs, 'inputmode="numeric" autocomplete="off"')
            + campo('pf-is-cclasstrib', 'cClassTrib do IS (6 dígitos)', cc, 'inputmode="numeric" autocomplete="off"') + '</div>', cs !== '' || cc !== '');
    }
    function htmlIbs(i) {
        const b = i.ibscbs, cp = b.cred_pres;
        const G = PC.gruposIbs(b.cst, b.cclasstrib);
        let h = '<h4 class="pf-sec">IBS/CBS (Reforma Tributária)</h4>';
        if (!FC.geraIbsCbs(regime(), FC.normalizarNfe(lerEmpresa().nfe))) h += '<div class="nf-dica" id="pf-ibs-aviso-sn">' + esc(AVISO_SN) + '</div>';
        h += '<div class="form-row">' + sfCampo('pf-ibs-cst', 'cst_ibscbs', 'CST do IBS/CBS (3 dígitos)', b.cst)
            + (seletores.push(specCclass(b.cst, b.cclasstrib)), '<div class="form-group" id="pf-cclasstrib-box"></div>') + '</div>'
            + '<div class="nf-dica">Se preencher um, precisa dos dois.</div>';
        if (G.naoGerado) { const m = PC.msgNaoGerado(b.cst, b.cclasstrib); h += '<div class="nf-dica" id="pf-ibs-nao-gerado">' + esc(m.charAt(0).toUpperCase() + m.slice(1)) + '</div>'; }
        if (G.gIBSCBS) {
            h += ibsDet('pf-det-ibs-aliq', 'Alíquotas próprias do produto (opcional)',
                '<div class="nf-dica">Dica: vazio usa a alíquota da empresa. Zero (0) é uma alíquota válida e fica gravado.</div><div class="form-row">'
                + campo('pf-ibs-p-uf', 'Alíquota do IBS UF, em % (pIBSUF)', b.p_ibs_uf, DEC)
                + campo('pf-ibs-p-mun', 'Alíquota do IBS municipal, em % (pIBSMun)', b.p_ibs_mun, DEC)
                + campo('pf-ibs-p-cbs', 'Alíquota da CBS, em % (pCBS)', b.p_cbs, DEC) + '</div>', b.p_ibs_uf !== '' || b.p_ibs_mun !== '' || b.p_cbs !== '');
        }
        if (G.gRed) {
            const ct = obterTab('cclasstrib', b.cclasstrib);
            const txt = ct ? 'Redução do IBS: ' + t(ct.p_red_ibs) + '% · Redução da CBS: ' + t(ct.p_red_cbs) + '% (pRedAliq, da tabela oficial do cClassTrib ' + b.cclasstrib + ')'
                : 'Escolha o cClassTrib para ver a redução da tabela oficial.';
            h += ibsDet('pf-det-ibs-red', 'Redução (tabela oficial)', '<div class="nf-dica" id="pf-ibs-reducao">' + esc(txt) + '</div>');
        }
        if (G.gDif) {
            h += ibsDet('pf-det-ibs-dif', 'Diferimento', '<div class="form-row">'
                + campo('pf-ibs-dif-uf', 'Diferimento do IBS UF, em % (pDif)', b.p_dif_ibs_uf, DEC)
                + campo('pf-ibs-dif-mun', 'Diferimento do IBS municipal, em % (pDif)', b.p_dif_ibs_mun, DEC)
                + campo('pf-ibs-dif-cbs', 'Diferimento da CBS, em % (pDif)', b.p_dif_cbs, DEC) + '</div>', b.p_dif_ibs_uf === '' || b.p_dif_ibs_mun === '' || b.p_dif_cbs === '');
        }
        if (G.tribRegular) {
            h += ibsDet('pf-det-ibs-reg', 'Tributação regular', '<div class="form-row">'
                + sfCampo('pf-ibs-reg-cst', 'cst_ibscbs', 'CST da tributação regular (CSTReg)', b.reg_cst, { filtro: filtroCstRegular })
                + sfCampo('pf-ibs-reg-cclasstrib', 'cclasstrib', 'cClassTrib da tributação regular (cClassTribReg)', b.reg_cclasstrib,
                    { filtro: c => c.cst === b.reg_cst && sim(c.ind_nfe), vazio: b.reg_cst === '' ? 'Escolha antes o CST da tributação regular' : 'Digite o código ou parte da descrição' }) + '</div>', b.reg_cst === '' || b.reg_cclasstrib === '');
        }
        if (G.credPres) {
            const r = obterTab('ccredpres', cp.cod);
            let c = '<div class="form-row">' + sfCampo('pf-ibs-cp-cod', 'ccredpres', 'Código do crédito presumido (cCredPres)', cp.cod, { filtro: x => sim(x.ind_nfe) }) + '</div>';
            if (r) {
                c += '<div class="form-row">';
                if (sim(r.ind_gIBSCredPres)) c += campo('pf-ibs-cp-ibs', 'Crédito presumido do IBS, em % (pCredPres)', cp.p_ibs, DEC);
                if (sim(r.ind_gCBSCredPres)) c += campo('pf-ibs-cp-cbs', 'Crédito presumido da CBS, em % (pCredPres)', cp.p_cbs, DEC);
                c += '</div>' + checkbox('pf-ibs-cp-sus', 'Crédito sob condição suspensiva (vCredPresCondSus)', cp.cond_sus);
                if (sim(r.ind_dec_pag)) c += '<div>' + checkbox('pf-ibs-cp-dec', textoDecPag() || 'Declaração do pagamento ao fornecedor (xDecPag)', cp.dec_pag) + '</div>';
            }
            const cpAberto = cp.cod === '' || (!!r && ((sim(r.ind_gIBSCredPres) && cp.p_ibs === '') || (sim(r.ind_gCBSCredPres) && cp.p_cbs === '') || (sim(r.ind_dec_pag) && !cp.dec_pag)));
            h += ibsDet('pf-det-ibs-cp', 'Crédito presumido', c, cpAberto);
        }
        if (G.credPresZfm) h += ibsDet('pf-det-ibs-zfm', 'Crédito presumido do IBS na ZFM', htmlZfm(b.zfm_tp), b.zfm_tp === '');
        if (G.doacao === '2') h += ibsDet('pf-det-ibs-doacao', 'Doação', checkbox('pf-ibs-doacao', 'Operação de doação (indDoacao)', b.ind_doacao), !!b.ind_doacao);
        else if (G.doacao === '1') h += ibsDet('pf-det-ibs-doacao', 'Doação', '<div class="nf-dica" id="pf-ibs-doacao-fixa">Para este cClassTrib a indicação de doação (indDoacao) sai sempre na nota.</div>');
        return h;
    }

    function htmlFiscal(i) {
        seletores = [];
        const tab = PC.tabelaIcms(regime());
        let h = '<h4 class="pf-sec">Identificação</h4><div class="form-row">'
            + campo('pf-descricao', 'Descrição na nota', i.descricao, 'maxlength="120"')
            + campo('pf-unidade', 'Unidade comercial (ex.: UN, M2)', i.unidade, 'maxlength="6"')
            + campo('pf-unidade-trib', 'Unidade tributável (se diferente)', i.unidade_trib, 'maxlength="6"') + '</div>';
        if (mostraFator(i)) {
            h += '<div class="form-row">' + campo('pf-fator-trib', 'Fator de conversão (quantas ' + i.unidade_trib + ' há em 1 ' + (i.unidade || 'unidade comercial') + ')', i.fator_trib, DEC)
                + campo('pf-gtin-trib', 'GTIN da unidade tributável (cEANTrib, opcional)', i.gtin_trib, 'inputmode="numeric" maxlength="14"') + '</div>';
        }
        h += '<div class="form-row">' + sfCampo('pf-ncm', 'ncm', 'NCM (8 dígitos)', i.ncm)
            + sfCampo('pf-cest', 'cest', 'CEST (7 dígitos, opcional)', i.cest)
            + sfCampo('pf-origem', 'origem', 'Origem da mercadoria', i.origem) + '</div>'
            + '<div class="form-row">' + sfCampo('pf-cfop-int', 'cfop', 'CFOP dentro do estado (começa com 5)', i.cfop_interno, { filtro: c => /^5/.test(c.codigo) })
            + sfCampo('pf-cfop-ext', 'cfop', 'CFOP fora do estado (começa com 6)', i.cfop_externo, { filtro: c => /^6/.test(c.codigo) }) + '</div>';
        const extras = ['gtin', 'cbarra', 'extipi', 'ind_escala', 'cnpj_fab', 'inf_ad_prod'].some(k => i[k] !== '') || i.nve.length > 0;
        h += '<details class="pf-det" id="pf-det-extras"' + (extras ? ' open' : '') + '><summary>Dados adicionais do produto (opcionais)</summary><div class="form-row">'
            + campo('pf-gtin', 'GTIN / código de barras (cEAN; vazio = SEM GTIN)', i.gtin, 'inputmode="numeric" maxlength="14"')
            + campo('pf-cbarra', 'Código de barras próprio (cBarra, 3 a 30 caracteres)', i.cbarra, 'maxlength="30"')
            + campo('pf-nve', 'NVE (até 8, separados por vírgula; ex.: AA0001)', i.nve.join(', '))
            + campo('pf-extipi', 'EX da TIPI (EXTIPI, 2 ou 3 dígitos)', i.extipi, 'inputmode="numeric" maxlength="3"')
            + seletor('pf-ind-escala', 'Escala relevante (indEscala)', IND_ESCALA, i.ind_escala, 'Não informar')
            + campo('pf-cnpj-fab', 'CNPJ do fabricante (CNPJFab; exige CEST)', i.cnpj_fab, 'autocapitalize="characters" oninput="mascaraMaiuscula(this)" maxlength="18"') + '</div>'
            + areaTexto('pf-inf-ad-prod', 'Informações adicionais do produto (infAdProd, até 500 caracteres)', i.inf_ad_prod, 'maxlength="500"') + '</details>';

        h += '<h4 class="pf-sec">ICMS (operação interna)</h4>';
        if (!tab) {
            h += '<div class="nf-dica" id="pf-aviso-regime">Escolha o regime tributário em Dados fiscais da empresa.</div>';
        } else {
            h += htmlBloco('icms', i.icms, tab, { rotulo: tab === 'csosn' ? 'CSOSN do ICMS' : 'CST do ICMS' });
            h += '<div class="nf-dica" id="pf-dica-difal">O DIFAL (venda a consumidor final de outro estado) não é informado aqui: configure no bloco &quot;ICMS interestadual (venda para outro estado)&quot; ou em &quot;Regras por UF de destino&quot;.</div>';
            if (PC.exigeCativSn(regime()) || regime() === 'mei') {
                h += '<div class="form-row">' + seletor('pf-cativ-sn', 'Código de atividade do Simples Nacional (cAtivSN)', PC.CATIV_SN, i.cativ_sn, 'Escolha…') + '</div>'
                    + '<div class="nf-dica" id="pf-dica-cativ">A NF-e do Simples Nacional leva este código em cada item. Produtos já conferidos antes dele existir precisam escolher o código e ser conferidos de novo.</div>';
            }
            const rotCod = tab === 'csosn' ? 'CSOSN do ICMS' : 'CST do ICMS';
            h += '<details class="pf-det" id="pf-det-inter"' + (i.icms_inter.cod !== '' ? ' open' : '') + '><summary>ICMS interestadual (opcional)</summary>'
                + htmlBloco('inter', i.icms_inter, tab, { rotulo: rotCod + ' interestadual', difal: true, vazio: 'Vazio: operações interestaduais usam o ICMS da operação interna. O DIFAL (venda a consumidor final de outro estado) só pode ser configurado aqui, no bloco de venda para outro estado, ou em Regras por UF de destino.' }) + '</details>';
            const ufs = Object.keys(i.icms_uf).sort();
            const livres = opcoesDe('uf').filter(o => !ufs.includes(o.v));
            h += '<details class="pf-det" id="pf-det-uf"' + (ufs.length ? ' open' : '') + '><summary>Regras por UF de destino (opcional)</summary>'
                + '<div class="nf-dica">Para a UF de destino listada vale o bloco dela; para as demais, o ICMS interestadual (ou, se estiver vazio, o da operação interna).</div>'
                + ufs.map(uf => '<div class="pf-uf" id="pf-uf-' + uf + '-bloco"><div class="pf-uf-topo"><strong>UF de destino: ' + uf + '</strong>'
                    + '<button type="button" class="btn btn-outline btn-sm" data-pf-uf-remover="' + uf + '">Remover UF</button></div>'
                    + htmlBloco('uf-' + uf, i.icms_uf[uf], tab, { rotulo: rotCod + ' para ' + uf, difal: true }) + '</div>').join('')
                + '<div class="pf-linha"><div class="form-group"><label for="pf-uf-nova">UF de destino</label><select id="pf-uf-nova"><option value="">Escolha a UF…</option>'
                + livres.map(o => '<option value="' + esc(o.v) + '">' + esc(o.l) + '</option>').join('') + '</select></div>'
                + '<button type="button" class="btn btn-outline btn-sm" data-pf-acao="add-uf">+ Adicionar UF</button></div></details>';
            h += '<details class="pf-det" id="pf-det-exterior"' + (i.icms_exterior.cod !== '' ? ' open' : '') + '><summary>ICMS para o exterior (opcional)</summary>'
                + htmlBloco('exterior', i.icms_exterior, tab, { rotulo: rotCod + ' para o exterior', vazio: 'Vazio: operações com o exterior ficam bloqueadas até este bloco ser configurado.' }) + '</details>';
        }

        h += htmlIpi(i) + htmlPisCofins('PIS', 'pis', i.pis) + htmlPisCofins('COFINS', 'cofins', i.cofins);

        h += htmlIbs(i);
        h += htmlIs(i);
        return h;
    }

    // manter: remonta o mesmo produto (campo estrutural mudou) e preserva as secoes que o usuario abriu
    function renderForm(manter) {
        const card = el('pf-form-card');
        const f = el('pf-form');
        if (!card || !f) return;
        if (!rasc) { card.style.display = 'none'; f.innerHTML = ''; seletores = []; return; }
        card.style.display = '';
        const abertos = manter ? Array.from(f.querySelectorAll('details[open]')).map(d => d.id) : [];
        const estado = lerEstado();
        const i = rasc;
        seletores = [];
        let h = '<h4 style="margin:0 0 6px" id="pf-titulo">' + (novoItem ? 'Novo produto fiscal' : esc(i.nome)) + '</h4>';
        if (!novoItem) h += '<div class="nf-dica" style="margin-bottom:8px">Situação: <span id="pf-situacao">' + badge(PC.situacao(i, estado, regime())) + '</span></div>';
        if (!modeloNoEstoque(i)) h += '<div class="nf-dica" id="pf-sem-estoque">nenhuma persiana com este modelo</div>';
        if (i.tipo === 'avulso') {
            h += '<div class="form-row">' + campo('pf-nome', 'Nome do produto', i.nome, 'maxlength="80"')
                + '<div class="form-group"><label for="pf-material">Material do estoque (opcional)</label><select id="pf-material"><option value="">Nenhum</option>'
                + (() => {
                    const lst = materiais().map(m => ({ v: String(m.id), l: t(m.nome) || ('Material ' + m.id) }));
                    if (i.material_id !== '' && !lst.some(o => o.v === i.material_id)) lst.push({ v: i.material_id, l: '(material removido)' });
                    return lst.sort((a, b) => a.l.localeCompare(b.l, 'pt-BR')).map(o => '<option value="' + esc(o.v) + '"' + (o.v === i.material_id ? ' selected' : '') + '>' + esc(o.l) + '</option>').join('');
                })() + '</select></div></div>';
        }
        if (i.tipo === 'persiana') {
            const alvos = PC.ordenar(estado.itens.filter(o => o.id !== i.id && t(o.usa_produto) === '')).map(o => ({ v: o.id, l: o.nome }));
            h += seletor('pf-usa-produto', 'Usar a classificação de', alvos, i.usa_produto, 'Esta persiana tem classificação própria');
        }
        h += i.usa_produto !== '' ? '' : htmlFiscal(i);
        h += '<div id="pf-msg" role="status" aria-live="polite"></div>';
        h += '<div style="display:flex;gap:10px;align-items:center;margin-top:12px">'
            + '<button type="button" class="btn btn-primary" id="pf-salvar" data-pf-acao="salvar">Salvar produto fiscal</button>'
            + '<button type="button" class="btn btn-outline" id="pf-cancelar" data-pf-acao="fechar">Fechar</button></div>';
        f.innerHTML = h;
        abertos.forEach(id => { const d = id && el(id); if (d && d.tagName === 'DETAILS') d.open = true; });
        montarSeletores();
        atualizarStatus();
    }

    // ---------- leitura do formulario ----------
    const lerCampo = id => { const e = el(id); return e ? e.value : null; };

    // le um bloco de ICMS: so entra o que a tela mostra para o codigo escolhido; o resto do bloco volta vazio
    function lerBloco(pref, base, tab) {
        const id = campo => 'pf-' + pref + '-' + campo;
        const cod = lerCampo(id('cod'));
        if (cod === null) return base;   // bloco que nao esta na tela: nao mexe
        if (t(cod) === '') return PC.blocoVazio();
        const b = Object.assign({}, base, { cod: t(cod) });
        NG.CAMPOS_BLOCO.forEach(cp => { const x = lerCampo(id(cp.campo)); if (x !== null) b[cp.campo] = t(x); });
        ['cbenef', 'p_icms_uf_dest', 'p_fcp_uf_dest', 'p_icms_inter', 'difal_base'].forEach(k => { const x = lerCampo(id(k)); if (x !== null) b[k] = t(x); });
        const ck = el(id('ipi_na_base'));
        if (ck) b.ipi_na_base = ck.checked;
        const gc = [];
        for (let k = 0; el(id('gcred-' + k + '-codigo')); k++) {
            const g = { codigo: t(lerCampo(id('gcred-' + k + '-codigo'))), p: t(lerCampo(id('gcred-' + k + '-p'))) };
            if (g.codigo !== '' || g.p !== '') gc.push(g);   // linha em branco nao fica no produto (nao muda a assinatura)
        }
        if (ck) b.gcred = gc;
        // estrutura: o grupo vem do codigo; combinacao que nao existe (ex.: codigo trocado) volta ao grupo comum
        let grupo = NG.grupoDoCodigo(b.cod, tab, b.grupo_especial);
        if (!grupo && b.grupo_especial !== '') { b.grupo_especial = ''; grupo = NG.grupoDoCodigo(b.cod, tab, ''); }
        const mostrados = new Set(grupo ? NG.camposDoBloco(grupo, b).map(c => c.campo) : []);
        NG.CAMPOS_BLOCO.forEach(cp => { if (!mostrados.has(cp.campo)) b[cp.campo] = ''; });
        if (!grupo) { b.cbenef = ''; b.ipi_na_base = false; b.gcred = []; }
        if (!grupo || pref === 'icms' || pref === 'exterior') ['p_icms_uf_dest', 'p_fcp_uf_dest', 'p_icms_inter', 'difal_base'].forEach(k => { b[k] = ''; });   // DIFAL so nos blocos interestadual e por UF (nunca no interno nem no do exterior)
        return b;
    }

    // le o bloco do IBS/CBS: so entra o que a tela mostra para o CST e o cClassTrib; o que o grupo nao tem volta vazio.
    // Tabela que nao diz nada (nao carregada): nao mexe no que ja esta gravado.
    function lerIbs(base) {
        const x = id => { const e = el(id); return e ? t(e.value) : null; };
        const dg = id => { const e = x(id); return e === null ? null : e.replace(/\D/g, ''); };
        const o = Object.assign({}, base.ibscbs, { cred_pres: Object.assign({}, base.ibscbs.cred_pres) });
        o.cst = dg('pf-ibs-cst') || ''; o.cclasstrib = dg('pf-cclasstrib') || '';
        const G = PC.gruposIbs(o.cst, o.cclasstrib);
        const flag = (v, vazio) => (vazio ? false : v);
        const pega = (campo, id, f) => { const v = f ? f(id) : x(id); if (v !== null) o[campo] = v; };
        const limpa = ks => ks.forEach(k => { o[k] = ''; });
        const aliq = flag(G.gIBSCBS, o.cst === '');
        if (aliq === true) { pega('p_ibs_uf', 'pf-ibs-p-uf'); pega('p_ibs_mun', 'pf-ibs-p-mun'); pega('p_cbs', 'pf-ibs-p-cbs'); } else if (aliq === false) limpa(['p_ibs_uf', 'p_ibs_mun', 'p_cbs']);
        const dif = flag(G.gDif, o.cst === '');
        if (dif === true) { pega('p_dif_ibs_uf', 'pf-ibs-dif-uf'); pega('p_dif_ibs_mun', 'pf-ibs-dif-mun'); pega('p_dif_cbs', 'pf-ibs-dif-cbs'); } else if (dif === false) limpa(['p_dif_ibs_uf', 'p_dif_ibs_mun', 'p_dif_cbs']);
        const reg = flag(G.tribRegular, o.cclasstrib === '');
        if (reg === true) { pega('reg_cst', 'pf-ibs-reg-cst', dg); pega('reg_cclasstrib', 'pf-ibs-reg-cclasstrib', dg); } else if (reg === false) limpa(['reg_cst', 'reg_cclasstrib']);
        const cps = flag(G.credPres, o.cclasstrib === '');
        const cp = o.cred_pres;
        if (cps === true) {
            const cod = x('pf-ibs-cp-cod');
            if (cod !== null) cp.cod = cod;
            if (el('pf-ibs-cp-ibs')) cp.p_ibs = x('pf-ibs-cp-ibs');
            if (el('pf-ibs-cp-cbs')) cp.p_cbs = x('pf-ibs-cp-cbs');
            if (el('pf-ibs-cp-sus')) cp.cond_sus = el('pf-ibs-cp-sus').checked;
            if (el('pf-ibs-cp-dec')) cp.dec_pag = el('pf-ibs-cp-dec').checked;
            const r = obterTab('ccredpres', cp.cod);
            if (cp.cod === '') o.cred_pres = { cod: '', p_ibs: '', p_cbs: '', cond_sus: false, dec_pag: false };
            else if (!r) {
                // so limpa quando a tabela carregou e o codigo nao existe; tabela ainda carregando nao apaga o que esta gravado
                if (TC && TC.disponivel('ccredpres')) { cp.p_ibs = ''; cp.p_cbs = ''; cp.cond_sus = false; cp.dec_pag = false; }
            }
            else {
                if (!sim(r.ind_gIBSCredPres)) cp.p_ibs = '';
                if (!sim(r.ind_gCBSCredPres)) cp.p_cbs = '';
                if (!sim(r.ind_dec_pag)) cp.dec_pag = false;
            }
        } else if (cps === false) o.cred_pres = { cod: '', p_ibs: '', p_cbs: '', cond_sus: false, dec_pag: false };
        const zfm = flag(G.credPresZfm, o.cst === '');
        if (zfm === true) { pega('zfm_tp', 'pf-ibs-zfm-tp'); } else if (zfm === false) limpa(['zfm_tp']);
        const doa = flag(G.doacao, o.cclasstrib === '');
        if (doa === '2') { if (el('pf-ibs-doacao')) o.ind_doacao = el('pf-ibs-doacao').checked; } else if (doa !== null) o.ind_doacao = false;
        return o;
    }

    function lerIpi(base) {
        const usa = !!(el('pf-ipi-usa') && el('pf-ipi-usa').checked);
        const ipi = Object.assign({}, base.ipi, { usa });
        if (!usa) return Object.assign(ipi, { cst: '', enq: '', tipo: '', aliq: '', v_unid: '', c_selo: '', q_selo: '', cnpj_prod: '' });
        const dig = id => { const x = lerCampo(id); return x === null ? null : x.replace(/\D/g, ''); };
        const pega = (campo, id, f) => { const x = f ? f(id) : lerCampo(id); if (x !== null) ipi[campo] = t(x); };
        pega('cst', 'pf-ipi-cst'); pega('enq', 'pf-ipi-enq', dig); pega('aliq', 'pf-ipi-aliq'); pega('v_unid', 'pf-ipi-v_unid');
        pega('c_selo', 'pf-ipi-c_selo'); pega('q_selo', 'pf-ipi-q_selo', dig); pega('cnpj_prod', 'pf-ipi-cnpj_prod', dig);
        const trib = NG.nos('IPITrib')[0];
        if (!(trib && trib.enum && trib.enum.includes(ipi.cst))) return Object.assign(ipi, { tipo: '', aliq: '', v_unid: '' });   // IPINT: sem tipo nem valores
        // tipo: a tela mostra o tipo efetivo (item antigo com aliquota vale 'aliq'); so grava se o usuario escolheu outro
        const dom = lerCampo('pf-ipi-tipo');
        ipi.tipo = dom === null || dom === PC.ipiTipo(base.ipi) ? base.ipi.tipo : dom;
        const tp = PC.ipiTipo(ipi);
        if (tp !== 'aliq') ipi.aliq = '';
        if (tp !== 'unid') ipi.v_unid = '';
        return ipi;
    }

    function lerPisCofins(k, nome, base) {
        const pre = 'pf-' + k;
        const o = Object.assign({}, base[k]);
        const pega = (campo, id) => { const x = lerCampo(id); if (x !== null) o[campo] = t(x); };
        pega('cst', pre + '-cst'); pega('tipo', pre + '-tipo'); pega('aliq', pre + '-aliq'); pega('v_aliq_prod', pre + '-v_aliq_prod');
        const ex = el(pre + '-excluir_icms');
        if (ex) o.excluir_icms = ex.checked;
        const r = ramoPisCofins(nome, o.cst, o.tipo);
        if (!r.outr) o.tipo = '';
        if (r.ramo !== 'aliq') { o.aliq = ''; o.excluir_icms = false; }
        if (r.ramo !== 'qtde') o.v_aliq_prod = '';
        const usa = !!(el(pre + '-st-usa') && el(pre + '-st-usa').checked);
        const st = Object.assign({}, base[k].st, { usa });
        if (!usa) { o.st = { usa: false, tipo: '', aliq: '', v_aliq_prod: '', ind_soma: '' }; return o; }
        const pegaSt = campo => { const x = lerCampo(pre + '-st-' + campo); if (x !== null) st[campo] = t(x); };
        ['tipo', 'aliq', 'v_aliq_prod', 'ind_soma'].forEach(pegaSt);
        if (st.tipo !== 'aliq') st.aliq = '';
        if (st.tipo !== 'qtde') st.v_aliq_prod = '';
        o.st = st;
        return o;
    }

    // le o formulario para um item (campos escondidos voltam vazios; com "usar a classificacao de" mantem os proprios)
    function lerForm() {
        const base = PC.normalizarItem(rasc);
        const v = id => { const e = el(id); return e ? e.value : ''; };
        const dig = id => v(id).replace(/\D/g, '');
        const sel = el('pf-usa-produto');
        if (sel) base.usa_produto = sel.value;
        if (base.tipo === 'avulso') { base.nome = t(v('pf-nome')); base.material_id = v('pf-material'); }
        if (!el('pf-descricao')) return base;   // classificacao de outro produto: sem campos proprios na tela
        const tab = PC.tabelaIcms(regime());
        Object.assign(base, {
            descricao: t(v('pf-descricao')), unidade: t(v('pf-unidade')), unidade_trib: t(v('pf-unidade-trib')),
            ncm: dig('pf-ncm'), cest: dig('pf-cest'), origem: v('pf-origem'), cfop_interno: dig('pf-cfop-int'), cfop_externo: dig('pf-cfop-ext'),
            gtin: dig('pf-gtin'), cbarra: t(v('pf-cbarra')), nve: v('pf-nve').split(/[\s,;]+/).map(x => x.toUpperCase()).filter(Boolean).slice(0, 8),
            extipi: dig('pf-extipi'), ind_escala: v('pf-ind-escala'), cnpj_fab: dig('pf-cnpj-fab'), inf_ad_prod: t(v('pf-inf-ad-prod'))
        });
        base.ibscbs = lerIbs(base);
        base.cst_is = dig('pf-is-cst'); base.cclasstrib_is = dig('pf-is-cclasstrib');
        // o fator e o GTIN tributavel so existem quando a unidade tributavel e outra
        if (mostraFator(base)) { base.fator_trib = t(v('pf-fator-trib')); base.gtin_trib = dig('pf-gtin-trib'); } else { base.fator_trib = ''; base.gtin_trib = ''; }
        if (tab) {
            base.icms = lerBloco('icms', base.icms, tab);
            base.icms_inter = lerBloco('inter', base.icms_inter, tab);
            base.icms_exterior = lerBloco('exterior', base.icms_exterior, tab);
            Object.keys(base.icms_uf).forEach(uf => { base.icms_uf[uf] = lerBloco('uf-' + uf, base.icms_uf[uf], tab); });
        }
        base.ipi = lerIpi(base);
        base.pis = lerPisCofins('pis', 'PIS', base);
        base.cofins = lerPisCofins('cofins', 'COFINS', base);
        if (el('pf-cativ-sn')) base.cativ_sn = v('pf-cativ-sn');
        return base;
    }

    const comRascunho = item => PC.salvarItem(lerEstado(), item);

    // pendencias e caixa de conferencia (so quando nao ha pendencias)
    function atualizarStatus() {
        const m = el('pf-msg');
        if (!m || !rasc) return;
        const item = PC.normalizarItem(rasc);
        const estado = comRascunho(item);
        const pend = PC.pendencias(item, estado, regime());
        let h = '';
        if (pend.length) {
            h += '<div id="pf-pendencias" style="color:#F43927;font-size:13px"><strong>Falta corrigir:</strong><ul class="nf-falta">' + pend.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul></div>';
        } else if (item.usa_produto !== '') {
            const alvo = estado.itens.find(o => o.id === item.usa_produto);
            h += '<div class="nf-dica" id="pf-usa-aviso">A situação desta persiana é a de ' + esc(alvo ? alvo.nome : '') + ': ' + badge(PC.situacao(item, estado, regime())) + '</div>';
        } else {
            const igual = !!(item.conferido && item.conferido.assinatura === PC.assinatura(item));
            const marca = marcado !== null ? marcado : igual;
            h += '<label class="pf-check"><input type="checkbox" id="pf-conferido"' + (marca ? ' checked' : '') + '> Classificação conferida pelo contador</label>';
            if (igual) h += '<div class="nf-dica" id="pf-conferido-info">Conferido por ' + esc(item.conferido.por) + ' em ' + esc(fmtData(item.conferido.em)) + '.</div>';
        }
        m.innerHTML = h;
    }

    // ---------- acoes ----------
    async function abrir() {
        sincronizado();
        rasc = null; novoItem = false; marcado = null; extraGcred = {};
        renderForm();
        const meu = ++seqCarga;
        const alvo = el('pf-lista');
        if (alvo) alvo.innerHTML = '<div class="nf-dica" id="pf-carregando">' + TEXTO_CARREGANDO + '</div>';
        const r0 = el('nfe-produtos-resumo'); if (r0) r0.textContent = TEXTO_CARREGANDO;
        await garantirTabelas();
        if (meu !== seqCarga) return;
        const estado = lerEstado();
        renderLista(estado);
        const r = el('nfe-produtos-resumo'); if (r) r.textContent = resumoTexto(estado);
    }
    function editar(id) {
        if (el('pf-carregando')) return;   // lista ainda carregando as tabelas
        const i = lerEstado().itens.find(o => o.id === id);
        if (!i) return;
        rasc = PC.normalizarItem(i); novoItem = false; marcado = null; extraGcred = {};
        renderForm();
        const c = el('pf-form-card'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' });
    }
    function novo() {
        rasc = PC.novoAvulso(lerEstado(), ''); novoItem = true; marcado = null; extraGcred = {};
        renderForm();
        const n = el('pf-nome'); if (n) n.focus();
    }
    function fechar() { rasc = null; novoItem = false; marcado = null; extraGcred = {}; renderForm(); }

    function depoisDeGravar(estado) {
        renderLista(estado);
        const r = el('nfe-produtos-resumo'); if (r) r.textContent = resumoTexto(estado);
        if (raiz.FiscalEmpresa && raiz.FiscalEmpresa.atualizarCartoes) raiz.FiscalEmpresa.atualizarCartoes();
    }

    function salvar() {
        if (!rasc) return;
        const marcou = !!(el('pf-conferido') && el('pf-conferido').checked);
        let item = lerForm();
        if (item.tipo === 'avulso' && item.nome === '') {
            const m = el('pf-msg');
            if (m) m.innerHTML = '<div id="pf-erro-nome" style="color:#F43927;font-size:13px">Informe o nome do produto.</div>';
            return;
        }
        if (item.tipo === 'avulso' && item.descricao === '') item.descricao = item.nome;
        const rg = regime();
        const est = PC.salvarItem(lerEstado(), item);
        const semPend = PC.pendencias(item, est, rg).length === 0;
        if (item.usa_produto === '' && semPend && marcou) {
            if (!(item.conferido && item.conferido.assinatura === PC.assinatura(item))) {
                const u = typeof getUsuarioLogado === 'function' ? getUsuarioLogado() : null;
                item = PC.conferir(item, u && u.nome ? u.nome : '', new Date(), est, rg);
            }
        } else {
            item.conferido = null;
        }
        const final = PC.salvarItem(est, item);
        if (!gravar(final)) return;
        rasc = PC.normalizarItem(final.itens.find(o => o.id === item.id)); novoItem = false; marcado = null; extraGcred = {};
        depoisDeGravar(final);
        renderForm();
        if (typeof toast === 'function') toast('Produto fiscal salvo!', 'success');
    }

    async function excluir(id) {
        const i = lerEstado().itens.find(o => o.id === id);
        if (!i || i.tipo !== 'avulso') return;
        const ok = typeof showConfirm === 'function' ? await showConfirm('Excluir o produto fiscal "' + i.nome + '"?', '🗑️', 'Excluir') : true;
        if (!ok) return;
        const estado = PC.excluir(lerEstado(), id);
        if (!gravar(estado)) return;
        if (rasc && (rasc.id === id || rasc.usa_produto === id)) { rasc = null; novoItem = false; }
        depoisDeGravar(estado);
        renderForm();
        if (typeof toast === 'function') toast('Produto fiscal excluído.', 'success');
    }

    // marcar/desmarcar a conferencia (a gravacao acontece em Salvar)
    function conferir() {
        const c = el('pf-conferido');
        marcado = !!(c && c.checked);
    }

    // ---------- regras por UF e creditos presumidos ----------
    function adicionarUf() {
        if (!rasc) return;
        rasc = lerForm();
        const uf = t(el('pf-uf-nova') && el('pf-uf-nova').value);
        if (uf === '' || rasc.icms_uf[uf]) return;
        const todos = Object.assign({}, rasc.icms_uf, { [uf]: PC.blocoVazio() });
        rasc.icms_uf = {};
        Object.keys(todos).sort().forEach(k => { rasc.icms_uf[k] = todos[k]; });
        marcado = null;
        renderForm(true);
    }
    function removerUf(uf) {
        if (!rasc) return;
        rasc = lerForm();
        delete rasc.icms_uf[uf];
        marcado = null;
        renderForm(true);
    }
    function adicionarGcred(pref) {
        if (!rasc) return;
        rasc = lerForm();
        const b = blocoDe(rasc, pref);
        if (!b) return;
        if (b.gcred.length + (extraGcred[pref] || 0) < MAX_GCRED) extraGcred[pref] = (extraGcred[pref] || 0) + 1;
        renderForm(true);
    }
    function removerGcred(pref, idx) {
        if (!rasc) return;
        ['codigo', 'p'].forEach(c => { const e = el('pf-' + pref + '-gcred-' + idx + '-' + c); if (e) e.value = ''; });
        rasc = lerForm();   // a linha em branco nao volta
        extraGcred[pref] = 0;
        marcado = null;
        renderForm(true);
    }

    function iniciar() {
        if (!PC) return;
        const area = el('fis-nfe-produtos');
        if (!area) return;
        area.addEventListener('click', ev => {
            const b = ev.target.closest('button');
            if (!b) return;
            if (b.hasAttribute('data-pf-editar')) editar(b.getAttribute('data-pf-editar'));
            else if (b.hasAttribute('data-pf-excluir')) excluir(b.getAttribute('data-pf-excluir'));
            else if (b.hasAttribute('data-pf-uf-remover')) removerUf(b.getAttribute('data-pf-uf-remover'));
            else if (b.getAttribute('data-pf-acao') === 'salvar') salvar();
            else if (b.getAttribute('data-pf-acao') === 'fechar') fechar();
            else if (b.getAttribute('data-pf-acao') === 'add-uf') adicionarUf();
            else if (b.getAttribute('data-pf-acao') === 'add-gcred') adicionarGcred(b.getAttribute('data-pf-bloco'));
            else if (b.getAttribute('data-pf-acao') === 'rem-gcred') removerGcred(b.getAttribute('data-pf-bloco'), b.getAttribute('data-pf-idx'));
        });
        const form = el('pf-form');
        const mudou = ev => {
            if (!rasc) return;
            if (ev.target.id === 'pf-conferido') { conferir(); return; }
            if (ev.target.classList && ev.target.classList.contains('sf-busca')) return;   // digitando na busca: o valor so muda ao escolher
            marcado = null;
            rasc = lerForm();
            const id = ev.target.id;
            if (ev.type === 'change' && (id === 'pf-unidade' || id === 'pf-unidade-trib')) {
                // o fator de conversao so existe com unidade tributavel diferente: remonta so quando isso muda (sem tirar o foco de quem esta digitando)
                if (!!el('pf-fator-trib') !== mostraFator(rasc)) renderForm(true); else atualizarStatus();
            } else if (ev.type === 'change' && ehEstrutural(id)) {
                renderForm(true);
                // o seletor fiscal abre a lista ao receber o foco (e taparia o botao Salvar): devolve o foco sem abrir a lista
                if (el(id + '-busca')) { if (SF && SF.focar) SF.focar(id); } else { const e = el(id); if (e) e.focus(); }
            } else {
                atualizarStatus();
            }
        };
        form.addEventListener('input', mudou);
        form.addEventListener('change', mudou);
    }

    raiz.ProdutosFiscais = { abrir, editar, salvar, novo, excluir, conferir, atualizarResumo };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})(window);
