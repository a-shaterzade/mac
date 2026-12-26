import {
  EngineeringCalculationResult,
  EngineeringChartData,
  EngineeringStep,
} from '../shared/types';
import {
  assertFinite,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export type ThermoCycleType = 'carnot' | 'otto' | 'diesel' | 'rankine';

export interface ThermoCyclesInput {
  cycleType: ThermoCycleType;
  tempUnit: string;
  pressureUnit: string;
  energyUnit: string;
  // Carnot
  tHot: number;
  tCold: number;
  qInCarnot: number;
  // Otto & Diesel
  t1: number;
  p1: number;
  compressionRatio: number; // r = V1/V2
  gamma: number; // k = cp/cv
  cvKJPerKgK: number;
  cpKJPerKgK: number;
  qInSpecificKJPerKg: number; // Otto heat addition
  cutoffRatio: number; // Diesel rc = V3/V2 > 1
  // Rankine (verified saturated/superheated anchor points OR explicit user h1..h4)
  rankineSubMode: 'steam_anchor' | 'explicit_enthalpies';
  pBoilerKPa: number; // supported: 500..15000 kPa
  pCondenserKPa: number; // supported: 5..100 kPa
  h1?: number; // kJ/kg (condenser exit saturated liquid)
  h2?: number; // kJ/kg (pump exit)
  h3?: number; // kJ/kg (turbine inlet)
  h4?: number; // kJ/kg (turbine exit)
}

interface SteamAnchorRow {
  pKPa: number;
  tSatC: number;
  hfKJ: number;
  hgKJ: number;
  vfM3Kg: number;
  sf: number;
  sg: number;
}

// Verified ASME/NIST Saturated Water-Steam Anchor Table (5 kPa to 15,000 kPa)
const STEAM_SAT_ANCHORS: SteamAnchorRow[] = [
  { pKPa: 5, tSatC: 32.87, hfKJ: 137.75, hgKJ: 2560.7, vfM3Kg: 0.001005, sf: 0.4762, sg: 8.3938 },
  { pKPa: 10, tSatC: 45.81, hfKJ: 191.81, hgKJ: 2583.9, vfM3Kg: 0.001010, sf: 0.6492, sg: 8.1488 },
  { pKPa: 20, tSatC: 60.06, hfKJ: 251.42, hgKJ: 2608.9, vfM3Kg: 0.001017, sf: 0.8320, sg: 7.9073 },
  { pKPa: 50, tSatC: 81.32, hfKJ: 340.54, hgKJ: 2645.2, vfM3Kg: 0.001030, sf: 1.0912, sg: 7.5931 },
  { pKPa: 101.325, tSatC: 99.97, hfKJ: 419.06, hgKJ: 2675.6, vfM3Kg: 0.001043, sf: 1.3069, sg: 7.3542 },
  { pKPa: 500, tSatC: 151.83, hfKJ: 640.09, hgKJ: 2748.1, vfM3Kg: 0.001093, sf: 1.8604, sg: 6.8207 },
  { pKPa: 1000, tSatC: 179.88, hfKJ: 762.51, hgKJ: 2777.1, vfM3Kg: 0.001127, sf: 2.1381, sg: 6.5850 },
  { pKPa: 2000, tSatC: 212.38, hfKJ: 908.47, hgKJ: 2798.3, vfM3Kg: 0.001177, sf: 2.4467, sg: 6.3390 },
  { pKPa: 4000, tSatC: 250.35, hfKJ: 1087.4, hgKJ: 2800.8, vfM3Kg: 0.001252, sf: 2.7966, sg: 6.0696 },
  { pKPa: 8000, tSatC: 295.01, hfKJ: 1317.1, hgKJ: 2758.7, vfM3Kg: 0.001384, sf: 3.2077, sg: 5.7450 },
  { pKPa: 10000, tSatC: 311.00, hfKJ: 1407.8, hgKJ: 2725.5, vfM3Kg: 0.001452, sf: 3.3603, sg: 5.6159 },
  { pKPa: 15000, tSatC: 342.16, hfKJ: 1610.3, hgKJ: 2610.7, vfM3Kg: 0.001657, sf: 3.6848, sg: 5.3106 },
];

function interpolateSteamRow(pKPa: number): SteamAnchorRow {
  if (pKPa < 5 || pKPa > 15000) {
    throw new EngineeringValidationError(
      `Boiler/Condenser pressure ${pKPa} kPa is outside the documented saturated Rankine steam table bounds [5 kPa, 15,000 kPa]. Use Explicit Enthalpies mode for out-of-range states.`
    );
  }
  for (let i = 0; i < STEAM_SAT_ANCHORS.length - 1; i++) {
    const a = STEAM_SAT_ANCHORS[i];
    const b = STEAM_SAT_ANCHORS[i + 1];
    if (pKPa >= a.pKPa && pKPa <= b.pKPa) {
      const f = (pKPa - a.pKPa) / (b.pKPa - a.pKPa);
      return {
        pKPa,
        tSatC: a.tSatC + f * (b.tSatC - a.tSatC),
        hfKJ: a.hfKJ + f * (b.hfKJ - a.hfKJ),
        hgKJ: a.hgKJ + f * (b.hgKJ - a.hgKJ),
        vfM3Kg: a.vfM3Kg + f * (b.vfM3Kg - a.vfM3Kg),
        sf: a.sf + f * (b.sf - a.sf),
        sg: a.sg + f * (b.sg - a.sg),
      };
    }
  }
  return STEAM_SAT_ANCHORS[STEAM_SAT_ANCHORS.length - 1];
}

export function calculateThermoCycle(input: ThermoCyclesInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();
  const tU = input.tempUnit || 'K';
  const eU = input.energyUnit || 'kJ';

  if (input.cycleType === 'carnot') {
    const TH = toSI(input.tHot, tU, 'Hot Reservoir TH');
    const TC = toSI(input.tCold, tU, 'Cold Reservoir TC');
    if (TH <= 0 || TC <= 0) throw new EngineeringValidationError('Reservoir temperatures must be above 0 K.');
    if (TH <= TC) throw new EngineeringValidationError('Hot reservoir TH must be strictly greater than cold reservoir TC.');
    const qInSI = assertPositive(toSI(input.qInCarnot, eU, 'Heat Input Qin'), 'Heat Input Qin');

    const eta = 1 - TC / TH;
    const wNetSI = eta * qInSI;
    const qOutSI = qInSI - wNetSI;
    const etaPct = eta * 100;

    steps.push(
      makeStep(1, 'Convert Reservoir Temperatures to Kelvin', 'Absolute Kelvin Required', 'Carnot efficiency depends strictly on absolute thermodynamic temperatures.', `TH = ${fmtEng(TH)} K, TC = ${fmtEng(TC)} K`),
      makeStep(2, 'Compute Carnot Thermal Efficiency', 'η_Carnot = 1 − TC / TH', 'Theoretical maximum reversible heat engine efficiency.', `η = 1 − ${fmtEng(TC)}/${fmtEng(TH)} = ${fmtEng(etaPct, 4)}%`),
      makeStep(3, 'Evaluate Net Work & Rejected Heat', 'W_net = η·Q_in ; Q_out = Q_in − W_net', 'First Law energy balance over complete cycle.', `W_net = ${fmtEng(fromSIorScale(wNetSI, eU))} ${eU}, Q_out = ${fmtEng(fromSIorScale(qOutSI, eU))} ${eU}`)
    );

    return {
      toolId: 'thermo_cycles',
      discipline: 'thermodynamics',
      modeId: 'carnot',
      modeLabel: 'Carnot Reversible Heat Engine',
      formulaTitle: 'Carnot Efficiency & Energy Balance',
      formulaLatex: '\\eta_{\\text{Carnot}} = 1 - \\frac{T_C}{T_H}, \\quad W_{\\text{net}} = \\eta \\, Q_{\\text{in}}',
      formulaPlain: 'η = 1 − TC/TH ; W_net = η·Q_in ; Q_out = Q_in − W_net',
      primaryMetric: { id: 'eta', label: 'Thermal Efficiency (η)', value: etaPct, unitId: '', unitLabel: '%', formatted: `${fmtEng(etaPct, 4)}%`, isPrimary: true },
      secondaryMetrics: [
        makeMetric('w_net', 'Net Work Output (W_net)', wNetSI, eU, { dimensionKey: 'energy' }),
        makeMetric('q_out', 'Heat Rejected (Q_out)', qOutSI, eU, { dimensionKey: 'energy' }),
        makeMetric('th_k', 'TH (Kelvin)', TH, 'K', { dimensionKey: 'temperature' }),
        makeMetric('tc_k', 'TC (Kelvin)', TC, 'K', { dimensionKey: 'temperature' }),
      ],
      steps,
      warnings,
      assumptions: [
        'Internally and externally reversible Carnot cycle (2 isothermal + 2 isentropic processes).',
        'Represents the thermodynamic upper-bound efficiency between reservoirs TH and TC.',
      ],
      limitations: ['Real engines experience irreversibilities, friction, and finite-ΔT heat transfer, yielding η < η_Carnot.'],
      timestamp: now,
    };
  }

  if (input.cycleType === 'otto') {
    const r = assertPositive(input.compressionRatio, 'Compression ratio r');
    if (r <= 1) throw new EngineeringValidationError('Compression ratio r = V1/V2 must exceed 1.');
    const k = assertPositive(input.gamma, 'Specific heat ratio γ');
    if (k <= 1) throw new EngineeringValidationError('Specific heat ratio γ must exceed 1.');
    const cv = assertPositive(input.cvKJPerKgK, 'Specific heat cv (kJ/kg·K)');
    const qIn = assertPositive(input.qInSpecificKJPerKg, 'Heat addition q_in (kJ/kg)');
    const T1 = toSI(input.t1, tU, 'Initial Temperature T1');
    const P1 = assertPositive(toSI(input.p1, input.pressureUnit || 'kPa', 'Initial Pressure P1'), 'Initial Pressure P1');
    if (T1 <= 0) throw new EngineeringValidationError('T1 must exceed 0 K.');

    // State 1 -> 2 (isentropic compression)
    const T2 = T1 * Math.pow(r, k - 1);
    const P2 = P1 * Math.pow(r, k);
    // State 2 -> 3 (constant volume heat addition): q_in = cv*(T3 - T2)
    const T3 = T2 + qIn / cv;
    const P3 = P2 * (T3 / T2);
    // State 3 -> 4 (isentropic expansion)
    const T4 = T3 / Math.pow(r, k - 1);
    const P4 = P3 / Math.pow(r, k);

    const qOut = cv * (T4 - T1);
    const wNet = qIn - qOut;
    const eta = 1 - Math.pow(r, 1 - k);
    const etaPct = eta * 100;

    // P-v normalized cycle plot (v2 = 1, v1 = r)
    const vPts: number[] = [];
    const pPts: number[] = [];
    const pScale = toSI(1, input.pressureUnit || 'kPa');
    // 1->2 compression
    for (let i = 0; i <= 20; i++) {
      const v = r - ((r - 1) * i) / 20;
      const p = P1 * Math.pow(r / v, k);
      vPts.push(Number(v.toFixed(4)));
      pPts.push(Number((p / pScale).toFixed(3)));
    }
    // 2->3 constant volume heating
    vPts.push(1);
    pPts.push(Number((P3 / pScale).toFixed(3)));
    // 3->4 expansion
    for (let i = 1; i <= 20; i++) {
      const v = 1 + ((r - 1) * i) / 20;
      const p = P3 * Math.pow(1 / v, k);
      vPts.push(Number(v.toFixed(4)));
      pPts.push(Number((p / pScale).toFixed(3)));
    }
    // 4->1 constant volume rejection
    vPts.push(r);
    pPts.push(Number((P1 / pScale).toFixed(3)));

    steps.push(
      makeStep(1, 'Isentropic Compression (1 → 2)', 'T2 = T1·r^(γ−1) ; P2 = P1·r^γ', `Compression ratio r = ${r}, γ = ${k}.`, `T2 = ${fmtEng(T2)} K, P2 = ${fmtEng(P2 / pScale)} ${input.pressureUnit || 'kPa'}`),
      makeStep(2, 'Constant-Volume Heat Addition (2 → 3)', 'T3 = T2 + q_in / cv', `Heat input q_in = ${qIn} kJ/kg.`, `T3 = ${fmtEng(T3)} K, P3 = ${fmtEng(P3 / pScale)} ${input.pressureUnit || 'kPa'}`),
      makeStep(3, 'Isentropic Expansion (3 → 4) & Cycle Output', 'η = 1 − r^(1−γ) ; w_net = q_in − q_out', `T4 = ${fmtEng(T4)} K ⇒ q_out = ${fmtEng(qOut)} kJ/kg.`, `η = ${fmtEng(etaPct, 4)}%, w_net = ${fmtEng(wNet)} kJ/kg`)
    );

    const chart: EngineeringChartData = {
      title: `Ideal Otto Cycle P–V Diagram (r = ${r}, η = ${fmtEng(etaPct, 4)}%)`,
      xLabel: 'Relative Volume (V / V_min)',
      xUnit: 'V/V₂',
      yLabel: `Pressure (${input.pressureUnit || 'kPa'})`,
      yUnit: input.pressureUnit || 'kPa',
      traces: [{ id: 'otto_pv', name: 'P–V Cycle Loop', x: vPts, y: pPts, color: '#22D3EE', unitLabel: input.pressureUnit || 'kPa' }],
      keyPoints: [
        { x: r, y: Number((P1 / pScale).toFixed(3)), label: 'State 1', traceId: 'otto_pv', color: '#38BDF8' },
        { x: 1, y: Number((P3 / pScale).toFixed(3)), label: `State 3 (T3=${fmtEng(T3)} K)`, traceId: 'otto_pv', color: '#FBBF24' },
      ],
    };

    return {
      toolId: 'thermo_cycles',
      discipline: 'thermodynamics',
      modeId: 'otto',
      modeLabel: 'Ideal Air-Standard Otto Cycle',
      formulaTitle: 'Otto Cycle Thermal Efficiency & States',
      formulaLatex: '\\eta_{\\text{Otto}} = 1 - \\frac{1}{r^{\\gamma - 1}}, \\quad w_{\\text{net}} = q_{\\text{in}} - q_{\\text{out}}',
      formulaPlain: 'η_Otto = 1 − r^(1−γ) ; w_net = q_in − q_out',
      primaryMetric: { id: 'eta_otto', label: 'Thermal Efficiency (η)', value: etaPct, unitId: '', unitLabel: '%', formatted: `${fmtEng(etaPct, 4)}%`, isPrimary: true },
      secondaryMetrics: [
        makeMetric('wnet_o', 'Net Specific Work (w_net)', wNet, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
        makeMetric('qout_o', 'Heat Rejected (q_out)', qOut, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
        makeMetric('t3_o', 'Peak Temperature (T3)', T3, 'K', { dimensionKey: 'temperature' }),
        makeMetric('p3_o', 'Peak Pressure (P3)', P3, input.pressureUnit || 'kPa', { dimensionKey: 'pressure' }),
      ],
      steps,
      warnings,
      assumptions: [
        `Cold air-standard assumptions: Ideal gas working fluid with constant γ = ${k} and cv = ${cv} kJ/(kg·K).`,
        'Internally reversible cycle: isentropic compression (1→2), constant-volume heat addition (2→3), isentropic expansion (3→4), constant-volume heat rejection (4→1).',
      ],
      limitations: ['Does not model combustion chemistry, pumping losses, blowdown, or temperature-dependent specific heats.'],
      chart,
      timestamp: now,
    };
  }

  if (input.cycleType === 'diesel') {
    const r = assertPositive(input.compressionRatio, 'Compression ratio r');
    if (r <= 1) throw new EngineeringValidationError('Compression ratio r must exceed 1.');
    const rc = assertPositive(input.cutoffRatio, 'Cutoff ratio rc');
    if (rc <= 1) throw new EngineeringValidationError('Cutoff ratio rc = V3/V2 must exceed 1.');
    if (rc >= r) throw new EngineeringValidationError('Cutoff ratio rc must be strictly less than compression ratio r.');
    const k = assertPositive(input.gamma, 'Specific heat ratio γ');
    if (k <= 1) throw new EngineeringValidationError('Specific heat ratio γ must exceed 1.');
    const cp = assertPositive(input.cpKJPerKgK, 'Specific heat cp (kJ/kg·K)');
    const cv = cp / k;
    const T1 = toSI(input.t1, tU, 'Initial Temperature T1');
    const P1 = assertPositive(toSI(input.p1, input.pressureUnit || 'kPa', 'Initial Pressure P1'), 'P1');
    if (T1 <= 0) throw new EngineeringValidationError('T1 must exceed 0 K.');

    const T2 = T1 * Math.pow(r, k - 1);
    const P2 = P1 * Math.pow(r, k);
    const T3 = T2 * rc;
    const P3 = P2; // constant pressure combustion
    const T4 = T3 * Math.pow(rc / r, k - 1);

    const qIn = cp * (T3 - T2);
    const qOut = cv * (T4 - T1);
    const wNet = qIn - qOut;
    const eta = 1 - (1 / Math.pow(r, k - 1)) * ((Math.pow(rc, k) - 1) / (k * (rc - 1)));
    const etaPct = eta * 100;

    const pScale = toSI(1, input.pressureUnit || 'kPa');
    const vPts: number[] = [];
    const pPts: number[] = [];
    for (let i = 0; i <= 20; i++) {
      const v = r - ((r - 1) * i) / 20;
      vPts.push(Number(v.toFixed(4)));
      pPts.push(Number(((P1 * Math.pow(r / v, k)) / pScale).toFixed(3)));
    }
    vPts.push(rc);
    pPts.push(Number((P3 / pScale).toFixed(3)));
    for (let i = 1; i <= 20; i++) {
      const v = rc + ((r - rc) * i) / 20;
      vPts.push(Number(v.toFixed(4)));
      pPts.push(Number(((P3 * Math.pow(rc / v, k)) / pScale).toFixed(3)));
    }
    vPts.push(r);
    pPts.push(Number((P1 / pScale).toFixed(3)));

    steps.push(
      makeStep(1, 'Isentropic Compression & Isobaric Cutoff', 'T2=T1·r^(γ−1) ; T3=T2·rc', `r=${r}, rc=${rc}, γ=${k}.`, `T2=${fmtEng(T2)} K, T3=${fmtEng(T3)} K, Pmax=${fmtEng(P2 / pScale)} ${input.pressureUnit || 'kPa'}`),
      makeStep(2, 'Compute Heat Added, Rejected & Diesel Efficiency', 'η = 1 − r^(1−γ)·(rc^γ − 1)/(γ(rc − 1))', `Expansion ratio V4/V3 = r/rc = ${fmtEng(r / rc)}.`, `η = ${fmtEng(etaPct, 4)}%, q_in = ${fmtEng(qIn)} kJ/kg, w_net = ${fmtEng(wNet)} kJ/kg`)
    );

    return {
      toolId: 'thermo_cycles',
      discipline: 'thermodynamics',
      modeId: 'diesel',
      modeLabel: 'Ideal Air-Standard Diesel Cycle',
      formulaTitle: 'Diesel Cycle Efficiency & States',
      formulaLatex: '\\eta_{\\text{Diesel}} = 1 - \\frac{1}{r^{\\gamma - 1}} \\left[\\frac{r_c^\\gamma - 1}{\\gamma(r_c - 1)}\\right]',
      formulaPlain: 'η_Diesel = 1 − [1/r^(γ−1)]·[(rc^γ − 1)/(γ(rc − 1))]',
      primaryMetric: { id: 'eta_diesel', label: 'Thermal Efficiency (η)', value: etaPct, unitId: '', unitLabel: '%', formatted: `${fmtEng(etaPct, 4)}%`, isPrimary: true },
      secondaryMetrics: [
        makeMetric('wnet_d', 'Net Specific Work (w_net)', wNet, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
        makeMetric('qin_d', 'Heat Input (q_in)', qIn, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
        makeMetric('qout_d', 'Heat Rejected (q_out)', qOut, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
        makeMetric('t3_d', 'Peak Temperature (T3)', T3, 'K', { dimensionKey: 'temperature' }),
      ],
      steps,
      warnings,
      assumptions: [
        `Cold air-standard assumptions with constant γ = ${k}, cp = ${cp} kJ/(kg·K), cv = ${fmtEng(cv)} kJ/(kg·K).`,
        'Constant-pressure heat addition from V₂ to V₃ = rc·V₂.',
      ],
      limitations: ['Air-standard model omits fuel injection dynamics and variable-cp high-temperature dissociation.'],
      chart: {
        title: `Ideal Diesel Cycle P–V Diagram (r = ${r}, rc = ${rc})`,
        xLabel: 'Relative Volume (V / V_min)',
        xUnit: 'V/V₂',
        yLabel: `Pressure (${input.pressureUnit || 'kPa'})`,
        yUnit: input.pressureUnit || 'kPa',
        traces: [{ id: 'diesel_pv', name: 'Diesel P–V Loop', x: vPts, y: pPts, color: '#34D399', unitLabel: input.pressureUnit || 'kPa' }],
      },
      timestamp: now,
    };
  }

  // Rankine Cycle (Documented Saturated Steam Anchor Model OR Explicit State Enthalpies)
  let h1 = 0, h2 = 0, h3 = 0, h4 = 0;
  let wPump = 0, wTurb = 0, qIn = 0, qOut = 0;
  let x4: number | null = null;
  let rankineNote = '';

  if (input.rankineSubMode === 'explicit_enthalpies') {
    h1 = assertFinite(input.h1 ?? 191.81, 'Enthalpy h1');
    h2 = assertFinite(input.h2 ?? 200.0, 'Enthalpy h2');
    h3 = assertPositive(input.h3 ?? 2777.1, 'Enthalpy h3');
    h4 = assertFinite(input.h4 ?? 2100.0, 'Enthalpy h4');
    if (h3 <= h2) throw new EngineeringValidationError('Boiler exit enthalpy h3 must exceed pump exit enthalpy h2.');
    if (h3 <= h4) throw new EngineeringValidationError('Turbine inlet enthalpy h3 must exceed exit enthalpy h4.');
    wPump = h2 - h1;
    wTurb = h3 - h4;
    qIn = h3 - h2;
    qOut = h4 - h1;
    rankineNote = 'Computed directly from user-verified steam table enthalpies (h1, h2, h3, h4).';
  } else {
    const pBoil = assertPositive(input.pBoilerKPa, 'Boiler Pressure (kPa)');
    const pCond = assertPositive(input.pCondenserKPa, 'Condenser Pressure (kPa)');
    if (pBoil <= pCond) {
      throw new EngineeringValidationError('Boiler pressure must be strictly greater than condenser pressure.');
    }
    const condRow = interpolateSteamRow(pCond);
    const boilRow = interpolateSteamRow(pBoil);
    // Ideal saturated Rankine:
    // State 1: saturated liquid at pCond
    h1 = condRow.hfKJ;
    // State 2: isentropic incompressible liquid pump w_p = v1*(P_boil - P_cond) [kJ/kg]
    wPump = condRow.vfM3Kg * (pBoil - pCond);
    h2 = h1 + wPump;
    // State 3: dry saturated steam leaving boiler at pBoil
    h3 = boilRow.hgKJ;
    const s3 = boilRow.sg;
    // State 4: isentropic turbine expansion to pCond (s4 = s3)
    x4 = Math.max(0, Math.min(1, (s3 - condRow.sf) / (condRow.sg - condRow.sf)));
    h4 = condRow.hfKJ + x4 * (condRow.hgKJ - condRow.hfKJ);
    wTurb = h3 - h4;
    qIn = h3 - h2;
    qOut = h4 - h1;
    rankineNote = `Saturated steam Rankine anchored to ASME/NIST saturation tables (${pCond} kPa → ${pBoil} kPa); turbine exit vapor quality x₄ = ${(x4 * 100).toFixed(2)}%.`;
    if (x4 < 0.85) {
      warnings.push(`Calculated turbine exhaust quality x₄ = ${(x4 * 100).toFixed(1)}% falls below typical ~88% moisture erosion guideline without superheating.`);
    }
  }

  const wNet = wTurb - wPump;
  const eta = wNet / qIn;
  const etaPct = eta * 100;
  const bwr = wTurb > 0 ? (wPump / wTurb) * 100 : 0;

  steps.push(
    makeStep(1, 'Determine State Enthalpies (1 → 2 → 3 → 4)', 'ASME/NIST Steam Anchor', rankineNote, `h1=${fmtEng(h1)}, h2=${fmtEng(h2)}, h3=${fmtEng(h3)}, h4=${fmtEng(h4)} kJ/kg`),
    makeStep(2, 'Evaluate Turbine, Pump & Thermal Efficiency', 'η = (w_t − w_p) / (h3 − h2)', 'Apply steady-flow energy balance to boiler, turbine, condenser, and pump.', `w_turb=${fmtEng(wTurb)} kJ/kg, w_pump=${fmtEng(wPump)} kJ/kg, w_net=${fmtEng(wNet)} kJ/kg ⇒ η=${fmtEng(etaPct, 4)}%`)
  );

  const secondaryMetrics = [
    makeMetric('wnet_r', 'Net Specific Work (w_net)', wNet, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
    makeMetric('wturb_r', 'Turbine Work (w_t)', wTurb, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
    makeMetric('wpump_r', 'Pump Work (w_p)', wPump, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
    makeMetric('qin_r', 'Boiler Heat In (q_in)', qIn, 'kJ/kg', { alreadyInUnit: true, dimensionKey: 'specificEnergy' }),
    { id: 'bwr', label: 'Back Work Ratio', value: bwr, unitId: '', unitLabel: '%', formatted: `${fmtEng(bwr, 3)}%` },
  ];
  if (x4 !== null) {
    secondaryMetrics.push({ id: 'x4', label: 'Turbine Exhaust Quality (x₄)', value: x4 * 100, unitId: '', unitLabel: '%', formatted: `${(x4 * 100).toFixed(2)}%` });
  }

  return {
    toolId: 'thermo_cycles',
    discipline: 'thermodynamics',
    modeId: 'rankine',
    modeLabel: 'Ideal Simple Rankine Cycle',
    formulaTitle: 'Simple Rankine Cycle Efficiency',
    formulaLatex: '\\eta_{\\text{Rankine}} = \\frac{(h_3 - h_4) - (h_2 - h_1)}{h_3 - h_2}',
    formulaPlain: 'η = (w_turb − w_pump) / q_in',
    primaryMetric: { id: 'eta_rankine', label: 'Cycle Thermal Efficiency (η)', value: etaPct, unitId: '', unitLabel: '%', formatted: `${fmtEng(etaPct, 4)}%`, isPrimary: true },
    secondaryMetrics,
    steps,
    warnings,
    assumptions: [
      'Ideal simple Rankine cycle: isentropic turbine & pump (η_t = η_p = 100%), saturated liquid leaving condenser (state 1), saturated vapor leaving boiler (anchor mode).',
      'Zero pipe pressure drops and negligible kinetic/potential energy changes.',
    ],
    limitations: [
      'Built-in anchor table covers saturated steam between 5 kPa and 15,000 kPa. For superheated/reheat/regenerative Rankine turbines, switch to Explicit Enthalpies mode with exact steam-table (h1..h4) values.',
    ],
    references: ['ASME Steam Tables / NIST Chemistry WebBook Saturation Data'],
    timestamp: now,
  };
}

function fromSIorScale(siVal: number, unitId: string): number {
  const s = toSI(1, unitId);
  return siVal / s;
}
