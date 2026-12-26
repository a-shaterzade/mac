import { toLatexSafe, toMathDisplay } from './normalizer';
import { ConceptItem, GraphPayload, StepItem } from './types';

function fmt(v: number, precision = 6): string {
  if (!Number.isFinite(v)) return v > 0 ? '∞' : v < 0 ? '-∞' : 'NaN';
  if (Math.abs(v) < 1e-12) return '0';
  return String(Number(v.toFixed(precision)));
}

function formatMatrixStr(M: number[][], precision = 5): string {
  return `[${M.map((r) => `[${r.map((v) => fmt(v, precision)).join(', ')}]`).join(', ')}]`;
}

function formatMatrixLatex(M: number[][], precision = 5): string {
  return `\\begin{bmatrix} ${M.map((r) => r.map((v) => fmt(v, precision)).join(' & ')).join(' \\\\ ')} \\end{bmatrix}`;
}

function formatMatrixRows(M: number[][], precision = 5): string[][] {
  return M.map((r) => r.map((v) => fmt(v, precision)));
}

function zeros(m: number, n: number): number[][] {
  return Array.from({ length: m }, () => Array(n).fill(0));
}

function identity(n: number): number[][] {
  const I = zeros(n, n);
  for (let i = 0; i < n; i++) I[i][i] = 1;
  return I;
}

function transpose(A: number[][]): number[][] {
  const m = A.length;
  const n = A[0].length;
  const T = zeros(n, m);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) T[j][i] = A[i][j];
  }
  return T;
}

function matMul(A: number[][], B: number[][]): number[][] {
  const m = A.length;
  const k = A[0].length;
  const n = B[0].length;
  const C = zeros(m, n);
  for (let i = 0; i < m; i++) {
    for (let p = 0; p < k; p++) {
      const aip = A[i][p];
      for (let j = 0; j < n; j++) {
        C[i][j] += aip * B[p][j];
      }
    }
  }
  return C;
}

function matSub(A: number[][], B: number[][]): number[][] {
  return A.map((r, i) => r.map((v, j) => v - B[i][j]));
}

function frobeniusNorm(A: number[][]): number {
  let s = 0;
  for (const r of A) for (const v of r) s += v * v;
  return Math.sqrt(s);
}

function normInf(A: number[][]): number {
  let maxRow = 0;
  for (const r of A) {
    const s = r.reduce((acc, v) => acc + Math.abs(v), 0);
    if (s > maxRow) maxRow = s;
  }
  return maxRow;
}

function norm1(A: number[][]): number {
  const m = A.length;
  const n = A[0].length;
  let maxCol = 0;
  for (let j = 0; j < n; j++) {
    let s = 0;
    for (let i = 0; i < m; i++) s += Math.abs(A[i][j]);
    if (s > maxCol) maxCol = s;
  }
  return maxCol;
}

export function qrDecomposition(A: number[][]): { Q: number[][]; R: number[][]; orthoError: number; reconError: number } {
  const m = A.length;
  const n = A[0].length;
  const R = A.map((r) => [...r]);
  const Q = identity(m);

  const steps = Math.min(m, n);
  for (let k = 0; k < steps; k++) {
    const x = Array(m - k).fill(0);
    let normX = 0;
    for (let i = k; i < m; i++) {
      x[i - k] = R[i][k];
      normX += x[i - k] * x[i - k];
    }
    normX = Math.sqrt(normX);
    if (normX < 1e-14) continue;

    const sign = x[0] >= 0 ? 1 : -1;
    x[0] += sign * normX;
    let normV = 0;
    for (const val of x) normV += val * val;
    normV = Math.sqrt(normV);
    if (normV < 1e-14) continue;
    const v = x.map((val) => val / normV);

    // Apply H = I - 2vv^T to R[k:, k:]
    for (let j = k; j < n; j++) {
      let dot = 0;
      for (let i = k; i < m; i++) dot += v[i - k] * R[i][j];
      for (let i = k; i < m; i++) R[i][j] -= 2 * v[i - k] * dot;
    }

    // Apply H to Q[:, k:] from right: Q = Q * H
    for (let i = 0; i < m; i++) {
      let dot = 0;
      for (let j = k; j < m; j++) dot += Q[i][j] * v[j - k];
      for (let j = k; j < m; j++) Q[i][j] -= 2 * dot * v[j - k];
    }
  }

  // Enforce non-negative diagonal on R for uniqueness
  for (let k = 0; k < steps; k++) {
    if (R[k][k] < 0) {
      for (let j = k; j < n; j++) R[k][j] = -R[k][j];
      for (let i = 0; i < m; i++) Q[i][k] = -Q[i][k];
    }
  }

  const orthoError = frobeniusNorm(matSub(matMul(transpose(Q), Q), identity(m)));
  const reconError = frobeniusNorm(matSub(matMul(Q, R), A));
  return { Q, R, orthoError, reconError };
}

