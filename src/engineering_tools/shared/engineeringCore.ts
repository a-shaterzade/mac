import { EngineeringValidationError } from './unitBridge';

/**
 * Shared Engineering Core numeric helpers reused across Mechanics, Electrical,
 * Thermodynamics, Machine Design, and Chemical Engineering solvers.
 */

export interface ComplexNum {
  re: number;
  im: number;
}

export const cAdd = (a: ComplexNum, b: ComplexNum): ComplexNum => ({ re: a.re + b.re, im: a.im + b.im });
export const cSub = (a: ComplexNum, b: ComplexNum): ComplexNum => ({ re: a.re - b.re, im: a.im - b.im });
export const cMul = (a: ComplexNum, b: ComplexNum): ComplexNum => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
});
export const cDiv = (a: ComplexNum, b: ComplexNum): ComplexNum => {
  const denom = b.re * b.re + b.im * b.im;
  if (denom < 1e-30) {
    throw new EngineeringValidationError('Complex division by zero impedance/admittance.');
  }
  return {
    re: (a.re * b.re + a.im * b.im) / denom,
    im: (a.im * b.re - a.re * b.im) / denom,
  };
};
export const cAbs = (a: ComplexNum): number => Math.hypot(a.re, a.im);
export const cArgDeg = (a: ComplexNum): number => (Math.atan2(a.im, a.re) * 180) / Math.PI;
export const cPolar = (mag: number, deg: number): ComplexNum => {
  const rad = (deg * Math.PI) / 180;
  return { re: mag * Math.cos(rad), im: mag * Math.sin(rad) };
};

/**
 * Solve real linear system A * x = b using Gaussian elimination with partial pivoting.
 */
