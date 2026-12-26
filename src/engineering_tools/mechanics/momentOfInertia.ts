import { EngineeringCalculationResult, EngineeringStep } from '../shared/types';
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
import { CompositeElement2D, computeElement2DGeometry } from './centroid';

export type MomentOfInertiaMode =
  | 'standard_section'
  | 'parallel_axis'
  | 'composite_section'
  | 'mass_inertia';

export type MassBodyShape =
  | 'solid_cylinder'
  | 'hollow_cylinder'
  | 'solid_sphere'
  | 'rod_center'
  | 'rod_end'
  | 'rect_plate';

export interface MomentOfInertiaInput {
  mode: MomentOfInertiaMode;
  lengthUnit: string;
  massUnit: string;
  inertiaAreaUnit: string;
  // Standard Section
  sectionShape: 'rectangle' | 'circle' | 'hollow_circle' | 'triangle' | 'i_beam';
  b: number; // width or outer diameter
  h: number; // height or inner diameter
  tf: number; // flange thickness (I-beam)
  tw: number; // web thickness (I-beam)
  // Parallel Axis Theorem
  icValue: number;
  icUnit: string;
  areaOrMass: number;
  areaOrMassKind: 'area' | 'mass';
  areaUnit: string;
  offsetD: number;
  // Composite
  elements2D: CompositeElement2D[];
  // Mass Inertia
  massBody: MassBodyShape;
  massVal: number;
  dim1: number; // radius or length
  dim2: number; // inner radius or plate width
}

export function getDefaultAreaInertiaUnit(lUnit: string): string {
  if (lUnit === 'mm') return 'mm^4';
  if (lUnit === 'cm') return 'cm^4';
  if (lUnit === 'in') return 'in^4';
  return 'm^4';
}

export function getDefaultAreaUnit(lUnit: string): string {
  if (lUnit === 'mm') return 'mm^2';
  if (lUnit === 'cm') return 'cm^2';
  if (lUnit === 'in') return 'in^2';
  if (lUnit === 'ft') return 'ft^2';
  return 'm^2';
}

export function computeStandardSectionProps(
  shape: MomentOfInertiaInput['sectionShape'],
  bSI: number,
  hSI: number,
  tfSI = 0,
  twSI = 0
): {
  area: number;
  xBar: number;
  yBar: number;
  ix: number;
  iy: number;
  j: number;
  sx: number;
  sy: number;
  rx: number;
  ry: number;
  desc: string;
} {
  let area = 0, ix = 0, iy = 0, xBar = 0, yBar = 0, cMaxY = 0, cMaxX = 0, desc = '';
  if (shape === 'rectangle') {
    area = bSI * hSI;
    ix = (bSI * Math.pow(hSI, 3)) / 12;
    iy = (hSI * Math.pow(bSI, 3)) / 12;
    xBar = bSI / 2;
    yBar = hSI / 2;
    cMaxY = hSI / 2;
    cMaxX = bSI / 2;
    desc = 'Rectangle (width b, height h): Ix = bh³/12, Iy = hb³/12';
  } else if (shape === 'circle') {
    const r = bSI / 2;
    area = Math.PI * r * r;
    ix = (Math.PI * Math.pow(bSI, 4)) / 64;
    iy = ix;
    xBar = r;
    yBar = r;
    cMaxY = r;
    cMaxX = r;
    desc = 'Solid Circle (diameter D): Ix = Iy = πD⁴/64, J = πD⁴/32';
  } else if (shape === 'hollow_circle') {
    if (hSI >= bSI) {
      throw new EngineeringValidationError('Outer diameter Do must be strictly greater than inner diameter Di.');
    }
    const ro = bSI / 2;
    const ri = hSI / 2;
    area = Math.PI * (ro * ro - ri * ri);
    ix = (Math.PI / 64) * (Math.pow(bSI, 4) - Math.pow(hSI, 4));
    iy = ix;
    xBar = ro;
    yBar = ro;
    cMaxY = ro;
    cMaxX = ro;
    desc = 'Hollow Tube (Do, Di): Ix = π(Do⁴ − Di⁴)/64';
  } else if (shape === 'triangle') {
    area = 0.5 * bSI * hSI;
    ix = (bSI * Math.pow(hSI, 3)) / 36;
    iy = (hSI * Math.pow(bSI, 3)) / 36;
    xBar = bSI / 3;
    yBar = hSI / 3;
    cMaxY = (2 * hSI) / 3;
    cMaxX = (2 * bSI) / 3;
    desc = 'Right Triangle centroidal: Ix = bh³/36';
  } else {
    // Symmetric I-Beam (total width b, total height h, flange thickness tf, web thickness tw)
    if (2 * tfSI >= hSI || twSI >= bSI || tfSI <= 0 || twSI <= 0) {
      throw new EngineeringValidationError('I-beam requires 2·tf < h, tw < b, and positive tf, tw.');
    }
    const hw = hSI - 2 * tfSI;
    area = 2 * bSI * tfSI + hw * twSI;
    ix = (bSI * Math.pow(hSI, 3) - (bSI - twSI) * Math.pow(hw, 3)) / 12;
    iy = (2 * tfSI * Math.pow(bSI, 3) + hw * Math.pow(twSI, 3)) / 12;
    xBar = bSI / 2;
    yBar = hSI / 2;
    cMaxY = hSI / 2;
    cMaxX = bSI / 2;
    desc = 'Symmetric I-Section: Ix = [b·h³ − (b−tw)·(h−2tf)³]/12';
  }
  const j = ix + iy;
  const rx = Math.sqrt(ix / area);
  const ry = Math.sqrt(iy / area);
  const sx = ix / cMaxY;
  const sy = iy / cMaxX;
  return { area, xBar, yBar, ix, iy, j, sx, sy, rx, ry, desc };
}

