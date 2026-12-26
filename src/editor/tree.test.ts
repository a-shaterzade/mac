import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backspaceInDoc,
  createInitialEditorDoc,
  docToDisplayString,
  insertSmartTextInDoc,
  insertTemplateInDoc,
  insertTextInDoc,
  insertUnitInDoc,
  moveCursorInDoc,
  parseExpressionToEditorDoc,
  serializeStructuredDoc,
  shouldAutoStepOutOnKey,
  slotToLatex,
  slotToSolverExpression,
  stepOutInDoc,
  tryParseStructuredDoc,
} from './tree';

test('visual editor builds nested templates and converts to clean solver & display strings', () => {
  let doc = createInitialEditorDoc('');
  doc = insertTemplateInDoc(doc, 'frac');
  doc = insertTextInDoc(doc, 'x');
  doc = insertTemplateInDoc(doc, 'pow2');
  doc = stepOutInDoc(doc);
  doc = stepOutInDoc(doc);
  doc = insertTextInDoc(doc, 'x-1');

  const solver = slotToSolverExpression(doc.rootSlot);
  assert.equal(solver, '((x)^(2))/(x-1)');

  const disp = docToDisplayString(doc);
  assert.equal(disp.includes('*'), false);
  assert.match(disp, /²/);
});

test('structured clipboard serialization preserves nested slots', () => {
  let doc = createInitialEditorDoc('');
  doc = insertTemplateInDoc(doc, 'sqrt');
  doc = insertTextInDoc(doc, 'x+1');
  const serialized = serializeStructuredDoc(doc);
  const restored = tryParseStructuredDoc(serialized);
  assert.ok(restored);
  assert.equal(slotToSolverExpression(restored.rootSlot), 'sqrt(x+1)');
});

test('cursor movement and backspace behave accurately inside slots', () => {
  let doc = createInitialEditorDoc('ab');
  doc = moveCursorInDoc(doc, -1);
  doc = insertTextInDoc(doc, 'Z');
  assert.equal(slotToSolverExpression(doc.rootSlot), 'aZb');
  doc = backspaceInDoc(doc);
  assert.equal(slotToSolverExpression(doc.rootSlot), 'ab');
});

test('auto-step-out exits exponent on Space and = while keeping x^(n-1) intact', () => {
  let doc = createInitialEditorDoc('');
  const typeWithAutoExit = (str: string) => {
    for (const ch of str) {
      if (ch === '^') {
        doc = insertTemplateInDoc(doc, 'pow');
        continue;
      }
      const action = shouldAutoStepOutOnKey(doc, ch);
      if (action.stepOut) {
        doc = stepOutInDoc(doc);
        if (action.consumeKey) continue;
      }
      doc = insertTextInDoc(doc, ch);
    }
  };
  typeWithAutoExit('x^2 - 5x + 6 = 0');
  assert.equal(slotToSolverExpression(doc.rootSlot), '(x)^(2)- 5x + 6 = 0');

  doc = createInitialEditorDoc('');
  typeWithAutoExit('x^2=4');
  assert.equal(slotToSolverExpression(doc.rootSlot), '(x)^(2)=4');
});

test('insertSmartTextInDoc converts computer syntax into true mathematical symbols and templates', () => {
  let doc = createInitialEditorDoc('');
  for (const ch of '2*x<=pi + sqrt(9') {
    doc = insertSmartTextInDoc(doc, ch);
  }
  const jsonText = JSON.stringify(doc.rootSlot);
  assert.match(jsonText, /2×x≤π \+ /);
  assert.ok(doc.rootSlot.children.some((c) => c.kind === 'sqrt'));
  assert.equal(slotToSolverExpression(doc.rootSlot), '2*x<=pi + sqrt(9)');

  // Division wraps preceding token into a stacked fraction template
  let fracDoc = createInitialEditorDoc('');
  for (const ch of '1/2') {
    fracDoc = insertSmartTextInDoc(fracDoc, ch);
  }
  assert.ok(fracDoc.rootSlot.children.some((c) => c.kind === 'frac'));
  assert.equal(slotToSolverExpression(fracDoc.rootSlot), '(1)/(2)');
});

