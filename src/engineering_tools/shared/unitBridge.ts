import {
  describeDimensionName,
  dimsEqual,
  formatUnitPretty,
  getUnitDefinition,
  parseUnitSpec,
} from '../../math_engine/units';
import { EngineeringMetric, EngineeringStep } from './types';

export interface UnitOption {
  value: string;
  label: string;
}

export const UNIT_GROUPS = {
  force: [
    { value: 'N', label: 'N' },
    { value: 'kN', label: 'kN' },
    { value: 'MN', label: 'MN' },
    { value: 'mN', label: 'mN' },
    { value: 'lbf', label: 'lbf' },
    { value: 'kgf', label: 'kgf' },
  ],
  mass: [
    { value: 'kg', label: 'kg' },
    { value: 'g', label: 'g' },
    { value: 'mg', label: 'mg' },
    { value: 'ton', label: 'ton' },
    { value: 'lb', label: 'lb' },
  ],
  length: [
    { value: 'm', label: 'm' },
    { value: 'mm', label: 'mm' },
    { value: 'cm', label: 'cm' },
    { value: 'km', label: 'km' },
    { value: 'in', label: 'in' },
    { value: 'ft', label: 'ft' },
  ],
  accel: [
    { value: 'm/s^2', label: 'm/s²' },
    { value: 'g0', label: 'g (9.807 m/s²)' },
    { value: 'ft/s^2', label: 'ft/s²' },
  ],
  moment: [
    { value: 'N*m', label: 'N·m' },
    { value: 'kN*m', label: 'kN·m' },
    { value: 'lbf*ft', label: 'lbf·ft' },
  ],
  area: [
    { value: 'm^2', label: 'm²' },
    { value: 'cm^2', label: 'cm²' },
    { value: 'mm^2', label: 'mm²' },
    { value: 'in^2', label: 'in²' },
    { value: 'ft^2', label: 'ft²' },
  ],
  volume: [
    { value: 'm^3', label: 'm³' },
    { value: 'L', label: 'L' },
    { value: 'mL', label: 'mL' },
  ],
  secondMoment: [
    { value: 'm^4', label: 'm⁴' },
    { value: 'cm^4', label: 'cm⁴' },
    { value: 'mm^4', label: 'mm⁴' },
    { value: 'in^4', label: 'in⁴' },
  ],
  massInertia: [{ value: 'kg*m^2', label: 'kg·m²' }],
  lineLoad: [
    { value: 'N/m', label: 'N/m' },
    { value: 'kN/m', label: 'kN/m' },
    { value: 'lbf/ft', label: 'lbf/ft' },
  ],
  pressure: [
    { value: 'Pa', label: 'Pa' },
    { value: 'kPa', label: 'kPa' },
    { value: 'MPa', label: 'MPa' },
    { value: 'GPa', label: 'GPa' },
    { value: 'bar', label: 'bar' },
    { value: 'psi', label: 'psi' },
    { value: 'atm', label: 'atm' },
  ],
  energy: [
    { value: 'J', label: 'J' },
    { value: 'kJ', label: 'kJ' },
    { value: 'cal', label: 'cal' },
    { value: 'Wh', label: 'Wh' },
    { value: 'kWh', label: 'kWh' },
  ],
  power: [
    { value: 'W', label: 'W' },
    { value: 'mW', label: 'mW' },
    { value: 'kW', label: 'kW' },
    { value: 'MW', label: 'MW' },
    { value: 'hp', label: 'hp' },
  ],
  temperature: [
    { value: '°C', label: '°C' },
    { value: 'K', label: 'K' },
    { value: '°F', label: '°F' },
  ],
  time: [
    { value: 's', label: 's' },
    { value: 'ms', label: 'ms' },
    { value: 'min', label: 'min' },
    { value: 'h', label: 'h' },
  ],
  angle: [
    { value: 'deg', label: 'deg' },
    { value: 'rad', label: 'rad' },
  ],
  angularVel: [
    { value: 'rad/s', label: 'rad/s' },
    { value: 'rpm', label: 'rpm' },
  ],
  density: [
    { value: 'kg/m^3', label: 'kg/m³' },
    { value: 'g/cm^3', label: 'g/cm³' },
  ],
  amount: [
    { value: 'mol', label: 'mol' },
    { value: 'kmol', label: 'kmol' },
  ],
  voltage: [
    { value: 'V', label: 'V' },
    { value: 'mV', label: 'mV' },
    { value: 'kV', label: 'kV' },
  ],
  current: [
    { value: 'A', label: 'A' },
    { value: 'mA', label: 'mA' },
    { value: 'kA', label: 'kA' },
  ],
  resistance: [
    { value: 'Ω', label: 'Ω' },
    { value: 'kΩ', label: 'kΩ' },
    { value: 'MΩ', label: 'MΩ' },
  ],
  capacitance: [
    { value: 'F', label: 'F' },
    { value: 'mF', label: 'mF' },
    { value: 'μF', label: 'μF' },
    { value: 'nF', label: 'nF' },
    { value: 'pF', label: 'pF' },
  ],
  inductance: [
    { value: 'H', label: 'H' },
    { value: 'mH', label: 'mH' },
    { value: 'μH', label: 'μH' },
  ],
  frequency: [
    { value: 'Hz', label: 'Hz' },
    { value: 'kHz', label: 'kHz' },
    { value: 'MHz', label: 'MHz' },
  ],
  apparentPower: [
    { value: 'VA', label: 'VA' },
    { value: 'kVA', label: 'kVA' },
  ],
  reactivePower: [
    { value: 'var', label: 'var' },
    { value: 'kvar', label: 'kvar' },
  ],
  thermalCond: [{ value: 'W/(m*K)', label: 'W/(m·K)' }],
  convectionCoeff: [{ value: 'W/(m^2*K)', label: 'W/(m²·K)' }],
  specificHeat: [
    { value: 'J/(kg*K)', label: 'J/(kg·K)' },
    { value: 'kJ/(kg*K)', label: 'kJ/(kg·K)' },
  ],
  specificVolume: [{ value: 'm^3/kg', label: 'm³/kg' }],
  specificEnergy: [
    { value: 'J/kg', label: 'J/kg' },
    { value: 'kJ/kg', label: 'kJ/kg' },
  ],
  velocity: [
    { value: 'm/s', label: 'm/s' },
    { value: 'km/h', label: 'km/h' },
    { value: 'mph', label: 'mph' },
  ],
  flowRate: [
    { value: 'm^3/s', label: 'm³/s' },
    { value: 'm^3/h', label: 'm³/h' },
    { value: 'L/s', label: 'L/s' },
    { value: 'L/min', label: 'L/min' },
  ],
  massFlow: [
    { value: 'kg/s', label: 'kg/s' },
    { value: 'kg/h', label: 'kg/h' },
    { value: 'g/s', label: 'g/s' },
  ],
  molarFlow: [
    { value: 'mol/s', label: 'mol/s' },
    { value: 'kmol/h', label: 'kmol/h' },
  ],
  viscosity: [
    { value: 'Pa*s', label: 'Pa·s' },
    { value: 'mPa*s', label: 'mPa·s (cP)' },
  ],
  springRate: [
    { value: 'N/m', label: 'N/m' },
    { value: 'N/mm', label: 'N/mm' },
    { value: 'kN/m', label: 'kN/m' },
    { value: 'kN/mm', label: 'kN/mm' },
  ],
  angularAccel: [{ value: 'rad/s^2', label: 'rad/s²' }],
  momentum: [{ value: 'kg*m/s', label: 'kg·m/s' }],
  concentration: [
    { value: 'mol/L', label: 'mol/L (M)' },
    { value: 'mol/m^3', label: 'mol/m³' },
  ],
  molarMass: [
    { value: 'g/mol', label: 'g/mol' },
    { value: 'kg/mol', label: 'kg/mol' },
    { value: 'kg/kmol', label: 'kg/kmol' },
  ],
  molarEnergy: [
    { value: 'kJ/mol', label: 'kJ/mol' },
    { value: 'J/mol', label: 'J/mol' },
  ],
  heatCapacityRate: [
    { value: 'kW/K', label: 'kW/K' },
    { value: 'W/K', label: 'W/K' },
  ],
  dimensionless: [{ value: '', label: '—' }],
} as const;

