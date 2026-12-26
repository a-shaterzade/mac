import nerdamer from 'nerdamer';
import { polishSymbolicDisplay } from './symbolicFormat';

export class MathEngineError extends Error {
  code: string;
  statusCode: number;
  warnings: string[];

  constructor(
    message: string,
    code = 'MATH_ERROR',
    statusCode = 400,
    warnings: string[] = []
  ) {
    super(message);
    this.name = 'MathEngineError';
    this.code = code;
    this.statusCode = statusCode;
    this.warnings = warnings;
  }
}

const KNOWN_FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot',
  'asin', 'acos', 'atan', 'arcsin', 'arccos', 'arctan',
  'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  'ln', 'log', 'log10', 'log2', 'exp', 'sqrt', 'cbrt', 'root',
  'abs', 'floor', 'ceil', 'round', 'sign', 'min', 'max', 'factorial',
  'gcd', 'lcm', 'binomial', 'comb', 'perm', 'nCr', 'nPr',
  'mean', 'median', 'mode', 'range', 'variance', 'std', 'quartiles',
  'iqr', 'linreg', 'binompdf', 'normalpdf', 'zscore',
  'Limit', 'Sum', 'Product', 'Integral', 'Derivative',
  'Matrix', 'vec', 'dot', 'cross', 'angle', 'proj', 'det', 'inv',
  'transpose', 'rref', 'rank', 'trace', 'nullspace', 'colspace', 'rowspace',
  'eigenvalues', 'eigenvectors', 'charpoly', 'adjugate', 'cofactor', 'lu',
  'parametric', 'polar', 'piecewise', 'distance', 'midpoint', 'slope', 'line',
  'conic', 'complex', 'polarform', 'rectform', 'conjugate', 'arg',
  're', 'im', 'realpart', 'imagpart', 'taylor', 'partfrac', 'apart', 'together',
  'simplify', 'factor', 'expand', 'solve', 'polydiv', 'div', 'mod',
  'ode', 'ivp', 'bvp', 'bisection', 'newton', 'secant', 'dblint', 'tplint',
  'lineint', 'surfint', 'arclength', 'revvolume', 'revsurface', 'minimize', 'maximize',
  'grad', 'gradient', 'jacobian', 'hessian', 'divergence', 'curl', 'nthderiv',
  'tangent', 'normal', 'analyze', 'domain', 'asymptotes', 'continuity', 'extrema',
  'inflection', 'intersect', 'linsolve', 'solveaxb',
  'normalcdf', 'normalinv', 'poissonpmf', 'poissoncdf', 'exppdf', 'expcdf',
  'uniformpdf', 'uniformcdf', 'binompmf', 'binomcdf', 'ttest', 'chisqtest',
  'ci', 'anova', 'polyreg', 'mvreg', 'residuals', 'covmat', 'corrmat',
  'diff', 'integrate', 'defint',
  'isprime', 'primes', 'nthprime', 'primecount', 'primefactor',
  'modinverse', 'modpow', 'modgcd', 'diophantine', 'totient',
  'divisors', 'numdivisors', 'divsum', 'mobius', 'crt',
  'truthTable', 'truthtable', 'tautology', 'contradiction', 'equivalent', 'implies',
  'multinomial', 'sequence', 'recurrence', 'union', 'intersection', 'setdiff', 'powerset', 'cartesian',
  'graph', 'adjacency', 'bfs', 'dfs', 'dijkstra', 'bellmanford', 'kruskal', 'prim',
  'toposort', 'connected', 'hascycle', 'bipartite', 'degrees',
  'laplacian', 'Laplace', 'laplace', 'InverseLaplace', 'inverselaplace',
  'Fourier', 'fourier', 'InverseFourier', 'inversefourier', 'delta', 'dirac', 'heaviside', 'rect',
]);

const KNOWN_CONSTANTS = new Set(['pi', 'e', 'i', 'oo', 'Infinity', 'theta', 'alpha', 'beta', 'gamma', 'Delta']);

export function isKnownFunctionName(name: string): boolean {
  if (!name) return false;
  if (KNOWN_FUNCTIONS.has(name)) return true;
  const lower = name.toLowerCase();
  for (const fn of KNOWN_FUNCTIONS) {
    if (fn.toLowerCase() === lower) return true;
  }
  return false;
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '+', '⁻': '-',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
};

const TO_SUPERSCRIPT: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻',
};

const TO_SUBSCRIPT: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
};

export function checkBalancedDelimiters(raw: string): string | null {
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const openers = new Set(['(', '[', '{']);
  const stack: string[] = [];
  for (let idx = 0; idx < raw.length; idx++) {
    const ch = raw[idx];
    if (openers.has(ch)) {
      stack.push(ch);
    } else if (ch in pairs) {
      if (!stack.length || stack[stack.length - 1] !== pairs[ch]) {
        return `Unbalanced closing delimiter '${ch}' at position ${idx + 1}.`;
      }
      stack.pop();
    }
  }
  if (stack.length) {
    return `Unclosed opening delimiter '${stack[stack.length - 1]}'.`;
  }
  return null;
}

function replaceVerticalBarsWithAbs(text: string): string {
  // Replace pairs of |...| (single pipe, not ||) when not used as system/eval separator
  // Wait: `|` is explicitly a Separator button in MAC TENSOR for separating equations/evaluations (e.g. `2x+y=5 | x-y=1` or `x^2+1 | x=3`).
  // Only convert `|expr|` when there are matching pairs around non-relational short expressions AND no `=` inside/outside suggesting a separator.
  let out = text;
  const pipeCount = (out.match(/\|/g) || []).length;
  if (pipeCount >= 2 && pipeCount % 2 === 0 && !/\|[^|]*[=<>]/.test(out) && !/[=<>][^|]*\|/.test(out)) {
    // Pair outer/inner pipes cautiously using regex from innermost
    for (let pass = 0; pass < 8; pass++) {
      const next = out.replace(/\|([^|]+)\|/g, 'abs($1)');
      if (next === out) break;
      out = next;
    }
  }
  return out;
}

