import { EngineeringCalculationResult, EngineeringStep } from '../shared/types';
import {
  assertFinite,
  assertNonZero,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export type MomentMode =
  | 'scalar_moment'
  | 'solve_force'
  | 'solve_arm'
  | 'about_point_3d'
  | 'cross_3d';

export interface MomentInput {
  mode: MomentMode;
  force: number;
  forceUnit: string;
  distance: number;
  lengthUnit: string;
  angleDeg: number;
  moment: number;
  momentUnit: string;
  outputMomentUnit: string;
  // 3D vectors
  rx: number;
  ry: number;
  rz: number;
  px: number;
  py: number;
  pz: number;
  ox: number;
  oy: number;
  oz: number;
  fx: number;
  fy: number;
  fz: number;
}

export function calculateMoment(input: MomentInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  if (input.mode === 'scalar_moment') {
    const fSI = assertFinite(toSI(input.force, input.forceUnit, 'Force'), 'Force');
    const dSI = assertFinite(toSI(input.distance, input.lengthUnit, 'Lever Arm'), 'Lever Arm');
    const angleDeg = assertFinite(input.angleDeg, 'Angle');
    const sinTheta = Math.sin((angleDeg * Math.PI) / 180);
    const mSI = fSI * dSI * sinTheta;
    const dPerp = dSI * sinTheta;
    const primary = makeMetric('moment', 'Moment / Torque (M)', mSI, input.outputMomentUnit || 'N*m', {
      isPrimary: true,
      dimensionKey: 'moment',
    });
    const direction = Math.abs(mSI) < 1e-12 ? 'Zero Moment (Collinear)' : mSI > 0 ? 'Counter-Clockwise (+CCW)' : 'Clockwise (−CW)';

    steps.push(
      makeStep(1, 'Identify Force, Distance & Angle', 'Given Data', 'Read force, lever arm distance, and angle between r and F.', `F = ${input.force} ${input.forceUnit}, d = ${input.distance} ${input.lengthUnit}, θ = ${angleDeg}°`),
      makeStep(2, 'Normalize to SI Units', 'SI Normalization', 'Convert force to N and lever arm to m.', `F = ${fmtEng(fSI)} N, d = ${fmtEng(dSI)} m`),
      makeStep(3, 'Select Moment Formula', 'Scalar Moment Definition', 'Moment magnitude equals F multiplied by perpendicular lever arm d⊥ = d·sin(θ).', 'M = F × d × sin(θ)', 'M = F \\cdot d \\sin\\theta'),
      makeStep(4, 'Substitute & Evaluate', 'Computation', `Direction: ${direction}`, `M = ${fmtEng(fSI)} × ${fmtEng(dSI)} × sin(${angleDeg}°) = ${primary.formatted}`, `M = ${fmtEng(primary.value)}\\;\\text{${primary.unitLabel}}`)
    );

    return {
      toolId: 'moment',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Scalar Moment (M = F · d · sin θ)',
      formulaTitle: 'Moment of a Force in 2D',
      formulaLatex: 'M = F \\cdot d \\cdot \\sin(\\theta)',
      formulaPlain: 'M = F × d × sin(θ)',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('d_perp', 'Perpendicular Arm (d⊥)', dPerp, input.lengthUnit || 'm', { dimensionKey: 'length' }),
        makeMetric('m_knm', 'In kN·m', mSI, 'kN*m', { dimensionKey: 'moment' }),
        makeMetric('m_lbfft', 'In lbf·ft', mSI, 'lbf*ft', { dimensionKey: 'moment' }),
        {
          id: 'sense',
          label: 'Rotation Sense',
          value: mSI >= 0 ? 1 : -1,
          unitId: '',
          unitLabel: '',
          formatted: direction,
        },
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  if (input.mode === 'solve_force') {
    const mSI = assertFinite(toSI(input.moment, input.momentUnit, 'Moment'), 'Moment');
    const dSI = assertNonZero(toSI(input.distance, input.lengthUnit, 'Lever Arm'), 'Lever Arm');
    const angleDeg = assertFinite(input.angleDeg, 'Angle');
    const sinTheta = assertNonZero(Math.sin((angleDeg * Math.PI) / 180), 'sin(θ)');
    const fSI = mSI / (dSI * sinTheta);
    const primary = makeMetric('force', 'Required Force (F)', fSI, input.forceUnit || 'N', {
      isPrimary: true,
      dimensionKey: 'force',
    });

    steps.push(
      makeStep(1, 'Select Formula', 'Rearrange M = F·d·sin(θ)', 'Solve for force required to produce target moment.', 'F = M / (d · sin θ)', 'F = \\frac{M}{d\\sin\\theta}'),
      makeStep(2, 'Convert to SI', 'SI Normalization', 'Convert moment to N·m and distance to m.', `M = ${fmtEng(mSI)} N·m, d = ${fmtEng(dSI)} m`),
      makeStep(3, 'Evaluate Force', 'Substitution', 'Divide moment by perpendicular arm d·sin(θ).', `F = ${primary.formatted}`)
    );

    return {
      toolId: 'moment',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Solve Force (F = M / (d·sin θ))',
      formulaTitle: 'Force from Moment & Lever Arm',
      formulaLatex: 'F = \\frac{M}{d \\sin\\theta}',
      formulaPlain: 'F = M / (d · sin θ)',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('f_n', 'Force (N)', fSI, 'N', { dimensionKey: 'force' }),
        makeMetric('f_kn', 'Force (kN)', fSI, 'kN', { dimensionKey: 'force' }),
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  if (input.mode === 'solve_arm') {
    const mSI = assertFinite(toSI(input.moment, input.momentUnit, 'Moment'), 'Moment');
    const fSI = assertNonZero(toSI(input.force, input.forceUnit, 'Force'), 'Force');
    const angleDeg = assertFinite(input.angleDeg, 'Angle');
    const sinTheta = assertNonZero(Math.sin((angleDeg * Math.PI) / 180), 'sin(θ)');
    const dSI = mSI / (fSI * sinTheta);
    const primary = makeMetric('arm', 'Lever Arm (d)', dSI, input.lengthUnit || 'm', {
      isPrimary: true,
      dimensionKey: 'length',
    });

    steps.push(
      makeStep(1, 'Select Formula', 'Rearrange M = F·d·sin(θ)', 'Solve for lever arm distance d.', 'd = M / (F · sin θ)', 'd = \\frac{M}{F\\sin\\theta}'),
      makeStep(2, 'Evaluate Lever Arm', 'Substitution', 'Convert to SI and evaluate.', `d = ${fmtEng(mSI)} / (${fmtEng(fSI)} · sin(${angleDeg}°)) = ${primary.formatted}`)
    );

    return {
      toolId: 'moment',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Solve Lever Arm (d = M / (F·sin θ))',
      formulaTitle: 'Lever Arm from Moment & Force',
      formulaLatex: 'd = \\frac{M}{F \\sin\\theta}',
      formulaPlain: 'd = M / (F · sin θ)',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('d_m', 'Distance (m)', dSI, 'm', { dimensionKey: 'length' }),
        makeMetric('d_mm', 'Distance (mm)', dSI, 'mm', { dimensionKey: 'length' }),
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  // 3D Moment about Point or direct 3D Cross Product r x F
  const isAboutPoint = input.mode === 'about_point_3d';
  const rxSI = isAboutPoint
    ? toSI(assertFinite(input.px, 'Px') - assertFinite(input.ox, 'Ox'), input.lengthUnit, 'rx')
    : toSI(assertFinite(input.rx, 'rx'), input.lengthUnit, 'rx');
  const rySI = isAboutPoint
    ? toSI(assertFinite(input.py, 'Py') - assertFinite(input.oy, 'Oy'), input.lengthUnit, 'ry')
    : toSI(assertFinite(input.ry, 'ry'), input.lengthUnit, 'ry');
  const rzSI = isAboutPoint
    ? toSI(assertFinite(input.pz, 'Pz') - assertFinite(input.oz, 'Oz'), input.lengthUnit, 'rz')
    : toSI(assertFinite(input.rz, 'rz'), input.lengthUnit, 'rz');

  const fxSI = toSI(assertFinite(input.fx, 'Fx'), input.forceUnit, 'Fx');
  const fySI = toSI(assertFinite(input.fy, 'Fy'), input.forceUnit, 'Fy');
  const fzSI = toSI(assertFinite(input.fz, 'Fz'), input.forceUnit, 'Fz');

  const mxSI = rySI * fzSI - rzSI * fySI;
  const mySI = rzSI * fxSI - rxSI * fzSI;
  const mzSI = rxSI * fySI - rySI * fxSI;
  const magSI = Math.hypot(mxSI, mySI, mzSI);

  const outUnit = input.outputMomentUnit || 'N*m';
  const primary = makeMetric('m_mag', 'Moment Magnitude |M|', magSI, outUnit, {
    isPrimary: true,
    dimensionKey: 'moment',
  });
  const mxM = makeMetric('mx', 'Mx (X-axis)', mxSI, outUnit, { dimensionKey: 'moment' });
  const myM = makeMetric('my', 'My (Y-axis)', mySI, outUnit, { dimensionKey: 'moment' });
  const mzM = makeMetric('mz', 'Mz (Z-axis)', mzSI, outUnit, { dimensionKey: 'moment' });

  const senseLabel = `Mx: ${mxSI >= 0 ? '+CCW' : '−CW'}, My: ${mySI >= 0 ? '+CCW' : '−CW'}, Mz: ${mzSI >= 0 ? '+CCW' : '−CW'}`;

  if (isAboutPoint) {
    steps.push(
      makeStep(
        1,
        'Construct Position Vector r = P − O',
        'Relative Position Vector',
        'Subtract reference point O coordinates from load application point P.',
        `r = (${fmtEng(rxSI)}, ${fmtEng(rySI)}, ${fmtEng(rzSI)}) m`,
        `\\vec{r} = ${fmtEng(rxSI)}\\hat{i} + ${fmtEng(rySI)}\\hat{j} + ${fmtEng(rzSI)}\\hat{k}\\;\\text{m}`
      )
    );
  } else {
    steps.push(
      makeStep(
        1,
        'Normalize Vectors r & F to SI',
        'SI Vector Setup',
        'Convert position vector to meters and force vector to Newtons.',
        `r = (${fmtEng(rxSI)}, ${fmtEng(rySI)}, ${fmtEng(rzSI)}) m ; F = (${fmtEng(fxSI)}, ${fmtEng(fySI)}, ${fmtEng(fzSI)}) N`
      )
    );
  }

  steps.push(
    makeStep(
      2,
      'Evaluate Cross Product M = r × F',
      '3D Vector Determinant',
      'Compute Mx = ry·Fz − rz·Fy, My = rz·Fx − rx·Fz, Mz = rx·Fy − ry·Fx.',
      `M = (${mxM.formatted}, ${myM.formatted}, ${mzM.formatted})`,
      `\\vec{M} = ${fmtEng(mxM.value)}\\hat{i} + ${fmtEng(myM.value)}\\hat{j} + ${fmtEng(mzM.value)}\\hat{k}\\;\\text{${primary.unitLabel}}`
    ),
    makeStep(
      3,
      'Compute Magnitude & Axis Sense',
      'Right-Hand Rule',
      `Axis rotation senses: ${senseLabel}.`,
      `|M| = ${primary.formatted}`,
      `|\\vec{M}| = ${fmtEng(primary.value)}\\;\\text{${primary.unitLabel}}`
    )
  );

  return {
    toolId: 'moment',
    discipline: 'mechanics',
    modeId: input.mode,
    modeLabel: isAboutPoint ? '3D Moment About Reference Point O' : '3D Torque Vector (M = r × F)',
    formulaTitle: '3D Vector Moment (Cross Product)',
    formulaLatex: '\\vec{M} = \\vec{r} \\times \\vec{F} = \\begin{vmatrix} \\hat{i} & \\hat{j} & \\hat{k} \\\\ r_x & r_y & r_z \\\\ F_x & F_y & F_z \\end{vmatrix}',
    formulaPlain: 'M = r × F',
    primaryMetric: primary,
    secondaryMetrics: [
      mxM,
      myM,
      mzM,
      {
        id: 'axis_sense',
        label: 'Direction (Right-Hand Rule)',
        value: mzSI,
        unitId: '',
        unitLabel: '',
        formatted: senseLabel,
      },
    ],
    steps,
    warnings,
    schematic: {
      kind: 'vector3d',
      caption: '3D Moment Vector (Mx, My, Mz)',
      data: { fx: mxM.value, fy: myM.value, fz: mzM.value, unit: primary.unitLabel },
    },
    timestamp: now,
  };
}
