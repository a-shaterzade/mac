import { EngineeringCalculationResult } from '../shared/types';
import { CONSTANTS } from '../shared/engineeringCore';
import {
  assertFinite,
  assertNonNegative,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateWorkEnergy(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'work');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'work') {
    const F = toSI(Number(input.force), input.forceUnit || 'N', 'Force F');
    const d = toSI(Number(input.distance), input.lengthUnit || 'm', 'Displacement d');
    const thetaDeg = Number.isFinite(Number(input.angleDeg)) ? Number(input.angleDeg) : 0;
    const W = F * d * Math.cos((thetaDeg * Math.PI) / 180);
    const pM = makeMetric('W', 'Mechanical Work W', W, 'J', { isPrimary: true, dimensionKey: 'energy' });
    return {
      toolId: 'work_energy',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Mechanical Work (W = F·d·cosθ)',
      formulaTitle: 'Work of a Constant Force',
      formulaLatex: 'W = F \\cdot d \\cos\\theta',
      formulaPlain: 'W = F × d × cos(θ)',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('W_kJ', 'Work (kJ)', W, 'kJ', { dimensionKey: 'energy' }),
        makeMetric('F_par', 'Parallel Force F·cosθ', F * Math.cos((thetaDeg * Math.PI) / 180), 'N', { dimensionKey: 'force' }),
      ],
      steps: [
        makeStep(1, 'Evaluate Dot Product', 'W = F·d·cosθ', 'Only the force component parallel to displacement does work.', `W = ${fmtEng(F)} × ${fmtEng(d)} × cos(${fmtEng(thetaDeg)}°) = ${pM.formatted}`),
      ],
      warnings,
      assumptions: ['Constant force vector along a straight displacement path.'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 14).'],
      timestamp: now,
    };
  }

  if (mode === 'kinetic') {
    const m = assertPositive(toSI(Number(input.mass), input.massUnit || 'kg', 'Mass m'), 'Mass m');
    const v = toSI(Number(input.velocity), input.vUnit || 'm/s', 'Velocity v');
    const ke = 0.5 * m * v * v;
    const pM = makeMetric('KE', 'Kinetic Energy KE', ke, 'J', { isPrimary: true, dimensionKey: 'energy' });
    return {
      toolId: 'work_energy',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Translational Kinetic Energy',
      formulaTitle: 'Kinetic Energy',
      formulaLatex: 'KE = \\frac{1}{2} m v^2',
      formulaPlain: 'KE = ½ m v²',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('KE_kJ', 'Kinetic Energy (kJ)', ke, 'kJ', { dimensionKey: 'energy' }),
        makeMetric('p', 'Linear Momentum p = mv', m * v, 'kg*m/s', { dimensionKey: 'momentum' }),
      ],
      steps: [
        makeStep(1, 'Compute Kinetic Energy', 'KE = ½mv²', 'Classical translational kinetic energy.', `KE = 0.5 × ${fmtEng(m)} × (${fmtEng(v)})² = ${pM.formatted}`),
      ],
      warnings: Math.abs(v) > 3e7 ? ['Speed exceeds 0.1c; relativistic kinetic energy γmc² − mc² should be used.'] : warnings,
      assumptions: ['Non-relativistic rigid body / particle (v ≪ c).'],
      references: ['Halliday, Resnick & Walker, Fundamentals of Physics.'],
      timestamp: now,
    };
  }

  if (mode === 'potential') {
    const m = assertPositive(toSI(Number(input.mass), input.massUnit || 'kg', 'Mass m'), 'Mass m');
    const h = assertFinite(toSI(Number(input.height), input.lengthUnit || 'm', 'Height h'), 'Height h');
    const g = Number.isFinite(Number(input.g)) && Number(input.g) > 0 ? Number(input.g) : CONSTANTS.G0;
    const pe = m * g * h;
    const pM = makeMetric('PE', 'Gravitational Potential Energy', pe, 'J', { isPrimary: true, dimensionKey: 'energy' });
    return {
      toolId: 'work_energy',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Gravitational Potential Energy',
      formulaTitle: 'Potential Energy',
      formulaLatex: 'PE = m g h',
      formulaPlain: 'PE = m × g × h',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('PE_kJ', 'Potential Energy (kJ)', pe, 'kJ', { dimensionKey: 'energy' }),
        makeMetric('Wt', 'Weight W = mg', m * g, 'N', { dimensionKey: 'force' }),
      ],
      steps: [
        makeStep(1, 'Compute Potential Energy', 'PE = mgh', 'Relative to datum h = 0.', `PE = ${fmtEng(m)} × ${fmtEng(g)} × ${fmtEng(h)} = ${pM.formatted}`),
      ],
      warnings,
      assumptions: ['Uniform gravitational field g = ' + fmtEng(g) + ' m/s².'],
      references: ['CODATA 2018 standard gravity g₀ = 9.80665 m/s².'],
      timestamp: now,
    };
  }

  if (mode === 'spring') {
    const k = assertPositive(toSI(Number(input.k), input.kUnit || 'N/m', 'Spring constant k'), 'Spring constant k');
    const x = assertFinite(toSI(Number(input.x), input.lengthUnit || 'm', 'Displacement x'), 'Displacement x');
    const pe = 0.5 * k * x * x;
    const F = k * x;
    const pM = makeMetric('U_s', 'Elastic Spring Energy U', pe, 'J', { isPrimary: true, dimensionKey: 'energy' });
    return {
      toolId: 'work_energy',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Elastic Spring Potential Energy',
      formulaTitle: 'Hookean Spring Energy',
      formulaLatex: 'U_s = \\frac{1}{2} k x^2, \\quad F = k x',
      formulaPlain: 'U = ½ k x² ; F = k x',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('F_s', 'Restoring Force F', F, 'N', { dimensionKey: 'force' }),
        makeMetric('U_kJ', 'Energy (kJ)', pe, 'kJ', { dimensionKey: 'energy' }),
      ],
      steps: [
        makeStep(1, 'Compute Spring Energy & Force', 'U = ½kx² ; F = kx', 'Linear elastic deformation within proportional limit.', `U = ${pM.formatted}, F = ${fmtEng(F)} N`),
      ],
      warnings,
      assumptions: ['Linear Hookean spring with zero permanent set.'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics.'],
      timestamp: now,
    };
  }

  if (mode === 'conservation') {
    const m = assertPositive(toSI(Number(input.mass), input.massUnit || 'kg', 'Mass m'), 'Mass m');
    const h1 = assertFinite(toSI(Number(input.h1), input.lengthUnit || 'm', 'Initial height h₁'), 'Initial height h₁');
    const v1 = assertNonNegative(toSI(Number(input.v1), input.vUnit || 'm/s', 'Initial speed v₁'), 'Initial speed v₁');
    const h2 = assertFinite(toSI(Number(input.h2), input.lengthUnit || 'm', 'Final height h₂'), 'Final height h₂');
    const g = CONSTANTS.G0;
    const eTot = 0.5 * m * v1 * v1 + m * g * h1;
    const ke2 = eTot - m * g * h2;
    if (ke2 < 0) {
      throw new EngineeringValidationError(`Insufficient mechanical energy to reach height h₂ = ${fmtEng(h2)} m (KE₂ would be negative).`);
    }
    const v2 = Math.sqrt((2 * ke2) / m);
    const pM = makeMetric('v2', 'Final Speed v₂', v2, 'm/s', { isPrimary: true, dimensionKey: 'velocity' });
    return {
      toolId: 'work_energy',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Conservation of Mechanical Energy',
      formulaTitle: 'Energy Conservation',
      formulaLatex: '\\frac{1}{2}mv_1^2 + mgh_1 = \\frac{1}{2}mv_2^2 + mgh_2',
      formulaPlain: '½mv₁² + mgh₁ = ½mv₂² + mgh₂',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('E_tot', 'Total Mechanical Energy', eTot, 'J', { dimensionKey: 'energy' }),
        makeMetric('KE2', 'Final Kinetic Energy', ke2, 'J', { dimensionKey: 'energy' }),
        makeMetric('PE2', 'Final Potential Energy', m * g * h2, 'J', { dimensionKey: 'energy' }),
      ],
      steps: [
        makeStep(1, 'Initial Total Energy', 'E = ½mv₁² + mgh₁', 'Sum initial kinetic and gravitational potential energies.', `E = ${fmtEng(eTot)} J`),
        makeStep(2, 'Solve Final Speed', 'v₂ = √[2(E − mgh₂)/m]', 'Conservative field with zero non-conservative losses.', `v₂ = ${pM.formatted}`),
      ],
      warnings,
      assumptions: ['Frictionless conservative system (W_nc = 0).'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 14).'],
      timestamp: now,
    };
  }

  if (mode === 'power_efficiency') {
    const W = assertFinite(toSI(Number(input.work), input.energyUnit || 'J', 'Useful work W'), 'Useful work W');
    const t = assertPositive(toSI(Number(input.time), input.tUnit || 's', 'Time t'), 'Time t');
    const pInRaw = Number(input.pInput);
    const pOut = W / t;
    let etaPct = 100;
    const sec = [makeMetric('P_kW', 'Output Power (kW)', pOut, 'kW', { dimensionKey: 'power' })];
    if (Number.isFinite(pInRaw) && pInRaw > 0) {
      const pIn = toSI(pInRaw, input.pUnit || 'W', 'Input power P_in');
      etaPct = (pOut / pIn) * 100;
      sec.push(
        makeMetric('eta', 'Efficiency η (%)', etaPct, '', { alreadyInUnit: true }),
        makeMetric('loss', 'Power Loss', pIn - pOut, 'W', { dimensionKey: 'power' })
      );
      if (etaPct > 100) warnings.push('Calculated efficiency exceeds 100%; verify input/output power consistency.');
    }
    const pM = makeMetric('P_out', 'Mechanical Power P_out', pOut, 'W', { isPrimary: true, dimensionKey: 'power' });
    return {
      toolId: 'work_energy',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Mechanical Power & Efficiency',
      formulaTitle: 'Power & Efficiency',
      formulaLatex: 'P = \\frac{W}{t}, \\quad \\eta = \\frac{P_{\\text{out}}}{P_{\\text{in}}}',
      formulaPlain: 'P = W / t ; η = P_out / P_in',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [
        makeStep(1, 'Compute Average Power', 'P = W / t', 'Rate of performing useful mechanical work.', `P = ${fmtEng(W)} / ${fmtEng(t)} = ${pM.formatted}`),
      ],
      warnings,
      assumptions: ['Average steady power over duration t.'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics.'],
      timestamp: now,
    };
  }

  // rotational_ke
  const I = assertPositive(Number(input.inertiaI), 'Mass Moment of Inertia I (kg·m²)');
  const w = toSI(Number(input.omega), input.wUnit || 'rad/s', 'Angular velocity ω');
  const keRot = 0.5 * I * w * w;
  const pM = makeMetric('KE_rot', 'Rotational Kinetic Energy', keRot, 'J', { isPrimary: true, dimensionKey: 'energy' });
  return {
    toolId: 'work_energy',
    discipline: 'mechanics',
    modeId: mode,
    modeLabel: 'Rotational Kinetic Energy',
    formulaTitle: 'Rotational Energy',
    formulaLatex: 'KE_{\\text{rot}} = \\frac{1}{2} I \\omega^2',
    formulaPlain: 'KE_rot = ½ I ω²',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('KE_kJ', 'Energy (kJ)', keRot, 'kJ', { dimensionKey: 'energy' }),
      makeMetric('L', 'Angular Momentum L = Iω', I * w, 'kg*m^2', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Evaluate Rotational KE', 'KE_rot = ½Iω²', 'Rigid-body kinetic energy about fixed principal axis.', `KE_rot = 0.5 × ${fmtEng(I)} × (${fmtEng(w)})² = ${pM.formatted}`),
    ],
    warnings,
    assumptions: ['Rigid body rotating about fixed axis with centroidal/principal inertia I.'],
    references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 18).'],
    timestamp: now,
  };
}
