# NF-e PL_010i — esboço do XSD de det/imposto, det/prod e total

Gerado em 20/12/2026 a partir de servidor/schemas/nfe (leiauteNFe_v4.00.xsd, DFeTiposBasicos_v1.00.xsd, tiposBasico_v4.00.xsd) por um analisador descartável. Referência para a parte 2 da NF-e completa; em caso de dúvida, vale o XSD.

## 4. Official XSD (servidor/schemas/nfe, PL_010i): `NFe/infNFe/det` and `total`

Types (whiteSpace=preserve):
- TDec_1302 `0|0\.\d{2}|[1-9]\d{0,12}(\.\d{2})?` (money 13.2; zero allowed)
- TDec_1302Opc money, ZERO NOT ALLOWED (`0.01`...); used for item vFrete/vSeg/vDesc/vOutro and ISSQN optionals -> emit only when > 0 (current code does this for vDesc)
- TDec_0302a04 `0|0\.\d{2,4}|[1-9]\d{0,2}(\.\d{2,4})?` (rate; zero allowed); TDec_0302a04Opc same but ZERO NOT ALLOWED (pFCP, pMVAST, pRedBCST, pST, pFCPST, pFCPSTRet, pRedBCEfet, pICMSEfet, pRedBC in ICMS90/Part/SN900, pFCPDif...): omit instead of "0.0000"
- TDec_0302a04Max100 (<=100; pDif, pBio...), TDec_0302Max100 (pDevol)
- TDec_1104 / TDec_1104v (qty 11.4; `v` = 1-4 decimals), TDec_1204 / TDec_1204v (12.4)
- RTC: TDec1302RTC (money incl. 0), TDec_0302_04RTC (rate incl. 0), TDec1104RTC (qty, exactly 4 decimals), TDec_1104OpRTC (non-zero), TCST `\d{3}`, TcClassTrib `\d{6}`, TcCredPres `\d{2}`, TCompetApur (AAAA-MM, min 2025-01).
- Torig enum 0-8.

### 4.1 `det` direct children (in order)
`prod` [1..1], `imposto` [1..1], `impostoDevol` [0..1] {pDevol, IPI{vIPIDevol}}, `infAdProd` [0..1] (1-500), `obsItem` [0..1] {obsCont/obsFisco [0..1] with @xCampo + xTexto 1-60}, `vItem` [0..1], `DFeReferenciado` [0..99] {chaveAcesso, nItem?, indRefPerda? (1 IBS/CBS; 2 ICMS; 3)}, `gPagAntecipado` [0..1] {gRefNFe [1..99]{refNFe}}. Attribute `nItem` required.

### 4.2 `det/prod` (order matters; Appendix B has types)
cProd (1-60), cEAN (`SEM GTIN`|8|12-14 digits|empty), cBarra? (3-30), xProd (1-120), NCM (2 or 8 digits), NVE [0..8] (`[A-Z]{2}\d{4}`),
**sequence [0..1] { CEST (7 digits), indEscala? (S|N), CNPJFab? (TCnpj) }**, cBenef? (`[!-ÿ]{8}|[!-ÿ]{10}|SEM CBENEF` or empty),
gCred [0..4] {cCredPresumido (8|10 chars), pCredPresumido TDec_0302a04, vCredPresumido TDec_1302}, tpCredPresIBSZFM? (0-4), EXTIPI? (`\d{2,3}`), nDPI?,
CFOP (`[1,2,3,5,6,7]\d{3}`), uCom, qCom, vUnCom (10 dec), vProd, sequence [0..1]{vUnComLiq, vProdLiq}, cEANTrib, cBarraTrib?, uTrib, qTrib, vUnTrib,
vFrete?, vSeg?, vDesc?, vOutro?, indTot (0|1), indBemMovelUsado? (1,2,3), cAtivSN? (01,02,03,04,90),
DI [0..100], detExport [0..500], xPed?, nItemPed?, nFCI?, rastro [0..500], infProdNFF?, infProdEmb?, choice [0..1] {veicProd | med | arma [1..500] | comb | nRECOPI | identProd}.
cBenef, gCred, EXTIPI come BEFORE CFOP; indEscala/CNPJFab only exist inside the CEST group (need CEST).

### 4.3 `det/imposto` (exact; Appendix A lists every field with type)
```
imposto (sequence)
  vTotTrib [0..1] TDec_1302
  choice [0..1]
    sequence { ICMS [1..1] ; IPI [0..1] ; II [0..1] }     (goods)
    sequence { IPI [0..1] ; ISSQN [1..1] }                (services)
  PIS [0..1]  PISST [0..1]  COFINS [0..1]  COFINSST [0..1]
  ICMSUFDest [0..1]
  IS [0..1]        (type TIS, Imposto Seletivo)
  IBSCBS [0..1]    (type TTribNFe)
```
(PIS/COFINS optional at schema level; SEFAZ business rules make them mandatory for goods; the generator always emits them.)

**ICMS = choice of exactly one group** (every group starts with `orig`, except ICMSSN102 and ICMSSN900 where orig is [0..1]). `[...]` = all-or-nothing optional sub-sequence; `?` = optional element:
- ICMS00 (CST 00): orig, CST, modBC(0-3), vBC, pICMS, vICMS, [pFCP, vFCP] (no vBCFCP here).
- ICMS02 (02): orig, CST, qBCMono?, adRemICMS, vICMSMono.
- ICMS10 (10): orig, CST, modBC, vBC, pICMS, vICMS, [vBCFCP,pFCP,vFCP], modBCST(0-6), pMVAST?, pRedBCST?, vBCST, pICMSST, vICMSST, [vBCFCPST,pFCPST,vFCPST], [vICMSSTDeson, motDesICMSST(3,9,12)].
- ICMS15 (15): orig, CST, qBCMono?, adRemICMS, vICMSMono, qBCMonoReten?, adRemICMSReten, vICMSMonoReten, [pRedAdRem, motRedAdRem(1,9)].
- ICMS20 (20): orig, CST, modBC, pRedBC, vBC, pICMS, vICMS, [vBCFCP,pFCP,vFCP], [vICMSDeson, motDesICMS(3,9,10,11,12), indDeduzDeson?(0,1)].
- ICMS30 (30): orig, CST, modBCST, pMVAST?, pRedBCST?, vBCST, pICMSST, vICMSST, [vBCFCPST,pFCPST,vFCPST], [vICMSDeson, motDesICMS(6,7,9), indDeduzDeson?].
- ICMS40 (40|41|50): orig, CST, [vICMSDeson, motDesICMS(1,3,4,5,6,7,8,9,10,11,16,90), indDeduzDeson?].
- ICMS51 (51, diferimento): orig, CST, modBC?, pRedBC?, cBenefRBC? (8|10 chars), vBC?, pICMS?, vICMSOp?, pDif?, vICMSDif?, vICMS?, [vBCFCP,pFCP,vFCP], [pFCPDif, vFCPDif, vFCPEfet?]. All value fields optional.
- ICMS53 (53): orig, CST, qBCMono?, adRemICMS?, vICMSMonoOp?, pDif?, vICMSMonoDif?, vICMSMono?, qBCMonoDif?, adRemICMSDif?.
- ICMS60 (60): orig, CST, [vBCSTRet, pST, vICMSSubstituto?, vICMSSTRet], [vBCFCPSTRet, pFCPSTRet, vFCPSTRet], [pRedBCEfet, vBCEfet, pICMSEfet, vICMSEfet].
- ICMS61 (61): orig, CST, qBCMonoRet?, adRemICMSRet, vICMSMonoRet.
- ICMS70 (70): orig, CST, modBC, pRedBC, vBC, pICMS, vICMS, [vBCFCP,pFCP,vFCP], modBCST, pMVAST?, pRedBCST?, vBCST, pICMSST, vICMSST, [vBCFCPST,pFCPST,vFCPST], [vICMSDeson, motDesICMS(3,9,12), indDeduzDeson?], [vICMSSTDeson, motDesICMSST(3,9,12)].
- ICMS90 (90): orig, CST, [modBC, vBC, pRedBC?, cBenefRBC?, pICMS, [vICMSOp,pDif,vICMSDif]?, vICMS, [vBCFCP,pFCP,vFCP]?, [pFCPDif,vFCPDif,vFCPEfet?]?]?, [modBCST, pMVAST?, pRedBCST?, vBCST, pICMSST, vICMSST, [vBCFCPST,pFCPST,vFCPST]?]?, [vICMSDeson, motDesICMS(3,9,12), indDeduzDeson?]?, [vICMSSTDeson, motDesICMSST]?.
- ICMSPart (partilha, CST 10|20|90): orig, CST, modBC, vBC, pRedBC?, pICMS, vICMS, modBCST, pMVAST?, pRedBCST?, vBCST, pICMSST, vICMSST, [vBCFCPST,pFCPST,vFCPST]?, pBCOp, UFST (UF enum incl. EX), [vICMSDeson, motDesICMS(9,10,11), indDeduzDeson?]?.
- ICMSST (CST 41|60, ST retida interestadual): orig, CST, vBCSTRet, pST?, vICMSSubstituto?, vICMSSTRet, [vBCFCPSTRet,pFCPSTRet,vFCPSTRet]?, vBCSTDest, vICMSSTDest, [pRedBCEfet,vBCEfet,pICMSEfet,vICMSEfet]?.
- ICMSSN101 (101): orig, CSOSN, pCredSN, vCredICMSSN.
- ICMSSN102 (102|103|300|400): orig?, CSOSN.
- ICMSSN201 (201): orig, CSOSN, modBCST, pMVAST?, pRedBCST?, vBCST, pICMSST, vICMSST, [vBCFCPST,pFCPST,vFCPST]?, pCredSN, vCredICMSSN.
- ICMSSN202 (202|203): orig, CSOSN, modBCST, pMVAST?, pRedBCST?, vBCST, pICMSST, vICMSST, [vBCFCPST,pFCPST,vFCPST]?.
- ICMSSN500 (500): orig, CSOSN, [vBCSTRet,pST,vICMSSubstituto?,vICMSSTRet]?, [vBCFCPSTRet,pFCPSTRet,vFCPSTRet]?, [pRedBCEfet,vBCEfet,pICMSEfet,vICMSEfet]?.
- ICMSSN900 (900): orig?, CSOSN, [modBC,vBC,pRedBC?,pICMS,vICMS]?, [modBCST,pMVAST?,pRedBCST?,vBCST,pICMSST,vICMSST,[vBCFCPST,pFCPST,vFCPST]?]?, [pCredSN,vCredICMSSN]?.
- ICMSPrevistoPagtoAntecip (new): vICMSPrevisto.

