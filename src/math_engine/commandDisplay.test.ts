import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialEditorDoc,
  insertCommandTemplateInDoc,
  insertTemplateInDoc,
  insertTextInDoc,
  parseExpressionToEditorDoc,
  slotToLatex,
  slotToSolverExpression,
} from '../editor/tree';
import { COMMAND_REGISTRY } from '../services/commandRegistry';
import { getCommandDisplaySpec } from './commandSymbols';
import { toLatexSafe, toMathDisplay } from './normalizer';
import { buildCalculationTraceFromResult } from './calculationTrace';
import { solveProblem } from './solver';
import { DEFAULT_SETTINGS } from './types';

test('every command in COMMAND_REGISTRY has a valid unified display spec', () => {
  assert.ok(COMMAND_REGISTRY.length >= 130);
  for (const cmd of COMMAND_REGISTRY) {
    const spec = getCommandDisplaySpec(cmd.command);
    assert.ok(spec, `Missing display spec for ${cmd.command}`);
    assert.ok(spec.latexPreview && spec.latexPreview.trim().length > 0, `Empty latexPreview for ${cmd.command}`);
  }
});

test('all showcase commands insert real editable AST templates and round-trip losslessly to solver syntax', () => {
  const cases: Array<{ cmd: string; expectedKind: string; bodyText?: string; solverPattern: RegExp; latexPattern: RegExp }> = [
    { cmd: 'dblint', expectedKind: 'dblint', bodyText: 'x*y', solverPattern: /^dblint\(x\*y, 0, 1, 0, 1\)$/, latexPattern: /\\int_\{0\}\^\{1\} \\int_\{0\}\^\{1\}/ },
    { cmd: 'tplint', expectedKind: 'tplint', bodyText: 'x*y*z', solverPattern: /^tplint\(x\*y\*z, 0, 1, 0, 1, 0, 1\)$/, latexPattern: /\\int_\{0\}\^\{1\} \\int_\{0\}\^\{1\} \\int_\{0\}\^\{1\}/ },
    { cmd: 'lineint', expectedKind: 'lineint', bodyText: 'x+y', solverPattern: /^lineint\(x\+y, \[cos\(t\), sin\(t\)\], 0, 2\*pi\)$/, latexPattern: /\\oint_/ },
    { cmd: 'surfint', expectedKind: 'surfint', solverPattern: /^surfint\(1, \[u, v, u \+ v\], 0, 1, 0, 1\)$/, latexPattern: /\\iint_\{S\}/ },
    { cmd: 'diff', expectedKind: 'deriv', bodyText: 'x^3', solverPattern: /^Derivative\(x\^3, x\)$/, latexPattern: /\\frac\{d\}\{dx\}/ },
    { cmd: 'nthderiv', expectedKind: 'deriv', bodyText: 'sin(x)', solverPattern: /^nthderiv\(sin\(x\), x, 2\)$/, latexPattern: /\\frac\{d\^\{2\}\}\{dx\^\{2\}\}/ },
    { cmd: 'partial', expectedKind: 'deriv', bodyText: 'x*y', solverPattern: /^Derivative\(x\*y, x\)$/, latexPattern: /\\frac\{\\partial\}\{\\partial x\}/ },
    { cmd: 'Limit+', expectedKind: 'limit', bodyText: '1/x', solverPattern: /^Limit\(1\/x, x, 0, right\)$/, latexPattern: /\\lim_\{x \\to 0\^\{\+\}\}/ },
    { cmd: 'Limit-', expectedKind: 'limit', bodyText: '1/x', solverPattern: /^Limit\(1\/x, x, 0, left\)$/, latexPattern: /\\lim_\{x \\to 0\^\{-\}\}/ },
    { cmd: 'Sum', expectedKind: 'sum', bodyText: '1/n^2', solverPattern: /^Sum\(1\/n\^2, \(n, 1, oo\)\)$/, latexPattern: /\\sum_\{n=1\}\^\{\\infty\}/ },
    { cmd: 'Product', expectedKind: 'product', bodyText: '1-1/n^2', solverPattern: /^Product\(1-1\/n\^2, \(n, 1, oo\)\)$/, latexPattern: /\\prod_\{n=1\}\^\{\\infty\}/ },
    { cmd: 'grad', expectedKind: 'vector_op', bodyText: 'x^2+y^2', solverPattern: /^grad\(x\^2\+y\^2, \[x, y, z\]\)$/, latexPattern: /\\nabla/ },
    { cmd: 'divergence', expectedKind: 'vector_op', solverPattern: /^divergence\(\[, , \], \[x, y, z\]\)$/, latexPattern: /\\nabla \\cdot/ },
    { cmd: 'curl', expectedKind: 'vector_op', solverPattern: /^curl\(\[, , \], \[x, y, z\]\)$/, latexPattern: /\\nabla \\times/ },
    { cmd: 'laplacian', expectedKind: 'vector_op', bodyText: 'x^2+y^2', solverPattern: /^laplacian\(x\^2\+y\^2, \[x, y, z\]\)$/, latexPattern: /\\nabla\^\{2\}/ },
    { cmd: 'Laplace', expectedKind: 'transform', bodyText: 'sin(t)', solverPattern: /^Laplace\(sin\(t\), t, s\)$/, latexPattern: /\\mathcal\{L\}/ },
    { cmd: 'InverseLaplace', expectedKind: 'transform', bodyText: '1/s', solverPattern: /^InverseLaplace\(1\/s, s, t\)$/, latexPattern: /\\mathcal\{L\}\^\{-1\}/ },
    { cmd: 'Fourier', expectedKind: 'transform', bodyText: 'exp(-t^2)', solverPattern: /^Fourier\(exp\(-t\^2\), t, w\)$/, latexPattern: /\\mathcal\{F\}/ },
    { cmd: 'InverseFourier', expectedKind: 'transform', bodyText: '1/(1+w^2)', solverPattern: /^InverseFourier\(1\/\(1\+w\^2\), w, t\)$/, latexPattern: /\\mathcal\{F\}\^\{-1\}/ },
  ];

  for (const tc of cases) {
    let doc = createInitialEditorDoc('');
    doc = insertCommandTemplateInDoc(doc, tc.cmd);
    assert.ok(
      doc.rootSlot.children.some((ch) => ch.kind === tc.expectedKind),
      `Expected ${tc.cmd} to insert TemplateNode kind=${tc.expectedKind}`
    );
    if (tc.bodyText) {
      doc = insertTextInDoc(doc, tc.bodyText);
    }
    const solverStr = slotToSolverExpression(doc.rootSlot);
    assert.match(solverStr, tc.solverPattern, `${tc.cmd} solver mismatch: ${solverStr}`);

    const tex = slotToLatex(doc.rootSlot);
    assert.match(tex, tc.latexPattern, `${tc.cmd} latex mismatch: ${tex}`);
  }
});

