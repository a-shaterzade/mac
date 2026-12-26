import { evaluate } from 'mathjs';
import nerdamer from 'nerdamer';
import { toMathDisplay } from '../../math_engine/normalizer';
import {
  formatExactRadical,
  gcd,
  polishSymbolicDisplay,
  recognizeExactSymbolic,
} from '../../math_engine/symbolicFormat';
import { dimsEqual, parseUnitSpec } from '../../math_engine/units';
import { normalizeSymbolicExpression, parseEngineeringSymbolicInput } from './symbolicInput';
import { AnyToolFormState } from './toolFormDefaults';
import {
  EngineeringCalculationResult,
  EngineeringMetric,
  EngineeringToolId,
  SymbolicQuantity,
} from './types';
import {
  convertBetweenUnits,
  fmtEng,
  getUnitDisplayLabel,
} from './unitBridge';

const PURE_DECIMAL_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * Convert a decimal number string like "0.5" or "273.15" into an exact rational string "1/2" or "5463/20".
 * Safe for nerdamer symbolic arithmetic without introducing float rounding drift.
 */
export function numberToExactRational(n: number, maxDen = 1_000_000): string | null {
  if (!Number.isFinite(n)) return null;
  if (Math.abs(n) < 1e-15) return '0';
  if (Math.abs(n - Math.round(n)) < 1e-12) return String(Math.round(n));

  // Fast path: finite decimal literal (e.g. 0.25 -> 1/4, 273.15 -> 5463/20)
  const decStr = n.toString();
  if (/^[+-]?\d+\.\d+$/.test(decStr) && decStr.length <= 12) {
    const sign = decStr.startsWith('-') ? -1 : 1;
    const abs = decStr.replace(/^[+-]/, '');
    const [intP, fracP] = abs.split('.');
    const den = Math.pow(10, fracP.length);
    const num = Number(intP + fracP);
    if (Number.isSafeInteger(num) && Number.isSafeInteger(den)) {
      const g = gcd(num, den);
      const rNum = (sign * num) / g;
      const rDen = den / g;
      return rDen === 1 ? String(rNum) : `(${rNum}/${rDen})`;
    }
  }

  // Continued fraction approximation with tight tolerance
  const sign = n < 0 ? -1 : 1;
  let x = Math.abs(n);
  let h1 = 1, h2 = 0, k1 = 0, k2 = 1;
  let b = x;
  for (let iter = 0; iter < 20; iter++) {
    const a = Math.floor(b);
    const auxH = a * h1 + h2;
    const auxK = a * k1 + k2;
    if (auxK > maxDen) break;
    h2 = h1; h1 = auxH;
    k2 = k1; k1 = auxK;
    if (Math.abs(x - h1 / k1) < 1e-12 * Math.max(1, x)) {
      const rNum = sign * h1;
      return k1 === 1 ? String(rNum) : `(${rNum}/${k1})`;
    }
    const rem = b - a;
    if (Math.abs(rem) < 1e-14) break;
    b = 1 / rem;
  }
  return null;
}

/**
 * Exact symbolic unit-conversion factor string (for non-affine multiplicative units).
 * Preserves pi factors for angular conversions (e.g. rad/s <-> rpm, deg <-> rad).
 */
export function getExactUnitFactorExpr(fromUnit: string, toUnit: string): string | null {
  if (!fromUnit && !toUnit) return '1';
  if (fromUnit === toUnit) return '1';

  // Exact angle & angular-velocity pairs involving π
  const specialPairs: Record<string, string> = {
    'deg->rad': '(pi/180)',
    'rad->deg': '(180/pi)',
    'rad/s->rpm': '(30/pi)',
    'rpm->rad/s': '(pi/30)',
    'Hz->rad/s': '(2*pi)',
    'rad/s->Hz': '(1/(2*pi))',
    'kHz->rad/s': '(2000*pi)',
    'MHz->rad/s': '(2000000*pi)',
  };
  const key = `${fromUnit}->${toUnit}`;
  if (specialPairs[key]) return specialPairs[key];

  try {
    const sFrom = parseUnitSpec(fromUnit);
    const sTo = parseUnitSpec(toUnit);
    if (sFrom.affineDef || sTo.affineDef) return null; // Affine temperatures handled separately
    if (!dimsEqual(sFrom.dim, sTo.dim)) return null;
    const ratio = sFrom.factor / sTo.factor;
    return numberToExactRational(ratio, 10_000_000);
  } catch {
    return null;
  }
}

/**
 * Clean & polish a nerdamer symbolic output string into crisp mathematical display text.
 */
