import { EngineeringCalculationResult, EngineeringStep } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';
import { UNIVERSAL_GAS_CONSTANT_R } from './gasLaws';

export interface SubstanceThermoRecord {
  id: string;
  name: string;
  formula: string;
  phaseModel: 'ideal_gas' | 'incompressible_liquid';
  molarMassKgPerMol: number; // kg/mol
  cpSI: number; // J/(kg·K) at 300 K
  cvSI: number; // J/(kg·K) at 300 K
  gamma: number;
  rhoRef?: number; // kg/m³ (for incompressible liquid)
  validTMinK: number;
  validTMaxK: number;
  validPMaxPa: number;
  source: string;
}

export const THERMO_SUBSTANCES: SubstanceThermoRecord[] = [
  {
    id: 'air',
    name: 'Air (Dry)',
    formula: 'N₂/O₂ mixture',
    phaseModel: 'ideal_gas',
    molarMassKgPerMol: 0.02897,
    cpSI: 1005,
    cvSI: 718,
    gamma: 1.4,
    validTMinK: 200,
    validTMaxK: 800,
    validPMaxPa: 2e6,
    source: 'Çengel & Boles Table A-2a (Ideal Gas at 300 K)',
  },
  {
    id: 'nitrogen',
    name: 'Nitrogen (N₂)',
    formula: 'N₂',
    phaseModel: 'ideal_gas',
    molarMassKgPerMol: 0.028013,
    cpSI: 1039,
    cvSI: 743,
    gamma: 1.4,
    validTMinK: 200,
    validTMaxK: 800,
    validPMaxPa: 2e6,
    source: 'NIST Chemistry WebBook / Çengel Table A-2a (300 K)',
  },
  {
    id: 'oxygen',
    name: 'Oxygen (O₂)',
    formula: 'O₂',
    phaseModel: 'ideal_gas',
    molarMassKgPerMol: 0.031999,
    cpSI: 918,
    cvSI: 658,
    gamma: 1.395,
    validTMinK: 200,
    validTMaxK: 800,
    validPMaxPa: 2e6,
    source: 'Çengel & Boles Table A-2a (300 K)',
  },
  {
    id: 'co2',
    name: 'Carbon Dioxide (CO₂)',
    formula: 'CO₂',
    phaseModel: 'ideal_gas',
    molarMassKgPerMol: 0.04401,
    cpSI: 846,
    cvSI: 657,
    gamma: 1.289,
    validTMinK: 240,
    validTMaxK: 600,
    validPMaxPa: 1e6,
    source: 'Çengel & Boles Table A-2a (300 K; cp varies noticeably above 500 K)',
  },
  {
    id: 'helium',
    name: 'Helium (He)',
    formula: 'He',
    phaseModel: 'ideal_gas',
    molarMassKgPerMol: 0.0040026,
    cpSI: 5192.6,
    cvSI: 3115.6,
    gamma: 1.667,
    validTMinK: 100,
    validTMaxK: 1500,
    validPMaxPa: 5e6,
    source: 'NIST / Monatomic Ideal Gas (300 K)',
  },
  {
    id: 'argon',
    name: 'Argon (Ar)',
    formula: 'Ar',
    phaseModel: 'ideal_gas',
    molarMassKgPerMol: 0.039948,
    cpSI: 520.3,
    cvSI: 312.2,
    gamma: 1.667,
    validTMinK: 150,
    validTMaxK: 1500,
    validPMaxPa: 3e6,
    source: 'NIST / Monatomic Ideal Gas (300 K)',
  },
  {
    id: 'hydrogen',
    name: 'Hydrogen (H₂)',
    formula: 'H₂',
    phaseModel: 'ideal_gas',
    molarMassKgPerMol: 0.002016,
    cpSI: 14307,
    cvSI: 10183,
    gamma: 1.405,
    validTMinK: 250,
    validTMaxK: 700,
    validPMaxPa: 2e6,
    source: 'Çengel & Boles Table A-2a (300 K)',
  },
  {
    id: 'water_liquid',
    name: 'Liquid Water (Compressed/Ambient)',
    formula: 'H₂O (l)',
    phaseModel: 'incompressible_liquid',
    molarMassKgPerMol: 0.018015,
    cpSI: 4184,
    cvSI: 4184,
    gamma: 1.0,
    rhoRef: 997.0,
    validTMinK: 274,
    validTMaxK: 365,
    validPMaxPa: 5e6,
    source: 'NIST Water Reference at 298.15 K, 101.325 kPa (Incompressible Liquid Approx.)',
  },
];

