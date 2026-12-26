import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateRefrigerationHVAC(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'vapor_compression');
  const now = new Date().toISOString();

  if (mode === 'vapor_compression') {
    const h1 = Number(input.h1); // evaporator out / compressor in (kJ/kg)
    const h2 = Number(input.h2); // compressor out (kJ/kg)
    const h3 = Number(input.h3); // condenser out / valve in (kJ/kg)
    if (!Number.isFinite(h1) || !Number.isFinite(h2) || !Number.isFinite(h3)) {
      throw new EngineeringValidationError('Enter valid enthalpies h₁, h₂, and h₃ (kJ/kg).');
    }
    const qL = h1 - h3; // h4 = h3 (isenthalpic expansion)
    const wIn = h2 - h1;
    const qH = h2 - h3;
    if (qL <= 0 || wIn <= 0) {
      throw new EngineeringValidationError('Cycle requires h₁ > h₃ (positive cooling) and h₂ > h₁ (positive compressor work).');
    }
    const copR = qL / wIn;
    const copHP = qH / wIn;
    const sec = [
      makeMetric('cop_hp', 'Heating COP_HP', copHP, '', { alreadyInUnit: true }),
      makeMetric('qL_spec', 'Specific Cooling q_L', qL, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
      makeMetric('w_spec', 'Compressor Work w_in', wIn, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
      makeMetric('qH_spec', 'Condenser Heat q_H', qH, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
    ];
    if (Number.isFinite(Number(input.massFlow)) && Number(input.massFlow) > 0) {
      const mDot = toSI(Number(input.massFlow), input.massFlowUnit || 'kg/s', 'Mass flow ṁ');
      const coolingKW = mDot * qL;
      sec.push(
        makeMetric('cool_kw', 'Cooling Capacity Q̇_L', coolingKW, 'kW', { alreadyInUnit: true, dimensionKey: 'power' }),
        makeMetric('cool_tr', 'Cooling Capacity (tons TR)', coolingKW / 3.51685, '', { alreadyInUnit: true }),
        makeMetric('win_kw', 'Compressor Power Ẇ_in', mDot * wIn, 'kW', { alreadyInUnit: true, dimensionKey: 'power' })
      );
    }
    const pM = makeMetric('cop_r', 'Cooling COP_R', copR, '', { isPrimary: true, alreadyInUnit: true });
    return {
      toolId: 'refrigeration_hvac',
      discipline: 'thermodynamics',
      modeId: mode,
      modeLabel: 'Vapor-Compression Refrigeration Cycle',
      formulaTitle: 'Refrigeration COP & Capacity',
      formulaLatex: 'COP_R = \\frac{h_1 - h_3}{h_2 - h_1}, \\quad COP_{HP} = \\frac{h_2 - h_3}{h_2 - h_1}',
      formulaPlain: 'COP_R = (h₁ − h₃) / (h₂ − h₁) ; h₄ = h₃',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [
        makeStep(1, 'Isenthalpic Throttling', 'h₄ = h₃', 'Expansion valve operates at constant enthalpy.', `q_L = ${fmtEng(qL)} kJ/kg, w_in = ${fmtEng(wIn)} kJ/kg`),
        makeStep(2, 'Coefficient of Performance', 'COP_R = q_L / w_in ; COP_HP = COP_R + 1', 'First-law heat rejection balance q_H = q_L + w_in.', `COP_R = ${fmtEng(copR)}, COP_HP = ${fmtEng(copHP)}`),
      ],
      warnings: [],
      assumptions: ['Steady-state vapor-compression loop with isenthalpic expansion (h₄ = h₃) and negligible line pressure drops.'],
      references: ['Çengel & Boles, Thermodynamics (Ch. 11).'],
      timestamp: now,
    };
  }

  // psychrometrics
  const TdbC = Number(input.tDryBulbC);
  const rhPct = Number(input.rhPct);
  const pKPa = Number.isFinite(Number(input.pressureKPa)) && Number(input.pressureKPa) > 0 ? Number(input.pressureKPa) : 101.325;
  if (!Number.isFinite(TdbC) || TdbC < -40 || TdbC > 60) {
    throw new EngineeringValidationError('Dry-bulb temperature must be between −40 °C and 60 °C for Magnus-Tetens accuracy.');
  }
  if (!Number.isFinite(rhPct) || rhPct <= 0 || rhPct > 100) {
    throw new EngineeringValidationError('Relative humidity must be in (0, 100]%.');
  }

  // Saturation vapor pressure (Alduchov-Eskridge Magnus-Tetens formula, kPa)
  const pSatKPa = 0.61094 * Math.exp((17.625 * TdbC) / (TdbC + 243.04));
  const pVapKPa = (rhPct / 100) * pSatKPa;
  const gamma = Math.log(rhPct / 100) + (17.625 * TdbC) / (TdbC + 243.04);
  const tDewC = (243.04 * gamma) / (17.625 - gamma);
  // Humidity ratio (kg_w / kg_da)
  const W = 0.621945 * (pVapKPa / Math.max(pKPa - pVapKPa, 1e-6));
  // Moist air specific enthalpy (kJ/kg dry air)
  const hMoist = 1.006 * TdbC + W * (2501 + 1.86 * TdbC);
  // Stull (2011) empirical wet-bulb approximation (°C)
  const tWetC =
    TdbC * Math.atan(0.151977 * Math.sqrt(rhPct + 8.313659)) +
    Math.atan(TdbC + rhPct) -
    Math.atan(rhPct - 1.676331) +
    0.00391838 * Math.pow(rhPct, 1.5) * Math.atan(0.023101 * rhPct) -
    4.686035;
  const vMoist = (0.287042 * (TdbC + 273.15) * (1 + 1.607858 * W)) / pKPa;

  const pM = makeMetric('W', 'Humidity Ratio ω (kg_w/kg_da)', W, '', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'refrigeration_hvac',
    discipline: 'thermodynamics',
    modeId: mode,
    modeLabel: 'Moist Air Psychrometrics',
    formulaTitle: 'Psychrometric State Properties',
    formulaLatex: '\\omega = 0.62195 \\frac{P_v}{P - P_v}, \\quad h = 1.006 T + \\omega(2501 + 1.86 T)',
    formulaPlain: 'ω = 0.622·P_v/(P−P_v) ; h = 1.006T + ω(2501 + 1.86T)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('t_dew', 'Dew Point T_dp (°C)', tDewC, '', { alreadyInUnit: true }),
      makeMetric('t_wet', 'Wet-Bulb T_wb (°C, ~approx)', tWetC, '', { alreadyInUnit: true }),
      makeMetric('h', 'Enthalpy h (kJ/kg_da)', hMoist, '', { alreadyInUnit: true }),
      makeMetric('pv', 'Vapor Pressure P_v (kPa)', pVapKPa, '', { alreadyInUnit: true }),
      makeMetric('psat', 'Sat. Pressure P_sat (kPa)', pSatKPa, '', { alreadyInUnit: true }),
      makeMetric('v', 'Specific Volume v (m³/kg_da)', vMoist, '', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Vapor & Dew-Point Pressure', 'Magnus-Tetens Formula', 'Alduchov-Eskridge (1996) correlation.', `P_sat = ${fmtEng(pSatKPa)} kPa, P_v = ${fmtEng(pVapKPa)} kPa, T_dp = ${fmtEng(tDewC)} °C`),
      makeStep(2, 'Humidity Ratio, Enthalpy & Wet-Bulb', 'ASHRAE Moist Air Relations', 'Stull (2011) empirical wet-bulb approx (±0.3 °C at 1 atm).', `ω = ${fmtEng(W)}, h = ${fmtEng(hMoist)} kJ/kg_da, T_wb ≈ ${fmtEng(tWetC)} °C`),
    ],
    warnings: Math.abs(pKPa - 101.325) > 5 ? ['Wet-bulb empirical formula (Stull 2011) is calibrated at P = 101.325 kPa sea level; verify at high altitude.'] : [],
    assumptions: ['APPROXIMATION: Magnus-Tetens saturation pressure and Stull (2011) wet-bulb empirical estimate.'],
    references: ['ASHRAE Handbook — Fundamentals (Ch. 1); Stull, R. (2011), J. Appl. Meteor. Climatol.'],
    timestamp: now,
  };
}
