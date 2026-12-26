import * as math from 'mathjs';
import nerdamer from 'nerdamer';
import { MathEngineError, toLatexSafe, toMathDisplay } from './normalizer';
import { ConceptItem, GraphPayload, StepItem } from './types';

// Exact rational arithmetic using BigInt for zero floating-point drift on linear algebra
export interface Frac {
  n: bigint;
  d: bigint;
}

function absBig(x: bigint): bigint {
  return x < 0n ? -x : x;
}

function gcdBig(a: bigint, b: bigint): bigint {
  let x = absBig(a);
  let y = absBig(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function makeFrac(n: bigint | number, d: bigint | number = 1n): Frac {
  let num = typeof n === 'bigint' ? n : BigInt(Math.trunc(n));
  let den = typeof d === 'bigint' ? d : BigInt(Math.trunc(d));
  if (den === 0n) throw new MathEngineError('Division by zero encountered in matrix arithmetic.', 'DIVISION_BY_ZERO');
  if (den < 0n) {
    num = -num;
    den = -den;
  }
  const g = gcdBig(num, den);
  return { n: num / g, d: den / g };
}

export function parseFracCell(raw: string): Frac | null {
  const s = raw.trim().replace(/\s+/g, '');
  if (!s) return makeFrac(0n, 1n);
  if (/^[+-]?\d+$/.test(s)) return makeFrac(BigInt(s), 1n);
  const fracM = s.match(/^\(?([+-]?\d+)\)?\/\(?([+-]?\d+)\)?$/);
  if (fracM) return makeFrac(BigInt(fracM[1]), BigInt(fracM[2]));
  const decM = s.match(/^([+-]?\d+)\.(\d+)$/);
  if (decM) {
    const sign = decM[1].startsWith('-') ? -1n : 1n;
    const whole = absBig(BigInt(decM[1]));
    const fracStr = decM[2];
    const scale = 10n ** BigInt(fracStr.length);
    return makeFrac(sign * (whole * scale + BigInt(fracStr)), scale);
  }
  return null;
}

export function fracToString(f: Frac): string {
  if (f.d === 1n) return f.n.toString();
  return `${f.n.toString()}/${f.d.toString()}`;
}

export function fracToLatex(f: Frac): string {
  if (f.d === 1n) return f.n.toString();
  const sign = f.n < 0n ? '-' : '';
  return `${sign}\\frac{${absBig(f.n).toString()}}{${f.d.toString()}}`;
}

export function fracToNumber(f: Frac): number {
  return Number(f.n) / Number(f.d);
}

const fAdd = (a: Frac, b: Frac): Frac => makeFrac(a.n * b.d + b.n * a.d, a.d * b.d);
const fSub = (a: Frac, b: Frac): Frac => makeFrac(a.n * b.d - b.n * a.d, a.d * b.d);
const fMul = (a: Frac, b: Frac): Frac => makeFrac(a.n * b.n, a.d * b.d);
const fDiv = (a: Frac, b: Frac): Frac => {
  if (b.n === 0n) throw new MathEngineError('Division by zero in matrix row reduction.', 'DIVISION_BY_ZERO');
  return makeFrac(a.n * b.d, a.d * b.n);
};
const fIsZero = (a: Frac): boolean => a.n === 0n;

export type RationalMatrix = Frac[][];
export type SymbolicMatrix = string[][];

export function formatMatrixString(rows: string[][]): string {
  return '[' + rows.map((r) => '[' + r.join(', ') + ']').join(', ') + ']';
}

export function formatMatrixLatex(rows: string[][], latexCells = false): string {
  const body = rows
    .map((r) => r.map((c) => (latexCells ? c : toLatexSafe(c))).join(' & '))
    .join(' \\\\ ');
  return `\\begin{bmatrix} ${body} \\end{bmatrix}`;
}

export function formatRationalMatrixLatex(M: RationalMatrix): string {
  const body = M.map((r) => r.map(fracToLatex).join(' & ')).join(' \\\\ ');
  return `\\begin{bmatrix} ${body} \\end{bmatrix}`;
}

export function formatRationalMatrixDisplay(M: RationalMatrix): string[][] {
  return M.map((r) => r.map(fracToString));
}

export function parseMatrixLiteral(raw: string): SymbolicMatrix | null {
  const trimmed = raw.trim();
  let inner = '';
  const mCall = trimmed.match(/^Matrix\s*\(\s*\[([\s\S]*)\]\s*\)$/i);
  if (mCall) {
    inner = mCall[1].trim();
  } else if (/^\[\s*\[[\s\S]*\]\s*\]$/.test(trimmed)) {
    inner = trimmed.slice(1, -1).trim();
  } else {
    return null;
  }

  // Split top-level `[...]` rows
  const rows: string[][] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '[') {
      if (depth === 0) start = i + 1;
      depth++;
    } else if (ch === ']') {
      depth--;
      if (depth === 0 && start >= 0) {
        const rowStr = inner.slice(start, i);
        const cells = splitTopLevelComma(rowStr).map((c) => c.trim() || '0');
        rows.push(cells);
        start = -1;
      }
    }
  }
  if (!rows.length) return null;
  const colCount = rows[0].length;
  if (colCount === 0 || rows.some((r) => r.length !== colCount)) {
    throw new MathEngineError(
      'Invalid matrix dimensions: all matrix rows must have the same number of columns.',
      'MATRIX_DIMENSION_MISMATCH'
    );
  }
  return rows;
}

export function splitTopLevelComma(str: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || str.endsWith(',')) parts.push(cur);
  return parts;
}

function toRationalMatrix(sym: SymbolicMatrix): RationalMatrix | null {
  const out: RationalMatrix = [];
  for (const row of sym) {
    const rOut: Frac[] = [];
    for (const cell of row) {
      const f = parseFracCell(cell);
      if (!f) {
        // try nerdamer exact evaluation for constant expressions like 1/2 + 1/3
        try {
          if (!/[a-zA-Z]/.test(cell.replace(/\bsqrt\b/g, ''))) {
            const simplified = nerdamer(cell).simplify().text();
            const f2 = parseFracCell(simplified);
            if (f2) {
              rOut.push(f2);
              continue;
            }
          }
        } catch {
          // ignore
        }
        return null;
      }
      rOut.push(f);
    }
    out.push(rOut);
  }
  return out;
}

function rrefRational(M: RationalMatrix): { rref: RationalMatrix; pivots: number[]; swaps: number; detFactor: Frac } {
  const rows = M.length;
  const cols = M[0].length;
  const A = M.map((r) => r.slice());
  const pivots: number[] = [];
  let r = 0;
  let swaps = 0;
  let detFactor = makeFrac(1n, 1n);

  for (let c = 0; c < cols && r < rows; c++) {
    let piv = -1;
    for (let i = r; i < rows; i++) {
      if (!fIsZero(A[i][c])) {
        piv = i;
        break;
      }
    }
    if (piv === -1) continue;
    if (piv !== r) {
      const tmp = A[r];
      A[r] = A[piv];
      A[piv] = tmp;
      swaps++;
      detFactor = fMul(detFactor, makeFrac(-1n, 1n));
    }
    const pivotVal = A[r][c];
    detFactor = fMul(detFactor, pivotVal);
    for (let j = c; j < cols; j++) {
      A[r][j] = fDiv(A[r][j], pivotVal);
    }
    for (let i = 0; i < rows; i++) {
      if (i !== r && !fIsZero(A[i][c])) {
        const factor = A[i][c];
        for (let j = c; j < cols; j++) {
          A[i][j] = fSub(A[i][j], fMul(factor, A[r][j]));
        }
      }
    }
    pivots.push(c);
    r++;
  }
  return { rref: A, pivots, swaps, detFactor };
}

function determinantRational(M: RationalMatrix): Frac {
  const n = M.length;
  if (n !== M[0].length) {
    throw new MathEngineError(`Determinant requires a square matrix, got ${n}×${M[0].length}.`, 'NON_SQUARE_MATRIX');
  }
  const A = M.map((r) => r.slice());
  let det = makeFrac(1n, 1n);
  for (let i = 0; i < n; i++) {
    let piv = -1;
    for (let k = i; k < n; k++) {
      if (!fIsZero(A[k][i])) {
        piv = k;
        break;
      }
    }
    if (piv === -1) return makeFrac(0n, 1n);
    if (piv !== i) {
      [A[i], A[piv]] = [A[piv], A[i]];
      det = fMul(det, makeFrac(-1n, 1n));
    }
    const pv = A[i][i];
    det = fMul(det, pv);
    for (let k = i + 1; k < n; k++) {
      if (!fIsZero(A[k][i])) {
        const factor = fDiv(A[k][i], pv);
        for (let j = i; j < n; j++) {
          A[k][j] = fSub(A[k][j], fMul(factor, A[i][j]));
        }
      }
    }
  }
  return det;
}

