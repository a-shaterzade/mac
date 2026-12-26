import { EngineeringCalculationResult, EngineeringChartData } from '../shared/types';
import {
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateFilters(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'rc_lowpass');
  const now = new Date().toISOString();

  if (mode === 'rc_lowpass' || mode === 'rc_highpass') {
    const R = assertPositive(toSI(Number(input.resistance), input.resistanceUnit || 'Ω', 'Resistance R'), 'Resistance R');
    const C = assertPositive(toSI(Number(input.capacitance), input.capacitanceUnit || 'μF', 'Capacitance C'), 'Capacitance C');
    const fc = 1 / (2 * Math.PI * R * C);
    const isLP = mode === 'rc_lowpass';

    const fs: number[] = [];
    const magDb: number[] = [];
    const fStart = fc / 100;
    const fEnd = fc * 100;
    for (let i = 0; i <= 60; i++) {
      const f = fStart * Math.pow(fEnd / fStart, i / 60);
      const ratio = f / fc;
      const hMag = isLP ? 1 / Math.sqrt(1 + ratio * ratio) : ratio / Math.sqrt(1 + ratio * ratio);
      fs.push(Number(f.toPrecision(4)));
      magDb.push(20 * Math.log10(Math.max(hMag, 1e-12)));
    }
    const chart: EngineeringChartData = {
      title: isLP ? 'RC Low-Pass Bode Magnitude' : 'RC High-Pass Bode Magnitude',
      xLabel: 'Frequency f',
      xUnit: 'Hz',
      yLabel: '|H(jω)|',
      yUnit: 'dB',
      traces: [{ id: 'db', name: 'Magnitude (dB)', x: fs, y: magDb, color: '#38BDF8' }],
      keyPoints: [{ x: fc, y: -3.01, label: `f_c = ${fmtEng(fc, 3)} Hz`, color: '#FBBF24' }],
      scaleOptions: { allowLogX: true },
    };

    const pM = makeMetric('fc', 'Cutoff Frequency f_c (−3 dB)', fc, 'Hz', { isPrimary: true, dimensionKey: 'frequency' });
    return {
      toolId: 'filters',
      discipline: 'electrical',
      modeId: mode,
      modeLabel: isLP ? '1st-Order RC Low-Pass Filter' : '1st-Order RC High-Pass Filter',
      formulaTitle: isLP ? 'RC Low-Pass Response' : 'RC High-Pass Response',
      formulaLatex: isLP ? 'f_c = \\frac{1}{2\\pi R C}, \\quad |H|=\\frac{1}{\\sqrt{1+(f/f_c)^2}}' : 'f_c = \\frac{1}{2\\pi R C}, \\quad |H|=\\frac{f/f_c}{\\sqrt{1+(f/f_c)^2}}',
      formulaPlain: 'f_c = 1 / (2πRC) ; ±20 dB/decade roll-off',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('tau', 'Time Constant τ = RC', R * C, 's', { dimensionKey: 'time' }),
        makeMetric('wc', 'Angular Cutoff ω_c (rad/s)', 2 * Math.PI * fc, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Compute −3 dB Cutoff', 'f_c = 1 / (2πRC)', 'Half-power point where |H| = 1/√2 (−3.01 dB).', `f_c = ${pM.formatted}`),
      ],
      warnings: [],
      assumptions: ['Unloaded ideal passive RC network (infinite load impedance).'],
      references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 14).'],
      chart,
      timestamp: now,
    };
  }

  // rlc_bandpass or rlc_bandstop
  const R = assertPositive(toSI(Number(input.resistance), input.resistanceUnit || 'Ω', 'Resistance R'), 'Resistance R');
  const L = assertPositive(toSI(Number(input.inductance), input.inductanceUnit || 'mH', 'Inductance L'), 'Inductance L');
  const C = assertPositive(toSI(Number(input.capacitance), input.capacitanceUnit || 'μF', 'Capacitance C'), 'Capacitance C');
  const w0 = 1 / Math.sqrt(L * C);
  const f0 = w0 / (2 * Math.PI);
  const bwHz = R / (2 * Math.PI * L);
  const Q = f0 / bwHz;
  const fL = f0 * (Math.sqrt(1 + 1 / (4 * Q * Q)) - 1 / (2 * Q));
  const fH = f0 * (Math.sqrt(1 + 1 / (4 * Q * Q)) + 1 / (2 * Q));
  const isBP = mode === 'rlc_bandpass';

  const fs: number[] = [];
  const magDb: number[] = [];
  const fStart = Math.max(f0 / 20, 1e-3);
  const fEnd = f0 * 20;
  for (let i = 0; i <= 70; i++) {
    const f = fStart * Math.pow(fEnd / fStart, i / 70);
    const w = 2 * Math.PI * f;
    const x = w * L - 1 / (w * C);
    const hMag = isBP ? R / Math.hypot(R, x) : Math.abs(x) / Math.hypot(R, x);
    fs.push(Number(f.toPrecision(4)));
    magDb.push(20 * Math.log10(Math.max(hMag, 1e-4)));
  }

  const chart: EngineeringChartData = {
    title: isBP ? 'RLC Band-Pass Response' : 'RLC Band-Stop (Notch) Response',
    xLabel: 'Frequency f',
    xUnit: 'Hz',
    yLabel: '|H(jω)|',
    yUnit: 'dB',
    traces: [{ id: 'db', name: 'Magnitude (dB)', x: fs, y: magDb, color: '#34D399' }],
    keyPoints: [{ x: f0, y: isBP ? 0 : -40, label: `f₀ = ${fmtEng(f0, 3)} Hz`, color: '#FBBF24' }],
    scaleOptions: { allowLogX: true },
  };

  const pM = makeMetric('f0', 'Center Frequency f₀', f0, 'Hz', { isPrimary: true, dimensionKey: 'frequency' });
  return {
    toolId: 'filters',
    discipline: 'electrical',
    modeId: mode,
    modeLabel: isBP ? 'Series RLC Band-Pass Filter' : 'Series RLC Band-Stop (Notch) Filter',
    formulaTitle: isBP ? 'Band-Pass Response' : 'Band-Stop Response',
    formulaLatex: 'f_0=\\frac{1}{2\\pi\\sqrt{LC}}, \\quad BW=\\frac{R}{2\\pi L}, \\quad Q=\\frac{f_0}{BW}',
    formulaPlain: 'f₀ = 1/(2π√LC) ; BW = R/(2πL) ; Q = f₀/BW',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('bw', 'Bandwidth BW (−3 dB)', bwHz, 'Hz', { dimensionKey: 'frequency' }),
      makeMetric('Q', 'Quality Factor Q', Q, '', { alreadyInUnit: true }),
      makeMetric('fL', 'Lower Cutoff f_L', fL, 'Hz', { dimensionKey: 'frequency' }),
      makeMetric('fH', 'Upper Cutoff f_H', fH, 'Hz', { dimensionKey: 'frequency' }),
    ],
    steps: [
      makeStep(1, 'Resonant Center & Bandwidth', 'f₀ = 1/(2π√LC)', 'Half-power frequencies satisfy f_L·f_H = f₀².', `f₀ = ${pM.formatted}, BW = ${fmtEng(bwHz)} Hz, Q = ${fmtEng(Q)}`),
    ],
    warnings: [],
    assumptions: ['Series passive RLC topology with ideal lossless inductor & capacitor.'],
    references: ['Alexander & Sadiku, Fundamentals of Electric Circuits (Ch. 14).'],
    chart,
    timestamp: now,
  };
}