function replaceLatexCommands(text: string): string {
  let out = text
    .replace(/\\\(/g, '')
    .replace(/\\\)/g, '')
    .replace(/\\\[/g, '')
    .replace(/\\\]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const matrixMatch = out.match(/\\begin\{([pbv]?matrix)\}([\s\S]*?)\\end\{\1\}/);
  if (matrixMatch) {
    const body = matrixMatch[2].replace(/\\\\/g, ';').replace(/&/g, ',');
    const rows = body
      .split(';')
      .map((r) => r.trim().replace(/^,+|,+$/g, ''))
      .filter(Boolean);
    out = out.replace(matrixMatch[0], `Matrix([[${rows.join('],[')}]])`);
  }

  out = out
    .replace(/\\begin\{(?:cases|aligned|array)\}(?:\[[^\]]*\])?/g, '')
    .replace(/\\end\{(?:cases|aligned|array)\}/g, '')
    .replace(/\\\\\s*/g, ';')
    .replace(/&/g, ' ')
    .replace(/\\(?:left|right|displaystyle|textstyle|scriptstyle)\b/g, '')
    .replace(/\\(?:,|;|:|!|quad|qquad)\s*/g, ' ')
    .replace(/\\(?:text|mathrm|operatorname)\{([^{}]*)\}/g, '$1');

  for (let i = 0; i < 20; i++) {
    const prev = out;
    out = out
      .replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))')
      .replace(/\\sqrt\s*\[([^\[\]]+)\]\s*\{([^{}]*)\}/g, 'root(($2),($1))')
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt(($1))')
      .replace(/\\abs\s*\{([^{}]*)\}/g, 'abs(($1))');
    if (out === prev) break;
  }

  out = out
    .replace(/\\log_\{([^{}]+)\}\s*\(([^()]*)\)/g, 'log(($2),($1))')
    .replace(/\\log_([A-Za-z0-9]+)\s*\(([^()]*)\)/g, 'log(($2),($1))');

  const cmdMap: Array<[RegExp, string]> = [
    [/\\arcsin\b/g, 'asin'],
    [/\\arccos\b/g, 'acos'],
    [/\\arctan\b/g, 'atan'],
    [/\\sin\b/g, 'sin'],
    [/\\cos\b/g, 'cos'],
    [/\\tan\b/g, 'tan'],
    [/\\sec\b/g, 'sec'],
    [/\\csc\b/g, 'csc'],
    [/\\cot\b/g, 'cot'],
    [/\\sinh\b/g, 'sinh'],
    [/\\cosh\b/g, 'cosh'],
    [/\\tanh\b/g, 'tanh'],
    [/\\ln\b/g, 'ln'],
    [/\\log\b/g, 'log'],
    [/\\exp\b/g, 'exp'],
    [/\\pi\b/g, 'pi'],
    [/\\theta\b/g, 'theta'],
    [/\\infty\b/g, 'oo'],
    [/\\cdot/g, '*'],
    [/\\times/g, '*'],
    [/\\div/g, '/'],
    [/\\leq|\\le\b/g, '<='],
    [/\\geq|\\ge\b/g, '>='],
    [/\\neq|\\ne\b/g, '!='],
  ];
  for (const [pattern, replacement] of cmdMap) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function applyImplicitMultiplication(expr: string): string {
  // Tokenize carefully so function calls like sin(x) or Matrix(...) keep together,
  // while 2x, 3(x+1), (x+1)(x-1), x(y+1), 2pi, 3sin(x), xy? -> wait: leave multi-letter identifiers unless known
  const tokenRe =
    /([0-9]+(?:\.[0-9]+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\*\*|<=|>=|!=|==|->|[+\-*/^(),[\]{}=<>!%])/g;
  const tokens: Array<{ type: 'num' | 'id' | 'op'; val: string }> = [];
  let m: RegExpExecArray | null;
  let lastIndex = 0;
  while ((m = tokenRe.exec(expr)) !== null) {
    if (m.index > lastIndex) {
      const gap = expr.slice(lastIndex, m.index).trim();
      if (gap) return expr; // preserve exotic spacing
    }
    lastIndex = tokenRe.lastIndex;
    if (m[1]) tokens.push({ type: 'num', val: m[1] });
    else if (m[2]) tokens.push({ type: 'id', val: m[2] });
    else if (m[3]) tokens.push({ type: 'op', val: m[3] });
  }
  if (lastIndex < expr.length && expr.slice(lastIndex).trim()) return expr;

  // Expand single unknown multi-letter identifiers like `xy` into `x * y` only if not known fn/const and all letters
  const expanded: Array<{ type: 'num' | 'id' | 'op'; val: string }> = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];
    const next = tokens[idx + 1];
    if (
      tok.type === 'id' &&
      !KNOWN_FUNCTIONS.has(tok.val) &&
      !KNOWN_CONSTANTS.has(tok.val) &&
      /^[a-zA-Z]{2,4}$/.test(tok.val) &&
      !(next?.val === '(') &&
      !/^(dx|dy|dz|dt|du|dv)$/i.test(tok.val)
    ) {
      // Split variable products like `xy` -> `x`, `y` or `ab` -> `a`, `b`
      for (const ch of tok.val) {
        expanded.push({ type: 'id', val: ch });
      }
    } else {
      expanded.push(tok);
    }
  }

  const out: string[] = [];
  for (let i = 0; i < expanded.length; i++) {
    const cur = expanded[i];
    const prev = i > 0 ? expanded[i - 1] : null;
    if (prev) {
      const prevEndsExpr =
        prev.type === 'num' ||
        prev.type === 'id' ||
        prev.val === ')' ||
        prev.val === ']' ||
        prev.val === '!';
      const curStartsExpr =
        cur.type === 'num' ||
        cur.type === 'id' ||
        cur.val === '(';
      const isFnCall = prev.type === 'id' && KNOWN_FUNCTIONS.has(prev.val) && cur.val === '(';
      // Also allow `f(x)` if prev is single char f, g, h followed by ( ? No: in algebra `x(x+1)` is multiplication `x*(x+1)`, while `f(x)` might be function!
      // Wait: treat `f(`, `g(`, `h(` specially only if explicitly function notation; in standard algebra `x(x+1)` must multiply!
      const isGenericFuncNotation = prev.type === 'id' && /^[fghpq]$/i.test(prev.val) && cur.val === '(';
      if (prevEndsExpr && curStartsExpr && !isFnCall && !isGenericFuncNotation) {
        out.push('*');
      }
    }
    out.push(cur.val);
  }
  return out.join('');
}