function inverseRational(M: RationalMatrix): RationalMatrix {
  const n = M.length;
  if (n !== M[0].length) {
    throw new MathEngineError(`Matrix inverse requires a square matrix, got ${n}×${M[0].length}.`, 'NON_SQUARE_MATRIX');
  }
  const aug: RationalMatrix = M.map((row, i) => [
    ...row,
    ...Array.from({ length: n }, (_, j) => makeFrac(i === j ? 1n : 0n, 1n)),
  ]);
  const { rref, pivots } = rrefRational(aug);
  const fullPivots = pivots.filter((p) => p < n).length === n;
  if (!fullPivots) {
    throw new MathEngineError(
      'Matrix is singular (determinant = 0) and does not have an inverse.',
      'SINGULAR_MATRIX'
    );
  }
  return rref.map((row) => row.slice(n));
}

function cofactorRational(M: RationalMatrix): RationalMatrix {
  const n = M.length;
  if (n !== M[0].length) {
    throw new MathEngineError(`Cofactor matrix requires a square matrix, got ${n}×${M[0].length}.`, 'NON_SQUARE_MATRIX');
  }
  if (n === 1) return [[makeFrac(1n, 1n)]];
  const cof: RationalMatrix = [];
  for (let i = 0; i < n; i++) {
    const row: Frac[] = [];
    for (let j = 0; j < n; j++) {
      const minor = M.filter((_, ri) => ri !== i).map((r) => r.filter((_, ci) => ci !== j));
      const detMinor = determinantRational(minor);
      const sign = (i + j) % 2 === 0 ? makeFrac(1n, 1n) : makeFrac(-1n, 1n);
      row.push(fMul(sign, detMinor));
    }
    cof.push(row);
  }
  return cof;
}

function transposeRational(M: RationalMatrix): RationalMatrix {
  return M[0].map((_, j) => M.map((row) => row[j]));
}

function matMulRational(A: RationalMatrix, B: RationalMatrix): RationalMatrix {
  const rA = A.length;
  const cA = A[0].length;
  const rB = B.length;
  const cB = B[0].length;
  if (cA !== rB) {
    throw new MathEngineError(
      `Matrix multiplication dimension mismatch: (${rA}×${cA}) cannot multiply (${rB}×${cB}).`,
      'MATRIX_DIMENSION_MISMATCH'
    );
  }
  const out: RationalMatrix = [];
  for (let i = 0; i < rA; i++) {
    const row: Frac[] = [];
    for (let j = 0; j < cB; j++) {
      let sum = makeFrac(0n, 1n);
      for (let k = 0; k < cA; k++) {
        sum = fAdd(sum, fMul(A[i][k], B[k][j]));
      }
      row.push(sum);
    }
    out.push(row);
  }
  return out;
}

function luRational(M: RationalMatrix): { L: RationalMatrix; U: RationalMatrix } {
  const n = M.length;
  if (n !== M[0].length) {
    throw new MathEngineError(`LU decomposition requires a square matrix, got ${n}×${M[0].length}.`, 'NON_SQUARE_MATRIX');
  }
  const L: RationalMatrix = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => makeFrac(i === j ? 1n : 0n, 1n))
  );
  const U: RationalMatrix = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => makeFrac(0n, 1n))
  );
  for (let i = 0; i < n; i++) {
    for (let k = i; k < n; k++) {
      let sum = makeFrac(0n, 1n);
      for (let j = 0; j < i; j++) sum = fAdd(sum, fMul(L[i][j], U[j][k]));
      U[i][k] = fSub(M[i][k], sum);
    }
    for (let k = i + 1; k < n; k++) {
      if (fIsZero(U[i][i])) {
        throw new MathEngineError(
          'Zero pivot encountered during non-pivoted LU decomposition. Try RREF or permute rows.',
          'LU_ZERO_PIVOT'
        );
      }
      let sum = makeFrac(0n, 1n);
      for (let j = 0; j < i; j++) sum = fAdd(sum, fMul(L[k][j], U[j][i]));
      L[k][i] = fDiv(fSub(M[k][i], sum), U[i][i]);
    }
  }
  return { L, U };
}

function charPolyFaddeev(M: RationalMatrix): Frac[] {
  // Returns coefficients [c_n, c_{n-1}, ..., c_0] for det(lambda*I - M) = lambda^n + c_{n-1}*lambda^{n-1} + ... + c_0
  const n = M.length;
  if (n !== M[0].length) {
    throw new MathEngineError(`Characteristic polynomial requires a square matrix, got ${n}×${M[0].length}.`, 'NON_SQUARE_MATRIX');
  }
  const coeffs: Frac[] = [makeFrac(1n, 1n)];
  let B: RationalMatrix = Array.from({ length: n }, () =>
    Array.from({ length: n }, () => makeFrac(0n, 1n))
  );
  for (let k = 1; k <= n; k++) {
    // B_k = M * B_{k-1} + c_{n-k+1} * I  (for k=1, B_1 = M)
    if (k === 1) {
      B = M.map((r) => r.slice());
    } else {
      const MB = matMulRational(M, B);
      const ckPrev = coeffs[coeffs.length - 1];
      B = MB.map((row, i) =>
        row.map((val, j) => (i === j ? fAdd(val, ckPrev) : val))
      );
    }
    let tr = makeFrac(0n, 1n);
    for (let i = 0; i < n; i++) tr = fAdd(tr, B[i][i]);
    const ck = fDiv(fMul(makeFrac(-1n, 1n), tr), makeFrac(BigInt(k), 1n));
    coeffs.push(ck);
  }
  return coeffs;
}

function formatCharPoly(coeffs: Frac[], varName = 'λ'): string {
  const n = coeffs.length - 1;
  const terms: string[] = [];
  for (let idx = 0; idx < coeffs.length; idx++) {
    const c = coeffs[idx];
    const power = n - idx;
    if (fIsZero(c)) continue;
    const isNeg = c.n < 0n;
    const absC = makeFrac(absBig(c.n), c.d);
    const cStr = fracToString(absC);
    let term = '';
    if (power === 0) {
      term = cStr;
    } else if (power === 1) {
      term = cStr === '1' ? varName : `${cStr}*${varName}`;
    } else {
      term = cStr === '1' ? `${varName}^${power}` : `${cStr}*${varName}^${power}`;
    }
    if (!terms.length) {
      terms.push(isNeg ? `-${term}` : term);
    } else {
      terms.push(isNeg ? ` - ${term}` : ` + ${term}`);
    }
  }
  return terms.join('') || '0';
}

function symbolicDet(M: SymbolicMatrix): string {
  const n = M.length;
  if (n !== M[0].length) {
    throw new MathEngineError(`Determinant requires a square matrix, got ${n}×${M[0].length}.`, 'NON_SQUARE_MATRIX');
  }
  if (n === 1) return M[0][0];
  if (n === 2) {
    return nerdamer(`(${M[0][0]})*(${M[1][1]}) - (${M[0][1]})*(${M[1][0]})`).expand().text();
  }
  if (n > 5) {
    throw new MathEngineError('Symbolic determinant with variables supports matrices up to 5×5.', 'MATRIX_TOO_LARGE');
  }
  const terms: string[] = [];
  for (let c = 0; c < n; c++) {
    const minor = M.slice(1).map((row) => row.filter((_, j) => j !== c));
    const sign = c % 2 === 0 ? '+' : '-';
    terms.push(`${sign}(${M[0][c]})*(${symbolicDet(minor)})`);
  }
  return nerdamer(terms.join('')).expand().text();
}

export interface MatrixSolveResponse {
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  graph: GraphPayload;
  matrixRows: string[][];
}

