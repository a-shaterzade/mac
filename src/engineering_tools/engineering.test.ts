import test from 'node:test';
import assert from 'node:assert/strict';

import { calculateForce } from './mechanics/force';
import { calculateMoment } from './mechanics/moment';
import { calculateStatics } from './mechanics/statics';
import { calculateCentroid } from './mechanics/centroid';
import { calculateMomentOfInertia } from './mechanics/momentOfInertia';
import { calculateKinematics } from './mechanics/kinematics';
import { calculateWorkEnergy } from './mechanics/workEnergy';
import { calculateMomentumImpulse } from './mechanics/momentumImpulse';
import { calculateFriction } from './mechanics/friction';
import { calculateRotationalDynamics } from './mechanics/rotationalDynamics';
import { calculateOhmsLaw } from './electrical/ohmsLaw';
import { calculateSeriesParallel } from './electrical/circuits';
import { calculateACDC } from './electrical/acdc';
import { calculateImpedance } from './electrical/impedance';
import { calculateElectricalPower } from './electrical/power';
import { calculateKirchhoff } from './electrical/kirchhoff';
import { calculateNodalAnalysis } from './electrical/nodalAnalysis';
import { calculateMeshAnalysis } from './electrical/meshAnalysis';
import { calculateTransientCircuits } from './electrical/transient';
import { calculateTransformer } from './electrical/transformer';
import { calculateFilters } from './electrical/filters';
import { calculateThreePhaseAdvanced } from './electrical/threePhaseAdvanced';
import { calculateMotor } from './electrical/motor';
import { calculateCableSizing } from './electrical/cableSizing';
import { calculateProtection } from './electrical/protection';
import { calculateGasLaws } from './thermodynamics/gasLaws';
import { calculateThermoProperties } from './thermodynamics/thermoProperties';
import { calculateHeatTransfer } from './thermodynamics/heatTransfer';
import { calculateThermoCycle } from './thermodynamics/thermoCycles';
import { calculateFluidMechanics } from './thermodynamics/fluidMechanics';
import { calculatePumpsTurbines } from './thermodynamics/pumpsTurbines';
import { calculateHeatExchanger } from './thermodynamics/heatExchanger';
import { calculateRefrigerationHVAC } from './thermodynamics/refrigerationHvac';
import { calculateShaftDesign } from './machine_design/shaftDesign';
import { calculateGear } from './machine_design/gearCalculator';
import { calculateBearing } from './machine_design/bearingCalculator';
import { calculateSpringDesign } from './machine_design/springDesign';
import { calculateBeltChainDrive } from './machine_design/beltChainDrive';
import { calculateClutchBrake } from './machine_design/clutchBrake';
import { calculatePowerTransmission } from './machine_design/powerTransmission';
import { calculateStoichiometry } from './chemical/stoichiometry';
import { calculateMassBalance } from './chemical/massBalance';
import { calculateEnergyBalance } from './chemical/energyBalance';
import { calculateConcentration } from './chemical/concentration';
import { calculateDilution } from './chemical/dilution';
import { calculateReactionKinetics } from './chemical/reactionKinetics';
import { calculateChemicalEquilibrium } from './chemical/chemicalEquilibrium';
import { calculateReactor } from './chemical/reactorCalculator';
import { calculateDistillation } from './chemical/distillation';
import { calculateGasMixture } from './chemical/gasMixture';
import { formatResultExport } from './shared/engineeringCore';
import { EngineeringValidationError, convertBetweenUnits, formatValueForCalculator } from './shared/unitBridge';
import { executeEngineeringTool, getDefaultToolState } from './shared/toolFormDefaults';
import {
  DISCIPLINES,
  ENGINEERING_TOOL_CATALOG,
  SUBCATEGORIES,
  getSubcategoriesForDiscipline,
  getToolsForSubcategory,
} from './registry';
import { solveProblem } from '../math_engine/solver';
import { parseExpressionToEditorDoc, slotToSolverExpression } from '../editor/tree';

