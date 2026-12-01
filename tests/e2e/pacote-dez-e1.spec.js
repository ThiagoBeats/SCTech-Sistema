// Pacote de atualizacoes, entrega 1 (ajustes rapidos): DRE com grupos/subgrupos destacados e em MAIUSCULAS,
// relatorios abrindo na janela do sistema, categorias reais no lancamento, cidade obrigatoria, tomador completo.
// Relogio fixo: 24/11/2026.
const { test, expect } = require('@playwright/test');
const { entrar, abrirLancamentos } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 10, 24, 10, 0, 0);
const ler = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c) || 'null'), k);
const hist = [{ em: '2026-11-01T12:00:00.000Z', por: 1, porNome: 'Teste', acao: 'criado', detalhe: 'Lançamento manual' }];
const CR = [{ id: 1, cliente_nome: 'Bia', descricao: 'Venda', valor: 5000, status: 'Pago', data_vencimento: '2026-03-10', data_pagamento: '2026-03-10', data_competencia: '2026-03-10', categoria_id: 'cat_vendas', historico: hist }];
const CP = [
    { id: 1, tipo: 'variavel', categoria: 'costureira', credor_nome: 'Rita', descricao: 'Costura', valor: 1200, status: 'Pago', data_vencimento: '2026-03-15', data_pagamento: '2026-03-15', data_competencia: '2026-03-15', categoria_id: 'cat_costureira', historico: hist },
    { id: 2, tipo: 'fixo', categoria: 'aluguel', credor_nome: 'Sol', descricao: 'Aluguel', valor: 1000, status: 'Pago', data_vencimento: '2026-03-05', data_pagamento: '2026-03-05', data_competencia: '2026-03-01', categoria_id: 'cat_aluguel', historico: hist },
];

async function abrirDre(page, tema) {
    await page.clock.setFixedTime(HOJE);
    await page.addInitScript(() => { window.__aberturas = 0; window.open = () => { window.__aberturas++; return null; }; });
    await entrar(page, BASE, { sc_cr: CR, sc_cp: CP });
    await page.goto(BASE + '/financeiro.html');
    if (tema) await page.evaluate(t => document.documentElement.setAttribute('data-theme', t), tema);
    await page.locator('.fin-tab-btn[data-tab="dre"]').click();
    await expect(page.locator('#dre-tabela')).toBeVisible();
}
const estilo = (loc, prop) => loc.first().evaluate((e, p) => getComputedStyle(e)[p], prop);

