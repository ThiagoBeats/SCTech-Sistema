'use strict';
// Nucleo da configuracao fiscal da NFS-e (Emissor Nacional): estrutura, regras da Receita e validacao.
// So funcoes puras — sem DOM, sem db, sem rede. Fonte das regras: docs/superpowers/specs/2026-11-30-nfse-nacional-pesquisa.md (secoes 4 e 9).
// NADA vem preenchido com aliquota: campos numericos comecam null. Quem define codigo e tributacao e a empresa com o contador.
(function (raiz) {

    const t = v => String(v == null ? '' : v).trim();
    const soDig = v => String(v == null ? '' : v).replace(/\D/g, '');
    const ehNum = v => typeof v === 'number' && Number.isFinite(v);
    const casas2 = v => Math.abs(Math.round(v * 100) / 100 - v) < 1e-9;
    // numero digitado: aceita virgula; vazio -> null; texto torto -> NaN (a validacao reclama)
    function paraNumero(v) {
        if (v == null) return null;
        if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
        const s = t(v).replace(',', '.');
        if (s === '') return null;
        return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
    }

    const REG_ESP = ['0', '1', '2', '3', '4', '5', '6', '9'];
    // Codigo IBGE da UF = 2 primeiros digitos do codigo do municipio
    // vem da tabela oficial "uf": no Node por require, no navegador pela pagina (script js/tabelas-fiscais/uf.js antes deste)
    const COD_UF = {};
    (function () {
        let tab = null;
        if (typeof require === 'function') { try { tab = require('./tabelas-fiscais/uf.js'); } catch (e) { /* cai no global */ } }
        if (!tab) tab = raiz.TabelasFiscais && raiz.TabelasFiscais.uf;
        ((tab && tab.itens) || []).forEach(i => { COD_UF[i.codigo] = i.ibge; });
    })();
    const MSG_SEM_UF = 'Não foi possível carregar a tabela UF. Recarregue a página.';
    // sem a tabela uf nada e validado como certo: a validacao reclama (nunca fica aberta)
    const ibgeDaUf = (ibge, uf) => Object.keys(COD_UF).length > 0 && (!COD_UF[uf] || String(ibge).slice(0, 2) === COD_UF[uf]);
    const PROX_MAX = 999999999999999;
    const ALIQ_MAX = 5;            // E0595
    const ALIQ_MIN_SN_RETIDO = 1.8; // E0621 (ME/EPP, regApTribSN=1, com retencao)
    // Ajustes de comunicacao com a Receita (entrega 3). Nao confirmados na documentacao oficial: a entrega 5 define os valores finais.
    const ASSINATURAS = ['sha1', 'sha256'];                       // algoritmo da assinatura da DPS (padrao historico: sha1)
    const CAMINHOS_TESTES = ['/API/SefinNacional', '/SefinNacional'];   // caminho da API em Producao Restrita

    function padrao() {
        return {
            ambiente: 'testes',
            cep: '', municipio_ibge: '', municipio_nome: '', uf: '', inscricao_municipal: '',
            op_simples: '', reg_ap_trib_sn: '', reg_esp_trib: '0',
            servico: { c_trib_nac: '', c_trib_mun: '', c_nbs: '', descricao_padrao: '' },
            ibscbs: { cst: '', c_class_trib: '', c_ind_op: '' },
            iss: { trib_issqn: '1', tp_ret: '1', aliquota: null },
            local_prestacao: 'instalacao',
            tot_trib: { p_sn: null, fed: null, est: null, mun: null },
            pis_cofins: { usar: false, cst: '', aliq_pis: null, aliq_cofins: null, ret_pis_cofins: '', ret_ir: null, ret_csll: null, ret_cp: null },
            dps: { serie: '1', proximo_numero: 1 },
            municipio_convenio_ativo: true,
            assinatura: 'sha1',
            caminho_testes: CAMINHOS_TESTES[0],
            por_municipio: []
        };
    }

    function normalizarProximo(v) {
        if (v == null) return 1;
        if (typeof v === 'number') return v;
        const s = t(v);
        return /^\d{1,15}$/.test(s) ? Number(s) : s;
    }

    // Junta o que foi salvo com a estrutura padrao e LIMPA o que a Receita proibe para o regime escolhido
    // (assim nunca sobra aliquota/retencao/regApTribSN de uma escolha anterior).
    function normalizar(f) {
        f = f && typeof f === 'object' ? f : {};
        const p = padrao();
        const o = {
            ambiente: f.ambiente === 'producao' ? 'producao' : 'testes',
            cep: soDig(f.cep).slice(0, 8),
            municipio_ibge: soDig(f.municipio_ibge).slice(0, 7),
            municipio_nome: t(f.municipio_nome),
            uf: t(f.uf).toUpperCase(),
            inscricao_municipal: t(f.inscricao_municipal),
            op_simples: ['1', '2', '3'].includes(String(f.op_simples)) ? String(f.op_simples) : '',   // sem escolha: a empresa precisa dizer
            reg_ap_trib_sn: ['1', '2', '3'].includes(String(f.reg_ap_trib_sn)) ? String(f.reg_ap_trib_sn) : '',
            reg_esp_trib: REG_ESP.includes(String(f.reg_esp_trib)) ? String(f.reg_esp_trib) : '0',
            servico: Object.assign({}, p.servico, {
                c_trib_nac: soDig(f.servico && f.servico.c_trib_nac),
                c_trib_mun: soDig(f.servico && f.servico.c_trib_mun),
                c_nbs: soDig(f.servico && f.servico.c_nbs),
                descricao_padrao: t(f.servico && f.servico.descricao_padrao)
            }),
            ibscbs: {
                cst: soDig(f.ibscbs && f.ibscbs.cst).slice(0, 3),
                c_class_trib: soDig(f.ibscbs && f.ibscbs.c_class_trib).slice(0, 6),
                c_ind_op: soDig(f.ibscbs && f.ibscbs.c_ind_op).slice(0, 6)
            },
            iss: {
                trib_issqn: '1',
                tp_ret: ['1', '2', '3'].includes(String(f.iss && f.iss.tp_ret)) ? String(f.iss.tp_ret) : '1',
                aliquota: paraNumero(f.iss && f.iss.aliquota)
            },
            local_prestacao: f.local_prestacao === 'empresa' ? 'empresa' : 'instalacao',
            tot_trib: {
                p_sn: paraNumero(f.tot_trib && f.tot_trib.p_sn), fed: paraNumero(f.tot_trib && f.tot_trib.fed),
                est: paraNumero(f.tot_trib && f.tot_trib.est), mun: paraNumero(f.tot_trib && f.tot_trib.mun)
            },
            pis_cofins: {
                usar: !!(f.pis_cofins && f.pis_cofins.usar),
                cst: soDig(f.pis_cofins && f.pis_cofins.cst).slice(0, 2),
                aliq_pis: paraNumero(f.pis_cofins && f.pis_cofins.aliq_pis), aliq_cofins: paraNumero(f.pis_cofins && f.pis_cofins.aliq_cofins),
                ret_pis_cofins: ['1', '2'].includes(String(f.pis_cofins && f.pis_cofins.ret_pis_cofins)) ? String(f.pis_cofins.ret_pis_cofins) : '',
                ret_ir: paraNumero(f.pis_cofins && f.pis_cofins.ret_ir), ret_csll: paraNumero(f.pis_cofins && f.pis_cofins.ret_csll),
                ret_cp: paraNumero(f.pis_cofins && f.pis_cofins.ret_cp)
            },
            dps: {
                // sem coercao silenciosa: so digitos viram numero; o resto (vazio, "0x10", "2.5", "-3") fica como esta e a validacao reclama
                serie: f.dps && f.dps.serie != null ? t(f.dps.serie) : '1',
                proximo_numero: normalizarProximo(f.dps && f.dps.proximo_numero)
            },
            municipio_convenio_ativo: f.municipio_convenio_ativo === false ? false : true,
            assinatura: ASSINATURAS.includes(f.assinatura) ? f.assinatura : 'sha1',
            caminho_testes: CAMINHOS_TESTES.includes(f.caminho_testes) ? f.caminho_testes : CAMINHOS_TESTES[0],
            por_municipio: (Array.isArray(f.por_municipio) ? f.por_municipio : []).map(m => {
                const o = {
                    ibge: soDig(m && m.ibge).slice(0, 7), nome: t(m && m.nome), c_trib_mun: soDig(m && m.c_trib_mun),
                    aliquota: paraNumero(m && m.aliquota),
                    tp_ret: ['1', '2', '3'].includes(String(m && m.tp_ret)) ? String(m.tp_ret) : ''
                };
                if (t(m && m.uf)) o.uf = t(m.uf).toUpperCase();   // UF do ajuste (opcional): confere com o IBGE
                return o;
            })
        };
        return limparProibidos(o);
    }

    // Regras da Receita (secoes 4 e 9 da pesquisa). Recebe o fiscal (normalizado ou nao).
    //   aliquota: 'obrigatoria' | 'proibida' | 'opcional'   (pAliq do ISSQN)
    //   retencaoPermitida: tpRetISSQN pode ser 2/3?
    //   regApTribSN: 'obrigatorio' | 'proibido'
    //   totTrib: 'p_sn' | 'ind0' | 'v_ou_p'
    //   tribFed: 'proibido' | 'opcional'
    // Extras: aliquotaMin/aliquotaMax (faixa quando informada), regEspTribSoZero (regEspTrib deve ser 0).
    function regras(fiscal) {
        const f = fiscal && typeof fiscal === 'object' ? fiscal : {};
        const op = String(f.op_simples);
        const regEsp = REG_ESP.includes(String(f.reg_esp_trib)) ? String(f.reg_esp_trib) : '0';
        const regAp = String(f.reg_ap_trib_sn || '');
        const ativo = f.municipio_convenio_ativo !== false;   // escolha da empresa em Configuracoes fiscais (padrao: ATIVO); "Testar conexao" ajuda a conferir
        const tpRet = String(f.iss && f.iss.tp_ret);
        const retido = tpRet === '2' || tpRet === '3';
        const r = { aliquota: 'opcional', retencaoPermitida: true, regApTribSN: 'proibido', totTrib: 'v_ou_p', tribFed: 'opcional',
            aliquotaMin: 0, aliquotaMax: ALIQ_MAX, regEspTribSoZero: false };

        if (op === '2') {                                   // MEI
            r.aliquota = 'proibida';                          // E0600
            r.retencaoPermitida = false;                      // E0583
            r.tribFed = 'proibido';                           // E0676
            r.totTrib = 'ind0';                               // E0710
            r.regEspTribSoZero = true;                        // E0174
            return r;
        }
        if (regEsp !== '0') r.retencaoPermitida = false;     // E0588
        if (op === '3') {                                   // ME/EPP
            r.regApTribSN = 'obrigatorio';                    // E0166
            r.totTrib = 'p_sn';                               // E0712
            if (regAp === '1') {
                r.regEspTribSoZero = true;                    // E0175
                // E0621 (com retencao: obrigatoria, minimo 1,8) / E0625 (sem retencao: proibida); municipio nao ativo: E0628/E0631, mesmo resultado
                if (retido && r.retencaoPermitida) { r.aliquota = 'obrigatoria'; r.aliquotaMin = ALIQ_MIN_SN_RETIDO; }
                else r.aliquota = 'proibida';
            } else {
                r.aliquota = ativo ? 'proibida' : 'obrigatoria';   // E0635 / E0640 (regApTribSN 2 ou 3)
            }
        } else if (op === '1') {                            // nao optante (1): E0617 / E0619
            r.aliquota = ativo ? 'proibida' : (regEsp === '0' ? 'obrigatoria' : 'proibida');
        }
        if (op && regEsp !== '0') r.aliquota = 'proibida';   // E0604
        return r;
    }

    // Zera o que o regime proibe (aliquota, retencao, regApTribSN, tribFed, PIS/COFINS fora do nao optante).
    function limparProibidos(f) {
        const r = regras(f);
        if (r.aliquota === 'proibida') f.iss.aliquota = null;
        if (!r.retencaoPermitida) f.iss.tp_ret = '1';
        if (r.regApTribSN === 'proibido') f.reg_ap_trib_sn = '';
        if (r.regEspTribSoZero) f.reg_esp_trib = '0';
        if (f.op_simples !== '1' || r.tribFed === 'proibido') {
            f.pis_cofins = Object.assign({}, padrao().pis_cofins);   // PIS/COFINS e retencoes federais so para nao optante
        }
        if (r.totTrib !== 'p_sn') f.tot_trib.p_sn = null;
        if (r.totTrib !== 'v_ou_p') { f.tot_trib.fed = null; f.tot_trib.est = null; f.tot_trib.mun = null; }
        return f;
    }

    function faixaAliq(v, r) {
        if (!ehNum(v)) return 'precisa ser um número';
        if (v < r.aliquotaMin || v > r.aliquotaMax) return 'precisa estar entre ' + String(r.aliquotaMin).replace('.', ',') + '% e ' + String(r.aliquotaMax).replace('.', ',') + '%';
        if (!casas2(v)) return 'use no máximo 2 casas decimais';
        return null;
    }
    const pct = v => ehNum(v) && v >= 0 && v <= 100 && casas2(v);

    // validar(fiscal, { certificado, hoje }) -> { ok, faltando:[texto em portugues] }
    function validar(fiscal, opcoes) {
        opcoes = opcoes || {};
        const f = normalizar(fiscal);
        const r = regras(f);
        const falta = [];
        if (f.ambiente !== 'testes' && f.ambiente !== 'producao') falta.push('Escolha o ambiente (Testes ou Produção).');
        if (!/^\d{7}$/.test(f.municipio_ibge)) falta.push('Município da empresa: informe o código IBGE de 7 dígitos (preenchido pelo CEP).');
        if (!/^[A-Z]{2}$/.test(f.uf)) falta.push('Município da empresa: informe a UF.');
        else if (/^\d{7}$/.test(f.municipio_ibge) && !ibgeDaUf(f.municipio_ibge, f.uf)) falta.push(Object.keys(COD_UF).length ? 'Município da empresa: o código IBGE não é da UF informada.' : MSG_SEM_UF);
        if (!['1', '2', '3'].includes(f.op_simples)) falta.push('Escolha a situação no Simples Nacional.');
        if (r.regApTribSN === 'obrigatorio' && !f.reg_ap_trib_sn) falta.push('Informe como a empresa paga os tributos no Simples Nacional.');
        if (!/^\d{6}$/.test(f.servico.c_trib_nac)) falta.push('Serviço padrão: o código de tributação nacional tem 6 dígitos.');
        if (f.servico.c_trib_mun && !/^\d{3}$/.test(f.servico.c_trib_mun)) falta.push('Serviço padrão: o código de tributação municipal tem 3 dígitos (ou deixe em branco).');
        if (f.servico.c_nbs && !/^\d{9}$/.test(f.servico.c_nbs)) falta.push('Serviço padrão: o código NBS tem 9 dígitos (ou deixe em branco).');
        if (f.servico.descricao_padrao.length > 1000) falta.push('Serviço padrão: a descrição passa de 1000 caracteres.');
        if (r.aliquota === 'obrigatoria') {
            if (f.iss.aliquota == null) falta.push('Informe a alíquota do ISS (a Receita exige nesta configuração).');
            else { const e = faixaAliq(f.iss.aliquota, r); if (e) falta.push('Alíquota do ISS ' + e + '.'); }
        } else if (r.aliquota === 'opcional' && f.iss.aliquota != null) {
            const e = faixaAliq(f.iss.aliquota, r); if (e) falta.push('Alíquota do ISS ' + e + '.');
        }
        if (r.totTrib === 'p_sn') {
            if (f.tot_trib.p_sn == null) falta.push('Informe o % total do Simples Nacional (tributos aproximados).');
            else if (!pct(f.tot_trib.p_sn)) falta.push('O % total do Simples Nacional precisa estar entre 0 e 100, com no máximo 2 casas.');
        } else if (r.totTrib === 'v_ou_p') {
            [['fed', 'federal'], ['est', 'estadual'], ['mun', 'municipal']].forEach(([k, nome]) => {
                if (f.tot_trib[k] == null) falta.push('Informe o % de tributos ' + nome + ' (tributos aproximados).');
                else if (!pct(f.tot_trib[k])) falta.push('O % de tributos ' + nome + ' precisa estar entre 0 e 100, com no máximo 2 casas.');
            });
        }
        if (f.pis_cofins.usar) {
            const pc = f.pis_cofins;
            if (!/^\d{2}$/.test(pc.cst)) falta.push('PIS/COFINS: informe o CST (2 dígitos).');
            else if (pc.cst !== '00') {
                if (!pct(pc.aliq_pis)) falta.push('PIS/COFINS: informe a alíquota do PIS (0 a 100%).');
                if (!pct(pc.aliq_cofins)) falta.push('PIS/COFINS: informe a alíquota da COFINS (0 a 100%).');
            }
            [['ret_ir', 'IR'], ['ret_csll', 'CSLL'], ['ret_cp', 'contribuição previdenciária']].forEach(([k, nome]) => {
                if (pc[k] != null && !pct(pc[k])) falta.push('Retenção de ' + nome + ': use um % entre 0 e 100.');
            });
        }
        const serie = /^\d{1,5}$/.test(f.dps.serie) ? Number(f.dps.serie) : NaN;
        if (!(serie >= 1 && serie <= 49999)) falta.push('Numeração da DPS: a série precisa ser um número inteiro entre 1 e 49999.');
        if (!Number.isInteger(f.dps.proximo_numero) || f.dps.proximo_numero < 1 || f.dps.proximo_numero > PROX_MAX) falta.push('Numeração da DPS: o próximo número precisa ser um número inteiro entre 1 e 999999999999999.');
        f.por_municipio.forEach((m, i) => {
            const rot = 'Ajuste do município ' + (m.nome || m.ibge || (i + 1)) + ': ';
            if (!/^\d{7}$/.test(m.ibge)) falta.push(rot + 'informe o código IBGE de 7 dígitos.');
            else if (m.uf && !ibgeDaUf(m.ibge, m.uf)) falta.push(Object.keys(COD_UF).length ? rot + 'o código IBGE não é da UF informada.' : MSG_SEM_UF);
            if (m.c_trib_mun && !/^\d{3}$/.test(m.c_trib_mun)) falta.push(rot + 'o código municipal tem 3 dígitos.');
            if (m.aliquota != null) { const e = faixaAliq(m.aliquota, { aliquotaMin: 0, aliquotaMax: ALIQ_MAX }); if (e) falta.push(rot + 'alíquota ' + e + '.'); }
        });
        const cert = opcoes.certificado;
        if (!cert) falta.push('Anexe o certificado digital A1 da empresa.');
        else {
            const ate = t(cert.valido_ate).slice(0, 10);
            const hoje = opcoes.hoje ? t(opcoes.hoje).slice(0, 10) : hojeIso();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(ate)) falta.push('Certificado digital A1: validade não reconhecida; confira o arquivo de novo.');
            else if (ate < hoje) falta.push('O certificado digital A1 está vencido.');
        }
        return { ok: falta.length === 0, faltando: falta };
    }
    function hojeIso() {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }

    // Copia com o ajuste do municipio (por IBGE) aplicado: codigo municipal, aliquota e retencao.
    // O que a regra do regime proibe continua zerado. Sem ajuste para o IBGE: copia igual.
    function aplicarMunicipio(fiscal, ibge) {
        const f = normalizar(fiscal);
        const alvo = soDig(ibge);
        const aj = f.por_municipio.find(m => m.ibge === alvo);
        if (!aj) return f;
        if (aj.c_trib_mun) f.servico.c_trib_mun = aj.c_trib_mun;
        if (aj.aliquota != null) f.iss.aliquota = aj.aliquota;
        if (aj.tp_ret) f.iss.tp_ret = aj.tp_ret;
        return limparProibidos(f);
    }

    // % de imposto estimado para o Resultado do mes, a partir da configuracao fiscal (tributos aproximados):
    // ME-EPP (op_simples 3) -> p_sn; nao optante (1) -> fed + est + mun (os tres); MEI (2) -> 0; sem configuracao/valor -> null.
    function aliquotaEstimada(fiscal) {
        if (!fiscal || typeof fiscal !== 'object') return null;
        const f = normalizar(fiscal);
        if (f.op_simples === '2') return 0;
        const tt = f.tot_trib;
        if (f.op_simples === '3') return tt.p_sn == null ? null : tt.p_sn;
        if (f.op_simples === '1') {
            if (tt.fed == null || tt.est == null || tt.mun == null) return null;
            return Math.round((tt.fed + tt.est + tt.mun) * 100) / 100;
        }
        return null;
    }

    const api = { padrao, normalizar, regras, aliquotaEstimada, validar, aplicarMunicipio, paraNumero, COD_UF, ALIQ_MAX, ALIQ_MIN_SN_RETIDO, ASSINATURAS, CAMINHOS_TESTES };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (raiz) raiz.NfseConfigCore = api;

})(typeof window !== 'undefined' ? window : null);
