import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLimitCall, solveLimitDetailed } from './limitSolver';
import { solveProblem } from './solver';

function evalLimit(input: string) {
  const res = solveProblem(input, 'auto', { answerMode: 'exact' });
  const parsed = parseLimitCall(res.normalized_expression);
  assert.ok(parsed, `Should parse limit expression: ${input}`);
  const detail = solveLimitDetailed(parsed);
  return { res, detail };
}

test('balanced-paren parser handles nested parens, oo, infinity, ∞, and one-sided directions', () => {
  const p1 = parseLimitCall('Limit(sqrt((x)^2+x)-x, x, oo)');
  assert.ok(p1);
  assert.equal(p1.targetKind, 'posInf');
  assert.equal(p1.variable, 'x');

  const p2 = parseLimitCall('Limit(((x)^2+1)/(3*(x)^2-2), x, infinity)');
  assert.ok(p2);
  assert.equal(p2.targetKind, 'posInf');

  const p3 = parseLimitCall('Limit(1/x, x, 0, left)');
  assert.ok(p3);
  assert.equal(p3.targetKind, 'finite');
  assert.equal(p3.direction, 'left');

  const p4 = parseLimitCall('Limit(1/x, x, 0+)');
  assert.ok(p4);
  assert.equal(p4.targetKind, 'finite');
  assert.equal(p4.targetValue, 0);
  assert.equal(p4.direction, 'right');

  const p5 = parseLimitCall('Limit(sqrt(x), x, -∞)');
  assert.ok(p5);
  assert.equal(p5.targetKind, 'negInf');
});

test('∞ − ∞ conjugate rationalization: exact 1/2 and +∞ sign check', () => {
  const { res: r1, detail: d1 } = evalLimit('Limit(sqrt((x)^2+x)-x, x, oo)');
  assert.equal(r1.final_display, '1/2');
  assert.equal(d1.indeterminateForm, '∞-∞');
  assert.equal(d1.solvingMethod, 'Conjugate Rationalization');
  assert.equal(d1.proofStatus, 'exact_analytical');
  assert.ok(d1.numericalVerification.passed);
  assert.ok(d1.steps.some((s) => /conjugate/i.test(s.title)));

  // As x -> -oo, sqrt(x^2+x) > 0 and -x > 0, so +∞ + ∞ = +∞ (no cancellation!)
  const { res: r2, detail: d2 } = evalLimit('Limit(sqrt(x^2+x)-x, x, -oo)');
  assert.equal(r2.final_display, '+∞');
  assert.equal(d2.proofStatus, 'diverges');

  // Difference of two radicals: sqrt(x^2+3x) - sqrt(x^2+x) -> 1
  const { res: r3 } = evalLimit('Limit(sqrt(x^2+3*x)-sqrt(x^2+x), x, oo)');
  assert.equal(r3.final_display, '1');

  // 0/0 rationalization at finite point: (sqrt(x+4)-2)/x at x=0 -> 1/4
  const { res: r4, detail: d4 } = evalLimit('Limit((sqrt(x+4)-2)/x, x, 0)');
  assert.equal(r4.final_display, '1/4');
  assert.equal(d4.indeterminateForm, '0/0');
  assert.equal(d4.solvingMethod, 'Conjugate Rationalization');
});

test('∞ / ∞ polynomial degree comparison: <, =, >', () => {
  const { res: r1, detail: d1 } = evalLimit('Limit(((x)^2+1)/(3*(x)^2-2), x, oo)');
  assert.equal(r1.final_display, '1/3');
  assert.equal(r1.is_exact, true);
  assert.equal(d1.indeterminateForm, '∞/∞');
  assert.equal(d1.solvingMethod, 'Polynomial Degree Comparison');
  assert.ok(d1.numericalVerification.passed);

  // deg(N) < deg(D) -> 0
  const { res: r2 } = evalLimit('Limit((x+5)/(x^2+1), x, oo)');
  assert.equal(r2.final_display, '0');

  // deg(N) > deg(D) -> +∞ at +∞, −∞ at -∞ for odd degree diff
  const { res: r3 } = evalLimit('Limit((2*x^3+1)/(x^2-4), x, oo)');
  assert.equal(r3.final_display, '+∞');

  const { res: r4 } = evalLimit('Limit((2*x^3+1)/(x^2-4), x, -oo)');
  assert.equal(r4.final_display, '−∞');
});

