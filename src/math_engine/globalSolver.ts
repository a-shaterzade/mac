import * as math from 'mathjs';

export interface PolyData {
  /** coeffs[i] is coefficient of x^i, trimmed so last element is non-zero (empty array = 0) */
  coeffs: number[];
}

export interface RealInterval {
  from: number | null; // null = -∞
  to: number | null;   // null = +∞
  openFrom: boolean;
  openTo: boolean;
}

export function trimPoly(coeffs: number[], tol = 1e-11): number[] {
  const out = coeffs.slice();
  while (out.length > 0 && Math.abs(out[out.length - 1]) < tol) {
    out.pop();
  }
  return out;
}

export function polyDegree(coeffs: number[]): number {
  const t = trimPoly(coeffs);
  return t.length - 1;
}

export function evalPoly(coeffs: number[], x: number): number {
  let acc = 0;
  for (let i = coeffs.length - 1; i >= 0; i--) {
    acc = acc * x + coeffs[i];
  }
  return acc;
}

export function polyDeriv(coeffs: number[]): number[] {
  if (coeffs.length <= 1) return [];
  const out: number[] = [];
  for (let i = 1; i < coeffs.length; i++) {
    out.push(coeffs[i] * i);
  }
  return trimPoly(out);
}

export function polyAdd(a: number[], b: number[]): number[] {
  const n = Math.max(a.length, b.length);
  const out = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) out[i] = (a[i] || 0) + (b[i] || 0);
  return trimPoly(out);
}

export function polySub(a: number[], b: number[]): number[] {
  const n = Math.max(a.length, b.length);
  const out = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) out[i] = (a[i] || 0) - (b[i] || 0);
  return trimPoly(out);
}

export function polyMul(a: number[], b: number[]): number[] {
  if (!a.length || !b.length) return [];
  const out = new Array<number>(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      out[i + j] += a[i] * b[j];
    }
  }
  return trimPoly(out);
}

export function polyScale(a: number[], s: number): number[] {
  if (Math.abs(s) < 1e-15) return [];
  return trimPoly(a.map((c) => c * s));
}

export function polyDivMod(num: number[], den: number[]): { q: number[]; r: number[] } {
  const n = trimPoly(num);
  const d = trimPoly(den);
  if (!d.length) return { q: [], r: n };
  const degN = n.length - 1;
  const degD = d.length - 1;
  if (degN < degD) return { q: [], r: n };

  const q = new Array<number>(degN - degD + 1).fill(0);
  const r = n.slice();
  const leadD = d[degD];

  for (let k = degN - degD; k >= 0; k--) {
    const coeff = r[k + degD] / leadD;
    q[k] = coeff;
    for (let j = 0; j <= degD; j++) {
      r[k + j] -= coeff * d[j];
    }
  }
  return { q: trimPoly(q), r: trimPoly(r) };
}

export function formatPolyText(coeffs: number[], varName = 'x'): string {
  const p = trimPoly(coeffs);
  if (!p.length) return '0';
  const parts: string[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const c = p[i];
    if (Math.abs(c) < 1e-10) continue;
    const absC = Math.abs(c);
    const cNum = Math.abs(absC - Math.round(absC)) < 1e-8 ? String(Math.round(absC)) : String(Number(absC.toFixed(4)));
    const sign = c < 0 ? '−' : '+';
    let term = '';
    if (i === 0) term = cNum;
    else if (i === 1) term = cNum === '1' ? varName : `${cNum}${varName}`;
    else term = cNum === '1' ? `${varName}^${i}` : `${cNum}${varName}^${i}`;
    if (!parts.length) {
      parts.push(c < 0 ? `−${term}` : term);
    } else {
      parts.push(` ${sign} ${term}`);
    }
  }
  return parts.join('') || '0';
}

function evalConstantNode(node: math.MathNode): number | null {
  try {
    const v = node.evaluate({ pi: Math.PI, e: Math.E });
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    return null;
  } catch {
    return null;
  }
}