export function solveSingleMatrix(rawExpr: string, operation: string): MatrixSolveResponse {
  const symMat = parseMatrixLiteral(rawExpr);
  if (!symMat) {
    throw new MathEngineError('Could not parse matrix literal.', 'MATRIX_PARSE_ERROR');
  }
  const rows = symMat.length;
  const cols = symMat[0].length;
  const rat = toRationalMatrix(symMat);
  const op = operation === 'auto' ? (rows === cols ? 'determinant' : 'rref') : operation;
  const warnings: string[] = [];

  // Handle symbolic matrix fallback when entries contain variables
  if (!rat) {
    if (op === 'dimensions') {
      const ans = `${rows} × ${cols}`;
      return {
        finalAnswer: ans,
        finalDisplay: ans,
        finalLatex: `${rows} \\times ${cols}`,
        steps: [
          {
            step: 1,
            title: 'Count Rows and Columns',
            rule: 'Matrix Dimensions',
            explanation: `The matrix contains ${rows} horizontal row(s) and ${cols} vertical column(s).`,
            expression: `${rows} × ${cols}`,
            latex: `${rows} \\times ${cols}`,
          },
        ],
        concepts: [{ label: 'Matrix Dimensions', category: 'linear' }],
        warnings,
        matrixRows: symMat,
        graph: {
          kind: 'matrix',
          title: 'Matrix Visualization',
          xRange: [0, cols],
          traces: [],
          matrixRows: symMat,
          caption: `Dimensions: ${rows} × ${cols}`,
        },
      };
    }
    if (op === 'transpose') {
      const tr = symMat[0].map((_, j) => symMat.map((r) => r[j]));
      const str = formatMatrixString(tr);
      return {
        finalAnswer: str,
        finalDisplay: toMathDisplay(str),
        finalLatex: formatMatrixLatex(tr),
        steps: [
          {
            step: 1,
            title: 'Swap Rows and Columns',
            rule: 'Matrix Transpose (Aᵀ)',
            explanation: `Reflect entries across the main diagonal so entry (i, j) moves to (j, i), yielding a ${cols}×${rows} matrix.`,
            expression: toMathDisplay(str),
            latex: formatMatrixLatex(tr),
          },
        ],
        concepts: [{ label: 'Matrix Transpose', category: 'linear' }],
        warnings,
        matrixRows: tr,
        graph: {
          kind: 'matrix',
          title: 'Matrix Visualization',
          xRange: [0, rows],
          traces: [],
          matrixRows: tr,
          caption: `Transpose (${cols} × ${rows})`,
        },
      };
    }
    if (op === 'trace') {
      if (rows !== cols) throw new MathEngineError(`Trace requires a square matrix, got ${rows}×${cols}.`, 'NON_SQUARE_MATRIX');
      const diag = symMat.map((r, i) => r[i]);
      const trExpr = nerdamer(diag.map((d) => `(${d})`).join('+')).text();
      return {
        finalAnswer: trExpr,
        finalDisplay: toMathDisplay(trExpr),
        finalLatex: toLatexSafe(trExpr),
        steps: [
          {
            step: 1,
            title: 'Sum Main Diagonal Entries',
            rule: 'Matrix Trace',
            explanation: `Add the diagonal entries: ${diag.map(toMathDisplay).join(' + ')}.`,
            expression: toMathDisplay(trExpr),
            latex: toLatexSafe(trExpr),
          },
        ],
        concepts: [{ label: 'Matrix Trace', category: 'linear' }],
        warnings,
        matrixRows: symMat,
        graph: {
          kind: 'matrix',
          title: 'Matrix Visualization',
          xRange: [0, cols],
          traces: [],
          matrixRows: symMat,
          caption: `Trace = ${toMathDisplay(trExpr)}`,
        },
      };
    }
    if (op === 'determinant') {
      const detStr = symbolicDet(symMat);
      return {
        finalAnswer: detStr,
        finalDisplay: toMathDisplay(detStr),
        finalLatex: toLatexSafe(detStr),
        steps: [
          {
            step: 1,
            title: 'Symbolic Determinant Expansion',
            rule: 'Cofactor / Leibniz Expansion',
            explanation: `Expand det(A) algebraically across rows of the ${rows}×${cols} symbolic matrix.`,
            expression: toMathDisplay(detStr),
            latex: toLatexSafe(detStr),
          },
        ],
        concepts: [{ label: 'Symbolic Determinant', category: 'linear' }],
        warnings,
        matrixRows: symMat,
        graph: {
          kind: 'matrix',
          title: 'Matrix Visualization',
          xRange: [0, cols],
          traces: [],
          matrixRows: symMat,
          caption: `det(A) = ${toMathDisplay(detStr)}`,
        },
      };
    }
    throw new MathEngineError(
      `Operation '${op}' requires numeric/rational matrix entries (symbolic matrices currently support Dimensions, Transpose, Trace, and Determinant).`,
      'SYMBOLIC_MATRIX_OP_UNSUPPORTED'
    );
  }

  // Exact Rational Matrix Operations
  const baseMatrixGraph = (caption: string, displayRows: string[][] = symMat): GraphPayload => ({
    kind: 'matrix',
    title: 'Matrix Visualization',
    xRange: [0, displayRows[0].length],
    traces: [],
    matrixRows: displayRows,
    caption,
  });

  switch (op) {
    case 'dimensions': {
      const ans = `${rows} × ${cols}`;
      const isSq = rows === cols;
      return {
        finalAnswer: ans,
        finalDisplay: ans,
        finalLatex: `${rows} \\times ${cols}`,
        steps: [
          {
            step: 1,
            title: 'Inspect Matrix Shape',
            rule: 'Matrix Dimensions',
            explanation: `Count rows (${rows}) and columns (${cols}). ${isSq ? 'This is a square matrix.' : 'This is a rectangular matrix.'}`,
            expression: ans,
            latex: `${rows} \\times ${cols}`,
          },
        ],
        concepts: [{ label: 'Matrix Dimensions', category: 'linear' }],
        warnings,
        matrixRows: symMat,
        graph: baseMatrixGraph(`Matrix (${ans})`),
      };
    }

    case 'determinant': {
      const det = determinantRational(rat);
      const detStr = fracToString(det);
      const detTex = fracToLatex(det);
      const steps: StepItem[] = [];
      if (rows === 2) {
        const a = fracToString(rat[0][0]);
        const b = fracToString(rat[0][1]);
        const c = fracToString(rat[1][0]);
        const d = fracToString(rat[1][1]);
        steps.push({
          step: 1,
          title: 'Apply 2×2 Determinant Formula',
          rule: 'ad − bc',
          explanation: `Compute (${a}) × (${d}) − (${b}) × (${c}).`,
          expression: `${fracToString(fMul(rat[0][0], rat[1][1]))} - ${fracToString(fMul(rat[0][1], rat[1][0]))} = ${detStr}`,
          latex: `\\det(A) = (${fracToLatex(rat[0][0])})(${fracToLatex(rat[1][1])}) - (${fracToLatex(rat[0][1])})(${fracToLatex(rat[1][0])}) = ${detTex}`,
        });
      } else {
        steps.push({
          step: 1,
          title: 'Gaussian Elimination to Upper Triangular Form',
          rule: 'Row Reduction Determinant',
          explanation: `Eliminate entries below pivots using exact rational arithmetic and multiply diagonal pivots accounting for row swaps.`,
          expression: `det(A) = ${detStr}`,
          latex: `\\det(A) = ${detTex}`,
        });
      }
      if (fIsZero(det)) warnings.push('Determinant is 0: matrix is singular (non-invertible).');
      return {
        finalAnswer: detStr,
        finalDisplay: toMathDisplay(detStr),
        finalLatex: detTex,
        steps,
        concepts: [
          { label: 'Determinant', category: 'linear' },
          { label: fIsZero(det) ? 'Singular Matrix' : 'Invertible Matrix', category: 'linear' },
        ],
        warnings,
        matrixRows: symMat,
        graph: baseMatrixGraph(`det(A) = ${detStr}`),
      };
    }

    case 'inverse': {
      const det = determinantRational(rat);
      const inv = inverseRational(rat);
      const invRows = formatRationalMatrixDisplay(inv);
      const invStr = formatMatrixString(invRows);
      const invTex = formatRationalMatrixLatex(inv);
      return {
        finalAnswer: invStr,
        finalDisplay: invStr,
        finalLatex: invTex,
        steps: [
          {
            step: 1,
            title: 'Verify Invertibility',
            rule: 'Non-Zero Determinant',
            explanation: `Compute det(A) = ${fracToString(det)} ≠ 0, confirming A⁻¹ exists.`,
            expression: `det(A) = ${fracToString(det)}`,
            latex: `\\det(A) = ${fracToLatex(det)} \\ne 0`,
          },
          {
            step: 2,
            title: 'Gauss-Jordan Elimination [A | I] → [I | A⁻¹]',
            rule: 'Row Reduction Inversion',
            explanation: 'Augment with the identity matrix I and row-reduce to RREF to extract A⁻¹.',
            expression: invStr,
            latex: invTex,
          },
        ],
        concepts: [
          { label: 'Matrix Inverse', category: 'linear' },
          { label: 'Gauss-Jordan Elimination', category: 'linear' },
        ],
        warnings,
        matrixRows: invRows,
        graph: baseMatrixGraph(`Inverse A⁻¹ (${rows}×${cols})`, invRows),
      };
    }

    case 'transpose': {
      const tr = transposeRational(rat);
      const trRows = formatRationalMatrixDisplay(tr);
      const trStr = formatMatrixString(trRows);
      const trTex = formatRationalMatrixLatex(tr);
      return {
        finalAnswer: trStr,
        finalDisplay: trStr,
        finalLatex: trTex,
        steps: [
          {
            step: 1,
            title: 'Interchange Rows and Columns',
            rule: '(Aᵀ)ᵢⱼ = Aⱼᵢ',
            explanation: `Map each row of the ${rows}×${cols} matrix into a column of the ${cols}×${rows} transpose.`,
            expression: trStr,
            latex: trTex,
          },
        ],
        concepts: [{ label: 'Matrix Transpose', category: 'linear' }],
        warnings,
        matrixRows: trRows,
        graph: baseMatrixGraph(`Transpose Aᵀ (${cols}×${rows})`, trRows),
      };
    }

    case 'trace': {
      if (rows !== cols) {
        throw new MathEngineError(`Trace requires a square matrix, got ${rows}×${cols}.`, 'NON_SQUARE_MATRIX');
      }
      const diag = rat.map((r, i) => r[i]);
      const tr = diag.reduce((acc, x) => fAdd(acc, x), makeFrac(0n, 1n));
      return {
        finalAnswer: fracToString(tr),
        finalDisplay: fracToString(tr),
        finalLatex: fracToLatex(tr),
        steps: [
          {
            step: 1,
            title: 'Sum Main Diagonal Elements',
            rule: 'tr(A) = ∑ Aᵢᵢ',
            explanation: `Add diagonal elements: ${diag.map(fracToString).join(' + ')}.`,
            expression: fracToString(tr),
            latex: `\\operatorname{tr}(A) = ${fracToLatex(tr)}`,
          },
        ],
        concepts: [{ label: 'Matrix Trace', category: 'linear' }],
        warnings,
        matrixRows: symMat,
        graph: baseMatrixGraph(`Trace = ${fracToString(tr)}`),
      };
    }

    case 'cofactor': {
      const cof = cofactorRational(rat);
      const cofRows = formatRationalMatrixDisplay(cof);
      const cofStr = formatMatrixString(cofRows);
      const cofTex = formatRationalMatrixLatex(cof);
      return {
        finalAnswer: cofStr,
        finalDisplay: cofStr,
        finalLatex: cofTex,
        steps: [
          {
            step: 1,
            title: 'Compute Signed Minor Determinants',
            rule: 'Cᵢⱼ = (−1)ⁱ⁺ʲ det(Mᵢⱼ)',
            explanation: `Evaluate the (n−1)×(n−1) minor determinant for each entry and apply checkerboard sign (−1)ⁱ⁺ʲ.`,
            expression: cofStr,
            latex: cofTex,
          },
        ],
        concepts: [
          { label: 'Cofactor Matrix', category: 'linear' },
          { label: 'Matrix Minors', category: 'linear' },
        ],
        warnings,
        matrixRows: cofRows,
        graph: baseMatrixGraph(`Cofactor Matrix C`, cofRows),
      };
    }

    case 'adjugate': {
      const cof = cofactorRational(rat);
      const adj = transposeRational(cof);
      const adjRows = formatRationalMatrixDisplay(adj);
      const adjStr = formatMatrixString(adjRows);
      const adjTex = formatRationalMatrixLatex(adj);
      return {
        finalAnswer: adjStr,
        finalDisplay: adjStr,
        finalLatex: adjTex,
        steps: [
          {
            step: 1,
            title: 'Compute Cofactor Matrix C',
            rule: 'Cᵢⱼ = (−1)ⁱ⁺ʲ det(Mᵢⱼ)',
            explanation: 'Find signed minor determinants for every entry.',
            expression: formatMatrixString(formatRationalMatrixDisplay(cof)),
            latex: formatRationalMatrixLatex(cof),
          },
          {
            step: 2,
            title: 'Transpose Cofactor Matrix',
            rule: 'adj(A) = Cᵀ',
            explanation: 'Take the transpose of the cofactor matrix to obtain the classical adjoint (adjugate).',
            expression: adjStr,
            latex: adjTex,
          },
        ],
        concepts: [
          { label: 'Adjugate Matrix', category: 'linear' },
          { label: 'Cofactor Transpose', category: 'linear' },
        ],
        warnings,
        matrixRows: adjRows,
        graph: baseMatrixGraph(`Adjugate Matrix adj(A)`, adjRows),
      };
    }

    case 'rref': {
      const { rref, pivots } = rrefRational(rat);
      const rrefRows = formatRationalMatrixDisplay(rref);
      const rrefStr = formatMatrixString(rrefRows);
      const rrefTex = formatRationalMatrixLatex(rref);
      return {
        finalAnswer: rrefStr,
        finalDisplay: rrefStr,
        finalLatex: rrefTex,
        steps: [
          {
            step: 1,
            title: 'Gaussian-Jordan Row Reduction',
            rule: 'Reduced Row Echelon Form',
            explanation: `Scale pivots to 1 and clear all entries above and below pivot columns (${pivots.map((p) => p + 1).join(', ') || 'none'}).`,
            expression: rrefStr,
            latex: rrefTex,
          },
        ],
        concepts: [
          { label: 'RREF', category: 'linear' },
          { label: `Rank = ${pivots.length}`, category: 'linear' },
        ],
        warnings,
        matrixRows: rrefRows,
        graph: baseMatrixGraph(`RREF (Rank ${pivots.length})`, rrefRows),
      };
    }

    case 'rank': {
      const { pivots } = rrefRational(rat);
      const rk = pivots.length;
      const nullity = cols - rk;
      return {
        finalAnswer: String(rk),
        finalDisplay: `rank = ${rk} (nullity = ${nullity})`,
        finalLatex: `\\operatorname{rank}(A) = ${rk}, \\quad \\operatorname{nullity}(A) = ${nullity}`,
        steps: [
          {
            step: 1,
            title: 'Reduce to RREF and Count Pivots',
            rule: 'Rank-Nullity Theorem',
            explanation: `Found ${rk} pivot column(s) out of ${cols} total columns; therefore rank = ${rk} and nullity = ${cols} − ${rk} = ${nullity}.`,
            expression: `rank(A) = ${rk}`,
            latex: `\\operatorname{rank}(A) = ${rk}`,
          },
        ],
        concepts: [
          { label: 'Matrix Rank', category: 'linear' },
          { label: 'Rank-Nullity Theorem', category: 'linear' },
        ],
        warnings,
        matrixRows: symMat,
        graph: baseMatrixGraph(`Rank = ${rk}, Nullity = ${nullity}`),
      };
    }

    case 'nullspace': {
      const { rref, pivots } = rrefRational(rat);
      const pivotSet = new Set(pivots);
      const freeCols = Array.from({ length: cols }, (_, j) => j).filter((j) => !pivotSet.has(j));
      if (!freeCols.length) {
        return {
          finalAnswer: '{0}',
          finalDisplay: '{0} (trivial nullspace)',
          finalLatex: '\\left\\{\\mathbf{0}\\right\\}',
          steps: [
            {
              step: 1,
              title: 'Identify Free Variables from RREF',
              rule: 'Ax = 0',
              explanation: `All ${cols} columns contain pivots; there are no free variables, so only x = 0 satisfies Ax = 0.`,
              expression: 'Null(A) = {0}',
              latex: '\\operatorname{Null}(A) = \\{\\mathbf{0}\\}',
            },
          ],
          concepts: [{ label: 'Nullspace / Kernel', category: 'linear' }],
          warnings,
          matrixRows: symMat,
          graph: baseMatrixGraph('Nullspace Basis: Trivial {0}'),
        };
      }
      const basis: RationalMatrix = freeCols.map((freeC) => {
        const vec = Array.from({ length: cols }, () => makeFrac(0n, 1n));
        vec[freeC] = makeFrac(1n, 1n);
        pivots.forEach((pCol, pRow) => {
          vec[pCol] = fMul(makeFrac(-1n, 1n), rref[pRow][freeC]);
        });
        return vec;
      });
      const vecStrings = basis.map((v) => `[${v.map(fracToString).join(', ')}]`);
      const ans = `span(${vecStrings.join(', ')})`;
      const latexBasis = basis
        .map((v) => `\\begin{bmatrix} ${v.map(fracToLatex).join(' \\\\ ')} \\end{bmatrix}`)
        .join(',\\; ');
      return {
        finalAnswer: ans,
        finalDisplay: ans,
        finalLatex: `\\operatorname{span}\\left\\{ ${latexBasis} \\right\\}`,
        steps: [
          {
            step: 1,
            title: 'Solve Homogeneous System Ax = 0 via RREF',
            rule: 'Parametric Vector Form',
            explanation: `Free variable column(s): ${freeCols.map((c) => `x${c + 1}`).join(', ')}. Express pivot variables in terms of free parameters.`,
            expression: ans,
            latex: `\\operatorname{span}\\left\\{ ${latexBasis} \\right\\}`,
          },
        ],
        concepts: [
          { label: 'Nullspace / Kernel', category: 'linear' },
          { label: `Nullity = ${freeCols.length}`, category: 'linear' },
        ],
        warnings,
        matrixRows: formatRationalMatrixDisplay(basis),
        graph: baseMatrixGraph(`Nullspace Dimension = ${freeCols.length}`),
      };
    }

    case 'colspace': {
      const { pivots } = rrefRational(rat);
      const colsVecs = pivots.map((colIdx) => rat.map((r) => r[colIdx]));
      const vecStrings = colsVecs.map((v) => `[${v.map(fracToString).join(', ')}]`);
      const ans = vecStrings.length ? `span(${vecStrings.join(', ')})` : '{0}';
      const latexCols = colsVecs
        .map((v) => `\\begin{bmatrix} ${v.map(fracToLatex).join(' \\\\ ')} \\end{bmatrix}`)
        .join(',\\; ');
      return {
        finalAnswer: ans,
        finalDisplay: ans,
        finalLatex: colsVecs.length ? `\\operatorname{span}\\left\\{ ${latexCols} \\right\\}` : '\\{\\mathbf{0}\\}',
        steps: [
          {
            step: 1,
            title: 'Select Original Pivot Columns',
            rule: 'Column Space Basis',
            explanation: `Take columns ${pivots.map((p) => p + 1).join(', ') || 'none'} from the original matrix A corresponding to pivot positions in RREF.`,
            expression: ans,
            latex: colsVecs.length ? `\\operatorname{span}\\left\\{ ${latexCols} \\right\\}` : '\\{\\mathbf{0}\\}',
          },
        ],
        concepts: [
          { label: 'Column Space', category: 'linear' },
          { label: `Dimension = ${pivots.length}`, category: 'linear' },
        ],
        warnings,
        matrixRows: symMat,
        graph: baseMatrixGraph(`Column Space Dimension = ${pivots.length}`),
      };
    }

    case 'rowspace': {
      const { rref, pivots } = rrefRational(rat);
      const nonZeroRows = rref.slice(0, pivots.length);
      const vecStrings = nonZeroRows.map((r) => `[${r.map(fracToString).join(', ')}]`);
      const ans = vecStrings.length ? `span(${vecStrings.join(', ')})` : '{0}';
      const latexRows = nonZeroRows
        .map((r) => `\\begin{bmatrix} ${r.map(fracToLatex).join(' & ')} \\end{bmatrix}`)
        .join(',\\; ');
      return {
        finalAnswer: ans,
        finalDisplay: ans,
        finalLatex: nonZeroRows.length ? `\\operatorname{span}\\left\\{ ${latexRows} \\right\\}` : '\\{\\mathbf{0}\\}',
        steps: [
          {
            step: 1,
            title: 'Extract Non-Zero RREF Rows',
            rule: 'Row Space Basis',
            explanation: `Row operations preserve row space; the ${nonZeroRows.length} non-zero row(s) of RREF form a basis.`,
            expression: ans,
            latex: nonZeroRows.length ? `\\operatorname{span}\\left\\{ ${latexRows} \\right\\}` : '\\{\\mathbf{0}\\}',
          },
        ],
        concepts: [
          { label: 'Row Space', category: 'linear' },
          { label: `Dimension = ${nonZeroRows.length}`, category: 'linear' },
        ],
        warnings,
        matrixRows: formatRationalMatrixDisplay(nonZeroRows.length ? nonZeroRows : rat),
        graph: baseMatrixGraph(`Row Space Dimension = ${nonZeroRows.length}`),
      };
    }

    case 'lu': {
      const { L, U } = luRational(rat);
      const lStr = formatMatrixString(formatRationalMatrixDisplay(L));
      const uStr = formatMatrixString(formatRationalMatrixDisplay(U));
      const ans = `L = ${lStr}, U = ${uStr}`;
      const tex = `L = ${formatRationalMatrixLatex(L)}, \\quad U = ${formatRationalMatrixLatex(U)}`;
      return {
        finalAnswer: ans,
        finalDisplay: ans,
        finalLatex: tex,
        steps: [
          {
            step: 1,
            title: 'Factor A = L × U via Doolittle Method',
            rule: 'LU Decomposition',
            explanation: 'Construct lower triangular L (unit diagonal) and upper triangular U such that L × U = A.',
            expression: ans,
            latex: tex,
          },
        ],
        concepts: [
          { label: 'LU Decomposition', category: 'linear' },
          { label: 'Triangular Factorization', category: 'linear' },
        ],
        warnings,
        matrixRows: formatRationalMatrixDisplay(U),
        graph: baseMatrixGraph(`Upper Triangular Factor U`, formatRationalMatrixDisplay(U)),
      };
    }

    case 'charpoly': {
      const coeffs = charPolyFaddeev(rat);
      const poly = formatCharPoly(coeffs, 'lambda');
      const disp = formatCharPoly(coeffs, 'λ');
      return {
        finalAnswer: disp,
        finalDisplay: disp,
        finalLatex: toLatexSafe(poly.replace(/lambda/g, '\\lambda')),
        steps: [
          {
            step: 1,
            title: 'Compute Characteristic Polynomial det(λI − A)',
            rule: 'Faddeev–LeVerrier Algorithm',
            explanation: `Compute coefficients of det(λI − A) for the ${rows}×${cols} matrix.`,
            expression: `p(λ) = ${disp}`,
            latex: `p(\\lambda) = ${toLatexSafe(poly.replace(/lambda/g, '\\lambda'))}`,
          },
        ],
        concepts: [{ label: 'Characteristic Polynomial', category: 'linear' }],
        warnings,
        matrixRows: symMat,
        graph: baseMatrixGraph(`p(λ) = ${disp}`),
      };
    }

    case 'eigenvalues':
    case 'eigenvectors': {
      if (rows !== cols) {
        throw new MathEngineError(`Eigenvalues require a square matrix, got ${rows}×${cols}.`, 'NON_SQUARE_MATRIX');
      }
      const coeffs = charPolyFaddeev(rat);
      const charDisp = formatCharPoly(coeffs, 'λ');
      const numMat = rat.map((r) => r.map(fracToNumber));
      const eig = math.eigs(numMat);
      const vals = (eig.values as Array<number | math.Complex>).map((v) => {
        if (typeof v === 'number') return Number(v.toFixed(6)).toString();
        const re = Number(v.re.toFixed(6));
        const im = Number(v.im.toFixed(6));
        if (Math.abs(im) < 1e-8) return String(re);
        return `${re} ${im >= 0 ? '+' : '-'} ${Math.abs(im)}i`;
      });

      if (op === 'eigenvalues') {
        const ans = vals.join(', ');
        return {
          finalAnswer: ans,
          finalDisplay: `λ = ${ans}`,
          finalLatex: `\\lambda \\in \\left\\{ ${vals.join(',\\; ')} \\right\\}`,
          steps: [
            {
              step: 1,
              title: 'Form Characteristic Equation det(λI − A) = 0',
              rule: 'Characteristic Polynomial',
              explanation: `Characteristic polynomial: ${charDisp} = 0.`,
              expression: `${charDisp} = 0`,
              latex: `${toLatexSafe(formatCharPoly(coeffs, 'lambda').replace(/lambda/g, '\\lambda'))} = 0`,
            },
            {
              step: 2,
              title: 'Compute Eigenvalues',
              rule: 'Spectral Roots',
              explanation: `Solve for roots λ satisfying det(λI − A) = 0.`,
              expression: `λ = ${ans}`,
              latex: `\\lambda = ${vals.join(',\\; ')}`,
            },
          ],
          concepts: [
            { label: 'Eigenvalues', category: 'linear' },
            { label: 'Characteristic Equation', category: 'linear' },
          ],
          warnings,
          matrixRows: symMat,
          graph: baseMatrixGraph(`Eigenvalues: λ = ${ans}`),
        };
      }

      const vecItems = (eig.eigenvectors || []).map((item, idx) => {
        const vecArr = (item.vector as Array<number | math.Complex>).map((c) => {
          if (typeof c === 'number') return Number(c.toFixed(4)).toString();
          const re = Number(c.re.toFixed(4));
          const im = Number(c.im.toFixed(4));
          return Math.abs(im) < 1e-8 ? String(re) : `${re}${im >= 0 ? '+' : ''}${im}i`;
        });
        return { lam: vals[idx] || String(item.value), vec: `[${vecArr.join(', ')}]` };
      });
      const ans = vecItems.map((p) => `λ=${p.lam}: ${p.vec}`).join(' ; ');
      const latexPairs = vecItems
        .map(
          (p) =>
            `\\lambda = ${p.lam}:\\; \\begin{bmatrix} ${p.vec.slice(1, -1).split(',').join(' \\\\ ')} \\end{bmatrix}`
        )
        .join(',\\quad ');
      return {
        finalAnswer: ans,
        finalDisplay: ans,
        finalLatex: latexPairs,
        steps: [
          {
            step: 1,
            title: 'Solve Characteristic Equation',
            rule: 'Eigenvalues',
            explanation: `Eigenvalues from ${charDisp} = 0 are λ = ${vals.join(', ')}.`,
            expression: `λ = ${vals.join(', ')}`,
            latex: `\\lambda = ${vals.join(',\\; ')}`,
          },
          {
            step: 2,
            title: 'Compute Null(A − λI) for Each Eigenvalue',
            rule: 'Eigenvector Basis',
            explanation: 'Find non-zero vectors v satisfying (A − λI)v = 0.',
            expression: ans,
            latex: latexPairs,
          },
        ],
        concepts: [
          { label: 'Eigenvectors', category: 'linear' },
          { label: 'Eigenspace', category: 'linear' },
        ],
        warnings,
        matrixRows: symMat,
        graph: baseMatrixGraph(`Eigenvectors computed (${vecItems.length})`),
      };
    }

    default:
      throw new MathEngineError(`Unsupported matrix operation '${op}'.`, 'UNSUPPORTED_MATRIX_OP');
  }
}

