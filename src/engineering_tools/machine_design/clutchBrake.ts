import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateClutchBrake(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'plate_clutch');
  const now = new Date().toISOString();

  if (mode === 'plate_clutch') {
    const Fa = assertPositive(toSI(Number(input.clampForce), input.forceUnit || 'N', 'Clamping force F_a'), 'F_a');
    const mu = assertPositive(Number(input.mu), 'Friction coefficient μ');
    const ro = assertPositive(toSI(Number(input.outerRadius), 'mm', 'Outer radius r_o'), 'r_o');
    const ri = assertPositive(toSI(Number(input.innerRadius), 'mm', 'Inner radius r_i'), 'r_i');
    if (ri >= ro) throw new EngineeringValidationError('Inner radius r_i must be smaller than outer radius r_o.');
    const N = Number.isFinite(Number(input.surfaces)) && Number(input.surfaces) >= 1 ? Math.round(Number(input.surfaces)) : 1;

    const rEffWear = 0.5 * (ro + ri);
    const rEffPress = (2 / 3) * ((ro ** 3 - ri ** 3) / (ro ** 2 - ri ** 2));
    const T_wear = N * mu * Fa * rEffWear;
    const T_press = N * mu * Fa * rEffPress;

    const pM = makeMetric('T_wear', 'Torque Capacity (Uniform Wear)', T_wear, 'N*m', { isPrimary: true, dimensionKey: 'moment' });
    return {
      toolId: 'clutch_brake',
      discipline: 'machine_design',
      modeId: mode,
      modeLabel: `Disc Clutch (${N} Friction Surface${N > 1 ? 's' : ''})`,
      formulaTitle: 'Axial Plate Clutch Torque',
      formulaLatex: 'T_{\\text{wear}}=N\\mu F_a\\frac{r_o+r_i}{2}, \\quad T_{\\text{press}}=\\frac{2}{3}N\\mu F_a\\frac{r_o^3-r_i^3}{r_o^2-r_i^2}',
      formulaPlain: 'T_wear = N·μ·F_a·(r_o+r_i)/2',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('T_press', 'Torque (Uniform Pressure)', T_press, 'N*m', { dimensionKey: 'moment' }),
        makeMetric('r_wear', 'Mean Radius (mm)', rEffWear * 1000, '', { alreadyInUnit: true }),
        makeMetric('p_avg', 'Avg Contact Pressure', Fa / (Math.PI * (ro * ro - ri * ri)), 'MPa', { dimensionKey: 'pressure' }),
      ],
      steps: [
        makeStep(1, 'Uniform Wear vs Uniform Pressure', 'Conservative design uses Uniform Wear.', `N = ${N} surfaces, μ = ${fmtEng(mu)}, r_o = ${fmtEng(ro * 1000)} mm, r_i = ${fmtEng(ri * 1000)} mm.`, `T_wear = ${pM.formatted}, T_press = ${fmtEng(T_press)} N·m`),
      ],
      warnings: [],
      assumptions: ['Uniform Wear applies to run-in clutches (more conservative than Uniform Pressure).'],
      references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design (Ch. 16).'],
      timestamp: now,
    };
  }

  // brake_stop
  const I = assertPositive(Number(input.inertiaI), 'Rotating Inertia I (kg·m²)');
  const w0 = assertPositive(toSI(Number(input.omega), input.wUnit || 'rad/s', 'Initial speed ω₀'), 'ω₀');
  const Tb = assertPositive(toSI(Number(input.brakeTorque), input.momentUnit || 'N*m', 'Braking torque T_b'), 'T_b');
  const energy = 0.5 * I * w0 * w0;
  const alpha = Tb / I;
  const tStop = w0 / alpha;
  const thetaRev = (0.5 * w0 * tStop) / (2 * Math.PI);
  const pAvg = energy / tStop;
  const pPeak = Tb * w0;

  const pM = makeMetric('t_stop', 'Stopping Time t_s', tStop, 's', { isPrimary: true, dimensionKey: 'time' });
  return {
    toolId: 'clutch_brake',
    discipline: 'machine_design',
    modeId: mode,
    modeLabel: 'Brake Stopping Energy & Time',
    formulaTitle: 'Rotary Braking Dynamics',
    formulaLatex: 'E=\\frac{1}{2}I\\omega_0^2, \\quad t_s=\\frac{I\\omega_0}{T_b}, \\quad P_{\\text{avg}}=\\frac{E}{t_s}',
    formulaPlain: 'E = ½Iω₀² ; t_s = Iω₀ / T_b ; P_peak = T_b·ω₀',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('E', 'Stopping Energy Dissipated', energy, 'J', { dimensionKey: 'energy' }),
      makeMetric('p_avg', 'Average Heat Power', pAvg, 'W', { dimensionKey: 'power' }),
      makeMetric('p_peak', 'Initial Peak Power', pPeak, 'W', { dimensionKey: 'power' }),
      makeMetric('revs', 'Revolutions to Stop', thetaRev, '', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Kinetic Energy & Deceleration', 'E = ½Iω₀² ; α = T_b/I', 'All rotational kinetic energy converts to brake heat.', `E = ${fmtEng(energy)} J, t_s = ${pM.formatted}`),
    ],
    warnings: [],
    assumptions: ['Constant braking torque T_b until full stop; zero windage/rolling drag credit.'],
    references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design (Ch. 16).'],
    timestamp: now,
  };
}
