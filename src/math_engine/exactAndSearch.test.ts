import assert from 'node:assert/strict';
import test from 'node:test';
import { parseEngineeringSymbolicInput } from '../engineering_tools/shared/symbolicInput';
import { NotificationQueue } from '../services/notificationQueue';
import {
  buildSearchIndex,
  detectComputableExpression,
  searchTensorIndex,
} from '../services/searchRegistry';
import { solveProblem } from './solver';
import { DEFAULT_SETTINGS } from './types';

test('default answerMode is auto', () => {
  assert.equal(DEFAULT_SETTINGS.answerMode, 'auto');
});

test('exact symbolic radicals, pi multiples, fractions, and trig in Auto mode', () => {
  const rSqrt3 = solveProblem('sqrt(3)', 'auto', DEFAULT_SETTINGS);
  assert.equal(rSqrt3.final_display, '√3');
  assert.equal(rSqrt3.is_exact, true);
  assert.match(String(rSqrt3.decimal_answer), /^1\.73205/);

  const rSqrt8 = solveProblem('sqrt(8)', 'auto', DEFAULT_SETTINGS);
  assert.equal(rSqrt8.final_display, '2√2');
  assert.equal(rSqrt8.is_exact, true);

  const rPi3 = solveProblem('pi/3', 'auto', DEFAULT_SETTINGS);
  assert.equal(rPi3.final_display, 'π/3');
  assert.equal(rPi3.is_exact, true);

  const rPi2 = solveProblem('pi/2', 'auto', DEFAULT_SETTINGS);
  assert.equal(rPi2.final_display, 'π/2');
  assert.equal(rPi2.is_exact, true);

  const r2Pi = solveProblem('2*pi', 'auto', DEFAULT_SETTINGS);
  assert.equal(r2Pi.final_display, '2π');
  assert.equal(r2Pi.is_exact, true);

  const rThird = solveProblem('1/3', 'auto', DEFAULT_SETTINGS);
  assert.equal(rThird.final_display, '1/3');
  assert.equal(rThird.is_exact, true);

  const rRat = solveProblem('1/sqrt(3)', 'auto', DEFAULT_SETTINGS);
  assert.equal(rRat.final_display, '√3/3');
  assert.equal(rRat.is_exact, true);

  const rCbrt = solveProblem('cbrt(3)', 'auto', DEFAULT_SETTINGS);
  assert.equal(rCbrt.final_display, '∛3');
  assert.equal(rCbrt.is_exact, true);

  const rSin = solveProblem('sin(pi/6)', 'auto', { ...DEFAULT_SETTINGS, angleMode: 'radians' });
  assert.equal(rSin.final_display, '1/2');
  assert.equal(rSin.is_exact, true);

  const rCos = solveProblem('cos(pi/3)', 'auto', { ...DEFAULT_SETTINGS, angleMode: 'radians' });
  assert.equal(rCos.final_display, '1/2');
  assert.equal(rCos.is_exact, true);

  const rTan = solveProblem('tan(pi/4)', 'auto', { ...DEFAULT_SETTINGS, angleMode: 'radians' });
  assert.equal(rTan.final_display, '1');
  assert.equal(rTan.is_exact, true);

  const rLog = solveProblem('log(8, 2)', 'auto', DEFAULT_SETTINGS);
  assert.equal(rLog.final_display, '3');
  assert.equal(rLog.is_exact, true);
});

test('acos(0.5) in Degrees keeps exact radian form with degree equivalent', () => {
  const res = solveProblem('acos(0.5)', 'auto', { ...DEFAULT_SETTINGS, angleMode: 'degrees' });
  assert.equal(res.final_display, 'π/3');
  assert.equal(res.degree_equivalent, '60°');
  assert.equal(res.is_exact, true);
});

test('polynomial and quadratic equations preserve exact radical roots', () => {
  const cubic = solveProblem('x^3 - 3*x = 0', 'auto', DEFAULT_SETTINGS);
  assert.match(cubic.final_display, /x₁\s*=\s*−?[-−]?\s*√3/);
  assert.match(cubic.final_display, /x₂\s*=\s*0/);
  assert.match(cubic.final_display, /x₃\s*=\s*√3/);

  const quad = solveProblem('x^2 - 1/3 = 0', 'auto', DEFAULT_SETTINGS);
  assert.match(quad.final_display, /√3\/3/);
});

