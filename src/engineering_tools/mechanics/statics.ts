import { EngineeringCalculationResult, EngineeringStep } from '../shared/types';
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

export type StaticsMode = 'equilibrium_2d' | 'equilibrium_3d' | 'support_reactions';

export interface Force2DItem {
  fx: number;
  fy: number;
  x: number;
  y: number;
}

export interface Force3DItem {
  fx: number;
  fy: number;
  fz: number;
  x: number;
  y: number;
  z: number;
}

export interface BeamSupportLoadItem {
  kind: 'point' | 'udl' | 'moment';
  magnitude: number; // point: N (downward positive or signed), udl: N/m, moment: N*m (CCW+)
  posA: number;
  posB?: number; // used for UDL end
}

export interface StaticsInput {
  mode: StaticsMode;
  forceUnit: string;
  lengthUnit: string;
  momentUnit: string;
  lineLoadUnit: string;
  // 2D Equilibrium
  forces2D: Force2DItem[];
  freeMoments2D: number[];
  // 3D Equilibrium
  forces3D: Force3DItem[];
  freeMoments3D: Array<{ mx: number; my: number; mz: number }>;
  // 2D Support Reactions
  spanLength: number;
  supportAPos: number;
  supportBPos: number;
  loads: BeamSupportLoadItem[];
}

