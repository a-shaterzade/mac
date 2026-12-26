import {
  EngineeringCalculationResult,
  EngineeringChartData,
  EngineeringStep,
} from '../shared/types';
import {
  assertNonNegative,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export type ImpedanceTopology = 'series_rlc' | 'parallel_rlc';

export interface ImpedanceInput {
  topology: ImpedanceTopology;
  resistance: number;
  resistanceUnit: string;
  inductance: number;
  inductanceUnit: string;
  capacitance: number;
  capacitanceUnit: string;
  frequency: number;
  freqUnit: string;
}

export function calculateImpedance(input: ImpedanceInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  const rU = input.resistanceUnit || 'Ω';
  const lU = input.inductanceUnit || 'mH';
  const cU = input.capacitanceUnit || 'μF';
  const fU = input.freqUnit || 'Hz';

  const R = assertNonNegative(toSI(input.resistance, rU, 'Resistance R'), 'Resistance R');
  const L = assertNonNegative(toSI(input.inductance, lU, 'Inductance L'), 'Inductance L');
  const C = assertNonNegative(toSI(input.capacitance, cU, 'Capacitance C'), 'Capacitance C');
  const f = assertPositive(toSI(input.frequency, fU, 'Frequency f'), 'Frequency f');

  if (R === 0 && L === 0 && C === 0) {
    throw new EngineeringValidationError('At least one element (R, L, or C) must be non-zero.');
  }
  if (input.topology === 'parallel_rlc' && R === 0 && (L === 0 || C === 0)) {
    throw new EngineeringValidationError('Parallel topology with zero branch impedance shorts the circuit; ensure R > 0 or valid L, C.');
  }

  const omega = 2 * Math.PI * f;
  const XL = omega * L;
  const XC = C > 0 ? 1 / (omega * C) : 0;

  let Zre = 0;
  let Zim = 0;

  if (input.topology === 'series_rlc') {
    Zre = R;
    Zim = XL - (C > 0 ? XC : 0);
  } else {
    // Parallel Y = 1/R + j*(wC - 1/wL)
    let Gre = R > 0 ? 1 / R : 0;
    let Bim = (C > 0 ? omega * C : 0) - (L > 0 ? 1 / omega / L : 0);
    const yMagSq = Gre * Gre + Bim * Bim;
    if (yMagSq < 1e-24) {
      throw new EngineeringValidationError('Parallel tank is at ideal lossless resonance (Z → ∞); add parallel resistance R > 0 or shift frequency.');
    }
    Zre = Gre / yMagSq;
    Zim = -Bim / yMagSq;
  }

  const Zmag = Math.hypot(Zre, Zim);
  const phaseRad = Math.atan2(Zim, Zre);
  const phaseDeg = (phaseRad * 180) / Math.PI;
  const pf = Zmag > 0 ? Math.cos(phaseRad) : 1;

  const hasResonance = L > 0 && C > 0;
  const f0 = hasResonance ? 1 / (2 * Math.PI * Math.sqrt(L * C)) : 0;
  const Qfactor =
    hasResonance && R > 0
      ? input.topology === 'series_rlc'
        ? (1 / R) * Math.sqrt(L / C)
        : R * Math.sqrt(C / L)
      : 0;

  const zM = makeMetric('z_mag', 'Impedance Magnitude |Z|', Zmag, 'Ω', {
    isPrimary: true,
    dimensionKey: 'resistance',
  });
  const complexStr = `${fmtEng(Zre)} ${Zim >= 0 ? '+' : '−'} j${fmtEng(Math.abs(Zim))} Ω`;

  steps.push(
    makeStep(1, 'Compute Inductive & Capacitive Reactances', 'XL = 2πfL ; XC = 1/(2πfC)', 'Evaluate frequency-dependent reactances at f = ' + fmtEng(f) + ' Hz.', `XL = ${fmtEng(XL)} Ω, XC = ${C > 0 ? fmtEng(XC) + ' Ω' : 'Open (C=0)'}`),
    makeStep(
      2,
      input.topology === 'series_rlc' ? 'Combine Series Complex Impedance' : 'Invert Parallel Admittance Y = 1/Z',
      input.topology === 'series_rlc' ? 'Z = R + j(XL − XC)' : 'Z = (1/R + j(ωC − 1/ωL))⁻¹',
      'Compute real resistance component and imaginary reactive component.',
      `Z = ${complexStr}`,
      `Z = ${fmtEng(Zre)} ${Zim >= 0 ? '+' : '-'} j${fmtEng(Math.abs(Zim))}\\;\\Omega`
    ),
    makeStep(3, 'Polar Form & Resonance Check', '|Z| = √(R² + X²), θ = atan2(X, R)', hasResonance ? `Resonant frequency f₀ = ${fmtEng(f0)} Hz, Q = ${fmtEng(Qfactor)}.` : 'Single-reactive circuit has no LC resonance.', `|Z| = ${zM.formatted} ∠ ${fmtEng(phaseDeg, 4)}°`)
  );

  // Build frequency sweep chart around f (or f0)
  const fCenter = hasResonance ? f0 : f;
  const fStart = Math.max(1, fCenter * 0.1);
  const fEnd = fCenter * 3.0;
  const fx: number[] = [];
  const zCurve: number[] = [];
  const phCurve: number[] = [];
  const N = 160;
  for (let i = 0; i < N; i++) {
    const fi = fStart * Math.pow(fEnd / fStart, i / (N - 1));
    const wi = 2 * Math.PI * fi;
    let zr = R;
    let zi = wi * L - (C > 0 ? 1 / (wi * C) : 0);
    if (input.topology === 'parallel_rlc') {
      const g = R > 0 ? 1 / R : 0;
      const b = (C > 0 ? wi * C : 0) - (L > 0 ? 1 / (wi * L) : 0);
      const ym = g * g + b * b;
      zr = ym > 1e-18 ? g / ym : 1e9;
      zi = ym > 1e-18 ? -b / ym : 0;
    }
    fx.push(Number(fi.toFixed(3)));
    zCurve.push(Number(Math.hypot(zr, zi).toFixed(4)));
    phCurve.push(Number(((Math.atan2(zi, zr) * 180) / Math.PI).toFixed(3)));
  }

  const chart: EngineeringChartData = {
    title: `${input.topology === 'series_rlc' ? 'Series' : 'Parallel'} RLC Frequency Response`,
    xLabel: 'Frequency f',
    xUnit: 'Hz',
    yLabel: '|Z| (Ω)',
    yUnit: 'Ω',
    y2Label: 'Phase θ (deg)',
    y2Unit: 'deg',
    traces: [
      { id: 'zmag', name: '|Z(f)| [Ω]', x: fx, y: zCurve, color: '#FBBF24', unitLabel: 'Ω', yaxis: 'y' },
      { id: 'phase', name: 'Phase θ(f) [°]', x: fx, y: phCurve, color: '#38BDF8', dash: 'dash', unitLabel: '°', yaxis: 'y2' },
    ],
    keyPoints: [
      { x: Number(f.toFixed(3)), y: Number(Zmag.toFixed(4)), label: `Operating f=${fmtEng(f)} Hz`, traceId: 'zmag', color: '#34D399' },
    ],
    scaleOptions: {
      allowLogX: true,
      xScales: [
        { label: 'Hz', factor: 1, unit: 'Hz' },
        { label: 'kHz', factor: 1e-3, unit: 'kHz' },
      ],
    },
  };

  const secondaryMetrics = [
    { id: 'z_rect', label: 'Complex Z (R + jX)', value: Zre, unitId: '', unitLabel: '', formatted: complexStr },
    makeMetric('phase_deg', 'Phase Angle (θ)', phaseDeg, 'deg', { alreadyInUnit: true, dimensionKey: 'angle' }),
    makeMetric('xl', 'Inductive Reactance (XL)', XL, 'Ω', { dimensionKey: 'resistance' }),
    makeMetric('xc', 'Capacitive Reactance (XC)', XC, 'Ω', { dimensionKey: 'resistance' }),
    { id: 'pf', label: 'Power Factor (cos θ)', value: pf, unitId: '', unitLabel: '', formatted: fmtEng(pf, 4) },
  ];
  if (hasResonance) {
    secondaryMetrics.push(
      makeMetric('f0', 'Resonant Frequency (f₀)', f0, fU, { dimensionKey: 'frequency' }),
      { id: 'q_fac', label: 'Quality Factor (Q)', value: Qfactor, unitId: '', unitLabel: '', formatted: fmtEng(Qfactor, 4) }
    );
  }

  return {
    toolId: 'impedance',
    discipline: 'electrical',
    modeId: input.topology,
    modeLabel: input.topology === 'series_rlc' ? 'Series RLC Impedance' : 'Parallel RLC Impedance',
    formulaTitle: 'Complex AC Impedance & Resonance',
    formulaLatex: 'X_L = 2\\pi f L, \\quad X_C = \\frac{1}{2\\pi f C}, \\quad f_0 = \\frac{1}{2\\pi\\sqrt{LC}}',
    formulaPlain: 'XL = 2πfL ; XC = 1/(2πfC) ; f₀ = 1/(2π√(LC))',
    primaryMetric: zM,
    secondaryMetrics,
    steps,
    warnings,
    chart,
    timestamp: now,
  };
}
