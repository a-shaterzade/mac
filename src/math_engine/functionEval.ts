import * as math from 'mathjs';
import { buildFunction2DGraph } from './graphing';
import {
  checkBalancedDelimiters,
  MathEngineError,
  toLatexSafe,
  toMathDisplay,
} from './normalizer';
import {
  AppSettings,
  ConceptItem,
  DEFAULT_SETTINGS,
  GraphPayload,
  MathResult,
  StepItem,
} from './types';
import { detectUnitExpression, solvePhysicalExpression } from './units';

const SUPPORTED_FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot',
  'asin', 'acos', 'atan', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  'abs', 'sqrt', 'cbrt', 'root', 'exp',
  'ln', 'log', 'log10', 'log2',
  'floor', 'ceil', 'round', 'sign',
  'min', 'max', 'factorial',
]);

const RESERVED_CONSTANTS = new Set(['pi', 'e']);

const BLOCKED_LEADING_KEYWORDS = new Set([
  'parametric',
  'polar',
  'piecewise',
  'Limit',
  'Sum',
  'Product',
  'Integral',
  'Derivative',
  'taylor',
  'Matrix',
  'vec',
  'mean',
  'median',
  'mode',
  'variance',
  'std',
  'quartiles',
  'iqr',
  'linreg',
  'binomial',
  'comb',
  'perm',
  'nCr',
  'nPr',
  'binompdf',
  'normalpdf',
  'conic',
  'distance',
  'midpoint',
  'slope',
]);

const SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '+', '⁻': '-',
};

const VALID_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface ParsedFunctionEval {
  funcName: string;
  params: string[];
  rawBody: string;
  normalizedBody: string;
  bodyNotes: string[];
  assignments: Array<{
    name: string;
    rawValue: string;
    normalizedValue: string;
    hasUnit: boolean;
  }>;
  assignmentMap: Record<string, { rawValue: string; normalizedValue: string; hasUnit: boolean }>;
  duplicateNotes: string[];
  hasUnits: boolean;
}

/**
 * Clean basic Unicode symbols / LaTeX shortcuts without touching comma structure
 * or splitting multi-letter variable names prematurely.
 */
function preprocessRawText(raw: string): string {
  let out = raw
    .replace(/\u200B|\u200C|\u200D|\uFEFF/g, '')
    .replace(/，/g, ',')
    .replace(/＝/g, '=')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/−|–|—/g, '-')
    .replace(/×|·/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/√\s*\(([^()]+)\)/g, 'sqrt($1)')
    .replace(/√\s*([0-9]+(?:\.[0-9]+)?|[A-Za-z_]\w*)/g, 'sqrt($1)')
    .replace(/([A-Za-z0-9_)\]])([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g, (_m, base, sup: string) => {
      const exp = Array.from(sup)
        .map((c) => SUPERSCRIPT_MAP[c] ?? c)
        .join('');
      return `${base}^(${exp})`;
    })
    .replace(/\\left|\\right/g, '')
    .replace(/\\cdot|\\times/g, '*')
    .replace(/\\div/g, '/')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)')
    .replace(/\\(arcsin|arccos|arctan|sin|cos|tan|sec|csc|cot|sinh|cosh|tanh|ln|log|exp|abs|floor|ceil|min|max)\b/g, '$1')
    .replace(/\*\*/g, '^')
    .trim();

  // Convert standalone |expr| pairs only when clearly used as abs (never touching single pipe separators)
  const pipeCount = (out.match(/\|/g) || []).length;
  if (pipeCount >= 2 && pipeCount % 2 === 0) {
    for (let pass = 0; pass < 6; pass++) {
      const next = out.replace(/\|([^|=<>]+)\|/g, 'abs($1)');
      if (next === out) break;
      out = next;
    }
  }
  return out;
}

/**
 * Split a string on commas that appear strictly at delimiter depth 0.
 */
export function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let start = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === ',' && depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(input.slice(start).trim());
  return parts;
}

function findTopLevelEquals(input: string): number[] {
  const indices: number[] = [];
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1);
    else if (ch === '=' && depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
      // ignore ==, !=, <=, >=
      const prev = input[i - 1];
      const next = input[i + 1];
      if (prev === '!' || prev === '<' || prev === '>' || prev === '=' || next === '=') continue;
      indices.push(i);
    }
  }
  return indices;
}

/**
 * Returns true if the input matches Function Definition + Variable Assignment mode,
 * e.g. `f(x)=sin(x^2)+abs(x), x=7` or `f(x,y)=x^2+y^2, x=3, y=4`.
 * Leaves plain `f(x)=x^2` (with no top-level comma) and built-in commands untouched.
 */
export function isFunctionEvalInput(raw: string): boolean {
  const cleaned = preprocessRawText(raw);
  if (!cleaned) return false;

  const segments = splitTopLevelCommas(cleaned);
  if (segments.length < 2) return false;

  const head = segments[0];
  const eqPositions = findTopLevelEquals(head);
  if (eqPositions.length === 0) return false;

  const lhs = head.slice(0, eqPositions[0]).trim();
  const callMatch = lhs.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]*)\)$/);
  if (!callMatch) return false;

  const funcName = callMatch[1];
  if (BLOCKED_LEADING_KEYWORDS.has(funcName) || SUPPORTED_FUNCTIONS.has(funcName)) {
    return false;
  }

  return true;
}

/**
 * Apply safe implicit multiplication inside a function body knowing the exact declared parameters.
 * Also handles pasted superscript-stripped monomials like `x2` -> `x^2` when `x` is a declared
 * single-letter parameter and `x2` itself is not a declared parameter.
 */
