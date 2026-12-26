import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UNIT_CATEGORIES,
  detectUnitExpression,
  parseUnitSpec,
  solvePhysicalExpression,
} from './units';
import { solveProblem } from './solver';

test('UNIT_CATEGORIES exposes all 14 requested physical unit categories', () => {
  const names = UNIT_CATEGORIES.map((c) => c.name);
  assert.deepEqual(names, [
    'Length',
    'Mass',
    'Time',
    'Velocity',
    'Acceleration',
    'Force',
    'Energy',
    'Power',
    'Pressure',
    'Temperature',
    'Volume',
    'Angle',
    'Area',
    'Density',
  ]);
});

test('automatic SI conversions and addition/subtraction dimensional rules', () => {
  const sumLen = solvePhysicalExpression('5 m + 30 cm');
  assert.equal(sumLen.final_answer, '5.3 m');
  assert.equal(sumLen.unit_info?.autoUnit, 'm');

  const divVel = solvePhysicalExpression('120 km / 2 h', { decimalPrecision: 4 });
  assert.equal(divVel.final_answer, '16.6667 m/s');
  assert.equal(divVel.fraction_answer, '50/3 m/s');

  const convVel = solvePhysicalExpression('60 km/h', { decimalPrecision: 4 });
  assert.equal(convVel.final_answer, '16.6667 m/s');

  const velBracket = solvePhysicalExpression('(120[km])/(2[h])', { decimalPrecision: 4 }, { unitMode: 'custom', targetUnit: 'km/h' });
  assert.equal(velBracket.final_answer, '60 km/h');

  assert.throws(
    () => solvePhysicalExpression('5 kg + 3 m'),
    /Dimensional mismatch/i
  );
});

test('multiplication, division, derived units, powers, and roots enforce dimensions', () => {
  assert.equal(solvePhysicalExpression('10 N * 2 m').final_answer, '20 J');
  assert.equal(solvePhysicalExpression('100 m / 5 s').final_answer, '20 m/s');
  assert.equal(solvePhysicalExpression('(3 m)^2').final_answer, '9 m²');
  assert.equal(solvePhysicalExpression('sqrt(16 m^2)').final_answer, '4 m');
  assert.equal(solvePhysicalExpression('600 J / 30 s').final_answer, '20 W');
  assert.equal(solvePhysicalExpression('5 kg * 2 m / (1 s)^2').final_answer, '10 N');
  assert.equal(solvePhysicalExpression('5 kg * 4 m / 2 s').final_answer, '10 kg·m/s');

  // Custom derived output units
  const asNm = solvePhysicalExpression('10 N * 2 m', {}, { unitMode: 'custom', targetUnit: 'N*m' });
  assert.equal(asNm.final_answer, '20 N·m');

  const asKgms2 = solvePhysicalExpression('10 N * 2 m', {}, { unitMode: 'custom', targetUnit: 'kg*m^2/s^2' });
  assert.equal(asKgms2.final_answer, '20 kg·m²/s²');

  assert.throws(
    () => solvePhysicalExpression('sqrt(9 m)'),
    /fractional/i
  );
});

test('affine temperature conversions and delta-T arithmetic rules work accurately', () => {
  const cToK = solvePhysicalExpression('25 °C');
  assert.equal(cToK.final_answer, '298.15 K');

  const cToF = solvePhysicalExpression('25 °C', {}, { unitMode: 'custom', targetUnit: '°F' });
  assert.equal(cToF.final_answer, '77 °F');

  const deltaK = solvePhysicalExpression('100 °C - 20 °C');
  assert.equal(deltaK.final_answer, '80 K (ΔT)');
  assert.equal(deltaK.unit_info?.tempKind, 'delta');

  const deltaC = solvePhysicalExpression('100 °C - 20 °C', {}, { unitMode: 'custom', targetUnit: '°C' });
  assert.equal(deltaC.final_answer, '80 °C (ΔT)');

  const deltaF = solvePhysicalExpression('100 °C - 20 °C', {}, { unitMode: 'custom', targetUnit: '°F' });
  assert.equal(deltaF.final_answer, '144 °F (ΔT)');

  const shiftTemp = solvePhysicalExpression('25 °C + (10 °C - 0 °C)', {}, { unitMode: 'custom', targetUnit: '°C' });
  assert.equal(shiftTemp.final_answer, '35 °C');

  assert.throws(
    () => solvePhysicalExpression('20 °C + 30 °C'),
    /cannot add two absolute temperatures/i
  );
});

test('invalid custom target unit raises conversion error', () => {
  assert.throws(
    () => solvePhysicalExpression('120 km / 2 h', {}, { unitMode: 'custom', targetUnit: 'kg' }),
    /incompatible physical dimensions/i
  );
  assert.throws(() => parseUnitSpec('foobar'), /Unknown unit/i);
});

test('unit detection does not hijack regular algebraic, complex, or calculus expressions', () => {
  assert.equal(detectUnitExpression('x^3 + 2x^2 - 5x + 1'), false);
  assert.equal(detectUnitExpression('(3+4*I)*(1-2*I)'), false);
  assert.equal(detectUnitExpression('Matrix([[1, 2], [3, 4]])'), false);
  assert.equal(detectUnitExpression('m*x + b = y'), false);
  assert.equal(detectUnitExpression('5 m + 30 cm'), true);

  const symRes = solveProblem('x^3 + 2x^2 - 5x + 1', 'derivative');
  assert.equal(symRes.problem_type !== 'physical_units', true);
  assert.equal(symRes.final_display, '-5+4x+3x²');
});
