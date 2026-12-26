import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeFunction,
  computeMeasurements,
  findIntersections,
} from './functionAnalysis';
import {
  rootBisection,
  rootNewton,
  rootSecant,
  solveBVPShooting,
  solveRK4,
} from './advancedCalculus';
import {
  choleskyDecomposition,
  conditionAnalysis,
  qrDecomposition,
  solveAxEqB,
  svdDecomposition,
} from './advancedLinearAlgebra';
import { normalCDF, normalInv, normalPDF } from './advancedStats';
import { solveProblem } from './solver';

test('functionAnalysis detects roots, extrema, inflection, parity for x^3 - 3x', () => {
  const rep = analyzeFunction('x^3 - 3*x', { xMin: -5, xMax: 5 });
  assert.equal(rep.valid, true);
  assert.equal(rep.parity, 'odd');
  assert.equal(rep.roots.length, 3);
  assert.ok(Math.abs(rep.roots[0].x + Math.sqrt(3)) < 1e-3);
  assert.ok(Math.abs(rep.roots[1].x) < 1e-3);
  assert.ok(Math.abs(rep.roots[2].x - Math.sqrt(3)) < 1e-3);
  assert.equal(rep.localExtrema.length, 2);
  assert.equal(rep.inflectionPoints.length, 1);
  assert.ok(Math.abs(rep.inflectionPoints[0].x) < 1e-2);
});

test('functionAnalysis detects vertical and oblique asymptotes for (x^2 - 1)/(x - 2)', () => {
  const rep = analyzeFunction('(x^2 - 1)/(x - 2)', { xMin: -10, xMax: 10 });
  assert.equal(rep.valid, true);
  assert.ok(rep.asymptotes.some((a) => a.kind === 'vertical' && Math.abs((a.value ?? 0) - 2) < 1e-2));
  assert.ok(rep.asymptotes.some((a) => a.kind === 'oblique' && Math.abs((a.slope ?? 0) - 1) < 1e-2 && Math.abs((a.intercept ?? 0) - 2) < 1e-2));
  assert.ok(rep.discontinuities.some((d) => d.kind === 'infinite' && Math.abs(d.x - 2) < 1e-2));
});

test('functionAnalysis detects removable discontinuity (hole) and periodicity', () => {
  const hole = analyzeFunction('(x^2 - 4)/(x - 2)', { xMin: -5, xMax: 5 });
  assert.ok(hole.discontinuities.some((d) => d.kind === 'removable' && Math.abs(d.x - 2) < 1e-2));

  const trig = analyzeFunction('sin(x)', { xMin: -10, xMax: 10 });
  assert.equal(trig.parity, 'odd');
  assert.equal(trig.periodicity.isPeriodic, true);
  assert.ok(Math.abs((trig.periodicity.period ?? 0) - 2 * Math.PI) < 1e-2);
});

test('findIntersections and computeMeasurements yield accurate numeric values', () => {
  const pts = findIntersections('x^2', '2*x + 3', -5, 5);
  assert.equal(pts.length, 2);
  assert.ok(Math.abs(pts[0].x + 1) < 1e-3);
  assert.ok(Math.abs(pts[1].x - 3) < 1e-3);

  const meas = computeMeasurements('x^2', { a: 0, b: 1, x0: 2 });
  assert.equal(meas.valid, true);
  assert.ok(Math.abs((meas.signedArea ?? 0) - 1 / 3) < 1e-4);
  assert.ok(Math.abs((meas.volumeRevX ?? 0) - Math.PI / 5) < 1e-4);
  assert.ok(Math.abs((meas.fx0 ?? 0) - 4) < 1e-4);
  assert.ok(Math.abs((meas.slopeAtX0 ?? 0) - 4) < 1e-3);
  assert.equal(meas.tangentEquation, 'y = 4x − 4');
});

test('ODE RK4 and BVP shooting match analytical solutions', () => {
  // y' = y, y(0) = 1 => y(1) = e
  const ivp = solveRK4('y', 0, 1, 1, 0.01);
  assert.ok(Math.abs(ivp.yEnd - Math.E) < 1e-6);

  // y'' = -y, y(0) = 0, y(pi/2) = 1 => y(t) = sin(t), y'(0) = 1
  const bvp = solveBVPShooting('-y', 0, 0, Math.PI / 2, 1);
  assert.equal(bvp.converged, true);
  assert.ok(Math.abs(bvp.v0 - 1) < 1e-4);
});

