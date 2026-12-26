import * as math from 'mathjs';
import {
  analyzeFunction,
  compileSafeFn,
  computeMeasurements,
  findIntersections,
  fmtNum,
  formatIntervalsList,
  sanitizeForMathjs,
  simpsonIntegrate,
} from './functionAnalysis';
import { MathEngineError, toLatexSafe, toMathDisplay } from './normalizer';
import { ConceptItem, GraphPayload, StepItem } from './types';

function splitArgsTopLevel(raw: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function evalNum(expr: string): number {
  const clean = sanitizeForMathjs(expr);
  const v = math.evaluate(clean);
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) {
    throw new MathEngineError(`Expected a finite numeric value for "${expr}".`, 'INVALID_NUMBER');
  }
  return n;
}

function parseList(raw: string): string[] {
  const s = raw.trim();
  if (s.startsWith('[') && s.endsWith(']')) {
    return splitArgsTopLevel(s.slice(1, -1));
  }
  return splitArgsTopLevel(s);
}

function compileMultiFn(expr: string): (scope: Record<string, number>) => number {
  const clean = sanitizeForMathjs(expr);
  const compiled = math.compile(clean);
  return (scope: Record<string, number>) => {
    try {
      const r = compiled.evaluate(scope);
      if (typeof r === 'number' && Number.isFinite(r)) return r;
      return NaN;
    } catch {
      return NaN;
    }
  };
}

const GAUSS_8_X = [
  -0.9602898564975363, -0.7966664774136267, -0.525532409916329, -0.1834346424956498,
  0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363,
];
const GAUSS_8_W = [
  0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.362683783378362,
  0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763,
];

function gaussLegendre1D(f: (x: number) => number, a: number, b: number): number {
  const mid = (a + b) / 2;
  const half = (b - a) / 2;
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    sum += GAUSS_8_W[i] * f(mid + half * GAUSS_8_X[i]);
  }
  return half * sum;
}

function compositeGauss1D(f: (x: number) => number, a: number, b: number, panels: number): number {
  const h = (b - a) / panels;
  let sum = 0;
  for (let i = 0; i < panels; i++) {
    sum += gaussLegendre1D(f, a + i * h, a + (i + 1) * h);
  }
  return sum;
}

export function solveRK4(
  dyExpr: string,
  t0: number,
  y0: number,
  tEnd: number,
  stepSize?: number
): { ts: number[]; ys: number[]; yEnd: number; h: number; stepsCount: number } {
  const fn = compileMultiFn(dyExpr);
  const span = tEnd - t0;
  const stepsCount = stepSize && stepSize > 0 ? Math.min(2000, Math.max(4, Math.ceil(Math.abs(span) / stepSize))) : 100;
  const h = span / stepsCount;
  const ts: number[] = [t0];
  const ys: number[] = [y0];
  let t = t0;
  let y = y0;
  for (let i = 0; i < stepsCount; i++) {
    const k1 = fn({ t, x: t, y });
    const k2 = fn({ t: t + h / 2, x: t + h / 2, y: y + (h / 2) * k1 });
    const k3 = fn({ t: t + h / 2, x: t + h / 2, y: y + (h / 2) * k2 });
    const k4 = fn({ t: t + h, x: t + h, y: y + h * k3 });
    if (!Number.isFinite(k1) || !Number.isFinite(k2) || !Number.isFinite(k3) || !Number.isFinite(k4)) {
      throw new MathEngineError(`ODE became singular or non-finite near t = ${fmtNum(t, 4)}.`, 'ODE_SINGULAR');
    }
    y = y + (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
    t = t0 + (i + 1) * h;
    ts.push(t);
    ys.push(y);
  }
  return { ts, ys, yEnd: y, h, stepsCount };
}

export function solveBVPShooting(
  yppExpr: string,
  a: number,
  ya: number,
  b: number,
  yb: number,
  stepsCount = 100
): { ts: number[]; ys: number[]; v0: number; error: number; iterations: number; converged: boolean } {
  const fn = compileMultiFn(yppExpr);
  const h = (b - a) / stepsCount;
  const integrate = (v0: number) => {
    const ts = [a];
    const ys = [ya];
    let t = a;
    let y = ya;
    let v = v0;
    for (let i = 0; i < stepsCount; i++) {
      const k1y = v;
      const k1v = fn({ t, x: t, y, yp: v, v });
      const k2y = v + (h / 2) * k1v;
      const k2v = fn({ t: t + h / 2, x: t + h / 2, y: y + (h / 2) * k1y, yp: v + (h / 2) * k1v, v: v + (h / 2) * k1v });
      const k3y = v + (h / 2) * k2v;
      const k3v = fn({ t: t + h / 2, x: t + h / 2, y: y + (h / 2) * k2y, yp: v + (h / 2) * k2v, v: v + (h / 2) * k2v });
      const k4y = v + h * k3v;
      const k4v = fn({ t: t + h, x: t + h, y: y + h * k3y, yp: v + h * k3v, v: v + h * k3v });
      y += (h / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);
      v += (h / 6) * (k1v + 2 * k2v + 2 * k3v + k4v);
      t = a + (i + 1) * h;
      ts.push(t);
      ys.push(y);
    }
    return { ts, ys, residual: y - yb };
  };

  let s0 = (yb - ya) / (b - a || 1);
  let s1 = s0 + 1;
  let r0 = integrate(s0);
  let r1 = integrate(s1);
  let iter = 1;
  let converged = Math.abs(r1.residual) < 1e-6;
  for (iter = 2; iter <= 40 && !converged; iter++) {
    const denom = r1.residual - r0.residual;
    if (Math.abs(denom) < 1e-14 || !Number.isFinite(denom)) break;
    const s2 = s1 - (r1.residual * (s1 - s0)) / denom;
    s0 = s1;
    r0 = r1;
    s1 = s2;
    r1 = integrate(s1);
    if (Math.abs(r1.residual) < 1e-6) {
      converged = true;
      break;
    }
  }
  return {
    ts: r1.ts,
    ys: r1.ys,
    v0: s1,
    error: Math.abs(r1.residual),
    iterations: iter,
    converged,
  };
}

export function rootBisection(
  expr: string,
  a0: number,
  b0: number,
  tol = 1e-8,
  maxIter = 100
): { root: number; fRoot: number; iterations: number; error: number; converged: boolean; history: string[] } {
  const f = compileSafeFn(expr);
  if (!f) throw new MathEngineError('Invalid function expression.', 'INVALID_EXPR');
  let a = a0;
  let b = b0;
  let fa = f.eval(a);
  let fb = f.eval(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) {
    throw new MathEngineError('Function is undefined at bracket endpoints.', 'DOMAIN_ERROR');
  }
  if (Math.abs(fa) <= tol) {
    return { root: a, fRoot: fa, iterations: 0, error: 0, converged: true, history: [] };
  }
  if (Math.abs(fb) <= tol) {
    return { root: b, fRoot: fb, iterations: 0, error: 0, converged: true, history: [] };
  }
  if (fa * fb > 0) {
    throw new MathEngineError(
      `Bisection requires opposite signs at endpoints: f(${fmtNum(a)}) = ${fmtNum(fa, 4)}, f(${fmtNum(b)}) = ${fmtNum(fb, 4)}.`,
      'BRACKET_ERROR'
    );
  }
  const history: string[] = [];
  let mid = (a + b) / 2;
  let fm = f.eval(mid);
  let iter = 0;
  let converged = false;
  for (iter = 1; iter <= maxIter; iter++) {
    mid = (a + b) / 2;
    fm = f.eval(mid);
    const err = Math.abs(b - a) / 2;
    if (iter <= 6) history.push(`k=${iter}: x=${fmtNum(mid, 6)}, f=${fmtNum(fm, 5)}, err=${err.toExponential(1)}`);
    if (!Number.isFinite(fm)) {
      throw new MathEngineError(`Undefined value encountered at x = ${fmtNum(mid, 5)}.`, 'DOMAIN_ERROR');
    }
    if (Math.abs(fm) < tol || err < tol) {
      converged = true;
      break;
    }
    if (fa * fm < 0) {
      b = mid;
      fb = fm;
    } else {
      a = mid;
      fa = fm;
    }
  }
  return { root: mid, fRoot: fm, iterations: iter, error: Math.abs(b - a) / 2, converged, history };
}

export function rootNewton(
  expr: string,
  x0: number,
  tol = 1e-8,
  maxIter = 60
): { root: number; fRoot: number; iterations: number; error: number; converged: boolean; derivExpr: string; history: string[] } {
  const f = compileSafeFn(expr);
  if (!f) throw new MathEngineError('Invalid function expression.', 'INVALID_EXPR');
  let dfFn = (x: number) => {
    const h = Math.max(1e-6, Math.abs(x) * 1e-6);
    return (f.eval(x + h) - f.eval(x - h)) / (2 * h);
  };
  let derivExpr = "numerical f'(x)";
  try {
    const dNode = math.derivative(f.sanitized, 'x');
    const dComp = dNode.compile();
    derivExpr = dNode.toString();
    dfFn = (x: number) => {
      const r = dComp.evaluate({ x });
      return typeof r === 'number' && Number.isFinite(r) ? r : NaN;
    };
  } catch {}

  let x = x0;
  let fx = f.eval(x);
  let err = Infinity;
  let converged = false;
  let iter = 0;
  const history: string[] = [];

  for (iter = 1; iter <= maxIter; iter++) {
    const dfx = dfFn(x);
    if (!Number.isFinite(dfx) || Math.abs(dfx) < 1e-14) {
      throw new MathEngineError(`Zero or undefined derivative at x = ${fmtNum(x, 6)}. Try another initial guess x₀.`, 'ZERO_DERIVATIVE');
    }
    const xNext = x - fx / dfx;
    err = Math.abs(xNext - x);
    x = xNext;
    fx = f.eval(x);
    if (iter <= 6) history.push(`k=${iter}: x=${fmtNum(x, 7)}, f=${fmtNum(fx, 5)}, |Δx|=${err.toExponential(1)}`);
    if (!Number.isFinite(fx)) {
      throw new MathEngineError(`Iteration diverged to non-finite value near x = ${fmtNum(x, 5)}.`, 'DIVERGED');
    }
    if (Math.abs(fx) < tol || err < tol) {
      converged = true;
      break;
    }
  }
  return { root: x, fRoot: fx, iterations: iter, error: err, converged, derivExpr, history };
}

export function rootSecant(
  expr: string,
  x0: number,
  x1: number,
  tol = 1e-8,
  maxIter = 60
): { root: number; fRoot: number; iterations: number; error: number; converged: boolean; history: string[] } {
  const f = compileSafeFn(expr);
  if (!f) throw new MathEngineError('Invalid function expression.', 'INVALID_EXPR');
  let a = x0;
  let b = x1;
  let fa = f.eval(a);
  let fb = f.eval(b);
  let err = Infinity;
  let converged = false;
  let iter = 0;
  const history: string[] = [];

  for (iter = 1; iter <= maxIter; iter++) {
    const denom = fb - fa;
    if (Math.abs(denom) < 1e-14 || !Number.isFinite(denom)) {
      throw new MathEngineError('Secant denominator approached zero (f(xₖ) ≈ f(xₖ₋₁)).', 'SECANT_FLAT');
    }
    const c = b - (fb * (b - a)) / denom;
    err = Math.abs(c - b);
    a = b;
    fa = fb;
    b = c;
    fb = f.eval(b);
    if (iter <= 6) history.push(`k=${iter}: x=${fmtNum(b, 7)}, f=${fmtNum(fb, 5)}, |Δx|=${err.toExponential(1)}`);
    if (!Number.isFinite(fb)) {
      throw new MathEngineError('Secant iteration diverged.', 'DIVERGED');
    }
    if (Math.abs(fb) < tol || err < tol) {
      converged = true;
      break;
    }
  }
  return { root: b, fRoot: fb, iterations: iter, error: err, converged, history };
}

export function goldenSectionOptimize(
  expr: string,
  a0: number,
  b0: number,
  mode: 'min' | 'max',
  tol = 1e-7
): { xOpt: number; fOpt: number; iterations: number } {
  const fRaw = compileSafeFn(expr);
  if (!fRaw) throw new MathEngineError('Invalid objective function.', 'INVALID_EXPR');
  const f = (x: number) => (mode === 'min' ? fRaw.eval(x) : -fRaw.eval(x));
  const phi = (Math.sqrt(5) - 1) / 2;
  let a = Math.min(a0, b0);
  let b = Math.max(a0, b0);
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let fc = f(c);
  let fd = f(d);
  let iter = 0;
  for (iter = 1; iter <= 120; iter++) {
    if (Math.abs(b - a) < tol) break;
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = f(d);
    }
  }
  const xOpt = (a + b) / 2;
  return { xOpt, fOpt: fRaw.eval(xOpt), iterations: iter };
}

