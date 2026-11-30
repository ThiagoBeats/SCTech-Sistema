// Entrega 3 do pacote: o cadastro do cliente e a fonte unica. Mudou nome/telefone/e-mail/documento em
// Clientes ou no agendamento, o resto do sistema acompanha; o endereco de obra fica so no agendamento.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const HOJE = new Date(2026, 10, 24, 10, 0, 0);
const lerLS = (page, k) => page.evaluate(c => JSON.parse(localStorage.getItem(c)), k);

const CASA = { cep: '80020310', rua: 'Rua XV', numero: '100', complemento: '', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR' };
const OBRA = { cep: '', rua: 'Rua da Obra', numero: '5', complemento: '', bairro: 'Batel', cidade: 'Curitiba', uf: 'PR' };
const CLI = () => [
    { id: 1, nome: 'Maria Souza', tel: '(41) 99999-1111', email: 'maria@x.com', cpf: '', end: 'Rua XV, 100, Centro', ...CASA },
    { id: 2, nome: 'Pedro Alves', tel: '(41) 98888-0000', email: '', cpf: '', end: 'Rua B, 2', cidade: 'Curitiba' }
];
const med = o => ({ id: 101, clienteId: 1, clienteNome: 'Maria Souza', clienteTel: '(41) 99999-1111', ...CASA, endereco: 'Rua XV, 100, Centro',
    data: '2026-12-02', hora: '', duracao: 60, status: 'Agendado', ...o });
const instDe = p => ({ inst_cep: p.cep, inst_rua: p.rua, inst_numero: p.numero, inst_complemento: p.complemento, inst_bairro: p.bairro,
    inst_cidade: p.cidade, inst_uf: p.uf, inst_endereco: [p.rua, p.numero, p.bairro].filter(Boolean).join(', ') });
const ped = o => ({ id: 26201, clienteId: 1, clienteNome: 'Maria Souza', status: 'Pronto p/ Instalação', valor: 900, amb: 'Sala', inst_agendado: true,
    data_entrega: '2026-12-03', inst_hora: '10:00', inst_duracao: 60, usuario_instalacao_id: 1, ...instDe(CASA), ...o });
const CRS = () => [
    { id: 1, pedido_id: 26201, cliente_id: 1, cliente_nome: 'Maria Souza', descricao: 'Entrada', valor: 300, data_vencimento: '2026-12-10', status: 'Pendente' },
    { id: 2, pedido_id: 26201, cliente_id: 1, cliente_nome: 'Maria Souza', descricao: 'Sinal', valor: 100, data_vencimento: '2026-11-01', data_pagamento: '2026-11-01', status: 'Pago' }
];
const NF = () => [{ id: 1, pedido_id: 26201, cliente_id: 1, status: 'autorizada', tomador_nome: 'Maria Souza', dados: { tomador: { nome: 'Maria Souza', doc: '' } } }];

async function abrir(page, pagina, dados) {
    await page.clock.setFixedTime(HOJE);
    await entrar(page, BASE, { sc_cli: CLI(), sc_med: [med()], sc_ped: [ped()], sc_cr: CRS(), sc_nf: NF(), ...(dados || {}) });
    await page.goto(BASE + '/' + pagina);
}
async function editarClienteTela(page, id, campos) {
    await page.evaluate(i => editarCliente(i), id);
    for (const [sel, v] of Object.entries(campos)) await page.fill(sel, v);
    await Promise.all([page.waitForNavigation(), page.click('#cli-btn-salvar')]);
}

test('telefone mudado na edicao da medicao vai ao cadastro e as outras medicoes do cliente acompanham', async ({ page }) => {
    await abrir(page, 'pcp.html?view=medicoes', { sc_med: [med(), med({ id: 102, data: '2026-12-04' }), med({ id: 103, clienteId: 2, clienteNome: 'Pedro Alves', clienteTel: '(41) 98888-0000' })] });
    await page.evaluate(() => editarMedicao(101));
    await page.fill('#agdf-tel', '(41) 97777-3333');
    await page.click('#agdf-salvar');
    await expect.poll(async () => (await lerLS(page, 'sc_cli')).find(c => c.id === 1).tel).toBe('(41) 97777-3333');
    const meds = await lerLS(page, 'sc_med');
    expect(meds.find(m => m.id === 101).clienteTel).toBe('(41) 97777-3333');
    expect(meds.find(m => m.id === 102).clienteTel).toBe('(41) 97777-3333');
    expect(meds.find(m => m.id === 103).clienteTel).toBe('(41) 98888-0000');
    const c = (await lerLS(page, 'sc_cli')).find(x => x.id === 1);
    expect(c.historico.at(-1)).toMatchObject({ acao: 'editado', detalhe: 'Telefone alterado na medição #101' });
    expect(c.rua).toBe('Rua XV');   // o endereco nao mudou
    await page.goto(BASE + '/clientes.html');
    await expect(page.locator('#tb-clientes tr', { hasText: 'Maria Souza' })).toContainText('(41) 97777-3333');
});

test('nome e e-mail mudados em Clientes chegam a medicao, ao pedido e a conta em aberto; o que ja foi emitido fica', async ({ page }) => {
    await abrir(page, 'clientes.html');
    await editarClienteTela(page, 1, { '#cli-nome': 'Maria Souza Lima', '#cli-email': 'nova@x.com' });
    const meds = await lerLS(page, 'sc_med'), peds = await lerLS(page, 'sc_ped'), crs = await lerLS(page, 'sc_cr'), nfs = await lerLS(page, 'sc_nf');
    const cli = (await lerLS(page, 'sc_cli')).find(c => c.id === 1);
    expect(cli.email).toBe('nova@x.com');
    expect(cli.historico.at(-1).detalhe).toBe('Nome e E-mail alterados em Clientes');
    expect(meds[0].clienteNome).toBe('Maria Souza Lima');
    expect(peds[0].clienteNome).toBe('Maria Souza Lima');
    expect(crs.find(c => c.id === 1).cliente_nome).toBe('Maria Souza Lima');
    expect(crs.find(c => c.id === 2).cliente_nome).toBe('Maria Souza');           // ja paga: nome historico
    expect(nfs[0].tomador_nome).toBe('Maria Souza');                              // nota emitida
    expect(nfs[0].dados.tomador.nome).toBe('Maria Souza');
    expect((await lerLS(page, 'sc_cli')).find(c => c.id === 2).nome).toBe('Pedro Alves');
});

test('endereco do cliente muda: medicao e instalacao pendentes com o endereco antigo mudam; obra, realizada e cancelada nao', async ({ page }) => {
    await abrir(page, 'clientes.html', {
        sc_med: [med(), med({ id: 102, ...OBRA, endereco: 'Rua da Obra, 5, Batel' }), med({ id: 103, status: 'Realizado' }), med({ id: 104, status: 'Cancelado' })],
        sc_ped: [ped(), ped({ id: 26202, ...instDe(OBRA) }), ped({ id: 26203, status: 'Instalado' }), ped({ id: 26204, status: 'Aguardando Financeiro' })]
    });
    await editarClienteTela(page, 1, { '#cli-rua': 'Av. Nova', '#cli-numero': '9' });
    const meds = await lerLS(page, 'sc_med'), peds = await lerLS(page, 'sc_ped');
    const m = id => meds.find(x => x.id === id), p = id => peds.find(x => x.id === id);
    expect(m(101)).toMatchObject({ rua: 'Av. Nova', numero: '9', endereco: 'Av. Nova, 9, Centro' });
    expect(m(102).rua).toBe('Rua da Obra');
    expect(m(103).rua).toBe('Rua XV');
    expect(m(104).rua).toBe('Rua XV');
    expect(p(26201)).toMatchObject({ inst_rua: 'Av. Nova', inst_numero: '9' });
    expect(p(26202).inst_rua).toBe('Rua da Obra');
    expect(p(26203).inst_rua).toBe('Rua XV');
    expect(p(26204).inst_rua).toBe('Rua XV');
    const cli = (await lerLS(page, 'sc_cli')).find(c => c.id === 1);
    expect(cli.historico.at(-1).detalhe).toBe('Endereço alterado em Clientes');
});

test('editar a medicao: endereco igual ao do cliente volta ao cadastro; endereco de obra fica so no agendamento', async ({ page }) => {
    await abrir(page, 'pcp.html?view=medicoes', { sc_med: [med(), med({ id: 102, ...OBRA, endereco: 'Rua da Obra, 5, Batel', data: '2026-12-05' })] });
    await page.evaluate(() => editarMedicao(102));
    await page.fill('#agdf-end-rua', 'Rua da Obra Nova');
    await page.click('#agdf-salvar');
    await expect.poll(async () => (await lerLS(page, 'sc_med')).find(m => m.id === 102).rua).toBe('Rua da Obra Nova');
    expect((await lerLS(page, 'sc_cli')).find(c => c.id === 1).rua).toBe('Rua XV');
    await page.evaluate(() => editarMedicao(101));
    await page.fill('#agdf-end-rua', 'Av. Nova');
    await page.click('#agdf-salvar');
    await expect(page.locator('#sc-modal-msg')).toContainText('Este é o novo endereço do cliente?');
    await page.click('#sc-modal-ok');
    await expect.poll(async () => (await lerLS(page, 'sc_cli')).find(c => c.id === 1).rua).toBe('Av. Nova');
    expect((await lerLS(page, 'sc_med')).find(m => m.id === 102).rua).toBe('Rua da Obra Nova');
});

test('editar a instalacao: endereco igual ao do cliente volta ao cadastro e segue para a medicao pendente', async ({ page }) => {
    await abrir(page, 'pcp.html?view=agenda');
    await page.evaluate(() => editarInstalacao(26201));
    await page.fill('#agdf-end-rua', 'Av. Nova');
    await page.click('#agdf-salvar');
    await expect(page.locator('#sc-modal-msg')).toContainText('Este é o novo endereço do cliente?');
    await page.click('#sc-modal-ok');
    await expect.poll(async () => (await lerLS(page, 'sc_cli')).find(c => c.id === 1).rua).toBe('Av. Nova');
    expect((await lerLS(page, 'sc_med'))[0].rua).toBe('Av. Nova');
    expect((await lerLS(page, 'sc_ped'))[0].inst_rua).toBe('Av. Nova');
    expect((await lerLS(page, 'sc_cli')).find(c => c.id === 1).historico.at(-1).detalhe).toBe('Endereço alterado na instalação do pedido #26201');
});

test('registro antigo so com nome: casa por nome e telefone antigos; com outro telefone nao mexe', async ({ page }) => {
    await abrir(page, 'clientes.html', {
        sc_med: [{ id: 201, clienteNome: 'Maria Souza', clienteTel: '41999991111', endereco: 'Rua XV, 100, Centro', cidade: 'Curitiba', data: '2026-12-02', status: 'Agendado' },
            { id: 202, clienteNome: 'Maria Souza', clienteTel: '41955550000', endereco: 'Outra, 1', cidade: 'Curitiba', data: '2026-12-02', status: 'Agendado' }]
    });
    await editarClienteTela(page, 1, { '#cli-tel': '(41) 90000-1234' });
    const meds = await lerLS(page, 'sc_med');
    expect(meds.find(m => m.id === 201)).toMatchObject({ clienteTel: '(41) 90000-1234', clienteId: 1 });
    expect(meds.find(m => m.id === 202).clienteTel).toBe('41955550000');
});

test('sem nenhuma mudanca de contato o editar do cliente nao mexe nos outros registros', async ({ page }) => {
    await abrir(page, 'clientes.html');
    const antes = JSON.stringify([await lerLS(page, 'sc_med'), await lerLS(page, 'sc_ped'), await lerLS(page, 'sc_cr')]);
    await editarClienteTela(page, 1, { '#cli-numero': '100' });
    expect(JSON.stringify([await lerLS(page, 'sc_med'), await lerLS(page, 'sc_ped'), await lerLS(page, 'sc_cr')])).toBe(antes);
    expect((await lerLS(page, 'sc_cli')).find(c => c.id === 1).historico).toBeUndefined();
});

test('editar a medicao para outro endereco e responder "so desta obra": cadastro e outros agendamentos nao mudam', async ({ page }) => {
    await abrir(page, 'pcp.html?view=medicoes', { sc_med: [med(), med({ id: 102, data: '2026-12-05' })] });
    await page.evaluate(() => editarMedicao(101));
    await page.fill('#agdf-end-rua', 'Rua da Obra B');
    await page.click('#agdf-salvar');
    await expect(page.locator('#sc-modal-msg')).toContainText('Este é o novo endereço do cliente?');
    await page.click('#sc-modal-cancel');
    await expect.poll(async () => (await lerLS(page, 'sc_med')).find(m => m.id === 101).rua).toBe('Rua da Obra B');
    expect((await lerLS(page, 'sc_med')).find(m => m.id === 102).rua).toBe('Rua XV');
    const c = (await lerLS(page, 'sc_cli')).find(x => x.id === 1);
    expect(c.rua).toBe('Rua XV');
    expect(c.historico).toBeUndefined();
});

test('editar a instalacao para outra obra e responder "so desta obra": so o pedido muda', async ({ page }) => {
    await abrir(page, 'pcp.html?view=agenda');
    await page.evaluate(() => editarInstalacao(26201));
    await page.fill('#agdf-end-rua', 'Rua da Obra B');
    await page.click('#agdf-salvar');
    await page.click('#sc-modal-cancel');
    await expect.poll(async () => (await lerLS(page, 'sc_ped'))[0].inst_rua).toBe('Rua da Obra B');
    expect((await lerLS(page, 'sc_cli')).find(c => c.id === 1).rua).toBe('Rua XV');
    expect((await lerLS(page, 'sc_med'))[0].rua).toBe('Rua XV');
});

test('telefone apagado na edicao da medicao nao apaga o do cadastro; telefone novo vai formatado', async ({ page }) => {
    await abrir(page, 'pcp.html?view=medicoes');
    await page.evaluate(() => editarMedicao(101));
    await page.fill('#agdf-tel', '');
    await page.click('#agdf-salvar');
    await expect.poll(async () => (await lerLS(page, 'sc_med'))[0].clienteTel).toBe('');
    expect((await lerLS(page, 'sc_cli')).find(c => c.id === 1).tel).toBe('(41) 99999-1111');
    await page.evaluate(() => editarMedicao(101));
    await page.fill('#agdf-tel', '41977773333');
    await page.click('#agdf-salvar');
    await expect.poll(async () => (await lerLS(page, 'sc_cli')).find(c => c.id === 1).tel).toBe('(41) 97777-3333');
});
