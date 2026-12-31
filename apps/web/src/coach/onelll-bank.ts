import { buildPredicateTables, countPressMoves, Cube, FACE_NAMES, invert, simplify } from '@rubik/engine';
import { LL_CASES } from './ll-cases';
import { topTurn } from './oll';
import { recognizePLL } from './pll';

// Single source of truth for 1-look PLL alternate algorithms (canonical U-top, F-front frame)
// and the direct-length trigger threshold shared by `findPLLVariants`, `bestOneLookPLLRow`,
// and `fastCanonicalLLCost16`.
export const PLL_VARIANT_TRIGGER_LEN = 14;
export const EXTRA_PLL_ALGS: readonly [string, string][] = [
  ['PLL Ua', "M2 U M U2 M' U M2"],
  ['PLL Ua', "R U' R U R U R U' R' U' R2"],
  ['PLL Ua', "R2 U' R' U' R U R U R U' R"],
  ['PLL Ub', "M2 U' M U2 M' U' M2"],
  ['PLL Ub', "R2 U R U R' U' R' U' R' U R'"],
  ['PLL Ub', "R' U R' U' R' U' R' U R U R2"],
  ['PLL H', "M2 U M2 U2 M2 U M2"],
  ['PLL H', "R2 U2 R U2 R2 U2 R2 U2 R U2 R2"],
  ['PLL Z', "M' U' M2 U' M2 U' M' U2 M2"],
  ['PLL Z', "M2 U M2 U M' U2 M2 U2 M'"],
  ['PLL T', "R U R' U' R' F R2 U' R' U' R U R' F'"],
  ['PLL T', "L' U' L U L F' L2 U L U L' U' L F"],
  ['PLL Jb', "R U R' F' R U R' U' R' F R2 U' R'"],
  ['PLL Ja', "L' U' L F L' U' L U L F' L2 U L"],
  ['PLL Ja', "R' U L' U2 R U' R' U2 R L"],
  ['PLL F', "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R"],
  ['PLL Y', "F R U' R' U' R U R' F' R U R' U' R' F R F'"],
  ['PLL V', "R' U R' U' y R' F' R2 U' R' U R' F R F y'"],
  ['PLL Aa', "R' F R' B2 R F' R' B2 R2"],
  ['PLL Ab', "R B' R F2 R' B R F2 R2"],
  ['PLL Ra', "R U' R' U' R U R D R' U' R D' R' U2 R'"],
  ['PLL Rb', "R' U2 R U2 R' F R U R' U' R' F' R2"],
  ['PLL Na', "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'"],
  ['PLL Nb', "R' U R U' R' F' U' F R U R' F R' F' R U' R"],
];

type FaceName = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';
type Ring = ReturnType<typeof recognizePLL>;

export interface OneLLLMatch {
  id: string;
  moves: string[];
}

export interface OneLLLBankStats {
  totalCases: number;
  totalWithAuf: number;
  generatorCount: number;
}

// 99.87% of all 3,894 non-PLL 1LLL cases have core <= 16 HTM (avg 12.63 HTM); 5 hardest Dot/edge-flip
// cases require 17 HTM core. Adding at most 1 pre-AUF and 1 post-AUF yields <= 19 HTM (within <= 18 + 2 AUF).
export const MAX_ONELLL_CORE_MOVES = 17;
export const MAX_ONELLL_TOTAL_MOVES = 19;

// 18 outer-face moves in fixed index order (0..17):
// 0..2 = U, 3..5 = R, 6..8 = F, 9..11 = D, 12..14 = L, 15..17 = B
const OUTER_MOVES = [
  'U', "U'", 'U2',
  'R', "R'", 'R2',
  'F', "F'", 'F2',
  'D', "D'", 'D2',
  'L', "L'", 'L2',
  'B', "B'", 'B2',
] as const;

const MOVE_ALPHABET = 'Uu0Rr1Ff2Dd3Ll4Bb5';
const MOVE_SUFFIXES = ['', "'", '2'] as const;
const INV_MOVE = [1, 0, 2, 4, 3, 5, 7, 6, 8, 10, 9, 11, 13, 12, 14, 16, 15, 17] as const;
const LR_MOVE = [1, 0, 2, 13, 12, 14, 7, 6, 8, 10, 9, 11, 4, 3, 5, 16, 15, 17] as const;

