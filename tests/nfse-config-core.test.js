'use strict';
const test = require('node:test');
const assert = require('node:assert');
const N = require('../js/nfse-config-core.js');

const base = (extra) => Object.assign(N.padrao(), extra);
const com = (op, regAp, tpRet, extra) => base(Object.assign({ op_simples: op, reg_ap_trib_sn: regAp, iss: { trib_issqn: '1', tp_ret: tpRet || '1', aliquota: null } }, extra));
const CERT = { valido_ate: '2027-06-30' };

test('padrao: nada de aliquota preenchida', () => {
    const p = N.padrao();
    assert.strictEqual(p.iss.aliquota, null);
    assert.deepStrictEqual(p.tot_trib, { p_sn: null, fed: null, est: null, mun: null });
    assert.strictEqual(p.pis_cofins.aliq_pis, null);
    assert.strictEqual(p.ambiente, 'testes');
    assert.strictEqual(p.op_simples, '');   // a empresa escolhe o regime; nada vem assumido
    assert.strictEqual(p.dps.serie, '1');
    assert.strictEqual(p.dps.proximo_numero, 1);
});

test('MEI: aliquota proibida (E0600), sem retencao (E0583), tribFed proibido (E0676), totTrib ind0 (E0710), regApTribSN proibido (E0162)', () => {
    const r = N.regras(com('2', '', '1'));
    assert.strictEqual(r.aliquota, 'proibida');
    assert.strictEqual(r.retencaoPermitida, false);
    assert.strictEqual(r.tribFed, 'proibido');
    assert.strictEqual(r.totTrib, 'ind0');
    assert.strictEqual(r.regApTribSN, 'proibido');
    assert.strictEqual(r.regEspTribSoZero, true);
});

test('ME-EPP regApTribSN=1: sem retencao aliquota proibida (E0625); com retencao obrigatoria, 1,8 a 5 (E0621)', () => {
    let r = N.regras(com('3', '1', '1'));
    assert.strictEqual(r.aliquota, 'proibida');
    assert.strictEqual(r.regApTribSN, 'obrigatorio');
    assert.strictEqual(r.totTrib, 'p_sn');
    assert.strictEqual(r.tribFed, 'opcional');
    assert.strictEqual(r.regEspTribSoZero, true);   // E0175
    for (const ret of ['2', '3']) {
        r = N.regras(com('3', '1', ret));
        assert.strictEqual(r.aliquota, 'obrigatoria');
        assert.strictEqual(r.retencaoPermitida, true);
        assert.strictEqual(r.aliquotaMin, 1.8);
        assert.strictEqual(r.aliquotaMax, 5);
    }
});

test('ME-EPP regApTribSN 2 ou 3: aliquota proibida com convenio ativo (E0635), obrigatoria sem convenio (E0640)', () => {
    for (const ap of ['2', '3']) {
        assert.strictEqual(N.regras(com('3', ap)).aliquota, 'proibida');
        assert.strictEqual(N.regras(com('3', ap, '1', { municipio_convenio_ativo: false })).aliquota, 'obrigatoria');
        assert.strictEqual(N.regras(com('3', ap)).regEspTribSoZero, false);
    }
});

test('nao optante: aliquota proibida com convenio ativo (E0617), obrigatoria sem convenio e regEspTrib 0 (E0619); regApTribSN proibido; totTrib v_ou_p (E0713)', () => {
    let r = N.regras(com('1', ''));
    assert.strictEqual(r.aliquota, 'proibida');
    assert.strictEqual(r.regApTribSN, 'proibido');
    assert.strictEqual(r.totTrib, 'v_ou_p');
    assert.strictEqual(r.tribFed, 'opcional');
    assert.strictEqual(r.retencaoPermitida, true);
    r = N.regras(com('1', '', '1', { municipio_convenio_ativo: false }));
    assert.strictEqual(r.aliquota, 'obrigatoria');
});

test('convenio ativo e o padrao quando o campo nao existe', () => {
    const f = com('1', ''); delete f.municipio_convenio_ativo;
    assert.strictEqual(N.regras(f).aliquota, 'proibida');
});

test('regEspTrib diferente de 0: aliquota proibida (E0604) e retencao proibida (E0588)', () => {
    const r = N.regras(com('1', '', '1', { reg_esp_trib: '5', municipio_convenio_ativo: false }));
    assert.strictEqual(r.aliquota, 'proibida');
    assert.strictEqual(r.retencaoPermitida, false);
});

