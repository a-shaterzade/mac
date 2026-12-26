import { EngineeringCalculationResult } from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateEnergyBalance(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'sensible_heat');
  const now = new Date().toISOString();

  if (mode === 'sensible_heat') {
    const mDot = assertPositive(toSI(Number(input.massFlow), input.massFlowUnit || 'kg/s', 'Mass flow ṁ'), 'ṁ');
    const cp = assertPositive(toSI(Number(input.cp), input.cpUnit || 'kJ/(kg*K)', 'Specific heat c_p'), 'c_p');
    const tIn = toSI(Number(input.tIn), input.tempUnit || '°C', 'Inlet temp T_in');
    const tOut = toSI(Number(input.tOut), input.tempUnit || '°C', 'Outlet temp T_out');
    const wShaft = Number.isFinite(Number(input.shaftWorkKW)) ? Number(input.shaftWorkKW) * 1000 : 0;

    const dH = mDot * cp * (tOut - tIn); // W
    const qDot = dH + wShaft; // First law open system: Q - W_s = dH (W_s positive by system)

    const pM = makeMetric('q_dot', 'Required Heat Duty Q̇', qDot, 'kW', { isPrimary: true, dimensionKey: 'power' });
    return {
      toolId: 'energy_balance',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'Open-System Sensible Energy Balance',
      formulaTitle: 'Steady Flow Energy Balance',
      formulaLatex: '\\dot{Q} - \\dot{W}_s = \\dot{m}\\,c_p\\,(T_{\\text{out}} - T_{\\text{in}})',
      formulaPlain: 'Q̇ = ṁ·c_p·(T_out − T_in) + Ẇ_s',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('dH', 'Enthalpy Change ΔḢ', dH, 'kW', { dimensionKey: 'power' }),
        makeMetric('dT', 'Temperature Change ΔT', tOut - tIn, 'K', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Compute Sensible Enthalpy Rate', 'ΔḢ = ṁ·c_p·ΔT', 'Constant average c_p assumed over ΔT.', `ΔḢ = ${fmtEng(dH / 1000)} kW, Q̇ = ${pM.formatted}`),
      ],
      warnings: [],
      assumptions: ['Single-phase steady flow; ΔKE ≈ 0, ΔPE ≈ 0; constant c_p.'],
      references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes (Ch. 7–8).'],
      timestamp: now,
    };
  }

  if (mode === 'phase_change') {
    const m = assertPositive(toSI(Number(input.mass), input.massUnit || 'kg', 'Mass m'), 'm');
    const cp = assertNonNegative(toSI(Number(input.cp), input.cpUnit || 'kJ/(kg*K)', 'Specific heat c_p'), 'c_p');
    const dT = Number.isFinite(Number(input.deltaT)) ? Number(input.deltaT) : 0;
    const dHlat = assertPositive(toSI(Number(input.latentHeat), input.energySpecUnit || 'kJ/kg', 'Latent heat ΔH_vap/fus'), 'ΔH_lat');
    const qSens = m * cp * dT;
    const qLat = m * dHlat;
    const qTot = qSens + qLat;
    const pM = makeMetric('q_tot', 'Total Heat Required Q', qTot, 'kJ', { isPrimary: true, dimensionKey: 'energy' });
    return {
      toolId: 'energy_balance',
      discipline: 'chemical',
      modeId: mode,
      modeLabel: 'Sensible + Latent Phase Change',
      formulaTitle: 'Total Process Heat Load',
      formulaLatex: 'Q = m c_p \\Delta T + m \\Delta H_{\\text{lat}}',
      formulaPlain: 'Q = m·c_p·ΔT + m·ΔH_lat',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('q_sens', 'Sensible Heat m·c_p·ΔT', qSens, 'kJ', { dimensionKey: 'energy' }),
        makeMetric('q_lat', 'Latent Heat m·ΔH_lat', qLat, 'kJ', { dimensionKey: 'energy' }),
      ],
      steps: [
        makeStep(1, 'Combine Sensible & Latent Terms', 'Q = Q_sens + Q_lat', 'Add phase change enthalpy.', `Q_sens = ${fmtEng(qSens / 1000)} kJ, Q_lat = ${fmtEng(qLat / 1000)} kJ, Total = ${pM.formatted}`),
      ],
      warnings: [],
      assumptions: ['Constant pressure process, single pure component phase transition.'],
      references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes (Ch. 8).'],
      timestamp: now,
    };
  }

  // adiabatic_mix
  const m1 = assertPositive(Number(input.m1), 'Stream 1 mass/flow m₁');
  const cp1 = assertPositive(Number(input.cp1), 'c_p1 (kJ/kg·K)');
  const t1 = Number(input.t1);
  const m2 = assertPositive(Number(input.m2), 'Stream 2 mass/flow m₂');
  const cp2 = assertPositive(Number(input.cp2), 'c_p2 (kJ/kg·K)');
  const t2 = Number(input.t2);
  const tMix = (m1 * cp1 * t1 + m2 * cp2 * t2) / (m1 * cp1 + m2 * cp2);
  const mixUnit = input.tempUnit || '°C';
  const pM = makeMetric('t_mix', 'Adiabatic Mixture Temp T_mix', tMix, mixUnit, { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'energy_balance',
    discipline: 'chemical',
    modeId: mode,
    modeLabel: 'Adiabatic Two-Stream Mixing',
    formulaTitle: 'Thermal Equilibrium Temperature',
    formulaLatex: 'T_{\\text{mix}}=\\frac{m_1 c_{p1} T_1 + m_2 c_{p2} T_2}{m_1 c_{p1} + m_2 c_{p2}}',
    formulaPlain: 'T_mix = (m₁c_p1T₁ + m₂c_p2T₂) / (m₁c_p1 + m₂c_p2)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('m_tot', 'Combined Mass/Flow', m1 + m2, '', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Weighted Heat Capacity Average', 'Σm_i c_p,i (T_mix − T_i) = 0', 'Zero heat loss to surroundings.', `T_mix = ${fmtEng(tMix)} (same temperature unit as T₁, T₂)`),
    ],
    warnings: [],
    assumptions: ['Zero heat of mixing, adiabatic vessel, no phase change.'],
    references: ['Felder, Rousseau & Bullard, Elementary Principles of Chemical Processes (Ch. 8).'],
    timestamp: now,
  };
}
