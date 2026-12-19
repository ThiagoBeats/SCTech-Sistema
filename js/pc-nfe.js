'use strict';
// NF-e anexada aos pedidos de compra (Fornecedores > Pedidos de compra).
// Dados no pedido: pc.nfes = [{ id, chave, numero, serie, data_emissao, valor, emitente_doc, emitente_nome,
//   xml (texto, so quando o arquivo e UTF-8 limpo) ou xml_b64 + xml_encoding (bytes originais), xml_nome,
//   tem_pdf, pdf_nome, pdf_tamanho, anexada_em, anexada_por }].
// O XML e o PDF sao opcionais, mas e preciso um dos dois. Nota so com PDF: chave/numero/serie/emitente vazios, valor null.
// O PDF fica no IndexedDB (NfArquivos) com a chave 'pc:<pcId>:<nfeId>'. Carregado depois de app.js.

const PCNFE_PDF_MAX = 1024 * 1024;
const PCNFE_MSG_NAO_NFE = 'Este arquivo não é o XML de uma NF-e.';
const PCNFE_MSG_NAO_PDF = 'Este arquivo não é um PDF.';
const PCNFE_MSG_PDF_GRANDE = 'Arquivo grande demais para guardar no navegador. Guarde o PDF no computador e anexe só o XML.';
const PCNFE_MSG_SEM_IDB = 'Este navegador não permite guardar o PDF. Guarde o PDF no computador e anexe só o XML.';

let _pcNfeEst = null;   // { pcId, nota, xmlTexto, xmlB64, xmlEnc, xmlNome, pdfBytes, pdfNome, erroPdf, recusa }

const _pcNfeEsc = s => escapeHtml(String(s == null ? '' : s));
const _pcNfeBrl = v => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const _pcNfeDataBr = d => /^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) + '/' + String(d).slice(0, 4) : '';
const _pcNfePode = () => temAcesso('fornecedores', 'completo') || temAcesso('financeiro.pagar', 'completo');
const _pcNfePodeVer = () => temAcesso('fornecedores', 'visualizar');
const _pcNfePC = id => db.pedidos_compra.find(p => String(p.id) === String(id));
const _pcNfeTotal = pc => (pc.itens || []).reduce((s, i) => s + (Number(i.subtotal) || 0), 0);
const _pcNfeEhPdf = b => !!b && b.length >= 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;
const _pcNfeQuem = () => { const u = typeof getUsuarioLogado === 'function' ? getUsuarioLogado() : null; return u ? (u.nome || String(u.id)) : ''; };
function _pcNfeDoc(d) {
    const s = String(d || '').replace(/\D/g, '');
    if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    return s;
}

function _pcNfeFechar(id) { const o = document.getElementById(id); if (o) o.remove(); }
function _pcNfeJanela(id, titulo, largura) {
    _pcNfeFechar(id);
    const o = document.createElement('div');
    o.className = 'modal-overlay nf-overlay';
    o.id = id;
    o.style.zIndex = '9600';   // acima do documento do pedido (9000), de onde esta janela tambem abre
    o.innerHTML = `<div class="modal-box nf-box" style="max-width:${largura || 760}px">
        <div class="modal-header"><h3>${titulo}</h3><button type="button" class="modal-close" aria-label="Fechar" onclick="_pcNfeFechar('${id}')">×</button></div>
        <div class="modal-body"></div>
    </div>`;
    document.body.appendChild(o);
    o.addEventListener('click', e => { if (e.target === o) o.remove(); });
    return o;
}
function _pcNfeLerBytes(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(new Uint8Array(r.result));
        r.onerror = () => reject(r.error);
        r.readAsArrayBuffer(file);
    });
}

// XML pelos bytes, na codificacao da declaracao (padrao UTF-8). b64 so quando os bytes nao voltam iguais a partir do texto.
async function _pcNfeLerXml(file) {
    const bytes = await _pcNfeLerBytes(file);
    let enc = 'utf-8';
    const cabeca = Array.from(bytes.subarray(0, 200)).map(c => String.fromCharCode(c)).join('');
    const m = /^(?:\xEF\xBB\xBF)?\s*<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(cabeca);
    if (m) enc = m[1].trim().toLowerCase();
    let texto = '', limpo = false;
    try { texto = new TextDecoder(enc, { fatal: enc === 'utf-8' || enc === 'utf8', ignoreBOM: true }).decode(bytes); limpo = enc === 'utf-8' || enc === 'utf8'; }
    catch (e) {
        enc = 'windows-1252';
        try { texto = new TextDecoder(enc, { ignoreBOM: true }).decode(bytes); } catch (e2) { texto = ''; }
    }
    return { texto, encoding: enc, b64: limpo ? null : NfArquivos.paraBase64(bytes) };
}
function _pcNfeXmlBytes(n) {
    if (n.xml_b64) return NfArquivos.deBase64(n.xml_b64);
    return new TextEncoder().encode(n.xml || '');
}

