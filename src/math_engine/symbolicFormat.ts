import * as math from 'mathjs';

/**
 * Exact Symbolic Representation & Canonical Simplification Helpers.
 * Priority: Exact Symbolic Form > Simplified Symbolic Form > Fractional Form > Decimal Approximation.
 */

export type ResultExactnessKind = 'exact' | 'approximate' | 'decimal';
export type AnswerDisplayMode = 'auto' | 'exact' | 'decimal' | 'both';

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

/** Factor n = out² · rad where rad is square-free (n >= 0 integer). */
export function simplifyRadicalInt(n: number): { out: number; rad: number } {
  const absN = Math.abs(Math.round(n));
  if (absN === 0) return { out: 0, rad: 1 };
  let out = 1;
  let rem = absN;
  for (let p = 2; p * p <= rem; p++) {
    while (rem % (p * p) === 0) {
      out *= p;
      rem = Math.round(rem / (p * p));
    }
  }
  return { out, rad: rem };
}

/** Factor n = out³ · rad where rad is cube-free (integer). */
export function simplifyCubeRootInt(n: number): { out: number; rad: number } {
  const sign = n < 0 ? -1 : 1;
  const absN = Math.abs(Math.round(n));
  if (absN === 0) return { out: 0, rad: 1 };
  let out = 1;
  let rem = absN;
  for (let p = 2; p * p * p <= rem; p++) {
    const cube = p * p * p;
    while (rem % cube === 0) {
      out *= p;
      rem = Math.round(rem / cube);
    }
  }
  return { out: sign * out, rad: rem };
}

export function formatExactRadical(n: number): { plain: string; display: string; latex: string } {
  const neg = n < 0;
  const { out, rad } = simplifyRadicalInt(Math.abs(n));
  const iSuffix = neg ? 'i' : '';
  if (out === 0) return { plain: '0', display: '0', latex: '0' };
  if (rad === 1) {
    const plain = neg ? (out === 1 ? 'i' : `${out}*i`) : `${out}`;
    const display = neg ? (out === 1 ? 'i' : `${out}i`) : `${out}`;
    const latex = neg ? (out === 1 ? 'i' : `${out}i`) : `${out}`;
    return { plain, display, latex };
  }
  if (out === 1) {
    return {
      plain: neg ? `sqrt(${rad})*i` : `sqrt(${rad})`,
      display: `√${rad}${iSuffix}`,
      latex: `\\sqrt{${rad}}${iSuffix}`,
    };
  }
  return {
    plain: neg ? `${out}*sqrt(${rad})*i` : `${out}*sqrt(${rad})`,
    display: `${out}√${rad}${iSuffix}`,
    latex: `${out}\\sqrt{${rad}}${iSuffix}`,
  };
}

export function formatExactCubeRoot(n: number): { plain: string; display: string; latex: string } {
  const { out, rad } = simplifyCubeRootInt(n);
  if (out === 0) return { plain: '0', display: '0', latex: '0' };
  if (rad === 1) return { plain: `${out}`, display: `${out}`, latex: `${out}` };
  const sign = out < 0 ? '-' : '';
  const dispSign = out < 0 ? '−' : '';
  const absOut = Math.abs(out);
  if (absOut === 1) {
    return {
      plain: `${sign}cbrt(${rad})`,
      display: `${dispSign}∛${rad}`,
      latex: `${sign}\\sqrt[3]{${rad}}`,
    };
  }
  return {
    plain: `${sign}${absOut}*cbrt(${rad})`,
    display: `${dispSign}${absOut}∛${rad}`,
    latex: `${sign}${absOut}\\sqrt[3]{${rad}}`,
  };
}

/** Rationalize a/√b → (a·√b)/b simplified with gcd. */
export function rationalizeDenom(
  coeff: number,
  radNum: number,
  denom: number
): { plain: string; display: string; latex: string } {
  if (denom === 0) return { plain: 'undef', display: 'undefined', latex: '\\text{undefined}' };
  let c = Math.round(coeff);
  let d = Math.round(denom);
  if (d < 0) {
    c = -c;
    d = -d;
  }
  const { out, rad } = simplifyRadicalInt(radNum);
  c *= out;
  if (c === 0) return { plain: '0', display: '0', latex: '0' };
  const g = gcd(c, d);
  c = Math.round(c / g);
  d = Math.round(d / g);

  const sign = c < 0 ? '-' : '';
  const absC = Math.abs(c);
  if (rad === 1) {
    if (d === 1) return { plain: `${c}`, display: `${c}`, latex: `${c}` };
    return { plain: `${c}/${d}`, display: `${c}/${d}`, latex: `${sign}\\frac{${absC}}{${d}}` };
  }
  const cPrefix = absC === 1 ? '' : `${absC}`;
  const cPlainPrefix = absC === 1 ? '' : `${absC}*`;
  if (d === 1) {
    return {
      plain: `${sign}${cPlainPrefix}sqrt(${rad})`,
      display: `${sign}${cPrefix}√${rad}`,
      latex: `${sign}${cPrefix}\\sqrt{${rad}}`,
    };
  }
  return {
    plain: `${sign}${cPlainPrefix}sqrt(${rad})/${d}`,
    display: `${sign}${cPrefix}√${rad}/${d}`,
    latex: `${sign}\\frac{${cPrefix}\\sqrt{${rad}}}{${d}}`,
  };
}

