import * as math from 'mathjs';
import { fmtNum } from './functionAnalysis';
import { MathEngineError, toLatexSafe } from './normalizer';
import { ConceptItem, GraphPayload, StepItem } from './types';
import { solveAxEqB } from './advancedLinearAlgebra';

function splitArgs(raw: string): string[] {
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

function parseNum(raw: string): number {
  const v = math.evaluate(raw.replace(/−/g, '-').replace(/π/g, 'pi'));
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) throw new MathEngineError(`Invalid number: "${raw}"`, 'INVALID_NUMBER');
  return n;
}

function parseNumArray(raw: string): number[] {
  const clean = raw.trim().replace(/−/g, '-');
  if (clean.startsWith('[') && clean.endsWith(']')) {
    return JSON.parse(clean).map(Number);
  }
  return splitArgs(clean).map(parseNum);
}

function parseMatrix(raw: string): number[][] {
  const clean = raw.trim().replace(/−/g, '-');
  const m = JSON.parse(clean) as number[][];
  if (!Array.isArray(m) || !Array.isArray(m[0])) {
    throw new MathEngineError('Expected a 2D matrix like [[1,2],[3,4]].', 'INVALID_MATRIX');
  }
  return m.map((r) => r.map(Number));
}

// Lanczos log-gamma approximation
function logGamma(z: number): number {
  const p = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  let x = 0.99999999999980993;
  const t = z - 1;
  for (let i = 0; i < p.length; i++) x += p[i] / (t + i + 1);
  const w = t + p.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (t + 0.5) * Math.log(w) - w + Math.log(x);
}

// Error function approximation (Abramowitz & Stegun 7.1.26)
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-ax * ax);
  return sign * y;
}

export function normalPDF(x: number, mu = 0, sigma = 1): number {
  const z = (x - mu) / sigma;
  return Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI));
}

export function normalCDF(x: number, mu = 0, sigma = 1): number {
  return 0.5 * (1 + erf((x - mu) / (sigma * Math.SQRT2)));
}

// Acklam inverse normal CDF
export function normalInv(p: number, mu = 0, sigma = 1): number {
  if (p <= 0 || p >= 1) throw new MathEngineError('Probability p must lie strictly inside (0, 1).', 'DOMAIN_ERROR');
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let z: number;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    z = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    z = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    z = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  return mu + sigma * z;
}

// Regularized incomplete gamma P(a, x)
function regGammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-12) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
  }
  // Continued fraction for Q = 1 - P
  let b = x + 1 - a;
  let c = 1e30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.max(0, Math.min(1, 1 - Math.exp(-x + a * Math.log(x) - logGamma(a)) * h));
}

// Continued fraction for regularized incomplete beta I_x(a, b)
function betacf(x: number, a: number, b: number): number {
  const maxIter = 200;
  const eps = 1e-12;
  let qab = a + b;
  let qap = a + 1;
  let qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < 1e-30) d = 1e-30;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function regIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (bt * betacf(x, a, b)) / a;
  return 1 - (bt * betacf(1 - x, b, a)) / b;
}

function studentTTwoTailedP(t: number, df: number): number {
  const x = df / (df + t * t);
  return regIncompleteBeta(x, df / 2, 0.5);
}

function chiSqRightTailP(chi2: number, df: number): number {
  return Math.max(0, Math.min(1, 1 - regGammaP(df / 2, chi2 / 2)));
}

function fRightTailP(fStat: number, d1: number, d2: number): number {
  if (fStat <= 0) return 1;
  const x = d2 / (d2 + d1 * fStat);
  return Math.max(0, Math.min(1, regIncompleteBeta(x, d2 / 2, d1 / 2)));
}

