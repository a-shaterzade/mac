import test from 'node:test';
import assert from 'node:assert/strict';
import { solveProblem } from './solver';
import { COMMAND_REGISTRY } from '../services/commandRegistry';
import {
  backspaceInDoc,
  createInitialEditorDoc,
  insertSmartTextInDoc,
  insertTemplateInDoc,
  parseExpressionToEditorDoc,
  shouldAutoStepOutOnKey,
  slotToSolverExpression,
  stepOutInDoc,
} from '../editor/tree';
import { calculateThermoProperties } from '../engineering_tools/thermodynamics/thermoProperties';
import { calculateSpringDesign } from '../engineering_tools/machine_design/springDesign';
import { calculateShaftDesign } from '../engineering_tools/machine_design/shaftDesign';
import { calculateReactionKinetics } from '../engineering_tools/chemical/reactionKinetics';
import { calculateEnergyBalance } from '../engineering_tools/chemical/energyBalance';

function simulateTyping(str: string): string {
  let doc = createInitialEditorDoc('');
  for (const ch of str) {
    if (ch === '^') {
      doc = insertTemplateInDoc(doc, 'pow');
      continue;
    }
    let cur = doc;
    let consumed = false;
    for (let i = 0; i < 4; i++) {
      const a = shouldAutoStepOutOnKey(cur, ch);
      if (!a.stepOut) break;
      doc = stepOutInDoc(doc);
      cur = doc;
      if (a.consumeKey) {
        consumed = true;
        break;
      }
    }
    if (!consumed) doc = insertSmartTextInDoc(doc, ch);
  }
  return slotToSolverExpression(doc.rootSlot);
}

test('f(□) button inserts editable f(x) without any default formula', () => {
  const doc = insertTemplateInDoc(createInitialEditorDoc(''), 'func_f');
  assert.equal(slotToSolverExpression(doc.rootSlot), 'f(x)');
  // Backspace deletes x so user can type another variable like t
  const edited = insertSmartTextInDoc(backspaceInDoc(doc), 't');
  assert.equal(slotToSolverExpression(edited.rootSlot), 'f(t)');
});

test('typing f(x)=(e)^(x) matches paste semantics and renders as f(x) = e^x', () => {
  const typed = simulateTyping('f(x)=(e)^(x)');
  assert.equal(typed, 'f(x)=(e)^(x)');
  const res = solveProblem(typed);
  assert.equal(res.problem_type, 'function_definition');
  assert.equal(res.latex_expression, 'f(x) = e^{x}');
  assert.equal(res.final_display.includes('/x'), false);

  const evalRes = solveProblem('f(x)=e^x, x=2');
  assert.equal(evalRes.problem_type, 'function_eval');
  assert.match(evalRes.final_display, /^7\.389056/);
});

test('mandatory calculation engine regression suite', () => {
  assert.equal(solveProblem('Limit(sin(x)/x, x, 0)').final_display, '1');
  assert.equal(solveProblem('expand((x + 2)^3)').final_display, '8+12x+6x²+x³');
  assert.equal(solveProblem('cbrt(27)').final_display, '3');
  assert.equal(solveProblem('ln(e^3)').final_display, '3');
  assert.equal(solveProblem('diff(ln(x), x)').final_display, '1/x');
  assert.equal(solveProblem('Integral(ln(x), x)').final_display, 'x ln(x) − x + C');
  assert.equal(solveProblem('Sum(x^n/n!, (n, 0, oo))').final_display, 'e^x');
  assert.match(solveProblem('Sum(1/(n^2+1), (n, 1, oo))').final_display, /1\.076674/);
  assert.equal(solveProblem('Laplace(exp(-3*t), t, s)').final_display, '1/(s+3)');
  assert.equal(solveProblem('Laplace(exp(-3t), t, s)').final_display, '1/(s+3)');
  assert.equal(solveProblem('Laplace(sin(2*t), t, s)').final_display, '2/(s²+4)');
  assert.equal(solveProblem('ln(-1)').final_display, 'iπ');
  assert.equal(solveProblem('ln(-1)').latex_expression, '\\ln(-1)');
  assert.equal(solveProblem('ln((-1))').final_display, 'iπ');
  assert.equal(solveProblem('tan(pi/2)').final_display, 'Undefined');
  assert.equal(solveProblem('tan((pi)/(2))').final_display, 'Undefined');
  assert.equal(solveProblem('sin((pi)/(6))').final_display, '1/2');

  const d1 = solveProblem('defint(1/x, x, -1, 1)');
  assert.match(d1.final_display, /Divergent/i);
  assert.ok(d1.warnings.length > 0);

  const d2 = solveProblem('Integral(1/x, (x, -1, 1))');
  assert.match(d2.final_display, /Divergent/i);
  assert.ok(d2.warnings.length > 0);

  assert.equal(solveProblem('range(1/(x^2+1))').final_display, 'Range: (0, 1]');

  const odeRes = solveProblem('ode(-50y, 0, 1, 1, 0.1)');
  assert.ok(odeRes.warnings.some((w) => /instability|stability/i.test(w)));

  const pmf = solveProblem('binompmf(3,10,0.5)');
  assert.ok(Math.abs(Number(pmf.final_answer) - 0.1171875) < 1e-5);
  assert.ok(pmf.steps.some((s) => /C\(10,\s*3\)|binom/.test(`${s.expression} ${s.latex}`)));

  const cdf = solveProblem('binomcdf(3,10,0.5)');
  assert.ok(Math.abs(Number(cdf.final_answer) - 0.171875) < 1e-5);

  assert.throws(() => solveProblem('foo(3)'), (err: any) => err?.code === 'UNKNOWN_FUNCTION');
});