CST -> group map (cst_icms.js / csosn.js field `grupos`): 00:ICMS00 | 02:ICMS02 | 10:ICMS10+ICMSPart | 15:ICMS15 | 20:ICMS20+ICMSPart | 30:ICMS30 | 40:ICMS40 | 41:ICMS40+ICMSST | 50:ICMS40 | 51:ICMS51 | 53:ICMS53 | 60:ICMS60+ICMSST | 61:ICMS61 | 70:ICMS70 | 90:ICMS90+ICMSPart.
CSOSN: 101:SN101 | 102,103,300,400:SN102 | 201:SN201 | 202,203:SN202 | 500:SN500 | 900:SN900.
ICMSPart and ICMSST are chosen by the operation, not by the CST alone, so the product (or the operation) must say which. Enums: modBC 0-3 (table mod_bc); modBCST 0-6 (mod_bc_st); motDesICMS subset varies per group (table mot_des_icms has 13 codes: 1,3,4,5,6,7,8,9,10,11,12,16,90); motDesICMSST 3,9,12; indDeduzDeson 0|1.

**IPI** (TIpi): CNPJProd?, cSelo? (1-60), qSelo? (1-12 digits), cEnq (1-3 chars), choice { IPITrib{ CST(00,49,50,99), choice{ [vBC, pIPI] | [qUnid TDec_1204v, vUnid TDec_1104] }, vIPI } | IPINT{ CST(01,02,03,04,05,51,52,53,54,55) } }.
**II**: vBC, vDespAdu, vII, vIOF (all required).
**ISSQN** (service; name only): vBC, vAliq, vISSQN, cMunFG, cListServ, vDeducao?, vOutro?, vDescIncond?, vDescCond?, vISSRet?, indISS(1-7), cServico?, cMun?, cPais?, nProcesso?, indIncentivo(1,2).
**PIS** choice: PISAliq{CST 01|02, vBC, pPIS, vPIS} | PISQtde{CST 03, qBCProd, vAliqProd, vPIS} | PISNT{CST 04-09} | PISOutr{CST 49,50,51,52,53,54,55,56,60,61,62,63,64,65,66,67,70,71,72,73,74,75,98,99; choice{[vBC,pPIS] | [qBCProd,vAliqProd]}, vPIS}.
**PISST** (no CST): choice{[vBC,pPIS] | [qBCProd,vAliqProd]}, vPIS, indSomaPISST? (0,1). **COFINS/COFINSST** identical with COFINS names.
**ICMSUFDest**: vBCUFDest, vBCFCPUFDest?, pFCPUFDest?, pICMSUFDest, pICMSInter (enum 4.00|7.00|12.00), pICMSInterPart, vFCPUFDest?, vICMSUFDest, vICMSUFRemet.
**IS** (TIS): CSTIS (3 digits), cClassTribIS (6), [vBCIS, pIS, adRemIS?, [uTrib(1-6), qTrib]?, vIS]? (whole group optional).
**IBSCBS** (TTribNFe): CST (3), cClassTrib (6), indDoacao? (1), then a choice [0..1] of:
- gIBSCBS (TCIBS_NFe): vBC; gRedBC? {vRedBCIBS?, vRedBCCBS?}; gIBSUF{pIBSUF, gDif?{pDif,vDif}, gDevTrib?{pDevTrib?,vDevTrib}, gRed?{pRedAliq,pAliqEfet}, vIBSUF}; gIBSMun{pIBSMun, gDif?, gDevTrib?, gRed?, vIBSMun}; vIBS; gCBS{pCBS, indTransicao408?(1), gDif?, gDevTrib?, gRed?, gALCZFMCBS?{tpALCZFMCBS(1,2), nProcSuframa?(8-12), pAliqEfetRegCBS, vTribRegCBS}, vCBS}; gTribRegular?{CSTReg, cClassTribReg, pAliqEfetRegIBSUF, vTribRegIBSUF, pAliqEfetRegIBSMun, vTribRegIBSMun, pAliqEfetRegCBS, vTribRegCBS}; gTribCompraGov?{pAliqIBSUF, vTribIBSUF, pAliqIBSMun, vTribIBSMun, pAliqCBS, vTribCBS}.
- gIBSCBSMono (TMonofasia; required inside this branch): [choice{ gIBSMonoAdRem{gMonoPadrao?{qBCMono,adRemIBS,vIBSMono}, gMonoReten?{qBCMonoReten,adRemIBSReten,vIBSMonoReten}, gMonoRet?{vIBSMonoRet}, gpBioDiferenca?{qBCBioComb,vIBSDiferenca}} | gIBSMonoAdValorem{gMonoPadrao?{vBCMono,pAliqMonoUF,vIBSMonoUF,pAliqMonoMun,vIBSMonoMun,vIBSMono}, gMonoReten?{vBCMonoReten,pAliqMonoReten,vIBSMonoReten}, gMonoRet?, gpBioDiferenca?} }]?, [same for CBS: gCBSMonoAdRem{... adRemCBS, vCBSMono ...} | gCBSMonoAdValorem{... pAliqMonoCBS ...}]?, vTotIBSMonoItem, vTotCBSMonoItem.
- gTransfCred{competApur, vIBS, vCBS}.
- gAjusteCompet{competApur, vIBS, vCBS}.
Then, outside that choice and in sequence: gTribSN? {gIBSSN?{pIBSSN,vIBSSN}, gCBSSN{pCBSSN,vCBSSN}} (Simples Nacional); gEstornoCred? {vIBSEstCred, vCBSEstCred, dPerda?}; choice [0..1] { gCredPresOper{vBCCredPres, cCredPres(2 digits), xDecPag? (fixed declaration text enum), gIBSCredPres?{pCredPres, choice{vCredPres|vCredPresCondSus}}, gCBSCredPres?{same}} | gCredPresIBSZFM{competApur, tpCredPresIBSZFM(0-4), vCredPresIBSZFM} }.

### 4.4 Totals (`NFe/infNFe/total`; Appendix C)
`vProdLiqTot`?; `ICMSTot` [1..1] in this ORDER: vBC, vICMS, vICMSDeson, vFCPUFDest?, vICMSUFDest?, vICMSUFRemet?, vFCP, vBCST, vST, vFCPST, vFCPSTRet, qBCMono?, vICMSMono?, qBCMonoReten?, vICMSMonoReten?, qBCMonoRet?, vICMSMonoRet?, vProd, vFrete, vSeg, vDesc, vII, vIPI, vIPIDevol, vPIS, vCOFINS, vOutro, vNF, vTotTrib?;
`ISSQNtot`?; `retTrib`?; `ISTot`? {vIS}; `IBSCBSTot`? {vBCIBSCBS; gIBS?{gIBSUF{vDif,vDevTrib,vIBSUF}, gIBSMun{vDif,vDevTrib,vIBSMun}, vIBS, vCredPres, vCredPresCondSus}; gCBS?{vDif,vDevTrib,vCBS,vCredPres,vCredPresCondSus}; gMono?{vIBSMono,vCBSMono,vIBSMonoReten,vCBSMonoReten,vIBSMonoRet,vCBSMonoRet}; gEstornoCred?{vIBSEstCred,vCBSEstCred}; gTribSN?{vIBSSN,vCBSSN}}; `vNFTot`? (NF total with IBS/CBS/IS "por fora").


