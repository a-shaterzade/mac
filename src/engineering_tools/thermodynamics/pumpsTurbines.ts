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

export function calculatePumpsTurbines(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'pump');
  const now = new Date().toISOString();

  if (mode === 'pump' || mode === 'turbine') {
    const rho = assertPositive(toSI(Number(input.density), input.densityUnit || 'kg/m^3', 'Density ρ'), 'ρ');
    const Q = assertPositive(toSI(Number(input.flowRate), input.flowUnit || 'm^3/s', 'Flow rate Q'), 'Q');
    const H = assertPositive(toSI(Number(input.head), input.lengthUnit || 'm', 'Head H'), 'H');
    const etaPct = assertPositive(Number(input.efficiencyPct), 'Efficiency η (%)');
    if (etaPct > 100) throw new EngineeringValidationError('Efficiency η must be in (0, 100].');
    const eta = etaPct / 100;
    const pHyd = rho * CONSTANTS.G0 * Q * H;
    const isPump = mode === 'pump';
    const pShaft = isPump ? pHyd / eta : pHyd * eta;

    const pM = makeMetric('p_shaft', isPump ? 'Required Shaft Power P_in' : 'Turbine Shaft Power P_out', pShaft, 'kW', { isPrimary: true, dimensionKey: 'power' });
    return {
      toolId: 'pumps_turbines',
      discipline: 'thermodynamics',
      modeId: mode,
      modeLabel: isPump ? 'Centrifugal / Hydraulic Pump' : 'Hydraulic Turbine',
      formulaTitle: isPump ? 'Pump Power & Efficiency' : 'Turbine Output Power',
      formulaLatex: isPump ? 'P_h=\\rho g Q H,\\quad P_{\\text{in}}=\\frac{P_h}{\\eta}' : 'P_t=\\eta\\,\\rho g Q H',
      formulaPlain: isPump ? 'P_h = ρgQH ; P_in = P_h / η' : 'P_out = η·ρgQH',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('p_hyd', 'Hydraulic Power ρgQH', pHyd, 'kW', { dimensionKey: 'power' }),
        makeMetric('p_loss', 'Internal Power Loss', Math.abs(pShaft - pHyd), 'kW', { dimensionKey: 'power' }),
        makeMetric('dp', 'Equivalent ΔP = ρgH', rho * CONSTANTS.G0 * H, 'kPa', { dimensionKey: 'pressure' }),
      ],
      steps: [
        makeStep(1, 'Compute Hydraulic Power', 'P_h = ρ·g·Q·H', 'Ideal fluid energy transfer rate.', `P_h = ${fmtEng(pHyd / 1000)} kW`),
        makeStep(2, 'Apply Machine Efficiency', isPump ? 'P_in = P_h / η' : 'P_out = η · P_h', `Overall machine efficiency η = ${fmtEng(etaPct)}%.`, `P_shaft = ${pM.formatted}`),
      ],
      warnings: [],
      assumptions: ['Incompressible fluid, steady-state flow, overall efficiency includes hydraulic + mechanical losses.'],
      references: ['Çengel & Cimbala, Fluid Mechanics (Ch. 14).'],
      timestamp: now,
    };
  }

  // operating_point: H_pump = H0 - a*Q^2  vs  H_sys = H_static + k*Q^2
  const H0 = assertPositive(Number(input.hShutoff), 'Shutoff head H₀ (m)');
  const aPump = assertPositive(Number(input.pumpCoeffA), 'Pump curve coeff a (m/(m³/s)²)');
  const Hs = assertNonNegative(Number(input.hStatic), 'Static head H_s (m)');
  const kSys = assertNonNegative(Number(input.sysCoeffK), 'System loss coeff k (m/(m³/s)²)');

  if (H0 <= Hs) {
    throw new EngineeringValidationError('Pump shutoff head H₀ must exceed static head H_s to produce positive flow.');
  }
  const qOp = Math.sqrt((H0 - Hs) / (aPump + kSys));
  const hOp = H0 - aPump * qOp * qOp;
  const qMax = Math.sqrt(H0 / aPump);

  const qs: number[] = [];
  const hp: number[] = [];
  const hs: number[] = [];
  for (let i = 0; i <= 40; i++) {
    const q = (qMax * i) / 40;
    qs.push(Number(q.toPrecision(4)));
    hp.push(Math.max(0, H0 - aPump * q * q));
    hs.push(Hs + kSys * q * q);
  }
  const chart: EngineeringChartData = {
    title: 'Pump Curve vs. System Curve',
    xLabel: 'Flow Rate Q',
    xUnit: 'm³/s',
    yLabel: 'Head H',
    yUnit: 'm',
    traces: [
      { id: 'pump', name: 'Pump H_p(Q)', x: qs, y: hp, color: '#38BDF8' },
      { id: 'sys', name: 'System H_s(Q)', x: qs, y: hs, color: '#FBBF24' },
    ],
    keyPoints: [{ x: qOp, y: hOp, label: `Op (${fmtEng(qOp, 3)}, ${fmtEng(hOp, 3)} m)`, color: '#34D399' }],
  };

  const pM = makeMetric('q_op', 'Operating Flow Rate Q_op', qOp, 'm^3/s', { isPrimary: true, dimensionKey: 'flowRate' });
  return {
    toolId: 'pumps_turbines',
    discipline: 'thermodynamics',
    modeId: mode,
    modeLabel: 'Pump–System Operating Point',
    formulaTitle: 'Operating Point Intersection',
    formulaLatex: 'H_0 - aQ^2 = H_s + kQ^2 \\implies Q_{\\text{op}}=\\sqrt{\\frac{H_0-H_s}{a+k}}',
    formulaPlain: 'Q_op = √[(H₀ − H_s)/(a + k)]',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('h_op', 'Operating Head H_op', hOp, 'm', { dimensionKey: 'length' }),
      makeMetric('q_lps', 'Flow Rate (L/s)', qOp, 'L/s', { dimensionKey: 'flowRate' }),
    ],
    steps: [
      makeStep(1, 'Intersect Quadratic Curves', 'H_pump(Q) = H_sys(Q)', 'Find steady flow where pump head matches total system resistance.', `Q_op = ${pM.formatted}, H_op = ${fmtEng(hOp)} m`),
    ],
    warnings: [],
    assumptions: ['Parabolic pump performance fit H₀ − aQ² and turbulent system loss H_s + kQ².'],
    references: ['Çengel & Cimbala, Fluid Mechanics (Ch. 14).'],
    chart,
    timestamp: now,
  };
}
