import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateMotor(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'induction');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'induction') {
    const f = assertPositive(toSI(Number(input.frequency), input.freqUnit || 'Hz', 'Frequency f'), 'Frequency f');
    const poles = assertPositive(Number(input.poles), 'Number of poles p');
    if (poles % 2 !== 0 || !Number.isInteger(poles)) {
      throw new EngineeringValidationError('Induction motor pole count p must be a positive even integer (2, 4, 6, 8...).');
    }
    const nActual = assertPositive(Number(input.speedRpm), 'Rotor speed n (rpm)');
    const ns = (120 * f) / poles;
    const slip = (ns - nActual) / ns;
    const fRotor = Math.abs(slip) * f;
    if (slip < 0) warnings.push('Negative slip (n > n_s): machine is operating in super-synchronous generator mode.');

    const sec = [
      makeMetric('ns', 'Synchronous Speed n_s (rpm)', ns, '', { alreadyInUnit: true }),
      makeMetric('s_pct', 'Slip s (%)', slip * 100, '', { alreadyInUnit: true }),
      makeMetric('fr', 'Rotor Current Freq f_r', fRotor, 'Hz', { dimensionKey: 'frequency' }),
    ];
    if (Number.isFinite(Number(input.pOut)) && Number(input.pOut) > 0) {
      const pOut = toSI(Number(input.pOut), input.powerUnit || 'kW', 'Shaft output power');
      const w = (2 * Math.PI * nActual) / 60;
      sec.push(makeMetric('torque', 'Shaft Torque T = P/ω', pOut / w, 'N*m', { dimensionKey: 'moment' }));
    }

    const pM = makeMetric('slip', 'Slip s (fraction)', slip, '', { isPrimary: true, alreadyInUnit: true });
    return {
      toolId: 'motor_calculator',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: 'Induction Motor Speed & Slip',
      formulaTitle: 'AC Induction Motor Kinematics',
      formulaLatex: 'n_s = \\frac{120 f}{p}, \\quad s = \\frac{n_s - n}{n_s}, \\quad f_r = s f',
      formulaPlain: 'n_s = 120f / p ; s = (n_s − n) / n_s ; f_r = s·f',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [
        makeStep(1, 'Synchronous Field Speed', 'n_s = 120·f / p', 'Stator rotating magnetic field speed.', `n_s = 120 × ${fmtEng(f)} / ${poles} = ${fmtEng(ns)} rpm`),
        makeStep(2, 'Compute Slip & Rotor Frequency', 's = (n_s − n)/n_s ; f_r = s·f', 'Typical full-load induction motor slip is 1%–6%.', `s = ${fmtEng(slip * 100)}%, f_r = ${fmtEng(fRotor)} Hz`),
      ],
      warnings,
      assumptions: ['Steady sinusoidal supply frequency f.'],
      references: ['Chapman, S. J., Electric Machinery Fundamentals (Ch. 6).'],
      timestamp: now,
    };
  }

  // torque_efficiency
  const pOut = assertPositive(toSI(Number(input.pOut), input.powerUnit || 'kW', 'Shaft output power'), 'Output power');
  const speedRpm = assertPositive(Number(input.speedRpm), 'Shaft speed (rpm)');
  const etaPct = Number.isFinite(Number(input.efficiencyPct)) ? assertPositive(Number(input.efficiencyPct), 'Efficiency (%)') : 100;
  if (etaPct > 100) throw new EngineeringValidationError('Motor efficiency cannot exceed 100%.');
  const w = (2 * Math.PI * speedRpm) / 60;
  const torque = pOut / w;
  const pIn = pOut / (etaPct / 100);
  const pLoss = pIn - pOut;

  const pM = makeMetric('torque', 'Shaft Torque T', torque, 'N*m', { isPrimary: true, dimensionKey: 'moment' });
  return {
    toolId: 'motor_calculator',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: 'Motor Torque, Power & Efficiency',
    formulaTitle: 'Motor Shaft Power Balance',
    formulaLatex: 'T = \\frac{P_{\\text{out}}}{\\omega}, \\quad P_{\\text{in}} = \\frac{P_{\\text{out}}}{\\eta}',
    formulaPlain: 'T = P_out / ω ; P_in = P_out / η',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('p_in', 'Electrical Input Power', pIn, 'W', { dimensionKey: 'power' }),
      makeMetric('p_loss', 'Total Losses', pLoss, 'W', { dimensionKey: 'power' }),
      makeMetric('p_hp', 'Output Power (hp)', pOut, 'hp', { dimensionKey: 'power' }),
      makeMetric('w', 'Angular Speed ω', w, 'rad/s', { dimensionKey: 'angularVel' }),
    ],
    steps: [
      makeStep(1, 'Convert Speed & Compute Torque', 'ω = 2πn/60 ; T = P_out/ω', 'Mechanical shaft torque.', `ω = ${fmtEng(w)} rad/s, T = ${pM.formatted}`),
      makeStep(2, 'Input Power & Losses', 'P_in = P_out / η', 'Electrical input required at stated efficiency.', `P_in = ${fmtEng(pIn)} W, Losses = ${fmtEng(pLoss)} W`),
    ],
    warnings: [],
    assumptions: ['Steady continuous shaft load.'],
    references: ['Chapman, S. J., Electric Machinery Fundamentals.'],
    timestamp: now,
  };
}
