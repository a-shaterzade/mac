import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

const STANDARD_FUSE_RATINGS_A = [2, 4, 6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630];

export function calculateProtection(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'fault_current');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'fault_current') {
    const vLL = assertPositive(toSI(Number(input.vLine), input.voltageUnit || 'V', 'System voltage V_LL'), 'V_LL');
    const rTot = Number.isFinite(Number(input.rTotal)) && Number(input.rTotal) >= 0 ? Number(input.rTotal) : 0;
    const xTot = Number.isFinite(Number(input.xTotal)) && Number(input.xTotal) >= 0 ? Number(input.xTotal) : 0;
    const zTot = Math.hypot(rTot, xTot);
    if (zTot < 1e-6) throw new EngineeringValidationError('Total source + cable impedance |Z_tot| must be greater than zero.');

    const vPh = vLL / Math.sqrt(3);
    const iSc3Ph = vPh / zTot;
    const iSc1Ph = 0.87 * iSc3Ph; // approx symmetrical single-line min note if Z1=Z2
    const breakingCapA = Number.isFinite(Number(input.breakerIcuKA)) && Number(input.breakerIcuKA) > 0
      ? Number(input.breakerIcuKA) * 1000
      : 0;
    const sec = [
      makeMetric('isc_ka', 'Symmetrical 3Φ Fault (kA)', iSc3Ph, 'kA', { dimensionKey: 'current' }),
      makeMetric('z_tot', 'Total Fault Impedance |Z|', zTot, 'Ω', { dimensionKey: 'resistance' }),
      makeMetric('xr', 'X/R Ratio', rTot > 0 ? xTot / rTot : 0, '', { alreadyInUnit: true }),
      makeMetric('isc_est_1ph', 'Approx. Line-Line Fault (√3/2)', iSc1Ph, 'A', { dimensionKey: 'current' }),
    ];
    if (breakingCapA > 0) {
      const ok = breakingCapA >= iSc3Ph;
      sec.push(makeMetric('margin', 'Breaking Margin (I_cu/I_sc)', breakingCapA / iSc3Ph, '', { alreadyInUnit: true }));
      if (!ok) warnings.push(`CRITICAL: Breaker breaking capacity (${fmtEng(breakingCapA / 1000)} kA) is BELOW prospective fault current (${fmtEng(iSc3Ph / 1000)} kA)!`);
    }

    const pM = makeMetric('isc', 'Prospective 3Φ Fault I_sc', iSc3Ph, 'A', { isPrimary: true, dimensionKey: 'current' });
    return {
      toolId: 'electrical_protection',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: 'Simplified Bolted 3Φ Fault Current',
      formulaTitle: 'Short-Circuit Fault Current',
      formulaLatex: 'I_{sc,3\\Phi} = \\frac{V_{LL}/\\sqrt{3}}{\\sqrt{R^2 + X^2}}',
      formulaPlain: 'I_sc = (V_LL/√3) / |Z_tot|',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [
        makeStep(1, 'Compute Fault Impedance', '|Z_tot| = √(R² + X²)', 'Sum upstream grid, transformer, and cable positive-sequence impedances.', `|Z_tot| = ${fmtEng(zTot)} Ω`),
        makeStep(2, 'Symmetrical 3Φ Fault Current', 'I_sc = V_ph / |Z_tot|', 'Steady RMS symmetrical bolted fault (excludes DC offset peak factor κ).', `I_sc = ${pM.formatted} (${fmtEng(iSc3Ph / 1000)} kA)`),
      ],
      warnings: [
        ...warnings,
        'Preliminary engineering estimate ONLY — does NOT replace certified IEC 60909 / IEEE C37 short-circuit study or arc-flash analysis.',
      ],
      assumptions: [
        'Solid bolted 3-phase symmetrical fault; zero fault arc impedance.',
        'Voltage factor c = 1.0 (IEC 60909 max fault studies apply c = 1.05 or 1.10).',
      ],
      limitations: [
        'Does not model motor contribution, DC offset asymmetrical peak current i_p, or detailed ground-fault zero-sequence impedance Z₀.',
      ],
      references: ['IEC 60909-0 Short-circuit currents in three-phase AC systems (simplified reference).'],
      timestamp: now,
    };
  }

  // fuse_selection
  const iLoad = assertPositive(toSI(Number(input.loadCurrent), input.currentUnit || 'A', 'Load current I_b'), 'Load current I_b');
  const designFactor = Number.isFinite(Number(input.safetyFactor)) && Number(input.safetyFactor) >= 1 ? Number(input.safetyFactor) : 1.25;
  const iMinFuse = iLoad * designFactor;
  const nominalIn = STANDARD_FUSE_RATINGS_A.find((r) => r >= iMinFuse) ?? Math.ceil(iMinFuse / 100) * 100;
  const tClear = Number.isFinite(Number(input.clearTimeS)) && Number(input.clearTimeS) > 0 ? Number(input.clearTimeS) : 0;
  const iFault = Number.isFinite(Number(input.faultCurrentA)) && Number(input.faultCurrentA) > 0 ? Number(input.faultCurrentA) : 0;
  const sec = [
    makeMetric('i_min', 'Minimum Continuous Rating', iMinFuse, 'A', { dimensionKey: 'current' }),
    makeMetric('ratio', 'Margin I_n / I_load', nominalIn / iLoad, '', { alreadyInUnit: true }),
  ];
  if (iFault > 0 && tClear > 0) {
    sec.push(makeMetric('i2t', 'Thermal Let-Through I²t (A²·s)', iFault * iFault * tClear, '', { alreadyInUnit: true }));
  }

  const pM = makeMetric('In', 'Preliminary Fuse/Breaker I_n', nominalIn, 'A', { isPrimary: true, dimensionKey: 'current' });
  return {
    toolId: 'electrical_protection',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: 'Preliminary Fuse / Breaker Selection',
    formulaTitle: 'Protective Device Sizing',
    formulaLatex: 'I_n \\ge k \\cdot I_b, \\quad E = I^2 t',
    formulaPlain: 'I_n ≥ k·I_b ; Thermal check I²t ≤ k²·S²',
    primaryMetric: pM,
    secondaryMetrics: sec,
    steps: [
      makeStep(1, 'Apply Continuous Load Factor', 'I_min = k·I_b', `Default continuous-duty margin k = ${fmtEng(designFactor)}.`, `I_min = ${fmtEng(iMinFuse)} A`),
      makeStep(2, 'Select Standard Frame Rating', 'Standard IEC/DIN step', 'Verify cable ampacity I_z ≥ I_n and upstream selectivity.', `Preliminary I_n = ${pM.formatted}`),
    ],
    warnings: ['Selectivity and tripping curves (B/C/D, gG/aM) MUST be verified against manufacturer time-current coordination (TCC) sheets.'],
    assumptions: ['Ambient temperature 30 °C; steady continuous load without high motor inrush.'],
    limitations: ['Does not replace full TCC coordination study or cable I²t withstand verification.'],
    references: ['IEC 60269 / IEC 60364-4-43 Overcurrent Protection Guidelines.'],
    timestamp: now,
  };
}
