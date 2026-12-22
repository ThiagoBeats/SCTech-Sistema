// NF-e em homologacao (parte 5): configuracao tributaria, "Testar conexao com a SEFAZ", forma de pagamento/frete e envio na conferencia
// do pedido, nota na janela "Notas fiscais" com "Baixar XML", sem duplicidade (rejeicao, resposta desconhecida, clique duplo).
// NADA e real: /api/nfe/* e /api/nfse/certificado* sao interceptados com page.route; ViaCEP e BrasilAPI tambem. Codigos fiscais: so dados de teste.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');
const PF = require(path.join(process.env.TESTDIR || __dirname, '../../js/produtos-fiscais-core.js'));
const { completarItem } = require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js'));
require(path.join(process.env.TESTDIR || __dirname, '../tabelas-fiscais-teste.js')).registrarTabelasDeTeste();   // tabelas fiscais no Node (PF.conferir valida os codigos)

const BASE = process.env.BASE || 'http://localhost:8298';
const HOJE = new Date(2026, 11, 17, 10, 0, 0);
const SHA = 'abc123';

const amb = (nome, v) => ({ id: 1, amb: nome, largura: 3, altura: 2.5, calculado: true, tecidos: [{ tecidoNome: 'Linho Premium', total_material: v }], total_material: v });
const PEDIDOS = () => [
    { id: 26601, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3240, maoObra: 600, desconto_valor: 360, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] },
    { id: 26602, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3000, maoObra: 0, amb: 'Sala', ambientes: [amb('Sala', 3000)], itens: [] },
];
const CLIENTES = [{ id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' }];
const FISCAL = () => ({ ambiente: 'testes', cep: '80020310', municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR', inscricao_municipal: '123456',
    op_simples: '3', reg_ap_trib_sn: '1', reg_esp_trib: '0', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
    iss: { trib_issqn: '1', tp_ret: '1', aliquota: null }, local_prestacao: 'instalacao', tot_trib: { p_sn: 6, fed: null, est: null, mun: null },
    dps: { serie: '1', proximo_numero: 42 }, por_municipio: [] });
const CERT = { titular: 'EMPRESA TESTE LTDA', cnpj: '12345678000195', valido_ate: '2027-06-30', sha256: SHA };

function cortina(regime) {
    let it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: regime === 'normal' || regime === 'simples_excesso' ? '00' : '102', icms_aliq: regime === 'normal' || regime === 'simples_excesso' ? '18' : '', pis_cst: '49', cofins_cst: '49',
        ibscbs_cst: '000', cclasstrib: '000001', cativ_sn: '01' });
    it = PF.conferir(completarItem(it, { difal: true }), 'Contador', new Date(2026, 11, 17), { itens: [it] }, regime);
    return { itens: [it] };
}
const NFE = extra => Object.assign({ modelo: '55', serie: 1, proximo_numero: 1, ambiente: 'homologacao', finalidade: '1', natureza_operacao: 'Venda de mercadoria', emite: true,
    trib: { ind_pres: '1', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } }, extra || {});
const EMPRESA = (extra, regime) => Object.assign({ razao_social: 'CORTINAS EXEMPLO LTDA', nome_fantasia: 'Cortinas Exemplo', cnpj: '12.345.678/0001-95',
    cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO', cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: regime || 'simples',
    fiscal: FISCAL(), certificado: CERT, produtos_fiscais: cortina(regime || 'simples'), nfe: NFE() }, extra || {});

// ---------- SEFAZ falsa (so page.route) ----------
const chaveDe = xml => (/Id="NFe(\w{44})"/.exec(xml) || [])[1];
const nfeProc = (xml, prot) => '<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">' + xml
    + '<protNFe versao="4.00"><infProt><nProt>' + prot + '</nProt><cStat>100</cStat></infProt></protNFe></nfeProc>';
const autorizada = (corpo) => ({ json: { ok: true, resultado: 'autorizada', cStat: '100', xMotivo: 'Autorizado o uso da NF-e', protocolo: '135260000000001', dhRecbto: '2026-12-17T10:00:00-03:00',
    chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, xml_proc: nfeProc(corpo.xml, '135260000000001') } });