test('parseExpressionToEditorDoc converts integral, matrix, vector, and inequality strings into visual templates', () => {
  const intDoc = parseExpressionToEditorDoc('Integral(x^2, (x, 0, 1))');
  assert.ok(intDoc.rootSlot.children.some((c) => c.kind === 'def_integral'));
  assert.equal(slotToSolverExpression(intDoc.rootSlot), 'Integral((x)^(2), (x, 0, 1))');

  const matDoc = parseExpressionToEditorDoc('Matrix([[2, 1], [1, 3]])');
  assert.ok(matDoc.rootSlot.children.some((c) => c.kind === 'matrix'));
  assert.equal(slotToSolverExpression(matDoc.rootSlot), 'Matrix([[2, 1], [1, 3]])');

  const vecDoc = parseExpressionToEditorDoc('vec(3, 4) * vec(1, -2)');
  const vectors = vecDoc.rootSlot.children.filter((c) => c.kind === 'vector');
  assert.equal(vectors.length, 2);
  assert.ok(vecDoc.rootSlot.children.some((c) => c.kind === 'text' && c.text.includes('·')));
  assert.equal(slotToSolverExpression(vecDoc.rootSlot), 'vec(3, 4) * vec(1, -2)');

  const ineqDoc = parseExpressionToEditorDoc('x^2 - 4 <= 0');
  assert.ok(ineqDoc.rootSlot.children.some((c) => c.kind === 'pow'));
  const rawText = JSON.stringify(ineqDoc.rootSlot);
  assert.match(rawText, /≤/);
  assert.match(rawText, /−/);
});

test('typing closing parens and vector commas exits function and vector slots naturally', () => {
  const simulateTyping = (str: string) => {
    let doc = createInitialEditorDoc('');
    for (const ch of str) {
      if (ch === '^') {
        doc = insertTemplateInDoc(doc, 'pow');
        continue;
      }
      const action = shouldAutoStepOutOnKey(doc, ch);
      if (action.stepOut) {
        doc = stepOutInDoc(doc);
        if (action.consumeKey) continue;
      }
      doc = insertSmartTextInDoc(doc, ch);
    }
    return slotToSolverExpression(doc.rootSlot);
  };

  assert.equal(simulateTyping('parametric(cos(t), sin(t), 0, 2*pi)'), 'parametric(cos(t), sin(t), 0, 2*pi)');
  assert.equal(simulateTyping('vec(3, 4) * vec(1, -2)'), 'vec(3, 4) * vec(1, -2)');
});

test('Step Out moves cursor character-by-character across text and into templates', () => {
  let doc = createInitialEditorDoc('');
  doc = insertTextInDoc(doc, 'abc');
  doc = moveCursorInDoc(doc, -1);
  doc = moveCursorInDoc(doc, -1);
  doc = moveCursorInDoc(doc, -1); // at index 0 before 'a'

  const visited: string[] = [];
  for (let i = 0; i < 3; i++) {
    doc = stepOutInDoc(doc);
    let probe = insertTextInDoc(doc, '|');
    visited.push(slotToSolverExpression(probe.rootSlot));
  }
  assert.deepEqual(visited, ['a|bc', 'ab|c', 'abc|']);

  // Also steps character-by-character into and through pow template
  let powDoc = createInitialEditorDoc('');
  powDoc = insertTextInDoc(powDoc, 'x');
  powDoc = insertTemplateInDoc(powDoc, 'pow');
  powDoc = insertTextInDoc(powDoc, '34');
  // Move back to start of root slot
  for (let i = 0; i < 10; i++) powDoc = moveCursorInDoc(powDoc, -1);
  powDoc = stepOutInDoc(powDoc); // before pow -> after 'x'? or into pow.base -> let's step to end and count stops
  let stops = 0;
  for (let i = 0; i < 12; i++) {
    const next = stepOutInDoc(powDoc);
    if (JSON.stringify(next.cursor) === JSON.stringify(powDoc.cursor)) break;
    powDoc = next;
    stops++;
  }
  assert.ok(stops >= 5, `expected stop-by-stop stepping through characters and template slots, got ${stops}`);
});

