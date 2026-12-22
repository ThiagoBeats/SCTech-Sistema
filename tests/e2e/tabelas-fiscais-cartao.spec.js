// Configurar NF-e > cartao "Tabelas fiscais": lista as 29 tabelas oficiais (fonte, versao, datas, total) e avisa quando a versao do sistema
// tem tabelas com mais de 90 dias. Lista e aviso vem de _metas.js (nao dependem de carregar as tabelas). Sem rede real.
const { test, expect } = require('@playwright/test');
const path = require('path');
const { entrar } = require('./ajuda.js');

const BASE = process.env.BASE || 'http://localhost:8131';
const RAIZ = path.resolve(__dirname, '..', '..');
const geradoEm = nome => require(path.join(RAIZ, 'js', 'tabelas-fiscais', nome + '.js')).meta.gerado_em;
const maisDias = (iso, dias) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d + dias, 10, 0, 0); };
const dataBr = iso => iso.split('-').reverse().join('/');

const EMPRESA = {
    razao_social: 'EMPRESA TESTE LTDA', cnpj: '11.222.333/0001-81', cep: '80020310', logradouro: 'RUA XV', numero: '100', bairro: 'CENTRO',
    cidade: 'Curitiba', uf: 'PR', municipio_ibge: '4106902', inscricao_estadual: 'ISENTO', regime: 'simples'
};

async function abrirCartao(page, relogio) {
    await page.route('https://publica.cnpj.ws/**', r => r.abort());
    await page.route('https://viacep.com.br/**', r => r.abort());
    await page.route('https://brasilapi.com.br/**', r => r.abort());
    await page.clock.setFixedTime(relogio);
    await entrar(page, BASE, { sc_empresa: EMPRESA });
    await page.goto(BASE + '/empresa.html#fiscal');
    await page.locator('#fis-abrir-nfe').click();
    await expect(page.locator('#fis-nfe')).toBeVisible();
}

test('cartao mostra as 29 tabelas com fonte, versao, datas e total', async ({ page }) => {
    await abrirCartao(page, maisDias(geradoEm('ncm'), 1));
    const linhas = page.locator('#nfe-tabelas-lista tbody tr');
    await expect(linhas).toHaveCount(29);
    for (const nome of ['ncm', 'cfop', 'tpag', 'cclasstrib', 'municipios']) {
        const meta = require(path.join(RAIZ, 'js', 'tabelas-fiscais', nome + '.js')).meta;
        const l = page.locator('#nfe-tabelas-lista tr[data-tabela="' + nome + '"]');
        await expect(l).toContainText(meta.titulo);
        await expect(l).toContainText(meta.ato_ou_versao);
        await expect(l).toContainText(dataBr(meta.gerado_em));
        await expect(l).toContainText(meta.total + ' códigos');
        const a = l.locator('a');
        await expect(a).toHaveAttribute('href', meta.url);
        await expect(a).toHaveAttribute('target', '_blank');
        await expect(a).toHaveAttribute('rel', 'noopener');
    }
    const totais = await linhas.evaluateAll(trs => trs.map(tr => parseInt(tr.lastElementChild.textContent, 10)));
    expect(totais.every(n => n > 0)).toBe(true);
    await expect(page.locator('#nfe-tabelas-aviso')).toHaveText('');
});

test('aviso de tabela antiga: 91 dias avisa, 89 nao', async ({ page }) => {
    const antiga = ['ncm', 'cclasstrib'].map(geradoEm).sort()[0];
    await abrirCartao(page, maisDias(antiga, 91));
    const aviso = 'Esta versão do sistema tem tabelas de ' + dataBr(antiga) + '. Atualize o sistema.';
    await expect(page.locator('#nfe-tabelas-aviso')).toHaveText(aviso);   // sem abrir a lista
    await page.locator('#fis-voltar-nfe').click();
    await expect(page.locator('#fis-aviso-tabelas')).toHaveText(aviso);   // e na tela inicial dos cartoes
});

test('sem aviso com 89 dias', async ({ page }) => {
    const antiga = ['ncm', 'cclasstrib'].map(geradoEm).sort()[0];
    await abrirCartao(page, maisDias(antiga, 89));
    await expect(page.locator('#nfe-tabelas-lista tbody tr')).toHaveCount(29);
    await expect(page.locator('#nfe-tabelas-aviso')).toHaveText('');
});
