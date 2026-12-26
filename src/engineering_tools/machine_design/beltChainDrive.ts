import { EngineeringCalculationResult } from '../shared/types';
import {
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateBeltChainDrive(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'belt_drive');
  const now = new Date().toISOString();

  if (mode === 'belt_drive') {
    const d1 = assertPositive(toSI(Number(input.d1), 'mm', 'Driver pulley D₁'), 'D₁');
    const d2 = assertPositive(toSI(Number(input.d2), 'mm', 'Driven pulley D₂'), 'D₂');
    const C = assertPositive(toSI(Number(input.centerDist), 'mm', 'Center distance C'), 'C');
    const n1 = assertPositive(Number(input.speedRpm), 'Driver speed n₁ (rpm)');
    const P = assertPositive(toSI(Number(input.power), input.powerUnit || 'kW', 'Transmitted power P'), 'P');
    const mu = Number.isFinite(Number(input.mu)) && Number(input.mu) > 0 ? Number(input.mu) : 0.3;

    if (C <= (d1 + d2) / 2) throw new EngineeringValidationError('Center distance C must exceed (D₁ + D₂)/2.');
    const ratio = d2 / d1;
    const n2 = n1 / ratio;
    const v = (Math.PI * d1 * n1) / 60;
    const L = 2 * C + (Math.PI / 2) * (d1 + d2) + ((d2 - d1) ** 2) / (4 * C);
    const theta1 = Math.PI - 2 * Math.asin(Math.abs(d2 - d1) / (2 * C));
    const fNet = P / v; // T1 - T2
    const expMu = Math.exp(mu * theta1);
    const T2 = fNet / (expMu - 1);
    const T1 = T2 + fNet;

    const pM = makeMetric('L_belt', 'Open Belt Length L', L, 'mm', { isPrimary: true, dimensionKey: 'length' });
    return {
      toolId: 'belt_chain_drive',
      discipline: 'machine_design',
      modeId: mode,
      modeLabel: 'Open Flat / V-Belt Drive',
      formulaTitle: 'Belt Drive Kinematics & Tensions',
      formulaLatex: 'L=2C+\\frac{\\pi}{2}(D_1+D_2)+\\frac{(D_2-D_1)^2}{4C}, \\quad \\frac{T_1}{T_2}=e^{\\mu\\theta}',
      formulaPlain: 'L = 2C + π(D₁+D₂)/2 + (D₂−D₁)²/(4C) ; T₁/T₂ = e^(μθ)',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('ratio', 'Speed Ratio D₂/D₁', ratio, '', { alreadyInUnit: true }),
        makeMetric('n2', 'Driven Speed n₂ (rpm)', n2, '', { alreadyInUnit: true }),
        makeMetric('v', 'Belt Velocity v', v, 'm/s', { dimensionKey: 'velocity' }),
        makeMetric('T1', 'Tight-Side Tension T₁', T1, 'N', { dimensionKey: 'force' }),
        makeMetric('T2', 'Slack-Side Tension T₂', T2, 'N', { dimensionKey: 'force' }),
        makeMetric('theta', 'Small Wrap Angle (deg)', (theta1 * 180) / Math.PI, 'deg', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Belt Length & Wrap Angle', 'Open belt geometry', `Computed from D₁=${fmtEng(d1 * 1000)} mm, D₂=${fmtEng(d2 * 1000)} mm, C=${fmtEng(C * 1000)} mm.`, `L = ${pM.formatted}, θ₁ = ${fmtEng((theta1 * 180) / Math.PI)}°`),
        makeStep(2, 'Capstan Friction Tensions', 'T₁ − T₂ = P/v ; T₁/T₂ = e^(μθ)', `Centrifugal tension ignored; μ = ${fmtEng(mu)}.`, `T₁ = ${fmtEng(T1)} N, T₂ = ${fmtEng(T2)} N`),
      ],
      warnings: v > 30 ? ['Belt speed exceeds 30 m/s; centrifugal belt tension F_c = mv² becomes significant.'] : [],
      assumptions: ['Flat belt friction formula (for V-belts, replace μ by μ/sin(groove half-angle)).', 'Zero creep/slip assumed in speed ratio.'],
      references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design (Ch. 17).'],
      timestamp: now,
    };
  }

  // chain_drive
  const z1 = assertPositive(Number(input.z1), 'Driver sprocket teeth z₁');
  const z2 = assertPositive(Number(input.z2), 'Driven sprocket teeth z₂');
  const pitchMm = assertPositive(Number(input.pitchMm), 'Chain pitch p (mm)');
  const cPitch = Number.isFinite(Number(input.centerPitches)) && Number(input.centerPitches) > 0 ? Number(input.centerPitches) : 30;
  const n1 = assertPositive(Number(input.speedRpm), 'Driver speed n₁ (rpm)');
  const P = assertPositive(toSI(Number(input.power), input.powerUnit || 'kW', 'Transmitted power P'), 'P');

  const ratio = z2 / z1;
  const n2 = n1 / ratio;
  const d1Mm = pitchMm / Math.sin(Math.PI / z1);
  const v = (z1 * (pitchMm / 1000) * n1) / 60;
  const F = P / v;
  const links = 2 * cPitch + (z1 + z2) / 2 + ((z2 - z1) / (2 * Math.PI)) ** 2 / cPitch;

  const pM = makeMetric('F_chain', 'Chain Working Tension F', F, 'N', { isPrimary: true, dimensionKey: 'force' });
  return {
    toolId: 'belt_chain_drive',
    discipline: 'machine_design',
    modeId: mode,
    modeLabel: 'Roller Chain Drive',
    formulaTitle: 'Chain Geometry & Tension',
    formulaLatex: 'v=\\frac{z_1 p n_1}{60}, \\quad F=\\frac{P}{v}, \\quad L_p=2C_p+\\frac{z_1+z_2}{2}+\\frac{(z_2-z_1)^2}{4\\pi^2 C_p}',
    formulaPlain: 'v = z₁·p·n₁/60 ; F = P/v',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('ratio', 'Speed Ratio z₂/z₁', ratio, '', { alreadyInUnit: true }),
      makeMetric('n2', 'Driven Speed n₂ (rpm)', n2, '', { alreadyInUnit: true }),
      makeMetric('v', 'Chain Speed v', v, 'm/s', { dimensionKey: 'velocity' }),
      makeMetric('d1', 'Sprocket Pitch Dia d₁ (mm)', d1Mm, '', { alreadyInUnit: true }),
      makeMetric('links', 'Chain Length (pitches)', Math.ceil(links), '', { alreadyInUnit: true }),
    ],
    steps: [
      makeStep(1, 'Kinematics & Tension', 'v = z₁·p·n₁/60 ; F = P/v', 'Nominal sprocket tension neglecting chordal action.', `v = ${fmtEng(v)} m/s, F = ${pM.formatted}`),
    ],
    warnings: z1 < 17 ? ['Driver sprocket has fewer than 17 teeth; chordal speed variation and chain wear increase.'] : [],
    assumptions: ['Uniform steady load (apply service factor K_s for shock/pulsating drives).'],
    references: ['Budynas & Nisbett, Shigley’s Mechanical Engineering Design (Ch. 17.5).'],
    timestamp: now,
  };
}