// ---------- janela ----------
function abrirNfePC(pcId) {
    const pc = _pcNfePC(pcId);
    if (!pc || !_pcNfePodeVer()) return;
    _pcNfeJanela('pcnfe-janela', `NF-e do pedido de compra #${_pcNfeEsc(formatPedidoId(pc.id))}`, 820);
    _pcNfeRenderLista(pc.id);
}

function _pcNfeRenderLista(pcId) {
    const o = document.getElementById('pcnfe-janela');
    const pc = _pcNfePC(pcId);
    if (!o || !pc) return;
    const pode = _pcNfePode();
    const nfes = pc.nfes || [];
    const linhas = nfes.map(n => {
        const temXml = !!(n.xml || n.xml_b64);
        const nr = !temXml && !n.numero ? 'Só PDF' + (n.pdf_nome ? ' · ' + n.pdf_nome : '')
            : [n.numero ? 'Nº ' + n.numero : 'Sem número', n.serie ? 'série ' + n.serie : ''].filter(Boolean).join(' / ');
        const idj = _pcNfeEsc(JSON.stringify(n.id));
        return `<div class="nf-linha" data-nfe="${_pcNfeEsc(n.id)}">
            <div class="nf-linha-topo">
                <span class="nf-tipo">NF-e</span>
                <span class="nf-num">${_pcNfeEsc(nr)}</span>
                <span class="nf-data">${_pcNfeEsc(_pcNfeDataBr(n.data_emissao))}</span>
                ${n.valor == null ? '' : `<span class="nf-valor">R$ ${_pcNfeBrl(n.valor)}</span>`}
            </div>
            ${n.emitente_nome || n.emitente_doc ? `<div class="nf-linha-topo" style="font-size:12px;color:#8F8F8F">Emitente: ${_pcNfeEsc(n.emitente_nome || '')}${n.emitente_doc ? ' (' + _pcNfeEsc(_pcNfeDoc(n.emitente_doc)) + ')' : ''}</div>` : ''}
            <div class="nf-acoes">
                <button type="button" class="btn btn-outline btn-sm" onclick="pcNfeVerPdf(${Number(pcId)}, ${idj})">Ver PDF</button>
                ${temXml ? `<button type="button" class="btn btn-outline btn-sm pcnfe-baixar-xml" onclick="pcNfeBaixarXml(${Number(pcId)}, ${idj})">Baixar XML</button>` : ''}
                ${pode ? `<button type="button" class="btn btn-outline btn-sm btn-danger pcnfe-remover" onclick="pcNfeRemover(${Number(pcId)}, ${idj})">Remover</button>` : ''}
            </div>
        </div>`;
    }).join('');
    const soma = nfes.reduce((s, n) => s + (Number(n.valor) || 0), 0);
    o.querySelector('.modal-body').innerHTML = `
        <div class="nf-topo">
            <span class="nf-resumo">${_pcNfeEsc(pc.fornecedor_nome || '')} · pedido R$ ${_pcNfeBrl(_pcNfeTotal(pc))}${nfes.length ? ' · notas R$ ' + _pcNfeBrl(soma) : ''}</span>
            ${pode ? `<button type="button" class="btn btn-success" id="pcnfe-btn-anexar" onclick="pcNfeNova(${Number(pcId)})">Anexar NF-e</button>` : ''}
        </div>
        <div class="nf-lista">${linhas || '<p class="nf-vazio">Nenhuma NF-e neste pedido de compra.</p>'}</div>
        <div id="pcnfe-form"></div>`;
}

