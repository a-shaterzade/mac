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

export type CentroidMode = 'simple_shape' | 'composite_2d' | 'center_of_mass_3d';

export type SimpleCentroidShape =
  | 'rectangle'
  | 'right_triangle'
  | 'circle'
  | 'semicircle'
  | 'quarter_circle'
  | 'annulus';

export interface CompositeElement2D {
  kind: 'rectangle' | 'triangle' | 'circle' | 'semicircle';
  sign: 1 | -1; // +1 solid, -1 hole/cutout
  width: number; // b or diameter/radius
  height: number; // h (ignored for circle/semicircle where width = radius)
  cx: number; // centroid x in reference frame
  cy: number; // centroid y in reference frame
}

export interface PointMass3D {
  mass: number;
  x: number;
  y: number;
  z: number;
}

export interface CentroidInput {
  mode: CentroidMode;
  lengthUnit: string;
  massUnit: string;
  simpleShape: SimpleCentroidShape;
  dimA: number; // width or outer radius
  dimB: number; // height or inner radius
  elements2D: CompositeElement2D[];
  masses3D: PointMass3D[];
}

export function computeElement2DGeometry(el: CompositeElement2D, lUnit: string): {
  areaSI: number;
  cxSI: number;
  cySI: number;
  ixcSI: number;
  iycSI: number;
} {
  const b = assertPositive(toSI(el.width, lUnit, 'Dimension / Radius'), 'Dimension / Radius');
  const h = el.kind === 'circle' || el.kind === 'semicircle' ? b : assertPositive(toSI(el.height, lUnit, 'Height'), 'Height');
  const cxSI = toSI(assertFinite(el.cx, 'Centroid x'), lUnit);
  const cySI = toSI(assertFinite(el.cy, 'Centroid y'), lUnit);

  let area = 0;
  let ixc = 0;
  let iyc = 0;

  if (el.kind === 'rectangle') {
    area = b * h;
    ixc = (b * Math.pow(h, 3)) / 12;
    iyc = (h * Math.pow(b, 3)) / 12;
  } else if (el.kind === 'triangle') {
    area = 0.5 * b * h;
    ixc = (b * Math.pow(h, 3)) / 36;
    iyc = (h * Math.pow(b, 3)) / 36;
  } else if (el.kind === 'circle') {
    area = Math.PI * b * b;
    ixc = (Math.PI * Math.pow(b, 4)) / 4;
    iyc = ixc;
  } else {
    // semicircle (radius b, flat base along bottom)
    area = 0.5 * Math.PI * b * b;
    ixc = (Math.PI / 8 - 8 / (9 * Math.PI)) * Math.pow(b, 4);
    iyc = (Math.PI / 8) * Math.pow(b, 4);
  }

  return {
    areaSI: el.sign * area,
    cxSI,
    cySI,
    ixcSI: el.sign * ixc,
    iycSI: el.sign * iyc,
  };
}