function formatNerdamerDisplay(rawNerd: string): string {
  let s = rawNerd.trim();
  // Normalize power-based radicals like 2^(1/2) or 3^(1/2) to sqrt(n)
  s = s
    .replace(/\*\*/g, '^')
    .replace(/(\d+)\^\(1\/2\)/g, 'sqrt($1)')
    .replace(/(\d+)\^\(1\/3\)/g, 'cbrt($1)')
    .replace(/([0-9)])\s*\*\s*(pi|sqrt|cbrt|e\b|ln|log)/gi, '$1$2')
    .replace(/(pi|sqrt\([^)]+\)|cbrt\([^)]+\))\s*\*\s*(\d+)/gi, '$2$1')
    .replace(/(\d+)\s*\*\s*([a-zA-Z])\b/g, '$1$2');
  const displayed = polishSymbolicDisplay(toMathDisplay(s))
    .replace(/sqrt\((\d+)\)/gi, '√$1')
    .replace(/sqrt\(([^)]+)\)/gi, '√($1)')
    .replace(/cbrt\((\d+)\)/gi, '∛$1')
    .replace(/cbrt\(([^)]+)\)/gi, '∛($1)')
    .replace(/(?<![a-zA-Z])pi(?![a-zA-Z])/g, 'π')
    .replace(/(\d+)\s*[×·]\s*(√|∛|π|e\b|ln|log|φ)/g, '$1$2')
    .replace(/(\))\s*[×·]\s*(√|∛|π|ln|log|φ)/g, '$1$2')
    .replace(/(√\d+|√\([^)]+\)|∛\d+|π|π²|π³|π⁴)\s*[×·]\s*(\d+)/g, '$2$1')
    .replace(/^(.+?)\s*π\^-1$/, '$1/π')
    .replace(/^(.+?)\s*π⁻¹$/, '$1/π');
  return displayed.replace(/\s+/g, ' ').trim();
}

function safeEvalNumeric(expr: string): number {
  try {
    const norm = normalizeSymbolicExpression(expr);
    const val = evaluate(norm, {
      pi: Math.PI,
      e: Math.E,
      phi: (1 + Math.sqrt(5)) / 2,
      sqrt: (x: number) => Math.sqrt(x),
      cbrt: (x: number) => Math.cbrt(x),
      ln: (x: number) => Math.log(x),
      log: (x: number, b?: number) => (b === undefined ? Math.log10(x) : Math.log(x) / Math.log(b)),
      exp: (x: number) => Math.exp(x),
      abs: (x: number) => Math.abs(x),
      sin: (x: number) => Math.sin(x),
      cos: (x: number) => Math.cos(x),
      tan: (x: number) => Math.tan(x),
      asin: (x: number) => Math.asin(x),
      acos: (x: number) => Math.acos(x),
      atan: (x: number) => Math.atan(x),
    });
    return typeof val === 'number' && Number.isFinite(val) ? val : NaN;
  } catch {
    return NaN;
  }
}

/**
 * Convert a symbolic quantity expression from `fromUnit` to `toUnit`.
 * Strictly preserves affine temperature offset rules (°C, °F, K) — NEVER treats temperature as multiplicative!
 */
export function convertSymbolicExpressionUnit(
  symExpr: string,
  fromUnit: string,
  toUnit: string
): { symbolic: string; display: string; ok: boolean } {
  const clean = symExpr.trim();
  if (!clean) return { symbolic: '', display: '', ok: false };
  if (!fromUnit && !toUnit) return { symbolic: clean, display: formatNerdamerDisplay(clean), ok: true };
  if (fromUnit === toUnit) return { symbolic: clean, display: formatNerdamerDisplay(clean), ok: true };

  // Affine temperature conversions (exact offset arithmetic!)
  const tempKey = `${fromUnit}->${toUnit}`;
  const affineMap: Record<string, (x: string) => string> = {
    '°C->K': (x) => `(${x}) + (5463/20)`, // +273.15
    'K->°C': (x) => `(${x}) - (5463/20)`,
    '°C->°F': (x) => `(${x})*(9/5) + 32`,
    '°F->°C': (x) => `((${x}) - 32)*(5/9)`,
    '°F->K': (x) => `((${x}) - 32)*(5/9) + (5463/20)`,
    'K->°F': (x) => `((${x}) - (5463/20))*(9/5) + 32`,
  };
  if (affineMap[tempKey]) {
    try {
      const normalizedInput = normalizeSymbolicExpression(clean);
      const exactInput = PURE_DECIMAL_RE.test(normalizedInput)
        ? numberToExactRational(Number(normalizedInput)) || normalizedInput
        : normalizedInput;
      let simplified = nerdamer(affineMap[tempKey](exactInput)).simplify().text();
      if (/^-?0\.0+$/.test(simplified)) simplified = '0';
      return { symbolic: simplified, display: formatNerdamerDisplay(simplified), ok: true };
    } catch {
      return { symbolic: clean, display: clean, ok: false };
    }
  }

  const factorExpr = getExactUnitFactorExpr(fromUnit, toUnit);
  if (!factorExpr) return { symbolic: clean, display: clean, ok: false };

  try {
    const norm = normalizeSymbolicExpression(clean);
    const expr = factorExpr === '1' ? norm : `(${norm}) * (${factorExpr})`;
    const simplified = nerdamer(expr).simplify().text();
    return {
      symbolic: simplified,
      display: formatNerdamerDisplay(simplified),
      ok: true,
    };
  } catch {
    return { symbolic: clean, display: clean, ok: false };
  }
}

