import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMathInput, toMathDisplay } from './normalizer';
import { buildGraphForExpression, detectProblemInfo, solveProblem } from './solver';

test('normalizer handles Unicode, LaTeX, and math display without raw * or sqrt', () => {
  const norm = normalizeMathInput('2x + \\sqrt{x^2 + 1}');
  assert.equal(norm, '2*x+sqrt((x^2+1))');

  const disp = toMathDisplay('2*x + sqrt(x^2 + 1)');
  assert.equal(disp.includes('*'), false);
  assert.equal(disp.includes('sqrt('), false);
  assert.equal(disp.includes('×'), false);
  assert.match(disp, /2x/);
  assert.match(disp, /√\(/);

  assert.equal(toMathDisplay('2*3'), '2 × 3');
  assert.equal(toMathDisplay('(x+1)*(x-1)'), '(x+1)(x-1)');
});

test('quadratic equation solver computes exact roots and vertex accurately', () => {
  const res = solveProblem('x^2 - 5x + 6 = 0', 'auto');
  assert.equal(res.problem_type, 'quadratic_equation');
  assert.match(res.final_answer, /2/);
  assert.match(res.final_answer, /3/);
  assert.ok(res.steps.length >= 2);
  assert.ok(res.concepts.length >= 1);

  const vert = solveProblem('x^2 - 5x + 6 = 0', 'vertex');
  assert.match(vert.final_display, /\(2\.5, -0\.25\)/);
});

test('radical equation rejects extraneous roots', () => {
  const res = solveProblem('sqrt(x + 2) = x', 'auto');
  assert.match(res.final_answer, /2/);
  assert.equal(/\b-1\b/.test(res.final_answer), false);
  assert.ok(res.warnings.some((w) => w.toLowerCase().includes('extraneous')));
});

test('exact rational matrix determinant, inverse, adjugate, and singular error handling', () => {
  const detRes = solveProblem('Matrix([[2, 1], [1, 3]])', 'determinant');
  assert.equal(detRes.final_answer, '5');

  const invRes = solveProblem('Matrix([[2, 1], [1, 3]])', 'inverse');
  assert.equal(invRes.final_answer, '[[3/5, -1/5], [-1/5, 2/5]]');

  const adjRes = solveProblem('Matrix([[2, 1], [1, 3]])', 'adjugate');
  assert.equal(adjRes.final_answer, '[[3, -1], [-1, 2]]');

  assert.throws(() => solveProblem('Matrix([[1, 2], [2, 4]])', 'inverse'), /singular/i);
});

test('general vector operations and dimension checks', () => {
  const auto2d = solveProblem('vec(3, 4) * vec(1, -2)', 'auto');
  assert.equal(auto2d.final_answer, '-5');

  const angle2d = solveProblem('<3, 4> × <1, -2>', 'auto');
  assert.equal(angle2d.final_answer, '-5');

  const info2d = detectProblemInfo('vec(3, 4) * vec(1, -2)');
  assert.equal(info2d.operations.some((op) => op.id === 'cross'), false);

  const info3d = detectProblemInfo('vec(1, 0, 0) * vec(0, 1, 0)');
  assert.equal(info3d.operations.some((op) => op.id === 'cross'), true);

  const dotRes = solveProblem('vec(1, 2, 3, 4) * vec(2, 0, -1, 5)', 'dot');
  assert.equal(dotRes.final_answer, '19');

  const crossRes = solveProblem('cross(vec(1, 0, 0), vec(0, 1, 0))', 'cross');
  assert.equal(crossRes.final_answer, '<0, 0, 1>');

  assert.throws(() => solveProblem('cross(vec(1, 2), vec(3, 4))', 'cross'), /3D/i);
  assert.throws(() => solveProblem('vec(1, 2) + vec(1, 2, 3)', 'add'), /dimension mismatch/i);
});

test('systems of equations, inequalities, calculus, sequences, and statistics', () => {
  const sysRes = solveProblem('2x + y = 5 ; x - y = 1', 'auto');
  assert.match(sysRes.final_answer, /x = 2/);
  assert.match(sysRes.final_answer, /y = 1/);

  const ineqRes = solveProblem('x^2 - 4 <= 0', 'auto');
  assert.equal(ineqRes.final_answer, '[-2, 2]');

  const intRes = solveProblem('Integral(x^2, (x, 0, 1))', 'auto');
  assert.equal(intRes.final_answer, '1/3');

  const seqRes = solveProblem('2, 5, 8, 11', 'auto');
  assert.ok(seqRes.concepts.some((c) => c.label.includes('Arithmetic')));

  const statRes = solveProblem('mean(2, 4, 6, 8)', 'auto');
  assert.equal(statRes.final_answer, '5');
});

test('buildGraphForExpression retains valid numeric trace data when zooming equations', () => {
  const g = buildGraphForExpression('x^2 - 5x + 6 = 0', -6, 6);
  assert.equal(g.kind, 'function2d');
  const firstTrace = g.traces[0] as { y?: Array<number | null> };
  const validYs = (firstTrace.y || []).filter((v): v is number => typeof v === 'number');
  assert.ok(validYs.length > 100);
  assert.ok(Math.max(...validYs) > 20);
});

test('computes real interval Domain & Range for rational functions like 1/(x^2-4)', () => {
  const dr = solveProblem('1/(x^2-4)', 'domain_range');
  assert.match(dr.final_display, /Domain:\s*\(-∞,\s*-2\)\s*∪\s*\(-2,\s*2\)\s*∪\s*\(2,\s*∞\)/);
  assert.match(dr.final_display, /Range:\s*\(-∞,\s*-1\/4\]\s*∪\s*\(0,\s*∞\)/);
  assert.equal(dr.final_display.includes('Analyze graph'), false);
});

test('retains domain restrictions (x ≠ 1) on cancelled rational expressions and rejects forbidden equation roots', () => {
  const simp = solveProblem('(x^2-1)/(x-1)', 'auto');
  assert.match(simp.final_display, /x\s*\+\s*1|1\s*\+\s*x/);
  assert.match(simp.final_display, /x ≠ 1/);
  assert.ok(simp.warnings.some((w) => w.includes('x ≠ 1')));

  const eq = solveProblem('(x^2-1)/(x-1) = 2', 'auto');
  assert.match(eq.final_answer, /No solution/);
  assert.match(eq.final_display, /x ≠ 1/);
  assert.ok(eq.warnings.some((w) => w.includes('1')));
});

test('computes derivative of x^3+2x^2-5x+1 cleanly without × between coefficients and variables', () => {
  const d = solveProblem('x^3+2*x^2-5*x+1', 'derivative');
  assert.equal(d.final_display.includes('×'), false);
  assert.match(d.final_display, /3x²/);
  assert.match(d.final_display, /4x/);
  assert.match(d.final_display, /5/);

  const dWrap = solveProblem('Derivative((x)^(3)+2*(x)^(2)-5*x+1, x)', 'auto');
  assert.equal(dWrap.final_display.includes('×'), false);
  assert.match(dWrap.final_display, /3x²/);
});

test('shows fraction and decimal representations together', () => {
  const arith = solveProblem('0.25 + 0.5', 'auto');
  assert.equal(arith.final_display, '0.75');
  assert.equal(arith.fraction_answer, '3/4');

  const fracRes = solveProblem('1/4', 'auto');
  assert.equal(fracRes.final_display, '1/4');
  assert.equal(fracRes.approximate_answer, '0.25');

  const vert = solveProblem('x^2 - 5x + 6 = 0', 'vertex');
  assert.match(vert.final_display, /\(2\.5, -0\.25\)/);
  assert.ok(vert.fraction_answer && vert.fraction_answer.includes('5/2') && vert.fraction_answer.includes('-1/4'));
});

test('expands complex arithmetic with uppercase I into canonical a ± bi form', () => {
  const comp = solveProblem('(3+4*I)*(1-2*I)', 'auto');
  assert.equal(comp.problem_type, 'complex');
  assert.match(comp.final_display, /11\s*[-−]\s*2i/);
});

