import { EngineeringCalculationResult } from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

const SHAFT_STEELS: Record<string, { label: string; syMPa: number; sutMPa: number; G_GPa: number; ref: string }> = {
  aisi_1018_cd: { label: 'AISI 1018 Cold-Drawn Steel', syMPa: 370, sutMPa: 440, G_GPa: 79.3, ref: 'Shigley Table A-20' },
  aisi_1045_hr: { label: 'AISI 1045 Hot-Rolled Steel', syMPa: 310, sutMPa: 565, G_GPa: 79.3, ref: 'Shigley Table A-20' },
  aisi_4140_qt: { label: 'AISI 4140 Q&T Alloy Steel', syMPa: 655, sutMPa: 900, G_GPa: 79.3, ref: 'Shigley / ASTM A29' },
  ss_304: { label: 'AISI 304 Stainless Steel', syMPa: 215, sutMPa: 505, G_GPa: 77.2, ref: 'ASTM A276' },
};

export function calculateShaftDesign(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'combined_sizing');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'combined_sizing') {
    const T = assertNonNegative(toSI(Number(input.torque), input.momentUnit || 'N*m', 'Torque T'), 'Torque T');
    const M = assertNonNegative(toSI(Number(input.bendingMoment), input.momentUnit || 'N*m', 'Bending moment M'), 'Bending moment M');
    if (T === 0 && M === 0) throw new EngineeringValidationError('At least one of Torque T or Bending Moment M must be positive.');
    const syMPa = Number.isFinite(Number(input.yieldMPa)) && Number(input.yieldMPa) > 0
      ? Number(input.yieldMPa)
      : (SHAFT_STEELS[String(input.material || 'aisi_1045_hr')] || SHAFT_STEELS.aisi_1045_hr).syMPa;
    const n = assertPositive(Number(input.safetyFactor), 'Factor of Safety n');
    const Sy = syMPa * 1e6;

    // Distortion-Energy (von Mises) solid circular shaft under static/steady combined M and T:
    // d = [ (32 n / (pi Sy)) * sqrt(M^2 + (3/4) T^2) ]^(1/3)
    const eqTerm = Math.sqrt(M * M + 0.75 * T * T);
    const dMin = Math.pow(((32 * n) / (Math.PI * Sy)) * eqTerm, 1 / 3);
    const sigmaB = (32 * M) / (Math.PI * dMin ** 3);
    const tauT = (16 * T) / (Math.PI * dMin ** 3);
    const vmStress = Math.sqrt(sigmaB * sigmaB + 3 * tauT * tauT);

    const pM = makeMetric('d_min', 'Minimum Shaft Diameter d', dMin, 'mm', { isPrimary: true, dimensionKey: 'length' });
    return {
      toolId: 'shaft_design',
      discipline: 'machine_design',
      modeId: mode,
      modeLabel: 'Combined Bending & Torsion Sizing (DE)',
      formulaTitle: 'Von Mises Shaft Sizing',
      formulaLatex: 'd=\\left[\\frac{32n}{\\pi S_y}\\sqrt{M^2+\\frac{3}{4}T^2}\\right]^{1/3}',
      formulaPlain: 'd = [(32n / πSy)·√(M² + 0.75T²)]^(1/3)',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('sigma_b', 'Bending Stress σ_b', sigmaB, 'MPa', { dimensionKey: 'pressure' }),
        makeMetric('tau_t', 'Torsional Shear τ', tauT, 'MPa', { dimensionKey: 'pressure' }),
        makeMetric('vm', 'Von Mises Stress σ′', vmStress, 'MPa', { dimensionKey: 'pressure' }),
        makeMetric('sy', 'Yield Strength S_y', Sy, 'MPa', { dimensionKey: 'pressure' }),
      ],
      steps: [
        makeStep(1, 'Compute Equivalent Moment', 'M_eq = √(M² + 0.75T²)', 'Distortion-Energy (von Mises) static yield criterion.', `M_eq = ${fmtEng(eqTerm)} N·m`),
        makeStep(2, 'Solve Minimum Diameter', 'd = [(32·n·M_eq)/(π·S_y)]^(1/3)', `Enforces yield safety factor n = ${fmtEng(n)}.`, `d_min = ${pM.formatted}, σ′ = ${fmtEng(vmStress / 1e6)} MPa`),
      ],
      warnings: ['Static yield sizing — for rotating shafts under cyclic bending, perform Shigley DE-Goodman fatigue analysis with stress concentration factors K_f, K_fs.'],
      assumptions: ['Solid circular isotropic shaft, steady/static yield check (neglecting keyway/fillet K_t).'],
      references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design (Ch. 7).'],
      schematic: {
        kind: 'shaft_torsion',
        caption: `Solid shaft d = ${pM.formatted} under T = ${fmtEng(T)} N·m, M = ${fmtEng(M)} N·m`,
        data: { isHollow: false, doVal: fmtEng(dMin * 1000, 4), dUnit: 'mm', torque: `${fmtEng(T)} N·m` },
      },
      timestamp: now,
    };
  }

  // stress_twist (solid or hollow check given P, RPM or T, D, Di, L, G)
  const T = Number.isFinite(Number(input.torque)) && Number(input.torque) > 0
    ? toSI(Number(input.torque), input.momentUnit || 'N*m', 'Torque T')
    : (() => {
        const P = assertPositive(toSI(Number(input.power), input.powerUnit || 'kW', 'Power P'), 'Power P');
        const rpm = assertPositive(Number(input.speedRpm), 'Speed (rpm)');
        return P / ((2 * Math.PI * rpm) / 60);
      })();
  const Do = assertPositive(toSI(Number(input.outerDia), input.diamUnit || 'mm', 'Outer diameter D_o'), 'D_o');
  const Di = Number.isFinite(Number(input.innerDia)) && Number(input.innerDia) > 0 ? toSI(Number(input.innerDia), input.diamUnit || 'mm', 'Inner diameter D_i') : 0;
  if (Di >= Do) throw new EngineeringValidationError('Inner diameter D_i must be strictly less than outer diameter D_o.');
  const L = assertPositive(toSI(Number(input.length), input.lengthUnit || 'm', 'Shaft length L'), 'L');
  const G = assertPositive(toSI(Number(input.shearModulus), 'GPa', 'Shear modulus G'), 'G');

  const J = (Math.PI / 32) * (Do ** 4 - Di ** 4);
  const c = Do / 2;
  const tauMax = (T * c) / J;
  const phiRad = (T * L) / (J * G);
  const phiDeg = (phiRad * 180) / Math.PI;
  const isHollow = Di > 0;

  const pM = makeMetric('tau', 'Max Shear Stress τ_max', tauMax, 'MPa', { isPrimary: true, dimensionKey: 'pressure' });
  return {
    toolId: 'shaft_design',
    discipline: 'machine_design',
    modeId: mode,
    modeLabel: isHollow ? 'Hollow Shaft Torsion & Twist' : 'Solid Shaft Torsion & Twist',
    formulaTitle: 'Circular Shaft Torsion',
    formulaLatex: '\\tau_{\\max}=\\frac{Tc}{J}, \\quad \\phi=\\frac{TL}{JG}',
    formulaPlain: 'τ_max = Tc/J ; φ = TL/(JG)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('phi_deg', 'Angle of Twist φ (deg)', phiDeg, 'deg', { alreadyInUnit: true }),
      makeMetric('torque', 'Torque T', T, 'N*m', { dimensionKey: 'moment' }),
      makeMetric('J', 'Polar Moment J (cm⁴)', J * 1e8, '', { alreadyInUnit: true }),
      makeMetric('k_t', 'Torsional Stiffness k_t', (J * G) / L, 'N·m/rad', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Polar Moment of Inertia', 'J = (π/32)(D_o⁴ − D_i⁴)', isHollow ? 'Hollow tube cross-section.' : 'Solid circular shaft.', `J = ${fmtEng(J)} m⁴`),
      makeStep(2, 'Shear Stress & Twist Angle', 'τ = Tc/J ; φ = TL/(JG)', 'Saint-Venant pure torsion.', `τ_max = ${pM.formatted}, φ = ${fmtEng(phiDeg)}°`),
    ],
    warnings: [],
    assumptions: ['Linear elastic isotropic circular shaft under pure torsion.'],
    references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design.'],
    schematic: {
      kind: 'shaft_torsion',
      caption: `${isHollow ? 'Hollow' : 'Solid'} shaft under T = ${fmtEng(T)} N·m`,
      data: { isHollow, doVal: fmtEng(Do * 1000, 4), diVal: fmtEng(Di * 1000, 4), dUnit: 'mm', torque: `${fmtEng(T)} N·m` },
    },
    timestamp: now,
  };
}
