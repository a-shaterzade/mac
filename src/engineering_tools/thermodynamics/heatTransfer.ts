import { EngineeringCalculationResult, EngineeringStep } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
  toSITempDelta,
} from '../shared/unitBridge';

export const STEFAN_BOLTZMANN = 5.670374419e-8; // W / (m² · K⁴)

export type HeatTransferMode = 'conduction' | 'convection' | 'radiation' | 'composite_wall';

export interface HeatTransferInput {
  mode: HeatTransferMode;
  area: number;
  areaUnit: string;
  temp1: number; // Hot surface T1 or Ts
  temp2: number; // Cold surface T2 or T_inf / T_surr
  tempUnit: string;
  // Conduction
  thickness: number;
  lengthUnit: string;
  thermalK: number; // W/(m·K)
  // Convection
  convectionH: number; // W/(m²·K)
  // Radiation
  emissivity: number; // 0 < ε <= 1
  // Composite wall (conv1 + cond + conv2)
  hInside: number;
  hOutside: number;
}

export function calculateHeatTransfer(input: HeatTransferInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  const aU = input.areaUnit || 'm^2';
  const tU = input.tempUnit || '°C';
  const lU = input.lengthUnit || 'mm';

  const A = assertPositive(toSI(input.area, aU, 'Area A'), 'Area A');
  const T1_K = toSI(input.temp1, tU, 'Temperature 1');
  const T2_K = toSI(input.temp2, tU, 'Temperature 2');
  if (T1_K <= 0 || T2_K <= 0) {
    throw new EngineeringValidationError('All temperatures must be above absolute zero (0 K).');
  }
  const deltaT = T1_K - T2_K;

  if (input.mode === 'conduction') {
    const L = assertPositive(toSI(input.thickness, lU, 'Thickness L'), 'Thickness L');
    const k = assertPositive(input.thermalK, 'Thermal conductivity k');
    const R_th = L / (k * A);
    const Q = deltaT / R_th;
    const flux = Q / A;

    const qM = makeMetric('q_cond', 'Heat Transfer Rate (Q̇)', Q, 'W', { isPrimary: true, dimensionKey: 'power' });
    steps.push(
      makeStep(1, 'Compute Conductive Thermal Resistance', 'R_cond = L / (k·A)', 'Normalize thickness and area to m and m².', `R_cond = ${fmtEng(L)} / (${fmtEng(k)} · ${fmtEng(A)}) = ${fmtEng(R_th)} K/W`),
      makeStep(2, "Apply Fourier's Law", 'Q̇ = k·A·ΔT / L = ΔT / R_cond', `Temperature difference ΔT = ${fmtEng(deltaT)} K.`, `Q̇ = ${qM.formatted}, Heat flux q″ = ${fmtEng(flux)} W/m²`)
    );

    return {
      toolId: 'heat_transfer',
      discipline: 'thermodynamics',
      modeId: input.mode,
      modeLabel: "Conduction (Fourier's Law)",
      formulaTitle: '1D Steady Plane-Wall Conduction',
      formulaLatex: '\\dot{Q} = \\frac{k A (T_1 - T_2)}{L}, \\quad R_{\\text{cond}} = \\frac{L}{k A}',
      formulaPlain: 'Q̇ = k·A·(T₁ − T₂)/L ; R_cond = L/(k·A)',
      primaryMetric: qM,
      secondaryMetrics: [
        { id: 'r_th', label: 'Thermal Resistance (R_cond)', value: R_th, unitId: '', unitLabel: 'K/W', formatted: `${fmtEng(R_th)} K/W` },
        { id: 'flux', label: 'Heat Flux (q″)', value: flux, unitId: '', unitLabel: 'W/m²', formatted: `${fmtEng(flux)} W/m²` },
        makeMetric('q_kw', 'Heat Rate (kW)', Q, 'kW', { dimensionKey: 'power' }),
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  if (input.mode === 'convection') {
    const h = assertPositive(input.convectionH, 'Convection coefficient h');
    const R_conv = 1 / (h * A);
    const Q = h * A * deltaT;
    const flux = Q / A;
    const qM = makeMetric('q_conv', 'Convective Heat Rate (Q̇)', Q, 'W', { isPrimary: true, dimensionKey: 'power' });

    steps.push(
      makeStep(1, 'Compute Convective Resistance', 'R_conv = 1 / (h·A)', 'Evaluate thermal boundary resistance.', `R_conv = ${fmtEng(R_conv)} K/W`),
      makeStep(2, "Apply Newton's Law of Cooling", 'Q̇ = h·A·(Ts − T∞)', `ΔT = ${fmtEng(deltaT)} K.`, `Q̇ = ${qM.formatted}`)
    );

    return {
      toolId: 'heat_transfer',
      discipline: 'thermodynamics',
      modeId: input.mode,
      modeLabel: "Convection (Newton's Law of Cooling)",
      formulaTitle: 'Convective Heat Transfer',
      formulaLatex: '\\dot{Q} = h A (T_s - T_\\infty), \\quad R_{\\text{conv}} = \\frac{1}{h A}',
      formulaPlain: 'Q̇ = h·A·(Ts − T∞) ; R_conv = 1/(h·A)',
      primaryMetric: qM,
      secondaryMetrics: [
        { id: 'r_conv', label: 'Convective Resistance', value: R_conv, unitId: '', unitLabel: 'K/W', formatted: `${fmtEng(R_conv)} K/W` },
        { id: 'flux', label: 'Heat Flux (q″)', value: flux, unitId: '', unitLabel: 'W/m²', formatted: `${fmtEng(flux)} W/m²` },
      ],
      steps,
      warnings,
      timestamp: now,
    };
  }

  if (input.mode === 'radiation') {
    const eps = assertPositive(input.emissivity, 'Emissivity ε');
    if (eps > 1) {
      throw new EngineeringValidationError('Surface emissivity ε must satisfy 0 < ε ≤ 1.');
    }
    const Q = eps * STEFAN_BOLTZMANN * A * (Math.pow(T1_K, 4) - Math.pow(T2_K, 4));
    const flux = Q / A;
    const hRad = Math.abs(deltaT) > 1e-9 ? Q / (A * deltaT) : 4 * eps * STEFAN_BOLTZMANN * Math.pow(T1_K, 3);
    const R_rad = 1 / (Math.max(1e-12, hRad) * A);

    const qM = makeMetric('q_rad', 'Radiative Heat Rate (Q̇)', Q, 'W', { isPrimary: true, dimensionKey: 'power' });
    steps.push(
      makeStep(1, 'Convert Temperatures to Absolute Kelvin', 'T⁴ requires Kelvin', `T_s = ${fmtEng(T1_K)} K, T_surr = ${fmtEng(T2_K)} K.`, `T_s⁴ − T_surr⁴ = ${fmtEng(Math.pow(T1_K, 4) - Math.pow(T2_K, 4))} K⁴`),
      makeStep(2, 'Apply Stefan-Boltzmann Law', 'Q̇ = ε·σ·A·(T_s⁴ − T_surr⁴)', `Using σ = 5.67037×10⁻⁸ W/(m²·K⁴), ε = ${eps}.`, `Q̇ = ${qM.formatted}`)
    );

    return {
      toolId: 'heat_transfer',
      discipline: 'thermodynamics',
      modeId: input.mode,
      modeLabel: 'Thermal Radiation (Stefan-Boltzmann)',
      formulaTitle: 'Net Thermal Radiation Exchange',
      formulaLatex: '\\dot{Q} = \\varepsilon \\sigma A (T_s^4 - T_{\\text{surr}}^4)',
      formulaPlain: 'Q̇ = ε·σ·A·(Ts⁴ − Tsurr⁴)',
      primaryMetric: qM,
      secondaryMetrics: [
        { id: 'flux', label: 'Radiative Flux (q″)', value: flux, unitId: '', unitLabel: 'W/m²', formatted: `${fmtEng(flux)} W/m²` },
        { id: 'hrad', label: 'Linearized h_rad', value: hRad, unitId: '', unitLabel: 'W/(m²·K)', formatted: `${fmtEng(hRad)} W/(m²·K)` },
        { id: 'rrad', label: 'Radiative Resistance', value: R_rad, unitId: '', unitLabel: 'K/W', formatted: `${fmtEng(R_rad)} K/W` },
      ],
      steps,
      warnings,
      assumptions: ['Small convex gray body enclosed in large isothermal surroundings (view factor F₁₂ = 1).'],
      timestamp: now,
    };
  }

  // Composite Series Wall (Convection Inside + Conduction Wall + Convection Outside)
  const L = assertPositive(toSI(input.thickness, lU, 'Wall thickness L'), 'Wall thickness L');
  const k = assertPositive(input.thermalK, 'Conductivity k');
  const h1 = assertPositive(input.hInside, 'Inside convection h1');
  const h2 = assertPositive(input.hOutside, 'Outside convection h2');

  const R1 = 1 / (h1 * A);
  const Rw = L / (k * A);
  const R2 = 1 / (h2 * A);
  const Rtot = R1 + Rw + R2;
  const U = 1 / (Rtot * A);
  const Q = deltaT / Rtot;
  const Ts1_K = T1_K - Q * R1;
  const Ts2_K = Ts1_K - Q * Rw;

  const qM = makeMetric('q_series', 'Total Heat Transfer Rate (Q̇)', Q, 'W', { isPrimary: true, dimensionKey: 'power' });
  const ts1M = makeMetric('ts1', 'Inner Surface Temp (Ts1)', Ts1_K, tU, { dimensionKey: 'temperature' });
  const ts2M = makeMetric('ts2', 'Outer Surface Temp (Ts2)', Ts2_K, tU, { dimensionKey: 'temperature' });

  steps.push(
    makeStep(1, 'Compute Series Thermal Resistances', 'R_tot = R_conv1 + R_cond + R_conv2', 'Sum inside convection, wall conduction, and outside convection resistances.', `R1=${fmtEng(R1)} K/W, Rw=${fmtEng(Rw)} K/W, R2=${fmtEng(R2)} K/W ⇒ R_tot=${fmtEng(Rtot)} K/W`),
    makeStep(2, 'Evaluate Overall U-Value & Heat Rate', 'U = 1/(R_tot·A) ; Q̇ = (T∞1 − T∞2)/R_tot', 'Calculate heat rate and surface interface temperatures.', `Q̇ = ${qM.formatted}, U = ${fmtEng(U)} W/(m²·K), Ts1 = ${ts1M.formatted}, Ts2 = ${ts2M.formatted}`)
  );

  return {
    toolId: 'heat_transfer',
    discipline: 'thermodynamics',
    modeId: input.mode,
    modeLabel: 'Series Thermal Resistance Network (U-Value)',
    formulaTitle: 'Combined Convection-Conduction-Convection Wall',
    formulaLatex: 'R_{\\text{tot}} = \\frac{1}{h_1 A} + \\frac{L}{k A} + \\frac{1}{h_2 A}, \\quad \\dot{Q} = \\frac{T_{\\infty,1} - T_{\\infty,2}}{R_{\\text{tot}}}',
    formulaPlain: 'R_tot = 1/(h₁A) + L/(kA) + 1/(h₂A) ; Q̇ = ΔT/R_tot',
    primaryMetric: qM,
    secondaryMetrics: [
      { id: 'u_val', label: 'Overall U-Factor', value: U, unitId: '', unitLabel: 'W/(m²·K)', formatted: `${fmtEng(U)} W/(m²·K)` },
      { id: 'r_tot', label: 'Total Resistance (R_tot)', value: Rtot, unitId: '', unitLabel: 'K/W', formatted: `${fmtEng(Rtot)} K/W` },
      ts1M,
      ts2M,
    ],
    steps,
    warnings,
    schematic: {
      kind: 'heat_wall',
      caption: `1D Thermal Network · R_tot = ${fmtEng(Rtot)} K/W`,
      data: { t1: input.temp1, ts1: Number(ts1M.value.toFixed(2)), ts2: Number(ts2M.value.toFixed(2)), t2: input.temp2, tUnit: tU, thickness: input.thickness, lUnit: lU },
    },
    timestamp: now,
  };
}
