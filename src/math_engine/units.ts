import {
  AppSettings,
  ConceptItem,
  MathResult,
  OperationOption,
  StepItem,
  UnitResultInfo,
} from './types';
import { MathEngineError, toLatexSafe, toMathDisplay } from './normalizer';

export interface DimMap {
  L: number; // Length (m)
  M: number; // Mass (kg)
  T: number; // Time (s)
  Theta: number; // Temperature (K)
  A: number; // Angle (rad)
  I: number; // Electric current (A)
  N: number; // Amount of substance (mol)
}

export interface UnitDefinition {
  unitId: string;
  label: string;
  category: string;
  factor: number; // multiplier to SI base unit (or scale factor for affine temp)
  offset?: number; // Kelvin offset at 0 of this unit (273.15 for °C, 459.67 * 5/9 for °F)
  isAffineTemp?: boolean;
  dim: DimMap;
  aliases?: string[];
  subtitle?: string;
}

export interface UnitCategoryGroup {
  name: string;
  units: UnitDefinition[];
}

const zeroDim = (): DimMap => ({ L: 0, M: 0, T: 0, Theta: 0, A: 0, I: 0, N: 0 });
const makeDim = (partial: Partial<DimMap>): DimMap => ({
  L: partial.L ?? 0,
  M: partial.M ?? 0,
  T: partial.T ?? 0,
  Theta: partial.Theta ?? 0,
  A: partial.A ?? 0,
  I: partial.I ?? 0,
  N: partial.N ?? 0,
});

export const UNIT_CATEGORIES: UnitCategoryGroup[] = [
  {
    name: 'Length',
    units: [
      { unitId: 'm', label: 'm', category: 'Length', factor: 1, dim: makeDim({ L: 1 }), subtitle: 'Meter' },
      { unitId: 'km', label: 'km', category: 'Length', factor: 1000, dim: makeDim({ L: 1 }), subtitle: 'Kilometer' },
      { unitId: 'cm', label: 'cm', category: 'Length', factor: 0.01, dim: makeDim({ L: 1 }), subtitle: 'Centimeter' },
      { unitId: 'mm', label: 'mm', category: 'Length', factor: 0.001, dim: makeDim({ L: 1 }), subtitle: 'Millimeter' },
      { unitId: 'μm', label: 'μm', category: 'Length', factor: 1e-6, dim: makeDim({ L: 1 }), aliases: ['um'], subtitle: 'Micrometer' },
      { unitId: 'in', label: 'in', category: 'Length', factor: 0.0254, dim: makeDim({ L: 1 }), subtitle: 'Inch' },
      { unitId: 'ft', label: 'ft', category: 'Length', factor: 0.3048, dim: makeDim({ L: 1 }), subtitle: 'Foot' },
    ],
  },
  {
    name: 'Mass',
    units: [
      { unitId: 'kg', label: 'kg', category: 'Mass', factor: 1, dim: makeDim({ M: 1 }), subtitle: 'Kilogram' },
      { unitId: 'g', label: 'g', category: 'Mass', factor: 0.001, dim: makeDim({ M: 1 }), subtitle: 'Gram' },
      { unitId: 'mg', label: 'mg', category: 'Mass', factor: 1e-6, dim: makeDim({ M: 1 }), subtitle: 'Milligram' },
      { unitId: 'ton', label: 'ton', category: 'Mass', factor: 1000, dim: makeDim({ M: 1 }), aliases: ['t'], subtitle: 'Metric ton' },
      { unitId: 'lb', label: 'lb', category: 'Mass', factor: 0.45359237, dim: makeDim({ M: 1 }), aliases: ['lbm'], subtitle: 'Pound' },
    ],
  },
  {
    name: 'Time',
    units: [
      { unitId: 's', label: 's', category: 'Time', factor: 1, dim: makeDim({ T: 1 }), aliases: ['sec'], subtitle: 'Second' },
      { unitId: 'ms', label: 'ms', category: 'Time', factor: 0.001, dim: makeDim({ T: 1 }), subtitle: 'Millisecond' },
      { unitId: 'min', label: 'min', category: 'Time', factor: 60, dim: makeDim({ T: 1 }), subtitle: 'Minute' },
      { unitId: 'h', label: 'h', category: 'Time', factor: 3600, dim: makeDim({ T: 1 }), aliases: ['hr'], subtitle: 'Hour' },
      { unitId: 'day', label: 'day', category: 'Time', factor: 86400, dim: makeDim({ T: 1 }), subtitle: 'Day' },
    ],
  },
  {
    name: 'Velocity',
    units: [
      { unitId: 'm/s', label: 'm/s', category: 'Velocity', factor: 1, dim: makeDim({ L: 1, T: -1 }), subtitle: 'Meter/sec' },
      { unitId: 'km/h', label: 'km/h', category: 'Velocity', factor: 1 / 3.6, dim: makeDim({ L: 1, T: -1 }), aliases: ['kph'], subtitle: 'Km/hour' },
      { unitId: 'mph', label: 'mph', category: 'Velocity', factor: 0.44704, dim: makeDim({ L: 1, T: -1 }), aliases: ['mi/h'], subtitle: 'Miles/hour' },
    ],
  },
  {
    name: 'Acceleration',
    units: [
      { unitId: 'm/s^2', label: 'm/s²', category: 'Acceleration', factor: 1, dim: makeDim({ L: 1, T: -2 }), aliases: ['m/s²'], subtitle: 'SI accel.' },
      { unitId: 'g0', label: 'g', category: 'Acceleration', factor: 9.80665, dim: makeDim({ L: 1, T: -2 }), aliases: ['g0', 'g_0', 'g₀'], subtitle: '9.80665 m/s²' },
    ],
  },
  {
    name: 'Force',
    units: [
      { unitId: 'N', label: 'N', category: 'Force', factor: 1, dim: makeDim({ M: 1, L: 1, T: -2 }), subtitle: 'Newton' },
      { unitId: 'kN', label: 'kN', category: 'Force', factor: 1000, dim: makeDim({ M: 1, L: 1, T: -2 }), subtitle: 'Kilonewton' },
      { unitId: 'lbf', label: 'lbf', category: 'Force', factor: 4.4482216152605, dim: makeDim({ M: 1, L: 1, T: -2 }), subtitle: 'Pound-force' },
    ],
  },
  {
    name: 'Energy',
    units: [
      { unitId: 'J', label: 'J', category: 'Energy', factor: 1, dim: makeDim({ M: 1, L: 2, T: -2 }), subtitle: 'Joule' },
      { unitId: 'kJ', label: 'kJ', category: 'Energy', factor: 1000, dim: makeDim({ M: 1, L: 2, T: -2 }), subtitle: 'Kilojoule' },
      { unitId: 'cal', label: 'cal', category: 'Energy', factor: 4.184, dim: makeDim({ M: 1, L: 2, T: -2 }), subtitle: 'Calorie' },
      { unitId: 'kWh', label: 'kWh', category: 'Energy', factor: 3600000, dim: makeDim({ M: 1, L: 2, T: -2 }), subtitle: 'Kilowatt-hour' },
    ],
  },
  {
    name: 'Power',
    units: [
      { unitId: 'W', label: 'W', category: 'Power', factor: 1, dim: makeDim({ M: 1, L: 2, T: -3 }), subtitle: 'Watt' },
      { unitId: 'kW', label: 'kW', category: 'Power', factor: 1000, dim: makeDim({ M: 1, L: 2, T: -3 }), subtitle: 'Kilowatt' },
      { unitId: 'MW', label: 'MW', category: 'Power', factor: 1000000, dim: makeDim({ M: 1, L: 2, T: -3 }), subtitle: 'Megawatt' },
      { unitId: 'hp', label: 'hp', category: 'Power', factor: 745.6998715822702, dim: makeDim({ M: 1, L: 2, T: -3 }), subtitle: 'Horsepower' },
    ],
  },
  {
    name: 'Pressure',
    units: [
      { unitId: 'Pa', label: 'Pa', category: 'Pressure', factor: 1, dim: makeDim({ M: 1, L: -1, T: -2 }), subtitle: 'Pascal' },
      { unitId: 'kPa', label: 'kPa', category: 'Pressure', factor: 1000, dim: makeDim({ M: 1, L: -1, T: -2 }), subtitle: 'Kilopascal' },
      { unitId: 'MPa', label: 'MPa', category: 'Pressure', factor: 1000000, dim: makeDim({ M: 1, L: -1, T: -2 }), subtitle: 'Megapascal' },
      { unitId: 'bar', label: 'bar', category: 'Pressure', factor: 100000, dim: makeDim({ M: 1, L: -1, T: -2 }), subtitle: 'Bar' },
      { unitId: 'psi', label: 'psi', category: 'Pressure', factor: 6894.757293168361, dim: makeDim({ M: 1, L: -1, T: -2 }), subtitle: 'lb/in²' },
    ],
  },
  {
    name: 'Temperature',
    units: [
      { unitId: 'K', label: 'K', category: 'Temperature', factor: 1, offset: 0, isAffineTemp: true, dim: makeDim({ Theta: 1 }), subtitle: 'Kelvin' },
      { unitId: '°C', label: '°C', category: 'Temperature', factor: 1, offset: 273.15, isAffineTemp: true, dim: makeDim({ Theta: 1 }), aliases: ['degC', 'C'], subtitle: 'Celsius' },
      { unitId: '°F', label: '°F', category: 'Temperature', factor: 5 / 9, offset: (459.67 * 5) / 9, isAffineTemp: true, dim: makeDim({ Theta: 1 }), aliases: ['degF', 'F'], subtitle: 'Fahrenheit' },
    ],
  },
  {
    name: 'Volume',
    units: [
      { unitId: 'm^3', label: 'm³', category: 'Volume', factor: 1, dim: makeDim({ L: 3 }), aliases: ['m³'], subtitle: 'Cubic meter' },
      { unitId: 'L', label: 'L', category: 'Volume', factor: 0.001, dim: makeDim({ L: 3 }), aliases: ['l'], subtitle: 'Liter' },
      { unitId: 'mL', label: 'mL', category: 'Volume', factor: 1e-6, dim: makeDim({ L: 3 }), aliases: ['ml'], subtitle: 'Milliliter' },
    ],
  },
  {
    name: 'Angle',
    units: [
      { unitId: 'rad', label: 'rad', category: 'Angle', factor: 1, dim: makeDim({ A: 1 }), subtitle: 'Radian' },
      { unitId: 'deg', label: 'deg', category: 'Angle', factor: Math.PI / 180, dim: makeDim({ A: 1 }), aliases: ['°'], subtitle: 'Degree' },
    ],
  },
  {
    name: 'Area',
    units: [
      { unitId: 'm^2', label: 'm²', category: 'Area', factor: 1, dim: makeDim({ L: 2 }), aliases: ['m²'], subtitle: 'Square meter' },
      { unitId: 'cm^2', label: 'cm²', category: 'Area', factor: 1e-4, dim: makeDim({ L: 2 }), aliases: ['cm²'], subtitle: 'Sq centimeter' },
      { unitId: 'km^2', label: 'km²', category: 'Area', factor: 1e6, dim: makeDim({ L: 2 }), aliases: ['km²'], subtitle: 'Sq kilometer' },
    ],
  },
  {
    name: 'Density',
    units: [
      { unitId: 'kg/m^3', label: 'kg/m³', category: 'Density', factor: 1, dim: makeDim({ M: 1, L: -3 }), aliases: ['kg/m³'], subtitle: 'SI density' },
      { unitId: 'g/cm^3', label: 'g/cm³', category: 'Density', factor: 1000, dim: makeDim({ M: 1, L: -3 }), aliases: ['g/cm³'], subtitle: 'Gram/cm³' },
    ],
  },
];