// Symmetry-reduced set of 1,198 genuine indivisible single-algorithm pure outer-layer 1LLL generators
// (6-17 HTM each, avg 12.63 HTM, zero mid-core F2L/OLL prefixes, zero slice/wide/rotation moves),
// discovered offline via F2L-keyed meet-in-the-middle search over @rubik/engine's 3x3 cube group.
// Expanded via {id, LR-mirror, inverse, LR-inverse} and queried across 4 y-rotations x 4 pre-AUF x 4 post-AUF,
// covering ALL 3,894 / 3,894 canonical non-PLL 1LLL cases (ALL 61,920 / 61,920 non-PLL LL states).
const ONELLL_ENCODED_GENERATORS = [
  'fulULF,RUrUR0r,RulUruL,r2LFlFR,FRfLFrfl,RUrurFRf,rurFRfUR,RUrfluLF,RU1FR2UF,R0r0rFRf,F1F4f1F42,R01u1u10R,ruFUR',
  'urfR,R01FRfR0r,Rf0F0F1fR,rFr2Lfl21,R0RDr0Rd1,L2rDrd12l,r0rdL2lD1,lf310b13l,Fr0RfrF0fR,FUR0rURUrf,FurURUfr0R,Lu',
  'RUrl0RUr,RlUruL0R0r,r21luLU12R,rL2U2u2luR,rFRUrfRFuf,rFU2U20fUR,FUfurfLFRl,fluLUluLUF,RU1fuFU10r,RuflULFRu1,LF',
  'rfRlURur,fLFl02rfRf,LFRflFUruf,R0rufl0LUF,FRU1uRfrUR,rULuR0Fufl,LUfLFlFufl,flFRfuLUFr,lrfLulFLUR,R01FRFLFlF,R0',
  '12LfR2lF,LFU2ulULFl,r2LF4FRfLF,LFlURurLfl,ruRurUfUFR,LUFuRflFrf,LrflFR0F0f,LUFuRurUfl,l0l2rfR24F,24fURurF42,rL',
  'D2d4ULuR,1LdfDFRflR,rdLflDRfUF,42rFDfdR24,ru2dFUfD2R,rFr3Lbl31f,lU23r5dRd2,R0r2lBlb42,FRUrFrf1urf,Fru1u101urf,',
  'FURur2luLUF,LurUlURUrUR,RUrUlURuL0r,RUrURurUR0r,RUrUru1u10R,RU1u1u1010r,R0rLu2u2U2l,r210r2R012R,rULu2u2U2lR,R0',
  '1FRf0rFRf,RUrurF1Uruf,RUrUrFRfR0r,LFU2LF4UL0l,fURulUr0LUF,flu4UlFUL0l,lu4f4uLU20f,LFRurfuFUfl,FRUrUf0fLFl,rfR0',
  '12LFl21,r24F4FRuLul,l0LUF0R0ruf,r01Urur0FRf,RU1fuF1u10R,R0r0ruFURuf,LfLF4ULFUfl,2LF40LuFRUr,R0rufuFUR0r,LfL2uf',
  'uFUf4,l0LFR0rfl0L,fLFrf4ULuFR,rUF0Lfl0fUR,LFrfl2R2l0L,rflF1fuLUFr,RUrUfUF0Rur,LUFuFr2lFRf,FrfRf0FURUr,FuflULFr',
  'FR2,FURu1fLFRfl,FURu1fR0R0r,r2uLUFulFUR,R0r2LF4uLUF,Ruruf0F0R0r,LUFUful0LUl,Lfl0rFR020f,rFR0f0f0LFl,12L2RFrFl2',
  '1,LFrfR4URuLr,FrfuFRfur0R,FURur2ulULF,4rFlFL2lFRl,Frf0RUrU10r,rfLflFLfl2R,l04rFlFLfRl,LF02ulULF0l,RFr2u2rfru1,',
  'r210FUfU12R,LFUfuFrFR2l,L0rFR0rfR0l,rfl04Fr2l21,r210rFR012R,rLFl0LFrFl1,Rf3FrURf3Fr,Rf3Fr0Rf3Fr,RUrU1Dr0Rd1,RU',
  '1dRUrD10r,LUlU4Dr2Rd4,lU4Dr2Rd4uL,LufLFDrFRd4,Fu1Dr0Rd1Uf,LufLFrDFdR4,Rd1UfUFu1Dr,4DrfRdlFUfl,LU2DFdFu40L,R01F',
  'dFD210r,LDrfRdluF0f,Fr0dlfLD0fR,LDrFRdlUF0f,rfLDRFrdFlR,LDrfRdl0Fuf,Ru1dLFlD1Ur,Rd10fUFU1Dr,l04DfUFuFdl,l0fd4D',
  '2ufuL,rLDFdlFufUR,L213R3Fl2Rf,LurfLFDFdR4,l04231d1d2l,1dl2l3rD43r,2R3r202L5l2,Lf43rbR3lF4,42dR5rD2L0L,RUBu134F',
  '43R,rfUF1DlbLdr,RUf4dbD4FUr,f0FU1DlBLd1,lUF1D5d1f0L,r243rBR342R,l3rbR3lFlfl,l0F1DBd1fUL,1DlBLd1ufuF,F1DL5l3RDR',
  'f,f4d5l3frd2l,F13LbldRdfR,R0rf4BLb0LF,b12rB12l0RL,luL2brfRBUf,15R2LFlFr51,l0LUFRBUbrf,RBr4flFlRbr,rB4FlfLf4bR,',
  'LF1bRFrB12l,flb0BLFuRur,RUrU2lBlb42,l0LFRBUbUrf,flULF1brBur,flb0BuLFR0r,Rf0Bl0Lb0Fr,RUrfluBlb4F,rB4Fl2Lf4bR,Lf',
  'Lf1b3B124,Rbl5Rlf3F41,rB4FDFd24bR,l513FDfD15L,FRUrUfLfl20f,FRUrurfR0R0r,Fr2LflfRfR0r,F0fruRFrUR0f,fRU2rURu2urF',
  ',21FLf12rflFR,L2u2U2UluRur,LR0ruR04UruL,luLu2r2R0R0r,4frFlRFrFRfl,RFrUR0rURUfr,RF1u1u101ufr,RlURuLU1UR0r,RUr2l',
  'uLU2Rur,rFufuRFuruRf,rULu1Ulr0RUr,ruFu1U1Uf10r,ru2u1U1U210r,ruL0r2R2uR0l,1uRUf0r0RFuR,FURurUfufLFl,RFUfrFULfl0',
  'f,LUF0fUFRUrfl,luLuFRurfl0L,Rf0rUl0RuLFr,FrFR2lULul0L,LFUf0rfuFURl,RUrUr2LfR2lF,lUFrfuFURufL,RUrUR01fuFUR,Lul0',
  '4UFuflul,FUF1FLf124UL,Fur2R20Lf4UL,RUrUfUFUrFRf,LflFU2rf1urf,FlULFuR01FRF,R0F1u1U1UfUr,rfulFRfLFrUR,24UfRFufrF',
  '42,LUlfLFul0l0L,2UFrfRu20lUL,LUlf4ULululF,LFUfu4URuLUr,4uL0lfLFuLuL,luLUrFrLFlf1,R0ruRu1ufUFR,LfLFLu4ULf4F,FrF',
  'R2LU4U40l,RulUrUL0LflF,Fur2lfRfu2LF,rfu2UruRfrU1,FRfLuFUFr2Ul,RU1fLFRf4uLF,FURufLF1FR2l,L0fluLU2uful,L02RUrufU',
  'f0l,FrFRFLFlUlUL,r01U1UFRfR0r,42lfuRu1fRUl,rFURu1f1UruR,21FuLflFUf12,r2UFuLUful2R,l0LuLFUfu4uL,f42rFR24UlUL,LF',
  '0flULFUfUl,R0rurfuFU10r,FrfRuLuRUlUr,L2rFLFlFR0fl,RulUru4FUful,L0r2u2UFLFR4,f02U2lU4F4UL,Rur02LF40LuF,1UfUFRur',
  'Frfr,LULflFLflFul,10fUFuFRfr01,FUfL2rfRf4UL,1FLflRfR0l0L,fLf4uLU20Rur,RUrURu1FR2UF,RUrUR01ufUFR,RUrUrufUF1ur,R',
  'UrURurfluLF,LFu202U2UFul,l0L0L21Flf12,F0RfLFr2l20f,LU2rFLfR2lul,RF1u1UR0RUfr,luL2URu1fRUf,LUFufrlufUFR,L1fuRfr',
  'UF1Ul,Fr2u2rfru10R,LuFuflULfLF4,2u4FlflU2Lul,1U1UrufUFru1,FU2LfrFl2Ruf,rufUlFRfuLUF,LUfuFl2LFlUF,RFU1uRfRUru1,',
  'RUrU2L2rflFR,rfUl0FURufLF,1uRuRUrFrfU1,rF420F01F4fr,42lFUfulU424,r2LFlfL2RflF,RUrU2L1Flf12,RUruruFU1urf,F02ulU',
  'L2Rurf,1f1fLFl12RfR,fr2uFUL2Rfl2,r0F0F0f0L2lR,L0rUR0rlfUFR,RFU1u1fUF1fr,rufUF1UrUR0r,fLf1F4uLUf12,R0rUfuF0rFRf',
  ',FrfLFRfUFufl,LuFufufLFl0l,l0RuLUr2rfRf,FUfuf42rFR24,ruRur02LFlFR,rULuRU2rfRfl,RUr0rfuFU1Ur,lURuL0rfluLF,RUr0f',
  'uF0rFRf,RUr0fu2rf10r,FRUruRfLFrfl,R01u1u1UfUFR,LUlU4rflFR0l,R0rF1FLf12lF,rFU2rFR2ufuR,2UfRFu2LFrfl,LfluLUFlUL0',
  'l,FrfR0ru1u10R,l0LUluL0LflF,rf0LFr2lfRfR,L2rfRufuFUfl,rfUlU42rFl21,rfLurUluRFUR,rLurUluRfUFR,RUFURFrfrufr,rUlu',
  '4flFRFuf,FuluLu2r2Ruf,rfuFLufUFUlR,LUfuFlFrf1ur,L0rFRflf4f42,1u1FrfurUrU1,r04frFl2RFlR,10FRf1u1ur0r,FRU1ULuRUl',
  '0f,12RfR012LF1l,LFU20rfR0FUl,RFu1fuFU1Ufr,rfUlULul0LFR,l0LR021f1f0r,r4frF42Rfr21,FRf4FlUruLf4,Fu2LFlFuR0rf,Frf',
  'LfR2l0Lfl,lr0Lfl04Fl0R,rufURluLUrFR,LUfur2RluLFl,4U4fLFLfLFu4,rfRulU4rfl2R,RLF010101flr,Fu1dfD1fU121,1d10r2U2U',
  '1Dr,L2UrDRu1d12l,RuLu1d2D10lr,R02Drd2lUL0r,2UR3l0L3r2u2,rurdRuLr2lD1,RuL01d2DUluR,LrfLFRDrfRd4,RU1dfuFDU10r,1d',
  'RuFrfrD1UR,Lrd2DFRflfUF,LrdfDRuf0FUl,LFUfULDr2Rd4,LUlfD4uLU4dF,Ld2Dl01FrfU1,FDrURuRdfRur,L2UDRFrfdu2l,ruf0fdFu',
  'fD2R,fLFr2DfdFl2R,lu4fD2UFd2ul,LUD2uFUFuFdl,rdLFlDRuFrfR,l04fDFU2d2ul,rDf1UluL1FdR,RU10Fdf02D2R,rdLflD1urfUF,L',
  'U2Df0FdfUfl,rdLflDRflULF,LDrFR2rFRFdl,1Urf02Drdf0r,1dLFlDRufuFR,R212rfLF313l,R01uFd2UfD2R,FRd2lULU2D1f,F0flU4D',
  'rFRdl,lU4UDFufd4uL,LflFULDrfRdl,RL3Fr0Rf3r0l,fR3rulURL3rF,LUF0fLrDFdR4,1d2LFlFDFRfR,LUFUfLrD2dR4,R01uFdFDFUFR,',
  '1dLFlDRf0FUR,FrF4drdRD4R2,1DR3LFlDfRUF,2Urd4dfLF43R,1d2LDRd40LDR,rdl0lDrd42D1,fLf3RdrDr32l,r2l3lf1br24F,lU235l',
  '32ULUr,L2124F3B3f1L,f4ul0Rd5DruF,fU4RdbDrlfl2,RF1Dlu5ULdfr,FrfR01Dl5Ld1,4d5rfL0lFRD4,1Dl5Ld12LFlF,fLFRfLdBD4Fr',
  ',R0RDlBLd1fUF,fu4dR5rDLuLF,r234f3RfR0br,FR0f4dBD4Frf,F13FlBLf3RfR,R34B43L1fl2R,R4dBDr4FRurf,fld4drU5uR3F,Fu5Ul',
  'd1dr3Lf,RB13LFD4DRu2,lrbLflBFRfLF,RBrLFRlbLrfl,LUFufRlBUbur,42rfRf40BlbL,R01FR2lb0BLF,FRB0brufUl0L,Lf0rFR0F4BL',
  'b,10flbuBLUFu1,R0rlfUbuBuFL,RUBuL0lbrf0F,40Blb02rfRf4,R0flFrbf0BLF,lbUBLRFruRfr,l0L2rf1bRB1f,RUBubUrfluLF,fBLF',
  'lbRulUrL,45lFrFRL5l2l,r0RBLF02LF4b,RUrUf4BLb0LF,lbUruLRflBLF,R01FRFlBlb42,LflF0lbr0RBL,lbuBU42rfRfl,RUrUflbuBu',
  'LF,RUr0fulb0BLF,FURUbRB1fl0L,425rfR2lFL54,R4br213rBr24,luB42rdR24bL,Rf45lDLd54Fr,2d4BLbLD2R0r,5D4d5rlf0FRL,r3b',
  '4flBF3FR2,rF4BDFdbf4fR,FRUruRuruRUrf,FRu1uRur01Urf,rULuR0lfLulUF,f0ruRFur0Rf0F,lURuLU10RUrUR,lURu4urUluR0r,luL',
  'uR0r2r210r,l04urU2rl2RuR,1U1uruF1U1ufr,RFu1uRur01Ufr,RlU10LU10R212,RUrURlUruLR0r,RUrUR01uRur0R,RUrUr01U1U1ur,R',
  'UrU12r0r0121,RUrU1URU1uru1,RU1uruRURU10r,RuLurU40Rur0L,Rul01uruLU212,RurF1UfRFuRfR,RUrfL04u4ulUF,Ru1lU4u1U4ruL',
  ',R0FrF1frFr20r,R01l0LUl01uLr,R010r0R0r010R,r2Ru121ur0r21,rUFuf0RFrUR0f,rUluLuRUr2r21,rUR2R2u2U1uR2,rur21Ur2Ru1',
  '21,r0RUFrURfUF0f,1u1UF1U1uf1U1,RUrUfUFu2LFlF,F0Lfl04rfRF4f,f40Ru4Ur404UF,2R0Lfl020F0rf,lULuFrFR2LflF,rfl0Lul04',
  'fl2R,LurUlFufuRF0f,F0f0fLfr2lFRf,l0FrfR0LF020F,R01FRfRurUR0r,fuLFl02rfR2uF,rfl04Flul0RuL,FU2L2rflF1Urf,ruRFU1u',
  'fRUrur,r0RFU10r0RURf,Rf10201FrUFUf,lULUF0fRulUrL,lULfLf4fuF42l,LFR0ruRUr0ful,rfRfu2RUrULFl,LUflf0FLf02ul,l024F',
  '4FufUF0L,rUfrFRuf0f02R,Ru1LfR2rFl1Ur,L2ULFlufl0Lfl,rf40lFL0lflFR,L0lufLFululUL,LULf4UL0luLFl,LUF02luLU2Ufl,RuR',
  '0rufuFUR01,Lu1Fr0RfrUlUr,FL0luLulRUr0f,LUFuR0ruR0rfl,Rur0Lfr2RUFul,RURUFRf0ruFrf,4fufuFUF4ULFl,rF0FUlULFu2UR,2',
  'RUFuful0r4Fl,rFUFR0rufur21,F0fLfl20RUruf,RU1FR2U2URurf,L0luRLFruRflr,RUr2luLUFluLF,fUFrFR20luL0F,LurF101f1UlUr',
  ',10rURuR0Rf0FR,lFUfufL0rfR0F,r0Lf4uLuFl0RL,42lFlFUfuf424,fLFr214uLU12R,RufuFuRuruFrf,12RU2Ru1fRUfR,fuFr2L21flF',
  'ur,rLu2020fufluR,rFrfr0Rfr0RF1,lRu4ULrfuLU4F,r2Rfr2LRfrFlR,fUlUFRUrufLuF,LUFuR0rUR0rfl,4UlFLurlflFRf,Rurf0F0R0',
  'rfuF,210FLFl201frf,r0FU2r2R2uf0R,ruR0FRURF1fuf,F0LufrFRUFl0f,LFRflF1fRURur,2UfrFR2l0L2u2,l0l04FUflufLF,ruFr2uF',
  'U10ruR,Lf4fuLul0F4Fl,r0R0FRUrufrUR,R0rFrfufUF1ur,f02URu1fRUR0r,fLULUlu4FUL0l,2uFUFrflULuRF,fu2rfrulUruLr,LfL24',
  'ufuFU4f4,RLFR0R2Lf124r,fulUL2RurflUL,L0l0l0fLF040l,RUrfluL0FUfUF,fu2RuLr2lu20F,ruRUrUR0rf0FR,RUR20F1f02rur,FLF',
  'rlFRUluLu2,l0LuFuflU4flF,lu4fl2u2luLUF,ruf0LUlFL0RUl,FUfUFUrFR2lUL,FUfUF0rfR0R0r,L24RUrur4fRfl,LUF0f0lu4flFl,1',
  '21FUfrufUr21,FURurUR0rflUL,ruRUrF0LFl0fR,rfuLFUfu4ULFR,4uFuLUFuflfU4,flrU4U4U40RlF,RUrUR012LFlFR,RUr20FUfU2Rur',
  ',lUl04FRUrf404,RUrUR01fLfl2R,12RufUFLF40RL,RUrurfLfR240L,r2LFUluFULulR,L0FLflF0F020l,FU2L2rf4FRfUL,RUrUruRur0F',
  'Rf,LUlUluLUL0flF,LUlUlu4Fuf4UL,F0RLFrFR2lr0f,Luf0fUFuF0Ful,R0rfUfulU4FlF,RUr02LFlF0Rur,flULFURUlUruL,LUF0ru1u1',
  '0Rfl,212luLUL21FlF,LFRflF1fR0R0r,2U1fRFRu2ur0R,rU2LFUfulU2uR,r0RFuruR0Rurf,FURu1fR02LFlF,Rfu2rf1UFRf01,LFLRUlu',
  'rUfLu4,R0rU24uFlfU42,rUL2uf0fu2RUl,flu42l2uRuruF,RFu12LFlF1Ufr,FRulruLULf4UL,RUrflu4Fl0l0L,r2R0Lfl0F0LFl,rf0L0',
  'l0FULulR,luLUrF0rLflf1,RFu10R0R0Rufr,r0RUrU2L2RflF,l0LU2URu1fRUf,RL0rFUf0R0lUr,RL0rF0fuRUrUl,RFur0r0101ufr,LUl',
  'F0f0fL2Ufl,lUFU2luLU20fL,ru2uFRfrf0Ru2,LUlul0L0L0flF,RL01ufUF10lUr,R0r2L2Ufu4ULF,RUr2LFl0Fuf0F,rfL2l2uRur0FR,R',
  'urU10F1f0r0r,RUr2LFuluFL0l,LUlfLuflFlULF,RUrfLFUfu4uLF,fu2RUr2lUL2uf,lu4Fuf0FUf40L,FUfRF1u1U1ufr,lrf0FLr2u2U21',
  ',42lFUfL240Rur,r0R0fu2rfU10r,ruFURuRf0f0Fr,l02l2R0rf4F0L,rflFrfRuLUrF1,LUlurf0L0l0FR,LflFUFR0rflUL,F0LFl04frF4',
  'Rf,RU1fLFRf40LUF,l0L0lULFUfluL,Frf1UrfuF0Rur,RUr0fuluLFR0r,LUFuf04u4u40L,LUF0Ru1fL2R24,r2lfRfu24FlUF,4UlulULUf',
  'LFu4,r2LfR2lF0rFRf,FRUru2Lfl2R0r,R012RFrfRfL2l,f4r0lflF40R4F,rufUf1ulUL12R,L0fuLUFu4UL0l,20F0f0LrfRflf,r2lu4UF',
  'ufl2UR,RU1fL2R240LUF,L02rfR2ulU4F4,24frF4RFLF40L,404fuLUF40lUl,l0404ulflulUF,LUrUF0FU2u2Rl,LFu202U2lULFl,ru1F1',
  'frur010r,LflF0Fu2LF4UL,FrfR0rufUF1ur,l0LuFURUrfl0L,FrfRufu2rf10r,FUL2RlU1fRfuF,Ru12uRFrU21Ur,FrfuFUR2LF4UL,12L',
  'fR24uL0FUR,L0l0Lf0rfR0Fl,L0Fru1u10R0fl,ruf02URur2uFR,F0flUrfuF0LuR,fluLuL2l2R0rF,Lrf10rfL2rFR4,L0L1Flf10rFRl,R',
  'f01fRFrF10Fr,12LFlf4fRF42R,rFRuFUfr2u2UR,lF04Fl2Lf40fL,r2R0R0rfrf10r,LFUfUrUR0lrUR,f0F0Fr2UluLFR,RLFruRfrF0ful',
  ',l0f4f420LuRur,12L2RflFrFRfR,LF0l0L2rLfR24,RuFU10101UfUr,fLFULU4ulu40L,L0fu2Lfl2UF0l,lUr0fL0lF0RuL,Lfu2u20FlUL',
  '0l,l1FLflRfR0l04,rUfLUlFuR0L0l,1fUlurLuRFrUr,LfLu2u2UlUFul,LUFlU1uLU10fl,fUfuL2lFR0rU2,4FlF0F0fR0rFl,Fl0LU2U2U',
  'R0rF,RuFrfuLFRfl0r,2r2Rfu2uLfl0f,RUr024FulUf42,LFUrF4fRF42ul,4fl2020rFR0Fl,ruF0LuRUl0rfR,lFuLUR0lurufL,12L1flF',
  '12Lf1l,LUF0fuFUrFR2l,LFR012L2R2lFl,FrF1Uru2uLflF,LfluR0rLflfUF,LrUFlfLufR40L,1uRUfuFuRU1U1,r0RFUf1FRuf0R,L2UfU',
  '2ufUf02l,LUfLF4fLFuflF,LfL2L0l24Fl0L,12L2Rf40FRfLF,41FlfR2R0rFRl,Rf012Rfrf10Fr,FU10Frf01fluL,F02ulR0Lur2UF,r20',
  'FUlfU2RfLF,R0r20rFR0frfR,f020LfluRu1fR,rf40lflF404FR,L202Lfl2uFu2l,10r201F102R01,ruRFrfUF1Uruf,rfR4ufufL2U4F,R',
  '0rufluLulULF,ruf0luRuLUrFR,FUrF14Uru4fuf,2LF40LFLuRUlr,r0FR4Uru420FR,rfuFuRLF1F12l,r2RfLF404rFlR,2R2U21URDuRd2',
  ',2R2u2DRdURu12,lURuLuRDr0Rd1,Ru1udRurD01Ur,R0RDruRd1UR0r,1u1UL2d4U42Dl,R0RdRurDru10R,R012d2Rur2D2R,ruRF1dRUrD1',
  'uf,ruR2Rd2D21UR2,rLU20RURDRdl1,Ld2Dl0rurUrU1,rFd2LflDfR2uF,L2l2D2d4U4R0r,R01u1uRdL2lD1,luLfdLULulDuF,rfufdfDf1',
  'u10R,LufLD2df40fUF,f4r0lDfdL0R4F,R01FRf1Dr0Rd1,l0F04D2d40fuL,Rd10fR0rurFD1,rufU2Df0Fdf0R,flUr3R0r3RLUF,LuR3Fru',
  'Rf3rUl,RLu3lUL3rfLF4,rdLflD1Uruf0F,rFrf1u1dLflD1,rULF0rfLdfD41,rf0RU1d2DRUFR,Lu1dFDf1U1F1l,r4FDfdR24u424,L2Ufu',
  '2DUfuFdl,R01uFRD1dfrUR,RUr2L0fDFd0l2,rU4fDrfRdF40R,fLFL21dlD1L24,RL2DRd1f1fl0r,rdLFRluFrfrD1,R0rFrDrdRf10r,r2L',
  'dLD42ufUFR,f0FURu1LdFDRl,FUdLFlUDR0Fr2,r0rd42lfLf4D1,rDf1UF0fu1FdR,R01f3fLFl32Rf,F0f0rf4FDfd4R,Lur2DfuFd2URl,L',
  'fLF4U4rDFdR4,RFr0dlfLD020F,rLFR0rfLDfd4R,l04fDfU2d2u2l,r2ud4f4F4DU2R,rfu2urfLD2dl1,ruFU13ruR31fR,fUlU4rDfdRfl2',
  ',12RfDR0rdFr21,rdF4FlFL24fDR,Lf0LFDfdlf0Fl,lu40Df0F0Fd0l,rUl3fL0lF3LuR,lD24UrfRu42dL,Rf3rUl0LuR3Fr,Fr2LfR31d1d',
  '2l,FRu1234D4D2Rf,L2DRd23ruR3Ul,r2d232LDl2rd1,4d4Dr2D2dR2u2,LDRuRUd2L3r34,lD20dflFD02dL,L2UD2dfDfdu2l,L1312DFdF',
  '131l,4d4DrFDfdR2u2,lD20df4FD02dL,R0b0Fr24fL3L2,RL31FR4Br0LfR,rFlf3f10brfl2,RUR24dL5lD421,RUrU12Dl5Ld21,Ru5u12D',
  '4d210r,Lf413rbR31lF4,l5Lu42RDR3124,F1DrulR5Ld1uf,FRUf4d5D4F0rf,lRd5D4rUFuful,FuRlURD5d10Lf,f4uLu2r3r531f,F0f0R',
  'f43B34Fr,F13LBl31f0f0F,lU1Dbd1uf0FuL,4dL0lRbrD4Fuf,Fu13lBL31UrfR,f0FURURDlBLd1,fL2L1D5d1l2lF,l31b134RurUfl,LF1',
  'Fr3Lbl3r2l,ruf0Fu1DlbLdr,2LFlf43rbR342,l3R0Br3LFr2Rf,R3luLUlBL31FR,R0LU4d5DL1FRf,RDlBLd1fluLFR,1243rBR34fRfR,2',
  '4dLFRBrflD42,lU21d5DRfRufl,l0flf3rBR320L,12LFr3LBlR3l1,RBU13F4DfD1ur,r2LdLdrBR342R,Fr2r4dBdR34RF,2uf40r3rBD4D1',
  ',l0luf3rbRdfd2,1u24D53lDFluF,LR3RFDrD4BruL,F0FrDrDLbl312,FrdFd4f3RfRbr,BU134F4DLflD1,F1dF4d5D4fD1f,f3R3l20l3B1',
  '34,Fd24dR5rD42Df,134FLDFr3bLdr,R0B1dldlFD4DR,LUFUBUbUflr0R,LUFuRflbFRB1f,R0f0BluLub0Fr,LUb1fRfrF1BUl,lubuR0Frf',
  '0rBL,FUfRu5fLFl5Ur,LuB0b12uFU21l,4fl2RB0bruful,1UfUlbuBL2rfr,rfL2R24Ub0BLF,l0LUFRUBubUrf,lUb1FR2uF0RBL,Fur21bR',
  'B1FlUL,L2rf10rflUbUB,12RuBLFlbUr21,R0fl0B0b0LF0r,FrfL2R24buBUL,rFRf0f04BLbLF,RBr0L0l0FRbrf,RUBuLulbruf0F,1243F',
  '4F150lbL,BlFR32l0LFLB1,Lub1dFD1BFufl,l5RBl3R3F3f14,lF0flufLFLul04,rF0FUlULFuFUFR,FRUruRUrFrfRuf,FURurUR0ruRUrf',
  ',lU42l0l0L20lUL,LUlUL0Rl0ruRur,RluLuluruLuRur,Ru12u1u1U2U1Ur,ruRurURFur0RUf,r01U1URlURuL0r,RU1FR2L04u4ulF,12R2',
  'UlULuRUruR,1UR01UrLu1UlUR,R0rFlU4F4uL2UF,l02LFuFu2ulU2L,LUFulfL0lFLf0l,RuflU4FrflF1u1,RUr0lU1uLURFRf,LUF02uFuf',
  '02Ufl,LFU2uFl2LF4ULF,RU10RLFrfl01ur,LUfLFlu4uLul0L,RUrUR01FRf0f0F,r21fUrfRFuF12R,r0R0fuFrfUF10r,1fUluLf1Fuf121',
  ',r0RUrUfUFUfuFR,rULufuf0202ulR,flu4fl2ULFrflR,LUlF0f0fL20ful,fLULflu4UL2Rur,LFlRUruRUruLfl,RU1uRFrfUR0RUr,fluL',
  'UlFRfuLUFr,20FULf4UL20RUr,RufuluruRuLF0r,RUr20FUfU2UR0r,LflFUfLFlULflF,lu4fl2ruRfur0R,fluLfu2rf1uruF,L040lUFuf',
  'LU4ul,RURF4f1F42luLF,R20FRfRFRf102r,R0r01f0FuRuF1f,lRuLu10rLflf12,rFr0f0r0Furufr,R0F1F120r2rfRf,rfR02r2R0rF10r',
  ',LUfLf4uL2lU424,f42rFR2LULul0L,r2LFlUFLUfuFlR,Lf0f0F0r2RfLF4,RUrUL20f0F0F0l,luL0FUfRulUr0L,l0LUlFrfLF1Urf,RUrU',
  'fUFULrFRfl,RFUruf0R0ru1u1,R0R0Frf1FRfR01,L0rFR0rfRuFufl,L2lufluL0F0LFl,1FLF1F1F12lrfR,l04UFu24uLU20f,RUr02LFlF',
  'UrFRf,LUFuF40LFl042l,F1U1ULfRfrFl0f,l0LuF0fl0LuF0f,Luf0f0202ulfUF,lULF10FRf0rurf,LFlUfUFuRurLfl,2lFrf4flufU2RF',
  ',LUfulFRUrFu20F,l0LuFUfLU4U40l,R0r2lf0F42lF0f,l0LrU2U2uFuFUR,LFUfu404flFl0L,l0L2rfR2uFuf0F,RUr4fUfu24UL2l,L0lF',
  'Lf0FlURurf,rLUFL2l2ufr2l1,lfu4U4u4FLuf0F,40lUFuf4ul0LuL,RUrUflUL2rf10r,l0LUFRUrUfUF0f,L0lur0LfuFUl0R,rFl01Lf0F',
  '0FRF1,Lfu2UF0f0F0FUl,L2Rf1fl0F1fr0R,R01FRfLu2u2U2l,LUfulfu2Ufu20F,FU2uRUrlULu2UF,L2rf01U1U1Urfl,RuFrfURURuRFRf',
  ',RuF1Uru1f01FRf,f02UrFR2RFufur,fLfl2r01U1U1ur,L2rf01U1UR0ful,Rf0FuRFRfrfuFr,LFUfuFlURurLfl,RFurur010RuRfr,LF0l',
  'uLu40Lfl0L,L04u4ulUFuflUL,Fl0RULUrUlULuf,rFU2UfuFUf0fuR,rfuFR2UrfrF1u2,rufU2RUrfRUF0f,rULuR0FufUFufl,RfuFuf1FR',
  'fR0Fr,RUrF1fUruF120F,f02U2lULfrfRuf,LuLFUfuL0f4F0L,Frfu21frFr2rUR,RUrfL04u4u4ULF,LulUFUfULF02lF,LurU2uf0fu2RUl',
  ',l0LF1f0F0FRfRf,lr0LFRUFufU121,l0LurFRfuLflUF,RU1URURFrfU1UR,LU20Flf0F4Flul,lruLULf4FrfLF1,12Ur0RFrfU2rUr,Lu2U',
  '4F0F0f4u2l,Rur0r0RUrFURuf,FrfU212lULU212,l04FluFURU1fRf,ruf0lULUluLuFR,rUFr2uFURf0FUR,lfu4UFl0F0flUl,FUf0f1luL',
  'U12Uf,LUFRUrURUruf0l,LUFUfulufuLUlF,12rU1FR2UF0121,LFuRurFrfRuful,FuFR0rUfLfl2U2,RF0f1FRfRUFUfr,ruL2l0fU2UfufR',
  ',R0rfUf4uFlfU42,flulUlFLu40l0L,rUfUF0flUFRfLF,RUrU2L2Ufu4ULF,r2uFUR0lf0F0LF,l0LUr2uFU2RFUf,L020f0fuLFlful,ruLu',
  'fUf0202ulR,rFRfu2LFlFuf0F,LUfU1U2U2u10Fl,RuR0RurUrFrf01,flu4F42LFUlFuL,f02R4Uru4f0RUr,l0L2r2LF1flFrf,RulUr04FU',
  'fu40L,LFUfLflFuFUful,fulU4F0luLu40L,rufl0F0f0fL2UR,LurFU202ufUluR,FlF40F04fLrFR2,LU4r24f4f4fRul,LuFU2u2ufUlfUF',
  ',R2LFl21fufuF0R,l042l2uRurLflF,2Ur0fRFU2rFU2R,LUFu2LF4ULFUfl,RU1fuFU1UlUruL,RfulUF1fUL0FUR,R01uRfuFuruFRf,Lu20',
  'FL2lF0fufl,l0LuF10Frf01Uf,rul0LfUluLfr21,F0RufLFrUfu4UL,Lr2ufURf020Ful,fLfl20LfrLfRF4,FuL2UFuFrFRFlf,lULULrFrl',
  'FLf1l,4rflFLRf4uLUFl,R01FRf0rF1Uruf,rufUr0luLRFr01,LU20fU2LFl2U2l,R4ulUruFUfuL04,rufU2RU1uRfrU1,fLF0flFULFUfUl',
  ',LrFR2lufuFUL2l,rFr24fRFL04FlR,L0lur0L0fuFl0R,LrfRufuLFlFUFl,L24Uf0FLflU42l,ruR0r0fuluL0FR,ru2UR0L24U4FlF,rufr',
  'lufUFLRUFR,FURu1fL2RfUful,rfLf1luFuf012R,r04dL04DlRu121,ruRFr23FUf32Rf,fLFlUR02DRd20r,rfUFUrdLFlDR0R,rfRFdl0LD',
  'fUlUL,LUfLFlULDr2Rd4,FRu12LdfDfR2lF,LUFu2dFUfD2ufl,L2D1dF1ufU1FUl,RUF1URd2Dfrfuf,lf0D2U2lULd4FL,L0f0FURu1dFDRl',
  ',RURD1fuFUR0Rd1,12RdlF04FlFDRf,1dFDR0Fu202UfR,rF0F0rU1dFuFD2,LUdFu2Dl1F1fu1,RL0RfdFDl1U424,R01ufUFrDruRd1,r2u1',
  'f0dF0FD12R,r0rdLflDRf0FUR,l0lDlflUFuLFdl,LDrFRFluLfd40L,FU1DR24D42rd1f,RFUDR3l2LDu1fr,2dlD2RD0LuldUr,lD2rFRFdr',
  'DFdRL,LuDrdFLFDFR2d4,R02ruFr0f01FUrF,R0r2120r0r0R212,r0r01URFRURurf1,rFlULUFUlU4FlfR,RURurF0fuRFRuf1,L0FufU40L',
  'f4FL0L,rFLFR01FLfR24fR,RUrURUruf0F0R0r,R2012RfR02ru1U1,l04Fl02r2RfUluL,lu4fl2lUfUF0Luf,fu4U2R0LUrlf4UL,R0r210r',
  'FR01frfR,rufUlU4UlFL0RUl,rfuFUf0FR0rFrf1,R01uFR20frFufR2,10fr0RF10FUrufr,R0FrfR0F1fRu1u1,luLuLflfrf1Uruf,RU1FR',
  '2U2rfR0R0r,fu2LF404FlrF1ur,RfUrUFufRFuF1fR,RuLu1Ul0fU2R2UF,R0ruRUr0f0FURUr,L2u2U2UlUfuFR0r,rfL04u4uluLfl2R,L0l',
  'uFLfuFlURurf,RurUfruRFuRU1UR,RurU20rFR02uRUr,Rurf0Fuf02rf1Ur,R0FUf0rurF10ruf,R0rfU4Fu2L2Uf4F,RurUfLfl2lURuLr,L',
  'UlUL2RUrufUf0l,ruR0rf0FRurFrf1,2uFlfUFL0F0FrfR,Ru2URfRFur212R2,21FulU4fl12uRur,lf4uLUf42uL2L2l,FUF4F0F0f42urfR',
  ',R01FRf0r24fRF42,RLflF1FRf0Lfl0F,ruFUF10rfuRu12R,LfL2ufL0F02lFU4,r2u2u2rFR0F0F0R,lf4F0fL20f40fLF,R01F1f0FR202r',
  'fr,R0fLFrFUl2LuFl2,rufUrfR2LFrflf1,R2RfRuR0rUrFr2r,Rf1U4fL0lF4u1Fr,rUFU2rfR2u2uFUR,L040flF0LULFufl,RF01FRf0r0r',
  '01fr,rURurfu2rf1Ur0R,rUR0rufuFUf0FUR,rUrFr2rUR2RfRuR,r0R01fuFUR0Frf1,ruRuR01u1u1fUFR,rUlu4FRl0rFRFuf,RUrfrlU4u',
  'RU40LF,rUf0FufUl0LuF0R,RUrufulu4UfulU2,R0rufl04fl2uf0F,R21Fu2L2l2Uf12r,RL01FRufLf4uLFl,rfUluLULFUfulFR,r20rFUL',
  'uRU4UL2R,r2101FLfRF4042l,F042rlu2U210lrf,r0FRU3ruR3r20FR,r20rFU2U1DRd12R,RDrURd120rfR02R,RU1u1FrF12r2r2UR,RU12',
  'r0r2UF0RuR2R,R0R0r0rfuF0RuFrf,R0ru1urFU1ufur0R,R0rFr20FUrU10RU1,r2U10F01ufrf1F1f,Ru2rfURfU12R20FUf,R0R20R2RFr2',
  'r02r0r,R0r01U1fuF1UFRf01,R20Frfr021frFRF0R',
].join('');

