import { create, all } from 'mathjs';
import nerdamer from 'nerdamer';
import {
  MathEngineError,
  checkBalancedDelimiters,
  normalizeMathInput,
  toLatexSafe,
  toMathDisplay,
} from './normalizer';
import {
  analyzeFunction,
  compileSafeFn,
  findIntersections,
  fmtNum,
  formatIntervalsList,
  simpsonIntegrate,
} from './functionAnalysis';
import { buildFunction2DGraph } from './graphing';
import { parseLimitCall, solveLimitDetailed } from './limitSolver';
import { solveTransform } from './transformsEngine';
import { goldenSectionOptimize, rootNewton } from './advancedCalculus';
import { polishSymbolicDisplay, recognizeExactSymbolic } from './symbolicFormat';
import { buildCalculationTraceFromResult } from './calculationTrace';
import {
  AppSettings,
  ConceptItem,
  DEFAULT_SETTINGS,
  GraphPayload,
  MathResult,
  OperationOption,
  StepItem,
} from './types';

const math = create(all, {});

export type FunctionOpCategory = 'basic' | 'calculus' | 'analysis' | 'series' | 'advanced';

export interface ParsedFunctionDefinition {
  funcName: string;
  params: string[];
  rawBody: string;
  normalizedBody: string;
  displayBody: string;
  latexBody: string;
  canonicalRaw: string;
  displaySignature: string;
  latexSignature: string;
  isSingleVar: boolean;
  primaryVar: string;
}

export interface ParsedFunctionCall {
  funcName: string;
  args: string[];
  raw: string;
}

export interface FunctionContextInput {
  definitions: ParsedFunctionDefinition[];
  targetExpr: string | null;
  statements: string[];
}

export interface FunctionOpParam {
  key: string;
  label: string;
  placeholder: string;
  defaultValue?: string;
  type?: 'text' | 'number' | 'select';
  options?: Array<{ value: string; label: string }>;
}

export interface FunctionOpDefinition {
  id: string;
  category: FunctionOpCategory;
  symbol: string;
  label: string;
  description: string;
  params?: FunctionOpParam[];
  requiresSingleVar?: boolean;
  requiresMultiVar?: boolean;
}

export type FunctionOpParams = Record<string, string>;

export const FUNCTION_OP_CATEGORY_META: Array<{
  id: FunctionOpCategory;
  title: string;
  defaultOpen: boolean;
}> = [
  { id: 'basic', title: 'Basic Operations', defaultOpen: true },
  { id: 'calculus', title: 'Calculus', defaultOpen: true },
  { id: 'analysis', title: 'Function Analysis', defaultOpen: false },
  { id: 'series', title: 'Power Series', defaultOpen: false },
  { id: 'advanced', title: 'Advanced Operations', defaultOpen: false },
];

export const FUNCTION_OPERATIONS_CATALOG: FunctionOpDefinition[] = [
  // A. Basic Operations
  {
    id: 'fn_eval_def',
    category: 'basic',
    symbol: 'f(x)',
    label: 'Display Function',
    description: 'Show canonical form, variables, and graph of the defined function',
  },
  {
    id: 'fn_eval_point',
    category: 'basic',
    symbol: 'f(a)',
    label: 'Evaluate at a Point',
    description: 'Substitute a value (or comma-separated values for multivariable) into the function',
    params: [
      { key: 'point', label: 'Point', placeholder: 'e.g. 2 or 1, 3', defaultValue: '2', type: 'text' },
    ],
  },
  {
    id: 'fn_compose',
    category: 'basic',
    symbol: 'f∘g',
    label: 'Composition',
    description: 'Compose the active function with another expression g(x)',
    requiresSingleVar: true,
    params: [
      { key: 'gExpr', label: 'g(x)', placeholder: 'e.g. x+1', defaultValue: 'x+1', type: 'text' },
    ],
  },
  {
    id: 'fn_inverse',
    category: 'basic',
    symbol: 'f⁻¹',
    label: 'Inverse Function',
    description: 'Solve y = f(x) for x and check invertibility/elementary form limits',
    requiresSingleVar: true,
  },
  {
    id: 'fn_solve_zero',
    category: 'basic',
    symbol: 'f=0',
    label: 'Solve f(x) = 0',
    description: 'Find exact and numerical solutions where the function equals zero',
    requiresSingleVar: true,
  },
  {
    id: 'fn_solve_eq_g',
    category: 'basic',
    symbol: 'f=g',
    label: 'Solve f(x) = g(x)',
    description: 'Solve where the active function equals g(x)',
    requiresSingleVar: true,
    params: [
      { key: 'gExpr', label: 'g(x)', placeholder: 'e.g. 1', defaultValue: '1', type: 'text' },
    ],
  },
  {
    id: 'fn_intersect_g',
    category: 'basic',
    symbol: '∩',
    label: 'Intersections',
    description: 'Find intersection points (x, y) between f(x) and g(x)',
    requiresSingleVar: true,
    params: [
      { key: 'gExpr', label: 'g(x)', placeholder: 'e.g. x', defaultValue: 'x', type: 'text' },
    ],
  },

  // B. Calculus
  {
    id: 'fn_deriv1',
    category: 'calculus',
    symbol: "f'",
    label: 'First Derivative',
    description: 'Differentiate f with respect to its primary variable',
    requiresSingleVar: true,
  },
  {
    id: 'fn_deriv2',
    category: 'calculus',
    symbol: "f''",
    label: 'Second Derivative',
    description: 'Compute the second derivative d²f/dx²',
    requiresSingleVar: true,
  },
  {
    id: 'fn_deriv_n',
    category: 'calculus',
    symbol: 'f⁽ⁿ⁾',
    label: 'Nth Derivative',
    description: 'Compute the n-th order derivative dⁿf/dxⁿ',
    requiresSingleVar: true,
    params: [
      { key: 'order', label: 'n', placeholder: 'e.g. 3', defaultValue: '3', type: 'number' },
    ],
  },
  {
    id: 'fn_partial',
    category: 'calculus',
    symbol: '∂f/∂v',
    label: 'Partial Derivative',
    description: 'Compute the first partial derivative with respect to a chosen variable',
    params: [
      { key: 'variable', label: 'Var', placeholder: 'e.g. x or y', defaultValue: 'x', type: 'text' },
    ],
  },
  {
    id: 'fn_partial_higher',
    category: 'calculus',
    symbol: '∂ⁿf',
    label: 'Higher Partial',
    description: 'Compute ∂ⁿf/∂vⁿ with respect to a chosen variable and order',
    params: [
      { key: 'variable', label: 'Var', placeholder: 'e.g. x or y', defaultValue: 'x', type: 'text' },
      { key: 'order', label: 'n', placeholder: 'e.g. 2', defaultValue: '2', type: 'number' },
    ],
  },
  {
    id: 'fn_int_indef',
    category: 'calculus',
    symbol: '∫',
    label: 'Indefinite Integral',
    description: 'Find the antiderivative ∫ f(x) dx (handles special functions like Ei(x))',
    requiresSingleVar: true,
  },
  {
    id: 'fn_int_def',
    category: 'calculus',
    symbol: '∫ₐᵇ',
    label: 'Definite Integral',
    description: 'Compute the definite integral from a to b',
    requiresSingleVar: true,
    params: [
      { key: 'a', label: 'a', placeholder: 'lower', defaultValue: '1', type: 'text' },
      { key: 'b', label: 'b', placeholder: 'upper', defaultValue: '2', type: 'text' },
    ],
  },
  {
    id: 'fn_int_improper',
    category: 'calculus',
    symbol: '∫∞',
    label: 'Improper Integral',
    description: 'Evaluate ∫ f(x) dx over an infinite bound using limits of the antiderivative',
    requiresSingleVar: true,
    params: [
      { key: 'a', label: 'a', placeholder: 'e.g. 1 or -oo', defaultValue: '1', type: 'text' },
      { key: 'b', label: 'b', placeholder: 'e.g. oo', defaultValue: 'oo', type: 'text' },
    ],
  },
  {
    id: 'fn_limit',
    category: 'calculus',
    symbol: 'lim',
    label: 'Limit at a Point',
    description: 'Compute the two-sided limit lim_{x→a} f(x)',
    requiresSingleVar: true,
    params: [
      { key: 'point', label: 'a', placeholder: 'e.g. 0', defaultValue: '0', type: 'text' },
    ],
  },
  {
    id: 'fn_limit_left',
    category: 'calculus',
    symbol: 'lim⁻',
    label: 'Left-Hand Limit',
    description: 'Compute lim_{x→a⁻} f(x)',
    requiresSingleVar: true,
    params: [
      { key: 'point', label: 'a', placeholder: 'e.g. 0', defaultValue: '0', type: 'text' },
    ],
  },
  {
    id: 'fn_limit_right',
    category: 'calculus',
    symbol: 'lim⁺',
    label: 'Right-Hand Limit',
    description: 'Compute lim_{x→a⁺} f(x)',
    requiresSingleVar: true,
    params: [
      { key: 'point', label: 'a', placeholder: 'e.g. 0', defaultValue: '0', type: 'text' },
    ],
  },
  {
    id: 'fn_limit_inf',
    category: 'calculus',
    symbol: 'lim∞',
    label: 'Limit at Infinity',
    description: 'Evaluate end behavior as x → +∞ or x → −∞',
    requiresSingleVar: true,
    params: [
      {
        key: 'direction',
        label: 'To',
        placeholder: '+oo',
        defaultValue: 'oo',
        type: 'select',
        options: [
          { value: 'oo', label: '+∞' },
          { value: '-oo', label: '−∞' },
        ],
      },
    ],
  },

  // C. Function Analysis
  { id: 'fn_domain', category: 'analysis', symbol: 'Dom', label: 'Domain', description: 'Find real domain restrictions and intervals', requiresSingleVar: true },
  { id: 'fn_range', category: 'analysis', symbol: 'Ran', label: 'Range', description: 'Estimate and analyze output range', requiresSingleVar: true },
  { id: 'fn_roots', category: 'analysis', symbol: 'x₀', label: 'Zeros / Roots', description: 'Find real zeros and x-intercepts', requiresSingleVar: true },
  { id: 'fn_critical', category: 'analysis', symbol: 'f′=0', label: 'Critical Points', description: 'Find stationary and non-differentiable points', requiresSingleVar: true },
  { id: 'fn_local_extrema', category: 'analysis', symbol: 'max', label: 'Local Max / Min', description: 'Identify local extrema', requiresSingleVar: true },
  { id: 'fn_global_extrema', category: 'analysis', symbol: 'sup', label: 'Global Max / Min', description: 'Find global extrema over the analysis interval', requiresSingleVar: true },
  { id: 'fn_inflection', category: 'analysis', symbol: 'f″=0', label: 'Inflection Points', description: 'Find points where concavity changes', requiresSingleVar: true },
  { id: 'fn_increasing', category: 'analysis', symbol: '↗', label: 'Increasing Intervals', description: 'Intervals where f′(x) > 0', requiresSingleVar: true },
  { id: 'fn_decreasing', category: 'analysis', symbol: '↘', label: 'Decreasing Intervals', description: 'Intervals where f′(x) < 0', requiresSingleVar: true },
  { id: 'fn_concavity', category: 'analysis', symbol: '∪∩', label: 'Concavity & Convexity', description: 'Concave up and concave down intervals', requiresSingleVar: true },
  { id: 'fn_continuity', category: 'analysis', symbol: 'C⁰', label: 'Continuity & Discontinuities', description: 'Check continuity and classify holes, jumps, poles', requiresSingleVar: true },
  { id: 'fn_asymptotes', category: 'analysis', symbol: '⤢', label: 'Asymptotes (V/H/O)', description: 'Vertical, horizontal, and oblique asymptotes', requiresSingleVar: true },
  { id: 'fn_periodicity', category: 'analysis', symbol: 'T', label: 'Periodicity', description: 'Detect fundamental period if periodic', requiresSingleVar: true },
  { id: 'fn_parity', category: 'analysis', symbol: '±x', label: 'Even / Odd Symmetry', description: 'Test f(−x) = f(x) and f(−x) = −f(x)', requiresSingleVar: true },
  { id: 'fn_boundedness', category: 'analysis', symbol: '|f|', label: 'Boundedness', description: 'Check upper/lower bounds from range analysis', requiresSingleVar: true },
  { id: 'fn_monotonicity', category: 'analysis', symbol: '⇅', label: 'Monotonicity Summary', description: 'Summarize strictly increasing/decreasing behavior', requiresSingleVar: true },

  // D. Power Series
  {
    id: 'fn_maclaurin',
    category: 'series',
    symbol: '∑₀',
    label: 'Maclaurin Series',
    description: 'Expand f(x) in powers of x around x₀ = 0',
    requiresSingleVar: true,
    params: [{ key: 'order', label: 'Terms', placeholder: 'e.g. 5', defaultValue: '5', type: 'number' }],
  },
  {
    id: 'fn_taylor',
    category: 'series',
    symbol: '∑ₐ',
    label: 'Taylor Series',
    description: 'Expand f(x) around center a up to degree n',
    requiresSingleVar: true,
    params: [
      { key: 'center', label: 'a', placeholder: 'e.g. 0', defaultValue: '0', type: 'text' },
      { key: 'order', label: 'n', placeholder: 'e.g. 5', defaultValue: '5', type: 'number' },
    ],
  },
  {
    id: 'fn_taylor_poly',
    category: 'series',
    symbol: 'Pₙ',
    label: 'Taylor Polynomial',
    description: 'Truncated degree-n Taylor polynomial around a',
    requiresSingleVar: true,
    params: [
      { key: 'center', label: 'a', placeholder: 'e.g. 0', defaultValue: '0', type: 'text' },
      { key: 'order', label: 'n', placeholder: 'e.g. 4', defaultValue: '4', type: 'number' },
    ],
  },
  {
    id: 'fn_maclaurin_poly',
    category: 'series',
    symbol: 'Mₙ',
    label: 'Maclaurin Polynomial',
    description: 'Truncated degree-n Maclaurin polynomial around 0',
    requiresSingleVar: true,
    params: [{ key: 'order', label: 'n', placeholder: 'e.g. 4', defaultValue: '4', type: 'number' }],
  },
  {
    id: 'fn_roc',
    category: 'series',
    symbol: 'R',
    label: 'Radius of Convergence',
    description: 'Compute radius R of the power series centered at a',
    requiresSingleVar: true,
    params: [{ key: 'center', label: 'a', placeholder: 'e.g. 0', defaultValue: '0', type: 'text' }],
  },
  {
    id: 'fn_ioc',
    category: 'series',
    symbol: 'I',
    label: 'Interval of Convergence',
    description: 'Determine R and separately test both boundary endpoints a − R and a + R',
    requiresSingleVar: true,
    params: [{ key: 'center', label: 'a', placeholder: 'e.g. 0', defaultValue: '0', type: 'text' }],
  },
  {
    id: 'fn_series_remainder',
    category: 'series',
    symbol: 'Rₙ',
    label: 'Remainder / Error Estimate',
    description: 'Estimate Lagrange remainder |Rₙ(x)| = |f(x) − Pₙ(x)| at a point',
    requiresSingleVar: true,
    params: [
      { key: 'center', label: 'a', placeholder: 'e.g. 0', defaultValue: '0', type: 'text' },
      { key: 'order', label: 'n', placeholder: 'e.g. 4', defaultValue: '4', type: 'number' },
      { key: 'point', label: 'x', placeholder: 'e.g. 0.5', defaultValue: '0.5', type: 'text' },
    ],
  },

  // E. Advanced Operations (strictly implemented real engines only)
  { id: 'fn_laplace', category: 'advanced', symbol: 'ℒ', label: 'Laplace Transform', description: 'Compute ℒ{f(t)}(s) using the transform engine', requiresSingleVar: true },
  { id: 'fn_inv_laplace', category: 'advanced', symbol: 'ℒ⁻¹', label: 'Inverse Laplace', description: 'Compute ℒ⁻¹{f(s)}(t) using the transform engine', requiresSingleVar: true },
  { id: 'fn_fourier', category: 'advanced', symbol: 'ℱ', label: 'Fourier Transform', description: 'Compute angular-frequency Fourier transform ℱ{f(t)}(ω)', requiresSingleVar: true },
  {
    id: 'fn_num_diff',
    category: 'advanced',
    symbol: 'Δ/h',
    label: 'Numerical Differentiation',
    description: 'Central finite-difference derivative estimate at a point',
    requiresSingleVar: true,
    params: [{ key: 'point', label: 'x₀', placeholder: 'e.g. 2', defaultValue: '2', type: 'text' }],
  },
  {
    id: 'fn_num_int',
    category: 'advanced',
    symbol: 'Sₙ',
    label: 'Numerical Integration',
    description: "Composite Simpson's rule over [a, b]",
    requiresSingleVar: true,
    params: [
      { key: 'a', label: 'a', placeholder: 'lower', defaultValue: '1', type: 'text' },
      { key: 'b', label: 'b', placeholder: 'upper', defaultValue: '2', type: 'text' },
    ],
  },
  {
    id: 'fn_num_root',
    category: 'advanced',
    symbol: 'NR',
    label: 'Numerical Root (Newton)',
    description: 'Find a root near initial guess x₀ via Newton-Raphson',
    requiresSingleVar: true,
    params: [{ key: 'x0', label: 'x₀', placeholder: 'e.g. 1', defaultValue: '1', type: 'text' }],
  },
  {
    id: 'fn_optimize',
    category: 'advanced',
    symbol: 'opt',
    label: 'Optimization (Min / Max)',
    description: 'Golden-section optimization on [a, b]',
    requiresSingleVar: true,
    params: [
      { key: 'a', label: 'a', placeholder: 'lower', defaultValue: '0.1', type: 'text' },
      { key: 'b', label: 'b', placeholder: 'upper', defaultValue: '5', type: 'text' },
      {
        key: 'mode',
        label: 'Goal',
        placeholder: 'min',
        defaultValue: 'min',
        type: 'select',
        options: [
          { value: 'min', label: 'Minimize' },
          { value: 'max', label: 'Maximize' },
        ],
      },
    ],
  },
];

