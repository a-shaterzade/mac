import { solveLinearSystem } from '../shared/engineeringCore';
import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateMeshAnalysis(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'two_mesh');
  const now = new Date().toISOString();
  const rU = input.resistanceUnit || 'Ω';
  const vU = input.voltageUnit || 'V';

  if (mode === 'two_mesh') {
    const V1 = toSI(Number(input.v1), vU, 'Mesh 1 source V₁');
    const V2 = toSI(Number(input.v2), vU, 'Mesh 2 source V₂');
    const R1 = assertPositive(toSI(Number(input.r1), rU, 'R₁ (Mesh 1 exclusive)'), 'R₁');
    const R2 = assertPositive(toSI(Number(input.r2), rU, 'R₂ (Mesh 2 exclusive)'), 'R₂');
    const Rs = assertPositive(toSI(Number(input.rs), rU, 'R_s (shared branch)'), 'R_s');

    const [I1, I2] = solveLinearSystem(
      [
        [R1 + Rs, -Rs],
        [-Rs, R2 + Rs],
      ],
      [V1, -V2]
    );
    const iShared = I1 - I2;
    const pM = makeMetric('I1', 'Mesh 1 Current I₁ (CW)', I1, 'A', { isPrimary: true, dimensionKey: 'current' });
    return {
      toolId: 'mesh_analysis',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: '2-Mesh Planar Loop Solver',
      formulaTitle: 'Mesh Analysis (2-Mesh)',
      formulaLatex: '\\begin{bmatrix}R_1+R_s & -R_s\\\\-R_s & R_2+R_s\\end{bmatrix}\\begin{bmatrix}I_1\\\\I_2\\end{bmatrix}=\\begin{bmatrix}V_1\\\\-V_2\\end{bmatrix}',
      formulaPlain: '[R][I] = [V] → clockwise mesh currents I₁, I₂',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('I2', 'Mesh 2 Current I₂ (CW)', I2, 'A', { dimensionKey: 'current' }),
        makeMetric('I_shared', 'Shared Branch I₁−I₂', iShared, 'A', { dimensionKey: 'current' }),
        makeMetric('V_shared', 'Voltage Across R_s', iShared * Rs, 'V', { dimensionKey: 'voltage' }),
        makeMetric('P_tot', 'Total Dissipated Power', I1 * I1 * R1 + I2 * I2 * R2 + iShared * iShared * Rs, 'W', { dimensionKey: 'power' }),
      ],
      steps: [
        makeStep(1, 'Form Impedance Matrix [R]', 'KVL around CW meshes 1 & 2', 'V₁ drives CW in Mesh 1; V₂ opposes CW in Mesh 2 (right branch + up).', `R₁+R_s=${fmtEng(R1 + Rs)} Ω, R₂+R_s=${fmtEng(R2 + Rs)} Ω, R_s=${fmtEng(Rs)} Ω`),
        makeStep(2, 'Solve Loop Currents', '[R][I] = [V]', 'Solved via Gaussian elimination.', `I₁ = ${pM.formatted}, I₂ = ${fmtEng(I2)} A, I_shared = ${fmtEng(iShared)} A`),
      ],
      warnings: [],
      assumptions: ['Planar two-loop resistive circuit; CW loop current convention.'],
      references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 3).'],
      timestamp: now,
    };
  }

  // three_mesh
  const V1 = toSI(Number(input.v1), vU, 'V₁');
  const V2 = toSI(Number(input.v2), vU, 'V₂');
  const V3 = toSI(Number(input.v3), vU, 'V₃');
  const R1 = assertPositive(toSI(Number(input.r1), rU, 'R₁'), 'R₁');
  const R2 = assertPositive(toSI(Number(input.r2), rU, 'R₂'), 'R₂');
  const R3 = assertPositive(toSI(Number(input.r3), rU, 'R₃'), 'R₃');
  const R12 = assertPositive(toSI(Number(input.r12), rU, 'R₁₂'), 'R₁₂');
  const R23 = assertPositive(toSI(Number(input.r23), rU, 'R₂₃'), 'R₂₃');
  const R13 = Number.isFinite(Number(input.r13)) && Number(input.r13) > 0 ? toSI(Number(input.r13), rU, 'R₁₃') : 0;

  const [I1, I2, I3] = solveLinearSystem(
    [
      [R1 + R12 + R13, -R12, -R13],
      [-R12, R2 + R12 + R23, -R23],
      [-R13, -R23, R3 + R23 + R13],
    ],
    [V1, V2, V3]
  );

  const pM = makeMetric('I1', 'Mesh 1 Current I₁', I1, 'A', { isPrimary: true, dimensionKey: 'current' });
  return {
    toolId: 'mesh_analysis',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: '3-Mesh Planar Loop Solver',
    formulaTitle: 'Mesh Analysis (3-Mesh)',
    formulaLatex: '[R][I] = [V]',
    formulaPlain: '3×3 Symmetric Mesh Resistance System',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('I2', 'Mesh 2 Current I₂', I2, 'A', { dimensionKey: 'current' }),
      makeMetric('I3', 'Mesh 3 Current I₃', I3, 'A', { dimensionKey: 'current' }),
      makeMetric('i12', 'Shared I₁−I₂', I1 - I2, 'A', { dimensionKey: 'current' }),
      makeMetric('i23', 'Shared I₂−I₃', I2 - I3, 'A', { dimensionKey: 'current' }),
    ],
    steps: [
      makeStep(1, 'Form 3×3 Mesh Matrix', 'KVL on Loops 1, 2, 3', 'Leave R₁₃ blank if loops 1 & 3 share no branch.', `Solved for net clockwise voltages V₁, V₂, V₃.`),
      makeStep(2, 'Resulting Mesh Currents', '[I] = [R]⁻¹[V]', 'Clockwise circulating currents.', `I₁=${fmtEng(I1)} A, I₂=${fmtEng(I2)} A, I₃=${fmtEng(I3)} A`),
    ],
    warnings: [],
    assumptions: ['Planar resistive network with clockwise independent loop currents.'],
    references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 3).'],
    timestamp: now,
  };
}