export function extractPolyFromNode(node: math.MathNode, varName = 'x'): number[] | null {
  if (node.type === 'ParenthesisNode') {
    return extractPolyFromNode((node as math.ParenthesisNode).content, varName);
  }
  if (node.type === 'ConstantNode') {
    const val = Number((node as math.ConstantNode).value);
    if (!Number.isFinite(val)) return null;
    return Math.abs(val) < 1e-14 ? [] : [val];
  }
  if (node.type === 'SymbolNode') {
    const name = (node as math.SymbolNode).name;
    if (name === varName) return [0, 1];
    if (name === 'pi') return [Math.PI];
    if (name === 'e') return [Math.E];
    return null;
  }
  if (node.type === 'OperatorNode') {
    const op = node as math.OperatorNode;
    if (op.fn === 'unaryMinus') {
      const inner = extractPolyFromNode(op.args[0], varName);
      return inner ? polyScale(inner, -1) : null;
    }
    if (op.fn === 'unaryPlus') {
      return extractPolyFromNode(op.args[0], varName);
    }
    if (op.args.length === 2) {
      const L = extractPolyFromNode(op.args[0], varName);
      const R = extractPolyFromNode(op.args[1], varName);
      if (!L || !R) return null;
      if (op.fn === 'add') return polyAdd(L, R);
      if (op.fn === 'subtract') return polySub(L, R);
      if (op.fn === 'multiply') return polyMul(L, R);
      if (op.fn === 'divide') {
        if (polyDegree(R) !== 0 || Math.abs(R[0]) < 1e-14) return null;
        return polyScale(L, 1 / R[0]);
      }
      if (op.fn === 'pow') {
        if (polyDegree(R) === 0) {
          const exp = R[0];
          if (Math.abs(exp - Math.round(exp)) < 1e-10 && exp >= 0 && exp <= 12) {
            const k = Math.round(exp);
            let res = [1];
            for (let i = 0; i < k; i++) res = polyMul(res, L);
            return trimPoly(res);
          }
        }
        return null;
      }
    }
  }
  const constVal = evalConstantNode(node);
  if (constVal !== null && !node.toString().includes(varName)) {
    return Math.abs(constVal) < 1e-14 ? [] : [constVal];
  }
  return null;
}

export function extractPolynomialCoeffs(sanitizedExpr: string, varName = 'x'): number[] | null {
  try {
    const node = math.parse(sanitizedExpr);
    return extractPolyFromNode(node, varName);
  } catch {
    return null;
  }
}

export interface RationalData {
  num: number[];
  den: number[];
}

export function extractRationalFromNode(node: math.MathNode, varName = 'x'): RationalData | null {
  if (node.type === 'ParenthesisNode') {
    return extractRationalFromNode((node as math.ParenthesisNode).content, varName);
  }
  const directPoly = extractPolyFromNode(node, varName);
  if (directPoly) return { num: directPoly, den: [1] };

  if (node.type === 'OperatorNode') {
    const op = node as math.OperatorNode;
    if (op.fn === 'unaryMinus') {
      const inner = extractRationalFromNode(op.args[0], varName);
      return inner ? { num: polyScale(inner.num, -1), den: inner.den } : null;
    }
    if (op.fn === 'unaryPlus') {
      return extractRationalFromNode(op.args[0], varName);
    }
    if (op.args.length === 2) {
      const L = extractRationalFromNode(op.args[0], varName);
      const R = extractRationalFromNode(op.args[1], varName);
      if (!L || !R) return null;
      if (op.fn === 'add') {
        return { num: polyAdd(polyMul(L.num, R.den), polyMul(R.num, L.den)), den: polyMul(L.den, R.den) };
      }
      if (op.fn === 'subtract') {
        return { num: polySub(polyMul(L.num, R.den), polyMul(R.num, L.den)), den: polyMul(L.den, R.den) };
      }
      if (op.fn === 'multiply') {
        return { num: polyMul(L.num, R.num), den: polyMul(L.den, R.den) };
      }
      if (op.fn === 'divide') {
        if (!trimPoly(R.num).length) return null;
        return { num: polyMul(L.num, R.den), den: polyMul(L.den, R.num) };
      }
      if (op.fn === 'pow') {
        if (polyDegree(R.den) === 0 && polyDegree(R.num) === 0) {
          const exp = R.num[0] / R.den[0];
          if (Math.abs(exp - Math.round(exp)) < 1e-10 && Math.abs(exp) <= 8) {
            const k = Math.round(exp);
            const baseN = k >= 0 ? L.num : L.den;
            const baseD = k >= 0 ? L.den : L.num;
            let rn = [1];
            let rd = [1];
            for (let i = 0; i < Math.abs(k); i++) {
              rn = polyMul(rn, baseN);
              rd = polyMul(rd, baseD);
            }
            return { num: rn, den: rd };
          }
        }
      }
    }
  }
  return null;
}