test('Registry exports strictly 50 engineering tools across 5 disciplines (no Civil & Structural)', () => {
  assert.equal(DISCIPLINES.length, 5);
  assert.deepEqual(
    DISCIPLINES.map((d) => d.id),
    ['mechanics', 'electrical', 'thermodynamics', 'machine_design', 'chemical']
  );
  assert.equal(ENGINEERING_TOOL_CATALOG.length, 50);

  const byDisc = ENGINEERING_TOOL_CATALOG.reduce<Record<string, number>>((acc, t) => {
    acc[t.discipline] = (acc[t.discipline] || 0) + 1;
    return acc;
  }, {});
  assert.equal(byDisc.mechanics, 10);
  assert.equal(byDisc.electrical, 15);
  assert.equal(byDisc.thermodynamics, 8);
  assert.equal(byDisc.machine_design, 7);
  assert.equal(byDisc.chemical, 10);

  for (const t of ENGINEERING_TOOL_CATALOG) {
    assert.ok(!/civil|structural|beam_analysis/i.test(`${t.id} ${t.discipline} ${t.title}`));
  }

  // Hierarchy invariants: 15 subcategories, zero duplicate tool IDs, every tool mapped to valid subcategory of its discipline
  assert.equal(SUBCATEGORIES.length, 15);
  const uniqueIds = new Set(ENGINEERING_TOOL_CATALOG.map((t) => t.id));
  assert.equal(uniqueIds.size, 50, 'All 50 tool IDs must be unique');

  const uniqueSubIds = new Set(SUBCATEGORIES.map((s) => s.id));
  assert.equal(uniqueSubIds.size, 15, 'All 15 subcategory IDs must be unique');

  const subById = new Map(SUBCATEGORIES.map((s) => [s.id, s]));
  for (const t of ENGINEERING_TOOL_CATALOG) {
    const sub = subById.get(t.subcategory);
    assert.ok(sub, `Tool ${t.id} references unknown subcategory ${t.subcategory}`);
    assert.equal(
      sub.discipline,
      t.discipline,
      `Tool ${t.id} subcategory ${t.subcategory} belongs to ${sub.discipline}, not ${t.discipline}`
    );
  }

  let totalViaHierarchy = 0;
  for (const disc of DISCIPLINES) {
    const subs = getSubcategoriesForDiscipline(disc.id);
    assert.ok(subs.length >= 2, `Discipline ${disc.id} should have at least 2 subcategories`);
    for (const s of subs) {
      const tools = getToolsForSubcategory(s.id);
      assert.ok(tools.length >= 1, `Subcategory ${s.id} must contain at least 1 tool`);
      totalViaHierarchy += tools.length;
    }
  }
  assert.equal(totalViaHierarchy, 50);
});