/**
 * Evaluate a symbolic formula expression with exact nerdamer simplification AND verify
 * numerical parity against `expectedNumeric` so symbolic and numeric paths can NEVER diverge!
 */
export function evaluateExactFormula(
  formulaExpr: string,
  expectedNumeric: number,
  options?: { tol?: number }
): { symbolic: string; display: string; latex?: string; exact: boolean } | null {
  if (!Number.isFinite(expectedNumeric)) return null;
  const tol = options?.tol ?? 1e-8;
  try {
    const norm = normalizeSymbolicExpression(formulaExpr);
    // Reject obvious decimal-only floats or invalid text
    if (!norm || norm.includes('Infinity') || norm.includes('NaN')) return null;

    const simplified = nerdamer(norm).simplify().text();
    if (!simplified || simplified.length > 90 || /NaN|Infinity|\bi\b/.test(simplified)) return null;

    // Verify numeric parity
    const checkNum = safeEvalNumeric(simplified);
    if (!Number.isFinite(checkNum)) return null;
    const denom = Math.max(1, Math.abs(expectedNumeric));
    if (Math.abs(checkNum - expectedNumeric) / denom > tol) {
      return null;
    }

    // If nerdamer returned a bare decimal approximation, it is NOT exact
    if (PURE_DECIMAL_RE.test(simplified.trim()) && simplified.includes('.')) {
      return null;
    }

    const display = formatNerdamerDisplay(simplified);
    let latex: string | undefined;
    try {
      const entity = nerdamer(simplified) as unknown as { toTeX?: () => string };
      latex = entity.toTeX?.();
    } catch {
      latex = undefined;
    }
    return { symbolic: simplified, display, latex, exact: true };
  } catch {
    return null;
  }
}

/**
 * Extended strict exact recognizer supporting rational multiples of 1, π, π², π³, √2, √3, √5, √6, √7, √10, e, ln(2).
 * Only matches when proven within tight tolerance (default 1e-11).
 */
export function recognizeEngineeringExact(
  val: number,
  tol = 1e-11
): { symbolic: string; display: string; latex?: string; kind: 'integer' | 'fraction' | 'radical' | 'pi' | 'e' | 'log' } | null {
  if (!Number.isFinite(val)) return null;

  // Try base strict recognizer first (handles integers, simple fractions, √n, a/b*√n, a/b*π, a/b*e)
  const base = recognizeExactSymbolic(val, {
    tol,
    allowFractions: true,
    allowRadicals: true,
    allowPi: true,
    allowE: true,
  });
  if (base) {
    return {
      symbolic: base.plain,
      display: polishSymbolicDisplay(base.display),
      latex: base.latex,
      kind: base.kind === 'cbrt' ? 'radical' : base.kind,
    };
  }

  // Pi and higher pi powers (e.g., ω = 100π rad/s, A = π·(2π)²/4 = π³ mm², π²/4, 2π²)
  const bases: Array<{ sym: string; disp: string; latex: string; val: number; kind: 'pi' | 'radical' | 'e' | 'log' }> = [
    { sym: 'pi', disp: 'π', latex: '\\pi', val: Math.PI, kind: 'pi' },
    { sym: 'pi^2', disp: 'π²', latex: '\\pi^{2}', val: Math.PI * Math.PI, kind: 'pi' },
    { sym: 'pi^3', disp: 'π³', latex: '\\pi^{3}', val: Math.PI ** 3, kind: 'pi' },
    { sym: 'pi^4', disp: 'π⁴', latex: '\\pi^{4}', val: Math.PI ** 4, kind: 'pi' },
    { sym: 'ln(2)', disp: 'ln(2)', latex: '\\ln(2)', val: Math.LN2, kind: 'log' },
    { sym: 'ln(10)', disp: 'ln(10)', latex: '\\ln(10)', val: Math.LN10, kind: 'log' },
  ];

  // Larger scaled radicals (e.g., 100√2, 50√3, 120√2, 250√3)
  const radBases = [2, 3, 5, 6, 7, 10, 11, 13];
  for (const r of radBases) {
    const radFmt = formatExactRadical(r);
    bases.push({
      sym: `sqrt(${r})`,
      disp: radFmt.display,
      latex: radFmt.latex,
      val: Math.sqrt(r),
      kind: 'radical',
    });
  }

  const absVal = Math.abs(val);
  const sign = val < 0 ? -1 : 1;

  for (const b of bases) {
    const ratio = absVal / b.val;
    if (!Number.isFinite(ratio) || ratio < 1e-6 || ratio > 1e6) continue;
    // Check integer or clean fraction p/q (q <= 128)
    for (const q of [1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 16, 20, 24, 25, 32, 48, 50, 64, 100, 1000]) {
      const p = Math.round(ratio * q);
      if (p <= 0 || p > 1_000_000) continue;
      if (Math.abs((p / q) * b.val - absVal) <= tol * Math.max(1, absVal)) {
        const g = gcd(p, q);
        const rp = p / g;
        const rq = q / g;
        const sPrefix = sign < 0 ? '-' : '';
        const sDispPrefix = sign < 0 ? '−' : '';
        let sym: string;
        let disp: string;
        let latex: string;
        if (rq === 1) {
          sym = rp === 1 ? `${sPrefix}${b.sym}` : `${sPrefix}${rp}*${b.sym}`;
          disp = rp === 1 ? `${sDispPrefix}${b.disp}` : `${sDispPrefix}${rp}${b.disp}`;
          latex = rp === 1 ? `${sPrefix}${b.latex}` : `${sPrefix}${rp}${b.latex}`;
        } else {
          sym = rp === 1 ? `${sPrefix}${b.sym}/${rq}` : `${sPrefix}${rp}*${b.sym}/${rq}`;
          disp = rp === 1 ? `${sDispPrefix}${b.disp}/${rq}` : `${sDispPrefix}${rp}${b.disp}/${rq}`;
          latex = `${sPrefix}\\frac{${rp === 1 ? '' : rp}${b.latex}}{${rq}}`;
        }
        return { symbolic: sym, display: polishSymbolicDisplay(disp), latex, kind: b.kind };
      }
    }
  }

  return null;
}