test('no generic boilerplate rationale appears in CalculationTrace', () => {
  for (const expr of ['diff(ln(x), x)', 'Integral(ln(x), x)', 'binompmf(3,10,0.5)', 'Limit(sin(x)/x, x, 0)', 'expand((x + 2)^3)']) {
    const res = solveProblem(expr);
    assert.equal(JSON.stringify(res).includes('Consolidates intermediate results'), false, `boilerplate leaked for ${expr}`);
  }
});

test('ALL 136 Implemented commands have 100% Math Editor typing-vs-paste parity', () => {
  const impl = COMMAND_REGISTRY.filter((c) => c.status === 'Implemented' && c.example);
  assert.equal(impl.length, 136);
  const failures: string[] = [];
  for (const cmd of impl) {
    const raw = cmd.example!;
    const typedExpr = simulateTyping(raw);
    const pastedExpr = slotToSolverExpression(parseExpressionToEditorDoc(raw).rootSlot);
    try {
      const tDisp = solveProblem(typedExpr).final_display;
      const pDisp = solveProblem(pastedExpr).final_display;
      if (tDisp !== pDisp) {
        failures.push(`[${cmd.command}] mismatch: typed="${tDisp}" vs pasted="${pDisp}"`);
      }
    } catch (e: any) {
      failures.push(`[${cmd.command}] raw="${raw}" typed="${typedExpr}" pasted="${pastedExpr}" err="${e.message}"`);
    }
  }
  assert.deepEqual(failures, []);
});

test('Engineering Studio fixes: NIST steam 25C, torsion rate units, Arrhenius scientific notation, energy balance units', () => {
  const steam = calculateThermoProperties({
    substanceId: 'steam_saturated',
    temperature: 25,
    tempUnit: '°C',
    pressure: '' as unknown as number,
    pressureUnit: 'kPa',
    ...({ qualityX: 1 } as object),
  });
  const pSat = steam.secondaryMetrics.find((m) => m.id === 'psat');
  assert.ok(pSat && Math.abs(pSat.value - 3.1698) < 0.005);

  const spring = calculateSpringDesign({ mode: 'torsion_spring', wireDia: 2, meanDia: 20, activeCoils: 5, modulusE: 200, torque: 1 });
  assert.equal(spring.primaryMetric.unitId, 'N·m/rad');

  const shaft = calculateShaftDesign({ mode: 'solid_shaft', outerDia: 40, length: 1, shearModulus: 79, torque: 200 });
  const kt = shaft.secondaryMetrics.find((m) => m.id === 'k_t');
  assert.equal(kt?.unitId, 'N·m/rad');

  const arrh = calculateReactionKinetics({ mode: 'arrhenius', preExpA: 1e10, eaKJPerMol: 100, temperature: 300, tempUnit: 'K' });
  const boltz = arrh.secondaryMetrics.find((m) => m.id === 'exp_term');
  assert.ok(boltz && boltz.formatted !== '0' && /e-/i.test(boltz.formatted));

  const mix = calculateEnergyBalance({ mode: 'adiabatic_mix', m1: 2, cp1: 4.18, t1: 20, m2: 1, cp2: 4.18, t2: 80, tempUnit: '°C' });
  assert.equal(mix.primaryMetric.unitId, '°C');
  const sens = calculateEnergyBalance({ mode: 'sensible_heat', massFlow: 1, cp: 4.18, tIn: 20, tOut: 50, tempUnit: '°C' });
  assert.equal(sens.secondaryMetrics.find((m) => m.id === 'dT')?.unitId, 'K');
});