export function solveMatrixArithmetic(rawExpr: string, operation: string): MatrixSolveResponse | null {
  // Handle binary expressions like `Matrix([[1,2],[3,4]]) * Matrix([[5,6],[7,8]])` or `+` / `-` or `2 * Matrix(...)`
  const matrixTokens: Array<{ start: number; end: number; matrix: RationalMatrix; sym: SymbolicMatrix }> = [];
  const re = /Matrix\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(rawExpr)) !== null) {
    let depth = 0;
    let end = -1;
    for (let i = match.index + match[0].length - 1; i < rawExpr.length; i++) {
      if (rawExpr[i] === '(') depth++;
      else if (rawExpr[i] === ')') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end > 0) {
      const sub = rawExpr.slice(match.index, end);
      const sym = parseMatrixLiteral(sub);
      if (sym) {
        const rat = toRationalMatrix(sym);
        if (!rat) return null;
        matrixTokens.push({ start: match.index, end, matrix: rat, sym });
      }
    }
  }
  if (matrixTokens.length < 2 && !(matrixTokens.length === 1 && (matrixTokens[0].start > 0 || matrixTokens[0].end < rawExpr.length))) {
    return null;
  }

  let resultRat: RationalMatrix;
  let opTitle = 'Matrix Arithmetic';
  if (matrixTokens.length === 1) {
    // Scalar * Matrix or Matrix * Scalar or Matrix ^ k
    const m = matrixTokens[0];
    const before = rawExpr.slice(0, m.start).trim();
    const after = rawExpr.slice(m.end).trim();
    if (before.endsWith('*')) {
      const scalar = parseFracCell(before.slice(0, -1).trim());
      if (!scalar) return null;
      resultRat = m.matrix.map((r) => r.map((c) => fMul(scalar, c)));
      opTitle = `Scalar Multiplication (${fracToString(scalar)} × A)`;
    } else if (after.startsWith('^')) {
      const expNum = Number(after.slice(1).trim());
      if (!Number.isInteger(expNum) || expNum < 0 || expNum > 15) {
        throw new MathEngineError('Matrix power exponent must be an integer between 0 and 15.', 'INVALID_MATRIX_POWER');
      }
      if (m.matrix.length !== m.matrix[0].length) {
        throw new MathEngineError('Matrix power requires a square matrix.', 'NON_SQUARE_MATRIX');
      }
      const n = m.matrix.length;
      resultRat = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => makeFrac(i === j ? 1n : 0n, 1n))
      );
      for (let p = 0; p < expNum; p++) resultRat = matMulRational(resultRat, m.matrix);
      opTitle = `Matrix Power (A^${expNum})`;
    } else {
      return null;
    }
  } else {
    const m1 = matrixTokens[0];
    const m2 = matrixTokens[1];
    const between = rawExpr.slice(m1.end, m2.start).trim();
    const r1 = m1.matrix.length;
    const c1 = m1.matrix[0].length;
    const r2 = m2.matrix.length;
    const c2 = m2.matrix[0].length;
    if (between === '+') {
      if (r1 !== r2 || c1 !== c2) {
        throw new MathEngineError(`Matrix addition requires identical dimensions, got ${r1}×${c1} and ${r2}×${c2}.`, 'MATRIX_DIMENSION_MISMATCH');
      }
      resultRat = m1.matrix.map((row, i) => row.map((v, j) => fAdd(v, m2.matrix[i][j])));
      opTitle = 'Matrix Addition (A + B)';
    } else if (between === '-') {
      if (r1 !== r2 || c1 !== c2) {
        throw new MathEngineError(`Matrix subtraction requires identical dimensions, got ${r1}×${c1} and ${r2}×${c2}.`, 'MATRIX_DIMENSION_MISMATCH');
      }
      resultRat = m1.matrix.map((row, i) => row.map((v, j) => fSub(v, m2.matrix[i][j])));
      opTitle = 'Matrix Subtraction (A − B)';
    } else if (between === '*' || between === '') {
      resultRat = matMulRational(m1.matrix, m2.matrix);
      opTitle = 'Matrix Multiplication (A × B)';
    } else {
      return null;
    }
  }

  // If user selected a secondary operation (determinant/transpose/rref) on resulting matrix, apply it!
  const rowsDisp = formatRationalMatrixDisplay(resultRat);
  const resExpr = `Matrix(${formatMatrixString(rowsDisp)})`;
  if (operation && operation !== 'auto' && operation !== 'evaluate') {
    const inner = solveSingleMatrix(resExpr, operation);
    inner.steps.unshift({
      step: 0,
      title: opTitle,
      rule: 'Matrix Expression',
      explanation: `Evaluate matrix expression first to get a ${resultRat.length}×${resultRat[0].length} matrix.`,
      expression: formatMatrixString(rowsDisp),
      latex: formatRationalMatrixLatex(resultRat),
    });
    inner.steps = inner.steps.map((s, idx) => ({ ...s, step: idx + 1 }));
    return inner;
  }

  const str = formatMatrixString(rowsDisp);
  const tex = formatRationalMatrixLatex(resultRat);
  return {
    finalAnswer: str,
    finalDisplay: str,
    finalLatex: tex,
    steps: [
      {
        step: 1,
        title: opTitle,
        rule: 'Exact Rational Matrix Arithmetic',
        explanation: `Compute exact entrywise/matrix result (${resultRat.length}×${resultRat[0].length}).`,
        expression: str,
        latex: tex,
      },
    ],
    concepts: [{ label: opTitle, category: 'linear' }],
    warnings: [],
    matrixRows: rowsDisp,
    graph: {
      kind: 'matrix',
      title: 'Matrix Visualization',
      xRange: [0, resultRat[0].length],
      traces: [],
      matrixRows: rowsDisp,
      caption: `${opTitle} (${resultRat.length} × ${resultRat[0].length})`,
    },
  };
}

