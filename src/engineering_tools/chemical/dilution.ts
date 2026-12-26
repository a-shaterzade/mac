import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
} from '../shared/unitBridge';

export function calculateDilution(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'solve_v1');
  const now = new Date().toISOString();

  if (mode === 'mix_two') {
    const c1 = assertPositive(Number(input.c1), 'Concentration C₁');
    const v1 = assertPositive(Number(input.v1), 'Volume V₁');
    const c2 = assertPositive(Number(input.c2), 'Concentration C₂');
    const v2 = assertPositive(Number(input.v2), 'Volume V₂');
    const vTot = v1 + v2;
    const cMix = (c1 * v1 + c2 * v2) / vTot;
    const pM = makeMetric('c_mix', 'Final Concentration C_f', cMix, '', { isPrimary: true, alreadyInUnit: true });
    return {
      toolId: 'dilution',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'Mix Two Solutions',
      formulaTitle: 'Solution Blending Balance',
      formulaLatex: 'C_f = \\frac{C_1 V_1 + C_2 V_2}{V_1 + V_2}',
      formulaPlain: 'C_f = (C₁V₁ + C₂V₂) / (V₁ + V₂)',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('v_tot', 'Final Volume V_f', vTot, '', { alreadyInUnit: true }),
      ],
      steps: [makeStep(1, 'Conserve Solute Amount', 'C₁V₁ + C₂V₂ = C_f(V₁+V₂)', 'Ideal additive volumes.', `C_f = ${fmtEng(cMix)} (in same unit as C₁, C₂), V_f = ${fmtEng(vTot)}`)],
      warnings: [],
      assumptions: ['Enter C₁,C₂ in matching units and V₁,V₂ in matching units; assumes ideal additive volume.'],
      references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes.'],
      timestamp: now,
    };
  }

  // solve_v1 or solve_v2 (C1*V1 = C2*V2)
  const c1 = assertPositive(Number(input.c1), 'Stock concentration C₁');
  const c2 = assertPositive(Number(input.c2), 'Target concentration C₂');
  if (c2 > c1) throw new EngineeringValidationError('Target concentration C₂ cannot exceed stock concentration C₁ for dilution.');

  if (mode === 'solve_v1') {
    const v2 = assertPositive(Number(input.v2), 'Final volume V₂');
    const v1 = (c2 * v2) / c1;
    const vSolvent = v2 - v1;
    const df = c1 / c2;
    const pM = makeMetric('v1', 'Stock Volume Required V₁', v1, '', { isPrimary: true, alreadyInUnit: true });
    return {
      toolId: 'dilution',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'Prepare Target Volume (Solve V₁)',
      formulaTitle: 'C₁V₁ = C₂V₂ Dilution',
      formulaLatex: 'V_1=\\frac{C_2 V_2}{C_1}, \\quad V_{\\text{solvent}}=V_2-V_1',
      formulaPlain: 'V₁ = C₂V₂ / C₁ ; V_solvent = V₂ − V₁',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('v_solv', 'Solvent Volume to Add', vSolvent, '', { alreadyInUnit: true }),
        makeMetric('df', 'Dilution Factor (C₁/C₂)', df, '', { alreadyInUnit: true }),
      ],
      steps: [makeStep(1, 'Compute Stock & Solvent', 'V₁ = C₂V₂ / C₁', 'Same volume units as V₂.', `Stock V₁ = ${fmtEng(v1)}, Solvent = ${fmtEng(vSolvent)}, DF = ${fmtEng(df)}×`)],
      warnings: [],
      assumptions: ['Additive ideal solution volume (verify excess volume effects for concentrated ethanol/acids).'],
      references: ['Harris, D. C., Quantitative Chemical Analysis.'],
      timestamp: now,
    };
  }

  // solve_v2
  const v1 = assertPositive(Number(input.v1), 'Stock volume V₁');
  const v2 = (c1 * v1) / c2;
  const vSolvent = v2 - v1;
  const pM = makeMetric('v2', 'Final Diluted Volume V₂', v2, '', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'dilution',
    discipline: 'chemical',
    modeId: mode,
    modeLabel: 'Dilute Stock Solution (Solve V₂)',
    formulaTitle: 'C₁V₁ = C₂V₂ Dilution',
    formulaLatex: 'V_2=\\frac{C_1 V_1}{C_2}, \\quad V_{\\text{solvent}}=V_2-V_1',
    formulaPlain: 'V₂ = C₁V₁ / C₂ ; V_solvent = V₂ − V₁',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('v_solv', 'Solvent Volume to Add', vSolvent, '', { alreadyInUnit: true }),
      makeMetric('df', 'Dilution Factor (C₁/C₂)', c1 / c2, '', { alreadyInUnit: true }),
    ],
    steps: [makeStep(1, 'Compute Final & Solvent Volume', 'V₂ = C₁V₁ / C₂', 'Conserves moles of solute.', `V₂ = ${fmtEng(v2)}, Add solvent = ${fmtEng(vSolvent)}`)],
    warnings: [],
    assumptions: ['Ideal additive volume mixing.'],
    references: ['Harris, D. C., Quantitative Chemical Analysis.'],
    timestamp: now,
  };
}
