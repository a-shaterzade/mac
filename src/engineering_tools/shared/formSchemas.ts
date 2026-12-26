import { DimensionKey } from './unitBridge';

export type FormFieldDef =
  | {
      kind: 'number';
      key: string;
      label: string;
      placeholder?: string;
      unitKey?: string;
      unitGroup?: DimensionKey;
      defaultUnit?: string;
      modes?: string[];
      optional?: boolean;
    }
  | {
      kind: 'select';
      key: string;
      label: string;
      options: Array<{ value: string; label: string }>;
      defaultValue: string;
      modes?: string[];
    };

export const TOOL_FORM_SCHEMAS: Record<string, FormFieldDef[]> = {
  // ===== MECHANICS (5 new) =====
  kinematics: [
    { kind: 'number', key: 'x0', label: 'Initial Position x₀', unitKey: 'xUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['linear_suvat'], optional: true },
    { kind: 'number', key: 'v0', label: 'Initial Velocity v₀', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['linear_suvat', 'projectile', 'free_fall'] },
    { kind: 'number', key: 'a', label: 'Acceleration a', unitKey: 'aUnit', unitGroup: 'accel', defaultUnit: 'm/s^2', modes: ['linear_suvat'] },
    { kind: 'number', key: 't', label: 'Time t', unitKey: 'tUnit', unitGroup: 'time', defaultUnit: 's', modes: ['linear_suvat', 'angular'] },
    { kind: 'number', key: 'theta0', label: 'Initial Angle θ₀', unitKey: 'angleUnit', unitGroup: 'angle', defaultUnit: 'rad', modes: ['angular'], optional: true },
    { kind: 'number', key: 'w0', label: 'Initial Angular Vel ω₀', unitKey: 'wUnit', unitGroup: 'angularVel', defaultUnit: 'rad/s', modes: ['angular'] },
    { kind: 'number', key: 'alpha', label: 'Angular Accel α (rad/s²)', modes: ['angular'] },
    { kind: 'number', key: 'angleDeg', label: 'Launch Angle θ (deg)', modes: ['projectile'] },
    { kind: 'number', key: 'y0', label: 'Launch Height y₀', unitKey: 'xUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['projectile'], optional: true },
    { kind: 'number', key: 'h', label: 'Drop Height h', unitKey: 'xUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['free_fall'] },
    { kind: 'number', key: 'g', label: 'Gravity g (m/s², optional)', modes: ['projectile', 'free_fall'], optional: true },
    { kind: 'number', key: 'vA', label: 'Velocity v_A', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['relative_velocity'] },
    { kind: 'number', key: 'vB', label: 'Velocity v_B', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['relative_velocity'] },
  ],
  work_energy: [
    { kind: 'number', key: 'force', label: 'Force F', unitKey: 'forceUnit', unitGroup: 'force', defaultUnit: 'N', modes: ['work'] },
    { kind: 'number', key: 'distance', label: 'Displacement d', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['work'] },
    { kind: 'number', key: 'angleDeg', label: 'Force Angle θ (deg)', modes: ['work'], optional: true },
    { kind: 'number', key: 'mass', label: 'Mass m', unitKey: 'massUnit', unitGroup: 'mass', defaultUnit: 'kg', modes: ['kinetic', 'potential', 'conservation'] },
    { kind: 'number', key: 'velocity', label: 'Speed v', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['kinetic'] },
    { kind: 'number', key: 'height', label: 'Height h', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['potential'] },
    { kind: 'number', key: 'g', label: 'Gravity g (m/s², optional)', modes: ['potential'], optional: true },
    { kind: 'number', key: 'k', label: 'Spring Constant k', unitKey: 'kUnit', unitGroup: 'springRate', defaultUnit: 'N/m', modes: ['spring'] },
    { kind: 'number', key: 'x', label: 'Displacement x', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['spring'] },
    { kind: 'number', key: 'h1', label: 'Initial Height h₁', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['conservation'] },
    { kind: 'number', key: 'v1', label: 'Initial Speed v₁', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['conservation'] },
    { kind: 'number', key: 'h2', label: 'Final Height h₂', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['conservation'] },
    { kind: 'number', key: 'work', label: 'Useful Work W', unitKey: 'energyUnit', unitGroup: 'energy', defaultUnit: 'J', modes: ['power_efficiency'] },
    { kind: 'number', key: 'time', label: 'Duration t', unitKey: 'tUnit', unitGroup: 'time', defaultUnit: 's', modes: ['power_efficiency'] },
    { kind: 'number', key: 'pInput', label: 'Input Power P_in (optional)', unitKey: 'pUnit', unitGroup: 'power', defaultUnit: 'W', modes: ['power_efficiency'], optional: true },
    { kind: 'number', key: 'inertiaI', label: 'Mass Inertia I (kg·m²)', modes: ['rotational_ke'] },
    { kind: 'number', key: 'omega', label: 'Angular Velocity ω', unitKey: 'wUnit', unitGroup: 'angularVel', defaultUnit: 'rad/s', modes: ['rotational_ke'] },
  ],
  momentum_impulse: [
    { kind: 'number', key: 'mass', label: 'Mass m', unitKey: 'massUnit', unitGroup: 'mass', defaultUnit: 'kg', modes: ['momentum', 'impulse'] },
    { kind: 'number', key: 'velocity', label: 'Velocity v', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['momentum'] },
    { kind: 'number', key: 'force', label: 'Average Force F', unitKey: 'forceUnit', unitGroup: 'force', defaultUnit: 'N', modes: ['impulse'] },
    { kind: 'number', key: 'dt', label: 'Interval Δt', unitKey: 'tUnit', unitGroup: 'time', defaultUnit: 's', modes: ['impulse'] },
    { kind: 'number', key: 'm1', label: 'Mass m₁', unitKey: 'massUnit', unitGroup: 'mass', defaultUnit: 'kg', modes: ['collision_1d_elastic', 'collision_1d_inelastic', 'collision_2d'] },
    { kind: 'number', key: 'm2', label: 'Mass m₂', unitKey: 'massUnit', unitGroup: 'mass', defaultUnit: 'kg', modes: ['collision_1d_elastic', 'collision_1d_inelastic', 'collision_2d'] },
    { kind: 'number', key: 'v1', label: 'Initial Velocity v₁', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['collision_1d_elastic', 'collision_1d_inelastic'] },
    { kind: 'number', key: 'v2', label: 'Initial Velocity v₂', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['collision_1d_elastic', 'collision_1d_inelastic'] },
    { kind: 'number', key: 'e', label: 'Restitution e (0..1, opt. 1)', modes: ['collision_1d_elastic'], optional: true },
    { kind: 'number', key: 'v1x', label: 'v₁x', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['collision_2d'] },
    { kind: 'number', key: 'v1y', label: 'v₁y', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['collision_2d'] },
    { kind: 'number', key: 'v2x', label: 'v₂x', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['collision_2d'] },
    { kind: 'number', key: 'v2y', label: 'v₂y', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['collision_2d'] },
  ],
  friction: [
    { kind: 'number', key: 'muS', label: 'Static Coeff μ_s' },
    { kind: 'number', key: 'muK', label: 'Kinetic Coeff μ_k (optional)', optional: true },
    { kind: 'number', key: 'normalForce', label: 'Normal Force N', unitKey: 'forceUnit', unitGroup: 'force', defaultUnit: 'N', modes: ['horizontal'] },
    { kind: 'number', key: 'appliedForce', label: 'Applied Force F (optional)', unitKey: 'forceUnit', unitGroup: 'force', defaultUnit: 'N', modes: ['horizontal'], optional: true },
    { kind: 'number', key: 'mass', label: 'Mass m', unitKey: 'massUnit', unitGroup: 'mass', defaultUnit: 'kg', modes: ['horizontal', 'inclined_plane'] },
    { kind: 'number', key: 'angleDeg', label: 'Incline Angle θ (deg)', modes: ['inclined_plane'] },
  ],
  rotational_dynamics: [
    { kind: 'number', key: 'inertiaI', label: 'Mass Inertia I (kg·m²)', modes: ['torque_inertia', 'spin_up'] },
    { kind: 'number', key: 'alpha', label: 'Angular Accel α (rad/s²)', modes: ['torque_inertia', 'solve_inertia'] },
    { kind: 'number', key: 'omega', label: 'Angular Velocity ω (optional)', unitKey: 'wUnit', unitGroup: 'angularVel', defaultUnit: 'rad/s', modes: ['torque_inertia'], optional: true },
    { kind: 'number', key: 'torque', label: 'Net Torque τ', unitKey: 'momentUnit', unitGroup: 'moment', defaultUnit: 'N*m', modes: ['solve_inertia'] },
    { kind: 'number', key: 'w0', label: 'Initial Speed ω₀', unitKey: 'wUnit', unitGroup: 'angularVel', defaultUnit: 'rad/s', modes: ['spin_up'] },
    { kind: 'number', key: 'wf', label: 'Final Speed ω_f', unitKey: 'wUnit', unitGroup: 'angularVel', defaultUnit: 'rad/s', modes: ['spin_up'] },
    { kind: 'number', key: 't', label: 'Spin-up Time t', unitKey: 'tUnit', unitGroup: 'time', defaultUnit: 's', modes: ['spin_up'] },
  ],

  // ===== ELECTRICAL & ELECTRONICS (10 new) =====
  kirchhoff_laws: [
    { kind: 'number', key: 'i1', label: 'Entering Current I₁', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A', modes: ['kcl'] },
    { kind: 'number', key: 'i2', label: 'Entering Current I₂', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A', modes: ['kcl'] },
    { kind: 'number', key: 'i3', label: 'Entering Current I₃ (opt.)', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A', modes: ['kcl'], optional: true },
    { kind: 'number', key: 'iOut1', label: 'Leaving Current I_out1 (opt.)', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A', modes: ['kcl'], optional: true },
    { kind: 'number', key: 'iOut2', label: 'Leaving Current I_out2 (opt.)', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A', modes: ['kcl'], optional: true },
    { kind: 'number', key: 'vSource', label: 'Source Voltage V_s', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V', modes: ['kvl', 'divider_network'] },
    { kind: 'number', key: 'v1', label: 'Drop V₁', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V', modes: ['kvl'] },
    { kind: 'number', key: 'v2', label: 'Drop V₂ (opt.)', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V', modes: ['kvl'], optional: true },
    { kind: 'number', key: 'v3', label: 'Drop V₃ (opt.)', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V', modes: ['kvl'], optional: true },
    { kind: 'number', key: 'r1', label: 'Series Resistor R₁', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['divider_network'] },
    { kind: 'number', key: 'r2', label: 'Bottom Resistor R₂', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['divider_network'] },
    { kind: 'number', key: 'rLoad', label: 'Load Resistor R_L (opt.)', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['divider_network'], optional: true },
  ],
  nodal_analysis: [
    { kind: 'number', key: 'i1', label: 'Injection I₁ (Node 1)', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A' },
    { kind: 'number', key: 'i2', label: 'Injection I₂ (Node 2)', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A' },
    { kind: 'number', key: 'i3', label: 'Injection I₃ (Node 3)', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A', modes: ['three_node'] },
    { kind: 'number', key: 'r1', label: 'Ground R₁', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω' },
    { kind: 'number', key: 'r2', label: 'Ground R₂', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω' },
    { kind: 'number', key: 'r3', label: 'Ground R₃', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['three_node'] },
    { kind: 'number', key: 'r12', label: 'Branch R₁₂', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω' },
    { kind: 'number', key: 'r23', label: 'Branch R₂₃', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['three_node'] },
    { kind: 'number', key: 'r13', label: 'Branch R₁₃ (optional)', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['three_node'], optional: true },
  ],
  mesh_analysis: [
    { kind: 'number', key: 'v1', label: 'Loop 1 Source V₁', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V' },
    { kind: 'number', key: 'v2', label: 'Loop 2 Source V₂', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V' },
    { kind: 'number', key: 'v3', label: 'Loop 3 Source V₃', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V', modes: ['three_mesh'] },
    { kind: 'number', key: 'r1', label: 'Loop 1 R₁', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω' },
    { kind: 'number', key: 'r2', label: 'Loop 2 R₂', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω' },
    { kind: 'number', key: 'r3', label: 'Loop 3 R₃', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['three_mesh'] },
    { kind: 'number', key: 'rs', label: 'Shared Branch R_s', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['two_mesh'] },
    { kind: 'number', key: 'r12', label: 'Shared R₁₂', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['three_mesh'] },
    { kind: 'number', key: 'r23', label: 'Shared R₂₃', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['three_mesh'] },
    { kind: 'number', key: 'r13', label: 'Shared R₁₃ (optional)', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['three_mesh'], optional: true },
  ],
  transient_circuits: [
    { kind: 'number', key: 'voltage', label: 'Step / Initial Voltage V₀', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V' },
    { kind: 'number', key: 'resistance', label: 'Resistance R', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω' },
    { kind: 'number', key: 'capacitance', label: 'Capacitance C', unitKey: 'capacitanceUnit', unitGroup: 'capacitance', defaultUnit: 'μF', modes: ['rc_charge', 'rc_discharge', 'rlc_step'] },
    { kind: 'number', key: 'inductance', label: 'Inductance L', unitKey: 'inductanceUnit', unitGroup: 'inductance', defaultUnit: 'mH', modes: ['rl_step', 'rlc_step'] },
    { kind: 'number', key: 'time', label: 'Evaluate at Time t (opt.)', unitKey: 'timeUnit', unitGroup: 'time', defaultUnit: 'ms', modes: ['rc_charge', 'rc_discharge', 'rl_step'], optional: true },
  ],
  transformer: [
    { kind: 'number', key: 'v1', label: 'Primary Voltage V₁', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V', modes: ['ideal'] },
    { kind: 'number', key: 'n1', label: 'Primary Turns N₁', modes: ['ideal'] },
    { kind: 'number', key: 'n2', label: 'Secondary Turns N₂', modes: ['ideal'] },
    { kind: 'number', key: 'i2', label: 'Secondary Current I₂ (opt.)', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A', modes: ['ideal'], optional: true },
    { kind: 'number', key: 'ratedVA', label: 'Rated Power S', unitKey: 'vaUnit', unitGroup: 'apparentPower', defaultUnit: 'kVA', modes: ['efficiency_losses'] },
    { kind: 'number', key: 'pf', label: 'Load Power Factor (0..1)', modes: ['efficiency_losses'], optional: true },
    { kind: 'number', key: 'loadFrac', label: 'Load Fraction x (e.g. 0.75)', modes: ['efficiency_losses'], optional: true },
    { kind: 'number', key: 'pCore', label: 'Core Loss P_fe', unitKey: 'powerUnit', unitGroup: 'power', defaultUnit: 'W', modes: ['efficiency_losses'] },
    { kind: 'number', key: 'pCopper', label: 'Full-Load Copper Loss P_cu', unitKey: 'powerUnit', unitGroup: 'power', defaultUnit: 'W', modes: ['efficiency_losses'] },
  ],
  filters: [
    { kind: 'number', key: 'resistance', label: 'Resistance R', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω' },
    { kind: 'number', key: 'capacitance', label: 'Capacitance C', unitKey: 'capacitanceUnit', unitGroup: 'capacitance', defaultUnit: 'μF' },
    { kind: 'number', key: 'inductance', label: 'Inductance L', unitKey: 'inductanceUnit', unitGroup: 'inductance', defaultUnit: 'mH', modes: ['rlc_bandpass', 'rlc_bandstop'] },
  ],
  three_phase_advanced: [
    { kind: 'number', key: 'vLine', label: 'Line-to-Line Voltage V_L', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V' },
    { kind: 'number', key: 'rPhase', label: 'Phase Resistance R', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['balanced_wye', 'balanced_delta'] },
    { kind: 'number', key: 'xPhase', label: 'Phase Reactance X (+L/−C)', unitKey: 'resistanceUnit', unitGroup: 'resistance', defaultUnit: 'Ω', modes: ['balanced_wye', 'balanced_delta'], optional: true },
    { kind: 'number', key: 'ra', label: 'Phase A R_A (Ω)', modes: ['unbalanced_wye'] },
    { kind: 'number', key: 'xa', label: 'Phase A X_A (Ω, opt.)', modes: ['unbalanced_wye'], optional: true },
    { kind: 'number', key: 'rb', label: 'Phase B R_B (Ω)', modes: ['unbalanced_wye'] },
    { kind: 'number', key: 'xb', label: 'Phase B X_B (Ω, opt.)', modes: ['unbalanced_wye'], optional: true },
    { kind: 'number', key: 'rc', label: 'Phase C R_C (Ω)', modes: ['unbalanced_wye'] },
    { kind: 'number', key: 'xc', label: 'Phase C X_C (Ω, opt.)', modes: ['unbalanced_wye'], optional: true },
  ],
  motor_calculator: [
    { kind: 'number', key: 'frequency', label: 'Supply Frequency f', unitKey: 'freqUnit', unitGroup: 'frequency', defaultUnit: 'Hz', modes: ['induction'] },
    { kind: 'number', key: 'poles', label: 'Poles p (even: 2, 4, 6...)', modes: ['induction'] },
    { kind: 'number', key: 'speedRpm', label: 'Rotor Speed n (rpm)' },
    { kind: 'number', key: 'pOut', label: 'Shaft Output Power P_out', unitKey: 'powerUnit', unitGroup: 'power', defaultUnit: 'kW' },
    { kind: 'number', key: 'efficiencyPct', label: 'Efficiency η (%)', modes: ['torque_efficiency'], optional: true },
  ],
  cable_sizing: [
    { kind: 'select', key: 'conductor', label: 'Conductor Material', defaultValue: 'copper', options: [{ value: 'copper', label: 'Copper (IEC 60028)' }, { value: 'aluminum', label: 'Aluminum (IEC 60228)' }] },
    { kind: 'select', key: 'phaseSystem', label: 'System', defaultValue: 'three_phase', options: [{ value: 'three_phase', label: '3-Phase AC' }, { value: 'single_phase', label: '1-Phase AC / DC' }] },
    { kind: 'number', key: 'current', label: 'Load Current I', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A' },
    { kind: 'number', key: 'voltage', label: 'System Voltage V', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V' },
    { kind: 'number', key: 'length', label: 'One-Way Length L', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm' },
    { kind: 'number', key: 'tempC', label: 'Conductor Temp (°C, opt. 30)', optional: true },
    { kind: 'number', key: 'areaMm2', label: 'Cross-Section A (mm²)', modes: ['voltage_drop'] },
    { kind: 'number', key: 'maxDropPct', label: 'Max Voltage Drop (%)', modes: ['min_section'] },
  ],
  electrical_protection: [
    { kind: 'number', key: 'vLine', label: 'System Voltage V_LL', unitKey: 'voltageUnit', unitGroup: 'voltage', defaultUnit: 'V', modes: ['fault_current'] },
    { kind: 'number', key: 'rTotal', label: 'Total Fault Resistance R (Ω)', modes: ['fault_current'], optional: true },
    { kind: 'number', key: 'xTotal', label: 'Total Fault Reactance X (Ω)', modes: ['fault_current'], optional: true },
    { kind: 'number', key: 'breakerIcuKA', label: 'Breaker I_cu (kA, opt.)', modes: ['fault_current'], optional: true },
    { kind: 'number', key: 'loadCurrent', label: 'Design Load Current I_b', unitKey: 'currentUnit', unitGroup: 'current', defaultUnit: 'A', modes: ['fuse_selection'] },
    { kind: 'number', key: 'safetyFactor', label: 'Factor k (opt. 1.25)', modes: ['fuse_selection'], optional: true },
    { kind: 'number', key: 'faultCurrentA', label: 'Fault Current I_f (A, opt.)', modes: ['fuse_selection'], optional: true },
    { kind: 'number', key: 'clearTimeS', label: 'Clearing Time t (s, opt.)', modes: ['fuse_selection'], optional: true },
  ],

  // ===== THERMODYNAMICS (4 new) =====
  fluid_mechanics: [
    { kind: 'number', key: 'density', label: 'Fluid Density ρ', unitKey: 'densityUnit', unitGroup: 'density', defaultUnit: 'kg/m^3' },
    { kind: 'number', key: 'depth', label: 'Depth h', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['hydrostatic'] },
    { kind: 'number', key: 'pSurface', label: 'Surface P₀ (opt. 1 atm)', unitKey: 'pressureUnit', unitGroup: 'pressure', defaultUnit: 'kPa', modes: ['hydrostatic'], optional: true },
    { kind: 'number', key: 'p1', label: 'Pressure P₁', unitKey: 'pressureUnit', unitGroup: 'pressure', defaultUnit: 'kPa', modes: ['bernoulli'] },
    { kind: 'number', key: 'v1', label: 'Velocity v₁', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['bernoulli'] },
    { kind: 'number', key: 'z1', label: 'Elevation z₁', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['bernoulli'] },
    { kind: 'number', key: 'v2', label: 'Velocity v₂', unitKey: 'vUnit', unitGroup: 'velocity', defaultUnit: 'm/s', modes: ['bernoulli'] },
    { kind: 'number', key: 'z2', label: 'Elevation z₂', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['bernoulli'] },
    { kind: 'number', key: 'hLoss', label: 'Head Loss h_L (m, opt.)', modes: ['bernoulli'], optional: true },
    { kind: 'number', key: 'viscosity', label: 'Dynamic Viscosity μ', unitKey: 'viscUnit', unitGroup: 'viscosity', defaultUnit: 'Pa*s', modes: ['pipe_flow'] },
    { kind: 'number', key: 'diameter', label: 'Pipe Inner Dia D', unitKey: 'diamUnit', unitGroup: 'length', defaultUnit: 'mm', modes: ['pipe_flow'] },
    { kind: 'number', key: 'length', label: 'Pipe Length L', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['pipe_flow'] },
    { kind: 'number', key: 'flowRate', label: 'Volumetric Flow Q', unitKey: 'flowUnit', unitGroup: 'flowRate', defaultUnit: 'm^3/s', modes: ['pipe_flow'] },
    { kind: 'number', key: 'roughnessMm', label: 'Roughness ε (mm, opt.)', modes: ['pipe_flow'], optional: true },
    { kind: 'number', key: 'kMinor', label: 'Minor Loss ΣK (opt.)', modes: ['pipe_flow'], optional: true },
  ],
  pumps_turbines: [
    { kind: 'number', key: 'density', label: 'Fluid Density ρ', unitKey: 'densityUnit', unitGroup: 'density', defaultUnit: 'kg/m^3', modes: ['pump', 'turbine'] },
    { kind: 'number', key: 'flowRate', label: 'Flow Rate Q', unitKey: 'flowUnit', unitGroup: 'flowRate', defaultUnit: 'm^3/s', modes: ['pump', 'turbine'] },
    { kind: 'number', key: 'head', label: 'Head H', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['pump', 'turbine'] },
    { kind: 'number', key: 'efficiencyPct', label: 'Efficiency η (%)', modes: ['pump', 'turbine'] },
    { kind: 'number', key: 'hShutoff', label: 'Shutoff Head H₀ (m)', modes: ['operating_point'] },
    { kind: 'number', key: 'pumpCoeffA', label: 'Pump Coeff a (m/(m³/s)²)', modes: ['operating_point'] },
    { kind: 'number', key: 'hStatic', label: 'Static Head H_s (m)', modes: ['operating_point'] },
    { kind: 'number', key: 'sysCoeffK', label: 'System Coeff k (m/(m³/s)²)', modes: ['operating_point'] },
  ],
  heat_exchanger: [
    { kind: 'number', key: 'thIn', label: 'Hot Inlet T_h,in', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: '°C' },
    { kind: 'number', key: 'thOut', label: 'Hot Outlet T_h,out', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: '°C', modes: ['lmtd_counter', 'lmtd_parallel'] },
    { kind: 'number', key: 'tcIn', label: 'Cold Inlet T_c,in', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: '°C' },
    { kind: 'number', key: 'tcOut', label: 'Cold Outlet T_c,out', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: '°C', modes: ['lmtd_counter', 'lmtd_parallel'] },
    { kind: 'number', key: 'heatDuty', label: 'Heat Duty Q̇', unitKey: 'powerUnit', unitGroup: 'power', defaultUnit: 'kW', modes: ['lmtd_counter', 'lmtd_parallel'] },
    { kind: 'number', key: 'overallU', label: 'Overall U (W/m²·K)' },
    { kind: 'number', key: 'cHot', label: 'Hot Rate C_h', unitKey: 'cRateUnit', unitGroup: 'heatCapacityRate', defaultUnit: 'kW/K', modes: ['ntu_counter', 'ntu_parallel'] },
    { kind: 'number', key: 'cCold', label: 'Cold Rate C_c', unitKey: 'cRateUnit', unitGroup: 'heatCapacityRate', defaultUnit: 'kW/K', modes: ['ntu_counter', 'ntu_parallel'] },
    { kind: 'number', key: 'area', label: 'Surface Area A', unitKey: 'areaUnit', unitGroup: 'area', defaultUnit: 'm^2', modes: ['ntu_counter', 'ntu_parallel'] },
  ],
  refrigeration_hvac: [
    { kind: 'number', key: 'h1', label: 'h₁ Evap Outlet (kJ/kg)', modes: ['vapor_compression'] },
    { kind: 'number', key: 'h2', label: 'h₂ Comp Outlet (kJ/kg)', modes: ['vapor_compression'] },
    { kind: 'number', key: 'h3', label: 'h₃ Cond Outlet (kJ/kg)', modes: ['vapor_compression'] },
    { kind: 'number', key: 'massFlow', label: 'Refrigerant ṁ (opt.)', unitKey: 'massFlowUnit', unitGroup: 'massFlow', defaultUnit: 'kg/s', modes: ['vapor_compression'], optional: true },
    { kind: 'number', key: 'tDryBulbC', label: 'Dry-Bulb Temp (°C)', modes: ['psychrometrics'] },
    { kind: 'number', key: 'rhPct', label: 'Relative Humidity RH (%)', modes: ['psychrometrics'] },
    { kind: 'number', key: 'pressureKPa', label: 'Barometric P (kPa, opt. 101.325)', modes: ['psychrometrics'], optional: true },
  ],

  // ===== MACHINE DESIGN (7 new) =====
  shaft_design: [
    { kind: 'select', key: 'material', label: 'Shaft Steel', defaultValue: 'aisi_1045_hr', modes: ['combined_sizing'], options: [
      { value: 'aisi_1018_cd', label: 'AISI 1018 CD (Sy=370 MPa)' },
      { value: 'aisi_1045_hr', label: 'AISI 1045 HR (Sy=310 MPa)' },
      { value: 'aisi_4140_qt', label: 'AISI 4140 QT (Sy=655 MPa)' },
      { value: 'ss_304', label: 'AISI 304 SS (Sy=215 MPa)' },
    ] },
    { kind: 'number', key: 'torque', label: 'Torque T', unitKey: 'momentUnit', unitGroup: 'moment', defaultUnit: 'N*m' },
    { kind: 'number', key: 'bendingMoment', label: 'Bending Moment M', unitKey: 'momentUnit', unitGroup: 'moment', defaultUnit: 'N*m', modes: ['combined_sizing'] },
    { kind: 'number', key: 'yieldMPa', label: 'Custom Yield S_y (MPa, opt.)', modes: ['combined_sizing'], optional: true },
    { kind: 'number', key: 'safetyFactor', label: 'Safety Factor n', modes: ['combined_sizing'] },
    { kind: 'number', key: 'power', label: 'Or Power P (if T blank)', unitKey: 'powerUnit', unitGroup: 'power', defaultUnit: 'kW', modes: ['stress_twist'], optional: true },
    { kind: 'number', key: 'speedRpm', label: 'Speed n (rpm, if T blank)', modes: ['stress_twist'], optional: true },
    { kind: 'number', key: 'outerDia', label: 'Outer Dia D_o', unitKey: 'diamUnit', unitGroup: 'length', defaultUnit: 'mm', modes: ['stress_twist'] },
    { kind: 'number', key: 'innerDia', label: 'Inner Dia D_i (0 = solid)', unitKey: 'diamUnit', unitGroup: 'length', defaultUnit: 'mm', modes: ['stress_twist'], optional: true },
    { kind: 'number', key: 'length', label: 'Shaft Length L', unitKey: 'lengthUnit', unitGroup: 'length', defaultUnit: 'm', modes: ['stress_twist'] },
    { kind: 'number', key: 'shearModulus', label: 'Shear Modulus G (GPa)', modes: ['stress_twist'] },
  ],
  gear_calculator: [
    { kind: 'number', key: 'moduleMm', label: 'Normal Module m_n (mm)' },
    { kind: 'number', key: 'z1', label: 'Pinion Teeth z₁' },
    { kind: 'number', key: 'z2', label: 'Gear Teeth z₂' },
    { kind: 'number', key: 'pressureAngleDeg', label: 'Pressure Angle α (deg, opt. 20)', optional: true },
    { kind: 'number', key: 'helixAngleDeg', label: 'Helix Angle β (deg)', modes: ['helical_gear'] },
    { kind: 'number', key: 'power', label: 'Transmitted Power P', unitKey: 'powerUnit', unitGroup: 'power', defaultUnit: 'kW' },
    { kind: 'number', key: 'speedRpm', label: 'Pinion Speed n₁ (rpm)' },
  ],
  bearing_calculator: [
    { kind: 'number', key: 'radialForce', label: 'Radial Load F_r', unitKey: 'forceUnit', unitGroup: 'force', defaultUnit: 'kN' },
    { kind: 'number', key: 'axialForce', label: 'Axial Load F_a (opt.)', unitKey: 'forceUnit', unitGroup: 'force', defaultUnit: 'kN', optional: true },
    { kind: 'number', key: 'factorX', label: 'Radial Factor X (opt. 1)', optional: true },
    { kind: 'number', key: 'factorY', label: 'Axial Factor Y (opt. 0)', optional: true },
    { kind: 'number', key: 'dynamicRatingC', label: 'Dynamic Load Rating C', unitKey: 'forceUnit', unitGroup: 'force', defaultUnit: 'kN' },
    { kind: 'number', key: 'speedRpm', label: 'Speed n (rpm)' },
    { kind: 'number', key: 'targetHours', label: 'Target Life (h, optional)', optional: true },
    { kind: 'number', key: 'limitSpeedRpm', label: 'Limiting Speed (rpm, opt.)', optional: true },
  ],
  spring_design: [
    { kind: 'number', key: 'wireDia', label: 'Wire Diameter d (mm)' },
    { kind: 'number', key: 'meanDia', label: 'Mean Coil Dia D (mm)' },
    { kind: 'number', key: 'activeCoils', label: 'Active Coils N_a' },
    { kind: 'number', key: 'shearModulusG', label: 'Shear Modulus G (GPa)', modes: ['helical_compression', 'helical_extension'] },
    { kind: 'number', key: 'force', label: 'Axial Force F', unitKey: 'forceUnit', unitGroup: 'force', defaultUnit: 'N', modes: ['helical_compression', 'helical_extension'] },
    { kind: 'number', key: 'modulusE', label: 'Elastic Modulus E (GPa)', modes: ['torsion_spring'] },
    { kind: 'number', key: 'torque', label: 'Applied Torque M', unitKey: 'momentUnit', unitGroup: 'moment', defaultUnit: 'N*m', modes: ['torsion_spring'] },
  ],
  belt_chain_drive: [
    { kind: 'number', key: 'd1', label: 'Driver Pulley D₁ (mm)', modes: ['belt_drive'] },
    { kind: 'number', key: 'd2', label: 'Driven Pulley D₂ (mm)', modes: ['belt_drive'] },
    { kind: 'number', key: 'centerDist', label: 'Center Distance C (mm)', modes: ['belt_drive'] },
    { kind: 'number', key: 'mu', label: 'Friction Coeff μ (opt. 0.3)', modes: ['belt_drive'], optional: true },
    { kind: 'number', key: 'z1', label: 'Driver Teeth z₁', modes: ['chain_drive'] },
    { kind: 'number', key: 'z2', label: 'Driven Teeth z₂', modes: ['chain_drive'] },
    { kind: 'number', key: 'pitchMm', label: 'Chain Pitch p (mm)', modes: ['chain_drive'] },
    { kind: 'number', key: 'centerPitches', label: 'Center Dist (pitches, opt. 30)', modes: ['chain_drive'], optional: true },
    { kind: 'number', key: 'speedRpm', label: 'Driver Speed n₁ (rpm)' },
    { kind: 'number', key: 'power', label: 'Transmitted Power P', unitKey: 'powerUnit', unitGroup: 'power', defaultUnit: 'kW' },
  ],
  clutch_brake: [
    { kind: 'number', key: 'clampForce', label: 'Clamping Force F_a', unitKey: 'forceUnit', unitGroup: 'force', defaultUnit: 'N', modes: ['plate_clutch'] },
    { kind: 'number', key: 'mu', label: 'Friction Coeff μ', modes: ['plate_clutch'] },
    { kind: 'number', key: 'outerRadius', label: 'Outer Radius r_o (mm)', modes: ['plate_clutch'] },
    { kind: 'number', key: 'innerRadius', label: 'Inner Radius r_i (mm)', modes: ['plate_clutch'] },
    { kind: 'number', key: 'surfaces', label: 'Friction Surfaces N (opt. 1)', modes: ['plate_clutch'], optional: true },
    { kind: 'number', key: 'inertiaI', label: 'Rotating Inertia I (kg·m²)', modes: ['brake_stop'] },
    { kind: 'number', key: 'omega', label: 'Initial Speed ω₀', unitKey: 'wUnit', unitGroup: 'angularVel', defaultUnit: 'rad/s', modes: ['brake_stop'] },
    { kind: 'number', key: 'brakeTorque', label: 'Braking Torque T_b', unitKey: 'momentUnit', unitGroup: 'moment', defaultUnit: 'N*m', modes: ['brake_stop'] },
  ],
  power_transmission: [
    { kind: 'number', key: 'pInput', label: 'Input Power P_in', unitKey: 'powerUnit', unitGroup: 'power', defaultUnit: 'kW' },
    { kind: 'number', key: 'nInput', label: 'Input Speed n_in (rpm)' },
    { kind: 'number', key: 'ratio1', label: 'Stage 1 Ratio i₁ (opt. 1)', optional: true },
    { kind: 'number', key: 'eta1Pct', label: 'Stage 1 η₁ % (opt. 100)', optional: true },
    { kind: 'number', key: 'ratio2', label: 'Stage 2 Ratio i₂ (opt. 1)', optional: true },
    { kind: 'number', key: 'eta2Pct', label: 'Stage 2 η₂ % (opt. 100)', optional: true },
    { kind: 'number', key: 'ratio3', label: 'Stage 3 Ratio i₃ (opt. 1)', optional: true },
    { kind: 'number', key: 'eta3Pct', label: 'Stage 3 η₃ % (opt. 100)', optional: true },
  ],

  // ===== CHEMICAL ENGINEERING (10 new) =====
  stoichiometry: [
    { kind: 'number', key: 'molarMass', label: 'Molar Mass M (g/mol)', modes: ['moles_mass'] },
    { kind: 'number', key: 'mass', label: 'Sample Mass m', unitKey: 'massUnit', unitGroup: 'mass', defaultUnit: 'g', modes: ['moles_mass'] },
    { kind: 'number', key: 'coeffA', label: 'Coeff a (Reagent A)', modes: ['limiting_reagent'] },
    { kind: 'number', key: 'coeffB', label: 'Coeff b (Reagent B)', modes: ['limiting_reagent'] },
    { kind: 'number', key: 'coeffC', label: 'Coeff c (Product C)', modes: ['limiting_reagent'] },
    { kind: 'number', key: 'molesA', label: 'Moles n_A', unitKey: 'amountUnit', unitGroup: 'amount', defaultUnit: 'mol', modes: ['limiting_reagent'] },
    { kind: 'number', key: 'molesB', label: 'Moles n_B', unitKey: 'amountUnit', unitGroup: 'amount', defaultUnit: 'mol', modes: ['limiting_reagent'] },
    { kind: 'number', key: 'molarMassC', label: 'Product M_C (g/mol, opt.)', modes: ['limiting_reagent'], optional: true },
    { kind: 'number', key: 'actualYield', label: 'Actual Yield C (mol, opt.)', modes: ['limiting_reagent'], optional: true },
  ],
  mass_balance: [
    { kind: 'number', key: 'm1', label: 'Stream 1 Flow ṁ₁', unitKey: 'massFlowUnit', unitGroup: 'massFlow', defaultUnit: 'kg/s', modes: ['mixer'] },
    { kind: 'number', key: 'x1', label: 'Stream 1 Fraction x₁ (0..1)', modes: ['mixer'] },
    { kind: 'number', key: 'm2', label: 'Stream 2 Flow ṁ₂', unitKey: 'massFlowUnit', unitGroup: 'massFlow', defaultUnit: 'kg/s', modes: ['mixer'] },
    { kind: 'number', key: 'x2', label: 'Stream 2 Fraction x₂ (0..1)', modes: ['mixer'] },
    { kind: 'number', key: 'mFeed', label: 'Feed Flow ṁ_F', unitKey: 'massFlowUnit', unitGroup: 'massFlow', defaultUnit: 'kg/s', modes: ['separator'] },
    { kind: 'number', key: 'xFeed', label: 'Feed Fraction x_F (0..1)', modes: ['separator'] },
    { kind: 'number', key: 'xOverhead', label: 'Overhead Fraction x_D (0..1)', modes: ['separator'] },
    { kind: 'number', key: 'xBottoms', label: 'Bottoms Fraction x_B (0..1)', modes: ['separator'] },
    { kind: 'number', key: 'mInitial', label: 'Initial Tank Mass M₀ (kg)', modes: ['unsteady_tank'] },
    { kind: 'number', key: 'mInRate', label: 'Inlet Rate ṁ_in (kg/s)', modes: ['unsteady_tank'] },
    { kind: 'number', key: 'mOutRate', label: 'Outlet Rate ṁ_out (kg/s)', modes: ['unsteady_tank'] },
    { kind: 'number', key: 'time', label: 'Elapsed Time t', unitKey: 'timeUnit', unitGroup: 'time', defaultUnit: 's', modes: ['unsteady_tank'] },
  ],
  energy_balance: [
    { kind: 'number', key: 'massFlow', label: 'Mass Flow ṁ', unitKey: 'massFlowUnit', unitGroup: 'massFlow', defaultUnit: 'kg/s', modes: ['sensible_heat'] },
    { kind: 'number', key: 'cp', label: 'Specific Heat c_p', unitKey: 'cpUnit', unitGroup: 'specificHeat', defaultUnit: 'kJ/(kg*K)', modes: ['sensible_heat', 'phase_change'] },
    { kind: 'number', key: 'tIn', label: 'Inlet Temp T_in', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: '°C', modes: ['sensible_heat'] },
    { kind: 'number', key: 'tOut', label: 'Outlet Temp T_out', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: '°C', modes: ['sensible_heat'] },
    { kind: 'number', key: 'shaftWorkKW', label: 'Shaft Work Ẇ_s (kW, opt.)', modes: ['sensible_heat'], optional: true },
    { kind: 'number', key: 'mass', label: 'Mass m', unitKey: 'massUnit', unitGroup: 'mass', defaultUnit: 'kg', modes: ['phase_change'] },
    { kind: 'number', key: 'deltaT', label: 'Temp Change ΔT (K, opt.)', modes: ['phase_change'], optional: true },
    { kind: 'number', key: 'latentHeat', label: 'Latent Heat ΔH_lat', unitKey: 'energySpecUnit', unitGroup: 'specificEnergy', defaultUnit: 'kJ/kg', modes: ['phase_change'] },
    { kind: 'number', key: 'm1', label: 'Stream 1 Mass/Flow m₁', modes: ['adiabatic_mix'] },
    { kind: 'number', key: 'cp1', label: 'c_p1 (kJ/kg·K)', modes: ['adiabatic_mix'] },
    { kind: 'number', key: 't1', label: 'Temp T₁', modes: ['adiabatic_mix'] },
    { kind: 'number', key: 'm2', label: 'Stream 2 Mass/Flow m₂', modes: ['adiabatic_mix'] },
    { kind: 'number', key: 'cp2', label: 'c_p2 (kJ/kg·K)', modes: ['adiabatic_mix'] },
    { kind: 'number', key: 't2', label: 'Temp T₂', modes: ['adiabatic_mix'] },
  ],
  concentration: [
    { kind: 'number', key: 'soluteMass', label: 'Solute Mass', unitKey: 'soluteUnit', unitGroup: 'mass', defaultUnit: 'g', modes: ['aqueous_full'] },
    { kind: 'number', key: 'molarMass', label: 'Solute M (g/mol)', modes: ['aqueous_full'] },
    { kind: 'number', key: 'solutionVolume', label: 'Solution Volume', unitKey: 'volumeUnit', unitGroup: 'volume', defaultUnit: 'L', modes: ['aqueous_full'] },
    { kind: 'number', key: 'eqFactor', label: 'Equivalence n_eq (opt. 1)', modes: ['aqueous_full'], optional: true },
    { kind: 'number', key: 'solutionDensityGPerL', label: 'Solution Density (g/L, opt. 1000)', modes: ['aqueous_full'], optional: true },
    { kind: 'number', key: 'solventMolarMass', label: 'Solvent M (g/mol, opt. 18.015)', modes: ['aqueous_full'], optional: true },
    { kind: 'number', key: 'vSolute', label: 'Solute Volume', modes: ['vol_pct'] },
    { kind: 'number', key: 'vTotal', label: 'Total Solution Volume', modes: ['vol_pct'] },
  ],
  dilution: [
    { kind: 'number', key: 'c1', label: 'Stock Conc. C₁' },
    { kind: 'number', key: 'v1', label: 'Volume V₁', modes: ['solve_v2', 'mix_two'] },
    { kind: 'number', key: 'c2', label: 'Target / Sol.2 Conc. C₂' },
    { kind: 'number', key: 'v2', label: 'Final / Sol.2 Volume V₂', modes: ['solve_v1', 'mix_two'] },
  ],
  reaction_kinetics: [
    { kind: 'number', key: 'cA0', label: 'Initial [A]₀ (mol/L)', modes: ['zero_order', 'first_order', 'second_order'] },
    { kind: 'number', key: 'kRate', label: 'Rate Constant k (SI/s basis)', modes: ['zero_order', 'first_order', 'second_order'] },
    { kind: 'number', key: 'time', label: 'Reaction Time t', unitKey: 'timeUnit', unitGroup: 'time', defaultUnit: 's', modes: ['zero_order', 'first_order', 'second_order'] },
    { kind: 'number', key: 'preExpA', label: 'Pre-Exp Factor A', modes: ['arrhenius'] },
    { kind: 'number', key: 'eaKJPerMol', label: 'Activation Energy E_a (kJ/mol)', modes: ['arrhenius'] },
    { kind: 'number', key: 'temperature', label: 'Temperature T₁', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: 'K', modes: ['arrhenius'] },
    { kind: 'number', key: 't2', label: 'Compare Temp T₂ (opt.)', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: 'K', modes: ['arrhenius'], optional: true },
  ],
  chemical_equilibrium: [
    { kind: 'number', key: 'kc', label: 'Equilibrium Constant K_c', modes: ['kc_kp', 'ice_ab_c'] },
    { kind: 'number', key: 'temperature', label: 'Temperature T', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: 'K', modes: ['kc_kp'] },
    { kind: 'number', key: 'deltaN', label: 'Δn_gas (prod − react)', modes: ['kc_kp'] },
    { kind: 'number', key: 'qVal', label: 'Reaction Quotient Q (opt.)', modes: ['kc_kp'], optional: true },
    { kind: 'number', key: 'a0', label: 'Initial [A]₀ (mol/L)', modes: ['ice_ab_c'] },
    { kind: 'number', key: 'k1', label: 'Known K₁ at T₁', modes: ['vant_hoff'] },
    { kind: 'number', key: 't1', label: 'Temperature T₁', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: 'K', modes: ['vant_hoff'] },
    { kind: 'number', key: 't2', label: 'New Temperature T₂', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: 'K', modes: ['vant_hoff'] },
    { kind: 'number', key: 'deltaH_kJ', label: 'Reaction Enthalpy ΔH° (kJ/mol)', modes: ['vant_hoff'] },
  ],
  reactor_calculator: [
    { kind: 'select', key: 'order', label: 'Reaction Order', defaultValue: '1', options: [{ value: '0', label: '0th Order' }, { value: '1', label: '1st Order' }, { value: '2', label: '2nd Order' }] },
    { kind: 'number', key: 'kRate', label: 'Rate Constant k (s, mol/L basis)' },
    { kind: 'number', key: 'cA0', label: 'Initial/Inlet [A]₀ (mol/L)' },
    { kind: 'number', key: 'conversionX', label: 'Conversion X (0 < X < 1)' },
    { kind: 'number', key: 'volFlow', label: 'Volumetric Flow v₀', unitKey: 'flowUnit', unitGroup: 'flowRate', defaultUnit: 'L/s', modes: ['cstr', 'pfr'] },
  ],
  distillation: [
    { kind: 'number', key: 'xA', label: 'Liquid Mole Fraction x_A', modes: ['raoult_vle', 'henrys_law'] },
    { kind: 'number', key: 'pSatA', label: 'Vapor Pressure P_A^sat', modes: ['raoult_vle'] },
    { kind: 'number', key: 'pSatB', label: 'Vapor Pressure P_B^sat', modes: ['raoult_vle'] },
    { kind: 'number', key: 'henryConstH', label: "Henry's Constant H", modes: ['henrys_law'] },
    { kind: 'number', key: 'alpha', label: 'Relative Volatility α (> 1)', modes: ['fenske_stages'] },
    { kind: 'number', key: 'xD', label: 'Distillate x_D (0..1)', modes: ['fenske_stages'] },
    { kind: 'number', key: 'xB', label: 'Bottoms x_B (0..1)', modes: ['fenske_stages'] },
  ],
  gas_mixture: [
    { kind: 'number', key: 'pressure', label: 'Total Pressure P', unitKey: 'pressureUnit', unitGroup: 'pressure', defaultUnit: 'kPa' },
    { kind: 'number', key: 'temperature', label: 'Temperature T', unitKey: 'tempUnit', unitGroup: 'temperature', defaultUnit: '°C' },
    { kind: 'number', key: 'y1', label: 'Mole Fraction y₁' },
    { kind: 'number', key: 'm1', label: 'Molar Mass M₁ (g/mol)' },
    { kind: 'number', key: 'y2', label: 'Mole Fraction y₂', optional: true },
    { kind: 'number', key: 'm2', label: 'Molar Mass M₂ (g/mol)', optional: true },
    { kind: 'number', key: 'y3', label: 'Mole Fraction y₃ (opt.)', optional: true },
    { kind: 'number', key: 'm3', label: 'Molar Mass M₃ (g/mol, opt.)', optional: true },
    { kind: 'number', key: 'volume', label: 'Total Volume V (opt.)', unitKey: 'volumeUnit', unitGroup: 'volume', defaultUnit: 'L', optional: true },
  ],
};

export function getSchemaDefaultState(toolId: string): Record<string, string> | null {
  const fields = TOOL_FORM_SCHEMAS[toolId];
  if (!fields) return null;
  const state: Record<string, string> = {};
  for (const f of fields) {
    if (f.kind === 'select') {
      state[f.key] = f.defaultValue;
    } else {
      state[f.key] = '';
      if (f.unitKey && f.defaultUnit) {
        state[f.unitKey] = f.defaultUnit;
      }
    }
  }
  return state;
}