export function choleskyDecomposition(A: number[][]): {
  ok: boolean;
  error?: string;
  L?: number[][];
  reconError?: number;
} {
  const m = A.length;
  const n = A[0].length;
  if (m !== n) {
    return { ok: false, error: `Cholesky requires a square matrix (got ${m}×${n}).` };
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(A[i][j] - A[j][i]) > 1e-8 * Math.max(1, Math.abs(A[i][j]), Math.abs(A[j][i]))) {
        return {
          ok: false,
          error: `Matrix is not symmetric (A[${i + 1},${j + 1}]=${fmt(A[i][j])} ≠ A[${j + 1},${i + 1}]=${fmt(A[j][i])}). Cholesky requires symmetric positive-definite (SPD) input.`,
        };
      }
    }
  }

  const L = zeros(n, n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      if (i === j) {
        if (sum <= 1e-12) {
          return {
            ok: false,
            error: `Matrix is not positive definite (encountered pivot ${fmt(sum, 6)} ≤ 0 at row ${i + 1}).`,
          };
        }
        L[i][j] = Math.sqrt(sum);
      } else {
        L[i][j] = sum / L[j][j];
      }
    }
  }
  const reconError = frobeniusNorm(matSub(matMul(L, transpose(L)), A));
  return { ok: true, L, reconError };
}

function jacobiSymmetricEigen(S: number[][], maxSweeps = 100): { values: number[]; vectors: number[][] } {
  const n = S.length;
  const A = S.map((r) => [...r]);
  const V = identity(n);

  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(A[i][j]) > maxOff) {
          maxOff = Math.abs(A[i][j]);
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-13) break;

    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];
    const phi = 0.5 * Math.atan2(2 * apq, aqq - app);
    const c = Math.cos(phi);
    const s = Math.sin(phi);

    for (let i = 0; i < n; i++) {
      if (i !== p && i !== q) {
        const aip = A[i][p];
        const aiq = A[i][q];
        A[i][p] = c * aip - s * aiq;
        A[p][i] = A[i][p];
        A[i][q] = s * aip + c * aiq;
        A[q][i] = A[i][q];
      }
    }
    A[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    A[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    A[p][q] = 0;
    A[q][p] = 0;

    for (let i = 0; i < n; i++) {
      const vip = V[i][p];
      const viq = V[i][q];
      V[i][p] = c * vip - s * viq;
      V[i][q] = s * vip + c * viq;
    }
  }

  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => A[b][b] - A[a][a]);
  const values = order.map((i) => A[i][i]);
  const vectors = zeros(n, n);
  for (let col = 0; col < n; col++) {
    for (let row = 0; row < n; row++) vectors[row][col] = V[row][order[col]];
  }
  return { values, vectors };
}