export function solveLinearSystem(matrixA: number[][], rhsB: number[]): number[] {
  const n = rhsB.length;
  if (n === 0 || matrixA.length !== n) {
    throw new EngineeringValidationError('Invalid linear system dimensions.');
  }
  const A = matrixA.map((row, idx) => [...row, rhsB[idx]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(A[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(A[r][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-14 || !Number.isFinite(maxAbs)) {
      throw new EngineeringValidationError(
        'System matrix is singular or ill-conditioned (check that resistances/conductances form a solvable independent network).'
      );
    }
    if (pivotRow !== col) {
      const tmp = A[col];
      A[col] = A[pivotRow];
      A[pivotRow] = tmp;
    }
    const pivot = A[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = A[r][col] / pivot;
      for (let c = col; c <= n; c++) {
        A[r][c] -= factor * A[col][c];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = A[r][n];
    for (let c = r + 1; c < n; c++) {
      sum -= A[r][c] * x[c];
    }
    x[r] = sum / A[r][r];
    if (!Number.isFinite(x[r])) {
      throw new EngineeringValidationError('Linear solver produced a non-finite result.');
    }
  }
  return x;
}

/**
 * Composite Simpson numerical integration on [a, b] with even subintervals n.
 */
export function integrateSimpson(fn: (x: number) => number, a: number, b: number, n = 100): number {
  const steps = n % 2 === 0 ? n : n + 1;
  const h = (b - a) / steps;
  let sum = fn(a) + fn(b);
  for (let i = 1; i < steps; i++) {
    sum += (i % 2 === 0 ? 2 : 4) * fn(a + i * h);
  }
  return (h / 3) * sum;
}

/**
 * Standard physical constants cited from CODATA 2018.
 */
export const CONSTANTS = {
  G0: 9.80665, // m/s² standard gravity
  R_GAS: 8.314462618, // J/(mol·K) universal gas constant
  AVOGADRO: 6.02214076e23, // 1/mol
  STEFAN_BOLTZMANN: 5.670374419e-8, // W/(m²·K⁴)
};

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Export an EngineeringCalculationResult as structured JSON, readable text report, or UTF-8 CSV.
 * Preserves both exact symbolic and numeric representations alongside input quantities.
 */
export function formatResultExport(
  result: {
    formulaTitle: string;
    modeLabel: string;
    formulaPlain: string;
    primaryMetric: {
      label: string;
      value?: number;
      unitLabel?: string;
      formatted: string;
      symbolicValue?: string;
      symbolicFormatted?: string;
      numericFormatted?: string;
      isExact?: boolean;
      exactnessKind?: string;
    };
    secondaryMetrics: Array<{
      label: string;
      value?: number;
      unitLabel?: string;
      formatted: string;
      symbolicValue?: string;
      symbolicFormatted?: string;
      numericFormatted?: string;
      isExact?: boolean;
      exactnessKind?: string;
    }>;
    inputQuantities?: Record<
      string,
      { symbolic: string; display: string; numeric: number; unitLabel: string; exact: boolean }
    >;
    steps: Array<{ step: number; title: string; expression: string }>;
    warnings: string[];
    assumptions?: string[];
    limitations?: string[];
    references?: string[];
    timestamp: string;
  },
  format: 'json' | 'txt' | 'csv'
): string {
  if (format === 'json') {
    return JSON.stringify(result, null, 2);
  }

  if (format === 'csv') {
    const rows: string[] = [
      ['Section', 'Label', 'Symbolic', 'Numeric', 'Unit', 'Exactness'].map(csvCell).join(','),
      ['Metadata', 'Title', result.formulaTitle, result.modeLabel, '', ''].map(csvCell).join(','),
      ['Metadata', 'Formula', result.formulaPlain, '', '', ''].map(csvCell).join(','),
      ['Metadata', 'Timestamp', result.timestamp, '', '', ''].map(csvCell).join(','),
    ];

    if (result.inputQuantities) {
      for (const [k, q] of Object.entries(result.inputQuantities)) {
        rows.push(
          [
            'Input',
            k,
            q.display || q.symbolic,
            Number.isFinite(q.numeric) ? q.numeric : '',
            q.unitLabel || '',
            q.exact ? 'Exact' : 'Decimal',
          ]
            .map(csvCell)
            .join(',')
        );
      }
    }

    const pushMetricRow = (
      section: string,
      m: {
        label: string;
        value?: number;
        unitLabel?: string;
        formatted: string;
        symbolicValue?: string;
        symbolicFormatted?: string;
        numericFormatted?: string;
        isExact?: boolean;
        exactnessKind?: string;
      }
    ) => {
      const exactLabel = m.isExact
        ? 'Exact'
        : m.exactnessKind === 'decimal'
        ? 'Decimal'
        : 'Approximate';
      rows.push(
        [
          section,
          m.label,
          m.symbolicFormatted || '',
          m.numericFormatted || m.formatted,
          m.unitLabel || '',
          exactLabel,
        ]
          .map(csvCell)
          .join(',')
      );
    };

    pushMetricRow('Primary Result', result.primaryMetric);
    for (const m of result.secondaryMetrics) {
      pushMetricRow('Secondary Metric', m);
    }
    for (const s of result.steps) {
      rows.push(['Step', `${s.step}. ${s.title}`, s.expression, '', '', ''].map(csvCell).join(','));
    }

    // Prefix UTF-8 BOM so Excel/Numbers renders √, π, ·, °C, Ω accurately
    return '\uFEFF' + rows.join('\r\n');
  }

  const lines: string[] = [
    `MAC TENSOR — Engineering Studio Report`,
    `Title: ${result.formulaTitle} (${result.modeLabel})`,
    `Formula: ${result.formulaPlain}`,
    `Timestamp: ${result.timestamp}`,
  ];

  if (result.inputQuantities && Object.keys(result.inputQuantities).length > 0) {
    lines.push(``, `INPUT QUANTITIES`);
    for (const [k, q] of Object.entries(result.inputQuantities)) {
      const unitPart = q.unitLabel ? ` ${q.unitLabel}` : '';
      const exactTag = q.exact ? ' [Exact]' : '';
      lines.push(`  ${k}: ${q.display}${unitPart} (numeric: ${q.numeric}${unitPart})${exactTag}`);
    }
  }

  const pm = result.primaryMetric;
  lines.push(``, `PRIMARY RESULT`);
  if (pm.isExact && pm.symbolicFormatted) {
    lines.push(`  ${pm.label}: ${pm.symbolicFormatted} [Exact]`);
    if (pm.numericFormatted && pm.numericFormatted !== pm.symbolicFormatted) {
      lines.push(`  Approximation: ${pm.numericFormatted}`);
    }
  } else {
    lines.push(`  ${pm.label}: ${pm.numericFormatted || pm.formatted} [${pm.exactnessKind === 'decimal' ? 'Decimal' : 'Approximate'}]`);
  }

  if (result.secondaryMetrics.length > 0) {
    lines.push(``, `SECONDARY METRICS`);
    for (const m of result.secondaryMetrics) {
      if (m.isExact && m.symbolicFormatted) {
        const approxPart = m.numericFormatted && m.numericFormatted !== m.symbolicFormatted ? ` (≈ ${m.numericFormatted})` : '';
        lines.push(`  ${m.label}: ${m.symbolicFormatted}${approxPart} [Exact]`);
      } else {
        lines.push(`  ${m.label}: ${m.numericFormatted || m.formatted}`);
      }
    }
  }
  if (result.steps.length > 0) {
    lines.push(``, `STEP-BY-STEP DERIVATION`);
    for (const s of result.steps) {
      lines.push(`  ${s.step}. ${s.title}: ${s.expression}`);
    }
  }
  if (result.warnings.length > 0) {
    lines.push(``, `WARNINGS`, ...result.warnings.map((w) => `  - ${w}`));
  }
  if (result.assumptions?.length) {
    lines.push(``, `ASSUMPTIONS`, ...result.assumptions.map((a) => `  - ${a}`));
  }
  if (result.limitations?.length) {
    lines.push(``, `LIMITATIONS`, ...result.limitations.map((l) => `  - ${l}`));
  }
  if (result.references?.length) {
    lines.push(``, `REFERENCES`, ...result.references.map((r) => `  - ${r}`));
  }
  return lines.join('\n');
}