// ==============================================================================
// GENERAL N-DIMENSIONAL VECTOR ENGINE
// ==============================================================================

export function parseVectorLiteral(raw: string): number[] | null {
  const t = raw.trim();
  let inner = '';
  const angle = t.match(/^<([^<>]+)>$/);
  const vecCall = t.match(/^vec\s*\(([^()]+)\)$/i);
  if (angle) inner = angle[1];
  else if (vecCall) inner = vecCall[1];
  else return null;

  const parts = inner.split(',').map((s) => s.trim());
  if (!parts.length || parts.some((p) => !p)) return null;
  const nums = parts.map((p) => {
    try {
      const val = Number(math.evaluate(p.replace(/π/g, 'pi')));
      if (!Number.isFinite(val)) throw new Error('nan');
      return val;
    } catch {
      throw new MathEngineError(`Invalid numeric vector component '${p}'.`, 'INVALID_VECTOR');
    }
  });
  return nums;
}

export function extractAllVectors(raw: string): { vectors: number[][]; operator: string | null } | null {
  const tokens: number[][] = [];
  const re = /<([^<>]+)>|vec\s*\(([^()]+)\)/gi;
  let lastEnd = 0;
  let opBetween: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    if (tokens.length === 1) {
      opBetween = raw.slice(lastEnd, m.index).trim();
    }
    const parsed = parseVectorLiteral(m[0]);
    if (parsed) tokens.push(parsed);
    lastEnd = re.lastIndex;
  }
  if (!tokens.length) return null;

  // Also check prefix function calls like dot(vec(...), vec(...)), cross(...), angle(...), proj(...)
  const fnPrefix = raw.trim().match(/^(dot|cross|angle|proj)\s*\(/i);
  if (fnPrefix && tokens.length === 2) {
    return { vectors: tokens, operator: fnPrefix[1].toLowerCase() };
  }
  return { vectors: tokens, operator: opBetween };
}