interface OneLLLBank {
  /** Maps bijective 31-bit SMI fixed-frame LL key (post=0) -> index in `variants`. */
  table: Map<number, number>;
  /** Packed flat buffer of move indices (0..17) for all expanded core variants. */
  movePool: Uint8Array;
  /** Offset into `movePool` for each variant. */
  offsets: Int32Array;
  /** Core length of each variant. */
  lengths: Uint8Array;
  /** Count of B-face moves in each variant (for ergonomic tie-breaking). */
  bCounts: Uint8Array;
  /** Maps 12-bit OLL side-ring top-color mask -> official OLL case ID ('OLL 1'..'OLL 57'). */
  ollIdByMask: string[];
  /** Lookup table `topFace * 6 + sideFace -> top-face edge sticker index (0..53)` across all 24 holds. */
  topEdgeSticker: Int8Array;
  /** Precomputed 18 outer-layer pull permutations indexed by `face * 3 + suffixIdx` (0..17). */
  pullPerms: Uint8Array[];
  /** Total generator count before symmetry expansion. */
  generatorCount: number;
}

let cachedBank: OneLLLBank | undefined;
const scratchRaw = new Uint8Array(12);
let verifyBufA = new Uint8Array(54);
let verifyBufB = new Uint8Array(54);

/**
 * Encode the 12 top-ring side stickers + 4 top-face edge stickers into a compact 12-byte representation
 * bijective across ALL 62,208 LL states (including all 4-flipped-edge Dot OLL permutations):
 * - Corner side stickers (`r*3`, `r*3+2`): `0..3` = side center colors, `4` = top color.
 * - Edge entries (`r*3+1`): `0..3` = oriented edge side color; `4..7` = flipped edge (`4 + topEdgeColor`).
 * Returns false if any sticker color is outside the valid LL palette.
 */
