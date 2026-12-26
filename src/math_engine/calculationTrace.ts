import { toLatexSafe, toMathDisplay } from './normalizer';
import {
  CalculationTrace,
  MathResult,
  StepItem,
  TraceStep,
} from './types';

function inferProblemUnderstanding(result: MathResult): string {
  const pt = result.problem_type || '';
  const op = result.selected_operation || 'auto';
  const expr = result.display_expression || result.original_expression;

  if (pt === 'equation' || pt === 'quadratic') {
    return `Find the value(s) of the unknown variable that satisfy the equation ${expr}.`;
  }
  if (pt === 'system' || pt === 'linear_system') {
    return `Solve the coupled system of equations simultaneously to determine values satisfying every equation.`;
  }
  if (pt === 'inequality') {
    return `Determine the set of real values for which the inequality ${expr} holds true.`;
  }
  if (op === 'derivative' || pt === 'derivative') {
    return `Compute the instantaneous rate of change (derivative) of ${expr}.`;
  }
  if (op === 'second_derivative') {
    return `Compute the second derivative to study curvature and concavity of ${expr}.`;
  }
  if (op === 'integral' || pt === 'integral') {
    return `Evaluate the antiderivative or accumulated signed area for ${expr}.`;
  }
  if (pt === 'limit') {
    return `Determine the value approached by the expression as the variable approaches the target point (or ±∞).`;
  }
  if (pt === 'series' || /Sum\s*\(|Product\s*\(/i.test(result.original_expression)) {
    return `Evaluate the finite or infinite series/product and classify convergence behavior where applicable.`;
  }
  if (pt === 'number_theory' || /prime|gcd|lcm|totient|mod|diophantine|crt/i.test(result.original_expression)) {
    return `Perform exact integer/modular number-theory analysis on ${expr}.`;
  }
  if (pt === 'discrete_math' || /truthTable|tautology|contradiction|recurrence|powerset/i.test(result.original_expression)) {
    return `Evaluate the discrete mathematics, propositional logic, or recurrence problem ${expr}.`;
  }
  if (pt === 'graph_theory' || /dijkstra|kruskal|prim|bfs|dfs|bellman|toposort|bipartite/i.test(result.original_expression)) {
    return `Analyze the discrete graph structure and compute the requested path, spanning tree, or property.`;
  }
  if (pt === 'transform' || /Laplace|Fourier|laplacian/i.test(result.original_expression)) {
    return `Apply the requested integral or differential operator transform to ${expr}.`;
  }
  if (pt === 'matrix' || pt === 'vector') {
    return `Perform linear algebra operations on the given matrix or vector expression ${expr}.`;
  }
  if (pt === 'statistics') {
    return `Compute the requested descriptive statistic, distribution probability, regression, or hypothesis test.`;
  }
  if (pt === 'unit' || result.unit_info) {
    return `Evaluate the physical quantity while preserving dimensional consistency and unit conversions.`;
  }
  return `Analyze and compute ${expr} using ${result.problem_type_label.toLowerCase()}.`;
}

function inferRequiredResult(result: MathResult): string {
  const op = result.selected_operation || 'auto';
  if (op === 'factor') return 'Factored form';
  if (op === 'expand') return 'Expanded polynomial or expression';
  if (op === 'simplify') return 'Simplified canonical form';
  if (op === 'derivative') return 'First derivative f′(x)';
  if (op === 'second_derivative') return 'Second derivative f″(x)';
  if (op === 'integral') return 'Antiderivative or definite integral value';
  if (op === 'roots') return 'All real/symbolic roots (zeros)';
  if (op === 'domain') return 'Domain and range description';
  if (op === 'extrema') return 'Stationary and extremal points';
  if (op === 'taylor') return 'Taylor polynomial expansion';
  if (result.unit_info) return `Result in ${result.unit_info.selectedUnit} (${result.unit_info.dimensionLabel})`;
  return result.problem_type_label || 'Computed result';
}

function extractVariables(expr: string): string[] {
  const cleaned = expr
    .replace(/\b(sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|sqrt|nthroot|ln|log|exp|abs|floor|ceil|Sum|Product|Limit|Laplace|InverseLaplace|Fourier|InverseFourier|diff|integrate|factor|expand|simplify|solve|gcd|lcm|mod|modinverse|modpow|isprime|primes|nthprime|primecount|primefactor|totient|mobius|crt|diophantine|truthTable|tautology|contradiction|equivalent|implies|recurrence|sequence|dijkstra|bellmanford|kruskal|prim|bfs|dfs|toposort|det|inv|rank|eigenvals|eigenvecs|grad|divergence|curl|laplacian|jacobian|hessian|domain|range|extrema|inflection|asymptotes|continuity|analyze|AND|OR|NOT|XOR|NAND|NOR|left|right|oo|inf|pi|NaN|true|false)\b/gi, ' ');
  const matches = cleaned.match(/\b[a-zA-Zθ]\b/g) || [];
  const skip = new Set(['e', 'i', 'd']);
  return Array.from(new Set(matches.filter((m) => !skip.has(m)))).slice(0, 8);
}

function inferStepRationale(step: StepItem, idx: number, _total: number): string {
  const r = (step.rule || '').toLowerCase();
  const t = (step.title || '').toLowerCase();
  if (idx === 0 && /identify|parse|input|setup|given/.test(t)) {
    return 'Establishing the exact form and parameters ensures the right mathematical theorem is applied.';
  }
  if (/l['’]h[oô]pital/.test(r) || /l['’]h[oô]pital/.test(t)) {
    return 'Direct substitution gives an indeterminate form (0/0 or ∞/∞), so differentiating numerator and denominator resolves the limit.';
  }
  if (/rationaliz/.test(r) || /conjugate/.test(t)) {
    return 'Multiplying by the conjugate eliminates the indeterminate ∞ − ∞ difference of radicals.';
  }
  if (/chain rule/.test(r) || /chain rule/.test(t)) {
    return 'For composite functions f(g(x)), multiply the outer derivative evaluated at g(x) by the inner derivative g′(x).';
  }
  if (/product rule/.test(r) || /product rule/.test(t)) {
    return 'For a product u·v, differentiate each factor in turn: (uv)′ = u′v + uv′.';
  }
  if (/integration by parts/.test(r) || /integration by parts/.test(t)) {
    return 'Rewriting ∫u dv as uv − ∫v du trades a harder integral for a simpler one.';
  }
  if (/logarithmic derivative/.test(r)) {
    return 'The natural logarithm grows inversely proportional to x, so d/dx[ln(x)] = 1/x for x > 0.';
  }
  if (/binomial/.test(r) || /binomial/.test(t)) {
    return 'Counts the C(n, k) distinct success sequences multiplied by their joint probability pᵏ(1 − p)ⁿ⁻ᵏ.';
  }
  if (/laplace/.test(r) || /laplace/.test(t)) {
    return 'Applies the standard Laplace transform pair L{f(t)} = ∫₀^∞ e^(−st) f(t) dt and linearity.';
  }
  if (/singularity|improper integral/.test(r)) {
    return 'A definite integral across an interior non-integrable pole must be split; both one-sided limits must converge separately.';
  }
  if (/power rule/.test(r)) {
    return 'Each power term differentiates or integrates independently by linearity.';
  }
  if (/quadratic/.test(r)) {
    return 'The quadratic formula guarantees exact roots for any second-degree polynomial ax² + bx + c = 0.';
  }
  if (/p-series|basel|geometric|ratio|root|alternating|integral|mittag-leffler|hyperbolic/.test(r)) {
    return 'Standard convergence tests or exact series identities determine whether the infinite sum settles to a finite value.';
  }
  if (/prime|fundamental theorem/.test(r)) {
    return 'Every integer greater than 1 has a unique decomposition into prime factors.';
  }
  if (/edge relaxation|dijkstra|backtrack/.test(r)) {
    return 'Relaxing outgoing edges from the closest unsettled vertex guarantees shortest paths when weights are non-negative.';
  }
  if (/logic|truth/.test(r)) {
    return 'Evaluating every Boolean assignment determines whether the formula is a tautology, contradiction, or contingency.';
  }
  if (/rk4|newton|bisection|secant|simpson|numeric/.test(r)) {
    return 'When a closed-form expression is unavailable or iterative estimation is requested, this numerical method converges within the configured tolerance (subject to step-size stability).';
  }
  return '';
}

function inferGraphInterpretation(result: MathResult): string | undefined {
  const g = result.graph;
  if (!g) return undefined;
  if (g.kind === 'function2d' || g.kind === 'multi2d') {
    const kp = g.keyPoints?.length || 0;
    return kp > 0
      ? `The 2D Cartesian plot shows the curve along with ${kp} highlighted key feature${kp === 1 ? '' : 's'} (roots, intercepts, or extrema). Open View in Graph for global domain analysis, tangents, and measurements.`
      : 'Open View in Graph to inspect roots, intercepts, extrema, concavity, asymptotes, tangents, and measurements interactively.';
  }
  if (g.kind === 'sequence') {
    return 'The plot visualizes individual terms or partial sums Sₙ so you can observe convergence, oscillation, or divergence visually.';
  }
  if (g.kind === 'parametric') {
    return 'The parametric curve traces (x(t), y(t)) across the parameter domain.';
  }
  if (g.kind === 'polar') {
    return 'The polar plot maps radius r(θ) as a function of angle θ around the origin.';
  }
  if (g.kind === 'surface3d') {
    return 'The 3D surface shows z = f(x, y); drag to orbit and inspect saddles, peaks, and level contours.';
  }
  if (g.kind === 'vector2d' || g.kind === 'vector3d') {
    return 'Vectors are rendered from the origin showing direction, magnitude, and geometric relationships.';
  }
  if (g.kind === 'statistics') {
    return 'The statistical plot visualizes the data distribution, regression fit, or probability region.';
  }
  if (g.kind === 'inequality2d') {
    return 'The shaded region represents all (x, y) points satisfying the inequality constraint.';
  }
  return 'Interactive visualization is available inside the Graph viewer.';
}

/**
 * Builds a structured CalculationTrace directly from a real engine MathResult.
 * Never fabricates steps for failed computations.
 */
export function buildCalculationTraceFromResult(result: MathResult): CalculationTrace {
  const isNumeric = result.result_kind === 'approximate' ||
    /RK4|Newton|Bisection|Secant|Simpson|Numerical/i.test(result.steps.map((s) => `${s.title} ${s.rule}`).join(' '));

  const variables = extractVariables(result.normalized_expression || result.original_expression);
  const hasRealSteps = Array.isArray(result.steps) && result.steps.length > 0;

  const rawCommandRe = /\b(dblint|tplint|lineint|surfint|nthderiv|Derivative|Integral|Limit|Sum|Product|grad|divergence|curl|laplacian|Laplace|InverseLaplace|Fourier|InverseFourier)\s*\(/i;

  const traceSteps: TraceStep[] = result.steps.map((st, idx) => {
    const rationale = inferStepRationale(st, idx, result.steps.length);
    const shouldRecomputeLatex = !st.latex || rawCommandRe.test(st.latex);
    const stepLatex = st.expression
      ? shouldRecomputeLatex
        ? toLatexSafe(st.expression)
        : st.latex
      : st.latex || '';
    return {
      step: st.step,
      title: toMathDisplay(st.title),
      rule: st.rule ? toMathDisplay(st.rule) : undefined,
      operation: st.rule ? toMathDisplay(st.rule) : undefined,
      explanation: st.explanation ? toMathDisplay(st.explanation) : '',
      rationale: rationale || undefined,
      expression: st.expression ? toMathDisplay(st.expression) : '',
      latex: stepLatex,
      result: idx === result.steps.length - 1 ? result.final_display : undefined,
      unit: result.unit_info?.selectedUnit,
      isApproximate: isNumeric && idx === result.steps.length - 1,
    };
  });

  const selectedMethod =
    result.steps.find((s) => s.rule)?.rule ||
    (isNumeric ? 'Numerical Approximation' : 'Exact Symbolic / Algorithmic Evaluation');

  const appliedRules = Array.from(
    new Set(result.steps.map((s) => s.rule).filter(Boolean).map((r) => toMathDisplay(r)))
  );

  const assumptions: string[] = [];
  const limitations: string[] = [];

  if (result.unit_info) {
    assumptions.push(`Dimensional family: ${result.unit_info.dimensionLabel}.`);
  }
  if (/ln|log/.test(result.original_expression)) {
    assumptions.push('Logarithm arguments are restricted to strictly positive real values (unless complex mode applies).');
  }
  if (isNumeric) {
    limitations.push('Numerical result is an approximation and does not constitute a symbolic proof.');
  }
  if (!hasRealSteps) {
    limitations.push('This engine operation produced a direct answer without intermediate algebraic steps.');
  }

  const displayInput = toMathDisplay(result.display_expression || result.original_expression);

  return {
    originalExpression: result.original_expression,
    normalizedExpression: result.normalized_expression,
    problemUnderstanding: toMathDisplay(inferProblemUnderstanding(result)),
    givenInformation: variables.length > 0 ? [`Variables: ${variables.join(', ')}`, `Input: ${displayInput}`] : [`Input: ${displayInput}`],
    requiredResult: inferRequiredResult(result),
    selectedMethod: toMathDisplay(selectedMethod),
    inputVariables: variables,
    assumptions,
    steps: traceSteps,
    appliedRules,
    intermediateExpressions: traceSteps.slice(0, -1).map((s) => s.expression).filter(Boolean),
    intermediateValues: [],
    units: result.unit_info?.selectedUnit,
    exactResult: result.is_exact ? result.final_display : undefined,
    approximateResult: result.approximate_answer || result.decimal_answer,
    isApproximate: !result.is_exact,
    verification: result.verification ? toMathDisplay(result.verification) : undefined,
    graphicalInterpretation: inferGraphInterpretation(result),
    hasGraphRef: Boolean(result.graph),
    warnings: result.warnings || [],
    limitations,
  };
}