function buildVectorGraph(vectors: Array<{ name: string; comps: number[]; color: string }>, title: string, caption: string): GraphPayload {
  const dim = vectors[0]?.comps.length || 2;
  if (dim <= 2) {
    const traces = vectors.map((v) => ({
      type: 'scatter',
      mode: 'lines+markers+text',
      name: v.name,
      x: [0, v.comps[0] ?? 0],
      y: [0, v.comps[1] ?? 0],
      text: ['', `${v.name}(${v.comps.join(', ')})`],
      textposition: 'top center',
      line: { width: 3, color: v.color },
      marker: { size: [4, 9], color: v.color },
    }));
    const maxAbs = Math.max(
      5,
      ...vectors.flatMap((v) => v.comps.map((c) => Math.abs(c) + 1.5))
    );
    return {
      kind: 'vector2d',
      title: title || 'Vector Visualization',
      xRange: [-maxAbs, maxAbs],
      yRange: [-maxAbs, maxAbs],
      traces,
      caption,
      layout: {
        xaxis: { title: 'x', range: [-maxAbs, maxAbs], zeroline: true, zerolinecolor: '#666971', gridcolor: '#303238' },
        yaxis: { title: 'y', range: [-maxAbs, maxAbs], zeroline: true, zerolinecolor: '#666971', gridcolor: '#303238', scaleanchor: 'x', scaleratio: 1 },
      },
    };
  }

  const traces = vectors.map((v) => ({
    type: 'scatter3d',
    mode: 'lines+markers+text',
    name: v.name,
    x: [0, v.comps[0] ?? 0],
    y: [0, v.comps[1] ?? 0],
    z: [0, v.comps[2] ?? 0],
    text: ['', v.name],
    line: { width: 5, color: v.color },
    marker: { size: [3, 6], color: v.color },
  }));
  return {
    kind: 'vector3d',
    title: title || 'Vector Visualization',
    xRange: [-10, 10],
    traces,
    caption,
    layout: {
      scene: {
        xaxis: { title: 'x', gridcolor: '#303238' },
        yaxis: { title: 'y', gridcolor: '#303238' },
        zaxis: { title: 'z', gridcolor: '#303238' },
      },
    },
  };
}

