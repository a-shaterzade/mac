import { solveLinearSystem } from '../shared/engineeringCore';
import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateNodalAnalysis(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'two_node');
  const now = new Date().toISOString();
  const rU = input.resistanceUnit || 'Ω';
  const iU = input.currentUnit || 'A';

  if (mode === 'two_node') {
    const I1 = toSI(Number(input.i1), iU, 'Current injection I₁ (into node 1)');
    const I2 = toSI(Number(input.i2), iU, 'Current injection I₂ (into node 2)');
    const R1 = assertPositive(toSI(Number(input.r1), rU, 'R₁ (node 1 to ref)'), 'R₁');
    const R2 = assertPositive(toSI(Number(input.r2), rU, 'R₂ (node 2 to ref)'), 'R₂');
    const R12 = assertPositive(toSI(Number(input.r12), rU, 'R₁₂ (between nodes 1 & 2)'), 'R₁₂');

    const G1 = 1 / R1;
    const G2 = 1 / R2;
    const G12 = 1 / R12;
    const [V1, V2] = solveLinearSystem(
      [
        [G1 + G12, -G12],
        [-G12, G2 + G12],
      ],
      [I1, I2]
    );
    const i12 = (V1 - V2) / R12;
    const i1g = V1 / R1;
    const i2g = V2 / R2;

    const pM = makeMetric('V1', 'Node 1 Voltage V₁', V1, 'V', { isPrimary: true, dimensionKey: 'voltage' });
    return {
      toolId: 'nodal_analysis',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: '2-Node Conductance Matrix [G][V] = [I]',
      formulaTitle: 'Nodal Analysis (2-Node)',
      formulaLatex: '\\begin{bmatrix}G_1+G_{12} & -G_{12}\\\\-G_{12} & G_2+G_{12}\\end{bmatrix}\\begin{bmatrix}V_1\\\\V_2\\end{bmatrix}=\\begin{bmatrix}I_1\\\\I_2\\end{bmatrix}',
      formulaPlain: '[G][V] = [I] → Node voltages & branch currents',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('V2', 'Node 2 Voltage V₂', V2, 'V', { dimensionKey: 'voltage' }),
        makeMetric('i12', 'Branch Current I₁→₂', i12, 'A', { dimensionKey: 'current' }),
        makeMetric('i1g', 'Ground Branch I₁', i1g, 'A', { dimensionKey: 'current' }),
        makeMetric('i2g', 'Ground Branch I₂', i2g, 'A', { dimensionKey: 'current' }),
        makeMetric('p_tot', 'Total Resistive Dissipation', V1 * i1g + V2 * i2g + (V1 - V2) * i12, 'W', { dimensionKey: 'power' }),
      ],
      steps: [
        makeStep(1, 'Form Conductance Matrix [G]', 'G_k = 1 / R_k', 'Assemble KCL nodal equations relative to reference node 0.', `G₁=${fmtEng(G1)} S, G₂=${fmtEng(G2)} S, G₁₂=${fmtEng(G12)} S`),
        makeStep(2, 'Solve Linear System', 'Gaussian Elimination', 'Solve [G][V] = [I] for node potentials.', `V₁ = ${pM.formatted}, V₂ = ${fmtEng(V2)} V`),
        makeStep(3, 'Branch Currents', 'I_ij = (V_i − V_j) / R_ij', 'Compute current through every branch.', `I₁→₂ = ${fmtEng(i12)} A, I₁ = ${fmtEng(i1g)} A, I₂ = ${fmtEng(i2g)} A`),
      ],
      warnings: [],
      assumptions: ['Reference node at 0 V; linear time-invariant resistors and independent DC current injections.'],
      references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 3).'],
      timestamp: now,
    };
  }

  // three_node
  const I1 = toSI(Number(input.i1), iU, 'I₁');
  const I2 = toSI(Number(input.i2), iU, 'I₂');
  const I3 = toSI(Number(input.i3), iU, 'I₃');
  const R1 = assertPositive(toSI(Number(input.r1), rU, 'R₁ (node 1 to ref)'), 'R₁');
  const R2 = assertPositive(toSI(Number(input.r2), rU, 'R₂ (node 2 to ref)'), 'R₂');
  const R3 = assertPositive(toSI(Number(input.r3), rU, 'R₃ (node 3 to ref)'), 'R₃');
  const R12 = assertPositive(toSI(Number(input.r12), rU, 'R₁₂'), 'R₁₂');
  const R23 = assertPositive(toSI(Number(input.r23), rU, 'R₂₃'), 'R₂₃');
  const R13 = Number.isFinite(Number(input.r13)) && Number(input.r13) > 0 ? toSI(Number(input.r13), rU, 'R₁₃') : Infinity;

  const G1 = 1 / R1, G2 = 1 / R2, G3 = 1 / R3;
  const G12 = 1 / R12, G23 = 1 / R23, G13 = Number.isFinite(R13) ? 1 / R13 : 0;

  const [V1, V2, V3] = solveLinearSystem(
    [
      [G1 + G12 + G13, -G12, -G13],
      [-G12, G2 + G12 + G23, -G23],
      [-G13, -G23, G3 + G23 + G13],
    ],
    [I1, I2, I3]
  );

  const pM = makeMetric('V1', 'Node 1 Voltage V₁', V1, 'V', { isPrimary: true, dimensionKey: 'voltage' });
  return {
    toolId: 'nodal_analysis',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: '3-Node Conductance Matrix [G][V] = [I]',
    formulaTitle: 'Nodal Analysis (3-Node)',
    formulaLatex: '[G][V] = [I]',
    formulaPlain: '3×3 Symmetric Nodal Conductance System',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('V2', 'Node 2 Voltage V₂', V2, 'V', { dimensionKey: 'voltage' }),
      makeMetric('V3', 'Node 3 Voltage V₃', V3, 'V', { dimensionKey: 'voltage' }),
      makeMetric('i12', 'Current I₁→₂', (V1 - V2) / R12, 'A', { dimensionKey: 'current' }),
      makeMetric('i23', 'Current I₂→₃', (V2 - V3) / R23, 'A', { dimensionKey: 'current' }),
      makeMetric('i13', 'Current I₁→₃', Number.isFinite(R13) ? (V1 - V3) / R13 : 0, 'A', { dimensionKey: 'current' }),
    ],
    steps: [
      makeStep(1, 'Assemble 3×3 Conductance Matrix', 'KCL at Nodes 1, 2, 3', 'Diagonal = sum of connected conductances; off-diagonal = −G_ij.', `Solved with partial-pivoted Gaussian elimination.`),
      makeStep(2, 'Node Voltages', '[V] = [G]⁻¹[I]', 'Node potentials relative to reference ground.', `V₁=${fmtEng(V1)} V, V₂=${fmtEng(V2)} V, V₃=${fmtEng(V3)} V`),
    ],
    warnings: [],
    assumptions: ['Leave R₁₃ blank if no direct branch connects Node 1 and Node 3.'],
    references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 3).'],
    timestamp: now,
  };
}
