import test from 'node:test';
import assert from 'node:assert/strict';
import {
  executeFunctionOperation,
  isFunctionCallInput,
  isFunctionContextInput,
  parseFunctionDefinition,
  solveFunctionContext,
  getFunctionOpsForDef,
} from './functionDef';
import { toLatexSafe } from './normalizer';
import { detectProblemInfo, solveProblem } from './solver';

test('parseFunctionDefinition recognizes single- and multi-variable functions and rejects built-ins/equations', () => {
  const f = parseFunctionDefinition('f(x) = (e)^(x) / x');
  assert.ok(f);
  assert.equal(f.funcName, 'f');
  assert.deepEqual(f.params, ['x']);
  assert.equal(f.isSingleVar, true);

  const mv = parseFunctionDefinition('f(x, y) = x^2 + x*y + y^2');
  assert.ok(mv);
  assert.deepEqual(mv.params, ['x', 'y']);
  assert.equal(mv.isSingleVar, false);

  // Built-in names and numeric calls are NOT function definitions
  assert.equal(parseFunctionDefinition('sin(x) = 1/2'), null);
  assert.equal(parseFunctionDefinition('f(2) = 4'), null);
  assert.equal(parseFunctionDefinition('f(x) = x^2, x = 5'), null);
  assert.equal(parseFunctionDefinition('f(x) = '), null);
  assert.equal(parseFunctionDefinition('2*x + 1 = 5'), null);
});

test('toLatexSafe preserves function signatures and calls without turning f(x) into f x or f(5) into 5 f', () => {
  const tex1 = toLatexSafe('f(x) = (e)^(x) / x');
  assert.ok(tex1.startsWith('f(x) ='), `Expected f(x) = ..., got: ${tex1}`);
  assert.ok(!tex1.includes('f x'), `Should not distort f(x) to f x: ${tex1}`);
  assert.ok(tex1.includes('\\frac'), `Should render fraction: ${tex1}`);

  const tex2 = toLatexSafe('f(5) = 5^2 + 2*5');
  assert.ok(tex2.startsWith('f(5) ='), `Expected f(5) = ..., got: ${tex2}`);
  assert.ok(!tex2.includes('5 f'), `Should not distort f(5) to 5 f: ${tex2}`);

  const tex3 = toLatexSafe('f(x, y) = x^2 + x*y + y^2');
  assert.ok(tex3.startsWith('f(x, y) ='), `Expected f(x, y) = ..., got: ${tex3}`);
});

test('detectProblemInfo classifies f(x)=(e)^(x)/x as function_definition without Solve for f/x', () => {
  const info = detectProblemInfo('f(x) = (e)^(x) / x');
  assert.equal(info.problemType, 'function_definition');
  const opIds = info.operations.map((o) => o.id);
  assert.ok(!opIds.includes('solve_for_f'));
  assert.ok(!opIds.includes('solve_for_x'));
});

test('solveProblem handles f(x)=(e)^(x)/x and f(x,y)=x^2+x*y+y^2 cleanly', () => {
  const r1 = solveProblem('f(x) = (e)^(x) / x');
  assert.equal(r1.problem_type, 'function_definition');
  assert.ok(r1.final_latex.startsWith('f(x) ='), `Got latex: ${r1.final_latex}`);
  assert.ok(r1.steps.length >= 1);

  const r2 = solveProblem('f(x, y) = x^2 + x*y + y^2');
  assert.equal(r2.problem_type, 'function_definition');
  assert.ok(r2.final_latex.startsWith('f(x, y) ='), `Got latex: ${r2.final_latex}`);

  // Multivariable partial derivative works
  const mv = parseFunctionDefinition('f(x, y) = x^2 + x*y + y^2')!;
  const py = executeFunctionOperation(mv, 'fn_partial', { variable: 'y' });
  assert.ok(py.final_display.includes('x') && py.final_display.includes('2') && py.final_display.includes('y'), `Got: ${py.final_display}`);

  // Single-variable-only ops are hidden for multivariable definitions
  const mvOpIds = getFunctionOpsForDef(mv).map((o) => o.id);
  assert.ok(!mvOpIds.includes('fn_deriv1'));
  assert.ok(mvOpIds.includes('fn_partial'));
});