test("Real L'Hôpital's Rule with actual symbolic derivatives", () => {
  const { res: r1, detail: d1 } = evalLimit('Limit((exp(x)-1)/x, x, 0)');
  assert.equal(r1.final_display, '1');
  assert.equal(d1.indeterminateForm, '0/0');
  assert.equal(d1.solvingMethod, "L'Hôpital's Rule");
  assert.ok(d1.steps.some((s) => /L'Hôpital/i.test(s.title) && /exp\(x\)|e\^x/.test(s.explanation)));
  assert.ok(d1.numericalVerification.passed);

  const { res: r2, detail: d2 } = evalLimit('Limit((exp(x)-1-x)/x^2, x, 0)');
  assert.equal(r2.final_display, '1/2');
  assert.equal(d2.proofStatus, 'exact_analytical');

  const { res: r3 } = evalLimit('Limit((sin(x)-x)/x^3, x, 0)');
  assert.equal(r3.final_display, '-1/6');
  assert.ok(r3.is_exact);

  const { res: r4 } = evalLimit('Limit(ln(x)/x, x, oo)');
  assert.equal(r4.final_display, '0');

  const { res: r5 } = evalLimit('Limit(x/exp(x), x, oo)');
  assert.equal(r5.final_display, '0');
});

test('Common factor cancellation and trigonometric fundamental limits', () => {
  const { res: r1, detail: d1 } = evalLimit('Limit((x^2-1)/(x-1), x, 1)');
  assert.equal(r1.final_display, '2');
  assert.equal(d1.indeterminateForm, '0/0');
  assert.equal(d1.solvingMethod, 'Common Factor Cancellation');

  const { res: r2 } = evalLimit('Limit((x^3-8)/(x-2), x, 2)');
  assert.equal(r2.final_display, '12');

  const { res: r3 } = evalLimit('Limit(sin(x)/x, x, 0)');
  assert.equal(r3.final_display, '1');

  const { res: r4 } = evalLimit('Limit((1-cos(x))/x^2, x, 0)');
  assert.equal(r4.final_display, '1/2');

  const { res: r5 } = evalLimit('Limit(tan(x)/x, x, 0)');
  assert.equal(r5.final_display, '1');

  const { res: r6 } = evalLimit('Limit(sin(3*x)/(2*x), x, 0)');
  assert.equal(r6.final_display, '3/2');

  const { res: r7 } = evalLimit('Limit(sin(x)/x, x, oo)');
  assert.equal(r7.final_display, '0');
});

test('0×∞, 1^∞, 0^0, ∞^0, and ∞−∞ fractions', () => {
  const { res: r1 } = evalLimit('Limit(x*ln(x), x, 0, right)');
  assert.equal(r1.final_display, '0');

  const { res: r2, detail: d2 } = evalLimit('Limit((1+1/x)^x, x, oo)');
  assert.equal(r2.final_display, 'e');
  assert.equal(d2.indeterminateForm, '1^∞');
  assert.equal(d2.solvingMethod, 'Logarithmic Transformation');

  const { res: r3 } = evalLimit('Limit((1+3/x)^(2*x), x, oo)');
  assert.equal(r3.final_display, 'e⁶');

  const { res: r4, detail: d4 } = evalLimit('Limit(x^x, x, 0, right)');
  assert.equal(r4.final_display, '1');
  assert.equal(d4.indeterminateForm, '0^0');

  const { res: r5, detail: d5 } = evalLimit('Limit(x^(1/x), x, oo)');
  assert.equal(r5.final_display, '1');
  assert.equal(d5.indeterminateForm, '∞^0');

  // Common denominator ∞−∞
  const { res: r6 } = evalLimit('Limit(1/x - 1/(x+1), x, oo)');
  assert.equal(r6.final_display, '0');
});

test('One-sided limits, DNE, Diverges, Undefined distinction', () => {
  const { res: rL, detail: dL } = evalLimit('Limit(1/x, x, 0, left)');
  assert.equal(rL.final_display, '−∞');
  assert.equal(dL.proofStatus, 'diverges');

  const { res: rR, detail: dR } = evalLimit('Limit(1/x, x, 0, right)');
  assert.equal(rR.final_display, '+∞');
  assert.equal(dR.proofStatus, 'diverges');

  const { res: rB, detail: dB } = evalLimit('Limit(1/x, x, 0)');
  assert.equal(rB.final_display, 'Does Not Exist');
  assert.equal(dB.proofStatus, 'does_not_exist');
  assert.equal(rB.is_exact, false);

  const { res: rSq, detail: dSq } = evalLimit('Limit(1/x^2, x, 0)');
  assert.equal(rSq.final_display, '+∞');
  assert.equal(dSq.proofStatus, 'diverges');

  const { res: rAbs } = evalLimit('Limit(abs(x)/x, x, 0)');
  assert.equal(rAbs.final_display, 'Does Not Exist');

  const { res: rAbsR } = evalLimit('Limit(abs(x)/x, x, 0, right)');
  assert.equal(rAbsR.final_display, '1');

  const { res: rAbsL } = evalLimit('Limit(abs(x)/x, x, 0, left)');
  assert.equal(rAbsL.final_display, '-1');

  const { res: rOsc, detail: dOsc } = evalLimit('Limit(sin(x), x, oo)');
  assert.equal(rOsc.final_display, 'Does Not Exist');
  assert.equal(dOsc.proofStatus, 'does_not_exist');

  const { res: rUndef, detail: dUndef } = evalLimit('Limit(sqrt(x), x, 0, left)');
  assert.equal(rUndef.final_display, 'Undefined');
  assert.equal(dUndef.proofStatus, 'undefined');
});

test('Taylor / Maclaurin limits and fixed solver taylor op', () => {
  const { res: r1 } = evalLimit('Limit((cos(x)-1+x^2/2)/x^4, x, 0)');
  assert.equal(r1.final_display, '1/24');

  const { res: r2 } = evalLimit('Limit((tan(x)-sin(x))/x^3, x, 0)');
  assert.equal(r2.final_display, '1/2');

  const { res: r3 } = evalLimit('Limit((ln(1+x)-x)/x^2, x, 0)');
  assert.equal(r3.final_display, '-1/2');

  const tayOp = solveProblem('sin(x)', 'taylor');
  assert.ok(tayOp.final_answer.includes('x^3'), `Expected Maclaurin series of sin(x), got: ${tayOp.final_answer}`);
});

test('Never returns raw indeterminate expressions as final answer', () => {
  const cases = [
    'Limit(sqrt((x)^2+x)-x, x, oo)',
    'Limit(((x)^2+1)/(3*(x)^2-2), x, oo)',
    'Limit((exp(x)-1)/x, x, 0)',
    'Limit(1/x, x, 0)',
    'Limit(x*ln(x), x, 0, right)',
    'Limit((1+1/x)^x, x, oo)',
    'Limit(x^x, x, 0, right)',
    'Limit(x^(1/x), x, oo)',
    'Limit(sin(x)/x, x, 0)',
    'Limit((sin(x)-x)/x^3, x, 0)',
  ];
  for (const c of cases) {
    const { res } = evalLimit(c);
    assert.ok(!/limit\s*\(/i.test(res.final_display), `Returned raw limit() for ${c}: ${res.final_display}`);
    assert.ok(!/oo|0\/0|∞\s*[−-]\s*∞|∞\s*\/\s*∞/i.test(res.final_display), `Returned indeterminate form for ${c}: ${res.final_display}`);
  }
});

test('MathEditor tree round-trip preserves (x)^2 and one-sided Limit directions', async () => {
  const { parseStringToSlot, slotToSolverExpression } = await import('../editor/tree');
  const s1 = slotToSolverExpression(parseStringToSlot('Limit(sqrt((x)^2+x)-x, x, oo)'));
  assert.equal(solveProblem(s1, 'auto', { answerMode: 'exact' }).final_display, '1/2');

  const s2 = slotToSolverExpression(parseStringToSlot('Limit(((x)^2+1)/(3*(x)^2-2), x, oo)'));
  assert.equal(solveProblem(s2, 'auto', { answerMode: 'exact' }).final_display, '1/3');

  const s3 = slotToSolverExpression(parseStringToSlot('Limit(1/x, x, 0, left)'));
  assert.equal(solveProblem(s3, 'auto', { answerMode: 'exact' }).final_display, '−∞');

  const s4 = slotToSolverExpression(parseStringToSlot('Limit(1/x, x, 0, right)'));
  assert.equal(solveProblem(s4, 'auto', { answerMode: 'exact' }).final_display, '+∞');

  const s5 = slotToSolverExpression(parseStringToSlot('(x+1)^2'));
  assert.equal(s5, '(x+1)^(2)');
});