const rejeitada = (corpo) => ({ json: { ok: true, resultado: 'rejeitada', cStat: '225', xMotivo: 'Rejeicao: Falha no Schema XML', protocolo: '', dhRecbto: '', chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, xml_proc: null } });
const desconhecida = (corpo) => ({ json: { ok: true, resultado: 'desconhecido', mensagem: 'A SEFAZ demorou demais para responder.', chave: chaveDe(corpo.xml), xml_assinado: corpo.xml, cStat: '', xMotivo: '', protocolo: '', dhRecbto: '', xml_proc: null } });
const consultaAutorizada = (corpo) => ({ json: { ok: true, situacao: 'autorizada', cStat: '100', xMotivo: 'Autorizado o uso da NF-e', protocolo: '135260000000009', dhRecbto: '2026-12-17T10:01:00-03:00', chave: corpo.chave,
    xml_prot: '<protNFe/>', xml_proc: corpo.xml || corpo.xml_assinado ? nfeProc(corpo.xml_assinado || corpo.xml, '135260000000009') : null } });

// respostas: { autorizar: [fn...], consultar: [fn...], status: fn } -- cada rota consome a fila; fila vazia = autorizada / inexistente
async function sefazFalsa(page, respostas) {
    const est = { chamadas: [] };
    respostas = respostas || {};
    await page.route('**/api/nfe/*', async route => {
        const rota = new URL(route.request().url()).pathname.split('/').pop();
        const corpo = JSON.parse(route.request().postData() || '{}');
        est.chamadas.push({ rota, corpo });
        const fila = respostas[rota];
        let fn = Array.isArray(fila) ? fila.shift() : fila;
        if (!fn) fn = rota === 'autorizar' ? autorizada : rota === 'status' ? (() => ({ json: { ok: true, cStat: '107', xMotivo: 'Servico em Operacao' } })) : (c => ({ json: { ok: true, situacao: 'inexistente', cStat: '217', xMotivo: 'Rejeicao: NF-e nao consta na base', chave: c.chave } }));
        const r = await fn(corpo);
        await route.fulfill({ status: r.status || 200, contentType: 'application/json', body: JSON.stringify(r.json) });
    });
    await page.route('**/api/nfse/certificado**', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, carregado: true, sha256: SHA }) }));
    est.autorizar = () => est.chamadas.filter(c => c.rota === 'autorizar');
    est.consultar = () => est.chamadas.filter(c => c.rota === 'consultar');
    return est;
}
async function semearCertificado(page) {
    await page.evaluate(async () => {
        await new Promise((ok, erro) => {
            const r = indexedDB.open('sctech_certificado', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('a1');
            r.onsuccess = () => {
                const t = r.result.transaction('a1', 'readwrite');
                const bytes = new Uint8Array([1, 2, 3, 4]);
                t.objectStore('a1').put({ bytes: bytes.buffer, nome: 'teste.pfx', tamanho: 4, sha256: 'abc123', guardado_em: new Date().toISOString() }, 'atual');
                t.oncomplete = () => { r.result.close(); ok(); };
                t.onerror = () => erro(t.error);
            };
            r.onerror = () => erro(r.error);
        });
    });
}

const IBGE = { '13000000': '3509502', '80020310': '4106902' };
async function abrirPagina(page, pagina, empresa, extras) {
    await page.route('https://viacep.com.br/**', r => {
        const cep = r.request().url().match(/ws\/(\d{8})/)[1];
        r.fulfill({ json: { cep, logradouro: 'Rua', bairro: 'Centro', localidade: 'X', uf: 'SP', ibge: IBGE[cep] || '3509502' } });
    });
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, Object.assign({ sc_ped: PEDIDOS(), sc_cli: CLIENTES, sc_empresa: empresa }, extras || {}));
    await semearCertificado(page);
    await page.goto(BASE + pagina);
}
const abrirPedidos = (page, empresa, extras) => abrirPagina(page, '/pedidos.html', empresa, extras);
async function janelaNotas(page, id) {
    await page.locator(`button[aria-label="Ações do pedido #${id}"]`).click();
    await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
    await expect(page.locator('#nfse-hist')).toBeVisible();
}
async function conferencia(page, id) {
    await janelaNotas(page, id || 26601);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await expect(page.locator('#np-d-ibge')).toHaveValue('3509502');
}
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const proximo = async page => (await lerLS(page, 'sc_empresa')).nfe.proximo_numero;
async function escolherPagamento(page) { await page.locator('#np-tpag').selectOption('17'); await expect(page.locator('#np-enviar-nfe')).toBeEnabled(); }
async function enviar(page) { await escolherPagamento(page); await page.locator('#np-enviar-nfe').click(); }