function normalizeFunctionBody(
  body: string,
  params: Set<string>,
  implicitMult: boolean
): { normalized: string; notes: string[] } {
  const notes: string[] = [];
  const tokenRe =
    /([0-9]+(?:\.[0-9]+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\^|<=|>=|!=|==|[+\-*/(),[\]{}=<>!])/g;

  const tokens: Array<{ type: 'num' | 'id' | 'op'; val: string }> = [];
  let m: RegExpExecArray | null;
  let lastIndex = 0;

  while ((m = tokenRe.exec(body)) !== null) {
    if (m.index > lastIndex) {
      const gap = body.slice(lastIndex, m.index).trim();
      if (gap) {
        throw new MathEngineError(
          `Unexpected character '${gap}' in function expression.`,
          'INVALID_SYNTAX'
        );
      }
    }
    lastIndex = tokenRe.lastIndex;
    if (m[1]) tokens.push({ type: 'num', val: m[1] });
    else if (m[2]) tokens.push({ type: 'id', val: m[2] });
    else if (m[3]) tokens.push({ type: 'op', val: m[3] });
  }

  if (lastIndex < body.length) {
    const tail = body.slice(lastIndex).trim();
    if (tail) {
      throw new MathEngineError(
        `Unexpected character '${tail}' in function expression.`,
        'INVALID_SYNTAX'
      );
    }
  }

  if (!tokens.length) {
    throw new MathEngineError('Function body cannot be empty.', 'INVALID_FUNCTION');
  }

  const expanded: Array<{ type: 'num' | 'id' | 'op'; val: string }> = [];
  const interpretedNotes = new Set<string>();

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = tokens[i + 1];
    const isCall = next?.val === '(';

    if (
      tok.type === 'id' &&
      !isCall &&
      !params.has(tok.val) &&
      !SUPPORTED_FUNCTIONS.has(tok.val) &&
      !RESERVED_CONSTANTS.has(tok.val)
    ) {
      // Case 1: pasted superscript-stripped power on a declared single-letter param, e.g. `x2` -> `x^2`
      const powerMatch = tok.val.match(/^([A-Za-z])([2-9]\d*)$/);
      if (powerMatch && params.has(powerMatch[1])) {
        const [, varChar, expDigits] = powerMatch;
        interpretedNotes.add(`Interpreted "${tok.val}" as "${varChar}^${expDigits}".`);
        expanded.push({ type: 'id', val: varChar });
        expanded.push({ type: 'op', val: '^' });
        expanded.push({ type: 'num', val: expDigits });
        continue;
      }

      // Case 2: implicit multiplication of single-letter declared params / constants, e.g. `xy` -> `x * y`
      if (
        implicitMult &&
        tok.val.length >= 2 &&
        /^[A-Za-z]+$/.test(tok.val) &&
        Array.from(tok.val).every((ch) => params.has(ch) || RESERVED_CONSTANTS.has(ch))
      ) {
        for (const ch of tok.val) {
          expanded.push({ type: 'id', val: ch });
        }
        continue;
      }
    }

    expanded.push(tok);
  }

  notes.push(...interpretedNotes);

  if (!implicitMult) {
    return { normalized: expanded.map((t) => t.val).join(''), notes };
  }

  const out: string[] = [];
  for (let i = 0; i < expanded.length; i++) {
    const cur = expanded[i];
    const prev = i > 0 ? expanded[i - 1] : null;
    if (prev) {
      const prevEndsExpr =
        prev.type === 'num' || prev.type === 'id' || prev.val === ')' || prev.val === '!';
      const curStartsExpr = cur.type === 'num' || cur.type === 'id' || cur.val === '(';
      const isFnCall =
        prev.type === 'id' && SUPPORTED_FUNCTIONS.has(prev.val) && cur.val === '(';
      if (prevEndsExpr && curStartsExpr && !isFnCall) {
        out.push('*');
      }
    }
    out.push(cur.val);
  }

  return { normalized: out.join(''), notes };
}

function toNumberSafe(val: unknown, contextLabel: string): number {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) {
      throw new MathEngineError(
        `Result is not a finite real number (${contextLabel}).`,
        'NON_FINITE_RESULT'
      );
    }
    return val;
  }
  if (val && typeof val === 'object' && 're' in val && 'im' in val) {
    const c = val as { re: number; im: number };
    if (Math.abs(c.im) < 1e-12 && Number.isFinite(c.re)) {
      return c.re;
    }
    throw new MathEngineError(
      `Result is complex / not real (${contextLabel}).`,
      'DOMAIN_ERROR'
    );
  }
  throw new MathEngineError(
    `Expression could not be evaluated to a real number (${contextLabel}).`,
    'EVAL_ERROR'
  );
}

function toTrigAngle(x: number, angleMode: AppSettings['angleMode']): number {
  return angleMode === 'degrees' ? (x * Math.PI) / 180 : x;
}

function fromTrigAngle(rad: number, angleMode: AppSettings['angleMode']): number {
  return angleMode === 'degrees' ? (rad * 180) / Math.PI : rad;
}