for (const tema of ['light', 'dark']) {
    test(`DRE (${tema}): grupo e subgrupo destacados, grupo mais forte, em maiusculas`, async ({ page }) => {
        await abrirDre(page, tema);
        const grupo = page.locator('#dre-tabela tr[data-chave="despesas"]');
        await grupo.locator('.dre-tg').click();
        const sub = page.locator('#dre-tabela tr.dre-subgrupo').first();
        await expect(sub).toBeVisible();
        await sub.locator('.dre-tg').click();
        const cat = page.locator('#dre-tabela tr.dre-categoria').first();
        await expect(cat).toBeVisible();
        const bg = l => estilo(l.locator('th'), 'backgroundColor');
        const bgG = await bg(grupo), bgS = await bg(sub), bgC = await bg(cat);
        expect(new Set([bgG, bgS, bgC]).size, 'tres fundos diferentes').toBe(3);
        expect(await estilo(grupo.locator('th'), 'textTransform')).toBe('uppercase');
        expect(await estilo(sub.locator('th'), 'textTransform')).toBe('uppercase');
        expect(await estilo(cat.locator('th'), 'textTransform')).toBe('none');
        // o fundo do grupo vale tambem nas celulas de valor
        expect(await estilo(grupo.locator('td'), 'backgroundColor')).toBe(bgG);
        // tema claro: grupo mais escuro que o subgrupo; tema escuro: mais claro
        const lum = c => { const m = c.match(/\d+/g).map(Number); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
        if (tema === 'light') expect(lum(bgG)).toBeLessThan(lum(bgS)); else expect(lum(bgG)).toBeGreaterThan(lum(bgS));
    });
}

test('DRE: Imprimir e PDF abrem na janela do sistema, sem nova aba; linhas de grupo em maiusculas no documento', async ({ page }) => {
    await abrirDre(page);
    for (const id of ['dre-btn-imprimir', 'dre-btn-pdf']) {
        await page.locator('#' + id).click();
        await expect(page.locator('#doc-modal-overlay')).toHaveClass(/active/);
        await expect(page.locator('#doc-modal-topbar-title')).toHaveText('DRE — Resultado da empresa');
        await expect(page.locator('#doc-modal-paper h2')).toHaveText('DRE — Resultado da empresa');
        const grupoTd = page.locator('#doc-modal-paper tr', { hasText: /Receitas/i }).first().locator('td').first();
        expect(await estilo(grupoTd, 'textTransform')).toBe('uppercase');
        await expect(page.locator('.doc-modal-btn', { hasText: 'Imprimir / PDF' })).toBeVisible();
        await page.evaluate(() => fecharDocModal());
    }
    expect(await page.evaluate(() => window.__aberturas)).toBe(0);
});

test('Relatorios AV/AH da DRE e do Fluxo abrem o documento na janela do sistema, por cima do relatorio', async ({ page }) => {
    await abrirDre(page);
    await page.locator('#dre-btn-relatorios').click();
    await page.locator('#dre-rel-imprimir').click();
    await expect(page.locator('#doc-modal-overlay')).toHaveClass(/active/);
    await page.locator('.doc-modal-btn-close').click({ timeout: 3000 });
    await expect(page.locator('#doc-modal-overlay')).not.toHaveClass(/active/);
    await page.locator('#dre-rel-pdf').click();
    await expect(page.locator('#doc-modal-paper')).toContainText("Escolha 'Salvar como PDF'");
    await page.locator('.doc-modal-btn-close').click();
    await page.locator('#dre-rel-fechar').click();
    await page.locator('.fin-tab-btn[data-tab="fluxo"]').click();
    await page.locator('#fluxo-btn-relatorios').click();
    await page.locator('#fluxo-rel-imprimir').click();
    await expect(page.locator('#doc-modal-overlay')).toHaveClass(/active/);
    await page.locator('.doc-modal-btn-close').click({ timeout: 3000 });
    expect(await page.evaluate(() => window.__aberturas)).toBe(0);
});

test('DRE: Excel leva grupo e subgrupo em maiusculas', async ({ page }) => {
    await page.route(/cdn\.jsdelivr\.net\/npm\/xlsx/, r => r.fulfill({ contentType: 'application/javascript', body: 'window.XLSX = { utils: { book_new: () => ({ abas: [] }), aoa_to_sheet: aoa => ({ aoa }), book_append_sheet: (wb, ws, nome) => wb.abas.push({ nome, aoa: ws.aoa }) }, writeFile: (wb, nome) => { window.__xlsx = { nome, wb }; } };' }));
    await abrirDre(page);
    await page.locator('#dre-btn-excel').click();
    await page.waitForFunction(() => window.__xlsx);
    const col = (await page.evaluate(() => window.__xlsx)).wb.abas[0].aoa.map(l => String(l[0]).trim());
    expect(col.some(x => /^RECEITAS/.test(x) && x === x.toUpperCase())).toBe(true);
    expect(col).toContain('Aluguel');
    expect(col.some(x => /^DESPESAS/.test(x) && x === x.toUpperCase())).toBe(true);
});

test('Lancar conta a pagar: categorias = categorias de saida ativas (inclui as do usuario) e grava categoria_id + codigo antigo', async ({ page }) => {
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_cp: [] });
    await page.goto(BASE + '/financeiro.html');
    await page.evaluate(() => {
        db.fin_categorias.categorias.push({ id: 'cat_u_1', nome: 'Embalagens', grupo: 'custos', subgrupo_id: null, tipo: 'saida', ativo: true });
        db.fin_categorias.categorias.push({ id: 'cat_u_2', nome: 'Antiga inativa', grupo: 'custos', subgrupo_id: null, tipo: 'saida', ativo: false });
    });
    await abrirLancamentos(page, 'pagar');
    await page.evaluate(() => abrirModalContaPagar());
    const opcoes = await page.locator('#cpm-categoria option').evaluateAll(l => l.map(o => [o.value, o.textContent]));
    const esperado = await page.evaluate(() => db.fin_categorias.categorias.filter(c => c.tipo === 'saida' && c.ativo !== false && c.id !== 'cat_taxa_cartao').map(c => [c.id, c.nome]));
    expect(opcoes).toEqual(esperado);
    expect(opcoes.map(o => o[0])).toContain('cat_u_1');
    expect(opcoes.map(o => o[0])).not.toContain('cat_u_2');
    expect(opcoes.map(o => o[0])).not.toContain('cat_vendas');
    expect(opcoes.map(o => o[0]), 'taxa de cartao e gerada pelo sistema').not.toContain('cat_taxa_cartao');
    expect(opcoes.map(o => o[0])).toContain('cat_comissoes');
    await page.fill('#cpm-descricao', 'Caixas');
    await page.fill('#cpm-valor', '80,00');
    await page.fill('#cpm-vencimento', '2026-12-10');
    await page.selectOption('#cpm-categoria', 'cat_u_1');
    await page.click('button:has-text("Lançar Conta a Pagar")');
    await expect.poll(async () => (await ler(page, 'sc_cp') || []).length).toBe(1);
    expect((await ler(page, 'sc_cp'))[0]).toMatchObject({ categoria_id: 'cat_u_1', categoria: 'outro' });
    // Comissoes escolhida a mao: codigo antigo 'outro', sem regra automatica de comissao
    await page.goto(BASE + '/financeiro.html');
    await abrirLancamentos(page, 'pagar');
    await page.evaluate(() => abrirModalContaPagar());
    await page.fill('#cpm-descricao', 'Comissao Bia');
    await page.fill('#cpm-valor', '100,00');
    await page.fill('#cpm-vencimento', '2026-12-15');
    await page.selectOption('#cpm-categoria', 'cat_comissoes');
    await page.click('button:has-text("Lançar Conta a Pagar")');
    await expect.poll(async () => (await ler(page, 'sc_cp') || []).length).toBe(2);
    expect((await ler(page, 'sc_cp'))[1]).toMatchObject({ categoria_id: 'cat_comissoes', categoria: 'outro' });
    // Impostos: codigo antigo 'imposto' e mes de referencia
    await page.goto(BASE + '/financeiro.html');
    await abrirLancamentos(page, 'pagar');
    await page.evaluate(() => abrirModalContaPagar());
    await page.fill('#cpm-descricao', 'DAS');
    await page.fill('#cpm-valor', '500,00');
    await page.fill('#cpm-vencimento', '2026-12-20');
    await page.selectOption('#cpm-categoria', 'cat_impostos');
    await expect(page.locator('#cpm-mes-ref')).toHaveValue('2026-11');
    await page.click('button:has-text("Lançar Conta a Pagar")');
    await expect.poll(async () => (await ler(page, 'sc_cp') || []).length).toBe(3);
    expect((await ler(page, 'sc_cp'))[2]).toMatchObject({ categoria_id: 'cat_impostos', categoria: 'imposto', mes_referencia: '2026-11' });
});