/**
 * Retrieve the exact symbolic expression for an input field in its native form unit.
 * Checks `symbolicDrafts` first, then falls back to exact rational representation of numeric `formState[key]`.
 */
function getFieldSymbolicExpr(
  toolId: EngineeringToolId,
  modeId: string,
  fieldKey: string,
  formState: AnyToolFormState,
  symbolicDrafts: Record<string, string>,
  targetUnit?: string
): { symExpr: string; exact: boolean; raw: string; unit: string } | null {
  const draftKeys = [`${toolId}:${modeId}:${fieldKey}`, fieldKey];
  let draft: string | undefined;
  for (const dk of draftKeys) {
    if (symbolicDrafts[dk] && symbolicDrafts[dk].trim() !== '') {
      draft = symbolicDrafts[dk].trim();
      break;
    }
  }

  // Also check by matching trailing key after ":" (for custom ToolInputForm field keys)
  if (!draft) {
    const labelFallback = Object.keys(symbolicDrafts).find((k) => {
      if (!symbolicDrafts[k]?.trim()) return false;
      const lower = k.toLowerCase();
      if (fieldKey === 'force' && /\bforce\b/.test(lower)) return true;
      if (fieldKey === 'distance' && /lever arm|distance/.test(lower)) return true;
      if (fieldKey === 'angleDeg' && /\bangle\b/.test(lower)) return true;
      if (fieldKey === 'frequency' && /\bfrequency\b/.test(lower)) return true;
      if (fieldKey === 'amplitudeVal' && /\bamplitude\b/.test(lower)) return true;
      if (fieldKey === 'dimA' && /radius|width|outer/.test(lower)) return true;
      if (fieldKey === 'dimB' && /height|inner/.test(lower)) return true;
      if (fieldKey === 'outerDia' && /outer diameter|diameter/.test(lower)) return true;
      if (fieldKey === 'innerDia' && /inner diameter/.test(lower)) return true;
      if (fieldKey === 'moment' && /\bmoment\b|\btorque\b/.test(lower)) return true;
      return false;
    });
    if (labelFallback) draft = symbolicDrafts[labelFallback].trim();
  }

  const unit = targetUnit || '';

  if (draft) {
    const parsed = parseEngineeringSymbolicInput(draft, { targetUnit: unit || undefined });
    if (parsed.ok && parsed.numericValue !== undefined) {
      // Strip trailing unit to get raw symbolic expression
      let exprOnly = draft;
      if (parsed.detectedUnit) {
        const escaped = parsed.detectedUnit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        exprOnly = draft.replace(new RegExp(`\\s*${escaped}$`), '').trim();
        // If user entered inline unit different from targetUnit, convert symbolically
        if (unit && parsed.detectedUnit !== unit) {
          const conv = convertSymbolicExpressionUnit(exprOnly, parsed.detectedUnit, unit);
          if (conv.ok) {
            return { symExpr: conv.symbolic, exact: true, raw: draft, unit };
          }
        }
      }
      const norm = normalizeSymbolicExpression(exprOnly);
      return { symExpr: norm, exact: !PURE_DECIMAL_RE.test(draft) || !draft.includes('.'), raw: draft, unit };
    }
  }

  const rawNum = formState[fieldKey];
  if (rawNum === '' || rawNum === null || rawNum === undefined) return null;
  const n = Number(rawNum);
  if (!Number.isFinite(n)) return null;
  const rat = numberToExactRational(n);
  if (!rat) return null;
  return { symExpr: rat, exact: true, raw: String(rawNum), unit };
}

