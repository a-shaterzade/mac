import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateGear(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'spur_gear');
  const now = new Date().toISOString();

  const isHelical = mode === 'helical_gear';
  const mNorm = assertPositive(Number(input.moduleMm), 'Module m (mm)');
  const z1 = assertPositive(Number(input.z1), 'Pinion teeth z₁');
  const z2 = assertPositive(Number(input.z2), 'Gear teeth z₂');
  const alphaDeg = Number.isFinite(Number(input.pressureAngleDeg)) ? Number(input.pressureAngleDeg) : 20;
  const betaDeg = isHelical ? assertPositive(Number(input.helixAngleDeg), 'Helix angle β (deg)') : 0;
  if (isHelical && betaDeg >= 60) throw new EngineeringValidationError('Helix angle β must be < 60°.');

  const powerW = assertPositive(toSI(Number(input.power), input.powerUnit || 'kW', 'Transmitted Power P'), 'P');
  const n1 = assertPositive(Number(input.speedRpm), 'Pinion speed n₁ (rpm)');

  const alphaRad = (alphaDeg * Math.PI) / 180;
  const betaRad = (betaDeg * Math.PI) / 180;
  const mTrans = isHelical ? mNorm / Math.cos(betaRad) : mNorm;
  const d1Mm = mTrans * z1;
  const d2Mm = mTrans * z2;
  const centerDistMm = 0.5 * (d1Mm + d2Mm);
  const ratio = z2 / z1;
  const n2 = n1 / ratio;

  const w1 = (2 * Math.PI * n1) / 60;
  const t1 = powerW / w1;
  const t2 = t1 * ratio;
  const pitchVel = (Math.PI * (d1Mm / 1000) * n1) / 60; // m/s
  const Ft = t1 / (d1Mm / 2000); // tangential force N
  const Fr = isHelical ? Ft * (Math.tan(alphaRad) / Math.cos(betaRad)) : Ft * Math.tan(alphaRad);
  const Fa = isHelical ? Ft * Math.tan(betaRad) : 0;

  const pM = makeMetric('Ft', 'Tangential Tooth Force F_t', Ft, 'N', { isPrimary: true, dimensionKey: 'force' });
  const sec = [
    makeMetric('ratio', 'Gear Ratio i = z₂/z₁', ratio, '', { alreadyInUnit: true }),
    makeMetric('d1', 'Pinion Pitch Dia d₁ (mm)', d1Mm, '', { alreadyInUnit: true }),
    makeMetric('d2', 'Gear Pitch Dia d₂ (mm)', d2Mm, '', { alreadyInUnit: true }),
    makeMetric('cd', 'Center Distance a (mm)', centerDistMm, '', { alreadyInUnit: true }),
    makeMetric('n2', 'Output Speed n₂ (rpm)', n2, '', { alreadyInUnit: true }),
    makeMetric('t1', 'Pinion Torque T₁', t1, 'N*m', { dimensionKey: 'moment' }),
    makeMetric('t2', 'Gear Torque T₂', t2, 'N*m', { dimensionKey: 'moment' }),
    makeMetric('v', 'Pitch Line Velocity v', pitchVel, 'm/s', { dimensionKey: 'velocity' }),
    makeMetric('Fr', 'Radial Force F_r', Fr, 'N', { dimensionKey: 'force' }),
  ];
  if (isHelical) sec.push(makeMetric('Fa', 'Axial Thrust Force F_a', Fa, 'N', { dimensionKey: 'force' }));

  return {
    toolId: 'gear_calculator',
    discipline: 'machine_design',
    modeId: mode,
    modeLabel: isHelical ? `Helical Gear Pair (β = ${fmtEng(betaDeg)}°)` : 'Spur Gear Pair',
    formulaTitle: isHelical ? 'Helical Gear Geometry & Forces' : 'Spur Gear Geometry & Forces',
    formulaLatex: isHelical ? 'm_t=\\frac{m_n}{\\cos\\beta},\\; d=m_t z,\\; F_a=F_t\\tan\\beta' : 'd=mz,\\; i=\\frac{z_2}{z_1},\\; F_t=\\frac{2T_1}{d_1}',
    formulaPlain: isHelical ? 'm_t = m_n/cosβ ; d = m_t·z ; F_t = 2T₁/d₁ ; F_a = F_t·tanβ' : 'd = m·z ; i = z₂/z₁ ; F_t = 2T₁/d₁',
    primaryMetric: pM,
    secondaryMetrics: sec,
    steps: [
      makeStep(1, 'Pitch Diameters & Ratio', 'd = m_t·z ; a = (d₁+d₂)/2', isHelical ? `Transverse module m_t = ${fmtEng(mTrans)} mm.` : `Standard module m = ${fmtEng(mNorm)} mm.`, `d₁ = ${fmtEng(d1Mm)} mm, d₂ = ${fmtEng(d2Mm)} mm, i = ${fmtEng(ratio)}`),
      makeStep(2, 'Torque & Tooth Force Components', 'F_t = 2T₁/d₁ ; F_r = F_t·tanα_t', 'Ideal mesh (100% stage efficiency).', `F_t = ${pM.formatted}, F_r = ${fmtEng(Fr)} N${isHelical ? `, F_a = ${fmtEng(Fa)} N` : ''}`),
    ],
    warnings: [],
    assumptions: ['Standard full-depth involute tooth profile, pressure angle α_n = ' + alphaDeg + '°, lossless mesh.', 'Does not include AGMA bending/pitting fatigue stress checks.'],
    references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design (Ch. 13).'],
    timestamp: now,
  };
}