export const ENGINEERING_EXTRA_UNITS: UnitDefinition[] = [
  // Extra Length / Speed / Accel
  { unitId: 'ft/s^2', label: 'ft/s²', category: 'Acceleration', factor: 0.3048, dim: makeDim({ L: 1, T: -2 }), aliases: ['ft/s²'], subtitle: 'Feet/s²' },
  // Extra Force & Moment/Torque
  { unitId: 'MN', label: 'MN', category: 'Force', factor: 1e6, dim: makeDim({ M: 1, L: 1, T: -2 }), subtitle: 'Meganewton' },
  { unitId: 'mN', label: 'mN', category: 'Force', factor: 1e-3, dim: makeDim({ M: 1, L: 1, T: -2 }), subtitle: 'Millinewton' },
  { unitId: 'kgf', label: 'kgf', category: 'Force', factor: 9.80665, dim: makeDim({ M: 1, L: 1, T: -2 }), subtitle: 'Kilogram-force' },
  { unitId: 'N*m', label: 'N·m', category: 'Moment', factor: 1, dim: makeDim({ M: 1, L: 2, T: -2 }), aliases: ['N·m', 'Nm'], subtitle: 'Newton-meter' },
  { unitId: 'kN*m', label: 'kN·m', category: 'Moment', factor: 1000, dim: makeDim({ M: 1, L: 2, T: -2 }), aliases: ['kN·m', 'kNm'], subtitle: 'Kilonewton-meter' },
  { unitId: 'lbf*ft', label: 'lbf·ft', category: 'Moment', factor: 1.3558179483314, dim: makeDim({ M: 1, L: 2, T: -2 }), aliases: ['lbf·ft', 'ft*lbf', 'ft·lbf'], subtitle: 'Pound-foot' },
  // Extra Energy & Power
  { unitId: 'Wh', label: 'Wh', category: 'Energy', factor: 3600, dim: makeDim({ M: 1, L: 2, T: -2 }), subtitle: 'Watt-hour' },
  { unitId: 'mW', label: 'mW', category: 'Power', factor: 1e-3, dim: makeDim({ M: 1, L: 2, T: -3 }), subtitle: 'Milliwatt' },
  // Extra Pressure / Stress
  { unitId: 'GPa', label: 'GPa', category: 'Pressure', factor: 1e9, dim: makeDim({ M: 1, L: -1, T: -2 }), subtitle: 'Gigapascal' },
  { unitId: 'atm', label: 'atm', category: 'Pressure', factor: 101325, dim: makeDim({ M: 1, L: -1, T: -2 }), subtitle: 'Atmosphere' },
  // Extra Area / Second Moment of Area / Volume
  { unitId: 'mm^2', label: 'mm²', category: 'Area', factor: 1e-6, dim: makeDim({ L: 2 }), aliases: ['mm²'], subtitle: 'Sq millimeter' },
  { unitId: 'in^2', label: 'in²', category: 'Area', factor: 0.00064516, dim: makeDim({ L: 2 }), aliases: ['in²'], subtitle: 'Sq inch' },
  { unitId: 'ft^2', label: 'ft²', category: 'Area', factor: 0.09290304, dim: makeDim({ L: 2 }), aliases: ['ft²'], subtitle: 'Sq foot' },
  { unitId: 'm^4', label: 'm⁴', category: 'Second Moment', factor: 1, dim: makeDim({ L: 4 }), aliases: ['m⁴'], subtitle: 'm⁴' },
  { unitId: 'cm^4', label: 'cm⁴', category: 'Second Moment', factor: 1e-8, dim: makeDim({ L: 4 }), aliases: ['cm⁴'], subtitle: 'cm⁴' },
  { unitId: 'mm^4', label: 'mm⁴', category: 'Second Moment', factor: 1e-12, dim: makeDim({ L: 4 }), aliases: ['mm⁴'], subtitle: 'mm⁴' },
  { unitId: 'in^4', label: 'in⁴', category: 'Second Moment', factor: 4.162314256e-7, dim: makeDim({ L: 4 }), aliases: ['in⁴'], subtitle: 'in⁴' },
  // Line load / Stiffness
  { unitId: 'N/m', label: 'N/m', category: 'Line Load', factor: 1, dim: makeDim({ M: 1, T: -2 }), subtitle: 'N/m' },
  { unitId: 'kN/m', label: 'kN/m', category: 'Line Load', factor: 1000, dim: makeDim({ M: 1, T: -2 }), subtitle: 'kN/m' },
  { unitId: 'lbf/ft', label: 'lbf/ft', category: 'Line Load', factor: 14.5939029372, dim: makeDim({ M: 1, T: -2 }), subtitle: 'lbf/ft' },
  // Angular velocity & Mass inertia
  { unitId: 'rad/s', label: 'rad/s', category: 'Angular Velocity', factor: 1, dim: makeDim({ A: 1, T: -1 }), subtitle: 'rad/s' },
  { unitId: 'rpm', label: 'rpm', category: 'Angular Velocity', factor: (2 * Math.PI) / 60, dim: makeDim({ A: 1, T: -1 }), subtitle: 'rev/min' },
  { unitId: 'kg*m^2', label: 'kg·m²', category: 'Mass Inertia', factor: 1, dim: makeDim({ M: 1, L: 2 }), aliases: ['kg·m²'], subtitle: 'kg·m²' },
  // Molar
  { unitId: 'mol', label: 'mol', category: 'Amount', factor: 1, dim: makeDim({ N: 1 }), subtitle: 'Mole' },
  { unitId: 'kmol', label: 'kmol', category: 'Amount', factor: 1000, dim: makeDim({ N: 1 }), subtitle: 'Kilomole' },
  // Electrical
  { unitId: 'A', label: 'A', category: 'Current', factor: 1, dim: makeDim({ I: 1 }), subtitle: 'Ampere' },
  { unitId: 'mA', label: 'mA', category: 'Current', factor: 1e-3, dim: makeDim({ I: 1 }), subtitle: 'Milliampere' },
  { unitId: 'kA', label: 'kA', category: 'Current', factor: 1e3, dim: makeDim({ I: 1 }), subtitle: 'Kiloampere' },
  { unitId: 'V', label: 'V', category: 'Voltage', factor: 1, dim: makeDim({ M: 1, L: 2, T: -3, I: -1 }), subtitle: 'Volt' },
  { unitId: 'mV', label: 'mV', category: 'Voltage', factor: 1e-3, dim: makeDim({ M: 1, L: 2, T: -3, I: -1 }), subtitle: 'Millivolt' },
  { unitId: 'kV', label: 'kV', category: 'Voltage', factor: 1e3, dim: makeDim({ M: 1, L: 2, T: -3, I: -1 }), subtitle: 'Kilovolt' },
  { unitId: 'Ω', label: 'Ω', category: 'Resistance', factor: 1, dim: makeDim({ M: 1, L: 2, T: -3, I: -2 }), aliases: ['ohm', 'Ohm'], subtitle: 'Ohm' },
  { unitId: 'kΩ', label: 'kΩ', category: 'Resistance', factor: 1e3, dim: makeDim({ M: 1, L: 2, T: -3, I: -2 }), aliases: ['kohm', 'kOhm'], subtitle: 'Kilohm' },
  { unitId: 'MΩ', label: 'MΩ', category: 'Resistance', factor: 1e6, dim: makeDim({ M: 1, L: 2, T: -3, I: -2 }), aliases: ['Mohm', 'MOhm'], subtitle: 'Megohm' },
  { unitId: 'F', label: 'F', category: 'Capacitance', factor: 1, dim: makeDim({ M: -1, L: -2, T: 4, I: 2 }), subtitle: 'Farad' },
  { unitId: 'mF', label: 'mF', category: 'Capacitance', factor: 1e-3, dim: makeDim({ M: -1, L: -2, T: 4, I: 2 }), subtitle: 'Millifarad' },
  { unitId: 'μF', label: 'μF', category: 'Capacitance', factor: 1e-6, dim: makeDim({ M: -1, L: -2, T: 4, I: 2 }), aliases: ['uF'], subtitle: 'Microfarad' },
  { unitId: 'nF', label: 'nF', category: 'Capacitance', factor: 1e-9, dim: makeDim({ M: -1, L: -2, T: 4, I: 2 }), subtitle: 'Nanofarad' },
  { unitId: 'pF', label: 'pF', category: 'Capacitance', factor: 1e-12, dim: makeDim({ M: -1, L: -2, T: 4, I: 2 }), subtitle: 'Picofarad' },
  { unitId: 'H', label: 'H', category: 'Inductance', factor: 1, dim: makeDim({ M: 1, L: 2, T: -2, I: -2 }), subtitle: 'Henry' },
  { unitId: 'mH', label: 'mH', category: 'Inductance', factor: 1e-3, dim: makeDim({ M: 1, L: 2, T: -2, I: -2 }), subtitle: 'Millihenry' },
  { unitId: 'μH', label: 'μH', category: 'Inductance', factor: 1e-6, dim: makeDim({ M: 1, L: 2, T: -2, I: -2 }), aliases: ['uH'], subtitle: 'Microhenry' },
  { unitId: 'Hz', label: 'Hz', category: 'Frequency', factor: 1, dim: makeDim({ T: -1 }), subtitle: 'Hertz' },
  { unitId: 'kHz', label: 'kHz', category: 'Frequency', factor: 1e3, dim: makeDim({ T: -1 }), subtitle: 'Kilohertz' },
  { unitId: 'MHz', label: 'MHz', category: 'Frequency', factor: 1e6, dim: makeDim({ T: -1 }), subtitle: 'Megahertz' },
  { unitId: 'VA', label: 'VA', category: 'Apparent Power', factor: 1, dim: makeDim({ M: 1, L: 2, T: -3 }), subtitle: 'Volt-Ampere' },
  { unitId: 'kVA', label: 'kVA', category: 'Apparent Power', factor: 1e3, dim: makeDim({ M: 1, L: 2, T: -3 }), subtitle: 'Kilovolt-Ampere' },
  { unitId: 'var', label: 'var', category: 'Reactive Power', factor: 1, dim: makeDim({ M: 1, L: 2, T: -3 }), subtitle: 'Volt-Ampere reactive' },
  { unitId: 'kvar', label: 'kvar', category: 'Reactive Power', factor: 1e3, dim: makeDim({ M: 1, L: 2, T: -3 }), subtitle: 'Kilovar' },
  // Thermal transport & specific properties
  { unitId: 'W/(m*K)', label: 'W/(m·K)', category: 'Thermal Conductivity', factor: 1, dim: makeDim({ M: 1, L: 1, T: -3, Theta: -1 }), aliases: ['W/(m·K)'], subtitle: 'Thermal conductivity' },
  { unitId: 'W/(m^2*K)', label: 'W/(m²·K)', category: 'Heat Transfer Coeff', factor: 1, dim: makeDim({ M: 1, T: -3, Theta: -1 }), aliases: ['W/(m²·K)'], subtitle: 'Convection coeff' },
  { unitId: 'J/(kg*K)', label: 'J/(kg·K)', category: 'Specific Heat', factor: 1, dim: makeDim({ L: 2, T: -2, Theta: -1 }), aliases: ['J/(kg·K)'], subtitle: 'Specific heat' },
  { unitId: 'kJ/(kg*K)', label: 'kJ/(kg·K)', category: 'Specific Heat', factor: 1000, dim: makeDim({ L: 2, T: -2, Theta: -1 }), aliases: ['kJ/(kg·K)'], subtitle: 'kJ/(kg·K)' },
  { unitId: 'm^3/kg', label: 'm³/kg', category: 'Specific Volume', factor: 1, dim: makeDim({ L: 3, M: -1 }), aliases: ['m³/kg'], subtitle: 'Specific volume' },
  { unitId: 'J/kg', label: 'J/kg', category: 'Specific Energy', factor: 1, dim: makeDim({ L: 2, T: -2 }), subtitle: 'J/kg' },
  { unitId: 'kJ/kg', label: 'kJ/kg', category: 'Specific Energy', factor: 1000, dim: makeDim({ L: 2, T: -2 }), subtitle: 'kJ/kg' },
  // Fluid mechanics, Machine design & Chemical engineering units
  { unitId: 'm^3/s', label: 'm³/s', category: 'Flow Rate', factor: 1, dim: makeDim({ L: 3, T: -1 }), aliases: ['m³/s'], subtitle: 'Cubic meter/sec' },
  { unitId: 'm^3/h', label: 'm³/h', category: 'Flow Rate', factor: 1 / 3600, dim: makeDim({ L: 3, T: -1 }), aliases: ['m³/h'], subtitle: 'Cubic meter/hour' },
  { unitId: 'L/s', label: 'L/s', category: 'Flow Rate', factor: 1e-3, dim: makeDim({ L: 3, T: -1 }), subtitle: 'Liter/sec' },
  { unitId: 'L/min', label: 'L/min', category: 'Flow Rate', factor: 1e-3 / 60, dim: makeDim({ L: 3, T: -1 }), aliases: ['LPM'], subtitle: 'Liter/min' },
  { unitId: 'kg/s', label: 'kg/s', category: 'Mass Flow', factor: 1, dim: makeDim({ M: 1, T: -1 }), subtitle: 'kg/s' },
  { unitId: 'kg/h', label: 'kg/h', category: 'Mass Flow', factor: 1 / 3600, dim: makeDim({ M: 1, T: -1 }), subtitle: 'kg/h' },
  { unitId: 'g/s', label: 'g/s', category: 'Mass Flow', factor: 1e-3, dim: makeDim({ M: 1, T: -1 }), subtitle: 'g/s' },
  { unitId: 'mol/s', label: 'mol/s', category: 'Molar Flow', factor: 1, dim: makeDim({ N: 1, T: -1 }), subtitle: 'mol/s' },
  { unitId: 'kmol/h', label: 'kmol/h', category: 'Molar Flow', factor: 1000 / 3600, dim: makeDim({ N: 1, T: -1 }), subtitle: 'kmol/h' },
  { unitId: 'Pa*s', label: 'Pa·s', category: 'Viscosity', factor: 1, dim: makeDim({ M: 1, L: -1, T: -1 }), aliases: ['Pa·s'], subtitle: 'Dynamic viscosity' },
  { unitId: 'mPa*s', label: 'mPa·s', category: 'Viscosity', factor: 1e-3, dim: makeDim({ M: 1, L: -1, T: -1 }), aliases: ['cP', 'mPa·s'], subtitle: 'Centipoise' },
  { unitId: 'N/mm', label: 'N/mm', category: 'Spring Rate', factor: 1000, dim: makeDim({ M: 1, T: -2 }), subtitle: 'N/mm' },
  { unitId: 'kN/mm', label: 'kN/mm', category: 'Spring Rate', factor: 1e6, dim: makeDim({ M: 1, T: -2 }), subtitle: 'kN/mm' },
  { unitId: 'rad/s^2', label: 'rad/s²', category: 'Angular Accel', factor: 1, dim: makeDim({ A: 1, T: -2 }), aliases: ['rad/s²'], subtitle: 'rad/s²' },
  { unitId: 'kg*m/s', label: 'kg·m/s', category: 'Momentum', factor: 1, dim: makeDim({ M: 1, L: 1, T: -1 }), aliases: ['kg·m/s', 'N*s', 'N·s'], subtitle: 'Momentum / Impulse' },
  { unitId: 'mol/L', label: 'mol/L', category: 'Concentration', factor: 1000, dim: makeDim({ N: 1, L: -3 }), aliases: ['M'], subtitle: 'Molarity' },
  { unitId: 'mol/m^3', label: 'mol/m³', category: 'Concentration', factor: 1, dim: makeDim({ N: 1, L: -3 }), aliases: ['mol/m³'], subtitle: 'mol/m³' },
  { unitId: 'g/mol', label: 'g/mol', category: 'Molar Mass', factor: 1e-3, dim: makeDim({ M: 1, N: -1 }), subtitle: 'g/mol' },
  { unitId: 'kg/mol', label: 'kg/mol', category: 'Molar Mass', factor: 1, dim: makeDim({ M: 1, N: -1 }), subtitle: 'kg/mol' },
  { unitId: 'kg/kmol', label: 'kg/kmol', category: 'Molar Mass', factor: 1e-3, dim: makeDim({ M: 1, N: -1 }), subtitle: 'kg/kmol' },
  { unitId: 'g/L', label: 'g/L', category: 'Density', factor: 1, dim: makeDim({ M: 1, L: -3 }), subtitle: 'g/L' },
  { unitId: 'kJ/mol', label: 'kJ/mol', category: 'Molar Energy', factor: 1000, dim: makeDim({ M: 1, L: 2, T: -2, N: -1 }), subtitle: 'kJ/mol' },
  { unitId: 'J/mol', label: 'J/mol', category: 'Molar Energy', factor: 1, dim: makeDim({ M: 1, L: 2, T: -2, N: -1 }), subtitle: 'J/mol' },
  { unitId: 'MJ', label: 'MJ', category: 'Energy', factor: 1e6, dim: makeDim({ M: 1, L: 2, T: -2 }), subtitle: 'Megajoule' },
  { unitId: 'kW/K', label: 'kW/K', category: 'Heat Capacity Rate', factor: 1000, dim: makeDim({ M: 1, L: 2, T: -3, Theta: -1 }), subtitle: 'kW/K' },
  { unitId: 'W/K', label: 'W/K', category: 'Heat Capacity Rate', factor: 1, dim: makeDim({ M: 1, L: 2, T: -3, Theta: -1 }), subtitle: 'W/K' },
];

