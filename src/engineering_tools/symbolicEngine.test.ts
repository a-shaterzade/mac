import assert from 'node:assert/strict';
import test from 'node:test';
import { formatResultExport } from './shared/engineeringCore';
import {
  buildInputQuantities,
  convertMetricSymbolic,
  convertSymbolicExpressionUnit,
  enrichEngineeringResultWithSymbolics,
} from './shared/symbolicEngine';
import { executeEngineeringTool, getDefaultToolState } from './shared/toolFormDefaults';

test('Mechanics moment preserves exact 100√2 N·m and converts exactly to √2/10 kN·m', () => {
  const state = {
    ...getDefaultToolState('moment'),
    force: 100,
    forceUnit: 'N',
    distance: Math.SQRT2,
    lengthUnit: 'm',
    angleDeg: 90,
    outputMomentUnit: 'N*m',
  };
  const drafts = {
    'moment:scalar_moment:Lever Arm Distance (d)': 'sqrt(2)',
  };

  const res = executeEngineeringTool('moment', 'scalar_moment', state, drafts);
  assert.equal(res.primaryMetric.isExact, true);
  assert.ok(
    res.primaryMetric.symbolicFormatted?.includes('100√2'),
    `Expected 100√2 in ${res.primaryMetric.symbolicFormatted}`
  );
  assert.ok(
    res.primaryMetric.numericFormatted?.startsWith('141.421'),
    `Expected ~141.421 in ${res.primaryMetric.numericFormatted}`
  );

  const inKNm = convertMetricSymbolic(res.primaryMetric, 'kN*m');
  assert.equal(inKNm.isExact, true);
  assert.ok(
    inKNm.symbolicFormatted?.includes('√2/10') || inKNm.symbolicFormatted?.includes('(1/10)√2'),
    `Expected √2/10 in ${inKNm.symbolicFormatted}`
  );
  assert.ok(Math.abs(inKNm.value - 0.141421356237) < 1e-6);
});

test('Electrical ac_dc computes exact ω = 100π rad/s and converts exactly to 3000 rpm', () => {
  const state = {
    ...getDefaultToolState('ac_dc'),
    ampSource: 'peak',
    amplitudeVal: 100,
    voltageUnit: 'V',
    freqOrPeriodKind: 'freq',
    frequency: 50,
    freqUnit: 'Hz',
    phaseDeg: 0,
  };

  const res = executeEngineeringTool('ac_dc', 'sinusoid_rms', state, {});
  const omega = res.secondaryMetrics.find((m) => m.id === 'omega');
  assert.ok(omega, 'Expected omega metric');
  assert.equal(omega.isExact, true);
  assert.ok(
    omega.symbolicFormatted?.includes('100π'),
    `Expected 100π in ${omega.symbolicFormatted}`
  );

  const inRpm = convertMetricSymbolic(omega, 'rpm');
  assert.equal(inRpm.isExact, true);
  assert.equal(inRpm.symbolicFormatted, '3000 rpm');
  assert.ok(Math.abs(inRpm.value - 3000) < 1e-9);
});

test('Centroid circle preserves exact symbolic π³ area when r = 2π', () => {
  const state = {
    ...getDefaultToolState('centroid'),
    simpleShape: 'circle',
    lengthUnit: 'mm',
    dimA: 2 * Math.PI,
  };
  const drafts = {
    'centroid:simple_shape:Radius r': '2*pi',
  };

  const res = executeEngineeringTool('centroid', 'simple_shape', state, drafts);
  const area = res.secondaryMetrics.find((m) => m.id === 'area');
  assert.ok(area, 'Expected area metric');
  assert.equal(area.isExact, true);
  assert.ok(
    area.symbolicFormatted?.includes('4π³') || area.symbolicFormatted?.includes('4π^3'),
    `Expected 4π³ in ${area.symbolicFormatted}`
  );
});