export type DimensionKey = keyof typeof UNIT_GROUPS;

export class EngineeringValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EngineeringValidationError';
  }
}

export function assertFinite(val: number, name: string): number {
  if (!Number.isFinite(val)) {
    throw new EngineeringValidationError(`${name} must be a valid finite number.`);
  }
  return val;
}

export function assertPositive(val: number, name: string): number {
  assertFinite(val, name);
  if (val <= 0) {
    throw new EngineeringValidationError(`${name} must be greater than zero.`);
  }
  return val;
}

export function assertNonNegative(val: number, name: string): number {
  assertFinite(val, name);
  if (val < 0) {
    throw new EngineeringValidationError(`${name} cannot be negative.`);
  }
  return val;
}

export function assertNonZero(val: number, name: string): number {
  assertFinite(val, name);
  if (Math.abs(val) < 1e-15) {
    throw new EngineeringValidationError(`${name} cannot be zero (division by zero).`);
  }
  return val;
}

export function toSI(value: number, unitId: string, label = 'Input'): number {
  assertFinite(value, label);
  if (!unitId) return value;
  const spec = parseUnitSpec(unitId);
  if (spec.affineDef) {
    return value * spec.factor + (spec.affineDef.offset ?? 0);
  }
  return value * spec.factor;
}