# Appendix A: det/imposto exact outline (generated from the XSD)
Notation: `[min..max]`; `<SEQUENCE>/<CHOICE>` with occurrence; TDec_1302 money 13.2; TDec_0302a04 rate; `...Opc` zero not allowed; `Torig` enum 0-8; `CST [1..1]: ENUM[..]` lists the allowed values.
```
<SEQUENCE> [1..1]
  vTotTrib [0..1] : TDec_1302
  <CHOICE> [0..1]
    <SEQUENCE> [1..1]
      ICMS [1..1]
        <CHOICE> [1..1]
          ICMS00 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[00]
              modBC [1..1]: ENUM[0; 1; 2; 3]
              vBC [1..1] : TDec_1302
              pICMS [1..1] : TDec_0302a04
              vICMS [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                pFCP [1..1] : TDec_0302a04Opc
                vFCP [1..1] : TDec_1302
          ICMS02 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[02]
              qBCMono [0..1] : TDec_1104v
              adRemICMS [1..1] : TDec_0302a04
              vICMSMono [1..1] : TDec_1302
          ICMS10 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[10]
              modBC [1..1]: ENUM[0; 1; 2; 3]
              vBC [1..1] : TDec_1302
              pICMS [1..1] : TDec_0302a04
              vICMS [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCP [1..1] : TDec_1302
                pFCP [1..1] : TDec_0302a04Opc
                vFCP [1..1] : TDec_1302
              modBCST [1..1]: ENUM[0; 1; 2; 3; 4; 5; 6]
              pMVAST [0..1] : TDec_0302a04Opc
              pRedBCST [0..1] : TDec_0302a04Opc
              vBCST [1..1] : TDec_1302
              pICMSST [1..1] : TDec_0302a04
              vICMSST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCPST [1..1] : TDec_1302
                pFCPST [1..1] : TDec_0302a04Opc
                vFCPST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vICMSSTDeson [1..1] : TDec_1302
                motDesICMSST [1..1]: ENUM[3; 9; 12]
          ICMS15 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[15]
              qBCMono [0..1] : TDec_1104v
              adRemICMS [1..1] : TDec_0302a04
              vICMSMono [1..1] : TDec_1302
              qBCMonoReten [0..1] : TDec_1104v
              adRemICMSReten [1..1] : TDec_0302a04
              vICMSMonoReten [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                pRedAdRem [1..1] : TDec_0302Max100
                motRedAdRem [1..1]: ENUM[1; 9]
          ICMS20 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[20]
              modBC [1..1]: ENUM[0; 1; 2; 3]
              pRedBC [1..1] : TDec_0302a04
              vBC [1..1] : TDec_1302
              pICMS [1..1] : TDec_0302a04
              vICMS [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCP [1..1] : TDec_1302
                pFCP [1..1] : TDec_0302a04Opc
                vFCP [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vICMSDeson [1..1] : TDec_1302
                motDesICMS [1..1]: ENUM[3; 9; 10; 11; 12]
                indDeduzDeson [0..1]: ENUM[0; 1]
          ICMS30 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[30]
              modBCST [1..1]: ENUM[0; 1; 2; 3; 4; 5; 6]
              pMVAST [0..1] : TDec_0302a04Opc
              pRedBCST [0..1] : TDec_0302a04Opc
              vBCST [1..1] : TDec_1302
              pICMSST [1..1] : TDec_0302a04
              vICMSST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCPST [1..1] : TDec_1302
                pFCPST [1..1] : TDec_0302a04Opc
                vFCPST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vICMSDeson [1..1] : TDec_1302
                motDesICMS [1..1]: ENUM[6; 7; 9]
                indDeduzDeson [0..1]: ENUM[0; 1]
          ICMS40 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[40; 41; 50]
              <SEQUENCE> [0..1]
                vICMSDeson [1..1] : TDec_1302
                motDesICMS [1..1]: ENUM[1; 3; 4; 5; 6; 7; 8; 9; 10; 11; 16; 90]
                indDeduzDeson [0..1]: ENUM[0; 1]
          ICMS51 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[51]
              modBC [0..1]: ENUM[0; 1; 2; 3]
              pRedBC [0..1] : TDec_0302a04
              cBenefRBC [0..1] : (pattern=[!-ÿ]{8}|[!-ÿ]{10})
              vBC [0..1] : TDec_1302
              pICMS [0..1] : TDec_0302a04
              vICMSOp [0..1] : TDec_1302
              pDif [0..1] : TDec_0302a04Max100
              vICMSDif [0..1] : TDec_1302
              vICMS [0..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCP [1..1] : TDec_1302
                pFCP [1..1] : TDec_0302a04Opc
                vFCP [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                pFCPDif [1..1] : TDec_0302a04Opc
                vFCPDif [1..1] : TDec_1302
                vFCPEfet [0..1] : TDec_1302
          ICMS53 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[53]
              qBCMono [0..1] : TDec_1104v
              adRemICMS [0..1] : TDec_0302a04
              vICMSMonoOp [0..1] : TDec_1302
              pDif [0..1] : TDec_0302a04Max100
              vICMSMonoDif [0..1] : TDec_1302
              vICMSMono [0..1] : TDec_1302
              qBCMonoDif [0..1] : TDec_1104v
              adRemICMSDif [0..1] : TDec_0302a04
          ICMS60 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[60]
              <SEQUENCE> [0..1]
                vBCSTRet [1..1] : TDec_1302
                pST [1..1] : TDec_0302a04Opc
                vICMSSubstituto [0..1] : TDec_1302
                vICMSSTRet [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCPSTRet [1..1] : TDec_1302
                pFCPSTRet [1..1] : TDec_0302a04Opc
                vFCPSTRet [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                pRedBCEfet [1..1] : TDec_0302a04Opc
                vBCEfet [1..1] : TDec_1302
                pICMSEfet [1..1] : TDec_0302a04Opc
                vICMSEfet [1..1] : TDec_1302
          ICMS61 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[61]
              qBCMonoRet [0..1] : TDec_1104v
              adRemICMSRet [1..1] : TDec_0302a04
              vICMSMonoRet [1..1] : TDec_1302
          ICMS70 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[70]
              modBC [1..1]: ENUM[0; 1; 2; 3]
              pRedBC [1..1] : TDec_0302a04
              vBC [1..1] : TDec_1302
              pICMS [1..1] : TDec_0302a04
              vICMS [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCP [1..1] : TDec_1302
                pFCP [1..1] : TDec_0302a04Opc
                vFCP [1..1] : TDec_1302
              modBCST [1..1]: ENUM[0; 1; 2; 3; 4; 5; 6]
              pMVAST [0..1] : TDec_0302a04Opc
              pRedBCST [0..1] : TDec_0302a04Opc
              vBCST [1..1] : TDec_1302
              pICMSST [1..1] : TDec_0302a04
              vICMSST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCPST [1..1] : TDec_1302
                pFCPST [1..1] : TDec_0302a04Opc
                vFCPST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vICMSDeson [1..1] : TDec_1302
                motDesICMS [1..1]: ENUM[3; 9; 12]
                indDeduzDeson [0..1]: ENUM[0; 1]
              <SEQUENCE> [0..1]
                vICMSSTDeson [1..1] : TDec_1302
                motDesICMSST [1..1]: ENUM[3; 9; 12]
          ICMS90 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[90]
              <SEQUENCE> [0..1]
                modBC [1..1]: ENUM[0; 1; 2; 3]
                vBC [1..1] : TDec_1302
                pRedBC [0..1] : TDec_0302a04Opc
                cBenefRBC [0..1] : (pattern=[!-ÿ]{8}|[!-ÿ]{10})
                pICMS [1..1] : TDec_0302a04
                <SEQUENCE> [0..1]
                  vICMSOp [1..1] : TDec_1302
                  pDif [1..1] : TDec_0302a04Max100
                  vICMSDif [1..1] : TDec_1302
                vICMS [1..1] : TDec_1302
                <SEQUENCE> [0..1]
                  vBCFCP [1..1] : TDec_1302
                  pFCP [1..1] : TDec_0302a04Opc
                  vFCP [1..1] : TDec_1302
                <SEQUENCE> [0..1]
                  pFCPDif [1..1] : TDec_0302a04Opc
                  vFCPDif [1..1] : TDec_1302
                  vFCPEfet [0..1] : TDec_1302
              <SEQUENCE> [0..1]
                modBCST [1..1]: ENUM[0; 1; 2; 3; 4; 5; 6]
                pMVAST [0..1] : TDec_0302a04Opc
                pRedBCST [0..1] : TDec_0302a04Opc
                vBCST [1..1] : TDec_1302
                pICMSST [1..1] : TDec_0302a04
                vICMSST [1..1] : TDec_1302
                <SEQUENCE> [0..1]
                  vBCFCPST [1..1] : TDec_1302
                  pFCPST [1..1] : TDec_0302a04Opc
                  vFCPST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vICMSDeson [1..1] : TDec_1302
                motDesICMS [1..1]: ENUM[3; 9; 12]
                indDeduzDeson [0..1]: ENUM[0; 1]
              <SEQUENCE> [0..1]
                vICMSSTDeson [1..1] : TDec_1302
                motDesICMSST [1..1]: ENUM[3; 9; 12]
          ICMSPart [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[10; 20; 90]
              modBC [1..1]: ENUM[0; 1; 2; 3]
              vBC [1..1] : TDec_1302
              pRedBC [0..1] : TDec_0302a04Opc
              pICMS [1..1] : TDec_0302a04
              vICMS [1..1] : TDec_1302
              modBCST [1..1]: ENUM[0; 1; 2; 3; 4; 5; 6]
              pMVAST [0..1] : TDec_0302a04Opc
              pRedBCST [0..1] : TDec_0302a04Opc
              vBCST [1..1] : TDec_1302
              pICMSST [1..1] : TDec_0302a04
              vICMSST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCPST [1..1] : TDec_1302
                pFCPST [1..1] : TDec_0302a04Opc
                vFCPST [1..1] : TDec_1302
              pBCOp [1..1] : TDec_0302a04Opc
              UFST [1..1] : TUf() ENUM[AC; AL; AM; AP; BA; CE; DF; ES; GO; MA; MG; MS; MT; PA; PB; PE; PI; PR; RJ; RN; RO; RR; RS; SC; SE; SP; TO; EX]
              <SEQUENCE> [0..1]
                vICMSDeson [1..1] : TDec_1302
                motDesICMS [1..1]: ENUM[9; 10; 11]
                indDeduzDeson [0..1]: ENUM[0; 1]
          ICMSST [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CST [1..1]: ENUM[41; 60]
              vBCSTRet [1..1] : TDec_1302
              pST [0..1] : TDec_0302a04Opc
              vICMSSubstituto [0..1] : TDec_1302
              vICMSSTRet [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCPSTRet [1..1] : TDec_1302
                pFCPSTRet [1..1] : TDec_0302a04Opc
                vFCPSTRet [1..1] : TDec_1302
              vBCSTDest [1..1] : TDec_1302
              vICMSSTDest [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                pRedBCEfet [1..1] : TDec_0302a04Opc
                vBCEfet [1..1] : TDec_1302
                pICMSEfet [1..1] : TDec_0302a04Opc
                vICMSEfet [1..1] : TDec_1302
          ICMSSN101 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CSOSN [1..1]: ENUM[101]
              pCredSN [1..1] : TDec_0302a04
              vCredICMSSN [1..1] : TDec_1302
          ICMSSN102 [1..1]
            <SEQUENCE> [1..1]
              orig [0..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CSOSN [1..1]: ENUM[102; 103; 300; 400]
          ICMSSN201 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CSOSN [1..1]: ENUM[201]
              modBCST [1..1]: ENUM[0; 1; 2; 3; 4; 5; 6]
              pMVAST [0..1] : TDec_0302a04Opc
              pRedBCST [0..1] : TDec_0302a04Opc
              vBCST [1..1] : TDec_1302
              pICMSST [1..1] : TDec_0302a04
              vICMSST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCPST [1..1] : TDec_1302
                pFCPST [1..1] : TDec_0302a04Opc
                vFCPST [1..1] : TDec_1302
              pCredSN [1..1] : TDec_0302a04
              vCredICMSSN [1..1] : TDec_1302
          ICMSSN202 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CSOSN [1..1]: ENUM[202; 203]
              modBCST [1..1]: ENUM[0; 1; 2; 3; 4; 5; 6]
              pMVAST [0..1] : TDec_0302a04Opc
              pRedBCST [0..1] : TDec_0302a04Opc
              vBCST [1..1] : TDec_1302
              pICMSST [1..1] : TDec_0302a04
              vICMSST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCPST [1..1] : TDec_1302
                pFCPST [1..1] : TDec_0302a04Opc
                vFCPST [1..1] : TDec_1302
          ICMSSN500 [1..1]
            <SEQUENCE> [1..1]
              orig [1..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CSOSN [1..1]: ENUM[500]
              <SEQUENCE> [0..1]
                vBCSTRet [1..1] : TDec_1302
                pST [1..1] : TDec_0302a04Opc
                vICMSSubstituto [0..1] : TDec_1302
                vICMSSTRet [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                vBCFCPSTRet [1..1] : TDec_1302
                pFCPSTRet [1..1] : TDec_0302a04Opc
                vFCPSTRet [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                pRedBCEfet [1..1] : TDec_0302a04Opc
                vBCEfet [1..1] : TDec_1302
                pICMSEfet [1..1] : TDec_0302a04Opc
                vICMSEfet [1..1] : TDec_1302
          ICMSSN900 [1..1]
            <SEQUENCE> [1..1]
              orig [0..1] : Torig() ENUM[0; 1; 2; 3; 4; 5; 6; 7; 8]
              CSOSN [1..1]: ENUM[900]
              <SEQUENCE> [0..1]
                modBC [1..1]: ENUM[0; 1; 2; 3]
                vBC [1..1] : TDec_1302
                pRedBC [0..1] : TDec_0302a04Opc
                pICMS [1..1] : TDec_0302a04
                vICMS [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                modBCST [1..1]: ENUM[0; 1; 2; 3; 4; 5; 6]
                pMVAST [0..1] : TDec_0302a04Opc
                pRedBCST [0..1] : TDec_0302a04Opc
                vBCST [1..1] : TDec_1302
                pICMSST [1..1] : TDec_0302a04
                vICMSST [1..1] : TDec_1302
                <SEQUENCE> [0..1]
                  vBCFCPST [1..1] : TDec_1302
                  pFCPST [1..1] : TDec_0302a04Opc
                  vFCPST [1..1] : TDec_1302
              <SEQUENCE> [0..1]
                pCredSN [1..1] : TDec_0302a04
                vCredICMSSN [1..1] : TDec_1302
          ICMSPrevistoPagtoAntecip [1..1]
            <SEQUENCE> [1..1]
              vICMSPrevisto [1..1] : TDec_1302
      IPI [0..1] : TIpi
        <SEQUENCE> [1..1]
          CNPJProd [0..1] : TCnpj
          cSelo [0..1] : (minLength=1 maxLength=60)
          qSelo [0..1] : (pattern=[0-9]{1,12})
          cEnq [1..1] : (minLength=1 maxLength=3)
          <CHOICE> [1..1]
            IPITrib [1..1]
              <SEQUENCE> [1..1]
                CST [1..1]: ENUM[00; 49; 50; 99]
                <CHOICE> [1..1]
                  <SEQUENCE> [1..1]
                    vBC [1..1] : TDec_1302
                    pIPI [1..1] : TDec_0302a04
                  <SEQUENCE> [1..1]
                    qUnid [1..1] : TDec_1204v
                    vUnid [1..1] : TDec_1104
                vIPI [1..1] : TDec_1302
            IPINT [1..1]
              <SEQUENCE> [1..1]
                CST [1..1]: ENUM[01; 02; 03; 04; 05; 51; 52; 53; 54; 55]
      II [0..1]
        <SEQUENCE> [1..1]
          vBC [1..1] : TDec_1302
          vDespAdu [1..1] : TDec_1302
          vII [1..1] : TDec_1302
          vIOF [1..1] : TDec_1302
    <SEQUENCE> [1..1]
      IPI [0..1] : TIpi
        <SEQUENCE> [1..1]
          CNPJProd [0..1] : TCnpj
          cSelo [0..1] : (minLength=1 maxLength=60)
          qSelo [0..1] : (pattern=[0-9]{1,12})
          cEnq [1..1] : (minLength=1 maxLength=3)
          <CHOICE> [1..1]
            IPITrib [1..1]
              <SEQUENCE> [1..1]
                CST [1..1]: ENUM[00; 49; 50; 99]
                <CHOICE> [1..1]
                  <SEQUENCE> [1..1]
                    vBC [1..1] : TDec_1302
                    pIPI [1..1] : TDec_0302a04
                  <SEQUENCE> [1..1]
                    qUnid [1..1] : TDec_1204v
                    vUnid [1..1] : TDec_1104
                vIPI [1..1] : TDec_1302
            IPINT [1..1]
              <SEQUENCE> [1..1]
                CST [1..1]: ENUM[01; 02; 03; 04; 05; 51; 52; 53; 54; 55]
      ISSQN [1..1]
        <SEQUENCE> [1..1]
          vBC [1..1] : TDec_1302
          vAliq [1..1] : TDec_0302a04
          vISSQN [1..1] : TDec_1302
          cMunFG [1..1] : TCodMunIBGE(pattern=[0-9]{7})
          cListServ [1..1] : TCListServ(pattern=[0-9]{2}.[0-9]{2})
          vDeducao [0..1] : TDec_1302Opc
          vOutro [0..1] : TDec_1302Opc
          vDescIncond [0..1] : TDec_1302Opc
          vDescCond [0..1] : TDec_1302Opc
          vISSRet [0..1] : TDec_1302Opc
          indISS [1..1]: ENUM[1; 2; 3; 4; 5; 6; 7]
          cServico [0..1] : (minLength=1 maxLength=20)
          cMun [0..1] : TCodMunIBGE(pattern=[0-9]{7})
          cPais [0..1] : (pattern=[0-9]{1,4})
          nProcesso [0..1] : (minLength=1 maxLength=30)
          indIncentivo [1..1]: ENUM[1; 2]
  PIS [0..1]
    <CHOICE> [1..1]
      PISAliq [1..1]
        <SEQUENCE> [1..1]
          CST [1..1]: ENUM[01; 02]
          vBC [1..1] : TDec_1302
          pPIS [1..1] : TDec_0302a04
          vPIS [1..1] : TDec_1302
      PISQtde [1..1]
        <SEQUENCE> [1..1]
          CST [1..1]: ENUM[03]
          qBCProd [1..1] : TDec_1204v
          vAliqProd [1..1] : TDec_1104v
          vPIS [1..1] : TDec_1302
      PISNT [1..1]
        <SEQUENCE> [1..1]
          CST [1..1]: ENUM[04; 05; 06; 07; 08; 09]
      PISOutr [1..1]
        <SEQUENCE> [1..1]
          CST [1..1]: ENUM[49; 50; 51; 52; 53; 54; 55; 56; 60; 61; 62; 63; 64; 65; 66; 67; 70; 71; 72; 73; 74; 75; 98; 99]
          <CHOICE> [1..1]
            <SEQUENCE> [1..1]
              vBC [1..1] : TDec_1302
              pPIS [1..1] : TDec_0302a04
            <SEQUENCE> [1..1]
              qBCProd [1..1] : TDec_1204v
              vAliqProd [1..1] : TDec_1104v
          vPIS [1..1] : TDec_1302
  PISST [0..1]
    <SEQUENCE> [1..1]
      <CHOICE> [1..1]
        <SEQUENCE> [1..1]
          vBC [1..1] : TDec_1302Opc
          pPIS [1..1] : TDec_0302a04
        <SEQUENCE> [1..1]
          qBCProd [1..1] : TDec_1204
          vAliqProd [1..1] : TDec_1104
      vPIS [1..1] : TDec_1302
      indSomaPISST [0..1]: ENUM[0; 1]
  COFINS [0..1]
    <CHOICE> [1..1]
      COFINSAliq [1..1]
        <SEQUENCE> [1..1]
          CST [1..1]: ENUM[01; 02]
          vBC [1..1] : TDec_1302
          pCOFINS [1..1] : TDec_0302a04
          vCOFINS [1..1] : TDec_1302
      COFINSQtde [1..1]
        <SEQUENCE> [1..1]
          CST [1..1]: ENUM[03]
          qBCProd [1..1] : TDec_1204v
          vAliqProd [1..1] : TDec_1104v
          vCOFINS [1..1] : TDec_1302
      COFINSNT [1..1]
        <SEQUENCE> [1..1]
          CST [1..1]: ENUM[04; 05; 06; 07; 08; 09]
      COFINSOutr [1..1]
        <SEQUENCE> [1..1]
          CST [1..1]: ENUM[49; 50; 51; 52; 53; 54; 55; 56; 60; 61; 62; 63; 64; 65; 66; 67; 70; 71; 72; 73; 74; 75; 98; 99]
          <CHOICE> [1..1]
            <SEQUENCE> [1..1]
              vBC [1..1] : TDec_1302
              pCOFINS [1..1] : TDec_0302a04
            <SEQUENCE> [1..1]
              qBCProd [1..1] : TDec_1204v
              vAliqProd [1..1] : TDec_1104v
          vCOFINS [1..1] : TDec_1302
  COFINSST [0..1]
    <SEQUENCE> [1..1]
      <CHOICE> [1..1]
        <SEQUENCE> [1..1]
          vBC [1..1] : TDec_1302
          pCOFINS [1..1] : TDec_0302a04
        <SEQUENCE> [1..1]
          qBCProd [1..1] : TDec_1204
          vAliqProd [1..1] : TDec_1104
      vCOFINS [1..1] : TDec_1302
      indSomaCOFINSST [0..1]: ENUM[0; 1]
  ICMSUFDest [0..1]
    <SEQUENCE> [1..1]
      vBCUFDest [1..1] : TDec_1302
      vBCFCPUFDest [0..1] : TDec_1302
      pFCPUFDest [0..1] : TDec_0302a04
      pICMSUFDest [1..1] : TDec_0302a04
      pICMSInter [1..1]: ENUM[4.00; 7.00; 12.00]
      pICMSInterPart [1..1] : TDec_0302a04
      vFCPUFDest [0..1] : TDec_1302
      vICMSUFDest [1..1] : TDec_1302
      vICMSUFRemet [1..1] : TDec_1302
  IS [0..1] : TIS
    <SEQUENCE> [1..1]
      CSTIS [1..1] : TCST(pattern=\d{3})
      cClassTribIS [1..1] : TcClassTrib(pattern=\d{6})
      <SEQUENCE> [0..1]
        vBCIS [1..1] : TDec1302RTC?)
        pIS [1..1] : TDec_0302_04RTC
        adRemIS [0..1] : TDec_0302_04RTC
        <SEQUENCE> [0..1]
          uTrib [1..1] : (minLength=1 maxLength=6)
          qTrib [1..1] : TDec_1104OpRTC
        vIS [1..1] : TDec1302RTC?)
  IBSCBS [0..1] : TTribNFe
    <SEQUENCE> [1..1]
      CST [1..1] : TCST(pattern=\d{3})
      cClassTrib [1..1] : TcClassTrib(pattern=\d{6})
      indDoacao [0..1] : TIndDoacao ENUM[1]
      <CHOICE> [0..1]
        gIBSCBS [1..1] : TCIBS_NFe
          <SEQUENCE> [1..1]
            vBC [1..1] : TDec1302RTC?)
            gRedBC [0..1]
              <SEQUENCE> [1..1]
                vRedBCIBS [0..1] : TDec1302RTC?)
                vRedBCCBS [0..1] : TDec1302RTC?)
            <SEQUENCE> [1..1]
              gIBSUF [1..1]
                <SEQUENCE> [1..1]
                  pIBSUF [1..1] : TDec_0302_04RTC
                  gDif [0..1] : TDif
                    <SEQUENCE> [1..1]
                      pDif [1..1] : TDec_0302_04RTC
                      vDif [1..1] : TDec1302RTC?)
                  gDevTrib [0..1] : TDevTrib
                    <SEQUENCE> [1..1]
                      pDevTrib [0..1] : TDec_0302_04RTC
                      vDevTrib [1..1] : TDec1302RTC?)
                  gRed [0..1] : TRed
                    <SEQUENCE> [1..1]
                      pRedAliq [1..1] : TDec_0302_04RTC
                      pAliqEfet [1..1] : TDec_0302_04RTC
                  vIBSUF [1..1] : TDec1302RTC?)
              gIBSMun [1..1]
                <SEQUENCE> [1..1]
                  pIBSMun [1..1] : TDec_0302_04RTC
                  gDif [0..1] : TDif
                    <SEQUENCE> [1..1]
                      pDif [1..1] : TDec_0302_04RTC
                      vDif [1..1] : TDec1302RTC?)
                  gDevTrib [0..1] : TDevTrib
                    <SEQUENCE> [1..1]
                      pDevTrib [0..1] : TDec_0302_04RTC
                      vDevTrib [1..1] : TDec1302RTC?)
                  gRed [0..1] : TRed
                    <SEQUENCE> [1..1]
                      pRedAliq [1..1] : TDec_0302_04RTC
                      pAliqEfet [1..1] : TDec_0302_04RTC
                  vIBSMun [1..1] : TDec1302RTC?)
              vIBS [1..1] : TDec1302RTC?)
            gCBS [1..1]
              <SEQUENCE> [1..1]
                pCBS [1..1] : TDec_0302_04RTC
                indTransicao408 [0..1]: ENUM[1]
                gDif [0..1] : TDif
                  <SEQUENCE> [1..1]
                    pDif [1..1] : TDec_0302_04RTC
                    vDif [1..1] : TDec1302RTC?)
                gDevTrib [0..1] : TDevTrib
                  <SEQUENCE> [1..1]
                    pDevTrib [0..1] : TDec_0302_04RTC
                    vDevTrib [1..1] : TDec1302RTC?)
                gRed [0..1] : TRed
                  <SEQUENCE> [1..1]
                    pRedAliq [1..1] : TDec_0302_04RTC
                    pAliqEfet [1..1] : TDec_0302_04RTC
                gALCZFMCBS [0..1] : TALCZFMCBS_NFe
                  <SEQUENCE> [1..1]
                    tpALCZFMCBS [1..1]: ENUM[1; 2]
                    nProcSuframa [0..1] : (minLength=8 maxLength=12)
                    pAliqEfetRegCBS [1..1] : TDec_0302_04RTC
                    vTribRegCBS [1..1] : TDec1302RTC?)
                vCBS [1..1] : TDec1302RTC?)
            gTribRegular [0..1] : TTribRegular
              <SEQUENCE> [1..1]
                CSTReg [1..1] : TCST(pattern=\d{3})
                cClassTribReg [1..1] : TcClassTrib(pattern=\d{6})
                pAliqEfetRegIBSUF [1..1] : TDec_0302_04RTC
                vTribRegIBSUF [1..1] : TDec1302RTC?)
                pAliqEfetRegIBSMun [1..1] : TDec_0302_04RTC
                vTribRegIBSMun [1..1] : TDec1302RTC?)
                pAliqEfetRegCBS [1..1] : TDec_0302_04RTC
                vTribRegCBS [1..1] : TDec1302RTC?)
            gTribCompraGov [0..1] : TTribCompraGov
              <SEQUENCE> [1..1]
                pAliqIBSUF [1..1] : TDec_0302_04RTC
                vTribIBSUF [1..1] : TDec1302RTC?)
                pAliqIBSMun [1..1] : TDec_0302_04RTC
                vTribIBSMun [1..1] : TDec1302RTC?)
                pAliqCBS [1..1] : TDec_0302_04RTC
                vTribCBS [1..1] : TDec1302RTC?)
        gIBSCBSMono [1..1] : TMonofasia
          <SEQUENCE> [1..1]
            <SEQUENCE> [0..1]
              <CHOICE> [1..1]
                gIBSMonoAdRem [0..1]
                  <SEQUENCE> [1..1]
                    gMonoPadrao [0..1]
                      <SEQUENCE> [1..1]
                        qBCMono [1..1] : TDec1104RTC?)
                        adRemIBS [1..1] : TDec_0302_04RTC
                        vIBSMono [1..1] : TDec1302RTC?)
                    gMonoReten [0..1]
                      <SEQUENCE> [1..1]
                        qBCMonoReten [1..1] : TDec1104RTC?)
                        adRemIBSReten [1..1] : TDec_0302_04RTC
                        vIBSMonoReten [1..1] : TDec1302RTC?)
                    gMonoRet [0..1]
                      <SEQUENCE> [1..1]
                        vIBSMonoRet [1..1] : TDec1302RTC?)
                    gpBioDiferenca [0..1]
                      <SEQUENCE> [1..1]
                        qBCBioComb [1..1] : TDec1104RTC?)
                        vIBSDiferenca [1..1] : TDec1302RTC?)
                gIBSMonoAdValorem [0..1]
                  <SEQUENCE> [1..1]
                    gMonoPadrao [0..1]
                      <SEQUENCE> [1..1]
                        vBCMono [1..1] : TDec1302RTC?)
                        pAliqMonoUF [1..1] : TDec_0302_04RTC
                        vIBSMonoUF [1..1] : TDec1302RTC?)
                        pAliqMonoMun [1..1] : TDec_0302_04RTC
                        vIBSMonoMun [1..1] : TDec1302RTC?)
                        vIBSMono [1..1] : TDec1302RTC?)
                    gMonoReten [0..1]
                      <SEQUENCE> [1..1]
                        vBCMonoReten [1..1] : TDec1302RTC?)
                        pAliqMonoReten [1..1] : TDec_0302_04RTC
                        vIBSMonoReten [1..1] : TDec1302RTC?)
                    gMonoRet [0..1]
                      <SEQUENCE> [1..1]
                        vIBSMonoRet [1..1] : TDec1302RTC?)
                    gpBioDiferenca [0..1]
                      <SEQUENCE> [1..1]
                        qBCBioComb [1..1] : TDec1104RTC?)
                        vIBSDiferenca [1..1] : TDec1302RTC?)
            <SEQUENCE> [0..1]
              <CHOICE> [1..1]
                gCBSMonoAdRem [0..1]
                  <SEQUENCE> [1..1]
                    gMonoPadrao [0..1]
                      <SEQUENCE> [1..1]
                        qBCMono [1..1] : TDec1104RTC?)
                        adRemCBS [1..1] : TDec_0302_04RTC
                        vCBSMono [1..1] : TDec1302RTC?)
                    gMonoReten [0..1]
                      <SEQUENCE> [1..1]
                        qBCMonoReten [1..1] : TDec1104RTC?)
                        adRemCBSReten [1..1] : TDec_0302_04RTC
                        vCBSMonoReten [1..1] : TDec1302RTC?)
                    gMonoRet [0..1]
                      <SEQUENCE> [1..1]
                        vCBSMonoRet [1..1] : TDec1302RTC?)
                    gpBioDiferenca [0..1]
                      <SEQUENCE> [1..1]
                        qBCBioComb [1..1] : TDec1104RTC?)
                        vCBSDiferenca [1..1] : TDec1302RTC?)
                gCBSMonoAdValorem [0..1]
                  <SEQUENCE> [1..1]
                    gMonoPadrao [0..1]
                      <SEQUENCE> [1..1]
                        vBCMono [1..1] : TDec1302RTC?)
                        pAliqMonoCBS [1..1] : TDec_0302_04RTC
                        vCBSMono [1..1] : TDec1302RTC?)
                    gMonoReten [0..1]
                      <SEQUENCE> [1..1]
                        vBCMonoReten [1..1] : TDec1302RTC?)
                        pAliqMonoReten [1..1] : TDec_0302_04RTC
                        vCBSMonoReten [1..1] : TDec1302RTC?)
                    gMonoRet [0..1]
                      <SEQUENCE> [1..1]
                        vCBSMonoRet [1..1] : TDec1302RTC?)
                    gpBioDiferenca [0..1]
                      <SEQUENCE> [1..1]
                        qBCBioComb [1..1] : TDec1104RTC?)
                        vCBSDiferenca [1..1] : TDec1302RTC?)
            vTotIBSMonoItem [1..1] : TDec1302RTC?)
            vTotCBSMonoItem [1..1] : TDec1302RTC?)
        gTransfCred [1..1] : TTransfCred
          <SEQUENCE> [1..1]
            competApur [1..1] : TCompetApur(minInclusive=2025-01)
            vIBS [1..1] : TDec1302RTC?)
            vCBS [1..1] : TDec1302RTC?)
        gAjusteCompet [1..1] : TAjusteCompet
          <SEQUENCE> [1..1]
            competApur [1..1] : TCompetApur(minInclusive=2025-01)
            vIBS [1..1] : TDec1302RTC?)
            vCBS [1..1] : TDec1302RTC?)
      gTribSN [0..1] : TTribSN
        <SEQUENCE> [1..1]
          gIBSSN [0..1]
            <SEQUENCE> [1..1]
              pIBSSN [1..1] : TDec_0302_04RTC
              vIBSSN [1..1] : TDec1302RTC?)
          gCBSSN [1..1]
            <SEQUENCE> [1..1]
              pCBSSN [1..1] : TDec_0302_04RTC
              vCBSSN [1..1] : TDec1302RTC?)
      gEstornoCred [0..1] : TEstornoCred_NFe
        <SEQUENCE> [1..1]
          vIBSEstCred [1..1] : TDec1302RTC?)
          vCBSEstCred [1..1] : TDec1302RTC?)
          dPerda [0..1] : TDataRTC
      <CHOICE> [0..1]
        gCredPresOper [1..1] : TCredPresOper
          <SEQUENCE> [1..1]
            vBCCredPres [1..1] : TDec1302RTC?)
            cCredPres [1..1] : TcCredPres(pattern=\d{2})
            xDecPag [0..1]: ENUM[Declaro, para fins de apropriação do crédito presumido solicitado, relativo à operação registrada no documento fiscal eletrônico: I - já ter efetuado o pagamen
            gIBSCredPres [0..1] : TCredPres
              <SEQUENCE> [1..1]
                pCredPres [1..1] : TDec_0302_04RTC
                <CHOICE> [1..1]
                  vCredPres [1..1] : TDec1302RTC?)
                  vCredPresCondSus [1..1] : TDec1302RTC?)
            gCBSCredPres [0..1] : TCredPres
              <SEQUENCE> [1..1]
                pCredPres [1..1] : TDec_0302_04RTC
                <CHOICE> [1..1]
                  vCredPres [1..1] : TDec1302RTC?)
                  vCredPresCondSus [1..1] : TDec1302RTC?)
        gCredPresIBSZFM [1..1] : TCredPresIBSZFM
          <SEQUENCE> [1..1]
            competApur [1..1] : TCompetApur(minInclusive=2025-01)
            tpCredPresIBSZFM [1..1] : TTpCredPresIBSZFM ENUM[0; 1; 2; 3; 4]
            vCredPresIBSZFM [1..1] : TDec1302RTC?)
```

