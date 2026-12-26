import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCalculationTraceFromResult } from './calculationTrace';
import { getCommandMathSymbol } from './commandSymbols';
import { solveProblem } from './solver';
import { DEFAULT_SETTINGS } from './types';

test('DEFAULT_SETTINGS enables Show Solution by default', () => {
  assert.equal(DEFAULT_SETTINGS.showSolution, true);
});

test('getCommandMathSymbol returns canonical math notation for core commands', () => {
  assert.equal(getCommandMathSymbol('Laplace'), 'ℒ{f}');
  assert.equal(getCommandMathSymbol('InverseLaplace'), 'ℒ⁻¹{F}');
  assert.equal(getCommandMathSymbol('Fourier'), 'ℱ{f}');
  assert.equal(getCommandMathSymbol('totient'), 'φ(n)');
  assert.equal(getCommandMathSymbol('grad'), '∇f');
  assert.equal(getCommandMathSymbol('divergence'), '∇·F');
  assert.equal(getCommandMathSymbol('curl'), '∇×F');
  assert.equal(getCommandMathSymbol('laplacian'), '∇²f');
  assert.equal(getCommandMathSymbol('truthTable'), '¬∧∨→');
});

test('solveProblem attaches real CalculationTrace across problem types', () => {
  const sumRes = solveProblem('Sum(1/n^2, (n, 1, oo))');
  assert.ok(sumRes.trace, 'series trace should exist');
  assert.equal(sumRes.trace!.hasGraphRef, true);
  assert.equal(sumRes.trace!.isApproximate, false);
  assert.ok(sumRes.trace!.steps.length >= 1);
  assert.ok(sumRes.trace!.problemUnderstanding.length > 0);
  assert.ok(sumRes.trace!.graphicalInterpretation?.length);

  const quadRes = solveProblem('x^2 - 5*x + 6 = 0');
  assert.ok(quadRes.trace);
  assert.ok(quadRes.trace!.inputVariables.includes('x'));
  assert.ok(quadRes.trace!.steps.length >= 1);

  const ntRes = solveProblem('factor(360)');
  assert.ok(ntRes.trace);
  assert.ok(ntRes.trace!.steps.length >= 1);
  assert.ok(ntRes.trace!.steps.some((s) => /prime|fundamental/i.test(`${s.title} ${s.rule || ''}`)));

  const built = buildCalculationTraceFromResult({ ...quadRes, trace: undefined });
  assert.equal(built.originalExpression, quadRes.original_expression);
});
