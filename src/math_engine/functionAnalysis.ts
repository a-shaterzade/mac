import * as math from 'mathjs';
import { toLatexSafe, toMathDisplay } from './normalizer';
import { AnswerDisplayMode, fmtRadicalOrNum } from './symbolicFormat';
import {
  buildGlobalScanGrid,
  computeRecommendedViewport,
  evalPoly,
  excludePointsFromIntervals,
  extractPolynomialCoeffs,
  extractRational,
  formatPolyText,
  intersectIntervals,
  partitionIntervalsBySign,
  polyDegree,
  polyDeriv,
  polyDivMod,
  polyMul,
  polySub,
  RealInterval,
  recognizeAnalyticalRange,
  solvePolyInequality,
  solvePolynomialRealRoots,
  ViewportBounds,
} from './globalSolver';

export interface AnalysisInterval {
  from: number | null; // null = -∞
  to: number | null;   // null = +∞
  openFrom: boolean;
  openTo: boolean;
  label?: string;
}

export interface AnalysisPoint {
  x: number;
  y: number;
  exactLabel?: string;
  approxLabel: string;
  note?: string;
}

export interface AsymptoteItem {
  kind: 'vertical' | 'horizontal' | 'oblique';
  equation: string;
  latex: string;
  value?: number;     // x for vertical, y for horizontal
  slope?: number;     // for oblique y = mx + b
  intercept?: number; // for oblique
  note: string;
}

export interface DiscontinuityItem {
  x: number;
  kind: 'removable' | 'jump' | 'infinite';
  leftLimit: string;
  rightLimit: string;
  note: string;
}

export type FeatureCategory =
  | 'root'
  | 'intercept'
  | 'extrema'
  | 'critical'
  | 'inflection'
  | 'stationary'
  | 'nondiff'
  | 'asymptote'
  | 'discontinuity'
  | 'intersection'
  | 'tangent'
  | 'normal';

export interface AnalysisFeature {
  id: string;
  name: string;
  category: FeatureCategory;
  coordinates: string;
  equation: string;
  typeLabel: string;
  exactOrApprox: 'Exact' | 'Approximate' | 'Symbolic';
  note: string;
  color: string;
  plotX?: number;
  plotY?: number;
  xValue?: number;
  yValue?: number;
  slope?: number;
  intercept?: number;
}

export interface FunctionAnalysisReport {
  expression: string;
  displayExpression: string;
  valid: boolean;
  error?: string;
  variable: string;
  analysisScope: 'global' | 'window';
  xMin: number;
  xMax: number;
  polynomialDegree: number | null;
  derivative1: string;
  derivative1Latex: string;
  derivative2: string;
  derivative2Latex: string;
  domain: {
    display: string;
    intervals: AnalysisInterval[];
    restrictions: string[];
    removedPoints: number[];
    method: 'analytical' | 'hybrid' | 'numerical';
  };
  range: {
    display: string;
    min: number | null;
    max: number | null;
    minOpen: boolean;
    maxOpen: boolean;
    note: string;
    method: 'analytical' | 'hybrid' | 'numerical';
  };
  roots: AnalysisPoint[];
  repeatedRoots: number[];
  xIntercepts: AnalysisPoint[];
  yIntercept: AnalysisPoint | null;
  criticalPoints: AnalysisPoint[];
  localExtrema: Array<AnalysisPoint & { kind: 'local max' | 'local min' | 'global max' | 'global min' }>;
  globalMax: AnalysisPoint | null;
  globalMin: AnalysisPoint | null;
  stationaryPoints: AnalysisPoint[];
  nonDifferentiablePoints: AnalysisPoint[];
  inflectionPoints: AnalysisPoint[];
  increasingIntervals: AnalysisInterval[];
  decreasingIntervals: AnalysisInterval[];
  concaveUpIntervals: AnalysisInterval[];
  concaveDownIntervals: AnalysisInterval[];
  signPositiveIntervals: AnalysisInterval[];
  signNegativeIntervals: AnalysisInterval[];
  asymptotes: AsymptoteItem[];
  discontinuities: DiscontinuityItem[];
  limits: {
    plusInf: string;
    minusInf: string;
    zeroLeft: string;
    zeroRight: string;
  };
  endBehavior: {
    plusInf: string;
    minusInf: string;
    summary: string;
  };
  parity: 'even' | 'odd' | 'neither';
  periodicity: {
    isPeriodic: boolean;
    period: number | null;
    note: string;
  };
  continuitySummary: string;
  recommendedViewport: ViewportBounds;
  keyFeaturesViewport: ViewportBounds;
  features: AnalysisFeature[];
}

export interface FunctionMeasurements {
  valid: boolean;
  error?: string;
  a: number;
  b: number;
  x0: number;
  secondExpr?: string;
  arcLength: number | null;
  signedArea: number | null;
  absArea: number | null;
  areaBetween: number | null;
  volumeRevX: number | null;
  volumeRevY: number | null;
  surfaceRevX: number | null;
  fx0: number | null;
  slopeAtX0: number | null;
  tangentSlope: number | null;
  normalSlope: number | null;
  tangentEquation: string;
  normalEquation: string;
  methodNote: string;
  warnings: string[];
}

export interface CompiledScalarFn {
  eval: (val: number) => number;
  sanitized: string;
}