export function calculateStatics(input: StaticsInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();
  const fUnit = input.forceUnit || 'N';
  const lUnit = input.lengthUnit || 'm';
  const mUnit = input.momentUnit || 'N*m';

  if (input.mode === 'equilibrium_2d') {
    if (!input.forces2D.length && !input.freeMoments2D.length) {
      throw new EngineeringValidationError('Add at least one force or moment to analyze 2D static equilibrium.');
    }
    let sumFx = 0;
    let sumFy = 0;
    let sumM = 0;

    input.forces2D.forEach((item, idx) => {
      const fx = toSI(assertFinite(item.fx, `Fx #${idx + 1}`), fUnit);
      const fy = toSI(assertFinite(item.fy, `Fy #${idx + 1}`), fUnit);
      const x = toSI(assertFinite(item.x, `x #${idx + 1}`), lUnit);
      const y = toSI(assertFinite(item.y, `y #${idx + 1}`), lUnit);
      sumFx += fx;
      sumFy += fy;
      sumM += x * fy - y * fx;
    });

    input.freeMoments2D.forEach((m, idx) => {
      sumM += toSI(assertFinite(m, `Couple M #${idx + 1}`), mUnit);
    });

    const magR = Math.hypot(sumFx, sumFy);
    const tolF = Math.max(1e-6, 1e-6 * magR);
    const tolM = 1e-6;
    const isEquilibrium = Math.abs(sumFx) <= tolF && Math.abs(sumFy) <= tolF && Math.abs(sumM) <= tolM;

    const primary = makeMetric('resultant_r', 'Resultant Force |R|', magR, fUnit, {
      isPrimary: true,
      dimensionKey: 'force',
    });

    steps.push(
      makeStep(1, 'Sum Forces in X & Y', 'ΣFx, ΣFy', 'Add all horizontal and vertical force components in SI Newtons.', `ΣFx = ${fmtEng(sumFx)} N, ΣFy = ${fmtEng(sumFy)} N`, `\\Sigma F_x = ${fmtEng(sumFx)}\\;\\text{N},\\;\\Sigma F_y = ${fmtEng(sumFy)}\\;\\text{N}`),
      makeStep(2, 'Sum Moments About Origin', 'ΣM_O = Σ(x·Fy − y·Fx) + ΣM_c', 'Compute total moment produced by forces and free couples.', `ΣM_O = ${fmtEng(sumM)} N·m`, `\\Sigma M_O = ${fmtEng(sumM)}\\;\\text{N}\\cdot\\text{m}`),
      makeStep(3, 'Static Equilibrium Check', 'ΣFx = 0, ΣFy = 0, ΣM = 0', isEquilibrium ? 'All three 2D equilibrium equations vanish: system is in static equilibrium.' : `Non-zero resultant; equilibrant required is (-${fmtEng(sumFx)} N, -${fmtEng(sumFy)} N) and moment ${fmtEng(-sumM)} N·m.`, isEquilibrium ? 'EQUILIBRIUM SATISFIED' : `|R| = ${primary.formatted}, ΣM = ${fmtEng(sumM)} N·m`)
    );

    return {
      toolId: 'statics',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: '2D Force & Moment Equilibrium',
      formulaTitle: '2D Static Equilibrium Equations',
      formulaLatex: '\\sum F_x = 0, \\quad \\sum F_y = 0, \\quad \\sum M_O = 0',
      formulaPlain: 'ΣFx = 0, ΣFy = 0, ΣM = 0',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('sum_fx', 'ΣFx', sumFx, fUnit, { dimensionKey: 'force' }),
        makeMetric('sum_fy', 'ΣFy', sumFy, fUnit, { dimensionKey: 'force' }),
        makeMetric('sum_mo', 'ΣM_O', sumM, mUnit, { dimensionKey: 'moment' }),
        {
          id: 'eq_status',
          label: 'Equilibrium Status',
          value: isEquilibrium ? 1 : 0,
          unitId: '',
          unitLabel: '',
          formatted: isEquilibrium ? 'In Equilibrium (ΣF=0, ΣM=0)' : 'Not in Equilibrium',
        },
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  if (input.mode === 'equilibrium_3d') {
    if (!input.forces3D.length && !input.freeMoments3D.length) {
      throw new EngineeringValidationError('Add at least one 3D force or moment vector.');
    }
    let sfx = 0, sfy = 0, sfz = 0;
    let smx = 0, smy = 0, smz = 0;

    input.forces3D.forEach((f, idx) => {
      const fx = toSI(assertFinite(f.fx, `Fx #${idx + 1}`), fUnit);
      const fy = toSI(assertFinite(f.fy, `Fy #${idx + 1}`), fUnit);
      const fz = toSI(assertFinite(f.fz, `Fz #${idx + 1}`), fUnit);
      const x = toSI(assertFinite(f.x, `x #${idx + 1}`), lUnit);
      const y = toSI(assertFinite(f.y, `y #${idx + 1}`), lUnit);
      const z = toSI(assertFinite(f.z, `z #${idx + 1}`), lUnit);
      sfx += fx; sfy += fy; sfz += fz;
      smx += y * fz - z * fy;
      smy += z * fx - x * fz;
      smz += x * fy - y * fx;
    });

    input.freeMoments3D.forEach((m, idx) => {
      smx += toSI(assertFinite(m.mx, `Mx #${idx + 1}`), mUnit);
      smy += toSI(assertFinite(m.my, `My #${idx + 1}`), mUnit);
      smz += toSI(assertFinite(m.mz, `Mz #${idx + 1}`), mUnit);
    });

    const magR = Math.hypot(sfx, sfy, sfz);
    const magM = Math.hypot(smx, smy, smz);
    const isEq = magR < 1e-6 && magM < 1e-6;
    const primary = makeMetric('r3d', 'Resultant |R|', magR, fUnit, { isPrimary: true, dimensionKey: 'force' });

    steps.push(
      makeStep(1, 'Sum 3D Force Vectors', 'ΣFx, ΣFy, ΣFz', 'Sum force components across X, Y, Z axes.', `ΣF = (${fmtEng(sfx)}, ${fmtEng(sfy)}, ${fmtEng(sfz)}) N`, `\\Sigma\\vec{F} = (${fmtEng(sfx)}, ${fmtEng(sfy)}, ${fmtEng(sfz)})\\;\\text{N}`),
      makeStep(2, 'Sum 3D Moment Vectors', 'ΣM = Σ(r × F) + ΣM_c', 'Sum cross-product moments and free couples about origin.', `ΣM = (${fmtEng(smx)}, ${fmtEng(smy)}, ${fmtEng(smz)}) N·m`, `\\Sigma\\vec{M} = (${fmtEng(smx)}, ${fmtEng(smy)}, ${fmtEng(smz)})\\;\\text{N}\\cdot\\text{m}`),
      makeStep(3, '3D Equilibrium Verification', '6-DOF Check', isEq ? 'All 6 equilibrium conditions satisfied.' : 'Non-zero resultant force or couple moment detected.', isEq ? '3D EQUILIBRIUM SATISFIED' : `|R|=${primary.formatted}, |M|=${fmtEng(magM)} N·m`)
    );

    return {
      toolId: 'statics',
      discipline: 'mechanics',
      modeId: input.mode,
      modeLabel: '3D Static Equilibrium (6-DOF)',
      formulaTitle: '3D Force & Moment Equilibrium',
      formulaLatex: '\\sum\\vec{F} = \\vec{0}, \\quad \\sum\\vec{M}_O = \\vec{0}',
      formulaPlain: 'ΣFx=0, ΣFy=0, ΣFz=0, ΣMx=0, ΣMy=0, ΣMz=0',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('sum_fx3', 'ΣFx', sfx, fUnit, { dimensionKey: 'force' }),
        makeMetric('sum_fy3', 'ΣFy', sfy, fUnit, { dimensionKey: 'force' }),
        makeMetric('sum_fz3', 'ΣFz', sfz, fUnit, { dimensionKey: 'force' }),
        makeMetric('sum_m_mag', '|ΣM_O|', magM, mUnit, { dimensionKey: 'moment' }),
        {
          id: 'eq3d_status',
          label: 'Equilibrium Status',
          value: isEq ? 1 : 0,
          unitId: '',
          unitLabel: '',
          formatted: isEq ? 'In 3D Equilibrium' : 'Not in Equilibrium',
        },
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  // 2D Support Reactions on Pin-Roller Beam
  const L = assertPositive(toSI(input.spanLength, lUnit, 'Span length L'), 'Span length L');
  const xA = toSI(assertFinite(input.supportAPos, 'Support A position'), lUnit);
  const xB = toSI(assertFinite(input.supportBPos, 'Support B position'), lUnit);
  if (xA < 0 || xA > L || xB < 0 || xB > L) {
    throw new EngineeringValidationError('Support positions xA and xB must lie within [0, L].');
  }
  const supportDist = assertNonZero(xB - xA, 'Distance between supports (xB - xA)');

  let totalDownForce = 0;
  let totalMomentAboutA_CW = 0; // downward load at x > xA creates CW moment about A; balanced by CCW R_B*(xB-xA)

  input.loads.forEach((ld, idx) => {
    if (ld.kind === 'point') {
      const P = toSI(assertFinite(ld.magnitude, `Point load #${idx + 1}`), fUnit); // downward positive
      const pos = toSI(assertFinite(ld.posA, `Load position #${idx + 1}`), lUnit);
      if (pos < 0 || pos > L) {
        throw new EngineeringValidationError(`Point load #${idx + 1} position must be within [0, L].`);
      }
      totalDownForce += P;
      totalMomentAboutA_CW += P * (pos - xA);
    } else if (ld.kind === 'udl') {
      const w = toSI(assertFinite(ld.magnitude, `UDL #${idx + 1}`), input.lineLoadUnit || 'N/m');
      const a = toSI(assertFinite(ld.posA, `UDL start #${idx + 1}`), lUnit);
      const b = toSI(assertFinite(ld.posB ?? input.spanLength, `UDL end #${idx + 1}`), lUnit);
      if (a < 0 || b > L || b <= a) {
        throw new EngineeringValidationError(`UDL #${idx + 1} interval [x1, x2] must satisfy 0 ≤ x1 < x2 ≤ L.`);
      }
      const F_eq = w * (b - a);
      const x_c = (a + b) / 2;
      totalDownForce += F_eq;
      totalMomentAboutA_CW += F_eq * (x_c - xA);
    } else {
      // Moment (CCW positive): adds -M_ccw to CW moment sum about A
      const M0 = toSI(assertFinite(ld.magnitude, `Couple moment #${idx + 1}`), mUnit);
      totalMomentAboutA_CW -= M0;
    }
  });

  const R_B = totalMomentAboutA_CW / supportDist; // upward positive
  const R_A = totalDownForce - R_B; // upward positive
  const R_Ax = 0; // vertical loads only

  const primary = makeMetric('ra', 'Reaction at Support A (RAy)', R_A, fUnit, {
    isPrimary: true,
    dimensionKey: 'force',
  });
  const rbMetric = makeMetric('rb', 'Reaction at Support B (RBy)', R_B, fUnit, { dimensionKey: 'force' });

  steps.push(
    makeStep(1, 'Reduce Distributed Loads to Equivalent Point Forces', 'Static Equivalence', 'Convert each UDL segment w over [x1, x2] to F_eq = w·(x2−x1) at midpoint.', `Total vertical load ΣF_down = ${fmtEng(totalDownForce)} N`),
    makeStep(2, 'Moment Equilibrium About Support A', 'ΣM_A = 0', 'Solve R_B · (x_B − x_A) = ΣM_A(loads) for roller reaction R_B.', `R_B = ${fmtEng(totalMomentAboutA_CW)} / ${fmtEng(supportDist)} = ${rbMetric.formatted}`, `R_B = \\frac{${fmtEng(totalMomentAboutA_CW)}}{${fmtEng(supportDist)}} = ${fmtEng(rbMetric.value)}\\;\\text{${fUnit}}`),
    makeStep(3, 'Vertical Force Equilibrium', 'ΣFy = 0', 'Solve R_A + R_B = ΣF_down for pin reaction R_A.', `R_A = ${fmtEng(totalDownForce)} − ${fmtEng(R_B)} = ${primary.formatted}`, `R_A = ${fmtEng(primary.value)}\\;\\text{${fUnit}}`)
  );

  return {
    toolId: 'statics',
    discipline: 'mechanics',
    modeId: input.mode,
    modeLabel: '2D Support Reactions (Pin & Roller)',
    formulaTitle: 'Support Reactions via Static Equilibrium',
    formulaLatex: '\\sum M_A = 0 \\implies R_B, \\qquad \\sum F_y = 0 \\implies R_A',
    formulaPlain: 'ΣM_A = 0 → R_B ; ΣFy = 0 → R_A',
    primaryMetric: primary,
    secondaryMetrics: [
      rbMetric,
      makeMetric('rax', 'Horizontal Reaction (RAx)', R_Ax, fUnit, { dimensionKey: 'force' }),
      makeMetric('total_load', 'Total Downward Load', totalDownForce, fUnit, { dimensionKey: 'force' }),
    ],
    steps,
    warnings,
    timestamp: now,
  };
}
