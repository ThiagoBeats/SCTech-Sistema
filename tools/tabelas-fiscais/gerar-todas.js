'use strict';
// Roda todos os geradores gerar-*.js da pasta (exceto este). Alguns podem baixar fontes oficiais; --local usa as fontes ja salvas (repassado aos geradores).
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const arquivos = fs.readdirSync(__dirname).filter(f => /^gerar-.+\.js$/.test(f) && f !== path.basename(__filename)).sort();
for (const f of arquivos) {
    console.log('== ' + f);
    const r = spawnSync(process.execPath, [path.join(__dirname, f), ...process.argv.slice(2)], { stdio: 'inherit' });
    if (r.status !== 0) { console.error('FALHOU: ' + f + ' (parou aqui; os geradores seguintes nao rodaram. Confira git status)'); process.exit(1); }
}
console.log(arquivos.length + ' gerador(es) executados');