test('Chemical reaction_kinetics first_order preserves exact ln(2)/2 half-life', () => {
  const state = {
    mode: 'first_order',
    cA0: 1,
    kRate: 2,
    time: 1,
    timeUnit: 's',
  };

  const res = executeEngineeringTool('reaction_kinetics', 'first_order', state, {});
  const tHalf = res.secondaryMetrics.find((m) => m.id === 't_half');
  assert.ok(tHalf, 'Expected t_half metric');
  assert.equal(tHalf.isExact, true);
  assert.ok(
    tHalf.symbolicFormatted?.includes('ln(2)/2') || tHalf.symbolicFormatted?.includes('log(2)/2'),
    `Expected ln(2)/2 in ${tHalf.symbolicFormatted}`
  );
});

test('Affine temperature conversions preserve exact offset rules (°C, °F, K)', () => {
  const cToK = convertSymbolicExpressionUnit('0', '°C', 'K');
  assert.equal(cToK.ok, true);
  assert.ok(Math.abs(evalSimpleFrac(cToK.symbolic) - 273.15) < 1e-9);

  const fToC = convertSymbolicExpressionUnit('212', '°F', '°C');
  assert.equal(fToC.ok, true);
  assert.equal(fToC.symbolic, '100');

  const cToF = convertSymbolicExpressionUnit('100', '°C', '°F');
  assert.equal(cToF.ok, true);
  assert.equal(cToF.symbolic, '212');

  const kToC = convertSymbolicExpressionUnit('273.15', 'K', '°C');
  assert.equal(kToC.ok, true);
  assert.equal(kToC.symbolic, '0');
});

function evalSimpleFrac(expr: string): number {
  const m = expr.trim().match(/^(-?\d+)\/(\d+)$/);
  if (m) return Number(m[1]) / Number(m[2]);
  return Number(expr);
}

test('buildInputQuantities preserves 2*pi rad/s symbolic representation independently from numeric', () => {
  const quantities = buildInputQuantities(
    'ac_dc',
    'sinusoid_rms',
    { omega: 2 * Math.PI, omegaUnit: 'rad/s' },
    { 'ac_dc:sinusoid_rms:omega': '2*pi rad/s' }
  );
  assert.ok(quantities.omega);
  assert.equal(quantities.omega.symbolic, '2*pi');
  assert.equal(quantities.omega.unit, 'rad/s');
  assert.equal(quantities.omega.exact, true);
  assert.ok(Math.abs(quantities.omega.numeric - 2 * Math.PI) < 1e-12);
});

test('formatResultExport CSV and JSON include UTF-8 BOM, Symbolic, Numeric, and Exactness metadata', () => {
  const state = {
    ...getDefaultToolState('moment'),
    force: 100,
    forceUnit: 'N',
    distance: Math.SQRT2,
    lengthUnit: 'm',
    angleDeg: 90,
    outputMomentUnit: 'N*m',
  };
  const res = executeEngineeringTool('moment', 'scalar_moment', state, {
    'moment:scalar_moment:Lever Arm Distance (d)': 'sqrt(2)',
  });

  const csv = formatResultExport(res, 'csv');
  assert.ok(csv.startsWith('\uFEFF'), 'Expected UTF-8 BOM for Excel Unicode math support');
  assert.ok(csv.includes('Section,Label,Symbolic,Numeric,Unit,Exactness'));
  assert.ok(csv.includes('Primary Result'));
  assert.ok(csv.includes('100√2'));
  assert.ok(csv.includes('Exact'));

  const json = JSON.parse(formatResultExport(res, 'json'));
  assert.equal(json.primaryMetric.isExact, true);
  assert.ok(json.inputQuantities.distance.symbolic.includes('sqrt(2)'));

  const txt = formatResultExport(res, 'txt');
  assert.ok(txt.includes('100√2'));
});

test('enrichEngineeringResultWithSymbolics is backwards-compatible with empty symbolicDrafts', () => {
  const state = {
    ...getDefaultToolState('force'),
    mass: 10,
    massUnit: 'kg',
    accel: 9.81,
    accelUnit: 'm/s^2',
    outputForceUnit: 'N',
  };
  const res = executeEngineeringTool('force', 'compute_force', state);
  const reEnriched = enrichEngineeringResultWithSymbolics('force', 'compute_force', state, undefined, res);
  assert.ok(Math.abs(reEnriched.primaryMetric.value - 98.1) < 1e-6);
});
