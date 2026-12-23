// DANFE da NF-e autorizada (parte 4, etapa 2): "Ver DANFE" na janela Notas fiscais do pedido e em Financeiro > Notas fiscais.
// O XML (nfeProc) e montado aqui com os nucleos do sistema; nada sai para a rede (SEFAZ nao e chamada).
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const RAIZ = process.env.TESTDIR ? path.join(process.env.TESTDIR, '../..') : path.join(__dirname, '../..');
const X = require(path.join(RAIZ, 'js/nfe-xml-core.js'));
const N = require(path.join(RAIZ, 'js/nota-pedido-core.js'));
const P = require(path.join(RAIZ, 'js/produtos-fiscais-core.js'));
const { completarItem } = require(path.join(RAIZ, 'tests/tabelas-fiscais-teste.js'));
require(path.join(RAIZ, 'tests/tabelas-fiscais-teste.js')).registrarTabelasDeTeste();   // tabelas fiscais no Node (PF.conferir valida os codigos)

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const MSG_SEM_XML = 'Esta nota não tem XML autorizado guardado.';

// ---------- nfeProc de teste ----------
const item = (() => {
    const it = P.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', cativ_sn: '01' });
    return P.conferir(completarItem(it), 'teste', new Date('2026-12-17T10:00:00Z'), { itens: [it] }, 'simples');
})();
const EMP = { cnpj: '11222333000181', razao_social: 'Cortinas LTDA', nome_fantasia: 'Cortinas', cep: '01001000', logradouro: 'Rua A', numero: '10', bairro: 'Centro',
    cidade: 'Sao Paulo', uf: 'SP', municipio_ibge: '3550308', inscricao_estadual: '123456789012', regime: 'simples',
    nfe: { natureza_operacao: 'Venda de mercadoria', emite: true, trib: { ind_pres: '1', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0' } }, produtos_fiscais: { itens: [item] } };
const DEST = { nome: 'Maria da Silva', doc: '529.982.247-25', ie: '', cep: '01001-000', rua: 'Rua B', numero: '5', complemento: '', bairro: 'Centro', cidade: 'Sao Paulo', uf: 'SP', ibge: '3550308' };
const amb = (nome, v) => ({ amb: nome, largura: 2, altura: 2.5, tecidos: [{ total_material: v }] });
const PED = { id: 26601, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3000, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] };
const CLIENTES = [{ id: 1, nome: 'Maria da Silva', cpf: '529.982.247-25' }];

function nfeProc(numero) {
    const montagem = N.montar({ pedido: PED, empresa: EMP, destinatario: DEST });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: PED.id, empresa: EMP, numero, serie: 1, cnf: '40123456', dhEmi: new Date('2026-12-17T13:00:00Z'),
        ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    if (!r.ok) throw new Error(JSON.stringify(r.erros));
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    return { chave: r.chave, xml: '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + prot + '</nfeProc>' };
}
const nota = (id, numero, chave, xml, extra) => Object.assign({ id, pedido_id: 26601, tipo: 'nfe', origem: 'sctech_nfe', ambiente: 'homologacao', numero: String(numero), serie: '1', chave,
    protocolo: '135260000000001', status: 'autorizada', data_emissao: '2026-12-10', valor: 3000, cliente_id: 1, emitida_em: '2026-12-10T10:00:00-03:00', xml, xml_nome: 'NFe' + chave + '-procNFe.xml',
    erros: [], eventos: [], criado_em: '2026-12-10T10:00:00.000Z', criado_por: 1 }, extra || {});
const COM_XML = nfeProc(12);
const SEM_XML_CHAVE = '35261211222333000181550010000000131401234569';

async function abrir(page, pagina, notas) {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_ped: [PED], sc_cli: CLIENTES, sc_empresa: Object.assign({}, EMP, { logo_base64: '' }), sc_nf: notas });
    await page.goto(BASE + pagina);
}
async function janelaNotas(page) {
    await page.locator('button[aria-label="Ações do pedido #26601"]').click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
}
async function conferirDocumento(page) {
    const doc = page.locator('#doc-modal-overlay.active');
    await expect(doc).toBeVisible();
    await expect(page.locator('#doc-modal-topbar-title')).toHaveText('DANFE — NF-e nº 12');
    const papel = page.locator('#doc-modal-paper');
    await expect(papel).toContainText(COM_XML.chave.replace(/(\d{4})(?=\d)/g, '$1 '));
    await expect(papel.locator('.danfe-tarja')).toContainText('SEM VALOR FISCAL — AMBIENTE DE HOMOLOGAÇÃO');
    await expect(papel).toContainText('135260000000001');
    await expect(page.locator('#doc-modal-topbar-actions')).toContainText('Imprimir / PDF');
    await expect(page.locator('#btn-enviar-doc')).toHaveText('📤 Enviar');
    return doc;
}

test('pedido: janela Notas fiscais mostra Ver DANFE na NF-e autorizada e abre o DANFE acima da janela', async ({ page }) => {
    await abrir(page, '/pedidos.html', [nota(1, 12, COM_XML.chave, COM_XML.xml)]);
    await janelaNotas(page);
    const linha = page.locator('#nfse-hist .nfe-linha[data-status="autorizada"]');
    await expect(linha.locator('.nfe-danfe')).toHaveText('Ver DANFE');
    await linha.locator('.nfe-danfe').click();
    const docSimples = await conferirDocumento(page);
    for (const rot of ['Valor do IBS', 'Valor da CBS', 'Valor do IS']) await expect(docSimples).not.toContainText(rot);   // Simples sem IBS/CBS nem IS no XML (3c4)
    // o documento abre por cima da janela das notas e o botao Fechar dele e clicavel
    await page.locator('#doc-modal-topbar-actions .doc-modal-btn-close').click();
    await expect(page.locator('#doc-modal-overlay.active')).toHaveCount(0);
    await expect(page.locator('#nfse-hist')).toBeVisible();
});

test('pedido: nota autorizada sem o nfeProc guardado mostra o aviso e nao abre documento', async ({ page }) => {
    await abrir(page, '/pedidos.html', [nota(2, 13, SEM_XML_CHAVE, '')]);
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-danfe').click();
    await expect(page.locator('.sc-toast', { hasText: MSG_SEM_XML })).toBeVisible();
    await expect(page.locator('#doc-modal-overlay.active')).toHaveCount(0);
});

test('Financeiro > Notas fiscais: Ver DANFE na NF-e abre o documento sem abrir as notas do pedido', async ({ page }) => {
    await abrir(page, '/financeiro.html', [nota(1, 12, COM_XML.chave, COM_XML.xml), nota(3, 7, null, '<x/>', { tipo: 'nfse', origem: 'manual', serie: '', chave: null })]);
    await page.locator('.fin-tab-btn[data-tab="lancamentos"]').click();
    await page.locator('.fin-lado-btn[data-lado="receber"]').click();
    await page.locator('#lanc-notas').click();
    await expect(page.locator('#nf-lista-janela')).toBeVisible();
    const nfe = page.locator('#nfl-tbody tr.nf-lista-linha', { hasText: 'NF-e' });
    await expect(nfe).toHaveCount(1);
    await expect(page.locator('#nfl-tbody .nf-ver-danfe')).toHaveCount(1);   // NFS-e nao tem
    await nfe.locator('.nf-ver-danfe').click();
    await conferirDocumento(page);
    await expect(page.locator('#nf-janela')).toHaveCount(0);
    // ao fechar o documento a lista continua la
    await page.locator('#doc-modal-topbar-actions .doc-modal-btn-close').click();
    await expect(page.locator('#nf-lista-janela')).toBeVisible();
});

test('Financeiro > Notas fiscais: NF-e sem XML autorizado mostra o aviso; janela das notas do pedido tambem tem Ver DANFE', async ({ page }) => {
    await abrir(page, '/financeiro.html', [nota(1, 12, COM_XML.chave, COM_XML.xml), nota(2, 13, SEM_XML_CHAVE, '<x/>', { data_emissao: '2026-12-11' })]);
    await page.locator('.fin-tab-btn[data-tab="lancamentos"]').click();
    await page.locator('.fin-lado-btn[data-lado="receber"]').click();
    await page.locator('#lanc-notas').click();
    await page.locator('#nfl-tbody tr.nf-lista-linha', { hasText: '13' }).locator('.nf-ver-danfe').click();
    await expect(page.locator('.sc-toast', { hasText: MSG_SEM_XML })).toBeVisible();
    await expect(page.locator('#doc-modal-overlay.active')).toHaveCount(0);
    // clicar na linha abre as notas do pedido; la o DANFE abre por cima da janela
    await page.locator('#nfl-tbody tr.nf-lista-linha', { hasText: '12' }).locator('td').first().click();
    await expect(page.locator('#nf-janela')).toBeVisible();
    await page.locator('#nf-janela .nf-linha', { hasText: 'Nº 12' }).locator('.nf-ver-danfe').click();
    await conferirDocumento(page);
    await page.locator('#doc-modal-topbar-actions .doc-modal-btn-close').click();
    await expect(page.locator('#nf-janela')).toBeVisible();
});

// ---------- parte 3b: exportacao ----------
test('danfe: exportação imprime documento, país e exporta', async ({ page }) => {
    const NO = require(path.join(RAIZ, 'js/nota-operacao-core.js'));
    const PAISES = require(path.join(RAIZ, 'js/tabelas-fiscais/paises.js'));
    const CFOP = require(path.join(RAIZ, 'js/tabelas-fiscais/cfop.js'));
    const pais = PAISES.itens.find(i => !i.fim && i.codigo !== '1058');
    const cfop7 = CFOP.itens.find(i => !i.fim && String(i.codigo)[0] === '7').codigo;
    const itemX = (() => {
        const it = P.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina', unidade: 'UN', ncm: '63039200', origem: '0',
            cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', cativ_sn: '01', icms_exterior: { cod: '102' } });
        return P.conferir(completarItem(it), 'teste', new Date('2026-12-17T10:00:00Z'), { itens: [it] }, 'simples');
    })();
    const empX = Object.assign({}, EMP, { produtos_fiscais: { itens: [itemX] } });
    const dest = { nome: 'Foreign Buyer Ltd', doc: '', ie: '', cep: '', rua: 'Main St', numero: '5', complemento: '', bairro: 'Downtown', cidade: 'Lisboa', uf: 'EX', ibge: '9999999' };
    const operacao = NO.normalizar(Object.assign(NO.padrao(empX), { natOp: 'Venda ao exterior', indPres: '1', indFinal: '1', indIEDest: '9',
        exterior: { cPais: pais.codigo, idEstrangeiro: 'AB12345' }, exporta: { UFSaidaPais: 'SP', xLocExporta: 'Santos', xLocDespacho: '' } }));
    const chave0 = N.montar({ pedido: PED, empresa: empX, destinatario: dest, operacao }).linhas[0].chave;
    const montagem = N.montar({ pedido: PED, empresa: empX, destinatario: dest, operacao, cfops: { [chave0]: cfop7 } });
    const r = X.montar({ montagem, operacao, destinatario: dest, pedidoId: PED.id, empresa: empX, numero: 14, serie: 1, cnf: '40123456', dhEmi: new Date('2026-12-17T13:00:00Z'),
        ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    if (!r.ok) throw new Error(JSON.stringify(r.erros) + JSON.stringify(montagem.bloqueios));
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    const xml = '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + prot + '</nfeProc>';
    await abrir(page, '/pedidos.html', [nota(1, 14, r.chave, xml)]);
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-danfe').click();
    const papel = page.locator('#doc-modal-paper');
    await expect(papel).toBeVisible();
    await expect(papel).toContainText('AB12345');
    await expect(papel).toContainText('— ' + pais.descricao);
    await expect(papel).toContainText('Exportação: UF de saída do País SP; local de exportação: Santos.');
});

// ---------- parte 3c4: IBS, CBS e IS nos totais ----------
test('DANFE mostra IBS, CBS e IS quando o XML os traz', async ({ page }) => {
    const { chavesDeLinha } = require(path.join(RAIZ, 'tests/nfe-xsd-ajuda.js'));
    const itemN = (() => {
        const it = P.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina', unidade: 'UN', ncm: '63039200', origem: '0',
            cfop_interno: '5102', cfop_externo: '6102', icms_cod: '00', icms_aliq: '18', mod_bc: '3', pis_cst: '01', pis_aliq: '0,65', cofins_cst: '01', cofins_aliq: '3',
            ibscbs_cst: '000', cclasstrib: '000001', cst_is: '123', cclasstrib_is: '654321' });
        return P.conferir(completarItem(it), 'teste', new Date('2026-12-17T10:00:00Z'), { itens: [it] }, 'normal');
    })();
    const empN = Object.assign({}, EMP, { regime: 'normal', produtos_fiscais: { itens: [itemN] } });
    const isItem = {};
    chavesDeLinha(empN).forEach(k => { isItem[k] = { vBCIS: '100', pIS: '7,5', vIS: '7,50' }; });
    const montagem = N.montar({ pedido: PED, empresa: empN, destinatario: DEST, isItem });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: PED.id, empresa: empN, numero: 15, serie: 1, cnf: '40123456', dhEmi: new Date('2026-12-17T13:00:00Z'),
        ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    if (!r.ok) throw new Error(JSON.stringify(r.erros) + JSON.stringify(montagem.bloqueios));
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    const xml = '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + prot + '</nfeProc>';
    await abrir(page, '/pedidos.html', [nota(1, 15, r.chave, xml)]);
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-danfe').click();
    const papel = page.locator('#doc-modal-paper');
    await expect(papel).toBeVisible();
    await expect(papel).toContainText('Valor do IS');
    await expect(papel).toContainText('Valor do IBS');
    await expect(papel).toContainText('Valor da CBS');
    await expect(papel).toContainText('7,50');
});

test('DANFE mostra Fatura/Duplicatas só quando o XML tem cobr', async ({ page }) => {
    const reais = c => Math.floor(c / 100) + ',' + String(c % 100).padStart(2, '0');
    const vNF = Math.round(Number(/<vNF>([\d.]+)<\/vNF>/.exec(COM_XML.xml)[1]) * 100), a = Math.floor(vNF / 2);
    const montagem = N.montar({ pedido: PED, empresa: EMP, destinatario: DEST });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: PED.id, empresa: EMP, numero: 12, serie: 1, cnf: '40123456', dhEmi: new Date('2026-12-17T13:00:00Z'),
        ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0',
        cobranca: { fat: { nFat: '123', vOrig: reais(vNF), vLiq: reais(vNF) }, dup: [{ nDup: '001', dVenc: '2027-01-20', vDup: reais(a) }, { nDup: '002', dVenc: '2027-02-20', vDup: reais(vNF - a) }] } });
    if (!r.ok) throw new Error(JSON.stringify(r.erros));
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    const comCobr = '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + prot + '</nfeProc>';
    expect(comCobr).toContain('<cobr>');
    expect(COM_XML.xml).not.toContain('<cobr>');

    await abrir(page, '/pedidos.html', [nota(1, 12, r.chave, comCobr)]);
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-danfe').click();
    const papel = page.locator('#doc-modal-paper');
    await expect(papel).toBeVisible();
    await expect(papel).toContainText('Fatura / Duplicatas');
    await expect(papel).toContainText('001');
    await expect(papel).toContainText('20/01/2027');

    await abrir(page, '/pedidos.html', [nota(1, 12, COM_XML.chave, COM_XML.xml)]);
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-danfe').click();
    await expect(papel).toBeVisible();
    await expect(papel).toContainText('Dados adicionais');
    await expect(papel).not.toContainText('Fatura / Duplicatas');
});

