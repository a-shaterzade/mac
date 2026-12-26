import { evaluate } from 'mathjs';
import {
  evalExactSpecialFunction,
  polishSymbolicDisplay,
  recognizeExactSymbolic,
} from '../../math_engine/symbolicFormat';
import {
  describeDimensionName,
  dimsEqual,
  formatUnitPretty,
  parseUnitSpec,
} from '../../math_engine/units';
import { SharedEngineeringVariable } from './types';
import { fmtEng, fromSI, toSI } from './unitBridge';

export interface SymbolicInputResult {
  ok: boolean;
  isEmpty?: boolean;
  isSymbolic: boolean;
  numericValue?: number;
  convertedValue?: number;
  symbolicRaw: string;
  detectedUnit?: string;
  exactDisplay?: string;
  approxDisplay?: string;
  convertedNote?: string;
  error?: string;
}

const RESERVED_IDENTIFIERS = new Set([
  'pi',
  'e',
  'phi',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sinh',
  'cosh',
  'tanh',
  'sqrt',
  'cbrt',
  'ln',
  'log',
  'log10',
  'exp',
  'abs',
  'deg',
  'rad',
  'inf',
  'infinity',
  'i',
  'theta',
  'alpha',
  'beta',
  'omega',
  'delta',
  'Delta',
]);

const UNIT_ALIASES: Record<string, string> = {
  '°': 'deg',
  degrees: 'deg',
  degree: 'deg',
  radians: 'rad',
  radian: 'rad',
  ohm: 'Ω',
  ohms: 'Ω',
  kohm: 'kΩ',
  kohms: 'kΩ',
  Mohm: 'MΩ',
  Mohms: 'MΩ',
  uF: 'μF',
  uH: 'μH',
  uA: 'μA',
  uV: 'μV',
  um: 'μm',
  sec: 's',
  secs: 's',
  hr: 'h',
  hrs: 'h',
  mins: 'min',
  degC: '°C',
  degF: '°F',
  '℃': '°C',
  '℉': '°F',
  'm²': 'm^2',
  'cm²': 'cm^2',
  'mm²': 'mm^2',
  'in²': 'in^2',
  'ft²': 'ft^2',
  'm³': 'm^3',
  'cm³': 'cm^3',
  'mm³': 'mm^3',
  'N·m': 'N*m',
  'kN·m': 'kN*m',
  'lbf·ft': 'lbf*ft',
  'kg·m/s': 'kg*m/s',
  'Pa·s': 'Pa*s',
  'mPa·s': 'mPa*s',
  'm/s²': 'm/s^2',
  'rad/s²': 'rad/s^2',
  'ft/s²': 'ft/s^2',
};

const PLAIN_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

export function isPlainNumericLiteral(raw: string): boolean {
  return PLAIN_NUMBER_RE.test(raw.trim());
}

/**
 * Normalize Unicode math notation into a safe mathjs-compatible expression string.
 */