# Appendix B: det/prod outline (with short docs)
```
<SEQUENCE> [1..1]
  cProd [1..1] : (maxLength=60 minLength=1)  // Código do produto ou serviço. Preencher com CFOP caso se trate de itens não
  cEAN [1..1] : (pattern=SEM GTIN|[0-9]{0}|[0-9]{8}|[0-9]{12,14})  // GTIN (Global Trade Item Number) do produto, antigo código EAN ou código de 
  cBarra [0..1] : (maxLength=30 minLength=3)  // Codigo de barras diferente do padrão GTIN
  xProd [1..1] : (maxLength=120 minLength=1)  // Descrição do produto ou serviço
  NCM [1..1] : (pattern=[0-9]{2}|[0-9]{8})  // Código NCM (8 posições), será permitida a informação do gênero (posição do 
  NVE [0..8] : (pattern=[A-Z]{2}[0-9]{4})  // Nomenclatura de Valor aduaneio e Estatístico
  <SEQUENCE> [0..1]
    CEST [1..1] : (pattern=[0-9]{7})  // Codigo especificador da Substuicao Tributaria - CEST, que identifica a merc
    indEscala [0..1]: ENUM[S; N]  // 
    CNPJFab [0..1] : TCnpj  // CNPJ do Fabricante da Mercadoria, obrigatório para produto em escala NÃO re
  cBenef [0..1] : (pattern=([!-ÿ]{8}|[!-ÿ]{10}|SEM CBENEF)?)  // 
  gCred [0..4]  // Grupo de informações sobre o CréditoPresumido
    <SEQUENCE> [1..1]
      cCredPresumido [1..1] : (pattern=[!-ÿ]{8}|[!-ÿ]{10})  // Código de Benefício Fiscal de Crédito Presumido na UF aplicado ao item
      pCredPresumido [1..1] : TDec_0302a04  // Percentual do Crédito Presumido
      vCredPresumido [1..1] : TDec_1302  // Valor do Crédito Presumido
  tpCredPresIBSZFM [0..1] : TTpCredPresIBSZFM ENUM[0; 1; 2; 3; 4]  // Classificação para subapuração do IBS na ZFM
  EXTIPI [0..1] : (pattern=[0-9]{2,3})  // Código EX TIPI (3 posições)
  nDPI [0..1] : (pattern=20[0-9]{13})  // Número do DPI - Demonstrativo de Produto Internado
  CFOP [1..1] : (pattern=[1,2,3,5,6,7]{1}[0-9]{3})  // Cfop
  uCom [1..1] : (maxLength=6 minLength=1)  // Unidade comercial
  qCom [1..1] : TDec_1104v  // Quantidade Comercial do produto, alterado para aceitar de 0 a 4 casas decim
  vUnCom [1..1] : TDec_1110v  // Valor unitário de comercialização - alterado para aceitar 0 a 10 casas deci
  vProd [1..1] : TDec_1302  // Valor bruto do produto ou serviço.
  <SEQUENCE> [0..1]
    vUnComLiq [1..1] : TDec_1110v  // Valor Líquido Unitário do Produto ou Serviço (sem tributos)
    vProdLiq [1..1] : TDec_1302  // Valor Líquido do Produto ou Serviço (sem tributos)
  cEANTrib [1..1] : (pattern=SEM GTIN|[0-9]{0}|[0-9]{8}|[0-9]{12,14})  // GTIN (Global Trade Item Number) da unidade tributável, antigo código EAN ou
  cBarraTrib [0..1] : (maxLength=30 minLength=3)  // Código de barras da unidade tributável diferente do padrão GTIN
  uTrib [1..1] : (maxLength=6 minLength=1)  // Unidade Tributável
  qTrib [1..1] : TDec_1104v  // Quantidade Tributável - alterado para aceitar de 0 a 4 casas decimais e 11 
  vUnTrib [1..1] : TDec_1110v  // Valor unitário de tributação - alterado para aceitar 0 a 10 casas decimais 
  vFrete [0..1] : TDec_1302Opc  // Valor Total do Frete
  vSeg [0..1] : TDec_1302Opc  // Valor Total do Seguro
  vDesc [0..1] : TDec_1302Opc  // Valor do Desconto
  vOutro [0..1] : TDec_1302Opc  // Outras despesas acessórias
  indTot [1..1]: ENUM[0; 1]  // Este campo deverá ser preenchido com: 0 – o valor do item (vProd) não compõ
  indBemMovelUsado [0..1]: ENUM[1; 2; 3]  // Indicador de fornecimento de bem móvel usado: 1 - Aquisição ou revenda de B
  cAtivSN [0..1]: ENUM[01; 02; 03; 04; 90]  // Código de atividade do Simples Nacional: 01 - Revenda de mercadorias, venda
  DI [0..100]  // Declaração de Importação (NT 2011/004)
    <SEQUENCE> [1..1]
      nDI [1..1] : (minLength=1 maxLength=15)  // Número do Documento de Importação (DI, DSI, DIRE, DUImp) (NT2011/004)
      dDI [1..1] : TData
      xLocDesemb [1..1] : (minLength=1 maxLength=60)  // Local do desembaraço aduaneiro
      UFDesemb [1..1] : TUfEmi() ENUM[AC; AL; AM; AP; BA; CE; DF; ES; GO; MA; MG; MS; MT; PA; PB; PE; PI; PR; RJ; RN; RO; RR; RS; SC; SE; SP; TO]  // UF onde ocorreu o desembaraço aduaneiro
      dDesemb [1..1] : TData
      tpViaTransp [1..1]: ENUM[1; 2; 3; 4; 5; 6; 7; 8; 9; 10; 11; 12; 13]  // Via de transporte internacional informada na DI ou na Declaração Única de I
      vAFRMM [0..1] : TDec_1302  // Valor Adicional ao frete para renovação de marinha mercante
      tpIntermedio [1..1]: ENUM[1; 2; 3]  // Forma de Importação quanto a intermediação 1-por conta propria;2-por conta 
      <CHOICE> [0..1]
        CNPJ [1..1] : TCnpj  // CNPJ do adquirente ou do encomendante
        CPF [1..1] : TCpf(maxLength=11 pattern=[0-9]{11})  // CPF do adquirente ou do encomendante
      UFTerceiro [0..1] : TUfEmi() ENUM[AC; AL; AM; AP; BA; CE; DF; ES; GO; MA; MG; MS; MT; PA; PB; PE; PI; PR; RJ; RN; RO; RR; RS; SC; SE; SP; TO]  // Sigla da UF do adquirente ou do encomendante
      cExportador [1..1] : (minLength=1 maxLength=60)  // Código do exportador (usado nos sistemas internos de informação do emitente
      adi [1..999]  // Adições (NT 2011/004)
        <SEQUENCE> [1..1]
          nAdicao [0..1] : (pattern=[1-9]{1}[0-9]{0,2})  // Número da Adição
          nSeqAdic [1..1] : (pattern=[1-9]{1}[0-9]{0,4})  // Número seqüencial do item
          cFabricante [1..1] : (minLength=1 maxLength=60)  // Código do fabricante estrangeiro (usado nos sistemas internos de informação
          vDescDI [0..1] : TDec_1302Opc  // Valor do desconto do item
          nDraw [0..1] : (minLength=1 maxLength=20)  // Número do ato concessório de Drawback
  detExport [0..500]  // Detalhe da exportação
    <SEQUENCE> [1..1]
      nDraw [0..1] : (minLength=1 maxLength=20)  // Número do ato concessório de Drawback
      exportInd [0..1]  // Exportação indireta
        <SEQUENCE> [1..1]
          nRE [1..1] : (pattern=[0-9]{0,12})  // Registro de exportação
          chNFe [1..1] : TChNFe(maxLength=44 pattern=[0-9]{6}[0-9A-Z]{12}[0-9]{26})  // Chave de acesso da NF-e recebida para exportação
          qExport [1..1] : TDec_1104v  // Quantidade do item efetivamente exportado
  xPed [0..1] : (minLength=1 maxLength=15)  // pedido de compra - Informação de interesse do emissor para controle do B2B.
  nItemPed [0..1] : (pattern=[0-9]{1,6})  // Número do Item do Pedido de Compra - Identificação do número do item do ped
  nFCI [0..1] : TGuid(pattern=[A-F0-9]{8}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{12})  // Número de controle da FCI - Ficha de Conteúdo de Importação.
  rastro [0..500]  // 
    <SEQUENCE> [1..1]
      nLote [1..1] : (minLength=1 maxLength=20)  // Número do lote do produto.
      qLote [1..1] : TDec_0803v  // Quantidade de produto no lote.
      dFab [1..1] : TData
      dVal [1..1] : TData
      cAgreg [0..1] : (minLength=1 maxLength=20)  // 
  infProdNFF [0..1]  // Informações mais detalhadas do produto (usada na NFF)
    <SEQUENCE> [1..1]
      cProdFisco [1..1] : (length=14)  // Código Fiscal do Produto
      cOperNFF [1..1] : (pattern=[0-9]{1,5})  // Código da operação selecionada na NFF e relacionada ao item
  infProdEmb [0..1]  // Informações mais detalhadas do produto (usada na NFF)
    <SEQUENCE> [1..1]
      xEmb [1..1] : (maxLength=8 minLength=1)  // Embalagem do produto
      qVolEmb [1..1] : TDec_0803v  // Volume do produto na embalagem
      uEmb [1..1] : (maxLength=8 minLength=1)  // Unidade de Medida da Embalagem
  <CHOICE> [0..1]
    veicProd [1..1]  // Veículos novos
      <SEQUENCE> [1..1]
        tpOp [1..1]: ENUM[0; 1; 2; 3]  // Tipo da Operação (1 - Venda concessionária; 2 - Faturamento direto; 3 - Ven
        chassi [1..1] : (length=17 pattern=[A-Z0-9]+)  // Chassi do veículo - VIN (código-identificação-veículo)
        cCor [1..1] : (minLength=1 maxLength=4)  // Cor do veículo (código de cada montadora)
        xCor [1..1] : (minLength=1 maxLength=40)  // Descrição da cor
        pot [1..1] : (minLength=1 maxLength=4)  // Potência máxima do motor do veículo em cavalo vapor (CV). (potência-veículo
        cilin [1..1] : (minLength=1 maxLength=4)  // Capacidade voluntária do motor expressa em centímetros cúbicos (CC). (cilin
        pesoL [1..1] : (minLength=1 maxLength=9)  // Peso líquido
        pesoB [1..1] : (minLength=1 maxLength=9)  // Peso bruto
        nSerie [1..1] : (minLength=1 maxLength=9)  // Serial (série)
        tpComb [1..1] : (minLength=1 maxLength=2)  // Tipo de combustível-Tabela RENAVAM: 01-Álcool; 02-Gasolina; 03-Diesel; 16-Á
        nMotor [1..1] : (minLength=1 maxLength=21)  // Número do motor
        CMT [1..1] : (minLength=1 maxLength=9)  // CMT-Capacidade Máxima de Tração - em Toneladas 4 casas decimais
        dist [1..1] : (minLength=1 maxLength=4)  // Distância entre eixos
        anoMod [1..1] : (pattern=[0-9]{4})  // Ano Modelo de Fabricação
        anoFab [1..1] : (pattern=[0-9]{4})  // Ano de Fabricação
        tpPint [1..1] : (length=1)  // Tipo de pintura
        tpVeic [1..1] : (pattern=[0-9]{1,2})  // Tipo de veículo (utilizar tabela RENAVAM)
        espVeic [1..1] : (pattern=[0-9]{1})  // Espécie de veículo (utilizar tabela RENAVAM)
        VIN [1..1] : (length=1) ENUM[R; N]  // Informa-se o veículo tem VIN (chassi) remarcado. R-Remarcado N-NormalVIN
        condVeic [1..1]: ENUM[1; 2; 3]  // Condição do veículo (1 - acabado; 2 - inacabado; 3 - semi-acabado)
        cMod [1..1] : (pattern=[0-9]{1,6})  // Código Marca Modelo (utilizar tabela RENAVAM)
        cCorDENATRAN [1..1] : (minLength=1 maxLength=2 pattern=[0-9]{1,2})  // Código da Cor Segundo as regras de pré-cadastro do DENATRAN: 01-AMARELO;02-
        lota [1..1] : (minLength=1 maxLength=3 pattern=[0-9]{1,3})  // Quantidade máxima de permitida de passageiros sentados, inclusive motorista
        tpRest [1..1]: ENUM[0; 1; 2; 3; 4; 9]  // Restrição 0 - Não há; 1 - Alienação Fiduciária; 2 - Arrendamento Mercantil;
    med [1..1]  // grupo do detalhamento de Medicamentos e de matérias-primas farmacêuticas
      <SEQUENCE> [1..1]
        cProdANVISA [1..1] : (pattern=[0-9]{11}|[0-9]{13}|ISENTO)  // Utilizar o número do registro ANVISA ou preencher com o literal “ISENTO”, n
        xMotivoIsencao [0..1] : (minLength=1 maxLength=255)  // Obs.: Para medicamento isento de registro na ANVISA, informar o número da d
        vPMC [1..1] : TDec_1302  // Preço Máximo ao Consumidor.
    arma [1..500]  // Armamentos
      <SEQUENCE> [1..1]
        tpArma [1..1]: ENUM[0; 1]  // Indicador do tipo de arma de fogo (0 - Uso permitido; 1 - Uso restrito)
        nSerie [1..1] : (minLength=1 maxLength=15)  // Número de série da arma
        nCano [1..1] : (minLength=1 maxLength=15)  // Número de série do cano
        descr [1..1] : (minLength=1 maxLength=256)  // Descrição completa da arma, compreendendo: calibre, marca, capacidade, tipo
    comb [1..1]  // Informar apenas para operações com combustíveis líquidos
      <SEQUENCE> [1..1]
        cProdANP [1..1] : (pattern=[0-9]{9})  // Código de produto da ANP. codificação de produtos do SIMP (http://www.anp.g
        descANP [1..1] : (minLength=2 maxLength=95)  // Descrição do Produto conforme ANP. Utilizar a descrição de produtos do Sist
        pGLP [0..1] : TDec_0302a04Max100  // Percentual do GLP derivado do petróleo no produto GLP (cProdANP=210203001).
        pGNn [0..1] : TDec_0302a04Max100  // Percentual de gás natural nacional - GLGNn para o produto GLP (cProdANP=210
        pGNi [0..1] : TDec_0302a04Max100  // Percentual de gás natural importado GLGNi para o produto GLP (cProdANP=2102
        vPart [0..1] : TDec_1302  // Valor de partida (cProdANP=210203001). Deve ser informado neste campo o val
        CODIF [0..1] : (pattern=[0-9]{1,21})  // Código de autorização / registro do CODIF. Informar apenas quando a UF util
        qTemp [0..1] : TDec_1204temperatura  // Quantidade de combustível faturada à temperatura ambiente. Informar quando 
        UFCons [1..1] : TUf() ENUM[AC; AL; AM; AP; BA; CE; DF; ES; GO; MA; MG; MS; MT; PA; PB; PE; PI; PR; RJ; RN; RO; RR; RS; SC; SE; SP; TO; EX]  // Sigla da UF de Consumo
        CIDE [0..1]  // CIDE Combustíveis
          <SEQUENCE> [1..1]
            qBCProd [1..1] : TDec_1204v  // BC do CIDE ( Quantidade comercializada)
            vAliqProd [1..1] : TDec_1104  // Alíquota do CIDE (em reais)
            vCIDE [1..1] : TDec_1302  // Valor do CIDE
        encerrante [0..1]  // Informações do grupo de &quot;encerrante&quot;
          <SEQUENCE> [1..1]
            nBico [1..1] : (pattern=[0-9]{1,3})  // Numero de identificação do Bico utilizado no abastecimento
            nBomba [0..1] : (pattern=[0-9]{1,3})  // Numero de identificação da bomba ao qual o bico está interligado
            nTanque [1..1] : (pattern=[0-9]{1,3})  // Numero de identificação do tanque ao qual o bico está interligado
            vEncIni [1..1] : TDec_1203  // Valor do Encerrante no ínicio do abastecimento
            vEncFin [1..1] : TDec_1203  // Valor do Encerrante no final do abastecimento
        pBio [0..1] : TDec_03v00a04Max100Opc  // Percentual do índice de mistura do Biodiesel (B100) no Óleo Diesel B instit
        origComb [0..30]  // Grupo indicador da origem do combustível
          <SEQUENCE> [1..1]
            indImport [1..1]: ENUM[0; 1]  // Indicador de importação 0=Nacional; 1=Importado;
            cUFOrig [1..1] : TCodUfIBGE() ENUM[11; 12; 13; 14; 15; 16; 17; 21; 22; 23; 24; 25; 26; 27; 28; 29; 31; 32; 33; 35; 41; 42; 43; 50; 51; 52; 53]  // UF de origem do produtor ou do importado
            pOrig [1..1] : TDec_03v00a04Max100Opc  // Percentual originário para a UF
    nRECOPI [1..1] : (maxLength=20 pattern=[0-9]{20})  // Número do RECOPI
    identProd [1..1]  // Identificação do Produto
      <SEQUENCE> [1..1]
        tpIdentProd [0..1]: ENUM[01; 02; 03; 04; 05; 90; 91; 99]  // Tipo da Identificação do Produto: 01=RENAVAM; 02=TIE / PRPM (Embarcações); 
        cIdentProd [0..1] : (minLength=2 maxLength=50)  // Código de Identificação do Produto
        indAutomotor [0..1]: ENUM[0; 1]  // Identificador de Veículo Automotor: 0=Não é veículo automotor; 1=Veículo au
```