export function extractRational(sanitizedExpr: string, varName = 'x'): RationalData | null {
  try {
    const node = math.parse(sanitizedExpr);
    const r = extractRationalFromNode(node, varName);
    if (!r) return null;
    if (polyDegree(r.den) < 1) return null; // pure polynomial
    return { num: trimPoly(r.num), den: trimPoly(r.den) };
  } catch {
    return null;
  }
}

interface Cpx {
  re: number;
  im: number;
}

function cAdd(a: Cpx, b: Cpx): Cpx { return { re: a.re + b.re, im: a.im + b.im }; }
function cSub(a: Cpx, b: Cpx): Cpx { return { re: a.re - b.re, im: a.im - b.im }; }
function cMul(a: Cpx, b: Cpx): Cpx { return { re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }; }
function cDiv(a: Cpx, b: Cpx): Cpx {
  const d = b.re * b.re + b.im * b.im;
  if (d < 1e-30) return { re: 0, im: 0 };
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
}
function cAbs(a: Cpx): number { return Math.hypot(a.re, a.im); }

function evalPolyC(coeffs: number[], z: Cpx): Cpx {
  let acc: Cpx = { re: 0, im: 0 };
  for (let i = coeffs.length - 1; i >= 0; i--) {
    acc = cAdd(cMul(acc, z), { re: coeffs[i], im: 0 });
  }
  return acc;
}

export interface PolyRootInfo {
  value: number;
  multiplicity: number;
}

/**
 * Finds ALL real roots of a real polynomial globally using closed-form for deg <= 2
 * and Durand-Kerner complex iteration + real polishing for deg >= 3.
 * Never depends on a viewport window!
 */
export function solvePolynomialRealRoots(rawCoeffs: number[]): PolyRootInfo[] {
  const coeffs = trimPoly(rawCoeffs);
  const deg = coeffs.length - 1;
  if (deg <= 0) return [];

  // Factor out roots at x = 0 first (exact)
  let zeroMult = 0;
  let shift = 0;
  while (shift < coeffs.length && Math.abs(coeffs[shift]) < 1e-12) {
    zeroMult++;
    shift++;
  }
  const reduced = coeffs.slice(shift);
  const rDeg = reduced.length - 1;
  const rawRealRoots: number[] = [];
  for (let i = 0; i < zeroMult; i++) rawRealRoots.push(0);

  if (rDeg === 1) {
    rawRealRoots.push(-reduced[0] / reduced[1]);
  } else if (rDeg === 2) {
    const [c, b, a] = reduced;
    const disc = b * b - 4 * a * c;
    if (disc >= -1e-12 * Math.max(1, b * b, Math.abs(4 * a * c))) {
      const sd = Math.sqrt(Math.max(0, disc));
      rawRealRoots.push((-b - sd) / (2 * a));
      rawRealRoots.push((-b + sd) / (2 * a));
    }
  } else if (rDeg >= 3) {
    const lead = reduced[rDeg];
    const monic = reduced.map((v) => v / lead);

    // Cauchy bound for all roots
    const maxC = Math.max(...monic.slice(0, rDeg).map((v) => Math.abs(v)));
    const radius = 1 + maxC;
    const roots: Cpx[] = [];
    for (let k = 0; k < rDeg; k++) {
      // Slightly asymmetric starting circle to avoid symmetry traps
      const angle = (2 * Math.PI * k) / rDeg + 0.1234567;
      roots.push({ re: radius * Math.cos(angle), im: radius * Math.sin(angle) });
    }

    for (let iter = 0; iter < 500; iter++) {
      let maxStep = 0;
      for (let i = 0; i < rDeg; i++) {
        const pz = evalPolyC(monic, roots[i]);
        let denom: Cpx = { re: 1, im: 0 };
        for (let j = 0; j < rDeg; j++) {
          if (i !== j) denom = cMul(denom, cSub(roots[i], roots[j]));
        }
        const delta = cDiv(pz, denom);
        roots[i] = cSub(roots[i], delta);
        const s = cAbs(delta);
        if (s > maxStep) maxStep = s;
      }
      if (maxStep < 1e-13) break;
    }

    const d1 = polyDeriv(monic);
    for (const z of roots) {
      if (Math.abs(z.im) < 1e-5 * Math.max(1, Math.abs(z.re))) {
        let xr = z.re;
        // Polish real root with Newton iterations
        for (let k = 0; k < 20; k++) {
          const fv = evalPoly(monic, xr);
          const dfv = evalPoly(d1, xr);
          if (!Number.isFinite(fv) || !Number.isFinite(dfv) || Math.abs(dfv) < 1e-14) break;
          const next = xr - fv / dfv;
          if (!Number.isFinite(next) || Math.abs(next - xr) < 1e-14) {
            xr = next;
            break;
          }
          xr = next;
        }
        if (Math.abs(evalPoly(monic, xr)) < 1e-5 * Math.max(1, maxC)) {
          rawRealRoots.push(Math.abs(xr) < 1e-11 ? 0 : xr);
        }
      }
    }
  }

  // Group into unique roots with multiplicity
  rawRealRoots.sort((a, b) => a - b);
  const grouped: PolyRootInfo[] = [];
  for (const r of rawRealRoots) {
    const clean = Math.abs(r) < 1e-10 ? 0 : r;
    const prev = grouped[grouped.length - 1];
    if (prev && Math.abs(clean - prev.value) < 1e-4 * Math.max(1, Math.abs(prev.value))) {
      prev.value = (prev.value * prev.multiplicity + clean) / (prev.multiplicity + 1);
      prev.multiplicity += 1;
    } else {
      grouped.push({ value: clean, multiplicity: 1 });
    }
  }
  return grouped;
}