test('cliente: sem cidade nao salva ("Informe a cidade." e foco); com cidade salva; editar sem cidade bloqueia', async ({ page }) => {
    await entrar(page, BASE, {});
    await page.goto(BASE + '/clientes.html');
    await page.fill('#cli-nome', 'Bia Souza');
    await page.fill('#cli-rua', 'Rua das Flores, 5');
    await page.click('#cli-btn-salvar');
    await expect(page.locator('#sc-modal-msg')).toHaveText('Informe a cidade.');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#cli-cidade')).toBeFocused();
    expect(await ler(page, 'sc_cli') || []).toHaveLength(0);
    await page.fill('#cli-cidade', 'Maringá');
    await page.click('#cli-btn-salvar');
    await expect.poll(async () => (await ler(page, 'sc_cli') || []).length).toBe(1);
    await page.locator('#tb-clientes .btn-kebab').first().click();
    await page.locator('.menu-acoes-item', { hasText: 'Editar cliente' }).click();
    await page.fill('#cli-cidade', '');
    await page.click('#cli-btn-salvar');
    await expect(page.locator('#sc-modal-msg')).toHaveText('Informe a cidade.');
    await page.locator('#sc-modal-ok').click();
    expect((await ler(page, 'sc_cli'))[0].cidade).toBe('Maringá');
});

test('medicao: sem cidade nao agenda ("Informe a cidade." e foco)', async ({ page }) => {
    await entrar(page, BASE, { sc_cli: [{ id: 1, nome: 'Ana', tel: '1', end: 'Rua X, 10' }] });
    await page.goto(BASE + '/pcp.html?view=medicoes');
    await page.selectOption('#med-cliente-id', '1');
    await page.fill('#med-data', '2027-01-10');
    await page.click('button:has-text("Agendar Visita")');
    await expect(page.locator('#sc-modal-msg')).toHaveText('Informe a cidade.');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#med-cidade')).toBeFocused();
    expect(await ler(page, 'sc_med') || []).toHaveLength(0);
    await page.fill('#med-cidade', 'Curitiba');
    await page.click('button:has-text("Agendar Visita")');
    await expect.poll(async () => (await ler(page, 'sc_med') || []).length).toBe(1);
});

