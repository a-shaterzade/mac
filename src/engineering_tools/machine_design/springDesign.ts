import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateSpringDesign(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'helical_compression');
  const now = new Date().toISOString();

  if (mode === 'helical_compression' || mode === 'helical_extension') {
    const d = assertPositive(toSI(Number(input.wireDia), 'mm', 'Wire diameter d'), 'd');
    const D = assertPositive(toSI(Number(input.meanDia), 'mm', 'Mean coil diameter D'), 'D');
    const Na = assertPositive(Number(input.activeCoils), 'Active coils N_a');
    const G = assertPositive(toSI(Number(input.shearModulusG), 'GPa', 'Shear modulus G'), 'G');
    const F = assertPositive(toSI(Number(input.force), input.forceUnit || 'N', 'Spring force F'), 'F');

    const C = D / d;
    if (C < 3) throw new EngineeringValidationError(`Spring index C = D/d (${fmtEng(C)}) is too tight (< 3); typical range is 4–12.`);
    const k = (G * d ** 4) / (8 * D ** 3 * Na); // N/m
    const delta = F / k;
    const kw = (4 * C - 1) / (4 * C - 4) + 0.615 / C; // Wahl factor
    const tauMax = kw * ((8 * F * D) / (Math.PI * d ** 3));
    const energy = 0.5 * k * delta * delta;

    const pM = makeMetric('k', 'Spring Rate k', k, 'N/mm', { isPrimary: true, dimensionKey: 'springRate' });
    return {
      toolId: 'spring_design',
      discipline: 'machine_design',
      modeId: mode,
      modeLabel: mode === 'helical_extension' ? 'Helical Extension Spring' : 'Helical Compression Spring',
      formulaTitle: 'Helical Coil Spring (Wahl Stress)',
      formulaLatex: 'k=\\frac{Gd^4}{8D^3N_a},\\quad K_W=\\frac{4C-1}{4C-4}+\\frac{0.615}{C},\\quad \\tau=K_W\\frac{8FD}{\\pi d^3}',
      formulaPlain: 'k = Gd⁴/(8D³N_a) ; τ = K_W · 8FD/(πd³)',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('delta', 'Deflection δ = F/k', delta, 'mm', { dimensionKey: 'length' }),
        makeMetric('tau', 'Max Shear Stress τ_max', tauMax, 'MPa', { dimensionKey: 'pressure' }),
        makeMetric('kw', 'Wahl Factor K_W', kw, '', { alreadyInUnit: true }),
        makeMetric('C_idx', 'Spring Index C = D/d', C, '', { alreadyInUnit: true }),
        makeMetric('U', 'Stored Energy ½kδ²', energy, 'J', { dimensionKey: 'energy' }),
      ],
      steps: [
        makeStep(1, 'Spring Rate & Deflection', 'k = Gd⁴/(8D³N_a) ; δ = F/k', 'Hookean helical coil stiffness.', `k = ${pM.formatted}, δ = ${fmtEng(delta * 1000)} mm`),
        makeStep(2, 'Wahl-Corrected Shear Stress', 'τ = K_W · 8FD/(πd³)', `Spring index C = ${fmtEng(C)}, K_W = ${fmtEng(kw)}.`, `τ_max = ${fmtEng(tauMax / 1e6)} MPa`),
      ],
      warnings: C < 4 || C > 12 ? [`Spring index C = ${fmtEng(C)} is outside preferred manufacturing range [4, 12].`] : [],
      assumptions: ['Round wire helical coil, linear elastic range, concentric axial loading.'],
      references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design (Ch. 10).'],
      timestamp: now,
    };
  }

  // torsion_spring
  const d = assertPositive(toSI(Number(input.wireDia), 'mm', 'Wire diameter d'), 'd');
  const D = assertPositive(toSI(Number(input.meanDia), 'mm', 'Mean coil diameter D'), 'D');
  const Na = assertPositive(Number(input.activeCoils), 'Active coils N_a');
  const E = assertPositive(toSI(Number(input.modulusE), 'GPa', 'Elastic modulus E'), 'E');
  const M = assertPositive(toSI(Number(input.torque), input.momentUnit || 'N*m', 'Applied torque M'), 'M');

  const C = D / d;
  const kThetaRad = (E * d ** 4) / (64 * D * Na); // N·m / rad
  const thetaRad = M / kThetaRad;
  const thetaDeg = (thetaRad * 180) / Math.PI;
  const ki = (4 * C * C - C - 1) / (4 * C * (C - 1)); // inner fiber bending correction
  const sigmaMax = ki * ((32 * M) / (Math.PI * d ** 3));
  const energy = 0.5 * kThetaRad * thetaRad * thetaRad;

  const pM = makeMetric('k_theta', 'Torsional Rate k_θ', kThetaRad, 'N·m/rad', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'spring_design',
    discipline: 'machine_design',
    modeId: mode,
    modeLabel: 'Helical Torsion Spring',
    formulaTitle: 'Torsion Spring Bending & Deflection',
    formulaLatex: 'k_\\theta=\\frac{Ed^4}{64DN_a},\\quad \\sigma=K_i\\frac{32M}{\\pi d^3}',
    formulaPlain: 'k_θ = Ed⁴/(64DN_a) ; σ_max = K_i · 32M/(πd³)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('theta', 'Angular Deflection (deg)', thetaDeg, 'deg', { alreadyInUnit: true }),
      makeMetric('sigma', 'Inner Bending Stress σ_max', sigmaMax, 'MPa', { dimensionKey: 'pressure' }),
      makeMetric('ki', 'Curvature Factor K_i', ki, '', { alreadyInUnit: true }),
      makeMetric('U', 'Stored Energy ½k_θθ²', energy, 'J', { dimensionKey: 'energy' }),
    ],
    steps: [
      makeStep(1, 'Torsional Stiffness & Twist', 'k_θ = Ed⁴/(64DN_a)', 'Wire resists applied torque primarily in bending.', `k_θ = ${fmtEng(kThetaRad)} N·m/rad, θ = ${fmtEng(thetaDeg)}°`),
      makeStep(2, 'Curved-Beam Bending Stress', 'σ = K_i·32M/(πd³)', `Inner fiber curvature factor K_i = ${fmtEng(ki)}.`, `σ_max = ${fmtEng(sigmaMax / 1e6)} MPa`),
    ],
    warnings: [],
    assumptions: ['Round wire torsion spring loaded to wind-up (close coils).'],
    references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design (Ch. 10.12).'],
    timestamp: now,
  };
}