// ---------- anexar ----------
function pcNfeNova(pcId) {
    if (!_pcNfePode()) { showAlert('Você não tem permissão para realizar esta ação.', '🚫'); return; }
    const pc = _pcNfePC(pcId);
    const alvo = document.getElementById('pcnfe-form');
    if (!pc || !alvo) return;
    _pcNfeEst = { pcId: pc.id, nota: null, xmlTexto: '', xmlB64: null, xmlEnc: 'utf-8', xmlNome: '', pdfBytes: null, pdfNome: '', erroPdf: '', recusa: '' };
    alvo.innerHTML = `
        <hr style="margin:14px 0">
        <p style="font-size:13px;color:#8F8F8F;margin:0 0 10px">Anexe o XML, o PDF da nota ou os dois. Com o XML, o sistema lê número, valor e emitente sozinho.</p>
        <div class="form-group"><label for="pcnfe-xml">XML da NF-e (opcional)</label><input type="file" id="pcnfe-xml" accept=".xml,text/xml,application/xml" onchange="_pcNfeAoEscolherXml(this)"></div>
        <div class="nf-erro" id="pcnfe-msg-xml" hidden></div>
        <div class="nf-avisos" id="pcnfe-avisos" hidden></div>
        <div id="pcnfe-lido" hidden style="font-size:13px;margin-bottom:10px"></div>
        <div class="form-group"><label for="pcnfe-pdf">PDF da nota / DANFE (opcional, até 1 MB)</label><input type="file" id="pcnfe-pdf" accept=".pdf,application/pdf" onchange="_pcNfeAoEscolherPdf(this)"></div>
        <div class="nf-erro" id="pcnfe-msg-pdf" hidden></div>
        <div class="nf-rodape">
            <button type="button" class="btn btn-outline" onclick="document.getElementById('pcnfe-form').innerHTML=''">Cancelar</button>
            <button type="button" class="btn btn-success" id="pcnfe-salvar" disabled onclick="pcNfeSalvar()">Salvar NF-e</button>
        </div>`;
}
function _pcNfeMsg(id, texto) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = texto || '';
    el.hidden = !texto;
}
function _pcNfeAtualizarBotao() {
    const b = document.getElementById('pcnfe-salvar');
    if (b && _pcNfeEst) b.disabled = !((_pcNfeEst.nota || _pcNfeEst.pdfBytes) && !_pcNfeEst.recusa && !_pcNfeEst.erroPdf);
}
function _pcNfeConferir(pc, nota) {
    const forn = db.fornecedores.find(f => f.id == pc.fornecedor_id);
    return FiscalCore.conferirNfePC(nota, { pc, pcs: db.pedidos_compra, fornecedorDoc: forn ? forn.cnpj : '', total: _pcNfeTotal(pc) });
}
async function _pcNfeAoEscolherXml(input) {
    const est = _pcNfeEst;
    if (!est) return;
    est.nota = null; est.recusa = ''; est.xmlTexto = ''; est.xmlB64 = null; est.xmlEnc = 'utf-8'; est.xmlNome = '';
    const av = document.getElementById('pcnfe-avisos'); av.hidden = true; av.innerHTML = '';
    document.getElementById('pcnfe-lido').hidden = true;
    _pcNfeMsg('pcnfe-msg-xml', '');
    const file = input.files && input.files[0];
    if (file) {
        let lido = { texto: '', encoding: 'utf-8', b64: null };
        try { lido = await _pcNfeLerXml(file); } catch (e) { /* vazio: nao e NF-e */ }
        if (_pcNfeEst !== est || !document.getElementById('pcnfe-form')) return;
        const res = FiscalCore.lerXmlNota(lido.texto);
        const pc = _pcNfePC(est.pcId);
        const conf = res.ok ? _pcNfeConferir(pc, res.nota) : { recusa: PCNFE_MSG_NAO_NFE, avisos: [] };
        if (conf.recusa) { est.recusa = conf.recusa; _pcNfeMsg('pcnfe-msg-xml', conf.recusa); }
        else {
            est.nota = res.nota; est.xmlTexto = lido.texto; est.xmlB64 = lido.b64; est.xmlEnc = lido.encoding; est.xmlNome = file.name || '';
            const n = res.nota;
            const lidoEl = document.getElementById('pcnfe-lido');
            lidoEl.innerHTML = `<strong>NF-e nº ${_pcNfeEsc(n.numero)}${n.serie ? ' / série ' + _pcNfeEsc(n.serie) : ''}</strong> · ${_pcNfeEsc(_pcNfeDataBr(n.data_emissao))} · R$ ${_pcNfeBrl(n.valor)}<br>Emitente: ${_pcNfeEsc(n.emitente_nome)} (${_pcNfeEsc(_pcNfeDoc(n.emitente_doc))})`;
            lidoEl.hidden = false;
            if (conf.avisos.length) { av.innerHTML = conf.avisos.map(a => `<div class="nf-aviso">${_pcNfeEsc(a)}</div>`).join(''); av.hidden = false; }
        }
    }
    _pcNfeAtualizarBotao();
}
async function _pcNfeAoEscolherPdf(input) {
    const est = _pcNfeEst;
    if (!est) return;
    est.pdfBytes = null; est.pdfNome = ''; est.erroPdf = '';
    _pcNfeMsg('pcnfe-msg-pdf', '');
    const file = input.files && input.files[0];
    if (file) {
        let bytes = null;
        try { bytes = await _pcNfeLerBytes(file); } catch (e) { bytes = null; }
        if (_pcNfeEst !== est || !document.getElementById('pcnfe-form')) return;
        if (!_pcNfeEhPdf(bytes)) est.erroPdf = PCNFE_MSG_NAO_PDF;
        else if (bytes.length > PCNFE_PDF_MAX) est.erroPdf = PCNFE_MSG_PDF_GRANDE;
        else { est.pdfBytes = bytes; est.pdfNome = file.name || ''; }
        _pcNfeMsg('pcnfe-msg-pdf', est.erroPdf);
    }
    _pcNfeAtualizarBotao();
}

