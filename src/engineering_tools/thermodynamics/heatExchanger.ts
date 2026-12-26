import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateHeatExchanger(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'lmtd_counter');
  const now = new Date().toISOString();

  if (mode === 'lmtd_counter' || mode === 'lmtd_parallel') {
    const tU = input.tempUnit || '°C';
    const Th_in = toSI(Number(input.thIn), tU, 'Hot inlet T_h,in');
    const Th_out = toSI(Number(input.thOut), tU, 'Hot outlet T_h,out');
    const Tc_in = toSI(Number(input.tcIn), tU, 'Cold inlet T_c,in');
    const Tc_out = toSI(Number(input.tcOut), tU, 'Cold outlet T_c,out');
    const Q = assertPositive(toSI(Number(input.heatDuty), input.powerUnit || 'kW', 'Heat duty Q̇'), 'Q̇');
    const U = assertPositive(Number(input.overallU), 'Overall U (W/m²·K)');

    const isCounter = mode === 'lmtd_counter';
    const dT1 = isCounter ? Th_in - Tc_out : Th_in - Tc_in;
    const dT2 = isCounter ? Th_out - Tc_in : Th_out - Tc_out;
    if (dT1 <= 0 || dT2 <= 0) {
      throw new EngineeringValidationError(
        `Thermodynamic temperature cross violation (ΔT₁ = ${fmtEng(dT1)} K, ΔT₂ = ${fmtEng(dT2)} K). Both terminal ΔT values must be positive for ${isCounter ? 'counter-flow' : 'parallel-flow'}.`
      );
    }
    const lmtd = Math.abs(dT1 - dT2) < 1e-6 ? 0.5 * (dT1 + dT2) : (dT1 - dT2) / Math.log(dT1 / dT2);
    const area = Q / (U * lmtd);

    const pM = makeMetric('area', 'Required Surface Area A', area, 'm^2', { isPrimary: true, dimensionKey: 'area' });
    return {
      toolId: 'heat_exchanger',
      discipline: 'thermodynamics',
      modeId: mode,
      modeLabel: isCounter ? 'LMTD Method (Counter-Flow)' : 'LMTD Method (Parallel-Flow)',
      formulaTitle: 'Heat Exchanger LMTD Sizing',
      formulaLatex: '\\text{LMTD}=\\frac{\\Delta T_1-\\Delta T_2}{\\ln(\\Delta T_1/\\Delta T_2)}, \\quad A=\\frac{\\dot{Q}}{U\\cdot\\text{LMTD}}',
      formulaPlain: 'Q̇ = U·A·LMTD → A = Q̇/(U·LMTD)',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('lmtd', 'Log-Mean ΔT (K)', lmtd, '', { alreadyInUnit: true }),
        makeMetric('dt1', 'ΔT₁ (K)', dT1, '', { alreadyInUnit: true }),
        makeMetric('dt2', 'ΔT₂ (K)', dT2, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Terminal Temperature Differences', isCounter ? 'ΔT₁ = T_h,in−T_c,out ; ΔT₂ = T_h,out−T_c,in' : 'ΔT₁ = T_h,in−T_c,in ; ΔT₂ = T_h,out−T_c,out', 'Verify both ΔT > 0.', `ΔT₁ = ${fmtEng(dT1)} K, ΔT₂ = ${fmtEng(dT2)} K`),
        makeStep(2, 'LMTD & Heat Transfer Area', 'A = Q̇ / (U·LMTD)', 'Correction factor F = 1 for pure single-pass counter/parallel flow.', `LMTD = ${fmtEng(lmtd)} K, A = ${pM.formatted}`),
      ],
      warnings: [],
      assumptions: ['Single-pass pure concentric flow (F = 1), steady state, adiabatic shell, constant U.'],
      references: ['Incropera, DeWitt, Bergman & Lavine, Fundamentals of Heat and Mass Transfer (Ch. 11).'],
      timestamp: now,
    };
  }

  // ntu_counter or ntu_parallel
  const Ch = assertPositive(toSI(Number(input.cHot), input.cRateUnit || 'kW/K', 'Hot capacity rate C_h'), 'C_h');
  const Cc = assertPositive(toSI(Number(input.cCold), input.cRateUnit || 'kW/K', 'Cold capacity rate C_c'), 'C_c');
  const U = assertPositive(Number(input.overallU), 'Overall U (W/m²·K)');
  const A = assertPositive(toSI(Number(input.area), input.areaUnit || 'm^2', 'Surface Area A'), 'A');
  const Th_in = toSI(Number(input.thIn), input.tempUnit || '°C', 'Hot inlet T_h,in');
  const Tc_in = toSI(Number(input.tcIn), input.tempUnit || '°C', 'Cold inlet T_c,in');

  const Cmin = Math.min(Ch, Cc);
  const Cmax = Math.max(Ch, Cc);
  const Cr = Cmin / Cmax;
  const NTU = (U * A) / Cmin;
  const isCounter = mode === 'ntu_counter';
  let eps = 0;
  if (Cr < 1e-6) {
    eps = 1 - Math.exp(-NTU);
  } else if (isCounter) {
    eps = Math.abs(Cr - 1) < 1e-6 ? NTU / (1 + NTU) : (1 - Math.exp(-NTU * (1 - Cr))) / (1 - Cr * Math.exp(-NTU * (1 - Cr)));
  } else {
    eps = (1 - Math.exp(-NTU * (1 + Cr))) / (1 + Cr);
  }
  const qMax = Cmin * (Th_in - Tc_in);
  const Q = eps * qMax;
  const Th_out = Th_in - Q / Ch;
  const Tc_out = Tc_in + Q / Cc;

  const pM = makeMetric('Q', 'Actual Heat Transfer Q̇', Q, 'kW', { isPrimary: true, dimensionKey: 'power' });
  return {
    toolId: 'heat_exchanger',
    discipline: 'thermodynamics',
    modeId: mode,
    modeLabel: isCounter ? 'ε-NTU Method (Counter-Flow)' : 'ε-NTU Method (Parallel-Flow)',
    formulaTitle: 'Effectiveness-NTU Analysis',
    formulaLatex: '\\text{NTU}=\\frac{UA}{C_{\\min}}, \\quad C_r=\\frac{C_{\\min}}{C_{\\max}}, \\quad \\dot{Q}=\\varepsilon\\, C_{\\min}(T_{h,i}-T_{c,i})',
    formulaPlain: 'Q̇ = ε · C_min · (T_h,in − T_c,in)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('eps', 'Effectiveness ε (%)', eps * 100, '', { alreadyInUnit: true }),
      makeMetric('ntu', 'NTU', NTU, '', { alreadyInUnit: true }),
      makeMetric('cr', 'Capacity Ratio C_r', Cr, '', { alreadyInUnit: true }),
      makeMetric('th_out', 'Hot Outlet T_h,out', Th_out, input.tempUnit || '°C', { dimensionKey: 'temperature' }),
      makeMetric('tc_out', 'Cold Outlet T_c,out', Tc_out, input.tempUnit || '°C', { dimensionKey: 'temperature' }),
    ],
    steps: [
      makeStep(1, 'Compute C_min, C_r & NTU', 'NTU = UA / C_min', 'Dimensionless heat exchanger size.', `NTU = ${fmtEng(NTU)}, C_r = ${fmtEng(Cr)}`),
      makeStep(2, 'Effectiveness & Duty', 'Q̇ = ε · Q̇_max', 'Exact closed-form effectiveness correlation.', `ε = ${fmtEng(eps * 100)}%, Q̇ = ${pM.formatted}`),
    ],
    warnings: [],
    assumptions: ['Steady single-pass flow, constant U and specific heats, zero shell heat loss.'],
    references: ['Incropera & DeWitt, Fundamentals of Heat and Mass Transfer (Ch. 11).'],
    timestamp: now,
  };
}