const UNIT_LOOKUP = new Map<string, UnitDefinition>();
for (const group of UNIT_CATEGORIES) {
  for (const u of group.units) {
    UNIT_LOOKUP.set(u.unitId, u);
    if (!UNIT_LOOKUP.has(u.label)) {
      UNIT_LOOKUP.set(u.label, u);
    }
    if (u.aliases) {
      for (const al of u.aliases) {
        if (!UNIT_LOOKUP.has(al)) {
          UNIT_LOOKUP.set(al, u);
        }
      }
    }
  }
}
for (const u of ENGINEERING_EXTRA_UNITS) {
  if (!UNIT_LOOKUP.has(u.unitId)) UNIT_LOOKUP.set(u.unitId, u);
  if (!UNIT_LOOKUP.has(u.label)) UNIT_LOOKUP.set(u.label, u);
  if (u.aliases) {
    for (const al of u.aliases) {
      if (!UNIT_LOOKUP.has(al)) UNIT_LOOKUP.set(al, u);
    }
  }
}

export function getUnitDefinition(token: string): UnitDefinition | undefined {
  return UNIT_LOOKUP.get(token.trim());
}

export function dimsEqual(a: DimMap, b: DimMap): boolean {
  return (
    Math.abs(a.L - b.L) < 1e-9 &&
    Math.abs(a.M - b.M) < 1e-9 &&
    Math.abs(a.T - b.T) < 1e-9 &&
    Math.abs(a.Theta - b.Theta) < 1e-9 &&
    Math.abs(a.A - b.A) < 1e-9 &&
    Math.abs(a.I - b.I) < 1e-9 &&
    Math.abs(a.N - b.N) < 1e-9
  );
}

export function isDimensionless(d: DimMap): boolean {
  return dimsEqual(d, zeroDim());
}