test('Mechanics (1-5 core) — Force, Moment, Statics, Centroid, Moment of Inertia', () => {
  const f1 = calculateForce({
    mode: 'compute_force',
    mass: 10, massUnit: 'kg', accel: 9.81, accelUnit: 'm/s^2',
    force: 0, forceUnit: 'N', outputForceUnit: 'N', outputMassUnit: 'kg', outputAccelUnit: 'm/s^2',
    compInputKind: 'angles', thetaXDeg: 60, thetaYDeg: 60, thetaZDeg: 45, fx: 0, fy: 0, fz: 0,
  });
  assert.ok(Math.abs(f1.primaryMetric.value - 98.1) < 1e-6);

  const f3d = calculateForce({
    mode: 'components_3d',
    mass: 1, massUnit: 'kg', accel: 1, accelUnit: 'm/s^2',
    force: 100, forceUnit: 'N', outputForceUnit: 'N', outputMassUnit: 'kg', outputAccelUnit: 'm/s^2',
    compInputKind: 'vector', thetaXDeg: 0, thetaYDeg: 0, thetaZDeg: 0, fx: 3, fy: 4, fz: 12,
  });
  assert.ok(Math.abs(f3d.primaryMetric.value - 13) < 1e-9);

  const m2 = calculateMoment({
    mode: 'scalar_moment',
    force: 200, forceUnit: 'N', distance: 0.5, lengthUnit: 'm', angleDeg: 30,
    moment: 0, momentUnit: 'N*m', outputMomentUnit: 'N*m',
    rx: 0, ry: 0, rz: 0, px: 0, py: 0, pz: 0, ox: 0, oy: 0, oz: 0, fx: 0, fy: 0, fz: 0,
  });
  assert.ok(Math.abs(m2.primaryMetric.value - 50) < 1e-6);

  const st = calculateStatics({
    mode: 'support_reactions',
    forceUnit: 'kN', lengthUnit: 'm', momentUnit: 'kN*m', lineLoadUnit: 'kN/m',
    forces2D: [], freeMoments2D: [], forces3D: [], freeMoments3D: [],
    spanLength: 6, supportAPos: 0, supportBPos: 6,
    loads: [{ kind: 'point', magnitude: 10, posA: 3 }],
  });
  assert.ok(Math.abs(st.primaryMetric.value - 5) < 1e-6);

  const c = calculateCentroid({
    mode: 'composite_2d',
    lengthUnit: 'mm', massUnit: 'kg', simpleShape: 'rectangle', dimA: 100, dimB: 50,
    elements2D: [
      { kind: 'rectangle', sign: 1, width: 100, height: 100, cx: 50, cy: 50 },
      { kind: 'circle', sign: -1, width: 10, height: 10, cx: 50, cy: 50 },
    ],
    masses3D: [],
  });
  assert.ok(Math.abs(c.primaryMetric.value - 50) < 1e-6);

  const moi = calculateMomentOfInertia({
    mode: 'standard_section',
    lengthUnit: 'mm', massUnit: 'kg', inertiaAreaUnit: 'mm^4', sectionShape: 'rectangle',
    b: 100, h: 200, tf: 10, tw: 8,
    icValue: 0, icUnit: 'mm^4', areaOrMass: 0, areaOrMassKind: 'area', areaUnit: 'mm^2', offsetD: 0,
    elements2D: [], massBody: 'solid_cylinder', massVal: 10, dim1: 100, dim2: 50,
  });
  assert.ok(Math.abs(moi.primaryMetric.value - (100 * Math.pow(200, 3)) / 12) < 1e-1);
});

test('Mechanics (6-10 new) — Kinematics, Work-Energy, Momentum, Friction, Rotational Dynamics', () => {
  const proj = calculateKinematics({
    mode: 'projectile',
    v0: 20, vUnit: 'm/s', angleDeg: 45, y0: 0, xUnit: 'm', g: 9.81,
  });
  assert.ok(Math.abs(proj.primaryMetric.value - (400 / 9.81)) < 0.05);
  assert.ok(proj.chart && proj.chart.traces.length >= 1);

  const ke = calculateWorkEnergy({
    mode: 'kinetic',
    mass: 4, massUnit: 'kg', velocity: 5, vUnit: 'm/s',
  });
  assert.ok(Math.abs(ke.primaryMetric.value - 50) < 1e-6);

  const col = calculateMomentumImpulse({
    mode: 'collision_1d_elastic',
    m1: 2, m2: 2, massUnit: 'kg', v1: 6, v2: 0, vUnit: 'm/s', e: 1,
  });
  assert.ok(Math.abs(col.primaryMetric.value - 0) < 1e-6);
  assert.ok(Math.abs((col.secondaryMetrics.find((m) => m.id === 'v2f')?.value ?? 0) - 6) < 1e-6);

  const fr = calculateFriction({
    mode: 'horizontal',
    muS: 0.5, muK: 0.3, normalForce: 100, forceUnit: 'N', appliedForce: 60, mass: 10, massUnit: 'kg',
  });
  assert.ok(Math.abs(fr.primaryMetric.value - 50) < 1e-6);

  const rot = calculateRotationalDynamics({
    mode: 'torque_inertia',
    inertiaI: 2, alpha: 5, omega: 10, wUnit: 'rad/s',
  });
  assert.ok(Math.abs(rot.primaryMetric.value - 10) < 1e-6);
});

