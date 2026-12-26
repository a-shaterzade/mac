import { EngineeringCalculationResult, EngineeringChartData } from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateTransientCircuits(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'rc_charge');
  const now = new Date().toISOString();

  if (mode === 'rc_charge' || mode === 'rc_discharge') {
    const R = assertPositive(toSI(Number(input.resistance), input.resistanceUnit || 'Ω', 'Resistance R'), 'Resistance R');
    const C = assertPositive(toSI(Number(input.capacitance), input.capacitanceUnit || 'μF', 'Capacitance C'), 'Capacitance C');
    const V = assertPositive(toSI(Number(input.voltage), input.voltageUnit || 'V', 'Voltage V₀'), 'Voltage V₀');
    const tEval = Number.isFinite(Number(input.time)) && Number(input.time) >= 0 ? toSI(Number(input.time), input.timeUnit || 'ms', 'Time t') : R * C;
    const tau = R * C;

    const isCharge = mode === 'rc_charge';
    const vAtT = isCharge ? V * (1 - Math.exp(-tEval / tau)) : V * Math.exp(-tEval / tau);
    const iAtT = (V / R) * Math.exp(-tEval / tau) * (isCharge ? 1 : -1);
    const tMax = 5 * tau;
    const ts: number[] = [];
    const vs: number[] = [];
    for (let i = 0; i <= 50; i++) {
      const ti = (tMax * i) / 50;
      ts.push(Number((ti * 1000).toPrecision(4)));
      vs.push(isCharge ? V * (1 - Math.exp(-ti / tau)) : V * Math.exp(-ti / tau));
    }
    const chart: EngineeringChartData = {
      title: isCharge ? 'RC Capacitor Charging v_C(t)' : 'RC Capacitor Discharging v_C(t)',
      xLabel: 'Time t',
      xUnit: 'ms',
      yLabel: 'Capacitor Voltage v_C',
      yUnit: 'V',
      traces: [{ id: 'vc', name: 'v_C(t)', x: ts, y: vs, color: '#38BDF8', fill: 'tozeroy' }],
      keyPoints: [{ x: tau * 1000, y: isCharge ? 0.6321 * V : 0.3679 * V, label: `τ=${fmtEng(tau * 1000, 3)} ms`, color: '#FBBF24' }],
    };

    const pM = makeMetric('tau', 'Time Constant τ = R·C', tau, 's', { isPrimary: true, dimensionKey: 'time' });
    return {
      toolId: 'transient_circuits',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: isCharge ? 'RC Step Charging Response' : 'RC Natural Discharge Response',
      formulaTitle: 'First-Order RC Transient',
      formulaLatex: isCharge ? 'v_C(t)=V_0(1-e^{-t/\\tau}), \\quad \\tau=RC' : 'v_C(t)=V_0 e^{-t/\\tau}, \\quad \\tau=RC',
      formulaPlain: isCharge ? 'v_C(t) = V₀(1 − e^(−t/τ)) ; τ = RC' : 'v_C(t) = V₀·e^(−t/τ) ; τ = RC',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('vc_t', `v_C(t=${fmtEng(tEval)} s)`, vAtT, 'V', { dimensionKey: 'voltage' }),
        makeMetric('ic_t', `i_C(t=${fmtEng(tEval)} s)`, iAtT, 'A', { dimensionKey: 'current' }),
        makeMetric('t_settle', 'Settling Time (5τ)', 5 * tau, 's', { dimensionKey: 'time' }),
        makeMetric('energy', 'Stored Energy ½CV₀²', 0.5 * C * V * V, 'J', { dimensionKey: 'energy' }),
      ],
      steps: [
        makeStep(1, 'Compute Time Constant', 'τ = R × C', 'Characteristic exponential decay/rise period.', `τ = ${pM.formatted} (5τ ≈ ${fmtEng(5 * tau)} s)`),
        makeStep(2, 'Evaluate State at t', isCharge ? 'v_C = V₀(1−e^(−t/τ))' : 'v_C = V₀e^(−t/τ)', 'Exact first-order ODE solution.', `v_C = ${fmtEng(vAtT)} V, i_C = ${fmtEng(iAtT)} A`),
      ],
      warnings: [],
      assumptions: ['Ideal linear R and C; zero parasitic inductance or capacitor ESR.'],
      references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 7).'],
      chart,
      timestamp: now,
    };
  }

  if (mode === 'rl_step') {
    const R = assertPositive(toSI(Number(input.resistance), input.resistanceUnit || 'Ω', 'Resistance R'), 'Resistance R');
    const L = assertPositive(toSI(Number(input.inductance), input.inductanceUnit || 'mH', 'Inductance L'), 'Inductance L');
    const V = assertPositive(toSI(Number(input.voltage), input.voltageUnit || 'V', 'Step voltage V₀'), 'Step voltage V₀');
    const tEval = Number.isFinite(Number(input.time)) && Number(input.time) >= 0 ? toSI(Number(input.time), input.timeUnit || 'ms', 'Time t') : L / R;
    const tau = L / R;
    const iInf = V / R;
    const iAtT = iInf * (1 - Math.exp(-tEval / tau));
    const vLAtT = V * Math.exp(-tEval / tau);

    const ts: number[] = [];
    const is: number[] = [];
    for (let i = 0; i <= 50; i++) {
      const ti = (5 * tau * i) / 50;
      ts.push(Number((ti * 1000).toPrecision(4)));
      is.push(iInf * (1 - Math.exp(-ti / tau)));
    }

    const chart: EngineeringChartData = {
      title: 'RL Inductor Current i_L(t)',
      xLabel: 'Time t',
      xUnit: 'ms',
      yLabel: 'Current i_L',
      yUnit: 'A',
      traces: [{ id: 'il', name: 'i_L(t)', x: ts, y: is, color: '#34D399', fill: 'tozeroy' }],
    };

    const pM = makeMetric('tau', 'Time Constant τ = L/R', tau, 's', { isPrimary: true, dimensionKey: 'time' });
    return {
      toolId: 'transient_circuits',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: 'First-Order RL Step Response',
      formulaTitle: 'RL Current Rise',
      formulaLatex: 'i_L(t)=\\frac{V_0}{R}(1-e^{-t/\\tau}), \\quad \\tau=\\frac{L}{R}',
      formulaPlain: 'i_L(t) = (V₀/R)(1 − e^(−t/τ)) ; τ = L/R',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('i_inf', 'Steady Current V₀/R', iInf, 'A', { dimensionKey: 'current' }),
        makeMetric('i_t', 'i_L(t)', iAtT, 'A', { dimensionKey: 'current' }),
        makeMetric('vl_t', 'v_L(t)', vLAtT, 'V', { dimensionKey: 'voltage' }),
        makeMetric('E_mag', 'Steady Energy ½LI∞²', 0.5 * L * iInf * iInf, 'J', { dimensionKey: 'energy' }),
      ],
      steps: [
        makeStep(1, 'Time Constant τ = L/R', 'First-order RL circuit', '63.2% of steady-state current reached at t = τ.', `τ = ${pM.formatted}, I_∞ = ${fmtEng(iInf)} A`),
      ],
      warnings: [],
      assumptions: ['Zero initial inductor current i_L(0⁻) = 0.'],
      references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 7).'],
      chart,
      timestamp: now,
    };
  }

  // rlc_step (series RLC natural & forced step response)
  const R = assertNonNegative(toSI(Number(input.resistance), input.resistanceUnit || 'Ω', 'Resistance R'), 'Resistance R');
  const L = assertPositive(toSI(Number(input.inductance), input.inductanceUnit || 'mH', 'Inductance L'), 'Inductance L');
  const C = assertPositive(toSI(Number(input.capacitance), input.capacitanceUnit || 'μF', 'Capacitance C'), 'Capacitance C');
  const V = assertPositive(toSI(Number(input.voltage), input.voltageUnit || 'V', 'Step voltage V₀'), 'Step voltage V₀');

  const alpha = R / (2 * L);
  const w0 = 1 / Math.sqrt(L * C);
  const zeta = alpha / w0;
  const damping = Math.abs(zeta - 1) < 1e-3 ? 'Critically Damped' : zeta > 1 ? 'Overdamped' : 'Underdamped';

  const tMax = zeta < 1 ? Math.min(8 / Math.max(alpha, w0 * 0.05), 12 * Math.PI / Math.max(w0, 1e-3)) : 10 / Math.max(alpha - Math.sqrt(Math.max(0, alpha * alpha - w0 * w0)), w0 * 0.1);
  const ts: number[] = [];
  const vs: number[] = [];
  const steps = 80;
  for (let i = 0; i <= steps; i++) {
    const t = (tMax * i) / steps;
    let vc = V;
    if (zeta > 1 + 1e-3) {
      const sd = Math.sqrt(alpha * alpha - w0 * w0);
      const s1 = -alpha + sd;
      const s2 = -alpha - sd;
      const A1 = (V * s2) / (s1 - s2);
      const A2 = (-V * s1) / (s1 - s2);
      vc = V + A1 * Math.exp(s1 * t) + A2 * Math.exp(s2 * t);
    } else if (zeta < 1 - 1e-3) {
      const wd = Math.sqrt(w0 * w0 - alpha * alpha);
      vc = V * (1 - Math.exp(-alpha * t) * (Math.cos(wd * t) + (alpha / wd) * Math.sin(wd * t)));
    } else {
      vc = V * (1 - Math.exp(-alpha * t) * (1 + alpha * t));
    }
    ts.push(Number((t * 1000).toPrecision(4)));
    vs.push(vc);
  }

  const overshootPct = zeta < 1 ? 100 * Math.exp((-zeta * Math.PI) / Math.sqrt(1 - zeta * zeta)) : 0;
  const chart: EngineeringChartData = {
    title: `Series RLC Step Response (${damping})`,
    xLabel: 'Time t',
    xUnit: 'ms',
    yLabel: 'Capacitor Voltage v_C',
    yUnit: 'V',
    traces: [{ id: 'vc', name: 'v_C(t)', x: ts, y: vs, color: '#FBBF24' }],
  };

  const pM = makeMetric('zeta', `Damping Ratio ζ (${damping})`, zeta, '', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'transient_circuits',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: `Series RLC Step (${damping})`,
    formulaTitle: 'Second-Order Series RLC Response',
    formulaLatex: '\\alpha=\\frac{R}{2L}, \\quad \\omega_0=\\frac{1}{\\sqrt{LC}}, \\quad \\zeta=\\frac{\\alpha}{\\omega_0}',
    formulaPlain: 'α = R/(2L) ; ω₀ = 1/√(LC) ; ζ = α/ω₀',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('w0', 'Natural Freq ω₀ (rad/s)', w0, '', { alreadyInUnit: true }),
      makeMetric('f0', 'Resonance f₀', w0 / (2 * Math.PI), 'Hz', { dimensionKey: 'frequency' }),
      makeMetric('alpha', 'Neper Freq α (Np/s)', alpha, '', { alreadyInUnit: true }),
      makeMetric('os', 'Peak Overshoot (%)', overshootPct, '', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Characteristic Parameters', 'α = R/(2L) ; ω₀ = 1/√(LC)', 'Classify natural damping regime from ζ = α/ω₀.', `ζ = ${fmtEng(zeta)} → ${damping}`),
      makeStep(2, 'Step Response', 'v_C(0) = 0, i(0) = 0', 'Generated exact natural + forced capacitor voltage curve.', `f₀ = ${fmtEng(w0 / (2 * Math.PI))} Hz, Overshoot = ${fmtEng(overshootPct)}%`),
    ],
    warnings: [],
    assumptions: ['Zero initial capacitor voltage and inductor current; ideal linear R, L, C.'],
    references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 8).'],
    chart,
    timestamp: now,
  };
}