export function calculateMomentOfInertia(input: MomentOfInertiaInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();
  const lUnit = input.lengthUnit || 'mm';
  const outIUnit = input.inertiaAreaUnit || getDefaultAreaInertiaUnit(lUnit);
  const outAUnit = getDefaultAreaUnit(lUnit);

  if (input.mode === 'standard_section') {
    const bSI = assertPositive(toSI(input.b, lUnit, 'Primary dimension'), 'Primary dimension');
    const hSI =
      input.sectionShape === 'circle'
        ? bSI
        : assertPositive(toSI(input.h, lUnit, 'Secondary dimension'), 'Secondary dimension');
    const tfSI = input.sectionShape === 'i_beam' ? assertPositive(toSI(input.tf, lUnit, 'Flange thickness tf'), 'Flange thickness tf') : 0;
    const twSI = input.sectionShape === 'i_beam' ? assertPositive(toSI(input.tw, lUnit, 'Web thickness tw'), 'Web thickness tw') : 0;

    const props = computeStandardSectionProps(input.sectionShape, bSI, hSI, tfSI, twSI);
    const ixM = makeMetric('ix', 'Second Moment Ix', props.ix, outIUnit, { isPrimary: true, dimensionKey: 'secondMoment' });
    const iyM = makeMetric('iy', 'Second Moment Iy', props.iy, outIUnit, { dimensionKey: 'secondMoment' });
    const jM = makeMetric('j', 'Polar Moment J = Ix + Iy', props.j, outIUnit, { dimensionKey: 'secondMoment' });
    const rxM = makeMetric('rx', 'Radius of Gyration rx', props.rx, lUnit, { dimensionKey: 'length' });
    const ryM = makeMetric('ry', 'Radius of Gyration ry', props.ry, lUnit, { dimensionKey: 'length' });
    const aM = makeMetric('area', 'Section Area A', props.area, outAUnit, { dimensionKey: 'area' });

    steps.push(
      makeStep(1, 'Normalize Cross-Section Dimensions', 'SI Input Conversion', props.desc, `Primary = ${fmtEng(bSI)} m, Secondary = ${fmtEng(hSI)} m`),
      makeStep(2, 'Compute Area & Centroidal Ix, Iy', 'Second Moment of Area', 'Apply exact geometric integral formula.', `Ix = ${ixM.formatted}, Iy = ${iyM.formatted}`, `I_x = ${fmtEng(ixM.value)}\\;\\text{${ixM.unitLabel}},\\; I_y = ${fmtEng(iyM.value)}\\;\\text{${iyM.unitLabel}}`),
      makeStep(3, 'Polar Moment & Radii of Gyration', 'J = Ix + Iy ; r = √(I/A)', 'Evaluate perpendicular-axis polar moment and gyration radii.', `J = ${jM.formatted}, rx = ${rxM.formatted}, ry = ${ryM.formatted}`)
    );

    return {
      toolId: 'moment_of_inertia',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Standard Cross-Section',
      formulaTitle: 'Second & Polar Moment of Area',
      formulaLatex: 'I_x = \\int y^2\\,dA, \\quad I_y = \\int x^2\\,dA, \\quad J = I_x + I_y',
      formulaPlain: 'Ix = ∫y² dA, Iy = ∫x² dA, J = Ix + Iy',
      primaryMetric: ixM,
      secondaryMetrics: [iyM, jM, aM, rxM, ryM],
      steps,
      warnings,
      schematic: {
        kind: 'section',
        caption: `${input.sectionShape.replace(/_/g, ' ').toUpperCase()} Cross-Section`,
        data: { shape: input.sectionShape, b: input.b, h: input.h, tf: input.tf, tw: input.tw, unit: lUnit },
      },
      timestamp: now,
    };
  }

  if (input.mode === 'parallel_axis') {
    const icSI = assertNonNegative(toSI(input.icValue, input.icUnit, 'Centroidal inertia Ic'), 'Centroidal inertia Ic');
    const dSI = toSI(assertFinite(input.offsetD, 'Axis offset d'), lUnit);
    const isMass = input.areaOrMassKind === 'mass';

    if (isMass) {
      const mSI = assertPositive(toSI(input.areaOrMass, input.massUnit || 'kg', 'Mass'), 'Mass');
      const iTotalSI = icSI + mSI * dSI * dSI;
      const primary = makeMetric('im_total', 'Shifted Mass Inertia I', iTotalSI, 'kg*m^2', {
        isPrimary: true,
        dimensionKey: 'massInertia',
      });
      steps.push(
        makeStep(1, 'Select Parallel Axis Theorem (Mass)', 'I = I_cm + m·d²', 'Add mass times squared perpendicular axis offset to centroidal mass inertia.', `Ic = ${fmtEng(icSI)} kg·m², m = ${fmtEng(mSI)} kg, d = ${fmtEng(dSI)} m`),
        makeStep(2, 'Evaluate Total Mass Moment of Inertia', 'Substitution', 'Add m·d² shift term.', `I = ${fmtEng(icSI)} + ${fmtEng(mSI)}·(${fmtEng(dSI)})² = ${primary.formatted}`, `I = ${fmtEng(primary.value)}\\;\\text{kg}\\cdot\\text{m}^2`)
      );
      return {
        toolId: 'moment_of_inertia',
        discipline: 'mechanics',
        modeId: input.mode,
        modeLabel: 'Parallel Axis Theorem (Mass)',
        formulaTitle: 'Parallel Axis Theorem for Mass',
        formulaLatex: 'I = I_{\\text{cm}} + m\\,d^2',
        formulaPlain: 'I = I_cm + m·d²',
        primaryMetric: primary,
        secondaryMetrics: [
          makeMetric('icm', 'Centroidal I_cm', icSI, 'kg*m^2', { dimensionKey: 'massInertia' }),
          makeMetric('shift_m', 'Transfer Term m·d²', mSI * dSI * dSI, 'kg*m^2', { dimensionKey: 'massInertia' }),
        ],
        steps,
        warnings,
        timestamp: now,
      };
    }

    const aSI = assertPositive(toSI(input.areaOrMass, input.areaUnit || outAUnit, 'Area A'), 'Area A');
    const shiftSI = aSI * dSI * dSI;
    const iTotalSI = icSI + shiftSI;
    const primary = makeMetric('i_total', 'Shifted Second Moment I', iTotalSI, outIUnit, {
      isPrimary: true,
      dimensionKey: 'secondMoment',
    });

    steps.push(
      makeStep(1, 'Select Parallel Axis Theorem (Area)', 'I = Ic + A·d²', 'Add area times squared distance between centroidal and target parallel axis.', `Ic = ${fmtEng(icSI)} m⁴, A = ${fmtEng(aSI)} m², d = ${fmtEng(dSI)} m`),
      makeStep(2, 'Compute Transfer Term & Total I', 'Substitution', `Transfer term A·d² = ${fmtEng(shiftSI)} m⁴.`, `I = ${primary.formatted}`, `I = ${fmtEng(primary.value)}\\;\\text{${primary.unitLabel}}`)
    );

    return {
      toolId: 'moment_of_inertia',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Parallel Axis Theorem (Area)',
      formulaTitle: 'Steiner / Parallel Axis Theorem',
      formulaLatex: 'I = I_c + A\\,d^2',
      formulaPlain: 'I = Ic + A·d²',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('ic', 'Centroidal Ic', icSI, outIUnit, { dimensionKey: 'secondMoment' }),
        makeMetric('shift_a', 'Transfer Term A·d²', shiftSI, outIUnit, { dimensionKey: 'secondMoment' }),
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  if (input.mode === 'composite_section') {
    if (!input.elements2D.length) {
      throw new EngineeringValidationError('Add at least one shape component for composite moment of inertia.');
    }
    const geoms = input.elements2D.map((el) => computeElement2DGeometry(el, lUnit));
    const sumA = geoms.reduce((acc, g) => acc + g.areaSI, 0);
    if (Math.abs(sumA) < 1e-14) {
      throw new EngineeringValidationError('Net area ΣA is zero; cannot evaluate composite moment of inertia.');
    }
    const xBar = geoms.reduce((acc, g) => acc + g.areaSI * g.cxSI, 0) / sumA;
    const yBar = geoms.reduce((acc, g) => acc + g.areaSI * g.cySI, 0) / sumA;

    let ixTot = 0;
    let iyTot = 0;
    geoms.forEach((g, idx) => {
      const dx = g.cxSI - xBar;
      const dy = g.cySI - yBar;
      const ixPart = g.ixcSI + g.areaSI * dy * dy;
      const iyPart = g.iycSI + g.areaSI * dx * dx;
      ixTot += ixPart;
      iyTot += iyPart;
      steps.push(
        makeStep(
          idx + 1,
          `Part #${idx + 1} Parallel-Axis Transfer`,
          'Iᵢ = Ic,ᵢ + Aᵢ·dᵢ²',
          `Offsets relative to composite centroid: Δx=${fmtEng(dx)} m, Δy=${fmtEng(dy)} m.`,
          `Ix,${idx + 1} = ${fmtEng(ixPart)} m⁴, Iy,${idx + 1} = ${fmtEng(iyPart)} m⁴`
        )
      );
    });

    if (ixTot <= 0 || iyTot <= 0) {
      warnings.push('Net moment of inertia is non-positive because cutout area exceeds solid bounding material.');
    }
    const jTot = ixTot + iyTot;
    const rxSI = ixTot > 0 && sumA > 0 ? Math.sqrt(ixTot / sumA) : 0;
    const rySI = iyTot > 0 && sumA > 0 ? Math.sqrt(iyTot / sumA) : 0;

    const ixM = makeMetric('ix_comp', 'Composite Ix (Centroidal)', ixTot, outIUnit, { isPrimary: true, dimensionKey: 'secondMoment' });
    const iyM = makeMetric('iy_comp', 'Composite Iy (Centroidal)', iyTot, outIUnit, { dimensionKey: 'secondMoment' });
    const jM = makeMetric('j_comp', 'Composite Polar J', jTot, outIUnit, { dimensionKey: 'secondMoment' });
    const xbM = makeMetric('xb', 'Centroid x̄', xBar, lUnit, { dimensionKey: 'length' });
    const ybM = makeMetric('yb', 'Centroid ȳ', yBar, lUnit, { dimensionKey: 'length' });
    const aM = makeMetric('a_net', 'Net Area ΣA', sumA, outAUnit, { dimensionKey: 'area' });

    steps.push(
      makeStep(steps.length + 1, 'Sum Composite Section Moments', 'Σ(Ic + A·d²)', `Composite centroid (x̄, ȳ) = (${xbM.formatted}, ${ybM.formatted}).`, `Ix = ${ixM.formatted}, Iy = ${iyM.formatted}, J = ${jM.formatted}`)
    );

    return {
      toolId: 'moment_of_inertia',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Composite Cross-Section Inertia',
      formulaTitle: 'Composite Section Moment of Inertia',
      formulaLatex: '\\bar{I}_x = \\sum (I_{xc,i} + A_i (y_i - \\bar{y})^2)',
      formulaPlain: 'Ix = Σ(Ixc,i + Aᵢ·(yᵢ − ȳ)²)',
      primaryMetric: ixM,
      secondaryMetrics: [
        iyM,
        jM,
        aM,
        xbM,
        ybM,
        makeMetric('rx_c', 'Radius of Gyration rx', rxSI, lUnit, { dimensionKey: 'length' }),
        makeMetric('ry_c', 'Radius of Gyration ry', rySI, lUnit, { dimensionKey: 'length' }),
      ],
      steps,
      warnings,
      schematic: {
        kind: 'centroid',
        caption: `Composite Section · Centroid (${xbM.formatted}, ${ybM.formatted})`,
        data: { elements: input.elements2D, xBar: xbM.value, yBar: ybM.value, unit: lUnit },
      },
      timestamp: now,
    };
  }

  // Mass Moment of Inertia
  const mSI = assertPositive(toSI(input.massVal, input.massUnit || 'kg', 'Mass'), 'Mass');
  const d1 = assertPositive(toSI(input.dim1, lUnit, 'Primary dimension'), 'Primary dimension');
  const d2 =
    input.massBody === 'hollow_cylinder' || input.massBody === 'rect_plate'
      ? assertPositive(toSI(input.dim2, lUnit, 'Secondary dimension'), 'Secondary dimension')
      : 0;

  let iMassSI = 0;
  let formulaLatex = '';
  let formulaPlain = '';
  let ruleDesc = '';

  switch (input.massBody) {
    case 'solid_cylinder':
      iMassSI = 0.5 * mSI * d1 * d1;
      formulaLatex = 'I = \\frac{1}{2} m r^2';
      formulaPlain = 'I = ½ m r²';
      ruleDesc = 'Solid uniform cylinder or disk about central symmetry axis.';
      break;
    case 'hollow_cylinder':
      if (d2 >= d1) throw new EngineeringValidationError('Outer radius R must exceed inner radius r.');
      iMassSI = 0.5 * mSI * (d1 * d1 + d2 * d2);
      formulaLatex = 'I = \\frac{1}{2} m (R^2 + r^2)';
      formulaPlain = 'I = ½ m (R² + r²)';
      ruleDesc = 'Thick-walled hollow cylinder about central axis.';
      break;
    case 'solid_sphere':
      iMassSI = 0.4 * mSI * d1 * d1;
      formulaLatex = 'I = \\frac{2}{5} m r^2';
      formulaPlain = 'I = (2/5) m r²';
      ruleDesc = 'Uniform solid sphere about any diametral axis.';
      break;
    case 'rod_center':
      iMassSI = (1 / 12) * mSI * d1 * d1;
      formulaLatex = 'I = \\frac{1}{12} m L^2';
      formulaPlain = 'I = (1/12) m L²';
      ruleDesc = 'Slender uniform rod perpendicular through center of mass.';
      break;
    case 'rod_end':
      iMassSI = (1 / 3) * mSI * d1 * d1;
      formulaLatex = 'I = \\frac{1}{3} m L^2';
      formulaPlain = 'I = (1/3) m L²';
      ruleDesc = 'Slender uniform rod perpendicular through one endpoint.';
      break;
    case 'rect_plate':
      iMassSI = (1 / 12) * mSI * (d1 * d1 + d2 * d2);
      formulaLatex = 'I = \\frac{1}{12} m (a^2 + b^2)';
      formulaPlain = 'I = (1/12) m (a² + b²)';
      ruleDesc = 'Uniform rectangular plate about normal centroidal axis.';
      break;
  }

  const primary = makeMetric('imass', 'Mass Moment of Inertia I', iMassSI, 'kg*m^2', {
    isPrimary: true,
    dimensionKey: 'massInertia',
  });
  const kGyr = Math.sqrt(iMassSI / mSI);

  steps.push(
    makeStep(1, 'Normalize Mass & Geometry to SI', 'Rigid Body Mass Inertia', ruleDesc, `m = ${fmtEng(mSI)} kg, dim₁ = ${fmtEng(d1)} m`),
    makeStep(2, 'Evaluate Mass Moment of Inertia', formulaPlain, 'Substitute SI mass and dimensions into standard rigid-body formula.', `I = ${primary.formatted}`, `${formulaLatex} = ${fmtEng(primary.value)}\\;\\text{kg}\\cdot\\text{m}^2`)
  );

  return {
    toolId: 'moment_of_inertia',
    discipline: 'mechanics',
    modeId: input.mode,
    modeLabel: 'Mass Moment of Inertia',
    formulaTitle: 'Rigid Body Rotational Inertia',
    formulaLatex,
    formulaPlain,
    primaryMetric: primary,
    secondaryMetrics: [
      makeMetric('k_gyr', 'Radius of Gyration k = √(I/m)', kGyr, lUnit, { dimensionKey: 'length' }),
      makeMetric('mass_si', 'Mass (SI)', mSI, 'kg', { dimensionKey: 'mass' }),
    ],
    steps,
    warnings,
    timestamp: now,
  };
}