function mulDims(a: DimMap, b: DimMap): DimMap {
  return {
    L: a.L + b.L,
    M: a.M + b.M,
    T: a.T + b.T,
    Theta: a.Theta + b.Theta,
    A: a.A + b.A,
    I: a.I + b.I,
    N: a.N + b.N,
  };
}

function divDims(a: DimMap, b: DimMap): DimMap {
  return {
    L: a.L - b.L,
    M: a.M - b.M,
    T: a.T - b.T,
    Theta: a.Theta - b.Theta,
    A: a.A - b.A,
    I: a.I - b.I,
    N: a.N - b.N,
  };
}

function powDim(d: DimMap, exp: number): DimMap {
  return {
    L: d.L * exp,
    M: d.M * exp,
    T: d.T * exp,
    Theta: d.Theta * exp,
    A: d.A * exp,
    I: d.I * exp,
    N: d.N * exp,
  };
}

function toSupNumber(n: number): string {
  const map: Record<string, string> = {
    '0': '⁰',
    '1': '¹',
    '2': '²',
    '3': '³',
    '4': '⁴',
    '5': '⁵',
    '6': '⁶',
    '7': '⁷',
    '8': '⁸',
    '9': '⁹',
    '-': '⁻',
  };
  return String(n)
    .split('')
    .map((c) => map[c] ?? c)
    .join('');
}

export function formatDimensionSignature(d: DimMap): string {
  if (isDimensionless(d)) return 'Dimensionless [1]';
  const parts: string[] = [];
  const entries: Array<[string, number]> = [
    ['M', d.M],
    ['L', d.L],
    ['T', d.T],
    ['I', d.I],
    ['Θ', d.Theta],
    ['N', d.N],
    ['A', d.A],
  ];
  for (const [sym, p] of entries) {
    if (Math.abs(p) < 1e-9) continue;
    const rounded = Math.round(p * 1000) / 1000;
    parts.push(rounded === 1 ? sym : `${sym}${toSupNumber(rounded)}`);
  }
  return `[${parts.join('·')}]`;
}

export function describeDimensionName(d: DimMap): string {
  if (isDimensionless(d)) return 'Dimensionless';
  if (dimsEqual(d, makeDim({ L: 1 }))) return 'Length';
  if (dimsEqual(d, makeDim({ L: 2 }))) return 'Area';
  if (dimsEqual(d, makeDim({ L: 3 }))) return 'Volume';
  if (dimsEqual(d, makeDim({ L: 4 }))) return 'Second Moment of Area';
  if (dimsEqual(d, makeDim({ M: 1 }))) return 'Mass';
  if (dimsEqual(d, makeDim({ T: 1 }))) return 'Time';
  if (dimsEqual(d, makeDim({ T: -1 }))) return 'Frequency';
  if (dimsEqual(d, makeDim({ Theta: 1 }))) return 'Temperature';
  if (dimsEqual(d, makeDim({ A: 1 }))) return 'Angle';
  if (dimsEqual(d, makeDim({ I: 1 }))) return 'Electric Current';
  if (dimsEqual(d, makeDim({ N: 1 }))) return 'Amount of Substance';
  if (dimsEqual(d, makeDim({ L: 1, T: -1 }))) return 'Velocity';
  if (dimsEqual(d, makeDim({ L: 1, T: -2 }))) return 'Acceleration';
  if (dimsEqual(d, makeDim({ M: 1, L: 1, T: -2 }))) return 'Force';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -2 }))) return 'Energy / Moment';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -3 }))) return 'Power';
  if (dimsEqual(d, makeDim({ M: 1, L: -1, T: -2 }))) return 'Pressure / Stress';
  if (dimsEqual(d, makeDim({ M: 1, L: -3 }))) return 'Density';
  if (dimsEqual(d, makeDim({ M: 1, L: 1, T: -1 }))) return 'Momentum';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -3, I: -1 }))) return 'Voltage';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -3, I: -2 }))) return 'Electrical Resistance / Impedance';
  if (dimsEqual(d, makeDim({ M: -1, L: -2, T: 4, I: 2 }))) return 'Capacitance';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -2, I: -2 }))) return 'Inductance';
  if (dimsEqual(d, makeDim({ M: 1, L: 1, T: -3, Theta: -1 }))) return 'Thermal Conductivity';
  return `Compound Quantity ${formatDimensionSignature(d)}`;
}

export function formatCompoundSiUnit(d: DimMap): string {
  if (isDimensionless(d)) return '';
  if (dimsEqual(d, makeDim({ L: 1 }))) return 'm';
  if (dimsEqual(d, makeDim({ L: 2 }))) return 'm²';
  if (dimsEqual(d, makeDim({ L: 3 }))) return 'm³';
  if (dimsEqual(d, makeDim({ L: 4 }))) return 'm⁴';
  if (dimsEqual(d, makeDim({ M: 1 }))) return 'kg';
  if (dimsEqual(d, makeDim({ T: 1 }))) return 's';
  if (dimsEqual(d, makeDim({ T: -1 }))) return 'Hz';
  if (dimsEqual(d, makeDim({ Theta: 1 }))) return 'K';
  if (dimsEqual(d, makeDim({ A: 1 }))) return 'rad';
  if (dimsEqual(d, makeDim({ I: 1 }))) return 'A';
  if (dimsEqual(d, makeDim({ N: 1 }))) return 'mol';
  if (dimsEqual(d, makeDim({ L: 1, T: -1 }))) return 'm/s';
  if (dimsEqual(d, makeDim({ L: 1, T: -2 }))) return 'm/s²';
  if (dimsEqual(d, makeDim({ M: 1, L: 1, T: -2 }))) return 'N';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -2 }))) return 'J';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -3 }))) return 'W';
  if (dimsEqual(d, makeDim({ M: 1, L: -1, T: -2 }))) return 'Pa';
  if (dimsEqual(d, makeDim({ M: 1, L: -3 }))) return 'kg/m³';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -3, I: -1 }))) return 'V';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -3, I: -2 }))) return 'Ω';
  if (dimsEqual(d, makeDim({ M: -1, L: -2, T: 4, I: 2 }))) return 'F';
  if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -2, I: -2 }))) return 'H';

  const pos: string[] = [];
  const neg: string[] = [];
  const basePairs: Array<[string, number]> = [
    ['kg', d.M],
    ['m', d.L],
    ['s', d.T],
    ['A', d.I],
    ['K', d.Theta],
    ['mol', d.N],
    ['rad', d.A],
  ];
  for (const [u, p] of basePairs) {
    if (Math.abs(p) < 1e-9) continue;
    const absP = Math.round(Math.abs(p) * 1000) / 1000;
    const fmt = absP === 1 ? u : `${u}${toSupNumber(absP)}`;
    if (p > 0) pos.push(fmt);
    else neg.push(fmt);
  }
  const numStr = pos.length ? pos.join('·') : '1';
  if (!neg.length) return numStr;
  if (neg.length === 1) return `${numStr}/${neg[0]}`;
  return `${numStr}/(${neg.join('·')})`;
}

export function getCompatibleUnitsForDim(d: DimMap): Array<{ unitId: string; label: string }> {
  const out: Array<{ unitId: string; label: string }> = [];
  const seen = new Set<string>();
  for (const cat of UNIT_CATEGORIES) {
    for (const u of cat.units) {
      if (dimsEqual(u.dim, d) && !seen.has(u.unitId)) {
        seen.add(u.unitId);
        out.push({ unitId: u.unitId, label: u.label });
      }
    }
  }
  for (const u of ENGINEERING_EXTRA_UNITS) {
    if (dimsEqual(u.dim, d) && !seen.has(u.unitId)) {
      seen.add(u.unitId);
      out.push({ unitId: u.unitId, label: u.label });
    }
  }
  // Useful derived aliases for Force / Energy / Power / Pressure
  if (dimsEqual(d, makeDim({ M: 1, L: 1, T: -2 }))) {
    out.push({ unitId: 'kg*m/s^2', label: 'kg·m/s²' });
  } else if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -2 }))) {
    out.push({ unitId: 'kg*m^2/s^2', label: 'kg·m²/s²' });
  } else if (dimsEqual(d, makeDim({ M: 1, L: 2, T: -3 }))) {
    out.push({ unitId: 'J/s', label: 'J/s' });
  } else if (dimsEqual(d, makeDim({ M: 1, L: -1, T: -2 }))) {
    out.push({ unitId: 'N/m^2', label: 'N/m²' });
  }
  if (!out.length && !isDimensionless(d)) {
    const auto = formatCompoundSiUnit(d);
    if (auto) out.push({ unitId: auto, label: auto });
  }
  return out;
}

export interface ParsedUnitSpec {
  factor: number;
  dim: DimMap;
  displayLabel: string;
  affineDef?: UnitDefinition; // non-null only if a single pure temperature unit (°C, °F, K)
}

function normalizeUnitText(raw: string): string {
  return raw
    .trim()
    .replace(/^\[|\]$/g, '')
    .replace(/·/g, '*')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/⁰/g, '^0')
    .replace(/¹/g, '^1')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁴/g, '^4')
    .replace(/⁵/g, '^5')
    .replace(/⁶/g, '^6')
    .replace(/⁷/g, '^7')
    .replace(/⁸/g, '^8')
    .replace(/⁹/g, '^9')
    .replace(/\^([0-9])/g, '^$1');
}

export function formatUnitPretty(raw: string): string {
  const clean = raw.trim().replace(/^\[|\]$/g, '');
  if (clean === 'g0') return 'g₀';
  const def = UNIT_LOOKUP.get(clean);
  if (def && !clean.includes('*') && !clean.includes('·')) {
    return def.label;
  }
  return clean
    .replace(/\*/g, '·')
    .replace(/\^\((-?[0-9]+)\)/g, (_, d) => toSupNumber(Number(d)))
    .replace(/\^(-?[0-9]+)/g, (_, d) => toSupNumber(Number(d)));
}