/**
 * Intersect two sorted lists of disjoint RealIntervals.
 */
export function intersectIntervals(a: RealInterval[], b: RealInterval[]): RealInterval[] {
  const out: RealInterval[] = [];
  for (const ia of a) {
    for (const ib of b) {
      let from: number | null;
      let openFrom: boolean;
      if (ia.from === null) {
        from = ib.from;
        openFrom = ib.openFrom;
      } else if (ib.from === null) {
        from = ia.from;
        openFrom = ia.openFrom;
      } else if (ia.from > ib.from) {
        from = ia.from;
        openFrom = ia.openFrom;
      } else if (ib.from > ia.from) {
        from = ib.from;
        openFrom = ib.openFrom;
      } else {
        from = ia.from;
        openFrom = ia.openFrom || ib.openFrom;
      }

      let to: number | null;
      let openTo: boolean;
      if (ia.to === null) {
        to = ib.to;
        openTo = ib.openTo;
      } else if (ib.to === null) {
        to = ia.to;
        openTo = ia.openTo;
      } else if (ia.to < ib.to) {
        to = ia.to;
        openTo = ia.openTo;
      } else if (ib.to < ia.to) {
        to = ib.to;
        openTo = ib.openTo;
      } else {
        to = ia.to;
        openTo = ia.openTo || ib.openTo;
      }

      if (from !== null && to !== null) {
        if (from > to + 1e-12) continue;
        if (Math.abs(from - to) <= 1e-12 && (openFrom || openTo)) continue;
      }
      out.push({ from, to, openFrom, openTo });
    }
  }
  return mergeIntervals(out);
}

export function mergeIntervals(ivs: RealInterval[]): RealInterval[] {
  if (ivs.length <= 1) return ivs;
  const sorted = ivs.slice().sort((a, b) => {
    if (a.from === null && b.from === null) return 0;
    if (a.from === null) return -1;
    if (b.from === null) return 1;
    if (Math.abs(a.from - b.from) > 1e-10) return a.from - b.from;
    return Number(a.openFrom) - Number(b.openFrom);
  });
  const out: RealInterval[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const prev = out[out.length - 1];
    const cur = sorted[i];
    if (prev.to === null) continue;
    const touches =
      cur.from === null ||
      cur.from < prev.to - 1e-9 ||
      (Math.abs(cur.from - prev.to) <= 1e-9 && (!prev.openTo || !cur.openFrom));
    if (touches) {
      if (cur.to === null) {
        prev.to = null;
        prev.openTo = true;
      } else if (cur.to > prev.to + 1e-9) {
        prev.to = cur.to;
        prev.openTo = cur.openTo;
      } else if (Math.abs(cur.to - prev.to) <= 1e-9) {
        prev.openTo = prev.openTo && cur.openTo;
      }
    } else {
      out.push(cur);
    }
  }
  return out;
}

