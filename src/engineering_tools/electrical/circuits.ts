import { EngineeringCalculationResult, EngineeringMetric, EngineeringStep } from '../shared/types';
import {
  assertFinite,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export type CircuitTopology = 'series' | 'parallel' | 'combo_series_parallel';

export interface CircuitsInput {
  topology: CircuitTopology;
  supplyVoltage: number;
  voltageUnit: string;
  resistanceUnit: string;
  currentUnit: string;
  powerUnit: string;
  /** Resistors for series or parallel (or parallel bank in combo) */
  resistors: number[];
  /** Series resistor(s) ahead of parallel bank in combo_series_parallel */
  comboSeriesR1: number;
  comboParallelBranch: number[];
}

export function calculateSeriesParallel(input: CircuitsInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  const vU = input.voltageUnit || 'V';
  const rU = input.resistanceUnit || 'Ω';
  const iU = input.currentUnit || 'A';
  const pU = input.powerUnit || 'W';

  const Vs = toSI(assertFinite(input.supplyVoltage, 'Supply Voltage Vs'), vU);
  const secondaryMetrics: EngineeringMetric[] = [];

  if (input.topology === 'series') {
    if (!input.resistors.length) {
      throw new EngineeringValidationError('Add at least one resistor.');
    }
    const rList = input.resistors.map((r, idx) =>
      assertPositive(toSI(r, rU, `R${idx + 1}`), `R${idx + 1}`)
    );
    const Req = rList.reduce((acc, r) => acc + r, 0);
    const Itot = Vs / Req;
    const Ptot = Vs * Itot;

    const reqM = makeMetric('req', 'Equivalent Resistance (Req)', Req, rU, {
      isPrimary: true,
      dimensionKey: 'resistance',
    });
    const iM = makeMetric('itot', 'Circuit Current (I)', Itot, iU, { dimensionKey: 'current' });
    const pM = makeMetric('ptot', 'Total Power (P_tot)', Ptot, pU, { dimensionKey: 'power' });
    secondaryMetrics.push(iM, pM);

    rList.forEach((rk, idx) => {
      const vk = Itot * rk;
      const pk = Itot * Itot * rk;
      const vm = makeMetric(`v_r${idx + 1}`, `Voltage V(R${idx + 1})`, vk, vU, { dimensionKey: 'voltage' });
      const pm = makeMetric(`p_r${idx + 1}`, `Power P(R${idx + 1})`, pk, pU, { dimensionKey: 'power' });
      secondaryMetrics.push(vm, pm);
    });

    steps.push(
      makeStep(1, 'Sum Series Resistances', 'Req = R₁ + R₂ + ... + Rₙ', 'In a series chain, identical current flows through each resistor and resistances add.', `Req = ${reqM.formatted}`),
      makeStep(2, 'Compute Loop Current & Element Drops', 'I = Vs / Req ; Vₖ = I·Rₖ ; Pₖ = I²·Rₖ', `KVL check: ΣVₖ = ${fmtEng(Vs)} V = Vs.`, `I = ${iM.formatted}, P_tot = ${pM.formatted}`)
    );

    return {
      toolId: 'series_parallel',
      discipline: 'electrical',
      modeId: input.topology,
      modeLabel: 'Series Resistor Network',
      formulaTitle: 'Series Circuit Laws (KVL)',
      formulaLatex: 'R_{\\text{eq}} = \\sum R_k, \\quad I = \\frac{V_s}{R_{\\text{eq}}}, \\quad V_k = I R_k',
      formulaPlain: 'Req = ΣRₖ ; I = Vs / Req ; Vₖ = I·Rₖ',
      primaryMetric: reqM,
      secondaryMetrics,
      steps,
      warnings,
      schematic: {
        kind: 'circuit',
        caption: `Series Network (${rList.length} resistors) · I = ${iM.formatted}`,
        data: { topology: 'series', resistors: input.resistors, rUnit: rU, vs: input.supplyVoltage, vUnit: vU },
      },
      timestamp: now,
    };
  }

  if (input.topology === 'parallel') {
    if (!input.resistors.length) {
      throw new EngineeringValidationError('Add at least one parallel branch resistor.');
    }
    const rList = input.resistors.map((r, idx) =>
      assertPositive(toSI(r, rU, `R${idx + 1}`), `R${idx + 1}`)
    );
    const gSum = rList.reduce((acc, r) => acc + 1 / r, 0);
    const Req = 1 / gSum;
    const Itot = Vs / Req;
    const Ptot = Vs * Itot;

    const reqM = makeMetric('req', 'Equivalent Resistance (Req)', Req, rU, {
      isPrimary: true,
      dimensionKey: 'resistance',
    });
    const iM = makeMetric('itot', 'Total Source Current (I_tot)', Itot, iU, { dimensionKey: 'current' });
    const pM = makeMetric('ptot', 'Total Power (P_tot)', Ptot, pU, { dimensionKey: 'power' });
    secondaryMetrics.push(iM, pM);

    rList.forEach((rk, idx) => {
      const ik = Vs / rk;
      const pk = (Vs * Vs) / rk;
      secondaryMetrics.push(
        makeMetric(`i_r${idx + 1}`, `Branch Current I(R${idx + 1})`, ik, iU, { dimensionKey: 'current' }),
        makeMetric(`p_r${idx + 1}`, `Branch Power P(R${idx + 1})`, pk, pU, { dimensionKey: 'power' })
      );
    });

    steps.push(
      makeStep(1, 'Sum Branch Conductances', '1/Req = Σ(1/Rₖ)', 'All parallel branches share supply voltage Vs; conductances add.', `Req = ${reqM.formatted}`),
      makeStep(2, 'Compute Branch Currents & Powers', 'Iₖ = Vs / Rₖ ; I_tot = ΣIₖ', `KCL check: ΣIₖ = ${iM.formatted}.`, `I_tot = ${iM.formatted}, P_tot = ${pM.formatted}`)
    );

    return {
      toolId: 'series_parallel',
      discipline: 'electrical',
      modeId: input.topology,
      modeLabel: 'Parallel Resistor Network',
      formulaTitle: 'Parallel Circuit Laws (KCL)',
      formulaLatex: '\\frac{1}{R_{\\text{eq}}} = \\sum \\frac{1}{R_k}, \\quad I_k = \\frac{V_s}{R_k}, \\quad I_{\\text{tot}} = \\sum I_k',
      formulaPlain: '1/Req = Σ(1/Rₖ) ; Iₖ = Vs / Rₖ',
      primaryMetric: reqM,
      secondaryMetrics,
      steps,
      warnings,
      schematic: {
        kind: 'circuit',
        caption: `Parallel Network (${rList.length} branches) · I_tot = ${iM.formatted}`,
        data: { topology: 'parallel', resistors: input.resistors, rUnit: rU, vs: input.supplyVoltage, vUnit: vU },
      },
      timestamp: now,
    };
  }

  // Combined Series-Parallel: R_series in series with parallel bank [Rp1 || Rp2 || ...]
  if (!input.comboParallelBranch.length) {
    throw new EngineeringValidationError('Add at least one resistor to the parallel bank.');
  }
  const Rs = assertPositive(toSI(input.comboSeriesR1, rU, 'Series Resistor Rs'), 'Series Resistor Rs');
  const rpList = input.comboParallelBranch.map((r, idx) =>
    assertPositive(toSI(r, rU, `Rp${idx + 1}`), `Rp${idx + 1}`)
  );
  const RpEq = 1 / rpList.reduce((acc, r) => acc + 1 / r, 0);
  const Req = Rs + RpEq;
  const Itot = Vs / Req;
  const V_Rs = Itot * Rs;
  const V_bank = Itot * RpEq;
  const Ptot = Vs * Itot;

  const reqM = makeMetric('req', 'Total Equivalent Resistance', Req, rU, {
    isPrimary: true,
    dimensionKey: 'resistance',
  });
  const iTotM = makeMetric('itot', 'Source Current (I_tot)', Itot, iU, { dimensionKey: 'current' });
  const vRsM = makeMetric('v_rs', 'Voltage Drop V(Rs)', V_Rs, vU, { dimensionKey: 'voltage' });
  const vBankM = makeMetric('v_bank', 'Parallel Node Voltage V_bank', V_bank, vU, { dimensionKey: 'voltage' });
  const pTotM = makeMetric('ptot', 'Total Power (P_tot)', Ptot, pU, { dimensionKey: 'power' });

  secondaryMetrics.push(
    makeMetric('rp_eq', 'Parallel Bank R_p', RpEq, rU, { dimensionKey: 'resistance' }),
    iTotM,
    vRsM,
    vBankM,
    pTotM,
    makeMetric('p_rs', 'Power P(Rs)', Itot * Itot * Rs, pU, { dimensionKey: 'power' })
  );

  rpList.forEach((rpk, idx) => {
    const ik = V_bank / rpk;
    const pk = (V_bank * V_bank) / rpk;
    secondaryMetrics.push(
      makeMetric(`i_rp${idx + 1}`, `Branch I(Rp${idx + 1})`, ik, iU, { dimensionKey: 'current' }),
      makeMetric(`p_rp${idx + 1}`, `Branch P(Rp${idx + 1})`, pk, pU, { dimensionKey: 'power' })
    );
  });

  steps.push(
    makeStep(1, 'Reduce Parallel Bank', '1/Rp = Σ(1/Rpₖ)', 'Combine parallel bank branches first into Rp.', `Rp = ${fmtEng(RpEq)} Ω`),
    makeStep(2, 'Add Series Element Rs', 'Req = Rs + Rp', 'Combine series resistance with reduced parallel block.', `Req = ${reqM.formatted}`),
    makeStep(3, 'Solve Source Current & Node Voltages', 'I_tot = Vs / Req ; V_bank = I_tot·Rp', 'Find voltage across series element and parallel bank, then branch currents.', `I_tot = ${iTotM.formatted}, V(Rs) = ${vRsM.formatted}, V_bank = ${vBankM.formatted}`)
  );

  return {
    toolId: 'series_parallel',
    discipline: 'electrical',
    modeId: input.topology,
    modeLabel: 'Series + Parallel Combination',
    formulaTitle: 'Series-Parallel Network Reduction',
    formulaLatex: 'R_{\\text{eq}} = R_s + \\left(\\sum \\frac{1}{R_{p,k}}\\right)^{-1}',
    formulaPlain: 'Req = Rs + (Σ 1/Rp,k)⁻¹',
    primaryMetric: reqM,
    secondaryMetrics,
    steps,
    warnings,
    schematic: {
      kind: 'circuit',
      caption: `Combo Network: Rs + (${rpList.length}-Branch Parallel) · I = ${iTotM.formatted}`,
      data: {
        topology: 'combo_series_parallel',
        comboSeriesR1: input.comboSeriesR1,
        resistors: input.comboParallelBranch,
        rUnit: rU,
        vs: input.supplyVoltage,
        vUnit: vU,
      },
    },
    timestamp: now,
  };
}
