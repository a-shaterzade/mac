import { CONSTANTS } from '../shared/engineeringCore';
import { EngineeringCalculationResult } from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateStoichiometry(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'moles_mass');
  const now = new Date().toISOString();

  if (mode === 'moles_mass') {
    const M = assertPositive(Number(input.molarMass), 'Molar mass M (g/mol)');
    const mG = assertNonNegative(toSI(Number(input.mass), input.massUnit || 'g', 'Mass m') * 1000, 'Mass m');
    const moles = mG / M;
    const molecules = moles * CONSTANTS.AVOGADRO;

    const pM = makeMetric('mol', 'Amount of Substance n', moles, 'mol', { isPrimary: true, dimensionKey: 'amount' });
    return {
      toolId: 'stoichiometry',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'Moles, Mass & Molecule Count',
      formulaTitle: 'Molar Conversion',
      formulaLatex: 'n = \\frac{m}{M}, \\quad N = n N_A',
      formulaPlain: 'n = m / M ; N = n × 6.022×10²³',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('N_mol', 'Molecules / Entities N', molecules, '', { alreadyInUnit: true }),
        makeMetric('m_g', 'Mass (g)', mG, 'g', { alreadyInUnit: true, dimensionKey: 'mass' }),
        makeMetric('kmol', 'Amount (kmol)', moles, 'kmol', { dimensionKey: 'amount' }),
      ],
      steps: [
        makeStep(1, 'Convert Mass to Moles', 'n = m / M', 'CODATA 2018 exact Avogadro constant N_A.', `n = ${fmtEng(mG)} g / ${fmtEng(M)} g/mol = ${pM.formatted}`),
      ],
      warnings: [],
      assumptions: ['Pure chemical substance with constant molar mass M.'],
      references: ['CODATA 2018 N_A = 6.02214076×10²³ mol⁻¹; Felder & Rousseau, Elementary Principles of Chemical Processes.'],
      timestamp: now,
    };
  }

  // limiting_reagent: aA + bB -> cC
  const a = assertPositive(Number(input.coeffA), 'Stoich coeff a');
  const b = assertPositive(Number(input.coeffB), 'Stoich coeff b');
  const c = assertPositive(Number(input.coeffC), 'Stoich coeff c');
  const nA = assertNonNegative(toSI(Number(input.molesA), input.amountUnit || 'mol', 'Moles A'), 'n_A');
  const nB = assertNonNegative(toSI(Number(input.molesB), input.amountUnit || 'mol', 'Moles B'), 'n_B');
  const mProdGPerMol = Number.isFinite(Number(input.molarMassC)) && Number(input.molarMassC) > 0 ? Number(input.molarMassC) : 0;
  const actualYieldMol = Number.isFinite(Number(input.actualYield)) && Number(input.actualYield) >= 0 ? toSI(Number(input.actualYield), input.amountUnit || 'mol', 'Actual yield') : -1;

  const extentA = nA / a;
  const extentB = nB / b;
  const xi = Math.min(extentA, extentB);
  const limiting = extentA <= extentB ? 'Reagent A' : 'Reagent B';
  const nC_theo = xi * c;
  const excessA = nA - xi * a;
  const excessB = nB - xi * b;

  const sec = [
    makeMetric('xi', 'Max Reaction Extent ξ (mol)', xi, 'mol', { alreadyInUnit: true, dimensionKey: 'amount' }),
    makeMetric('ex_a', 'Excess A Remaining', excessA, 'mol', { dimensionKey: 'amount' }),
    makeMetric('ex_b', 'Excess B Remaining', excessB, 'mol', { dimensionKey: 'amount' }),
  ];
  if (mProdGPerMol > 0) {
    sec.push(makeMetric('mass_c', 'Theoretical Yield Mass (g)', nC_theo * mProdGPerMol, 'g', { alreadyInUnit: true, dimensionKey: 'mass' }));
  }
  if (actualYieldMol >= 0 && nC_theo > 0) {
    sec.push(makeMetric('pct_y', 'Percent Yield (%)', (actualYieldMol / nC_theo) * 100, '', { alreadyInUnit: true }));
  }

  const pM = makeMetric('nc_theo', `Theoretical Yield C (${limiting} limits)`, nC_theo, 'mol', { isPrimary: true, dimensionKey: 'amount' });
  return {
    toolId: 'stoichiometry',
    discipline: 'chemical',
    modeId: mode,
    modeLabel: `Limiting Reagent: ${limiting}`,
    formulaTitle: 'aA + bB → cC Stoichiometry',
    formulaLatex: '\\xi_{\\max}=\\min\\left(\\frac{n_A}{a},\\frac{n_B}{b}\\right), \\quad n_{C,\\text{theo}}=c\\,\\xi_{\\max}',
    formulaPlain: 'ξ = min(n_A/a, n_B/b) ; n_C = c·ξ ; %Yield = n_act/n_theo × 100',
    primaryMetric: pM,
    secondaryMetrics: sec,
    steps: [
      makeStep(1, 'Identify Limiting Reagent', 'Compare n_A/a vs n_B/b', `n_A/a = ${fmtEng(extentA)}, n_B/b = ${fmtEng(extentB)}.`, `Limiting: ${limiting} (ξ = ${fmtEng(xi)} mol)`),
      makeStep(2, 'Theoretical Yield & Excess', 'n_C = c·ξ', 'Calculate unreacted excess reagent.', `n_C = ${pM.formatted}, excess A = ${fmtEng(excessA)} mol, excess B = ${fmtEng(excessB)} mol`),
    ],
    warnings: [],
    assumptions: ['Complete 100% conversion of the limiting reactant for theoretical yield.'],
    references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes (Ch. 4).'],
    timestamp: now,
  };
}
