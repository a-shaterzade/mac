import { EngineeringCalculationResult } from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateTransformer(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'ideal');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'ideal') {
    const V1 = assertPositive(toSI(Number(input.v1), input.voltageUnit || 'V', 'Primary voltage V₁'), 'V₁');
    const N1 = assertPositive(Number(input.n1), 'Primary turns N₁');
    const N2 = assertPositive(Number(input.n2), 'Secondary turns N₂');
    const a = N1 / N2;
    const V2 = V1 / a;
    const sec = [
      makeMetric('ratio', 'Turns Ratio a = N₁/N₂', a, '', { alreadyInUnit: true }),
    ];
    if (Number.isFinite(Number(input.i2)) && Number(input.i2) > 0) {
      const I2 = toSI(Number(input.i2), input.currentUnit || 'A', 'Secondary current I₂');
      const I1 = I2 / a;
      sec.push(
        makeMetric('i1', 'Primary Current I₁', I1, 'A', { dimensionKey: 'current' }),
        makeMetric('S', 'Apparent Power S', V2 * I2, 'VA', { dimensionKey: 'apparentPower' })
      );
    }
    const pM = makeMetric('V2', 'Secondary Voltage V₂', V2, 'V', { isPrimary: true, dimensionKey: 'voltage' });
    return {
      toolId: 'transformer',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: a > 1 ? 'Ideal Step-Down Transformer' : 'Ideal Step-Up Transformer',
      formulaTitle: 'Ideal Transformer Relations',
      formulaLatex: '\\frac{V_1}{V_2} = \\frac{N_1}{N_2} = \\frac{I_2}{I_1} = a',
      formulaPlain: 'V₁/V₂ = N₁/N₂ = I₂/I₁ = a',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [
        makeStep(1, 'Compute Turns Ratio', 'a = N₁ / N₂', 'Voltage scales inversely with a; current scales directly.', `a = ${fmtEng(a)}, V₂ = ${fmtEng(V1)} / ${fmtEng(a)} = ${pM.formatted}`),
      ],
      warnings,
      assumptions: ['Zero winding resistance, zero leakage flux, infinite core permeability (ideal).'],
      references: ['Chapman, S. J., Electric Machinery Fundamentals (Ch. 2).'],
      timestamp: now,
    };
  }

  // efficiency_losses
  const S = assertPositive(toSI(Number(input.ratedVA), input.vaUnit || 'kVA', 'Rated apparent power S'), 'Rated S');
  const pf = Number.isFinite(Number(input.pf)) ? Number(input.pf) : 1;
  if (pf <= 0 || pf > 1) throw new Error('Power factor must be in (0, 1].');
  const x = Number.isFinite(Number(input.loadFrac)) ? assertPositive(Number(input.loadFrac), 'Load fraction x') : 1;
  const pCore = assertNonNegative(toSI(Number(input.pCore), input.powerUnit || 'W', 'Core loss P_fe'), 'Core loss');
  const pCuFL = assertNonNegative(toSI(Number(input.pCopper), input.powerUnit || 'W', 'Full-load copper loss P_cu'), 'Copper loss');

  const pOut = x * S * pf;
  const pCu = x * x * pCuFL;
  const pLoss = pCore + pCu;
  const eta = (pOut / (pOut + pLoss)) * 100;
  const xMaxEta = pCuFL > 0 ? Math.sqrt(pCore / pCuFL) : 0;

  const pM = makeMetric('eta', 'Efficiency η (%)', eta, '', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'transformer',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: 'Real Transformer Efficiency & Losses',
    formulaTitle: 'Transformer Loss & Efficiency',
    formulaLatex: '\\eta = \\frac{x S \\cdot \\text{PF}}{x S \\cdot \\text{PF} + P_{\\text{fe}} + x^2 P_{\\text{cu,FL}}}',
    formulaPlain: 'η = P_out / (P_out + P_fe + x²·P_cu,FL)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('p_out', 'Output Active Power', pOut, 'W', { dimensionKey: 'power' }),
      makeMetric('p_loss', 'Total Losses', pLoss, 'W', { dimensionKey: 'power' }),
      makeMetric('p_cu', 'Copper Loss at Load', pCu, 'W', { dimensionKey: 'power' }),
      makeMetric('x_opt', 'Max-η Load Fraction √(P_fe/P_cu)', xMaxEta, '', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Compute Output & Losses', 'P_out = x·S·PF ; P_cu = x²·P_cu,FL', 'Core loss is constant; copper loss scales with load squared.', `P_out = ${fmtEng(pOut)} W, P_loss = ${fmtEng(pLoss)} W`),
      makeStep(2, 'Efficiency & Peak Load Point', 'η = P_out / (P_out + P_loss)', 'Maximum efficiency occurs when P_cu = P_fe.', `η = ${fmtEng(eta)}%, x_opt = ${fmtEng(xMaxEta)}`),
    ],
    warnings: x > 1 ? ['Load fraction x > 1 indicates overload beyond transformer nameplate rating.'] : warnings,
    assumptions: ['Rated secondary voltage maintained across load variation.'],
    references: ['Chapman, S. J., Electric Machinery Fundamentals (Ch. 2).'],
    timestamp: now,
  };
}