// ---------- Configurar NF-e ----------
test('configuracao tributaria: indPres sempre; aliquotas so no Regime Normal; grava e valida; salvar de novo nao apaga', async ({ page }) => {
    await abrirPagina(page, '/empresa.html#fiscal', EMPRESA({ nfe: { natureza_operacao: 'Venda de mercadoria' } }, 'normal'));
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#fis-nfe h4', { hasText: 'Configuração tributária' })).toBeVisible();
    await expect(page.locator('#nfe-trib-aliq')).toBeVisible();
    await page.locator('#nfe-emite').check();
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('presença do comprador');
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('CBS');
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('IBS estadual');
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('IBS municipal');
    expect((await lerLS(page, 'sc_empresa')).nfe.emite).toBeUndefined();   // nao gravou
    await page.locator('#nfe-ind-pres').selectOption('2');
    await page.locator('#nfe-p-cbs').fill('0,9');
    await page.locator('#nfe-p-ibs-uf').fill('abc');
    await page.locator('#nfe-p-ibs-mun').fill('0');
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('IBS estadual');
    await page.locator('#nfe-p-ibs-uf').fill('0,1');
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toHaveCount(0);
    const n = (await lerLS(page, 'sc_empresa')).nfe;
    expect(n.emite).toBe(true);
    expect(n.trib).toEqual({ ind_pres: '2', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0', tp_regime_ibscbs: '', isuf_emit: '', id_adicional: '', informar_vitem: '' });
    // salvar outra coisa nao zera a configuracao tributaria
    await page.reload();
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-ind-pres')).toHaveValue('2');
    await expect(page.locator('#nfe-p-cbs')).toHaveValue('0,9');
    await page.locator('#nfe-natureza').fill('Venda');
    await page.locator('#nfe-salvar').click();
    expect((await lerLS(page, 'sc_empresa')).nfe.trib).toEqual({ ind_pres: '2', p_cbs: '0,9', p_ibs_uf: '0,1', p_ibs_mun: '0', tp_regime_ibscbs: '', isuf_emit: '', id_adicional: '', informar_vitem: '' });
});

test('Simples: as aliquotas do IBS/CBS ficam escondidas e so o indPres e exigido (se a empresa emite NF-e)', async ({ page }) => {
    await abrirPagina(page, '/empresa.html#fiscal', EMPRESA({ nfe: { natureza_operacao: 'Venda' } }));
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#nfe-trib-aliq')).toBeHidden();
    await expect(page.locator('#nfe-ind-pres option')).toHaveCount(8);   // Escolha… + 7 do XSD
    await page.locator('#nfe-emite').check();
    await page.locator('#nfe-salvar').click();
    await expect(page.locator('#fis-nfe-pendencias')).toContainText('presença do comprador');
    await expect(page.locator('#fis-nfe-pendencias')).not.toContainText('CBS');
    await page.locator('#nfe-ind-pres').selectOption('1');
    await page.locator('#nfe-salvar').click();
    expect((await lerLS(page, 'sc_empresa')).nfe.trib.ind_pres).toBe('1');
});

test('Testar conexao com a SEFAZ: mostra o retorno e envia uf, ambiente de homologacao e o sha256 do certificado', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPagina(page, '/empresa.html#fiscal', EMPRESA());
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-testar').click();
    await expect(page.locator('#nfe-teste-msg')).toContainText('107 — Servico em Operacao');
    await expect(page.locator('#nfe-teste-msg')).toHaveAttribute('data-tipo', 'ok');
    expect(sefaz.chamadas).toHaveLength(1);
    expect(sefaz.chamadas[0]).toEqual({ rota: 'status', corpo: { uf: 'PR', ambiente: 'homologacao', sha256: SHA } });
});

test('Testar conexao: erro da SEFAZ e servidor fora do ar aparecem como erro', async ({ page }) => {
    await sefazFalsa(page, { status: [() => ({ json: { ok: false, erro: 'sem_conexao', mensagem: 'Falha na comunicação com a SEFAZ.', cStat: '', xMotivo: '' } }),
        () => ({ json: { ok: false, cStat: '108', xMotivo: 'Servico Paralisado Momentaneamente' } })] });
    await abrirPagina(page, '/empresa.html#fiscal', EMPRESA());
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-testar').click();
    await expect(page.locator('#nfe-teste-msg')).toHaveText('Falha na comunicação com a SEFAZ.');
    await expect(page.locator('#nfe-teste-msg')).toHaveAttribute('data-tipo', 'erro');
    await page.locator('#nfe-testar').click();
    await expect(page.locator('#nfe-teste-msg')).toContainText('108 — Servico Paralisado Momentaneamente');
    await expect(page.locator('#nfe-teste-msg')).toHaveAttribute('data-tipo', 'erro');
});

test('Simples: o produto fiscal pede o codigo de atividade (cAtivSN) e avisa que o conferido precisa conferir de novo', async ({ page }) => {
    await abrirPagina(page, '/empresa.html#fiscal', EMPRESA());
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await page.locator('#pf-lista tbody tr', { hasText: 'Cortina sob medida' }).getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('#pf-cativ-sn')).toHaveValue('01');
    await expect(page.locator('#pf-dica-cativ')).toContainText('conferidos antes');
    await expect(page.locator('#pf-cativ-sn option')).toHaveCount(6);   // Escolha… + 5 do XSD
});