test('Electrical & Electronics (15 tools) — Core + Kirchhoff, Nodal, Mesh, Transient, Transformer, Filters, 3Ph, Motor, Cable, Protection', () => {
  const ohm = calculateOhmsLaw({
    mode: 'given_IR', voltage: 0, voltageUnit: 'V', current: 200, currentUnit: 'mA',
    resistance: 1, resistanceUnit: 'kΩ', power: 0, powerUnit: 'W',
  });
  assert.ok(Math.abs(ohm.primaryMetric.value - 200) < 1e-6);

  const cir = calculateSeriesParallel({
    topology: 'parallel', supplyVoltage: 12, voltageUnit: 'V', resistanceUnit: 'Ω',
    currentUnit: 'A', powerUnit: 'W', resistors: [6, 12], comboSeriesR1: 4, comboParallelBranch: [6, 12],
  });
  assert.ok(Math.abs(cir.primaryMetric.value - 4) < 1e-6);

  const ac = calculateACDC({
    mode: 'sinusoid_rms', ampSource: 'peak', amplitudeVal: 100 * Math.SQRT2, voltageUnit: 'V',
    freqOrPeriodKind: 'freq', frequency: 50, freqUnit: 'Hz', period: 20, timeUnit: 'ms', phaseDeg: 0,
    vRms: 230, iRms: 10, currentUnit: 'A', phaseDiffDeg: 30, dcVoltage: 24, dcCurrent: 5, duration: 2,
  });
  assert.ok(Math.abs(ac.primaryMetric.value - 100) < 1e-6);

  const imp = calculateImpedance({
    topology: 'series_rlc', resistance: 50, resistanceUnit: 'Ω', inductance: 10, inductanceUnit: 'mH',
    capacitance: 10, capacitanceUnit: 'μF', frequency: 1 / (2 * Math.PI * Math.sqrt(10e-3 * 10e-6)), freqUnit: 'Hz',
  });
  assert.ok(Math.abs(imp.primaryMetric.value - 50) < 1e-4);

  const pwr = calculateElectricalPower({
    mode: 'three_phase_vi', voltage: 400, voltageUnit: 'V', current: 10, currentUnit: 'A',
    activePower: 0, powerUnit: 'kW', powerFactor: 0.8, pfType: 'lagging', threePhaseConn: 'wye',
  });
  assert.ok(Math.abs(pwr.primaryMetric.value - (Math.sqrt(3) * 400 * 10 * 0.8) / 1000) < 1e-4);

  const kcl = calculateKirchhoff({
    mode: 'kcl', i1: 2, i2: 3, i3: 0, iOut1: 1, iOut2: 0, currentUnit: 'A',
  });
  assert.ok(Math.abs(kcl.primaryMetric.value - 4) < 1e-6);

  const n2 = calculateNodalAnalysis({
    mode: 'two_node', i1: 1, i2: 0, currentUnit: 'A', r1: 10, r2: 10, r12: 10, resistanceUnit: 'Ω',
  });
  assert.ok(Number.isFinite(n2.primaryMetric.value) && n2.primaryMetric.value > 0);

  const n3 = calculateNodalAnalysis({
    mode: 'three_node', i1: 1, i2: 0, i3: 0, currentUnit: 'A', r1: 10, r2: 10, r3: 10, r12: 10, r23: 10, resistanceUnit: 'Ω',
  });
  assert.ok(Number.isFinite(n3.primaryMetric.value) && n3.primaryMetric.value > 0);

  const m2 = calculateMeshAnalysis({
    mode: 'two_mesh', v1: 10, v2: 0, voltageUnit: 'V', r1: 2, r2: 2, rs: 4, resistanceUnit: 'Ω',
  });
  assert.ok(Number.isFinite(m2.primaryMetric.value) && m2.primaryMetric.value > 0);

  const rc = calculateTransientCircuits({
    mode: 'rc_charge', voltage: 10, voltageUnit: 'V', resistance: 1, resistanceUnit: 'kΩ',
    capacitance: 10, capacitanceUnit: 'μF', time: 10, timeUnit: 'ms',
  });
  // tau = 1 kΩ * 10 μF = 0.01 s; at t = tau, v_C = 10 * (1 - e^-1) ≈ 6.321 V
  assert.ok(Math.abs(rc.primaryMetric.value - 0.01) < 1e-6);
  const vcAtTau = rc.secondaryMetrics.find((m) => m.id === 'vc_t')?.value ?? 0;
  assert.ok(Math.abs(vcAtTau - 10 * (1 - Math.exp(-1))) < 0.05);
  assert.ok(rc.chart && rc.chart.traces.length >= 1);

  const xf = calculateTransformer({
    mode: 'ideal', v1: 230, voltageUnit: 'V', n1: 1000, n2: 100, i2: 5, currentUnit: 'A',
  });
  assert.ok(Math.abs(xf.primaryMetric.value - 23) < 1e-6);

  const flt = calculateFilters({
    mode: 'rc_lowpass', resistance: 1, resistanceUnit: 'kΩ', capacitance: 1, capacitanceUnit: 'μF',
  });
  assert.ok(Math.abs(flt.primaryMetric.value - 1000 / (2 * Math.PI)) < 0.5);
  assert.ok(flt.chart && flt.chart.traces.length >= 1);

  const tpUnbal = calculateThreePhaseAdvanced({
    mode: 'unbalanced_wye', vLine: 400, voltageUnit: 'V', ra: 10, xa: 0, rb: 20, xb: 0, rc: 40, xc: 0,
  });
  assert.ok(Number.isFinite(tpUnbal.primaryMetric.value) && tpUnbal.primaryMetric.value > 0);

  const mot = calculateMotor({
    mode: 'induction', frequency: 50, freqUnit: 'Hz', poles: 4, speedRpm: 1440, pOut: 7.5, powerUnit: 'kW',
  });
  // Sync speed = 1500 rpm => slip fraction = 0.04 (4%)
  assert.ok(Math.abs(mot.primaryMetric.value - 0.04) < 1e-6);
  assert.ok(Math.abs((mot.secondaryMetrics.find((m) => m.id === 's_pct')?.value ?? 0) - 4) < 1e-5);

  const cab = calculateCableSizing({
    mode: 'voltage_drop', conductor: 'copper', phaseSystem: 'three_phase',
    current: 30, currentUnit: 'A', voltage: 400, voltageUnit: 'V', length: 50, lengthUnit: 'm', areaMm2: 10,
  });
  assert.ok(cab.primaryMetric.value > 0 && cab.primaryMetric.value < 10);

  const prot = calculateProtection({
    mode: 'fault_current', vLine: 400, voltageUnit: 'V', rTotal: 0.05, xTotal: 0.1, breakerIcuKA: 10,
  });
  // I_sc = (400/sqrt(3)) / hypot(0.05, 0.1) = 2065.59 A (2.066 kA)
  assert.ok(prot.primaryMetric.value > 2000 && prot.primaryMetric.value < 2200);
  const iscKa = prot.secondaryMetrics.find((m) => m.id === 'isc_ka')?.value ?? 0;
  assert.ok(iscKa > 2 && iscKa < 2.2);
});