function encodeFullLLRaw(state: Uint8Array, ring: Ring, topEdgeSticker: Int8Array, out: Uint8Array): boolean {
  const topColor = state[ring.topFace * 9 + 4]!;
  const c0 = state[ring.sides[0]! * 9 + 4]!;
  const c1 = state[ring.sides[1]! * 9 + 4]!;
  const c2 = state[ring.sides[2]! * 9 + 4]!;
  const c3 = state[ring.sides[3]! * 9 + 4]!;
  const topBase = ring.topFace * 6;

  for (let r = 0; r < 4; r++) {
    const row = ring.rows[r]!;
    const sL = state[row.left]!;
    const sE = state[row.edge]!;
    const sR = state[row.right]!;

    const vL = sL === topColor ? 4 : sL === c0 ? 0 : sL === c1 ? 1 : sL === c2 ? 2 : sL === c3 ? 3 : 8;
    const vR = sR === topColor ? 4 : sR === c0 ? 0 : sR === c1 ? 1 : sR === c2 ? 2 : sR === c3 ? 3 : 8;
    let vE: number;
    if (sE === topColor) {
      const teIdx = topEdgeSticker[topBase + ring.sides[r]!]!;
      const te = state[teIdx]!;
      vE = te === c0 ? 4 : te === c1 ? 5 : te === c2 ? 6 : te === c3 ? 7 : 8;
    } else {
      vE = sE === c0 ? 0 : sE === c1 ? 1 : sE === c2 ? 2 : sE === c3 ? 3 : 8;
    }
    if (vL === 8 || vE === 8 || vR === 8) return false;
    out[r * 3] = vL;
    out[r * 3 + 1] = vE;
    out[r * 3 + 2] = vR;
  }
  return true;
}