// ---------- conferencia: pagamento, frete, producao ----------
test('sem forma de pagamento a conferencia bloqueia; escolher libera; Frete comeca em "9 — Sem frete"', async ({ page }) => {
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await expect(page.locator('#np-pag')).toContainText('Forma de pagamento');
    await expect(page.locator('#np-transp')).toContainText('Modalidade do frete');
    await expect(page.locator('#np-modfrete option:checked')).toHaveText('9 — Sem Ocorrência de transporte');
    await expect(page.locator('#np-bloqueios')).toContainText('Forma de pagamento: escolha uma opção.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.locator('#np-tpag').selectOption('99');
    await expect(page.locator('#np-bloqueios')).toContainText('descreva o meio de pagamento');
    await page.locator('#np-xpag').fill('Permuta');
    await expect(page.locator('#np-bloqueios-ok')).toBeVisible();
    await expect(page.locator('#np-enviar-nfe')).toBeEnabled();
});

test('configuracao tributaria faltando (indPres) bloqueia o envio na conferencia', async ({ page }) => {
    await abrirPedidos(page, EMPRESA({ nfe: NFE({ trib: { ind_pres: '', p_cbs: '', p_ibs_uf: '', p_ibs_mun: '' } }) }));
    await conferencia(page);
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-bloqueios')).toContainText('presença do comprador');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
});

test('ambiente de producao: botao desligado com o aviso e nada e enviado', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page, EMPRESA({ nfe: NFE({ ambiente: 'producao' }) }));
    await conferencia(page);
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await expect(page.locator('#np-aviso-envio')).toHaveText('A emissão em produção é liberada depois do teste em homologação.');
    expect(sefaz.chamadas).toHaveLength(0);
});