export interface ThermoPropertiesInput {
  substanceId: string; // substance ID or 'custom'
  pressure: number;
  pressureUnit: string;
  temperature: number;
  tempUnit: string;
  // Custom substance fields (when substanceId === 'custom')
  customName?: string;
  customMolarMassGPerMol?: number;
  customCpKJPerKgK?: number;
}

const T_REF_K = 298.15; // 25 °C
const P_REF_PA = 101325; // 1 atm

export function calculateThermoProperties(input: ThermoPropertiesInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  const pU = input.pressureUnit || 'kPa';
  const tU = input.tempUnit || '°C';
  const isSatSteam = input.substanceId === 'steam_saturated';
  const rawP = input.pressure as unknown;
  const P = isSatSteam
    ? rawP === undefined || rawP === null || String(rawP).trim() === ''
      ? 101.325
      : assertPositive(toSI(Number(rawP), pU, 'Pressure P'), 'Pressure P')
    : assertPositive(toSI(Number(rawP), pU, 'Pressure P'), 'Pressure P');
  const T = toSI(Number(input.temperature), tU, 'Temperature T');
  if (T <= 0) {
    throw new EngineeringValidationError('Temperature must exceed absolute zero (0 K).');
  }

  // Cited saturated water/steam table (NIST Chemistry WebBook / IAPWS-IF97 / Çengel Table A-4, 0.01°C to 300°C)
  const SAT_STEAM_TABLE: Array<[number, number, number, number, number, number, number, number, number]> = [
    // [T_C, P_kPa, vf_m3kg, vg_m3kg, uf_kJkg, ug_kJkg, hf_kJkg, hg_kJkg, sg_kJkgK]
    [0.01, 0.6117, 0.001000, 206.00, 0.000, 2374.9, 0.001, 2500.9, 9.1556],
    [5, 0.8725, 0.001000, 147.03, 21.019, 2381.8, 21.020, 2510.1, 9.0249],
    [10, 1.2281, 0.001000, 106.32, 42.020, 2388.7, 42.022, 2519.2, 8.8999],
    [15, 1.7057, 0.001001, 77.885, 62.980, 2395.5, 62.982, 2528.3, 8.7803],
    [20, 2.3392, 0.001002, 57.762, 83.913, 2402.3, 83.915, 2537.4, 8.6661],
    [25, 3.1698, 0.001003, 43.340, 104.83, 2409.1, 104.83, 2546.5, 8.5567],
    [30, 4.2469, 0.001004, 32.879, 125.73, 2415.9, 125.74, 2555.6, 8.4520],
    [35, 5.6291, 0.001006, 25.205, 146.63, 2422.7, 146.64, 2564.6, 8.3517],
    [40, 7.3851, 0.001008, 19.515, 167.53, 2429.4, 167.53, 2573.5, 8.2556],
    [50, 12.352, 0.001012, 12.026, 209.33, 2442.7, 209.34, 2591.3, 8.0748],
    [60, 19.947, 0.001017, 7.6670, 251.16, 2455.9, 251.18, 2608.8, 7.9082],
    [70, 31.202, 0.001023, 5.0396, 293.04, 2468.9, 293.07, 2626.1, 7.7540],
    [80, 47.416, 0.001029, 3.4053, 334.97, 2481.6, 335.02, 2643.0, 7.6111],
    [90, 70.183, 0.001036, 2.3593, 376.97, 2494.0, 377.04, 2659.6, 7.4781],
    [100, 101.42, 0.001043, 1.6720, 419.06, 2506.0, 419.17, 2675.6, 7.3542],
    [120, 198.67, 0.001060, 0.89133, 503.6, 2528.9, 503.81, 2706.0, 7.1292],
    [140, 361.54, 0.001080, 0.50850, 588.77, 2549.6, 589.16, 2733.5, 6.9284],
    [160, 618.23, 0.001102, 0.30680, 674.79, 2567.8, 675.47, 2757.5, 6.7475],
    [180, 1002.8, 0.001127, 0.19384, 761.92, 2582.8, 763.05, 2777.2, 6.5821],
    [200, 1554.9, 0.001157, 0.12721, 850.46, 2594.2, 852.26, 2792.0, 6.4278],
    [220, 2319.6, 0.001190, 0.08609, 940.75, 2601.3, 943.51, 2801.0, 6.2817],
    [250, 3976.2, 0.001252, 0.05009, 1080.8, 2601.8, 1085.8, 2801.0, 6.0721],
    [300, 8587.9, 0.001404, 0.02166, 1332.7, 2563.6, 1344.8, 2749.6, 5.7059],
  ];

  if (input.substanceId === 'steam_saturated') {
    const tC = T - 273.15;
    if (tC < 0.01 || tC > 300) {
      throw new EngineeringValidationError(
        `Saturated steam table is strictly validated for [0.01 °C, 300 °C]; entered ${fmtEng(tC)} °C. No extrapolated value is returned.`
      );
    }
    const qRaw = (input as any).qualityX;
    const xRaw =
      qRaw === undefined || qRaw === null || qRaw === '' || !Number.isFinite(Number(qRaw))
        ? 1
        : Number(qRaw);
    if (!Number.isFinite(xRaw) || xRaw < 0 || xRaw > 1) {
      throw new EngineeringValidationError('Steam quality x must be between 0 (saturated liquid) and 1 (saturated vapor).');
    }
    let lo = SAT_STEAM_TABLE[0];
    let hi = SAT_STEAM_TABLE[SAT_STEAM_TABLE.length - 1];
    for (let i = 0; i < SAT_STEAM_TABLE.length - 1; i++) {
      if (tC >= SAT_STEAM_TABLE[i][0] && tC <= SAT_STEAM_TABLE[i + 1][0]) {
        lo = SAT_STEAM_TABLE[i];
        hi = SAT_STEAM_TABLE[i + 1];
        break;
      }
    }
    const frac = hi[0] === lo[0] ? 0 : (tC - lo[0]) / (hi[0] - lo[0]);
    const lerp = (idx: number) => lo[idx] + frac * (hi[idx] - lo[idx]);
    // Clausius-Clapeyron log-linear interpolation in 1/T_K for P_sat and v_g (far more accurate than linear!)
    const invTLo = 1 / (lo[0] + 273.15);
    const invTHi = 1 / (hi[0] + 273.15);
    const invT = 1 / (tC + 273.15);
    const fracInvT = invTHi === invTLo ? 0 : (invT - invTLo) / (invTHi - invTLo);
    const logLerp = (idx: number) => Math.exp(Math.log(lo[idx]) + fracInvT * (Math.log(hi[idx]) - Math.log(lo[idx])));
    const pSatKPa = logLerp(1);
    const vf = lerp(2), vg = logLerp(3);
    const uf = lerp(4), ug = lerp(5);
    const hf = lerp(6), hg = lerp(7);
    const sg = lerp(8);
    const vMix = vf + xRaw * (vg - vf);
    const uMix = uf + xRaw * (ug - uf);
    const hMix = hf + xRaw * (hg - hf);
    const rhoMix = 1 / vMix;

    const hM = makeMetric('h_mix', 'Specific Enthalpy h', hMix, 'kJ/kg', { isPrimary: true, alreadyInUnit: true, dimensionKey: 'specificEnergy' });
    return {
      toolId: 'thermo_properties',
      discipline: 'thermodynamics',
      modeId: 'steam_saturated',
      modeLabel: `Saturated Water/Steam (x = ${fmtEng(xRaw)})`,
      formulaTitle: 'Saturated Steam Table (Interpolated)',
      formulaLatex: 'h = h_f + x(h_g - h_f), \\quad v = v_f + x(v_g - v_f)',
      formulaPlain: 'Interpolated linearly between NIST/Çengel Table A-4 anchor points.',
      primaryMetric: hM,
      secondaryMetrics: [
        makeMetric('psat', 'Saturation Pressure P_sat', pSatKPa, 'kPa', { alreadyInUnit: true, dimensionKey: 'pressure' }),
        makeMetric('u_mix', 'Internal Energy u', uMix, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
        makeMetric('v_mix', 'Specific Volume v', vMix, 'm^3/kg', { alreadyInUnit: true, dimensionKey: 'specificVolume' }),
        makeMetric('rho', 'Density ρ', rhoMix, 'kg/m^3', { alreadyInUnit: true, dimensionKey: 'density' }),
        makeMetric('sg', 'Sat. Vapor Entropy s_g', sg, 'kJ/(kg*K)', { alreadyInUnit: true, dimensionKey: 'specificHeat' }),
      ],
      steps: [
        makeStep(1, 'Table Anchor Lookup', 'NIST/Çengel Table A-4', `Bracketed between ${lo[0]} °C and ${hi[0]} °C.`, `P_sat = ${fmtEng(pSatKPa)} kPa at T = ${fmtEng(tC)} °C`),
        makeStep(2, 'Quality Interpolation', 'φ = φ_f + x·(φ_g − φ_f)', `Evaluated at quality x = ${fmtEng(xRaw)}.`, `h = ${hM.formatted}, v = ${fmtEng(vMix)} m³/kg`),
      ],
      warnings: ['Pressure input is ignored in Saturated Steam mode because P_sat is uniquely determined by T_sat.'],
      assumptions: ['Linear interpolation between cited saturated water/steam table anchors (0.01 °C to 300 °C).'],
      limitations: ['Superheated steam departure functions outside saturation dome are not interpolated here.'],
      references: ['Çengel & Boles, Thermodynamics Table A-4 / NIST Chemistry WebBook (IAPWS-IF97 anchors).'],
      timestamp: now,
    };
  }

  let sub: SubstanceThermoRecord;
  if (input.substanceId === 'custom') {
    const M_g = assertPositive(input.customMolarMassGPerMol ?? 28.97, 'Custom Molar Mass (g/mol)');
    const cp_kJ = assertPositive(input.customCpKJPerKgK ?? 1.005, 'Custom Specific Heat cp (kJ/kg·K)');
    const M_kg = M_g / 1000;
    const Rs = UNIVERSAL_GAS_CONSTANT_R / M_kg;
    const cp = cp_kJ * 1000;
    const cv = cp - Rs;
    if (cv <= 0) {
      throw new EngineeringValidationError(
        `Invalid cp (${cp_kJ} kJ/kg·K) for molar mass ${M_g} g/mol: Mayor's relation requires cp > R_specific (${fmtEng(Rs / 1000)} kJ/kg·K).`
      );
    }
    sub = {
      id: 'custom',
      name: input.customName?.trim() || 'User-Defined Ideal Gas',
      formula: 'Custom',
      phaseModel: 'ideal_gas',
      molarMassKgPerMol: M_kg,
      cpSI: cp,
      cvSI: cv,
      gamma: cp / cv,
      validTMinK: 150,
      validTMaxK: 1200,
      validPMaxPa: 2e6,
      source: 'User-Specified Constants (Ideal Gas Model)',
    };
  } else {
    const found = THERMO_SUBSTANCES.find((s) => s.id === input.substanceId);
    if (!found) {
      throw new EngineeringValidationError(`Unknown substance '${input.substanceId}'.`);
    }
    sub = found;
  }

  // Validity guardrails
  if (T < sub.validTMinK || T > sub.validTMaxK) {
    warnings.push(
      `Temperature (${fmtEng(T)} K) is outside documented constant-property range [${sub.validTMinK} K, ${sub.validTMaxK} K] for ${sub.name}; real-gas / variable-cp deviations increase outside this window.`
    );
  }
  if (P > sub.validPMaxPa) {
    warnings.push(
      `Pressure (${fmtEng(P / 1e6)} MPa) exceeds recommended low-pressure model ceiling (${fmtEng(sub.validPMaxPa / 1e6)} MPa); compressibility effects are not modeled.`
    );
  }

  let vSI = 0; // m³/kg
  let rhoSI = 0; // kg/m³
  let deltaU = 0; // J/kg relative to T_REF_K
  let deltaH = 0; // J/kg relative to T_REF_K, P_REF_PA
  let deltaS = 0; // J/(kg·K) relative to T_REF_K, P_REF_PA
  let Rs = UNIVERSAL_GAS_CONSTANT_R / sub.molarMassKgPerMol;

  if (sub.phaseModel === 'ideal_gas') {
    vSI = (Rs * T) / P;
    rhoSI = 1 / vSI;
    deltaU = sub.cvSI * (T - T_REF_K);
    deltaH = sub.cpSI * (T - T_REF_K);
    deltaS = sub.cpSI * Math.log(T / T_REF_K) - Rs * Math.log(P / P_REF_PA);
  } else {
    // Incompressible liquid water model around ambient
    rhoSI = sub.rhoRef ?? 997;
    vSI = 1 / rhoSI;
    deltaU = sub.cvSI * (T - T_REF_K);
    deltaH = sub.cpSI * (T - T_REF_K) + vSI * (P - P_REF_PA);
    deltaS = sub.cpSI * Math.log(T / T_REF_K);
    if (T >= 373.15 && P <= P_REF_PA) {
      warnings.push('Water boils above 100 °C at 1 atm; two-phase steam tables are NOT included—results assume compressed liquid.');
    }
  }

  const rhoM = makeMetric('rho', 'Density (ρ)', rhoSI, 'kg/m^3', { isPrimary: true, dimensionKey: 'density' });
  const vM = makeMetric('v_spec', 'Specific Volume (v)', vSI, 'm^3/kg', { dimensionKey: 'specificVolume' });
  const duM = makeMetric('du', 'Δu (Internal Energy vs 25°C)', deltaU / 1000, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' });
  const dhM = makeMetric('dh', 'Δh (Enthalpy vs 25°C, 1 atm)', deltaH / 1000, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' });
  const dsM = makeMetric('ds', 'Δs (Entropy vs 25°C, 1 atm)', deltaS / 1000, 'kJ/(kg*K)', { alreadyInUnit: true, dimensionKey: 'specificHeat' });

  steps.push(
    makeStep(1, 'Substance Reference & State Conversion', sub.source, `State: P = ${fmtEng(P)} Pa, T = ${fmtEng(T)} K. Reference datum: T₀ = 298.15 K (25 °C), P₀ = 101.325 kPa.`, `R_s = ${fmtEng(Rs)} J/(kg·K), cp = ${fmtEng(sub.cpSI / 1000)} kJ/(kg·K)`),
    makeStep(2, sub.phaseModel === 'ideal_gas' ? 'Evaluate Ideal Gas Density & Specific Volume' : 'Evaluate Incompressible Liquid Density', sub.phaseModel === 'ideal_gas' ? 'v = R_s·T / P ; ρ = 1/v' : 'ρ ≈ ρ_ref ; v = 1/ρ', 'Compute specific volume and density.', `v = ${vM.formatted}, ρ = ${rhoM.formatted}`),
    makeStep(3, 'Evaluate Relative Energy, Enthalpy & Entropy', 'Δu = cv(T−T₀), Δh = cp(T−T₀), Δs = cp ln(T/T₀) − R_s ln(P/P₀)', 'Computed strictly relative to standard datum (25 °C, 1 atm) using calorically perfect constant specific heats.', `Δu = ${duM.formatted}, Δh = ${dhM.formatted}, Δs = ${dsM.formatted}`)
  );

  return {
    toolId: 'thermo_properties',
    discipline: 'thermodynamics',
    modeId: sub.id,
    modeLabel: `${sub.name} (${sub.phaseModel === 'ideal_gas' ? 'Ideal Gas EOS' : 'Incompressible Liquid'})`,
    formulaTitle: 'Thermodynamic State Properties (Relative to Standard Datum)',
    formulaLatex: 'v = \\frac{R_s T}{P}, \\quad \\Delta h = c_p(T - T_0), \\quad \\Delta s = c_p\\ln\\frac{T}{T_0} - R_s\\ln\\frac{P}{P_0}',
    formulaPlain: 'v = R_s·T/P ; Δu = cv·ΔT ; Δh = cp·ΔT ; Δs = cp·ln(T/T₀) − R_s·ln(P/P₀)',
    primaryMetric: rhoM,
    secondaryMetrics: [
      vM,
      duM,
      dhM,
      dsM,
      makeMetric('p_kpa', 'Pressure P', P, 'kPa', { dimensionKey: 'pressure' }),
      makeMetric('t_k', 'Temperature T', T, 'K', { dimensionKey: 'temperature' }),
    ],
    steps,
    warnings,
    assumptions: [
      `Calorically perfect constant-property model anchored at T₀ = 298.15 K, P₀ = 101.325 kPa.`,
      `Specific internal energy (Δu), enthalpy (Δh), and entropy (Δs) are reported relative to (298.15 K, 101.325 kPa) rather than arbitrary zero-datum values.`,
    ],
    limitations: [
      'Two-phase vapor-liquid equilibrium, phase-change saturation tables, and high-pressure real-gas departure functions (e.g. Peng-Robinson) are outside this built-in ideal-gas / ambient-liquid dataset.',
    ],
    references: [sub.source],
    timestamp: now,
  };
}