/**
 * Pack the 12-byte full LL state under facing rotation `rot` (0..3), pre-AUF `pre` (0..3),
 * and post-AUF color shift `postShift` (0..3) into a single collision-free 31-bit SMI integer
 * in `[0, 5^8 * 8^4 - 1] = [0, 1_599_999_999]` with zero heap allocations.
 */
function rawToIntKey(raw: Uint8Array, rot: number, pre: number, postShift: number): number {
  const shift = (postShift - rot) & 3;
  let cPack = 0;
  let ePack = 0;
  for (let r = 0; r < 4; r++) {
    const src = ((r + rot + pre) & 3) * 3;
    const v0 = raw[src]!;
    const v1 = raw[src + 1]!;
    const v2 = raw[src + 2]!;
    const m0 = v0 < 4 ? ((v0 + shift) & 3) : 4;
    const m1 = v1 < 4 ? ((v1 + shift) & 3) : (4 + ((v1 - 4 + shift) & 3));
    const m2 = v2 < 4 ? ((v2 + shift) & 3) : 4;
    cPack = (cPack * 5 + m0) * 5 + m2;
    ePack |= m1 << (r * 3);
  }
  return cPack * 4096 + ePack;
}

function ollMaskFromRaw(raw: Uint8Array, turn: number): number {
  let mask = 0;
  for (let r = 0; r < 4; r++) {
    const src = ((r + turn) & 3) * 3;
    mask = (mask << 3)
      | ((raw[src]! >= 4 ? 1 : 0) << 2)
      | ((raw[src + 1]! >= 4 ? 1 : 0) << 1)
      | (raw[src + 2]! >= 4 ? 1 : 0);
  }
  return mask;
}

