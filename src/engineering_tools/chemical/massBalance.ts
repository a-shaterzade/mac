import { EngineeringCalculationResult } from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateMassBalance(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'mixer');
  const now = new Date().toISOString();

  if (mode === 'mixer') {
    const fU = input.massFlowUnit || 'kg/s';
    const m1 = assertNonNegative(toSI(Number(input.m1), fU, 'Stream 1 flow ṁ₁'), 'ṁ₁');
    const x1 = assertNonNegative(Number(input.x1), 'Stream 1 mass fraction x₁');
    const m2 = assertNonNegative(toSI(Number(input.m2), fU, 'Stream 2 flow ṁ₂'), 'ṁ₂');
    const x2 = assertNonNegative(Number(input.x2), 'Stream 2 mass fraction x₂');
    if (x1 > 1 || x2 > 1) throw new EngineeringValidationError('Mass fractions x₁, x₂ must be in [0, 1].');

    const mOut = m1 + m2;
    if (mOut <= 0) throw new EngineeringValidationError('Total outlet flow must be positive.');
    const xOut = (m1 * x1 + m2 * x2) / mOut;

    const pM = makeMetric('x_out', 'Outlet Mass Fraction x_out', xOut, '', { isPrimary: true, alreadyInUnit: true });
    return {
      toolId: 'mass_balance',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'Steady-State Two-Stream Mixer',
      formulaTitle: 'Steady Mass & Component Balance',
      formulaLatex: '\\dot{m}_3=\\dot{m}_1+\\dot{m}_2, \\quad x_3=\\frac{\\dot{m}_1 x_1+\\dot{m}_2 x_2}{\\dot{m}_3}',
      formulaPlain: 'ṁ_out = ṁ₁ + ṁ₂ ; x_out = (ṁ₁x₁ + ṁ₂x₂)/ṁ_out',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('m_out', 'Total Outlet Flow ṁ_out', mOut, fU, { dimensionKey: 'massFlow' }),
        makeMetric('comp_out', 'Component Mass Flow', mOut * xOut, fU, { dimensionKey: 'massFlow' }),
        makeMetric('x_pct', 'Outlet wt%', xOut * 100, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Overall & Component Balance', 'Accumulation = 0 (steady state)', 'Sum total and solute mass flows.', `ṁ_out = ${fmtEng(mOut)} kg/s, x_out = ${fmtEng(xOut)} (${fmtEng(xOut * 100)} wt%)`),
      ],
      warnings: [],
      assumptions: ['Steady-state adiabatic mixer with no chemical reaction.'],
      references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes (Ch. 4).'],
      timestamp: now,
    };
  }

  if (mode === 'separator') {
    const fU = input.massFlowUnit || 'kg/s';
    const mF = assertPositive(toSI(Number(input.mFeed), fU, 'Feed flow ṁ_F'), 'ṁ_F');
    const xF = Number(input.xFeed);
    const xD = Number(input.xOverhead);
    const xB = Number(input.xBottoms);
    if ([xF, xD, xB].some((x) => !Number.isFinite(x) || x < 0 || x > 1)) {
      throw new EngineeringValidationError('All mass fractions must be in [0, 1].');
    }
    if (Math.abs(xD - xB) < 1e-12) throw new EngineeringValidationError('Overhead and bottoms fractions cannot be equal.');
    const mD = (mF * (xF - xB)) / (xD - xB);
    const mB = mF - mD;
    if (mD < 0 || mB < 0) {
      throw new EngineeringValidationError('Feed composition x_F must lie strictly between bottoms x_B and overhead x_D.');
    }
    const recoveryPct = xF > 0 ? ((mD * xD) / (mF * xF)) * 100 : 0;

    const pM = makeMetric('mD', 'Overhead Product Flow ṁ_D', mD, fU, { isPrimary: true, dimensionKey: 'massFlow' });
    return {
      toolId: 'mass_balance',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'Binary Steady-State Separator',
      formulaTitle: 'Two-Product Separation Balance',
      formulaLatex: '\\dot{m}_D = \\dot{m}_F\\frac{x_F-x_B}{x_D-x_B}, \\quad \\dot{m}_B=\\dot{m}_F-\\dot{m}_D',
      formulaPlain: 'ṁ_D = ṁ_F·(x_F − x_B)/(x_D − x_B) ; ṁ_B = ṁ_F − ṁ_D',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('mB', 'Bottoms Flow ṁ_B', mB, fU, { dimensionKey: 'massFlow' }),
        makeMetric('rec', 'Overhead Recovery (%)', recoveryPct, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Solve Simultaneous Mass Balances', 'F = D + B ; F·x_F = D·x_D + B·x_B', 'Two-equation linear system.', `ṁ_D = ${pM.formatted}, ṁ_B = ${fmtEng(mB)} kg/s, Recovery = ${fmtEng(recoveryPct)}%`),
      ],
      warnings: [],
      assumptions: ['Steady-state binary split without reaction or accumulation.'],
      references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes (Ch. 4).'],
      timestamp: now,
    };
  }

  // unsteady_tank: dM/dt = m_in - m_out
  const m0 = assertNonNegative(Number(input.mInitial), 'Initial mass M₀ (kg)');
  const mIn = assertNonNegative(Number(input.mInRate), 'Inlet rate ṁ_in (kg/s)');
  const mOut = assertNonNegative(Number(input.mOutRate), 'Outlet rate ṁ_out (kg/s)');
  const t = assertNonNegative(toSI(Number(input.time), input.timeUnit || 's', 'Time t'), 'Time t');
  const dMdt = mIn - mOut;
  const mFinal = m0 + dMdt * t;
  const sec = [
    makeMetric('rate', 'Accumulation Rate dM/dt', dMdt, 'kg/s', { dimensionKey: 'massFlow' }),
  ];
  if (dMdt < 0) sec.push(makeMetric('t_empty', 'Time to Empty (s)', -m0 / dMdt, 's', { dimensionKey: 'time' }));
  const pM = makeMetric('m_t', 'Tank Mass M(t)', Math.max(0, mFinal), 'kg', { isPrimary: true, dimensionKey: 'mass' });
  return {
    toolId: 'mass_balance',
    discipline: 'chemical',
    modeId: mode,
    modeLabel: 'Unsteady Accumulation Tank',
    formulaTitle: 'Differential Mass Balance',
    formulaLatex: '\\frac{dM}{dt}=\\dot{m}_{\\text{in}}-\\dot{m}_{\\text{out}} \\implies M(t)=M_0+(\\dot{m}_{\\text{in}}-\\dot{m}_{\\text{out}})t',
    formulaPlain: 'M(t) = M₀ + (ṁ_in − ṁ_out)·t',
    primaryMetric: pM,
    secondaryMetrics: sec,
    steps: [
      makeStep(1, 'Integrate Constant-Rate Balance', 'dM/dt = ṁ_in − ṁ_out', 'Linear accumulation/depletion.', `M(${fmtEng(t)} s) = ${fmtEng(mFinal)} kg`),
    ],
    warnings: mFinal < 0 ? ['Tank emptied completely before time t; physical mass clamped to 0 kg.'] : [],
    assumptions: ['Constant inlet and outlet mass flow rates (no reaction).'],
    references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes (Ch. 10).'],
    timestamp: now,
  };
}