function nelderMead(
  obj: (v: number[]) => number,
  start: number[],
  maxIter = 400,
  tol = 1e-7
): { x: number[]; fx: number; iterations: number; converged: boolean } {
  const n = start.length;
  const simplex: Array<{ x: number[]; f: number }> = [{ x: [...start], f: obj(start) }];
  for (let i = 0; i < n; i++) {
    const p = [...start];
    p[i] = Math.abs(p[i]) > 1e-4 ? p[i] * 1.15 : 0.5;
    simplex.push({ x: p, f: obj(p) });
  }
  let iter = 0;
  let converged = false;
  for (iter = 1; iter <= maxIter; iter++) {
    simplex.sort((a, b) => a.f - b.f);
    const spread = Math.max(
      ...simplex.map((s) => Math.sqrt(s.x.reduce((acc, v, j) => acc + (v - simplex[0].x[j]) ** 2, 0)))
    );
    if (spread < tol && Math.abs(simplex[n].f - simplex[0].f) < tol) {
      converged = true;
      break;
    }
    const centroid = Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) centroid[j] += simplex[i].x[j] / n;

    const xr = centroid.map((c, j) => c + 1.0 * (c - simplex[n].x[j]));
    const fr = obj(xr);
    if (fr >= simplex[0].f && fr < simplex[n - 1].f) {
      simplex[n] = { x: xr, f: fr };
    } else if (fr < simplex[0].f) {
      const xe = centroid.map((c, j) => c + 2.0 * (xr[j] - c));
      const fe = obj(xe);
      simplex[n] = fe < fr ? { x: xe, f: fe } : { x: xr, f: fr };
    } else {
      const xc = centroid.map((c, j) => c + 0.5 * (simplex[n].x[j] - c));
      const fc = obj(xc);
      if (fc < simplex[n].f) {
        simplex[n] = { x: xc, f: fc };
      } else {
        for (let i = 1; i <= n; i++) {
          simplex[i].x = simplex[0].x.map((x0, j) => x0 + 0.5 * (simplex[i].x[j] - x0));
          simplex[i].f = obj(simplex[i].x);
        }
      }
    }
  }
  simplex.sort((a, b) => a.f - b.f);
  return { x: simplex[0].x, fx: simplex[0].f, iterations: iter, converged };
}