/**
 * Build structured SymbolicQuantity map for all active inputs (preserving symbolic text, numeric value, unit, exact flag).
 */
export function buildInputQuantities(
  toolId: EngineeringToolId,
  modeId: string,
  formState: AnyToolFormState,
  symbolicDrafts: Record<string, string> = {}
): Record<string, SymbolicQuantity> {
  const out: Record<string, SymbolicQuantity> = {};

  for (const [k, v] of Object.entries(formState)) {
    if (k.endsWith('Unit') || k.startsWith('unit') || k === 'mode' || typeof v === 'object' || v === '' || v === null || v === undefined) {
      continue;
    }
    const num = Number(v);
    if (!Number.isFinite(num)) continue;

    // Infer matching unit field if present
    let unitId = '';
    const candidateUnitKeys = [
      `${k}Unit`,
      k === 'distance' || k === 'dimA' || k === 'dimB' || k === 'thickness' || k === 'length' ? 'lengthUnit' : '',
      k === 'outerDia' || k === 'innerDia' ? 'diamUnit' : '',
      k === 'frequency' ? 'freqUnit' : '',
      k === 'amplitudeVal' || k === 'vRms' || k === 'dcVoltage' ? 'voltageUnit' : '',
      k === 'iRms' || k === 'dcCurrent' ? 'currentUnit' : '',
      k === 't1' || k === 't2' || k === 'tHot' || k === 'tCold' || k === 'temp1' || k === 'temp2' || k === 'temperature' ? 'tempUnit' : '',
      k === 'p1' || k === 'p2' || k === 'pressure' ? 'pressureUnit' : '',
      k === 'v1' || k === 'v2' ? 'volumeUnit' : '',
      k === 'n' ? 'amountUnit' : '',
      k === 'angleDeg' || k === 'phaseDeg' || k === 'phaseDiffDeg' ? 'deg' : '',
      k === 'torque' || k === 'bendingMoment' ? 'momentUnit' : '',
    ].filter(Boolean);

    for (const uk of candidateUnitKeys) {
      if (uk === 'deg') {
        unitId = 'deg';
        break;
      }
      if (typeof formState[uk] === 'string' && formState[uk]) {
        unitId = formState[uk];
        break;
      }
    }

    const symInfo = getFieldSymbolicExpr(toolId, modeId, k, formState, symbolicDrafts, unitId);
    const unitLabel = unitId ? getUnitDisplayLabel(unitId) : '';
    const display = symInfo ? formatNerdamerDisplay(symInfo.symExpr) : fmtEng(num, 6);
    const isExact = Boolean(
      symInfo &&
        (symInfo.raw.match(/[a-zA-Zπ√∛φ/]/) || !String(symInfo.raw).includes('.'))
    );

    out[k] = {
      symbolic: symInfo?.symExpr ?? String(num),
      display,
      numeric: num,
      unit: unitId,
      unitLabel,
      exact: isExact,
    };
  }

  return out;
}

function attachSymbolicToMetric(
  metric: EngineeringMetric,
  exactResult: { symbolic: string; display: string; latex?: string } | null
): EngineeringMetric {
  const unitSuffix = metric.unitLabel ? ` ${metric.unitLabel}` : '';
  const numStr = Number.isFinite(metric.value) ? fmtEng(metric.value, 6) : metric.formatted;
  const numericFormatted =
    Number.isFinite(metric.value) && metric.unitLabel
      ? `${numStr}${unitSuffix}`
      : Number.isFinite(metric.value)
      ? numStr
      : metric.formatted;

  if (exactResult) {
    // Only mark as non-integer exact symbolic if it contains math symbols/fractions/radicals OR is an exact integer
    const isInterestingExact =
      /[π√∛φ/]/.test(exactResult.display) ||
      /[a-zA-Z]/.test(exactResult.symbolic) ||
      /^-?\d+$/.test(exactResult.symbolic.trim());

    if (isInterestingExact) {
      return {
        ...metric,
        symbolicValue: exactResult.symbolic,
        symbolicFormatted: `${exactResult.display}${unitSuffix}`,
        symbolicLatex: exactResult.latex,
        numericFormatted,
        isExact: true,
        exactnessKind: 'exact',
      };
    }
  }

  // Fallback: check strict mathematical constant recognition (π, π², π³, √2, √3, ln(2), p/q)
  if (Number.isFinite(metric.value) && metric.unitLabel !== undefined && metric.id !== 'sense') {
    const rec = recognizeEngineeringExact(metric.value, 1e-11);
    if (rec && (rec.kind === 'pi' || rec.kind === 'radical' || rec.kind === 'log' || rec.kind === 'e')) {
      return {
        ...metric,
        symbolicValue: rec.symbolic,
        symbolicFormatted: `${rec.display}${unitSuffix}`,
        symbolicLatex: rec.latex,
        numericFormatted,
        isExact: true,
        exactnessKind: 'exact',
      };
    }
    if (rec && rec.kind === 'integer') {
      return {
        ...metric,
        symbolicValue: rec.symbolic,
        symbolicFormatted: `${rec.display}${unitSuffix}`,
        numericFormatted,
        isExact: true,
        exactnessKind: 'exact',
      };
    }
  }

  return {
    ...metric,
    numericFormatted,
    isExact: false,
    exactnessKind: 'approximate',
  };
}