// Grava a chave (e o numero) da NF-e nas contas a pagar do pedido que ainda nao tem chave.
// Notas so com PDF (sem chave) nao contam. Um pedido com 1 nota: todas as contas sem chave. Com 2+ notas: so a conta (ou parcelas) de mesmo valor da nota; sem par unico, fica sem chave.
function pcLigarNfeContas(pc) {
    const contasPC = (db.contas_pagar || []).filter(c => c.pedido_compra_id == pc.id);
    const pares = FinanceiroCore.ligarNfesAContas(contasPC, pc.nfes || [], (pc.nfes || []).filter(n => n && n.chave).length);
    pares.forEach(({ conta, nfe }) => {
        conta.chave_acesso = nfe.chave;
        if (!conta.numero_documento && nfe.numero) conta.numero_documento = String(nfe.numero);
    });
    return pares.length > 0;
}

async function pcNfeSalvar() {
    const est = _pcNfeEst;
    if (!est || !(est.nota || est.pdfBytes) || est.recusa || est.erroPdf) return;
    if (!_pcNfePode()) { showAlert('Você não tem permissão para realizar esta ação.', '🚫'); return; }
    const pc = _pcNfePC(est.pcId);
    if (!pc) return;
    const n = est.nota || {};
    const conf = est.nota ? _pcNfeConferir(pc, n) : { recusa: null };   // reconfere ao salvar
    if (conf.recusa) { est.recusa = conf.recusa; _pcNfeMsg('pcnfe-msg-xml', conf.recusa); _pcNfeAtualizarBotao(); return; }
    if (est.pdfBytes && !await NfArquivos.disponivel()) { _pcNfeMsg('pcnfe-msg-pdf', PCNFE_MSG_SEM_IDB); return; }
    let id = Date.now();
    const usados = new Set((pc.nfes || []).map(x => Number(x.id)));
    while (usados.has(id)) id++;
    const reg = {
        id, chave: n.chave || '', numero: n.numero || '', serie: n.serie || '', data_emissao: n.data_emissao || '', valor: est.nota ? n.valor : null,
        emitente_doc: n.emitente_doc || '', emitente_nome: n.emitente_nome || '',
        xml_nome: est.nota ? est.xmlNome : '', tem_pdf: !!est.pdfBytes, pdf_nome: est.pdfBytes ? est.pdfNome : '', pdf_tamanho: est.pdfBytes ? est.pdfBytes.length : 0,
        anexada_em: new Date().toISOString(), anexada_por: _pcNfeQuem()
    };
    if (!est.nota) { /* so PDF: sem XML */ } else if (est.xmlB64) { reg.xml_b64 = est.xmlB64; reg.xml_encoding = est.xmlEnc; } else reg.xml = est.xmlTexto;
    const chavePdf = NfArquivos.chavePC(pc.id, id);
    if (est.pdfBytes) {
        try { await NfArquivos.gravar(chavePdf, est.pdfBytes); } catch (e) { _pcNfeMsg('pcnfe-msg-pdf', PCNFE_MSG_SEM_IDB); return; }
    }
    const antesContas = (db.contas_pagar || []).map(c => [c, c.chave_acesso, c.numero_documento]);
    const tinhaNfes = Array.isArray(pc.nfes);
    if (!tinhaNfes) pc.nfes = [];
    pc.nfes.push(reg);
    pcLigarNfeContas(pc);
    if (!_gravarChaves(['sc_pc', 'sc_cp'], { silencioso: true })) {
        pc.nfes = pc.nfes.filter(x => x.id !== id);
        if (!tinhaNfes) delete pc.nfes;
        antesContas.forEach(([c, ch, nd]) => { if (ch === undefined) delete c.chave_acesso; else c.chave_acesso = ch; if (nd === undefined) delete c.numero_documento; else c.numero_documento = nd; });
        if (est.pdfBytes) NfArquivos.apagar(chavePdf).catch(() => {});
        showAlert(MSG_SEM_ESPACO, '⚠️');
        return;
    }
    _pcNfeEst = null;
    toast('NF-e anexada ao pedido de compra.', 'success', 2000);
    _pcNfeRenderLista(pc.id);
    if (typeof renderListaPedidosCompra === 'function') renderListaPedidosCompra();
}