// ---------- envio ----------
test('envio autorizado: nota na janela Notas fiscais com numero/serie/chave/protocolo; Baixar XML baixa o nfeProc; proximo numero avanca 1', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    await expect(page.locator('#np-resultado-ok')).toContainText('Número: 1 · Série: 1');
    await expect(page.locator('#np-resultado-ok')).toContainText('Protocolo: 135260000000001');
    expect(sefaz.autorizar()).toHaveLength(1);
    const env = sefaz.autorizar()[0].corpo;
    expect(env).toMatchObject({ uf: 'PR', ambiente: 'homologacao', sha256: SHA });
    expect(env.xml).toContain('<NFe xmlns="http://www.portalfiscal.inf.br/nfe">');
    expect(env.xml).toContain('<nNF>1</nNF>');
    expect(env.xml).toContain('<tPag>17</tPag>');
    expect(env.xml).toContain('<modFrete>9</modFrete>');
    expect(env.xml).toContain('<tpAmb>2</tpAmb>');
    const chave = chaveDe(env.xml);
    expect(chave).toMatch(/^\d{44}$/);
    expect(await proximo(page)).toBe(2);
    const notas = await lerLS(page, 'sc_nf');
    expect(notas).toHaveLength(1);
    expect(notas[0]).toMatchObject({ tipo: 'nfe', pedido_id: 26601, cliente_id: 1, ambiente: 'homologacao', serie: '1', numero: '1', chave, protocolo: '135260000000001', status: 'autorizada', valor: 2700 });
    expect(notas[0].xml).toContain('<nfeProc');
    const ped = (await lerLS(page, 'sc_ped')).find(p => p.id === 26601);
    expect(ped.nfe_tentativas).toHaveLength(1);
    expect(ped.nfe_tentativas[0]).toMatchObject({ id: chave, status: 'autorizada', numero: 1, ambiente: 'homologacao' });

    // janela Notas fiscais do pedido
    await page.locator('#nota-pedido .modal-close').click();
    await janelaNotas(page, 26601);
    const l = page.locator('#nfse-hist .nfe-linha[data-status="autorizada"]');
    await expect(l).toHaveCount(1);
    await expect(l.locator('.nfe-num')).toHaveText('NF-e nº 1 · série 1');
    await expect(l.locator('.nfe-chave')).toContainText(chave);
    await expect(l.locator('.nfe-chave')).toContainText('135260000000001');
    await expect(l.locator('.nfe-selo')).toHaveText('Autorizada');
    await expect(l.locator('.nfe-valor')).toHaveText('R$ 2.700,00');
    await expect(page.locator('#nh-outras')).toHaveCount(0);   // a NF-e do sistema nao vira "outras notas"
    const [dl] = await Promise.all([page.waitForEvent('download'), l.locator('.nfe-xml').click()]);
    expect(dl.suggestedFilename()).toBe('NFe' + chave + '-procNFe.xml');
    const corpo = require('fs').readFileSync(await dl.path(), 'utf8');
    expect(corpo).toBe(notas[0].xml);
    expect(corpo).toContain('<nfeProc');
    // reabrir a conferencia mostra a nota e Baixar XML tambem la
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    const [dl2] = await Promise.all([page.waitForEvent('download'), page.locator('#np-baixar-xml').click()]);
    expect(dl2.suggestedFilename()).toBe('NFe' + chave + '-procNFe.xml');
});

test('rejeicao: mostra o motivo; reenviar usa o MESMO numero (o contador so avanca uma vez) e depois autoriza', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { autorizar: [rejeitada] });
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-res-titulo')).toHaveText('225 - Rejeicao: Falha no Schema XML');
    await expect(page.locator('#np-resultado-erro')).toContainText('o mesmo número (1) será usado');
    expect(await proximo(page)).toBe(2);
    expect((await lerLS(page, 'sc_nf')) || []).toHaveLength(0);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    expect(sefaz.autorizar()).toHaveLength(2);
    expect(sefaz.autorizar()[0].corpo.xml).toContain('<nNF>1</nNF>');
    expect(sefaz.autorizar()[1].corpo.xml).toContain('<nNF>1</nNF>');
    expect(chaveDe(sefaz.autorizar()[1].corpo.xml).slice(0, 4)).toBe(chaveDe(sefaz.autorizar()[0].corpo.xml).slice(0, 4));
    expect(await proximo(page)).toBe(2);   // nao pulou numero
    expect(await lerLS(page, 'sc_nf')).toHaveLength(1);
});

test('rejeicao aparece na janela Notas fiscais como Rejeitada, com Corrigir e tentar de novo', async ({ page }) => {
    await sefazFalsa(page, { autorizar: [rejeitada] });
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-res-titulo')).toContainText('225');
    await page.locator('#nota-pedido .modal-close').click();
    await janelaNotas(page, 26601);
    const l = page.locator('#nfse-hist .nfe-linha[data-status="rejeitada"]');
    await expect(l).toHaveCount(1);
    await expect(l.locator('.nfe-msg')).toContainText('Falha no Schema XML');
    await expect(l.locator('.nfe-corrigir')).toBeVisible();
    await expect(l.locator('.nfe-xml')).toHaveCount(0);
});

