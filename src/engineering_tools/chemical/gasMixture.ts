import { CONSTANTS } from '../shared/engineeringCore';
import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateGasMixture(input: Record<string, any>): EngineeringCalculationResult {
  const now = new Date().toISOString();
  const P = assertPositive(toSI(Number(input.pressure), input.pressureUnit || 'kPa', 'Total pressure P'), 'P');
  const T = toSI(Number(input.temperature), input.tempUnit || '°C', 'Temperature T');
  if (T <= 0) throw new EngineeringValidationError('Temperature must exceed 0 K.');

  const y1 = Number(input.y1);
  const m1 = assertPositive(Number(input.m1), 'Molar mass M₁ (g/mol)');
  const y2 = Number.isFinite(Number(input.y2)) ? Number(input.y2) : 0;
  const m2 = y2 > 0 ? assertPositive(Number(input.m2), 'Molar mass M₂ (g/mol)') : 0;
  const y3 = Number.isFinite(Number(input.y3)) ? Number(input.y3) : 0;
  const m3 = y3 > 0 ? assertPositive(Number(input.m3), 'Molar mass M₃ (g/mol)') : 0;

  const ySum = y1 + y2 + y3;
  if (Math.abs(ySum - 1) > 1e-3 || y1 < 0 || y2 < 0 || y3 < 0) {
    throw new EngineeringValidationError(`Mole fractions must be non-negative and sum to 1.0 (current sum = ${fmtEng(ySum, 5)}).`);
  }

  const mMixG = (y1 * m1 + y2 * m2 + y3 * m3) / ySum; // g/mol
  const mMixKg = mMixG / 1000;
  const rho = (P * mMixKg) / (CONSTANTS.R_GAS * T); // kg/m³
  const vMol = (CONSTANTS.R_GAS * T) / P; // m³/mol

  const p1 = (y1 / ySum) * P;
  const p2 = (y2 / ySum) * P;
  const p3 = (y3 / ySum) * P;

  const w1 = (y1 * m1) / (ySum * mMixG);
  const w2 = (y2 * m2) / (ySum * mMixG);

  const sec = [
    makeMetric('rho', 'Mixture Density ρ', rho, 'kg/m^3', { dimensionKey: 'density' }),
    makeMetric('p1', 'Partial Pressure P₁', p1, input.pressureUnit || 'kPa', { dimensionKey: 'pressure' }),
    makeMetric('p2', 'Partial Pressure P₂', p2, input.pressureUnit || 'kPa', { dimensionKey: 'pressure' }),
    makeMetric('w1', 'Mass Fraction w₁', w1, '', { alreadyInUnit: true }),
    makeMetric('w2', 'Mass Fraction w₂', w2, '', { alreadyInUnit: true }),
    makeMetric('vmol', 'Molar Volume (L/mol)', vMol * 1000, '', { alreadyInUnit: true }),
  ];
  if (y3 > 0) sec.push(makeMetric('p3', 'Partial Pressure P₃', p3, input.pressureUnit || 'kPa', { dimensionKey: 'pressure' }));
  if (Number.isFinite(Number(input.volume)) && Number(input.volume) > 0) {
    const V = toSI(Number(input.volume), input.volumeUnit || 'L', 'Volume V');
    sec.push(makeMetric('n_tot', 'Total Moles n = PV/RT', (P * V) / (CONSTANTS.R_GAS * T), 'mol', { dimensionKey: 'amount' }));
  }

  const pM = makeMetric('m_mix', 'Average Molar Mass M_mix', mMixG, 'g/mol', { isPrimary: true, alreadyInUnit: true, dimensionKey: 'molarMass' });
  return {
    toolId: 'gas_mixture',
    discipline: 'chemical',
    modeId: String(input.mode || 'dalton'),
    modeLabel: "Dalton's Law Ideal Gas Mixture",
    formulaTitle: 'Gas Mixture Properties',
    formulaLatex: 'P_i=y_i P,\\quad M_{\\text{mix}}=\\sum y_i M_i,\\quad \\rho=\\frac{P M_{\\text{mix}}}{RT}',
    formulaPlain: 'P_i = y_i·P ; M_mix = Σy_i·M_i ; ρ = P·M_mix/(RT)',
    primaryMetric: pM,
    secondaryMetrics: sec,
    steps: [
      makeStep(1, 'Weighted Molar Mass & Density', 'M_mix = Σy_i·M_i ; ρ = P·M_mix/(RT)', `State: P = ${fmtEng(P / 1000)} kPa, T = ${fmtEng(T)} K.`, `M_mix = ${pM.formatted}, ρ = ${fmtEng(rho)} kg/m³`),
      makeStep(2, "Dalton's Partial Pressures", 'P_i = y_i · P', 'Additive ideal-gas partial pressures.', `P₁=${fmtEng(p1 / 1000)} kPa, P₂=${fmtEng(p2 / 1000)} kPa${y3 > 0 ? `, P₃=${fmtEng(p3 / 1000)} kPa` : ''}`),
    ],
    warnings: [],
    assumptions: ['Ideal gas mixture obeying Dalton’s law (low/moderate pressure).'],
    references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes (Ch. 6).'],
    timestamp: now,
  };
}
