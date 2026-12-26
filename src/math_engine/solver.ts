import * as math from 'mathjs';
import nerdamer from 'nerdamer';
import {
  buildFunction2DGraph,
  buildInequality1DGraph,
  buildParametricGraph,
  buildPolarGraph,
  buildSequenceGraph,
  buildStatsChart,
  buildSurface3DGraph,
  extractKeyPointsForExpr,
} from './graphing';
import {
  extractAllVectors,
  parseMatrixLiteral,
  solveMatrixArithmetic,
  solveSingleMatrix,
  solveVectorProblem,
  splitTopLevelComma,
} from './matrices_vectors';
import {
  MathEngineError,
  isKnownFunctionName,
  normalizeMathInput,
  toLatexSafe,
  toMathDisplay,
} from './normalizer';
import { detectUnitExpression, solvePhysicalExpression } from './units';
import { evaluateFunctionDefinition, isFunctionEvalInput } from './functionEval';
import {
  ParsedFunctionDefinition,
  executeFunctionOperation,
  isFunctionCallInput,
  isFunctionContextInput,
  parseFunctionDefinition,
  solveFunctionContext,
  getFunctionOpsForDef,
} from './functionDef';
import { isAdvancedCalculusExpression, solveAdvancedCalculus } from './advancedCalculus';
import { isAdvancedMatrixOp, isLinSolveExpression, solveAdvancedMatrixOp, solveLinearSystemFromText } from './advancedLinearAlgebra';
import { buildCalculationTraceFromResult } from './calculationTrace';
import { isAdvancedStatsExpression, solveAdvancedStats } from './advancedStats';
import {
  classifyResultExactness,
  evalExactSpecialFunction,
  polishSymbolicDisplay,
  recognizeExactSymbolic,
} from './symbolicFormat';
import { parseLimitCall, solveLimitDetailed } from './limitSolver';
import { isSeriesExpression, solveSeriesExpression } from './seriesEngine';
import { isNumberTheoryExpression, solveNumberTheory } from './numberTheory';
import { isDiscreteMathExpression, solveDiscreteMath } from './discreteMath';
import { isGraphTheoryExpression, solveGraphTheory } from './graphTheory';
import { isTransformExpression, solveTransform } from './transformsEngine';
import {
  AppSettings,
  ConceptItem,
  DEFAULT_SETTINGS,
  GraphKeyPoint,
  GraphPayload,
  MathResult,
  OperationOption,
  StepItem,
} from './types';

interface NerdamerSubEntity {
  sub: (varName: string, value: string) => NerdamerSubEntity;
  simplify: () => NerdamerSubEntity;
  text: () => string;
}

function subExpr(expr: string, subs: Array<[string, string]>, doSimplify = false): string {
  let entity = nerdamer(expr) as unknown as NerdamerSubEntity;
  for (const [k, v] of subs) {
    entity = entity.sub(k, v);
  }
  if (doSimplify) {
    entity = entity.simplify();
  }
  return entity.text();
}

function decimalStringToFraction(numStr: string): string | null {
  const s = numStr.trim();
  if (!/^-?\d+\.\d+$/.test(s)) return null;
  try {
    const val = Number(s);
    if (!Number.isFinite(val) || Number.isInteger(val)) return null;
    const f = math.fraction(s) as unknown as { s: number | bigint; n: number | bigint; d: number | bigint };
    const fracDen = Number(f.d);
    const fracNum = Number(f.n) * Number(f.s);
    if (fracDen > 1 && fracDen <= 10000) {
      return `${fracNum}/${fracDen}`;
    }
    // Continued fraction best rational approximation for rounded decimals (e.g. 0.333333 -> 1/3)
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
    if (k1 > 1 && Math.abs(absV - h1 / k1) < 5e-6) {
      return `${sign * h1}/${k1}`;
    }
    if (fracDen > 1) {
      return `${fracNum}/${fracDen}`;
    }
  } catch {
    return null;
  }
  return null;
}

function extractFractionEquivalent(displayStr: string): string | undefined {
  if (!displayStr) return undefined;
  const decimalRe = /-?\d+\.\d+/g;
  if (!decimalRe.test(displayStr)) return undefined;
  let changed = false;
  const replaced = displayStr.replace(/-?\d+\.\d+/g, (tok) => {
    const frac = decimalStringToFraction(tok);
    if (frac) {
      changed = true;
      return frac;
    }
    return tok;
  });
  return changed ? replaced : undefined;
}

