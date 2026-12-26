import * as math from 'mathjs';
import nerdamer from 'nerdamer';
import { MathEngineError, toLatexSafe, toMathDisplay } from './normalizer';
import { ConceptItem, GraphPayload, StepItem } from './types';
import { polishSymbolicDisplay, recognizeExactSymbolic } from './symbolicFormat';

export interface SeriesEngineResult {
  problemTypeLabel: string;
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  decimalAnswer?: string;
  isExact: boolean;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  verification?: string;
  graph: GraphPayload | null;
}

interface Rat {
  num: bigint;
  den: bigint;
}

function bigAbs(a: bigint): bigint {
  return a < 0n ? -a : a;
}

function bigGcd(a: bigint, b: bigint): bigint {
  let x = bigAbs(a);
  let y = bigAbs(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function makeRat(num: bigint, den: bigint = 1n): Rat {
  if (den === 0n) throw new Error('Division by zero in exact rational arithmetic.');
  if (num === 0n) return { num: 0n, den: 1n };
  const s = den < 0n ? -1n : 1n;
  const n = num * s;
  const d = den * s;
  const g = bigGcd(n, d);
  return { num: n / g, den: d / g };
}

function addRat(a: Rat, b: Rat): Rat {
  return makeRat(a.num * b.den + b.num * a.den, a.den * b.den);
}

function subRat(a: Rat, b: Rat): Rat {
  return makeRat(a.num * b.den - b.num * a.den, a.den * b.den);
}

function mulRat(a: Rat, b: Rat): Rat {
  return makeRat(a.num * b.num, a.den * b.den);
}

function divRat(a: Rat, b: Rat): Rat {
  return makeRat(a.num * b.den, a.den * b.num);
}

function powRat(a: Rat, exp: number): Rat {
  if (!Number.isInteger(exp)) throw new Error('Non-integer exponent');
  if (exp === 0) return { num: 1n, den: 1n };
  if (exp < 0) return powRat({ num: a.den, den: a.num }, -exp);
  let num = 1n;
  let den = 1n;
  for (let i = 0; i < exp; i++) {
    num *= a.num;
    den *= a.den;
    if (num.toString().length > 200 || den.toString().length > 200) {
      throw new Error('Rational magnitude exceeded');
    }
  }
  return makeRat(num, den);
}

function ratToString(r: Rat): string {
  return r.den === 1n ? r.num.toString() : `${r.num.toString()}/${r.den.toString()}`;
}

function ratToLatex(r: Rat): string {
  if (r.den === 1n) return r.num.toString();
  return r.num < 0n
    ? `-\\frac{${bigAbs(r.num).toString()}}{${r.den.toString()}}`
    : `\\frac{${r.num.toString()}}{${r.den.toString()}}`;
}

function ratToNumber(r: Rat): number {
  return Number(r.num) / Number(r.den);
}

function evalNodeRational(node: math.MathNode, varName: string, nVal: bigint): Rat {
  if (node.type === 'ConstantNode') {
    const val = (node as math.ConstantNode).value;
    if (typeof val === 'number' && Number.isInteger(val)) {
      return makeRat(BigInt(val), 1n);
    }
    throw new Error('Non-integer constant');
  }
  if (node.type === 'SymbolNode') {
    const sym = (node as math.SymbolNode).name;
    if (sym === varName) return makeRat(nVal, 1n);
    throw new Error('Unknown symbol');
  }
  if (node.type === 'ParenthesisNode') {
    return evalNodeRational((node as math.ParenthesisNode).content, varName, nVal);
  }
  if (node.type === 'OperatorNode') {
    const opNode = node as math.OperatorNode;
    if (opNode.fn === 'unaryMinus') {
      const a = evalNodeRational(opNode.args[0], varName, nVal);
      return makeRat(-a.num, a.den);
    }
    if (opNode.fn === 'unaryPlus') {
      return evalNodeRational(opNode.args[0], varName, nVal);
    }
    if (opNode.fn === 'add') {
      return addRat(
        evalNodeRational(opNode.args[0], varName, nVal),
        evalNodeRational(opNode.args[1], varName, nVal)
      );
    }
    if (opNode.fn === 'subtract') {
      return subRat(
        evalNodeRational(opNode.args[0], varName, nVal),
        evalNodeRational(opNode.args[1], varName, nVal)
      );
    }
    if (opNode.fn === 'multiply') {
      return mulRat(
        evalNodeRational(opNode.args[0], varName, nVal),
        evalNodeRational(opNode.args[1], varName, nVal)
      );
    }
    if (opNode.fn === 'divide') {
      return divRat(
        evalNodeRational(opNode.args[0], varName, nVal),
        evalNodeRational(opNode.args[1], varName, nVal)
      );
    }
    if (opNode.fn === 'pow') {
      const base = evalNodeRational(opNode.args[0], varName, nVal);
      const expR = evalNodeRational(opNode.args[1], varName, nVal);
      if (expR.den !== 1n) throw new Error('Fractional exponent');
      const e = Number(expR.num);
      if (!Number.isSafeInteger(e) || Math.abs(e) > 200) throw new Error('Exponent too large');
      return powRat(base, e);
    }
    if (opNode.fn === 'factorial') {
      const a = evalNodeRational(opNode.args[0], varName, nVal);
      if (a.den !== 1n || a.num < 0n || a.num > 60n) throw new Error('Unsupported factorial');
      let acc = 1n;
      for (let i = 2n; i <= a.num; i++) acc *= i;
      return makeRat(acc, 1n);
    }
  }
  throw new Error('Unsupported node for rational evaluation');
}

function tryExactFiniteRational(
  expr: string,
  v: string,
  lo: number,
  hi: number,
  isSum: boolean
): Rat | null {
  if (hi - lo > 400 || lo < -1000 || hi > 10000) return null;
  try {
    const parsed = math.parse(expr.replace(/−/g, '-').replace(/π/g, 'pi'));
    let acc = isSum ? makeRat(0n, 1n) : makeRat(1n, 1n);
    for (let k = lo; k <= hi; k++) {
      const term = evalNodeRational(parsed, v, BigInt(k));
      acc = isSum ? addRat(acc, term) : mulRat(acc, term);
      if (acc.num.toString().length > 160 || acc.den.toString().length > 160) return null;
    }
    return acc;
  } catch {
    return null;
  }
}

function isPosInf(s: string): boolean {
  const t = s.trim().toLowerCase();
  return t === 'oo' || t === '+oo' || t === '∞' || t === '+∞' || t === 'inf' || t === '+inf' || t === 'infinity' || t === '+infinity';
}

function isNegInf(s: string): boolean {
  const t = s.trim().toLowerCase();
  return t === '-oo' || t === '-∞' || t === '−∞' || t === '-inf' || t === '-infinity' || t === '−oo';
}

function sanitizeExprForEval(expr: string): string {
  return expr
    .replace(/−/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/∞/g, 'Infinity')
    .replace(/\bln\s*\(/g, 'log(');
}

function compileTermFn(expr: string, varName: string): (n: number) => number {
  const clean = sanitizeExprForEval(expr);
  const compiled = math.compile(clean);
  return (n: number) => {
    try {
      const v = compiled.evaluate({ [varName]: n, pi: Math.PI, e: Math.E });
      if (typeof v === 'number') return v;
      if (v && typeof v === 'object' && 're' in v && Math.abs((v as { im: number }).im) < 1e-12) {
        return (v as { re: number }).re;
      }
      return NaN;
    } catch {
      return NaN;
    }
  };
}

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

export interface ParsedSeriesCall {
  isSum: boolean;
  body: string;
  variable: string;
  loStr: string;
  hiStr: string;
}

export function isSeriesExpression(norm: string): boolean {
  return /^(Sum|Product)\s*\(/i.test(norm.trim());
}

export function parseSeriesCall(norm: string): ParsedSeriesCall | null {
  const m = norm.trim().match(/^(Sum|Product)\s*\(([\s\S]*)\)$/i);
  if (!m) return null;
  const isSum = m[1].toLowerCase() === 'sum';
  const args = splitArgsTopLevel(m[2]);

  // Form 1: Sum(expr, (n, a, b))
  if (args.length === 2 && args[1].startsWith('(') && args[1].endsWith(')')) {
    const inner = splitArgsTopLevel(args[1].slice(1, -1));
    if (inner.length === 3 && /^[A-Za-z]\w*$/.test(inner[0])) {
      return { isSum, body: args[0], variable: inner[0], loStr: inner[1], hiStr: inner[2] };
    }
  }
  // Form 2: Sum(expr, n, a, b)
  if (args.length === 4 && /^[A-Za-z]\w*$/.test(args[1])) {
    return { isSum, body: args[0], variable: args[1], loStr: args[2], hiStr: args[3] };
  }
  return null;
}

function approxEq(a: number, b: number, tol = 1e-8): boolean {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

function buildPartialSumGraph(
  title: string,
  xs: number[],
  ys: number[],
  asymptote?: number
): GraphPayload {
  const validYs = ys.filter((y) => Number.isFinite(y));
  const minY = validYs.length ? Math.min(...validYs) : -1;
  const maxY = validYs.length ? Math.max(...validYs) : 1;
  const pad = Math.max(0.5, (maxY - minY) * 0.15);
  const traces: Array<Record<string, unknown>> = [
    {
      x: xs,
      y: ys,
      type: 'scatter',
      mode: 'lines+markers',
      name: 'Partial Sum Sₙ',
      line: { color: '#1685F8', width: 2 },
      marker: { size: 4, color: '#38BDF8' },
    },
  ];
  if (asymptote !== undefined && Number.isFinite(asymptote)) {
    traces.push({
      x: [xs[0], xs[xs.length - 1]],
      y: [asymptote, asymptote],
      type: 'scatter',
      mode: 'lines',
      name: `Limit = ${Number(asymptote.toFixed(6))}`,
      line: { color: '#22C55E', width: 1.5, dash: 'dash' },
    });
  }
  return {
    kind: 'sequence',
    title,
    xRange: [xs[0] ?? 1, xs[xs.length - 1] ?? 10],
    yRange: [minY - pad, maxY + pad],
    traces,
  };
}

function subtractRationalFromExact(
  basePlain: string,
  baseLatex: string,
  baseNum: number,
  body: string,
  v: string,
  canonicalStart: number,
  actualStart: number
): { plain: string; display: string; latex: string; numeric: number } | null {
  if (actualStart === canonicalStart) {
    return {
      plain: basePlain,
      display: polishSymbolicDisplay(toMathDisplay(basePlain)),
      latex: baseLatex,
      numeric: baseNum,
    };
  }
  if (actualStart > canonicalStart && actualStart - canonicalStart <= 100) {
    const prefix = tryExactFiniteRational(body, v, canonicalStart, actualStart - 1, true);
    if (!prefix) return null;
    if (prefix.num === 0n) {
      return { plain: basePlain, display: polishSymbolicDisplay(toMathDisplay(basePlain)), latex: baseLatex, numeric: baseNum };
    }
    const sign = prefix.num > 0n ? ' - ' : ' + ';
    const absR = makeRat(bigAbs(prefix.num), prefix.den);
    const plain = `${basePlain}${sign}${ratToString(absR)}`;
    const latex = `${baseLatex}${sign}${ratToLatex(absR)}`;
    return {
      plain,
      display: polishSymbolicDisplay(toMathDisplay(plain)),
      latex,
      numeric: baseNum - ratToNumber(prefix),
    };
  }
  if (actualStart < canonicalStart && canonicalStart - actualStart <= 100) {
    const extra = tryExactFiniteRational(body, v, actualStart, canonicalStart - 1, true);
    if (!extra) return null;
    if (extra.num === 0n) {
      return { plain: basePlain, display: polishSymbolicDisplay(toMathDisplay(basePlain)), latex: baseLatex, numeric: baseNum };
    }
    const sign = extra.num > 0n ? ' + ' : ' - ';
    const absR = makeRat(bigAbs(extra.num), extra.den);
    const plain = `${basePlain}${sign}${ratToString(absR)}`;
    const latex = `${baseLatex}${sign}${ratToLatex(absR)}`;
    return {
      plain,
      display: polishSymbolicDisplay(toMathDisplay(plain)),
      latex,
      numeric: baseNum + ratToNumber(extra),
    };
  }
  return null;
}

function formatScaledSymbolic(coeff: number, plainBase: string, latexBase: string): { plain: string; latex: string; display: string } {
  const rec = recognizeExactSymbolic(coeff);
  if (Math.abs(coeff - 1) < 1e-12) {
    return { plain: plainBase, latex: latexBase, display: polishSymbolicDisplay(toMathDisplay(plainBase)) };
  }
  if (Math.abs(coeff + 1) < 1e-12) {
    return { plain: `-${plainBase}`, latex: `-${latexBase}`, display: polishSymbolicDisplay(toMathDisplay(`-${plainBase}`)) };
  }
  if (rec && /^-?\d+(?:\/\d+)?$/.test(rec.plain)) {
    const [nS, dS] = rec.plain.split('/');
    if (dS) {
      const sign = nS.startsWith('-') ? '-' : '';
      const nAbs = nS.replace('-', '');
      const plain = `${sign}${nAbs === '1' ? '' : `${nAbs}*`}${plainBase}/${dS}`;
      const latex = `${sign}\\frac{${nAbs === '1' ? '' : nAbs}${latexBase}}{${dS}}`;
      return { plain, latex, display: polishSymbolicDisplay(toMathDisplay(plain)) };
    }
    return {
      plain: `${nS}*${plainBase}`,
      latex: `${nS}${latexBase}`,
      display: polishSymbolicDisplay(toMathDisplay(`${nS}*${plainBase}`)),
    };
  }
  const cStr = Number(coeff.toFixed(6)).toString();
  return { plain: `${cStr}*${plainBase}`, latex: `${cStr}${latexBase}`, display: polishSymbolicDisplay(toMathDisplay(`${cStr}*${plainBase}`)) };
}

function matchExactKnownSeries(
  body: string,
  v: string,
  lo: number,
  fn: (n: number) => number
): {
  status: 'convergent' | 'conditional' | 'absolute' | 'divergent' | 'diverges_pos_inf' | 'diverges_neg_inf' | 'oscillatory';
  plain: string;
  display: string;
  latex: string;
  numeric?: number;
  isExact: boolean;
  rule: string;
  explanation: string;
} | null {
  const norm = body.replace(/\s+/g, '').replace(/−/g, '-');
  const vEsc = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 0. Identically zero series
  if (norm === '0') {
    return {
      status: 'convergent',
      plain: '0',
      display: '0',
      latex: '0',
      numeric: 0,
      isExact: true,
      rule: 'Zero Series',
      explanation: 'Every term aₙ = 0, so the series converges trivially to 0.',
    };
  }

  // 0b. Symbolic Maclaurin power series with free parameter (e.g. x): ∑ x^n/n! = e^x
  const expSerRe = new RegExp(`^\\(?([A-Za-z])\\)?\\^\\(?${vEsc}\\)?/\\(?${vEsc}!\\)?$`);
  const expSerM = norm.match(expSerRe);
  if (expSerM && expSerM[1] !== v && lo === 0) {
    const z = expSerM[1];
    return {
      status: 'absolute',
      plain: `exp(${z})`,
      display: `e^${z}`,
      latex: `e^{${z}}`,
      isExact: true,
      rule: 'Maclaurin Series for Exponential',
      explanation: `By Taylor's theorem, ∑_{${v}=0}^{∞} ${z}^${v}/${v}! converges absolutely for all real and complex ${z} to e^${z}.`,
    };
  }
  const sinSerRe = new RegExp(`^\\(-1\\)\\^\\(?${vEsc}\\)?\\*?([A-Za-z])\\^\\(?\\(2\\*?${vEsc}\\+1\\)\\)?/\\(?\\(2\\*?${vEsc}\\+1\\)!\\)?$`);
  const sinSerM = norm.match(sinSerRe);
  if (sinSerM && sinSerM[1] !== v && lo === 0) {
    const z = sinSerM[1];
    return {
      status: 'absolute',
      plain: `sin(${z})`,
      display: `sin(${z})`,
      latex: `\\sin(${z})`,
      isExact: true,
      rule: 'Maclaurin Series for Sine',
      explanation: `By Taylor's theorem, ∑_{${v}=0}^{∞} (−1)^${v} ${z}^(2${v}+1)/(2${v}+1)! converges absolutely for all ${z} to sin(${z}).`,
    };
  }
  const cosSerRe = new RegExp(`^\\(-1\\)\\^\\(?${vEsc}\\)?\\*?([A-Za-z])\\^\\(?\\(?2\\*?${vEsc}\\)?\\)?/\\(?\\(2\\*?${vEsc}\\)!\\)?$`);
  const cosSerM = norm.match(cosSerRe);
  if (cosSerM && cosSerM[1] !== v && lo === 0) {
    const z = cosSerM[1];
    return {
      status: 'absolute',
      plain: `cos(${z})`,
      display: `cos(${z})`,
      latex: `\\cos(${z})`,
      isExact: true,
      rule: 'Maclaurin Series for Cosine',
      explanation: `By Taylor's theorem, ∑_{${v}=0}^{∞} (−1)^${v} ${z}^(2${v})/(2${v})! converges absolutely for all ${z} to cos(${z}).`,
    };
  }
  const geomVarRe = new RegExp(`^\\(?([A-Za-z])\\)?\\^\\(?${vEsc}\\)?$`);
  const geomVarM = norm.match(geomVarRe);
  if (geomVarM && geomVarM[1] !== v && lo === 0) {
    const z = geomVarM[1];
    return {
      status: 'convergent',
      plain: `1/(1-${z}) (for |${z}| < 1)`,
      display: `1/(1 − ${z})  (|${z}| < 1)`,
      latex: `\\frac{1}{1 - ${z}} \\quad (|${z}| < 1)`,
      isExact: true,
      rule: 'Geometric Power Series',
      explanation: `∑_{${v}=0}^{∞} ${z}^${v} = 1/(1 − ${z}) converges for |${z}| < 1 and diverges for |${z}| ≥ 1.`,
    };
  }

  // 0c. Exact hyperbolic identity: ∑_{n=1}^{∞} 1/(n² + a²) = (π·a·coth(πa) - 1) / (2a²)
  const invN2PlusA2Re = new RegExp(`^1/\\(${vEsc}\\^2\\+([0-9]+(?:\\.[0-9]+)?)\\)$`);
  const invN2PlusA2M = norm.match(invN2PlusA2Re);
  if (invN2PlusA2M && (lo === 0 || lo === 1)) {
    const c = Number(invN2PlusA2M[1]);
    if (c > 0 && Number.isFinite(c)) {
      const a = Math.sqrt(c);
      const piA = Math.PI * a;
      const cothPiA = Math.cosh(piA) / Math.sinh(piA);
      const sumFrom1 = (piA * cothPiA - 1) / (2 * c);
      const total = lo === 0 ? sumFrom1 + 1 / c : sumFrom1;
      const approx = Number(total.toFixed(8)).toString();
      const dispExact =
        c === 1 && lo === 1
          ? `(π coth(π) − 1)/2 ≈ ${approx}`
          : approx;
      const latexExact =
        c === 1 && lo === 1
          ? `\\frac{\\pi\\coth(\\pi) - 1}{2} \\approx ${approx}`
          : approx;
      return {
        status: 'absolute',
        plain: approx,
        display: dispExact,
        latex: latexExact,
        numeric: total,
        isExact: c === 1 && lo === 1,
        rule: 'Hyperbolic Cotangent Identity (Partial Fractions)',
        explanation:
          c === 1 && lo === 1
            ? `Using the Mittag-Leffler expansion of π coth(π), ∑_{${v}=1}^{∞} 1/(${v}² + 1) = (π coth(π) − 1)/2 ≈ ${approx}.`
            : `Converges absolutely by comparison with p-series (p = 2). Exact sum via hyperbolic identity ≈ ${approx}.`,
      };
    }
  }

  // 1. Check Geometric series: a_{n+1} / a_n = constant r across many terms
  const sampleStart = Math.max(lo, 1);
  const terms: number[] = [];
  for (let k = sampleStart; k <= sampleStart + 12; k++) {
    terms.push(fn(k));
  }
  if (terms.every((t) => Number.isFinite(t) && Math.abs(t) > 1e-18)) {
    const r0 = terms[1] / terms[0];
    const isGeom = terms.slice(2).every((t, idx) => approxEq(t / terms[idx + 1], r0, 1e-9));
    if (isGeom) {
      const a0 = fn(lo);
      if (Number.isFinite(a0)) {
        if (Math.abs(r0) < 1 - 1e-12) {
          const sumVal = a0 / (1 - r0);
          // Try exact rational first
          const exactA0 = tryExactFiniteRational(body, v, lo, lo, true);
          const exactA1 = tryExactFiniteRational(body, v, lo + 1, lo + 1, true);
          if (exactA0 && exactA1 && exactA0.num !== 0n) {
            const exactR = divRat(exactA1, exactA0);
            const exactSum = divRat(exactA0, subRat(makeRat(1n, 1n), exactR));
            const sStr = ratToString(exactSum);
            return {
              status: 'absolute',
              plain: sStr,
              display: sStr,
              latex: ratToLatex(exactSum),
              numeric: ratToNumber(exactSum),
              isExact: true,
              rule: 'Geometric Series Test',
              explanation: `Constant ratio r = ${ratToString(exactR)} with |r| < 1 and first term a₀ = ${ratToString(exactA0)}. Exact sum S = a₀ / (1 − r) = ${sStr}.`,
            };
          }
          const rec = recognizeExactSymbolic(sumVal);
          return {
            status: 'absolute',
            plain: rec ? rec.plain : Number(sumVal.toFixed(10)).toString(),
            display: rec ? rec.display : Number(sumVal.toFixed(10)).toString(),
            latex: rec ? rec.latex : Number(sumVal.toFixed(10)).toString(),
            numeric: sumVal,
            isExact: Boolean(rec),
            rule: 'Geometric Series Test',
            explanation: `Constant ratio r ≈ ${Number(r0.toFixed(8))} with |r| < 1. Converges absolutely to a₀/(1 − r).`,
          };
        } else {
          const isOsc = r0 <= -1 + 1e-12;
          return {
            status: isOsc ? 'oscillatory' : a0 > 0 ? 'diverges_pos_inf' : 'diverges_neg_inf',
            plain: 'Divergent',
            display: 'Divergent',
            latex: '\\text{Divergent}',
            isExact: true,
            rule: 'Geometric Series Test',
            explanation: `Constant ratio r = ${Number(r0.toFixed(6))} has |r| ≥ 1, so terms do not approach 0. The series diverges.`,
          };
        }
      }
    }
  }

  // 2. Check p-Series & scaled p-Series: c / n^p or c * n^(-p)
  const pCheck = (coeffCandidate: number, p: number, baseN: number): boolean => {
    for (let k = baseN; k <= baseN + 12; k++) {
      if (!approxEq(fn(k), coeffCandidate / Math.pow(k, p), 1e-8)) return false;
    }
    return true;
  };
  const altCheck = (coeffCandidate: number, p: number, baseN: number, paritySign: number): boolean => {
    for (let k = baseN; k <= baseN + 12; k++) {
      const s = Math.pow(-1, k) * paritySign;
      if (!approxEq(fn(k), (s * coeffCandidate) / Math.pow(k, p), 1e-8)) return false;
    }
    return true;
  };

  const t10 = fn(10);
  const t20 = fn(20);
  if (Number.isFinite(t10) && Number.isFinite(t20) && Math.abs(t10) > 1e-18 && Math.abs(t20) > 1e-18) {
    // Same sign -> possible p-series
    if (Math.sign(t10) === Math.sign(t20)) {
      const pEst = Math.log(Math.abs(t10 / t20)) / Math.log(2);
      if (Number.isFinite(pEst)) {
        const pRounded = Math.round(pEst * 12) / 12;
        const cEst = t10 * Math.pow(10, pRounded);
        if (Math.abs(cEst) > 1e-12 && pCheck(cEst, pRounded, Math.max(lo, 1))) {
          if (Math.abs(pRounded - 1) < 1e-9 && lo >= 1) {
            return {
              status: cEst > 0 ? 'diverges_pos_inf' : 'diverges_neg_inf',
              plain: 'Divergent',
              display: 'Divergent',
              latex: '\\text{Divergent}',
              isExact: true,
              rule: 'Harmonic / p-Series Test (p = 1)',
              explanation: `This is a constant multiple (${Number(cEst.toFixed(6))}) of the harmonic series ∑ 1/n. Since p = 1 ≤ 1, it diverges.`,
            };
          }
          if (pRounded <= 1 + 1e-9) {
            return {
              status: cEst > 0 ? 'diverges_pos_inf' : 'diverges_neg_inf',
              plain: 'Divergent',
              display: 'Divergent',
              latex: '\\text{Divergent}',
              isExact: true,
              rule: `p-Series Test (p = ${Number(pRounded.toFixed(4))} ≤ 1)`,
              explanation: `Term matches c/${v}^p with p = ${Number(pRounded.toFixed(4))} ≤ 1. By the p-Series Test, the series diverges.`,
            };
          }
          if (lo >= 1) {
            if (Math.abs(pRounded - 2) < 1e-9) {
              const sc = formatScaledSymbolic(cEst, 'pi^2/6', '\\frac{\\pi^2}{6}');
              const adj = subtractRationalFromExact(sc.plain, sc.latex, (cEst * Math.PI * Math.PI) / 6, body, v, 1, lo);
              if (adj) {
                return {
                  status: 'absolute',
                  plain: adj.plain,
                  display: adj.display,
                  latex: adj.latex,
                  numeric: adj.numeric,
                  isExact: true,
                  rule: 'p-Series / Basel Problem (p = 2)',
                  explanation: `Since p = 2 > 1, the series converges absolutely. Using ζ(2) = π²/6${lo > 1 ? ' and subtracting the initial terms' : ''}, the exact sum is ${adj.display}.`,
                };
              }
            }
            if (Math.abs(pRounded - 4) < 1e-9) {
              const sc = formatScaledSymbolic(cEst, 'pi^4/90', '\\frac{\\pi^4}{90}');
              const adj = subtractRationalFromExact(sc.plain, sc.latex, (cEst * Math.pow(Math.PI, 4)) / 90, body, v, 1, lo);
              if (adj) {
                return {
                  status: 'absolute',
                  plain: adj.plain,
                  display: adj.display,
                  latex: adj.latex,
                  numeric: adj.numeric,
                  isExact: true,
                  rule: 'p-Series / Zeta Function ζ(4)',
                  explanation: `Since p = 4 > 1, the series converges absolutely. Using ζ(4) = π⁴/90, the exact sum is ${adj.display}.`,
                };
              }
            }
            if (Math.abs(pRounded - 6) < 1e-9) {
              const sc = formatScaledSymbolic(cEst, 'pi^6/945', '\\frac{\\pi^6}{945}');
              const adj = subtractRationalFromExact(sc.plain, sc.latex, (cEst * Math.pow(Math.PI, 6)) / 945, body, v, 1, lo);
              if (adj) {
                return {
                  status: 'absolute',
                  plain: adj.plain,
                  display: adj.display,
                  latex: adj.latex,
                  numeric: adj.numeric,
                  isExact: true,
                  rule: 'p-Series / Zeta Function ζ(6)',
                  explanation: `Since p = 6 > 1, the series converges absolutely. Using ζ(6) = π⁶/945, the exact sum is ${adj.display}.`,
                };
              }
            }
          }
        }
      }
    }

    // Alternating p-series: (-1)^(n+k) * c / n^p
    const t11 = fn(11);
    if (Number.isFinite(t11) && Math.sign(t10) !== Math.sign(t11)) {
      const pEst = Math.log(Math.abs(t10 / t20)) / Math.log(2);
      if (Number.isFinite(pEst)) {
        const pRounded = Math.round(pEst * 12) / 12;
        const cAbs = Math.abs(t10) * Math.pow(10, pRounded);
        const paritySign = Math.sign(fn(10)) >= 0 ? 1 : -1;
        if (cAbs > 1e-12 && altCheck(cAbs, pRounded, Math.max(lo, 1), paritySign)) {
          if (pRounded <= 0) {
            return {
              status: 'oscillatory',
              plain: 'Divergent',
              display: 'Divergent',
              latex: '\\text{Divergent}',
              isExact: true,
              rule: 'nth-Term Divergence Test',
              explanation: `Terms do not approach 0 (p = ${Number(pRounded.toFixed(4))} ≤ 0). The alternating series diverges.`,
            };
          }
          if (Math.abs(pRounded - 1) < 1e-9 && lo >= 1) {
            // (-1)^(n+1)/n starts positive at n=1 (paritySign = -1)
            const coeff = paritySign === -1 ? cAbs : -cAbs;
            const sc = formatScaledSymbolic(coeff, 'ln(2)', '\\ln(2)');
            const adj = subtractRationalFromExact(sc.plain, sc.latex, coeff * Math.LN2, body, v, 1, lo);
            if (adj) {
              return {
                status: 'conditional',
                plain: adj.plain,
                display: adj.display,
                latex: adj.latex,
                numeric: adj.numeric,
                isExact: true,
                rule: 'Alternating Series Test (Leibniz)',
                explanation: `Alternating harmonic series: terms decrease monotonically to 0, so it converges conditionally (since ∑ |aₙ| diverges). Exact sum is ${adj.display}.`,
              };
            }
          }
          if (Math.abs(pRounded - 2) < 1e-9 && lo >= 1) {
            const coeff = paritySign === -1 ? cAbs : -cAbs;
            const sc = formatScaledSymbolic(coeff, 'pi^2/12', '\\frac{\\pi^2}{12}');
            const adj = subtractRationalFromExact(sc.plain, sc.latex, (coeff * Math.PI * Math.PI) / 12, body, v, 1, lo);
            if (adj) {
              return {
                status: 'absolute',
                plain: adj.plain,
                display: adj.display,
                latex: adj.latex,
                numeric: adj.numeric,
                isExact: true,
                rule: 'Absolute Convergence + Dirichlet Eta η(2)',
                explanation: `Since ∑ 1/n² converges (p = 2 > 1), the alternating series converges absolutely to ${adj.display}.`,
              };
            }
          }
        }
      }
    }
  }

  // 3. Classic exact patterns via normalized expression & numeric verification
  // 1/(n*(n+1)) or 1/(n^2+n)
  const testPattern = (checkFn: (n: number) => number, baseStart: number) => {
    for (let k = baseStart; k <= baseStart + 10; k++) {
      if (!approxEq(fn(k), checkFn(k), 1e-8)) return false;
    }
    return true;
  };

  if (lo >= 1 && testPattern((n) => 1 / (n * (n + 1)), lo)) {
    const plain = lo === 1 ? '1' : `1/${lo}`;
    const latex = lo === 1 ? '1' : `\\frac{1}{${lo}}`;
    return {
      status: 'absolute',
      plain,
      display: plain,
      latex,
      numeric: 1 / lo,
      isExact: true,
      rule: 'Telescoping Series (Partial Fractions)',
      explanation: `1/(${v}(${v}+1)) = 1/${v} − 1/(${v}+1). Partial sums telescope to 1/${lo} − 1/(N+1) → ${plain}.`,
    };
  }

  // 1/n! from n=0 -> e, from n=1 -> e-1
  if (lo >= 0 && testPattern((n) => 1 / math.factorial(n), lo)) {
    const adj = subtractRationalFromExact('e', 'e', Math.E, body, v, 0, lo);
    if (adj) {
      return {
        status: 'absolute',
        plain: adj.plain,
        display: adj.display,
        latex: adj.latex,
        numeric: adj.numeric,
        isExact: true,
        rule: 'Maclaurin Series of eˣ (at x = 1)',
        explanation: `Ratio Test gives L = lim 1/(n+1) = 0 < 1, so ∑ 1/n! converges absolutely to ${adj.display}.`,
      };
    }
  }

  // (-1)^n / n! from n=0 -> 1/e
  if (lo >= 0 && testPattern((n) => Math.pow(-1, n) / math.factorial(n), lo)) {
    const adj = subtractRationalFromExact('1/e', '\\frac{1}{e}', 1 / Math.E, body, v, 0, lo);
    if (adj) {
      return {
        status: 'absolute',
        plain: adj.plain,
        display: adj.display,
        latex: adj.latex,
        numeric: adj.numeric,
        isExact: true,
        rule: 'Maclaurin Series of eˣ (at x = −1)',
        explanation: `Converges absolutely by the Ratio Test (L = 0 < 1) to ${adj.display}.`,
      };
    }
  }

  // (-1)^n / (2n+1) from n=0 -> pi/4 (Leibniz formula for π)
  if (lo >= 0 && testPattern((n) => Math.pow(-1, n) / (2 * n + 1), lo)) {
    const adj = subtractRationalFromExact('pi/4', '\\frac{\\pi}{4}', Math.PI / 4, body, v, 0, lo);
    if (adj) {
      return {
        status: 'conditional',
        plain: adj.plain,
        display: adj.display,
        latex: adj.latex,
        numeric: adj.numeric,
        isExact: true,
        rule: 'Alternating Series Test (Leibniz π Formula)',
        explanation: `Terms decrease to 0 so the series converges conditionally (∑ |aₙ| diverges by Limit Comparison with 1/n). Exact sum is ${adj.display}.`,
      };
    }
  }

  // 1 / (2n+1)^2 from n=0 -> pi^2/8
  if (lo >= 0 && testPattern((n) => 1 / ((2 * n + 1) * (2 * n + 1)), lo)) {
    const adj = subtractRationalFromExact('pi^2/8', '\\frac{\\pi^2}{8}', (Math.PI * Math.PI) / 8, body, v, 0, lo);
    if (adj) {
      return {
        status: 'absolute',
        plain: adj.plain,
        display: adj.display,
        latex: adj.latex,
        numeric: adj.numeric,
        isExact: true,
        rule: 'Odd-Index Basel Series',
        explanation: `∑ 1/(2n+1)² = (1 − 1/4) ζ(2) = (3/4)(π²/6) = π²/8. Exact sum is ${adj.display}.`,
      };
    }
  }

  // 1 / ((2n-1)*(2n+1)) from n=1 -> 1/2
  if (lo >= 1 && testPattern((n) => 1 / ((2 * n - 1) * (2 * n + 1)), lo)) {
    const val = 1 / (2 * (2 * lo - 1));
    const plain = `1/${2 * (2 * lo - 1)}`;
    return {
      status: 'absolute',
      plain,
      display: plain,
      latex: `\\frac{1}{${2 * (2 * lo - 1)}}`,
      numeric: val,
      isExact: true,
      rule: 'Telescoping Series (Partial Fractions)',
      explanation: `1/((2n−1)(2n+1)) = (1/2)(1/(2n−1) − 1/(2n+1)), telescoping to ${plain}.`,
    };
  }

  // General telescoping rational 1 / (n*(n+k)) for small integer k
  for (let k = 2; k <= 6; k++) {
    if (lo >= 1 && testPattern((n) => 1 / (n * (n + k)), lo)) {
      let h = makeRat(0n, 1n);
      for (let j = lo; j < lo + k; j++) h = addRat(h, makeRat(1n, BigInt(j)));
      const exact = divRat(h, makeRat(BigInt(k), 1n));
      return {
        status: 'absolute',
        plain: ratToString(exact),
        display: ratToString(exact),
        latex: ratToLatex(exact),
        numeric: ratToNumber(exact),
        isExact: true,
        rule: 'Telescoping Series (Partial Fractions)',
        explanation: `Partial fractions 1/(n(n+${k})) = (1/${k})(1/n − 1/(n+${k})) telescope to (1/${k}) ∑_{j=${lo}}^{${lo + k - 1}} 1/j = ${ratToString(exact)}.`,
      };
    }
  }

  // n / 2^n from n=0 or 1 -> 2
  if (lo >= 0 && testPattern((n) => n / Math.pow(2, n), lo)) {
    const adj = subtractRationalFromExact('2', '2', 2, body, v, 0, lo);
    if (adj) {
      return {
        status: 'absolute',
        plain: adj.plain,
        display: adj.display,
        latex: adj.latex,
        numeric: adj.numeric,
        isExact: true,
        rule: 'Arithmetico-Geometric Series',
        explanation: `Using ∑ n·rⁿ = r/(1−r)² at r = 1/2 gives ${adj.display}. Converges absolutely by the Ratio Test (L = 1/2 < 1).`,
      };
    }
  }

  // 1 / (n * ln(n)^p) check
  const lnRe = new RegExp(`^1/\\(${vEsc}\\*?ln\\(${vEsc}\\)(?:\\^\\(?([0-9.]+)\\)?)?\\)$`, 'i');
  const lnM = norm.match(lnRe);
  if (lnM) {
    const p = lnM[1] ? Number(lnM[1]) : 1;
    if (p > 1) {
      return {
        status: 'absolute',
        plain: 'Convergent (Integral Test)',
        display: 'Convergent',
        latex: '\\text{Convergent}',
        isExact: false,
        rule: `Integral Test (p = ${p} > 1)`,
        explanation: `∫ dx/(x (ln x)^${p}) converges for p > 1, so the series converges absolutely.`,
      };
    }
    return {
      status: 'diverges_pos_inf',
      plain: 'Divergent',
      display: 'Divergent',
      latex: '\\text{Divergent}',
      isExact: true,
      rule: `Integral Test (p = ${p} ≤ 1)`,
      explanation: `∫ dx/(x (ln x)^${p}) diverges for p ≤ 1, so the series diverges.`,
    };
  }

  return null;
}

function classifyWithConvergenceTests(
  body: string,
  v: string,
  lo: number,
  fn: (n: number) => number
): {
  statusLabel: string;
  plain: string;
  display: string;
  latex: string;
  numeric?: number;
  isExact: boolean;
  steps: StepItem[];
  verification?: string;
} {
  const steps: StepItem[] = [];
  const startK = Math.max(lo, 1);

  // Sample terms for tests
  const sampleN = [startK + 5, startK + 20, startK + 50, startK + 100, startK + 250, startK + 500];
  const sampleVals = sampleN.map((k) => fn(k));
  const lastVal = sampleVals[sampleVals.length - 1];

  // Test 1: nth-Term Divergence Test
  if (!Number.isFinite(lastVal) || Math.abs(lastVal) > 1e-3) {
    // Double check even larger n
    const a1000 = fn(1000);
    const a1001 = fn(1001);
    const a5000 = fn(5000);
    const alternatingConst =
      Number.isFinite(a1000) &&
      Number.isFinite(a1001) &&
      Math.sign(a1000) !== Math.sign(a1001) &&
      Math.abs(a1000) > 1e-4;
    if (alternatingConst || !Number.isFinite(a5000) || Math.abs(a5000) > 1e-4) {
      const reason = alternatingConst
        ? `Terms oscillate without approaching 0 (a₁₀₀₀ ≈ ${Number(a1000.toFixed(4))}, a₁₀₀₁ ≈ ${Number(a1001.toFixed(4))}).`
        : !Number.isFinite(a5000)
        ? `Terms grow without bound or become undefined for large ${v}.`
        : `lim_{${v}→∞} a_${v} ≈ ${Number(a5000.toFixed(6))} ≠ 0.`;
      steps.push({
        step: 1,
        title: 'nth-Term Divergence Test',
        rule: 'Divergence Test',
        explanation: `${reason} By the nth-Term Test, the series diverges.`,
        expression: 'Divergent',
        latex: '\\text{Divergent}',
      });
      return {
        statusLabel: 'Divergent',
        plain: 'Divergent',
        display: 'Divergent',
        latex: '\\text{Divergent}',
        isExact: true,
        steps,
        verification: `Tested terms at n = 1000, 1001, 5000`,
      };
    }
  }

  // Test 2: Ratio Test (evaluate at moderate n where factorial/pow doesn't overflow)
  const ratios: number[] = [];
  for (const k of [10, 20, 35, 50, 70, 90, 120]) {
    const a = fn(k);
    const b = fn(k + 1);
    if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) > 1e-280 && Math.abs(b) < 1e280) {
      ratios.push(Math.abs(b / a));
    }
  }
  const ratioL = ratios.length >= 3 ? ratios[ratios.length - 1] : NaN;
  const ratioPrev = ratios.length >= 3 ? ratios[ratios.length - 2] : NaN;
  if (Number.isFinite(ratioL) && Number.isFinite(ratioPrev)) {
    const ratioStable = Math.abs(ratioL - ratioPrev) < 0.05;
    if (ratioStable && ratioL < 0.995) {
      steps.push({
        step: 1,
        title: 'Ratio Test',
        rule: 'L = lim |aₙ₊₁ / aₙ| < 1',
        explanation: `Computed limit ratio L ≈ ${Number(ratioL.toFixed(6))} < 1. The series converges absolutely.`,
        expression: `L ≈ ${Number(ratioL.toFixed(5))} < 1 ⇒ Absolutely Convergent`,
        latex: `L \\approx ${Number(ratioL.toFixed(5))} < 1`,
      });
      let sum = 0;
      for (let k = lo; k <= lo + 400; k++) {
        const t = fn(k);
        if (!Number.isFinite(t)) break;
        sum += t;
        if (k > lo + 20 && Math.abs(t) < 1e-13 * Math.max(1, Math.abs(sum))) break;
      }
      const rec = recognizeExactSymbolic(sum);
      const disp = rec ? rec.display : Number(sum.toFixed(8)).toString();
      steps.push({
        step: 2,
        title: 'Evaluate Convergent Sum',
        rule: 'High-Precision Partial Sum',
        explanation: `Summed terms until |aₙ| < 10⁻¹³.`,
        expression: disp,
        latex: rec ? rec.latex : disp,
      });
      return {
        statusLabel: 'Convergent (Absolute)',
        plain: rec ? rec.plain : Number(sum.toFixed(8)).toString(),
        display: disp,
        latex: rec ? rec.latex : disp,
        numeric: sum,
        isExact: Boolean(rec),
        steps,
        verification: `Absolute convergence verified by Ratio Test (L ≈ ${Number(ratioL.toFixed(5))})`,
      };
    }
    if (ratioStable && ratioL > 1.005) {
      steps.push({
        step: 1,
        title: 'Ratio Test',
        rule: 'L = lim |aₙ₊₁ / aₙ| > 1',
        explanation: `Computed limit ratio L ≈ ${Number(ratioL.toFixed(6))} > 1. The series diverges.`,
        expression: `L ≈ ${Number(ratioL.toFixed(5))} > 1 ⇒ Divergent`,
        latex: `L \\approx ${Number(ratioL.toFixed(5))} > 1`,
      });
      return {
        statusLabel: 'Divergent',
        plain: 'Divergent',
        display: 'Divergent',
        latex: '\\text{Divergent}',
        isExact: true,
        steps,
      };
    }
  }

  // Test 3: Root Test
  const roots: number[] = [];
  for (const k of [20, 40, 60, 100]) {
    const a = fn(k);
    if (Number.isFinite(a) && Math.abs(a) > 1e-280 && Math.abs(a) < 1e280) {
      roots.push(Math.pow(Math.abs(a), 1 / k));
    }
  }
  if (roots.length >= 2) {
    const rl = roots[roots.length - 1];
    const rp = roots[roots.length - 2];
    if (Math.abs(rl - rp) < 0.03) {
      if (rl < 0.99) {
        let sum = 0;
        for (let k = lo; k <= lo + 500; k++) {
          const t = fn(k);
          if (!Number.isFinite(t)) break;
          sum += t;
          if (k > lo + 25 && Math.abs(t) < 1e-12 * Math.max(1, Math.abs(sum))) break;
        }
        steps.push({
          step: 1,
          title: 'Root Test',
          rule: 'L = lim |aₙ|^(1/n) < 1',
          explanation: `Computed root limit L ≈ ${Number(rl.toFixed(5))} < 1. The series converges absolutely.`,
          expression: `L ≈ ${Number(rl.toFixed(5))} < 1`,
          latex: `L \\approx ${Number(rl.toFixed(5))} < 1`,
        });
        return {
          statusLabel: 'Convergent (Absolute)',
          plain: Number(sum.toFixed(8)).toString(),
          display: `${Number(sum.toFixed(8))} (approx)`,
          latex: `${Number(sum.toFixed(8))}`,
          numeric: sum,
          isExact: false,
          steps,
        };
      }
      if (rl > 1.01) {
        steps.push({
          step: 1,
          title: 'Root Test',
          rule: 'L = lim |aₙ|^(1/n) > 1',
          explanation: `Computed root limit L ≈ ${Number(rl.toFixed(5))} > 1. The series diverges.`,
          expression: 'Divergent',
          latex: '\\text{Divergent}',
        });
        return {
          statusLabel: 'Divergent',
          plain: 'Divergent',
          display: 'Divergent',
          latex: '\\text{Divergent}',
          isExact: true,
          steps,
        };
      }
    }
  }

  // Test 4: Alternating Series (Leibniz) Test
  let isAlt = true;
  let isDecreasing = true;
  for (let k = startK + 5; k < startK + 60; k++) {
    const a = fn(k);
    const b = fn(k + 1);
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.sign(a) === Math.sign(b) || Math.abs(a) === 0) {
      isAlt = false;
      break;
    }
    if (Math.abs(b) > Math.abs(a) * (1 + 1e-10)) {
      isDecreasing = false;
    }
  }

  // Test 5: Limit Comparison Test against p-series 1/n^p
  const a200 = fn(200);
  const a400 = fn(400);
  const a800 = fn(800);
  if (
    Number.isFinite(a200) &&
    Number.isFinite(a400) &&
    Number.isFinite(a800) &&
    Math.abs(a200) > 1e-16 &&
    Math.abs(a400) > 1e-16 &&
    Math.abs(a800) > 1e-16
  ) {
    const p1 = Math.log(Math.abs(a200 / a400)) / Math.log(2);
    const p2 = Math.log(Math.abs(a400 / a800)) / Math.log(2);
    const pStable = Math.abs(p1 - p2) < 0.08;
    const pVal = p2;

    if (isAlt && isDecreasing && Math.abs(a800) < Math.abs(a200)) {
      // Estimate sum via alternating partial sum averaged (Euler-like midpoint)
      let sum = 0;
      const limitN = 2000;
      for (let k = lo; k < lo + limitN; k++) sum += fn(k);
      const next = fn(lo + limitN);
      const est = sum + next * 0.5;
      const absConv = pStable && pVal > 1.05;
      steps.push({
        step: 1,
        title: 'Alternating Series Test (Leibniz)',
        rule: 'Alternating, |aₙ₊₁| ≤ |aₙ|, lim aₙ = 0',
        explanation: `The series alternates in sign, decreases in magnitude, and approaches 0. By Limit Comparison, |aₙ| ~ C/n^${Number(pVal.toFixed(2))}, so convergence is ${absConv ? 'absolute' : 'conditional'}.`,
        expression: absConv ? 'Absolutely Convergent' : 'Conditionally Convergent',
        latex: absConv ? '\\text{Absolutely Convergent}' : '\\text{Conditionally Convergent}',
      });
      return {
        statusLabel: absConv ? 'Convergent (Absolute)' : 'Convergent (Conditional)',
        plain: Number(est.toFixed(7)).toString(),
        display: `${Number(est.toFixed(7))} (${absConv ? 'Absolutely' : 'Conditionally'} Convergent)`,
        latex: `\\approx ${Number(est.toFixed(7))}`,
        numeric: est,
        isExact: false,
        steps,
        verification: `Alternating partial sum midpoint estimate over ${limitN} terms`,
      };
    }

    if (pStable && (Math.sign(a200) === Math.sign(a400) && Math.sign(a400) === Math.sign(a800))) {
      if (pVal > 1.05) {
        let sum = 0;
        const N = 4000;
        for (let k = lo; k <= lo + N; k++) sum += fn(k);
        // Euler-Maclaurin tail approximation: ∫_{lo+N}^∞ c/x^p dx = a_{lo+N} * (lo+N) / (p - 1)
        const lastIdx = lo + N;
        const tail = (fn(lastIdx) * lastIdx) / (pVal - 1);
        const est = sum + tail;
        steps.push({
          step: 1,
          title: 'Limit Comparison Test (with p-series)',
          rule: `Compare with 1/${v}^p`,
          explanation: `Asymptotic decay follows aₙ ~ C/${v}^${Number(pVal.toFixed(3))}. Since p ≈ ${Number(pVal.toFixed(3))} > 1, the series converges absolutely.`,
          expression: `p ≈ ${Number(pVal.toFixed(3))} > 1 ⇒ Convergent`,
          latex: `p \\approx ${Number(pVal.toFixed(3))} > 1`,
        });
        return {
          statusLabel: 'Convergent (Absolute)',
          plain: Number(est.toFixed(6)).toString(),
          display: `${Number(est.toFixed(6))} (approx, Convergent)`,
          latex: `\\approx ${Number(est.toFixed(6))}`,
          numeric: est,
          isExact: false,
          steps,
          verification: `Estimated with ${N}-term partial sum + integral tail`,
        };
      }
      if (pVal <= 1.01) {
        steps.push({
          step: 1,
          title: 'Limit Comparison / Integral Test',
          rule: `Compare with 1/${v}^p`,
          explanation: `Asymptotic decay follows aₙ ~ C/${v}^${Number(pVal.toFixed(3))}. Since p ≈ ${Number(pVal.toFixed(3))} ≤ 1, the series diverges.`,
          expression: `p ≈ ${Number(pVal.toFixed(3))} ≤ 1 ⇒ Divergent`,
          latex: `p \\approx ${Number(pVal.toFixed(3))} \\le 1`,
        });
        return {
          statusLabel: 'Divergent',
          plain: 'Divergent',
          display: 'Divergent',
          latex: '\\text{Divergent}',
          isExact: true,
          steps,
        };
      }
    }
  }

  steps.push({
    step: 1,
    title: 'Convergence Classification',
    rule: 'Inconclusive',
    explanation: `Standard tests (nth-Term, Ratio, Root, Alternating, and Limit Comparison) were inconclusive for ${toMathDisplay(body)}.`,
    expression: 'Cannot Determine',
    latex: '\\text{Cannot Determine}',
  });
  return {
    statusLabel: 'Inconclusive',
    plain: 'Cannot Determine',
    display: 'Cannot Determine',
    latex: '\\text{Cannot Determine}',
    isExact: false,
    steps,
  };
}

function solveInfiniteProduct(
  body: string,
  v: string,
  lo: number,
  includeGraph: boolean
): SeriesEngineResult {
  const fn = compileTermFn(body, v);
  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [{ label: 'Infinite Product', category: 'sequences' }];
  const warnings: string[] = [];

  const testPat = (ref: (n: number) => number, base: number) => {
    for (let k = base; k <= base + 12; k++) {
      if (!approxEq(fn(k), ref(k), 1e-8)) return false;
    }
    return true;
  };

  // Wallis product: (4n^2)/(4n^2 - 1) from n=1 -> pi/2
  if (lo >= 1 && testPat((n) => (4 * n * n) / (4 * n * n - 1), lo)) {
    let prod = Math.PI / 2;
    let plain = 'pi/2';
    let latex = '\\frac{\\pi}{2}';
    if (lo > 1) {
      const pre = tryExactFiniteRational(body, v, 1, lo - 1, false);
      if (pre && pre.num !== 0n) {
        prod /= ratToNumber(pre);
        const invPre = makeRat(pre.den, pre.num);
        plain = `(${ratToString(invPre)})*pi/2`;
        latex = `${ratToLatex(invPre)}\\cdot\\frac{\\pi}{2}`;
      }
    }
    steps.push({
      step: 1,
      title: 'Wallis Product Formula',
      rule: '∏ (2n)²/((2n−1)(2n+1)) = π/2',
      explanation: `Recognized Wallis infinite product starting at ${v} = ${lo}.`,
      expression: polishSymbolicDisplay(toMathDisplay(plain)),
      latex,
    });
    return {
      problemTypeLabel: 'Infinite Product',
      finalAnswer: plain,
      finalDisplay: polishSymbolicDisplay(toMathDisplay(plain)),
      finalLatex: latex,
      decimalAnswer: Number(prod.toFixed(8)).toString(),
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  // Telescoping product: 1 - 1/n^2 = ((n-1)(n+1))/n^2 from n=2 -> 1/2
  if (lo >= 2 && testPat((n) => 1 - 1 / (n * n), lo)) {
    const r = makeRat(BigInt(lo - 1), BigInt(lo));
    steps.push({
      step: 1,
      title: 'Telescoping Product',
      rule: '1 − 1/n² = (n−1)/n · (n+1)/n',
      explanation: `Partial products cancel pairwise to ((${lo}−1)/${lo}) · ((N+1)/N) → ${ratToString(r)}.`,
      expression: ratToString(r),
      latex: ratToLatex(r),
    });
    return {
      problemTypeLabel: 'Infinite Product',
      finalAnswer: ratToString(r),
      finalDisplay: ratToString(r),
      finalLatex: ratToLatex(r),
      decimalAnswer: Number(ratToNumber(r).toFixed(8)).toString(),
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  // Numeric convergence via partial products
  const xs: number[] = [];
  const ys: number[] = [];
  let prod = 1;
  let diverged = false;
  for (let k = lo; k <= lo + 300; k++) {
    const t = fn(k);
    if (!Number.isFinite(t)) {
      diverged = true;
      break;
    }
    prod *= t;
    if (k <= lo + 40 || k % 10 === 0) {
      xs.push(k);
      ys.push(prod);
    }
    if (!Number.isFinite(prod) || Math.abs(prod) > 1e100) {
      diverged = true;
      break;
    }
  }
  const lastTerm = fn(lo + 500);
  if (diverged || (Number.isFinite(lastTerm) && Math.abs(lastTerm - 1) > 1e-2)) {
    steps.push({
      step: 1,
      title: 'Infinite Product Divergence Test',
      rule: 'Necessary condition: lim aₙ = 1',
      explanation: `Terms do not approach 1 (a_${lo + 500} ≈ ${Number.isFinite(lastTerm) ? Number(lastTerm.toFixed(4)) : '∞'}), so the infinite product diverges.`,
      expression: 'Divergent',
      latex: '\\text{Divergent}',
    });
    return {
      problemTypeLabel: 'Infinite Product',
      finalAnswer: 'Divergent',
      finalDisplay: 'Divergent',
      finalLatex: '\\text{Divergent}',
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: includeGraph && xs.length > 2 ? buildPartialSumGraph(`Partial Products ∏ ${toMathDisplay(body)}`, xs, ys) : null,
    };
  }

  // Better tail computation up to 3000
  let pLong = 1;
  for (let k = lo; k <= lo + 3000; k++) pLong *= fn(k);
  const rec = recognizeExactSymbolic(pLong);
  const disp = rec ? rec.display : Number(pLong.toFixed(7)).toString();
  steps.push({
    step: 1,
    title: 'Evaluate Infinite Product',
    rule: 'Log-Series Convergence Criterion',
    explanation: `Evaluated partial product up to ${v} = ${lo + 3000}. Value converges near ${disp}.`,
    expression: disp,
    latex: rec ? rec.latex : disp,
  });
  return {
    problemTypeLabel: 'Infinite Product',
    finalAnswer: rec ? rec.plain : Number(pLong.toFixed(7)).toString(),
    finalDisplay: disp,
    finalLatex: rec ? rec.latex : disp,
    decimalAnswer: Number(pLong.toFixed(8)).toString(),
    isExact: Boolean(rec),
    steps,
    concepts,
    warnings,
    graph: includeGraph && xs.length > 2 ? buildPartialSumGraph(`Partial Products ∏ ${toMathDisplay(body)}`, xs, ys, pLong) : null,
  };
}

export function solveSeriesExpression(
  norm: string,
  precision = 6,
  includeGraph = true
): SeriesEngineResult {
  const parsed = parseSeriesCall(norm);
  if (!parsed) {
    throw new MathEngineError(
      'Invalid series syntax. Use Sum(expr, (n, a, b)) or Product(expr, (n, a, b)). Example: Sum(1/n^2, (n, 1, oo))',
      'INVALID_SERIES_SYNTAX'
    );
  }

  const { isSum, body, variable: v, loStr, hiStr } = parsed;
  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [
    { label: isSum ? 'Series Summation' : 'Sequential Product', category: 'sequences' },
  ];
  const warnings: string[] = [];

  const hiInfPos = isPosInf(hiStr);
  const loInfNeg = isNegInf(loStr);

  // Infinite series / product
  if (hiInfPos && !loInfNeg) {
    const lo = Number(math.evaluate(sanitizeExprForEval(loStr)));
    if (!Number.isInteger(lo)) {
      throw new MathEngineError(`Lower bound "${loStr}" must be an integer for an infinite ${isSum ? 'series' : 'product'}.`, 'INVALID_SUM_BOUNDS');
    }
    if (!isSum) {
      return solveInfiniteProduct(body, v, lo, includeGraph);
    }

    concepts.push({ label: 'Infinite Series & Convergence', category: 'calculus' });
    const fn = compileTermFn(body, v);
    const known = matchExactKnownSeries(body, v, lo, fn);

    // Build partial sums plot
    const xs: number[] = [];
    const ys: number[] = [];
    let running = 0;
    const maxPlotN = Math.min(lo + 40, lo + 50);
    for (let k = lo; k <= maxPlotN; k++) {
      const t = fn(k);
      if (!Number.isFinite(t)) break;
      running += t;
      xs.push(k);
      ys.push(running);
    }

    if (known) {
      const statusBadge =
        known.status === 'absolute'
          ? 'Absolutely Convergent'
          : known.status === 'conditional'
          ? 'Conditionally Convergent'
          : known.status === 'convergent'
          ? 'Convergent'
          : known.status === 'oscillatory'
          ? 'Divergent (Oscillatory)'
          : known.status === 'diverges_pos_inf'
          ? 'Divergent (+∞)'
          : known.status === 'diverges_neg_inf'
          ? 'Divergent (−∞)'
          : 'Divergent';

      steps.push({
        step: 1,
        title: `Identify Series: ∑_{${v}=${lo}}^{∞} ${toMathDisplay(body)}`,
        rule: known.rule,
        explanation: known.explanation,
        expression: known.display,
        latex: known.latex,
      });
      if (known.status === 'absolute' || known.status === 'conditional' || known.status === 'convergent') {
        steps.push({
          step: 2,
          title: 'Convergence Classification',
          rule: statusBadge,
          explanation: `Final classification: ${statusBadge}${known.numeric !== undefined ? ` (numeric ≈ ${Number(known.numeric.toFixed(precision))})` : ''}.`,
          expression: `${known.display} [${statusBadge}]`,
          latex: known.latex,
        });
      }
      const graph =
        includeGraph && xs.length > 2
          ? buildPartialSumGraph(`Partial Sums ∑ ${toMathDisplay(body)}`, xs, ys, known.numeric)
          : null;
      return {
        problemTypeLabel: 'Infinite Series',
        finalAnswer: known.plain,
        finalDisplay: known.display,
        finalLatex: known.latex,
        decimalAnswer:
          known.numeric !== undefined && Number.isFinite(known.numeric)
            ? Number(known.numeric.toFixed(Math.max(6, precision))).toString()
            : undefined,
        isExact: known.isExact,
        steps,
        concepts,
        warnings,
        verification: statusBadge,
        graph,
      };
    }

    // Fallback to convergence tests suite
    const tested = classifyWithConvergenceTests(body, v, lo, fn);
    const graph =
      includeGraph && xs.length > 2
        ? buildPartialSumGraph(`Partial Sums ∑ ${toMathDisplay(body)}`, xs, ys, tested.numeric)
        : null;
    return {
      problemTypeLabel: 'Infinite Series',
      finalAnswer: tested.plain,
      finalDisplay: tested.display,
      finalLatex: tested.latex,
      decimalAnswer:
        tested.numeric !== undefined && Number.isFinite(tested.numeric)
          ? Number(tested.numeric.toFixed(Math.max(6, precision))).toString()
          : undefined,
      isExact: tested.isExact,
      steps: tested.steps,
      concepts,
      warnings,
      verification: tested.verification || tested.statusLabel,
      graph,
    };
  }

  // Finite series / product
  const lo = Number(math.evaluate(sanitizeExprForEval(loStr)));
  const hi = Number(math.evaluate(sanitizeExprForEval(hiStr)));
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi < lo || hi - lo > 5000) {
    // Try Nerdamer symbolic closed-form for symbolic bounds (like (n, 1, N))
    try {
      const symRes = nerdamer(`${isSum ? 'sum' : 'product'}(${sanitizeExprForEval(body)}, ${v}, ${sanitizeExprForEval(loStr)}, ${sanitizeExprForEval(hiStr)})`).text();
      steps.push({
        step: 1,
        title: isSum ? `Symbolic Summation ∑ from ${v}=${loStr} to ${hiStr}` : `Symbolic Product ∏ from ${v}=${loStr} to ${hiStr}`,
        rule: isSum ? 'Closed-Form Summation' : 'Closed-Form Product',
        explanation: `Computed symbolic expression for ${toMathDisplay(body)}.`,
        expression: polishSymbolicDisplay(toMathDisplay(symRes)),
        latex: toLatexSafe(symRes),
      });
      return {
        problemTypeLabel: isSum ? 'Finite Series' : 'Finite Product',
        finalAnswer: symRes,
        finalDisplay: polishSymbolicDisplay(toMathDisplay(symRes)),
        finalLatex: toLatexSafe(symRes),
        isExact: true,
        steps,
        concepts,
        warnings,
        graph: null,
      };
    } catch {
      throw new MathEngineError(
        'Bounds must be finite integers with span ≤ 5000 (or use oo/∞ for infinite series).',
        'INVALID_SUM_BOUNDS'
      );
    }
  }

  // First try exact BigInt rational evaluation (handles 1/n -> 137/60 cleanly!)
  const exactRat = tryExactFiniteRational(body, v, lo, hi, isSum);
  const fn = compileTermFn(body, v);

  // Build partial sum plot for sums
  const xs: number[] = [];
  const ys: number[] = [];
  if (hi - lo <= 200) {
    let acc = isSum ? 0 : 1;
    for (let k = lo; k <= hi; k++) {
      const t = fn(k);
      if (!Number.isFinite(t)) break;
      acc = isSum ? acc + t : acc * t;
      xs.push(k);
      ys.push(acc);
    }
  }

  if (exactRat) {
    const rStr = ratToString(exactRat);
    const rLatex = ratToLatex(exactRat);
    const rNum = ratToNumber(exactRat);
    // Show expanded first terms when span is small
    let expandedPreview = '';
    if (hi - lo <= 8) {
      const previews: string[] = [];
      for (let k = lo; k <= hi; k++) {
        const term = tryExactFiniteRational(body, v, k, k, true);
        if (term) previews.push(ratToString(term));
      }
      expandedPreview = previews.join(isSum ? ' + ' : ' × ');
    }
    steps.push({
      step: 1,
      title: isSum ? `Expand Finite Sum (${hi - lo + 1} terms)` : `Expand Finite Product (${hi - lo + 1} terms)`,
      rule: isSum ? 'Exact Rational Summation' : 'Exact Rational Product',
      explanation: expandedPreview
        ? `${expandedPreview} = ${rStr}`
        : `Evaluated all ${hi - lo + 1} terms exactly using rational arithmetic.`,
      expression: rStr,
      latex: rLatex,
    });
    return {
      problemTypeLabel: isSum ? 'Finite Series' : 'Finite Product',
      finalAnswer: rStr,
      finalDisplay: rStr,
      finalLatex: rLatex,
      decimalAnswer: exactRat.den !== 1n ? Number(rNum.toFixed(Math.max(6, precision))).toString() : undefined,
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: includeGraph && xs.length > 1 ? buildPartialSumGraph(`${isSum ? 'Partial Sums ∑' : 'Partial Products ∏'} ${toMathDisplay(body)}`, xs, ys) : null,
    };
  }

  // Try Nerdamer symbolic sum/product
  try {
    const symRes = nerdamer(`${isSum ? 'sum' : 'product'}(${sanitizeExprForEval(body)}, ${v}, ${lo}, ${hi})`).text();
    const numVal = (() => {
      try {
        const v2 = math.evaluate(sanitizeExprForEval(symRes));
        return typeof v2 === 'number' && Number.isFinite(v2) ? v2 : undefined;
      } catch {
        return undefined;
      }
    })();
    steps.push({
      step: 1,
      title: isSum ? `Evaluate Series ∑ from ${v}=${lo} to ${hi}` : `Evaluate Product ∏ from ${v}=${lo} to ${hi}`,
      rule: isSum ? 'Finite Summation' : 'Finite Product',
      explanation: `Evaluated term ${toMathDisplay(body)} over ${v} ∈ [${lo}, ${hi}].`,
      expression: polishSymbolicDisplay(toMathDisplay(symRes)),
      latex: toLatexSafe(symRes),
    });
    return {
      problemTypeLabel: isSum ? 'Finite Series' : 'Finite Product',
      finalAnswer: symRes,
      finalDisplay: polishSymbolicDisplay(toMathDisplay(symRes)),
      finalLatex: toLatexSafe(symRes),
      decimalAnswer: numVal !== undefined ? Number(numVal.toFixed(Math.max(6, precision))).toString() : undefined,
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: includeGraph && xs.length > 1 ? buildPartialSumGraph(`${isSum ? 'Partial Sums ∑' : 'Partial Products ∏'} ${toMathDisplay(body)}`, xs, ys) : null,
    };
  } catch {
    // Numeric fallback
    let acc = isSum ? 0 : 1;
    for (let k = lo; k <= hi; k++) {
      const t = fn(k);
      if (!Number.isFinite(t)) throw new MathEngineError(`Term undefined at ${v} = ${k}.`, 'SERIES_EVAL_ERROR');
      acc = isSum ? acc + t : acc * t;
    }
    const rec = recognizeExactSymbolic(acc);
    const disp = rec ? rec.display : Number(acc.toFixed(Math.max(6, precision))).toString();
    steps.push({
      step: 1,
      title: isSum ? `Evaluate Series ∑ from ${v}=${lo} to ${hi}` : `Evaluate Product ∏ from ${v}=${lo} to ${hi}`,
      rule: 'Numeric Evaluation',
      explanation: `Summed ${hi - lo + 1} terms directly.`,
      expression: disp,
      latex: rec ? rec.latex : disp,
    });
    return {
      problemTypeLabel: isSum ? 'Finite Series' : 'Finite Product',
      finalAnswer: rec ? rec.plain : disp,
      finalDisplay: disp,
      finalLatex: rec ? rec.latex : disp,
      decimalAnswer: Number(acc.toFixed(Math.max(6, precision))).toString(),
      isExact: Boolean(rec),
      steps,
      concepts,
      warnings,
      graph: includeGraph && xs.length > 1 ? buildPartialSumGraph(`${isSum ? 'Partial Sums ∑' : 'Partial Products ∏'} ${toMathDisplay(body)}`, xs, ys) : null,
    };
  }
}
