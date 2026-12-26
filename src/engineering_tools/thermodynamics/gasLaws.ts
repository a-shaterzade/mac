import {
  EngineeringCalculationResult,
  EngineeringChartData,
  EngineeringStep,
} from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export const UNIVERSAL_GAS_CONSTANT_R = 8.314462618; // J / (mol · K)

export type GasLawMode =
  | 'ideal_P'
  | 'ideal_V'
  | 'ideal_n'
  | 'ideal_T'
  | 'boyle_P2'
  | 'boyle_V2'
  | 'charles_V2'
  | 'charles_T2'
  | 'combined_P2'
  | 'combined_V2'
  | 'combined_T2';

export interface GasLawsInput {
  mode: GasLawMode;
  p1: number;
  p2: number;
  pressureUnit: string;
  v1: number;
  v2: number;
  volumeUnit: string;
  n: number;
  amountUnit: string;
  t1: number;
  t2: number;
  tempUnit: string;
}

export function calculateGasLaws(input: GasLawsInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  const pU = input.pressureUnit || 'kPa';
  const vU = input.volumeUnit || 'L';
  const nU = input.amountUnit || 'mol';
  const tU = input.tempUnit || 'K';

  if (input.mode.startsWith('ideal_')) {
    let P_SI = 0;
    let V_SI = 0;
    let n_SI = 0;
    let T_K = 0;

    if (input.mode !== 'ideal_P') P_SI = assertPositive(toSI(input.p1, pU, 'Pressure P'), 'Pressure P');
    if (input.mode !== 'ideal_V') V_SI = assertPositive(toSI(input.v1, vU, 'Volume V'), 'Volume V');
    if (input.mode !== 'ideal_n') n_SI = assertPositive(toSI(input.n, nU, 'Amount n'), 'Amount n');
    if (input.mode !== 'ideal_T') {
      T_K = toSI(input.t1, tU, 'Temperature T');
      if (T_K <= 0) throw new EngineeringValidationError('Absolute temperature T must exceed 0 K (−273.15 °C).');
    }

    let primaryId = 'p';
    let primaryLabel = 'Pressure (P)';
    let primarySI = 0;
    let primaryOutUnit = pU;
    let primaryDim: 'pressure' | 'volume' | 'amount' | 'temperature' = 'pressure';
    let targetFormula = 'P = nRT / V';

    if (input.mode === 'ideal_P') {
      P_SI = (n_SI * UNIVERSAL_GAS_CONSTANT_R * T_K) / V_SI;
      primarySI = P_SI;
    } else if (input.mode === 'ideal_V') {
      V_SI = (n_SI * UNIVERSAL_GAS_CONSTANT_R * T_K) / P_SI;
      primaryId = 'v';
      primaryLabel = 'Volume (V)';
      primarySI = V_SI;
      primaryOutUnit = vU;
      primaryDim = 'volume';
      targetFormula = 'V = nRT / P';
    } else if (input.mode === 'ideal_n') {
      n_SI = (P_SI * V_SI) / (UNIVERSAL_GAS_CONSTANT_R * T_K);
      primaryId = 'n';
      primaryLabel = 'Amount of Gas (n)';
      primarySI = n_SI;
      primaryOutUnit = nU;
      primaryDim = 'amount';
      targetFormula = 'n = PV / (RT)';
    } else {
      T_K = (P_SI * V_SI) / (n_SI * UNIVERSAL_GAS_CONSTANT_R);
      primaryId = 't';
      primaryLabel = 'Temperature (T)';
      primarySI = T_K;
      primaryOutUnit = tU;
      primaryDim = 'temperature';
      targetFormula = 'T = PV / (nR)';
    }

    const primary = makeMetric(primaryId, primaryLabel, primarySI, primaryOutUnit, {
      isPrimary: true,
      dimensionKey: primaryDim,
    });

    // Generate P-V isotherm around V_SI
    const vScale = toSI(1, vU);
    const pScale = toSI(1, pU);
    const vx: number[] = [];
    const py: number[] = [];
    for (let i = 0; i < 80; i++) {
      const vi = V_SI * (0.25 + (i / 79) * 2.75);
      const pi = (n_SI * UNIVERSAL_GAS_CONSTANT_R * T_K) / vi;
      vx.push(Number((vi / vScale).toFixed(4)));
      py.push(Number((pi / pScale).toFixed(4)));
    }

    steps.push(
      makeStep(1, 'Convert State Quantities to SI', 'SI Base (Pa, m³, mol, K)', `Using CODATA R = ${UNIVERSAL_GAS_CONSTANT_R} J/(mol·K).`, `P=${fmtEng(P_SI)} Pa, V=${fmtEng(V_SI)} m³, n=${fmtEng(n_SI)} mol, T=${fmtEng(T_K)} K`),
      makeStep(2, 'Apply Ideal Gas Law', targetFormula, 'Substitute SI state values into PV = nRT.', `${primaryLabel} = ${primary.formatted}`)
    );

    const chart: EngineeringChartData = {
      title: `Ideal Gas Isotherm at T = ${fmtEng(T_K)} K`,
      xLabel: `Volume V (${vU})`,
      xUnit: vU,
      yLabel: `Pressure P (${pU})`,
      yUnit: pU,
      traces: [
        { id: 'isotherm', name: `Isotherm (${fmtEng(T_K)} K)`, x: vx, y: py, color: '#22D3EE', unitLabel: pU },
      ],
      keyPoints: [
        {
          x: Number((V_SI / vScale).toFixed(4)),
          y: Number((P_SI / pScale).toFixed(4)),
          label: `State (${fmtEng(V_SI / vScale)} ${vU}, ${fmtEng(P_SI / pScale)} ${pU})`,
          traceId: 'isotherm',
          color: '#FBBF24',
        },
      ],
    };

    return {
      toolId: 'gas_laws',
      discipline: 'thermodynamics',
      modeId: input.mode,
      modeLabel: `Ideal Gas Law (${targetFormula})`,
      formulaTitle: 'Ideal Gas Equation of State',
      formulaLatex: 'P V = n R T, \\quad R = 8.31446\\;\\text{J}/(\\text{mol}\\cdot\\text{K})',
      formulaPlain: 'PV = nRT',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('p_val', 'Pressure P', P_SI, pU, { dimensionKey: 'pressure' }),
        makeMetric('v_val', 'Volume V', V_SI, vU, { dimensionKey: 'volume' }),
        makeMetric('n_val', 'Moles n', n_SI, nU, { dimensionKey: 'amount' }),
        makeMetric('t_val', 'Temp T (Kelvin)', T_K, 'K', { dimensionKey: 'temperature' }),
      ],
      steps,
      warnings,
      assumptions: ['Thermally & calorically ideal gas behavior (compressibility factor Z ≈ 1; valid at moderate/low pressures and away from saturation).'],
      chart,
      timestamp: now,
    };
  }

  if (input.mode === 'boyle_P2' || input.mode === 'boyle_V2') {
    const P1 = assertPositive(toSI(input.p1, pU, 'Initial Pressure P1'), 'P1');
    const V1 = assertPositive(toSI(input.v1, vU, 'Initial Volume V1'), 'V1');
    let P2 = 0;
    let V2 = 0;
    if (input.mode === 'boyle_P2') {
      V2 = assertPositive(toSI(input.v2, vU, 'Final Volume V2'), 'V2');
      P2 = (P1 * V1) / V2;
    } else {
      P2 = assertPositive(toSI(input.p2, pU, 'Final Pressure P2'), 'P2');
      V2 = (P1 * V1) / P2;
    }
    const primary =
      input.mode === 'boyle_P2'
        ? makeMetric('p2', 'Final Pressure (P2)', P2, pU, { isPrimary: true, dimensionKey: 'pressure' })
        : makeMetric('v2', 'Final Volume (V2)', V2, vU, { isPrimary: true, dimensionKey: 'volume' });

    const vScale = toSI(1, vU);
    const pScale = toSI(1, pU);
    const vMin = Math.min(V1, V2) * 0.6;
    const vMax = Math.max(V1, V2) * 1.4;
    const vx: number[] = [];
    const py: number[] = [];
    for (let i = 0; i < 60; i++) {
      const vi = vMin + ((vMax - vMin) * i) / 59;
      vx.push(Number((vi / vScale).toFixed(4)));
      py.push(Number(((P1 * V1) / vi / pScale).toFixed(4)));
    }

    steps.push(
      makeStep(1, "Apply Boyle's Law (Constant T & n)", 'P1·V1 = P2·V2', 'Isothermal pressure-volume product remains constant.', `P1·V1 = ${fmtEng(P1 * V1)} Pa·m³`),
      makeStep(2, 'Solve Target State', input.mode === 'boyle_P2' ? 'P2 = P1·V1 / V2' : 'V2 = P1·V1 / P2', 'Substitute SI values and convert to output unit.', `${primary.label} = ${primary.formatted}`)
    );

    return {
      toolId: 'gas_laws',
      discipline: 'thermodynamics',
      modeId: input.mode,
      modeLabel: "Boyle's Law (Isothermal)",
      formulaTitle: "Boyle's Law (Constant Temperature)",
      formulaLatex: 'P_1 V_1 = P_2 V_2 \\quad (n, T = \\text{const})',
      formulaPlain: 'P1·V1 = P2·V2',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('p2_out', 'P2', P2, pU, { dimensionKey: 'pressure' }),
        makeMetric('v2_out', 'V2', V2, vU, { dimensionKey: 'volume' }),
        { id: 'pv_const', label: 'Constant P·V', value: P1 * V1, unitId: 'J', unitLabel: 'J', formatted: `${fmtEng(P1 * V1)} Pa·m³` },
      ],
      steps,
      warnings,
      assumptions: ['Constant temperature (isothermal) and fixed closed-system gas moles n.'],
      chart: {
        title: "Boyle's Law Isothermal Process (P₁V₁ → P₂V₂)",
        xLabel: `Volume V (${vU})`,
        xUnit: vU,
        yLabel: `Pressure P (${pU})`,
        yUnit: pU,
        traces: [{ id: 'pv', name: `P·V = const`, x: vx, y: py, color: '#22D3EE', unitLabel: pU }],
        keyPoints: [
          { x: Number((V1 / vScale).toFixed(4)), y: Number((P1 / pScale).toFixed(4)), label: 'State 1', traceId: 'pv', color: '#38BDF8' },
          { x: Number((V2 / vScale).toFixed(4)), y: Number((P2 / pScale).toFixed(4)), label: 'State 2', traceId: 'pv', color: '#34D399' },
        ],
      },
      timestamp: now,
    };
  }

  if (input.mode === 'charles_V2' || input.mode === 'charles_T2') {
    const V1 = assertPositive(toSI(input.v1, vU, 'Initial Volume V1'), 'V1');
    const T1_K = toSI(input.t1, tU, 'Initial Temperature T1');
    if (T1_K <= 0) throw new EngineeringValidationError('T1 must be above absolute zero (0 K).');
    let V2 = 0;
    let T2_K = 0;

    if (input.mode === 'charles_V2') {
      T2_K = toSI(input.t2, tU, 'Final Temperature T2');
      if (T2_K <= 0) throw new EngineeringValidationError('T2 must be above absolute zero (0 K).');
      V2 = V1 * (T2_K / T1_K);
    } else {
      V2 = assertPositive(toSI(input.v2, vU, 'Final Volume V2'), 'V2');
      T2_K = T1_K * (V2 / V1);
    }

    const primary =
      input.mode === 'charles_V2'
        ? makeMetric('v2', 'Final Volume (V2)', V2, vU, { isPrimary: true, dimensionKey: 'volume' })
        : makeMetric('t2', 'Final Temperature (T2)', T2_K, tU, { isPrimary: true, dimensionKey: 'temperature' });

    steps.push(
      makeStep(1, 'Convert Temperatures to Absolute Kelvin', 'T(K) required for gas ratios', 'Charles’s Law is strictly proportional to absolute Kelvin temperature, not °C/°F.', `T1 = ${fmtEng(T1_K)} K`),
      makeStep(2, "Solve Charles's Law", 'V1 / T1 = V2 / T2', 'Evaluate constant-pressure volume/temperature relation.', `${primary.label} = ${primary.formatted}`)
    );

    return {
      toolId: 'gas_laws',
      discipline: 'thermodynamics',
      modeId: input.mode,
      modeLabel: "Charles's Law (Isobaric)",
      formulaTitle: "Charles's Law (Constant Pressure)",
      formulaLatex: '\\frac{V_1}{T_1} = \\frac{V_2}{T_2} \\quad (T\\text{ in Kelvin})',
      formulaPlain: 'V1 / T1 = V2 / T2 (T in K)',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('t1k', 'T1 (Kelvin)', T1_K, 'K', { dimensionKey: 'temperature' }),
        makeMetric('t2k', 'T2 (Kelvin)', T2_K, 'K', { dimensionKey: 'temperature' }),
        makeMetric('v2_out', 'V2', V2, vU, { dimensionKey: 'volume' }),
      ],
      steps,
      warnings,
      assumptions: ['Isobaric (constant pressure) and closed fixed-mass ideal gas; temperatures converted to Kelvin internally.'],
      timestamp: now,
    };
  }

  // Combined Gas Law: P1V1/T1 = P2V2/T2
  const P1 = assertPositive(toSI(input.p1, pU, 'P1'), 'P1');
  const V1 = assertPositive(toSI(input.v1, vU, 'V1'), 'V1');
  const T1 = toSI(input.t1, tU, 'T1');
  if (T1 <= 0) throw new EngineeringValidationError('T1 must exceed 0 K.');

  let P2 = 0, V2 = 0, T2 = 0;
  let primaryId = 'p2', primaryLabel = 'Final Pressure (P2)', primarySI = 0, primaryOutUnit = pU;
  let primaryDim: 'pressure' | 'volume' | 'temperature' = 'pressure';

  if (input.mode === 'combined_P2') {
    V2 = assertPositive(toSI(input.v2, vU, 'V2'), 'V2');
    T2 = toSI(input.t2, tU, 'T2');
    if (T2 <= 0) throw new EngineeringValidationError('T2 must exceed 0 K.');
    P2 = (P1 * V1 * T2) / (T1 * V2);
    primarySI = P2;
  } else if (input.mode === 'combined_V2') {
    P2 = assertPositive(toSI(input.p2, pU, 'P2'), 'P2');
    T2 = toSI(input.t2, tU, 'T2');
    if (T2 <= 0) throw new EngineeringValidationError('T2 must exceed 0 K.');
    V2 = (P1 * V1 * T2) / (T1 * P2);
    primaryId = 'v2';
    primaryLabel = 'Final Volume (V2)';
    primarySI = V2;
    primaryOutUnit = vU;
    primaryDim = 'volume';
  } else {
    P2 = assertPositive(toSI(input.p2, pU, 'P2'), 'P2');
    V2 = assertPositive(toSI(input.v2, vU, 'V2'), 'V2');
    T2 = (P2 * V2 * T1) / (P1 * V1);
    primaryId = 't2';
    primaryLabel = 'Final Temperature (T2)';
    primarySI = T2;
    primaryOutUnit = tU;
    primaryDim = 'temperature';
  }

  const primary = makeMetric(primaryId, primaryLabel, primarySI, primaryOutUnit, {
    isPrimary: true,
    dimensionKey: primaryDim,
  });

  steps.push(
    makeStep(1, 'Convert States to SI (Pa, m³, K)', 'Absolute Thermodynamic State', 'Convert pressures to Pa, volumes to m³, and temperatures to Kelvin.', `State 1: P1=${fmtEng(P1)} Pa, V1=${fmtEng(V1)} m³, T1=${fmtEng(T1)} K`),
    makeStep(2, 'Apply Combined Gas Law', 'P1·V1 / T1 = P2·V2 / T2', 'Solve for unknown state 2 quantity.', `${primaryLabel} = ${primary.formatted}`)
  );

  return {
    toolId: 'gas_laws',
    discipline: 'thermodynamics',
    modeId: input.mode,
    modeLabel: 'Combined Gas Law (P₁V₁/T₁ = P₂V₂/T₂)',
    formulaTitle: 'Combined Ideal Gas Relation',
    formulaLatex: '\\frac{P_1 V_1}{T_1} = \\frac{P_2 V_2}{T_2}',
    formulaPlain: 'P1·V1 / T1 = P2·V2 / T2',
    primaryMetric: primary,
    secondaryMetrics: [
      makeMetric('p2_c', 'P2', P2, pU, { dimensionKey: 'pressure' }),
      makeMetric('v2_c', 'V2', V2, vU, { dimensionKey: 'volume' }),
      makeMetric('t2_c', 'T2 (K)', T2, 'K', { dimensionKey: 'temperature' }),
    ],
    steps,
    warnings,
    assumptions: ['Fixed closed-system molar amount (n₁ = n₂) obeying Ideal Gas Law PV = nRT.'],
    timestamp: now,
  };
}
