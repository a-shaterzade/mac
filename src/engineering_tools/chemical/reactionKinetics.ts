import { CONSTANTS } from '../shared/engineeringCore';
import { EngineeringCalculationResult, EngineeringChartData } from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateReactionKinetics(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'first_order');
  const now = new Date().toISOString();

  if (mode === 'arrhenius') {
    const A = assertPositive(Number(input.preExpA), 'Pre-exponential factor A');
    const EaKJ = assertPositive(Number(input.eaKJPerMol), 'Activation energy E_a (kJ/mol)');
    const T = toSI(Number(input.temperature), input.tempUnit || 'K', 'Temperature T');
    if (T <= 0) throw new EngineeringValidationError('Temperature must exceed 0 K.');
    const Ea = EaKJ * 1000;
    const fmtSci = (val: number): string => {
      if (val === 0) return '0';
      const abs = Math.abs(val);
      if (abs < 1e-4 || abs >= 1e6) return val.toExponential(4).replace(/\.?0+e/, 'e');
      return fmtEng(val);
    };
    const boltzmann = Math.exp(-Ea / (CONSTANTS.R_GAS * T));
    const k = A * boltzmann;
    const boltzMetric = makeMetric('exp_term', 'Boltzmann Factor e^(−Ea/RT)', boltzmann, '', { alreadyInUnit: true });
    boltzMetric.formatted = fmtSci(boltzmann);
    const sec = [
      makeMetric('t_k', 'Temperature (K)', T, 'K', { alreadyInUnit: true, dimensionKey: 'temperature' }),
      boltzMetric,
    ];
    if (Number.isFinite(Number(input.t2)) && Number(input.t2) > 0) {
      const T2 = toSI(Number(input.t2), input.tempUnit || 'K', 'Second temperature T₂');
      const k2 = A * Math.exp(-Ea / (CONSTANTS.R_GAS * T2));
      const k2M = makeMetric('k2', 'Rate Constant k(T₂)', k2, '', { alreadyInUnit: true });
      k2M.formatted = fmtSci(k2);
      const ratioM = makeMetric('ratio', 'Ratio k(T₂)/k(T₁)', k > 0 ? k2 / k : Infinity, '', { alreadyInUnit: true });
      ratioM.formatted = k > 0 ? fmtSci(k2 / k) : '∞';
      sec.push(k2M, ratioM);
    }
    const pM = makeMetric('k', 'Rate Constant k(T)', k, '', { isPrimary: true, alreadyInUnit: true });
    pM.formatted = fmtSci(k);
    return {
      toolId: 'reaction_kinetics',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'Arrhenius Temperature Dependence',
      formulaTitle: 'Arrhenius Equation',
      formulaLatex: 'k(T) = A\\exp\\left(-\\frac{E_a}{R T}\\right)',
      formulaPlain: 'k(T) = A · e^(−E_a / RT)',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [
        makeStep(1, 'Evaluate Exponential Factor', 'R = 8.31446 J/(mol·K)', 'Compute k at absolute temperature T.', `k(${fmtEng(T)} K) = ${fmtEng(k)}`),
      ],
      warnings: [],
      assumptions: ['Temperature-independent E_a and pre-exponential factor A over interval.'],
      references: ['Fogler, H. S., Elements of Chemical Reaction Engineering (Ch. 3).'],
      timestamp: now,
    };
  }

  // 0th, 1st, 2nd order integrated rate law
  const A0 = assertPositive(Number(input.cA0), 'Initial concentration [A]₀ (mol/L)');
  const k = assertPositive(Number(input.kRate), 'Rate constant k');
  const t = assertNonNegative(toSI(Number(input.time), input.timeUnit || 's', 'Time t'), 'Time t');

  let cAt = 0;
  let tHalf = 0;
  let rate0 = 0;
  let rateT = 0;
  let orderLabel = '1st Order';
  let latex = '[A](t)=[A]_0 e^{-kt},\\; t_{1/2}=\\frac{\\ln 2}{k}';

  const evalC = (ti: number) => {
    if (mode === 'zero_order') return Math.max(0, A0 - k * ti);
    if (mode === 'second_order') return A0 / (1 + k * A0 * ti);
    return A0 * Math.exp(-k * ti);
  };

  if (mode === 'zero_order') {
    orderLabel = '0th Order';
    cAt = evalC(t);
    tHalf = A0 / (2 * k);
    rate0 = k;
    rateT = cAt > 0 ? k : 0;
    latex = '[A](t)=[A]_0-kt,\\; t_{1/2}=\\frac{[A]_0}{2k}';
  } else if (mode === 'second_order') {
    orderLabel = '2nd Order';
    cAt = evalC(t);
    tHalf = 1 / (k * A0);
    rate0 = k * A0 * A0;
    rateT = k * cAt * cAt;
    latex = '\\frac{1}{[A](t)}=\\frac{1}{[A]_0}+kt,\\; t_{1/2}=\\frac{1}{k[A]_0}';
  } else {
    cAt = evalC(t);
    tHalf = Math.LN2 / k;
    rate0 = k * A0;
    rateT = k * cAt;
  }

  const tMax = Math.max(t, tHalf * 4, 1e-6);
  const ts: number[] = [];
  const cs: number[] = [];
  for (let i = 0; i <= 50; i++) {
    const ti = (tMax * i) / 50;
    ts.push(Number(ti.toPrecision(4)));
    cs.push(evalC(ti));
  }
  const chart: EngineeringChartData = {
    title: `${orderLabel} Concentration Decay [A](t)`,
    xLabel: 'Time t',
    xUnit: 's',
    yLabel: 'Concentration [A]',
    yUnit: 'mol/L',
    traces: [{ id: 'ca', name: '[A](t)', x: ts, y: cs, color: '#22D3EE', fill: 'tozeroy' }],
    keyPoints: [{ x: tHalf, y: A0 / 2, label: `t½=${fmtEng(tHalf, 3)} s`, color: '#FBBF24' }],
  };

  const convPct = ((A0 - cAt) / A0) * 100;
  const pM = makeMetric('cAt', 'Concentration [A](t)', cAt, 'mol/L', { isPrimary: true, alreadyInUnit: true, dimensionKey: 'concentration' });
  return {
    toolId: 'reaction_kinetics',
    discipline: 'chemical',
    modeId: mode,
    modeLabel: `${orderLabel} Integrated Rate Law`,
    formulaTitle: `${orderLabel} Kinetics`,
    formulaLatex: latex,
    formulaPlain: `${orderLabel}: [A]₀=${fmtEng(A0)}, k=${fmtEng(k)}, t=${fmtEng(t)} s`,
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('t_half', 'Half-Life t₁/₂', tHalf, 's', { dimensionKey: 'time' }),
      makeMetric('conv', 'Conversion X (%)', convPct, '', { alreadyInUnit: true }),
      makeMetric('r0', 'Initial Rate r₀', rate0, '', { alreadyInUnit: true }),
      makeMetric('rt', 'Rate at t, r(t)', rateT, '', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, `Integrate ${orderLabel} Rate Law`, `t₁/₂ = ${fmtEng(tHalf)} s`, 'Constant-volume isothermal batch kinetics.', `[A](${fmtEng(t)} s) = ${pM.formatted}, X = ${fmtEng(convPct)}%`),
    ],
    warnings: [],
    assumptions: ['Isothermal constant-volume reactor; irreversible reaction A → Products.'],
    references: ['Fogler, H. S., Elements of Chemical Reaction Engineering (Ch. 3).'],
    chart,
    timestamp: now,
  };
}