test('instalacao: sem cidade nao agenda; editar sem cidade tambem bloqueia', async ({ page }) => {
    const ped = { id: 26200, clienteId: 1, clienteNome: 'Ana', status: 'Pronto p/ Instalação', inst_agendado: false, valor: 900, amb: 'Sala' };
    await entrar(page, BASE, { sc_cli: [{ id: 1, nome: 'Ana', tel: '1', end: 'Rua X, 10' }], sc_ped: [ped] });
    await page.goto(BASE + '/pcp.html?view=agenda');
    await page.locator('#inst-prontos-lista .agd-pronto', { hasText: '#26200' }).click();
    await page.selectOption('#inst-prof', 'u:1');
    await page.fill('#inst-data', '2027-01-12');
    await page.fill('#inst-hora', '10:00');
    await page.click('#inst-btn-agendar');
    await expect(page.locator('#sc-modal-msg')).toHaveText('Informe a cidade.');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#inst-cidade')).toBeFocused();
    expect((await ler(page, 'sc_ped'))[0].inst_agendado).toBe(false);
    await page.fill('#inst-cidade', 'Curitiba');
    await page.click('#inst-btn-agendar');
    await expect.poll(async () => (await ler(page, 'sc_ped'))[0].inst_cidade).toBe('Curitiba');
    await page.locator('#inst-pend-lista .agd-item', { hasText: 'Ana' }).click();
    await page.locator('.agd-modal button', { hasText: 'Editar' }).click();
    await page.fill('#agdf-end-cidade', '');
    await page.click('#agdf-salvar');
    await expect(page.locator('#sc-modal-msg')).toHaveText('Informe a cidade.');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#agdf-end-cidade')).toBeFocused();
    expect((await ler(page, 'sc_ped'))[0].inst_cidade).toBe('Curitiba');
});

test('medicao: cidade e UF aparecem no cartao e nos detalhes; editar sem cidade bloqueia', async ({ page }) => {
    const med = { id: 5, clienteId: 1, clienteNome: 'Ana', clienteTel: '1', rua: 'Rua X', numero: '10', cidade: 'Curitiba', uf: 'PR', endereco: 'Rua X, 10', data: '2027-01-15', hora: '09:00', duracao: 60, status: 'Agendado', usuario_id: 1 };
    await entrar(page, BASE, { sc_cli: [{ id: 1, nome: 'Ana', tel: '1', end: 'Rua X, 10', cidade: 'Curitiba' }], sc_med: [med] });
    await page.goto(BASE + '/pcp.html?view=medicoes');
    await expect(page.locator('#med-pend-lista')).toContainText('Curitiba - PR');
    await page.locator('#med-pend-lista .agd-item', { hasText: 'Ana' }).click();
    await expect(page.locator('.agd-modal')).toContainText('Curitiba - PR');
    await page.locator('.agd-modal button', { hasText: 'Editar' }).click();
    await page.fill('#agdf-end-cidade', '');
    await page.click('#agdf-salvar');
    await expect(page.locator('#sc-modal-msg')).toHaveText('Informe a cidade.');
});

// Desativado: anexo manual saiu do pedido (NFS-e pelo Emissor Nacional)
test.skip('Emitir nota: tomador vem com rua, numero, complemento, bairro, cidade, UF, CEP e e-mail do cliente; fallback na instalacao', async ({ page }) => {
    await page.clock.setFixedTime(HOJE);
    const CLI = [
        { id: 1, nome: 'Maria da Silva', cpf: '123.456.789-09', rua: 'Rua A', numero: '10', complemento: 'apto 3', bairro: 'Centro', cidade: 'Campinas', uf: 'SP', cep: '13000-000', email: 'maria@x.com' },
        { id: 2, nome: 'Joao Antigo', cpf: '529.982.247-25', email: 'j@x.com' },
    ];
    const PED = [
        { id: 26401, clienteId: 1, clienteNome: 'Maria da Silva', status: 'Medição', valor: 3450, amb: 'Sala' },
        { id: 26402, clienteId: 2, clienteNome: 'Joao Antigo', status: 'Medição', valor: 1000, amb: 'Sala', inst_rua: 'Av. Obra', inst_numero: '99', inst_bairro: 'Vila', inst_cidade: 'Londrina', inst_uf: 'PR', inst_cep: '86000-000' },
    ];
    await entrar(page, BASE, { sc_ped: PED, sc_cli: CLI, sc_empresa: { razao_social: 'X Ltda', cnpj: '12.345.678/0001-95' } });
    await page.goto(BASE + '/pedidos.html');
    const abrirEmitir = async id => {
        await page.locator(`button[aria-label="Ações do pedido #${id}"]`).click();
        await page.locator('#menu-acoes-flutuante .menu-acoes-item', { hasText: 'Notas fiscais' }).click();
        await page.locator('#nf-btn-emitir').click();
        await expect(page.locator('#nf-emitir')).toBeVisible();
    };
    await abrirEmitir(26401);
    await expect(page.locator('#nf-tom-rua')).toHaveValue('Rua A');
    await expect(page.locator('#nf-tom-numero')).toHaveValue('10');
    await expect(page.locator('#nf-tom-complemento')).toHaveValue('apto 3');
    await expect(page.locator('#nf-tom-bairro')).toHaveValue('Centro');
    await expect(page.locator('#nf-tom-cidade')).toHaveValue('Campinas');
    await expect(page.locator('#nf-tom-uf')).toHaveValue('SP');
    await expect(page.locator('#nf-tom-cep')).toHaveValue('13000000');
    await expect(page.locator('#nf-tom-email')).toHaveValue('maria@x.com');
    await page.evaluate(() => document.querySelectorAll('.nf-overlay, #nf-janela').forEach(e => e.remove()));
    await abrirEmitir(26402);
    await expect(page.locator('#nf-tom-rua')).toHaveValue('Av. Obra');
    await expect(page.locator('#nf-tom-numero')).toHaveValue('99');
    await expect(page.locator('#nf-tom-bairro')).toHaveValue('Vila');
    await expect(page.locator('#nf-tom-cidade')).toHaveValue('Londrina');
    await expect(page.locator('#nf-tom-uf')).toHaveValue('PR');
    await expect(page.locator('#nf-tom-cep')).toHaveValue('86000000');
});