test('Thermodynamics (8 tools) — Core + Steam Table Guard, Fluid Mechanics, Pumps, Heat Exchanger, HVAC', () => {
  const gas = calculateGasLaws({
    mode: 'ideal_P', p1: 0, p2: 0, pressureUnit: 'kPa', v1: 24.78957, v2: 10, volumeUnit: 'L',
    n: 1, amountUnit: 'mol', t1: 298.15, t2: 350, tempUnit: 'K',
  });
  assert.ok(Math.abs(gas.primaryMetric.value - 100) < 0.05);

  const steam = calculateThermoProperties({
    substanceId: 'steam_saturated', pressure: 101.325, pressureUnit: 'kPa', temperature: 100, tempUnit: '°C',
    qualityX: 1,
  } as any);
  assert.ok(Math.abs(steam.primaryMetric.value - 2675.6) < 0.5);

  assert.throws(
    () =>
      calculateThermoProperties({
        substanceId: 'steam_saturated', pressure: 101.325, pressureUnit: 'kPa', temperature: 350, tempUnit: '°C',
      }),
    EngineeringValidationError
  );

  const ht = calculateHeatTransfer({
    mode: 'composite_wall', area: 10, areaUnit: 'm^2', temp1: 20, temp2: 0, tempUnit: '°C',
    thickness: 200, lengthUnit: 'mm', thermalK: 0.8, convectionH: 10, emissivity: 0.9, hInside: 10, hOutside: 40,
  });
  assert.ok(Math.abs(ht.primaryMetric.value - 533.3333) < 0.1);

  const otto = calculateThermoCycle({
    cycleType: 'otto', tempUnit: 'K', pressureUnit: 'kPa', energyUnit: 'kJ',
    tHot: 800, tCold: 300, qInCarnot: 1000, t1: 300, p1: 100, compressionRatio: 8, gamma: 1.4,
    cvKJPerKgK: 0.718, cpKJPerKgK: 1.005, qInSpecificKJPerKg: 1800, cutoffRatio: 2,
    rankineSubMode: 'steam_anchor', pBoilerKPa: 4000, pCondenserKPa: 10,
  });
  assert.ok(Math.abs(otto.primaryMetric.value - 56.47) < 0.05);

  const fm = calculateFluidMechanics({
    mode: 'hydrostatic', density: 1000, densityUnit: 'kg/m^3', depth: 10, lengthUnit: 'm', pSurface: 101.325, pressureUnit: 'kPa',
  });
  assert.ok(Math.abs(fm.primaryMetric.value - (101.325 + 98.0665)) < 0.2);

  const pump = calculatePumpsTurbines({
    mode: 'pump', density: 1000, densityUnit: 'kg/m^3', flowRate: 0.05, flowUnit: 'm^3/s', head: 20, lengthUnit: 'm', efficiencyPct: 80,
  });
  assert.ok(pump.primaryMetric.value > 10 && pump.primaryMetric.value < 15);

  const hx = calculateHeatExchanger({
    mode: 'lmtd_counter', thIn: 90, thOut: 50, tcIn: 20, tcOut: 40, tempUnit: '°C',
    heatDuty: 100, powerUnit: 'kW', overallU: 500,
  });
  assert.ok(Number.isFinite(hx.primaryMetric.value) && hx.primaryMetric.value > 0);

  const hvac = calculateRefrigerationHVAC({
    mode: 'psychrometrics', tDryBulbC: 25, rhPct: 50, pressureKPa: 101.325,
  });
  // At 25 °C, 50% RH, 101.325 kPa: humidity ratio ω ≈ 0.00988 kg_w/kg_da, dew point ≈ 13.87 °C
  assert.ok(hvac.primaryMetric.value > 0.009 && hvac.primaryMetric.value < 0.011);
  const tDew = hvac.secondaryMetrics.find((m) => m.id === 't_dew')?.value ?? 0;
  assert.ok(tDew > 13 && tDew < 15);
});