export function excludePointsFromIntervals(ivs: RealInterval[], pts: number[]): RealInterval[] {
  const sortedPts = Array.from(new Set(pts.filter((p) => Number.isFinite(p)))).sort((a, b) => a - b);
  let cur = ivs.slice();
  for (const p of sortedPts) {
    const next: RealInterval[] = [];
    for (const iv of cur) {
      const aboveFrom = iv.from === null || p > iv.from + 1e-10;
      const belowTo = iv.to === null || p < iv.to - 1e-10;
      if (aboveFrom && belowTo) {
        next.push({ from: iv.from, to: p, openFrom: iv.openFrom, openTo: true });
        next.push({ from: p, to: iv.to, openFrom: true, openTo: iv.openTo });
      } else if (iv.from !== null && Math.abs(p - iv.from) <= 1e-10) {
        if (iv.to === null || iv.to > p + 1e-10) {
          next.push({ from: iv.from, to: iv.to, openFrom: true, openTo: iv.openTo });
        }
      } else if (iv.to !== null && Math.abs(p - iv.to) <= 1e-10) {
        if (iv.from === null || iv.from < p - 1e-10) {
          next.push({ from: iv.from, to: iv.to, openFrom: iv.openFrom, openTo: true });
        }
      } else {
        next.push(iv);
      }
    }
    cur = next;
  }
  return cur;
}

/**
 * Solve polynomial inequality P(x) > 0 or P(x) >= 0 analytically over (-∞, +∞).
 */
export function solvePolyInequality(coeffs: number[], strict: boolean): RealInterval[] {
  const p = trimPoly(coeffs);
  if (!p.length) {
    return strict ? [] : [{ from: null, to: null, openFrom: true, openTo: true }];
  }
  if (p.length === 1) {
    const ok = strict ? p[0] > 0 : p[0] >= 0;
    return ok ? [{ from: null, to: null, openFrom: true, openTo: true }] : [];
  }
  const roots = solvePolynomialRealRoots(p).map((r) => r.value);
  const breaks: Array<number | null> = [null, ...roots, null];
  const ivs: RealInterval[] = [];

  for (let i = 0; i < breaks.length - 1; i++) {
    const a = breaks[i];
    const b = breaks[i + 1];
    let testX: number;
    if (a === null && b === null) testX = 0;
    else if (a === null) testX = (b as number) - 1;
    else if (b === null) testX = a + 1;
    else testX = (a + b) / 2;

    const val = evalPoly(p, testX);
    if (val > 0) {
      ivs.push({
        from: a,
        to: b,
        openFrom: a === null ? true : strict,
        openTo: b === null ? true : strict,
      });
    } else if (!strict && roots.length > 0 && a !== null && Math.abs(evalPoly(p, a)) < 1e-10) {
      // Isolated zero point where P >= 0 holds
      ivs.push({ from: a, to: a, openFrom: false, openTo: false });
    }
  }
  return mergeIntervals(ivs);
}

/**
 * Partition domain intervals at critical/cut points and classify each sub-interval
 * using a safe interior test point (never clipped to a viewport!).
 */
export function partitionIntervalsBySign(
  domainIntervals: RealInterval[],
  cutPoints: number[],
  evalFn: (x: number) => number,
  predicate: (v: number) => boolean
): RealInterval[] {
  const result: RealInterval[] = [];
  const cuts = Array.from(new Set(cutPoints.filter((c) => Number.isFinite(c)))).sort((a, b) => a - b);

  for (const dom of domainIntervals) {
    const insideCuts = cuts.filter((c) => {
      const okL = dom.from === null || c > dom.from + 1e-8;
      const okR = dom.to === null || c < dom.to - 1e-8;
      return okL && okR;
    });
    const bounds: Array<number | null> = [dom.from, ...insideCuts, dom.to];
    for (let i = 0; i < bounds.length - 1; i++) {
      const a = bounds[i];
      const b = bounds[i + 1];
      let testX: number;
      if (a === null && b === null) testX = 0;
      else if (a === null) testX = (b as number) - Math.max(1, Math.abs(b as number) * 0.25);
      else if (b === null) testX = a + Math.max(1, Math.abs(a) * 0.25);
      else testX = (a + b) / 2;

      let v = evalFn(testX);
      if (!Number.isFinite(v) && a !== null && b !== null) {
        v = evalFn(a + (b - a) * 0.37);
      } else if (!Number.isFinite(v) && a === null && b !== null) {
        v = evalFn(b - 2);
      } else if (!Number.isFinite(v) && a !== null && b === null) {
        v = evalFn(a + 2);
      }

      if (Number.isFinite(v) && predicate(v)) {
        result.push({
          from: a,
          to: b,
          openFrom: true,
          openTo: true,
        });
      }
    }
  }
  return result;
}

/**
 * Generates a wide multi-scale global sampling grid independent of any chart viewport.
 */