export function normalizeMathInput(
  rawInput: string,
  options: { maxLen?: number; implicitMult?: boolean } = {}
): string {
  const maxLen = options.maxLen ?? 2000;
  const implicitMult = options.implicitMult ?? true;

  if (typeof rawInput !== 'string') {
    throw new MathEngineError('Mathematical input must be a text string.', 'INVALID_INPUT');
  }
  let text = rawInput.trim();
  if (!text) {
    throw new MathEngineError(
      'Please enter a mathematical expression, equation, matrix, vector, or calculus problem.',
      'EMPTY_INPUT'
    );
  }
  if (text.length > maxLen) {
    throw new MathEngineError(
      `Expression length (${text.length}) exceeds the maximum allowed limit of ${maxLen} characters.`,
      'EXPRESSION_TOO_LONG'
    );
  }

  text = replaceLatexCommands(text);

  // Unicode & math symbols normalization
  text = text
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*([A-Za-z0-9]+)/g, 'sqrt($1)')
    .replace(/∛\s*\(/g, 'cbrt(')
    .replace(/∛\s*([A-Za-z0-9]+)/g, 'cbrt($1)')
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/α/g, 'alpha')
    .replace(/β/g, 'beta')
    .replace(/γ/g, 'gamma')
    .replace(/Δ/g, 'Delta')
    .replace(/∞/g, 'oo')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/×/g, '*')
    .replace(/·/g, '*')
    .replace(/÷/g, '/')
    .replace(/⟨/g, '<')
    .replace(/⟩/g, '>')
    .replace(/−/g, '-')
    .replace(/–/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/(?<![A-Za-z0-9_])I(?![A-Za-z0-9_])/g, 'i');

  // Convert remaining superscripts e.g. x⁴ -> x^4, x⁻¹ -> x^(-1)
  text = text.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g, (m) => {
    const mapped = m
      .split('')
      .map((c) => SUPERSCRIPT_MAP[c] ?? c)
      .join('');
    return mapped.length > 1 || mapped.startsWith('-') ? `^(${mapped})` : `^${mapped}`;
  });

  text = text.replace(/([₀₁₂₃₄₅₆₇₈₉]+)/g, (m) => {
    return (
      '_' +
      m
        .split('')
        .map((c) => SUBSCRIPT_MAP[c] ?? c)
        .join('')
    );
  });

  // Replace percentage `25%` -> `(25/100)`
  text = text.replace(/(\d+(?:\.\d+)?)\s*%/g, '($1/100)');

  // Replace `Abs(` -> `abs(` and `arcsin`/`arccos`/`arctan`
  text = text
    .replace(/\bAbs\s*\(/g, 'abs(')
    .replace(/\barcsin\b/g, 'asin')
    .replace(/\barccos\b/g, 'acos')
    .replace(/\barctan\b/g, 'atan')
    .replace(/\b([0-9]+(?:\.[0-9]+)?|\w+|\([^()]+\))\*\*/g, '$1^')
    .replace(/\*\*/g, '^');

  // Convert `log_b(arg)` -> `log(arg, b)`
  text = text.replace(/\blog_([A-Za-z0-9]+)\s*\(([^()]+)\)/g, 'log($2, $1)');

  text = replaceVerticalBarsWithAbs(text);

  // Check balanced delimiters
  const balanceErr = checkBalancedDelimiters(text);
  if (balanceErr) {
    throw new MathEngineError(balanceErr, 'UNBALANCED_DELIMITERS');
  }

  // Guard huge exponents/factorials
  const hugeExpMatch = text.match(/\^\s*\(?\s*(\d{4,})\s*\)?/);
  if (hugeExpMatch && Number(hugeExpMatch[1]) > 500) {
    throw new MathEngineError(
      `Exponent ${hugeExpMatch[1]} is too large for symbolic expansion.`,
      'EXPONENT_OVERFLOW'
    );
  }
  const hugeFactMatch = text.match(/(\d{3,})\s*!/);
  if (hugeFactMatch && Number(hugeFactMatch[1]) > 170) {
    throw new MathEngineError(
      `Factorial ${hugeFactMatch[1]}! exceeds safe computation bounds (max 170!).`,
      'FACTORIAL_OVERFLOW'
    );
  }

  if (implicitMult) {
    // Apply per segment separated by `;`, `|`, `,`, `=`, `<=`, `>=`, `<`, `>`, `!=`
    // while keeping structural calls intact
    const isStructural =
      /^(Matrix|vec|parametric|polar|piecewise|Limit|Sum|Product|Integral|Derivative|linreg|ode|ivp|bvp|bisection|newton|secant|dblint|tplint|lineint|surfint|arclength|revvolume|revsurface|minimize|maximize|grad|gradient|jacobian|hessian|divergence|div|curl|nthderiv|tangent|normal|analyze|domain|range|asymptotes|continuity|extrema|inflection|intersect|linsolve|solveaxb|normalcdf|normalinv|poissonpmf|poissoncdf|exppdf|expcdf|uniformpdf|uniformcdf|binompmf|binomcdf|ttest|chisqtest|ci|anova|polyreg|mvreg|residuals|covmat|corrmat|isprime|primes|nthprime|primecount|primefactor|gcd|lcm|mod|modinverse|modpow|modgcd|diophantine|totient|divisors|numdivisors|divsum|mobius|crt|truthtable|tautology|contradiction|equivalent|implies|multinomial|sequence|recurrence|union|intersection|setdiff|powerset|cartesian|graph|adjacency|bfs|dfs|dijkstra|bellmanford|kruskal|prim|toposort|connected|hascycle|bipartite|degrees|laplacian|laplace|inverselaplace|fourier|inversefourier)\s*\(/i.test(
        text
      );
    if (
      !isStructural &&
      !/[;\n|]/.test(text) &&
      !/^<[^>]+>$/.test(text) &&
      !/<[^<>\n]+,[^<>\n]+>/.test(text)
    ) {
      text = applyImplicitMultiplication(text);
    }
  }

  return text.replace(/\s+/g, ' ').trim();
}

function splitTopLevelCsv(raw: string): string[] {
  const parts: string[] = [];
  let dp = 0;
  let db = 0;
  let dc = 0;
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') dp++;
    else if (ch === ')') dp = Math.max(0, dp - 1);
    else if (ch === '[') db++;
    else if (ch === ']') db = Math.max(0, db - 1);
    else if (ch === '{') dc++;
    else if (ch === '}') dc = Math.max(0, dc - 1);
    else if (ch === ',' && dp === 0 && db === 0 && dc === 0) {
      parts.push(raw.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = raw.slice(start).trim();
  if (tail || parts.length > 0) parts.push(tail);
  return parts;
}

function parseOuterCommandCall(expr: string): { name: string; inner: string } | null {
  const t = expr.trim();
  const m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
  if (!m) return null;
  const openIdx = t.indexOf('(', m[1].length);
  let depth = 0;
  for (let i = openIdx; i < t.length; i++) {
    if (t[i] === '(') depth++;
    else if (t[i] === ')') {
      depth--;
      if (depth === 0) {
        if (i !== t.length - 1) return null;
        return { name: m[1], inner: t.slice(openIdx + 1, i) };
      }
    }
  }
  return null;
}

function replaceCommandCallsInText(raw: string, formatter: (name: string, inner: string) => string | null): string {
  let out = raw;
  const fnRe = /\b(dblint|tplint|lineint|surfint|nthderiv|partial|Derivative|diff|Integral|Limit|Sum|Product|grad|gradient|divergence|curl|laplacian|InverseLaplace|Laplace|InverseFourier|Fourier|totient|mobius|primecount)\s*\(/gi;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    let result = '';
    let last = 0;
    fnRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = fnRe.exec(out)) !== null) {
      const openIdx = fnRe.lastIndex - 1;
      let depth = 0;
      let closeIdx = -1;
      for (let i = openIdx; i < out.length; i++) {
        if (out[i] === '(') depth++;
        else if (out[i] === ')') {
          depth--;
          if (depth === 0) {
            closeIdx = i;
            break;
          }
        }
      }
      if (closeIdx < 0) continue;
      const inner = out.slice(openIdx + 1, closeIdx);
      const formatted = formatter(m[1], inner);
      if (formatted !== null) {
        result += out.slice(last, m.index) + formatted;
        last = closeIdx + 1;
        fnRe.lastIndex = closeIdx + 1;
        changed = true;
      }
    }
    if (!changed) break;
    out = result + out.slice(last);
  }
  return out;
}

function formatCommandToPlainMath(name: string, inner: string): string | null {
  const fn = name.toLowerCase();
  const args = splitTopLevelCsv(inner);
  if (fn === 'dblint' && args.length >= 5) {
    return `∬[${args[1]}→${args[2]}, ${args[3]}→${args[4]}] ${args[0]} dx dy`;
  }
  if (fn === 'tplint' && args.length >= 7) {
    return `∭[${args[1]}→${args[2]}, ${args[3]}→${args[4]}, ${args[5]}→${args[6]}] ${args[0]} dx dy dz`;
  }
  if (fn === 'lineint' && args.length >= 4) {
    return `∮[${args[2]}→${args[3]}] ${args[0]} ds`;
  }
  if (fn === 'surfint' && args.length >= 6) {
    return `∬ₛ ${args[0]} dS`;
  }
  if (fn === 'limit' && args.length >= 3) {
    const dRaw = (args[3] || '').toLowerCase();
    const dSym = dRaw === 'left' || dRaw === '-' ? '⁻' : dRaw === 'right' || dRaw === '+' ? '⁺' : '';
    return `lim(${args[1]}→${args[2]}${dSym}) ${args[0]}`;
  }
  if ((fn === 'sum' || fn === 'product') && args.length >= 2) {
    const sym = fn === 'sum' ? '∑' : '∏';
    const spec = args[1].trim();
    if (spec.startsWith('(') && spec.endsWith(')')) {
      const b = splitTopLevelCsv(spec.slice(1, -1));
      if (b.length >= 3) return `${sym}(${b[0]}=${b[1]}→${b[2]}) ${args[0]}`;
    }
    return `${sym} ${args[0]}`;
  }
  if (fn === 'integral' && args.length >= 2) {
    const spec = args[1].trim();
    if (spec.startsWith('(') && spec.endsWith(')')) {
      const b = splitTopLevelCsv(spec.slice(1, -1));
      if (b.length >= 3) return `∫[${b[1]}→${b[2]}] ${args[0]} d${b[0]}`;
    }
    return `∫ ${args[0]} d${spec}`;
  }
  if ((fn === 'derivative' || fn === 'diff') && args.length >= 2) {
    return `d/d${args[1]}(${args[0]})`;
  }
  if (fn === 'nthderiv' && args.length >= 3) {
    return `d${args[2]}/d${args[1]}${args[2]}(${args[0]})`;
  }
  if (fn === 'partial' && args.length >= 2) {
    return `∂/∂${args[1]}(${args[0]})`;
  }
  if ((fn === 'grad' || fn === 'gradient') && args.length >= 1) return `∇(${args[0]})`;
  if (fn === 'divergence' && args.length >= 1) return `∇·${args[0]}`;
  if (fn === 'curl' && args.length >= 1) return `∇×${args[0]}`;
  if (fn === 'laplacian' && args.length >= 1) return `∇²(${args[0]})`;
  if (fn === 'laplace' && args.length >= 1) return `ℒ{${args[0]}}`;
  if (fn === 'inverselaplace' && args.length >= 1) return `ℒ⁻¹{${args[0]}}`;
  if (fn === 'fourier' && args.length >= 1) return `ℱ{${args[0]}}`;
  if (fn === 'inversefourier' && args.length >= 1) return `ℱ⁻¹{${args[0]}}`;
  if (fn === 'totient' && args.length >= 1) return `φ(${args[0]})`;
  if (fn === 'mobius' && args.length >= 1) return `μ(${args[0]})`;
  if (fn === 'primecount' && args.length >= 1) return `π(${args[0]})`;
  return null;
}

/**
 * Formats mathematical strings for human display per §4.2 & §12.6:
 * NEVER leaves raw `*`, `sqrt(...)`, `dblint(...)`, `Limit(...)`, or `Sum(...)` visible to the user.
 */
export function toMathDisplay(raw: string): string {
  if (!raw) return '';
  let s = String(raw);

  // Convert structured engine command calls into standard mathematical notation first
  s = replaceCommandCallsInText(s, formatCommandToPlainMath);

  // Convert ** to ^
  s = s.replace(/\*\*/g, '^');

  // Convert sqrt(...) -> √(...) and simple sqrt(x) -> √x
  for (let pass = 0; pass < 6; pass++) {
    s = s
      .replace(/\bsqrt\(([A-Za-z0-9πθ]+)\)/gi, '√$1')
      .replace(/\bsqrt\(([^()]+)\)/gi, '√($1)')
      .replace(/\bcbrt\(([A-Za-z0-9πθ]+)\)/gi, '∛$1')
      .replace(/\bcbrt\(([^()]+)\)/gi, '∛($1)')
      .replace(/\broot\(([^,()]+),\s*([^()]+)\)/gi, '$2√($1)');
  }

  // Convert abs(...) -> |...|
  for (let pass = 0; pass < 4; pass++) {
    s = s.replace(/\b(?:abs|Abs)\(([^()]+)\)/g, '|$1|');
  }

  // Symbols
  s = s
    .replace(/\bpi\b/gi, 'π')
    .replace(/\btheta\b/gi, 'θ')
    .replace(/\balpha\b/gi, 'α')
    .replace(/\bbeta\b/gi, 'β')
    .replace(/\bgamma\b/gi, 'γ')
    .replace(/\b(?:oo|Infinity)\b/g, '∞')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    .replace(/!=/g, '≠')
    .replace(/\b(asin|acos|atan)\b/g, (_, fn) => 'arc' + fn.slice(1));

  // Subscripts like x_1 -> x₁
  s = s.replace(/([A-Za-z])_([0-9]+)/g, (_, base, digits) => {
    const sub = digits
      .split('')
      .map((d: string) => TO_SUBSCRIPT[d] ?? d)
      .join('');
    return `${base}${sub}`;
  });

  // Exponents like x^2 or x^(12) -> x² or x¹²
  s = s.replace(/\b([A-Za-z])\s*\^\s*\(?-1\)?(?![0-9])/g, '1/$1');
  s = s.replace(/\^\((-?[0-9]+)\)/g, (_, digits) =>
    digits
      .split('')
      .map((d: string) => TO_SUPERSCRIPT[d] ?? d)
      .join('')
  );
  s = s.replace(/\^([0-9]+)/g, (_, digits) =>
    digits
      .split('')
      .map((d: string) => TO_SUPERSCRIPT[d] ?? d)
      .join('')
  );

  // Format vectors vec(a, b) and <a, b> cleanly as ⟨a, b⟩
  s = s.replace(/\bvec\(([^()]+)\)/gi, '⟨$1⟩');
  s = s.replace(/<([^<>]+,[^<>]+)>/g, '⟨$1⟩');

  // Omit explicit multiplication sign between coefficients, variables, functions, and parentheses
  // (e.g. 6*x -> 6x, (x+1)*(x-1) -> (x+1)(x-1)); keep ` × ` only between explicit numeric values.
  s = s.replace(/\s*\*\s*/g, (match, offset, full) => {
    const before = full.slice(0, offset);
    const after = full.slice(offset + match.length);
    const prevCh = before.slice(-1);
    const nextCh = after.slice(0, 1);
    const prevIsNum = /[0-9⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(prevCh);
    const nextIsNum = /[0-9]/.test(nextCh);
    if (prevIsNum && nextIsNum) return ' × ';
    if (prevCh === '⟩' && nextCh === '⟨') return ' · ';
    if (/[A-Za-zαβγθπ]/.test(prevCh) && /^[a-z]{2,}\(/i.test(after)) return ' ';
    return '';
  });

  // Remove redundant leading coefficient 1 before single-letter variables (e.g. 1t -> t, -1x -> -x),
  // while preserving scientific notation (1e5), decimals (0.1x), multi-digit numbers (12x), and identifiers.
  s = s.replace(/(?<![0-9A-Za-z._])1(?=[a-df-zA-DF-Zθ](?![a-zA-Z0-9_]))/g, '');

  // Polish radicals, cube roots, rationalized denominators, trailing .0, and π multiples
  return polishSymbolicDisplay(s);
}

function formatCommandCallToLatex(name: string, inner: string): string | null {
  const fn = name.toLowerCase();
  const args = splitTopLevelCsv(inner);

  if (fn === 'dblint' && args.length >= 5) {
    return `\\int_{${toLatexSafe(args[3])}}^{${toLatexSafe(args[4])}} \\int_{${toLatexSafe(args[1])}}^{${toLatexSafe(args[2])}} ${toLatexSafe(args[0])}\\,dx\\,dy`;
  }
  if (fn === 'tplint' && args.length >= 7) {
    return `\\int_{${toLatexSafe(args[5])}}^{${toLatexSafe(args[6])}} \\int_{${toLatexSafe(args[3])}}^{${toLatexSafe(args[4])}} \\int_{${toLatexSafe(args[1])}}^{${toLatexSafe(args[2])}} ${toLatexSafe(args[0])}\\,dx\\,dy\\,dz`;
  }
  if (fn === 'lineint' && args.length >= 4) {
    return `\\oint_{C\\,:\\,[${toLatexSafe(args[2])},${toLatexSafe(args[3])}]} ${toLatexSafe(args[0])}\\,ds`;
  }
  if (fn === 'surfint' && args.length >= 6) {
    return `\\iint_{S} ${toLatexSafe(args[0])}\\,dS`;
  }
  if (fn === 'integral' && args.length >= 2) {
    const body = toLatexSafe(args[0]);
    const spec = args[1].trim();
    if (spec.startsWith('(') && spec.endsWith(')')) {
      const b = splitTopLevelCsv(spec.slice(1, -1));
      if (b.length >= 3) {
        return `\\int_{${toLatexSafe(b[1])}}^{${toLatexSafe(b[2])}} ${body}\\,d${toLatexSafe(b[0])}`;
      }
    }
    return `\\int ${body}\\,d${toLatexSafe(spec)}`;
  }
  if ((fn === 'derivative' || fn === 'diff') && args.length >= 2) {
    return `\\frac{d}{d${toLatexSafe(args[1])}}\\left(${toLatexSafe(args[0])}\\right)`;
  }
  if (fn === 'nthderiv' && args.length >= 3) {
    const ord = toLatexSafe(args[2]);
    return `\\frac{d^{${ord}}}{d${toLatexSafe(args[1])}^{${ord}}}\\left(${toLatexSafe(args[0])}\\right)`;
  }
  if (fn === 'partial' && args.length >= 2) {
    return `\\frac{\\partial}{\\partial ${toLatexSafe(args[1])}}\\left(${toLatexSafe(args[0])}\\right)`;
  }
  if (fn === 'limit' && args.length >= 3) {
    const dRaw = (args[3] || '').trim().toLowerCase().replace(/^['"]|['"]$/g, '');
    const dirTex =
      dRaw === 'left' || dRaw === '-' || dRaw === '-1'
        ? '^{-}'
        : dRaw === 'right' || dRaw === '+' || dRaw === '+1'
        ? '^{+}'
        : '';
    return `\\lim_{${toLatexSafe(args[1])} \\to ${toLatexSafe(args[2])}${dirTex}} ${toLatexSafe(args[0])}`;
  }
  if ((fn === 'sum' || fn === 'product') && args.length >= 2) {
    const opTex = fn === 'sum' ? '\\sum' : '\\prod';
    const spec = args[1].trim();
    if (spec.startsWith('(') && spec.endsWith(')')) {
      const b = splitTopLevelCsv(spec.slice(1, -1));
      if (b.length >= 3) {
        return `${opTex}_{${toLatexSafe(b[0])}=${toLatexSafe(b[1])}}^{${toLatexSafe(b[2])}} ${toLatexSafe(args[0])}`;
      }
    }
    return `${opTex} ${toLatexSafe(args[0])}`;
  }
  if ((fn === 'grad' || fn === 'gradient') && args.length >= 1) {
    return `\\nabla\\left(${toLatexSafe(args[0])}\\right)`;
  }
  if (fn === 'divergence' && args.length >= 1) {
    return `\\nabla \\cdot ${toLatexSafe(args[0])}`;
  }
  if (fn === 'curl' && args.length >= 1) {
    return `\\nabla \\times ${toLatexSafe(args[0])}`;
  }
  if (fn === 'laplacian' && args.length >= 1) {
    return `\\nabla^{2}\\left(${toLatexSafe(args[0])}\\right)`;
  }
  if (fn === 'laplace' && args.length >= 1) {
    return `\\mathcal{L}\\left\\{${toLatexSafe(args[0])}\\right\\}`;
  }
  if (fn === 'inverselaplace' && args.length >= 1) {
    return `\\mathcal{L}^{-1}\\left\\{${toLatexSafe(args[0])}\\right\\}`;
  }
  if (fn === 'fourier' && args.length >= 1) {
    return `\\mathcal{F}\\left\\{${toLatexSafe(args[0])}\\right\\}`;
  }
  if (fn === 'inversefourier' && args.length >= 1) {
    return `\\mathcal{F}^{-1}\\left\\{${toLatexSafe(args[0])}\\right\\}`;
  }
  if (fn === 'matrix' && args.length >= 1) {
    let body = args[0].trim();
    if (body.startsWith('[') && body.endsWith(']')) {
      const rows = splitTopLevelCsv(body.slice(1, -1))
        .filter((r) => r.startsWith('[') && r.endsWith(']'))
        .map((r) => splitTopLevelCsv(r.slice(1, -1)).map((c) => toLatexSafe(c)).join(' & '));
      if (rows.length > 0) return `\\begin{bmatrix} ${rows.join(' \\\\ ')} \\end{bmatrix}`;
    }
  }
  if (fn === 'vec' && args.length >= 1) {
    return `\\left\\langle ${args.map((a) => toLatexSafe(a)).join(', ')} \\right\\rangle`;
  }
  if ((fn === 'binomial' || fn === 'comb') && args.length === 2) {
    return `\\binom{${toLatexSafe(args[0])}}{${toLatexSafe(args[1])}}`;
  }
  if (fn === 'totient' && args.length === 1) return `\\varphi(${toLatexSafe(args[0])})`;
  if (fn === 'mobius' && args.length === 1) return `\\mu(${toLatexSafe(args[0])})`;
  if (fn === 'primecount' && args.length === 1) return `\\pi(${toLatexSafe(args[0])})`;
  if (fn === 'gcd' && args.length >= 2) return `\\gcd(${args.map((a) => toLatexSafe(a)).join(', ')})`;
  if (fn === 'lcm' && args.length >= 2) return `\\operatorname{lcm}(${args.map((a) => toLatexSafe(a)).join(', ')})`;
  return null;
}

export function toLatexSafe(rawExpr: string): string {
  if (!rawExpr) return '';
  const trimmed = rawExpr.trim();
  if (trimmed === '∅') return '\\emptyset';
  if (trimmed === '(-∞, ∞)' || trimmed === '(-oo, oo)') return '(-\\infty, \\infty)';
  if (trimmed === '+∞' || trimmed === '+Infinity' || trimmed === '+oo') return '+\\infty';
  if (trimmed === '−∞' || trimmed === '-∞' || trimmed === '-Infinity' || trimmed === '-oo') return '-\\infty';
  if (trimmed === '∞' || trimmed === 'Infinity' || trimmed === 'oo') return '\\infty';

  // Handle direct structured command calls first (dblint, tplint, Limit, Sum, Product, etc.)
  const outer = parseOuterCommandCall(trimmed);
  if (outer) {
    const cmdTex = formatCommandCallToLatex(outer.name, outer.inner);
    if (cmdTex) return cmdTex;
  }

  // Handle equations & inequalities cleanly (splitting only at top-level depth 0)
  let dp = 0;
  let db = 0;
  let dc = 0;
  let relIdx = -1;
  let relOp = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '(') dp++;
    else if (ch === ')') dp = Math.max(0, dp - 1);
    else if (ch === '[') db++;
    else if (ch === ']') db = Math.max(0, db - 1);
    else if (ch === '{') dc++;
    else if (ch === '}') dc = Math.max(0, dc - 1);
    else if (dp === 0 && db === 0 && dc === 0) {
      const two = trimmed.slice(i, i + 2);
      if (two === '<=' || two === '>=' || two === '!=') {
        relIdx = i;
        relOp = two;
        break;
      }
      if ('=<>≤≥≠'.includes(ch)) {
        relIdx = i;
        relOp = ch;
        break;
      }
    }
  }
  if (relIdx > 0 && relIdx < trimmed.length - relOp.length && !/^Matrix/i.test(trimmed)) {
    const opMap: Record<string, string> = {
      '<=': '\\le',
      '≤': '\\le',
      '>=': '\\ge',
      '≥': '\\ge',
      '!=': '\\ne',
      '≠': '\\ne',
      '=': '=',
      '<': '<',
      '>': '>',
    };
    const leftTex = toLatexSafe(trimmed.slice(0, relIdx));
    const rightTex = toLatexSafe(trimmed.slice(relIdx + relOp.length));
    return `${leftTex} ${opMap[relOp] || relOp} ${rightTex}`;
  }

  // Handle embedded command calls inside explanatory expressions (e.g. `Limit(1/x, x, 0, right) = Infinity`)
  const hasEmbeddedCommand =
    /\b(dblint|tplint|lineint|surfint|nthderiv|partial|Derivative|diff|Integral|Limit|Sum|Product|grad|gradient|divergence|curl|laplacian|InverseLaplace|Laplace|InverseFourier|Fourier|totient|mobius|primecount)\s*\(/i.test(
      trimmed
    );
  if (hasEmbeddedCommand) {
    return replaceCommandCallsInText(trimmed, formatCommandCallToLatex)
      .replace(/\b(?:oo|Infinity)\b/g, '\\infty ')
      .replace(/∞/g, '\\infty ')
      .replace(/π/g, '\\pi ')
      .replace(/−/g, '-');
  }

  try {
    const prep = trimmed
      .replace(/π/g, 'pi')
      .replace(/θ/g, 'theta')
      .replace(/∞/g, 'oo')
      .replace(/×/g, '*')
      .replace(/−/g, '-')
      .replace(/²/g, '^2')
      .replace(/³/g, '^3')
      .replace(/√\(([^)]+)\)/g, 'sqrt($1)')
      .replace(/√([A-Za-z0-9]+)/g, 'sqrt($1)')
      .replace(/\(\s*([A-Za-z0-9_.]+)\s*\)\s*\^\s*\(\s*([A-Za-z0-9_.+-]+)\s*\)/g, '$1^($2)')
      .replace(/\(\s*([A-Za-z0-9_.]+)\s*\)\s*\^\s*([A-Za-z0-9_.]+)/g, '$1^$2');

    // Protect user-defined function signatures/calls (e.g. f(x), f(x, y), f(5), f'(x))
    // so Nerdamer does not turn f(x) into `f x` or f(5) into `5 f`.
    const BUILTIN_FN_SET = new Set([
      'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
      'asin', 'acos', 'atan', 'acot', 'asec', 'acsc',
      'arcsin', 'arccos', 'arctan', 'arccot', 'arcsec', 'arccsc',
      'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
      'asinh', 'acosh', 'atanh', 'ln', 'log', 'log2', 'log10',
      'exp', 'sqrt', 'cbrt', 'abs', 'sign', 'sgn', 'floor', 'ceil', 'ceiling', 'round',
      'min', 'max', 'mod', 'gcd', 'lcm', 'det', 'inv', 'rank', 'trace', 'rref',
      'erf', 'gamma', 'beta', 'ei', 'li', 'si', 'ci', 're', 'im', 'conj', 'arg',
      'diff', 'integrate', 'limit', 'sum', 'product', 'solve', 'factor', 'expand', 'simplify',
    ]);
    const fnPlaceholders: Array<{ token: string; latex: string }> = [];
    const alphaCode = (idx: number): string => {
      let n = idx;
      let s = '';
      for (let k = 0; k < 4; k++) {
        s = String.fromCharCode(65 + (n % 26)) + s;
        n = Math.floor(n / 26);
      }
      return `FNPH${s}`;
    };
    const protectFnCalls = (input: string): string => {
      let out = '';
      let i = 0;
      while (i < input.length) {
        const rest = input.slice(i);
        const m = rest.match(/^([A-Za-z][A-Za-z0-9_]*'*)(\s*)\(/);
        if (m && (i === 0 || !/[A-Za-z0-9_]/.test(input[i - 1]))) {
          const fullName = m[1];
          const baseName = fullName.replace(/'+/g, '').toLowerCase();
          const primes = fullName.slice(baseName.length);
          const openIdx = i + m[0].length - 1;
          // Match balanced parens
          let depth = 0;
          let closeIdx = -1;
          for (let j = openIdx; j < input.length; j++) {
            if (input[j] === '(') depth++;
            else if (input[j] === ')') {
              depth--;
              if (depth === 0) {
                closeIdx = j;
                break;
              }
            }
          }
          if (closeIdx !== -1 && (!BUILTIN_FN_SET.has(baseName) || baseName === 'ln')) {
            const inner = input.slice(openIdx + 1, closeIdx);
            const argsLatex = inner
              .split(',')
              .map((a) => toLatexSafe(a.trim()))
              .join(', ');
            const token = alphaCode(fnPlaceholders.length);
            const baseDisplay = baseName === 'ln' ? '\\ln' : fullName.replace(/'+/g, '');
            const latex = `${baseDisplay}${baseName === 'ln' ? '' : primes}\\left(${argsLatex}\\right)`;
            const simpleLatex = /^[A-Za-z0-9_,\s.+\-−]+$/.test(inner)
              ? `${baseDisplay}${baseName === 'ln' ? '' : primes}(${inner.trim().replace(/\s*,\s*/g, ', ')})`
              : latex;
            fnPlaceholders.push({ token, latex: simpleLatex });
            out += token;
            i = closeIdx + 1;
            continue;
          }
        }
        out += input[i];
        i++;
      }
      return out;
    };

    const protectedPrep = protectFnCalls(prep);
    const entity = nerdamer(protectedPrep) as unknown as { toTeX?: () => string };
    let tex = entity.toTeX ? entity.toTeX() : '';
    if (tex && !tex.includes('undefined')) {
      for (const ph of fnPlaceholders) {
        tex = tex.replace(new RegExp(ph.token, 'g'), ph.latex);
      }
      return tex
        .replace(/(\d)\s*\\cdot\s*(?=\d)/g, '$1 \\times ')
        .replace(/\s*\\cdot\s*/g, ' ')
        .replace(/\boo\b/g, '\\infty')
        .replace(/\\text\{oo\}/g, '\\infty');
    }
  } catch {
    // fallback formatting below
  }

  return trimmed
    .replace(/(\d)\s*[*×]\s*(?=\d)/g, '$1 \\times ')
    .replace(/\s*[*×]\s*/g, '')
    .replace(/π/g, '\\pi ')
    .replace(/θ/g, '\\theta ')
    .replace(/∞|\boo\b|\bInfinity\b/g, '\\infty ')
    .replace(/²/g, '^{2}')
    .replace(/³/g, '^{3}')
    .replace(/≤|<=/g, '\\le ')
    .replace(/≥|>=/g, '\\ge ')
    .replace(/≠|!=/g, '\\ne ')
    .replace(/−/g, '-')
    .replace(/sqrt\(([^)]+)\)/g, '\\sqrt{$1}')
    .replace(/√\(([^)]+)\)/g, '\\sqrt{$1}')
    .replace(/√([A-Za-z0-9]+)/g, '\\sqrt{$1}');
}
