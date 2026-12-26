import nerdamer from 'nerdamer';
import { MathEngineError, toLatexSafe, toMathDisplay } from './normalizer';
import { polishSymbolicDisplay } from './symbolicFormat';
import { ConceptItem, GraphPayload, StepItem } from './types';

export interface TransformEngineResult {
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

const TRANSFORM_RE = /^(laplacian|laplace|inverselaplace|fourier|inversefourier)\s*\(/i;

export function isTransformExpression(norm: string): boolean {
  return TRANSFORM_RE.test(norm.trim());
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

function splitTopLevelAddSub(raw: string): Array<{ sign: number; term: string }> {
  const s = raw.trim().replace(/−/g, '-');
  const out: Array<{ sign: number; term: string }> = [];
  let depth = 0;
  let cur = '';
  let sign = 1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (depth === 0 && (ch === '+' || ch === '-') && cur.trim() !== '') {
      out.push({ sign, term: cur.trim() });
      sign = ch === '+' ? 1 : -1;
      cur = '';
    } else if (depth === 0 && ch === '-' && cur.trim() === '') {
      sign = -sign;
    } else if (depth === 0 && ch === '+' && cur.trim() === '') {
      // keep sign
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push({ sign, term: cur.trim() });
  return out;
}

function stripOuterParens(raw: string): string {
  let s = raw.trim();
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0;
    let wrapsAll = true;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') depth++;
      else if (s[i] === ')') {
        depth--;
        if (depth === 0 && i < s.length - 1) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (!wrapsAll) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}

function extractLeadingConst(term: string, varName: string): { coeff: string; core: string } {
  const s = stripOuterParens(term);
  const vEsc = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Detect variable even when preceded by a digit via implicit multiplication (e.g. exp(-3t), sin(2t))
  const reVar = new RegExp(`(^|[^A-Za-z])${vEsc}([^A-Za-z]|$)`);
  if (!reVar.test(s)) return { coeff: s, core: '1' };
  const m = s.match(/^([+-]?(?:\d+(?:\.\d+)?|\d+\/\d+|pi|e))\s*\*\s*(.+)$/i);
  if (m && !reVar.test(m[1])) {
    return { coeff: m[1], core: m[2].trim() };
  }
  return { coeff: '1', core: s };
}

function fact(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

function canonicalizeTransformCore(raw: string): string {
  let c = raw.replace(/\s+/g, '');
  // Unwrap simple parenthesized atoms and exponents emitted by visual AST:
  // (1)/(s+3) -> 1/(s+3), (s)/((s)^(2)+4) -> s/(s^2+4), (4)/(4+(w)^(2)) -> 4/(4+w^2)
  for (let i = 0; i < 4; i++) {
    c = c
      .replace(/\(([A-Za-z0-9.]+)\)\^/g, '$1^')
      .replace(/\^\(([A-Za-z0-9.+-]+)\)/g, '^$1')
      .replace(/^\(([A-Za-z0-9.]+)\)\//g, '$1/');
  }
  // Unwrap redundant outer parens in denominator if single paren group wraps entire denom e.g. 4/((4+w^2))
  c = c.replace(/\/\(\(([^()]+)\)\)$/, '/($1)');
  return c;
}

function laplaceTerm(rawTerm: string, t: string, s: string): string | null {
  const { coeff, core } = extractLeadingConst(rawTerm, t);
  const c = canonicalizeTransformCore(core);
  const tE = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wrap = (res: string) => (coeff === '1' ? res : `(${coeff})*(${res})`);

  // 1 -> 1/s
  if (c === '1') return wrap(`1/${s}`);
  // t -> 1/s^2
  if (c === t) return wrap(`1/${s}^2`);
  // t^n -> n!/s^(n+1)
  const powM = c.match(new RegExp(`^${tE}\\^\\(?(\\d+)\\)?$`));
  if (powM) {
    const n = Number(powM[1]);
    return wrap(`${fact(n)}/${s}^${n + 1}`);
  }
  // e^(a*t) or exp(a*t)
  const expM = c.match(new RegExp(`^(?:exp\\(|e\\^\\(?)([+-]?[\\d./]*)\\*?${tE}\\)?$`));
  if (expM) {
    const aStr = expM[1] === '' ? '1' : expM[1] === '-' ? '-1' : expM[1];
    const a = Number(aStr);
    if (Number.isFinite(a)) {
      if (a === 0) return wrap(`1/${s}`);
      return wrap(a > 0 ? `1/(${s}-${a})` : `1/(${s}+${-a})`);
    }
  }
  // sin(w*t)
  const sinM = c.match(new RegExp(`^sin\\(([+-]?[\\d./]*)\\*?${tE}\\)$`, 'i'));
  if (sinM) {
    const wStr = sinM[1] === '' ? '1' : sinM[1] === '-' ? '-1' : sinM[1];
    const w = Number(wStr);
    if (Number.isFinite(w)) return wrap(`${w}/(${s}^2+${w * w})`);
  }
  // cos(w*t)
  const cosM = c.match(new RegExp(`^cos\\(([+-]?[\\d./]*)\\*?${tE}\\)$`, 'i'));
  if (cosM) {
    const wStr = cosM[1] === '' ? '1' : cosM[1] === '-' ? '-1' : cosM[1];
    const w = Number(wStr);
    if (Number.isFinite(w)) return wrap(`${s}/(${s}^2+${w * w})`);
  }
  // sinh(a*t)
  const sinhM = c.match(new RegExp(`^sinh\\(([+-]?[\\d./]*)\\*?${tE}\\)$`, 'i'));
  if (sinhM) {
    const a = Number(sinhM[1] === '' ? '1' : sinhM[1] === '-' ? '-1' : sinhM[1]);
    if (Number.isFinite(a)) return wrap(`${a}/(${s}^2-${a * a})`);
  }
  // cosh(a*t)
  const coshM = c.match(new RegExp(`^cosh\\(([+-]?[\\d./]*)\\*?${tE}\\)$`, 'i'));
  if (coshM) {
    const a = Number(coshM[1] === '' ? '1' : coshM[1] === '-' ? '-1' : coshM[1]);
    if (Number.isFinite(a)) return wrap(`${s}/(${s}^2-${a * a})`);
  }
  // exp(a*t)*sin(w*t) or exp(a*t)*cos(w*t)
  const expTrig = c.match(new RegExp(`^(?:exp\\(|e\\^\\(?)([+-]?[\\d./]*)\\*?${tE}\\)?\\*(sin|cos)\\(([+-]?[\\d./]*)\\*?${tE}\\)$`, 'i'));
  if (expTrig) {
    const a = Number(expTrig[1] === '' ? '1' : expTrig[1] === '-' ? '-1' : expTrig[1]);
    const isSin = expTrig[2].toLowerCase() === 'sin';
    const w = Number(expTrig[3] === '' ? '1' : expTrig[3] === '-' ? '-1' : expTrig[3]);
    if (Number.isFinite(a) && Number.isFinite(w)) {
      const shifted = a === 0 ? s : a > 0 ? `(${s}-${a})` : `(${s}+${-a})`;
      return wrap(isSin ? `${w}/(${shifted}^2+${w * w})` : `${shifted}/(${shifted}^2+${w * w})`);
    }
  }
  // t^n * exp(a*t)
  const tnExp = c.match(new RegExp(`^${tE}(?:\\^\\(?(\\d+)\\)?)?\\*(?:exp\\(|e\\^\\(?)([+-]?[\\d./]*)\\*?${tE}\\)?$`, 'i'));
  if (tnExp) {
    const n = tnExp[1] ? Number(tnExp[1]) : 1;
    const a = Number(tnExp[2] === '' ? '1' : tnExp[2] === '-' ? '-1' : tnExp[2]);
    if (Number.isFinite(a)) {
      const shifted = a === 0 ? s : a > 0 ? `(${s}-${a})` : `(${s}+${-a})`;
      return wrap(`${fact(n)}/${shifted}^${n + 1}`);
    }
  }
  // dirac(t) / delta(t)
  if (c === `dirac(${t})` || c === `delta(${t})`) return wrap('1');
  const dirShift = c.match(new RegExp(`^(?:dirac|delta)\\(${tE}-([\\d./]+)\\)$`, 'i'));
  if (dirShift) return wrap(`exp(-${dirShift[1]}*${s})`);
  // heaviside(t-a) / u(t-a)
  const hsM = c.match(new RegExp(`^(?:heaviside|u)\\(${tE}-([\\d./]+)\\)$`, 'i'));
  if (hsM) return wrap(`exp(-${hsM[1]}*${s})/${s}`);
  return null;
}

function invLaplaceTerm(rawTerm: string, s: string, t: string): string | null {
  const { coeff, core } = extractLeadingConst(rawTerm, s);
  const c = canonicalizeTransformCore(core);
  const sE = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wrap = (res: string) => (coeff === '1' ? res : `(${coeff})*(${res})`);

  // 1 -> delta(t)
  if (c === '1') return wrap(`delta(${t})`);
  // 1/s -> 1
  if (c === `1/${s}`) return wrap('1');
  // 1/s^n -> t^(n-1)/(n-1)!
  const snM = c.match(new RegExp(`^([\\d.]+)?/${sE}\\^\\(?(\\d+)\\)?$`));
  if (snM) {
    const k = snM[1] ? Number(snM[1]) : 1;
    const n = Number(snM[2]);
    const scale = k / fact(n - 1);
    const sc = Number.isInteger(scale) ? `${scale}` : `${k}/${fact(n - 1)}`;
    return wrap(n === 1 ? `${sc}` : n === 2 ? `${sc}*${t}` : `${sc}*${t}^${n - 1}`);
  }
  // 1/(s-a) or 1/(s+a)
  const expM = c.match(new RegExp(`^([\\d.]+)?/\\(${sE}([+-][\\d.]+)\\)$`));
  if (expM) {
    const k = expM[1] ? Number(expM[1]) : 1;
    const shift = Number(expM[2]);
    const a = -shift;
    const expStr = a === 1 ? `exp(${t})` : a === -1 ? `exp(-${t})` : `exp(${a}*${t})`;
    return wrap(k === 1 ? expStr : `${k}*${expStr}`);
  }
  // 1/(s-a)^n
  const shiftPow = c.match(new RegExp(`^([\\d.]+)?/\\(${sE}([+-][\\d.]+)\\)\\^\\(?(\\d+)\\)?$`));
  if (shiftPow) {
    const k = shiftPow[1] ? Number(shiftPow[1]) : 1;
    const a = -Number(shiftPow[2]);
    const n = Number(shiftPow[3]);
    const sc = k / fact(n - 1);
    const tPart = n === 1 ? '' : n === 2 ? `*${t}` : `*${t}^${n - 1}`;
    return wrap(`${sc === 1 ? '' : `${Number(sc.toFixed(6))}*`}exp(${a}*${t})${tPart}`.replace(/^\*/, ''));
  }
  // k / (s^2 + w^2) -> (k/w)*sin(w*t)
  const sinM = c.match(new RegExp(`^([\\d.]+)?/\\(${sE}\\^2\\+([\\d.]+)\\)$`));
  if (sinM) {
    const k = sinM[1] ? Number(sinM[1]) : 1;
    const w2 = Number(sinM[2]);
    const w = Math.sqrt(w2);
    const wDisp = Number.isInteger(w) ? String(w) : `sqrt(${w2})`;
    const scale = Number.isInteger(w) && k === w ? '' : Number.isInteger(w) ? `${k}/${w}*` : `${k}/sqrt(${w2})*`;
    return wrap(`${scale}sin(${wDisp === '1' ? '' : `${wDisp}*`}${t})`);
  }
  // s / (s^2 + w^2) -> cos(w*t)
  const cosM = c.match(new RegExp(`^${sE}/\\(${sE}\\^2\\+([\\d.]+)\\)$`));
  if (cosM) {
    const w2 = Number(cosM[1]);
    const w = Math.sqrt(w2);
    const wDisp = Number.isInteger(w) ? String(w) : `sqrt(${w2})`;
    return wrap(`cos(${wDisp === '1' ? '' : `${wDisp}*`}${t})`);
  }
  // k / (s^2 - a^2) -> (k/a)*sinh(a*t)
  const sinhM = c.match(new RegExp(`^([\\d.]+)?/\\(${sE}\\^2-([\\d.]+)\\)$`));
  if (sinhM) {
    const k = sinhM[1] ? Number(sinhM[1]) : 1;
    const a2 = Number(sinhM[2]);
    const a = Math.sqrt(a2);
    const aDisp = Number.isInteger(a) ? String(a) : `sqrt(${a2})`;
    const scale = Number.isInteger(a) && k === a ? '' : `${k}/${aDisp}*`;
    return wrap(`${scale}sinh(${aDisp === '1' ? '' : `${aDisp}*`}${t})`);
  }
  // s / (s^2 - a^2) -> cosh(a*t)
  const coshM = c.match(new RegExp(`^${sE}/\\(${sE}\\^2-([\\d.]+)\\)$`));
  if (coshM) {
    const a2 = Number(coshM[1]);
    const a = Math.sqrt(a2);
    const aDisp = Number.isInteger(a) ? String(a) : `sqrt(${a2})`;
    return wrap(`cosh(${aDisp === '1' ? '' : `${aDisp}*`}${t})`);
  }
  return null;
}

function fourierTerm(rawTerm: string, t: string, w: string): string | null {
  const { coeff, core } = extractLeadingConst(rawTerm, t);
  const c = canonicalizeTransformCore(core);
  const tE = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wrap = (res: string) => (coeff === '1' ? res : `(${coeff})*(${res})`);

  if (c === '1') return wrap(`2*pi*delta(${w})`);
  if (c === `delta(${t})` || c === `dirac(${t})`) return wrap('1');
  // exp(-a*|t|) -> 2a/(a^2+w^2)
  const absExp = c.match(new RegExp(`^exp\\(-([\\d.]+)?\\*?abs\\(${tE}\\)\\)$`, 'i'));
  if (absExp) {
    const a = absExp[1] ? Number(absExp[1]) : 1;
    return wrap(`${2 * a}/(${a * a}+${w}^2)`);
  }
  // Gaussian exp(-a*t^2) -> sqrt(pi/a)*exp(-w^2/(4*a))
  const gauss = c.match(new RegExp(`^exp\\(-([\\d.]+)?\\*?${tE}\\^2\\)$`, 'i'));
  if (gauss) {
    const a = gauss[1] ? Number(gauss[1]) : 1;
    return wrap(`${a === 1 ? 'sqrt(pi)' : `sqrt(pi/${a})`}*exp(-${w}^2/${4 * a})`);
  }
  // exp(-a*t)*u(t) -> 1/(a+i*w)
  const oneSided = c.match(new RegExp(`^exp\\(-([\\d.]+)?\\*?${tE}\\)\\*(?:u|heaviside)\\(${tE}\\)$`, 'i'));
  if (oneSided) {
    const a = oneSided[1] ? Number(oneSided[1]) : 1;
    return wrap(`1/(${a}+i*${w})`);
  }
  // cos(w0*t) -> pi*(delta(w-w0)+delta(w+w0))
  const cosM = c.match(new RegExp(`^cos\\(([\\d.]+)?\\*?${tE}\\)$`, 'i'));
  if (cosM) {
    const w0 = cosM[1] ?? '1';
    return wrap(`pi*(delta(${w}-${w0})+delta(${w}+${w0}))`);
  }
  // sin(w0*t) -> i*pi*(delta(w+w0)-delta(w-w0))
  const sinM = c.match(new RegExp(`^sin\\(([\\d.]+)?\\*?${tE}\\)$`, 'i'));
  if (sinM) {
    const w0 = sinM[1] ?? '1';
    return wrap(`i*pi*(delta(${w}+${w0})-delta(${w}-${w0}))`);
  }
  // rect(t) -> sinc(w/2) = 2*sin(w/2)/w
  if (c === `rect(${t})`) return wrap(`2*sin(${w}/2)/${w}`);
  return null;
}

function invFourierTerm(rawTerm: string, w: string, t: string): string | null {
  const { coeff, core } = extractLeadingConst(rawTerm, w);
  const c = canonicalizeTransformCore(core);
  const wE = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wrap = (res: string) => (coeff === '1' ? res : `(${coeff})*(${res})`);

  if (c === '1') return wrap(`delta(${t})`);
  if (c === `delta(${w})` || c === `dirac(${w})`) return wrap('1/(2*pi)');
  const lorenz = c.match(new RegExp(`^([\\d.]+)?/\\(([\\d.]+)\\+${wE}\\^2\\)$`));
  if (lorenz) {
    const k = lorenz[1] ? Number(lorenz[1]) : 1;
    const a2 = Number(lorenz[2]);
    const a = Math.sqrt(a2);
    const scale = k / (2 * a);
    return wrap(`${scale === 1 ? '' : `${Number(scale.toFixed(6))}*`}exp(-${a}*abs(${t}))`);
  }
  const oneSided = c.match(new RegExp(`^1/\\(([\\d.]+)\\+i\\*?${wE}\\)$`));
  if (oneSided) {
    const a = Number(oneSided[1]);
    return wrap(`exp(-${a}*${t})*u(${t})`);
  }
  return null;
}

function applyLinear(
  expr: string,
  fn: (term: string) => string | null,
  label: string
): string {
  const terms = splitTopLevelAddSub(expr);
  const results: string[] = [];
  for (const { sign, term } of terms) {
    const out = fn(term);
    if (!out) {
      throw new MathEngineError(
        `${label} does not currently have an exact symbolic rule for term "${term}". Supported terms include constants, polynomials, exp, sin, cos, sinh, cosh, and Dirac/Heaviside functions.`,
        'UNSUPPORTED_TRANSFORM'
      );
    }
    if (results.length === 0) results.push(sign < 0 ? `-${out}` : out);
    else results.push(sign < 0 ? ` - ${out}` : ` + ${out}`);
  }
  return results.join('');
}

export function solveTransform(norm: string): TransformEngineResult {
  const m = norm.trim().match(/^([A-Za-z]+)\s*\(([\s\S]*)\)$/);
  if (!m) throw new MathEngineError('Invalid transform command syntax.', 'INVALID_SYNTAX');
  const fn = m[1].toLowerCase();
  const args = splitArgsTopLevel(m[2]);
  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [{ label: 'Integral Transforms & Vector Calculus', category: 'calculus' }];
  const warnings: string[] = [];

  if (fn === 'laplacian') {
    if (args.length < 1) throw new MathEngineError('Use laplacian(f, [x, y, z]). Example: laplacian(x^2 + y^2 + z^2, [x, y, z])', 'INVALID_ARGS');
    const expr = args[0].replace(/−/g, '-');
    const varsRaw = args[1] ? args[1].replace(/^\[|\]$/g, '') : 'x, y, z';
    const vars = varsRaw.split(',').map((s) => s.trim()).filter(Boolean);
    const secondDerivs: string[] = [];
    for (const v of vars) {
      const d2 = nerdamer(`diff(${expr}, ${v}, 2)`).text();
      if (d2 !== '0') secondDerivs.push(d2);
    }
    const combined = secondDerivs.length ? nerdamer(secondDerivs.join(' + ')).text() : '0';
    const display = polishSymbolicDisplay(toMathDisplay(combined));
    const latex = toLatexSafe(combined);
    steps.push({
      step: 1,
      title: `Compute Second Partial Derivatives`,
      rule: '∇²f = ∑ ∂²f/∂xᵢ²',
      explanation: vars.map((v) => `∂²f/∂${v}² = ${polishSymbolicDisplay(toMathDisplay(nerdamer(`diff(${expr}, ${v}, 2)`).text()))}`).join(' ; '),
      expression: display,
      latex,
    });
    return { problemTypeLabel: 'Laplacian ∇²f', finalAnswer: combined, finalDisplay: display, finalLatex: latex, isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'laplace') {
    const expr = args[0];
    const t = args[1] || 't';
    const s = args[2] || 's';
    const res = applyLinear(expr, (term) => laplaceTerm(term, t, s), 'Laplace Transform');
    const simplified = (() => {
      try {
        return nerdamer(res).text();
      } catch {
        return res;
      }
    })();
    const disp = polishSymbolicDisplay(toMathDisplay(res));
    steps.push({
      step: 1,
      title: `Laplace Transform ℒ{${toMathDisplay(expr)}}`,
      rule: '∫₀^∞ f(t) e^(−st) dt (Linearity + Table)',
      explanation: `Applied standard Laplace transform pairs to each term in ${t} → ${s}.`,
      expression: disp,
      latex: toLatexSafe(res),
    });
    return { problemTypeLabel: 'Laplace Transform', finalAnswer: res, finalDisplay: disp, finalLatex: toLatexSafe(res), isExact: true, steps, concepts, warnings, verification: `Simplified: ${polishSymbolicDisplay(toMathDisplay(simplified))}`, graph: null };
  }

  if (fn === 'inverselaplace') {
    const expr = args[0];
    const s = args[1] || 's';
    const t = args[2] || 't';
    let res = '';
    try {
      res = applyLinear(expr, (term) => invLaplaceTerm(term, s, t), 'Inverse Laplace Transform');
    } catch (e) {
      // Try partial fractions via Nerdamer apart()
      try {
        const pf = nerdamer(`partfrac(${expr}, ${s})`).text();
        res = applyLinear(pf, (term) => invLaplaceTerm(term, s, t), 'Inverse Laplace Transform');
      } catch {
        throw e;
      }
    }
    const disp = polishSymbolicDisplay(toMathDisplay(res));
    steps.push({
      step: 1,
      title: `Inverse Laplace Transform ℒ⁻¹{${toMathDisplay(expr)}}`,
      rule: 'Partial Fractions + Inverse Table',
      explanation: `Mapped each ${s}-domain term back to the ${t}-domain.`,
      expression: disp,
      latex: toLatexSafe(res),
    });
    return { problemTypeLabel: 'Inverse Laplace Transform', finalAnswer: res, finalDisplay: disp, finalLatex: toLatexSafe(res), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'fourier') {
    const expr = args[0];
    const t = args[1] || 't';
    const w = args[2] || 'w';
    const res = applyLinear(expr, (term) => fourierTerm(term, t, w), 'Fourier Transform');
    const disp = polishSymbolicDisplay(toMathDisplay(res));
    steps.push({
      step: 1,
      title: `Fourier Transform ℱ{${toMathDisplay(expr)}}`,
      rule: 'F(ω) = ∫_{-∞}^{∞} f(t) e^(−iωt) dt',
      explanation: `Applied angular-frequency Fourier transform pairs from ${t} → ${w}.`,
      expression: disp,
      latex: toLatexSafe(res),
    });
    return { problemTypeLabel: 'Fourier Transform', finalAnswer: res, finalDisplay: disp, finalLatex: toLatexSafe(res), isExact: true, steps, concepts, warnings, graph: null };
  }

  if (fn === 'inversefourier') {
    const expr = args[0];
    const w = args[1] || 'w';
    const t = args[2] || 't';
    const res = applyLinear(expr, (term) => invFourierTerm(term, w, t), 'Inverse Fourier Transform');
    const disp = polishSymbolicDisplay(toMathDisplay(res));
    steps.push({
      step: 1,
      title: `Inverse Fourier Transform ℱ⁻¹{${toMathDisplay(expr)}}`,
      rule: 'f(t) = (1/2π) ∫_{-∞}^{∞} F(ω) e^(iωt) dω',
      explanation: `Applied inverse Fourier transform pairs from ${w} → ${t}.`,
      expression: disp,
      latex: toLatexSafe(res),
    });
    return { problemTypeLabel: 'Inverse Fourier Transform', finalAnswer: res, finalDisplay: disp, finalLatex: toLatexSafe(res), isExact: true, steps, concepts, warnings, graph: null };
  }

  throw new MathEngineError(`Unknown transform command "${fn}".`, 'UNKNOWN_COMMAND');
}