test('normalizar limpa o que o regime proibe (nunca sobra aliquota/retencao/regApTribSN/PIS)', () => {
    const mei = N.normalizar(com('2', '1', '2', { iss: { tp_ret: '2', aliquota: 3 }, reg_esp_trib: '5',
        pis_cofins: { usar: true, cst: '01', aliq_pis: 1, aliq_cofins: 2 }, tot_trib: { p_sn: 5, fed: 1, est: 1, mun: 1 } }));
    assert.strictEqual(mei.iss.aliquota, null);
    assert.strictEqual(mei.iss.tp_ret, '1');
    assert.strictEqual(mei.reg_ap_trib_sn, '');
    assert.strictEqual(mei.reg_esp_trib, '0');
    assert.strictEqual(mei.pis_cofins.usar, false);
    assert.strictEqual(mei.tot_trib.p_sn, null);
    const me = N.normalizar(com('3', '1', '1', { iss: { tp_ret: '1', aliquota: 3 } }));
    assert.strictEqual(me.iss.aliquota, null);
    const semAp = N.normalizar(com('1', '2'));
    assert.strictEqual(semAp.reg_ap_trib_sn, '');
    // entrada vazia / torta nao quebra
    assert.strictEqual(N.normalizar(null).op_simples, '');
    assert.strictEqual(N.normalizar({ ambiente: 'xis' }).ambiente, 'testes');
});

function completa(extra) {
    return com('3', '1', '1', Object.assign({
        municipio_ibge: '4106902', municipio_nome: 'Curitiba', uf: 'PR',
        servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: 'Instalação de cortinas' },
        tot_trib: { p_sn: 6, fed: null, est: null, mun: null }
    }, extra));
}

test('validar: configuracao completa (ME-EPP) com certificado valido esta pronta', () => {
    const v = N.validar(completa(), { certificado: CERT, hoje: '2026-12-01' });
    assert.deepStrictEqual(v, { ok: true, faltando: [] });
});

test('validar: configuracao vazia lista cada item que falta, em portugues', () => {
    const v = N.validar(N.padrao(), {});
    assert.strictEqual(v.ok, false);
    const txt = v.faltando.join('\n');
    assert.match(txt, /código IBGE de 7 dígitos/);
    assert.match(txt, /UF/);
    assert.match(txt, /Escolha a situação no Simples/);
    assert.match(txt, /código de tributação nacional tem 6 dígitos/);
    assert.match(txt, /certificado digital A1/);
});

test('validar: ME-EPP sem dizer como paga no Simples e sem % total aponta os dois', () => {
    const txt = N.validar(com('3', ''), { certificado: CERT, hoje: '2026-12-01' }).faltando.join('\n');
    assert.match(txt, /como a empresa paga os tributos no Simples/);
    assert.match(txt, /% total do Simples/);
});

test('validar: certificado ausente ou vencido bloqueia', () => {
    assert.ok(N.validar(completa(), {}).faltando.some(x => /Anexe o certificado/.test(x)));
    const venc = N.validar(completa(), { certificado: { valido_ate: '2026-11-30' }, hoje: '2026-12-01' });
    assert.ok(venc.faltando.some(x => /vencido/.test(x)));
    assert.strictEqual(N.validar(completa(), { certificado: { valido_ate: '2026-12-01' }, hoje: '2026-12-01' }).ok, true);
});

test('validar: formatos de codigo, serie e numero', () => {
    const txt = f => N.validar(f, { certificado: CERT, hoje: '2026-12-01' }).faltando.join('\n');
    assert.match(txt(completa({ municipio_ibge: '41069' })), /IBGE/);
    assert.match(txt(completa({ servico: { c_trib_nac: '14.01', descricao_padrao: '' } })), /6 dígitos/);
    assert.match(txt(completa({ servico: { c_trib_nac: '140101', c_trib_mun: '12' } })), /municipal tem 3 dígitos/);
    assert.match(txt(completa({ servico: { c_trib_nac: '140101', c_nbs: '123' } })), /NBS tem 9 dígitos/);
    assert.match(txt(completa({ dps: { serie: '50000', proximo_numero: 1 } })), /série precisa ser um número inteiro entre 1 e 49999/);
    assert.match(txt(completa({ dps: { serie: '0', proximo_numero: 1 } })), /série/);
    assert.match(txt(completa({ dps: { serie: '1', proximo_numero: 0 } })), /próximo número/);
    assert.match(txt(completa({ dps: { serie: '1', proximo_numero: 1.5 } })), /próximo número/);
    assert.strictEqual(txt(completa({ dps: { serie: '49999', proximo_numero: 7 } })), '');
    assert.match(txt(completa({ tot_trib: { p_sn: 100.5 } })), /entre 0 e 100/);
    assert.match(txt(completa({ tot_trib: { p_sn: 0 } })), /^$/);   // 0 e valor valido
});