function tCriticalTwoTailed(alpha: number, df: number): number {
  // Bisection on studentTTwoTailedP(t, df) = alpha
  let lo = 0;
  let hi = 20;
  while (studentTTwoTailedP(hi, df) > alpha && hi < 200) hi *= 2;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (studentTTwoTailedP(mid, df) > alpha) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function mean(arr: number[]): number {
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

function sampleVariance(arr: number[]): number {
  const m = mean(arr);
  return arr.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, arr.length - 1);
}

function binomPMF(n: number, k: number, p: number): number {
  if (k < 0 || k > n || !Number.isInteger(k)) return 0;
  const logC = logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
  return Math.exp(logC + k * Math.log(p) + (n - k) * Math.log(1 - p));
}

function poissonPMF(k: number, lambda: number): number {
  if (k < 0 || !Number.isInteger(k)) return 0;
  return Math.exp(k * Math.log(lambda) - lambda - logGamma(k + 1));
}

function transpose(A: number[][]): number[][] {
  return A[0].map((_, j) => A.map((row) => row[j]));
}

function matMul(A: number[][], B: number[][]): number[][] {
  return A.map((row) =>
    B[0].map((_, j) => row.reduce((s, v, k) => s + v * B[k][j], 0))
  );
}

const ADV_STATS_REGEX =
  /^(normalcdf|normalinv|poissonpmf|poissoncdf|exppdf|expcdf|uniformpdf|uniformcdf|binompmf|binomcdf|ttest|chisqtest|ci|anova|polyreg|mvreg|residuals|covmat|corrmat)\s*\(/i;

export function isAdvancedStatsExpression(norm: string): boolean {
  return ADV_STATS_REGEX.test(norm.trim());
}

export interface AdvancedStatsOutput {
  problemTypeLabel: string;
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  graph: GraphPayload | null;
}

export function solveAdvancedStats(
  norm: string,
  precision = 6,
  includeGraph = true
): AdvancedStatsOutput {
  const m = norm.trim().match(/^([a-zA-Z]+)\s*\(([\s\S]*)\)$/);
  if (!m) throw new MathEngineError('Invalid statistics syntax.', 'INVALID_SYNTAX');
  const fn = m[1].toLowerCase();
  const args = splitArgs(m[2]);
  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [];
  const warnings: string[] = [];

  // Normal CDF: normalcdf(x, mu=0, sigma=1) OR normalcdf(a, b, mu, sigma)
  if (fn === 'normalcdf') {
    let val: number;
    let desc: string;
    let mu = 0;
    let sigma = 1;
    let a = -Infinity;
    let b = 0;
    if (args.length === 4) {
      a = parseNum(args[0]);
      b = parseNum(args[1]);
      mu = parseNum(args[2]);
      sigma = parseNum(args[3]);
      if (sigma <= 0) throw new MathEngineError('Standard deviation σ must be positive.', 'DOMAIN_ERROR');
      val = normalCDF(b, mu, sigma) - normalCDF(a, mu, sigma);
      desc = `P(${fmtNum(a)} ≤ X ≤ ${fmtNum(b)}) for N(${fmtNum(mu)}, ${fmtNum(sigma)}²)`;
    } else {
      b = parseNum(args[0]);
      mu = args[1] ? parseNum(args[1]) : 0;
      sigma = args[2] ? parseNum(args[2]) : 1;
      if (sigma <= 0) throw new MathEngineError('Standard deviation σ must be positive.', 'DOMAIN_ERROR');
      val = normalCDF(b, mu, sigma);
      desc = `CDF P(X ≤ ${fmtNum(b)}) for N(${fmtNum(mu)}, ${fmtNum(sigma)}²)`;
    }
    steps.push({ step: 1, title: 'Normal Cumulative Distribution (CDF)', rule: 'Φ((x−μ)/σ)', explanation: `${desc}. Note: CDF is cumulative area (probability), distinct from PDF density.`, expression: fmtNum(val, precision), latex: `P = ${fmtNum(val, precision)}` });
    concepts.push({ label: 'Normal CDF', category: 'statistics' });
    const loX = mu - 4 * sigma;
    const hiX = mu + 4 * sigma;
    const xs: number[] = [];
    const ys: number[] = [];
    const fillX: number[] = [];
    const fillY: number[] = [];
    for (let i = 0; i <= 160; i++) {
      const x = loX + ((hiX - loX) * i) / 160;
      const y = normalPDF(x, mu, sigma);
      xs.push(x);
      ys.push(y);
      if (x >= (a === -Infinity ? loX : a) && x <= b) {
        fillX.push(x);
        fillY.push(y);
      }
    }
    const graph: GraphPayload | null = includeGraph
      ? {
          kind: 'statistics',
          title: `Normal CDF — ${desc}`,
          xRange: [loX, hiX],
          traces: [
            { x: xs, y: ys, mode: 'lines', name: 'Normal PDF', line: { color: '#1685F8', width: 2.2 } },
            { x: fillX, y: fillY, mode: 'lines', fill: 'tozeroy', fillcolor: 'rgba(22,133,248,0.28)', line: { width: 0 }, name: `Area = ${fmtNum(val, 4)}` },
          ],
          caption: `Cumulative Probability (CDF) = ${fmtNum(val, precision)}`,
        }
      : null;
    return { problemTypeLabel: 'Normal CDF (Cumulative Probability)', finalAnswer: fmtNum(val, precision), finalDisplay: `CDF = ${fmtNum(val, precision)} (${desc})`, finalLatex: `\\text{CDF} \\approx ${fmtNum(val, precision)}`, steps, concepts, warnings, graph };
  }

  if (fn === 'normalinv') {
    const p = parseNum(args[0]);
    const mu = args[1] ? parseNum(args[1]) : 0;
    const sigma = args[2] ? parseNum(args[2]) : 1;
    const x = normalInv(p, mu, sigma);
    steps.push({ step: 1, title: 'Inverse Normal (Quantile / z-score)', rule: 'Φ⁻¹(p)', explanation: `Value x such that P(X ≤ x) = ${p} for N(${mu}, ${sigma}²).`, expression: fmtNum(x, precision), latex: `x \\approx ${fmtNum(x, precision)}` });
    return { problemTypeLabel: 'Normal Quantile (Inverse CDF)', finalAnswer: fmtNum(x, precision), finalDisplay: `x ≈ ${fmtNum(x, precision)} (z = ${fmtNum((x - mu) / sigma, 4)})`, finalLatex: `x \\approx ${fmtNum(x, precision)}`, steps, concepts: [{ label: 'Inverse Normal CDF', category: 'statistics' }], warnings, graph: null };
  }

  if (fn === 'poissonpmf' || fn === 'poissoncdf') {
    if (args.length < 2) throw new MathEngineError(`Use ${fn}(k, lambda).`, 'INVALID_ARGS');
    const k = Math.round(parseNum(args[0]));
    const lambda = parseNum(args[1]);
    if (lambda <= 0) throw new MathEngineError('Poisson rate λ must be positive.', 'DOMAIN_ERROR');
    let val = 0;
    if (fn === 'poissonpmf') {
      val = poissonPMF(k, lambda);
    } else {
      for (let i = 0; i <= k; i++) val += poissonPMF(i, lambda);
    }
    const kind = fn === 'poissonpmf' ? 'PMF P(X = k)' : 'CDF P(X ≤ k)';
    steps.push({ step: 1, title: `Poisson ${kind}`, rule: 'e^(−λ)·λ^k / k!', explanation: `${kind} at k = ${k}, λ = ${lambda}.`, expression: fmtNum(val, precision), latex: `${fmtNum(val, precision)}` });
    return { problemTypeLabel: `Poisson ${fn === 'poissonpmf' ? 'PMF' : 'CDF'}`, finalAnswer: fmtNum(val, precision), finalDisplay: `${kind} = ${fmtNum(val, precision)}`, finalLatex: `\\approx ${fmtNum(val, precision)}`, steps, concepts: [{ label: `Poisson ${fn === 'poissonpmf' ? 'PMF' : 'CDF'}`, category: 'statistics' }], warnings, graph: null };
  }

  if (fn === 'exppdf' || fn === 'expcdf') {
    if (args.length < 2) throw new MathEngineError(`Use ${fn}(x, lambda).`, 'INVALID_ARGS');
    const x = parseNum(args[0]);
    const lambda = parseNum(args[1]);
    if (lambda <= 0) throw new MathEngineError('Rate λ must be positive.', 'DOMAIN_ERROR');
    const val = x < 0 ? 0 : fn === 'exppdf' ? lambda * Math.exp(-lambda * x) : 1 - Math.exp(-lambda * x);
    const kind = fn === 'exppdf' ? 'PDF f(x) [density]' : 'CDF P(X ≤ x) [probability]';
    steps.push({ step: 1, title: `Exponential ${fn === 'exppdf' ? 'PDF' : 'CDF'}`, rule: fn === 'exppdf' ? 'λ·e^(−λx)' : '1 − e^(−λx)', explanation: `${kind} at x = ${x}, λ = ${lambda}.`, expression: fmtNum(val, precision), latex: `${fmtNum(val, precision)}` });
    return { problemTypeLabel: `Exponential ${fn === 'exppdf' ? 'PDF' : 'CDF'}`, finalAnswer: fmtNum(val, precision), finalDisplay: `${kind} = ${fmtNum(val, precision)}`, finalLatex: `${fmtNum(val, precision)}`, steps, concepts: [{ label: `Exponential ${fn === 'exppdf' ? 'PDF' : 'CDF'}`, category: 'statistics' }], warnings, graph: null };
  }

  if (fn === 'uniformpdf' || fn === 'uniformcdf') {
    if (args.length < 3) throw new MathEngineError(`Use ${fn}(x, a, b).`, 'INVALID_ARGS');
    const x = parseNum(args[0]);
    const a = parseNum(args[1]);
    const b = parseNum(args[2]);
    if (b <= a) throw new MathEngineError('Uniform distribution requires a < b.', 'DOMAIN_ERROR');
    const val =
      fn === 'uniformpdf'
        ? x >= a && x <= b
          ? 1 / (b - a)
          : 0
        : x <= a
        ? 0
        : x >= b
        ? 1
        : (x - a) / (b - a);
    const kind = fn === 'uniformpdf' ? 'PDF f(x) [density]' : 'CDF P(X ≤ x) [probability]';
    steps.push({ step: 1, title: `Uniform ${fn === 'uniformpdf' ? 'PDF' : 'CDF'}`, rule: `U(${a}, ${b})`, explanation: `${kind} at x = ${x}.`, expression: fmtNum(val, precision), latex: `${fmtNum(val, precision)}` });
    return { problemTypeLabel: `Uniform ${fn === 'uniformpdf' ? 'PDF' : 'CDF'}`, finalAnswer: fmtNum(val, precision), finalDisplay: `${kind} = ${fmtNum(val, precision)}`, finalLatex: `${fmtNum(val, precision)}`, steps, concepts: [{ label: `Uniform ${fn === 'uniformpdf' ? 'PDF' : 'CDF'}`, category: 'statistics' }], warnings, graph: null };
  }

  if (fn === 'binompmf' || fn === 'binomcdf') {
    if (args.length < 3) throw new MathEngineError(`Use ${fn}(k, n, p). Example: ${fn}(3, 10, 0.5)`, 'INVALID_ARGS');
    const k = Math.round(parseNum(args[0]));
    const n = Math.round(parseNum(args[1]));
    const p = parseNum(args[2]);
    if (!Number.isInteger(n) || n < 0) throw new MathEngineError('Number of trials n must be a non-negative integer.', 'DOMAIN_ERROR');
    if (p < 0 || p > 1) throw new MathEngineError('Probability p must be in [0, 1].', 'DOMAIN_ERROR');
    if (k < 0 || k > n) {
      warnings.push(`k = ${k} is outside [0, ${n}]; PMF is 0${k < 0 ? ' and CDF is 0' : ' and CDF is 1'}.`);
    }
    let val = 0;
    if (fn === 'binompmf') {
      val = binomPMF(n, k, p);
      const q = Number((1 - p).toFixed(6));
      steps.push({
        step: 1,
        title: `Apply Binomial PMF Formula (k = ${k}, n = ${n}, p = ${p})`,
        rule: 'P(X = k) = C(n, k) · pᵏ · (1 − p)ⁿ⁻ᵏ',
        explanation: `Substitute k = ${k}, n = ${n}, p = ${p}, and 1 − p = ${q} into the Binomial probability mass function.`,
        expression: `P(X = ${k}) = C(${n}, ${k}) · (${p})^${k} · (${q})^${Math.max(0, n - k)} = ${fmtNum(val, precision)}`,
        latex: `P(X = ${k}) = \\binom{${n}}{${k}} (${p})^{${k}} (${q})^{${Math.max(0, n - k)}} = ${fmtNum(val, precision)}`,
      });
    } else {
      for (let i = 0; i <= Math.min(k, n); i++) val += binomPMF(n, i, p);
      steps.push({
        step: 1,
        title: `Sum Binomial Probabilities (k = 0..${Math.min(k, n)}, n = ${n}, p = ${p})`,
        rule: 'P(X ≤ k) = ∑_{i=0}^{k} C(n, i) · pⁱ · (1 − p)ⁿ⁻ⁱ',
        explanation: `Sum P(X = i) for i = 0 through ${Math.min(k, n)} with n = ${n} trials and success probability p = ${p}.`,
        expression: `P(X ≤ ${k}) = ${fmtNum(val, precision)}`,
        latex: `P(X \\le ${k}) = \\sum_{i=0}^{${Math.min(k, n)}} \\binom{${n}}{i} (${p})^{i} (${Number((1 - p).toFixed(6))})^{${n}-i} = ${fmtNum(val, precision)}`,
      });
    }
    const kind = fn === 'binompmf' ? 'PMF P(X = k)' : 'CDF P(X ≤ k)';
    return { problemTypeLabel: `Binomial ${fn === 'binompmf' ? 'PMF' : 'CDF'}`, finalAnswer: fmtNum(val, precision), finalDisplay: `${kind} = ${fmtNum(val, precision)}`, finalLatex: `${fmtNum(val, precision)}`, steps, concepts: [{ label: `Binomial ${fn === 'binompmf' ? 'PMF' : 'CDF'}`, category: 'statistics' }], warnings, graph: null };
  }

  // t-test: 1-sample ttest([data], mu0, alpha?) OR 2-sample Welch ttest([g1], [g2], alpha?)
  if (fn === 'ttest') {
    if (args.length < 2) throw new MathEngineError('Use ttest([data], mu0, alpha?) or ttest([g1], [g2], alpha?).', 'INVALID_ARGS');
    const g1 = parseNumArray(args[0]);
    const isTwoSample = args[1].trim().startsWith('[');
    if (!isTwoSample) {
      const mu0 = parseNum(args[1]);
      const alpha = args[2] ? parseNum(args[2]) : 0.05;
      const n = g1.length;
      const m1 = mean(g1);
      const s2 = sampleVariance(g1);
      const se = Math.sqrt(s2 / n);
      const tStat = (m1 - mu0) / se;
      const df = n - 1;
      const pVal = studentTTwoTailedP(tStat, df);
      const reject = pVal < alpha;
      steps.push({ step: 1, title: 'One-Sample t-Test', rule: 't = (x̄ − μ₀) / (s/√n)', explanation: `n=${n}, x̄=${fmtNum(m1, 4)}, s=${fmtNum(Math.sqrt(s2), 4)}, SE=${fmtNum(se, 4)}, df=${df}.`, expression: `t = ${fmtNum(tStat, 5)}, p = ${pVal.toExponential(3)}`, latex: `t = ${fmtNum(tStat, 5)},\\; p = ${pVal.toExponential(3)}` });
      steps.push({ step: 2, title: 'Hypothesis Decision', rule: `α = ${alpha} (two-tailed)`, explanation: reject ? `Reject H₀ (p < ${alpha}).` : `Fail to reject H₀ (p ≥ ${alpha}).`, expression: reject ? 'Reject H₀' : 'Fail to reject H₀', latex: `\\text{${reject ? 'Reject H_0' : 'Fail to reject H_0'}}` });
      return { problemTypeLabel: 'One-Sample t-Test', finalAnswer: `t = ${fmtNum(tStat, 5)}, p = ${pVal.toExponential(3)}`, finalDisplay: `t = ${fmtNum(tStat, 4)}, df = ${df}, p = ${fmtNum(pVal, 5)} — ${reject ? 'Reject H₀' : 'Fail to reject H₀'}`, finalLatex: `t = ${fmtNum(tStat, 4)},\\; p = ${fmtNum(pVal, 5)}`, steps, concepts: [{ label: 'Hypothesis Testing (t-Test)', category: 'statistics' }], warnings, graph: null };
    }
    const g2 = parseNumArray(args[1]);
    const alpha = args[2] ? parseNum(args[2]) : 0.05;
    const n1 = g1.length, n2 = g2.length;
    const m1 = mean(g1), m2 = mean(g2);
    const v1 = sampleVariance(g1), v2 = sampleVariance(g2);
    const se = Math.sqrt(v1 / n1 + v2 / n2);
    const tStat = (m1 - m2) / se;
    const df = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1));
    const pVal = studentTTwoTailedP(tStat, df);
    const reject = pVal < alpha;
    steps.push({ step: 1, title: "Welch's Two-Sample t-Test", rule: 'Unequal Variances', explanation: `x̄₁=${fmtNum(m1, 4)} (n=${n1}), x̄₂=${fmtNum(m2, 4)} (n=${n2}), SE=${fmtNum(se, 4)}, df≈${fmtNum(df, 2)}.`, expression: `t = ${fmtNum(tStat, 5)}, p = ${fmtNum(pVal, 5)}`, latex: `t = ${fmtNum(tStat, 5)},\\; p = ${fmtNum(pVal, 5)}` });
    return { problemTypeLabel: "Welch's Two-Sample t-Test", finalAnswer: `t = ${fmtNum(tStat, 5)}, p = ${fmtNum(pVal, 5)}`, finalDisplay: `t = ${fmtNum(tStat, 4)}, df ≈ ${fmtNum(df, 2)}, p = ${fmtNum(pVal, 5)} — ${reject ? 'Reject H₀' : 'Fail to reject H₀'}`, finalLatex: `t = ${fmtNum(tStat, 4)},\\; p = ${fmtNum(pVal, 5)}`, steps, concepts: [{ label: "Welch's t-Test", category: 'statistics' }], warnings, graph: null };
  }

  // Confidence Interval: ci([data], confLevel=0.95)
  if (fn === 'ci') {
    const data = parseNumArray(args[0]);
    const conf = args[1] ? parseNum(args[1]) : 0.95;
    const alpha = 1 - conf;
    const n = data.length;
    const m1 = mean(data);
    const s = Math.sqrt(sampleVariance(data));
    const se = s / Math.sqrt(n);
    const df = n - 1;
    const tCrit = tCriticalTwoTailed(alpha, df);
    const me = tCrit * se;
    const lo = m1 - me;
    const hi = m1 + me;
    steps.push({ step: 1, title: `${Math.round(conf * 100)}% Confidence Interval (t)`, rule: 'x̄ ± t* · s/√n', explanation: `n=${n}, x̄=${fmtNum(m1, 4)}, s=${fmtNum(s, 4)}, t*=${fmtNum(tCrit, 4)} (df=${df}), margin of error=±${fmtNum(me, 4)}.`, expression: `[${fmtNum(lo, precision)}, ${fmtNum(hi, precision)}]`, latex: `[${fmtNum(lo, precision)},\\; ${fmtNum(hi, precision)}]` });
    return { problemTypeLabel: 'Confidence Interval', finalAnswer: `[${fmtNum(lo, precision)}, ${fmtNum(hi, precision)}]`, finalDisplay: `${Math.round(conf * 100)}% CI: [${fmtNum(lo, precision)}, ${fmtNum(hi, precision)}] (ME = ±${fmtNum(me, 4)})`, finalLatex: `[${fmtNum(lo, precision)},\\; ${fmtNum(hi, precision)}]`, steps, concepts: [{ label: 'Confidence Interval', category: 'statistics' }], warnings, graph: null };
  }

  // Chi-square test: chisqtest([obs], [exp]?) OR contingency matrix chisqtest([[...],[...]])
  if (fn === 'chisqtest') {
    const raw0 = args[0].trim();
    let chi2 = 0;
    let df = 1;
    let label = 'Chi-Square Goodness-of-Fit';
    if (raw0.startsWith('[[')) {
      label = 'Chi-Square Test of Independence';
      const O = parseMatrix(raw0);
      const rows = O.length;
      const cols = O[0].length;
      const rowSums = O.map((r) => r.reduce((s, v) => s + v, 0));
      const colSums = O[0].map((_, j) => O.reduce((s, r) => s + r[j], 0));
      const total = rowSums.reduce((s, v) => s + v, 0);
      for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
          const E = (rowSums[i] * colSums[j]) / total;
          chi2 += (O[i][j] - E) ** 2 / E;
        }
      }
      df = (rows - 1) * (cols - 1);
    } else {
      const obs = parseNumArray(raw0);
      const exp = args[1] && args[1].trim().startsWith('[') ? parseNumArray(args[1]) : obs.map(() => obs.reduce((s, v) => s + v, 0) / obs.length);
      for (let i = 0; i < obs.length; i++) chi2 += (obs[i] - exp[i]) ** 2 / exp[i];
      df = obs.length - 1;
    }
    const alpha = args.length >= 2 && !args[args.length - 1].trim().startsWith('[') ? parseNum(args[args.length - 1]) : 0.05;
    const pVal = chiSqRightTailP(chi2, df);
    const reject = pVal < alpha;
    steps.push({ step: 1, title: label, rule: 'χ² = ∑ (O − E)² / E', explanation: `df = ${df}, α = ${alpha}. Decision: ${reject ? 'Reject H₀' : 'Fail to reject H₀'}.`, expression: `χ² = ${fmtNum(chi2, 5)}, p = ${fmtNum(pVal, 5)}`, latex: `\\chi^2 = ${fmtNum(chi2, 5)},\\; p = ${fmtNum(pVal, 5)}` });
    return { problemTypeLabel: label, finalAnswer: `χ² = ${fmtNum(chi2, 5)}, p = ${fmtNum(pVal, 5)}`, finalDisplay: `χ² = ${fmtNum(chi2, 4)}, df = ${df}, p = ${fmtNum(pVal, 5)} — ${reject ? 'Reject H₀' : 'Fail to reject H₀'}`, finalLatex: `\\chi^2 = ${fmtNum(chi2, 4)},\\; p = ${fmtNum(pVal, 5)}`, steps, concepts: [{ label: 'Chi-Square Test', category: 'statistics' }], warnings, graph: null };
  }

  // One-way ANOVA: anova([g1], [g2], [g3], ...)
  if (fn === 'anova') {
    const groups = args.map(parseNumArray);
    if (groups.length < 2) throw new MathEngineError('ANOVA requires at least 2 groups: anova([g1], [g2], ...).', 'INVALID_ARGS');
    const k = groups.length;
    const all = groups.flat();
    const N = all.length;
    const grandMean = mean(all);
    let ssb = 0;
    let ssw = 0;
    for (const g of groups) {
      const gm = mean(g);
      ssb += g.length * (gm - grandMean) ** 2;
      for (const v of g) ssw += (v - gm) ** 2;
    }
    const df1 = k - 1;
    const df2 = N - k;
    const msb = ssb / df1;
    const msw = ssw / df2;
    const fStat = msw > 0 ? msb / msw : Infinity;
    const pVal = Number.isFinite(fStat) ? fRightTailP(fStat, df1, df2) : 0;
    steps.push({ step: 1, title: 'One-Way ANOVA Table', rule: 'F = MSB / MSW', explanation: `SSB=${fmtNum(ssb, 4)} (df₁=${df1}, MSB=${fmtNum(msb, 4)}); SSW=${fmtNum(ssw, 4)} (df₂=${df2}, MSW=${fmtNum(msw, 4)}).`, expression: `F = ${fmtNum(fStat, 5)}, p = ${fmtNum(pVal, 5)}`, latex: `F = ${fmtNum(fStat, 5)},\\; p = ${fmtNum(pVal, 5)}` });
    return { problemTypeLabel: 'One-Way ANOVA', finalAnswer: `F = ${fmtNum(fStat, 5)}, p = ${fmtNum(pVal, 5)}`, finalDisplay: `F(${df1}, ${df2}) = ${fmtNum(fStat, 4)}, p = ${fmtNum(pVal, 5)} — ${pVal < 0.05 ? 'Reject H₀ (α=0.05)' : 'Fail to reject H₀'}`, finalLatex: `F(${df1},${df2}) = ${fmtNum(fStat, 4)},\\; p = ${fmtNum(pVal, 5)}`, steps, concepts: [{ label: 'One-Way ANOVA', category: 'statistics' }], warnings, graph: null };
  }

  // Polynomial regression: polyreg([x], [y], deg) & residuals([x], [y], deg?)
  if (fn === 'polyreg' || fn === 'residuals') {
    if (args.length < 2) throw new MathEngineError(`Use ${fn}([x1,...], [y1,...], degree?).`, 'INVALID_ARGS');
    const xs = parseNumArray(args[0]);
    const ys = parseNumArray(args[1]);
    const deg = args[2] ? Math.round(parseNum(args[2])) : 1;
    if (xs.length !== ys.length || xs.length <= deg) {
      throw new MathEngineError('x and y must have same length (> degree).', 'INVALID_ARGS');
    }
    const X = xs.map((x) => Array.from({ length: deg + 1 }, (_, p) => x ** p));
    const Xt = transpose(X);
    const XtX = matMul(Xt, X);
    const Xty = matMul(Xt, ys.map((y) => [y])).map((r) => r[0]);
    const sol = solveAxEqB(XtX, Xty);
    if (!sol.ok || !sol.x) throw new MathEngineError(sol.error || 'Normal equations are singular.', 'SINGULAR');
    const beta = sol.x;
    const preds = xs.map((x) => beta.reduce((s, b, p) => s + b * x ** p, 0));
    const resid = ys.map((y, i) => y - preds[i]);
    const yMean = mean(ys);
    const sse = resid.reduce((s, r) => s + r * r, 0);
    const sst = ys.reduce((s, y) => s + (y - yMean) ** 2, 0);
    const r2 = sst > 0 ? 1 - sse / sst : 1;
    const rmse = Math.sqrt(sse / ys.length);
    const eq = beta
      .map((b, p) => `${fmtNum(b, 4)}${p === 0 ? '' : p === 1 ? 'x' : `x^${p}`}`)
      .join(' + ')
      .replace(/\+ -/g, '− ');
    steps.push({ step: 1, title: `Polynomial Regression (deg ${deg})`, rule: 'β = (XᵀX)⁻¹Xᵀy', explanation: `Equation: ŷ = ${eq} | R² = ${fmtNum(r2, 5)} | RMSE = ${fmtNum(rmse, 5)}`, expression: `R² = ${fmtNum(r2, 5)}`, latex: `R^2 = ${fmtNum(r2, 5)}` });
    steps.push({ step: 2, title: 'Residuals Analysis', rule: 'e_i = y_i − ŷ_i', explanation: `Residuals: [${resid.map((r) => fmtNum(r, 4)).join(', ')}]; SSE = ${fmtNum(sse, 5)}.`, expression: `RMSE = ${fmtNum(rmse, 5)}`, latex: `\\text{RMSE} = ${fmtNum(rmse, 5)}` });

    const xLo = Math.min(...xs);
    const xHi = Math.max(...xs);
    const curveX: number[] = [];
    const curveY: number[] = [];
    for (let i = 0; i <= 80; i++) {
      const xv = xLo + ((xHi - xLo) * i) / 80;
      curveX.push(xv);
      curveY.push(beta.reduce((s, b, p) => s + b * xv ** p, 0));
    }
    const graph: GraphPayload | null = includeGraph
      ? {
          kind: 'statistics',
          title: `Polynomial Fit (deg ${deg}) — R² = ${fmtNum(r2, 4)}`,
          xRange: [xLo - 0.5, xHi + 0.5],
          traces: [
            { x: xs, y: ys, mode: 'markers', name: 'Data', marker: { color: '#F59E0B', size: 8 } },
            { x: curveX, y: curveY, mode: 'lines', name: 'Fit ŷ', line: { color: '#1685F8', width: 2.2 } },
          ],
          caption: `ŷ = ${eq} | R² = ${fmtNum(r2, 4)} | RMSE = ${fmtNum(rmse, 4)}`,
        }
      : null;

    if (fn === 'residuals') {
      const rList = `[${resid.map((r) => fmtNum(r, 4)).join(', ')}]`;
      return { problemTypeLabel: 'Residuals Analysis', finalAnswer: rList, finalDisplay: `Residuals = ${rList} (RMSE = ${fmtNum(rmse, 4)}, R² = ${fmtNum(r2, 4)})`, finalLatex: toLatexSafe(rList), steps, concepts: [{ label: 'Residuals Analysis', category: 'statistics' }], warnings, graph };
    }
    return { problemTypeLabel: `Polynomial Regression (deg ${deg})`, finalAnswer: `y = ${eq}, R² = ${fmtNum(r2, 5)}`, finalDisplay: `ŷ = ${eq} (R² = ${fmtNum(r2, 4)}, RMSE = ${fmtNum(rmse, 4)})`, finalLatex: `\\hat{y} = ${toLatexSafe(eq)},\\; R^2 = ${fmtNum(r2, 4)}`, steps, concepts: [{ label: 'Polynomial Regression', category: 'statistics' }], warnings, graph };
  }

  // Multivariate regression: mvreg([[x11,x12],...], [y1,...])
  if (fn === 'mvreg') {
    const Xraw = parseMatrix(args[0]);
    const ys = parseNumArray(args[1]);
    if (Xraw.length !== ys.length) throw new MathEngineError('Rows of X must match length of y.', 'DIM_MISMATCH');
    const X = Xraw.map((row) => [1, ...row]);
    const Xt = transpose(X);
    const XtX = matMul(Xt, X);
    const Xty = matMul(Xt, ys.map((y) => [y])).map((r) => r[0]);
    const sol = solveAxEqB(XtX, Xty);
    if (!sol.ok || !sol.x) throw new MathEngineError(sol.error || 'Design matrix is singular.', 'SINGULAR');
    const beta = sol.x;
    const preds = X.map((row) => row.reduce((s, v, j) => s + v * beta[j], 0));
    const sse = ys.reduce((s, y, i) => s + (y - preds[i]) ** 2, 0);
    const yMean = mean(ys);
    const sst = ys.reduce((s, y) => s + (y - yMean) ** 2, 0);
    const r2 = sst > 0 ? 1 - sse / sst : 1;
    const rmse = Math.sqrt(sse / ys.length);
    const bStr = `[${beta.map((b) => fmtNum(b, 5)).join(', ')}]`;
    steps.push({ step: 1, title: 'Multivariate Linear Regression (OLS)', rule: 'β = [β₀, β₁, …] = (XᵀX)⁻¹Xᵀy', explanation: `Intercept β₀=${fmtNum(beta[0], 4)}, slopes=${beta.slice(1).map((v) => fmtNum(v, 4)).join(', ')}. R²=${fmtNum(r2, 5)}, RMSE=${fmtNum(rmse, 5)}.`, expression: `β = ${bStr}`, latex: `\\beta = ${toLatexSafe(bStr)}` });
    return { problemTypeLabel: 'Multivariate Linear Regression', finalAnswer: `β = ${bStr}, R² = ${fmtNum(r2, 5)}`, finalDisplay: `β = ${bStr} (R² = ${fmtNum(r2, 4)}, RMSE = ${fmtNum(rmse, 4)})`, finalLatex: `\\beta = ${toLatexSafe(bStr)},\\; R^2 = ${fmtNum(r2, 4)}`, steps, concepts: [{ label: 'Multivariate Regression', category: 'statistics' }], warnings, graph: null };
  }

  // Covariance & Correlation matrices (rows = observations, cols = variables)
  if (fn === 'covmat' || fn === 'corrmat') {
    const M = parseMatrix(args[0]);
    const nObs = M.length;
    const nVars = M[0].length;
    const means = Array.from({ length: nVars }, (_, j) => mean(M.map((r) => r[j])));
    const cov: number[][] = Array.from({ length: nVars }, () => Array(nVars).fill(0));
    for (let i = 0; i < nVars; i++) {
      for (let j = 0; j < nVars; j++) {
        let s = 0;
        for (let k = 0; k < nObs; k++) s += (M[k][i] - means[i]) * (M[k][j] - means[j]);
        cov[i][j] = s / Math.max(1, nObs - 1);
      }
    }
    const mat =
      fn === 'covmat'
        ? cov
        : cov.map((row, i) =>
            row.map((v, j) => {
              const denom = Math.sqrt(cov[i][i] * cov[j][j]);
              return denom > 0 ? v / denom : 0;
            })
          );
    const matStr = `[${mat.map((r) => `[${r.map((v) => fmtNum(v, 4)).join(', ')}]`).join(', ')}]`;
    const matLatex = `\\begin{bmatrix} ${mat.map((r) => r.map((v) => fmtNum(v, 4)).join(' & ')).join(' \\\\ ')} \\end{bmatrix}`;
    const label = fn === 'covmat' ? 'Covariance Matrix' : 'Correlation Matrix';
    steps.push({ step: 1, title: label, rule: `Rows = ${nObs} observations, Cols = ${nVars} variables`, explanation: `Computed sample ${fn === 'covmat' ? 'covariance (n−1)' : 'Pearson correlation'}.`, expression: matStr, latex: matLatex });
    return {
      problemTypeLabel: label,
      finalAnswer: matStr,
      finalDisplay: matStr,
      finalLatex: matLatex,
      steps,
      concepts: [{ label, category: 'statistics' }],
      warnings,
      graph: { kind: 'matrix', title: label, xRange: [-1, 1], traces: [], matrixRows: mat.map((r) => r.map((v) => fmtNum(v, 4))) },
    };
  }

  throw new MathEngineError(`Unsupported statistics function: ${fn}`, 'INVALID_SYNTAX');
}