export function normalizeSymbolicExpression(raw: string): string {
  let s = raw.trim();

  // Basic Unicode operators & constants
  s = s
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[×·⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/φ/g, 'phi')
    .replace(/∞/g, 'Infinity')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁴/g, '^4')
    .replace(/θ/g, 'theta')
    .replace(/α/g, 'alpha')
    .replace(/β/g, 'beta')
    .replace(/ω/g, 'omega')
    .replace(/Δ/g, 'Delta');

  // Degree notation inside expressions (e.g. cos(30 deg), sin(45°)) -> radians
  s = s.replace(/(\d+(?:\.\d+)?|\bpi\b|\))\s*(?:°|deg\b)/gi, '($1 * pi / 180)');
  // Explicit rad notation inside expressions (e.g. sin(pi/6 rad)) -> drop marker
  s = s.replace(/(\d+(?:\.\d+)?|\bpi\b|\))\s*rad\b/gi, '($1)');

  // Unicode radical signs: √(...) or √number / √pi / √e / √phi
  s = s.replace(/∛\s*\(/g, 'cbrt(');
  s = s.replace(/∛\s*([0-9]+(?:\.[0-9]+)?|pi|phi|e|[a-zA-Z_]\w*)/g, 'cbrt($1)');
  s = s.replace(/√\s*\(/g, 'sqrt(');
  s = s.replace(/√\s*([0-9]+(?:\.[0-9]+)?|pi|phi|e|[a-zA-Z_]\w*)/g, 'sqrt($1)');

  // Implicit multiplication (e.g. 2pi, 2sqrt(3), 3(4+1), )sqrt(2), )( )
  s = s.replace(/(\d)\s*(pi|phi|sqrt|cbrt|sin|cos|tan|asin|acos|atan|ln|log|exp|abs|\()/gi, '$1*$2');
  s = s.replace(/(\))\s*(\d|pi|phi|sqrt|cbrt|sin|cos|tan|asin|acos|atan|ln|log|exp|abs|\()/gi, '$1*$2');
  s = s.replace(/\b(pi|phi)\s*(\(|sqrt|cbrt|sin|cos|tan|asin|acos|atan|ln|log|exp|abs)/gi, '$1*$2');

  return s;
}

function normalizeUnitToken(token: string, targetUnit?: string): string {
  const t = token.trim();
  if (UNIT_ALIASES[t]) return UNIT_ALIASES[t];
  if (targetUnit && ['°C', '°F', 'K'].includes(targetUnit)) {
    if (t === 'C' || t === 'c') return '°C';
    if (t === 'F' || t === 'f') return '°F';
    if (t === 'k') return 'K';
  }
  return t;
}

function tryParseUnit(token: string, targetUnit?: string) {
  const normalized = normalizeUnitToken(token, targetUnit);
  if (!normalized) return null;
  // Reject bare math constants/functions masquerading as units
  if (
    ['pi', 'e', 'phi', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'ln', 'log', 'exp', 'abs', 'sqrt', 'cbrt', 'Infinity'].includes(
      normalized
    )
  ) {
    return null;
  }
  try {
    const spec = parseUnitSpec(normalized);
    return { normalized, spec };
  } catch {
    return null;
  }
}

/**
 * Split an optional trailing unit off the input, e.g.:
 *   "pi/3 rad"      -> { expr: "pi/3", unit: "rad" }
 *   "sqrt(2) m"     -> { expr: "sqrt(2)", unit: "m" }
 *   "2*pi rad/s"    -> { expr: "2*pi", unit: "rad/s" }
 *   "100 °C"        -> { expr: "100", unit: "°C" }
 *   "25C"           -> { expr: "25", unit: "°C" } (when target is temp)
 *   "cos(30 deg)"   -> { expr: "cos(30 deg)", unit: undefined }
 *   "30°"           -> { expr: "30", unit: "deg" }
 */
function splitTrailingUnit(
  raw: string,
  targetUnit?: string
): { expr: string; unit?: string; unitSpec?: ReturnType<typeof parseUnitSpec> } {
  const trimmed = raw.trim();
  if (!trimmed) return { expr: '' };

  // Case 1: trailing whitespace-separated unit token (e.g. "sqrt(2) m", "pi/3 rad", "20 °C", "2*pi rad/s")
  const wsMatch = trimmed.match(/^(.*\S)\s+([°℃℉μΩA-Za-z][°℃℉μΩA-Za-z0-9/*^·().-]*)$/);
  if (wsMatch) {
    const [, prefix, candidateUnit] = wsMatch;
    // Ignore balanced parens ending or operator ending that isn't a standalone unit
    const parsedUnit = tryParseUnit(candidateUnit, targetUnit);
    if (parsedUnit && !/[+\-*/^(]$/.test(prefix.trim())) {
      return {
        expr: prefix.trim(),
        unit: parsedUnit.normalized,
        unitSpec: parsedUnit.spec,
      };
    }
  }

  // Case 2: attached trailing °C / °F / ℃ / ℉ / ° (outside parentheses)
  const tempSuffixMatch = trimmed.match(/^(.*\S)\s*(°C|°F|℃|℉|degC|degF)$/);
  if (tempSuffixMatch) {
    const [, prefix, suf] = tempSuffixMatch;
    const parsed = tryParseUnit(suf, targetUnit);
    if (parsed) {
      return { expr: prefix.trim(), unit: parsed.normalized, unitSpec: parsed.spec };
    }
  }

  const bareDegMatch = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+|[)\wπ]+))\s*°$/);
  if (bareDegMatch && !/[a-zA-Z]\([^)]*$/.test(trimmed)) {
    const parsed = tryParseUnit('deg', targetUnit);
    if (parsed) {
      return { expr: bareDegMatch[1].trim(), unit: parsed.normalized, unitSpec: parsed.spec };
    }
  }

  // Case 3: compact number+unit like "12mm", "25C", "50kN", "30deg" (only when prefix is numeric or ends with `)`)
  const compactMatch = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(mm|cm|km|m|in|ft|kg|g|mg|ton|lb|kN|MN|mN|N|lbf|kgf|Pa|kPa|MPa|GPa|bar|psi|atm|deg|rad|rpm|Hz|kHz|MHz|kW|MW|mW|W|hp|kJ|J|V|mV|kV|A|mA|kA|Ω|kΩ|MΩ|ohm|ohms|μF|uF|nF|pF|mF|F|μH|uH|mH|H|ms|min|s|h|K|C|F)$/);
  if (compactMatch) {
    const [, numPart, unitPart] = compactMatch;
    // Do NOT split "e" or single-letter "C"/"F" unless target is temperature (avoid breaking hex/capacitance/variables)
    const isTempTarget = !!targetUnit && ['°C', '°F', 'K'].includes(targetUnit);
    if ((unitPart === 'C' || unitPart === 'F') && !isTempTarget) {
      return { expr: trimmed };
    }
    const parsed = tryParseUnit(unitPart, targetUnit);
    if (parsed) {
      return { expr: numPart, unit: parsed.normalized, unitSpec: parsed.spec };
    }
  }

  return { expr: trimmed };
}