test('Machine Design (7 new tools) — Shaft, Gear, Bearing, Spring, Belt/Chain, Clutch/Brake, Power Transmission', () => {
  const shaft = calculateShaftDesign({
    mode: 'combined_sizing', material: 'aisi_1045_hr', torque: 500, bendingMoment: 300, momentUnit: 'N*m', safetyFactor: 2,
  });
  assert.ok(shaft.primaryMetric.value > 20 && shaft.primaryMetric.value < 80);
  assert.equal(shaft.schematic?.kind, 'shaft_torsion');

  const gear = calculateGear({
    mode: 'spur_gear', moduleMm: 3, z1: 20, z2: 60, power: 10, powerUnit: 'kW', speedRpm: 1500,
  });
  // T1 = 10000 / (2*pi*1500/60) = 63.662 N·m; d1 = 60 mm => Ft = 2122.07 N; ratio = 3
  assert.ok(Math.abs(gear.primaryMetric.value - 2122.07) < 0.5);
  assert.ok(Math.abs((gear.secondaryMetrics.find((m) => m.id === 'ratio')?.value ?? 0) - 3) < 1e-6);

  const brg = calculateBearing({
    mode: 'ball_bearing', radialForce: 5, dynamicRatingC: 30, forceUnit: 'kN', speedRpm: 1000,
  });
  // L10 = (30/5)^3 = 216 million rev; L10h = (1e6 / (60 * 1000)) * 216 = 3600 h
  assert.ok(Math.abs(brg.primaryMetric.value - 3600) < 0.5);
  assert.ok(Math.abs((brg.secondaryMetrics.find((m) => m.id === 'l10_mrev')?.value ?? 0) - 216) < 0.2);

  const spr = calculateSpringDesign({
    mode: 'helical_compression', wireDia: 4, meanDia: 32, activeCoils: 8, shearModulusG: 79, force: 200, forceUnit: 'N',
  });
  assert.ok(spr.primaryMetric.value > 0);

  const belt = calculateBeltChainDrive({
    mode: 'belt_drive', d1: 100, d2: 250, centerDist: 500, speedRpm: 1450, power: 5, powerUnit: 'kW',
  });
  assert.ok(belt.primaryMetric.value > 1000);

  const cl = calculateClutchBrake({
    mode: 'plate_clutch', clampForce: 2000, forceUnit: 'N', mu: 0.35, outerRadius: 120, innerRadius: 80, surfaces: 2,
  });
  assert.ok(cl.primaryMetric.value > 50);

  const pt = calculatePowerTransmission({
    mode: 'multi_stage', pInput: 10, powerUnit: 'kW', nInput: 1500, ratio1: 3, eta1Pct: 95, ratio2: 2, eta2Pct: 96,
  });
  // P_out = 10 * 0.95 * 0.96 = 9.12 kW; i_tot = 6
  assert.ok(Math.abs(pt.primaryMetric.value - 9.12) < 1e-6);
  assert.ok(Math.abs((pt.secondaryMetrics.find((m) => m.id === 'i_tot')?.value ?? 0) - 6) < 1e-6);
});