/**
 * Convert an EngineeringMetric to a compatible output unit while keeping
 * its exact symbolic form and numeric approximation perfectly synchronized!
 */
export function convertMetricSymbolic(
  metric: EngineeringMetric,
  toUnitId: string
): {
  value: number;
  unitId: string;
  unitLabel: string;
  formatted: string;
  symbolicValue?: string;
  symbolicFormatted?: string;
  numericFormatted: string;
  isExact: boolean;
  exactnessKind: 'exact' | 'approximate' | 'decimal';
} {
  if (!toUnitId || !metric.unitId || toUnitId === metric.unitId) {
    return {
      value: metric.value,
      unitId: metric.unitId,
      unitLabel: metric.unitLabel,
      formatted: metric.formatted,
      symbolicValue: metric.symbolicValue,
      symbolicFormatted: metric.symbolicFormatted,
      numericFormatted: metric.numericFormatted || metric.formatted,
      isExact: Boolean(metric.isExact),
      exactnessKind: metric.exactnessKind || (metric.isExact ? 'exact' : 'approximate'),
    };
  }

  try {
    const nextVal = convertBetweenUnits(metric.value, metric.unitId, toUnitId);
    const nextLabel = getUnitDisplayLabel(toUnitId);
    const numericFormatted = `${fmtEng(nextVal, 6)} ${nextLabel}`;

    if (metric.symbolicValue && metric.isExact) {
      const conv = convertSymbolicExpressionUnit(metric.symbolicValue, metric.unitId, toUnitId);
      if (conv.ok) {
        const verified = evaluateExactFormula(conv.symbolic, nextVal);
        if (verified) {
          return {
            value: nextVal,
            unitId: toUnitId,
            unitLabel: nextLabel,
            formatted: numericFormatted,
            symbolicValue: verified.symbolic,
            symbolicFormatted: `${verified.display} ${nextLabel}`,
            numericFormatted,
            isExact: true,
            exactnessKind: 'exact',
          };
        }
      }
    }

    // Fallback exact recognition on converted value
    const rec = recognizeEngineeringExact(nextVal, 1e-11);
    if (rec && (rec.kind === 'pi' || rec.kind === 'radical' || rec.kind === 'e' || rec.kind === 'log' || rec.kind === 'integer')) {
      return {
        value: nextVal,
        unitId: toUnitId,
        unitLabel: nextLabel,
        formatted: numericFormatted,
        symbolicValue: rec.symbolic,
        symbolicFormatted: `${rec.display} ${nextLabel}`,
        numericFormatted,
        isExact: true,
        exactnessKind: 'exact',
      };
    }

    return {
      value: nextVal,
      unitId: toUnitId,
      unitLabel: nextLabel,
      formatted: numericFormatted,
      numericFormatted,
      isExact: false,
      exactnessKind: 'approximate',
    };
  } catch {
    return {
      value: metric.value,
      unitId: metric.unitId,
      unitLabel: metric.unitLabel,
      formatted: metric.formatted,
      symbolicValue: metric.symbolicValue,
      symbolicFormatted: metric.symbolicFormatted,
      numericFormatted: metric.numericFormatted || metric.formatted,
      isExact: Boolean(metric.isExact),
      exactnessKind: metric.exactnessKind || 'approximate',
    };
  }
}

/**
 * Shared exact symbolic formula evaluator per tool/mode across ALL 5 Engineering Studio disciplines.
 * Always verifies numeric parity against the existing solver's exact numeric output.
 */