export function formatPiMultiple(
  num: number,
  den: number
): { plain: string; display: string; latex: string } {
  let n = Math.round(num);
  let d = Math.round(den);
  if (d < 0) {
    n = -n;
    d = -d;
  }
  if (n === 0) return { plain: '0', display: '0', latex: '0' };
  const g = gcd(n, d);
  n = Math.round(n / g);
  d = Math.round(d / g);
  const sign = n < 0 ? '-' : '';
  const absN = Math.abs(n);
  const nStr = absN === 1 ? '' : `${absN}`;
  const nPlain = absN === 1 ? '' : `${absN}*`;
  if (d === 1) {
    return {
      plain: `${sign}${nPlain}pi`,
      display: `${sign}${nStr}π`,
      latex: `${sign}${nStr}\\pi`,
    };
  }
  return {
    plain: `${sign}${nPlain}pi/${d}`,
    display: `${sign}${nStr}π/${d}`,
    latex: `${sign}\\frac{${nStr}\\pi}{${d}}`,
  };
}

export function formatEMultiple(
  num: number,
  den: number
): { plain: string; display: string; latex: string } {
  let n = Math.round(num);
  let d = Math.round(den);
  if (d < 0) {
    n = -n;
    d = -d;
  }
  if (n === 0) return { plain: '0', display: '0', latex: '0' };
  const g = gcd(n, d);
  n = Math.round(n / g);
  d = Math.round(d / g);
  const sign = n < 0 ? '-' : '';
  const absN = Math.abs(n);
  const nStr = absN === 1 ? '' : `${absN}`;
  const nPlain = absN === 1 ? '' : `${absN}*`;
  if (d === 1) {
    return {
      plain: `${sign}${nPlain}e`,
      display: `${sign}${nStr}e`,
      latex: `${sign}${nStr}e`,
    };
  }
  return {
    plain: `${sign}${nPlain}e/${d}`,
    display: `${sign}${nStr}e/${d}`,
    latex: `${sign}\\frac{${nStr}e}{${d}}`,
  };
}

