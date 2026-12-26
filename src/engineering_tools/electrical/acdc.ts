import {
  EngineeringCalculationResult,
  EngineeringChartData,
  EngineeringStep,
} from '../shared/types';
import {
  assertFinite,
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export type ACDCMode = 'sinusoid_rms' | 'ac_vi_power' | 'dc_energy';

export interface ACDCInput {
  mode: ACDCMode;
  // Sinusoid
  ampSource: 'peak' | 'rms' | 'pp';
  amplitudeVal: number;
  voltageUnit: string;
  freqOrPeriodKind: 'freq' | 'period';
  frequency: number;
  freqUnit: string;
  period: number;
  timeUnit: string;
  phaseDeg: number;
  // AC V & I Power
  vRms: number;
  iRms: number;
  currentUnit: string;
  phaseDiffDeg: number; // θv - θi
  // DC Energy
  dcVoltage: number;
  dcCurrent: number;
  duration: number;
}

export function calculateACDC(input: ACDCInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  const vU = input.voltageUnit || 'V';
  const iU = input.currentUnit || 'A';

  if (input.mode === 'sinusoid_rms') {
    const rawAmp = assertPositive(Math.abs(toSI(input.amplitudeVal, vU, 'Amplitude')), 'Amplitude');
    let vp = 0;
    let vrms = 0;
    let vpp = 0;
    if (input.ampSource === 'peak') {
      vp = rawAmp;
      vrms = vp / Math.SQRT2;
      vpp = 2 * vp;
    } else if (input.ampSource === 'rms') {
      vrms = rawAmp;
      vp = vrms * Math.SQRT2;
      vpp = 2 * vp;
    } else {
      vpp = rawAmp;
      vp = vpp / 2;
      vrms = vp / Math.SQRT2;
    }

    const freqHz =
      input.freqOrPeriodKind === 'freq'
        ? assertPositive(toSI(input.frequency, input.freqUnit || 'Hz', 'Frequency'), 'Frequency')
        : 1 / assertPositive(toSI(input.period, input.timeUnit || 's', 'Period'), 'Period');
    const periodS = 1 / freqHz;
    const omega = 2 * Math.PI * freqHz;
    const phiDeg = assertFinite(input.phaseDeg, 'Phase angle');
    const phiRad = (phiDeg * Math.PI) / 180;
    const vAvgRect = (2 * vp) / Math.PI;

    const primary = makeMetric('vrms', 'RMS Voltage (V_rms)', vrms, vU, {
      isPrimary: true,
      dimensionKey: 'voltage',
    });

    // Generate 2 full cycles of waveform
    const tArr: number[] = [];
    const yArr: number[] = [];
    const vScale = toSI(1, vU);
    const totalMs = periodS * 2 * 1000;
    const N = 201;
    for (let k = 0; k < N; k++) {
      const t = (k / (N - 1)) * (2 * periodS);
      tArr.push(Number((t * 1000).toFixed(5)));
      yArr.push(Number(((vp * Math.sin(omega * t + phiRad)) / vScale).toFixed(5)));
    }

    steps.push(
      makeStep(1, 'Convert Amplitude Between Peak, Vpp & RMS', 'V_rms = V_p / √2', 'Relate sinusoidal steady-state amplitude metrics.', `V_p = ${fmtEng(vp)} V, V_rms = ${fmtEng(vrms)} V, V_pp = ${fmtEng(vpp)} V`),
      makeStep(2, 'Evaluate Frequency, Period & Angular Speed', 'T = 1/f ; ω = 2πf', 'Convert timing quantities cleanly to Hz, seconds, and rad/s.', `f = ${fmtEng(freqHz)} Hz, T = ${fmtEng(periodS * 1000)} ms, ω = ${fmtEng(omega)} rad/s`)
    );

    const chart: EngineeringChartData = {
      title: `AC Sinusoidal Waveform (${fmtEng(freqHz)} Hz, φ = ${phiDeg}°)`,
      xLabel: 'Time t',
      xUnit: 'ms',
      yLabel: `Instantaneous Voltage v(t)`,
      yUnit: vU,
      traces: [
        {
          id: 'v_wave',
          name: `v(t) [${vU}]`,
          x: tArr,
          y: yArr,
          color: '#FBBF24',
          unitLabel: vU,
        },
        {
          id: 'v_rms_line',
          name: `V_rms = ${primary.formatted}`,
          x: [0, totalMs],
          y: [vrms / vScale, vrms / vScale],
          color: '#38BDF8',
          dash: 'dash',
          unitLabel: vU,
        },
      ],
    };

    return {
      toolId: 'ac_dc',
      discipline: 'electrical',
      modeId: input.mode,
      modeLabel: 'AC Sinusoid (RMS / Peak / Frequency)',
      formulaTitle: 'Sinusoidal Steady-State Relations',
      formulaLatex: 'V_{\\text{rms}} = \\frac{V_p}{\\sqrt{2}}, \\quad T = \\frac{1}{f}, \\quad v(t) = V_p\\sin(2\\pi f t + \\phi)',
      formulaPlain: 'V_rms = V_p/√2 ; T = 1/f ; v(t) = V_p·sin(2πft + φ)',
      primaryMetric: primary,
      secondaryMetrics: [
        makeMetric('vp', 'Peak Voltage (V_p)', vp, vU, { dimensionKey: 'voltage' }),
        makeMetric('vpp', 'Peak-to-Peak (V_pp)', vpp, vU, { dimensionKey: 'voltage' }),
        makeMetric('vavg', 'Full-Wave Avg |V|', vAvgRect, vU, { dimensionKey: 'voltage' }),
        makeMetric('freq', 'Frequency (f)', freqHz, input.freqUnit || 'Hz', { dimensionKey: 'frequency' }),
        makeMetric('period', 'Period (T)', periodS, 'ms', { dimensionKey: 'time' }),
        makeMetric('omega', 'Angular Freq (ω)', omega, 'rad/s', { dimensionKey: 'angularVel' }),
      ],
      steps,
      warnings,
      assumptions: ['Pure undistorted sinusoidal AC waveform in steady-state condition.'],
      chart,
      timestamp: now,
    };
  }

  if (input.mode === 'ac_vi_power') {
    const vRms = assertPositive(toSI(input.vRms, vU, 'V_rms'), 'V_rms');
    const iRms = assertPositive(toSI(input.iRms, iU, 'I_rms'), 'I_rms');
    const freqHz = assertPositive(toSI(input.frequency || 50, input.freqUnit || 'Hz', 'Frequency'), 'Frequency');
    const thetaDeg = assertFinite(input.phaseDiffDeg, 'Phase difference θ');
    const thetaRad = (thetaDeg * Math.PI) / 180;

    const S = vRms * iRms;
    const P = S * Math.cos(thetaRad);
    const Q = S * Math.sin(thetaRad);
    const PF = Math.cos(thetaRad);
    const pfType = Math.abs(Q) < 1e-9 ? 'Unity (Resistive)' : Q > 0 ? 'Lagging (Inductive)' : 'Leading (Capacitive)';

    const pM = makeMetric('p_act', 'Active Power (P)', P, 'W', { isPrimary: true, dimensionKey: 'power' });
    const qM = makeMetric('q_react', 'Reactive Power (Q)', Q, 'var', { dimensionKey: 'reactivePower' });
    const sM = makeMetric('s_app', 'Apparent Power (S)', S, 'VA', { dimensionKey: 'apparentPower' });

    // Plot v(t) and i(t) over 2 cycles
    const periodS = 1 / freqHz;
    const omega = 2 * Math.PI * freqHz;
    const vp = vRms * Math.SQRT2;
    const ip = iRms * Math.SQRT2;
    const vScale = toSI(1, vU);
    const iScale = toSI(1, iU);
    const tArr: number[] = [];
    const vArr: number[] = [];
    const iArr: number[] = [];
    for (let k = 0; k < 201; k++) {
      const t = (k / 200) * 2 * periodS;
      tArr.push(Number((t * 1000).toFixed(4)));
      vArr.push(Number(((vp * Math.sin(omega * t)) / vScale).toFixed(4)));
      iArr.push(Number(((ip * Math.sin(omega * t - thetaRad)) / iScale).toFixed(4)));
    }

    steps.push(
      makeStep(1, 'Compute Apparent Power S', 'S = V_rms · I_rms', 'Multiply RMS voltage and current magnitudes.', `S = ${sM.formatted}`),
      makeStep(2, 'Resolve Active (P) & Reactive (Q) Power', 'P = S cos θ ; Q = S sin θ', `Phase difference θ = θ_v − θ_i = ${thetaDeg}° (${pfType}).`, `P = ${pM.formatted}, Q = ${qM.formatted}, PF = ${fmtEng(PF, 4)}`)
    );

    return {
      toolId: 'ac_dc',
      discipline: 'electrical',
      modeId: input.mode,
      modeLabel: 'AC Active, Reactive & Apparent Power',
      formulaTitle: 'AC Power Triangle',
      formulaLatex: 'S = V_{\\text{rms}} I_{\\text{rms}}, \\quad P = S\\cos\\theta, \\quad Q = S\\sin\\theta',
      formulaPlain: 'S = V_rms · I_rms ; P = S·cos(θ) ; Q = S·sin(θ)',
      primaryMetric: pM,
      secondaryMetrics: [
        qM,
        sM,
        {
          id: 'pf',
          label: 'Power Factor (cos θ)',
          value: PF,
          unitId: '',
          unitLabel: '',
          formatted: `${fmtEng(PF, 4)} (${pfType})`,
        },
      ],
      steps,
      warnings,
      chart: {
        title: `AC Voltage & Current Waveforms (θ = ${thetaDeg}° ${pfType})`,
        xLabel: 'Time t',
        xUnit: 'ms',
        yLabel: `Voltage v(t) [${vU}]`,
        yUnit: vU,
        y2Label: `Current i(t) [${iU}]`,
        y2Unit: iU,
        traces: [
          { id: 'vt', name: `v(t) [${vU}]`, x: tArr, y: vArr, color: '#FBBF24', unitLabel: vU, yaxis: 'y' },
          { id: 'it', name: `i(t) [${iU}]`, x: tArr, y: iArr, color: '#38BDF8', unitLabel: iU, yaxis: 'y2' },
        ],
      },
      timestamp: now,
    };
  }

  // DC Energy & Power
  const Vdc = assertFinite(toSI(input.dcVoltage, vU, 'DC Voltage'), 'DC Voltage');
  const Idc = assertFinite(toSI(input.dcCurrent, iU, 'DC Current'), 'DC Current');
  const tSec = assertPositive(toSI(input.duration, input.timeUnit || 'h', 'Duration'), 'Duration');
  const Pdc = Vdc * Idc;
  const Edc = Pdc * tSec;

  const eM = makeMetric('e_dc', 'Total DC Energy (E)', Edc, 'Wh', { isPrimary: true, dimensionKey: 'energy' });
  const pM = makeMetric('p_dc', 'DC Power (P)', Pdc, 'W', { dimensionKey: 'power' });

  steps.push(
    makeStep(1, 'Compute Steady DC Power', 'P = V · I', 'Multiply DC voltage and current.', `P = ${pM.formatted}`),
    makeStep(2, 'Integrate Energy Over Duration', 'E = P · t', `Multiply DC power by ${input.duration} ${input.timeUnit || 'h'}.`, `E = ${eM.formatted}`)
  );

  return {
    toolId: 'ac_dc',
    discipline: 'electrical',
    modeId: input.mode,
    modeLabel: 'DC Power & Energy',
    formulaTitle: 'Direct Current Power & Energy',
    formulaLatex: 'P = V_{\\text{DC}} I_{\\text{DC}}, \\quad E = P \\cdot t',
    formulaPlain: 'P = V × I ; E = P × t',
    primaryMetric: eM,
    secondaryMetrics: [
      pM,
      makeMetric('e_j', 'Energy (Joules)', Edc, 'J', { dimensionKey: 'energy' }),
      makeMetric('e_kwh', 'Energy (kWh)', Edc, 'kWh', { dimensionKey: 'energy' }),
    ],
    steps,
    warnings,
    timestamp: now,
  };
}