export function parseUnitSpec(rawSpec: string): ParsedUnitSpec {
  const trimmed = rawSpec.trim();
  const direct = UNIT_LOOKUP.get(trimmed) || UNIT_LOOKUP.get(trimmed.replace(/^\[|\]$/g, ''));
  if (direct) {
    return {
      factor: direct.factor,
      dim: { ...direct.dim },
      displayLabel: direct.label,
      affineDef: direct.isAffineTemp ? direct : undefined,
    };
  }

  const s = normalizeUnitText(trimmed);
  if (!s) {
    throw new MathEngineError('Empty unit specification.', 'INVALID_UNIT');
  }

  // Recursive descent parser for compound unit expressions: m/s^2, N*m, kg*m^2/s^2, W/(m^2*K), m^-2
  let pos = 0;
  const skipWs = () => {
    while (pos < s.length && /\s/.test(s[pos])) pos++;
  };

  interface UnitNodeEval {
    factor: number;
    dim: DimMap;
    isPureSingle: UnitDefinition | null;
  }

  const parseExpr = (): UnitNodeEval => {
    let left = parseFactor();
    while (true) {
      skipWs();
      if (pos >= s.length) break;
      const op = s[pos];
      if (op === '*' || op === '/') {
        pos++;
        const right = parseFactor();
        left = {
          factor: op === '*' ? left.factor * right.factor : left.factor / right.factor,
          dim: op === '*' ? mulDims(left.dim, right.dim) : divDims(left.dim, right.dim),
          isPureSingle: null,
        };
      } else {
        break;
      }
    }
    return left;
  };

  const parseFactor = (): UnitNodeEval => {
    skipWs();
    if (s[pos] === '(') {
      pos++;
      const inner = parseExpr();
      skipWs();
      if (s[pos] !== ')') {
        throw new MathEngineError(`Unclosed parenthesis in unit '${rawSpec}'.`, 'INVALID_UNIT');
      }
      pos++;
      skipWs();
      if (s[pos] === '^') {
        const exp = parseExponent();
        return {
          factor: Math.pow(inner.factor, exp),
          dim: powDim(inner.dim, exp),
          isPureSingle: null,
        };
      }
      return inner;
    }

    const tokMatch = s.slice(pos).match(/^([°]?[A-Za-zμΩ_][A-Za-z0-9_°Ω]*|°[CF])/);
    if (!tokMatch) {
      throw new MathEngineError(`Invalid unit token near '${s.slice(pos)}' in '${rawSpec}'.`, 'INVALID_UNIT');
    }
    const sym = tokMatch[1];
    pos += sym.length;
    const def = UNIT_LOOKUP.get(sym);
    if (!def) {
      throw new MathEngineError(`Unknown unit '${sym}'.`, 'UNKNOWN_UNIT');
    }
    skipWs();
    if (s[pos] === '^') {
      const exp = parseExponent();
      return {
        factor: Math.pow(def.factor, exp),
        dim: powDim(def.dim, exp),
        isPureSingle: exp === 1 && def.isAffineTemp ? def : null,
      };
    }
    return {
      factor: def.factor,
      dim: { ...def.dim },
      isPureSingle: def.isAffineTemp ? def : null,
    };
  };

  const parseExponent = (): number => {
    pos++; // skip '^'
    skipWs();
    let wrapped = false;
    if (s[pos] === '(') {
      wrapped = true;
      pos++;
      skipWs();
    }
    const numM = s.slice(pos).match(/^(-?\d+(?:\.\d+)?)/);
    if (!numM) {
      throw new MathEngineError(`Expected numeric exponent in unit '${rawSpec}'.`, 'INVALID_UNIT');
    }
    const val = Number(numM[1]);
    pos += numM[1].length;
    if (wrapped) {
      skipWs();
      if (s[pos] !== ')') {
        throw new MathEngineError(`Unclosed exponent parenthesis in unit '${rawSpec}'.`, 'INVALID_UNIT');
      }
      pos++;
    }
    return val;
  };

  const res = parseExpr();
  skipWs();
  if (pos < s.length) {
    throw new MathEngineError(`Unexpected token '${s.slice(pos)}' in unit '${rawSpec}'.`, 'INVALID_UNIT');
  }

  return {
    factor: res.factor,
    dim: res.dim,
    displayLabel: formatUnitPretty(trimmed),
    affineDef: res.isPureSingle ?? undefined,
  };
}

// ============================================================================
// EXPRESSION TOKENIZER & PARSER WITH PHYSICAL UNITS
// ============================================================================

export interface PhysicalValue {
  value: number; // In SI base units (Kelvin for absolute temp; ΔK for temp delta)
  dim: DimMap;
  tempKind?: 'absolute' | 'delta';
}

interface ParsedInputSummary {
  rawText: string;
  siText: string;
  dimensionName: string;
}

const MATH_FUNCS = new Set([
  'sqrt', 'cbrt', 'root', 'abs', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'asin', 'acos', 'atan', 'arcsin', 'arccos', 'arctan', 'ln', 'log', 'exp',
  'floor', 'ceil', 'round',
]);

const RESERVED_CONSTANTS = new Set(['pi', 'e', 'oo', 'Infinity', 'i']);

function formatCleanNum(n: number, precision = 6): string {
  if (!Number.isFinite(n)) return String(n);
  if (Math.abs(n) < 1e-12) return '0';
  const rounded = Number(n.toFixed(precision));
  if (Object.is(rounded, -0)) return '0';
  return String(rounded);
}

function toFractionApprox(val: number): string | null {
  if (!Number.isFinite(val) || Number.isInteger(val)) return null;
  const roundedInt = Math.round(val);
  if (Math.abs(val - roundedInt) < 1e-9) return null;
  const sign = val < 0 ? -1 : 1;
  const absV = Math.abs(val);
  let h1 = 1;
  let h0 = 0;
  let k1 = 0;
  let k0 = 1;
  let b = absV;
  for (let iter = 0; iter < 24; iter++) {
    const a = Math.floor(b);
    const h2 = a * h1 + h0;
    const k2 = a * k1 + k0;
    if (k2 > 1000) break;
    h0 = h1;
    h1 = h2;
    k0 = k1;
    k1 = k2;
    const rem = b - a;
    if (rem < 1e-12) break;
    b = 1 / rem;
  }
  if (k1 > 1 && Math.abs(absV - h1 / k1) < 1e-6) {
    return `${sign * h1}/${k1}`;
  }
  return null;
}

function formatUnitLatex(unitDisplay: string): string {
  if (!unitDisplay) return '';
  let s = unitDisplay.trim();
  if (s === 'K (ΔT)') return '\\text{K}\\;(\\Delta T)';
  if (s === '°C (ΔT)') return '{}^{\\circ}\\text{C}\\;(\\Delta T)';
  if (s === '°F (ΔT)') return '{}^{\\circ}\\text{F}\\;(\\Delta T)';
  if (s === '°C') return '{}^{\\circ}\\text{C}';
  if (s === '°F') return '{}^{\\circ}\\text{F}';
  if (s === 'g₀' || s === 'g0') return '\\text{g}_{0}';

  const supMap: Record<string, string> = {
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
    '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-',
  };

  // Tokenize letters/μ/Ω/° and trailing superscripts cleanly
  s = s.replace(/°([CF])/g, '{}^{\\circ}\\text{$1}');
  s = s.replace(/([A-Za-zμΩ]+)([⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+)/g, (_, sym, sups) => {
    const exp = sups
      .split('')
      .map((c: string) => supMap[c] ?? c)
      .join('');
    return `\\text{${sym}}^{${exp}}`;
  });
  s = s.replace(/([A-Za-zμΩ]+)(?![^{]*\})/g, (m, _g, offset, full) => {
    // Avoid double-wrapping inside already generated \text{...}
    const before = full.slice(Math.max(0, offset - 6), offset);
    if (before.endsWith('\\text{') || before.endsWith('\\')) return m;
    return `\\text{${m}}`;
  });
  return s.replace(/·/g, '\\cdot ');
}

// Preprocess expression string so unicode math symbols & superscripts convert to parseable form,
// while preserving explicit [unit] tokens and number+unit attachments!
function preprocessPhysicalInput(raw: string): string {
  let s = raw.trim();
  // Normalize superscripts ² -> ^2, ³ -> ^3, ⁻¹ -> ^(-1)
  const supMap: Record<string, string> = {
    '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
    '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-',
  };
  s = s.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+)/g, (m) => {
    const digits = m.split('').map((c) => supMap[c] ?? c).join('');
    return digits.length > 1 || digits.startsWith('-') ? `^(${digits})` : `^${digits}`;
  });
  s = s
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*([0-9A-Za-z]+)/g, 'sqrt($1)')
    .replace(/∛\s*\(/g, 'cbrt(')
    .replace(/π/g, 'pi')
    .replace(/×/g, '*')
    .replace(/·/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/–/g, '-')
    .replace(/g₀|g_0/g, 'g0')
    .replace(/\barcsin\b/g, 'asin')
    .replace(/\barccos\b/g, 'acos')
    .replace(/\barctan\b/g, 'atan');
  return s;
}

type ExprTok =
  | { type: 'num'; val: number; raw: string }
  | { type: 'unit'; spec: ParsedUnitSpec; raw: string }
  | { type: 'fn'; name: string }
  | { type: 'const'; val: number; raw: string }
  | { type: 'op'; val: string }
  | { type: 'unknown_id'; val: string };

const MULTI_WORD_UNITS = Array.from(UNIT_LOOKUP.keys())
  .filter((k) => k.length >= 2 || k === '°C' || k === '°F')
  .sort((a, b) => b.length - a.length);

const SINGLE_CHAR_UNITS = new Set(['m', 'g', 's', 'h', 'N', 'J', 'W', 'K', 'L', 'Ω']);

