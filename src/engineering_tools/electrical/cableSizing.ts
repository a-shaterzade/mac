import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

const CONDUCTOR_PROPS: Record<string, { name: string; rho20: number; alpha: number; maxTempC: number }> = {
  copper: { name: 'Copper (Annealed, IEC 60028)', rho20: 1.724e-8, alpha: 0.00393, maxTempC: 90 },
  aluminum: { name: 'Aluminum (EC Grade, IEC 60228)', rho20: 2.826e-8, alpha: 0.00403, maxTempC: 90 },
};

const STANDARD_IEC_SIZES = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300];

export function calculateCableSizing(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'voltage_drop');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  const mat = CONDUCTOR_PROPS[String(input.conductor || 'copper')] || CONDUCTOR_PROPS.copper;
  const I = assertPositive(toSI(Number(input.current), input.currentUnit || 'A', 'Load current I'), 'Load current I');
  const L = assertPositive(toSI(Number(input.length), input.lengthUnit || 'm', 'One-way run length L'), 'Length L');
  const V = assertPositive(toSI(Number(input.voltage), input.voltageUnit || 'V', 'System voltage V'), 'Voltage V');
  const tempC = Number.isFinite(Number(input.tempC)) ? Number(input.tempC) : 30;
  const phases = String(input.phaseSystem || 'three_phase') === 'single_phase' ? 1 : 3;
  const kPhase = phases === 3 ? Math.sqrt(3) : 2;
  const rhoT = mat.rho20 * (1 + mat.alpha * (tempC - 20));

  if (mode === 'voltage_drop') {
    const areaMm2 = assertPositive(Number(input.areaMm2), 'Cross-section A (mm²)');
    const A = areaMm2 * 1e-6;
    const R_oneWay = (rhoT * L) / A;
    const vDrop = kPhase * I * R_oneWay;
    const pctDrop = (vDrop / V) * 100;
    const pLoss = (phases === 3 ? 3 : 2) * I * I * R_oneWay;
    if (pctDrop > 5) warnings.push(`Voltage drop (${fmtEng(pctDrop)}%) exceeds typical 3–5% IEC 60364 / NEC feeder guideline.`);

    const pM = makeMetric('pct_drop', 'Voltage Drop (%)', pctDrop, '', { isPrimary: true, alreadyInUnit: true });
    return {
      toolId: 'cable_sizing',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: `${phases === 3 ? '3-Phase' : '1-Phase'} Voltage Drop & Loss`,
      formulaTitle: 'Cable Resistance & Voltage Drop',
      formulaLatex: '\\Delta V = k \\cdot I \\cdot \\rho(T)\\frac{L}{A}, \\quad k=\\begin{cases}2 & 1\\Phi\\\\\\sqrt{3} & 3\\Phi\\end{cases}',
      formulaPlain: 'ΔV = k·I·ρ(T)·L/A ; P_loss = n_cond·I²·R',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('dv', 'Voltage Drop ΔV', vDrop, 'V', { dimensionKey: 'voltage' }),
        makeMetric('r_way', 'One-Way Resistance R(T)', R_oneWay, 'Ω', { dimensionKey: 'resistance' }),
        makeMetric('p_loss', 'Cable I²R Loss', pLoss, 'W', { dimensionKey: 'power' }),
        makeMetric('rho_t', 'Resistivity ρ(T) (nΩ·m)', rhoT * 1e9, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Temperature-Corrected Resistivity', 'ρ(T) = ρ₂₀[1 + α(T−20)]', mat.name, `ρ(${fmtEng(tempC)}°C) = ${fmtEng(rhoT * 1e9)} nΩ·m`),
        makeStep(2, 'Conductor Resistance & ΔV', 'ΔV = k·I·R', `One-way resistance and ${phases === 3 ? '√3' : '2'} factor.`, `R = ${fmtEng(R_oneWay)} Ω, ΔV = ${fmtEng(vDrop)} V (${fmtEng(pctDrop)}%)`),
      ],
      warnings,
      assumptions: ['Resistive voltage drop approximation (cable inductive reactance X_L neglected — valid for small/medium runs at PF ≈ 1).', 'Does NOT substitute for formal ampacity tables (installation method, grouping, insulation class).'],
      limitations: ['Formal cable ampacity selection requires IEC 60364-5-52 / NEC Table 310.16 derating factors.'],
      references: ['IEC 60228 / IEC 60364-5-52 Conductor Resistance & Voltage Drop.'],
      timestamp: now,
    };
  }

  // min_section
  const maxDropPct = assertPositive(Number(input.maxDropPct), 'Max allowed voltage drop (%)');
  if (maxDropPct > 20) throw new EngineeringValidationError('Allowed voltage drop % should be ≤ 20%.');
  const maxVDrop = V * (maxDropPct / 100);
  const minAreaM2 = (kPhase * I * rhoT * L) / maxVDrop;
  const minAreaMm2 = minAreaM2 * 1e6;
  const stdSize = STANDARD_IEC_SIZES.find((s) => s >= minAreaMm2) ?? Math.ceil(minAreaMm2);

  const pM = makeMetric('std_size', 'Recommended IEC Size (mm²)', stdSize, '', { isPrimary: true, alreadyInUnit: true });
  return {
    toolId: 'cable_sizing',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: 'Minimum Cross-Section for ΔV Limit',
    formulaTitle: 'Voltage-Drop Cable Sizing',
    formulaLatex: 'A_{\\min} = \\frac{k \\cdot I \\cdot \\rho(T) \\cdot L}{\\Delta V_{\\max}}',
    formulaPlain: 'A_min = k·I·ρ(T)·L / ΔV_max',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('a_calc', 'Calculated Minimum A (mm²)', minAreaMm2, '', { alreadyInUnit: true }),
      makeMetric('dv_max', 'Allowed ΔV', maxVDrop, 'V', { dimensionKey: 'voltage' }),
      makeMetric('r_std', 'One-Way R (at Std Size)', (rhoT * L) / (stdSize * 1e-6), 'Ω', { dimensionKey: 'resistance' }),
    ],
    steps: [
      makeStep(1, 'Calculate Minimum Area', 'A_min = k·I·ρ(T)·L / ΔV_max', 'Resistive limit only.', `A_min = ${fmtEng(minAreaMm2)} mm²`),
      makeStep(2, 'Round Up to Standard IEC Size', 'IEC 60228 series', 'Next standard metric cross-section.', `Selected = ${stdSize} mm²`),
    ],
    warnings: ['Verify selected cross-section against thermal ampacity and short-circuit withstand (k²S² ≥ I²t) per IEC 60364 / NEC.'],
    assumptions: [`${mat.name} at T = ${fmtEng(tempC)} °C, PF = 1 resistive drop.`],
    limitations: ['Ampacity and reactance limits for large feeders (≥ 50 mm²) must be checked separately.'],
    references: ['IEC 60364-5-52; IEC 60228 standard conductor sizes.'],
    timestamp: now,
  };
}