const RESERVED_FUNCTION_NAMES = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'asin', 'acos', 'atan', 'acot', 'asec', 'acsc',
  'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc',
  'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
  'asinh', 'acosh', 'atanh', 'acoth', 'asech', 'acsch',
  'ln', 'log', 'log2', 'log10', 'exp', 'sqrt', 'cbrt',
  'abs', 'sign', 'sgn', 'floor', 'ceil', 'ceiling', 'round',
  'min', 'max', 'mod', 'gcd', 'lcm', 'det', 'inv', 'rank', 'trace', 'rref',
  'diff', 'int', 'integrate', 'integral', 'limit', 'lim', 'sum', 'product',
  'taylor', 'maclaurin', 'laplace', 'inverselaplace', 'fourier', 'inversefourier',
  'parametric', 'polar', 'piecewise', 'matrix', 'vector',
  'mean', 'median', 'mode', 'variance', 'std', 'quartiles', 'iqr', 'linreg',
  'binomial', 'comb', 'perm', 'ncr', 'npr', 'binompdf', 'normalpdf',
  'solve', 'factor', 'expand', 'simplify', 'partfrac',
  'dblint', 'tplint', 'lineint', 'surfint', 'nthderiv', 'partial', 'derivative',
  'grad', 'gradient', 'divergence', 'curl', 'laplacian',
  'totient', 'mobius', 'primecount', 'linsolve', 'rk4', 'bvp',
  'bisection', 'newton', 'secant', 'golden', 'minimize', 'maximize',
  'erf', 'gamma', 'beta', 'ei', 'li', 'si', 'ci',
  'real', 'imag', 'conj', 'arg', 'e', 'i', 'pi', 'oo', 'inf', 'infinity',
]);

const RESERVED_PARAM_NAMES = new Set(['e', 'i', 'pi', 'oo', 'inf', 'infinity']);

function splitTopLevelBy(s: string, seps: string[]): string[] {
  const parts: string[] = [];
  let dp = 0, db = 0, dc = 0;
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') dp++;
    else if (ch === ')') dp = Math.max(0, dp - 1);
    else if (ch === '[') db++;
    else if (ch === ']') db = Math.max(0, db - 1);
    else if (ch === '{') dc++;
    else if (ch === '}') dc = Math.max(0, dc - 1);
    else if (dp === 0 && db === 0 && dc === 0 && seps.includes(ch)) {
      const piece = s.slice(start, i).trim();
      if (piece) parts.push(piece);
      start = i + 1;
    }
  }
  const tail = s.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function findMatchingParen(s: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function cleanFunctionBodyRaw(raw: string): string {
  return raw
    .trim()
    .replace(/−/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/∞/g, 'oo')
    .replace(/\(\s*([A-Za-z0-9_.]+)\s*\)\s*\^\s*\(\s*([A-Za-z0-9_.+-]+)\s*\)/g, '$1^($2)')
    .replace(/\(\s*([A-Za-z0-9_.]+)\s*\)\s*\^\s*([A-Za-z0-9_.]+)/g, '$1^$2');
}

export function parseFunctionDefinition(rawInput: string): ParsedFunctionDefinition | null {
  const raw = rawInput.trim();
  if (!raw || raw.includes(';') || raw.includes('\n')) return null;
  if (checkBalancedDelimiters(raw)) return null;

  // Reject pipe evaluations or comma-separated variable assignments like f(x)=x^2, x=5
  if (raw.includes('|')) return null;
  if (splitTopLevelBy(raw, [',']).length > 1) return null;

  // Find top-level '=' (reject '==', '!=', '<=', '>=')
  let eqIdx = -1;
  let dp = 0, db = 0, dc = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') dp++;
    else if (ch === ')') dp = Math.max(0, dp - 1);
    else if (ch === '[') db++;
    else if (ch === ']') db = Math.max(0, db - 1);
    else if (ch === '{') dc++;
    else if (ch === '}') dc = Math.max(0, dc - 1);
    else if (dp === 0 && db === 0 && dc === 0) {
      if (ch === '=') {
        const prev = raw[i - 1] || '';
        const next = raw[i + 1] || '';
        if (prev === '!' || prev === '<' || prev === '>' || prev === '=' || next === '=') {
          return null;
        }
        if (eqIdx !== -1) return null; // multiple '='
        eqIdx = i;
      }
    }
  }
  if (eqIdx <= 0) return null;

  const lhs = raw.slice(0, eqIdx).trim();
  const rhs = raw.slice(eqIdx + 1).trim();
  if (!rhs) return null;

  // Strict balanced-delimiter header parse: name(param1, param2, ...)
  const nameMatch = lhs.match(/^([A-Za-z][A-Za-z0-9_]*)\s*\(/);
  if (!nameMatch) return null;
  const funcName = nameMatch[1];
  if (RESERVED_FUNCTION_NAMES.has(funcName.toLowerCase())) return null;

  const openIdx = lhs.indexOf('(');
  const closeIdx = findMatchingParen(lhs, openIdx);
  if (closeIdx !== lhs.length - 1) return null;

  const paramsRaw = lhs.slice(openIdx + 1, closeIdx).trim();
  if (!paramsRaw) return null;
  const params = paramsRaw.split(',').map((p) => p.trim());
  const seen = new Set<string>();
  for (const p of params) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(p)) return null;
    if (RESERVED_PARAM_NAMES.has(p.toLowerCase())) return null;
    if (seen.has(p)) return null;
    seen.add(p);
  }

  let normalizedBody: string;
  try {
    normalizedBody = normalizeMathInput(cleanFunctionBodyRaw(rhs), { maxLen: 2000, implicitMult: true });
  } catch {
    normalizedBody = cleanFunctionBodyRaw(rhs);
  }
  if (!normalizedBody || checkBalancedDelimiters(normalizedBody)) return null;

  const sig = `${funcName}(${params.join(', ')})`;
  const displayBody = polishSymbolicDisplay(toMathDisplay(normalizedBody));
  const latexBody = toLatexSafe(normalizedBody);

  return {
    funcName,
    params,
    rawBody: rhs,
    normalizedBody,
    displayBody,
    latexBody,
    canonicalRaw: `${sig} = ${normalizedBody}`,
    displaySignature: sig,
    latexSignature: sig,
    isSingleVar: params.length === 1,
    primaryVar: params[0],
  };
}

export function isFunctionDefinitionInput(raw: string): boolean {
  return parseFunctionDefinition(raw) !== null;
}

