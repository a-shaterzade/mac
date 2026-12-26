import { EngineeringCalculationResult } from '../shared/types';
import {
  assertFinite,
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateKirchhoff(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'kcl');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'kcl') {
    const iU = input.currentUnit || 'A';
    const i1 = toSI(Number(input.i1), iU, 'Current I₁');
    const i2 = toSI(Number(input.i2), iU, 'Current I₂');
    const i3 = Number.isFinite(Number(input.i3)) ? toSI(Number(input.i3), iU, 'Current I₃') : 0;
    const iOut1 = Number.isFinite(Number(input.iOut1)) ? toSI(Number(input.iOut1), iU, 'Outgoing I_out1') : 0;
    const iOut2 = Number.isFinite(Number(input.iOut2)) ? toSI(Number(input.iOut2), iU, 'Outgoing I_out2') : 0;
    const sumIn = i1 + i2 + i3;
    const sumOutKnown = iOut1 + iOut2;
    const iUnknown = sumIn - sumOutKnown;
    const pM = makeMetric('i_unk', 'Unknown Outgoing Current I_x', iUnknown, 'A', { isPrimary: true, dimensionKey: 'current' });
    return {
      toolId: 'kirchhoff_laws',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: "Kirchhoff's Current Law (KCL)",
      formulaTitle: 'Node Current Balance',
      formulaLatex: '\\sum I_{\\text{in}} = \\sum I_{\\text{out}}',
      formulaPlain: 'ΣI_in − ΣI_out = 0',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('sum_in', 'Total Entering ΣI_in', sumIn, 'A', { dimensionKey: 'current' }),
        makeMetric('sum_out', 'Known Leaving ΣI_out', sumOutKnown, 'A', { dimensionKey: 'current' }),
        makeMetric('residual', 'Balance Residual', sumIn - (sumOutKnown + iUnknown), 'A', { dimensionKey: 'current' }),
      ],
      steps: [
        makeStep(1, 'Sum Entering Currents', 'ΣI_in = I₁ + I₂ + I₃', 'Aggregate currents entering the node.', `ΣI_in = ${fmtEng(sumIn)} A`),
        makeStep(2, 'Solve Missing Branch', 'I_x = ΣI_in − ΣI_out,known', 'Negative result indicates current actually enters the node.', `I_x = ${pM.formatted}`),
      ],
      warnings: iUnknown < 0 ? ['I_x is negative — its actual physical flow direction is INTO the node.'] : warnings,
      assumptions: ['Lumped-element steady or instantaneous node charge conservation (∂q/∂t = 0).'],
      references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 2).'],
      timestamp: now,
    };
  }

  if (mode === 'kvl') {
    const vU = input.voltageUnit || 'V';
    const vs = toSI(Number(input.vSource), vU, 'Source voltage V_s');
    const v1 = toSI(Number(input.v1), vU, 'Drop V₁');
    const v2 = Number.isFinite(Number(input.v2)) ? toSI(Number(input.v2), vU, 'Drop V₂') : 0;
    const v3 = Number.isFinite(Number(input.v3)) ? toSI(Number(input.v3), vU, 'Drop V₃') : 0;
    const vUnknown = vs - (v1 + v2 + v3);
    const pM = makeMetric('v_unk', 'Unknown Loop Voltage V_x', vUnknown, 'V', { isPrimary: true, dimensionKey: 'voltage' });
    return {
      toolId: 'kirchhoff_laws',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: "Kirchhoff's Voltage Law (KVL)",
      formulaTitle: 'Closed-Loop Voltage Balance',
      formulaLatex: '\\sum V_{\\text{rises}} - \\sum V_{\\text{drops}} = 0',
      formulaPlain: 'V_s − (V₁ + V₂ + V₃ + V_x) = 0',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('v_sum', 'Known Voltage Drops', v1 + v2 + v3, 'V', { dimensionKey: 'voltage' }),
        makeMetric('vs', 'Source Voltage V_s', vs, 'V', { dimensionKey: 'voltage' }),
      ],
      steps: [
        makeStep(1, 'Apply KVL Around Loop', 'V_x = V_s − ΣV_drops', 'Net algebraic voltage around any closed loop equals zero.', `V_x = ${fmtEng(vs)} − ${fmtEng(v1 + v2 + v3)} = ${pM.formatted}`),
      ],
      warnings: vUnknown < 0 ? ['V_x is negative — actual polarity opposes the assumed drop direction.'] : warnings,
      assumptions: ['Quasi-static lumped loop (no time-varying external magnetic flux threading the loop).'],
      references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 2).'],
      timestamp: now,
    };
  }

  // divider_network (loaded voltage divider)
  const vs = toSI(Number(input.vSource), input.voltageUnit || 'V', 'Source voltage V_s');
  const r1 = assertPositive(toSI(Number(input.r1), input.resistanceUnit || 'Ω', 'Resistor R₁'), 'Resistor R₁');
  const r2 = assertPositive(toSI(Number(input.r2), input.resistanceUnit || 'Ω', 'Resistor R₂'), 'Resistor R₂');
  const rL = Number.isFinite(Number(input.rLoad)) && Number(input.rLoad) > 0 ? toSI(Number(input.rLoad), input.resistanceUnit || 'Ω', 'Load R_L') : Infinity;
  const r2Eff = Number.isFinite(rL) ? (r2 * rL) / (r2 + rL) : r2;
  const vOut = (vs * r2Eff) / (r1 + r2Eff);
  const iTot = vs / (r1 + r2Eff);
  const i2 = vOut / r2;
  const iLoad = Number.isFinite(rL) ? vOut / rL : 0;
  const pM = makeMetric('v_out', 'Output Node Voltage V_out', vOut, 'V', { isPrimary: true, dimensionKey: 'voltage' });
  return {
    toolId: 'kirchhoff_laws',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: Number.isFinite(rL) ? 'Loaded Resistive Divider (KCL/KVL)' : 'Unloaded Voltage Divider',
    formulaTitle: 'Resistive Divider Network',
    formulaLatex: 'V_{\\text{out}} = V_s \\frac{R_2 \\parallel R_L}{R_1 + (R_2 \\parallel R_L)}',
    formulaPlain: 'V_out = V_s · (R₂ ∥ R_L) / (R₁ + R₂ ∥ R_L)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('i_tot', 'Source Current I_s', iTot, 'A', { dimensionKey: 'current' }),
      makeMetric('i2', 'Branch Current I_R2', i2, 'A', { dimensionKey: 'current' }),
      makeMetric('i_load', 'Load Current I_L', iLoad, 'A', { dimensionKey: 'current' }),
      makeMetric('p_r1', 'Power in R₁', iTot * iTot * r1, 'W', { dimensionKey: 'power' }),
      makeMetric('r2_eff', 'Effective R₂∥R_L', r2Eff, 'Ω', { dimensionKey: 'resistance' }),
    ],
    steps: [
      makeStep(1, 'Combine Parallel Branch', 'R₂,eff = R₂ ∥ R_L', 'Reduce output node to ground resistance.', `R₂,eff = ${fmtEng(r2Eff)} Ω`),
      makeStep(2, 'Apply KVL/KCL Divider', 'V_out = V_s·R₂,eff / (R₁ + R₂,eff)', 'Compute node voltage and branch currents.', `V_out = ${pM.formatted}, I_s = ${fmtEng(iTot)} A`),
    ],
    warnings,
    assumptions: ['Ideal linear ohmic resistors, zero source internal impedance.'],
    references: ['Alexander & Sadiku, Fundamentals of Electric Circuits.'],
    timestamp: now,
  };
}
