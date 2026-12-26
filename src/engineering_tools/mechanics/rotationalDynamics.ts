import { EngineeringCalculationResult } from '../shared/types';
import {
  assertFinite,
  assertNonNegative,
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateRotationalDynamics(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'torque_inertia');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'torque_inertia') {
    const I = assertPositive(Number(input.inertiaI), 'Mass Moment of Inertia I (kg·m²)');
    const alpha = assertFinite(Number(input.alpha), 'Angular Acceleration α (rad/s²)');
    const tau = I * alpha;
    const sec = [];
    if (Number.isFinite(Number(input.omega)) && Number(input.omega) !== 0) {
      const w = toSI(Number(input.omega), input.wUnit || 'rad/s', 'Angular velocity ω');
      sec.push(
        makeMetric('P', 'Instantaneous Power P = τω', tau * w, 'W', { dimensionKey: 'power' }),
        makeMetric('KE_rot', 'Rotational KE = ½Iω²', 0.5 * I * w * w, 'J', { dimensionKey: 'energy' }),
        makeMetric('L', 'Angular Momentum L = Iω', I * w, 'kg*m^2', { alreadyInUnit: true })
      );
    }
    const pM = makeMetric('tau', 'Dynamic Torque τ = I·α', tau, 'N*m', { isPrimary: true, dimensionKey: 'moment' });
    return {
      toolId: 'rotational_dynamics',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Newton-Euler Rotation (τ = I·α)',
      formulaTitle: 'Rotational Dynamics',
      formulaLatex: '\\tau = I \\alpha, \\quad P = \\tau \\omega, \\quad L = I \\omega',
      formulaPlain: 'τ = I × α ; P = τ × ω ; L = I × ω',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [
        makeStep(1, 'Apply Newton-Euler Law', 'τ = I·α', 'Torque required to impart angular acceleration α.', `τ = ${fmtEng(I)} × ${fmtEng(alpha)} = ${pM.formatted}`),
      ],
      warnings,
      assumptions: ['Rigid body rotating about fixed centroidal or principal axis.'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 17).'],
      timestamp: now,
    };
  }

  if (mode === 'solve_inertia') {
    const tau = assertFinite(toSI(Number(input.torque), input.momentUnit || 'N*m', 'Torque τ'), 'Torque τ');
    const alpha = assertFinite(Number(input.alpha), 'Angular Acceleration α (rad/s²)');
    if (Math.abs(alpha) < 1e-12) {
      throw new Error('Angular acceleration α cannot be zero.');
    }
    const I = tau / alpha;
    if (I <= 0) warnings.push('Resulting inertia I is non-positive; verify sign agreement between τ and α.');
    const pM = makeMetric('I', 'Dynamic Mass Moment of Inertia I', I, 'kg*m^2', { isPrimary: true, dimensionKey: 'massInertia' });
    return {
      toolId: 'rotational_dynamics',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Effective Inertia from τ & α',
      formulaTitle: 'Dynamic Inertia',
      formulaLatex: 'I = \\frac{\\tau}{\\alpha}',
      formulaPlain: 'I = τ / α',
      primaryMetric: pM,
      secondaryMetrics: [],
      steps: [makeStep(1, 'Compute Effective Inertia', 'I = τ / α', 'Effective rotational inertia about spin axis.', `I = ${fmtEng(tau)} / ${fmtEng(alpha)} = ${pM.formatted}`)],
      warnings,
      assumptions: ['Net torque τ includes friction/load deductions.'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 17).'],
      timestamp: now,
    };
  }

  // spin_up
  const I = assertPositive(Number(input.inertiaI), 'Mass Moment of Inertia I (kg·m²)');
  const w0 = toSI(Number(input.w0), input.wUnit || 'rad/s', 'Initial speed ω₀');
  const wf = toSI(Number(input.wf), input.wUnit || 'rad/s', 'Final speed ω_f');
  const t = assertPositive(toSI(Number(input.t), input.tUnit || 's', 'Acceleration time t'), 'Time t');
  const alpha = (wf - w0) / t;
  const tau = I * alpha;
  const work = 0.5 * I * (wf * wf - w0 * w0);
  const pAvg = work / t;
  const pPeak = tau * Math.max(Math.abs(w0), Math.abs(wf));
  const pM = makeMetric('tau', 'Required Average Torque τ', tau, 'N*m', { isPrimary: true, dimensionKey: 'moment' });
  return {
    toolId: 'rotational_dynamics',
    discipline: 'mechanics',
    modeId: mode,
    modeLabel: 'Flywheel / Rotor Spin-Up',
    formulaTitle: 'Rotational Acceleration Work & Torque',
    formulaLatex: '\\alpha = \\frac{\\omega_f - \\omega_0}{t}, \\quad \\tau = I\\alpha, \\quad W = \\frac{1}{2}I(\\omega_f^2 - \\omega_0^2)',
    formulaPlain: 'α = (ω_f−ω₀)/t ; τ = Iα ; W = ½I(ω_f²−ω₀²)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('alpha', 'Angular Accel α', alpha, 'rad/s^2', { dimensionKey: 'angularAccel' }),
      makeMetric('W', 'Work Done W', work, 'J', { dimensionKey: 'energy' }),
      makeMetric('P_avg', 'Average Power', pAvg, 'W', { dimensionKey: 'power' }),
      makeMetric('P_pk', 'Peak Power |τ·ω_max|', pPeak, 'W', { dimensionKey: 'power' }),
    ],
    steps: [
      makeStep(1, 'Compute Angular Acceleration', 'α = (ω_f − ω₀) / t', 'Uniform ramp from ω₀ to ω_f.', `α = ${fmtEng(alpha)} rad/s²`),
      makeStep(2, 'Required Torque & Energy', 'τ = I·α ; W = ΔKE_rot', 'Torque and net rotational energy change.', `τ = ${pM.formatted}, W = ${fmtEng(work)} J`),
    ],
    warnings,
    assumptions: ['Constant torque ramp neglecting windage/bearing drag.'],
    references: ['Shigley’s Mechanical Engineering Design; Hibbeler Dynamics.'],
    timestamp: now,
  };
}