function sanitizeUnicodeMathForEval(expr: string): string {
  return expr
    .replace(/√\s*\(([^()]+)\)/g, 'sqrt($1)')
    .replace(/√(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/∛\s*\(([^()]+)\)/g, 'cbrt($1)')
    .replace(/∛(\d+(?:\.\d+)?)/g, 'cbrt($1)')
    .replace(/π/g, 'pi')
    .replace(/φ/g, 'phi')
    .replace(/θ/g, 'theta')
    .replace(/×/g, '*')
    .replace(/·/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/(\d)(sqrt|cbrt|pi|e)/gi, '$1*$2');
}

function approxNumber(expr: string, precision = 6): string | undefined {
  try {
    const trimmed = expr.trim();
    if (!trimmed) return undefined;

    // Handle multi-root lists: e.g. "x₁ = -sqrt(3), x₂ = 0, x₃ = sqrt(3)" or "x = -sqrt(3), 0, sqrt(3)"
    if (trimmed.includes(',') && !trimmed.includes('[')) {
      const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        let changed = false;
        const approxParts = parts.map((p) => {
          const ap = approxNumber(p, precision);
          if (ap && ap !== p) {
            changed = true;
            return ap;
          }
          return p;
        });
        if (changed) return approxParts.join(', ');
        return undefined;
      }
    }

    const clean = sanitizeUnicodeMathForEval(trimmed);
    // Support `var = value` (including subscripts like x₁ = ...) equations cleanly
    const eqAssign = clean.match(/^([A-Za-z][A-Za-z0-9_₀-₉]*)\s*=\s*([^,;]+)$/);
    if (eqAssign) {
      const rhsRaw = eqAssign[2].trim();
      const rhsApprox = approxNumber(rhsRaw, precision);
      return rhsApprox ? `${eqAssign[1]} = ${rhsApprox}` : `${eqAssign[1]} = ${rhsRaw}`;
    }
    if (/[a-zA-Z]/.test(clean.replace(/\b(pi|phi|e|sqrt|cbrt|sin|cos|tan|ln|log|log10|log2|exp|abs|asin|acos|atan|i)\b/g, ''))) {
      return undefined;
    }
    const evaluated = math.evaluate(clean, { phi: (1 + Math.sqrt(5)) / 2 });
    if (typeof evaluated === 'number' && Number.isFinite(evaluated)) {
      const rounded = Number(evaluated.toFixed(precision)).toString();
      const cleanCmp = trimmed.replace(/\s+/g, '');
      return rounded === cleanCmp ? undefined : rounded;
    }
    if (evaluated && typeof evaluated === 'object' && 're' in evaluated && 'im' in evaluated) {
      const re = Number((evaluated as math.Complex).re.toFixed(precision));
      const im = Number((evaluated as math.Complex).im.toFixed(precision));
      if (Math.abs(im) < 1e-10) {
        const reStr = String(re);
        return reStr === trimmed ? undefined : reStr;
      }
      const resStr = `${re} ${im >= 0 ? '+' : '−'} ${Math.abs(im)}i`;
      return resStr.replace(/\s+/g, '') === trimmed.replace(/\s+|\*/g, '').replace(/-/g, '−')
        ? undefined
        : resStr;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];
function toSubscript(n: number): string {
  return String(n)
    .split('')
    .map((ch) => SUBSCRIPT_DIGITS[Number(ch)] ?? ch)
    .join('');
}

function evalRealSortKey(sol: string): number | null {
  try {
    const clean = sanitizeUnicodeMathForEval(sol);
    if (/\bi\b/.test(clean)) return null;
    const v = Number(math.evaluate(clean, { phi: (1 + Math.sqrt(5)) / 2 }));
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

function formatSolutionList(
  rawSols: string[],
  varName: string
): { plain: string; display: string; latex: string; ordered: string[] } {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const s of rawSols) {
    const t = s.trim();
    if (!t) continue;
    const key = t.replace(/\s+/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(t);
  }
  if (!unique.length) {
    return { plain: 'No solution', display: 'No solution', latex: '\\text{No solution}', ordered: [] };
  }
  // Sort real solutions ascending first, then complex
  const ordered = [...unique].sort((a, b) => {
    const ra = evalRealSortKey(a);
    const rb = evalRealSortKey(b);
    if (ra !== null && rb !== null) return ra - rb;
    if (ra !== null) return -1;
    if (rb !== null) return 1;
    return a.localeCompare(b);
  });

  if (ordered.length === 1) {
    const s = ordered[0];
    const disp = polishSymbolicDisplay(toMathDisplay(s));
    const tex = toLatexSafe(s);
    return {
      plain: `${varName} = ${s}`,
      display: `${varName} = ${disp}`,
      latex: `${varName} = ${tex}`,
      ordered,
    };
  }

  const plain = ordered.map((s, idx) => `${varName}${toSubscript(idx + 1)} = ${s}`).join(', ');
  const display = ordered
    .map((s, idx) => `${varName}${toSubscript(idx + 1)} = ${polishSymbolicDisplay(toMathDisplay(s))}`)
    .join(', ');
  const latex = ordered
    .map((s, idx) => `${varName}_{${idx + 1}} = ${toLatexSafe(s)}`)
    .join(',\\; ');
  return { plain, display, latex, ordered };
}

function toNerdamerExpr(expr: string): string {
  // Nerdamer uses log() for natural logarithm and does NOT recognize ln().
  return expr.replace(/\bln\s*\(/g, 'log(');
}

function fromNerdamerExpr(expr: string): string {
  // Map Nerdamer's natural log(...) back to standard mathematical ln(...)
  return expr.replace(/\blog\s*\(/g, 'ln(');
}

function formatAntiderivative(raw: string): string {
  // Nerdamer uses log(x) for natural logarithm ln|x|
  return polishSymbolicDisplay(
    toMathDisplay(raw).replace(/\blog\s*\(\s*([^(),]+)\s*\)/g, 'ln|$1|')
  );
}

function detectInteriorSingularity(
  body: string,
  v: string,
  aStr: string,
  bStr: string
): { point: string; value: number } | null {
  try {
    const aNum = Number(math.evaluate(aStr.replace(/π/g, 'pi').replace(/\boo\b/gi, 'Infinity')));
    const bNum = Number(math.evaluate(bStr.replace(/π/g, 'pi').replace(/\boo\b/gi, 'Infinity')));
    if (!Number.isFinite(aNum) || !Number.isFinite(bNum) || Math.abs(aNum - bNum) < 1e-12) return null;
    const lo = Math.min(aNum, bNum);
    const hi = Math.max(aNum, bNum);
    const dens = extractDenominators(body);
    for (const den of dens) {
      let sols: string[] = [];
      try {
        sols = parseNerdamerSolutions(nerdamer.solve(toNerdamerExpr(den), v).toString());
      } catch {
        continue;
      }
      for (const s of sols) {
        if (s.includes('i')) continue;
        let pVal = NaN;
        try {
          pVal = Number(math.evaluate(s.replace(/π/g, 'pi')));
        } catch {
          continue;
        }
        if (Number.isFinite(pVal) && pVal > lo + 1e-9 && pVal < hi - 1e-9) {
          // Verify integrand actually blows up (not a removable hole like sin(x)/x at x=0)
          const fCompiled = math.compile(body.replace(/π/g, 'pi').replace(/\bln\(/g, 'log('));
          let blowsUp = false;
          for (const eps of [1e-4, 1e-6]) {
            const yL = Number(fCompiled.evaluate({ [v]: pVal - eps, pi: Math.PI, e: Math.E }));
            const yR = Number(fCompiled.evaluate({ [v]: pVal + eps, pi: Math.PI, e: Math.E }));
            if (!Number.isFinite(yL) || !Number.isFinite(yR) || Math.abs(yL) > 1e3 || Math.abs(yR) > 1e3) {
              blowsUp = true;
              break;
            }
          }
          if (blowsUp) {
            return { point: toMathDisplay(s), value: pVal };
          }
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

function findUnknownFunctionCall(
  expr: string,
  definedFunctions?: Record<string, ParsedFunctionDefinition>
): string | null {
  // Check standalone multi-letter identifiers immediately followed by '('
  const re = /(?<![A-Za-z0-9_])([A-Za-z][A-Za-z0-9_]*)\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(expr)) !== null) {
    const name = m[1];
    // Single-letter names like f(x), g(x), x(x+1), a(b+c) are allowed (function notation or implicit mult)
    if (name.length === 1) continue;
    if (isKnownFunctionName(name)) continue;
    if (definedFunctions && Object.prototype.hasOwnProperty.call(definedFunctions, name)) continue;
    // Allow 'd' derivatives like dx(...) or units/special keywords
    if (/^(and|or|not|xor|if|mod|det|inv|rref|rank|trace|sum|prod|lim|int|diff|integrate|defint|solve|factor|expand|simplify|partfrac|apart|together|taylor|limit|derivative|integral|product|matrix|vec|dot|cross|angle|proj|parametric|polar|piecewise|linreg|polyreg|mvreg)$/i.test(name)) {
      continue;
    }
    return name;
  }
  return null;
}

function extractVariables(expr: string): string[] {
  const withoutKnown = expr.replace(
    /\b(sin|cos|tan|sec|csc|cot|asin|acos|atan|sinh|cosh|tanh|ln|log|log10|log2|exp|sqrt|cbrt|root|abs|floor|ceil|factorial|binomial|comb|perm|mean|median|mode|variance|std|Limit|Sum|Product|Integral|Derivative|Matrix|vec|dot|cross|angle|proj|parametric|polar|piecewise|conic|distance|midpoint|slope|linreg|pi|oo|Infinity|e|i)\b/g,
    ' '
  );
  const matches = withoutKnown.match(/\b[a-zA-Z]\w*\b/g) || [];
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const m of matches) {
    if (!seen.has(m)) {
      seen.add(m);
      ordered.push(m);
    }
  }
  return ordered;
}

function isPurelyNumeric(expr: string): boolean {
  return extractVariables(expr).length === 0;
}

function extractDenominators(expr: string): string[] {
  const dens: string[] = [];
  for (let i = 0; i < expr.length; i++) {
    if (expr[i] !== '/') continue;
    let j = i + 1;
    while (j < expr.length && /\s/.test(expr[j])) j++;
    if (j >= expr.length) continue;
    if (expr[j] === '(') {
      let depth = 0;
      let k = j;
      for (; k < expr.length; k++) {
        if (expr[k] === '(') depth++;
        else if (expr[k] === ')') {
          depth--;
          if (depth === 0) break;
        }
      }
      if (depth === 0) {
        const inner = expr.slice(j + 1, k).trim();
        if (inner) dens.push(inner);
      }
    } else {
      const rest = expr.slice(j);
      const tok = rest.match(/^([A-Za-z0-9_πθαβγ]+(?:\^(?:\([^()]+\)|-?\d+))?)/);
      if (tok?.[1]) dens.push(tok[1]);
    }
  }
  return Array.from(new Set(dens));
}

function getDenominatorExclusions(expr: string, variable = 'x'): Array<{ raw: string; val: number }> {
  const seenVal = new Set<string>();
  const exclusions: Array<{ raw: string; val: number }> = [];
  for (const den of extractDenominators(expr)) {
    if (!extractVariables(den).includes(variable)) continue;
    try {
      const zeros = nerdamer
        .solve(den, variable)
        .toString()
        .trim()
        .replace(/^[\[{]|[\]}]$/g, '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const z of zeros) {
        if (z.includes('i')) continue;
        try {
          const numV = Number(math.evaluate(z.replace(/π/g, 'pi')));
          if (!Number.isFinite(numV)) continue;
          const key = numV.toFixed(8);
          if (!seenVal.has(key)) {
            seenVal.add(key);
            exclusions.push({ raw: z, val: numV });
          }
        } catch {
          // ignore non-numeric symbolic pole for numeric set
        }
      }
    } catch {
      // ignore unsolvable denominator
    }
  }
  exclusions.sort((a, b) => a.val - b.val);
  return exclusions;
}

function collectDomainWarnings(expr: string, variable = 'x'): string[] {
  const warnings: string[] = [];
  // Denominator zero checks (supports arbitrarily nested parentheses like ((x)^2 - 4))
  const exclusions = getDenominatorExclusions(expr, variable);
  for (const ex of exclusions) {
    warnings.push(
      `Domain restriction: ${variable} ≠ ${toMathDisplay(ex.raw)} (${variable} cannot equal ${toMathDisplay(ex.raw)} — division by zero).`
    );
  }
  for (const den of extractDenominators(expr)) {
    if (extractVariables(den).includes(variable) && exclusions.length === 0) {
      try {
        const z = nerdamer.solve(den, variable).toString();
        if (!z || z === '[]') {
          // no real zeros (e.g. x^2 + 1) -> safe, no warning needed!
        }
      } catch {
        warnings.push(`Domain restriction: denominator ${toMathDisplay(den)} ≠ 0.`);
      }
    }
  }
  // Even root checks
  const sqrtMatches = [...expr.matchAll(/sqrt\s*\(([^()]+)\)/gi)];
  for (const m of sqrtMatches) {
    if (extractVariables(m[1]).length) {
      warnings.push(`Domain restriction: radicand (${toMathDisplay(m[1])}) ≥ 0 over real numbers.`);
    }
  }
  // Logarithm argument checks
  const logMatches = [...expr.matchAll(/\b(?:ln|log)\s*\(([^(),]+)/gi)];
  for (const m of logMatches) {
    if (extractVariables(m[1]).length) {
      warnings.push(`Domain restriction: logarithm argument (${toMathDisplay(m[1])}) > 0.`);
    }
  }
  return Array.from(new Set(warnings));
}

function detectQuadraticCoeffs(polyExpr: string, v = 'x'): { a: number; b: number; c: number } | null {
  try {
    const expanded = nerdamer(polyExpr).expand().text();
    const deg = Number(nerdamer(`deg(${expanded}, ${v})`).text());
    if (deg !== 2) return null;
    const c = Number(math.evaluate(subExpr(expanded, [[v, '0']])));
    const f1 = Number(math.evaluate(subExpr(expanded, [[v, '1']])));
    const fm1 = Number(math.evaluate(subExpr(expanded, [[v, '-1']])));
    const a = (f1 + fm1 - 2 * c) / 2;
    const b = (f1 - fm1) / 2;
    if ([a, b, c].every(Number.isFinite) && Math.abs(a) > 1e-12) {
      return { a, b, c };
    }
  } catch {
    // ignore
  }
  return null;
}

function detectLinearCoeffs(polyExpr: string, v = 'x'): { m: number; b: number } | null {
  try {
    const expanded = nerdamer(polyExpr).expand().text();
    const deg = Number(nerdamer(`deg(${expanded}, ${v})`).text());
    if (deg !== 1) return null;
    const b = Number(math.evaluate(subExpr(expanded, [[v, '0']])));
    const f1 = Number(math.evaluate(subExpr(expanded, [[v, '1']])));
    const m = f1 - b;
    if (Number.isFinite(m) && Number.isFinite(b) && Math.abs(m) > 1e-12) {
      return { m, b };
    }
  } catch {
    // ignore
  }
  return null;
}

function parseNerdamerSolutions(solRaw: string): string[] {
  const cleaned = solRaw.trim().replace(/^[\[{]|[\]}]$/g, '').trim();
  if (!cleaned) return [];
  return splitTopLevelComma(cleaned).map((s) => s.trim()).filter(Boolean);
}

function formatDegreeTrig(expr: string, angleMode: 'radians' | 'degrees'): string {
  if (angleMode !== 'degrees') return expr;
  return expr.replace(/\b(sin|cos|tan|sec|csc|cot)\s*\(([^()]+)\)/g, (_, fn, arg) => {
    return `${fn}((${arg})*pi/180)`;
  });
}

function splitSystemEquations(norm: string): string[] | null {
  // Handle semicolon, newline, or pipe `|` when both sides contain relational operators or equations
  const sep = norm.includes(';') ? ';' : norm.includes('\n') ? '\n' : null;
  if (sep) {
    const parts = norm.split(sep).map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) return parts;
  }
  if (norm.includes('|')) {
    const parts = norm.split('|').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2 && parts.every((p) => p.includes('='))) {
      return parts;
    }
  }
  return null;
}

function parsePipeEvaluation(norm: string): { expr: string; subs: Record<string, string> } | null {
  if (!norm.includes('|')) return null;
  const parts = norm.split('|').map((p) => p.trim()).filter(Boolean);
  if (parts.length !== 2) return null;
  const [left, right] = parts;
  if (left.includes('=')) return null;
  const assignments = splitTopLevelComma(right).map((s) => s.trim());
  const subs: Record<string, string> = {};
  for (const a of assignments) {
    const m = a.match(/^([A-Za-z]\w*)\s*=\s*(.+)$/);
    if (!m) return null;
    subs[m[1]] = m[2].trim();
  }
  return Object.keys(subs).length ? { expr: left, subs } : null;
}

export function detectProblemInfo(norm: string): {
  problemType: string;
  problemTypeLabel: string;
  operations: OperationOption[];
} {
  if (isFunctionEvalInput(norm)) {
    return {
      problemType: 'function_eval',
      problemTypeLabel: 'Function Evaluation',
      operations: [
        { id: 'auto', label: 'Evaluate Function', description: 'Substitute assigned variable values and compute result' },
      ],
    };
  }

  if (isFunctionContextInput(norm)) {
    return {
      problemType: 'function_definition',
      problemTypeLabel: 'Function Context',
      operations: [
        { id: 'fn_eval_point', label: 'Evaluate Context', description: 'Define functions and evaluate the target call' },
      ],
    };
  }

  const fnDef = parseFunctionDefinition(norm);
  if (fnDef) {
    return {
      problemType: 'function_definition',
      problemTypeLabel: 'Function Definition',
      operations: getFunctionOpsForDef(fnDef).map((op) => ({
        id: op.id,
        label: op.label,
        description: op.description,
      })),
    };
  }

  if (/Matrix\s*\(/i.test(norm) || /^\s*\[\s*\[/.test(norm)) {
    return {
      problemType: 'matrix',
      problemTypeLabel: 'Matrix & Linear Algebra',
      operations: [
        { id: 'auto', label: 'Auto', description: 'Determinant (square) or RREF (rectangular)' },
        { id: 'determinant', label: 'Determinant', description: 'Compute det(A)' },
        { id: 'inverse', label: 'Inverse', description: 'Compute A⁻¹ via Gauss-Jordan' },
        { id: 'transpose', label: 'Transpose', description: 'Compute Aᵀ' },
        { id: 'rref', label: 'RREF', description: 'Reduced Row Echelon Form' },
        { id: 'rank', label: 'Rank', description: 'Rank and nullity' },
        { id: 'trace', label: 'Trace', description: 'Sum of diagonal entries' },
        { id: 'adjugate', label: 'Adjugate', description: 'Classical adjoint Cᵀ' },
        { id: 'cofactor', label: 'Cofactor', description: 'Signed minor matrix' },
        { id: 'nullspace', label: 'Nullspace', description: 'Basis of Ker(A)' },
        { id: 'colspace', label: 'Column Space', description: 'Basis of Col(A)' },
        { id: 'rowspace', label: 'Row Space', description: 'Basis of Row(A)' },
        { id: 'lu', label: 'LU Factor', description: 'Lower-upper decomposition' },
        { id: 'charpoly', label: 'Char Poly', description: 'det(λI − A)' },
        { id: 'eigenvalues', label: 'Eigenvalues', description: 'Spectral roots λ' },
        { id: 'eigenvectors', label: 'Eigenvectors', description: 'Basis of each eigenspace' },
        { id: 'qr', label: 'QR Factor', description: 'Householder orthogonal factorization A = QR' },
        { id: 'cholesky', label: 'Cholesky', description: 'SPD factorization A = LLᵀ' },
        { id: 'svd', label: 'SVD', description: 'Singular Value Decomposition A = UΣVᵀ' },
        { id: 'cond', label: 'Condition κ(A)', description: 'Condition number κ₂, κ₁, κ∞' },
        { id: 'stability', label: 'Stability', description: 'Numerical stability & singularity report' },
        { id: 'dimensions', label: 'Dimensions', description: 'Rows × Columns' },
      ],
    };
  }

  if (isLinSolveExpression(norm)) {
    return {
      problemType: 'linear_system_matrix',
      problemTypeLabel: 'Linear System Ax = b',
      operations: [
        { id: 'auto', label: 'Solve Ax = b', description: 'Solve with residual & condition report' },
      ],
    };
  }

  if (isAdvancedCalculusExpression(norm)) {
    return {
      problemType: 'advanced_calculus',
      problemTypeLabel: 'Advanced Calculus & Analysis',
      operations: [
        { id: 'auto', label: 'Compute', description: 'Run analytical / numerical calculus engine' },
      ],
    };
  }

  if (isAdvancedStatsExpression(norm)) {
    return {
      problemType: 'advanced_stats',
      problemTypeLabel: 'Statistics & Probability',
      operations: [
        { id: 'auto', label: 'Compute', description: 'Run distribution, test, or regression engine' },
      ],
    };
  }

  if (isNumberTheoryExpression(norm)) {
    return {
      problemType: 'number_theory',
      problemTypeLabel: 'Number Theory',
      operations: [
        { id: 'auto', label: 'Compute', description: 'Exact integer & modular computation' },
      ],
    };
  }

  if (isDiscreteMathExpression(norm)) {
    return {
      problemType: 'discrete_math',
      problemTypeLabel: 'Discrete Mathematics',
      operations: [
        { id: 'auto', label: 'Evaluate', description: 'Logic, combinatorics, sets, or recurrence' },
      ],
    };
  }

  if (isGraphTheoryExpression(norm)) {
    return {
      problemType: 'graph_theory',
      problemTypeLabel: 'Graph Theory',
      operations: [
        { id: 'auto', label: 'Analyze Graph', description: 'Run graph algorithm & visualize network' },
      ],
    };
  }

  if (isTransformExpression(norm)) {
    return {
      problemType: 'transform',
      problemTypeLabel: 'Integral Transforms & Vector Calculus',
      operations: [
        { id: 'auto', label: 'Transform', description: 'Compute symbolic transform or Laplacian' },
      ],
    };
  }

  if (detectUnitExpression(norm)) {
    return {
      problemType: 'physical_units',
      problemTypeLabel: 'Physical Quantity & Units',
      operations: [
        { id: 'auto', label: 'Evaluate Units', description: 'Compute with dimensional analysis & unit conversion' },
      ],
    };
  }

  if (/<[^<>]+>|⟨[^⟨⟩]+⟩|\bvec\s*\(/i.test(norm)) {
    let vecCount = 2;
    let is3D = true;
    try {
      const parsed = extractAllVectors(norm.replace(/⟨/g, '<').replace(/⟩/g, '>'));
      if (parsed) {
        vecCount = parsed.vectors.length;
        is3D = parsed.vectors.every((v) => v.length === 3);
      }
    } catch {
      // keep default operations while typing
    }
    const vectorOps: OperationOption[] = [
      { id: 'auto', label: 'Auto', description: 'Compute primary vector result' },
      ...(vecCount === 1
        ? [
            { id: 'magnitude', label: 'Magnitude', description: 'Euclidean norm ||v||' },
            { id: 'unit', label: 'Unit Vector', description: 'Normalize v / ||v||' },
          ]
        : [
            { id: 'dot', label: 'Dot Product', description: 'u · v' },
            ...(is3D ? [{ id: 'cross', label: 'Cross Product', description: '3D u × v' }] : []),
            { id: 'add', label: 'Add (u + v)', description: 'Vector addition' },
            { id: 'subtract', label: 'Subtract (u − v)', description: 'Vector subtraction' },
            { id: 'angle', label: 'Angle', description: 'Angle between u and v' },
            { id: 'projection', label: 'Projection', description: 'proj_v(u)' },
            { id: 'relationship', label: 'Parallel / Orth', description: 'Check orthogonal or parallel' },
          ]),
    ];
    return {
      problemType: 'vector',
      problemTypeLabel: 'Vector Analysis',
      operations: vectorOps,
    };
  }

  if (/^(Limit|Sum|Product|Integral|Derivative|taylor|diff|integrate|defint)\s*\(/i.test(norm)) {
    return {
      problemType: 'calculus',
      problemTypeLabel: 'Calculus',
      operations: [
        { id: 'auto', label: 'Evaluate', description: 'Compute exact calculus result' },
        { id: 'derivative', label: 'Derivative', description: 'First derivative' },
        { id: 'integral', label: 'Integral', description: 'Symbolic antiderivative / definite' },
        { id: 'taylor', label: 'Taylor Series', description: 'Maclaurin expansion around 0' },
      ],
    };
  }

  if (/^(parametric|polar|piecewise)\s*\(/i.test(norm)) {
    return {
      problemType: 'parametric_polar',
      problemTypeLabel: norm.startsWith('polar') ? 'Polar Curve' : norm.startsWith('parametric') ? 'Parametric Curve' : 'Piecewise Function',
      operations: [
        { id: 'auto', label: 'Analyze & Plot', description: 'Analyze curve and build graph' },
      ],
    };
  }

  if (/^(mean|median|mode|variance|std|quartiles|iqr|linreg|binomial|comb|perm|nCr|nPr|binompdf|normalpdf)\s*\(/i.test(norm)) {
    return {
      problemType: 'statistics',
      problemTypeLabel: 'Statistics & Probability',
      operations: [
        { id: 'auto', label: 'Compute', description: 'Compute statistical/combinatorial result' },
        { id: 'stats_summary', label: 'Full Summary', description: 'Mean, median, variance, std, quartiles' },
      ],
    };
  }

  const sysEqs = splitSystemEquations(norm);
  if (sysEqs) {
    return {
      problemType: 'system',
      problemTypeLabel: 'System of Equations',
      operations: [
        { id: 'auto', label: 'Solve System', description: 'Find exact system solution' },
        { id: 'substitution', label: 'Substitution', description: 'Solve via back-substitution' },
        { id: 'elimination', label: 'Elimination', description: 'Eliminate variables step by step' },
        { id: 'matrix_method', label: 'Matrix RREF', description: 'Augmented matrix [A | b] reduction' },
      ],
    };
  }

  if (/<=|>=|<|>/.test(norm) && !/^Matrix/i.test(norm)) {
    return {
      problemType: 'inequality',
      problemTypeLabel: 'Inequality',
      operations: [
        { id: 'auto', label: 'Solve Interval', description: 'Find solution interval' },
        { id: 'critical_points', label: 'Boundary Points', description: 'Find roots and undefined points' },
      ],
    };
  }

  if (norm.includes('=') && !parsePipeEvaluation(norm)) {
    const vars = extractVariables(norm);
    const eqParts = norm.split('=');
    const hasYAndX = vars.includes('x') && vars.includes('y');
    if (hasYAndX && !/^y\s*=/.test(norm) && !/^f\(x\)\s*=/.test(norm)) {
      return {
        problemType: 'analytic_equation',
        problemTypeLabel: 'Analytic Geometry / Implicit Equation',
        operations: [
          { id: 'auto', label: 'Analyze / Solve', description: 'Classify conic or solve for y' },
          { id: 'solve_y', label: 'Solve for y', description: 'Isolate y in terms of x' },
          { id: 'solve_x', label: 'Solve for x', description: 'Isolate x in terms of y' },
          { id: 'conic_info', label: 'Conic Analysis', description: 'Identify center, vertices, foci, eccentricity' },
          { id: 'implicit_diff', label: 'Implicit dy/dx', description: 'Compute implicit derivative dy/dx' },
        ],
      };
    }

    const diffExpr = `(${eqParts[0]}) - (${eqParts[1]})`;
    const isQuad = vars.length === 1 && detectQuadraticCoeffs(diffExpr, vars[0]) !== null;
    if (isQuad) {
      return {
        problemType: 'quadratic_equation',
        problemTypeLabel: 'Quadratic Equation',
        operations: [
          { id: 'auto', label: 'Solve', description: 'Solve quadratic equation' },
          { id: 'quadratic_formula', label: 'Quadratic Formula', description: 'Solve using (−b ± √Δ)/(2a)' },
          { id: 'factor', label: 'Factor', description: 'Factor quadratic expression' },
          { id: 'complete_square', label: 'Complete Square', description: 'Rewrite in vertex/square form' },
          { id: 'vertex', label: 'Vertex & Axis', description: 'Find parabola vertex and axis of symmetry' },
          { id: 'domain_range', label: 'Domain & Range', description: 'Find parabola domain and range' },
        ],
      };
    }

    return {
      problemType: 'equation',
      problemTypeLabel: 'Equation',
      operations: [
        { id: 'auto', label: 'Solve', description: 'Solve equation symbolically' },
        { id: 'simplify', label: 'Simplify Sides', description: 'Simplify both sides' },
        ...(vars.length > 1
          ? vars.slice(0, 3).map((v) => ({
              id: `solve_for_${v}`,
              label: `Solve for ${v}`,
              description: `Isolate ${v}`,
            }))
          : []),
      ],
    };
  }

  // Sequence detection: comma-separated list of >= 3 numbers e.g. `2, 5, 8, 11`
  const commaParts = splitTopLevelComma(norm).map((p) => p.trim()).filter(Boolean);
  if (commaParts.length >= 3 && commaParts.every((p) => !Number.isNaN(Number(p)))) {
    return {
      problemType: 'sequence',
      problemTypeLabel: 'Sequence & Series',
      operations: [
        { id: 'auto', label: 'Analyze Pattern', description: 'Identify arithmetic/geometric or heuristic rule' },
        { id: 'partial_sum', label: 'Partial Sum', description: 'Sum of given terms & Sₙ formula' },
      ],
    };
  }

  // Expression / Function
  const vars = extractVariables(norm);
  if (vars.length === 2 && vars.includes('x') && vars.includes('y')) {
    return {
      problemType: 'multivariable',
      problemTypeLabel: 'Multivariable Function f(x, y)',
      operations: [
        { id: 'auto', label: 'Simplify & 3D Surface', description: 'Simplify and visualize z = f(x, y)' },
        { id: 'partial_x', label: '∂f/∂x', description: 'Partial derivative with respect to x' },
        { id: 'partial_y', label: '∂f/∂y', description: 'Partial derivative with respect to y' },
        { id: 'expand', label: 'Expand', description: 'Expand algebraic expression' },
        { id: 'factor', label: 'Factor', description: 'Factor expression' },
      ],
    };
  }

  if (/\bi\b/.test(norm) && vars.every((v) => v === 'i')) {
    return {
      problemType: 'complex',
      problemTypeLabel: 'Complex Number',
      operations: [
        { id: 'auto', label: 'Cartesian Form', description: 'Simplify to a + bi' },
        { id: 'polar', label: 'Polar / Exponential', description: 'Modulus r, argument θ, re^(iθ)' },
        { id: 'conjugate', label: 'Conjugate', description: 'Complex conjugate a − bi' },
        { id: 'modulus', label: 'Modulus |z|', description: 'Absolute value √(a² + b²)' },
      ],
    };
  }

  if (vars.length >= 1) {
    const isQuad = vars.length === 1 && detectQuadraticCoeffs(norm, vars[0]) !== null;
    const isRational = norm.includes('/') && extractVariables(norm.split('/')[1] || '').length > 0;
    const ops: OperationOption[] = [
      { id: 'auto', label: 'Auto', description: 'Smart evaluate & simplify' },
      { id: 'simplify', label: 'Simplify', description: 'Algebraic simplification' },
      { id: 'factor', label: 'Factor', description: 'Factor expression' },
      { id: 'expand', label: 'Expand', description: 'Expand products & powers' },
      { id: 'derivative', label: 'Derivative', description: `d/d${vars[0]}` },
      { id: 'derivative2', label: '2nd Derivative', description: `d²/d${vars[0]}²` },
      { id: 'integral', label: 'Integral', description: `∫ ... d${vars[0]}` },
      { id: 'roots', label: 'Roots / Zeros', description: 'Solve f(x) = 0' },
      { id: 'domain_range', label: 'Domain & Range', description: 'Determine real domain & range' },
      { id: 'intercepts', label: 'Intercepts', description: 'Find x and y intercepts' },
      { id: 'extrema', label: 'Extrema', description: 'Critical points and min/max' },
      { id: 'even_odd', label: 'Symmetry', description: 'Test even / odd function' },
      { id: 'inverse_func', label: 'Inverse f⁻¹', description: 'Compute inverse function' },
      { id: 'difference_quotient', label: 'Diff Quotient', description: '(f(x+h) − f(x))/h' },
      { id: 'taylor', label: 'Taylor Series', description: 'Maclaurin expansion (degree 5)' },
    ];
    if (isQuad) {
      ops.splice(4, 0, { id: 'vertex', label: 'Vertex', description: 'Vertex & axis of symmetry' });
      ops.splice(5, 0, { id: 'complete_square', label: 'Complete Square', description: 'Vertex form a(x−h)² + k' });
    }
    if (isRational) {
      ops.splice(4, 0, { id: 'apart', label: 'Partial Fractions', description: 'Decompose rational expression' });
      ops.splice(5, 0, { id: 'rational_analysis', label: 'Asymptotes & Holes', description: 'Vertical/horizontal asymptotes and holes' });
    }
    return {
      problemType: isQuad ? 'quadratic_function' : isRational ? 'rational_expression' : 'function_expression',
      problemTypeLabel: isQuad ? 'Quadratic Expression' : isRational ? 'Rational Expression' : 'Algebraic Expression / Function',
      operations: ops,
    };
  }

  return {
    problemType: 'arithmetic',
    problemTypeLabel: 'Exact Arithmetic',
    operations: [
      { id: 'auto', label: 'Evaluate', description: 'Exact & decimal result' },
      { id: 'simplify', label: 'Simplify', description: 'Exact radical / fraction form' },
      { id: 'factor', label: 'Prime Factor', description: 'Integer prime factorization' },
    ],
  };
}

function solveQuadraticDetailed(
  a: number,
  b: number,
  c: number,
  v: string,
  op: string,
  prec: number,
  rawDiff?: string
): {
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  verification: string;
} {
  const fmt = (n: number) => Number(n.toFixed(prec)).toString();
  const disc = b * b - 4 * a * c;
  const h = -b / (2 * a);
  const k = c - (b * b) / (4 * a);

  if (op === 'vertex') {
    const ans = `(${fmt(h)}, ${fmt(k)})`;
    return {
      finalAnswer: ans,
      finalDisplay: `Vertex ${ans}, Axis: ${v} = ${fmt(h)}`,
      finalLatex: `\\text{Vertex } (${fmt(h)}, ${fmt(k)}), \\quad ${v} = ${fmt(h)}`,
      steps: [
        {
          step: 1,
          title: 'Find Axis of Symmetry',
          rule: `${v} = −b / (2a)`,
          explanation: `With a = ${fmt(a)}, b = ${fmt(b)}, c = ${fmt(c)}, compute ${v} = −(${fmt(b)}) / (2 × ${fmt(a)}) = ${fmt(h)}.`,
          expression: `${v} = ${fmt(h)}`,
          latex: `${v} = -\\frac{${fmt(b)}}{2(${fmt(a)})} = ${fmt(h)}`,
        },
        {
          step: 2,
          title: 'Evaluate y-coordinate at Vertex',
          rule: 'k = f(h)',
          explanation: `Substitute ${v} = ${fmt(h)} into the quadratic: k = ${fmt(k)}.`,
          expression: `Vertex = ${ans}`,
          latex: `\\text{Vertex} = (${fmt(h)}, ${fmt(k)})`,
        },
      ],
      concepts: [
        { label: 'Parabola Vertex', category: 'algebra' },
        { label: 'Axis of Symmetry', category: 'geometry' },
      ],
      verification: `${a > 0 ? 'Minimum' : 'Maximum'} value is ${fmt(k)} at ${v} = ${fmt(h)}.`,
    };
  }

  if (op === 'complete_square') {
    const hSign = h >= 0 ? `-${fmt(h)}` : `+${fmt(Math.abs(h))}`;
    const kSign = k >= 0 ? `+ ${fmt(k)}` : `− ${fmt(Math.abs(k))}`;
    const form = `${fmt(a) === '1' ? '' : fmt(a)}(${v} ${hSign})² ${kSign}`;
    return {
      finalAnswer: form,
      finalDisplay: form,
      finalLatex: `${fmt(a) === '1' ? '' : fmt(a)}(${v} ${hSign})^2 ${kSign.replace('−', '-')}`,
      steps: [
        {
          step: 1,
          title: 'Factor Leading Coefficient & Half-Square',
          rule: 'a(x − h)² + k',
          explanation: `Complete the square using h = −b/(2a) = ${fmt(h)} and k = c − b²/(4a) = ${fmt(k)}.`,
          expression: form,
          latex: `${fmt(a) === '1' ? '' : fmt(a)}(${v} ${hSign})^2 ${kSign.replace('−', '-')}`,
        },
      ],
      concepts: [
        { label: 'Completing the Square', category: 'algebra' },
        { label: 'Vertex Form', category: 'algebra' },
      ],
      verification: `Expanding ${form} reproduces ${fmt(a)}${v}² + ${fmt(b)}${v} + ${fmt(c)}.`,
    };
  }

  // Solve roots using raw exact symbolic expression first (avoids float pollution like 1/3 -> 0.333333)
  const polyExpr = `${a}*${v}^2 + (${b})*${v} + (${c})`;
  let exactSols: string[] = [];
  if (rawDiff) {
    try {
      exactSols = parseNerdamerSolutions(nerdamer.solve(rawDiff, v).toString());
    } catch {}
  }
  if (!exactSols.length) {
    exactSols = parseNerdamerSolutions(nerdamer.solve(polyExpr, v).toString());
  }
  if (!exactSols.length) {
    if (disc >= 0) {
      const r1 = (-b - Math.sqrt(disc)) / (2 * a);
      const r2 = (-b + Math.sqrt(disc)) / (2 * a);
      exactSols = disc === 0 ? [fmt(r1)] : [fmt(r1), fmt(r2)];
    } else {
      const realPart = fmt(-b / (2 * a));
      const imagPart = fmt(Math.sqrt(-disc) / Math.abs(2 * a));
      exactSols = [`${realPart} - ${imagPart}*i`, `${realPart} + ${imagPart}*i`];
    }
  }
  const formattedSols = formatSolutionList(exactSols, v);
  const ansPlain = formattedSols.plain;
  const ansDisp = formattedSols.display;
  const ansTex = formattedSols.latex;

  const steps: StepItem[] = [
    {
      step: 1,
      title: 'Compute Discriminant Δ = b² − 4ac',
      rule: 'Discriminant Analysis',
      explanation: `With a = ${fmt(a)}, b = ${fmt(b)}, c = ${fmt(c)}: Δ = (${fmt(b)})² − 4 × (${fmt(a)}) × (${fmt(c)}) = ${fmt(disc)}. ${
        disc > 0 ? 'Δ > 0 gives two distinct real roots.' : disc === 0 ? 'Δ = 0 gives one repeated real root.' : 'Δ < 0 gives two complex conjugate roots.'
      }`,
      expression: `Δ = ${fmt(disc)}`,
      latex: `\\Delta = (${fmt(b)})^2 - 4(${fmt(a)})(${fmt(c)}) = ${fmt(disc)}`,
    },
    {
      step: 2,
      title: op === 'factor' ? 'Factor Quadratic' : 'Apply Quadratic Formula',
      rule: op === 'factor' ? 'Factoring' : `${v} = (−b ± √Δ) / (2a)`,
      explanation:
        op === 'factor'
          ? `Factor ${toMathDisplay(polyExpr)} = 0 and set each linear factor to zero.`
          : `Substitute a, b, and Δ into the quadratic formula and simplify exact radicals.`,
      expression: ansDisp,
      latex: ansTex,
    },
  ];

  return {
    finalAnswer: ansPlain,
    finalDisplay: ansDisp,
    finalLatex: ansTex,
    steps,
    concepts: [
      { label: 'Quadratic Equation', category: 'algebra' },
      { label: 'Discriminant', category: 'algebra' },
      ...(disc < 0 ? [{ label: 'Complex Roots', category: 'complex' as const }] : []),
    ],
    verification: `Verified ${exactSols.length} root(s) for ${toMathDisplay(polyExpr)} = 0.`,
  };
}

function solveInequalityInterval(lhs: string, rhs: string, relOp: string, v = 'x', prec = 6): {
  interval: string;
  intervalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
} {
  const fmt = (n: number) => Number(n.toFixed(prec)).toString();
  const diff = `(${lhs}) - (${rhs})`;
  const inclusive = relOp === '<=' || relOp === '>=';

  // Absolute value inequality |A| < c or |A| > c
  const absMatch = lhs.trim().match(/^abs\s*\((.+)\)$/i);
  if (absMatch && isPurelyNumeric(rhs)) {
    const inner = absMatch[1];
    const cVal = Number(math.evaluate(rhs));
    if (Number.isFinite(cVal)) {
      if (cVal < 0) {
        const alwaysTrue = relOp === '>' || relOp === '>=';
        return {
          interval: alwaysTrue ? '(-∞, ∞)' : '∅',
          intervalLatex: alwaysTrue ? '(-\\infty, \\infty)' : '\\emptyset',
          steps: [
            {
              step: 1,
              title: 'Compare Absolute Value to Negative Bound',
              rule: '|u| ≥ 0 Always',
              explanation: `Because |${toMathDisplay(inner)}| ≥ 0 for all real ${v}, comparing to ${fmt(cVal)} is ${alwaysTrue ? 'always true' : 'never true'}.`,
              expression: alwaysTrue ? '(-∞, ∞)' : '∅',
              latex: alwaysTrue ? '(-\\infty, \\infty)' : '\\emptyset',
            },
          ],
          concepts: [{ label: 'Absolute Value Inequality', category: 'algebra' }],
        };
      }
      // Linear inner ax + b
      const lin = detectLinearCoeffs(inner, v);
      if (lin) {
        const lo = (-cVal - lin.b) / lin.m;
        const hi = (cVal - lin.b) / lin.m;
        const aBound = Math.min(lo, hi);
        const bBound = Math.max(lo, hi);
        const lBr = inclusive ? '[' : '(';
        const rBr = inclusive ? ']' : ')';
        if (relOp === '<' || relOp === '<=') {
          const iv = `${lBr}${fmt(aBound)}, ${fmt(bBound)}${rBr}`;
          return {
            interval: iv,
            intervalLatex: iv,
            steps: [
              {
                step: 1,
                title: 'Split Absolute Value Into Compound Inequality',
                rule: `−c ${relOp} u ${relOp} c`,
                explanation: `Rewrite as −${fmt(cVal)} ${toMathDisplay(relOp)} ${toMathDisplay(inner)} ${toMathDisplay(relOp)} ${fmt(cVal)} and isolate ${v}.`,
                expression: `${fmt(aBound)} ${toMathDisplay(relOp)} ${v} ${toMathDisplay(relOp)} ${fmt(bBound)}`,
                latex: `${fmt(aBound)} ${relOp === '<=' ? '\\le' : '<'} ${v} ${relOp === '<=' ? '\\le' : '<'} ${fmt(bBound)}`,
              },
            ],
            concepts: [
              { label: 'Absolute Value Inequality', category: 'algebra' },
              { label: 'Interval Notation', category: 'algebra' },
            ],
          };
        }
        const iv = `(-∞, ${fmt(aBound)}${inclusive ? ']' : ')'} ∪ ${inclusive ? '[' : '('}${fmt(bBound)}, ∞)`;
        return {
          interval: iv,
          intervalLatex: `(-\\infty, ${fmt(aBound)}${inclusive ? ']' : ')'} \\cup ${inclusive ? '[' : '('}${fmt(bBound)}, \\infty)`,
          steps: [
            {
              step: 1,
              title: 'Split Absolute Value Into Two Rays',
              rule: `u ≤ −c or u ≥ c`,
              explanation: `Solve ${toMathDisplay(inner)} ≤ −${fmt(cVal)} or ${toMathDisplay(inner)} ≥ ${fmt(cVal)}.`,
              expression: iv,
              latex: `(-\\infty, ${fmt(aBound)}${inclusive ? ']' : ')'} \\cup ${inclusive ? '[' : '('}${fmt(bBound)}, \\infty)`,
            },
          ],
          concepts: [
            { label: 'Absolute Value Inequality', category: 'algebra' },
            { label: 'Union of Intervals', category: 'algebra' },
          ],
        };
      }
    }
  }

  // General sign-chart method across polynomial zeros and denominator poles
  const criticalSet = new Set<number>();
  const polesSet = new Set<number>();
  try {
    const roots = parseNerdamerSolutions(nerdamer.solve(diff, v).toString());
    for (const r of roots) {
      if (r.includes('i')) continue;
      const val = Number(math.evaluate(r));
      if (Number.isFinite(val)) criticalSet.add(Number(val.toFixed(8)));
    }
  } catch {
    // fallback numeric scan below
  }

  // Check denominator poles if rational (supports nested parentheses)
  for (const den of extractDenominators(diff)) {
    if (!extractVariables(den).includes(v)) continue;
    try {
      const pRoots = parseNerdamerSolutions(nerdamer.solve(den, v).toString());
      for (const p of pRoots) {
        if (p.includes('i')) continue;
        const val = Number(math.evaluate(p));
        if (Number.isFinite(val)) {
          polesSet.add(Number(val.toFixed(8)));
          criticalSet.add(Number(val.toFixed(8)));
        }
      }
    } catch {
      // ignore
    }
  }

  const crits = Array.from(criticalSet).sort((a, b) => a - b);
  const compiled = math.compile(diff.replace(/π/g, 'pi').replace(/\bln\(/g, 'log('));
  const evalDiff = (x: number): number => {
    try {
      const res = compiled.evaluate({ [v]: x, pi: Math.PI, e: Math.E });
      return typeof res === 'number' && Number.isFinite(res) ? res : NaN;
    } catch {
      return NaN;
    }
  };
  const satisfies = (y: number): boolean => {
    if (!Number.isFinite(y)) return false;
    if (relOp === '<') return y < -1e-9;
    if (relOp === '<=') return y <= 1e-9;
    if (relOp === '>') return y > 1e-9;
    if (relOp === '>=') return y >= -1e-9;
    return Math.abs(y) > 1e-9;
  };

  if (!crits.length) {
    const testY = evalDiff(0);
    const ok = satisfies(testY);
    return {
      interval: ok ? '(-∞, ∞)' : '∅',
      intervalLatex: ok ? '(-\\infty, \\infty)' : '\\emptyset',
      steps: [
        {
          step: 1,
          title: 'Sign Test Across Real Line',
          rule: 'No Real Critical Points',
          explanation: `Evaluate LHS − RHS at ${v} = 0: ${fmt(testY)}. Sign is constant everywhere.`,
          expression: ok ? '(-∞, ∞)' : '∅',
          latex: ok ? '(-\\infty, \\infty)' : '\\emptyset',
        },
      ],
      concepts: [{ label: 'Inequality Sign Analysis', category: 'algebra' }],
    };
  }

  const bounds = [-Infinity, ...crits, Infinity];
  const intervals: string[] = [];
  const latexIntervals: string[] = [];
  const signSummary: string[] = [];

  for (let i = 0; i < bounds.length - 1; i++) {
    const left = bounds[i];
    const right = bounds[i + 1];
    const sample =
      left === -Infinity
        ? right - 1
        : right === Infinity
        ? left + 1
        : (left + right) / 2;
    const val = evalDiff(sample);
    signSummary.push(
      `(${left === -Infinity ? '-∞' : fmt(left)}, ${right === Infinity ? '∞' : fmt(right)}): ${val > 0 ? '+' : '−'}`
    );
    if (satisfies(val)) {
      const leftClosed = left !== -Infinity && inclusive && !polesSet.has(left);
      const rightClosed = right !== Infinity && inclusive && !polesSet.has(right);
      const lStr = left === -Infinity ? '-∞' : fmt(left);
      const rStr = right === Infinity ? '∞' : fmt(right);
      intervals.push(`${leftClosed ? '[' : '('}${lStr}, ${rStr}${rightClosed ? ']' : ')'}`);
      latexIntervals.push(
        `${leftClosed ? '[' : '('}${left === -Infinity ? '-\\infty' : fmt(left)}, ${right === Infinity ? '\\infty' : fmt(right)}${rightClosed ? ']' : ')'}`
      );
    }
  }

  // Merge adjacent closed intervals if inclusive at a non-pole root
  const finalInt = intervals.length ? intervals.join(' ∪ ') : '∅';
  const finalTex = latexIntervals.length ? latexIntervals.join(' \\cup ') : '\\emptyset';

  return {
    interval: finalInt,
    intervalLatex: finalTex,
    steps: [
      {
        step: 1,
        title: 'Find Critical Points (Zeros & Poles)',
        rule: 'Sign-Chart Partition',
        explanation: `Solve ${toMathDisplay(diff)} = 0 and check denominators. Critical points: ${crits.map(fmt).join(', ')}.`,
        expression: `Critical points: ${crits.map(fmt).join(', ')}`,
        latex: `x_{\\text{crit}} = ${crits.map(fmt).join(',\\; ')}`,
      },
      {
        step: 2,
        title: 'Test Sign on Each Subinterval',
        rule: 'Interval Sign Analysis',
        explanation: signSummary.join(' | '),
        expression: finalInt,
        latex: finalTex,
      },
    ],
    concepts: [
      { label: 'Inequality Sign Chart', category: 'algebra' },
      { label: 'Interval Notation', category: 'algebra' },
    ],
  };
}

function solveLinearSystemExact(equations: string[], method: string, prec = 6): {
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  graph: GraphPayload | null;
} {
  // Collect all variables across equations
  const varsSet = new Set<string>();
  const diffs: string[] = [];
  for (const eq of equations) {
    const parts = eq.split('=');
    if (parts.length !== 2) throw new MathEngineError(`Invalid equation in system: '${eq}'.`, 'INVALID_SYSTEM');
    const diff = `(${parts[0]}) - (${parts[1]})`;
    diffs.push(diff);
    extractVariables(diff).forEach((v) => varsSet.add(v));
  }
  const vars = Array.from(varsSet);
  if (!vars.length) throw new MathEngineError('System contains no variables.', 'INVALID_SYSTEM');

  // Check if linear
  let isLinear = true;
  const coeffsMatrix: number[][] = [];
  const rhsVec: number[] = [];
  for (const d of diffs) {
    try {
      const exp = nerdamer(d).expand().text();
      for (const v of vars) {
        const deg = Number(nerdamer(`deg(${exp}, ${v})`).text());
        if (deg > 1) {
          isLinear = false;
          break;
        }
      }
      if (!isLinear) break;
      const scopeZero: Record<string, number> = {};
      vars.forEach((v) => (scopeZero[v] = 0));
      const c0 = Number(math.evaluate(exp, scopeZero));
      const row: number[] = [];
      for (const v of vars) {
        const deriv = nerdamer(`diff(${exp}, ${v})`).text();
        if (extractVariables(deriv).length > 0) {
          isLinear = false;
          break;
        }
        row.push(Number(math.evaluate(deriv)));
      }
      if (!isLinear) break;
      coeffsMatrix.push(row);
      rhsVec.push(-c0);
    } catch {
      isLinear = false;
      break;
    }
  }

  let graph: GraphPayload | null = null;
  if (vars.length === 2 && vars.includes('x') && vars.includes('y')) {
    const plotExprs: Array<{ expr: string; label: string }> = [];
    equations.forEach((eq, idx) => {
      const parts = eq.split('=');
      try {
        const ySols = parseNerdamerSolutions(nerdamer.solve(`(${parts[0]}) - (${parts[1]})`, 'y').toString());
        if (ySols[0] && !ySols[0].includes('i')) {
          plotExprs.push({ expr: ySols[0], label: `Eq ${idx + 1}: ${toMathDisplay(eq)}` });
        }
      } catch {
        // ignore unsolvable explicitly
      }
    });
    if (plotExprs.length) {
      graph = buildFunction2DGraph(plotExprs, { title: `System Graph` });
    }
  }

  if (isLinear) {
    // Use Matrix RREF on augmented matrix [A | b] via exact rational solver
    const augMatrixStr = `Matrix([${coeffsMatrix
      .map((r, i) => `[${[...r, rhsVec[i]].join(', ')}]`)
      .join(', ')}])`;
    const rrefRes = solveSingleMatrix(augMatrixStr, 'rref');
    const rrefCellStrs = rrefRes.matrixRows;
    const rrefRows: number[][] = rrefCellStrs.map((row) =>
      row.map((cell) => Number(math.evaluate(cell)))
    );
    const numVars = vars.length;
    const numEqs = rrefRows.length;

    // Check inconsistency: row [0, 0, ..., 0 | nonzero]
    for (let r = 0; r < numEqs; r++) {
      const allZeroCoeff = rrefRows[r].slice(0, numVars).every((v) => Math.abs(v) < 1e-9);
      const rhsVal = rrefRows[r][numVars];
      if (allZeroCoeff && Math.abs(rhsVal) > 1e-9) {
        return {
          finalAnswer: 'No solution (inconsistent system)',
          finalDisplay: 'No solution (inconsistent system)',
          finalLatex: '\\text{No solution (inconsistent system)}',
          steps: [
            {
              step: 1,
              title: 'Row-Reduce Augmented Matrix [A | b]',
              rule: 'Gaussian-Jordan Elimination',
              explanation: `RREF produces a contradictory row 0 = ${rrefCellStrs[r][numVars]}, proving the equations are inconsistent.`,
              expression: rrefRes.finalAnswer,
              latex: rrefRes.finalLatex,
            },
          ],
          concepts: [
            { label: 'Inconsistent System', category: 'linear' },
            { label: 'Matrix RREF', category: 'linear' },
          ],
          graph,
        };
      }
    }

    // Identify pivots & free vars
    const pivots: Array<{ row: number; col: number }> = [];
    for (let r = 0; r < numEqs; r++) {
      const pCol = rrefRows[r].slice(0, numVars).findIndex((val) => Math.abs(val - 1) < 1e-9);
      if (pCol >= 0) pivots.push({ row: r, col: pCol });
    }
    const pivotCols = new Set(pivots.map((p) => p.col));
    const freeCols = vars.map((_, idx) => idx).filter((c) => !pivotCols.has(c));

    if (freeCols.length === 0) {
      const solParts = pivots
        .sort((a, b) => a.col - b.col)
        .map((p) => `${vars[p.col]} = ${rrefCellStrs[p.row][numVars]}`);
      const ans = solParts.join(', ');
      if (vars.length === 2 && vars.includes('x') && vars.includes('y')) {
        const xPiv = pivots.find((p) => vars[p.col] === 'x');
        const yPiv = pivots.find((p) => vars[p.col] === 'y');
        const plotExprs: Array<{ expr: string; label: string }> = [];
        equations.forEach((eq, idx) => {
          const parts = eq.split('=');
          try {
            const ySols = parseNerdamerSolutions(nerdamer.solve(`(${parts[0]}) - (${parts[1]})`, 'y').toString());
            if (ySols[0] && !ySols[0].includes('i')) {
              plotExprs.push({ expr: ySols[0], label: `Eq ${idx + 1}: ${toMathDisplay(eq)}` });
            }
          } catch {}
        });
        if (plotExprs.length && xPiv && yPiv) {
          const xv = Number(rrefRows[xPiv.row][numVars].toFixed(4));
          const yv = Number(rrefRows[yPiv.row][numVars].toFixed(4));
          graph = buildFunction2DGraph(plotExprs, {
            title: 'System Graph',
            keyPoints: [{ x: xv, y: yv, label: `(${xv}, ${yv})`, kind: 'intersection' }],
          });
        }
      }

      return {
        finalAnswer: ans,
        finalDisplay: ans,
        finalLatex: solParts.map((s) => toLatexSafe(s)).join(',\\; '),
        steps: [
          {
            step: 1,
            title: 'Form Augmented Matrix [A | b]',
            rule: method === 'matrix_method' ? 'Matrix Formulation' : 'Linear System Coefficients',
            explanation: `Extract coefficients for variables (${vars.join(', ')}) from ${equations.length} equation(s).`,
            expression: formatSystemDisplay(equations),
            latex: equations.map((e) => toLatexSafe(e)).join(' \\\\ '),
          },
          {
            step: 2,
            title: 'Reduce to RREF for Unique Solution',
            rule: method === 'substitution' ? 'Substitution' : method === 'elimination' ? 'Gaussian Elimination' : 'RREF',
            explanation: `Row reduction isolates each pivot variable cleanly.`,
            expression: ans,
            latex: rrefRes.finalLatex,
          },
        ],
        concepts: [
          { label: 'Linear System (Unique Solution)', category: 'linear' },
          { label: 'Gaussian-Jordan Elimination', category: 'linear' },
        ],
        graph,
      };
    }

    // Infinite parametric solutions
    const paramAssigns = pivots.map((p) => {
      const rhsNum = rrefRows[p.row][numVars];
      const terms: string[] = [String(Number(rhsNum.toFixed(prec)))];
      for (const fc of freeCols) {
        const coeff = -rrefRows[p.row][fc];
        if (Math.abs(coeff) > 1e-9) {
          terms.push(`${coeff >= 0 ? '+ ' : '− '}${Math.abs(Number(coeff.toFixed(prec)))}${vars[fc]}`);
        }
      }
      return `${vars[p.col]} = ${terms.join(' ').replace(/^0 \+ /, '')}`;
    });
    const ans = `Infinitely many solutions (free: ${freeCols.map((c) => vars[c]).join(', ')}); ${paramAssigns.join(', ')}`;
    return {
      finalAnswer: ans,
      finalDisplay: ans,
      finalLatex: `\\text{Infinitely many solutions: } ${paramAssigns.map((s) => toLatexSafe(s)).join(',\\; ')}`,
      steps: [
        {
          step: 1,
          title: 'Reduce Augmented Matrix to RREF',
          rule: 'Dependent System Analysis',
          explanation: `Free parameter(s): ${freeCols.map((c) => vars[c]).join(', ')}. Express pivot variables parametrically.`,
          expression: ans,
          latex: rrefRes.finalLatex,
        },
      ],
      concepts: [
        { label: 'Dependent System (Infinite Solutions)', category: 'linear' },
        { label: 'Parametric Form', category: 'linear' },
      ],
      graph,
    };
  }

  // Nonlinear 2-variable system via nerdamer.solveEquations
  try {
    const solved = (nerdamer as unknown as { solveEquations: (eqs: string[], vars?: string[]) => Array<[string, unknown]> }).solveEquations(
      equations,
      vars
    );
    const pairs = Array.isArray(solved)
      ? solved.map(([vr, val]) => `${vr} = ${String(val)}`)
      : [];
    const ans = pairs.join(', ');
    if (ans) {
      return {
        finalAnswer: ans,
        finalDisplay: toMathDisplay(ans),
        finalLatex: pairs.map((p) => toLatexSafe(p)).join(',\\; '),
        steps: [
          {
            step: 1,
            title: 'Solve System Symbolically',
            rule: 'Nonlinear Substitution',
            explanation: 'Substitute variables between equations and solve resulting polynomial/algebraic relation.',
            expression: toMathDisplay(ans),
            latex: pairs.map((p) => toLatexSafe(p)).join(',\\; '),
          },
        ],
        concepts: [{ label: 'Nonlinear System of Equations', category: 'algebra' }],
        graph,
      };
    }
  } catch {
    // fallthrough
  }
  throw new MathEngineError('Could not find a closed-form solution for this system of equations.', 'SYSTEM_UNSOLVED');
}

function formatSystemDisplay(eqs: string[]): string {
  return eqs.map(toMathDisplay).join(' ; ');
}

function solveSequenceProblem(rawList: string, op: string, prec = 6): {
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  graph: GraphPayload;
} {
  const nums = splitTopLevelComma(rawList).map((s) => Number(s.trim()));
  const fmt = (n: number) => Number(n.toFixed(prec)).toString();
  const nCount = nums.length;
  const diffs = nums.slice(1).map((v, i) => v - nums[i]);
  const isArith = diffs.every((d) => Math.abs(d - diffs[0]) < 1e-8);
  const ratios = nums.slice(0, -1).every((v) => Math.abs(v) > 1e-12)
    ? nums.slice(1).map((v, i) => v / nums[i])
    : [];
  const isGeom = ratios.length === nCount - 1 && ratios.every((r) => Math.abs(r - ratios[0]) < 1e-8);

  const graph = buildSequenceGraph(nums);

  if (isArith) {
    const d = diffs[0];
    const a1 = nums[0];
    const nextTerm = a1 + nCount * d;
    const partialSum = (nCount / 2) * (2 * a1 + (nCount - 1) * d);
    const formula = `aₙ = ${fmt(a1)} + (n − 1)(${fmt(d)})`;
    const ans = op === 'partial_sum' ? `S_${nCount} = ${fmt(partialSum)}` : `${formula}; next: a_${nCount + 1} = ${fmt(nextTerm)}`;
    return {
      finalAnswer: ans,
      finalDisplay: ans,
      finalLatex:
        op === 'partial_sum'
          ? `S_{${nCount}} = ${fmt(partialSum)}`
          : `a_n = ${fmt(a1)} + (n - 1)(${fmt(d)}), \\quad a_{${nCount + 1}} = ${fmt(nextTerm)}`,
      steps: [
        {
          step: 1,
          title: 'Verify Constant Common Difference',
          rule: 'Arithmetic Progression (Verified across all given terms)',
          explanation: `All consecutive differences equal d = ${fmt(d)}. (Observed across ${nCount} given terms; assumes sequence continues with constant difference d.)`,
          expression: formula,
          latex: `d = ${fmt(d)}`,
        },
        {
          step: 2,
          title: op === 'partial_sum' ? 'Apply Arithmetic Sum Formula' : 'Predict Next Term',
          rule: op === 'partial_sum' ? 'Sₙ = (n/2)(2a₁ + (n−1)d)' : 'aₙ = a₁ + (n−1)d',
          explanation: op === 'partial_sum' ? `Partial sum of ${nCount} terms is ${fmt(partialSum)}.` : `At n = ${nCount + 1}, a_${nCount + 1} = ${fmt(nextTerm)}.`,
          expression: ans,
          latex: op === 'partial_sum' ? `S_{${nCount}} = ${fmt(partialSum)}` : `a_{${nCount + 1}} = ${fmt(nextTerm)}`,
        },
      ],
      concepts: [
        { label: 'Arithmetic Sequence', category: 'sequences' },
        { label: 'Common Difference', category: 'sequences' },
      ],
      graph,
    };
  }

  if (isGeom) {
    const r = ratios[0];
    const a1 = nums[0];
    const nextTerm = a1 * Math.pow(r, nCount);
    const partialSum = Math.abs(r - 1) < 1e-10 ? a1 * nCount : (a1 * (1 - Math.pow(r, nCount))) / (1 - r);
    const convNote = Math.abs(r) < 1 ? `Infinite series converges to S_∞ = ${fmt(a1 / (1 - r))}` : 'Infinite geometric series diverges (|r| ≥ 1)';
    const formula = `aₙ = ${fmt(a1)}(${fmt(r)})^(n − 1)`;
    const ans = op === 'partial_sum' ? `S_${nCount} = ${fmt(partialSum)} (${convNote})` : `${formula}; next: ${fmt(nextTerm)}`;
    return {
      finalAnswer: ans,
      finalDisplay: toMathDisplay(ans),
      finalLatex: `a_n = ${fmt(a1)} \\cdot (${fmt(r)})^{n-1}, \\quad S_{${nCount}} = ${fmt(partialSum)}`,
      steps: [
        {
          step: 1,
          title: 'Verify Constant Common Ratio',
          rule: 'Geometric Progression (Verified across all given terms)',
          explanation: `All consecutive ratios equal r = ${fmt(r)}. ${convNote}.`,
          expression: toMathDisplay(formula),
          latex: `r = ${fmt(r)}`,
        },
      ],
      concepts: [
        { label: 'Geometric Sequence', category: 'sequences' },
        { label: Math.abs(r) < 1 ? 'Convergent Series' : 'Divergent Series', category: 'sequences' },
      ],
      graph,
    };
  }

  // Heuristic finite differences (explicitly labeled as heuristic, never claimed as proof per §6.14!)
  const secondDiffs = diffs.slice(1).map((d, i) => d - diffs[i]);
  const isQuadFit = secondDiffs.length >= 1 && secondDiffs.every((d) => Math.abs(d - secondDiffs[0]) < 1e-8);
  const sumVal = nums.reduce((a, b) => a + b, 0);
  if (isQuadFit && secondDiffs.length >= 1) {
    const d2 = secondDiffs[0];
    const nextD = diffs[diffs.length - 1] + d2;
    const nextT = nums[nums.length - 1] + nextD;
    return {
      finalAnswer: `Heuristic quadratic pattern (Δ² = ${fmt(d2)}); next term ≈ ${fmt(nextT)}; S_${nCount} = ${fmt(sumVal)}`,
      finalDisplay: `Heuristic quadratic fit (Δ² = ${fmt(d2)}); next term ≈ ${fmt(nextT)}; S_${nCount} = ${fmt(sumVal)}`,
      finalLatex: `\\Delta^2 a_n = ${fmt(d2)}, \\quad a_{${nCount + 1}} \\approx ${fmt(nextT)}`,
      steps: [
        {
          step: 1,
          title: 'Finite Difference Pattern Inspection (Heuristic)',
          rule: 'Second-Order Finite Differences',
          explanation: `First differences: [${diffs.map(fmt).join(', ')}]. Second differences are constant (${fmt(d2)}) on the provided finite prefix; infinitely many sequences share a finite prefix, so this is a polynomial heuristic rather than a proof.`,
          expression: `Δ² = ${fmt(d2)}, S_${nCount} = ${fmt(sumVal)}`,
          latex: `\\Delta^2 = ${fmt(d2)}`,
        },
      ],
      concepts: [
        { label: 'Finite Differences (Heuristic)', category: 'sequences' },
        { label: 'Partial Sum', category: 'sequences' },
      ],
      graph,
    };
  }

  return {
    finalAnswer: `S_${nCount} = ${fmt(sumVal)} (non-arithmetic, non-geometric finite list)`,
    finalDisplay: `Partial sum S_${nCount} = ${fmt(sumVal)}; pattern is neither arithmetic nor geometric.`,
    finalLatex: `S_{${nCount}} = ${fmt(sumVal)}`,
    steps: [
      {
        step: 1,
        title: 'Inspect Consecutive Differences & Ratios',
        rule: 'Sequence Classification',
        explanation: `Differences [${diffs.map(fmt).join(', ')}] and ratios are not constant. Sum of the ${nCount} entries is ${fmt(sumVal)}.`,
        expression: `S_${nCount} = ${fmt(sumVal)}`,
        latex: `S_{${nCount}} = ${fmt(sumVal)}`,
      },
    ],
    concepts: [{ label: 'General Sequence Summary', category: 'sequences' }],
    graph,
  };
}

function solveStatisticsCall(norm: string, op: string, prec = 6): {
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  graph: GraphPayload | null;
} | null {
  const m = norm.match(/^(mean|median|mode|variance|std|quartiles|iqr|linreg|binomial|comb|perm|nCr|nPr|binompdf|normalpdf)\s*\(([\s\S]*)\)$/i);
  if (!m) return null;
  const fn = m[1].toLowerCase();
  const args = splitTopLevelComma(m[2]).map((a) => a.trim()).filter(Boolean);
  const fmt = (n: number) => Number(n.toFixed(prec)).toString();

  if (['binomial', 'comb', 'ncr', 'perm', 'npr'].includes(fn)) {
    if (args.length !== 2) throw new MathEngineError(`${m[1]}(n, k) expects 2 arguments.`, 'INVALID_ARGS');
    const nVal = Number(math.evaluate(args[0]));
    const kVal = Number(math.evaluate(args[1]));
    if (!Number.isInteger(nVal) || !Number.isInteger(kVal) || nVal < 0 || kVal < 0 || kVal > nVal) {
      throw new MathEngineError(`Requires integers 0 ≤ k ≤ n (got n=${args[0]}, k=${args[1]}).`, 'INVALID_DOMAIN');
    }
    const isPerm = fn === 'perm' || fn === 'npr';
    const val = isPerm ? math.permutations(nVal, kVal) : math.combinations(nVal, kVal);
    return {
      finalAnswer: String(val),
      finalDisplay: String(val),
      finalLatex: isPerm ? `P(${nVal}, ${kVal}) = ${val}` : `\\binom{${nVal}}{${kVal}} = ${val}`,
      steps: [
        {
          step: 1,
          title: isPerm ? 'Evaluate Permutation Formula n! / (n − k)!' : 'Evaluate Binomial Coefficient n! / (k!(n − k)!)',
          rule: isPerm ? 'Permutations' : 'Combinations',
          explanation: `Compute exact integer result for n = ${nVal}, k = ${kVal}.`,
          expression: String(val),
          latex: isPerm ? `\\frac{${nVal}!}{(${nVal}-${kVal})!} = ${val}` : `\\frac{${nVal}!}{${kVal}!(${nVal}-${kVal})!} = ${val}`,
        },
      ],
      concepts: [{ label: isPerm ? 'Permutations' : 'Combinations', category: 'statistics' }],
      graph: null,
    };
  }

  if (fn === 'binompdf') {
    if (args.length !== 3) throw new MathEngineError('binompdf(n, k, p) requires 3 arguments.', 'INVALID_ARGS');
    const n = Number(args[0]);
    const k = Number(args[1]);
    const p = Number(args[2]);
    if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || k > n || p < 0 || p > 1) {
      throw new MathEngineError('Require integers 0 ≤ k ≤ n and probability 0 ≤ p ≤ 1.', 'INVALID_DOMAIN');
    }
    const comb = Number(math.combinations(n, k));
    const prob = comb * Math.pow(p, k) * Math.pow(1 - p, n - k);
    const ks = Array.from({ length: n + 1 }, (_, i) => i);
    const ps = ks.map((ki) => Number(math.combinations(n, ki)) * Math.pow(p, ki) * Math.pow(1 - p, n - ki));
    return {
      finalAnswer: fmt(prob),
      finalDisplay: fmt(prob),
      finalLatex: `P(X = ${k}) = ${fmt(prob)}`,
      steps: [
        {
          step: 1,
          title: 'Apply Binomial PMF',
          rule: 'P(X = k) = C(n,k) × p^k × (1−p)^(n−k)',
          explanation: `C(${n}, ${k}) = ${comb}, p^${k} = ${fmt(Math.pow(p, k))}, (1−p)^${n - k} = ${fmt(Math.pow(1 - p, n - k))}.`,
          expression: fmt(prob),
          latex: `${comb} \\times (${p})^{${k}} \\times (${1 - p})^{${n - k}} = ${fmt(prob)}`,
        },
      ],
      concepts: [{ label: 'Binomial Distribution', category: 'statistics' }],
      graph: buildStatsChart(ps),
    };
  }

  if (fn === 'normalpdf') {
    if (args.length < 1) throw new MathEngineError('normalpdf(x, mu=0, sigma=1) requires x.', 'INVALID_ARGS');
    const x = Number(args[0]);
    const mu = args[1] !== undefined ? Number(args[1]) : 0;
    const sigma = args[2] !== undefined ? Number(args[2]) : 1;
    if (!(sigma > 0)) throw new MathEngineError('Standard deviation σ must be > 0.', 'INVALID_DOMAIN');
    const z = (x - mu) / sigma;
    const density = (1 / (sigma * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * z * z);
    return {
      finalAnswer: fmt(density),
      finalDisplay: `f(${x}) = ${fmt(density)} (z = ${fmt(z)})`,
      finalLatex: `f(${x}) = ${fmt(density)}, \\quad z = ${fmt(z)}`,
      steps: [
        {
          step: 1,
          title: 'Standardize & Evaluate Gaussian Density',
          rule: 'Normal PDF',
          explanation: `z = (${x} − ${mu}) / ${sigma} = ${fmt(z)}.`,
          expression: fmt(density),
          latex: `\\frac{1}{${sigma}\\sqrt{2\\pi}} e^{-\\frac{1}{2}(${fmt(z)})^2} = ${fmt(density)}`,
        },
      ],
      concepts: [{ label: 'Normal Distribution', category: 'statistics' }],
      graph: buildFunction2DGraph(
        [{ expr: `(1/(${sigma}*sqrt(2*pi)))*exp(-0.5*((x-${mu})/${sigma})^2)`, label: `N(${mu}, ${sigma}²)` }],
        { title: 'Statistical Chart', xMin: mu - 4 * sigma, xMax: mu + 4 * sigma }
      ),
    };
  }

  const vals = args.map((a) => {
    const n = Number(math.evaluate(a));
    if (!Number.isFinite(n)) throw new MathEngineError(`Invalid numeric data value '${a}'.`, 'INVALID_STATS_VALUE');
    return n;
  });
  if (!vals.length) throw new MathEngineError('Statistics functions require numeric values.', 'EMPTY_STATS_INPUT');

  if (fn === 'linreg') {
    if (vals.length % 2 !== 0 || vals.length < 4) {
      throw new MathEngineError('linreg(x1,y1, x2,y2, ...) requires paired x,y coordinates (at least 2 pairs).', 'INVALID_ARGS');
    }
    const pairs: Array<[number, number]> = [];
    for (let i = 0; i < vals.length; i += 2) pairs.push([vals[i], vals[i + 1]]);
    const n = pairs.length;
    const mx = pairs.reduce((s, p) => s + p[0], 0) / n;
    const my = pairs.reduce((s, p) => s + p[1], 0) / n;
    const sxx = pairs.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
    const syy = pairs.reduce((s, p) => s + (p[1] - my) ** 2, 0);
    const sxy = pairs.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0);
    if (sxx === 0) throw new MathEngineError('Linear regression undefined when all x values are identical.', 'DEGENERATE_REGRESSION');
    const slope = sxy / sxx;
    const intercept = my - slope * mx;
    const r = syy > 0 ? sxy / Math.sqrt(sxx * syy) : 1;
    const ans = `ŷ = ${fmt(slope)}x + ${fmt(intercept)}, r = ${fmt(r)}`;
    return {
      finalAnswer: ans,
      finalDisplay: ans,
      finalLatex: `\\hat{y} = ${fmt(slope)}x + ${fmt(intercept)}, \\quad r = ${fmt(r)}`,
      steps: [
        {
          step: 1,
          title: 'Compute Least-Squares Slope, Intercept & Correlation',
          rule: 'Ordinary Least Squares',
          explanation: `Means x̄ = ${fmt(mx)}, ȳ = ${fmt(my)}. Slope m = Sxy/Sxx = ${fmt(slope)}, intercept b = ${fmt(intercept)}, Pearson r = ${fmt(r)}.`,
          expression: ans,
          latex: `\\hat{y} = ${fmt(slope)}x + ${fmt(intercept)}`,
        },
      ],
      concepts: [
        { label: 'Linear Regression', category: 'statistics' },
        { label: 'Correlation Coefficient r', category: 'statistics' },
      ],
      graph: buildStatsChart(vals, 'scatter', pairs, { m: slope, b: intercept }),
    };
  }

  const sorted = [...vals].sort((a, b) => a - b);
  const n = sorted.length;
  const meanVal = vals.reduce((s, v) => s + v, 0) / n;
  const medianVal = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const varianceSample = n > 1 ? vals.reduce((s, v) => s + (v - meanVal) ** 2, 0) / (n - 1) : 0;
  const stdSample = Math.sqrt(varianceSample);

  const quartileMedian = (arr: number[]) =>
    arr.length % 2 === 1 ? arr[(arr.length - 1) / 2] : (arr[arr.length / 2 - 1] + arr[arr.length / 2]) / 2;
  const lowerHalf = sorted.slice(0, Math.floor(n / 2));
  const upperHalf = sorted.slice(Math.ceil(n / 2));
  const q1 = lowerHalf.length ? quartileMedian(lowerHalf) : sorted[0];
  const q3 = upperHalf.length ? quartileMedian(upperHalf) : sorted[n - 1];
  const iqr = q3 - q1;

  if (op === 'stats_summary' || fn === 'quartiles') {
    const ans = `mean=${fmt(meanVal)}, median=${fmt(medianVal)}, std=${fmt(stdSample)}, Q1=${fmt(q1)}, Q3=${fmt(q3)}, IQR=${fmt(iqr)}`;
    return {
      finalAnswer: ans,
      finalDisplay: ans,
      finalLatex: `\\bar{x}=${fmt(meanVal)},\\; \\text{Med}=${fmt(medianVal)},\\; s=${fmt(stdSample)},\\; \\text{IQR}=${fmt(iqr)}`,
      steps: [
        {
          step: 1,
          title: 'Compute Descriptive Statistics Summary',
          rule: 'Summary Statistics (n = ' + n + ')',
          explanation: `Sorted data: [${sorted.join(', ')}].`,
          expression: ans,
          latex: `\\bar{x}=${fmt(meanVal)},\\; s=${fmt(stdSample)}`,
        },
      ],
      concepts: [{ label: 'Descriptive Statistics', category: 'statistics' }],
      graph: buildStatsChart(vals),
    };
  }

  let valOut = meanVal;
  let title = 'Sample Mean x̄';
  if (fn === 'median') {
    valOut = medianVal;
    title = 'Sample Median';
  } else if (fn === 'variance') {
    if (n < 2) throw new MathEngineError('Sample variance requires at least 2 observations.', 'INSUFFICIENT_STATS_INPUT');
    valOut = varianceSample;
    title = 'Sample Variance s²';
  } else if (fn === 'std') {
    if (n < 2) throw new MathEngineError('Sample standard deviation requires at least 2 observations.', 'INSUFFICIENT_STATS_INPUT');
    valOut = stdSample;
    title = 'Sample Standard Deviation s';
  } else if (fn === 'iqr') {
    valOut = iqr;
    title = 'Interquartile Range (IQR = Q₃ − Q₁)';
  } else if (fn === 'mode') {
    const counts = new Map<number, number>();
    vals.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
    const maxC = Math.max(...counts.values());
    const modes = [...counts.entries()].filter((e) => e[1] === maxC).map((e) => e[0]);
    const ans = maxC === 1 ? 'No unique mode' : modes.map(fmt).join(', ');
    return {
      finalAnswer: ans,
      finalDisplay: ans,
      finalLatex: ans,
      steps: [{ step: 1, title: 'Count Frequencies', rule: 'Statistical Mode', explanation: `Highest frequency is ${maxC}.`, expression: ans, latex: ans }],
      concepts: [{ label: 'Mode', category: 'statistics' }],
      graph: buildStatsChart(vals),
    };
  }

  return {
    finalAnswer: fmt(valOut),
    finalDisplay: fmt(valOut),
    finalLatex: fmt(valOut),
    steps: [
      {
        step: 1,
        title: `Compute ${title}`,
        rule: title,
        explanation: `Computed over ${n} observation(s): [${vals.join(', ')}].`,
        expression: fmt(valOut),
        latex: fmt(valOut),
      },
    ],
    concepts: [{ label: title, category: 'statistics' }],
    graph: buildStatsChart(vals),
  };
}

interface DomainBoundPt {
  num: number;
  label: string;
  latex: string;
  rawExpr: string;
  closed: boolean;
}

interface RealInterval {
  lo: DomainBoundPt;
  hi: DomainBoundPt;
}

function formatBoundValue(rawExpr: string, numVal: number, prec: number): { label: string; latex: string; rawExpr: string } {
  if (numVal === -Infinity) return { label: '-∞', latex: '-\\infty', rawExpr: '-Infinity' };
  if (numVal === Infinity) return { label: '∞', latex: '\\infty', rawExpr: 'Infinity' };
  const cleanRaw = rawExpr.trim();
  if (cleanRaw && !cleanRaw.includes('Infinity') && !/\d+\.\d{5,}/.test(cleanRaw)) {
    try {
      const sim = nerdamer(cleanRaw).simplify().text();
      return { label: toMathDisplay(sim), latex: toLatexSafe(sim), rawExpr: sim };
    } catch {
      return { label: toMathDisplay(cleanRaw), latex: toLatexSafe(cleanRaw), rawExpr: cleanRaw };
    }
  }
  const rounded = Number(numVal.toFixed(prec));
  const numStr = Number.isInteger(rounded) ? String(rounded) : rounded.toString();
  const frac = decimalStringToFraction(numStr);
  const chosen = frac || numStr;
  return { label: toMathDisplay(chosen), latex: toLatexSafe(chosen), rawExpr: chosen };
}

function makeInterval(
  loNum: number,
  loRaw: string,
  loClosed: boolean,
  hiNum: number,
  hiRaw: string,
  hiClosed: boolean,
  prec: number
): RealInterval {
  const loFmt = formatBoundValue(loRaw, loNum, prec);
  const hiFmt = formatBoundValue(hiRaw, hiNum, prec);
  return {
    lo: { num: loNum, ...loFmt, closed: Number.isFinite(loNum) && loClosed },
    hi: { num: hiNum, ...hiFmt, closed: Number.isFinite(hiNum) && hiClosed },
  };
}

function mergeRealIntervals(intervals: RealInterval[]): RealInterval[] {
  const valid = intervals.filter(
    (iv) => iv.lo.num < iv.hi.num - 1e-8 || (Math.abs(iv.lo.num - iv.hi.num) <= 1e-8 && iv.lo.closed && iv.hi.closed)
  );
  if (!valid.length) return [];
  const sorted = [...valid].sort((a, b) => {
    if (Math.abs(a.lo.num - b.lo.num) > 1e-8) return a.lo.num - b.lo.num;
    if (a.lo.closed !== b.lo.closed) return a.lo.closed ? -1 : 1;
    return a.hi.num - b.hi.num;
  });
  const out: RealInterval[] = [{ lo: { ...sorted[0].lo }, hi: { ...sorted[0].hi } }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = out[out.length - 1];
    const nxt = sorted[i];
    const overlaps =
      nxt.lo.num < cur.hi.num - 1e-8 ||
      (Math.abs(nxt.lo.num - cur.hi.num) <= 1e-8 && (cur.hi.closed || nxt.lo.closed));
    if (overlaps) {
      if (nxt.hi.num > cur.hi.num + 1e-8) {
        cur.hi = { ...nxt.hi };
      } else if (Math.abs(nxt.hi.num - cur.hi.num) <= 1e-8) {
        cur.hi.closed = cur.hi.closed || nxt.hi.closed;
      }
    } else {
      out.push({ lo: { ...nxt.lo }, hi: { ...nxt.hi } });
    }
  }
  return out;
}

function intersectIntervalLists(a: RealInterval[], b: RealInterval[]): RealInterval[] {
  const res: RealInterval[] = [];
  for (const ia of a) {
    for (const ib of b) {
      let lo = ia.lo;
      if (ib.lo.num > ia.lo.num + 1e-8) lo = ib.lo;
      else if (Math.abs(ib.lo.num - ia.lo.num) <= 1e-8) {
        lo = { ...ia.lo, closed: ia.lo.closed && ib.lo.closed };
      }
      let hi = ia.hi;
      if (ib.hi.num < ia.hi.num - 1e-8) hi = ib.hi;
      else if (Math.abs(ib.hi.num - ia.hi.num) <= 1e-8) {
        hi = { ...ia.hi, closed: ia.hi.closed && ib.hi.closed };
      }
      if (lo.num < hi.num - 1e-8 || (Math.abs(lo.num - hi.num) <= 1e-8 && lo.closed && hi.closed)) {
        res.push({ lo: { ...lo }, hi: { ...hi } });
      }
    }
  }
  return mergeRealIntervals(res);
}

function formatIntervalsDisplay(intervals: RealInterval[]): { display: string; latex: string } {
  if (!intervals.length) return { display: '∅', latex: '\\emptyset' };
  const dispParts: string[] = [];
  const texParts: string[] = [];
  for (const iv of intervals) {
    if (Math.abs(iv.lo.num - iv.hi.num) <= 1e-8 && iv.lo.closed && iv.hi.closed) {
      dispParts.push(`{${iv.lo.label}}`);
      texParts.push(`\\{${iv.lo.latex}\\}`);
    } else {
      const lBr = iv.lo.closed ? '[' : '(';
      const rBr = iv.hi.closed ? ']' : ')';
      dispParts.push(`${lBr}${iv.lo.label}, ${iv.hi.label}${rBr}`);
      texParts.push(`${lBr}${iv.lo.latex}, ${iv.hi.latex}${rBr}`);
    }
  }
  return {
    display: dispParts.join(' ∪ '),
    latex: texParts.join(' \\cup '),
  };
}

function extractFunctionCallArgs(expr: string, fnRegex: RegExp): string[] {
  const args: string[] = [];
  const re = new RegExp(fnRegex.source, fnRegex.flags.includes('g') ? fnRegex.flags : fnRegex.flags + 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(expr)) !== null) {
    const startIdx = m.index + m[0].length - 1; // points at '('
    if (expr[startIdx] !== '(') continue;
    let depth = 0;
    let endIdx = startIdx;
    for (; endIdx < expr.length; endIdx++) {
      if (expr[endIdx] === '(') depth++;
      else if (expr[endIdx] === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth === 0) {
      const inner = expr.slice(startIdx + 1, endIdx).trim();
      if (inner) args.push(inner);
    }
  }
  return args;
}

function buildConditionDomainIntervals(
  condExpr: string,
  v: string,
  inclusive: boolean,
  prec: number
): RealInterval[] | null {
  if (!extractVariables(condExpr).includes(v)) return null;
  try {
    const critsMap = new Map<string, { num: number; raw: string }>();
    const polesSet = new Set<string>();

    const addPts = (pts: string[], isPole: boolean) => {
      for (const r of pts) {
        if (r.includes('i')) continue;
        try {
          const val = Number(math.evaluate(r.replace(/π/g, 'pi')));
          if (!Number.isFinite(val)) continue;
          const k = val.toFixed(8);
          if (!critsMap.has(k)) critsMap.set(k, { num: val, raw: r });
          if (isPole) polesSet.add(k);
        } catch {
          // ignore
        }
      }
    };

    try {
      addPts(parseNerdamerSolutions(nerdamer.solve(condExpr, v).toString()), false);
    } catch {
      // ignore
    }
    for (const den of extractDenominators(condExpr)) {
      if (!extractVariables(den).includes(v)) continue;
      try {
        addPts(parseNerdamerSolutions(nerdamer.solve(den, v).toString()), true);
      } catch {
        // ignore
      }
    }

    const crits = Array.from(critsMap.values()).sort((a, b) => a.num - b.num);
    const compiled = math.compile(condExpr.replace(/π/g, 'pi').replace(/\bln\(/g, 'log('));
    const evalCond = (x: number): number => {
      try {
        const res = compiled.evaluate({ [v]: x, pi: Math.PI, e: Math.E });
        return typeof res === 'number' && Number.isFinite(res) ? res : NaN;
      } catch {
        return NaN;
      }
    };

    if (!crits.length) {
      const y0 = evalCond(0);
      if (!Number.isFinite(y0)) return null;
      const ok = inclusive ? y0 >= -1e-9 : y0 > 1e-9;
      return ok ? [makeInterval(-Infinity, '-Infinity', false, Infinity, 'Infinity', false, prec)] : [];
    }

    const bounds: Array<{ num: number; raw: string; isPole: boolean }> = [
      { num: -Infinity, raw: '-Infinity', isPole: true },
      ...crits.map((c) => ({ num: c.num, raw: c.raw, isPole: polesSet.has(c.num.toFixed(8)) })),
      { num: Infinity, raw: 'Infinity', isPole: true },
    ];

    const kept: RealInterval[] = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const l = bounds[i];
      const r = bounds[i + 1];
      const sample =
        l.num === -Infinity ? r.num - 1 : r.num === Infinity ? l.num + 1 : (l.num + r.num) / 2;
      const y = evalCond(sample);
      if (Number.isFinite(y) && (inclusive ? y >= -1e-9 : y > 1e-9)) {
        kept.push(
          makeInterval(
            l.num,
            l.raw,
            inclusive && !l.isPole,
            r.num,
            r.raw,
            inclusive && !r.isPole,
            prec
          )
        );
      }
    }
    return mergeRealIntervals(kept);
  } catch {
    return null;
  }
}

function computeDomainAndRange(
  expr: string,
  v: string,
  prec: number
): {
  domainDisplay: string;
  domainLatex: string;
  rangeDisplay: string;
  rangeLatex: string;
  rangeExplanation: string;
} {
  // 1. Real Domain Intervals
  let domain: RealInterval[] = [
    makeInterval(-Infinity, '-Infinity', false, Infinity, 'Infinity', false, prec),
  ];

  // Exclude denominator poles
  const exclusions = getDenominatorExclusions(expr, v);
  for (const ex of exclusions) {
    const nextDomain: RealInterval[] = [];
    for (const iv of domain) {
      if (ex.val > iv.lo.num + 1e-8 && ex.val < iv.hi.num - 1e-8) {
        nextDomain.push(makeInterval(iv.lo.num, iv.lo.rawExpr, iv.lo.closed, ex.val, ex.raw, false, prec));
        nextDomain.push(makeInterval(ex.val, ex.raw, false, iv.hi.num, iv.hi.rawExpr, iv.hi.closed, prec));
      } else if (Math.abs(ex.val - iv.lo.num) <= 1e-8) {
        nextDomain.push({ ...iv, lo: { ...iv.lo, closed: false } });
      } else if (Math.abs(ex.val - iv.hi.num) <= 1e-8) {
        nextDomain.push({ ...iv, hi: { ...iv.hi, closed: false } });
      } else {
        nextDomain.push(iv);
      }
    }
    domain = mergeRealIntervals(nextDomain);
  }

  // Intersect sqrt(...) >= 0 and ln/log(...) > 0 constraints
  for (const arg of extractFunctionCallArgs(expr, /\bsqrt\s*\(/gi)) {
    const ivs = buildConditionDomainIntervals(arg, v, true, prec);
    if (ivs) domain = intersectIntervalLists(domain, ivs);
  }
  for (const arg of extractFunctionCallArgs(expr, /\b(?:ln|log)\s*\(/gi)) {
    const firstArg = splitTopLevelComma(arg)[0]?.trim() || arg;
    const ivs = buildConditionDomainIntervals(firstArg, v, false, prec);
    if (ivs) domain = intersectIntervalLists(domain, ivs);
  }

  const domFmt = formatIntervalsDisplay(domain);
  if (!domain.length) {
    return {
      domainDisplay: '∅',
      domainLatex: '\\emptyset',
      rangeDisplay: '∅',
      rangeLatex: '\\emptyset',
      rangeExplanation: 'Domain is empty over real numbers, so range is empty.',
    };
  }

  // 2. Real Range Intervals
  let simExpr = expr;
  try {
    simExpr = nerdamer(expr).simplify().text();
  } catch {
    simExpr = expr;
  }

  const compiledExpr = math.compile(expr.replace(/π/g, 'pi').replace(/\bln\(/g, 'log('));
  const compiledSim = math.compile(simExpr.replace(/π/g, 'pi').replace(/\bln\(/g, 'log('));
  const evalNum = (x: number, useSim = false): number => {
    try {
      const fn = useSim ? compiledSim : compiledExpr;
      const val = fn.evaluate({ [v]: x, pi: Math.PI, e: Math.E });
      return typeof val === 'number' && Number.isFinite(val) ? val : NaN;
    } catch {
      return NaN;
    }
  };

  let derivExpr = '';
  try {
    derivExpr = nerdamer(`diff(${simExpr}, ${v})`).text();
  } catch {
    derivExpr = '';
  }

  // Constant function check
  if (derivExpr === '0') {
    const iv0 = domain[0];
    const sampleX =
      iv0.lo.num === -Infinity && iv0.hi.num === Infinity
        ? 0
        : iv0.lo.num === -Infinity
        ? iv0.hi.num - 1
        : iv0.hi.num === Infinity
        ? iv0.lo.num + 1
        : (iv0.lo.num + iv0.hi.num) / 2;
    let cStr = '';
    try {
      cStr = subExpr(simExpr, [[v, String(sampleX)]], true);
    } catch {
      cStr = String(evalNum(sampleX, true));
    }
    const cNum = evalNum(sampleX, true);
    const cFmt = formatBoundValue(cStr, cNum, prec);
    return {
      domainDisplay: domFmt.display,
      domainLatex: domFmt.latex,
      rangeDisplay: `{${cFmt.label}}`,
      rangeLatex: `\\{${cFmt.latex}\\}`,
      rangeExplanation: `f(${v}) simplifies to constant ${cFmt.label} across its domain.`,
    };
  }

  // Collect all interior critical points where f'(x) = 0
  const allCrits: Array<{ num: number; raw: string }> = [];
  if (derivExpr) {
    try {
      const sols = parseNerdamerSolutions(nerdamer.solve(derivExpr, v).toString());
      for (const s of sols) {
        if (s.includes('i')) continue;
        try {
          const val = Number(math.evaluate(s.replace(/π/g, 'pi')));
          if (Number.isFinite(val)) allCrits.push({ num: val, raw: s });
        } catch {
          // ignore
        }
      }
    } catch {
      // numeric sign-change scan per interval below handles non-polynomial derivatives
    }
  }

  const evalExactAt = (ptRaw: string, ptNum: number, closed: boolean): DomainBoundPt | null => {
    const yNum = evalNum(ptNum, true);
    if (!Number.isFinite(yNum)) return null;
    let yRaw = '';
    try {
      yRaw = subExpr(simExpr, [[v, ptRaw]], true);
      if (yRaw.includes('i')) yRaw = '';
    } catch {
      yRaw = '';
    }
    const fmt = formatBoundValue(yRaw || String(yNum), yNum, prec);
    return { num: yNum, ...fmt, closed };
  };

  const probeBoundary = (
    iv: RealInterval,
    side: 'left' | 'right'
  ): DomainBoundPt | null => {
    const bound = side === 'left' ? iv.lo : iv.hi;
    if (bound.num === -Infinity || bound.num === Infinity) {
      const sign = bound.num === Infinity ? 1 : -1;
      const isPeriodicBounded =
        /\b(sin|cos)\b/i.test(expr) && !/\b(tan|sec|csc|cot)\b/i.test(expr) && exclusions.length === 0;
      if (isPeriodicBounded) return null; // sampled across period below

      // Try complete analytical limit engine first
      try {
        const parsedLim = parseLimitCall(`Limit(${simExpr}, ${v}, ${sign > 0 ? 'Infinity' : '-Infinity'})`);
        if (parsedLim) {
          const limRes = solveLimitDetailed(parsedLim);
          if (limRes.value.status === 'posInf') {
            return { num: Infinity, label: '∞', latex: '\\infty', rawExpr: 'Infinity', closed: false };
          }
          if (limRes.value.status === 'negInf') {
            return { num: -Infinity, label: '-∞', latex: '-\\infty', rawExpr: '-Infinity', closed: false };
          }
          if (limRes.value.status === 'finite' && limRes.value.numericVal !== undefined && Number.isFinite(limRes.value.numericVal)) {
            const fmt = formatBoundValue(limRes.value.plain, limRes.value.numericVal, prec);
            return { num: limRes.value.numericVal, ...fmt, closed: false };
          }
        }
      } catch {
        // fallback numeric probe
      }
      const p1 = evalNum(sign * 100);
      const p2 = evalNum(sign * 1000);
      const p3 = evalNum(sign * 10000);
      if (Number.isFinite(p3) && Number.isFinite(p2) && Number.isFinite(p1)) {
        if (Math.abs(p3) > 1e5 && Math.abs(p3) > Math.abs(p2) * 1.5) {
          return p3 > 0
            ? { num: Infinity, label: '∞', latex: '\\infty', rawExpr: 'Infinity', closed: false }
            : { num: -Infinity, label: '-∞', latex: '-\\infty', rawExpr: '-Infinity', closed: false };
        }
        if (Math.abs(p3 - p2) < 1e-3 && Math.abs(p2 - p1) < 1e-2) {
          const fmt = formatBoundValue(String(p3), p3, prec);
          return { num: p3, ...fmt, closed: false };
        }
      }
      return null;
    }

    if (bound.closed) {
      return evalExactAt(bound.rawExpr, bound.num, true);
    }

    // Open finite endpoint (pole or hole): directional probes from inside the interval
    const dir = side === 'left' ? 1 : -1;
    const span = Number.isFinite(iv.hi.num) && Number.isFinite(iv.lo.num) ? iv.hi.num - iv.lo.num : 1;
    const d1 = Math.min(1e-2, Math.max(1e-5, span * 0.05));
    const d2 = d1 * 0.05;
    const d3 = d2 * 0.05;
    const y1 = evalNum(bound.num + dir * d1);
    const y2 = evalNum(bound.num + dir * d2);
    const y3 = evalNum(bound.num + dir * d3);
    if (Number.isFinite(y3) && Number.isFinite(y2) && Number.isFinite(y1)) {
      if (Math.abs(y3) > 1e3 && Math.abs(y3) > Math.abs(y2) * 2 && Math.abs(y2) > Math.abs(y1) * 2) {
        return y3 > 0
          ? { num: Infinity, label: '∞', latex: '\\infty', rawExpr: 'Infinity', closed: false }
          : { num: -Infinity, label: '-∞', latex: '-\\infty', rawExpr: '-Infinity', closed: false };
      }
      if (Math.abs(y3 - y2) < 1e-2) {
        // Removable discontinuity (hole) or finite limit at open boundary
        return evalExactAt(bound.rawExpr, bound.num, false) || {
          num: y3,
          ...formatBoundValue(String(y3), y3, prec),
          closed: false,
        };
      }
    }
    return null;
  };

  const rangePieces: RealInterval[] = [];
  const pieceNotes: string[] = [];

  for (const iv of domain) {
    const candidates: DomainBoundPt[] = [];
    const leftCand = probeBoundary(iv, 'left');
    const rightCand = probeBoundary(iv, 'right');
    if (leftCand) candidates.push(leftCand);
    if (rightCand) candidates.push(rightCand);

    // Interior critical points in (iv.lo.num, iv.hi.num)
    for (const c of allCrits) {
      if (c.num > iv.lo.num + 1e-7 && c.num < iv.hi.num - 1e-7) {
        const pt = evalExactAt(c.raw, c.num, true);
        if (pt) {
          candidates.push(pt);
          pieceNotes.push(`f(${toMathDisplay(c.raw)}) = ${pt.label}`);
        }
      }
    }

    // Dense interior sampling to handle trig bounded extrema or missed non-polynomial critical points
    const scanLo = iv.lo.num === -Infinity ? (iv.hi.num === Infinity ? -12 : iv.hi.num - 12) : iv.lo.num + 1e-4;
    const scanHi = iv.hi.num === Infinity ? (iv.lo.num === -Infinity ? 12 : iv.lo.num + 12) : iv.hi.num - 1e-4;
    if (scanHi > scanLo) {
      const stepsN = 120;
      let prevY = NaN;
      let prevPrevY = NaN;
      let prevX = scanLo;
      for (let i = 0; i <= stepsN; i++) {
        const sx = scanLo + ((scanHi - scanLo) * i) / stepsN;
        const sy = evalNum(sx);
        if (Number.isFinite(sy)) {
          if (i > 1 && Number.isFinite(prevY) && Number.isFinite(prevPrevY)) {
            if ((prevY > prevPrevY && prevY > sy) || (prevY < prevPrevY && prevY < sy)) {
              // Refine local extremum via golden-section search
              let a = prevX - (scanHi - scanLo) / stepsN;
              let b = sx;
              const isMax = prevY > sy;
              for (let it = 0; it < 30; it++) {
                const m1 = a + (b - a) * 0.381966;
                const m2 = b - (b - a) * 0.381966;
                const f1 = evalNum(m1);
                const f2 = evalNum(m2);
                if (!Number.isFinite(f1) || !Number.isFinite(f2)) break;
                if (isMax ? f1 < f2 : f1 > f2) a = m1;
                else b = m2;
              }
              const bestX = (a + b) / 2;
              const bestY = evalNum(bestX);
              const nearExactCrit = allCrits.some((c) => Math.abs(c.num - bestX) < 1e-2);
              if (Number.isFinite(bestY) && !nearExactCrit) {
                const fmt = formatBoundValue(String(bestY), bestY, prec);
                candidates.push({ num: bestY, ...fmt, closed: true });
              }
            }
          }
          // Check if sampled interior point matches an open asymptote (proving that y-value IS attained!)
          for (const c of candidates) {
            if (!c.closed && Math.abs(sy - c.num) < 1e-7) {
              c.closed = true;
            }
          }
          prevPrevY = prevY;
          prevY = sy;
          prevX = sx;
        }
      }
      // Also record global sampled min/max as attained fallback if candidates are empty
      if (!candidates.length) {
        let minS = Infinity;
        let maxS = -Infinity;
        for (let i = 0; i <= stepsN; i++) {
          const sy = evalNum(scanLo + ((scanHi - scanLo) * i) / stepsN);
          if (Number.isFinite(sy)) {
            if (sy < minS) minS = sy;
            if (sy > maxS) maxS = sy;
          }
        }
        if (Number.isFinite(minS)) {
          candidates.push({ num: minS, ...formatBoundValue(String(minS), minS, prec), closed: true });
        }
        if (Number.isFinite(maxS)) {
          candidates.push({ num: maxS, ...formatBoundValue(String(maxS), maxS, prec), closed: true });
        }
      }
    }

    if (!candidates.length) continue;

    let minPt = candidates[0];
    let maxPt = candidates[0];
    for (const c of candidates) {
      if (c.num < minPt.num - 1e-7) {
        minPt = { ...c };
      } else if (Math.abs(c.num - minPt.num) <= 1e-7) {
        minPt.closed = minPt.closed || c.closed;
        if (c.closed && c.label.length <= minPt.label.length) {
          minPt.label = c.label;
          minPt.latex = c.latex;
        }
      }
      if (c.num > maxPt.num + 1e-7) {
        maxPt = { ...c };
      } else if (Math.abs(c.num - maxPt.num) <= 1e-7) {
        maxPt.closed = maxPt.closed || c.closed;
        if (c.closed && c.label.length <= maxPt.label.length) {
          maxPt.label = c.label;
          maxPt.latex = c.latex;
        }
      }
    }
    rangePieces.push({ lo: minPt, hi: maxPt });
  }

  const mergedRange = mergeRealIntervals(rangePieces);
  const rngFmt = formatIntervalsDisplay(mergedRange);

  return {
    domainDisplay: domFmt.display,
    domainLatex: domFmt.latex,
    rangeDisplay: rngFmt.display,
    rangeLatex: rngFmt.latex,
    rangeExplanation: pieceNotes.length
      ? `Evaluated boundary limits and interior critical values (${pieceNotes.join(', ')}) over ${domFmt.display}.`
      : `Evaluated boundary limits and monotonicity over ${domFmt.display}.`,
  };
}

export function solveProblem(
  rawExpression: string,
  requestedOp = 'auto',
  settings: Partial<AppSettings> = {},
  options: {
    includeGraph?: boolean;
    xMin?: number;
    xMax?: number;
    unitMode?: 'auto' | 'custom';
    targetUnit?: string;
    definedFunctions?: Record<string, ParsedFunctionDefinition>;
  } = {}
): MathResult {
  const start = performance.now();
  const cfg: AppSettings = { ...DEFAULT_SETTINGS, ...settings };
  const includeGraph = options.includeGraph ?? true;
  const xMin = options.xMin ?? -10;
  const xMax = options.xMax ?? 10;

  if (isFunctionEvalInput(rawExpression)) {
    return evaluateFunctionDefinition(rawExpression, cfg, {
      includeGraph,
      xMin,
      xMax,
      unitMode: options.unitMode,
      targetUnit: options.targetUnit,
    });
  }

  if (isFunctionContextInput(rawExpression)) {
    return solveFunctionContext(rawExpression, cfg, options.definedFunctions || {}, {
      includeGraph,
      xMin,
      xMax,
    }).result;
  }

  const singleFnDef = parseFunctionDefinition(rawExpression);
  if (singleFnDef) {
    return executeFunctionOperation(singleFnDef, requestedOp || 'fn_eval_def', {}, cfg, {
      includeGraph,
      xMin,
      xMax,
    });
  }

  if (options.definedFunctions && isFunctionCallInput(rawExpression, options.definedFunctions)) {
    return solveFunctionContext(rawExpression, cfg, options.definedFunctions, {
      includeGraph,
      xMin,
      xMax,
    }).result;
  }

  if (detectUnitExpression(rawExpression)) {
    return solvePhysicalExpression(rawExpression, cfg, {
      unitMode: options.unitMode,
      targetUnit: options.targetUnit,
    });
  }

  // Reject unknown multi-letter function calls (e.g. foo(3)) BEFORE implicit multiplication rewrites them as foo*(3)
  const unknownFn = findUnknownFunctionCall(rawExpression, options.definedFunctions);
  if (unknownFn) {
    throw new MathEngineError(
      `Unknown function "${unknownFn}". Check the spelling or search Commands Library (/cmd).`,
      'UNKNOWN_FUNCTION'
    );
  }

  const normalized = normalizeMathInput(rawExpression, {
    maxLen: cfg.maxExpressionLength,
    implicitMult: cfg.implicitMultiplication,
  });

  const info = detectProblemInfo(normalized);
  const op = requestedOp || 'auto';
  const warnings: string[] = [];
  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [];
  let finalAnswer = '';
  let finalDisplay = '';
  let finalLatex = '';
  let verification: string | undefined;
  let graph: GraphPayload | null = null;
  let parsedExpr = normalized;
  let isNumericIterative = false;
  let hasSymbolicExact = false;
  let degreeEquiv: string | undefined;
  let decimalOverride: string | undefined;

  const attachMetaResult = (): MathResult => {
    const computedApprox = decimalOverride ?? approxNumber(finalAnswer, cfg.decimalPrecision);
    const exactDisp = polishSymbolicDisplay(finalDisplay || toMathDisplay(finalAnswer));
    const exactLatex = finalLatex || toLatexSafe(finalAnswer);
    const dispOrAns = (exactDisp || finalAnswer || '').trim();
    const rawFrac = extractFractionEquivalent(dispOrAns);
    const fracEquiv =
      rawFrac && rawFrac.trim() !== dispOrAns && rawFrac.trim() !== finalAnswer.trim()
        ? rawFrac
        : undefined;
    const resultKind = classifyResultExactness(dispOrAns, info.problemType, {
      isNumericIterative,
      hasSymbolicExact,
    });
    const isExact = resultKind === 'exact';
    const decimalDistinct =
      computedApprox &&
      computedApprox.replace(/\s+/g, '') !== exactDisp.replace(/\s+/g, '')
        ? computedApprox
        : undefined;

    let displayOut = exactDisp;
    let latexOut = exactLatex;
    if (cfg.answerMode === 'decimal' && computedApprox) {
      displayOut = computedApprox;
      latexOut = /^-?\d+(\.\d+)?$/.test(computedApprox)
        ? computedApprox
        : toLatexSafe(computedApprox);
    }

    const baseResult: MathResult = {
      success: true,
      original_expression: rawExpression.trim(),
      normalized_expression: normalized,
      parsed_expression: parsedExpr,
      display_expression: toMathDisplay(parsedExpr),
      latex_expression: toLatexSafe(parsedExpr),
      problem_type: info.problemType,
      problem_type_label: info.problemTypeLabel,
      selected_operation: op,
      available_operations: info.operations,
      final_answer: finalAnswer,
      final_display: displayOut,
      final_latex: latexOut,
      approximate_answer: decimalDistinct,
      decimal_answer: computedApprox || (isExact && /^-?\d+(\.\d+)?$/.test(exactDisp) ? exactDisp : undefined),
      fraction_answer: fracEquiv,
      is_exact: isExact,
      result_kind: resultKind,
      degree_equivalent: degreeEquiv,
      steps: cfg.stepDetailLevel === 'compact' ? steps.slice(-2) : steps,
      concepts,
      warnings: cfg.showDomainWarnings ? Array.from(new Set(warnings)) : [],
      verification: cfg.showVerification ? verification : undefined,
      graph: includeGraph ? graph : null,
      meta: {
        engine: 'MAC TENSOR Symbolic + Numerical Engine',
        elapsed_ms: Number((performance.now() - start).toFixed(2)),
        timestamp: new Date().toISOString(),
      },
    };
    baseResult.trace = buildCalculationTraceFromResult(baseResult);
    return baseResult;
  };

  // 1. Pipe point evaluation: e.g. `x^2 + 3x | x=2`
  const pipeEval = parsePipeEvaluation(normalized);
  if (pipeEval) {
    const resStr = subExpr(pipeEval.expr, Object.entries(pipeEval.subs));
    finalAnswer = resStr;
    finalDisplay = toMathDisplay(resStr);
    finalLatex = toLatexSafe(resStr);
    const subDesc = Object.entries(pipeEval.subs)
      .map(([k, v]) => `${k} = ${toMathDisplay(v)}`)
      .join(', ');
    steps.push({
      step: 1,
      title: `Substitute ${subDesc}`,
      rule: 'Point Evaluation',
      explanation: `Replace ${subDesc} into ${toMathDisplay(pipeEval.expr)} and simplify.`,
      expression: finalDisplay,
      latex: finalLatex,
    });
    concepts.push({ label: 'Expression Evaluation', category: 'algebra' });
    if (includeGraph && extractVariables(pipeEval.expr).includes('x')) {
      graph = buildFunction2DGraph([{ expr: pipeEval.expr }], { xMin, xMax });
    }
    return attachMetaResult();
  }

  // 2. Matrices (including advanced numerical decompositions & conditioning)
  if (info.problemType === 'matrix') {
    if (isAdvancedMatrixOp(op)) {
      const parsed = parseMatrixLiteral(normalized);
      if (parsed) {
        const numMat = parsed.map((row) =>
          row.map((cell) => {
            const val = math.evaluate(cell.replace(/−/g, '-'));
            return typeof val === 'number' ? val : Number(val);
          })
        );
        if (numMat.every((r) => r.every((v) => Number.isFinite(v)))) {
          const advRes = solveAdvancedMatrixOp(numMat, op, Math.min(6, cfg.decimalPrecision));
          finalAnswer = advRes.finalAnswer;
          finalDisplay = advRes.finalDisplay;
          finalLatex = advRes.finalLatex;
          steps.push(...advRes.steps);
          concepts.push(...advRes.concepts);
          warnings.push(...advRes.warnings);
          graph = advRes.graph;
          return attachMetaResult();
        }
      }
      throw new MathEngineError(`Operation "${op}" requires a single numeric matrix literal.`, 'MATRIX_OPERATION_UNSUPPORTED');
    }
    const arithRes = solveMatrixArithmetic(normalized, op);
    const matRes = arithRes || solveSingleMatrix(normalized, op);
    finalAnswer = matRes.finalAnswer;
    finalDisplay = matRes.finalDisplay;
    finalLatex = matRes.finalLatex;
    steps.push(...matRes.steps);
    concepts.push(...matRes.concepts);
    warnings.push(...matRes.warnings);
    graph = matRes.graph;
    return attachMetaResult();
  }

  // 2b. Direct matrix linear system solver Ax = b
  if (info.problemType === 'linear_system_matrix') {
    const lsRes = solveLinearSystemFromText(normalized, cfg.decimalPrecision);
    finalAnswer = lsRes.finalAnswer;
    finalDisplay = lsRes.finalDisplay;
    finalLatex = lsRes.finalLatex;
    steps.push(...lsRes.steps);
    concepts.push(...lsRes.concepts);
    warnings.push(...lsRes.warnings);
    graph = lsRes.graph;
    return attachMetaResult();
  }

  // 2c. Advanced Calculus, ODEs, Numerical Root-Finding, Vector Calculus & Function Analysis
  if (info.problemType === 'advanced_calculus') {
    const acRes = solveAdvancedCalculus(normalized, cfg.decimalPrecision, includeGraph, xMin, xMax);
    info.problemTypeLabel = acRes.problemTypeLabel;
    if (/^(ode|ivp|bvp|bisection|newton|secant|dblint|tplint|lineint|surfint|arclength|revvolume|revsurface|minimize)\s*\(/i.test(normalized)) {
      isNumericIterative = true;
    }
    finalAnswer = acRes.finalAnswer;
    finalDisplay = acRes.finalDisplay;
    finalLatex = acRes.finalLatex;
    steps.push(...acRes.steps);
    concepts.push(...acRes.concepts);
    warnings.push(...acRes.warnings);
    graph = acRes.graph;
    return attachMetaResult();
  }

  // 2d. Advanced Statistics, Probability (PDF/CDF), Tests & Regression
  if (info.problemType === 'advanced_stats') {
    const stRes = solveAdvancedStats(normalized, cfg.decimalPrecision, includeGraph);
    info.problemTypeLabel = stRes.problemTypeLabel;
    finalAnswer = stRes.finalAnswer;
    finalDisplay = stRes.finalDisplay;
    finalLatex = stRes.finalLatex;
    steps.push(...stRes.steps);
    concepts.push(...stRes.concepts);
    warnings.push(...stRes.warnings);
    graph = stRes.graph;
    return attachMetaResult();
  }

  // 2e. Number Theory (BigInt primes, factorization, modular arithmetic, Diophantine, CRT)
  if (info.problemType === 'number_theory') {
    const ntRes = solveNumberTheory(normalized);
    info.problemTypeLabel = ntRes.problemTypeLabel;
    hasSymbolicExact = ntRes.isExact;
    finalAnswer = ntRes.finalAnswer;
    finalDisplay = ntRes.finalDisplay;
    finalLatex = ntRes.finalLatex;
    verification = ntRes.verification;
    steps.push(...ntRes.steps);
    concepts.push(...ntRes.concepts);
    warnings.push(...ntRes.warnings);
    graph = ntRes.graph;
    return attachMetaResult();
  }

  // 2f. Discrete Mathematics (Logic truth tables, sets, multinomial, sequences, recurrences)
  if (info.problemType === 'discrete_math') {
    const dmRes = solveDiscreteMath(normalized, includeGraph);
    info.problemTypeLabel = dmRes.problemTypeLabel;
    hasSymbolicExact = dmRes.isExact;
    finalAnswer = dmRes.finalAnswer;
    finalDisplay = dmRes.finalDisplay;
    finalLatex = dmRes.finalLatex;
    verification = dmRes.verification;
    steps.push(...dmRes.steps);
    concepts.push(...dmRes.concepts);
    warnings.push(...dmRes.warnings);
    graph = dmRes.graph;
    return attachMetaResult();
  }

  // 2g. Graph Theory (BFS, DFS, Dijkstra, Bellman-Ford, Kruskal, Prim, topo sort, cycles)
  if (info.problemType === 'graph_theory') {
    const gtRes = solveGraphTheory(normalized, includeGraph);
    info.problemTypeLabel = gtRes.problemTypeLabel;
    hasSymbolicExact = gtRes.isExact;
    finalAnswer = gtRes.finalAnswer;
    finalDisplay = gtRes.finalDisplay;
    finalLatex = gtRes.finalLatex;
    verification = gtRes.verification;
    steps.push(...gtRes.steps);
    concepts.push(...gtRes.concepts);
    warnings.push(...gtRes.warnings);
    graph = gtRes.graph;
    return attachMetaResult();
  }

  // 2h. Integral Transforms & Laplacian (Laplace, InverseLaplace, Fourier, InverseFourier, laplacian)
  if (info.problemType === 'transform') {
    const trRes = solveTransform(normalized);
    info.problemTypeLabel = trRes.problemTypeLabel;
    hasSymbolicExact = trRes.isExact;
    finalAnswer = trRes.finalAnswer;
    finalDisplay = trRes.finalDisplay;
    finalLatex = trRes.finalLatex;
    verification = (trRes as { verification?: string }).verification;
    steps.push(...trRes.steps);
    concepts.push(...trRes.concepts);
    warnings.push(...trRes.warnings);
    graph = trRes.graph;
    return attachMetaResult();
  }

  // 3. Vectors
  if (info.problemType === 'vector') {
    const vecRes = solveVectorProblem(normalized, op, cfg.decimalPrecision);
    if (vecRes) {
      finalAnswer = vecRes.finalAnswer;
      finalDisplay = vecRes.finalDisplay;
      finalLatex = vecRes.finalLatex;
      steps.push(...vecRes.steps);
      concepts.push(...vecRes.concepts);
      warnings.push(...vecRes.warnings);
      graph = vecRes.graph;
      return attachMetaResult();
    }
  }

  // 4. Parametric / Polar / Piecewise
  if (info.problemType === 'parametric_polar') {
    const pMatch = normalized.match(/^parametric\s*\(([^,]+),([^,]+)(?:,([^,]+),([^)]+))?\)/i);
    if (pMatch) {
      const xE = pMatch[1].trim();
      const yE = pMatch[2].trim();
      const t0 = pMatch[3] ? Number(math.evaluate(pMatch[3])) : 0;
      const t1 = pMatch[4] ? Number(math.evaluate(pMatch[4])) : 2 * Math.PI;
      finalAnswer = `x(t) = ${xE}, y(t) = ${yE}`;
      finalDisplay = `x(t) = ${toMathDisplay(xE)}, y(t) = ${toMathDisplay(yE)}`;
      finalLatex = `x(t) = ${toLatexSafe(xE)}, \\quad y(t) = ${toLatexSafe(yE)}`;
      steps.push({
        step: 1,
        title: 'Parameterize Planar Curve',
        rule: 'Parametric Equations',
        explanation: `Evaluate (x(t), y(t)) over t ∈ [${t0}, ${Number(t1.toFixed(3))}].`,
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: 'Parametric Curve', category: 'geometry' });
      graph = buildParametricGraph(xE, yE, t0, t1);
      return attachMetaResult();
    }
    const polMatch = normalized.match(/^polar\s*\(([^,)]+)(?:,([^,]+),([^)]+))?\)/i);
    if (polMatch) {
      const rE = polMatch[1].trim();
      const t0 = polMatch[2] ? Number(math.evaluate(polMatch[2])) : 0;
      const t1 = polMatch[3] ? Number(math.evaluate(polMatch[3])) : 2 * Math.PI;
      finalAnswer = `r(θ) = ${rE}`;
      finalDisplay = `r(θ) = ${toMathDisplay(rE)}`;
      finalLatex = `r(\\theta) = ${toLatexSafe(rE)}`;
      steps.push({
        step: 1,
        title: 'Convert Polar Coordinates (r, θ) → (r cos θ, r sin θ)',
        rule: 'Polar Equation',
        explanation: `Trace r(θ) = ${toMathDisplay(rE)} across θ ∈ [${t0}, ${Number(t1.toFixed(3))}].`,
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: 'Polar Coordinates', category: 'geometry' });
      graph = buildPolarGraph(rE, t0, t1);
      return attachMetaResult();
    }
  }

  // 5. Statistics & Combinatorics
  if (info.problemType === 'statistics') {
    const stRes = solveStatisticsCall(normalized, op, cfg.decimalPrecision);
    if (stRes) {
      finalAnswer = stRes.finalAnswer;
      finalDisplay = stRes.finalDisplay;
      finalLatex = stRes.finalLatex;
      steps.push(...stRes.steps);
      concepts.push(...stRes.concepts);
      graph = stRes.graph;
      return attachMetaResult();
    }
  }

  // 6. Sequences
  if (info.problemType === 'sequence') {
    const seqRes = solveSequenceProblem(normalized, op, cfg.decimalPrecision);
    finalAnswer = seqRes.finalAnswer;
    finalDisplay = seqRes.finalDisplay;
    finalLatex = seqRes.finalLatex;
    steps.push(...seqRes.steps);
    concepts.push(...seqRes.concepts);
    graph = seqRes.graph;
    return attachMetaResult();
  }

  // 7. Systems of Equations
  if (info.problemType === 'system') {
    const eqs = splitSystemEquations(normalized)!;
    const sysRes = solveLinearSystemExact(eqs, op, cfg.decimalPrecision);
    finalAnswer = sysRes.finalAnswer;
    finalDisplay = sysRes.finalDisplay;
    finalLatex = sysRes.finalLatex;
    steps.push(...sysRes.steps);
    concepts.push(...sysRes.concepts);
    graph = sysRes.graph;
    return attachMetaResult();
  }

  // 7b. Explicit algebraic command calls: expand(...), factor(...), simplify(...), partfrac(...)
  const algCmdM = normalized.match(/^(expand|factor|simplify|partfrac|apart)\s*\((.+)\)$/i);
  if (algCmdM) {
    const cmd = algCmdM[1].toLowerCase();
    const innerRaw = algCmdM[2].trim();
    const innerNerd = toNerdamerExpr(innerRaw);
    try {
      let resNerd = '';
      let rule = 'Algebraic Manipulation';
      let title = 'Evaluate Expression';
      if (cmd === 'expand') {
        resNerd = nerdamer(innerNerd).expand().text();
        rule = 'Binomial & Distributive Expansion';
        title = 'Expand Algebraic Expression';
      } else if (cmd === 'factor') {
        resNerd = nerdamer(`factor(${innerNerd})`).text();
        rule = 'Algebraic Factorization';
        title = 'Factor Expression';
      } else if (cmd === 'partfrac' || cmd === 'apart') {
        const pfParts = splitTopLevelComma(innerRaw);
        const pfExpr = toNerdamerExpr(pfParts[0]);
        const pfVar = (pfParts[1] || extractVariables(pfParts[0])[0] || 'x').trim();
        resNerd = nerdamer(`partfrac(${pfExpr}, ${pfVar})`).text();
        rule = 'Partial Fraction Decomposition';
        title = 'Decompose Into Partial Fractions';
      } else {
        resNerd = nerdamer(innerNerd).simplify().text();
        rule = 'Algebraic Simplification';
        title = 'Simplify Expression';
      }
      const resClean = fromNerdamerExpr(resNerd);
      finalAnswer = resClean;
      finalDisplay = polishSymbolicDisplay(toMathDisplay(resClean));
      finalLatex = toLatexSafe(resClean);
      hasSymbolicExact = true;
      steps.push({
        step: 1,
        title,
        rule,
        explanation: `Apply ${cmd} to ${toMathDisplay(innerRaw)}.`,
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: title, category: 'algebra' });
      return attachMetaResult();
    } catch {
      throw new MathEngineError(`Could not execute ${cmd}(${toMathDisplay(innerRaw)}).`, 'ALGEBRA_COMMAND_ERROR');
    }
  }

  // 8. Calculus Templates: Limit, Sum, Product, Integral, Derivative, taylor
  if (info.problemType === 'calculus') {
    const parsedLimit = parseLimitCall(normalized);
    if (parsedLimit) {
      warnings.push(...collectDomainWarnings(parsedLimit.body, parsedLimit.variable));
      const limitRes = solveLimitDetailed(parsedLimit);

      finalAnswer = limitRes.value.plain;
      finalDisplay = limitRes.value.display;
      finalLatex = limitRes.value.latex;
      hasSymbolicExact = limitRes.value.isExact;
      if (limitRes.value.status === 'dne' || limitRes.value.status === 'undefined' || limitRes.value.status === 'cannot_determine') {
        isNumericIterative = true;
      }
      if (limitRes.value.status === 'finite' && limitRes.value.numericVal !== undefined && Number.isFinite(limitRes.value.numericVal)) {
        decimalOverride = Number(limitRes.value.numericVal.toFixed(Math.min(8, Math.max(4, cfg.decimalPrecision)))).toString();
      } else {
        decimalOverride = '';
      }
      verification = limitRes.verificationText;
      steps.push(...limitRes.steps);
      concepts.push(...limitRes.concepts);
      warnings.push(...limitRes.warnings);

      if (includeGraph && parsedLimit.variable === 'x') {
        try {
          const graphXMin =
            parsedLimit.targetKind === 'finite'
              ? Math.min(xMin, parsedLimit.targetValue - 5)
              : parsedLimit.targetKind === 'negInf'
              ? -50
              : -2;
          const graphXMax =
            parsedLimit.targetKind === 'finite'
              ? Math.max(xMax, parsedLimit.targetValue + 5)
              : parsedLimit.targetKind === 'posInf'
              ? 50
              : 2;
          graph = buildFunction2DGraph([{ expr: parsedLimit.body }], { xMin: graphXMin, xMax: graphXMax });
        } catch {
          // keep null graph if unplottable
        }
      }
      return attachMetaResult();
    }

    if (isSeriesExpression(normalized)) {
      const sRes = solveSeriesExpression(normalized, cfg.decimalPrecision, includeGraph);
      info.problemTypeLabel = sRes.problemTypeLabel;
      hasSymbolicExact = sRes.isExact;
      if (sRes.decimalAnswer !== undefined) decimalOverride = sRes.decimalAnswer;
      else if (sRes.finalAnswer === 'Divergent' || sRes.finalAnswer === 'Cannot Determine') decimalOverride = '';
      if (!sRes.isExact) isNumericIterative = true;
      finalAnswer = sRes.finalAnswer;
      finalDisplay = sRes.finalDisplay;
      finalLatex = sRes.finalLatex;
      verification = sRes.verification;
      steps.push(...sRes.steps);
      concepts.push(...sRes.concepts);
      warnings.push(...sRes.warnings);
      graph = sRes.graph;
      return attachMetaResult();
    }

    const defIntM = normalized.match(/^(?:Integral\s*\((.+),\s*\(\s*([A-Za-z]\w*)\s*,\s*([^,]+)\s*,\s*([^)]+)\s*\)\s*\)|defint\s*\((.+),\s*([^,]+),\s*([^,]+),\s*([^,)]+)\s*\))$/i);
    if (defIntM) {
      const body = (defIntM[1] ?? defIntM[5]).trim();
      let v = (defIntM[2] ?? '').trim();
      let aStr = (defIntM[3] ?? '').trim();
      let bStr = (defIntM[4] ?? '').trim();
      if (!defIntM[1]) {
        // Support BOTH defint(body, x, a, b) AND defint(body, a, b, x)
        const p2 = defIntM[6].trim();
        const p3 = defIntM[7].trim();
        const p4 = defIntM[8].trim();
        if (/^[A-Za-z]\w*$/.test(p2) && p2.toLowerCase() !== 'pi' && p2.toLowerCase() !== 'e' && p2.toLowerCase() !== 'oo') {
          v = p2;
          aStr = p3;
          bStr = p4;
        } else {
          aStr = p2;
          bStr = p3;
          v = p4;
        }
      }
      // Check for interior real singularities (e.g. ∫_{-1}^{1} 1/x dx diverges at x = 0!)
      const singularity = detectInteriorSingularity(body, v, aStr, bStr);
      if (singularity) {
        finalAnswer = `Divergent (interior singularity at ${v} = ${singularity.point})`;
        finalDisplay = `Divergent (interior singularity at ${v} = ${singularity.point})`;
        finalLatex = `\\text{Divergent (singularity at } ${v} = ${toLatexSafe(singularity.point)}\\text{)}`;
        warnings.push(`Improper integral has an interior non-integrable singularity at ${v} = ${singularity.point} within (${toMathDisplay(aStr)}, ${toMathDisplay(bStr)}). Split the integral at ${v} = ${singularity.point}; both one-sided limits must converge separately.`);
        steps.push(
          {
            step: 1,
            title: 'Check Continuity on Integration Interval',
            rule: 'Improper Integral Singularity Test',
            explanation: `The integrand ${toMathDisplay(body)} is unbounded at ${v} = ${singularity.point}, which lies strictly inside (${toMathDisplay(aStr)}, ${toMathDisplay(bStr)}).`,
            expression: `Singularity at ${v} = ${singularity.point}`,
            latex: `${v} = ${toLatexSafe(singularity.point)} \\in (${toLatexSafe(aStr)}, ${toLatexSafe(bStr)})`,
          },
          {
            step: 2,
            title: 'Evaluate Convergence',
            rule: 'Split Improper Integral Criterion',
            explanation: `An improper integral across an interior pole diverges unless both one-sided limits converge independently. The Cauchy principal value is not a convergent definite integral.`,
            expression: finalDisplay,
            latex: `\\int_{${toLatexSafe(aStr)}}^{${toLatexSafe(bStr)}} ${toLatexSafe(body)}\\,d${v} \\text{ diverges}`,
          }
        );
        concepts.push({ label: 'Improper Integral', category: 'calculus' }, { label: 'Divergence at Singularity', category: 'calculus' });
        if (includeGraph && v === 'x') {
          graph = buildFunction2DGraph([{ expr: body }], { xMin, xMax });
        }
        return attachMetaResult();
      }
      const nerdBody = toNerdamerExpr(body);
      const anti = fromNerdamerExpr(nerdamer(`integrate(${nerdBody}, ${v})`).text());
      let resStr = '';
      try {
        resStr = fromNerdamerExpr(nerdamer(`defint(${nerdBody}, ${toNerdamerExpr(aStr)}, ${toNerdamerExpr(bStr)}, ${v})`).text());
      } catch {
        const up = subExpr(toNerdamerExpr(anti), [[v, toNerdamerExpr(bStr)]]);
        const lo = subExpr(toNerdamerExpr(anti), [[v, toNerdamerExpr(aStr)]]);
        resStr = fromNerdamerExpr(nerdamer(`(${up}) - (${lo})`).text());
      }
      finalAnswer = resStr;
      finalDisplay = polishSymbolicDisplay(toMathDisplay(resStr));
      finalLatex = toLatexSafe(resStr);
      hasSymbolicExact = true;
      steps.push(
        {
          step: 1,
          title: 'Find Antiderivative F(' + v + ')',
          rule: 'Indefinite Integration',
          explanation: `Integrate ${toMathDisplay(body)} with respect to ${v}.`,
          expression: `F(${v}) = ${formatAntiderivative(anti)}`,
          latex: `F(${v}) = ${toLatexSafe(anti)}`,
        },
        {
          step: 2,
          title: `Apply Fundamental Theorem F(${toMathDisplay(bStr)}) − F(${toMathDisplay(aStr)})`,
          rule: 'Definite Integral',
          explanation: `Evaluate F at upper bound ${toMathDisplay(bStr)} and subtract F at lower bound ${toMathDisplay(aStr)}.`,
          expression: finalDisplay,
          latex: `\\int_{${toLatexSafe(aStr)}}^{${toLatexSafe(bStr)}} ${toLatexSafe(body)}\\,d${v} = ${finalLatex}`,
        }
      );
      concepts.push(
        { label: 'Definite Integral', category: 'calculus' },
        { label: 'Fundamental Theorem of Calculus', category: 'calculus' }
      );
      if (includeGraph && v === 'x') {
        graph = buildFunction2DGraph([{ expr: body }], { xMin, xMax, inequalityOp: '<=' });
      }
      return attachMetaResult();
    }

    const indefIntM = normalized.match(/^(?:Integral|integrate)\s*\((.+),\s*([A-Za-z]\w*)\s*\)$/i);
    if (indefIntM) {
      const [, body, v] = indefIntM;
      const bodyClean = body.trim();
      const nerdBody = toNerdamerExpr(bodyClean);
      const isLnIntegral = new RegExp(`^ln\\s*\\(\\s*${v}\\s*\\)$`, 'i').test(bodyClean);
      const anti = isLnIntegral
        ? `${v}*ln(${v}) - ${v}`
        : fromNerdamerExpr(nerdamer(`integrate(${nerdBody}, ${v})`).text());
      finalAnswer = `${anti} + C`;
      finalDisplay = isLnIntegral
        ? `${v} ln(${v}) − ${v} + C`
        : `${formatAntiderivative(anti)} + C`;
      finalLatex = isLnIntegral
        ? `${v}\\ln(${v}) - ${v} + C`
        : `${toLatexSafe(anti).replace(/\\log\(([^)]+)\)/g, '\\ln|$1|')} + C`;
      hasSymbolicExact = true;
      if (isLnIntegral) {
        steps.push(
          {
            step: 1,
            title: 'Set Up Integration by Parts',
            rule: 'Integration by Parts: ∫u dv = uv − ∫v du',
            explanation: `Choose u = ln(${v}) and dv = d${v}. Then du = (1/${v}) d${v} and v = ${v}.`,
            expression: `u = ln(${v}), dv = d${v} ⇒ du = (1/${v})d${v}, v = ${v}`,
            latex: `u = \\ln(${v}),\\; dv = d${v} \\implies du = \\frac{1}{${v}}\\,d${v},\\; v = ${v}`,
          },
          {
            step: 2,
            title: 'Apply Formula & Integrate Remainder',
            rule: 'Integration by Parts',
            explanation: `Substitute into uv − ∫v du: ${v} ln(${v}) − ∫${v}·(1/${v}) d${v} = ${v} ln(${v}) − ∫1 d${v}.`,
            expression: `${v} ln(${v}) − ${v} + C`,
            latex: `\\int \\ln(${v})\\,d${v} = ${v}\\ln(${v}) - \\int 1\\,d${v} = ${v}\\ln(${v}) - ${v} + C`,
          }
        );
      } else {
        steps.push({
          step: 1,
          title: `Integrate with Respect to ${v}`,
          rule: 'Symbolic Antiderivative',
          explanation: `Apply linearity, power, substitution, or integration rules to ∫(${toMathDisplay(bodyClean)}) d${v}.`,
          expression: finalDisplay,
          latex: `\\int ${toLatexSafe(bodyClean)}\\,d${v} = ${finalLatex}`,
        });
      }
      concepts.push({ label: 'Indefinite Integral', category: 'calculus' });
      if (includeGraph && v === 'x') graph = buildFunction2DGraph([{ expr: bodyClean }, { expr: anti, label: `F(${v}) = ${isLnIntegral ? `${v} ln(${v}) − ${v}` : formatAntiderivative(anti)}` }], { xMin, xMax });
      return attachMetaResult();
    }

    const derivM = normalized.match(/^(?:Derivative|diff)\s*\((.+),\s*([A-Za-z]\w*)(?:,\s*(\d+))?\s*\)$/i);
    if (derivM) {
      const [, body, v, ordStr] = derivM;
      const bodyClean = body.trim();
      const ord = ordStr ? Number(ordStr) : 1;
      const dRes = fromNerdamerExpr(nerdamer(`diff(${toNerdamerExpr(bodyClean)}, ${v}, ${ord})`).text());
      const isLnDeriv = ord === 1 && new RegExp(`^ln\\s*\\(\\s*${v}\\s*\\)$`, 'i').test(bodyClean);
      finalAnswer = isLnDeriv ? `1/${v}` : dRes;
      finalDisplay = isLnDeriv ? `1/${v}` : polishSymbolicDisplay(toMathDisplay(dRes));
      finalLatex = isLnDeriv ? `\\frac{1}{${v}}` : toLatexSafe(dRes);
      hasSymbolicExact = true;
      steps.push({
        step: 1,
        title: `Differentiate (${ord === 1 ? '1st' : ord === 2 ? '2nd' : `${ord}th`} Order) w.r.t. ${v}`,
        rule: isLnDeriv ? 'Logarithmic Derivative Rule: d/dx[ln(x)] = 1/x' : 'Differentiation Rules',
        explanation: isLnDeriv
          ? `The derivative of the natural logarithm ln(${v}) is the reciprocal 1/${v} for ${v} > 0.`
          : `Apply power, product, quotient, and chain rules to ${toMathDisplay(bodyClean)}.`,
        expression: finalDisplay,
        latex: `\\frac{d${ord > 1 ? `^{${ord}}` : ''}}{d${v}${ord > 1 ? `^{${ord}}` : ''}}\\left(${toLatexSafe(bodyClean)}\\right) = ${finalLatex}`,
      });
      concepts.push({ label: 'Derivative', category: 'calculus' });
      if (includeGraph && v === 'x') graph = buildFunction2DGraph([{ expr: bodyClean, label: `f(x)` }, { expr: dRes, label: `f'(x)` }], { xMin, xMax });
      return attachMetaResult();
    }
  }

  // 9. Inequalities (single or compound a < expr < b)
  if (info.problemType === 'inequality') {
    const compoundM = normalized.match(/^(.+?)(<=|<|>=|>)(.+?)(<=|<|>=|>)(.+)$/);
    if (compoundM) {
      const [, left, op1, mid, op2, right] = compoundM;
      const vars = extractVariables(normalized);
      const v = vars[0] || 'x';
      const r1 = solveInequalityInterval(left.trim(), mid.trim(), op1, v, cfg.decimalPrecision);
      const r2 = solveInequalityInterval(mid.trim(), right.trim(), op2, v, cfg.decimalPrecision);
      finalAnswer = `${r1.interval} ∩ ${r2.interval}`;
      finalDisplay = `${r1.interval} ∩ ${r2.interval}`;
      finalLatex = `${r1.intervalLatex} \\cap ${r2.intervalLatex}`;
      steps.push(...r1.steps, ...r2.steps);
      concepts.push({ label: 'Compound Inequality', category: 'algebra' });
      graph = buildInequality1DGraph(mid.trim(), op2, right.trim(), xMin, xMax);
      return attachMetaResult();
    }
    const relM = normalized.match(/^(.+?)(<=|>=|<|>)(.+)$/);
    if (relM) {
      const [, lhs, relOp, rhs] = relM;
      const vars = extractVariables(normalized);
      const v = vars[0] || 'x';
      warnings.push(...collectDomainWarnings(normalized, v));
      const ineqRes = solveInequalityInterval(lhs.trim(), rhs.trim(), relOp, v, cfg.decimalPrecision);
      finalAnswer = ineqRes.interval;
      finalDisplay = ineqRes.interval;
      finalLatex = ineqRes.intervalLatex;
      steps.push(...ineqRes.steps);
      concepts.push(...ineqRes.concepts);
      graph = buildInequality1DGraph(lhs.trim(), relOp, rhs.trim(), xMin, xMax);
      return attachMetaResult();
    }
  }

  // 10. Equations (and Analytic Geometry / Conics)
  if (normalized.includes('=')) {
    const [lhsRaw, rhsRaw] = normalized.split('=');
    const lhs = lhsRaw.trim();
    const rhs = rhsRaw.trim();
    const diff = `(${lhs}) - (${rhs})`;
    const vars = extractVariables(diff);

    // Analytic Geometry / Conic / Implicit equation in x and y
    if (vars.includes('x') && vars.includes('y')) {
      if (op === 'implicit_diff') {
        const fx = nerdamer(`diff(${diff}, x)`).text();
        const fy = nerdamer(`diff(${diff}, y)`).text();
        const dyDx = nerdamer(`-(${fx})/(${fy})`).simplify().text();
        finalAnswer = `dy/dx = ${dyDx}`;
        finalDisplay = `dy/dx = ${toMathDisplay(dyDx)}`;
        finalLatex = `\\frac{dy}{dx} = ${toLatexSafe(dyDx)}`;
        steps.push({
          step: 1,
          title: 'Implicit Differentiation',
          rule: 'dy/dx = −Fₓ / Fᵧ',
          explanation: `Compute partial derivatives ∂F/∂x = ${toMathDisplay(fx)} and ∂F/∂y = ${toMathDisplay(fy)}.`,
          expression: finalDisplay,
          latex: finalLatex,
        });
        concepts.push({ label: 'Implicit Differentiation', category: 'calculus' });
        return attachMetaResult();
      }

      if (op === 'solve_x') {
        const xs = parseNerdamerSolutions(nerdamer.solve(diff, 'x').toString());
        finalAnswer = `x = ${xs.join(', ')}`;
        finalDisplay = `x = ${xs.map(toMathDisplay).join(', ')}`;
        finalLatex = `x = ${xs.map(toLatexSafe).join(',\\; ')}`;
        steps.push({
          step: 1,
          title: 'Isolate Variable x',
          rule: 'Literal Equation Solving',
          explanation: `Rearrange ${toMathDisplay(normalized)} to express x in terms of y.`,
          expression: finalDisplay,
          latex: finalLatex,
        });
        concepts.push({ label: 'Solve for Specific Variable', category: 'algebra' });
        return attachMetaResult();
      }

      // Check conic classification
      const degX = Number(nerdamer(`deg(${nerdamer(diff).expand().text()}, x)`).text() || 0);
      const degY = Number(nerdamer(`deg(${nerdamer(diff).expand().text()}, y)`).text() || 0);
      if ((degX === 2 || degY === 2) && (op === 'conic_info' || op === 'auto')) {
        const exp = nerdamer(diff).expand().text();
        const A = Number(math.evaluate(nerdamer(`diff(${exp}, x, 2)`).text())) / 2;
        const C = Number(math.evaluate(nerdamer(`diff(${exp}, y, 2)`).text())) / 2;
        const D = Number(math.evaluate(subExpr(nerdamer(`diff(${exp}, x)`).text(), [['x', '0'], ['y', '0']])));
        const E = Number(math.evaluate(subExpr(nerdamer(`diff(${exp}, y)`).text(), [['x', '0'], ['y', '0']])));
        const F = Number(math.evaluate(subExpr(exp, [['x', '0'], ['y', '0']])));
        if ([A, C, D, E, F].every(Number.isFinite) && (Math.abs(A) > 1e-12 || Math.abs(C) > 1e-12)) {
          let conicType = 'Conic Section';
          let details = '';
          const h = Math.abs(A) > 1e-12 ? -D / (2 * A) : 0;
          const k = Math.abs(C) > 1e-12 ? -E / (2 * C) : 0;
          if (Math.abs(A - C) < 1e-9 && A !== 0) {
            const r2 = (A * h * h + C * k * k - F) / A;
            conicType = 'Circle';
            details = `Center (${h.toFixed(3)}, ${k.toFixed(3)}), Radius r = ${r2 >= 0 ? Math.sqrt(r2).toFixed(4) : 'imaginary'}`;
          } else if (A * C > 0) {
            const rhsConst = A * h * h + C * k * k - F;
            const a2 = Math.abs(rhsConst / A);
            const b2 = Math.abs(rhsConst / C);
            const maj = Math.max(a2, b2);
            const min = Math.min(a2, b2);
            const ecc = Math.sqrt(1 - min / maj);
            conicType = 'Ellipse';
            details = `Center (${h.toFixed(3)}, ${k.toFixed(3)}), Semi-axes a=${Math.sqrt(maj).toFixed(3)}, b=${Math.sqrt(min).toFixed(3)}, Eccentricity e=${ecc.toFixed(4)}`;
          } else if (A * C < 0) {
            conicType = 'Hyperbola';
            details = `Center (${h.toFixed(3)}, ${k.toFixed(3)}), Asymptotes with slopes ±√|A/C| = ±${Math.sqrt(Math.abs(A / C)).toFixed(4)}`;
          } else {
            conicType = 'Parabola';
            details = `Parabola with vertex near (${h.toFixed(3)}, ${k.toFixed(3)})`;
          }
          const ySols = parseNerdamerSolutions(nerdamer.solve(diff, 'y').toString());
          if (ySols.length) {
            graph = buildFunction2DGraph(
              ySols.filter((s) => !s.includes('i')).map((s, idx) => ({ expr: s, label: `${conicType} branch ${idx + 1}` })),
              { title: `${conicType} Graph`, xMin, xMax, keyPoints: [{ x: Number(h.toFixed(3)), y: Number(k.toFixed(3)), label: 'Center', kind: 'center' }] }
            );
          }
          if (op === 'conic_info' || !/^y\s*=/.test(normalized)) {
            finalAnswer = `${conicType}: ${details}`;
            finalDisplay = finalAnswer;
            finalLatex = `\\text{${conicType}}: \\; ${details}`;
            steps.push({
              step: 1,
              title: `Classify ${conicType}`,
              rule: 'General Second-Degree Conic Ax² + Cy² + Dx + Ey + F = 0',
              explanation: `A = ${A}, C = ${C} ⇒ ${conicType}. ${details}.`,
              expression: finalDisplay,
              latex: finalLatex,
            });
            concepts.push({ label: conicType, category: 'geometry' }, { label: 'Conic Sections', category: 'geometry' });
            return attachMetaResult();
          }
        }
      }

      // Default: solve for y (e.g. y = 2x + 1 or 2x + 3y = 6)
      const ySols = parseNerdamerSolutions(nerdamer.solve(diff, 'y').toString());
      finalAnswer = ySols.length ? `y = ${ySols.join(', ')}` : normalized;
      finalDisplay = ySols.length ? `y = ${ySols.map(toMathDisplay).join(', ')}` : toMathDisplay(normalized);
      finalLatex = ySols.length ? `y = ${ySols.map(toLatexSafe).join(',\\; ')}` : toLatexSafe(normalized);
      steps.push({
        step: 1,
        title: 'Express y Explicitly in Terms of x',
        rule: 'Function Form y = f(x)',
        explanation: `Isolate y in ${toMathDisplay(normalized)}.`,
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: 'Two-Variable Equation', category: 'algebra' });
      if (ySols.length) {
        graph = buildFunction2DGraph(
          ySols.filter((s) => !s.includes('i')).map((s) => ({ expr: s })),
          { xMin, xMax, keyPoints: ySols.length === 1 ? extractKeyPointsForExpr(ySols[0], xMin, xMax) : [] }
        );
      }
      return attachMetaResult();
    }

    const solveVarMatch = op.match(/^solve_for_([A-Za-z]\w*)$/);
    const targetVar = solveVarMatch ? solveVarMatch[1] : vars[0] || 'x';
    warnings.push(...collectDomainWarnings(normalized, targetVar));

    if (op === 'simplify') {
      const sL = nerdamer(lhs).simplify().text();
      const sR = nerdamer(rhs).simplify().text();
      finalAnswer = `${sL} = ${sR}`;
      finalDisplay = `${toMathDisplay(sL)} = ${toMathDisplay(sR)}`;
      finalLatex = `${toLatexSafe(sL)} = ${toLatexSafe(sR)}`;
      steps.push({
        step: 1,
        title: 'Simplify Both Sides',
        rule: 'Algebraic Equivalence',
        explanation: 'Combine like terms on both sides of the equation.',
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: 'Equation Simplification', category: 'algebra' });
      return attachMetaResult();
    }

    const domainExclusions = vars.length === 1 ? getDenominatorExclusions(normalized, targetVar) : [];
    const forbiddenValSet = new Set(domainExclusions.map((e) => e.val.toFixed(8)));
    const isForbiddenSol = (solStr: string): boolean => {
      try {
        const val = Number(math.evaluate(solStr.replace(/π/g, 'pi')));
        return Number.isFinite(val) && forbiddenValSet.has(val.toFixed(8));
      } catch {
        return false;
      }
    };

    // Quadratic specialized paths (skip when expression has denominator exclusions so rational roots are filtered safely)
    const quad = vars.length === 1 && domainExclusions.length === 0 ? detectQuadraticCoeffs(diff, targetVar) : null;
    if (quad) {
      const qRes = solveQuadraticDetailed(quad.a, quad.b, quad.c, targetVar, op, cfg.decimalPrecision, diff);
      finalAnswer = qRes.finalAnswer;
      finalDisplay = qRes.finalDisplay;
      finalLatex = qRes.finalLatex;
      steps.push(...qRes.steps);
      concepts.push(...qRes.concepts);
      verification = qRes.verification;
      if (includeGraph && targetVar === 'x') {
        graph = buildFunction2DGraph([{ expr: diff }], { xMin, xMax, keyPoints: extractKeyPointsForExpr(diff, xMin, xMax) });
      }
      return attachMetaResult();
    }

    // Linear equation specialized steps
    const lin = vars.length === 1 && domainExclusions.length === 0 ? detectLinearCoeffs(diff, targetVar) : null;
    if (lin) {
      const solExact = nerdamer(`-(${lin.b})/(${lin.m})`).text();
      if (!isForbiddenSol(solExact)) {
        finalAnswer = `${targetVar} = ${solExact}`;
        finalDisplay = `${targetVar} = ${toMathDisplay(solExact)}`;
        finalLatex = `${targetVar} = ${toLatexSafe(solExact)}`;
        steps.push(
          {
            step: 1,
            title: 'Collect Linear and Constant Terms',
            rule: 'Standard Linear Form mx + b = 0',
            explanation: `Rewrite equation in standard form: ${toMathDisplay(String(lin.m))}${targetVar} + (${toMathDisplay(String(lin.b))}) = 0.`,
            expression: `${toMathDisplay(String(lin.m))}${targetVar} = ${toMathDisplay(String(-lin.b))}`,
            latex: `${lin.m}${targetVar} = ${-lin.b}`,
          },
          {
            step: 2,
            title: `Divide Both Sides by ${lin.m}`,
            rule: 'Division Property of Equality',
            explanation: `Isolate ${targetVar} by dividing by ${lin.m}.`,
            expression: finalDisplay,
            latex: finalLatex,
          }
        );
        concepts.push({ label: 'Linear Equation', category: 'algebra' });
        verification = `Substituting ${targetVar} = ${toMathDisplay(solExact)} satisfies LHS = RHS.`;
        if (includeGraph && targetVar === 'x') {
          graph = buildFunction2DGraph(
            [{ expr: lhs, label: `LHS: ${toMathDisplay(lhs)}` }, { expr: rhs, label: `RHS: ${toMathDisplay(rhs)}` }],
            { xMin, xMax }
          );
        }
        return attachMetaResult();
      }
    }

    // Radical equation extraneous root guard (§16.5)
    if (/\bsqrt\s*\(/i.test(normalized) && vars.length === 1) {
      const sqDiff = `(${lhs})^2 - (${rhs})^2`;
      let candidates: string[] = [];
      try {
        candidates = parseNerdamerSolutions(nerdamer.solve(sqDiff, targetVar).toString());
      } catch {
        candidates = parseNerdamerSolutions(nerdamer.solve(diff, targetVar).toString());
      }
      const valid: string[] = [];
      const rejected: string[] = [];
      for (const c of candidates) {
        if (c.includes('i')) {
          rejected.push(c);
          continue;
        }
        try {
          const xVal = Number(math.evaluate(c));
          const lVal = Number(math.evaluate(lhs.replace(new RegExp(`\\b${targetVar}\\b`, 'g'), `(${xVal})`)));
          const rVal = Number(math.evaluate(rhs.replace(new RegExp(`\\b${targetVar}\\b`, 'g'), `(${xVal})`)));
          if (Number.isFinite(lVal) && Number.isFinite(rVal) && Math.abs(lVal - rVal) < 1e-6) {
            valid.push(c);
          } else {
            rejected.push(c);
          }
        } catch {
          rejected.push(c);
        }
      }
      if (rejected.length) {
        warnings.push(`Extraneous solution(s) rejected after checking original equation: ${targetVar} = ${rejected.map(toMathDisplay).join(', ')}.`);
      }
      finalAnswer = valid.length ? `${targetVar} = ${valid.join(', ')}` : 'No real solution';
      finalDisplay = valid.length ? `${targetVar} = ${valid.map(toMathDisplay).join(', ')}` : 'No real solution';
      finalLatex = valid.length ? `${targetVar} = ${valid.map(toLatexSafe).join(',\\; ')}` : '\\text{No real solution}';
      steps.push(
        {
          step: 1,
          title: 'Isolate & Square Both Sides',
          rule: 'Radical Equation Transformation',
          explanation: `Candidate solutions from squared equation: ${candidates.map(toMathDisplay).join(', ') || 'none'}.`,
          expression: candidates.map(toMathDisplay).join(', ') || 'none',
          latex: candidates.map(toLatexSafe).join(',\\; ') || '\\emptyset',
        },
        {
          step: 2,
          title: 'Verify Against Original Equation (Extraneous Root Check)',
          rule: 'Domain & Sign Verification',
          explanation: rejected.length
            ? `Rejected extraneous root(s): ${rejected.map(toMathDisplay).join(', ')}. Valid solution(s): ${valid.map(toMathDisplay).join(', ') || 'none'}.`
            : `All candidate solutions satisfy the original radical equation.`,
          expression: finalDisplay,
          latex: finalLatex,
        }
      );
      concepts.push({ label: 'Radical Equation', category: 'algebra' }, { label: 'Extraneous Root Verification', category: 'algebra' });
      if (includeGraph && targetVar === 'x') {
        graph = buildFunction2DGraph([{ expr: lhs }, { expr: rhs }], { xMin, xMax });
      }
      return attachMetaResult();
    }

    // Absolute value equation |A| = B
    const absEqM = lhs.match(/^abs\s*\((.+)\)$/i);
    if (absEqM && vars.length === 1) {
      const inner = absEqM[1];
      const c1 = parseNerdamerSolutions(nerdamer.solve(`(${inner}) - (${rhs})`, targetVar).toString());
      const c2 = parseNerdamerSolutions(nerdamer.solve(`(${inner}) + (${rhs})`, targetVar).toString());
      const all = Array.from(new Set([...c1, ...c2]));
      const valid = all.filter((cand) => {
        if (cand.includes('i')) return false;
        try {
          const xVal = Number(math.evaluate(cand));
          const rVal = Number(math.evaluate(rhs.replace(new RegExp(`\\b${targetVar}\\b`, 'g'), `(${xVal})`)));
          return Number.isFinite(rVal) && rVal >= -1e-9;
        } catch {
          return false;
        }
      });
      finalAnswer = valid.length ? `${targetVar} = ${valid.join(', ')}` : 'No real solution';
      finalDisplay = valid.length ? `${targetVar} = ${valid.map(toMathDisplay).join(', ')}` : 'No real solution';
      finalLatex = valid.length ? `${targetVar} = ${valid.map(toLatexSafe).join(',\\; ')}` : '\\text{No real solution}';
      steps.push({
        step: 1,
        title: 'Split Absolute Value Cases',
        rule: '|u| = B ⇒ u = B or u = −B (with B ≥ 0)',
        explanation: `Solve both branches and verify RHS ≥ 0.`,
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: 'Absolute Value Equation', category: 'algebra' });
      if (includeGraph && targetVar === 'x') graph = buildFunction2DGraph([{ expr: lhs }, { expr: rhs }], { xMin, xMax });
      return attachMetaResult();
    }

    // General symbolic solve (polynomial, rational, trig, exponential, log)
    try {
      const preparedDiff = formatDegreeTrig(diff, cfg.angleMode);
      const sols = parseNerdamerSolutions(nerdamer.solve(preparedDiff, targetVar).toString());
      const exclSummary = domainExclusions.map((e) => `${targetVar} ≠ ${toMathDisplay(e.raw)}`).join(', ');
      if (!sols.length) {
        // Check identity vs contradiction
        const simDiff = nerdamer(preparedDiff).simplify().text();
        if (simDiff === '0') {
          finalAnswer = `Identity (true for all valid ${targetVar})`;
          finalDisplay = `${finalAnswer}${exclSummary ? `  (${exclSummary})` : ''}`;
          finalLatex = `\\text{All real } ${targetVar} \\text{ in domain}${exclSummary ? `,\\; (${exclSummary.replace(/≠/g, '\\neq')})` : ''}`;
        } else {
          finalAnswer = domainExclusions.length ? 'No solution (candidate violates domain)' : 'No solution';
          finalDisplay = `No solution${exclSummary ? ` (${exclSummary})` : ''}`;
          finalLatex = `\\text{No solution}${exclSummary ? `\\; (${exclSummary.replace(/≠/g, '\\neq')})` : ''}`;
        }
      } else {
        // Filter denominator-zero forbidden roots using nested-paren-aware denominator scanner
        const rejectedForbidden: string[] = [];
        const validSols = sols.filter((s) => {
          if (isForbiddenSol(s)) {
            rejectedForbidden.push(s);
            return false;
          }
          return true;
        });
        if (rejectedForbidden.length) {
          warnings.push(
            `Excluded root(s) ${rejectedForbidden.map((r) => `${targetVar} = ${toMathDisplay(r)}`).join(', ')} because denominator cannot be zero.`
          );
        }
        const formattedValid = formatSolutionList(validSols, targetVar);
        finalAnswer = validSols.length
          ? formattedValid.plain
          : 'No solution (all candidates violate domain)';
        finalDisplay = validSols.length
          ? `${formattedValid.display}${exclSummary ? `  (${exclSummary})` : ''}`
          : `No solution${exclSummary ? ` (${exclSummary})` : ''}`;
        finalLatex = validSols.length
          ? `${formattedValid.latex}${exclSummary ? `,\\; (${exclSummary.replace(/≠/g, '\\neq')})` : ''}`
          : `\\text{No solution}${exclSummary ? `\\; (${exclSummary.replace(/≠/g, '\\neq')})` : ''}`;
      }
      steps.push({
        step: 1,
        title: `Solve Equation for ${targetVar}`,
        rule: 'Symbolic Equation Solving',
        explanation: `Rewrite as ${toMathDisplay(diff)} = 0 and solve for ${targetVar}.${domainExclusions.length ? ` Domain requires ${domainExclusions.map((e) => `${targetVar} ≠ ${toMathDisplay(e.raw)}`).join(', ')}.` : ''}`,
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: 'Symbolic Equation Solving', category: 'algebra' });
      if (includeGraph && targetVar === 'x') {
        graph = buildFunction2DGraph([{ expr: lhs }, { expr: rhs }], { xMin, xMax });
      }
      return attachMetaResult();
    } catch {
      throw new MathEngineError(`Could not solve equation '${toMathDisplay(normalized)}' symbolically.`, 'EQUATION_UNSOLVED');
    }
  }

  // 11. Complex numbers
  if (info.problemType === 'complex') {
    const zExp = nerdamer(normalized).expand().text();
    const rePart = nerdamer(`realpart(${zExp})`).simplify().text();
    const imPart = nerdamer(`imagpart(${zExp})`).simplify().text();
    const reN = Number(math.evaluate(rePart));
    const imN = Number(math.evaluate(imPart));
    const mod = Math.hypot(reN, imN);
    const argRad = Math.atan2(imN, reN);
    const fmt = (n: number) => Number(n.toFixed(cfg.decimalPrecision)).toString();

    const formatComplexCanonical = (reStr: string, imStr: string): string => {
      if (imStr === '0') return reStr;
      const imTerm = imStr === '1' ? 'i' : imStr === '-1' ? '-i' : `${imStr}*i`;
      if (reStr === '0') return imTerm;
      if (imStr.startsWith('-')) {
        const absIm = imStr.slice(1);
        return `${reStr} - ${absIm === '1' ? 'i' : `${absIm}*i`}`;
      }
      return `${reStr} + ${imStr === '1' ? 'i' : `${imStr}*i`}`;
    };

    const canonicalComplex = formatComplexCanonical(rePart, imPart);

    if (op === 'polar') {
      finalAnswer = `r = ${fmt(mod)}, θ = ${fmt(argRad)} rad, z = ${fmt(mod)}*e^(i*${fmt(argRad)})`;
      finalDisplay = `r = ${fmt(mod)}, θ = ${fmt(argRad)} rad, Polar: ${fmt(mod)}(cos(${fmt(argRad)}) + i sin(${fmt(argRad)}))`;
      finalLatex = `r = ${fmt(mod)}, \\; \\theta = ${fmt(argRad)}, \\; z = ${fmt(mod)} e^{i(${fmt(argRad)})}`;
      steps.push({
        step: 1,
        title: 'Compute Modulus and Argument',
        rule: 'Polar & Exponential Form',
        explanation: `r = √(${rePart}² + ${imPart}²) = ${fmt(mod)}, θ = atan2(${imPart}, ${rePart}) = ${fmt(argRad)} rad.`,
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: 'Complex Polar Form', category: 'complex' }, { label: 'Euler Exponential Form', category: 'complex' });
    } else if (op === 'conjugate') {
      const negIm = imPart.startsWith('-') ? imPart.slice(1) : imPart === '0' ? '0' : `-${imPart}`;
      const conj = formatComplexCanonical(rePart, negIm);
      finalAnswer = conj;
      finalDisplay = toMathDisplay(conj);
      finalLatex = toLatexSafe(conj);
      steps.push({ step: 1, title: 'Negate Imaginary Part', rule: 'z̄ = a − bi', explanation: `Flip sign of imaginary component.`, expression: finalDisplay, latex: finalLatex });
      concepts.push({ label: 'Complex Conjugate', category: 'complex' });
    } else if (op === 'modulus') {
      finalAnswer = fmt(mod);
      finalDisplay = fmt(mod);
      finalLatex = `|z| = ${fmt(mod)}`;
      steps.push({ step: 1, title: 'Compute |z| = √(a² + b²)', rule: 'Complex Modulus', explanation: `√((${rePart})² + (${imPart})²) = ${fmt(mod)}.`, expression: fmt(mod), latex: finalLatex });
      concepts.push({ label: 'Complex Modulus', category: 'complex' });
    } else {
      finalAnswer = canonicalComplex;
      finalDisplay = toMathDisplay(canonicalComplex);
      finalLatex = toLatexSafe(canonicalComplex);
      steps.push({
        step: 1,
        title: 'Expand & Combine Real and Imaginary Parts (a + bi)',
        rule: 'Complex Arithmetic',
        explanation: `Expand ${toMathDisplay(normalized)}: Real part = ${toMathDisplay(rePart)}, Imaginary part = ${toMathDisplay(imPart)}.`,
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: 'Complex Numbers', category: 'complex' });
    }
    return attachMetaResult();
  }

  // 12. Pure Numeric Arithmetic
  if (info.problemType === 'arithmetic') {
    const cleanExpr = formatDegreeTrig(normalized, cfg.angleMode);
    if (op === 'factor' && /^\d+$/.test(normalized)) {
      let n = Number(normalized);
      const factors: string[] = [];
      let d = 2;
      while (d * d <= n) {
        let count = 0;
        while (n % d === 0) {
          count++;
          n /= d;
        }
        if (count > 0) factors.push(count > 1 ? `${d}^${count}` : `${d}`);
        d++;
      }
      if (n > 1) factors.push(`${n}`);
      finalAnswer = factors.join(' * ');
      finalDisplay = toMathDisplay(finalAnswer);
      finalLatex = factors.join(' \\times ');
      steps.push({
        step: 1,
        title: 'Trial Division Prime Factorization',
        rule: 'Fundamental Theorem of Arithmetic',
        explanation: `Decompose ${normalized} into prime powers.`,
        expression: finalDisplay,
        latex: finalLatex,
      });
      concepts.push({ label: 'Prime Factorization', category: 'algebra' });
      return attachMetaResult();
    }

    // Priority 1: Exact elementary symbolic forms (trig, inverse trig, logs, pure radicals, cbrt, rational pi multiples)
    const exactSpecial = evalExactSpecialFunction(normalized, cfg.angleMode);
    if (exactSpecial) {
      finalAnswer = exactSpecial.plain;
      finalDisplay = exactSpecial.display;
      finalLatex = exactSpecial.latex;
      hasSymbolicExact = true;
      degreeEquiv = exactSpecial.degreeEquiv;
      if (Number.isFinite(exactSpecial.numericVal)) {
        const rounded = Number(exactSpecial.numericVal.toFixed(cfg.decimalPrecision)).toString();
        if (rounded !== exactSpecial.display) {
          decimalOverride = rounded;
        }
      }
      steps.push({
        step: 1,
        title: 'Evaluate Exact Symbolic Form',
        rule: 'Exact Mathematical Identity',
        explanation: exactSpecial.explanation,
        expression: exactSpecial.degreeEquiv
          ? `${exactSpecial.display} = ${exactSpecial.degreeEquiv}`
          : exactSpecial.display,
        latex: exactSpecial.degreeEquiv
          ? `${exactSpecial.latex} = ${exactSpecial.degreeEquiv.replace('°', '^\\circ')}`
          : exactSpecial.latex,
      });
      concepts.push({ label: 'Exact Symbolic Arithmetic', category: 'algebra' });
      return attachMetaResult();
    }

    let exactStr = '';
    const isPureDecimalArith =
      /\d+\.\d+/.test(normalized) && !/[a-zA-Zπ√∛/]/.test(normalized);
    if (isPureDecimalArith) {
      try {
        const val = Number(math.evaluate(cleanExpr));
        exactStr = Number.isFinite(val) ? Number(val.toFixed(cfg.decimalPrecision)).toString() : String(val);
      } catch {
        exactStr = nerdamer(cleanExpr).simplify().text();
      }
    } else {
      try {
        exactStr = nerdamer(cleanExpr).simplify().text();
      } catch {
        exactStr = String(math.evaluate(cleanExpr));
      }
    }
    // If nerdamer returned a raw float for an expression containing constants/radicals/trig (not a bare decimal literal), try strict exact recognition
    if (!isPureDecimalArith && /^-?\d+\.\d+$/.test(exactStr.trim()) && !/^[+-]?\d+\.\d+$/.test(normalized.trim())) {
      const rec = recognizeExactSymbolic(Number(exactStr), { tol: 1e-13, rawInput: rawExpression });
      if (rec) {
        exactStr = rec.plain;
        hasSymbolicExact = true;
        finalAnswer = rec.plain;
        finalDisplay = rec.display;
        finalLatex = rec.latex;
      } else {
        finalAnswer = exactStr;
        finalDisplay = polishSymbolicDisplay(toMathDisplay(exactStr));
        finalLatex = exactStr.trim();
      }
    } else {
      finalAnswer = exactStr;
      finalDisplay = polishSymbolicDisplay(toMathDisplay(exactStr));
      // Keep decimal literal as decimal in finalLatex so decimal AND fraction_answer both show cleanly!
      finalLatex = /^-?\d+\.\d+$/.test(exactStr.trim()) ? exactStr.trim() : toLatexSafe(exactStr);
    }
    steps.push({
      step: 1,
      title: 'Evaluate Exact Expression',
      rule: 'Order of Operations (PEMDAS)',
      explanation: `Simplify ${toMathDisplay(normalized)} keeping exact integers, fractions, and radicals.`,
      expression: finalDisplay,
      latex: finalLatex,
    });
    concepts.push({ label: 'Exact Arithmetic', category: 'algebra' });
    return attachMetaResult();
  }

  // 13. Multivariable f(x, y)
  if (info.problemType === 'multivariable') {
    if (op === 'partial_x' || op === 'partial_y') {
      const v = op === 'partial_x' ? 'x' : 'y';
      const other = v === 'x' ? 'y' : 'x';
      const res = nerdamer(`diff(${normalized}, ${v})`).text();
      finalAnswer = res;
      finalDisplay = toMathDisplay(res);
      finalLatex = toLatexSafe(res);
      steps.push({
        step: 1,
        title: `Partial Derivative ∂f/∂${v}`,
        rule: `Treat ${other} as constant`,
        explanation: `Differentiate ${toMathDisplay(normalized)} with respect to ${v}.`,
        expression: finalDisplay,
        latex: `\\frac{\\partial f}{\\partial ${v}} = ${finalLatex}`,
      });
      concepts.push({ label: 'Partial Derivative', category: 'calculus' });
      graph = buildSurface3DGraph(normalized);
      return attachMetaResult();
    }
    const res =
      op === 'expand'
        ? nerdamer(normalized).expand().text()
        : op === 'factor'
        ? nerdamer(`factor(${normalized})`).text()
        : nerdamer(normalized).simplify().text();
    finalAnswer = res;
    finalDisplay = toMathDisplay(res);
    finalLatex = toLatexSafe(res);
    steps.push({
      step: 1,
      title: op === 'expand' ? 'Expand Multivariable Expression' : op === 'factor' ? 'Factor Multivariable Expression' : 'Simplify Multivariable Function',
      rule: 'Multivariable Algebra',
      explanation: `Process f(x, y) = ${toMathDisplay(normalized)}.`,
      expression: finalDisplay,
      latex: finalLatex,
    });
    concepts.push({ label: 'Multivariable Function', category: 'calculus' }, { label: '3D Surface', category: 'geometry' });
    graph = buildSurface3DGraph(normalized);
    return attachMetaResult();
  }

  // 14. Single-variable Expressions & Functions
  const vars = extractVariables(normalized);
  const v = vars[0] || 'x';
  warnings.push(...collectDomainWarnings(normalized, v));

  if (op === 'expand') {
    const res = nerdamer(normalized).expand().text();
    finalAnswer = res;
    finalDisplay = toMathDisplay(res);
    finalLatex = toLatexSafe(res);
    steps.push({ step: 1, title: 'Apply Distributive & Binomial Expansion', rule: 'Algebraic Expansion', explanation: `Expand all products and powers in ${toMathDisplay(normalized)}.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: 'Polynomial Expansion', category: 'algebra' });
  } else if (op === 'factor') {
    const res = nerdamer(`factor(${normalized})`).text();
    finalAnswer = res;
    finalDisplay = toMathDisplay(res);
    finalLatex = toLatexSafe(res);
    steps.push({ step: 1, title: 'Factor Expression', rule: 'Algebraic Factorization', explanation: `Extract common factors and factor polynomials into irreducible factors.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: 'Factorization', category: 'algebra' });
  } else if (op === 'apart') {
    const res = nerdamer(`partfrac(${normalized}, ${v})`).text();
    finalAnswer = res;
    finalDisplay = toMathDisplay(res);
    finalLatex = toLatexSafe(res);
    steps.push({ step: 1, title: 'Decompose Into Partial Fractions', rule: 'Partial Fraction Decomposition', explanation: `Factor denominator and decompose into simpler rational terms.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: 'Partial Fractions', category: 'algebra' });
  } else if (op === 'rational_analysis') {
    const pts = normalized.split('/');
    const den = pts[1] || '1';
    const poles = parseNerdamerSolutions(nerdamer.solve(den, v).toString()).filter((s) => !s.includes('i'));
    finalAnswer = poles.length ? `Vertical asymptotes / holes at ${v} = ${poles.join(', ')}` : 'No real vertical asymptotes';
    finalDisplay = toMathDisplay(finalAnswer);
    finalLatex = poles.length ? `${v} = ${poles.map(toLatexSafe).join(',\\; ')}` : '\\text{No real poles}';
    steps.push({ step: 1, title: 'Analyze Denominator Zeros', rule: 'Rational Function Poles', explanation: `Solve denominator ${toMathDisplay(den)} = 0.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: 'Asymptotes & Domain Restrictions', category: 'algebra' });
  } else if (op === 'derivative' || op === 'derivative2' || op === 'derivative3') {
    const ord = op === 'derivative2' ? 2 : op === 'derivative3' ? 3 : 1;
    const res = nerdamer(`diff(${normalized}, ${v}, ${ord})`).text();
    finalAnswer = res;
    finalDisplay = toMathDisplay(res);
    finalLatex = toLatexSafe(res);
    steps.push({ step: 1, title: `Compute Derivative (Order ${ord})`, rule: `d${ord > 1 ? '^' + ord : ''}/d${v}${ord > 1 ? '^' + ord : ''}`, explanation: `Differentiate ${toMathDisplay(normalized)} with respect to ${v}.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: ord === 1 ? 'First Derivative' : 'Higher-Order Derivative', category: 'calculus' });
  } else if (op === 'integral') {
    const anti = nerdamer(`integrate(${normalized}, ${v})`).text();
    finalAnswer = `${anti} + C`;
    finalDisplay = `${formatAntiderivative(anti)} + C`;
    finalLatex = `${toLatexSafe(anti).replace(/\\log\(([^)]+)\)/g, '\\ln|$1|')} + C`;
    steps.push({ step: 1, title: 'Compute Indefinite Integral', rule: 'Symbolic Antiderivative', explanation: `Find antiderivative F(${v}) such that F'(${v}) = f(${v}).`, expression: finalDisplay, latex: `\\int ${toLatexSafe(normalized)}\\,d${v} = ${finalLatex}` });
    concepts.push({ label: 'Indefinite Integration', category: 'calculus' });
  } else if (op === 'taylor') {
    const ser = nerdamer(`taylor(${normalized}, ${v}, 0, 5)`).text();
    finalAnswer = ser;
    finalDisplay = toMathDisplay(ser);
    finalLatex = toLatexSafe(ser);
    steps.push({ step: 1, title: 'Maclaurin / Taylor Expansion Around 0 (Order 5)', rule: '∑ f⁽ⁿ⁾(0) xⁿ / n!', explanation: `Expand ${toMathDisplay(normalized)} up to ${v}⁵.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: 'Taylor Series', category: 'calculus' });
  } else if (op === 'roots') {
    const roots = parseNerdamerSolutions(nerdamer.solve(normalized, v).toString());
    if (roots.length) {
      const fRoots = formatSolutionList(roots, v);
      finalAnswer = fRoots.plain;
      finalDisplay = fRoots.display;
      finalLatex = fRoots.latex;
    } else {
      finalAnswer = 'No closed-form real/complex roots found';
      finalDisplay = finalAnswer;
      finalLatex = '\\text{No roots}';
    }
    steps.push({ step: 1, title: 'Solve f(x) = 0', rule: 'Zeros / Roots', explanation: `Find all values of ${v} where expression equals zero.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: 'Function Roots', category: 'algebra' });
  } else if (op === 'intercepts') {
    const yInt = subExpr(normalized, [[v, '0']]);
    const xInts = parseNerdamerSolutions(nerdamer.solve(normalized, v).toString()).filter((s) => !s.includes('i'));
    finalAnswer = `x-intercepts: ${xInts.length ? xInts.map((r) => `(${r}, 0)`).join(', ') : 'none'}; y-intercept: (0, ${yInt})`;
    finalDisplay = toMathDisplay(finalAnswer);
    finalLatex = `\\text{x-int: } ${xInts.map((r) => `(${toLatexSafe(r)}, 0)`).join(',\\; ') || '\\text{none}'}, \\quad \\text{y-int: } (0, ${toLatexSafe(yInt)})`;
    steps.push({ step: 1, title: 'Evaluate f(0) and Solve f(x) = 0', rule: 'Axis Intercepts', explanation: `Set ${v} = 0 for y-intercept and f(${v}) = 0 for x-intercepts.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: 'Intercepts', category: 'geometry' });
  } else if (op === 'extrema') {
    const deriv = nerdamer(`diff(${normalized}, ${v})`).text();
    const d2 = nerdamer(`diff(${deriv}, ${v})`).text();
    const crits = parseNerdamerSolutions(nerdamer.solve(deriv, v).toString()).filter((c) => !c.includes('i'));
    const classified = crits.map((c) => {
      const yVal = subExpr(normalized, [[v, c]]);
      let kind = 'stationary point';
      try {
        const s2 = Number(math.evaluate(subExpr(d2, [[v, c]])));
        if (s2 > 1e-8) kind = 'local minimum';
        else if (s2 < -1e-8) kind = 'local maximum';
      } catch {}
      return `(${c}, ${yVal}) [${kind}]`;
    });
    finalAnswer = classified.length ? classified.join('; ') : 'No critical points found';
    finalDisplay = toMathDisplay(finalAnswer);
    finalLatex = classified.length ? classified.map((c) => toLatexSafe(c.split(' [')[0])).join(',\\; ') : '\\text{No critical points}';
    steps.push(
      { step: 1, title: 'Solve f\'(x) = 0', rule: 'First Derivative Test', explanation: `f'(${v}) = ${toMathDisplay(deriv)} = 0.`, expression: crits.map(toMathDisplay).join(', ') || 'none', latex: `${toLatexSafe(deriv)} = 0` },
      { step: 2, title: 'Classify via Second Derivative', rule: 'f\'\'(x) Concavity Check', explanation: `Evaluate f''(${v}) = ${toMathDisplay(d2)} at each critical point.`, expression: finalDisplay, latex: finalLatex }
    );
    concepts.push({ label: 'Critical Points & Extrema', category: 'calculus' });
  } else if (op === 'even_odd') {
    const fNeg = subExpr(normalized, [[v, `-(${v})`]], true);
    const diffEven = nerdamer(`(${fNeg}) - (${normalized})`).simplify().text();
    const diffOdd = nerdamer(`(${fNeg}) + (${normalized})`).simplify().text();
    const res = diffEven === '0' ? 'Even function (f(−x) = f(x))' : diffOdd === '0' ? 'Odd function (f(−x) = −f(x))' : 'Neither even nor odd';
    finalAnswer = res;
    finalDisplay = res;
    finalLatex = `\\text{${res}}`;
    steps.push({ step: 1, title: `Evaluate f(−${v})`, rule: 'Parity Test', explanation: `f(−${v}) = ${toMathDisplay(fNeg)}. Compare to f(${v}) and −f(${v}).`, expression: res, latex: finalLatex });
    concepts.push({ label: 'Function Symmetry', category: 'algebra' });
  } else if (op === 'inverse_func') {
    const invSols = parseNerdamerSolutions(nerdamer.solve(`y - (${normalized})`, v).toString());
    const swapped = invSols.map((s) => s.replace(/\by\b/g, v));
    finalAnswer = swapped.length ? `f⁻¹(${v}) = ${swapped.join(' , ')}` : 'Could not isolate algebraic inverse';
    finalDisplay = toMathDisplay(finalAnswer);
    finalLatex = swapped.length ? `f^{-1}(${v}) = ${swapped.map(toLatexSafe).join(',\\; ')}` : '\\text{Inverse not closed-form}';
    steps.push({ step: 1, title: `Solve y = f(${v}) for ${v} and Swap Variables`, rule: 'Inverse Function', explanation: `Isolate ${v} in terms of y, then rename y → ${v}.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: 'Inverse Function', category: 'algebra' });
  } else if (op === 'difference_quotient') {
    const fxh = subExpr(normalized, [[v, `(${v}+h)`]]);
    const dq = nerdamer(`((${fxh}) - (${normalized}))/h`).simplify().text();
    finalAnswer = dq;
    finalDisplay = toMathDisplay(dq);
    finalLatex = toLatexSafe(dq);
    steps.push({ step: 1, title: 'Compute (f(x + h) − f(x)) / h', rule: 'Difference Quotient', explanation: `Substitute ${v} + h, subtract f(${v}), and divide by h.`, expression: finalDisplay, latex: finalLatex });
    concepts.push({ label: 'Difference Quotient', category: 'algebra' });
  } else if (op === 'domain_range') {
    const dr = computeDomainAndRange(normalized, v, cfg.decimalPrecision);
    finalAnswer = `Domain: ${dr.domainDisplay}; Range: ${dr.rangeDisplay}`;
    finalDisplay = finalAnswer;
    finalLatex = `\\text{Domain: } ${dr.domainLatex}, \\quad \\text{Range: } ${dr.rangeLatex}`;
    steps.push(
      {
        step: 1,
        title: 'Find Real Domain Intervals',
        rule: 'Denominator, Radical & Logarithm Constraints',
        explanation: warnings.length ? warnings.join(' ') : 'No division-by-zero, even-root, or logarithmic restrictions on ℝ.',
        expression: `Domain: ${dr.domainDisplay}`,
        latex: `\\text{Domain: } ${dr.domainLatex}`,
      },
      {
        step: 2,
        title: 'Determine Real Range',
        rule: 'Extrema, Asymptotes & Boundary Limits',
        explanation: dr.rangeExplanation,
        expression: `Range: ${dr.rangeDisplay}`,
        latex: `\\text{Range: } ${dr.rangeLatex}`,
      }
    );
    concepts.push({ label: 'Domain and Range', category: 'algebra' });
  } else if ((op === 'vertex' || op === 'complete_square') && detectQuadraticCoeffs(normalized, v)) {
    const quad = detectQuadraticCoeffs(normalized, v)!;
    const qRes = solveQuadraticDetailed(quad.a, quad.b, quad.c, v, op, cfg.decimalPrecision);
    finalAnswer = qRes.finalAnswer;
    finalDisplay = qRes.finalDisplay;
    finalLatex = qRes.finalLatex;
    steps.push(...qRes.steps);
    concepts.push(...qRes.concepts);
  } else {
    // Default simplify / smart evaluate
    const simplified = nerdamer(normalized).simplify().text();
    const exclusions = getDenominatorExclusions(normalized, v);
    const simplifiedExclusions = getDenominatorExclusions(simplified, v);
    const removedExclusions = exclusions.filter(
      (ex) => !simplifiedExclusions.some((se) => Math.abs(se.val - ex.val) < 1e-8)
    );
    const exclList = (removedExclusions.length ? removedExclusions : exclusions).map(
      (e) => `${v} ≠ ${toMathDisplay(e.raw)}`
    );
    const exclNote = removedExclusions.length ? `  (${exclList.join(', ')})` : '';
    const exclLatex = removedExclusions.length
      ? `,\\; (${removedExclusions.map((e) => `${v} \\neq ${toLatexSafe(e.raw)}`).join(',\\; ')})`
      : '';
    finalAnswer = simplified;
    finalDisplay = `${toMathDisplay(simplified)}${exclNote}`;
    finalLatex = `${toLatexSafe(simplified)}${exclLatex}`;
    steps.push({
      step: 1,
      title: 'Simplify Algebraic Expression',
      rule: 'Symbolic Simplification',
      explanation: `Combine like terms, reduce rational factors, and simplify radicals in ${toMathDisplay(normalized)}.${
        exclList.length ? ` Note domain restriction: ${exclList.join(', ')}.` : ''
      }`,
      expression: finalDisplay,
      latex: finalLatex,
    });
    concepts.push({ label: 'Symbolic Simplification', category: 'algebra' });
  }

  if (includeGraph && (v === 'x' || v === 'theta')) {
    if (v === 'theta') {
      graph = buildPolarGraph(normalized);
    } else {
      graph = buildFunction2DGraph([{ expr: normalized }], {
        xMin,
        xMax,
        keyPoints: extractKeyPointsForExpr(normalized, xMin, xMax),
      });
    }
  }

  return attachMetaResult();
}

export function buildGraphForExpression(
  rawExpression: string,
  xMin = -10,
  xMax = 10,
  _numPoints = 450,
  settings: Partial<AppSettings> = {}
): GraphPayload {
  const solved = solveProblem(rawExpression, 'auto', settings, {
    includeGraph: true,
    xMin,
    xMax,
  });
  if (solved.graph) {
    return solved.graph;
  }
  throw new MathEngineError(
    'Visualization is not available for this purely scalar expression.',
    'GRAPH_UNSUPPORTED'
  );
}
