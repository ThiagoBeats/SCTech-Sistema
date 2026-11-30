// D5: a copia de seguranca leva usuarios, papeis e numeracao; o proximo numero
// de pedido (venda e compra) nunca repete um que ja existe.
const { test, expect } = require('@playwright/test');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8211';
const YY = String(new Date().getFullYear()).slice(-2);
const ID1 = parseInt(YY + '001');
const importar = async (page, dados, { semEspera = false } = {}) => {
    await page.evaluate(() => { window.__marca = 1; });
    await page.evaluate(json =>
        importarDados({ target: { files: [new File([json], 'b.json')], value: '' } }), JSON.stringify(dados));
    await page.locator('#sc-modal-ok').click();   // confirma "Importar"
    // a importacao grava, espera o IndexedDB e so entao recarrega: espera a recarga terminar (marca some) antes de seguir
    if (semEspera) return;   // ha um aviso extra a confirmar antes da recarga
    await expect.poll(() => page.evaluate(() => window.__marca).catch(() => 'navegando')).toBeUndefined();
    await page.waitForLoadState('load');
};

test('exportar, limpar e importar: o usuario extra entra e os numeros nao repetem', async ({ page }) => {
    await entrar(page, BASE, {
        sc_ped: [{ id: ID1, status: 'Orçamento', cliente: 'A', itens: [] }],
        sc_pc: [{ id: ID1, status: 'Rascunho', itens: [] }],
    });
    await page.goto(BASE + '/index.html');
    const backup = await page.evaluate(async () => {
        const h = await hashSenha('joao1234');
        db.usuarios.push({ id: 2, nome: 'Joao', email: 'joao@sctech.local', papel_id: 1, ativo: true, permissoes_extras: {}, senha_hash: h, preferencias: { tema: 'dark' } });
        syncDB();
        localStorage.setItem('sc_ped_seq', '1');
        localStorage.setItem('sc_pc_seq', '1');
        return JSON.parse(JSON.stringify(_dadosExportacao(false)));
    });
    expect(backup.usuarios.map(u => u.email)).toContain('joao@sctech.local');
    expect(backup.papeis.length).toBeGreaterThan(0);
    expect(backup.ped_seq).toBe(1);
    expect(JSON.stringify(backup)).not.toContain('sc_user');

    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    await importar(page, backup);
    await page.waitForURL(/index\.html/);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sc_ped')).catch(() => 'navegando')).toContain(String(ID1));

    // a sessao de quem importou continua valida
    await page.goto(BASE + '/index.html');
    await expect(page).toHaveURL(/index\.html/);
    expect(await page.evaluate(() => getUsuarioLogado() && getUsuarioLogado().email)).toBe('teste@sctech.local');

    // numeros novos nao repetem
    const nums = await page.evaluate(() => [gerarNumeroPedido(), gerarNumeroPedidoCompra()]);
    expect(nums).toEqual([ID1 + 1, ID1 + 1]);

    // o usuario extra entra pelo formulario de login
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(BASE + '/login.html');
    await page.fill('#login-usuario', 'joao@sctech.local');
    await page.fill('#login-senha', 'joao1234');
    await page.locator('#login-senha').press('Enter');
    await page.waitForURL(/index\.html/);
    expect(await page.evaluate(() => getUsuarioLogado().nome)).toBe('Joao');
    expect(await page.evaluate(() => getUsuarioLogado().preferencias)).toEqual({ tema: 'dark' });
});

test('backup antigo (sem usuarios nem contador): importa, usuarios ficam e numeros nao repetem', async ({ page }) => {
    await entrar(page, BASE, { sc_ped_seq: 0 });
    await page.goto(BASE + '/index.html');
    await importar(page, {
        clientes: [], catalogo: [],
        pedidos: [{ id: ID1, status: 'Orçamento', itens: [] }, { id: parseInt(YY + '002'), status: 'Orçamento', itens: [] }],
        pedidos_compra: [{ id: ID1, itens: [] }, { id: parseInt(YY + '005'), itens: [] }],
    });
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped') || '[]').length).catch(() => 'navegando')).toBe(2);
    await page.goto(BASE + '/index.html');
    expect(await page.evaluate(() => getUsuarioLogado().email)).toBe('teste@sctech.local');
    const nums = await page.evaluate(() => [gerarNumeroPedido(), gerarNumeroPedidoCompra()]);
    expect(nums).toEqual([parseInt(YY + '003'), parseInt(YY + '006')]);
});

