import { EngineeringCalculationResult, EngineeringChartData } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
} from '../shared/unitBridge';

export function calculateDistillation(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'raoult_vle');
  const now = new Date().toISOString();

  if (mode === 'raoult_vle') {
    const xA = Number(input.xA);
    const pSatA = assertPositive(Number(input.pSatA), 'Vapor pressure P_A^sat');
    const pSatB = assertPositive(Number(input.pSatB), 'Vapor pressure P_B^sat');
    if (!Number.isFinite(xA) || xA < 0 || xA > 1) throw new EngineeringValidationError('Liquid mole fraction x_A must be in [0, 1].');

    const pA = xA * pSatA;
    const pB = (1 - xA) * pSatB;
    const pTot = pA + pB;
    const yA = pA / pTot;
    const alpha = pSatA / pSatB;

    const xs: number[] = [];
    const ys: number[] = [];
    const diag: number[] = [];
    for (let i = 0; i <= 40; i++) {
      const xi = i / 40;
      xs.push(xi);
      ys.push((alpha * xi) / (1 + (alpha - 1) * xi));
      diag.push(xi);
    }
    const chart: EngineeringChartData = {
      title: `Binary VLE x–y Diagram (α = ${fmtEng(alpha, 3)})`,
      xLabel: 'Liquid Mole Fraction x_A',
      xUnit: '',
      yLabel: 'Vapor Mole Fraction y_A',
      yUnit: '',
      traces: [
        { id: 'vle', name: 'Equilibrium Curve', x: xs, y: ys, color: '#38BDF8' },
        { id: 'diag', name: 'y = x', x: xs, y: diag, color: '#565A66', dash: 'dash' },
      ],
      keyPoints: [{ x: xA, y: yA, label: `(${fmtEng(xA, 2)}, ${fmtEng(yA, 2)})`, color: '#FBBF24' }],
    };

    const pM = makeMetric('yA', 'Vapor Mole Fraction y_A', yA, '', { isPrimary: true, alreadyInUnit: true });
    return {
      toolId: 'distillation',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: "Raoult's Law Binary VLE",
      formulaTitle: "Raoult's Law & Relative Volatility",
      formulaLatex: 'P=x_A P_A^{sat}+(1-x_A)P_B^{sat},\\quad y_A=\\frac{x_A P_A^{sat}}{P},\\quad \\alpha=\\frac{P_A^{sat}}{P_B^{sat}}',
      formulaPlain: 'P_tot = x_A·P_A^sat + x_B·P_B^sat ; y_A = x_A·P_A^sat / P_tot',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('p_tot', 'Bubble-Point Pressure P_tot', pTot, '', { alreadyInUnit: true }),
        makeMetric('alpha', 'Relative Volatility α_AB', alpha, '', { alreadyInUnit: true }),
        makeMetric('pA', 'Partial Pressure P_A', pA, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Bubble-Point & Vapor Fraction', "Raoult's + Dalton's Law", 'Same pressure unit as P_A^sat, P_B^sat.', `P_tot = ${fmtEng(pTot)}, y_A = ${fmtEng(yA)}, α = ${fmtEng(alpha)}`),
      ],
      warnings: [],
      assumptions: ['Ideal liquid solution and ideal vapor phase (no azeotropes, γ_i = 1, φ_i = 1).'],
      references: ['McCabe, Smith & Harriott, Unit Operations of Chemical Engineering (Ch. 21).'],
      chart,
      timestamp: now,
    };
  }

  if (mode === 'henrys_law') {
    const H = assertPositive(Number(input.henryConstH), "Henry's constant H (same P unit/mole frac)");
    const xA = Number(input.xA);
    if (!Number.isFinite(xA) || xA < 0 || xA > 0.1) {
      throw new EngineeringValidationError("Henry's Law is valid ONLY in the dilute regime (x_A ≤ 0.10).");
    }
    const pA = H * xA;
    const pM = makeMetric('pA', 'Equilibrium Partial Pressure P_A', pA, '', { isPrimary: true, alreadyInUnit: true });
    return {
      toolId: 'distillation',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: "Henry's Law (Dilute Gas Solubility)",
      formulaTitle: "Henry's Law",
      formulaLatex: 'P_A = H \\cdot x_A \\quad (x_A \\ll 1)',
      formulaPlain: 'P_A = H × x_A (dilute regime x_A ≤ 0.10)',
      primaryMetric: pM,
      secondaryMetrics: [],
      steps: [makeStep(1, "Apply Henry's Law", 'P_A = H·x_A', 'Dilute linear solubility limit.', `P_A = ${fmtEng(pA)} (same unit as H)`)],
      warnings: xA > 0.05 ? ['Approaching upper dilute validity limit of Henry’s law (x_A > 0.05).'] : [],
      assumptions: ['Strictly dilute solute x_A ≤ 0.10; isothermal equilibrium with no liquid-phase dissociation.'],
      references: ['Seader, Henley & Roper, Separation Process Principles.'],
      timestamp: now,
    };
  }

  // fenske_stages (minimum theoretical stages at total reflux)
  const alpha = assertPositive(Number(input.alpha), 'Relative volatility α');
  if (alpha <= 1) throw new EngineeringValidationError('Relative volatility α must be strictly > 1 (light key more volatile).');
  const xD = Number(input.xD);
  const xB = Number(input.xB);
  if (!(xD > 0 && xD < 1 && xB > 0 && xB < 1 && xD > xB)) {
    throw new EngineeringValidationError('Require 0 < x_B < x_D < 1.');
  }
  const nMin = Math.log((xD / (1 - xD)) * ((1 - xB) / xB)) / Math.log(alpha);

  const pM = makeMetric('n_min', 'Min Stages N_min (Total Reflux)', nMin, '', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'distillation',
    discipline: 'chemical',
    modeId: mode,
    modeLabel: 'Fenske Minimum Theoretical Stages',
    formulaTitle: 'Fenske Equation (Total Reflux)',
    formulaLatex: 'N_{\\min} = \\frac{\\ln\\left[\\left(\\frac{x_D}{1-x_D}\\right)\\left(\\frac{1-x_B}{x_B}\\right)\\right]}{\\ln\\alpha}',
    formulaPlain: 'N_min = ln[(x_D/(1−x_D))·((1−x_B)/x_B)] / ln(α)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('n_ceil', 'Rounded Integer Stages', Math.ceil(nMin), '', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Compute Fenske Minimum Stages', 'Total reflux lower bound (includes reboiler).', `x_D = ${xD}, x_B = ${xB}, α = ${fmtEng(alpha)}.`, `N_min = ${fmtEng(nMin)} theoretical stages`),
    ],
    warnings: [],
    assumptions: ['Constant relative volatility α across column; total reflux (R → ∞) gives minimum theoretical stages.'],
    references: ['Seader, Henley & Roper, Separation Process Principles (Ch. 7).'],
    timestamp: now,
  };
}