test('reagendar sem cidade pede a cidade (obrigatoria) e grava; com cidade nada muda', async ({ page }) => {
    const ped = { id: 26200, clienteId: 1, clienteNome: 'Ana', status: 'Pronto p/ Instalação', inst_agendado: true, data_entrega: '2027-01-12', inst_hora: '10:00', inst_duracao: 60, usuario_instalacao_id: 1, valor: 900, amb: 'Sala', inst_rua: 'Rua Y', inst_numero: '2' };
    const med = (id, cidade) => ({ id, clienteId: 1, clienteNome: 'Ana', clienteTel: '1', endereco: 'Rua X, 10', ...(cidade ? { cidade } : {}), data: '2027-01-15', hora: '09:00', duracao: 60, status: 'Agendado', usuario_id: 1 });
    await entrar(page, BASE, { sc_cli: [{ id: 1, nome: 'Ana', tel: '1', end: 'Rua X, 10' }], sc_ped: [ped], sc_med: [med(5), med(6, 'Curitiba')] });
    await page.goto(BASE + '/pcp.html?view=medicoes');
    await page.evaluate(() => reagendarMedicao(6));
    await expect(page.locator('#agdf-cid')).toHaveCount(0);
    await page.evaluate(() => fecharModalAgenda());
    await page.evaluate(() => reagendarMedicao(5));
    await page.fill('#agdf-data', '2027-01-20');
    await page.click('#agdf-salvar');
    await expect(page.locator('#sc-modal-msg')).toHaveText('Informe a cidade.');
    await page.locator('#sc-modal-ok').click();
    await expect(page.locator('#agdf-cid')).toBeFocused();
    expect((await ler(page, 'sc_med')).find(m => m.id === 5).data).toBe('2027-01-15');
    await page.fill('#agdf-cid', 'Pinhais');
    await page.click('#agdf-salvar');
    await expect.poll(async () => (await ler(page, 'sc_med')).find(m => m.id === 5).cidade).toBe('Pinhais');
    await page.goto(BASE + '/pcp.html?view=agenda');
    await page.evaluate(() => reagendarInstalacao(26200));
    await page.click('#agdf-salvar');
    await expect(page.locator('#sc-modal-msg')).toHaveText('Informe a cidade.');
    await page.locator('#sc-modal-ok').click();
    await page.fill('#agdf-cid', 'Colombo');
    await page.click('#agdf-salvar');
    await expect.poll(async () => (await ler(page, 'sc_ped'))[0].inst_cidade).toBe('Colombo');
});

test('Cidade tem marcador de obrigatorio e Escape no documento fecha so o documento', async ({ page }) => {
    await entrar(page, BASE, {});
    await page.goto(BASE + '/clientes.html');
    await expect(page.locator('label[for="cli-cidade"] span')).toHaveText('*');
    await abrirDre(page);
    await page.locator('#dre-btn-relatorios').click();
    await page.locator('#dre-rel-imprimir').click();
    await expect(page.locator('#doc-modal-overlay')).toHaveClass(/active/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#doc-modal-overlay')).not.toHaveClass(/active/);
    await expect(page.locator('#dre-rel-overlay')).toBeVisible();
});