test('resposta desconhecida: o proximo clique CONSULTA a chave antes de reenviar; se autorizada, registra sem reenviar', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { autorizar: [desconhecida], consultar: [consultaAutorizada] });
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-resultado-aviso')).toContainText('Emissão pendente');
    expect(sefaz.chamadas.map(c => c.rota)).toEqual(['autorizar']);
    expect(await proximo(page)).toBe(2);
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    expect(sefaz.chamadas.map(c => c.rota)).toEqual(['autorizar', 'consultar']);   // nao reenviou
    const c = sefaz.consultar()[0].corpo;
    expect(c).toMatchObject({ uf: 'PR', ambiente: 'homologacao', sha256: SHA, chave: chaveDe(sefaz.autorizar()[0].corpo.xml) });
    expect(c.xml_assinado || c.xml).toContain('<NFe');
    const notas = await lerLS(page, 'sc_nf');
    expect(notas).toHaveLength(1);
    expect(notas[0]).toMatchObject({ tipo: 'nfe', numero: '1', protocolo: '135260000000009' });
    expect(notas[0].xml).toContain('<nfeProc');
    expect(await proximo(page)).toBe(2);
});

test('resposta desconhecida e a SEFAZ nao conhece a chave cedo demais: nao reenvia nem gasta numero', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { autorizar: [desconhecida] });
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-resultado-aviso')).toContainText('Emissão pendente');
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-resultado-aviso')).toContainText('Por segurança nada foi reenviado');
    expect(sefaz.chamadas.map(c => c.rota)).toEqual(['autorizar', 'consultar']);
    expect(await proximo(page)).toBe(2);
    // na janela de notas: Pendente com Verificar agora (so consulta)
    await page.locator('#nota-pedido .modal-close').click();
    await janelaNotas(page, 26601);
    await expect(page.locator('#nfse-hist .nfe-linha[data-status="pendente"] .nfe-verificar')).toBeVisible();
});

test('clique duplo: so uma NF-e sai e o numero nao e reservado duas vezes', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { autorizar: [async corpo => { await new Promise(r => setTimeout(r, 600)); return autorizada(corpo); }] });
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await escolherPagamento(page);
    await page.locator('#np-enviar-nfe').dblclick();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    expect(sefaz.autorizar()).toHaveLength(1);
    expect(await proximo(page)).toBe(2);
    expect((await lerLS(page, 'sc_ped')).find(p => p.id === 26601).nfe_tentativas).toHaveLength(1);
    expect(await lerLS(page, 'sc_nf')).toHaveLength(1);
});

test('pedido com NF-e autorizada: enviar outra pede confirmacao (cancelar nao envia)', async ({ page }) => {
    const sefaz = await sefazFalsa(page);
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#sc-modal-ok')).toBeVisible();
    await page.locator('#sc-modal-cancel').click();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    expect(sefaz.autorizar()).toHaveLength(1);
    expect(await proximo(page)).toBe(2);
});

test('XML invalido (nao_enviada): mostra o aviso e os erros do esquema; o mesmo numero e reutilizado', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { autorizar: [() => ({ status: 400, json: { ok: false, erro: 'xml_invalido', mensagem: 'O XML nao passou.', erros_xsd: [{ linha: 3, mensagem: 'Esquema oficial da NF-e (linha 3): elemento inesperado' }] } })] });
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-res-titulo')).toHaveText('A NF-e não foi enviada');
    await expect(page.locator('#np-erros-xsd')).toContainText('elemento inesperado');
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    expect(sefaz.autorizar().map(c => /<nNF>(\d+)<\/nNF>/.exec(c.corpo.xml)[1])).toEqual(['1', '1']);
    expect(await proximo(page)).toBe(2);
});

// ---------- conflito e resolucao manual (so Administrador) ----------
const CHAVE_X = '41' + '2612' + '12345678000195' + '55' + '001' + '000000001' + '1' + '12345678' + '0';
const conflito = () => ({ id: CHAVE_X, numero: 1, serie: '1', cnf: '12345678', ambiente: 'homologacao', status: 'conflito', criada_em: '2026-12-17T12:00:00.000Z', atualizada_em: '2026-12-17T12:00:00.000Z',
    envios: 2, mensagem: 'Este número já foi usado em outra NF-e na SEFAZ. Peça ao administrador para liberar um número novo.', cstat: '', xmotivo: '', protocolo: '', dh_recbto: '', xml_proc: '', xml_assinado: '', erros_xsd: [], incerta: true, duplicidade: true, historico: [], v_nf: 2700 });
