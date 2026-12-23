'use strict';
// Nucleo das regras cruzadas da nota inteira (NF-e parte 5): 255, 321, 864, 794 e 316. So funcoes puras — sem DOM, sem db, sem rede.
// Fontes: Anexo I do MOC 7.0 (regras 255, 321, 864, 794, 316); resolucoes 4 a 6 de docs/superpowers/plans/2026-12-22-nfe-p5-validacao-cruzada.md.
// Spec: docs/superpowers/specs/2026-12-22-nfe-p5-validacao-cruzada-design.md.
(function (raiz) {

    const t = v => (typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : ''));
    const CFOP_DEV_SEM_REF = ['1201', '1202', '1410', '1411', '5921', '6921'];
    const semPonto = v => t(v).replace(/[.\s]/g, '');

    const M254 = 'Nota complementar (finalidade 2): informe a NF-e referenciada (rejeição 254).';
    const M255 = 'Nota complementar (finalidade 2): informe exatamente uma NF-e referenciada (rejeição 255).';
    const M321 = 'Devolução (finalidade 4): informe a NF-e referenciada; sem ela só são aceitos os CFOP 1.201, 1.202, 1.410, 1.411, 5.921 e 6.921 (rejeição 321).';
    const M864 = 'Presencial fora do estabelecimento (indicador de presença 5): informe a NF-e ou a NF referenciada (rejeição 864).';
    const M794 = 'Nota modelo 55 não aceita o indicador de presença 4 (NFC-e com entrega em domicílio) (rejeição 794).';
    const M316 = 'Documento referenciado: a chave informada é a chave desta própria nota (rejeição 316).';

    // entrada: { finNFe, indPres, refs: [{tipo, chave}], cfops: [CFOP de cada item], chave }; saida: mensagens na ordem 255, 321, 864, 794, 316
    function validarCruzadas(e) {
        if (!e || typeof e !== 'object') return [];
        const fin = t(e.finNFe), pres = t(e.indPres), chave = t(e.chave);
        const refs = (Array.isArray(e.refs) ? e.refs : []).filter(r => r && typeof r === 'object');
        const cfops = (Array.isArray(e.cfops) ? e.cfops : []).map(semPonto);
        const tipo = r => t(r.tipo);
        const nfes = refs.filter(r => tipo(r) === 'refNFe');
        // NF referenciada para 254/255 (Anexo I): NF-e (refNFe) e NF modelo 1/1A (refNF)
        const nfRef = refs.filter(r => tipo(r) === 'refNFe' || tipo(r) === 'refNF');
        // NAO CONFIRMADO: o Anexo I fala de NF modelo 1/1A; refNF modelo 02 nao esta confirmado. Ela ainda dispensa a 254/864, mas nao entra na contagem da 255 (nunca bloqueia por ela).
        const nfRef255 = nfRef.filter(r => !(tipo(r) === 'refNF' && t(r.mod) === '02'));
        const temSig = refs.some(r => tipo(r) === 'refNFeSig');
        const erros = [];
        // 254/255 (Anexo I): complementar sem NF referenciada = 254; com mais de uma = 255.
        // NAO CONFIRMADO: refNFeSig nao consta no Anexo I; so dispensa a 254 e nao entra na contagem da 255 (nunca bloqueia por ele).
        if (fin === '2' && !nfRef.length && !temSig) erros.push(M254);
        if (fin === '2' && nfRef255.length > 1) erros.push(M255);
        // 321: devolucao sem documento referenciado so com CFOP da lista; leitura permissiva: algum item na lista dispensa.
        // NAO CONFIRMADO: refCTe nao consta na lista oficial de documentos da 321, mas dispensa a regra (nunca bloqueia indevidamente).
        if (fin === '4' && !refs.length && !cfops.some(c => CFOP_DEV_SEM_REF.includes(c))) erros.push(M321);
        // 864: presencial fora do estabelecimento exige NF-e ou NF referenciada (refNFP, refECF e refCTe nao valem).
        // NAO CONFIRMADO: refNFeSig nao consta no Anexo I; so dispensa a regra.
        if (pres === '5' && !nfRef.length && !temSig) erros.push(M864);
        // 794: modelo 55 nao aceita indPres 4
        if (pres === '4') erros.push(M794);
        // 316: so refNFe (Anexo I); refNFeSig nao conta
        if (chave && nfes.some(r => t(r.chave) === chave)) erros.push(M316);
        return erros;
    }

    const api = { validarCruzadas, CFOP_DEV_SEM_REF };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    raiz.NfeValidacaoCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
