export type AngleMode = 'radians' | 'degrees';
export type AnswerMode = 'auto' | 'exact' | 'decimal' | 'both';
export type StepDetailLevel = 'detailed' | 'compact';
export type CopyFormat = 'symbolic' | 'latex' | 'raw';

export interface AppSettings {
  appName: string;
  angleMode: AngleMode;
  decimalPrecision: number;
  answerMode: AnswerMode;
  stepDetailLevel: StepDetailLevel;
  showVerification: boolean;
  showDomainWarnings: boolean;
  implicitMultiplication: boolean;
  graphGrid: boolean;
  graphShowExtrema: boolean;
  showExamples: boolean;
  calculationTimeoutSec: number;
  maxExpressionLength: number;
  showConcepts?: boolean;
  showSolution?: boolean;
  autoSaveHistory?: boolean;
  compactDensity?: boolean;
  copyFormat?: CopyFormat;
}

export const DEFAULT_SETTINGS: AppSettings = {
  appName: 'Mac Tensor',
  angleMode: 'radians',
  decimalPrecision: 6,
  answerMode: 'auto',
  stepDetailLevel: 'detailed',
  showVerification: true,
  showDomainWarnings: true,
  implicitMultiplication: true,
  graphGrid: true,
  graphShowExtrema: true,
  showExamples: false,
  calculationTimeoutSec: 8,
  maxExpressionLength: 2000,
  showConcepts: true,
  showSolution: true,
  autoSaveHistory: true,
  compactDensity: false,
  copyFormat: 'symbolic',
};

export interface StepItem {
  step: number;
  title: string;
  rule: string;
  explanation: string;
  expression: string;
  latex: string;
}

export interface TraceStep {
  step: number;
  title: string;
  rule?: string;
  operation?: string;
  explanation: string;
  rationale?: string;
  expression: string;
  latex: string;
  result?: string;
  intermediate?: string;
  unit?: string;
  isApproximate?: boolean;
}

export interface CalculationTrace {
  originalExpression: string;
  normalizedExpression: string;
  problemUnderstanding: string;
  givenInformation: string[];
  requiredResult: string;
  selectedMethod: string;
  inputVariables: string[];
  assumptions: string[];
  steps: TraceStep[];
  appliedRules: string[];
  intermediateExpressions: string[];
  intermediateValues: string[];
  units?: string;
  exactResult?: string;
  approximateResult?: string;
  isApproximate?: boolean;
  verification?: string;
  graphicalInterpretation?: string;
  hasGraphRef?: boolean;
  warnings: string[];
  limitations: string[];
}

export type ConceptCategory =
  | 'algebra'
  | 'calculus'
  | 'linear'
  | 'trigonometry'
  | 'geometry'
  | 'statistics'
  | 'complex'
  | 'sequences'
  | 'units';

export interface UnitResultInfo {
  dimensionLabel: string;
  autoUnit: string;
  selectedUnit: string;
  unitMode: 'auto' | 'custom';
  compatibleUnits: Array<{ unitId: string; label: string }>;
  baseSiValue: number;
  baseSiUnit: string;
  tempKind?: 'absolute' | 'delta';
}

export interface ConceptItem {
  label: string;
  category: ConceptCategory;
}

export interface OperationOption {
  id: string;
  label: string;
  description: string;
}

export type GraphKind =
  | 'function2d'
  | 'multi2d'
  | 'inequality2d'
  | 'parametric'
  | 'polar'
  | 'surface3d'
  | 'vector2d'
  | 'vector3d'
  | 'matrix'
  | 'sequence'
  | 'statistics'
  | 'conic';

export interface GraphKeyPoint {
  x: number;
  y: number;
  label: string;
  kind: 'root' | 'intercept' | 'vertex' | 'extrema' | 'intersection' | 'focus' | 'center';
}

export interface GraphPayload {
  kind: GraphKind;
  title: string;
  xRange: [number, number];
  yRange?: [number, number];
  traces: Array<Record<string, unknown>>;
  keyPoints?: GraphKeyPoint[];
  matrixRows?: string[][];
  caption?: string;
  layout?: Record<string, unknown>;
}

export interface MathResult {
  success: boolean;
  original_expression: string;
  normalized_expression: string;
  parsed_expression: string;
  display_expression: string;
  latex_expression: string;
  problem_type: string;
  problem_type_label: string;
  selected_operation: string;
  available_operations: OperationOption[];
  final_answer: string;
  final_display: string;
  final_latex: string;
  approximate_answer?: string;
  decimal_answer?: string;
  fraction_answer?: string;
  is_exact?: boolean;
  result_kind?: 'exact' | 'approximate' | 'decimal';
  degree_equivalent?: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  verification?: string;
  unit_info?: UnitResultInfo | null;
  graph?: GraphPayload | null;
  trace?: CalculationTrace;
  history_record?: HistoryRecord | null;
  meta: {
    engine: string;
    elapsed_ms: number;
    timestamp: string;
  };
}

export interface HistoryRecord {
  id: string;
  workspace: string;
  subject: string;
  original_expression: string;
  parsed_expression: string;
  display_expression: string;
  latex_expression: string;
  structured_json?: string | null;
  problem_type: string;
  operation: string;
  final_answer: string;
  final_display: string;
  final_latex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  graph?: GraphPayload | null;
  favorite: boolean;
  folder_name: string;
  created_at: string;
}