test('Chemical Engineering (10 new tools) — Stoich, Mass/Energy Balance, Conc, Dilution, Kinetics, Eq, Reactor, Distillation, Gas Mix', () => {
  const sto = calculateStoichiometry({
    mode: 'limiting_reagent', coeffA: 2, coeffB: 1, coeffC: 2, molesA: 3, molesB: 2, amountUnit: 'mol',
  });
  assert.ok(Math.abs(sto.primaryMetric.value - 3) < 1e-6);

  const mb = calculateMassBalance({
    mode: 'mixer', m1: 10, x1: 0.2, m2: 10, x2: 0.6, massFlowUnit: 'kg/s',
  });
  assert.ok(Math.abs(mb.primaryMetric.value - 0.4) < 1e-6);
  assert.ok(Math.abs((mb.secondaryMetrics.find((m) => m.id === 'm_out')?.value ?? 0) - 20) < 1e-6);

  const eb = calculateEnergyBalance({
    mode: 'sensible_heat', massFlow: 1, massFlowUnit: 'kg/s', cp: 4.184, cpUnit: 'kJ/(kg*K)',
    tIn: 20, tOut: 70, tempUnit: '°C',
  });
  assert.ok(Math.abs(eb.primaryMetric.value - 209.2) < 0.5);

  const conc = calculateConcentration({
    mode: 'aqueous_full', soluteMass: 58.44, soluteUnit: 'g', molarMass: 58.44, solutionVolume: 1, volumeUnit: 'L',
  });
  assert.ok(Math.abs(conc.primaryMetric.value - 1) < 1e-3);

  const dil = calculateDilution({
    mode: 'solve_v1', c1: 10, c2: 2, v2: 500,
  });
  assert.ok(Math.abs(dil.primaryMetric.value - 100) < 1e-6);

  const kin = calculateReactionKinetics({
    mode: 'first_order', cA0: 1, kRate: 0.693147, time: 1, timeUnit: 's',
  });
  assert.ok(Math.abs(kin.primaryMetric.value - 0.5) < 0.01);

  const eq = calculateChemicalEquilibrium({
    mode: 'kc_kp', kc: 2, temperature: 300, tempUnit: 'K', deltaN: 0,
  });
  assert.ok(Math.abs(eq.primaryMetric.value - 2) < 1e-6);

  const rxt = calculateReactor({
    mode: 'cstr', order: '1', kRate: 0.5, cA0: 2, conversionX: 0.5, volFlow: 10, flowUnit: 'L/s',
  });
  // V = v0 * X / (k*(1-X)) = 10 * 0.5 / (0.5 * 0.5) = 20 L
  assert.ok(Math.abs(rxt.primaryMetric.value - 20) < 0.1);
  assert.ok(rxt.chart && rxt.chart.traces.length >= 1);

  const dist = calculateDistillation({
    mode: 'fenske_stages', alpha: 2.5, xD: 0.95, xB: 0.05,
  });
  assert.ok(dist.primaryMetric.value > 4 && dist.primaryMetric.value < 10);

  // Guard Henry's law dilute limit
  assert.throws(
    () => calculateDistillation({ mode: 'henrys_law', xA: 0.5, henryConstH: 100 }),
    EngineeringValidationError
  );

  const mix = calculateGasMixture({
    mode: 'ideal_mixture', pressure: 101.325, pressureUnit: 'kPa', temperature: 25, tempUnit: '°C',
    y1: 0.79, m1: 28.014, y2: 0.21, m2: 31.998,
  });
  assert.ok(Math.abs(mix.primaryMetric.value - 28.85) < 0.1);

  const txt = formatResultExport(mix, 'txt');
  const json = JSON.parse(formatResultExport(mix, 'json'));
  assert.ok(txt.includes('MAC TENSOR'));
  assert.equal(json.toolId, 'gas_mixture');
});