export function containsRadical(str: string): boolean {
  return /[√∛]|\b(sqrt|cbrt|root)\s*\(/i.test(str);
}

export function containsSymbolicExact(str: string): boolean {
  return (
    containsRadical(str) ||
    /[πφ]|\\pi\b|\bpi\b|\bphi\b|\be\b|\bln\b|\blog\b|\bsin\b|\bcos\b|\btan\b|\barcsin\b|\barccos\b|\barctan\b|\b\d+\s*\/\s*\d+\b|\\frac\b/.test(
      str
    )
  );
}

/**
 * Classifies whether a computed result string is exact symbolic, decimal literal, or approximate.
 */
export function classifyResultExactness(
  finalAnswer: string,
  problemType?: string,
  hints?: { isNumericIterative?: boolean; hasSymbolicExact?: boolean }
): ResultExactnessKind {
  if (hints?.isNumericIterative) return 'approximate';
  const s = (finalAnswer || '').trim();
  if (!s) return 'approximate';
  if (hints?.hasSymbolicExact) return 'exact';
  if (/(approx|≈|iterative|rk4|shooting|bisection|newton|secant|simpson|monte)/i.test(s)) {
    return 'approximate';
  }
  if (problemType && /numerical|ode|regression|ttest|chisq|anova|ci/.test(problemType)) {
    return 'approximate';
  }
  if (containsSymbolicExact(s)) {
    // Check if there are suspicious long rounded decimal parts inside
    if (/\d+\.\d{5,}/.test(s)) return 'approximate';
    return 'exact';
  }
  // Exact integers or simple rational fractions or imaginary integers
  if (/^-?\d+(\s*\/\s*-?\d+)?$/.test(s)) return 'exact';
  if (/^[A-Za-z][₀-₉0-9]*\s*=\s*-?\d+(\s*\/\s*\d+)?$/.test(s)) return 'exact';
  if (/^[+-]?i$/.test(s) || /^±i$/.test(s)) return 'exact';
  if (/^-?\d+\.\d+$/.test(s)) return 'decimal';
  // Symbolic expressions containing variables without decimal approximations
  if (/[A-Za-z]/.test(s) && !/\d+\.\d{4,}/.test(s)) return 'exact';
  return 'approximate';
}

/**
 * STRICT exact symbolic recognizer.
 * NEVER guesses truncated decimal literals like 0.333333333333, 1.414, 1.732, 1.047, 0.785.
 * Only recognizes a float when proven within tight tolerance (default 1e-13).
 */
export function recognizeExactSymbolic(
  val: number,
  options: { tol?: number; allowFractions?: boolean; allowRadicals?: boolean; allowPi?: boolean; allowE?: boolean; rawInput?: string } = {}
): { plain: string; display: string; latex: string; kind: 'integer' | 'fraction' | 'radical' | 'pi' | 'e' | 'cbrt' } | null {
  if (!Number.isFinite(val)) return null;
  const tol = options.tol ?? 1e-13;

  // Guard: never reverse-engineer bare decimal literals entered by the user!
  if (options.rawInput) {
    const trimmedRaw = options.rawInput.trim();
    if (/^[+-]?\d+\.\d+$/.test(trimmedRaw)) return null;
  }

  // Integer check
  if (Math.abs(val) < tol) {
    return { plain: '0', display: '0', latex: '0', kind: 'integer' };
  }
  const rounded = Math.round(val);
  if (Math.abs(val - rounded) < tol) {
    return { plain: `${rounded}`, display: `${rounded}`, latex: `${rounded}`, kind: 'integer' };
  }

  const sign = val < 0 ? -1 : 1;
  const absV = Math.abs(val);

  // Clean small rational fractions p/q (q <= 24)
  if (options.allowFractions !== false) {
    for (let q = 2; q <= 24; q++) {
      const p = Math.round(absV * q);
      if (p > 0 && Math.abs(absV - p / q) < tol && gcd(p, q) === 1) {
        const sn = sign * p;
        return {
          plain: `${sn}/${q}`,
          display: `${sn}/${q}`,
          latex: `${sign < 0 ? '-' : ''}\\frac{${p}}{${q}}`,
          kind: 'fraction',
        };
      }
    }
  }

  // Multiples of π: (p/q)·π for small p, q
  if (options.allowPi !== false) {
    const ratioPi = absV / Math.PI;
    for (let q = 1; q <= 12; q++) {
      const p = Math.round(ratioPi * q);
      if (p > 0 && p <= 24 && Math.abs(ratioPi - p / q) < tol && gcd(p, q) === 1) {
        const f = formatPiMultiple(sign * p, q);
        return { ...f, kind: 'pi' };
      }
    }
  }

  // Multiples of e: (p/q)·e
  if (options.allowE !== false) {
    const ratioE = absV / Math.E;
    for (let q = 1; q <= 6; q++) {
      const p = Math.round(ratioE * q);
      if (p > 0 && p <= 12 && Math.abs(ratioE - p / q) < tol && gcd(p, q) === 1) {
        const f = formatEMultiple(sign * p, q);
        return { ...f, kind: 'e' };
      }
    }
  }

  // Pure square-root multiples (p/q)·√d for square-free d in [2..30], small p, q
  if (options.allowRadicals !== false) {
    const sqFree = [2, 3, 5, 6, 7, 10, 11, 13, 14, 15, 17, 19, 21, 22, 23, 26, 29, 30];
    for (const d of sqFree) {
      const ratio = absV / Math.sqrt(d);
      for (let q = 1; q <= 6; q++) {
        const p = Math.round(ratio * q);
        if (p > 0 && p <= 12 && Math.abs(ratio - p / q) < tol && gcd(p, q) === 1) {
          const f = rationalizeDenom(sign * p, d, q);
          return { ...f, kind: 'radical' };
        }
      }
    }
    // Pure cube roots ∛d for small cube-free d
    const cubeFree = [2, 3, 4, 5, 6, 7, 9, 10];
    for (const d of cubeFree) {
      if (Math.abs(absV - Math.cbrt(d)) < tol) {
        const f = formatExactCubeRoot(sign * d);
        return { ...f, kind: 'cbrt' };
      }
    }
  }

  return null;
}

/** Exact unit-circle angle table (radians → degree integer). */
const EXACT_ANGLE_DEG_MAP: Array<{ rad: number; deg: number; plain: string; display: string; latex: string }> = [
  { rad: 0, deg: 0, plain: '0', display: '0', latex: '0' },
  { rad: Math.PI / 6, deg: 30, plain: 'pi/6', display: 'π/6', latex: '\\frac{\\pi}{6}' },
  { rad: Math.PI / 4, deg: 45, plain: 'pi/4', display: 'π/4', latex: '\\frac{\\pi}{4}' },
  { rad: Math.PI / 3, deg: 60, plain: 'pi/3', display: 'π/3', latex: '\\frac{\\pi}{3}' },
  { rad: Math.PI / 2, deg: 90, plain: 'pi/2', display: 'π/2', latex: '\\frac{\\pi}{2}' },
  { rad: (2 * Math.PI) / 3, deg: 120, plain: '2*pi/3', display: '2π/3', latex: '\\frac{2\\pi}{3}' },
  { rad: (3 * Math.PI) / 4, deg: 135, plain: '3*pi/4', display: '3π/4', latex: '\\frac{3\\pi}{4}' },
  { rad: (5 * Math.PI) / 6, deg: 150, plain: '5*pi/6', display: '5π/6', latex: '\\frac{5\\pi}{6}' },
  { rad: Math.PI, deg: 180, plain: 'pi', display: 'π', latex: '\\pi' },
  { rad: -Math.PI / 6, deg: -30, plain: '-pi/6', display: '-π/6', latex: '-\\frac{\\pi}{6}' },
  { rad: -Math.PI / 4, deg: -45, plain: '-pi/4', display: '-π/4', latex: '-\\frac{\\pi}{4}' },
  { rad: -Math.PI / 3, deg: -60, plain: '-pi/3', display: '-π/3', latex: '-\\frac{\\pi}{3}' },
  { rad: -Math.PI / 2, deg: -90, plain: '-pi/2', display: '-π/2', latex: '-\\frac{\\pi}{2}' },
];

export function formatAngleWithDegree(radValue: number): string | undefined {
  for (const entry of EXACT_ANGLE_DEG_MAP) {
    if (Math.abs(radValue - entry.rad) < 1e-10) {
      return `${entry.deg}°`;
    }
  }
  const deg = (radValue * 180) / Math.PI;
  if (Number.isFinite(deg)) {
    const r = Math.round(deg);
    if (Math.abs(deg - r) < 1e-6) return `${r}°`;
  }
  return undefined;
}

/** Exact unit-circle forward trig lookup for multiples of 15° / 30° / 45° / 60° / 90°. */
function exactTrigByDeg(
  fn: 'sin' | 'cos' | 'tan' | 'cot' | 'sec' | 'csc',
  degRaw: number
): { plain: string; display: string; latex: string } | null {
  const norm = ((degRaw % 360) + 360) % 360;
  const eps = 1e-9;
  const near = (a: number, b: number) => Math.abs(a - b) < eps;
  const exactAngles = [0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330];
  const matched = exactAngles.find((a) => near(norm, a));
  if (matched === undefined) return null;

  const sinTable: Record<number, { plain: string; display: string; latex: string }> = {
    0: { plain: '0', display: '0', latex: '0' },
    30: { plain: '1/2', display: '1/2', latex: '\\frac{1}{2}' },
    45: { plain: 'sqrt(2)/2', display: '√2/2', latex: '\\frac{\\sqrt{2}}{2}' },
    60: { plain: 'sqrt(3)/2', display: '√3/2', latex: '\\frac{\\sqrt{3}}{2}' },
    90: { plain: '1', display: '1', latex: '1' },
    120: { plain: 'sqrt(3)/2', display: '√3/2', latex: '\\frac{\\sqrt{3}}{2}' },
    135: { plain: 'sqrt(2)/2', display: '√2/2', latex: '\\frac{\\sqrt{2}}{2}' },
    150: { plain: '1/2', display: '1/2', latex: '\\frac{1}{2}' },
    180: { plain: '0', display: '0', latex: '0' },
    210: { plain: '-1/2', display: '-1/2', latex: '-\\frac{1}{2}' },
    225: { plain: '-sqrt(2)/2', display: '-√2/2', latex: '-\\frac{\\sqrt{2}}{2}' },
    240: { plain: '-sqrt(3)/2', display: '-√3/2', latex: '-\\frac{\\sqrt{3}}{2}' },
    270: { plain: '-1', display: '-1', latex: '-1' },
    300: { plain: '-sqrt(3)/2', display: '-√3/2', latex: '-\\frac{\\sqrt{3}}{2}' },
    315: { plain: '-sqrt(2)/2', display: '-√2/2', latex: '-\\frac{\\sqrt{2}}{2}' },
    330: { plain: '-1/2', display: '-1/2', latex: '-\\frac{1}{2}' },
  };
  const tanTable: Record<number, { plain: string; display: string; latex: string } | null> = {
    0: { plain: '0', display: '0', latex: '0' },
    30: { plain: 'sqrt(3)/3', display: '√3/3', latex: '\\frac{\\sqrt{3}}{3}' },
    45: { plain: '1', display: '1', latex: '1' },
    60: { plain: 'sqrt(3)', display: '√3', latex: '\\sqrt{3}' },
    90: null,
    120: { plain: '-sqrt(3)', display: '-√3', latex: '-\\sqrt{3}' },
    135: { plain: '-1', display: '-1', latex: '-1' },
    150: { plain: '-sqrt(3)/3', display: '-√3/3', latex: '-\\frac{\\sqrt{3}}{3}' },
    180: { plain: '0', display: '0', latex: '0' },
    210: { plain: 'sqrt(3)/3', display: '√3/3', latex: '\\frac{\\sqrt{3}}{3}' },
    225: { plain: '1', display: '1', latex: '1' },
    240: { plain: 'sqrt(3)', display: '√3', latex: '\\sqrt{3}' },
    270: null,
    300: { plain: '-sqrt(3)', display: '-√3', latex: '-\\sqrt{3}' },
    315: { plain: '-1', display: '-1', latex: '-1' },
    330: { plain: '-sqrt(3)/3', display: '-√3/3', latex: '-\\frac{\\sqrt{3}}{3}' },
  };
  if (fn === 'sin') return sinTable[matched] ?? null;
  if (fn === 'cos') return sinTable[(matched + 90) % 360] ?? null;
  if (fn === 'tan') return tanTable[matched] ?? null;
  return null;
}

function extractBalancedCall(
  expr: string,
  fnPattern: RegExp
): { fn: string; arg: string } | null {
  const m = expr.match(fnPattern);
  if (!m) return null;
  const fn = m[1];
  const openIdx = m[0].length - 1;
  if (expr[openIdx] !== '(') return null;
  let depth = 0;
  for (let i = openIdx; i < expr.length; i++) {
    if (expr[i] === '(') depth++;
    else if (expr[i] === ')') {
      depth--;
      if (depth === 0) {
        if (i !== expr.length - 1) return null;
        return { fn, arg: expr.slice(openIdx + 1, i).trim() };
      }
    }
  }
  return null;
}

/**
 * Evaluates exact elementary symbolic expressions directly before falling back to nerdamer/mathjs:
 * - Forward trig: sin(pi/6)=1/2, cos(pi/3)=1/2, tan(pi/4)=1, cos(30 deg)=√3/2
 * - Inverse trig: asin(0.5)=π/6, acos(0.5)=π/3, atan(1)=π/4, atan(1/sqrt(3))=π/6
 * - Logarithms: log(8,2)=3, log(100)=2, log10(1000)=3, log2(16)=4, ln(e^2)=2
 * - Pure radicals & cube roots: sqrt(3)=√3, sqrt(8)=2√2, sqrt(12)=2√3, 1/sqrt(3)=√3/3, cbrt(3)=∛3
 * - Rational multiples of π and e: pi/3=π/3, 2*pi=2π, 2*pi/3=2π/3
 */
export function evalExactSpecialFunction(
  normExpr: string,
  angleMode: 'radians' | 'degrees' = 'radians'
): { plain: string; display: string; latex: string; numericVal: number; degreeEquiv?: string; explanation: string } | null {
  const s = normExpr.trim();

  // 1. Forward trig: sin(arg), cos(arg), tan(arg), cot(arg), sec(arg), csc(arg)
  const trigM = extractBalancedCall(s, /^(sin|cos|tan|cot|sec|csc)\s*\(/i);
  if (trigM) {
    const fn = trigM.fn.toLowerCase() as 'sin' | 'cos' | 'tan' | 'cot' | 'sec' | 'csc';
    const rawArg = trigM.arg.trim();
    const hasDeg = /\bdeg(?:rees)?\b|°/i.test(rawArg);
    const cleanedArg = rawArg.replace(/\bdeg(?:rees)?\b|°/gi, '').replace(/π/g, 'pi').trim();
    try {
      const argNum = Number(math.evaluate(cleanedArg));
      if (Number.isFinite(argNum)) {
        const degVal = hasDeg || angleMode === 'degrees' ? argNum : (argNum * 180) / Math.PI;
        const normDeg = ((degVal % 360) + 360) % 360;
        const nearDeg = (target: number) => Math.abs(normDeg - target) < 1e-8;
        if (
          ((fn === 'tan' || fn === 'sec') && (nearDeg(90) || nearDeg(270))) ||
          ((fn === 'cot' || fn === 'csc') && (nearDeg(0) || nearDeg(180) || nearDeg(360)))
        ) {
          return {
            plain: 'Undefined',
            display: 'Undefined',
            latex: '\\text{Undefined}',
            numericVal: NaN,
            explanation: `${fn}(${rawArg}) has a vertical asymptote (division by zero) at this angle.`,
          };
        }
        if (fn === 'sin' || fn === 'cos' || fn === 'tan') {
          const hit = exactTrigByDeg(fn, degVal);
          if (hit) {
            const rad = (degVal * Math.PI) / 180;
            const numericVal = fn === 'sin' ? Math.sin(rad) : fn === 'cos' ? Math.cos(rad) : Math.tan(rad);
            return {
              ...hit,
              numericVal,
              explanation: `Exact unit-circle value for ${fn}(${rawArg}).`,
            };
          }
        }
      }
    } catch {}
  }

  // 2. Inverse trig: asin/arcsin, acos/arccos, atan/arctan
  const invM = extractBalancedCall(s, /^(asin|acos|atan|arcsin|arccos|arctan)\s*\(/i);
  if (invM) {
    const rawFn = invM.fn.toLowerCase();
    const fn = rawFn.startsWith('arc') ? rawFn.slice(3) : rawFn;
    const rawArg = invM.arg.trim().replace(/π/g, 'pi').replace(/√\s*\(([^)]+)\)/g, 'sqrt($1)').replace(/√(\d+)/g, 'sqrt($1)');
    try {
      const argVal = Number(math.evaluate(rawArg));
      if (Number.isFinite(argVal)) {
        let rad = NaN;
        if (fn === 'asin' && Math.abs(argVal) <= 1 + 1e-12) rad = Math.asin(Math.max(-1, Math.min(1, argVal)));
        else if (fn === 'acos' && Math.abs(argVal) <= 1 + 1e-12) rad = Math.acos(Math.max(-1, Math.min(1, argVal)));
        else if (fn === 'atan') rad = Math.atan(argVal);
        if (Number.isFinite(rad)) {
          for (const entry of EXACT_ANGLE_DEG_MAP) {
            if (Math.abs(rad - entry.rad) < 1e-10) {
              const degStr = `${entry.deg}°`;
              return {
                plain: entry.plain,
                display: entry.display,
                latex: entry.latex,
                numericVal: rad,
                degreeEquiv: angleMode === 'degrees' ? degStr : undefined,
                explanation: `Evaluate ${rawFn}(${rawArg}) using exact unit-circle values (${entry.display} = ${degStr}).`,
              };
            }
          }
        }
      }
    } catch {}
  }

  // 3. Exact logarithms: log(x, base), log2(x), log10(x), ln(e^k)
  const logBaseM = s.match(/^log\s*\(([^,()]+),\s*([^()]+)\)$/i);
  if (logBaseM) {
    try {
      const val = Number(math.evaluate(logBaseM[1].replace(/π/g, 'pi')));
      const base = Number(math.evaluate(logBaseM[2].replace(/π/g, 'pi')));
      if (val > 0 && base > 0 && Math.abs(base - 1) > 1e-12) {
        const res = Math.log(val) / Math.log(base);
        const rec = recognizeExactSymbolic(res, { tol: 1e-12, allowPi: false, allowE: false, allowRadicals: false });
        if (rec) {
          return {
            plain: rec.plain,
            display: rec.display,
            latex: rec.latex,
            numericVal: res,
            explanation: `Since ${base}^(${rec.display}) = ${val}, log_${base}(${val}) = ${rec.display}.`,
          };
        }
      }
    } catch {}
  }
  const log10M = extractBalancedCall(s, /^(log10)\s*\(/i);
  if (log10M) {
    try {
      const val = Number(math.evaluate(log10M.arg));
      if (val > 0) {
        const res = Math.log10(val);
        const rec = recognizeExactSymbolic(res, { tol: 1e-12, allowPi: false, allowE: false, allowRadicals: false });
        if (rec) {
          return { plain: rec.plain, display: rec.display, latex: rec.latex, numericVal: res, explanation: `Exact base-10 logarithm: 10^(${rec.display}) = ${val}.` };
        }
      }
    } catch {}
  }
  const log2M = extractBalancedCall(s, /^(log2)\s*\(/i);
  if (log2M) {
    try {
      const val = Number(math.evaluate(log2M.arg));
      if (val > 0) {
        const res = Math.log2(val);
        const rec = recognizeExactSymbolic(res, { tol: 1e-12, allowPi: false, allowE: false, allowRadicals: false });
        if (rec) {
          return { plain: rec.plain, display: rec.display, latex: rec.latex, numericVal: res, explanation: `Exact base-2 logarithm: 2^(${rec.display}) = ${val}.` };
        }
      }
    } catch {}
  }
  const lnCall = extractBalancedCall(s, /^(ln)\s*\(/i);
  if (lnCall) {
    const lnInner = lnCall.arg.replace(/^\(\s*e\s*\)\s*\^/i, 'e^');
    const lnExpM = lnInner.match(/^e\s*(?:\^\s*\(?(.+?)\)?)?$/i);
    if (lnExpM) {
      const expStr = (lnExpM[1] || '1').trim();
      try {
        const expNum = Number(math.evaluate(expStr));
        if (Number.isFinite(expNum)) {
          const rec = recognizeExactSymbolic(expNum, { tol: 1e-12, allowPi: false, allowE: false, allowRadicals: false });
          const disp = rec ? rec.display : polishSymbolicDisplay(expStr);
          const plain = rec ? rec.plain : expStr;
          const latex = rec ? rec.latex : expStr;
          return { plain, display: disp, latex, numericVal: expNum, explanation: `Natural log identity: ln(e^a) = a.` };
        }
      } catch {}
    }
    // Principal-branch natural logarithm of negative real numbers: ln(-r) = ln(r) + iπ
    try {
      const rawArg = lnCall.arg.trim().replace(/π/g, 'pi');
      const val = Number(math.evaluate(rawArg));
      if (Number.isFinite(val)) {
        if (val === 0) {
          return {
            plain: 'Undefined',
            display: 'Undefined (−∞ as x → 0⁺)',
            latex: '\\text{Undefined}',
            numericVal: NaN,
            explanation: 'ln(0) is undefined (vertical asymptote; approaches −∞ as x → 0⁺).',
          };
        }
        if (val === 1) {
          return { plain: '0', display: '0', latex: '0', numericVal: 0, explanation: 'Natural log identity: ln(1) = 0.' };
        }
        if (val < 0) {
          const absV = Math.abs(val);
          if (Math.abs(absV - 1) < 1e-12) {
            return {
              plain: 'i*pi',
              display: 'iπ',
              latex: 'i\\pi',
              numericVal: NaN,
              explanation: "Euler's identity e^(iπ) = −1 gives the principal complex value ln(−1) = iπ.",
            };
          }
          const absStr = Number.isInteger(absV) ? String(absV) : String(Number(absV.toFixed(6)));
          return {
            plain: `ln(${absStr}) + i*pi`,
            display: `ln(${absStr}) + iπ`,
            latex: `\\ln(${absStr}) + i\\pi`,
            numericVal: NaN,
            explanation: `Principal complex branch: ln(−${absStr}) = ln(${absStr}) + iπ.`,
          };
        }
      }
    } catch {}
  }

  // 4. Pure integer sqrt(n) / cbrt(n)
  const sqrtIntM = s.match(/^sqrt\s*\(\s*\(?\s*(-?\d+)\s*\)?\s*\)$/i);
  if (sqrtIntM) {
    const n = Number(sqrtIntM[1]);
    if (Number.isInteger(n) && Math.abs(n) <= 100000) {
      const f = formatExactRadical(n);
      const numVal = n >= 0 ? Math.sqrt(n) : NaN;
      return { ...f, numericVal: numVal, explanation: `Simplified exact radical form of √${n}.` };
    }
  }
  const cbrtIntM = s.match(/^cbrt\s*\(\s*\(?\s*(-?\d+)\s*\)?\s*\)$/i);
  if (cbrtIntM) {
    const n = Number(cbrtIntM[1]);
    if (Number.isInteger(n) && Math.abs(n) <= 100000) {
      const f = formatExactCubeRoot(n);
      return { ...f, numericVal: Math.cbrt(n), explanation: `Simplified exact cube root form of ∛${n}.` };
    }
  }

  // 5. Simple rationalized radical denominator: a / sqrt(b)
  const ratM = s.match(/^(-?\d+)\s*\/\s*sqrt\s*\(\s*(\d+)\s*\)$/i);
  if (ratM) {
    const a = Number(ratM[1]);
    const b = Number(ratM[2]);
    if (Number.isInteger(a) && Number.isInteger(b) && b > 0 && b <= 10000) {
      const f = rationalizeDenom(a, b, b);
      return { ...f, numericVal: a / Math.sqrt(b), explanation: `Rationalize the denominator by multiplying top and bottom by √${b}.` };
    }
  }

  // 6. Pure sqrt(a)/b simplified
  const sqrtOverM = s.match(/^(-?\d+)?\s*\*?\s*sqrt\s*\(\s*(\d+)\s*\)\s*\/\s*(\d+)$/i);
  if (sqrtOverM) {
    const c = sqrtOverM[1] ? Number(sqrtOverM[1]) : 1;
    const rad = Number(sqrtOverM[2]);
    const den = Number(sqrtOverM[3]);
    if (den > 0 && rad > 0) {
      const f = rationalizeDenom(c, rad, den);
      return { ...f, numericVal: (c * Math.sqrt(rad)) / den, explanation: `Simplify exact radical fraction.` };
    }
  }

  // 7. Pure rational multiple of pi: (a/b)*pi or a*pi/b or pi/b
  const piMultM = s.match(/^(-?\d+)?\s*\*?\s*pi\s*(?:\/\s*(\d+))?$/i);
  if (piMultM) {
    const n = piMultM[1] ? Number(piMultM[1]) : 1;
    const d = piMultM[2] ? Number(piMultM[2]) : 1;
    if (d > 0) {
      const f = formatPiMultiple(n, d);
      return { ...f, numericVal: (n * Math.PI) / d, explanation: `Exact symbolic multiple of π.` };
    }
  }

  return null;
}

/**
 * Formats a numeric value using exact symbolic recognition when valid (for Graph features, key points, engineering results).
 */
export function fmtRadicalOrNum(
  val: number,
  precision = 4,
  mode: AnswerDisplayMode = 'auto'
): { text: string; isExact: boolean } {
  if (!Number.isFinite(val)) return { text: val > 0 ? '+∞' : val < 0 ? '−∞' : 'undef', isExact: false };
  if (Math.abs(val) < 1e-11) return { text: '0', isExact: true };
  if (mode !== 'decimal') {
    const rec = recognizeExactSymbolic(val, { tol: 1e-8 });
    if (rec) {
      return { text: rec.display, isExact: true };
    }
  }
  const rounded = Number(val.toFixed(precision));
  return { text: String(rounded), isExact: Math.abs(val - Math.round(val)) < 1e-10 };
}

export function formatByAnswerMode(
  exactDisplay: string,
  decimalDisplay: string | undefined,
  mode: AnswerDisplayMode,
  isExact: boolean
): string {
  if (mode === 'decimal') {
    return decimalDisplay || exactDisplay;
  }
  if (mode === 'both' && decimalDisplay && decimalDisplay !== exactDisplay) {
    return `${exactDisplay} ≈ ${decimalDisplay}`;
  }
  // 'auto' and 'exact' prioritize exact symbolic form
  if (isExact) return exactDisplay;
  return decimalDisplay || exactDisplay;
}

/**
 * Polishes raw nerdamer/display strings into clean canonical math notation:
 * - (-1/3)*3^(1/2) -> -√3/3
 * - 3^(-1/2) -> √3/3
 * - (1/2)1/√x -> 1/(2√x)
 * - cbrt(3) -> ∛3
 * - sqrt(8) -> 2√2, sqrt(12) -> 2√3, sqrt(18) -> 3√2, sqrt(27) -> 3√3, sqrt(48) -> 4√3, sqrt(50) -> 5√2, sqrt(72) -> 6√2, sqrt(75) -> 5√3
 * - 2.0 -> 2
 */
export function polishSymbolicDisplay(raw: string): string {
  if (!raw) return '';
  let s = String(raw);

  // Strip trailing .0 from pure integer floats (e.g. 2.0 -> 2)
  s = s.replace(/\b(\d+)\.0+(?!\d)/g, '$1');

  // Convert cbrt(n) -> ∛ simplified
  s = s.replace(/\bcbrt\s*\(\s*(-?\d+)\s*\)/gi, (_, numStr) => {
    const n = Number(numStr);
    if (Number.isInteger(n) && Math.abs(n) <= 100000) return formatExactCubeRoot(n).display;
    return `∛(${numStr})`;
  });

  // Simplify (-1/d)*d^(1/2) or (1/d)*d^(1/2) -> ±√d/d
  s = s.replace(
    /\(\s*(-?\d+)\s*\/\s*(\d+)\s*\)\s*[*·×]?\s*(\d+)\s*\^\s*\(\s*1\s*\/\s*2\s*\)/g,
    (_, nStr, dStr, radStr) => rationalizeDenom(Number(nStr), Number(radStr), Number(dStr)).display
  );

  // Simplify b^(-1/2) -> √b/b
  s = s.replace(/(\d+)\s*\^\s*\(\s*-\s*1\s*\/\s*2\s*\)/g, (_, bStr) => {
    const b = Number(bStr);
    if (Number.isInteger(b) && b > 0 && b <= 10000) return rationalizeDenom(1, b, b).display;
    return `1/√${bStr}`;
  });

  // Simplify b^(1/2) -> √b simplified
  s = s.replace(/(\d+)\s*\^\s*\(\s*1\s*\/\s*2\s*\)/g, (_, bStr) => {
    const b = Number(bStr);
    if (Number.isInteger(b) && b >= 0 && b <= 100000) return formatExactRadical(b).display;
    return `√${bStr}`;
  });

  // Simplify b^(1/3) -> ∛b simplified
  s = s.replace(/(\d+)\s*\^\s*\(\s*1\s*\/\s*3\s*\)/g, (_, bStr) => {
    const b = Number(bStr);
    if (Number.isInteger(b) && b >= 0 && b <= 100000) return formatExactCubeRoot(b).display;
    return `∛${bStr}`;
  });

  // Simplify derivative form (n/d)1/√x -> n/(d√x)
  s = s.replace(
    /\(\s*(\d+)\s*\/\s*(\d+)\s*\)\s*[*·×]?\s*1\s*\/\s*√\s*([A-Za-z0-9]+)/g,
    (_, n, d, v) => (n === '1' ? `1/(${d}√${v})` : `${n}/(${d}√${v})`)
  );

  // Simplify integer √n -> out√rad (e.g. √8 -> 2√2, √12 -> 2√3)
  s = s.replace(/√(\d+)(?![0-9.])/g, (match, numStr) => {
    const n = Number(numStr);
    if (Number.isInteger(n) && n >= 0 && n <= 100000) {
      return formatExactRadical(n).display;
    }
    return match;
  });

  // Rationalize pure 1/√n or a/√n
  s = s.replace(/(?<![A-Za-z0-9_])(-?\d+)\s*\/\s*√(\d+)(?![0-9.])/g, (match, aStr, bStr) => {
    const a = Number(aStr);
    const b = Number(bStr);
    if (Number.isInteger(a) && Number.isInteger(b) && b > 0 && b <= 10000) {
      return rationalizeDenom(a, b, b).display;
    }
    return match;
  });

  // Clean `1*π` -> `π`, `1π` -> `π`
  s = s.replace(/(?<!\d)1π/g, 'π');

  // Clean `log(x)` in calculus/display -> `ln|x|` only when untouched natural log isn't base-specified
  return s.replace(/\s{2,}/g, ' ').trim();
}