# Appendix C: total outline
```
<SEQUENCE> [1..1]
  vProdLiqTot [0..1] : TDec_1302
  ICMSTot [1..1]
    <SEQUENCE> [1..1]
      vBC [1..1] : TDec_1302
      vICMS [1..1] : TDec_1302
      vICMSDeson [1..1] : TDec_1302
      vFCPUFDest [0..1] : TDec_1302
      vICMSUFDest [0..1] : TDec_1302
      vICMSUFRemet [0..1] : TDec_1302
      vFCP [1..1] : TDec_1302
      vBCST [1..1] : TDec_1302
      vST [1..1] : TDec_1302
      vFCPST [1..1] : TDec_1302
      vFCPSTRet [1..1] : TDec_1302
      qBCMono [0..1] : TDec_1302
      vICMSMono [0..1] : TDec_1302
      qBCMonoReten [0..1] : TDec_1302
      vICMSMonoReten [0..1] : TDec_1302
      qBCMonoRet [0..1] : TDec_1302
      vICMSMonoRet [0..1] : TDec_1302
      vProd [1..1] : TDec_1302
      vFrete [1..1] : TDec_1302
      vSeg [1..1] : TDec_1302
      vDesc [1..1] : TDec_1302
      vII [1..1] : TDec_1302
      vIPI [1..1] : TDec_1302
      vIPIDevol [1..1] : TDec_1302
      vPIS [1..1] : TDec_1302
      vCOFINS [1..1] : TDec_1302
      vOutro [1..1] : TDec_1302
      vNF [1..1] : TDec_1302
      vTotTrib [0..1] : TDec_1302
  ISSQNtot [0..1]
    <SEQUENCE> [1..1]
      vServ [0..1] : TDec_1302Opc
      vBC [0..1] : TDec_1302Opc
      vISS [0..1] : TDec_1302Opc
      vPIS [0..1] : TDec_1302Opc
      vCOFINS [0..1] : TDec_1302Opc
      dCompet [1..1] : TData
      vDeducao [0..1] : TDec_1302Opc
      vOutro [0..1] : TDec_1302Opc
      vDescIncond [0..1] : TDec_1302Opc
      vDescCond [0..1] : TDec_1302Opc
      vISSRet [0..1] : TDec_1302Opc
      cRegTrib [0..1]: ENUM[1; 2; 3; 4; 5; 6]
  retTrib [0..1]
    <SEQUENCE> [1..1]
      vRetPIS [0..1] : TDec_1302Opc
      vRetCOFINS [0..1] : TDec_1302Opc
      vRetCSLL [0..1] : TDec_1302Opc
      vBCIRRF [0..1] : TDec_1302Opc
      vIRRF [0..1] : TDec_1302Opc
      vBCRetPrev [0..1] : TDec_1302Opc
      vRetPrev [0..1] : TDec_1302Opc
  ISTot [0..1] : TISTot
    <SEQUENCE> [1..1]
      vIS [1..1] : TDec1302RTC?)
  IBSCBSTot [0..1] : TIBSCBSMonoTot
    <SEQUENCE> [1..1]
      vBCIBSCBS [1..1] : TDec1302RTC?)
      gIBS [0..1]
        <SEQUENCE> [1..1]
          gIBSUF [1..1]
            <SEQUENCE> [1..1]
              vDif [1..1] : TDec1302RTC?)
              vDevTrib [1..1] : TDec1302RTC?)
              vIBSUF [1..1] : TDec1302RTC?)
          gIBSMun [1..1]
            <SEQUENCE> [1..1]
              vDif [1..1] : TDec1302RTC?)
              vDevTrib [1..1] : TDec1302RTC?)
              vIBSMun [1..1] : TDec1302RTC?)
          vIBS [1..1] : TDec1302RTC?)
          vCredPres [1..1] : TDec1302RTC?)
          vCredPresCondSus [1..1] : TDec1302RTC?)
      gCBS [0..1]
        <SEQUENCE> [1..1]
          vDif [1..1] : TDec1302RTC?)
          vDevTrib [1..1] : TDec1302RTC?)
          vCBS [1..1] : TDec1302RTC?)
          vCredPres [1..1] : TDec1302RTC?)
          vCredPresCondSus [1..1] : TDec1302RTC?)
      gMono [0..1]
        <SEQUENCE> [1..1]
          vIBSMono [1..1] : TDec1302RTC?)
          vCBSMono [1..1] : TDec1302RTC?)
          vIBSMonoReten [1..1] : TDec1302RTC?)
          vCBSMonoReten [1..1] : TDec1302RTC?)
          vIBSMonoRet [1..1] : TDec1302RTC?)
          vCBSMonoRet [1..1] : TDec1302RTC?)
      gEstornoCred [0..1]
        <SEQUENCE> [1..1]
          vIBSEstCred [1..1] : TDec1302RTC?)
          vCBSEstCred [1..1] : TDec1302RTC?)
      gTribSN [0..1]
        <SEQUENCE> [1..1]
          vIBSSN [1..1] : TDec1302RTC?)
          vCBSSN [1..1] : TDec1302RTC?)
  vNFTot [0..1] : TDec_1302
```
