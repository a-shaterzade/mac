import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeFunction, formatIntervalsList } from './functionAnalysis';
import { computeRobustYRange, isLogYScaleValid, sampleAdaptiveCurve } from './graphing';

test('Global analysis of -x^3 + 3*x^2 + 2 is exact and completely viewport-independent', () => {
  const wide = analyzeFunction('-x^3 + 3*x^2 + 2', { xMin: -10, xMax: 10 });
  const narrow = analyzeFunction('-x^3 + 3*x^2 + 2', { xMin: 0, xMax: 2 });

  assert.equal(wide.valid, true);
  assert.equal(narrow.valid, true);

  // Domain & Range are exact analytical (−∞, +∞) with NO "(sampled)"
  assert.equal(wide.domain.display, '(−∞, +∞)');
  assert.equal(wide.domain.method, 'analytical');
  assert.equal(wide.range.display, '(−∞, +∞)');
  assert.equal(wide.range.method, 'analytical');
  assert.equal(wide.range.display.includes('sampled'), false);

  // Identical across narrow viewport [0, 2] and wide viewport [-10, 10]
  assert.equal(narrow.domain.display, wide.domain.display);
  assert.equal(narrow.range.display, wide.range.display);
  assert.equal(formatIntervalsList(narrow.increasingIntervals, 2), '(0, 2)');
  assert.equal(formatIntervalsList(wide.increasingIntervals, 2), '(0, 2)');
  assert.equal(formatIntervalsList(wide.decreasingIntervals, 2), '(−∞, 0) ∪ (2, +∞)');
  assert.equal(formatIntervalsList(narrow.decreasingIntervals, 2), '(−∞, 0) ∪ (2, +∞)');
  assert.equal(formatIntervalsList(wide.concaveUpIntervals, 2), '(−∞, 1)');
  assert.equal(formatIntervalsList(wide.concaveDownIntervals, 2), '(1, +∞)');
  assert.equal(formatIntervalsList(narrow.concaveUpIntervals, 2), '(−∞, 1)');
  assert.equal(formatIntervalsList(narrow.concaveDownIntervals, 2), '(1, +∞)');

  // Root ≈ 3.195823345 must still appear even when viewport is [0, 2]!
  assert.equal(wide.roots.length, 1);
  assert.equal(narrow.roots.length, 1);
  assert.ok(Math.abs(wide.roots[0].x - 3.195823345) < 1e-4, `Root was ${wide.roots[0].x}`);
  assert.ok(Math.abs(narrow.roots[0].x - wide.roots[0].x) < 1e-7);

  // Sign Analysis
  assert.equal(wide.signPositiveIntervals.length, 1);
  assert.equal(wide.signPositiveIntervals[0].from, null);
  assert.ok(Math.abs((wide.signPositiveIntervals[0].to ?? 0) - 3.195823345) < 1e-4);
  assert.equal(wide.signNegativeIntervals.length, 1);
  assert.ok(Math.abs((wide.signNegativeIntervals[0].from ?? 0) - 3.195823345) < 1e-4);
  assert.equal(wide.signNegativeIntervals[0].to, null);

  // Local extrema: min (0, 2), max (2, 6)
  const localMin = wide.localExtrema.find((e) => e.kind === 'local min');
  const localMax = wide.localExtrema.find((e) => e.kind === 'local max');
  assert.ok(localMin && Math.abs(localMin.x - 0) < 1e-4 && Math.abs(localMin.y - 2) < 1e-4);
  assert.ok(localMax && Math.abs(localMax.x - 2) < 1e-4 && Math.abs(localMax.y - 6) < 1e-4);

  // Inflection point: (1, 4)
  assert.equal(wide.inflectionPoints.length, 1);
  assert.ok(Math.abs(wide.inflectionPoints[0].x - 1) < 1e-4);
  assert.ok(Math.abs(wide.inflectionPoints[0].y - 4) < 1e-4);

  // Intelligent viewport frames key features instead of blindly using [-10, 10]
  assert.ok(wide.recommendedViewport.xMin < 0 && wide.recommendedViewport.xMin > -5);
  assert.ok(wide.recommendedViewport.xMax > 3.2 && wide.recommendedViewport.xMax < 8);
});

test('Even polynomial global range is exact analytical', () => {
  const rep = analyzeFunction('x^2 - 4');
  assert.equal(rep.domain.display, '(−∞, +∞)');
  assert.equal(rep.range.display, '[−4, +∞)');
  assert.equal(rep.range.method, 'analytical');
  assert.equal(rep.roots.length, 2);
});

test('Rational function 1/(x-2) has exact analytical domain & asymptotes', () => {
  const rep = analyzeFunction('1/(x-2)');
  assert.equal(rep.domain.display, '(−∞, 2) ∪ (2, +∞)');
  assert.equal(rep.domain.method, 'analytical');
  const vAsym = rep.asymptotes.find((a) => a.kind === 'vertical');
  const hAsym = rep.asymptotes.find((a) => a.kind === 'horizontal');
  assert.ok(vAsym && Math.abs((vAsym.value ?? 0) - 2) < 1e-4);
  assert.ok(hAsym && Math.abs(hAsym.value ?? 999) < 1e-4);
});

test('Radical sqrt(x-3) and logarithm ln(x) analytical domains & ranges', () => {
  const sq = analyzeFunction('sqrt(x-3)');
  assert.equal(sq.domain.display, '[3, +∞)');
  assert.equal(sq.domain.method, 'analytical');
  assert.equal(sq.range.display, '[0, +∞)');
  assert.equal(sq.range.method, 'analytical');

  const lg = analyzeFunction('ln(x)');
  assert.equal(lg.domain.display, '(0, +∞)');
  assert.equal(lg.domain.method, 'analytical');
  assert.equal(lg.range.display, '(−∞, +∞)');
  assert.equal(lg.range.method, 'analytical');
});

test('Adaptive sampling splits discontinuities cleanly and smart Y scaling resists asymptote spikes', () => {
  const sample = sampleAdaptiveCurve((x) => 1 / (x - 2), -3, 7, {
    discontinuityXs: [2],
  });
  assert.ok(sample.y.includes(null), 'Expected null gap at discontinuity x = 2');

  const yRange = computeRobustYRange(sample.finiteYs, []);
  assert.ok(yRange.yMax < 50 && yRange.yMin > -50, `Robust Y range exploded: ${JSON.stringify(yRange)}`);
});

test('Log Y scale guard rejects zero and negative values', () => {
  assert.equal(isLogYScaleValid([1, 2, 10]), true);
  assert.equal(isLogYScaleValid([0, 2, 10]), false);
  assert.equal(isLogYScaleValid([-1, 2, 10]), false);
  assert.equal(isLogYScaleValid([null, undefined]), false);
});