test('validar: ME-EPP com retencao exige aliquota entre 1,8 e 5 com 2 casas (1,79 e 5,01 invalidas)', () => {
    const v = a => N.validar(completa({ iss: { tp_ret: '2', aliquota: a } }), { certificado: CERT, hoje: '2026-12-01' });
    assert.ok(v(null).faltando.some(x => /Informe a alíquota do ISS/.test(x)));
    assert.ok(v(1.79).faltando.some(x => /entre 1,8% e 5%/.test(x)));
    assert.ok(v(5.01).faltando.some(x => /entre 1,8% e 5%/.test(x)));
    assert.ok(v(2.123).faltando.some(x => /2 casas/.test(x)));
    assert.strictEqual(v(1.8).ok, true);
    assert.strictEqual(v(5).ok, true);
    assert.strictEqual(v('2,5').ok, true);   // texto digitado com virgula
    assert.ok(v('abc').faltando.some(x => /número/.test(x)));
});

test('validar: nao optante sem convenio exige aliquota; tributos aproximados federal/estadual/municipal', () => {
    const f = com('1', '', '1', { municipio_ibge: '4106902', uf: 'PR', municipio_convenio_ativo: false,
        servico: { c_trib_nac: '140101' }, tot_trib: { p_sn: null, fed: 1, est: null, mun: 2 } });
    const txt = N.validar(f, { certificado: CERT, hoje: '2026-12-01' }).faltando.join('\n');
    assert.match(txt, /Informe a alíquota do ISS/);
    assert.match(txt, /tributos estadual/);
    assert.doesNotMatch(txt, /tributos federal|tributos municipal/);
});

test('validar: MEI so precisa do basico (sem aliquota, sem regApTribSN, sem % de tributos)', () => {
    const f = com('2', '', '1', { municipio_ibge: '4106902', uf: 'PR', servico: { c_trib_nac: '140101' } });
    assert.deepStrictEqual(N.validar(f, { certificado: CERT, hoje: '2026-12-01' }), { ok: true, faltando: [] });
});

test('validar: PIS/COFINS ligado exige CST e aliquotas (CST 00 dispensa)', () => {
    const f = ex => com('1', '', '1', { municipio_ibge: '4106902', uf: 'PR', servico: { c_trib_nac: '140101' },
        tot_trib: { p_sn: null, fed: 1, est: 1, mun: 1 }, pis_cofins: Object.assign({ usar: true }, ex) });
    const txt = x => N.validar(f(x), { certificado: CERT, hoje: '2026-12-01' }).faltando.join('\n');
    assert.match(txt({}), /informe o CST/);
    assert.match(txt({ cst: '01' }), /PIS[\s\S]*COFINS/);
    assert.strictEqual(txt({ cst: '00' }), '');
    assert.strictEqual(txt({ cst: '01', aliq_pis: 0.65, aliq_cofins: 3 }), '');
});

test('aplicarMunicipio: aplica codigo municipal, aliquota e retencao do municipio; sem ajuste devolve copia igual', () => {
    const f = completa({ por_municipio: [{ ibge: '4106902', nome: 'Curitiba', c_trib_mun: '001', aliquota: 3, tp_ret: '2' }] });
    const orig = JSON.stringify(f);
    const r = N.aplicarMunicipio(f, '4106902');
    assert.strictEqual(r.servico.c_trib_mun, '001');
    assert.strictEqual(r.iss.tp_ret, '2');
    assert.strictEqual(r.iss.aliquota, 3);   // ME-EPP regApTribSN 1 com retencao: obrigatoria
    assert.strictEqual(JSON.stringify(f), orig);   // nao altera o original
    const sem = N.aplicarMunicipio(f, '3550308');
    assert.strictEqual(sem.servico.c_trib_mun, '');
    assert.strictEqual(sem.iss.aliquota, null);
    assert.notStrictEqual(sem, f);
});

test('aplicarMunicipio: nao reintroduz aliquota proibida nem retencao em MEI', () => {
    const f = com('2', '', '1', { por_municipio: [{ ibge: '4106902', c_trib_mun: '002', aliquota: 3, tp_ret: '2' }] });
    const r = N.aplicarMunicipio(f, '4106902');
    assert.strictEqual(r.servico.c_trib_mun, '002');
    assert.strictEqual(r.iss.aliquota, null);
    assert.strictEqual(r.iss.tp_ret, '1');
});