const ADV_CALC_REGEX =
  /^(ode|ivp|bvp|bisection|newton|secant|dblint|tplint|lineint|surfint|arclength|revvolume|revsurface|minimize|maximize|grad|gradient|jacobian|hessian|divergence|div|curl|nthderiv|tangent|normal|analyze|domain|range|asymptotes|continuity|extrema|inflection|intersect)\s*\(/i;

export function isAdvancedCalculusExpression(norm: string): boolean {
  return ADV_CALC_REGEX.test(norm.trim());
}

export interface AdvancedCalcOutput {
  problemTypeLabel: string;
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  graph: GraphPayload | null;
}

export function solveAdvancedCalculus(
  norm: string,
  precision = 6,
  includeGraph = true,
  xMin = -10,
  xMax = 10
): AdvancedCalcOutput {
  const m = norm.trim().match(/^([a-zA-Z]+)\s*\(([\s\S]*)\)$/);
  if (!m) {
    throw new MathEngineError('Invalid advanced calculus syntax.', 'INVALID_SYNTAX');
  }
  const fn = m[1].toLowerCase();
  const args = splitArgsTopLevel(m[2]);
  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [];
  const warnings: string[] = [];

  // 1. ODE IVP (RK4): ode(dy/dt, t0, y0, tEnd, h?)
  if (fn === 'ode' || fn === 'ivp') {
    if (args.length < 4) throw new MathEngineError('Use ode(dyExpr, t0, y0, tEnd, h?). Example: ode(-2*y + t, 0, 1, 2, 0.05)', 'INVALID_ARGS');
    const dyExpr = args[0];
    const t0 = evalNum(args[1]);
    const y0 = evalNum(args[2]);
    const tEnd = evalNum(args[3]);
    const h = args[4] ? evalNum(args[4]) : undefined;
    const res = solveRK4(dyExpr, t0, y0, tEnd, h);
    // Estimate local stiffness ∂f/∂y at initial condition to warn about RK4 stability violations (|h·λ| > 2.785)
    let estLambda = NaN;
    try {
      const fMulti = compileMultiFn(dyExpr);
      const eps = 1e-6 * Math.max(1, Math.abs(y0));
      estLambda = (fMulti({ t: t0, x: t0, y: y0 + eps }) - fMulti({ t: t0, x: t0, y: y0 - eps })) / (2 * eps);
    } catch {
      estLambda = NaN;
    }
    const hAbs = Math.abs(res.h);
    const stabilityNum = Number.isFinite(estLambda) ? hAbs * Math.abs(estLambda) : NaN;
    const isUnstableGrowth =
      Number.isFinite(estLambda) &&
      estLambda < 0 &&
      (stabilityNum > 2.785 || (Math.abs(res.yEnd) > 10 * Math.max(1, Math.abs(y0)) && Math.abs(res.yEnd) > 100));
    if (isUnstableGrowth) {
      const maxSafeH = Number((2.785 / Math.abs(estLambda)).toPrecision(3));
      warnings.push(
        `Numerical instability detected: stiff ODE with λ ≈ ${fmtNum(estLambda, 4)} and step h = ${fmtNum(hAbs, 4)} gives |h·λ| ≈ ${fmtNum(stabilityNum, 3)} > 2.785 (outside the RK4 stability region). Reduce step size below h < ${maxSafeH} (or use an implicit stiff solver).`
      );
    }
    const sampleIdx = [0, Math.floor(res.stepsCount * 0.25), Math.floor(res.stepsCount * 0.5), Math.floor(res.stepsCount * 0.75), res.stepsCount];
    const samplesText = sampleIdx.map((i) => `y(${fmtNum(res.ts[i], 3)}) ≈ ${fmtNum(res.ys[i], 5)}`).join(', ');
    steps.push({
      step: 1,
      title: 'Runge–Kutta 4th Order (RK4) Integration',
      rule: isUnstableGrowth ? 'ODE Initial Value Problem (UNSTABLE STEP)' : 'ODE Initial Value Problem (Approximate)',
      explanation: `Integrated y' = ${toMathDisplay(dyExpr)} from t₀=${t0} (y₀=${y0}) to t=${tEnd} with step h=${fmtNum(res.h, 5)} (${res.stepsCount} steps).${isUnstableGrowth ? ` WARNING: |h·λ| ≈ ${fmtNum(stabilityNum, 3)} exceeds RK4 stability limit 2.785!` : ''}`,
      expression: `y(${fmtNum(tEnd, 4)}) ≈ ${fmtNum(res.yEnd, precision)}${isUnstableGrowth ? ' [Unstable]' : ''}`,
      latex: `y(${fmtNum(tEnd, 4)}) \\approx ${fmtNum(res.yEnd, precision)}${isUnstableGrowth ? '\\;\\text{[Unstable]}' : ''}`,
    });
    steps.push({
      step: 2,
      title: 'Solution Trajectory Samples',
      rule: 'RK4 Table',
      explanation: samplesText,
      expression: samplesText,
      latex: `\\text{${res.stepsCount} RK4 steps, } h = ${fmtNum(res.h, 5)}`,
    });
    concepts.push({ label: 'ODE Initial Value Problem (RK4)', category: 'calculus' });
    const graph: GraphPayload | null = includeGraph
      ? {
          kind: 'function2d',
          title: `ODE Solution y(t) — y' = ${toMathDisplay(dyExpr)}`,
          xRange: [Math.min(t0, tEnd), Math.max(t0, tEnd)],
          traces: [
            {
              x: res.ts,
              y: res.ys,
              mode: 'lines',
              name: 'y(t) [RK4]',
              line: { color: '#1685F8', width: 2.5 },
            },
            {
              x: [t0, tEnd],
              y: [y0, res.yEnd],
              mode: 'markers',
              name: 'Endpoints',
              marker: { color: '#22C55E', size: 8 },
            },
          ],
          caption: `Approximate RK4 (${res.stepsCount} steps, h = ${fmtNum(res.h, 5)})`,
        }
      : null;
    return {
      problemTypeLabel: 'ODE Solver (IVP · RK4)',
      finalAnswer: `${fmtNum(res.yEnd, precision)}`,
      finalDisplay: `y(${fmtNum(tEnd, 4)}) ≈ ${fmtNum(res.yEnd, precision)} [Approximate, RK4]`,
      finalLatex: `y(${fmtNum(tEnd, 4)}) \\approx ${fmtNum(res.yEnd, precision)}`,
      steps,
      concepts,
      warnings,
      graph,
    };
  }

  // 2. ODE BVP (Shooting method): bvp(yppExpr, a, ya, b, yb)
  if (fn === 'bvp') {
    if (args.length < 5) throw new MathEngineError('Use bvp(yppExpr, a, ya, b, yb). Example: bvp(-y, 0, 0, pi/2, 1)', 'INVALID_ARGS');
    const yppExpr = args[0];
    const a = evalNum(args[1]);
    const ya = evalNum(args[2]);
    const b = evalNum(args[3]);
    const yb = evalNum(args[4]);
    const res = solveBVPShooting(yppExpr, a, ya, b, yb);
    if (!res.converged) warnings.push(`Shooting method did not reach 1e-6 residual (err = ${res.error.toExponential(2)}).`);
    steps.push({
      step: 1,
      title: 'Shooting Method (RK4 + Secant)',
      rule: '2nd-Order Boundary Value Problem',
      explanation: `Solved y'' = ${toMathDisplay(yppExpr)} with y(${fmtNum(a)})=${ya}, y(${fmtNum(b)})=${yb}. Initial slope y'(${fmtNum(a)}) ≈ ${fmtNum(res.v0, precision)}.`,
      expression: `y'(${fmtNum(a)}) ≈ ${fmtNum(res.v0, precision)}`,
      latex: `y'(${fmtNum(a)}) \\approx ${fmtNum(res.v0, precision)}`,
    });
    steps.push({
      step: 2,
      title: 'Convergence Diagnostics',
      rule: 'Boundary Residual',
      explanation: `Status: ${res.converged ? 'Converged' : 'Did not converge'} in ${res.iterations} iterations. Boundary error |y(b) − y_b| = ${res.error.toExponential(2)}.`,
      expression: `${res.converged ? 'Converged' : 'Max iter'}, err = ${res.error.toExponential(2)}`,
      latex: `\\text{err} = ${res.error.toExponential(2)}`,
    });
    concepts.push({ label: 'Boundary Value Problem (Shooting)', category: 'calculus' });
    const graph: GraphPayload | null = includeGraph
      ? {
          kind: 'function2d',
          title: `BVP Solution y(t) — y'' = ${toMathDisplay(yppExpr)}`,
          xRange: [Math.min(a, b), Math.max(a, b)],
          traces: [
            { x: res.ts, y: res.ys, mode: 'lines', name: 'y(t)', line: { color: '#1685F8', width: 2.5 } },
            { x: [a, b], y: [ya, yb], mode: 'markers', name: 'Boundary Conditions', marker: { color: '#F59E0B', size: 9 } },
          ],
          caption: `Shooting method — ${res.converged ? 'Converged' : 'Not converged'} (${res.iterations} iters)`,
        }
      : null;
    return {
      problemTypeLabel: 'ODE Solver (BVP · Shooting)',
      finalAnswer: `y'(${fmtNum(a)}) ≈ ${fmtNum(res.v0, precision)}`,
      finalDisplay: `y'(${fmtNum(a)}) ≈ ${fmtNum(res.v0, precision)} (${res.converged ? 'Converged' : 'Not converged'}, err=${res.error.toExponential(2)})`,
      finalLatex: `y'(${fmtNum(a)}) \\approx ${fmtNum(res.v0, precision)}`,
      steps,
      concepts,
      warnings,
      graph,
    };
  }

  // 3. Numerical Root-Finding: bisection / newton / secant
  if (fn === 'bisection' || fn === 'secant') {
    if (args.length < 3) throw new MathEngineError(`Use ${fn}(expr, a, b, tol?, maxIter?).`, 'INVALID_ARGS');
    const expr = args[0];
    const a = evalNum(args[1]);
    const b = evalNum(args[2]);
    const tol = args[3] ? evalNum(args[3]) : 1e-8;
    const maxIter = args[4] ? Math.round(evalNum(args[4])) : 80;
    const res = fn === 'bisection' ? rootBisection(expr, a, b, tol, maxIter) : rootSecant(expr, a, b, tol, maxIter);
    steps.push({
      step: 1,
      title: `${fn === 'bisection' ? 'Bisection' : 'Secant'} Method Iterations`,
      rule: `tol = ${tol.toExponential(1)}, maxIter = ${maxIter}`,
      explanation: `Status: ${res.converged ? 'Converged' : 'Did not converge'} after ${res.iterations} iterations. Error estimate ≈ ${res.error.toExponential(2)}, |f(r)| = ${Math.abs(res.fRoot).toExponential(2)}.`,
      expression: res.history.join(' | ') || `x ≈ ${fmtNum(res.root, precision)}`,
      latex: `x \\approx ${fmtNum(res.root, precision)}`,
    });
    concepts.push({ label: `${fn === 'bisection' ? 'Bisection' : 'Secant'} Root-Finding`, category: 'calculus' });
    return {
      problemTypeLabel: `Numerical Root (${fn === 'bisection' ? 'Bisection' : 'Secant'})`,
      finalAnswer: `${fmtNum(res.root, precision)}`,
      finalDisplay: `x ≈ ${fmtNum(res.root, precision)} [${res.converged ? 'Converged' : 'Max Iter'}, ${res.iterations} iters, err=${res.error.toExponential(1)}]`,
      finalLatex: `x \\approx ${fmtNum(res.root, precision)}`,
      steps,
      concepts,
      warnings: res.converged ? [] : ['Maximum iterations reached before hitting tolerance.'],
      graph: null,
    };
  }

  if (fn === 'newton') {
    if (args.length < 2) throw new MathEngineError('Use newton(expr, x0, tol?, maxIter?). Example: newton(x^3 - 2*x - 5, 2)', 'INVALID_ARGS');
    const expr = args[0];
    const x0 = evalNum(args[1]);
    const tol = args[2] ? evalNum(args[2]) : 1e-8;
    const maxIter = args[3] ? Math.round(evalNum(args[3])) : 60;
    const res = rootNewton(expr, x0, tol, maxIter);
    steps.push({
      step: 1,
      title: 'Newton–Raphson Update Rule',
      rule: 'xₖ₊₁ = xₖ − f(xₖ)/f′(xₖ)',
      explanation: `Using derivative f'(x) = ${toMathDisplay(res.derivExpr)} from x₀ = ${x0}. Status: ${res.converged ? 'Converged' : 'Did not converge'} (${res.iterations} iters, err=${res.error.toExponential(2)}).`,
      expression: res.history.join(' | ') || `x ≈ ${fmtNum(res.root, precision)}`,
      latex: `x \\approx ${fmtNum(res.root, precision)}`,
    });
    concepts.push({ label: 'Newton–Raphson Method', category: 'calculus' });
    return {
      problemTypeLabel: 'Numerical Root (Newton–Raphson)',
      finalAnswer: `${fmtNum(res.root, precision)}`,
      finalDisplay: `x ≈ ${fmtNum(res.root, precision)} [${res.converged ? 'Converged' : 'Max Iter'}, ${res.iterations} iters, err=${res.error.toExponential(1)}]`,
      finalLatex: `x \\approx ${fmtNum(res.root, precision)}`,
      steps,
      concepts,
      warnings: res.converged ? [] : ['Did not converge within maximum iterations.'],
      graph: null,
    };
  }

  // 4. Multiple & Vector Integrals
  if (fn === 'dblint') {
    if (args.length < 5) throw new MathEngineError('Use dblint(expr, x0, x1, y0, y1). Example: dblint(x^2 + y^2, 0, 1, 0, 1)', 'INVALID_ARGS');
    const f = compileMultiFn(args[0]);
    const x0 = evalNum(args[1]);
    const x1 = evalNum(args[2]);
    const y0 = evalNum(args[3]);
    const y1 = evalNum(args[4]);
    const panels = args[5] ? Math.min(24, Math.max(2, Math.round(evalNum(args[5])))) : 6;
    const val = compositeGauss1D((x) => compositeGauss1D((y) => f({ x, y }), y0, y1, panels), x0, x1, panels);
    steps.push({
      step: 1,
      title: '2D Gauss–Legendre Quadrature',
      rule: 'Double Integral (Approximate)',
      explanation: `Evaluated ∬ ${toMathDisplay(args[0])} dy dx over x ∈ [${x0}, ${x1}], y ∈ [${y0}, ${y1}] (${panels * 8}×${panels * 8} Gauss nodes).`,
      expression: fmtNum(val, precision),
      latex: `\\int_{${x0}}^{${x1}}\\int_{${y0}}^{${y1}} ${toLatexSafe(args[0])}\\,dy\\,dx \\approx ${fmtNum(val, precision)}`,
    });
    concepts.push({ label: 'Double Integral', category: 'calculus' });
    return {
      problemTypeLabel: 'Multiple Integral (Double)',
      finalAnswer: fmtNum(val, precision),
      finalDisplay: `${fmtNum(val, precision)} [Approximate, 2D Gauss–Legendre]`,
      finalLatex: `\\approx ${fmtNum(val, precision)}`,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  if (fn === 'tplint') {
    if (args.length < 7) throw new MathEngineError('Use tplint(expr, x0, x1, y0, y1, z0, z1). Example: tplint(x*y*z, 0, 1, 0, 1, 0, 1)', 'INVALID_ARGS');
    const f = compileMultiFn(args[0]);
    const x0 = evalNum(args[1]);
    const x1 = evalNum(args[2]);
    const y0 = evalNum(args[3]);
    const y1 = evalNum(args[4]);
    const z0 = evalNum(args[5]);
    const z1 = evalNum(args[6]);
    const val = compositeGauss1D(
      (x) => compositeGauss1D((y) => compositeGauss1D((z) => f({ x, y, z }), z0, z1, 2), y0, y1, 2),
      x0,
      x1,
      2
    );
    steps.push({
      step: 1,
      title: '3D Gauss–Legendre Quadrature',
      rule: 'Triple Integral (Approximate)',
      explanation: `Evaluated ∭ ${toMathDisplay(args[0])} dz dy dx over [${x0},${x1}]×[${y0},${y1}]×[${z0},${z1}].`,
      expression: fmtNum(val, precision),
      latex: `\\iiint ${toLatexSafe(args[0])}\\,dz\\,dy\\,dx \\approx ${fmtNum(val, precision)}`,
    });
    concepts.push({ label: 'Triple Integral', category: 'calculus' });
    return {
      problemTypeLabel: 'Multiple Integral (Triple)',
      finalAnswer: fmtNum(val, precision),
      finalDisplay: `${fmtNum(val, precision)} [Approximate, 3D Gauss–Legendre]`,
      finalLatex: `\\approx ${fmtNum(val, precision)}`,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  if (fn === 'lineint') {
    // lineint(fOrVecField, [x(t), y(t), z(t)?], t0, t1)
    if (args.length < 4) throw new MathEngineError('Use lineint(scalarOrField, [x(t), y(t)], t0, t1). Example: lineint(x + y, [cos(t), sin(t)], 0, pi)', 'INVALID_ARGS');
    const rList = parseList(args[1]).map(compileMultiFn);
    if (rList.length < 2) throw new MathEngineError('Curve r(t) must have 2 or 3 components.', 'INVALID_ARGS');
    const t0 = evalNum(args[2]);
    const t1 = evalNum(args[3]);
    const isVectorField = args[0].trim().startsWith('[');
    const derivR = (t: number) => {
      const h = 1e-5;
      return rList.map((rf) => (rf({ t: t + h }) - rf({ t: t - h })) / (2 * h));
    };
    const evalR = (t: number) => rList.map((rf) => rf({ t }));

    let integrand: (t: number) => number;
    let ruleLabel: string;
    if (isVectorField) {
      const Flist = parseList(args[0]).map(compileMultiFn);
      if (Flist.length !== rList.length) throw new MathEngineError('Vector field F and curve r(t) must have same dimension.', 'DIM_MISMATCH');
      ruleLabel = 'Vector Line Integral ∫ F(r(t)) · r′(t) dt';
      integrand = (t: number) => {
        const rv = evalR(t);
        const dr = derivR(t);
        const scope = { x: rv[0], y: rv[1], z: rv[2] ?? 0, t };
        return Flist.reduce((s, Fk, i) => s + Fk(scope) * dr[i], 0);
      };
    } else {
      const f = compileMultiFn(args[0]);
      ruleLabel = 'Scalar Line Integral ∫ f(r(t)) ||r′(t)|| ds';
      integrand = (t: number) => {
        const rv = evalR(t);
        const dr = derivR(t);
        const scope = { x: rv[0], y: rv[1], z: rv[2] ?? 0, t };
        const speed = Math.sqrt(dr.reduce((s, v) => s + v * v, 0));
        return f(scope) * speed;
      };
    }
    const val = simpsonIntegrate(integrand, t0, t1, 300);
    if (val === null) throw new MathEngineError('Line integral diverged or hit undefined point.', 'INTEGRAL_ERROR');
    steps.push({
      step: 1,
      title: ruleLabel,
      rule: 'Parametrized Simpson Quadrature',
      explanation: `Integrated along r(t) for t ∈ [${fmtNum(t0)}, ${fmtNum(t1)}].`,
      expression: fmtNum(val, precision),
      latex: `\\int_C \\approx ${fmtNum(val, precision)}`,
    });
    concepts.push({ label: isVectorField ? 'Vector Line Integral' : 'Scalar Line Integral', category: 'calculus' });
    return {
      problemTypeLabel: 'Line Integral',
      finalAnswer: fmtNum(val, precision),
      finalDisplay: `${fmtNum(val, precision)} [Approximate, ${isVectorField ? 'Work Integral' : 'Arc Integral'}]`,
      finalLatex: `\\approx ${fmtNum(val, precision)}`,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  if (fn === 'surfint') {
    // surfint(f(x,y,z), [x(u,v), y(u,v), z(u,v)], u0, u1, v0, v1)
    if (args.length < 6) throw new MathEngineError('Use surfint(f, [x(u,v),y(u,v),z(u,v)], u0, u1, v0, v1).', 'INVALID_ARGS');
    const f = compileMultiFn(args[0]);
    const rList = parseList(args[1]).map(compileMultiFn);
    if (rList.length !== 3) throw new MathEngineError('Surface parameterization r(u,v) must have 3 components.', 'INVALID_ARGS');
    const u0 = evalNum(args[2]);
    const u1 = evalNum(args[3]);
    const v0 = evalNum(args[4]);
    const v1 = evalNum(args[5]);
    const integrand = (u: number, v: number) => {
      const h = 1e-4;
      const p = rList.map((rf) => rf({ u, v }));
      const ru = rList.map((rf) => (rf({ u: u + h, v }) - rf({ u: u - h, v })) / (2 * h));
      const rv = rList.map((rf) => (rf({ u, v: v + h }) - rf({ u, v: v - h })) / (2 * h));
      const cx = ru[1] * rv[2] - ru[2] * rv[1];
      const cy = ru[2] * rv[0] - ru[0] * rv[2];
      const cz = ru[0] * rv[1] - ru[1] * rv[0];
      const dS = Math.sqrt(cx * cx + cy * cy + cz * cz);
      return f({ x: p[0], y: p[1], z: p[2], u, v }) * dS;
    };
    const val = compositeGauss1D((u) => compositeGauss1D((v) => integrand(u, v), v0, v1, 4), u0, u1, 4);
    steps.push({
      step: 1,
      title: 'Parametric Surface Integral ∬ f ||r_u × r_v|| du dv',
      rule: '2D Gauss–Legendre (Approximate)',
      explanation: `Evaluated over u ∈ [${u0}, ${u1}], v ∈ [${v0}, ${v1}].`,
      expression: fmtNum(val, precision),
      latex: `\\iint_S f\\,dS \\approx ${fmtNum(val, precision)}`,
    });
    concepts.push({ label: 'Surface Integral', category: 'calculus' });
    return {
      problemTypeLabel: 'Surface Integral',
      finalAnswer: fmtNum(val, precision),
      finalDisplay: `${fmtNum(val, precision)} [Approximate, Surface Integral]`,
      finalLatex: `\\approx ${fmtNum(val, precision)}`,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  // 5. Geometric Calculus: arclength, revvolume, revsurface
  if (fn === 'arclength' || fn === 'revvolume' || fn === 'revsurface') {
    if (args.length < 3) throw new MathEngineError(`Use ${fn}(expr, a, b).`, 'INVALID_ARGS');
    const expr = args[0];
    const a = evalNum(args[1]);
    const b = evalNum(args[2]);
    const axis = (args[3] || 'x').toLowerCase().trim();
    const meas = computeMeasurements(expr, { a, b, x0: (a + b) / 2 });
    if (!meas.valid) throw new MathEngineError(meas.error || 'Could not compute measurement.', 'INVALID_EXPR');
    let val: number | null = null;
    let label = '';
    let formula = '';
    if (fn === 'arclength') {
      val = meas.arcLength;
      label = 'Arc Length';
      formula = 'L = ∫ √(1 + [f′(x)]²) dx';
    } else if (fn === 'revvolume') {
      val = axis === 'y' ? meas.volumeRevY : meas.volumeRevX;
      label = `Volume of Revolution (${axis.toUpperCase()}-axis)`;
      formula = axis === 'y' ? 'V_y = 2π ∫ |x·f(x)| dx (Shell)' : 'V_x = π ∫ [f(x)]² dx (Disk)';
    } else {
      val = meas.surfaceRevX;
      label = 'Surface Area of Revolution (X-axis)';
      formula = 'S_x = 2π ∫ |f(x)| √(1 + [f′(x)]²) dx';
    }
    if (val === null) throw new MathEngineError('Integral failed to converge on this interval.', 'INTEGRAL_ERROR');
    steps.push({
      step: 1,
      title: label,
      rule: formula,
      explanation: `${meas.methodNote} over [${fmtNum(a)}, ${fmtNum(b)}].`,
      expression: fmtNum(val, precision),
      latex: `\\approx ${fmtNum(val, precision)}`,
    });
    concepts.push({ label, category: 'calculus' });
    return {
      problemTypeLabel: label,
      finalAnswer: fmtNum(val, precision),
      finalDisplay: `${fmtNum(val, precision)} units [Approximate]`,
      finalLatex: `\\approx ${fmtNum(val, precision)}`,
      steps,
      concepts,
      warnings: meas.warnings,
      graph: null,
    };
  }

  // 6. Optimization (1D, Multivariate, Constrained penalty)
  if (fn === 'minimize' || fn === 'maximize') {
    const mode = fn === 'minimize' ? 'min' : 'max';
    if (args.length < 3) throw new MathEngineError(`Use ${fn}(expr, a, b) for 1D or ${fn}(expr, x0, y0, constraint?) for 2D.`, 'INVALID_ARGS');
    const expr = args[0];
    const hasY = /\by\b/.test(sanitizeForMathjs(expr));
    if (!hasY && args.length === 3) {
      const a = evalNum(args[1]);
      const b = evalNum(args[2]);
      const opt = goldenSectionOptimize(expr, a, b, mode);
      steps.push({
        step: 1,
        title: `1D Golden-Section ${mode === 'min' ? 'Minimization' : 'Maximization'}`,
        rule: 'Derivative-Free Optimization',
        explanation: `Searched [${fmtNum(a)}, ${fmtNum(b)}] in ${opt.iterations} iterations.`,
        expression: `x* ≈ ${fmtNum(opt.xOpt, precision)}, f(x*) ≈ ${fmtNum(opt.fOpt, precision)}`,
        latex: `x^* \\approx ${fmtNum(opt.xOpt, precision)},\\; f(x^*) \\approx ${fmtNum(opt.fOpt, precision)}`,
      });
      concepts.push({ label: '1D Optimization', category: 'calculus' });
      return {
        problemTypeLabel: `Optimization (${mode === 'min' ? 'Minimize' : 'Maximize'})`,
        finalAnswer: `x* = ${fmtNum(opt.xOpt, precision)}, f* = ${fmtNum(opt.fOpt, precision)}`,
        finalDisplay: `x* ≈ ${fmtNum(opt.xOpt, precision)}, f(x*) ≈ ${fmtNum(opt.fOpt, precision)} [Approximate]`,
        finalLatex: `x^* \\approx ${fmtNum(opt.xOpt, precision)},\\; f^* \\approx ${fmtNum(opt.fOpt, precision)}`,
        steps,
        concepts,
        warnings,
        graph: null,
      };
    }

    // Multivariate / Constrained via penalty Nelder-Mead
    const fObj = compileMultiFn(expr);
    const x0 = evalNum(args[1]);
    const y0 = evalNum(args[2]);
    const constraintRaw = args[3]?.trim();
    let constraintFn: ((scope: Record<string, number>) => number) | null = null;
    if (constraintRaw) {
      const eqClean = constraintRaw.includes('=')
        ? `(${constraintRaw.split('=')[0]}) - (${constraintRaw.split('=')[1]})`
        : constraintRaw;
      constraintFn = compileMultiFn(eqClean);
    }
    const sign = mode === 'min' ? 1 : -1;
    const penaltyWeight = constraintFn ? 1e4 : 0;
    const nm = nelderMead(
      (v) => {
        const sc = { x: v[0], y: v[1] };
        const base = sign * fObj(sc);
        const pen = constraintFn ? penaltyWeight * constraintFn(sc) ** 2 : 0;
        return base + pen;
      },
      [x0, y0]
    );
    const fTrue = fObj({ x: nm.x[0], y: nm.x[1] });
    steps.push({
      step: 1,
      title: constraintFn ? 'Constrained Penalty Nelder–Mead' : 'Multivariate Nelder–Mead Optimization',
      rule: constraintFn ? `Subject to ${constraintRaw} = 0` : 'Unconstrained',
      explanation: `Status: ${nm.converged ? 'Converged' : 'Max iterations'} (${nm.iterations} iterations).`,
      expression: `(x*, y*) ≈ (${fmtNum(nm.x[0], precision)}, ${fmtNum(nm.x[1], precision)}), f* ≈ ${fmtNum(fTrue, precision)}`,
      latex: `(x^*,y^*) \\approx (${fmtNum(nm.x[0], precision)}, ${fmtNum(nm.x[1], precision)})`,
    });
    concepts.push({ label: constraintFn ? 'Constrained Optimization' : 'Multivariate Optimization', category: 'calculus' });
    return {
      problemTypeLabel: `Optimization (${constraintFn ? 'Constrained' : 'Multivariate'})`,
      finalAnswer: `(${fmtNum(nm.x[0], precision)}, ${fmtNum(nm.x[1], precision)}), f* = ${fmtNum(fTrue, precision)}`,
      finalDisplay: `(x*, y*) ≈ (${fmtNum(nm.x[0], precision)}, ${fmtNum(nm.x[1], precision)}), f* ≈ ${fmtNum(fTrue, precision)} [Approximate]`,
      finalLatex: `(x^*,y^*) \\approx (${fmtNum(nm.x[0], precision)}, ${fmtNum(nm.x[1], precision)})`,
      steps,
      concepts,
      warnings: constraintFn ? ['Constrained optimum uses quadratic penalty method (Approximate).'] : [],
      graph: null,
    };
  }

  // 7. Vector Calculus: grad, jacobian, hessian, divergence, curl
  if (fn === 'grad' || fn === 'gradient') {
    if (args.length < 1) throw new MathEngineError('Use grad(expr, [x, y, z]?).', 'INVALID_ARGS');
    const clean = sanitizeForMathjs(args[0]);
    const vars = args[1]
      ? parseList(args[1])
      : ['x', 'y', 'z'].filter((v) => new RegExp(`\\b${v}\\b`).test(clean));
    if (!vars.length) vars.push('x');
    const comps = vars.map((v) => math.simplify(math.derivative(clean, v)).toString());
    const vecStr = `⟨${comps.map(toMathDisplay).join(', ')}⟩`;
    steps.push({
      step: 1,
      title: 'Gradient Vector ∇f',
      rule: 'Partial Derivatives',
      explanation: `Differentiated with respect to (${vars.join(', ')}).`,
      expression: vecStr,
      latex: `\\nabla f = \\left\\langle ${comps.map((c) => toLatexSafe(c)).join(', ')} \\right\\rangle`,
    });
    concepts.push({ label: 'Gradient ∇f', category: 'calculus' });
    return {
      problemTypeLabel: 'Vector Calculus (Gradient)',
      finalAnswer: vecStr,
      finalDisplay: `∇f = ${vecStr}`,
      finalLatex: `\\nabla f = \\left\\langle ${comps.map((c) => toLatexSafe(c)).join(', ')} \\right\\rangle`,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  if (fn === 'jacobian') {
    if (args.length < 2) throw new MathEngineError('Use jacobian([f1, f2, ...], [x, y, ...]).', 'INVALID_ARGS');
    const fList = parseList(args[0]).map(sanitizeForMathjs);
    const vars = parseList(args[1]);
    const rows = fList.map((fi) => vars.map((v) => math.simplify(math.derivative(fi, v)).toString()));
    const matStr = `[${rows.map((r) => `[${r.join(', ')}]`).join(', ')}]`;
    const matLatex = `\\begin{bmatrix} ${rows.map((r) => r.map((c) => toLatexSafe(c)).join(' & ')).join(' \\\\ ')} \\end{bmatrix}`;
    steps.push({
      step: 1,
      title: 'Jacobian Matrix J(f)',
      rule: 'J_ij = ∂f_i / ∂x_j',
      explanation: `Computed ${fList.length}×${vars.length} matrix of first-order partial derivatives.`,
      expression: matStr,
      latex: matLatex,
    });
    concepts.push({ label: 'Jacobian Matrix', category: 'calculus' });
    return {
      problemTypeLabel: 'Vector Calculus (Jacobian)',
      finalAnswer: matStr,
      finalDisplay: `J = ${toMathDisplay(matStr)}`,
      finalLatex: `J = ${matLatex}`,
      steps,
      concepts,
      warnings,
      graph: { kind: 'matrix', title: 'Jacobian Matrix J', xRange: [-1, 1], traces: [], matrixRows: rows.map((r) => r.map(toMathDisplay)) },
    };
  }

  if (fn === 'hessian') {
    if (args.length < 1) throw new MathEngineError('Use hessian(expr, [x, y, ...]).', 'INVALID_ARGS');
    const clean = sanitizeForMathjs(args[0]);
    const vars = args[1] ? parseList(args[1]) : ['x', 'y'].filter((v) => new RegExp(`\\b${v}\\b`).test(clean));
    const rows = vars.map((vi) =>
      vars.map((vj) => math.simplify(math.derivative(math.derivative(clean, vi), vj)).toString())
    );
    const matStr = `[${rows.map((r) => `[${r.join(', ')}]`).join(', ')}]`;
    const matLatex = `\\begin{bmatrix} ${rows.map((r) => r.map((c) => toLatexSafe(c)).join(' & ')).join(' \\\\ ')} \\end{bmatrix}`;
    steps.push({
      step: 1,
      title: 'Hessian Matrix H(f)',
      rule: 'H_ij = ∂²f / ∂x_i∂x_j',
      explanation: `Computed ${vars.length}×${vars.length} symmetric matrix of second-order partial derivatives.`,
      expression: matStr,
      latex: matLatex,
    });
    concepts.push({ label: 'Hessian Matrix', category: 'calculus' });
    return {
      problemTypeLabel: 'Vector Calculus (Hessian)',
      finalAnswer: matStr,
      finalDisplay: `H = ${toMathDisplay(matStr)}`,
      finalLatex: `H = ${matLatex}`,
      steps,
      concepts,
      warnings,
      graph: { kind: 'matrix', title: 'Hessian Matrix H', xRange: [-1, 1], traces: [], matrixRows: rows.map((r) => r.map(toMathDisplay)) },
    };
  }

  if (fn === 'divergence' || fn === 'div') {
    if (args.length < 1) throw new MathEngineError('Use divergence([Fx, Fy, Fz], [x, y, z]).', 'INVALID_ARGS');
    const F = parseList(args[0]).map(sanitizeForMathjs);
    const vars = args[1] ? parseList(args[1]) : ['x', 'y', 'z'].slice(0, F.length);
    if (F.length !== vars.length) throw new MathEngineError('Field components and variable list must have matching length.', 'DIM_MISMATCH');
    const terms = F.map((Fi, i) => math.simplify(math.derivative(Fi, vars[i])).toString());
    const combined = math.simplify(terms.join(' + ')).toString();
    steps.push({
      step: 1,
      title: 'Divergence ∇ · F',
      rule: '∑ ∂F_i / ∂x_i',
      explanation: terms.map((t, i) => `∂F_${vars[i]}/∂${vars[i]} = ${toMathDisplay(t)}`).join('; '),
      expression: toMathDisplay(combined),
      latex: `\\nabla \\cdot \\mathbf{F} = ${toLatexSafe(combined)}`,
    });
    concepts.push({ label: 'Divergence ∇·F', category: 'calculus' });
    return {
      problemTypeLabel: 'Vector Calculus (Divergence)',
      finalAnswer: combined,
      finalDisplay: `∇ · F = ${toMathDisplay(combined)}`,
      finalLatex: `\\nabla \\cdot \\mathbf{F} = ${toLatexSafe(combined)}`,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  if (fn === 'curl') {
    if (args.length < 1) throw new MathEngineError('Use curl([Fx, Fy, Fz], [x, y, z]).', 'INVALID_ARGS');
    const F = parseList(args[0]).map(sanitizeForMathjs);
    const vars = args[1] ? parseList(args[1]) : ['x', 'y', 'z'];
    if (F.length !== 3 || vars.length !== 3) throw new MathEngineError('Curl requires a 3D vector field [Fx, Fy, Fz] and 3 variables.', 'DIM_MISMATCH');
    const [Fx, Fy, Fz] = F;
    const [x, y, z] = vars;
    const cx = math.simplify(`(${math.derivative(Fz, y).toString()}) - (${math.derivative(Fy, z).toString()})`).toString();
    const cy = math.simplify(`(${math.derivative(Fx, z).toString()}) - (${math.derivative(Fz, x).toString()})`).toString();
    const cz = math.simplify(`(${math.derivative(Fy, x).toString()}) - (${math.derivative(Fx, y).toString()})`).toString();
    const vecStr = `⟨${toMathDisplay(cx)}, ${toMathDisplay(cy)}, ${toMathDisplay(cz)}⟩`;
    steps.push({
      step: 1,
      title: 'Curl ∇ × F',
      rule: 'det [i, j, k; ∂x, ∂y, ∂z; Fx, Fy, Fz]',
      explanation: `Computed each component using mixed partial derivatives.`,
      expression: vecStr,
      latex: `\\nabla \\times \\mathbf{F} = \\left\\langle ${toLatexSafe(cx)}, ${toLatexSafe(cy)}, ${toLatexSafe(cz)} \\right\\rangle`,
    });
    concepts.push({ label: 'Curl ∇×F', category: 'calculus' });
    return {
      problemTypeLabel: 'Vector Calculus (Curl)',
      finalAnswer: vecStr,
      finalDisplay: `∇ × F = ${vecStr}`,
      finalLatex: `\\nabla \\times \\mathbf{F} = \\left\\langle ${toLatexSafe(cx)}, ${toLatexSafe(cy)}, ${toLatexSafe(cz)} \\right\\rangle`,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  // 8. nth derivative
  if (fn === 'nthderiv') {
    if (args.length < 3) throw new MathEngineError('Use nthderiv(expr, x, n). Example: nthderiv(sin(x), x, 4)', 'INVALID_ARGS');
    let cur = math.parse(sanitizeForMathjs(args[0]));
    const v = args[1].trim();
    const n = Math.min(10, Math.max(1, Math.round(evalNum(args[2]))));
    for (let i = 1; i <= n; i++) {
      cur = math.simplify(math.derivative(cur, v));
      steps.push({
        step: i,
        title: `Order ${i} Derivative`,
        rule: `d^${i}/d${v}^${i}`,
        explanation: `Differentiated order ${i - 1} result with respect to ${v}.`,
        expression: toMathDisplay(cur.toString().replace(/\blog\(/g, 'ln(')),
        latex: toLatexSafe(cur.toString().replace(/\blog\(/g, 'ln(')),
      });
    }
    const finalText = cur.toString().replace(/\blog\(/g, 'ln(');
    concepts.push({ label: 'Higher-Order Derivative', category: 'calculus' });
    return {
      problemTypeLabel: `Higher-Order Derivative (n=${n})`,
      finalAnswer: finalText,
      finalDisplay: `d^${n}/d${v}^${n} = ${toMathDisplay(finalText)}`,
      finalLatex: `\\frac{d^{${n}}}{d${v}^{${n}}} = ${toLatexSafe(finalText)}`,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  // 9. Tangent / Normal lines
  if (fn === 'tangent' || fn === 'normal') {
    if (args.length < 2) throw new MathEngineError(`Use ${fn}(expr, x0). Example: tangent(x^2, 3)`, 'INVALID_ARGS');
    const expr = args[0];
    const x0 = evalNum(args[1]);
    const meas = computeMeasurements(expr, { a: x0 - 1, b: x0 + 1, x0 });
    const eq = fn === 'tangent' ? meas.tangentEquation : meas.normalEquation;
    const slope = fn === 'tangent' ? meas.tangentSlope : meas.normalSlope;
    steps.push({
      step: 1,
      title: `${fn === 'tangent' ? 'Tangent' : 'Normal'} Line at x₀ = ${fmtNum(x0)}`,
      rule: fn === 'tangent' ? "y − f(x₀) = f'(x₀)(x − x₀)" : "y − f(x₀) = −1/f'(x₀)(x − x₀)",
      explanation: `f(${fmtNum(x0)}) = ${meas.fx0 !== null ? fmtNum(meas.fx0, precision) : 'undef'}, slope m = ${slope !== null ? fmtNum(slope, precision) : 'vertical/undef'}.`,
      expression: eq,
      latex: toLatexSafe(eq),
    });
    concepts.push({ label: `${fn === 'tangent' ? 'Tangent' : 'Normal'} Line`, category: 'calculus' });
    return {
      problemTypeLabel: `${fn === 'tangent' ? 'Tangent' : 'Normal'} Line`,
      finalAnswer: eq,
      finalDisplay: `${eq} at (${fmtNum(x0)}, ${meas.fx0 !== null ? fmtNum(meas.fx0, 4) : '?'})`,
      finalLatex: toLatexSafe(eq),
      steps,
      concepts,
      warnings: meas.warnings,
      graph: null,
    };
  }

  // 10. Intersection of two functions
  if (fn === 'intersect') {
    if (args.length < 2) throw new MathEngineError('Use intersect(f(x), g(x), xMin?, xMax?).', 'INVALID_ARGS');
    const lo = args[2] ? evalNum(args[2]) : xMin;
    const hi = args[3] ? evalNum(args[3]) : xMax;
    const pts = findIntersections(args[0], args[1], lo, hi);
    const desc = pts.length ? pts.map((p) => p.approxLabel).join(', ') : 'No real intersections found in range';
    steps.push({
      step: 1,
      title: 'Solve f(x) = g(x) Numerically',
      rule: 'Root-finding on h(x) = f(x) − g(x)',
      explanation: `Scanned [${fmtNum(lo)}, ${fmtNum(hi)}]; found ${pts.length} intersection point(s).`,
      expression: desc,
      latex: toLatexSafe(desc),
    });
    concepts.push({ label: 'Curve Intersections', category: 'geometry' });
    return {
      problemTypeLabel: 'Curve Intersections',
      finalAnswer: desc,
      finalDisplay: desc,
      finalLatex: `\\text{${pts.length} intersection(s)}`,
      steps,
      concepts,
      warnings: [],
      graph: null,
    };
  }

  // 11. Complete Function Analysis shortcuts: analyze / domain / range / asymptotes / continuity / extrema / inflection
  const targetExpr = args[0] || '';
  const lo = args[1] ? evalNum(args[1]) : xMin;
  const hi = args[2] ? evalNum(args[2]) : xMax;
  const rep = analyzeFunction(targetExpr, { xMin: lo, xMax: hi });
  if (!rep.valid) throw new MathEngineError(rep.error || 'Analysis failed.', 'ANALYSIS_ERROR');

  if (fn === 'domain') {
    steps.push({ step: 1, title: 'Domain & Restrictions', rule: 'Symbolic + Numeric Analysis', explanation: rep.domain.restrictions.join(' | ') || 'No denominator, radical, or log restrictions detected.', expression: rep.domain.display, latex: toLatexSafe(rep.domain.display) });
    return { problemTypeLabel: 'Domain Analysis', finalAnswer: rep.domain.display, finalDisplay: `Domain: ${rep.domain.display}`, finalLatex: `\\text{Dom} = ${toLatexSafe(rep.domain.display)}`, steps, concepts: [{ label: 'Domain & Restrictions', category: 'calculus' }], warnings: [], graph: null };
  }
  if (fn === 'range') {
    const isExactRange = rep.range.method === 'analytical';
    steps.push({ step: 1, title: isExactRange ? 'Exact Analytical Range' : 'Range Estimate', rule: isExactRange ? 'Analytical Bounds & Limits' : 'Numeric Extrema & Limits', explanation: rep.range.note, expression: rep.range.display, latex: toLatexSafe(rep.range.display) });
    return { problemTypeLabel: 'Range Analysis', finalAnswer: rep.range.display, finalDisplay: `Range: ${rep.range.display}${isExactRange ? '' : ' [Approximate]'}`, finalLatex: `\\text{Range} ${isExactRange ? '=' : '\\approx'} ${toLatexSafe(rep.range.display)}`, steps, concepts: [{ label: 'Range', category: 'calculus' }], warnings: [], graph: null };
  }
  if (fn === 'asymptotes') {
    const asText = rep.asymptotes.length ? rep.asymptotes.map((a) => `${a.kind}: ${a.equation}`).join('; ') : 'No asymptotes detected';
    steps.push({ step: 1, title: 'Asymptote Detection', rule: 'Vertical, Horizontal & Oblique', explanation: asText, expression: asText, latex: toLatexSafe(asText) });
    return { problemTypeLabel: 'Asymptote Analysis', finalAnswer: asText, finalDisplay: asText, finalLatex: toLatexSafe(asText), steps, concepts: [{ label: 'Asymptotes', category: 'calculus' }], warnings: [], graph: null };
  }
  if (fn === 'continuity') {
    steps.push({ step: 1, title: 'Continuity & Discontinuities', rule: 'One-sided Limits Check', explanation: rep.continuitySummary, expression: rep.continuitySummary, latex: toLatexSafe(rep.continuitySummary) });
    return { problemTypeLabel: 'Continuity Analysis', finalAnswer: rep.continuitySummary, finalDisplay: rep.continuitySummary, finalLatex: toLatexSafe(rep.continuitySummary), steps, concepts: [{ label: 'Continuity', category: 'calculus' }], warnings: [], graph: null };
  }
  if (fn === 'extrema') {
    const exText = rep.localExtrema.length ? rep.localExtrema.map((e) => `${e.kind}: ${e.approxLabel}`).join('; ') : 'No local extrema in range';
    steps.push({ step: 1, title: 'Critical Points & Local Extrema', rule: "f'(x) sign change test", explanation: exText, expression: exText, latex: toLatexSafe(exText) });
    return { problemTypeLabel: 'Extrema Analysis', finalAnswer: exText, finalDisplay: exText, finalLatex: toLatexSafe(exText), steps, concepts: [{ label: 'Extrema', category: 'calculus' }], warnings: [], graph: null };
  }
  if (fn === 'inflection') {
    const ipText = rep.inflectionPoints.length ? rep.inflectionPoints.map((p) => p.approxLabel).join('; ') : 'No inflection points in range';
    steps.push({ step: 1, title: 'Inflection Points', rule: "f''(x) sign change verification", explanation: ipText, expression: ipText, latex: toLatexSafe(ipText) });
    return { problemTypeLabel: 'Inflection Analysis', finalAnswer: ipText, finalDisplay: ipText, finalLatex: toLatexSafe(ipText), steps, concepts: [{ label: 'Inflection & Concavity', category: 'calculus' }], warnings: [], graph: null };
  }

  // Full analyze(expr)
  steps.push({ step: 1, title: 'Domain & Range', rule: 'Function Properties', explanation: `Domain: ${rep.domain.display} | Range: ${rep.range.display}`, expression: rep.domain.restrictions.join('; ') || 'No domain restrictions', latex: toLatexSafe(rep.domain.display) });
  steps.push({ step: 2, title: 'Derivatives', rule: "f'(x) & f''(x)", explanation: `f'(x) = ${rep.derivative1} | f''(x) = ${rep.derivative2}`, expression: `f' = ${rep.derivative1}`, latex: rep.derivative1Latex });
  steps.push({ step: 3, title: 'Roots, Extrema & Inflection', rule: 'Key Points', explanation: `Roots: ${rep.roots.map((r) => r.approxLabel).join(', ') || 'None'} | Extrema: ${rep.localExtrema.map((e) => `${e.kind} ${e.approxLabel}`).join(', ') || 'None'} | Inflection: ${rep.inflectionPoints.map((p) => p.approxLabel).join(', ') || 'None'}`, expression: `Parity: ${rep.parity} | ${rep.periodicity.note}`, latex: toLatexSafe(rep.parity) });
  steps.push({ step: 4, title: 'Intervals & Asymptotes', rule: 'Shape & End Behavior', explanation: `Inc: ${formatIntervalsList(rep.increasingIntervals)} | Dec: ${formatIntervalsList(rep.decreasingIntervals)} | Asym: ${rep.asymptotes.map((a) => a.equation).join(', ') || 'None'} | lim +∞: ${rep.limits.plusInf}, lim −∞: ${rep.limits.minusInf}`, expression: rep.continuitySummary, latex: toLatexSafe(rep.continuitySummary) });
  concepts.push({ label: 'Complete Function Analysis', category: 'calculus' });
  return {
    problemTypeLabel: 'Complete Function Analysis',
    finalAnswer: `Dom: ${rep.domain.display} | Roots: ${rep.roots.map((r) => fmtNum(r.x)).join(', ') || 'None'} | Asym: ${rep.asymptotes.map((a) => a.equation).join(', ') || 'None'}`,
    finalDisplay: `Dom: ${rep.domain.display} · Range: ${rep.range.display} · Parity: ${rep.parity}`,
    finalLatex: `\\text{Dom} = ${toLatexSafe(rep.domain.display)}`,
    steps,
    concepts,
    warnings: [],
    graph: null,
  };
}