const CFG = {
    sc_doc_layouts: JSON.stringify({ marca: 'teste-layout' }),
    sc_agd_cfg: JSON.stringify({ inicio: '07:00', fim: '19:00' }),
    sc_alertas_cfg: JSON.stringify({ tecido_minimo: 7 }),
};

test('layout dos documentos, agenda e alertas voltam depois de exportar, limpar e importar', async ({ page }) => {
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    const backup = await page.evaluate(cfg => {
        Object.entries(cfg).forEach(([k, v]) => localStorage.setItem(k, v));
        return JSON.parse(JSON.stringify(_dadosExportacao(false)));
    }, CFG);
    expect(backup.config_ls).toMatchObject(CFG);
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    await importar(page, backup);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sc_agd_cfg')).catch(() => 'navegando')).toBe(CFG.sc_agd_cfg);
    expect(await avaliarEstavel(page, () => [localStorage.getItem('sc_doc_layouts'), localStorage.getItem('sc_alertas_cfg')]))
        .toEqual([CFG.sc_doc_layouts, CFG.sc_alertas_cfg]);
});

test('backup antigo (sem config_ls) nao apaga as configuracoes atuais', async ({ page }) => {
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    await page.evaluate(cfg => Object.entries(cfg).forEach(([k, v]) => localStorage.setItem(k, v)), CFG);
    await importar(page, { clientes: [], catalogo: [], pedidos: [{ id: ID1, status: 'Orçamento', itens: [] }] });
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('sc_ped') || '[]').length).catch(() => 'navegando')).toBe(1);
    expect(await avaliarEstavel(page, () => ['sc_doc_layouts', 'sc_agd_cfg', 'sc_alertas_cfg'].map(k => localStorage.getItem(k))))
        .toEqual([CFG.sc_doc_layouts, CFG.sc_agd_cfg, CFG.sc_alertas_cfg]);
});

// page.evaluate que tolera a recarga que a importacao dispara depois de gravar.
const avaliarEstavel = async (page, fn) => {
    for (let i = 0; i < 20; i++) {
        try { return await page.evaluate(fn); }
        catch (e) { if (!/context was destroyed|navigation/i.test(e.message)) throw e; await page.waitForLoadState('load'); }
    }
};
const U = (id, email, extra) => Object.assign({ id, nome: email, email, papel_id: 1, ativo: true, permissoes_extras: {}, senha_hash: 'x' }, extra || {});
const usuariosPapeis = async page => {   // tolera a recarga que a importacao dispara depois de gravar
    for (let i = 0; i < 20; i++) {
        try { return await page.evaluate(() => ({ u: JSON.parse(localStorage.getItem('sc_usr')), p: JSON.parse(localStorage.getItem('sc_pap')), s: sessionStorage.getItem('sc_user') })); }
        catch (e) { if (!/context was destroyed|navigation/i.test(e.message)) throw e; await page.waitForLoadState('load'); }
    }
};
const base = { clientes: [], catalogo: [], pedidos: [] };

test('backup de outra instalacao: a sessao antiga nao vira outro usuario, vai para o login', async ({ page }) => {
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    await importar(page, Object.assign({}, base, { usuarios: [U(1, 'outro@x.com'), U(2, 'dois@x.com')] }));
    await page.waitForURL(/login\.html/);
    expect(await page.evaluate(() => sessionStorage.getItem('sc_user'))).toBeNull();
});

test('backup sem administrador ativo: quem importou (inativo no arquivo) vira administrador ativo', async ({ page }) => {
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    await importar(page, Object.assign({}, base, { usuarios: [U(5, 'teste@sctech.local', { ativo: false, papel_id: 3 }), U(6, 'v@x.com', { papel_id: 3 })] }));
    await page.waitForURL(/index\.html/);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sc_usr')).catch(() => 'navegando')).toContain('"v@x.com"');
    const r = await usuariosPapeis(page);
    const eu = r.u.find(x => x.email === 'teste@sctech.local');
    expect(eu.ativo).toBe(true);
    expect(r.p.find(p => p.id === eu.papel_id).nome).toBe('Administrador');
    expect(JSON.parse(r.s).id).toBe(5);
});