test('validar: ajuste por municipio com IBGE ou aliquota fora do formato', () => {
    const f = completa({ por_municipio: [{ ibge: '123', aliquota: 7 }] });
    const txt = N.validar(f, { certificado: CERT, hoje: '2026-12-01' }).faltando.join('\n');
    assert.match(txt, /Ajuste do município[\s\S]*IBGE/);
    assert.match(txt, /alíquota precisa estar entre 0% e 5%/);
});

test('validar: IBGE precisa ser da UF informada (tabela das 27 UFs)', () => {
    const cod = { RO: '11', AC: '12', AM: '13', RR: '14', PA: '15', AP: '16', TO: '17', MA: '21', PI: '22', CE: '23', RN: '24', PB: '25', PE: '26', AL: '27', SE: '28', BA: '29',
        MG: '31', ES: '32', RJ: '33', SP: '35', PR: '41', SC: '42', RS: '43', MS: '50', MT: '51', GO: '52', DF: '53' };
    assert.deepStrictEqual(N.COD_UF, cod);
    assert.strictEqual(Object.keys(N.COD_UF).length, 27);
    const txt = (ibge, uf) => N.validar(completa({ municipio_ibge: ibge, uf }), { certificado: CERT, hoje: '2026-12-01' }).faltando.join('\n');
    for (const [uf, c] of Object.entries(cod)) {
        assert.strictEqual(txt(c + '00000', uf), '', uf);
        assert.match(txt((c === '35' ? '41' : '35') + '00000', uf), /código IBGE não é da UF informada/, uf);
    }
    assert.match(txt('4106902', 'SP'), /não é da UF informada/);
    assert.strictEqual(txt('3550308', 'SP'), '');
});

test('validar: ajuste por municipio com UF confere IBGE x UF; sem UF nao confere', () => {
    const txt = pm => N.validar(completa({ por_municipio: [pm] }), { certificado: CERT, hoje: '2026-12-01' }).faltando.join('\n');
    assert.match(txt({ ibge: '3550308', uf: 'RJ', nome: 'X' }), /Ajuste do município X: o código IBGE não é da UF informada/);
    assert.strictEqual(txt({ ibge: '3550308', uf: 'sp' }), '');
    assert.strictEqual(txt({ ibge: '3550308' }), '');
});

test('validar: proximo numero e serie sem coercao silenciosa', () => {
    const txt = d => N.validar(completa({ dps: d }), { certificado: CERT, hoje: '2026-12-01' }).faltando.join('\n');
    for (const p of ['', ' ', '0x10', '2.5', '-3', '1e3', 'abc', 0, -1, 2.5, '1000000000000000', '0']) assert.match(txt({ serie: '1', proximo_numero: p }), /próximo número precisa ser um número inteiro entre 1 e 999999999999999/, JSON.stringify(p));
    for (const p of ['1', 1, '42', 999999999999999, '999999999999999']) assert.strictEqual(txt({ serie: '1', proximo_numero: p }), '', JSON.stringify(p));
    for (const s of ['', '0x1', '1.5', '-1', '1a', '0', '50000', '000000']) assert.match(txt({ serie: s, proximo_numero: 1 }), /série precisa ser um número inteiro entre 1 e 49999/, JSON.stringify(s));
    for (const s of ['1', '49999', '007']) assert.strictEqual(txt({ serie: s, proximo_numero: 1 }), '', s);
    assert.strictEqual(N.normalizar({ dps: { serie: '1a', proximo_numero: '0x10' } }).dps.proximo_numero, '0x10');
    assert.strictEqual(N.normalizar({}).dps.proximo_numero, 1);
});

test('assinatura e caminho de Testes: padrao sha1 e /API/SefinNacional; valores desconhecidos voltam ao padrao', () => {
    assert.strictEqual(N.padrao().assinatura, 'sha1');
    assert.strictEqual(N.padrao().caminho_testes, '/API/SefinNacional');
    const f = N.normalizar({ assinatura: 'sha256', caminho_testes: '/SefinNacional' });
    assert.strictEqual(f.assinatura, 'sha256');
    assert.strictEqual(f.caminho_testes, '/SefinNacional');
    const ruim = N.normalizar({ assinatura: 'md5', caminho_testes: 'https://outro.site/x' });
    assert.strictEqual(ruim.assinatura, 'sha1');
    assert.strictEqual(ruim.caminho_testes, '/API/SefinNacional');
    assert.strictEqual(N.normalizar(null).assinatura, 'sha1');
});

