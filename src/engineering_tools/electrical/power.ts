import { EngineeringCalculationResult, EngineeringStep } from '../shared/types';
import {
  assertFinite,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export type PowerSystemMode = 'single_phase_vi' | 'single_phase_current' | 'three_phase_vi' | 'three_phase_current';

export interface ElectricalPowerInput {
  mode: PowerSystemMode;
  voltage: number; // V_rms (1-ph) or V_LL (3-ph)
  voltageUnit: string;
  current: number;
  currentUnit: string;
  activePower: number;
  powerUnit: string;
  powerFactor: number; // 0 < PF <= 1
  pfType: 'lagging' | 'leading';
  threePhaseConn: 'wye' | 'delta';
}

export function calculateElectricalPower(input: ElectricalPowerInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  const vU = input.voltageUnit || 'V';
  const iU = input.currentUnit || 'A';
  const pU = input.powerUnit || 'W';

  const V = assertPositive(toSI(input.voltage, vU, 'Voltage'), 'Voltage');
  const pf = assertFinite(input.powerFactor, 'Power factor');
  if (pf <= 0 || pf > 1) {
    throw new EngineeringValidationError('Power factor must satisfy 0 < PF ≤ 1.');
  }

  const thetaRad = Math.acos(pf) * (input.pfType === 'leading' ? -1 : 1);
  const thetaDeg = (thetaRad * 180) / Math.PI;
  const is3Ph = input.mode === 'three_phase_vi' || input.mode === 'three_phase_current';
  const isSolveI = input.mode === 'single_phase_current' || input.mode === 'three_phase_current';
  const root3 = is3Ph ? Math.sqrt(3) : 1;

  let I = 0;
  let S = 0;
  let P = 0;
  let Q = 0;

  if (isSolveI) {
    P = assertPositive(toSI(input.activePower, pU, 'Active Power P'), 'Active Power P');
    S = P / pf;
    Q = S * Math.sin(thetaRad);
    I = S / (root3 * V);
  } else {
    I = assertPositive(toSI(input.current, iU, 'Current I'), 'Current I');
    S = root3 * V * I;
    P = S * pf;
    Q = S * Math.sin(thetaRad);
  }

  const pM = makeMetric('p', 'Active Power (P)', P, pU, { isPrimary: !isSolveI, dimensionKey: 'power' });
  const iM = makeMetric('i_line', is3Ph ? 'Line Current (IL)' : 'Current (I)', I, iU, {
    isPrimary: isSolveI,
    dimensionKey: 'current',
  });
  const qM = makeMetric('q', 'Reactive Power (Q)', Q, 'var', { dimensionKey: 'reactivePower' });
  const sM = makeMetric('s', 'Apparent Power (S)', S, 'VA', { dimensionKey: 'apparentPower' });

  const secondary = [
    ...(isSolveI ? [pM] : [iM]),
    qM,
    sM,
    makeMetric('theta', 'Phase Angle (θ)', thetaDeg, 'deg', { alreadyInUnit: true, dimensionKey: 'angle' }),
  ];

  if (is3Ph) {
    const vPh = input.threePhaseConn === 'wye' ? V / Math.sqrt(3) : V;
    const iPh = input.threePhaseConn === 'wye' ? I : I / Math.sqrt(3);
    secondary.push(
      makeMetric('v_ph', `Phase Voltage (${input.threePhaseConn.toUpperCase()})`, vPh, vU, { dimensionKey: 'voltage' }),
      makeMetric('i_ph', `Phase Current (${input.threePhaseConn.toUpperCase()})`, iPh, iU, { dimensionKey: 'current' })
    );
  }

  steps.push(
    makeStep(1, 'Normalize Inputs & Phase Angle', 'θ = arccos(PF)', `PF = ${pf} ${input.pfType} ⇒ θ = ${fmtEng(thetaDeg, 4)}°.`, `${is3Ph ? 'Balanced 3-Phase' : 'Single-Phase'} · V = ${fmtEng(V)} V`),
    makeStep(
      2,
      isSolveI ? 'Compute Apparent Power & Required Current' : 'Compute P, Q, S Power Triangle',
      is3Ph ? 'P = √3·VL·IL·PF' : 'P = V·I·PF',
      'Apply power triangle relationships S² = P² + Q².',
      `P = ${pM.formatted}, Q = ${qM.formatted}, S = ${sM.formatted}, I = ${iM.formatted}`
    )
  );

  return {
    toolId: 'electrical_power',
    discipline: 'electrical',
    modeId: input.mode,
    modeLabel: `${is3Ph ? 'Three-Phase' : 'Single-Phase'} · ${isSolveI ? 'Solve Current from P & V' : 'Power Triangle (P, Q, S)'}`,
    formulaTitle: is3Ph ? 'Balanced Three-Phase AC Power' : 'Single-Phase AC Power',
    formulaLatex: is3Ph
      ? 'S = \\sqrt{3}\\,V_L I_L, \\quad P = S\\cos\\theta, \\quad Q = S\\sin\\theta'
      : 'S = V I, \\quad P = S\\cos\\theta, \\quad Q = S\\sin\\theta',
    formulaPlain: is3Ph ? 'S = √3·VL·IL ; P = S·PF ; Q = S·sin θ' : 'S = V·I ; P = S·PF ; Q = S·sin θ',
    primaryMetric: isSolveI ? iM : pM,
    secondaryMetrics: secondary,
    steps,
    warnings,
    timestamp: now,
  };
}