export interface VectorSolveResponse {
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  graph: GraphPayload;
}

export function solveVectorProblem(rawExpr: string, operation: string, precision = 6): VectorSolveResponse | null {
  const extracted = extractAllVectors(rawExpr);
  if (!extracted) return null;
  const { vectors, operator } = extracted;
  const fmt = (n: number) => Number(n.toFixed(precision)).toString();
  const warnings: string[] = [];

  if (vectors.length === 1) {
    const v = vectors[0];
    const dim = v.length;
    const normSq = v.reduce((s, c) => s + c * c, 0);
    const norm = Math.sqrt(normSq);
    const sqrtExact = Number.isInteger(Math.sqrt(normSq)) ? String(Math.sqrt(normSq)) : `√${Number(normSq.toFixed(4))}`;
    const op = operation === 'auto' ? 'magnitude' : operation;

    if (op === 'unit') {
      if (norm === 0) throw new MathEngineError('Zero vector cannot be normalized into a unit vector.', 'ZERO_VECTOR');
      const u = v.map((c) => c / norm);
      const ans = `<${u.map(fmt).join(', ')}>`;
      const tex = `\\left\\langle ${u.map(fmt).join(', ')} \\right\\rangle`;
      return {
        finalAnswer: ans,
        finalDisplay: ans,
        finalLatex: tex,
        steps: [
          {
            step: 1,
            title: 'Compute Magnitude ||v||',
            rule: 'Euclidean Norm',
            explanation: `||v|| = √(${v.map((c) => `${c}²`).join(' + ')}) = ${sqrtExact} ≈ ${fmt(norm)}.`,
            expression: `||v|| = ${fmt(norm)}`,
            latex: `\\|\\mathbf{v}\\| = \\sqrt{${normSq}} \\approx ${fmt(norm)}`,
          },
          {
            step: 2,
            title: 'Divide Components by ||v||',
            rule: 'Unit Vector û = v / ||v||',
            explanation: 'Divide every component by the magnitude.',
            expression: ans,
            latex: tex,
          },
        ],
        concepts: [
          { label: `${dim}D Vector`, category: 'linear' },
          { label: 'Unit Vector', category: 'linear' },
        ],
        warnings,
        graph: buildVectorGraph(
          [
            { name: 'v', comps: v, color: '#38BDF8' },
            { name: 'û', comps: u, color: '#22C55E' },
          ],
          'Vector Visualization',
          `v = <${v.join(', ')}>, û = ${ans}`
        ),
      };
    }

    // Default magnitude / info
    const ans = Number.isInteger(Math.sqrt(normSq)) ? String(Math.sqrt(normSq)) : fmt(norm);
    return {
      finalAnswer: ans,
      finalDisplay: Number.isInteger(Math.sqrt(normSq)) ? ans : `${sqrtExact} (≈ ${fmt(norm)})`,
      finalLatex: Number.isInteger(Math.sqrt(normSq)) ? ans : `\\sqrt{${normSq}} \\approx ${fmt(norm)}`,
      steps: [
        {
          step: 1,
          title: `Compute ${dim}D Euclidean Magnitude`,
          rule: '||v|| = √(∑ vᵢ²)',
          explanation: `Square each component, sum them (${fmt(normSq)}), and take the square root.`,
          expression: `√(${v.map((c) => `${c}²`).join(' + ')}) = ${sqrtExact}`,
          latex: `\\|\\mathbf{v}\\| = \\sqrt{${v.map((c) => `(${c})^2`).join(' + ')}} = \\sqrt{${normSq}}`,
        },
      ],
      concepts: [
        { label: `${dim}D Vector`, category: 'linear' },
        { label: 'Euclidean Norm', category: 'linear' },
      ],
      warnings,
      graph: buildVectorGraph(
        [{ name: 'v', comps: v, color: '#38BDF8' }],
        'Vector Visualization',
        `||<${v.join(', ')}>|| = ${sqrtExact}`
      ),
    };
  }

  // Two-vector operations
  const [u, v] = vectors;
  if (u.length !== v.length) {
    throw new MathEngineError(
      `Vector dimension mismatch: ${u.length}D vector cannot be combined with ${v.length}D vector.`,
      'VECTOR_DIMENSION_MISMATCH'
    );
  }
  const dim = u.length;
  let op = operation;
  if (op === 'auto') {
    if (operator === '+') op = 'add';
    else if (operator === '-') op = 'subtract';
    else if (operator === 'cross' || ((operator === 'x' || operator === '×') && dim === 3)) op = 'cross';
    else if (operator === 'angle') op = 'angle';
    else if (operator === 'proj') op = 'projection';
    else op = 'dot';
  }

  const dotVal = u.reduce((s, c, i) => s + c * v[i], 0);
  const magU = Math.sqrt(u.reduce((s, c) => s + c * c, 0));
  const magV = Math.sqrt(v.reduce((s, c) => s + c * c, 0));

  if (op === 'add' || op === 'subtract') {
    const sign = op === 'add' ? 1 : -1;
    const sym = op === 'add' ? '+' : '−';
    const res = u.map((c, i) => c + sign * v[i]);
    const ans = `<${res.map(fmt).join(', ')}>`;
    return {
      finalAnswer: ans,
      finalDisplay: ans,
      finalLatex: `\\left\\langle ${res.map(fmt).join(', ')} \\right\\rangle`,
      steps: [
        {
          step: 1,
          title: op === 'add' ? 'Component-Wise Vector Addition' : 'Component-Wise Vector Subtraction',
          rule: `u ${sym} v`,
          explanation: `${op === 'add' ? 'Add' : 'Subtract'} corresponding components across ${dim} dimensions.`,
          expression: ans,
          latex: `\\mathbf{u} ${op === 'add' ? '+' : '-'} \\mathbf{v} = \\left\\langle ${res.map(fmt).join(', ')} \\right\\rangle`,
        },
      ],
      concepts: [{ label: `Vector ${op === 'add' ? 'Addition' : 'Subtraction'}`, category: 'linear' }],
      warnings,
      graph: buildVectorGraph(
        [
          { name: 'u', comps: u, color: '#38BDF8' },
          { name: 'v', comps: v, color: '#A78BFA' },
          { name: `u${sym}v`, comps: res, color: '#22C55E' },
        ],
        'Vector Visualization',
        `u ${sym} v = ${ans}`
      ),
    };
  }

  if (op === 'cross') {
    if (dim !== 3) {
      throw new MathEngineError(
        `Cross product is defined exclusively for 3D vectors, got ${dim}D vectors.`,
        'CROSS_PRODUCT_REQUIRES_3D'
      );
    }
    const c = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const ans = `<${c.map(fmt).join(', ')}>`;
    return {
      finalAnswer: ans,
      finalDisplay: ans,
      finalLatex: `\\left\\langle ${c.map(fmt).join(', ')} \\right\\rangle`,
      steps: [
        {
          step: 1,
          title: 'Compute 3×3 Cross Product Determinant',
          rule: 'u × v = (u₂v₃ − u₃v₂)i − (u₁v₃ − u₃v₁)j + (u₁v₂ − u₂v₁)k',
          explanation: 'Evaluate the three orthogonal components of u × v.',
          expression: ans,
          latex: `\\mathbf{u} \\times \\mathbf{v} = \\left\\langle ${c.map(fmt).join(', ')} \\right\\rangle`,
        },
      ],
      concepts: [
        { label: 'Cross Product', category: 'linear' },
        { label: 'Orthogonal Normal Vector', category: 'geometry' },
      ],
      warnings,
      graph: buildVectorGraph(
        [
          { name: 'u', comps: u, color: '#38BDF8' },
          { name: 'v', comps: v, color: '#A78BFA' },
          { name: 'u×v', comps: c, color: '#F59E0B' },
        ],
        'Vector Visualization',
        `u × v = ${ans}`
      ),
    };
  }

  if (op === 'angle') {
    if (magU === 0 || magV === 0) {
      throw new MathEngineError('Angle is undefined when either vector is the zero vector.', 'ZERO_VECTOR');
    }
    const cosTheta = Math.max(-1, Math.min(1, dotVal / (magU * magV)));
    const rad = Math.acos(cosTheta);
    const deg = (rad * 180) / Math.PI;
    const ans = `${fmt(deg)}° (${fmt(rad)} rad)`;
    return {
      finalAnswer: ans,
      finalDisplay: ans,
      finalLatex: `\\theta = ${fmt(deg)}^{\\circ} \\; (${fmt(rad)}\\text{ rad})`,
      steps: [
        {
          step: 1,
          title: 'Compute Dot Product and Magnitudes',
          rule: 'cos θ = (u · v) / (||u|| × ||v||)',
          explanation: `u · v = ${fmt(dotVal)}, ||u|| = ${fmt(magU)}, ||v|| = ${fmt(magV)} ⇒ cos θ = ${fmt(cosTheta)}.`,
          expression: `θ = arccos(${fmt(cosTheta)}) = ${ans}`,
          latex: `\\theta = \\arccos(${fmt(cosTheta)}) = ${fmt(deg)}^{\\circ}`,
        },
      ],
      concepts: [
        { label: 'Angle Between Vectors', category: 'geometry' },
        { label: 'Inner Product', category: 'linear' },
      ],
      warnings,
      graph: buildVectorGraph(
        [
          { name: 'u', comps: u, color: '#38BDF8' },
          { name: 'v', comps: v, color: '#A78BFA' },
        ],
        'Vector Visualization',
        `Angle θ = ${fmt(deg)}°`
      ),
    };
  }

  if (op === 'projection') {
    if (magV === 0) {
      throw new MathEngineError('Cannot project onto the zero vector.', 'ZERO_VECTOR');
    }
    const scale = dotVal / (magV * magV);
    const proj = v.map((c) => scale * c);
    const ans = `<${proj.map(fmt).join(', ')}>`;
    return {
      finalAnswer: ans,
      finalDisplay: ans,
      finalLatex: `\\operatorname{proj}_{\\mathbf{v}}\\mathbf{u} = \\left\\langle ${proj.map(fmt).join(', ')} \\right\\rangle`,
      steps: [
        {
          step: 1,
          title: 'Compute Orthogonal Projection',
          rule: 'proj_v(u) = ((u · v) / ||v||²) × v',
          explanation: `Scalar factor = ${fmt(dotVal)} / ${fmt(magV * magV)} = ${fmt(scale)}. Multiply by v.`,
          expression: ans,
          latex: `\\operatorname{proj}_{\\mathbf{v}}\\mathbf{u} = ${fmt(scale)} \\mathbf{v} = \\left\\langle ${proj.map(fmt).join(', ')} \\right\\rangle`,
        },
      ],
      concepts: [
        { label: 'Vector Projection', category: 'linear' },
        { label: 'Orthogonal Decomposition', category: 'geometry' },
      ],
      warnings,
      graph: buildVectorGraph(
        [
          { name: 'u', comps: u, color: '#38BDF8' },
          { name: 'v', comps: v, color: '#A78BFA' },
          { name: 'proj_v(u)', comps: proj, color: '#22C55E' },
        ],
        'Vector Visualization',
        `proj_v(u) = ${ans}`
      ),
    };
  }

  if (op === 'relationship') {
    const isOrth = Math.abs(dotVal) < 1e-9;
    let isParallel = false;
    if (magU > 0 && magV > 0) {
      const cosT = Math.abs(dotVal / (magU * magV));
      isParallel = Math.abs(cosT - 1) < 1e-8;
    }
    const status = isOrth
      ? 'Orthogonal (Perpendicular)'
      : isParallel
      ? 'Parallel (Collinear)'
      : 'Neither Orthogonal nor Parallel';
    return {
      finalAnswer: status,
      finalDisplay: status,
      finalLatex: `\\text{${status}}`,
      steps: [
        {
          step: 1,
          title: 'Test Orthogonality & Collinearity',
          rule: 'Dot Product & Cosine Criterion',
          explanation: `u · v = ${fmt(dotVal)}. ${isOrth ? 'Dot product is 0 ⇒ orthogonal.' : isParallel ? '|u · v| = ||u|| × ||v|| ⇒ parallel.' : 'Angle is strictly between 0° and 90° (or 90° and 180°).'}`,
          expression: status,
          latex: `\\mathbf{u}\\cdot\\mathbf{v} = ${fmt(dotVal)}`,
        },
      ],
      concepts: [
        { label: 'Orthogonality Test', category: 'linear' },
        { label: 'Parallel Vectors', category: 'linear' },
      ],
      warnings,
      graph: buildVectorGraph(
        [
          { name: 'u', comps: u, color: '#38BDF8' },
          { name: 'v', comps: v, color: '#A78BFA' },
        ],
        'Vector Visualization',
        status
      ),
    };
  }

  // Default: dot product
  const ans = fmt(dotVal);
  return {
    finalAnswer: ans,
    finalDisplay: ans,
    finalLatex: ans,
    steps: [
      {
        step: 1,
        title: 'Multiply Corresponding Components and Sum',
        rule: 'u · v = ∑ uᵢvᵢ',
        explanation: `${u.map((c, i) => `(${fmt(c)} × ${fmt(v[i])})`).join(' + ')} = ${ans}.`,
        expression: ans,
        latex: `\\mathbf{u} \\cdot \\mathbf{v} = ${ans}`,
      },
    ],
    concepts: [
      { label: `${dim}D Dot Product`, category: 'linear' },
      { label: Math.abs(dotVal) < 1e-9 ? 'Orthogonal Vectors' : 'Inner Product', category: 'linear' },
    ],
    warnings,
    graph: buildVectorGraph(
      [
        { name: 'u', comps: u, color: '#38BDF8' },
        { name: 'v', comps: v, color: '#A78BFA' },
      ],
      'Vector Visualization',
      `u · v = ${ans}`
    ),
  };
}