test('aliquotaEstimada: ME-EPP usa p_sn; nao optante soma fed+est+mun; MEI = 0; sem configuracao/valor = null', () => {
    const tt = (o) => ({ p_sn: null, fed: null, est: null, mun: null, ...o });
    assert.strictEqual(N.aliquotaEstimada(com('3', '1', '1', { tot_trib: tt({ p_sn: 6 }) })), 6);
    assert.strictEqual(N.aliquotaEstimada(com('3', '1', '1', { tot_trib: tt({ p_sn: '6,5' }) })), 6.5);
    assert.strictEqual(N.aliquotaEstimada(com('3', '1', '1', { tot_trib: tt({}) })), null);
    assert.strictEqual(N.aliquotaEstimada(com('1', '', '1', { tot_trib: tt({ fed: 4.5, est: 1, mun: 2.25 }) })), 7.75);
    assert.strictEqual(N.aliquotaEstimada(com('1', '', '1', { tot_trib: tt({ fed: 4.5, est: 1 }) })), null);
    assert.strictEqual(N.aliquotaEstimada(com('2', '', '1', { tot_trib: tt({ p_sn: 6 }) })), 0);
    assert.strictEqual(N.aliquotaEstimada(base({ op_simples: '' })), null);
    assert.strictEqual(N.aliquotaEstimada(undefined), null);
    assert.strictEqual(N.aliquotaEstimada(null), null);
    assert.strictEqual(N.aliquotaEstimada({}), null);
    // MEI e ME-EPP ignoram os campos do outro regime
    assert.strictEqual(N.aliquotaEstimada(com('3', '1', '1', { tot_trib: tt({ p_sn: 6, fed: 9, est: 9, mun: 9 }) })), 6);
});

test('COD_UF vem da tabela oficial uf (campo ibge)', () => {
    const uf = require('../js/tabelas-fiscais/uf.js').itens;
    assert.deepStrictEqual(N.COD_UF, Object.fromEntries(uf.map(i => [i.codigo, i.ibge])));
});

test('sem a tabela uf a validacao da NFS-e reclama em vez de ficar aberta', () => {
    const cam = require.resolve('../js/tabelas-fiscais/uf.js'), cfg = require.resolve('../js/nfse-config-core.js');
    const guardado = require.cache[cam];
    require.cache[cam] = { id: cam, filename: cam, loaded: true, exports: { itens: [] }, children: [], paths: [] };
    delete require.cache[cfg];
    try {
        const M = require('../js/nfse-config-core.js');
        assert.deepStrictEqual(M.COD_UF, {});
        const txt = M.validar(completa({ municipio_ibge: '1234567', uf: 'PR' }), { certificado: CERT, hoje: '2026-12-01' }).faltando.join('\n');
        assert.match(txt, /Não foi possível carregar a tabela UF\. Recarregue a página\./);
    } finally { require.cache[cam] = guardado; delete require.cache[cfg]; }
});

test('ibscbs: padrao, normalizacao so digitos cortada em 3/6/6 e mantido em qualquer regime', () => {
    const vazio = { cst: '', c_class_trib: '', c_ind_op: '' };
    assert.deepStrictEqual(N.padrao().ibscbs, vazio);
    assert.deepStrictEqual(N.normalizar({ ibscbs: { cst: ' 0 0 0x0', c_class_trib: '000001999', c_ind_op: '02-02-01' } }).ibscbs, { cst: '000', c_class_trib: '000001', c_ind_op: '020201' });
    assert.deepStrictEqual(N.normalizar({}).ibscbs, vazio);
    assert.deepStrictEqual(N.normalizar(undefined).ibscbs, vazio);
    assert.deepStrictEqual(N.normalizar({ op_simples: '3', ibscbs: { cst: '000', c_class_trib: '000001', c_ind_op: '020201' } }).ibscbs, { cst: '000', c_class_trib: '000001', c_ind_op: '020201' });
});

test('validar: IBS/CBS nao entra em faltando (depende da data da nota)', () => {
    const f = com('1', '', '1', { municipio_ibge: '3550308', uf: 'SP', servico: { c_trib_nac: '140101', c_trib_mun: '', c_nbs: '', descricao_padrao: '' },
        tot_trib: { p_sn: null, fed: 1, est: 1, mun: 1 }, municipio_convenio_ativo: true });
    assert.ok(!N.validar(f, { certificado: CERT, hoje: '2026-12-01' }).faltando.some(x => /IBS/.test(x)));
});
