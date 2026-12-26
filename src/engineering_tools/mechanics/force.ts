import {
  EngineeringCalculationResult,
  EngineeringStep,
} from '../shared/types';
import {
  assertFinite,
  assertNonZero,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export type ForceMode =
  | 'compute_force'
  | 'compute_mass'
  | 'compute_accel'
  | 'convert_force'
  | 'components_3d';

export interface ForceInput {
  mode: ForceMode;
  mass: number;
  massUnit: string;
  accel: number;
  accelUnit: string;
  force: number;
  forceUnit: string;
  outputForceUnit: string;
  outputMassUnit: string;
  outputAccelUnit: string;
  // 3D components / direction angles
  compInputKind: 'angles' | 'vector';
  thetaXDeg: number;
  thetaYDeg: number;
  thetaZDeg: number;
  fx: number;
  fy: number;
  fz: number;
}

export function calculateForce(input: ForceInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  if (input.mode === 'compute_force') {
    const mSI = assertPositive(toSI(input.mass, input.massUnit, 'Mass'), 'Mass');
    const aSI = assertFinite(toSI(input.accel, input.accelUnit, 'Acceleration'), 'Acceleration');
    const fSI = mSI * aSI;
    const outUnit = input.outputForceUnit || 'N';
    const primary = makeMetric('force', 'Net Force (F)', fSI, outUnit, { isPrimary: true, dimensionKey: 'force' });

    steps.push(
      makeStep(1, 'Input Quantities', 'Given Data', 'Read mass and acceleration with units.', `m = ${input.mass} ${input.massUnit}, a = ${input.accel} ${input.accelUnit}`),
      makeStep(2, 'Convert to Base SI Units', 'SI Normalization', 'Convert mass to kg and acceleration to m/s².', `m = ${fmtEng(mSI)} kg, a = ${fmtEng(aSI)} m/s²`),
      makeStep(3, 'Select Governing Law', "Newton's Second Law", 'Net force equals mass multiplied by acceleration.', 'F = m × a', 'F = m \\cdot a'),
      makeStep(4, 'Substitute & Evaluate', 'Substitution', 'Multiply SI mass and SI acceleration to yield Newtons.', `F = (${fmtEng(mSI)}) × (${fmtEng(aSI)}) = ${fmtEng(fSI)} N`, `F = ${fmtEng(mSI)} \\times ${fmtEng(aSI)} = ${fmtEng(fSI)}\\;\\text{N}`),
      makeStep(5, 'Convert Output Unit', 'Unit Scaling', `Express resulting force in ${primary.unitLabel}.`, `F = ${primary.formatted}`, `F = ${fmtEng(primary.value)}\\;\\text{${primary.unitLabel}}`)
    );

    return {
      toolId: 'force',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Calculate Force (F = m · a)',
      formulaTitle: "Newton's Second Law of Motion",
      formulaLatex: 'F = m \\cdot a',
      formulaPlain: 'F = m × a',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('force_si', 'SI Base Force', fSI, 'N', { dimensionKey: 'force' }),
        makeMetric('force_kn', 'In Kilonewtons', fSI, 'kN', { dimensionKey: 'force' }),
        makeMetric('force_lbf', 'In Pound-Force', fSI, 'lbf', { dimensionKey: 'force' }),
        makeMetric('mass_si', 'Mass (SI)', mSI, 'kg', { dimensionKey: 'mass' }),
      ],
      steps,
      warnings,
      assumptions: ['Rigid body or particle with constant mass (dm/dt = 0) in an inertial reference frame.'],
      timestamp: now,
    };
  }

  if (input.mode === 'compute_mass') {
    const fSI = assertFinite(toSI(input.force, input.forceUnit, 'Force'), 'Force');
    const aSI = assertNonZero(toSI(input.accel, input.accelUnit, 'Acceleration'), 'Acceleration');
    const mSI = fSI / aSI;
    if (mSI <= 0) {
      throw new EngineeringValidationError('Resulting mass is non-positive; ensure Force and Acceleration have the same sign.');
    }
    const primary = makeMetric('mass', 'Mass (m)', mSI, input.outputMassUnit || 'kg', {
      isPrimary: true,
      dimensionKey: 'mass',
    });

    steps.push(
      makeStep(1, 'Input Quantities', 'Given Data', 'Read net force and acceleration.', `F = ${input.force} ${input.forceUnit}, a = ${input.accel} ${input.accelUnit}`),
      makeStep(2, 'SI Conversion', 'SI Normalization', 'Convert force to N and acceleration to m/s².', `F = ${fmtEng(fSI)} N, a = ${fmtEng(aSI)} m/s²`),
      makeStep(3, 'Select Formula', "Newton's Second Law (Mass Form)", 'Rearrange F = m·a to isolate mass m.', 'm = F / a', 'm = \\frac{F}{a}'),
      makeStep(4, 'Substitute & Convert', 'Evaluation', `Divide F by a and express in ${primary.unitLabel}.`, `m = ${fmtEng(fSI)} / ${fmtEng(aSI)} = ${primary.formatted}`, `m = \\frac{${fmtEng(fSI)}}{${fmtEng(aSI)}} = ${fmtEng(primary.value)}\\;\\text{${primary.unitLabel}}`)
    );

    return {
      toolId: 'force',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Calculate Mass (m = F / a)',
      formulaTitle: 'Inertial Mass from Force & Acceleration',
      formulaLatex: 'm = \\frac{F}{a}',
      formulaPlain: 'm = F / a',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('mass_kg', 'Mass (kg)', mSI, 'kg', { dimensionKey: 'mass' }),
        makeMetric('mass_g', 'Mass (g)', mSI, 'g', { dimensionKey: 'mass' }),
        makeMetric('mass_lb', 'Mass (lb)', mSI, 'lb', { dimensionKey: 'mass' }),
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  if (input.mode === 'compute_accel') {
    const fSI = assertFinite(toSI(input.force, input.forceUnit, 'Force'), 'Force');
    const mSI = assertPositive(toSI(input.mass, input.massUnit, 'Mass'), 'Mass');
    const aSI = fSI / mSI;
    const primary = makeMetric('accel', 'Acceleration (a)', aSI, input.outputAccelUnit || 'm/s^2', {
      isPrimary: true,
      dimensionKey: 'accel',
    });

    steps.push(
      makeStep(1, 'Input Quantities', 'Given Data', 'Read net force and mass.', `F = ${input.force} ${input.forceUnit}, m = ${input.mass} ${input.massUnit}`),
      makeStep(2, 'SI Conversion', 'SI Normalization', 'Convert force to N and mass to kg.', `F = ${fmtEng(fSI)} N, m = ${fmtEng(mSI)} kg`),
      makeStep(3, 'Select Formula', "Newton's Second Law (Acceleration Form)", 'Rearrange F = m·a for acceleration a.', 'a = F / m', 'a = \\frac{F}{m}'),
      makeStep(4, 'Substitute & Convert', 'Evaluation', `Evaluate a and convert to ${primary.unitLabel}.`, `a = ${fmtEng(fSI)} / ${fmtEng(mSI)} = ${primary.formatted}`, `a = \\frac{${fmtEng(fSI)}}{${fmtEng(mSI)}} = ${fmtEng(primary.value)}\\;\\text{${primary.unitLabel}}`)
    );

    return {
      toolId: 'force',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Calculate Acceleration (a = F / m)',
      formulaTitle: 'Acceleration from Force & Mass',
      formulaLatex: 'a = \\frac{F}{m}',
      formulaPlain: 'a = F / m',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('accel_si', 'SI Acceleration', aSI, 'm/s^2', { dimensionKey: 'accel' }),
        makeMetric('accel_g', 'In g-units (g₀)', aSI, 'g0', { dimensionKey: 'accel' }),
        makeMetric('accel_ft', 'In ft/s²', aSI, 'ft/s^2', { dimensionKey: 'accel' }),
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  if (input.mode === 'convert_force') {
    const fSI = assertFinite(toSI(input.force, input.forceUnit, 'Force'), 'Force');
    const primary = makeMetric('force_conv', 'Converted Force', fSI, input.outputForceUnit || 'kN', {
      isPrimary: true,
      dimensionKey: 'force',
    });
    steps.push(
      makeStep(1, 'Input Force', 'Given Data', 'Read input force magnitude and source unit.', `F = ${input.force} ${input.forceUnit}`),
      makeStep(2, 'Normalize to Newtons (N)', 'SI Base Bridge', 'Convert source force to SI base Newtons.', `F = ${fmtEng(fSI)} N`),
      makeStep(3, 'Scale to Target Unit', 'Unit Conversion', `Divide by conversion factor for ${primary.unitLabel}.`, `F = ${primary.formatted}`)
    );

    return {
      toolId: 'force',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Convert Force Units',
      formulaTitle: 'Dimensional Force Conversion',
      formulaLatex: 'F_{\\text{target}} = F_{\\text{SI}} \\div k_{\\text{target}}',
      formulaPlain: 'F_target = F_SI / factor',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('f_n', 'Newtons (N)', fSI, 'N', { dimensionKey: 'force' }),
        makeMetric('f_kn', 'Kilonewtons (kN)', fSI, 'kN', { dimensionKey: 'force' }),
        makeMetric('f_lbf', 'Pound-force (lbf)', fSI, 'lbf', { dimensionKey: 'force' }),
        makeMetric('f_kgf', 'Kilogram-force (kgf)', fSI, 'kgf', { dimensionKey: 'force' }),
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  // 3D Force Vector Components
  const fUnit = input.forceUnit || 'N';
  let fxSI = 0;
  let fySI = 0;
  let fzSI = 0;
  let magSI = 0;
  let alphaDeg = 0;
  let betaDeg = 0;
  let gammaDeg = 0;

  if (input.compInputKind === 'vector') {
    fxSI = assertFinite(toSI(input.fx, fUnit, 'Fx'), 'Fx');
    fySI = assertFinite(toSI(input.fy, fUnit, 'Fy'), 'Fy');
    fzSI = assertFinite(toSI(input.fz, fUnit, 'Fz'), 'Fz');
    magSI = Math.hypot(fxSI, fySI, fzSI);
    if (magSI < 1e-15) {
      throw new EngineeringValidationError('Zero force vector has undefined direction angles.');
    }
    alphaDeg = (Math.acos(Math.max(-1, Math.min(1, fxSI / magSI))) * 180) / Math.PI;
    betaDeg = (Math.acos(Math.max(-1, Math.min(1, fySI / magSI))) * 180) / Math.PI;
    gammaDeg = (Math.acos(Math.max(-1, Math.min(1, fzSI / magSI))) * 180) / Math.PI;
  } else {
    magSI = assertPositive(toSI(input.force, fUnit, 'Force magnitude'), 'Force magnitude');
    const ax = assertFinite(input.thetaXDeg, 'θx');
    const ay = assertFinite(input.thetaYDeg, 'θy');
    const az = assertFinite(input.thetaZDeg, 'θz');
    const cx = Math.cos((ax * Math.PI) / 180);
    const cy = Math.cos((ay * Math.PI) / 180);
    const cz = Math.cos((az * Math.PI) / 180);
    const normSq = cx * cx + cy * cy + cz * cz;
    if (Math.abs(normSq - 1) > 0.03) {
      warnings.push(
        `Direction cosines verify cos²θx + cos²θy + cos²θz = ${normSq.toFixed(4)} ≠ 1.000; components are projected and unit-normalized.`
      );
    }
    const norm = Math.sqrt(normSq);
    if (norm < 1e-12) {
      throw new EngineeringValidationError('Invalid coordinate direction angles: all cosines are zero.');
    }
    fxSI = magSI * (cx / norm);
    fySI = magSI * (cy / norm);
    fzSI = magSI * (cz / norm);
    alphaDeg = (Math.acos(cx / norm) * 180) / Math.PI;
    betaDeg = (Math.acos(cy / norm) * 180) / Math.PI;
    gammaDeg = (Math.acos(cz / norm) * 180) / Math.PI;
  }

  const outUnit = input.outputForceUnit || fUnit;
  const primary = makeMetric('f_mag', 'Resultant |F|', magSI, outUnit, { isPrimary: true, dimensionKey: 'force' });
  const fxM = makeMetric('fx', 'Fx (X-component)', fxSI, outUnit, { dimensionKey: 'force' });
  const fyM = makeMetric('fy', 'Fy (Y-component)', fySI, outUnit, { dimensionKey: 'force' });
  const fzM = makeMetric('fz', 'Fz (Z-component)', fzSI, outUnit, { dimensionKey: 'force' });

  steps.push(
    makeStep(1, 'Input Force Representation', '3D Vector Analysis', input.compInputKind === 'vector' ? 'Read Cartesian components (Fx, Fy, Fz).' : 'Read force magnitude |F| and coordinate direction angles (θx, θy, θz).', input.compInputKind === 'vector' ? `F = (${input.fx}, ${input.fy}, ${input.fz}) ${fUnit}` : `|F| = ${input.force} ${fUnit}, θ = (${input.thetaXDeg}°, ${input.thetaYDeg}°, ${input.thetaZDeg}°)`),
    makeStep(2, 'Resolve Cartesian Components', 'Direction Cosines', 'Compute Fx = F cos(θx), Fy = F cos(θy), Fz = F cos(θz) and resultant |F| = √(Fx²+Fy²+Fz²).', `Fx = ${fxM.formatted}, Fy = ${fyM.formatted}, Fz = ${fzM.formatted}`, `\\vec{F} = ${fmtEng(fxM.value)}\\hat{i} + ${fmtEng(fyM.value)}\\hat{j} + ${fmtEng(fzM.value)}\\hat{k}\\;\\text{${primary.unitLabel}}`),
    makeStep(3, 'Direction Angles Check', 'cos²α + cos²β + cos²γ = 1', 'Verify normalized direction angles from coordinate axes.', `θx=${fmtEng(alphaDeg, 4)}°, θy=${fmtEng(betaDeg, 4)}°, θz=${fmtEng(gammaDeg, 4)}°`)
  );

  return {
    toolId: 'force',
    discipline: 'mechanics',
    modeId: input.mode,
    modeLabel: '3D Force Components (X, Y, Z)',
    formulaTitle: '3D Force Vector & Direction Cosines',
    formulaLatex: '\\vec{F} = F_x\\hat{i} + F_y\\hat{j} + F_z\\hat{k}, \\quad |\\vec{F}| = \\sqrt{F_x^2 + F_y^2 + F_z^2}',
    formulaPlain: 'Fx = F·cos(θx), Fy = F·cos(θy), Fz = F·cos(θz)',
    primaryMetric: primary,
    secondaryMetrics: [
      fxM,
      fyM,
      fzM,
      makeMetric('theta_x', 'Angle θx', alphaDeg, 'deg', { alreadyInUnit: true, dimensionKey: 'angle' }),
      makeMetric('theta_y', 'Angle θy', betaDeg, 'deg', { alreadyInUnit: true, dimensionKey: 'angle' }),
      makeMetric('theta_z', 'Angle θz', gammaDeg, 'deg', { alreadyInUnit: true, dimensionKey: 'angle' }),
    ],
    steps,
    warnings,
    schematic: {
      kind: 'vector3d',
      caption: '3D Force Vector Projection (X, Y, Z)',
      data: { fx: fxM.value, fy: fyM.value, fz: fzM.value, unit: primary.unitLabel },
    },
    timestamp: now,
  };
}