export function buildGlobalScanGrid(): number[] {
  const pts: number[] = [];
  const pushLin = (lo: number, hi: number, n: number) => {
    const step = (hi - lo) / n;
    for (let i = 0; i < n; i++) pts.push(lo + i * step);
  };
  pushLin(-1000, -100, 120);
  pushLin(-100, -25, 160);
  pushLin(-25, 25, 1000);
  pushLin(25, 100, 160);
  pushLin(100, 1000, 120);
  pts.push(1000);
  return pts;
}

export interface PureSpecialRange {
  display: string;
  min: number | null;
  max: number | null;
  minOpen: boolean;
  maxOpen: boolean;
  note: string;
}

/**
 * Exact symbolic range recognition for common elementary function forms.
 */
export function recognizeAnalyticalRange(sanitizedExpr: string, varName = 'x'): PureSpecialRange | null {
  const s = sanitizedExpr.replace(/\s+/g, '');
  if (/^sin\(([^()]+)\)$/.test(s) || /^cos\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(s.indexOf('(') + 1, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) >= 1) {
      return { display: '[−1, 1]', min: -1, max: 1, minOpen: false, maxOpen: false, note: 'Exact analytical range of sinusoidal function' };
    }
  }
  if (/^exp\(([^()]+)\)$/.test(s) || /^e\^\(?([^()]+)\)?$/.test(s)) {
    const inner = s.includes('exp(') ? s.slice(4, -1) : s.replace(/^e\^\(?|\)?$/g, '');
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '(0, +∞)', min: 0, max: null, minOpen: true, maxOpen: true, note: 'Exact analytical range of exponential function' };
    }
  }
  if (/^(log|log10|log2)\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(s.indexOf('(') + 1, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '(−∞, +∞)', min: null, max: null, minOpen: true, maxOpen: true, note: 'Exact analytical range of logarithm' };
    }
  }
  if (/^sqrt\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(5, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '[0, +∞)', min: 0, max: null, minOpen: false, maxOpen: true, note: 'Exact analytical range of principal square root' };
    }
  }
  if (/^tan\(([^()]+)\)$/.test(s) || /^cot\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(4, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '(−∞, +∞)', min: null, max: null, minOpen: true, maxOpen: true, note: 'Exact analytical range of tan/cot' };
    }
  }
  if (/^atan\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(5, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '(−π/2, π/2)', min: -Math.PI / 2, max: Math.PI / 2, minOpen: true, maxOpen: true, note: 'Exact analytical range of arctan' };
    }
  }
  if (/^asin\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(5, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '[−π/2, π/2]', min: -Math.PI / 2, max: Math.PI / 2, minOpen: false, maxOpen: false, note: 'Exact analytical range of arcsin' };
    }
  }
  if (/^acos\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(5, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '[0, π]', min: 0, max: Math.PI, minOpen: false, maxOpen: false, note: 'Exact analytical range of arccos' };
    }
  }
  if (/^abs\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(4, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '[0, +∞)', min: 0, max: null, minOpen: false, maxOpen: true, note: 'Exact analytical range of absolute value' };
    }
  }
  if (/^sinh\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(5, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '(−∞, +∞)', min: null, max: null, minOpen: true, maxOpen: true, note: 'Exact analytical range of sinh' };
    }
  }
  // Exact range for c / (a*x^2 + b) with a*b > 0 (e.g. 1/(x^2 + 1) -> (0, 1])
  const ratBellM = s.match(/^([+-]?\d*(?:\.\d+)?)\/\(([^()]+)\)$/);
  if (ratBellM) {
    const cRaw = ratBellM[1];
    const cVal = cRaw === '' || cRaw === '+' ? 1 : cRaw === '-' ? -1 : Number(cRaw);
    const p = extractPolynomialCoeffs(ratBellM[2], varName);
    if (Number.isFinite(cVal) && cVal !== 0 && p && polyDegree(p) === 2) {
      const a = p[2] ?? 0;
      const b1 = p[1] ?? 0;
      const b0 = p[0] ?? 0;
      const disc = b1 * b1 - 4 * a * b0;
      // Denominator has no real zeros: vertex value gives global extremum; y -> 0 asymptotically (open endpoint!)
      if (disc < -1e-12 && Math.abs(a) > 1e-12) {
        const yVert = cVal / (b0 - (b1 * b1) / (4 * a));
        const fmtV = Number(yVert.toFixed(6)).toString();
        if (yVert > 0) {
          return {
            display: `(0, ${fmtV}]`,
            min: 0,
            max: yVert,
            minOpen: true,
            maxOpen: false,
            note: 'Horizontal asymptote y = 0 is approached as x → ±∞ (open), vertex extremum is attained (closed).',
          };
        }
        return {
          display: `[${fmtV}, 0)`,
          min: yVert,
          max: 0,
          minOpen: false,
          maxOpen: true,
          note: 'Horizontal asymptote y = 0 is approached as x → ±∞ (open), vertex extremum is attained (closed).',
        };
      }
    }
  }
  if (/^cosh\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(5, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '[1, +∞)', min: 1, max: null, minOpen: false, maxOpen: true, note: 'Exact analytical range of cosh' };
    }
  }
  if (/^tanh\(([^()]+)\)$/.test(s)) {
    const inner = s.slice(5, -1);
    const p = extractPolynomialCoeffs(inner, varName);
    if (p && polyDegree(p) === 1) {
      return { display: '(−1, 1)', min: -1, max: 1, minOpen: true, maxOpen: true, note: 'Exact analytical range of tanh' };
    }
  }
  return null;
}

