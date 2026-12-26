import { EngineeringCalculationResult } from '../shared/types';
import { CONSTANTS } from '../shared/engineeringCore';
import {
  assertNonNegative,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateFriction(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'horizontal');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  const muS = assertNonNegative(Number(input.muS), 'Static friction coefficient μ_s');
  const muK = Number.isFinite(Number(input.muK)) ? assertNonNegative(Number(input.muK), 'Kinetic friction coefficient μ_k') : muS;
  if (muK > muS && muS > 0) {
    warnings.push('Unusual coefficients: typically kinetic friction μ_k ≤ static friction μ_s.');
  }

  if (mode === 'horizontal') {
    const N = assertPositive(toSI(Number(input.normalForce), input.forceUnit || 'N', 'Normal Force N'), 'Normal Force N');
    const fsMax = muS * N;
    const fk = muK * N;
    const angleDeg = (Math.atan(muS) * 180) / Math.PI;
    const sec = [
      makeMetric('fk', 'Kinetic Friction f_k', fk, 'N', { dimensionKey: 'force' }),
      makeMetric('theta_s', 'Angle of Friction φ_s', angleDeg, 'deg', { alreadyInUnit: true }),
    ];
    if (Number.isFinite(Number(input.appliedForce)) && Number(input.appliedForce) >= 0) {
      const Fapp = toSI(Number(input.appliedForce), input.forceUnit || 'N', 'Applied Force F');
      const willSlide = Fapp > fsMax;
      const status = willSlide ? 1 : 0;
      sec.push(makeMetric('slide', willSlide ? 'Motion Status (Slides)' : 'Motion Status (Static)', status, '', { alreadyInUnit: true }));
      if (willSlide && Number.isFinite(Number(input.mass)) && Number(input.mass) > 0) {
        const m = toSI(Number(input.mass), input.massUnit || 'kg', 'Mass m');
        sec.push(makeMetric('accel', 'Net Acceleration', (Fapp - fk) / m, 'm/s^2', { dimensionKey: 'accel' }));
      }
    }
    const pM = makeMetric('fs_max', 'Max Static Friction f_s,max', fsMax, 'N', { isPrimary: true, dimensionKey: 'force' });
    return {
      toolId: 'friction',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Horizontal Dry Friction (Coulomb)',
      formulaTitle: 'Coulomb Friction Law',
      formulaLatex: 'f_{s,\\max} = \\mu_s N, \\quad f_k = \\mu_k N, \\quad \\phi_s = \\arctan(\\mu_s)',
      formulaPlain: 'f_s,max = μ_s·N ; f_k = μ_k·N ; φ_s = atan(μ_s)',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [
        makeStep(1, 'Static & Kinetic Limits', 'f = μ·N', 'Evaluate impending motion threshold and sliding resistance.', `f_s,max = ${pM.formatted}, f_k = ${fmtEng(fk)} N`),
        makeStep(2, 'Angle of Static Friction', 'φ_s = arctan(μ_s)', 'Maximum resultant reaction angle before slip.', `φ_s = ${fmtEng(angleDeg)}°`),
      ],
      warnings,
      assumptions: ['Dry Coulomb friction model (independent of apparent contact area and sliding speed).'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Statics (Ch. 8).'],
      timestamp: now,
    };
  }

  // inclined_plane
  const m = assertPositive(toSI(Number(input.mass), input.massUnit || 'kg', 'Mass m'), 'Mass m');
  const thetaDeg = Number(input.angleDeg);
  if (!Number.isFinite(thetaDeg) || thetaDeg < 0 || thetaDeg >= 90) {
    throw new EngineeringValidationError('Incline angle θ must be in [0°, 90°).');
  }
  const g = CONSTANTS.G0;
  const rad = (thetaDeg * Math.PI) / 180;
  const W = m * g;
  const N = W * Math.cos(rad);
  const wPar = W * Math.sin(rad);
  const fsMax = muS * N;
  const fk = muK * N;
  const criticalDeg = (Math.atan(muS) * 180) / Math.PI;
  const slides = wPar > fsMax;
  const accel = slides ? (wPar - fk) / m : 0;

  const pM = makeMetric('accel', slides ? 'Acceleration Down Plane' : 'Static Equilibrium (a = 0)', accel, 'm/s^2', { isPrimary: true, dimensionKey: 'accel' });
  return {
    toolId: 'friction',
    discipline: 'mechanics',
    modeId: mode,
    modeLabel: 'Inclined Plane Friction Analysis',
    formulaTitle: 'Block on Inclined Plane',
    formulaLatex: 'N = mg\\cos\\theta, \\quad f_{s,\\max}=\\mu_s N, \\quad a = g(\\sin\\theta - \\mu_k\\cos\\theta)',
    formulaPlain: 'N = mg·cosθ ; a = g(sinθ − μ_k·cosθ) if sliding',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('N', 'Normal Force N', N, 'N', { dimensionKey: 'force' }),
      makeMetric('w_par', 'Slope Gravity mg·sinθ', wPar, 'N', { dimensionKey: 'force' }),
      makeMetric('fs_max', 'Max Static Friction', fsMax, 'N', { dimensionKey: 'force' }),
      makeMetric('fk', 'Kinetic Friction', fk, 'N', { dimensionKey: 'force' }),
      makeMetric('crit', 'Critical Slip Angle θ_c', criticalDeg, 'deg', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Resolve Weight on Slope', 'N = mg·cosθ ; W∥ = mg·sinθ', 'Components perpendicular and parallel to incline.', `N = ${fmtEng(N)} N, W∥ = ${fmtEng(wPar)} N`),
      makeStep(2, 'Check Slip Condition', 'W∥ > μ_s·N ⇔ θ > atan(μ_s)', 'Determine static hold vs. downward sliding.', slides ? `Slides! W∥ (${fmtEng(wPar)} N) > f_s,max (${fmtEng(fsMax)} N)` : `Remains static! W∥ (${fmtEng(wPar)} N) ≤ f_s,max (${fmtEng(fsMax)} N)`),
      makeStep(3, 'Net Acceleration', 'a = (W∥ − f_k) / m', 'Down-plane acceleration once sliding begins.', `a = ${pM.formatted} (critical angle = ${fmtEng(criticalDeg)}°)`),
    ],
    warnings,
    assumptions: ['Dry Coulomb friction, uniform gravity g₀ = 9.80665 m/s², zero external push force.'],
    references: ['Hibbeler, R. C., Engineering Mechanics: Statics (Ch. 8).'],
    timestamp: now,
  };
}