export function svdDecomposition(A: number[][]): {
  U: number[][];
  S: number[];
  Sigma: number[][];
  Vt: number[][];
  rank: number;
  reconError: number;
} {
  const m = A.length;
  const n = A[0].length;
  const At = transpose(A);
  const AtA = matMul(At, A);
  const { values, vectors: V } = jacobiSymmetricEigen(AtA);

  const S = values.map((v) => (v > 1e-14 ? Math.sqrt(v) : 0));
  const k = Math.min(m, n);
  const U = zeros(m, m);

  for (let j = 0; j < k; j++) {
    if (S[j] > 1e-12) {
      for (let i = 0; i < m; i++) {
        let sum = 0;
        for (let r = 0; r < n; r++) sum += A[i][r] * V[r][j];
        U[i][j] = sum / S[j];
      }
    }
  }

  // Orthonormalize U via modified Gram-Schmidt (completing zero-singular vectors)
  for (let j = 0; j < m; j++) {
    let norm = 0;
    for (let i = 0; i < m; i++) norm += U[i][j] * U[i][j];
    if (Math.sqrt(norm) < 1e-10) {
      // Pick standard basis vector e_j or first linearly independent
      for (let trial = 0; trial < m; trial++) {
        const cand = Array(m).fill(0);
        cand[trial] = 1;
        for (let prev = 0; prev < j; prev++) {
          let dot = 0;
          for (let i = 0; i < m; i++) dot += cand[i] * U[i][prev];
          for (let i = 0; i < m; i++) cand[i] -= dot * U[i][prev];
        }
        const cn = Math.sqrt(cand.reduce((s, v) => s + v * v, 0));
        if (cn > 1e-8) {
          for (let i = 0; i < m; i++) U[i][j] = cand[i] / cn;
          break;
        }
      }
    } else {
      for (let prev = 0; prev < j; prev++) {
        let dot = 0;
        for (let i = 0; i < m; i++) dot += U[i][j] * U[i][prev];
        for (let i = 0; i < m; i++) U[i][j] -= dot * U[i][prev];
      }
      const cn = Math.sqrt(U.reduce((s, row) => s + row[j] * row[j], 0));
      if (cn > 1e-12) {
        for (let i = 0; i < m; i++) U[i][j] /= cn;
      }
    }
  }

  const Sigma = zeros(m, n);
  const tol = Math.max(m, n) * 1e-12 * (S[0] || 1);
  let rank = 0;
  for (let i = 0; i < k; i++) {
    Sigma[i][i] = S[i];
    if (S[i] > tol) rank++;
  }

  const Vt = transpose(V);
  const reconError = frobeniusNorm(matSub(matMul(matMul(U, Sigma), Vt), A));
  return { U, S: S.slice(0, k), Sigma, Vt, rank, reconError };
}

export function conditionAnalysis(A: number[][]): {
  cond2: number;
  cond1: number | null;
  condInf: number | null;
  sigmaMax: number;
  sigmaMin: number;
  rank: number;
  classification: string;
  stabilityNote: string;
  isSingular: boolean;
  isNearSingular: boolean;
} {
  const svd = svdDecomposition(A);
  const sigmaMax = svd.S[0] ?? 0;
  const sigmaMin = svd.S[svd.S.length - 1] ?? 0;
  const cond2 = sigmaMin > 1e-14 ? sigmaMax / sigmaMin : Infinity;

  let cond1: number | null = null;
  let condInf: number | null = null;
  if (A.length === A[0].length && Number.isFinite(cond2)) {
    const inv = invertNumeric(A);
    if (inv) {
      cond1 = norm1(A) * norm1(inv);
      condInf = normInf(A) * normInf(inv);
    }
  }

  const isSingular = !Number.isFinite(cond2) || sigmaMin <= 1e-12 || svd.rank < Math.min(A.length, A[0].length);
  const isNearSingular = !isSingular && cond2 > 1e6;

  let classification = 'Well-conditioned';
  let stabilityNote = 'Small perturbations in input cause proportionally small changes in output.';
  if (isSingular) {
    classification = 'Singular (rank-deficient)';
    stabilityNote = 'Matrix is not invertible; Ax = b has no unique solution.';
  } else if (cond2 > 1e10) {
    classification = 'Severely ill-conditioned / Near-singular';
    stabilityNote = 'Expect loss of ≥10 decimal digits of precision in linear solves.';
  } else if (cond2 > 1e6) {
    classification = 'Ill-conditioned (near-singular)';
    stabilityNote = `High sensitivity: relative error may be amplified by up to κ₂ ≈ ${fmt(cond2, 2)}.`;
  } else if (cond2 > 1e3) {
    classification = 'Moderately conditioned';
    stabilityNote = `Moderate amplification factor κ₂ ≈ ${fmt(cond2, 3)}; monitor rounding error.`;
  }

  return {
    cond2,
    cond1,
    condInf,
    sigmaMax,
    sigmaMin,
    rank: svd.rank,
    classification,
    stabilityNote,
    isSingular,
    isNearSingular,
  };
}