function getOneLLLBank(): OneLLLBank {
  if (cachedBank) return cachedBank;

  const tables = buildPredicateTables();
  const topEdgeSticker = new Int8Array(36).fill(-1);
  for (let tf = 0; tf < 6; tf++) {
    const tName = FACE_NAMES[tf]!;
    for (let sf = 0; sf < 6; sf++) {
      if (tf === sf || (tf + 3) % 6 === sf) continue;
      const sName = FACE_NAMES[sf]!;
      for (const [key, indices] of Object.entries(tables.edges)) {
        if (key.includes(tName) && key.includes(sName)) {
          topEdgeSticker[tf * 6 + sf] = indices[key.indexOf(tName)]!;
          break;
        }
      }
    }
  }

  // Precompute 18 outer-layer pull permutations once
  const pullPerms: Uint8Array[] = [];
  for (let m = 0; m < 18; m++) {
    const tmp = new Cube(3);
    for (let i = 0; i < 54; i++) tmp.state[i] = i;
    tmp.applyMove(OUTER_MOVES[m]!);
    pullPerms.push(new Uint8Array(tmp.state));
  }

  const base = new Cube(3).applyMove('z2');
  const baseState = base.state;
  const baseRing = recognizePLL(baseState);
  const topBase = baseRing.topFace * 9;
  const topColor = baseState[topBase + 4]!;

  // Build 12-bit OLL mask -> official OLL ID ('OLL 1'..'OLL 57') lookup table
  const ollIdByMask = new Array<string>(4096).fill('');
  const tmpRaw = new Uint8Array(12);
  for (const item of LL_CASES) {
    if (item.kind !== 'oll') continue;
    const start = base.clone().applyMoves(invert(item.algorithm));
    if (!encodeFullLLRaw(start.state, baseRing, topEdgeSticker, tmpRaw)) continue;
    for (let t = 0; t < 4; t++) {
      ollIdByMask[ollMaskFromRaw(tmpRaw, t)] = item.id;
    }
  }

  const charToMove = new Int8Array(128).fill(-1);
  for (let i = 0; i < MOVE_ALPHABET.length; i++) {
    charToMove[MOVE_ALPHABET.charCodeAt(i)] = i;
  }

  const parts = ONELLL_ENCODED_GENERATORS.split(',');
  const maxVariants = parts.length * 4;
  const movePool = new Uint8Array(maxVariants * MAX_ONELLL_CORE_MOVES);
  const offsets = new Int32Array(maxVariants);
  const lengths = new Uint8Array(maxVariants);
  const bCounts = new Uint8Array(maxVariants);
  const table = new Map<number, number>();

  let variantCount = 0;
  let poolCursor = 0;
  let bufA = new Uint8Array(54);
  let bufB = new Uint8Array(54);
  const gBuf = new Uint8Array(MAX_ONELLL_CORE_MOVES);
  const vBufs = [
    new Uint8Array(MAX_ONELLL_CORE_MOVES),
    new Uint8Array(MAX_ONELLL_CORE_MOVES),
    new Uint8Array(MAX_ONELLL_CORE_MOVES),
    new Uint8Array(MAX_ONELLL_CORE_MOVES),
  ];

  for (let gi = 0; gi < parts.length; gi++) {
    const token = parts[gi]!;
    const len = token.length;
    if (len < 1 || len > MAX_ONELLL_CORE_MOVES) continue;
    let bCount = 0;
    for (let i = 0; i < len; i++) {
      const m = charToMove[token.charCodeAt(i)]!;
      gBuf[i] = m;
      if (m >= 15) bCount++;
    }
    // Expand {g, LR(g), inv(g), LR(inv(g))}
    const v0 = vBufs[0]!;
    const v1 = vBufs[1]!;
    const v2 = vBufs[2]!;
    const v3 = vBufs[3]!;
    for (let i = 0; i < len; i++) {
      const m = gBuf[i]!;
      v0[i] = m;
      v1[i] = LR_MOVE[m]!;
      const invM = INV_MOVE[gBuf[len - 1 - i]!]!;
      v2[i] = invM;
      v3[i] = LR_MOVE[invM]!;
    }

    for (let vi = 0; vi < 4; vi++) {
      const alg = vBufs[vi]!;
      // Start state solved by alg is baseState after inv(alg):
      // inv(v0)=v2, inv(v1)=v3, inv(v2)=v0, inv(v3)=v1
      const invAlg = vBufs[vi ^ 2]!;
      bufA.set(baseState);
      for (let k = 0; k < len; k++) {
        const pull = pullPerms[invAlg[k]!]!;
        for (let i = 0; i < 54; i++) bufB[i] = bufA[pull[i]!]!;
        const swap = bufA;
        bufA = bufB;
        bufB = swap;
      }

      // Exclude PLL / AUF / solved (all 9 top stickers == topColor)
      let ollSolved = true;
      for (let k = 0; k < 9; k++) {
        if (bufA[topBase + k] !== topColor) { ollSolved = false; break; }
      }
      if (ollSolved) continue;
      if (!encodeFullLLRaw(bufA, baseRing, topEdgeSticker, tmpRaw)) continue;

      const key = rawToIntKey(tmpRaw, 0, 0, 0);
      const prevIdx = table.get(key);
      if (prevIdx !== undefined) {
        const prevLen = lengths[prevIdx]!;
        if (len > prevLen || (len === prevLen && bCount >= bCounts[prevIdx]!)) continue;
      }
      const idx = variantCount++;
      offsets[idx] = poolCursor;
      lengths[idx] = len;
      bCounts[idx] = bCount;
      for (let i = 0; i < len; i++) movePool[poolCursor++] = alg[i]!;
      table.set(key, idx);
    }
  }

  cachedBank = {
    table,
    movePool: movePool.subarray(0, poolCursor),
    offsets: offsets.subarray(0, variantCount),
    lengths: lengths.subarray(0, variantCount),
    bCounts: bCounts.subarray(0, variantCount),
    ollIdByMask,
    topEdgeSticker,
    pullPerms,
    generatorCount: parts.length,
  };
  return cachedBank;
}

