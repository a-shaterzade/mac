import * as math from 'mathjs';
import nerdamer from 'nerdamer';
import {
  extractPolynomialCoeffs,
  extractRationalFromNode,
  polyDegree,
  trimPoly,
} from './globalSolver';
import { toLatexSafe, toMathDisplay } from './normalizer';
import { polishSymbolicDisplay, recognizeExactSymbolic } from './symbolicFormat';
import { ConceptItem, StepItem } from './types';

export type LimitDirection = 'left' | 'right' | 'both';

export type IndeterminateForm =
  | '0/0'
  | '∞/∞'
  | '0*∞'
  | '∞-∞'
  | '0^0'
  | '1^∞'
  | '∞^0';

export type LimitProofStatus =
  | 'exact_analytical'
  | 'diverges'
  | 'does_not_exist'
  | 'undefined'
  | 'cannot_determine';

export interface ParsedLimitCall {
  body: string;
  variable: string;
  targetRaw: string;
  targetDisplay: string;
  targetLatex: string;
  targetKind: 'posInf' | 'negInf' | 'finite';
  targetValue: number;
  direction: LimitDirection;
}

export interface NumericalVerification {
  checked: boolean;
  passed: boolean;
  leftEstimate?: number | null;
  rightEstimate?: number | null;
  samples: Array<{ x: string; fx: string }>;
  instabilityDetected?: boolean;
  note: string;
}

export interface LimitValue {
  status: 'finite' | 'posInf' | 'negInf' | 'dne' | 'undefined' | 'cannot_determine';
  plain: string;
  display: string;
  latex: string;
  numericVal?: number;
  isExact: boolean;
  reason?: string;
}

export interface LimitSolveResult {
  success: boolean;
  value: LimitValue;
  parsed: ParsedLimitCall;
  indeterminateForm: IndeterminateForm | null;
  transformationApplied: string | null;
  solvingMethod: string;
  methodsAttempted: string[];
  proofStatus: LimitProofStatus;
  numericalVerification: NumericalVerification;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  verificationText: string;
  errorMessage?: string;
}

interface InternalLimitOutcome {
  value: LimitValue;
  indeterminateForm: IndeterminateForm | null;
  transformationApplied: string | null;
  solvingMethod: string;
  methodsAttempted: string[];
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  usedLHopital?: boolean;
}

const INF_SYMBOL = '∞';
const NEG_INF_DISPLAY = '−∞';
const POS_INF_DISPLAY = '+∞';

function displayFormLabel(form: IndeterminateForm): string {
  switch (form) {
    case '∞-∞':
      return '∞ − ∞';
    case '0*∞':
      return '0 × ∞';
    default:
      return form;
  }
}

function directionArrowSuffix(dir: LimitDirection): string {
  if (dir === 'left') return '⁻';
  if (dir === 'right') return '⁺';
  return '';
}

function directionLatexSuffix(dir: LimitDirection): string {
  if (dir === 'left') return '^{-}';
  if (dir === 'right') return '^{+}';
  return '';
}

function formatLimitNotationLatex(body: string, v: string, parsed: ParsedLimitCall): string {
  const dirTex = parsed.targetKind === 'finite' ? directionLatexSuffix(parsed.direction) : '';
  return `\\lim_{${v} \\to ${parsed.targetLatex}${dirTex}} \\left(${toLatexSafe(body)}\\right)`;
}

function formatLimitNotationDisplay(body: string, v: string, targetDisplay: string, dir: LimitDirection, isFiniteTarget: boolean): string {
  const suf = isFiniteTarget ? directionArrowSuffix(dir) : '';
  return `lim(${v}→${targetDisplay}${suf}) [${toMathDisplay(body)}]`;
}