function invertNumeric(A: number[][]): number[][] | null {
  const n = A.length;
  const aug = A.map((r, i) => [...r, ...identity(n)[i]]);
  for (let i = 0; i < n; i++) {
    let pivotRow = i;
    let maxVal = Math.abs(aug[i][i]);
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(aug[r][i]) > maxVal) {
        maxVal = Math.abs(aug[r][i]);
        pivotRow = r;
      }
    }
    if (maxVal < 1e-13) return null;
    if (pivotRow !== i) [aug[i], aug[pivotRow]] = [aug[pivotRow], aug[i]];
    const piv = aug[i][i];
    for (let j = 0; j < 2 * n; j++) aug[i][j] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const factor = aug[r][i];
      for (let j = 0; j < 2 * n; j++) aug[r][j] -= factor * aug[i][j];
    }
  }
  return aug.map((r) => r.slice(n));
}

export function solveAxEqB(
  A: number[][],
  b: number[]
): {
  ok: boolean;
  error?: string;
  x?: number[];
  residual?: number[];
  residualNorm?: number;
  relativeResidual?: number;
  cond2: number;
  stability: string;
} {
  const m = A.length;
  const n = A[0].length;
  if (m !== b.length) {
    return {
      ok: false,
      error: `Dimension mismatch: A has ${m} rows while b has ${b.length} entries.`,
      cond2: Infinity,
      stability: 'Invalid dimensions',
    };
  }
  if (m !== n) {
    return {
      ok: false,
      error: `Direct Ax = b solver requires a square matrix A (got ${m}×${n}).`,
      cond2: Infinity,
      stability: 'Non-square system',
    };
  }

  const cond = conditionAnalysis(A);
  const aug = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let pivotRow = i;
    let maxVal = Math.abs(aug[i][i]);
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(aug[r][i]) > maxVal) {
        maxVal = Math.abs(aug[r][i]);
        pivotRow = r;
      }
    }
    if (maxVal < 1e-13) {
      return {
        ok: false,
        error: `Matrix A is singular or near-singular (pivot ≈ ${fmt(maxVal, 4)}, κ₂ = ${cond.cond2 === Infinity ? '∞' : fmt(cond.cond2, 3)}). No unique solution exists.`,
        cond2: cond.cond2,
        stability: cond.classification,
      };
    }
    if (pivotRow !== i) [aug[i], aug[pivotRow]] = [aug[pivotRow], aug[i]];
    for (let r = i + 1; r < n; r++) {
      const factor = aug[r][i] / aug[i][i];
      for (let j = i; j <= n; j++) aug[r][j] -= factor * aug[i][j];
    }
  }

  const x = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = aug[i][n];
    for (let j = i + 1; j < n; j++) sum -= aug[i][j] * x[j];
    x[i] = sum / aug[i][i];
  }

  const residual = A.map((row, i) => {
    const ax = row.reduce((s, v, j) => s + v * x[j], 0);
    return ax - b[i];
  });
  const residualNorm = Math.sqrt(residual.reduce((s, v) => s + v * v, 0));
  const bNorm = Math.sqrt(b.reduce((s, v) => s + v * v, 0)) || 1;
  const relativeResidual = residualNorm / bNorm;

  return {
    ok: true,
    x,
    residual,
    residualNorm,
    relativeResidual,
    cond2: cond.cond2,
    stability: cond.classification,
  };
}

export const ADVANCED_MATRIX_OPS = new Set(['qr', 'cholesky', 'svd', 'cond', 'stability']);

export function isAdvancedMatrixOp(op: string): boolean {
  return ADVANCED_MATRIX_OPS.has(op);
}