export function toSITempDelta(value: number, unitId: string, label = 'ΔT'): number {
  assertFinite(value, label);
  const spec = parseUnitSpec(unitId || 'K');
  return value * spec.factor;
}

export function fromSI(siValue: number, unitId: string): number {
  if (!unitId) return siValue;
  const spec = parseUnitSpec(unitId);
  if (spec.affineDef) {
    return (siValue - (spec.affineDef.offset ?? 0)) / spec.factor;
  }
  return siValue / spec.factor;
}

export function convertBetweenUnits(value: number, fromUnit: string, toUnit: string): number {
  if (!fromUnit && !toUnit) return value;
  const sFrom = parseUnitSpec(fromUnit);
  const sTo = parseUnitSpec(toUnit);
  if (!dimsEqual(sFrom.dim, sTo.dim)) {
    throw new EngineeringValidationError(
      `Incompatible physical dimensions: cannot convert ${describeDimensionName(sFrom.dim)} (${sFrom.displayLabel}) to ${describeDimensionName(sTo.dim)} (${sTo.displayLabel}).`
    );
  }
  return fromSI(toSI(value, fromUnit), toUnit);
}

export function areUnitsCompatible(unitA: string, unitB: string): boolean {
  if (!unitA && !unitB) return true;
  if (!unitA || !unitB) return false;
  try {
    const a = parseUnitSpec(unitA);
    const b = parseUnitSpec(unitB);
    return dimsEqual(a.dim, b.dim);
  } catch {
    return false;
  }
}

export function fmtEng(n: number, sigDigits = 6): string {
  if (!Number.isFinite(n)) return String(n);
  if (Math.abs(n) < 1e-12) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e7 || abs < 1e-4) {
    return Number(n.toPrecision(sigDigits)).toExponential(4).replace(/\.?0+e/, 'e');
  }
  return String(Number(n.toPrecision(sigDigits)));
}

export function getUnitDisplayLabel(unitId: string): string {
  if (!unitId) return '';
  const def = getUnitDefinition(unitId);
  return def ? def.label : formatUnitPretty(unitId);
}

export function makeMetric(
  id: string,
  label: string,
  siOrNativeValue: number,
  unitId: string,
  options?: {
    alreadyInUnit?: boolean;
    isPrimary?: boolean;
    dimensionKey?: DimensionKey;
    precision?: number;
  }
): EngineeringMetric {
  const val = options?.alreadyInUnit || !unitId ? siOrNativeValue : fromSI(siOrNativeValue, unitId);
  const uLabel = getUnitDisplayLabel(unitId);
  const numStr = fmtEng(val, options?.precision ?? 6);
  return {
    id,
    label,
    value: val,
    unitId,
    unitLabel: uLabel,
    formatted: uLabel ? `${numStr} ${uLabel}` : numStr,
    isPrimary: options?.isPrimary,
    dimensionKey: options?.dimensionKey,
  };
}

export function makeStep(
  step: number,
  title: string,
  rule: string,
  explanation: string,
  expression: string,
  latex?: string
): EngineeringStep {
  return {
    step,
    title,
    rule,
    explanation,
    expression,
    latex: latex || `\\text{${expression.replace(/\\/g, '')}}`,
  };
}

export function formatValueForCalculator(value: number, unitId: string): string {
  const cleanNum = fmtEng(value, 8);
  if (!unitId) return cleanNum;
  return `${cleanNum}[${unitId}]`;
}
