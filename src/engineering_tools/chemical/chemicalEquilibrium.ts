import { CONSTANTS } from '../shared/engineeringCore';
import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateChemicalEquilibrium(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'kc_kp');
  const now = new Date().toISOString();

  if (mode === 'kc_kp') {
    const Kc = assertPositive(Number(input.kc), 'Equilibrium constant K_c');
    const T = toSI(Number(input.temperature), input.tempUnit || 'K', 'Temperature T');
    if (T <= 0) throw new EngineeringValidationError('Temperature must exceed 0 K.');
    const deltaN = Number.isFinite(Number(input.deltaN)) ? Number(input.deltaN) : 0;
    const R_L_bar = 0.083144626; // L·bar/(mol·K)
    const R_L_atm = 0.082057366; // L·atm/(mol·K)
    const Kp_bar = Kc * Math.pow(R_L_bar * T, deltaN);
    const Kp_atm = Kc * Math.pow(R_L_atm * T, deltaN);
    const dG = -CONSTANTS.R_GAS * T * Math.log(Kp_bar);

    const sec = [
      makeMetric('kp_atm', 'K_p (atm basis)', Kp_atm, '', { alreadyInUnit: true }),
      makeMetric('dG', 'Std Gibbs ΔG° (kJ/mol)', dG / 1000, 'kJ/mol', { alreadyInUnit: true, dimensionKey: 'molarEnergy' }),
    ];
    if (Number.isFinite(Number(input.qVal)) && Number(input.qVal) > 0) {
      const Q = Number(input.qVal);
      const ratio = Q / Kc;
      const shift = Math.abs(ratio - 1) < 1e-4 ? 'At Equilibrium' : ratio < 1 ? 'Shifts Forward →' : 'Shifts Reverse ←';
      sec.push(makeMetric('q_k', `Q/K_c (${shift})`, ratio, '', { alreadyInUnit: true }));
    }

    const pM = makeMetric('kp_bar', 'K_p (bar basis)', Kp_bar, '', { isPrimary: true, alreadyInUnit: true });
    return {
      toolId: 'chemical_equilibrium',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'K_c ↔ K_p Conversion & Q Check',
      formulaTitle: 'Equilibrium Constants & ΔG°',
      formulaLatex: 'K_p = K_c (RT)^{\\Delta n}, \\quad \\Delta G^\\circ = -RT\\ln K_p',
      formulaPlain: 'K_p = K_c·(R·T)^Δn ; ΔG° = −RT·ln(K_p)',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [
        makeStep(1, 'Convert K_c to K_p', `Δn_gas = ${fmtEng(deltaN)}, T = ${fmtEng(T)} K`, 'Ideal gas standard state (1 bar vs 1 atm).', `K_p(bar) = ${fmtEng(Kp_bar)}, K_p(atm) = ${fmtEng(Kp_atm)}`),
        makeStep(2, 'Standard Gibbs Energy', 'ΔG° = −RT·ln(K_p)', 'Negative ΔG° favors products at standard conditions.', `ΔG° = ${fmtEng(dG / 1000)} kJ/mol`),
      ],
      warnings: [],
      assumptions: ['Ideal gas behavior; Δn = (moles gas products) − (moles gas reactants).'],
      references: ['Smith, Van Ness & Abbott, Introduction to Chemical Engineering Thermodynamics.'],
      timestamp: now,
    };
  }

  // ice_simple (A ⇌ B + C or A ⇌ 2B): given K_c and [A]0 -> equilibrium extent x
  if (mode === 'ice_ab_c') {
    const Kc = assertPositive(Number(input.kc), 'Equilibrium constant K_c');
    const a0 = assertPositive(Number(input.a0), 'Initial [A]₀ (mol/L)');
    // K = x^2 / (a0 - x) => x^2 + K*x - K*a0 = 0
    const x = (-Kc + Math.sqrt(Kc * Kc + 4 * Kc * a0)) / 2;
    const eqA = a0 - x;
    const pM = makeMetric('x_eq', 'Equilibrium [B]=[C] (mol/L)', x, 'mol/L', { isPrimary: true, alreadyInUnit: true, dimensionKey: 'concentration' });
    return {
      toolId: 'chemical_equilibrium',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'ICE Table: A ⇌ B + C',
      formulaTitle: 'Equilibrium Composition (A ⇌ B + C)',
      formulaLatex: 'K_c=\\frac{x^2}{[A]_0 - x} \\implies x=\\frac{-K_c+\\sqrt{K_c^2+4K_c[A]_0}}{2}',
      formulaPlain: 'x² + K_c·x − K_c·[A]₀ = 0',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('eqA', 'Equilibrium [A] (mol/L)', eqA, 'mol/L', { alreadyInUnit: true, dimensionKey: 'concentration' }),
        makeMetric('conv', 'Percent Dissociation (%)', (x / a0) * 100, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Solve Quadratic ICE Equation', 'x² + K_c·x − K_c·[A]₀ = 0', 'Positive root satisfies 0 < x < [A]₀.', `[B]=[C]=${fmtEng(x)} mol/L, [A]=${fmtEng(eqA)} mol/L`),
      ],
      warnings: [],
      assumptions: ['Ideal dilute/gas behavior with activity ≈ concentration; [B]₀ = [C]₀ = 0.'],
      references: ['Atkins & de Paula, Physical Chemistry.'],
      timestamp: now,
    };
  }

  // vant_hoff (Le Chatelier quantitative shift with temperature)
  const K1 = assertPositive(Number(input.k1), 'K₁ at T₁');
  const T1 = toSI(Number(input.t1), input.tempUnit || 'K', 'T₁');
  const T2 = toSI(Number(input.t2), input.tempUnit || 'K', 'T₂');
  const dH_kJ = Number(input.deltaH_kJ);
  if (!Number.isFinite(dH_kJ)) throw new EngineeringValidationError('Enter reaction enthalpy ΔH° (kJ/mol).');
  if (T1 <= 0 || T2 <= 0) throw new EngineeringValidationError('Temperatures T₁, T₂ must exceed 0 K.');
  const lnRatio = (-dH_kJ * 1000 / CONSTANTS.R_GAS) * (1 / T2 - 1 / T1);
  const K2 = K1 * Math.exp(lnRatio);
  const shift = K2 > K1 ? 'Shifts Forward (Endothermic favored at higher T)' : K2 < K1 ? 'Shifts Reverse (Exothermic suppressed at higher T)' : 'No shift';

  const pM = makeMetric('k2', 'Equilibrium Constant K₂ at T₂', K2, '', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'chemical_equilibrium',
    discipline: 'chemical',
    modeId: mode,
    modeLabel: "van 't Hoff / Le Chatelier T-Shift",
    formulaTitle: "van 't Hoff Equation",
    formulaLatex: '\\ln\\frac{K_2}{K_1} = -\\frac{\\Delta H^\\circ}{R}\\left(\\frac{1}{T_2}-\\frac{1}{T_1}\\right)',
    formulaPlain: 'ln(K₂/K₁) = −(ΔH°/R)·(1/T₂ − 1/T₁)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('ratio', 'Factor K₂ / K₁', K2 / K1, '', { alreadyInUnit: true }),
      makeMetric('dir', shift, K2 >= K1 ? 1 : -1, '', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, "Apply van 't Hoff Equation", shift, `ΔH° = ${fmtEng(dH_kJ)} kJ/mol from ${fmtEng(T1)} K to ${fmtEng(T2)} K.`, `K₂ = ${fmtEng(K2)} (${fmtEng(K2 / K1)}× K₁)`),
    ],
    warnings: [],
    assumptions: ['Constant ΔH° over temperature interval [T₁, T₂].'],
    references: ['Smith, Van Ness & Abbott, Introduction to Chemical Engineering Thermodynamics.'],
    timestamp: now,
  };
}
