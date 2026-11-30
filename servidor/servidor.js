'use strict';
// Servidor local do SCTech (só módulos que já vêm com o Node; nada para instalar).
// Serve as páginas do sistema em http://localhost:<porta> e é a base para o que
// vier depois (emissão de notas com o certificado A1, etc.).
//
// Uso:  node servidor/servidor.js [--porta 3210] [--abrir]
//       (ou execute o Iniciar-SCTech.bat na pasta do sistema)

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { exec } = require('node:child_process');

const VERSAO = require('../package.json').version;
const RAIZ = path.resolve(__dirname, '..');
// IMPORTANTE: os dados do sistema ficam no navegador e são separados por endereço.
// Trocar a porta faz o navegador abrir o sistema "vazio" (os dados continuam na porta antiga).
const PORTA_PADRAO = 3210;

const TIPOS = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.pdf': 'application/pdf',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

// Só estas pastas (e os .html da raiz) são servidas; o resto (.git, tests, Docs,
// servidor, .superpowers...) nunca sai pelo navegador.
const PASTAS_PUBLICAS = ['css', 'js', 'images'];

// Converte o caminho pedido no arquivo em disco, ou null se não for permitido.
function resolverArquivo(caminhoUrl) {
    let p;
    try { p = decodeURIComponent(String(caminhoUrl || '/').split('?')[0].split('#')[0]); } catch (e) { return null; }
    if (p.includes('\0')) return null;
    p = p.replace(/\\/g, '/');
    if (p === '/' || p === '') p = '/index.html';
    const partes = p.split('/').filter(Boolean);
    if (!partes.length || partes.some(x => x === '..' || x === '.' || x.startsWith('.'))) return null;
    const ok = partes.length === 1
        ? /\.html$/i.test(partes[0])
        : PASTAS_PUBLICAS.includes(partes[0]);
    if (!ok) return null;
    const arquivo = path.resolve(RAIZ, ...partes);
    if (!arquivo.startsWith(RAIZ + path.sep)) return null;
    return arquivo;
}

function responder(res, status, corpo, tipo) {
    res.writeHead(status, { 'Content-Type': tipo || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(corpo);
}

function criarServidor() {
    return http.createServer((req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return responder(res, 405, 'Método não permitido');
        const caminho = String(req.url || '/').split('?')[0];
        if (caminho === '/api/status') {
            return responder(res, 200, JSON.stringify({ ok: true, sistema: 'SCTech', versao: VERSAO }), TIPOS['.json']);
        }
        const arquivo = resolverArquivo(req.url);
        if (!arquivo) return responder(res, 404, 'Não encontrado');
        fs.readFile(arquivo, (erro, dados) => {
            if (erro) return responder(res, 404, 'Não encontrado');
            const tipo = TIPOS[path.extname(arquivo).toLowerCase()] || 'application/octet-stream';
            // O sistema usa ?v= nos arquivos; sem cache evita tela velha depois de atualizar.
            res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
            res.end(req.method === 'HEAD' ? undefined : dados);
        });
    });
}

function lerArgs(argv) {
    const o = { porta: Number(process.env.PORTA) || PORTA_PADRAO, abrir: false };
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--abrir') o.abrir = true;
        else if (argv[i] === '--porta' && argv[i + 1]) o.porta = Number(argv[++i]) || o.porta;
    }
    return o;
}

function abrirNavegador(endereco) {
    const cmd = process.platform === 'win32' ? `start "" "${endereco}"`
        : process.platform === 'darwin' ? `open "${endereco}"` : `xdg-open "${endereco}"`;
    exec(cmd, () => { /* se não abrir, o endereço está escrito na janela */ });
}

function iniciar(opcoes) {
    const { porta, abrir } = opcoes;
    const endereco = `http://localhost:${porta}/`;
    const servidor = criarServidor();
    servidor.on('error', erro => {
        if (erro.code === 'EADDRINUSE') {
            console.error(`\n  A porta ${porta} já está em uso por outro programa.`);
            console.error('  Feche o outro programa ou o outro servidor do SCTech e tente de novo.\n');
        } else {
            console.error('\n  Não foi possível iniciar o servidor:', erro.message, '\n');
        }
        process.exitCode = 1;
    });
    // Só esta máquina acessa (127.0.0.1). Celulares/outros computadores ficam para depois.
    servidor.listen(porta, '127.0.0.1', () => {
        console.log('');
        console.log('  ==============================================');
        console.log(`   SCTech rodando em ${endereco}`);
        console.log('   Não feche esta janela enquanto usar o sistema.');
        console.log('   Para desligar: feche a janela ou aperte Ctrl+C.');
        console.log('  ==============================================');
        console.log('');
        if (abrir) abrirNavegador(endereco);
    });
    return servidor;
}

if (require.main === module) iniciar(lerArgs(process.argv.slice(2)));

module.exports = { resolverArquivo, criarServidor, lerArgs, iniciar, PORTA_PADRAO, RAIZ };
