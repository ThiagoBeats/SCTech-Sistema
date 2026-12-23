'use strict';
// Nucleo da NFS-e emitida (entrega 4): le o XML autorizado, monta o registro guardado em db.notas_fiscais e gera o DANFSe (NT 008).
// So funcoes puras — sem DOM, sem db, sem rede. Usa FiscalCore.lerNfseNacional (o leitor de XML do sistema) e a biblioteca
// vendorizada qrcode-generator (MIT) so em qrCodeHtml().
// DANFSe: a API de DANFSe do ADN foi desativada (03/08/2026); o documento e GERADO AQUI a partir do XML autorizado.
// Em Testes (tpAmb=2) leva a tarja "NFS-E SEM VALIDADE JURIDICA".
// Global: NfseRetornoCore.
(function (raiz) {

    const FiscalCore = typeof require === 'function' && typeof module !== 'undefined' ? require('./fiscal-core.js') : raiz.FiscalCore;
    const CC = typeof require === 'function' ? require('./cnpj-core.js') : raiz.CnpjCore;
    const URL_CONSULTA = 'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=';
    const TARJA_TESTES = 'NFS-E SEM VALIDADE JURÍDICA';
    const ORIGEM = 'sctech_nfse';   // marca o registro de sc_nf emitido pelo SCTech (as notas anexadas a mao nao tem)

    const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const dig = s => String(s == null ? '' : s).replace(/\D/g, '');
    const urlConsulta = chave => URL_CONSULTA + encodeURIComponent(dig(chave) || String(chave || ''));
    const brl = s => {
        const n = Number(String(s == null ? '' : s).replace(',', '.'));
        if (!isFinite(n) || s === '' || s == null) return '—';
        const c = Math.round(n * 100 + 1e-9), a = Math.abs(c);
        return 'R$ ' + (c < 0 ? '-' : '') + String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + String(a % 100).padStart(2, '0');
    };
    const pct = s => (s === '' || s == null || !isFinite(Number(s)) ? '—' : String(Number(s)).replace('.', ',') + '%');
    function docMasc(d) {
        d = CC.normalizar(d);
        if (/^\d{11}$/.test(d)) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
        if (d.length === 14) return CC.mascara(d);
        return d || '—';
    }
    const cepMasc = c => (dig(c).length === 8 ? dig(c).replace(/(\d{5})(\d{3})/, '$1-$2') : (c || ''));
    // "2026-12-01T10:00:00-03:00" -> "01/12/2026 10:00:00" (sem converter fuso: mostra o que a Receita escreveu)
    function dataHora(s) {
        const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}(?::\d{2})?))?/.exec(String(s || ''));
        return m ? m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' ' + m[4] : '') : '—';
    }
    const dia = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : '—'; };
    const ROT_ISS = { '1': 'Operação tributável', '2': 'Imunidade', '3': 'Exportação de serviço', '4': 'Não incidência' };
    const ROT_RET = { '1': 'Não retido', '2': 'Retido pelo tomador', '3': 'Retido pelo intermediário' };
    const ROT_REGIME = { '1': 'Não optante pelo Simples Nacional', '2': 'MEI', '3': 'ME/EPP (Simples Nacional)' };

    function lerNfse(xml) { return FiscalCore.lerNfseNacional(xml); }

    // Ponto unico do QR Code: SVG inline (funciona na janela do sistema e no PDF/impressao). Sem a biblioteca, devolve '' e o
    // DANFSe continua mostrando a URL de consulta por extenso.
    function qrCodeHtml(url) {
        let lib = null;
        try { lib = typeof qrcode === 'function' ? qrcode : (typeof require === 'function' ? require('./vendor/qrcode-generator.js') : null); } catch (e) { lib = null; }
        if (!lib) return '';
        try {
            const q = lib(0, 'M');
            q.addData(String(url));
            q.make();
            const svg = q.createSvgTag({ cellSize: 3, margin: 2, scalable: true, alt: 'QR Code da consulta pública da NFS-e' });
            return '<div class="danfse-qr" style="width:120px;height:120px">' + svg.replace('<svg ', '<svg style="width:100%;height:100%;display:block" ') + '</div>';
        } catch (e) { return ''; }
    }

    const logoSeguro = src => (/^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(src || '') || src === 'images/logo.png') ? src : '';

    // empresa: getEmpresa() (razao_social, nome_fantasia, cnpj, logo_base64, ...). Usada so quando o XML nao traz o dado do prestador.
    function danfseHtml(xmlNfse, empresa, opts) {
        const d = lerNfse(xmlNfse);
        if (!d) return '';
        empresa = empresa || {};
        opts = opts || {};
        const testes = (d.ambiente || opts.ambiente || '') !== 'producao';   // sem ambiente conhecido: tarja (nunca finge validade)
        const nome = d.emit.nome || empresa.razao_social || empresa.nome_fantasia || '';
        const cnpj = d.emit.doc || CC.normalizar(empresa.cnpj);
        const eEmit = d.emit.end;
        const endTxt = e => [[e.rua, e.numero].filter(Boolean).join(', '), e.complemento, e.bairro, e.cidade_cod ? 'Município IBGE ' + e.cidade_cod : '', e.uf, e.cep ? 'CEP ' + cepMasc(e.cep) : ''].filter(Boolean).join(' · ');
        const url = urlConsulta(d.chave);
        const logo = logoSeguro(opts.logo !== undefined ? opts.logo : (empresa.logo_base64 || ''));
        const L = (k, v) => '<div class="danfse-l" style="margin:2px 0"><span style="color:#555">' + esc(k) + ':</span> <strong>' + (v === '' || v == null ? '—' : esc(v)) + '</strong></div>';
        const H = t => '<h4 style="margin:12px 0 4px;padding:3px 6px;background:#eee;font-size:12px;text-transform:uppercase;letter-spacing:.5px">' + esc(t) + '</h4>';
        const vServ = d.valores.v_serv;
        const ib = d.ibscbs || {};   // so mostra o que esta no XML; nada e calculado aqui
        const aliqTxt = d.valores.aliq !== '' ? pct(d.valores.aliq) : 'não informada na nota';
        const tarja = testes ? '<div class="danfse-tarja" style="margin:0 0 10px;padding:8px;border:3px solid #c62828;color:#c62828;text-align:center;font-weight:900;font-size:20px;letter-spacing:1px">' + esc(TARJA_TESTES) + '</div>' : '';
        const totTrib = d.trib.p_tot_trib_sn !== '' ? 'Simples Nacional: ' + pct(d.trib.p_tot_trib_sn)
            : [['Federal', d.trib.p_tot_trib_fed], ['Estadual', d.trib.p_tot_trib_est], ['Municipal', d.trib.p_tot_trib_mun]].filter(x => x[1] !== '').map(x => x[0] + ' ' + pct(x[1])).join(' · ');
        const sit = opts.situacao && (opts.situacao.tipo === 'cancelada' || opts.situacao.tipo === 'substituida') ? opts.situacao : null;
        const situacao = sit ? '<div class="danfse-situacao" style="margin:0 0 10px;padding:8px;border:3px solid #c62828;color:#c62828;text-align:center;font-weight:900;font-size:20px;letter-spacing:1px">'
            + (sit.tipo === 'cancelada' ? 'NFS-e CANCELADA' : 'NFS-e SUBSTITUÍDA')
            + (sit.tipo === 'cancelada' ? (sit.dh ? '<div style="font-size:12px;font-weight:700;letter-spacing:0">Cancelada em ' + esc(dataHora(sit.dh)) + '</div>' : '')
                : (sit.numero_nova ? '<div style="font-size:12px;font-weight:700;letter-spacing:0">Substituída pela NFS-e nº ' + esc(sit.numero_nova) + '</div>' : ''))
            + '</div>' : '';
        return '<div class="danfse" style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#111;padding:16px;max-width:780px;margin:0 auto;background:#fff">'
            + tarja + situacao
            + '<table style="width:100%;border-collapse:collapse"><tr>'
            + '<td style="width:30%;vertical-align:middle">' + (logo ? '<img src="' + esc(logo) + '" alt="" style="max-height:60px;max-width:180px;object-fit:contain">' : '') + '</td>'
            + '<td style="text-align:center;vertical-align:middle"><div style="font-size:16px;font-weight:900">DANFSe v1.0</div><div style="font-size:12px">Documento Auxiliar da NFS-e</div></td>'
            + '<td style="width:30%;text-align:right;vertical-align:middle;font-size:11px">' + esc(nome) + '</td></tr></table>'
            + H('Identificação da NFS-e')
            + L('Número da NFS-e', d.numero) + L('Chave de acesso', d.chave)
            + L('Competência', dia(d.competencia)) + L('Emissão da NFS-e', dataHora(d.dh_proc)) + L('Emissão da DPS', dataHora(d.dh_emi))
            + L('DPS (série / número)', [d.serie, d.n_dps].filter(Boolean).join(' / '))
            + (d.subst && d.subst.chave ? L('Substitui a NFS-e', d.subst.chave) : '')
            + L('Ambiente', testes ? 'Testes (Produção Restrita)' : 'Produção')
            + H('Prestador do serviço')
            + L('Nome / Razão social', nome) + L('CNPJ', docMasc(cnpj)) + L('Inscrição municipal', d.emit.im || '')
            + L('Endereço', endTxt(eEmit)) + L('Telefone / E-mail', [d.emit.fone, d.emit.email].filter(Boolean).join(' · '))
            + L('Regime', ROT_REGIME[d.regime_sn] || '')
            + H('Tomador do serviço')
            + L('Nome / Razão social', d.toma.nome) + L('CPF/CNPJ', docMasc(d.toma.doc)) + L('Endereço', endTxt(d.toma.end))
            + L('Telefone / E-mail', [d.toma.fone, d.toma.email].filter(Boolean).join(' · '))
            + H('Serviço prestado')
            + L('Código de tributação nacional', [d.servico.c_trib_nac, d.trib_nac_texto].filter(Boolean).join(' — '))
            + (d.servico.c_trib_mun ? L('Código de tributação municipal', d.servico.c_trib_mun) : '')
            + L('Local da prestação', d.local_prestacao || d.local_incidencia || '')
            + '<div style="margin:6px 0 2px;color:#555">Discriminação do serviço:</div>'
            + '<div class="danfse-desc" style="white-space:pre-wrap;border:1px solid #ccc;padding:6px;min-height:40px">' + esc(d.servico.descricao) + (d.servico.info_compl ? '\n' + esc(d.servico.info_compl) : '') + '</div>'
            + H('Valores e tributação')
            + L('Valor do serviço', brl(vServ)) + L('ISSQN', ROT_ISS[d.trib.trib_issqn] || '') + L('Retenção do ISSQN', ROT_RET[d.trib.tp_ret] || '')
            + L('Base de cálculo', d.valores.v_bc !== '' ? brl(d.valores.v_bc) : '') + L('Alíquota aplicada', aliqTxt)
            + L('Valor do ISSQN', d.valores.v_iss !== '' ? brl(d.valores.v_iss) : '') + L('Total de retenções', d.valores.v_total_ret !== '' ? brl(d.valores.v_total_ret) : '')
            + L('Valor líquido da NFS-e', brl(d.valores.v_liq !== '' ? d.valores.v_liq : vServ))
            + L('Tributos aproximados (lei 12.741)', totTrib)
            + (Object.keys(ib).some(k => ib[k] !== '') ? H('IBS / CBS')
                + L('CST do IBS/CBS', ib.cst) + L('Classificação tributária (cClassTrib)', ib.c_class_trib) + L('Indicador da operação (cIndOp)', ib.c_ind_op)
                + L('Valor do IBS', ib.v_ibs !== '' ? brl(ib.v_ibs) : '') + L('Valor da CBS', ib.v_cbs !== '' ? brl(ib.v_cbs) : '')
                + L('Valor total da NFS-e', ib.v_tot_nf !== '' ? brl(ib.v_tot_nf) : '') : '')
            + H('Consulte a autenticidade')
            + '<table style="width:100%;border-collapse:collapse"><tr><td style="vertical-align:top">'
            + '<div style="margin:2px 0">Consulte a autenticidade desta nota pela chave de acesso em:</div>'
            + '<div class="danfse-url" style="word-break:break-all;font-weight:700;margin:4px 0">' + esc(url) + '</div></td>'
            + '<td style="width:130px;text-align:right;vertical-align:top">' + qrCodeHtml(url) + '</td></tr></table>'
            + '</div>';
    }

    // Registro de db.notas_fiscais para uma tentativa autorizada. Tudo vem do XML autorizado (nao do que foi enviado); sem XML cai nos
    // dados da tentativa. -> objeto SEM id (quem grava define). `agora`: ms.
    function registroDaTentativa(ped, t, agora) {
        agora = Number.isFinite(agora) ? agora : Date.now();
        const xml = t.xml_nfse || '';
        const r = xml ? FiscalCore.lerXmlNota(xml) : { ok: false };
        const n = r.ok ? r.nota : {};
        const iso = new Date(agora).toISOString();
        const valor = n.valor_servico || n.valor || Number(t.v_serv) || 0;
        const cn = t.cancelamento || {};
        const inativa = cn.status === 'cancelada' || cn.status === 'substituida';
        const extra = inativa ? { cancelada_em: cn.dh || '', cancelamento_justificativa: cn.xMotivo || '', cancelamento_motivo: cn.cMotivo || '', substituida_por: cn.substituida_por || '' } : {};
        return Object.assign({
            tipo: 'nfse', origem: ORIGEM, pedido_id: ped.id, cliente_id: ped.clienteId != null ? ped.clienteId : null,
            ambiente: t.ambiente, id_dps: t.id, serie: String(t.serie), numero_dps: t.numero,
            status: inativa ? 'cancelada' : 'autorizada', numero: String(n.numero || t.numero_nfse || ''), chave: String(n.chave || t.chave || ''), codigo_verificacao: null,
            data_emissao: n.data_emissao || iso.slice(0, 10), valor,
            emitente_doc: n.emitente_doc || '', emitente_nome: n.emitente_nome || '', tomador_doc: n.tomador_doc || t.tomador_doc || '', tomador_nome: n.tomador_nome || '',
            xml, xml_nome: 'nfse-' + String(n.numero || t.numero_nfse || t.numero) + '.xml', erros: [],
            tentativas: (t.historico || []).map(h => ({ em: h.em, resultado: h.status, erros: [] })),
            criado_em: iso
        }, extra);
    }
    const ehNfseDoSistema = n => !!n && n.origem === ORIGEM;

    const api = { lerNfse, danfseHtml, qrCodeHtml, urlConsulta, registroDaTentativa, ehNfseDoSistema, URL_CONSULTA, TARJA_TESTES, ORIGEM, brl, dataHora };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfseRetornoCore = api;
})(typeof window !== 'undefined' ? window : null);