const comConflito = () => { const p = PEDIDOS(); p[0].nfe_tentativas = [conflito()]; return p; };

test('conflito: so o Administrador ve "Resolver manualmente"; resolve com motivo e libera numero novo', async ({ page }) => {
    await abrirPedidos(page, EMPRESA(), { sc_ped: comConflito() });
    await janelaNotas(page, 26601);
    const l = page.locator('#nfse-hist .nfe-linha[data-status="conflito"]');
    await expect(l).toHaveCount(1);
    await expect(l.locator('.nfe-msg')).toContainText('Peça ao administrador');
    await l.locator('.nfe-detalhes').click();
    await page.locator('#nfe-resolver-bt').click();
    await page.locator('#nfr-motivo').fill('ok');
    await page.locator('#nfr-ok').click();
    await expect(page.locator('#nfr-msg')).toContainText('pelo menos 5');
    await page.locator('#nfr-motivo').fill('Conferi no portal: o numero 1 e de outra nota.');
    await page.locator('#nfr-ok').click();
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#nfse-hist .nfe-linha[data-status="resolvida_manual"]')).toHaveCount(1);
    const t = (await lerLS(page, 'sc_ped')).find(p => p.id === 26601).nfe_tentativas[0];
    expect(t.status).toBe('resolvida_manual');
    expect(t.resolucao.motivo).toContain('Conferi no portal');
    // a proxima emissao usa numero novo (o 1 ja foi dado como consumido pela tentativa)
    const sefaz = await sefazFalsa(page);
    await page.locator('#nh-emitir-nota').click();
    await expect(page.locator('#nota-pedido')).toBeVisible();
    await page.locator('#np-tpag').selectOption('17');
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    expect(/<nNF>(\d+)<\/nNF>/.exec(sefaz.autorizar()[0].corpo.xml)[1]).toBe('2');
});

test('conflito: quem nao e Administrador (Gerente) nao ve "Resolver manualmente"', async ({ page }) => {
    await abrirPedidos(page, EMPRESA(), { sc_ped: comConflito(),
        sc_usr: [{ id: 1, nome: 'Gerente Teste', email: 'teste@sctech.local', papel_id: 6, ativo: true, permissoes_extras: {}, senha_hash: '' }] });
    await janelaNotas(page, 26601);
    await expect(page.locator('#nfse-hist .nfe-linha[data-status="conflito"]')).toHaveCount(1);
    await page.locator('#nfse-hist .nfe-linha .nfe-detalhes').click();
    await expect(page.locator('#nfe-det')).toBeVisible();
    await expect(page.locator('#nfe-resolver-bt')).toHaveCount(0);
});

// ---------- XSS ----------
test('texto do cliente com HTML nao vira HTML no resultado nem na janela de notas', async ({ page }) => {
    await sefazFalsa(page, { autorizar: [() => ({ json: { ok: true, resultado: 'rejeitada', cStat: '999', xMotivo: '<img src=x onerror=alert(1)> & cia', chave: '0'.repeat(44) } })] });
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-res-titulo')).toContainText('<img src=x onerror=alert(1)> & cia');
    await expect(page.locator('#np-resultado-erro img')).toHaveCount(0);
    await page.locator('#nota-pedido .modal-close').click();
    await janelaNotas(page, 26601);
    await expect(page.locator('#nfse-hist img')).toHaveCount(0);
});

// ---------- fix round 1: cAtivSN visivel e explicado; chave estavel no reenvio ----------
test('Simples com excesso de sublimite: o campo cAtivSN aparece (o core o exige) e nao some', async ({ page }) => {
    await abrirPagina(page, '/empresa.html#fiscal', EMPRESA({ nfe: { natureza_operacao: 'Venda' } }, 'simples_excesso'));
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await page.locator('#pf-lista tbody tr', { hasText: 'Cortina sob medida' }).getByRole('button', { name: 'Editar' }).click();
    await expect(page.locator('label[for="pf-icms-cod-busca"]')).toHaveText('CST do ICMS');
    await expect(page.locator('#pf-cativ-sn')).toHaveValue('01');
    await page.locator('#pf-cativ-sn').selectOption('');
    await expect(page.locator('#pf-pendencias')).toContainText('cAtivSN');
});