test('multi-statement context, standalone call, and comma-assignment evaluation all work cleanly', () => {
  assert.equal(isFunctionContextInput('f(x) = e^x/x; f(2)'), true);
  const ctxRes = solveFunctionContext('f(x) = e^x/x; f(2)');
  assert.ok(ctxRes.definedFunctions.f);
  assert.ok(ctxRes.result.final_display.includes('f(2) ='), `Got: ${ctxRes.result.final_display}`);
  assert.ok(ctxRes.result.approximate_answer && Math.abs(Number(ctxRes.result.approximate_answer) - Math.E ** 2 / 2) < 1e-4);

  // Standalone call against stored context
  assert.equal(isFunctionCallInput('f(2)', ctxRes.definedFunctions), true);
  assert.equal(isFunctionCallInput('f(2)', {}), false);
  const standalone = solveFunctionContext('f(2)', {}, ctxRes.definedFunctions);
  assert.ok(standalone.result.approximate_answer && Math.abs(Number(standalone.result.approximate_answer) - Math.E ** 2 / 2) < 1e-4);

  // Nested composition context f(x)=x^2; g(x)=x+1; f(g(2)) = 9
  const comp = solveFunctionContext('f(x) = x^2; g(x) = x + 1; f(g(2))');
  assert.equal(comp.result.final_answer, '9');

  // Legacy comma assignment evaluation still works and no longer outputs `5 f = 35`
  const legacy = solveProblem('f(x) = x^2 + 2*x, x = 5');
  assert.equal(legacy.problem_type, 'function_eval');
  assert.equal(legacy.final_display, '35');
  assert.ok(!legacy.latex_expression.includes('5 f'), `Got broken latex: ${legacy.latex_expression}`);
});

test('function calculus operations: derivative, special integral Ei(x), inverse limitation, composition', () => {
  const f = parseFunctionDefinition('f(x) = (e)^(x) / x')!;

  const d1 = executeFunctionOperation(f, 'fn_deriv1');
  assert.ok(d1.final_display.includes("f'(x) ="), `Got: ${d1.final_display}`);
  assert.ok(d1.final_answer.includes('e^x') || d1.final_answer.includes('exp(x)'), `Got: ${d1.final_answer}`);

  const ind = executeFunctionOperation(f, 'fn_int_indef');
  assert.ok(ind.final_display.includes('Ei(x) + C'), `Expected Ei(x) + C, got: ${ind.final_display}`);

  const inv = executeFunctionOperation(f, 'fn_inverse');
  assert.ok(inv.warnings.length > 0, 'Should explain non-elementary inverse limitation for e^x/x');

  const comp = executeFunctionOperation(f, 'fn_compose', { gExpr: 'x+1' });
  assert.ok(comp.final_answer.includes('x+1') || comp.final_answer.includes('1+x') || comp.final_answer.includes('x + 1'), `Got: ${comp.final_answer}`);

  const numInt = executeFunctionOperation(f, 'fn_num_int', { a: '1', b: '2' });
  const nVal = Number(numInt.final_answer);
  // ∫_1^2 e^x/x dx ≈ 3.0591165
  assert.ok(Number.isFinite(nVal) && Math.abs(nVal - 3.0591165) < 1e-2, `Got: ${numInt.final_answer}`);
});

test('power series expansion and exact endpoint convergence tests', () => {
  const expF = parseFunctionDefinition('f(x) = e^x')!;
  const mac = executeFunctionOperation(expF, 'fn_maclaurin', { order: '4' });
  assert.ok(mac.final_display.includes('1') && mac.final_display.includes('x'), `Got: ${mac.final_display}`);
  const expIoc = executeFunctionOperation(expF, 'fn_ioc');
  assert.ok(expIoc.final_display.includes('∞') && expIoc.final_display.includes('(−∞, ∞)'), `Got: ${expIoc.final_display}`);

  const geoF = parseFunctionDefinition('f(x) = 1 / (1 - x)')!;
  const geoIoc = executeFunctionOperation(geoF, 'fn_ioc');
  assert.ok(geoIoc.final_display.includes('R = 1') && geoIoc.final_display.includes('(−1, 1)'), `Got: ${geoIoc.final_display}`);

  const lnF = parseFunctionDefinition('f(x) = ln(1 + x)')!;
  const lnIoc = executeFunctionOperation(lnF, 'fn_ioc');
  assert.ok(lnIoc.final_display.includes('R = 1') && lnIoc.final_display.includes('(−1, 1]'), `Got: ${lnIoc.final_display}`);
});

test('function analysis and advanced engine operations execute cleanly', () => {
  const f = parseFunctionDefinition('f(x) = x^2 - 4')!;
  const dom = executeFunctionOperation(f, 'fn_domain');
  assert.ok(dom.final_display.length > 0);
  const par = executeFunctionOperation(f, 'fn_parity');
  assert.ok(/even/i.test(par.final_display), `Expected Even, got: ${par.final_display}`);

  const root = executeFunctionOperation(f, 'fn_num_root', { x0: '3' });
  assert.ok(Math.abs(Number(root.final_answer) - 2) < 1e-4, `Got: ${root.final_answer}`);

  const opt = executeFunctionOperation(f, 'fn_optimize', { a: '-3', b: '3', mode: 'min' });
  assert.ok(opt.final_answer.includes('0') && opt.final_answer.includes('-4'), `Got: ${opt.final_answer}`);

  const expNeg = parseFunctionDefinition('g(t) = e^(-t)')!;
  const lap = executeFunctionOperation(expNeg, 'fn_laplace');
  assert.ok(lap.final_answer.includes('s') && lap.final_answer.includes('1'), `Got: ${lap.final_answer}`);
});