test('typing x^3+2x^2-5x+1 in visual editor auto-exits exponent on + and - and wraps only x in 2x^2', () => {
  let doc = createInitialEditorDoc('');
  const typeExpr = (str: string) => {
    for (const ch of str) {
      if (ch === '^') {
        doc = insertTemplateInDoc(doc, 'pow');
        continue;
      }
      const action = shouldAutoStepOutOnKey(doc, ch);
      if (action.stepOut) {
        doc = stepOutInDoc(doc);
        if (action.consumeKey) continue;
      }
      doc = insertSmartTextInDoc(doc, ch);
    }
  };
  typeExpr('x^3+2x^2-5x+1');
  assert.equal(slotToSolverExpression(doc.rootSlot), '(x)^(3)+2(x)^(2)-5x+1');
});

test('UnitNode insertion, wrapping in pow2/frac, atomic backspace, and bracket round-trip', () => {
  let doc = createInitialEditorDoc('120');
  doc = insertUnitInDoc(doc, 'km', 'km');
  assert.ok(doc.rootSlot.children.some((c) => c.kind === 'unit' && c.unitId === 'km'));
  assert.equal(slotToSolverExpression(doc.rootSlot), '120[km]');

  // Division wraps preceding number + UnitNode cleanly inside stacked fraction numerator
  doc = insertSmartTextInDoc(doc, '/');
  doc = insertTextInDoc(doc, '2');
  doc = insertUnitInDoc(doc, 'h', 'h');
  assert.equal(slotToSolverExpression(doc.rootSlot), '(120[km])/(2[h])');

  // Backspace deletes the entire UnitNode atomically
  doc = backspaceInDoc(doc);
  assert.equal(slotToSolverExpression(doc.rootSlot), '(120[km])/(2)');

  // Pow2 wraps preceding UnitNode
  let powUnitDoc = createInitialEditorDoc('3 ');
  powUnitDoc = insertUnitInDoc(powUnitDoc, 'm', 'm');
  powUnitDoc = insertTemplateInDoc(powUnitDoc, 'pow2');
  assert.equal(slotToSolverExpression(powUnitDoc.rootSlot), '3 ([m])^(2)');

  // Round-trip parse back into UnitNode
  const parsedBack = parseExpressionToEditorDoc('120 [km] / 2 [h]');
  assert.equal(
    parsedBack.rootSlot.children.filter((c) => c.kind === 'unit').length,
    2
  );
});

test('slotToLatex renders textbook LaTeX for DataLoad Mathematical Form without CAS distortion', () => {
  const fnDoc = parseExpressionToEditorDoc('f(x)=sin(x^2)+abs(x), x=7');
  const fnTex = slotToLatex(fnDoc.rootSlot);
  assert.ok(fnTex.includes('f\\left(x\\right)='));
  assert.ok(fnTex.includes('\\sin\\left({x}^{2}\\right)'));
  assert.ok(fnTex.includes('\\left|x\\right|'));
  assert.ok(fnTex.includes('x=7'));

  const fracDoc = parseExpressionToEditorDoc('(x^2+1)/(sqrt(x)+2)');
  const fracTex = slotToLatex(fracDoc.rootSlot);
  assert.ok(fracTex.includes('\\frac{'));
  assert.ok(fracTex.includes('\\sqrt{x}'));
  assert.ok(fracTex.includes('{x}^{2}'));

  const matDoc = parseExpressionToEditorDoc('Matrix([[1, 2], [3, 4]])');
  const matTex = slotToLatex(matDoc.rootSlot);
  assert.ok(matTex.includes('\\begin{bmatrix}'));
  assert.ok(matTex.includes('1 & 2'));
});