function buildVariableScope(sharedVariables: SharedEngineeringVariable[]): Record<string, number> {
  const scope: Record<string, number> = {};
  for (const v of sharedVariables) {
    if (!Number.isFinite(v.value)) continue;
    const cleanName = v.name.trim().replace(/\s+/g, '_');
    if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(cleanName) && !RESERVED_IDENTIFIERS.has(cleanName)) {
      scope[cleanName] = v.value;
    }
  }
  return scope;
}

function hasBalancedParens(expr: string): boolean {
  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function evaluateNormalized(expr: string, sharedVariables: SharedEngineeringVariable[]): number {
  const varScope = buildVariableScope(sharedVariables);
  const scope: Record<string, unknown> = {
    ...varScope,
    pi: Math.PI,
    e: Math.E,
    phi: (1 + Math.sqrt(5)) / 2,
    Infinity,
    sqrt: (x: number) => Math.sqrt(x),
    cbrt: (x: number) => Math.cbrt(x),
    ln: (x: number) => Math.log(x),
    log: (x: number, base?: number) => (base === undefined ? Math.log10(x) : Math.log(x) / Math.log(base)),
    log10: (x: number) => Math.log10(x),
    exp: (x: number) => Math.exp(x),
    abs: (x: number) => Math.abs(x),
    sin: (x: number) => Math.sin(x),
    cos: (x: number) => Math.cos(x),
    tan: (x: number) => Math.tan(x),
    asin: (x: number) => Math.asin(x),
    acos: (x: number) => Math.acos(x),
    atan: (x: number) => Math.atan(x),
  };

  const out = evaluate(expr, scope);
  if (typeof out === 'number') return out;
  if (out && typeof out === 'object' && 're' in out && 'im' in out) {
    if (Math.abs((out as { im: number }).im) < 1e-12) {
      return (out as { re: number }).re;
    }
    throw new Error('Result is complex; engineering fields require a real number.');
  }
  if (out && typeof out === 'object' && 'valueOf' in out) {
    const num = Number((out as { valueOf: () => unknown }).valueOf());
    if (Number.isFinite(num)) return num;
  }
  throw new Error('Expression did not evaluate to a real number.');
}

function getExactPreview(rawExpr: string, numericVal: number): string | undefined {
  const cleaned = rawExpr.trim();
  if (!cleaned || isPlainNumericLiteral(cleaned)) return undefined;

  const special = evalExactSpecialFunction(normalizeForSpecial(cleaned), 'radians');
  if (special) return polishSymbolicDisplay(special.display);

  const recognized = recognizeExactSymbolic(numericVal, {
    tol: 1e-12,
    allowFractions: true,
    allowRadicals: true,
    allowPi: true,
    allowE: true,
    rawInput: cleaned,
  });
  if (recognized) return polishSymbolicDisplay(recognized.display);
  return undefined;
}

function normalizeForSpecial(raw: string): string {
  return raw
    .trim()
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[×·⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/π/g, 'pi')
    .replace(/φ/g, 'phi')
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*([0-9]+)/g, 'sqrt($1)')
    .replace(/∛\s*\(/g, 'cbrt(')
    .replace(/∛\s*([0-9]+)/g, 'cbrt($1)');
}

/**
 * Check if a raw field text looks like a symbolic expression or contains inline units.
 */
export function isSymbolicFieldInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return !isPlainNumericLiteral(trimmed);
}

/**
 * Parse, validate, evaluate, and unit-convert an Engineering Studio input field.
 * Preserves affine temperature conversions (°C, °F, K) via `toSI` / `fromSI`.
 */
