import { MathEngineError } from './normalizer';
import { ConceptItem, GraphPayload, StepItem } from './types';

export interface NumberTheoryResult {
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

const NT_FN_RE =
  /^(isprime|primes|nthprime|primecount|primefactor|gcd|lcm|mod|modinverse|modpow|modgcd|diophantine|totient|divisors|numdivisors|divsum|mobius|crt)\s*\(/i;

export function isNumberTheoryExpression(norm: string): boolean {
  const s = norm.trim();
  if (NT_FN_RE.test(s)) return true;
  // Integer prime factorization: factor(360) or factor(-120) (keeps polynomial factor(x^2-1) untouched!)
  if (/^factor\s*\(\s*[−-]?\d+\s*\)$/i.test(s)) return true;
  return false;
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

function parseBigIntArg(raw: string, label: string): bigint {
  const clean = raw.trim().replace(/−/g, '-').replace(/^\+/, '').replace(/_/g, '');
  if (!/^-?\d+$/.test(clean)) {
    throw new MathEngineError(`Expected an integer for ${label}, got "${raw}".`, 'INVALID_INTEGER');
  }
  return BigInt(clean);
}

function parseBigIntList(raw: string, label: string): bigint[] {
  const s = raw.trim();
  if (!s.startsWith('[') && !s.startsWith('{')) {
    throw new MathEngineError(`Expected a list like [a1, a2, ...] for ${label}.`, 'INVALID_LIST');
  }
  const inner = s.slice(1, -1).trim();
  if (!inner) throw new MathEngineError(`List for ${label} cannot be empty.`, 'INVALID_LIST');
  return splitArgsTopLevel(inner).map((x, idx) => parseBigIntArg(x, `${label}[${idx}]`));
}

function bigAbs(a: bigint): bigint {
  return a < 0n ? -a : a;
}

function modPos(a: bigint, m: bigint): bigint {
  const mod = bigAbs(m);
  if (mod === 0n) throw new MathEngineError('Modulus cannot be zero.', 'DIV_ZERO');
  return ((a % mod) + mod) % mod;
}

function modPowBig(base: bigint, exp: bigint, mod: bigint): bigint {
  const m = bigAbs(mod);
  if (m === 0n) throw new MathEngineError('Modulus cannot be zero.', 'DIV_ZERO');
  if (m === 1n) return 0n;
  if (exp < 0n) {
    const ext = extGcdBig(modPos(base, m), m);
    if (ext.g !== 1n) {
      throw new MathEngineError(
        `Negative exponent requires modular inverse of ${base} mod ${m}, which does not exist because gcd(${base}, ${m}) = ${ext.g} ≠ 1.`,
        'NO_MOD_INVERSE'
      );
    }
    const inv = modPos(ext.x, m);
    return modPowBig(inv, -exp, m);
  }
  let result = 1n;
  let b = modPos(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    e >>= 1n;
    b = (b * b) % m;
  }
  return result;
}

export function isPrimeBig(n: bigint): boolean {
  if (n < 2n) return false;
  const smallPrimes = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
  for (const p of smallPrimes) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  // Write n - 1 = d * 2^s
  let d = n - 1n;
  let s = 0n;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  // Deterministic bases for all 64-bit integers
  for (const a of smallPrimes) {
    if (a >= n) continue;
    let x = modPowBig(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let witness = true;
    for (let r = 1n; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        witness = false;
        break;
      }
    }
    if (witness) return false;
  }
  return true;
}

function gcdBig(a: bigint, b: bigint): bigint {
  let x = bigAbs(a);
  let y = bigAbs(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function lcmBig(a: bigint, b: bigint): bigint {
  if (a === 0n || b === 0n) return 0n;
  return (bigAbs(a) / gcdBig(a, b)) * bigAbs(b);
}

function extGcdBig(a: bigint, b: bigint): { g: bigint; x: bigint; y: bigint } {
  let oldR = a;
  let r = b;
  let oldS = 1n;
  let s = 0n;
  let oldT = 0n;
  let t = 1n;
  while (r !== 0n) {
    const q = oldR / r;
    [oldR, r] = [r, oldR - q * r];
    [oldS, s] = [s, oldS - q * s];
    [oldT, t] = [t, oldT - q * t];
  }
  if (oldR < 0n) {
    return { g: -oldR, x: -oldS, y: -oldT };
  }
  return { g: oldR, x: oldS, y: oldT };
}

function primeFactorizeBig(nRaw: bigint): Array<{ p: bigint; e: number }> {
  let n = bigAbs(nRaw);
  if (n <= 1n) return [];
  const factors: Array<{ p: bigint; e: number }> = [];
  const pushFactor = (p: bigint) => {
    const last = factors[factors.length - 1];
    if (last && last.p === p) last.e++;
    else factors.push({ p, e: 1 });
  };
  for (const d of [2n, 3n, 5n]) {
    while (n % d === 0n) {
      pushFactor(d);
      n /= d;
    }
  }
  // Wheel trial division up to 10^6 or sqrt(n)
  const limit = 1_000_000n;
  let d = 7n;
  let step = 4n;
  while (d * d <= n && d <= limit) {
    while (n % d === 0n) {
      pushFactor(d);
      n /= d;
    }
    d += step;
    step = step === 4n ? 2n : 4n;
  }
  if (n > 1n) {
    if (isPrimeBig(n)) {
      pushFactor(n);
    } else {
      // Pollard's rho for larger semiprimes
      const rhoSplit = (num: bigint): bigint => {
        if (num % 2n === 0n) return 2n;
        for (let c = 1n; c < 50n; c++) {
          let x = 2n;
          let y = 2n;
          let g = 1n;
          const f = (v: bigint) => (v * v + c) % num;
          while (g === 1n) {
            x = f(x);
            y = f(f(y));
            g = gcdBig(bigAbs(x - y), num);
          }
          if (g !== num) return g;
        }
        return num;
      };
      const stack = [n];
      const rem: bigint[] = [];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        if (cur === 1n) continue;
        if (isPrimeBig(cur)) {
          rem.push(cur);
        } else {
          const factor = rhoSplit(cur);
          if (factor === cur) rem.push(cur);
          else {
            stack.push(factor);
            stack.push(cur / factor);
          }
        }
      }
      rem.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const p of rem) pushFactor(p);
    }
  }
  return factors;
}

const SUP_DIGITS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
};

function toSup(n: number): string {
  return String(n).split('').map((c) => SUP_DIGITS[c] ?? c).join('');
}

function formatFactorsPlain(factors: Array<{ p: bigint; e: number }>, neg = false): string {
  if (!factors.length) return neg ? '-1' : '1';
  const body = factors.map(({ p, e }) => (e === 1 ? `${p}` : `${p}^${e}`)).join(' * ');
  return neg ? `-${body}` : body;
}

function formatFactorsDisplay(factors: Array<{ p: bigint; e: number }>, neg = false): string {
  if (!factors.length) return neg ? '−1' : '1';
  const body = factors.map(({ p, e }) => (e === 1 ? `${p}` : `${p}${toSup(e)}`)).join(' × ');
  return neg ? `−${body}` : body;
}

function formatFactorsLatex(factors: Array<{ p: bigint; e: number }>, neg = false): string {
  if (!factors.length) return neg ? '-1' : '1';
  const body = factors.map(({ p, e }) => (e === 1 ? `${p}` : `${p}^{${e}}`)).join(' \\cdot ');
  return neg ? `-${body}` : body;
}

function sievePrimesUpTo(limit: number): number[] {
  if (limit < 2) return [];
  const isP = new Uint8Array(limit + 1);
  isP.fill(1);
  isP[0] = 0;
  isP[1] = 0;
  for (let i = 2; i * i <= limit; i++) {
    if (isP[i]) {
      for (let j = i * i; j <= limit; j += i) isP[j] = 0;
    }
  }
  const out: number[] = [];
  for (let i = 2; i <= limit; i++) if (isP[i]) out.push(i);
  return out;
}

function getAllDivisors(nRaw: bigint): bigint[] {
  const n = bigAbs(nRaw);
  if (n === 0n) throw new MathEngineError('0 has infinitely many divisors.', 'INVALID_ARG');
  const factors = primeFactorizeBig(n);
  let divs: bigint[] = [1n];
  for (const { p, e } of factors) {
    const next: bigint[] = [];
    let pe = 1n;
    for (let i = 0; i <= e; i++) {
      for (const d of divs) next.push(d * pe);
      pe *= p;
    }
    divs = next;
  }
  divs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return divs;
}

export function solveNumberTheory(norm: string): NumberTheoryResult {
  const m = norm.trim().match(/^([A-Za-z]+)\s*\(([\s\S]*)\)$/);
  if (!m) {
    throw new MathEngineError('Invalid number theory command syntax.', 'INVALID_SYNTAX');
  }
  const fn = m[1].toLowerCase();
  const args = splitArgsTopLevel(m[2]);
  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [{ label: 'Number Theory', category: 'algebra' }];
  const warnings: string[] = [];

  if (fn === 'isprime') {
    if (args.length !== 1) throw new MathEngineError('Use isprime(n). Example: isprime(97)', 'INVALID_ARGS');
    const n = parseBigIntArg(args[0], 'n');
    const p = isPrimeBig(n);
    let reason = p
      ? `${n} has no non-trivial divisors (verified via deterministic Miller-Rabin primality test).`
      : n < 2n
      ? `Primes are integers greater than 1.`
      : (() => {
          const fs = primeFactorizeBig(n);
          return `${n} = ${formatFactorsDisplay(fs)} is composite.`;
        })();
    steps.push({ step: 1, title: `Primality Test for ${n}`, rule: 'Miller-Rabin Primality Test', explanation: reason, expression: p ? 'true (Prime)' : 'false (Composite)', latex: p ? '\\text{true}' : '\\text{false}' });
    return {
      problemTypeLabel: 'Primality Test',
      finalAnswer: p ? 'true' : 'false',
      finalDisplay: p ? 'true (Prime)' : 'false (Not Prime)',
      finalLatex: p ? '\\text{true}' : '\\text{false}',
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  if (fn === 'primefactor' || fn === 'factor') {
    if (args.length !== 1) throw new MathEngineError(`Use ${fn}(n). Example: ${fn}(360)`, 'INVALID_ARGS');
    const n = parseBigIntArg(args[0], 'n');
    if (n === 0n) throw new MathEngineError('0 does not have a unique prime factorization.', 'INVALID_INTEGER');
    const fs = primeFactorizeBig(n);
    const plain = formatFactorsPlain(fs, n < 0n);
    const display = formatFactorsDisplay(fs, n < 0n);
    const latex = formatFactorsLatex(fs, n < 0n);
    steps.push({
      step: 1,
      title: `Prime Factorization of ${n}`,
      rule: 'Fundamental Theorem of Arithmetic',
      explanation: `Divide out prime factors repeatedly: ${n} = ${display}.`,
      expression: display,
      latex,
    });
    return {
      problemTypeLabel: 'Prime Factorization',
      finalAnswer: plain,
      finalDisplay: display,
      finalLatex: latex,
      isExact: true,
      steps,
      concepts,
      warnings,
      graph: null,
    };
  }

  if (fn === 'primes') {
    if (args.length < 1 || args.length > 2) throw new MathEngineError('Use primes(n) or primes(a, b). Example: primes(1, 50)', 'INVALID_ARGS');
    const lo = args.length === 1 ? 2n : parseBigIntArg(args[0], 'a');
    const hi = args.length === 1 ? parseBigIntArg(args[0], 'n') : parseBigIntArg(args[1], 'b');
    if (hi < lo) throw new MathEngineError('Upper bound must be ≥ lower bound.', 'INVALID_RANGE');
    if (hi <= 200_000n && lo >= 0n) {
      const list = sievePrimesUpTo(Number(hi)).filter((p) => BigInt(p) >= lo);
      const preview = list.length > 100 ? `${list.slice(0, 100).join(', ')}, ... (${list.length} total)` : list.join(', ');
      steps.push({
        step: 1,
        title: `Sieve of Eratosthenes on [${lo}, ${hi}]`,
        rule: 'Prime Enumeration',
        explanation: `Found ${list.length} prime number(s).`,
        expression: `[${preview}]`,
        latex: `\\{${list.slice(0, 40).join(', ')}${list.length > 40 ? ', \\dots' : ''}\\}`,
      });
      return {
        problemTypeLabel: 'Prime Numbers',
        finalAnswer: `[${list.join(', ')}]`,
        finalDisplay: `[${preview}]`,
        finalLatex: `\\{${list.slice(0, 40).join(', ')}${list.length > 40 ? ', \\dots' : ''}\\}`,
        isExact: true,
        steps,
        concepts,
        warnings,
        graph: null,
      };
    }
    if (hi - lo > 5000n) {
      throw new MathEngineError('Range width for large primes cannot exceed 5000.', 'RANGE_TOO_LARGE');
    }
    const list: bigint[] = [];
    for (let x = lo < 2n ? 2n : lo; x <= hi; x++) {
      if (isPrimeBig(x)) list.push(x);
    }
    const s = `[${list.join(', ')}]`;
    steps.push({ step: 1, title: `Primes in [${lo}, ${hi}]`, rule: 'Miller-Rabin Scan', explanation: `Found ${list.length} prime(s).`, expression: s, latex: `\\{${list.slice(0, 40).join(', ')}\\}` });
    return { problemTypeLabel: 'Prime Numbers', finalAnswer: s, finalDisplay: s, finalLatex: s, isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'nthprime') {
    if (args.length !== 1) throw new MathEngineError('Use nthprime(n). Example: nthprime(100)', 'INVALID_ARGS');
    const kBig = parseBigIntArg(args[0], 'n');
    if (kBig < 1n || kBig > 100_000n) throw new MathEngineError('n must be between 1 and 100,000.', 'RANGE_ERROR');
    const k = Number(kBig);
    const upper = k < 6 ? 15 : Math.ceil(k * (Math.log(k) + Math.log(Math.log(k))) * 1.25) + 10;
    const ps = sievePrimesUpTo(upper);
    const val = ps[k - 1];
    steps.push({ step: 1, title: `Find the ${k}th Prime`, rule: 'Sieve of Eratosthenes', explanation: `Generated primes up to ${upper} and selected index ${k}.`, expression: String(val), latex: String(val) });
    return { problemTypeLabel: 'nth Prime', finalAnswer: String(val), finalDisplay: String(val), finalLatex: String(val), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'primecount') {
    if (args.length !== 1) throw new MathEngineError('Use primecount(n). Example: primecount(100)', 'INVALID_ARGS');
    const nBig = parseBigIntArg(args[0], 'n');
    if (nBig < 0n || nBig > 1_000_000n) throw new MathEngineError('n must be between 0 and 1,000,000.', 'RANGE_ERROR');
    const count = sievePrimesUpTo(Number(nBig)).length;
    steps.push({ step: 1, title: `Prime-Counting Function π(${nBig})`, rule: 'Sieve Count', explanation: `There are ${count} primes ≤ ${nBig}.`, expression: String(count), latex: `\\pi(${nBig}) = ${count}` });
    return { problemTypeLabel: 'Prime Count π(n)', finalAnswer: String(count), finalDisplay: String(count), finalLatex: `${count}`, isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'gcd') {
    if (args.length < 2) throw new MathEngineError('Use gcd(a, b, ...). Example: gcd(48, 180)', 'INVALID_ARGS');
    const nums = args.map((a, i) => parseBigIntArg(a, `arg${i + 1}`));
    const g = nums.reduce((acc, x) => gcdBig(acc, x), 0n);
    steps.push({ step: 1, title: `Euclidean Algorithm`, rule: 'gcd(a, b) = gcd(b, a mod b)', explanation: `gcd(${nums.join(', ')}) = ${g}.`, expression: String(g), latex: String(g) });
    return { problemTypeLabel: 'Greatest Common Divisor', finalAnswer: String(g), finalDisplay: String(g), finalLatex: String(g), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'lcm') {
    if (args.length < 2) throw new MathEngineError('Use lcm(a, b, ...). Example: lcm(12, 18)', 'INVALID_ARGS');
    const nums = args.map((a, i) => parseBigIntArg(a, `arg${i + 1}`));
    const l = nums.reduce((acc, x) => lcmBig(acc, x), 1n);
    steps.push({ step: 1, title: `Least Common Multiple`, rule: 'lcm(a, b) = |a·b| / gcd(a, b)', explanation: `lcm(${nums.join(', ')}) = ${l}.`, expression: String(l), latex: String(l) });
    return { problemTypeLabel: 'Least Common Multiple', finalAnswer: String(l), finalDisplay: String(l), finalLatex: String(l), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'mod') {
    if (args.length !== 2) throw new MathEngineError('Use mod(a, m). Example: mod(-7, 5)', 'INVALID_ARGS');
    const a = parseBigIntArg(args[0], 'a');
    const mod = parseBigIntArg(args[1], 'm');
    const r = modPos(a, mod);
    steps.push({ step: 1, title: `Modular Residue`, rule: '0 ≤ r < |m|', explanation: `${a} ≡ ${r} (mod ${bigAbs(mod)}).`, expression: String(r), latex: `${a} \\equiv ${r} \\pmod{${bigAbs(mod)}}` });
    return { problemTypeLabel: 'Modular Arithmetic', finalAnswer: String(r), finalDisplay: String(r), finalLatex: String(r), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'modgcd') {
    if (args.length !== 2) throw new MathEngineError('Use modgcd(a, b). Example: modgcd(240, 46)', 'INVALID_ARGS');
    const a = parseBigIntArg(args[0], 'a');
    const b = parseBigIntArg(args[1], 'b');
    const { g, x, y } = extGcdBig(a, b);
    const disp = `gcd = ${g}, x = ${x}, y = ${y}`;
    steps.push({
      step: 1,
      title: `Extended Euclidean Algorithm`,
      rule: "Bézout's Identity: ax + by = gcd(a, b)",
      explanation: `(${a})(${x}) + (${b})(${y}) = ${g}.`,
      expression: disp,
      latex: `\\gcd(${a},${b})=${g},\\; (${a})(${x})+(${b})(${y})=${g}`,
    });
    return { problemTypeLabel: 'Extended GCD & Bézout', finalAnswer: disp, finalDisplay: disp, finalLatex: `\\gcd = ${g},\\; x = ${x},\\; y = ${y}`, isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'modinverse') {
    if (args.length !== 2) throw new MathEngineError('Use modinverse(a, m). Example: modinverse(3, 11)', 'INVALID_ARGS');
    const a = parseBigIntArg(args[0], 'a');
    const mod = bigAbs(parseBigIntArg(args[1], 'm'));
    if (mod === 0n) throw new MathEngineError('Modulus cannot be zero.', 'DIV_ZERO');
    const { g, x } = extGcdBig(modPos(a, mod), mod);
    if (g !== 1n) {
      throw new MathEngineError(
        `Modular inverse of ${a} mod ${mod} does not exist because gcd(${a}, ${mod}) = ${g} ≠ 1.`,
        'NO_MOD_INVERSE'
      );
    }
    const inv = modPos(x, mod);
    steps.push({
      step: 1,
      title: 'Extended Euclidean Algorithm',
      rule: 'a · a⁻¹ ≡ 1 (mod m)',
      explanation: `gcd(${a}, ${mod}) = 1. Check: (${a} × ${inv}) mod ${mod} = ${modPos(a * inv, mod)}.`,
      expression: String(inv),
      latex: `${a}^{-1} \\equiv ${inv} \\pmod{${mod}}`,
    });
    return {
      problemTypeLabel: 'Modular Inverse',
      finalAnswer: String(inv),
      finalDisplay: String(inv),
      finalLatex: String(inv),
      isExact: true,
      steps,
      concepts,
      warnings,
      verification: `(${a} × ${inv}) mod ${mod} = 1`,
      graph: null,
    };
  }

  if (fn === 'modpow') {
    if (args.length !== 3) throw new MathEngineError('Use modpow(a, b, m). Example: modpow(3, 200, 13)', 'INVALID_ARGS');
    const a = parseBigIntArg(args[0], 'base');
    const b = parseBigIntArg(args[1], 'exponent');
    const mod = bigAbs(parseBigIntArg(args[2], 'modulus'));
    const r = modPowBig(a, b, mod);
    steps.push({
      step: 1,
      title: 'Binary Modular Exponentiation',
      rule: 'Repeated Squaring',
      explanation: `Computed ${a}^${b} mod ${mod} using exact BigInt exponentiation by squaring.`,
      expression: String(r),
      latex: `${a}^{${b}} \\equiv ${r} \\pmod{${mod}}`,
    });
    return { problemTypeLabel: 'Modular Exponentiation', finalAnswer: String(r), finalDisplay: String(r), finalLatex: String(r), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'diophantine') {
    if (args.length !== 3) throw new MathEngineError('Use diophantine(a, b, c) to solve ax + by = c. Example: diophantine(6, 9, 15)', 'INVALID_ARGS');
    const a = parseBigIntArg(args[0], 'a');
    const b = parseBigIntArg(args[1], 'b');
    const c = parseBigIntArg(args[2], 'c');
    if (a === 0n && b === 0n) {
      const msg = c === 0n ? 'All integer pairs (x, y) ∈ ℤ²' : 'No integer solutions (0 ≠ c)';
      return { problemTypeLabel: 'Linear Diophantine Equation', finalAnswer: msg, finalDisplay: msg, finalLatex: `\\text{${msg}}`, isExact: true, steps: [{ step: 1, title: 'Degenerate Equation', rule: '0 = c', explanation: msg, expression: msg, latex: msg }], concepts, warnings, graph: null };
    }
    const { g, x: x1, y: y1 } = extGcdBig(a, b);
    if (c % g !== 0n) {
      const msg = `No integer solutions (gcd(${a}, ${b}) = ${g} does not divide ${c})`;
      steps.push({ step: 1, title: 'Existence Check', rule: 'gcd(a, b) | c', explanation: msg, expression: 'No solution', latex: '\\text{No integer solutions}' });
      return { problemTypeLabel: 'Linear Diophantine Equation', finalAnswer: 'No integer solutions', finalDisplay: msg, finalLatex: '\\text{No integer solutions}', isExact: true, steps, concepts, warnings, graph: null };
    }
    const k = c / g;
    const x0 = x1 * k;
    const y0 = y1 * k;
    const stepX = b / g;
    const stepY = -a / g;
    const disp = `x = ${x0} ${stepX >= 0n ? '+' : '−'} ${bigAbs(stepX)}t, y = ${y0} ${stepY >= 0n ? '+' : '−'} ${bigAbs(stepY)}t (t ∈ ℤ)`;
    const plain = `x = ${x0} + (${stepX})*t, y = ${y0} + (${stepY})*t`;
    steps.push({
      step: 1,
      title: 'Solve via Extended Euclidean Algorithm',
      rule: 'gcd(a, b) | c',
      explanation: `gcd(${a}, ${b}) = ${g} divides ${c}. Particular solution: (x₀, y₀) = (${x0}, ${y0}). Check: ${a}(${x0}) + ${b}(${y0}) = ${a * x0 + b * y0}.`,
      expression: disp,
      latex: `x = ${x0} ${stepX >= 0n ? '+' : '-'} ${bigAbs(stepX)}t,\\; y = ${y0} ${stepY >= 0n ? '+' : '-'} ${bigAbs(stepY)}t,\\; t \\in \\mathbb{Z}`,
    });
    return {
      problemTypeLabel: 'Linear Diophantine Equation',
      finalAnswer: plain,
      finalDisplay: disp,
      finalLatex: `x = ${x0} ${stepX >= 0n ? '+' : '-'} ${bigAbs(stepX)}t,\\; y = ${y0} ${stepY >= 0n ? '+' : '-'} ${bigAbs(stepY)}t`,
      isExact: true,
      steps,
      concepts,
      warnings,
      verification: `${a}·(${x0}) + ${b}·(${y0}) = ${c}`,
      graph: null,
    };
  }

  if (fn === 'totient') {
    if (args.length !== 1) throw new MathEngineError('Use totient(n). Example: totient(36)', 'INVALID_ARGS');
    const n = parseBigIntArg(args[0], 'n');
    if (n < 1n) throw new MathEngineError('Euler totient requires a positive integer n ≥ 1.', 'INVALID_INTEGER');
    const fs = primeFactorizeBig(n);
    let phi = n;
    for (const { p } of fs) {
      phi = (phi / p) * (p - 1n);
    }
    steps.push({
      step: 1,
      title: `Euler's Totient φ(${n})`,
      rule: 'φ(n) = n ∏ (1 − 1/p)',
      explanation: `Prime factorization: ${formatFactorsDisplay(fs)}. Multiplying by (1 − 1/p) for each distinct prime gives φ(${n}) = ${phi}.`,
      expression: String(phi),
      latex: `\\varphi(${n}) = ${phi}`,
    });
    return { problemTypeLabel: "Euler's Totient φ(n)", finalAnswer: String(phi), finalDisplay: String(phi), finalLatex: String(phi), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'divisors') {
    if (args.length !== 1) throw new MathEngineError('Use divisors(n). Example: divisors(36)', 'INVALID_ARGS');
    const n = parseBigIntArg(args[0], 'n');
    const divs = getAllDivisors(n);
    const s = `[${divs.join(', ')}]`;
    steps.push({ step: 1, title: `Positive Divisors of ${bigAbs(n)}`, rule: 'Generate from Prime Factorization', explanation: `Found ${divs.length} positive divisor(s).`, expression: s, latex: `\\{${divs.slice(0, 40).join(', ')}\\}` });
    return { problemTypeLabel: 'Divisors', finalAnswer: s, finalDisplay: s, finalLatex: `\\{${divs.slice(0, 40).join(', ')}\\}`, isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'numdivisors') {
    if (args.length !== 1) throw new MathEngineError('Use numdivisors(n). Example: numdivisors(360)', 'INVALID_ARGS');
    const n = parseBigIntArg(args[0], 'n');
    if (n === 0n) throw new MathEngineError('0 has infinitely many divisors.', 'INVALID_INTEGER');
    const fs = primeFactorizeBig(n);
    const count = fs.reduce((acc, f) => acc * BigInt(f.e + 1), 1n);
    steps.push({ step: 1, title: `Number of Divisors τ(${bigAbs(n)})`, rule: 'τ(n) = ∏ (eᵢ + 1)', explanation: `From ${formatFactorsDisplay(fs)}: ${fs.map((f) => `(${f.e}+1)`).join(' × ') || '1'} = ${count}.`, expression: String(count), latex: `\\tau(${bigAbs(n)}) = ${count}` });
    return { problemTypeLabel: 'Divisor Count τ(n)', finalAnswer: String(count), finalDisplay: String(count), finalLatex: String(count), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'divsum') {
    if (args.length !== 1) throw new MathEngineError('Use divsum(n). Example: divsum(28)', 'INVALID_ARGS');
    const n = parseBigIntArg(args[0], 'n');
    if (n === 0n) throw new MathEngineError('0 has infinitely many divisors.', 'INVALID_INTEGER');
    const fs = primeFactorizeBig(n);
    let sigma = 1n;
    for (const { p, e } of fs) {
      let term = 1n;
      let pe = 1n;
      for (let i = 1; i <= e; i++) {
        pe *= p;
        term += pe;
      }
      sigma *= term;
    }
    const isPerfect = sigma === 2n * bigAbs(n);
    steps.push({ step: 1, title: `Sum of Divisors σ(${bigAbs(n)})`, rule: 'σ(n) = ∏ (p^(e+1) − 1)/(p − 1)', explanation: `σ(${bigAbs(n)}) = ${sigma}${isPerfect ? ` (${bigAbs(n)} is a perfect number!)` : ''}.`, expression: String(sigma), latex: `\\sigma(${bigAbs(n)}) = ${sigma}` });
    return { problemTypeLabel: 'Sum of Divisors σ(n)', finalAnswer: String(sigma), finalDisplay: String(sigma), finalLatex: String(sigma), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'mobius') {
    if (args.length !== 1) throw new MathEngineError('Use mobius(n). Example: mobius(30)', 'INVALID_ARGS');
    const n = parseBigIntArg(args[0], 'n');
    if (n < 1n) throw new MathEngineError('Möbius function requires a positive integer n ≥ 1.', 'INVALID_INTEGER');
    const fs = primeFactorizeBig(n);
    const hasSquare = fs.some((f) => f.e >= 2);
    const mu = n === 1n ? 1 : hasSquare ? 0 : fs.length % 2 === 0 ? 1 : -1;
    const reason = n === 1n ? 'μ(1) = 1.' : hasSquare ? `${n} is divisible by a prime square (${formatFactorsDisplay(fs)}), so μ(${n}) = 0.` : `${n} is a product of ${fs.length} distinct primes (${formatFactorsDisplay(fs)}), so μ(${n}) = (−1)^${fs.length} = ${mu}.`;
    steps.push({ step: 1, title: `Möbius Function μ(${n})`, rule: 'Square-Free Prime Parity', explanation: reason, expression: String(mu), latex: `\\mu(${n}) = ${mu}` });
    return { problemTypeLabel: 'Möbius Function μ(n)', finalAnswer: String(mu), finalDisplay: String(mu), finalLatex: String(mu), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'crt') {
    // Support crt([a1,a2,...], [m1,m2,...]) OR crt(a1, m1, a2, m2, ...)
    let remainders: bigint[] = [];
    let moduli: bigint[] = [];
    if (args.length === 2 && (args[0].startsWith('[') || args[0].startsWith('{'))) {
      remainders = parseBigIntList(args[0], 'remainders');
      moduli = parseBigIntList(args[1], 'moduli');
    } else if (args.length >= 4 && args.length % 2 === 0) {
      for (let i = 0; i < args.length; i += 2) {
        remainders.push(parseBigIntArg(args[i], `a${i / 2 + 1}`));
        moduli.push(parseBigIntArg(args[i + 1], `m${i / 2 + 1}`));
      }
    } else {
      throw new MathEngineError('Use crt([a1, a2, ...], [m1, m2, ...]). Example: crt([2, 3, 2], [3, 5, 7])', 'INVALID_ARGS');
    }
    if (remainders.length !== moduli.length || remainders.length === 0) {
      throw new MathEngineError('Remainders and moduli lists must have the same non-zero length.', 'INVALID_ARGS');
    }
    // General iterative CRT (works for coprime & non-coprime compatible systems)
    let x = modPos(remainders[0], moduli[0]);
    let M = bigAbs(moduli[0]);
    for (let i = 1; i < remainders.length; i++) {
      const a = modPos(remainders[i], moduli[i]);
      const m2 = bigAbs(moduli[i]);
      const { g, x: s } = extGcdBig(M, m2);
      if ((a - x) % g !== 0n) {
        throw new MathEngineError(
          `System of congruences has no solution: x ≡ ${x} (mod ${M}) and x ≡ ${a} (mod ${m2}) are inconsistent (gcd = ${g}).`,
          'CRT_INCONSISTENT'
        );
      }
      const l = (M / g) * m2;
      const k = ((a - x) / g) * s;
      x = modPos(x + M * k, l);
      M = l;
    }
    const disp = `x ≡ ${x} (mod ${M})`;
    const eqs = remainders.map((r, i) => `x ≡ ${r} (mod ${bigAbs(moduli[i])})`).join(', ');
    steps.push({
      step: 1,
      title: 'Chinese Remainder Theorem',
      rule: 'Iterative Congruence Merging',
      explanation: `Solved ${eqs}. Unique solution modulo ${M}: ${disp}.`,
      expression: disp,
      latex: `x \\equiv ${x} \\pmod{${M}}`,
    });
    return {
      problemTypeLabel: 'Chinese Remainder Theorem',
      finalAnswer: String(x),
      finalDisplay: disp,
      finalLatex: `x \\equiv ${x} \\pmod{${M}}`,
      isExact: true,
      steps,
      concepts,
      warnings,
      verification: remainders.map((r, i) => `${x} mod ${bigAbs(moduli[i])} = ${modPos(x, moduli[i])}`).join(' | '),
      graph: null,
    };
  }

  throw new MathEngineError(`Unknown number theory command "${fn}".`, 'UNKNOWN_COMMAND');
}
