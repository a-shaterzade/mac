import { cAbs, cAdd, cArgDeg, cDiv, cPolar } from '../shared/engineeringCore';
import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateThreePhaseAdvanced(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'balanced_wye');
  const now = new Date().toISOString();

  if (mode === 'balanced_wye' || mode === 'balanced_delta') {
    const vL = assertPositive(toSI(Number(input.vLine), input.voltageUnit || 'V', 'Line voltage V_L'), 'V_L');
    const rPh = Number.isFinite(Number(input.rPhase)) && Number(input.rPhase) >= 0 ? toSI(Number(input.rPhase), input.resistanceUnit || 'Ω', 'Phase R') : 0;
    const xPh = Number.isFinite(Number(input.xPhase)) ? toSI(Number(input.xPhase), input.resistanceUnit || 'Ω', 'Phase X') : 0;
    const zMag = Math.hypot(rPh, xPh);
    if (zMag < 1e-12) throw new Error('Phase impedance |Z| must be greater than zero.');
    const theta = Math.atan2(xPh, rPh);
    const pf = Math.cos(theta);
    const isWye = mode === 'balanced_wye';

    const vPh = isWye ? vL / Math.sqrt(3) : vL;
    const iPh = vPh / zMag;
    const iL = isWye ? iPh : iPh * Math.sqrt(3);
    const S = Math.sqrt(3) * vL * iL;
    const P = S * Math.cos(theta);
    const Q = S * Math.sin(theta);

    const pM = makeMetric('P', 'Total Active Power P', P, 'W', { isPrimary: true, dimensionKey: 'power' });
    return {
      toolId: 'three_phase_advanced',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: isWye ? 'Balanced 3-Phase Wye (Y)' : 'Balanced 3-Phase Delta (Δ)',
      formulaTitle: isWye ? '3-Phase Wye Load' : '3-Phase Delta Load',
      formulaLatex: isWye ? 'V_{ph}=\\frac{V_L}{\\sqrt{3}},\\; I_L=I_{ph},\\; P=\\sqrt{3}V_LI_L\\cos\\theta' : 'V_{ph}=V_L,\\; I_L=\\sqrt{3}I_{ph},\\; P=\\sqrt{3}V_LI_L\\cos\\theta',
      formulaPlain: isWye ? 'Y: V_ph = V_L/√3 ; I_L = I_ph' : 'Δ: V_ph = V_L ; I_L = √3·I_ph',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('iL', 'Line Current I_L', iL, 'A', { dimensionKey: 'current' }),
        makeMetric('iPh', 'Phase Current I_ph', iPh, 'A', { dimensionKey: 'current' }),
        makeMetric('vPh', 'Phase Voltage V_ph', vPh, 'V', { dimensionKey: 'voltage' }),
        makeMetric('S', 'Apparent Power S', S, 'VA', { dimensionKey: 'apparentPower' }),
        makeMetric('Q', 'Reactive Power Q', Q, 'var', { dimensionKey: 'reactivePower' }),
        makeMetric('pf', 'Power Factor cosθ', pf, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Phase Impedance & Voltage', isWye ? 'V_ph = V_L/√3' : 'V_ph = V_L', 'Magnitude and angle of load impedance Z = R + jX.', `|Z| = ${fmtEng(zMag)} Ω ∠${fmtEng((theta * 180) / Math.PI)}°`),
        makeStep(2, 'Currents & 3-Phase Power', 'P = √3·V_L·I_L·PF', 'Balanced positive-sequence calculation.', `I_L = ${fmtEng(iL)} A, P = ${pM.formatted}`),
      ],
      warnings: [],
      assumptions: ['Balanced positive-sequence ABC sinusoidal supply; identical impedances across phases.'],
      references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 12).'],
      timestamp: now,
    };
  }

  // unbalanced_wye (4-wire grounded neutral)
  const vL = assertPositive(toSI(Number(input.vLine), input.voltageUnit || 'V', 'Line voltage V_L'), 'V_L');
  const vPhMag = vL / Math.sqrt(3);
  const vA = cPolar(vPhMag, 0);
  const vB = cPolar(vPhMag, -120);
  const vC = cPolar(vPhMag, 120);

  const zA = { re: assertPositive(Number(input.ra), 'Phase A Resistance R_A'), im: Number.isFinite(Number(input.xa)) ? Number(input.xa) : 0 };
  const zB = { re: assertPositive(Number(input.rb), 'Phase B Resistance R_B'), im: Number.isFinite(Number(input.xb)) ? Number(input.xb) : 0 };
  const zC = { re: assertPositive(Number(input.rc), 'Phase C Resistance R_C'), im: Number.isFinite(Number(input.xc)) ? Number(input.xc) : 0 };

  const iA = cDiv(vA, zA);
  const iB = cDiv(vB, zB);
  const iC = cDiv(vC, zC);
  const iN = cAdd(cAdd(iA, iB), iC);

  const pTot =
    cAbs(iA) ** 2 * zA.re +
    cAbs(iB) ** 2 * zB.re +
    cAbs(iC) ** 2 * zC.re;

  const pM = makeMetric('iN', 'Neutral Current |I_N|', cAbs(iN), 'A', { isPrimary: true, dimensionKey: 'current' });
  return {
    toolId: 'three_phase_advanced',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: 'Unbalanced 3-Phase 4-Wire Wye',
    formulaTitle: 'Unbalanced Y-Load Phasor Sum',
    formulaLatex: '\\vec{I}_N = \\vec{I}_A + \\vec{I}_B + \\vec{I}_C',
    formulaPlain: 'I_N = V_A/Z_A + V_B/Z_B + V_C/Z_C',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('iA', '|I_A| (Phase A)', cAbs(iA), 'A', { dimensionKey: 'current' }),
      makeMetric('iB', '|I_B| (Phase B)', cAbs(iB), 'A', { dimensionKey: 'current' }),
      makeMetric('iC', '|I_C| (Phase C)', cAbs(iC), 'A', { dimensionKey: 'current' }),
      makeMetric('angN', 'Neutral Angle ∠I_N (deg)', cArgDeg(iN), 'deg', { alreadyInUnit: true }),
      makeMetric('P_tot', 'Total Active Power', pTot, 'W', { dimensionKey: 'power' }),
    ],
    steps: [
      makeStep(1, 'Compute Phase Currents', 'I_k = V_k / Z_k', 'ABC sequence: 0°, −120°, +120°.', `|I_A|=${fmtEng(cAbs(iA))} A, |I_B|=${fmtEng(cAbs(iB))} A, |I_C|=${fmtEng(cAbs(iC))} A`),
      makeStep(2, 'Vector Sum for Neutral Current', 'I_N = I_A + I_B + I_C', 'Zero only when the three phase loads are balanced.', `|I_N| = ${pM.formatted} ∠${fmtEng(cArgDeg(iN))}°`),
    ],
    warnings: [],
    assumptions: ['4-wire solid-neutral system (negligible neutral conductor impedance Z_n = 0).'],
    references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 12.7).'],
    timestamp: now,
  };
}
