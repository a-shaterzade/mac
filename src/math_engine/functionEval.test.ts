import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateFunctionDefinition,
  isFunctionEvalInput,
  splitTopLevelCommas,
} from './functionEval';
import { solveProblem } from './solver';

const approxEq = (actual: number, expected: number, tol = 1e-5) => {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `Expected ${actual} to be within ${tol} of ${expected}`
  );
};

test('splitTopLevelCommas respects nested parentheses', () => {
  assert.deepEqual(
    splitTopLevelCommas('f(x,y)=min(x,y)+log(x,10), x=10, y=3'),
    ['f(x,y)=min(x,y)+log(x,10)', 'x=10', 'y=3']
  );
});

test('isFunctionEvalInput detects function eval without hijacking plain definitions or built-ins', () => {
  assert.equal(isFunctionEvalInput('f(x)=sin(x^2)+abs(x), x=7'), true);
  assert.equal(isFunctionEvalInput('f(x,y)=x^2+y^2, x=3, y=4'), true);
  assert.equal(isFunctionEvalInput('g(x)=x+1, x='), true);
  assert.equal(isFunctionEvalInput('f(x)=x^2'), false);
  assert.equal(isFunctionEvalInput('sin(x)=0.5, x=0.5'), false);
  assert.equal(isFunctionEvalInput('parametric(t)=cos(t), t=1'), false);
  assert.equal(isFunctionEvalInput('2x+3=7'), false);
});

test('evaluates all requested valid single and multivariate examples via solveProblem', () => {
  const r1 = solveProblem('f(x)=sin(x^2)+abs(x), x=7', 'auto', { angleMode: 'radians', decimalPrecision: 6 });
  assert.equal(r1.problem_type, 'function_eval');
  approxEq(Number(r1.final_answer), Math.sin(49) + 7);
  assert.ok(r1.steps.some((s) => s.title.includes('Function Definition')));
  assert.ok(r1.steps.some((s) => s.title.includes('Assigned Variables')));
  assert.ok(r1.steps.some((s) => s.title.includes('Substitution')));

  const r2 = solveProblem('f(x)=x^3+2x, x=5');
  approxEq(Number(r2.final_answer), 135);

  // Pasted superscript-stripped notation: x2+y2 -> x^2+y^2
  const r3 = solveProblem('f(x,y)=x2+y2, x=3, y=4');
  approxEq(Number(r3.final_answer), 25);
  assert.ok(r3.warnings.some((w) => w.includes('x2') && w.includes('x^2')));

  const r3b = solveProblem('f(x,y)=x^2+y^2, x=3, y=4');
  approxEq(Number(r3b.final_answer), 25);

  const r4 = solveProblem('f(x,y)=sin(x)+cos(y), x=2, y=5');
  approxEq(Number(r4.final_answer), Math.sin(2) + Math.cos(5));

  const r5 = solveProblem('f(x,y,z)=xy+sqrt(z), x=2, y=3, z=16');
  approxEq(Number(r5.final_answer), 10);

  const r6 = solveProblem('f(x,y,a)=a*x^2+y, x=2, y=3, a=4');
  approxEq(Number(r6.final_answer), 19);

  const r7 = solveProblem('f(x,y,z)=x2+y2+z^2, x=2, y=3, z=4');
  approxEq(Number(r7.final_answer), 29);
});

test('handles order-independent assignments, whitespace, constants, and all required functions', () => {
  const unordered = evaluateFunctionDefinition('  f( x , y ) = x - y ,  y = 2 ,  x = 5  ');
  approxEq(Number(unordered.final_answer), 3);

  const multiArg = evaluateFunctionDefinition('f(x,y)=min(x,y)+max(x,y)*2, y=5, x=3');
  approxEq(Number(multiArg.final_answer), 13);

  const logsAndRoots = evaluateFunctionDefinition(
    'f(x)=ln(e^2)+log10(100)+cbrt(-8)+floor(2.9)+ceil(2.1)+round(2.4)+factorial(4), x=1'
  );
  // 2 + 2 + (-2) + 2 + 3 + 2 + 24 = 33
  approxEq(Number(logsAndRoots.final_answer), 33);

  const logBase = evaluateFunctionDefinition('f(x,b)=log(x,b), x=8, b=2');
  approxEq(Number(logBase.final_answer), 3);

  const trigHyper = evaluateFunctionDefinition(
    'f(x)=asin(0.5)+acos(0.5)+atan(1)+sinh(0)+cosh(0)+tanh(0)+exp(0)+abs(-x), x=3'
  );
  approxEq(Number(trigHyper.final_answer), Math.PI / 2 + Math.PI / 4 + 0 + 1 + 0 + 1 + 3);

  const dupSame = evaluateFunctionDefinition('f(x)=x^2, x=4, x=4');
  approxEq(Number(dupSame.final_answer), 16);
  assert.ok(dupSame.warnings.some((w) => w.toLowerCase().includes('identical')));
});

test('supports unit-bearing variable assignments via physical units engine', () => {
  const res = solveProblem('f(m,a)=m*a, m=10[kg], a=2[m/s^2]');
  assert.equal(res.problem_type, 'function_eval');
  assert.ok(res.unit_info, 'Expected physical unit_info to be populated');
  assert.ok(res.final_display.includes('20'), `Expected 20 in ${res.final_display}`);
});

test('throws strict errors for invalid syntax, missing/extra/duplicate/unknown variables, and real-domain violations', () => {
  // Division by zero
  assert.throws(() => evaluateFunctionDefinition('f(x)=1/x, x=0'), /Division by zero/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=x^(-1), x=0'), /Division by zero/i);

  // Out-of-domain inverse trig
  assert.throws(() => evaluateFunctionDefinition('f(x)=asin(x), x=2'), /Domain error/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=acos(x), x=-2'), /Domain error/i);

  // Invalid logarithms
  assert.throws(() => evaluateFunctionDefinition('f(x)=ln(x), x=0'), /Domain error/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=ln(x), x=-1'), /Domain error/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=log10(x), x=-5'), /Domain error/i);

  // Negative even root in real mode
  assert.throws(() => evaluateFunctionDefinition('f(x)=sqrt(x), x=-4'), /Domain error/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=x^0.5, x=-4'), /Domain error/i);

  // Invalid factorial
  assert.throws(() => evaluateFunctionDefinition('f(x)=factorial(x), x=-1'), /Domain error/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=factorial(x), x=2.5'), /Domain error/i);

  // Conflicting duplicate assignment
  assert.throws(() => evaluateFunctionDefinition('f(x)=x^2, x=2, x=3'), /Conflicting duplicate/i);

  // Missing declared variable
  assert.throws(() => evaluateFunctionDefinition('f(x,y)=x+y, x=2'), /Missing value/i);

  // Extra assigned variable not in signature
  assert.throws(() => evaluateFunctionDefinition('f(x)=x+1, x=2, y=3'), /Extra variable/i);

  // Unknown free identifier in body
  assert.throws(() => evaluateFunctionDefinition('f(x)=x+k, x=2'), /Unknown variable/i);

  // Incomplete assignment
  assert.throws(() => evaluateFunctionDefinition('f(x)=x+1, x='), /Missing value/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=x+1, x'), /Invalid variable assignment/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=x+1, '), /Incomplete variable assignment/i);

  // Invalid function definition / unbalanced parens
  assert.throws(() => evaluateFunctionDefinition('f()=5, x=1'), /at least one parameter/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=, x=1'), /empty expression body/i);
  assert.throws(() => evaluateFunctionDefinition('f(x)=(x+1, x=2'), /Unclosed opening delimiter/i);
});