test('parseExpressionToEditorDoc converts manual raw syntax into structured visual templates', () => {
  const dbl = parseExpressionToEditorDoc('dblint(x*y, 0, 1, 0, 1)');
  assert.ok(dbl.rootSlot.children.some((c) => c.kind === 'dblint'));
  assert.equal(slotToSolverExpression(dbl.rootSlot), 'dblint(x*y, 0, 1, 0, 1)');

  const limR = parseExpressionToEditorDoc('Limit(1/x, x, 0, right)');
  const limNode = limR.rootSlot.children.find((c) => c.kind === 'limit');
  assert.ok(limNode && limNode.kind === 'limit' && limNode.dir === 'right');
  assert.equal(slotToSolverExpression(limR.rootSlot), 'Limit((1)/(x), x, 0, right)');

  const sumDoc = parseExpressionToEditorDoc('Sum(1/n^2, (n, 1, oo))');
  assert.ok(sumDoc.rootSlot.children.some((c) => c.kind === 'sum'));
  assert.match(slotToLatex(sumDoc.rootSlot), /\\sum_\{n=1\}\^\{\\infty\}/);

  const nth = parseExpressionToEditorDoc('nthderiv(sin(x), x, 4)');
  const nthNode = nth.rootSlot.children.find((c) => c.kind === 'deriv');
  assert.ok(nthNode && nthNode.kind === 'deriv' && nthNode.order);
  assert.equal(slotToSolverExpression(nth.rootSlot), 'nthderiv(sin(x), x, 4)');
});

