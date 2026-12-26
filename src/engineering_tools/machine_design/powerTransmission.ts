import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculatePowerTransmission(input: Record<string, any>): EngineeringCalculationResult {
  const now = new Date().toISOString();
  const pIn = assertPositive(toSI(Number(input.pInput), input.powerUnit || 'kW', 'Input power P_in'), 'P_in');
  const nIn = assertPositive(Number(input.nInput), 'Input speed n_in (rpm)');

  const s1Ratio = Number.isFinite(Number(input.ratio1)) && Number(input.ratio1) > 0 ? Number(input.ratio1) : 1;
  const s1Eta = Number.isFinite(Number(input.eta1Pct)) && Number(input.eta1Pct) > 0 ? Number(input.eta1Pct) : 100;
  const s2Ratio = Number.isFinite(Number(input.ratio2)) && Number(input.ratio2) > 0 ? Number(input.ratio2) : 1;
  const s2Eta = Number.isFinite(Number(input.eta2Pct)) && Number(input.eta2Pct) > 0 ? Number(input.eta2Pct) : 100;
  const s3Ratio = Number.isFinite(Number(input.ratio3)) && Number(input.ratio3) > 0 ? Number(input.ratio3) : 1;
  const s3Eta = Number.isFinite(Number(input.eta3Pct)) && Number(input.eta3Pct) > 0 ? Number(input.eta3Pct) : 100;

  if (s1Eta > 100 || s2Eta > 100 || s3Eta > 100) {
    throw new EngineeringValidationError('Stage efficiencies must be ≤ 100%.');
  }

  const etaTot = (s1Eta / 100) * (s2Eta / 100) * (s3Eta / 100);
  const ratioTot = s1Ratio * s2Ratio * s3Ratio;
  const pOut = pIn * etaTot;
  const pLoss = pIn - pOut;
  const nOut = nIn / ratioTot;
  const wIn = (2 * Math.PI * nIn) / 60;
  const wOut = (2 * Math.PI * nOut) / 60;
  const tIn = pIn / wIn;
  const tOut = pOut / wOut;

  const pM = makeMetric('p_out', 'Output Power P_out', pOut, 'kW', { isPrimary: true, dimensionKey: 'power' });
  return {
    toolId: 'power_transmission',
    discipline: 'machine_design',
    modeId: String(input.mode || 'multi_stage'),
    modeLabel: 'Multi-Stage Power Train Cascade',
    formulaTitle: 'Multi-Stage Power Transmission',
    formulaLatex: '\\eta_{\\text{tot}}=\\prod \\eta_i,\\quad P_{\\text{out}}=P_{\\text{in}}\\eta_{\\text{tot}},\\quad T=\\frac{P}{\\omega}',
    formulaPlain: 'η_tot = η₁·η₂·η₃ ; i_tot = i₁·i₂·i₃ ; T_out = P_out/ω_out',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('eta_tot', 'Overall Efficiency (%)', etaTot * 100, '', { alreadyInUnit: true }),
      makeMetric('p_loss', 'Total Mechanical Loss', pLoss, 'kW', { dimensionKey: 'power' }),
      makeMetric('i_tot', 'Total Speed Ratio i_tot', ratioTot, '', { alreadyInUnit: true }),
      makeMetric('n_out', 'Output Speed n_out (rpm)', nOut, '', { alreadyInUnit: true }),
      makeMetric('t_in', 'Input Torque T_in', tIn, 'N*m', { dimensionKey: 'moment' }),
      makeMetric('t_out', 'Output Torque T_out', tOut, 'N*m', { dimensionKey: 'moment' }),
    ],
    steps: [
      makeStep(1, 'Cascade Ratio & Efficiency', 'η_tot = η₁·η₂·η₃', 'Leave unused stages blank (defaults to ratio=1, η=100%).', `i_tot = ${fmtEng(ratioTot)}, η_tot = ${fmtEng(etaTot * 100)}%`),
      makeStep(2, 'Output Speed, Power & Torque', 'P_out = P_in·η_tot ; T_out = P_out/ω_out', 'Compute final output shaft torque and loss.', `P_out = ${pM.formatted}, T_out = ${fmtEng(tOut)} N·m, P_loss = ${fmtEng(pLoss / 1000)} kW`),
    ],
    warnings: [],
    assumptions: ['Steady-state continuous power flow with constant stage efficiencies.'],
    references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design.'],
    timestamp: now,
  };
}
