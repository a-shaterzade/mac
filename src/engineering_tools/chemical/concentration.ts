import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateConcentration(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'aqueous_full');
  const now = new Date().toISOString();

  if (mode === 'aqueous_full') {
    const mSoluteG = assertPositive(toSI(Number(input.soluteMass), input.soluteUnit || 'g', 'Solute mass') * 1000, 'Solute mass');
    const molarMass = assertPositive(Number(input.molarMass), 'Solute molar mass M (g/mol)');
    const eqFactor = Number.isFinite(Number(input.eqFactor)) && Number(input.eqFactor) >= 1 ? Number(input.eqFactor) : 1;
    const vSolL = assertPositive(toSI(Number(input.solutionVolume), input.volumeUnit || 'L', 'Solution volume') * 1000, 'Solution volume');
    const rhoSolGPerL = Number.isFinite(Number(input.solutionDensityGPerL)) && Number(input.solutionDensityGPerL) > 0
      ? Number(input.solutionDensityGPerL)
      : 1000;

    const mSolG = vSolL * rhoSolGPerL;
    const mSolventG = mSolG - mSoluteG;
    if (mSolventG <= 0) throw new EngineeringValidationError('Solute mass exceeds total solution mass (check solution volume & density).');

    const nSolute = mSoluteG / molarMass;
    const molarity = nSolute / vSolL; // mol/L
    const normality = molarity * eqFactor;
    const molality = nSolute / (mSolventG / 1000); // mol/kg solvent
    const gPerL = mSoluteG / vSolL;
    const wtPct = (mSoluteG / mSolG) * 100;
    const ppm = (mSoluteG / mSolG) * 1e6;
    const ppb = (mSoluteG / mSolG) * 1e9;
    const mSolventMolar = Number.isFinite(Number(input.solventMolarMass)) && Number(input.solventMolarMass) > 0 ? Number(input.solventMolarMass) : 18.015;
    const nSolvent = mSolventG / mSolventMolar;
    const moleFrac = nSolute / (nSolute + nSolvent);

    const pM = makeMetric('M', 'Molarity (mol/L)', molarity, 'mol/L', { isPrimary: true, alreadyInUnit: true, dimensionKey: 'concentration' });
    return {
      toolId: 'concentration',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'Full Solution Concentration Suite',
      formulaTitle: 'Concentration Conversions',
      formulaLatex: 'M=\\frac{n}{V_L},\\quad m=\\frac{n}{m_{\\text{solv,kg}}},\\quad N=M\\cdot n_{eq},\\quad \\text{ppm}=w\\times10^6',
      formulaPlain: 'M = n/V ; m = n/kg_solv ; N = M·eq ; wt%, ppm, ppb, x',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('molality', 'Molality m (mol/kg)', molality, '', { alreadyInUnit: true }),
        makeMetric('norm', 'Normality N (eq/L)', normality, '', { alreadyInUnit: true }),
        makeMetric('x_frac', 'Mole Fraction x_solute', moleFrac, '', { alreadyInUnit: true }),
        makeMetric('gL', 'Mass Conc. (g/L)', gPerL, '', { alreadyInUnit: true }),
        makeMetric('wt', 'Weight % (wt%)', wtPct, '', { alreadyInUnit: true }),
        makeMetric('ppm', 'ppm (mg/kg)', ppm, '', { alreadyInUnit: true }),
        makeMetric('ppb', 'ppb (μg/kg)', ppb, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Moles & Total Mass', 'n = m/M ; m_sol = ρ·V', `Assumed solution density ρ = ${fmtEng(rhoSolGPerL)} g/L, solvent M = ${fmtEng(mSolventMolar)} g/mol.`, `n = ${fmtEng(nSolute)} mol, m_solv = ${fmtEng(mSolventG)} g`),
        makeStep(2, 'Concentration Measures', 'M, m, N, x, wt%, ppm, ppb', `Equivalence factor n_eq = ${fmtEng(eqFactor)}.`, `M = ${fmtEng(molarity)} mol/L, m = ${fmtEng(molality)} mol/kg, wt% = ${fmtEng(wtPct)}%`),
      ],
      warnings: [],
      assumptions: ['Default solution density 1000 g/L (water) and solvent M = 18.015 g/mol if omitted.'],
      references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes (Ch. 3).'],
      timestamp: now,
    };
  }

  // vol_pct
  const vSolute = assertPositive(Number(input.vSolute), 'Solute volume');
  const vTotal = assertPositive(Number(input.vTotal), 'Total solution volume');
  if (vSolute > vTotal) throw new EngineeringValidationError('Solute volume cannot exceed total solution volume.');
  const volPct = (vSolute / vTotal) * 100;
  const pM = makeMetric('vol_pct', 'Volume Percent (% v/v)', volPct, '', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'concentration',
    discipline: 'chemical',
    modeId: mode,
    modeLabel: 'Volume Percent (% v/v)',
    formulaTitle: 'Volume Concentration',
    formulaLatex: '\\%\\text{v/v} = \\frac{V_{\\text{solute}}}{V_{\\text{solution}}}\\times 100',
    formulaPlain: '%v/v = (V_solute / V_total) × 100',
    primaryMetric: pM,
    secondaryMetrics: [makeMetric('ppm_v', 'ppmv', volPct * 1e4, '', { alreadyInUnit: true })],
    steps: [makeStep(1, 'Compute Volume Ratio', '%v/v = 100·V_solute/V_total', 'Uses same units for both volumes.', `${fmtEng(volPct)} % v/v`)],
    warnings: [],
    assumptions: ['Enter both volumes in the same unit; accounts for total final solution volume.'],
    references: ['Perry’s Chemical Engineers’ Handbook.'],
    timestamp: now,
  };
}