/** Split top-level comma-separated arguments respecting (), [], {}. */
function splitBalancedArgs(argList: string): string[] {
  const args: string[] = [];
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let start = 0;

  for (let i = 0; i < argList.length; i++) {
    const ch = argList[i];
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === ',' && depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
      args.push(argList.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = argList.slice(start).trim();
  if (tail || args.length > 0) args.push(tail);
  return args;
}

/** Find matching closing parenthesis starting from openIdx. */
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

/**
 * Strip balanced outer parentheses only when the opening '(' at 0 matches the closing ')' at end.
 */
function stripOuterParens(expr: string): string {
  let s = expr.trim();
  while (s.startsWith('(') && findMatchingParen(s, 0) === s.length - 1) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

/** Normalize standalone infinity tokens for Nerdamer / mathjs. */
export function normalizeLimitExpr(expr: string): string {
  return expr
    .trim()
    .replace(/−/g, '-')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/∞/g, 'Infinity')
    .replace(/√\s*\(([^()]+)\)/g, 'sqrt($1)')
    .replace(/√\s*([A-Za-z0-9]+)/g, 'sqrt($1)')
    .replace(/\b(?:oo|inf|infinity)\b/gi, 'Infinity')
    .replace(/\bAbs\s*\(/g, 'abs(')
    .replace(/\barcsin\b/g, 'asin')
    .replace(/\barccos\b/g, 'acos')
    .replace(/\barctan\b/g, 'atan')
    .replace(/\*\*/g, '^')
    .replace(/(\w|\))\s*²/g, '$1^2')
    .replace(/(\w|\))\s*³/g, '$1^3');
}

function normalizeDirectionToken(rawDir: string): LimitDirection | null {
  const d = rawDir.trim().toLowerCase().replace(/^['"]|['"]$/g, '');
  if (!d || d === 'both' || d === 'two-sided' || d === 'twosided' || d === '2') return 'both';
  if (d === 'left' || d === '-' || d === '-1' || d === 'from left' || d === 'l' || d === 'minus') return 'left';
  if (d === 'right' || d === '+' || d === '+1' || d === 'from right' || d === 'r' || d === 'plus') return 'right';
  return null;
}

/**
 * Balanced-parenthesis parser for Limit(expr, var, target [, direction]).
 * Never relies on naive regexes that break on nested parentheses or commas.
 */
export function parseLimitCall(rawNormalized: string): ParsedLimitCall | null {
  const trimmed = rawNormalized.trim();
  const headerMatch = trimmed.match(/^limit\s*\(/i);
  if (!headerMatch) return null;

  const openIdx = trimmed.indexOf('(');
  const closeIdx = findMatchingParen(trimmed, openIdx);
  if (closeIdx === -1 || closeIdx !== trimmed.length - 1) return null;

  const inside = trimmed.slice(openIdx + 1, closeIdx);
  const args = splitBalancedArgs(inside);
  if (args.length < 3 || args.length > 4) return null;

  const body = normalizeLimitExpr(args[0]);
  const variable = args[1].trim();
  if (!body || !/^[A-Za-z][A-Za-z0-9_]*$/.test(variable)) return null;

  let targetStr = args[2].trim();
  let direction: LimitDirection = 'both';

  // Detect optional 4th direction arg
  if (args.length === 4 && args[3].trim()) {
    const parsedDir = normalizeDirectionToken(args[3]);
    if (parsedDir) direction = parsedDir;
  }

  // Detect direction suffix embedded in target like 0+, 0-, 0^+, 0^-, 2^+, 2^-
  const dirSuffixMatch = targetStr.match(/^(.+?)\s*\^?\s*([+-])$/);
  if (dirSuffixMatch) {
    const basePart = dirSuffixMatch[1].trim();
    // Avoid misreading standalone "+oo", "-oo", "+1", "-2", "+Infinity"
    const isInfWord = /^(?:\+|-)?(?:oo|inf|infinity|∞)$/i.test(targetStr);
    const isSignedNum = /^[+-]\s*\d/.test(targetStr);
    if (!isInfWord && !isSignedNum && basePart) {
      targetStr = basePart;
      if (direction === 'both') {
        direction = dirSuffixMatch[2] === '+' ? 'right' : 'left';
      }
    }
  }

  // Classify target
  const tClean = targetStr.replace(/\s+/g, '').replace(/−/g, '-').toLowerCase();
  if (tClean === 'oo' || tClean === '+oo' || tClean === 'inf' || tClean === '+inf' || tClean === 'infinity' || tClean === '+infinity' || tClean === '∞' || tClean === '+∞') {
    return {
      body,
      variable,
      targetRaw: 'Infinity',
      targetDisplay: '+∞',
      targetLatex: '+\\infty',
      targetKind: 'posInf',
      targetValue: Infinity,
      direction: 'both',
    };
  }
  if (tClean === '-oo' || tClean === '-inf' || tClean === '-infinity' || tClean === '-∞') {
    return {
      body,
      variable,
      targetRaw: '-Infinity',
      targetDisplay: '−∞',
      targetLatex: '-\\infty',
      targetKind: 'negInf',
      targetValue: -Infinity,
      direction: 'both',
    };
  }

  const targetNorm = normalizeLimitExpr(targetStr);
  let targetVal = NaN;
  try {
    const ev = math.evaluate(targetNorm.replace(/\bln\(/g, 'log('), { pi: Math.PI, e: Math.E });
    if (typeof ev === 'number' && Number.isFinite(ev)) targetVal = ev;
  } catch {
    // non-numeric symbolic target
  }
  if (!Number.isFinite(targetVal)) return null;

  return {
    body,
    variable,
    targetRaw: targetNorm,
    targetDisplay: toMathDisplay(targetStr),
    targetLatex: toLatexSafe(targetNorm),
    targetKind: 'finite',
    targetValue: targetVal,
    direction,
  };
}

/** Check if a raw result string is actually unevaluated or indeterminate junk. */
function isInvalidLimitOutput(raw: string): boolean {
  const s = (raw || '').trim();
  if (!s) return true;
  if (/limit\s*\(/i.test(s)) return true;
  if (/\bNaN\b/i.test(s)) return true;
  if (/\bundefined\b/i.test(s) || /\bindeterminate\b/i.test(s) || /\bundef\b/i.test(s)) return true;
  if (/\boo\b/i.test(s)) return true;
  if (/Infinity/i.test(s) && !/^[+-]?\s*Infinity$/i.test(s)) return true;
  if (/\bInf\b/i.test(s) && !/^[+-]?\s*Inf$/i.test(s)) return true;
  if (/\+-\s*∞|∞\s*-\s*∞|0\s*\/\s*0|∞\s*\/\s*∞/.test(s)) return true;
  return false;
}

/** Prepare expression for math.js real numeric evaluation (ln -> log, log10, exp, trig, etc.). */
function toMathJsEvalExpr(expr: string): string {
  return normalizeLimitExpr(expr)
    .replace(/\bln\s*\(/g, 'log(')
    .replace(/\bcbrt\s*\(/g, 'cbrt(');
}

/** Create safe real-valued evaluator using math.compile. Returns null on complex/NaN/overflow. */
function createSafeEvaluator(expr: string, varName: string): ((x: number) => number | null) | null {
  try {
    const compiled = math.compile(toMathJsEvalExpr(expr));
    return (x: number): number | null => {
      try {
        const res = compiled.evaluate({
          [varName]: x,
          pi: Math.PI,
          e: Math.E,
        });
        if (typeof res === 'number') {
          return Number.isNaN(res) ? null : res;
        }
        if (res && typeof res === 'object' && 're' in res && 'im' in res) {
          const c = res as { re: number; im: number };
          if (Math.abs(c.im) < 1e-12 && !Number.isNaN(c.re)) return c.re;
          return null;
        }
        return null;
      } catch {
        return null;
      }
    };
  } catch {
    return null;
  }
}

function evalAt(expr: string, varName: string, x: number): number | null {
  const fn = createSafeEvaluator(expr, varName);
  return fn ? fn(x) : null;
}

/** Prepare expression for Nerdamer CAS (Nerdamer uses log() for natural log, NOT ln()). */
function toNerdamerExpr(expr: string): string {
  return normalizeLimitExpr(expr).replace(/\bln\s*\(/gi, 'log(');
}

/** Check if Nerdamer expression evaluates cleanly and simplifies to exact symbolic text. */
function nerdamerSimplifySafe(expr: string): string {
  try {
    return nerdamer(toNerdamerExpr(expr)).simplify().text();
  } catch {
    return expr;
  }
}

function nerdamerDiffSafe(expr: string, varName: string): string | null {
  try {
    const norm = toNerdamerExpr(expr);
    const d = nerdamer(`diff(${norm}, ${varName})`).text();
    if (!d || /diff\s*\(/i.test(d)) return null;
    try {
      const ds = nerdamer(d).simplify().text();
      if (ds && ds.length <= d.length + 25) return ds;
    } catch {
      // keep unsimplified d
    }
    return d;
  } catch {
    return null;
  }
}

function nerdamerSubSafe(expr: string, varName: string, valStr: string): string | null {
  try {
    const e = (nerdamer(toNerdamerExpr(expr)) as unknown as {
      sub: (v: string, val: string) => { simplify: () => { text: () => string }; text: () => string };
    }).sub(varName, `(${toNerdamerExpr(valStr)})`);
    try {
      return e.simplify().text();
    } catch {
      return e.text();
    }
  } catch {
    return null;
  }
}

/** Convert a numeric rational/float into canonical exact symbolic form where strictly justified. */
function formatExactFromNumber(val: number, tol = 1e-12): LimitValue {
  if (!Number.isFinite(val)) {
    return val > 0
      ? makePosInfValue()
      : makeNegInfValue();
  }
  if (Math.abs(val) < tol) {
    return { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true };
  }
  const recognized = recognizeExactSymbolic(val, { tol });
  if (recognized) {
    return {
      status: 'finite',
      plain: recognized.plain,
      display: recognized.display,
      latex: recognized.latex,
      numericVal: val,
      isExact: true,
    };
  }
  // Try clean small fraction p/q (q <= 120)
  const sign = val < 0 ? -1 : 1;
  const absV = Math.abs(val);
  let bestP = 0;
  let bestQ = 1;
  let bestErr = Infinity;
  for (let q = 1; q <= 120; q++) {
    const p = Math.round(absV * q);
    const err = Math.abs(absV - p / q);
    if (err < bestErr) {
      bestErr = err;
      bestP = p;
      bestQ = q;
    }
  }
  if (bestErr < tol && bestQ > 0) {
    const sn = sign * bestP;
    if (bestQ === 1) {
      return { status: 'finite', plain: `${sn}`, display: `${sn}`, latex: `${sn}`, numericVal: sn, isExact: true };
    }
    return {
      status: 'finite',
      plain: `${sn}/${bestQ}`,
      display: `${sn}/${bestQ}`,
      latex: `${sign < 0 ? '-' : ''}\\frac{${bestP}}{${bestQ}}`,
      numericVal: sn / bestQ,
      isExact: true,
    };
  }
  const rounded = Number(val.toPrecision(8));
  return {
    status: 'finite',
    plain: String(rounded),
    display: String(rounded),
    latex: String(rounded),
    numericVal: val,
    isExact: false,
  };
}

/** Format a Nerdamer/symbolic result string cleanly into exact LimitValue. */
function formatExactFromSymbolic(raw: string): LimitValue | null {
  const s = (raw || '').trim();
  if (!s) return null;
  if (/^\+?\s*(?:Inf|Infinity|oo|∞)$/i.test(s)) return makePosInfValue();
  if (/^-\s*(?:Inf|Infinity|oo|∞)$/i.test(s)) return makeNegInfValue();
  if (isInvalidLimitOutput(s)) return null;

  // Handle Nerdamer returning float like "1.0", "0.5", "-0.166666666666667", "0.333333333333333"
  if (/^[+-]?\d+\.\d+(?:e[+-]?\d+)?$/i.test(s)) {
    const num = Number(s);
    if (Number.isFinite(num)) {
      // Allow slightly looser tolerance for Nerdamer's rounded float outputs (e.g. 0.333333333333333)
      return formatExactFromNumber(num, 1e-10);
    }
  }

  // Integer
  if (/^[+-]?\d+$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) {
      return { status: 'finite', plain: String(n), display: String(n), latex: String(n), numericVal: n, isExact: true };
    }
  }

  // Clean fraction p/q
  const fracM = s.match(/^([+-]?\d+)\s*\/\s*(\d+)$/);
  if (fracM) {
    let p = Number(fracM[1]);
    let q = Number(fracM[2]);
    if (q !== 0) {
      const g = gcdInt(p, q);
      p /= g;
      q /= g;
      if (q < 0) {
        p = -p;
        q = -q;
      }
      if (q === 1) {
        return { status: 'finite', plain: String(p), display: String(p), latex: String(p), numericVal: p, isExact: true };
      }
      const sign = p < 0 ? '-' : '';
      return {
        status: 'finite',
        plain: `${p}/${q}`,
        display: `${p}/${q}`,
        latex: `${sign}\\frac{${Math.abs(p)}}{${q}}`,
        numericVal: p / q,
        isExact: true,
      };
    }
  }

  // Simplify e^1 -> e, 1*x -> x, log(e) -> 1, etc.
  let simplified = s;
  try {
    const candidate = nerdamer(normalizeLimitExpr(s)).simplify().text();
    if (candidate && !isInvalidLimitOutput(candidate)) simplified = candidate;
  } catch {
    // keep s
  }
  if (/^e\^1$/i.test(simplified)) simplified = 'e';
  if (/^e\^0$/i.test(simplified)) simplified = '1';
  if (/^\+?\s*(?:Inf|Infinity)$/i.test(simplified)) return makePosInfValue();
  if (/^-\s*(?:Inf|Infinity)$/i.test(simplified)) return makeNegInfValue();

  let numVal: number | undefined;
  try {
    const ev = math.evaluate(toMathJsEvalExpr(simplified), { pi: Math.PI, e: Math.E });
    if (typeof ev === 'number' && Number.isFinite(ev)) numVal = ev;
  } catch {
    // leave undefined
  }

  // Reject complex-valued symbolic outputs
  if (/(?<![A-Za-z])i(?![A-Za-z])/.test(simplified) && !/\b(sin|pi|asin|inf|sinh|asinh)\b/i.test(simplified)) {
    return null;
  }

  const disp = polishSymbolicDisplay(toMathDisplay(simplified));
  const tex = toLatexSafe(simplified);
  return {
    status: 'finite',
    plain: simplified,
    display: disp,
    latex: tex,
    numericVal: numVal,
    isExact: !/\d+\.\d{5,}/.test(simplified),
  };
}

function gcdInt(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function makePosInfValue(reason?: string): LimitValue {
  return { status: 'posInf', plain: 'Infinity', display: POS_INF_DISPLAY, latex: '+\\infty', numericVal: Infinity, isExact: true, reason };
}

function makeNegInfValue(reason?: string): LimitValue {
  return { status: 'negInf', plain: '-Infinity', display: NEG_INF_DISPLAY, latex: '-\\infty', numericVal: -Infinity, isExact: true, reason };
}

function makeDneValue(reason: string): LimitValue {
  return { status: 'dne', plain: 'Does Not Exist', display: 'Does Not Exist', latex: '\\text{Does Not Exist}', isExact: false, reason };
}

function makeUndefinedValue(reason: string): LimitValue {
  return { status: 'undefined', plain: 'Undefined', display: 'Undefined', latex: '\\text{Undefined}', isExact: false, reason };
}

function makeCannotDetermineValue(reason: string): LimitValue {
  return { status: 'cannot_determine', plain: 'Cannot Determine', display: 'Cannot Determine', latex: '\\text{Cannot Determine}', isExact: false, reason };
}

function sameLimitValue(a: LimitValue, b: LimitValue): boolean {
  if (a.status !== b.status) return false;
  if (a.status === 'posInf' || a.status === 'negInf') return true;
  if (a.status === 'finite') {
    if (a.numericVal !== undefined && b.numericVal !== undefined) {
      return Math.abs(a.numericVal - b.numericVal) <= 1e-8 * Math.max(1, Math.abs(a.numericVal), Math.abs(b.numericVal));
    }
    return a.plain.replace(/\s+/g, '') === b.plain.replace(/\s+/g, '');
  }
  return false;
}

/** Generate numeric probe points approaching target from requested side. */
function buildProbePoints(parsed: ParsedLimitCall, sideOverride?: LimitDirection): number[] {
  const dir = sideOverride ?? parsed.direction;
  if (parsed.targetKind === 'posInf') return [1e2, 1e3, 1e4, 1e5, 1e6];
  if (parsed.targetKind === 'negInf') return [-1e2, -1e3, -1e4, -1e5, -1e6];
  const a = parsed.targetValue;
  const h = [1e-2, 1e-3, 1e-4, 1e-5, 1e-6];
  if (dir === 'left') return h.map((d) => a - d);
  if (dir === 'right') return h.map((d) => a + d);
  return h.flatMap((d) => [a - d, a + d]);
}

type CoarseBehavior = 'zero' | 'posInf' | 'negInf' | 'finite_nonzero' | 'finite_one' | 'unknown';

/** Probe magnitude behavior of a subexpression approaching target (used for form detection & sign). */
function probeCoarseBehavior(expr: string, parsed: ParsedLimitCall): { kind: CoarseBehavior; approx?: number; sign?: number } {
  const fn = createSafeEvaluator(expr, parsed.variable);
  if (!fn) return { kind: 'unknown' };

  const probes =
    parsed.targetKind === 'posInf'
      ? [1e2, 1e4, 1e6]
      : parsed.targetKind === 'negInf'
      ? [-1e2, -1e4, -1e6]
      : parsed.direction === 'left'
      ? [parsed.targetValue - 1e-2, parsed.targetValue - 1e-4, parsed.targetValue - 1e-6]
      : parsed.direction === 'right'
      ? [parsed.targetValue + 1e-2, parsed.targetValue + 1e-4, parsed.targetValue + 1e-6]
      : [parsed.targetValue + 1e-3, parsed.targetValue + 1e-5, parsed.targetValue + 1e-6];

  const vals: number[] = [];
  for (const x of probes) {
    const v = fn(x);
    if (v !== null && !Number.isNaN(v)) vals.push(v);
  }
  if (vals.length === 0) return { kind: 'unknown' };

  const last = vals[vals.length - 1];
  const prev = vals.length >= 2 ? vals[vals.length - 2] : last;

  if (!Number.isFinite(last)) {
    return last > 0 ? { kind: 'posInf', sign: 1 } : { kind: 'negInf', sign: -1 };
  }

  // Growing rapidly toward ±Infinity (even slowly, like ln(x)!)
  if (Math.abs(last) > 1e5 && Math.abs(last) >= Math.abs(prev) * 1.1) {
    return last > 0 ? { kind: 'posInf', sign: 1, approx: last } : { kind: 'negInf', sign: -1, approx: last };
  }
  if (Math.abs(last) > 8 && Math.abs(last) > Math.abs(prev) * 1.25 && vals.length >= 2) {
    const growth = Math.abs(last) - Math.abs(prev);
    if (growth > 1.0) {
      return last > 0 ? { kind: 'posInf', sign: 1, approx: last } : { kind: 'negInf', sign: -1, approx: last };
    }
  }
  if (Math.abs(last) < 1e-4 && Math.abs(last) <= Math.abs(prev) * 0.5 + 1e-12) {
    return { kind: 'zero', approx: 0, sign: last >= 0 ? 1 : -1 };
  }
  if (Math.abs(last - 1) < 1e-3 && Math.abs(last - 1) <= Math.abs(prev - 1) * 0.6 + 1e-12) {
    return { kind: 'finite_one', approx: 1, sign: 1 };
  }
  if (parsed.targetKind === 'finite' && Math.abs(last) < 1e-6) {
    return { kind: 'zero', approx: 0, sign: last >= 0 ? 1 : -1 };
  }
  if (parsed.targetKind === 'finite') {
    const at = fn(parsed.targetValue);
    if (at !== null && Number.isFinite(at)) {
      if (Math.abs(at) < 1e-12) return { kind: 'zero', approx: 0, sign: last >= 0 ? 1 : -1 };
      if (Math.abs(at - 1) < 1e-12) return { kind: 'finite_one', approx: 1, sign: 1 };
      return { kind: 'finite_nonzero', approx: at, sign: at >= 0 ? 1 : -1 };
    }
  }
  if (Math.abs(last - prev) < 1e-3 * Math.max(1, Math.abs(last))) {
    if (Math.abs(last) < 1e-5) return { kind: 'zero', approx: 0 };
    if (Math.abs(last - 1) < 1e-5) return { kind: 'finite_one', approx: 1, sign: 1 };
    return { kind: 'finite_nonzero', approx: last, sign: last >= 0 ? 1 : -1 };
  }
  return { kind: 'unknown', approx: last, sign: last >= 0 ? 1 : -1 };
}

function isInfBehavior(k: CoarseBehavior): boolean {
  return k === 'posInf' || k === 'negInf';
}

function isLogLike(node: math.MathNode): boolean {
  return node.type === 'FunctionNode' && /^(ln|log|log10|log2)$/i.test((node as math.FunctionNode).fn.name);
}

/** Better coarse behavior for ln(u), sqrt(u), polynomials at ±Infinity without needing huge probes. */
function classifyTermBehavior(node: math.MathNode, parsed: ParsedLimitCall): CoarseBehavior {
  const s = node.toString();
  // Exact zero/one check at finite target
  if (parsed.targetKind === 'finite') {
    const ev = evalAt(s, parsed.variable, parsed.targetValue);
    if (ev !== null && Number.isFinite(ev)) {
      if (Math.abs(ev) < 1e-12) return 'zero';
      if (Math.abs(ev - 1) < 1e-12) return 'finite_one';
      return 'finite_nonzero';
    }
  }
  // ln(x) as x -> +oo is +oo, as x -> 0+ is -oo
  if (isLogLike(node)) {
    const fnNode = node as math.FunctionNode;
    if (fnNode.args.length >= 1) {
      const argBeh = classifyTermBehavior(fnNode.args[0], parsed);
      if (argBeh === 'posInf') return 'posInf';
      if (argBeh === 'zero') return 'negInf';
      if (argBeh === 'finite_one') return 'zero';
    }
  }
  return probeCoarseBehavior(s, parsed).kind;
}

/** Extract top-level binary operator from math.js AST (ignoring outer parens). */
function unwrapParens(node: math.MathNode): math.MathNode {
  let cur = node;
  while (cur.type === 'ParenthesisNode') {
    cur = (cur as math.ParenthesisNode).content;
  }
  return cur;
}

interface QuotientParts {
  num: string;
  den: string;
}

function extractTopLevelQuotient(expr: string): QuotientParts | null {
  try {
    const node = unwrapParens(math.parse(normalizeLimitExpr(expr)));
    if (node.type === 'OperatorNode') {
      const op = node as math.OperatorNode;
      if (op.fn === 'divide' && op.args.length === 2) {
        return {
          num: stripOuterParens(op.args[0].toString()),
          den: stripOuterParens(op.args[1].toString()),
        };
      }
      if (op.fn === 'unaryMinus' && op.args.length === 1) {
        const inner = unwrapParens(op.args[0]);
        if (inner.type === 'OperatorNode' && (inner as math.OperatorNode).fn === 'divide') {
          const iop = inner as math.OperatorNode;
          return {
            num: `-(${stripOuterParens(iop.args[0].toString())})`,
            den: stripOuterParens(iop.args[1].toString()),
          };
        }
      }
    }
  } catch {
    // ignore parse error
  }
  return null;
}

function extractTopLevelProduct(expr: string): [string, string] | null {
  try {
    const node = unwrapParens(math.parse(normalizeLimitExpr(expr)));
    if (node.type === 'OperatorNode' && (node as math.OperatorNode).fn === 'multiply' && (node as math.OperatorNode).args.length === 2) {
      const op = node as math.OperatorNode;
      return [stripOuterParens(op.args[0].toString()), stripOuterParens(op.args[1].toString())];
    }
  } catch {
    // ignore
  }
  return null;
}

function extractTopLevelPower(expr: string): { base: string; exp: string } | null {
  try {
    const node = unwrapParens(math.parse(normalizeLimitExpr(expr)));
    if (node.type === 'OperatorNode' && (node as math.OperatorNode).fn === 'pow' && (node as math.OperatorNode).args.length === 2) {
      const op = node as math.OperatorNode;
      return {
        base: stripOuterParens(op.args[0].toString()),
        exp: stripOuterParens(op.args[1].toString()),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

function extractTopLevelDiff(expr: string): { left: string; right: string; op: 'add' | 'subtract' } | null {
  try {
    const node = unwrapParens(math.parse(normalizeLimitExpr(expr)));
    if (node.type === 'OperatorNode') {
      const op = node as math.OperatorNode;
      if (op.fn === 'subtract' && op.args.length === 2) {
        return {
          left: stripOuterParens(op.args[0].toString()),
          right: stripOuterParens(op.args[1].toString()),
          op: 'subtract',
        };
      }
      if (op.fn === 'add' && op.args.length === 2) {
        return {
          left: stripOuterParens(op.args[0].toString()),
          right: stripOuterParens(op.args[1].toString()),
          op: 'add',
        };
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/** Detect standard indeterminate form of expr as var -> target. */
export function detectIndeterminateForm(expr: string, parsed: ParsedLimitCall): IndeterminateForm | null {
  try {
    const node = unwrapParens(math.parse(normalizeLimitExpr(expr)));
    if (node.type === 'OperatorNode') {
      const op = node as math.OperatorNode;
      if (op.fn === 'divide' && op.args.length === 2) {
        const nB = classifyTermBehavior(op.args[0], parsed);
        const dB = classifyTermBehavior(op.args[1], parsed);
        if (nB === 'zero' && dB === 'zero') return '0/0';
        if (isInfBehavior(nB) && isInfBehavior(dB)) return '∞/∞';
      }
      if (op.fn === 'multiply' && op.args.length === 2) {
        const aB = classifyTermBehavior(op.args[0], parsed);
        const bB = classifyTermBehavior(op.args[1], parsed);
        if ((aB === 'zero' && isInfBehavior(bB)) || (isInfBehavior(aB) && bB === 'zero')) {
          return '0*∞';
        }
      }
      if (op.fn === 'subtract' && op.args.length === 2) {
        const aB = classifyTermBehavior(op.args[0], parsed);
        const bB = classifyTermBehavior(op.args[1], parsed);
        if ((aB === 'posInf' && bB === 'posInf') || (aB === 'negInf' && bB === 'negInf')) {
          return '∞-∞';
        }
      }
      if (op.fn === 'add' && op.args.length === 2) {
        const aB = classifyTermBehavior(op.args[0], parsed);
        const bB = classifyTermBehavior(op.args[1], parsed);
        if ((aB === 'posInf' && bB === 'negInf') || (aB === 'negInf' && bB === 'posInf')) {
          return '∞-∞';
        }
      }
      if (op.fn === 'pow' && op.args.length === 2) {
        const baseB = classifyTermBehavior(op.args[0], parsed);
        const expB = classifyTermBehavior(op.args[1], parsed);
        if (baseB === 'zero' && expB === 'zero') return '0^0';
        if (baseB === 'finite_one' && isInfBehavior(expB)) return '1^∞';
        if (isInfBehavior(baseB) && expB === 'zero') return '∞^0';
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/** Determine whether expression contains sqrt(...) */
function hasSqrt(expr: string): boolean {
  return /\bsqrt\s*\(/i.test(expr);
}

/** Check if an expression is strictly real-defined on the approach side. */
function isRealDefinedOnSide(expr: string, varName: string, target: number, dir: 'left' | 'right'): boolean {
  const fn = createSafeEvaluator(expr, varName);
  if (!fn) return false;
  const eps = [1e-2, 1e-3, 1e-4, 1e-5];
  let validCount = 0;
  for (const h of eps) {
    const x = dir === 'left' ? target - h : target + h;
    const v = fn(x);
    if (v !== null && !Number.isNaN(v)) validCount++;
  }
  return validCount >= 2;
}

/** Detect simple non-vanishing oscillation at infinity (e.g. sin(x), cos(x), tan(x), sin(x^2)). */
function isOscillatoryAtInf(expr: string, parsed: ParsedLimitCall): boolean {
  if (parsed.targetKind === 'finite') return false;
  const fn = createSafeEvaluator(expr, parsed.variable);
  if (!fn) return false;
  const sign = parsed.targetKind === 'posInf' ? 1 : -1;
  const sampleXs = [100, 101.3, 103.1, 104.7, 1000, 1001.5, 1003.2, 1004.9, 10000, 10001.7, 10003.1, 10004.8].map((x) => sign * x);
  const vals = sampleXs.map((x) => fn(x)).filter((v): v is number => v !== null && Number.isFinite(v));
  if (vals.length < 8) return false;
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const spread = maxV - minV;
  // Compare spread in late window vs earlier window
  const early = vals.slice(0, 4);
  const late = vals.slice(-4);
  const earlySpread = Math.max(...early) - Math.min(...early);
  const lateSpread = Math.max(...late) - Math.min(...late);
  return spread > 0.2 && lateSpread > 0.2 && lateSpread >= earlySpread * 0.4 && /\b(sin|cos|tan|sec|csc|cot)\b/i.test(expr);
}

/** Detect rapid oscillation at a finite point (e.g. sin(1/x) as x -> 0). */
function isOscillatoryAtFinite(expr: string, parsed: ParsedLimitCall, dir: LimitDirection): boolean {
  if (parsed.targetKind !== 'finite' || !/\b(sin|cos|tan|sec|csc|cot)\b/i.test(expr)) return false;
  const fn = createSafeEvaluator(expr, parsed.variable);
  if (!fn) return false;
  const s = dir === 'left' ? -1 : 1;
  const a = parsed.targetValue;
  const xs = [1e-2, 7.1e-3, 4.3e-3, 2.9e-3, 1.7e-3, 1.1e-3, 6.3e-4, 3.7e-4, 2.1e-4, 1.3e-4].map((d) => a + s * d);
  const vals = xs.map((x) => fn(x)).filter((v): v is number => v !== null && Number.isFinite(v));
  if (vals.length < 6) return false;
  const spread = Math.max(...vals) - Math.min(...vals);
  let signFlips = 0;
  for (let i = 1; i < vals.length; i++) {
    if (vals[i] * vals[i - 1] < 0) signFlips++;
  }
  return spread > 0.3 && signFlips >= 2;
}

/** Run independent numerical verification for an analytical LimitValue. */
function runNumericalVerification(parsed: ParsedLimitCall, analytical: LimitValue): NumericalVerification {
  const fn = createSafeEvaluator(parsed.body, parsed.variable);
  if (!fn) {
    return {
      checked: false,
      passed: false,
      samples: [],
      note: 'Numerical check unavailable for this expression syntax.',
    };
  }

  const samples: Array<{ x: string; fx: string }> = [];
  const fmtX = (x: number) => (Math.abs(x) >= 1e4 || (Math.abs(x) > 0 && Math.abs(x) < 1e-3) ? x.toExponential(1) : Number(x.toPrecision(6)).toString());
  const fmtY = (y: number | null) => {
    if (y === null) return 'undef';
    if (!Number.isFinite(y)) return y > 0 ? '+∞' : '−∞';
    if (Math.abs(y) < 1e-12) return '0';
    if (Math.abs(y) >= 1e6 || Math.abs(y) < 1e-4) return y.toExponential(4);
    return Number(y.toPrecision(7)).toString();
  };

  if (parsed.targetKind === 'posInf' || parsed.targetKind === 'negInf') {
    const sign = parsed.targetKind === 'posInf' ? 1 : -1;
    const pts = [1e2, 1e3, 1e4, 1e5, 1e6].map((p) => sign * p);
    const vals: Array<number | null> = [];
    for (const x of pts) {
      const y = fn(x);
      vals.push(y);
      samples.push({ x: fmtX(x), fx: fmtY(y) });
    }
    const finiteVals = vals.filter((v): v is number => v !== null && Number.isFinite(v));
    if (analytical.status === 'posInf') {
      const grows =
        finiteVals.length >= 2 && finiteVals[finiteVals.length - 1] > finiteVals[0] && finiteVals[finiteVals.length - 1] > 10;
      const hitInf = vals.some((v) => v === Infinity);
      return {
        checked: true,
        passed: grows || hitInf,
        samples,
        rightEstimate: finiteVals[finiteVals.length - 1] ?? null,
        note: grows || hitInf ? 'Numerically confirmed diverging to +∞.' : 'Could not confirm +∞ numerically due to slow growth or overflow.',
      };
    }
    if (analytical.status === 'negInf') {
      const grows =
        finiteVals.length >= 2 && finiteVals[finiteVals.length - 1] < finiteVals[0] && finiteVals[finiteVals.length - 1] < -10;
      const hitInf = vals.some((v) => v === -Infinity);
      return {
        checked: true,
        passed: grows || hitInf,
        samples,
        rightEstimate: finiteVals[finiteVals.length - 1] ?? null,
        note: grows || hitInf ? 'Numerically confirmed diverging to −∞.' : 'Could not confirm −∞ numerically due to slow growth or underflow.',
      };
    }
    if (analytical.status === 'finite' && analytical.numericVal !== undefined) {
      const target = analytical.numericVal;
      const tol = Math.max(1e-2, 1e-2 * Math.abs(target));
      // Pick best stable finite point (avoid catastrophic cancellation at 1e6 for sqrt(x^2+x)-x!)
      const best = finiteVals.find((y) => Math.abs(y - target) <= tol);
      const last = finiteVals[finiteVals.length - 1];
      const closestErr = finiteVals.length ? Math.min(...finiteVals.map((y) => Math.abs(y - target))) : Infinity;
      const instability =
        best !== undefined && last !== undefined && Math.abs(last - target) > 0.05 && Math.abs(last - target) > Math.abs(best - target) * 10;
      const passed = closestErr <= tol;
      return {
        checked: true,
        passed,
        samples,
        rightEstimate: best ?? last ?? null,
        instabilityDetected: instability,
        note: passed
          ? instability
            ? `Verified numerically (≈ ${fmtY(best ?? last)}); floating-point cancellation detected at extreme |${parsed.variable}|.`
            : `Verified numerically: f(${parsed.variable}) → ${fmtY(best ?? last)} as ${parsed.variable} → ${parsed.targetDisplay}.`
          : `Numeric sample closest value was ${fmtY(last ?? null)}; analytical result takes priority.`,
      };
    }
    return { checked: true, passed: analytical.status === 'dne', samples, note: 'Checked asymptotic behavior numerically.' };
  }

  // Finite target verification (check left and/or right)
  const a = parsed.targetValue;
  const hs = [1e-2, 1e-3, 1e-4, 1e-5];
  const leftVals: number[] = [];
  const rightVals: number[] = [];

  if (parsed.direction === 'left' || parsed.direction === 'both') {
    for (const h of hs) {
      const y = fn(a - h);
      if (y !== null && Number.isFinite(y)) leftVals.push(y);
      samples.push({ x: `${parsed.targetDisplay} − ${h.toExponential(0)}`, fx: fmtY(y) });
    }
  }
  if (parsed.direction === 'right' || parsed.direction === 'both') {
    for (const h of hs) {
      const y = fn(a + h);
      if (y !== null && Number.isFinite(y)) rightVals.push(y);
      samples.push({ x: `${parsed.targetDisplay} + ${h.toExponential(0)}`, fx: fmtY(y) });
    }
  }

  const pickBest = (arr: number[], target: number): number | null => {
    if (!arr.length) return null;
    let best = arr[0];
    for (const v of arr) {
      if (Math.abs(v - target) < Math.abs(best - target)) best = v;
    }
    return best;
  };

  if (analytical.status === 'finite' && analytical.numericVal !== undefined) {
    const t = analytical.numericVal;
    const tol = Math.max(1e-3, 5e-3 * Math.abs(t));
    const bL = leftVals.length ? pickBest(leftVals, t) : null;
    const bR = rightVals.length ? pickBest(rightVals, t) : null;
    const okL = parsed.direction === 'right' || (bL !== null && Math.abs(bL - t) <= tol);
    const okR = parsed.direction === 'left' || (bR !== null && Math.abs(bR - t) <= tol);
    const passed = okL && okR;
    const instability =
      passed &&
      ((leftVals.length >= 2 && Math.abs(leftVals[leftVals.length - 1] - t) > Math.abs(bL! - t) * 20 + 1e-2) ||
        (rightVals.length >= 2 && Math.abs(rightVals[rightVals.length - 1] - t) > Math.abs(bR! - t) * 20 + 1e-2));
    return {
      checked: true,
      passed,
      leftEstimate: bL,
      rightEstimate: bR,
      samples,
      instabilityDetected: instability,
      note: passed
        ? instability
          ? `Verified numerically (analytical exact = ${analytical.display}); minor cancellation detected at tiny Δ${parsed.variable}.`
          : `Verified numerically near ${parsed.targetDisplay}: ${
              bL !== null && bR !== null
                ? `left ≈ ${fmtY(bL)}, right ≈ ${fmtY(bR)}`
                : bL !== null
                ? `left ≈ ${fmtY(bL)}`
                : `right ≈ ${fmtY(bR)}`
            }.`
        : `Numeric probe deviated from analytical result (left ≈ ${fmtY(bL)}, right ≈ ${fmtY(bR)}).`,
    };
  }

  if (analytical.status === 'posInf' || analytical.status === 'negInf') {
    const wantPos = analytical.status === 'posInf';
    const checkSide = (arr: number[]) => arr.length >= 2 && (wantPos ? arr[arr.length - 1] > 10 && arr[arr.length - 1] > arr[0] : arr[arr.length - 1] < -10 && arr[arr.length - 1] < arr[0]);
    const ok =
      (parsed.direction === 'left' && checkSide(leftVals)) ||
      (parsed.direction === 'right' && checkSide(rightVals)) ||
      (parsed.direction === 'both' && checkSide(leftVals) && checkSide(rightVals));
    return {
      checked: true,
      passed: ok,
      leftEstimate: leftVals[leftVals.length - 1] ?? null,
      rightEstimate: rightVals[rightVals.length - 1] ?? null,
      samples,
      note: ok ? `Numerically confirmed diverging to ${analytical.display}.` : 'Divergence trend checked numerically.',
    };
  }

  return {
    checked: true,
    passed: true,
    leftEstimate: leftVals[leftVals.length - 1] ?? null,
    rightEstimate: rightVals[rightVals.length - 1] ?? null,
    samples,
    note:
      analytical.status === 'dne'
        ? `Left/right numeric check supports non-existence (left ≈ ${fmtY(leftVals[leftVals.length - 1] ?? null)}, right ≈ ${fmtY(rightVals[rightVals.length - 1] ?? null)}).`
        : 'Checked boundary domain behavior numerically.',
  };
}

/**
 * Strategy 1: Polynomial Degree Comparison & Rational Limits at ±∞.
 */
function tryRationalAtInfinity(parsed: ParsedLimitCall): InternalLimitOutcome | null {
  if (parsed.targetKind === 'finite') return null;
  let node: math.MathNode;
  try {
    node = math.parse(parsed.body);
  } catch {
    return null;
  }

  const rat = extractRationalFromNode(node, parsed.variable);
  if (!rat) return null;

  const num = trimPoly(rat.num);
  const den = trimPoly(rat.den);
  if (!den.length) return null;

  const degN = polyDegree(num);
  const degD = polyDegree(den);
  const signDir = parsed.targetKind === 'posInf' ? 1 : -1;

  // Constant polynomial / zero numerator
  if (degN < 0) {
    return {
      value: { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true },
      indeterminateForm: null,
      transformationApplied: 'Zero numerator simplification',
      solvingMethod: 'Polynomial Degree Comparison',
      methodsAttempted: ['Polynomial Degree Comparison'],
      steps: [
        {
          step: 1,
          title: 'Evaluate Zero Numerator',
          rule: '0 / Q(x) = 0',
          explanation: 'The numerator is identically zero while the denominator is non-zero.',
          expression: '0',
          latex: '0',
        },
      ],
      concepts: [{ label: 'Limits at Infinity', category: 'calculus' }],
      warnings: [],
    };
  }

  const leadN = num[degN];
  const leadD = den[degD];
  const maxDeg = Math.max(degN, degD);

  // Build exact ratio via Nerdamer for clean symbolic fractions like 1/3
  const qParts = extractTopLevelQuotient(parsed.body);
  let exactRatioVal: LimitValue | null = null;
  if (degN === degD && qParts) {
    // Divide numerator & denominator leading terms directly using Nerdamer for exact rational coeff
    const ratioNum = leadN / leadD;
    exactRatioVal = formatExactFromNumber(ratioNum, 1e-12);
    // Double-check with exact integer ratio if coefficients look integer/rational
    try {
      const nExact = nerdamer(normalizeLimitExpr(qParts.num)).expand().text();
      const dExact = nerdamer(normalizeLimitExpr(qParts.den)).expand().text();
      const leadNTerm = nerdamer(`coeff(${nExact}, ${parsed.variable}, ${degN})`).simplify().text();
      const leadDTerm = nerdamer(`coeff(${dExact}, ${parsed.variable}, ${degD})`).simplify().text();
      if (leadNTerm && leadDTerm && !isInvalidLimitOutput(leadNTerm) && !isInvalidLimitOutput(leadDTerm)) {
        const symRatio = nerdamer(`(${leadNTerm})/(${leadDTerm})`).simplify().text();
        const parsedSym = formatExactFromSymbolic(symRatio);
        if (parsedSym) exactRatioVal = parsedSym;
      }
    } catch {
      // keep numeric exact ratio
    }
  }

  const indForm: IndeterminateForm | null = degN > 0 && degD > 0 ? '∞/∞' : null;
  const v = parsed.variable;
  const divStepExpr = qParts
    ? `(${toMathDisplay(qParts.num)} / ${v}${maxDeg > 1 ? `^${maxDeg}` : ''}) / (${toMathDisplay(qParts.den)} / ${v}${maxDeg > 1 ? `^${maxDeg}` : ''})`
    : `Divide numerator and denominator by ${v}^${maxDeg}`;

  let resultVal: LimitValue;
  let comparisonNote: string;
  if (degN < degD) {
    resultVal = { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true };
    comparisonNote = `deg(numerator) = ${degN} < deg(denominator) = ${degD}, so the ratio approaches 0 as ${v} → ${parsed.targetDisplay}.`;
  } else if (degN === degD) {
    resultVal = exactRatioVal ?? formatExactFromNumber(leadN / leadD, 1e-12);
    comparisonNote = `deg(numerator) = deg(denominator) = ${degD}, so the limit equals the ratio of leading coefficients: ${Number(leadN.toPrecision(6))} / ${Number(leadD.toPrecision(6))} = ${resultVal.display}.`;
  } else {
    const diffDeg = degN - degD;
    const signFactor = (leadN / leadD) * Math.pow(signDir, diffDeg);
    resultVal = signFactor > 0 ? makePosInfValue() : makeNegInfValue();
    comparisonNote = `deg(numerator) = ${degN} > deg(denominator) = ${degD}; leading sign as ${v} → ${parsed.targetDisplay} gives ${resultVal.display}.`;
  }

  const steps: StepItem[] = [
    {
      step: 1,
      title: 'Compare Polynomial Degrees',
      rule: 'Polynomial Degree Comparison',
      explanation: `Numerator degree = ${degN} (leading coeff ${Number(leadN.toPrecision(6))}), Denominator degree = ${degD} (leading coeff ${Number(leadD.toPrecision(6))}).`,
      expression: indForm ? `Initial Form: ${displayFormLabel(indForm)}` : `deg(N) = ${degN}, deg(D) = ${degD}`,
      latex: `\\deg(N) = ${degN},\\; \\deg(D) = ${degD}`,
    },
  ];
  if (maxDeg >= 1) {
    steps.push({
      step: 2,
      title: `Divide by Highest Power (${v}${maxDeg > 1 ? `^${maxDeg}` : ''})`,
      rule: 'Dominant Term Extraction',
      explanation: `Divide both numerator and denominator by ${v}${maxDeg > 1 ? `^${maxDeg}` : ''} so lower-order terms vanish as ${v} → ${parsed.targetDisplay}.`,
      expression: divStepExpr,
      latex: qParts
        ? `\\lim_{${v} \\to ${parsed.targetLatex}} \\frac{\\left(${toLatexSafe(qParts.num)}\\right)/${v}^{${maxDeg}}}{\\left(${toLatexSafe(qParts.den)}\\right)/${v}^{${maxDeg}}}`
        : `\\lim_{${v} \\to ${parsed.targetLatex}} \\frac{${Number(leadN.toPrecision(6))}${v}^{${degN}}}{${Number(leadD.toPrecision(6))}${v}^{${degD}}}`,
    });
  }
  steps.push({
    step: steps.length + 1,
    title: 'Evaluate Resulting Limit',
    rule: degN < degD ? 'deg(N) < deg(D) ⇒ 0' : degN === degD ? 'Leading Coefficient Ratio' : 'Divergent Degree Ratio',
    explanation: comparisonNote,
    expression: resultVal.display,
    latex: resultVal.latex,
  });

  return {
    value: resultVal,
    indeterminateForm: indForm,
    transformationApplied: maxDeg >= 1 ? `Divided numerator and denominator by ${v}^${maxDeg}` : 'Direct leading term ratio',
    solvingMethod: 'Polynomial Degree Comparison',
    methodsAttempted: ['Polynomial Degree Comparison'],
    steps,
    concepts: [
      { label: 'Limits at Infinity', category: 'calculus' },
      { label: 'Rational Functions', category: 'algebra' },
    ],
    warnings: [],
  };
}

/**
 * Strategy 2: Conjugate Rationalization for sqrt differences at ±∞ and 0/0 sqrt fractions at finite target.
 */
function tryConjugateRationalization(parsed: ParsedLimitCall): InternalLimitOutcome | null {
  const v = parsed.variable;

  // Case A: ∞ - ∞ at ±∞ with radicals, e.g., sqrt(x^2 + x) - x, sqrt(x^2 + 3x) - sqrt(x^2 + x), a*x - sqrt(b*x^2 + c*x)
  if (parsed.targetKind !== 'finite' && hasSqrt(parsed.body)) {
    const diff = extractTopLevelDiff(parsed.body);
    if (diff) {
      const aStr = diff.left;
      const bStr = diff.right;
      const isSub = diff.op === 'subtract';
      // Check if signs cancel or reinforce
      const aBeh = probeCoarseBehavior(aStr, parsed);
      const bBeh = probeCoarseBehavior(bStr, parsed);

      const effBKind = isSub
        ? bBeh.kind === 'posInf'
          ? 'negInf'
          : bBeh.kind === 'negInf'
          ? 'posInf'
          : bBeh.kind
        : bBeh.kind;

      // Reinforcing infinity: (+∞) + (+∞) or (−∞) + (−∞) — e.g. sqrt(x^2+x) - x as x → -∞!
      if (aBeh.kind === 'posInf' && effBKind === 'posInf') {
        return {
          value: makePosInfValue(),
          indeterminateForm: null,
          transformationApplied: 'Direct sign analysis (no cancellation)',
          solvingMethod: 'Dominant Term Sign Analysis',
          methodsAttempted: ['Dominant Term Sign Analysis'],
          steps: [
            {
              step: 1,
              title: 'Check Term Signs',
              rule: '+∞ + ∞ = +∞',
              explanation: `As ${v} → ${parsed.targetDisplay}, both terms grow toward +∞ without cancellation.`,
              expression: '+∞ + ∞ = +∞',
              latex: '+\\infty + \\infty = +\\infty',
            },
          ],
          concepts: [{ label: 'Limits at Infinity', category: 'calculus' }],
          warnings: [],
        };
      }
      if (aBeh.kind === 'negInf' && effBKind === 'negInf') {
        return {
          value: makeNegInfValue(),
          indeterminateForm: null,
          transformationApplied: 'Direct sign analysis (no cancellation)',
          solvingMethod: 'Dominant Term Sign Analysis',
          methodsAttempted: ['Dominant Term Sign Analysis'],
          steps: [
            {
              step: 1,
              title: 'Check Term Signs',
              rule: '−∞ − ∞ = −∞',
              explanation: `As ${v} → ${parsed.targetDisplay}, both terms grow toward −∞ without cancellation.`,
              expression: '−∞ − ∞ = −∞',
              latex: '-\\infty - \\infty = -\\infty',
            },
          ],
          concepts: [{ label: 'Limits at Infinity', category: 'calculus' }],
          warnings: [],
        };
      }

      // Cancelling infinity: ∞ − ∞ -> Multiply & divide by conjugate!
      if (
        (aBeh.kind === 'posInf' && effBKind === 'negInf') ||
        (aBeh.kind === 'negInf' && effBKind === 'posInf')
      ) {
        const conjExpr = isSub ? `(${aStr}) + (${bStr})` : `(${aStr}) - (${bStr})`;
        const numDiffRaw = `(${aStr})^2 - (${bStr})^2`;
        let numExpanded = numDiffRaw;
        try {
          numExpanded = nerdamer(normalizeLimitExpr(numDiffRaw)).expand().text();
        } catch {
          try {
            numExpanded = nerdamer(normalizeLimitExpr(numDiffRaw)).simplify().text();
          } catch {
            // keep raw
          }
        }

        // Exact asymptotic evaluation of A^2 - B^2 divided by (A + B) (or A - B)
        const numPoly = extractPolynomialCoeffs(normalizeLimitExpr(numExpanded), v);
        if (numPoly) {
          // Check leading power k of denominator conjugate (sqrt(c*x^2+...) + d*x)
          const extractRadTermAsymptotic = (term: string): { leadCoeff: number; deg: number } | null => {
            const tp = extractPolynomialCoeffs(normalizeLimitExpr(term), v);
            if (tp && tp.length) {
              const d = polyDegree(tp);
              return { leadCoeff: tp[d] * Math.pow(parsed.targetKind === 'posInf' ? 1 : -1, d), deg: d };
            }
            const sqM = stripOuterParens(term).match(/^([+-]?\d*(?:\.\d+)?)\s*\*?\s*sqrt\s*\((.+)\)$/i);
            const pureSqM = stripOuterParens(term).match(/^sqrt\s*\((.+)\)$/i);
            const coeff = sqM ? (sqM[1] === '-' ? -1 : sqM[1] === '' || sqM[1] === '+' ? 1 : Number(sqM[1])) : pureSqM ? 1 : NaN;
            const inner = sqM ? sqM[2] : pureSqM ? pureSqM[1] : '';
            if (Number.isFinite(coeff) && inner) {
              const ip = extractPolynomialCoeffs(normalizeLimitExpr(inner), v);
              if (ip && ip.length) {
                const id = polyDegree(ip);
                if (ip[id] <= 0 && (id % 2 === 0 || parsed.targetKind === 'posInf')) return null;
                if (ip[id] > 0 && id % 2 === 0) {
                  // sqrt(lead * x^(2m)) = sqrt(lead) * |x|^m -> positive as x -> ±∞
                  return { leadCoeff: coeff * Math.sqrt(ip[id]), deg: id / 2 };
                }
                if (ip[id] > 0 && id % 2 === 1 && parsed.targetKind === 'posInf') {
                  return { leadCoeff: coeff * Math.sqrt(ip[id]), deg: id / 2 };
                }
              }
            }
            return null;
          };

          const aAsym = extractRadTermAsymptotic(aStr);
          const bAsym = extractRadTermAsymptotic(bStr);
          if (aAsym && bAsym) {
            // Sign of second term inside conjugate
            const conjBLead = isSub ? bAsym.leadCoeff : -bAsym.leadCoeff;
            const denDeg = Math.max(aAsym.deg, bAsym.deg);
            const denLead =
              (aAsym.deg === denDeg ? aAsym.leadCoeff : 0) +
              (bAsym.deg === denDeg ? conjBLead : 0);

            const numDeg = polyDegree(numPoly);
            if (numDeg < 0) {
              return {
                value: { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true },
                indeterminateForm: '∞-∞',
                transformationApplied: 'Multiplied numerator and denominator by conjugate',
                solvingMethod: 'Conjugate Rationalization',
                methodsAttempted: ['Conjugate Rationalization'],
                steps: [
                  {
                    step: 1,
                    title: 'Indeterminate Form Detected',
                    rule: '∞ − ∞',
                    explanation: `As ${v} → ${parsed.targetDisplay}, the difference produces the indeterminate form ∞ − ∞.`,
                    expression: 'Initial Form: ∞ − ∞',
                    latex: '\\infty - \\infty',
                  },
                  {
                    step: 2,
                    title: 'Multiply by Conjugate',
                    rule: '(A − B)(A + B) = A² − B²',
                    explanation: `Multiply and divide by ${toMathDisplay(conjExpr)}. The numerator cancels identically to 0.`,
                    expression: `0 / (${toMathDisplay(conjExpr)}) = 0`,
                    latex: '0',
                  },
                ],
                concepts: [
                  { label: 'Limits at Infinity', category: 'calculus' },
                  { label: 'Rationalization', category: 'algebra' },
                ],
                warnings: [],
              };
            }

            if (Math.abs(denLead) > 1e-12) {
              const numLead = numPoly[numDeg] * Math.pow(parsed.targetKind === 'posInf' ? 1 : -1, numDeg);
              let limitVal: LimitValue;
              if (numDeg < denDeg) {
                limitVal = { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true };
              } else if (Math.abs(numDeg - denDeg) < 1e-10) {
                limitVal = formatExactFromNumber(numLead / denLead, 1e-12);
              } else {
                limitVal = numLead / denLead > 0 ? makePosInfValue() : makeNegInfValue();
              }

              const divScaleLabel = denDeg === 1 ? v : `${v}^${denDeg}`;
              const ratioDisp = `(${toMathDisplay(numExpanded)}) / (${toMathDisplay(conjExpr)})`;
              const steps: StepItem[] = [
                {
                  step: 1,
                  title: 'Indeterminate Form Detected',
                  rule: '∞ − ∞',
                  explanation: `As ${v} → ${parsed.targetDisplay}, the terms diverge with opposite signs (∞ − ∞).`,
                  expression: 'Initial Form: ∞ − ∞',
                  latex: '\\infty - \\infty',
                },
                {
                  step: 2,
                  title: 'Multiply by Conjugate',
                  rule: '(A − B)(A + B) = A² − B²',
                  explanation: `Multiply and divide by the conjugate ${toMathDisplay(conjExpr)} to rationalize the difference.`,
                  expression: ratioDisp,
                  latex: `\\frac{\\left(${toLatexSafe(parsed.body)}\\right)\\left(${toLatexSafe(conjExpr)}\\right)}{${toLatexSafe(conjExpr)}} = \\frac{${toLatexSafe(numExpanded)}}{${toLatexSafe(conjExpr)}}`,
                },
                {
                  step: 3,
                  title: `Divide by Dominant Power (${divScaleLabel})`,
                  rule: 'Leading Term Comparison',
                  explanation: `Factor out ${divScaleLabel} from numerator and denominator (noting √(${v}²) = ${parsed.targetKind === 'posInf' ? `+${v}` : `−${v}`} as ${v} → ${parsed.targetDisplay}).`,
                  expression: `Numerator leading: ${Number(numLead.toPrecision(6))}, Denominator leading: ${Number(denLead.toPrecision(6))}`,
                  latex: `\\frac{${Number(numLead.toPrecision(6))}}{${Number(denLead.toPrecision(6))}}`,
                },
                {
                  step: 4,
                  title: 'Evaluate Exact Limit',
                  rule: 'Conjugate Rationalization Result',
                  explanation: `Simplifying the ratio of dominant terms yields the exact limit.`,
                  expression: limitVal.display,
                  latex: limitVal.latex,
                },
              ];

              return {
                value: limitVal,
                indeterminateForm: '∞-∞',
                transformationApplied: `Multiply by conjugate (${toMathDisplay(conjExpr)}) and divide by ${divScaleLabel}`,
                solvingMethod: 'Conjugate Rationalization',
                methodsAttempted: ['Conjugate Rationalization'],
                steps,
                concepts: [
                  { label: 'Limits at Infinity', category: 'calculus' },
                  { label: 'Rationalization', category: 'algebra' },
                ],
                warnings: [],
              };
            }
          }
        }
      }
    }
  }

  // Case B: 0/0 at finite point with sqrt in numerator or denominator, e.g. (sqrt(x+4)-2)/x at x=0
  if (parsed.targetKind === 'finite') {
    const q = extractTopLevelQuotient(parsed.body);
    if (q && (hasSqrt(q.num) || hasSqrt(q.den))) {
      const form = detectIndeterminateForm(parsed.body, parsed);
      if (form === '0/0') {
        const targetPart = hasSqrt(q.num) ? q.num : q.den;
        const otherPart = hasSqrt(q.num) ? q.den : q.num;
        const diff = extractTopLevelDiff(targetPart);
        if (diff) {
          const conj = diff.op === 'subtract' ? `(${diff.left}) + (${diff.right})` : `(${diff.left}) - (${diff.right})`;
          const ratNumRaw = `(${diff.left})^2 - (${diff.right})^2`;
          let ratSimple = ratNumRaw;
          try {
            ratSimple = nerdamer(toNerdamerExpr(ratNumRaw)).expand().text();
          } catch {
            // keep raw
          }
          const rewritten = hasSqrt(q.num)
            ? `(${ratSimple}) / ((${otherPart}) * (${conj}))`
            : `((${otherPart}) * (${conj})) / (${ratSimple})`;
          let canceled = rewritten;
          try {
            // First cancel the rational factor independently so Nerdamer doesn't distribute otherPart into conj!
            const nonRadRatio = hasSqrt(q.num)
              ? nerdamer(`(${toNerdamerExpr(ratSimple)})/(${toNerdamerExpr(otherPart)})`).simplify().text()
              : nerdamer(`(${toNerdamerExpr(otherPart)})/(${toNerdamerExpr(ratSimple)})`).simplify().text();
            if (nonRadRatio && !isInvalidLimitOutput(nonRadRatio)) {
              canceled = hasSqrt(q.num)
                ? `(${nonRadRatio}) / (${conj})`
                : `(${nonRadRatio}) * (${conj})`;
              try {
                const c2 = nerdamer(toNerdamerExpr(canceled)).simplify().text();
                if (c2 && evalAt(c2, v, parsed.targetValue) !== null) canceled = c2;
              } catch {
                // keep factored canceled form
              }
            } else {
              canceled = nerdamer(toNerdamerExpr(rewritten)).simplify().text();
            }
          } catch {
            // keep rewritten
          }
          const subVal = evalAt(canceled, v, parsed.targetValue);
          if (subVal !== null && Number.isFinite(subVal)) {
            const val = formatExactFromNumber(subVal, 1e-12);
            // Try exact symbolic substitution via Nerdamer
            const symSub = nerdamerSubSafe(canceled, v, parsed.targetRaw);
            const exactSym = symSub ? formatExactFromSymbolic(symSub) : null;
            const finalVal = exactSym ?? val;
            return {
              value: finalVal,
              indeterminateForm: '0/0',
              transformationApplied: `Multiply numerator and denominator by conjugate ${toMathDisplay(conj)}`,
              solvingMethod: 'Conjugate Rationalization',
              methodsAttempted: ['Conjugate Rationalization'],
              steps: [
                {
                  step: 1,
                  title: 'Indeterminate Form Detected',
                  rule: '0/0',
                  explanation: `Direct substitution at ${v} = ${parsed.targetDisplay} gives the indeterminate form 0/0.`,
                  expression: 'Initial Form: 0/0',
                  latex: '\\frac{0}{0}',
                },
                {
                  step: 2,
                  title: 'Multiply by Conjugate',
                  rule: '(A − B)(A + B) = A² − B²',
                  explanation: `Multiply numerator and denominator by ${toMathDisplay(conj)} to eliminate the radical.`,
                  expression: toMathDisplay(rewritten),
                  latex: toLatexSafe(rewritten),
                },
                {
                  step: 3,
                  title: 'Cancel Common Factor & Evaluate',
                  rule: 'Algebraic Simplification',
                  explanation: `Simplify to ${toMathDisplay(canceled)} and substitute ${v} = ${parsed.targetDisplay}.`,
                  expression: finalVal.display,
                  latex: `${toLatexSafe(canceled)} \\Big|_{${v}=${parsed.targetLatex}} = ${finalVal.latex}`,
                },
              ],
              concepts: [
                { label: 'Rationalization', category: 'algebra' },
                { label: 'Limits & Continuity', category: 'calculus' },
              ],
              warnings: [],
            };
          }
        }
      }
    }
  }

  return null;
}

/**
 * Strategy 3: Common Factor Cancellation for 0/0 rational / algebraic expressions.
 */
function tryCommonFactorCancellation(parsed: ParsedLimitCall): InternalLimitOutcome | null {
  if (parsed.targetKind !== 'finite') return null;
  const q = extractTopLevelQuotient(parsed.body);
  if (!q) return null;
  const v = parsed.variable;

  try {
    const nNorm = normalizeLimitExpr(q.num);
    const dNorm = normalizeLimitExpr(q.den);
    let nFact = nNorm;
    let dFact = dNorm;
    try {
      nFact = nerdamer(`factor(${nNorm})`).text();
    } catch {
      // keep unfactored
    }
    try {
      dFact = nerdamer(`factor(${dNorm})`).text();
    } catch {
      // keep unfactored
    }
    const simplified = nerdamer(`(${nNorm})/(${dNorm})`).simplify().text();
    if (!simplified || simplified === parsed.body) return null;

    // Make sure the denominator zero was actually removed!
    const symValStr = nerdamerSubSafe(simplified, v, parsed.targetRaw);
    const numVal = evalAt(simplified, v, parsed.targetValue);
    if (numVal === null || !Number.isFinite(numVal)) return null;

    const val = (symValStr ? formatExactFromSymbolic(symValStr) : null) ?? formatExactFromNumber(numVal, 1e-12);
    if (!val || val.status !== 'finite') return null;

    return {
      value: val,
      indeterminateForm: '0/0',
      transformationApplied: `Factored and canceled removable factor (${v} ≠ ${parsed.targetDisplay})`,
      solvingMethod: 'Common Factor Cancellation',
      methodsAttempted: ['Factorization & Cancellation'],
      steps: [
        {
          step: 1,
          title: 'Indeterminate Form Detected',
          rule: '0/0',
          explanation: `Substituting ${v} = ${parsed.targetDisplay} makes both numerator and denominator equal 0.`,
          expression: 'Initial Form: 0/0',
          latex: '\\frac{0}{0}',
        },
        {
          step: 2,
          title: 'Factor Numerator and Denominator',
          rule: 'Algebraic Factorization',
          explanation: `Factor both parts to isolate the common factor that vanishes at ${v} = ${parsed.targetDisplay}.`,
          expression: `(${toMathDisplay(nFact)}) / (${toMathDisplay(dFact)})`,
          latex: `\\frac{${toLatexSafe(nFact)}}{${toLatexSafe(dFact)}}`,
        },
        {
          step: 3,
          title: 'Cancel Common Factor & Substitute',
          rule: `Cancel for ${v} ≠ ${parsed.targetDisplay}`,
          explanation: `After cancelling, the expression reduces to ${toMathDisplay(simplified)}. Substituting ${v} = ${parsed.targetDisplay} gives the exact limit.`,
          expression: `${toMathDisplay(simplified)} → ${val.display}`,
          latex: `${toLatexSafe(simplified)} \\Big|_{${v}=${parsed.targetLatex}} = ${val.latex}`,
        },
      ],
      concepts: [
        { label: 'Factorization & Cancellation', category: 'algebra' },
        { label: 'Removable Discontinuity', category: 'calculus' },
      ],
      warnings: [`Note: original expression is undefined at ${v} = ${parsed.targetDisplay} (removable discontinuity).`],
    };
  } catch {
    return null;
  }
}

/**
 * Strategy 4: Standard Trigonometric & Exponential Known Limits (sin(ax)/bx, (1-cos(ax))/x^2, tan(ax)/bx, bounded*osc/x^n).
 */
function trySpecialTrigAndGrowthLimits(parsed: ParsedLimitCall): InternalLimitOutcome | null {
  const v = parsed.variable;
  const clean = stripOuterParens(normalizeLimitExpr(parsed.body));

  // Bounded trig oscillation / growing power as x -> ±∞ (e.g. sin(x)/x -> 0, cos(3x)/x^2 -> 0)
  if (parsed.targetKind !== 'finite') {
    const q = extractTopLevelQuotient(clean);
    if (q) {
      const hasBoundedTrig = /\b(sin|cos)\s*\([^()]+\)/i.test(q.num) && !/\b(tan|sec|csc|cot|exp)\b/i.test(q.num);
      const denPoly = extractPolynomialCoeffs(normalizeLimitExpr(q.den), v);
      if (hasBoundedTrig && denPoly && polyDegree(denPoly) >= 1) {
        const onlyTrigNum = /^(?:[+-]?\d*(?:\.\d+)?\*?)?(?:sin|cos)\s*\([^()]+\)$/i.test(stripOuterParens(q.num));
        if (onlyTrigNum) {
          return {
            value: { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true },
            indeterminateForm: null,
            transformationApplied: `Squeeze Theorem: -1 ≤ ${toMathDisplay(q.num)} ≤ 1`,
            solvingMethod: 'Squeeze Theorem',
            methodsAttempted: ['Squeeze Theorem'],
            steps: [
              {
                step: 1,
                title: 'Apply Squeeze Theorem',
                rule: '−1/Q(x) ≤ f(x) ≤ 1/Q(x)',
                explanation: `Since the numerator is bounded while |${toMathDisplay(q.den)}| → +∞ as ${v} → ${parsed.targetDisplay}, the quotient is squeezed to 0.`,
                expression: '0',
                latex: `\\frac{-1}{|${toLatexSafe(q.den)}|} \\le ${toLatexSafe(clean)} \\le \\frac{1}{|${toLatexSafe(q.den)}|} \\implies 0`,
              },
            ],
            concepts: [{ label: 'Squeeze Theorem', category: 'calculus' }],
            warnings: [],
          };
        }
      }
      // Exponential vs polynomial dominance at +∞ (e.g. x^n / e^(a*x) -> 0, ln(x)^n / x^a -> 0, e^(a*x) / x^n -> +∞)
      if (parsed.targetKind === 'posInf') {
        const numPoly = extractPolynomialCoeffs(normalizeLimitExpr(q.num), v);
        const denExpM = stripOuterParens(q.den).match(/^(?:exp\s*\(([^()]+)\)|e\^\(([^()]+)\)|e\^([A-Za-z0-9*.-]+))$/i);
        if (numPoly && polyDegree(numPoly) >= 0 && denExpM) {
          const expArg = denExpM[1] || denExpM[2] || denExpM[3];
          const ep = extractPolynomialCoeffs(normalizeLimitExpr(expArg), v);
          if (ep && polyDegree(ep) >= 1 && ep[polyDegree(ep)] > 0) {
            return {
              value: { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true },
              indeterminateForm: '∞/∞',
              transformationApplied: 'Exponential vs polynomial growth comparison',
              solvingMethod: 'Growth Rate Comparison',
              methodsAttempted: ['Growth Rate Comparison'],
              steps: [
                {
                  step: 1,
                  title: 'Indeterminate Form Detected',
                  rule: '∞/∞',
                  explanation: `Both ${toMathDisplay(q.num)} and ${toMathDisplay(q.den)} tend to +∞ as ${v} → +∞.`,
                  expression: 'Initial Form: ∞/∞',
                  latex: '\\frac{\\infty}{\\infty}',
                },
                {
                  step: 2,
                  title: 'Compare Asymptotic Growth Rates',
                  rule: 'Polynomial ≪ Exponential',
                  explanation: `Exponential growth dominates every polynomial power as ${v} → +∞, so the ratio converges to 0.`,
                  expression: '0',
                  latex: `\\lim_{${v}\\to+\\infty} ${toLatexSafe(clean)} = 0`,
                },
              ],
              concepts: [{ label: 'Asymptotic Growth Comparison', category: 'calculus' }],
              warnings: [],
            };
          }
        }
        // ln(x) / x^a -> 0
        const numLogM = stripOuterParens(q.num).match(/^(?:ln|log)\s*\(\s*x\s*\)$/i);
        if (numLogM && denPoly && polyDegree(denPoly) >= 1 && denPoly[polyDegree(denPoly)] > 0 && v === 'x') {
          return {
            value: { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true },
            indeterminateForm: '∞/∞',
            transformationApplied: 'Logarithmic vs polynomial growth comparison',
            solvingMethod: 'Growth Rate Comparison',
            methodsAttempted: ['Growth Rate Comparison'],
            steps: [
              {
                step: 1,
                title: 'Indeterminate Form Detected',
                rule: '∞/∞',
                explanation: `Both ln(x) and ${toMathDisplay(q.den)} tend to +∞ as x → +∞.`,
                expression: 'Initial Form: ∞/∞',
                latex: '\\frac{\\infty}{\\infty}',
              },
              {
                step: 2,
                title: 'Compare Growth Rates',
                rule: 'Logarithmic ≪ Polynomial',
                explanation: `Any positive power of x grows strictly faster than ln(x) as x → +∞, so the limit is 0.`,
                expression: '0',
                latex: '0',
              },
            ],
            concepts: [{ label: 'Asymptotic Growth Comparison', category: 'calculus' }],
            warnings: [],
          };
        }
      }
    }
    return null;
  }

  // Known finite trig limits at x -> 0
  if (parsed.targetKind === 'finite' && Math.abs(parsed.targetValue) < 1e-12) {
    const q = extractTopLevelQuotient(clean);
    if (!q) return null;

    // Helper: extract linear coefficient a for a*v (where v matches parsed.variable)
    const getLinearCoeff = (expr: string): string | null => {
      const p = extractPolynomialCoeffs(normalizeLimitExpr(expr), v);
      if (!p || polyDegree(p) !== 1 || Math.abs(p[0]) > 1e-12) return null;
      try {
        const c = nerdamer(`coeff(${normalizeLimitExpr(expr)}, ${v}, 1)`).simplify().text();
        if (c && !isInvalidLimitOutput(c)) return c;
      } catch {
        // fallback numeric
      }
      return String(p[1]);
    };

    const sinNum = stripOuterParens(q.num).match(/^(sin|tan)\s*\((.+)\)$/i);
    if (sinNum) {
      const fnName = sinNum[1].toLowerCase();
      const aCoeff = getLinearCoeff(sinNum[2]);
      const bCoeff = getLinearCoeff(q.den);
      if (aCoeff && bCoeff) {
        const symRatio = nerdamerSimplifySafe(`(${aCoeff})/(${bCoeff})`);
        const val = formatExactFromSymbolic(symRatio);
        if (val && val.status === 'finite') {
          return {
            value: val,
            indeterminateForm: '0/0',
            transformationApplied: `Substitute u = ${toMathDisplay(sinNum[2])} and apply lim(u→0) ${fnName}(u)/u = 1`,
            solvingMethod: 'Trigonometric Fundamental Limit',
            methodsAttempted: ['Trigonometric Fundamental Limit'],
            steps: [
              {
                step: 1,
                title: 'Indeterminate Form Detected',
                rule: '0/0',
                explanation: `Direct substitution at ${v} = 0 gives ${fnName}(0)/0 = 0/0.`,
                expression: 'Initial Form: 0/0',
                latex: '\\frac{0}{0}',
              },
              {
                step: 2,
                title: `Apply Standard Limit ${fnName}(u)/u → 1`,
                rule: `lim(u→0) ${fnName}(u)/u = 1`,
                explanation: `Factor out the coefficient ratio (${toMathDisplay(aCoeff)})/(${toMathDisplay(bCoeff)}) using substitution u = ${toMathDisplay(sinNum[2])}.`,
                expression: `(${toMathDisplay(aCoeff)} / ${toMathDisplay(bCoeff)}) × 1 = ${val.display}`,
                latex: `\\frac{${toLatexSafe(aCoeff)}}{${toLatexSafe(bCoeff)}} \\cdot \\lim_{u \\to 0} \\frac{\\${fnName}(u)}{u} = ${val.latex}`,
              },
            ],
            concepts: [{ label: 'Trigonometric Limits', category: 'trigonometry' }],
            warnings: [],
          };
        }
      }
      // sin(ax) / sin(bx) or tan(ax)/tan(bx)
      const sinDen = stripOuterParens(q.den).match(/^(sin|tan)\s*\((.+)\)$/i);
      if (sinDen && aCoeff) {
        const cCoeff = getLinearCoeff(sinDen[2]);
        if (cCoeff) {
          const symRatio = nerdamerSimplifySafe(`(${aCoeff})/(${cCoeff})`);
          const val = formatExactFromSymbolic(symRatio);
          if (val && val.status === 'finite') {
            return {
              value: val,
              indeterminateForm: '0/0',
              transformationApplied: `Rewrite using ${fnName}(u)/u → 1 and ${sinDen[1].toLowerCase()}(w)/w → 1`,
              solvingMethod: 'Trigonometric Fundamental Limit',
              methodsAttempted: ['Trigonometric Fundamental Limit'],
              steps: [
                {
                  step: 1,
                  title: 'Indeterminate Form Detected',
                  rule: '0/0',
                  explanation: `Direct substitution at ${v} = 0 yields 0/0.`,
                  expression: 'Initial Form: 0/0',
                  latex: '\\frac{0}{0}',
                },
                {
                  step: 2,
                  title: 'Apply Fundamental Trigonometric Limits',
                  rule: 'sin(u)/u → 1, tan(u)/u → 1',
                  explanation: `Divide numerator and denominator by ${v} to isolate the standard limits.`,
                  expression: val.display,
                  latex: `\\frac{${toLatexSafe(aCoeff)}}{${toLatexSafe(cCoeff)}} = ${val.latex}`,
                },
              ],
              concepts: [{ label: 'Trigonometric Limits', category: 'trigonometry' }],
              warnings: [],
            };
          }
        }
      }
    }

    // (1 - cos(ax)) / (b*x^2) -> a^2 / (2*b)
    const cosNumM = stripOuterParens(q.num).match(/^1\s*-\s*cos\s*\((.+)\)$/i);
    if (cosNumM) {
      const aCoeff = getLinearCoeff(cosNumM[1]);
      const dPoly = extractPolynomialCoeffs(normalizeLimitExpr(q.den), v);
      if (aCoeff && dPoly && polyDegree(dPoly) === 2 && Math.abs(dPoly[0]) < 1e-12 && Math.abs(dPoly[1]) < 1e-12) {
        const bStr = (() => {
          try {
            return nerdamer(`coeff(${normalizeLimitExpr(q.den)}, ${v}, 2)`).simplify().text();
          } catch {
            return String(dPoly[2]);
          }
        })();
        const symRatio = nerdamerSimplifySafe(`(${aCoeff})^2 / (2 * (${bStr}))`);
        const val = formatExactFromSymbolic(symRatio);
        if (val && val.status === 'finite') {
          return {
            value: val,
            indeterminateForm: '0/0',
            transformationApplied: `Apply fundamental identity lim(u→0) (1 − cos(u))/u² = 1/2`,
            solvingMethod: 'Trigonometric Fundamental Limit',
            methodsAttempted: ['Trigonometric Fundamental Limit'],
            steps: [
              {
                step: 1,
                title: 'Indeterminate Form Detected',
                rule: '0/0',
                explanation: `Direct substitution at ${v} = 0 yields (1 − cos(0))/0 = 0/0.`,
                expression: 'Initial Form: 0/0',
                latex: '\\frac{0}{0}',
              },
              {
                step: 2,
                title: 'Apply Fundamental Cosine Limit',
                rule: 'lim(u→0) (1 − cos(u))/u² = 1/2',
                explanation: `With u = ${toMathDisplay(cosNumM[1])}, substitute the standard trigonometric limit.`,
                expression: `(${toMathDisplay(aCoeff)})² / (2 × ${toMathDisplay(bStr)}) = ${val.display}`,
                latex: `\\frac{\\left(${toLatexSafe(aCoeff)}\\right)^2}{2 \\cdot ${toLatexSafe(bStr)}} = ${val.latex}`,
              },
            ],
            concepts: [{ label: 'Trigonometric Limits', category: 'trigonometry' }],
            warnings: [],
          };
        }
      }
    }
  }

  return null;
}

/**
 * Strategy 5: Advanced L'Hôpital's Rule Engine with precondition checks, real symbolic derivatives,
 * cycle protection, and up to 5 iterations.
 */
function tryLHopital(parsed: ParsedLimitCall, initialForm: '0/0' | '∞/∞', depth: number): InternalLimitOutcome | null {
  if (depth > 2) return null;
  // Never apply L'Hôpital to non-differentiable piecewise operators (abs, floor, ceil, sign)
  if (/\b(abs|floor|ceil|sign)\b/i.test(parsed.body)) return null;
  const q = extractTopLevelQuotient(parsed.body);
  if (!q) return null;
  const v = parsed.variable;

  const steps: StepItem[] = [
    {
      step: 1,
      title: 'Indeterminate Form Detected',
      rule: initialForm === '0/0' ? '0/0' : '∞/∞',
      explanation: `Numerator and denominator form the indeterminate ratio ${displayFormLabel(initialForm)} as ${v} → ${parsed.targetDisplay}. Both are differentiable in a punctured neighborhood of ${parsed.targetDisplay}.`,
      expression: `Initial Form: ${displayFormLabel(initialForm)}`,
      latex: initialForm === '0/0' ? '\\frac{0}{0}' : '\\frac{\\infty}{\\infty}',
    },
  ];

  let curNum = toNerdamerExpr(q.num);
  let curDen = toNerdamerExpr(q.den);
  const seen = new Set<string>();
  const maxIter = 5;

  for (let iter = 1; iter <= maxIter; iter++) {
    const key = `${curNum}|||${curDen}`;
    if (seen.has(key)) return null;
    seen.add(key);

    // Prevent runaway complexity (e.g. sqrt(x^2+1)/x oscillating forever!)
    if (curNum.length > 260 || curDen.length > 260) return null;

    const dNum = nerdamerDiffSafe(curNum, v);
    const dDen = nerdamerDiffSafe(curDen, v);
    if (!dNum || !dDen) return null;

    // Precondition: denominator derivative must not be identically 0
    if (/^0(?:\.0+)?$/.test(dDen.trim())) return null;

    // Detect trivial cycling like sqrt(x^2+1)/x -> x/sqrt(x^2+1) -> sqrt(x^2+1)/x
    if (iter >= 2 && hasSqrt(dNum) && hasSqrt(dDen) && dNum.length >= curNum.length && dDen.length >= curDen.length) {
      return null;
    }

    const newExpr = `(${dNum})/(${dDen})`;
    let simpExpr = newExpr;
    try {
      const candidate = nerdamer(newExpr).simplify().text();
      if (candidate && candidate.length < newExpr.length + 20) simpExpr = candidate;
    } catch {
      // keep unsimplified
    }

    steps.push({
      step: steps.length + 1,
      title: `Apply L'Hôpital's Rule${iter > 1 ? ` (Iteration ${iter})` : ''}`,
      rule: "lim f(x)/g(x) = lim f'(x)/g'(x)",
      explanation: `Differentiate numerator and denominator symbolically: f'(${v}) = ${toMathDisplay(dNum)}, g'(${v}) = ${toMathDisplay(dDen)}.`,
      expression: `Limit((${toMathDisplay(dNum)}) / (${toMathDisplay(dDen)}), ${v}, ${parsed.targetDisplay})`,
      latex: `\\lim_{${v} \\to ${parsed.targetLatex}${parsed.targetKind === 'finite' ? directionLatexSuffix(parsed.direction) : ''}} \\frac{${toLatexSafe(dNum)}}{${toLatexSafe(dDen)}}`,
    });

    // Check if simplified expression can be evaluated directly at finite target
    if (parsed.targetKind === 'finite') {
      const directEval = evalAt(simpExpr, v, parsed.targetValue);
      const symSub = nerdamerSubSafe(simpExpr, v, parsed.targetRaw);
      if (symSub && !isInvalidLimitOutput(symSub)) {
        const val = formatExactFromSymbolic(symSub);
        if (val && val.status === 'finite') {
          steps.push({
            step: steps.length + 1,
            title: 'Evaluate Resulting Limit',
            rule: 'Direct Substitution',
            explanation: `Substitute ${v} = ${parsed.targetDisplay} into ${toMathDisplay(simpExpr)}.`,
            expression: val.display,
            latex: `${toLatexSafe(simpExpr)} \\Big|_{${v}=${parsed.targetLatex}} = ${val.latex}`,
          });
          return {
            value: val,
            indeterminateForm: initialForm,
            transformationApplied: `Applied L'Hôpital's Rule (${iter} ${iter === 1 ? 'iteration' : 'iterations'})`,
            solvingMethod: "L'Hôpital's Rule",
            methodsAttempted: ["L'Hôpital's Rule"],
            steps,
            concepts: [
              { label: "L'Hôpital's Rule", category: 'calculus' },
              { label: 'Symbolic Differentiation', category: 'calculus' },
            ],
            warnings: [],
            usedLHopital: true,
          };
        }
      }
      if (directEval !== null && Number.isFinite(directEval)) {
        const val = formatExactFromNumber(directEval, 1e-12);
        steps.push({
          step: steps.length + 1,
          title: 'Evaluate Resulting Limit',
          rule: 'Direct Substitution',
          explanation: `Substitute ${v} = ${parsed.targetDisplay} into ${toMathDisplay(simpExpr)}.`,
          expression: val.display,
          latex: val.latex,
        });
        return {
          value: val,
          indeterminateForm: initialForm,
          transformationApplied: `Applied L'Hôpital's Rule (${iter} ${iter === 1 ? 'iteration' : 'iterations'})`,
          solvingMethod: "L'Hôpital's Rule",
          methodsAttempted: ["L'Hôpital's Rule"],
          steps,
          concepts: [
            { label: "L'Hôpital's Rule", category: 'calculus' },
            { label: 'Symbolic Differentiation', category: 'calculus' },
          ],
          warnings: [],
          usedLHopital: true,
        };
      }
    }

    // Check if simplified expression is a simple rational or growth limit or constant!
    const nextParsed: ParsedLimitCall = { ...parsed, body: simpExpr };
    const ratRes = tryRationalAtInfinity(nextParsed);
    if (ratRes && ratRes.value.status !== 'cannot_determine') {
      steps.push(...ratRes.steps.map((st, idx) => ({ ...st, step: steps.length + 1 + idx })));
      return {
        value: ratRes.value,
        indeterminateForm: initialForm,
        transformationApplied: `Applied L'Hôpital's Rule (${iter}×) then ${ratRes.solvingMethod}`,
        solvingMethod: "L'Hôpital's Rule",
        methodsAttempted: ["L'Hôpital's Rule", ...ratRes.methodsAttempted],
        steps,
        concepts: [
          { label: "L'Hôpital's Rule", category: 'calculus' },
          ...ratRes.concepts,
        ],
        warnings: ratRes.warnings,
        usedLHopital: true,
      };
    }

    // Check if simplified expression is now cleanly evaluated by growth comparison (e.g. 1/(x*exp(x)) -> 0)
    const growthRes = trySpecialTrigAndGrowthLimits(nextParsed);
    if (growthRes && growthRes.value.status !== 'cannot_determine') {
      steps.push(...growthRes.steps.map((st, idx) => ({ ...st, step: steps.length + 1 + idx })));
      return {
        value: growthRes.value,
        indeterminateForm: initialForm,
        transformationApplied: `Applied L'Hôpital's Rule (${iter}×) then ${growthRes.solvingMethod}`,
        solvingMethod: "L'Hôpital's Rule",
        methodsAttempted: ["L'Hôpital's Rule", ...growthRes.methodsAttempted],
        steps,
        concepts: [{ label: "L'Hôpital's Rule", category: 'calculus' }, ...growthRes.concepts],
        warnings: growthRes.warnings,
        usedLHopital: true,
      };
    }

    // Check if simplified expression is a pure reciprocal c/x^k -> 0 at ±∞
    if (parsed.targetKind !== 'finite') {
      const beh = probeCoarseBehavior(simpExpr, nextParsed);
      if (beh.kind === 'zero') {
        // Confirm via Nerdamer limit
        try {
          const nRes = nerdamer(`limit(${toNerdamerExpr(simpExpr)}, ${v}, ${parsed.targetRaw})`).text();
          const val = formatExactFromSymbolic(nRes);
          if (val && val.status === 'finite') {
            steps.push({
              step: steps.length + 1,
              title: 'Evaluate Resulting Limit',
              rule: 'Simplified Limit',
              explanation: `After simplifying to ${toMathDisplay(simpExpr)}, the limit as ${v} → ${parsed.targetDisplay} is ${val.display}.`,
              expression: val.display,
              latex: val.latex,
            });
            return {
              value: val,
              indeterminateForm: initialForm,
              transformationApplied: `Applied L'Hôpital's Rule (${iter} ${iter === 1 ? 'iteration' : 'iterations'})`,
              solvingMethod: "L'Hôpital's Rule",
              methodsAttempted: ["L'Hôpital's Rule"],
              steps,
              concepts: [{ label: "L'Hôpital's Rule", category: 'calculus' }],
              warnings: [],
              usedLHopital: true,
            };
          }
        } catch {
          // continue iterating
        }
      }
    }

    // Check if still indeterminate (0/0 or ∞/∞) before iterating again
    const nextForm = detectIndeterminateForm(newExpr, nextParsed);
    if (nextForm !== '0/0' && nextForm !== '∞/∞') {
      // Try evaluating simplified expression with Nerdamer once
      try {
        const nRes = nerdamer(`limit(${toNerdamerExpr(simpExpr)}, ${v}, ${parsed.targetRaw}${parsed.targetKind === 'finite' ? `, ${parsed.direction}` : ''})`).text();
        const val = formatExactFromSymbolic(nRes);
        if (val && val.status !== 'cannot_determine') {
          steps.push({
            step: steps.length + 1,
            title: 'Evaluate Resulting Limit',
            rule: 'Simplified Limit',
            explanation: `The differentiated quotient simplifies to ${toMathDisplay(simpExpr)}, yielding ${val.display}.`,
            expression: val.display,
            latex: val.latex,
          });
          return {
            value: val,
            indeterminateForm: initialForm,
            transformationApplied: `Applied L'Hôpital's Rule (${iter} ${iter === 1 ? 'iteration' : 'iterations'})`,
            solvingMethod: "L'Hôpital's Rule",
            methodsAttempted: ["L'Hôpital's Rule"],
            steps,
            concepts: [{ label: "L'Hôpital's Rule", category: 'calculus' }],
            warnings: [],
            usedLHopital: true,
          };
        }
      } catch {
        // exit
      }
      return null;
    }

    curNum = dNum;
    curDen = dDen;
  }

  return null;
}

/**
 * Strategy 6: Taylor / Maclaurin Series Expansion (progressive order until first non-zero term is found).
 * Uses Nerdamer v2.1.0 correct signature: taylor(expr, var, point, order).
 */
function tryTaylorSeries(parsed: ParsedLimitCall): InternalLimitOutcome | null {
  if (parsed.targetKind !== 'finite') return null;
  const v = parsed.variable;
  const aStr = parsed.targetRaw;
  const q = extractTopLevelQuotient(parsed.body);
  if (!q) return null;

  const extractLeadingTaylorTerm = (
    expr: string,
    order: number
  ): { coeffStr: string; coeffNum: number; power: number; seriesText: string } | null => {
    try {
      const series = nerdamer(`taylor(${toNerdamerExpr(expr)}, ${v}, ${aStr}, ${order})`).text();
      if (!series || /taylor\s*\(/i.test(series) || isInvalidLimitOutput(series)) return null;
      if (series.trim() === '0') return null; // Insufficient order — need higher order!

      // Shift variable u = v - a so we inspect pure powers of u
      const shifted = Math.abs(parsed.targetValue) < 1e-12 ? series : nerdamerSubSafe(series, v, `u + (${aStr})`);
      if (!shifted) return null;
      const shiftVar = Math.abs(parsed.targetValue) < 1e-12 ? v : 'u';

      const expanded = nerdamer(normalizeLimitExpr(shifted)).expand().text();
      for (let k = 0; k <= order; k++) {
        let cStr = '0';
        try {
          cStr = nerdamer(`coeff(${expanded}, ${shiftVar}, ${k})`).simplify().text();
        } catch {
          continue;
        }
        if (!cStr || cStr.trim() === '0' || cStr.trim() === '0.0') continue;
        let cNum = NaN;
        try {
          const ev = math.evaluate(toMathJsEvalExpr(cStr), { pi: Math.PI, e: Math.E });
          if (typeof ev === 'number' && Number.isFinite(ev)) cNum = ev;
        } catch {
          continue;
        }
        if (Math.abs(cNum) > 1e-13) {
          return { coeffStr: cStr, coeffNum: cNum, power: k, seriesText: series };
        }
      }
      return null;
    } catch {
      return null;
    }
  };

  for (const order of [2, 4, 6, 8]) {
    const nLead = extractLeadingTaylorTerm(q.num, order);
    const dLead = extractLeadingTaylorTerm(q.den, order);
    if (!nLead || !dLead) continue;

    // If order barely reached leading term with zero difference, verify higher order isn't needed (it already has non-zero coeff!)
    const ratioStr = nerdamerSimplifySafe(`(${nLead.coeffStr})/(${dLead.coeffStr})`);
    const ratioVal = formatExactFromSymbolic(ratioStr) ?? formatExactFromNumber(nLead.coeffNum / dLead.coeffNum, 1e-12);
    const shiftDisp = Math.abs(parsed.targetValue) < 1e-12 ? v : `(${v} − ${parsed.targetDisplay})`;

    let resultVal: LimitValue;
    let conclusion: string;
    if (nLead.power > dLead.power) {
      resultVal = { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true };
      conclusion = `Leading power of numerator (${nLead.power}) > denominator (${dLead.power}), so the limit is 0.`;
    } else if (nLead.power === dLead.power) {
      resultVal = ratioVal;
      conclusion = `Leading powers match (${nLead.power}), so the limit equals the coefficient ratio ${toMathDisplay(nLead.coeffStr)} / ${toMathDisplay(dLead.coeffStr)} = ${resultVal.display}.`;
    } else {
      const diffP = dLead.power - nLead.power;
      const sign = nLead.coeffNum / dLead.coeffNum > 0 ? 1 : -1;
      if (diffP % 2 === 0) {
        resultVal = sign > 0 ? makePosInfValue() : makeNegInfValue();
      } else if (parsed.direction === 'right') {
        resultVal = sign > 0 ? makePosInfValue() : makeNegInfValue();
      } else if (parsed.direction === 'left') {
        resultVal = sign > 0 ? makeNegInfValue() : makePosInfValue();
      } else {
        resultVal = makeDneValue(`Left and right limits diverge with opposite signs (odd pole order ${diffP}).`);
      }
      conclusion = `Leading power of numerator (${nLead.power}) < denominator (${dLead.power}) with pole order ${diffP}.`;
    }

    return {
      value: resultVal,
      indeterminateForm: '0/0',
      transformationApplied: `Taylor expansion around ${v} = ${parsed.targetDisplay} (order ${order})`,
      solvingMethod: Math.abs(parsed.targetValue) < 1e-12 ? 'Maclaurin Series Expansion' : 'Taylor Series Expansion',
      methodsAttempted: [Math.abs(parsed.targetValue) < 1e-12 ? 'Maclaurin Series' : 'Taylor Series'],
      steps: [
        {
          step: 1,
          title: 'Indeterminate Form Detected',
          rule: '0/0',
          explanation: `Expand numerator and denominator using ${Math.abs(parsed.targetValue) < 1e-12 ? 'Maclaurin' : 'Taylor'} series around ${v} = ${parsed.targetDisplay} up to order ${order}.`,
          expression: 'Initial Form: 0/0',
          latex: '\\frac{0}{0}',
        },
        {
          step: 2,
          title: `Series Expansion (Order ${order})`,
          rule: '∑ f⁽ⁿ⁾(a)(x−a)ⁿ / n!',
          explanation: `Numerator: ${toMathDisplay(nLead.seriesText)} | Denominator: ${toMathDisplay(dLead.seriesText)}.`,
          expression: `(${toMathDisplay(nLead.coeffStr)}·${shiftDisp}^${nLead.power} + …) / (${toMathDisplay(dLead.coeffStr)}·${shiftDisp}^${dLead.power} + …)`,
          latex: `\\frac{${toLatexSafe(nLead.seriesText)}}{${toLatexSafe(dLead.seriesText)}}`,
        },
        {
          step: 3,
          title: 'Extract Leading Non-Zero Terms',
          rule: 'Asymptotic Ratio',
          explanation: conclusion,
          expression: resultVal.display,
          latex: resultVal.latex,
        },
      ],
      concepts: [
        { label: Math.abs(parsed.targetValue) < 1e-12 ? 'Maclaurin Series' : 'Taylor Series', category: 'calculus' },
        { label: 'Limits & Continuity', category: 'calculus' },
      ],
      warnings: [],
    };
  }

  return null;
}

/**
 * Strategy 7: Exponential Indeterminate Forms (1^∞, 0^0, ∞^0) via Logarithmic Transformation.
 */
function tryLogarithmicTransform(
  parsed: ParsedLimitCall,
  form: '1^∞' | '0^0' | '∞^0',
  depth: number
): InternalLimitOutcome | null {
  if (depth > 2) return null;
  const pow = extractTopLevelPower(parsed.body);
  if (!pow) return null;
  const v = parsed.variable;

  // Verify base is strictly positive on approach side
  const sideToCheck: 'left' | 'right' = parsed.direction === 'left' ? 'left' : 'right';
  const baseFn = createSafeEvaluator(pow.base, v);
  if (baseFn) {
    const testX =
      parsed.targetKind === 'posInf'
        ? 1000
        : parsed.targetKind === 'negInf'
        ? -1000
        : sideToCheck === 'left'
        ? parsed.targetValue - 1e-3
        : parsed.targetValue + 1e-3;
    const bv = baseFn(testX);
    if (bv !== null && bv <= 0) {
      return {
        value: makeUndefinedValue(`Logarithmic transformation requires a positive base, but ${toMathDisplay(pow.base)} ≤ 0 near ${v} = ${parsed.targetDisplay}.`),
        indeterminateForm: form,
        transformationApplied: null,
        solvingMethod: 'Logarithmic Domain Check',
        methodsAttempted: ['Logarithmic Transformation'],
        steps: [
          {
            step: 1,
            title: 'Domain Restriction for Exponential Base',
            rule: 'f(x) > 0 required for ln(f(x))',
            explanation: `Near ${v} = ${parsed.targetDisplay}, the base ${toMathDisplay(pow.base)} is non-positive, so the real-valued power is undefined.`,
            expression: 'Undefined',
            latex: '\\text{Undefined}',
          },
        ],
        concepts: [{ label: 'Exponential Indeterminate Forms', category: 'calculus' }],
        warnings: [`Base ${toMathDisplay(pow.base)} is not positive on the approached side.`],
      };
    }
  }

  const lnExpr = `(${pow.exp})*ln(${pow.base})`;
  const subParsed: ParsedLimitCall = { ...parsed, body: lnExpr };
  const inner = solveLimitCore(subParsed, depth + 1);
  if (!inner || inner.value.status === 'cannot_determine' || inner.value.status === 'dne' || inner.value.status === 'undefined') {
    return null;
  }

  let finalVal: LimitValue;
  if (inner.value.status === 'posInf') {
    finalVal = makePosInfValue();
  } else if (inner.value.status === 'negInf') {
    finalVal = { status: 'finite', plain: '0', display: '0', latex: '0', numericVal: 0, isExact: true };
  } else if (inner.value.plain === '0') {
    finalVal = { status: 'finite', plain: '1', display: '1', latex: '1', numericVal: 1, isExact: true };
  } else if (inner.value.plain === '1') {
    finalVal = { status: 'finite', plain: 'e', display: 'e', latex: 'e', numericVal: Math.E, isExact: true };
  } else {
    const expPlain = `e^(${inner.value.plain})`;
    const simpExp = nerdamerSimplifySafe(`exp(${inner.value.plain})`);
    finalVal = formatExactFromSymbolic(simpExp) ?? {
      status: 'finite',
      plain: expPlain,
      display: `e^(${inner.value.display})`,
      latex: `e^{${inner.value.latex}}`,
      numericVal: inner.value.numericVal !== undefined ? Math.exp(inner.value.numericVal) : undefined,
      isExact: inner.value.isExact,
    };
  }

  const steps: StepItem[] = [
    {
      step: 1,
      title: 'Indeterminate Form Detected',
      rule: form,
      explanation: `This exponential limit has the indeterminate form ${form}. Apply the logarithmic transformation y = f(${v})^g(${v}) ⇒ ln(y) = g(${v})·ln(f(${v})).`,
      expression: `ln(y) = ${toMathDisplay(lnExpr)}`,
      latex: `\\ln(y) = ${toLatexSafe(pow.exp)} \\cdot \\ln\\left(${toLatexSafe(pow.base)}\\right)`,
    },
    ...inner.steps.map((st, idx) => ({
      ...st,
      step: idx + 2,
      title: `[ln(y)] ${st.title}`,
    })),
    {
      step: inner.steps.length + 2,
      title: 'Exponentiate to Recover Original Limit',
      rule: 'lim y = exp(lim ln(y))',
      explanation: `Since lim ln(y) = ${inner.value.display}, exponentiating gives y = exp(${inner.value.display}) = ${finalVal.display}.`,
      expression: finalVal.display,
      latex: `\\exp\\left(${inner.value.latex}\\right) = ${finalVal.latex}`,
    },
  ];

  return {
    value: finalVal,
    indeterminateForm: form,
    transformationApplied: `Logarithmic transformation: ln(y) = (${toMathDisplay(pow.exp)})·ln(${toMathDisplay(pow.base)})`,
    solvingMethod: 'Logarithmic Transformation',
    methodsAttempted: ['Logarithmic Transformation', ...inner.methodsAttempted],
    steps,
    concepts: [
      { label: 'Exponential Indeterminate Forms', category: 'calculus' },
      { label: 'Logarithmic Transformation', category: 'calculus' },
      ...inner.concepts,
    ],
    warnings: inner.warnings,
    usedLHopital: inner.usedLHopital,
  };
}

/**
 * Strategy 8: Product-to-Quotient Rewrite for 0 × ∞.
 */
function tryProductToQuotient(parsed: ParsedLimitCall, depth: number): InternalLimitOutcome | null {
  if (depth > 2) return null;
  const prod = extractTopLevelProduct(parsed.body);
  if (!prod) return null;
  const [a, b] = prod;

  // Prefer keeping ln/sin/exp on top and moving x / algebraic power to denominator as 1/x
  const candidates: Array<{ rewritten: string; note: string }> = [
    /\bln\b|\blog\b|\bexp\b|\bsin\b|\btan\b/i.test(b)
      ? { rewritten: `(${b})/(1/(${a}))`, note: `${toMathDisplay(a)}·${toMathDisplay(b)} = ${toMathDisplay(b)} / (1/${toMathDisplay(a)})` }
      : { rewritten: `(${a})/(1/(${b}))`, note: `${toMathDisplay(a)}·${toMathDisplay(b)} = ${toMathDisplay(a)} / (1/${toMathDisplay(b)})` },
    /\bln\b|\blog\b|\bexp\b|\bsin\b|\btan\b/i.test(b)
      ? { rewritten: `(${a})/(1/(${b}))`, note: `${toMathDisplay(a)}·${toMathDisplay(b)} = ${toMathDisplay(a)} / (1/${toMathDisplay(b)})` }
      : { rewritten: `(${b})/(1/(${a}))`, note: `${toMathDisplay(a)}·${toMathDisplay(b)} = ${toMathDisplay(b)} / (1/${toMathDisplay(a)})` },
  ];

  for (const cand of candidates) {
    const subParsed: ParsedLimitCall = { ...parsed, body: cand.rewritten };
    const inner = solveLimitCore(subParsed, depth + 1);
    if (inner && inner.value.status !== 'cannot_determine') {
      return {
        value: inner.value,
        indeterminateForm: '0*∞',
        transformationApplied: `Rewritten as quotient: ${cand.note}`,
        solvingMethod: inner.usedLHopital ? "0×∞ Rewrite + L'Hôpital's Rule" : `0×∞ Rewrite + ${inner.solvingMethod}`,
        methodsAttempted: ['0×∞ Quotient Rewrite', ...inner.methodsAttempted],
        steps: [
          {
            step: 1,
            title: 'Indeterminate Form Detected',
            rule: '0 × ∞',
            explanation: `Rewrite the product into a fraction so L'Hôpital's Rule or algebraic simplification can be applied.`,
            expression: cand.note,
            latex: toLatexSafe(cand.rewritten),
          },
          ...inner.steps.map((st, idx) => ({ ...st, step: idx + 2 })),
        ],
        concepts: [{ label: 'Indeterminate Product (0×∞)', category: 'calculus' }, ...inner.concepts],
        warnings: inner.warnings,
        usedLHopital: inner.usedLHopital,
      };
    }
  }
  return null;
}

/**
 * Strategy 9: Common Denominator rewrite for ∞ − ∞ involving fractions.
 */
function tryCommonDenominator(parsed: ParsedLimitCall, depth: number): InternalLimitOutcome | null {
  if (depth > 2) return null;
  const diff = extractTopLevelDiff(parsed.body);
  if (!diff) return null;
  const qL = extractTopLevelQuotient(diff.left);
  const qR = extractTopLevelQuotient(diff.right);
  if (!qL && !qR) return null;

  const numL = qL ? qL.num : diff.left;
  const denL = qL ? qL.den : '1';
  const numR = qR ? qR.num : diff.right;
  const denR = qR ? qR.den : '1';
  const opSign = diff.op === 'subtract' ? '-' : '+';
  const combined = `((${numL})*(${denR}) ${opSign} (${numR})*(${denL})) / ((${denL})*(${denR}))`;
  let simplified = combined;
  try {
    simplified = nerdamer(`simplify(${normalizeLimitExpr(combined)})`).text();
  } catch {
    try {
      simplified = nerdamer(normalizeLimitExpr(combined)).simplify().text();
    } catch {
      // keep combined
    }
  }
  if (!simplified || !extractTopLevelQuotient(simplified)) return null;

  const inner = solveLimitCore({ ...parsed, body: simplified }, depth + 1);
  if (!inner || inner.value.status === 'cannot_determine') return null;

  return {
    value: inner.value,
    indeterminateForm: '∞-∞',
    transformationApplied: `Combined over common denominator: ${toMathDisplay(simplified)}`,
    solvingMethod: `Common Denominator + ${inner.solvingMethod}`,
    methodsAttempted: ['Common Denominator', ...inner.methodsAttempted],
    steps: [
      {
        step: 1,
        title: 'Indeterminate Form Detected',
        rule: '∞ − ∞',
        explanation: `Combine the terms over a common denominator to convert ∞ − ∞ into a fractional indeterminate form.`,
        expression: toMathDisplay(simplified),
        latex: toLatexSafe(simplified),
      },
      ...inner.steps.map((st, idx) => ({ ...st, step: idx + 2 })),
    ],
    concepts: [{ label: 'Common Denominator Rewrite', category: 'algebra' }, ...inner.concepts],
    warnings: inner.warnings,
    usedLHopital: inner.usedLHopital,
  };
}

/**
 * Strategy 10: Direct nerdamer symbolic limit fallback with strict validation (never returns raw indeterminate).
 */
function tryNerdamerLimitFallback(parsed: ParsedLimitCall): InternalLimitOutcome | null {
  const dirArg = parsed.targetKind === 'finite' ? `, ${parsed.direction}` : '';
  const expr = toNerdamerExpr(parsed.body);
  try {
    const raw = nerdamer(`limit(${expr}, ${parsed.variable}, ${parsed.targetRaw}${dirArg})`).text();
    const val = formatExactFromSymbolic(raw);
    if (!val || val.status === 'cannot_determine') return null;
    return {
      value: val,
      indeterminateForm: null,
      transformationApplied: null,
      solvingMethod: 'Symbolic Limit Evaluation',
      methodsAttempted: ['Symbolic CAS Engine'],
      steps: [
        {
          step: 1,
          title: 'Evaluate Limit Symbolically',
          rule: 'Symbolic Calculus',
          explanation: `Compute ${formatLimitNotationDisplay(parsed.body, parsed.variable, parsed.targetDisplay, parsed.direction, parsed.targetKind === 'finite')} using symbolic analysis.`,
          expression: val.display,
          latex: `${formatLimitNotationLatex(parsed.body, parsed.variable, parsed)} = ${val.latex}`,
        },
      ],
      concepts: [{ label: 'Limits & Continuity', category: 'calculus' }],
      warnings: [],
    };
  } catch {
    return null;
  }
}

/** Check direct substitution at finite point (only for continuous points without 0/0 or poles). */
function tryDirectSubstitution(parsed: ParsedLimitCall): InternalLimitOutcome | null {
  if (parsed.targetKind !== 'finite') return null;
  const v = parsed.variable;

  // Guard against discontinuous functions at jump points (abs(x)/x, floor, ceil, sign)
  if (/\b(floor|ceil|sign)\b/i.test(parsed.body)) return null;

  // Guard against indeterminate forms like 0^0 where JavaScript/mathjs returns 1 directly
  if (detectIndeterminateForm(parsed.body, parsed) !== null) return null;

  const ev = evalAt(parsed.body, v, parsed.targetValue);
  if (ev === null || !Number.isFinite(ev)) return null;

  // Make sure left/right near target agree with ev (no jump discontinuity or removable hole artifact)
  const fn = createSafeEvaluator(parsed.body, v);
  if (!fn) return null;
  const eps = 1e-5;
  const yL = parsed.direction === 'right' ? ev : fn(parsed.targetValue - eps);
  const yR = parsed.direction === 'left' ? ev : fn(parsed.targetValue + eps);
  const tol = Math.max(1e-2, 5e-2 * Math.abs(ev));
  if ((yL !== null && Math.abs(yL - ev) > tol) || (yR !== null && Math.abs(yR - ev) > tol)) {
    return null;
  }
  if ((parsed.direction !== 'right' && yL === null) || (parsed.direction !== 'left' && yR === null)) {
    return null;
  }

  const symSub = nerdamerSubSafe(parsed.body, v, parsed.targetRaw);
  const val = (symSub ? formatExactFromSymbolic(symSub) : null) ?? formatExactFromNumber(ev, 1e-12);
  if (!val || val.status !== 'finite') return null;

  return {
    value: val,
    indeterminateForm: null,
    transformationApplied: null,
    solvingMethod: 'Direct Substitution',
    methodsAttempted: ['Direct Substitution'],
    steps: [
      {
        step: 1,
        title: `Direct Substitution at ${v} = ${parsed.targetDisplay}`,
        rule: 'Continuity Property',
        explanation: `The expression is continuous at ${v} = ${parsed.targetDisplay}, so substitute ${v} = ${parsed.targetDisplay} directly.`,
        expression: `${toMathDisplay(parsed.body)} | ${v}=${parsed.targetDisplay} = ${val.display}`,
        latex: `${formatLimitNotationLatex(parsed.body, v, parsed)} = ${val.latex}`,
      },
    ],
    concepts: [{ label: 'Limits & Continuity', category: 'calculus' }],
    warnings: [],
  };
}

/** Core single-direction analytical solver orchestrator. */
function solveLimitCore(parsed: ParsedLimitCall, depth = 0): InternalLimitOutcome {
  const attempted: string[] = [];
  const v = parsed.variable;

  // 0. Domain existence check on requested side at finite target
  if (parsed.targetKind === 'finite' && parsed.direction !== 'both') {
    const defined = isRealDefinedOnSide(parsed.body, v, parsed.targetValue, parsed.direction);
    if (!defined) {
      return {
        value: makeUndefinedValue(`The expression is not real-valued as ${v} → ${parsed.targetDisplay}${directionArrowSuffix(parsed.direction)}.`),
        indeterminateForm: null,
        transformationApplied: null,
        solvingMethod: 'Real Domain Analysis',
        methodsAttempted: ['Real Domain Check'],
        steps: [
          {
            step: 1,
            title: 'Real Domain Check',
            rule: 'Domain Restriction',
            explanation: `${toMathDisplay(parsed.body)} is not defined in ℝ as ${v} approaches ${parsed.targetDisplay} from the ${parsed.direction}.`,
            expression: 'Undefined (outside real domain)',
            latex: '\\text{Undefined}',
          },
        ],
        concepts: [{ label: 'Domain & Continuity', category: 'calculus' }],
        warnings: [`Expression is undefined in ℝ on the ${parsed.direction} side of ${v} = ${parsed.targetDisplay}.`],
      };
    }
  }

  // 1. Two-sided finite limit check: split into Left & Right when needed (poles, abs, sign, floor, ceil, sqrt, ln, or direct sub fails)
  if (parsed.targetKind === 'finite' && parsed.direction === 'both') {
    const direct = tryDirectSubstitution(parsed);
    if (direct) return direct;
    attempted.push('Direct Substitution');

    // Detect rapid oscillation (e.g. sin(1/x) at 0)
    if (isOscillatoryAtFinite(parsed.body, parsed, 'right') || isOscillatoryAtFinite(parsed.body, parsed, 'left')) {
      return {
        value: makeDneValue(`The function oscillates without approaching a single value as ${v} → ${parsed.targetDisplay}.`),
        indeterminateForm: null,
        transformationApplied: null,
        solvingMethod: 'Oscillation Analysis',
        methodsAttempted: [...attempted, 'Oscillation Analysis'],
        steps: [
          {
            step: 1,
            title: 'Detect Oscillatory Behavior',
            rule: 'No Limit by Oscillation',
            explanation: `As ${v} → ${parsed.targetDisplay}, ${toMathDisplay(parsed.body)} oscillates endlessly without settling to a single value.`,
            expression: 'Does Not Exist (oscillation)',
            latex: '\\text{Does Not Exist}',
          },
        ],
        concepts: [{ label: 'Limits & Continuity', category: 'calculus' }],
        warnings: [],
      };
    }

    // For piecewise/abs/sign/poles or expressions not defined on one side, compare left and right independently
    const defL = isRealDefinedOnSide(parsed.body, v, parsed.targetValue, 'left');
    const defR = isRealDefinedOnSide(parsed.body, v, parsed.targetValue, 'right');
    if (defL !== defR) {
      const sideMissing = defL ? 'right' : 'left';
      const sidePresent = defL ? 'left' : 'right';
      const oneRes = solveLimitCore({ ...parsed, direction: sidePresent }, depth + 1);
      return {
        value: makeDneValue(`Expression is undefined in ℝ from the ${sideMissing} side of ${v} = ${parsed.targetDisplay} (one-sided ${sidePresent} limit = ${oneRes.value.display}).`),
        indeterminateForm: oneRes.indeterminateForm,
        transformationApplied: null,
        solvingMethod: 'One-Sided Domain Analysis',
        methodsAttempted: [...attempted, 'One-Sided Limit Check'],
        steps: [
          {
            step: 1,
            title: 'Compare One-Sided Limits',
            rule: 'lim exists ⇔ lim⁻ = lim⁺',
            explanation: `From the ${sidePresent}: ${oneRes.value.display}. From the ${sideMissing}: Undefined in ℝ.`,
            expression: `Two-sided limit: Does Not Exist`,
            latex: `\\lim_{${v}\\to${parsed.targetLatex}^{${sidePresent === 'left' ? '-' : '+'}}} = ${oneRes.value.latex},\\; \\lim_{${v}\\to${parsed.targetLatex}^{${sideMissing === 'left' ? '-' : '+'}}} = \\text{Undefined}`,
          },
        ],
        concepts: [{ label: 'One-Sided Limits', category: 'calculus' }],
        warnings: [`Two-sided limit does not exist; use Limit(${parsed.body}, ${v}, ${parsed.targetRaw}, ${sidePresent}) for the one-sided limit.`],
      };
    }
  }

  // 2. Oscillation check at ±∞
  if (parsed.targetKind !== 'finite' && isOscillatoryAtInf(parsed.body, parsed)) {
    return {
      value: makeDneValue(`The function oscillates without converging as ${v} → ${parsed.targetDisplay}.`),
      indeterminateForm: null,
      transformationApplied: null,
      solvingMethod: 'Asymptotic Oscillation Analysis',
      methodsAttempted: ['Oscillation Analysis'],
      steps: [
        {
          step: 1,
          title: 'Detect Non-Converging Oscillation',
          rule: 'Divergent by Oscillation',
          explanation: `As ${v} → ${parsed.targetDisplay}, ${toMathDisplay(parsed.body)} continues oscillating without approaching a single value.`,
          expression: 'Does Not Exist',
          latex: '\\text{Does Not Exist}',
        },
      ],
      concepts: [{ label: 'Limits at Infinity', category: 'calculus' }],
      warnings: [],
    };
  }

  // 3. Direct substitution for one-sided finite target
  if (parsed.targetKind === 'finite' && parsed.direction !== 'both') {
    const direct = tryDirectSubstitution(parsed);
    if (direct) return direct;
    attempted.push('Direct Substitution');

    // One-sided abs(...) sign resolution: e.g. |x|/x -> x/x = 1 on 0⁺, (-x)/x = -1 on 0⁻
    if (/\babs\s*\(/i.test(parsed.body)) {
      const probeX = parsed.direction === 'left' ? parsed.targetValue - 1e-4 : parsed.targetValue + 1e-4;
      const rewrittenAbs = parsed.body.replace(/\babs\s*\(([^()]+)\)/gi, (full, inner) => {
        const val = evalAt(inner, v, probeX);
        if (val === null || !Number.isFinite(val) || Math.abs(val) < 1e-12) return full;
        return val > 0 ? `(${inner})` : `(-(${inner}))`;
      });
      if (rewrittenAbs !== parsed.body) {
        const simpAbs = nerdamerSimplifySafe(rewrittenAbs);
        const innerRes = solveLimitCore({ ...parsed, body: simpAbs }, depth + 1);
        if (innerRes.value.status !== 'cannot_determine') {
          return {
            ...innerRes,
            transformationApplied: `Resolved absolute value on ${parsed.direction} side: ${toMathDisplay(parsed.body)} = ${toMathDisplay(simpAbs)}`,
            solvingMethod: 'One-Sided Piecewise Simplification',
            methodsAttempted: ['One-Sided abs() Resolution', ...innerRes.methodsAttempted],
            steps: [
              {
                step: 1,
                title: `Resolve |·| for ${v} → ${parsed.targetDisplay}${directionArrowSuffix(parsed.direction)}`,
                rule: '|u| = u (u≥0), −u (u<0)',
                explanation: `Approaching from the ${parsed.direction}, ${toMathDisplay(parsed.body)} simplifies to ${toMathDisplay(simpAbs)}.`,
                expression: toMathDisplay(simpAbs),
                latex: toLatexSafe(simpAbs),
              },
              ...innerRes.steps.map((st, idx) => ({ ...st, step: idx + 2 })),
            ],
          };
        }
      }
    }
  }

  // Detect indeterminate form upfront
  const form = detectIndeterminateForm(parsed.body, parsed);

  // 4. Special trig & asymptotic growth limits (sin(x)/x, (1-cos(x))/x^2, x^n/e^x, sin(x)/x at ∞)
  const special = trySpecialTrigAndGrowthLimits(parsed);
  if (special) return special;
  attempted.push('Trigonometric / Growth Limits');

  // 5. Polynomial Degree Comparison for rational functions at ±∞
  if (parsed.targetKind !== 'finite') {
    const rat = tryRationalAtInfinity(parsed);
    if (rat) return rat;
    attempted.push('Polynomial Degree Comparison');
  }

  // 6. Conjugate Rationalization (∞ − ∞ and 0/0 with radicals)
  const conj = tryConjugateRationalization(parsed);
  if (conj) return conj;
  if (hasSqrt(parsed.body)) attempted.push('Conjugate Rationalization');

  // 7. Exponential Indeterminate Forms (1^∞, 0^0, ∞^0) via Logarithmic Transformation
  if (form === '1^∞' || form === '0^0' || form === '∞^0') {
    const logRes = tryLogarithmicTransform(parsed, form, depth);
    if (logRes) return logRes;
    attempted.push('Logarithmic Transformation');
  }

  // 8. Product-to-Quotient Rewrite for 0 × ∞
  if (form === '0*∞') {
    const prodRes = tryProductToQuotient(parsed, depth);
    if (prodRes) return prodRes;
    attempted.push('0×∞ Quotient Rewrite');
  }

  // 9. Common Denominator for ∞ − ∞ fractions
  if (form === '∞-∞') {
    const cdRes = tryCommonDenominator(parsed, depth);
    if (cdRes) return cdRes;
    attempted.push('Common Denominator');
  }

  // 10. Common Factor Cancellation for 0/0
  if (parsed.targetKind === 'finite') {
    const cancel = tryCommonFactorCancellation(parsed);
    if (cancel) return cancel;
    attempted.push('Factorization & Cancellation');
  }

  // 11. Advanced L'Hôpital's Rule for 0/0 or ∞/∞ (real symbolic derivatives!)
  if (form === '0/0' || form === '∞/∞') {
    const lhop = tryLHopital(parsed, form, depth);
    if (lhop) return lhop;
    attempted.push("L'Hôpital's Rule");
  }

  // 12. Taylor / Maclaurin Series Expansion for 0/0 at finite point
  if (parsed.targetKind === 'finite') {
    const tay = tryTaylorSeries(parsed);
    if (tay) return tay;
    attempted.push('Taylor / Maclaurin Series');
  }

  // 13. Check explicit left/right split for two-sided finite limit (e.g. 1/x, abs(x)/x, poles!)
  if (parsed.targetKind === 'finite' && parsed.direction === 'both' && depth === 0) {
    const leftRes = solveLimitCore({ ...parsed, direction: 'left' }, depth + 1);
    const rightRes = solveLimitCore({ ...parsed, direction: 'right' }, depth + 1);
    attempted.push('One-Sided Limits Comparison');

    if (
      leftRes.value.status !== 'cannot_determine' &&
      rightRes.value.status !== 'cannot_determine'
    ) {
      if (sameLimitValue(leftRes.value, rightRes.value)) {
        return {
          value: leftRes.value,
          indeterminateForm: form ?? leftRes.indeterminateForm ?? rightRes.indeterminateForm,
          transformationApplied: leftRes.transformationApplied ?? rightRes.transformationApplied,
          solvingMethod: leftRes.solvingMethod,
          methodsAttempted: Array.from(new Set([...attempted, ...leftRes.methodsAttempted])),
          steps: [
            {
              step: 1,
              title: 'Verify Both One-Sided Limits',
              rule: 'lim⁻ = lim⁺',
              explanation: `Left-hand limit = ${leftRes.value.display}; Right-hand limit = ${rightRes.value.display}. Both sides agree.`,
              expression: leftRes.value.display,
              latex: `\\lim_{${v}\\to${parsed.targetLatex}^{-}} = \\lim_{${v}\\to${parsed.targetLatex}^{+}} = ${leftRes.value.latex}`,
            },
            ...leftRes.steps.map((st, idx) => ({ ...st, step: idx + 2 })),
          ],
          concepts: Array.from(new Set([...leftRes.concepts, { label: 'One-Sided Limits', category: 'calculus' }])),
          warnings: leftRes.warnings,
          usedLHopital: leftRes.usedLHopital,
        };
      }
      // Left ≠ Right -> Does Not Exist!
      return {
        value: makeDneValue(`Left-hand limit (${leftRes.value.display}) ≠ Right-hand limit (${rightRes.value.display}).`),
        indeterminateForm: form,
        transformationApplied: null,
        solvingMethod: 'One-Sided Limits Comparison',
        methodsAttempted: Array.from(new Set([...attempted, ...leftRes.methodsAttempted, ...rightRes.methodsAttempted])),
        steps: [
          {
            step: 1,
            title: 'Evaluate Left-Hand Limit',
            rule: `lim(${v}→${parsed.targetDisplay}⁻)`,
            explanation: `Approaching ${v} = ${parsed.targetDisplay} from the left gives ${leftRes.value.display}.`,
            expression: `lim⁻ = ${leftRes.value.display}`,
            latex: `\\lim_{${v}\\to${parsed.targetLatex}^{-}} \\left(${toLatexSafe(parsed.body)}\\right) = ${leftRes.value.latex}`,
          },
          {
            step: 2,
            title: 'Evaluate Right-Hand Limit',
            rule: `lim(${v}→${parsed.targetDisplay}⁺)`,
            explanation: `Approaching ${v} = ${parsed.targetDisplay} from the right gives ${rightRes.value.display}.`,
            expression: `lim⁺ = ${rightRes.value.display}`,
            latex: `\\lim_{${v}\\to${parsed.targetLatex}^{+}} \\left(${toLatexSafe(parsed.body)}\\right) = ${rightRes.value.latex}`,
          },
          {
            step: 3,
            title: 'Two-Sided Limit Conclusion',
            rule: 'lim⁻ ≠ lim⁺ ⇒ DNE',
            explanation: `Because the left-hand limit (${leftRes.value.display}) does not equal the right-hand limit (${rightRes.value.display}), the two-sided limit does not exist.`,
            expression: 'Does Not Exist',
            latex: '\\text{Does Not Exist}',
          },
        ],
        concepts: [
          { label: 'One-Sided Limits', category: 'calculus' },
          { label: 'Discontinuity', category: 'calculus' },
        ],
        warnings: [`Use Limit(${parsed.body}, ${v}, ${parsed.targetRaw}, left) or right for one-sided limits.`],
      };
    }
  }

  // 14. Direct Nerdamer CAS fallback (strictly validated — never returns raw indeterminate)
  const nerdRes = tryNerdamerLimitFallback(parsed);
  if (nerdRes) {
    return {
      ...nerdRes,
      indeterminateForm: form ?? nerdRes.indeterminateForm,
      methodsAttempted: [...attempted, ...nerdRes.methodsAttempted],
    };
  }
  attempted.push('Symbolic CAS Engine');

  // 15. Pole divergence check for simple c/g(x) where g(a) = 0 and c ≠ 0 (especially one-sided!)
  if (parsed.targetKind === 'finite' && parsed.direction !== 'both') {
    const q = extractTopLevelQuotient(parsed.body);
    if (q) {
      const nVal = evalAt(q.num, v, parsed.targetValue);
      const dAt = evalAt(q.den, v, parsed.targetValue);
      if (nVal !== null && Number.isFinite(nVal) && Math.abs(nVal) > 1e-12 && dAt !== null && Math.abs(dAt) < 1e-12) {
        const eps = parsed.direction === 'left' ? -1e-5 : 1e-5;
        const dSide = evalAt(q.den, v, parsed.targetValue + eps);
        if (dSide !== null && Math.abs(dSide) > 0) {
          const pos = (nVal / dSide) > 0;
          const resVal = pos ? makePosInfValue() : makeNegInfValue();
          return {
            value: resVal,
            indeterminateForm: null,
            transformationApplied: null,
            solvingMethod: 'Vertical Asymptote / Sign Analysis',
            methodsAttempted: [...attempted, 'Sign Analysis'],
            steps: [
              {
                step: 1,
                title: 'Detect Vertical Asymptote',
                rule: 'c / 0± = ±∞',
                explanation: `As ${v} → ${parsed.targetDisplay}${directionArrowSuffix(parsed.direction)}, numerator → ${Number(nVal.toPrecision(6))} while denominator → 0${(dSide > 0) ? '⁺' : '⁻'}.`,
                expression: resVal.display,
                latex: `${formatLimitNotationLatex(parsed.body, v, parsed)} = ${resVal.latex}`,
              },
            ],
            concepts: [
              { label: 'One-Sided Limits', category: 'calculus' },
              { label: 'Vertical Asymptotes', category: 'calculus' },
            ],
            warnings: [],
          };
        }
      }
    }
  }

  // 16. Explicit failure — NEVER return indeterminate form as answer!
  const reason = form
    ? `Detected indeterminate form ${displayFormLabel(form)}, but analytical methods (${attempted.join(', ')}) could not prove a closed-form limit.`
    : `Analytical methods (${attempted.join(', ')}) could not determine this limit.`;
  return {
    value: makeCannotDetermineValue(reason),
    indeterminateForm: form,
    transformationApplied: null,
    solvingMethod: 'Unresolved',
    methodsAttempted: attempted,
    steps: [
      {
        step: 1,
        title: form ? `Indeterminate Form Detected: ${displayFormLabel(form)}` : 'Limit Evaluation Failed',
        rule: 'Cannot Determine',
        explanation: reason,
        expression: 'Cannot Determine',
        latex: '\\text{Cannot Determine}',
      },
    ],
    concepts: [{ label: 'Limits & Continuity', category: 'calculus' }],
    warnings: [reason],
  };
}

/**
 * Full public Limit Solver with indeterminate form detection, algebraic transformations,
 * real symbolic L'Hôpital's rule, Taylor series, one-sided limits, exact output,
 * step-by-step derivation, and independent numerical verification.
 */
export function solveLimitDetailed(parsed: ParsedLimitCall): LimitSolveResult {
  const core = solveLimitCore(parsed, 0);
  const numVerif = runNumericalVerification(parsed, core.value);

  let proofStatus: LimitProofStatus;
  if (core.value.status === 'finite') proofStatus = 'exact_analytical';
  else if (core.value.status === 'posInf' || core.value.status === 'negInf') proofStatus = 'diverges';
  else if (core.value.status === 'dne') proofStatus = 'does_not_exist';
  else if (core.value.status === 'undefined') proofStatus = 'undefined';
  else proofStatus = 'cannot_determine';

  const v = parsed.variable;
  const origLimLatex = formatLimitNotationLatex(parsed.body, v, parsed);
  const origLimDisp = formatLimitNotationDisplay(parsed.body, v, parsed.targetDisplay, parsed.direction, parsed.targetKind === 'finite');

  // Re-number & prepend Original Limit header cleanly for transparent Step-by-Step Solver
  const steps: StepItem[] = [
    {
      step: 1,
      title: 'Original Limit',
      rule: core.indeterminateForm ? `Form: ${displayFormLabel(core.indeterminateForm)}` : core.solvingMethod,
      explanation: `Evaluate ${origLimDisp}${core.transformationApplied ? ` · Method: ${core.solvingMethod}` : ''}.`,
      expression: origLimDisp,
      latex: origLimLatex,
    },
    ...core.steps.map((st, idx) => ({ ...st, step: idx + 2 })),
  ];

  // Append exact final answer step
  if (core.value.status === 'finite' || core.value.status === 'posInf' || core.value.status === 'negInf') {
    const decimalPart =
      core.value.status === 'finite' && core.value.numericVal !== undefined && Number.isFinite(core.value.numericVal)
        ? ` (≈ ${Number(core.value.numericVal.toPrecision(7))})`
        : '';
    steps.push({
      step: steps.length + 1,
      title: core.value.status === 'finite' ? 'Final Exact Result' : 'Limit Diverges',
      rule: core.value.isExact ? 'Exact Symbolic' : core.value.status === 'finite' ? 'Simplified Value' : 'Infinite Limit',
      explanation: `${origLimDisp} = ${core.value.display}${decimalPart}. Method: ${core.solvingMethod}.`,
      expression: `${core.value.display}${decimalPart}`,
      latex: `${origLimLatex} = ${core.value.latex}`,
    });
  }

  // Build verification banner string
  const verificationText =
    proofStatus === 'exact_analytical' || proofStatus === 'diverges'
      ? `${core.solvingMethod}${core.indeterminateForm ? ` (resolved ${displayFormLabel(core.indeterminateForm)})` : ''} · ${numVerif.note}`
      : proofStatus === 'does_not_exist'
      ? `Does Not Exist · ${core.value.reason ?? numVerif.note}`
      : proofStatus === 'undefined'
      ? `Undefined in ℝ · ${core.value.reason ?? ''}`
      : `Cannot Determine · ${core.value.reason ?? ''}`;

  return {
    success: proofStatus !== 'cannot_determine',
    value: core.value,
    parsed,
    indeterminateForm: core.indeterminateForm,
    transformationApplied: core.transformationApplied,
    solvingMethod: core.solvingMethod,
    methodsAttempted: core.methodsAttempted,
    proofStatus,
    numericalVerification: numVerif,
    steps,
    concepts: core.concepts,
    warnings: core.warnings,
    verificationText,
    errorMessage: proofStatus === 'cannot_determine' ? core.value.reason : undefined,
  };
}