function computeSharedSymbolicOverrides(
  toolId: EngineeringToolId,
  modeId: string,
  formState: AnyToolFormState,
  symbolicDrafts: Record<string, string>,
  result: EngineeringCalculationResult
): Record<string, { symbolic: string; display: string; latex?: string }> {
  const overrides: Record<string, { symbolic: string; display: string; latex?: string }> = {};
  const metricById = new Map<string, EngineeringMetric>();
  metricById.set(result.primaryMetric.id, result.primaryMetric);
  for (const m of result.secondaryMetrics) metricById.set(m.id, m);

  const trySet = (metricId: string, expr: string | null) => {
    if (!expr) return;
    const m = metricById.get(metricId);
    if (!m || !Number.isFinite(m.value)) return;
    const ev = evaluateExactFormula(expr, m.value);
    if (ev) overrides[metricId] = ev;
  };

  const getSymInUnit = (fieldKey: string, fromUnit: string, toUnit: string): string | null => {
    const info = getFieldSymbolicExpr(toolId, modeId, fieldKey, formState, symbolicDrafts, fromUnit);
    if (!info) return null;
    if (!fromUnit || !toUnit || fromUnit === toUnit) return info.symExpr;
    const conv = convertSymbolicExpressionUnit(info.symExpr, fromUnit, toUnit);
    return conv.ok ? conv.symbolic : null;
  };

  // --- MECHANICS ---
  if (toolId === 'moment') {
    const fU = formState.forceUnit || 'N';
    const lU = formState.lengthUnit || 'm';
    const mOutU = formState.outputMomentUnit || 'N*m';
    const fSI = getSymInUnit('force', fU, 'N');
    const dSI = getSymInUnit('distance', lU, 'm');
    const angDeg = getFieldSymbolicExpr(toolId, modeId, 'angleDeg', formState, symbolicDrafts, 'deg');
    if (modeId === 'scalar_moment' && fSI && dSI && angDeg) {
      const sinExpr = `sin((${angDeg.symExpr})*pi/180)`;
      const mSIExpr = `(${fSI})*(${dSI})*(${sinExpr})`;
      const mOutConv = convertSymbolicExpressionUnit(mSIExpr, 'N*m', mOutU);
      if (mOutConv.ok) trySet('moment', mOutConv.symbolic);
      const dPerpConv = convertSymbolicExpressionUnit(`(${dSI})*(${sinExpr})`, 'm', lU);
      if (dPerpConv.ok) trySet('d_perp', dPerpConv.symbolic);
      const mKnm = convertSymbolicExpressionUnit(mSIExpr, 'N*m', 'kN*m');
      if (mKnm.ok) trySet('m_knm', mKnm.symbolic);
    }
  }

  if (toolId === 'force') {
    const mSI = getSymInUnit('mass', formState.massUnit || 'kg', 'kg');
    const aSI = getSymInUnit('accel', formState.accelUnit || 'm/s^2', 'm/s^2');
    const fOutU = formState.outputForceUnit || 'N';
    if (modeId === 'compute_force' && mSI && aSI) {
      const fConv = convertSymbolicExpressionUnit(`(${mSI})*(${aSI})`, 'N', fOutU);
      if (fConv.ok) trySet('force', fConv.symbolic);
    }
  }

  if (toolId === 'centroid' && modeId === 'simple_shape') {
    const lU = formState.lengthUnit || 'mm';
    const a = getSymInUnit('dimA', lU, lU);
    const b = getSymInUnit('dimB', lU, lU);
    const shape = String(formState.simpleShape || 'rectangle');
    if (a) {
      if (shape === 'circle') {
        trySet('area', `pi*(${a})^2`);
      } else if (shape === 'semicircle') {
        trySet('area', `(pi*(${a})^2)/2`);
      } else if (shape === 'quarter_circle') {
        trySet('area', `(pi*(${a})^2)/4`);
      } else if (shape === 'rectangle' && b) {
        trySet('area', `(${a})*(${b})`);
      } else if (shape === 'right_triangle' && b) {
        trySet('area', `((${a})*(${b}))/2`);
      } else if (shape === 'annulus' && b) {
        trySet('area', `pi*((${a})^2 - (${b})^2)`);
      }
    }
  }

  // --- ELECTRICAL & ELECTRONICS ---
  if (toolId === 'ac_dc' && modeId === 'sinusoid_rms') {
    const vU = formState.voltageUnit || 'V';
    const fU = formState.freqUnit || 'Hz';
    const tU = formState.timeUnit || 's';
    const amp = getSymInUnit('amplitudeVal', vU, vU);
    if (amp) {
      if (formState.ampSource === 'peak') {
        trySet('vp', amp);
        trySet('vrms', `(${amp})/sqrt(2)`);
        trySet('vpp', `2*(${amp})`);
        trySet('vavg', `2*(${amp})/pi`);
      } else if (formState.ampSource === 'rms') {
        trySet('vrms', amp);
        trySet('vp', `(${amp})*sqrt(2)`);
        trySet('vpp', `2*(${amp})*sqrt(2)`);
        trySet('vavg', `2*(${amp})*sqrt(2)/pi`);
      } else {
        trySet('vpp', amp);
        trySet('vp', `(${amp})/2`);
        trySet('vrms', `(${amp})/(2*sqrt(2))`);
        trySet('vavg', `(${amp})/pi`);
      }
    }
    const fHz =
      formState.freqOrPeriodKind === 'freq'
        ? getSymInUnit('frequency', fU, 'Hz')
        : (() => {
            const pS = getSymInUnit('period', tU, 's');
            return pS ? `1/(${pS})` : null;
          })();
    if (fHz) {
      trySet('omega', `2*pi*(${fHz})`);
      trySet('period', `1000/(${fHz})`);
      const fConv = convertSymbolicExpressionUnit(fHz, 'Hz', fU);
      if (fConv.ok) trySet('freq', fConv.symbolic);
    }
  }

  if (toolId === 'ohms_law') {
    const vSI = getSymInUnit('voltage', formState.voltageUnit || 'V', 'V');
    const iSI = getSymInUnit('current', formState.currentUnit || 'A', 'A');
    const rSI = getSymInUnit('resistance', formState.resistanceUnit || 'Ω', 'Ω');
    if (vSI && iSI && modeId === 'find_resistance') {
      const rConv = convertSymbolicExpressionUnit(`(${vSI})/(${iSI})`, 'Ω', formState.resistanceUnit || 'Ω');
      if (rConv.ok) trySet('resistance', rConv.symbolic);
    }
    if (iSI && rSI && modeId === 'find_voltage') {
      const vConv = convertSymbolicExpressionUnit(`(${iSI})*(${rSI})`, 'V', formState.voltageUnit || 'V');
      if (vConv.ok) trySet('voltage', vConv.symbolic);
    }
  }

  if (toolId === 'impedance') {
    const fHz = getSymInUnit('frequency', formState.freqUnit || 'Hz', 'Hz');
    if (fHz) {
      trySet('omega', `2*pi*(${fHz})`);
      const lH = getSymInUnit('inductance', formState.inductanceUnit || 'mH', 'H');
      if (lH) trySet('xl', `2*pi*(${fHz})*(${lH})`);
      const cF = getSymInUnit('capacitance', formState.capacitanceUnit || 'μF', 'F');
      if (cF) trySet('xc', `1/(2*pi*(${fHz})*(${cF}))`);
    }
  }

  // --- MACHINE DESIGN ---
  if (toolId === 'shaft_design' && modeId === 'stress_twist') {
    const dU = formState.diamUnit || 'mm';
    const dO = getSymInUnit('outerDia', dU, 'm');
    const dI = getSymInUnit('innerDia', dU, 'm') || '0';
    if (dO) {
      // Polar moment J in cm^4: (pi/32)*(Do^4 - Di^4) * 1e8
      trySet('J', `(pi/32)*((${dO})^4 - (${dI})^4)*100000000`);
    }
  }

  // --- THERMODYNAMICS & CHEMICAL ---
  if (toolId === 'thermo_cycles' && modeId === 'carnot') {
    const tU = formState.tempUnit || 'K';
    const tH = getSymInUnit('tHot', tU, 'K');
    const tC = getSymInUnit('tCold', tU, 'K');
    if (tH && tC) {
      trySet('eta', `(1 - (${tC})/(${tH}))*100`);
      trySet('eff', `(1 - (${tC})/(${tH}))*100`);
    }
  }

  if (toolId === 'dilution') {
    const c1 = getFieldSymbolicExpr(toolId, modeId, 'c1', formState, symbolicDrafts)?.symExpr;
    const v1 = getFieldSymbolicExpr(toolId, modeId, 'v1', formState, symbolicDrafts)?.symExpr;
    const c2 = getFieldSymbolicExpr(toolId, modeId, 'c2', formState, symbolicDrafts)?.symExpr;
    const v2 = getFieldSymbolicExpr(toolId, modeId, 'v2', formState, symbolicDrafts)?.symExpr;
    if (c1 && v1 && c2) trySet('v2', `((${c1})*(${v1}))/(${c2})`);
    if (c1 && v1 && v2) trySet('c2', `((${c1})*(${v1}))/(${v2})`);
  }

  if (toolId === 'reaction_kinetics') {
    const k = getFieldSymbolicExpr(toolId, modeId, 'kRate', formState, symbolicDrafts)?.symExpr;
    if (k && modeId === 'first_order') {
      trySet('half_life', `ln(2)/(${k})`);
      trySet('t_half', `ln(2)/(${k})`);
    }
  }

  return overrides;
}

/**
 * Enrich any EngineeringCalculationResult from ALL 5 disciplines with:
 * - Preserved `inputQuantities` (symbolic + numeric + unit + exact)
 * - Dual symbolic + numeric metadata on `primaryMetric` and every `secondaryMetric`
 */
export function enrichEngineeringResultWithSymbolics(
  toolId: EngineeringToolId,
  modeId: string,
  formState: AnyToolFormState,
  symbolicDrafts: Record<string, string> = {},
  result: EngineeringCalculationResult
): EngineeringCalculationResult {
  const inputQuantities = buildInputQuantities(toolId, modeId, formState, symbolicDrafts);
  const overrides = computeSharedSymbolicOverrides(toolId, modeId, formState, symbolicDrafts, result);

  const primaryMetric = attachSymbolicToMetric(
    result.primaryMetric,
    overrides[result.primaryMetric.id] || null
  );

  const secondaryMetrics = result.secondaryMetrics.map((m) =>
    attachSymbolicToMetric(m, overrides[m.id] || null)
  );

  return {
    ...result,
    primaryMetric,
    secondaryMetrics,
    inputQuantities,
  };
}