export interface ViewportBounds {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export function computeRobustYRange(
  ys: number[],
  keyYs: number[] = [],
  options: { padRatio?: number; minSpan?: number } = {}
): { yMin: number; yMax: number } {
  const padRatio = options.padRatio ?? 0.16;
  const minSpan = options.minSpan ?? 2;
  const clean = ys.filter((v) => Number.isFinite(v) && Math.abs(v) < 1e7).sort((a, b) => a - b);
  const cleanKeys = keyYs.filter((v) => Number.isFinite(v) && Math.abs(v) < 1e6);

  if (!clean.length && !cleanKeys.length) {
    return { yMin: -5, yMax: 5 };
  }

  let lo = clean.length ? clean[0] : Math.min(...cleanKeys);
  let hi = clean.length ? clean[clean.length - 1] : Math.max(...cleanKeys);

  // Robust percentile / IQR clipping so asymptote spikes don't crush critical points
  if (clean.length >= 20) {
    const q1 = clean[Math.floor(clean.length * 0.25)];
    const q3 = clean[Math.floor(clean.length * 0.75)];
    const iqr = Math.max(q3 - q1, 1e-3);
    const pLow = clean[Math.floor(clean.length * 0.04)];
    const pHigh = clean[Math.floor(clean.length * 0.96)];
    const fenceLow = q1 - 3.2 * iqr;
    const fenceHigh = q3 + 3.2 * iqr;
    lo = Math.max(pLow, fenceLow);
    hi = Math.min(pHigh, fenceHigh);
  }

  // Always expand to include key features (roots, extrema, inflection, y-intercept)
  // provided they aren't astronomical outliers
  if (cleanKeys.length) {
    const spanRef = Math.max(hi - lo, 2);
    const kMin = Math.min(...cleanKeys);
    const kMax = Math.max(...cleanKeys);
    if (kMin < lo && lo - kMin < spanRef * 12) lo = kMin;
    if (kMax > hi && kMax - hi < spanRef * 12) hi = kMax;
    if (hi <= lo) {
      lo = kMin - 1;
      hi = kMax + 1;
    }
  }

  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) {
    return { yMin: -5, yMax: 5 };
  }

  let span = hi - lo;
  if (span < minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
    span = minSpan;
  }

  // Include y = 0 axis softly when close so intercepts stay clear
  if (lo > 0 && lo < span * 0.45) lo = 0;
  if (hi < 0 && -hi < span * 0.45) hi = 0;

  span = hi - lo;
  const pad = span * padRatio;
  return {
    yMin: Number((lo - pad).toFixed(4)),
    yMax: Number((hi + pad).toFixed(4)),
  };
}

export function isLogYScaleValid(ys: Array<number | null | undefined>): boolean {
  let validCount = 0;
  for (const y of ys) {
    if (y === null || y === undefined || !Number.isFinite(y)) continue;
    if (y <= 0) return false;
    validCount++;
  }
  return validCount > 0;
}

