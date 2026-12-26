import { EngineeringCalculationResult, EngineeringStep } from '../shared/types';
import {
  assertFinite,
  assertPositive,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export type OhmsLawMode =
  | 'given_IR'
  | 'given_VR'
  | 'given_VI'
  | 'given_PV'
  | 'given_PI'
  | 'given_PR';

export interface OhmsLawInput {
  mode: OhmsLawMode;
  voltage: number;
  voltageUnit: string;
  current: number;
  currentUnit: string;
  resistance: number;
  resistanceUnit: string;
  power: number;
  powerUnit: string;
}

export function calculateOhmsLaw(input: OhmsLawInput): EngineeringCalculationResult {
  const steps: EngineeringStep[] = [];
  const warnings: string[] = [];
  const now = new Date().toISOString();

  const vU = input.voltageUnit || 'V';
  const iU = input.currentUnit || 'A';
  const rU = input.resistanceUnit || 'Ω';
  const pU = input.powerUnit || 'W';

  let V = 0;
  let I = 0;
  let R = 0;
  let P = 0;
  let primaryKey: 'V' | 'I' | 'R' | 'P' = 'V';
  let ruleDesc = '';
  let formulaLatex = '';
  let formulaPlain = '';

  switch (input.mode) {
    case 'given_IR': {
      I = assertFinite(toSI(input.current, iU, 'Current I'), 'Current I');
      R = assertPositive(toSI(input.resistance, rU, 'Resistance R'), 'Resistance R');
      V = I * R;
      P = I * I * R;
      primaryKey = 'V';
      ruleDesc = 'V = I × R, P = I² × R';
      formulaLatex = 'V = I \\cdot R, \\quad P = I^2 R';
      formulaPlain = 'V = I × R ; P = I² × R';
      break;
    }
    case 'given_VR': {
      V = assertFinite(toSI(input.voltage, vU, 'Voltage V'), 'Voltage V');
      R = assertPositive(toSI(input.resistance, rU, 'Resistance R'), 'Resistance R');
      I = V / R;
      P = (V * V) / R;
      primaryKey = 'I';
      ruleDesc = 'I = V / R, P = V² / R';
      formulaLatex = 'I = \\frac{V}{R}, \\quad P = \\frac{V^2}{R}';
      formulaPlain = 'I = V / R ; P = V² / R';
      break;
    }
    case 'given_VI': {
      V = assertFinite(toSI(input.voltage, vU, 'Voltage V'), 'Voltage V');
      I = assertPositive(Math.abs(toSI(input.current, iU, 'Current I')), 'Current |I|');
      if (toSI(input.current, iU) < 0) {
        warnings.push('Negative current magnitude treated as passive load resistance R = |V/I|.');
      }
      R = Math.abs(V) / I;
      P = Math.abs(V) * I;
      primaryKey = 'R';
      ruleDesc = 'R = V / I, P = V × I';
      formulaLatex = 'R = \\frac{V}{I}, \\quad P = V \\cdot I';
      formulaPlain = 'R = V / I ; P = V × I';
      break;
    }
    case 'given_PV': {
      P = assertPositive(toSI(input.power, pU, 'Power P'), 'Power P');
      V = assertPositive(Math.abs(toSI(input.voltage, vU, 'Voltage V')), 'Voltage |V|');
      I = P / V;
      R = (V * V) / P;
      primaryKey = 'I';
      ruleDesc = 'I = P / V, R = V² / P';
      formulaLatex = 'I = \\frac{P}{V}, \\quad R = \\frac{V^2}{P}';
      formulaPlain = 'I = P / V ; R = V² / P';
      break;
    }
    case 'given_PI': {
      P = assertPositive(toSI(input.power, pU, 'Power P'), 'Power P');
      I = assertPositive(Math.abs(toSI(input.current, iU, 'Current I')), 'Current |I|');
      V = P / I;
      R = P / (I * I);
      primaryKey = 'V';
      ruleDesc = 'V = P / I, R = P / I²';
      formulaLatex = 'V = \\frac{P}{I}, \\quad R = \\frac{P}{I^2}';
      formulaPlain = 'V = P / I ; R = P / I²';
      break;
    }
    case 'given_PR': {
      P = assertPositive(toSI(input.power, pU, 'Power P'), 'Power P');
      R = assertPositive(toSI(input.resistance, rU, 'Resistance R'), 'Resistance R');
      V = Math.sqrt(P * R);
      I = Math.sqrt(P / R);
      primaryKey = 'V';
      ruleDesc = 'V = √(P·R), I = √(P/R)';
      formulaLatex = 'V = \\sqrt{P \\cdot R}, \\quad I = \\sqrt{\\frac{P}{R}}';
      formulaPlain = 'V = √(P × R) ; I = √(P / R)';
      break;
    }
  }

  const mV = makeMetric('v', 'Voltage (V)', V, vU, { isPrimary: primaryKey === 'V', dimensionKey: 'voltage' });
  const mI = makeMetric('i', 'Current (I)', I, iU, { isPrimary: primaryKey === 'I', dimensionKey: 'current' });
  const mR = makeMetric('r', 'Resistance (R)', R, rU, { isPrimary: primaryKey === 'R', dimensionKey: 'resistance' });
  const mP = makeMetric('p', 'Power (P)', P, pU, { dimensionKey: 'power' });

  const primary = primaryKey === 'V' ? mV : primaryKey === 'I' ? mI : mR;
  const secondary = [mV, mI, mR, mP].filter((m) => m.id !== primary.id);

  steps.push(
    makeStep(1, 'Normalize Electrical Inputs to SI', 'SI Scaling', 'Convert inputs to Volts (V), Amperes (A), Ohms (Ω), and Watts (W).', `V=${fmtEng(V)} V, I=${fmtEng(I)} A, R=${fmtEng(R)} Ω, P=${fmtEng(P)} W`),
    makeStep(2, "Apply Ohm's & Joule's Laws", ruleDesc, 'Compute remaining circuit quantities consistently across all four relationships.', `${primary.label} = ${primary.formatted} ; P = ${mP.formatted}`, `${formulaLatex}`)
  );

  return {
    toolId: 'ohms_law',
    discipline: 'electrical',
    modeId: input.mode,
    modeLabel: `Ohm's Law (${ruleDesc})`,
    formulaTitle: "Ohm's Law & DC Power",
    formulaLatex: 'V = I R, \\quad P = V I = I^2 R = \\frac{V^2}{R}',
    formulaPlain,
    primaryMetric: primary,
    secondaryMetrics: secondary,
    steps,
    warnings,
    timestamp: now,
  };
}