function tokenizePhysicalExpression(rawInput: string): {
  tokens: ExprTok[];
  hasUnits: boolean;
  hasExplicitBracketUnits: boolean;
  hasUnknownIdentifier: boolean;
} {
  const s = preprocessPhysicalInput(rawInput);
  const tokens: ExprTok[] = [];
  let hasUnits = false;
  let hasExplicitBracketUnits = false;
  let hasUnknownIdentifier = false;
  let i = 0;

  const isUnitContextForSingleChar = (): boolean => {
    const prev = tokens[tokens.length - 1];
    if (!prev) return false;
    if (prev.type === 'num') return true;
    if (prev.type === 'op' && (prev.val === '/' || prev.val === '*' || prev.val === ')')) {
      // Allow denominator unit after unit*unit or number*unit/unit (e.g. m/s, 10 kg * m / s^2)
      const prev2 = tokens[tokens.length - 2];
      if (prev.val !== ')' && prev2?.type === 'unit') return true;
      if (prev.val === ')') return false;
    }
    return false;
  };

  while (i < s.length) {
    if (/\s/.test(s[i])) {
      i++;
      continue;
    }

    // 1. Explicit bracketed unit token [km], [m/s^2], [°C], [g0]
    if (s[i] === '[') {
      const closeIdx = s.indexOf(']', i + 1);
      if (closeIdx > i + 1) {
        const inner = s.slice(i + 1, closeIdx).trim();
        try {
          const spec = parseUnitSpec(inner);
          tokens.push({ type: 'unit', spec, raw: inner });
          hasUnits = true;
          hasExplicitBracketUnits = true;
          i = closeIdx + 1;
          continue;
        } catch (err) {
          // If it looks like a unit bracket inside an expression, propagate unknown unit if explicitly tagged
          if (!/[,;]/.test(inner)) {
            throw err;
          }
        }
      }
    }

    // 2. Numeric literal (avoid consuming e as scientific notation unless followed by [+-]?\d+)
    if (/[0-9.]/.test(s[i])) {
      const numM = s.slice(i).match(/^(\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/);
      if (numM) {
        const numStr = numM[0];
        tokens.push({ type: 'num', val: Number(numStr), raw: numStr });
        i += numStr.length;
        continue;
      }
    }

    // 3. Multi-char unit or °C / °F (must not cut a longer function name like min -> minute vs min(...)! check '(' after)
    let matchedUnit = false;
    for (const uKey of MULTI_WORD_UNITS) {
      if (s.startsWith(uKey, i)) {
        const nextCh = s[i + uKey.length] || '';
        const boundaryOk = !/[A-Za-z0-9_]/.test(nextCh) || uKey === '°C' || uKey === '°F';
        const isFnCall = nextCh === '(';
        const prev = tokens[tokens.length - 1];
        // Words like 'in', 'day', 'min', 'ton', 'bar', 'cal', 'psi', 'hp', 'lb' require unit context (after number or unit op)
        const needsNumPrefix = ['in', 'day', 'min', 'ton', 'bar', 'cal', 'psi', 'hp', 'lb', 'ft', 'g0', 'var', 'VA', 'Wh', 'mol', 'atm', 'Nm'].includes(uKey);
        const inUnitContext = prev?.type === 'num' || (prev?.type === 'op' && (prev.val === '/' || prev.val === '*') && tokens[tokens.length - 2]?.type === 'unit');
        if (boundaryOk && !isFnCall && (!needsNumPrefix || inUnitContext)) {
          const spec = parseUnitSpec(uKey);
          tokens.push({ type: 'unit', spec, raw: uKey });
          hasUnits = true;
          i += uKey.length;
          matchedUnit = true;
          break;
        }
      }
    }
    if (matchedUnit) continue;

    // 4. Operators & Delimiters
    if ('+-*/^(),'.includes(s[i])) {
      tokens.push({ type: 'op', val: s[i] });
      i++;
      continue;
    }

    // 5. Identifier (function, constant, single-char unit, or unknown variable)
    const idM = s.slice(i).match(/^([A-Za-z_°μΩ][A-Za-z0-9_]*)/);
    if (idM) {
      const word = idM[1];
      const nextCh = s[i + word.length] || '';
      if (MATH_FUNCS.has(word) && (nextCh === '(' || /\s*\(/.test(s.slice(i + word.length)))) {
        tokens.push({ type: 'fn', name: word });
        i += word.length;
        continue;
      }
      if (word === 'pi') {
        tokens.push({ type: 'const', val: Math.PI, raw: 'π' });
        i += word.length;
        continue;
      }
      if (word === 'e' && !isUnitContextForSingleChar()) {
        tokens.push({ type: 'const', val: Math.E, raw: 'e' });
        i += word.length;
        continue;
      }
      if (SINGLE_CHAR_UNITS.has(word) && isUnitContextForSingleChar()) {
        const spec = parseUnitSpec(word);
        tokens.push({ type: 'unit', spec, raw: word });
        hasUnits = true;
        i += word.length;
        continue;
      }
      if (RESERVED_CONSTANTS.has(word)) {
        tokens.push({ type: 'unknown_id', val: word });
        hasUnknownIdentifier = true;
        i += word.length;
        continue;
      }
      tokens.push({ type: 'unknown_id', val: word });
      hasUnknownIdentifier = true;
      i += word.length;
      continue;
    }

    tokens.push({ type: 'unknown_id', val: s[i] });
    hasUnknownIdentifier = true;
    i++;
  }

  return { tokens, hasUnits, hasExplicitBracketUnits, hasUnknownIdentifier };
}

export function detectUnitExpression(rawInput: string): boolean {
  if (!rawInput || typeof rawInput !== 'string') return false;
  const trimmed = rawInput.trim();
  // Quick reject for multi-equation systems, matrices, calculus templates, relations
  if (/[;=<>≤≥≠]/.test(trimmed)) return false;
  if (/^(Matrix|vec|parametric|polar|piecewise|Limit|Sum|Product|Integral|Derivative|linreg|taylor)\s*\(/i.test(trimmed)) {
    return false;
  }
  try {
    const tokRes = tokenizePhysicalExpression(trimmed);
    if (!tokRes.hasUnits) return false;
    // Only engage unit engine if there are no stray algebra variables (unless explicit [unit] tokens were inserted)
    if (tokRes.hasUnknownIdentifier && !tokRes.hasExplicitBracketUnits) {
      return false;
    }
    return true;
  } catch {
    // Explicit bracketed unknown unit errors should still trigger inside unit solver
    return /\[[A-Za-zμ°0-9/*^·]+\]/.test(trimmed);
  }
}

export function solvePhysicalExpression(
  rawExpression: string,
  settings: Partial<AppSettings> = {},
  options: { unitMode?: 'auto' | 'custom'; targetUnit?: string } = {}
): MathResult {
  const startTime = performance.now();
  const precision = settings.decimalPrecision ?? 6;
  const unitMode: 'auto' | 'custom' = options.unitMode === 'custom' && options.targetUnit?.trim() ? 'custom' : 'auto';
  const requestedTarget = (options.targetUnit || '').trim();

  const { tokens, hasUnknownIdentifier } = tokenizePhysicalExpression(rawExpression);
  if (hasUnknownIdentifier) {
    const unk = tokens.find((t) => t.type === 'unknown_id');
    throw new MathEngineError(
      `Unsupported symbolic variable '${unk && unk.type === 'unknown_id' ? unk.val : ''}' inside a dimensional physical calculation.`,
      'DIMENSIONAL_VARIABLE_ERROR'
    );
  }

  const parsedInputs: ParsedInputSummary[] = [];

  // Recursive descent evaluator on ExprTok[]
  // Precedence:
  //   expr = term (('+' | '-') term)*
  //   term = unary (('*' | '/' | implicitMul) unary)*
  //   unary = ('+' | '-') unary | quantity
  //   quantity = power (attachedUnitSuffix)*
  //   power = primary ('^' unary)?
  //   primary = num | const | unitAtom | fn '(' arglist ')' | '(' expr ')'

  let idx = 0;
  const peek = (): ExprTok | undefined => tokens[idx];
  const consume = (): ExprTok => tokens[idx++];

  const addPhysical = (a: PhysicalValue, b: PhysicalValue, op: '+' | '-'): PhysicalValue => {
    if (!dimsEqual(a.dim, b.dim)) {
      throw new MathEngineError(
        `Dimensional mismatch: cannot ${op === '+' ? 'add' : 'subtract'} ${describeDimensionName(
          a.dim
        )} ${formatDimensionSignature(a.dim)} and ${describeDimensionName(
          b.dim
        )} ${formatDimensionSignature(b.dim)}. Only quantities with identical physical dimensions can be combined with ${op}.`,
        'DIMENSIONAL_MISMATCH'
      );
    }

    // Special thermodynamic handling for Temperature Θ¹
    if (dimsEqual(a.dim, makeDim({ Theta: 1 }))) {
      const aKind = a.tempKind || 'absolute';
      const bKind = b.tempKind || 'absolute';
      if (op === '+') {
        if (aKind === 'absolute' && bKind === 'absolute') {
          throw new MathEngineError(
            `Invalid temperature addition: cannot add two absolute temperatures (${formatCleanNum(
              a.value,
              precision
            )} K + ${formatCleanNum(
              b.value,
              precision
            )} K). Subtract temperatures to obtain a temperature difference (ΔT), or add a temperature difference.`,
            'TEMPERATURE_ARITHMETIC_ERROR'
          );
        }
        return {
          value: a.value + b.value,
          dim: { ...a.dim },
          tempKind: aKind === 'delta' && bKind === 'delta' ? 'delta' : 'absolute',
        };
      } else {
        // Subtraction
        if (aKind === 'absolute' && bKind === 'absolute') {
          return {
            value: a.value - b.value,
            dim: { ...a.dim },
            tempKind: 'delta',
          };
        }
        if (aKind === 'delta' && bKind === 'absolute') {
          throw new MathEngineError(
            'Invalid temperature subtraction: cannot subtract an absolute temperature from a temperature difference (ΔT − T_abs).',
            'TEMPERATURE_ARITHMETIC_ERROR'
          );
        }
        return {
          value: a.value - b.value,
          dim: { ...a.dim },
          tempKind: aKind, // abs - delta = abs; delta - delta = delta
        };
      }
    }

    return {
      value: op === '+' ? a.value + b.value : a.value - b.value,
      dim: { ...a.dim },
    };
  };

  const applyUnitSpecToNum = (numVal: number, spec: ParsedUnitSpec, rawNum: string): PhysicalValue => {
    if (spec.affineDef) {
      const offset = spec.affineDef.offset ?? 0;
      const siKelvin = numVal * spec.factor + offset;
      parsedInputs.push({
        rawText: `${rawNum} ${spec.displayLabel}`,
        siText: `${formatCleanNum(siKelvin, precision)} K`,
        dimensionName: 'Temperature (Affine → Kelvin)',
      });
      return {
        value: siKelvin,
        dim: { ...spec.dim },
        tempKind: 'absolute',
      };
    }
    const siVal = numVal * spec.factor;
    parsedInputs.push({
      rawText: `${rawNum} ${spec.displayLabel}`,
      siText: `${formatCleanNum(siVal, precision)} ${formatCompoundSiUnit(spec.dim)}`.trim(),
      dimensionName: describeDimensionName(spec.dim),
    });
    return {
      value: siVal,
      dim: { ...spec.dim },
    };
  };

  const parseExpr = (): PhysicalValue => {
    let left = parseTerm();
    while (true) {
      const t = peek();
      if (t?.type === 'op' && (t.val === '+' || t.val === '-')) {
        consume();
        const right = parseTerm();
        left = addPhysical(left, right, t.val);
      } else {
        break;
      }
    }
    return left;
  };

  const startsImplicitFactor = (t: ExprTok | undefined): boolean => {
    if (!t) return false;
    return t.type === 'unit' || t.type === 'fn' || t.type === 'const' || (t.type === 'op' && t.val === '(');
  };

  const parseTerm = (): PhysicalValue => {
    let left = parseUnary();
    while (true) {
      const t = peek();
      if (t?.type === 'op' && (t.val === '*' || t.val === '/')) {
        consume();
        const right = parseUnary();
        if (t.val === '/') {
          if (Math.abs(right.value) < 1e-15) {
            throw new MathEngineError('Division by zero in physical calculation.', 'DIVISION_BY_ZERO');
          }
          left = {
            value: left.value / right.value,
            dim: divDims(left.dim, right.dim),
            tempKind: dimsEqual(divDims(left.dim, right.dim), makeDim({ Theta: 1 })) ? left.tempKind : undefined,
          };
        } else {
          left = {
            value: left.value * right.value,
            dim: mulDims(left.dim, right.dim),
            tempKind: dimsEqual(mulDims(left.dim, right.dim), makeDim({ Theta: 1 }))
              ? left.tempKind || right.tempKind
              : undefined,
          };
        }
      } else if (startsImplicitFactor(t)) {
        const right = parseUnary();
        left = {
          value: left.value * right.value,
          dim: mulDims(left.dim, right.dim),
          tempKind: dimsEqual(mulDims(left.dim, right.dim), makeDim({ Theta: 1 }))
            ? left.tempKind || right.tempKind
            : undefined,
        };
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): PhysicalValue => {
    const t = peek();
    if (t?.type === 'op' && (t.val === '+' || t.val === '-')) {
      consume();
      const inner = parseUnary();
      if (t.val === '-') {
        if (dimsEqual(inner.dim, makeDim({ Theta: 1 })) && inner.tempKind === 'absolute') {
          return {
            value: -inner.value,
            dim: { ...inner.dim },
            tempKind: 'absolute',
          };
        }
        return { value: -inner.value, dim: { ...inner.dim }, tempKind: inner.tempKind };
      }
      return inner;
    }
    return parseQuantity();
  };

  // Binds a number/power with immediately attached unit chain (e.g. `120 km`, `9.81 m/s^2`, `2 h`, `16 ([m])^2`)
  // so `120 km / 2 h` parses cleanly as `(120 km) / (2 h)`!
  const parseUnitPowerItem = (): { factor: number; dim: DimMap; label: string; affineDef?: UnitDefinition } => {
    let baseSpec: ParsedUnitSpec;
    const t = peek();
    const tNext1 = tokens[idx + 1];
    const tNext2 = tokens[idx + 2];
    if (t?.type === 'unit') {
      consume();
      baseSpec = t.spec;
    } else if (t?.type === 'op' && t.val === '(' && tNext1?.type === 'unit' && tNext2?.type === 'op' && tNext2.val === ')') {
      consume(); // (
      const u = consume() as Extract<ExprTok, { type: 'unit' }>;
      consume(); // )
      baseSpec = u.spec;
    } else {
      throw new MathEngineError('Expected unit token.', 'INVALID_UNIT');
    }

    let factor = baseSpec.factor;
    let dim = { ...baseSpec.dim };
    let label = baseSpec.displayLabel;
    let affineDef = baseSpec.affineDef;

    const expTok = peek();
    if (expTok?.type === 'op' && expTok.val === '^') {
      consume();
      const expVal = parseUnary();
      if (!isDimensionless(expVal.dim)) {
        throw new MathEngineError('Exponent on a unit must be dimensionless.', 'DIMENSIONAL_MISMATCH');
      }
      const p = expVal.value;
      factor = Math.pow(factor, p);
      dim = powDim(dim, p);
      label = p === 1 ? label : `${label}${toSupNumber(p)}`;
      if (p !== 1) affineDef = undefined;
    }

    return { factor, dim, label, affineDef };
  };

  const canStartUnitItem = (offset = 0): boolean => {
    const t0 = tokens[idx + offset];
    if (t0?.type === 'unit') return true;
    const t1 = tokens[idx + offset + 1];
    const t2 = tokens[idx + offset + 2];
    if (
      t0?.type === 'op' &&
      t0.val === '(' &&
      t1?.type === 'unit' &&
      t2?.type === 'op' &&
      t2.val === ')'
    ) {
      return true;
    }
    return false;
  };

  const parseQuantity = (): PhysicalValue => {
    const base = parsePower();
    // If dimensionless number/expression is immediately followed by a unit (e.g. `120 km`, `9.81 m/s^2`, `16 ([m])^2`)
    if (isDimensionless(base.dim) && canStartUnitItem(0)) {
      const first = parseUnitPowerItem();
      let totalFactor = first.factor;
      let totalDim = first.dim;
      let combinedLabel = first.label;
      let affineDef = first.affineDef;
      let isCompound = false;

      while (true) {
        const nxt = peek();
        if (nxt?.type === 'op' && (nxt.val === '/' || nxt.val === '*') && canStartUnitItem(1)) {
          consume();
          const rhsUnit = parseUnitPowerItem();
          isCompound = true;
          affineDef = undefined;
          if (nxt.val === '/') {
            totalFactor /= rhsUnit.factor;
            totalDim = divDims(totalDim, rhsUnit.dim);
            combinedLabel = `${combinedLabel}/${rhsUnit.label}`;
          } else {
            totalFactor *= rhsUnit.factor;
            totalDim = mulDims(totalDim, rhsUnit.dim);
            combinedLabel = `${combinedLabel}·${rhsUnit.label}`;
          }
        } else {
          break;
        }
      }

      if (!isCompound && affineDef) {
        return applyUnitSpecToNum(
          base.value,
          { factor: totalFactor, dim: totalDim, displayLabel: combinedLabel, affineDef },
          formatCleanNum(base.value, precision)
        );
      }
      return applyUnitSpecToNum(
        base.value,
        { factor: totalFactor, dim: totalDim, displayLabel: combinedLabel },
        formatCleanNum(base.value, precision)
      );
    }

    return base;
  };

  const parsePower = (): PhysicalValue => {
    let base = parsePrimary();
    const expTok = peek();
    if (expTok?.type === 'op' && expTok.val === '^') {
      consume();
      const exp = parseUnary();
      if (!isDimensionless(exp.dim)) {
        throw new MathEngineError(
          `Exponent must be dimensionless, got ${describeDimensionName(exp.dim)} ${formatDimensionSignature(exp.dim)}.`,
          'DIMENSIONAL_MISMATCH'
        );
      }
      if (dimsEqual(base.dim, makeDim({ Theta: 1 })) && base.tempKind === 'absolute') {
        // Raising Kelvin temperature to a power uses thermodynamic Kelvin directly
      }
      base = {
        value: Math.pow(base.value, exp.value),
        dim: powDim(base.dim, exp.value),
      };
    }
    return base;
  };

  const parsePrimary = (): PhysicalValue => {
    const t = peek();
    if (!t) {
      throw new MathEngineError('Unexpected end of physical expression.', 'SYNTAX_ERROR');
    }
    if (t.type === 'num') {
      consume();
      return { value: t.val, dim: zeroDim() };
    }
    if (t.type === 'const') {
      consume();
      return { value: t.val, dim: zeroDim() };
    }
    if (t.type === 'unit') {
      const u = parseUnitPowerItem();
      return {
        value: u.factor + (u.affineDef?.offset ?? 0),
        dim: u.dim,
        tempKind: u.affineDef ? 'absolute' : undefined,
      };
    }
    if (t.type === 'op' && t.val === '(') {
      consume();
      const inner = parseExpr();
      const close = peek();
      if (!close || close.type !== 'op' || close.val !== ')') {
        throw new MathEngineError('Unclosed opening parenthesis \'(\'.', 'UNBALANCED_DELIMITERS');
      }
      consume();
      return inner;
    }
    if (t.type === 'fn') {
      consume();
      const open = peek();
      if (!open || open.type !== 'op' || open.val !== '(') {
        throw new MathEngineError(`Expected '(' after function '${t.name}'.`, 'SYNTAX_ERROR');
      }
      consume();
      const args: PhysicalValue[] = [parseExpr()];
      while (true) {
        const commaTok = peek();
        if (commaTok?.type === 'op' && commaTok.val === ',') {
          consume();
          args.push(parseExpr());
        } else {
          break;
        }
      }
      const close = peek();
      if (!close || close.type !== 'op' || close.val !== ')') {
        throw new MathEngineError(`Expected ')' closing '${t.name}(...)'.`, 'UNBALANCED_DELIMITERS');
      }
      consume();

      const fn = t.name;
      const a0 = args[0];
      if (fn === 'abs') {
        return { value: Math.abs(a0.value), dim: { ...a0.dim }, tempKind: a0.tempKind };
      }
      if (fn === 'sqrt' || fn === 'cbrt' || fn === 'root') {
        const rootOrd = fn === 'sqrt' ? 2 : fn === 'cbrt' ? 3 : args[1]?.value;
        if (!rootOrd || !Number.isFinite(rootOrd) || rootOrd === 0) {
          throw new MathEngineError('Invalid root index.', 'INVALID_ROOT');
        }
        if (fn === 'root' && args[1] && !isDimensionless(args[1].dim)) {
          throw new MathEngineError('Root index must be dimensionless.', 'DIMENSIONAL_MISMATCH');
        }
        if (rootOrd % 2 === 0 && a0.value < 0) {
          throw new MathEngineError('Cannot take an even root of a negative physical quantity.', 'DOMAIN_ERROR');
        }
        const entries: Array<[keyof DimMap, number]> = [
          ['L', a0.dim.L],
          ['M', a0.dim.M],
          ['T', a0.dim.T],
          ['Theta', a0.dim.Theta],
          ['A', a0.dim.A],
        ];
        for (const [k, exp] of entries) {
          if (Math.abs(exp) > 1e-9 && Math.abs((exp / rootOrd) - Math.round(exp / rootOrd)) > 1e-6) {
            throw new MathEngineError(
              `Cannot take ${rootOrd === 2 ? 'square' : `${rootOrd}-th`} root of ${describeDimensionName(
                a0.dim
              )} ${formatDimensionSignature(a0.dim)}: resulting unit exponent for '${k}' would be fractional (${exp}/${rootOrd}).`,
              'DIMENSIONAL_MISMATCH'
            );
          }
        }
        const newDim = powDim(a0.dim, 1 / rootOrd);
        const val = a0.value < 0 ? -Math.pow(-a0.value, 1 / rootOrd) : Math.pow(a0.value, 1 / rootOrd);
        return { value: val, dim: newDim };
      }

      if (['sin', 'cos', 'tan', 'cot', 'sec', 'csc'].includes(fn)) {
        const isAngle = dimsEqual(a0.dim, makeDim({ A: 1 }));
        if (!isDimensionless(a0.dim) && !isAngle) {
          throw new MathEngineError(
            `Trigonometric function ${fn}() requires an Angle (rad/deg) or dimensionless input, got ${describeDimensionName(
              a0.dim
            )}.`,
            'DIMENSIONAL_MISMATCH'
          );
        }
        const radVal =
          isAngle || settings.angleMode !== 'degrees'
            ? a0.value
            : (a0.value * Math.PI) / 180;
        const trigMap: Record<string, (x: number) => number> = {
          sin: Math.sin,
          cos: Math.cos,
          tan: Math.tan,
          cot: (x) => 1 / Math.tan(x),
          sec: (x) => 1 / Math.cos(x),
          csc: (x) => 1 / Math.sin(x),
        };
        return { value: trigMap[fn](radVal), dim: zeroDim() };
      }

      // Transcendental / rounding functions require dimensionless input
      if (!isDimensionless(a0.dim)) {
        throw new MathEngineError(
          `Function ${fn}() requires a dimensionless argument, got ${describeDimensionName(
            a0.dim
          )} ${formatDimensionSignature(a0.dim)}.`,
          'DIMENSIONAL_MISMATCH'
        );
      }
      const scalarMap: Record<string, (x: number) => number> = {
        ln: Math.log,
        log: (x) => (args[1] ? Math.log(x) / Math.log(args[1].value) : Math.log10(x)),
        exp: Math.exp,
        floor: Math.floor,
        ceil: Math.ceil,
        round: Math.round,
        asin: Math.asin,
        acos: Math.acos,
        atan: Math.atan,
      };
      if (scalarMap[fn]) {
        return { value: scalarMap[fn](a0.value), dim: zeroDim() };
      }
    }

    throw new MathEngineError(`Unexpected token '${'raw' in t ? t.raw : JSON.stringify(t)}' in physical expression.`, 'SYNTAX_ERROR');
  };

  const resultVal = parseExpr();
  if (idx < tokens.length) {
    const leftover = tokens[idx];
    throw new MathEngineError(
      `Unexpected trailing token '${'raw' in leftover ? leftover.raw : JSON.stringify(leftover)}'.`,
      'SYNTAX_ERROR'
    );
  }

  const autoSiUnit = formatCompoundSiUnit(resultVal.dim);
  const dimName = describeDimensionName(resultVal.dim);
  const dimSig = formatDimensionSignature(resultVal.dim);
  const compatible = getCompatibleUnitsForDim(resultVal.dim);
  const isDeltaTemp = dimsEqual(resultVal.dim, makeDim({ Theta: 1 })) && resultVal.tempKind === 'delta';

  let outputValue = resultVal.value;
  let outputUnitLabel = autoSiUnit;
  let outputSelectedUnitId = autoSiUnit;

  if (unitMode === 'custom' && requestedTarget) {
    const targetSpec = parseUnitSpec(requestedTarget);
    if (!dimsEqual(targetSpec.dim, resultVal.dim)) {
      throw new MathEngineError(
        `Cannot convert ${dimName} (${autoSiUnit || '1'}) to '${requestedTarget}' (${describeDimensionName(
          targetSpec.dim
        )}): incompatible physical dimensions.`,
        'UNIT_CONVERSION_ERROR'
      );
    }
    if (targetSpec.affineDef) {
      if (isDeltaTemp) {
        // Temperature difference converts purely by scale factor (ΔK -> Δ°C = ×1, Δ°F = ×9/5)
        outputValue = resultVal.value / targetSpec.factor;
        outputUnitLabel = `${targetSpec.displayLabel} (ΔT)`;
      } else {
        const offset = targetSpec.affineDef.offset ?? 0;
        outputValue = (resultVal.value - offset) / targetSpec.factor;
        outputUnitLabel = targetSpec.displayLabel;
      }
    } else {
      outputValue = resultVal.value / targetSpec.factor;
      outputUnitLabel = targetSpec.displayLabel;
    }
    outputSelectedUnitId = requestedTarget;
  } else if (isDeltaTemp) {
    outputUnitLabel = 'K (ΔT)';
  }

  const cleanNumStr = formatCleanNum(outputValue, precision);
  const fracPart = toFractionApprox(outputValue);
  const finalAnswer = outputUnitLabel ? `${cleanNumStr} ${outputUnitLabel}` : cleanNumStr;
  const finalDisplay = finalAnswer;
  const finalLatex = outputUnitLabel
    ? `${cleanNumStr}\\;${formatUnitLatex(outputUnitLabel)}`
    : cleanNumStr;
  const fractionAnswer = fracPart
    ? outputUnitLabel
      ? `${fracPart} ${outputUnitLabel}`
      : fracPart
    : undefined;

  const cleanInputDisplay = toMathDisplay(
    rawExpression
      .replace(/\[([^\]]+)\]/g, (_, u) => ` ${formatUnitPretty(u)} `)
      .replace(/\s+\)/g, ')')
      .replace(/\(\s+/g, '(')
      .replace(/\s+/g, ' ')
      .trim()
  );

  const steps: StepItem[] = [];
  if (parsedInputs.length > 0) {
    const uniqInputs = Array.from(
      new Map(parsedInputs.map((item) => [`${item.rawText}=>${item.siText}`, item])).values()
    );
    steps.push({
      step: 1,
      title: 'Identify Physical Quantities & Dimensions',
      rule: 'Dimensional Tagging',
      explanation: uniqInputs.map((q) => `${q.rawText} [${q.dimensionName}]`).join(', '),
      expression: cleanInputDisplay,
      latex: `\\text{${cleanInputDisplay.replace(/\\/g, '')}}`,
    });
    const convertedOnly = uniqInputs.filter((q) => q.rawText !== q.siText);
    if (convertedOnly.length > 0) {
      steps.push({
        step: steps.length + 1,
        title: 'Convert Input Units to Base SI',
        rule: 'SI Normalization',
        explanation: convertedOnly.map((q) => `${q.rawText} = ${q.siText}`).join(' ; '),
        expression: convertedOnly.map((q) => `${q.rawText} → ${q.siText}`).join(' | '),
        latex: convertedOnly
          .map((q) => `\\text{${q.rawText}} \\rightarrow \\text{${q.siText}}`)
          .join(',\\; '),
      });
    }
  }

  const autoDisplay = autoSiUnit
    ? `${formatCleanNum(resultVal.value, precision)} ${isDeltaTemp ? 'K (ΔT)' : autoSiUnit}`
    : formatCleanNum(resultVal.value, precision);
  const fullDimLabel = dimName.includes(dimSig) ? dimName : `${dimName} ${dimSig}`;

  steps.push({
    step: steps.length + 1,
    title: 'Evaluate & Resolve Output Dimension',
    rule: fullDimLabel,
    explanation: `Combine magnitudes in SI units and resolve resulting dimension ${dimSig}${
      isDeltaTemp ? ' (temperature difference ΔT)' : ''
    }.`,
    expression: autoDisplay,
    latex: autoSiUnit
      ? `${formatCleanNum(resultVal.value, precision)}\\;${formatUnitLatex(isDeltaTemp ? 'K (ΔT)' : autoSiUnit)}`
      : formatCleanNum(resultVal.value, precision),
  });

  if (unitMode === 'custom' && requestedTarget) {
    steps.push({
      step: steps.length + 1,
      title: `Convert to Custom Unit (${outputUnitLabel})`,
      rule: isDeltaTemp ? 'Temperature Interval Scaling' : 'Unit Conversion',
      explanation: `Convert ${autoDisplay} to target unit ${outputUnitLabel}.`,
      expression: finalDisplay,
      latex: finalLatex,
    });
  }

  const compactSteps =
    settings.stepDetailLevel === 'compact' ? [steps[steps.length - 1]] : steps;

  const concepts: ConceptItem[] = [
    { label: `Dimensional Analysis ${dimSig}`, category: 'units' },
    { label: dimName, category: 'units' },
  ];
  if (unitMode === 'custom' || parsedInputs.some((q) => q.rawText !== q.siText)) {
    concepts.push({ label: 'Unit Conversion', category: 'units' });
  }

  const operations: OperationOption[] = [
    { id: 'auto', label: 'Evaluate Units', description: 'Compute with dimensional analysis and unit conversion' },
  ];

  const unitInfo: UnitResultInfo = {
    dimensionLabel: fullDimLabel,
    autoUnit: autoSiUnit || '1',
    selectedUnit: outputSelectedUnitId || autoSiUnit || '1',
    unitMode,
    compatibleUnits: compatible,
    baseSiValue: resultVal.value,
    baseSiUnit: autoSiUnit || '1',
    tempKind: resultVal.tempKind,
  };

  const warnings: string[] = [];
  if (isDeltaTemp) {
    warnings.push('Result represents a temperature difference (ΔT), not an absolute thermometer reading.');
  }

  const elapsedMs = Number((performance.now() - startTime).toFixed(2));
  return {
    success: true,
    original_expression: rawExpression.trim(),
    normalized_expression: rawExpression.trim(),
    parsed_expression: cleanInputDisplay,
    display_expression: cleanInputDisplay,
    latex_expression: toLatexSafe(cleanInputDisplay),
    problem_type: 'physical_units',
    problem_type_label: 'Physical Quantity & Units',
    selected_operation: 'auto',
    available_operations: operations,
    final_answer: finalAnswer,
    final_display: finalDisplay,
    final_latex: finalLatex,
    fraction_answer: fractionAnswer,
    steps: compactSteps,
    concepts,
    warnings,
    unit_info: unitInfo,
    graph: null,
    meta: {
      engine: 'MAC TENSOR Dimensional Analysis Engine',
      elapsed_ms: elapsedMs,
      timestamp: new Date().toISOString(),
    },
  };
}