// ---------- ver PDF, baixar XML, remover ----------
async function pcNfeVerPdf(pcId, nfeId) {
    const pc = _pcNfePC(pcId);
    const n = pc && (pc.nfes || []).find(x => String(x.id) === String(nfeId));
    if (!n) return;
    if (!n.tem_pdf) { showAlert('PDF não anexado. Remova a nota e anexe de novo com o PDF, se precisar dele.', '📄'); return; }
    let bytes = null;
    try { bytes = await NfArquivos.ler(NfArquivos.chavePC(pc.id, n.id)); } catch (e) { bytes = null; }
    if (!bytes || !bytes.byteLength) { showAlert('O PDF desta nota não está guardado neste navegador. Remova a nota e anexe de novo.', '📄'); return; }
    if (!_pcNfeEhPdf(bytes)) { showAlert(PCNFE_MSG_NAO_PDF, '⚠️'); return; }
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const w = window.open(url, '_blank');
    if (!w) toast('O navegador bloqueou a nova aba. Libere os pop-ups deste site e tente de novo.', 'warning', 6000);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function _pcNfeNomeXml(n) {
    let nome = String(n.xml_nome || '').split(/[\\/]/).pop().replace(/[:*?"<>|]/g, '_').trim();
    if (!nome) nome = 'nfe-' + String(n.numero || n.id);
    return /\.xml$/i.test(nome) ? nome : nome.replace(/\.[^.]*$/, '') + '.xml';
}
function pcNfeBaixarXml(pcId, nfeId) {
    const pc = _pcNfePC(pcId);
    const n = pc && (pc.nfes || []).find(x => String(x.id) === String(nfeId));
    if (!n || !(n.xml || n.xml_b64)) { toast('Esta nota não tem XML guardado.', 'warning'); return; }
    const url = URL.createObjectURL(new Blob([_pcNfeXmlBytes(n)], { type: 'application/xml' }));
    const a = document.createElement('a');
    a.href = url; a.download = _pcNfeNomeXml(n);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function pcNfeRemover(pcId, nfeId) {
    if (!_pcNfePode()) { showAlert('Você não tem permissão para realizar esta ação.', '🚫'); return; }
    const pc = _pcNfePC(pcId);
    const n = pc && (pc.nfes || []).find(x => String(x.id) === String(nfeId));
    if (!n) return;
    if (!await showConfirm(n.numero ? `Remover a NF-e nº ${n.numero} deste pedido de compra?` : 'Remover esta NF-e (só PDF) deste pedido de compra?', '🗑️', 'Remover', 'Cancelar')) return;
    const antesNfes = pc.nfes.slice();
    const contasMexidas = [];
    (db.contas_pagar || []).forEach(c => {
        if (c.pedido_compra_id == pc.id && n.chave && c.chave_acesso === n.chave) {
            contasMexidas.push([c, c.chave_acesso, c.numero_documento]);
            delete c.chave_acesso;
            if (String(c.numero_documento || '') === String(n.numero)) delete c.numero_documento;
        }
    });
    pc.nfes = pc.nfes.filter(x => String(x.id) !== String(nfeId));
    if (!_gravarChaves(['sc_pc', 'sc_cp'], { silencioso: true })) {
        pc.nfes = antesNfes;
        contasMexidas.forEach(([c, ch, nd]) => { c.chave_acesso = ch; if (nd !== undefined) c.numero_documento = nd; });
        showAlert(MSG_SEM_ESPACO, '⚠️');
        return;
    }
    if (n.tem_pdf) NfArquivos.apagar(NfArquivos.chavePC(pc.id, n.id)).catch(() => {});
    _pcNfeRenderLista(pc.id);
    if (typeof renderListaPedidosCompra === 'function') renderListaPedidosCompra();
}