test('produto conferido ANTES do cAtivSN: a conferencia e a lista explicam o que falta', async ({ page }) => {
    const it = PF.normalizarItem({ id: 'cortina', tipo: 'cortina', nome: 'Cortina sob medida', descricao: 'Cortina sob medida', unidade: 'UN', ncm: '63039200', origem: '0',
        cfop_interno: '5102', cfop_externo: '6102', icms_cod: '102', pis_cst: '49', cofins_cst: '49', ibscbs_cst: '000', cclasstrib: '000001' });
    completarItem(it);
    const antigo = Object.assign({}, it, { conferido: { por: 'Contador', em: '2026-12-01T00:00:00.000Z', assinatura: PF.assinatura(it) } });
    await abrirPedidos(page, EMPRESA({ produtos_fiscais: { itens: [antigo] } }));
    await conferencia(page);
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-bloqueios')).toContainText('Produto fiscal "Cortina sob medida": falta o código de atividade do Simples (cAtivSN). Preencha em Configurar NF-e > Produtos fiscais e confira de novo.');
    await expect(page.locator('#np-bloqueios')).not.toContainText('não está conferido');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    await page.goto(BASE + '/empresa.html#fiscal');
    await page.locator('#fis-abrir-nfe').click();
    await page.locator('#nfe-gerenciar-produtos').click();
    await expect(page.locator('#pf-lista tbody tr', { hasText: 'Cortina sob medida' })).toContainText('Falta o código de atividade do Simples (cAtivSN)');
});

test('produto conferido com NCM que deixou de valer: a conferencia lista o bloqueio e nao deixa enviar', async ({ page }) => {
    const ncm = '(function (r, d) { r.TabelasFiscais = r.TabelasFiscais || {}; r.TabelasFiscais["ncm"] = d; })(self, {"meta":{"nome":"ncm","titulo":"NCM","vigente_em":"2026-12-01","gerado_em":"2026-12-01","total":1},"itens":[{"codigo":"63039200","descricao":"Cortinas","fim":"2026-06-30"}]});';
    await page.route('**/js/tabelas-fiscais/ncm.js*', r => r.fulfill({ contentType: 'application/javascript', body: ncm }));
    await abrirPedidos(page, EMPRESA());   // cortina conferida com NCM 63039200, que na tabela acima vigorou so ate 30/06/2026
    await conferencia(page);
    await page.locator('#np-tpag').selectOption('17');
    await expect(page.locator('#np-bloqueios')).toContainText('Produto fiscal "Cortina sob medida": NCM 63039200 deixou de valer em 30/06/2026.');
    await expect(page.locator('#np-enviar-nfe')).toBeDisabled();
    expect((await page.evaluate(() => JSON.parse(localStorage.getItem('sc_empresa')).produtos_fiscais.itens[0].ncm))).toBe('63039200');   // o codigo nao muda sozinho
});

test('reenvio depois da virada do mes: mesma chave (dhEmi reaproveitada), uma so tentativa', async ({ page }) => {
    const sefaz = await sefazFalsa(page, { autorizar: [rejeitada] });
    await abrirPedidos(page, EMPRESA());
    await conferencia(page);
    await enviar(page);
    await expect(page.locator('#np-res-titulo')).toContainText('225');
    await page.clock.setFixedTime(new Date(2027, 0, 20, 10, 0, 0));
    await page.locator('#np-enviar-nfe').click();
    await expect(page.locator('#np-res-titulo')).toHaveText('NF-e autorizada');
    const [a, b] = sefaz.autorizar().map(c => c.corpo.xml);
    expect(chaveDe(b)).toBe(chaveDe(a));
    expect(/<dhEmi>[^<]+/.exec(b)[0]).toBe(/<dhEmi>[^<]+/.exec(a)[0]);
    expect((await lerLS(page, 'sc_ped')).find(p => p.id === 26601).nfe_tentativas).toHaveLength(1);
    expect(await proximo(page)).toBe(2);
});