test('toLatexSafe and toMathDisplay never leak raw engine command names for Limit, Sum, or dblint', () => {
  const limTex = toLatexSafe('Limit(1/x, x, 0, right)');
  assert.match(limTex, /\\lim_\{x \\to 0\^\{\+\}\}/);
  assert.ok(!/Limit\(/.test(limTex));

  const sumTex = toLatexSafe('Sum(1/n^2, (n, 1, oo))');
  assert.match(sumTex, /\\sum_\{n=1\}\^\{\\infty\}/);
  assert.ok(!/Sum\(/.test(sumTex));

  const dblTex = toLatexSafe('dblint(x*y, 0, 1, 0, 1)');
  assert.match(dblTex, /\\int_\{0\}\^\{1\} \\int_\{0\}\^\{1\}/);
  assert.ok(!/dblint\(/.test(dblTex));

  const plainDbl = toMathDisplay('dblint(x*y, 0, 1, 0, 1)');
  assert.match(plainDbl, /∬/);
  assert.ok(!/dblint\(/.test(plainDbl));

  const plainLim = toMathDisplay('Limit(1/x, x, 0, right)');
  assert.match(plainLim, /lim\(x→0⁺\)/);
  assert.ok(!/Limit\(/.test(plainLim));
});

test('end-to-end solver + CalculationTrace formats Sum and Limit steps without raw command leaks', () => {
  let sumDoc = createInitialEditorDoc('');
  sumDoc = insertTemplateInDoc(sumDoc, 'sum_inf');
  sumDoc = insertTextInDoc(sumDoc, '1/n^2');
  const sumExpr = slotToSolverExpression(sumDoc.rootSlot);
  const sumRes = solveProblem(sumExpr, 'auto', DEFAULT_SETTINGS, { includeGraph: false });
  assert.match(sumRes.final_display, /π²\/6/);
  const sumTrace = buildCalculationTraceFromResult(sumRes);
  for (const st of sumTrace.steps) {
    assert.ok(!/\bSum\(/.test(st.expression), `raw Sum leaked in step expression: ${st.expression}`);
    assert.ok(!/\bSum\(/.test(st.latex), `raw Sum leaked in step latex: ${st.latex}`);
  }

  let limDoc = createInitialEditorDoc('');
  limDoc = insertTemplateInDoc(limDoc, 'limit_right');
  limDoc = insertTextInDoc(limDoc, '1/x');
  const limExpr = slotToSolverExpression(limDoc.rootSlot);
  const limRes = solveProblem(limExpr, 'auto', DEFAULT_SETTINGS, { includeGraph: false });
  assert.match(limRes.final_display, /∞/);
  const limTrace = buildCalculationTraceFromResult(limRes);
  for (const st of limTrace.steps) {
    assert.ok(!/\bLimit\(/.test(st.expression), `raw Limit leaked in step expression: ${st.expression}`);
    assert.ok(!/\bLimit\(/.test(st.latex), `raw Limit leaked in step latex: ${st.latex}`);
  }

  let dblDoc = createInitialEditorDoc('');
  dblDoc = insertTemplateInDoc(dblDoc, 'dblint');
  dblDoc = insertTextInDoc(dblDoc, 'x*y');
  const dblExpr = slotToSolverExpression(dblDoc.rootSlot);
  const dblRes = solveProblem(dblExpr, 'auto', DEFAULT_SETTINGS, { includeGraph: false });
  assert.ok(dblRes.final_display.includes('0.25') || dblRes.final_display.includes('1/4'));
});