test('backup sem o importador e sem papel Administrador: importador entra como administrador com papel existente', async ({ page }) => {
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    await importar(page, Object.assign({}, base, {
        usuarios: [U(1, 'v@x.com', { papel_id: 3 })],
        papeis: [{ id: 3, nome: 'Vendedor/Atendimento', permissoes: {} }],
    }));
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sc_usr')).catch(() => 'navegando')).toContain('"v@x.com"');
    const r = await usuariosPapeis(page);
    const eu = r.u.find(x => x.email === 'teste@sctech.local');
    expect(eu.id).not.toBe(1);
    expect(eu.ativo).toBe(true);
    expect(r.p.find(p => p.id === eu.papel_id).nome).toBe('Administrador');
    expect(JSON.parse(r.s).id).toBe(eu.id);
});

test('usuarios sem papeis no arquivo: todo usuario fica com um papel que existe', async ({ page }) => {
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    await importar(page, Object.assign({}, base, { usuarios: [U(1, 'teste@sctech.local'), U(2, 'a@x.com', { papel_id: 99 }), U(3, 'b@x.com', { papel_id: 6 })] }));
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sc_usr')).catch(() => 'navegando')).toContain('"a@x.com"');
    const r = await usuariosPapeis(page);
    r.u.forEach(u => expect(r.p.some(p => p.id === u.papel_id), u.email).toBe(true));
    expect(r.u.find(u => u.email === 'a@x.com').papel_id).toBe(3);
    expect(r.u.find(u => u.email === 'b@x.com').papel_id).toBe(6);
});

// Revisao final: a aba Backup tambem e do Gerente/Financeiro, mas usuarios e papeis
// (com as senhas em hash) so saem e entram pelo Administrador.
const GERENTE = { sc_usr: [{ id: 1, nome: 'Teste', email: 'teste@sctech.local', papel_id: 6, ativo: true, permissoes_extras: {}, senha_hash: '' }] };

test('Gerente exporta: o arquivo nao leva usuarios nem papeis', async ({ page }) => {
    await entrar(page, BASE, GERENTE);
    await page.goto(BASE + '/index.html');
    const backup = await page.evaluate(() => JSON.parse(JSON.stringify(_dadosExportacao(false))));
    expect(backup.clientes).toBeDefined();
    expect(backup.usuarios).toBeUndefined();
    expect(backup.papeis).toBeUndefined();
});

test('Gerente importa backup com usuarios: usuarios e papeis ficam, ninguem vira administrador', async ({ page }) => {
    await entrar(page, BASE, GERENTE);
    await page.goto(BASE + '/index.html');
    const antes = await usuariosPapeis(page);
    await importar(page, Object.assign({}, base, {
        clientes: [{ id: 77, nome: 'Cliente do backup' }],
        usuarios: [U(1, 'teste@sctech.local', { papel_id: 3 }), U(2, 'intruso@x.com', { papel_id: 3 })],
        papeis: [{ id: 3, nome: 'Vendedor/Atendimento', permissoes: {} }],
    }), { semEspera: true });
    await expect(page.locator('#sc-modal-msg')).toHaveText('Dados importados. Usuários e acessos não foram importados: só o Administrador importa usuários.');
    await page.locator('#sc-modal-ok').click();
    await page.waitForURL(/index\.html/);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('sc_cli')).catch(() => 'navegando')).toContain('Cliente do backup');
    const r = await usuariosPapeis(page);
    expect(r.u).toEqual(antes.u);
    expect(r.p).toEqual(antes.p);
    expect(JSON.parse(r.s).id).toBe(1);
    expect(await page.evaluate(() => getUsuarioLogado().papel_id)).toBe(6);
});

test('sessao de outra aba nao vira outro usuario: e-mail diferente do da sessao vai para o login', async ({ page }) => {
    await entrar(page, BASE, {});
    await page.goto(BASE + '/index.html');
    await page.evaluate(() => {
        const u = JSON.parse(localStorage.getItem('sc_usr'));
        u[0].email = 'outro@x.com';
        localStorage.setItem('sc_usr', JSON.stringify(u));
    });
    await page.goto(BASE + '/pcp.html');
    await page.waitForURL(/login\.html/);
    expect(await page.evaluate(() => sessionStorage.getItem('sc_user'))).toBeNull();
});