test('Blank defaults for all 50 engineering tools & Calculator integration', () => {
  function assertNoPreFilledNumbers(obj: unknown, ctx: string): void {
    if (Array.isArray(obj)) {
      obj.forEach((item, idx) => assertNoPreFilledNumbers(item, `${ctx}[${idx}]`));
      return;
    }
    if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        if (k === 'sign') continue;
        assertNoPreFilledNumbers(v, `${ctx}.${k}`);
      }
      return;
    }
    assert.notEqual(
      typeof obj,
      'number',
      `Expected no pre-filled numeric default at ${ctx}, got ${String(obj)}`
    );
  }

  for (const tool of ENGINEERING_TOOL_CATALOG) {
    const def = getDefaultToolState(tool.id);
    assertNoPreFilledNumbers(def, tool.id);
    assert.throws(
      () => executeEngineeringTool(tool.id, tool.modes[0].id, def),
      EngineeringValidationError,
      `Expected ${tool.id} blank defaults to raise EngineeringValidationError`
    );
  }

  assert.throws(() => convertBetweenUnits(10, 'N', 'V'), EngineeringValidationError);
  assert.ok(Math.abs(convertBetweenUnits(1, 'kN*m', 'N*m') - 1000) < 1e-9);
  assert.ok(Math.abs(convertBetweenUnits(500, 'mA', 'A') - 0.5) < 1e-9);

  const combinedExpr = [
    formatValueForCalculator(150, 'N'),
    formatValueForCalculator(0.25, 'kN'),
  ].join(' + ');
  const parsedDoc = parseExpressionToEditorDoc(combinedExpr);
  const solverInput = slotToSolverExpression(parsedDoc.rootSlot);
  const combinedRes = solveProblem(solverInput, 'auto');
  assert.equal(combinedRes.success, true);
  assert.ok(combinedRes.final_display.includes('400') && combinedRes.final_display.includes('N'));
});