export function computeRecommendedViewport(
  evalFn: (x: number) => number,
  domainIntervals: RealInterval[],
  keyPoints: Array<{ x: number; y: number }>,
  asymptoteXs: number[],
  period: number | null
): { recommended: ViewportBounds; keyFit: ViewportBounds } {
  const finitePts = keyPoints.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) < 1e5 && Math.abs(p.y) < 1e5);
  const featXs = [
    ...finitePts.map((p) => p.x),
    ...asymptoteXs.filter((x) => Number.isFinite(x) && Math.abs(x) < 1e4),
  ];

  // Key Features tight padded bounding box
  let keyFit: ViewportBounds;
  if (finitePts.length >= 2) {
    const xs = finitePts.map((p) => p.x);
    const ys = finitePts.map((p) => p.y);
    const xLo = Math.min(...xs);
    const xHi = Math.max(...xs);
    const xSpan = Math.max(xHi - xLo, 2);
    const xPad = xSpan * 0.25;
    const { yMin, yMax } = computeRobustYRange(ys, ys, { padRatio: 0.22, minSpan: 2 });
    keyFit = {
      xMin: Number((xLo - xPad).toFixed(4)),
      xMax: Number((xHi + xPad).toFixed(4)),
      yMin,
      yMax,
    };
  } else if (finitePts.length === 1) {
    const p = finitePts[0];
    keyFit = {
      xMin: Number((p.x - 4).toFixed(4)),
      xMax: Number((p.x + 4).toFixed(4)),
      yMin: Number((p.y - 4).toFixed(4)),
      yMax: Number((p.y + 4).toFixed(4)),
    };
  } else {
    keyFit = { xMin: -6, xMax: 6, yMin: -5, yMax: 5 };
  }

  // Intelligent X range based on true mathematical structure
  let xMin = -6;
  let xMax = 6;

  if (period && Number.isFinite(period) && period > 0.05 && period < 100) {
    const half = Math.max(period * 1.15, 2);
    xMin = -half;
    xMax = half;
  } else if (domainIntervals.length > 0 && domainIntervals[0].from !== null && domainIntervals[domainIntervals.length - 1].to !== null) {
    // Bounded domain (e.g. asin/acos)
    const dLo = domainIntervals[0].from as number;
    const dHi = domainIntervals[domainIntervals.length - 1].to as number;
    const dSpan = Math.max(dHi - dLo, 1);
    xMin = dLo - dSpan * 0.2;
    xMax = dHi + dSpan * 0.2;
  } else if (domainIntervals.length === 1 && domainIntervals[0].from !== null && domainIntervals[0].to === null) {
    // Half-infinite domain [a, +∞) or (a, +∞) e.g. sqrt(x-3), ln(x)
    const a = domainIntervals[0].from;
    const maxFeatX = featXs.length ? Math.max(...featXs) : a + 6;
    const rightSpan = Math.max(maxFeatX - a + 2, 8);
    xMin = a - rightSpan * 0.12;
    xMax = a + rightSpan;
  } else if (domainIntervals.length === 1 && domainIntervals[0].from === null && domainIntervals[0].to !== null) {
    // Half-infinite (-∞, b]
    const b = domainIntervals[0].to;
    const minFeatX = featXs.length ? Math.min(...featXs) : b - 6;
    const leftSpan = Math.max(b - minFeatX + 2, 8);
    xMin = b - leftSpan;
    xMax = b + leftSpan * 0.12;
  } else if (featXs.length >= 2) {
    const fMin = Math.min(...featXs);
    const fMax = Math.max(...featXs);
    const span = Math.max(fMax - fMin, 2);
    const pad = Math.max(span * 0.55, 1.5);
    xMin = fMin - pad;
    xMax = fMax + pad;
    // Clamp extreme spreads softly so features stay legible
    if (xMax - xMin < 4) {
      const mid = (xMin + xMax) / 2;
      xMin = mid - 2;
      xMax = mid + 2;
    }
  } else if (featXs.length === 1) {
    const c = featXs[0];
    xMin = c - 5;
    xMax = c + 5;
  } else {
    xMin = -6;
    xMax = 6;
  }

  xMin = Number(xMin.toFixed(4));
  xMax = Number(xMax.toFixed(4));

  // Robust independent Y scaling sampled over [xMin, xMax]
  const sampleYs: number[] = [];
  const N = 260;
  for (let i = 0; i <= N; i++) {
    const x = xMin + ((xMax - xMin) * i) / N;
    const y = evalFn(x);
    if (Number.isFinite(y) && Math.abs(y) < 1e7) sampleYs.push(y);
  }
  const keyYs = finitePts
    .filter((p) => p.x >= xMin && p.x <= xMax)
    .map((p) => p.y);
  const { yMin, yMax } = computeRobustYRange(sampleYs, keyYs, { padRatio: 0.18, minSpan: 2 });

  return {
    recommended: { xMin, xMax, yMin, yMax },
    keyFit,
  };
}
