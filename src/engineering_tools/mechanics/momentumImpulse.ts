import { EngineeringCalculationResult } from '../shared/types';
import {
  assertFinite,
  assertPositive,
  EngineeringValidationError,
  fmtEng,
  makeMetric,
  makeStep,
  toSI,
} from '../shared/unitBridge';

export function calculateMomentumImpulse(input: Record<string, any>): EngineeringCalculationResult {
  const mode = String(input.mode || 'momentum');
  const now = new Date().toISOString();
  const warnings: string[] = [];

  if (mode === 'momentum') {
    const m = assertPositive(toSI(Number(input.mass), input.massUnit || 'kg', 'Mass m'), 'Mass m');
    const v = toSI(Number(input.velocity), input.vUnit || 'm/s', 'Velocity v');
    const p = m * v;
    const pM = makeMetric('p', 'Linear Momentum p', p, 'kg*m/s', { isPrimary: true, dimensionKey: 'momentum' });
    return {
      toolId: 'momentum_impulse',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Linear Momentum (p = m·v)',
      formulaTitle: 'Linear Momentum',
      formulaLatex: 'p = m v',
      formulaPlain: 'p = m × v',
      primaryMetric: pM,
      secondaryMetrics: [makeMetric('KE', 'Kinetic Energy', 0.5 * m * v * v, 'J', { dimensionKey: 'energy' })],
      steps: [makeStep(1, 'Multiply Mass × Velocity', 'p = m·v', 'Newtonian linear momentum.', `p = ${fmtEng(m)} × ${fmtEng(v)} = ${pM.formatted}`)],
      warnings,
      assumptions: ['Classical non-relativistic mass.'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 15).'],
      timestamp: now,
    };
  }

  if (mode === 'impulse') {
    const F = toSI(Number(input.force), input.forceUnit || 'N', 'Average force F');
    const dt = assertPositive(toSI(Number(input.dt), input.tUnit || 's', 'Duration Δt'), 'Duration Δt');
    const J = F * dt;
    const sec = [];
    if (Number.isFinite(Number(input.mass)) && Number(input.mass) > 0) {
      const m = toSI(Number(input.mass), input.massUnit || 'kg', 'Mass m');
      sec.push(makeMetric('dv', 'Velocity Change Δv = J/m', J / m, 'm/s', { dimensionKey: 'velocity' }));
    }
    const pM = makeMetric('J', 'Impulse J = F·Δt', J, 'kg*m/s', { isPrimary: true, dimensionKey: 'momentum' });
    return {
      toolId: 'momentum_impulse',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: 'Impulse-Momentum Theorem',
      formulaTitle: 'Impulse',
      formulaLatex: 'J = F_{\\text{avg}} \\Delta t = \\Delta p',
      formulaPlain: 'J = F_avg × Δt = Δp',
      primaryMetric: pM,
      secondaryMetrics: sec,
      steps: [makeStep(1, 'Compute Impulse', 'J = F·Δt', 'Time-integrated net force equals change in linear momentum.', `J = ${fmtEng(F)} × ${fmtEng(dt)} = ${pM.formatted}`)],
      warnings,
      assumptions: ['Average constant force over impact interval Δt.'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 15).'],
      timestamp: now,
    };
  }

  if (mode === 'collision_1d_elastic' || mode === 'collision_1d_inelastic') {
    const m1 = assertPositive(toSI(Number(input.m1), input.massUnit || 'kg', 'Mass m₁'), 'Mass m₁');
    const m2 = assertPositive(toSI(Number(input.m2), input.massUnit || 'kg', 'Mass m₂'), 'Mass m₂');
    const v1 = toSI(Number(input.v1), input.vUnit || 'm/s', 'Velocity v₁');
    const v2 = toSI(Number(input.v2), input.vUnit || 'm/s', 'Velocity v₂');
    const keBefore = 0.5 * m1 * v1 * v1 + 0.5 * m2 * v2 * v2;
    const pTotal = m1 * v1 + m2 * v2;

    if (mode === 'collision_1d_elastic') {
      const e = Number.isFinite(Number(input.e)) ? Number(input.e) : 1;
      if (e < 0 || e > 1) throw new EngineeringValidationError('Coefficient of restitution e must be in [0, 1].');
      const v1f = (m1 * v1 + m2 * v2 - m2 * e * (v1 - v2)) / (m1 + m2);
      const v2f = (m1 * v1 + m2 * v2 + m1 * e * (v1 - v2)) / (m1 + m2);
      const keAfter = 0.5 * m1 * v1f * v1f + 0.5 * m2 * v2f * v2f;
      const loss = keBefore - keAfter;
      const pM = makeMetric('v1f', 'Final Velocity v₁′', v1f, 'm/s', { isPrimary: true, dimensionKey: 'velocity' });
      return {
        toolId: 'momentum_impulse',
        discipline: 'mechanics',
        modeId: mode,
        modeLabel: e === 1 ? '1D Perfectly Elastic Collision' : `1D Impact (Restitution e = ${e})`,
        formulaTitle: '1D Direct Central Impact',
        formulaLatex: 'm_1 v_1 + m_2 v_2 = m_1 v_1\' + m_2 v_2\', \\quad e = \\frac{v_2\' - v_1\'}{v_1 - v_2}',
        formulaPlain: 'm₁v₁+m₂v₂ = m₁v₁′+m₂v₂′ ; e = (v₂′−v₁′)/(v₁−v₂)',
        primaryMetric: pM,
        secondaryMetrics: [
          makeMetric('v2f', 'Final Velocity v₂′', v2f, 'm/s', { dimensionKey: 'velocity' }),
          makeMetric('p_tot', 'Conserved Total Momentum', pTotal, 'kg*m/s', { dimensionKey: 'momentum' }),
          makeMetric('ke_loss', 'Kinetic Energy Lost', loss, 'J', { dimensionKey: 'energy' }),
        ],
        steps: [
          makeStep(1, 'Momentum Conservation', 'p_tot = m₁v₁ + m₂v₂', 'No external net impulse during impact.', `p_tot = ${fmtEng(pTotal)} kg·m/s`),
          makeStep(2, 'Apply Restitution Relation', `e = ${fmtEng(e)}`, 'Solve simultaneous momentum + restitution equations.', `v₁′ = ${fmtEng(v1f)} m/s, v₂′ = ${fmtEng(v2f)} m/s`),
          makeStep(3, 'Energy Balance', 'ΔKE = KE_i − KE_f', 'Check kinetic energy dissipated as heat/sound/deformation.', `ΔKE_loss = ${fmtEng(loss)} J`),
        ],
        warnings,
        assumptions: ['Isolated two-body head-on 1D impact with no external impulse.'],
        references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 15.4).'],
        timestamp: now,
      };
    }

    const vf = pTotal / (m1 + m2);
    const keAfter = 0.5 * (m1 + m2) * vf * vf;
    const loss = keBefore - keAfter;
    const pM = makeMetric('vf', 'Combined Velocity v_f', vf, 'm/s', { isPrimary: true, dimensionKey: 'velocity' });
    return {
      toolId: 'momentum_impulse',
      discipline: 'mechanics',
      modeId: mode,
      modeLabel: '1D Perfectly Inelastic Collision (e = 0)',
      formulaTitle: 'Perfectly Inelastic Impact',
      formulaLatex: 'v_f = \\frac{m_1 v_1 + m_2 v_2}{m_1 + m_2}',
      formulaPlain: 'v_f = (m₁v₁ + m₂v₂) / (m₁ + m₂)',
      primaryMetric: pM,
      secondaryMetrics: [
        makeMetric('p_tot', 'Conserved Total Momentum', pTotal, 'kg*m/s', { dimensionKey: 'momentum' }),
        makeMetric('ke_loss', 'Kinetic Energy Lost', loss, 'J', { dimensionKey: 'energy' }),
        makeMetric('ke_pct', 'Energy Lost (%)', keBefore > 0 ? (loss / keBefore) * 100 : 0, '', { alreadyInUnit: true }),
      ],
      steps: [
        makeStep(1, 'Merge Bodies (e = 0)', 'v_f = (m₁v₁ + m₂v₂) / (m₁ + m₂)', 'Both masses move together after impact.', `v_f = ${pM.formatted}`),
        makeStep(2, 'Compute Energy Dissipated', 'ΔKE = KE_i − KE_f', 'Maximum kinetic energy loss consistent with momentum conservation.', `ΔKE = ${fmtEng(loss)} J`),
      ],
      warnings,
      assumptions: ['Bodies stick together cleanly after impact (coefficient of restitution e = 0).'],
      references: ['Hibbeler, R. C., Engineering Mechanics: Dynamics (Ch. 15.4).'],
      timestamp: now,
    };
  }

  // collision_2d (inelastic / momentum conservation vector)
  const m1 = assertPositive(toSI(Number(input.m1), input.massUnit || 'kg', 'Mass m₁'), 'Mass m₁');
  const m2 = assertPositive(toSI(Number(input.m2), input.massUnit || 'kg', 'Mass m₂'), 'Mass m₂');
  const v1x = assertFinite(toSI(Number(input.v1x), input.vUnit || 'm/s', 'v₁x'), 'v₁x');
  const v1y = assertFinite(toSI(Number(input.v1y), input.vUnit || 'm/s', 'v₁y'), 'v₁y');
  const v2x = assertFinite(toSI(Number(input.v2x), input.vUnit || 'm/s', 'v₂x'), 'v₂x');
  const v2y = assertFinite(toSI(Number(input.v2y), input.vUnit || 'm/s', 'v₂y'), 'v₂y');
  const px = m1 * v1x + m2 * v2x;
  const py = m1 * v1y + m2 * v2y;
  const vfx = px / (m1 + m2);
  const vfy = py / (m1 + m2);
  const vfMag = Math.hypot(vfx, vfy);
  const angle = (Math.atan2(vfy, vfx) * 180) / Math.PI;
  const pM = makeMetric('vf', 'Resultant Combined Speed |v_f|', vfMag, 'm/s', { isPrimary: true, dimensionKey: 'velocity' });
  return {
    toolId: 'momentum_impulse',
    discipline: 'mechanics',
    modeId: mode,
    modeLabel: '2D Vector Momentum Conservation (Coalescing)',
    formulaTitle: '2D Momentum Conservation',
    formulaLatex: '\\vec{p}_{\\text{tot}} = m_1\\vec{v}_1 + m_2\\vec{v}_2 = (m_1+m_2)\\vec{v}_f',
    formulaPlain: 'p_x = Σm·vx ; p_y = Σm·vy ; v_f = p_tot/(m₁+m₂)',
    primaryMetric: pM,
    secondaryMetrics: [
      makeMetric('vfx', 'v_fx', vfx, 'm/s', { dimensionKey: 'velocity' }),
      makeMetric('vfy', 'v_fy', vfy, 'm/s', { dimensionKey: 'velocity' }),
      makeMetric('ang', 'Direction Angle (deg)', angle, 'deg', { alreadyInUnit: true }),
      makeMetric('ptot', '|p_tot|', Math.hypot(px, py), 'kg*m/s', { dimensionKey: 'momentum' }),
    ],
    steps: [
      makeStep(1, 'Sum Vector Momentum', 'p_x, p_y', 'Conservation applied independently in X and Y.', `p_x = ${fmtEng(px)}, p_y = ${fmtEng(py)} kg·m/s`),
      makeStep(2, 'Resultant Combined Velocity', 'v_f = p_tot / (m₁+m₂)', 'Magnitude and heading angle.', `|v_f| = ${pM.formatted} at ${fmtEng(angle)}°`),
    ],
    warnings,
    assumptions: ['Two bodies coalesce after impact in a plane with zero net external impulse.'],
    references: ['Halliday, Resnick & Walker, Fundamentals of Physics.'],
    timestamp: now,
  };
}