export function sanitizeForMathjs(raw: string): string {
  let s = raw.trim();
  // Strip leading y= or f(x)=
  s = s.replace(/^[a-zA-Z]\s*\(\s*[a-zA-Z]\s*\)\s*=\s*/, '');
  s = s.replace(/^y\s*=\s*/i, '');
  s = s.replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/').replace(/·/g, '*');
  s = s.replace(/π/g, 'pi').replace(/√/g, 'sqrt');
  // mathjs uses log(x) for natural log, log10(x) for base 10
  s = s.replace(/\bln\s*\(/g, 'log(');
  s = s.replace(/\barcsin\s*\(/g, 'asin(');
  s = s.replace(/\barccos\s*\(/g, 'acos(');
  s = s.replace(/\barctan\s*\(/g, 'atan(');
  return s;
}

export function compileSafeFn(rawExpr: string, varName = 'x'): CompiledScalarFn | null {
  try {
    const sanitized = sanitizeForMathjs(rawExpr);
    if (!sanitized) return null;
    // Block disallowed tokens
    if (/;\s*\w|\bconstructor\b|\b__proto__\b|\bprototype\b|\bwindow\b|\bdocument\b|\bprocess\b/i.test(sanitized)) {
      return null;
    }
    const compiled = math.compile(sanitized);
    const scope: Record<string, number> = {};
    const evalFn = (val: number): number => {
      if (!Number.isFinite(val)) return NaN;
      scope[varName] = val;
      try {
        const res = compiled.evaluate(scope);
        if (typeof res === 'number') {
          return Number.isFinite(res) ? res : NaN;
        }
        if (res && typeof res === 'object' && 're' in res && 'im' in res) {
          const c = res as { re: number; im: number };
          return Math.abs(c.im) < 1e-10 && Number.isFinite(c.re) ? c.re : NaN;
        }
        if (typeof res === 'boolean') return res ? 1 : 0;
        return NaN;
      } catch {
        return NaN;
      }
    };
    return { eval: evalFn, sanitized };
  } catch {
    return null;
  }
}

export function fmtNum(v: number, precision = 4): string {
  if (!Number.isFinite(v)) return v > 0 ? '+∞' : v < 0 ? '−∞' : 'undef';
  if (Math.abs(v) < 1e-10) return '0';
  if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
  const s = Number(v.toFixed(precision));
  return String(s);
}

export function formatInterval(iv: AnalysisInterval, precision = 3): string {
  const lBr = iv.openFrom || iv.from === null ? '(' : '[';
  const rBr = iv.openTo || iv.to === null ? ')' : ']';
  const l = iv.from === null ? '−∞' : fmtNum(iv.from, precision);
  const r = iv.to === null ? '+∞' : fmtNum(iv.to, precision);
  return `${lBr}${l}, ${r}${rBr}`;
}

export function formatIntervalsList(ivs: AnalysisInterval[], precision = 3): string {
  if (!ivs.length) return 'None';
  return ivs.map((iv) => formatInterval(iv, precision)).join(' ∪ ');
}

function numericDeriv1(f: (x: number) => number, x: number): number {
  const h = Math.max(1e-5, Math.abs(x) * 1e-5);
  const f1 = f(x + h);
  const f2 = f(x - h);
  if (Number.isFinite(f1) && Number.isFinite(f2)) {
    return (f1 - f2) / (2 * h);
  }
  if (Number.isFinite(f1) && Number.isFinite(f(x))) return (f1 - f(x)) / h;
  if (Number.isFinite(f2) && Number.isFinite(f(x))) return (f(x) - f2) / h;
  return NaN;
}

function numericDeriv2(f: (x: number) => number, x: number): number {
  const h = Math.max(1e-4, Math.abs(x) * 1e-4);
  const fp = f(x + h);
  const fc = f(x);
  const fm = f(x - h);
  if (!Number.isFinite(fp) || !Number.isFinite(fc) || !Number.isFinite(fm)) return NaN;
  return (fp - 2 * fc + fm) / (h * h);
}

function bisectRoot(f: (x: number) => number, a: number, b: number, maxIter = 60): number | null {
  let fa = f(a);
  let fb = f(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return null;
  if (Math.abs(fa) < 1e-11) return a;
  if (Math.abs(fb) < 1e-11) return b;
  if (fa * fb > 0) return null;
  let lo = a;
  let hi = b;
  for (let i = 0; i < maxIter; i++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (!Number.isFinite(fm)) return null;
    if (Math.abs(fm) < 1e-11 || Math.abs(hi - lo) < 1e-10) {
      return mid;
    }
    if (fa * fm <= 0) {
      hi = mid;
      fb = fm;
    } else {
      lo = mid;
      fa = fm;
    }
  }
  return (lo + hi) / 2;
}

function dedupeNumbers(nums: number[], tol = 1e-3): number[] {
  const sorted = nums.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  const out: number[] = [];
  for (const n of sorted) {
    if (!out.length || Math.abs(n - out[out.length - 1]) > tol) {
      out.push(Math.abs(n) < 1e-9 ? 0 : n);
    }
  }
  return out;
}

function safeSymbolicDerivative(sanitized: string, varName: string): { text: string; latex: string; fn: ((x: number) => number) | null } {
  try {
    const node = math.derivative(sanitized, varName);
    const simplified = math.simplify(node);
    const text = simplified.toString();
    const latex = toLatexSafe(text.replace(/\blog\(/g, 'ln('));
    const compiled = simplified.compile();
    const fn = (val: number) => {
      try {
        const res = compiled.evaluate({ [varName]: val });
        if (typeof res === 'number' && Number.isFinite(res)) return res;
        return NaN;
      } catch {
        return NaN;
      }
    };
    return { text: toMathDisplay(text.replace(/\s*\^\s*/g, '^').replace(/\s*-\s*/g, ' − ').replace(/\blog\(/g, 'ln(')), latex, fn };
  } catch {
    return { text: 'Numerical approximation', latex: '\\text{num.}', fn: null };
  }
}

function inspectRestrictions(sanitized: string, xMin: number, xMax: number): {
  restrictions: string[];
  singularCandidates: number[];
} {
  const restrictions: string[] = [];
  const singularCandidates: number[] = [];

  try {
    const node = math.parse(sanitized);
    node.traverse((n) => {
      if (n.type === 'OperatorNode' && (n as math.OperatorNode).fn === 'divide') {
        const args = (n as math.OperatorNode).args;
        if (args[1]) {
          const denomStr = args[1].toString();
          restrictions.push(`Denominator: ${toMathDisplay(denomStr)} ≠ 0`);
          const df = compileSafeFn(denomStr);
          if (df) {
            const N = 400;
            const step = (xMax - xMin) / N;
            for (let i = 0; i < N; i++) {
              const a = xMin + i * step;
              const b = a + step;
              const va = df.eval(a);
              const vb = df.eval(b);
              if (Number.isFinite(va) && Math.abs(va) < 1e-8) singularCandidates.push(a);
              else if (Number.isFinite(va) && Number.isFinite(vb) && va * vb <= 0) {
                const r = bisectRoot(df.eval, a, b);
                if (r !== null) singularCandidates.push(r);
              }
            }
          }
        }
      }
      if (n.type === 'FunctionNode') {
        const fnNode = n as math.FunctionNode;
        const name = fnNode.fn.name;
        const argStr = fnNode.args[0]?.toString() || '';
        if (name === 'sqrt' && argStr) {
          restrictions.push(`Radical: ${toMathDisplay(argStr)} ≥ 0`);
        } else if ((name === 'log' || name === 'log10' || name === 'log2') && argStr) {
          restrictions.push(`Logarithm: ${toMathDisplay(argStr)} > 0`);
          const af = compileSafeFn(argStr);
          if (af) {
            const N = 240;
            const step = (xMax - xMin) / N;
            for (let i = 0; i < N; i++) {
              const a = xMin + i * step;
              const b = a + step;
              const va = af.eval(a);
              const vb = af.eval(b);
              if (Number.isFinite(va) && Number.isFinite(vb) && va * vb <= 0) {
                const r = bisectRoot(af.eval, a, b);
                if (r !== null) singularCandidates.push(r);
              }
            }
          }
        } else if (name === 'tan' || name === 'sec') {
          restrictions.push(`Trig (${name}): cos(${toMathDisplay(argStr)}) ≠ 0`);
          const af = compileSafeFn(`cos(${argStr})`);
          if (af) {
            const N = 300;
            const step = (xMax - xMin) / N;
            for (let i = 0; i < N; i++) {
              const a = xMin + i * step;
              const b = a + step;
              const va = af.eval(a);
              const vb = af.eval(b);
              if (Number.isFinite(va) && Number.isFinite(vb) && va * vb <= 0) {
                const r = bisectRoot(af.eval, a, b);
                if (r !== null) singularCandidates.push(r);
              }
            }
          }
        } else if (name === 'cot' || name === 'csc') {
          restrictions.push(`Trig (${name}): sin(${toMathDisplay(argStr)}) ≠ 0`);
          const af = compileSafeFn(`sin(${argStr})`);
          if (af) {
            const N = 300;
            const step = (xMax - xMin) / N;
            for (let i = 0; i < N; i++) {
              const a = xMin + i * step;
              const b = a + step;
              const va = af.eval(a);
              const vb = af.eval(b);
              if (Number.isFinite(va) && Number.isFinite(vb) && va * vb <= 0) {
                const r = bisectRoot(af.eval, a, b);
                if (r !== null) singularCandidates.push(r);
              }
            }
          }
        } else if ((name === 'asin' || name === 'acos') && argStr) {
          restrictions.push(`Inverse Trig (${name}): −1 ≤ ${toMathDisplay(argStr)} ≤ 1`);
        }
      }
    });
  } catch {
    // ignore AST traversal failures
  }

  return {
    restrictions: Array.from(new Set(restrictions)),
    singularCandidates: dedupeNumbers(singularCandidates, 1e-2),
  };
}

function estimateOneSidedLimit(f: (x: number) => number, x0: number, dir: -1 | 1): { val: number; text: string } {
  const hs = [1e-2, 1e-3, 1e-4, 1e-5, 1e-6];
  const vals: number[] = [];
  for (const h of hs) {
    const v = f(x0 + dir * h);
    if (Number.isFinite(v)) vals.push(v);
  }
  if (!vals.length) return { val: NaN, text: 'undef' };
  const last = vals[vals.length - 1];
  const prev = vals.length >= 2 ? vals[vals.length - 2] : last;
  if (Math.abs(last) > 1e5 && Math.abs(last) > Math.abs(prev) * 1.8) {
    return { val: last > 0 ? Infinity : -Infinity, text: last > 0 ? '+∞' : '−∞' };
  }
  if (Math.abs(last - prev) < 1e-2 * Math.max(1, Math.abs(last))) {
    return { val: Math.abs(last) < 1e-6 ? 0 : last, text: fmtNum(last, 4) };
  }
  if (Math.abs(last) > 1e3) {
    return { val: last > 0 ? Infinity : -Infinity, text: last > 0 ? '+∞' : '−∞' };
  }
  return { val: last, text: fmtNum(last, 3) };
}

function estimateInfinityLimit(f: (x: number) => number, sign: -1 | 1): { val: number; text: string } {
  const xs = [100, 1000, 10000, 100000].map((v) => sign * v);
  const vals = xs.map((x) => f(x));
  const finite = vals.filter((v) => Number.isFinite(v));
  if (finite.length < 2) return { val: NaN, text: 'undef / DNE' };
  const a = finite[finite.length - 2];
  const b = finite[finite.length - 1];
  if (Math.abs(b) > 1e4 && Math.abs(b) > Math.abs(a) * 1.5) {
    return { val: b > 0 ? Infinity : -Infinity, text: b > 0 ? '+∞' : '−∞' };
  }
  if (Math.abs(b - a) < 5e-3 * Math.max(1, Math.abs(b))) {
    return { val: Math.abs(b) < 1e-5 ? 0 : b, text: fmtNum(b, 4) };
  }
  // Check oscillation
  const osc = finite.map((v) => Math.sign(v));
  if (new Set(osc).size > 1 && Math.max(...finite.map(Math.abs)) < 1e3) {
    return { val: NaN, text: 'oscillates (DNE)' };
  }
  return { val: b > 0 ? Infinity : -Infinity, text: b > 0 ? '+∞' : '−∞' };
}

function buildSignIntervals(
  xs: number[],
  evalFn: (x: number) => number,
  predicate: (v: number) => boolean
): AnalysisInterval[] {
  const ivs: AnalysisInterval[] = [];
  let start: number | null = null;
  let lastValid = false;
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i];
    const b = xs[i + 1];
    const mid = (a + b) / 2;
    const v = evalFn(mid);
    const ok = Number.isFinite(v) && predicate(v);
    if (ok && !lastValid) {
      start = a;
    } else if (!ok && lastValid && start !== null) {
      ivs.push({ from: start, to: a, openFrom: true, openTo: true });
      start = null;
    }
    lastValid = ok;
  }
  if (lastValid && start !== null) {
    ivs.push({ from: start, to: xs[xs.length - 1], openFrom: true, openTo: true });
  }
  return ivs;
}

function buildDomainIntervals(xs: number[], f: (x: number) => number, removedPoints: number[]): AnalysisInterval[] {
  const ivs: AnalysisInterval[] = [];
  const cuts = dedupeNumbers(removedPoints, 1e-3);
  let inInterval = false;
  let start: number | null = null;
  let openStart = false;
  const dx = xs.length > 1 ? Math.abs(xs[1] - xs[0]) : 0.05;

  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const y = f(x);
    const isRemoved = cuts.some((c) => Math.abs(c - x) < dx * 0.65);
    const valid = Number.isFinite(y) && !isRemoved;
    if (valid && !inInterval) {
      inInterval = true;
      start = i === 0 ? null : x;
      openStart = i > 0;
    } else if (!valid && inInterval) {
      ivs.push({ from: start, to: x, openFrom: openStart, openTo: true });
      inInterval = false;
      start = null;
    }
  }
  if (inInterval) {
    ivs.push({ from: start, to: null, openFrom: openStart, openTo: true });
  }
  if (!ivs.length && xs.length) {
    const anyValid = xs.some((x) => Number.isFinite(f(x)));
    if (anyValid) {
      return [{ from: null, to: null, openFrom: true, openTo: true }];
    }
  }
  return ivs;
}

function detectParity(f: (x: number) => number): 'even' | 'odd' | 'neither' {
  const testPts = [0.43, 0.91, 1.37, 2.13, 3.07, 4.19];
  let evenOk = true;
  let oddOk = true;
  let validCount = 0;
  for (const x of testPts) {
    const fp = f(x);
    const fm = f(-x);
    if (!Number.isFinite(fp) || !Number.isFinite(fm)) {
      if (Number.isFinite(fp) !== Number.isFinite(fm)) return 'neither';
      continue;
    }
    validCount++;
    const scale = Math.max(1, Math.abs(fp), Math.abs(fm));
    if (Math.abs(fp - fm) > 1e-5 * scale) evenOk = false;
    if (Math.abs(fp + fm) > 1e-5 * scale) oddOk = false;
  }
  if (validCount < 2) return 'neither';
  if (evenOk) return 'even';
  if (oddOk) return 'odd';
  return 'neither';
}

function detectPeriodicity(f: (x: number) => number): { isPeriodic: boolean; period: number | null; note: string } {
  const candidates = [
    Math.PI / 4,
    Math.PI / 3,
    Math.PI / 2,
    Math.PI,
    (2 * Math.PI) / 3,
    2 * Math.PI,
    3 * Math.PI,
    4 * Math.PI,
    1,
    2,
    3,
    4,
    5,
    6,
  ].sort((a, b) => a - b);

  const testXs = [-2.31, -0.73, 0.41, 1.17, 2.53, 3.89];
  for (const T of candidates) {
    let ok = true;
    let valid = 0;
    let varies = false;
    let firstY: number | null = null;
    for (const x of testXs) {
      const y1 = f(x);
      const y2 = f(x + T);
      const y3 = f(x - T);
      if (!Number.isFinite(y1) || !Number.isFinite(y2) || !Number.isFinite(y3)) continue;
      valid++;
      if (firstY === null) firstY = y1;
      else if (Math.abs(y1 - firstY) > 1e-3) varies = true;
      const scale = Math.max(1, Math.abs(y1));
      if (Math.abs(y1 - y2) > 1e-4 * scale || Math.abs(y1 - y3) > 1e-4 * scale) {
        ok = false;
        break;
      }
    }
    if (ok && valid >= 4 && varies) {
      let note = `T ≈ ${fmtNum(T, 4)}`;
      const piRatio = T / Math.PI;
      if (Math.abs(piRatio - Math.round(piRatio)) < 1e-3) {
        const k = Math.round(piRatio);
        note = k === 1 ? 'T = π' : `T = ${k}π`;
      } else if (Math.abs(piRatio * 2 - Math.round(piRatio * 2)) < 1e-3) {
        const k = Math.round(piRatio * 2);
        note = `T = ${k}π/2`;
      } else if (Math.abs(piRatio * 3 - Math.round(piRatio * 3)) < 1e-3) {
        const k = Math.round(piRatio * 3);
        note = `T = ${k}π/3`;
      } else if (Math.abs(piRatio * 4 - Math.round(piRatio * 4)) < 1e-3) {
        const k = Math.round(piRatio * 4);
        note = `T = ${k}π/4`;
      }
      return { isPeriodic: true, period: T, note };
    }
  }
  return { isPeriodic: false, period: null, note: 'Not periodic (within tested periods)' };
}

export function simpsonIntegrate(f: (x: number) => number, a: number, b: number, n = 400): number | null {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (Math.abs(b - a) < 1e-12) return 0;
  const sign = b < a ? -1 : 1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const steps = n % 2 === 0 ? n : n + 1;
  const h = (hi - lo) / steps;
  let sum = 0;
  for (let i = 0; i <= steps; i++) {
    const x = lo + i * h;
    // Slight nudge at endpoints if singular
    let y = f(x);
    if (!Number.isFinite(y)) {
      const nudge = h * 1e-3 * (i === 0 ? 1 : -1);
      y = f(x + nudge);
    }
    if (!Number.isFinite(y)) return null;
    const w = i === 0 || i === steps ? 1 : i % 2 === 0 ? 2 : 4;
    sum += w * y;
  }
  const val = sign * (h / 3) * sum;
  return Number.isFinite(val) ? val : null;
}

function toAnalysisInterval(iv: RealInterval): AnalysisInterval {
  return { from: iv.from, to: iv.to, openFrom: iv.openFrom, openTo: iv.openTo };
}

function computeAnalyticalDomain(
  sanitized: string,
  varName: string,
  fallbackScanXs: number[],
  f: (x: number) => number
): {
  intervals: RealInterval[];
  restrictions: string[];
  singularCandidates: number[];
  method: 'analytical' | 'hybrid' | 'numerical';
  periodicAsymptoteNote?: string;
} {
  let intervals: RealInterval[] = [{ from: null, to: null, openFrom: true, openTo: true }];
  const restrictions: string[] = [];
  const singularCandidates: number[] = [];
  let hadNonAnalyticalConstraint = false;
  let periodicAsymptoteNote: string | undefined;

  const solvePolyRootsSafe = (expr: string): number[] | null => {
    const p = extractPolynomialCoeffs(expr, varName);
    if (!p) return null;
    return solvePolynomialRealRoots(p).map((r) => r.value);
  };

  try {
    const node = math.parse(sanitized);
    node.traverse((n) => {
      if (n.type === 'OperatorNode' && (n as math.OperatorNode).fn === 'divide') {
        const args = (n as math.OperatorNode).args;
        if (args[1]) {
          const denomStr = args[1].toString();
          const denomPoly = extractPolynomialCoeffs(denomStr, varName);
          if (denomPoly && polyDegree(denomPoly) >= 1) {
            restrictions.push(`Denominator: ${toMathDisplay(denomStr)} ≠ 0`);
            const roots = solvePolynomialRealRoots(denomPoly).map((r) => r.value);
            singularCandidates.push(...roots);
            intervals = excludePointsFromIntervals(intervals, roots);
          } else if (denomPoly && polyDegree(denomPoly) === 0 && Math.abs(denomPoly[0]) < 1e-14) {
            intervals = [];
            restrictions.push(`Division by zero`);
          } else {
            restrictions.push(`Denominator: ${toMathDisplay(denomStr)} ≠ 0`);
            hadNonAnalyticalConstraint = true;
            const df = compileSafeFn(denomStr, varName);
            if (df) {
              for (let i = 0; i < fallbackScanXs.length - 1; i++) {
                const a = fallbackScanXs[i];
                const b = fallbackScanXs[i + 1];
                const va = df.eval(a);
                const vb = df.eval(b);
                if (Number.isFinite(va) && Math.abs(va) < 1e-8) singularCandidates.push(a);
                else if (Number.isFinite(va) && Number.isFinite(vb) && va * vb <= 0) {
                  const r = bisectRoot(df.eval, a, b);
                  if (r !== null) singularCandidates.push(r);
                }
              }
            }
          }
        }
      }
      if (n.type === 'FunctionNode') {
        const fnNode = n as math.FunctionNode;
        const name = fnNode.fn.name;
        const argStr = fnNode.args[0]?.toString() || '';
        if (name === 'sqrt' && argStr) {
          restrictions.push(`Radical: ${toMathDisplay(argStr)} ≥ 0`);
          const p = extractPolynomialCoeffs(argStr, varName);
          if (p) {
            const allowed = solvePolyInequality(p, false);
            intervals = intersectIntervals(intervals, allowed);
          } else {
            hadNonAnalyticalConstraint = true;
          }
        } else if ((name === 'log' || name === 'log10' || name === 'log2') && argStr) {
          restrictions.push(`Logarithm: ${toMathDisplay(argStr)} > 0`);
          const p = extractPolynomialCoeffs(argStr, varName);
          if (p) {
            const allowed = solvePolyInequality(p, true);
            intervals = intersectIntervals(intervals, allowed);
            singularCandidates.push(...solvePolynomialRealRoots(p).map((r) => r.value));
          } else {
            hadNonAnalyticalConstraint = true;
            const af = compileSafeFn(argStr, varName);
            if (af) {
              for (let i = 0; i < fallbackScanXs.length - 1; i++) {
                const a = fallbackScanXs[i];
                const b = fallbackScanXs[i + 1];
                const va = af.eval(a);
                const vb = af.eval(b);
                if (Number.isFinite(va) && Number.isFinite(vb) && va * vb <= 0) {
                  const r = bisectRoot(af.eval, a, b);
                  if (r !== null) singularCandidates.push(r);
                }
              }
            }
          }
        } else if ((name === 'tan' || name === 'sec') && argStr) {
          restrictions.push(`Trig (${name}): cos(${toMathDisplay(argStr)}) ≠ 0`);
          const p = extractPolynomialCoeffs(argStr, varName);
          if (p && polyDegree(p) === 1) {
            const b = p[0] || 0;
            const a = p[1];
            periodicAsymptoteNote = `${varName} ≠ (π/2 + kπ${b !== 0 ? ` − ${fmtNum(b, 3)}` : ''})/${fmtNum(a, 3)}, k ∈ ℤ`;
            const excl: number[] = [];
            for (let k = -8; k <= 8; k++) {
              const xv = (Math.PI / 2 + k * Math.PI - b) / a;
              if (Math.abs(xv) <= 40) excl.push(xv);
            }
            singularCandidates.push(...excl);
            intervals = excludePointsFromIntervals(intervals, excl.filter((v) => Math.abs(v) <= 20));
          } else {
            hadNonAnalyticalConstraint = true;
            const af = compileSafeFn(`cos(${argStr})`, varName);
            if (af) {
              for (let i = 0; i < fallbackScanXs.length - 1; i++) {
                const a = fallbackScanXs[i];
                const b = fallbackScanXs[i + 1];
                const va = af.eval(a);
                const vb = af.eval(b);
                if (Number.isFinite(va) && Number.isFinite(vb) && va * vb <= 0 && Math.abs(a) < 40) {
                  const r = bisectRoot(af.eval, a, b);
                  if (r !== null) singularCandidates.push(r);
                }
              }
            }
          }
        } else if ((name === 'cot' || name === 'csc') && argStr) {
          restrictions.push(`Trig (${name}): sin(${toMathDisplay(argStr)}) ≠ 0`);
          const p = extractPolynomialCoeffs(argStr, varName);
          if (p && polyDegree(p) === 1) {
            const b = p[0] || 0;
            const a = p[1];
            periodicAsymptoteNote = `${varName} ≠ (kπ${b !== 0 ? ` − ${fmtNum(b, 3)}` : ''})/${fmtNum(a, 3)}, k ∈ ℤ`;
            const excl: number[] = [];
            for (let k = -8; k <= 8; k++) {
              const xv = (k * Math.PI - b) / a;
              if (Math.abs(xv) <= 40) excl.push(xv);
            }
            singularCandidates.push(...excl);
            intervals = excludePointsFromIntervals(intervals, excl.filter((v) => Math.abs(v) <= 20));
          } else {
            hadNonAnalyticalConstraint = true;
            const af = compileSafeFn(`sin(${argStr})`, varName);
            if (af) {
              for (let i = 0; i < fallbackScanXs.length - 1; i++) {
                const a = fallbackScanXs[i];
                const b = fallbackScanXs[i + 1];
                const va = af.eval(a);
                const vb = af.eval(b);
                if (Number.isFinite(va) && Number.isFinite(vb) && va * vb <= 0 && Math.abs(a) < 40) {
                  const r = bisectRoot(af.eval, a, b);
                  if (r !== null) singularCandidates.push(r);
                }
              }
            }
          }
        } else if ((name === 'asin' || name === 'acos') && argStr) {
          restrictions.push(`Inverse Trig (${name}): −1 ≤ ${toMathDisplay(argStr)} ≤ 1`);
          const p = extractPolynomialCoeffs(argStr, varName);
          if (p) {
            // u + 1 >= 0 AND 1 - u >= 0
            const pPlus = p.slice();
            pPlus[0] = (pPlus[0] || 0) + 1;
            const pMinus = p.map((c) => -c);
            pMinus[0] = (pMinus[0] || 0) + 1;
            intervals = intersectIntervals(intervals, solvePolyInequality(pPlus, false));
            intervals = intersectIntervals(intervals, solvePolyInequality(pMinus, false));
          } else {
            hadNonAnalyticalConstraint = true;
          }
        } else if (name === 'pow' && fnNode.args.length === 2) {
          const expVal = solvePolyRootsSafe;
          void expVal;
        }
      }
    });
  } catch {
    hadNonAnalyticalConstraint = true;
  }

  // Fallback numerical check if non-analytical constraints existed
  if (hadNonAnalyticalConstraint && restrictions.length > 0) {
    const numIntervals = buildDomainIntervals(fallbackScanXs.filter((x) => Math.abs(x) <= 200), f, singularCandidates);
    intervals = numIntervals.map((iv) => ({ from: iv.from, to: iv.to, openFrom: iv.openFrom, openTo: iv.openTo }));
  }

  const method: 'analytical' | 'hybrid' | 'numerical' = hadNonAnalyticalConstraint
    ? restrictions.some((r) => !r.includes('cos(') && !r.includes('sin(')) ? 'hybrid' : 'numerical'
    : 'analytical';

  return {
    intervals,
    restrictions: Array.from(new Set(restrictions)),
    singularCandidates: dedupeNumbers(singularCandidates, 1e-3),
    method,
    periodicAsymptoteNote,
  };
}

function formatDomainSummary(
  intervals: RealInterval[],
  removedPoints: number[],
  restrictions: string[],
  periodicNote?: string
): string {
  if (periodicNote) {
    return `ℝ except ${periodicNote}`;
  }
  if (!intervals.length) return '∅ (empty real domain)';
  if (intervals.length === 1 && intervals[0].from === null && intervals[0].to === null) {
    return '(−∞, +∞)';
  }
  // If only discrete removed points from rational/denominator
  if (removedPoints.length > 0 && !restrictions.some((r) => r.startsWith('Radical') || r.startsWith('Logarithm') || r.startsWith('Inverse'))) {
    const ivsFormatted = formatIntervalsList(intervals.map(toAnalysisInterval), 4);
    return ivsFormatted;
  }
  return formatIntervalsList(intervals.map(toAnalysisInterval), 4);
}

export function analyzeFunction(
  rawExpr: string,
  options: {
    xMin?: number;
    xMax?: number;
    variable?: string;
    samples?: number;
    displayMode?: AnswerDisplayMode;
    precision?: number;
    scope?: 'global' | 'window';
  } = {}
): FunctionAnalysisReport {
  const varName = options.variable || 'x';
  const reqXMin = options.xMin ?? -10;
  const reqXMax = options.xMax ?? 10;
  const displayMode: AnswerDisplayMode = options.displayMode ?? 'auto';
  const precision = options.precision ?? 4;
  const analysisScope: 'global' | 'window' = options.scope ?? 'global';
  const fmtPt = (v: number) => fmtRadicalOrNum(v, precision, displayMode);
  const displayExpression = toMathDisplay(rawExpr);

  const defaultVp: ViewportBounds = { xMin: -6, xMax: 6, yMin: -5, yMax: 5 };
  const compiled = compileSafeFn(rawExpr, varName);
  if (!compiled) {
    return {
      expression: rawExpr,
      displayExpression,
      valid: false,
      error: 'Could not compile function expression for analysis.',
      variable: varName,
      analysisScope,
      xMin: reqXMin,
      xMax: reqXMax,
      polynomialDegree: null,
      derivative1: '—',
      derivative1Latex: '',
      derivative2: '—',
      derivative2Latex: '',
      domain: { display: 'Unknown', intervals: [], restrictions: [], removedPoints: [], method: 'numerical' },
      range: { display: 'Unknown', min: null, max: null, minOpen: true, maxOpen: true, note: '', method: 'numerical' },
      roots: [],
      repeatedRoots: [],
      xIntercepts: [],
      yIntercept: null,
      criticalPoints: [],
      localExtrema: [],
      globalMax: null,
      globalMin: null,
      stationaryPoints: [],
      nonDifferentiablePoints: [],
      inflectionPoints: [],
      increasingIntervals: [],
      decreasingIntervals: [],
      concaveUpIntervals: [],
      concaveDownIntervals: [],
      signPositiveIntervals: [],
      signNegativeIntervals: [],
      asymptotes: [],
      discontinuities: [],
      limits: { plusInf: '—', minusInf: '—', zeroLeft: '—', zeroRight: '—' },
      endBehavior: { plusInf: '—', minusInf: '—', summary: 'Unavailable' },
      parity: 'neither',
      periodicity: { isPeriodic: false, period: null, note: '—' },
      continuitySummary: 'Unavailable',
      recommendedViewport: defaultVp,
      keyFeaturesViewport: defaultVp,
      features: [],
    };
  }

  const f = compiled.eval;
  const polyCoeffs = extractPolynomialCoeffs(compiled.sanitized, varName);
  const isPolynomial = polyCoeffs !== null;
  const polynomialDegreeVal = polyCoeffs ? polyDegree(polyCoeffs) : null;
  const rationalData = !isPolynomial ? extractRational(compiled.sanitized, varName) : null;

  const d1Sym = safeSymbolicDerivative(compiled.sanitized, varName);
  const d2Sym = d1Sym.fn
    ? safeSymbolicDerivative(d1Sym.text.replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/').replace(/\bln\(/g, 'log('), varName)
    : { text: 'Numerical approximation', latex: '\\text{num.}', fn: null };

  const f1 = (x: number) => (d1Sym.fn ? d1Sym.fn(x) : numericDeriv1(f, x));
  const f2 = (x: number) => (d2Sym.fn ? d2Sym.fn(x) : numericDeriv2(f, x));

  // Global sampling grid — COMPLETELY independent of chart viewport!
  const globalXs = buildGlobalScanGrid();
  const globalYs = globalXs.map((x) => f(x));

  // 1) GLOBAL DOMAIN & SINGULARITIES
  let domainIntervals: RealInterval[] = [{ from: null, to: null, openFrom: true, openTo: true }];
  let restrictions: string[] = [];
  let singularCandidates: number[] = [];
  let domainMethod: 'analytical' | 'hybrid' | 'numerical' = 'analytical';
  let periodicAsymptoteNote: string | undefined;

  if (isPolynomial) {
    domainIntervals = [{ from: null, to: null, openFrom: true, openTo: true }];
    restrictions = [];
    singularCandidates = [];
    domainMethod = 'analytical';
  } else if (rationalData) {
    const denRoots = solvePolynomialRealRoots(rationalData.den).map((r) => r.value);
    restrictions = [`Denominator: ${formatPolyText(rationalData.den, varName)} ≠ 0`];
    singularCandidates = denRoots;
    domainIntervals = excludePointsFromIntervals([{ from: null, to: null, openFrom: true, openTo: true }], denRoots);
    domainMethod = 'analytical';
  } else {
    const domRes = computeAnalyticalDomain(compiled.sanitized, varName, globalXs, f);
    domainIntervals = domRes.intervals;
    restrictions = domRes.restrictions;
    singularCandidates = domRes.singularCandidates;
    domainMethod = domRes.method;
    periodicAsymptoteNote = domRes.periodicAsymptoteNote;
  }

  // Classify discontinuities & vertical asymptotes
  const discontinuities: DiscontinuityItem[] = [];
  const removedPoints: number[] = [];
  const asymptotes: AsymptoteItem[] = [];

  for (const c of singularCandidates) {
    const left = estimateOneSidedLimit(f, c, -1);
    const right = estimateOneSidedLimit(f, c, 1);
    const fc = f(c);
    const cClean = Math.abs(c) < 1e-7 ? 0 : Number(c.toFixed(6));
    const infL = !Number.isFinite(left.val) && (left.text === '+∞' || left.text === '−∞');
    const infR = !Number.isFinite(right.val) && (right.text === '+∞' || right.text === '−∞');
    if (infL || infR) {
      removedPoints.push(cClean);
      discontinuities.push({
        x: cClean,
        kind: 'infinite',
        leftLimit: left.text,
        rightLimit: right.text,
        note: `Vertical asymptote at x = ${fmtNum(cClean)}`,
      });
      asymptotes.push({
        kind: 'vertical',
        equation: `x = ${fmtNum(cClean)}`,
        latex: `x = ${fmtNum(cClean)}`,
        value: cClean,
        note: `L⁻ = ${left.text}, L⁺ = ${right.text}`,
      });
    } else if (Number.isFinite(left.val) && Number.isFinite(right.val)) {
      if (Math.abs(left.val - right.val) < 1e-2) {
        if (!Number.isFinite(fc) || Math.abs(fc - left.val) > 1e-2) {
          removedPoints.push(cClean);
          discontinuities.push({
            x: cClean,
            kind: 'removable',
            leftLimit: left.text,
            rightLimit: right.text,
            note: `Hole (removable discontinuity) at (${fmtNum(cClean)}, ${fmtNum(left.val)})`,
          });
        }
      } else {
        removedPoints.push(cClean);
        discontinuities.push({
          x: cClean,
          kind: 'jump',
          leftLimit: left.text,
          rightLimit: right.text,
          note: `Jump discontinuity at x = ${fmtNum(cClean)}`,
        });
      }
    } else if (rationalData) {
      // Exact rational denominator root
      removedPoints.push(cClean);
    }
  }

  // Detect jump discontinuities globally (e.g. floor, ceil, sign) for non-poly/non-rational
  if (!isPolynomial && !rationalData) {
    for (let i = 1; i < globalXs.length; i++) {
      const a = globalXs[i - 1];
      const b = globalXs[i];
      if (Math.abs(a) > 25) continue;
      const stepLocal = b - a;
      if (removedPoints.some((c) => c >= a - stepLocal && c <= b + stepLocal)) continue;
      const ya = globalYs[i - 1];
      const yb = globalYs[i];
      if (Number.isFinite(ya) && Number.isFinite(yb)) {
        const jump = Math.abs(yb - ya);
        const slopeAvg = Math.abs((f1(a) + f1(b)) / 2);
        if (jump > 0.45 && (!Number.isFinite(slopeAvg) || jump > Math.max(0.9, slopeAvg * stepLocal * 6))) {
          const mid = (a + b) / 2;
          const left = estimateOneSidedLimit(f, mid, -1);
          const right = estimateOneSidedLimit(f, mid, 1);
          if (Math.abs(left.val - right.val) > 0.25 && Number.isFinite(left.val) && Number.isFinite(right.val)) {
            const xRound = Math.abs(mid - Math.round(mid)) < stepLocal * 1.5 ? Math.round(mid) : Number(mid.toFixed(3));
            if (!removedPoints.some((p) => Math.abs(p - xRound) < 0.08)) {
              removedPoints.push(xRound);
              discontinuities.push({
                x: xRound,
                kind: 'jump',
                leftLimit: left.text,
                rightLimit: right.text,
                note: `Jump at x = ${fmtNum(xRound)}`,
              });
            }
          }
        }
      }
    }
  }

  // 2) LIMITS, END BEHAVIOR & HORIZONTAL/OBLIQUE/POLYNOMIAL ASYMPTOTES
  let limPos: { val: number; text: string };
  let limNeg: { val: number; text: string };

  if (isPolynomial && polyCoeffs) {
    const deg = polyDegree(polyCoeffs);
    if (deg <= 0) {
      const c = polyCoeffs[0] || 0;
      limPos = { val: c, text: fmtNum(c, 4) };
      limNeg = { val: c, text: fmtNum(c, 4) };
    } else {
      const lead = polyCoeffs[deg];
      const posSign = lead > 0 ? 1 : -1;
      const negSign = deg % 2 === 0 ? posSign : -posSign;
      limPos = { val: posSign * Infinity, text: posSign > 0 ? '+∞' : '−∞' };
      limNeg = { val: negSign * Infinity, text: negSign > 0 ? '+∞' : '−∞' };
    }
  } else if (rationalData) {
    const { q } = polyDivMod(rationalData.num, rationalData.den);
    const degN = polyDegree(rationalData.num);
    const degD = polyDegree(rationalData.den);
    if (degN < degD) {
      limPos = { val: 0, text: '0' };
      limNeg = { val: 0, text: '0' };
      asymptotes.push({
        kind: 'horizontal',
        equation: 'y = 0',
        latex: 'y = 0',
        value: 0,
        note: 'Exact horizontal asymptote (deg num < deg den)',
      });
    } else if (degN === degD) {
      const ratio = rationalData.num[degN] / rationalData.den[degD];
      const rClean = Math.abs(ratio) < 1e-10 ? 0 : Number(ratio.toFixed(6));
      limPos = { val: rClean, text: fmtNum(rClean, 4) };
      limNeg = { val: rClean, text: fmtNum(rClean, 4) };
      asymptotes.push({
        kind: 'horizontal',
        equation: `y = ${fmtNum(rClean, 4)}`,
        latex: `y = ${fmtNum(rClean, 4)}`,
        value: rClean,
        note: 'Exact horizontal asymptote as x → ±∞',
      });
    } else {
      const qDeg = polyDegree(q);
      const qLead = q[qDeg] || 1;
      const pSign = qLead > 0 ? 1 : -1;
      const nSign = qDeg % 2 === 0 ? pSign : -pSign;
      limPos = { val: pSign * Infinity, text: pSign > 0 ? '+∞' : '−∞' };
      limNeg = { val: nSign * Infinity, text: nSign > 0 ? '+∞' : '−∞' };
      const qEq = `y = ${formatPolyText(q, varName)}`;
      if (qDeg === 1) {
        asymptotes.push({
          kind: 'oblique',
          equation: qEq,
          latex: qEq.replace('−', '-'),
          slope: q[1],
          intercept: q[0] || 0,
          note: 'Exact oblique asymptote (polynomial division)',
        });
      } else if (qDeg >= 2) {
        asymptotes.push({
          kind: 'oblique',
          equation: qEq,
          latex: qEq.replace('−', '-'),
          note: `Curvilinear / polynomial asymptote (deg ${qDeg})`,
        });
      }
    }
  } else {
    limPos = estimateInfinityLimit(f, 1);
    limNeg = estimateInfinityLimit(f, -1);
    if (Number.isFinite(limPos.val)) {
      const y0 = Math.abs(limPos.val) < 1e-6 ? 0 : Number(limPos.val.toFixed(4));
      asymptotes.push({
        kind: 'horizontal',
        equation: `y = ${fmtNum(y0)}`,
        latex: `y = ${fmtNum(y0)}`,
        value: y0,
        note: 'As x → +∞',
      });
    }
    if (Number.isFinite(limNeg.val)) {
      const y0 = Math.abs(limNeg.val) < 1e-6 ? 0 : Number(limNeg.val.toFixed(4));
      const dup = asymptotes.find((a) => a.kind === 'horizontal' && Math.abs((a.value ?? 0) - y0) < 1e-3);
      if (dup) dup.note = 'As x → ±∞';
      else {
        asymptotes.push({
          kind: 'horizontal',
          equation: `y = ${fmtNum(y0)}`,
          latex: `y = ${fmtNum(y0)}`,
          value: y0,
          note: 'As x → −∞',
        });
      }
    }
    if (!Number.isFinite(limPos.val)) {
      const mPos = estimateInfinityLimit((x) => f(x) / x, 1);
      if (Number.isFinite(mPos.val) && Math.abs(mPos.val) > 1e-4) {
        const mVal = Math.abs(mPos.val - Math.round(mPos.val)) < 1e-3 ? Math.round(mPos.val) : Number(mPos.val.toFixed(4));
        const bPos = estimateInfinityLimit((x) => f(x) - mVal * x, 1);
        if (Number.isFinite(bPos.val)) {
          const bVal = Math.abs(bPos.val) < 1e-4 ? 0 : Math.abs(bPos.val - Math.round(bPos.val)) < 1e-3 ? Math.round(bPos.val) : Number(bPos.val.toFixed(4));
          const eq = bVal === 0 ? `y = ${fmtNum(mVal)}x` : `y = ${fmtNum(mVal)}x ${bVal > 0 ? '+' : '−'} ${fmtNum(Math.abs(bVal))}`;
          asymptotes.push({
            kind: 'oblique',
            equation: eq,
            latex: eq.replace('−', '-'),
            slope: mVal,
            intercept: bVal,
            note: 'Slant asymptote as x → ±∞',
          });
        }
      }
    }
  }

  const endBehavior = {
    plusInf: limPos.text,
    minusInf: limNeg.text,
    summary: `As x → −∞, f(x) → ${limNeg.text}; as x → +∞, f(x) → ${limPos.text}`,
  };

  // 3) GLOBAL ROOTS & Y-INTERCEPT
  let rawRoots: number[] = [];
  const repeatedRoots: number[] = [];

  if (isPolynomial && polyCoeffs) {
    const solved = solvePolynomialRealRoots(polyCoeffs);
    for (const r of solved) {
      rawRoots.push(r.value);
      if (r.multiplicity > 1) repeatedRoots.push(r.value);
    }
  } else if (rationalData) {
    const numRoots = solvePolynomialRealRoots(rationalData.num);
    const denRoots = solvePolynomialRealRoots(rationalData.den).map((r) => r.value);
    for (const r of numRoots) {
      if (!denRoots.some((d) => Math.abs(d - r.value) < 1e-5)) {
        rawRoots.push(r.value);
        if (r.multiplicity > 1) repeatedRoots.push(r.value);
      }
    }
  } else {
    for (let i = 0; i < globalXs.length - 1; i++) {
      const a = globalXs[i];
      const b = globalXs[i + 1];
      const stepLocal = b - a;
      if (removedPoints.some((c) => c >= a - stepLocal * 0.5 && c <= b + stepLocal * 0.5)) continue;
      const ya = globalYs[i];
      const yb = globalYs[i + 1];
      if (!Number.isFinite(ya) || !Number.isFinite(yb)) continue;
      if (Math.abs(ya) < 1e-9) {
        rawRoots.push(a);
      } else if (ya * yb < 0) {
        const r = bisectRoot(f, a, b);
        if (r !== null && Math.abs(f(r)) < 1e-3) rawRoots.push(r);
      } else if (i > 0 && Math.abs(ya) < 0.08 && Math.abs(ya) <= Math.abs(globalYs[i - 1]) && Math.abs(ya) <= Math.abs(yb)) {
        const r = bisectRoot(f1, globalXs[i - 1], b);
        if (r !== null && Math.abs(f(r)) < 1e-4) rawRoots.push(r);
      }
    }
  }

  const uniqueRoots = dedupeNumbers(rawRoots, 1e-3);
  const roots: AnalysisPoint[] = uniqueRoots.map((rx) => {
    const rf = fmtPt(rx);
    const isRep = repeatedRoots.some((rr) => Math.abs(rr - rx) < 1e-3);
    return {
      x: rx,
      y: 0,
      exactLabel: rf.isExact ? `(${rf.text}, 0)` : undefined,
      approxLabel: `(${rf.text}, 0)`,
      note: isRep ? 'Repeated real root / tangent x-intercept' : 'Real root / x-intercept',
    };
  });

  const y0 = f(0);
  const y0Clean = Math.abs(y0) < 1e-9 ? 0 : y0;
  const y0Fmt = fmtPt(y0Clean);
  const yIntercept: AnalysisPoint | null =
    Number.isFinite(y0) && !removedPoints.some((p) => Math.abs(p) < 1e-5)
      ? {
          x: 0,
          y: y0Clean,
          exactLabel: y0Fmt.isExact ? `(0, ${y0Fmt.text})` : undefined,
          approxLabel: `(0, ${y0Fmt.text})`,
          note: 'y-intercept at x = 0',
        }
      : null;

  // 4) GLOBAL CRITICAL POINTS, EXTREMA & NON-DIFFERENTIABLE POINTS
  let rawCrit: number[] = [];
  const nonDiffPts: AnalysisPoint[] = [];

  if (isPolynomial && polyCoeffs) {
    const d1p = polyDeriv(polyCoeffs);
    rawCrit = solvePolynomialRealRoots(d1p).map((r) => r.value);
  } else if (rationalData) {
    const p1 = polyDeriv(rationalData.num);
    const q1 = polyDeriv(rationalData.den);
    const critNum = polySub(polyMul(p1, rationalData.den), polyMul(rationalData.num, q1));
    const denRoots = solvePolynomialRealRoots(rationalData.den).map((r) => r.value);
    rawCrit = solvePolynomialRealRoots(critNum)
      .map((r) => r.value)
      .filter((x) => !denRoots.some((d) => Math.abs(d - x) < 1e-5));
  } else {
    for (let i = 1; i < globalXs.length; i++) {
      const a = globalXs[i - 1];
      const b = globalXs[i];
      const stepLocal = b - a;
      if (removedPoints.some((c) => c >= a - stepLocal && c <= b + stepLocal)) continue;
      const da = f1(a);
      const db = f1(b);
      if (Number.isFinite(da) && Number.isFinite(db)) {
        if (Math.abs(da) < 1e-8) rawCrit.push(a);
        else if (da * db < 0) {
          const r = bisectRoot(f1, a, b);
          if (r !== null && Number.isFinite(f(r))) {
            const dL = numericDeriv1(f, r - 1e-4);
            const dR = numericDeriv1(f, r + 1e-4);
            if (Number.isFinite(dL) && Number.isFinite(dR) && Math.abs(dL - dR) > 0.35 && Math.abs(dL) > 0.1 && Math.abs(dR) > 0.1) {
              nonDiffPts.push({
                x: r,
                y: f(r),
                approxLabel: `(${fmtNum(r)}, ${fmtNum(f(r))})`,
                note: `Corner / cusp (f'₋ ≈ ${fmtNum(dL, 2)}, f'₊ ≈ ${fmtNum(dR, 2)})`,
              });
            }
            rawCrit.push(r);
          }
        }
      }
    }
  }

  const uniqueCrit = dedupeNumbers(rawCrit, 1e-3);
  const criticalPoints: AnalysisPoint[] = [];
  const stationaryPoints: AnalysisPoint[] = [];
  const localExtrema: Array<AnalysisPoint & { kind: 'local max' | 'local min' | 'global max' | 'global min' }> = [];

  for (const cx of uniqueCrit) {
    const cy = isPolynomial && polyCoeffs ? evalPoly(polyCoeffs, cx) : f(cx);
    if (!Number.isFinite(cy)) continue;
    const cyClean = Math.abs(cy) < 1e-9 ? 0 : cy;
    const cxf = fmtPt(cx);
    const cyf = fmtPt(cyClean);
    const pt: AnalysisPoint = {
      x: cx,
      y: cyClean,
      exactLabel: cxf.isExact && cyf.isExact ? `(${cxf.text}, ${cyf.text})` : undefined,
      approxLabel: `(${cxf.text}, ${cyf.text})`,
    };
    criticalPoints.push(pt);
    const isNonDiff = nonDiffPts.some((nd) => Math.abs(nd.x - cx) < 1e-2);
    const eps = 1e-3;
    const dL = f1(cx - eps);
    const dR = f1(cx + eps);
    if (!isNonDiff && Math.abs(f1(cx)) < 0.05) {
      stationaryPoints.push({ ...pt, note: "f′(x) = 0" });
    }
    if (Number.isFinite(dL) && Number.isFinite(dR)) {
      if (dL > 0 && dR < 0) {
        localExtrema.push({ ...pt, kind: 'local max', note: isNonDiff ? 'Sharp local maximum' : 'Smooth local maximum' });
      } else if (dL < 0 && dR > 0) {
        localExtrema.push({ ...pt, kind: 'local min', note: isNonDiff ? 'Sharp local minimum' : 'Smooth local minimum' });
      }
    }
  }

  // 5) GLOBAL INFLECTION POINTS (verified by real f'' sign change)
  let rawInflectCandidates: number[] = [];
  if (isPolynomial && polyCoeffs) {
    const d2p = polyDeriv(polyDeriv(polyCoeffs));
    rawInflectCandidates = solvePolynomialRealRoots(d2p).map((r) => r.value);
  } else if (rationalData) {
    const p1 = polyDeriv(rationalData.num);
    const q1 = polyDeriv(rationalData.den);
    const n1 = polySub(polyMul(p1, rationalData.den), polyMul(rationalData.num, q1));
    const d1 = polyMul(rationalData.den, rationalData.den);
    const n2 = polySub(polyMul(polyDeriv(n1), d1), polyMul(n1, polyDeriv(d1)));
    const denRoots = solvePolynomialRealRoots(rationalData.den).map((r) => r.value);
    rawInflectCandidates = solvePolynomialRealRoots(n2)
      .map((r) => r.value)
      .filter((x) => !denRoots.some((d) => Math.abs(d - x) < 1e-5));
  } else {
    for (let i = 1; i < globalXs.length; i++) {
      const a = globalXs[i - 1];
      const b = globalXs[i];
      const stepLocal = b - a;
      if (removedPoints.some((c) => c >= a - stepLocal * 1.5 && c <= b + stepLocal * 1.5)) continue;
      const d2a = f2(a);
      const d2b = f2(b);
      if (!Number.isFinite(d2a) || !Number.isFinite(d2b)) continue;
      if (Math.abs(d2a) < 1e-7) rawInflectCandidates.push(a);
      else if (d2a * d2b < 0) {
        const r = bisectRoot(f2, a, b);
        if (r !== null && Number.isFinite(f(r))) rawInflectCandidates.push(r);
      }
    }
  }

  const verifiedInflectXs: number[] = [];
  for (const ix of dedupeNumbers(rawInflectCandidates, 1e-3)) {
    const iy = isPolynomial && polyCoeffs ? evalPoly(polyCoeffs, ix) : f(ix);
    if (!Number.isFinite(iy)) continue;
    const eps = 1e-3;
    const sL = f2(ix - eps);
    const sR = f2(ix + eps);
    if (Number.isFinite(sL) && Number.isFinite(sR) && sL * sR < 0) {
      verifiedInflectXs.push(ix);
    }
  }

  const inflectionPoints: AnalysisPoint[] = verifiedInflectXs.map((ix) => {
    const iy = isPolynomial && polyCoeffs ? evalPoly(polyCoeffs, ix) : f(ix);
    const iyClean = Math.abs(iy) < 1e-9 ? 0 : iy;
    const ixf = fmtPt(ix);
    const iyf = fmtPt(iyClean);
    return {
      x: ix,
      y: iyClean,
      exactLabel: ixf.isExact && iyf.isExact ? `(${ixf.text}, ${iyf.text})` : undefined,
      approxLabel: `(${ixf.text}, ${iyf.text})`,
      note: "f″ changes sign",
    };
  });

  // 6) GLOBAL MONOTONICITY, CONCAVITY & SIGN ANALYSIS (partition true global domain!)
  const incIntervals = partitionIntervalsBySign(domainIntervals, uniqueCrit, f1, (v) => v > 1e-7).map(toAnalysisInterval);
  const decIntervals = partitionIntervalsBySign(domainIntervals, uniqueCrit, f1, (v) => v < -1e-7).map(toAnalysisInterval);
  const cupIntervals = partitionIntervalsBySign(domainIntervals, verifiedInflectXs, f2, (v) => v > 1e-7).map(toAnalysisInterval);
  const cdwnIntervals = partitionIntervalsBySign(domainIntervals, verifiedInflectXs, f2, (v) => v < -1e-7).map(toAnalysisInterval);
  const signPos = partitionIntervalsBySign(domainIntervals, uniqueRoots, f, (v) => v > 1e-8).map(toAnalysisInterval);
  const signNeg = partitionIntervalsBySign(domainIntervals, uniqueRoots, f, (v) => v < -1e-8).map(toAnalysisInterval);

  // 7) GLOBAL EXTREMA & ANALYTICAL RANGE
  let globalMin: AnalysisPoint | null = null;
  let globalMax: AnalysisPoint | null = null;
  let rangeMin: number | null = null;
  let rangeMax: number | null = null;
  let rangeMinOpen = true;
  let rangeMaxOpen = true;
  let rangeDisplay = '(−∞, +∞)';
  let rangeMethod: 'analytical' | 'hybrid' | 'numerical' = 'numerical';
  let rangeNote = 'Estimated numerically across global domain';

  if (isPolynomial && polyCoeffs) {
    const deg = polyDegree(polyCoeffs);
    rangeMethod = 'analytical';
    if (deg <= 0) {
      const c = polyCoeffs[0] || 0;
      rangeMin = c;
      rangeMax = c;
      rangeMinOpen = false;
      rangeMaxOpen = false;
      rangeDisplay = `{${fmtNum(c, 4)}}`;
      rangeNote = 'Exact analytical range of constant polynomial';
    } else if (deg % 2 === 1) {
      rangeMin = null;
      rangeMax = null;
      rangeMinOpen = true;
      rangeMaxOpen = true;
      rangeDisplay = '(−∞, +∞)';
      rangeNote = `Exact analytical range (odd-degree polynomial, deg ${deg})`;
    } else {
      const lead = polyCoeffs[deg];
      const critPts = criticalPoints.length ? criticalPoints : [{ x: 0, y: evalPoly(polyCoeffs, 0), approxLabel: '' }];
      if (lead > 0) {
        const minPt = critPts.reduce((acc, p) => (p.y < acc.y ? p : acc), critPts[0]);
        globalMin = { ...minPt, approxLabel: `(${fmtNum(minPt.x)}, ${fmtNum(minPt.y)})`, note: 'Global minimum' };
        rangeMin = minPt.y;
        rangeMax = null;
        rangeMinOpen = false;
        rangeMaxOpen = true;
        rangeDisplay = `[${fmtNum(minPt.y, 4).replace(/-/g, '−')}, +∞)`;
        rangeNote = `Exact analytical range (even-degree polynomial, deg ${deg})`;
      } else {
        const maxPt = critPts.reduce((acc, p) => (p.y > acc.y ? p : acc), critPts[0]);
        globalMax = { ...maxPt, approxLabel: `(${fmtNum(maxPt.x)}, ${fmtNum(maxPt.y)})`, note: 'Global maximum' };
        rangeMin = null;
        rangeMax = maxPt.y;
        rangeMinOpen = true;
        rangeMaxOpen = false;
        rangeDisplay = `(−∞, ${fmtNum(maxPt.y, 4).replace(/-/g, '−')}]`;
        rangeNote = `Exact analytical range (even-degree polynomial, deg ${deg})`;
      }
    }
  } else {
    const specialRange = recognizeAnalyticalRange(compiled.sanitized, varName);
    if (specialRange) {
      rangeMin = specialRange.min;
      rangeMax = specialRange.max;
      rangeMinOpen = specialRange.minOpen;
      rangeMaxOpen = specialRange.maxOpen;
      rangeDisplay = specialRange.display;
      rangeNote = specialRange.note;
      rangeMethod = 'analytical';
    } else {
      // Wide global numeric fallback with explicit asymptotic awareness
      const finiteGlobalPairs: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < globalXs.length; i++) {
        const y = globalYs[i];
        if (Number.isFinite(y) && Math.abs(y) < 1e9) finiteGlobalPairs.push({ x: globalXs[i], y });
      }
      if (finiteGlobalPairs.length) {
        const minP = finiteGlobalPairs.reduce((a, b) => (b.y < a.y ? b : a), finiteGlobalPairs[0]);
        const maxP = finiteGlobalPairs.reduce((a, b) => (b.y > a.y ? b : a), finiteGlobalPairs[0]);
        const unboundedPos = limPos.text === '+∞' || limNeg.text === '+∞' || discontinuities.some((d) => d.leftLimit === '+∞' || d.rightLimit === '+∞');
        const unboundedNeg = limPos.text === '−∞' || limNeg.text === '−∞' || discontinuities.some((d) => d.leftLimit === '−∞' || d.rightLimit === '−∞');
        rangeMin = unboundedNeg ? null : minP.y;
        rangeMax = unboundedPos ? null : maxP.y;
        rangeMinOpen = unboundedNeg;
        rangeMaxOpen = unboundedPos;
        if (!unboundedNeg) globalMin = { x: minP.x, y: minP.y, approxLabel: `(${fmtNum(minP.x)}, ${fmtNum(minP.y)})`, note: 'Estimated global minimum' };
        if (!unboundedPos) globalMax = { x: maxP.x, y: maxP.y, approxLabel: `(${fmtNum(maxP.x)}, ${fmtNum(maxP.y)})`, note: 'Estimated global maximum' };
        if (unboundedNeg && unboundedPos) {
          rangeDisplay = '(−∞, +∞)';
          rangeNote = 'Estimated globally from asymptotic & discontinuity behavior';
        } else {
          rangeDisplay = `${rangeMinOpen || rangeMin === null ? '(' : '['}${rangeMin === null ? '−∞' : fmtNum(rangeMin, 4)}, ${rangeMax === null ? '+∞' : fmtNum(rangeMax, 4)}${rangeMaxOpen || rangeMax === null ? ')' : ']'}`;
          rangeNote = 'Estimated numerically across global domain';
        }
        rangeMethod = 'hybrid';
      }
    }
  }

  // Domain summary string
  const domainDisplay = formatDomainSummary(domainIntervals, removedPoints, restrictions, periodicAsymptoteNote);

  // Limits around 0
  const zeroLeft = estimateOneSidedLimit(f, 0, -1).text;
  const zeroRight = estimateOneSidedLimit(f, 0, 1).text;

  // Parity & periodicity (global)
  const parity = detectParity(f);
  const periodicity = detectPeriodicity(f);

  const continuitySummary =
    discontinuities.length === 0
      ? domainIntervals.length === 1 && domainIntervals[0].from === null && domainIntervals[0].to === null
        ? 'Continuous on (−∞, +∞)'
        : `Continuous on domain ${domainDisplay}`
      : `${discontinuities.length} discontinuity point${discontinuities.length > 1 ? 's' : ''} (${discontinuities
          .slice(0, 4)
          .map((d) => `${d.kind} at x=${fmtNum(d.x)}`)
          .join('; ')}${discontinuities.length > 4 ? '; …' : ''})`;

  // Recommended intelligent viewport & key features auto-fit
  const allKeyCoords: Array<{ x: number; y: number }> = [
    ...roots.map((r) => ({ x: r.x, y: 0 })),
    ...(yIntercept ? [{ x: 0, y: yIntercept.y }] : []),
    ...localExtrema.map((e) => ({ x: e.x, y: e.y })),
    ...inflectionPoints.map((ip) => ({ x: ip.x, y: ip.y })),
  ];
  const asymXs = asymptotes
    .filter((a) => a.kind === 'vertical' && typeof a.value === 'number')
    .map((a) => a.value as number);
  const { recommended: recommendedViewport, keyFit: keyFeaturesViewport } = computeRecommendedViewport(
    f,
    domainIntervals,
    allKeyCoords,
    asymXs,
    periodicity.period
  );

  // Build unified Geometry feature list for GraphModal
  const features: AnalysisFeature[] = [];
  roots.forEach((r, idx) => {
    const rf = fmtPt(r.x);
    features.push({
      id: `root-${idx}`,
      name: `Root ${idx + 1}`,
      category: 'root',
      coordinates: r.approxLabel,
      equation: `x = ${rf.text}`,
      typeLabel: 'X-Intercept',
      exactOrApprox: rf.isExact ? 'Exact' : 'Approximate',
      note: r.note || 'f(x) = 0',
      color: '#22C55E',
      plotX: r.x,
      plotY: 0,
      xValue: r.x,
      yValue: 0,
    });
  });

  if (yIntercept) {
    const yf = fmtPt(yIntercept.y);
    features.push({
      id: 'yintercept-0',
      name: 'Y-Intercept',
      category: 'intercept',
      coordinates: yIntercept.approxLabel,
      equation: `y = ${yf.text}`,
      typeLabel: 'Y-Intercept',
      exactOrApprox: yf.isExact ? 'Exact' : 'Approximate',
      note: 'x = 0',
      color: '#38BDF8',
      plotX: 0,
      plotY: yIntercept.y,
      xValue: 0,
      yValue: yIntercept.y,
    });
  }

  localExtrema.forEach((ex, idx) => {
    const exf = fmtPt(ex.x);
    const eyf = fmtPt(ex.y);
    features.push({
      id: `extrema-${idx}`,
      name: ex.kind === 'local max' ? `Local Max ${idx + 1}` : `Local Min ${idx + 1}`,
      category: 'extrema',
      coordinates: ex.approxLabel,
      equation: `f(${exf.text}) = ${eyf.text}`,
      typeLabel: ex.kind === 'local max' ? 'Maximum' : 'Minimum',
      exactOrApprox: exf.isExact && eyf.isExact ? 'Exact' : 'Approximate',
      note: ex.note || '',
      color: '#F59E0B',
      plotX: ex.x,
      plotY: ex.y,
      xValue: ex.x,
      yValue: ex.y,
    });
  });

  inflectionPoints.forEach((ip, idx) => {
    const ipf = fmtPt(ip.x);
    const iyf = fmtPt(ip.y);
    features.push({
      id: `inflect-${idx}`,
      name: `Inflection ${idx + 1}`,
      category: 'inflection',
      coordinates: ip.approxLabel,
      equation: `f″(${ipf.text}) = 0`,
      typeLabel: 'Inflection Point',
      exactOrApprox: ipf.isExact && iyf.isExact ? 'Exact' : 'Approximate',
      note: ip.note || 'Concavity changes sign',
      color: '#C084FC',
      plotX: ip.x,
      plotY: ip.y,
      xValue: ip.x,
      yValue: ip.y,
    });
  });

  nonDiffPts.forEach((nd, idx) => {
    features.push({
      id: `nondiff-${idx}`,
      name: `Non-Diff ${idx + 1}`,
      category: 'nondiff',
      coordinates: nd.approxLabel,
      equation: `x = ${fmtNum(nd.x)}`,
      typeLabel: 'Corner / Cusp',
      exactOrApprox: 'Approximate',
      note: nd.note || 'Derivative does not exist',
      color: '#FB923C',
      plotX: nd.x,
      plotY: nd.y,
      xValue: nd.x,
      yValue: nd.y,
    });
  });

  asymptotes.forEach((as, idx) => {
    features.push({
      id: `asym-${idx}`,
      name: `${as.kind.charAt(0).toUpperCase() + as.kind.slice(1)} Asymptote`,
      category: 'asymptote',
      coordinates: as.kind === 'vertical' ? `x = ${fmtNum(as.value ?? 0)}` : as.kind === 'horizontal' ? `y = ${fmtNum(as.value ?? 0)}` : as.equation,
      equation: as.equation,
      typeLabel: `${as.kind} asymptote`,
      exactOrApprox: rationalData || isPolynomial ? 'Exact' : 'Approximate',
      note: as.note,
      color: '#EF4444',
      xValue: as.kind === 'vertical' ? as.value : undefined,
      yValue: as.kind === 'horizontal' ? as.value : undefined,
      slope: as.slope,
      intercept: as.intercept,
    });
  });

  discontinuities.forEach((dc, idx) => {
    const holeY = dc.kind === 'removable' ? Number(dc.leftLimit) : undefined;
    features.push({
      id: `disc-${idx}`,
      name: `Discontinuity (${dc.kind})`,
      category: 'discontinuity',
      coordinates: dc.kind === 'removable' && Number.isFinite(holeY) ? `(${fmtNum(dc.x)}, ${fmtNum(holeY!)})` : `x = ${fmtNum(dc.x)}`,
      equation: `x = ${fmtNum(dc.x)}`,
      typeLabel: dc.kind,
      exactOrApprox: rationalData ? 'Exact' : 'Approximate',
      note: dc.note,
      color: '#F43F5E',
      plotX: dc.x,
      plotY: Number.isFinite(holeY) ? holeY : undefined,
      xValue: dc.x,
    });
  });

  return {
    expression: rawExpr,
    displayExpression,
    valid: true,
    variable: varName,
    analysisScope,
    xMin: recommendedViewport.xMin,
    xMax: recommendedViewport.xMax,
    polynomialDegree: polynomialDegreeVal,
    derivative1: d1Sym.text,
    derivative1Latex: d1Sym.latex,
    derivative2: d2Sym.text,
    derivative2Latex: d2Sym.latex,
    domain: {
      display: domainDisplay,
      intervals: domainIntervals.map(toAnalysisInterval),
      restrictions,
      removedPoints: dedupeNumbers(removedPoints, 1e-4),
      method: domainMethod,
    },
    range: {
      display: rangeDisplay,
      min: rangeMin,
      max: rangeMax,
      minOpen: rangeMinOpen,
      maxOpen: rangeMaxOpen,
      note: rangeNote,
      method: rangeMethod,
    },
    roots,
    repeatedRoots,
    xIntercepts: roots,
    yIntercept,
    criticalPoints,
    localExtrema,
    globalMax,
    globalMin,
    stationaryPoints,
    nonDifferentiablePoints: nonDiffPts,
    inflectionPoints,
    increasingIntervals: incIntervals,
    decreasingIntervals: decIntervals,
    concaveUpIntervals: cupIntervals,
    concaveDownIntervals: cdwnIntervals,
    signPositiveIntervals: signPos,
    signNegativeIntervals: signNeg,
    asymptotes,
    discontinuities,
    limits: {
      plusInf: limPos.text,
      minusInf: limNeg.text,
      zeroLeft,
      zeroRight,
    },
    endBehavior,
    parity,
    periodicity,
    continuitySummary,
    recommendedViewport,
    keyFeaturesViewport,
    features,
  };
}

export function findIntersections(
  expr1: string,
  expr2: string,
  xMin = -10,
  xMax = 10,
  samples = 500,
  displayMode: AnswerDisplayMode = 'auto',
  precision = 4
): AnalysisPoint[] {
  const f = compileSafeFn(expr1);
  const g = compileSafeFn(expr2);
  if (!f || !g) return [];
  const diff = (x: number) => {
    const a = f.eval(x);
    const b = g.eval(x);
    return Number.isFinite(a) && Number.isFinite(b) ? a - b : NaN;
  };
  const step = (xMax - xMin) / samples;
  const xs: number[] = [];
  for (let i = 0; i < samples; i++) {
    const a = xMin + i * step;
    const b = a + step;
    const da = diff(a);
    const db = diff(b);
    if (!Number.isFinite(da) || !Number.isFinite(db)) continue;
    if (Math.abs(da) < 1e-8) xs.push(a);
    else if (da * db < 0) {
      const r = bisectRoot(diff, a, b);
      if (r !== null && Math.abs(diff(r)) < 1e-3) xs.push(r);
    }
  }
  return dedupeNumbers(xs, 1e-2).map((ix) => {
    const iy = f.eval(ix);
    const iyClean = Math.abs(iy) < 1e-9 ? 0 : iy;
    const ixf = fmtRadicalOrNum(ix, precision, displayMode);
    const iyf = fmtRadicalOrNum(iyClean, precision, displayMode);
    return {
      x: ix,
      y: iyClean,
      exactLabel: ixf.isExact && iyf.isExact ? `(${ixf.text}, ${iyf.text})` : undefined,
      approxLabel: `(${ixf.text}, ${iyf.text})`,
      note: 'Intersection f(x) = g(x)',
    };
  });
}

export function formatLinearLine(slope: number, x0: number, y0: number): string {
  const b = y0 - slope * x0;
  const mClean = Math.abs(slope) < 1e-9 ? 0 : slope;
  const bClean = Math.abs(b) < 1e-9 ? 0 : b;
  if (mClean === 0) return `y = ${fmtNum(bClean, 4)}`;
  const mStr = mClean === 1 ? '' : mClean === -1 ? '−' : fmtNum(mClean, 4);
  if (bClean === 0) return `y = ${mStr}x`;
  return `y = ${mStr}x ${bClean > 0 ? '+' : '−'} ${fmtNum(Math.abs(bClean), 4)}`;
}

export function computeMeasurements(
  rawExpr: string,
  options: { a: number; b: number; x0: number; secondExpr?: string; precision?: number }
): FunctionMeasurements {
  const { a, b, x0, secondExpr } = options;
  const warnings: string[] = [];
  const fComp = compileSafeFn(rawExpr);
  if (!fComp) {
    return {
      valid: false,
      error: 'Unable to parse function for measurements.',
      a, b, x0, secondExpr,
      arcLength: null, signedArea: null, absArea: null, areaBetween: null,
      volumeRevX: null, volumeRevY: null, surfaceRevX: null,
      fx0: null, slopeAtX0: null, tangentSlope: null, normalSlope: null,
      tangentEquation: '—', normalEquation: '—',
      methodNote: 'Composite Simpson quadrature', warnings: ['Invalid expression'],
    };
  }
  const f = fComp.eval;
  const gComp = secondExpr?.trim() ? compileSafeFn(secondExpr) : null;
  const g = gComp ? gComp.eval : null;

  const signedArea = simpsonIntegrate(f, a, b, 400);
  const absArea = simpsonIntegrate((x) => Math.abs(f(x)), a, b, 400);
  const areaBetween = g ? simpsonIntegrate((x) => Math.abs(f(x) - g(x)), a, b, 400) : null;
  const arcLength = simpsonIntegrate((x) => {
    const dy = numericDeriv1(f, x);
    return Number.isFinite(dy) ? Math.sqrt(1 + dy * dy) : NaN;
  }, a, b, 400);
  const volumeRevX = simpsonIntegrate((x) => {
    const y = f(x);
    return Number.isFinite(y) ? Math.PI * y * y : NaN;
  }, a, b, 400);
  const volumeRevY = simpsonIntegrate((x) => {
    const y = f(x);
    return Number.isFinite(y) ? 2 * Math.PI * Math.abs(x) * Math.abs(y) : NaN;
  }, a, b, 400);
  if (a < 0 && b > 0) {
    warnings.push('Interval crosses x = 0; V_y uses cylindrical shell radius |x|.');
  }
  const surfaceRevX = simpsonIntegrate((x) => {
    const y = f(x);
    const dy = numericDeriv1(f, x);
    return Number.isFinite(y) && Number.isFinite(dy) ? 2 * Math.PI * Math.abs(y) * Math.sqrt(1 + dy * dy) : NaN;
  }, a, b, 400);

  const fx0Raw = f(x0);
  const fx0 = Number.isFinite(fx0Raw) ? fx0Raw : null;
  const slopeRaw = fx0 !== null ? numericDeriv1(f, x0) : NaN;
  const slopeAtX0 = Number.isFinite(slopeRaw) ? slopeRaw : null;

  let tangentEquation = 'Undefined';
  let normalEquation = 'Undefined';
  let normalSlope: number | null = null;
  if (fx0 !== null && slopeAtX0 !== null) {
    tangentEquation = formatLinearLine(slopeAtX0, x0, fx0);
    if (Math.abs(slopeAtX0) < 1e-9) {
      normalEquation = `x = ${fmtNum(x0, 4)} (vertical)`;
      normalSlope = null;
    } else {
      normalSlope = -1 / slopeAtX0;
      normalEquation = formatLinearLine(normalSlope, x0, fx0);
    }
  } else {
    warnings.push(`Function or derivative is undefined at x₀ = ${fmtNum(x0)}.`);
  }

  return {
    valid: true,
    a,
    b,
    x0,
    secondExpr,
    arcLength,
    signedArea,
    absArea,
    areaBetween,
    volumeRevX: volumeRevX !== null ? Math.abs(volumeRevX) : null,
    volumeRevY: volumeRevY !== null ? Math.abs(volumeRevY) : null,
    surfaceRevX: surfaceRevX !== null ? Math.abs(surfaceRevX) : null,
    fx0,
    slopeAtX0,
    tangentSlope: slopeAtX0,
    normalSlope,
    tangentEquation,
    normalEquation,
    methodNote: 'Composite Simpson quadrature (n = 400 subintervals) — Approximate',
    warnings,
  };
}