export function parseEngineeringSymbolicInput(
  raw: string,
  options?: {
    targetUnit?: string;
    sharedVariables?: SharedEngineeringVariable[];
    fieldLabel?: string;
  }
): SymbolicInputResult {
  const trimmed = raw.trim();
  const targetUnit = options?.targetUnit?.trim() || '';
  const sharedVariables = options?.sharedVariables || [];

  if (!trimmed) {
    return { ok: true, isEmpty: true, isSymbolic: false, symbolicRaw: '' };
  }

  // Fast path: plain numeric literal
  if (isPlainNumericLiteral(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      return {
        ok: false,
        isSymbolic: false,
        symbolicRaw: trimmed,
        error: 'Value must be a valid finite number.',
      };
    }
    return {
      ok: true,
      isSymbolic: false,
      numericValue: num,
      convertedValue: num,
      symbolicRaw: trimmed,
      approxDisplay: fmtEng(num, 6),
    };
  }

  // Check if field label indicates angle when targetUnit is omitted (e.g., "Angle θ (deg)" or "Phase (rad)")
  let inferredTargetUnit = targetUnit;
  if (!inferredTargetUnit && options?.fieldLabel) {
    if (/\(\s*deg\s*\)/i.test(options.fieldLabel)) inferredTargetUnit = 'deg';
    else if (/\(\s*rad\s*\)/i.test(options.fieldLabel)) inferredTargetUnit = 'rad';
  }

  const { expr: exprPart, unit: detectedUnit, unitSpec: detectedSpec } = splitTrailingUnit(
    trimmed,
    inferredTargetUnit
  );

  if (!exprPart) {
    return {
      ok: false,
      isSymbolic: true,
      symbolicRaw: trimmed,
      error: 'Enter a numeric value or symbolic expression before the unit.',
    };
  }

  if (!hasBalancedParens(exprPart)) {
    return {
      ok: false,
      isSymbolic: true,
      symbolicRaw: trimmed,
      error: 'Unmatched parentheses in expression.',
    };
  }

  const normalized = normalizeSymbolicExpression(exprPart);
  let evaluated: number;
  try {
    evaluated = evaluateNormalized(normalized, sharedVariables);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid symbolic expression.';
    // Friendlier message for unknown unit/variable
    if (/Undefined symbol\s+(\w+)/i.test(msg)) {
      const sym = msg.match(/Undefined symbol\s+(\w+)/i)?.[1];
      return {
        ok: false,
        isSymbolic: true,
        symbolicRaw: trimmed,
        error: `Unknown symbol or unit "${sym}".`,
      };
    }
    return {
      ok: false,
      isSymbolic: true,
      symbolicRaw: trimmed,
      error: msg,
    };
  }

  if (!Number.isFinite(evaluated)) {
    return {
      ok: false,
      isSymbolic: true,
      symbolicRaw: trimmed,
      error: 'Expression evaluates to an undefined or infinite value.',
    };
  }

  let convertedValue = evaluated;
  let convertedNote: string | undefined;

  if (detectedUnit && detectedSpec) {
    if (inferredTargetUnit) {
      let targetSpec;
      try {
        targetSpec = parseUnitSpec(inferredTargetUnit);
      } catch {
        targetSpec = null;
      }
      if (targetSpec && !dimsEqual(detectedSpec.dim, targetSpec.dim)) {
        return {
          ok: false,
          isSymbolic: true,
          symbolicRaw: trimmed,
          detectedUnit,
          error: `Incompatible unit "${formatUnitPretty(detectedUnit)}" (${describeDimensionName(detectedSpec.dim)}) for ${formatUnitPretty(inferredTargetUnit)} (${describeDimensionName(targetSpec.dim)}).`,
        };
      }
      if (targetSpec && detectedUnit !== inferredTargetUnit) {
        // Affine temperature offset conversion (°C, °F, K) handled strictly via toSI/fromSI
        const siVal = toSI(evaluated, detectedUnit, options?.fieldLabel || 'Input');
        convertedValue = fromSI(siVal, inferredTargetUnit);
        convertedNote = `${fmtEng(convertedValue, 6)} ${formatUnitPretty(inferredTargetUnit)}`;
      } else if (detectedUnit === inferredTargetUnit) {
        convertedValue = evaluated;
      }
    } else {
      // Field has no explicit unit selector — still reject obviously incompatible physical units?
      // If user explicitly supplied a unit on a unitless-selector field, surface it cleanly.
      convertedNote = `${fmtEng(evaluated, 6)} ${formatUnitPretty(detectedUnit)}`;
    }
  }

  const exactDisplay = getExactPreview(exprPart, evaluated);

  return {
    ok: true,
    isSymbolic: true,
    numericValue: evaluated,
    convertedValue,
    symbolicRaw: trimmed,
    detectedUnit,
    exactDisplay,
    approxDisplay: fmtEng(evaluated, 6),
    convertedNote,
  };
}
