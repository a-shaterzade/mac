import { EngineeringCalculationResult, EngineeringChartData } from '../shared/types';
import { CONSTANTS } from '../shared/engineeringCore';
import {
  assertFinite,
  assertNonNegative,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateKinematics(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'linear_suvat');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'linear_suvat') {
    const u = toSI(Number(input.v0), input.vUnit || 'm/s', 'Initial velocity v₀');
    const a = toSI(Number(input.a), input.aUnit || 'm/s^2', 'Acceleration a');
    const t = assertNonNegative(toSI(Number(input.t), input.tUnit || 's', 'Time t'), 'Time t');
    const x0 = Number.isFinite(Number(input.x0)) ? toSI(Number(input.x0), input.xUnit || 'm', 'Initial position x₀') : 0;

    const v = u + a * t;
    const x = x0 + u * t + 0.5 * a * t * t;
    const vAvg = 0.5 * (u + v);

    const n = 40;
    const ts: number[] = [];
    const xs: number[] = [];
    const vs: number[] = [];
    const as: number[] = [];
    const tMax = Math.max(t, 1e-6);
    for (let i = 0; i <= n; i++) {
      const ti = (tMax * i) / n;
      ts.push(Number(ti.toPrecision(4)));
      xs.push(x0 + u * ti + 0.5 * a * ti * ti);
      vs.push(u + a * ti);
      as.push(a);
    }

    const chart: EngineeringChartData = {
      title: 'Linear Motion vs. Time',
      xLabel: 'Time t',
      xUnit: 's',
      yLabel: 'Position / Velocity',
      yUnit: 'm or m/s',
      traces: [
        { id: 'x', name: 'Position x(t) [m]', x: ts, y: xs, color: '#38BDF8' },
        { id: 'v', name: 'Velocity v(t) [m/s]', x: ts, y: vs, color: '#34D399' },
        { id: 'a', name: 'Accel a(t) [m/s²]', x: ts, y: as, color: '#FBBF24', dash: 'dash' },
      ],
    };

    const pM = makeMetric('x', 'Final Position x(t)', x, 'm', { isPrimary: true, dimensionKey: 'length' });
    const vM = makeMetric('v', 'Final Velocity v(t)', v, 'm/s', { dimensionKey: 'velocity' });
    const vAvgM = makeMetric('v_avg', 'Average Velocity', vAvg, 'm/s', { dimensionKey: 'velocity' });
    const dispM = makeMetric('disp', 'Displacement Δx', x - x0, 'm', { dimensionKey: 'length' });

    return {
      toolId: 'kinematics',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Linear Constant Acceleration (SUVAT)',
      formulaTitle: '1D Linear Kinematics',
      formulaLatex: 'x = x_0 + v_0 t + \\frac{1}{2}at^2, \\quad v = v_0 + at',
      formulaPlain: 'x = x₀ + v₀t + ½at² ; v = v₀ + at',
      primaryMetric: pM,
      secondaryMetrics: [vM, vAvgM, dispM, makeMetric('a', 'Acceleration a', a, 'm/s^2', { dimensionKey: 'accel' })],
      steps: [
        makeStep(1, 'Convert to SI', 'Unit Engine', 'All kinematic variables converted to m, s, m/s, m/s².', `x₀=${fmtEng(x0)} m, v₀=${fmtEng(u)} m/s, a=${fmtEng(a)} m/s², t=${fmtEng(t)} s`),
        makeStep(2, 'Compute Final Velocity', 'v = v₀ + a·t', 'Linear velocity ramp under constant acceleration.', `v = ${fmtEng(u)} + (${fmtEng(a)})(${fmtEng(t)}) = ${vM.formatted}`),
        makeStep(3, 'Compute Position', 'x = x₀ + v₀t + ½at²', 'Integrate velocity over elapsed time t.', `x = ${pM.formatted}, Δx = ${dispM.formatted}`),
      ],
      warnings,
      assumptions: ['Constant acceleration along a straight line (1D).', 'Relativistic and variable-drag effects neglected.'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 12).'],
      chart,
      timestamp: now,
    };
  }

  if (mode === 'angular') {
    const w0 = toSI(Number(input.w0), input.wUnit || 'rad/s', 'Initial angular velocity ω₀');
    const alpha = assertFinite(Number(input.alpha), 'Angular acceleration α (rad/s²)');
    const t = assertNonNegative(toSI(Number(input.t), input.tUnit || 's', 'Time t'), 'Time t');
    const theta0 = Number.isFinite(Number(input.theta0)) ? toSI(Number(input.theta0), input.angleUnit || 'rad', 'Initial angle θ₀') : 0;

    const w = w0 + alpha * t;
    const theta = theta0 + w0 * t + 0.5 * alpha * t * t;
    const rev = (theta - theta0) / (2 * Math.PI);

    const pM = makeMetric('theta', 'Final Angular Position θ(t)', theta, 'rad', { isPrimary: true, dimensionKey: 'angle' });
    const wM = makeMetric('w', 'Final Angular Velocity ω(t)', w, 'rad/s', { dimensionKey: 'angularVel' });
    const degM = makeMetric('theta_deg', 'Angular Displacement (deg)', theta - theta0, 'deg', { dimensionKey: 'angle' });

    return {
      toolId: 'kinematics',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Angular Constant Acceleration',
      formulaTitle: 'Rotational Kinematics',
      formulaLatex: '\\theta = \\theta_0 + \\omega_0 t + \\frac{1}{2}\\alpha t^2, \\quad \\omega = \\omega_0 + \\alpha t',
      formulaPlain: 'θ = θ₀ + ω₀t + ½αt² ; ω = ω₀ + αt',
      primaryMetric: pM,
      secondaryMetrics: [
        wM,
        makeMetric('w_rpm', 'Final Speed (rpm)', w, 'rpm', { dimensionKey: 'angularVel' }),
        degM,
        makeMetric('rev', 'Revolutions', rev, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Compute Final Angular Velocity', 'ω = ω₀ + α·t', 'Constant angular acceleration about fixed axis.', `ω = ${fmtEng(w0)} + (${fmtEng(alpha)})(${fmtEng(t)}) = ${wM.formatted}`),
        makeStep(2, 'Compute Angular Position', 'θ = θ₀ + ω₀t + ½αt²', 'Integrate angular velocity over t.', `θ = ${pM.formatted} (${fmtEng(rev)} revolutions)`),
      ],
      warnings,
      assumptions: ['Rotation about a fixed axis with constant angular acceleration α.'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 16).'],
      timestamp: now,
    };
  }

  if (mode === 'projectile') {
    const v0 = assertNonNegative(toSI(Number(input.v0), input.vUnit || 'm/s', 'Launch speed v₀'), 'Launch speed v₀');
    const angleDeg = assertFinite(Number(input.angleDeg), 'Launch angle θ (deg)');
    const y0 = Number.isFinite(Number(input.y0)) ? toSI(Number(input.y0), input.xUnit || 'm', 'Launch height y₀') : 0;
    const g = Number.isFinite(Number(input.g)) && Number(input.g) > 0 ? Number(input.g) : CONSTANTS.G0;
    if (y0 < 0) throw new EngineeringValidationError('Launch height y₀ cannot be negative.');
    if (angleDeg < -90 || angleDeg > 90) throw new EngineeringValidationError('Launch angle must be between −90° and 90°.');

    const rad = (angleDeg * Math.PI) / 180;
    const vx = v0 * Math.cos(rad);
    const vy0 = v0 * Math.sin(rad);
    const disc = vy0 * vy0 + 2 * g * y0;
    const tFlight = (vy0 + Math.sqrt(Math.max(0, disc))) / g;
    const range = vx * tFlight;
    const tApex = vy0 > 0 ? vy0 / g : 0;
    const hMax = y0 + vy0 * tApex - 0.5 * g * tApex * tApex;
    const vyImpact = vy0 - g * tFlight;
    const vImpact = Math.hypot(vx, vyImpact);

    const n = 50;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i <= n; i++) {
      const ti = (tFlight * i) / n;
      xs.push(vx * ti);
      ys.push(Math.max(0, y0 + vy0 * ti - 0.5 * g * ti * ti));
    }

    const chart: EngineeringChartData = {
      title: 'Projectile Trajectory y(x)',
      xLabel: 'Horizontal Distance x',
      xUnit: 'm',
      yLabel: 'Height y',
      yUnit: 'm',
      traces: [{ id: 'traj', name: 'Trajectory', x: xs, y: ys, color: '#38BDF8', fill: 'tozeroy' }],
      keyPoints: [
        { x: vx * tApex, y: hMax, label: `Apex (${fmtEng(hMax, 3)} m)`, color: '#FBBF24' },
        { x: range, y: 0, label: `Range (${fmtEng(range, 3)} m)`, color: '#34D399' },
      ],
    };

    const pM = makeMetric('range', 'Horizontal Range R', range, 'm', { isPrimary: true, dimensionKey: 'length' });
    return {
      toolId: 'kinematics',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Projectile Motion (No Drag)',
      formulaTitle: '2D Projectile Trajectory',
      formulaLatex: 'x(t)=v_0\\cos\\theta\\,t, \\quad y(t)=y_0+v_0\\sin\\theta\\,t-\\frac{1}{2}gt^2',
      formulaPlain: 'x = v₀cosθ·t ; y = y₀ + v₀sinθ·t − ½gt²',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('h_max', 'Maximum Height H_max', hMax, 'm', { dimensionKey: 'length' }),
        makeMetric('t_flight', 'Time of Flight', tFlight, 's', { dimensionKey: 'time' }),
        makeMetric('v_impact', 'Impact Speed', vImpact, 'm/s', { dimensionKey: 'velocity' }),
        makeMetric('t_apex', 'Time to Apex', tApex, 's', { dimensionKey: 'time' }),
      ],
      steps: [
        makeStep(1, 'Resolve Initial Velocity', 'vₓ = v₀cosθ, vᵧ₀ = v₀sinθ', 'Decompose launch speed into horizontal and vertical components.', `vₓ = ${fmtEng(vx)} m/s, vᵧ₀ = ${fmtEng(vy0)} m/s`),
        makeStep(2, 'Solve Flight Time', 'y₀ + vᵧ₀t − ½gt² = 0', 'Positive root gives ground impact time.', `t_flight = ${fmtEng(tFlight)} s (using g = ${fmtEng(g)} m/s²)`),
        makeStep(3, 'Range, Apex & Impact', 'R = vₓ·t_flight', 'Horizontal range and peak elevation.', `R = ${pM.formatted}, H_max = ${fmtEng(hMax)} m, |v_impact| = ${fmtEng(vImpact)} m/s`),
      ],
      warnings: ['Air resistance / aerodynamic drag is neglected; real range is lower for light or fast projectiles.'],
      assumptions: ['Uniform gravity g = ' + fmtEng(g) + ' m/s².', 'Flat ground level y = 0, zero aerodynamic drag.'],
      references: ['CODATA 2018 standard gravity g₀ = 9.80665 m/s²; Hibbeler Dynamics.'],
      chart,
      timestamp: now,
    };
  }

  if (mode === 'free_fall') {
    const h = assertPositive(toSI(Number(input.h), input.xUnit || 'm', 'Drop height h'), 'Drop height h');
    const v0 = Number.isFinite(Number(input.v0)) ? toSI(Number(input.v0), input.vUnit || 'm/s', 'Initial downward speed v₀') : 0;
    const g = Number.isFinite(Number(input.g)) && Number(input.g) > 0 ? Number(input.g) : CONSTANTS.G0;

    // h = v0*t + 0.5*g*t^2
    const t = (-v0 + Math.sqrt(Math.max(0, v0 * v0 + 2 * g * h))) / g;
    const vImpact = v0 + g * t;

    const pM = makeMetric('t_fall', 'Fall Time t', t, 's', { isPrimary: true, dimensionKey: 'time' });
    return {
      toolId: 'kinematics',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Vertical Free Fall',
      formulaTitle: 'Free Fall Under Gravity',
      formulaLatex: 'h = v_0 t + \\frac{1}{2}gt^2, \\quad v = \\sqrt{v_0^2 + 2gh}',
      formulaPlain: 'h = v₀t + ½gt² ; v = √(v₀² + 2gh)',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('v_imp', 'Impact Velocity', vImpact, 'm/s', { dimensionKey: 'velocity' }),
        makeMetric('v_avg', 'Average Speed', h / t, 'm/s', { dimensionKey: 'velocity' }),
      ],
      steps: [
        makeStep(1, 'Solve Quadratic for Time', '½gt² + v₀t − h = 0', 'Positive root gives elapsed fall duration.', `t = ${pM.formatted}`),
        makeStep(2, 'Compute Impact Velocity', 'v = v₀ + g·t', 'Downward speed immediately before impact.', `v = ${fmtEng(vImpact)} m/s`),
      ],
      warnings: ['Vacuum approximation — neglects air drag and terminal velocity.'],
      assumptions: ['Positive downward convention, constant g = ' + fmtEng(g) + ' m/s².'],
      references: ['Halliday, Resnick & Walker, Fundamentals of Physics.'],
      timestamp: now,
    };
  }

  // relative_velocity
  const vA = toSI(Number(input.vA), input.vUnit || 'm/s', 'Velocity of A');
  const vB = toSI(Number(input.vB), input.vUnit || 'm/s', 'Velocity of B');
  const vAB = vA - vB;
  const pM = makeMetric('v_ab', 'Relative Velocity v_(A/B)', vAB, 'm/s', { isPrimary: true, dimensionKey: 'velocity' });
  return {
    toolId: 'kinematics',
    discipline: 'mechanics',
    modeId: mode,
    modeLabel: '1D Relative Motion',
    formulaTitle: 'Relative Velocity',
    formulaLatex: 'v_{A/B} = v_A - v_B',
    formulaPlain: 'v_(A/B) = v_A − v_B',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('v_ba', 'Relative Velocity v_(B/A)', -vAB, 'm/s', { dimensionKey: 'velocity' }),
      makeMetric('speed_rel', 'Relative Speed |v_(A/B)|', Math.abs(vAB), 'm/s', { dimensionKey: 'velocity' }),
    ],
    steps: [
      makeStep(1, 'Galilean Velocity Subtraction', 'v_(A/B) = v_A − v_B', 'Velocity of body A observed from reference frame attached to body B.', `${fmtEng(vA)} − (${fmtEng(vB)}) = ${pM.formatted}`),
    ],
    warnings,
    assumptions: ['Classical Galilean frame (|v| ≪ c).'],
    references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics.'],
    timestamp: now,
  };
}
