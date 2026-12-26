import { EngineeringCalculationResult } from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateBearing(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'ball_l10');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  const isRoller = mode === 'roller_l10';
  const pExp = isRoller ? 10 / 3 : 3;
  const Fr = assertNonNegative(toSI(Number(input.radialForce), input.forceUnit || 'kN', 'Radial load F_r'), 'F_r');
  const Fa = Number.isFinite(Number(input.axialForce)) ? assertNonNegative(toSI(Number(input.axialForce), input.forceUnit || 'kN', 'Axial load F_a'), 'F_a') : 0;
  const X = Number.isFinite(Number(input.factorX)) && Number(input.factorX) > 0 ? Number(input.factorX) : 1;
  const Y = Number.isFinite(Number(input.factorY)) && Number(input.factorY) >= 0 ? Number(input.factorY) : 0;
  const C = assertPositive(toSI(Number(input.dynamicRatingC), input.forceUnit || 'kN', 'Dynamic load rating C'), 'C');
  const nRpm = assertPositive(Number(input.speedRpm), 'Speed n (rpm)');

  const P = X * Fr + Y * Fa;
  if (P <= 0) throw new Error('Equivalent dynamic load P must be greater than zero.');
  const l10MRev = Math.pow(C / P, pExp);
  const l10Hours = (1e6 / (60 * nRpm)) * l10MRev;

  if (Number.isFinite(Number(input.limitSpeedRpm)) && Number(input.limitSpeedRpm) > 0 && nRpm > Number(input.limitSpeedRpm)) {
    warnings.push(`Operating speed (${fmtEng(nRpm)} rpm) exceeds bearing limiting speed (${fmtEng(Number(input.limitSpeedRpm))} rpm).`);
  }

  const sec = [
    makeMetric('l10_mrev', 'Rating Life L₁₀ (10⁶ rev)', l10MRev, '', { alreadyInUnit: true }),
    makeMetric('P_eq', 'Equivalent Dynamic Load P', P, 'kN', { dimensionKey: 'force' }),
    makeMetric('cp_ratio', 'Load Ratio C / P', C / P, '', { alreadyInUnit: true }),
  ];
  if (Number.isFinite(Number(input.targetHours)) && Number(input.targetHours) > 0) {
    const reqMRev = (60 * nRpm * Number(input.targetHours)) / 1e6;
    const cReq = P * Math.pow(reqMRev, 1 / pExp);
    sec.push(makeMetric('c_req', `Required C for ${fmtEng(Number(input.targetHours))} h`, cReq, 'kN', { dimensionKey: 'force' }));
  }

  const pM = makeMetric('l10h', 'Basic Rating Life L₁₀h (hours)', l10Hours, '', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'bearing_calculator',
    discipline: 'machine_design',
    modeId: mode,
    modeLabel: isRoller ? 'Roller Bearing Life (p = 10/3)' : 'Ball Bearing Life (p = 3)',
    formulaTitle: 'ISO 281 Rolling Bearing Life',
    formulaLatex: 'P=XF_r+YF_a, \\quad L_{10}=\\left(\\frac{C}{P}\\right)^p, \\quad L_{10h}=\\frac{10^6}{60n}L_{10}',
    formulaPlain: 'P = X·F_r + Y·F_a ; L₁₀ = (C/P)^p ; L₁₀h = 10⁶/(60n)·L₁₀',
    primaryMetric: pM,
    secondaryMetrics: sec,
    steps: [
      makeStep(1, 'Equivalent Dynamic Load', 'P = X·F_r + Y·F_a', `Using user factors X = ${fmtEng(X)}, Y = ${fmtEng(Y)}.`, `P = ${fmtEng(P / 1000)} kN`),
      makeStep(2, 'ISO 281 Rating Life', `L₁₀ = (C/P)^${isRoller ? '10/3' : '3'}`, '90% reliability basic rating life.', `L₁₀ = ${fmtEng(l10MRev)} ×10⁶ rev = ${fmtEng(l10Hours)} h`),
    ],
    warnings,
    assumptions: ['ISO 281 basic life (a_1 = 1, a_ISO = 1; excludes lubrication contamination & viscosity factor adjustments).'],
    references: ['ISO 281:2007 Rolling Bearings — Dynamic Load Ratings and Rating Life; SKF Catalog.'],
    timestamp: now,
  };
}