test('DANFE: a reserva do bloco Fatura/Duplicatas evita estouro de folha (medido no Chromium)', async ({ page }) => {
    const DC = require(path.join(RAIZ, 'js/danfe-core.js'));
    const reais = c => Math.floor(c / 100) + ',' + String(c % 100).padStart(2, '0');
    const vNF = Math.round(Number(/<vNF>([\d.]+)<\/vNF>/.exec(COM_XML.xml)[1]) * 100);
    const montagem = N.montar({ pedido: PED, empresa: EMP, destinatario: DEST });
    const molde = nDup => {
        const b = Math.floor(vNF / nDup);
        const dup = Array.from({ length: nDup }, (_, k) => ({ nDup: String(k + 1).padStart(3, '0'), dVenc: new Date(Date.UTC(2027, 0, 1 + k)).toISOString().slice(0, 10), vDup: reais(k === nDup - 1 ? vNF - b * (nDup - 1) : b) }));
        const r = X.montar({ montagem, destinatario: DEST, pedidoId: PED.id, empresa: EMP, numero: 12, serie: 1, cnf: '40123456', dhEmi: new Date('2026-12-17T13:00:00Z'),
            ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0', cobranca: { fat: { nFat: '123', vOrig: reais(vNF), vLiq: reais(vNF) }, dup } });
        if (!r.ok) throw new Error(JSON.stringify(r.erros));
        const det = /<det nItem="1">[\s\S]*?<\/det>/.exec(r.xml)[0];
        const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
            + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
        return n => '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">'
            + r.xml.replace(/<det nItem=[\s\S]*<\/det>/, Array.from({ length: n }, (_, i) => det.replace(/<cProd>[^<]*<\/cProd>/, '<cProd>L' + i + '</cProd>')).join('')) + prot + '</nfeProc>';
    };
    const A4_PX = 285 / 25.4 * 96;   // miolo da folha A4 (297 mm menos 2 x 6 mm de margem)
    const medidas = [];
    for (const nDup of [1, 4, 20, 60, 120]) {
        const xmlDe = molde(nDup);
        const folhas = n => DC.folhasDoDanfe(DC.lerNfeProc(xmlDe(n))).length;
        // notas "no limite": a ultima folha com itens cheia ao maximo que a reserva permite (com 1 item a mais, o bloco iria para uma folha nova)
        for (let n = 20; n <= 125; n++) if (folhas(n + 1) > folhas(n)) {
            await page.setContent('<!DOCTYPE html><html><body style="margin:0">' + DC.danfeHtml(xmlDe(n)) + '</body></html>');
            const m = await page.evaluate(() => Array.from(document.querySelectorAll('.danfe-folha')).map(f => f.getBoundingClientRect().height));
            expect(m.length).toBe(folhas(n));
            medidas.push({ nDup, n, folhas: m.length, ultimaMm: Math.round(m[m.length - 1] / 96 * 25.4 * 10) / 10, margemMm: Math.round((A4_PX - m[m.length - 1]) / 96 * 25.4 * 10) / 10, maiorMm: Math.round(Math.max(...m) / 96 * 25.4 * 10) / 10 });
        }
    }
    expect(medidas.length).toBeGreaterThan(8);
    for (const p of medidas) { expect(p.margemMm, JSON.stringify(p)).toBeGreaterThanOrEqual(0); expect(p.maiorMm, JSON.stringify(p)).toBeLessThanOrEqual(285.1); }
});

test('DANFE com chave com letras mostra a chave em grupos e as barras', async ({ page }) => {
    const empAlfa = Object.assign({}, EMP, { cnpj: '12ABC34501DE35' });
    const montagem = N.montar({ pedido: PED, empresa: empAlfa, destinatario: DEST });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: PED.id, empresa: empAlfa, numero: 14, serie: 1, cnf: '40123456', dhEmi: new Date('2026-12-17T13:00:00Z'),
        ambiente: 'homologacao', pagamento: { tPag: '01' }, frete: { modFrete: '9' }, versao: '1.0.0' });
    if (!r.ok) throw new Error(JSON.stringify(r.erros));
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    const xmlAlfa = '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + r.xml + prot + '</nfeProc>';
    await abrir(page, '/pedidos.html', [nota(1, 12, COM_XML.chave, COM_XML.xml), nota(4, 14, r.chave, xmlAlfa)]);
    await janelaNotas(page);
    const grupos = c => c.replace(/([0-9A-Z]{4})(?=[0-9A-Z])/g, '$1 ');
    expect(r.chave).toMatch(/^\d{6}12ABC34501DE35\d{24}$/);
    await page.locator('#nfse-hist .nfe-linha[data-nfe="' + r.chave + '"] .nfe-danfe').click();
    const papel = page.locator('#doc-modal-paper');
    await expect(page.locator('#doc-modal-topbar-title')).toHaveText('DANFE — NF-e nº 14');
    await expect(papel).toContainText(grupos(r.chave));
    await expect(papel).toContainText('12.ABC.345/01DE-35');
    const barras = papel.locator('svg').first();
    await expect(barras).toBeVisible();
    const modAlfa = Number(/viewBox="0 0 (\d+)/.exec(await papel.innerHTML())[1]);
    await page.locator('#doc-modal-topbar-actions .doc-modal-btn-close').click();
    await page.locator('#nfse-hist .nfe-linha[data-nfe="' + COM_XML.chave + '"] .nfe-danfe').click();
    await expect(page.locator('#doc-modal-topbar-title')).toHaveText('DANFE — NF-e nº 12');
    await expect(page.locator('#doc-modal-paper')).toContainText(COM_XML.chave.replace(/(\d{4})(?=\d)/g, '$1 '));
    const modNum = Number(/viewBox="0 0 (\d+)/.exec(await page.locator('#doc-modal-paper').innerHTML())[1]);
    expect(modAlfa).toBeGreaterThan(modNum);
});

// ---------- parte 4b: transporte ----------
function nfeProcTransp(numero, frete, qtItens) {
    const montagem = N.montar({ pedido: PED, empresa: EMP, destinatario: DEST });
    const r = X.montar({ montagem, destinatario: DEST, pedidoId: PED.id, empresa: EMP, numero, serie: 1, cnf: '40123456', dhEmi: new Date('2026-12-17T13:00:00Z'),
        ambiente: 'homologacao', pagamento: { tPag: '01' }, frete, versao: '1.0.0' });
    if (!r.ok) throw new Error(JSON.stringify(r.erros));
    let corpo = r.xml;
    if (qtItens) {
        const det = /<det nItem="1">[\s\S]*?<\/det>/.exec(r.xml)[0];
        corpo = r.xml.replace(/<det nItem=[\s\S]*<\/det>/, Array.from({ length: qtItens }, (_, i) => det.replace(/<cProd>[^<]*<\/cProd>/, '<cProd>L' + i + '</cProd>')).join(''));
    }
    const prot = '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>X</verAplic><chNFe>' + r.chave + '</chNFe><dhRecbto>2026-12-17T10:00:05-03:00</dhRecbto>'
        + '<nProt>135260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat><xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe>';
    return { chave: r.chave, xml: '<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">' + corpo + prot + '</nfeProc>' };
}
const FRETE_TRANSP = {
    modFrete: '1', transporta: { doc: '12ABC34501DE35', xNome: 'Transportes Rapido', IE: '123456789', xEnder: 'Rua T, 9', xMun: 'Campinas', UF: 'SP' },
    veiculo: { placa: 'ABC1D23', UF: 'SP', RNTC: '12345678' },
    volumes: [{ qVol: '2', esp: 'CAIXA', pesoL: '10,500', pesoB: '12,000' }, { qVol: '3', esp: 'CAIXA', pesoL: '4,250', pesoB: '5,000' }]
};

test('DANFE mostra transportadora, placa e volumes somados', async ({ page }) => {
    const t = nfeProcTransp(15, FRETE_TRANSP);
    expect(t.xml).toContain('<veicTransp>');
    await abrir(page, '/pedidos.html', [nota(5, 15, t.chave, t.xml)]);
    await janelaNotas(page);
    await page.locator('#nfse-hist .nfe-danfe').click();
    const papel = page.locator('#doc-modal-paper');
    await expect(papel).toBeVisible();
    await expect(papel).toContainText('12.ABC.345/01DE-35');
    await expect(papel).toContainText('Transportes Rapido');
    await expect(papel).toContainText('ABC1D23');
    await expect(papel).toContainText('12345678');
    await expect(papel).toContainText('5 CAIXA');
    await expect(papel).toContainText('Bruto 17,000 kg');
    await expect(papel).toContainText('Líq. 14,750 kg');
});

test('DANFE: a reserva da linha da placa evita estouro de folha (medido no Chromium)', async ({ page }) => {
    const DC = require(path.join(RAIZ, 'js/danfe-core.js'));
    const A4_PX = 285 / 25.4 * 96;
    const base = nfeProcTransp(16, FRETE_TRANSP, 1).xml;
    const xmlDe = n => nfeProcTransp(16, FRETE_TRANSP, n).xml;
    expect(base).toContain('<placa>ABC1D23</placa>');
    const folhas = n => DC.folhasDoDanfe(DC.lerNfeProc(xmlDe(n))).length;
    let medidas = 0;
    for (let n = 20; n <= 125; n++) if (folhas(n + 1) > folhas(n)) {
        await page.setContent('<!DOCTYPE html><html><body style="margin:0">' + DC.danfeHtml(xmlDe(n)) + '</body></html>');
        const m = await page.evaluate(() => Array.from(document.querySelectorAll('.danfe-folha')).map(f => f.getBoundingClientRect().height));
        expect(m.length).toBe(folhas(n));
        expect(Math.max(...m) / 96 * 25.4, 'n=' + n).toBeLessThanOrEqual(285.1);
        expect(A4_PX - m[m.length - 1], 'n=' + n).toBeGreaterThanOrEqual(0);
        medidas++;
    }
    expect(medidas).toBeGreaterThan(0);
});