export function calculateCentroid(input: CentroidInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();
  const lUnit = input.lengthUnit || 'm';
  const mUnit = input.massUnit || 'kg';

  if (input.mode === 'simple_shape') {
    const aSI = assertPositive(toSI(input.dimA, lUnit, 'Primary dimension'), 'Primary dimension');
    const bSI =
      input.simpleShape === 'circle' || input.simpleShape === 'semicircle' || input.simpleShape === 'quarter_circle'
        ? aSI
        : assertPositive(toSI(input.dimB, lUnit, 'Secondary dimension'), 'Secondary dimension');

    let areaSI = 0;
    let xBarSI = 0;
    let yBarSI = 0;
    let desc = '';

    switch (input.simpleShape) {
      case 'rectangle':
        areaSI = aSI * bSI;
        xBarSI = aSI / 2;
        yBarSI = bSI / 2;
        desc = 'Origin at bottom-left corner: x̄ = b/2, ȳ = h/2.';
        break;
      case 'right_triangle':
        areaSI = 0.5 * aSI * bSI;
        xBarSI = aSI / 3;
        yBarSI = bSI / 3;
        desc = 'Origin at right-angle corner: x̄ = b/3, ȳ = h/3.';
        break;
      case 'circle':
        areaSI = Math.PI * aSI * aSI;
        xBarSI = 0;
        yBarSI = 0;
        desc = 'Origin at geometric center: (x̄, ȳ) = (0, 0).';
        break;
      case 'semicircle':
        areaSI = 0.5 * Math.PI * aSI * aSI;
        xBarSI = 0;
        yBarSI = (4 * aSI) / (3 * Math.PI);
        desc = 'Origin at center of flat diameter base: x̄ = 0, ȳ = 4r/(3π).';
        break;
      case 'quarter_circle':
        areaSI = 0.25 * Math.PI * aSI * aSI;
        xBarSI = (4 * aSI) / (3 * Math.PI);
        yBarSI = (4 * aSI) / (3 * Math.PI);
        desc = 'Origin at corner vertex: x̄ = ȳ = 4r/(3π).';
        break;
      case 'annulus': {
        if (bSI >= aSI) {
          throw new EngineeringValidationError('Outer radius R must be strictly greater than inner radius r.');
        }
        areaSI = Math.PI * (aSI * aSI - bSI * bSI);
        xBarSI = 0;
        yBarSI = 0;
        desc = 'Concentric annulus centered at origin: (x̄, ȳ) = (0, 0), A = π(R² − r²).';
        break;
      }
    }

    const areaUnit = lUnit === 'mm' ? 'mm^2' : lUnit === 'cm' ? 'cm^2' : lUnit === 'in' ? 'in^2' : lUnit === 'ft' ? 'ft^2' : 'm^2';
    const xbM = makeMetric('xbar', 'Centroid x̄', xBarSI, lUnit, { dimensionKey: 'length' });
    const ybM = makeMetric('ybar', 'Centroid ȳ', yBarSI, lUnit, { isPrimary: true, dimensionKey: 'length' });
    const aM = makeMetric('area', 'Area (A)', areaSI, areaUnit, { dimensionKey: 'area' });

    steps.push(
      makeStep(1, 'Identify Geometric Shape & Reference Axes', input.simpleShape.replace(/_/g, ' '), desc, `Primary=${input.dimA} ${lUnit}`),
      makeStep(2, 'Compute Area & Centroid Coordinates', 'Standard Geometric Formulas', 'Evaluate closed-form centroid formulas from reference origin.', `A = ${aM.formatted}, x̄ = ${xbM.formatted}, ȳ = ${ybM.formatted}`, `(\\bar{x}, \\bar{y}) = (${fmtEng(xbM.value)},\\; ${fmtEng(ybM.value)})\\;\\text{${lUnit}}`)
    );

    return {
      toolId: 'centroid',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Simple Shape Centroid',
      formulaTitle: 'Geometric Centroid & Area',
      formulaLatex: '\\bar{x} = \\frac{1}{A}\\int x\\,dA, \\quad \\bar{y} = \\frac{1}{A}\\int y\\,dA',
      formulaPlain: 'x̄ = (∫ x dA)/A, ȳ = (∫ y dA)/A',
      primaryMetric: ybM,
      secondaryMetrics: [xbM, aM],
      steps,
      warnings,
      timestamp: now,
    };
  }

  if (input.mode === 'composite_2d') {
    if (!input.elements2D.length) {
      throw new EngineeringValidationError('Add at least one geometric component to compute composite centroid.');
    }
    let sumA = 0;
    let sumAx = 0;
    let sumAy = 0;
    const drawEls: Array<{ kind: string; sign: number; width: number; height: number; cx: number; cy: number }> = [];

    input.elements2D.forEach((el, i) => {
      const g = computeElement2DGeometry(el, lUnit);
      sumA += g.areaSI;
      sumAx += g.areaSI * g.cxSI;
      sumAy += g.areaSI * g.cySI;
      drawEls.push({ kind: el.kind, sign: el.sign, width: el.width, height: el.height, cx: el.cx, cy: el.cy });
      steps.push(
        makeStep(
          i + 1,
          `Component #${i + 1} (${el.sign > 0 ? 'Solid' : 'Hole'} ${el.kind})`,
          'Area Moment Contribution',
          `Sub-area ${el.sign > 0 ? 'added' : 'subtracted'} with centroid (${el.cx}, ${el.cy}) ${lUnit}.`,
          `A${i + 1} = ${fmtEng(g.areaSI)} m², A·x = ${fmtEng(g.areaSI * g.cxSI)} m³, A·y = ${fmtEng(g.areaSI * g.cySI)} m³`
        )
      );
    });

    if (Math.abs(sumA) < 1e-14) {
      throw new EngineeringValidationError('Total net area ΣA is zero; composite centroid is undefined.');
    }

    const xBarSI = sumAx / sumA;
    const yBarSI = sumAy / sumA;
    const areaUnit = lUnit === 'mm' ? 'mm^2' : lUnit === 'cm' ? 'cm^2' : lUnit === 'in' ? 'in^2' : lUnit === 'ft' ? 'ft^2' : 'm^2';
    const xbM = makeMetric('xbar', 'Composite x̄', xBarSI, lUnit, { isPrimary: true, dimensionKey: 'length' });
    const ybM = makeMetric('ybar', 'Composite ȳ', yBarSI, lUnit, { dimensionKey: 'length' });
    const aM = makeMetric('net_area', 'Net Area ΣA', sumA, areaUnit, { dimensionKey: 'area' });

    steps.push(
      makeStep(
        steps.length + 1,
        'Compute Composite Centroid (x̄, ȳ)',
        'First Moment of Area',
        'Divide Σ(Aᵢxᵢ) and Σ(Aᵢyᵢ) by total net area ΣAᵢ.',
        `x̄ = ${xbM.formatted}, ȳ = ${ybM.formatted}`,
        `\\bar{x} = ${fmtEng(xbM.value)}\\;\\text{${lUnit}},\\quad \\bar{y} = ${fmtEng(ybM.value)}\\;\\text{${lUnit}}`
      )
    );

    return {
      toolId: 'centroid',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: 'Composite 2D Area Centroid',
      formulaTitle: 'Composite Centroid Formula',
      formulaLatex: '\\bar{x} = \\frac{\\sum A_i x_i}{\\sum A_i}, \\quad \\bar{y} = \\frac{\\sum A_i y_i}{\\sum A_i}',
      formulaPlain: 'x̄ = Σ(Aᵢxᵢ) / ΣAᵢ , ȳ = Σ(Aᵢyᵢ) / ΣAᵢ',
      primaryMetric: xbM,
      secondaryMetrics: [ybM, aM],
      steps,
      warnings,
      schematic: {
        kind: 'centroid',
        caption: `Composite Centroid at (${xbM.formatted}, ${ybM.formatted})`,
        data: { elements: drawEls, xBar: xbM.value, yBar: ybM.value, unit: lUnit },
      },
      timestamp: now,
    };
  }

  // 3D Center of Mass
  if (!input.masses3D.length) {
    throw new EngineeringValidationError('Add at least one mass element.');
  }
  let sumM = 0;
  let sumMx = 0;
  let sumMy = 0;
  let sumMz = 0;

  input.masses3D.forEach((pt, idx) => {
    const m = assertPositive(toSI(pt.mass, mUnit, `Mass #${idx + 1}`), `Mass #${idx + 1}`);
    const x = toSI(assertFinite(pt.x, `x #${idx + 1}`), lUnit);
    const y = toSI(assertFinite(pt.y, `y #${idx + 1}`), lUnit);
    const z = toSI(assertFinite(pt.z, `z #${idx + 1}`), lUnit);
    sumM += m;
    sumMx += m * x;
    sumMy += m * y;
    sumMz += m * z;
  });

  const cx = sumMx / sumM;
  const cy = sumMy / sumM;
  const cz = sumMz / sumM;

  const xm = makeMetric('com_x', 'x̄ (COM X)', cx, lUnit, { isPrimary: true, dimensionKey: 'length' });
  const ym = makeMetric('com_y', 'ȳ (COM Y)', cy, lUnit, { dimensionKey: 'length' });
  const zm = makeMetric('com_z', 'z̄ (COM Z)', cz, lUnit, { dimensionKey: 'length' });
  const mm = makeMetric('total_mass', 'Total Mass M', sumM, mUnit, { dimensionKey: 'mass' });

  steps.push(
    makeStep(1, 'Sum Element Masses', 'M = Σmᵢ', 'Convert all masses to kg and sum.', `M = ${mm.formatted}`),
    makeStep(2, 'Compute Center of Mass Coordinates', 'r̄ = (Σmᵢ rᵢ) / M', 'Evaluate first mass moments along X, Y, Z.', `(x̄, ȳ, z̄) = (${fmtEng(xm.value)}, ${fmtEng(ym.value)}, ${fmtEng(zm.value)}) ${lUnit}`, `\\bar{r} = (${fmtEng(xm.value)}, ${fmtEng(ym.value)}, ${fmtEng(zm.value)})\\;\\text{${lUnit}}`)
  );

  return {
    toolId: 'centroid',
    discipline: 'mechanics',
    modeId: input.mode,
    modeLabel: '3D Center of Mass',
    formulaTitle: 'Discrete / Composite Center of Mass',
    formulaLatex: '\\bar{x} = \\frac{\\sum m_i x_i}{\\sum m_i}, \\quad \\bar{y} = \\frac{\\sum m_i y_i}{\\sum m_i}, \\quad \\bar{z} = \\frac{\\sum m_i z_i}{\\sum m_i}',
    formulaPlain: 'x̄ = Σ(mᵢxᵢ)/Σmᵢ, ȳ = Σ(mᵢyᵢ)/Σmᵢ, z̄ = Σ(mᵢzᵢ)/Σmᵢ',
    primaryMetric: xm,
    secondaryMetrics: [ym, zm, mm],
    steps,
    warnings,
    timestamp: now,
  };
}