/**
 * Verify on a real Cube that `moves` is a genuine single indivisible 1LLL (+ optional pre/post AUF):
 * - Start state has F2L solved and OLL NOT solved (strictly excludes PLL, AUF, solved),
 * - Core algorithm (stripping leading/trailing top-layer AUF) is 1..17 moves and total <= 19 moves,
 * - No proper prefix strictly inside the core restores F2L or solves OLL (rejects OLL+PLL and any 2-alg concatenation),
 * - Applying `moves` solves the entire 3x3 Cube.
 */
export function isGenuineSingleOneLLL(cube: Cube, moves: readonly string[]): boolean {
  if (!moves.length || moves.length > MAX_ONELLL_TOTAL_MOVES) return false;
  const startRing = recognizePLL(cube.state, 0, 2);
  if (!startRing.f2lSolved || startRing.ollSolved) return false;

  const topFaceName = FACE_NAMES[startRing.topFace]!;
  let beg = 0;
  let end = moves.length;
  while (beg < end && moves[beg]![0] === topFaceName) beg++;
  while (end > beg && moves[end - 1]![0] === topFaceName) end--;
  const coreLen = end - beg;
  if (coreLen < 1 || coreLen > MAX_ONELLL_CORE_MOVES) return false;

  const probe = cube.clone();
  for (let i = 0; i < beg; i++) probe.applyMove(moves[i]!);
  for (let i = beg; i < end - 1; i++) {
    probe.applyMove(moves[i]!);
    const mid = recognizePLL(probe.state, 0, 2);
    if (mid.f2lSolved || mid.ollSolved) return false;
  }
  for (let i = end - 1; i < moves.length; i++) probe.applyMove(moves[i]!);
  return probe.isSolved();
}

/**
 * O(1) lookup for a verified single indivisible 1LLL solution (+ pre/post AUF if needed,
 * core <= 17 HTM, total <= 19 HTM, never OLL+PLL or two algorithms concatenated) across ALL
 * 3,894 canonical non-PLL 1LLL cases (ALL 61,920 non-PLL LL states) and ALL 24 cube holds.
 * Always tags the real recognized official OLL case ID ('OLL 1'..'OLL 57'), never ZBLL.
 */
export function findOneLLL(cube: Cube): OneLLLMatch | undefined {
  const ring = recognizePLL(cube.state);
  if (!ring.f2lSolved || ring.ollSolved) return undefined;

  const bank = getOneLLLBank();
  if (!encodeFullLLRaw(cube.state, ring, bank.topEdgeSticker, scratchRaw)) return undefined;

  const { table, movePool, offsets, lengths, bCounts, ollIdByMask } = bank;

  let bestIdx = -1;
  let bestRot = 0;
  let bestPre = 0;
  let bestPost = 0;
  let bestTotal = MAX_ONELLL_TOTAL_MOVES + 1;
  let bestB = 99;

  for (let rot = 0; rot < 4; rot++) {
    for (let pre = 0; pre < 4; pre++) {
      const preCost = pre === 0 ? 0 : 1;
      for (let post = 0; post < 4; post++) {
        const idx = table.get(rawToIntKey(scratchRaw, rot, pre, post));
        if (idx === undefined) continue;
        const total = lengths[idx]! + preCost + (post === 0 ? 0 : 1);
        if (total > MAX_ONELLL_TOTAL_MOVES) continue;
        const bc = bCounts[idx]!;
        if (total < bestTotal || (total === bestTotal && bc < bestB)) {
          bestIdx = idx;
          bestRot = rot;
          bestPre = pre;
          bestPost = post;
          bestTotal = total;
          bestB = bc;
        }
      }
    }
  }

  if (bestIdx < 0) return undefined;

  const faceMap = [
    ring.topFace,
    ring.sides[(bestRot + 1) & 3]!,
    ring.sides[bestRot]!,
    (ring.topFace + 3) % 6,
    ring.sides[(bestRot + 3) & 3]!,
    ring.sides[(bestRot + 2) & 3]!,
  ];
  const topFaceName = FACE_NAMES[ring.topFace] as FaceName;
  const pullPerms = bank.pullPerms;
  // Convert topTurn count (1=cw, 2=half, 3=ccw) to pullPerms suffix index (0=cw, 1=ccw, 2=half)
  const turnToSuf = (t: number) => (t === 1 ? 0 : t === 3 ? 1 : 2);

  const off = offsets[bestIdx]!;
  const len = lengths[bestIdx]!;
  const preMoves = topTurn(topFaceName, bestPre);
  const postMoves = topTurn(topFaceName, bestPost);
  const moves: string[] = [];

  verifyBufA.set(cube.state);
  const applyPull = (moveIdx: number) => {
    const pull = pullPerms[moveIdx]!;
    for (let i = 0; i < 54; i++) verifyBufB[i] = verifyBufA[pull[i]!]!;
    const swap = verifyBufA;
    verifyBufA = verifyBufB;
    verifyBufB = swap;
  };

  if (bestPre !== 0) {
    moves.push(preMoves[0]!);
    applyPull(ring.topFace * 3 + turnToSuf(bestPre));
  }
  for (let i = 0; i < len; i++) {
    const m = movePool[off + i]!;
    const targetFace = faceMap[(m / 3) | 0]!;
    const suf = m % 3;
    moves.push(FACE_NAMES[targetFace]! + MOVE_SUFFIXES[suf]!);
    applyPull(targetFace * 3 + suf);
  }
  if (bestPost !== 0) {
    moves.push(postMoves[0]!);
    applyPull(ring.topFace * 3 + turnToSuf(bestPost));
  }

  if (!moves.length || moves.length > MAX_ONELLL_TOTAL_MOVES) return undefined;
  for (let f = 0; f < 6; f++) {
    const base = f * 9;
    const c = verifyBufA[base + 4]!;
    for (let k = 0; k < 9; k++) {
      if (verifyBufA[base + k] !== c) return undefined;
    }
  }

  const id = ollIdByMask[ollMaskFromRaw(scratchRaw, 0)] || 'OLL';
  return { id, moves };
}

/**
 * Compute exact canonical non-PLL 1LLL coverage (out of 3,894) and total distinct non-PLL LL
 * states covered (out of 61,920) directly from the active bank entries for telemetry & tests.
 */
export function oneLLLBankStats(): OneLLLBankStats {
  const bank = getOneLLLBank();
  const uniqueCanonical = new Set<number>();
  const uniqueFixedStates = new Set<number>();
  const raw = new Uint8Array(12);

  for (const key of bank.table.keys()) {
    // Unpack 31-bit SMI key back into 12-byte raw
    const ePack = key & 4095;
    let cPack = Math.floor(key / 4096);
    for (let r = 3; r >= 0; r--) {
      const m2 = cPack % 5;
      cPack = Math.floor(cPack / 5);
      const m0 = cPack % 5;
      cPack = Math.floor(cPack / 5);
      raw[r * 3] = m0;
      raw[r * 3 + 1] = (ePack >> (r * 3)) & 7;
      raw[r * 3 + 2] = m2;
    }

    // All distinct fixed-frame states reachable via 4 facing rotations x 4 post-AUF shifts
    for (let rot = 0; rot < 4; rot++) {
      for (let post = 0; post < 4; post++) {
        uniqueFixedStates.add(rawToIntKey(raw, rot, 0, post));
      }
    }

    // Canonical representative invariant under 4 facing rotations x 4 pre-AUFs
    let canon = 0x7fffffff;
    for (let rot = 0; rot < 4; rot++) {
      for (let pre = 0; pre < 4; pre++) {
        const k = rawToIntKey(raw, rot, pre, 0);
        if (k < canon) canon = k;
      }
    }
    uniqueCanonical.add(canon);
  }

  return {
    totalCases: uniqueCanonical.size,
    totalWithAuf: uniqueFixedStates.size,
    generatorCount: bank.generatorCount,
  };
}

interface FastOneLLLLenTable {
  mask: number;
  keys: Uint32Array;
  vals: Uint8Array;
  /** The 16 canonical z2 sticker indices (12 side-ring + 4 top-edge) needed to classify & price any LL state. */
  ll16Indices: Uint8Array;
  /** Canonical z2 colors [topColor, c0, c1, c2, c3] matching baseRing order. */
  canonColors: Uint8Array;
}

let cachedFastLenTable: FastOneLLLLenTable | undefined;
const fastRawScratch = new Uint8Array(12);