export function parseFunctionCall(rawInput: string): ParsedFunctionCall | null {
  const raw = rawInput.trim();
  if (!raw || raw.includes('=') || raw.includes(';') || raw.includes('\n')) return null;
  if (checkBalancedDelimiters(raw)) return null;

  const nameMatch = raw.match(/^([A-Za-z][A-Za-z0-9_]*)\s*\(/);
  if (!nameMatch) return null;
  const funcName = nameMatch[1];
  if (RESERVED_FUNCTION_NAMES.has(funcName.toLowerCase())) return null;

  const openIdx = raw.indexOf('(');
  const closeIdx = findMatchingParen(raw, openIdx);
  if (closeIdx !== raw.length - 1) return null;

  const inner = raw.slice(openIdx + 1, closeIdx).trim();
  if (!inner) return null;
  const args = splitTopLevelBy(inner, [',']);
  if (!args.length) return null;

  return { funcName, args, raw };
}

export function isFunctionCallInput(
  raw: string,
  definedFunctions?: Record<string, ParsedFunctionDefinition>
): boolean {
  const parsed = parseFunctionCall(raw);
  if (!parsed) return false;
  if (!definedFunctions) return false;
  return Boolean(definedFunctions[parsed.funcName]);
}

export function parseFunctionContextInput(rawInput: string): FunctionContextInput | null {
  const raw = rawInput.trim();
  if (!raw) return null;
  const parts = splitTopLevelBy(raw, [';', '\n']);
  if (parts.length < 2) return null;

  const definitions: ParsedFunctionDefinition[] = [];
  const rest: string[] = [];

  for (const part of parts) {
    const def = parseFunctionDefinition(part);
    if (def) {
      definitions.push(def);
    } else {
      rest.push(part);
    }
  }

  if (definitions.length === 0) return null;
  if (rest.length > 1) return null;

  return {
    definitions,
    targetExpr: rest.length === 1 ? rest[0] : null,
    statements: parts,
  };
}

export function isFunctionContextInput(raw: string): boolean {
  return parseFunctionContextInput(raw) !== null;
}

export function formatFunctionDefLatex(def: ParsedFunctionDefinition): string {
  return `${def.latexSignature} = ${def.latexBody}`;
}

export function getFunctionOpsForDef(def: ParsedFunctionDefinition): FunctionOpDefinition[] {
  return FUNCTION_OPERATIONS_CATALOG.filter((op) => {
    if (op.requiresSingleVar && !def.isSingleVar) return false;
    if (op.requiresMultiVar && def.isSingleVar) return false;
    return true;
  });
}

function getAvailableOpsSummary(def: ParsedFunctionDefinition): OperationOption[] {
  return getFunctionOpsForDef(def).map((op) => ({
    id: op.id,
    label: op.label,
    description: op.description,
  }));
}

function normalizeEvalArg(raw: string): string {
  return raw
    .trim()
    .replace(/−/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/∞/g, 'oo');
}

function safeEvalNumeric(expr: string, scope: Record<string, number> = {}, angleMode: 'radians' | 'degrees' = 'radians'): number | null {
  try {
    let s = expr
      .replace(/−/g, '-')
      .replace(/×/g, '*')
      .replace(/÷/g, '/')
      .replace(/π/g, 'pi')
      .replace(/∞/g, 'Infinity')
      .replace(/\bln\(/g, 'log(');
    if (angleMode === 'degrees') {
      s = s
        .replace(/\b(sin|cos|tan)\(([^)]+)\)/g, '$1(($2) * pi / 180)');
    }
    const val = math.evaluate(s, { ...scope, e: Math.E, pi: Math.PI });
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (val && typeof (val as { re?: number; im?: number }).re === 'number') {
      const c = val as { re: number; im: number };
      if (Math.abs(c.im) < 1e-10 && Number.isFinite(c.re)) return c.re;
    }
    return null;
  } catch {
    return null;
  }
}

function substituteParams(body: string, params: string[], args: string[]): string {
  let out = body;
  params.forEach((p, idx) => {
    const arg = args[idx];
    const wrapped = /^[A-Za-z0-9_.]+$/.test(arg) ? arg : `(${arg})`;
    const re = new RegExp(`\\b${p}\\b`, 'g');
    out = out.replace(re, wrapped);
  });
  return out;
}

function simplifySymbolic(expr: string): string {
  try {
    const norm = expr.replace(/−/g, '-').replace(/π/g, 'pi').replace(/\bln\(/g, 'log(');
    const out = nerdamer(norm).text();
    if (out && !out.includes('undefined') && !out.includes('NaN')) return out;
  } catch {
    // fallback
  }
  return expr;
}

function formatSpecialAntiderivative(body: string, v: string): { expr: string; display: string; latex: string; note: string } | null {
  const compact = body.replace(/\s+/g, '').replace(/−/g, '-');
  const escapedV = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // ∫ e^x / x dx = Ei(x) + C
  if (new RegExp(`^(?:e\\^${escapedV}|exp\\(${escapedV}\\))\\/${escapedV}$`, 'i').test(compact) ||
      new RegExp(`^\\(e\\)\\^\\(${escapedV}\\)\\/${escapedV}$`, 'i').test(compact)) {
    return {
      expr: `Ei(${v}) + C`,
      display: `Ei(${v}) + C`,
      latex: `\\operatorname{Ei}(${v}) + C`,
      note: 'This integral has no elementary closed form; it is expressed in terms of the Exponential Integral function Ei(x).',
    };
  }
  // ∫ e^(-x) / x dx = Ei(-x) + C
  if (new RegExp(`^(?:e\\^\\(-${escapedV}\\)|exp\\(-${escapedV}\\))\\/${escapedV}$`, 'i').test(compact)) {
    return {
      expr: `Ei(-${v}) + C`,
      display: `Ei(−${v}) + C`,
      latex: `\\operatorname{Ei}(-${v}) + C`,
      note: 'Non-elementary integral expressed using the Exponential Integral function Ei(−x).',
    };
  }
  // ∫ sin(x)/x dx = Si(x) + C
  if (new RegExp(`^sin\\(${escapedV}\\)\\/${escapedV}$`, 'i').test(compact)) {
    return {
      expr: `Si(${v}) + C`,
      display: `Si(${v}) + C`,
      latex: `\\operatorname{Si}(${v}) + C`,
      note: 'Non-elementary integral expressed using the Sine Integral function Si(x).',
    };
  }
  // ∫ cos(x)/x dx = Ci(x) + C
  if (new RegExp(`^cos\\(${escapedV}\\)\\/${escapedV}$`, 'i').test(compact)) {
    return {
      expr: `Ci(${v}) + C`,
      display: `Ci(${v}) + C`,
      latex: `\\operatorname{Ci}(${v}) + C`,
      note: 'Non-elementary integral expressed using the Cosine Integral function Ci(x).',
    };
  }
  // ∫ 1/ln(x) dx = li(x) + C
  if (new RegExp(`^1\\/(?:ln|log)\\(${escapedV}\\)$`, 'i').test(compact)) {
    return {
      expr: `li(${v}) + C`,
      display: `li(${v}) + C`,
      latex: `\\operatorname{li}(${v}) + C`,
      note: 'Non-elementary integral expressed using the Logarithmic Integral function li(x).',
    };
  }
  // ∫ e^(-x^2) dx = (√π/2) erf(x) + C
  if (new RegExp(`^(?:e\\^\\(-${escapedV}\\^2\\)|exp\\(-${escapedV}\\^2\\))$`, 'i').test(compact)) {
    return {
      expr: `(sqrt(pi)/2)*erf(${v}) + C`,
      display: `(√π / 2)·erf(${v}) + C`,
      latex: `\\frac{\\sqrt{\\pi}}{2}\\operatorname{erf}(${v}) + C`,
      note: 'Gaussian integral has no elementary antiderivative; expressed using the Error Function erf(x).',
    };
  }
  return null;
}

function buildResultEnvelope(params: {
  raw: string;
  def: ParsedFunctionDefinition;
  opId: string;
  label: string;
  parsedExpr: string;
  displayExpr: string;
  latexExpr: string;
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  approx?: string;
  isExact?: boolean;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings?: string[];
  verification?: string;
  graph?: GraphPayload | null;
  startedAt: number;
  cfg: AppSettings;
}): MathResult {
  const {
    raw, def, opId, label, parsedExpr, displayExpr, latexExpr,
    finalAnswer, finalDisplay, finalLatex, approx, isExact = true,
    steps, concepts, warnings = [], verification, graph = null, startedAt, cfg,
  } = params;
  const distinctApprox =
    approx && approx.replace(/\s+/g, '') !== finalDisplay.replace(/\s+/g, '') ? approx : undefined;
  const res: MathResult = {
    success: true,
    original_expression: raw,
    normalized_expression: def.canonicalRaw,
    parsed_expression: parsedExpr,
    display_expression: displayExpr,
    latex_expression: latexExpr,
    problem_type: 'function_definition',
    problem_type_label: label,
    selected_operation: opId,
    available_operations: getAvailableOpsSummary(def),
    final_answer: finalAnswer,
    final_display: finalDisplay,
    final_latex: finalLatex,
    approximate_answer: distinctApprox,
    decimal_answer: approx,
    is_exact: isExact,
    result_kind: isExact ? 'exact' : 'approximate',
    steps: cfg.stepDetailLevel === 'compact' ? steps.slice(-2) : steps,
    concepts,
    warnings: cfg.showDomainWarnings ? Array.from(new Set(warnings)) : [],
    verification: cfg.showVerification ? verification : undefined,
    graph,
    meta: {
      engine: 'MAC TENSOR Function Definition Engine',
      elapsed_ms: Number((performance.now() - startedAt).toFixed(2)),
      timestamp: new Date().toISOString(),
    },
  };
  res.trace = buildCalculationTraceFromResult(res);
  return res;
}

function niceExactFromValue(body: string, def: ParsedFunctionDefinition, argRaw: string, numVal: number | null, precision: number): {
  exactStr: string;
  exactDisplay: string;
  exactLatex: string;
  approx?: string;
  isExact: boolean;
} {
  // Exact symbolic via Nerdamer substitution
  const subRaw = substituteParams(body, def.params, [argRaw]);
  let sym = '';
  try {
    sym = nerdamer(subRaw.replace(/\bln\(/g, 'log(')).text();
  } catch {
    sym = '';
  }
  const approxStr = numVal !== null && Number.isFinite(numVal)
    ? String(Number(numVal.toPrecision(Math.max(4, precision)))).replace(/^-0$/, '0')
    : undefined;

  if (sym && !sym.includes('undefined') && !sym.includes('NaN') && !sym.includes('Ei')) {
    const cleanSym = sym.replace(/\blog\(/g, 'ln(');
    const isNumOnly = /^-?\d+(\.\d+)?$/.test(cleanSym);
    if (isNumOnly && approxStr) {
      return { exactStr: cleanSym, exactDisplay: cleanSym, exactLatex: cleanSym, approx: undefined, isExact: true };
    }
    const disp = polishSymbolicDisplay(toMathDisplay(cleanSym));
    const tex = toLatexSafe(cleanSym);
    return {
      exactStr: cleanSym,
      exactDisplay: disp,
      exactLatex: tex,
      approx: approxStr,
      isExact: true,
    };
  }

  if (numVal !== null) {
    const rec = recognizeExactSymbolic(numVal);
    if (rec && rec.display) {
      return {
        exactStr: rec.plain || rec.display,
        exactDisplay: rec.display,
        exactLatex: rec.latex || toLatexSafe(rec.display),
        approx: approxStr,
        isExact: true,
      };
    }
    if (approxStr) {
      return { exactStr: approxStr, exactDisplay: approxStr, exactLatex: approxStr, approx: undefined, isExact: false };
    }
  }

  return {
    exactStr: subRaw,
    exactDisplay: polishSymbolicDisplay(toMathDisplay(subRaw)),
    exactLatex: toLatexSafe(subRaw),
    isExact: false,
  };
}

function factorial(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function computeTaylorExpansion(
  body: string,
  v: string,
  centerNum: number,
  centerRaw: string,
  order: number
): { expr: string; display: string; latex: string; terms: Array<{ k: number; coeff: number; termDisplay: string }> } {
  const safeOrder = Math.max(1, Math.min(10, Math.floor(order)));
  const terms: Array<{ k: number; coeff: number; termDisplay: string }> = [];
  const rawTerms: string[] = [];

  let currentDeriv = body.replace(/\bln\(/g, 'log(');
  for (let k = 0; k <= safeOrder; k++) {
    const val = safeEvalNumeric(currentDeriv, { [v]: centerNum });
    if (val !== null && Number.isFinite(val)) {
      const coeff = val / factorial(k);
      if (Math.abs(coeff) > 1e-12) {
        const coeffStr = formatSimpleCoeff(coeff);
        const factorStr =
          k === 0
            ? ''
            : centerNum === 0
            ? k === 1
              ? v
              : `${v}^${k}`
            : k === 1
            ? `(${v} - ${centerRaw})`
            : `(${v} - ${centerRaw})^${k}`;
        const rawTerm = factorStr
          ? coeffStr === '1'
            ? factorStr
            : coeffStr === '-1'
            ? `-${factorStr}`
            : `${coeffStr}*${factorStr}`
          : coeffStr;
        rawTerms.push(rawTerm);
        terms.push({ k, coeff, termDisplay: polishSymbolicDisplay(toMathDisplay(rawTerm)) });
      }
    }
    if (k < safeOrder) {
      try {
        currentDeriv = nerdamer(`diff(${currentDeriv}, ${v})`).text();
      } catch {
        break;
      }
    }
  }

  const expr = rawTerms.length ? rawTerms.join(' + ').replace(/\+\s*-/g, '- ') : '0';
  return {
    expr,
    display: polishSymbolicDisplay(toMathDisplay(expr)),
    latex: toLatexSafe(expr),
    terms,
  };
}

function formatSimpleCoeff(c: number): string {
  const rounded = Math.round(c);
  if (Math.abs(c - rounded) < 1e-10) return String(rounded);
  // Check common simple rationals 1/k! or p/q
  for (let q = 2; q <= 5040; q++) {
    const p = Math.round(c * q);
    if (Math.abs(c - p / q) < 1e-10) {
      return p < 0 ? `-(${Math.abs(p)}/${q})` : `(${p}/${q})`;
    }
  }
  return String(Number(c.toPrecision(6)));
}

interface PowerSeriesConvResult {
  radius: string;
  radiusLatex: string;
  interval: string;
  intervalLatex: string;
  leftCheck: string;
  rightCheck: string;
  method: string;
  note?: string;
}

function analyzePowerSeriesConvergence(body: string, v: string, centerNum: number, centerRaw: string): PowerSeriesConvResult {
  const compact = body.replace(/\s+/g, '').replace(/−/g, '-').toLowerCase();
  const c = centerNum;
  const escapedV = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').toLowerCase();

  // Exact entire functions centered anywhere: e^x, sin(x), cos(x), sinh(x), cosh(x), polynomials
  const isEntire =
    new RegExp(`^(?:e\\^${escapedV}|e\\^\\(-?${escapedV}\\)|exp\\(-?${escapedV}\\)|sin\\(${escapedV}\\)|cos\\(${escapedV}\\)|sinh\\(${escapedV}\\)|cosh\\(${escapedV}\\))$`).test(compact) ||
    new RegExp(`^\\(e\\)\\^\\(?-?${escapedV}\\)?$`).test(compact);
  if (isEntire) {
    return {
      radius: '∞',
      radiusLatex: '\\infty',
      interval: '(−∞, ∞)',
      intervalLatex: '(-\\infty, \\infty)',
      leftCheck: 'Converges for all real x (no finite left endpoint).',
      rightCheck: 'Converges for all real x (no finite right endpoint).',
      method: 'Ratio Test (lim |aₙ₊₁/aₙ| = 0)',
    };
  }

  // Exact geometric series 1/(1-x) and 1/(1+x) at center 0
  if (c === 0 && new RegExp(`^1\\/\\(1-${escapedV}\\)$`).test(compact)) {
    return {
      radius: '1',
      radiusLatex: '1',
      interval: '(−1, 1)',
      intervalLatex: '(-1, 1)',
      leftCheck: 'At x = −1: ∑(−1)ⁿ diverges (nth-term test fails).',
      rightCheck: 'At x = 1: ∑1 diverges (nth-term test fails).',
      method: 'Geometric Series (|x| < 1)',
    };
  }
  if (c === 0 && new RegExp(`^1\\/\\(1\\+${escapedV}\\)$`).test(compact)) {
    return {
      radius: '1',
      radiusLatex: '1',
      interval: '(−1, 1)',
      intervalLatex: '(-1, 1)',
      leftCheck: 'At x = −1: ∑1 diverges.',
      rightCheck: 'At x = 1: ∑(−1)ⁿ diverges.',
      method: 'Geometric Series (|x| < 1)',
    };
  }

  // Exact ln(1+x) and ln(1-x) at center 0
  if (c === 0 && new RegExp(`^(?:ln|log)\\(1\\+${escapedV}\\)$`).test(compact)) {
    return {
      radius: '1',
      radiusLatex: '1',
      interval: '(−1, 1]',
      intervalLatex: '(-1, 1]',
      leftCheck: 'At x = −1: −∑(1/n) diverges (harmonic series).',
      rightCheck: 'At x = 1: ∑(−1)ⁿ⁻¹/n converges (Alternating Series Test, to ln 2).',
      method: 'Ratio Test + Endpoint Tests (Harmonic & Alternating Series)',
    };
  }
  if (c === 0 && new RegExp(`^(?:ln|log)\\(1-${escapedV}\\)$`).test(compact)) {
    return {
      radius: '1',
      radiusLatex: '1',
      interval: '[−1, 1)',
      intervalLatex: '[-1, 1)',
      leftCheck: 'At x = −1: ∑(−1)ⁿ⁻¹/n converges (Alternating Series Test, to ln 2).',
      rightCheck: 'At x = 1: −∑(1/n) diverges (harmonic series).',
      method: 'Ratio Test + Endpoint Tests (Harmonic & Alternating Series)',
    };
  }

  // Exact atan(x) at center 0
  if (c === 0 && new RegExp(`^(?:atan|arctan)\\(${escapedV}\\)$`).test(compact)) {
    return {
      radius: '1',
      radiusLatex: '1',
      interval: '[−1, 1]',
      intervalLatex: '[-1, 1]',
      leftCheck: 'At x = −1: −∑(−1)ⁿ/(2n+1) converges (Alternating Series Test).',
      rightCheck: 'At x = 1: ∑(−1)ⁿ/(2n+1) converges (Alternating Series Test, to π/4).',
      method: 'Ratio Test + Alternating Series Endpoint Tests',
    };
  }

  // General 1/(a - bx) or 1/(a + bx)
  const linDen = compact.match(new RegExp(`^1\\/\\(([0-9.]+)([+-])(?:([0-9.]+)\\*?)?${escapedV}\\)$`));
  if (linDen) {
    const aVal = Number(linDen[1]);
    const sign = linDen[2];
    const bVal = linDen[3] ? Number(linDen[3]) : 1;
    const pole = sign === '-' ? aVal / bVal : -aVal / bVal;
    const R = Math.abs(pole - c);
    if (Number.isFinite(R) && R > 0) {
      const rStr = fmtNum(R, 4);
      const loStr = fmtNum(c - R, 4);
      const hiStr = fmtNum(c + R, 4);
      return {
        radius: rStr,
        radiusLatex: rStr,
        interval: `(${loStr}, ${hiStr})`,
        intervalLatex: `(${loStr}, ${hiStr})`,
        leftCheck: `At x = ${loStr}: geometric series boundary diverges.`,
        rightCheck: `At x = ${hiStr}: geometric series boundary diverges.`,
        method: `Geometric Series (distance to nearest singularity x = ${fmtNum(pole, 4)})`,
      };
    }
  }

  // Polynomial check (entire)
  try {
    const d12 = nerdamer(`diff(${body.replace(/\bln\(/g, 'log(')}, ${v}, 8)`).text();
    if (d12 === '0') {
      return {
        radius: '∞',
        radiusLatex: '\\infty',
        interval: '(−∞, ∞)',
        intervalLatex: '(-\\infty, \\infty)',
        leftCheck: 'Polynomial terminates in finitely many terms; converges everywhere.',
        rightCheck: 'Polynomial terminates in finitely many terms; converges everywhere.',
        method: 'Finite Polynomial Series',
      };
    }
  } catch {
    // ignore
  }

  // Fallback: numerical Ratio Test on high-order Taylor coefficients
  const taylor = computeTaylorExpansion(body, v, c, centerRaw, 10);
  const nonzero = taylor.terms.filter((t) => Math.abs(t.coeff) > 1e-12);
  if (nonzero.length >= 3) {
    const ratios: number[] = [];
    for (let i = 1; i < nonzero.length; i++) {
      const dk = nonzero[i].k - nonzero[i - 1].k;
      const r = Math.pow(Math.abs(nonzero[i - 1].coeff / nonzero[i].coeff), 1 / dk);
      if (Number.isFinite(r) && r > 0) ratios.push(r);
    }
    if (ratios.length) {
      const est = ratios[ratios.length - 1];
      if (est > 1e3) {
        return {
          radius: '∞',
          radiusLatex: '\\infty',
          interval: '(−∞, ∞)',
          intervalLatex: '(-\\infty, \\infty)',
          leftCheck: 'Numerical ratio estimates grow without bound.',
          rightCheck: 'Numerical ratio estimates grow without bound.',
          method: 'Numerical Ratio Test Estimate',
          note: 'Estimated numerically from series coefficients; verify analytically for rigor.',
        };
      }
      const rStr = fmtNum(est, 4);
      const loStr = fmtNum(c - est, 4);
      const hiStr = fmtNum(c + est, 4);
      return {
        radius: `≈ ${rStr}`,
        radiusLatex: `\\approx ${rStr}`,
        interval: `(${loStr}, ${hiStr})`,
        intervalLatex: `(${loStr}, ${hiStr})`,
        leftCheck: `Endpoint x = ${loStr}: requires analytical boundary test (ratio test inconclusive at |x−a| = R).`,
        rightCheck: `Endpoint x = ${hiStr}: requires analytical boundary test (ratio test inconclusive at |x−a| = R).`,
        method: 'Numerical Ratio Test Estimate',
        note: 'Estimated from truncated Taylor coefficients; exact endpoint inclusion depends on the full closed-form series.',
      };
    }
  }

  return {
    radius: 'Cannot determine',
    radiusLatex: '\\text{Cannot determine}',
    interval: 'Cannot determine analytically',
    intervalLatex: '\\text{Cannot determine}',
    leftCheck: 'Left endpoint test not available without closed-form coefficients.',
    rightCheck: 'Right endpoint test not available without closed-form coefficients.',
    method: 'Series Convergence Analyzer',
    note: `Could not compute a reliable radius of convergence around ${v} = ${centerRaw}.`,
  };
}

export function executeFunctionOperation(
  def: ParsedFunctionDefinition,
  opId: string,
  params: FunctionOpParams = {},
  settings: Partial<AppSettings> = {},
  options: { includeGraph?: boolean; xMin?: number; xMax?: number } = {}
): MathResult {
  const startedAt = performance.now();
  const cfg: AppSettings = { ...DEFAULT_SETTINGS, ...settings };
  const includeGraph = options.includeGraph ?? true;
  const xMin = options.xMin ?? -10;
  const xMax = options.xMax ?? 10;
  const v = def.primaryVar;
  const body = def.normalizedBody;
  const opMeta = FUNCTION_OPERATIONS_CATALOG.find((o) => o.id === opId);
  const label = opMeta ? opMeta.label : 'Function Definition';

  const makeGraph = (extra?: Array<{ expr: string; label?: string; color?: string; dash?: string }>, keyPoints?: GraphPayload['keyPoints']): GraphPayload | null => {
    if (!includeGraph || !def.isSingleVar) return null;
    try {
      return buildFunction2DGraph(
        [{ expr: body, label: def.displaySignature }, ...(extra || [])],
        { xMin, xMax, varName: v, keyPoints }
      );
    } catch {
      return null;
    }
  };

  // --- A. BASIC OPERATIONS ---
  if (opId === 'fn_eval_def' || opId === 'auto') {
    const defLatex = formatFunctionDefLatex(def);
    const steps: StepItem[] = [
      {
        step: 1,
        title: `Define Function ${def.displaySignature}`,
        rule: 'Function Definition',
        explanation: `Recognized ${def.displaySignature} as a ${def.isSingleVar ? 'single-variable' : `${def.params.length}-variable`} function of ${def.params.join(', ')}. Stored in the active calculation context for evaluation and operations.`,
        expression: `${def.displaySignature} = ${def.displayBody}`,
        latex: defLatex,
      },
    ];
    return buildResultEnvelope({
      raw: def.canonicalRaw,
      def,
      opId: 'fn_eval_def',
      label: 'Function Definition',
      parsedExpr: `${def.displaySignature} = ${def.normalizedBody}`,
      displayExpr: `${def.displaySignature} = ${def.displayBody}`,
      latexExpr: defLatex,
      finalAnswer: `${def.displaySignature} = ${def.normalizedBody}`,
      finalDisplay: `${def.displaySignature} = ${def.displayBody}`,
      finalLatex: defLatex,
      isExact: true,
      steps,
      concepts: [{ label: def.isSingleVar ? 'Function Definition' : 'Multivariable Function', category: 'algebra' }],
      graph: makeGraph(),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_eval_point') {
    const ptRaw = (params.point || '2').trim();
    const args = splitTopLevelBy(ptRaw, [',']).map(normalizeEvalArg);
    if (args.length !== def.params.length) {
      throw new MathEngineError(
        `${def.displaySignature} expects ${def.params.length} argument${def.params.length > 1 ? 's' : ''} (${def.params.join(', ')}), got ${args.length}.`,
        'INVALID_FUNCTION_ARGS'
      );
    }
    const argNums = args.map((a) => safeEvalNumeric(a, {}, cfg.angleMode));
    const scope: Record<string, number> = {};
    let allNum = true;
    def.params.forEach((p, idx) => {
      if (argNums[idx] !== null) scope[p] = argNums[idx]!;
      else allNum = false;
    });
    const numVal = allNum ? safeEvalNumeric(body, scope, cfg.angleMode) : null;
    const subExpr = substituteParams(body, def.params, args);
    const argsDisp = args.map((a) => polishSymbolicDisplay(toMathDisplay(a))).join(', ');
    const callDisp = `${def.funcName}(${argsDisp})`;
    const evalOut = def.isSingleVar
      ? niceExactFromValue(body, def, args[0], numVal, cfg.decimalPrecision)
      : (() => {
          const sym = simplifySymbolic(subExpr);
          const approxStr = numVal !== null ? String(Number(numVal.toPrecision(Math.max(4, cfg.decimalPrecision)))) : undefined;
          const isExact = sym && !/^-?\d+\.\d+/.test(sym);
          return {
            exactStr: sym || approxStr || subExpr,
            exactDisplay: polishSymbolicDisplay(toMathDisplay(sym || approxStr || subExpr)),
            exactLatex: toLatexSafe(sym || approxStr || subExpr),
            approx: approxStr,
            isExact: Boolean(isExact),
          };
        })();

    const steps: StepItem[] = [
      {
        step: 1,
        title: `Substitute ${def.params.map((p, i) => `${p} = ${argsDisp.split(', ')[i]}`).join(', ')}`,
        rule: 'Function Evaluation',
        explanation: `Replace each parameter in ${def.displaySignature} = ${def.displayBody}.`,
        expression: `${callDisp} = ${polishSymbolicDisplay(toMathDisplay(subExpr))}`,
        latex: `${callDisp} = ${toLatexSafe(subExpr)}`,
      },
      {
        step: 2,
        title: 'Simplify Result',
        rule: 'Evaluation',
        explanation: evalOut.approx ? `Exact value with decimal approximation ≈ ${evalOut.approx}.` : 'Evaluate the substituted expression.',
        expression: `${callDisp} = ${evalOut.exactDisplay}`,
        latex: `${callDisp} = ${evalOut.exactLatex}`,
      },
    ];
    const kp = def.isSingleVar && argNums[0] !== null && numVal !== null
      ? [{ x: argNums[0]!, y: numVal, label: `${callDisp} = ${fmtNum(numVal, 4)}`, kind: 'vertex' as const }]
      : undefined;
    return buildResultEnvelope({
      raw: callDisp,
      def,
      opId,
      label: 'Function Evaluation',
      parsedExpr: `${callDisp} = ${subExpr}`,
      displayExpr: `${callDisp} = ${polishSymbolicDisplay(toMathDisplay(subExpr))}`,
      latexExpr: `${callDisp} = ${toLatexSafe(subExpr)}`,
      finalAnswer: evalOut.exactStr,
      finalDisplay: `${callDisp} = ${evalOut.exactDisplay}`,
      finalLatex: `${callDisp} = ${evalOut.exactLatex}`,
      approx: evalOut.approx,
      isExact: evalOut.isExact,
      steps,
      concepts: [{ label: 'Function Evaluation', category: 'algebra' }],
      warnings: numVal === null && allNum ? [`${callDisp} is undefined or not real at this point.`] : [],
      graph: makeGraph(undefined, kp),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_compose') {
    const gRaw = normalizeEvalArg(params.gExpr || 'x+1');
    const composedRaw = substituteParams(body, [v], [gRaw]);
    const simp = simplifySymbolic(composedRaw);
    const disp = polishSymbolicDisplay(toMathDisplay(simp));
    const tex = toLatexSafe(simp);
    const gDisp = polishSymbolicDisplay(toMathDisplay(gRaw));
    return buildResultEnvelope({
      raw: `${def.funcName}(${gRaw})`,
      def,
      opId,
      label: 'Function Composition',
      parsedExpr: `${def.funcName}(g(${v})) with g(${v}) = ${gRaw}`,
      displayExpr: `${def.funcName}(g(${v})) = ${def.funcName}(${gDisp})`,
      latexExpr: `${def.funcName}(g(${v})) = ${def.funcName}(${toLatexSafe(gRaw)})`,
      finalAnswer: simp,
      finalDisplay: disp,
      finalLatex: tex,
      isExact: true,
      steps: [
        {
          step: 1,
          title: `Substitute ${v} → g(${v})`,
          rule: 'Composition (f ∘ g)(x) = f(g(x))',
          explanation: `Replace every occurrence of ${v} in ${def.displaySignature} with ${gDisp}.`,
          expression: polishSymbolicDisplay(toMathDisplay(composedRaw)),
          latex: toLatexSafe(composedRaw),
        },
        {
          step: 2,
          title: 'Simplify',
          rule: 'Algebraic Simplification',
          explanation: 'Simplify the composed expression.',
          expression: disp,
          latex: tex,
        },
      ],
      concepts: [{ label: 'Function Composition', category: 'algebra' }],
      graph: makeGraph([{ expr: simp, label: `f(g(${v}))`, dash: 'dash' }]),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_inverse') {
    let sols: string[] = [];
    try {
      const yExpr = body.replace(/\bln\(/g, 'log(');
      const solved = nerdamer(`solve((${yExpr}) - y, ${v})`).text();
      sols = solved
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && !s.includes('undefined') && !s.includes('NaN'));
    } catch {
      sols = [];
    }

    // Filter out solutions that still contain the input variable (not actually isolated)
    const vBoundary = new RegExp(`\\b${v}\\b`);
    const validSols = sols.filter((s) => !vBoundary.test(s) && !/lambert/i.test(s));
    const compactBody = body.replace(/\s+/g, '').replace(/[()]/g, '');
    const isLambert =
      new RegExp(`^(?:e\\^${v}\\/${v}|exp${v}\\/${v}|${v}\\*?e\\^${v})$`, 'i').test(compactBody) ||
      sols.some((s) => /lambert/i.test(s));

    if (!validSols.length || isLambert) {
      const msg = isLambert
        ? `${def.displaySignature} = ${def.displayBody} has no elementary closed-form inverse (requires the Lambert W function and is not globally one-to-one).`
        : `No elementary closed-form inverse found for ${def.displaySignature} = ${def.displayBody}. The function may not be one-to-one or requires special functions.`;
      return buildResultEnvelope({
        raw: `inverse(${def.displaySignature})`,
        def,
        opId,
        label: 'Inverse Function',
        parsedExpr: `Solve y = ${body} for ${v}`,
        displayExpr: `y = ${def.displayBody}`,
        latexExpr: `y = ${def.latexBody}`,
        finalAnswer: 'No elementary inverse',
        finalDisplay: 'No elementary closed-form inverse',
        finalLatex: '\\text{No elementary closed-form inverse}',
        isExact: false,
        steps: [
          {
            step: 1,
            title: 'Set y = f(x)',
            rule: 'Inverse Definition',
            explanation: `To invert ${def.displaySignature}, solve y = ${def.displayBody} for ${v}.`,
            expression: `y = ${def.displayBody}`,
            latex: `y = ${def.latexBody}`,
          },
          {
            step: 2,
            title: 'Check Elementary Invertibility',
            rule: 'Invertibility / Closed Form Check',
            explanation: msg,
            expression: 'No elementary inverse',
            latex: '\\text{No elementary closed-form inverse}',
          },
        ],
        concepts: [{ label: 'Inverse Functions', category: 'algebra' }],
        warnings: [msg],
        graph: makeGraph(),
        startedAt,
        cfg,
      });
    }

    const swapped = validSols.map((s) => s.replace(/\by\b/g, v).replace(/\blog\(/g, 'ln('));
    const displayAll = swapped.map((s) => polishSymbolicDisplay(toMathDisplay(s))).join('  ;  ');
    const latexAll = swapped.map((s) => toLatexSafe(s)).join(', \\; ');
    return buildResultEnvelope({
      raw: `inverse(${def.displaySignature})`,
      def,
      opId,
      label: 'Inverse Function',
      parsedExpr: `Solve y = ${body} for ${v}`,
      displayExpr: `${def.funcName}⁻¹(${v})`,
      latexExpr: `${def.funcName}^{-1}(${v})`,
      finalAnswer: swapped.join(', '),
      finalDisplay: `${def.funcName}⁻¹(${v}) = ${displayAll}`,
      finalLatex: `${def.funcName}^{-1}(${v}) = ${latexAll}`,
      isExact: true,
      steps: [
        {
          step: 1,
          title: 'Write y = f(x)',
          rule: 'Inverse Setup',
          explanation: `Set y = ${def.displayBody} and isolate ${v}.`,
          expression: `y = ${def.displayBody}`,
          latex: `y = ${def.latexBody}`,
        },
        {
          step: 2,
          title: `Solve for ${v} and Swap Variables`,
          rule: 'Swap x ↔ y',
          explanation: swapped.length > 1 ? 'Multiple branches found; restrict the domain to make f one-to-one.' : `Expressed ${def.funcName}⁻¹(${v}) explicitly.`,
          expression: `${def.funcName}⁻¹(${v}) = ${displayAll}`,
          latex: `${def.funcName}^{-1}(${v}) = ${latexAll}`,
        },
      ],
      concepts: [{ label: 'Inverse Functions', category: 'algebra' }],
      warnings: swapped.length > 1 ? ['Multiple inverse branches exist; the function is not globally one-to-one.'] : [],
      graph: makeGraph([{ expr: swapped[0], label: `${def.funcName}⁻¹(${v})`, dash: 'dash' }]),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_solve_zero' || opId === 'fn_solve_eq_g') {
    const gRaw = opId === 'fn_solve_zero' ? '0' : normalizeEvalArg(params.gExpr || '1');
    const diffExpr = opId === 'fn_solve_zero' ? body : `(${body}) - (${gRaw})`;
    let symRoots: string[] = [];
    try {
      const s = nerdamer(`solve(${diffExpr.replace(/\bln\(/g, 'log(')}, ${v})`).text();
      symRoots = s
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t && !t.includes('undefined') && !t.includes('NaN'));
    } catch {
      symRoots = [];
    }
    const analysis = opId === 'fn_solve_zero' ? analyzeFunction(body, { xMin, xMax, variable: v }) : null;
    const intersections = opId === 'fn_solve_eq_g' ? findIntersections(body, gRaw, xMin, xMax) : [];
    let finalDisp = '';
    let finalTex = '';
    let finalAns = '';
    let isExact = true;

    if (symRoots.length) {
      finalAns = symRoots.join(', ');
      finalDisp = symRoots.map((r) => `${v} = ${polishSymbolicDisplay(toMathDisplay(r))}`).join(', ');
      finalTex = symRoots.map((r) => `${v} = ${toLatexSafe(r)}`).join(', \\; ');
    } else if (analysis && analysis.roots.length) {
      isExact = false;
      finalAns = analysis.roots.map((r) => fmtNum(r.x, cfg.decimalPrecision)).join(', ');
      finalDisp = analysis.roots.map((r) => `${v} ≈ ${fmtNum(r.x, cfg.decimalPrecision)}`).join(', ');
      finalTex = analysis.roots.map((r) => `${v} \\approx ${fmtNum(r.x, cfg.decimalPrecision)}`).join(', \\; ');
    } else if (intersections.length) {
      isExact = false;
      finalAns = intersections.map((p) => fmtNum(p.x, cfg.decimalPrecision)).join(', ');
      finalDisp = intersections.map((p) => `${v} ≈ ${fmtNum(p.x, cfg.decimalPrecision)}`).join(', ');
      finalTex = intersections.map((p) => `${v} \\approx ${fmtNum(p.x, cfg.decimalPrecision)}`).join(', \\; ');
    } else {
      finalAns = 'No real solutions';
      finalDisp = 'No real solutions';
      finalTex = '\\text{No real solutions}';
    }

    const eqDisp = opId === 'fn_solve_zero' ? `${def.displayBody} = 0` : `${def.displayBody} = ${polishSymbolicDisplay(toMathDisplay(gRaw))}`;
    const eqTex = opId === 'fn_solve_zero' ? `${def.latexBody} = 0` : `${def.latexBody} = ${toLatexSafe(gRaw)}`;
    return buildResultEnvelope({
      raw: eqDisp,
      def,
      opId,
      label: opId === 'fn_solve_zero' ? 'Solve f(x) = 0' : 'Solve f(x) = g(x)',
      parsedExpr: eqDisp,
      displayExpr: eqDisp,
      latexExpr: eqTex,
      finalAnswer: finalAns,
      finalDisplay: finalDisp,
      finalLatex: finalTex,
      isExact,
      steps: [
        {
          step: 1,
          title: 'Form Equation',
          rule: 'Equation Setup',
          explanation: `Set ${opId === 'fn_solve_zero' ? `${def.displaySignature} = 0` : `${def.displaySignature} = g(${v})`}.`,
          expression: eqDisp,
          latex: eqTex,
        },
        {
          step: 2,
          title: 'Solve for Real Roots',
          rule: symRoots.length ? 'Symbolic Solve' : 'Numerical Root Scan',
          explanation: symRoots.length ? 'Found exact symbolic solution(s).' : finalAns === 'No real solutions' ? `No real solutions found on [${xMin}, ${xMax}].` : `Found approximate real solution(s) on [${xMin}, ${xMax}].`,
          expression: finalDisp,
          latex: finalTex,
        },
      ],
      concepts: [{ label: 'Solving Equations', category: 'algebra' }],
      warnings: finalAns === 'No real solutions' ? [`No real solutions detected in [${xMin}, ${xMax}].`] : [],
      graph: makeGraph(
        opId === 'fn_solve_eq_g' ? [{ expr: gRaw, label: `g(${v})`, dash: 'dash' }] : undefined,
        intersections.length
          ? intersections.map((p) => ({ x: p.x, y: p.y, label: `(${fmtNum(p.x, 3)}, ${fmtNum(p.y, 3)})`, kind: 'intersection' as const }))
          : undefined
      ),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_intersect_g') {
    const gRaw = normalizeEvalArg(params.gExpr || 'x');
    const pts = findIntersections(body, gRaw, xMin, xMax, 600, 'auto', cfg.decimalPrecision);
    const disp = pts.length
      ? pts.map((p) => `(${fmtNum(p.x, cfg.decimalPrecision)}, ${fmtNum(p.y, cfg.decimalPrecision)})`).join(', ')
      : 'No intersections found in range';
    const tex = pts.length
      ? pts.map((p) => `(${fmtNum(p.x, cfg.decimalPrecision)},\\; ${fmtNum(p.y, cfg.decimalPrecision)})`).join(', \\; ')
      : '\\text{No intersections in range}';
    return buildResultEnvelope({
      raw: `intersect(${def.displaySignature}, ${gRaw})`,
      def,
      opId,
      label: 'Function Intersections',
      parsedExpr: `${body} = ${gRaw}`,
      displayExpr: `${def.displayBody} = ${polishSymbolicDisplay(toMathDisplay(gRaw))}`,
      latexExpr: `${def.latexBody} = ${toLatexSafe(gRaw)}`,
      finalAnswer: disp,
      finalDisplay: disp,
      finalLatex: tex,
      isExact: false,
      steps: [
        {
          step: 1,
          title: 'Set f(x) = g(x)',
          rule: 'Intersection Condition',
          explanation: `Find roots of f(${v}) − g(${v}) = 0 on [${xMin}, ${xMax}].`,
          expression: `${def.displayBody} − (${polishSymbolicDisplay(toMathDisplay(gRaw))}) = 0`,
          latex: `${def.latexBody} - \\left(${toLatexSafe(gRaw)}\\right) = 0`,
        },
        {
          step: 2,
          title: 'Intersection Coordinates',
          rule: 'Numerical Root Refinement',
          explanation: pts.length ? `Found ${pts.length} intersection point(s).` : 'No real intersections found in the current window.',
          expression: disp,
          latex: tex,
        },
      ],
      concepts: [{ label: 'Intersections', category: 'geometry' }],
      graph: makeGraph(
        [{ expr: gRaw, label: `g(${v})`, dash: 'dash' }],
        pts.map((p) => ({ x: p.x, y: p.y, label: `(${fmtNum(p.x, 3)}, ${fmtNum(p.y, 3)})`, kind: 'intersection' as const }))
      ),
      startedAt,
      cfg,
    });
  }

  // --- B. CALCULUS ---
  if (opId === 'fn_deriv1' || opId === 'fn_deriv2' || opId === 'fn_deriv_n' || opId === 'fn_partial' || opId === 'fn_partial_higher') {
    const isPartial = opId === 'fn_partial' || opId === 'fn_partial_higher';
    const targetVar = isPartial ? (params.variable || v).trim() : v;
    const order =
      opId === 'fn_deriv1' || opId === 'fn_partial'
        ? 1
        : opId === 'fn_deriv2'
        ? 2
        : Math.max(1, Math.min(8, Math.floor(Number(params.order || 2))));

    if (isPartial && !/^[A-Za-z][A-Za-z0-9_]*$/.test(targetVar)) {
      throw new MathEngineError(`Invalid variable "${targetVar}".`, 'INVALID_VARIABLE');
    }

    const nerdBody = body.replace(/\bln\(/g, 'log(');
    const dRaw = nerdamer(`diff(${nerdBody}, ${targetVar}, ${order})`).text().replace(/\blog\(/g, 'ln(');
    const disp = polishSymbolicDisplay(toMathDisplay(dRaw));
    const tex = toLatexSafe(dRaw);
    const lhsDisp = isPartial
      ? order === 1
        ? `∂${def.funcName}/∂${targetVar}`
        : `∂^${order}${def.funcName}/∂${targetVar}^${order}`
      : order === 1
      ? `${def.funcName}'(${v})`
      : order === 2
      ? `${def.funcName}''(${v})`
      : `${def.funcName}^(${order})(${v})`;
    const lhsTex = isPartial
      ? order === 1
        ? `\\frac{\\partial ${def.funcName}}{\\partial ${targetVar}}`
        : `\\frac{\\partial^{${order}} ${def.funcName}}{\\partial ${targetVar}^{${order}}}`
      : order === 1
      ? `${def.funcName}'(${v})`
      : order === 2
      ? `${def.funcName}''(${v})`
      : `${def.funcName}^{(${order})}(${v})`;
    return buildResultEnvelope({
      raw: `${lhsDisp}`,
      def,
      opId,
      label: isPartial ? (order > 1 ? `Higher-Order Partial (n=${order})` : `Partial Derivative ∂/∂${targetVar}`) : order === 1 ? 'First Derivative' : order === 2 ? 'Second Derivative' : `${order}th Derivative`,
      parsedExpr: `d^${order}/d${targetVar}^${order} (${body})`,
      displayExpr: `${lhsDisp} = d${order > 1 ? `^${order}` : ''}/d${targetVar}${order > 1 ? `^${order}` : ''}(${def.displayBody})`,
      latexExpr: `${lhsTex} = \\frac{d${order > 1 ? `^{${order}}` : ''}}{d${targetVar}${order > 1 ? `^{${order}}` : ''}}\\left(${def.latexBody}\\right)`,
      finalAnswer: dRaw,
      finalDisplay: `${lhsDisp} = ${disp}`,
      finalLatex: `${lhsTex} = ${tex}`,
      isExact: true,
      steps: [
        {
          step: 1,
          title: `Differentiate ${def.displaySignature} w.r.t. ${targetVar}`,
          rule: isPartial ? 'Partial Differentiation' : order === 1 ? 'Differentiation Rules' : `Order-${order} Differentiation`,
          explanation: isPartial
            ? `Treat all variables other than ${targetVar} as constants and differentiate ${def.displayBody}.`
            : `Compute the ${order === 1 ? 'first' : order === 2 ? 'second' : `${order}th`} derivative of ${def.displayBody} with respect to ${targetVar}.`,
          expression: `${lhsDisp} = ${disp}`,
          latex: `${lhsTex} = ${tex}`,
        },
      ],
      concepts: [{ label: isPartial ? 'Partial Derivatives' : 'Derivatives', category: 'calculus' }],
      graph: def.isSingleVar && !isPartial ? makeGraph([{ expr: dRaw, label: lhsDisp, dash: 'dash' }]) : null,
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_int_indef') {
    const special = formatSpecialAntiderivative(body, v);
    if (special) {
      return buildResultEnvelope({
        raw: `∫(${body}) d${v}`,
        def,
        opId,
        label: 'Indefinite Integral',
        parsedExpr: `Integral(${body}, ${v})`,
        displayExpr: `∫ ${def.displayBody} d${v}`,
        latexExpr: `\\int ${def.latexBody} \\, d${v}`,
        finalAnswer: special.expr,
        finalDisplay: special.display,
        finalLatex: special.latex,
        isExact: true,
        steps: [
          {
            step: 1,
            title: 'Identify Integrand Structure',
            rule: 'Special Function Antiderivative',
            explanation: special.note,
            expression: `∫ ${def.displayBody} d${v} = ${special.display}`,
            latex: `\\int ${def.latexBody} \\, d${v} = ${special.latex}`,
          },
        ],
        concepts: [{ label: 'Special Integrals', category: 'calculus' }],
        warnings: [special.note],
        graph: makeGraph(),
        startedAt,
        cfg,
      });
    }

    let anti = '';
    try {
      anti = nerdamer(`integrate(${body.replace(/\bln\(/g, 'log(')}, ${v})`).text().replace(/\blog\(/g, 'ln(');
    } catch {
      anti = '';
    }
    if (!anti || /integrate\(|undefined|NaN/i.test(anti)) {
      throw new MathEngineError(
        `No elementary closed-form antiderivative found for ∫ ${def.displayBody} d${v}. Use Definite Integral or Numerical Integration instead.`,
        'NON_ELEMENTARY_INTEGRAL'
      );
    }
    const disp = `${polishSymbolicDisplay(toMathDisplay(anti))} + C`;
    const tex = `${toLatexSafe(anti)} + C`;
    return buildResultEnvelope({
      raw: `∫(${body}) d${v}`,
      def,
      opId,
      label: 'Indefinite Integral',
      parsedExpr: `Integral(${body}, ${v})`,
      displayExpr: `∫ ${def.displayBody} d${v}`,
      latexExpr: `\\int ${def.latexBody} \\, d${v}`,
      finalAnswer: `${anti} + C`,
      finalDisplay: disp,
      finalLatex: tex,
      isExact: true,
      steps: [
        {
          step: 1,
          title: 'Compute Antiderivative',
          rule: 'Indefinite Integration',
          explanation: `Integrate ${def.displayBody} with respect to ${v} and add constant of integration C.`,
          expression: disp,
          latex: tex,
        },
      ],
      concepts: [{ label: 'Indefinite Integration', category: 'calculus' }],
      graph: makeGraph([{ expr: anti, label: `∫${def.funcName}(${v})d${v}`, dash: 'dash' }]),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_int_def' || opId === 'fn_num_int') {
    const aRaw = normalizeEvalArg(params.a || '1');
    const bRaw = normalizeEvalArg(params.b || '2');
    const aNum = safeEvalNumeric(aRaw, {}, cfg.angleMode);
    const bNum = safeEvalNumeric(bRaw, {}, cfg.angleMode);
    if (aNum === null || bNum === null) {
      throw new MathEngineError('Integration bounds a and b must be valid numeric expressions.', 'INVALID_BOUNDS');
    }
    const fn = compileSafeFn(body, v);
    if (!fn) throw new MathEngineError('Could not compile function for integration.', 'INVALID_EXPR');
    const val = simpsonIntegrate((x) => fn.eval(x), aNum, bNum, 600);
    if (val === null || !Number.isFinite(val)) {
      throw new MathEngineError(`Definite integral on [${aRaw}, ${bRaw}] diverged or hit a singularity.`, 'INTEGRAL_DIVERGED');
    }
    const valStr = String(Number(val.toPrecision(Math.max(5, cfg.decimalPrecision))));
    const aDisp = polishSymbolicDisplay(toMathDisplay(aRaw));
    const bDisp = polishSymbolicDisplay(toMathDisplay(bRaw));
    let exactStr = '';
    if (opId === 'fn_int_def' && !formatSpecialAntiderivative(body, v)) {
      try {
        const resSym = nerdamer(`defint(${body.replace(/\bln\(/g, 'log(')}, ${aRaw}, ${bRaw}, ${v})`).text();
        if (resSym && !/defint|integrate|undefined|NaN/i.test(resSym)) exactStr = resSym.replace(/\blog\(/g, 'ln(');
      } catch {
        exactStr = '';
      }
    }
    const isExact = Boolean(exactStr);
    const disp = isExact ? polishSymbolicDisplay(toMathDisplay(exactStr)) : valStr;
    const tex = isExact ? toLatexSafe(exactStr) : valStr;
    return buildResultEnvelope({
      raw: `∫_${aRaw}^${bRaw} ${body} d${v}`,
      def,
      opId,
      label: opId === 'fn_num_int' ? "Numerical Integration (Simpson's Rule)" : 'Definite Integral',
      parsedExpr: `∫[${aRaw}, ${bRaw}] ${body} d${v}`,
      displayExpr: `∫[${aDisp} to ${bDisp}] ${def.displayBody} d${v}`,
      latexExpr: `\\int_{${toLatexSafe(aRaw)}}^{${toLatexSafe(bRaw)}} ${def.latexBody} \\, d${v}`,
      finalAnswer: isExact ? exactStr : valStr,
      finalDisplay: disp,
      finalLatex: tex,
      approx: isExact ? valStr : undefined,
      isExact,
      steps: [
        {
          step: 1,
          title: 'Set Definite Integral Bounds',
          rule: opId === 'fn_num_int' ? "Composite Simpson's Rule (n = 600)" : 'Fundamental Theorem of Calculus / Numerical Quadrature',
          explanation: `Integrate ${def.displayBody} from ${v} = ${aDisp} to ${v} = ${bDisp}.`,
          expression: `∫[${aDisp}, ${bDisp}] ${def.displayBody} d${v} = ${disp}`,
          latex: `\\int_{${toLatexSafe(aRaw)}}^{${toLatexSafe(bRaw)}} ${def.latexBody} \\, d${v} ${isExact ? '=' : '\\approx'} ${tex}`,
        },
      ],
      concepts: [{ label: opId === 'fn_num_int' ? 'Numerical Integration' : 'Definite Integration', category: 'calculus' }],
      graph: makeGraph(),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_int_improper') {
    const aRaw = normalizeEvalArg(params.a || '1');
    const bRaw = normalizeEvalArg(params.b || 'oo');
    const isBInf = /^(?:\+?oo|\+?inf|\+?infinity|\+?∞)$/i.test(bRaw);
    const isAInf = /^(?:-oo|-inf|-infinity|-∞|−∞)$/i.test(aRaw);

    let anti = '';
    try {
      anti = nerdamer(`integrate(${body.replace(/\bln\(/g, 'log(')}, ${v})`).text().replace(/\blog\(/g, 'ln(');
    } catch {
      anti = '';
    }
    if (!anti || /integrate\(|undefined|NaN/i.test(anti)) {
      const msg = `Cannot evaluate improper integral symbolically because ∫ ${def.displayBody} d${v} has no elementary antiderivative.`;
      return buildResultEnvelope({
        raw: `∫_${aRaw}^${bRaw} ${body} d${v}`,
        def,
        opId,
        label: 'Improper Integral',
        parsedExpr: `∫[${aRaw}, ${bRaw}] ${body} d${v}`,
        displayExpr: `∫[${aRaw} to ${bRaw}] ${def.displayBody} d${v}`,
        latexExpr: `\\int_{${toLatexSafe(aRaw)}}^{${toLatexSafe(bRaw)}} ${def.latexBody} \\, d${v}`,
        finalAnswer: 'Requires special-function or numerical analysis',
        finalDisplay: 'No elementary antiderivative — check convergence numerically',
        finalLatex: '\\text{No elementary antiderivative}',
        isExact: false,
        steps: [
          { step: 1, title: 'Find Antiderivative', rule: 'Improper Integral Setup', explanation: msg, expression: 'Diverges or non-elementary', latex: '\\text{Non-elementary}' },
        ],
        concepts: [{ label: 'Improper Integrals', category: 'calculus' }],
        warnings: [msg],
        graph: makeGraph(),
        startedAt,
        cfg,
      });
    }

    const upperParsed = isBInf ? parseLimitCall(`Limit(${anti}, ${v}, oo, left)`) : null;
    const upperRes = upperParsed ? solveLimitDetailed(upperParsed) : null;
    const lowerParsed = isAInf ? parseLimitCall(`Limit(${anti}, ${v}, -oo, right)`) : null;
    const lowerRes = lowerParsed ? solveLimitDetailed(lowerParsed) : null;

    const upperVal = upperRes
      ? upperRes.value.status === 'finite' ? upperRes.value.plain : upperRes.value.display
      : simplifySymbolic(substituteParams(anti, [v], [bRaw]));
    const lowerVal = lowerRes
      ? lowerRes.value.status === 'finite' ? lowerRes.value.plain : lowerRes.value.display
      : simplifySymbolic(substituteParams(anti, [v], [aRaw]));

    const diverges =
      (upperRes && (upperRes.value.status === 'posInf' || upperRes.value.status === 'negInf' || upperRes.value.status === 'dne')) ||
      (lowerRes && (lowerRes.value.status === 'posInf' || lowerRes.value.status === 'negInf' || lowerRes.value.status === 'dne'));

    const finalAns = diverges ? 'Diverges' : simplifySymbolic(`(${upperVal}) - (${lowerVal})`);
    const finalDisp = diverges ? `Diverges (F(upper) = ${upperVal}, F(lower) = ${lowerVal})` : polishSymbolicDisplay(toMathDisplay(finalAns));
    const finalTex = diverges ? '\\text{Diverges}' : toLatexSafe(finalAns);
    return buildResultEnvelope({
      raw: `∫_${aRaw}^${bRaw} ${body} d${v}`,
      def,
      opId,
      label: 'Improper Integral',
      parsedExpr: `lim ∫[${aRaw}, ${bRaw}] ${body} d${v}`,
      displayExpr: `∫[${toMathDisplay(aRaw)} to ${toMathDisplay(bRaw)}] ${def.displayBody} d${v}`,
      latexExpr: `\\int_{${toLatexSafe(aRaw)}}^{${toLatexSafe(bRaw)}} ${def.latexBody} \\, d${v}`,
      finalAnswer: finalAns,
      finalDisplay: finalDisp,
      finalLatex: finalTex,
      isExact: true,
      steps: [
        {
          step: 1,
          title: 'Find Antiderivative F(x)',
          rule: 'Antiderivative',
          explanation: `Compute F(${v}) = ∫ ${def.displayBody} d${v}.`,
          expression: `F(${v}) = ${polishSymbolicDisplay(toMathDisplay(anti))}`,
          latex: `F(${v}) = ${toLatexSafe(anti)}`,
        },
        {
          step: 2,
          title: 'Evaluate Boundary Limits',
          rule: 'Improper Integral Limit Definition',
          explanation: `Evaluate F(${toMathDisplay(bRaw)}) − F(${toMathDisplay(aRaw)}) via limits.`,
          expression: finalDisp,
          latex: finalTex,
        },
      ],
      concepts: [{ label: 'Improper Integrals', category: 'calculus' }],
      graph: makeGraph(),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_limit' || opId === 'fn_limit_left' || opId === 'fn_limit_right' || opId === 'fn_limit_inf') {
    const dir = opId === 'fn_limit_left' ? 'left' : opId === 'fn_limit_right' ? 'right' : 'both';
    const point = opId === 'fn_limit_inf' ? (params.direction || 'oo') : normalizeEvalArg(params.point || '0');
    const effDir = opId === 'fn_limit_inf' ? (point.startsWith('-') ? 'right' : 'left') : dir;
    const parsedLim = parseLimitCall(`Limit(${body}, ${v}, ${point}${effDir !== 'both' ? `, ${effDir}` : ''})`);
    if (!parsedLim) {
      throw new MathEngineError(`Could not parse limit for ${def.displaySignature} at ${point}.`, 'INVALID_LIMIT');
    }
    const limRes = solveLimitDetailed(parsedLim);
    const ptTex = toLatexSafe(point);
    const dirTex = opId === 'fn_limit_left' ? '^-' : opId === 'fn_limit_right' ? '^+' : '';
    const limLatex = `\\lim_{${v} \\to ${ptTex}${dirTex}} ${def.latexBody}`;
    const limDisp = `lim(${v} → ${toMathDisplay(point)}${opId === 'fn_limit_left' ? '⁻' : opId === 'fn_limit_right' ? '⁺' : ''}) ${def.displayBody}`;
    return buildResultEnvelope({
      raw: `Limit(${body}, ${v}, ${point}${dir !== 'both' ? `, ${dir}` : ''})`,
      def,
      opId,
      label: opId === 'fn_limit_left' ? 'Left-Hand Limit' : opId === 'fn_limit_right' ? 'Right-Hand Limit' : opId === 'fn_limit_inf' ? 'Limit at Infinity' : 'Limit at a Point',
      parsedExpr: limDisp,
      displayExpr: limDisp,
      latexExpr: limLatex,
      finalAnswer: limRes.value.plain,
      finalDisplay: limRes.value.display,
      finalLatex: limRes.value.latex,
      isExact: limRes.value.isExact,
      steps: limRes.steps.length ? limRes.steps : [
        { step: 1, title: 'Evaluate Limit', rule: limRes.solvingMethod, explanation: limRes.verificationText, expression: limRes.value.display, latex: limRes.value.latex },
      ],
      concepts: limRes.concepts.length ? limRes.concepts : [{ label: 'Limits', category: 'calculus' }],
      warnings: limRes.warnings,
      verification: limRes.verificationText,
      graph: makeGraph(),
      startedAt,
      cfg,
    });
  }

  // --- C. FUNCTION ANALYSIS ---
  if (opId.startsWith('fn_') && [
    'fn_domain', 'fn_range', 'fn_roots', 'fn_critical', 'fn_local_extrema',
    'fn_global_extrema', 'fn_inflection', 'fn_increasing', 'fn_decreasing',
    'fn_concavity', 'fn_continuity', 'fn_asymptotes', 'fn_periodicity',
    'fn_parity', 'fn_boundedness', 'fn_monotonicity',
  ].includes(opId)) {
    const report = analyzeFunction(body, { xMin, xMax, variable: v, precision: cfg.decimalPrecision });
    let ansDisp = '';
    let ansTex = '';
    let detail = '';

    switch (opId) {
      case 'fn_domain':
        ansDisp = report.domain.display;
        ansTex = toLatexSafe(report.domain.display);
        detail = report.domain.restrictions.join('; ') || `Method: ${report.domain.method}`;
        break;
      case 'fn_range':
        ansDisp = report.range.display;
        ansTex = toLatexSafe(report.range.display);
        detail = report.range.note;
        break;
      case 'fn_roots':
        ansDisp = report.roots.length ? report.roots.map((r) => `${v} = ${r.exactLabel || r.approxLabel || fmtNum(r.x, cfg.decimalPrecision)}`).join(', ') : 'None found in analysis range';
        ansTex = report.roots.length ? report.roots.map((r) => `${v} = ${fmtNum(r.x, cfg.decimalPrecision)}`).join(',\\; ') : '\\text{None found}';
        detail = report.yIntercept ? `y-intercept: (0, ${fmtNum(report.yIntercept.y, cfg.decimalPrecision)})` : 'No y-intercept at x = 0.';
        break;
      case 'fn_critical':
        ansDisp = report.criticalPoints.length ? report.criticalPoints.map((p) => `(${fmtNum(p.x, 3)}, ${fmtNum(p.y, 3)})`).join(', ') : 'None found';
        ansTex = report.criticalPoints.length ? report.criticalPoints.map((p) => `(${fmtNum(p.x, 3)},\\; ${fmtNum(p.y, 3)})`).join(',\\; ') : '\\text{None found}';
        detail = `f'(${v}) = ${polishSymbolicDisplay(toMathDisplay(report.derivative1))}`;
        break;
      case 'fn_local_extrema':
        ansDisp = report.localExtrema.length ? report.localExtrema.map((p) => `${p.kind}: (${fmtNum(p.x, 3)}, ${fmtNum(p.y, 3)})`).join(' ; ') : 'No local extrema found';
        ansTex = ansDisp.includes('No local') ? '\\text{No local extrema}' : report.localExtrema.map((p) => `\\text{${p.kind}}: (${fmtNum(p.x, 3)}, ${fmtNum(p.y, 3)})`).join(',\\; ');
        detail = 'Classified via sign change of f′ and second derivative test.';
        break;
      case 'fn_global_extrema': {
        const parts: string[] = [];
        if (report.globalMax) parts.push(`Global Max: (${fmtNum(report.globalMax.x, 3)}, ${fmtNum(report.globalMax.y, 3)})`);
        if (report.globalMin) parts.push(`Global Min: (${fmtNum(report.globalMin.x, 3)}, ${fmtNum(report.globalMin.y, 3)})`);
        ansDisp = parts.length ? parts.join(' ; ') : 'Unbounded or none in interval';
        ansTex = parts.length ? parts.join(',\\; ') : '\\text{Unbounded}';
        detail = `Evaluated over [${xMin}, ${xMax}].`;
        break;
      }
      case 'fn_inflection':
        ansDisp = report.inflectionPoints.length ? report.inflectionPoints.map((p) => `(${fmtNum(p.x, 3)}, ${fmtNum(p.y, 3)})`).join(', ') : 'None found';
        ansTex = report.inflectionPoints.length ? report.inflectionPoints.map((p) => `(${fmtNum(p.x, 3)},\\; ${fmtNum(p.y, 3)})`).join(',\\; ') : '\\text{None found}';
        detail = `f''(${v}) = ${polishSymbolicDisplay(toMathDisplay(report.derivative2))}`;
        break;
      case 'fn_increasing':
        ansDisp = report.increasingIntervals.length ? formatIntervalsList(report.increasingIntervals, 3) : 'Never increasing in range';
        ansTex = toLatexSafe(ansDisp);
        detail = 'Intervals where f′(x) > 0.';
        break;
      case 'fn_decreasing':
        ansDisp = report.decreasingIntervals.length ? formatIntervalsList(report.decreasingIntervals, 3) : 'Never decreasing in range';
        ansTex = toLatexSafe(ansDisp);
        detail = 'Intervals where f′(x) < 0.';
        break;
      case 'fn_concavity': {
        const up = report.concaveUpIntervals.length ? formatIntervalsList(report.concaveUpIntervals, 3) : 'None';
        const dn = report.concaveDownIntervals.length ? formatIntervalsList(report.concaveDownIntervals, 3) : 'None';
        ansDisp = `Concave up: ${up}  |  Concave down: ${dn}`;
        ansTex = `\\text{Up: } ${toLatexSafe(up)} \\; | \\; \\text{Down: } ${toLatexSafe(dn)}`;
        detail = 'Determined from sign of f″(x).';
        break;
      }
      case 'fn_continuity':
        ansDisp = report.discontinuities.length
          ? report.discontinuities.map((d) => `${v} = ${fmtNum(d.x, 3)} (${d.kind})`).join(', ')
          : report.continuitySummary || 'Continuous on its domain';
        ansTex = report.discontinuities.length
          ? report.discontinuities.map((d) => `${v}=${fmtNum(d.x, 3)}\\text{ (${d.kind})}`).join(',\\; ')
          : `\\text{${report.continuitySummary || 'Continuous on domain'}}`;
        detail = report.continuitySummary;
        break;
      case 'fn_asymptotes':
        ansDisp = report.asymptotes.length
          ? report.asymptotes.map((a) => `${a.kind}: ${a.equation}`).join(' ; ')
          : 'No asymptotes detected';
        ansTex = report.asymptotes.length
          ? report.asymptotes.map((a) => `\\text{${a.kind}: } ${toLatexSafe(a.equation)}`).join(',\\; ')
          : '\\text{None detected}';
        detail = `End behavior: +∞ → ${report.endBehavior.plusInf}, −∞ → ${report.endBehavior.minusInf}`;
        break;
      case 'fn_periodicity':
        ansDisp = report.periodicity.isPeriodic && report.periodicity.period !== null
          ? `Periodic (T ≈ ${fmtNum(report.periodicity.period, 4)})`
          : 'Not periodic';
        ansTex = report.periodicity.isPeriodic && report.periodicity.period !== null
          ? `\\text{Periodic, } T \\approx ${fmtNum(report.periodicity.period, 4)}`
          : '\\text{Not periodic}';
        detail = report.periodicity.note;
        break;
      case 'fn_parity':
        ansDisp = report.parity === 'even' ? 'Even (f(−x) = f(x))' : report.parity === 'odd' ? 'Odd (f(−x) = −f(x))' : 'Neither even nor odd';
        ansTex = report.parity === 'even' ? '\\text{Even: } f(-x)=f(x)' : report.parity === 'odd' ? '\\text{Odd: } f(-x)=-f(x)' : '\\text{Neither}';
        detail = report.parity === 'even' ? 'Symmetric about the y-axis.' : report.parity === 'odd' ? 'Symmetric about the origin.' : 'No even/odd symmetry.';
        break;
      case 'fn_boundedness': {
        const hasLow = report.range.min !== null;
        const hasHigh = report.range.max !== null;
        ansDisp = hasLow && hasHigh ? `Bounded (${report.range.display})` : hasLow ? `Bounded below (min ≈ ${fmtNum(report.range.min!, 3)})` : hasHigh ? `Bounded above (max ≈ ${fmtNum(report.range.max!, 3)})` : 'Unbounded';
        ansTex = `\\text{${ansDisp.replace(/≈/g, 'approx')}}`;
        detail = report.range.note;
        break;
      }
      case 'fn_monotonicity': {
        const inc = report.increasingIntervals.length ? formatIntervalsList(report.increasingIntervals, 3) : 'None';
        const dec = report.decreasingIntervals.length ? formatIntervalsList(report.decreasingIntervals, 3) : 'None';
        ansDisp = `↗ ${inc}  |  ↘ ${dec}`;
        ansTex = `\\nearrow ${toLatexSafe(inc)} \\; | \\; \\searrow ${toLatexSafe(dec)}`;
        detail = 'Monotonicity intervals derived from the sign of f′(x).';
        break;
      }
    }

    return buildResultEnvelope({
      raw: `${label}(${def.displaySignature})`,
      def,
      opId,
      label,
      parsedExpr: `${label} of ${def.displaySignature}`,
      displayExpr: `${def.displaySignature} = ${def.displayBody}`,
      latexExpr: formatFunctionDefLatex(def),
      finalAnswer: ansDisp,
      finalDisplay: ansDisp,
      finalLatex: ansTex,
      isExact: false,
      steps: [
        {
          step: 1,
          title: label,
          rule: 'Function Analysis Engine',
          explanation: detail,
          expression: ansDisp,
          latex: ansTex,
        },
      ],
      concepts: [{ label: 'Function Analysis', category: 'calculus' }],
      graph: makeGraph(),
      startedAt,
      cfg,
    });
  }

  // --- D. POWER SERIES ---
  if (opId === 'fn_maclaurin' || opId === 'fn_taylor' || opId === 'fn_taylor_poly' || opId === 'fn_maclaurin_poly') {
    const isMac = opId === 'fn_maclaurin' || opId === 'fn_maclaurin_poly';
    const isPoly = opId === 'fn_taylor_poly' || opId === 'fn_maclaurin_poly';
    const centerRaw = isMac ? '0' : normalizeEvalArg(params.center || '0');
    const centerNum = safeEvalNumeric(centerRaw, {}, cfg.angleMode);
    if (centerNum === null) throw new MathEngineError('Expansion center must be a valid number.', 'INVALID_CENTER');
    const order = Math.max(1, Math.min(10, Math.floor(Number(params.order || (isPoly ? 4 : 5)))));
    const exp = computeTaylorExpansion(body, v, centerNum, centerRaw, order);
    const suffixDisp = isPoly ? '' : ` + O(${centerNum === 0 ? v : `(${v} − ${centerRaw})`}^${order + 1})`;
    const suffixTex = isPoly ? '' : ` + O\\!\\left(${centerNum === 0 ? v : `(${v}-${toLatexSafe(centerRaw)})`}^{${order + 1}}\\right)`;
    return buildResultEnvelope({
      raw: `${label}(${def.displaySignature})`,
      def,
      opId,
      label,
      parsedExpr: `${label} at ${v}=${centerRaw}, order ${order}`,
      displayExpr: `${def.displaySignature} around ${v} = ${centerRaw} (degree ${order})`,
      latexExpr: `${def.latexSignature} \\text{ at } ${v}=${toLatexSafe(centerRaw)}`,
      finalAnswer: exp.expr,
      finalDisplay: exp.display + suffixDisp,
      finalLatex: exp.latex + suffixTex,
      isExact: true,
      steps: [
        {
          step: 1,
          title: `Compute Derivatives at ${v} = ${centerRaw}`,
          rule: isMac ? 'Maclaurin Formula: ∑ f⁽ᵏ⁾(0)/k! · xᵏ' : 'Taylor Formula: ∑ f⁽ᵏ⁾(a)/k! · (x − a)ᵏ',
          explanation: `Evaluated derivatives up to order ${order} at center ${v} = ${centerRaw}.`,
          expression: exp.display + suffixDisp,
          latex: exp.latex + suffixTex,
        },
      ],
      concepts: [{ label: isMac ? 'Maclaurin Series' : 'Taylor Series', category: 'sequences' }],
      graph: makeGraph([{ expr: exp.expr, label: `${isMac ? 'M' : 'P'}${order}(${v})`, dash: 'dash' }]),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_roc' || opId === 'fn_ioc') {
    const centerRaw = normalizeEvalArg(params.center || '0');
    const centerNum = safeEvalNumeric(centerRaw, {}, cfg.angleMode);
    if (centerNum === null) throw new MathEngineError('Series center must be a valid number.', 'INVALID_CENTER');
    const conv = analyzePowerSeriesConvergence(body, v, centerNum, centerRaw);
    const isIoc = opId === 'fn_ioc';
    const ansDisp = isIoc ? `R = ${conv.radius},  I = ${conv.interval}` : `R = ${conv.radius}`;
    const ansTex = isIoc ? `R = ${conv.radiusLatex},\\quad I = ${conv.intervalLatex}` : `R = ${conv.radiusLatex}`;
    return buildResultEnvelope({
      raw: `${label}(${def.displaySignature})`,
      def,
      opId,
      label,
      parsedExpr: `${label} centered at ${v} = ${centerRaw}`,
      displayExpr: `Power series of ${def.displaySignature} around ${v} = ${centerRaw}`,
      latexExpr: `${formatFunctionDefLatex(def)} \\text{ centered at } ${v} = ${toLatexSafe(centerRaw)}`,
      finalAnswer: isIoc ? conv.interval : conv.radius,
      finalDisplay: ansDisp,
      finalLatex: ansTex,
      isExact: !conv.radius.startsWith('≈') && conv.radius !== 'Cannot determine',
      steps: [
        {
          step: 1,
          title: 'Determine Radius of Convergence R',
          rule: conv.method,
          explanation: `Applied convergence test to power series of ${def.displayBody} centered at ${v} = ${centerRaw}.`,
          expression: `R = ${conv.radius}`,
          latex: `R = ${conv.radiusLatex}`,
        },
        ...(isIoc
          ? [
              {
                step: 2,
                title: 'Test Left & Right Endpoints Separately',
                rule: 'Endpoint Convergence Check',
                explanation: `${conv.leftCheck} ${conv.rightCheck}`,
                expression: `I = ${conv.interval}`,
                latex: `I = ${conv.intervalLatex}`,
              },
            ]
          : []),
      ],
      concepts: [{ label: 'Power Series Convergence', category: 'sequences' }],
      warnings: conv.note ? [conv.note] : [],
      graph: makeGraph(),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_series_remainder') {
    const centerRaw = normalizeEvalArg(params.center || '0');
    const centerNum = safeEvalNumeric(centerRaw, {}, cfg.angleMode);
    const order = Math.max(1, Math.min(10, Math.floor(Number(params.order || 4))));
    const ptRaw = normalizeEvalArg(params.point || '0.5');
    const ptNum = safeEvalNumeric(ptRaw, {}, cfg.angleMode);
    if (centerNum === null || ptNum === null) {
      throw new MathEngineError('Center a and point x must be valid numbers.', 'INVALID_PARAMS');
    }
    const exp = computeTaylorExpansion(body, v, centerNum, centerRaw, order);
    const fVal = safeEvalNumeric(body, { [v]: ptNum }, cfg.angleMode);
    const pVal = safeEvalNumeric(exp.expr, { [v]: ptNum }, cfg.angleMode);
    if (fVal === null || pVal === null) {
      throw new MathEngineError(`Could not evaluate function or polynomial at ${v} = ${ptRaw}.`, 'EVAL_ERROR');
    }
    const err = Math.abs(fVal - pVal);
    const errStr = err.toExponential(4);
    return buildResultEnvelope({
      raw: `Remainder(${def.displaySignature}, n=${order}, x=${ptRaw})`,
      def,
      opId,
      label: 'Series Remainder / Error Estimate',
      parsedExpr: `|f(${ptRaw}) - P_${order}(${ptRaw})|`,
      displayExpr: `|R_${order}(${ptRaw})| = |${def.funcName}(${ptRaw}) − P_${order}(${ptRaw})|`,
      latexExpr: `|R_{${order}}(${toLatexSafe(ptRaw)})| = |f(${toLatexSafe(ptRaw)}) - P_{${order}}(${toLatexSafe(ptRaw)})|`,
      finalAnswer: errStr,
      finalDisplay: `|R_${order}(${ptRaw})| ≈ ${errStr}`,
      finalLatex: `|R_{${order}}(${toLatexSafe(ptRaw)})| \\approx ${errStr}`,
      isExact: false,
      steps: [
        {
          step: 1,
          title: `Build P_${order}(${v}) around ${centerRaw}`,
          rule: 'Taylor Polynomial',
          explanation: `P_${order}(${ptRaw}) ≈ ${fmtNum(pVal, 8)}, while f(${ptRaw}) ≈ ${fmtNum(fVal, 8)}.`,
          expression: `P_${order}(${v}) = ${exp.display}`,
          latex: `P_{${order}}(${v}) = ${exp.latex}`,
        },
        {
          step: 2,
          title: 'Compute Truncation Error',
          rule: 'Remainder |f(x) − Pₙ(x)|',
          explanation: `Actual truncation error at ${v} = ${ptRaw}.`,
          expression: `|R_${order}(${ptRaw})| ≈ ${errStr}`,
          latex: `|R_{${order}}(${toLatexSafe(ptRaw)})| \\approx ${errStr}`,
        },
      ],
      concepts: [{ label: 'Taylor Remainder', category: 'sequences' }],
      graph: makeGraph([{ expr: exp.expr, label: `P${order}(${v})`, dash: 'dash' }]),
      startedAt,
      cfg,
    });
  }

  // --- E. ADVANCED OPERATIONS ---
  if (opId === 'fn_laplace' || opId === 'fn_inv_laplace' || opId === 'fn_fourier') {
    const cmd =
      opId === 'fn_laplace'
        ? `Laplace(${body}, ${v}, s)`
        : opId === 'fn_inv_laplace'
        ? `InverseLaplace(${body}, ${v}, t)`
        : `Fourier(${body}, ${v}, w)`;
    const res = solveTransform(cmd);
    return buildResultEnvelope({
      raw: cmd,
      def,
      opId,
      label: res.problemTypeLabel,
      parsedExpr: cmd,
      displayExpr: opId === 'fn_laplace' ? `ℒ{${def.displayBody}}` : opId === 'fn_inv_laplace' ? `ℒ⁻¹{${def.displayBody}}` : `ℱ{${def.displayBody}}`,
      latexExpr: opId === 'fn_laplace' ? `\\mathcal{L}\\{${def.latexBody}\\}` : opId === 'fn_inv_laplace' ? `\\mathcal{L}^{-1}\\{${def.latexBody}\\}` : `\\mathcal{F}\\{${def.latexBody}\\}`,
      finalAnswer: res.finalAnswer,
      finalDisplay: res.finalDisplay,
      finalLatex: res.finalLatex,
      isExact: res.isExact,
      steps: res.steps,
      concepts: res.concepts,
      warnings: res.warnings,
      verification: res.verification,
      graph: null,
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_num_diff') {
    const ptRaw = normalizeEvalArg(params.point || '2');
    const ptNum = safeEvalNumeric(ptRaw, {}, cfg.angleMode);
    if (ptNum === null) throw new MathEngineError('Point x₀ must be numeric.', 'INVALID_POINT');
    const fn = compileSafeFn(body, v);
    if (!fn) throw new MathEngineError('Could not compile function.', 'INVALID_EXPR');
    const h = Math.max(1e-6, Math.abs(ptNum) * 1e-6);
    const yp = fn.eval(ptNum + h);
    const ym = fn.eval(ptNum - h);
    if (!Number.isFinite(yp) || !Number.isFinite(ym)) {
      throw new MathEngineError(`Function is undefined near ${v} = ${ptRaw}.`, 'DOMAIN_ERROR');
    }
    const deriv = (yp - ym) / (2 * h);
    const dStr = String(Number(deriv.toPrecision(Math.max(5, cfg.decimalPrecision))));
    return buildResultEnvelope({
      raw: `numdiff(${def.displaySignature}, ${ptRaw})`,
      def,
      opId,
      label: 'Numerical Differentiation',
      parsedExpr: `f'(${ptRaw}) via central difference`,
      displayExpr: `f'(${ptRaw}) ≈ [f(x₀+h) − f(x₀−h)] / (2h)`,
      latexExpr: `f'(${toLatexSafe(ptRaw)}) \\approx \\frac{f(x_0+h)-f(x_0-h)}{2h}`,
      finalAnswer: dStr,
      finalDisplay: `${def.funcName}'(${ptRaw}) ≈ ${dStr}`,
      finalLatex: `${def.funcName}'(${toLatexSafe(ptRaw)}) \\approx ${dStr}`,
      isExact: false,
      steps: [
        {
          step: 1,
          title: 'Central Finite Difference',
          rule: `h = ${h.toExponential(2)}`,
          explanation: `Evaluated (${def.funcName}(x₀+h) − ${def.funcName}(x₀−h)) / (2h) at x₀ = ${ptRaw}.`,
          expression: `${def.funcName}'(${ptRaw}) ≈ ${dStr}`,
          latex: `${def.funcName}'(${toLatexSafe(ptRaw)}) \\approx ${dStr}`,
        },
      ],
      concepts: [{ label: 'Numerical Differentiation', category: 'calculus' }],
      graph: makeGraph(),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_num_root') {
    const x0 = safeEvalNumeric(normalizeEvalArg(params.x0 || '1'), {}, cfg.angleMode);
    if (x0 === null) throw new MathEngineError('Initial guess x₀ must be numeric.', 'INVALID_GUESS');
    const exprX = v === 'x' ? body : body.replace(new RegExp(`\\b${v}\\b`, 'g'), 'x');
    const res = rootNewton(exprX, x0);
    const rStr = String(Number(res.root.toPrecision(Math.max(6, cfg.decimalPrecision))));
    return buildResultEnvelope({
      raw: `newton(${def.displaySignature}, x0=${x0})`,
      def,
      opId,
      label: 'Numerical Root (Newton-Raphson)',
      parsedExpr: `Newton(${body}, x0=${x0})`,
      displayExpr: `Solve ${def.displayBody} = 0 near ${v}₀ = ${x0}`,
      latexExpr: `${def.latexBody} = 0, \\; ${v}_0 = ${x0}`,
      finalAnswer: rStr,
      finalDisplay: `${v} ≈ ${rStr}`,
      finalLatex: `${v} \\approx ${rStr}`,
      isExact: false,
      steps: [
        {
          step: 1,
          title: 'Newton-Raphson Iteration',
          rule: 'xₙ₊₁ = xₙ − f(xₙ)/f′(xₙ)',
          explanation: `${res.converged ? 'Converged' : 'Did not fully converge'} in ${res.iterations} iterations; |f(r)| ≈ ${Math.abs(res.fRoot).toExponential(2)}.`,
          expression: `${v} ≈ ${rStr}`,
          latex: `${v} \\approx ${rStr}`,
        },
      ],
      concepts: [{ label: 'Newton-Raphson Method', category: 'calculus' }],
      warnings: res.converged ? [] : ['Newton-Raphson did not converge to tolerance; try a different initial guess.'],
      graph: makeGraph(undefined, [{ x: res.root, y: res.fRoot, label: `root ≈ ${fmtNum(res.root, 4)}`, kind: 'root' }]),
      startedAt,
      cfg,
    });
  }

  if (opId === 'fn_optimize') {
    const a = safeEvalNumeric(normalizeEvalArg(params.a || '0.1'), {}, cfg.angleMode);
    const b = safeEvalNumeric(normalizeEvalArg(params.b || '5'), {}, cfg.angleMode);
    const mode: 'min' | 'max' = params.mode === 'max' ? 'max' : 'min';
    if (a === null || b === null) throw new MathEngineError('Optimization bounds a and b must be numeric.', 'INVALID_BOUNDS');
    const exprX = v === 'x' ? body : body.replace(new RegExp(`\\b${v}\\b`, 'g'), 'x');
    const res = goldenSectionOptimize(exprX, a, b, mode);
    const xStr = String(Number(res.xOpt.toPrecision(Math.max(5, cfg.decimalPrecision))));
    const yStr = String(Number(res.fOpt.toPrecision(Math.max(5, cfg.decimalPrecision))));
    return buildResultEnvelope({
      raw: `optimize(${def.displaySignature}, [${a}, ${b}], ${mode})`,
      def,
      opId,
      label: mode === 'min' ? 'Optimization (Minimum)' : 'Optimization (Maximum)',
      parsedExpr: `${mode} ${body} on [${a}, ${b}]`,
      displayExpr: `${mode === 'min' ? 'Minimize' : 'Maximize'} ${def.displayBody} on [${a}, ${b}]`,
      latexExpr: `\\${mode}_{${v} \\in [${a}, ${b}]} ${def.latexBody}`,
      finalAnswer: `(${xStr}, ${yStr})`,
      finalDisplay: `${v}* ≈ ${xStr},  f(${v}*) ≈ ${yStr}`,
      finalLatex: `${v}^* \\approx ${xStr},\\quad f(${v}^*) \\approx ${yStr}`,
      isExact: false,
      steps: [
        {
          step: 1,
          title: 'Golden-Section Search',
          rule: '1D Unimodal Optimization',
          explanation: `Converged in ${res.iterations} iterations on [${Math.min(a, b)}, ${Math.max(a, b)}].`,
          expression: `${v}* ≈ ${xStr}, f(${v}*) ≈ ${yStr}`,
          latex: `${v}^* \\approx ${xStr},\\; f(${v}^*) \\approx ${yStr}`,
        },
      ],
      concepts: [{ label: 'Optimization', category: 'calculus' }],
      graph: makeGraph(undefined, [{ x: res.xOpt, y: res.fOpt, label: `${mode} ≈ (${fmtNum(res.xOpt, 3)}, ${fmtNum(res.fOpt, 3)})`, kind: 'extrema' }]),
      startedAt,
      cfg,
    });
  }

  // Default fallback to displaying the definition
  return executeFunctionOperation(def, 'fn_eval_def', params, settings, options);
}

/**
 * Resolves nested/standalone function calls inside a target expression using stored definitions.
 * E.g. given `f(x)=x^2, g(x)=x+1`: `f(g(2))` -> `((2+1)^2)`.
 */
function expandDefinedCalls(expr: string, map: Record<string, ParsedFunctionDefinition>, depth = 0): string {
  if (depth > 8) return expr;
  let out = '';
  let i = 0;
  while (i < expr.length) {
    const rest = expr.slice(i);
    const m = rest.match(/^([A-Za-z][A-Za-z0-9_]*)\s*\(/);
    if (m && map[m[1]] && (i === 0 || !/[A-Za-z0-9_]/.test(expr[i - 1]))) {
      const def = map[m[1]];
      const openIdx = i + m[0].length - 1;
      const closeIdx = findMatchingParen(expr, openIdx);
      if (closeIdx !== -1) {
        const inner = expr.slice(openIdx + 1, closeIdx);
        const args = splitTopLevelBy(inner, [',']).map((a) => expandDefinedCalls(a.trim(), map, depth + 1));
        if (args.length === def.params.length) {
          const substituted = substituteParams(def.normalizedBody, def.params, args);
          out += `(${substituted})`;
          i = closeIdx + 1;
          continue;
        }
      }
    }
    out += expr[i];
    i++;
  }
  return out;
}

export function solveFunctionContext(
  rawInput: string,
  settings: Partial<AppSettings> = {},
  existingContext: Record<string, ParsedFunctionDefinition> = {},
  options: { includeGraph?: boolean; xMin?: number; xMax?: number } = {}
): { result: MathResult; definedFunctions: Record<string, ParsedFunctionDefinition> } {
  const startedAt = performance.now();
  const cfg: AppSettings = { ...DEFAULT_SETTINGS, ...settings };
  const updatedContext: Record<string, ParsedFunctionDefinition> = { ...existingContext };

  // Case 1: Pure single function definition
  const singleDef = parseFunctionDefinition(rawInput);
  if (singleDef) {
    updatedContext[singleDef.funcName] = singleDef;
    const res = executeFunctionOperation(singleDef, 'fn_eval_def', {}, cfg, options);
    return { result: res, definedFunctions: updatedContext };
  }

  // Case 2: Multi-statement context (e.g. f(x)=e^x/x; f(2))
  const ctxInput = parseFunctionContextInput(rawInput);
  if (ctxInput) {
    for (const def of ctxInput.definitions) {
      updatedContext[def.funcName] = def;
    }
    const lastDef = ctxInput.definitions[ctxInput.definitions.length - 1];
    if (!ctxInput.targetExpr) {
      const res = executeFunctionOperation(lastDef, 'fn_eval_def', {}, cfg, options);
      return { result: res, definedFunctions: updatedContext };
    }
    // Evaluate targetExpr using updatedContext
    const call = parseFunctionCall(ctxInput.targetExpr);
    if (call && updatedContext[call.funcName]) {
      const targetDef = updatedContext[call.funcName];
      const expandedArgs = call.args.map((a) => expandDefinedCalls(a, updatedContext));
      const res = executeFunctionOperation(targetDef, 'fn_eval_point', { point: expandedArgs.join(', ') }, cfg, options);
      res.original_expression = rawInput.trim();
      res.steps = [
        ...ctxInput.definitions.map((d, idx) => ({
          step: idx + 1,
          title: `Define ${d.displaySignature}`,
          rule: 'Context Definition',
          explanation: `Stored ${d.displaySignature} = ${d.displayBody} in calculation context.`,
          expression: `${d.displaySignature} = ${d.displayBody}`,
          latex: formatFunctionDefLatex(d),
        })),
        ...res.steps.map((s, idx) => ({ ...s, step: ctxInput.definitions.length + idx + 1 })),
      ];
      res.trace = buildCalculationTraceFromResult(res);
      return { result: res, definedFunctions: updatedContext };
    }

    // General target expression involving defined functions (e.g. f(2) + g(3))
    const expanded = expandDefinedCalls(ctxInput.targetExpr, updatedContext);
    const numVal = safeEvalNumeric(expanded, {}, cfg.angleMode);
    const sym = simplifySymbolic(expanded);
    const approxStr = numVal !== null ? String(Number(numVal.toPrecision(Math.max(4, cfg.decimalPrecision)))) : undefined;
    const isExact = Boolean(sym && !/^-?\d+\.\d+/.test(sym));
    const displayExpr = polishSymbolicDisplay(toMathDisplay(ctxInput.targetExpr));
    const latexExpr = toLatexSafe(ctxInput.targetExpr);
    const res = buildResultEnvelope({
      raw: rawInput.trim(),
      def: lastDef,
      opId: 'fn_eval_point',
      label: 'Function Evaluation',
      parsedExpr: expanded,
      displayExpr,
      latexExpr,
      finalAnswer: isExact ? sym : approxStr || sym,
      finalDisplay: `${displayExpr} = ${isExact ? polishSymbolicDisplay(toMathDisplay(sym)) : approxStr || sym}`,
      finalLatex: `${latexExpr} = ${isExact ? toLatexSafe(sym) : approxStr || sym}`,
      approx: isExact ? approxStr : undefined,
      isExact,
      steps: [
        ...ctxInput.definitions.map((d, idx) => ({
          step: idx + 1,
          title: `Define ${d.displaySignature}`,
          rule: 'Context Definition',
          explanation: `Stored ${d.displaySignature} = ${d.displayBody}.`,
          expression: `${d.displaySignature} = ${d.displayBody}`,
          latex: formatFunctionDefLatex(d),
        })),
        {
          step: ctxInput.definitions.length + 1,
          title: `Evaluate ${displayExpr}`,
          rule: 'Context Evaluation',
          explanation: `Substituted defined functions to obtain ${polishSymbolicDisplay(toMathDisplay(expanded))}.`,
          expression: isExact ? polishSymbolicDisplay(toMathDisplay(sym)) : approxStr || sym,
          latex: isExact ? toLatexSafe(sym) : approxStr || sym,
        },
      ],
      concepts: [{ label: 'Function Evaluation', category: 'algebra' }],
      graph: options.includeGraph && lastDef.isSingleVar ? buildFunction2DGraph([{ expr: lastDef.normalizedBody, label: lastDef.displaySignature }], { xMin: options.xMin ?? -10, xMax: options.xMax ?? 10 }) : null,
      startedAt,
      cfg,
    });
    return { result: res, definedFunctions: updatedContext };
  }

  // Case 3: Standalone function call against existing context (e.g. f(2))
  const call = parseFunctionCall(rawInput);
  if (call && existingContext[call.funcName]) {
    const targetDef = existingContext[call.funcName];
    const expandedArgs = call.args.map((a) => expandDefinedCalls(a, existingContext));
    const res = executeFunctionOperation(targetDef, 'fn_eval_point', { point: expandedArgs.join(', ') }, cfg, options);
    res.original_expression = rawInput.trim();
    res.trace = buildCalculationTraceFromResult(res);
    return { result: res, definedFunctions: updatedContext };
  }

  throw new MathEngineError(`Function definition or call could not be parsed: "${rawInput}".`, 'INVALID_FUNCTION_INPUT');
}
