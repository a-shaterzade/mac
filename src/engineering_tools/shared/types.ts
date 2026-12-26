export type DisciplineId =
  | 'mechanics'
  | 'electrical'
  | 'thermodynamics'
  | 'machine_design'
  | 'chemical';

export type EngineeringToolId =
  // Mechanics (10)
  | 'force'
  | 'moment'
  | 'statics'
  | 'centroid'
  | 'moment_of_inertia'
  | 'kinematics'
  | 'work_energy'
  | 'momentum_impulse'
  | 'friction'
  | 'rotational_dynamics'
  // Electrical & Electronics (15)
  | 'ohms_law'
  | 'series_parallel'
  | 'ac_dc'
  | 'impedance'
  | 'electrical_power'
  | 'kirchhoff_laws'
  | 'nodal_analysis'
  | 'mesh_analysis'
  | 'transient_circuits'
  | 'transformer'
  | 'filters'
  | 'three_phase_advanced'
  | 'motor_calculator'
  | 'cable_sizing'
  | 'electrical_protection'
  // Thermodynamics (8)
  | 'gas_laws'
  | 'thermo_properties'
  | 'heat_transfer'
  | 'thermo_cycles'
  | 'fluid_mechanics'
  | 'pumps_turbines'
  | 'heat_exchanger'
  | 'refrigeration_hvac'
  // Machine Design (7)
  | 'shaft_design'
  | 'gear_calculator'
  | 'bearing_calculator'
  | 'spring_design'
  | 'belt_chain_drive'
  | 'clutch_brake'
  | 'power_transmission'
  // Chemical Engineering (10)
  | 'stoichiometry'
  | 'mass_balance'
  | 'energy_balance'
  | 'concentration'
  | 'dilution'
  | 'reaction_kinetics'
  | 'chemical_equilibrium'
  | 'reactor_calculator'
  | 'distillation'
  | 'gas_mixture';

export interface EngineeringStep {
  step: number;
  title: string;
  rule: string;
  explanation: string;
  expression: string;
  latex: string;
}

export interface SymbolicQuantity {
  /** Exact symbolic expression string (e.g. "2*pi", "100*sqrt(2)") */
  symbolic: string;
  /** Polished display string (e.g. "2π", "100√2") */
  display: string;
  /** Optional LaTeX representation */
  latex?: string;
  /** Evaluated finite numeric value in the specified unit */
  numeric: number;
  /** Unit identifier (e.g. "rad/s", "N*m", "mm^2", "°C") */
  unit: string;
  /** Human-friendly unit label (e.g. "rad/s", "N·m", "mm²", "°C") */
  unitLabel: string;
  /** Whether the symbolic form represents an exact mathematical value */
  exact: boolean;
}

export interface EngineeringMetric {
  id: string;
  label: string;
  value: number;
  unitId: string;
  unitLabel: string;
  formatted: string;
  isPrimary?: boolean;
  /** Compatible dimension group key so the UI knows which output units can convert it */
  dimensionKey?: string;
  /** Preserved exact symbolic expression without unit (e.g. "100*pi") */
  symbolicValue?: string;
  /** Formatted exact symbolic result with unit (e.g. "100π rad/s") */
  symbolicFormatted?: string;
  /** Optional LaTeX symbolic expression */
  symbolicLatex?: string;
  /** Decimal approximation formatted with unit (e.g. "314.159265 rad/s") */
  numericFormatted?: string;
  /** True when symbolicValue is mathematically exact */
  isExact?: boolean;
  /** Exactness classification matching calculator semantics */
  exactnessKind?: 'exact' | 'approximate' | 'decimal';
}

export interface EngineeringChartTrace {
  id: string;
  name: string;
  x: number[];
  y: number[];
  color: string;
  dash?: 'solid' | 'dash' | 'dot';
  fill?: 'none' | 'tozeroy';
  unitLabel?: string;
  yaxis?: 'y' | 'y2';
}

export interface EngineeringChartKeyPoint {
  x: number;
  y: number;
  label: string;
  traceId?: string;
  color?: string;
}

export interface EngineeringChartData {
  title: string;
  xLabel: string;
  xUnit: string;
  yLabel: string;
  yUnit: string;
  y2Label?: string;
  y2Unit?: string;
  traces: EngineeringChartTrace[];
  keyPoints?: EngineeringChartKeyPoint[];
  scaleOptions?: {
    allowLogX?: boolean;
    xScales?: Array<{ label: string; factor: number; unit: string }>;
    yScales?: Array<{ label: string; factor: number; unit: string }>;
  };
}

export type SchematicKind =
  | 'section'
  | 'centroid'
  | 'circuit'
  | 'vector3d'
  | 'heat_wall'
  | 'shaft_torsion';

export interface EngineeringSchematic {
  kind: SchematicKind;
  caption?: string;
  data: Record<string, unknown>;
}

export interface EngineeringCalculationResult {
  toolId: EngineeringToolId;
  discipline: DisciplineId;
  modeId: string;
  modeLabel: string;
  formulaTitle: string;
  formulaLatex: string;
  formulaPlain: string;
  primaryMetric: EngineeringMetric;
  secondaryMetrics: EngineeringMetric[];
  steps: EngineeringStep[];
  warnings: string[];
  assumptions?: string[];
  limitations?: string[];
  references?: string[];
  chart?: EngineeringChartData | null;
  schematic?: EngineeringSchematic | null;
  /** Preserved symbolic+numeric representation of user inputs keyed by field id */
  inputQuantities?: Record<string, SymbolicQuantity>;
  timestamp: string;
}

export interface SharedEngineeringVariable {
  id: string;
  name: string;
  toolId: EngineeringToolId;
  toolTitle: string;
  value: number;
  unitId: string;
  unitLabel: string;
  dimensionKey: string;
  formatted: string;
  symbolicValue?: string;
  symbolicFormatted?: string;
  isExact?: boolean;
  createdAt: string;
}

export interface ToolModeOption {
  id: string;
  label: string;
  description: string;
  formulaLatex: string;
  formulaPlain: string;
}

export interface ToolCatalogEntry {
  id: EngineeringToolId;
  discipline: DisciplineId;
  subcategory: string;
  title: string;
  shortDesc: string;
  formulaPreview: string;
  hasChart?: boolean;
  modes: ToolModeOption[];
}

export interface SubcategoryMeta {
  id: string;
  discipline: DisciplineId;
  title: string;
  shortDesc: string;
  accentHex: string;
}

export interface DisciplineMeta {
  id: DisciplineId;
  title: string;
  subtitle: string;
  accentHex: string;
  description: string;
}
