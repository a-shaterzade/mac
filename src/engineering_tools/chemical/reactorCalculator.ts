import { integrateSimpson } from '../shared/engineeringCore';
import { EngineeringCalculationResult, EngineeringChartData } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateReactor(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'cstr');
  const now = new Date().toISOString();

  const order = Number(input.order ?? 1);
  if (![0, 1, 2].includes(order)) throw new EngineeringValidationError('Reaction order must be 0, 1, or 2.');
  const k = assertPositive(Number(input.kRate), 'Rate constant k');
  const cA0 = assertPositive(Number(input.cA0), 'Inlet/initial [A]₀ (mol/L)');
  const X = Number(input.conversionX);
  if (!Number.isFinite(X) || X <= 0 || X >= 1) {
    throw new EngineeringValidationError('Target fractional conversion X must lie strictly in (0, 1), e.g., 0.8 for 80%.');
  }

  const rateAt = (x: number) => {
    const cA = cA0 * (1 - x);
    if (order === 0) return k;
    if (order === 1) return k * cA;
    return k * cA * cA;
  };

  if (mode === 'batch') {
    const fA0_invRate = (x: number) => cA0 / Math.max(rateAt(x), 1e-18);
    const tBatch = integrateSimpson(fA0_invRate, 0, X, 120);
    const pM = makeMetric('t_batch', 'Batch Reaction Time t', tBatch, 's', { isPrimary: true, dimensionKey: 'time' });
    return {
      toolId: 'reactor_calculator',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: `Batch Reactor (Order ${order})`,
      formulaTitle: 'Isothermal Batch Design Equation',
      formulaLatex: 't = C_{A0}\\int_0^X \\frac{dX}{-r_A}',
      formulaPlain: 't = C_A0 ∫ dX / (−r_A)',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('cA_out', 'Final [A] (mol/L)', cA0 * (1 - X), 'mol/L', { alreadyInUnit: true, dimensionKey: 'concentration' }),
        makeMetric('t_min', 'Time (min)', tBatch, 'min', { dimensionKey: 'time' }),
      ],
      steps: [
        makeStep(1, 'Integrate Batch Design Equation', 'Simpson numerical integration (120 panels)', `Order ${order}, C_A0 = ${fmtEng(cA0)}, k = ${fmtEng(k)}, X = ${fmtEng(X)}.`, `t = ${pM.formatted}`),
      ],
      warnings: [],
      assumptions: ['Perfectly mixed constant-volume isothermal batch reactor.'],
      references: ['Fogler, H. S., Elements of Chemical Reaction Engineering (Ch. 2).'],
      timestamp: now,
    };
  }

  // cstr or pfr
  const v0 = assertPositive(toSI(Number(input.volFlow), input.flowUnit || 'L/s', 'Volumetric flow v₀'), 'v₀'); // m³/s
  const v0L = v0 * 1000; // L/s
  const FA0 = v0L * cA0; // mol/s
  const rExit = rateAt(X);
  const vCSTR_L = (FA0 * X) / rExit;
  const vPFR_L = integrateSimpson((x) => FA0 / Math.max(rateAt(x), 1e-18), 0, X, 120);

  const isCSTR = mode === 'cstr';
  const V_L = isCSTR ? vCSTR_L : vPFR_L;
  const tauS = V_L / v0L;

  // Levenspiel plot: F_A0 / (-r_A) vs X
  const xs: number[] = [];
  const ys: number[] = [];
  const xEnd = Math.min(0.95, Math.max(X * 1.15, X + 0.05));
  for (let i = 0; i <= 40; i++) {
    const xi = (xEnd * i) / 40;
    xs.push(Number(xi.toPrecision(3)));
    ys.push(FA0 / Math.max(rateAt(xi), 1e-12));
  }
  const chart: EngineeringChartData = {
    title: `Levenspiel Plot (${isCSTR ? 'CSTR Rectangle' : 'PFR Area Under Curve'})`,
    xLabel: 'Conversion X',
    xUnit: '',
    yLabel: 'F_A0 / (−r_A)',
    yUnit: 'L',
    traces: [{ id: 'lev', name: 'F_A0/(−r_A)', x: xs, y: ys, color: '#38BDF8', fill: 'tozeroy' }],
    keyPoints: [{ x: X, y: FA0 / rExit, label: `X=${X}`, color: '#FBBF24' }],
  };

  const pM = makeMetric('V', isCSTR ? 'CSTR Volume V' : 'PFR Volume V', V_L / 1000, 'L', { isPrimary: true, dimensionKey: 'volume' });
  return {
    toolId: 'reactor_calculator',
    discipline: 'chemical',
    modeId: mode,
    modeLabel: isCSTR ? `Ideal CSTR (Order ${order})` : `Ideal PFR (Order ${order})`,
    formulaTitle: isCSTR ? 'CSTR Design Equation' : 'PFR Design Equation',
    formulaLatex: isCSTR ? 'V=\\frac{F_{A0}X}{-r_A(X)},\\quad \\tau=\\frac{V}{v_0}' : 'V=F_{A0}\\int_0^X\\frac{dX}{-r_A},\\quad \\tau=\\frac{V}{v_0}',
    formulaPlain: isCSTR ? 'V = F_A0·X / (−r_A)' : 'V = F_A0 ∫ dX / (−r_A)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('tau', 'Space Time τ = V/v₀', tauS, 's', { dimensionKey: 'time' }),
      makeMetric('v_alt', isCSTR ? 'Compare PFR Volume' : 'Compare CSTR Volume', (isCSTR ? vPFR_L : vCSTR_L) / 1000, 'L', { dimensionKey: 'volume' }),
      makeMetric('FA0', 'Molar Feed F_A0', FA0, 'mol/s', { dimensionKey: 'molarFlow' }),
      makeMetric('cA_out', 'Exit [A] (mol/L)', cA0 * (1 - X), 'mol/L', { alreadyInUnit: true, dimensionKey: 'concentration' }),
    ],
    steps: [
      makeStep(1, 'Molar Feed Rate', 'F_A0 = v₀·C_A0', `Constant liquid density v₀ = ${fmtEng(v0L)} L/s.`, `F_A0 = ${fmtEng(FA0)} mol/s`),
      makeStep(2, isCSTR ? 'Evaluate CSTR Volume' : 'Integrate PFR Volume', isCSTR ? 'V = F_A0·X / (−r_A)' : 'Simpson numerical integral', `Compare: CSTR = ${fmtEng(vCSTR_L)} L vs PFR = ${fmtEng(vPFR_L)} L.`, `V = ${pM.formatted}, τ = ${fmtEng(tauS)} s`),
    ],
    warnings: [],
    assumptions: ['Isothermal, steady-state, constant volumetric flow rate (liquid phase or ε = 0).'],
    references: ['Fogler, H. S., Elements of Chemical Reaction Engineering (Ch. 2, 4).'],
    chart,
    timestamp: now,
  };
}