test('numerical root finders (bisection, newton, secant) converge cleanly', () => {
  const target = 1.5213797068; // root of x^3 - x - 2 = 0
  const b = rootBisection('x^3 - x - 2', 1, 2);
  const n = rootNewton('x^3 - x - 2', 1.5);
  const s = rootSecant('x^3 - x - 2', 1, 2);
  assert.equal(b.converged, true);
  assert.equal(n.converged, true);
  assert.equal(s.converged, true);
  assert.ok(Math.abs(b.root - target) < 1e-6);
  assert.ok(Math.abs(n.root - target) < 1e-6);
  assert.ok(Math.abs(s.root - target) < 1e-6);
});

test('advanced linear algebra: QR, Cholesky, SVD, condition, and Ax=b', () => {
  const SPD = [
    [4, 1],
    [1, 3],
  ];
  const qr = qrDecomposition(SPD);
  assert.ok(qr.orthoError < 1e-10);
  assert.ok(qr.reconError < 1e-10);

  const ch = choleskyDecomposition(SPD);
  assert.equal(ch.ok, true);
  assert.ok((ch.reconError ?? 1) < 1e-10);

  const notSPD = choleskyDecomposition([
    [1, 2],
    [2, 1],
  ]);
  assert.equal(notSPD.ok, false);

  const svd = svdDecomposition([
    [3, 1],
    [1, 3],
  ]);
  assert.ok(svd.reconError < 1e-10);
  assert.ok(Math.abs(svd.S[0] - 4) < 1e-8);
  assert.ok(Math.abs(svd.S[1] - 2) < 1e-8);

  const cond = conditionAnalysis([
    [1, 0],
    [0, 1],
  ]);
  assert.ok(Math.abs(cond.cond2 - 1) < 1e-8);
  assert.equal(cond.isSingular, false);

  const sol = solveAxEqB(
    [
      [2, 1],
      [1, 3],
    ],
    [5, 7]
  );
  assert.equal(sol.ok, true);
  assert.ok(Math.abs((sol.x?.[0] ?? 0) - 1.6) < 1e-8);
  assert.ok(Math.abs((sol.x?.[1] ?? 0) - 1.8) < 1e-8);
  assert.ok((sol.residualNorm ?? 1) < 1e-10);
});

test('advanced statistics PDF vs CDF and regression via solver dispatch', () => {
  assert.ok(Math.abs(normalPDF(0, 0, 1) - 1 / Math.sqrt(2 * Math.PI)) < 1e-6);
  assert.ok(Math.abs(normalCDF(1.9599639845, 0, 1) - 0.975) < 1e-5);
  assert.ok(Math.abs(normalInv(0.975, 0, 1) - 1.95996) < 1e-3);

  const dbl = solveProblem('dblint(x^2 + y^2, 0, 1, 0, 1)', 'auto', {}, { includeGraph: false });
  assert.ok(dbl.final_answer.includes('0.6666'));

  const grad = solveProblem('grad(x^2*y + z^3, [x, y, z])', 'auto', {}, { includeGraph: false });
  assert.equal(grad.success, true);

  const div = solveProblem('divergence([x^2, y^2, z^2], [x, y, z])', 'auto', {}, { includeGraph: false });
  assert.equal(div.success, true);

  const curl = solveProblem('curl([y*z, x*z, x*y], [x, y, z])', 'auto', {}, { includeGraph: false });
  assert.ok(curl.final_answer.includes('0, 0, 0'));

  const qrRes = solveProblem('Matrix([[4, 1], [1, 3]])', 'qr', {}, { includeGraph: false });
  assert.equal(qrRes.success, true);

  const tRes = solveProblem('ttest([12, 14, 15, 13, 16], 12)', 'auto', {}, { includeGraph: false });
  assert.equal(tRes.success, true);

  const prRes = solveProblem('polyreg([1, 2, 3, 4, 5], [2, 5, 10, 17, 26], 2)', 'auto', {}, { includeGraph: true });
  assert.equal(prRes.success, true);
  assert.ok(prRes.graph !== null);

  const anovaRes = solveProblem('anova([5, 6, 7], [8, 9, 10], [12, 14, 13])', 'auto', {}, { includeGraph: false });
  assert.equal(anovaRes.success, true);
});