function getFastOneLLLLenTable(): FastOneLLLLenTable {
  if (cachedFastLenTable) return cachedFastLenTable;
  const bank = getOneLLLBank();
  const base = new Cube(3).applyMove('z2');
  const baseRing = recognizePLL(base.state);

  const ll16Indices = new Uint8Array(16);
  for (let r = 0; r < 4; r++) {
    const row = baseRing.rows[r]!;
    ll16Indices[r * 3] = row.left;
    ll16Indices[r * 3 + 1] = row.edge;
    ll16Indices[r * 3 + 2] = row.right;
  }
  const topBase = baseRing.topFace * 6;
  for (let r = 0; r < 4; r++) {
    ll16Indices[12 + r] = bank.topEdgeSticker[topBase + baseRing.sides[r]!]!;
  }
  const canonColors = new Uint8Array([
    base.state[baseRing.topFace * 9 + 4]!,
    base.state[baseRing.sides[0]! * 9 + 4]!,
    base.state[baseRing.sides[1]! * 9 + 4]!,
    base.state[baseRing.sides[2]! * 9 + 4]!,
    base.state[baseRing.sides[3]! * 9 + 4]!,
  ]);

  // Flat open-addressing table for ALL 61,920 non-PLL LL states (CAP = 131,072 -> 47.2% load, 640 KB).
  // Maps exact 31-bit SMI key `rawToIntKey(raw, 0, 0, 0) + 1` -> exact minimum total 1LLL HTM (core + pre/post AUF).
  const CAP = 1 << 17;
  const MASK = CAP - 1;
  const keys = new Uint32Array(CAP);
  const vals = new Uint8Array(CAP);
  const raw = new Uint8Array(12);

  const insertKey = (k: number, total: number) => {
    let h = Math.imul(k ^ (k >>> 16), 0x45d9f3b) & MASK;
    while (true) {
      const cur = keys[h]!;
      if (cur === 0) {
        keys[h] = k;
        vals[h] = total;
        break;
      }
      if (cur === k) {
        if (total < vals[h]!) vals[h] = total;
        break;
      }
      h = (h + 1) & MASK;
    }
  };

  for (const [key0, idx] of bank.table.entries()) {
    const baseLen = bank.lengths[idx]!;
    const ePack = key0 & 4095;
    let cPack = Math.floor(key0 / 4096);
    for (let r = 3; r >= 0; r--) {
      const m2 = cPack % 5;
      cPack = Math.floor(cPack / 5);
      const m0 = cPack % 5;
      cPack = Math.floor(cPack / 5);
      raw[r * 3] = m0;
      raw[r * 3 + 1] = (ePack >> (r * 3)) & 7;
      raw[r * 3 + 2] = m2;
    }

    for (let rot = 0; rot < 4; rot++) {
      const rotInv = (4 - rot) & 3;
      for (let pre = 0; pre < 4; pre++) {
        const preInv = (4 - pre) & 3;
        const preCost = pre === 0 ? 0 : 1;
        for (let post = 0; post < 4; post++) {
          const total = baseLen + preCost + (post === 0 ? 0 : 1);
          if (total > MAX_ONELLL_TOTAL_MOVES) continue;
          const postInv = (4 - post) & 3;
          insertKey(rawToIntKey(raw, rotInv, preInv, postInv) + 1, total);
        }
      }
    }
  }

  // Also populate all 284 non-solved PLL states with the EXACT `countPressMoves` HTM produced by
  // `bestOneLookPLLRow` (`recognizeLLCase` direct match with `pre = 0..3` first-match + `simplify`,
  // falling back to `EXTRA_PLL_ALGS` shortest `moves.length` when `direct.length > PLL_VARIANT_TRIGGER_LEN`).
  const uMoves: readonly (readonly string[])[] = [[], ['U'], ['U2'], ["U'"]];
  const extraPllByKey = new Map<string, { len: number; htm: number }>();
  for (const [id, algStr] of EXTRA_PLL_ALGS) {
    const tokens = algStr.split(' ');
    const pllCube = new Cube(3).applyMove('z2').applyMoves(invert(tokens));
    const pllRing = recognizePLL(pllCube.state, 0, 2);
    if (!encodeFullLLRaw(pllCube.state, pllRing, bank.topEdgeSticker, raw)) continue;
    for (let pre = 0; pre < 4; pre++) {
      const preInv = (4 - pre) & 3;
      for (let post = 0; post < 4; post++) {
        const postInv = (4 - post) & 3;
        const simplified = simplify([...uMoves[pre]!, ...tokens, ...uMoves[post]!]);
        if (!simplified.length) continue;
        const len = simplified.length;
        const htm = countPressMoves(simplified);
        for (let rot = 0; rot < 4; rot++) {
          const rotInv = (4 - rot) & 3;
          const k = rawToIntKey(raw, rotInv, preInv, postInv) + 1;
          const mk = `${k}|${id}`;
          const prev = extraPllByKey.get(mk);
          if (!prev || len < prev.len) {
            extraPllByKey.set(mk, { len, htm });
          }
        }
      }
    }
  }

  const seenPllKeys = new Set<number>();
  for (const item of LL_CASES) {
    if (item.kind !== 'pll') continue;
    const alg = item.algorithm;
    if (!alg.length) continue;
    const pllCube = new Cube(3).applyMove('z2').applyMoves(invert(alg));
    const pllRing = recognizePLL(pllCube.state, 0, 2);
    if (!encodeFullLLRaw(pllCube.state, pllRing, bank.topEdgeSticker, raw)) continue;
    // Iterate `pre = 0..3` outer loop to match `recognizeLLCase` first-match order on symmetric PLLs.
    for (let pre = 0; pre < 4; pre++) {
      const preInv = (4 - pre) & 3;
      for (let post = 0; post < 4; post++) {
        const postInv = (4 - post) & 3;
        const k = rawToIntKey(raw, 0, preInv, postInv) + 1;
        if (seenPllKeys.has(k)) continue;
        seenPllKeys.add(k);
        const simplified = simplify([...uMoves[pre]!, ...alg, ...uMoves[post]!]);
        let bestLen = simplified.length;
        let bestHtm = countPressMoves(simplified);
        if (bestLen > PLL_VARIANT_TRIGGER_LEN) {
          const ex = extraPllByKey.get(`${k}|${item.id}`);
          if (ex && ex.len < bestLen) {
            bestLen = ex.len;
            bestHtm = ex.htm;
          }
        }
        insertKey(k, bestHtm);
      }
    }
  }

  cachedFastLenTable = { mask: MASK, keys, vals, ll16Indices, canonColors };
  return cachedFastLenTable;
}

/**
 * Return the 16 canonical z2 sticker indices (12 side-ring + 4 top-edge) used by `fastCanonicalLLCost16`.
 */
export function getCanonicalLL16Indices(): Uint8Array {
  return getFastOneLLLLenTable().ll16Indices;
}

/**
 * O(1) exact Last-Layer cost evaluator (~150 ns, zero heap allocations) for a canonical z2 LL state
 * encoded as the 16 sticker colors at `getCanonicalLL16Indices()` (where colors are canonical z2 colors:
 * 0=white, 1=red, 2=green, 3=yellow/top, 4=orange, 5=blue):
 * - Returns `0` for solved (natural LL-skip),
 * - Returns `1` for pure AUF (natural LL-skip + 1 U turn),
 * - Returns exact `countPressMoves` HTM (`9..18`) matching `bestOneLookPLLRow` for all 284 non-solved PLL states
 *   (pass `pllFrontShift` in `0..3` when canonical `F` is y-shifted relative to the cube's real `frontCenter=2`),
 * - Returns exact minimum total 1LLL HTM (`6..19`, including pre/post AUF) for all 61,920 non-PLL LL states.
 */
export function fastCanonicalLLCost16(s16: Uint8Array, pllFrontShift = 0): number {
  const tbl = getFastOneLLLLenTable();
  const cc = tbl.canonColors;
  const topColor = cc[0]!;
  const c0 = cc[1]!, c1 = cc[2]!, c2 = cc[3]!, c3 = cc[4]!;

  let ollSolved = true;
  for (let r = 0; r < 4; r++) {
    const base = r * 3;
    const sL = s16[base]!;
    const sE = s16[base + 1]!;
    const sR = s16[base + 2]!;
    const vL = sL === topColor ? 4 : sL === c0 ? 0 : sL === c1 ? 1 : sL === c2 ? 2 : sL === c3 ? 3 : 8;
    const vR = sR === topColor ? 4 : sR === c0 ? 0 : sR === c1 ? 1 : sR === c2 ? 2 : sR === c3 ? 3 : 8;
    let vE: number;
    if (sE === topColor) {
      ollSolved = false;
      const te = s16[12 + r]!;
      vE = te === c0 ? 4 : te === c1 ? 5 : te === c2 ? 6 : te === c3 ? 7 : 8;
    } else {
      vE = sE === c0 ? 0 : sE === c1 ? 1 : sE === c2 ? 2 : sE === c3 ? 3 : 8;
    }
    if (vL === 8 || vE === 8 || vR === 8) return 99;
    if (vL === 4 || vR === 4) ollSolved = false;
    fastRawScratch[base] = vL;
    fastRawScratch[base + 1] = vE;
    fastRawScratch[base + 2] = vR;
  }

  if (ollSolved) {
    const shift = fastRawScratch[0]!;
    let isAuf = true;
    for (let r = 0; r < 4; r++) {
      const want = (r + shift) & 3;
      const base = r * 3;
      if (fastRawScratch[base] !== want || fastRawScratch[base + 1] !== want || fastRawScratch[base + 2] !== want) {
        isAuf = false;
        break;
      }
    }
    if (isAuf) return shift === 0 ? 0 : 1;
  }

  const k = rawToIntKey(fastRawScratch, ollSolved ? (pllFrontShift & 3) : 0, 0, 0) + 1;
  const mask = tbl.mask;
  const keys = tbl.keys;
  let h = Math.imul(k ^ (k >>> 16), 0x45d9f3b) & mask;
  while (true) {
    const cur = keys[h]!;
    if (cur === 0) return ollSolved ? 14 : 22;
    if (cur === k) return tbl.vals[h]!;
    h = (h + 1) & mask;
  }
}