export function isLinSolveExpression(norm: string): boolean {
  return /^(linsolve|solveaxb)\s*\(/i.test(norm.trim());
}

export function solveAdvancedMatrixOp(
  A: number[][],
  op: string,
  precision = 5
): {
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  graph: GraphPayload | null;
} {
  const steps: StepItem[] = [];
  const concepts: ConceptItem[] = [];
  const warnings: string[] = [];

  if (op === 'qr') {
    const qr = qrDecomposition(A);
    const ans = `Q = ${formatMatrixStr(qr.Q, precision)}, R = ${formatMatrixStr(qr.R, precision)}`;
    steps.push({
      step: 1,
      title: 'Householder QR Factorization',
      rule: 'A = Q·R (Numerical, Approximate)',
      explanation: `Decomposed into orthogonal matrix Q (${qr.Q.length}×${qr.Q[0].length}) and upper-triangular R (${qr.R.length}×${qr.R[0].length}).`,
      expression: ans,
      latex: `Q = ${formatMatrixLatex(qr.Q, precision)}, \\; R = ${formatMatrixLatex(qr.R, precision)}`,
    });
    steps.push({
      step: 2,
      title: 'Orthogonality & Residual Check',
      rule: 'Error Verification',
      explanation: `||QᵀQ − I||_F = ${qr.orthoError.toExponential(2)}, reconstruction ||QR − A||_F = ${qr.reconError.toExponential(2)}.`,
      expression: `||QR - A|| = ${qr.reconError.toExponential(2)}`,
      latex: `\\|QR - A\\|_F = ${qr.reconError.toExponential(2)}`,
    });
    concepts.push({ label: 'QR Decomposition', category: 'linear' });
    return {
      finalAnswer: ans,
      finalDisplay: `Q = ${toMathDisplay(formatMatrixStr(qr.Q, precision))} ; R = ${toMathDisplay(formatMatrixStr(qr.R, precision))}`,
      finalLatex: `Q = ${formatMatrixLatex(qr.Q, precision)},\\quad R = ${formatMatrixLatex(qr.R, precision)}`,
      steps,
      concepts,
      warnings,
      graph: { kind: 'matrix', title: 'Matrix R (Upper Triangular)', xRange: [-1, 1], traces: [], matrixRows: formatMatrixRows(qr.R, precision), caption: `Orthogonality error: ${qr.orthoError.toExponential(2)} | Reconstruction error: ${qr.reconError.toExponential(2)}` },
    };
  }

  if (op === 'cholesky') {
    const ch = choleskyDecomposition(A);
    if (!ch.ok || !ch.L) {
      warnings.push(ch.error || 'Cholesky decomposition failed.');
      return {
        finalAnswer: `Error: ${ch.error}`,
        finalDisplay: `Not applicable — ${ch.error}`,
        finalLatex: `\\text{Error: Not SPD}`,
        steps: [
          {
            step: 1,
            title: 'SPD Check Failed',
            rule: 'Cholesky Requirement',
            explanation: ch.error || 'Matrix must be symmetric positive definite.',
            expression: 'Requires A = Aᵀ and xᵀAx > 0',
            latex: 'A = A^T,\\; x^T A x > 0',
          },
        ],
        concepts: [{ label: 'Cholesky Factorization', category: 'linear' }],
        warnings,
        graph: null,
      };
    }
    const ans = `L = ${formatMatrixStr(ch.L, precision)}`;
    steps.push({
      step: 1,
      title: 'Cholesky Factorization A = L·Lᵀ',
      rule: 'Symmetric Positive Definite',
      explanation: `Lower-triangular factor L computed. Reconstruction error ||LLᵀ − A||_F = ${ch.reconError?.toExponential(2)}.`,
      expression: ans,
      latex: `L = ${formatMatrixLatex(ch.L, precision)}`,
    });
    concepts.push({ label: 'Cholesky Factorization', category: 'linear' });
    return {
      finalAnswer: ans,
      finalDisplay: `L = ${toMathDisplay(formatMatrixStr(ch.L, precision))}`,
      finalLatex: `L = ${formatMatrixLatex(ch.L, precision)}`,
      steps,
      concepts,
      warnings,
      graph: { kind: 'matrix', title: 'Cholesky Factor L', xRange: [-1, 1], traces: [], matrixRows: formatMatrixRows(ch.L, precision), caption: `A = L·Lᵀ | Error: ${ch.reconError?.toExponential(2)}` },
    };
  }

  if (op === 'svd') {
    const svd = svdDecomposition(A);
    const sStr = `[${svd.S.map((v) => fmt(v, precision)).join(', ')}]`;
    const ans = `σ = ${sStr}`;
    steps.push({
      step: 1,
      title: 'Singular Value Decomposition A = UΣVᵀ',
      rule: 'Jacobi SVD (Approximate)',
      explanation: `Numerical rank = ${svd.rank}. Reconstruction error ||UΣVᵀ − A||_F = ${svd.reconError.toExponential(2)}.`,
      expression: `U = ${formatMatrixStr(svd.U, 4)}, Σ = ${formatMatrixStr(svd.Sigma, 4)}, Vᵀ = ${formatMatrixStr(svd.Vt, 4)}`,
      latex: `\\Sigma = ${formatMatrixLatex(svd.Sigma, 4)}`,
    });
    steps.push({
      step: 2,
      title: 'Factor Matrices',
      rule: 'Orthogonal Factors',
      explanation: `Left singular vectors U (${svd.U.length}×${svd.U[0].length}) and Vᵀ (${svd.Vt.length}×${svd.Vt[0].length}).`,
      expression: `U = ${formatMatrixStr(svd.U, 4)} ; Vᵀ = ${formatMatrixStr(svd.Vt, 4)}`,
      latex: `U = ${formatMatrixLatex(svd.U, 4)},\\quad V^T = ${formatMatrixLatex(svd.Vt, 4)}`,
    });
    concepts.push({ label: 'Singular Value Decomposition', category: 'linear' });
    return {
      finalAnswer: `σ = ${sStr}, rank = ${svd.rank}`,
      finalDisplay: `Singular values σ = ${sStr} (rank = ${svd.rank}, err = ${svd.reconError.toExponential(2)})`,
      finalLatex: `\\sigma = ${toLatexSafe(sStr)},\\quad \\text{rank} = ${svd.rank}`,
      steps,
      concepts,
      warnings,
      graph: { kind: 'matrix', title: 'Singular Value Matrix Σ', xRange: [-1, 1], traces: [], matrixRows: formatMatrixRows(svd.Sigma, precision), caption: `Rank ${svd.rank} | ||UΣVᵀ − A||_F = ${svd.reconError.toExponential(2)}` },
    };
  }

  // cond / stability
  const ca = conditionAnalysis(A);
  if (ca.isSingular) warnings.push('Matrix is singular (rank-deficient).');
  else if (ca.isNearSingular) warnings.push('Matrix is ill-conditioned / near-singular; numerical solves lose accuracy.');
  const kStr = ca.cond2 === Infinity ? '∞' : fmt(ca.cond2, precision);
  steps.push({
    step: 1,
    title: 'Condition Number & Singular Values',
    rule: 'κ₂(A) = σ_max / σ_min',
    explanation: `σ_max = ${fmt(ca.sigmaMax, precision)}, σ_min = ${fmt(ca.sigmaMin, precision)}, numerical rank = ${ca.rank}.`,
    expression: `κ₂(A) = ${kStr}${ca.cond1 !== null ? `, κ₁(A) = ${fmt(ca.cond1, precision)}` : ''}${ca.condInf !== null ? `, κ∞(A) = ${fmt(ca.condInf, precision)}` : ''}`,
    latex: `\\kappa_2(A) = ${kStr === '∞' ? '\\infty' : kStr}`,
  });
  steps.push({
    step: 2,
    title: 'Numerical Stability Assessment',
    rule: 'Sensitivity Analysis',
    explanation: `${ca.classification}. ${ca.stabilityNote}`,
    expression: ca.classification,
    latex: `\\text{${ca.classification}}`,
  });
  concepts.push({ label: 'Condition Number', category: 'linear' });
  concepts.push({ label: 'Numerical Stability', category: 'linear' });
  return {
    finalAnswer: `κ₂(A) = ${kStr} (${ca.classification})`,
    finalDisplay: `κ₂(A) = ${kStr} — ${ca.classification}`,
    finalLatex: `\\kappa_2(A) = ${kStr === '∞' ? '\\infty' : kStr}`,
    steps,
    concepts,
    warnings,
    graph: null,
  };
}

export function solveLinearSystemFromText(
  norm: string,
  precision = 6
): {
  finalAnswer: string;
  finalDisplay: string;
  finalLatex: string;
  steps: StepItem[];
  concepts: ConceptItem[];
  warnings: string[];
  graph: GraphPayload | null;
} {
  const m = norm.match(/^(?:linsolve|solveaxb)\s*\(([\s\S]*)\)$/i);
  if (!m) {
    throw new Error('Use linsolve([[a11,a12],[a21,a22]], [b1,b2]).');
  }
  const inner = m[1].trim();
  // Parse outer matrix [[...], [...]] and vector [...]
  let depth = 0;
  let splitIdx = -1;
  for (let i = 0; i < inner.length; i++) {
    if (inner[i] === '[') depth++;
    else if (inner[i] === ']') depth--;
    else if (inner[i] === ',' && depth === 0) {
      splitIdx = i;
      break;
    }
  }
  if (splitIdx === -1) {
    throw new Error('linsolve requires two arguments: matrix A and vector b.');
  }
  const aText = inner.slice(0, splitIdx).trim();
  const bText = inner.slice(splitIdx + 1).trim();

  const A = JSON.parse(aText.replace(/−/g, '-')) as number[][];
  const bRaw = JSON.parse(bText.replace(/−/g, '-')) as number[] | number[][];
  const b = Array.isArray(bRaw[0]) ? (bRaw as number[][]).map((r) => Number(r[0])) : (bRaw as number[]);

  const res = solveAxEqB(A, b);
  const warnings: string[] = [];
  const concepts: ConceptItem[] = [
    { label: 'Linear System Ax = b', category: 'linear' },
    { label: 'Residual & Stability', category: 'linear' },
  ];

  if (!res.ok || !res.x) {
    warnings.push(res.error || 'System could not be solved uniquely.');
    return {
      finalAnswer: `Error: ${res.error}`,
      finalDisplay: res.error || 'No unique solution.',
      finalLatex: `\\text{Singular / No unique solution}`,
      steps: [
        {
          step: 1,
          title: 'Singularity Detection',
          rule: 'Pivot & Condition Check',
          explanation: res.error || 'System is singular.',
          expression: `κ₂(A) = ${res.cond2 === Infinity ? '∞' : fmt(res.cond2, 3)}`,
          latex: `\\kappa_2(A) = ${res.cond2 === Infinity ? '\\infty' : fmt(res.cond2, 3)}`,
        },
      ],
      concepts,
      warnings,
      graph: null,
    };
  }

  if (res.cond2 > 1e6) {
    warnings.push(`Ill-conditioned system (κ₂ ≈ ${fmt(res.cond2, 3)}); check precision.`);
  }
  const xStr = `[${res.x.map((v) => fmt(v, precision)).join(', ')}]`;
  const rStr = `[${(res.residual || []).map((v) => v.toExponential(2)).join(', ')}]`;
  const steps: StepItem[] = [
    {
      step: 1,
      title: 'Gaussian Elimination with Partial Pivoting',
      rule: 'Solve Ax = b',
      explanation: `Solved ${A.length}×${A[0].length} linear system numerically.`,
      expression: `x = ${xStr}`,
      latex: `x = ${toLatexSafe(xStr)}`,
    },
    {
      step: 2,
      title: 'Residual & Condition Report',
      rule: 'r = Ax − b',
      explanation: `Residual vector r = ${rStr}; ||r||₂ = ${res.residualNorm?.toExponential(2)}; relative residual = ${res.relativeResidual?.toExponential(2)}; κ₂(A) = ${fmt(res.cond2, 4)} (${res.stability}).`,
      expression: `||Ax - b||₂ = ${res.residualNorm?.toExponential(2)}`,
      latex: `\\|Ax - b\\|_2 = ${res.residualNorm?.toExponential(2)}`,
    },
  ];
  return {
    finalAnswer: `x = ${xStr}`,
    finalDisplay: `x = ${xStr} (||r||₂ = ${res.residualNorm?.toExponential(2)}, κ₂ = ${fmt(res.cond2, 3)})`,
    finalLatex: `x = ${toLatexSafe(xStr)}`,
    steps,
    concepts,
    warnings,
    graph: null,
  };
}