function evalRealAst(
  node: math.MathNode,
  env: Record<string, number>,
  angleMode: AppSettings['angleMode']
): number {
  if (node.type === 'ConstantNode') {
    const cn = node as math.ConstantNode;
    const n = Number(cn.value);
    if (!Number.isFinite(n)) {
      throw new MathEngineError(`Invalid numeric constant '${String(cn.value)}'.`, 'INVALID_SYNTAX');
    }
    return n;
  }

  if (node.type === 'ParenthesisNode') {
    const pn = node as math.ParenthesisNode;
    return evalRealAst(pn.content, env, angleMode);
  }

  if (node.type === 'SymbolNode') {
    const sn = node as math.SymbolNode;
    const name = sn.name;
    if (name === 'pi') return Math.PI;
    if (name === 'e') return Math.E;
    if (Object.prototype.hasOwnProperty.call(env, name)) {
      return env[name];
    }
    throw new MathEngineError(
      `Unknown variable or identifier '${name}' in function expression.`,
      'UNKNOWN_VARIABLE'
    );
  }

  if (node.type === 'OperatorNode') {
    const op = node as math.OperatorNode;
    const args = op.args;

    if (op.fn === 'unaryMinus') {
      return -evalRealAst(args[0], env, angleMode);
    }
    if (op.fn === 'unaryPlus') {
      return +evalRealAst(args[0], env, angleMode);
    }
    if (op.fn === 'factorial') {
      const n = evalRealAst(args[0], env, angleMode);
      return evalFactorial(n);
    }

    if (args.length !== 2) {
      throw new MathEngineError(`Unsupported operator '${op.op}'.`, 'INVALID_SYNTAX');
    }

    const a = evalRealAst(args[0], env, angleMode);
    const b = evalRealAst(args[1], env, angleMode);

    switch (op.op) {
      case '+':
        return toNumberSafe(a + b, 'addition');
      case '-':
        return toNumberSafe(a - b, 'subtraction');
      case '*':
        return toNumberSafe(a * b, 'multiplication');
      case '/':
        if (b === 0) {
          throw new MathEngineError(
            'Division by zero is undefined.',
            'DIVISION_BY_ZERO'
          );
        }
        return toNumberSafe(a / b, 'division');
      case '^':
        if (a === 0 && b < 0) {
          throw new MathEngineError(
            `Division by zero: 0 cannot be raised to negative exponent ${b}.`,
            'DIVISION_BY_ZERO'
          );
        }
        if (a < 0 && !Number.isInteger(b)) {
          // Check odd integer rational exponent like (-8)^(1/3)
          const inv = 1 / b;
          const roundedInv = Math.round(inv);
          if (Math.abs(inv - roundedInv) < 1e-10 && Math.abs(roundedInv) % 2 === 1) {
            return toNumberSafe(-Math.pow(Math.abs(a), b), 'odd root of negative');
          }
          throw new MathEngineError(
            `Domain error: (${a})^(${b}) is not a real number (even or fractional root of a negative base).`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(Math.pow(a, b), `${a}^${b}`);
      default:
        throw new MathEngineError(`Unsupported operator '${op.op}'.`, 'INVALID_SYNTAX');
    }
  }

  if (node.type === 'FunctionNode') {
    const fnNode = node as math.FunctionNode;
    const fnName = fnNode.fn.name;

    if (!SUPPORTED_FUNCTIONS.has(fnName)) {
      throw new MathEngineError(
        `Unknown or unsupported function '${fnName}()'.`,
        'UNKNOWN_FUNCTION'
      );
    }

    const argVals = fnNode.args.map((a) => evalRealAst(a, env, angleMode));

    const requireArity = (count: number) => {
      if (argVals.length !== count) {
        throw new MathEngineError(
          `Function '${fnName}()' expects ${count} argument${count === 1 ? '' : 's'}, received ${argVals.length}.`,
          'INVALID_ARITY'
        );
      }
    };

    switch (fnName) {
      case 'sin': {
        requireArity(1);
        const r = toTrigAngle(argVals[0], angleMode);
        const v = Math.sin(r);
        return Math.abs(v) < 1e-15 ? 0 : toNumberSafe(v, 'sin');
      }
      case 'cos': {
        requireArity(1);
        const r = toTrigAngle(argVals[0], angleMode);
        const v = Math.cos(r);
        return Math.abs(v) < 1e-15 ? 0 : toNumberSafe(v, 'cos');
      }
      case 'tan': {
        requireArity(1);
        const r = toTrigAngle(argVals[0], angleMode);
        if (Math.abs(Math.cos(r)) < 1e-12) {
          throw new MathEngineError(
            `Domain error: tan(${formatNumericShort(argVals[0])}) is undefined (asymptote where cos = 0).`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(Math.tan(r), 'tan');
      }
      case 'sec': {
        requireArity(1);
        const r = toTrigAngle(argVals[0], angleMode);
        if (Math.abs(Math.cos(r)) < 1e-12) {
          throw new MathEngineError(
            `Domain error: sec(${formatNumericShort(argVals[0])}) is undefined (cos = 0).`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(1 / Math.cos(r), 'sec');
      }
      case 'csc': {
        requireArity(1);
        const r = toTrigAngle(argVals[0], angleMode);
        if (Math.abs(Math.sin(r)) < 1e-12) {
          throw new MathEngineError(
            `Domain error: csc(${formatNumericShort(argVals[0])}) is undefined (sin = 0).`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(1 / Math.sin(r), 'csc');
      }
      case 'cot': {
        requireArity(1);
        const r = toTrigAngle(argVals[0], angleMode);
        if (Math.abs(Math.sin(r)) < 1e-12) {
          throw new MathEngineError(
            `Domain error: cot(${formatNumericShort(argVals[0])}) is undefined (sin = 0).`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(Math.cos(r) / Math.sin(r), 'cot');
      }
      case 'asin':
      case 'arcsin': {
        requireArity(1);
        if (argVals[0] < -1 || argVals[0] > 1) {
          throw new MathEngineError(
            `Domain error: ${fnName}(${formatNumericShort(argVals[0])}) is undefined — input must satisfy -1 ≤ x ≤ 1.`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(fromTrigAngle(Math.asin(argVals[0]), angleMode), fnName);
      }
      case 'acos':
      case 'arccos': {
        requireArity(1);
        if (argVals[0] < -1 || argVals[0] > 1) {
          throw new MathEngineError(
            `Domain error: ${fnName}(${formatNumericShort(argVals[0])}) is undefined — input must satisfy -1 ≤ x ≤ 1.`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(fromTrigAngle(Math.acos(argVals[0]), angleMode), fnName);
      }
      case 'atan':
      case 'arctan': {
        requireArity(1);
        return toNumberSafe(fromTrigAngle(Math.atan(argVals[0]), angleMode), fnName);
      }
      case 'sinh':
        requireArity(1);
        return toNumberSafe(Math.sinh(argVals[0]), 'sinh');
      case 'cosh':
        requireArity(1);
        return toNumberSafe(Math.cosh(argVals[0]), 'cosh');
      case 'tanh':
        requireArity(1);
        return toNumberSafe(Math.tanh(argVals[0]), 'tanh');
      case 'asinh':
        requireArity(1);
        return toNumberSafe(Math.asinh(argVals[0]), 'asinh');
      case 'acosh':
        requireArity(1);
        if (argVals[0] < 1) {
          throw new MathEngineError(
            `Domain error: acosh(${formatNumericShort(argVals[0])}) requires x ≥ 1.`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(Math.acosh(argVals[0]), 'acosh');
      case 'atanh':
        requireArity(1);
        if (argVals[0] <= -1 || argVals[0] >= 1) {
          throw new MathEngineError(
            `Domain error: atanh(${formatNumericShort(argVals[0])}) requires -1 < x < 1.`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(Math.atanh(argVals[0]), 'atanh');
      case 'abs':
        requireArity(1);
        return Math.abs(argVals[0]);
      case 'sqrt':
        requireArity(1);
        if (argVals[0] < 0) {
          throw new MathEngineError(
            `Domain error: sqrt(${formatNumericShort(argVals[0])}) is undefined in the real domain (negative input).`,
            'DOMAIN_ERROR'
          );
        }
        return Math.sqrt(argVals[0]);
      case 'cbrt':
        requireArity(1);
        return Math.cbrt(argVals[0]);
      case 'root': {
        requireArity(2);
        const [radicand, degree] = argVals;
        if (degree === 0) {
          throw new MathEngineError('Root degree cannot be zero.', 'DOMAIN_ERROR');
        }
        if (radicand < 0) {
          if (Number.isInteger(degree) && Math.abs(degree) % 2 === 1) {
            return -Math.pow(Math.abs(radicand), 1 / degree);
          }
          throw new MathEngineError(
            `Domain error: even or non-integer root of negative number ${formatNumericShort(radicand)} is not real.`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(Math.pow(radicand, 1 / degree), 'root');
      }
      case 'exp':
        requireArity(1);
        return toNumberSafe(Math.exp(argVals[0]), 'exp');
      case 'ln':
        requireArity(1);
        if (argVals[0] <= 0) {
          throw new MathEngineError(
            `Domain error: ln(${formatNumericShort(argVals[0])}) is undefined — argument must be greater than 0.`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(Math.log(argVals[0]), 'ln');
      case 'log':
        if (argVals.length === 1) {
          if (argVals[0] <= 0) {
            throw new MathEngineError(
              `Domain error: log(${formatNumericShort(argVals[0])}) is undefined — argument must be greater than 0.`,
              'DOMAIN_ERROR'
            );
          }
          return toNumberSafe(Math.log(argVals[0]), 'log');
        }
        if (argVals.length === 2) {
          const [x, base] = argVals;
          if (x <= 0) {
            throw new MathEngineError(
              `Domain error: log(${formatNumericShort(x)}, ${formatNumericShort(base)}) requires argument > 0.`,
              'DOMAIN_ERROR'
            );
          }
          if (base <= 0 || base === 1) {
            throw new MathEngineError(
              `Domain error: logarithm base must satisfy base > 0 and base ≠ 1 (got ${formatNumericShort(base)}).`,
              'DOMAIN_ERROR'
            );
          }
          return toNumberSafe(Math.log(x) / Math.log(base), 'log');
        }
        throw new MathEngineError(
          `Function 'log()' expects 1 or 2 arguments, received ${argVals.length}.`,
          'INVALID_ARITY'
        );
      case 'log10':
        requireArity(1);
        if (argVals[0] <= 0) {
          throw new MathEngineError(
            `Domain error: log10(${formatNumericShort(argVals[0])}) is undefined — argument must be greater than 0.`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(Math.log10(argVals[0]), 'log10');
      case 'log2':
        requireArity(1);
        if (argVals[0] <= 0) {
          throw new MathEngineError(
            `Domain error: log2(${formatNumericShort(argVals[0])}) is undefined — argument must be greater than 0.`,
            'DOMAIN_ERROR'
          );
        }
        return toNumberSafe(Math.log2(argVals[0]), 'log2');
      case 'floor':
        requireArity(1);
        return Math.floor(argVals[0]);
      case 'ceil':
        requireArity(1);
        return Math.ceil(argVals[0]);
      case 'round':
        if (argVals.length === 1) return Math.round(argVals[0]);
        if (argVals.length === 2) {
          const decimals = argVals[1];
          if (!Number.isInteger(decimals) || decimals < 0 || decimals > 15) {
            throw new MathEngineError(
              'round(x, decimals) requires an integer decimal count between 0 and 15.',
              'DOMAIN_ERROR'
            );
          }
          const factor = Math.pow(10, decimals);
          return Math.round(argVals[0] * factor) / factor;
        }
        throw new MathEngineError(
          `Function 'round()' expects 1 or 2 arguments, received ${argVals.length}.`,
          'INVALID_ARITY'
        );
      case 'sign':
        requireArity(1);
        return Math.sign(argVals[0]);
      case 'min':
        if (argVals.length < 1) {
          throw new MathEngineError("Function 'min()' requires at least 1 argument.", 'INVALID_ARITY');
        }
        return Math.min(...argVals);
      case 'max':
        if (argVals.length < 1) {
          throw new MathEngineError("Function 'max()' requires at least 1 argument.", 'INVALID_ARITY');
        }
        return Math.max(...argVals);
      case 'factorial':
        requireArity(1);
        return evalFactorial(argVals[0]);
      default:
        throw new MathEngineError(`Unsupported function '${fnName}()'.`, 'UNKNOWN_FUNCTION');
    }
  }

  throw new MathEngineError(`Unsupported syntax element '${node.type}'.`, 'INVALID_SYNTAX');
}

function evalFactorial(n: number): number {
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    throw new MathEngineError(
      `Domain error: factorial(${formatNumericShort(n)}) is only defined for non-negative integers (0, 1, 2, ...).`,
      'DOMAIN_ERROR'
    );
  }
  if (n > 170) {
    throw new MathEngineError(
      `Overflow error: factorial(${n}) exceeds double-precision floating-point limit.`,
      'OVERFLOW_ERROR'
    );
  }
  let acc = 1;
  for (let i = 2; i <= n; i++) acc *= i;
  return acc;
}

function collectAstIdentifiers(
  node: math.MathNode,
  freeVars: Set<string>,
  usedFunctions: Set<string>
): void {
  if (node.type === 'SymbolNode') {
    const name = (node as math.SymbolNode).name;
    if (!RESERVED_CONSTANTS.has(name)) {
      freeVars.add(name);
    }
    return;
  }
  if (node.type === 'FunctionNode') {
    const fn = node as math.FunctionNode;
    usedFunctions.add(fn.fn.name);
    for (const arg of fn.args) {
      collectAstIdentifiers(arg, freeVars, usedFunctions);
    }
    return;
  }
  node.forEach((child) => collectAstIdentifiers(child, freeVars, usedFunctions));
}

function substituteTokensForDisplay(
  expr: string,
  replacements: Record<string, string>
): string {
  return expr.replace(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g, (match) => {
    if (Object.prototype.hasOwnProperty.call(replacements, match)) {
      const rep = replacements[match].trim();
      return `(${rep})`;
    }
    return match;
  });
}

function substituteAstForDisplay(
  node: math.MathNode,
  replacements: Record<string, string>
): string {
  const transformed = node.transform((child) => {
    if (child.type === 'SymbolNode') {
      const sn = child as math.SymbolNode;
      if (Object.prototype.hasOwnProperty.call(replacements, sn.name)) {
        const rep = replacements[sn.name].trim();
        const needsWrap = /^[-+]/.test(rep) || /[+\-*/^\s]/.test(rep);
        const parsedRep = math.parse(needsWrap ? `(${rep})` : rep);
        return needsWrap ? new math.ParenthesisNode(parsedRep) : parsedRep;
      }
    }
    return child;
  });
  return transformed.toString({ parenthesis: 'auto' });
}

function formatNumericShort(n: number, precision = 10): string {
  if (Number.isInteger(n)) return String(n);
  if (Math.abs(n) < 1e-12) return '0';
  return Number(n.toPrecision(precision)).toString();
}

function formatNumericDisplay(n: number, precision: number): string {
  if (Object.is(n, -0) || Math.abs(n) < 1e-14) return '0';
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const fixed = Number(n.toFixed(precision));
  return Number.isFinite(fixed) ? fixed.toString() : String(n);
}

function tryExactFraction(val: number): string | undefined {
  if (!Number.isFinite(val) || Number.isInteger(val) || Math.abs(val) > 1e6) return undefined;
  try {
    const f = math.fraction(val) as unknown as { s: number | bigint; n: number | bigint; d: number | bigint };
    const den = Number(f.d);
    const num = Number(f.n) * Number(f.s);
    if (den > 1 && den <= 1000 && Math.abs(num / den - val) < 1e-9) {
      return `${num}/${den}`;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function parseFunctionEvaluationInput(
  raw: string,
  options: { implicitMult?: boolean; angleMode?: AppSettings['angleMode'] } = {}
): ParsedFunctionEval {
  const implicitMult = options.implicitMult ?? true;
  const angleMode = options.angleMode ?? 'radians';

  const balErr = checkBalancedDelimiters(raw);
  if (balErr) {
    throw new MathEngineError(balErr, 'UNBALANCED_PARENS');
  }

  const cleaned = preprocessRawText(raw);
  const segments = splitTopLevelCommas(cleaned);
  if (segments.length < 2) {
    throw new MathEngineError(
      'Invalid format. Use: f(x)=expression, x=value (comma-separated variable assignments).',
      'INVALID_FUNCTION'
    );
  }

  const defPart = segments[0];
  const eqPositions = findTopLevelEquals(defPart);
  if (eqPositions.length !== 1) {
    throw new MathEngineError(
      'Invalid function definition before the first comma. Expected format: f(x)=expression.',
      'INVALID_FUNCTION'
    );
  }

  const signature = defPart.slice(0, eqPositions[0]).trim();
  const rawBody = defPart.slice(eqPositions[0] + 1).trim();

  const sigMatch = signature.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)$/);
  if (!sigMatch) {
    throw new MathEngineError(
      `Invalid function signature '${signature}'. Expected format: f(x) or f(x, y).`,
      'INVALID_FUNCTION'
    );
  }

  const funcName = sigMatch[1];
  const rawParamsStr = sigMatch[2].trim();

  if (SUPPORTED_FUNCTIONS.has(funcName)) {
    throw new MathEngineError(
      `Function name '${funcName}' conflicts with a built-in math function.`,
      'INVALID_FUNCTION'
    );
  }
  if (!rawParamsStr) {
    throw new MathEngineError(
      `Function '${funcName}()' must declare at least one parameter.`,
      'INVALID_FUNCTION'
    );
  }

  const params = rawParamsStr.split(',').map((p) => p.trim());
  const paramSet = new Set<string>();
  for (const p of params) {
    if (!p || !VALID_IDENT_RE.test(p)) {
      throw new MathEngineError(
        `Invalid parameter name '${p || '(empty)'}' in function '${funcName}(${rawParamsStr})'.`,
        'INVALID_FUNCTION'
      );
    }
    if (SUPPORTED_FUNCTIONS.has(p) || RESERVED_CONSTANTS.has(p)) {
      throw new MathEngineError(
        `Parameter name '${p}' conflicts with a reserved math function or constant.`,
        'INVALID_FUNCTION'
      );
    }
    if (paramSet.has(p)) {
      throw new MathEngineError(
        `Duplicate parameter '${p}' in function signature '${funcName}(${rawParamsStr})'.`,
        'INVALID_FUNCTION'
      );
    }
    paramSet.add(p);
  }

  if (!rawBody) {
    throw new MathEngineError(
      `Function '${funcName}(${params.join(', ')})' has an empty expression body.`,
      'INVALID_FUNCTION'
    );
  }

  const { normalized: normalizedBody, notes: bodyNotes } = normalizeFunctionBody(
    rawBody,
    paramSet,
    implicitMult
  );

  // Validate assignments (strict: no empty segments, missing '=', duplicate contradictory values)
  const assignmentSegments = segments.slice(1);
  const assignments: ParsedFunctionEval['assignments'] = [];
  const assignmentMap: ParsedFunctionEval['assignmentMap'] = {};
  const numericValuesSeen = new Map<string, number>();
  const duplicateNotes: string[] = [];
  let hasUnits = false;

  for (const seg of assignmentSegments) {
    if (!seg) {
      throw new MathEngineError(
        'Incomplete variable assignment: found empty entry after comma.',
        'INCOMPLETE_ASSIGNMENT'
      );
    }
    const eqs = findTopLevelEquals(seg);
    if (eqs.length !== 1) {
      throw new MathEngineError(
        `Invalid variable assignment '${seg}'. Expected format: variable=value.`,
        'INVALID_ASSIGNMENT'
      );
    }
    const varName = seg.slice(0, eqs[0]).trim();
    const rawVal = seg.slice(eqs[0] + 1).trim();

    if (!varName || !VALID_IDENT_RE.test(varName)) {
      throw new MathEngineError(
        `Invalid variable name '${varName || '(empty)'}' in assignment '${seg}'.`,
        'INVALID_ASSIGNMENT'
      );
    }
    if (!rawVal) {
      throw new MathEngineError(
        `Missing value for variable '${varName}' in assignment '${seg}'.`,
        'INCOMPLETE_ASSIGNMENT'
      );
    }

    const segHasUnit = detectUnitExpression(rawVal);
    if (segHasUnit) hasUnits = true;

    let normalizedVal = rawVal;
    let evaluatedNum: number | null = null;

    if (!segHasUnit) {
      const valNorm = normalizeFunctionBody(rawVal, new Set<string>(), implicitMult);
      normalizedVal = valNorm.normalized;
      try {
        const valAst = math.parse(normalizedVal);
        evaluatedNum = evalRealAst(valAst, {}, angleMode);
      } catch (err) {
        if (err instanceof MathEngineError) {
          throw new MathEngineError(
            `Invalid value for '${varName}': ${err.message}`,
            err.code
          );
        }
        throw new MathEngineError(
          `Could not parse value '${rawVal}' assigned to variable '${varName}'.`,
          'INVALID_ASSIGNMENT'
        );
      }
    }

    if (Object.prototype.hasOwnProperty.call(assignmentMap, varName)) {
      const prev = assignmentMap[varName];
      const prevNum = numericValuesSeen.get(varName);
      if (!segHasUnit && !prev.hasUnit && evaluatedNum !== null && prevNum !== undefined) {
        if (Math.abs(evaluatedNum - prevNum) > 1e-12) {
          throw new MathEngineError(
            `Conflicting duplicate assignments for '${varName}': ${prev.rawValue} and ${rawVal}.`,
            'DUPLICATE_VARIABLE'
          );
        }
        duplicateNotes.push(`Variable '${varName}' was assigned identical value (${rawVal}) more than once.`);
      } else if (prev.rawValue.replace(/\s+/g, '') !== rawVal.replace(/\s+/g, '')) {
        throw new MathEngineError(
          `Conflicting duplicate assignments for '${varName}': ${prev.rawValue} and ${rawVal}.`,
          'DUPLICATE_VARIABLE'
        );
      } else {
        duplicateNotes.push(`Variable '${varName}' was assigned identical value (${rawVal}) more than once.`);
      }
      continue;
    }

    assignmentMap[varName] = { rawValue: rawVal, normalizedValue: normalizedVal, hasUnit: segHasUnit };
    assignments.push({
      name: varName,
      rawValue: rawVal,
      normalizedValue: normalizedVal,
      hasUnit: segHasUnit,
    });
    if (evaluatedNum !== null) {
      numericValuesSeen.set(varName, evaluatedNum);
    }
  }

  // Check extra assigned variables not in function signature
  const extraVars = assignments
    .map((a) => a.name)
    .filter((name) => !paramSet.has(name));
  if (extraVars.length > 0) {
    throw new MathEngineError(
      `Extra variable${extraVars.length > 1 ? 's' : ''} assigned but not declared in ${funcName}(${params.join(', ')}): ${extraVars.join(', ')}.`,
      'EXTRA_VARIABLE'
    );
  }

  // Check missing declared variables
  const missingVars = params.filter((p) => !Object.prototype.hasOwnProperty.call(assignmentMap, p));
  if (missingVars.length > 0) {
    throw new MathEngineError(
      `Missing value${missingVars.length > 1 ? 's' : ''} for declared variable${missingVars.length > 1 ? 's' : ''}: ${missingVars.join(', ')}.`,
      'MISSING_VARIABLE'
    );
  }

  // Parse body AST & strictly reject unknown functions / unknown free variables
  let bodyAst: math.MathNode;
  try {
    bodyAst = math.parse(normalizedBody);
  } catch (err) {
    throw new MathEngineError(
      `Syntax error in function body '${rawBody}': ${err instanceof Error ? err.message : 'Unable to parse.'}`,
      'INVALID_SYNTAX'
    );
  }

  const freeVars = new Set<string>();
  const usedFunctions = new Set<string>();
  collectAstIdentifiers(bodyAst, freeVars, usedFunctions);

  for (const fn of usedFunctions) {
    if (!SUPPORTED_FUNCTIONS.has(fn)) {
      throw new MathEngineError(
        `Unknown or unsupported function '${fn}()' in expression.`,
        'UNKNOWN_FUNCTION'
      );
    }
  }

  const unknownVars = Array.from(freeVars).filter((v) => !paramSet.has(v));
  if (unknownVars.length > 0) {
    throw new MathEngineError(
      `Unknown variable${unknownVars.length > 1 ? 's' : ''} in function body not declared in ${funcName}(${params.join(', ')}): ${unknownVars.join(', ')}.`,
      'UNKNOWN_VARIABLE'
    );
  }

  return {
    funcName,
    params,
    rawBody,
    normalizedBody,
    bodyNotes,
    assignments,
    assignmentMap,
    duplicateNotes,
    hasUnits,
  };
}

export function evaluateFunctionDefinition(
  rawExpression: string,
  settings: Partial<AppSettings> = {},
  options: {
    includeGraph?: boolean;
    xMin?: number;
    xMax?: number;
    unitMode?: 'auto' | 'custom';
    targetUnit?: string;
  } = {}
): MathResult {
  const start = performance.now();
  const cfg: AppSettings = { ...DEFAULT_SETTINGS, ...settings };
  const includeGraph = options.includeGraph ?? true;

  const parsed = parseFunctionEvaluationInput(rawExpression, {
    implicitMult: cfg.implicitMultiplication,
    angleMode: cfg.angleMode,
  });

  const bodyAst = math.parse(parsed.normalizedBody);
  const warnings: string[] = [...parsed.bodyNotes, ...parsed.duplicateNotes];

  const orderedVarList = parsed.params.map((p) => {
    const a = parsed.assignmentMap[p];
    return `${p} = ${a.rawValue}`;
  });
  const defDisplay = `${parsed.funcName}(${parsed.params.join(', ')}) = ${toMathDisplay(parsed.normalizedBody)}`;
  const argsDisplay = parsed.params.map((p) => parsed.assignmentMap[p].rawValue).join(', ');
  const subRawReplacements: Record<string, string> = {};
  for (const p of parsed.params) {
    subRawReplacements[p] = parsed.assignmentMap[p].normalizedValue;
  }

  const substitutedRaw = parsed.hasUnits
    ? substituteTokensForDisplay(parsed.normalizedBody, subRawReplacements)
    : substituteAstForDisplay(bodyAst, subRawReplacements);
  const substitutedDisplay = parsed.hasUnits ? substitutedRaw : toMathDisplay(substitutedRaw);

  // Detect used function families for concept tags
  const usedFns = new Set<string>();
  const dummyVars = new Set<string>();
  collectAstIdentifiers(bodyAst, dummyVars, usedFns);

  const concepts: ConceptItem[] = [
    { label: 'Function Evaluation', category: 'algebra' },
    { label: 'Variable Substitution', category: 'algebra' },
  ];
  const hasTrig = Array.from(usedFns).some((f) =>
    ['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'asin', 'acos', 'atan', 'arcsin', 'arccos', 'arctan'].includes(f)
  );
  if (hasTrig) concepts.push({ label: 'Trigonometry', category: 'trigonometry' });
  if (Array.from(usedFns).some((f) => ['sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh'].includes(f))) {
    concepts.push({ label: 'Hyperbolic Functions', category: 'calculus' });
  }
  if (Array.from(usedFns).some((f) => ['ln', 'log', 'log10', 'log2', 'exp'].includes(f))) {
    concepts.push({ label: 'Logarithms & Exponentials', category: 'algebra' });
  }
  if (Array.from(usedFns).some((f) => ['sqrt', 'cbrt', 'root'].includes(f))) {
    concepts.push({ label: 'Radicals & Roots', category: 'algebra' });
  }
  if (parsed.params.length > 1) {
    concepts.push({ label: 'Multivariate Functions', category: 'algebra' });
  }

  const lhsDefLatex = `${parsed.funcName}\\left(${parsed.params.join(', ')}\\right)`;
  const lhsEvalLatex = `${parsed.funcName}\\left(${argsDisplay}\\right)`;
  const varsLatex = orderedVarList
    .map((s) => s.replace(/\[/g, '\\,[\\text{').replace(/\]/g, '}]'))
    .join(',\\; ');

  // Unit-bearing branch: delegate dimensional evaluation cleanly to units.ts
  if (parsed.hasUnits) {
    const unitRes = solvePhysicalExpression(substitutedRaw, cfg, {
      unitMode: options.unitMode,
      targetUnit: options.targetUnit,
    });
    const steps: StepItem[] = [
      {
        step: 1,
        title: 'Function Definition',
        rule: 'Declaration',
        explanation: `Extracted function ${parsed.funcName} with parameter${parsed.params.length > 1 ? 's' : ''}: ${parsed.params.join(', ')}.`,
        expression: defDisplay,
        latex: `${lhsDefLatex} = ${toLatexSafe(parsed.normalizedBody)}`,
      },
      {
        step: 2,
        title: 'Assigned Variables',
        rule: 'Parameter Binding',
        explanation: 'Identified variable values with physical units.',
        expression: orderedVarList.join(', '),
        latex: varsLatex,
      },
      {
        step: 3,
        title: 'Substitute Into Function',
        rule: 'Substitution',
        explanation: `Substitute ${orderedVarList.join(', ')} into ${parsed.funcName}(${parsed.params.join(', ')}).`,
        expression: `${parsed.funcName}(${argsDisplay}) = ${substitutedDisplay}`,
        latex: `${lhsEvalLatex.replace(/\[/g, '\\,[\\text{').replace(/\]/g, '}]')} = ${substitutedDisplay.replace(/\[/g, '\\,[\\text{').replace(/\]/g, '}]')}`,
      },
      ...unitRes.steps.map((s, idx) => ({ ...s, step: idx + 4 })),
    ];

    return {
      ...unitRes,
      original_expression: rawExpression.trim(),
      normalized_expression: `${parsed.funcName}(${parsed.params.join(', ')})=${parsed.normalizedBody}, ${orderedVarList.join(', ')}`,
      parsed_expression: `${parsed.funcName}(${argsDisplay}) = ${substitutedRaw}`,
      display_expression: `${parsed.funcName}(${argsDisplay}) = ${substitutedDisplay}`,
      latex_expression: `${lhsEvalLatex.replace(/\[/g, '\\,[\\text{').replace(/\]/g, '}]')} = ${substitutedDisplay.replace(/\[/g, '\\,[\\text{').replace(/\]/g, '}]')}`,
      problem_type: 'function_eval',
      problem_type_label: 'Function Evaluation',
      available_operations: [
        { id: 'auto', label: 'Evaluate Function', description: 'Substitute values and compute result' },
      ],
      steps: cfg.stepDetailLevel === 'compact' ? steps.slice(-2) : steps,
      concepts: [...concepts, ...unitRes.concepts.filter((c) => c.category === 'units')],
      warnings: Array.from(new Set([...warnings, ...unitRes.warnings])),
      meta: {
        engine: 'MAC TENSOR Function Evaluation Engine',
        elapsed_ms: Number((performance.now() - start).toFixed(2)),
        timestamp: new Date().toISOString(),
      },
    };
  }

  // Pure numeric real-domain evaluation
  const env: Record<string, number> = {};
  for (const p of parsed.params) {
    const valAst = math.parse(parsed.assignmentMap[p].normalizedValue);
    env[p] = evalRealAst(valAst, {}, cfg.angleMode);
  }

  const finalVal = evalRealAst(bodyAst, env, cfg.angleMode);
  const roundedDisplay = formatNumericDisplay(finalVal, cfg.decimalPrecision);
  const exactFrac = tryExactFraction(finalVal);
  const isApproxDiff = !Number.isInteger(finalVal) && Math.abs(finalVal) > 1e-14;

  const steps: StepItem[] = [
    {
      step: 1,
      title: 'Function Definition',
      rule: 'Declaration',
      explanation: `Extracted function ${parsed.funcName} with parameter${parsed.params.length > 1 ? 's' : ''}: ${parsed.params.join(', ')}.`,
      expression: defDisplay,
      latex: `${lhsDefLatex} = ${toLatexSafe(parsed.normalizedBody)}`,
    },
    {
      step: 2,
      title: 'Assigned Variables',
      rule: 'Parameter Binding',
      explanation: `Bound ${parsed.params.length} variable value${parsed.params.length > 1 ? 's' : ''} (order-independent).`,
      expression: orderedVarList
        .map((s, idx) => {
          const p = parsed.params[idx];
          const numStr = formatNumericDisplay(env[p], cfg.decimalPrecision);
          const rawV = parsed.assignmentMap[p].rawValue.replace(/\s+/g, '');
          return rawV === numStr ? s : `${p} = ${parsed.assignmentMap[p].rawValue} = ${numStr}`;
        })
        .join(', '),
      latex: orderedVarList
        .map((s, idx) => {
          const p = parsed.params[idx];
          const numStr = formatNumericDisplay(env[p], cfg.decimalPrecision);
          const rawV = parsed.assignmentMap[p].rawValue.replace(/\s+/g, '');
          return rawV === numStr ? `${p} = ${numStr}` : `${p} = ${toLatexSafe(parsed.assignmentMap[p].rawValue)} = ${numStr}`;
        })
        .join(',\\; '),
    },
    {
      step: 3,
      title: 'Expression After Substitution',
      rule: 'Substitution',
      explanation: `Replaced every occurrence of ${parsed.params.join(', ')} in the function body.`,
      expression: `${parsed.funcName}(${argsDisplay}) = ${substitutedDisplay}`,
      latex: `${lhsEvalLatex} = ${toLatexSafe(substitutedRaw)}`,
    },
    {
      step: 4,
      title: 'Evaluate & Simplify',
      rule: hasTrig ? `Real-Domain Evaluation (${cfg.angleMode})` : 'Real-Domain Evaluation',
      explanation: exactFrac
        ? `Computed value respecting standard operator precedence (exact fraction: ${exactFrac}).`
        : 'Computed numeric value respecting standard operator precedence and function domains.',
      expression: `${parsed.funcName}(${argsDisplay}) = ${roundedDisplay}`,
      latex: exactFrac && exactFrac !== roundedDisplay
        ? `${lhsEvalLatex} = ${toLatexSafe(exactFrac)} \\approx ${roundedDisplay}`
        : `${lhsEvalLatex} = ${roundedDisplay}`,
    },
  ];

  let graph: GraphPayload | null = null;
  if (includeGraph && parsed.params.length === 1 && parsed.params[0] === 'x') {
    try {
      const xVal = env.x;
      const plotExpr = parsed.normalizedBody.replace(/\bln\(/g, 'log(');
      const span = Math.max(5, Math.abs(xVal) * 0.6);
      const gMin = options.xMin !== undefined && xVal >= options.xMin && xVal <= (options.xMax ?? 10)
        ? options.xMin
        : Math.floor(xVal - span);
      const gMax = options.xMax !== undefined && xVal >= gMin && xVal <= options.xMax
        ? options.xMax
        : Math.ceil(xVal + span);
      const built = buildFunction2DGraph([{ expr: plotExpr, label: `${parsed.funcName}(x)` }], {
        xMin: gMin,
        xMax: gMax,
        keyPoints: [
          {
            x: xVal,
            y: finalVal,
            label: `${parsed.funcName}(${formatNumericDisplay(xVal, 4)}) = ${roundedDisplay}`,
            kind: 'vertex',
          },
        ],
      });
      if (built) {
        graph = built;
      }
    } catch {
      graph = null;
    }
  }

  return {
    success: true,
    original_expression: rawExpression.trim(),
    normalized_expression: `${parsed.funcName}(${parsed.params.join(', ')})=${parsed.normalizedBody}, ${orderedVarList.join(', ')}`,
    parsed_expression: `${parsed.funcName}(${argsDisplay}) = ${substitutedRaw}`,
    display_expression: `${parsed.funcName}(${argsDisplay}) = ${substitutedDisplay}`,
    latex_expression: toLatexSafe(`${parsed.funcName}(${argsDisplay}) = ${substitutedRaw}`),
    problem_type: 'function_eval',
    problem_type_label: 'Function Evaluation',
    selected_operation: 'auto',
    available_operations: [
      { id: 'auto', label: 'Evaluate Function', description: 'Substitute assigned variable values and compute result' },
    ],
    final_answer: roundedDisplay,
    final_display: roundedDisplay,
    final_latex: exactFrac ? toLatexSafe(exactFrac) : roundedDisplay,
    approximate_answer: isApproxDiff ? formatNumericShort(finalVal, Math.min(12, cfg.decimalPrecision + 4)) : undefined,
    fraction_answer: exactFrac && exactFrac !== roundedDisplay ? exactFrac : undefined,
    steps: cfg.stepDetailLevel === 'compact' ? steps.slice(-2) : steps,
    concepts,
    warnings: cfg.showDomainWarnings ? Array.from(new Set(warnings)) : [],
    verification: cfg.showVerification
      ? `Verified: ${parsed.funcName}(${argsDisplay}) = ${roundedDisplay}${hasTrig ? ` (${cfg.angleMode})` : ''}.`
      : undefined,
    graph,
    meta: {
      engine: 'MAC TENSOR Function Evaluation Engine',
      elapsed_ms: Number((performance.now() - start).toFixed(2)),
      timestamp: new Date().toISOString(),
    },
  };
}