test('answerMode decimal swaps display to numeric approximation while preserving symbolic backup', () => {
  const dec = solveProblem('sqrt(3)', 'auto', { ...DEFAULT_SETTINGS, answerMode: 'decimal' });
  assert.match(dec.final_display, /^1\.73205/);
  assert.match(dec.final_answer, /sqrt\(3\)|√3/);

  const both = solveProblem('sqrt(3)', 'auto', { ...DEFAULT_SETTINGS, answerMode: 'both' });
  assert.equal(both.final_display, '√3');
  assert.match(String(both.decimal_answer), /^1\.73205/);
});

test('Engineering Studio symbolicInput parses expressions, deg trig, inline units, and affine temps', () => {
  const pi3 = parseEngineeringSymbolicInput('pi/3', { targetUnit: 'rad' });
  assert.equal(pi3.ok, true);
  assert.ok(Math.abs((pi3.convertedValue ?? 0) - Math.PI / 3) < 1e-12);
  assert.equal(pi3.exactDisplay, 'π/3');

  const degTrig = parseEngineeringSymbolicInput('cos(30 deg)', { targetUnit: 'm' });
  assert.equal(degTrig.ok, true);
  assert.ok(Math.abs((degTrig.convertedValue ?? 0) - Math.sqrt(3) / 2) < 1e-12);

  const inlineLen = parseEngineeringSymbolicInput('sqrt(2) m', { targetUnit: 'mm' });
  assert.equal(inlineLen.ok, true);
  assert.ok(Math.abs((inlineLen.convertedValue ?? 0) - Math.SQRT2 * 1000) < 1e-9);

  // Affine temperature conversion (°C -> K and °F -> °C)
  const cToK = parseEngineeringSymbolicInput('100 °C', { targetUnit: 'K' });
  assert.equal(cToK.ok, true);
  assert.ok(Math.abs((cToK.convertedValue ?? 0) - 373.15) < 1e-6);

  const fToC = parseEngineeringSymbolicInput('212 °F', { targetUnit: '°C' });
  assert.equal(fToC.ok, true);
  assert.ok(Math.abs((fToC.convertedValue ?? 0) - 100) < 1e-6);

  // Dimensional mismatch MUST fail
  const mismatch = parseEngineeringSymbolicInput('5 kg', { targetUnit: 'm' });
  assert.equal(mismatch.ok, false);
  assert.match(String(mismatch.error), /Incompatible unit/i);

  // Variable reference
  const withVar = parseEngineeringSymbolicInput('2 * L_beam', {
    targetUnit: 'm',
    sharedVariables: [
      {
        id: 'v1',
        name: 'L_beam',
        toolId: 'force',
        toolTitle: 'Force',
        value: 3,
        unitId: 'm',
        unitLabel: 'm',
        dimensionKey: 'length',
        formatted: '3 m',
        createdAt: new Date().toISOString(),
      },
    ],
  });
  assert.equal(withVar.ok, true);
  assert.equal(withVar.convertedValue, 6);
});

test('searchRegistry concept matching reuses real catalog entries', () => {
  const index = buildSearchIndex([{ label: 'Cubic: x³ − 3x', value: 'x^3 - 3x' }]);

  const torqueHits = searchTensorIndex('torque', index);
  assert.ok(torqueHits.length > 0);
  assert.ok(
    torqueHits.some((h) => /moment|torque/i.test(h.item.title)),
    'Expected moment/torque tool in results'
  );

  const derivHits = searchTensorIndex('derivative', index);
  assert.ok(derivHits.some((h) => /derivative/i.test(h.item.title)));

  const thermoHits = searchTensorIndex('thermal efficiency', index);
  assert.ok(thermoHits.some((h) => /thermodynamic|heat transfer|heat exchanger|carnot|otto|diesel|rankine|efficiency/i.test(h.item.title)));

  assert.equal(detectComputableExpression('sqrt(3) + 1'), 'sqrt(3) + 1');
  assert.equal(detectComputableExpression('torque'), null);
});

test('NotificationQueue handles priority preemption, deduplication, pause, and dismiss', () => {
  const q = new NotificationQueue();
  q.success('Saved');
  assert.equal(q.getSnapshot().active?.message, 'Saved');

  // Error preempts success
  q.error('Division by zero', { input: '1/0', operation: 'auto' });
  assert.equal(q.getSnapshot().active?.kind, 'error');
  assert.equal(q.getSnapshot().active?.count, 1);

  // Deduplication increments count
  q.error('Division by zero', { input: '1/0', operation: 'auto' });
  assert.equal(q.getSnapshot().active?.count, 2);
  assert.equal(q.getSnapshot().recentErrors.length, 1);
  assert.equal(q.getSnapshot().recentErrors[0].count, 2);

  q.setPaused(true);
  assert.equal(q.getSnapshot().paused, true);

  q.dismissActive();
  assert.equal(q.getSnapshot().active, null);
});
