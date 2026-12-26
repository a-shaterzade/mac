import * as math from 'mathjs';
import { MathEngineError, toLatexSafe, toMathDisplay } from './normalizer';
import { ConceptItem, GraphPayload, StepItem } from './types';

export interface DiscreteMathResult {
  problemTypeLabel: string;
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  isExact: boolean;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  verification?: string;
  graph: GraphPayload | null;
}

const DISCRETE_FN_RE =
  /^(truthtable|tautology|contradiction|equivalent|implies|multinomial|sequence|recurrence|union|intersection|setdiff|powerset|cartesian)\s*\(/i;

export function isDiscreteMathExpression(norm: string): boolean {
  return DISCRETE_FN_RE.test(norm.trim());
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

// ============================================================
// PROPOSITIONAL LOGIC PARSER & EVALUATOR
// ============================================================
type BoolTok =
  | { type: 'VAR'; value: string }
  | { type: 'CONST'; value: boolean }
  | { type: 'OP'; value: 'NOT' | 'AND' | 'OR' | 'XOR' | 'NAND' | 'NOR' | 'IMP' | 'IFF' }
  | { type: 'LP' }
  | { type: 'RP' };

function tokenizeBool(input: string): BoolTok[] {
  const s = input
    .replace(/¬/g, ' NOT ')
    .replace(/∧/g, ' AND ')
    .replace(/∨/g, ' OR ')
    .replace(/⊕/g, ' XOR ')
    .replace(/<->|<=>|↔/g, ' IFF ')
    .replace(/->|=>|→/g, ' IMP ')
    .replace(/&&/g, ' AND ')
    .replace(/\|\|/g, ' OR ')
    .replace(/~/g, ' NOT ')
    .replace(/!/g, ' NOT ')
    .replace(/&/g, ' AND ')
    .replace(/\|/g, ' OR ')
    .replace(/\^/g, ' XOR ');

  const tokens: BoolTok[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'LP' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RP' });
      i++;
      continue;
    }
    if (ch === '0' || ch === '1') {
      tokens.push({ type: 'CONST', value: ch === '1' });
      i++;
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      let word = '';
      while (i < s.length && /[A-Za-z0-9_]/.test(s[i])) word += s[i++];
      const up = word.toUpperCase();
      if (up === 'NOT') tokens.push({ type: 'OP', value: 'NOT' });
      else if (up === 'AND') tokens.push({ type: 'OP', value: 'AND' });
      else if (up === 'OR') tokens.push({ type: 'OP', value: 'OR' });
      else if (up === 'XOR') tokens.push({ type: 'OP', value: 'XOR' });
      else if (up === 'NAND') tokens.push({ type: 'OP', value: 'NAND' });
      else if (up === 'NOR') tokens.push({ type: 'OP', value: 'NOR' });
      else if (up === 'IMP' || up === 'IMPLIES') tokens.push({ type: 'OP', value: 'IMP' });
      else if (up === 'IFF') tokens.push({ type: 'OP', value: 'IFF' });
      else if (up === 'TRUE') tokens.push({ type: 'CONST', value: true });
      else if (up === 'FALSE') tokens.push({ type: 'CONST', value: false });
      else if (up === 'T' && tokens.length >= 0) tokens.push({ type: 'VAR', value: word });
      else tokens.push({ type: 'VAR', value: word });
      continue;
    }
    throw new MathEngineError(`Unexpected symbol "${ch}" in boolean expression "${input}".`, 'LOGIC_SYNTAX');
  }
  return tokens;
}

type BoolAST =
  | { kind: 'const'; v: boolean }
  | { kind: 'var'; name: string }
  | { kind: 'not'; a: BoolAST }
  | { kind: 'bin'; op: 'AND' | 'OR' | 'XOR' | 'NAND' | 'NOR' | 'IMP' | 'IFF'; l: BoolAST; r: BoolAST };

function parseBoolExpr(input: string): { ast: BoolAST; vars: string[] } {
  const tokens = tokenizeBool(input);
  let pos = 0;
  const varSet = new Set<string>();
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseIff = (): BoolAST => {
    let node = parseImp();
    while (peek()?.type === 'OP' && (peek() as { value: string }).value === 'IFF') {
      consume();
      node = { kind: 'bin', op: 'IFF', l: node, r: parseImp() };
    }
    return node;
  };
  const parseImp = (): BoolAST => {
    const node = parseOr();
    if (peek()?.type === 'OP' && (peek() as { value: string }).value === 'IMP') {
      consume();
      return { kind: 'bin', op: 'IMP', l: node, r: parseImp() };
    }
    return node;
  };
  const parseOr = (): BoolAST => {
    let node = parseAnd();
    while (peek()?.type === 'OP' && ['OR', 'XOR', 'NOR'].includes((peek() as { value: string }).value)) {
      const op = (consume() as { type: 'OP'; value: 'OR' | 'XOR' | 'NOR' }).value;
      node = { kind: 'bin', op, l: node, r: parseAnd() };
    }
    return node;
  };
  const parseAnd = (): BoolAST => {
    let node = parseNot();
    while (peek()?.type === 'OP' && ['AND', 'NAND'].includes((peek() as { value: string }).value)) {
      const op = (consume() as { type: 'OP'; value: 'AND' | 'NAND' }).value;
      node = { kind: 'bin', op, l: node, r: parseNot() };
    }
    return node;
  };
  const parseNot = (): BoolAST => {
    if (peek()?.type === 'OP' && (peek() as { value: string }).value === 'NOT') {
      consume();
      return { kind: 'not', a: parseNot() };
    }
    return parseAtom();
  };
  const parseAtom = (): BoolAST => {
    const tok = consume();
    if (!tok) throw new MathEngineError('Unexpected end of boolean expression.', 'LOGIC_SYNTAX');
    if (tok.type === 'CONST') return { kind: 'const', v: tok.value };
    if (tok.type === 'VAR') {
      varSet.add(tok.value);
      return { kind: 'var', name: tok.value };
    }
    if (tok.type === 'LP') {
      const inner = parseIff();
      const close = consume();
      if (!close || close.type !== 'RP') {
        throw new MathEngineError('Unbalanced parenthesis in boolean expression.', 'LOGIC_SYNTAX');
      }
      return inner;
    }
    throw new MathEngineError('Invalid token in boolean expression.', 'LOGIC_SYNTAX');
  };

  const ast = parseIff();
  if (pos < tokens.length) {
    throw new MathEngineError('Unexpected trailing tokens in boolean expression.', 'LOGIC_SYNTAX');
  }
  return { ast, vars: Array.from(varSet).sort() };
}

function evalBool(ast: BoolAST, env: Record<string, boolean>): boolean {
  if (ast.kind === 'const') return ast.v;
  if (ast.kind === 'var') return Boolean(env[ast.name]);
  if (ast.kind === 'not') return !evalBool(ast.a, env);
  const l = evalBool(ast.l, env);
  const r = evalBool(ast.r, env);
  switch (ast.op) {
    case 'AND': return l && r;
    case 'OR': return l || r;
    case 'XOR': return l !== r;
    case 'NAND': return !(l && r);
    case 'NOR': return !(l || r);
    case 'IMP': return !l || r;
    case 'IFF': return l === r;
  }
}

// ============================================================
// SETS & COMBINATORICS HELPERS
// ============================================================
function parseSetArg(raw: string): string[] {
  const s = raw.trim();
  const inner = (s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'))
    ? s.slice(1, -1).trim()
    : s;
  if (!inner) return [];
  const items = splitArgsTopLevel(inner).map((x) => x.trim().replace(/^['"]|['"]$/g, ''));
  return Array.from(new Set(items));
}

function formatSet(items: string[]): string {
  return `{${items.join(', ')}}`;
}

function factorialBig(n: bigint): bigint {
  let acc = 1n;
  for (let i = 2n; i <= n; i++) acc *= i;
  return acc;
}

// ============================================================
// DISPATCHER
// ============================================================
export function solveDiscreteMath(norm: string, includeGraph = true): DiscreteMathResult {
  const m = norm.trim().match(/^([A-Za-z]+)\s*\(([\s\S]*)\)$/);
  if (!m) throw new MathEngineError('Invalid discrete math syntax.', 'INVALID_SYNTAX');
  const fn = m[1].toLowerCase();
  const args = splitArgsTopLevel(m[2]);
  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [{ label: 'Discrete Mathematics', category: 'algebra' }];
  const warnings: string[] = [];

  // 1. Truth Table
  if (fn === 'truthtable') {
    if (args.length !== 1) throw new MathEngineError('Use truthTable(expr). Example: truthTable((A AND B) OR NOT(A))', 'INVALID_ARGS');
    const { ast, vars } = parseBoolExpr(args[0]);
    if (vars.length > 6) throw new MathEngineError('Truth table supports up to 6 variables (64 rows).', 'TOO_MANY_VARS');
    const rows = 1 << vars.length;
    let trueCount = 0;
    const lines: string[] = [`${vars.join(' | ')} | Result`];
    for (let mask = 0; mask < rows; mask++) {
      const env: Record<string, boolean> = {};
      const vals: string[] = [];
      for (let j = 0; j < vars.length; j++) {
        const bit = Boolean((mask >> (vars.length - 1 - j)) & 1);
        env[vars[j]] = bit;
        vals.push(bit ? 'T' : 'F');
      }
      const res = evalBool(ast, env);
      if (res) trueCount++;
      lines.push(`${vals.join(' | ')} | ${res ? 'T' : 'F'}`);
    }
    const kind = trueCount === rows ? 'Tautology' : trueCount === 0 ? 'Contradiction' : 'Contingency';
    steps.push({
      step: 1,
      title: `Evaluate All ${rows} Truth Assignments`,
      rule: 'Propositional Logic',
      explanation: lines.join('\n'),
      expression: `${kind} (${trueCount}/${rows} True)`,
      latex: `\\text{${kind}} \\; (${trueCount}/${rows}\\text{ T})`,
    });
    return {
      problemTypeLabel: 'Truth Table',
      finalAnswer: `${kind} (${trueCount}/${rows} True)`,
      finalDisplay: `${kind} — ${lines.slice(1).map((l) => l.split('|').pop()?.trim()).join('')} (${trueCount}/${rows} T)`,
      finalLatex: `\\text{${kind}} \\; (${trueCount}/${rows})`,
      isExact: true,
      steps,
      concepts: [{ label: 'Boolean Logic', category: 'algebra' }],
      warnings,
      verification: lines.join(' ; '),
      graph: null,
    };
  }

  // 2. Tautology / Contradiction
  if (fn === 'tautology' || fn === 'contradiction') {
    if (args.length !== 1) throw new MathEngineError(`Use ${fn}(expr).`, 'INVALID_ARGS');
    const { ast, vars } = parseBoolExpr(args[0]);
    if (vars.length > 8) throw new MathEngineError('Supports up to 8 boolean variables.', 'TOO_MANY_VARS');
    const rows = 1 << vars.length;
    let counter: Record<string, boolean> | null = null;
    for (let mask = 0; mask < rows; mask++) {
      const env: Record<string, boolean> = {};
      for (let j = 0; j < vars.length; j++) env[vars[j]] = Boolean((mask >> (vars.length - 1 - j)) & 1);
      const r = evalBool(ast, env);
      if ((fn === 'tautology' && !r) || (fn === 'contradiction' && r)) {
        counter = env;
        break;
      }
    }
    const ok = counter === null;
    const ceText = counter
      ? `Counterexample: ${Object.entries(counter).map(([k, v]) => `${k}=${v ? 'T' : 'F'}`).join(', ')}`
      : `Checked all ${rows} truth assignments — holds in every row.`;
    steps.push({ step: 1, title: fn === 'tautology' ? 'Tautology Check' : 'Contradiction Check', rule: 'Exhaustive Truth Table', explanation: ceText, expression: ok ? 'true' : 'false', latex: ok ? '\\text{true}' : '\\text{false}' });
    return { problemTypeLabel: fn === 'tautology' ? 'Tautology Check' : 'Contradiction Check', finalAnswer: ok ? 'true' : 'false', finalDisplay: ok ? `true (${fn === 'tautology' ? 'Tautology' : 'Contradiction'})` : `false — ${ceText}`, finalLatex: ok ? '\\text{true}' : '\\text{false}', isExact: true, steps, concepts, warnings, graph: null };
  }

  // 3. Equivalent / Implies
  if (fn === 'equivalent' || fn === 'implies') {
    if (args.length !== 2) throw new MathEngineError(`Use ${fn}(expr1, expr2).`, 'INVALID_ARGS');
    const p1 = parseBoolExpr(args[0]);
    const p2 = parseBoolExpr(args[1]);
    const vars = Array.from(new Set([...p1.vars, ...p2.vars])).sort();
    if (vars.length > 8) throw new MathEngineError('Supports up to 8 boolean variables.', 'TOO_MANY_VARS');
    const rows = 1 << vars.length;
    let counter: Record<string, boolean> | null = null;
    for (let mask = 0; mask < rows; mask++) {
      const env: Record<string, boolean> = {};
      for (let j = 0; j < vars.length; j++) env[vars[j]] = Boolean((mask >> (vars.length - 1 - j)) & 1);
      const r1 = evalBool(p1.ast, env);
      const r2 = evalBool(p2.ast, env);
      const ok = fn === 'equivalent' ? r1 === r2 : !r1 || r2;
      if (!ok) {
        counter = env;
        break;
      }
    }
    const holds = counter === null;
    const ceText = counter
      ? `Counterexample: ${Object.entries(counter).map(([k, v]) => `${k}=${v ? 'T' : 'F'}`).join(', ')}`
      : `Verified across all ${rows} truth assignments.`;
    steps.push({ step: 1, title: fn === 'equivalent' ? 'Logical Equivalence (≡)' : 'Logical Implication (⊨)', rule: 'Semantic Truth-Table Test', explanation: ceText, expression: holds ? 'true' : 'false', latex: holds ? '\\text{true}' : '\\text{false}' });
    return { problemTypeLabel: fn === 'equivalent' ? 'Logical Equivalence' : 'Logical Implication', finalAnswer: holds ? 'true' : 'false', finalDisplay: holds ? 'true' : `false (${ceText})`, finalLatex: holds ? '\\text{true}' : '\\text{false}', isExact: true, steps, concepts, warnings, graph: null };
  }

  // 4. Multinomial coefficient
  if (fn === 'multinomial') {
    if (args.length < 2) throw new MathEngineError('Use multinomial(k1, k2, ...). Example: multinomial(2, 3, 1)', 'INVALID_ARGS');
    const ks = args.map((a) => {
      const clean = a.trim();
      if (!/^\d+$/.test(clean)) throw new MathEngineError(`Expected non-negative integer, got "${a}".`, 'INVALID_INTEGER');
      return BigInt(clean);
    });
    const sum = ks.reduce((s, x) => s + x, 0n);
    if (sum > 200n) throw new MathEngineError('Sum of multinomial counts exceeds 200.', 'OVERFLOW');
    let num = factorialBig(sum);
    for (const k of ks) num /= factorialBig(k);
    steps.push({
      step: 1,
      title: `Multinomial Coefficient`,
      rule: 'n! / (k₁! k₂! … kₘ!)',
      explanation: `${sum}! / (${ks.map((k) => `${k}!`).join(' · ')}) = ${num}.`,
      expression: String(num),
      latex: `\\binom{${sum}}{${ks.join(',')}} = ${num}`,
    });
    return { problemTypeLabel: 'Multinomial Coefficient', finalAnswer: String(num), finalDisplay: String(num), finalLatex: String(num), isExact: true, steps, concepts: [{ label: 'Combinatorics', category: 'statistics' }], warnings, graph: null };
  }

  // 5. Sequence generator & pattern detector
  if (fn === 'sequence') {
    if (args.length < 2) throw new MathEngineError('Use sequence(expr, n, start?, count?). Example: sequence(n^2+1, n, 1, 8)', 'INVALID_ARGS');
    const body = args[0].replace(/−/g, '-').replace(/π/g, 'pi');
    const v = /^[A-Za-z]\w*$/.test(args[1]) ? args[1] : 'n';
    const start = args[2] ? Number(math.evaluate(args[2])) : 1;
    const count = args[3] ? Math.min(50, Math.max(1, Number(math.evaluate(args[3])))) : 8;
    const compiled = math.compile(body);
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < count; i++) {
      const k = start + i;
      const val = Number(compiled.evaluate({ [v]: k }));
      xs.push(k);
      ys.push(val);
    }
    const diffs = ys.slice(1).map((y, i) => y - ys[i]);
    const isArith = diffs.length >= 2 && diffs.every((d) => Math.abs(d - diffs[0]) < 1e-9);
    const isGeom = ys.length >= 3 && ys.every((y) => Math.abs(y) > 1e-12) && ys.slice(2).every((y, i) => Math.abs(y / ys[i + 1] - ys[1] / ys[0]) < 1e-9);
    const pattern = isArith ? `Arithmetic (d = ${Number(diffs[0].toFixed(4))})` : isGeom ? `Geometric (r = ${Number((ys[1] / ys[0]).toFixed(4))})` : 'General sequence';
    const termsStr = ys.map((y) => Number(y.toFixed(6))).join(', ');
    steps.push({ step: 1, title: `Generate ${count} Terms (${v} = ${start}…${start + count - 1})`, rule: pattern, explanation: `a_${v} = ${toMathDisplay(body)} → [${termsStr}]`, expression: `[${termsStr}]`, latex: toLatexSafe(body) });
    const graph: GraphPayload | null = includeGraph
      ? {
          kind: 'sequence',
          title: `Sequence a_${v} = ${toMathDisplay(body)}`,
          xRange: [start - 0.5, start + count - 0.5],
          traces: [{ x: xs, y: ys, type: 'scatter', mode: 'lines+markers', name: 'aₙ', line: { color: '#1685F8', width: 2 }, marker: { size: 7, color: '#38BDF8' } }],
        }
      : null;
    return { problemTypeLabel: 'Sequence', finalAnswer: `[${termsStr}]`, finalDisplay: `[${termsStr}]`, finalLatex: `\\{${termsStr}\\}`, isExact: true, steps, concepts: [{ label: 'Sequences & Patterns', category: 'sequences' }], warnings, graph };
  }

  // 6. Linear Homogeneous Recurrence Solver: recurrence([c1, c2], [a0, a1], count?)
  if (fn === 'recurrence') {
    if (args.length < 2) {
      throw new MathEngineError(
        'Use recurrence([c1, c2, ...], [a0, a1, ...], count?). Example: recurrence([1, 1], [0, 1], 10) for Fibonacci',
        'INVALID_ARGS'
      );
    }
    const parseNumList = (raw: string): number[] => {
      const s = raw.trim();
      const inner =
        (s.startsWith('[') && s.endsWith(']')) || (s.startsWith('{') && s.endsWith('}'))
          ? s.slice(1, -1).trim()
          : s;
      if (!inner) return [];
      return splitArgsTopLevel(inner).map((x) => Number(math.evaluate(x.trim())));
    };
    const coeffs = parseNumList(args[0]);
    const init = parseNumList(args[1]);
    const count = args[2] ? Math.min(40, Math.max(coeffs.length, Number(math.evaluate(args[2])))) : Math.max(10, coeffs.length + 6);
    if (coeffs.length !== init.length || coeffs.length === 0) {
      throw new MathEngineError('Coefficient list and initial conditions must have the same non-zero length.', 'INVALID_ARGS');
    }
    const seq = [...init];
    for (let n = coeffs.length; n < count; n++) {
      let val = 0;
      for (let j = 0; j < coeffs.length; j++) {
        val += coeffs[j] * seq[n - 1 - j];
      }
      seq.push(val);
    }
    // Closed form for order 1 & order 2
    let closedForm = '';
    if (coeffs.length === 1) {
      closedForm = `aₙ = ${init[0]} · (${coeffs[0]})ⁿ`;
    } else if (coeffs.length === 2) {
      // r^2 - c1*r - c2 = 0
      const c1 = coeffs[0];
      const c2 = coeffs[1];
      const disc = c1 * c1 + 4 * c2;
      if (disc > 1e-12) {
        const r1 = (c1 + Math.sqrt(disc)) / 2;
        const r2 = (c1 - Math.sqrt(disc)) / 2;
        const A = (init[1] - init[0] * r2) / (r1 - r2);
        const B = init[0] - A;
        closedForm = `aₙ = (${Number(A.toFixed(4))})(${Number(r1.toFixed(4))})ⁿ + (${Number(B.toFixed(4))})(${Number(r2.toFixed(4))})ⁿ`;
      } else if (Math.abs(disc) <= 1e-12) {
        const r = c1 / 2;
        const A = init[0];
        const B = r !== 0 ? init[1] / r - A : 0;
        closedForm = `aₙ = (${Number(A.toFixed(4))} + ${Number(B.toFixed(4))}n)(${Number(r.toFixed(4))})ⁿ`;
      }
    }
    const termsStr = seq.map((v) => Number(v.toFixed(6))).join(', ');
    const ruleText = `aₙ = ${coeffs.map((c, j) => `${c}·aₙ₋${j + 1}`).join(' + ')}`;
    steps.push({ step: 1, title: 'Linear Recurrence Relation', rule: ruleText, explanation: `Generated ${count} terms from initial values [${init.join(', ')}].`, expression: `[${termsStr}]`, latex: `\\{${termsStr}\\}` });
    if (closedForm) {
      steps.push({ step: 2, title: 'Characteristic Equation Closed Form', rule: 'Characteristic Roots', explanation: closedForm, expression: closedForm, latex: toLatexSafe(closedForm) });
    }
    const graph: GraphPayload | null = includeGraph
      ? {
          kind: 'sequence',
          title: `Recurrence: ${ruleText}`,
          xRange: [-0.5, count - 0.5],
          traces: [{ x: seq.map((_, i) => i), y: seq, type: 'scatter', mode: 'lines+markers', name: 'aₙ', line: { color: '#1685F8', width: 2 }, marker: { size: 7, color: '#38BDF8' } }],
        }
      : null;
    return {
      problemTypeLabel: 'Recurrence Relation',
      finalAnswer: `[${termsStr}]`,
      finalDisplay: closedForm ? `[${termsStr}]  (${closedForm})` : `[${termsStr}]`,
      finalLatex: `\\{${termsStr}\\}`,
      isExact: true,
      steps,
      concepts: [{ label: 'Recurrence Relations', category: 'sequences' }],
      warnings,
      graph,
    };
  }

  // 7. Set Operations
  if (fn === 'union' || fn === 'intersection' || fn === 'setdiff') {
    if (args.length !== 2) throw new MathEngineError(`Use ${fn}({1,2}, {2,3}).`, 'INVALID_ARGS');
    const A = parseSetArg(args[0]);
    const B = parseSetArg(args[1]);
    const bSet = new Set(B);
    const res =
      fn === 'union'
        ? Array.from(new Set([...A, ...B]))
        : fn === 'intersection'
        ? A.filter((x) => bSet.has(x))
        : A.filter((x) => !bSet.has(x));
    const disp = formatSet(res);
    const opSym = fn === 'union' ? '∪' : fn === 'intersection' ? '∩' : '∖';
    steps.push({ step: 1, title: `Set Operation A ${opSym} B`, rule: fn.toUpperCase(), explanation: `${formatSet(A)} ${opSym} ${formatSet(B)} = ${disp} (cardinality ${res.length}).`, expression: disp, latex: `\\{${res.join(', ')}\\}` });
    return { problemTypeLabel: `Set ${fn === 'union' ? 'Union' : fn === 'intersection' ? 'Intersection' : 'Difference'}`, finalAnswer: disp, finalDisplay: disp, finalLatex: `\\{${res.join(', ')}\\}`, isExact: true, steps, concepts: [{ label: 'Set Theory', category: 'algebra' }], warnings, graph: null };
  }

  if (fn === 'powerset') {
    if (args.length !== 1) throw new MathEngineError('Use powerset({1, 2, 3}).', 'INVALID_ARGS');
    const A = parseSetArg(args[0]);
    if (A.length > 8) throw new MathEngineError('Powerset limited to sets of size ≤ 8 (256 subsets).', 'SET_TOO_LARGE');
    const subsets: string[][] = [[]];
    for (const el of A) {
      const len = subsets.length;
      for (let i = 0; i < len; i++) subsets.push([...subsets[i], el]);
    }
    const disp = `{${subsets.map((s) => formatSet(s)).join(', ')}}`;
    steps.push({ step: 1, title: `Power Set P(A)`, rule: '|P(A)| = 2^|A|', explanation: `Set has ${A.length} element(s), generating 2^${A.length} = ${subsets.length} subset(s).`, expression: disp, latex: `|P(A)| = ${subsets.length}` });
    return { problemTypeLabel: 'Power Set', finalAnswer: disp, finalDisplay: disp, finalLatex: `|P(A)| = 2^{${A.length}} = ${subsets.length}`, isExact: true, steps, concepts: [{ label: 'Set Theory', category: 'algebra' }], warnings, graph: null };
  }

  if (fn === 'cartesian') {
    if (args.length !== 2) throw new MathEngineError('Use cartesian({1, 2}, {a, b}).', 'INVALID_ARGS');
    const A = parseSetArg(args[0]);
    const B = parseSetArg(args[1]);
    if (A.length * B.length > 200) throw new MathEngineError('Cartesian product exceeds 200 ordered pairs.', 'SET_TOO_LARGE');
    const pairs: string[] = [];
    for (const a of A) for (const b of B) pairs.push(`(${a}, ${b})`);
    const disp = `{${pairs.join(', ')}}`;
    steps.push({ step: 1, title: `Cartesian Product A × B`, rule: '|A × B| = |A| · |B|', explanation: `${A.length} × ${B.length} = ${pairs.length} ordered pair(s).`, expression: disp, latex: `|A \\times B| = ${pairs.length}` });
    return { problemTypeLabel: 'Cartesian Product', finalAnswer: disp, finalDisplay: disp, finalLatex: `|A \\times B| = ${pairs.length}`, isExact: true, steps, concepts: [{ label: 'Set Theory', category: 'algebra' }], warnings, graph: null };
  }

  throw new MathEngineError(`Unknown discrete mathematics command "${fn}".`, 'UNKNOWN_COMMAND');
}
